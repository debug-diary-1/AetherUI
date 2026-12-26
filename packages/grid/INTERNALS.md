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
    edit-spec.ts        cell editing as data: editor validation, locale number parsing, pattern safety, storage rules
    editing.ts          the cell editing layer: the editor element, key flow, writes, undo/redo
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
    column-groups.ts    layer: column groups model (validation, ancestry, collapsed set) and the group header rows
    messages.ts         the message table: default texts, validated overrides, placeholders and plurals
    row-features.ts     layer: row drag handles and row moves, conditional formatting, cell tooltips
    touch.ts            layer: long-press cell ranges and range handles for touch input
    context-find-notes.ts  layer: the cell context menu, find in grid and cell notes (three parts)
    context-menu.ts     part: the cell context menu as data, its items and actions
    find.ts             part: find in grid (sliced count, lazy next/previous, marks, the find bar)
    notes.ts            part: cell notes (index by row id, marker, popover, editor)
    sheet.ts            layer: forwards to the fill handle, batch editing marks and cell renderers
    cell-spec.ts        column.cell -> a validated renderer description; URL and sparkline rules
    cell-render.ts      cell renderers: one recycled widget per cell element, cell actions, custom registry
    editors-spec.ts     richer editors as data: richSelect, datetime, time, checkbox, spinner, optionsFrom
    editor-widgets.ts   their controls: combobox list, calendar dialog, spinner, on the editing layer's input
    batch.ts            batch editing: the store of staged cells, commit and discard, the mark on staged cells
    fill.ts             fill handle, preview, Ctrl+D / Ctrl+R and the fill as user edits
    fill-series.ts      what a filled source continues with: copy, linear series, pattern
    busy.ts             layer: the visible busy indicator while the pipeline works
    conditional.ts      column.conditional -> rules with a compiled test (filter semantics, one value at a time)
    column-menu.ts      layer: header menu, filter panel and filter row, column reordering, column chooser
    column-ops.ts       the one path for moving, hiding, pinning, auto-sizing and resetting columns (+ events)
    popup.ts            top-layer popup owned by a header cell, placed from an anchor rectangle
    menu.ts             items and keys of a menu (APG menu pattern)
    check-list.ts       virtualized listbox of checkable options (set filter values, column chooser)
    filter-panel.ts     filter editor of one column: condition or distinct values -> AeGridFilter
    filter-row.ts       floating filter control inside a header cell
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

Everything downstream reads rows only through `RowSource`: `rowCount`, `value(sourceIndex, col)`, `rowId(sourceIndex)`, `indexOfId(id)`, `isLoaded(sourceIndex)`, `row(sourceIndex)` and optionally `column(field)` (the stored array of a columnar source). A *source index* is the row's position in the caller's data and is the identity everything else is keyed by (selection bits, active row, index arrays). The caller's data is never copied. It is written through exactly one door, the optional `RowSource.set(sourceIndex, col, value)`, which only the editing layer calls and only for writes the application asked for (see [Cell editing](#cell-editing)).

### Pipeline (`pipeline.ts`, `pipeline-core.ts`)

`Pipeline.run(query)` returns a `RowView` synchronously, or a promise of one (resolving to `null` when a newer request replaced it).

