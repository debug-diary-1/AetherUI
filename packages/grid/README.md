# @aetherui-kit/grid

`<ae-grid>` is a data grid built as one framework-agnostic web component on Lit.

- **Windowed in both directions.** Only the visible rows and columns are in the DOM, as plain recycled elements in one shadow root. One million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling.
- **Index-based row model.** Sorting and filtering produce index arrays over your rows and never copy or change them. From 50,000 rows the work runs in a Worker, so the page stays responsive.
- **The whole description is JSON.** Columns, formats, filters, sort and the complete view state are plain data with no callbacks, so a view can be saved, restored, diffed, or written by an AI. Everything assigned is validated; bad input is ignored or clamped with a console warning.
- **ARIA grid keyboard model that survives recycling.** One tab stop, full arrow/Home/End/Page navigation including the header row, and the focused cell stays focused while its row is scrolled out of view, sorted or filtered.
- **Grouping and aggregation as data.** Group rows by one or more columns, with exact sums, averages and other aggregates per group and a grand-total row; one million rows grouped into hundreds of thousands of groups stay usable. See [Grouping and aggregation](#grouping-and-aggregation).
- **Tree data.** Rows that name their parent row are shown as an expandable hierarchy with the same keyboard model. See [Tree data](#tree-data).
- **Column menus and filter UI.** Every header has a menu (sort, filter, pin, group, hide, auto-size); there is a filter panel per column, an optional filter row, column reordering by drag or keyboard, and a column chooser (see [Column menu, filter UI and column chooser](#column-menu-filter-ui-and-column-chooser)).
- **Cell ranges, clipboard and export.** Spreadsheet-style range selection, copy and paste, and CSV and XLSX export that handle a million rows without freezing the page (see [Cell ranges, clipboard and export](#cell-ranges-clipboard-and-export)).
- **Editing as data.** Editors and their validation rules are column JSON; a committed edit is an event you answer, or an in-place write with undo and redo. See [Editing](#editing).

Server-side rows and master/detail are not in it yet (see [Not yet supported](#not-yet-supported)).

## Install and register

```sh
npm install @aetherui-kit/grid
```

```js
// Either: register on import
import '@aetherui-kit/grid/define';

// Or: register explicitly (safe to call repeatedly and from several bundles)
import { defineAeGrid } from '@aetherui-kit/grid';
defineAeGrid();
```

Importing `@aetherui-kit/grid` alone does not register the element. No stylesheet is required. The grid works without a theme and follows `@aetherui-kit/tokens` light and dark themes when they are loaded.

The grid needs a height. Give the host one (`style="height: 480px"`, a flex or grid track, …); without one it is `24rem` tall (`--ae-grid-height`).

## Quick start

```html
<ae-grid id="orders" aria-label="Orders" style="height: 480px"></ae-grid>
<script type="module">
  import '@aetherui-kit/grid/define';

  const grid = document.querySelector('#orders');
  grid.columns = [
    { id: 'id', header: 'Order', type: 'number', width: 90, pin: 'left' },
    { id: 'customer', header: 'Customer', width: 200 },
    { id: 'placed', header: 'Placed', type: 'date', format: { kind: 'date', dateStyle: 'medium' } },
    { id: 'total', header: 'Total', type: 'number', format: { kind: 'currency', currency: 'USD' } },
    { id: 'paid', header: 'Paid', type: 'boolean', format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' } },
  ];
  grid.rowId = 'id';
  grid.data = [
    { id: 1, customer: 'Ada Lovelace', placed: '2024-03-05', total: 120.5, paid: true },
    { id: 2, customer: 'Grace Hopper', placed: '2024-03-07', total: 80, paid: false },
  ];
  grid.view = {
    sort: [{ column: 'total', direction: 'desc' }],
    filters: { paid: { kind: 'set', values: [true] } },
  };
  await grid.whenIdle(); // sorting, filtering and rendering have finished
</script>
```

### One million rows

Row objects work at any size. Columnar data avoids creating one object per row, and number columns given as typed arrays are used as sort and filter keys without copying:

```js
const n = 1_000_000;
const id = new Uint32Array(n);
const price = new Float64Array(n);
const city = new Array(n);
// ...fill the arrays...
grid.columns = [
  { id: 'id', type: 'number', width: 100, pin: 'left' },
  { id: 'price', type: 'number', format: { kind: 'number', maximumFractionDigits: 2 } },
  { id: 'city' },
];
grid.data = { columns: { id, price, city }, rowCount: n };
grid.sort = [{ column: 'price', direction: 'desc' }];
await grid.whenIdle();
```

## Driving the grid from code

| Task | How |
| --- | --- |
| Register | `import '@aetherui-kit/grid/define'` or `defineAeGrid()` |
| Version at runtime | `AeGrid.version`, or `customElements.get('ae-grid').version` |
| Set columns | `grid.columns = [{ id, field, header, type, width, … }]` (see [Columns](#columns)) |
| Set rows | `grid.data = arrayOfObjects` or `grid.data = { columns: { field: array }, rowCount }` |
| Row identity | Optional: `grid.rowId = 'id'`. Without it a row is identified by its index in `data`. |
| Order of assignment | Any. `columns`, `data`, `sort`, `filters`, `view` can be set in any order, before or after the element is connected. |
| Sort | `grid.sort = [{ column: 'total', direction: 'desc' }]`; several keys: add entries; clear: `grid.sort = []` |
| Filter | `grid.filters = { name: { kind: 'text', op: 'contains', value: 'ada' } }`; clear: `grid.filters = {}` |
| Exact 64-bit match | `grid.filters = { id: { kind: 'number', op: 'equals', value: '1234567890123456789' } }` (a decimal string or a `BigInt`; see [Filtering](#filtering)) |
| Quick filter | `grid.quickFilter = 'ada oslo'`; clear: `grid.quickFilter = ''` |
| Rows displayed | `grid.rowCount` (rows on display, including group rows and the total row); `grid.filteredRowCount` (data rows that pass the filters); `grid.totalRowCount` (in `data`) |
| Row at display position | `grid.getRow(index)` → `{ rowId, data }` (a group row: `{ kind: 'group', group }`); `grid.getRowKind(index)`; ids of a range: `grid.getRowIds(start, end)`; position of an id: `grid.indexOfRow(rowId)` |
| Group rows | `grid.group = [{ column: 'country' }, { column: 'city' }]`; clear: `grid.group = []` |
| Aggregates | per column: `{ id: 'total', type: 'number', aggregate: 'sum' }`; grand total: `grid.grandTotal = true` |
| Expand and collapse | `grid.expandAll()`, `grid.collapseAll()`, `grid.setRowExpanded(index, true)`, `grid.setGroupExpanded(['Norway', 'Oslo'], true)` |
| Read a group | `grid.getRow(index).group` → `{ column, key, path, text, level, count, childCount, expanded, aggregates }` |
| Tree data | `grid.tree = { parentField: 'parentId' }` (with `grid.rowId = 'id'`); open a row: `grid.setRowExpanded(index, true)` or `grid.setGroupExpanded([rowId], true)`; read: `grid.getRow(index).tree` → `{ level, childCount, descendantCount, expanded, parentId }` |
| Scroll a row into view | `grid.scrollToRow(index)`; a column: `grid.scrollToColumn(columnId)` |
| Focus a cell | `grid.focusCell(index, columnId)` (`index` -1 is the header row) |
| Wait until settled | `await grid.whenIdle()` — covers Worker sorting and filtering, rendering, and a scroll position you just set. Event form: `ae-grid-render`. |
| The scrolling element | `grid.scrollElement` (the same element as `::part(viewport)`), for both directions |
| Find a rendered cell | `grid.getCellElement(index, columnId)`, or query the open shadow root (see [Rendered DOM](#rendered-dom)) |
| Let users edit | `editable: true` on a column, then listen for `ae-grid-cell-edit`, or set `grid.editMode = 'apply'` (see [Editing](#editing)) |
| Change cells from code | `grid.applyEdits([{ rowId, columnId, value }])`; revert with `grid.undo()`, repeat with `grid.redo()` |
| Open or close the editor | `grid.startEditing(index, columnId)`; `grid.stopEditing()` commits, `grid.stopEditing(true)` discards |
| Save and restore the view | `const saved = JSON.stringify(grid.view)` … `grid.view = JSON.parse(saved)` |
| Select cells | `grid.ranges = [{ startRow: 0, endRow: 9, startColumn: 'id', endColumn: 'total' }]`; read: `grid.ranges`; clear: `grid.ranges = []` |
| Copy the selected cells | `const { text, written } = await grid.copy()` (from a click handler); raw values: `grid.copy({ values: 'raw' })` |
| Paste text | `grid.paste(text)` fires `ae-grid-paste` with the typed changes and returns its detail. With `editMode="apply"` the grid then writes them as one undo step; otherwise you apply them (see [Paste](#paste)) |
| Export | `const blob = await grid.exportCsv()` / `await grid.exportXlsx()`; save as a file: `grid.exportCsv({ downloadFileName: 'orders.csv' })`; with group rows and totals: `grid.exportCsv({ groupRows: true })` |
| Which build is this | `AeGrid.version` is the package version. A build handed over as a tarball is made with `pnpm --filter @aetherui-kit/grid build`, then `pnpm pack` in `packages/grid`; the tarball is named `aetherui-kit-grid-<version>-<short commit>.tgz` after the commit it was built from (`git rev-parse --short HEAD`), and contains `dist/`, `README.md`, `LICENSE` and `package.json`. |

## Properties

| Property | Attribute | Type | Default | Notes |
| --- | --- | --- | --- | --- |
| `columns` | `columns` (JSON) | `AeGridColumn[]` | `[]` | See [Columns](#columns). At most 2,000 columns are used. |
| `data` | – | `object[]` or `{ columns, rowCount? }` | `[]` | Never copied. Written only when you ask for it (see [Who writes the data](#who-writes-the-data)). Assign a new value to show data you changed yourself. |
| `autoColumns` | `auto-columns` | `boolean` | `true` | While `columns` is empty, generate the columns from the data. See [Columns from the data](#columns-from-the-data). In markup, `auto-columns="false"` turns it off. |
| `rowId` | `row-id` | `string` | `''` | Field holding a unique string or number per row. Without it the row's index in `data` is its id. |
| `rowHeight` | `row-height` | `number` | `32` | CSS pixels, clamped to 16–400. This is the density control. |
| `headerHeight` | `header-height` | `number` | `36` | CSS pixels, clamped to 16–400. |
| `locale` | `locale` | `string` | browser locale | BCP 47 tag used for `Intl` formatting and text sorting. |
| `sort` | – | `AeGridSortItem[]` | `[]` | See [Sorting](#sorting). |
| `filters` | – | `Record<columnId, AeGridFilter>` | `{}` | See [Filtering](#filtering). |
| `quickFilter` | `quick-filter` | `string` | `''` | Every whitespace-separated word must occur (case-insensitive) in some filterable column of the row. |
| `view` | – | `AeGridView` | – | The complete view. See [View state](#view-state). |
| `selectionMode` | `selection-mode` | `'none' \| 'single' \| 'multiple'` | `'none'` | See [Selection](#selection). |
| `checkboxSelection` | `checkbox-selection` | `boolean` | `false` | Adds a pinned checkbox column (when `selectionMode` is not `none`). |
| `selectedRowIds` | – | `(string \| number)[]` | `[]` | Reading lists the ids in `data` order; assigning replaces the selection. Ids assigned before `data` are applied when the rows arrive, by the rules of `selectionMode` at that time, unless the selection was cleared in between. |
| `loading` | `loading` | `boolean` | `false` | Shows the loading state and sets `aria-busy="true"`. |
| `filterRow` | `filter-row` | `boolean` | `false` | Shows a compact filter under every column header. See [Filter row](#filter-row). |
| `cellSelection` | `cell-selection` | `'range' \| 'none'` | `'range'` | Whether the keyboard and the pointer select cell ranges. See [Cell ranges](#cell-ranges). |
| `ranges` | – | `AeGridRange[]` | `[]` | The selected cell ranges. Reading gives complete, ordered ranges; assigning replaces them. At most 64. |
| `clipboardOptions` | – | `AeGridCopyOptions` | `{}` | Defaults for Ctrl/⌘+C and `copy()`: `{ values, headers, html, guardFormulas }`. See [Copy](#copy). |
| `group` | – | `AeGridGroupItem[]` | `[]` | Group levels, outermost first. See [Grouping and aggregation](#grouping-and-aggregation). |
| `grandTotal` | `grand-total` | `boolean` | `false` | Adds a last row with the aggregates of all filtered rows. |
| `tree` | – | `{ parentField } \| { pathField, pathDelimiter? } \| null` | `null` | Shows rows as a hierarchy. See [Tree data](#tree-data). |
| `pivot` | – | `AeGridPivot \| null` | `null` | Pivot mode: `{ rows, columns, values, rowTotals, grandTotal, maxColumns }`. See [Pivot](#pivot). |
| `aggregates` | – | `Record<columnId, aggregate \| null>` | `{}` | Aggregates chosen on top of the column definitions. See [Choosing aggregates](#choosing-aggregates). |
| `statusBar` | `status-bar` | `boolean` | `false` | Shows a bar under the rows with row counts and the numbers of the selected cells. See [Status bar](#status-bar). |
| `editMode` | `edit-mode` | `'request' \| 'apply'` | `'request'` | Who writes a committed edit: you (`request`) or the grid (`apply`). See [Who writes the data](#who-writes-the-data). |
| `readOnlyField` | `read-only-field` | `string` | `''` | Field holding a boolean per row; rows where it is `true` cannot be edited. See [Read-only cells](#read-only-cells). |
| `remote` | – | `AeGridRemote \| null` | `null` | Server-side rows: the page provides rows in blocks on request. See [Server-side rows](#server-side-rows). |
| `detail` | – | `AeGridDetail \| null` | `null` | Master/detail: what a row shows under its cells when it is opened. See [Master/detail](#masterdetail). |
| `pinnedRows` | – | `{ top?, bottom? }` | `{ top: [], bottom: [] }` | Rows that stay in view above and below the scrolling rows. See [Pinned rows](#pinned-rows). |
| `columnGroups` | – | `AeGridColumnGroup[]` | `[]` | Spanning header cells above the columns, nested up to 5 levels. See [Column groups](#column-groups). |
| `rowNumbers` | `row-numbers` | `boolean` | `false` | Adds a pinned column with each row's position in the view. See [Row numbers](#row-numbers). |
| `rowDrag` | `row-drag` | `boolean` | `false` | Adds a pinned column of drag handles; moving a row fires `ae-grid-row-move`. See [Moving rows](#moving-rows). |
| `messages` | – | `Record<string, string>` | `{}` | Overrides for the texts the grid shows and announces. See [Localisation](#localisation). |
| `treeIssues` (read-only) | – | `AeGridTreeIssues \| null` | `null` | Tree data: the parent links that were repaired (`{ missingParent, selfParent, cycle }`, each `{ count, rowIds }`), or `null`. See [Tree data](#tree-data). |
| `emptyValues` | `empty-values` | `'blank' \| 'sql'` | `'blank'` | What counts as "no value" in aggregates, group keys and sorting. See [Empty values](#empty-values-blank-or-sql). Not part of `view`. |

Read-only properties: `rowCount` (rows on display), `filteredRowCount` (data rows that pass the filters, displayed or inside collapsed groups), `totalRowCount`, `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the statics `AeGrid.version` and `AeGrid.defaultMessages` (every message key with its default text, see [Localisation](#localisation)).

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. The only animation is the [busy indicator](#busy-indicator); it and any transition you add through parts stop under `prefers-reduced-motion: reduce`.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished and the DOM shows the current state, including a scroll position set just before the call. It does not resolve before the element has been connected to a document for the first time. With `remote` it does not wait for rows the page has not provided yet (see [Server-side rows](#server-side-rows)). |
| `getView(options?)` | `AeGridView` | Same as `view`. `getView({ selection: true })` adds `selection`, the selected row ids; `getView({ ranges: true })` adds `ranges`. |
| `getRow(rowIndex)` | `{ rowId, data } \| null` | Row at a display position. For row-object data, `data` is your original object; for columnar data it is a new object with one key per field. A group row is reported as `{ kind: 'group', rowId: null, data: null, group }` and the grand-total row as `{ kind: 'total', rowId: null, data: null, count, aggregates }` (see [Reading groups](#reading-groups)). |
| `getRowKind(rowIndex)` | `'data' \| 'group' \| 'total' \| 'error' \| null` | What is displayed at a position; `null` outside the view. `'error'`: a row of a server-side block that failed to load. |
| `getRowIds(start?, end?)` | `(string \| number)[]` | Ids of the data rows among display rows `start` (inclusive, default 0) to `end` (exclusive, default `rowCount`). Group rows and the total row have no id and are left out. |
| `expandAll()` / `collapseAll()` | `void` | Open or close every group (with tree data: every row that has children). |
| `setRowExpanded(rowIndex, expanded)` | `boolean` | Open or close the group row at a display position (with tree data: the row there). `false` when there is no group row there, or the tree row has no children. |
| `setGroupExpanded(path, expanded)` | `void` | Open or close the group with this key path, outermost key first (`['Norway', 'Oslo']`). A path that matches no current group is remembered and applied when the group appears. With tree data the path is one row id: `[rowId]`. |
| `indexOfRow(rowId)` | `number` | Position of a row in the current view, or `-1` if it is filtered out or unknown. |
| `scrollToRow(rowIndex)` | `void` | Scrolls the minimum distance that makes the row fully visible. Renders synchronously. |
| `scrollToColumn(columnId)` | `void` | Scrolls the column into view. |
| `focusCell(rowIndex, columnId)` | `void` | Makes the cell active, scrolls it into view and focuses it. `rowIndex` `-1` (or any negative number) is the row of column headers. The header group cells above it (column groups, or the keys of a pivot) are not addressed by the API: they are reached from a column header with ArrowUp. |
| `focus(options?)` | `void` | Scrolls the active cell into view and focuses it. |
| `getCellElement(rowIndex, columnId)` | `HTMLElement \| null` | The rendered cell, or `null` when it is outside the rendered window. |
| `setColumnWidth(columnId, width)` | `void` | Sets a width in CSS pixels, clamped to the column's limits. |
| `moveColumn(columnId, toIndex)` | `void` | Moves a column to the zero-based index `toIndex` of `view.columnOrder` (all columns, hidden ones included; pinned regions are applied on top of that order). The index is clamped. |
| `setColumnVisible(columnId, visible)` | `void` | Shows or hides a column. The last visible column cannot be hidden. |
| `setColumnPin(columnId, pin)` | `void` | `'left'`, `'right'` or `null` (unpin). |
| `autoSizeColumns(columnIds?)` | `void` | Fits widths to the header text and the rows that are rendered right now, within each column's `minWidth`/`maxWidth` and at most 800 px. Without ids: every visible, resizable column. Needs a rendered grid. |
| `sizeColumnsToFit()` | `void` | Fits the visible unpinned columns to the viewport width, in proportion to their widths and within `minWidth`/`maxWidth`, and keeps fitting when the grid is resized. See [Column sizing](#column-sizing). |
| `resetColumns()` | `void` | Returns column order, widths, pins and visibility to the column definitions. |
| `openColumnMenu(columnId)` | `void` | Opens the column's menu at its header and moves focus into it. Needs a rendered grid, like the next three. |
| `openColumnFilter(columnId)` | `void` | Opens the column's filter panel. |
| `openColumnChooser()` | `void` | Opens the column chooser. |
| `closePopups()` | `void` | Closes the open menu, filter panel or chooser. |
| `selectAll()` | `void` | Selects every row of the current view (`selectionMode="multiple"`). |
| `clearSelection()` | `void` | Deselects every row. |
| `copy(options?)` | `Promise<AeGridCopyResult>` | Copies the selected ranges (or the active cell) to the clipboard. Resolves with `{ text, rowCount, columnCount, cellCount, written, truncated }`; `written` is `false` when the browser refused the clipboard, and `text` is complete either way. See [Copy](#copy). |
| `cut(options?)` | `Promise<AeGridCutResult>` | Copies like `copy()`, then empties the editable cells the way Delete does. Resolves with the copy result plus `{ cleared, requested, readOnly, required }`. See [Cut](#cut). |
| `paste(text, options?)` | `AeGridPasteEventDetail \| null` | Parses `text` and fires `ae-grid-paste`, as Ctrl/⌘+V does; returns the event's detail, or `null` when there is nothing to paste or nowhere to paste it. With `editMode="apply"` the changes are then written, and `detail.applied` says how many. See [Paste](#paste). |
| `exportCsv(options?)` | `Promise<Blob>` | The current view or the selected ranges as CSV. See [Export](#export). |
| `exportXlsx(options?)` | `Promise<Blob>` | The current view or the selected ranges as an XLSX workbook. See [Export](#export). |
| `applyEdits(edits)` | `{ applied, rejected }` | Writes `[{ rowId, columnId, value }, …]` into `data` in place, as one undo step. See [Changing cells from code](#changing-cells-from-code). |
| `provideRows(requestId, { rows, rowCount? })` | `boolean` | Server-side rows: answers an `ae-grid-rows-request`. `false` when the request is outdated or unknown. See [Server-side rows](#server-side-rows). |
| `failRows(requestId, message?)` | `boolean` | Server-side rows: the request failed; its rows show `message` (text, at most 300 characters) and a Retry button. |
| `refreshRows()` | `void` | Server-side rows: drops every loaded row and asks again for what is in view. |
| `provideFilterValues(requestId, { values, counts?, truncated? })` | `boolean` | Server-side rows: answers an `ae-grid-filter-values-request`. |
| `setDetailExpanded(rowId, expanded)` | `boolean` | Opens or closes the detail of a row. `false` when nothing changed. See [Master/detail](#masterdetail). |
| `isDetailExpanded(rowId)` | `boolean` | Whether the detail of a row is open. |
| `getDetailElement(rowId)` | `HTMLElement \| null` | The nested `<ae-grid>` (or the list of fields) of an open detail; `null` while the row is outside the rendered window. |
| `getPinnedCellElement(edge, index, columnId)` | `HTMLElement \| null` | The cell of a pinned row: `edge` is `'top'` or `'bottom'`, `index` counts the rows shown in that band. |
| `undo()` / `redo()` | `boolean` | Reverts / repeats the latest write the grid made. `false` when there is nothing to undo or redo. |
| `startEditing(rowIndex, columnId)` | `boolean` | Opens the editor on a cell of the current view, as Enter does. `false` when the cell cannot be edited, or an open editor holds an invalid value. |
| `getPivotColumns()` | `AeGridPivotColumn[]` | The columns generated for the pivot on display: `{ id, kind, keys, column, aggregate, header }`. Empty outside pivot mode. See [Pivot](#pivot). |
| `stopEditing(cancel?)` | `boolean` | Closes the open editor: commits its value, or discards it with `true`. `false` when the value is invalid and the editor stays open. |
| `setColumnGroupCollapsed(groupId, collapsed)` | `boolean` | Collapses a collapsible column group to its `collapsedShows` columns, or expands it. `false` for an unknown or not collapsible group and when nothing changed. |

## Columns

A column is a plain object. Unknown keys are ignored; there are no callbacks.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `id` | `string` | `field` | Stable identifier used by sort, filters and view state. Must be unique. |
| `field` | `string` | `id` | Key of the row object, or of `data.columns`. Dot paths (`"address.city"`) read nested row objects. |
| `header` | `string` | `id` | Header text. |
| `type` | `'text' \| 'number' \| 'date' \| 'boolean'` | `'text'` | Selects sorting, filtering and default formatting. |
| `width` | `number` | `150` | CSS pixels, clamped to `minWidth`–`maxWidth`. |
| `minWidth` | `number` | `48` | Never below 24. |
| `maxWidth` | `number` | `2000` | Never above 4000. |
| `flex` | `number` | – | Share of the viewport width the fixed-width columns leave over (positive, at most 1000). See [Column sizing](#column-sizing). |
| `pin` | `'left' \| 'right'` | – | Freezes the column at the inline-start (`left`) or inline-end (`right`) edge. |
| `align` | `'left' \| 'center' \| 'right' \| 'start' \| 'end'` | `'end'` for numbers, else `'start'` | Text alignment. |
| `sortable` | `boolean` | `true` | `false`: the column is never sorted, by the user or by `sort`/`view`. |
| `filterable` | `boolean` | `true` | `false`: column filters and the quick filter ignore the column. |
| `resizable` | `boolean` | `true` | `false`: no resize handle and no keyboard resizing. |
| `hidden` | `boolean` | `false` | |
| `format` | object | – | See [Formats](#formats). |
| `collation` | `'natural' \| 'locale' \| 'binary'` | `'natural'` | Text ordering, see [Sorting](#sorting). |
| `aggregate` | `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| 'countDistinct' \| 'first' \| 'last'` | – | Value shown for the column on group rows and the grand-total row, see [Aggregates](#aggregates). |
| `editable` | `boolean` | `false` | `true`: users can edit the column's cells. See [Editing](#editing). |
| `editor` | object | an editor for `type` | The control and its validation rules, see [Editors](#editors). |
| `readOnlyField` | `string` | – | Field holding a boolean per row; where it is `true`, this column's cell is read-only. |
| `conditional` | `AeGridConditionalRule[]` | – | Rules that mark cells by their value, see [Conditional formatting](#conditional-formatting). At most 20. |
| `tooltip` | `boolean` | `false` | `true`: a cell whose text is cut off shows all of it in a tooltip, see [Cell tooltips](#cell-tooltips). |

### Column sizing

A column has a fixed `width` (default 150) unless you say otherwise. Two things make columns follow the width of the grid:

**`flex` on a column.** Flex columns divide the width that the other visible columns leave over in the viewport, in proportion to their `flex` values and within their `minWidth` and `maxWidth` (what one column cannot take goes to the others, as in CSS flex layout):

```js
grid.columns = [
  { id: 'id', width: 80 },
  { id: 'title', flex: 3 }, // three quarters of the rest
  { id: 'owner', flex: 1, minWidth: 120 },
];
```

- The widths follow the grid: a `ResizeObserver` on the viewport lays the columns out again when its width changes (also when a vertical scrollbar appears). Only the visible cells are touched, so it costs the same with a million rows.
- When the leftover width is smaller than the minimums, flex columns stay at `minWidth` and the grid scrolls horizontally. Widths are whole pixels and add up to the viewport width exactly.
- Hiding, showing, pinning or resizing another column changes the leftover and so the flexed widths.
- **`flex` and `view.columnWidths`.** A flexing column has no width of its own, so it is left out of `view.columnWidths`: a saved view restores as flexible on a grid of any size. A width set for the column (dragging its edge, `setColumnWidth()`, `autoSizeColumns()`, or a view that has a width for it) replaces `flex` and is saved like any width; applying a view without a width for the column (`grid.view = {}`, `resetColumns()`) lets it flex again.

**`grid.sizeColumnsToFit()`.** Fits the visible unpinned columns to the viewport once, and keeps them fitted: each column keeps its share of their combined width, within its limits; pinned columns keep their widths.

- The fitted widths are ordinary widths: `ae-grid-column-resize` fires for each column that changed (`source: 'api'`) and they are in `view.columnWidths`, so a saved view restores them as they were.
- The room to fit is the viewport without a vertical scrollbar and without the pinned columns, which include the grid's own columns (row drag handle, row number, checkbox, detail toggle). The total row, pinned rows and the status bar take no width.
- While the fit is in force the grid repeats it when that room changes: its size changes, one of its own columns appears, goes or gets wider (the row numbers of more rows), a column is pinned, unpinned, hidden, shown or moved (same proportions, taken from the widths at the time of the call, so repeated resizing does not drift; `ae-grid-view-change` reports the new widths).
- Called before the grid has rendered, has columns or has a width, the fit is done as soon as it has all three. It ends when a width is set some other way: dragging, `setColumnWidth()`, `autoSizeColumns()`, assigning `view` or `columns`. Call it again to fit again. The fit itself is not part of the view.
- It sets a width on every unpinned column, so flex columns among them stop flexing. Use `flex` for a layout that is declared with the columns, and `sizeColumnsToFit()` for a one-off "fit to width" command.

### Columns from the data

When `columns` is unset or an empty array and `data` has rows, the grid makes the columns itself, so a grid that was only given data shows it:

```js
grid.data = await (await fetch('/api/orders')).json(); // no columns assigned
grid.columns; // [{ id: 'id', field: 'id', header: 'id', type: 'number' }, …]
```

- **Fields**: for row objects, the own keys of the first 100 rows, in the order they first appear; for columnar data, the field names of `data.columns`. At most 500 columns are generated; when the data has more fields, the rest are left out and one `console.warn` says so.
- **Type**: from the sampled values (the first 100). Only numbers or `BigInt`s (or a typed array): `number`. Only booleans: `boolean`. Only `Date` objects or ISO 8601 date strings (`2024-03-05`, `2024-03-05T10:30:00Z`): `date`. Anything else, a mix, or no value at all: `text`.
- **Header**: the field name. `id` and `field` are the field name too.
- **Left out**: fields whose sampled values are all objects or arrays (nothing is flattened), names containing a dot (a dotted `field` is a path), the empty name, names longer than 200 characters, and `__proto__`, `constructor` and `prototype`. Rows that are not objects are skipped. Field names are data: they are shown as text, never as markup.
- **Reading**: `grid.columns` returns the generated definitions (plain JSON, available as soon as `data` is assigned), and everything else treats them like assigned columns: sorting, filtering, the column menu, `grid.view`, export. Assign `grid.columns = grid.columns.map(...)` to take them over and adjust them.
- **When they change**: new data with the same field names and types keeps the definitions and the view (widths, order, sort); data with other fields generates new ones; data without rows keeps what is shown.
- **Stopping**: generation stops as soon as a non-empty `columns` is assigned, and data and columns assigned in the same task never generate anything. A view assigned before any columns exist is applied to the generated columns, and again to your columns if they arrive later. `grid.autoColumns = false` (or `auto-columns="false"`) turns generation off; a grid that then has rows but no columns draws nothing and says so once with `console.warn`. Columns are generated from `data` only: with [server-side rows](#server-side-rows) (`remote`) you name the columns, and a pivot works over generated columns like over any others.

Generated columns are a starting point: they have no formats, are not editable and carry no aggregates. Assign `columns` for anything beyond showing the data.

### Value types

- **text**: strings. Numbers and booleans are shown and compared as their text. `null`, `undefined` and `''` are empty.
- **number**: numbers, or numeric strings. Integers beyond 2^53 are displayed, sorted and filtered exactly when given as `BigInt` values, as a `BigInt64Array`/`BigUint64Array` column, or as decimal strings of 16 or more digits. `null`, `undefined`, `''` and `NaN` are empty.
- **date**: `Date` objects, epoch milliseconds, or strings `Date.parse` understands (ISO 8601 recommended). Anything else is shown as its text and sorted as empty.
- **boolean**: `true`/`false` (also `1`/`0` and `"true"`/`"false"` for sorting and filtering). Shown as `true`/`false` unless a boolean format is given.

Cell and header text is always written as text, never as HTML. Arrays are shown as their primitive items joined with `, `; other objects are shown as empty. Text longer than 2,000 characters is cut.

### Formats

`format` is data, rendered through `Intl` with the grid's `locale`:

```js
{ kind: 'number', minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping: true, notation: 'standard' } // notation: 'standard' | 'compact'
{ kind: 'currency', currency: 'USD', currencyDisplay: 'symbol', minimumFractionDigits: 2, maximumFractionDigits: 2 }
{ kind: 'percent', maximumFractionDigits: 1 } // 0.25 → 25%
{ kind: 'date', dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' } // styles: full | long | medium | short
{ kind: 'boolean', trueText: 'Yes', falseText: 'No' }
```

Only `kind` (and `currency` for currency) is required. Fraction digits are integers from 0 to 20. Without a format, numbers are shown as `String(value)` and dates with `dateStyle: 'medium'`. An unknown `kind` or an option `Intl` rejects is ignored with a warning.

## Data

```js
// Row objects
grid.data = [{ id: 1, name: 'Ada' }, { id: 2, name: 'Grace' }];

// Columnar: one array or typed array per field
grid.data = { columns: { id: new Int32Array([1, 2]), name: ['Ada', 'Grace'] }, rowCount: 2 };
```

`rowCount` defaults to the length of the shortest column. The grid reads your data and never copies it. It writes to it only when you ask ([Who writes the data](#who-writes-the-data)). Changes you make to it in place yourself are not noticed: use `applyEdits()`, or assign `data` again (a new array, or the same object re-assigned) to refresh. With `rowId` set, selection and the active cell stay on the same rows across a `data` change; without it they stay on the same indices.

## Sorting

```js
grid.sort = [{ column: 'city', direction: 'asc' }];
grid.sort = [
  { column: 'city', direction: 'asc' },
  { column: 'total', direction: 'desc', nulls: 'first' },
];
grid.sort = []; // clear
```

- Sorting is stable: rows that compare equal keep their `data` order.
- Empty values go last in both directions; `nulls: 'first'` puts them first.
- Numbers, dates and booleans (`false` before `true`) sort by value.
- Text sorts by the column's `collation`:
  - `'natural'` (default): `Intl.Collator(locale, { numeric: true })` — the locale's alphabet, case and accents next to their base letters, digit runs compared as numbers (`item 2` before `item 10`).
  - `'locale'`: `Intl.Collator(locale)` — digits compared as characters.
  - `'binary'`: UTF-16 code unit order (`'B' < 'a'`), the fastest.
- At most 16 sort keys are used, one per column.
- `sort` is one list for the table and for a [pivot](#pivot). An entry names a column of your columns or a generated `pivot:` column, and it orders the rows only while its column is on display: a sort of the table waits, unapplied and without a warning, while a pivot is shown, and a sort of the pivot waits while it is not. `grid.sort`, `view.sort` and the `ae-grid-sort` detail hold the whole list, so a saved view brings back both; switching between the table and the pivot does not fire `ae-grid-sort`. A click on a header replaces the entries of the side on display and leaves the waiting ones; assigning `sort` replaces the list. Only an entry that names a column of neither side is dropped with a warning.

Users sort from the header: click, or Enter/Space on a focused header, cycles ascending → descending → none. Shift (or Ctrl/⌘) adds the column as a further sort key instead of replacing the sort.

## Filtering

`filters` maps a column id to one filter. A row must pass every column filter and the quick filter.

| `kind` | `op` values | Other keys |
| --- | --- | --- |
| `'text'` | `contains`, `notContains`, `equals`, `notEquals`, `startsWith`, `endsWith`, `blank`, `notBlank` | `value: string`; `caseSensitive: boolean` (default `false`: matching ignores case) |
| `'number'` | `equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`, `blank`, `notBlank`, `top`, `bottom` | `value`; `valueTo` for `between` (inclusive). Each is a number, a numeric string (`"12.5"`, `"1e3"`, `"1234567890123456789"`) or a `BigInt`. For `top` and `bottom`, `value` is a count of rows, see [Top N and bottom N](#top-n-and-bottom-n). |
| `'date'` | `equals`, `notEquals`, `before`, `after`, `between`, `blank`, `notBlank` | `value`, `valueTo`: ISO string or epoch milliseconds. A date without time (`YYYY-MM-DD`) means that whole UTC day. `between` is inclusive. |
| `'set'` | – | `values: (string \| number \| boolean \| null)[]`; `null` matches empty cells. At most 10,000 values. |
| `'compound'` | – | `join: 'and' \| 'or'` and `conditions`: two text, number or date filters (the shapes above, both of the same kind) on this one column. See [Two conditions on one column](#two-conditions-on-one-column). |

```js
grid.filters = {
  customer: { kind: 'text', op: 'contains', value: 'ada' },
  total: { kind: 'number', op: 'between', value: 50, valueTo: 200 },
  placed: { kind: 'date', op: 'after', value: '2024-01-31' },
  paid: { kind: 'set', values: [true, null] },
};
grid.filters = {}; // clear
```

Empty cells fail every comparison except `blank`, `notEquals` and `notContains`. A filter kind can be used on any column type: text filters compare the value's text (dates as ISO 8601 UTC), number filters its numeric value. Regular expressions are deliberately not supported.

#### Two conditions on one column

A column can hold two conditions joined by AND or OR. The single-condition shape stays as it is; the compound wraps two of them:

```js
grid.filters = {
  // 50 < total <= 200
  total: {
    kind: 'compound',
    join: 'and',
    conditions: [
      { kind: 'number', op: 'gt', value: 50 },
      { kind: 'number', op: 'lte', value: 200 },
    ],
  },
  // starts with "A" or is blank
  customer: {
    kind: 'compound',
    join: 'or',
    conditions: [
      { kind: 'text', op: 'startsWith', value: 'A' },
      { kind: 'text', op: 'blank' },
    ],
  },
};
```

- `conditions` holds text, number or date filters, both of the same `kind`; a set filter or another compound inside is not a valid filter. **At most two conditions** are used (more are dropped with a warning). A compound of one condition is that condition and is read back in the single shape. Anything else malformed (an unknown `join`, no conditions, mixed kinds, an invalid condition) is `{ kind: 'invalid' }` and matches no rows, like any filter the grid cannot understand.
- It is evaluated where filters are (in the Worker from 50,000 rows), and exactly for integers beyond 2^53 in both conditions.
- It is plain JSON in `grid.filters` and `grid.view`, and round-trips through both.
- In the [filter panel](#filter-panel) it is the second condition row with its And / Or choice; the [filter row](#filter-row) shows it as a summary button ("> 50 and ≤ 200") that opens the panel and is named by the column and that text ("Filter Amount: > 50 and ≤ 200"); the header's description reads the same.

**Integers beyond 2^53.** A number filter compares exactly, as integers and not as rounded doubles, whenever the column (of `type: 'number'`) holds `BigInt` values, a `BigInt64Array`/`BigUint64Array`, or decimal strings of 16 or more digits, or when the operand itself is such an integer. This holds for `equals`, `notEquals`, `lt`, `lte`, `gt`, `gte` and `between`:

```js
grid.filters = { id: { kind: 'number', op: 'equals', value: '1234567890123456789' } };
grid.filters = { id: { kind: 'number', op: 'between', value: 2n ** 60n, valueTo: 2n ** 61n } };
```

The filter model stays plain JSON: reading `grid.filters` or `grid.view` gives a number operand back as a number, and an integer beyond 2^53 as its decimal string (never a `BigInt`), which can be assigned back unchanged.

**A filter the grid cannot understand matches no rows.** If the entry for a filterable column is not a well-formed filter (an unknown `kind` or `op`, a number operand such as `"ten"`, a date that cannot be parsed, a missing `valueTo`, a value that is not an object), the grid shows no rows and its empty state, warns once on the console, and reports the entry as `{ kind: 'invalid' }` in `grid.filters`, `grid.view` and the `ae-grid-filter` event. It never leaves the rows unfiltered, because unfiltered rows would look like the answer. Replace the entry with a valid filter, or remove it (`null`, or leave the key out), to get rows back. Entries for unknown or non-filterable columns are dropped with a warning, since there is nothing they could apply to.

The quick filter compares the same text: `grid.quickFilter = 'ada 2024'` keeps rows where both words occur somewhere in the row. The text of a cell is its raw value, not its formatted one: a number as JavaScript prints it (`1234.5`), a date as ISO 8601 UTC (`2024-03-05T00:00:00.000Z`), a boolean as `true` or `false`.

#### Top N and bottom N

```js
grid.filters = { total: { kind: 'number', op: 'top', value: 10 } }; // the 10 largest totals
grid.filters = { total: { kind: 'number', op: 'bottom', value: 25 } }; // the 25 smallest
```

- `value` is a count of rows: a whole number from 1 to 1,000,000,000 (a numeric string is accepted and read back as a number). Anything else makes the filter `{ kind: 'invalid' }`, which matches no row.
- It is decided **over the rows that pass every other filter and the quick filter**: with a filter on `region`, `top 10` keeps the ten largest totals of that region. Several such filters are each decided over those same rows, and a row has to pass all of them.
- **Ties are kept.** The rows whose value equals the last value that is kept pass too, so more than N rows can pass (three rows share the second largest value: `top 2` keeps four rows when one row is larger). With fewer than N rows that have a value, all of them pass. Rows without a value never pass.
- It is exact: numbers are compared as numbers, integers beyond 2^53 by their exact value. It only applies to `type: 'number'` columns; on another column it matches no row.
- It stands alone: it cannot be one of the two conditions of a compound filter (that filter is invalid), and a [conditional format](#conditional-formatting) cannot use it (the rule is ignored with a warning). The [filter panel](#filter-panel) offers "Top (largest values)" and "Bottom (smallest values)" for the first condition and then shows no second one; the [filter row](#filter-row) shows it in words ("top 10") on its summary button.
- The view follows edits, new data and the other filters: the cut is found again for each result. With [server-side rows](#server-side-rows) the filter travels in the request like every other filter, and the server decides what it means.

## Column menu, filter UI and column chooser

Every column header has a menu button (`::part(header-menu-button)`) and, while the column is filtered, a filter mark (`::part(filter-indicator)`). Everything these do goes through the same state as the properties and methods: the result is in `grid.sort`, `grid.filters`, `grid.group` and `grid.view`, the usual events fire with `source: 'user'`, and nothing is stored anywhere else.

### Column menu

Open it with the button, a right click on the header, or from the keyboard on a header cell: Alt+ArrowDown, Shift+F10 or the ContextMenu key. Code can call `grid.openColumnMenu(columnId)`.

| Item | Effect |
| --- | --- |
| Sort ascending / Sort descending | Sorts by this column alone; if the column is already one of several sort keys, only its direction changes. Choosing the checked direction again clears it. |
| Clear sort | Removes the column from the sort. |
| Filter… | Opens the [filter panel](#filter-panel). |
| Clear filter | Removes the column's filter. |
| Pin left / Pin right / Unpin | Freezes the column at the inline-start or inline-end edge. |
| Group by this column / Ungroup | Adds the column as the innermost group level, or removes it from `grid.group` (see [Grouping and aggregation](#grouping-and-aggregation)). Not offered with [tree data](#tree-data). |
| Aggregate ▸ | A submenu: Sum, Average, Minimum, Maximum, Count, Distinct count, None (Sum and Average only for number and boolean columns). The choice is `grid.aggregates[columnId]`; see [Choosing aggregates](#choosing-aggregates). Offered while the grid is grouped, has a total row or shows tree data; not in pivot mode. |
| Auto-size this column / Auto-size all columns | Like `autoSizeColumns()`. |
| Hide column | Hides it (not offered for the last visible column). |
| Choose columns… | Opens the [column chooser](#column-chooser). |
| Reset columns | Like `resetColumns()`. |

Sort items are missing for columns with `sortable: false`, filter items for `filterable: false`. The menu follows the WAI-ARIA menu pattern: `role="menu"` with `menuitem` and `menuitemcheckbox` children, ArrowUp/ArrowDown (wrapping), Home/End, type-ahead by first letters, Enter or Space to activate, Escape or Tab to close. An item with a submenu has `aria-haspopup="menu"` and `aria-expanded`; ArrowRight (ArrowLeft in right-to-left layouts), Enter or Space opens it and moves to its checked item, the arrows stay inside it, and ArrowLeft or Escape closes it and returns to its item (a second Escape closes the menu). Its items are `menuitemradio`. The focused item is the menu's one tab stop (roving `tabindex`). Closing returns focus to the header cell; after "Hide column" focus goes to the header that took its place. To remove the button but keep the keyboard menu, hide the part: `ae-grid::part(header-menu-button) { display: none; }`.

### Filter panel

"Filter…" in the menu, a click on the filter mark, F2 on a header cell (without the filter row), or `grid.openColumnFilter(columnId)`. The panel edits exactly the [filter JSON](#filtering) of that column, in one of two ways:

- **Condition**, by column type: a text condition (contains, does not contain, equals, does not equal, starts with, ends with, is blank, is not blank, and "Match case"), a number condition (equals, does not equal, less/greater than, …or equal, between, blank), or a date condition (on, not on, before, after, between, blank). A `between` filter is applied once both bounds are filled in. Below it, "Second condition" adds a second condition of the same kind; once one is chosen, And / Or radios between the two say how they combine, and the filter becomes `{ kind: 'compound', join, conditions }`. Choosing "No second condition" returns to the single shape. A second condition that is still incomplete changes nothing.
- **Values**: a searchable list of the column's distinct values with their row counts, producing `{ kind: 'set', values }`. Values and counts are those of the rows that pass the other columns' filters and the quick filter, as in a spreadsheet; the column's own filter does not narrow its own list. Boolean columns only have this mode.

Changes apply as you make them (text fields after a 250 ms pause, or at once on Enter). "Clear" removes the filter.

The values list is counted where sorting and filtering run, so from 50,000 rows on it is counted in the Worker and the page stays responsive. It shows at most the 1,000 most frequent values (ties in ascending value order) and renders only the options in view.

- When all values are listed, every value starts checked, unchecking excludes a value, and checking everything again removes the filter. Unchecking everything keeps no rows.
- When the column has more than 1,000 distinct values, the list says so ("Too many values: the 1,000 most frequent of 250,000 are listed. Only checked values are kept."). Because a set filter can only list what to keep, the list then starts unchecked and the filter keeps exactly the checked values; unchecking everything removes the filter.
- **Searching a cut list searches all values**, not only the listed ones. After a 200 ms pause in typing, the matches are looked up among every distinct value where the list was counted (the Worker for large data) and at most the 1,000 most frequent matches are shown; when more match, a note says how many ("1,000 of 6,000 matching values are listed; 5,000 more match. Type more to narrow the search."). Text is matched without regard to case; a number is matched by its digits as written without formatting (`1234.5`), a date by its ISO 8601 text (`2024-03-05`). Checking a search result adds it to the filter, "Select all search results" checks the listed matches, and a value chosen this way stays in the list when the search is cleared. (A list that is not cut is searched in place, by the text it shows.)
- **Selected values are always listed.** The values of the column's filter are in the list whatever their rank among the most frequent, and also when no row passing the other filters holds them (count 0), as long as the column holds them at all. Values of the filter that the column does not hold are not listed; a cut list keeps them in the filter, a complete list drops them when the filter is next changed.

Empty cells are listed as "(Blanks)" (`null` in the filter). Dates are listed as formatted text and filtered by their exact instant (epoch milliseconds in the filter).

A filtered column's header has the filter mark, the attribute `data-filtered`, and an accessible description such as "Filtered: contains "ada"".

### Filter row

`grid.filterRow = true` (attribute `filter-row`) adds one compact control under every header label. The controls are inside the column header cells, so the header is still one ARIA row; the header grows by the header height (at least 28, at most 40 px).

| Column type | Control | Filter it writes |
| --- | --- | --- |
| text | text field | `{ kind: 'text', op: 'contains', value }` |
| number | text field with a small syntax: `5`, `= 5`, `!= 5`, `< 5`, `<= 5`, `> 5`, `>= 5`, `1..5` | the matching number filter (`1..5` is `between`); other text is marked `aria-invalid` and changes nothing |
| date | date field | `{ kind: 'date', op: 'equals', value: 'YYYY-MM-DD' }` |
| boolean | All / true / false / (Blanks) | `{ kind: 'set', values: [true] }`, `[false]` or `[null]` |

An empty control means no filter. A control always shows the column's current filter, and keeps its operator when you edit the value (a `startsWith` filter stays `startsWith`). That holds while the caret is in it too: when the column's filter is changed from outside the control (code assigning `filters` or `view`, the filter panel, the column menu), the control shows the new filter at once and text that was typed but not yet applied is dropped with its pending apply; the focus stays in the control. Its own typing never resets it: a filter the control applied itself, and changes to other columns' filters, leave the text alone. A filter the control cannot express (a set of values on a text column, a blank check, …) is shown as a summary button that opens the filter panel.

The controls are not tab stops (the grid stays one tab stop). F2 on a header cell moves into its control; Enter applies at once; Escape discards unapplied typing and returns to the header cell; Alt+ArrowDown opens the filter panel. A press on a control makes its header the active cell.

### Reordering columns

Drag a header to move its column; a line shows where it will be placed and the unpinned columns scroll when the pointer nears their edge. From the keyboard, Ctrl+Shift+ArrowLeft/ArrowRight (⌘ on macOS) on a header cell moves the column one place and announces the new position. Both move a column only among the columns of its own region (left-pinned, unpinned or right-pinned); use the menu to change the region. `grid.moveColumn(columnId, toIndex)` moves to any position of `view.columnOrder`. Escape cancels a drag. With a finger, a drag starts after a long press on the header (see [Touch](#touch)).

### Column chooser

`grid.openColumnChooser()`, or "Choose columns…" in a column menu, opens a searchable list of all columns with a checkbox each. It is a `role="listbox"` with one tab stop: ArrowUp/ArrowDown, Home/End, PageUp/PageDown move, Space or Enter toggles, Ctrl+A toggles all; "Show all" applies to the search results. Only the options in view are rendered, so it stays usable with thousands of columns. The last visible column cannot be hidden.

## Column groups

`grid.columnGroups` puts spanning header cells above the columns. It is plain JSON, like the columns:

```js
grid.columnGroups = [
  { id: 'person', header: 'Person', children: ['id', 'name'] },
  {
    id: 'facts',
    header: 'Facts',
    collapsible: true,
    collapsedShows: ['joined'], // what stays while the group is collapsed
    children: ['amount', { id: 'status', header: 'Status', children: ['joined', 'active'] }],
  },
];
```

| Key | Type | Notes |
| --- | --- | --- |
| `id` | `string` | Required, unique among the groups (at most 200 characters). |
| `header` | `string` | Text of the header cell. Defaults to `id`. |
| `children` | `(string \| AeGridColumnGroup)[]` | Column ids and nested groups, in any mix. |
| `collapsible` | `boolean` | Default `false`. The user can collapse the group. |
| `collapsedShows` | `string[]` | Columns of the group that stay while it is collapsed. Default: its first shown column. |

What it renders: one header row per group level above the column header row. Each group cell is a `role="columnheader"` with `aria-colindex` and `aria-colspan` over its columns, in a `role="row"` of the header row group, so a screen reader in a body cell reads the group and the column. A group with nothing deeper below it spans the remaining group rows (`aria-rowspan`). The header grows by `headerHeight` per group level; `aria-rowindex` of the column header row and of every body row, and `aria-rowcount`, count the group rows (a body row's view index is `aria-rowindex − 2 − number of group rows`).

Rules:

- **A group follows its columns, not the other way round.** The order of the columns is `view.columnOrder`, as without groups; `children` only says which columns belong to a group. A group gets one header cell per run of adjacent columns of the group inside one region. So a group whose columns are pinned to different edges, or between whose columns the user dragged another column, shows as two cells with the same text. Dragging, the keyboard move and `moveColumn()` are not restricted by groups.
- **A column is in one group**: the first that names it. Columns in no group have no group cell above them. Ids that match no column are kept and take effect when such a column appears.
- **Collapsing is not hiding.** A collapsed group leaves its other columns out of the layout; `view.hidden` and the column chooser are untouched, and expanding brings back exactly what was there. A collapsed group always keeps one column (when all of `collapsedShows` are hidden, its first shown column), so there is always a cell to expand it from.
- **Limits**: 5 levels, 500 groups; deeper or further groups are ignored with one console warning. Wrong types, repeated ids, cyclic or enormous input are ignored the same way; nothing in the JSON is executed and header text is set as text.

Keyboard: ArrowUp on a column header moves to the group cell above it, ArrowUp again to that group's parent; ArrowDown returns the same way to the same column. On a group cell, ArrowLeft/ArrowRight (mirrored right-to-left) move to the header cell covering the neighbouring column at that level (the column's own header when it has no group there), Home/End to the first/last column's, and Enter or Space collapses or expands a collapsible group, which is announced. The grid stays one tab stop: while a group cell has focus it is the tab stop. A click on the chevron of a collapsible group toggles it; a click on a group cell does not sort.

The collapsed groups are view state: `view.collapsedColumnGroups` lists their ids (the key is absent when none is collapsed), `setColumnGroupCollapsed(groupId, collapsed)` changes one, and every change fires `ae-grid-column-group-toggle` and `ae-grid-view-change` with reason `'column-groups'`. `columnGroups` itself is a definition, like `columns`, and not part of the view.

The column chooser lists groups as indented headings above their columns; checking a heading shows or hides all its columns. `exportCsv`, `exportXlsx` and `copy` take `groupHeaders: true` to write one line per group level above the column headers, with a group's text in the first column of each run of its columns (XLSX freezes these rows with the header row; cells are not merged). The filter row and the column menus work as without groups: they belong to the column header cells.

## Row numbers

`grid.rowNumbers = true` (or the `row-numbers` attribute) adds a column pinned at the inline start that shows each row's position in the view: the first row on display is 1, whatever the sort and filters. Every row of the view has a number and shows it: data rows, group rows and the total row (a group row and the total row are one cell across the columns; the number stands in the place of the column and the label starts after it, and assistive technology reads it as it reads the cell of a data row: "Row number", then the number). The numbers are in step with `aria-rowindex`, which also counts the header rows and the rows pinned at the top. [Pinned rows](#pinned-rows) are not rows of the view and show no number, and a [pivot](#pivot) has no row number column. The column is as wide as the largest number needs, has no menu, cannot be sorted, moved or resized, and is not part of `columns`, `view`, cell ranges, copies or exports. `exportCsv({ rowNumbers: true })` and `exportXlsx({ rowNumbers: true })` write the numbers as a first column, counted over the rows written, whether or not the column is shown.

Column ids that start with `ae-grid:` are the grid's own; a column of yours with such an id is ignored with a warning.

## Moving rows

`grid.rowDrag = true` (or the `row-drag` attribute) adds a column of drag handles, pinned at the inline start. A row moves in two ways:

- **Pointer:** drag the handle. A line (`part="row-drop-indicator"`) shows where the row will go, the grid scrolls when the pointer nears the top or bottom edge, and Escape cancels.
- **Keyboard:** Alt+ArrowUp and Alt+ArrowDown on any cell of a data row move it by one row. The result is announced ("Row moved to position 4 of 10").

Both fire a cancelable `ae-grid-row-move` with `{ rowId, fromIndex, toIndex, beforeRowId, source }`: the row, its position in the view before and after, and the id of the row it lands in front of (`null` at the end). What happens next follows `editMode`, like for an edit (see [Who writes the data](#who-writes-the-data)):

- **`editMode="request"` (default): the grid never changes your data.** Move the row in your own store and assign `data` again.
- **`editMode="apply"`:** unless a listener called `preventDefault()`, the grid moves the row inside `data` (the array of row objects, or every column of a columnar source, in place), keeps the selection and the active cell with their rows, and repaints. Like any change of `data`, this empties the undo history. Frozen arrays cannot be reordered; the event still fires.

```js
grid.addEventListener('ae-grid-row-move', (event) => {
  const { fromIndex, toIndex } = event.detail;
  rows.splice(toIndex, 0, ...rows.splice(fromIndex, 1));
  grid.data = rows;
});
```

A row has a position of its own only in the order of `data`. While the grid is sorted, filtered (column filters or the quick filter), grouped or showing a tree, rows cannot be moved: the handles are `aria-disabled`, and a drag or Alt+Arrow announces "Rows cannot be moved while the grid is sorted, filtered or grouped". The rows of a pivot and [server-side rows](#server-side-rows) have no position of their own either; there the grid says "The rows of a pivot cannot be moved" or "Rows cannot be moved while the server decides their order". Without `rowId`, a row's id is its index in `data`, so the ids in the event are the positions before the move.

## Conditional formatting

`column.conditional` marks cells by their value, as data:

```js
{ id: 'change', type: 'number', conditional: [
  { when: { op: 'blank' }, tone: 'muted' },
  { when: { op: 'gte', value: 100 }, tone: 'positive', bold: true },
  { when: { op: 'lt', value: 0 }, tone: 'negative' },
] }
```

`when` is a [column filter](#filtering) (`kind` defaults to the column's type; conditions, `{ kind: 'set', values }` and two conditions joined with `{ kind: 'compound', join, conditions }` all work) and is evaluated with the same rules as filtering: text is compared without case, a date-only bound covers its whole day, blank cells match only `blank`. The first rule a value satisfies applies; a rule has a `tone` (`'positive'`, `'negative'`, `'warning'`, `'info'`, `'muted'`), `bold: true`, or both. At most 20 rules per column are used; rules that are not understood are ignored with a warning. Boolean columns compare `true` and `false` with `equals`.

**Comparing with another column.** A rule reads its own column, unless it has `of`: the id of another column of the same row (shown or hidden). The numbers of `when` then count in units of that column's value:

```js
{ id: 'tip', type: 'number', conditional: [
  // the tip is at least a fifth of the fare
  { when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' },
  // the tip is more than the fare
  { when: { op: 'gt', value: 1 }, of: 'fare', tone: 'warning' },
] }
```

The cell matches when `value op (number × other)`, computed as a product, so a fare of 0 divides nothing. With `of`, `when` is one number condition (`equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`, `notBetween`); a rule with anything else, or with an `of` that is not a string of at most 200 characters, is ignored with a warning. A row where either value is not a number (blank, not loaded) matches nothing, and so does a rule whose `of` names no column (one warning). Editing the other column repaints the tone.

A toned cell gets `data-tone`, `part="cell tone-<tone>"` and, with `bold`, `data-bold`. **Tone is never color alone:** a mark stands in front of the value (▲ positive, ▼ negative, `!` warning, `i` info; muted text is italic), and the cell is described to assistive technology by the tone's name (`aria-describedby`; the names are the messages `tonePositive` … `toneMuted`). The text keeps the grid's own color, so its contrast stays the grid's: the tone is a 14% tint of `--ae-grid-tone-<tone>-color` over the row background (4.5:1 or better with the default tokens in light and dark). Raise `--ae-grid-tone-strength` only as far as your colors keep that contrast. Formatting is display only: it is not exported or copied.

## Cell tooltips

With `tooltip: true` on a column, a cell whose text does not fit shows the whole text in a tooltip (`role="tooltip"`, `part="tooltip"`) half a second after the pointer rests on it **or the cell gets keyboard focus**; the cell refers to it with `aria-describedby`. With the focus on a cell, Escape closes the tooltip and nothing else (a range stays until the next Escape). Escape closes it from anywhere else too, so a tooltip that came with the pointer can be dismissed without moving the pointer: the key is not taken from the page, and in an open editor, popup or filter input it also does what it does there. Moving on, scrolling, a press or leaving the grid close it as well. The pointer can move onto the tooltip without closing it; a press on the tooltip closes it and does nothing else (it does not sort the column or move the active cell). Cells whose text fits have no tooltip, and touch has none (a long press selects, see [Touch](#touch)). The text is at most 1,000 characters and is set as text.

**Headers.** A column header or the header of a [column group](#column-groups) (or of a pivot key) whose text is cut off shows it whole in the same tooltip, on hover and on keyboard focus, without any setting. The header is named by its whole text for assistive technology already (`aria-label`), so the tooltip is not referred to with `aria-describedby`.

## Grouping and aggregation

```js
grid.columns = [
  { id: 'country' },
  { id: 'city' },
  { id: 'customer' },
  { id: 'total', type: 'number', aggregate: 'sum', format: { kind: 'currency', currency: 'USD' } },
  { id: 'placed', type: 'date', aggregate: 'max' },
];
grid.group = [{ column: 'country' }, { column: 'city' }]; // outermost level first
grid.grandTotal = true;
await grid.whenIdle();
grid.setGroupExpanded(['Norway'], true);
```

Rows are shown under group rows, one level per entry of `group`. A group row shows the column header and the group's key, the number of data rows in the group, and each aggregated column's value under that column. Groups start collapsed. Up to 8 levels are used; a column appears at most once. The grouped column does not have to be visible.

- **Filters apply first.** Groups, counts and aggregates are computed from the rows that pass the column filters and the quick filter. A group without passing rows does not exist.
- **Rows keep the grid's sort inside their group.** `grid.sort` orders the rows of each innermost group (stable, as without grouping).
- **Empty values form one group.** Rows whose group column is empty (`null`, `undefined`, `''`, `NaN`) are grouped under the key `null`, shown as `(empty)` and placed last.
- **Keys are exact values.** Two rows are in the same group when their values are equal as the column's type reads them: text by exact string (`"01234"` and `"1234"` are different groups even though a numeric collation sorts them as equal), numbers by numeric value (`1`, `"1"` and `1.0` are one group), dates by instant, booleans by value.

### Group order

Each level orders its groups by `orderBy`:

```js
grid.group = [{ column: 'city' }];                                            // by key, ascending
grid.group = [{ column: 'city', direction: 'desc' }];                         // by key, descending
grid.group = [{ column: 'city', orderBy: 'count', direction: 'desc' }];       // largest group first
grid.group = [{ column: 'city', orderBy: 'aggregate', orderColumn: 'total', direction: 'desc' }]; // by the city's summed total
```

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `column` | `string` | required | Id of the column whose values form the groups. |
| `orderBy` | `'key' \| 'count' \| 'aggregate'` | `'key'` | Order groups by their key (the column's sort order and `collation`), by their number of rows, or by an aggregate. |
| `orderColumn` | `string` | – | With `orderBy: 'aggregate'`: id of a column that has `aggregate`. Its value per group orders the groups. |
| `direction` | `'asc' \| 'desc'` | from `sort`, else `'asc'` | When left out and the grouped column is in `grid.sort`, that entry's direction (and `nulls`) is used, so sorting a grouped column from its header orders the groups. |

Ties in count or aggregate keep key order. Groups whose aggregate has no value go last in both directions. Sorting an aggregated column with `grid.sort` orders rows inside groups, not the groups; use `orderBy: 'aggregate'` for that.

### Aggregates

Set `aggregate` on a column to show one value per group for it:

| `aggregate` | Result | Column types |
| --- | --- | --- |
| `sum` | Sum of the values. `0` when there are none. | number, boolean (`true` counts as 1) |
| `avg` | Sum divided by the number of non-empty values. `null` when there are none. | number, boolean |
| `min` / `max` | Smallest / largest value in the column's sort order (text by its `collation`). `null` when there are none. | all |
| `count` | Number of non-empty values. | all |
| `countDistinct` | Number of different non-empty values. | all |
| `first` / `last` | First / last non-empty value in display order (the grid's sort). `null` when there are none. | all |

- **Empty cells are skipped by every function**: `null`, `undefined`, `''`, `NaN`, and in a number column anything that is not a number. They never count, never become 0 in an average, and never win `min`, `first` or `last`.
- With [`emptyValues: 'sql'`](#empty-values-blank-or-sql) an empty string in a text column is a value, and `sum` of no values is `null`.
- **Sums are exact.** `sum` is the mathematically exact sum of the stored doubles, rounded once (the method of Python's `math.fsum`), so it does not depend on row order or on the sort, and it is the same for a group, its parent and the grand total computed over the same rows: `0.1` ten times sums to `1`, and `1e16 + 1 − 1e16` to `1`. Plain left-to-right addition differs from this in the last digits when values are not exactly representable. `avg` is that sum divided by the count. A sum containing `Infinity` is `Infinity` (`null` when both infinities occur).
- **Integers beyond 2^53.** In a number column that holds big integers (BigInt values, a `BigInt64Array`/`BigUint64Array`, or strings of 16 or more digits), `sum` is computed with BigInt and reported as a `bigint` while every value is an integer, and `min`, `max` and `countDistinct` compare exactly. `avg` of such a column is the exact sum converted to a double, divided by the count.
- `min`, `max`, `first` and `last` report the cell's original value (for example your `Date` object or ISO string), and show it formatted like a cell.
- `sum` and `avg` on a text or date column, and unknown function names, are ignored with a warning.

Aggregates are shown through the column's `format`; `count` and `countDistinct` are shown as plain integers. On a group row and the total row each aggregate sits under its column and follows it when the column is moved, resized or hidden; aggregates of pinned columns stay pinned while the row scrolls sideways. The group's label takes the space before the first aggregate (at least 160 px). When the first aggregate's column starts inside that space (it is the first column, or close to it), label and value share the column: the value keeps the end of it (up to 120 px, at most 60 % of the column) and the label is cut short with an ellipsis in front of it, so the label never covers a value.

### Choosing aggregates

A column's `aggregate` can be changed without touching `columns`:

```js
grid.aggregates = { total: 'avg', customer: 'countDistinct', paid: null }; // null: no aggregate
grid.aggregates; // only the columns that differ from their definition
```

- The same choice is made in the column menu's **Aggregate** submenu, and it is the `aggregates` key of [`view`](#view-state), so it is saved and restored with the view. A view without the key returns every column to its definition. Each change fires `ae-grid-view-change` with `reason: 'aggregate'`.
- Values are validated like `aggregate` in a column: unknown column ids and function names, and `sum`/`avg` on a column that is not a number or boolean, are ignored with one console warning; `'none'` is read as `null`; at most 2,000 entries are read.
- It applies to group rows, the total row and [tree roll-ups](#tree-data). In [pivot mode](#pivot) the values come from `pivot.values`.

### Empty values: blank or SQL

By default (`emptyValues: 'blank'`) an empty string is "no value", like `null`. A SQL database sees it differently: `''` is a value and only `NULL` is skipped, so `COUNT(name)`, `COUNT(DISTINCT name)` and `MIN(name)` over a column with some empty strings give other results than the grid's default, and `SUM` over no values is `NULL`, not 0. Set `grid.emptyValues = 'sql'` (attribute `empty-values="sql"`) when the grid has to agree with such a source:

| | `'blank'` (default) | `'sql'` |
| --- | --- | --- |
| Empty in a text column | `null`, `undefined`, `''` | `null`, `undefined` |
| `count`, `countDistinct` | skip `''` | count `''` (as one distinct value) |
| `min`, `max`, `first`, `last` | never `''` | `''` can be the result (`''` is the smallest text) |
| `sum` of no values | `0` | `null` (the cell is empty) |
| Grouping by the column | `''` and `null` share the group `(empty)`, key `null` | `''` has its own group, key `''`, shown as `(empty text)`; `null` stays `(empty)` |
| Sorting | `''` is placed with the empty values (`nulls`) | `''` sorts as the smallest text |

The same in both modes: number, date and boolean columns (where `''`, like anything that is not a value of the type, is empty; `NaN` is empty in number columns), `avg` of no values (`null`), `count` of no values (`0`), filters (`blank` / `notBlank`, the set filter's blank entry and the quick filter treat `''` as blank) and what Delete writes. The option describes the data, not how it is looked at, so it is a property of the grid and not a key of `view`; changing it recomputes the view. Any other value is ignored with a warning and means `'blank'`.

### Grand total

`grid.grandTotal = true` adds one row after all others (`getRowKind(grid.rowCount - 1) === 'total'`) with the number of filtered rows and every column's aggregate over them. It works with and without `group`. It is the last row of the view (Ctrl+End reaches it; `aria-rowindex` is its place in the row order) and it **stays visible at the bottom edge of the viewport** while the other rows scroll above it; when the rows do not fill the viewport it sits directly under the last row. With [pinned rows](#pinned-rows) at the bottom, the total row is the last thing in the grid: the pinned bottom rows sit between the scrolling rows and it, are numbered before it (`aria-rowindex`), and ArrowDown walks last row → pinned bottom rows → total row. A cell range that includes it is drawn over it where it is shown. Like group rows it is written to a copy or an export only with `groupRows: true`.

### Expanding and collapsing

- Methods: `expandAll()`, `collapseAll()`, `setRowExpanded(rowIndex, expanded)`, `setGroupExpanded(path, expanded)`.
- Keyboard and pointer: see [Keyboard](#keyboard). The chevron toggles on press; a double click anywhere on a group row toggles it.
- Expanding or collapsing never recomputes the groups; it only changes which rows are displayed, also at one million rows.
- The state is part of the view as a default plus the groups that differ from it:

```js
grid.view.expansion; // { default: 'collapsed', toggled: [['Norway'], ['Norway', 'Oslo']] }
```

A group is identified by its **key path**: the keys from the outermost level down. A key is JSON: the text of a text column, the number of a number column (an integer beyond 2^53 as a string of digits), epoch milliseconds for a date column, `true`/`false` for a boolean column, and `null` for the group of empty values. The state follows the groups through sorting, filtering and new `data`. At most 2,000 toggled groups are remembered (the oldest are dropped first, with one warning); `expandAll()` and `collapseAll()` reset the list. Changing which columns are grouped clears it.

### Reading groups

```js
grid.rowCount;         // rows on display: group rows + rows of open groups (+ 1 with grandTotal)
grid.filteredRowCount; // data rows that pass the filters, in open and closed groups
grid.getRowKind(0);    // 'group' | 'data' | 'total' | null
grid.getRow(0);
// {
//   kind: 'group', rowId: null, data: null,
//   group: {
//     column: 'country',        // column id of this level
//     key: 'Norway',            // JSON key (null for the group of empty values)
//     path: ['Norway'],         // keys from the outermost level
//     text: 'Norway',           // the key as displayed ('(empty)' for null)
//     level: 0,                 // zero-based depth
//     count: 1250,              // data rows in the group, nested groups included
//     childCount: 12,           // direct children: subgroups, or rows on the innermost level
//     expanded: false,
//     aggregates: { total: 56184.94, placed: '2024-12-28' }, // by column id; null when there is no value
//   },
// }
grid.getRow(grid.rowCount - 1); // with grandTotal: { kind: 'total', rowId: null, data: null, count, aggregates }
```

Data rows are reported as before (`{ rowId, data }`, no `kind`). `aggregates` has one entry per column with `aggregate`, visible or hidden.

### Grouping and selection

Group rows and the total row are not selectable. "Select all" (`selectAll()`, Ctrl/⌘+A, the header checkbox) selects every filtered row, including rows inside collapsed groups; Shift+click and Shift+Space select the displayed rows of the range.

Cell ranges, copy, paste and export treat group rows and the total row as described under [Group rows in ranges, copies and exports](#group-rows-in-ranges-copies-and-exports). Editing a cell of a grouped or aggregated column updates the groups at once (see [After an edit](#after-an-edit-sorting-filtering-and-grouping)).

## Tree data

Rows can form a hierarchy: each row names its parent row in one field.

```js
grid.rowId = 'id';
grid.tree = { parentField: 'parentId' };
grid.data = [
  { id: 'eu', parentId: null, name: 'Europe' },
  { id: 'no', parentId: 'eu', name: 'Norway' },
  { id: 'osl', parentId: 'no', name: 'Oslo' },
];
```

- `parentField` holds the **row id** of the parent: the value of the `rowId` field, or without `rowId` the row's index in `data`. Ids are compared as text unless both fields are typed arrays of numbers, so `7` and `'7'` name the same row. Rows can be in any order.
- A row whose parent value is empty, names no row, or names the row itself is a root. If the links form a cycle, the cycle is cut at one link and its rows stay visible; nothing is hidden and nothing loops. With duplicate ids the first row with an id is the parent.
- **Repairs are reported.** A parent value that names no row, a row that names itself, and a loop are data problems, so the grid says what it repaired. `grid.treeIssues` is `null` while there is nothing to report and otherwise plain data:

  ```js
  grid.treeIssues;
  // { missingParent: { count: 2, rowIds: ['orphan', 'orphan2'] },   rows whose parent id names no row
  //   selfParent:    { count: 1, rowIds: ['narcissus'] },            rows that name themselves
  //   cycle:         { count: 1, rowIds: ['c'] } }                   one row per loop: the one whose link was cut
  ```

  `count` is complete; `rowIds` holds the first rows in data order, at most 100 per kind. An empty parent value is a root and not an issue. `ae-grid-tree-issues` fires with the same object once per data and tree setting when something was repaired, again when an edit changes what is repaired, and with zero counts when the issues are gone; sorting, filtering and expanding do not repeat it. One `console.warn` gives the counts ("tree: 2 rows name a parent that was not found, 1 row names itself, 1 loop was cut. …"); each grid logs it once per distinct set of repairs, so refreshing the same data does not repeat it.
- Every row is an ordinary data row with all its cells, selectable and reported by `getRow()` as before, plus `tree`:

```js
grid.getRow(1);
// { rowId: 'no', data: { … }, tree: { level: 1, childCount: 1, descendantCount: 1, expanded: false, parentId: 'eu' } }
```

- The first visible data column shows the hierarchy: its cells are indented by `--ae-grid-group-indent` per level and carry the toggle.
- **Sorting** orders siblings; children stay under their parent. **Filters** keep every row that passes and all its ancestors, so a match is always shown in its place in the tree. `filteredRowCount` counts those rows.
- **Expanding and collapsing** work like groups: rows start collapsed (roots only), `expandAll()`, `collapseAll()`, `setRowExpanded(rowIndex, expanded)` and `setGroupExpanded([rowId], expanded)`, the keys in [Keyboard](#keyboard), and a press on the toggle. `ae-grid-expand` reports `path: [rowId]`. The state is `view.expansion` with row ids as one-element paths (`{ default: 'collapsed', toggled: [['eu'], ['no']] }`), bounded like group expansion. Opening and closing never recomputes the tree.
- The tree is built where sorting runs (the Worker from 50,000 rows): one million rows work, and the DOM stays at the visible rows.
- `tree` is a property like `rowId` (it says what the data means) and is not part of `view`. While `tree` is set, `group` and `grandTotal` are not applied. Setting or clearing `tree` clears the remembered expansion.
- Not included: loading children on demand.

**Path field.** Instead of naming its parent, a row can give its own path from the top of the tree:

```js
grid.tree = { pathField: 'path' }; // or { pathField: 'path', pathDelimiter: '::' }
grid.data = [
  { path: 'docs', name: 'docs' },
  { path: 'docs/api', name: 'api' },
  { path: ['docs', 'api', 'grid.md'], name: 'grid.md', size: 12 },
];
```

- A path is an **array of segments** (strings or numbers) or **one string with `pathDelimiter` between the segments**. The delimiter is `"/"` by default and can be any string of 1 to 8 characters; a segment of an array may contain it. Empty segments are dropped (`'/docs//api/'` is `docs`, `api`), at most 64 segments of at most 500 characters are read, and a value that is not a path (empty, a number, an object) makes the row a top-level row.
- A row is the child of the row whose path is the **longest proper prefix** of its own. Rows are not invented for prefixes that no row has: `src/deep/file.ts` without rows for `src` and `src/deep` is a top-level row. With duplicate paths the first row owns the path. `rowId` is not needed.
- `parentField` wins when both are given.

**Roll-up aggregates.** With tree data, a column's `aggregate` (or `grid.aggregates`) is computed for every row that has children over **the row itself and every row below it** that is on display after filtering (matches and the ancestors kept for them). Empty cells are skipped as always; a sum over no values is blank. The row's cell in that column shows the roll-up instead of its own value (marked `data-rollup`, bold by default); rows without children show their own values, and so does the column that shows the hierarchy (its text names the row). `getRow(i).tree.aggregates` holds the values by column id; `getRow(i).data` and a copy or an export still give the row's own values. Roll-ups are computed in the pipeline from each subtree's own rows by the exact kernels (nothing is added up from rounded parts); a tree so deep that this would take more than about 64 visits per row gets no roll-ups.

## Pivot

`grid.pivot` turns the rows into a cross table, as data:

```js
grid.pivot = {
  rows: [{ column: 'country' }, { column: 'city' }], // row groups, outermost first (up to 8)
  columns: [{ column: 'year' }],                     // their value combinations become columns (up to 8)
  values: [{ column: 'amount', aggregate: 'sum' }],  // one generated column per combination and value (up to 20)
  rowTotals: true,   // also one column per value over all combinations
  grandTotal: true,  // also a last row over all rows, pinned to the bottom
  maxColumns: 1000,  // cap on generated value columns: 1 to 1,900, default 1,000
};
grid.pivot = null;   // back to the rows
```

- **Rows.** One row per row group, expandable like [tree data](#tree-data) (same keyboard, `expandAll()`, `setRowExpanded()`, `setGroupExpanded(path)`, `view.expansion` with key paths, `role="treegrid"`). `getRow(i)` reports `{ rowId, data, tree, pivot: { path, level, count, total } }`: `data` holds the row's cells by generated column id, `path` its keys, `count` its number of data rows; `rowId` is the JSON of the path, `'total'` for the grand-total row. Without `rows` there is one row, the total.
- **Generated columns** have stable ids that `sort`, `columnWidths`, `columnOrder`, `pinned`, `hidden`, `ranges`, `copy()` and the exports use like any column id:

  | Id | Column |
  | --- | --- |
  | `pivot:rows` | The row groups (pinned left). |
  | `pivot:<JSON array of keys>:<value column>:<aggregate>` | One value for one combination, e.g. `pivot:["Norway",2024]:amount:sum`; with no `columns`, `pivot:[]:amount:sum`. Keys are the values of the pivot columns as JSON (`null` for empty, text keys cut at 500 characters). |
  | `pivot:total:<value column>:<aggregate>` | A row total (with `rowTotals`). |

  `grid.getPivotColumns()` lists them with their `kind`, `keys`, `column`, `aggregate` and `header`. Combinations are ordered by key, empty keys last.
- **Header.** One header row per pivot column sits above the column headers; a cell spans the columns that share a key. They are real rows of `columnheader` cells with `aria-colindex` and `aria-colspan`, so the row indices of the body follow them (`aria-rowindex` of the first body row is the number of header rows plus one). A column header shows its value (`Amount (sum)`); its accessible name and its header in a copy or an export is the whole path (`Norway / 2024 / Amount (sum)`).
- **Results are exact** and defined like [aggregates](#aggregates): every cell is computed from its own rows, sums are correctly rounded (BigInt for integers beyond 2^53), empty cells are skipped. A combination that has no rows, or no values, is **blank** (`null`) for `sum`, `avg`, `min`, `max`, `first`, `last`, and **0** for `count` and `countDistinct`.
- **Sorting.** `sort` names generated columns: `pivot:rows` orders row groups by key, a value or total column by its value, with children ordered inside their parent, blanks last (`nulls`) and the total row always last. A sort entry on a column of the data is kept and not applied in pivot mode; it orders the table again when the pivot ends (see [Sorting](#sorting)). Header clicks and the column menu work as usual.
- **Filters apply before pivoting** (`filters`, `quickFilter` on the columns of the data); `filteredRowCount` and `ae-grid-filter` count data rows. Generated columns cannot be filtered or grouped.
- **Editing and row selection are off** in pivot mode: cells are aggregates, `startEditing()`, `applyEdits()` and `paste()` change nothing, and `selectedRowIds` is kept untouched for when the rows are shown again. `group`, `tree`, `grandTotal` (the property) and `aggregates` are not applied, but kept: leaving pivot mode shows the groups or the tree as they were, with the same rows open.
- **Copy and export write what is shown:** the displayed rows (open groups and the total row included, children of closed groups not), with the flattened headers.
- **Column cap.** When the pivot columns have more combinations than `maxColumns` allows (`floor(maxColumns / values.length)` combinations), the first ones by key are shown, the row totals still cover every row, a console warning and a polite announcement say how many are shown, and `ae-grid-pivot` reports `truncated: true`.
- **View.** `view.pivot` round-trips; with it, the column state in the view names generated columns. `grid.pivot = null` (or a view without `pivot`) restores the columns of the data exactly as they were. `ae-grid-pivot` fires when a pivot is on display or pivot mode ended: `{ pivot, rowCount, columnCount, totalColumnCount, truncated, source }`.
- The pivot is computed where sorting runs (the Worker from 50,000 rows); one million rows pivoted by low-cardinality columns works, and only the visible rows, columns and header cells are in the DOM. Opening and closing row groups never recomputes it.
- Limits: hostile or wrong values (unknown columns, a column used twice, unknown aggregates, `sum`/`avg` of text) are ignored with one warning each. The header rows above the column headers are the grid's one multi-row header (see [Column groups](#column-groups) for its keys): while a pivot is on display they show the pivot's keys instead of `columnGroups`, which name columns that are not on display then and return when the pivot ends. The pivot's header cells cannot be collapsed and have no action of their own (Enter and Space do nothing there); sorting and the column menu are on the column headers, which carry the full path as their name. `groupHeaders: true` writes these rows in copies and exports, as it does for column groups.

## Status bar

`grid.statusBar = true` (or the `status-bar` attribute) adds a bar under the rows:

- **Row counts:** `Rows` (`totalRowCount`), `Filtered` (`filteredRowCount`, while it differs) and `Selected` (`selectedCount`, while `selectionMode` is not `none`).
- **Selected cells:** while [cell ranges](#cell-ranges) are selected, `Count`, `Sum`, `Average`, `Min` and `Max` of the cells that hold a finite number (numbers and BigInts; a cell in several ranges counts once, in these numbers and in the reported `cellCount`; group rows and total rows have no cells). The numbers follow sorting, filtering, edits and new data.
- Large selections are read in slices of 20,000 cells between tasks, so the page stays responsive; a new selection abandons the one being read. At most **2,000,000 cells** are read; beyond that the bar says "Of the first 2,000,000 cells" and the result has `truncated: true`. Sums use compensated (Neumaier) summation.
- `ae-grid-status-change` reports what the bar shows: `{ rowCount, filteredRowCount, selectedCount, range }` with `range: { cellCount, count, sum, avg, min, max, truncated } | null`.
- With [server-side rows](#server-side-rows) the grid only has the rows that are loaded: `Rows` is the number of rows of the server's result (as far as known), the bar adds `Loaded` (`loadedRowCount` in the event), and the numbers of a selection that spans rows that are not loaded are those of its loaded rows: the bar says "Of the loaded rows" and the result has `partial: true`. The bar never asks the server for rows.
- The grid is `role="grid"` and may only own rows, so the bar is `aria-hidden`; the numbers of a selection are announced politely through the live region once they stand still for half a second.
- Parts `status-bar`, `status-counts`, `status-range`, `status-item` (`data-item` is `rows`, `loaded`, `filtered`, `selected`, `count`, `sum`, `avg`, `min`, `max`, `truncated` or `partial`); height `--ae-grid-status-bar-height` (default `2rem`).
- In a narrow grid the items wrap onto more lines, each drawn whole, and the bar grows to hold them (up to half of the grid's height; `--ae-grid-status-bar-height` is its least height). The rows get what is left.

## Server-side rows

With `remote` set, the grid never holds all rows. It asks the page for the rows it is about to show, in blocks, and the page answers. Everything in the exchange is data: an event with a serialisable `detail`, and a method call with rows.

```js
grid.rowId = 'id';                       // needed for selection, editing and details across blocks
grid.remote = { rowCount: 10_000_000 };  // or {} when the number of rows is not known

grid.addEventListener('ae-grid-rows-request', async (event) => {
  const { requestId, startRow, endRow, sort, filters, quickFilter } = event.detail;
  try {
    const page = await fetchRows({ startRow, endRow, sort, filters, quickFilter });
    grid.provideRows(requestId, { rows: page.rows, rowCount: page.total });
  } catch (error) {
    grid.failRows(requestId, 'The rows could not be loaded');
  }
});
```

| `remote` key | Type | Default | Notes |
| --- | --- | --- | --- |
| `rowCount` | `number` | unknown | Rows in the result, 0 to 4,294,967,295. Leave it out (or `null`) when it is not known: the grid then grows as rows arrive (infinite scrolling). |
| `blockSize` | `number` | `100` | Rows per request, 10–1000. |
| `maxBlocks` | `number` | `50` | Blocks kept in memory, 4–1000. Beyond it the least recently shown block is dropped and asked for again when it is scrolled to. The block of the active cell and the blocks in view are never dropped. |
| `debounce` | `number` | `60` | Milliseconds the viewport has to rest before rows are requested while it jumps (a scrollbar drag, `scrollToRow`). Scrolling into rows that adjoin the ones shown asks at once. 0–2000. |
| `timeout` | `number` | `30000` | Milliseconds a request may stay unanswered, 1000–600000. After that its rows are shown as failed (see Failures), so a lost answer never leaves rows loading for ever. |

**The request.** `ae-grid-rows-request` has `{ requestId, startRow, endRow, sort, filters, quickFilter }`: rows `startRow` (inclusive) to `endRow` (exclusive) of the result under that sort (`[{ column, direction }]`), those filters (as in `grid.filters`) and that quick filter. One event per block; only blocks under the viewport (plus its overscan) and the block of the active cell are asked for.

**The answer.** `provideRows(requestId, { rows, rowCount })`: `rows` are row objects (kept, not copied) in result order, starting at `startRow`. Fewer rows than asked for means the result ends there. `rowCount`, when given, replaces the grid's idea of the number of rows. An answer to a request that is outdated (the sort, a filter or the quick filter changed, `refreshRows()` was called, the block was dropped) returns `false` and is ignored, so answers may arrive late and in any order. Rows that are not objects are shown empty; surplus rows are ignored.

**While rows are loading** their rows are in place with empty cells, `aria-busy="true"` on the row and its cells, and a skeleton bar (`--ae-grid-skeleton-color`) in every data cell; the grid's own cells keep what they know (the row number, the checkbox). Nothing moves when the rows arrive. Keyboard navigation and focus work across rows that are not loaded.

**Failures.** After `failRows()`, or when a request was not answered within `timeout`, the rows of the block show the message and a Retry button (`row-error`, `retry-button` parts); Enter or Space on such a row, or a press on the button, asks again. `getRowKind()` reports `'error'` for them. An answer that arrives after its request timed out is outdated and ignored (`provideRows()` returns `false`).

**Sorting and filtering are the server's.** The header, the column menu, the filter panels, the filter row, `grid.sort`, `grid.filters`, `grid.quickFilter` and `grid.view` work as always; a change drops every loaded row and the next requests carry the new state. The grid does not sort or filter the rows it is given. `refreshRows()` drops and reloads without a change.

**Unknown length.** Without `rowCount` the grid shows one more row than it knows of while the server may have more, `aria-rowcount` is `-1`, and the result ends at the first block that comes back short (or when an answer states `rowCount`). Rows that are added at the end never move the rows in view.

**Selection** is by row id (set `rowId`): it survives blocks being dropped and reloaded, sorting and filtering. The grid cannot enumerate rows it has not seen, so `selectAll()`, Ctrl/⌘+A and the header checkbox select the rows that are **loaded**; the header checkbox shows the mixed state while anything is selected and clears the selection when pressed then. Shift-selection covers the loaded rows of the span. To select "everything on the server", keep that as a flag in your page.

**Copy and export** contain the loaded rows of the ranges or of the view; rows that are not loaded are left out. **Cell ranges** can span rows that are not loaded.

**Editing** works on loaded rows and fires `ae-grid-cell-edit` as usual; with `editMode="apply"` the value is written into the row object you provided. Undo history is dropped when the server view changes (sort, filter, `refreshRows()`).

**Set-filter values.** The value list of a filter panel is asked from the page: `ae-grid-filter-values-request` has `{ requestId, columnId, field, limit, filters, quickFilter, search? }`; answer with `provideFilterValues(requestId, { values, counts?, truncated? })` (`values`: up to `limit` strings, numbers, booleans or `null` for blank; `counts`: one number per value, optional; `truncated`: there are more). When the list was cut and the user searches it, the request carries `search` (the text typed, at most 200 characters): answer with the values that contain it, among all values of the column. When a request is not answered within 30 seconds (or more than 16 are open), the panel says that the values are not available; the condition modes of the panel need no values.

**Not in this mode:** `pivot`, `group`, `tree`, `grandTotal` and `aggregates` are computed from all rows, which the grid does not have. While `remote` is set they are **not applied**: the grid shows the server's rows under the columns as you set them, with no group rows, no total row and no generated columns, and says so once in the console. The settings are kept, reported by their properties and by `view`, and applied again when `remote` is cleared. Sorting is never touched by them: every request carries `grid.sort` as set. See [Not yet supported](#not-yet-supported).

**`whenIdle()` and loading.** `whenIdle()` resolves when the grid has rendered what it has. It does **not** wait for the page to answer requests: an answer is the page's to give, and may never come. Rows that are still loading are in the DOM with `aria-busy="true"`, and `getRow(index).data` is `null` for them. To wait for rows, await your own answer (`provideRows()` renders them; `await grid.whenIdle()` after it if you read the DOM), or watch `loadedRowCount` in `ae-grid-status-change` with `statusBar` on. A request that is never answered ends after `timeout` as a failed block, so nothing loads for ever.

## Master/detail

`detail` gives every data row a toggle that opens a region under its cells. What the region shows is data:

```js
// A nested, fully functional <ae-grid> over an array field of the row
grid.detail = {
  field: 'orders',
  columns: [{ id: 'no', header: 'Order' }, { id: 'total', type: 'number' }],
  rowId: 'no',        // optional: the nested grid's rowId
};

// Or a read-only list of fields, as text
grid.detail = { template: 'keyValue', fields: ['email', { field: 'vat', label: 'VAT number' }] };
```

| `detail` key | Type | Notes |
| --- | --- | --- |
| `field` + `columns` | `string`, `AeGridColumn[]` | The nested grid shows `row[field]` (an array of row objects; anything else is an empty grid) with these columns. It is an `<ae-grid>` of its own: windowed, sortable, filterable, with its own keyboard handling and view. |
| `template: 'keyValue'` + `fields` | `(string \| { field, label? })[]` | Up to 100 fields. The label is `label`, else the header of the column with that id, else the field name; values are formatted like that column's cells. Text only. |
| `height` | `number` | Fixed height of a detail in CSS pixels, 48–2000. |
| `maxHeight` | `number` | Without `height` the detail is as tall as its content (computed from the number of rows or fields, not measured), up to this cap. 48–2000, default 320. Longer content scrolls. |

The toggle is a button (`role="button"`, `aria-expanded`, `aria-controls`) in the cell of an extra first column (after the checkbox column, pinned left, 40 px, id `ae-grid:detail`, not part of `view.columnOrder`). The detail is a `role="group"` region inside that same cell, so the grid's rows, `rowCount`, `aria-rowindex` and display positions do not change when a detail opens; the row just gets taller. Details therefore take no part in selection, cell ranges, copying or exports.

- **Open and close:** a press on the toggle, Enter or Space on the toggle cell, or `setDetailExpanded(rowId, expanded)`. The toggle's hit area is its whole cell (40 px wide and as tall as the row's cells, 32 px by default) for every kind of pointer; raise `rowHeight` for a taller target on touch screens. Its arrow points to the inline end while the detail is closed (left in a right-to-left grid) and down while it is open. Each change fires `ae-grid-detail-toggle` with `{ rowId, rowIndex, expanded, source }`.
- **Into and out of a detail:** F2 on the toggle cell moves focus into the detail (opening it first); Escape or F6 inside moves focus back to the toggle cell. Escape first serves the nested grid when it uses the key itself (to clear a cell range, say). Tab is never caught. While focus is inside a detail, its row is the grid's active row and stays rendered.
- **Cell ranges:** a detail is not a cell. A range across rows with open details tints and frames the cells of those rows and leaves the details as they are, and copying, cutting or exporting it writes the cells only.
- **Tab stops:** an open detail is a tab stop of its own, next to the grid's active cell: the nested grid's active cell, or the field list (which takes focus so that it can be scrolled with the keyboard). Tab and Shift+Tab reach and leave them in DOM order, which for recycled rows is not the visual order; F2 and Escape are the dependable way in and out.
- **State:** the open rows are kept by row id, at most 500 (the oldest closes beyond that), and round-trip through `view.detailExpanded`. A detail follows its row through sorting, filtering, grouping, tree data and server-side blocks; a row that is filtered out or not loaded keeps its state and shows the detail again when it is back.
- **Scrolling:** rows with open details have their own height in the row geometry, so scrolling stays exact, also scaled at a million rows; opening or closing a detail keeps the row at the top of the viewport where it is. A nested grid that scrolls out of the rendered window is let go and built again, with the view it had (sort, filters, column widths), when its row comes back.
- **Events** of a nested grid and pointer or keyboard events inside a detail stop at the detail; listen on `getDetailElement(rowId)` for them.
- Group rows, the grand-total row and rows that are not loaded have no toggle. Set `rowId` so that open rows are remembered by id rather than by index.

## Pinned rows

```js
grid.pinnedRows = {
  top: ['row-17', { name: 'Target', total: 5000 }],   // a row id of `data`, or a row object
  bottom: [{ name: 'Total', total: 69650 }],
};
```

Pinned rows are shown in two bands that do not scroll vertically: `top` under the header, `bottom` at the lower edge of the grid. Their cells line up with the columns (pinned columns, widths, order, hidden columns, horizontal scrolling) and are formatted like any cell; cells are text. An entry is either

- the **id of a row** of `data` (needs `rowId`; with server-side rows it shows once the row is loaded). The row is shown in the band **and** stays in its place among the scrolling rows; or
- a **row object** of its own, read with the columns' fields. It is data, like `data` itself.

At most 50 rows per band; an id counts once. Keep the bands small: they share the grid's height with the scrolling rows.

Pinned rows take no part in sorting, filtering, the quick filter, grouping, selection, cell ranges, copying, exports or editing, and a press on them does not change the active cell. They are rows of the grid for assistive technology: each band is a `rowgroup`, the rows are numbered in reading order (header 1, top band, scrolling rows, bottom band; `aria-rowindex` of the first scrolling row is 2 plus the rows pinned on top) and `aria-rowcount` includes them.

Keyboard: ArrowDown on the header and ArrowUp on the first row lead into the top band; ArrowDown on the last row leads into the bottom band; inside a band the arrow keys, Home and End move between its cells and out of it, and Ctrl+Home / Ctrl+End go to the first / last cell of the scrolling rows. The grid stays a single tab stop: cells of pinned rows take focus but are never the tab stop, are not reported by `activeCell` or `ae-grid-cell-focus`, and Tab from one of them leaves the grid.

The pinned **ids** round-trip through `view.pinnedRows` (`{ top, bottom }`); row objects are not view state and stay where they are when a view is assigned (the ids of the view take the places of the ids there were, in order; further ids follow at the end). Setting `pinnedRows` fires `ae-grid-view-change` with reason `'pinned-rows'` when the ids changed.

## View state

`grid.view` (or `getView()`) returns the complete view as JSON:

```js
{
  sort: [{ column: 'total', direction: 'desc' }],
  filters: { customer: { kind: 'text', op: 'contains', value: 'ada' } },
  quickFilter: '',
  columnOrder: ['id', 'customer', 'placed', 'total', 'paid'], // all column ids
  columnWidths: { id: 90, customer: 200, placed: 150, total: 150, paid: 150 },
  pinned: { left: ['id'], right: [] },
  hidden: [],
  // selection: [1, 7]   only from getView({ selection: true })
  // ranges: [{ startRow: 0, endRow: 4, startColumn: 'id', endColumn: 'total' }]   only from getView({ ranges: true })
  // group: [{ column: 'country' }]                              only while rows are grouped
  // expansion: { default: 'collapsed', toggled: [['Norway']] }  only when some group is open
  // grandTotal: true                                            only when the total row is on
  // aggregates: { total: 'avg' }                                only for columns whose aggregate differs from its definition
  // pivot: { rows: [...], columns: [...], values: [...] }       only in pivot mode; the column keys above then name generated columns
  // detailExpanded: ['row-3']                                   only while some detail is open
  // pinnedRows: { top: ['row-17'], bottom: [] }                 only while rows are pinned by id
  // collapsedColumnGroups: ['facts']                            only while a column group is collapsed
}
```

The three grouping keys are left out of the view while they have their default values, and a view without them restores "not grouped".

Assigning `grid.view = saved` restores exactly that view; reading it back gives an equal object. Assignment replaces the whole view: a key that is left out returns to what the column definitions say (`grid.view = {}` resets everything). Use the `sort`, `filters` and `quickFilter` properties to change one aspect.

Columns are displayed as left-pinned, then unpinned, then right-pinned columns, each group in `columnOrder`.

`columnOrder`, `columnWidths`, `pinned` and `hidden` are what the column menu, dragging, the column chooser and `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns` and `resetColumns` change. The filter row setting (`filterRow`) is a property of the grid, not part of the view.

Validation: unknown column ids, entries of the wrong type and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut; at most 8 group levels and 2,000 toggled groups are used, and key paths that are not arrays of strings, finite numbers, booleans or `null` are dropped. A filter for a filterable column that cannot be understood is kept as `{ kind: 'invalid' }` and matches no rows (see [Filtering](#filtering)). Each problem is reported once with `console.warn`. Nothing in a view can execute code.

`detailExpanded` holds at most 500 row ids and `pinnedRows` at most 50 per band; entries that are not row ids are dropped with a warning. With server-side rows the view is what the requests carry (`sort`, `filters`, `quickFilter`); `remote` itself is a property, not part of the view.

Cell ranges are not part of `view` by default, like the row selection. `getView({ ranges: true })` adds `ranges`, and a view that has `ranges` restores them when assigned.

## Selection

Set `selectionMode` to `single` or `multiple`.

| Input | `single` | `multiple` |
| --- | --- | --- |
| Click a row | selects it | selects only it |
| Ctrl/⌘+click | toggles it | toggles it |
| Shift+click | – | selects the range from the last toggled row |
| Space on a cell | toggles the row | toggles the row |
| Shift+Space | – | selects the range from the last toggled row |
| Ctrl/⌘+A | – | selects all rows of the current view |

With `checkboxSelection`, a checkbox column is pinned at the start. It counts as a column in `aria-colcount` and `aria-colindex`, and its id is `ae-grid:select` wherever a column id is reported (`activeCell`, `ae-grid-cell-focus`, `ae-grid-cell-click`, `data-column-id`); it is never part of a view. Plain clicks on a row then no longer select; the checkbox, Ctrl/⌘+click and Space do. In `multiple` mode the header checkbox (click, or Space/Enter on its header cell) selects or clears all rows of the current, filtered view and shows a mixed state when only some are selected.

Selection belongs to rows, not positions: it survives sorting and filtering, including rows that are filtered out. Selected rows have `aria-selected="true"`.

## Cell ranges, clipboard and export

### Cell ranges

A range is a rectangle of cells. It is described by positions in the current view and column ids, both ends inclusive:

```js
grid.ranges = [{ startRow: 2, endRow: 40, startColumn: 'customer', endColumn: 'total' }];
grid.ranges; // [{ startRow: 2, endRow: 40, startColumn: 'customer', endColumn: 'total' }]
grid.ranges = []; // clear
```

`endRow` and `endColumn` default to the start. Reading `ranges` always gives all four members, with `startRow <= endRow` and `startColumn` displayed before `endColumn`. Every effective change fires `ae-grid-range-change` with `{ ranges, cellCount, source }`. Ranges may overlap; `cellCount` is the number of cells they hold together, so a cell that is in several ranges counts once (here, in the [status bar](#status-bar) and in what a copy, a cut or an export of the ranges reports).

With `cellSelection="range"` (the default) people select ranges like in a spreadsheet:

| Input | Effect |
| --- | --- |
| Shift+Arrow keys | Grow or shrink the range from the active cell by one cell |
| Shift+Home / Shift+End | Extend to the first / last column |
| Shift+PageUp / Shift+PageDown | Extend by one page of rows |
| Ctrl/⌘+Shift+Arrow, Ctrl/⌘+Shift+Home / End | Extend to the edge of the grid in that direction, or to the first / last cell |
| Ctrl/⌘+A | Select every cell. With `selectionMode="multiple"` it also selects every row, as before. |
| Escape | Clear the ranges |
| Any navigation key without Shift | Move the active cell and clear the ranges |
| Drag | Select from the pressed cell to the cell under the pointer. Held at an edge, the grid scrolls. |
| Shift+press | Extend the range from the active cell to the pressed cell |
| Ctrl/⌘+drag | Start a further range (up to 64). Without row selection, Ctrl/⌘+press alone adds the pressed cell. |
| Press | Clear the ranges and make the cell active |

While a range is extended, the **active cell stays where it is and keeps DOM focus**: it is the corner the range grows from, and the next plain arrow key moves from it. The other corner is scrolled into view, and the size of the selection is announced ("3 rows by 2 columns selected"). With a finger, a long press starts a range (see [Touch](#touch)). `cell-selection="none"` turns the keyboard and pointer behaviour off; `ranges` can still be assigned, and copy, paste and export keep working.

Rules:

- A range is a rectangle of **positions**, like a spreadsheet selection: sorting or filtering changes which rows are inside it. When the view gets shorter the range is cut to the rows that exist, and it is dropped when it starts beyond them or when one of its corner columns is hidden or removed. Ranges assigned before the grid has rows are applied when the rows arrive.
- The checkbox column is never part of a range.
- Moving, hiding or pinning a column between the two corner columns of a range leaves its corners alone and changes which cells are inside; `ae-grid-range-change` then fires with the new `cellCount` and `source: 'api'`.
- Row selection and cell ranges are independent. A click with `selectionMode` set still selects rows as described under [Selection](#selection), and Ctrl/⌘+click only toggles a row. Shift+click extends both the row selection and the cell range; set `cell-selection="none"` if a grid should select rows only.
- Invalid input is ignored with one console warning each: entries that are not objects, row numbers that are not finite numbers, unknown column ids, more than 64 ranges.

Each range is drawn as one rectangle (`::part(range)`) over the rows, positioned from the row and column geometry rather than from rendered cells, so it is correct for a million rows and across pinned columns. Rendered cells inside a range have `aria-selected="true"`, the other rendered cells `aria-selected="false"`, and the host has `aria-multiselectable="true"`; without a range, cells carry no `aria-selected`.

### Copy

Ctrl/⌘+C, or `grid.copy()`, copies the selected ranges, or the active cell when there is no range.

- **`text/plain`**: tab-separated values, one line per row, lines separated by `\n`. Text is copied whole, also where the cell shows it cut at 2,000 characters. A value that contains a tab, a line break or a double quote is wrapped in double quotes with quotes doubled, as spreadsheets expect.
- **`text/html`**: the same cells as a `<table>`, for spreadsheets that prefer it. Cell text is escaped. Left out above 200,000 cells.
- Several ranges are copied one under the other, in the order they were made. A cell is copied once: a range that overlaps ranges made before it is copied without the cells they hold already, from top to bottom (its rows above, beside and below them), so `cellCount` is the number of cells in the text. Group rows and the total row are skipped unless `groupRows` is set.
- Ctrl/⌘+C also copies the ranges while focus is on a header cell, for example right after a column menu closed. Inside a filter input, a popup or a cell editor it copies that control's own text.

Options, for one call (`grid.copy(options)`) or as defaults for Ctrl/⌘+C (`grid.clipboardOptions = options`):

| Option | Default | Meaning |
| --- | --- | --- |
| `values` | `'formatted'` | `'formatted'`: the text shown in the cells. `'raw'`: unformatted values: numbers as digits (`-1234.5`), booleans as `true`/`false`, dates as ISO 8601, text as stored. |
| `headers` | `false` | Put the column headers in the first line. |
| `html` | `true` | Also write the `text/html` table. |
| `guardFormulas` | `false` | Prefix text cells and copied headers with `'` when they start with a tab or a carriage return, or when their first character after any white space (spaces, line breaks, no-break and other Unicode spaces, zero-width characters) is `=`, `+`, `-` or `@`, in the plain-text and the HTML flavour alike. A boolean shown through `format.trueText` / `falseText` counts as text. |
| `groupRows` | `false` | Also copy the group rows and the total row inside the selection (see [Group rows in ranges, copies and exports](#group-rows-in-ranges-copies-and-exports)). |

How the clipboard is reached:

- Ctrl/⌘+C is handled in the browser's `copy` event, which needs no permission and works outside secure contexts. Up to 50,000 cells are written synchronously there.
- A larger selection is built **in slices of about 10 ms** so the page stays responsive, and is handed to `navigator.clipboard.write()` as a promise inside the same key press. It is announced when it starts and when it is done. The limit is 20,000,000 cells (or about 268 million characters); beyond it whole rows are left out, `truncated` is `true` and the cut is announced.
- `grid.copy()` uses `navigator.clipboard`, so call it from a user gesture such as a click. When the browser refuses (no permission, no user gesture, an insecure context), nothing throws: the promise resolves with `written: false` and the complete `text`, `ae-grid-copy` fires with `written: false`, and the failure is announced. Show the text or ask the user to press Ctrl/⌘+C instead.

```js
button.addEventListener('click', async () => {
  const { written, text, rowCount } = await grid.copy({ headers: true });
  if (!written) showFallback(text);
});
```

### Cut

Ctrl/⌘+X, or `grid.cut()`, is a copy followed by a Delete of the same cells:

1. The selected ranges (or the active cell) are copied exactly as Ctrl/⌘+C does, with `clipboardOptions`; `ae-grid-copy` fires.
2. If the copy reached the clipboard, the cells are emptied through the same path as [Delete](#delete): every cell the user may edit is asked for with a cancelable `ae-grid-cell-edit` (`source: 'user'`), and with `editMode="apply"` the cells that were not refused are written as **one undo step**. With `editMode="request"` the grid writes nothing and your listeners apply the changes.
3. `ae-grid-cut` fires and the outcome is announced, for example "Cut 4 cells; 5 cannot be edited and were left".

Cells that are not emptied are untouched and counted: `readOnly` (the column is not editable, or the row or cell is read-only, or it is the row id) and `required` (the editor requires a value, or the cell is a checkbox, which has no empty state). In a grid without editable columns a cut is a copy and says that the cells cannot be edited.

```js
const result = await grid.cut();
// { text, rowCount, columnCount, cellCount, written, truncated,   as for copy()
//   cleared: 4,     cells the grid emptied (editMode="apply")
//   requested: 4,   changes asked for that no listener canceled
//   readOnly: 5, required: 0 }
```

- Nothing is cleared when the clipboard refused the copy (`written: false`), or when the selection changed while a large copy was being built: a cut never loses values that are not on the clipboard.
- At most 100,000 cells are cut at once (the limit of Delete). A larger selection is refused as a whole, with an announcement: nothing is copied and nothing is cleared.
- Inside a filter input, a popup or a cell editor, Ctrl/⌘+X cuts that control's own text.

### Paste

Ctrl/⌘+V, or `grid.paste(text)`, reads tab-separated text (what spreadsheets put on the clipboard) and fires a cancelable `ae-grid-paste` event that lists what should change. Who writes the changes follows `editMode`, like for a committed editor (see [Who writes the data](#who-writes-the-data)):

- **`editMode="request"` (default): the grid never changes your data.** You apply the changes. They have the member names of an edit, so `grid.applyEdits(event.detail.changes)` writes them in place as one undo step; or update your own store and assign `data` again:

  ```js
  grid.addEventListener('ae-grid-paste', (event) => {
    const { changes, rejected, range } = event.detail;
    for (const { rowId, columnId, value } of changes) rowsById.get(rowId)[columnId] = value;
    grid.data = [...rows]; // assign again to show the new values
  });
  ```

- **`editMode="apply"`: unless a listener calls `preventDefault()`, the grid writes the changes itself**, as **one undo step**, and holds every cell to the rules a user edit has: the column must be `editable`, the cell must not be read-only, and the value must pass the column's `editor` rules (`required`, `min`, `max`, `step`, `maxLength`, `pattern`, the options of a `select`). Cells that fail are not written; they are added to `detail.rejected` with `reason: 'read-only'` or `'invalid'` and a `message`, and `detail.applied` is the number of cells written. A listener may remove or change entries of `detail.changes` before the grid applies them. No `ae-grid-cell-edit` fires for a paste: the paste event is the request. The result is announced ("5 cells pasted; 2 could not be changed").

| `detail` member | Meaning |
| --- | --- |
| `changes` | `{ rowId, rowIndex, columnId, value, text }` per cell: `text` is what was pasted, `value` is the text parsed for the column's type |
| `rejected` | `{ rowId, rowIndex, columnId, text, reason }` for text that is not a value of the column's type (`'not-a-number'`, `'not-a-date'`, `'not-a-boolean'`); such cells are not in `changes`. With `editMode="apply"`, after the event, also the cells the grid refused to write (`'read-only'`, `'invalid'`, with `message`) |
| `range` | The rectangle the paste covers, as a range |
| `truncated` | `true` when cells were left out because of the limit |
| `source` | `'user'` for Ctrl/⌘+V, `'api'` for `paste()` |
| `applied` | Only with `editMode="apply"` and only after the event (`paste()` returns the detail with it): the number of cells the grid wrote |

- **Where**: at the top left cell of the current range, or at the active cell when there is no range. Columns are taken in display order; the block is cut at the last row and column.
- **Fill**: when the selection is a whole multiple of the pasted block in a direction, the block is repeated to fill it (one value fills the whole selection; a 2-row block fills a 6-row selection three times). Otherwise the block is pasted once from the top left cell.
- **Parsing by column type**, with the grid's `locale`: numbers accept the locale's decimal and grouping characters and digits, plain notation (`1234.5`, `1e3`), currency symbols, `%` (divides by 100) and accounting negatives `(5)`; dates accept ISO 8601, the locale's numeric order (`3/5/2024`, `5.3.2024`) and month names `Date` understands, and are returned in the representation the cell already has (ISO text, epoch milliseconds, or a `Date`); booleans accept `true/false`, `yes/no`, `y/n`, `1/0`, `on/off` and the column's `trueText`/`falseText`. Empty text gives `null` for these types. Text columns get the text unchanged.
- **Format**: fields are separated by tabs and may be quoted with `"` (then they may contain tabs, line breaks and doubled quotes). Text without tabs is split at commas only when it uses quoted fields (`"Doe, Jane",42`); plain text with commas is one cell. `paste(text, { delimiter: ',' })` (or `';'`, `'\t'`) forces a separator.
- **Limits**: at most 200,000 cells per paste and 16 million characters of text; beyond that `truncated` is `true` and the cut is announced.
- Calling `preventDefault()` on the event stops what follows it: nothing is written, and the pasted rectangle does not become the selected range.
- Group rows and the total row inside the pasted rectangle take no values; the lines of the block that fall on them are skipped.
- Only `text/plain` is read from the clipboard. Paste into an `<input>` inside the grid (a filter input, a popup, an open cell editor) is left to the input.

### Export

```js
const csv = await grid.exportCsv(); // Blob, text/csv
const xlsx = await grid.exportXlsx({ sheetName: 'Orders' }); // Blob, .xlsx
await grid.exportCsv({ scope: 'range', bom: true, downloadFileName: 'selection.csv' });
```

Both methods wait for pending sorting and filtering, then write **the current view**: every data row that passes the filters, in the order the grid shows them (with grouping: group by group, including the rows of collapsed groups), the visible columns in display order, with a header row. They return a `Promise<Blob>` and fire `ae-grid-export` (`{ format, rowCount, columnCount, size, truncated }`) when done. The work runs in slices of about 10 ms, so the page keeps responding; `ae-grid-export-progress` (`{ operation, rowsDone, rowCount }`) fires about ten times a second. A million rows take seconds rather than minutes; how many depends on the data, the format and the machine.

Options common to both (plain data except `signal`):

| Option | Default | Meaning |
| --- | --- | --- |
| `scope` | `'view'` | `'view'`: every data row of the view, whether or not its group is expanded. `'range'`: the selected ranges, one under the other, each cell once as in a [copy](#copy) (the active cell when there is none); the header row comes from the first range. |
| `groupRows` | `false` | Also write the group rows and the total row; the file then holds the rows as displayed (see [Group rows in ranges, copies and exports](#group-rows-in-ranges-copies-and-exports)). |
| `columns` | visible columns | Column ids to write, in this order (`scope: 'view'` only). Hidden and unknown ids are ignored. |
| `headers` | `true` | Write the header row. |
| `values` | `'raw'` | `'raw'`: values (typed cells in XLSX). `'formatted'`: the text the grid shows. |
| `downloadFileName` | – | Also save the file through the browser under this name. Unsafe characters are removed and the extension is added if missing. |
| `signal` | – | An `AbortSignal`; aborting rejects the promise with an `AbortError`. |

CSV (`exportCsv`), following RFC 4180: records end with CRLF, a field is quoted when it contains the delimiter, a double quote or a line break (or starts or ends with a space), quotes are doubled, the encoding is UTF-8.

| Option | Default | Meaning |
| --- | --- | --- |
| `delimiter` | `','` | `','`, `';'` or `'\t'` |
| `bom` | `false` | Start with a UTF-8 byte order mark. Excel needs it to read non-ASCII text from a CSV file. |
| `guardFormulas` | `true` | Prefix text cells (and headers) with `'` when they start with a tab or a carriage return, or when their first character after any white space (spaces, line breaks, no-break and other Unicode spaces, zero-width characters) is `=`, `+`, `-` or `@`, following the OWASP guidance on CSV injection; a spreadsheet trims a cell before it decides whether it is a formula. Cells that hold a number, date or boolean are never prefixed, so `-5` stays a number; a boolean written with the labels of `format.trueText` / `falseText` is text and is prefixed. |

XLSX (`exportXlsx`) is written by the grid itself, with no dependency: a ZIP container with one worksheet, inline strings, and styles.

| Option | Default | Meaning |
| --- | --- | --- |
| `sheetName` | `'Sheet1'` | Characters a sheet name cannot contain are removed; at most 31 are used. |
| `compress` | `true` | Deflate the worksheet with the browser's `CompressionStream`. Without it (or with `false`) the file is stored uncompressed and is several times larger. |

- With `values: 'raw'`, number columns become numeric cells, date columns date cells (serial numbers with a `yyyy-mm-dd` or `yyyy-mm-dd hh:mm:ss` format), boolean columns boolean cells, everything else text. Currency, percent and fixed-fraction number formats become the matching number format of the cell. A value that does not fit its column's type is written as text.
- Dates are written as their UTC wall-clock time; a sheet has no time zones.
- Text is stored as inline strings, which a spreadsheet never evaluates, so XLSX needs no formula guard. Line breaks are kept as they are: LF as LF, and a carriage return (alone or in CR LF) as the `_x000D_` escape that spreadsheet programs read back as the character (a literal CR would be turned into LF by any XML reader); text that already looks like such an escape (`_x0041_`) is escaped so that it stays text. **What a sheet cannot store**: NUL and the other control characters below U+0020 except tab, LF and CR are removed, a lone surrogate becomes U+FFFD, and text is cut at 32,767 characters, the limit of a cell.
- **One cell type per number column.** A number cell is a double, so a whole number beyond 2^53 (a `BigInt`, or a digit string of 16 or more digits) is written as text to keep every digit. When any value a number column writes is such a number, the whole column is written as text (the digits of every value, small ones too), so an id column never mixes number cells and text cells. The export decides this from the rows it is about to write (in slices, before the first row; columns stored in typed arrays of numbers are not read), so a filtered view of small ids stays numeric. Stray non-numeric text in a number column is written as text without changing the column. `NaN` and infinities are left empty.
- **Outline levels.** With `groupRows: true` the rows carry outline levels (row grouping in the sheet): a group row has the depth of its group (0 for the outermost), the data rows under it one more, and with tree data each row has its tree depth. Group rows stand above their rows (`summaryBelow="0"`), so the sheet's outline buttons collapse the same rows the grid's group rows do. A sheet has at most 7 outline levels; deeper rows are written at level 7.
- The header row is bold and frozen; column widths follow the grid.
- **Limits**: a worksheet holds 1,048,576 rows including the header, so at most 1,048,575 data rows are written. Either format stops at 50,000,000 cells. When rows are left out, `truncated` is `true` in `ae-grid-export`, and it is announced and logged with `console.warn`.
### Group rows in ranges, copies and exports

With [grouping](#grouping-and-aggregation), a cell range is still a rectangle of displayed rows and columns:

- Group rows and the total row inside the rectangle count as rows of it (also in `cellCount`), and the rectangle is drawn across them. They have no cells of their own, so they are never marked `aria-selected`, take no pasted values, and are not cleared by Delete.
- Expanding, collapsing or changing `group` moves other rows under a range, the same way sorting does; the range keeps its positions, is cut when the view gets shorter and is dropped when it starts beyond the last row (`ae-grid-range-change` with `source: 'api'`).
- **Copy and export write data rows only by default**, the same in every format. With `groupRows: true` (an option of `copy()`, `clipboardOptions`, `exportCsv()` and `exportXlsx()`), group rows and the total row are written as rows too: the first written column that has no `aggregate` holds the group's key as displayed and its row count (`Oslo (12)`; `Total (300)` for the total row), every column with an `aggregate` holds its aggregate, and the other cells are empty. With `values: 'raw'` aggregates are written as values (numeric cells in XLSX); with `'formatted'` as the grid shows them.
- An export of the whole view without `groupRows` holds every filtered data row, in grouped order, whether or not its group is expanded: the file does not depend on which groups happen to be open. With `groupRows: true` it holds the rows as displayed, so rows of collapsed groups are not in it. A copy and an export with `scope: 'range'` always read the displayed rows.

Tree data has no group rows: every row is a data row and is copied and exported as one.

## Editing

Set `editable: true` on a column to let users edit its cells. The editor and what it accepts are data on the column; there are no callbacks.

```js
grid.columns = [
  { id: 'id', type: 'number' },
  { id: 'customer', editable: true, editor: { required: true, maxLength: 80 } },
  { id: 'total', type: 'number', editable: true, editor: { min: 0, step: 0.01 } },
  { id: 'placed', type: 'date', editable: true, editor: { max: '2030-12-31' } },
  { id: 'paid', type: 'boolean', editable: true },
  {
    id: 'status',
    editable: true,
    editor: {
      kind: 'select',
      required: true,
      options: [
        { value: 'open', label: 'Open' },
        { value: 'shipped', label: 'Shipped' },
      ],
    },
  },
];

// Default (editMode "request"): the grid asks, you decide and write.
grid.addEventListener('ae-grid-cell-edit', (event) => {
  const { rowId, columnId, newValue } = event.detail;
  grid.applyEdits([{ rowId, columnId, value: newValue }]);
});

// Or let the grid write committed edits into `data` itself:
grid.editMode = 'apply';
```

### Editors

| `editor` key | Type | Used by | Meaning |
| --- | --- | --- | --- |
| `kind` | `'text' \| 'textarea' \| 'number' \| 'date' \| 'boolean' \| 'select'` | – | The control. Default: the column's `type`. |
| `options` | `{ value, label? }[]` | `select` | The choices, at most 1,000. `value` is a string, number, boolean or `null`; `label` defaults to the value as text. A `select` editor without usable options falls back to the column's type. |
| `required` | `boolean` | all but `boolean` | An empty value is rejected. Default `false`. |
| `min`, `max` | `number`, or a string of digits / BigInt for whole numbers beyond 2^53; for dates an ISO 8601 string or epoch milliseconds | `number`, `date` | Inclusive bounds. If `min` is greater than `max`, `min` is ignored. |
| `step` | `number` > 0 | `number` | The value must be `min` (or 0) plus a whole multiple of `step`. |
| `maxLength` | `number` | `text`, `textarea` | Longest accepted text, 1–100,000. Default 10,000; at most 256 when `pattern` is set. |
| `rows` | `number` | `textarea` | Lines of text the editor shows, 1–20. Default 3. Longer text scrolls inside the editor. |
| `pattern` | `string` | `text` | Regular expression source that the whole text must match (empty text is checked by `required` only). See below for what is refused. |
| `patternMessage` | `string` | `text` | Message shown and announced when `pattern` does not match. |

| `kind` | Control | Value produced |
| --- | --- | --- |
| `text` | text input | The text as typed: a string, `''` when emptied. |
| `number` | text input (`inputmode="decimal"`) | A number; `null` when emptied. In a column that holds big integers: the same kind of value the column holds, with every digit (see [Big integers](#big-integers-in-editors)). |
| `date` | `<input type="date">` | The chosen calendar day (UTC), in the form the cell had: epoch milliseconds if the old value was a number, a `Date` if it was a `Date`, otherwise the string `YYYY-MM-DD`; `null` when emptied. A time of day in the old value is dropped. |
| `boolean` | checkbox | `true` or `false`; `1` or `0` if the old value was a number; `'true'` or `'false'` if it was one of those strings. |
| `textarea` | `<textarea>` | Text on several lines, with `\n` between the lines. `required` and `maxLength` apply; `pattern` does not. The editor is `rows` lines tall and as wide as the column; it opens below the cell, or upward where there is no room below. The cell itself shows the text on one line, as every cell does. |
| `select` | `<select>` | The chosen option's `value` in its own type. Unless `required`, an empty choice is offered, which produces `null`. |

Numbers are read as they are written in the grid's `locale`: its decimal separator (a `.` is also accepted where it cannot be a grouping separator), grouping separators in their proper places, the locale's digits, a leading sign, an exponent (`1e3`) and a trailing percent sign (`12%` is `0.12`). With `locale="de-DE"`, `1.234,5` is 1234.5 and `1.5` is rejected; with `en-US` it is the other way round. Nothing is guessed. The editor shows the stored number with every digit, the locale's decimal separator and no grouping, whatever the column's `format`.

#### Big integers in editors

A number column whose values are whole numbers beyond 2^53 (BigInt values, strings of 16 or more digits such as `"1234567890123456789"`, or a `BigInt64Array` / `BigUint64Array`) is edited without loss:

- The editor shows every digit, and what is typed is read as digits, never through a double. Whole numbers of up to 30 digits are kept exact; more are refused (`Enter at most 30 digits`).
- The value written, and reported as `newValue`, has **the kind the column holds**: a string of digits stays a string of digits, a BigInt stays a BigInt, a BigInt array gets a BigInt. This also holds for a small number typed there (`42` becomes `"42"` or `42n`). The kind is taken from the cell's own value, else from the first big integer among at most 256 sampled rows (the rows around the cell and the first rows of the data).
- `min`, `max` and a whole-number `step` are compared exactly. Give bounds beyond 2^53 as a string of digits or a BigInt.
- Nothing is rounded silently. A whole number that the place cannot hold exactly is refused with `This whole number is too large to be stored exactly here`: a number typed digit by digit into a column of ordinary numbers or a floating-point typed array when a double cannot represent it (`9007199254740993`; `9007199254740992` and `1e21` are fine), and a fraction next to a whole part beyond 2^53 in a big-integer column.
- [Paste](#paste) and `applyEdits()` follow the same rule: in a big-integer column a whole number given as BigInt, digits or a safe integer is stored in the column's kind, and a JavaScript number beyond 2^53 (which was rounded before the grid saw it) is rejected (`invalid`, `invalid-value`). `applyEdits()` into a floating-point typed array rejects a BigInt or digit string the array cannot hold exactly.

Fractions are doubles as everywhere in JavaScript; exactness is about whole numbers.

A `pattern` is checked on the main thread, so the grid screens it first and ignores, with a console warning, a pattern that could take too long to match. The editor then validates without it. Refused are:

- a pattern longer than 256 characters, or one that does not compile with the `u` flag. Unicode mode is required because the same text can mean something else without it (`\u{1,}` would be "u, once or more", a stray `{` would be literal). Identity escapes such as `\-` outside a character class are therefore errors: write `-`;
- a quantified group (`(…)*`, `(…)+`, `(…){n}`, `(…){n,m}`; not `(…)?`) whose content has, at any depth, a repetition of variable length in any spelling (`*`, `+`, `?`, `{n,}`, `{n,m}`, lazy or not) or an alternation: `(a+)+`, `(\w{1,})+`, `([a-z]{0,10000000})+`, `(a|ab)*`, `(a?){20}`;
- backreferences (`\1`, `\k<name>`), lookaheads and lookbehinds;
- a pattern with so many optional and repeated parts that they combine in more than about a million ways (four open-ended repetitions such as `\w+`, or more than twenty optional parts).

The screen is conservative and also refuses some harmless patterns. Everyday ones pass: `[A-Z]{2}-\d{4}`, `\S+@\S+\.\S+`, `\d{5}(-\d{4})?`, `\p{Lu}\p{Ll}+`, named groups, and a repeated group whose content has one fixed length, such as the thousands groups in `\d{1,3}(,\d{3})*`. As a backstop that does not depend on the screen, text checked against a pattern is limited to 256 characters (`maxLength` is cut to that while a pattern is set), and longer text is refused with `Must be at most 256 characters` before the pattern is tried, in the editor and for pasted cells alike.

Bad editor JSON never fails: unknown kinds and keys of the wrong type are ignored or clamped with one console warning each.

### Starting, committing, cancelling

| Input | Action |
| --- | --- |
| Enter on a cell | Edit, with the value selected |
| F2 | Edit, with the caret at the end |
| A printable key | Edit, replacing the value with that character (a `select` editor picks the first choice starting with it; date and checkbox editors keep their value) |
| Backspace | Edit, starting empty (a checkbox keeps its value) |
| Delete | Clear the cell, or every cell of the selected ranges, without opening an editor (see [Delete](#delete)) |
| Double click | Edit |
| Enter in the editor | Commit and move one row down (Shift+Enter: up) |
| Shift+Enter or Alt+Enter in a `textarea` editor | A new line. Enter alone commits and moves one row down; ArrowUp and ArrowDown move the caret |
| Tab / Shift+Tab in the editor | Commit and edit the next / previous editable cell, continuing in the next / previous row (read-only cells and up to 100 fully read-only rows are skipped). From the last editable cell the editor closes and focus stays on the cell, so the next Tab leaves the grid. |
| Escape | Discard the change |
| Focus leaves the editor (click elsewhere, `blur`) | Commit. Focus is not taken back. |
| Pressing another cell or a header | Commit, then the press does what it always does |
| Ctrl/⌘+Z, Ctrl/⌘+Y or Ctrl/⌘+Shift+Z on a cell | Undo, redo (see [Undo and redo](#undo-and-redo)) |

There is one editor per grid: an element with `part="editor"` that is placed inside the cell being edited and holds one `<input>` or `<select>` (`part="editor-input"`, named after the column header). There is never one control per cell. While it is open, every other key belongs to the control (arrows move the caret, Space toggles the checkbox, Ctrl+Z undoes typing). After Enter or Escape, focus is back on a cell.

An editor that was not changed commits nothing: no event, no validation.

Scrolling: the editor stays open and keeps its text while its row is scrolled out of the rendered window; the row stays in the DOM, as it does for the focused cell, and the editor is in place when it scrolls back. Scrolling never commits or cancels. The next key typed into the editor first scrolls its row back into view.

### Validation

A value that breaks a rule, cannot be read as the editor's type, or cannot be stored (see below) is not committed. The editor stays open with `aria-invalid="true"`, the reason is shown under the cell (`part="editor-message"`, referenced by `aria-describedby`) and announced through the grid's live region, together with the hint that Escape discards the change. Typing clears the message. While the value is invalid, Enter, Tab and pressing other cells keep the editor open; if focus leaves the grid, the editor stays open and takes focus again when focus returns to its cell. A date of which only some parts were typed is refused with `Enter a complete date` instead of being read as empty. A control whose editor is `required` carries `aria-required="true"`. Messages are English.

### Who writes the data

Committing an editor dispatches `ae-grid-cell-edit` with `{ rowId, rowIndex, columnId, oldValue, newValue, source: 'user' }`. `newValue` is already validated and in the form described above. The event is cancelable.

- `editMode="request"` (default): the grid writes nothing. The cell keeps showing your data. Apply the change yourself: call `grid.applyEdits([{ rowId, columnId, value: newValue }])`, or update your data and assign `data` again. When the listener assigns `data`, the grid waits until it has sorted and filtered the new data, finds the cell the key leads to again by its row id (Enter: the row that was below; Tab: the next editable cell), and only then moves the focus there; `await grid.whenIdle()` covers it. Set `rowId` for this, since without it a row is identified by its index in `data`.
- `editMode="apply"`: unless you call `preventDefault()`, the grid writes `newValue` into `data` in place, exactly as `applyEdits()` would.

The same switch decides who writes a [paste](#paste) and a [Delete](#delete).

What a write does, and nothing else:

| `data` | Written |
| --- | --- |
| Row objects | `row[field] = value` on your object, for the column's `field`. For a dotted field (`"address.city"`) the value is assigned at the end of the path; objects missing on the way are created as `{}`. |
| Columnar, plain array | `data.columns[field][i] = value`, `i` being the row's index. |
| Columnar, `Float32Array` / `Float64Array` | The same assignment with a number: dates as epoch milliseconds, booleans as 1 or 0. An empty value is written as `NaN`. |
| Columnar, integer typed arrays | The same, and only whole numbers inside the array's range. There is no way to store "empty": an emptied editor reports `A value is required`. |
| Columnar, `BigInt64Array` / `BigUint64Array` | The same with a `bigint`. |

The array, the row objects and `grid.data` stay the same objects; no other row or field is touched and nothing is copied. A write is refused (and reported, see below) when the row is not an object or is frozen, a value on a dotted path is not an object, a path segment is `__proto__`, `constructor` or `prototype`, or the column's field is the `rowId` field, which is never editable.

### Changing cells from code

```js
const { applied, rejected } = grid.applyEdits([
  { rowId: 17, columnId: 'total', value: 99.5 },
  { rowId: 18, columnId: 'status', value: 'shipped' },
]);
```

`applyEdits()` writes each value as given (`undefined` as `null`; in a column of big integers in the kind the column holds, see [Big integers](#big-integers-in-editors)), as described in the table above, in both edit modes, whatever the column's `editable`, read-only fields and editor rules say: it is your code's write. It dispatches no `ae-grid-cell-edit`, so calling it from that event's listener cannot loop. Edits whose value equals the current one (or are both empty) are skipped. `applied` is the number of cells that changed. `rejected` lists up to 1,000 edits that were not written, each `{ rowId, columnId, reason }` with `reason` one of `unknown-row`, `unknown-column`, `not-writable` (see above) and `invalid-value` (the value cannot be stored there, for example text in a typed array). One call takes at most 100,000 edits and is one undo step. It works once the grid has rendered. Before the grid has rendered for the first time (`await grid.whenIdle()` after adding it to the document) `applyEdits()`, `undo()` and `redo()` change nothing.

Called before the grid has rendered for the first time (right after `data` was assigned, for example), `applyEdits()` cannot reach the data yet: the call is queued and carried out with the first render, in order, each call as its own undo step. Such a call returns `{ applied: 0, rejected: [] }`; `await grid.whenIdle()` first if you need the result.

### Undo and redo

Ctrl/⌘+Z on a cell, or `grid.undo()`, reverts the latest write the grid made: one committed edit, one paste or one Delete in `apply` mode, or one whole `applyEdits()` call. Ctrl/⌘+Y, Ctrl/⌘+Shift+Z or `grid.redo()` repeats it. Each cell about to change dispatches a cancelable `ae-grid-cell-edit` with `source: 'undo'` or `'redo'` (`oldValue` is the current value); cells whose event is canceled are left alone. With the keyboard, focus moves to the first changed cell when it is in the view, and the result is announced. A step that changed many cells (a paste, a Delete over a range, an `applyEdits()` call) is undone or redone as a whole, and fires one `ae-grid-cell-edit` per cell.

The history holds the last 100 steps and at most 200,000 cell changes. It is cleared when `data` or `rowId` is assigned, and a new write clears what could be redone. In `request` mode, edits you apply with `applyEdits()` from the event listener are undoable in the same way; the listener is called again for the undo, and its `applyEdits()` call is then recognized as part of that undo. Inside an open editor, Ctrl+Z is the text field's own undo.

### Delete

Delete on a cell empties it; with cell ranges selected it empties every cell of the ranges. It acts only on cells the user may edit, and it is an edit like any other:

- Each cell to be emptied dispatches a cancelable `ae-grid-cell-edit` with `source: 'user'` and the empty value as `newValue` (`''` for a text editor, otherwise `null`; `NaN` is what a floating-point typed array stores).
- In `editMode="apply"` the cells whose event was not canceled are written as **one undo step**, and the number is announced. In `editMode="request"` nothing is written; apply the events yourself.
- A cell that may not be empty keeps its value, and that is announced ("3 cells cleared; 1 must have a value"): an editor with `required: true`, or a cell of an integer typed array. A checkbox (`boolean` editor) has no empty state and keeps its value too. Read-only cells, cells that are already empty, group rows and the total row are skipped without an event.
- At most 100,000 cells are cleared at once; a larger selection is left alone, and that is announced.

Backspace is different: it opens the editor on the active cell, empty, and nothing changes until that editor is committed. A grid without editable columns does not handle Delete at all.

### After an edit: sorting, filtering and grouping

Right after a write, the grid brings its sort and filter keys up to date for the written cells (also the copies its Worker holds), in time proportional to the number of cells (exact ranks and masks of a column with integers beyond 2^53 are rebuilt instead). If the current sort, a column filter or the quick filter reads the edited column, the view is recomputed immediately: the row moves to its sorted position, or leaves the view when it no longer passes the filters. Below 50,000 rows that happens in the grid's next update (a microtask later), above when the Worker answers; `await grid.whenIdle()` covers both. The active cell stays on its row. An editor that is open on that row (after Tab) moves with it and is scrolled into view; if the row leaves the view, that editor closes without committing and says so.

The same holds for [grouping](#grouping-and-aggregation): an edit to a column with an `aggregate` recomputes the aggregates of its groups and the grand total, and an edit to a grouped column moves the row to the group of its new value (creating or removing groups as needed). With [tree data](#tree-data), an edit to the parent field moves the row and its descendants.

Edits to columns the view does not read recompute nothing. `grid.view` is not changed by editing. Copy and export read the data as it is, so they include every edit.

### Read-only cells

A cell can be edited by the user when all of these hold: its column has `editable: true`; the row's `readOnlyField` value (the grid property) is not `true`; the row's value of the column's own `readOnlyField` is not `true`; and the column's field is not the `rowId` field. `true`, `1` and `'true'` count as true.

```js
grid.readOnlyField = 'locked';                       // rows with locked: true are read-only
{ id: 'price', editable: true, readOnlyField: 'priceFixed' } // one cell per row
```

In a grid with at least one visible editable column, every data cell that cannot be edited has `aria-readonly="true"`, as the ARIA grid pattern asks; editable cells have no `aria-readonly`. A grid without editable columns has none at all.

## Localisation

Every text the grid shows or announces comes from one table: menu items, filter panels and the filter row, validation messages, tooltips of controls, status texts and what the live region says. `grid.messages` overrides entries of it:

```js
grid.locale = 'de';
grid.messages = {
  empty: 'Keine Zeilen',
  menuSortAscending: 'Aufsteigend sortieren',
  rowsShown: '{count} von {total} Zeilen',
  nRows: '{count} Zeilen',
  'nRows#one': '{count} Zeile',
};
```

- **It is data.** An object of strings by message key; no functions and no markup (text is always set as text). Unknown keys, values that are not strings and anything that is not a plain object are ignored with a console warning; text longer than 500 characters is cut. Reading `grid.messages` returns a copy of the overrides in effect; assigning `{}` returns to the defaults.
- **Keys** are listed below and, with their default English texts, in the frozen object `AeGrid.defaultMessages`. Start a translation from a copy of it.
- **Placeholders** are `{name}` and are replaced by the values named in the default text of the same key (`{count}`, `{column}`, …). A placeholder the message has no value for is left as written. Numbers arrive formatted the way the default shows them (grouped for `grid.locale` where the default groups them).
- **Plural forms.** A message that counts can have variants keyed `key#one`, `key#few`, `key#many`, `key#zero`, `key#two` (the categories of `Intl.PluralRules` for `grid.locale`); the plain key is used when the category has no variant. Overriding a plain key also replaces the default's own `#one` variant.
- Column headers, group headers, cell values and `editor.patternMessage` are your data and are shown as given. Booleans, numbers and dates are formatted by `format` and `locale`.
- Assigning `messages` repaints the grid and rebuilds the header controls; popups that are open keep their texts until they are opened again.

**Right to left.** Set `dir="rtl"` on the grid or an ancestor. Everything is laid out with logical properties: `pin: 'left'` is the inline start (the right edge in a right-to-left grid) and `pin: 'right'` the inline end, and the menu items "Pin left" / "Pin right" mean the same (rename them with `menuPinLeft` / `menuPinRight`, for example to "Pin at start"). ArrowLeft moves to the next column and ArrowRight to the previous one, as the APG grid pattern prescribes; Home and End stay first and last column. Horizontal scroll positions are zero or negative in a right-to-left container (`scrollElement.scrollLeft`), which the grid accounts for; `scrollToColumn` and the keyboard are the portable way to move.

<details>
<summary>All message keys and their default texts</summary>

| Key | Default text |
| --- | --- |
| **Core** | |
| `empty` | `No rows to show` |
| `loading` | `Loading…` |
| `selectAllRows` | `Select all rows` |
| `selectRow` | `Select row` |
| `rowSelection` | `Row selection` |
| `sortedBy` | `Sorted by {columns}` |
| `sortAscending` | `{column} ascending` |
| `sortDescending` | `{column} descending` |
| `listJoin` | `, then ` |
| `sortCleared` | `Sorting cleared` |
| `rowsShown` | `{count} of {total} rows shown` |
| `nRows` | `{count} rows` |
| `nRows#one` | `{count} row` |
| `nColumns` | `{count} columns` |
| `nColumns#one` | `{count} column` |
| `nCells` | `{count} cells` |
| `nCells#one` | `{count} cell` |
| **Busy indicator** | |
| `working` | `Working…` |
| `workingAnnounce` | `Working, please wait` |
| **Column menu** | |
| `menuSortAscending` | `Sort ascending` |
| `menuSortDescending` | `Sort descending` |
| `menuClearSort` | `Clear sort` |
| `menuFilter` | `Filter…` |
| `menuClearFilter` | `Clear filter` |
| `menuPinLeft` | `Pin left` |
| `menuPinRight` | `Pin right` |
| `menuUnpin` | `Unpin` |
| `menuGroup` | `Group by this column` |
| `menuUngroup` | `Ungroup` |
| `menuAutoSize` | `Auto-size this column` |
| `menuAutoSizeAll` | `Auto-size all columns` |
| `menuHide` | `Hide column` |
| `menuChoose` | `Choose columns…` |
| `menuReset` | `Reset columns` |
| `columnMenuLabel` | `{column} column menu` |
| `groupedBy` | `Grouped by {column}` |
| `ungroupedBy` | `No longer grouped by {column}` |
| `columnPinnedLeft` | `{column} pinned left` |
| `columnPinnedRight` | `{column} pinned right` |
| `columnUnpinned` | `{column} unpinned` |
| `columnHidden` | `{column} hidden` |
| `columnShown` | `{column} shown` |
| `columnsHidden` | `{count} columns hidden` |
| `columnsShown` | `{count} columns shown` |
| `columnsReset` | `Columns reset` |
| `lastColumn` | `The last visible column cannot be hidden` |
| `columnMoved` | `{column} moved to position {position} of {count}` |
| `columnAlreadyFirst` | `{column} is already first` |
| `columnAlreadyLast` | `{column} is already last` |
| `chooserTitle` | `Columns` |
| `chooserLabel` | `Choose columns` |
| `chooserSearch` | `Search columns` |
| `chooserShowAll` | `Show all` |
| `chooserShowAllResults` | `Show all search results` |
| `chooserCount` | `{count} of {total} columns shown` |
| `chooserGroup` | `group` |
| `close` | `Close` |
| `clear` | `Clear` |
| **Filter panel and filter row** | |
| `filterTitle` | `Filter: {column}` |
| `filterRowLabel` | `Filter {column}` |
| `filterRowSummaryLabel` | `{label}: {summary}` |
| `filtered` | `Filtered: {description}` |
| `filterBy` | `Filter by` |
| `filterModeCondition` | `Condition` |
| `filterModeValues` | `Values` |
| `filterCondition` | `Condition` |
| `filterValue` | `Value` |
| `filterFrom` | `From` |
| `filterTo` | `To` |
| `filterMatchCase` | `Match case` |
| `filterSearchValues` | `Search values` |
| `filterSelectAll` | `Select all` |
| `filterSelectAllResults` | `Select all search results` |
| `filterValuesLabel` | `Values` |
| `filterLoadingValues` | `Loading values…` |
| `filterValuesGone` | `The values are not available because the data changed.` |
| `filterTooMany` | `Too many values: the {listed} most frequent of {distinct} are listed. Only checked values are kept.` |
| `filterBlanks` | `(Blanks)` |
| `filterAll` | `All` |
| `filterNumberHint` | `A number, or > 5, >= 5, < 5, <= 5, != 5, 1..5` |
| `filterIsInvalid` | `not a valid filter, so no rows match` |
| `filterIsValues` | `{count} values selected` |
| `filterIsValues#one` | `one value selected` |
| `filterIsContains` | `contains "{value}"` |
| `filterIsNotContains` | `does not contain "{value}"` |
| `filterIsEquals` | `equals "{value}"` |
| `filterIsNotEquals` | `does not equal "{value}"` |
| `filterIsStartsWith` | `starts with "{value}"` |
| `filterIsEndsWith` | `ends with "{value}"` |
| `filterIsBlank` | `is blank` |
| `filterIsNotBlank` | `is not blank` |
| `filterIsNumEquals` | `= {value}` |
| `filterIsNumNotEquals` | `≠ {value}` |
| `filterIsLt` | `< {value}` |
| `filterIsLte` | `≤ {value}` |
| `filterIsGt` | `> {value}` |
| `filterIsGte` | `≥ {value}` |
| `filterIsBetween` | `between {value} and {valueTo}` |
| `filterIsTop` | `top {value}` |
| `filterIsBottom` | `bottom {value}` |
| `filterIsOn` | `on {value}` |
| `filterIsNotOn` | `not on {value}` |
| `filterIsBefore` | `before {value}` |
| `filterIsAfter` | `after {value}` |
| `opContains` | `Contains` |
| `opNotContains` | `Does not contain` |
| `opEquals` | `Equals` |
| `opNotEquals` | `Does not equal` |
| `opStartsWith` | `Starts with` |
| `opEndsWith` | `Ends with` |
| `opBlank` | `Is blank` |
| `opNotBlank` | `Is not blank` |
| `opLt` | `Less than` |
| `opLte` | `Less than or equal to` |
| `opGt` | `Greater than` |
| `opGte` | `Greater than or equal to` |
| `opBetween` | `Between` |
| `opTop` | `Top (largest values)` |
| `opBottom` | `Bottom (smallest values)` |
| `opOn` | `On` |
| `opNotOn` | `Not on` |
| `opBefore` | `Before` |
| `opAfter` | `After` |
| **Grouping** | |
| `total` | `Total` |
| `groupEmpty` | `(empty)` |
| `groupLabel` | `{column}: {value}` |
| `groupCount` | `({count})` |
| `aggregateLabel` | `{column} {aggregate}: ` |
| `aggSum` | `sum` |
| `aggAvg` | `average` |
| `aggMin` | `minimum` |
| `aggMax` | `maximum` |
| `aggCount` | `count` |
| `aggCountDistinct` | `distinct count` |
| `aggFirst` | `first` |
| `aggLast` | `last` |
| `groupedByLevels` | `Grouped by {columns}` |
| `groupingCleared` | `Grouping cleared` |
| `allGroupsExpanded` | `All groups expanded` |
| `allGroupsCollapsed` | `All groups collapsed` |
| `allRowsExpanded` | `All rows expanded` |
| `allRowsCollapsed` | `All rows collapsed` |
| **Ranges, clipboard, export** | |
| `selectionCleared` | `Selection cleared` |
| `rangeSelected` | `{rows} by {columns} selected` |
| `copied` | `Copied {rows} and {columns}` |
| `copyFailed` | `Copy failed: the browser did not allow access to the clipboard` |
| `copyTruncated` | `Copied the first {count} rows; the selection is too large to copy whole` |
| `copying` | `Copying {count} rows…` |
| `pasteLimited` | `Paste was limited to {count} cells` |
| `pasted` | `{cells} pasted` |
| `pastedSkipped` | `{cells} pasted; {count} could not be changed` |
| `pasteRejected` | `{count} pasted values do not fit the column and were skipped` |
| `pasteRejected#one` | `{count} pasted value does not fit the column and was skipped` |
| `exported` | `Exported {count} rows to {format}` |
| `exported#one` | `Exported {count} row to {format}` |
| `exportTruncated` | `Exported the first {count} rows to {format}; the rest did not fit` |
| **Editing** | |
| `editDateIncomplete` | `Enter a complete date` |
| `editRequired` | `A value is required` |
| `editNotAChoice` | `Not one of the choices` |
| `editNotStored` | `The value could not be stored` |
| `editCannotStore` | `This value cannot be stored` |
| `editNumber` | `Enter a number` |
| `editWholeNumber` | `Enter a whole number` |
| `editDate` | `Enter a date` |
| `editMin` | `Must be at least {min}` |
| `editMax` | `Must be at most {max}` |
| `editStep` | `Must be a multiple of {step}` |
| `editDateMin` | `Must be {min} or later` |
| `editDateMax` | `Must be {max} or earlier` |
| `editMaxLength` | `Must be at most {max} characters` |
| `editPattern` | `Does not match the required format` |
| `editTooManyToClear` | `Too many cells are selected to clear at once; the limit is {max}` |
| `editReadOnly` | `The cell is read-only` |
| `editInvalid` | `{column}: {message}. Press Escape to discard the change.` |
| `editNotChanged` | `{column}: the value could not be changed` |
| `editAbandoned` | `{column}: editing ended because the cell is no longer shown` |
| `editUndo` | `Undo: {cells} restored` |
| `editRedo` | `Redo: {cells} changed` |
| `editCleared` | `{cells} cleared` |
| `editClearedRefused` | `{cells} cleared; {count} must have a value` |
| **Column groups** | |
| `columnGroupCollapsed` | `{group} collapsed, {shown} of {count} columns shown` |
| `columnGroupExpanded` | `{group} expanded` |
| **Row features** | |
| `rowNumberHeader` | `#` |
| `rowNumberLabel` | `Row number` |
| `rowDragHeader` | `↕` |
| `rowDragLabel` | `Move row` |
| `rowDragHandle` | `Move row {row}` |
| `rowMoved` | `Row moved to position {position} of {count}` |
| `rowMoveRequested` | `Requested to move row to position {position} of {count}` |
| `rowMoveBlocked` | `Rows cannot be moved while the grid is sorted, filtered or grouped` |
| `rowMoveFirst` | `The row is already first` |
| `rowMoveLast` | `The row is already last` |
| `tonePositive` | `positive` |
| `toneNegative` | `negative` |
| `toneWarning` | `warning` |
| `toneInfo` | `information` |
| `toneMuted` | `muted` |
| **Touch** | |
| `touchSelectionStarted` | `Selection started; drag to extend` |
| **Filter panel: two conditions and search** | |
| `filterNoSecond` | `No second condition` |
| `filterSecondCondition` | `Second condition` |
| `filterCombine` | `Combine conditions` |
| `filterAnd` | `And` |
| `filterOr` | `Or` |
| `filterJoinAnd` | ` and ` |
| `filterJoinOr` | ` or ` |
| `filterSearchAll` | `Search all values` |
| `filterSearchMore` | `{listed} of {distinct} matching values are listed; {more} more match. Type more to narrow the search.` |
| `filterSearchMorePartial` | `{listed} matching values are listed and more match. Type more to narrow the search.` |
| `filterTooManyPartial` | `Too many values: {listed} are listed. Only checked values are kept.` |
| **Pivot** | |
| `pivotValue` | `{column} ({aggregate})` |
| `pivotTruncated` | `Pivot shows the first {shown} of {total} value columns.` |
| `pivotShown` | `Pivot: {rows} rows, {columns} value columns` |
| `pivotCleared` | `Pivot cleared` |
| **Status bar** | |
| `statusRows` | `Rows` |
| `statusLoaded` | `Loaded` |
| `statusFiltered` | `Filtered` |
| `statusSelected` | `Selected` |
| `statusCount` | `Count` |
| `statusSum` | `Sum` |
| `statusAvg` | `Average` |
| `statusMin` | `Min` |
| `statusMax` | `Max` |
| `statusTruncatedLabel` | `Of the first` |
| `statusTruncatedValue` | `{cells} cells` |
| `statusPartialLabel` | `Of` |
| `statusPartialValue` | `the loaded rows` |
| `statusAnnounce` | `Selected numbers: count {count}, sum {sum}, average {avg}, minimum {min}, maximum {max}` |
| `statusAnnounceTruncated` | `{text}, of the first {cells} cells` |
| `statusAnnouncePartial` | `{text}, of the loaded rows` |
| **Server-side rows** | |
| `remoteLoading` | `Loading rows` |
| `remoteLoaded` | `Rows loaded` |
| `remoteFailed` | `Rows {from} to {to} could not be loaded` |
| `remoteError` | `These rows could not be loaded.` |
| `remoteErrorWith` | `These rows could not be loaded: {message}` |
| `remoteRetry` | `Retry` |
| `remoteTimeout` | `The server did not answer in time` |
| `remoteNoRows` | `The answer held no rows.` |
| **Master/detail** | |
| `detailLabel` | `Details` |
| `detailShown` | `Details shown` |
| `detailHidden` | `Details hidden` |
| **Cut** | |
| `cutTooMany` | `Too many cells are selected to cut at once; the limit is {limit}` |
| `cutFailed` | `Cut failed: the browser did not allow access to the clipboard; nothing was cleared` |
| `cutChanged` | `Copied; the selection changed meanwhile, so nothing was cleared` |
| `cutDone` | `Cut {cells}` |
| `cutRequested` | `Copied {cells}; {count} changes requested` |
| `cutRequested#one` | `Copied {cells}; {count} change requested` |
| `cutReadOnly` | `{text}; {count} cannot be edited and were left` |
| `cutReadOnly#one` | `{text}; {count} cannot be edited and was left` |
| `cutRequired` | `{text}; {count} must have a value` |
| **Aggregate chooser** | |
| `menuAggregate` | `Aggregate` |
| `menuAggSum` | `Sum` |
| `menuAggAvg` | `Average` |
| `menuAggMin` | `Minimum` |
| `menuAggMax` | `Maximum` |
| `menuAggCount` | `Count` |
| `menuAggCountDistinct` | `Distinct count` |
| `menuAggNone` | `None` |
| `aggregateChosen` | `{column}: {aggregate}` |
| `aggregateNone` | `{column}: no aggregate` |
| **Other** | |
| `groupEmptyText` | `(empty text)` |
| `editInexact` | `This whole number is too large to be stored exactly here` |
| `editMaxDigits` | `Enter at most {max} digits` |
| `rowMoveBlockedPivot` | `The rows of a pivot cannot be moved` |
| `rowMoveBlockedRemote` | `Rows cannot be moved while the server decides their order` |

</details>

## Touch

A finger scrolls the grid, and a tap makes a cell active (and selects its row, as a click does). Beyond that:

| Gesture | Effect |
| --- | --- |
| Long press on a data cell (about half a second), then drag | Starts a cell range at that cell, announces "Selection started; drag to extend", and extends the range to the cell under the finger. Held near an edge, the grid scrolls. Needs `cellSelection="range"`. |
| Drag a range handle | After touch input the last range has a handle at its first and last corner (`part="range-handle"`, a 44 px target). Dragging one moves that corner; the opposite corner stays. A mouse press removes the handles. |
| Drag a resize handle | Resizes the column, as with a mouse. |
| Long press on a column header, then drag | Moves the column (a drag that starts at once pans the columns instead). |
| Long press on a column header, then lift | Opens the column menu, like a right click. |
| Drag a row handle (`rowDrag`) | Moves the row, see [Moving rows](#moving-rows). |

Under a coarse pointer (`@media (pointer: coarse)`) the header controls grow to at least 24 × 24 CSS pixels: the resize handle is 24 px wide and has room of its own beside the menu button, which is 28 px.

Handles are not exposed to assistive technology; with a screen reader or a keyboard, ranges are extended with Shift+arrow keys. While a finger drags a range, a column or a row, the grid cancels `touchmove` so the page does not pan; at all other times it does not interfere with scrolling.

**Forced colors (Windows high contrast).** States that are tints elsewhere are drawn with system colors: the active cell, selected rows, cell ranges and the open editor have a 2 px `Highlight` outline or border (an invalid editor a double one), checked boxes are `Highlight`/`HighlightText`, and drop indicators, range handles and drag handles keep a visible system color. Conditional tones keep their mark in front of the value; the tint is gone.

## Keyboard

The grid is a single tab stop: the active cell has `tabindex="0"`, every other cell `-1`, and DOM focus is on the cell itself. (Open [details](#masterdetail) add one tab stop each.) The active row is kept in the DOM while it is scrolled out of the window, so focus is never lost; the next key continues from that cell and scrolls it back into view.

| Key | Action |
| --- | --- |
| Arrow keys | Move one cell. ArrowUp from the first row enters the header row; ArrowDown from a header enters the first row. With header rows above the column headers (column groups, or the keys of a pivot), ArrowUp on a column header moves the focus to the group cell above it; see [Column groups](#column-groups) for the keys there. |
| Home / End | First / last cell of the row |
| Ctrl+Home / Ctrl+End | First cell of the first row / last cell of the last row |
| PageUp / PageDown | Move by one page of rows |
| Enter or Space on a header | Cycle the column's sort; with Shift (or Ctrl/⌘) add it as a further sort key |
| ArrowUp on a column header under a column group | Move to the group's header cell; ArrowUp again to its parent group. ArrowDown returns to the same column. |
| ArrowLeft / ArrowRight, Home / End on a group header cell | Move along that header row |
| Enter or Space on a collapsible group header cell | Collapse or expand the column group |
| Alt+ArrowRight / Alt+ArrowLeft on a header | Resize the column by 16 px |
| Alt+ArrowDown, Shift+F10 or ContextMenu on a header | Open the [column menu](#column-menu) |
| Alt+ArrowUp / Alt+ArrowDown on a data row (`rowDrag`) | Move the row up or down by one, see [Moving rows](#moving-rows) |
| F2 on a header | Move into the column's filter: the filter row control, or the filter panel |
| Ctrl/⌘+Shift+ArrowLeft / ArrowRight on a header | Move the column one place within its pinned region |
| Escape in a menu, panel or filter control | Close it and return to the header cell |
| Space | Toggle selection of the row (when selection is enabled) |
| Shift+Space | Select the range from the last toggled row (`multiple`) |
| Ctrl/⌘+A | Select all cells as a range; with `multiple` row selection also all rows |
| Shift+Arrow keys, Shift+Home/End, Shift+PageUp/PageDown | Extend a cell range from the active cell (add Ctrl/⌘ to go to the edge) |
| Escape | Clear the cell ranges (an open popup, editor or cell tooltip takes Escape first) |
| Ctrl/⌘+C | Copy the ranges, or the active cell |
| Ctrl/⌘+X | Cut: copy the ranges (or the active cell), then empty the cells that can be edited. See [Cut](#cut). |
| Ctrl/⌘+V | Paste at the range or the active cell (fires `ae-grid-paste`; written by the grid with `editMode="apply"`) |
| Space or Enter on the header checkbox cell | Select or clear all rows (`multiple`) |
| ArrowRight on a group row | Expand the group; when it is expanded, move to its first child row |
| ArrowLeft on a group row | Collapse the group; when it is collapsed, move to its parent group row |
| Enter or Space on a group row | Expand or collapse the group |
| ArrowLeft on the first cell of a row inside a group | Move to the row's group row |
| ArrowRight on the tree cell of a closed tree row | Expand the row (otherwise it moves one cell, as usual) |
| ArrowLeft on the tree cell of a tree row | Collapse the row; when it is closed or has no children and the cell is the first, move to the parent row |
| Enter on the tree cell of a tree row with children | Expand or collapse the row (also Space when selection is off) |
| Enter, F2, a printable key or Backspace on an editable cell | Open the editor (see [Editing](#starting-committing-cancelling)) |
| Delete on a cell of an editable grid | Clear the cell, or the selected ranges (see [Delete](#delete)) |
| Ctrl/⌘+Z; Ctrl/⌘+Y or Ctrl/⌘+Shift+Z | Undo; redo writes the grid made |
| Tab / Shift+Tab | Leave the grid (inside an editor: commit and edit the next / previous editable cell) |

The range keys are described under [Cell ranges](#cell-ranges); with `cell-selection="none"` the grid leaves Shift+Arrow alone. In right-to-left layouts ArrowLeft and ArrowRight follow the visual direction, and pinned `left`/`right` mean inline start/end.

When several features could take a key, the more specific one wins:

- A group row (and the tree cell of a tree row with children) keeps Enter, Space, ArrowLeft and ArrowRight. No key starts an edit on a group row; on a tree cell F2 and typing do. The arrow that leads from the first cell of a row to its group row or parent row is navigation, and clears the cell ranges like any other plain navigation key.
- On a data cell, Enter, F2, Backspace, Delete and printable keys belong to editing when the grid has editable columns; Shift with the navigation keys, Ctrl/⌘+A and Escape belong to the cell ranges; plain navigation keys move the active cell.
- On a header cell, no key starts an edit: Enter and Space sort, F2 goes to the column's filter, and the column menu has its own chords.
- While a cell editor, a filter input or a popup has focus, every key and every clipboard event is that control's. Escape closes it first; the next Escape clears the cell ranges.

A group row and the total row are one cell that spans all columns; ArrowUp/ArrowDown, Home/End, PageUp/PageDown and Ctrl+Home/Ctrl+End move through them like through any other row. When a group closes over the focused row, focus moves to that group row.

Master/detail: Enter or Space on a row's toggle cell opens or closes its detail, F2 there moves focus into the detail, Escape or F6 inside it moves focus back to the toggle cell. Pinned rows: the arrow keys cross from the header and from the first and last row into the bands and back (see [Pinned rows](#pinned-rows)). Server-side rows: Enter or Space on a row that failed to load asks for it again.

When focus enters the grid (Tab, or `grid.focus()`), the active cell is scrolled into view.

Pointer: pressing a cell makes it active and focuses it; dragging across cells selects a range; clicking a header sorts; dragging the handle at the end of a header resizes the column; dragging a header moves the column; the button in a header (or a right click on it) opens the column menu; double-clicking an editable cell opens its editor.

Starting an edit by composing text with an input method on a cell is not supported; open the editor with Enter or F2 first.

## Events

All events bubble and are composed. They report every effective change; `detail.source` is `'user'` for interaction and `'api'` for properties and methods, so a controlled wrapper can ignore its own writes. Assigning a value equal to the current one fires nothing.

| Event | `detail` | When |
| --- | --- | --- |
| `ae-grid-sort` | `{ sort, rowCount, source }` | The sort changed and has been applied. `rowCount` is the number of filtered data rows. |
| `ae-grid-filter` | `{ filters, quickFilter, rowCount, totalRowCount, source }` | Filters or the quick filter changed and have been applied. `rowCount` is the number of data rows that pass (`filteredRowCount`). |
| `ae-grid-select` | `{ rowId, selected, selectedCount, source }` | The selection changed. `rowId` is `null` for changes of several rows; read `selectedRowIds` for the list. |
| `ae-grid-cell-focus` | `{ rowIndex, rowId, columnId, columnIndex, value }` | The active cell changed. `rowIndex` `-1` (with `rowId` `null`, `value` `undefined`) is the row of column headers; `columnIndex` is one-based. While a header group cell above the column headers has the focus, the active cell stays the column header the focus came from and no event fires. |
| `ae-grid-cell-click` | `{ rowIndex, rowId, columnId, value }` | A body cell was clicked. |
| `ae-grid-column-resize` | `{ columnId, width, source }` | A column was resized: once at the end of a drag, per keyboard step or `setColumnWidth` call, and once per column that auto-sizing changed. |
| `ae-grid-column-move` | `{ columnId, fromIndex, toIndex, columnOrder, source }` | A column moved. Indices are positions in `view.columnOrder`. |
| `ae-grid-column-visibility` | `{ columnId, visible, hidden, source }` | A column was shown or hidden; `hidden` lists all hidden ids. One event per column. |
| `ae-grid-column-pin` | `{ columnId, pin, pinned, source }` | A column was pinned (`'left'`, `'right'`) or unpinned (`null`); `pinned` is `{ left, right }`. |
| `ae-grid-view-change` | `{ view, reason, source }` | Any part of `view` changed. `reason` is `'sort'`, `'filter'`, `'column-resize'`, `'column-state'` (order, visibility, pins, auto-size, reset), `'group'` (`group` or `grandTotal`), `'expand'`, `'aggregate'` (`aggregates`), `'pivot'`, `'column-groups'` (a column group was collapsed or expanded), `'detail'`, `'pinned-rows'` or `'view'` (assignment of `view`). |
| `ae-grid-pivot` | `{ pivot, rowCount, columnCount, totalColumnCount, truncated, source }` | A pivot was computed and is on display, or pivot mode ended (`pivot: null`). `columnCount` is the number of generated value and total columns, `totalColumnCount` what there would be without `maxColumns`. |
| `ae-grid-status-change` | `{ rowCount, filteredRowCount, selectedCount, range }` | With `statusBar`: the row counts or the numbers of the selected cells changed (`range` is `null` without selected cells). |
| `ae-grid-group` | `{ group, rowCount, source }` | The group levels changed and have been applied. `rowCount` is the number of rows on display. |
| `ae-grid-expand` | `{ rowIndex, path, expanded, rowCount, source }` | A group was expanded or collapsed (`rowIndex`: its display position, `path`: its key path), or all groups were (`rowIndex` `-1`, `path` `null`). `rowCount` is the number of rows on display afterwards. |
| `ae-grid-tree-issues` | `{ missingParent, selfParent, cycle }`, each `{ count, rowIds }` | Tree data: parent links were repaired, or the repairs changed (see [Tree data](#tree-data)). `rowIds` holds at most 100 ids per kind. |
| `ae-grid-render` | `{ firstRow, lastRow, rowCount }` | The rendered window or its content changed (`firstRow`/`lastRow` are `-1` with no rows). Fires often while scrolling. |
| `ae-grid-range-change` | `{ ranges, cellCount, source }` | The cell ranges, or the number of cells in them, changed. Fires for every cell a drag crosses. `source` is `'api'` also when a new view or column layout cut or dropped a range or changed its `cellCount`. |
| `ae-grid-copy` | `{ rowCount, columnCount, cellCount, written, truncated, source }` | A copy finished. `written` is `false` when the browser refused the clipboard. |
| `ae-grid-cut` | `{ rowCount, columnCount, cellCount, written, truncated, cleared, requested, readOnly, required, source }` | A cut finished: what was copied (as in `ae-grid-copy`, which fires too) and what became of the cells. See [Cut](#cut). |
| `ae-grid-paste` | `{ changes, rejected, range, truncated, source }` | Text was pasted. **Cancelable.** With `editMode="request"` the grid does not apply the changes; with `"apply"` it writes them after the event unless a listener called `preventDefault()`, and adds `applied` (see [Paste](#paste)). |
| `ae-grid-export` | `{ format, rowCount, columnCount, size, truncated }` | `exportCsv()` or `exportXlsx()` finished. |
| `ae-grid-export-progress` | `{ operation, rowsDone, rowCount }` | Progress of an export or a large copy (`operation` is `'csv'`, `'xlsx'` or `'copy'`), about ten times a second. |
| `ae-grid-cell-edit` | `{ rowId, rowIndex, columnId, oldValue, newValue, source }` | A cell value is about to change: an editor was committed or a cell is cleared with Delete (`source: 'user'`), or a write is being undone or redone (`'undo'`, `'redo'`). Cancelable; see [Who writes the data](#who-writes-the-data). `rowIndex` is the row's position in the view, `-1` when it is filtered out. `applyEdits()` and a paste do not fire it. |
| `ae-grid-rows-request` | `{ requestId, startRow, endRow, sort, filters, quickFilter }` | Server-side rows: the grid needs rows `startRow` (inclusive) to `endRow` (exclusive). Answer with `provideRows()` or `failRows()`. |
| `ae-grid-filter-values-request` | `{ requestId, columnId, field, limit, filters, quickFilter, search? }` | Server-side rows: a filter panel needs the distinct values of a column. Answer with `provideFilterValues()`. |
| `ae-grid-detail-toggle` | `{ rowId, rowIndex, expanded, source }` | The detail of a row was opened or closed. `rowIndex` is the row's display position, `-1` when it is not on display. |

`ae-grid-view-change` also has the reasons `'detail'` (a detail was opened or closed) and `'pinned-rows'`.
| `ae-grid-column-group-toggle` | `{ groupId, collapsed, collapsedColumnGroups, source }` | A column group was collapsed or expanded; `collapsedColumnGroups` lists all collapsed group ids afterwards. |
| `ae-grid-row-move` | `{ rowId, fromIndex, toIndex, beforeRowId, source }` | A row is about to move (handle drag, Alt+ArrowUp/ArrowDown). **Cancelable.** Indices are positions in the view; `beforeRowId` is the row it lands in front of, `null` at the end. With `editMode="apply"` the grid then moves it in `data`. See [Moving rows](#moving-rows). |

## Rendered DOM

Rows and cells live in the element's open shadow root.

```
ae-grid                         role="grid" aria-rowcount aria-colcount
└─ [part="base"]
   └─ [part="viewport"]         the scroll container (grid.scrollElement)
      ├─ [part="header"]        role="rowgroup", sticky
      │  └─ [part="header-row"] role="row" aria-rowindex="1"
      │     └─ [part="header-cell"] role="columnheader" aria-colindex aria-sort data-column-id
      └─ [part="body"]          role="rowgroup"
         ├─ [part="row"]        role="row" aria-rowindex aria-selected data-row-id
         │  └─ [part="cell"]    role="gridcell" aria-colindex data-column-id aria-readonly (aria-selected while a cell range exists)
         │     └─ [part="editor"]             only in the cell being edited
         │        ├─ [part="editor-input"]    <input> or <select>, aria-label, aria-invalid
         │        └─ [part="editor-message"]  validation message, hidden while valid
         └─ [part="range"]      one per cell range, aria-hidden, drawn over the rows (a range that
                                includes the grand-total row has a second one over that row, and
                                a range across rows with open details one per run of rows)
```

While rows are grouped the host's role is `treegrid`, and rows carry the tree attributes:

```
[part="row group-row"]   role="row" aria-rowindex aria-level aria-expanded aria-posinset aria-setsize
└─ [part="cell"]         role="gridcell" aria-colindex="1" aria-colspan   (the whole row is one cell)
   ├─ [part="group-lead"]
   │  ├─ [part="group-toggle"]   aria-hidden
   │  ├─ [part="group-label"]    "Country: Norway"
   │  └─ [part="group-count"]    "(1,250)"
   └─ [part="group-value"]       data-column-id, one per visible aggregated column, placed under it
[part="row"]             a data row inside a group: aria-level (depth + 1), aria-posinset, aria-setsize
[part="row total-row"]   the grand-total row: same content as a group row, label "Total", no toggle
```

With column groups, and in pivot mode, the header has one more `role="row"` per level above the column headers (`part="header-group-row"`, cells `part="header-group-cell"` with `role="columnheader"`, `aria-colindex` and `aria-colspan`, reached with ArrowUp from a column header and taking the grid's single tab stop while focused); `aria-rowcount` and the rows' `aria-rowindex` count these rows. In pivot mode the host's role is `treegrid`. With `statusBar`, a `div part="status-bar" aria-hidden="true"` follows the viewport inside `base`.

With tree data the host's role is also `treegrid`. Rows keep their cells; each row has `aria-level`, `aria-posinset`, `aria-setsize`, and `aria-expanded` when it has children. The cell that shows the hierarchy has the class `tree-cell` and `data-tree="open" | "closed" | "leaf"`; its toggle is drawn in the cell's padding (`::part(cell)` rules apply to it as to any cell).

- `aria-level` is 1 for the outermost groups; `aria-posinset`/`aria-setsize` give a group's position among its siblings and a row's position in its group.
- An aggregate's text is preceded by a visually hidden name (`Total sum: `), so `textContent` of a `group-value` is, for example, `Total sum: $56,184.94`.
- `aria-rowindex` numbers the rows in reading order: the header rows (one, or more with [column groups](#column-groups) and in pivot mode), the rows pinned at the top, the rows of the view, the rows pinned at the bottom, and last the grand-total row when there is one. So a row's position in the view is `aria-rowindex - 2` only in a grid without extra header rows and without rows pinned at the top, and never for the total row (`grid.rowCount - 1`). `data-row-id` is the row's id; `grid.getCellElement(index, columnId)` goes from a view index to the element.
- The grand-total row is a row of the view that is shown below the scrolling rows: its element is in a `role="rowgroup"` after the body (`[data-band="total"]`, after `[part="pinned-bottom"]`), not in `[part="body"]`. Find it with `[part~="total-row"]`.
- A cell's column is `data-column-id`; `aria-colindex` is its one-based position among visible columns.
- Elements are recycled and positioned with transforms, so DOM order is not visual order; use the indices.
- With more than 8,000,000 px of rows (250,000 rows at the default height) the scroll height is capped and scrolling is scaled: wheel, touch and keyboard still move by exact pixels (a wheel step moves the rows by its delta whatever its size, also several viewports at once; a touch pan or fling by its own distance as long as one scroll step stays under three viewport heights), while a position you give the scroll element yourself (`scrollElement.scrollTop = …`, `scrollTo`, dragging the scrollbar) maps proportionally: `0` shows the first row, the maximum (`scrollHeight - clientHeight`, or anything larger) shows the last row, and a position in between shows the row at the same share of the view. The grid never changes a scroll position you assigned, and it renders the rows for it in the same animation frame when it is assigned inside `requestAnimationFrame` during scrolling. Use `scrollToRow` to reach an exact row, not `scrollTop` arithmetic.
- A header cell also contains its controls: `[part="filter-indicator"]`, `[part="header-menu-button"]` (`role="button"`) and, with `filterRow`, `[part="filter-cell"]` holding a `[part="filter-input"]` or `[part="filter-summary"]`. The header cell is named by its text through `aria-label` and has `aria-haspopup="menu"`.
- A popup (`[part~="popup"]`: column menu, filter panel, column chooser) is a child of a header cell in the shadow root, because `role="grid"` may only own rows; it is drawn in the browser's top layer (`popover`), so it is not clipped by the grid and flips to stay inside the window. While one is open, `textContent` of that header cell includes the popup's text; with `filterRow` it also includes the option labels of a boolean column's select and the text of a summary button. Read `[part="header-label"]` for the header text alone.
- Sort and filter results are announced through one visually hidden `aria-live="polite"` element appended to `document.body` (`[data-ae-grid-announcer]`), because a live region is not a valid child of `role="grid"`.

## Slots

| Slot | Shown | Default content |
| --- | --- | --- |
| `empty` | when the view has no rows and the grid is not loading | `No rows to show` |
| `loading` | while `loading` is set | `Loading…` |

## CSS parts

`base`, `viewport`, `header`, `header-row`, `header-cell`, `header-label`, `sort-indicator`, `resize-handle`, `body`, `row`, `cell`, `checkbox`, `empty`, `loading`, `range`, `editor`, `editor-input`, `editor-message`.

Grouping: `group-row`, `total-row` (both in addition to `row`), `group-lead`, `group-toggle`, `group-label`, `group-count`, `group-value`.

Status bar: `status-bar`, `status-counts`, `status-range`, `status-item`. Column menu: `menu-submenu`.
Header groups (column groups and pivot keys): `header-group-row`, `header-group-cell`, `header-group-label`, `header-group-toggle`.

Row features: `row-drag-handle`, `row-drop-indicator`, `tooltip`, and `tone-positive`, `tone-negative`, `tone-warning`, `tone-info`, `tone-muted` (in addition to `cell`).

Touch: `range-handle`. Busy indicator: `busy`, `busy-label`.

Column menu and filter UI: `header-menu-button`, `filter-indicator`, `filter-cell`, `filter-input`, `filter-summary`, `popup` (every popup; menus also have `menu`, filter popups `filter-popup`, the chooser `chooser-popup`), `menu-item`, `menu-separator`, `filter-panel`, `column-chooser`, `popup-title`, `popup-input`, `popup-button`, `popup-note`, `list`, `list-option`, `drag-ghost`, `drop-indicator`.

Server-side rows: `row-error`, `retry-button`. Master/detail: `detail-toggle`, `detail`, `detail-grid`, `detail-fields`, `detail-label`, `detail-value`. Pinned rows: `pinned-top`, `pinned-bottom` (the bands), `pinned-row`, `pinned-cell`.

```css
ae-grid::part(header-cell) { text-transform: uppercase; }
ae-grid::part(cell) { font-variant-numeric: tabular-nums; }
```

## CSS custom properties

Colors fall back to the shared `@aetherui-kit/tokens` variables (`--ae-bg-primary`, `--ae-text-primary`, `--ae-border-primary`, `--ae-color-primary`, …) and then to system colors.

| Property | Purpose |
| --- | --- |
| `--ae-grid-height` | Height when the host has none (default `24rem`) |
| `--ae-grid-bg`, `--ae-grid-fg` | Background and text color |
| `--ae-grid-border-color`, `--ae-grid-border-width`, `--ae-grid-radius` | Outer border |
| `--ae-grid-font-family`, `--ae-grid-font-size` | Typography (default inherit, `0.875rem`) |
| `--ae-grid-accent-color` | Focus ring, sort indicator, selection tint, checkboxes |
| `--ae-grid-header-bg`, `--ae-grid-header-fg`, `--ae-grid-header-font-weight`, `--ae-grid-header-border-color` | Header |
| `--ae-grid-header-group-bg`, `--ae-grid-header-group-fg`, `--ae-grid-header-group-border-color` | Column group header rows (default: the header's colors) |
| `--ae-grid-row-bg`, `--ae-grid-row-alt-bg`, `--ae-grid-row-hover-bg`, `--ae-grid-row-selected-bg`, `--ae-grid-row-border-color` | Rows (`row-alt` is every second row) |
| `--ae-grid-cell-padding-x` | Inline cell padding (default `0.75rem`) |
| `--ae-grid-cell-border-color` | Border between columns (default transparent) |
| `--ae-grid-pinned-border-color` | Border at the edge of pinned columns |
| `--ae-grid-focus-ring-color` | Outline of the active cell |
| `--ae-grid-sort-indicator-color`, `--ae-grid-resize-handle-color` | Header details |
| `--ae-grid-checkbox-border-color`, `--ae-grid-checkbox-fg` | Selection checkboxes |
| `--ae-grid-overlay-fg`, `--ae-grid-loading-bg` | Empty and loading states |
| `--ae-grid-popup-bg`, `--ae-grid-popup-fg`, `--ae-grid-popup-border-color`, `--ae-grid-popup-radius`, `--ae-grid-popup-shadow` | Column menu, filter panel, column chooser |
| `--ae-grid-menu-item-active-bg` | Focused menu item or list option |
| `--ae-grid-input-bg`, `--ae-grid-input-border-color` | Filter inputs |
| `--ae-grid-filter-indicator-color`, `--ae-grid-header-menu-button-color` | Header controls |
| `--ae-grid-drop-indicator-color` | Line shown while a column is dragged |
| `--ae-grid-range-bg`, `--ae-grid-range-border-color`, `--ae-grid-range-border-width` | Cell range rectangle (defaults: a 14% tint and a 1px border in the accent color) |
| `--ae-grid-group-row-bg`, `--ae-grid-group-row-fg`, `--ae-grid-group-font-weight` | Group rows (weight also applies to the total row) |
| `--ae-grid-group-indent` | Indentation per group level (default `1.25rem`) |
| `--ae-grid-group-count-fg` | Row count on group rows |
| `--ae-grid-total-row-bg` | Grand-total row |
| `--ae-grid-editor-bg`, `--ae-grid-editor-fg`, `--ae-grid-editor-border-color` | Cell editor (default: grid background, text color and accent color) |
| `--ae-grid-editor-invalid-color` | Editor outline and message background for an invalid value (default `--ae-color-error`) |
| `--ae-grid-editor-message-bg`, `--ae-grid-editor-message-fg` | Validation message |
| `--ae-grid-header-group-border-color` | Border between the header cells above the column headers in pivot mode (default: the header border) |
| `--ae-grid-rollup-font-weight` | Weight of a tree row's roll-up aggregate (default `600`) |
| `--ae-grid-status-bar-height`, `--ae-grid-status-bar-bg`, `--ae-grid-status-bar-fg`, `--ae-grid-status-bar-border-color`, `--ae-grid-status-bar-font-size` | Status bar (defaults `2rem` as the least height, the grid's background and text color, the grid border, `0.8125rem`) |
| `--ae-grid-row-number-fg`, `--ae-grid-row-drag-handle-color` | Row number text and row drag handle |
| `--ae-grid-tone-positive-color`, `--ae-grid-tone-negative-color`, `--ae-grid-tone-warning-color`, `--ae-grid-tone-info-color` | Tint of [conditionally formatted](#conditional-formatting) cells (defaults `--ae-color-success`, `--ae-color-error`, `--ae-color-warning`, `--ae-color-info`) |
| `--ae-grid-tone-strength` | How much of the tone color is mixed over the row background (default `14%`) |
| `--ae-grid-tone-positive-fg`, `--ae-grid-tone-negative-fg`, `--ae-grid-tone-warning-fg`, `--ae-grid-tone-info-fg`, `--ae-grid-tone-muted-fg` | Color of the mark in front of the value (default: the text color); for `muted`, of the text |
| `--ae-grid-tone-bold-weight` | Weight of `bold` cells (default `700`) |
| `--ae-grid-tooltip-bg`, `--ae-grid-tooltip-fg` | Cell tooltip (default: text color as background, inverse text) |
| `--ae-grid-range-handle-color` | Knob of the range handles on touch screens (default: the range border color) |
| `--ae-grid-busy-color` | Busy indicator bar (default: the accent color) |

Row backgrounds must be opaque, because pinned cells take their background from the row.
| `--ae-grid-skeleton-color` | Skeleton bar in the cells of rows that are loading |
| `--ae-grid-row-error-fg` | Text of a row that failed to load |
| `--ae-grid-detail-bg` | Background of a row's detail |
| `--ae-grid-detail-padding` | Padding around the content of a detail (default `0.5rem`; automatic detail heights assume the default) |
| `--ae-grid-detail-label-fg` | Labels of a `keyValue` detail |
| `--ae-grid-pinned-row-bg` | Background of pinned rows (must be opaque) |
| `--ae-grid-pinned-row-fg` | Text color of pinned rows |
| `--ae-grid-pinned-row-font-weight` | Font weight of pinned rows (default 600) |
| `--ae-grid-pinned-row-border-color` | Line between the pinned rows and the scrolling rows |

Density: set `row-height` and, if wanted, `--ae-grid-cell-padding-x` and `--ae-grid-font-size`.

```html
<ae-grid row-height="24" style="--ae-grid-cell-padding-x: 0.5rem; --ae-grid-font-size: 0.75rem"></ae-grid>
```

## Performance notes

- Sorting and filtering run on the main thread below 50,000 rows and in a Worker from there on. The Worker is created from an inline Blob; if that is not possible (for example a Content Security Policy without `worker-src blob:`) or the Worker fails, the grid warns once and does the work on the main thread.
- The first sort or filter on a column extracts that column's values once and sends them to the Worker; later operations on the same column reuse them. Both the reading of the rows (also the look at a number column that decides whether it holds integers beyond 2^53) and the hand-over are done in slices of a few milliseconds, at most about 8 ms in a row, with a pause for input and painting in between, so a million values do not block the page. The aim is that no task of the grid around a Worker operation reaches 50 ms; rendering the result is one paint of the visible rows.
- While the Worker is busy the grid has `aria-busy="true"`, and after 150 ms a [busy indicator](#busy-indicator) shows.
- Sorting is a stable radix sort over numeric keys; text is first reduced to collation ranks, so the collator runs once per distinct string, and it runs on strings that are already in code-unit order, which saves most of its comparisons. Ranks are kept per column and collation, so reversing a sort or sorting again does not rank anything again (see the table below).
- Text filters and the quick filter decide once per distinct value for columns with repeated values. The quick filter does not look at columns whose text cannot contain a word (a letter in a number, say), searches the numbers and dates of a column as one text, and stops at the first column that contains the word.
- Number columns containing integers beyond 2^53 are read in slices and ranked exactly in the Worker (from 50,000 rows), so sorting or grouping a million unique ids does not block the page; an exact number filter on such a column is evaluated on the main thread, in slices when it runs for the Worker.
- Grouping and aggregation run in the same place as sorting (the Worker from 50,000 rows). The result comes back as typed arrays describing the group tree, so hundreds of thousands of groups cost a few megabytes, not objects. Expanding or collapsing costs one step per visible group and no work per data row; the DOM stays at the visible rows.
- Every aggregate of every group is computed from the group's own rows, so each group level costs one more pass over the rows per aggregated column.
- Editing: a write updates the cached sort and filter keys of the written cells, here and in the Worker, and the view is recomputed only when the current sort, filters, quick filter, grouping or aggregates read the edited column. One edit in a million sorted, filtered and grouped rows is one Worker run.
- Tree data: parents are resolved once per `data` (a lookup by id for every row), then each sort or filter lays the rows out again in the Worker. With `rowId` set and a million rows, the lookup of a row by id for `setGroupExpanded` and for restoring `view.expansion` builds an id index on first use.

What the first sort or the first grouping of a column costs depends on the column, not only on the number of rows: text is ordered by a collator, which runs once per **distinct** string and takes longer for longer strings. At 1,000,000 rows (row objects, Chromium; the time from the assignment until the rows are shown, the work being done in the Worker with no main-thread task of 50 ms), as ranges from what one machine measured to twice that:

| Column | First sort | Sort again or reversed | First grouping |
| --- | --- | --- | --- |
| Short text, 16 distinct values | 0.25–0.5 s | 0.05–0.15 s | 0.3–0.6 s (16 groups) |
| Long text (50 characters and more), thousands to tens of thousands of distinct values | 0.5–1.2 s | 0.1–0.2 s | 0.7–1.5 s |
| Long text (about 65 characters), every value different | 4–8 s | 0.1–0.3 s | 3.5–7 s (1,000,000 groups) |
| Unique text ids (`ORD-0123456789-17`) | 3–6 s | 0.1–0.2 s | 2–4 s (1,000,000 groups) |
| Unique numbers | 0.2–0.5 s | 0.07–0.15 s | 0.2–0.5 s (1,000,000 groups) |
| Unique integers beyond 2^53 (BigInt) | 0.6–1.2 s | 0.06–0.15 s | 0.6–1.0 s (1,000,000 groups) |

The lower end of each range was measured on a 4-core development machine; the upper end is that time doubled, and it covers what a second, slower machine measured for the two cases tried there (0.6 to 1.2 s for a first sort of long text with repeated values, 0.8 to 1.0 s for grouping by unique ids). Read the table for its proportions: a first sort of a text column with a million different long strings takes seconds, the same column with some thousand different strings about a second or less, and numbers a fraction of a second. `collation: 'binary'` skips the collator and takes about half the time for text that is all different. The order found for a column is kept per collation, so sorting it again, reversing it, or grouping by a column that was sorted before (and the reverse) does not run the collator again.

### Busy indicator

A sort, filter, quick filter or grouping that runs in the Worker (from 50,000 rows) sets `aria-busy="true"` on the grid at once. If it is still running 150 ms later, a thin bar appears under the header (`part="busy"`) with a small label (`part="busy-label"`, "Working…"), and the live region says "Working, please wait" once; the result is announced as usual when it arrives. Operations that finish sooner show nothing, so quick ones do not flash. The indicator is positioned over the grid: it takes no space, moves nothing and does not intercept the pointer, and the rows stay usable underneath. With `prefers-reduced-motion: reduce` the bar is whole and still. The `loading` property keeps its own overlay; the indicator is for the grid's own work.

The texts are the messages `working` and `workingAnnounce`; the color is `--ae-grid-busy-color` (default: the accent color).

## AI-generated UI

A model can write a whole grid as data. `@aetherui-kit/agent` validates and renders `ae-grid` in its JSON UI documents, and `@aetherui-kit/mcp` returns the grid's contract to MCP hosts. Almost everything on this page that is plain data can be in such a document: columns with formats, aggregates, editors and conditional formatting, data, sort, filters (compound ones too), groups, the grand total, chosen aggregates, tree data by parent or by path, a pivot, column groups, pinned rows, the `keyValue` detail, row numbers, row drag, the status bar, cell ranges, clipboard options and a whole view. Each value is checked against a schema before anything is rendered: unknown keys, functions, nested cell values, prototype keys and oversized input are rejected, and so is the `{ kind: 'invalid' }` filter that the grid itself reports for a filter it could not read.

- **Limits.** A model-written grid may inline at most 200 columns, 5,000 rows and 100,000 cell values, 8 group levels, 1,000 toggled groups, 64 ranges and 200 options per select editor; the application can assign more rows itself. Every limit is at or below what the grid accepts. The limits of the newer features (pivot fields and generated columns, column groups, pinned rows, detail fields and heights, conditional rules, compound conditions, `flex`, textarea rows) are exactly the grid's, so a document is rejected where the grid alone would clamp or drop with a warning.
- **Not in a document.** `remote` and `messages` are for the application to set: server-side rows need code in the page, and the grid's own labels are not a model's to write. The nested grid of `detail` (`field`, `columns`, `rowId`) is left out as well: it is created with default copy options, so the formula guard below would not reach it. A document gets `detail: { template: 'keyValue', fields }`.
- **One thing at a time.** A document may not set `pivot` (or `view.pivot`) together with `group`, `tree` or `columnGroups`, or `detail` together with `tree`.
- **Column ids.** Ids must be unique, and when the document has `columns`, every id used by a sort, filter, group, range or view must be one of them. (The grid alone ignores unknown ids with a warning.) Ids that start with `ae-grid:` or `pivot:` are reserved for the grid's own columns and rejected; the grid alone drops a column that uses one of its own ids. A sort, a range and the column state of a view may name the generated columns of a pivot.
- **`view` and separate properties.** A document may set `view` and, next to it, a separate `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot` or `aggregates`: the renderer assigns the view first and the separate property after it. Only the same thing in both places is rejected, such as `view.sort` together with `sort`.
- **Locale, currency, time zone.** Text that `Intl` does not accept is rejected; the grid alone falls back to its defaults.
- **Editing.** `editMode="request"` is the default and writes nothing; the edit and paste events become actions for the application. A document may set `editMode: 'apply'`: the grid then writes into its own copy of the document's inline `data` and nowhere else.
- **Patterns.** `editor.pattern` goes through a stricter version of the screen in [Editors](#editors) before the grid sees it: it must compile in unicode mode, braces that are not a readable quantifier, lookarounds and named groups are refused, and the budget for repetitions is far lower than the grid's: two open-ended repetitions that could trade characters, not three.
- **Copying.** Agent documents are rendered with `clipboardOptions.guardFormulas` on and cannot turn it off, because their cell text is written by a model.
- **Events.** All events can be mapped to actions except `ae-grid-render`, `ae-grid-export-progress`, `ae-grid-range-change` and `ae-grid-status-change`, which fire many times per gesture, and `ae-grid-rows-request` and `ae-grid-filter-values-request`, which only the page can answer. Details reach an action as size-limited JSON copies.

The contract is `agent-contract.mjs` in this package's repository folder; see the "Data grids" section of the `@aetherui-kit/agent` README for the limits, issue codes and decisions in full.

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridAggregate`, `AeGridGroupItem`, `AeGridGroupKey`, `AeGridExpansion`, `AeGridGroupInfo`, `AeGridRowInfo`, `AeGridTree`, `AeGridTreeInfo`, `AeGridRange`, `AeGridResolvedRange`, `AeGridCopyOptions`, `AeGridCopyResult`, `AeGridPasteChange`, `AeGridPasteRejection`, `AeGridPasteOptions`, `AeGridExportOptions`, `AeGridCsvExportOptions`, `AeGridXlsxExportOptions`, `AeGridEditor`, `AeGridEditorKind`, `AeGridEditorOption`, `AeGridEdit`, `AeGridApplyEditsResult`, `AeGridRejectedEdit`, `AeGridRemote`, `AeGridRowsResponse`, `AeGridFilterValuesResponse`, `AeGridDetail`, `AeGridDetailField`, `AeGridPinnedRow`, `AeGridPinnedRows`, and one `…EventDetail` type per event.

## Not yet supported

A fill handle for cell ranges, reordering inside the column chooser list, more than two conditions per column filter, dragging a whole column group, merged cells for group headers in XLSX, moving several rows at once or moving rows while sorted, filtered, grouped, pivoted or served by `remote`, tooltips and conditional formats on pinned rows, group rows, the total row and pivot cells, text wrapping with automatic row heights, conditional formats in exports, rows invented for missing path prefixes in a path tree, a total row for tree data, server-side grouping, pivoting and tree data (lazy group expansion; `pivot`, `group`, `tree`, `grandTotal` and `aggregates` are not applied with `remote`), details of other kinds than a nested grid or a field list, pinning rows from the UI, and custom cell renderers. The internals are laid out for these; see `INTERNALS.md` in the repository.

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- `packages/grid/agent-contract.mjs` is what AI-generated documents may set on the grid. A column, editor, sort, filter, format, group or view key added to `src/types.ts` needs an entry there, and a new interface or event needs a decision there too (`pnpm check:agent-artifacts` fails without one), followed by `pnpm generate:agent-artifacts`. A change to the pattern screen in `src/internal/edit-spec.ts` has to be mirrored in `packages/agent/src/pattern-screen.ts`, which may be stricter but never looser.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
