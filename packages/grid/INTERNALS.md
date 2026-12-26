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
    grouping.ts         grouping layer: expansion state, the flattened view, group and total rows, treegrid keyboard
    pipeline-core.ts    filter, sort and group stages as ONE self-contained function (runs on main thread or in a Worker)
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

## Grouping, aggregation and the total row

How it works, end to end:

```
grid.group / column.aggregate / grid.grandTotal
   └─ grouping layer: extendQuery() ─► PipelineQuery.group (levels, aggregates)
        └─ Pipeline.build() ─► CoreRequest.group + the key columns it needs
             └─ pipelineCore.groupStage()  (Worker from 50,000 rows)
                  └─ CoreResult { index, groups }  ─► IndexView.groups (GroupData)
                       └─ grouping layer: transformView() ─► flattened RowView (group rows, data rows, total row)
```

### Group stage (`pipeline-core.ts`)

When the request has `group`, `groupStage` runs instead of `sortStage`:

1. **Order.** The group keys are put in front of the sort keys and the rows are ordered by the same stable radix passes as a sort, so rows of one group are contiguous and keep the grid's sort inside it. Number, date and boolean columns are their own keys. A text column gets a *unique* rank per distinct string (collation order, ties broken by code units, cached per column and collation as `urank`), because the collation rank used for sorting gives `"01"` and `"1"` the same rank under numeric ordering and they are still different groups. Empty keys are `NaN` and form one group.
2. **Boundaries.** One scan over the ordered rows compares neighbours level by level and produces the group nodes in display pre-order as struct-of-arrays: `level`, `start` and `count` (the node's rows are `index[start .. start + count)`), from which `parent`, `size` (subtree size: the next sibling is `node + size[node]`), `childCount` and `pos` are derived. No objects are created per group, so 400,000 groups are a few megabytes of typed arrays, which are transferred from the Worker.
3. **Group order by count or aggregate.** A level with `orderBy: 'count' | 'aggregate'` is first laid out by key; then sibling nodes are sorted by their value (ties keep key order, missing values last) and the nodes and their row blocks are permuted in one pass.
4. **Aggregates.** Each aggregate is computed for every node from the node's own row range, and once more over all rows for the grand total (slot `nodeCount`). Nothing is rolled up from rounded intermediate results; the price is one pass over the rows per level per aggregate.
   - `sum`/`avg`: `exactSum()` is Shewchuk's exact summation with one final rounding (Python's `math.fsum`), so the result is independent of row order. Infinities are added separately. For a column the pipeline flagged as holding big integers, the main thread sends a `'b'` key column with the exact values and `bigSum()` adds them as BigInt.
   - `min`/`max`/`first`/`last` return the *source index* of the row holding the value (`kind: 'row'`); the layer reads and formats the original value from the `RowSource`, so no values travel back from the Worker. `min`/`max` compare the sort keys (collation ranks for text, exact ranks for big integers).
   - `countDistinct` uses dense codes of the column's distinct values and a stamp array, one pass per node.

`pipeline.ts` translates `PipelineQuery.group` into `CoreRequest.group` (`buildGroup`), decides per aggregate which key column it needs (values, exact ranks or exact values), and wraps the result: `IndexView.groups` is a `GroupData` carrying the typed arrays, the `GroupQuery` they answer and the `RowSource` they index.

### Grouping layer (`grouping.ts`)

