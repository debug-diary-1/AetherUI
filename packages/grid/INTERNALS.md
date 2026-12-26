# `<ae-grid>` internals

This file is for people and agents extending the grid. The public interface is in `README.md`; nothing described here is exported from the package (`src/index.ts` exports only `AeGrid`, `defineAeGrid` and types, and a test asserts that).

## Module map

```
src/
  index.ts              public exports
  define.ts             side-effect entry: registers <ae-grid>
  ae-grid.ts            the element: properties, events, input handling, orchestration
  types.ts              public JSON types (columns, formats, filters, view, event details)
  styles.ts             structural CSS + token-driven defaults
  internal/
    contracts.ts        the seams: Col, ColumnLayout, RowSource, RowView, RenderState, RowPainter, GridLayer, GridHost
    columns.ts          ColumnModel: validates column JSON, holds order/width/pin/hidden state, derives the layout
    format.ts           format validation + CellFormatter (one cached Intl formatter per column)
    row-source.ts       RowSource implementations for row objects and columnar data
    row-view.ts         IndexView: a RowView over a Uint32Array (or the identity)
    layers.ts           the list of feature layers (one line per feature slice)
    pipeline-core.ts    filter and sort stages as ONE self-contained function (runs on main thread or in a Worker)
    pipeline.ts         Pipeline: key extraction, sync/Worker execution, stale-result handling
    view-state.ts       validation of sort, filters and quick filter
    selection.ts        SelectionModel: bitset over source indices
    viewport.ts         RowMetrics (row geometry) and ScrollScale (virtual <-> physical scroll)
    renderer.ts         Renderer: pooled rows and cells, column windowing, hit testing
    announce.ts         shared polite live region
    column-menu.ts      layer: header menu, filter panel and filter row, column reordering, column chooser
    column-ops.ts       the one path for moving, hiding, pinning, auto-sizing and resetting columns (+ events)
    popup.ts            top-layer popup owned by a header cell, placed from an anchor rectangle
    menu.ts             items and keys of a menu (APG menu pattern)
    check-list.ts       virtualized listbox of checkable options (set filter values, column chooser)
    filter-panel.ts     filter editor of one column: condition or distinct values -> AeGridFilter
    filter-row.ts       floating filter control inside a header cell
    warn.ts             de-duplicated console warnings
```

The element owns state and wiring; every algorithm lives in an internal module with a narrow interface. Feature work should add a module and connect it through one of the seams below, not grow `ae-grid.ts`.

## Data flow

```
data ──► RowSource ──► Pipeline(filter ─► sort ─► [group/flatten]) ──► RowView ──► Renderer ──► DOM
columns ─► ColumnModel ─► ColumnLayout ───────────────────────────────────────────►┘
view/sort/filters ─► view-state validation ─► PipelineQuery ─►┘
```

### RowSource (`contracts.ts`, `row-source.ts`)

Everything downstream reads rows only through `RowSource`: `rowCount`, `value(sourceIndex, col)`, `rowId(sourceIndex)`, `indexOfId(id)`, `isLoaded(sourceIndex)`, `row(sourceIndex)` and optionally `column(field)` (the stored array of a columnar source). A *source index* is the row's position in the caller's data and is the identity everything else is keyed by (selection bits, active row, index arrays). The caller's data is never copied or written.

### Pipeline (`pipeline.ts`, `pipeline-core.ts`)

`Pipeline.run(query)` returns a `RowView` synchronously, or a promise of one (resolving to `null` when a newer request replaced it).

