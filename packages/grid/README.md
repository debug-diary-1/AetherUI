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
| `selectedRowIds` | – | `(string \| number)[]` | `[]` | Reading lists the ids in `data` order; assigning replaces the selection. |
| `loading` | `loading` | `boolean` | `false` | Shows the loading state and sets `aria-busy="true"`. |
| `filterRow` | `filter-row` | `boolean` | `false` | Shows a compact filter under every column header. See [Filter row](#filter-row). |
| `cellSelection` | `cell-selection` | `'range' \| 'none'` | `'range'` | Whether the keyboard and the pointer select cell ranges. See [Cell ranges](#cell-ranges). |
| `ranges` | – | `AeGridRange[]` | `[]` | The selected cell ranges. Reading gives complete, ordered ranges; assigning replaces them. At most 64. |
| `clipboardOptions` | – | `AeGridCopyOptions` | `{}` | Defaults for Ctrl/⌘+C and `copy()`: `{ values, headers, html, guardFormulas }`. See [Copy](#copy). |
| `group` | – | `AeGridGroupItem[]` | `[]` | Group levels, outermost first. See [Grouping and aggregation](#grouping-and-aggregation). |
| `grandTotal` | `grand-total` | `boolean` | `false` | Adds a last row with the aggregates of all filtered rows. |
| `tree` | – | `{ parentField: string } \| null` | `null` | Shows rows as a hierarchy. See [Tree data](#tree-data). |
| `editMode` | `edit-mode` | `'request' \| 'apply'` | `'request'` | Who writes a committed edit: you (`request`) or the grid (`apply`). See [Who writes the data](#who-writes-the-data). |
| `readOnlyField` | `read-only-field` | `string` | `''` | Field holding a boolean per row; rows where it is `true` cannot be edited. See [Read-only cells](#read-only-cells). |
| `columnGroups` | – | `AeGridColumnGroup[]` | `[]` | Spanning header cells above the columns, nested up to 5 levels. See [Column groups](#column-groups). |
| `rowNumbers` | `row-numbers` | `boolean` | `false` | Adds a pinned column with each row's position in the view. See [Row numbers](#row-numbers). |
| `rowDrag` | `row-drag` | `boolean` | `false` | Adds a pinned column of drag handles; moving a row fires `ae-grid-row-move`. See [Moving rows](#moving-rows). |
| `messages` | – | `Record<string, string>` | `{}` | Overrides for the texts the grid shows and announces. See [Localisation](#localisation). |
| `advancedFilter` | – | `AeGridAdvancedFilter \| null` | `null` | A filter expression over columns: nested AND / OR / NOT groups of conditions. See [Advanced filter](#advanced-filter). |
| `advancedFilterBar` | `advanced-filter-bar` | `boolean` | `false` | Shows a bar above the header with the advanced filter in words, a field for typing it and an Edit button. |
| `rowFilter` | – | `{ ids, mode? } \| null` | `null` | Keeps or leaves out rows by id. See [Row filter](#row-filter-rows-by-id). Not part of `view`. |
| `sideBar` | `side-bar` (boolean) | `boolean \| { panels?, open?, position? }` | `false` | A collapsible side bar with the Columns and Filters tool panels. See [Side bar and tool panels](#side-bar-and-tool-panels). |

Read-only properties: `formulaIssues` (the calculated columns that cannot be computed, see [Calculated columns](#calculated-columns)), `rowCount` (rows on display), `filteredRowCount` (data rows that pass the filters, displayed or inside collapsed groups), `totalRowCount`, `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the statics `AeGrid.version` and `AeGrid.defaultMessages` (every message key with its default text, see [Localisation](#localisation)).

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. The only animation is the [busy indicator](#busy-indicator); it and any transition you add through parts stop under `prefers-reduced-motion: reduce`.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished and the DOM shows the current state, including a scroll position set just before the call. It does not resolve before the element has been connected to a document for the first time. |
| `getView(options?)` | `AeGridView` | Same as `view`. `getView({ selection: true })` adds `selection`, the selected row ids; `getView({ ranges: true })` adds `ranges`. |
| `getRow(rowIndex)` | `{ rowId, data } \| null` | Row at a display position. For row-object data, `data` is your original object; for columnar data it is a new object with one key per field. A group row is reported as `{ kind: 'group', rowId: null, data: null, group }` and the grand-total row as `{ kind: 'total', rowId: null, data: null, count, aggregates }` (see [Reading groups](#reading-groups)). |
| `getRowKind(rowIndex)` | `'data' \| 'group' \| 'total' \| null` | What is displayed at a position; `null` outside the view. |
| `getRowIds(start?, end?)` | `(string \| number)[]` | Ids of the data rows among display rows `start` (inclusive, default 0) to `end` (exclusive, default `rowCount`). Group rows and the total row have no id and are left out. |
| `expandAll()` / `collapseAll()` | `void` | Open or close every group (with tree data: every row that has children). |
| `setRowExpanded(rowIndex, expanded)` | `boolean` | Open or close the group row at a display position (with tree data: the row there). `false` when there is no group row there, or the tree row has no children. |
| `setGroupExpanded(path, expanded)` | `void` | Open or close the group with this key path, outermost key first (`['Norway', 'Oslo']`). A path that matches no current group is remembered and applied when the group appears. With tree data the path is one row id: `[rowId]`. |
| `indexOfRow(rowId)` | `number` | Position of a row in the current view, or `-1` if it is filtered out or unknown. |
| `scrollToRow(rowIndex)` | `void` | Scrolls the minimum distance that makes the row fully visible. Renders synchronously. |
| `scrollToColumn(columnId)` | `void` | Scrolls the column into view. |
| `focusCell(rowIndex, columnId)` | `void` | Makes the cell active, scrolls it into view and focuses it. `rowIndex` `-1` is the header row. |
| `focus(options?)` | `void` | Scrolls the active cell into view and focuses it. |
| `getCellElement(rowIndex, columnId)` | `HTMLElement \| null` | The rendered cell, or `null` when it is outside the rendered window. |
| `setColumnWidth(columnId, width)` | `void` | Sets a width in CSS pixels, clamped to the column's limits. |
| `moveColumn(columnId, toIndex)` | `void` | Moves a column to the zero-based index `toIndex` of `view.columnOrder` (all columns, hidden ones included; pinned regions are applied on top of that order). The index is clamped. |
| `setColumnVisible(columnId, visible)` | `void` | Shows or hides a column. The last visible column cannot be hidden. |
| `setColumnPin(columnId, pin)` | `void` | `'left'`, `'right'` or `null` (unpin). |
| `autoSizeColumns(columnIds?)` | `void` | Fits widths to the header text and the rows that are rendered right now, within each column's `minWidth`/`maxWidth` and at most 800 px. Without ids: every visible, resizable column. Needs a rendered grid. |
| `resetColumns()` | `void` | Returns column order, widths, pins and visibility to the column definitions. |
| `openColumnMenu(columnId)` | `void` | Opens the column's menu at its header and moves focus into it. Needs a rendered grid, like the next three. |
| `openColumnFilter(columnId)` | `void` | Opens the column's filter panel. |
| `openColumnChooser()` | `void` | Opens the column chooser. |
| `closePopups()` | `void` | Closes the open menu, filter panel or chooser. |
| `selectAll()` | `void` | Selects every row of the current view (`selectionMode="multiple"`). |
| `clearSelection()` | `void` | Deselects every row. |
| `copy(options?)` | `Promise<AeGridCopyResult>` | Copies the selected ranges (or the active cell) to the clipboard. Resolves with `{ text, rowCount, columnCount, cellCount, written, truncated }`; `written` is `false` when the browser refused the clipboard, and `text` is complete either way. See [Copy](#copy). |
| `paste(text, options?)` | `AeGridPasteEventDetail \| null` | Parses `text` and fires `ae-grid-paste`, as Ctrl/⌘+V does; returns the event's detail, or `null` when there is nothing to paste or nowhere to paste it. With `editMode="apply"` the changes are then written, and `detail.applied` says how many. See [Paste](#paste). |
| `exportCsv(options?)` | `Promise<Blob>` | The current view or the selected ranges as CSV. See [Export](#export). |
| `exportXlsx(options?)` | `Promise<Blob>` | The current view or the selected ranges as an XLSX workbook. See [Export](#export). |
| `applyEdits(edits)` | `{ applied, rejected }` | Writes `[{ rowId, columnId, value }, …]` into `data` in place, as one undo step. See [Changing cells from code](#changing-cells-from-code). |
| `undo()` / `redo()` | `boolean` | Reverts / repeats the latest write the grid made. `false` when there is nothing to undo or redo. |
| `startEditing(rowIndex, columnId)` | `boolean` | Opens the editor on a cell of the current view, as Enter does. `false` when the cell cannot be edited, or an open editor holds an invalid value. |
| `stopEditing(cancel?)` | `boolean` | Closes the open editor: commits its value, or discards it with `true`. `false` when the value is invalid and the editor stays open. |
| `setColumnGroupCollapsed(groupId, collapsed)` | `boolean` | Collapses a collapsible column group to its `collapsedShows` columns, or expands it. `false` for an unknown or not collapsible group and when nothing changed. |
| `openAdvancedFilter()` / `closeAdvancedFilter()` | `void` | Opens the advanced filter builder; closes it without applying what it shows. See [Advanced filter](#advanced-filter). |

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
| `pin` | `'left' \| 'right'` | – | Freezes the column at the inline-start (`left`) or inline-end (`right`) edge. |
| `align` | `'left' \| 'center' \| 'right' \| 'start' \| 'end'` | `'end'` for numbers, else `'start'` | Text alignment. |
| `sortable` | `boolean` | `true` | `false`: the column is never sorted, by the user or by `sort`/`view`. |
| `filterable` | `boolean` | `true` | `false`: column filters and the quick filter ignore the column. |
| `resizable` | `boolean` | `true` | `false`: no resize handle and no keyboard resizing. |
| `hidden` | `boolean` | `false` | |
| `format` | object | – | See [Formats](#formats). |
| `collation` | `'natural' \| 'locale' \| 'binary'` | `'natural'` | Text ordering, see [Sorting](#sorting). |
| `aggregate` | `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| 'countDistinct' \| 'first' \| 'last'` | – | Value shown for the column on group rows and the grand-total row, see [Aggregates](#aggregates). |
| `formula` | `string` | – | Makes the column a calculated column: every row's value is the result of this formula, for example `"[price] * [qty]"`. See [Calculated columns](#calculated-columns). Its `type` defaults to `'number'`. |
| `editable` | `boolean` | `false` | `true`: users can edit the column's cells. See [Editing](#editing). |
| `editor` | object | an editor for `type` | The control and its validation rules, see [Editors](#editors). |
| `readOnlyField` | `string` | – | Field holding a boolean per row; where it is `true`, this column's cell is read-only. |
| `conditional` | `AeGridConditionalRule[]` | – | Rules that mark cells by their value, see [Conditional formatting](#conditional-formatting). At most 20. |
| `tooltip` | `boolean` | `false` | `true`: a cell whose text is cut off shows all of it in a tooltip, see [Cell tooltips](#cell-tooltips). |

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

Users sort from the header: click, or Enter/Space on a focused header, cycles ascending → descending → none. Shift (or Ctrl/⌘) adds the column as a further sort key instead of replacing the sort.

## Filtering

`filters` maps a column id to one filter. A row must pass every column filter and the quick filter.

| `kind` | `op` values | Other keys |
| --- | --- | --- |
| `'text'` | `contains`, `notContains`, `equals`, `notEquals`, `startsWith`, `endsWith`, `blank`, `notBlank` | `value: string`; `caseSensitive: boolean` (default `false`: matching ignores case) |
| `'number'` | `equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`, `blank`, `notBlank` | `value`; `valueTo` for `between` (inclusive). Each is a number, a numeric string (`"12.5"`, `"1e3"`, `"1234567890123456789"`) or a `BigInt`. |
| `'date'` | `equals`, `notEquals`, `before`, `after`, `between`, `blank`, `notBlank` | `value`, `valueTo`: ISO string or epoch milliseconds. A date without time (`YYYY-MM-DD`) means that whole UTC day. `between` is inclusive. |
| `'set'` | – | `values: (string \| number \| boolean \| null)[]`; `null` matches empty cells. At most 10,000 values. |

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

**Integers beyond 2^53.** A number filter compares exactly, as integers and not as rounded doubles, whenever the column (of `type: 'number'`) holds `BigInt` values, a `BigInt64Array`/`BigUint64Array`, or decimal strings of 16 or more digits, or when the operand itself is such an integer. This holds for `equals`, `notEquals`, `lt`, `lte`, `gt`, `gte` and `between`:

```js
grid.filters = { id: { kind: 'number', op: 'equals', value: '1234567890123456789' } };
grid.filters = { id: { kind: 'number', op: 'between', value: 2n ** 60n, valueTo: 2n ** 61n } };
```

The filter model stays plain JSON: reading `grid.filters` or `grid.view` gives a number operand back as a number, and an integer beyond 2^53 as its decimal string (never a `BigInt`), which can be assigned back unchanged.

**A filter the grid cannot understand matches no rows.** If the entry for a filterable column is not a well-formed filter (an unknown `kind` or `op`, a number operand such as `"ten"`, a date that cannot be parsed, a missing `valueTo`, a value that is not an object), the grid shows no rows and its empty state, warns once on the console, and reports the entry as `{ kind: 'invalid' }` in `grid.filters`, `grid.view` and the `ae-grid-filter` event. It never leaves the rows unfiltered, because unfiltered rows would look like the answer. Replace the entry with a valid filter, or remove it (`null`, or leave the key out), to get rows back. Entries for unknown or non-filterable columns are dropped with a warning, since there is nothing they could apply to.

The quick filter compares the same text: `grid.quickFilter = 'ada 2024'` keeps rows where both words occur somewhere in the row. The text of a cell is its raw value, not its formatted one: a number as JavaScript prints it (`1234.5`), a date as ISO 8601 UTC (`2024-03-05T00:00:00.000Z`), a boolean as `true` or `false`.

## Advanced filter

`advancedFilter` is one boolean expression over columns, as data. A group combines its entries with `and` or `or`; an entry is a condition (a [column filter](#filtering) plus the id of the column it tests) or another group, which may also be `not`:

```js
grid.advancedFilter = {
  op: 'and',
  conditions: [
    { column: 'country', kind: 'text', op: 'equals', value: 'Norway' },
    {
      op: 'or',
      conditions: [
        { column: 'total', kind: 'number', op: 'gt', value: 100 },
        { column: 'status', kind: 'set', values: ['Open'] },
      ],
    },
    { op: 'not', conditions: [{ column: 'placed', kind: 'date', op: 'before', value: '2024-01-01' }] },
  ],
};
grid.advancedFilter = null; // remove it
```

- A row must pass the advanced filter **and** every column filter **and** the quick filter (and the [row filter](#row-filter-rows-by-id)). It is evaluated with the column filters, in the Worker from 50,000 rows, and stops at the first entry that decides a group.
- Conditions mean exactly what they mean as column filters: text ignores case unless `caseSensitive`, number conditions compare integers beyond 2^53 exactly, a date without time is that whole UTC day. `kind` may be left out and is then the column's type (`set` for a boolean column).
- `not` holds when not all of its entries hold. The outermost group is `and` or `or`; anything else is wrapped in an `and` group.
- **Limits:** groups nest at most 5 levels and a filter has at most 200 entries (groups and conditions together). A filter beyond that is refused as a whole.
- **Validation:** only own properties are read. A condition the grid cannot evaluate (unknown or non-filterable column, unknown `kind` or `op`, an operand that is not a number or a date) is kept as `{ column, kind: 'invalid' }` and matches no rows, with one console warning, for the same reason as a column filter: unfiltered rows would look like the answer. Empty groups are dropped; a filter with nothing left is `null`.
- Reading `grid.advancedFilter` gives the validated filter as plain JSON (number operands beyond 2^53 as decimal strings). It is part of [`view`](#view-state) (key `advancedFilter`, left out while there is none) and of the `ae-grid-filter` event.

### Builder

`grid.openAdvancedFilter()` opens a dialog that edits the filter: per condition a column, an operator and a value; per group how its entries are combined (all, any, not all), with buttons to add a condition, add a group and remove either. Apply replaces the filter, Clear removes it, Cancel and Escape leave it as it was. All controls are native form controls in nested lists, reached with Tab and operated with their own keys; focus returns to where it was when the dialog closes, and leaving the dialog with Tab closes it. A condition the controls cannot show (a list of values, a case-sensitive text condition) appears as read-only text and is kept when you apply.

### Bar and typed expressions

`advancedFilterBar` adds a bar above the header: a text field, the filter in words (`Country equals "Norway" AND (Total > 100 OR Status is blank)`), an Edit button that opens the builder and a Clear button. The grid body gives up the height of the bar (2.5rem).

The field shows the filter as an expression and applies what you type with Enter; Escape puts the filter in effect back. The grammar is fixed and parsed by a small recursive-descent parser (never evaluated as code):

```text
expression := term { OR term }
term       := factor { AND factor }
factor     := NOT factor | ( expression ) | condition
condition  := column operator [ value ]
column     := [Header or id] | "Header or id" | a bare word such as total
operator   := = | != | <> | < | <= | > | >= | contains | startsWith | endsWith | blank
value      := number | "text" | 'text' | true | false | a bare word
```

```text
[Country] = "Norway" AND ([Total] > 100 OR NOT [Status] blank)
```

A column is named by its id or its header (ignoring case when nothing matches exactly). Keywords ignore case. Text columns take `=`, `!=`, `contains`, `startsWith`, `endsWith`; number columns the comparisons; date columns `=`, `!=`, `<` (before), `>` (after) with a date in quotes; boolean columns `= true` or `= false`; every column `blank`. A quote inside a text is doubled (`"say ""hi"""`). An expression is at most 4,000 characters. A mistake changes nothing: the field is marked invalid and the bar says what was expected and where (`Unknown column "Nope" (at character 21)`), which is also announced. A filter the grammar cannot say (lists of values, case-sensitive text, date ranges) leaves the field empty and is still shown in words.

### Row filter: rows by id

`rowFilter` names the rows to keep, or to leave out, by their `rowId` values:

```js
grid.rowFilter = { ids: ['a17', 'b02', 'c44'] };                 // keep these rows
grid.rowFilter = { ids: new Uint32Array(picked), mode: 'exclude' }; // leave these out
grid.rowFilter = null;
```

This is the data-described replacement for a callback filter (`isExternalFilterPresent` / `doesExternalFilterPass` in other grids). The grid never calls page code per row; the page decides which rows it wants — a selection on a map, the result of a search service, rows with unsaved changes — and names them. Whenever the answer changes, assign a new object.

- `ids` is an array or a typed array of at most 1,000,000 ids (more are cut with a warning). Without `rowId` the ids are row indices. Ids are compared as text, unless the id column is a typed number array (then as numbers). Ids that match no row are ignored; an empty `ids` with `mode: 'include'` shows no rows.
- It is combined with all other filters by AND and is evaluated once per list into one byte per row, in the Worker from 50,000 rows.
- It is **not** part of `view` (a view should stay small and the list belongs to the page). `ae-grid-filter` reports it as `rowFilter: { mode, count }`, never the ids. The grid keeps a reference to the array you gave; do not change it in place.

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
| Auto-size this column / Auto-size all columns | Like `autoSizeColumns()`. |
| Hide column | Hides it (not offered for the last visible column). |
| Choose columns… | Opens the [column chooser](#column-chooser). |
| Reset columns | Like `resetColumns()`. |

Sort items are missing for columns with `sortable: false`, filter items for `filterable: false`. The menu follows the WAI-ARIA menu pattern: `role="menu"` with `menuitem` and `menuitemcheckbox` children, ArrowUp/ArrowDown (wrapping), Home/End, type-ahead by first letters, Enter or Space to activate, Escape or Tab to close. Closing returns focus to the header cell; after "Hide column" focus goes to the header that took its place. To remove the button but keep the keyboard menu, hide the part: `ae-grid::part(header-menu-button) { display: none; }`.

### Filter panel

"Filter…" in the menu, a click on the filter mark, F2 on a header cell (without the filter row), or `grid.openColumnFilter(columnId)`. The panel edits exactly the [filter JSON](#filtering) of that column, in one of two ways:

- **Condition**, by column type: a text condition (contains, does not contain, equals, does not equal, starts with, ends with, is blank, is not blank, and "Match case"), a number condition (equals, does not equal, less/greater than, …or equal, between, blank), or a date condition (on, not on, before, after, between, blank). A `between` filter is applied once both bounds are filled in.
- **Values**: a searchable list of the column's distinct values with their row counts, producing `{ kind: 'set', values }`. Counts are over all rows of `data`. Boolean columns only have this mode.

Changes apply as you make them (text fields after a 250 ms pause, or at once on Enter). "Clear" removes the filter.

The values list is counted where sorting and filtering run, so from 50,000 rows on it is counted in the Worker and the page stays responsive. It shows at most the 1,000 most frequent values (ties in ascending value order) and renders only the options in view.

- When all values are listed, every value starts checked, unchecking excludes a value, and checking everything again removes the filter. Unchecking everything keeps no rows.
- When the column has more than 1,000 distinct values, the list says so ("Too many values: the 1,000 most frequent of 250,000 are listed. Only checked values are kept."). Because a set filter can only list what to keep, the list then starts unchecked and the filter keeps exactly the checked values; unchecking everything removes the filter. Values of an existing filter that are not among the listed ones are kept.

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

An empty control means no filter. A control shows the column's current filter, also one set from code, and keeps its operator when you edit the value (a `startsWith` filter stays `startsWith`). A filter the control cannot express (a set of values on a text column, a blank check, …) is shown as a summary button that opens the filter panel.

The controls are not tab stops (the grid stays one tab stop). F2 on a header cell moves into its control; Enter applies at once; Escape discards unapplied typing and returns to the header cell; Alt+ArrowDown opens the filter panel. A press on a control makes its header the active cell.

### Reordering columns

Drag a header to move its column; a line shows where it will be placed and the unpinned columns scroll when the pointer nears their edge. From the keyboard, Ctrl+Shift+ArrowLeft/ArrowRight (⌘ on macOS) on a header cell moves the column one place and announces the new position. Both move a column only among the columns of its own region (left-pinned, unpinned or right-pinned); use the menu to change the region. `grid.moveColumn(columnId, toIndex)` moves to any position of `view.columnOrder`. Escape cancels a drag. With a finger, a drag starts after a long press on the header (see [Touch](#touch)).

### Column chooser

`grid.openColumnChooser()`, or "Choose columns…" in a column menu, opens a searchable list of all columns with a checkbox each. It is a `role="listbox"` with one tab stop: ArrowUp/ArrowDown, Home/End, PageUp/PageDown move, Space or Enter toggles, Ctrl+A toggles all; "Show all" applies to the search results. Only the options in view are rendered, so it stays usable with thousands of columns. The last visible column cannot be hidden.

## Side bar and tool panels

`sideBar` adds a region beside the rows, inside the element, with a tab per tool panel. The rows give up the room: 2.25rem for the tabs, and `--ae-grid-side-bar-width` (19rem, at most 80% of the grid) while a panel is open.

```js
grid.sideBar = true; // both panels, at the inline end, closed
grid.sideBar = { panels: ['columns', 'filters'], open: 'columns', position: 'start' };
grid.sideBar = false;
```

| Key | Values | Default |
| --- | --- | --- |
| `panels` | array of `'columns'`, `'filters'` (order of the tabs) | both |
| `open` | `'columns'`, `'filters'` or `null`: the panel that is open | `null` |
| `position` | `'start'` or `'end'` (inline start or end; mirrored right to left) | `'end'` |

Reading `grid.sideBar` gives `false` or the settings with the panel that is open now. Anything that is not `false`, `true` or an object turns the side bar off with a console warning; unknown panels, an `open` that names no panel and an unknown `position` are ignored with a warning. Opening or closing a panel fires `ae-grid-view-change` with `reason: 'side-bar'`, and [`view`](#view-state) carries `sideBar: { open }` whenever the open panel differs from what the `sideBar` property says, so a saved view restores it.

**Tabs.** The tabs are a vertical tab list: ArrowUp / ArrowDown, Home and End move between them, Enter or Space opens a tab's panel and closes it again when it is the open one. Escape inside a panel returns to its tab.

### Columns panel

- A **tree of all columns** in display order, with [column groups](#column-groups) as branches. It is windowed, so 500 columns cost a few dozen elements. The search field narrows it by header.
- The tree is one tab stop. ArrowUp / ArrowDown, Home, End, PageUp and PageDown move; ArrowRight and ArrowLeft open and close a branch or move to the first child and the parent (mirrored right to left); **Space or Enter** shows or hides the column (on a branch: all its columns; the last visible column stays); **Alt+ArrowUp / Alt+ArrowDown** moves the column one place earlier or later. With a pointer: click a row to toggle it, drag its grip to move it.
- **Row groups** lists the levels of [`group`](#grouping-and-aggregation) with buttons to move a level up or down and to remove it, and a select that adds a column as the innermost level. Dropping a dragged column on the zone does the same. With [tree data](#tree-data) the zone only says that such rows cannot be grouped.
- **Values** lists the columns that have an [`aggregate`](#aggregates) with a select for the function (`sum` and `avg` only for number and boolean columns) and a remove button, and a select that adds a column (`sum` for numbers and booleans, `count` otherwise). A change fires `ae-grid-aggregate-change` with `{ columnId, aggregate, source: 'user' }` (`aggregate` is `null` when it was removed). Where the grid has an `aggregates` property the panel writes `grid.aggregates`; otherwise the aggregate lives in the column definition, so the panel assigns `grid.columns` a copy of your array in which that one definition is replaced by a copy (your objects are not changed; column order, widths and hidden columns are kept). Listen to the event if you keep the definitions yourself.
- **Pivot columns** appears only where the grid has a `pivot` property (it comes with the pivot feature) and edits `grid.pivot.columns` the same way.

Everything the panel does goes through the same paths as the column menu: `ae-grid-column-visibility`, `ae-grid-column-move`, `ae-grid-group` and `ae-grid-view-change` fire with `source: 'user'`, and the panel follows changes made anywhere else.

### Filters panel

One collapsible section per filterable column, in display order. An open section holds the same [filter panel](#filter-panel) as the column menu's "Filter…", so a column has one filter UI. A section whose column is filtered is marked, and its name says so (`Amount, filtered: > 30`); a status line counts the filtered columns. The search field narrows the sections by header, "Clear all" removes every column filter, and "Advanced filter…" opens the [builder](#builder). The section headings are one tab stop: ArrowUp / ArrowDown, Home and End move between them, Enter or Space opens and closes a section. Filters changed elsewhere (header menu, filter row, `grid.filters`, a view) show up in the open sections.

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

`grid.rowNumbers = true` (or the `row-numbers` attribute) adds a column pinned at the inline start that shows each row's position in the view: the first row on display is 1, whatever the sort and filters. Group and total rows count as rows. The column is as wide as the largest number needs, has no menu, cannot be sorted, moved or resized, and is not part of `columns`, `view`, cell ranges, copies or exports. `exportCsv({ rowNumbers: true })` and `exportXlsx({ rowNumbers: true })` write the numbers as a first column, counted over the rows written, whether or not the column is shown.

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

A row has a position of its own only in the order of `data`. While the grid is sorted, filtered (column filters or the quick filter), grouped or showing a tree, rows cannot be moved: the handles are `aria-disabled`, and a drag or Alt+Arrow announces "Rows cannot be moved while the grid is sorted, filtered or grouped". Without `rowId`, a row's id is its index in `data`, so the ids in the event are the positions before the move.

## Conditional formatting

`column.conditional` marks cells by their value, as data:

```js
{ id: 'change', type: 'number', conditional: [
  { when: { op: 'blank' }, tone: 'muted' },
  { when: { op: 'gte', value: 100 }, tone: 'positive', bold: true },
  { when: { op: 'lt', value: 0 }, tone: 'negative' },
] }
```

`when` is a [column filter](#filtering) (`kind` defaults to the column's type; conditions and `{ kind: 'set', values }` both work) and is evaluated with the same rules as filtering: text is compared without case, a date-only bound covers its whole day, blank cells match only `blank`. The first rule a value satisfies applies; a rule has a `tone` (`'positive'`, `'negative'`, `'warning'`, `'info'`, `'muted'`), `bold: true`, or both. At most 20 rules per column are used; rules that are not understood are ignored with a warning. Boolean columns compare `true` and `false` with `equals`.

A toned cell gets `data-tone`, `part="cell tone-<tone>"` and, with `bold`, `data-bold`. **Tone is never color alone:** a mark stands in front of the value (▲ positive, ▼ negative, `!` warning, `i` info; muted text is italic), and the cell is described to assistive technology by the tone's name (`aria-describedby`; the names are the messages `tonePositive` … `toneMuted`). The text keeps the grid's own color, so its contrast stays the grid's: the tone is a 14% tint of `--ae-grid-tone-<tone>-color` over the row background (4.5:1 or better with the default tokens in light and dark). Raise `--ae-grid-tone-strength` only as far as your colors keep that contrast. Formatting is display only: it is not exported or copied.

## Cell tooltips

With `tooltip: true` on a column, a cell whose text does not fit shows the whole text in a tooltip (`role="tooltip"`, `part="tooltip"`) half a second after the pointer rests on it **or the cell gets keyboard focus**; the cell refers to it with `aria-describedby`. Escape closes the tooltip and nothing else; moving on, scrolling, a press or leaving the grid close it too. The pointer can move onto the tooltip without closing it. Cells whose text fits have no tooltip, and touch has none (a long press selects, see [Touch](#touch)). The text is at most 1,000 characters and is set as text.

## Calculated columns

A column with a `formula` shows, in every row, the result of an expression over the other columns of that row. The formula is **data**: a string in a small fixed language that the grid parses itself. It is never run as code (no `eval`, no `Function`), and it can only read columns of its own row.

```js
grid.columns = [
  { id: 'price', type: 'number' },
  { id: 'qty', type: 'number' },
  { id: 'discount', type: 'number' },
  { id: 'net', header: 'Net', formula: '[price] * [qty] * (1 - [discount])', aggregate: 'sum' },
  { id: 'size', header: 'Size', type: 'text', formula: 'IF([net] >= 500, "large", "small")' },
];
```

A calculated column is a column like any other: it sorts, filters (column filters, quick filter, advanced filter), groups, aggregates, is copied and exported, and can be hidden, moved and pinned. It is computed once into a typed column — in the Worker from 50,000 rows, so a million rows with several calculated columns do not block the page — and again only for the rows whose inputs change: `applyEdits()`, an editor, undo and redo update the calculated cells of the row, the columns that read those, the group aggregates and the grand total.

- `[id]` refers to a column by its **id** (also a hidden one, and another calculated column; the order of the definitions does not matter).
- `type` says what the result becomes and defaults to `'number'`. Use `type: 'text'`, `'boolean'` or `'date'` for formulas that give those. A result that does not fit the type is the error `#VALUE!`.
- The column cannot be edited (`editable` is ignored, and `applyEdits()` rejects its cells) and reads no field of `data` (`field` is ignored). `getRow().data` is your data and does not contain calculated values; read them from a copy, an export or the `value` of `ae-grid-cell-focus`.
- Assigning `columns` again with the same formulas computes nothing.

### The formula language

| | |
| --- | --- |
| Numbers | `12`, `0.5`, `.5`, `1e3` (IEEE 754 doubles, as in JavaScript: `0.1 + 0.2` is `0.30000000000000004`) |
| Text | `"text"` or `'text'`; a quote inside is doubled: `"say ""hi"""` |
| Booleans | `TRUE`, `FALSE` |
| Columns | `[columnId]` |
| Arithmetic | `+ - * / % ^`, unary `-` and `+`, parentheses |
| Comparison | `=`, `<>` (or `!=`), `<`, `<=`, `>`, `>=` |
| Logic | `AND`, `OR`, `NOT` |
| Functions | `ROUND(x, digits?)`, `FLOOR(x)`, `CEIL(x)`, `ABS(x)`, `MIN(a, …)`, `MAX(a, …)`, `IF(test, then, else?)`, `COALESCE(a, …)`, `LEN(text)`, `LOWER(text)`, `UPPER(text)`, `TRIM(text)`, `CONCAT(a, …)`, `LEFT(text, n?)`, `RIGHT(text, n?)`, `MID(text, start, n)`, `YEAR(date)`, `MONTH(date)`, `DAY(date)`, `DATEDIFF(from, to, unit?)`, `ISBLANK(x)` |

Keywords and function names ignore case. There are no other functions, no property access, no assignments and no way to name anything but a column.

**Precedence**, lowest first: `OR`; `AND`; `NOT`; comparisons (one per expression: write `(a < b) = c` with parentheses); `+ -`; `* / %`; `^`; unary `-`. Operators of the same level work left to right, also `^` (`2 ^ 3 ^ 2` is `64`), and unary minus binds tighter than `^` (`-2 ^ 2` is `4`), as in spreadsheets.

**Blank cells** (an empty cell, `null`, an empty text):

- In arithmetic a blank counts as `0`; in text functions and `CONCAT` as empty text; in `AND`, `OR`, `NOT` and `IF` as `FALSE`.
- In a comparison a blank equals `0`, the empty text and `FALSE`, and two blanks are equal.
- `MIN` and `MAX` skip blanks (all blank: `0`); `COALESCE` returns its first argument that is not blank; `YEAR`, `MONTH`, `DAY` and `DATEDIFF` of a blank are blank; `ISBLANK` tests for one.
- A result that is blank, or an empty text, is an empty cell. Note that arithmetic never gives a blank: `[a] + [b]` of two empty cells is `0`.

**Kinds of values.** Arithmetic takes numbers, booleans (`TRUE` is 1) and text that is a plain decimal number (`"12"`, `" 1.5e1 "`); any other text is `#VALUE!`. Text functions take anything: numbers as JavaScript prints them, booleans as `true` / `false`. `AND`, `OR`, `NOT` and `IF` take booleans, numbers (0 is false) and the texts `true` / `false`. `AND` and `OR` do not evaluate their right side when the left side decides, and `IF` and `COALESCE` evaluate only what they return.

**Comparisons.** Numbers compare by value, text ignoring case (by UTF-16 code units of the lower-cased text, not by locale), booleans `FALSE < TRUE`. Values of different kinds are never equal and order as number < text < boolean.

**Errors.** A row that cannot be computed shows a marker instead of a value, with an accessible description (`aria-description`) that says why:

| Marker | Meaning |
| --- | --- |
| `#DIV/0!` | Division or remainder by zero (also `0 / 0`). |
| `#VALUE!` | A value of the wrong kind: text in arithmetic, a text that is not a date, a negative length, a result that does not fit the column's `type`, a text longer than 32,767 characters. |
| `#NUM!` | The result is not a finite number (overflow, `0 ^ -1`, a root of a negative number). |

An error in one part makes the whole row's result that error. In a number, date or boolean column an error cell is a blank to sorting, the filters, the quick filter and the aggregates. In a text column the marker is the cell's text.

**Functions in detail.**

- `ROUND(x, digits = 0)` rounds half away from zero, on the value as its first 15 significant digits show it: `ROUND(2.5)` is `3`, `ROUND(-2.5)` is `-3`, `ROUND(1.005, 2)` is `1.01`. Negative `digits` round to tens, hundreds, …. `FLOOR` and `CEIL` round to an integer towards minus and plus infinity.
- `a % b` has the sign of `b` (`-7 % 3` is `2`), as `MOD` has in spreadsheets.
- `LEFT`, `RIGHT` (`n` defaults to 1) and `MID` (`start` counts from 1) count UTF-16 code units, like `LEN`. `TRIM` removes spaces at both ends and reduces runs of spaces inside to one. `LOWER` and `UPPER` do not depend on the locale.
- **Dates** are instants in milliseconds since 1970 (what a `type: 'date'` column gives a formula), so `[due] - [start]` is a number of milliseconds and `[start] + 86400000` is a day later (a blank is 0 in arithmetic, also here: write `IF(ISBLANK([start]), "", [start] + 86400000)` to keep blanks blank). A `type: 'date'` calculated column shows, sorts, filters and exports its instants like a date column of the data. Date functions also take ISO 8601 text (`"2024-03-05"`, `"2024-03-05T10:30:00Z"`); a date without a time is midnight UTC. `YEAR`, `MONTH` and `DAY` are in UTC. `DATEDIFF(from, to, unit = "day")` gives whole units from `from` to `to`, negative when `to` is earlier: `"second"`, `"minute"`, `"hour"`, `"day"`, `"week"` are elapsed time; `"month"` and `"year"` are completed calendar months and years in UTC (`DATEDIFF("2024-01-31", "2024-03-01", "month")` is `1`).

**Integers beyond 2^53 are rejected**, not computed approximately: a formula that reads a number column holding such integers (`BigInt` values, a `BigInt64Array`, decimal strings of 16 or more digits) is not computed at all. The column shows `#NUM!` and reports the issue `big-integer`, also when such a value is written into the column later; it then stays rejected until `data` is assigned again. Number literals in a formula are doubles.

### Limits and issues

A formula has at most 1,000 characters and 500 parts (values, operators and calls), parentheses and calls nest at most 48 deep, a function takes at most 50 arguments, at most 16 calculated columns may build on one another, and a grid computes at most 64 calculated columns (the first 64 in `columns`). A formula outside these limits, with a mistake, or that refers to itself (directly or through other columns) is not computed: every cell of the column shows a marker, and `grid.formulaIssues` lists the column.

| `code` | Marker | Meaning |
| --- | --- | --- |
| `syntax` | `#ERROR` | The formula cannot be read; `position` is the character (from 1) where reading stopped. |
| `unknown-function` | `#NAME?` | It calls a function that does not exist, or uses a bare word (columns are written in brackets). |
| `unknown-column` | `#REF!` | It refers to a column id that does not exist. |
| `arguments` | `#ERROR` | A function has too few or too many arguments. |
| `too-long`, `too-complex`, `too-deep` | `#ERROR` | Over one of the limits above. |
| `too-many` | `#ERROR` | The grid already has 64 calculated columns before this one. |
| `cycle` | `#CYCLE!` | Calculated columns refer to each other in a circle; every column of the circle is listed. |
| `depends-on-error` | `#REF!` | It reads a calculated column that has an issue. |
| `big-integer` | `#NUM!` | It reads a column with integers beyond 2^53. |

```js
grid.formulaIssues;
// [{ columnId: 'net', code: 'syntax', message: 'The formula cannot be read', position: 15 }]
grid.addEventListener('ae-grid-formula-issues', (event) => show(event.detail.issues));
```

`ae-grid-formula-issues` fires whenever the list changes (also when it becomes empty), and the number of columns in it is announced. A `formula` that is not a non-empty string is ignored with a console warning and the column is an ordinary one.

**Copying and exporting.** A numeric, date or boolean result is a number, a date or a boolean in copies and exports, written as a data column of that type writes it. A text result is text shaped by data: with `guardFormulas` (the default for CSV) a text result or an error marker that starts with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'`, in the plain-text and the HTML flavour of a copy and in CSV, like any text cell.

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
- **Sums are exact.** `sum` is the mathematically exact sum of the stored doubles, rounded once (the method of Python's `math.fsum`), so it does not depend on row order or on the sort, and it is the same for a group, its parent and the grand total computed over the same rows: `0.1` ten times sums to `1`, and `1e16 + 1 − 1e16` to `1`. Plain left-to-right addition differs from this in the last digits when values are not exactly representable. `avg` is that sum divided by the count. A sum containing `Infinity` is `Infinity` (`null` when both infinities occur).
- **Integers beyond 2^53.** In a number column that holds big integers (BigInt values, a `BigInt64Array`/`BigUint64Array`, or strings of 16 or more digits), `sum` is computed with BigInt and reported as a `bigint` while every value is an integer, and `min`, `max` and `countDistinct` compare exactly. `avg` of such a column is the exact sum converted to a double, divided by the count.
- `min`, `max`, `first` and `last` report the cell's original value (for example your `Date` object or ISO string), and show it formatted like a cell.
- `sum` and `avg` on a text or date column, and unknown function names, are ignored with a warning.

Aggregates are shown through the column's `format`; `count` and `countDistinct` are shown as plain integers. On a group row and the total row each aggregate sits under its column and follows it when the column is moved, resized or hidden; aggregates of pinned columns stay pinned while the row scrolls sideways. The group's label takes the space before the first aggregate (at least 160 px), so an aggregate on the very first column is covered by it.

### Grand total

`grid.grandTotal = true` adds one row after all others (`getRowKind(grid.rowCount - 1) === 'total'`) with the number of filtered rows and every column's aggregate over them. It works with and without `group`. It is the last row of the view and scrolls with it (Ctrl+End reaches it); it is not pinned.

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
- Every row is an ordinary data row with all its cells, selectable and reported by `getRow()` as before, plus `tree`:

```js
grid.getRow(1);
// { rowId: 'no', data: { … }, tree: { level: 1, childCount: 1, descendantCount: 1, expanded: false, parentId: 'eu' } }
```

- The first visible data column shows the hierarchy: its cells are indented by `--ae-grid-group-indent` per level and carry the toggle.
- **Sorting** orders siblings; children stay under their parent. **Filters** keep every row that passes and all its ancestors, so a match is always shown in its place in the tree. `filteredRowCount` counts those rows.
- **Expanding and collapsing** work like groups: rows start collapsed (roots only), `expandAll()`, `collapseAll()`, `setRowExpanded(rowIndex, expanded)` and `setGroupExpanded([rowId], expanded)`, the keys in [Keyboard](#keyboard), and a press on the toggle. `ae-grid-expand` reports `path: [rowId]`. The state is `view.expansion` with row ids as one-element paths (`{ default: 'collapsed', toggled: [['eu'], ['no']] }`), bounded like group expansion. Opening and closing never recomputes the tree.
- The tree is built where sorting runs (the Worker from 50,000 rows): one million rows work, and the DOM stays at the visible rows.
- `tree` is a property like `rowId` (it says what the data means) and is not part of `view`. While `tree` is set, `group`, column aggregates and `grandTotal` are not applied. Setting or clearing `tree` clears the remembered expansion.
- Not included: a path field (`['Europe', 'Norway']`) as the parent relation, aggregates rolled up the tree, and loading children on demand.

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
  // collapsedColumnGroups: ['facts']                            only while a column group is collapsed
  // advancedFilter: { op: 'and', conditions: [...] }           only while an advanced filter is set
  // sideBar: { open: 'columns' }                               only while the side bar shows another panel than `grid.sideBar` says
}
```

The three grouping keys are left out of the view while they have their default values, and a view without them restores "not grouped".

Assigning `grid.view = saved` restores exactly that view; reading it back gives an equal object. Assignment replaces the whole view: a key that is left out returns to what the column definitions say (`grid.view = {}` resets everything). Use the `sort`, `filters` and `quickFilter` properties to change one aspect.

Columns are displayed as left-pinned, then unpinned, then right-pinned columns, each group in `columnOrder`.

`columnOrder`, `columnWidths`, `pinned` and `hidden` are what the column menu, dragging, the column chooser and `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns` and `resetColumns` change. The filter row setting (`filterRow`) is a property of the grid, not part of the view.

Validation: unknown column ids, entries of the wrong type and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut; at most 8 group levels and 2,000 toggled groups are used, and key paths that are not arrays of strings, finite numbers, booleans or `null` are dropped. A filter for a filterable column that cannot be understood is kept as `{ kind: 'invalid' }` and matches no rows (see [Filtering](#filtering)). Each problem is reported once with `console.warn`. Nothing in a view can execute code.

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

`endRow` and `endColumn` default to the start. Reading `ranges` always gives all four members, with `startRow <= endRow` and `startColumn` displayed before `endColumn`. Every effective change fires `ae-grid-range-change` with `{ ranges, cellCount, source }`.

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
- Several ranges are copied one under the other, in the order they were made. Group rows and the total row are skipped unless `groupRows` is set.
- Ctrl/⌘+C also copies the ranges while focus is on a header cell, for example right after a column menu closed. Inside a filter input, a popup or a cell editor it copies that control's own text.

Options, for one call (`grid.copy(options)`) or as defaults for Ctrl/⌘+C (`grid.clipboardOptions = options`):

| Option | Default | Meaning |
| --- | --- | --- |
| `values` | `'formatted'` | `'formatted'`: the text shown in the cells. `'raw'`: unformatted values: numbers as digits (`-1234.5`), booleans as `true`/`false`, dates as ISO 8601, text as stored. |
| `headers` | `false` | Put the column headers in the first line. |
| `html` | `true` | Also write the `text/html` table. |
| `guardFormulas` | `false` | Prefix text cells that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`. |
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
| `scope` | `'view'` | `'view'`: every data row of the view, whether or not its group is expanded. `'range'`: the selected ranges, one under the other (the active cell when there is none); the header row comes from the first range. |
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
| `guardFormulas` | `true` | Prefix text cells (and headers) that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`, following the OWASP guidance on CSV injection. Cells that hold a number, date or boolean are never prefixed, so `-5` stays a number. |

XLSX (`exportXlsx`) is written by the grid itself, with no dependency: a ZIP container with one worksheet, inline strings, and styles.

| Option | Default | Meaning |
| --- | --- | --- |
| `sheetName` | `'Sheet1'` | Characters a sheet name cannot contain are removed; at most 31 are used. |
| `compress` | `true` | Deflate the worksheet with the browser's `CompressionStream`. Without it (or with `false`) the file is stored uncompressed and is several times larger. |

- With `values: 'raw'`, number columns become numeric cells, date columns date cells (serial numbers with a `yyyy-mm-dd` or `yyyy-mm-dd hh:mm:ss` format), boolean columns boolean cells, everything else text. Currency, percent and fixed-fraction number formats become the matching number format of the cell. A value that does not fit its column's type is written as text.
- Dates are written as their UTC wall-clock time; a sheet has no time zones.
- Text is stored as inline strings, which a spreadsheet never evaluates, so XLSX needs no formula guard. Characters XML cannot hold are removed and text is cut at 32,767 characters, the limit of a cell.
- Integers beyond 2^53 are written as text so that no digit is lost; `NaN` and infinities are left empty.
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
| `kind` | `'text' \| 'number' \| 'date' \| 'boolean' \| 'select'` | – | The control. Default: the column's `type`. |
| `options` | `{ value, label? }[]` | `select` | The choices, at most 1,000. `value` is a string, number, boolean or `null`; `label` defaults to the value as text. A `select` editor without usable options falls back to the column's type. |
| `required` | `boolean` | all but `boolean` | An empty value is rejected. Default `false`. |
| `min`, `max` | `number`; for dates an ISO 8601 string or epoch milliseconds | `number`, `date` | Inclusive bounds. If `min` is greater than `max`, `min` is ignored. |
| `step` | `number` > 0 | `number` | The value must be `min` (or 0) plus a whole multiple of `step`. |
| `maxLength` | `number` | `text` | Longest accepted text, 1–100,000. Default 10,000; at most 256 when `pattern` is set. |
| `pattern` | `string` | `text` | Regular expression source that the whole text must match (empty text is checked by `required` only). See below for what is refused. |
| `patternMessage` | `string` | `text` | Message shown and announced when `pattern` does not match. |

| `kind` | Control | Value produced |
| --- | --- | --- |
| `text` | text input | The text as typed: a string, `''` when emptied. |
| `number` | text input (`inputmode="decimal"`) | A number; `null` when emptied. |
| `date` | `<input type="date">` | The chosen calendar day (UTC), in the form the cell had: epoch milliseconds if the old value was a number, a `Date` if it was a `Date`, otherwise the string `YYYY-MM-DD`; `null` when emptied. A time of day in the old value is dropped. |
| `boolean` | checkbox | `true` or `false`; `1` or `0` if the old value was a number; `'true'` or `'false'` if it was one of those strings. |
| `select` | `<select>` | The chosen option's `value` in its own type. Unless `required`, an empty choice is offered, which produces `null`. |

Numbers are read as they are written in the grid's `locale`: its decimal separator (a `.` is also accepted where it cannot be a grouping separator), grouping separators in their proper places, the locale's digits, a leading sign, an exponent (`1e3`) and a trailing percent sign (`12%` is `0.12`). With `locale="de-DE"`, `1.234,5` is 1234.5 and `1.5` is rejected; with `en-US` it is the other way round. Nothing is guessed. The editor shows the stored number with every digit, the locale's decimal separator and no grouping, whatever the column's `format`.

A `pattern` is checked on the main thread, so a pattern that could take too long to match is ignored with a warning: one with backreferences, with a repeated group that contains a repetition of variable length or an alternation (`(a+)+`, `(a|ab)*`), or with so many optional and repeated parts that they combine in more than about a million ways (four open-ended repetitions such as `\w+`, or more than twenty optional parts). The check is conservative and also refuses some harmless patterns; everyday ones such as `[A-Z]{2}-\d{4}` or `\S+@\S+\.\S+` pass. Text checked against a pattern is limited to 256 characters.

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

`applyEdits()` writes each value as given (`undefined` as `null`), as described in the table above, in both edit modes, whatever the column's `editable`, read-only fields and editor rules say: it is your code's write. It dispatches no `ae-grid-cell-edit`, so calling it from that event's listener cannot loop. Edits whose value equals the current one (or are both empty) are skipped. `applied` is the number of cells that changed. `rejected` lists up to 1,000 edits that were not written, each `{ rowId, columnId, reason }` with `reason` one of `unknown-row`, `unknown-column`, `not-writable` (see above) and `invalid-value` (the value cannot be stored there, for example text in a typed array). One call takes at most 100,000 edits and is one undo step. It works once the grid has rendered. Before the grid has rendered for the first time (`await grid.whenIdle()` after adding it to the document) `applyEdits()`, `undo()` and `redo()` change nothing.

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
| **Advanced filter** | |
| `advTitle` | `Advanced filter` |
| `advBarLabel` | `Advanced filter` |
| `advExpressionLabel` | `Advanced filter expression` |
| `advExpressionHint` | `[Column] = value AND ([Other] > 1 OR NOT [Third] blank)` |
| `advNone` | `No advanced filter` |
| `advEdit` | `Edit…` |
| `advApply` | `Apply` |
| `advCancel` | `Cancel` |
| `advAnd` | `AND` |
| `advOr` | `OR` |
| `advNot` | `NOT` |
| `advMatchLabel` | `Match` |
| `advMatchAll` | `All of (AND)` |
| `advMatchAny` | `Any of (OR)` |
| `advMatchNone` | `Not all of (NOT)` |
| `advGroupLabel` | `Group, level {level}` |
| `advConditionLabel` | `Condition {index}` |
| `advColumn` | `Column` |
| `advOperator` | `Operator` |
| `advAddCondition` | `Add condition` |
| `advAddGroup` | `Add group` |
| `advRemoveCondition` | `Remove condition` |
| `advRemoveGroup` | `Remove group` |
| `advOpIsTrue` | `Is true` |
| `advOpIsFalse` | `Is false` |
| `advIncomplete` | `Fill in or remove the marked conditions` |
| `advParseError` | `{message} (at character {position})` |
| `advErrColumn` | `Expected a column name, such as [Name]` |
| `advErrUnknownColumn` | `Unknown column "{name}"` |
| `advErrOperator` | `Expected =, !=, <, <=, >, >=, contains, startsWith, endsWith or blank` |
| `advErrOperatorType` | `This operator cannot be used with the column "{name}"` |
| `advErrValue` | `Expected a value` |
| `advErrNumber` | `Expected a number` |
| `advErrDate` | `Expected a date` |
| `advErrBoolean` | `Expected true or false` |
| `advErrParen` | `Expected a closing parenthesis` |
| `advErrEnd` | `Expected AND, OR or the end of the expression` |
| `advErrUnclosed` | `A quote or bracket is not closed` |
| `advErrCharacter` | `Unexpected character` |
| `advErrTooComplex` | `The expression is too long or nested too deep` |
| **Side bar** | |
| `sideBarLabel` | `Tool panels` |
| `sideColumns` | `Columns` |
| `sideFilters` | `Filters` |
| `sideColumnsHint` | `Space shows or hides a column; Alt+Up and Alt+Down move it` |
| `sideMoveEdge` | `The column cannot move further` |
| `sideRowGroups` | `Row groups` |
| `sideAddRowGroup` | `Group rows by…` |
| `sideNoGroupsInTree` | `Rows of tree data cannot be grouped` |
| `sideGroupMoved` | `Moved the group level {column}` |
| `sideValues` | `Values` |
| `sideAddValue` | `Aggregate a column…` |
| `sideAggregateOf` | `Aggregate of {column}` |
| `sideAggregateSet` | `{column}: {aggregate}` |
| `sideAggregateRemoved` | `{column} is no longer aggregated` |
| `sidePivotColumns` | `Pivot columns` |
| `sideAddPivotColumn` | `Pivot by…` |
| `sideMoveUp` | `Move {column} up` |
| `sideMoveDown` | `Move {column} down` |
| `sideRemoveFrom` | `Remove {column} from {zone}` |
| `sideSearchFilters` | `Search filters` |
| `sideClearAll` | `Clear all` |
| `sideAdvanced` | `Advanced filter…` |
| `sideNoFilters` | `No column filters` |
| `sideFilterCount` | `{count} columns filtered` |
| `sideFilterCount#one` | `{count} column filtered` |
| `sideFilterActive` | `{column}, filtered: {filter}` |
| `sideFiltersCleared` | `All column filters cleared` |
| **Calculated columns** | |
| `formulaSyntax` | `The formula cannot be read` |
| `formulaUnknownColumn` | `The formula refers to the unknown column "{name}"` |
| `formulaUnknownFunction` | `The formula uses the unknown function "{name}"` |
| `formulaArguments` | `Wrong number of arguments for {name}` |
| `formulaTooLong` | `The formula is longer than 1,000 characters` |
| `formulaTooComplex` | `The formula has too many parts or is nested too deep` |
| `formulaCycle` | `The formula refers to itself, directly or through other columns` |
| `formulaTooDeep` | `Too many calculated columns build on one another` |
| `formulaTooMany` | `The grid computes at most 64 calculated columns` |
| `formulaDependsOnError` | `The formula reads the column "{name}", which cannot be computed` |
| `formulaBigInteger` | `The formula reads a column with integers beyond 2^53` |
| `formulaDivisionByZero` | `Division by zero` |
| `formulaWrongValue` | `A value of the wrong kind for this formula` |
| `formulaNotANumber` | `The result is not a number that can be shown` |
| `formulaIssuesFound` | `{count} calculated columns cannot be computed` |
| `formulaIssuesFound#one` | `{count} calculated column cannot be computed` |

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

The grid is a single tab stop: the active cell has `tabindex="0"`, every other cell `-1`, and DOM focus is on the cell itself. The active row is kept in the DOM while it is scrolled out of the window, so focus is never lost; the next key continues from that cell and scrolls it back into view.

| Key | Action |
| --- | --- |
| Arrow keys | Move one cell. ArrowUp from the first row enters the header row; ArrowDown from a header enters the first row. |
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
| `ae-grid-cell-focus` | `{ rowIndex, rowId, columnId, columnIndex, value }` | The active cell changed. `rowIndex` `-1` (with `rowId` `null`, `value` `undefined`) is the header row; `columnIndex` is one-based. |
| `ae-grid-cell-click` | `{ rowIndex, rowId, columnId, value }` | A body cell was clicked. |
| `ae-grid-column-resize` | `{ columnId, width, source }` | A column was resized: once at the end of a drag, per keyboard step or `setColumnWidth` call, and once per column that auto-sizing changed. |
| `ae-grid-column-move` | `{ columnId, fromIndex, toIndex, columnOrder, source }` | A column moved. Indices are positions in `view.columnOrder`. |
| `ae-grid-column-visibility` | `{ columnId, visible, hidden, source }` | A column was shown or hidden; `hidden` lists all hidden ids. One event per column. |
| `ae-grid-column-pin` | `{ columnId, pin, pinned, source }` | A column was pinned (`'left'`, `'right'`) or unpinned (`null`); `pinned` is `{ left, right }`. |
| `ae-grid-view-change` | `{ view, reason, source }` | Any part of `view` changed. `reason` is `'sort'`, `'filter'`, `'column-resize'`, `'column-state'` (order, visibility, pins, auto-size, reset), `'group'` (`group` or `grandTotal`), `'column-groups'` (a column group was collapsed or expanded), `'expand'` or `'view'` (assignment of `view`). |
| `ae-grid-group` | `{ group, rowCount, source }` | The group levels changed and have been applied. `rowCount` is the number of rows on display. |
| `ae-grid-expand` | `{ rowIndex, path, expanded, rowCount, source }` | A group was expanded or collapsed (`rowIndex`: its display position, `path`: its key path), or all groups were (`rowIndex` `-1`, `path` `null`). `rowCount` is the number of rows on display afterwards. |
| `ae-grid-render` | `{ firstRow, lastRow, rowCount }` | The rendered window or its content changed (`firstRow`/`lastRow` are `-1` with no rows). Fires often while scrolling. |
| `ae-grid-range-change` | `{ ranges, cellCount, source }` | The cell ranges, or the number of cells in them, changed. Fires for every cell a drag crosses. `source` is `'api'` also when a new view or column layout cut or dropped a range or changed its `cellCount`. |
| `ae-grid-copy` | `{ rowCount, columnCount, cellCount, written, truncated, source }` | A copy finished. `written` is `false` when the browser refused the clipboard. |
| `ae-grid-paste` | `{ changes, rejected, range, truncated, source }` | Text was pasted. **Cancelable.** With `editMode="request"` the grid does not apply the changes; with `"apply"` it writes them after the event unless a listener called `preventDefault()`, and adds `applied` (see [Paste](#paste)). |
| `ae-grid-export` | `{ format, rowCount, columnCount, size, truncated }` | `exportCsv()` or `exportXlsx()` finished. |
| `ae-grid-export-progress` | `{ operation, rowsDone, rowCount }` | Progress of an export or a large copy (`operation` is `'csv'`, `'xlsx'` or `'copy'`), about ten times a second. |
| `ae-grid-cell-edit` | `{ rowId, rowIndex, columnId, oldValue, newValue, source }` | A cell value is about to change: an editor was committed or a cell is cleared with Delete (`source: 'user'`), or a write is being undone or redone (`'undo'`, `'redo'`). Cancelable; see [Who writes the data](#who-writes-the-data). `rowIndex` is the row's position in the view, `-1` when it is filtered out. `applyEdits()` and a paste do not fire it. |
| `ae-grid-column-group-toggle` | `{ groupId, collapsed, collapsedColumnGroups, source }` | A column group was collapsed or expanded; `collapsedColumnGroups` lists all collapsed group ids afterwards. |
| `ae-grid-row-move` | `{ rowId, fromIndex, toIndex, beforeRowId, source }` | A row is about to move (handle drag, Alt+ArrowUp/ArrowDown). **Cancelable.** Indices are positions in the view; `beforeRowId` is the row it lands in front of, `null` at the end. With `editMode="apply"` the grid then moves it in `data`. See [Moving rows](#moving-rows). |

Advanced filter: `ae-grid-filter` also fires when `advancedFilter` or `rowFilter` changes, and its detail then carries `advancedFilter` (the validated filter) and `rowFilter` (`{ mode, count }`) while they are set; both keys are left out while there is none. The builder and the bar report `source: 'user'`.

Side bar: `ae-grid-view-change` has the additional reason `'side-bar'` (a tool panel was opened or closed), and `ae-grid-aggregate-change` (`{ columnId, aggregate, source }`) fires when the Values zone of the Columns panel sets or removes (`null`) a column's aggregate.

Calculated columns: `ae-grid-formula-issues` (`{ issues }`) fires when the list of calculated columns that cannot be computed changes; see [Limits and issues](#limits-and-issues).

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
         └─ [part="range"]      one per cell range, aria-hidden, drawn over the rows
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

With tree data the host's role is also `treegrid`. Rows keep their cells; each row has `aria-level`, `aria-posinset`, `aria-setsize`, and `aria-expanded` when it has children. The cell that shows the hierarchy has the class `tree-cell` and `data-tree="open" | "closed" | "leaf"`; its toggle is drawn in the cell's padding (`::part(cell)` rules apply to it as to any cell).

- `aria-level` is 1 for the outermost groups; `aria-posinset`/`aria-setsize` give a group's position among its siblings and a row's position in its group.
- An aggregate's text is preceded by a visually hidden name (`Total sum: `), so `textContent` of a `group-value` is, for example, `Total sum: $56,184.94`.
- A row's position in the view is `aria-rowindex - 2` (the header row is 1). `data-row-id` is the row's id. With [column groups](#column-groups) there is one more header row per group level, and the position is `aria-rowindex - 2 - levels`.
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

Column groups: `header-group-row`, `header-group-cell`, `header-group-label`, `header-group-toggle`.

Row features: `row-drag-handle`, `row-drop-indicator`, `tooltip`, and `tone-positive`, `tone-negative`, `tone-warning`, `tone-info`, `tone-muted` (in addition to `cell`).

Touch: `range-handle`. Busy indicator: `busy`, `busy-label`.

Advanced filter: `chrome` (the row that holds the bar and the side bar), `advanced-filter-bar`, `advanced-filter-input`, `advanced-filter-summary`, `advanced-filter-popup` (the builder dialog, also `popup`), `advanced-filter-builder`.

Side bar: `side-bar`, `side-tabs`, `side-tab`, `side-panel`, `side-panel-content`, `side-tree`, `side-zone`, `side-chip`, `side-sections`, `side-section`, `side-section-head`. The filter panel inside a section has its usual parts.

Column menu and filter UI: `header-menu-button`, `filter-indicator`, `filter-cell`, `filter-input`, `filter-summary`, `popup` (every popup; menus also have `menu`, filter popups `filter-popup`, the chooser `chooser-popup`), `menu-item`, `menu-separator`, `filter-panel`, `column-chooser`, `popup-title`, `popup-input`, `popup-button`, `popup-note`, `list`, `list-option`, `drag-ghost`, `drop-indicator`.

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
| `--ae-grid-row-number-fg`, `--ae-grid-row-drag-handle-color` | Row number text and row drag handle |
| `--ae-grid-tone-positive-color`, `--ae-grid-tone-negative-color`, `--ae-grid-tone-warning-color`, `--ae-grid-tone-info-color` | Tint of [conditionally formatted](#conditional-formatting) cells (defaults `--ae-color-success`, `--ae-color-error`, `--ae-color-warning`, `--ae-color-info`) |
| `--ae-grid-tone-strength` | How much of the tone color is mixed over the row background (default `14%`) |
| `--ae-grid-tone-positive-fg`, `--ae-grid-tone-negative-fg`, `--ae-grid-tone-warning-fg`, `--ae-grid-tone-info-fg`, `--ae-grid-tone-muted-fg` | Color of the mark in front of the value (default: the text color); for `muted`, of the text |
| `--ae-grid-tone-bold-weight` | Weight of `bold` cells (default `700`) |
| `--ae-grid-tooltip-bg`, `--ae-grid-tooltip-fg` | Cell tooltip (default: text color as background, inverse text) |
| `--ae-grid-range-handle-color` | Knob of the range handles on touch screens (default: the range border color) |
| `--ae-grid-busy-color` | Busy indicator bar (default: the accent color) |
| `--ae-grid-chrome-bg`, `--ae-grid-chrome-fg` | Advanced filter bar and side bar (default: the header colors) |
| `--ae-grid-expression-font-family` | Typed expression in the advanced filter bar (default: `ui-monospace, monospace`) |
| `--ae-grid-side-bar-width` | Width of the side bar while a tool panel is open (default `19rem`; never more than 80% of the grid) |
| `--ae-grid-formula-error-color` | Text of a calculated cell that shows an error marker (default: the danger color) |

Row backgrounds must be opaque, because pinned cells take their background from the row.

Density: set `row-height` and, if wanted, `--ae-grid-cell-padding-x` and `--ae-grid-font-size`.

```html
<ae-grid row-height="24" style="--ae-grid-cell-padding-x: 0.5rem; --ae-grid-font-size: 0.75rem"></ae-grid>
```

## Performance notes

- Sorting and filtering run on the main thread below 50,000 rows and in a Worker from there on. The Worker is created from an inline Blob; if that is not possible (for example a Content Security Policy without `worker-src blob:`) or the Worker fails, the grid warns once and does the work on the main thread.
- The first sort or filter on a column extracts that column's values once and sends them to the Worker; later operations on the same column reuse them. Both the reading of the rows (also the look at a number column that decides whether it holds integers beyond 2^53) and the hand-over are done in slices of a few milliseconds, at most about 8 ms in a row, with a pause for input and painting in between, so a million values do not block the page. The aim is that no task of the grid around a Worker operation reaches 50 ms; rendering the result is one paint of the visible rows.
- While the Worker is busy the grid has `aria-busy="true"`, and after 150 ms a [busy indicator](#busy-indicator) shows.
- Sorting is a stable radix sort over numeric keys; text is first reduced to collation ranks, so the collator runs once per distinct string, and it runs on strings that are already in code-unit order, which saves most of its comparisons. Ranks are kept per column and collation, so reversing a sort or sorting again is immediate.
- Text filters and the quick filter decide once per distinct value for columns with repeated values. The quick filter does not look at columns whose text cannot contain a word (a letter in a number, say), searches the numbers and dates of a column as one text, and stops at the first column that contains the word.
- Number columns containing integers beyond 2^53 are ranked exactly on the main thread before sorting; an exact number filter on such a column is evaluated on the main thread (in slices when it runs for the Worker).
- Grouping and aggregation run in the same place as sorting (the Worker from 50,000 rows). The result comes back as typed arrays describing the group tree, so hundreds of thousands of groups cost a few megabytes, not objects. Expanding or collapsing costs one step per visible group and no work per data row; the DOM stays at the visible rows.
- Every aggregate of every group is computed from the group's own rows, so each group level costs one more pass over the rows per aggregated column.
- Editing: a write updates the cached sort and filter keys of the written cells, here and in the Worker, and the view is recomputed only when the current sort, filters, quick filter, grouping or aggregates read the edited column. One edit in a million sorted, filtered and grouped rows is one Worker run.
- Tree data: parents are resolved once per `data` (a lookup by id for every row), then each sort or filter lays the rows out again in the Worker. With `rowId` set and a million rows, the lookup of a row by id for `setGroupExpanded` and for restoring `view.expansion` builds an id index on first use.

### Busy indicator

A sort, filter, quick filter or grouping that runs in the Worker (from 50,000 rows) sets `aria-busy="true"` on the grid at once. If it is still running 150 ms later, a thin bar appears under the header (`part="busy"`) with a small label (`part="busy-label"`, "Working…"), and the live region says "Working, please wait" once; the result is announced as usual when it arrives. Operations that finish sooner show nothing, so quick ones do not flash. The indicator is positioned over the grid: it takes no space, moves nothing and does not intercept the pointer, and the rows stay usable underneath. With `prefers-reduced-motion: reduce` the bar is whole and still. The `loading` property keeps its own overlay; the indicator is for the grid's own work.

The texts are the messages `working` and `workingAnnounce`; the color is `--ae-grid-busy-color` (default: the accent color).

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridAggregate`, `AeGridGroupItem`, `AeGridGroupKey`, `AeGridExpansion`, `AeGridGroupInfo`, `AeGridRowInfo`, `AeGridTree`, `AeGridTreeInfo`, `AeGridRange`, `AeGridResolvedRange`, `AeGridCopyOptions`, `AeGridCopyResult`, `AeGridPasteChange`, `AeGridPasteRejection`, `AeGridPasteOptions`, `AeGridExportOptions`, `AeGridCsvExportOptions`, `AeGridXlsxExportOptions`, `AeGridEditor`, `AeGridEditorKind`, `AeGridEditorOption`, `AeGridEdit`, `AeGridApplyEditsResult`, `AeGridRejectedEdit`, and one `…EventDetail` type per event.

## Not yet supported

Cell spanning (merging vertically adjacent cells with equal values, or cells across columns: `rowSpan` / `colSpanField` are not implemented and are ignored), big-integer arithmetic in formulas, cut and a fill handle for cell ranges, an aggregate chooser in the column menu, pivoting, tree data from a path field and aggregates rolled up a tree, a pinned (always visible) total row, dragging a whole column group, merged cells for group headers in XLSX, moving several rows at once or moving rows while sorted, filtered or grouped, text wrapping with automatic row heights, conditional formats in exports, server-side or infinite row sources, master/detail, variable row heights, and custom cell renderers. The internals are laid out for these; see `INTERNALS.md` in the repository.

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
