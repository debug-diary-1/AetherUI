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
    ranges.ts           range layer: range state, keyboard, pointer, overlay, and the copy, paste and export operations
    cell-io.ts          reading cells for clipboard and export: blocks, value-to-text rules, sync and chunked row walkers
    chunked.ts          Slicer: time-sliced work with abort
    clipboard.ts        tab-separated text and HTML table writer, delimited-text parser, locale-aware value parser
    export-csv.ts       CSV writer
    xlsx.ts             ZIP writer and SpreadsheetML worksheet writer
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
| Host | `GridHost` | Everything a layer may do: read `layout`, `view`, `source`, `metrics`, `scrollOffset`, `active`; `text()`, `value()`, `cellElement()`; `setActive()`, `repaint()`, `refreshView()`, `emit()`, `setRowPainter()`, `setSort()`, `setFilters()`, `columnState()`, `setColumnState()`; `body` as the parent for overlays; `element` for public properties. Added by the range slice: `virtualTop`, `scrollX`, `viewportWidth`, `bodyHeight`, `locale`, `format()`, `setCellSelected()`, and `setActive(…, reveal)`. |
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

**Range selection and clipboard.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export).

**Grouping, aggregation, tree, pivot.** Grouping keys and aggregates are computed next to the sort: add a `groupStage` after `sortStage` in `pipeline-core.ts` and extend `CoreRequest`/`CoreResult` with the group description and the resulting group boundaries and aggregate values, so the heavy part stays in the Worker. The layer implements `transformView(view)`: it wraps the pipeline's view in a `RowView` whose rows are group rows (a new kind constant, `sourceAt()` -1, `payloadAt()` the group) or data rows, according to its expansion state. Expanding or collapsing changes that state and calls `host.refreshView()`; the Worker does not run again. `host.setRowPainter(GROUP_KIND, painter)` draws group rows into their full-width cell; `keydown` handles expand and collapse on the `active` row when `host.view.kindAt(active.row)` is the group kind. Group and aggregate descriptions belong in `AeGridView` as JSON. Selection and the active cell already tolerate rows whose `sourceAt()` is -1 (they are never selected, and the active cell keeps its position when the view changes).

**Export.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export). A further format is a `RowSink` (`cell-io.ts`) plus a method on the ranges layer.

**Column menus, filter UI, reordering.** A layer. `headerCell(cell, col)` adds a menu button (keep it out of the tab order and open it from `keydown` on the active header cell). The menu changes state only through `host.setSort()`, `host.setFilters()` and `host.setColumnState()`, so events and view state stay consistent (`setColumnState` reports the view-change reason `'column-state'`). Read the current state from `host.columnState()` and `host.element`'s public `sort` and `filters`.

**Server-side and infinite rows.** A `RowSource` whose `isLoaded()` is false for missing blocks. Two contract additions are needed: a public way to assign such a source (a `data` shape or a new property), and a placeholder path in the renderer's row fill when `isLoaded()` is false. Sorting and filtering are then the server's job: the source receives the `PipelineQuery` instead of the local `Pipeline` and reports an identity view over the server's row count. When a block arrives, repaint with changed content.

**Master/detail.** A layer with `transformView` inserting detail rows of its own kind after expanded rows and a `RowPainter` for them, plus a `RowMetrics` implementation with per-row heights (the element currently always creates `FixedRowMetrics`; make that choice replaceable through `GridHost` when this slice starts).

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default.

## Range selection, clipboard and export

One layer, `rangesLayer()` in `ranges.ts`, registered in `layers.ts`. The element's public members for it (`cellSelection`, `ranges`, `clipboardOptions`, `copy()`, `paste()`, `exportCsv()`, `exportXlsx()`) are one-line delegations to the layer, found by its name. Export lives in the same layer because copy, paste and export all read "the selected cells or the view" and share one reader.

### Contract additions