- **State.** The raw `group` input (validated lazily against the columns, like `sort`), `grandTotal`, and the expansion state: a default plus a `Map` of key paths that differ from it (insertion-ordered, capped at `MAX_TOGGLED`). For the current result there is one byte per node (`open`).
- **A new pipeline result** (`transformView` sees a `GroupData` it has not seen): `applyExpansion()` fills `open` with the default and flips the remembered paths. Paths are resolved with a trie in one walk over the siblings of each touched parent, comparing JSON keys computed from each group's first row (`groupKey()` mirrors the pipeline's key extraction).
- **The flattened view.** `rebuild()` walks the nodes in pre-order, skipping closed subtrees through `size`, and records for each *visible group row* its node and display index (`segNode`, `segTop`), plus `viewTop[node]`. A display index is resolved by binary search over `segTop` (with a cursor that makes sequential access O(1)): offset 0 is the group row, any other offset is a data row at `index[start[node] + offset - 1]`. So expanding or collapsing costs one step per visible group and nothing per data row, and the pipeline does not run. `viewIndexOf(source)` uses a lazily built inverse of `index` and a binary search over the innermost nodes.
- **Expanding/collapsing** changes `open`, updates the remembered paths, calls `host.refreshView()` (which runs `transformView` again over the same pipeline result), moves the active cell to the group row that now hides it if needed, repaints, and reports (`ae-grid-expand`, `host.viewChanged('expand', …)`).
- **Painting.** Group rows and the total row are non-data kinds (`ROW_GROUP`, `ROW_TOTAL`) with a `RowPainter` that fills the renderer's full-width cell: a sticky lead (toggle, label, count) and one absolutely positioned value per visible aggregated column, placed from the layout's `x` and `width`. The painter is called on every paint, so it caches by display index, node, content version and layout version.
- **Row attributes.** Row elements are recycled between kinds and the painter only owns the cell, so `afterPaint` sweeps the rendered rows (a bounded number), reads each row's display index from `aria-rowindex`, and sets or removes `aria-level`, `aria-expanded`, `aria-posinset`, `aria-setsize`, the `group-row`/`total-row` class and part, writing only when a row's signature changed. It also switches the host's role between `grid` and `treegrid`.
- **Input.** `keydown` implements the treegrid keys on group rows and the "ArrowLeft goes to the group" rule on the first cell of a data row. `pointerdown` handles presses on group and total rows itself (the grid does not hit-test non-data rows).
- **Staleness.** `_setSource` replaces the view without running `transformView`; `live()` therefore treats the group data as absent while its `RowSource` is not the grid's current one.

### Tree data

`grid.tree = { parentField }` makes the layer put `PipelineQuery.tree` on the query instead of `group`. The rest reuses the group machinery with one difference: **a node is a row**.

- `pipeline.ts` (`buildTree`) sends two key columns: the parent ids and, when `rowId` is set, the row ids (`RowSource.idField`). Typed arrays are sent as they are and compared as numbers; anything else is compared as text.
- `pipelineCore.treeParents()` resolves each row's parent row once per pair of columns (cached on the stored column): directly by index without `rowId`, through a `Map` from id to row otherwise. A walk up from every row with three colours cuts the one link that would close a cycle, so the result is always a forest.
- `pipelineCore.treeStage()`: the rows that pass the filters are marked together with their ancestors; the kept rows go through the ordinary `sortStage`; a counting sort by parent turns that order into child lists (so siblings are in sort order); a depth-first walk with an explicit stack emits the rows in pre-order and fills the same node arrays as the group stage (`level`, `parent`, `size`, `childCount`, `pos`). `index[g]` is the row of node g; `start` and `count` are empty and `GroupData.tree` is true.
- In the layer, `rebuild()` gives every visible node one display row and no rows of its own, so `locate()` always lands on offset 0, `kindAt` is `ROW_DATA` and `sourceAt` is `index[node]`. Opening or closing a row therefore costs one step per visible row (not per row of the data), still without running the pipeline. A node's key is its row id, a path is `[rowId]`, and `findNode` goes through `RowSource.indexOfId` and the inverse of `index`.
- Tree rows are ordinary rows painted by the renderer. `decorate()` adds the row attributes and marks the cell of the first data column (`tree-cell`, `data-tree`) on every paint, because the renderer resets a cell's classes when it lays it out. Indentation and the toggle are CSS on that cell (`--_level` is set on the row); the toggle is a pseudo-element in the cell's padding, so a press is hit-tested by its x position in `pointerdown`, and the click that follows is stopped in the capture phase so that it does not select the row.

### Hooks this slice added to the contracts