1. `build()` turns the validated query into a serializable `CoreRequest` and lists the key columns it needs.
2. A *key column* is a column reduced to what filtering and sorting need: `{ kind: 'n', data: number[] }` (numbers, epoch milliseconds, 0/1; `NaN` = empty) or `{ kind: 's', data: (string | null)[] }`. Typed-array number columns are used as they are. Keys are extracted once per column per source and cached.
3. Below `WORKER_ROW_THRESHOLD` (50,000 rows) the request runs through a main-thread instance of `pipelineCore()`. Above it, key columns are handed to a Worker (structured clone, never transferring the caller's buffers) and the request runs there. The Worker is a Blob made from `pipelineCore.toString()`, so there is one implementation. If the Worker cannot be created or fails, the pending request finishes on the main thread and the Worker is not tried again.
   - **Hand-over in slices** (`Pipeline.upload`). A column is produced by a `KeyJob` (`keyJob`, `maskJob`): allocation is separate from `fill(from, to)`. The synchronous path fills everything at once; the Worker path fills a range of rows, posts it (`{ t: 'part' }` for text, whose structured clone is the expensive part; the Worker's `appendColumn` assembles the column), and after `SLICE_MS` (16 ms) yields through a `MessageChannel` task so input and painting get their turn. The slice size adapts to what the rows cost. A column counts as present in the Worker (`workerCols`) only when complete; a second request needing a column on its way awaits the same upload (`uploads`); `epoch` (new source, Worker gone) and a changed mask abandon an upload at its next pause.
   - **Exact number filters.** When the column holds integers beyond 2^53 (`isBig`) or an operand is one, `exactFilter` routes the filter through a mask: `maskJob` decides every row with bigint arithmetic into a 0/1 column keyed `mask|<column id>`, and the core filters on `mask == 1`. The mask is recomputed when the operands change. No core change is needed for exactness.
   - **No rows.** A filter of kind `invalid`, or one `coreFilter` cannot translate, makes `run()` return an empty view at once: a filter that cannot be evaluated never leaves rows unfiltered.
4. Stages inside `pipelineCore` share one contract: **take the current index (`Uint32Array` of source indices, `null` = all rows in source order) and return a new one; never touch rows.**
   - `filterStage`: builds one predicate per column filter plus the quick filter and keeps passing rows in ascending source order.
   - **Dictionaries** (`dictOf`). A stored column can be dictionary-encoded once: `dict` (distinct values, index 0 = empty) and `codes` (one per row). Text filters and the quick filter then decide once per distinct value and look rows up by code. For filters the build gives up early on columns with mostly distinct values (`dense`); those are scanned row by row against a cached lower-cased copy (`lowerRows`). Sorting forces the dictionary.
   - **Quick filter** (`quickPredicate`). Per word: dictionary columns become hit tables; number, date and boolean columns are consulted only if the word consists of characters their text can contain (the same test prunes them in `Pipeline.build`, so they are not even handed over); number and date columns without a dictionary are searched as text joined by line feeds in blocks (`blocksOf`, built once per column; one `indexOf` over a block replaces a conversion and a search per row, and a word cannot match across rows because it contains no white space), with date text written by `isoCodes` without creating a `Date`; above 4,000,000 rows that text is not kept and such columns are scanned row by row. Per row, tables are checked first, then row marks, and the scan stops at the first hit. Which rows match is unchanged from the plain definition (lower-cased raw text contains the word); `test/sort-filter.test.ts` checks that against a reference.
   - `sortStage`: converts every sort key to a numeric key array and applies one stable LSD radix pass per key, least significant first. Empty keys are split off and appended at the requested end. Text becomes collation ranks (`sortKeys`): the distinct strings are sorted natively by code units, which is the result for `binary` and a head start for the collations, then by the collator; equal strings share a rank, so the outcome depends only on the collation, not on the pre-sort. Ranks are cached per column and collation.
5. The result is wrapped in `IndexView`. No filter and no sort gives `IndexView(null, n)`, which costs no memory.

`pipelineCore` must stay self-contained: no imports, no references to module scope, and only syntax that needs no helper functions after transpilation (no object spread, no `async`, no classes). The consumer smoke test runs it minified.

Design choice: a Worker with a synchronous fallback for the computation, and time-slicing only for handing columns to it. Rough numbers on a busy 4-core dev machine for 1M row objects with 14 columns (dev build; not a benchmark): sorting a column of 1M distinct URL-like strings with the default collation ~4.5 s (was ~6.7 s before the pre-sort and dictionary), `binary` ~2.3 s; longest main-thread task during a text sort under 100 ms (was 250-370 ms); quick filter for a word ~0.1 s once the columns are in the Worker (was 1.1-1.6 s), for a number or date fragment ~0.2 s (was ~2.3 s); the first quick filter, which hands the text columns over, ~1.2 s (was ~3 s), and the first one with digits, which hands over the number and date columns and joins their text, ~1 s.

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

`ScrollScale.virtualTop` is the exact top of the viewport in unscaled pixels; rows are drawn from it. Below `MAX_BODY_HEIGHT` (8,000,000 px) it equals the DOM `scrollTop`. Above it, how a position came about decides which of the two is the truth:

- **A position the grid did not create and no gesture explains** (`scrollTop` assignment, `scrollTo`, scrollbar drag, scrollbar buttons): `scrollTop` is the truth and `virtualTop` is its proportional image (`place()`): 0 is row 0, the DOM maximum (within 1 px) is the last row. The grid never writes `scrollTop` in answer to such a position, and a size change keeps it (`resize()` maps it again instead of re-projecting).
- **A wheel or touch gesture** (a `wheel`/`touch*` event on the viewport within the last 400 ms, `GESTURE_WINDOW`; touch momentum extends it) that moved no further than the gesture can account for: `virtualTop` moves by the same number of pixels, so content scrolls 1:1 and `scrollTop` drifts from the proportional position. "Can account for" is one viewport height, or the gesture's *reach* when that is more: the element adds up `|deltaY|` of the wheel events (lines and pages converted generously; Ctrl+wheel is a zoom and adds nothing) and the finger travel between `touchmove`s, subtracts what was scrolled, and passes the rest to `ScrollScale.scrolled()` as `allowance`; a fling, which has no events, is allowed three viewports per scroll step. Before this, a single wheel step taller than the viewport fell through to the proportional mapping and moved the rows by `virtualHeight / bodyHeight` times its delta (four times at one million rows). A `pointerdown` whose target is the scroll container itself (its scrollbar) ends the gesture window, so a scrollbar drag right after a wheel step is a position. When such a gesture reaches a physical end before the virtual one, and 160 ms after it stopped, `scrollTop` is re-anchored to `project(virtualTop)`; the rows do not move.
- **The grid's own moves** (`moveTo`: keyboard, `scrollToRow`, reveal) set `virtualTop` exactly, project it, and absorb the browser's rounding into `offset`.

The scroll handler (`_onScroll`) runs on scroll events and once more in an animation-frame callback that every scroll event re-registers. Registered that late, the callback runs after the page's own frame callbacks, so a position a page assigns inside `requestAnimationFrame` is painted in the same frame (from the second frame of such a loop on; the first is only known through its scroll event).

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

### Grouping hooks in the contracts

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

Feature slices are built **against `internal/contracts.ts` only**. A slice adds its own module, registers it with one line, and keeps its edits to `ae-grid.ts` and `renderer.ts` to its public members and to what the contracts need. If a slice needs something the contracts do not offer, the change is to add it to `GridHost` (and implement it in `AeGrid._host()`), not to reach into the element.

| Seam | Contract | Use it for |
| --- | --- | --- |
| Layer | `GridLayer` + `layerFactories` in `internal/layers.ts` | A feature. One factory per feature, one line in `layerFactories`; the grid creates one layer per instance and calls `connect(host)` after its first render. |
| Host | `GridHost` | Everything a layer may do: read `layout`, `view`, `dataView` (every filtered data row, also those of collapsed groups), `source`, `metrics`, `scrollOffset`, `virtualTop`, `scrollX`, `viewportWidth`, `bodyHeight`, `locale`, `active`; `text()`, `value()`, `format()`, `cellElement()`, `column()`; `setActive()` (with `reveal: false` to leave the scroll position alone), `repaint()`, `refreshView()`, `emit()` (optionally cancelable), `setRowPainter()`, `setCellSelected()`, `setSort()`, `setFilters()`, `setGroup()`, `columnState()`, `setColumnState()`, `setHeaderExtra()`, `distinct()`; `suspendKeys()`, `setCellReadOnly()`, `cellsChanged()`, `applyUserEdits()`; `scrollBy()`, `viewChanged()`; `body` as the parent for overlays that scroll with the rows, `overlay` for role-less overlays that do not scroll; `element` for public properties. |
| Input | `GridLayer.keydown(event, active)`, `GridLayer.pointerdown(event, hit)`, `GridLayer.navigated()` | Take a key or pointer press before the built-in handling. Return `true` to consume it (the grid then prevents the default for keys). Layers are asked in `layerFactories` order. |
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
// internal/notes.ts
import type { CellRef, GridHost, GridLayer } from './contracts.js';

export function notesLayer(): GridLayer {
  let host: GridHost;
  return {
    name: 'notes',
    connect(h) {
      host = h;
    },
    keydown(event, active: CellRef | null) {
      if (event.key !== 'F9' || !active || active.row < 0) return false;
      // act on host.cellElement(active.row, active.col.col.id)
      return true;
    },
  };
}

// internal/layers.ts: add it to `layerFactories` at the place its key claims call for
```

### The layers together

`layerFactories` is `[groupingLayer, contextFindNotesLayer, editingLayer, columnGroupsLayer, columnMenuLayer, rowFeaturesLayer, rangesLayer, touchLayer, sheetLayer, advancedFilterLayer, sideBarLayer, formulasLayer, busyLayer]`, and **the order is behaviour**: `keydown` and `pointerdown` go to the layers in that order and the first that returns `true` owns the event; `afterPaint`, `extendQuery`, `transformView` and the cell decorators (`GridHost.addCellDecor`) run in the same order. After every `keydown` declined, the layers are asked once more through `fallbackKey`, before the grid's own handling: that is how the find bar closes on Escape only when no note popover, tooltip or range took the key. The rule is that the narrower a layer's claim, the earlier it goes, and the layer that claims keys everywhere goes last. The comment in `layers.ts` has the reasons per layer; in short:

| Layer | Claims | Why there |
| --- | --- | --- |
| grouping | Enter, Space, ArrowLeft, ArrowRight without modifiers, on a group row or on the tree cell of a tree row; the backward arrow on the first cell of a row inside a group (to its group row); presses on non-data rows | Before editing, so Enter on a group row toggles it and never starts an edit; before ranges, so the plain arrows there are not navigation. |
| context-find-notes | Shift+F10 and ContextMenu on a body cell; Ctrl/⌘+F on a cell or a header cell; F3 and Shift+F3 while a find is set; Shift+F2 on a data cell; Escape while a note popover shows; through `fallbackKey`, Escape while the find bar is open and nothing else took it | After grouping, whose claims are disjoint. Before editing, because editing takes F2 whatever the modifiers, and Shift+F2 is the note's. Before row features and ranges because of Escape: a note popover goes first. It claims no pointer press. |
| editing | Enter, F2, Backspace, Delete and printable keys on a data cell (`begin()` refuses rows that are not `ROW_DATA`), except Enter on a cell whose column shows a link or a button (`column.cell`), which it leaves to the sheet layer; Space on a `checkbox` editor cell; Ctrl/⌘+Z/Y anywhere; everything while an editor is open (through `suspendKeys`, so no layer is even asked) | Before ranges, which would take Escape and Ctrl+A and clear the range on navigation. |
| column groups | Plain ArrowUp on a column header that has a column group above it (focus moves to the group's header cell, an element of the layer that handles its own keys and stops them) | As narrow as the column menu's claims and disjoint from them. Before the column menu because its `afterPaint` reserves the height of the group rows (`setHeaderRows`), which the menu's popups and the ranges overlay are placed below. |
| column menu | Chords on the header row only (Alt+ArrowDown, Shift+F10, ContextMenu, F2, Ctrl/⌘+Shift+ArrowLeft/Right) | Before ranges, so a keyboard column move is not read as a range extension, and so its `afterPaint` has reserved the filter row's height before ranges positions its rectangles. Popups and filter inputs stop their own key events. |
| row features | Alt+ArrowUp/ArrowDown on a data row while `rowDrag` is on; presses on a cell of the row drag column; Escape only while its tooltip shows | Its key claims are disjoint from every other layer's (nothing else uses Alt with the vertical arrows on a body row). Before ranges because of Escape: the first Escape dismisses the tooltip, the next clears the range; and because a press on a drag handle must not start a range drag. After editing, so an open editor (which suspends keys) is never interrupted by a row move. |
| ranges | Escape while a range exists, Ctrl/⌘+A, Shift+navigation; clears the range on plain navigation; drag | Last: the only claims not tied to a kind of row. |
| touch | Nothing: it watches touch presses on data cells for a long press and leaves them to the grid; its range handles take their own presses | After ranges, because its `afterPaint` places the handles from the ranges resolved in the same paint. |
| sheet (fill, batch, richer editors, renderers) | Ctrl/⌘+D and Ctrl/⌘+R on a data cell while `fillHandle` is on; Enter on a link or button cell and Space on a button cell (also in editable columns and with row selection on); presses on the fill handle | After ranges and touch: the fill handle is placed from the ranges resolved in the same paint, and no layer before it answers its keys (editing declines Enter on widget cells and every Ctrl chord but Z and Y, ranges every one but A). Its decorator (the pending mark) runs after the row-features and notes decorators. |
| advanced filter | Nothing on cells (its bar and builder handle their own keys); `extendQuery` adds `advanced` and `rowFilter` | After the layers with claims. Before the side bar, whose Filters panel opens the builder through the element. |
| side bar | Nothing on cells (tabs, tree and zones handle their own keys) | After the advanced filter; both draw into the chrome row and the bar is laid out first. |
| formulas | Nothing; it wraps the row source with the calculated columns and decorates error cells | Last of the decorators, so a formula error's description is added beside a note's and a pending mark's (see `cell-attrs.ts`). |
| busy | Nothing (no key, pointer or paint hook; it watches `aria-busy`) | Anywhere; last. |

A layer that answers a plain navigation key (an arrow, Home, End or a page key without modifiers) by moving the active cell keeps that key from the layers after it. `_onKeyDown` then calls `navigated()` on those layers; ranges clears its range there, as it does for navigation it sees itself. Keys that toggle (Enter, Space, an arrow that opens or closes) do not move the active cell and leave ranges alone.

Layers do not import each other. Where one needs another, it goes through the element's public interface or through `GridHost`:

- ranges reads group rows for `groupRows` copies and exports through the element's `getRow()` (`snapshot()` in `ranges.ts`), and the filtered data rows through `GridHost.dataView`;
- ranges hands an unprevented paste to editing through `GridHost.applyUserEdits()` (null unless `editMode` is `apply`), see [Paste](#paste);
- editing reads the selected ranges for Delete through the element's `ranges` property;
- the column menu changes the grouping through `GridHost.setGroup()`;
- grouping needs nothing from editing: `Pipeline.cellsChanged()` reports an edit to a grouped or aggregated column like one to a sorted column (their keys are in the query's `needed` set), and the query runs again.

`test/integration.test.ts` holds the tests of these interactions; a new layer adds its cases there.

New public surface (properties, events, column or view JSON keys) still has to be added to `ae-grid.ts`, `types.ts`, the README and the tests; keep that part of a slice small and separate from its layer.

### How to add…

**Cell editing.** Built; see [Cell editing](#cell-editing) below.

**Range selection and clipboard.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export).

**Grouping, aggregation, tree, pivot.** Grouping, aggregation and tree data are built; see [Grouping, aggregation and the total row](#grouping-aggregation-and-the-total-row). Pivot can be a group stage over row keys and column keys whose aggregates become generated columns.

**Export.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export). A further format is a `RowSink` (`cell-io.ts`) plus a method on the ranges layer.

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

## Column groups

`column-groups.ts` is one layer with two halves.

**Model (works before the grid has rendered).** `setGroups()` validates `grid.columnGroups` into `GroupNode`s (id, header, level, parent, `collapsible`, the `collapsedShows` set, all descendant column ids) and a `paths` map from column id to its ancestors, outermost first. Recursion is bounded by the depth cap (5), so cyclic input ends there; the number of groups (500) and of entries looked at (6,000) is capped too. A column belongs to the first group that names it. The collapsed groups are a set of ids as requested (`view.collapsedColumnGroups`); ids that match no collapsible group have no effect and are not reported by `viewState()`, which returns nothing while no group is collapsed. The element reaches the model through `ColumnGroupsLayer` (`setGroups`, `groups`, `pathOf`, `suppressed`, `setCollapsed`, `collapsedIds`, `onToggle`).

**Collapsing does not use `hidden`.** `ColumnModel.suppressor` is a function the layout derivation calls with the columns that are not hidden, in display order; it returns the ids to leave out. `suppressed()` makes two passes over those columns: the first records, per collapsed group, its first shown column and whether any `collapsedShows` column is shown; the second keeps a column only if every collapsed ancestor keeps it. A collapsed group whose kept column was taken away by a collapsed group inside it gets its first column back, so a group never disappears. `ColumnModel.refresh()` invalidates the layout when the answer changes (the `columnGroups` setter, `applyView`, `onToggle`). `getState()` does not see any of it, so `view.hidden`, the visibility events and the chooser are unaffected.

**Rendering.** `afterPaint` calls `render()`, which returns after a few comparisons unless the layout version, the model version, the header height or the set of group cells in sight changed. `computeRuns()` (once per layout and model version) walks the three regions and produces, per level, the *runs*: maximal sequences of adjacent laid columns with the same group at that level. One run is one header cell. That single rule gives the split on pinning and on reordering, and bounds the work at columns × levels. A run with nothing deeper under any of its columns gets `rowSpan = depth - level`.

The DOM is one `div[role=row][part=header-group-row]` per level, inserted into the header row group before the column header row. Pinned cells live in zero-width `position: sticky` holders (`role="presentation"`) at the two edges; unpinned cells are absolutely positioned children of the row at `leftWidth + x`, exactly like body cells, and only the runs intersecting the visible range ± 300 px exist (plus the one that has focus). Row 0 also has two sticky backdrops as wide as the pinned regions and as tall as all group rows (z-index between unpinned and pinned cells), because a pinned region can have gaps where a column has no group. A cell's element is keyed by level, group, region and the ordinal of the run within that group and region, so collapsing or resizing reuses the focused element. The label of an unpinned cell is `position: sticky` so a group wider than the viewport keeps its text in sight (the cell uses `overflow: clip`, which does not make it a scroll container).

**The header-row hook.** `GridHost.setHeaderRows(rows, height)` is the counterpart of `setHeaderExtra`: rows *above* the column header row. The element adds the height to `--_hh`, exposes it as `--_gh` (the column header row is `calc(100% - var(--_gh))` tall), subtracts it from the body height, includes it in the geometry key, and passes `headerRows` to the renderer through `RenderState`, which writes `aria-rowindex = view index + 2 + headerRows` on body rows and `headerRows + 1` on the column header row; `aria-rowcount` follows. The three places that read `aria-rowindex` back (`grouping.ts` twice, `editing.ts`) subtract `host.headerRows`. `GridHost.headerOffset` is the height, used by the chooser's anchor.

**Focus.** The active-cell model is not extended above row −1. A group cell is the layer's own focusable element (not a `.cell`, so `_paint` never refocuses over it and `_onFocusIn` ignores it); its row stops `keydown`, `click`, `pointerdown` and `dblclick`, so the grid never reads a key on a group cell as the active cell's (Enter would sort). The layer's `keydown` hook takes ArrowUp on a column header and focuses the run covering that column at the deepest level; from there the row's own listener moves by `navColumn` (the column vertical movement returns to) and `runAt(level, columnIndex)` (binary search). While a group cell has focus it has `tabindex="0"` and the active cell `-1` (`swapTabStop`, re-asserted after each paint because the renderer restores the active cell's tab stop when the active cell changes), and `focusout` swaps back. A focused cell that leaves the rendered range during a deliberate move is replaced by its target; one whose run disappeared gives focus to the active cell.

**Other layers.** `GridHost.columnGroupPath(columnId)` is what the column chooser (headings, `CheckItem.level` and `mixed` in `check-list.ts`) and the writers use. `CellSnapshot.groupLines(block)` (set by `ranges.ts` for `groupHeaders: true`, built by `groupHeaderLines()` in `cell-io.ts`) gives `ClipboardWriter`, `CsvWriter` and `XlsxWriter` the lines to put above the column headers.

## Row features

Four small features share `row-features.ts` (one layer) and a few hooks.

**The grid's own columns.** `ColumnModel.setRowColumns(dragHeader, numberHeader, numberWidth)` puts `ae-grid:rowdrag` and `ae-grid:rownum` in front of the selection column in the left region. They are `Col`s with `special: 'rowdrag' | 'rownum'` (`'select'` is the third), built like the selection column, so every place that skips `col.special` (sorting, menus, resize, ranges, the chooser, `getState`) already skips them; user ids starting with `ae-grid:` are rejected. The renderer never pools their cells and asks `RenderState.specialText(viewIndex, col)` for their text: the row number is `viewIndex + 1`, so it costs nothing per row and needs no pass over the view. The element recomputes the number column's width from the digit count of `rowCount` at the start of `_syncGeometry`. For `rowNumbers: true` in an export, `planExport` prepends `rowNumberColumn()` to the block and `cellValue()` answers it from `CellSnapshot.rowNumber`, which both row walkers set before each `sink.row`.

**Cell decoration.** `GridHost.addCellDecor(fn)` registers a function the renderer calls after it wrote a cell's text (`RenderState.cellDecor`; the element calls the decorators of all layers in layer order, see below). It is the only per-cell hook, so it must stay cheap: for a column without rules and a cell without recorded state it returns after two checks. Rules are compiled once per `columns` assignment by `normalizeConditional()` into closures over one value; they mirror `pipeline-core.ts` (blank handling, lower-cased text, whole-day date bounds) so "the rows a filter would show" and "the cells a rule marks" are the same set. What a cell currently shows is remembered in a `WeakMap<HTMLElement, { tone, bold }>`: cells are recycled across rows and columns, so the decorator writes attributes only when the state differs and removes them when no rule applies. Tone descriptions are hidden spans in the overlay (not in the grid's accessibility tree; `aria-describedby` reads hidden targets).

**Row moves.** Pointer drags start in the layer's `pointerdown` on a `rowdrag` cell and run on `window` listeners; the drop slot comes from `metrics.indexAt(virtualTop + pointerY)`, never from the DOM, and the indicator is positioned at `metrics.top(slot) - scrollOffset` inside the body like a row. Auto-scroll uses `host.scrollBy` once per frame. Alt+Arrow goes through the layer's `keydown`. Both end in `requestMove(from, to)`: it emits the cancelable event and then calls `GridHost.moveSourceRow(fromSource, toSource)`, which the element answers only in apply mode. Moves are allowed only when nothing reorders or removes rows (no sort, filter, quick filter, group or tree), which is exactly when view index and source index are the same order; that is why the source can be moved by `RowSource.move()` (`Array.prototype.splice`; `copyWithin` per column for columnar data, O(distance) per column) and no pipeline run is needed. Because source indices are row identity for the selection and the active cell, the element remaps both through the permutation of the move and replaces the source through `_setSource()`, the same path as a `data` assignment (sort keys and the edit history are dropped).

**Tooltip.** One `div[role=tooltip][popover=manual]` at a time, appended to the cell it describes (the grid role may only own rows; the pointer can travel onto it without leaving the cell) and shown in the top layer so the cell's clipping does not apply. It is positioned once from the cell's rectangle and removed on any paint where the cell, the scroll position or the row changed, on `focusout`, `pointerout`, a press and Escape (the layer claims Escape only while a tooltip shows, which is why it sits before `rangesLayer`). `scrollWidth > clientWidth` is read only when the delay expired, for one cell.

## Busy indicator and main-thread work around the Worker

**Indicator.** `busy.ts` is a layer with only `connect` and `disconnect`. The element already sets `aria-busy` when `_runPipeline` gets a promise and removes it in `updated()` once the result is adopted; the layer watches that attribute with a `MutationObserver`, starts a 150 ms timer when it appears and removes timer and indicator when it goes. The indicator is a role-less, `aria-hidden` child of `base` (`part="busy"`), absolutely positioned at `--_hh`, with `pointer-events: none`; it is announced once per appearance through the shared live region. No hook in the element was needed, and `loading` (which also sets `aria-busy`) is left to its own overlay.

**Where the main thread was held.** Looking for the stalls reported at one million rows, a table of row objects (names, prices, quantities, dates) was sorted and filtered in a page with a `longtask` observer and timers around the element's and the pipeline's methods, each change started from its own task (a change made from a devtools evaluation is not a task and is not reported). Two places accounted for every long task seen, and both scale with the machine:

- **Building the request read a whole number column synchronously.** `build()` asks `isBig(col)` for every number column it sorts, filters or aggregates by, and the first question called `keyColumn(col)`, which converts all rows in one go. For row objects that was the whole of the stall on the first numeric sort (a typed array is its own key and costs nothing). `run()` now collects those columns (`unscanned()`), reads them through `scanColumn()` in slices with `pause()` between stretches, and only then calls `compute()`, the former body of `run()`. The promise it returns is settled by the scan's continuation, or with null by `cancel()` when a newer request or a new source arrives, exactly as a request in flight is. Cells written while a column is read bump the same `edits` counter the hand-over uses, and the scan starts over.
- **Slices of the hand-over could be long.** A slice was sized by doubling while it took under 4 ms, up to 131,072 rows, and a stretch ran until 16 ms had passed; one `postMessage` of tens of thousands of strings then took longer than the whole budget on a slow machine. Slices now start at 1,024 rows, double while they take under 1.5 ms, halve above 3 ms (`SLICE_TARGET_MS`), stop at 65,536 rows, and a stretch ends after 8 ms (`STRETCH_MS`). Total time did not grow in the runs made: the pauses are message-channel turns.

What arrives from the Worker is a transferred index array; adopting it, the layers' `transformView` and one paint of the visible rows stayed in the low milliseconds in every run. Still on the main thread by design and documented: exact ranks of a column with integers beyond 2^53, and a pipeline run below 50,000 rows.

`test/responsiveness.test.ts` checks the slicing without a clock (rows are accessors that count how many are read per turn of the event loop) and observes long tasks at one million rows with a tolerant bound, because the test machine is shared. No timing figure from these runs is a benchmark.

## Localisation

`messages.ts` holds `DEFAULT_MESSAGES` (key → English text, `as const`, so `MessageKey` is checked by the compiler at every call site) and `MessageTable`: the validated overrides of one grid plus the lookup `text(key, params?, plural?)`. Everything reaches it the same way: `GridHost.msg` for layers, `Renderer.msg` for the three labels the renderer writes, an optional `msg` argument (default `defaultMsg`) for the pure modules that build UI or validate without a host (`filter-panel.ts`, `filter-row.ts`, `edit-spec.ts`), and `this._messages.text` in the element. There is no other source of user-visible text; `test/localisation.test.ts` marks every message, header and value and fails on any unmarked text, label, placeholder, title or announcement in the states it visits.

- **Validation** (`MessageTable.set`): a plain object only; own keys only; a key must be a default key, optionally followed by `#` and a plural category; values must be strings and are cut at 500 characters. The loop stops after as many entries as there are keys times plural forms, so the work does not depend on the input's size. Overrides live in a `Map`, so `__proto__` and friends are just unknown keys.
- **Placeholders** are filled by one regular expression over the text; only names the caller passed are replaced, everything else stays as written. Values are inserted as text and end up in `textContent`, attributes or the live region, never in markup.
- **Numbers are written as the caller gives them.** Call sites that grouped digits before (`ranges.ts` with `toLocaleString(locale)`) still pass grouped strings and name the plural count as the third argument; call sites that wrote plain numbers still do. The texts of the default table are therefore exactly what the grid said before the table existed.
- **Plurals**: `key#category` with the category from `Intl.PluralRules(locale)` of the count; the lookup order is override of the variant, default of the variant (unless the plain key is overridden), override of the key, default of the key.
- **Composed messages** take their parts as parameters (`rangeSelected` gets `{rows}` and `{columns}`, which are `nRows` and `nColumns` messages), so word order is the translator's.
- **Header cells** are built once per column (`headerCell` hooks write labels into them). The `messages` setter therefore calls `Renderer.resetHeader()` and paints, restoring focus to the active cell when its element was one of those replaced. Body checkboxes are relabelled on fill (they are reused), using the cell record's `shown` slot to write only on change.

**Right to left** needed no new mechanism: layout uses logical properties, `scrollX` is `Math.abs(scrollLeft)`, and navigation multiplies by `_rtl ? -1 : 1`. The slice adds the proof (`localisation.test.ts`, pinned columns at 100,000 rows) and keeps its own additions logical: group header cells, range handles, row columns, the touch hit test and the busy indicator.

## Touch

`touch.ts` is a layer without key claims. It watches `pointerdown` events of type `touch` on data cells (it never claims them, so a tap is still a click) and starts a 450 ms timer; a move of more than 10 px or the end of the pointer cancels it. When it fires, the layer sets a one-cell range through `GridHost.setCellRanges(ranges, 'user')` (the ranges layer's own `setRanges`, so validation, events and the overlay are shared), makes the cell active, and enters *selecting*: `pointermove` extends the range to the cell under the finger, found from `metrics.indexAt()` and the column layout, never from the DOM, and `host.scrollBy()` scrolls once per frame at an edge.

**Keeping the browser from panning.** A pan is decided by the browser from `touch-action` at `touchstart`, long before the long press is known. The layer therefore keeps one non-passive `touchmove` listener on the host for the lifetime of the grid and calls `preventDefault()` only while it is selecting or while `base` carries `data-reordering` (a column drag, `column-menu.ts`) or `data-row-dragging` (a row drag, `row-features.ts`). As long as the first `touchmove` of a sequence is not cancelled, the browser pans as usual and sends `pointercancel`, which ends the pending press. The cost of a non-passive listener is that the browser waits for the main thread before it starts a pan; the handler is two checks. The browser's own long press (`contextmenu` on Android) is taken as the same signal: it starts the range early and is prevented.

**Handles.** After touch input (`coarse`, set from the pointer type of the last press) `afterPaint` places two `div[part=range-handle]` in the body at the corners of the last resolved range (`grid.ranges`, the public getter), with the same region arithmetic as the range overlay: a corner under a pinned region or outside the viewport hides its handle. They are `aria-hidden`, `touch-action: none`, and handle their own `pointerdown` (stopping it), which re-enters *selecting* with the opposite corner as the anchor. The layer is last in `layerFactories` so its `afterPaint` sees the ranges the ranges layer resolved in that paint.

**Header drags.** `column-menu.ts` used to ignore touch. A touch press on a header now creates the same `Drag` with a `hold` timer; `beginDrag()` (shared with the mouse path) runs when it fires or when the browser sends `contextmenu`, and a move before that drops the drag so the browser pans. A hold that ends without a move opens the column menu, after a zero timeout: the compatibility mouse events a browser may still send for the touch would move focus to the header and close the menu.

**Coarse pointers, reduced motion, forced colors** are CSS only (`styles.ts`, the touch and pointer block): `@media (pointer: coarse)` grows header targets and reserves `padding-inline-end` for the resize handle with `:has()`; `prefers-reduced-motion` cuts every animation and transition in the shadow tree to one near-instant iteration; `forced-colors` redraws tinted states as outlines in system colors and opts specific marks out with `forced-color-adjust: none`.

Tests drive this with real input: `test/input.ts` sends wheel steps (`page.mouse.wheel`), touch points (CDP `Input.dispatchTouchEvent`) and media emulation through the `ae-grid-input` command that `web-test-runner.config.mjs` defines. Synthetic `WheelEvent`s and `TouchEvent`s do not scroll or pan, which is how the scaled-wheel defect stayed unseen.

## Context menu, find and notes

One layer, `context-find-notes.ts`, made of three parts that are each a module: `context-menu.ts`, `find.ts`, `notes.ts`. They share one line in `layerFactories` and one cell decorator; the layer's `keydown` asks notes, then the menu, then find. Public surface on the element: `contextMenu`, `find`, `notes`; `openContextMenu`, `closeContextMenu`, `openFind`, `closeFind`, `findNext`, `findPrevious`, `showNote`, `editNote`, `closeNote`; events `ae-grid-context-menu`, `ae-grid-context-menu-action`, `ae-grid-find`, `ae-grid-note-change`.

**Contract additions** (`GridHost`): `addCellDecor(decor)` is the one way to decorate cells: every layer that needs it registers a decorator in `connect`, and the element calls them in layer order (`_decorAll`; with a single decorator it is passed to the renderer as it is). Decorators share attributes of a cell, so they do not write `part`, `aria-description` or `aria-describedby` themselves: `cell-attrs.ts` keeps one piece per owner (`tone`, `pending`, `formula`, `note`, `tooltip`) and writes the attribute from all of them, so a pending mark keeps a tone's part name and a formula error keeps a note's description. `displayText(sourceIndex, col)` is the text a cell displays, which for a renderer column is what its widget shows (`CellsPart.label`); find searches it. `fallbackKey(event, active)` on a layer is asked after every `keydown` declined; `contentVersion`, a counter that moves whenever cell text may have changed (data, formats, an edit, `repaint(true)`), which find compares to know its match list is stale; and `setWorking(on)`, which makes the element report `aria-busy` for work a layer does in slices on the main thread, so the busy layer shows its indicator without knowing about find. Shared helpers that grew: `menu.ts` (`MenuEntry.items` for submenus, `MenuEntry.icon`, a roving tab stop, type-ahead on the label only), `popup.ts` (`role: 'search'`, `persistent`, `alignEnd`, text areas keep the browser's menu), and `clipboard.ts` (the header line is passed through `guardFormula` before it is used for both flavours; the HTML header cells were unguarded before).

**Context menu.** `normalizeContextMenu()` turns the property into `false`, `null` (the default list) or a bounded tree of items; nothing of the description is kept but strings and booleans. The part listens to `contextmenu` on `host.overlay` (a right click; a `contextmenu` the browser sends for the keyboard has no pointer position and opens at the cell), claims Shift+F10 and the ContextMenu key in `keydown`, and watches touch `pointerdown` for the long press. Opening: an open editor is committed through the element's `stopEditing()`; the cell becomes active with `setActive`; `ae-grid-context-menu` is emitted; the items are decided once from a `Target` (row kind, column, ranges, what the element's public properties say) and built with `buildMenu()`; `openPopup()` puts the menu inside the cell (`role="grid"` may only own rows). Submenus are `div[role=menu][popover=manual]` siblings of their item, so they are still inside the cell and the parent menu's `focusout` does not see focus leave. Actions call the element's public methods (`copy`, `paste`, `exportCsv`, `startEditing`, `expandAll`, …) or `column-ops.ts` with source `'user'`; "Clear cells" and "Select all" dispatch the Delete and Ctrl+A key events on the cell, so editing and ranges keep the only implementation of each. `cut` is offered only when `typeof element.cut === 'function'`. The menu closes from `afterPaint` when the scroll position, the view or the cell under it changed.

A finger: the browser's `contextmenu` during a long press is prevented and only marks the press as held; the menu opens on `pointerup`, after a zero timeout, because the compatibility mouse events that follow a touch would move focus and close it. A press that travels more than 10 px is a pan or a range drag and opens nothing, so the touch layer's range gesture and the menu do not fight: press, lift → menu; press, drag → range.

**Find.** `grid.find` is normalised to a `Spec`; `makeMatcher()` builds a function from text to match offsets (an escaped literal as a `RegExp` with `iu` flags when case is ignored, `indexOf` otherwise). Two separate walks, both over `host.text(source, col)`, the same text the renderer writes:

- The **count** (`startScan`) walks the searched rows × columns with a `Slicer` (8 ms slices; the first slice runs synchronously, so small grids answer within the assignment) and stops at `MAX_FIND_MATCHES` (10,000). When it finishes without the cap it leaves the full ordered match list (`rows`, `ords`), and next/previous is a binary search in it.
- **Next/previous** before that, or beyond the cap, is `seek()`: a sliced walk from the current match or the active cell in the asked direction, wrapping once. It does not wait for the count.

The searched rows are `host.view` (rows on display), or `host.dataView` with `expandGroups`; `goTo()` then calls the element's `expandAll()` when the row is not on display. A scan remembers the view, source, `layout.version` and `contentVersion` it was made for; `afterPaint` starts a new one when any differs. Marks are made in the decorator: the renderer keeps writing the cell's text into its own text node, and the decorator empties that node and puts a `span.find-text` of text nodes and `<mark>` elements after it; when nothing matches any more it removes the span and restores `node.data` from the decorator's `text` argument, so the renderer's `shown` cache stays true. `remark()` repaints with `repaint(true)` and bumps the scan's own `contentVersion` so that repaint does not count as a data change.

The quick-filter machinery in the pipeline was not reused: it matches words per row, not a text per cell, and gives row sets for the filtered view only, while find needs cells, order and a position. The Slicer walk reads only displayed text, needs no Worker round trip per keystroke, and never holds the main thread longer than a slice.

The find bar is a `persistent` popup (`role="search"`) owned by a header cell (a pinned one when there is one, so horizontal scrolling rarely unmounts it); `afterPaint` re-homes it with `popup.rehome()` when that cell is recycled, which keeps focus in the field.

**Notes.** `rebuild()` reads the assigned array once into `Map<rowId text, Map<columnId, note>>` (at most `MAX_NOTES` entries looked at). The decorator's lookup is `source.rowId(sourceIndex)` plus two map reads, and exits after two checks when the grid has no notes and the cell never had a marker. A cell with a note gets a `span[part=note-marker]` and `aria-description`; `aria-describedby` is left to row features, which rewrites it wholesale for tones and tooltips. The popover is a `div[popover=manual]` inside the cell, like the truncation tooltip, shown by listeners on `host.body` (`pointerover`/`pointerout`, `focusin`/`focusout`) after `NOTE_DELAY`; the editor is an `openPopup()` dialog. `change()` emits `ae-grid-note-change` and, with `editMode="apply"`, mutates the assigned array and rebuilds the index.

**Disconnect.** `connect()` runs once per layer; `disconnect()` runs every time the element leaves the document. The parts therefore keep their listeners on the grid's own elements for good and release in `disconnect()` only what must not outlive the document: the menu and a pending long press (with its `window` listeners), running find walks, their timers and the find bar, the note popover with its `window` listener and the note editor (unsaved). The find itself and a finished match list survive. `context-menu.test.ts`, `find.test.ts` and `notes.test.ts` each remove and re-append a grid and use the feature again with real input.

**Tests.** `web-test-runner.config.mjs` gained `mouse` (click, move; left, right) and `key` input through the `ae-grid-input` command (`test/input.ts`: `mouseClick`, `mouseMove`, `keyPress`), because a synthetic `contextmenu` or `keydown` does not show that the browser's own menu or find was suppressed, and hover needs a real pointer.

## Range selection, clipboard and export

One layer, `rangesLayer()` in `ranges.ts`, registered in `layers.ts`. The element's public members for it (`cellSelection`, `ranges`, `clipboardOptions`, `copy()`, `paste()`, `exportCsv()`, `exportXlsx()`) are one-line delegations to the layer, found by its name. Export lives in the same layer because copy, paste and export all read "the selected cells or the view" and share one reader.

### Contract additions

- `RenderState.cellSelected?(viewIndex, columnIndex)` and `GridHost.setCellSelected(test | null)`: while a test is set, `Renderer.syncCellSelected()` writes `aria-selected` on every rendered data cell at the end of each paint, changing only what differs (the value is cached per cell record). It runs after every paint, so recycled cells never keep a stale value, and it costs nothing while no test is set. When the test is removed, one pass clears rendered and pooled cells. The host gets `aria-multiselectable` while a test is set (`_syncMultiselectable()`).
- `GridHost.virtualTop`, `scrollX`, `viewportWidth`, `bodyHeight`: scroll geometry for overlays and for mapping pointer coordinates to cells that are not rendered.
- `GridHost.format(value, col)` and `GridHost.locale`: the grid's formatter and locale, for values read from a snapshot.
- `GridHost.setActive(row, colId, focus, reveal?)`: `reveal: false` focuses the active cell without scrolling to it.
- `GridHost.scrollBy(dx, dy)`: scroll by exact amounts (virtual pixels down, CSS pixels towards the inline end). Under scroll scaling an assigned `scrollTop` is a proportional position, so the drag auto-scroll uses this.
- `GridHost.dataView`: every filtered data row in the grid's order, for a whole-view export while groups are collapsed.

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

`pointerdown` records the anchor and listens on `window`. Each move maps the pointer to a cell with `cellAt()`: row from `metrics.indexAt()`, column by binary search in the region under the pointer, so cells outside the rendered window resolve too. Within 12 px of an edge of the body (or beyond it), a `requestAnimationFrame` loop scrolls with `host.scrollBy()` by less than one viewport per frame (exact rows also where the scroll scale maps an assigned `scrollTop` proportionally), which paints, and then extends the range again.

### Reading cells: blocks, snapshot, sinks

`cell-io.ts` defines a `Block` (view rows `top`..`bottom` and a list of `Col`s) and a `CellSnapshot` (blocks plus the `RowView` and `RowSource` current when the operation started, so new data assigned during a long export cannot mix in). `walkSync()` and `walkChunked()` feed data rows to a `RowSink`. A row whose `sourceAt()` is negative (a group row, the total row) is skipped, unless the snapshot has `summary()` and it accepts the row: the sink then gets `SUMMARY_ROW` as the source index and reads the cells through `cellValue()`, which asks the snapshot's `summaryValue(col)`. `SummaryText` marks text that stands in a cell as it is whatever the column's type (the group label, a count). The ranges layer builds such a snapshot for `groupRows: true` from the element's `getRow()`. A copy or export in slices reads group rows as they are when it reaches them, so expanding or collapsing while it runs changes what is written. `walkChunked` checks the `Slicer` every 64 rows and yields when 10 ms have passed. The slicer yields through a `MessageChannel` (no minimum delay) and every fourth time through `setTimeout`, so timers are not starved; it throws an `AbortError` when its signal aborts. Sinks: `ClipboardWriter`, `CsvWriter`, `XlsxWriter`.

Text rules (`formattedText`, `rawText`) return the text and whether it is `typed`, meaning it came from a number, bigint, boolean, `Date`, or a numeric string in a number column. The formula guard is applied only to text that is not typed, which is why negative numbers are never prefixed.

### Copy

`copyCells()` decides by size. Up to 50,000 cells it builds synchronously and, for a `copy` event, uses `event.clipboardData.setData()`. Above that it prevents the event's default, builds with `walkChunked`, and calls `navigator.clipboard.write()` immediately with a `ClipboardItem` whose values are promises of the blobs, so the call happens inside the user's gesture. `writeDeferred()` falls back to `writeText()` when rich content is refused or promise values are not supported, and resolves `false` rather than rejecting. A new copy aborts one that is still running. The `copy` and `paste` listeners are on the element (not the shadow root) and ignore events that do not come from the body or that come from an editable element.

### Paste

`parseDelimited()` is a small state machine (quoted fields, CR/LF/CRLF, a cap on cells). `ValueParser` reads `Intl` once per paste for the locale's separators, digits and date order. The layer computes the target rectangle and the fill, builds `changes` and `rejected`, and dispatches a cancelable `ae-grid-paste`.

What follows an unprevented event is `applyPaste()`: `detail.changes`, as the listeners left it, is resolved to source indices and columns and handed to `GridHost.applyUserEdits()`. With `editMode="request"` that returns null and nothing is written. With `editMode="apply"` the editing layer's `applyUser()` checks every cell like a user edit (`canEdit`, then `parseEdit` on the control state the value corresponds to, see `rawFor()`), writes the rest through its single write path as one undo step, and returns the refused cells, which the ranges layer appends to `detail.rejected`; `detail.applied` is the count. No `ae-grid-cell-edit` is dispatched for a paste.

### Export

`planExport()` validates the options and builds the blocks (for `scope: 'view'` without `groupRows` over `host.dataView`, otherwise over `host.view`); both writers run through `walkChunked`. CSV collects strings in pieces of 256K characters and makes the `Blob` from the pieces. XLSX (`xlsx.ts`) has two parts:

- `ZipWriter`: files are stored, or deflated with `CompressionStream('deflate-raw')` when the platform has it. CRC-32 is computed incrementally while writing, and the local header is created when a file is closed and its sizes are known, so there are no data descriptors and no ZIP64 (sizes are checked against a 4 GB limit).
- `XlsxWriter`: `[Content_Types].xml`, the two relationship parts, `workbook.xml` and `styles.xml` are written first (styles are known from the columns), then `sheet1.xml` row by row. Sheet XML is encoded in pieces of 128K characters and handed to the ZIP file between slices (`drain()`), so with compression only deflated bytes are kept. Cells carry `r` references; strings are inline, so there is no shared-strings pass.

### Limits

`MAX_RANGES` 64, `SYNC_COPY_CELLS` 50,000, `MAX_COPY_CELLS` 20,000,000, `MAX_HTML_CELLS` 200,000, `MAX_PASTE_CELLS` 200,000, `MAX_PASTE_CHARS` 16,000,000, `MAX_EXPORT_CELLS` 50,000,000, `XLSX_MAX_ROWS` 1,048,576.
## Cell editing

`internal/editing.ts` is a layer (`editingLayer`, in `layerFactories` after grouping and the context menu, find and notes layer; see [The layers together](#the-layers-together)); `internal/edit-spec.ts` holds everything about editing that is pure data. The element only forwards its public methods (`applyEdits`, `undo`, `redo`, `startEditing`, `stopEditing`) to the layer and stores the two properties (`editMode`, `readOnlyField`) the layer reads through `host.element`.

### Column data

`ColumnModel` calls `normalizeEditor()` for editable columns, so a `Col` carries `editable`, `editor` (a validated `EditorSpec`, the default for the type when none was given) and `readOnlyField`. `normalizeEditor` caps options (1,000), lengths and `maxLength`, drops bad bounds, and compiles `pattern` only if `isSafePattern()` accepts it: no backreferences, no repeated group containing a variable-length repetition or an alternation, and a bounded product of the choices a backtracking matcher has (lengths of each repetition, alternatives of each group; at most 2^20). With the 256-character cap on pattern-checked text this bounds the regex work, which runs on the main thread at commit.

### The editor element

One `div.editor` (with one `<input>` whose `type` is switched, one `<select>`, and the message element) exists per grid. While editing it is a child **of the active cell's element**. This departs from the earlier advice to put it in `host.body`:

- the accessibility tree then has the textbox inside its `gridcell`, as the ARIA grid pattern prescribes, and axe accepts it (a form control under the `rowgroup` but outside a row is reported as a disallowed child);
- the renderer already guarantees that element exists: the active row is exempt from recycling and the active cell from column windowing. So the editor scrolls with its row, in both directions and in pinned regions, without any positioning code, and "survives scrolling" is the same guarantee as "focus survives scrolling".

Consequences the layer handles in `afterPaint`:

- The renderer may rebind the element (new view, new columns) or pool it. After every paint the layer compares `host.cellElement(row, colId)` with the element the editor is in and moves the editor if they differ, restoring focus and the text selection. A moved or detached editor does not count as blurred (`moving` flag, `box.isConnected`).
- The edit is tied to a **source index**. When `view.sourceAt(row)` no longer matches, the layer takes the row from `host.active` (the grid keeps the active cell on its source row across views), then reveals it with `host.setActive(row, colId, false)`; the grid's own follow logic only acts when a `.cell` has focus. If the row left the view, or the source or the column object changed, the edit is abandoned (closed without commit, announced).
- If code moved the active cell away, the editor commits as on blur.

CSS: `.cell:has(> .editor)` becomes `overflow: visible` (the message hangs below the cell, above it for the last row) with a large negative `text-indent` so the cell's own text, now unclipped, cannot spill over its neighbours; `.row:has(.editor)` is raised above its neighbours; `.body` gets an `overflow-clip-margin` while a message shows.

### Input

- Navigation mode: `keydown(event, active)` opens the editor (Enter, F2, printable key, Backspace) and handles Ctrl+Z / Ctrl+Y. A `dblclick` listener on `host.body` resolves the cell from `data-column-id` and `aria-rowindex` and verifies it with `host.cellElement()`.
- Editing mode: `host.suspendKeys(true)` makes the grid's key handler return at once, before any layer and without `preventDefault`, so every key is the control's own and layer order does not matter. The editor's own `keydown` listener handles Enter, Tab and Escape (prevented and not propagated) and, for any other key, reveals the row. `pointerdown`, `click` and `dblclick` inside the editor are stopped at the editor, so the grid never hit-tests them to the cell.
- `pointerdown(event, hit)` on another cell commits first; with an invalid value it consumes the press, swallows the click that follows, and refocuses the editor.
- `focusout` commits (`finish('none')`), except when the window lost focus or the editor is being moved.

`finish(move)` is the single commit path: `resolve()` parses and validates (`parseEdit` → `toStorable`), the editor is closed **before** the event is dispatched (so listeners can call anything), focus is put back on the cell (except for `none`, where the caller is about to place focus itself), then `request()` dispatches `ae-grid-cell-edit` and, in `apply` mode, writes; then `step()` carries out the move (`down`, `up`, `next`, `prev`, `cell`, `none`) from `host.active`.

A listener may assign `data` during that event. With sorting or filtering active the view is then an empty placeholder until the next update (or until the Worker answers), and reading `host.active` in that state clamps the active cell to the header. So `finish` works out where the move leads before the dispatch (`destination()`: a row id and a column, the same cell `step()` would reach), and when `host.source` changed during the dispatch it does not touch `host.active`: `settle()` waits for the element's `whenIdle()` (reached through `host.element`), finds the row by its id (`source.indexOfId` → `view.viewIndexOf`) and makes that cell active and focused, or edits it. A press on another cell that commits this way is handled the same (the pressed row is found by id). The pending move is dropped when a key or a press reaches the grid first (`moveToken`), when focus went elsewhere, or when the data changed again.

### Writes, keys and the view

`write(items)` is the single write path (apply-mode commits, `applyEdits`, `applyUser` for pastes, `clearCells` for Delete, undo, redo): it skips values equal to the current ones, calls `RowSource.set`, records `{ source, colId, field, before, after }` with `after` read back from the data, and calls `host.cellsChanged(col, sourceIndices)` once per column.

`cellsChanged` → `Pipeline.cellsChanged(col, indices)`:

- one field can have several cached key columns, each possibly on the main thread, in the local core and in the Worker. The plain keys (`text|f`, `number|f`, `date|f`, `boolean|f`) are patched with keys computed by the same converters `keyColumn` uses (`keyValue`); the Worker gets one `{ t: 'patch', id, i, v }` message. `pipelineCore.patch` replaces the stored column entry, so everything derived from the keys is rebuilt by the next run: collation ranks, the dictionary and its lower-cased text, quick-filter text, group codes, tree parents. A typed number column is its own key on the main thread, so only the Worker's clone needs the patch. More than 20,000 cells of one column drop the keys instead (`drop`), and they are extracted again at the next run.
- keys that depend on every value of the column, or that only the main thread can compute exactly, are dropped and rebuilt on demand: exact ranks (`exact|f`), exact values for big-integer sums (`big|f`) and the masks of exact number filters on the field (`mask|<column id>`; a mask remembers its field). A big integer written into a number column marks the field as big whether or not a key is cached.
- a hand-over to the Worker that is under way for one of these ids has already sent some rows. `edited(id)` bumps a counter that `upload()` compares after every pause; when it changed, the hand-over starts over from row 0 with a fresh key job (the Worker's `appendColumn` starts a new column at row 0).
- it returns whether the last query read the column (`lastNeeded`, the ids of the query's `needed` set: filters and their masks, the quick filter, sort keys, group levels, aggregates, tree parents and ids). The element then sets `_pipelineDirty` and requests an update, so the usual path runs (`_runPipeline` → `_adoptView` → `transformView`), `whenIdle()` waits for it, and a result that was in flight is discarded. **This is the one place that decides whether an edit changes the view**: a stage that reads rows must do so through key columns listed in `needed`.

### Changes without an editor

`applyUser(edits)` (pastes, see [Paste](#paste)) and `clearCells()` (Delete) change cells the user did not open an editor on, under the same rules. `rawFor()` turns a typed value into the state a control of the cell's editor would have, and `parseEdit` validates that, so there is one set of rules. `clearCells()` takes its cells from the element's `ranges` (else the active cell), asks for each with a cancelable `ae-grid-cell-edit`, and writes the rest as one step in `apply` mode; more than 100,000 cells are refused. `applyEdits()` before `connect()` is queued and run from the first `afterPaint`.

### The active cell while data is replaced

Not part of this layer, but found by it: `_setSource()` shows an empty stand-in view while a sort, filter or grouping has yet to run on new data (`_placeholder`). `_validateActive()` then has no row to keep the active cell on and parks it on the header; it now remembers where it was (`_heldActive`: view row and source index, remapped by row id when the source is replaced again), and `_adoptView()` puts it back unless `_setActive()` moved it meanwhile. The editing layer's own `settle()` (for a listener that assigns `data` during a commit) is unchanged and still decides where Enter or Tab leads.

## Fill, batch editing, richer editors and cell renderers

One layer, `sheetLayer()` in `sheet.ts`, forwards to the parts of this slice; it comes in `layerFactories` after `rangesLayer` and `touchLayer` and before the layers that claim no keys (because the fill handle is placed from the ranges resolved in the same paint, and because no layer before it answers its keys). The element reaches the parts through it (`_sheet`).

### Fill

`fill.ts` (handle, preview, drag, keys, the fill) and `fill-series.ts` (what a run of values continues with; pure).

- **Source.** The last range of the element's public `ranges`, else the active cell, as `Bounds` of view rows and layout column indices.
- **Handle and preview** are role-less, `aria-hidden` children of `host.body`, placed in `afterPaint` from metrics and the column layout (`columnEdge`, `boxStyle`: the arithmetic of the touch handles and of the range overlay), never from rendered cells. The handle takes its own `pointerdown` and stops it; the drag runs on `window` listeners; the pointer is mapped to a cell by `cellAt` (row from `metrics.indexAt`, column by binary search in the region under the pointer); auto-scroll is `host.scrollBy` once per frame. `.body:has(.editor) > .fill-handle` hides the handle while an editor is open, so no paint is needed for that.
- **A fill is user edits.** `run()` first turns the whole target into `{ source index, column, value }` (so a pipeline run caused by the first write cannot move rows under a positional range), asking `GridHost.checkUserEdit` for every cell: the editing layer's `check()`, which is `canEdit` plus the editor's rules, exactly what `applyUser` would decide. Then one cancelable `ae-grid-fill`; then `detail.changes`, as the listeners left it, goes to `GridHost.applyUserEdits` in chunks of 2,000.
- **One undo step across chunks.** `applyUser(edits, { join: true })` adds its changes to the step the previous call recorded (`openStep` in `editing.ts`), if that step is still the latest.
- **Slicing.** Above 5,000 cells both the computation and the writes yield through a `Slicer` (8 ms slices). `stale()` ends the fill when the source or the view was replaced while it waited.
- **Series values** go through `checkUserEdit` like any value, so an editor's `step`, `min` and `max` apply; numbers are rounded to the decimals of the source values and of the step; a month step keeps the day of the month by clamping.

### Batch editing

`batch.ts` is a store, not a layer of its own: `Map<source index, Map<column id, { value, rowId, field }>>` plus a count. The element owns it through the sheet layer and puts it behind three seams:

- **Reading.** `GridHost.value()` (and the element's `_text`, which the renderer and `host.text()` use) return `batch.value(sourceIndex, col, source)`: the staged value while one is pending, else `source.value`. With nothing staged that is one comparison. `GridHost.source` stays the stored data, so the pipeline, the grouping layer (which reads `GroupData.source`) and everything that compares sources by identity are untouched. `GridHost.shownSource` is `Object.create(source)` with `value` overridden, built only while something is staged; `ranges.ts` hands it to the snapshot of a copy or export.
- **Writing.** `write()` in `editing.ts`, the single write path, starts with `h.stageEdits(items)`: non-null while the batch is on, and then nothing is written and `cellsChanged` is not called (which is what keeps sort, filter and aggregates on committed values). The staged changes come back in the shape of the history (`before`/`after` are staged-or-stored values), so `record()`, undo and redo work on staged values with no further code. `applyEdits()` and a commit pass `direct` and bypass it. The places that asked `editMode === 'apply'` before writing a user change (`request()`, `clearCells()`, the host's `applyUserEdits`) also accept `h.staging`.
- **Reads inside editing** that decide what the user sees or changes (`begin`, `resolve`, `replay`, `validated`, `clearCells`) use `h.value()`; with the batch off that is `source.value()`, as before. `readOnlyField` flags are read from the stored data.

Re-staging the stored value removes the entry. `commit()` asks the open editor to stop, fires `ae-grid-edits-commit`, calls `GridHost.resetEditHistory()` (`EditingLayer.forget`), and in apply mode clears the store and writes through `applyUserEdits(list, { direct: true })`: validated again like a paste, one undo step; refused cells are put back into the store.

The mark is not a renderer hook: `afterPaint` sweeps the rendered rows (the render window plus the active row), looks each row's source index up in the store, and marks or unmarks the cells through `host.cellElement()`. A `Set` of marked elements makes recycled cells lose the mark in the same paint. `aria-describedby` is shared with the conditional tones of `row-features.ts`: the sweep adds and removes only its own id and re-adds it when the other layer rewrote the attribute.

`rebase()` runs when `host.source` is no longer the source the entries were staged against (in `stage`, `pending`, `commit`, `afterPaint`): by row id when the element has `rowId`, otherwise the entries are dropped.

Contract additions of the fill: `GridHost.checkUserEdit`, the `options` of `GridHost.applyUserEdits` (`join`), `EditingLayer.check`.

### Richer editors

`editors-spec.ts` (data and rules) and `editor-widgets.ts` (controls). The editing layer stays the one that owns the editor: there is still one box in the active cell, one commit path, one validation message.

- **A richer editor is a base editor with `extra`.** `columns.ts` calls `richEditor()`, which maps the new kinds to a base kind (`richSelect` → `select`, `datetime` → `date`, `time` → `text`, `checkbox` → `boolean`), lets `normalizeEditor` validate the shared keys and attaches `EditorSpec.extra` (the only field added to the interface). Code that has never heard of the slice therefore still treats the column sensibly, and a plain editor has no `extra` at all, so its path is unchanged. Number columns with a percent or currency `format` get `extra` without an `editor`, for the parse.
- **Seams in `editing.ts`** (all marked "Richer editors slice"): `EditState.spec` and `.widget`; `begin()` asks `specOf()` for the row's editor (`optionsFrom` → `rowSpec()`, read through `host.value`, so a staged country picks the staged country's cities) and calls `openWidget()`; `readRaw()`, `resolve()` and `seedControl()` ask the widget first; `close()` closes it; `validated()` asks `validateRich()` first, which is how pastes, fills, Delete and batch commits get the same rules; Space on a `checkbox` cell goes to `toggle()`, which is `request()` without an editor (so the event, `editMode`, staging and undo are those of any edit).
- **Widgets work on the layer's own `<input>`.** They change its `type`, give it a role (`combobox`, `spinbutton`) and add siblings inside the editor box (chips, the calendar button, spin buttons, the popup). So the control still is `[part="editor-input"]`, focus-out of the box still commits, and a popup that takes focus (the calendar) is inside the box and does not commit. Widget key handling is a capturing listener on the box, which runs before the layer's `onEditorKey`: a key the widget uses stops there (ArrowDown in a combobox, Escape with the list open), anything else goes on (Enter after a choice commits). `close()` undoes every attribute and removes every node, because the input is shared with the next editor.
- **Popups** are children of the box with `popover="manual"`, so they are in the top layer above pinned columns and the header, yet inside the box for focus. They are placed from the box's rectangle (inline-start aligned, flipped above when there is no room below) and follow it through a capturing `scroll` listener and a `resize` listener on `window`, added when a popup opens and removed when it closes; `disconnect()` of the editing layer closes the editor, which closes the widget. A paint that moves the box to another cell element closes a popover; `place()` shows it again.
- **The combobox list is virtualized**: `rows` is an `Int32Array` of option indices (negative entries are group headings), the listbox has a sizer of `rows × 28px`, and `draw()` keeps about a dozen absolutely positioned option elements for the scroll position, recycling them. Filtering is one pass of `indexOf` over pre-lowered labels. `aria-setsize`/`aria-posinset` count options without headings.
- **Async options**: `request()` debounces 150 ms, registers `{ id, take }` for the grid element in a `WeakMap` and emits the event; `provideOptions()` (the element's `provideEditorOptions`) hands the list to the registered taker only when the id matches, so late answers are dropped. Closing the widget clears the timer and the registration.
- **Values**: `choiceValue()` maps a value or label to an option's value (or a custom one); `multipleValue()` returns the old array itself when the same values are chosen, since `sameValue` compares arrays by identity; `parseRichNumber()` only prepares the text (strips the column currency's marks, moves a percent sign to the end) and hands it to the base `parseEdit`, so bounds, step, storage and whatever else the number branch does apply unchanged, then rounds to `precision`; `dateTimeValue()` keeps the form of the old value as the date editor does.
- **Calendar**: one `table[role=grid]` of 42 `td`s built once per editor and redrawn per month; roving `tabindex` on the day with the focus; keys handled on the dialog and stopped there, so the editor's Enter/Escape/Tab do not fire while the dialog has the focus.

### Cell renderers

`cell-spec.ts` (validation and the pure rules: `safeHref`, `safeImageSrc`, `fillTemplate`, `sparkValues`, `sparkPath`) and `cell-render.ts` (the DOM). `columns.ts` stores `normalizeCell(raw.cell)` as `Col.cell` (null for text).

- **One hook in the renderer.** `RenderState.cellWidget` (set through `host.setCellWidget`) is called from `fillRow` for a cell whose column has a `cell`, or whose element had a widget last time (`CellRec.widget`), so that a recycled element is cleaned. It returns whether a widget shows the value; the renderer then writes `''` into the cell's own text node and keeps its `shown` cache true. `cellDecor` (row features) stays a separate slot.
- **Widgets belong to cell elements.** A `WeakMap<cell element, WidgetRec>` holds the widget's root and the few inner nodes that change. `update()` compares one key string per kind and touches the DOM only when it differs, so a recycled row costs a string comparison per widget cell and scrolling creates no elements (tested by counting `createElement` calls during sweeps). A widget is rebuilt only when the element is handed to a column with another `CellSpec` (horizontal virtualization, new `columns`). A value the kind cannot show detaches the root and returns false: the cell shows its text.
- **Values come through `host.value`**, so a staged value (batch editing) is what the widget shows; other fields (`hrefField`, `srcField`, `altField`, template placeholders) are read with a stand-in column per field, as the editing layer does.
- **Nothing is parsed as markup**: text is set with `textContent`, addresses are checked after `new URL()` resolution, SVG is built with `createElementNS` and one `<path>` whose `d` is computed from numbers.
- **Activation.** A delegated `click` listener on the body turns a press on `.cell-button` into `ae-grid-cell-action`. The sheet layer's `keydown` presses a button cell directly (Enter and Space, also where rows can be selected) and clicks a link cell's `<a>` (Enter); the editing layer, which is asked before it, declines Enter on such a cell also in an editable column, where F2 and printable keys still edit; that synthetic click is stopped at the body so the grid does not take it for a click on the row.
- **Custom renderers** live in a module-level registry (`registerRenderer`); a grid runs them only while its `allowCustomCells` property is true, which has no attribute and is not part of any JSON.
- **Formula guard.** Renderers add no text to copies: `cell-io.ts` reads values. The one change there is that a boolean shown through the column's `trueText`/`falseText` counts as text and is guarded.
## Advanced filter, row filter and the chrome row

*(Advanced filter slice: `internal/advanced-filter.ts`, `adv-model.ts`, `adv-builder.ts`, `expr-lex.ts`, `chrome.ts`.)*

**Model.** `adv-model.ts` turns whatever was assigned into two things (`normalizeAdvanced`): the public JSON tree (`AeGridAdvancedFilter`, what `grid.advancedFilter`, the view and the event report) and a resolved tree for the pipeline (`AdvancedNode`: groups, and leaves of `{ col, filter }`). It reads own properties only, counts depth and nodes while it walks (so a cyclic object stops at the cap instead of recursing), and reuses `normalizeFilter` for leaves; a leaf it cannot use becomes `{ kind: 'invalid' }`, which the core answers with "no row". The layer keeps the raw input and resolves it lazily against `columns.all` (a new column array resolves again), so a filter assigned before its columns works.

**Evaluation.** `PipelineQuery.advanced` / `.rowFilter` are added by the layer's `extendQuery`. `Pipeline.build()` maps the tree to `CoreAdvNode` (`{ op, kids }` or `{ f: CoreFilter }`): leaf columns join `needed` exactly like column-filter columns, and an exact big-integer leaf gets a mask column (`mask|adv|…`, built by the same code as column-filter masks and swept when no longer used). In the core, `advPredicate` compiles the tree once per run into nested closures over the same `textPredicate` / `numberPredicate` / `setPredicate` the column filters use; groups loop over their kids and return at the first deciding one. The compiled predicate is one more entry in the filter stage's predicate list (after the column filters, before the quick filter), so nothing is allocated per row. `not` is "not all kids".

**Row filter.** The id list travels as a *provided* key column (`Pipeline.provided`, id `rowfilter|<version>`): it is handed to the Worker once like any key column (sliced for text), and `rowMask()` in the core turns it into one byte per row — directly for indices, through a `Set` of the wanted ids against the row-id key column otherwise — cached on the stored list until the list, the row count or (after an edit of the id column) the ids change. The filter stage tests `mask[i]` first.

**Reporting.** `GridLayer.filterState()` is a new optional hook: a layer returns a key and detail members; `_flushChanges()` appends the keys to the filter baseline and merges the members into `ae-grid-filter`. An unset filter contributes an empty key and no members, so grids without it report exactly what they did before.

**The chrome row.** The host is `role="grid"`, which may only own rows; axe reports any focusable or role-carrying element that is not inside a row's cell. `chromeOf(host)` therefore creates one `role="row"` element with three `role="gridcell"` children — bar, side bar, dialogs — as a sibling of `.base` in the shadow root (inserted before Lit's own nodes, so re-renders leave it alone). It is absolutely positioned over the element, and `.base` gives up the room through three custom properties (`--_bar`, `--_side-start`, `--_side-end`), so the renderer measures a smaller viewport through its ResizeObserver and needs no knowledge of the chrome. The row is created on first use; a grid that never shows a bar, a side bar or the builder has no extra DOM.

**Bar and builder.** The bar is built once per message table and refreshed from `afterPaint` when the resolved tree, the columns or the messages changed. The typed expression is tokenized by `expr-lex.ts` (shared with the formula parser) and parsed by `parseExpression` (recursive descent, a recursion cap, then the same depth/node caps as the JSON); `toExpression` is its inverse and returns `null` for filters the grammar cannot say. The builder edits a draft tree and re-renders the whole (small, capped at 200 nodes) form on structural changes, restoring focus by a stable key per control (`data-k`). It is an `openPopup` dialog hosted in the chrome's dialogs cell; `disconnect()` only closes it, and the bar's listeners live on its own elements, so both work again after the grid is re-inserted.

## Side bar and tool panels

*(Side bar slice: `internal/side-bar.ts`, `side-columns.ts`, `side-filters.ts`; it shares `chrome.ts` with the advanced filter.)*

**Layout.** The side bar is the content of the chrome row's side cell. `chrome.setSide(position, width)` sets `--_side-start` or `--_side-end`; `.base` takes that as an inline margin, the viewport's ResizeObserver sees the new width and the renderer windows the columns again. Nothing in the renderer knows about the side bar. `position` is logical, so right to left mirrors without code.

**State.** The layer keeps the normalized settings (`panels`, `position`, and `open` as the property gave it) and the panel that is open now. `viewState()` returns `{ sideBar: { open } }` only when the two differ, `applyView()` takes the key or falls back to the property's value, and a tab click calls `host.viewChanged('side-bar', 'user')`.

**Tabs.** APG tabs with manual activation, vertical, roving tabindex. The open tab has `aria-selected` and `aria-expanded` `true`; with no panel open none is selected and the tab panel element is hidden. One `role="tabpanel"` element is reused for whichever panel is open (the panels are built when opened and dropped when closed, so a closed side bar costs two buttons).

**Keeping panels current.** Panels read the grid through `GridHost` and the element's public properties, and write through the same calls as the column menu (`setColumnsHidden`, `moveColumnBeside`, `host.setGroup`, `host.setFilters`). To follow changes made elsewhere the layer listens on the grid's own element for `ae-grid-view-change`, `ae-grid-filter` and `ae-grid-aggregate-change` and refreshes the open panel once per microtask; `afterPaint` additionally compares `host.layout` by identity (new columns, a new order) and the message table. `disconnect()` only ends a drag and flushes a pending filter input: the listeners are on the grid's own elements and stay, so the side bar works after the grid is re-inserted.

**Columns tree.** A flat list of nodes is built from `columnState().columnOrder` and `columnGroupPath()` (a heading wherever a group starts, like the column chooser). The search and the collapsed set reduce it to the nodes on display, each with its `aria-level`, `aria-setsize` and `aria-posinset` computed from the whole list, and a fixed row height windows it: only the rows in the tree's viewport are elements. The tree element keeps the focus and points at the active row with `aria-activedescendant`; the active row is always rendered, also when it is scrolled out of the window. A drag starts on a grip, is followed on the tree (pointer capture), shows a line where the column would land, and ends in `moveColumnBeside`, or, released over a zone, in that zone's "add".

**Zones.** Row groups, Values and (feature-detected with `'pivot' in grid`) Pivot columns are one generic list-with-add-select; controls keep the focus across re-renders through a stable `data-k` key. Aggregates are written to `grid.aggregates` when the element has that property and otherwise by assigning `grid.columns` a copy (`setDefs` keeps order, widths, pins and hidden columns for ids that still exist).

**Filters panel.** A section is a heading button plus a `role="group"` body; opening one calls `buildFilterPanel` with the same options the column menu passes, so the UI is not duplicated. Each open section remembers the filter it was built for (as JSON); on refresh a section whose column's filter differs is built again unless the focus is inside it. Sections are rebuilt only when the list of filterable columns (ids, headers, types) changes, not on every new layout.

## Calculated columns

*(Calculated columns slice: `internal/formula.ts`, `formulas.ts`, the `calc*` parts of `pipeline.ts` and `pipeline-core.ts`; `expr-lex.ts` is shared with the advanced filter's expression parser.)*

**Parse and plan (main thread).** `parseFormula` is a recursive-descent parser over `lex()` tokens that builds a JSON tree of arrays (`['o', '+', a, b]`, `['f', 'ROUND', [args]]`, `['r', refIndex]`, …) and counts nodes and nesting as it goes; function names are looked up in a `Map`, so `constructor(1)` is just an unknown function. `planFormulas` resolves references to columns by id, walks the reference graph depth-first (cycles, depth), and returns the calculated columns in an order in which each comes after what it reads. Each entry has a signature (formula, type, field and the signatures of what it reads, interned so that it stays short).

**Evaluate (core).** `calc` in `pipelineCore` compiles the tree once per column into nested closures (`calcCompile`; functions are dispatched by `switch`) and calls the closure once per row. The closures read **key columns**, the same arrays filters and sorts read: numbers and dates as doubles with NaN for blank, booleans as 1/0/NaN, text as strings or null. A row error sets a module-level code (`calcError`) instead of throwing; nothing is allocated per row except result strings. The result is a `Float64Array` (NaN for blank or failed rows) or an array of strings, plus a byte per row with the error code when any row failed. Because the evaluator is inside `pipelineCore`, the same code runs on the main thread (under 50,000 rows, and for edits) and in the Worker (message `calc`; numbers come back transferred, text in parts of 16,384 rows).

**Where results live.** `Pipeline.calcResults` maps a column id to its result. The element's row source is wrapped (`formulas.ts`, `calculatedSource`): `value()` of a calculated column reads the result (or its error marker), and `column(field)` of a calculated number column returns the result array, which makes it a typed number column to the rest of the pipeline: its own key column, handed to the Worker by structured clone, never walked on the main thread. A calculated column's field is `\u0001calc\u0001<id>`, so its key ids cannot collide with a data field. Everything downstream (sort, filters, grouping, aggregates, quick filter, copy, export, the formatter) reads through the source and needs no knowledge of formulas.

**When they are computed.** The formulas layer syncs the plan in `extendQuery`, right before `Pipeline.run()`. `run()` first asks `calcStale()`: columns whose result is missing (new data, a new signature). Small data is computed synchronously (`calcLocal`). Large data returns a promise: `calcRemote` hands the columns a formula reads to the Worker through the normal `handOver` (sliced), posts `calc`, stores the result, and goes on to the next column, which may read the previous one; then `run()` is called again and finds nothing stale. A computation under way is shared by later `run()` calls for the same data and plan, and replies for older data are dropped by the epoch check. `setCalc` keeps results whose signature is unchanged, so re-assigning equal columns costs nothing.

**Edits.** `Pipeline.cellsChanged(col, rows)` ends with `calcFollow`: every calculated column that reads `col` is recomputed for just those rows (a few-row copy of its inputs is put into the local core under temporary ids and run through the same `calc`), written into the result arrays, and then passed to `cellsChanged` itself, which patches its keys here and in the Worker, answers whether the view depends on it, and reaches the columns that read it. More than 20,000 changed rows, or an integer beyond 2^53 appearing in an input, drop the result (and its dependents) instead; the next run recomputes or reports them.

**Issues and markers.** A plan entry with an issue gets a result that is only a marker (`#ERROR`, `#REF!`, `#CYCLE!`, …). `grid.formulaIssues` is the plan's issues plus the ones found while computing (`big-integer`, and `depends-on-error` that follows from it). The layer compares the list in `afterPaint`, fires `ae-grid-formula-issues` on a change, and gives every rendered error cell of a calculated column `aria-description` and `data-formula-error`, removing both when the recycled cell shows a value again.

## The third wave together

What the context menu, find and notes, the fill handle, batch editing, the richer editors and the renderers, and the advanced filter, the side bar and the calculated columns do with each other is decided in a few places:

- **Which value a feature sees.** `GridHost.source` is the data with the calculated columns (the formulas layer wraps the row source), without pending edits. `GridHost.shownSource` adds the pending edits of a batch; `value()` and `text()` read it, so cells, find (`displayText()`), copies and exports show pending values. The pipeline reads `source`: sorting, the filters (column, quick, advanced, row filter), grouping, aggregates and the formulas themselves use committed values until the commit. "Filter by this value" reads `source` for the same reason.
- **Read-only.** `checkUserEdit()` is the one gate for an editor, a paste, a fill, Delete and a batch commit; a calculated column never passes it, so each of those reports its cells as skipped.
- **Renderers.** `CellsPart.label()` gives the displayed text of a widget cell without touching the DOM. Find flags such a cell with `data-find` instead of writing `<mark>` into it, because the cell's content is the widget.
- **Popups at small sizes.** `popup.ts` takes `maxWidth()`; the find bar passes the grid's width and re-anchors to the bottom corner of the body when its place would cover the focused control (`keepInSight()` in `find.ts`, on every paint and on `focusin` inside the shadow root). The chrome row (`chrome.ts`) lets presses through to the grid (`pointer-events: none`), so each of its children that takes presses, the dialogs cell included, sets `pointer-events: auto`.
- **Row moves** are refused while `advancedFilter` or `rowFilter` is set, as they are under a column filter: the view is not the data order.

`test/wave3.test.ts` holds the tests of these interactions, the keyboard decisions, the 400 px layout, removal and re-insertion, the formula guard over all of them and the one-million-row runs; `test/localisation.test.ts` marks every message and opens every surface.

## Testing

Tests in `test/` cross the public interface only: properties, methods, events, and the shadow DOM through roles, ARIA attributes and CSS parts. `test/helpers.ts` has the fixtures. `test/integration.test.ts` covers what the layers do together (key ownership, ranges with popups, copy and export under column changes and grouping, paste and Delete as edits, edits under grouping, and one-million-row runs of each). Large-data tests use typed-array columns; the 200,000-row test is the one that exercises the Worker path, and the consumer smoke test (`scripts/consumer-smoke.test.mjs`) exercises it again from a minified bundle of the packed tarball.

## Known gaps

- DOM order of rows and cells is not visual order (recycling). Screen readers in grid navigation mode use the indices; browse-mode reading order can differ.
- Text sort of a very high-cardinality column still collates every distinct string once (in the Worker); with a million distinct long strings that takes seconds.
- The quick filter keeps the text of high-cardinality number and date columns in the Worker once a word made of digits or date characters was used (about 8-25 MB per column per million rows).
- Exact number filters and exact big-integer sort keys are computed on the main thread (the filter mask in slices when it is for the Worker, the sort ranks in one go; the first look at a number column of row objects, which finds out whether it has such integers, is sliced). Set filters and the quick filter still see integers beyond 2^53 as doubles.
- Scaled scrolling: scrollbar buttons and track clicks are positions like any other and move proportionally, not by a page; only wheel and touch move 1:1.
- The label of a group row takes the space before the first aggregate, at least 160 px (`MIN_LEAD_WIDTH`), so an aggregate on the first column is covered by it.
- The column menu has no aggregate chooser; `aggregate` is set in the column JSON.
- The total row is the last row of the view, not a pinned row.
- Resolving remembered key paths after a pipeline run reads one value per sibling group on the main thread (only for parents that have remembered children): about one pass over the outermost groups when any outermost group is toggled.
- Expansion state of groups beyond the `MAX_TOGGLED` cap, or with keys longer than 500 characters, is not remembered across pipeline runs.
- Tree data: only a parent-id field (no path field), no aggregates rolled up the tree (`group`, `aggregate` and `grandTotal` are not applied while `tree` is set), and levels deeper than 255 are reported as 255.
- Pivot is not implemented.
- Pointer presses on a non-data row are not hit-tested by the grid; the layer that owns the kind handles them in `pointerdown` (its `hit` is null there).
- Only Chromium is tested in this repository's grid suite.
- Column menus: no collapse or expand item for a column group (the toggle is in the group header). Set-filter counts are over all rows of the data, not over the rows that pass the other filters. On a browser without the Popover API a popup opened from a pinned header stacks inside that cell's stacking context.
- Column menus: the first distinct-value request for a text column of a large row-object source extracts the column's strings on the main thread, like the first filter or sort on it.
- Ranges: touch selects one range at a time (no additional ranges by touch) and its handles are not exposed to assistive technology (the keyboard path is); no range header highlighting; the pinned part of a range overlay can trail the sticky cells by a frame while scrolling sideways. Ranges are positional, so after a sort the active cell (which follows its row) may no longer be the anchor of the range; Shift+Arrow then starts a new range.
- Clipboard: no cut. Copy of several ranges stacks them without checking that they line up. Dates pasted with month names are parsed by `Date`, which depends on the engine.
- XLSX: dates are written as UTC wall-clock time whatever the column's `timeZone`; optional fraction digits and compact notation fall back to the General format. Generated files were read back by the test suite, by openpyxl and by LibreOffice, not by Microsoft Excel.
- The copy limit (20,000,000 cells) and the 4 GB ZIP limit are not reached by any test.
- Cell editing: an edit cannot be started by IME composition on a cell; the date editor works on the UTC calendar day and drops a time of day; a number typed with more than 15–17 significant digits is stored as a double even in a column that otherwise holds bigints; the validation message of the only row of a one-row grid relies on `overflow-clip-margin` (clipped where that is unsupported).
- `applyEdits()` with a `rowId` field builds the id index on first use (one pass over the rows); so does applying a paste. `applyEdits()` queued before the first render returns `{ applied: 0, rejected: [] }`.
- Undo and redo of a step with many cells dispatch one `ae-grid-cell-edit` per cell. A paste applied in `apply` mode validates and writes up to 200,000 cells in one task.
- A copy or export with `groupRows` that runs in slices reads group rows live; expanding or collapsing while it runs changes what is written.
- Cell spanning (`rowSpan`, `colSpanField`) is not implemented. Merging cells needs the renderer to size and recycle cells that cover several rows and the navigation, range and editing code to treat a span as one cell; none of that exists.
- Every calculated column is held in full (8 bytes a row for numbers, dates and booleans; a string a row for text), so 64 of them, the cap, over a million rows is about half a gigabyte of numbers.
- Formulas do not compute with integers beyond 2^53 (the column is rejected), have no locale-aware text comparison, and a calculated text column of a million rows comes back from the Worker as a million strings (posted in parts, but held twice until the parts are assembled).
- While calculated columns of a large data set are being computed for the first time, rows are shown with empty calculated cells (and `aria-busy`); the cells fill in when the Worker answers.
- The advanced filter builder edits one condition per row and cannot edit set lists or case-sensitive text conditions (it shows and keeps them). The typed expression has no syntax for set lists, case sensitivity or date ranges.
- The side bar's Values zone writes the column definitions (a copy assigned to `grid.columns`) unless the element has an `aggregates` property; the pivot zone is feature-detected and only edits `pivot.columns`. The side bar has no resize handle; its width is the `--ae-grid-side-bar-width` token.
- `rowFilter` ids are matched as text unless the id column is a typed number array; a list is turned into one byte per row once per assignment, on the main thread under 50,000 rows.
- Cell ranges are not part of `grid.view`; they are in `getView({ ranges: true })` only, like the row selection.
