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
    pivot.ts            pivot layer: validated pivot, PivotTable (rows + generated columns), the header groups of the generated columns
    status-bar.ts       status bar layer: row counts and the numbers of the selected cells, read in slices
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
    busy.ts             layer: the visible busy indicator while the pipeline works
    conditional.ts      column.conditional -> rules with a compiled test (filter semantics, one value at a time;
                        a rule with `of` gets the value of another column of the row as a second argument)
    column-menu.ts      layer: header menu, filter panel and filter row, column reordering, column chooser
    column-ops.ts       the one path for moving, hiding, pinning, auto-sizing and resetting columns (+ events)
    popup.ts            top-layer popup owned by a header cell, placed from an anchor rectangle
    menu.ts             items and keys of a menu (APG menu pattern)
    check-list.ts       virtualized listbox of checkable options (set filter values, column chooser)
    filter-panel.ts     filter editor of one column: condition or distinct values -> AeGridFilter
    filter-row.ts       floating filter control inside a header cell
    ranges.ts           range layer: range state, keyboard, pointer, overlay, and the copy, paste and export operations
    range-parts.ts      overlapping rectangles of cells taken apart so that each cell is in one part: distinct cell count, blocks of a copy; corners only, never cells
    cell-io.ts          reading cells for clipboard and export: blocks, value-to-text rules, sync and chunked row walkers
    chunked.ts          Slicer: time-sliced work with abort
    clipboard.ts        tab-separated text and HTML table writer, delimited-text parser, locale-aware value parser
    export-csv.ts       CSV writer
    xlsx.ts             ZIP writer and SpreadsheetML worksheet writer
    warn.ts             de-duplicated console warnings
    remote.ts           server-side rows layer: block store (a RowSource), requests, LRU, error rows, id-keyed selection
    detail.ts           master/detail layer: toggle column, SparseRowMetrics for open rows, nested grid or field list
    pinned-rows.ts      pinned rows layer: rows in the bands above and below the scrolling rows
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
   - **Top N and bottom N.** A number filter with `op: 'top' | 'bottom'` becomes a core filter of kind `'rank'` on the column's sort keys (the values, or the exact ranks of a column with integers beyond 2^53, so it never takes the mask route below). `filterStage()` sets these aside, decides every other filter and the quick filter as before, and hands the passing rows to `rankStage()`: per rank filter one `Float64Array` of the passing rows' keys, a native sort, the key of the N-th row as the cut, then one pass that keeps the rows on the right side of every cut (ties included, empty keys never). Everything that reads `filterStage()` (sort, groups, tree, pivot, distinct values of another column) sees the result. The normaliser refuses it inside a compound filter, and `conditional.ts` refuses it in a rule.
   - **Exact number filters.** When the column holds integers beyond 2^53 (`isBig`) or an operand is one, `exactFilter` routes the filter through a mask: `maskJob` decides every row with bigint arithmetic into a 0/1 column keyed `mask|<column id>`, and the core filters on `mask == 1`. The mask is recomputed when the operands change. No core change is needed for exactness.
   - **Big integers without a long task.** Whether a number column holds integers beyond 2^53 (`isBig`) used to be answered by reading the whole column inside `build()`, and such a column was ranked on the main thread (a `Map` and a comparator sort over every value: more than a second for a million unique ids). Now `run()` first lists the number columns the query reads that have not been looked at (`unscanned`; typed arrays answer at once) and, for large data, reads them through `scan()`: the ordinary key job in slices with a pause after `SLICE_MS`, restarted when cells of the column are edited meanwhile. Only then `start()` builds the request, so `isBig()` is a set lookup. The exact values travel as the `big|<field>` key column (`bigJob`: a BigInt array as it is, anything else filled in slices and posted in parts like text, `{ t: 'part', k: 'b' }`), and the core ranks them itself (`exactRanks`: a native sort of a `BigInt64Array` when every value fits, else a comparator sort, then a binary search per row). `sortKeys`, `groupKeys` and `distinctCodes` return those ranks for a `'b'` column, so sorting, grouping, min, max and distinct counts of big integers need no rank column from the main thread; `exactKeyId()` and `bigKeyId()` name the same column.
   - **No rows.** A filter of kind `invalid`, or one `coreFilter` cannot translate, makes `run()` return an empty view at once: a filter that cannot be evaluated never leaves rows unfiltered.
4. Stages inside `pipelineCore` share one contract: **take the current index (`Uint32Array` of source indices, `null` = all rows in source order) and return a new one; never touch rows.**
   - `filterStage`: builds one predicate per column filter plus the quick filter and keeps passing rows in ascending source order.
   - **Dictionaries** (`dictOf`). A stored column can be dictionary-encoded once: `dict` (distinct values, index 0 = empty) and `codes` (one per row). Text filters and the quick filter then decide once per distinct value and look rows up by code. For filters the build gives up early on columns with mostly distinct values (`dense`); those are scanned row by row against a cached lower-cased copy (`lowerRows`). Sorting forces the dictionary.
   - **Quick filter** (`quickPredicate`). Per word: dictionary columns become hit tables; number, date and boolean columns are consulted only if the word consists of characters their text can contain (the same test prunes them in `Pipeline.build`, so they are not even handed over); number and date columns without a dictionary are searched as text joined by line feeds in blocks (`blocksOf`, built once per column; one `indexOf` over a block replaces a conversion and a search per row, and a word cannot match across rows because it contains no white space), with date text written by `isoCodes` without creating a `Date`; above 4,000,000 rows that text is not kept and such columns are scanned row by row. Per row, tables are checked first, then row marks, and the scan stops at the first hit. Which rows match is unchanged from the plain definition (lower-cased raw text contains the word); `test/sort-filter.test.ts` checks that against a reference.
   - `sortStage`: converts every sort key to a numeric key array and applies one stable LSD radix pass per key, least significant first. Empty keys are split off and appended at the requested end. Text becomes collation ranks (`sortKeys`): the distinct strings are sorted natively by code units, which is the result for `binary` and a head start for the collations, then by the collator; equal strings share a rank, so the outcome depends only on the collation, not on the pre-sort. Ranks are cached per column and collation.
5. The result is wrapped in `IndexView`. No filter and no sort gives `IndexView(null, n)`, which costs no memory.

`pipelineCore` must stay self-contained: no imports, no references to module scope, and only syntax that needs no helper functions after transpilation (no object spread, no `async`, no classes). The consumer smoke test runs it minified.

**One collation order per text column.** `dictOrder()` sorts the distinct strings of a column once per collation (code units natively, then the collator, stably) and keeps the result as dictionary codes. `sortKeys()` reads shared ranks off it (strings the collation calls equal share one) and `groupKeys()` unique ones (their position, so equal strings stay different groups in code-unit order). Before, `groupKeys()` had a pass of its own: a `Map` over the rows, one comparator sort without the native head start, and a `Map` lookup per row; grouping a million unique text ids took 7 to 9.5 s here and takes 2 s now, and grouping a column that was sorted before no longer runs the collator at all. The README's performance table has the numbers by kind of column; what dominates a first sort of a million different long strings (4.2 s) is the dictionary pass over the rows (0.8 s), the native sort (1.1 s), the collator over the sorted strings (1.8 s) and the map from string back to code (0.5 s). There is no collation key in the platform that would replace the collator.

Design choice: a Worker with a synchronous fallback for the computation, and time-slicing only for handing columns to it. Rough numbers on a busy 4-core dev machine for 1M row objects with 14 columns (dev build; not a benchmark): sorting a column of 1M distinct URL-like strings with the default collation ~4.5 s (was ~6.7 s before the pre-sort and dictionary), `binary` ~2.3 s; longest main-thread task during a text sort under 100 ms (was 250-370 ms); quick filter for a word ~0.1 s once the columns are in the Worker (was 1.1-1.6 s), for a number or date fragment ~0.2 s (was ~2.3 s); the first quick filter, which hands the text columns over, ~1.2 s (was ~3 s), and the first one with digits, which hands over the number and date columns and joins their text, ~1 s.

### RowView (`contracts.ts`)

The flattened list the grid shows: `rowCount`, `kindAt(viewIndex)`, `sourceAt(viewIndex)` (-1 for non-data rows), `viewIndexOf(sourceIndex)`, optional `payloadAt(viewIndex)`. Data rows are kind `ROW_DATA` (0). The renderer never indexes an array directly, so a view can contain rows of other kinds.

### ColumnModel and layout (`columns.ts`)

`setDefs(json)` validates definitions into immutable `Col` objects. User-adjustable state (order, width, pin, hidden) is stored as overrides on top of the definitions; `getState()`/`setState()` are the column part of the view. `layout` is derived and cached: `cols` in visual order with `index` (aria position), `region` (left, center, right), `x` and `width`, plus region widths and a `version` that changes on every change. Versions come from one counter for all models, because the grid shows either the application's model or a pivot's, and everything keyed on `layout.version` (renderer rows, overlays, caches of layers) must see the swap. `centerRange()` gives the unpinned columns intersecting a horizontal range.

### Column sizing (`columns.ts`)

