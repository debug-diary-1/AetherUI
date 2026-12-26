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
    contracts.ts        the seams: Col, ColumnLayout, RowSource, RowView, RenderState, RowPainter, GridLayer
    columns.ts          ColumnModel: validates column JSON, holds order/width/pin/hidden state, derives the layout
    format.ts           format validation + CellFormatter (one cached Intl formatter per column)
    row-source.ts       RowSource implementations for row objects and columnar data
    row-view.ts         IndexView: a RowView over a Uint32Array (or the identity)
    pipeline-core.ts    filter and sort stages as ONE self-contained function (runs on main thread or in a Worker)
    pipeline.ts         Pipeline: key extraction, sync/Worker execution, stale-result handling
    view-state.ts       validation of sort, filters and quick filter
    selection.ts        SelectionModel: bitset over source indices
    viewport.ts         RowMetrics (row geometry) and ScrollScale (virtual <-> physical scroll)
    renderer.ts         Renderer: pooled rows and cells, column windowing, hit testing
    announce.ts         shared polite live region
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

| Seam | Where | Use it for |
| --- | --- | --- |
| `GridLayer` | `contracts.ts`; `AeGrid._layers` | Feature layers. A layer can take `keydown` and `pointerdown` before the built-in handling (return `true` to consume), follow every paint with `afterPaint(window)`, add controls to header cells with `headerCell(cell, col)`, and clean up in `disconnect()`. |
| `Renderer.setRowPainter(kind, painter)` | `renderer.ts` | Rows that are not data rows. The painter owns the row element's content. |
| `RowView` | `contracts.ts` | Views with non-data rows (`kindAt`, `payloadAt`). |
| Pipeline stage | `pipeline-core.ts` | Further index-to-index stages. |
| `RowSource` | `contracts.ts` | Other places rows come from. |
| `RowMetrics` | `viewport.ts` | Other row geometry. |

### How to add…

**Cell editing.** Add `internal/editing.ts` implementing `GridLayer`. In `keydown`, start editing on Enter/F2/printable keys for the active `CellRef`; in `pointerdown`, on double click. Render the editor as an overlay element inside `.body` positioned from the cell's rectangle (`Renderer.cellElement(row, colId)`), and reposition or commit in `afterPaint`. While an editor has focus the paint's focus restoration does nothing, because it only acts when a `.cell` had focus. Committing a value needs a public event (`ae-grid-cell-edit`) and leaves the data change to the host (data is never mutated by the grid); bump `_contentVersion` to refresh text. Column JSON gains `editable` and an `editor` description as data.

**Range selection and clipboard.** A `GridLayer` that consumes Shift+Arrow, Shift+click and drag. Store the range as view-row and column-index bounds. Draw it as one absolutely positioned overlay in `.body` computed from `metrics.top()` and the layout's `x`/`width` (so it does not depend on rendered cells), updated in `afterPaint`. Mark cells in range with `aria-selected` inside the paint by extending `RenderState` with an `inRange(viewIndex, colIndex)` callback read in `fillRow`. Copy reads values through `RowView.sourceAt` and `RowSource.value`, formatted with `CellFormatter`.

**Grouping, aggregation, tree, pivot.** Add a `groupStage` after `sortStage` in `pipeline-core.ts` that turns the sorted index into groups (group keys are key columns, so it stays in the Worker) and returns group boundaries and aggregates alongside the index; extend `CoreResult`. On the main thread, build a `RowView` whose flattened rows are either data rows or group rows (a new kind constant) according to the expansion state; expansion changes re-flatten without re-running the Worker. Register a `RowPainter` for the group kind. Group and aggregate descriptions belong in `AeGridView` as JSON. Keyboard: `sourceAt()` is -1 for group rows, which the active-cell and selection code already tolerates.

**Export.** A module that walks `RowView` and `ColumnLayout` and formats through `CellFormatter`; expose it as a method. No rendering involved. For large exports, chunk the walk.

**Column menus, filter UI, reordering.** A `GridLayer` using `headerCell()` to add a menu button to each header cell (keep it out of the tab order; open it from the keyboard in `keydown`). Menus change state only through the existing mutators (`_setSort`, the `filters` setter, `ColumnModel.setState`), so events and view state stay consistent. Use `'column-state'` as the view-change reason for order, pin and visibility changes.

**Server-side and infinite rows.** Implement `RowSource` with `isLoaded()` returning false for missing blocks and a way to request them; have the renderer show a placeholder when `isLoaded` is false (one check in `fillRow`), and bump `_contentVersion` when a block arrives. Sorting and filtering are then the server's job: replace `Pipeline` for such sources with one that forwards the `PipelineQuery` and returns an identity view over the server's row count.

**Master/detail.** A row kind with its own `RowPainter`, plus a `RowMetrics` that supports per-row heights for the expanded detail rows.

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default, and call it from `fillRow`.

## Testing

Tests in `test/` cross the public interface only: properties, methods, events, and the shadow DOM through roles, ARIA attributes and CSS parts. `test/helpers.ts` has the fixtures. Large-data tests use typed-array columns; the 200,000-row test is the one that exercises the Worker path, and the consumer smoke test (`scripts/consumer-smoke.test.mjs`) exercises it again from a minified bundle of the packed tarball.

## Known gaps

- DOM order of rows and cells is not visual order (recycling). Screen readers in grid navigation mode use the indices; browse-mode reading order can differ.
- Text sort of a very high-cardinality column still collates every distinct string once (in the Worker).
- Posting a text column to the Worker clones its strings on the main thread (a stall of a few hundred milliseconds for 1M rows, once per column).
- Number filters compare integers beyond 2^53 as doubles.
- Only Chromium is tested in this repository's grid suite.