1. `build()` turns the validated query into a serializable `CoreRequest` and lists the key columns it needs.
2. A *key column* is a column reduced to what filtering and sorting need: `{ kind: 'n', data: number[] }` (numbers, epoch milliseconds, 0/1; `NaN` = empty) or `{ kind: 's', data: (string | null)[] }`. Typed-array number columns are used as they are. Keys are extracted once per column per source and cached.
3. Below `WORKER_ROW_THRESHOLD` (50,000 rows) the request runs through a main-thread instance of `pipelineCore()`. Above it, key columns are posted to a Worker (structured clone, never transferring the caller's buffers) and the request runs there. The Worker is a Blob made from `pipelineCore.toString()`, so there is one implementation. If the Worker cannot be created or fails, the pending request finishes on the main thread and the Worker is not tried again.
4. Stages inside `pipelineCore` share one contract: **take the current index (`Uint32Array` of source indices, `null` = all rows in source order) and return a new one; never touch rows.**
   - `filterStage`: builds one predicate per column filter plus the quick filter and keeps passing rows in ascending source order.
   - `sortStage`: converts every sort key to a numeric key array (text becomes collation ranks, so the collator runs once per distinct string, cached per column and collation) and applies one stable LSD radix pass per key, least significant first. Empty keys are split off and appended at the requested end.
5. The result is wrapped in `IndexView`. No filter and no sort gives `IndexView(null, n)`, which costs no memory.

`pipelineCore` must stay self-contained: no imports, no references to module scope, and only syntax that needs no helper functions after transpilation (no object spread, no `async`, no classes). The consumer smoke test runs it minified.

Design choice: a Worker with a synchronous fallback, rather than time-slicing on the main thread. Rough numbers on a 4-core dev machine for 1M row objects: numeric sort ~150 ms, text sort with ~400k distinct strings ~2.8 s (longest main-thread stall ~200 ms, for extracting and cloning the strings), text filter ~70 ms.

### RowView (`contracts.ts`)

The flattened list the grid shows: `rowCount`, `kindAt(viewIndex)`, `sourceAt(viewIndex)` (-1 for non-data rows), `viewIndexOf(sourceIndex)`, optional `payloadAt(viewIndex)`. Data rows are kind `ROW_DATA` (0). The renderer never indexes an array directly, so a view can contain rows of other kinds.

### ColumnModel and layout (`columns.ts`)

`setDefs(json)` validates definitions into immutable `Col` objects. User-adjustable state (order, width, pin, hidden) is stored as overrides on top of the definitions; `getState()`/`setState()` are the column part of the view. `layout` is derived and cached: `cols` in visual order with `index` (aria position), `region` (left, center, right), `x` and `width`, plus region widths and a `version` that bumps on every change. `centerRange()` gives the unpinned columns intersecting a horizontal range.

## Render loop

`AeGrid._paint()` is synchronous and idempotent. It is called from Lit's `updated()`, from the scroll handler, from the `ResizeObserver`, and directly by keyboard and API code that needs the DOM now.

1. `_syncGeometry()` sizes the canvas and body when row count, row height, body height or column widths changed, and re-projects the scroll position.
2. `Renderer.paint(state)` receives a `RenderState` snapshot:
   - computes the row window from `metrics.indexAt(virtualTop)` ± 4 rows and the column window from `centerRange()` ± 2 columns;
   - releases rows outside the window (except the active row), binds rows inside it, reusing released row elements in the same pass so a scrolling row is only moved and re-filled;
   - per row, `syncCells()` keeps exactly: all pinned cells, the unpinned cells in the column window, and the active cell if this is the active row. Cells are pooled across rows.
   - a row is re-filled only when its view index or `contentVersion` changed; cell text is written to a text node, and only when it differs.
3. Focus is restored to the active cell if a cell had focus and its element changed.
4. `ae-grid-render` fires when the window, content version or layout version changed; layers get `afterPaint(window)`.

When focus enters the grid from outside (Tab, or `focus()`), the grid reveals the active cell itself: the browser's own scroll-into-view does not know about scroll scaling or the sticky header.

Lit's `render()` produces only the static skeleton and the empty/loading overlays. Rows and cells are created imperatively and never go through templates.

### Layout

One scroll container (`.viewport`) holds a canvas with a sticky header and the body. Rows are absolutely positioned flex containers moved with `translateY`. Unpinned cells are absolutely positioned by `inset-inline-start`. Pinned cells are `position: sticky` flex items ordered with CSS `order` (left-pinned by index, then a spacer as wide as the unpinned region, then right-pinned), so no element is ever re-inserted to change its place. Logical properties make the same layout work right-to-left.

### Scroll scaling (`viewport.ts`)

`ScrollScale.virtualTop` is the truth: the exact top of the viewport in unscaled pixels. The DOM `scrollTop` is a projection. Below `MAX_BODY_HEIGHT` (8,000,000 px) they are equal. Above it:

- a small scroll delta (at most one viewport: wheel, touch, native keys) moves `virtualTop` by the same number of pixels;
- a larger jump (scrollbar drag) maps `scrollTop` proportionally onto the virtual range;
- programmatic moves (`moveTo`) set `virtualTop` exactly, project it, and absorb the browser's rounding into `offset`;
- when 1:1 scrolling hits a physical edge early, or scrolling has been idle for 160 ms, the projection is re-anchored.

Rows are positioned at `metrics.top(i) - offset`. `RowMetrics` is the only place that knows row heights; `FixedRowMetrics` is the current implementation, and a variable-height model (prefix sums or a Fenwick tree) can replace it without touching the renderer.

## Focus and keyboard

Chosen model: **roving tabindex with real DOM focus on the cell**, not `aria-activedescendant`. Real focus is announced reliably by every screen reader and is what in-cell editors will need.

Recycling would normally destroy the focused element. The grid prevents that instead of repairing it:

- the active row is exempt from row recycling (it stays in the DOM, positioned at its real offset, outside the window);
- the active cell is exempt from column virtualization (`keepId` in `syncCells`);
- elements are moved with transforms and `order`, never re-inserted.

The active cell is stored as `(_activeRow, _activeColId)` plus `_activeSource`, the source index of its row. When the pipeline delivers a new view, `_adoptView()` looks the source index up in the new view so the active cell follows its row; if the row is gone it keeps the same position, or moves to the header when there are no rows. If a cell had focus, the new position is scrolled into view and focused in the same task.

Keyboard handling (`_onKeyDown`) computes the target cell, then `_setActive()` reveals it (accounting for the sticky header and pinned widths), paints synchronously, and focuses with `preventScroll`. Every handled key calls `preventDefault`.

## Selection

`SelectionModel` is a bitset over source indices with a count and a range anchor. It needs no work on sort or filter, select-all over a filtered view is one loop over the view, and ids are only materialized when a caller reads `selectedRowIds`. When `data` changes and `rowId` is set, selected ids are carried over to the new source.

## Change reporting

Mutators set a flag with the source (`'user'` or `'api'`). After each update, `_flushChanges()` compares JSON baselines of the sort, the filters and the whole view, and emits `ae-grid-sort`, `ae-grid-filter` and `ae-grid-view-change` only for effective changes, after the pipeline result is applied.

`sort` and `filters` are stored twice: as requested (`_sortInput`, `_filtersInput`) and as resolved against the current columns. They are re-resolved when columns change, so properties can be assigned in any order.

## Extension seams

Feature slices are built **against `internal/contracts.ts` only**. A slice adds its own module, registers it with one line, and does not edit `ae-grid.ts` or `renderer.ts`. If a slice needs something the contracts do not offer, the change is to add it to `GridHost` (and implement it in `AeGrid._host()`), not to reach into the element.

| Seam | Contract | Use it for |
| --- | --- | --- |
| Layer | `GridLayer` + `layerFactories` in `internal/layers.ts` | A feature. One factory per feature, one line in `layerFactories`; the grid creates one layer per instance and calls `connect(host)` after its first render. |
| Host | `GridHost` | Everything a layer may do: read `layout`, `view`, `source`, `metrics`, `scrollOffset`, `active`; `text()`, `value()`, `cellElement()`, `column()`; `setActive()`, `repaint()`, `refreshView()`, `emit()`, `setRowPainter()`, `setSort()`, `setFilters()`, `columnState()`, `setColumnState()`, `setHeaderExtra()`, `distinct()`; `body` as the parent for overlays that scroll with the rows, `overlay` for role-less overlays that do not scroll; `element` for public properties. |
| Input | `GridLayer.keydown(event, active)`, `GridLayer.pointerdown(event, hit)` | Take a key or pointer press before the built-in handling. Return `true` to consume it (the grid then prevents the default for keys). Layers are asked in `layerFactories` order. |
| Paint | `GridLayer.afterPaint(window)` | Reposition overlays after every paint. |
| Header | `GridLayer.headerCell(cell, col)` | Add controls to a header cell when it is created. |
| View | `GridLayer.transformView(view)` + `GridHost.refreshView()` | Turn the pipeline's `RowView` into the one shown, with rows of other kinds (`kindAt`, `payloadAt`). |
| Row kinds | `RowPainter` via `GridHost.setRowPainter(kind, painter)` | Paint rows that are not data rows. Such a row has one renderer-owned grid cell spanning the row; it is what `cellElement()` returns for any column, so the active cell and focus work on it. The painter fills that cell. |
| Pipeline stage | `pipeline-core.ts` | Further index-to-index stages that must run next to filter and sort (in the Worker). |
| Rows | `RowSource` | Other places rows come from. |
| Geometry | `RowMetrics` | Other row heights. |

A layer skeleton:

```ts
// internal/editing.ts
import type { CellRef, GridHost, GridLayer } from './contracts.js';

export function editingLayer(): GridLayer {
  let host: GridHost;
  return {
    name: 'editing',
    connect(h) {
      host = h;
    },
    keydown(event, active: CellRef | null) {
      if (event.key !== 'F2' || !active || active.row < 0) return false;
      // open an editor over host.cellElement(active.row, active.col.col.id) inside host.body
      return true;
    },
  };
}

// internal/layers.ts
export const layerFactories: ReadonlyArray<() => GridLayer> = [editingLayer];
```

New public surface (properties, events, column or view JSON keys) still has to be added to `ae-grid.ts`, `types.ts`, the README and the tests; keep that part of a slice small and separate from its layer.

### How to add…

**Cell editing.** A layer. `keydown`: start on Enter, F2 or a printable key for the `active` cell; `pointerdown`: on a double press. Put the editor element in `host.body`, positioned from `host.cellElement(row, colId)`'s rectangle, and reposition or commit it in `afterPaint`. The grid's own focus restoration only acts when a `.cell` had focus, so an editor keeps focus across paints; return focus with `host.setActive(row, colId, true)`. Commit with `host.emit('ae-grid-cell-edit', …)` and leave the data change to the application (the grid never mutates data); after the application assigns new data, or for optimistic display, call `host.repaint(true)`. Column JSON gains `editable` and an editor description as data.

**Range selection and clipboard.** A layer that consumes Shift+Arrow in `keydown` and Shift+press and drags in `pointerdown`. Keep the range as view-row and column-index bounds. Draw it as one absolutely positioned element in `host.body`, computed from `host.metrics.top(row) - host.scrollOffset` and the `x` and `width` of `host.layout.cols`, so it does not depend on which cells are rendered; update it in `afterPaint`. Copy reads `host.view.sourceAt(row)` and `host.text(source, col)` (or `host.value`). To expose range membership on cells (`aria-selected`), add an optional `cellState` callback to `RenderState` and have the layer supply it through a new `GridHost` method; that is the one contract addition this slice needs.

**Grouping, aggregation, tree, pivot.** Grouping keys and aggregates are computed next to the sort: add a `groupStage` after `sortStage` in `pipeline-core.ts` and extend `CoreRequest`/`CoreResult` with the group description and the resulting group boundaries and aggregate values, so the heavy part stays in the Worker. The layer implements `transformView(view)`: it wraps the pipeline's view in a `RowView` whose rows are group rows (a new kind constant, `sourceAt()` -1, `payloadAt()` the group) or data rows, according to its expansion state. Expanding or collapsing changes that state and calls `host.refreshView()`; the Worker does not run again. `host.setRowPainter(GROUP_KIND, painter)` draws group rows into their full-width cell; `keydown` handles expand and collapse on the `active` row when `host.view.kindAt(active.row)` is the group kind. Group and aggregate descriptions belong in `AeGridView` as JSON. Selection and the active cell already tolerate rows whose `sourceAt()` is -1 (they are never selected, and the active cell keeps its position when the view changes).

**Export.** No layer needed: a module that walks a `RowView` and a `ColumnLayout` and formats through `CellFormatter`, exposed as a public method on the element. For large exports, chunk the walk.

**Column menus, filter UI, reordering.** Done: see [Column menus](#column-menus) below.

**Server-side and infinite rows.** A `RowSource` whose `isLoaded()` is false for missing blocks. Two contract additions are needed: a public way to assign such a source (a `data` shape or a new property), and a placeholder path in the renderer's row fill when `isLoaded()` is false. Sorting and filtering are then the server's job: the source receives the `PipelineQuery` instead of the local `Pipeline` and reports an identity view over the server's row count. When a block arrives, repaint with changed content.

**Master/detail.** A layer with `transformView` inserting detail rows of its own kind after expanded rows and a `RowPainter` for them, plus a `RowMetrics` implementation with per-row heights (the element currently always creates `FixedRowMetrics`; make that choice replaceable through `GridHost` when this slice starts).

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default.

## Column menus

How the column menus slice works (`column-menu.ts` and the modules it uses). It is one layer; its public surface on the element is the `filterRow` property, the methods `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns`, `resetColumns`, `openColumnMenu`, `openColumnFilter`, `openColumnChooser`, `closePopups`, and the events `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`.

**State.** The layer keeps no state of its own that matters after it is closed. Sort changes go through `host.setSort()`, filters through `host.setFilters()` (always composed from the element's current `filters`), column order, widths, pins and visibility through `host.setColumnState()`. `column-ops.ts` holds the operations (`moveColumnTo`, `moveColumnBeside`, `setColumnsHidden`, `setColumnPinned`, `resetColumnState`, `autoSizeColumns`); the menu, drag, keyboard, chooser and the public methods all call them, and they are what emits the three column events, synchronously, only for effective changes. They work on `Pick<GridHost, 'layout' | 'columnState' | 'setColumnState' | 'emit'>`, which the element can provide before its first render (`AeGrid._columnOps`), so the methods work on a grid that has never been connected. The element reaches the layer for the methods that need the DOM through `columnUi(element)` (a `WeakMap` filled in `connect`).

**Where popups live.** The host is `role="grid"`, and a grid may only own rows (axe: `aria-required-children`; the same reason the live region is outside the grid). Anything with a role or focus that is not a row therefore has to be inside a cell. A popup (`popup.ts`) is appended to the header cell it belongs to and shown with `popover="manual"`, which draws it in the top layer: it is not clipped by the cell or the grid and needs no z-index, while its DOM and accessibility parent stay the column header. It is placed with fixed coordinates from the anchor's rectangle (below and inline-start aligned; above or end aligned when that does not fit; then clamped to the window) and re-placed after every paint and on window scroll and resize. Without the Popover API it is the same fixed-position element without the top layer. The owning header cell is made the active cell first, which exempts it from column virtualization, so the popup cannot be scrolled out of the DOM. If the cell does go away, `afterPaint` moves the popup (`Popup.rehome`, which shows it again and restores focus inside it): to the column's new header cell when the cell was only rebuilt (assigning `columns` again creates new `Col` objects, and the renderer rebuilds header cells whose `Col` changed), and, for the column chooser, which belongs to no column, to any header cell. A menu or filter panel whose column is gone or hidden closes.

**Event isolation.** The grid listens on its root for `keydown`, `pointerdown` and `click`, and a click on a header sorts. A popup stops propagation of those events at its root. It also prevents the default of a `mousedown` on anything inside it that cannot take focus (text, padding, separators): the nearest focusable ancestor of such a target is the header cell outside the popup, so the press would otherwise move focus there and close the popup. Synthetic `click()` calls never move focus, so only a real pointer shows this; check such changes with a real mouse. The header menu button and filter mark stop `click`. A filter row control stops `click` and `keydown` but lets `pointerdown` through, so the grid makes that header the active cell and it stays rendered while the control has focus. The layer's `keydown` only acts when the active cell is a header cell (`active.row === -1`) and the event comes from the cell itself.

**Header cells.** `headerCell()` adds the filter mark and the menu button and sets `aria-label` (the header text, so the controls do not leak into the name) and `aria-haspopup="menu"`. The renderer rewrites `className` and `style` of a cell on every relayout, so the layer keeps its state in attributes (`data-filtered`, `aria-describedby`) and child elements. Header cells are created and released as columns scroll; `afterPaint` brings the rendered ones up to date only when something changed (a header was created, a filter event arrived, the filter row was toggled) and does no layout reads on scroll frames unless a popup is open or a drag is in progress. Filter descriptions are spans in one `hidden` container in `host.overlay`, referenced with `aria-describedby`.

**Filter row.** The floating filters are inside the header cells, not a second row: an extra row group child would have to be a `row` and would shift every `aria-rowindex`. `host.setHeaderExtra(px)` makes the header taller (it is added to `--_hh`, the body height and the geometry key in the element), header cells get that much bottom padding, and the control is positioned in that band. A layer that adds real header rows (column groups) will need a different hook: rows above the header row change `aria-rowindex` of everything. When a header cell is rebuilt while its filter control has focus, the new control takes over the focus and the text typed but not yet applied (`FilterCell.interrupted()` / `resume()`); the browser reports that loss of focus with a `focusout` whose target is still connected, so the control decides in a microtask whether focus really left.

**Distinct values.** `host.distinct(col, limit)` calls `Pipeline.distinct()`, which runs `pipelineCore().distinct(keyColumnId, rowCount, limit)` on the main thread below `WORKER_ROW_THRESHOLD` and in the Worker above it (message `{ t: 'distinct' }`, answered as `{ d: id, res }` under its own id counter, so a `run` neither cancels nor is confused with it). It counts with one `Map` over the key column and returns the `limit` most frequent values with counts and the source index of the first row of each (ties in ascending value order), the number of blanks and the number of distinct values. Values are filter keys: strings for text, numbers otherwise (epoch milliseconds, 0/1), which `filter-panel.ts` turns into set-filter values and compares with existing filters exactly as `coreFilter()` reads them. Labels come from `host.text(firstSourceIndex, col)`. A set filter is include-only, so a truncated list starts unchecked and never writes a filter that silently drops unlisted values.

**Reordering.** A drag starts in `pointerdown` (left button, mouse or pen, on a header but not on the resize handle or the layer's controls) and becomes a drag after 6 px; the layer returns `false` so the grid still makes the header active. The drop position is computed from the pointer and `host.layout` (region offsets, `x` and `width`), never from rendered cells, and only among the columns of the dragged column's own region. The indicator and the ghost are role-less children of `host.overlay`. Near the edges of the unpinned region the viewport is scrolled once per frame. The click that follows a drag is swallowed in the capture phase.

**Auto-size.** Measures the header text and `host.text()` of the rows in the last render window on a canvas with the cells' computed font, with a budget of 40,000 measurements, so it does not depend on which cells exist and causes no layout.

Not done in this slice: column groups (`columnGroups`, multi-row headers).

## Testing

Tests in `test/` cross the public interface only: properties, methods, events, and the shadow DOM through roles, ARIA attributes and CSS parts. `test/helpers.ts` has the fixtures. Large-data tests use typed-array columns; the 200,000-row test is the one that exercises the Worker path, and the consumer smoke test (`scripts/consumer-smoke.test.mjs`) exercises it again from a minified bundle of the packed tarball.

## Known gaps

- DOM order of rows and cells is not visual order (recycling). Screen readers in grid navigation mode use the indices; browse-mode reading order can differ.
- Text sort of a very high-cardinality column still collates every distinct string once (in the Worker).
- Posting a text column to the Worker clones its strings on the main thread (a stall of a few hundred milliseconds for 1M rows, once per column).
- Number filters compare integers beyond 2^53 as doubles.
- Non-data rows (the full-width cell and `RowPainter`) and `transformView` have no caller yet, so they are exercised by no test. The first slice that uses them should add one.
- Pointer presses on a non-data row are not hit-tested by the grid; the layer that owns the kind handles them in `pointerdown` (its `hit` is null there).
- Only Chromium is tested in this repository's grid suite.
- Column menus: column groups are not implemented. Header dragging ignores touch input. Strings in menus, panels and announcements are English and not configurable. Set-filter counts are over all rows of the data, not over the rows that pass the other filters. On a browser without the Popover API a popup opened from a pinned header stacks inside that cell's stacking context.
- Column menus: the first distinct-value request for a text column of a large row-object source extracts the column's strings on the main thread, like the first filter or sort on it.