- `RenderState.cellSelected?(viewIndex, columnIndex)` and `GridHost.setCellSelected(test | null)`: while a test is set, `Renderer.syncCellSelected()` writes `aria-selected` on every rendered data cell at the end of each paint, changing only what differs (the value is cached per cell record). It runs after every paint, so recycled cells never keep a stale value, and it costs nothing while no test is set. When the test is removed, one pass clears rendered and pooled cells. The host gets `aria-multiselectable` while a test is set (`_syncMultiselectable()`).
- `GridHost.virtualTop`, `scrollX`, `viewportWidth`, `bodyHeight`: scroll geometry for overlays and for mapping pointer coordinates to cells that are not rendered.
- `GridHost.format(value, col)` and `GridHost.locale`: the grid's formatter and locale, for values read from a snapshot.
- `GridHost.setActive(row, colId, focus, reveal?)`: `reveal: false` focuses the active cell without scrolling to it.

### Model

Ranges are stored as an anchor corner and a focus corner: view row numbers and column ids (`StoredRange`). `resolve()` turns them into `Bounds` (inclusive view rows and layout column indices) and caches the result by layout version, row count and a version counter. Policy: a range is a rectangle of positions. It is cut when the view gets shorter and dropped when it starts beyond the rows or when a corner column is no longer shown; nothing is dropped while the view is empty, which is also what keeps ranges assigned before the data. `afterPaint` notices a new view or layout (the cache key changed), reports the change with `ae-grid-range-change`, and repaints once in a microtask so `aria-selected` follows.

The active cell is the anchor and keeps DOM focus while a range is extended (the spreadsheet model). The focus corner is revealed with the public `scrollToRow`/`scrollToColumn`, and the size of the selection is announced. `liveRange(active)` decides what Shift extends: the last range if its anchor is the active cell, otherwise a new range replaces all.

Input order matters only in two places. Ctrl+A with multiple row selection: the layer selects all cells and returns `false`, so the grid goes on to select all rows. Shift+press: the layer consumes the press (the grid must not move the active cell) and a `mousedown` listener on the body prevents the default, so DOM focus stays on the anchor.

### Overlay

One element per range in `host.body` (`part="range"`, `aria-hidden`), laid out in `afterPaint` from metrics, never from rendered cells:

- Vertically it covers only the intersection of the range with the viewport plus a 256 px margin, in virtual coordinates minus `scrollOffset`. A range of a million rows is taller than any element can be; the clipped edges are outside the viewport.
- Horizontally it is the union of up to three parts: left-pinned columns at `scrollX + x`, right-pinned columns at `scrollX + viewportWidth - rightWidth + x`, and unpinned columns clipped to the band between the pinned regions. Rows are stacking contexts (they are transformed), so the overlay cannot be placed under pinned cells; clipping it does the same. A clipped side that is not an edge of the range loses its border (`cut-start`, `cut-end`).

Because pinned cells are `position: sticky` (moved by the compositor) and the overlay is positioned on the scroll event, the pinned part of a range can trail by a frame during fast horizontal scrolling.

### Dragging

`pointerdown` records the anchor and listens on `window`. Each move maps the pointer to a cell with `cellAt()`: row from `metrics.indexAt()`, column by binary search in the region under the pointer, so cells outside the rendered window resolve too. Within 12 px of an edge of the body (or beyond it), a `requestAnimationFrame` loop scrolls by less than one viewport per frame, because the scroll scale maps larger jumps proportionally, then dispatches a `scroll` event so the grid paints before the range is extended again.

### Reading cells: blocks, snapshot, sinks

`cell-io.ts` defines a `Block` (view rows `top`..`bottom` and a list of `Col`s) and a `CellSnapshot` (blocks plus the `RowView` and `RowSource` current when the operation started, so new data assigned during a long export cannot mix in). `walkSync()` and `walkChunked()` feed data rows to a `RowSink`; rows whose `sourceAt()` is negative are skipped. `walkChunked` checks the `Slicer` every 64 rows and yields when 10 ms have passed. The slicer yields through a `MessageChannel` (no minimum delay) and every fourth time through `setTimeout`, so timers are not starved; it throws an `AbortError` when its signal aborts. Sinks: `ClipboardWriter`, `CsvWriter`, `XlsxWriter`.