| Addition | Why |
| --- | --- |
| `GridLayer.extendQuery(query, columns)` | A layer's state is part of what the pipeline computes. Called in `_runPipeline`, possibly before `connect`. |
| `GridLayer.shapesRows(columns)` | `_setSource` must not show the identity view while a layer's stage has not run. |
| `GridLayer.viewState(columns)` / `applyView(view)` | A layer's keys of `AeGridView`. `viewState` returns only non-default keys, so the default view is unchanged. |
| `GridHost.format(value, col)` | Format a computed value like a cell of the column. |
| `GridHost.viewChanged(reason, source)` | Flag a view change so `ae-grid-view-change` fires after the update. |
| `PipelineQuery.group`, `RowView.groups`, `GroupData`, `ColumnLookup` | The group request and result. |
| `PipelineQuery.tree`, `GroupData.tree`, `RowSource.idField` | Tree data: the request, the mark on the result, and the id field the parent ids refer to (`idField` was protected). |
| `Col.aggregate`, `ROW_GROUP`, `ROW_TOTAL` | Column JSON key and row kinds. |

Element changes that go with non-data rows: `getRow()` describes group and total rows through the layer, `getRowIds()` skips rows without an id, `activeCell.rowId` and the focus event report `null` for them, and "all rows" for selection and for the `rowCount` of the sort and filter events means the pipeline's rows (`_dataView`), not the display rows.

## Change reporting

Mutators set a flag with the source (`'user'` or `'api'`). After each update, `_flushChanges()` compares JSON baselines of the sort, the filters and the whole view, and emits `ae-grid-sort`, `ae-grid-filter` and `ae-grid-view-change` only for effective changes, after the pipeline result is applied.

`sort` and `filters` are stored twice: as requested (`_sortInput`, `_filtersInput`) and as resolved against the current columns. They are re-resolved when columns change, so properties can be assigned in any order.

## Extension seams

Feature slices are built **against `internal/contracts.ts` only**. A slice adds its own module, registers it with one line, and does not edit `ae-grid.ts` or `renderer.ts`. If a slice needs something the contracts do not offer, the change is to add it to `GridHost` (and implement it in `AeGrid._host()`), not to reach into the element.

| Seam | Contract | Use it for |
| --- | --- | --- |
| Layer | `GridLayer` + `layerFactories` in `internal/layers.ts` | A feature. One factory per feature, one line in `layerFactories`; the grid creates one layer per instance and calls `connect(host)` after its first render. |
| Host | `GridHost` | Everything a layer may do: read `layout`, `view`, `source`, `metrics`, `scrollOffset`, `active`; `text()`, `value()`, `cellElement()`; `setActive()`, `repaint()`, `refreshView()`, `emit()`, `setRowPainter()`, `setSort()`, `setFilters()`, `columnState()`, `setColumnState()`; `body` as the parent for overlays; `element` for public properties. |
| Input | `GridLayer.keydown(event, active)`, `GridLayer.pointerdown(event, hit)` | Take a key or pointer press before the built-in handling. Return `true` to consume it (the grid then prevents the default for keys). Layers are asked in `layerFactories` order. |
| Paint | `GridLayer.afterPaint(window)` | Reposition overlays after every paint. |
| Header | `GridLayer.headerCell(cell, col)` | Add controls to a header cell when it is created. |
| View | `GridLayer.transformView(view)` + `GridHost.refreshView()` | Turn the pipeline's `RowView` into the one shown, with rows of other kinds (`kindAt`, `payloadAt`). The grouping layer is the working example. |
| Query | `GridLayer.extendQuery(query, columns)`, `shapesRows(columns)` | Add a layer's part to the `PipelineQuery` before the pipeline runs. |
| View state | `GridLayer.viewState(columns)`, `applyView(view)`, `GridHost.viewChanged(reason, source)` | A layer's keys of `AeGridView` and their change reporting. |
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

