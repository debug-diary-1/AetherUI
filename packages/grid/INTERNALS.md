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

Everything downstream reads rows only through `RowSource`: `rowCount`, `value(sourceIndex, col)`, `rowId(sourceIndex)`, `indexOfId(id)`, `isLoaded(sourceIndex)`, `row(sourceIndex)` and optionally `column(field)` (the stored array of a columnar source). A *source index* is the row's position in the caller's data and is the identity everything else is keyed by (selection bits, active row, index arrays). The caller's data is never copied. It is written through exactly one door, the optional `RowSource.set(sourceIndex, col, value)`, which only the editing layer calls and only for writes the application asked for (see [Cell editing](#cell-editing)).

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
| Host | `GridHost` | Everything a layer may do: read `layout`, `view`, `source`, `metrics`, `scrollOffset`, `active`; `text()`, `value()`, `cellElement()`, `column()`; `setActive()`, `repaint()`, `refreshView()`, `emit()` (optionally cancelable), `setRowPainter()`, `setSort()`, `setFilters()`, `columnState()`, `setColumnState()`; `suspendKeys()`, `setCellReadOnly()`, `cellsChanged()` (added for cell editing); `body` as the parent for overlays; `element` for public properties. |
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

**Cell editing.** Built; see [Cell editing](#cell-editing) below.

**Range selection and clipboard.** A layer that consumes Shift+Arrow in `keydown` and Shift+press and drags in `pointerdown`. Keep the range as view-row and column-index bounds. Draw it as one absolutely positioned element in `host.body`, computed from `host.metrics.top(row) - host.scrollOffset` and the `x` and `width` of `host.layout.cols`, so it does not depend on which cells are rendered; update it in `afterPaint`. Copy reads `host.view.sourceAt(row)` and `host.text(source, col)` (or `host.value`). To expose range membership on cells (`aria-selected`), add an optional `cellState` callback to `RenderState` and have the layer supply it through a new `GridHost` method; that is the one contract addition this slice needs.

**Grouping, aggregation, tree, pivot.** Grouping keys and aggregates are computed next to the sort: add a `groupStage` after `sortStage` in `pipeline-core.ts` and extend `CoreRequest`/`CoreResult` with the group description and the resulting group boundaries and aggregate values, so the heavy part stays in the Worker. The layer implements `transformView(view)`: it wraps the pipeline's view in a `RowView` whose rows are group rows (a new kind constant, `sourceAt()` -1, `payloadAt()` the group) or data rows, according to its expansion state. Expanding or collapsing changes that state and calls `host.refreshView()`; the Worker does not run again. `host.setRowPainter(GROUP_KIND, painter)` draws group rows into their full-width cell; `keydown` handles expand and collapse on the `active` row when `host.view.kindAt(active.row)` is the group kind. Group and aggregate descriptions belong in `AeGridView` as JSON. Selection and the active cell already tolerate rows whose `sourceAt()` is -1 (they are never selected, and the active cell keeps its position when the view changes).

**Export.** No layer needed: a module that walks a `RowView` and a `ColumnLayout` and formats through `CellFormatter`, exposed as a public method on the element. For large exports, chunk the walk.

**Column menus, filter UI, reordering.** A layer. `headerCell(cell, col)` adds a menu button (keep it out of the tab order and open it from `keydown` on the active header cell). The menu changes state only through `host.setSort()`, `host.setFilters()` and `host.setColumnState()`, so events and view state stay consistent (`setColumnState` reports the view-change reason `'column-state'`). Read the current state from `host.columnState()` and `host.element`'s public `sort` and `filters`.

**Server-side and infinite rows.** A `RowSource` whose `isLoaded()` is false for missing blocks. Two contract additions are needed: a public way to assign such a source (a `data` shape or a new property), and a placeholder path in the renderer's row fill when `isLoaded()` is false. Sorting and filtering are then the server's job: the source receives the `PipelineQuery` instead of the local `Pipeline` and reports an identity view over the server's row count. When a block arrives, repaint with changed content.

**Master/detail.** A layer with `transformView` inserting detail rows of its own kind after expanded rows and a `RowPainter` for them, plus a `RowMetrics` implementation with per-row heights (the element currently always creates `FixedRowMetrics`; make that choice replaceable through `GridHost` when this slice starts).

**Custom cell rendering.** Keep it out of the column JSON. If it is added, make it a host-registered function keyed by a name the JSON refers to, off by default.

## Cell editing

`internal/editing.ts` is a layer (`editingLayer`, the first entry of `layerFactories`); `internal/edit-spec.ts` holds everything about editing that is pure data. The element only forwards its public methods (`applyEdits`, `undo`, `redo`, `startEditing`, `stopEditing`) to the layer and stores the two properties (`editMode`, `readOnlyField`) the layer reads through `host.element`.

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

`write(items)` is the single write path (apply-mode commits, `applyEdits`, undo, redo): it skips values equal to the current ones, calls `RowSource.set`, records `{ source, colId, field, before, after }` with `after` read back from the data, and calls `host.cellsChanged(col, sourceIndices)` once per column.

`cellsChanged` → `Pipeline.cellsChanged(col, indices)`:

- one field can have several cached key columns (`text|f`, `number|f`, `date|f`, `boolean|f`, `exact|f`), each possibly on the main thread, in the local core and in the Worker. Every existing copy is patched with keys computed by the same converters `keyColumn` uses (`keyValue`); the Worker gets one `{ t: 'patch', id, i, v }` message, and `pipelineCore.patch` also drops the collation ranks derived from the column. A typed number column is its own key on the main thread, so only the Worker's clone needs the patch. Exact (bigint) rank keys are dropped and rebuilt on demand. More than 20,000 cells of one column drop the keys instead (`drop`), and they are extracted again at the next run.
- it returns whether the last query read the column (`lastNeeded`). The element then sets `_pipelineDirty` and requests an update, so the usual path runs (`_runPipeline` → `_adoptView` → `transformView`), `whenIdle()` waits for it, and a result that was in flight is discarded. **This is the one place that decides whether an edit changes the view**; a stage that reads data differently (grouping keys, aggregates) has to make it return true for its columns.

### History

Undo steps are arrays of changes keyed by source index, kept per `RowSource` object: when `host.source` is a different object (any `data` or `rowId` assignment) the history is dropped. Undo replays a step backwards. Replays dispatch cancelable events with `source: 'undo' | 'redo'`; while one runs, `record()` ignores writes, so the natural request-mode listener (`applyEdits` on every event) neither double-records nor clears the redo stack. Bounds: 100 steps, 200,000 cells, 100,000 edits per `applyEdits` call.

### Read-only state

`host.setCellReadOnly(fn)` gives the renderer a predicate through `RenderState.cellReadOnly`; `fillRow` sets or removes `aria-readonly` per cell and remembers it on the cell record, so pooled cells stay right. The predicate is true for cells that cannot be edited when some visible column is editable (cached per `layout.version`). When that flag flips without a content change (columns hidden through the view), `afterPaint` repaints once. Row and cell flags are read with `source.value()` through a stand-in column for the field, never through `row()`, which allocates for columnar data.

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
- Cell editing: Delete does not clear a cell; an edit cannot be started by IME composition on a cell; validation messages are English only; the date editor works on the UTC calendar day and drops a time of day; a number typed with more than 15–17 significant digits is stored as a double even in a column that otherwise holds bigints; the validation message of the only row of a one-row grid relies on `overflow-clip-margin` (clipped where that is unsupported).
- `applyEdits()` with a `rowId` field builds the id index on first use (one pass over the rows).