Text rules (`formattedText`, `rawText`) return the text and whether it is `typed`, meaning it came from a number, bigint, boolean, `Date`, or a numeric string in a number column. The formula guard is applied only to text that is not typed, which is why negative numbers are never prefixed.

### Copy

`copyCells()` decides by size. Up to 50,000 cells it builds synchronously and, for a `copy` event, uses `event.clipboardData.setData()`. Above that it prevents the event's default, builds with `walkChunked`, and calls `navigator.clipboard.write()` immediately with a `ClipboardItem` whose values are promises of the blobs, so the call happens inside the user's gesture. `writeDeferred()` falls back to `writeText()` when rich content is refused or promise values are not supported, and resolves `false` rather than rejecting. A new copy aborts one that is still running. The `copy` and `paste` listeners are on the element (not the shadow root) and ignore events that do not come from the body or that come from an editable element.

### Paste

`parseDelimited()` is a small state machine (quoted fields, CR/LF/CRLF, a cap on cells). `ValueParser` reads `Intl` once per paste for the locale's separators, digits and date order. The layer computes the target rectangle and the fill, builds `changes` and `rejected`, and dispatches a cancelable `ae-grid-paste`. It never writes data.

Merge point with cell editing: the layer does not call into the editing slice. `detail.changes` uses the edit field names (`rowId`, `columnId`, `value`), so an `ae-grid-paste` listener in the editing slice (or one line after `dispatchEvent` in `pasteText()`) can pass it to `applyEdits(changes)` unchanged. Do one of the two, not both.

### Export

`planExport()` validates the options and builds the blocks; both writers run through `walkChunked`. CSV collects strings in pieces of 256K characters and makes the `Blob` from the pieces. XLSX (`xlsx.ts`) has two parts:

- `ZipWriter`: files are stored, or deflated with `CompressionStream('deflate-raw')` when the platform has it. CRC-32 is computed incrementally while writing, and the local header is created when a file is closed and its sizes are known, so there are no data descriptors and no ZIP64 (sizes are checked against a 4 GB limit).
- `XlsxWriter`: `[Content_Types].xml`, the two relationship parts, `workbook.xml` and `styles.xml` are written first (styles are known from the columns), then `sheet1.xml` row by row. Sheet XML is encoded in pieces of 128K characters and handed to the ZIP file between slices (`drain()`), so with compression only deflated bytes are kept. Cells carry `r` references; strings are inline, so there is no shared-strings pass.

### Limits

`MAX_RANGES` 64, `SYNC_COPY_CELLS` 50,000, `MAX_COPY_CELLS` 20,000,000, `MAX_HTML_CELLS` 200,000, `MAX_PASTE_CELLS` 200,000, `MAX_PASTE_CHARS` 16,000,000, `MAX_EXPORT_CELLS` 50,000,000, `XLSX_MAX_ROWS` 1,048,576.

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
- Ranges: no touch selection; no range header highlighting; the pinned part of a range overlay can trail the sticky cells by a frame while scrolling sideways. Ranges are positional, so after a sort the active cell (which follows its row) may no longer be the anchor of the range; Shift+Arrow then starts a new range.
- Clipboard: no cut. Copy of several ranges stacks them without checking that they line up. Dates pasted with month names are parsed by `Date`, which depends on the engine.
- XLSX: dates are written as UTC wall-clock time whatever the column's `timeZone`; optional fraction digits and compact notation fall back to the General format. Generated files were read back by the test suite, by openpyxl and by LibreOffice, not by Microsoft Excel.
- The copy limit (20,000,000 cells) and the 4 GB ZIP limit are not reached by any test.