**Grouping, aggregation, tree, pivot.** Grouping and aggregation are implemented as described under "Grouping, aggregation and the total row"; tree data reuses the node arrays and the flattened view (a tree's nodes are its rows); pivot can be a group stage over row keys and column keys whose aggregates become generated columns. The original plan, for reference: grouping keys and aggregates are computed next to the sort: add a `groupStage` after `sortStage` in `pipeline-core.ts` and extend `CoreRequest`/`CoreResult` with the group description and the resulting group boundaries and aggregate values, so the heavy part stays in the Worker. The layer implements `transformView(view)`: it wraps the pipeline's view in a `RowView` whose rows are group rows (a new kind constant, `sourceAt()` -1, `payloadAt()` the group) or data rows, according to its expansion state. Expanding or collapsing changes that state and calls `host.refreshView()`; the Worker does not run again. `host.setRowPainter(GROUP_KIND, painter)` draws group rows into their full-width cell; `keydown` handles expand and collapse on the `active` row when `host.view.kindAt(active.row)` is the group kind. Group and aggregate descriptions belong in `AeGridView` as JSON. Selection and the active cell already tolerate rows whose `sourceAt()` is -1 (they are never selected, and the active cell keeps its position when the view changes).

**Export.** No layer needed: a module that walks a `RowView` and a `ColumnLayout` and formats through `CellFormatter`, exposed as a public method on the element. For large exports, chunk the walk.

**Column menus, filter UI, reordering.** A layer. `headerCell(cell, col)` adds a menu button (keep it out of the tab order and open it from `keydown` on the active header cell). The menu changes state only through `host.setSort()`, `host.setFilters()` and `host.setColumnState()`, so events and view state stay consistent (`setColumnState` reports the view-change reason `'column-state'`). Read the current state from `host.columnState()` and `host.element`'s public `sort` and `filters`.

**Server-side and infinite rows.** A `RowSource` whose `isLoaded()` is false for missing blocks. Two contract additions are needed: a public way to assign such a source (a `data` shape or a new property), and a placeholder path in the renderer's row fill when `isLoaded()` is false. Sorting and filtering are then the server's job: the source receives the `PipelineQuery` instead of the local `Pipeline` and reports an identity view over the server's row count. When a block arrives, repaint with changed content.

**Master/detail.** A layer with `transformView` inserting detail rows of its own kind after expanded rows and a `RowPainter` for them, plus a `RowMetrics` implementation with per-row heights (the element currently always creates `FixedRowMetrics`; make that choice replaceable through `GridHost` when this slice starts).

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default.

## Testing

Tests in `test/` cross the public interface only: properties, methods, events, and the shadow DOM through roles, ARIA attributes and CSS parts. `test/helpers.ts` has the fixtures. Large-data tests use typed-array columns; the 200,000-row test is the one that exercises the Worker path, and the consumer smoke test (`scripts/consumer-smoke.test.mjs`) exercises it again from a minified bundle of the packed tarball.

## Known gaps

- DOM order of rows and cells is not visual order (recycling). Screen readers in grid navigation mode use the indices; browse-mode reading order can differ.
- Text sort of a very high-cardinality column still collates every distinct string once (in the Worker).
- Posting a text column to the Worker clones its strings on the main thread (a stall of a few hundred milliseconds for 1M rows, once per column).
- Number filters compare integers beyond 2^53 as doubles.
- Aggregates of pinned columns on group and total rows are positioned under their columns but do not stay pinned while scrolling sideways; the group label does.
- The total row is the last row of the view, not a pinned row.
- Resolving remembered key paths after a pipeline run reads one value per sibling group on the main thread (only for parents that have remembered children): about one pass over the outermost groups when any outermost group is toggled.
- Expansion state of groups beyond the `MAX_TOGGLED` cap, or with keys longer than 500 characters, is not remembered across pipeline runs.
- Tree data: only a parent-id field (no path field), no aggregates rolled up the tree (`group`, `aggregate` and `grandTotal` are not applied while `tree` is set), and levels deeper than 255 are reported as 255.
- Pivot is not implemented.
- Pointer presses on a non-data row are not hit-tested by the grid; the layer that owns the kind handles them in `pointerdown` (its `hit` is null there).
- Only Chromium is tested in this repository's grid suite.