`distribute(total, items)` divides whole pixels by weight within min/max the way CSS flex resolves violations (settle the items that hit a limit, divide the rest again). `ColumnModel` uses it twice. **Flex**: the `layout` getter computes `flexWidths` for the visible columns that have `flex` and no entry in `widths` (`flexes()`), from `available` (the viewport width the element passes to `setAvailableWidth()` from `_measure()`, which runs in the existing `ResizeObserver` callback and in `firstUpdated`); `widthOf()` answers from that map, and `getState()` leaves flexing columns out of `columnWidths`, so computed widths never enter the view. **Fit**: `fit()` records the weights of the centre columns (`fitWeights`) and `applyFit()` writes distributed widths into `widths`; `setAvailableWidth()` repeats it while `fitWeights` is set, and so does `refit()`, which the element calls before every paint (`_syncFit()` in `_syncGeometry()`): it compares the layout version with the one the fit was applied to, so a column of the grid's own that appeared or grew, a pin or a hidden column repeats the fit and an unchanged layout costs one comparison. `setWidth()`, `setDefs()` and `setState()` clear it, except `setState(state, true)`, which the element uses for moves, pins and visibility. A `sizeColumnsToFit()` that comes before the first render, the columns or a width is kept by the element (`_fitPending`) for the first paint that can do it. A resize therefore costs one layout and one paint of the visible cells; nothing depends on the row count.

### Generated columns (`auto-columns.ts`)

`inferColumns(data)` reads at most `AUTO_COLUMN_SAMPLE` (100) rows or values per field and returns at most `AUTO_COLUMN_LIMIT` (500) definitions plus a key (ids and types). Once the limit is reached no further row is enumerated for new keys, so rows with very many keys cost one enumeration. The element keeps `_columnsInput` (what the application assigned) apart from `_autoDefs` (what is generated); `columns` reads `_autoDefs ?? _columnsInput`. Generation is lazy: the `data`, `columns` and `autoColumns` setters only set `_autoDirty`, and `_syncAutoColumns()` runs at the start of `_resolveModels()` (so in `willUpdate` and `getView`), in the `columns` getter and in the `view` setter. That is why data and columns assigned in the same task never generate. An unchanged key keeps the definitions (and with them the column state); data that teaches nothing keeps them too. A view that was pending for lack of columns is applied to the generated ones and remembered (`_autoView`) so that it is applied again when real columns arrive, because `ColumnModel.setDefs` drops the state of ids that are gone.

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

`pipeline.ts` translates `PipelineQuery.group` into `CoreRequest.group` (`buildGroup`), decides per aggregate which key column it needs (values or exact values), and wraps the result: `IndexView.groups` is a `GroupData` carrying the typed arrays, the `GroupQuery` they answer and the `RowSource` they index.

### Empty values (`emptyValues`)

The key columns are the same in both modes: `textKey()` in `pipeline.ts` keeps `''` as `''` (everything else empty becomes `null`), and the core has always tested text for `null`, `undefined` and `''`. `emptyValues: 'sql'` travels as `PipelineQuery.sqlEmpty` → `CoreRequest.sqlEmpty`; `run()` copies it into the core's `sql` flag and, when it flipped, drops what was derived from the keys (dictionaries, ranks, group codes) by replacing every stored column with a bare copy. With the flag set, `dictOf` (hence `sortKeys`), `groupKeys` (hence `distinctCodes`) and `aggregate`'s `filled` treat `''` as a value, and `sum` returns no value when it saw none (`seen === 0`, also in the BigInt path). Filters are deliberately untouched: `strAt`, `lowerRowsOf` and `textPredicate`'s `test` keep reading `''` as blank. The result carries the flag (`GroupData.sqlEmpty`) so that the grouping layer's `groupKey()` produces the key `''` under the same rule the core grouped by.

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
- Repairs are counted where they are made: `treeParents()` keeps `treeIssues` (counts and the first 100 source indices per kind: missing parent, own parent, cut loop) next to the cached `parents` of the parent column, `treeStage()` puts it on the result as `groups.issues`, and it reaches the layer as `GroupData.issues`. `reportTreeIssues()` in `grouping.ts` runs when `transformView` sees a new result: it warns and emits `ae-grid-tree-issues` (in a microtask, so after the update and after the layer is connected) only when the issues differ from the last ones reported for the same source, and turns indices into row ids for `grid.treeIssues`.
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

`layerFactories` is `[pivotLayer, groupingLayer, remoteLayer, detailLayer, editingLayer, columnGroupsLayer, columnMenuLayer, pinnedRowsLayer, rowFeaturesLayer, rangesLayer, touchLayer, statusBarLayer, busyLayer]`, and **the order is behaviour**: `keydown` and `pointerdown` go to the layers in that order and the first that returns `true` owns the event; `afterPaint` runs in the same order. The rule is that the narrower a layer's claim, the earlier it goes, and the layer that claims keys everywhere goes last. The comment in `layers.ts` has the reasons per layer; in short:

| Layer | Claims | Why there |
| --- | --- | --- |
| pivot | Nothing (no keys, no presses) | First because `transformView` also runs in this order: it turns a pivot result into tree-shaped rows that the grouping layer then flattens. It supplies the header groups of its generated columns to the column groups layer. |
| grouping | Enter, Space, ArrowLeft, ArrowRight without modifiers, on a group row or on the tree cell of a tree row; the backward arrow on the first cell of a row inside a group (to its group row); presses on non-data rows | Before editing, so Enter on a group row toggles it and never starts an edit; before ranges, so the plain arrows there are not navigation. |
| remote | Enter and Space on a row that failed to load (`ROW_REMOTE_ERROR`), and presses on it | After grouping (which is off in remote mode anyway) and before editing: a row kind of its own, like group rows. |
| detail | Enter, Space and F2 without modifiers on a data row's cell in the detail column | Before editing, which would take Enter and F2 on a data cell (the detail column is not editable, but the claim is the narrower one). Its `afterPaint` fills the toggle cells before ranges measures. |
| editing | Enter, F2, Backspace, Delete and printable keys on a data cell (`begin()` refuses rows that are not `ROW_DATA`); Ctrl/⌘+Z/Y anywhere; everything while an editor is open (through `suspendKeys`, so no layer is even asked) | Before ranges, which would take Escape and Ctrl+A and clear the range on navigation. |
| column groups | Plain ArrowUp on a column header that has a header group above it (a column group, or a pivot key) (focus moves to the group's header cell, an element of the layer that handles its own keys and stops them) | As narrow as the column menu's claims and disjoint from them. Before the column menu because its `afterPaint` reserves the height of the group rows (`setHeaderRows`), which the menu's popups and the ranges overlay are placed below. |
| column menu | Chords on the header row only (Alt+ArrowDown, Shift+F10, ContextMenu, F2, Ctrl/⌘+Shift+ArrowLeft/Right) | Before ranges, so a keyboard column move is not read as a range extension, and so its `afterPaint` has reserved the filter row's height before ranges positions its rectangles. Popups and filter inputs stop their own key events. |
| pinned rows | Plain ArrowDown on the header row or the last view row, plain ArrowUp on the first view row, and only when there is a band to go to | After the column menu (header chords have modifiers) and before ranges, whose plain navigation would otherwise move the active cell. Keys pressed while focus is in a band never reach `_onKeyDown`: the band stops them. |
| row features | Alt+ArrowUp/ArrowDown on a data row while `rowDrag` is on; presses on a cell of the row drag column; Escape only while its tooltip shows | Its key claims are disjoint from every other layer's (nothing else uses Alt with the vertical arrows on a body row). Before ranges because of Escape: the first Escape dismisses the tooltip, the next clears the range; and because a press on a drag handle must not start a range drag. After editing, so an open editor (which suspends keys) is never interrupted by a row move. |
| ranges | Escape while a range exists, Ctrl/⌘+A, Ctrl/⌘+C/X/V, Shift+navigation; clears the range on plain navigation; drag | After every layer with keys of its own: the only claims not tied to a kind of row. |
| touch | Nothing: it watches touch presses on data cells for a long press and leaves them to the grid; its range handles take their own presses | After ranges, because its `afterPaint` places the handles from the ranges resolved in the same paint. |
| status bar | Nothing | After ranges: its `afterPaint` reads the ranges and the view after every other layer has settled them. |
| busy | Nothing (no key, pointer or paint hook; it watches `aria-busy`) | Anywhere; last. |

A layer that answers a plain navigation key (an arrow, Home, End or a page key without modifiers) by moving the active cell keeps that key from the layers after it. `_onKeyDown` then calls `navigated()` on those layers; ranges clears its range there, as it does for navigation it sees itself. Keys that toggle (Enter, Space, an arrow that opens or closes) do not move the active cell and leave ranges alone.

Layers do not import each other. Where one needs another, it goes through the element's public interface or through `GridHost`:

- ranges reads group rows for `groupRows` copies and exports through the element's `getRow()` (`snapshot()` in `ranges.ts`), and the filtered data rows through `GridHost.dataView`;
- ranges hands an unprevented paste to editing through `GridHost.applyUserEdits()` (null unless `editMode` is `apply`), see [Paste](#paste);
- editing reads the selected ranges for Delete through the element's `ranges` property;
- the column menu changes the grouping through `GridHost.setGroup()` and a column's aggregate through `GridHost.setAggregate()`;
- the element tells grouping that the rows are those of a pivot with `GroupingLayer.setPivoting()`; the pivot layer hands it the rows as `GroupData` with `tree: true`, `paths` and `totalNode` through `transformView`;
- the status bar reads the element's `ranges`, `totalRowCount`, `filteredRowCount` and `selectedCount`, and `GridHost.contentVersion`;
- grouping needs nothing from editing: `Pipeline.cellsChanged()` reports an edit to a grouped or aggregated column like one to a sorted column (their keys are in the query's `needed` set), and the query runs again.

`test/integration.test.ts` holds the tests of these interactions; a new layer adds its cases there.

New public surface (properties, events, column or view JSON keys) still has to be added to `ae-grid.ts`, `types.ts`, the README and the tests; keep that part of a slice small and separate from its layer.

Agent contract: `agent-contract.mjs` (next to `package.json`) lists what an AI-generated document may set on the grid, with a type and a size limit for every key, and `@aetherui-kit/agent` rejects everything else. When a slice adds to the public surface, decide there what a model may do with it, then run `pnpm generate:agent-artifacts`:

- A key of an input type (`AeGridColumn`, `AeGridEditor`, `AeGridView`, a format, a sort entry, a filter, a group level, a range, the copy options): add it to the matching schema, or under `notExposed` if models should not set it. A key that names a column takes the `columnId` schema, so it is checked against the declared columns; a key that names a row field takes `fieldName`, which refuses prototype paths.
- A new interface: map it under `publicTypes` when a document can send it, or list it under `outputTypes` when only the grid reports it or only a method takes it.
- A new property of the element: it becomes settable from a document when it has an attribute or an entry under `properties`. Give every property a schema; without one only its type text is checked. A property a document must never set (one that needs code in the page, like `remote`, or that belongs to the application, like `messages`) goes under `hostOnly` with the reason, which the validator puts in its `unknown-property` issue.
- A new event: it is offered as an action unless it is listed under `nonActionEvents`. List events that fire many times per gesture, and requests that only code in the page can answer. The detail reaches an action as a size-limited JSON copy (5,000 values; plain values before lists), so keep the facts a host needs in plain members next to any long list.
- A limit in the contract may be lower than the grid's, never higher. From the second wave on the limits are the grid's own numbers (`maxPivotRows` and below): `scripts/agent-artifacts.test.mjs` reads the constants from `src/internal`, so changing one there fails the check until the contract follows. Keep such a cap in a plain `const NAME = number` (or a product or difference with `MAX_COLUMNS`).
- Something the grid builds itself from a document's data inherits nothing the renderer forces on. The nested grid of `detail` is created without the host's `clipboardOptions`, so the copy guard (`guardFormulas`) that every agent-rendered grid gets would not cover it; that is why the contract exposes only the `keyValue` template (`notExposed.AeGridDetail`). If the nested grid is made to take the outer grid's copy options, the contract can allow it, together with lists of rows inside cells.
- Ids the grid generates (`pivot:…`): references that may name them use the `shownColumnId` schema, which does not compare them with the declared columns. Everything else names columns of the data.
- A new column of the grid's own (like the checkbox column `ae-grid:select`): give it an id that starts with `ae-grid:` and keep the id in a constant named `…COLUMN_ID`. The contract reserves the prefixes `ae-grid:` and `pivot:` (`reservedColumnIdPrefixes`), so a document cannot take such an id, and `pnpm check:agent-artifacts` fails for a `…COLUMN_ID` constant outside them.
- A property whose setter reads other properties (as `selectedRowIds` needs `rowId` and the rows): add it to `assignLast` in the contract. The renderer assigns properties in catalog order and those last, so a document renders the same whatever the order of its keys.
- A property that `view` also carries (as `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot` and `aggregates` are): add it to `conflicts` in the contract. The `view` setter replaces the whole view, so a document that sets both would render differently depending on the order of its keys; the validator rejects it.

`pnpm check:agent-artifacts` fails while a key or an interface of `types.ts` is in neither place, when a limit exceeds the grid's constant, and when the number of events changes without a decision. The regular-expression screen of `edit-spec.ts` (`isSafePattern`) has a stricter copy in `packages/agent/src/pattern-screen.ts`, because the agent package cannot import the grid; `packages/agent/test/grid.test.ts` checks that the grid keeps every pattern the copy accepts. Change both together.

### How to add…

**Cell editing.** Built; see [Cell editing](#cell-editing) below.

**Range selection and clipboard.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export).

**Grouping, aggregation, tree, pivot.** Grouping, aggregation and tree data are built; see [Grouping, aggregation and the total row](#grouping-aggregation-and-the-total-row). Pivot can be a group stage over row keys and column keys whose aggregates become generated columns.

**Export.** Done; see [Range selection, clipboard and export](#range-selection-clipboard-and-export). A further format is a `RowSink` (`cell-io.ts`) plus a method on the ranges layer.

**Column menus, filter UI, reordering.** Done: see [Column menus](#column-menus) below.

**Server-side and infinite rows.** Built; see [Server-side rows](#server-side-rows). The original note, for the record: A `RowSource` whose `isLoaded()` is false for missing blocks. Two contract additions are needed: a public way to assign such a source (a `data` shape or a new property), and a placeholder path in the renderer's row fill when `isLoaded()` is false. Sorting and filtering are then the server's job: the source receives the `PipelineQuery` instead of the local `Pipeline` and reports an identity view over the server's row count. When a block arrives, repaint with changed content.

**Master/detail.** Built, differently from this note; see [Master/detail](#masterdetail) for why. The original note: A layer with `transformView` inserting detail rows of its own kind after expanded rows and a `RowPainter` for them, plus a `RowMetrics` implementation with per-row heights (the element currently always creates `FixedRowMetrics`; make that choice replaceable through `GridHost` when this slice starts).

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default.

## Server-side rows

`remote.ts`. Follows the seam described under "How to add": a `RowSource` whose `isLoaded()` is false for missing rows, and a placeholder path in the renderer.

- **`RemoteStore implements RowSource`.** A source index is the row's position in the server's result. Rows live in blocks (`Map<blockIndex, Block>`, insertion order = least recently used first); `row()`/`value()` of a missing row are null/undefined, and `indexOfId()` knows the loaded rows. The store's `view` is a live `RowView`: `rowCount` is a getter (the count changes when the server states one, or grows in unknown-length mode), `openEnded` says the count is not final, `kindAt()` reports `ROW_REMOTE_ERROR` for rows of a failed block, and `loadedSpans(top, bottom)` lists the loaded stretches so nothing ever loops over ten million indices (`getRowIds`, `cell-io.ts`'s walkers and the selection use it).
- **One store per server view.** `_runPipeline` builds the `PipelineQuery` as usual (so `extendQuery` and the header UI keep working), then hands it to `remoteLayer.run()`, which returns the store for that sort/filters/quick filter, creating a new one when they changed or `purge()` was called. The local `Pipeline` gets an empty source. A new store object means every "is this still my source" check in other layers (editing's history and open editor) does the right thing without knowing about remote rows.
- **Requests** are decided in `afterPaint(window)`: the blocks under the rendered window and the block of the active row are needed; needed blocks that are neither loaded nor loading are requested, in a microtask (never inside the paint). When the new window does not overlap the previous one the viewport "jumps": requests wait until `debounce` ms have passed without another jump. Request ids are unique per grid; `provide()`/`fail()` look the id up in the current store only, which is what makes late answers harmless.
- **Unanswered requests.** Every open request records when its event went out; one timer (`onExpiry`, re-armed for the oldest open request) fails the blocks whose request is older than `remote.timeout` (default 30 s) exactly as `failRows()` does, with the message "The server did not answer in time". The request is closed then, so a late answer is outdated like any other. `whenIdle()` never waits for answers.
- **Not applied while remote.** `_runPipeline` asks the remote layer first; with a store it adopts the store's view and returns before any layer's `extendQuery`/`transformView`, so pivot, grouping, tree, the total row and aggregates take no part (`plain` is true, the pivot layer is `setSuspended`, the displayed columns are the user's). One de-duplicated console warning says so. The settings stay in their layers and in `view`.
- **Status bar.** `RowSource.loadedCount?()` (blocks, not rows) feeds `loadedRowCount`; the range statistics skip rows that are not loaded and mark the result `partial`.
- **Eviction.** When blocks are requested, blocks beyond `maxBlocks` are dropped oldest first (`Map` order; a block that is shown moves to the end), skipping the needed ones. A dropped block that was still loading forgets its request, so its answer is ignored.
- **Renderer.** `fillRow` checks `state.source.isLoaded(source)`: a row that is not loaded keeps its cells, gets `aria-busy` and the `loading-row` class. Error rows are a non-data kind with a `RowPainter` (`paintError`).
- **Selection.** `IdSelection extends SelectionModel` (keyed by row id, resolved through the current store) replaces the bitset in remote mode; `_setSource` swaps them. `headerCheck()` reports mixed while anything is selected.
- **Filter values.** `RowSource.distinct?()` lets a source answer `GridHost.distinct()` itself; the store fires `ae-grid-filter-values-request` and serves the returned labels through `value()` for indices from `LABEL_BASE` up.
- **Growth.** `_syncGeometry` anchors the top row when a view with `loadedSpans` grows (see the next section), because `ScrollScale.resize()` keeps a position that was assigned from outside proportional.
- Grouping and tree data are off in remote mode (`plain` in `_setSource`). Server-side grouping would be a `group` path in the request and a store per expanded group; not built.

## Master/detail

`detail.ts`. **Not** built as the note above proposed (a `transformView` that inserts detail rows). The grouping layer keeps display indices of its own (`locate(host.active.row)`, the `viewTop` table, row elements read back through `aria-rowindex`), and ranges, editing and the active cell hold display indices too; a second transform on top would shift all of them and each layer would need to learn about rows it does not own. Instead:

- **The view does not change.** A row with an open detail is *taller*. `GridLayer.rowMetrics(view, source, rowHeight)` (new hook, asked in `_syncGeometry` before every paint) returns a `SparseRowMetrics` (`viewport.ts`: sorted tall rows with prefix sums, `top`/`indexAt` by binary search, `variable = true`) or null. It must return the same object while nothing changed; a new object is a geometry change. The renderer writes an inline height on rows when `metrics.variable`.
- **The detail is a disclosure inside a cell.** `ColumnModel.setDetailColumn()` adds a pinned-left column with `special: 'detail'` (id `ae-grid:detail`). Its cells are created empty by the renderer and never pooled; the layer's `afterPaint` puts a toggle button (`aria-expanded`, `aria-controls`) in each and, for open rows, the region (`role="group"`), positioned under the row's cells at viewport width (`--_dx`, `--_dw`). So APG's "button in a cell" holds, and selection, ranges, copy and export never see a detail.
- **Heights are computed, never measured** (`detailHeight`): fixed, or from the number of nested rows or fields up to `maxHeight`. Positions of open rows: up to 32 by `viewIndexOf`, more by one pass over the view (only when the view or the open set changed; with server-side rows always by id, which is O(1) there).
- **Scroll anchoring.** When rows change height above the viewport, `_syncGeometry` records the row at the top before the swap and `moveTo`s its new position after `ScrollScale.resize()`; without it a position assigned from outside (a scrollbar drag, `scrollTop = …`) would be re-placed proportionally and the content would jump. `_revealRow` reveals the head (the cells) of a tall row.
- **Recycling.** Row elements are rebound to other rows, so the layer syncs the detail column of every rendered row after each paint. A nested grid that leaves the document has disconnected its layers, so it is never re-attached: the layer saves its `view`, removes it, and builds a new one when the row is rendered again. While focus is inside a detail the row is the active row (`focusin` → `setActive` on the toggle cell), which keeps it rendered.
- **Containment.** The region stops `keydown`, pointer and clipboard events and every `ae-grid-*` event of the nested grid (composed events would otherwise reach the page retargeted to the outer grid, and the outer layers).

## Pinned rows and bands

`pinned-rows.ts`, plus a small seam in the element that other slices can use.

- **Bands** (`GridHost.band(edge, name, order)`, `setBand(name, height, rows)`, `bandRowIndex(name)`). The canvas is `header`, `.bands-top`, `body`, `.bands-bottom`; both holders are sticky (`top: var(--_hh)` / `bottom: 0`) and as wide as the canvas, so their content scrolls sideways with the columns and not vertically. A band is a `rowgroup` element inside a holder; the bands of an edge are kept in ascending `order`. `setBand` tells the element the band's height and number of rows: `_bodyHeight` subtracts the band heights (so the scroll scale, paging, reveal and the range overlay need no change), `aria-rowcount` adds the rows, and `rowIndexBase` (1 plus the header rows plus the rows of top bands; `_rowIndexBase` is the only place it is computed) is what the renderer adds to a view index for `aria-rowindex`. Layers never compute a view index from `aria-rowindex`: they ask `host.viewIndexOf(rowElement)` (editing's double click, grouping's decoration and pointer handling, detail, remote), which is also right for the total row shown in its band (see "Total row in view"). `bandRowIndex(name)` numbers a band's first row: header rows, top bands in order, the scrolling rows, bottom bands in order, with a hosted view row counted where its band is.
- **Stacking.** Pinned rows use order 0 on both edges. A grand-total band calls `host.band('bottom', 'totals', 10)` and gets a rowgroup *below* the pinned rows (a lower order would put it between the scrolling rows and the pinned rows); it reports its size with `setBand` and numbers its rows from `bandRowIndex('totals')`. Band content must not use the class `cell`: `_paint` and `_onFocusIn` take a focused `.cell` for one of the renderer's.
- **The layer** renders one row per pinned entry with the renderer's cell geometry (pinned cells sticky, the unpinned ones for the column window of the last paint, plus the focused column), re-synced when the setting, `contentVersion`, the layout, the column window or the row count changed. Ids resolve through `source.indexOfId()` and show when the row is loaded.
- **Keyboard.** From the grid's side the layer claims the plain arrows that cross into a band. Inside a band its own `keydown` listener moves focus and stops propagation, so no other layer sees keys while the grid's active cell is elsewhere. Band cells have `tabindex="-1"`; on Tab the listener takes the active cell out of the tab order for that one key so that focus leaves the grid.

## Column menus

How the column menus slice works (`column-menu.ts` and the modules it uses). It is one layer; its public surface on the element is the `filterRow` property, the methods `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns`, `resetColumns`, `openColumnMenu`, `openColumnFilter`, `openColumnChooser`, `closePopups`, and the events `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`.

**State.** The layer keeps no state of its own that matters after it is closed. Sort changes go through `host.setSort()`, filters through `host.setFilters()` (always composed from the element's current `filters`), column order, widths, pins and visibility through `host.setColumnState()`. `column-ops.ts` holds the operations (`moveColumnTo`, `moveColumnBeside`, `setColumnsHidden`, `setColumnPinned`, `resetColumnState`, `autoSizeColumns`); the menu, drag, keyboard, chooser and the public methods all call them, and they are what emits the three column events, synchronously, only for effective changes. They work on `Pick<GridHost, 'layout' | 'columnState' | 'setColumnState' | 'emit'>`, which the element can provide before its first render (`AeGrid._columnOps`), so the methods work on a grid that has never been connected. The element reaches the layer for the methods that need the DOM through `columnUi(element)` (a `WeakMap` filled in `connect`).

**Where popups live.** The host is `role="grid"`, and a grid may only own rows (axe: `aria-required-children`; the same reason the live region is outside the grid). Anything with a role or focus that is not a row therefore has to be inside a cell. A popup (`popup.ts`) is appended to the header cell it belongs to and shown with `popover="manual"`, which draws it in the top layer: it is not clipped by the cell or the grid and needs no z-index, while its DOM and accessibility parent stay the column header. It is placed with fixed coordinates from the anchor's rectangle (below and inline-start aligned; above or end aligned when that does not fit; then clamped to the window) and re-placed after every paint and on window scroll and resize. Without the Popover API it is the same fixed-position element without the top layer. The owning header cell is made the active cell first, which exempts it from column virtualization, so the popup cannot be scrolled out of the DOM. If the cell does go away, `afterPaint` moves the popup (`Popup.rehome`, which shows it again and restores focus inside it): to the column's new header cell when the cell was only rebuilt (assigning `columns` again creates new `Col` objects, and the renderer rebuilds header cells whose `Col` changed), and, for the column chooser, which belongs to no column, to any header cell. A menu or filter panel whose column is gone or hidden closes.

**Event isolation.** The grid listens on its root for `keydown`, `pointerdown` and `click`, and a click on a header sorts. A popup stops propagation of those events at its root. It also prevents the default of a `mousedown` on anything inside it that cannot take focus (text, padding, separators): the nearest focusable ancestor of such a target is the header cell outside the popup, so the press would otherwise move focus there and close the popup. Synthetic `click()` calls never move focus, so only a real pointer shows this; check such changes with a real mouse. The header menu button and filter mark stop `click`. A filter row control stops `click` and `keydown` but lets `pointerdown` through, so the grid makes that header the active cell and it stays rendered while the control has focus. The layer's `keydown` only acts when the active cell is a header cell (`active.row === -1`) and the event comes from the cell itself.

**Header cells.** `headerCell()` adds the filter mark and the menu button and sets `aria-label` (the header text, so the controls do not leak into the name) and `aria-haspopup="menu"`. The renderer rewrites `className` and `style` of a cell on every relayout, so the layer keeps its state in attributes (`data-filtered`, `aria-describedby`) and child elements. Header cells are created and released as columns scroll; `afterPaint` brings the rendered ones up to date only when something changed (a header was created, a filter event arrived, the filter row was toggled) and does no layout reads on scroll frames unless a popup is open or a drag is in progress. Filter descriptions are spans in one `hidden` container in `host.overlay`, referenced with `aria-describedby`.

**Filter row.** The floating filters are inside the header cells, not a second row: an extra row group child would have to be a `row` and would shift every `aria-rowindex`. `host.setHeaderExtra(px)` makes the header taller (it is added to `--_hh`, the body height and the geometry key in the element), header cells get that much bottom padding, and the control is positioned in that band. A layer that adds real header rows (column groups) will need a different hook: rows above the header row change `aria-rowindex` of everything. `FilterCell.sync()` decides what an incoming filter is by comparing it with the last filter the control sent or was given (`commit()` stores what it sends before the grid hears of it): an equal filter is its own echo and leaves the text being typed alone; a different one is an outside change, which replaces what the control shows, also while it has the focus, and cancels the delayed apply of unapplied text (otherwise that text would overwrite the outside filter 250 ms later). When a header cell is rebuilt while its filter control has focus, the new control takes over the focus and the text typed but not yet applied (`FilterCell.interrupted()` / `resume()`); the browser reports that loss of focus with a `focusout` whose target is still connected, so the control decides in a microtask whether focus really left.

**Two conditions.** `{ kind: 'compound', join, conditions }` is normalized in `view-state.ts` (`MAX_FILTER_CONDITIONS` 2, same kind, single text/number/date filters; one condition collapses to the single shape). `Pipeline.build()` turns it into one `CoreFilter` of kind `'all'` or `'any'` with `parts` (each part what `coreFilter()` makes of a single condition, on the same key column), which `filterPredicate()` in the core combines; when a number compound needs exact comparison (a big operand or a big-integer column) the whole compound goes through `exactFilter()` instead: one mask column per column, filled by `maskJob()` from `exactTest()` of each condition and the join, with a signature that covers both. The panel builds both condition rows from one `conditionRow()`; the second row has its value fields only while it has an operator, and `readAll()` returns the single shape, the compound, or `undefined` while either row is incomplete. The filter row shows a compound as a summary.

**Distinct values.** `host.distinct(col, limit)` calls `Pipeline.distinct()`, which runs `pipelineCore().distinct(keyColumnId, rowCount, limit)` on the main thread below `WORKER_ROW_THRESHOLD` and in the Worker above it (message `{ t: 'distinct' }`, answered as `{ d: id, res }` under its own id counter, so a `run` neither cancels nor is confused with it). It counts with one `Map` over the key column and returns the `limit` most frequent values with counts and the source index of the first row of each (ties in ascending value order), the number of blanks and the number of distinct values. Values are filter keys: strings for text, numbers otherwise (epoch milliseconds, 0/1), which `filter-panel.ts` turns into set-filter values and compares with existing filters exactly as `coreFilter()` reads them. Labels come from `host.text(firstSourceIndex, col)`. A set filter is include-only, so a truncated list starts unchecked and never writes a filter that silently drops unlisted values. The request carries options (`DistinctOptions` plus, from the element's `_distinct()`, a `PipelineQuery` holding every filter but the column's own and the quick filter): `Pipeline.distinctOptions()` runs that query through the ordinary `build()` (same filters as the view, so masks and hand-overs are shared and nothing is invalidated; `lastNeeded` and `cancel()` are not involved), the needed key columns are handed over like for a run (number columns are `scan()`ned first), and the core counts over `filterStage(options.req)` instead of over every row. `options.search` (lower-cased) keeps only values whose text contains it (text as it is, numbers by `String(value)`, dates by ISO text); `options.keep` lists keys that are returned whatever their rank, with count 0 when only rows outside the counted ones hold them (one extra pass that stops at the last one found). The answer has `more`: counted (matching) values left out by the limit. In the panel a value has one `ValueItem` (`byKey`), shared by the list and by search results; an item checked in search results is adopted into the list (`adopt`), so `commitValues()` stays "checked items of the list plus `extras`".

**Reordering.** A drag starts in `pointerdown` (left button, mouse or pen, on a header but not on the resize handle or the layer's controls) and becomes a drag after 6 px; the layer returns `false` so the grid still makes the header active. The drop position is computed from the pointer and `host.layout` (region offsets, `x` and `width`), never from rendered cells, and only among the columns of the dragged column's own region. The indicator and the ghost are role-less children of `host.overlay`. Near the edges of the unpinned region the viewport is scrolled once per frame. The click that follows a drag is swallowed in the capture phase.

**Auto-size.** Measures the header text and `host.text()` of the rows in the last render window on a canvas with the cells' computed font, with a budget of 40,000 measurements, so it does not depend on which cells exist and causes no layout.

## Column groups

`column-groups.ts` is one layer with two halves.

**Model (works before the grid has rendered).** `setGroups()` validates `grid.columnGroups` into `GroupNode`s (id, header, level, parent, `collapsible`, the `collapsedShows` set, all descendant column ids) and a `paths` map from column id to its ancestors, outermost first. Recursion is bounded by the depth cap (5), so cyclic input ends there; the number of groups (500) and of entries looked at (6,000) is capped too. A column belongs to the first group that names it. The collapsed groups are a set of ids as requested (`view.collapsedColumnGroups`); ids that match no collapsible group have no effect and are not reported by `viewState()`, which returns nothing while no group is collapsed. The element reaches the model through `ColumnGroupsLayer` (`setGroups`, `groups`, `pathOf`, `suppressed`, `setCollapsed`, `collapsedIds`, `onToggle`).

**Collapsing does not use `hidden`.** `ColumnModel.suppressor` is a function the layout derivation calls with the columns that are not hidden, in display order; it returns the ids to leave out. `suppressed()` makes two passes over those columns: the first records, per collapsed group, its first shown column and whether any `collapsedShows` column is shown; the second keeps a column only if every collapsed ancestor keeps it. A collapsed group whose kept column was taken away by a collapsed group inside it gets its first column back, so a group never disappears. `ColumnModel.refresh()` invalidates the layout when the answer changes (the `columnGroups` setter, `applyView`, `onToggle`). `getState()` does not see any of it, so `view.hidden`, the visibility events and the chooser are unaffected.

**Rendering.** `afterPaint` calls `render()`, which returns after a few comparisons unless the layout version, the model version, the header height or the set of group cells in sight changed. `computeRuns()` (once per layout and model version) walks the three regions and produces, per level, the *runs*: maximal sequences of adjacent laid columns with the same group at that level. One run is one header cell. That single rule gives the split on pinning and on reordering, and bounds the work at columns × levels. A run with nothing deeper under any of its columns gets `rowSpan = depth - level`.

The DOM is one `div[role=row][part=header-group-row]` per level, inserted into the header row group before the column header row. Pinned cells live in zero-width `position: sticky` holders (`role="presentation"`) at the two edges; unpinned cells are absolutely positioned children of the row at `leftWidth + x`, exactly like body cells, and only the runs intersecting the visible range ± 300 px exist (plus the one that has focus). Row 0 also has two sticky backdrops as wide as the pinned regions and as tall as all group rows (z-index between unpinned and pinned cells), because a pinned region can have gaps where a column has no group. A cell's element is keyed by level, group, region and the ordinal of the run within that group and region, so collapsing or resizing reuses the focused element. The label of an unpinned cell is `position: sticky` so a group wider than the viewport keeps its text in sight (the cell uses `overflow: clip`, which does not make it a scroll container).

**The header-row hook.** `GridHost.setHeaderRows(count)` is the counterpart of `setHeaderExtra`: `count - 1` rows *above* the column header row. The element keeps `_headerRows`, sets `--_hl`/`--_gh` to their height (the column header row is `calc(100% - var(--_hl))` tall), subtracts it from the body height, includes it in the geometry key and tells the renderer; `aria-rowcount` and every `aria-rowindex` follow from `_rowIndexBase` (`1 + headerRows + rows of the top bands`), the one place that knows the first body row's index. Nothing reads `aria-rowindex` back from the DOM: a row element is mapped to its view index with `GridHost.viewIndexOf()`. `GridHost.headerOffset` is the height, used by the chooser's anchor.

**Focus.** The active-cell model is not extended above row −1. A group cell is the layer's own focusable element (not a `.cell`, so `_paint` never refocuses over it and `_onFocusIn` ignores it); its row stops `keydown`, `click`, `pointerdown` and `dblclick`, so the grid never reads a key on a group cell as the active cell's (Enter would sort). The layer's `keydown` hook takes ArrowUp on a column header and focuses the run covering that column at the deepest level; from there the row's own listener moves by `navColumn` (the column vertical movement returns to) and `runAt(level, columnIndex)` (binary search). While a group cell has focus it has `tabindex="0"` and the active cell `-1` (`swapTabStop`, re-asserted after each paint because the renderer restores the active cell's tab stop when the active cell changes), and `focusout` swaps back. A focused cell that leaves the rendered range during a deliberate move is replaced by its target; one whose run disappeared gives focus to the active cell.

**Other layers.** `GridHost.columnGroupPath(columnId)` is what the column chooser (headings, `CheckItem.level` and `mixed` in `check-list.ts`) and the writers use. `CellSnapshot.groupLines(block)` (set by `ranges.ts` for `groupHeaders: true`, built by `groupHeaderLines()` in `cell-io.ts`) gives `ClipboardWriter`, `CsvWriter` and `XlsxWriter` the lines to put above the column headers.

## Row features

Four small features share `row-features.ts` (one layer) and a few hooks.

**The grid's own columns.** `ColumnModel.setRowColumns(dragHeader, numberHeader, numberWidth)` puts `ae-grid:rowdrag` and `ae-grid:rownum` in front of the selection column in the left region. They are `Col`s with `special: 'rowdrag' | 'rownum'` (`'select'` is the third), built like the selection column, so every place that skips `col.special` (sorting, menus, resize, ranges, the chooser, `getState`) already skips them; user ids starting with `ae-grid:` are rejected. The renderer never pools their cells and asks `RenderState.specialText(viewIndex, col)` for their text: the row number is `viewIndex + 1`, so it costs nothing per row and needs no pass over the view. The element recomputes the number column's width from the digit count of `rowCount` at the start of `_syncGeometry`. For `rowNumbers: true` in an export, `planExport` prepends `rowNumberColumn()` to the block and `cellValue()` answers it from `CellSnapshot.rowNumber`, which both row walkers set before each `sink.row`.

**Cell decoration.** `GridHost.setCellDecor(fn)` registers one function the renderer calls after it wrote a cell's text (`RenderState.cellDecor`, at most one layer). It is the only per-cell hook, so it must stay cheap: for a column without rules and a cell without recorded state it returns after two checks. Rules are compiled once per `columns` assignment by `normalizeConditional()` into closures over one value; they mirror `pipeline-core.ts` (blank handling, lower-cased text, whole-day date bounds) so "the rows a filter would show" and "the cells a rule marks" are the same set. What a cell currently shows is remembered in a `WeakMap<HTMLElement, { tone, bold }>`: cells are recycled across rows and columns, so the decorator writes attributes only when the state differs and removes them when no rule applies. Tone descriptions are hidden spans in the overlay (not in the grid's accessibility tree; `aria-describedby` reads hidden targets).

**Row moves.** Pointer drags start in the layer's `pointerdown` on a `rowdrag` cell and run on `window` listeners; the drop slot comes from `metrics.indexAt(virtualTop + pointerY)`, never from the DOM, and the indicator is positioned at `metrics.top(slot) - scrollOffset` inside the body like a row. Auto-scroll uses `host.scrollBy` once per frame. Alt+Arrow goes through the layer's `keydown`. Both end in `requestMove(from, to)`: it emits the cancelable event and then calls `GridHost.moveSourceRow(fromSource, toSource)`, which the element answers only in apply mode. Moves are allowed only when nothing reorders or removes rows (no sort, filter, quick filter, group or tree), which is exactly when view index and source index are the same order; that is why the source can be moved by `RowSource.move()` (`Array.prototype.splice`; `copyWithin` per column for columnar data, O(distance) per column) and no pipeline run is needed. Because source indices are row identity for the selection and the active cell, the element remaps both through the permutation of the move and replaces the source through `_setSource()`, the same path as a `data` assignment (sort keys and the edit history are dropped).

**Tooltip.** One `div[role=tooltip][popover=manual]` at a time, appended to the cell it describes (the grid role may only own rows; the pointer can travel onto it without leaving the cell) and shown in the top layer so the cell's clipping does not apply. It is positioned once from the cell's rectangle and removed on any paint where the cell, the scroll position or the row changed, on `focusout`, `pointerout`, a press and Escape (the layer claims Escape only while a tooltip shows, which is why it sits before `rangesLayer`). `scrollWidth > clientWidth` is read only when the delay expired, for one cell.

## Busy indicator and main-thread work around the Worker

**Indicator.** `busy.ts` is a layer with only `connect` and `disconnect`. The element already sets `aria-busy` when `_runPipeline` gets a promise and removes it in `updated()` once the result is adopted; the layer watches that attribute with a `MutationObserver`, starts a 150 ms timer when it appears and removes timer and indicator when it goes. The indicator is a role-less, `aria-hidden` child of `base` (`part="busy"`), absolutely positioned at `--_hh`, with `pointer-events: none`; it is announced once per appearance through the shared live region. No hook in the element was needed, and `loading` (which also sets `aria-busy`) is left to its own overlay.

**Where the main thread was held.** Looking for the stalls reported at one million rows, a table of row objects (names, prices, quantities, dates) was sorted and filtered in a page with a `longtask` observer and timers around the element's and the pipeline's methods, each change started from its own task (a change made from a devtools evaluation is not a task and is not reported). Two places accounted for every long task seen, and both scale with the machine:

- **Building the request read a whole number column synchronously.** `build()` asks `isBig(col)` for every number column it sorts, filters or aggregates by, and the first question called `keyColumn(col)`, which converts all rows in one go. For row objects that was the whole of the stall on the first numeric sort (a typed array is its own key and costs nothing). `run()` now collects those columns (`unscanned()`), reads them through `scanColumn()` in slices with `pause()` between stretches, and only then calls `compute()`, the former body of `run()`. The promise it returns is settled by the scan's continuation, or with null by `cancel()` when a newer request or a new source arrives, exactly as a request in flight is. Cells written while a column is read bump the same `edits` counter the hand-over uses, and the scan starts over. The columns it collects are those of the sort, the number filters, the group levels and aggregates, the aggregates of tree data, and the row fields, column fields and values of a pivot. The pivot's were missing at first: the first pivot of a grid read its number columns in one task (60 to 90 ms at a million row objects with two value columns here, 0.1 to 0.26 s measured elsewhere), and later pivots did not because the answer is kept.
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

One element per range in `host.body` (`part="range"`, `aria-hidden`), laid out in `afterPaint` from metrics, never from rendered cells. A range covers cells, so where rows have open details (`metrics.variable`) it is drawn in pieces: a piece ends with the cells of a row that has a detail (`GridHost.rowHeight` below its top) and the next begins with the following row, with the border open between them (`cut-bottom`, `cut-top`). Only the rows near the viewport are looked at. The touch handles sit on the same cell edges.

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

### Cut

`onCut` (the `cut` clipboard event on the element) and `cut()` run `cutCells()`: it refuses selections above `MAX_CLEAR_CELLS` (in `contracts.ts`, shared with Delete), calls `copyCells(…, quiet)` and, once the copy is known to be written and `selectionKey()` (ranges and active cell) is unchanged, asks the editing layer through `host.clearUserCells()`. That is `clearForCut()` in `editing.ts`, a thin wrapper around `clearSelected()`, the loop Delete uses (`clearCells()` is the other wrapper and keeps Delete's announcement). The ranges layer announces and emits `ae-grid-cut`; the editing layer emits the `ae-grid-cell-edit` events and records the undo step.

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

`internal/editing.ts` is a layer (`editingLayer`, the second entry of `layerFactories`, after grouping; see [The layers together](#the-layers-together)); `internal/edit-spec.ts` holds everything about editing that is pure data. The element only forwards its public methods (`applyEdits`, `undo`, `redo`, `startEditing`, `stopEditing`) to the layer and stores the two properties (`editMode`, `readOnlyField`) the layer reads through `host.element`.

### Column data

`ColumnModel` calls `normalizeEditor()` for editable columns, so a `Col` carries `editable`, `editor` (a validated `EditorSpec`, the default for the type when none was given) and `readOnlyField`. `normalizeEditor` caps options (1,000), lengths and `maxLength`, drops bad bounds, and compiles `pattern` (with the `u` flag only, so a brace is always a quantifier and `\u{…}`/`\p{…}` always an escape; `quantifierAt` reads counts of any length and reports a malformed brace instead of skipping it) only if `isSafePattern()` accepts it: no backreferences or lookarounds, no quantified group containing a variable-length repetition (in any spelling) or an alternation, and a bounded product of the choices a backtracking matcher has (lengths of each repetition, alternatives of each group; at most 2^20). With the 256-character cap on pattern-checked text this bounds the regex work, which runs on the main thread at commit.

### Big integers

`readLocaleNumber()` (edit-spec.ts) returns the double and, for a whole number of at most 30 digits, the exact `bigint` built from the typed digits before any `Number()` call. `parseEdit` compares `min`/`max` (`EditorSpec.minExact`/`maxExact` when the bound is whole) and a whole `step` with that bigint, and decides the stored kind from `ParseContext.big` (`'bigint' | 'string' | null`) and the storage: BigInt arrays get a bigint, a big-integer column gets its own kind, and a place that holds doubles refuses a typed whole number whose double differs (`INEXACT`). The editing layer's `bigKind()` supplies the kind without scanning the column: the cell's own value, else a cached sample of 256 rows (dropped when the column is written). `toStorable` refuses to round a bigint or digit string into a typed number array, and `toBigKind` gives `applyEdits()` values the kind of a big-integer column. `rawFor()` hands a pasted digit string or bigint to `parseEdit` as digits.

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
- keys that depend on every value of the column, or that only the main thread can compute exactly, are dropped and rebuilt on demand: the exact values of a big-integer column (`big|f`, which the core ranks and sums) and the masks of exact number filters on the field (`mask|<column id>`; a mask remembers its field). A big integer written into a number column marks the field as big whether or not a key is cached.
- a hand-over to the Worker that is under way for one of these ids has already sent some rows. `edited(id)` bumps a counter that `upload()` compares after every pause; when it changed, the hand-over starts over from row 0 with a fresh key job (the Worker's `appendColumn` starts a new column at row 0).
- it returns whether the last query read the column (`lastNeeded`, the ids of the query's `needed` set: filters and their masks, the quick filter, sort keys, group levels, aggregates, tree parents and ids). The element then sets `_pipelineDirty` and requests an update, so the usual path runs (`_runPipeline` → `_adoptView` → `transformView`), `whenIdle()` waits for it, and a result that was in flight is discarded. **This is the one place that decides whether an edit changes the view**: a stage that reads rows must do so through key columns listed in `needed`.

### Changes without an editor

`applyUser(edits)` (pastes, see [Paste](#paste)) and `clearCells()` (Delete) change cells the user did not open an editor on, under the same rules. `rawFor()` turns a typed value into the state a control of the cell's editor would have, and `parseEdit` validates that, so there is one set of rules. `clearCells()` takes its cells from the element's `ranges` (else the active cell), asks for each with a cancelable `ae-grid-cell-edit`, and writes the rest as one step in `apply` mode; more than 100,000 cells are refused. `applyEdits()` before `connect()` is queued and run from the first `afterPaint`.

### The active cell while data is replaced

Not part of this layer, but found by it: `_setSource()` shows an empty stand-in view while a sort, filter or grouping has yet to run on new data (`_placeholder`). `_validateActive()` then has no row to keep the active cell on and parks it on the header; it now remembers where it was (`_heldActive`: view row and source index, remapped by row id when the source is replaced again), and `_adoptView()` puts it back unless `_setActive()` moved it meanwhile. The editing layer's own `settle()` (for a listener that assigns `data` during a commit) is unchanged and still decides where Enter or Tab leads.

## Testing

Tests in `test/` cross the public interface only: properties, methods, events, and the shadow DOM through roles, ARIA attributes and CSS parts. `test/helpers.ts` has the fixtures. `test/integration.test.ts` covers what the layers do together (key ownership, ranges with popups, copy and export under column changes and grouping, paste and Delete as edits, edits under grouping, and one-million-row runs of each). Large-data tests use typed-array columns; the 200,000-row test is the one that exercises the Worker path, and the consumer smoke test (`scripts/consumer-smoke.test.mjs`) exercises it again from a minified bundle of the packed tarball.

## Pivot (`pivot.ts`, the pivot stage in `pipeline-core.ts`)

**Shape.** The pivot is computed by the pipeline and shown as ordinary rows and columns, so nothing downstream needs to know about it. `pivotLayer.extendQuery` puts `query.pivot` on the query (and moves `query.sort` into it: in pivot mode sort entries name generated columns and order row groups). `Pipeline.buildPivot` translates it to `CorePivotRequest` (key column ids, the aggregate kernels' specs with `blank: true`, `maxCombos = floor(maxColumns / values)`), and `pivotStage` returns a `CorePivot` on the result, which `wrap` puts on the view as `view.pivot` (`PivotData`). The Worker posts and transfers it like groups. `pivotLayer.transformView` then builds a `PivotTable`:

- a `RowSource` whose rows are the row-group nodes (and the grand-total node), with `value(node, col)`, `rowId` (the JSON key path, `'total'`), `indexOfId`, `derived: true` (paste refuses a derived source);
- a second `ColumnModel` filled with generated `Col`s through `setGenerated()`;
- a `GroupData` with `tree: true`, `paths` (key paths instead of row ids) and `totalNode`, which it returns as the view's `groups`. The grouping layer flattens it like tree data, so expanding, the treegrid keyboard and ARIA are its code.

The element has two getters for this: `_columns` (the pivot's `ColumnModel` or `_userColumns`) and `_shown` (the pivot's `RowSource` or `_source`). Everything that draws or reads displayed cells uses them; filters, the quick filter, view state of layers and `extendQuery` use `_userColumns`. Leaving pivot mode therefore restores the columns exactly: their state was never touched. Row selection is switched off while a pivot is shown (its rows are not rows of `data`), and `_adoptView` finds the active row again by id whenever `_shown` changes. `GroupingLayer.setPivoting()` swaps the remembered expansion between "groups or tree" and "pivot rows" when the mode flips, so each comes back as it was.

**Pivot stage.** Filter, then order the rows by the row keys with the group stage's radix passes and derive the node arrays (`level`, `parent`, `size`, `childCount`, `pos`, `firstRow`, `count`). The pivot columns are reduced to one dense combination code per row (a `Map` per column pair, densified progressively); combinations are sorted by key, empties last, and cut at `maxCombos` (`comboTotal` keeps the real number). For each level, and once for the grand total, one radix pass orders the rows by `node * K + combination`; every (node, combination) that has rows is then a contiguous run, handed to `aggregate()` as a synthetic node. So each cell is computed from its own rows by the exact kernels, nothing is merged, and the result is sparse: `cellStart[node]..cellStart[node+1]` indexes `cellCombo` and one `CoreAggValues` per value (CSR), bounded by the number of rows, not nodes x columns. Row totals and the grand total are aggregated from their rows the same way. Sibling order by a generated column, a total or the keys is applied before the nodes are laid out; the total node is always last.

`PivotTable.value` does a binary search in the node's run; a missing combination is `null`, or `0` for counts. With `blank`, the sum kernels return "none" for no values, which is what makes "rows but no values" blank as well.

**Sort.** There is one sort list. `resolveSort()` (`view-state.ts`) splits it: `applied` are the entries whose column is in the displayed set (`_sortColumn`), which become `_sort` and go to the pipeline or to a row request; `all` (`_sortAll`) also has the entries of the other set, which wait (the application's columns while a pivot is shown, any id with `PIVOT_ID_PREFIX` while it is not). `sort`, `view.sort` and the `ae-grid-sort` baseline are `_sortAll`, so the switch itself is not a sort change and warns about nothing; `_setSort()` (headers, the column menu) replaces the applied entries and keeps the waiting ones.

**Ids.** `pivot:rows`, `pivot:<JSON keys>:<column>:<fn>`, `pivot:total:<column>:<fn>`. `parseId` reads an id back without the data, so a sort on a generated column that is not on display yet (a view restored in one go) becomes a placeholder `Col` (`sortColumn`) and reaches the first pipeline run. Column state of a view that sets a pivot is held (`holdColumnState`) until the generated columns exist.

**Header rows.** The rows above the column headers are drawn by one layer, the column groups layer (see [Column groups](#column-groups)): it renders one `role="row"` per level with a `columnheader` per run of adjacent columns of one group in one pinned region, windowed horizontally, and it owns their focus and keys. The pivot layer is a *provider* for it: `PivotLayer.headerGroups()` returns a `GeneratedHeaderGroups` (`token`, `pathOf(columnId)`), wired by the element with `ColumnGroupsLayer.setGenerated()`. While it answers (a pivot is on display), the header rows show those groups and `columnGroups` waits, because it names the application's columns, none of which is in the layout then; when it answers null the application's groups are back. A value column's path has one group per pivot column key (columns that share a key prefix share the group *objects*, which is what joins them into one cell), the total columns share one group that spans every level, and the column of row groups has one single-column group per pivot column carrying that column's header. Generated groups cannot be collapsed, are not in `view.collapsedColumnGroups`, and bypass the caps of `columnGroups` (the pivot has its own: 8 levels, `maxColumns`). `GridHost.columnGroupPath()` answers for whichever is shown, so `groupHeaders` in copies and exports covers both with one code path (`groupHeaderLines`).

**Header rows and the active cell.** There is one keyboard model for header rows. The active cell never leaves the row of column headers (`-1`) upwards: a header group cell takes the DOM focus and the tab stop itself (`swapTabStop`), handles its own keys and stops them, and hands the focus back with `setActive(-1, column)`; `activeCell`, `focusCell()` and `ae-grid-cell-focus` know rows `>= -1` only. The layer remembers the column a walk is on (`navColumn`), so ArrowDown from a spanning cell returns to the column it was entered from.

## Total row in a band, aggregate choices, roll-ups, path trees

- **Total row in view.** The total row (the grand total, or a pivot's `totalNode`) is the last row of the view and stays one in every respect: the renderer draws it, it can be the active cell, ranges, copies and exports include it. Only its place on screen differs. The grouping layer owns a bottom band `total` (order 100, so below the pinned rows' band, order 0), gives it the row's height with `setBand('total', height, 0)` (no rows of its own: the row is counted as a view row) and calls `GridHost.setBandRow('total', viewIndex)`. The element then (a) hands the renderer `RenderState.bandRow`, `bandRowHost` and `bandRowIndex`: `bindRow` parents that one row in the band element instead of the body, without a transform, keeps it rendered wherever the window is, and numbers it after the rows of the bands above it; (b) sizes the scrolling area without the row (`_scale.resize(metrics.total − height(last), _bodyHeight)`); (c) reveals the row before it when asked to reveal the hosted row. The space below the scrolling rows is accounted for in exactly one place, the bands (`_bandBottom`); there is no second inset. `GridHost.bandRow` / `bandRowHost` tell layers about it: the pinned-rows layer orders ArrowUp/ArrowDown as last scrolling row → pinned bottom rows → total row, and the ranges layer draws the part of a range over the total row inside the band (`.range.cut-top`, the part among the rows `.range.cut-bottom`) and maps a pointer over the band to that row. Nothing is measured.
- **Label and first-column value.** `paint()` gives the label up to the first aggregate's column (at least `MIN_LEAD_WIDTH`). When that column starts inside the label's space, the label's width is cut to leave the value the end of the column and the value gets a start padding of the label's width, so the two never overlap.
- **Chosen aggregates.** `ColumnModel.setAggregates()` validates `{ columnId: fn | null }` against the definitions and writes the effective function into `Col.aggregate`, which is what the grouping query, the painter and `groupRows` copies read; the definitions' own values are kept to restore them. `getAggregates()` returns only the differences (`view.aggregates`). The column menu calls `GridHost.setAggregate()`.
- **Submenus** (`menu.ts`). A `MenuEntry` may have `submenu` and `radio`. A submenu is a `role="menu"` element after its item, hidden until opened; keys are handled per level (the list the focused item belongs to). Items use a roving `tabindex`.
- **Tree roll-ups.** `query.tree.aggregates` become `CoreTreeRequest.aggs`. In pre-order the subtree of node `g` is rows `g .. g + size[g]`, so `treeStage` hands the kernels synthetic nodes (`start = g`, `span = size[g]` for rows with children) and gets one exact value per parent. The work is the sum of subtree sizes; above `64 * rows + 1e6` no roll-ups are computed. `decorate()` writes the text into the parent's cells (`data-rollup`) after every paint and restores a cell's own text when it no longer shows a roll-up.
- **Path trees.** `buildTree` makes the path field a key column of its own (`keyId` gives it the id `path<delimiter>|<field>`, apart from the text keys of a visible column on the same field) whose keys are the segments joined by U+001F (`toPathKey`, by the delimiter kept for that `Col`); `treeParents` maps each path to its first row and gives every row the row of its longest proper prefix as parent. The rest of the tree stage is unchanged.

## Status bar (`status-bar.ts`)

A layer with no claims. `afterPaint` (and `ae-grid-range-change`, which can happen without a paint) calls `sync()`: it creates or removes the bar (appended to `.base`, which becomes a flex column so the viewport gives up the height and the element's `ResizeObserver` does the rest), rewrites the counts when they changed, and starts `compute()` when the key of ranges, `contentVersion`, layout version and row count changed. `compute()` walks the range rectangles row by row, yields with `setTimeout(0)` every `SLICE_CELLS` cells, stops when a newer run started, and stops reading at `MAX_STATUS_CELLS`. The result is shown, reported once (`ae-grid-status-change`, deduplicated by JSON) and announced after a delay. The bar wraps its items in a narrow grid, so its height is not a constant: a `ResizeObserver` on the bar (created and released with it) writes `--_sbh` on `.base` for the overlay that ends above it.

## Known gaps

- DOM order of rows and cells is not visual order (recycling). Screen readers in grid navigation mode use the indices; browse-mode reading order can differ.
- Text sort of a very high-cardinality column still collates every distinct string once (in the Worker); with a million distinct long strings that takes seconds.
- The quick filter keeps the text of high-cardinality number and date columns in the Worker once a word made of digits or date characters was used (about 8-25 MB per column per million rows).
- Exact number filters are decided on the main thread (the mask in slices when it is for the Worker). Set filters and the quick filter still see integers beyond 2^53 as doubles.
- Scaled scrolling: scrollbar buttons and track clicks are positions like any other and move proportionally, not by a page; only wheel and touch move 1:1.
- The total row is hosted in a band only when it is the last row of the view; a layer that puts rows after it would have to host those too. While the row has focus and the user scrolls, it stays where it is (it is always in view).
- A submenu of a column menu opens in place under its item, not as a flyout.
- Server-side rows: no server-side grouping, pivoting or tree; `whenIdle()` does not wait for answers (a request that is not answered within `remote.timeout` shows its rows as failed, with Retry). Columns are not generated (`autoColumns` reads `data`). The `keep` list of a set-filter search (checked values that must stay listed) is not sent with `ae-grid-filter-values-request`; `search` is.
- Master/detail: automatic heights assume the default paddings, header height and row height of the nested grid; a theme that changes them gets a detail that scrolls a little or leaves room (set `detail.height`). Cells of pinned rows and details are not part of `activeCell`.
- Master/detail: every open detail is a tab stop of its own (the nested grid's active cell, or the field list), in DOM order. With more than 32 details open (and local data), each open or close looks the open rows up in one pass over the view, inside that paint; scrolling does not repeat it. `CONTAINED` in `detail.ts` lists the events that stop at a detail by name: a slice that adds an `ae-grid-*` event must add it there, or the nested grid's event reaches the page as if the outer grid had fired it.
- A grid that is taken out of the document and put back paints again and rebuilds its details and its status bar. `connect()` runs once per layer and `disconnect()` every time the element leaves the document, so a layer releases there only what must not outlive the document (timers, drags, open popups and editors, listeners on `window` or `document`) and keeps listeners and observers on the grid's own elements; whatever it does release is re-armed by the next paint (the detail layer's click listener, the expiry timer of open row requests, the busy indicator). The integration suite removes and re-inserts a grid with every layer in use and counts the events of each interaction.
- Pinned rows: the bands do not scroll, so bands taller than the grid leave no room for rows. The cells of pinned rows are not reported by `ae-grid-cell-focus`/`ae-grid-cell-click` and cannot be edited, selected or copied.
- Resolving remembered key paths after a pipeline run reads one value per sibling group on the main thread (only for parents that have remembered children): about one pass over the outermost groups when any outermost group is toggled.
- Expansion state of groups beyond the `MAX_TOGGLED` cap, or with keys longer than 500 characters, is not remembered across pipeline runs.
- Tree data: `group` and `grandTotal` are not applied while `tree` is set (no total row for a tree), and levels deeper than 255 are reported as 255. A path tree does not invent rows for missing prefixes. Roll-ups are display text written after the paint: `getRow().data`, copies and exports give the row's own value, and very deep trees (more than about 64 subtree visits per row) get none.
- Pivot: keys that differ only after 500 characters get a numbered id; which groups were open before the pivot is remembered by the grid but is not part of a pivoted view (its `expansion` is that of the pivot's rows); row selection, editing and paste are off; with more combinations than `maxColumns` the hidden ones are only in the row totals.
- Status bar: the bar is `aria-hidden` (announcements carry the numbers); a range over several million cells takes a few seconds of sliced work before the numbers appear.
- Pointer presses on a non-data row are not hit-tested by the grid; the layer that owns the kind handles them in `pointerdown` (its `hit` is null there).
- Only Chromium is tested in this repository's grid suite.
- Column menus: no collapse or expand item for a column group (the toggle is in the group header). On a browser without the Popover API a popup opened from a pinned header stacks inside that cell's stacking context.
- Column menus: the first distinct-value request for a text column of a large row-object source extracts the column's strings on the main thread, like the first filter or sort on it.
- Ranges: touch selects one range at a time (no additional ranges by touch) and its handles are not exposed to assistive technology (the keyboard path is); no range header highlighting; the pinned part of a range overlay can trail the sticky cells by a frame while scrolling sideways. Ranges are positional, so after a sort the active cell (which follows its row) may no longer be the anchor of the range; Shift+Arrow then starts a new range.
- Clipboard: copy of several ranges stacks them without checking that they line up. Dates pasted with month names are parsed by `Date`, which depends on the engine.
- Column menus: a search over all values of a cut set-filter list matches numbers by their digits and dates by ISO text, not by the formatted label.
- Tooltips: one tooltip at a time, owned by the row features layer, for body cells (`column.tooltip`) and for header cells whose label is cut (always). While it is open the layer listens for Escape on the document (capture) and removes the listener with the tooltip; a key press that closed it there is claimed in `keydown` so that the layers after it do not act on the same key.
- Header rows: the cells of header groups (column groups, pivot keys) are not part of `activeCell`, `focusCell()` or `ae-grid-cell-focus`; they are reached with ArrowUp from a column header.
- Conditional formats and cell tooltips apply to the cells of the scrolling data rows only: not to pinned rows, group rows, the total row (which is shown in a band) or the cells of a pivot. Rows cannot be moved in pivot mode or with server-side rows (`rowMoveBlockedPivot`, `rowMoveBlockedRemote`).
- XLSX: dates are written as UTC wall-clock time whatever the column's `timeZone`; optional fraction digits and compact notation fall back to the General format. Generated files were read back by the test suite, by openpyxl and by LibreOffice, not by Microsoft Excel.
- Multi-line editor: `editing.ts` keeps a third control (`area`) next to the input and the select; `placeBox()` adds `.multiline` (and `.up` when the box would leave the grid at the bottom and fits above) after the box is in its cell. Rows have one height, so a multi-line value is shown on one line outside the editor. `Alt+Enter` inserts the line break itself and respects `maxLength`.
- Filters: a compound holds at most two conditions (`MAX_FILTER_CONDITIONS`); the panel has no way to add a third.
- Column sizing: a fit made by `sizeColumnsToFit()` is not part of the view (its widths are); a restored view does not keep fitting. Flex columns are not laid out per pinned region: they share the viewport's leftover wherever they are.
- Generated columns: nested objects are not flattened, and types come from the first 100 rows only.
- Tree issues: lists hold the first 100 rows per kind; the rows of a loop other than the one whose link was cut are not listed.
- The copy limit (20,000,000 cells) and the 4 GB ZIP limit are not reached by any test.
- Cell editing: an edit cannot be started by IME composition on a cell; the date editor works on the UTC calendar day and drops a time of day; the validation message of the only row of a one-row grid relies on `overflow-clip-margin` (clipped where that is unsupported).
- `applyEdits()` with a `rowId` field builds the id index on first use (one pass over the rows); so does applying a paste. `applyEdits()` queued before the first render returns `{ applied: 0, rejected: [] }`.
- Undo and redo of a step with many cells dispatch one `ae-grid-cell-edit` per cell. A paste applied in `apply` mode validates and writes up to 200,000 cells in one task.
- A copy or export with `groupRows` that runs in slices reads group rows live; expanding or collapsing while it runs changes what is written.
- The pattern screen (`isSafePattern` in `edit-spec.ts`) can be passed by a repetition hidden behind braces, found while writing the agent contract and not fixed here. `(\u{1,})+$` compiles only without the `u` flag, where `\u{1,}` means "one or more u", but the scanner skips `{1,}` as the argument of `\u`; `(\p{1,})+$` is the same. `(a{0,1234567})+$` has a repetition count of more than six digits, which `quantifierAt` does not read, so the group is not seen as variable. Both are kept and backtrack exponentially (about 2 s for 26 characters). Agent documents are not affected: `packages/agent/src/pattern-screen.ts` compiles in unicode mode only and refuses a brace it cannot read. The same two changes would close it here.
- The pattern screen's budget (`MAX_PATTERN_WAYS`, 2^20) admits three open-ended repetitions followed by optional or ranged parts, such as `a*a*a*a?a?b`, which takes 50 to 120 ms to fail on 256 characters. Agent documents get a budget of 2^15 in `packages/agent/src/pattern-screen.ts` (two open-ended repetitions that can trade characters, about 7 ms at worst) and are also held to the grid's own count, so every pattern accepted there is kept here.
- A column whose id equals `SELECT_COLUMN_ID` is dropped by `normalizeColumn` without a warning. Agent documents cannot send one (`reserved-id`); a host that assigns columns itself can.
- An invalid `locale`, currency or time zone falls back to the default without a warning. Agent documents are checked with `Intl` first.
- Cell ranges are not part of `grid.view`; they are in `getView({ ranges: true })` only, like the row selection.
