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
- **Charts as data.** A cell range or a pivot charted as SVG by the grid itself: columns, bars, lines, areas, pie, donut and scatter that follow filter, sort and edits, with a keyboard path through the points and a data table. See [Charts](#charts).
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

### Smaller bundles: the core and one entry per feature

`@aetherui-kit/grid` and `@aetherui-kit/grid/define` load every feature. A page that uses a few of them can import the element from `@aetherui-kit/grid/core` and add features one by one. Each feature is an import with no exports; import it before the first `<ae-grid>` is created.

```js
import { defineAeGrid } from '@aetherui-kit/grid/core';
import '@aetherui-kit/grid/features/column-menu';
import '@aetherui-kit/grid/features/grouping';
defineAeGrid();
```

The core has rows, columns and virtual scrolling, pinned and resizable columns, sorting, `filters` and `quickFilter`, row selection, `view`, and the keyboard model. Bundled and minified it is about 305 KB (97 KB gzip), against 955 KB (319 KB gzip) for everything; the right-hand column says what each feature adds to it. A feature brings its styles and its message texts with it: the core keeps the rules of the elements it renders itself and the texts it shows itself.

| Import | Adds | Minified |
| --- | --- | --- |
| `@aetherui-kit/grid/features/column-menu` | Header menus, filter panels, column reordering, hiding and pinning from the header, the column chooser | 65 KB |
| `@aetherui-kit/grid/features/advanced-filter` | `advancedFilter`, `advancedFilterBar`, the builder, `rowFilter` | 45 KB |
| `@aetherui-kit/grid/features/side-bar` | `sideBar` with the Columns and Filters tool panels | 66 KB |
| `@aetherui-kit/grid/features/column-groups` | `columnGroups` and the header rows above the column headers | 15 KB |
| `@aetherui-kit/grid/features/grouping` | `group`, aggregates in group rows, `grandTotal`, `tree` | 29 KB |
| `@aetherui-kit/grid/features/pivot` | `pivot`; loads `grouping` and `column-groups` | 58 KB |
| `@aetherui-kit/grid/features/pagination` | `pagination` and the pager | 23 KB |
| `@aetherui-kit/grid/features/remote` | `remote`: server-side rows | 73 KB |
<<<<<<< HEAD
| `@aetherui-kit/grid/features/ranges` | Cell ranges, copy, cut and paste, `exportCsv()`, `exportXlsx()`, `exportPdf()`; the Excel and PDF writers load when the first such file is exported | 52 KB |
=======
| `@aetherui-kit/grid/features/ranges` | Cell ranges, copy, cut and paste, `exportCsv()`, `exportXlsx()`, `exportPdf()` | 103 KB |
>>>>>>> origin/main
| `@aetherui-kit/grid/features/touch` | Long-press cell ranges and range handles on touch screens (with `ranges`) | 7 KB |
| `@aetherui-kit/grid/features/editing` | Cell editors, `applyEdits()`, undo and redo | 73 KB |
| `@aetherui-kit/grid/features/sheet` | `fillHandle`, `editBatch`, the richer editors and cell renderers | 42 KB |
| `@aetherui-kit/grid/features/formulas` | Calculated columns (`formula`) | 13 KB |
| `@aetherui-kit/grid/features/context-find-notes` | `contextMenu`, `find`, `notes` | 97 KB |
| `@aetherui-kit/grid/features/detail` | `detail`: master/detail rows | 23 KB |
| `@aetherui-kit/grid/features/pinned-rows` | `pinnedRows` | 10 KB |
| `@aetherui-kit/grid/features/spans` | Merged and wide cells (`rowSpan`, `colSpan`) | 16 KB |
| `@aetherui-kit/grid/features/row-features` | `rowDrag` and row moves, conditional formatting, cell tooltips | 18 KB |
| `@aetherui-kit/grid/features/row-transfer` | `rowDrop`: rows dragged or sent to another grid | 23 KB |
| `@aetherui-kit/grid/features/charts` | `charts`, `charting`; the drawing code loads when a chart is shown | 13 KB |
| `@aetherui-kit/grid/features/status-bar` | `statusBar` | 18 KB |
| `@aetherui-kit/grid/features/components` | Page-registered header content, status items and overlays | 13 KB |
| `@aetherui-kit/grid/features/busy` | The visible "working" bar during a long sort or filter | 2 KB |
| `@aetherui-kit/grid/features/all` | All of the above | |

Sizes are of this build and added one at a time to the core; features share code, so several together add less than their sum.

Without a feature its properties read as switched off (`group` is `[]`, `pagination` is `false`, `contextMenu` is `false`) and its methods do nothing. The first time a page sets such a property or calls such a method, the grid warns once in the console and names the import that is missing; `exportCsv()` and the other methods that return a promise reject. Features are registered per page, not per grid, and a feature imported after a grid was created applies to grids created later.

The code that writes Excel and PDF files (about 52 KB minified, 21 KB gzip) is not part of the `ranges` import: the grid loads it with `import()` when `exportXlsx()` or `exportPdf()` is first called, from the page or from the grid's menu, and a bundler puts it in chunks of its own. The methods are called as before. If the code cannot be loaded (the page is offline, the chunk is gone after a deployment), the promise of the export rejects with an error that says so, an export from the menu reports the failure as it does any other, and the next export tries again.

The grid needs a height. Give the host one (`style="height: 480px"`, a flex or grid track, …); without one it is `24rem` tall (`--ae-grid-height`).

For a short list, `auto-height` makes the grid as tall as its rows instead: no empty space under the last row and no vertical scrolling. It grows to `auto-height-max-rows` rows (1 to 500, default 50) and scrolls beyond that; a `max-height` on the host caps it too. Without rows it is three rows tall. Every row of an auto-height grid is in the DOM, so keep it for lists of up to a few dozen rows. It has no effect while `pagination` uses `pageSize: 'auto'`, which fits the page to the height.

```html
<ae-grid aria-label="Open orders" auto-height></ae-grid>
```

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
| Rows displayed | `grid.rowCount` (rows on display, including group rows and the total row); `grid.filteredRowCount` (data rows that pass the filters); `grid.totalRowCount` (in `data`). With `remote` the last two are one number, the data rows of the server's result: see [Status bar](#status-bar). |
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
| Export | `const blob = await grid.exportCsv()` / `await grid.exportXlsx()`; save as a file: `grid.exportCsv({ downloadFileName: 'orders.csv' })`; with group rows and totals: `grid.exportCsv({ groupRows: true })`; for print: `grid.exportPdf({ orientation: 'landscape', title: 'Orders' })` |
| Which build is this | `AeGrid.version` is the package version. A build handed over as a tarball is made with `pnpm --filter @aetherui-kit/grid build`, then `pnpm pack` in `packages/grid`; the tarball is named `aetherui-kit-grid-<version>-<short commit>.tgz` after the commit it was built from (`git rev-parse --short HEAD`), and contains `dist/`, `README.md`, `LICENSE` and `package.json`. |

## Properties

| Property | Attribute | Type | Default | Notes |
| --- | --- | --- | --- | --- |
| `columns` | `columns` (JSON) | `AeGridColumn[]` | `[]` | See [Columns](#columns). At most 2,000 columns are used. |
| `data` | – | `object[]` or `{ columns, rowCount? }` | `[]` | Never copied. Written only when you ask for it (see [Who writes the data](#who-writes-the-data)). Assign a new value to show data you changed yourself. |
| `autoColumns` | `auto-columns` | `boolean` | `true` | While `columns` is empty, generate the columns from the data. See [Columns from the data](#columns-from-the-data). In markup, `auto-columns="false"` turns it off. |
| `rowId` | `row-id` | `string` | `''` | Field holding a unique string or number per row. Without it the row's index in `data` is its id. |
| `autoHeight` | `auto-height` | `boolean` | `false` | As tall as the rows, up to `autoHeightMaxRows`; see [Install and register](#install-and-register). |
| `autoHeightMaxRows` | `auto-height-max-rows` | `number` | `50` | With `autoHeight`: the most rows the grid grows to show, a whole number from 1 to 500. |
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
| `rowDrop` | `row-drop` | `boolean` | `false` | Takes rows dragged from another grid, or dropped with rows as JSON; fires `ae-grid-row-drop`. See [Rows to another grid or element](#rows-to-another-grid-or-element). |
| `messages` | – | `Record<string, string>` | `{}` | Overrides for the texts the grid shows and announces. See [Localisation](#localisation). |
| `treeIssues` (read-only) | – | `AeGridTreeIssues \| null` | `null` | Tree data: the parent links that were repaired (`{ missingParent, selfParent, cycle }`, each `{ count, rowIds }`), or `null`. See [Tree data](#tree-data). |
| `emptyValues` | `empty-values` | `'blank' \| 'sql'` | `'blank'` | What counts as "no value" in aggregates, group keys and sorting. See [Empty values](#empty-values-blank-or-sql). Not part of `view`. |
| `contextMenu` | – | `boolean \| AeGridContextMenu` | `true` | The menu of body cells: `true` for the default items, `false` for none (the browser's menu shows), or `{ items: [...] }`. See [Cell context menu](#cell-context-menu). |
| `find` | – | `AeGridFind \| null` | `null` | What is being searched for: `{ query, matchCase?, wholeCell?, columns?, expandGroups? }`. See [Find in grid](#find-in-grid). |
| `notes` | – | `AeGridNote[]` | `[]` | Notes on cells: `[{ rowId, columnId, text, author?, time? }]`. See [Cell notes](#cell-notes). |
| `editBatch` | `edit-batch` | `boolean` | `false` | Stages the user's edits until `commitEdits()` or `discardEdits()`. See [Batch editing](#batch-editing). |
| `fillHandle` | `fill-handle` | `boolean` | `false` | Shows a fill handle at the end corner of the selected cells and enables Ctrl/⌘+D and Ctrl/⌘+R. See [Fill handle](#fill-handle). |
| `fillDoubleClick` | `fill-double-click` | `boolean` | `true` | With `fillHandle`: a double click on the handle fills down to the end of the data beside the selection. In markup, `fill-double-click="false"` turns it off. |
| `allowCustomCells` | – | `boolean` | `false` | Lets `cell: { kind: 'custom', name }` columns run renderers registered with `AeGrid.registerCellRenderer`. A property only. See [Cell renderers](#cell-renderers). |
| `allowCustomEditors`, `allowCustomFilters`, `allowCustomHeaders`, `allowCustomToolPanels`, `allowCustomStatusItems`, `allowCustomMenuItems`, `allowCustomOverlays` | – | `boolean` | `false` | One switch per kind of [component](#components): only `true` lets this grid run the components of that kind the page registered. Properties only; not part of `view` or of any JSON. |
| `statusItems` | – | `AeGridStatusItem[]` | `[]` | Items of the status bar drawn by components: `{ kind: 'custom', name, params?, align? }`, at most 20. See [Status items](#status-items). |
| `overlays` | – | `{ loading?, empty? }` | `{}` | Components for the loading and the empty state: each `{ kind: 'custom', name, params? }` or `null`. See [Overlays](#overlays). |
| `advancedFilter` | – | `AeGridAdvancedFilter \| null` | `null` | A filter expression over columns: nested AND / OR / NOT groups of conditions. See [Advanced filter](#advanced-filter). |
| `advancedFilterBar` | `advanced-filter-bar` | `boolean` | `false` | Shows a bar above the header with the advanced filter in words, a field for typing it and an Edit button. |
| `rowFilter` | – | `{ ids, mode? } \| null` | `null` | Keeps or leaves out rows by id. See [Row filter](#row-filter-rows-by-id). Not part of `view`. |
| `sideBar` | `side-bar` (boolean) | `boolean \| { panels?, open?, position? }` | `false` | A collapsible side bar with the Columns and Filters tool panels. See [Side bar and tool panels](#side-bar-and-tool-panels). |
| `pagination` | `pagination` (boolean) | `boolean \| { pageSize?, page?, pageSizes?, pager?, keepGroups? }` | `false` | Shows the rows one page at a time with a pager under them. See [Pagination](#pagination). |
| `charts` | – | `AeGridChart[]` | `[]` | The charts of the grid as data, at most 8; part of `view`. See [Charts](#charts). |
| `charting` | `charting` | `boolean` | `false` | Adds the Chart submenu to the [cell context menu](#cell-context-menu). Charts in `charts` are shown whatever this says. |

Read-only properties: `formulaIssues` (the calculated columns that cannot be computed, see [Calculated columns](#calculated-columns)), `rowCount` (rows on display), `filteredRowCount` (data rows that pass the filters, displayed or inside collapsed groups or on other pages), `totalRowCount` (rows of `data`; with `remote` both are the data rows of the server's result, see [Status bar](#status-bar)), `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the statics `AeGrid.version` and `AeGrid.defaultMessages` (every message key with its default text, see [Localisation](#localisation)).

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. The only animation is the [busy indicator](#busy-indicator); it and any transition you add through parts stop under `prefers-reduced-motion: reduce`.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished, [calculated columns](#calculated-columns) are complete (all that are on display or were read; see there), and the DOM shows the current state, including a scroll position set just before the call and the size the grid has now (the rows that fit a height or width that was changed just before the call, and with `pagination.pageSize: 'auto'` the page size that fits it; the browser itself reports a new size only with its next frame). It does not resolve before the element has been connected to a document for the first time. With `remote` it does not wait for rows the page has not provided yet (see [Server-side rows](#server-side-rows)). |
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
| `getCellSpan(rowIndex, columnId)` | `{ rowIndex, columnId, rowSpan, columnSpan } \| null` | The cell that covers a position: where it starts and how many rows and columns it covers (1 and 1 for a plain cell). `null` outside the view or for a column that is not shown. See [Cell spanning](#cell-spanning). |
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
| `exportPdf(options?)` | `Promise<Blob>` | The current view or the selected ranges as a PDF with searchable text. See [PDF](#pdf). |
| `applyEdits(edits)` | `{ applied, rejected }` | Writes `[{ rowId, columnId, value }, …]` into `data` in place, as one undo step. See [Changing cells from code](#changing-cells-from-code). |
| `provideRows(requestId, { rows, rowCount? })` | `boolean` | Server-side rows: answers an `ae-grid-rows-request`. `false` when the request is outdated or unknown. See [Server-side rows](#server-side-rows). |
| `failRows(requestId, message?)` | `boolean` | Server-side rows: the request failed; its rows show `message` (text, at most 300 characters) and a Retry button. |
| `refreshRows(options?)` | `void` | Server-side rows: drops every loaded row and asks again for what is in view. With `{ groupKeys }` or `{ parentId }` only that level (and the open levels below it) is read again. |
| `applyRowChanges({ add?, addIndex?, groupKeys?, parentId?, update?, remove?, groups? })` | `{ added, updated, removed, missed }` | Server-side rows: shows changes the server already made in the loaded rows, without a request. See [Changes without reading again](#changes-without-reading-again). |
| `refreshDetail(rowId?)` | `void` | With `detail.remote`: reads the detail of a row again, or every detail that is kept. |
| `provideFilterValues(requestId, { values, counts?, truncated? })` | `boolean` | Server-side rows: answers an `ae-grid-filter-values-request`. |
| `setDetailExpanded(rowId, expanded)` | `boolean` | Opens or closes the detail of a row. `false` when nothing changed. See [Master/detail](#masterdetail). |
| `isDetailExpanded(rowId)` | `boolean` | Whether the detail of a row is open. |
| `getDetailElement(rowId)` | `HTMLElement \| null` | The nested `<ae-grid>` (or the list of fields) of an open detail; `null` while the row is outside the rendered window. |
| `getPinnedCellElement(edge, index, columnId)` | `HTMLElement \| null` | The cell of a pinned row: `edge` is `'top'` or `'bottom'`, `index` counts the rows shown in that band. |
| `undo()` / `redo()` | `boolean` | Reverts / repeats the latest write the grid made. `false` when there is nothing to undo or redo. |
| `startEditing(rowIndex, columnId)` | `boolean` | Opens the editor on a cell of the current view, as Enter does. `false` when the cell cannot be edited, or an open editor holds an invalid value. |
| `getPivotColumns()` | `AeGridPivotColumn[]` | The columns generated for the pivot on display: `{ id, kind, keys, column, aggregate, header }`. Empty outside pivot mode. See [Pivot](#pivot). |
| `stopEditing(cancel?)` | `boolean` | Closes the open editor: commits its value, or discards it with `true`. `false` when the value is invalid and the editor stays open. |
| `commitEdits()` | `{ committed, rejected, canceled }` | Commits the staged edits of [batch editing](#batch-editing): one cancelable `ae-grid-edits-commit`, then (with `editMode="apply"`) one write as one undo step. |
| `discardEdits()` | `number` | Drops the staged edits; returns how many cells were staged. |
| `provideEditorOptions(requestId, options)` | `boolean` | Answers an `ae-grid-editor-options-request`. `false` when that request is no longer the latest or its editor has closed. See [Richer editors](#richer-editors). |
| `setColumnGroupCollapsed(groupId, collapsed)` | `boolean` | Collapses a collapsible column group to its `collapsedShows` columns, or expands it. `false` for an unknown or not collapsible group and when nothing changed. |
| `openContextMenu(rowIndex, columnId)` | `boolean` | Opens the cell context menu on a body cell of the current view, as Shift+F10 does. `false` when there is no such cell, the menu is off, an open editor holds an invalid value, or a listener cancelled `ae-grid-context-menu`. |
| `closeContextMenu()` | `void` | Closes the cell context menu. |
| `openFind()` / `closeFind()` | `void` | Opens the find bar and focuses its field / closes it, which also ends the find (`find` becomes `null`). |
| `findNext()` / `findPrevious()` | `void` | Goes to the next / previous match and makes it the active cell. Does nothing while `find` is `null`. |
| `showNote(rowIndex, columnId)` | `boolean` | Scrolls to a cell and shows its note. `false` when the cell has none. |
| `editNote(rowIndex, columnId)` | `boolean` | Opens the note editor on a data cell, as Shift+F2 does. `false` when the cell cannot have a note (a group or total row, a row number), or an open cell editor holds an invalid value. |
| `closeNote()` | `void` | Closes the note popover, or the note editor without saving. |
| `openAdvancedFilter()` / `closeAdvancedFilter()` | `void` | Opens the advanced filter builder; closes it without applying what it shows. See [Advanced filter](#advanced-filter). |
| `getPage()` | `AeGridPageInfo \| null` | What is on display while [`pagination`](#pagination) is on: `{ page, pageCount, pageSize, rowCount, from, to, firstRow, lastRow }`; `null` while it is off. |
| `goToPage(page)` | `boolean` | Turns to a page: its number counted from 1 (clamped to the pages there are), or `'first'`, `'previous'`, `'next'`, `'last'`. Returns whether another page is on display now. |
| `createChart(chart?)`, `updateChart(id, changes)`, `removeChart(id)`, `getChartData(id)`, `exportChart(id, options?)`, `focusChart(id)` | see [Charts](#charts) | Add, change and remove a chart; read the numbers it draws; get it as an SVG or PNG file; move focus to its plot. |

A grid that is not in a document is kept alive by nothing it attached: it holds no listeners outside itself, no observers and no worker, and can be collected once the page drops it. That is so when it was never inserted, when it is removed (also before its first render), and after anything that happens to it while it is outside: a property that is set, an answer to `ae-grid-rows-request` that arrives late, a method. Its properties and `whenIdle()` work as before, and what was asked for is on display when it is inserted again. The methods that open something (`openColumnMenu()`, `openColumnFilter()`, `openColumnChooser()`, `openContextMenu()`, `openFind()`, `openAdvancedFilter()`, `showNote()`, `editNote()`) do nothing on a grid outside a document, and those that return a boolean return `false`.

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
| `filterMode` | `'condition' \| 'values' \| 'both'` | `'condition'` | How the [filter panel](#filter-panel) opens while the column has no filter: a condition, the value list, or both at once. Anything else is ignored with a warning. |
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
| `cell` | `AeGridCell` | text | How the values are shown: `{ kind: 'link' \| 'badge' \| 'progress' \| 'rating' \| 'boolean' \| 'image' \| 'sparkline' \| 'button' \| 'custom' \| 'text', … }`, see [Cell renderers](#cell-renderers). |
| `rowSpan` | `boolean \| { by?, within?, blanks? }` | – | Merge the column's cells over consecutive rows with equal values, see [Cell spanning](#cell-spanning). |
| `colSpan` | `number \| { field?, rules? }` | – | Let a cell of the column cover the columns after it in its row, see [Cell spanning](#cell-spanning). |
| `headerCell` | `{ kind: 'custom', name, params? }` | – | The header's text is drawn by a [header component](#header-content). |
| `filterPanel` | `{ kind: 'custom', name, params? }` | – | The column's filter panel is drawn by a [filter component](#filters). |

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

- `conditions` holds text, number or date filters, both of the same `kind`; another compound inside is not a valid filter, and neither is a set filter under `or` (under `and` it is a [condition and a value list](#a-condition-and-a-value-list-on-one-column)). **At most two conditions** are used (more are dropped with a warning). A compound of one condition is that condition and is read back in the single shape. Anything else malformed (an unknown `join`, no conditions, mixed kinds, an invalid condition) is `{ kind: 'invalid' }` and matches no rows, like any filter the grid cannot understand.
- It is evaluated where filters are (in the Worker from 50,000 rows), and exactly for integers beyond 2^53 in both conditions.
- It is plain JSON in `grid.filters` and `grid.view`, and round-trips through both.
- In the [filter panel](#filter-panel) it is the second condition row with its And / Or choice; the [filter row](#filter-row) shows it as a summary button ("> 50 and ≤ 200") that opens the panel and is named by the column and that text ("Filter Amount: > 50 and ≤ 200"); the header's description reads the same.

#### A condition and a value list on one column

A column can hold a condition and a value list at the same time; a row passes when it passes both:

```js
grid.filters = {
  // contains "an" AND is one of the three checked names
  customer: {
    kind: 'combined',
    condition: { kind: 'text', op: 'contains', value: 'an' },
    set: { kind: 'set', values: ['Anna', 'Hanna', 'Dan'] },
  },
};
```

- `condition` is a text, number or date filter (`top` and `bottom` included: the N largest among the rows the list keeps) or a compound of two; `set` is a set filter. The rows kept are those SQL keeps for `WHERE <condition> AND col IN (...)` (with `null` in the list for empty cells).
- **One part is that part.** `{ kind: 'combined', condition }` is read back as the condition and `{ kind: 'combined', set }` as the set filter, so removing one part keeps the other in the plain shape, in `grid.filters`, in `grid.view`, in `ae-grid-filter` and in a [server request](#server-side-rows), where a combined filter arrives as it is.
- A compound whose `join` is `'and'` and whose conditions include one set filter is read as this filter: `{ kind: 'compound', join: 'and', conditions: [c1, { kind: 'set', … }] }` becomes `{ kind: 'combined', condition: c1, set }`.
- Anything malformed (a part that is not a filter, a set filter or a combined filter as `condition`) is `{ kind: 'invalid' }` and matches no rows. The value list keeps at most 10,000 values like any set filter.
- The [filter panel](#filter-panel) edits it under "Condition and values"; the [filter row](#filter-row) shows it in words (`contains "an" and 3 values selected`). It is not a condition of the [advanced filter](#advanced-filter) or of conditional formatting: write the two parts as two conditions there.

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
- It is decided **over the rows that pass every other filter and the quick filter** (also the [advanced filter](#advanced-filter) and the [row filter](#row-filter-rows-by-id)): with a filter on `region`, `top 10` keeps the ten largest totals of that region. Several such filters are each decided over those same rows, and a row has to pass all of them.
- **Ties are kept.** The rows whose value equals the last value that is kept pass too, so more than N rows can pass (three rows share the second largest value: `top 2` keeps four rows when one row is larger). With fewer than N rows that have a value, all of them pass. Rows without a value never pass.
- It is exact: numbers are compared as numbers, integers beyond 2^53 by their exact value. It only applies to `type: 'number'` columns; on another column it matches no row.
- It stands alone: it cannot be one of the two conditions of a compound filter (that filter is invalid), and a [conditional format](#conditional-formatting) cannot use it (the rule is ignored with a warning). The [filter panel](#filter-panel) offers "Top (largest values)" and "Bottom (smallest values)" for the first condition and then shows no second one; the [filter row](#filter-row) shows it in words ("top 10") on its summary button.
- The view follows edits, new data and the other filters: the cut is found again for each result. With [server-side rows](#server-side-rows) the filter travels in the request like every other filter, and the server decides what it means.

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
- A condition is one test of one row. The builder and the typed expression therefore have no top N: `[total] top 3` is reported as a mistake at the operator. Two conditions on a column are a group (not a `compound` filter), and [top N / bottom N](#top-n-and-bottom-n) cannot be a condition, because it is a statement about all rows: such an entry is invalid and matches no rows. As a column filter, top N is decided over the rows that pass the advanced filter and the row filter, like every other filter.
- **Limits:** groups nest at most 5 levels and a filter has at most 200 entries (groups and conditions together). A filter beyond that is refused as a whole.
- **Validation:** only own properties are read. A condition the grid cannot evaluate (unknown or non-filterable column, unknown `kind` or `op`, an operand that is not a number or a date) is kept as `{ column, kind: 'invalid' }` and matches no rows, with one console warning, for the same reason as a column filter: unfiltered rows would look like the answer. Empty groups are dropped; a filter with nothing left is `null`.
- Reading `grid.advancedFilter` gives the validated filter as plain JSON (number operands beyond 2^53 as decimal strings). It is part of [`view`](#view-state) (key `advancedFilter`, left out while there is none) and of the `ae-grid-filter` event.
- **With a pivot** the filter is about the columns of the data and is applied before pivoting, like the column filters; the builder, the bar and the Filters panel of the side bar offer the columns of the data, not the generated ones.
- **With server-side rows** the filter is the server's, like the column filters: `ae-grid-rows-request` and `ae-grid-filter-values-request` carry `advancedFilter` (the validated filter; the key is left out while there is none), and a change is a new server view. The grid does not evaluate it.

### Builder

`grid.openAdvancedFilter()` opens a dialog that edits the filter: per condition a column, an operator and a value; per group how its entries are combined (all, any, not all), with buttons to add a condition, add a group and remove either. Apply replaces the filter, Clear removes it, Cancel and Escape leave it as it was. All controls are native form controls in nested lists, reached with Tab and operated with their own keys; focus returns to where it was when the dialog closes, and leaving the dialog with Tab closes it. A condition the controls cannot show (a list of values, a case-sensitive text condition) appears as read-only text and is kept when you apply.

### Bar and typed expressions

`advancedFilterBar` adds a bar above the header: a text field, the filter in words (`Country equals "Norway" AND (Total > 100 OR Status is blank)`), an Edit button that opens the builder and a Clear button. The grid body gives up the height of the bar (2.5rem while it is one line). In a grid too narrow for the field, the summary and the buttons side by side (below about 35rem, a phone held upright), the parts wrap instead of shrinking: the field takes the first line at the full width of the bar, and under it the summary wraps beside the buttons so that it is read whole (in reading order in right-to-left layouts too); the body gives up the height the bar has. Only a summary, or a message for an expression that cannot be read, of more than three lines there (or of more than its one line in a wide grid) is cut, and it then has the whole text as its tooltip; the field is described by it in full for assistive technology. The field scrolls an expression that is wider than it is and has the expression, or its hint while it is empty, as its tooltip.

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
- **With a pivot** it is applied before pivoting. **With server-side rows** the grid cannot apply it (it does not have the rows): the requests carry `rowFilter: { mode, count }` so the page knows that a list is in force and which way it works, and the page, which made the list, applies it on the server. A new list is a new server view.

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

"Filter…" in the menu, a click on the filter mark, F2 on a header cell (without the filter row), or `grid.openColumnFilter(columnId)`. The panel edits exactly the [filter JSON](#filtering) of that column, in one of three ways:

- **Condition**, by column type: a text condition (contains, does not contain, equals, does not equal, starts with, ends with, is blank, is not blank, and "Match case"), a number condition (equals, does not equal, less/greater than, …or equal, between, blank), or a date condition (on, not on, before, after, between, blank). A `between` filter is applied once both bounds are filled in. Below it, "Second condition" adds a second condition of the same kind; once one is chosen, And / Or radios between the two say how they combine, and the filter becomes `{ kind: 'compound', join, conditions }`. Choosing "No second condition" returns to the single shape. A second condition that is still incomplete changes nothing.
- **Values**: a searchable list of the column's distinct values with their row counts, producing `{ kind: 'set', values }`. Values and counts are those of the rows that pass the other columns' filters and the quick filter, as in a spreadsheet; the column's own filter does not narrow its own list. Boolean columns only have this mode.

- **Condition and values**: both at once. The panel shows the condition part and the value list, each under a heading with its own Clear button (`part="filter-part-head"`); a row has to pass both, and the filter is `{ kind: 'combined', condition, set }` (see [Filtering](#filtering)). Changing or clearing one part keeps the other; with one part left the filter is that part alone. The value list beside a condition offers the values the condition keeps (and the checked ones, whatever it says), and follows the condition as it changes. With [server-side rows](#server-side-rows) the grid asks for the values again when the condition changes (`ae-grid-filter-values-request` carries the filters, the column's own included); what the list holds is the server's answer. Choosing "Condition" or "Values" again keeps the part that stays on display. A column opens in this mode when its filter has both parts, or when it has no filter and `filterMode: 'both'` (a column key: `'condition'` (default), `'values'` or `'both'`).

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

While a [pivot](#pivot) is on display there is no filter row: its generated columns cannot be filtered, and the header does not grow. The filters stay in force (they apply before pivoting; the Filters panel of the [side bar](#side-bar) edits them), `filterRow` stays `true`, and the row is back when the columns of the data are.

The controls are not tab stops (the grid stays one tab stop). F2 on a header cell moves into its control; Enter applies at once; Escape discards unapplied typing and returns to the header cell; Alt+ArrowDown opens the filter panel. A press on a control makes its header the active cell.

### Reordering columns

Drag a header to move its column; a line shows where it will be placed and the unpinned columns scroll when the pointer nears their edge. From the keyboard, Ctrl+Shift+ArrowLeft/ArrowRight (⌘ on macOS) on a header cell moves the column one place and announces the new position. Both move a column only among the columns of its own region (left-pinned, unpinned or right-pinned); use the menu to change the region. `grid.moveColumn(columnId, toIndex)` moves to any position of `view.columnOrder`. Escape cancels a drag. With a finger, a drag starts after a long press on the header (see [Touch](#touch)).

### Column chooser

`grid.openColumnChooser()`, or "Choose columns…" in a column menu, opens a searchable list of all columns with a checkbox each. It is a `role="listbox"` with one tab stop: ArrowUp/ArrowDown, Home/End, PageUp/PageDown move, Space or Enter toggles, Ctrl+A toggles all; "Show all" applies to the search results. Only the options in view are rendered, so it stays usable with thousands of columns. The last visible column cannot be hidden.

## Side bar and tool panels

`sideBar` adds a region beside the rows, inside the element, with a tab per tool panel. The rows give up the room: 2.25rem for the tabs, and `--ae-grid-side-bar-width` (19rem, at most 80% of the grid) while a panel is open. The [status bar](#status-bar) does not: it runs under the rows and the side bar, and the side bar ends where it starts.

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

A panel can also be drawn by the page: see [Tool panels](#tool-panels) under Components.

Reading `grid.sideBar` gives `false` or the settings with the panel that is open now. Anything that is not `false`, `true` or an object turns the side bar off with a console warning; unknown panels, an `open` that names no panel and an unknown `position` are ignored with a warning. Opening or closing a panel fires `ae-grid-view-change` with `reason: 'side-bar'`, and [`view`](#view-state) carries `sideBar: { open }` whenever the open panel differs from what the `sideBar` property says, so a saved view restores it.

**Tabs.** The tabs are a vertical tab list: ArrowUp / ArrowDown, Home and End move between them, Enter or Space opens a tab's panel and closes it again when it is the open one. Escape inside a panel returns to its tab.

### Columns panel

- A **top area** (`part="side-tools"`) above the search, with three controls. The **pivot mode switch** (`role="switch"`, `part="side-switch"`) turns pivot mode on with what the rows are grouped and aggregated by (`pivot = { rows: <the group levels>, columns: [], values: <the columns with an aggregate> }`) and off again (`pivot = null`); pivot mode that the switch turned on stays when its last pivot column is removed, until the switch ends it. It follows `grid.pivot` whoever sets it, and is disabled with [server-side rows](#server-side-rows). The **Show all columns** check box shows every column or hides all but one (the grid keeps its first visible column); it is mixed while only some are shown, and while the search field holds text it works on the columns the search found. The **Expand all groups / Collapse all groups** button opens or closes every [column group](#column-groups) of the tree at once; it is in the panel only while the columns have groups (without groups there is no such button, shown or hidden).
- A **tree of all columns** in display order, with [column groups](#column-groups) as branches. It is windowed, so 500 columns cost a few dozen elements. The search field narrows it by header.
- The tree is one tab stop. ArrowUp / ArrowDown, Home, End, PageUp and PageDown move; ArrowRight and ArrowLeft open and close a branch or move to the first child and the parent (mirrored right to left); **Space or Enter** shows or hides the column (on a branch: all its columns; the last visible column stays); **Alt+ArrowUp / Alt+ArrowDown** moves the column one place earlier or later. With a pointer: click a row to toggle it, drag its grip to move it.
- **Row groups** lists the levels of [`group`](#grouping-and-aggregation) with buttons to move a level up or down and to remove it, and a select that adds a column as the innermost level. Dropping a dragged column on the zone does the same. With [tree data](#tree-data) the zone only says that such rows cannot be grouped.
- **Values** lists the columns that have an [aggregate](#aggregates) with a select for the function (`sum` and `avg` only for number and boolean columns) and a remove button, and a select that adds a column (`sum` for numbers and booleans, `count` otherwise). It writes [`grid.aggregates`](#choosing-aggregates), exactly as the column menu's Aggregate submenu does: the choice is view state, your column definitions are not touched, `ae-grid-view-change` fires with reason `'aggregate'`, and `ae-grid-aggregate-change` reports `{ columnId, aggregate, source: 'user' }` (`aggregate` is `null` when it was removed).
- **Pivot columns** drives [`grid.pivot`](#pivot). Adding the first column turns pivot mode on with what the rows were grouped and aggregated by: `pivot = { rows: <the group levels>, columns: [that column], values: <the columns with an aggregate> }`. While a pivot is set, the three zones edit it: Row groups its `rows`, Values its `values` (one entry per column), Pivot columns its `columns`; a column is a row group or a pivot column, not both; `ae-grid-pivot` and `ae-grid-view-change` (reason `'pivot'`, `source: 'user'`) report every change, and `ae-grid-aggregate-change` does not fire (no column's aggregate changes). Removing the last pivot column sets `pivot = null`: the rows are back, grouped and aggregated as before. `rowTotals`, `grandTotal` and `maxColumns` of a pivot you assigned are kept. With [server-side rows](#server-side-rows) the zone only says that such rows cannot be pivoted.
- While a pivot is on display the tree lists the **generated columns** (they are what is shown, hidden and moved then), and the zones offer the columns of the data.

[Calculated columns](#calculated-columns) and columns with a [renderer](#cell-renderers) are listed, hidden, moved and aggregated like any other; changing an aggregate keeps the column's `formula` and `cell`. A column that a formula reads may be hidden.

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

`grid.rowNumbers = true` (or the `row-numbers` attribute) adds a column pinned at the inline start that shows each row's position in the view: the first row on display is 1, whatever the sort and filters. Every row of the view has a number and shows it: data rows, group rows and the total row (a group row and the total row are one cell across the columns; the number stands in the place of the column and the label starts after it, and assistive technology reads it as it reads the cell of a data row: "Row number", then the number). The numbers are in step with `aria-rowindex`, which also counts the header rows and the rows pinned at the top. [Pinned rows](#pinned-rows) are not rows of the view and show no number, and a [pivot](#pivot) has no row number column. The numbers are written like the other numbers of the grid, with the digits and the grouping of [`locale`](#localisation) (`1,000,000`, `1.000.000` in German), and follow a change of it; the column is as wide as the largest number needs, written that way. It has no menu, cannot be sorted, moved or resized, and is not part of `columns`, `view`, cell ranges, copies or exports. `exportCsv({ rowNumbers: true })` and `exportXlsx({ rowNumbers: true })` write the numbers as a first column, counted over the rows written, whether or not the column is shown; in a file they are plain numbers without grouping.

Column ids that start with `ae-grid:` are the grid's own; a column of yours with such an id is ignored with a warning.

## Moving rows

`grid.rowDrag = true` (or the `row-drag` attribute) adds a column of drag handles, pinned at the inline start. A row moves in two ways:

- **Pointer:** drag the handle. A line (`part="row-drop-indicator"`) shows where the row will go, and releasing moves the row to the line. The line is there while the pointer is over the grid: its rows, and also its header, status bar and pager, where the line is at the first or last row in sight. The grid scrolls when the pointer rests at the top or bottom edge for a moment (150 ms; a pointer that only crosses the edge on its way out does not scroll the rows). **Outside the grid there is no line, the rows do not scroll, and a release moves nothing** (see [below](#rows-to-another-grid-or-element) for what can take the row there). Escape cancels. When the row does not land in the grid (Escape, a release outside, a pointer the system takes away, a row that went elsewhere), the rows are put back where they were when the drag began, as far as the drag itself had scrolled them.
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

A row has a position of its own only in the order of `data`. While the grid is sorted, filtered (column filters, the quick filter, `advancedFilter` or `rowFilter`), grouped or showing a tree, rows cannot be moved: the handles are `aria-disabled`, and a drag or Alt+Arrow announces "Rows cannot be moved while the grid is sorted, filtered or grouped". The rows of a pivot and [server-side rows](#server-side-rows) have no position of their own either; there the grid says "The rows of a pivot cannot be moved" or "Rows cannot be moved while the server decides their order". Without `rowId`, a row's id is its index in `data`, so the ids in the event are the positions before the move.

### Rows to another grid or element

A drag of a row drag handle can leave the grid. Set `rowDrag` on the grid the rows come from and `rowDrop` on a grid that takes them:

```html
<ae-grid id="stock" aria-label="Stock" row-drag row-id="sku" edit-mode="apply"></ae-grid>
<ae-grid id="order" aria-label="Order" row-drop row-id="sku" edit-mode="apply"></ae-grid>
<div id="basket" data-ae-grid-drop="Basket">Drop rows here</div>
```

- **Which rows.** The pressed row; or **all selected rows** when the pressed row is one of several selected, in the order the grid shows them. At most 5,000 rows travel (`truncated` in the event says that more were selected). Sorted, filtered and grouped rows can leave their grid too, although they cannot be moved inside it.
- **Over another grid with `rowDrop`** a line shows where the rows will go and the grid is outlined; a label with the number of rows follows the pointer (`part="row-drag-ghost"`). Releasing drops them. Holding Ctrl/⌘ copies instead of moving.
- **Over any other element** the grid sends the HTML drag events, so a drop zone written for native drag and drop works without knowing the grid: `dragenter` and `dragover` (cancel `dragover` to take the drop, as always), `dragleave`, `drop`; `dragstart` and `dragend` are sent on the grid. `event.dataTransfer` holds the rows three times: `application/json` and `application/x-ae-grid-rows+json` with `{ type: 'ae-grid-rows', columns, rowIds, rows }` (the rows' data objects), and `text/plain` with one line per row and a tab between the visible columns, formatted as shown; a text that a spreadsheet would run as a formula is prefixed with `'`. The events are sent for mouse, pen and touch alike. An element has a copy of the rows unless it says that it moved them with `data-ae-grid-drop-effect="move"` (on itself or an ancestor).
- **Keyboard:** Alt+ArrowRight on a row of a grid with `rowDrag` opens a menu, "Send rows to", that lists the other grids with `rowDrop` (by their `aria-label`) and every element marked `data-ae-grid-drop="Name"`. Choosing one sends the row, or the selected rows, there: to the end of the other grid (with [`pagination`](#pagination) there: after the last row of the page it shows, which is the top of the next page when that page is full), or as the same drag events to the element. On a [sparkline](#sparkline-points) cell whose points can be read, Alt+ArrowRight walks the points instead: send rows from another cell of the row.
- **Touch:** drag the handle as with a mouse. A touch that the system takes away (`pointercancel`) ends the drag like Escape.
- **Released anywhere else** (outside the grid, over nothing that takes rows: the page, an element that does not cancel `dragover`, a grid without `rowDrop`), **the drag does nothing.** No row moves in either grid, `ae-grid-row-move` and `ae-grid-row-drop` do not fire, the undo history is untouched, and the grid the row came from shows the rows it showed when the drag began. The one event is `ae-grid-row-drag-end` with `dropped: false`, `effect: 'none'` and `target: null`; Escape and a cancelled touch end the same way. While the pointer is outside, the grid's own line is not shown and its rows do not scroll, so nothing suggests that a release would move the row. Over the grid's own header, status bar and pager the row is still inside its grid, and a release there moves it to the line.

Three events, all cancelable:

| Event | On | Detail | Canceling |
| --- | --- | --- | --- |
| `ae-grid-row-drag-start` | the grid the rows leave | `{ rowIds, rows, rowCount, truncated, source }` | The rows cannot leave the grid (they can still be moved inside it). |
| `ae-grid-row-drop` | the grid that takes them | `{ rows, rowIds, rowCount, index, beforeRowId, effect, from, source }`: `index` is the view index they are dropped in front of (the row count for the end), `effect` is `'move'` or `'copy'`, `from` the grid they come from or `null` | The grid takes nothing, and the other grid keeps its rows. |
| `ae-grid-row-drag-end` | the grid the rows left | `{ rowIds, rowCount, dropped, effect, target, source }`: `effect` is `'move'`, `'copy'` or `'none'`, `target` is `'grid'`, `'element'` or `null` | In apply mode the grid keeps the rows it would have taken out. |

Who writes the data follows `editMode`, as for a move inside the grid. With **`editMode="request"`** (default) the grids change nothing: add the rows in `ae-grid-row-drop` and remove them in `ae-grid-row-drag-end`. With **`editMode="apply"`** and `data` as an array of row objects, the grid that takes the rows puts shallow copies of them into `data` at the drop position (at the end while it is sorted, filtered or grouped, where a row has no position of its own), and after a drop with `effect: 'move'` the grid they came from takes them out of `data`. Both assign a new array to `data`, which empties the undo history like any new data. The grid does not check ids: with `rowId`, cancel `ae-grid-row-drop` for rows it already has.

A grid with `rowDrop` also takes a **drop that did not start in a grid of the page** (a script, another window): it reads `application/x-ae-grid-rows+json` or `application/json` from the `DataTransfer` as hostile text: at most 8,000,000 characters, an array of rows or `{ rows: [...] }`, plain objects only (other entries are skipped), at most 5,000 rows, copied with their own properties only. Anything else is refused and announced ("What was dropped holds no rows"). `from` is `null` for such a drop.

Limits: the drag is driven by pointer events, not by the operating system's drag and drop, so rows cannot be dragged to another window or application; group rows and the rows of a pivot do not travel; with [server-side rows](#server-side-rows) only loaded rows do.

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

The cell matches when `value op (number × other)`, computed as a product, so a fare of 0 divides nothing. With `of`, `when` is one number condition (`equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`); a rule with anything else, or with an `of` that is not a string of at most 200 characters, is ignored with a warning. A row where either value is not a number (blank, not loaded) matches nothing, and so does a rule whose `of` names no column (one warning). Editing the other column repaints the tone. Either side may be a [calculated column](#calculated-columns) (the rule compares the results), the cell may have a [renderer](#cell-renderers) (the widget is drawn and the cell carries the tone; the rule reads the value behind it), and a [pending](#batch-editing) value is what the rule reads while it is shown.

A toned cell gets `data-tone`, `part="cell tone-<tone>"` and, with `bold`, `data-bold`. **Tone is never color alone:** a mark stands in front of the value (▲ positive, ▼ negative, `!` warning, `i` info; muted text is italic), and the cell is described to assistive technology by the tone's name (`aria-describedby`; the names are the messages `tonePositive` … `toneMuted`). The text keeps the grid's own color, so its contrast stays the grid's: the tone is a 14% tint of `--ae-grid-tone-<tone>-color` over the row background (4.5:1 or better with the default tokens in light and dark). Raise `--ae-grid-tone-strength` only as far as your colors keep that contrast. Formatting is display only: it is not exported or copied.

## Cell tooltips

With `tooltip: true` on a column, a cell whose text does not fit shows the whole text in a tooltip (`role="tooltip"`, `part="tooltip"`) half a second after the pointer rests on it **or the cell gets keyboard focus**; the cell refers to it with `aria-describedby`. With the focus on a cell, Escape closes the tooltip and nothing else (a range stays until the next Escape). Escape closes it from anywhere else too, so a tooltip that came with the pointer can be dismissed without moving the pointer: the key is not taken from the page, and in an open editor, popup or filter input it also does what it does there. Moving on, scrolling, a press or leaving the grid close it as well. The pointer can move onto the tooltip without closing it; a press on the tooltip closes it and does nothing else (it does not sort the column or move the active cell). Cells whose text fits have no tooltip, and touch has none (a long press selects, see [Touch](#touch)). The text is at most 1,000 characters and is set as text.

**Headers.** A column header or the header of a [column group](#column-groups) (or of a pivot key) whose text is cut off shows it whole in the same tooltip, on hover and on keyboard focus, without any setting. While it shows, the header refers to it with `aria-describedby`, beside the description of the column's filter when there is one, and stops doing so when it closes. The tooltip is an element inside the header cell; it is not part of the header's name, which is the header's text (`aria-label`, on group headers too).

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

**Rows do not wait for calculated columns.** The rows are painted at once; the calculated cells of the rows in view are computed first (a few milliseconds a paint, so the last of them may appear a paint or two later), and the columns are completed in the background: in the Worker from 50,000 rows, a stretch of rows at a time, and in slices of a few milliseconds on the main thread below that and where no Worker can be started. The grid has `aria-busy="true"` meanwhile, and [`whenIdle()`](#methods) resolves when the columns are complete. A sort, filter, group, aggregate or pivot that reads a calculated column is answered when that column is complete, and is exact; anything else is answered at once. A copy or an export made meanwhile computes the cells it reads. [`ae-grid-formula-issues`](#limits-and-issues) fires when the columns are complete, once.

**A column that is not on display is computed when it is first read** (from 50,000 rows; below that every column is complete before anything reads it). A calculated column that is hidden, or that a collapsed column group leaves out, costs nothing while nothing reads it: no rows are handed to the Worker for it, the grid is not busy and `whenIdle()` does not wait for it. It is computed, with `aria-busy` and in the background like any other, from the moment it is shown or read: by a sort, a filter, the quick filter, a group, an aggregate or a pivot (which wait for it, as above), by a calculated column that is computed (so a hidden column that a column on display reads is computed from the start), by a chart, or by anything that reads one of its cells (that cell is computed at once). Its values are the ones it would have had if it had been computed at the start, with the edits made since. What can only be found by computing it (an integer beyond 2^53 in a column it reads) is listed in `formulaIssues` and reported by `ae-grid-formula-issues` when it is computed; what the formulas themselves show (a syntax error, a cycle, a column over a [bound](#limits-and-issues)) is known from the start, hidden or not, and so is the cost of the whole set: the text columns a hidden formula reads are still measured.

- `[id]` refers to a column by its **id** (also a hidden one, and another calculated column; the order of the definitions does not matter).
- `type` says what the result becomes and defaults to `'number'`. Use `type: 'text'`, `'boolean'` or `'date'` for formulas that give those. A result that does not fit the type is the error `#VALUE!`.
- The column cannot be edited (`editable` is ignored, and `applyEdits()` rejects its cells) and reads no field of `data` (`field` is ignored). Its cells are read-only to every way of writing: F2 opens no editor, and a [paste](#paste), a [fill](#fill-handle) (also Ctrl/⌘+D and Ctrl/⌘+R) and [Delete](#delete) skip them and report them as skipped while the other cells of the range are written. With [`editBatch`](#batch-editing) the result shows the committed inputs until the commit.
- A calculated column may have a [renderer](#cell-renderers) (`cell`) and [notes](#cell-notes); notes stay with their rows when the column is sorted or filtered. `getRow().data` is your data and does not contain calculated values; read them from a copy, an export or the `value` of `ae-grid-cell-focus`.
- Assigning `columns` again with the same formulas computes nothing.
- **Aggregates and pivot.** A calculated column aggregates like a data column: in group rows and the total row (`aggregate`, `grid.aggregates`, the Values zone of the side bar), in the [status bar](#status-bar) for selected cells, and as a `pivot.values` column (also as a pivot row or column key). A row pinned by id shows its calculated values. A pinned row **object** of its own is not a row of the data, so nothing is calculated for it: its cell in a calculated column shows the value the object has under the column's `id` (`{ name: 'Target', total: 5000 }` for a column `{ id: 'total', formula: … }`), formatted like the column, and is empty without one.
- **Not with server-side rows.** A formula is computed over the rows of `data`, which the grid does not have with [`remote`](#server-side-rows). Calculated columns then show empty cells, with one console warning; compute the column on the server and send it as a field. See [Not supported together](#not-supported-together).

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
| `#REF!` | The formula read a cell of another calculated column that holds an error. |

An error in one part makes the whole row's result that error. In a number, date or boolean column an error cell is a blank to sorting, the filters, the quick filter and the aggregates. In a text column the marker is the cell's text.

**A reference to a cell in error.** A formula that reads a cell of another calculated column which holds an error (any of the markers above) is in error in that row itself and shows `#REF!`, whatever the types of the two columns and through any number of columns that build on one another: with `ratio` = `[n] / [d]` and `next` = `[ratio] + 1`, a row with `d` 0 shows `#DIV/0!` under `ratio` and `#REF!` under `next`. It is the marker of a column that reads a column which cannot be computed at all ([`depends-on-error`](#limits-and-issues)), but here it is an error of the row: the column has no issue and its other rows are computed. No function turns the error into a value: the language has no function that catches errors, and `ISBLANK`, `COALESCE`, `MIN` and `MAX` do not take the cell for a blank. Only a reference that is not evaluated does not count (the branch of `IF` that is not returned, an argument of `COALESCE` after the one it returns, the right side of `AND` and `OR` when the left side decides), and where a row both reads a cell in error and fails on its own, it shows `#REF!`. Such a cell is an error cell like any other to everything that reads the column: a blank to sorting, the filters, the quick filter, the aggregates, a pivot, the status bar and the charts in a number, date or boolean column (so a sum, an average and a count leave the row out), and the text `#REF!` in a text column and in a copy, an export, find and a key and value detail. Text that merely reads like a marker (a column of the data that holds `"#DIV/0!"`) is a value, not an error.

**Functions in detail.**

- `ROUND(x, digits = 0)` rounds half away from zero, on the value as its first 15 significant digits show it: `ROUND(2.5)` is `3`, `ROUND(-2.5)` is `-3`, `ROUND(1.005, 2)` is `1.01`. Negative `digits` round to tens, hundreds, …. `FLOOR` and `CEIL` round to an integer towards minus and plus infinity.
- `a % b` has the sign of `b` (`-7 % 3` is `2`), as `MOD` has in spreadsheets.
- `LEFT`, `RIGHT` (`n` defaults to 1) and `MID` (`start` counts from 1) count UTF-16 code units, like `LEN`. `TRIM` removes spaces at both ends and reduces runs of spaces inside to one. `LOWER` and `UPPER` do not depend on the locale.
- **Dates** are instants in milliseconds since 1970 (what a `type: 'date'` column gives a formula), so `[due] - [start]` is a number of milliseconds and `[start] + 86400000` is a day later (a blank is 0 in arithmetic, also here: write `IF(ISBLANK([start]), "", [start] + 86400000)` to keep blanks blank). A `type: 'date'` calculated column shows, sorts, filters and exports its instants like a date column of the data. Date functions also take ISO 8601 text (`"2024-03-05"`, `"2024-03-05T10:30:00Z"`); a date without a time is midnight UTC. `YEAR`, `MONTH` and `DAY` are in UTC. `DATEDIFF(from, to, unit = "day")` gives whole units from `from` to `to`, negative when `to` is earlier: `"second"`, `"minute"`, `"hour"`, `"day"`, `"week"` are elapsed time; `"month"` and `"year"` are completed calendar months and years in UTC (`DATEDIFF("2024-01-31", "2024-03-01", "month")` is `1`).

**Integers beyond 2^53 are rejected**, not computed approximately: a formula that reads a number column holding such integers (`BigInt` values, a `BigInt64Array`, decimal strings of 16 or more digits) is not computed at all. The column shows `#NUM!` and reports the issue `big-integer`, also when such a value is written into the column later; it then stays rejected until `data` is assigned again. Number literals in a formula are doubles.

### Limits and issues

A formula has at most 1,000 characters and 500 parts (values, operators and calls), parentheses and calls nest at most 48 deep, a function takes at most 50 arguments, at most 16 calculated columns may build on one another, and a grid computes at most 64 calculated columns (the first 64 in `columns`). A formula outside these limits, with a mistake, or that refers to itself (directly or through other columns) is not computed: every cell of the column shows a marker, and `grid.formulaIssues` lists the column.

**The work and the memory of formulas are bounded too.** A formula inside every limit above can still ask for more than a page should do: text joined and read again in many nested functions, over many rows. So before a calculated column is computed, the grid estimates from the shape of its formula and the size of the data what the column costs, and holds the columns, in the order they are computed, against three bounds:

| Bound | Limit | What is counted |
| --- | --- | --- |
| Work of one row | 2,097,152 steps | One row of one column, for the longest text the columns it reads hold. |
| Work of all calculated columns | 10,000,000,000 steps | Every column over every row. |
| Text of all calculated columns | 1,073,741,824 bytes | The results of the text columns: a byte for a character (two in text with characters beyond U+00FF) and 16 bytes for a cell. |

The estimate follows the work the grid does. A step is a value, a column reference, an operator or a function call. A part that reads text takes one more step for every character it reads, and a column that stores text one for every character it keeps and 16 for a cell. What each function reads, and how long its result can be:

| Function | Reads | Result at most |
| --- | --- | --- |
| `LEN`, `ISBLANK` | Nothing: the length of text is known. | A number, yes or no. |
| `COALESCE` | Nothing: it takes the first value that is not blank. | Its longest argument. |
| `IF` | The condition. | The longer of the two branches. |
| `LEFT`, `RIGHT`, `MID` | The count (and the start), and the piece it takes, which it copies. | The count, when it is a number written in the formula (one character when it is left out); never more than its text. |
| `TRIM` | Its text. | Its text. |
| `UPPER`, `LOWER` | Its text: one step a character in plain text (no character beyond U+00FF), four otherwise. | Its text. |
| `CONCAT` | Every argument, which it copies. | All arguments together, 32,767 characters (the longest text a calculated cell keeps). |
| `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MIN`, `MAX`, `+ - * / % ^`, `AND`, `OR`, `NOT` | Their arguments, as numbers or as yes and no. | A number (8 characters), yes or no. |
| `=`, `<>`, `<`, `<=`, `>`, `>=` | Both sides, at the cost of a change of case: text is compared in small letters. | Yes or no. |
| `YEAR`, `MONTH`, `DAY`, `DATEDIFF` | Their arguments, and a hundred steps for the call. | A number. |

So `LEFT([note], 20)` costs twenty characters a row however long the note is, and so does everything that reads the piece afterwards. A count that is computed (`LEFT([note], [n])`, `LEFT([note], 10 + 10)`) can be anything, and the piece then counts as the whole text. The text columns of the data are measured before anything is computed: the longest value, all values together, and whether all of it is plain. A row among a million that is long counts for what it holds, not a million times.

A column that would take the set over a bound is **not computed**: its cells show `#ERROR`, `formulaIssues` lists it with the code `too-expensive`, the console names the bound, and the columns that read it report `depends-on-error`. The columns before it, and the ones after it that fit, are computed. The verdict is made again whenever it could change: new `data` (also when the rows are assigned after the columns), new `columns`, and text written into a column a formula reads (`applyEdits()`, an editor, paste, fill).

The bounds stand for time and memory, measured in Chromium on a current laptop:

- **A row** at the first bound takes 2 to 8 ms, and 12 to 20 ms with the slowest text there is (letters that become two or three when their case changes, half a million of them in one row). The unit the page computes between two pauses is one row, so no formula the grid accepts keeps the main thread busy for 50 ms.
- **A step** takes between 0.7 ns (comparisons, the case and trimming of plain text, `YEAR`; arithmetic on number columns 1.0) and 6 ns (numbers and dates read from text, short text results). A set at the second bound is therefore seven seconds to a minute of work, done in the background while sorting and filtering by other columns are answered as usual; a set that is refused for work would have taken longer than that.
- **The text** an accepted set keeps takes about the bytes counted (0.9 to 1.3 times, measured from 100 MB to 1 GB): at most a gigabyte in the page. The grid also counts the text itself while it computes and stops a column whose text turns out longer than estimated (a number written out is longer than the 8 characters it counts as; a few letters become several in capitals).

At 1,000,000 rows this means: two columns that take a short piece of a 200-character note (`LOWER(LEFT([note], 20))`, `TRIM(MID([note], 3, 30))`) are complete after about a second, six such columns after two, eight columns that read the whole note twice after five, sixteen columns of arithmetic after one to five; the rows are painted within 60 ms and the calculated cells in view follow in the next frames. 64 columns that each cut eight characters from an 80-character column are computed at 300,000 rows in three to four seconds; at 1,000,000 rows the first 44 are, and the others are refused because they would take the text over a gigabyte.

What remains outside the grid's control: where the results are hundreds of megabytes of text in tens of millions of cells, the browser collects memory while they arrive, and one such collection can pause the page for 50 to 170 ms (measured in about half the runs of the 64-column case and of sets near the text bound; never below 200 MB). The grid's own work stays in slices of a few milliseconds throughout.

The estimate is an upper bound, so a column can still be refused that would in fact have been cheap: a piece cut with a computed count, and text made by `IF` or `COALESCE` (taken for the longest branch in every row). A column that joins a 650-character column 50 times is computed up to 33,021 rows and refused above; text multiplied through a chain of calculated columns is refused from the column at which it passes the bound over all rows.

Formulas in documents validated by `@aetherui-kit/agent` are checked first, with the same estimate, against a smaller budget of work and of text for all columns and the same bound for one row (see [AI-generated UI](#ai-generated-ui)).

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
| `too-expensive` | `#ERROR` | Over these rows the calculated columns would take more work, or hold more text, than the grid computes, and this column is the one that goes over (see above). Not a mistake in the formula: fewer rows, or shorter text, bring the column back. |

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
| `limit` | whole number, 1 to 1,000,000 | – | Keep only the first `limit` groups of the level, in the order `orderBy` and `direction` give. |
| `limitScope` | `'parent' \| 'level'` | `'parent'` | What `limit` counts: the groups under each parent group, or all groups of the level in one ranking. |

Ties in count or aggregate keep key order. Groups whose aggregate has no value go last in both directions. Sorting an aggregated column with `grid.sort` orders rows inside groups, not the groups; use `orderBy: 'aggregate'` for that.

#### Top N and bottom N groups

`limit` keeps the first N groups of a level in the level's order, so "the ten largest" and "the ten smallest" are the same key with a direction:

```js
// The 10 (country, product) pairs with the largest revenue, whatever their country:
grid.group = [
  { column: 'country' },
  { column: 'product', orderBy: 'aggregate', orderColumn: 'revenue', direction: 'desc', limit: 10, limitScope: 'level' },
];
// The 3 best products of every country (limitScope 'parent' is the default):
grid.group = [
  { column: 'country' },
  { column: 'product', orderBy: 'aggregate', orderColumn: 'revenue', direction: 'desc', limit: 3 },
];
// The 5 smallest: direction 'asc'. By number of rows: orderBy 'count'. The first 5 keys: orderBy 'key'.
```

- With `limitScope: 'level'` there is **one ranking over all groups of the level**, as `SELECT country, product, SUM(revenue) … GROUP BY country, product ORDER BY 3 DESC LIMIT 10` gives; the pairs that stay are shown under their countries, and a country without one is not shown.
- The rows of the groups that go leave the view **like filtered rows**: group counts, the aggregates of outer groups, the total row, `filteredRowCount`, selection, copies and exports describe the rows that stay. Column filters apply first; the ranking is over the rows that pass them.
- Groups with equal values are taken in key order (outer level first, as the groups are laid out by key); groups whose aggregate has no value come last in both directions. (`sum` of no numbers is 0 and is a value; `avg`, `min` and `max` of none are not.)
- With limits on several levels the outer level is limited first, and the inner level ranks what is left.
- `limit` and `limitScope` are part of `grid.group` and of `view.group`. A limit that is not a whole number of 1 or more is ignored with a warning; one above 1,000,000 is 1,000,000. Not applied to a [pivot](#pivot) (a limit on a pivot entry is named in a console warning) or to tree data. With a server that groups ([`remote.group`](#server-side-rows)) the grid does not cut the groups: the limit is in the request's `group` for the server to apply.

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
- **Numbers near the largest number.** The same holds at the edge of what a number can be (about ±1.8e308): only the exact sum counts, not the partial sums on the way. `1e308 + 1e308 − 1e308 − 1e308` is `0`, and a column of such values is summed as fast as any other. When the exact sum itself is beyond the range, the sum is `Infinity` or `-Infinity` (what rounding it to a number gives), and `avg` is then the exact mean of the values, which is usually in range: two rows of `1.5e308` have the sum `Infinity` and the average `1.5e308`. `NaN` is an empty cell and is not counted. An infinite sum is shown as a cell holding that number is shown: `Infinity` without a `format`, `∞` with a number format; where there is no sum, the cell is empty. This is the same for group rows, the total row, a [pivot](#pivot), the data of a [chart](#charts) (which does not draw infinite values and says how many it left out) and the [status bar](#status-bar). Aggregates a server sends are shown as they come.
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
- **Filters apply before pivoting** (`filters`, `quickFilter`, [`advancedFilter`](#advanced-filter) and [`rowFilter`](#row-filter-rows-by-id) on the columns of the data, [calculated columns](#calculated-columns) among them); `filteredRowCount` and `ae-grid-filter` count data rows. Generated columns cannot be filtered or grouped.
- **Editing and row selection are off** in pivot mode: cells are aggregates, `startEditing()`, `applyEdits()` and `paste()` change nothing, and `selectedRowIds` is kept untouched for when the rows are shown again. The same holds for the features that work on cells of the data: no [notes](#cell-notes), no [fill handle](#fill-handle), no cut or Delete, and [pending edits](#batch-editing) are kept but cannot be committed until the rows are back. The [cell context menu](#cell-context-menu) offers what is left, and [find](#find-in-grid) searches the pivot's cells. `group`, `tree`, `grandTotal` (the property) and `aggregates` are not applied, but kept: leaving pivot mode shows the groups or the tree as they were, with the same rows open.
- **Copy and export write what is shown:** the displayed rows (open groups and the total row included, children of closed groups not), with the flattened headers.
- **Column cap.** When the pivot columns have more combinations than `maxColumns` allows (`floor(maxColumns / values.length)` combinations), the first ones by key are shown, the row totals still cover every row, a console warning and a polite announcement say how many are shown, and `ae-grid-pivot` reports `truncated: true`.
- **View.** `view.pivot` round-trips; with it, the column state in the view names generated columns. `grid.pivot = null` (or a view without `pivot`) restores the columns of the data exactly as they were. `ae-grid-pivot` fires when a pivot is on display or pivot mode ended: `{ pivot, rowCount, columnCount, totalColumnCount, truncated, source }`.
- The pivot is computed where sorting runs (the Worker from 50,000 rows); one million rows pivoted by low-cardinality columns works, and only the visible rows, columns and header cells are in the DOM. Opening and closing row groups never recomputes it.
- Limits: hostile or wrong values (unknown columns, a column used twice, unknown aggregates, `sum`/`avg` of text) are ignored with one warning each. The header rows above the column headers are the grid's one multi-row header (see [Column groups](#column-groups) for its keys): while a pivot is on display they show the pivot's keys instead of `columnGroups`, which name columns that are not on display then and return when the pivot ends. The pivot's header cells cannot be collapsed and have no action of their own (Enter and Space do nothing there); sorting and the column menu are on the column headers, which carry the full path as their name. `groupHeaders: true` writes these rows in copies and exports, as it does for column groups.

## Status bar

`grid.statusBar = true` (or the `status-bar` attribute) adds a bar under the rows:

- **Row counts:** `Rows` (`totalRowCount`), `Filtered` (`filteredRowCount`) and `Selected` (`selectedCount`, while `selectionMode` is not `none`). They count **rows of the data**, never group rows, the total row or pinned rows, and they do not depend on which rows are on display: closed groups, closed tree rows and the other pages count (`rowCount` is the number of rows on display).
  - `Rows` is the number of rows there are: the rows of `data`, with or without groups, a tree, a [pivot](#pivot) (the rows it is computed from) and [pages](#pagination).
  - `Filtered` is the number of rows that pass the filters. It is shown **only while something is set that takes rows out** (a column filter, the quick filter, `advancedFilter`, `rowFilter`, or a group level with a [`limit`](#group-order)) and the number differs from `Rows`. With a tree it counts the rows that pass and the ancestors that are kept with them.
  - What the two mean with [`remote`](#server-side-rows) is said there: the server filters, so the grid has one number, and the bar shows it as `Rows` while no filter is set and as `Filtered` while one is.
- **Selected cells:** while [cell ranges](#cell-ranges) are selected, `Count`, `Sum`, `Average`, `Min` and `Max` of the cells that hold a finite number (numbers and BigInts; a cell in several ranges counts once, in these numbers and in the reported `cellCount`; group rows and total rows have no cells). The numbers follow sorting, filtering, edits and new data. They are the numbers the cells show: results of [calculated columns](#calculated-columns), the values behind [renderers](#cell-renderers), aggregates in a pivot, and pending values of a [batch](#batch-editing).
- **What a cell is follows from the type of its column**, not from how its value is stored. The cells of a `date` column are dates, also when they are stored as epoch milliseconds: they are never added up or averaged, and the bar shows `Dates` (how many cells hold a date), `Earliest` and `Latest` for them, written as the column of that cell writes dates. The cells of a `boolean` column (also stored as 0 and 1) are neither numbers nor dates and take no part. A range across columns of several types keeps the kinds apart: `Count`, `Sum`, `Average`, `Min` and `Max` are over its numbers alone, `Dates`, `Earliest` and `Latest` over its dates alone, and each group of items is shown only when the range holds that kind (a range with neither shows `Count: 0`).
- Large selections are read in slices of 20,000 cells between tasks, so the page stays responsive; a new selection abandons the one being read. At most **2,000,000 cells** are read; beyond that the bar says "Of the first 2,000,000 cells" and the result has `truncated: true`. The sum is exact and rounded once, like the `sum` of a group, so it does not depend on the order of the cells; values near the largest number sum to their exact sum, or to `Infinity` / `-Infinity` when that is beyond the range, and the average is then still the exact mean.
- `ae-grid-status-change` reports what the bar shows: `{ rowCount, filteredRowCount, selectedCount, range }` with `range: { cellCount, count, sum, avg, min, max, truncated, dates? } | null`; `dates` is `{ count, earliest, latest }` (epoch milliseconds) and is present when the selection holds dates.
- With [server-side rows](#server-side-rows) the grid only has the rows that are loaded, and only the server knows the result. The grid has **one** count, the data rows of the server's result under the filters that are set, as far as the server has said (`totalRowCount` and `filteredRowCount` are that same number, and `rowCount` and `filteredRowCount` in the event):

  | Rows come as | The count is |
  | --- | --- |
  | a flat list, with or without [pages](#pages) | `rowCount` of `remote` or of the answers: the rows of the whole result, not of the page on display. Without a count it grows as blocks arrive. |
  | [groups](#groups-from-the-server) or a [pivot](#a-pivot-from-the-server) | `total.count` when the server sends a total. Otherwise the sum of `count` of the top-level groups that are loaded; a group without `count` adds the rows the grid knows under it (none until it is opened). Never the number of groups. |
  | a [tree](#a-tree-from-the-server) | The rows of the levels that are open (the top rows and the children of open rows): nobody has said what the closed rows hold. |

  The bar shows that count as `Rows` while no filter is set, and as `Filtered` (without `Rows`) while a column filter, the quick filter, `advancedFilter` or `rowFilter` is set: the server filtered, and the grid is not told how many rows it left out. It adds `Loaded` (`loadedRowCount` in the event): the data rows in memory now; group rows are not counted, and a pivot, whose rows are all groups, has no `Loaded`. The numbers of a selection that spans rows that are not loaded are those of its loaded rows: the bar says "Of the loaded rows" and the result has `partial: true`. The bar never asks the server for rows.
- The grid is `role="grid"` and may only own rows, so the bar is `aria-hidden`; the numbers of a selection are announced politely through the live region once they stand still for half a second.
- Parts `status-bar`, `status-counts`, `status-range`, `status-item` (`data-item` is `rows`, `loaded`, `filtered`, `selected`, `count`, `sum`, `avg`, `min`, `max`, `dates`, `earliest`, `latest`, `truncated` or `partial`); height `--ae-grid-status-bar-height` (default `2rem`).
- In a narrow grid the items wrap onto more lines, each drawn whole, and the bar grows to hold them (up to half of the grid's height; `--ae-grid-status-bar-height` is its least height). The rows get what is left. An item that is wider than the bar breaks between its label and its value; a label or value that is wider still is cut with an ellipsis, and the item then has its whole text as a tooltip (`title`).
- The bar runs across the whole width of the grid, under the rows and under the [side bar](#side-bar): an open tool panel takes width from the rows, not from the bar.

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

**The request.** `ae-grid-rows-request` has `{ requestId, startRow, endRow, sort, filters, quickFilter, advancedFilter?, rowFilter? }`: rows `startRow` (inclusive) to `endRow` (exclusive) of the result under that sort (`[{ column, direction, nulls }]`, as `grid.sort` reads back: `nulls` is `'first'` or `'last'`, `[]` for no sort), those filters (as in `grid.filters`, `{}` for none) and that quick filter (`''` for none). `advancedFilter` (as in `grid.advancedFilter`) and `rowFilter` (`{ mode, count }`, never the ids) are present only while they are set. These six to eight keys are in every request; a request has no other key unless `remote` or the grid's settings add one of [those listed below](#what-else-the-server-can-do). `endRow` is `startRow` plus the block size, or the number of rows where that is known and smaller. One event per block; only blocks under the viewport (plus its overscan) and the block of the active cell are asked for.

**The answer.** `provideRows(requestId, { rows, rowCount })`: `rows` are row objects (kept, not copied) in result order, starting at `startRow`. Fewer rows than asked for means the result ends there. `rowCount`, when given, replaces the grid's idea of the number of rows. An answer to a request that is outdated (the sort, a filter or the quick filter changed, `refreshRows()` was called, the block was dropped) returns `false` and is ignored, so answers may arrive late and in any order. Rows that are not objects are shown empty; surplus rows are ignored.

**While rows are loading** their rows are in place with empty cells, `aria-busy="true"` on the row and its cells, and a skeleton bar (`--ae-grid-skeleton-color`) in every data cell; the grid's own cells keep what they know (the row number, the checkbox). Nothing moves when the rows arrive. Keyboard navigation and focus work across rows that are not loaded.

**Failures.** After `failRows()`, or when a request was not answered within `timeout`, the rows of the block show the message and a Retry button (`row-error`, `retry-button` parts); Enter or Space on such a row, or a press on the button, asks again. `getRowKind()` reports `'error'` for them. An answer that arrives after its request timed out is outdated and ignored (`provideRows()` returns `false`).

**Sorting and filtering are the server's.** The header, the column menu, the filter panels, the filter row, `grid.sort`, `grid.filters`, `grid.quickFilter` and `grid.view` work as always; a change drops every loaded row and the next requests carry the new state. The grid does not sort or filter the rows it is given. `refreshRows()` drops and reloads without a change.

**Unknown length.** Without `rowCount` the grid shows one more row than it knows of while the server may have more, `aria-rowcount` is `-1`, and the result ends at the first block that comes back short (or when an answer states `rowCount`). Rows that are added at the end never move the rows in view.

**Selection** is by row id (set `rowId`): it survives blocks being dropped and reloaded, sorting and filtering. The grid cannot enumerate rows it has not seen, so `selectAll()`, Ctrl/⌘+A and the header checkbox select the rows that are **loaded**; the header checkbox shows the mixed state while anything is selected and clears the selection when pressed then. Shift-selection covers the loaded rows of the span. To select "everything on the server", keep that as a flag in your page.

**Copy and export** contain the loaded rows of the ranges or of the view; rows that are not loaded are left out. **Cell ranges** can span rows that are not loaded.

**Editing** works on loaded rows and fires `ae-grid-cell-edit` as usual; with `editMode="apply"` the value is written into the row object you provided. Undo history is dropped when the server view changes (sort, filter, `refreshRows()`). The [fill handle](#fill-handle), paste, [notes](#cell-notes), the [cell context menu](#cell-context-menu) and the richer editors work on loaded rows; rows that are loading or failed take none of them. [Batch editing](#batch-editing) keeps staged edits by row id across server views, and [find](#find-in-grid) searches the loaded rows.

**Set-filter values.** The value list of a filter panel is asked from the page: `ae-grid-filter-values-request` has `{ requestId, columnId, field, limit, filters, quickFilter, advancedFilter?, rowFilter?, search? }`; answer with `provideFilterValues(requestId, { values, counts?, truncated? })` (`values`: up to `limit` strings, numbers, booleans or `null` for blank; `counts`: one number per value, optional; `truncated`: there are more). When the list was cut and the user searches it, the request carries `search` (the text typed, at most 200 characters): answer with the values that contain it, among all values of the column. When a request is not answered within 30 seconds (or more than 16 are open), the panel says that the values are not available; the condition modes of the panel need no values.

**Groups, trees, pivots and pages** are the server's to compute, and are off until `remote` says that the server does them: see [What else the server can do](#what-else-the-server-can-do). Without `remote.group` / `remote.pivot` the settings `group`, `grandTotal`, `aggregates` and `pivot` are **not applied**: the grid shows the server's rows under the columns as you set them, with no group rows, no total row and no generated columns, and says so once in the console (the side bar's Pivot zone says that rows from a server cannot be pivoted). `grid.tree` is never applied with `remote` (a server's tree is `remote.tree`). The settings are kept, reported by their properties and by `view`, and applied again when `remote` is cleared. [Calculated columns](#calculated-columns) are computed from all rows, which the grid does not have; they show empty cells. Sorting is never touched by any of this: every request carries `grid.sort` as set.

**`whenIdle()` and loading.** `whenIdle()` resolves when the grid has rendered what it has. It does **not** wait for the page to answer requests: an answer is the page's to give, and may never come. Rows that are still loading are in the DOM with `aria-busy="true"`, and `getRow(index).data` is `null` for them. To wait for rows, await your own answer (`provideRows()` renders them; `await grid.whenIdle()` after it if you read the DOM), or watch `loadedRowCount` in `ae-grid-status-change` with `statusBar` on. A request that is never answered ends after `timeout` as a failed block, so nothing loads for ever.

### What else the server can do

Four more keys of `remote` hand whole features to the server. Each is off by default, so a page that only serves flat rows keeps working as before; with a key on, the matching setting of the grid (`group`, `tree`, `pivot`) is no longer ignored but **sent with the requests**, and the grid shows what the server answers.

| `remote` key | Type | Default | Notes |
| --- | --- | --- | --- |
| `group` | `boolean` | `false` | The server groups. While `grid.group` (or `grandTotal`) is set, the grid asks for one level of groups at a time and for the rows of a group when it is opened. See [Groups from the server](#groups-from-the-server). |
| `tree` | `boolean \| { childCountField? }` | `false` | The rows are a tree the server holds; the children of a row are asked for when it is opened. `childCountField` (default `"childCount"`) names the field of a row that says whether it has children. See [A tree from the server](#a-tree-from-the-server). |
| `pivot` | `boolean` | `false` | The server pivots. While `grid.pivot` is set, the server names the generated columns and the grid builds the header groups. See [A pivot from the server](#a-pivot-from-the-server). |

When more than one applies, a pivot wins over a tree and a tree over groups. All of them go through the one door, `ae-grid-rows-request` → `provideRows()` / `failRows()`; the extra keys of the request say what is asked for:

| Request key | Present | Meaning |
| --- | --- | --- |
| `group` | `remote.group`, while the grid groups | The group levels, outermost first, exactly as `grid.group` reads back: `[{ column, orderBy?, orderColumn?, direction?, limit?, limitScope? }]`. A key that was not set is not sent (`orderBy` then means `'key'`); the same list goes with every level. |
| `groupKeys` | `remote.group`, `remote.pivot` | The keys of the groups this level is inside, outermost first. `[]` is the top level. |
| `aggregates` | `remote.group`, while the grid groups | `[{ column, aggregate }]`: the aggregates the group rows show (`[]` when no column has one). |
| `grandTotal` | `remote.group`, while `grandTotal` is on, in requests for the top level only | `true`: answer with `total`. |
| `parentId`, `parentIds` | `remote.tree` | The row whose children are asked for (`null`: the top rows), and the ids of its ancestors and its own, outermost first. |
| `pivot`, `pivotSort` | `remote.pivot`, while the grid pivots | The pivot as in `grid.pivot`, and the entries of `sort` that name generated columns, read back as `{ by: 'rows' \| 'value' \| 'total', keys?, column?, aggregate?, direction, nulls }`. |
| `page`, `pageSize` | the grid's [`pagination`](#pagination) | The page on display (counted from 1) and its size. They go with every request while pages are on, also with the requests for the levels inside a group or a row of that page. |
| `detailOf` | `detail.remote` | The request is for the [detail](#masterdetail) of the row with this id, not for rows of the grid: it has `startRow: 0`, `endRow: 10000`, `sort: []`, `filters: {}` and `quickFilter: ''` whatever the grid's sort and filters are, and none of the other keys of this table. |

`startRow` and `endRow` always count **inside the level that is asked for**: rows 0 to 100 of the children of one group, of one row, or of the top level. Every level is loaded in blocks like the flat list, so a group with a million rows costs what a flat list of a million rows costs.

The answer may hold, next to `rows` and `rowCount`:

| Response key | For | Meaning |
| --- | --- | --- |
| `groups` | a level of groups | `[{ key, count?, childCount?, aggregates?, values? }]` from `startRow` on. `key` is the value the group's rows share; `count` its number of data rows (shown after the label; left out: not shown); `childCount` its direct children (0: cannot be opened; left out: learned when it is opened); `aggregates` by column id (`remote.group`); `values` by pivot column `field` (`remote.pivot`). |
| `rowCount` | every level | The number of rows, or groups, of **that level**. Left out: the level grows as blocks arrive and ends at the first short one. |
| `total` | the top level | `{ count?, aggregates?, values? }`: the grand-total row. |
| `pivotColumns`, `pivotColumnCount` | `remote.pivot` | The generated columns in display order, and how many there are in all when the list was cut. |

Whatever arrives is checked. A level of groups answered with `rows` only (or the reverse) is shown as failed with a Retry button; groups without a usable key, surplus entries, counts that are not whole numbers from 0 to 4,294,967,295, aggregates that are not an object and anything else of the wrong shape are dropped or ignored with one console warning each kind. No answer can make the grid throw, loop or allocate by a count alone.

**Stale requests are cancelled.** When the grid no longer waits for an answer, it fires `ae-grid-rows-cancel` with `{ requestIds, reason }` so that the page can abort its fetches: `reason` is `'view'` (the sort, a filter, the grouping, the pivot or the page changed), `'refresh'` (`refreshRows()`), `'evicted'` (the rows scrolled away and their block was dropped), `'timeout'` or `'removed'` (the rows are gone, or a detail was closed). An answer to a cancelled request is ignored (`provideRows()` returns `false`), so aborting is optional.

```js
const aborts = new Map();
grid.addEventListener('ae-grid-rows-request', async (event) => {
  const { requestId, ...query } = event.detail;       // plain JSON: post it as it is
  const abort = new AbortController();
  aborts.set(requestId, abort);
  try {
    const response = await fetch('/rows', { method: 'POST', body: JSON.stringify(query), signal: abort.signal });
    grid.provideRows(requestId, await response.json());
  } catch (error) {
    if (!abort.signal.aborted) grid.failRows(requestId, 'The rows could not be loaded');
  } finally {
    aborts.delete(requestId);
  }
});
grid.addEventListener('ae-grid-rows-cancel', (event) => {
  for (const id of event.detail.requestIds) aborts.get(id)?.abort();
});
```

**Memory is bounded.** `maxBlocks` holds for all levels together. At most 2,000 groups or tree rows are open at once; opening one more is refused and announced. A closed group keeps its rows while there is room and is asked for again otherwise. Levels nest at most 32 deep.

### Groups from the server

```js
grid.remote = { group: true };
grid.group = [{ column: 'country' }, { column: 'city' }];
grid.grandTotal = true;
// Request for the top level:   { startRow: 0, endRow: 100, groupKeys: [], group: [...], aggregates: [{ column: 'amount', aggregate: 'sum' }], grandTotal: true, sort, filters, … }
// Answer:                      { groups: [{ key: 'Finland', count: 5120, childCount: 14, aggregates: { amount: 81234.5 } }, …], rowCount: 37, total: { count: 1000000, aggregates: { amount: 1.2e9 } } }
// Request when Finland opens:  { startRow: 0, endRow: 14, groupKeys: ['Finland'], … }            → { groups: [{ key: 'Turku', … }], rowCount: 14 }   (endRow: its childCount; no grandTotal)
// Request when Turku opens:    { startRow: 0, endRow: 100, groupKeys: ['Finland', 'Turku'], … }  → { rows: [...], rowCount: 412 }
```

- A level with fewer `groupKeys` than `group` has entries is made of groups; the level under the innermost group is made of rows.
- Group rows look and behave like the grid's own: the same `group-row`, `group-toggle`, `group-label`, `group-count` and `group-aggregate` parts, `role="treegrid"` with `aria-level`, `aria-expanded`, `aria-posinset` and `aria-setsize`, ArrowRight / ArrowLeft / Enter / Space and a press on the toggle, `expandAll()` (opens the loaded groups, and every group that loads afterwards as it arrives), `collapseAll()`, `setGroupExpanded(keys, expanded)` and `getRow(index).group`. Counts, aggregates and the order of the groups are the server's: the request carries each level's `orderBy`, `orderColumn` and `direction` (and its `limit` and `limitScope`, which are the server's to apply too) and the grid's `sort`.
- The grand-total row stays at the bottom of the viewport and shows `total.count` and `total.aggregates`.
- Open groups are kept by their key path and round-trip through `view.expansion` (at most 2,000 entries); a group that is open in a view is asked for as soon as its row is loaded. They survive `refreshRows()`, sorting and filtering.
- `rowCount` and `aria-rowcount` count the rows on display (groups, and the rows of open groups), as with the grid's own grouping; a level that is open-ended makes it `-1`.
- The header checkbox and `selectAll()` select the loaded data rows; group rows are not selectable.

### A tree from the server

```js
grid.rowId = 'id';
grid.remote = { tree: true };   // or { tree: { childCountField: 'kids' } }
// Top rows:      { startRow: 0, endRow: 100, parentId: null, parentIds: [], … } → { rows: [{ id: 'a', name: 'Europe', childCount: 44 }, …], rowCount: 6 }
// 'a' is opened: { startRow: 0, endRow: 44, parentId: 'a', parentIds: ['a'], … }  → { rows: [...], rowCount: 44 }   (endRow: its childCount)
```

A row whose `childCountField` holds a number above 0 has that many children, `true` means "some" (the grid learns how many when the row is opened), anything else is a leaf. Tree rows are data rows: they are selectable, editable and take details, and their first data column shows the indentation and the toggle (the `tree-toggle` part, an element in front of the cell's text, as with [`tree`](#tree-data); a row without children has none). `getRow(index).tree` reports `{ level, childCount, descendantCount, expanded, parentId }` (`childCount` is `-1` while the server has only said "some", `descendantCount` is always `-1`: the grid does not know it). `setRowExpanded(rowIndex, expanded)`, `setGroupExpanded(path, expanded)` (the path is the ids of the row's ancestors and its own, outermost first), `expandAll()` (rows open as they load), `collapseAll()` and `view.expansion` work as with `tree`; the keyboard and ARIA are those of groups. `grid.tree` is not needed and not read: the server holds the hierarchy. Sorting and filtering are sent with every level; how a filter treats ancestors is the server's decision.

### A pivot from the server

```js
grid.remote = { pivot: true };
grid.pivot = { rows: ['country'], columns: ['year'], values: [{ column: 'amount', aggregate: 'sum' }], rowTotals: true, grandTotal: true };
// Request: { startRow: 0, endRow: 100, groupKeys: [], pivot: {...}, pivotSort: [], sort, filters, … }
// Answer:  {
//   groups: [{ key: 'Finland', childCount: 0, values: { y24: 120, y25: 180, all: 300 } }, …], rowCount: 37,
//   pivotColumns: [{ field: 'y24', keys: [2024], column: 'amount', aggregate: 'sum' },
//                  { field: 'y25', keys: [2025], column: 'amount', aggregate: 'sum' },
//                  { field: 'all', total: true, column: 'amount', aggregate: 'sum' }],
//   total: { values: { y24: 5000, y25: 7000, all: 12000 } } }
```

- `pivotColumns` names the generated columns in display order: `field` is the key of each group's `values` that holds the cell; `keys` has one key per entry of `pivot.columns`; `total: true` marks a row total; `column` and `aggregate` name the entry of `pivot.values`. The grid gives the columns the same ids as its own pivot (`pivot:<keys>:<column>:<aggregate>`, `pivot:total:…`, and `pivot:rows` for the row groups), builds the header groups from the keys, and formats cells like the value column. `getPivotColumns()` and the `ae-grid-pivot` event report them.
- Send `pivotColumns` with every answer for the top level; until the grid has them it shows the row-group column only. At most `pivot.maxColumns` (and never more than 1,000) are taken; `pivotColumnCount` says how many there are when the list was cut, and the grid then reports the pivot as truncated.
- With more than one entry in `pivot.rows` the row groups nest: a group with `childCount` above 0 can be opened and its level is asked for with `groupKeys`.
- A sort on a generated column is sent in `pivotSort` (which cell or total, by keys), so the server does not have to parse column ids.
- Pivot cells are read-only, as with the grid's own pivot. `applyRowChanges()` does nothing while a pivot is shown; call `refreshRows()` after the data changed.

### Pages

```js
grid.remote = { rowCount: 1_000_000 };
grid.pagination = { pageSize: 50 };     // the same setting as for local rows
grid.goToPage(4);
grid.getPage();                // { page: 4, pageCount: 20000, pageSize: 50, rowCount: 1000000, from: 151, to: 200, firstRow: 0, lastRow: 49 }
grid.addEventListener('ae-grid-page-change', (e) => save(e.detail));
```

Pages are the grid's [`pagination`](#pagination): one setting, one pager, one event and one set of methods for local rows and for a server. `remote` has no key for it. With `remote` set, a page is what the server sends: the grid shows only the rows of one page and asks for exactly that page, one request per page with `startRow = (page - 1) * pageSize`, `endRow = startRow + pageSize`, and `page` (counted from 1) and `pageSize` for servers that count that way. A page that was shown is kept (up to `maxBlocks` pages), so going back does not ask again.

What differs from pages of local rows:

- **The view holds the rows of the page only.** `rowCount`, `aria-rowcount`, row numbers (`rowNumbers`) and `aria-rowindex` count within the page; `getPage().firstRow` is 0. `from` and `to` are the positions in the whole result.
- **Page size**: a whole number from 1 to 1,000 (one answer holds a page). A larger one is cut to 1,000 with a warning, and `'auto'` is refused with a warning (pages of 100 rows); the size list offers no "Fit".
- **A change of the sort or a filter goes back to the first page.** `refreshRows()` reads the current page again.
- **Unknown length.** Until the server has said how many rows there are, `pageCount` and `rowCount` are `null`, the pager shows "151–200" without a total, Last is disabled and `goToPage('last')` returns `false`; Next works until a page comes back short. A page from a saved view is asked for as it is and corrected when the number of rows is known.
- **With groups, a tree or a pivot from the server** the pages are pages of the **top level**: 50 top-level groups (or top rows) per page, each with all of its children when it is opened. `keepGroups: false` does not apply.
- Selection is by row id and survives page turns; `selectAll()` selects the loaded rows of the page on display. Exports and copies write the rows of the view, which is the page: `scope: 'page'` and `scope: 'view'` are the same.

### Changes without reading again

When the page knows what changed on the server (it made the change itself, or it was told), it can show that in the loaded rows without asking for anything:

```js
const result = grid.applyRowChanges({
  add: [{ id: 'n1', country: 'Finland', amount: 12 }],
  addIndex: 0,                       // position in its level; default: at the end
  groupKeys: ['Finland', 'Turku'],   // remote.group: the group the added rows belong to (remote.tree: parentId)
  update: [{ id: 's7', country: 'Finland', amount: 99 }],   // whole rows, matched by rowId
  remove: ['s9', 's10'],
  groups: [{ groupKeys: ['Finland'], count: 5121, aggregates: { amount: 81246.5 } }],  // [] is the grand-total row
});
// → { added: 1, updated: 2, removed: 2, missed: 0 }
```

- Needs `rowId`. Each list takes at most 10,000 entries. `missed` counts entries that named no loaded row, group or level, or were not objects; they are skipped.
- **Add** puts rows into one level at `addIndex`; the rows after them move down and the level's count, and the counts of the groups around it, grow. Rows added to a level that is not loaded are counted only (they will be read when it is opened). **Remove** takes rows out wherever they are loaded and lowers the counts on the way up. **Update** replaces loaded rows in place; it does not move a row whose sort or group value changed (remove and add it, or refresh the level).
- No request is made for rows that are loaded. When a removal pulls rows that were never loaded into view, the block that holds them (with `pagination`, the page) is read again, once; its loaded rows stay on display meanwhile.
- The **selection** keeps its rows (removed ids are dropped from it), the **active cell** stays on its row (or on the row that took its place when it was removed), the **scroll position** keeps the top row where it is, and open groups stay open.
- Aggregates are the server's: pass the new ones in `groups`, or refresh the group.
- `refreshRows({ groupKeys })` or `refreshRows({ parentId })` reads **one level** again (and the open levels below it), keeping what is open; `refreshRows()` reads everything.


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
| `template: 'keyValue'` + `fields` | `(string \| { field, label? })[]` | Up to 100 fields. The label is `label`, else the header of the column with that id, else the field name. A field that names a column (by its id, hidden columns too) shows what that column's cell shows as text: the value the column reads (also when its `field` is another one), the result of a [calculated column](#calculated-columns), a staged value of a [batch](#batch-editing), formatted like the cell; a column with a [renderer](#cell-renderers) shows its formatted value. Any other field is read from the row as it is. An open list follows the row: an edit, a calculated column that is computed later, a new format or locale write its values again. Text only. |
| `height` | `number` | Fixed height of a detail in CSS pixels, 48–2000. |
| `maxHeight` | `number` | Without `height` the detail is as tall as its content (computed from the number of rows or fields, not measured), up to this cap. 48–2000, default 320. Longer content scrolls. |

The toggle is a button (`role="button"`, `aria-expanded`, `aria-controls`) in the cell of an extra first column (after the checkbox column, pinned left, 40 px, id `ae-grid:detail`, not part of `view.columnOrder`). The detail is a `role="group"` region inside that same cell, so the grid's rows, `rowCount`, `aria-rowindex` and display positions do not change when a detail opens; the row just gets taller. Details therefore take no part in selection, cell ranges, copying or exports.

- **Open and close:** a press on the toggle, Enter or Space on the toggle cell, or `setDetailExpanded(rowId, expanded)`. The toggle's hit area is its whole cell (40 px wide and as tall as the row's cells, 32 px by default) for every kind of pointer; raise `rowHeight` for a taller target on touch screens. Its arrow points to the inline end while the detail is closed (left in a right-to-left grid) and down while it is open. Each change fires `ae-grid-detail-toggle` with `{ rowId, rowIndex, expanded, source }`.
- **Into and out of a detail:** F2 on the toggle cell moves focus into the detail (opening it first); Escape or F6 inside moves focus back to the toggle cell. Escape first serves the nested grid when it uses the key itself (to clear a cell range, say). Tab is never caught. While focus is inside a detail, its row is the grid's active row and stays rendered.
- **Cell ranges:** a detail is not a cell. A range across rows with open details tints and frames the cells of those rows and leaves the details as they are, and copying, cutting or exporting it writes the cells only.
- **Tab stops:** an open detail is a tab stop of its own, next to the grid's active cell: the nested grid's active cell, or the field list (which takes focus so that it can be scrolled with the keyboard). Tab and Shift+Tab reach and leave them in DOM order, which for recycled rows is not the visual order; F2 and Escape are the dependable way in and out.
- **State:** the open rows are kept by row id, at most 500 (the oldest closes beyond that), and round-trip through `view.detailExpanded`. A detail follows its row through sorting, filtering, grouping, tree data and server-side blocks; a row that is filtered out or not loaded keeps its state and shows the detail again when it is back. It follows its row through a [move](#moving-rows) and through new `data` as well, by row id, and shows what the row holds then: a detail whose row is another object than before is built again (a nested grid keeps its view), one whose row is the same object stays as it is. **A detail closes when its row has left the data** (new `data` without it, a row dragged to another grid): `ae-grid-detail-toggle` fires with `expanded: false`, `rowIndex: -1` and `source: 'api'`, and `view.detailExpanded` no longer lists it; a row with the same id that comes later starts closed. An id from a view that was applied before any row had it keeps waiting for its row, and with server-side rows nothing closes this way (a row that is not loaded may only be not loaded). Without `rowId` a row's id is its index: when the grid itself changes the order (`editMode="apply"`: a row moved inside the grid, rows dropped into it or dragged out of it), the open details go with their rows to the new indices (a detail from the server is asked for again under the new id, and the detail of a row that left closes); after new `data` that you assign, the detail at an index is the detail of the row that is there now.
- **Scrolling:** rows with open details have their own height in the row geometry, so scrolling stays exact, also scaled at a million rows; opening or closing a detail keeps the row at the top of the viewport where it is. A nested grid that scrolls out of the rendered window is let go and built again, with the view it had (sort, filters, column widths), when its row comes back.
- **Events** of a nested grid and pointer or keyboard events inside a detail stop at the detail; listen on `getDetailElement(rowId)` for them.
- **A nested grid is a whole grid.** Its `columns` take [renderers](#cell-renderers), [richer editors](#richer-editors) and [formulas](#calculated-columns), and it has its own cell context menu, find, notes, fill handle and batch (set them on `getDetailElement(rowId)`). From the outer grid it takes `locale`, `messages`, `clipboardOptions` (so the formula guard holds in its copies), `emptyValues`, `editMode` and `allowCustomCells`. The outer grid's find, notes, ranges, copies and exports do not reach into details.
- Group rows, the grand-total row and rows that are not loaded have no toggle. Set `rowId` so that open rows are remembered by id rather than by index.

## Pagination

```js
grid.pagination = true;                                  // 100 rows a page, with a pager under the rows
grid.pagination = { pageSize: 50, page: 3 };             // page 3 of pages of 50
grid.pagination = { pageSize: 'auto' };                  // as many rows as fit the grid's height
grid.pagination = { pageSize: 25, pageSizes: [25, 100], pager: true, keepGroups: true };
grid.pagination = false;                                 // all rows (default)
```

One setting pages local rows and [server-side rows](#pages). With local rows, sorting, filtering and grouping work on all rows and a page is a part of their result: rows on other pages are still rows of the view, so `rowCount`, `aria-rowcount` and every `aria-rowindex` are those of all rows, and a view index means the same row with and without pages. With `remote` the server sends one page and the view holds its rows only; [Pages](#pages) lists what differs. Assigning an equal setting again changes nothing, so a framework that assigns it on every render does not turn back to the first page.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `pageSize` | whole number 1 to 1,000,000, or `'auto'` | `100` | Rows of a page. `'auto'`: as many as fit the height of the grid, so a page never scrolls; it follows the grid's size. What else takes height is counted: header groups and the filter row, pinned rows, the total row, a horizontal scrollbar, the status bar and the pager, at any `rowHeight`, from the first render on and whenever one of them comes or goes. At least one row. A larger page scrolls like any rows. |
| `page` | whole number from 1 | `1` | The page to show. A page past the last one shows the last one; a page asked for before the rows are there is kept for when they are. |
| `pageSizes` | `number[] \| false` | `[25, 50, 100, 250]` | The sizes offered in the pager (at most 20); `false` for no size list. The size in effect is always listed; with `pageSize: 'auto'` the list also offers "Fit". |
| `pager` | `boolean` | `true` | Show the pager. With `false`, turn the pages from code. |
| `keepGroups` | `boolean` | `true` | While rows are [grouped](#grouping-and-aggregation) or a [tree](#tree-data): `true` counts top-level rows, so a page holds `pageSize` groups together with every row open under them and a group is never cut by a page (the page grows when a group is opened). `false` counts every displayed row; an open group may go on to the next page. |

Reading `grid.pagination` gives `false` or these settings with the page on display. Anything that is not `false`, `true` or an object turns pagination off with a warning; a key that is not understood is ignored with a warning.

**The pager** (`part="pager"`, a labelled group across the whole width at the bottom of the grid, under the rows, the side bar and the [status bar](#status-bar), and after the rows in the Tab order) holds, in this order: the page-size list (`part="pager-size"`, "Rows per page"), the text "101–150 of 600" (`part="pager-status"`), and First, Previous, the page number field (`part="pager-page"`, "Page … of 12"), Next and Last (`part="pager-button"`). The numbers are formatted for `locale` and every word comes from the [message table](#localisation). All controls are native and reached with Tab; Enter in the page field goes to that page (clamped to the pages there are). A button that cannot be used is `aria-disabled` and keeps the focus, so focus is never lost at the last page. The pager is one line of `--ae-grid-pager-height` while its parts fit side by side. In a grid narrower than about 34rem the words go and the controls stay: the text "101–150 of 600" is left out, and the labels "Rows per page" and "Page" are out of sight but still name their fields for assistive technology. Where the controls still do not fit on one line (below about 25rem with the default texts, a phone held upright; earlier with long translations) **the pager wraps instead of pushing a control out of the grid**: the page-size list takes a line of its own above the buttons and the page field, a group that alone is wider than the grid wraps too, and words break only when they alone are wider than the grid. The pager is then as tall as its lines and the rows get what is left (`pageSize: 'auto'` follows), in left-to-right and right-to-left layouts alike. With `keepGroups` the numbers count top-level rows.

**Keyboard in the rows.** The navigation keys stay on the page: ArrowDown on the last row of the page stays there (or goes to the total row, which is under every page), ArrowUp on the first row goes to the header, Ctrl+Home and Ctrl+End go to the first and last row of the page (Ctrl+End to the total row when there is one). **Alt+PageDown** and **Alt+PageUp** turn to the next and previous page from any cell; the active cell moves to the first row of the new page in the same column, and a page that was asked for (in the pager, with these keys, or by `goToPage()`) is announced ("Page 2 of 12, rows 51 to 100 of 600"). A page that follows something else (the active cell, a filter that leaves fewer pages) is not.

**From code.** `grid.goToPage(3)`, `goToPage('next' | 'previous' | 'first' | 'last')`, and `grid.getPage()` → `{ page, pageCount, pageSize, rowCount, from, to, firstRow, lastRow }` (`from`/`to` count the paged rows from 1; `firstRow`/`lastRow` are view indices, -1 on an empty page). `ae-grid-page-change` fires with the same object plus `source` whenever any of it changes: a page turn (`source: 'user'` from the pager or the keys, `'api'` otherwise), another page size, or fewer or more rows after a filter. `focusCell()` and `scrollToRow()` with a row on another page turn to that page: the active cell is always on the page shown. A focused cell that a sort or filter moves takes its page with it; without focus in the rows the page stays and the active cell comes to it.

With the rest of the grid:

- **Sort, filter, grouping**: the pages are pages of the result. When fewer rows are left than the page needs, the last page is shown.
- **Selection** is by row and spans pages; the header check box and Ctrl/⌘+A select all rows, not the page.
- **Cell ranges** are ranges of view rows and may reach over a page boundary (from code; Shift+Arrow turns the page with the active cell). Copy and `exportCsv`/`exportXlsx` with `scope: 'range'` write all their rows.
- **Export**: `scope: 'page'` writes the data rows of the page on display; `scope: 'view'` (default) writes all rows.
- **[Merged cells](#cell-spanning)** end with the page: a run of equal values that crosses a page boundary is one cell on each page, whole on that page (its text, `aria-rowspan`, `getCellSpan()`, the active cell and a range that grows over it are those of the page). Files and copies do not depend on the page: `scope: 'view'` and a range write the merged cells of all their rows, `scope: 'page'` those of the page.
- **[Charts](#charts)** draw the rows of the view, not of the page: turning a page does not change a chart, and a chart with `rows` draws the rows at those positions of the view whichever page shows them. With [`remote`](#server-side-rows) the view is the page, so a chart there is of the page.
- **Calculated columns** that are still being filled in do not hold up the pages: the rows, the pager and `goToPage()` work at once, and the calculated cells of the page on display are computed ahead of the rest.
- **The total row** and [pinned rows](#pinned-rows) are in their bands under and above every page.
- **View state**: `view.pagination = { page, pageSize }` holds the page when it is not the first and a size chosen in the pager when it differs from `pagination.pageSize`; a view without the key is the first page at the configured size. `ae-grid-view-change` fires with reason `'pagination'`. The page is nowhere else in a view: a view that carries `view.page` or `view.pageSize` (keys of an earlier form) is applied without them, with one console warning that names the keys and `view.pagination`.
- **[Server-side rows](#server-side-rows)**: the server sends the page; see [Pages](#pages) for what differs.
- **[Master/detail](#masterdetail)**: an open detail makes its page taller; it does not move rows to another page.

Not done: a check box that selects only the rows of the page, and a pager above the rows.

**Details from the server.** With `remote: true` the content of a detail is not a field of the row: it is asked for when the detail is first shown, through the same event as rows.

```js
grid.detail = { remote: true, columns: orderColumns, rowId: 'no' };   // or { remote: true, template: 'keyValue', fields: [...] }
grid.addEventListener('ae-grid-rows-request', async (event) => {
  const { requestId, detailOf } = event.detail;
  if (detailOf === undefined) return serveRows(event);            // a block of rows, as before
  try {
    grid.provideRows(requestId, { rows: await fetchOrders(detailOf) });  // keyValue: one row whose fields are shown
  } catch {
    grid.failRows(requestId, 'Orders are not available');
  }
});
```

| `detail` key | Type | Notes |
| --- | --- | --- |
| `remote` | `boolean` | Default `false`. `field` is then not needed. Works with server-side rows and with `data` (the master rows may be local). |
| `remoteCache` | `number` | Details kept after they were loaded, 1–500, default 50. The least recently shown go first; a detail on display is never dropped. |

- **Loading:** the detail opens at once, 64 px tall, with "Loading details" (`detail-loading` part) and `aria-busy="true"` on the region; the opening is announced as "Loading details". When the rows arrive the detail takes the height they need and "Details loaded" is announced.
- **Errors:** after `failRows()`, an answer without `rows`, or no answer within `remote.timeout` (30 s by default), the detail shows the message and a Retry button (`detail-error`, `detail-retry` parts). F2 on the toggle cell moves focus to the button; it is also a tab stop. Retry asks again; focus stays in the detail and moves into the nested grid when it has loaded.
- **Cancelled:** closing a detail that is still loading fires `ae-grid-rows-cancel` (`reason: 'removed'`) and the late answer is ignored.
- **Kept:** a loaded detail is kept by row id, so closing and opening it, scrolling it away and back, sorting and filtering do not ask again. `refreshDetail(rowId)` reads one again, `refreshDetail()` all that are kept; `refreshRows()` (without options) does that too. A detail takes at most 10,000 rows; more are cut with a console warning.

## Pinned rows

```js
grid.pinnedRows = {
  top: ['row-17', { name: 'Target', total: 5000 }],   // a row id of `data`, or a row object
  bottom: [{ name: 'Total', total: 69650 }],
};
```

Pinned rows are shown in two bands that do not scroll vertically: `top` under the header, `bottom` at the lower edge of the grid. Their cells line up with the columns (pinned columns, widths, order, hidden columns, horizontal scrolling) and are formatted like any cell; cells are text: a [renderer](#cell-renderers) column shows the text its widget displays (the label of a link or badge, `Yes` / `No`), never the widget. An entry is either

- the **id of a row** of `data` (needs `rowId`; with server-side rows it shows once the row is loaded). The row is shown in the band **and** stays in its place among the scrolling rows. The band shows what the row's cells show: [calculated](#calculated-columns) values, and [pending](#batch-editing) values with the pending mark; or
- a **row object** of its own, read with the columns' fields. It is data, like `data` itself. A [calculated](#calculated-columns) column has no field and nothing is calculated for the object: the cell shows the value the object has under the column's `id`.

At most 50 rows per band; an id counts once. Keep the bands small: they share the grid's height with the scrolling rows.

Pinned rows take no part in sorting, filtering (also the advanced filter and the row filter), the quick filter, grouping, selection, cell ranges, copying, exports, editing, the fill handle, [find](#find-in-grid), [notes](#cell-notes) or the [cell context menu](#cell-context-menu), and a press on them does not change the active cell. Shift+F10, Shift+F2, F2 and the fill keys do nothing on them. They are rows of the grid for assistive technology: each band is a `rowgroup`, the rows are numbered in reading order (header 1, top band, scrolling rows, bottom band; `aria-rowindex` of the first scrolling row is 2 plus the rows pinned on top) and `aria-rowcount` includes them.

Keyboard: ArrowDown on the header and ArrowUp on the first row lead into the top band; ArrowDown on the last row leads into the bottom band; inside a band the arrow keys, Home and End move between its cells and out of it, and Ctrl+Home / Ctrl+End go to the first / last cell of the scrolling rows. The grid stays a single tab stop: cells of pinned rows take focus but are never the tab stop, are not reported by `activeCell` or `ae-grid-cell-focus`, and Tab from one of them leaves the grid.

The pinned **ids** round-trip through `view.pinnedRows` (`{ top, bottom }`); row objects are not view state and stay where they are when a view is assigned (the ids of the view take the places of the ids there were, in order; further ids follow at the end). Setting `pinnedRows` fires `ae-grid-view-change` with reason `'pinned-rows'` when the ids changed.

## Cell spanning

A cell can cover several rows or several columns. Both are described per column, as data:

```js
grid.columns = [
  // Consecutive rows with the same region show one tall cell.
  { id: 'region', rowSpan: true },
  // Countries merge only inside one region: "Total" under two regions stays two cells.
  { id: 'country', rowSpan: { within: ['region'] } },
  // The cell of a row whose `kind` is "section" covers this column and the next two.
  { id: 'title', colSpan: { rules: [{ when: { kind: 'text', op: 'equals', value: 'section' }, field: 'kind', span: 3 }] } },
  { id: 'qty', type: 'number' },
  { id: 'price', type: 'number' },
];
```

**`rowSpan`** merges the column's cells downwards: a run of consecutive rows of the view with equal values is one cell, shown in its first row.

| Key | Default | Meaning |
| --- | --- | --- |
| `true` | | Merge rows whose value in this column is equal (the same text, number or boolean; the same instant for dates). |
| `by` | the column | A field (or column id) whose value decides instead: `{ by: 'orderId' }` merges the cells of one order whatever they show. |
| `within` | `[]` | Fields (or column ids) that must be equal too, at most 8: the cell never reaches over a change of an outer column. |
| `blanks` | `false` | `true`: empty cells (`null`, `undefined`, `''`, `NaN`) merge with each other like any other value. By default an empty cell is never merged. |

**`colSpan`** makes a cell cover the columns that follow it in its row (in display order):

| Form | Meaning |
| --- | --- |
| a number | Every cell of the column covers that many columns. |
| `{ field }` | The number of columns is read from that field of the row; anything that is not a whole number above 1 means one column. |
| `{ rules }` | At most 20 rules `{ when, field?, span }`. `when` is a [filter](#filtering) condition (`{ kind, op, value }`), tested against the row's value of `field` (default: the column itself); the first rule that matches gives `span`. `field` beside `rules` is the fallback. |

What a spanning cell is:

- **One cell.** It is the grid's own cell of its first row and first column, made taller or wider, with `aria-rowspan` / `aria-colspan` and `part="cell merged-cell"`. The positions it covers have no cell: their elements are hidden and are not in the accessibility tree. It shows the value of its first row; the other rows keep their own values in the data (they are equal, unless `by` says otherwise) and are what sorting, filtering, aggregates, find and CSV read.
- **The text stays in sight.** While a merged cell is taller than the viewport, its text stands at the top of the part that is visible.
- **Never both, and columns win.** A cell spans rows or columns. A cell that takes part in a column span (the wide cell itself and the positions it covers) is not merged with the rows above or below it. A column may carry `rowSpan` and `colSpan` together: the rows in which its cell is one column wide merge as usual, and every row in which it is wide is a cell of its own that ends the merged cell above it. With a plain number as `colSpan` every cell is wide, so `rowSpan` on that column has no effect. Either way the console says so once per column (`column "title" has rowSpan and colSpan: colSpan wins, …`).
- **Where a merged cell ends**: at a row that is not a data row (a group row, the total row), at a row that is not loaded ([server-side rows](#server-side-rows)), at the last row of a page ([pagination](#pagination); the next page starts a cell of its own), at a row with an open [detail](#masterdetail), at an empty value (without `blanks`), and after **8,192 rows**: longer runs are shown as cells of at most 8,192 rows that start at multiples of 8,192, which bounds the work per scroll position (a cell is found by reading at most that many rows of one column, never the whole column). In a grid where many columns merge or span by rule the cells are shorter, see [the cost of spans](#the-cost-of-spans). A wide cell ends at the edge of its pinned region (pinned columns are never covered by an unpinned cell or the other way round), before a column the grid adds itself (checkboxes, row numbers, detail toggles) and at the last column; at most 2,000 columns.
- **Windowing is unchanged.** Only the rows and columns near the viewport are in the DOM. A merged cell whose first row is far above the viewport is still that row's cell: the row stays rendered (one extra row per merged column at most) and its cell is drawn over the visible part. The same holds for a wide cell whose first column is scrolled out to the side.
- **Keyboard.** The active cell is always a whole cell: a position that is covered (from `focusCell()`, a click on the lower part of a merged cell, or a row that moved under a merged cell after a sort) leads to the cell that covers it. Arrow keys step over a spanning cell as one cell. A walk along a row that passes through a merged cell comes out in the row it came in on, and a walk along a column that passes through a wide cell comes out in its column. Enter, F2 and typing edit the cell, which writes the row it shows.
- **Ranges.** A [cell range](#cell-ranges) holds whole cells: it grows over every spanning cell it touches, and `grid.ranges`, `cellCount`, the drawn rectangle and `aria-selected` are those of the grown range. Shift+arrow moves the edge by whole cells: it grows past the cells at the edge, and shrinks to the nearest place where no merged cell is cut. Ranges of more than 2,048 rows look for wide cells in their first and last 2,048 rows only (in as many rows as a merged cell can cover, when that is fewer: see [the cost of spans](#the-cost-of-spans)).
- **Copy and export.** The tab-separated text of a [copy](#copy) and [CSV](#export) hold every row's own values, so the data stays complete for whoever reads it. The `text/html` table of a copy writes spanning cells with `rowspan` and `colspan` (`spans: false` turns that off), [XLSX](#export) writes merged cells (`spans`, at most 100,000; every cell keeps its value, a spreadsheet shows the first one of each merged region), and a [PDF](#pdf) draws one box, with the text repeated at the top of the next page when the cell goes on. A range or a column list that holds only part of a spanning cell gets that part.
- **`grid.getCellSpan(rowIndex, columnId)`** answers which cell covers a position; `grid.getCellElement()` returns that cell's element.

### The cost of spans

Finding the ends of a merged cell means looking at the rows around it: comparing the values that decide (one per merging column, plus one per `within` entry), and testing the `colSpan` rules of each row, because a cell that is wide in a row does not merge there. Each of the two is cheap; their product over thousands of rows is not, so the grid bounds it before it reads a row:

| Limit | Value | What happens beyond it |
| --- | --- | --- |
| Values compared per row, over all merging columns (`1 + within.length` each) | 4,096 | The column that crosses the limit and the merging columns after it show plain cells. |
| `colSpan` rules and fields per row, over all columns (`rules.length`, plus 1 for `field`; 1 for a plain number) | 4,096 | The `colSpan` of the column that crosses the limit and of the columns after it is ignored. |
| Work per block of rows: rows × (values compared + rules and fields) | 262,144 | A merged cell covers at most the largest power of two of rows that keeps the product within the limit, between 32 and 8,192. |

Columns are counted in the order they are shown. Each cut is reported once with `console.warn`, for example `rowSpan: with 199 merging columns and 3980 colSpan rules a merged cell covers at most 32 rows`. Up to 32 per row (three merging columns with a `within` entry each and a column with twenty rules, say) nothing changes: cells cover up to 8,192 rows. With 40 merging columns it is 4,096 rows, with 199 merging columns that have 20 rules each it is 32. A longer run of equal values goes on in the next cell, as it does after 8,192 rows.

So the first rows of a grid appear in the same time whatever its columns say about spans, scrolling to another place costs at most one block of work (a few milliseconds), and selecting all cells does not depend on the number of rows.

Spans are descriptions, validated like every column key: a wrong type, an unknown field name, a negative or absurd count is ignored (or cut to the limit) with one console warning, and the column shows plain cells. Spanning is not applied to the cells of a [pivot](#pivot)'s generated columns, to [pinned rows](#pinned-rows) (they are text) or to group rows. Not supported: a cell that spans rows and columns at once, merged cells inside the rows pinned in bands, and spans that reach across the pinned regions.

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
  // advancedFilter: { op: 'and', conditions: [...] }           only while an advanced filter is set
  // sideBar: { open: 'columns' }                               only while the side bar shows another panel than `grid.sideBar` says
  // pagination: { page: 3, pageSize: 25 }                      only while `pagination` is on: the page when it is not the first, a size chosen in the pager
  // charts: [{ id: 'chart-1', type: 'column', category: 'region', series: ['sales'] }]   only while the grid has charts
}
```

The three grouping keys are left out of the view while they have their default values, and a view without them restores "not grouped".

Assigning `grid.view = saved` restores exactly that view; reading it back gives an equal object. Assignment replaces the whole view: a key that is left out returns to what the column definitions say (`grid.view = {}` resets everything). Use the `sort`, `filters` and `quickFilter` properties to change one aspect.

Columns are displayed as left-pinned, then unpinned, then right-pinned columns, each group in `columnOrder`.

`columnOrder`, `columnWidths`, `pinned` and `hidden` are what the column menu, dragging, the column chooser and `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns` and `resetColumns` change. The filter row setting (`filterRow`) is a property of the grid, not part of the view.

Validation: unknown column ids, entries of the wrong type and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut; at most 8 group levels and 2,000 toggled groups are used, and key paths that are not arrays of strings, finite numbers, booleans or `null` are dropped. A filter for a filterable column that cannot be understood is kept as `{ kind: 'invalid' }` and matches no rows (see [Filtering](#filtering)). Each problem is reported once with `console.warn`. Nothing in a view can execute code.

`detailExpanded` holds at most 500 row ids and `pinnedRows` at most 50 per band; entries that are not row ids are dropped with a warning. With server-side rows the view is what the requests carry (`sort`, `filters`, `quickFilter`); `remote` itself is a property, not part of the view. With `remote.group`, `remote.tree` or `remote.pivot` the open groups and rows are in `expansion` (key paths; for a tree, the ids of the row and its ancestors), and with `remote.pagination` the page is in `page` and `pageSize`; a view that is assigned before `remote` keeps both for when it is set.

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
| `guardFormulas` | `false` | Prefix text cells and copied headers with `'` when they start with a tab or a carriage return, or when their first character after everything a spreadsheet may drop or trim (white space of any kind, control and format characters such as U+001F, zero-width characters, the byte order mark; decided by Unicode properties, not by a list) is `=`, `+`, `-` or `@`, or a compatibility form of one of them such as the full-width `＝`, in the plain-text and the HTML flavour alike. A boolean shown through `format.trueText` / `falseText` counts as text. |
| `groupRows` | `false` | Also copy the group rows and the total row inside the selection (see [Group rows in ranges, copies and exports](#group-rows-in-ranges-copies-and-exports)). |
| `notes` | `false` | Add a last column, headed "Notes", with the [notes](#cell-notes) of each row's copied cells: one line per note, `Column: text`, with the author in brackets when the note has one. The column is text like any other (quoted when it has several lines, and guarded with `guardFormulas`). |
| `spans` | `true` | Write [spanning cells](#cell-spanning) with `rowspan` and `colspan` in the `text/html` table. The tab-separated text always holds every row's own values. |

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

Cells that are not emptied are untouched and counted: `readOnly` (the column is not editable, or the row or cell is read-only, or it is the row id) and `required` (the editor requires a value, or the cell is a checkbox, which has no empty state). In a grid without editable columns a cut is a copy and says that the cells cannot be edited. [Calculated columns](#calculated-columns) are copied and counted as `readOnly`; a [renderer](#cell-renderers) cell is copied as its value and emptied like any cell; with [`editBatch`](#batch-editing) the emptied cells are staged, not written, and the copy holds the pending values. Pivot cells, group rows and the total row are copied and never emptied.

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
const pdf = await grid.exportPdf({ orientation: 'landscape', title: 'Orders' }); // Blob, application/pdf
await grid.exportCsv({ scope: 'range', bom: true, downloadFileName: 'selection.csv' });
```

The three methods wait for pending sorting and filtering, then write **the current view**: every data row that passes the filters, in the order the grid shows them (with grouping: group by group, including the rows of collapsed groups), the visible columns in display order, with a header row. They return a `Promise<Blob>` and fire `ae-grid-export` (`{ format, rowCount, columnCount, size, truncated }`, for a PDF also `pageCount` and `replacedCharacters`) when done. The work runs in slices of about 10 ms, so the page keeps responding; `ae-grid-export-progress` (`{ operation, rowsDone, rowCount }`) fires about ten times a second. A million rows take seconds rather than minutes; how many depends on the data, the format and the machine.

**Before a file is built** the grid fires the cancelable `ae-grid-export-start`: `{ format, rowCount, columnCount, truncated }`, and for a PDF `pageCount`. Nothing has been read for the file at that point: `rowCount` is the rows the export is about to read, `pageCount` how many pages they take, and `truncated` says whether a limit will cut the file short. With `pageCountExact: true` the count is the one the file will have (or would have without `maxPages`): rows of one line in one table, whatever the title, the header lines, the page numbers, the fonts and the number of sheets a row is split over. It is `false`, and `pageCount` an estimate that counts every row as one line on one table, with `wrap`, with `groupPageBreaks`, for an export of several cell ranges (each starts a page of its own), when the limit of cells will cut the rows short, and for more than 200,000 rows of a view that holds rows the export does not write (group rows and the total row without `groupRows`, in `scope: 'page'` and `'range'`; rows of a server that are not loaded). Up to that number such rows are counted out, so the pages are those of the rows that are written. An estimate is not a bound in one direction. With `wrap` and `groupPageBreaks` the file has at least that many pages. With several ranges it can have more or fewer: every range starts a page of its own, and all rows are counted on the sheets the first range is split over, so a short wide range before a long narrow one is announced with more pages than the file gets. When the limit of cells cuts the rows, the file has fewer. `preventDefault()` stops the export, and its promise rejects with an `AbortError` as it does when `signal` aborts. This is where a page asks "this will be 22,000 pages, go on?" or refuses a file it does not want built:

```js
grid.addEventListener('ae-grid-export-start', (event) => {
  const { format, rowCount, truncated } = event.detail;
  if (format === 'pdf' && truncated) event.preventDefault(); // offer CSV instead, or ask for a filter
});
```

**How large a file gets.** Each format has a limit that is enforced before the work is done, and a file that a limit cut short says so (`truncated` in `ae-grid-export`, an announcement, and a `console.warn` unless the limit is one the call itself set; see [what the console is told](#what-the-console-is-told-about-an-export)):

| Format | Limit | Why |
| --- | --- | --- |
| CSV | 50,000,000 cells | A million rows of 17 columns are 150 MB of text in a few seconds; data of that size is what the format is for. |
| XLSX | 1,048,575 data rows (what a sheet holds) and 50,000,000 cells | |
| PDF | 2,000 pages unless `maxPages` asks for more (up to 50,000), and 50,000,000 cells | A PDF is read and printed. 2,000 A4 pages are about 89,000 rows and 6 MB in two seconds; every row of a million would be 22,000 pages and 70 MB in half a minute, which nobody means by choosing "PDF" in a menu. Code that does mean it passes `maxPages`. |

**An export started from the grid's own menu** (the Export item of the [cell context menu](#cell-context-menu)) has no page code around it, so the grid shows what it does itself, in every format alike: when the export still runs after 0.4 s, a small notice over the last rows of the grid, at its inline end, shows the format, the rows written so far (of how many, unless a limit will cut the file short: then the bar only shows that work goes on), a progress bar and a **Cancel** button (parts `export-progress`, `export-progress-text`, `export-progress-bar`, `export-cancel`). It takes no focus; Escape in a cell cancels as well, and that is announced with the notice. Cancel takes effect at once, whatever the export is doing at that moment (reading rows, compressing a page or a sheet): the notice goes, "Export cancelled" is announced, no file is saved and no `ae-grid-export` fires. Focus stays in the cell it was in, and comes back to it when Cancel or Close was reached with Tab or pressed with a pointer. The notice never reaches over an edge of the grid: it is as wide as its text up to the width of the grid less 16 px (at least 160 px, so a grid should be 176 px wide or more), its text wraps where that is not enough, and it is placed again whenever its text or the size of the grid changes, in both writing directions and with translated texts of any length. When a limit cut the file short, the notice stays with "Exported the first 89,000 rows to PDF; the rest did not fit" until it is closed, so that is seen and not only announced; `ae-grid-export` reports it to the page (`truncated`), and the console is not told. Exports that your code starts show nothing: use `ae-grid-export-progress` and `signal`.

Options common to all three (plain data except `signal`):

| Option | Default | Meaning |
| --- | --- | --- |
| `scope` | `'view'` | `'view'`: every data row of the view, whether or not its group is expanded. `'range'`: the selected ranges, one under the other, each cell once as in a [copy](#copy) (the active cell when there is none); the header row comes from the first range. `'page'`: the data rows of the page on display, with [`pagination`](#pagination) on (all rows without it). |
| `groupRows` | `false` | Also write the group rows and the total row; the file then holds the rows as displayed (see [Group rows in ranges, copies and exports](#group-rows-in-ranges-copies-and-exports)). |
| `columns` | visible columns | Column ids to write, in this order (`scope: 'view'` and `'page'`). Hidden and unknown ids are ignored with a warning; of more than 2,000 ids the first 2,000 are read, with a warning. |
| `headers` | `true` | Write the header row. |
| `values` | `'raw'` (PDF: `'formatted'`) | `'raw'`: values (typed cells in XLSX). `'formatted'`: the text the grid shows. |
| `notes` | `false` | Write the [cell notes](#cell-notes). XLSX: every note is a comment on its cell, with the note's author (at most 100,000; a note's time is not written, a comment has none). CSV and PDF: one added last column, headed "Notes", with one line per note of the row's written cells, `Column: text`, with the author in brackets when the note has one. In CSV that cell goes through the formula guard and the quoting like every text cell. Only the notes of cells that are written are written: not those of hidden columns or of rows that are filtered out. |
| `downloadFileName` | – | Also save the file through the browser under this name. Unsafe characters are removed and the extension is added if missing. |
| `signal` | – | An `AbortSignal`; aborting rejects the promise with an `AbortError` right away, also while a part of the file is being compressed, and nothing is saved or reported after that. Anything else than an `AbortSignal` (`undefined` and `null` aside) is refused with a warning, and the export then runs without a way to stop it. |

**The file is the browser's to keep.** The `Blob` an export resolves to holds its bytes in the browser, outside the page's memory, and the browser gives them back some time after the page has let go of the `Blob` (when its garbage collector next runs), not at once. Do not keep results you no longer need: a list of the files of earlier exports keeps every one of them. A browser that keeps such files in memory (a private window does) has room for about 2 GB of them. When there is no room for a file, the promise rejects with an `Error` (not an `AbortError`), `ae-grid-export` is not fired and nothing is saved; an export from the grid's menu announces that it failed.

CSV (`exportCsv`), following RFC 4180: records end with CRLF, a field is quoted when it contains the delimiter, a double quote or a line break (or starts or ends with a space), quotes are doubled, the encoding is UTF-8.

| Option | Default | Meaning |
| --- | --- | --- |
| `delimiter` | `','` | `','`, `';'` or `'\t'` |
| `bom` | `false` | Start with a UTF-8 byte order mark. Excel needs it to read non-ASCII text from a CSV file. |
| `guardFormulas` | `true` | Prefix text cells (and headers) with `'` when they start with a tab or a carriage return, or when their first character after everything a spreadsheet may drop or trim (white space of any kind, control and format characters such as U+001F, zero-width characters, the byte order mark; decided by Unicode properties, not by a list) is `=`, `+`, `-` or `@`, or a compatibility form of one of them such as the full-width `＝`, following the OWASP guidance on CSV injection; a spreadsheet trims a cell before it decides whether it is a formula. Cells that hold a number, date or boolean are never prefixed, so `-5` stays a number; a boolean written with the labels of `format.trueText` / `falseText` is text and is prefixed. |

XLSX (`exportXlsx`) is written by the grid itself, with no dependency: a ZIP container with one worksheet, inline strings, and styles.

| Option | Default | Meaning |
| --- | --- | --- |
| `sheetName` | `'Sheet1'` | Characters a sheet name cannot contain are removed; at most 31 are used. |
| `compress` | `true` | Deflate the worksheet with the browser's `CompressionStream`. Without it (or with `false`) the file is stored uncompressed and is several times larger. |
| `spans` | `true` | Write [spanning cells](#cell-spanning) as merged cells (`<mergeCells>`), at most 100,000; the rest stay unmerged, with one console warning. Every cell keeps its own value. |

- With `values: 'raw'`, number columns become numeric cells, date columns date cells (serial numbers with a `yyyy-mm-dd` or `yyyy-mm-dd hh:mm:ss` format), boolean columns boolean cells, everything else text. Currency, percent and fixed-fraction number formats become the matching number format of the cell. A value that does not fit its column's type is written as text.
- Dates are written as their UTC wall-clock time; a sheet has no time zones.
- Text is stored as inline strings, which a spreadsheet never evaluates, so XLSX needs no formula guard. Line breaks are kept as they are: LF as LF, and a carriage return (alone or in CR LF) as the `_x000D_` escape that spreadsheet programs read back as the character (a literal CR would be turned into LF by any XML reader); text that already looks like such an escape (`_x0041_`) is escaped so that it stays text. **What a sheet cannot store**: NUL and the other control characters below U+0020 except tab, LF and CR are removed, a lone surrogate becomes U+FFFD, and text is cut at 32,767 characters, the limit of a cell.
- **One cell type per number column.** A number cell is a double, so a whole number beyond 2^53 (a `BigInt`, or a digit string of 16 or more digits) is written as text to keep every digit. When any value a number column writes is such a number, the whole column is written as text (the digits of every value, small ones too), so an id column never mixes number cells and text cells. The export decides this from the rows it is about to write (in slices, before the first row; columns stored in typed arrays of numbers are not read), so a filtered view of small ids stays numeric. Stray non-numeric text in a number column is written as text without changing the column. `NaN` and infinities are left empty.
- **Outline levels.** With `groupRows: true` the rows carry outline levels (row grouping in the sheet): a group row has the depth of its group (0 for the outermost), the data rows under it one more, and with tree data each row has its tree depth. Group rows stand above their rows (`summaryBelow="0"`), so the sheet's outline buttons collapse the same rows the grid's group rows do. A sheet has at most 7 outline levels; deeper rows are written at level 7.
- The header row is bold and frozen; column widths follow the grid.
- **Limits**: a worksheet holds 1,048,576 rows including the header, so at most 1,048,575 data rows are written. Either format stops at 50,000,000 cells. When rows are left out, `truncated` is `true` in `ae-grid-export`, and it is announced and logged with `console.warn` (nobody chose these two limits, so the console is always told).

#### What the console is told about an export

An export never loses something silently: what a file does not hold is in `ae-grid-export` (`truncated`, `replacedCharacters`, `unshapedCharacters`) and is announced. The console has a narrower job, with one rule for all formats: **it is told about input the grid changed or refused, and about a loss that comes from a default the call did not choose. It is not told what the call itself asked for.**

| What happened | Console |
| --- | --- |
| An option was ignored, cut or moved into its range | One warning that names the option and the value used. |
| A PDF stopped at its page limit, and the call gave no `maxPages` (or one that was not a number) | `export to PDF stopped after 89000 rows: the file holds 2000 pages unless maxPages says otherwise` |
| A PDF stopped at the `maxPages` of the call, the default `2000` included | Nothing. Passing `maxPages` is how code says that it knows the limit and reads `truncated`. |
| A file stopped at 50,000,000 cells, or a worksheet at its last row | One warning: nobody can set these limits. |
| Characters were written as `?` in the standard fonts (no `font`, or one that was refused) | One warning that says a `font` is the remedy. There is no option that accepts the standard fonts, so a page that shows `replacedCharacters` itself still gets this line. |
| Characters were written as `?`, or without shaping, in a `font` of the call | Nothing. |
| An export from the grid's menu stopped at its 2,000 pages | Nothing: the menu names the limit in its call, and its notice tells the person at the grid. |

A warning is logged once for each distinct text while the page lives, so an export that is repeated does not repeat it.

### PDF

`exportPdf()` writes a PDF the grid builds itself, with no dependency: real text that can be searched, selected and read aloud, not a picture of the grid. It takes the common options above (with `values: 'formatted'` as the default: a PDF is for reading, so numbers and dates are written as the grid shows them) and these:

| Option | Default | Meaning |
| --- | --- | --- |
| `pageSize` | `'a4'` | `'a3'`, `'a4'`, `'a5'`, `'letter'`, `'legal'`, `'tabloid'`, or `{ width, height }` in points (1/72 inch; each side between 144 and 14,400). |
| `orientation` | `'portrait'` | `'landscape'` turns a named paper size. |
| `margin` | `36` | Space around the table in points, from 0 to a quarter of the shorter side. |
| `fontSize` | `9` | Between 4 and 24. |
| `title` | – | A heading on the first page and the document's title (at most 200 characters; a longer one is cut there, with a warning). |
| `pageNumbers` | `true` | "Page 1 of 9" under every page (the `pdfPage` message). |
| `repeatHeaders` | `true` | The header row (and the column group rows with `groupHeaders`) at the top of every page. |
| `fit` | `'width'` | How the columns meet the page. `'width'`: a table wider than the page is made smaller, text included, down to half its size; if it is still too wide, the columns that do not fit continue on the following pages. `'split'`: the table keeps its size and the columns that do not fit continue on the following pages (rows first: all pages of the first rows, then the next rows). Column widths are those of the grid, 1 CSS pixel = 0.75 points. |
| `maxPages` | `2000` | Pages the file holds at most, a whole number from 1 to 50,000. Rows that would need more pages are left out and the export says so (`truncated`, an announcement; the console only when the call gave no `maxPages`). `ae-grid-export-start` tells beforehand how many pages the rows take. |
| `wrap` | `false` | Break long text into lines. Without it text is cut with an ellipsis and line breaks are spaces. |
| `maxLines` | `4` | With `wrap`: lines per cell, a whole number from 1 to 20; the last one is cut with an ellipsis. |
| `direction` | `'auto'` | `'rtl'`: the first column stands on the right and `start` is the right side. `'auto'`: the direction of the grid. |
| `groupPageBreaks` | `false` | With `groupRows`: every outermost group starts a new page. |
| `spans` | `true` | Draw [spanning cells](#cell-spanning) as one box. |
| `compress` | `true` | Deflate the pages with the browser's `CompressionStream`. |
| `font` | – | The bytes of a TrueType font the page has loaded (`ArrayBuffer` or `Uint8Array`, at most 32 MiB): the text is written in it and the glyphs in use are embedded. See [A font of your own](#a-font-of-your-own). Code of the page only. |
| `boldFont` | `font`, drawn thicker | With `font`: the font of headers, group rows and the title. |
| `tagged` | `true` up to 200,000 cells | Write the structure of the file. See [Tagged PDF](#tagged-pdf). |

- **Numbers outside their range** (`maxPages`, `maxLines`, `fontSize`, `margin`, the sides of a custom `pageSize`) are never taken silently, and never refuse the export. A number below or above the range becomes the nearer end of it, `Infinity` included (`maxPages: 0` is 1, `maxPages: 1e9` is 50,000); a fraction where a count is wanted becomes the whole number below it (`maxPages: 2.7` is 2); anything that is not a number (text such as `"3"`, `null`, `NaN`) gives the default. Each case logs one `console.warn` that names the option, the value given and the value used, such as `exportPdf options.maxPages must be between 1 and 50000, got 0; using 1`. The value used is also what the export reports: `pageCount` and `truncated` in `ae-grid-export`.
- **Pages.** Rows are never cut: a row that does not fit starts the next page. Group rows and the total row (`groupRows: true`) are bold on a grey band, with the rows of a group indented under it; the aggregates stand in their columns. With `scope: 'range'` every range is a table of its own, starting on a new page.
- **Text is text.** Cell text is written as it is; markup in the data is shown as characters, and nothing in a cell can become part of the file's structure. A formula guard is not needed: a PDF evaluates nothing.
- **Which characters.** Without `font` the file uses the two fonts every PDF reader has, Helvetica and Helvetica-Bold, and no font is embedded. They hold the characters of **Windows-1252**: ASCII, the Latin-1 letters (`é ü ñ ø ß å ç …`), and `€ ‚ ƒ „ … † ‡ ˆ ‰ Š ‹ Œ Ž ‘ ’ “ ” • – — ˜ ™ š › œ ž Ÿ`. That covers English and the Western European languages. What number and date formats emit is mapped: every Unicode space (no-break, narrow no-break, thin, figure space, …) is written as a space, the minus sign U+2212 and the hyphens U+2010 to U+2012 as `-`, the fraction slash as `/`; a letter followed by a combining accent becomes the one character when there is one. Characters that are not shown anyway are left out (direction marks, zero-width characters, the soft hyphen, control characters). **Every other character is written as `?`**: Greek, Cyrillic, Central European letters such as `ł` or `ő`, Arabic, Hebrew, Chinese, Japanese, Korean, Indic scripts, symbols such as `✓` and emoji. This is never silent: `ae-grid-export` reports the count as `replacedCharacters`, the grid announces it ("Exported to PDF; 12 characters are not in its fonts and were written as ?") and, because nothing in the call chose these fonts, logs one console warning that says a `font` is the remedy. For such data give the export [a font of your own](#a-font-of-your-own), or use XLSX or CSV, which are Unicode.
- **Right to left** mirrors the table (column order and alignment). The text of Arabic and Hebrew cells needs a font: see below for what the export does with it.
- **Limits**: 2,000 pages, or `maxPages` up to 50,000, and 50,000,000 cells (see [how large a file gets](#export)); text of a cell is read up to 4,000 characters. When rows are left out, `truncated` is `true`, as for the other formats, and the export is announced as "Exported the first … rows to PDF; the rest did not fit". The file has no bookmarks or links.
- Like the other exports it runs in slices with `ae-grid-export-progress` (`operation: 'pdf'`) and stops on `signal`; a page is finished and compressed before the next one is started, so memory holds the compressed file, not its text. As a measure: with `maxPages: 50000`, 1,000,000 rows of 7 columns became 21,740 A4 pages (39 MB) in 11 to 16 seconds on a busy four-core machine, with the page drawing frames throughout; the default 2,000 pages of the same table (about 89,000 rows) take one to two seconds.

#### A font of your own

The package ships no font and the export makes no request. For text beyond Windows-1252 the page hands over a font it has loaded itself:

```js
const font = await (await fetch('/fonts/NotoSans-Regular.ttf')).arrayBuffer();
const bold = await (await fetch('/fonts/NotoSans-Bold.ttf')).arrayBuffer(); // optional
const pdf = await grid.exportPdf({ font, boldFont: bold, title: 'Заказы' });
```

- **What it takes**: a TrueType font, that is one with outlines in a `glyf` table (`.ttf`, or the first font of a `.ttc` collection), with a Unicode character map (format 12 or 4), at most 32 MiB. OpenType fonts with CFF outlines (most `.otf` files), WOFF and WOFF2 are refused: give the font file itself.
- **What is written**: the text of the whole file in that font. Only the glyphs in use are embedded (at most 65,535), as a subset that is numbered in the order of first use, without hinting, with a `ToUnicode` map, so the text can be **searched, selected, copied and extracted** in every script the font has. A file of 400 rows in Cyrillic, Greek and Latin grows by 16 KB with DejaVu Sans (a font file of 760 KB), by 19 KB with its bold font as well. Check the font's licence: it has to allow embedding.
- **Bold** (headers, group rows, the total row, the title) is `boldFont` when given; otherwise the same font filled and stroked a little thicker.
- **A character the font lacks** is written as `?`, counted in `replacedCharacters` and announced as above. The console is not told: the font is the one the call gave. The mapped spaces, dashes and the fraction slash fall back as above only when the font does not have the character itself.
- **Scripts that come out right**: those written left to right with one glyph per character: Latin with all its extensions, Cyrillic, Greek, Armenian, Georgian, Chinese, Japanese and Korean (each character as its one glyph), symbols, and emoji a font has as plain outlines. A letter with a combining accent, kana with a separate sound mark and a Hangul syllable written in its parts are drawn as the one character Unicode has for them; a combining mark that has no such character is drawn where the font's glyph puts it and is counted with the scripts below.
- **Scripts that do not**: the export has **no shaping engine and no bidirectional algorithm**. Kerning, ligatures and mark positioning from the font's layout tables are not applied anywhere. For Arabic, Hebrew, Syriac, Thaana, N'Ko, the Indic scripts, Thai, Lao, Tibetan, Myanmar, Khmer and Mongolian that matters: every character is written as its own glyph. Arabic letters stand unjoined in their isolated forms, Indic vowel signs and conjuncts are not formed or moved, Thai marks are not stacked. A run of right-to-left letters (with the spaces, digits and ASCII punctuation inside it) is turned round as a whole, numbers in it keep their order and brackets their sides, so a cell that is all Hebrew reads right; a line that mixes directions keeps its parts in the order they are stored, which is not always the order a reader expects. In every case the characters themselves are in the file and can be searched; text extracted from a right-to-left run comes out in the order it is drawn, which some readers turn back and some do not. This is **counted, never silent**: `ae-grid-export` reports `unshapedCharacters`, the grid announces "Exported to PDF; 28 characters of scripts that need shaping are not drawn as they are written" (`pdfUnshaped`). The console is not told: only a font the call gave writes such characters at all. For such data XLSX and CSV are the faithful formats.
- **A font is untrusted input.** It is read with every offset checked against the bytes that are there; a font that is not what the export can embed is refused as a whole with one console warning that says why (`exportPdf options.font is not a font the PDF export can embed (its outlines are CFF, not TrueType); it is ignored`) and the file is written in the standard fonts. A damaged table inside an accepted font costs the glyphs it describes (an empty glyph, or `?` when the character map is damaged), never the export. Glyph outlines longer than 256 KB and composite glyphs of more than 64 parts are left empty.
- `font` and `boldFont` are options of the call in the page's own code. They are bytes, not data: no document, view or generated UI can set them.

#### Tagged PDF

A tagged file says what its content is, so that a screen reader announces a table with its headers and tools that extract text get rows and cells instead of lines:

- a `Document` with the title as `H1` and one `Table` per table (per range with `scope: 'range'`);
- `THead` with a `TR` of `TH` cells (`Scope` `Column`; a column group header with its `ColSpan`), then `TBody` with one `TR` per row and one `TD` per cell; a [merged cell](#cell-spanning) is one `TD` with `RowSpan` or `ColSpan` in the first of its rows;
- the text of every cell as marked content of its element, in reading order (`/Tabs /S` on every page);
- **artifacts** for what is not content: the header rows repeated on later pages, the text of a merged cell repeated at the top of a page, page numbers, fills and rules;
- the language (`/Lang`): the grid's `locale`, else the `lang` of the grid or of the page around it, else the browser's language;
- the title in the document information, with the request to show it in the window title: the `title` option, else the grid's `aria-label` (which is not drawn on the page).

The language and the title are written into untagged files as well. The file has no alternative descriptions (there are no pictures in it) and is not checked against PDF/UA.

The structure is one object per cell, kept in compressed object streams with a cross-reference stream (PDF 1.5; an untagged file stays PDF 1.4 with a plain cross-reference table). It has a cost, measured with 7 columns on a busy four-core machine:

| Rows | Untagged | Tagged |
| --- | --- | --- |
| 5,000 (35,000 cells, 109 pages) | 200 KB, 0.07 to 0.13 s | 871 KB, 0.17 to 0.27 s |
| 100,000 (700,000 cells, 2,174 pages) | 4.0 MB, 1.1 to 1.5 s | 17.7 MB, 3.1 to 4.5 s |

About 19 bytes per cell; the page kept drawing frames in every case (no gap above 34 ms, no task of 50 ms). With an embedded font the same files are 50 KB to 1 MB larger and take up to a second longer at 100,000 rows. So `tagged` follows the size of the export:

| `tagged` | Export of at most 200,000 cells | Up to 1,000,000 cells | More |
| --- | --- | --- | --- |
| not set | tagged | untagged | untagged |
| `true` | tagged | tagged | untagged, with one console warning |
| `false` | untagged | untagged | untagged |

Cells are rows times columns of what is written. `ae-grid-export` says which it was in `detail.tagged`.

### Group rows in ranges, copies and exports

With [grouping](#grouping-and-aggregation), a cell range is still a rectangle of displayed rows and columns:

- Group rows and the total row inside the rectangle count as rows of it (also in `cellCount`), and the rectangle is drawn across them. They have no cells of their own, so they are never marked `aria-selected`, take no pasted values, and are not cleared by Delete.
- Expanding, collapsing or changing `group` moves other rows under a range, the same way sorting does; the range keeps its positions, is cut when the view gets shorter and is dropped when it starts beyond the last row (`ae-grid-range-change` with `source: 'api'`).
- **Copy and export write data rows only by default**, the same in every format. With `groupRows: true` (an option of `copy()`, `clipboardOptions`, `exportCsv()`, `exportXlsx()` and `exportPdf()`), group rows and the total row are written as rows too: the first written column that has no `aggregate` holds the group's key as displayed and its row count (`Oslo (12)`; `Total (300)` for the total row), every column with an `aggregate` holds its aggregate, and the other cells are empty. With `values: 'raw'` aggregates are written as values (numeric cells in XLSX); with `'formatted'` as the grid shows them.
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
- backreferences (`\1`, `\k<name>`), lookbehinds, and a lookahead anywhere but at the start of the pattern;
- a pattern with so many optional and repeated parts that they combine in more than about a million ways (four open-ended repetitions such as `\w+`, or more than twenty optional parts).

A pattern these rules refuse gets a closer look before it is ignored. That second analysis reads which characters each part takes: where the next character decides whether a repetition goes on or a group starts another pass, the matcher has nothing to try twice. So `[a-z0-9]+(-[a-z0-9]+)*`, `\d{1,3}(\.\d{1,3}){3}`, `[a-z]+(\.[a-z]+)*@[a-z]+(\.[a-z]+)+` and a password rule with lookaheads at the start, `(?=.*\d)(?=.*[A-Z]).{8,}`, are kept, while `(a+)+`, `(a|ab)*` and `(\w+\s?)*` are not: there one character can belong to two passes.

The screen is still conservative and refuses some harmless patterns. Everyday ones pass: `[A-Z]{2}-\d{4}`, `\S+@\S+\.\S+`, `\d{5}(-\d{4})?`, `\p{Lu}\p{Ll}+`, named groups, and a repeated group whose content has one fixed length, such as the thousands groups in `\d{1,3}(,\d{3})*`. As a backstop that does not depend on the screen, text checked against a pattern is limited to 256 characters (`maxLength` is cut to that while a pattern is set), and longer text is refused with `Must be at most 256 characters` before the pattern is tried, in the editor and for pasted cells alike.

Bad editor JSON never fails: unknown kinds and keys of the wrong type are ignored or clamped with one console warning each.

### Richer editors

More kinds and keys of `column.editor`, all plain data:

```js
grid.columns = [
  { id: 'country', editable: true, editor: { kind: 'richSelect', options: [
      { value: 'NO', label: 'Norway', description: 'Kingdom', group: 'Nordic', tone: 'positive' },
      { value: 'SE', label: 'Sweden', group: 'Nordic' },
  ] } },
  { id: 'city', editable: true, editor: { kind: 'richSelect',
      optionsFrom: { field: 'country', map: { NO: ['Oslo', 'Bergen'], SE: ['Stockholm'] } } } },
  { id: 'tags', editable: true, editor: { kind: 'richSelect', multiple: true, allowCustom: true, options: ['red', 'blue'] } },
  { id: 'due', type: 'date', editable: true, editor: { min: '2024-01-01' } }, // calendar included
  { id: 'at', type: 'date', editable: true, editor: { kind: 'datetime' } },
  { id: 'start', editable: true, editor: { kind: 'time', min: '08:00', max: '18:00' } },
  { id: 'share', type: 'number', editable: true, format: { kind: 'percent' }, editor: { spinner: true, precision: 3 } },
  { id: 'done', type: 'boolean', editable: true, editor: { kind: 'checkbox' } },
];
```

| `kind` | Control | Value produced |
| --- | --- | --- |
| `richSelect` | A combobox: a text field with a list of choices that is filtered as you type (the ARIA combobox pattern with a listbox popup). The list is virtualized: up to 100,000 choices. | The chosen option's `value` in its own type; `null` when emptied. With `multiple`, an array of values (an empty array when the cell held an array and all are removed). |
| `datetime` | `<input type="datetime-local">` plus the calendar. Date and time are UTC, like the grid's date formats. | The instant in the form the cell had: epoch milliseconds if the old value was a number (or the data is a typed array), a `Date` if it was a `Date`, otherwise an ISO 8601 string (`2024-06-01T08:15:00.000Z`); `null` when emptied. `min` and `max` are instants. |
| `time` | `<input type="time">` | The text `HH:mm` (or `HH:mm:ss`), `''` when emptied. `min` and `max` are such texts. |
| `checkbox` | The `boolean` editor, and **Space on the cell toggles the value in place** without opening an editor. | As `boolean`. |

| `editor` key | Type | Used by | Meaning |
| --- | --- | --- | --- |
| `options` | `{ value, label?, description?, group?, tone? }[]` | `richSelect` | At most 100,000. `description` is a second text beside the label, `group` a heading the choice is listed under (give the choices of a group one after the other), `tone` one of the [conditional formatting](#conditional-formatting) tones, shown as a dot. Labels are filtered by "contains", case-insensitively, and by the whole label: the list shows the first 200 characters of a label (a `description` of 300), and typing also finds what stands after them, up to 10,000 characters. |
| `allowCustom` | `boolean` | `richSelect` | Text that is not a choice is stored as typed (trimmed, at most 1,000 characters). |
| `multiple` | `boolean` | `richSelect` | Several choices. The cell holds an array (at most 200 values) and shows it comma-separated; the editor shows the chosen ones as chips. Needs array or object rows: a typed-array column cannot hold a list. |
| `asyncOptions` | `boolean` | `richSelect` | The page supplies the choices; see below. |
| `optionsFrom` | `{ field, map }` | `select`, `richSelect` | Dependent choices: `map[row[field]]` is the list for a row (at most 1,000 keys and 100,000 choices in all; 1,000 per list for `select`). A row whose value has no list uses `options`. |
| `spinner` | `boolean` | `number` | The field is a spin button: ArrowUp/ArrowDown step by `step` (default 1; 0.01 in a percent column), PageUp/PageDown by ten steps, inside `min` and `max`; two small buttons do the same for the pointer. |
| `precision` | `number` 0–15 | `number` | The stored number is rounded to that many fraction digits (typed, pasted and filled values alike). |

**Combobox keys.** ArrowDown, ArrowUp or typing opens the list. An arrow key opens it on a choice: the one the cell holds, else the first (ArrowDown) or the last (ArrowUp); Alt+ArrowDown only opens it. ArrowDown/ArrowUp and PageDown/PageUp move the active choice (focus stays in the field, the active choice is `aria-activedescendant`); Enter takes the active choice and commits; Escape closes the list, a second Escape discards the edit; Alt+ArrowUp closes the list. Typing filters, the first match becomes active, an exact label wins. With `multiple`, Enter toggles the active choice and keeps the list open, Backspace in the empty field removes the last chosen value, typed text that matches a choice (or any text with `allowCustom`) is added with Enter; Escape closes the list and Enter then commits, as Tab or a press elsewhere does.

**What the list tells assistive technology.** An option is named by what its row shows, in that order (the label, then the `description`), and described by its `group` (`aria-description`; the heading itself is not an option and is not counted in `aria-setsize`). With one choice the selected option (`aria-selected="true"`) is the active one, so each choice is announced as the arrow keys reach it, and there is never more than one; the check mark in front of the choice the cell holds is drawn only (`data-chosen` on the option). With `multiple` the list is `aria-multiselectable` and the selected options are the chosen ones, as many as there are; the active one is what `aria-activedescendant` names.

**Large lists.** Filtering reads the labels in stretches of 24 ms. A list is normally filtered within the first one, before the key press returns. When a pass takes longer, the rest runs in later tasks: the list keeps the choices it showed, marked `aria-busy="true"` and without an active choice (the arrow keys wait), until the new ones are all there, so neither a count nor a first match is ever one of half the choices; after 150 ms it says "Loading…", and "No matches" is said only of a pass that is over. Text typed meanwhile starts over, and `whenIdle()` resolves when the choices are there. Measured by hand with 100,000 choices in Chromium on a shared 4-core development machine under load (direct timing, the gaps between frames and a long-task observer over 63 key presses; not a benchmark): with a tenth of the labels 300 to 600 characters long the list was there when the key press returned in 17 of 21 presses (6 to 29 ms) and 37 to 49 ms after the key otherwise; with every label 600 characters long after 41 to 169 ms; with every label 2,000 characters long (200 MB of labels) after 99 to 365 ms. The task of a key press took 24 to 33 ms and the longest gap between two frames was 46 ms, except for one first key press over the 2,000-character labels, which took 54 ms.

**Options from the page.** With `asyncOptions: true` the editor asks instead of filtering: 150 ms after the list opens or the text changes it fires `ae-grid-editor-options-request` with `{ requestId, columnId, rowId, query }` and shows "Loading…". Answer with the choices for that query:

```js
grid.addEventListener('ae-grid-editor-options-request', async (event) => {
  const { requestId, query } = event.detail;
  const found = await searchCustomers(query); // [{ value, label }, …]
  grid.provideEditorOptions(requestId, found); // false when the editor has moved on
});
```

At most 10,000 choices of an answer are used; only the answer to the latest request is taken. Until a first answer arrives the editor cannot tell which values are choices, so it accepts the text as typed; after that, text must match a provided choice unless `allowCustom` is set. The cell shows the stored value: store what you want shown, or give the column a formatter of your own in the data.

**Calendar.** Every `date` and `datetime` editor has a button after the field (and Alt+ArrowDown or F4 in the field) that opens a calendar: a modal dialog with one month as a grid (the ARIA date picker dialog pattern). Arrow keys move by day and week, Home/End to the start and end of the week, PageUp/PageDown by month, Shift+PageUp/PageDown by year, Enter or Space chooses the day and returns to the field, Escape closes the calendar only, Tab cycles through previous month, next month and the day grid. Days outside `min`/`max` are `aria-disabled` and cannot be reached with the keyboard. The week starts on the first day of `grid.locale` (`Intl.Locale` week information where the browser has it; otherwise Monday, or Sunday for a short list of regions). Days are UTC calendar days.

**Percent and currency.** In a `number` column a percent sign, as the locale writes it and wherever it stands, divides by 100: with `locale="de-DE"`, `12,5 %` stores 0.125. In a column whose `format` is `{ kind: 'currency', currency }`, that currency's symbol, code or name may stand before or after the number (`1.234,50 €`, `EUR 8,5`); another currency's sign is not a number. In the editor of a column whose `format` is `{ kind: 'percent' }` a bare number is a number of percent: typing `12` stores 0.12, exactly as `12 %` does, and the editor shows the stored 0.12 as `12` (the spinner steps by one point). A value that arrives without the editor (a paste, a fill, `applyEdits()`) is the number itself unless it carries a percent sign, so a copied `0.12` is pasted as 0.12 and `12 %` as 0.12. In a number column with another format a bare number is stored as typed.

Pastes, fills, Delete and batch commits hold values to the same rules: a pasted label or value must be one of the row's choices (comma-separated for `multiple`), a pasted instant or time must be inside `min`/`max`, numbers are rounded to `precision`.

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

## Cell context menu

A right click on a body cell, Shift+F10 or the ContextMenu key on the active cell, and a long press with a finger (about half a second, opening when the finger lifts) open a menu at that cell. The cell becomes the active cell; a right click inside a selected range keeps the range, one outside it clears it. The menu follows the ARIA menu pattern: ArrowUp/ArrowDown, Home and End move, typing letters goes to the next item that starts with them, Enter or Space activates, ArrowRight (ArrowLeft right to left) opens a submenu and the opposite arrow or Escape closes it, and Escape or Tab closes the menu and returns focus to the cell. It is placed inside the grid's shadow root at the pointer (at the cell for the keyboard) and flips to stay inside the window; it closes when the grid scrolls or the view changes.

A header cell opens the [column menu](#column-menu) instead, as before. **Shift+right click and Ctrl+right click always show the browser's own menu**, so it is never out of reach; so do `contextMenu = false` and a right click in the text field of an open cell editor. An open cell editor is committed before the menu opens; when its value is invalid, the editor stays and no menu opens.

The default menu has these items. An item that can never apply to the cell is left out (cell items on a group row, group items in an ungrouped grid); one that does not apply right now is shown disabled (`aria-disabled="true"`).

| Id | Item | Applies |
| --- | --- | --- |
| `copy`, `copyWithHeaders` | Copy / Copy with headers | Always: the selected ranges, or the cell. Same as [`copy()`](#copy), with `guardFormulas` as that method has it (header texts included). A [renderer](#cell-renderers) cell copies its value, never the widget's own label (a button's `label`), and a cell with a pending edit its pending value. |
| `cut` | Cut | Data cells; disabled where nothing can be emptied (no editable cell in the range; a single calculated or read-only cell). The same as [`cut()`](#cut). |
| `paste` | Paste | Data cells, when the browser has `navigator.clipboard.readText`. Reads the clipboard and goes through [`paste()`](#paste); a refusal by the browser is announced. |
| `editCell` | Edit cell | An editable data cell. |
| `clearCells` | Clear cell / Clear cells | Editable cells in the range or the cell; the same as [Delete](#delete). |
| `fillDown`, `fillRight` | Fill down / Fill right | Only while [`fillHandle`](#fill-handle) is on (otherwise left out): the same as Ctrl/⌘+D and Ctrl/⌘+R on the range or the cell. Read-only cells, calculated columns among them, are skipped and reported. |
| `commitEdits`, `discardEdits` | Commit pending changes / Discard pending changes | Only while [`editBatch`](#batch-editing) is on (otherwise left out); disabled while nothing is pending. The same as `commitEdits()` and `discardEdits()`. |
| `selectAll` | Select all | `cellSelection="range"` or `selectionMode="multiple"`; the same as Ctrl/⌘+A. |
| `showNote`, `editNote`, `deleteNote` | Show note / Add note… or Edit note… / Delete note | Data cells; see [Cell notes](#cell-notes). Leave them out of `contextMenu.items` in a grid that has no use for notes. |
| `expand`, `collapse` | Expand / Collapse | A group row, or a tree row with children. |
| `expandAll`, `collapseAll` | Expand all / Collapse all | A grouped grid or tree data. |
| `sort` | Sort ▸ `sortAscending`, `sortDescending`, `clearSort` | Sortable columns. |
| `filterByValue` | Filter by this value | Data cells of filterable columns: sets the column's filter to the cell's value (text equals with case, number or date equals, a set for booleans, `blank` for an empty cell). A boolean column is read as its filters read it: `true`, `1` and `'true'` filter for `true`; `false`, `0` and `'false'` for `false`; anything else is an empty cell (`null`). The value is the stored one: in a [renderer](#cell-renderers) column the value behind the widget, in a [calculated column](#calculated-columns) the result, and for a cell with a [pending](#batch-editing) edit the committed value, since filters run on committed values. |
| `clearColumnFilter` | Clear this column's filter | The column has a filter. |
| `groupByColumn` | Group by this column / Ungroup | Groupable columns. |
| `pin` | Pin column ▸ `pinLeft`, `pinRight`, `unpin` | |
| `hideColumn`, `autoSizeColumn` | Hide column / Auto-size this column | Hiding needs another visible column. |
| `chart` | Chart ▸ `chartColumn`, `chartBar`, `chartLine`, `chartArea`, `chartPie`, `chartDonut`, `chartScatter` | Only while [`charting`](#charts) is on (otherwise left out), on a cell that shows a value. Adds a chart of that type from the selected range, or from the pivot on display; the same as `createChart({ type })`, with `source: 'user'` in the event. |
| `export` | Export ▸ `exportCsv`, `exportXlsx`, `exportPdf` | The selected range when there is one of more than one cell, otherwise the current view; the file is downloaded as `export.csv` / `export.xlsx` / `export.pdf` (message `contextExportFileName`). An export that takes longer than a moment shows its progress with a Cancel button; a PDF holds at most 2,000 pages (see [Export](#export)). |

**On other kinds of rows.** The menu only offers what the cell under it can do:

| Where | Menu |
| --- | --- |
| A group row, the total row (`rowKind` `'group'`, `'total'`) | Copy, expand and collapse, select all, the column and export items. No cell items: nothing to cut, paste, edit, fill, note or filter by. |
| A cell of a [pivot](#pivot) (`rowKind: 'pivot'`) | Copy (the aggregate), expand and collapse, sort by the generated column, pin, hide, auto-size and export. Cut, paste, edit, clear, fill, the note items, "Filter by this value", "Clear this column's filter" and "Group by this column" are left out: the cell is an aggregate, and generated columns cannot be filtered or grouped. The commit item of a batch is disabled (see [Batch editing](#batch-editing)). `rowId` is the pivot row's id and `value` the aggregate. |
| A loaded row of [server-side rows](#server-side-rows) | The whole menu, without "Group by this column" (grouping is not applied there). |
| A row that is loading or failed to load | No menu: `openContextMenu()` returns `false`, a right click shows the browser's menu. The row has no id yet that an action could name. |
| A [pinned row](#pinned-rows) | No menu of the grid's (the browser's own shows): pinned rows take no part in ranges, editing or notes. The row pinned by id has the menu in its place among the scrolling rows. |
| Inside a [detail](#masterdetail) | A nested grid has its own menu and its own `contextMenu`; its events stop at the detail. A field list has none. The toggle cell of the row belongs to the outer grid; like the grid's other own columns (row numbers, the checkbox) it has no value, so the cell items are shown disabled. |

**The menu as data.** `contextMenu` takes the items in order: a built-in id as a string, `'separator'`, a custom item, or a submenu of the same.


```js
grid.contextMenu = {
  items: [
    'copy',
    'copyWithHeaders',
    'separator',
    { id: 'open-order', label: 'Open order', icon: 'open' },
    { label: 'More', items: ['export', { id: 'flag', label: 'Flag row', icon: 'flag', disabled: false }] },
  ],
};
grid.addEventListener('ae-grid-context-menu-action', (event) => {
  if (event.detail.id === 'open-order') openOrder(event.detail.rowId);
});
```

A custom item is `{ id, label, icon?, disabled? }`. Labels are text. `icon` is one of the named glyphs `open`, `info`, `star`, `flag`, `link`, `delete` (`part="menu-icon menu-icon-<name>"`; any other well-formed name gets an empty box you can draw through that part). There are no handlers in the description: choosing an item fires `ae-grid-context-menu-action`. Limits: 100 items in all, submenus 3 levels deep, labels of 100 characters, ids of 64; unknown ids, malformed items and anything beyond the limits are ignored with one console warning, and a description that is not understood at all leaves the default menu.

Two events, both cancelable:

- `ae-grid-context-menu` fires before the menu opens with `{ rowIndex, rowId, columnId, value, ranges, rowKind, trigger }` (`rowKind` is `'data'`, `'group'`, `'total'` or `'pivot'`; `trigger` is `'pointer'`, `'keyboard'`, `'touch'` or `'api'`). `preventDefault()` keeps the grid's menu closed; for a right click the browser's own menu then shows, unless the listener also wants it gone and cancels the `contextmenu` event itself.
- `ae-grid-context-menu-action` fires when an item is chosen with `{ id, builtIn, rowIndex, rowId, columnId, value, ranges }`. For a built-in item `preventDefault()` stops the grid from doing it, so a host can replace what `copy` or `export` does. `value` is the cell's raw value when it is a string (cut at 2,000 characters), number or boolean; a big integer is given as a string, a date as an ISO string, anything else as `null`. `ranges` is the list `grid.ranges` holds, so the detail is always small and serialisable.

## Find in grid

Ctrl/⌘+F while focus is in the grid opens a find bar over the top inline-end corner of the body (`role="search"`). Focus elsewhere on the page leaves Ctrl/⌘+F to the browser, and so does a cell editor that has focus. The bar has a text field, the count, **Match case**, **Whole cell**, previous / next buttons and a close button.

| Key | Action |
| --- | --- |
| Ctrl/⌘+F in the grid | Open the bar, or select the text of an open one |
| Enter / Shift+Enter in the bar | Next / previous match |
| F3 / Shift+F3 in the bar or on a cell | Next / previous match (on a cell only while something is being found) |
| Escape in the bar, or on a cell once no range is selected | Close the bar, end the find and return focus to the active cell |

The same as data and methods:

```js
grid.find = { query: 'berlin', matchCase: false, wholeCell: false, columns: ['city', 'name'] };
grid.findNext();
grid.addEventListener('ae-grid-find', (event) => {
  const { query, matchCount, capped, searching, current } = event.detail; // current: { rowIndex, columnId } | null; partial: true with server-side rows
});
grid.find = null;
```

- **What is searched** is the text each cell displays (formatted numbers and dates, the texts of booleans), in the visible columns (or the visible ones among `columns`), over the rows on display: after filtering, sorting and grouping. Group rows and the total row are not searched, and neither are rows inside collapsed groups or closed tree rows, unless `expandGroups: true`: then all filtered rows count, and going to a match in a closed group expands all groups first.
- **Matching** is plain text: there are no patterns, and no character of the query is special. Without `matchCase`, case is ignored the way Unicode case-insensitive matching does. `wholeCell` asks for the whole text of the cell. A match is a cell; a cell with the text three times counts once.
- **Going to a match** makes it the active cell and scrolls it into view. Focus follows only when it was on a cell; while the user types in the bar it stays there. The order is the view's: row by row, then by column. Next from the last match wraps to the first. Typing in the bar goes to the first match at or after the active cell; assigning `find` from code only counts and marks.
- **Marks.** In every rendered cell the matching pieces of text are wrapped in `<mark part="find-match">`; in the current match they are `part="find-match find-current"`. They are built from text nodes, never from markup, at most 50 per cell, and do not change the cell's text content.
- **Renderer cells, calculated columns, pending edits.** A cell with a [renderer](#cell-renderers) is matched by what its widget displays: the text of a link, badge or progress cell, a button's `label` (or the cell's text), `3 of 5` for a rating (the stars drawn, not the value they are rounded from), `Yes` / `No` (or the column's `trueText` / `falseText`) for a boolean, the alternative text of an image; a sparkline has no text and is never a match. Such a cell is not re-written with `<mark>`: the cell carries `data-find="match"` or `data-find="current"` and its widget is outlined. [Calculated columns](#calculated-columns) are searched by their displayed result (an error by its marker, `#DIV/0!`), and a cell with a [pending](#batch-editing) edit by its pending value; an edit, a fill, a commit or a discard that changes a match updates the count and the marks.
- **Where the bar sits.** The bar is never wider than the grid. When its usual corner would cover the control that has the focus (the active cell, an open editor, a row of the side bar), it moves to the bottom corner of the body, and back when that is free.
- **Pivot.** While a [pivot](#pivot) is on display the find searches what its cells show: the keys of the row groups and the formatted aggregates, in the generated columns. `columns` then names generated column ids.
- **Server-side rows.** Only the rows that are loaded can be searched, and only they are walked. The count is theirs: the bar and the announcement say "3 of 17, in the loaded rows", and `ae-grid-find` has `partial: true` (the key is left out otherwise). Next and previous go through the loaded matches and skip rows that are not loaded; rows that arrive later are counted when they arrive. To find across the whole result, filter on the server (`quickFilter` is part of every request).
- **Not searched:** [pinned rows](#pinned-rows) (a row pinned by id is found in its place among the scrolling rows) and the content of [details](#masterdetail). A nested detail grid has a find of its own (`getDetailElement(rowId).find = …`, or Ctrl/⌘+F while focus is on one of its cells).
- **The count** is announced politely ("3 of 17", "No matches") and shown in the bar. Counting stops at 10,000 matching cells: the count then reads "10,000+" and `capped` is `true`; next and previous still reach every match.
- **Large data.** Up to 50,000 cells (rows × searched columns) are counted in one go, so the count of a small grid is final at once. Beyond that nothing is searched in one go: the count runs in slices of a few milliseconds on the main thread (the grid has `aria-busy="true"` meanwhile and shows the [busy indicator](#busy-indicator) when it takes longer), next and previous look from where the user is and usually answer before the count is known, and `ae-grid-find` fires with `searching: true` until it is. Typing in the bar waits 150 ms before a search over more than 50,000 cells. What a count costs is formatting: a number or a date is formatted to see whether its text matches, a value that was seen before is not formatted again, and a column is not formatted at all when its texts cannot hold the query, judged by what the format writes (a word that is in no month and no day of the week is in no date; `98765` is in no number written `98,765` and in no date). As a measure, on 1,000,000 rows of 17 columns (two of dates with a time, eleven of numbers, two of them calculated): a word that is nowhere, a word of a text column or an id of five digits is counted in about a second; a query that dates can show (`12:34`, `mar`, `987`) takes 4 to 5 seconds, because every date then has to be formatted, about a microsecond each. The page draws frames throughout, and next and previous do not wait for the count.
- **A count that is still running is never shown as the number of matches.** While it runs, the bar and the announcement say what was found so far as "that many and more", in the forms of a count that was cut off (`findCountCapped`, "1,234+ matches"; `findPositionCapped`, "3 of 1,234+"); the plain number appears when the count is complete. A new query, an empty query, closing the bar (Escape) and new rows end a running count at its next slice; it reports nothing more.
- **What a search costs.** Formatting is most of it, so a plain column of numbers, dates or yes/no is not formatted again for a value the search has seen, and numbers are not formatted at all for a query that no formatted number of the column can match (a name, in a currency column). At 1,000,000 rows and seven columns a search for a name takes about half a second, one for digits up to a second. The cells of [calculated columns](#calculated-columns) that are still being computed are counted when the columns are complete.
- **Changes.** A new view (filter, sort, group, expand), a change of columns, new data and edits start the count again and re-mark the cells; the current match is kept while its cell still matches.
- **Not part of the view.** `grid.view` and `getView()` do not carry the find, and `find` is not restored by assigning a view. The find survives the element being removed from and added to the document; the bar does not.
- `query` is cut at 1,000 characters and `columns` at 1,000 ids; anything that is not such an object is ignored with one console warning.

## Cell notes

`notes` attaches notes (comments) to cells. It is data the page owns, like `data`:

```js
grid.notes = [
  { rowId: 'o-1042', columnId: 'amount', text: 'Checked against the invoice', author: 'Dana', time: '2026-03-04T10:30:00Z' },
];
```

`rowId` is the row's id (the value of the `rowId` field; **without `rowId` it is the row's index in `data`**, so such notes do not survive the data being replaced or rows being moved), `columnId` a column id, `text` the note, `author` and `time` (an ISO 8601 string or epoch milliseconds) optional. Notes follow their row through sorting, filtering, grouping and row moves; a note of a hidden column is kept and shows again with the column. The default is an empty list of the grid's own; anything that is not an array empties it. The first 100,000 entries are used, texts are cut at 2,000 characters and authors at 100; malformed entries are ignored with one console warning. The list is indexed by row id once when it is assigned, so painting never walks it; assign a new array (or the same one again) after changing it yourself.

A cell with a note:

- has a small triangle in its top inline-end corner (`part="note-marker"`, also `data-note` on the cell): a shape, not only a colour, drawn in `CanvasText` in forced-colors mode;
- carries the note as its accessible description (`aria-description="Note: …"`, with author and time when given), so a screen reader reads it after the cell's text;
- shows the note in a popover (`part="note"`) beside the cell after the pointer rests on it or it has had focus for about a third of a second. The pointer can move onto the popover; Escape dismisses it and does nothing else. The popover is the visual form of the description and is hidden from assistive technology, so the note is not read twice. `showNote()` and the context-menu item **Show note** show it at once, until Escape, a press elsewhere, scrolling or `closeNote()`.

**Editing notes.** Shift+F2 on a data cell, the context-menu items **Add note…** / **Edit note…**, and `editNote()` open a small editor at the cell (a dialog with a text area, **Save**, **Cancel** and, for an existing note, **Delete**). Ctrl/⌘+Enter saves, Escape and Cancel discard, and leaving the editor (a press elsewhere, Tab out of it) saves, as a cell editor does. Saving an empty text deletes the note; **Delete note** in the context menu deletes without the editor. An open cell editor is committed first.

Every change fires the cancelable `ae-grid-note-change` with `{ rowId, columnId, rowIndex, text, previous }` (`text` is `null` for a deletion, `previous` is `null` for a new note). Who then changes the list follows [`editMode`](#who-writes-the-data), exactly as for cell values:

- `editMode="request"` (the default): the grid changes nothing. Update your own list and assign it.
- `editMode="apply"`: unless a listener called `preventDefault()`, the grid changes the array (the assigned one, or its own) in place (a new entry is appended as `{ rowId, columnId, text }`; an edited one keeps its other fields) and announces "Note saved" / "Note deleted". A frozen array is left alone and `grid.notes` becomes a changed copy. Note changes are not part of undo and redo.

**Which rows have notes.** A note belongs to a cell of a row of the data. Group rows, the total row and the cells of a [pivot](#pivot) have none: `showNote()` and `editNote()` return `false` there, Shift+F2 does nothing, and notes set for the data stay in `notes` untouched and show again when the pivot ends. With [server-side rows](#server-side-rows) set `rowId`: a note is found by the id of the loaded row, shows when its row is loaded, and a row that is loading or failed has no notes and takes none (its id is not known). [Pinned rows](#pinned-rows) are text: a row pinned by id shows its note marker and popover in its place among the scrolling rows, not in the band.

**Notes in copies and exports.** By default [`copy()`](#copy) and the [exports](#export) carry cell values only. With `notes: true`, `exportXlsx()` writes every note of a written cell as a comment on that cell (author included), and `exportCsv()`, `exportPdf()` and `copy()` add a last column "Notes" with one line per note of the row's cells (`Amount: Checked against the invoice (Dana)`). `grid.clipboardOptions = { notes: true }` makes it the default for Ctrl/⌘+C. Notes are not pasted.

## Batch editing

```js
grid.editBatch = true; // off by default; works with either editMode

saveButton.onclick = () => grid.commitEdits();
cancelButton.onclick = () => grid.discardEdits();
grid.addEventListener('ae-grid-pending-change', (e) => (saveButton.disabled = e.detail.count === 0));
```

`editBatch` is a switch of its own rather than a third `editMode`, because `editMode` keeps its meaning: it still says who writes, now at commit time.

While `editBatch` is on, everything the user changes is **staged** instead of written into `data` or left to the page: a committed editor, a [paste](#paste), a [fill](#fill-handle), [Delete](#delete), and undo and redo of those.

- **What a staged cell looks like.** It shows the pending value, formatted like any value, with a mark: `data-pending` on the cell, `part="cell cell-pending"`, slanted text and a corner triangle (a cue that is not colour alone; `--ae-grid-pending-color`, `--ae-grid-pending-strength`), and `aria-describedby` pointing at the text "Pending change". Conditional tones, tooltips, an editor opened on the cell, a fill from it, [copy and export](#cell-ranges-clipboard-and-export) all use the pending value: they read what the cell shows.
- **What does not change.** `data` is untouched, so **sorting, filtering, the quick filter, grouping and aggregates use the committed values until the commit**: a staged cell keeps its row where it is, and group and total rows show committed sums. The same holds for everything computed from the data: [calculated columns](#calculated-columns) show the result for the committed values until the commit (a pending price does not change a pending-free total beside it), and the [advanced filter](#advanced-filter), `rowFilter` and "Filter by this value" see committed values. What reads the cells as displayed sees the pending values: [find](#find-in-grid), copies and exports.
- **Events while staging.** The cancelable events still fire, so you can veto or adjust: `ae-grid-cell-edit` (with `staged: true` in its detail, so a listener that persists single edits can skip it), `ae-grid-paste`, `ae-grid-fill`. Then `ae-grid-pending-change` fires with `{ count, reason }` (`reason`: `'stage' | 'commit' | 'discard' | 'data'`).
- **Reading the batch.** `grid.pendingCount`, and `grid.pendingEdits`: `[{ rowId, columnId, oldValue, value }]`, where `oldValue` is what `data` holds now. At most 100,000 cells can be staged; further edits are refused and that is announced. Warning the user who leaves the page with pending edits is the page's job: check `pendingCount`.
- **Undo and redo** (Ctrl/⌘+Z, Ctrl/⌘+Y, `undo()`, `redo()`) walk the staged steps, one user action per step. Staging the value `data` already holds removes the cell from the batch.
- **`commitEdits()`** first commits an open editor (an invalid one stops the commit), then fires **one cancelable `ae-grid-edits-commit`** with `{ edits, count }`, `edits` being the whole batch in the shape of `pendingEdits`. If a listener cancels it, the edits stay staged. Otherwise:
  - `editMode="apply"`: the grid writes the batch into `data` through the same path as a paste, as **one undo step**; sort, filter and aggregates follow. A cell that became read-only or invalid since it was staged is not written, stays staged and is listed in `rejected`.
  - `editMode="request"`: the grid writes nothing and lets go of the batch: persist `detail.edits` and update `data` (for example with `applyEdits(detail.edits)`).
  
  It returns `{ committed, rejected, canceled }`. A commit of many thousands of cells is validated and written in one task.
- **`discardEdits()`** drops the batch; cells show `data` again.
- **With a pivot.** Staged edits are edits of rows of the data. Turning [`pivot`](#pivot) on keeps them (`pendingCount` and `pendingEdits` are unchanged; the pivot shows the committed values), nothing can be staged on pivot cells, and **`commitEdits()` is refused while a pivot is on display**: it returns `{ canceled: true }`, warns in the console and announces "Pending changes cannot be committed while a pivot is shown". `discardEdits()` works. Leave the pivot to commit.
- **With server-side rows.** Edits are staged on loaded rows and kept by row id (set `rowId`). When the server view changes (sort, filter, `refreshRows()`) or a block is dropped, the edits of rows that are not loaded stay in the batch — `pendingEdits` lists them with `oldValue: undefined` — and return to their cells when their rows load. `ae-grid-edits-commit` carries **every** edit, loaded or not, so the page can send the whole batch to the server. With `editMode="apply"` the grid writes the rows it has; an edit whose row is not loaded is not written, stays pending and is listed in `rejected` with `reason: 'not-loaded'`. With `editMode="request"` the grid lets go of the whole batch, as always.
- **Pinned rows, the status bar.** A row pinned by id shows its pending values in the band, with the pending mark (`part="pinned-cell cell-pending"`). The [status bar](#status-bar) sums what the selected cells show, pending values included; group rows, the total row and the pinned total show committed aggregates.
- **History.** The undo steps recorded while staging describe staged values, so a commit and a discard clear the history; the commit itself is then the one step. With `editBatch` still on, undoing that step stages the reversal (turn `editBatch` off first to write it).
- **`applyEdits()`** is your code's write and is never staged, also while a batch is open.
- **New `data`.** With `rowId` set, staged cells follow their rows into the new data and those whose rows are gone are dropped (`reason: 'data'`). Without `rowId` a row is its index, so all staged edits are dropped. Moving a row (`rowDrag`) replaces the data in the same way.
- Turning `editBatch` off discards staged edits, with a console warning: call `commitEdits()` first.

## Fill handle

```js
grid.fillHandle = true; // off by default
grid.editMode = 'apply'; // or apply `event.detail.changes` yourself, or stage them with `editBatch`
```

With `fillHandle` on, a small square (`part="fill-handle"`) sits on the end corner of the selected cells: the last cell range, else the active cell. It is shown while the grid has an editable column and no editor is open. Dragging it along the rows or along the columns fills the cells it passes from the selected ones; whichever way the pointer went further (in pixels) decides between rows and columns. While dragging, a dashed outline (`part="fill-preview"`) shows the cells that would be filled, the grid scrolls when the pointer is held at an edge, and Escape cancels. Releasing fills.

What the new cells get, per column of a fill along rows (per row of a fill along columns):

| Selected cells | Filled with | With Ctrl, ⌘ or Alt held at release |
| --- | --- | --- |
| One cell | A copy | Numbers count up by 1, dates by one day; anything else is still copied |
| Two or more numbers in one constant step (`1, 2` or `10, 7.5`) | The series continued (`3, 4, …`), rounded to the decimals of the source so `0.1, 0.2` goes on with `0.3` | The cells repeated as a pattern |
| Two or more dates a constant number of days apart (`type: 'date'` columns) | The series continued by that many days (a week is seven) | The pattern |
| Two or more dates a constant number of months apart on the same day of the month | The series continued by months; the day is kept, or the month's last day when it is shorter (`31 Jan, 29 Feb` → `31 Mar, 30 Apr`) | The pattern |
| Anything else (text, booleans, numbers without a step, equal numbers) | The cells repeated as a pattern (`a, b` → `a, b, a, …`) | The same |

Filling upwards or towards the first column continues a series backwards. A fill across columns reads a row as a series only when all selected columns have the same `type`. Group rows, the total row and rows that are not loaded take no value and no step of the series; with filters on, only the rows in the view are filled. While a [pivot](#pivot) is on display there is no handle and Ctrl/⌘+D and Ctrl/⌘+R do nothing: its cells are aggregates. Rows of a nested [detail](#masterdetail) grid are filled in that grid (set `fillHandle` there with `getDetailElement()`); [pinned rows](#pinned-rows) are never filled.

Keyboard, the spreadsheet convention: **Ctrl/⌘+D** copies the first row of the selected range into the rest of it, **Ctrl/⌘+R** the first column. On a single row (or cell) Ctrl/⌘+D copies the data row above; on a single column Ctrl/⌘+R copies the column before. These two always copy and leave the selection as it is. The handle itself is not in the accessibility tree; the keys are the keyboard path. Both keys are the grid's only while `fillHandle` is on and the active cell is a body cell.

Touch: the handle is a 44 px target below the middle of the selection, clear of the range handles at its corners.

Every filled cell is a user edit, held to the same rules as a paste:

- Cells the user may not edit ([read-only cells](#read-only-cells), columns without `editable`) and values the cell's editor refuses (not one of a `select`'s choices, outside `min`/`max`, off the `step`, text in a number column) are skipped and reported.
- One **cancelable** `ae-grid-fill` event carries the whole fill: `{ source, target, direction, mode, changes, skipped, skippedCount, truncated, trigger, applied? }`. `source` and `target` are ranges (`{ startRow, endRow, startColumn, endColumn }`), `direction` is `'down' | 'up' | 'right' | 'left'` in column order (`right` is towards the last column, also in a right-to-left grid), `mode` is `'copy' | 'series' | 'pattern' | 'mixed'`, `trigger` is `'drag' | 'keyboard' | 'double-click'`. `changes` lists every cell to change as `{ rowId, rowIndex, columnId, value }` with the value validated and in the form it is stored; `skipped` lists the first 1,000 skipped cells as `{ rowId, rowIndex, columnId, reason: 'read-only' | 'invalid' }`, `skippedCount` counts all of them.
- Listeners may edit `detail.changes`. Unless the event is canceled, `editMode="apply"` writes the changes as **one undo step** and sets `detail.applied`; with [batch editing](#batch-editing) they are staged as one step; with `editMode="request"` alone the grid writes nothing and you apply `detail.changes`.
- A fill changes at most 100,000 cells. A larger target is cut to whole rows (or columns), `truncated` is `true`, and that is announced. Up to 5,000 cells are filled before the release (or key) returns; larger fills are computed and written in slices so the page stays responsive, and `detail.applied` is set when the last slice is written. A fill that is under way is abandoned when `data` is replaced.
- After a drag, the selected range is the source and the filled cells together.

The result is announced ("Filled 12 cells", "Filled 10 cells; 2 skipped because they are read-only or the value is not allowed").

On a [merged cell](#cell-spanning) the handle stands at the corner of the whole cell, and the fill starts from all of its rows: dragging or double clicking continues after the last row the cell covers.

**Double click** on the handle fills down to the end of the adjacent data, as in a spreadsheet: the selection is continued downwards for as long as the cell beside it has a value. "Beside" is the column in front of the selection, or the column after it when the selection starts at the first column; with a single data column the run goes to the last row. The run ends at the first row whose neighbouring cell is empty, at a group row, at a row that is not loaded, at the last row, or at the 100,000-cell limit. It is an ordinary fill: series and patterns as above, read-only cells skipped, one cancelable `ae-grid-fill` (with `trigger: 'double-click'` and `direction: 'down'`), one undo step, and the source and the filled cells selected afterwards. When the row under the selection has nothing beside it, nothing is filled and that is announced. A press that does not move is not a drag and fills nothing, so the two clicks of a double click never fill on their own. `grid.fillDoubleClick = false` (or `fill-double-click="false"`) turns the double click off.

Not done: series in text ("Item 1, Item 2"), a custom list series (weekdays), and a `fill()` method.

## Charts

A chart is a few lines of JSON next to the grid's other state. It is drawn as SVG by the grid itself (no chart library), in a panel inside the element, and it follows the rows: filter, sort, edit or replace the data and the chart is computed again.

```js
grid.charts = [
  { type: 'column', category: 'region', series: ['sales', 'cost'], stack: 'stacked' },
  { type: 'line', category: 'month', series: ['sales'], order: 'category', placement: 'side' },
];

const id = grid.createChart({ type: 'pie' }); // from the selected cells, or from the pivot on display
grid.updateChart(id, { type: 'donut', title: 'Share of sales' });
const { categories, series } = await grid.getChartData(id); // the numbers that are drawn
const file = await grid.exportChart(id, { format: 'png', downloadFileName: 'sales' });
grid.removeChart(id);
```

| Key | Values | Default |
| --- | --- | --- |
| `id` | Text of at most 64 characters, unique in the grid. | `chart-1`, `chart-2`, … |
| `type` | `'column'`, `'bar'` (horizontal), `'line'`, `'area'`, `'pie'`, `'donut'`, `'scatter'` | `'column'` |
| `source` | `'range'`: rows of the data. `'pivot'`: the [pivot](#pivot) on display. | `'range'` |
| `rows` | `{ start, end }`: the rows at these positions of the current view (as a [cell range](#cell-ranges) names them), or `null` for every row that passes the filters. | `null` |
| `category` | Id of the column whose values are the categories: text, date, boolean or number. For `scatter`: the number or date column of the x axis. `''`: every row is a point of its own, named by its position. | `''` |
| `series` | Ids of number columns, at most 50; each is one series. (`aggregate: 'count'` takes any column.) For a pivot chart: ids of generated columns, or empty for all of them. | `[]` |
| `aggregate` | How the rows of a category become one value: `'sum'`, `'avg'`, `'min'`, `'max'`, `'count'`; or `'none'` for one point per row. | `'sum'` |
| `stack` | `'none'` (side by side), `'stacked'`, `'percent'` (stacked to 100%). Columns, bars and areas. | `'none'` |
| `order` | `'data'` (as the rows are: the order of each category's first row, so sorting the grid orders the chart), `'category'` (by the category's value), `'value'` (largest first, by the first series), `'valueAsc'`. | `'data'` |
| `maxCategories` | Most categories drawn, 1 to 2,000. | `100` |
| `axis` | `'category'`: the categories stand side by side. `'time'`: the categories of a `date` column stand where their dates are (see [A time axis](#a-time-axis)); for `line`, `area` and `column`. | `'category'` |
| `title` | Text of at most 200 characters. | made from the columns: "Sales by Region" |
| `placement` | `'below'`: under the rows, the status bar and the pager, across the whole width of the grid. `'side'`: beside the rows at the inline end, between the rows and the side bar, down to the status bar; while the grid has less than 512 px beside the side bar such a chart is shown below instead (the setting stays, and the chart returns when there is room). `'dialog'`: detached, over the grid. | `'below'` |
| `legend`, `labels`, `table` | Show the legend (when there is more than one series) / the value next to each mark / the data as a table under the chart. | `true`, `false`, `false` |
| `patterns` | Fill every series with a pattern as well as a colour. | `false` |
| `hiddenSeries` | Ids of series that are switched off (the legend does this). | `[]` |
| `live` | `false` freezes the chart: it keeps its numbers until `live` is `true` again. | `true` |
| `filterByCategory` | `true`: a click on a value, or Enter or Space on the point the keyboard is on, filters the grid to the category of the value (see [Filtering the grid from a chart](#filtering-the-grid-from-a-chart)). A boolean; anything else is ignored with a warning, and so is `true` on a chart that cannot filter (the section lists them). | `false` |

Reading `grid.charts` gives the validated list: every chart with its `id` and the keys that differ from their defaults, and no other key. `type` is no exception: a column chart reads back without it, so `[{ category: 'region', series: ['sales'] }]` reads back as `[{ id: 'chart-1', category: 'region', series: ['sales'] }]`, and a chart whose every key has its default as `{ id }`. The list is part of [`view`](#view-state) (`view.charts`, the same objects, left out while there is no chart), so a saved view restores its charts, and it is the `charts` of `ae-grid-chart-change`. Assigning what was read gives an equal list. A grid keeps at most 8 charts.

Every change of the list fires `ae-grid-chart-change` and `ae-grid-view-change` with `reason: 'charts'`. `ae-grid-chart-render` fires once each time a chart is drawn, whatever made the drawing new: other numbers (the rows, a filter, a sort, an edit), another description of the same numbers (`type`, `stack`, `title`, `labels`, `legend`, `table`, `patterns`, a series switched off), another size of the panel, forced colours switched on or off, other messages or another locale. Its detail describes the drawing that is in the document at that moment. After `updateChart()` and after a change made with the chart's own controls it follows that change's `ae-grid-chart-change`, and `whenIdle()` resolves after it. Changes made to a chart in one turn of the page (two `updateChart()` calls in a row) are one drawing and one event, for the chart as it is after the last of them. Charts that are due at the same moment are drawn one after another, one in a task, so their events come in the order of the list. Moving a chart (`placement`) draws it in its new place and can draw it once more when that place has its size: two drawings, two events. Scrolling the rows draws no chart and fires nothing.

**What is charted.** A `'range'` chart groups rows by the value of `category` and reduces each series column with `aggregate`; empty cells are skipped, a category whose cells are all empty has no mark. The rows are those that pass the column filters, the quick filter, the advanced filter and the row filter; rows inside collapsed groups count. With `rows`, only the data rows at those positions of the view are read (group rows in between are skipped), so the chart shows other rows when the order changes: that is what "the selected range" means in a grid whose rows can be sorted. `createChart()` without `series` reads the selected [cell ranges](#cell-ranges): their rows, the first column that is not a number column as `category`, their number columns as `series` (a range over every row is stored as `rows: null`); without a range it takes every row and the visible columns. It returns the id, or `null` when there is no number column to chart or the grid has 8 charts already.

Sums, averages, minima, maxima and counts are the exact [aggregates](#aggregates) the grid computes for groups; a chart of 1,000,000 rows is aggregated in the Worker (from 50,000 rows) and does not block the page. Categories are cut to `maxCategories` after ordering (so `order: 'value'` with `maxCategories: 10` is a top ten) and series times categories to 5,000 marks; a `scatter` chart of more rows than that shows evenly spaced ones, and charts with `aggregate: 'none'` the first rows. Whatever is cut is said under the chart ("Showing 100 of 100000 categories"), announced, and reported by `getChartData()` (`truncated`, `totalCategories`).

**Pivot.** While a pivot is on display `createChart()` makes a `source: 'pivot'` chart: one category per pivot row that shows no children (the groups while they are collapsed, the leaves when expanded, named `North / Fig`), one series per generated value column (row totals are left out unless `series` names them), the values read from the pivot's cells. It follows the pivot as it changes; when the grid leaves pivot mode the chart says that it has nothing to show. A `'range'` chart keeps charting the rows of the data while a pivot is shown; its `rows` are then ignored, because positions among pivot rows name no rows of the data. Single rows are not on display then, so such a chart needs a `category`, and one with `aggregate: 'none'` or of type `scatter` draws sums per category for that time: a scatter chart one point per x value, at that x. A scatter chart of the pivot itself (`source: 'pivot'`) has no x column and places its points one after another.

**Numbers a chart cannot draw.** `NaN` is an empty cell. Infinite values, values beyond ±1e300 and sums that overflow are left out and counted in a note. A pie or donut draws only values above zero and says how many categories it left out; when nothing is above zero it says so instead of drawing. It folds what is beyond 12 slices into one slice named "Other (n)". Axis ticks are round numbers that cover every drawn value, zero included for bars, columns and areas.

**Numbers as text.** The name of a mark, the tooltip, the value labels and the table show a value as its column shows it: with the column's `format` (a currency, a number of fraction digits, a percentage) in the grid's `locale`. A column without a format shows whole numbers as they are and rounds everything else as the status bar rounds its aggregates, to four fraction digits, or to four significant digits below one: an average of 5/3 reads `1.6667`, a sum of 0.1 and 0.2 reads `0.3`, never `0.30000000000000004`. Counts are whole numbers. The exact number stays available: `data-value` on the mark and on the table cell, and `getChartData()`.

**How much a chart builds.** A chart of up to 250 values draws one element per value (`part="chart-mark"`, an image with a name). Beyond that every series is drawn as one path (`part="chart-series"`) and nothing is built per value: the tooltip, the keyboard path and assistive technology still reach every value, through one element that stands in for the value the pointer or the keyboard is on (it is the `chart-mark` then, with the same name and `data-` attributes), and value labels are left out. The table holds one page of rows: up to 100 at a time, fewer when there are many series (400 cells, but never fewer than 10 rows, so 561 cells at the most, with 50 series), with **Previous rows** / **Next rows** buttons and the range ("Rows 101 to 200 of 2,000", also announced) under it, `aria-rowcount` and `aria-rowindex` telling the size of the whole table; it is built when it is opened and again only when its numbers or its page change, not when the chart is resized or restyled. One chart is drawn per task, whichever grid of the page it belongs to, and it is drawn once: the table, the legend and the notes are laid out first and the plot is drawn for the room they leave.

So the most one task builds is one chart, and the most a chart holds is 250 marks with 250 value labels (or 50 paths), the axes, a legend of 50 entries with its one button and one page of its table: about 1,400 elements at the very most, 500 to 1,000 for charts of many values. Measured on a 4-core machine under load from other work (frame gaps from `requestAnimationFrame`, long tasks from a `PerformanceObserver`; the chart code already loaded), one grid with eight charts and their tables:

| Eight charts of | Before | Now |
| --- | --- | --- |
| 100 categories, 15 series | 26,800 elements, idle after 0.75 to 0.9 s, eight tasks of 66 to 122 ms, frames up to 233 ms apart | 4,700 elements, idle after 0.15 to 0.17 s, no long task, frames at most 33 ms apart |
| 125 categories, 8 series | 18,700 elements, 0.5 s, tasks of 50 to 74 ms, frames up to 183 ms apart | 4,300 elements, 0.12 to 0.14 s, no long task, frames at most 33 ms apart |
| 20 categories, 12 series (240 marks each, kept as elements) | 5,200 elements, 0.2 s, frames up to 100 ms apart | 5,200 elements, 0.14 to 0.17 s, frames at most 33 ms apart |
| 100 categories, 50 series (the most series) | 85,000 elements, 2.5 s, frames up to 417 ms apart | 8,000 elements, 0.26 to 0.28 s, no long task, frames 33 to 67 ms apart |

The last row is the worst case: a legend of 50 entries and a table 51 cells wide for each of eight charts. A single chart of 1,000 values with its table went from 2,300 elements and a task of 61 to 77 ms to 475 elements in 35 ms with no frame late. The first chart of a page also loads the chart code, once.

**A pie is of one series.** A circle holds the shares of one series, so a pie or donut draws the first of `series` that is not in `hiddenSeries`, and everything about the chart describes that series alone: the title made for it ("Sales by Month", also for a pie of a pivot, which is named after the value column it draws), the name of the plot ("Sales by Month. Pie, 6 categories, 1 series"), the legend (a list of the slices, named after the category column), the table (one column of values), the SVG and PNG files, and `series: 1` in `ae-grid-chart-render`. `getChartData()` reports the series that are not drawn with `hidden: true`, as it does for series switched off in the legend. `order: 'value'` and `'valueAsc'` order the slices by the series that is drawn. When `series` names more than one series that is not hidden, the note under the chart says which one the pie shows ("A pie shows one series: Sales") and the console warns once; a `title` you give is kept as it is. To draw another series, put it first in `series`, add the ones before it to `hiddenSeries`, or untick them in the settings; for a pie per series, give each a chart of its own.

**The panel.** Every chart has a title, tools (type, stacking, settings, table, SVG and PNG download, placement, remove), the plot, a legend whose entries switch series off and on, notes, and optionally the table. The settings form changes title, category, series, aggregate, order and the number of categories. `charting` (attribute `charting`) adds a **Chart** submenu to the [cell context menu](#cell-context-menu) that charts the selected range, or the pivot, in the chosen type. Charts below the rows share `--ae-grid-chart-height` (18rem, at most 60% of the grid) side by side, each at least 16rem wide; the ones that do not fit at that width (two charts in a grid narrower than 32rem, a phone) stand under the others, each as high as the dock and as wide as its row, and the dock scrolls down to them. Charts beside the rows share `--ae-grid-chart-width` (24rem, at most half of the grid) one under another, each at least 12rem high and as high as its tools, a row of its legend and its notes need. A dock never scrolls sideways, at any width of the grid and for any number of charts: a chart is never wider than its dock. a detached chart (`placement: 'dialog'`) floats over the grid in a panel that can be dragged by its header and resized (see [the floating panel](#the-floating-panel)). The legend wraps into rows, and every entry is in sight wherever the plot can spare the room: the legend takes what it needs as long as the plot keeps 6rem and two fifths of the room the two share. Where the plot cannot spare it, the legend keeps to a third of the panel (at least one row; the plot keeps 6rem), scrolls, fades at its lower edge while there is more below, and has a button under it (`part="chart-legend-toggle"`, "Show all 10" with `aria-expanded` and `aria-controls`): it shows the whole legend in the room of the plot, and "Show the chart", the same button, or Escape in the legend gives the room back. The open legend scrolls only when the panel itself cannot hold it (fifty series in a panel 18rem high); whether it is open is not part of `charts`. A panel that is too short for what stands around its plot (the tools in three rows, one row of the legend, the button, the notes) is made as high as they need and its dock scrolls down to the rest (a floating panel that was made that small scrolls itself), so nothing is cut off at the lower edge of a panel. A file made while the legend is open (`exportChart()`, the SVG and PNG buttons) is the drawing that was on display before. In a panel narrower than 30rem (a phone, a chart beside the rows) the entries are packed from the start in smaller type and are 24 CSS pixels high, the smallest pointer target, so that ten series of ordinary names are in sight at 390 pixels without scrolling.

**Keyboard and assistive technology.** The plot is one tab stop (`role="application"`, named with the title, the type and the numbers of categories and series). Arrow keys move through the points along the categories (mirrored right to left), ArrowUp and ArrowDown change the series, Home and End go to the first and last point of the series, and Escape leaves the points. Every mark is an image named with its category, series and value ("North, Sales: 1,200"; in a chart of more than 250 values the one mark the keyboard or the pointer is on), and the point the keyboard is on shows the tooltip the pointer shows. The legend of series is a toolbar with one tab stop: ArrowRight and ArrowLeft (mirrored right to left; ArrowDown and ArrowUp do the same) move between its entries and wrap, Home and End go to the first and the last, Space or Enter switches the series off or on (`aria-pressed`), and the entry that has the focus is scrolled into sight and keeps the focus when the chart is drawn again. The legend of a pie is a list of its slices; when it has to scroll it is a tab stop itself, so the keyboard scrolls it. The button that shows all of a legend is the tab stop after the legend; Escape in an open legend or on the button closes it and puts the focus on the button (in a floating panel a second Escape docks the panel). While a legend is open its plot is not on display, so what leads into the chart (`focusChart()`, F6 and Shift+F6 into a floating panel) puts the focus on that button instead of the plot. The table (`table: true`, or the Table button) holds the same numbers as text with row and column headers, a page of rows at a time when there are many. The chart panels are cells of the grid's chrome row, as the side bar is: the grid stays one tab stop, and the controls of a chart are tab stops of their own, in front of the grid's active cell in the tab order.

#### A time axis

```js
grid.columns = [{ id: 'day', type: 'date', format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' } }, { id: 'sales', type: 'number' }];
grid.charts = [{ type: 'line', category: 'day', series: ['sales'], axis: 'time' }];
```

With `axis: 'time'` the categories of a `date` column are placed on a time scale: every point, area corner or column stands where its date is, so three days in a row are close together and a gap of three weeks is three weeks wide. The rows of one date are still one category, reduced with `aggregate`.

| | |
| --- | --- |
| Types | `line`, `area`, `column` (also stacked). A `scatter` chart over a date column has a time axis without being asked. `bar`, `pie` and `donut` keep their categories, and `axis: 'time'` changes nothing there. |
| Order | The order of time, whatever `order` says and however the grid is sorted. `maxCategories` keeps the earliest dates. |
| Ends | A line or an area runs from its first date to its last. Columns are as wide as the two nearest dates allow (at most 44 px a series), and half of that room is added at both ends so the first and the last column are whole. |
| Ticks | On boundaries of the calendar, in the unit the span calls for: 1, 5, 15, 30 seconds or minutes; 1, 3, 6, 12 hours; 1, 2 days; 1, 2 weeks (Mondays); 1, 3, 6 months; 1, 2, 5, 10, … years. About one tick per 96 px, at most 24; a name that would run into its neighbour is left out and its line stays. Ticks lie inside the data: a time axis does not begin before its first date. |
| Time zone | The zone the column shows its dates in: `format.timeZone` of the category column, else the zone of the browser. Midnight, Monday and the first of a month are that zone's, also across a change of the clock. |
| Names of ticks | `Intl.DateTimeFormat` in the grid's `locale`, with as much of the date as the step tells apart: `2024`, `Mar 2024`, `Mar 5` (with the year on an axis of more than 300 days), `14:00` (with the day on an axis of more than 20 hours), `10:00:15`. |
| No date | A category whose value is empty or cannot be read as a date is left out and counted in a note ("1 category has no date and is left out"). So are moments beyond what a date can be (±8.64e15 ms). With a category column that is not a `date` column the chart keeps its categories and says so in a note. |
| Reading it back | Every mark carries `data-x` (milliseconds since 1970); the category axis is `data-axis="time"` with `data-unit` and `data-step`, and every tick `data-tick`; `getChartData()` returns `times`. The table, the tooltip and the names of the marks show the date as the column formats it. |

The settings form of the chart has the setting as a checkbox, **Dates on a time axis**.

#### Filtering the grid from a chart

```js
grid.charts = [
  { id: 'regions', category: 'region', series: ['sales'], filterByCategory: true },
  { id: 'products', type: 'bar', category: 'product', series: ['sales'], filterByCategory: true },
  { id: 'months', type: 'line', category: 'month', series: ['sales'] },
];
```

Off unless the chart sets `filterByCategory: true` (data only; the settings form has it as the checkbox **Click a value to filter the grid**). With it:

- **Choosing.** A click on a bar, a point or a slice, or **Enter** or **Space** on the point the keyboard is on, filters the grid to the rows of that category. In a chart of more than 250 values, where values have no elements of their own, the place of a value does the same. A line or an area takes the point nearest to the pointer (within 24 px).
- **What is set** is the column filter of the category column, by the stored value of the category and through the path a user's filter takes (`ae-grid-filter` with `source: 'user'`, announced as every filter is): `{ kind: 'text', op: 'equals', value, caseSensitive: true }` for text, `{ kind: 'number', op: 'equals', value }`, `{ kind: 'date', op: 'equals', value }` with the moment in milliseconds (a category of a date column is one moment; the text `2024-03-05` would mean the whole day), `{ kind: 'set', values: [true] }` for a boolean, and the `blank` filter for the category of rows without a value. The rows that are left are exactly the rows of the bar. One category at a time: another category replaces the filter, also a filter the column had from elsewhere. Nothing else is stored: the state is `filters`, so it is saved and restored with `view` and can be set through `filters` as well.
- **Taking it away.** The one category the grid is filtered to again (however that filter was written), or the button **Clear filter** under the chart (part `chart-filter-clear`). Both remove the column's filter and leave every other filter alone. The keyboard stays in the plot.
- **What the chart shows.** A chart that filters keeps every category: it is always computed from the rows that pass every filter but its category column's (the other column filters, the quick filter, the advanced filter and the row filter), where the grid aggregates (a Worker for large data). Its categories of `order: 'data'` stand in the order of those rows as the grid sorts them, without the grouping, so they stand the same before and after it filters. The categories the grid is filtered to are told apart by more than colour: a dashed outline around them (part `chart-selection`; around a slice of a pie, its own border), the other marks at 35 % opacity, `data-selected="true"` or `"false"` on every mark, "(in the filter)" in the name of the mark and in the table, and a line under the chart, "The grid is filtered to North." (part `chart-filter`), which is also part of the description of the plot. When the column's filter was set elsewhere, the chart marks every category that passes it ("The grid is filtered to 2 of these categories."). At most 100 outlines are drawn; neighbours share one.
- **Other charts follow** as they follow any filter: a chart without `filterByCategory` shows what the grid shows, and a chart that filters by another column shows its own categories for the rows the first one left.
- **Announced.** "Grid filtered to Region: North" and "Filter on Region cleared", and once the filter is applied the same with the rows that are left, in one announcement ("Grid filtered to Region: North. 60 of 240 rows shown"), because the live region holds one text.

It applies to charts that aggregate rows of the data by a category column. A chart of a pivot (`source: 'pivot'`), of a stretch of rows (`rows`), of one point per row (`aggregate: 'none'`, `scatter`), a chart without a category column and a chart over server-side rows filter nothing: there a click is a click, the setting stays in `charts` as it was given, and the grid says once in the console why it was ignored:

| The chart | Console warning (`[ae-grid] chart "<id>": filterByCategory was ignored: …`) |
| --- | --- |
| `source: 'pivot'` | `a chart of the pivot has no category column of the data to filter by` |
| `type: 'scatter'` | `a scatter chart draws a point per row, not categories` |
| `aggregate: 'none'` | `with aggregate "none" a value is one row, not a category` |
| no `category`, or one that names no column | `the chart has no category column` |
| `rows: { start, end }` | `the chart reads a stretch of rows (rows), and a category there is not all of its rows` |
| server-side rows (`remote`) | `the rows come from a server, and the chart reads only the loaded ones` |

The warning is given once for a chart and a reason, when the chart is computed, like every warning of the grid about ignored input (a chart that later becomes one of these says so then). While a pivot is on display a `scatter` or `aggregate: 'none'` chart of rows of the data is drawn by category (see Pivot above), so it filters like any other and does not warn. The slice of a pie that holds several categories ("Other (12)") cannot be filtered to, and says so. With tree data and grouping the chart reads the rows of the data that pass the filters, as every aggregated chart does. A frozen chart (`live: false`) still filters the grid on a click and takes that filter away on the next; as it keeps its drawing, it shows the outline, the line of text and the Clear filter button only once it follows the data again.

Measured with 1,000,000 rows, 40 categories and two charts that filter (Chromium, development build, four shared cores; choosing a category, choosing another, taking the filter away): from the click to both charts drawn again 90 to 240 ms, also with a sort and with an advanced filter that has a text condition; no task over 50 ms and no frame later than 17 ms.

#### The floating panel

A chart with `placement: 'dialog'` is a floating panel beside the work, not a step in it: a dialog that is **not modal** (`role="dialog"`, `aria-modal="false"`, named by the chart's title and described by a sentence that says how the keyboard leaves it). It is part of the saved state like every other placement, so it is shown when the data says so, also on load and without a gesture; shown that way it takes no focus, nothing in the page or the grid becomes inert, and the rows under it stay in use (drag the panel aside by its header). Detached with the chart's own placement control, the focus stays on that control, inside the panel.

| Key | Where | What it does |
| --- | --- | --- |
| F6 | A cell of the grid | Moves the focus to the plot of the first floating chart. Without a floating chart the key is not handled. |
| F6 | Inside a floating chart | Moves on to the next floating chart, in the order of `charts`; from the last one back to the grid's active cell. |
| Shift+F6 | Both | The same in the other direction. |
| Escape | Inside a floating chart | Docks the chart where it was docked before (below the rows if it never was) and gives the focus back to where it was before it came into the panel: the grid's active cell, or the control of the page it came from; when that is gone, or the focus never came from outside, it stays on the chart's plot. While the keyboard is on a point of the plot, Escape first leaves the points. |
| Tab | Anywhere | The panel's controls are ordinary tab stops in front of the grid's active cell, as those of a docked chart are. |

Escape pressed anywhere else does not touch a floating chart: it belongs to the cell, the editor or the menu that has the focus. Docked charts are no stop for F6.

**Colour is not the only cue.** Series colours are eight tokens (`--ae-grid-chart-color-1` to `-8`) with a contrast of at least 3:1 against light and dark surfaces and distinguishable in pairs under the common colour-vision deficiencies; a series keeps its colour when others are hidden. A ninth series repeats the first colour with a pattern. Lines differ by marker shape, and from the fifth series on by dashes. Pie slices are named next to the slice. Under forced colours every series is drawn in the system colours with a pattern of its own (bars, areas, slices, legend) or a dash pattern and marker shape (lines), and `patterns: true` asks for the patterns in any mode.

**Files.** `exportChart(id, { format, downloadFileName, scale })` resolves to a `Blob`: `'svg'` (default) is a standalone drawing with the title and the legend inside it and every colour resolved (no custom properties, scripts, links or fonts to load); `'png'` is that drawing rasterised at `scale` (1 to 4, default 2). With `downloadFileName` the browser also saves it under a sanitised name. Labels are written as text, so nothing in the data can become markup in the file.

| Method | Returns | Description |
| --- | --- | --- |
| `createChart(chart?)` | `string \| null` | Adds a chart and returns its id; see above for what an omitted `series` means. |
| `updateChart(id, changes)` | `boolean` | Changes keys of a chart; a key set to `null` returns to its default. The id cannot be changed. `false` for an unknown id and when nothing changed. |
| `removeChart(id)` | `boolean` | Removes a chart. |
| `getChartData(id)` | `Promise<AeGridChartData \| null>` | `{ chartId, type, categories, categoryLabel, times?, series: [{ id, label, values, x?, hidden }], rowCount, totalCategories, truncated, partial }` once the chart is computed for the current rows; `values` holds `null` where a category has no value, and `times` (only on a [time axis](#a-time-axis)) the moment of each category in milliseconds since 1970. |
| `exportChart(id, options?)` | `Promise<Blob \| null>` | The chart as an SVG or PNG file. |
| `focusChart(id)` | `boolean` | Moves focus to a chart's plot. |

Limits: 8 charts, 50 series, 2,000 categories, 5,000 marks (250 of them as elements of their own; more are drawn as a path per series), 12 slices, 100 table rows in the document at once, names of 200 characters. A chart description is validated like every other JSON the grid takes: unknown types and values fall back to the default with a console warning, lists are cut, and nothing in it can run code. With [server-side rows](#server-side-rows) a chart is computed from the rows that are loaded (at most 20,000) and says so (`partial: true`). With [batch editing](#batch-editing) a chart shows committed values, like filters and aggregates. The chart code (about 25 kB gzip) is a set of separate modules that the grid loads when it first has a chart to show; `whenIdle()` waits for it and for charts that are being computed.

## Cell renderers

`column.cell` says how a column shows its values. It is data: no HTML and no callbacks. A renderer changes what is drawn, never what the cell holds: sorting, filtering, "Filter by this value", copies, exports, a paste and a fill work on the value, and [find](#find-in-grid) on what the widget displays.

```js
grid.columns = [
  { id: 'name', cell: { kind: 'link', hrefTemplate: 'https://crm.example.com/people/{id}', target: '_blank' } },
  { id: 'status', cell: { kind: 'badge', toneMap: { open: 'info', closed: 'positive', blocked: 'negative' } } },
  { id: 'done', type: 'number', cell: { kind: 'progress', min: 0, max: 100 } },
  { id: 'score', type: 'number', cell: { kind: 'rating', max: 5 } },
  { id: 'active', type: 'boolean', cell: { kind: 'boolean' } },
  { id: 'photo', cell: { kind: 'image', srcField: 'photoUrl', altField: 'name', size: 24 } },
  { id: 'trend', cell: { kind: 'sparkline', variant: 'area' } }, // [3, 5, 4, 8] or "3,5,4,8"
  { id: 'open', cell: { kind: 'button', label: 'Open', action: 'open-order' } },
];
grid.addEventListener('ae-grid-cell-action', (e) => openOrder(e.detail.rowId)); // { rowId, columnId, action }
```

| `kind` | Options | What is shown | For assistive technology |
| --- | --- | --- | --- |
| `text` | – | The text (the default). | – |
| `link` | `hrefField`, `hrefTemplate`, `target` (`'_blank'` or `'_self'`) | The cell's text as a link. The address is the value of `hrefField` (default: the cell's own value), or `hrefTemplate` with `{field}` placeholders, each value percent-encoded. Only addresses that resolve to `http:`, `https:` or `mailto:` (at most 2,048 characters) become links, always with `rel="noopener noreferrer"`; anything else (`javascript:`, `data:`, …) stays plain text. | A link. |
| `badge` | `toneMap: { value: tone }` (at most 200), `tone` (default tone) | The text in a pill. Tones are those of [conditional formatting](#conditional-formatting); the pill always carries its text, so the tone is never the only cue. | The text. |
| `progress` | `min` (0), `max` (100) | A bar and the text. Values outside the range are drawn clamped. | `role="progressbar"` with `aria-valuenow/min/max`, `aria-valuetext` (the cell's text) and the column header as its name. |
| `rating` | `max` (1–10, default 5) | Filled and empty stars for the rounded value, at least none and at most `max`. | An image named by the stars drawn, `3 of 5`: 1.43 is `1 of 5`, 44 on a scale of 5 is `5 of 5`. |
| `boolean` | – | ✓ or ✗ for `true`/`false` (also `1`/`0`, `'true'`/`'false'`). | An image named `Yes` / `No`, or the column's `trueText` / `falseText`. |
| `image` | `srcField` (default: the cell's value), `altField`, `size` (12–96, default 24) | A square image of fixed size. Loaded only from `http:`/`https:` or a `data:image/png|jpeg|gif|webp|avif;base64,…` URL of at most 32,768 characters (no SVG); with `referrerpolicy="no-referrer"`. | The image with `altField`'s value as its text (decorative when there is none). |
| `sparkline` | `variant`: `'line'` (default), `'bar'`, `'area'`, `'column'`; `points`; `axis`; `tooltip` (see [Sparkline points](#sparkline-points)); `xKey`, `yKey`, `xAxis`, `timeZone` (see [Sparkline points with an x](#sparkline-points-with-an-x)) | A small chart of the cell's numbers: an array, or text with `,` `;` `|` or spaces between them. The first 200 numbers are drawn, what is not a number is dropped. Inline SVG built with DOM calls. | An image named `Trend of 4 values: lowest 3, highest 8, latest 8`; each point is said when the keyboard reaches it. |
| `button` | `label` (default: the cell's text), `action` (default: the column id; at most 64 characters) | A button. Pressing it fires `ae-grid-cell-action` with `{ rowId, columnId, action }`. | A button. |

- **The value is untouched.** Sorting, filtering, grouping, copy, paste, fill, CSV and XLSX work on the cell's value exactly as for a text column; a copy of a rating is `4`, of a sparkline `3, 5, 4, 8`. Conditional tones, tooltips (of the cell's text), ranges, the fill handle and the pending mark of batch editing apply as usual, and an editable column opens its editor over the widget.
- **A value the renderer cannot show is shown as text**: a refused address, a progress or rating value that is not a number, a sparkline without numbers, an empty badge.
- **Keyboard** (the ARIA grid pattern for a cell with one widget): the cell is the stop; Enter on a `link` cell follows the link and on a `button` cell presses the button, and focus stays on the cell. Space presses a button too, also where rows can be selected (the row is then selected from any other cell of it); on a link cell Space selects the row. In an `editable` link or button column Enter still operates the widget, and F2 or a printable key opens the editor.
- **Performance.** A cell's widget belongs to its cell element and is updated in place when the row is recycled: scrolling a million rows creates no elements. Images are requested as rows scroll in; give the server sensible cache headers.
- **Bad JSON never fails**: an unknown `kind` or a wrong option is ignored or clamped with one console warning and the cell shows text.

### Sparkline points

```js
{ id: 'trend', cell: { kind: 'sparkline', points: ['min', 'max'], axis: true } }
{ id: 'profit', cell: { kind: 'sparkline', variant: 'column' } } // bars from zero, negative ones in another colour
```

| Option | Values | Default |
| --- | --- | --- |
| `variant: 'column'` | Bars that stand on or hang from the line of zero. Bars of negative values are drawn in `--ae-grid-sparkline-negative`, and the axis line is drawn unless `axis` is `false`. (`'bar'` draws every bar in one colour unless `points` marks some.) | – |
| `points` | Points drawn with a marker: an array of `'first'`, `'last'`, `'min'`, `'max'`, `'negative'`, or `true` for all five. On a line or area a marker is a dot; on bars the bar itself is drawn in the marker colour. `'negative'` uses the negative colour, the others `--ae-grid-sparkline-marker`. Of several lowest or highest values the first is marked. | none |
| `axis` | Draw the line of zero. When the numbers of a line sparkline do not reach zero, it is drawn at the edge nearest to zero. | `false` (`true` for `'column'`) |
| `tooltip` | A tooltip for single points. | `true` |

**Tooltip.** Moving the pointer along a sparkline shows the point under it: its position, its value in the grid's locale and what is special about it (`5 of 10: -5 (lowest, negative)`), and marks it on the drawing. With the keyboard, **Alt+ArrowRight** and **Alt+ArrowLeft** on the cell step through the points, **Alt+Home** and **Alt+End** go to the first and last one, and each point is also announced; Escape, any other key, scrolling or a change of the value closes the tooltip. The tooltip is one element for the grid (`part="sparkline-tooltip"`, `role="tooltip"`), placed inside the cell it describes. The sign of a value is never told by colour alone: a negative bar hangs below the axis line, and a negative point lies below it. Under forced colours all bars take the text colour and marked points the system highlight colour.

A sparkline that sets none of these is drawn exactly as before, as one path. An option the grid does not understand is ignored with one console warning.

### Sparkline points with an x

```js
// pairs
{ id: 'week', cell: { kind: 'sparkline' } }                       // [['Mon', 3], ['Tue', 8], ['Wed', 5]]
// objects, read by two keys
{ id: 'load', cell: { kind: 'sparkline', xKey: 'at', yKey: 'ms', xAxis: 'time', timeZone: 'UTC' } }
                                                                   // [{ at: '2024-01-01', ms: 120 }, { at: '2024-01-09', ms: 95 }]
```

A cell whose value is a list of pairs `[x, y]` or of objects is a list of points with an x. Lists of plain numbers and text are read as before.

| Option | Values | Default | Limits |
| --- | --- | --- | --- |
| `xKey` | The key of an object that holds the x of the point. | `'x'` | A string of at most 64 characters. Only an own property is read. |
| `yKey` | The key of an object that holds its value. | `'y'` | As `xKey`. |
| `xAxis` | What the x is. `'category'`: a name; the points are spread evenly, in the order given. `'number'`: a number, and `'time'`: a date (a `Date`, milliseconds since 1970, or text that `Date.parse` reads, of at most 64 characters); the points stand where their x is, in the order of x, so a gap in the numbers or the dates is a gap in the drawing. | `'category'` | A point whose x is no finite number (`'number'`) or no date (`'time'`, also beyond ±8.64e15 ms) is dropped. |
| `timeZone` | The time zone the dates of `xAxis: 'time'` are named in. | the browser's | An IANA name of at most 64 characters; one the browser does not know is ignored with a warning. |

- **What is read.** The first 800 entries of the list are looked at and the first 200 points with a finite value are kept; this is decided before anything is sorted or drawn, so a cell with a million entries costs what one with 800 does. A value that is no finite number (also as text) drops its point; an entry that is neither a pair, an object nor a number is dropped.
- **Where points stand.** With `'number'` and `'time'`, a line or area runs from the first x to the last. Bars (`'bar'`, `'column'`) stand in the middle of their x and are as wide as the two nearest points allow (never thinner than an eighth of an even share), with half of that room at both ends. Points with the same x stand in the same place, in the order given. `points`, `axis` and the colours work as without an x.
- **Tooltip and name.** A point with an x is called by it instead of by its place: `Tue: 8 (highest)`, `Jan 11, 2024: 7 (highest)`, `4: 3`. Numbers and dates are written in the grid's `locale`; dates with the time of day when all points lie within three days and are not all at midnight in the zone. The image is named with the span: `Trend of 4 values from Jan 1, 2024 to Jan 21, 2024: lowest 2, highest 7, latest 3`. On a placed axis the pointer shows the nearest point; Alt+ArrowLeft/ArrowRight walk the points in the order of x.
- **As text.** Where a cell is written as formatted text (copy, CSV and the other exports) a cell of points is its first 50 points in the order they are drawn (as a list of plain values is its first 50), `Mon: 3, Tue: 8`, `0.5: 1, 10: 5`, `2024-01-01T06:30:00.000Z: 120, 2024-01-09: 95` (a date as ISO 8601, the day alone at midnight UTC). The value in `data` is not changed, and sorting and filtering by such a column compare the value as they would without the renderer, so they are of little use there.
- **No ticks.** A `'time'` sparkline has no ticks of its own (there is no room for names in a cell); it is the placing and the naming of points that follow the dates.

### Renderers in code

When data is not enough, register a function once and name it in the column. This is code, not data, and it is off unless the page turns it on for a grid, so a column description alone (a saved view, a generated document) can never run code:

```js
import { AeGrid } from '@aetherui-kit/grid';

AeGrid.registerCellRenderer('initials', ({ element, value, text, rowId, columnId }) => {
  element.textContent = text.split(' ').map((word) => word[0]).join(''); // set content; never innerHTML from data
});
grid.allowCustomCells = true; // a property; there is no attribute
grid.columns = [{ id: 'name', cell: { kind: 'custom', name: 'initials' } }];
```

The function is called every time a cell is filled, with an `element` (`part="cell-custom"`) that is reused from row to row: set its content, keep no reference to it, and keep the work small. A renderer that throws, or a name that is not registered, leaves the cell as text. `AeGrid.registerCellRenderer(name, null)` removes a name.

Editors, filter panels, header content, tool panels, status items, menu items and overlays are registered the same way: see [Components](#components).

## Components

A page can register code of its own for seven places of the grid, in the way [renderers in code](#renderers-in-code) are registered for cells: by name, once, with a static method. The grid's settings then only **name** a component, as data.

| Kind | Register with | Switch (a property of the grid) | Named by |
| --- | --- | --- | --- |
| Cell editor | `AeGrid.registerCellEditor(name, component)` | `allowCustomEditors` | `column.editor: { kind: 'custom', name, params? }` |
| Filter | `AeGrid.registerFilter(name, component)` | `allowCustomFilters` | `column.filterPanel: { kind: 'custom', name, params? }` |
| Header content | `AeGrid.registerHeader(name, component)` | `allowCustomHeaders` | `column.headerCell: { kind: 'custom', name, params? }` |
| Tool panel | `AeGrid.registerToolPanel(name, component)` | `allowCustomToolPanels` | an entry of `sideBar.panels`: `{ kind: 'custom', name, id?, label?, params? }` |
| Status item | `AeGrid.registerStatusItem(name, component)` | `allowCustomStatusItems` | an entry of `statusItems`: `{ kind: 'custom', name, align?, params? }` |
| Menu item content | `AeGrid.registerMenuItem(name, component)` | `allowCustomMenuItems` | `content: { kind: 'custom', name, params? }` on a custom item of `contextMenu.items` |
| Overlay | `AeGrid.registerOverlay(name, component)` | `allowCustomOverlays` | `overlays.loading`, `overlays.empty`: `{ kind: 'custom', name, params? }` |

```js
import { AeGrid } from '@aetherui-kit/grid';

AeGrid.registerHeader('with-unit', {
  create({ element, header, params }) {
    element.textContent = `${header} (${params.unit})`; // set content as text or build elements
  },
  update({ element, header, params, sort }) {
    element.textContent = `${header} (${params.unit})${sort ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}`;
  },
});
grid.allowCustomHeaders = true; // a property; there is no attribute
grid.columns = [{ id: 'amount', type: 'number', headerCell: { kind: 'custom', name: 'with-unit', params: { unit: 'EUR' } } }];
```

**Naming a component never runs code.** A component runs only when the page registered that name for that kind **and** set that kind's switch to `true` on that grid. The switches are properties without attributes, only the boolean `true` turns one on, and they are not part of `view` or of any setting a document can carry. So a saved view, a column description or a generated document that names a component gets the built-in behaviour: the editor of the column's type, the built-in filter panel, the header text, no tab, no status item, the item's label, the grid's own overlay. The console says so once per grid, kind and name (`… names the header "with-unit", but allowCustomHeaders is off: the built-in one is used`, or `… which is not registered`). Registering nothing and leaving the switches off costs nothing.

**Registration** follows `registerCellRenderer`: a name is a string of 1 to 100 characters, at most 200 names per kind, registering a name again replaces it, `null` removes it, and the method returns whether the registry changed as asked. The registry belongs to the page, not to a grid. A component is an object with `create` (an editor also needs `value`); anything else is refused with a warning.

**Lifecycle.** Three steps, the same for every kind:

| Step | Called | |
| --- | --- | --- |
| `create(context)` | once, when the place is shown | Fill `context.element`. What it returns is handed back as `state`. |
| `update(context, state)` | when something in `context` changed | Optional. The same `context` object and element; read the new values from it. |
| `destroy(context, state)` | once, when the element is taken away | Optional. Release timers, observers and listeners here. |

Every `context` has `element` (an empty element inside the grid's shadow tree, yours until `destroy`), `grid` (the `<ae-grid>`) and `params` (a copy of the reference's `params`, or `null`), plus what the kind adds below. There is exactly one `destroy` for every `create` that returned: when the place closes, when a column scrolls out of sight, when the kind is switched off, and when the grid leaves the document (the first paint after it is back creates what is shown again). A name that is registered again or removed takes effect at the next paint for headers, status items, overlays and tool panels, and the next time they open for an editor, a filter panel and a menu. The functions in a context (`commit`, `apply`, `close`, …) do nothing after `destroy` and nothing while one of the component's own steps is running.

**A component that throws** in any step is caught. The grid reports it once in the console (`… "name" threw in update() and the built-in one is used: …`), destroys the component, and shows the built-in content in its place: the same place, without closing a popup or losing focus where that is possible. That name is not used again by that grid until the page registers it again or flips the switch.

**`params`** and a filter's `model` are JSON: plain objects, arrays, strings, finite numbers, booleans and `null`, at most 10,000 characters as JSON, 8 levels deep and 2,000 values. Anything else (a function, a cycle, too much) is dropped with a warning (`params` become `null`; a filter with such a model is not a valid filter).

**Accessibility is shared.** The grid keeps its roles, names and keyboard for every place; a component draws inside. Give your controls names, never set `tabindex` above 0, and keep text as text (`textContent`, not `innerHTML` built from data). Components are laid out with logical properties around them, so they follow `dir="rtl"`; the element inherits the grid's colours, so it follows dark and forced colours unless you set colours yourself.

### Cell editors

`editor: { kind: 'custom', name }` replaces the control of an [editor](#editors); everything else about editing stays the grid's: where the editor opens and how (Enter, F2, typing, double click), Enter and Tab commit and move on, Escape cancels, focus leaving commits, the validation message, `editMode`, [batch editing](#batch-editing), the cancelable `ae-grid-cell-edit`, and one undo step per edit.

```js
AeGrid.registerCellEditor('stars', {
  create(context) {
    const input = document.createElement('input');
    input.type = 'range'; input.min = '0'; input.max = '5';
    input.setAttribute('aria-label', context.header);
    input.value = String(context.value ?? 0);
    context.element.append(input);
    return input;
  },
  value: (context, input) => Number(input.value),
});
grid.allowCustomEditors = true;
grid.columns = [{ id: 'rating', type: 'number', editable: true, editor: { kind: 'custom', name: 'stars', max: 5 } }];
```

- Context: `value` (the cell's value), `text` (as shown), `rowId`, `columnId`, `header`, `typed` (the character that opened the editor by typing, `''` for Backspace, otherwise `null`), `commit()` (as Enter, without moving) and `cancel()` (as Escape).
- `value(context, state)` is required and returns what the cell should hold: a string, number, boolean, BigInt, `Date` or `null`. The grid calls it once when the editor opens and again on commit; an editor whose value did not change commits nothing. The value is then held to the column's `editor` rules (`required`, `min`, `max`, `maxLength`, `pattern`, …) and its type exactly like a pasted value; a refusal shows the usual message and keeps the editor open. Anything else than those types is refused with the message `editCustomInvalid`.
- `focus(context, state)` is optional: where the focus goes when the editor takes it. Without it the first focusable element of `element` is focused.
- `update` is called when the cell's value changes under the open editor (an edit from code, new data for the row): `context.value` and `context.text` are the new ones.
- The element is `part="editor-custom"`, a `role="group"` named by the column header, inside the usual `part="editor"` box in the cell. The other keys of `editor` keep their meaning, and they describe the fallback: with the switch off the column is edited by the editor of its `type` under the same rules.
- Keys reach the grid after your controls: stop the propagation of Enter, Tab or Escape only when your control needs them (a list that is open, say).

### Filters

`filterPanel: { kind: 'custom', name }` lets a component draw the column's [filter panel](#filter-panel), in the header popup and in the [Filters tool panel](#filters-panel). **The component does not filter rows.** It tells the grid which built-in filter stands for its controls:

```js
AeGrid.registerFilter('price-band', {
  create(context) {
    for (const [label, min, max] of [['Budget', 0, 50], ['Mid', 50, 200]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () =>
        context.apply({ band: label }, {
          kind: 'compound', join: 'and',
          conditions: [{ kind: 'number', op: 'gte', value: min }, { kind: 'number', op: 'lt', value: max }],
        }));
      context.element.append(button);
    }
  },
});
grid.allowCustomFilters = true;
grid.columns = [{ id: 'price', type: 'number', filterPanel: { kind: 'custom', name: 'price-band' } }];
```

`apply(model, filter)` stores this in `grid.filters`, and so in `view.filters`:

```json
{ "price": { "kind": "custom", "name": "price-band", "model": { "band": "Mid" },
             "filter": { "kind": "compound", "join": "and", "conditions": [{ "kind": "number", "op": "gte", "value": 50 }, { "kind": "number", "op": "lt", "value": 200 }] } } }
```

- `filter` is any [column filter](#filtering) the grid has: text, number, date, set, top N or a compound. It is what filters, in the pipeline and its worker, exactly as if it had been set directly; no code of the page runs per row, so a million rows filter as fast as with the built-in panel. `model` is the state of your controls, kept as JSON next to it and never interpreted by the grid.
- The whole entry is data. It round-trips through `view`, and a grid without the component (the switch off, the name not registered, a document, the server) shows **the same rows**, with the built-in panel showing `filter`. `ae-grid-rows-request`, the filter row and the header's description of its filter see `filter`.
- Context: `columnId`, `column: { id, header, type }`, `model` (the model of the column's custom filter of this name, else `null`), `filter` (the built-in filter in effect, also when it was set elsewhere, else `null`), `apply(model, filter)`, `clear()` and `close()`. `update` is called when the column's filter changes while the panel is open.
- A custom filter without a valid `filter`, with one that is itself custom, or with a model that is not bounded JSON is `{ kind: 'invalid' }` and matches no rows, like any filter the grid cannot read. A custom filter is a column filter: it cannot be a condition of a compound or a leaf of the [advanced filter](#advanced-filter).
- The element is `part="filter-custom"` under the panel's title. Focus goes to its first focusable element when the panel opens; Escape closes the popup and returns the focus to the header, as always. The [filter row](#filter-row) shows a custom filter in words and opens the panel to edit it.
- What cannot be said with the built-in filters cannot be a custom filter: there is no hook that tests a row.

### Header content

`headerCell: { kind: 'custom', name }` draws in place of the header text. The header cell stays the grid's: its `columnheader` role and name (the `header` text), `aria-sort`, click and Enter to sort, the menu button, the filter mark, the resize handle, dragging to reorder, and its keyboard.

- Context: `columnId`, `header`, `sort` (`{ direction, order, count }` with `order` counting from 1, or `null`), `filtered`, `width`, and the actions `setSort(direction, additive?)` (`null` removes the column from the sort), `openMenu()` and `openFilter()`. `update` is called when any of the values changes.
- The element is a `span` with `part="header-custom"`, the first child of the header cell; the built-in label is hidden while it is shown. Focusable elements inside it are taken out of the Tab order when it is created and after every `update` (the grid is one tab stop, and the header cell is what the arrow keys reach): give every pointer action a keyboard way through the header itself, for example by calling `setSort` from a button whose effect Enter on the header already has.
- Headers are windowed like cells: the component of a column that scrolls out of sight is destroyed, and created again when it is back. Keep `create` small.
- Group headers of [column groups](#column-groups), the grid's own columns (row numbers, the checkbox) and the generated columns of a [pivot](#pivot) have no header component.

### Tool panels

An entry `{ kind: 'custom', name, id?, label?, params? }` in `sideBar.panels` adds a tab to the [side bar](#side-bar-and-tool-panels). `id` is what `sideBar.open` and `view.sideBar.open` call the panel (default: the name; `columns`, `filters` and an id used twice are refused), `label` is the tab's text (default: the name).

```js
grid.allowCustomToolPanels = true;
grid.sideBar = { panels: ['columns', { kind: 'custom', name: 'audit', label: 'Audit' }], open: 'audit' };
```

- The tab belongs to the grid's tab list (arrows, Home, End, Enter or Space); the component fills the tab panel (`part="side-custom"` inside `role="tabpanel"`, named by its tab). Escape inside the panel returns to the tab.
- Context: `id` and `close()` (closes the panel; the focus goes to its tab). `update` is called when the panel is shown and whenever the grid's sort, filters, grouping or columns change while it is open: read what you show from `context.grid`.
- A panel whose component cannot run has no tab. A view that says such a panel is open keeps saying so (`view.sideBar.open`), and no panel is open.

### Status items

`statusItems` puts components into the [status bar](#status-bar) (`statusBar` must be on): `align: 'start'` before the row counts, `'end'` (the default) after the numbers. At most 20.

```js
grid.statusBar = true;
grid.allowCustomStatusItems = true;
grid.statusItems = [{ kind: 'custom', name: 'last-sync', align: 'end' }];
```

- Context: `status`, what `ae-grid-status-change` reports (`{ rowCount, filteredRowCount, selectedCount, range }`). `update` is called when it changes.
- The bar's own numbers stay out of the accessibility tree (they are announced). Custom items are in it: each side is a row (`part="status-items"`) with one cell, and in the cell a `role="group"` named by the message `statusItemsLabel` holding the items (`part="status-item status-custom"`, `data-item` is the name). The cell itself has no name: a name on a cell is read in place of what the cell shows.
- Controls inside the items of a side form one stop in the Tab order: ArrowLeft / ArrowRight (mirrored right to left), Home and End move between them, and Escape returns to the active cell.

### Menu item content

A custom item of the [cell context menu](#cell-context-menu) may carry `content: { kind: 'custom', name, params? }`: the component draws inside the item in place of its label text.

- The item stays a `menuitem` named by its `label`, reached with the arrow keys and chosen with Enter or a click, which fires `ae-grid-context-menu-action` as for any custom item. Elements inside the content are out of the Tab order.
- Context: `id`, `label`, `disabled`, `target` (the cell, as `ae-grid-context-menu` reports it: `rowIndex`, `rowId`, `columnId`, `value`, `ranges`, …), `choose()` (as Enter; does nothing on a disabled item) and `close()` (closes the menu without choosing; the focus returns to the cell).
- The component is created when the menu (or the submenu the item is in) opens and destroyed when it closes. The element is `part="menu-custom"`.

### Overlays

`overlays` replaces what the grid shows while `loading` is set and when there are no rows:

```js
grid.allowCustomOverlays = true;
grid.overlays = { loading: { kind: 'custom', name: 'skeleton' }, empty: { kind: 'custom', name: 'no-orders' } };
```

- Context: `state` (`'loading'` or `'empty'`), `totalRowCount` and `filtered` (whether a filter is why there are no rows; with [`remote`](#server-side-rows), whether a filter is set, since the server's answer does not count the rows it left out). `update` is called when they change.
- The component's element (`part="overlay-custom"`) is in a row of the grid with one cell, so what it says is in the accessibility tree. The built-in overlay (and the `loading` / `empty` [slot](#slots)) is hidden while the component shows and is back when it cannot run.
- With [`remote`](#server-side-rows) the loading component shows while `loading` is set, as with local rows. Rows that are still on their way from the server are drawn as [loading rows](#server-side-rows) in the body and are not the loading state; the empty component shows once the server has answered that there are no rows.
- The empty component is created once the rows are settled and kept while they are worked out again, so it does not flicker while a filter is typed.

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
- **Keys** are listed below and, with their default English texts, in the frozen object `AeGrid.defaultMessages`. Start a translation from a copy of it. With `@aetherui-kit/grid/core` it holds the texts of the features imported so far, and `messages` reports the key of a feature that is not loaded as unknown until the feature is imported.
- **Placeholders** are `{name}` and are replaced by the values named in the default text of the same key (`{count}`, `{column}`, …). A placeholder the message has no value for is left as written. Counts and positions (rows, cells, columns, pages, a place in a list) arrive written as `grid.locale` writes numbers, with its digits and grouping, in every text: "1,500 of 6,000 rows shown" in `en-US`, "1.500 of 6.000 rows shown" in `de-DE`, in the live region as in the status bar and the pager.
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
| `exportProgressLabel` | `Export` |
| `exportStarting` | `Exporting to {format}…` |
| `exportProgress` | `Exporting to {format}: {done} of {total} rows` |
| `exportProgressRows` | `Exporting to {format}: {done} rows` |
| `exportProgressAnnounce` | `Exporting to {format}. Press Escape to cancel.` |
| `exportCancel` | `Cancel` |
| `exportCancelled` | `Export cancelled` |
| `exportClose` | `Close` |
| `pdfPage` | `Page {page} of {pages}` |
| `pdfReplaced` | `Exported to PDF; {count} characters are not in its fonts and were written as ?` |
| `pdfReplaced#one` | `Exported to PDF; {count} character is not in its fonts and was written as ?` |
| `pdfUnshaped` | `Exported to PDF; {count} characters of scripts that need shaping are not drawn as they are written` |
| `pdfUnshaped#one` | `Exported to PDF; {count} character of a script that needs shaping is not drawn as it is written` |
| `notesColumn` | `Notes` |
| `noteLine` | `{column}: {text}` |
| `noteLineBy` | `{column}: {text} ({author})` |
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
| `editCustomInvalid` | `The editor returned a value this cell cannot hold` |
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
| `filterModeBoth` | `Condition and values` |
| `filterClearCondition` | `Clear the condition` |
| `filterClearValues` | `Clear the values` |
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
| `statusDates` | `Dates` |
| `statusEarliest` | `Earliest` |
| `statusLatest` | `Latest` |
| `statusTruncatedLabel` | `Of the first` |
| `statusTruncatedValue` | `{cells} cells` |
| `statusPartialLabel` | `Of` |
| `statusPartialValue` | `the loaded rows` |
| `statusAnnounce` | `Selected numbers: count {count}, sum {sum}, average {avg}, minimum {min}, maximum {max}` |
| `statusAnnounceDates` | `Selected dates: count {count}, earliest {earliest}, latest {latest}` |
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
| `serverNoGroups` | `The answer held no groups.` |
| `serverOpenLimit` | `At most {limit} rows can be open at once. Close some first.` |
| **Master/detail** | |
| `detailLabel` | `Details` |
| `detailShown` | `Details shown` |
| `detailHidden` | `Details hidden` |
| `detailLoading` | `Loading details` |
| `detailLoaded` | `Details loaded` |
| `detailError` | `The details could not be loaded.` |
| `detailErrorWith` | `The details could not be loaded: {message}` |
| `detailRetry` | `Retry` |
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
| **Cell context menu** | |
| `contextMenuLabel` | `Cell menu` |
| `contextCopy` | `Copy` |
| `contextCopyWithHeaders` | `Copy with headers` |
| `contextCut` | `Cut` |
| `contextPaste` | `Paste` |
| `contextPasteBlocked` | `Paste failed: the browser did not allow reading the clipboard` |
| `contextExport` | `Export` |
| `contextExportCsv` | `CSV (current view)` |
| `contextExportCsvRange` | `CSV (selected range)` |
| `contextExportXlsx` | `Excel (current view)` |
| `contextExportXlsxRange` | `Excel (selected range)` |
| `contextExportPdf` | `PDF (current view)` |
| `contextExportPdfRange` | `PDF (selected range)` |
| `contextExportFileName` | `export` |
| `contextExportFailed` | `Export failed` |
| `contextEditCell` | `Edit cell` |
| `contextClearCell` | `Clear cell` |
| `contextClearCells` | `Clear cells` |
| `contextFillDown` | `Fill down` |
| `contextFillRight` | `Fill right` |
| `contextCommitEdits` | `Commit pending changes` |
| `contextDiscardEdits` | `Discard pending changes` |
| `contextSelectAll` | `Select all` |
| `contextShowNote` | `Show note` |
| `contextAddNote` | `Add note…` |
| `contextEditNote` | `Edit note…` |
| `contextDeleteNote` | `Delete note` |
| `contextExpand` | `Expand` |
| `contextCollapse` | `Collapse` |
| `contextExpandAll` | `Expand all` |
| `contextCollapseAll` | `Collapse all` |
| `contextPin` | `Pin column` |
| `contextHideColumn` | `Hide column` |
| `contextSort` | `Sort` |
| `contextFilterByValue` | `Filter by this value` |
| `contextClearColumnFilter` | `Clear this column's filter` |
| **Find** | |
| `findLabel` | `Find in grid` |
| `findInput` | `Find` |
| `findMatchCase` | `Match case` |
| `findWholeCell` | `Whole cell` |
| `findNext` | `Next match` |
| `findPrevious` | `Previous match` |
| `findClose` | `Close find` |
| `findNone` | `No matches` |
| `findCount` | `{count} matches` |
| `findCount#one` | `{count} match` |
| `findCountCapped` | `{count}+ matches` |
| `findPosition` | `{current} of {count}` |
| `findPositionCapped` | `{current} of {count}+` |
| `findSearching` | `Searching…` |
| `findPartial` | `{text}, in the loaded rows` |
| **Notes** | |
| `noteDescription` | `Note: {text}` |
| `noteEditorLabel` | `Note for {column}` |
| `noteText` | `Note text` |
| `noteSave` | `Save` |
| `noteDelete` | `Delete` |
| `noteCancel` | `Cancel` |
| `noteBy` | `{author}, {time}` |
| `noteSaved` | `Note saved` |
| `noteDeleted` | `Note deleted` |
| **Fill** | |
| `filled` | `Filled {cells}` |
| `filledSkipped` | `Filled {cells}; {count} skipped because they are read-only or the value is not allowed` |
| `fillSkipped` | `{count} cells cannot be filled` |
| `fillSkipped#one` | `{count} cell cannot be filled` |
| `fillLimited` | `Only the first {count} cells were filled` |
| `fillNothingBelow` | `Nothing to fill: the next row has no value beside the selection` |
| **Batch editing** | |
| `pendingCell` | `Pending change` |
| `batchFull` | `No more than {max} cells can be pending; commit or discard the pending changes first` |
| `batchCommitted` | `{cells} committed` |
| `batchCommittedRefused` | `{cells} committed; {count} could not be written and are still pending` |
| `batchDiscarded` | `Pending changes discarded: {cells}` |
| `batchPivot` | `Pending changes cannot be committed while a pivot is shown` |
| `batchNotLoaded` | `The row is not loaded` |
| **Cell renderers** | |
| `cellRating` | `{value} of {max}` |
| `cellYes` | `Yes` |
| `cellNo` | `No` |
| `cellSparkline` | `Trend of {count} values: lowest {min}, highest {max}, latest {last}` |
| `cellSparkline#one` | `Trend of {count} value: {last}` |
| `cellSparklineSpan` | `Trend of {count} values from {from} to {to}: lowest {min}, highest {max}, latest {last}` |
| `cellSparklineSpan#one` | `Trend of {count} value: {last} at {from}` |
| **Richer editors** | |
| `editTime` | `Enter a time` |
| `calendarOpen` | `Choose a date` |
| `calendarLabel` | `Choose a date` |
| `calendarPrevious` | `Previous month` |
| `calendarNext` | `Next month` |
| `editorNoMatches` | `No matches` |
| `editorLoading` | `Loading…` |
| `editorOptions` | `{count} options` |
| `editorOptions#one` | `{count} option` |
| `editorChosen` | `{label} selected` |
| `editorRemoved` | `{label} removed` |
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
| `sideNoPivotRemote` | `Rows from a server cannot be pivoted` |
| `sideColumnTools` | `Column tools` |
| `sideAllColumns` | `Show all columns` |
| `sideExpandAll` | `Expand all groups` |
| `sideCollapseAll` | `Collapse all groups` |
| `sideGroupsExpanded` | `All column groups expanded` |
| `sideGroupsCollapsed` | `All column groups collapsed` |
| `sidePivotMode` | `Pivot mode` |
| `sideGroupMoved` | `Moved the group level {column}` |
| `sideValues` | `Values` |
| `sideAddValue` | `Aggregate a column…` |
| `sideAggregateOf` | `Aggregate of {column}` |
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
| `statusItemsLabel` | `Status bar items` |
| `sideFiltersCleared` | `All column filters cleared` |
| **Rows to another grid** | |
| `rowsDragged` | `{count} rows` |
| `rowsDragged#one` | `{count} row` |
| `rowsDropped` | `{count} rows dropped at position {position}` |
| `rowsDropped#one` | `One row dropped at position {position}` |
| `rowsDropRequested` | `Drop of {count} rows requested` |
| `rowsDropRequested#one` | `Drop of one row requested` |
| `rowsDropRefused` | `What was dropped holds no rows` |
| `rowSendLabel` | `Send rows to` |
| `rowSendNoTargets` | `There is no place to send rows to` |
| `rowSendRefused` | `The rows were not taken` |
| `rowSendUnnamed` | `Place {number}` |
| **Pagination** | |
| `pagerLabel` | `Pagination` |
| `pagerPageSize` | `Rows per page` |
| `pagerAuto` | `Fit` |
| `pagerRows` | `{first}–{last} of {total}` |
| `pagerRowsOpen` | `{first}–{last}` (server-side rows of unknown length) |
| `pagerNoRows` | `No rows to page` |
| `pagerPage` | `Page` |
| `pagerOf` | `of {pages}` |
| `pagerFirst` | `First page` |
| `pagerPrevious` | `Previous page` |
| `pagerNext` | `Next page` |
| `pagerLast` | `Last page` |
| `pagerAnnounce` | `Page {page} of {pages}, rows {first} to {last} of {total}` |
| `pagerAnnounceOpen` | `Page {page}` (server-side rows of unknown length) |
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
| `formulaTooExpensive` | `Over these rows the calculated columns would take too much work or hold too much text` |
| `formulaDivisionByZero` | `Division by zero` |
| `formulaWrongValue` | `A value of the wrong kind for this formula` |
| `formulaNotANumber` | `The result is not a number that can be shown` |
| `formulaReadsError` | `A cell this formula reads holds an error` |
| `formulaIssuesFound` | `{count} calculated columns cannot be computed` |
| `formulaIssuesFound#one` | `{count} calculated column cannot be computed` |
| **Charts** | |
| `menuChart` | `Chart` |
| `chartTypeColumn` | `Columns` |
| `chartTypeBar` | `Bars` |
| `chartTypeLine` | `Lines` |
| `chartTypeArea` | `Areas` |
| `chartTypePie` | `Pie` |
| `chartTypeDonut` | `Donut` |
| `chartTypeScatter` | `Scatter` |
| `chartType` | `Chart type` |
| `chartStack` | `Stacking` |
| `chartStackNone` | `Side by side` |
| `chartStackStacked` | `Stacked` |
| `chartStackPercent` | `Stacked to 100%` |
| `chartPlacement` | `Where the chart is shown` |
| `chartPlaceBelow` | `Below the rows` |
| `chartPlaceSide` | `Beside the rows` |
| `chartPlaceDialog` | `In a dialog` |
| `chartTools` | `Chart tools` |
| `chartSettings` | `Settings` |
| `chartTable` | `Table` |
| `chartDownloadSvg` | `SVG` |
| `chartDownloadPng` | `PNG` |
| `chartRemove` | `Remove` |
| `chartLegend` | `Series` |
| `chartLegendAll` | `Show all {count}` |
| `chartLegendLess` | `Show the chart` |
| `chartRole` | `chart` |
| `chartHint` | `Arrow keys move between points, Up and Down change the series, Home and End go to the first and last point, Escape leaves the points` |
| `chartFloatHint` | `A floating panel beside the grid. F6 moves between the grid and floating charts. Escape docks the chart.` |
| `chartPlotLabel` | `{title}. {type}, {categories} categories, {series} series` |
| `chartPointLabel` | `{category}, {series}: {value}` |
| `chartSliceLabel` | `{category}: {value}, {share}` |
| `chartX` | `x` |
| `chartTableLabel` | `Data of {title}` |
| `chartTablePages` | `Rows of the table` |
| `chartTablePrevious` | `Previous rows` |
| `chartTableNext` | `Next rows` |
| `chartTableRows` | `Rows {from} to {to} of {total}` |
| `chartCategoryColumn` | `Category` |
| `chartCategoryNone` | `(one point per row)` |
| `chartAggNone` | `none (one point per row)` |
| `chartOrderData` | `As in the rows` |
| `chartOrderCategory` | `By category` |
| `chartOrderValue` | `Largest first` |
| `chartOrderValueAsc` | `Smallest first` |
| `chartSettingTitle` | `Title` |
| `chartSettingCategory` | `Categories from` |
| `chartSettingSeries` | `Series` |
| `chartSettingAggregate` | `Aggregate` |
| `chartSettingOrder` | `Order` |
| `chartSettingMax` | `Most categories` |
| `chartSettingLegend` | `Legend` |
| `chartSettingLabels` | `Value labels` |
| `chartSettingPatterns` | `Patterns` |
| `chartSettingLive` | `Follow the data` |
| `chartSettingTime` | `Dates on a time axis` |
| `chartSettingFilter` | `Click a value to filter the grid` |
| `chartFilterHint` | `Enter filters the grid to the category of the point` |
| `chartFiltered` | `The grid is filtered to {count} of these categories.` |
| `chartFiltered#one` | `The grid is filtered to {category}.` |
| `chartFilteredNone` | `The filter on {column} leaves none of these categories.` |
| `chartFilterClear` | `Clear filter` |
| `chartFilterOn` | `Grid filtered to {column}: {category}` |
| `chartFilterOff` | `Filter on {column} cleared` |
| `chartFilterSaid` | `{change}. {rows}` |
| `chartFilterOther` | `This slice holds several categories and cannot filter the grid` |
| `chartMarkFiltered` | `{name} (in the filter)` |
| `chartSeriesAggregate` | `{column} ({aggregate})` |
| `chartSeriesCount` | `{count} series` |
| `chartSeriesCount#one` | `{count} series` |
| `chartTitleBy` | `{series} by {category}` |
| `chartTitlePivot` | `Pivot` |
| `chartFileName` | `chart` |
| `chartBlank` | `(blank)` |
| `chartOther` | `Other ({count})` |
| `chartCreated` | `Chart added` |
| `chartRemoved` | `Chart removed` |
| `chartSeriesShown` | `{series} shown` |
| `chartSeriesHidden` | `{series} hidden` |
| `chartDownloaded` | `{name} downloaded` |
| `chartDownloadFailed` | `{name} could not be made` |
| `chartTooMany` | `A grid shows at most {count} charts; remove one first` |
| `chartNoNumbers` | `Select cells of at least one number column to chart them` |
| `chartNoSeries` | `No number column to chart` |
| `chartNeedsCategory` | `Choose a column for the categories` |
| `chartNoPivot` | `This chart shows a pivot; no pivot is on display` |
| `chartEmpty` | `No rows to chart` |
| `chartAllHidden` | `Every series is hidden` |
| `chartNoValues` | `No values to chart` |
| `chartPieEmpty` | `A pie needs at least one value above zero` |
| `chartPieSeries` | `A pie shows one series: {series}` |
| `chartPieSkipped` | `{count} categories with a zero or negative value are not in the pie` |
| `chartPieSkipped#one` | `{count} category with a zero or negative value is not in the pie` |
| `chartNotFinite` | `{count} values are not finite numbers and are not drawn` |
| `chartNotFinite#one` | `{count} value is not a finite number and is not drawn` |
| `chartCategoriesCut` | `Showing {shown} of {total} categories` |
| `chartNoDate` | `{count} categories have no date and are left out` |
| `chartNoDate#one` | `{count} category has no date and is left out` |
| `chartNoTime` | `A time axis needs a date column; the categories are shown side by side` |
| `chartSeriesCut` | `Showing {shown} of {total} series` |
| `chartRowsCut` | `Showing the first {shown} of {total} rows` |
| `chartPointsCut` | `Showing {shown} of {total} rows, evenly spaced` |
| `chartPartial` | `Only the rows that are loaded are charted` |
| `chartFrozen` | `The chart does not follow the data` |
| **Sparkline points** | |
| `sparkPoint` | `{index} of {count}: {value}` |
| `sparkPointNoted` | `{index} of {count}: {value} ({notes})` |
| `sparkPointAt` | `{x}: {value}` |
| `sparkPointAtNoted` | `{x}: {value} ({notes})` |
| `sparkFirst` | `first` |
| `sparkLast` | `last` |
| `sparkLowest` | `lowest` |
| `sparkHighest` | `highest` |
| `sparkNegative` | `negative` |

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
| Long press on a body cell, then lift | Opens the [cell context menu](#cell-context-menu). With `cellSelection="range"` the press has started a one-cell range (previous row); dragging before lifting extends the range instead, and no menu opens. |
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
| Alt+ArrowRight on a data row (`rowDrag`) | Open "Send rows to": the other grids and elements that take rows, see [Rows to another grid or element](#rows-to-another-grid-or-element) |
| Alt+PageDown / Alt+PageUp ([`pagination`](#pagination)) | Next / previous page; the active cell goes to the first row of the page |
| F2 on a header | Move into the column's filter: the filter row control, or the filter panel |
| Ctrl/⌘+Shift+ArrowLeft / ArrowRight on a header | Move the column one place within its pinned region |
| Escape in a menu, panel or filter control | Close it and return to the header cell |
| Space | Toggle selection of the row (when selection is enabled) |
| Shift+Space | Select the range from the last toggled row (`multiple`) |
| Ctrl/⌘+A | Select all cells as a range; with `multiple` row selection also all rows |
| Shift+Arrow keys, Shift+Home/End, Shift+PageUp/PageDown | Extend a cell range from the active cell (add Ctrl/⌘ to go to the edge) |
| Escape | Close the innermost open thing; from a cell: a note popover, a cell tooltip, the cell ranges, then the find bar (see below) |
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
| Enter on a link or button cell ([renderers](#cell-renderers)) | Follow the link or press the button, also where the column is editable; F2 or a printable key opens the editor there |
| Space on a button cell | Press the button, also where rows can be selected (the row is selected from any other cell of it). Space on a link cell selects the row. |
| Space on a cell with a `checkbox` editor | Toggle the value (see [Richer editors](#richer-editors)) |
| Ctrl/⌘+D / Ctrl/⌘+R on a data cell (`fillHandle`) | Fill down / fill right (see [Fill handle](#fill-handle)); without `fillHandle` the keys are the browser's |
| Delete on a cell of an editable grid | Clear the cell, or the selected ranges (see [Delete](#delete)) |
| Ctrl/⌘+Z; Ctrl/⌘+Y or Ctrl/⌘+Shift+Z | Undo; redo writes the grid made |
| Tab / Shift+Tab | Leave the grid (inside an editor: commit and edit the next / previous editable cell) |
| Shift+F10 or the ContextMenu key on a body cell | Open the [cell context menu](#cell-context-menu) (on a header cell: the column menu; on a pivot cell the menu of a pivot cell; nothing on a row that is loading and in a pinned row) |
| Ctrl/⌘+F on a cell or a header cell | Open the [find bar](#find-in-grid). In a cell editor, a popup, the advanced filter bar or the side bar the key is left to the browser. |
| F3 / Shift+F3 | Next / previous match, while something is being found |
| Shift+F2 on a data cell | Add or edit the cell's [note](#cell-notes), in every kind of column (F2 without Shift edits the cell). Nothing on a group row, the total row, a pivot cell, a row that is not loaded, a pinned row, or the grid's own columns (row numbers, the checkbox, the detail toggle, where F2 without Shift still moves into the detail). On a header F2 goes to the column's filter with or without Shift. |
| Alt+ArrowLeft / Alt+ArrowRight, Alt+Home / Alt+End on a sparkline cell | Step through the points of the sparkline and say them (see [Sparkline points](#sparkline-points)); Escape closes the tooltip |
| Arrow keys, Home, End, Escape in the plot of a chart | Move through the points of the chart (see [Charts](#charts)) |
| Enter, Space on a point of a chart with `filterByCategory` | Filter the grid to the category of the point, or take that filter away (see [Filtering the grid from a chart](#filtering-the-grid-from-a-chart)) |
| Arrow keys, Home, End in the legend of a chart | Move between the legend's entries; Space or Enter switches the series (see [Charts](#charts)) |
| Escape in a legend that shows all its entries, or on its button | Give the room back to the plot; the focus goes to the button |
| F6, Shift+F6 on a cell or in a floating chart | Move between the cells and the charts that float over the grid (see [The floating panel](#the-floating-panel)) |
| Escape in a floating chart | Dock the chart and return the focus to where it came from |

The range keys are described under [Cell ranges](#cell-ranges); with `cell-selection="none"` the grid leaves Shift+Arrow alone. In right-to-left layouts ArrowLeft and ArrowRight follow the visual direction, and pinned `left`/`right` mean inline start/end.

When several features could take a key, the more specific one wins:

- A group row (and the tree cell of a tree row with children) keeps Enter, Space, ArrowLeft and ArrowRight. No key starts an edit on a group row; on a tree cell F2 and typing do. The arrow that leads from the first cell of a row to its group row or parent row is navigation, and clears the cell ranges like any other plain navigation key.
- On a data cell, Enter, F2, Backspace, Delete and printable keys belong to editing when the grid has editable columns; Shift with the navigation keys, Ctrl/⌘+A and Escape belong to the cell ranges; plain navigation keys move the active cell.
- On a header cell, no key starts an edit: Enter and Space sort, F2 goes to the column's filter, and the column menu has its own chords.
- While a cell editor, a filter input or a popup has focus, every key and every clipboard event is that control's. Escape closes it first; the next Escape clears the cell ranges.
- Enter on a cell belongs first to a group row or tree cell, then to the widget of a link or button cell, then to editing. Space belongs first to a group row, then to a button cell or a `checkbox` editor cell, then to row selection. This follows the ARIA grid guidance for cells that contain one widget: Enter (and Space for a button) operates the widget, F2 edits.
- Escape closes the innermost thing first, one per press. A menu, a submenu, a cell editor, the calendar or list of an editor, a note editor, the builder or any other popup that has the focus takes it (a submenu before its menu, a calendar before its editor). From a cell the order is: an open note popover, then a cell tooltip, then the cell ranges, then the find bar. Pending edits are never discarded by Escape. The one thing that is not counted is a tooltip the pointer brought up (over a cell or a header that is cut off): it belongs to the pointer, not to the focus, so any Escape closes it as well, and the key still does what it does in the menu, editor, side bar or find bar that has the focus.

A group row and the total row are one cell that spans all columns; ArrowUp/ArrowDown, Home/End, PageUp/PageDown and Ctrl+Home/Ctrl+End move through them like through any other row. When a group closes over the focused row, focus moves to that group row.

[Spanning cells](#cell-spanning) are one cell for every key: the arrow keys, Home/End and the page keys never stop on a covered position, a walk through a merged or wide cell keeps its row or column, and Shift+arrow grows and shrinks a range by whole cells.

Master/detail: Enter or Space on a row's toggle cell opens or closes its detail, F2 there moves focus into the detail, Escape or F6 inside it moves focus back to the toggle cell. Pinned rows: the arrow keys cross from the header and from the first and last row into the bands and back (see [Pinned rows](#pinned-rows)). Server-side rows: Enter or Space on a row that failed to load asks for it again. Groups and tree rows of the server take the keys of the grid's own groups (ArrowRight opens or moves to the first child, ArrowLeft closes or moves to the parent, Enter or Space toggles a group row). The pager is a tab stop after the cells: Tab moves through its select, buttons and page field, Enter in the page field goes to that page; a detail that failed to load has its Retry button as a tab stop.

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
| `ae-grid-export` | `{ format, rowCount, columnCount, size, truncated }`; for `format: 'pdf'` also `pageCount`, `replacedCharacters`, `unshapedCharacters` and `tagged` | `exportCsv()`, `exportXlsx()` or `exportPdf()` finished. |
| `ae-grid-export-start` | `{ format, rowCount, columnCount, truncated }`; for `format: 'pdf'` also `pageCount` and `pageCountExact` | Cancelable. A file is about to be built and nothing has been read for it yet; `preventDefault()` stops the export, which rejects with an `AbortError`. See [Export](#export). |
| `ae-grid-export-progress` | `{ operation, rowsDone, rowCount }` | Progress of an export or a large copy (`operation` is `'csv'`, `'xlsx'`, `'pdf'` or `'copy'`), about ten times a second. `rowCount` is the rows the operation was asked to read, also when a limit will cut the file short. |
| `ae-grid-cell-edit` | `{ rowId, rowIndex, columnId, oldValue, newValue, source }` | A cell value is about to change: an editor was committed or a cell is cleared with Delete (`source: 'user'`), or a write is being undone or redone (`'undo'`, `'redo'`). Cancelable; see [Who writes the data](#who-writes-the-data). `rowIndex` is the row's position in the view, `-1` when it is filtered out. `applyEdits()` and a paste do not fire it. |
| `ae-grid-rows-request` | `{ requestId, startRow, endRow, sort, filters, quickFilter, advancedFilter?, rowFilter?, group?, groupKeys?, aggregates?, grandTotal?, parentId?, parentIds?, pivot?, pivotSort?, page?, pageSize?, detailOf? }` | Server-side rows: the grid needs rows `startRow` (inclusive) to `endRow` (exclusive) of one level, or (`detailOf`) the detail of a row. Answer with `provideRows()` or `failRows()`. See [What else the server can do](#what-else-the-server-can-do). |
| `ae-grid-rows-cancel` | `{ requestIds, reason }` | Server-side rows: the grid no longer waits for these requests (`reason`: `'view'`, `'refresh'`, `'evicted'`, `'timeout'`, `'removed'`). Only requests whose event was fired are named. |
| `ae-grid-filter-values-request` | `{ requestId, columnId, field, limit, filters, quickFilter, advancedFilter?, rowFilter?, search? }` | Server-side rows: a filter panel needs the distinct values of a column. Answer with `provideFilterValues()`. |
| `ae-grid-detail-toggle` | `{ rowId, rowIndex, expanded, source }` | The detail of a row was opened or closed. `rowIndex` is the row's display position, `-1` when it is not on display. |

| `ae-grid-column-group-toggle` | `{ groupId, collapsed, collapsedColumnGroups, source }` | A column group was collapsed or expanded; `collapsedColumnGroups` lists all collapsed group ids afterwards. |
| `ae-grid-editor-options-request` | `{ requestId, columnId, rowId, query }` | A `richSelect` editor with `asyncOptions` needs its choices. Answer with `grid.provideEditorOptions(requestId, options)`. |
| `ae-grid-pending-change` | `{ count, reason }` | The staged edits of [batch editing](#batch-editing) changed. |
| `ae-grid-edits-commit` | `{ edits, count }` | `commitEdits()` is about to commit the batch. **Cancelable.** |
| `ae-grid-fill` | `{ source, target, direction, mode, changes, skipped, skippedCount, truncated, trigger, applied? }` | Cells are about to be filled from the selected cells (fill handle, Ctrl/⌘+D, Ctrl/⌘+R). **Cancelable**; listeners may edit `changes`. See [Fill handle](#fill-handle). |
| `ae-grid-aggregate-change` | `{ columnId, aggregate, source }` | The user set or removed (`aggregate: null`) a column's aggregate: the Values zone of the side bar's [Columns panel](#columns-panel), or the Aggregate submenu of the column menu. Assigning `aggregates` from code fires `ae-grid-view-change` only. |
| `ae-grid-formula-issues` | `{ issues }` | The list of calculated columns that cannot be computed changed (also when it became empty). See [Limits and issues](#limits-and-issues). |
| `ae-grid-chart-change` | `{ chartId, reason, charts, source }` | A chart was added (`reason: 'create'`), changed (`'update'`: also by its own tools and legend), removed (`'remove'`), or `charts` was assigned (`'assign'`, `chartId: null`). `charts` is the list after the change. See [Charts](#charts). |
| `ae-grid-chart-render` | `{ chartId, type, categories, series, marks, rowCount, totalCategories, truncated }` | A chart was drawn; once per drawing, whether the numbers, the chart's description, its size, the colour mode or the messages made it new. The numbers of categories, of series that are drawn (1 for a pie) and of marks on the drawing, the rows it read, and whether categories or rows were cut. See [Charts](#charts). |
| `ae-grid-cell-action` | `{ rowId, columnId, action }` | The button of a `cell: { kind: 'button' }` column was pressed: a click, or Enter or Space on its cell (also in an editable column, and where rows can be selected). |
| `ae-grid-row-move` | `{ rowId, fromIndex, toIndex, beforeRowId, source }` | A row is about to move (handle drag, Alt+ArrowUp/ArrowDown). **Cancelable.** Indices are positions in the view; `beforeRowId` is the row it lands in front of, `null` at the end. With `editMode="apply"` the grid then moves it in `data`. See [Moving rows](#moving-rows). |
| `ae-grid-row-drag-start` | `{ rowIds, rows, rowCount, truncated, source }` | Rows are about to leave the grid: a handle drag left it, or a place was chosen in "Send rows to". **Cancelable.** `rows` are the data objects, at most 5,000. See [Rows to another grid or element](#rows-to-another-grid-or-element). |
| `ae-grid-row-drop` | `{ rows, rowIds, rowCount, index, beforeRowId, effect, from, source }` | Rows are dropped on this grid (`rowDrop`). **Cancelable.** `index` is the view index they land in front of, `effect` `'move'` or `'copy'`, `from` the grid they come from or `null`. With `editMode="apply"` the grid then inserts copies into `data`. |
| `ae-grid-row-drag-end` | `{ rowIds, rowCount, dropped, effect, target, source }` | The rows that left were taken or not (`dropped`); `effect` is `'move'`, `'copy'` or `'none'`, `target` is `'grid'`, `'element'` or `null`. **Cancelable**: with `editMode="apply"` the grid then removes moved rows from `data`. |
| `ae-grid-page-change` | `{ page, pageCount, pageSize, rowCount, from, to, firstRow, lastRow, source }` | The page on display, the page size, the number of pages or the rows of the page changed, for local rows and server-side rows alike (`pageCount` and `rowCount` are `null` while a server has not said how many rows there are). See [Pagination](#pagination). |
| `ae-grid-context-menu` | `{ rowIndex, rowId, columnId, value, ranges, rowKind, trigger }` | The cell context menu is about to open. **Cancelable.** See [Cell context menu](#cell-context-menu). |
| `ae-grid-context-menu-action` | `{ id, builtIn, rowIndex, rowId, columnId, value, ranges }` | An item of the cell context menu was chosen. **Cancelable** (for a built-in item, the grid then does nothing). |
| `ae-grid-find` | `{ query, matchCount, capped, searching, current, partial? }` | The find changed: a new query, a finished or restarted count, another current match. `current` is `{ rowIndex, columnId }` or `null`; `partial: true` with server-side rows (the count is that of the loaded rows). See [Find in grid](#find-in-grid). |
| `ae-grid-note-change` | `{ rowId, columnId, rowIndex, text, previous }` | The user added, changed or deleted a note. **Cancelable.** With `editMode="apply"` the grid then updates `notes`. See [Cell notes](#cell-notes). |

`ae-grid-view-change` also has the reasons `'detail'` (a detail was opened or closed) and `'pinned-rows'`.

Advanced filter: `ae-grid-filter` also fires when `advancedFilter` or `rowFilter` changes, and its detail then carries `advancedFilter` (the validated filter) and `rowFilter` (`{ mode, count }`) while they are set; both keys are left out while there is none. The builder and the bar report `source: 'user'`.

Side bar: `ae-grid-view-change` has the additional reason `'side-bar'` (a tool panel was opened or closed). The Values zone of the Columns panel writes `grid.aggregates` (`ae-grid-view-change` with reason `'aggregate'`, and `ae-grid-aggregate-change`); its Pivot zone writes `grid.pivot` (`ae-grid-pivot`).

Calculated columns: `ae-grid-formula-issues` (`{ issues }`) fires when the list of calculated columns that cannot be computed changes; see [Limits and issues](#limits-and-issues).

Charts: `ae-grid-view-change` has the additional reason `'charts'`. Chart events of a nested grid in a [detail](#masterdetail) stop at the detail, like its other events.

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

With tree data the host's role is also `treegrid`. Rows keep their cells; each row has `aria-level`, `aria-posinset`, `aria-setsize`, and `aria-expanded` when it has children. The cell that shows the hierarchy has the class `tree-cell` and `data-tree="open" | "closed" | "leaf"`. A row that can be opened has its toggle there as an element of its own, `[part="tree-toggle"]` (`aria-hidden`: what is open is said by `aria-expanded` on the row, and the keyboard opens and closes it), the first child of the cell, in the cell's padding in front of the text: as tall as the cell and 1.625rem wide, and a press anywhere over its width opens or closes the row. So does a click on the element that no press came before: `click()` from a script, and the click that assistive technology sends when it activates an element without a pointer, with or without coordinates; which control a click is on follows from its target. The toggle of a group row (`group-toggle`) and the Retry button of rows that failed to load (`retry-button`) answer the same way. The arrow is its `::before`. The same holds for a tree and a pivot from a server.

- `aria-level` is 1 for the outermost groups; `aria-posinset`/`aria-setsize` give a group's position among its siblings and a row's position in its group.
- An aggregate's text is preceded by a visually hidden name (`Total sum: `), so `textContent` of a `group-value` is, for example, `Total sum: $56,184.94`.
- `aria-rowindex` numbers the rows in reading order: the header rows (one, or more with [column groups](#column-groups) and in pivot mode), the rows pinned at the top, the rows of the view, the rows pinned at the bottom, and last the grand-total row when there is one. So a row's position in the view is `aria-rowindex - 2` only in a grid without extra header rows and without rows pinned at the top, and never for the total row (`grid.rowCount - 1`). `data-row-id` is the row's id; `grid.getCellElement(index, columnId)` goes from a view index to the element.
- The grand-total row is a row of the view that is shown below the scrolling rows: its element is in a `role="rowgroup"` after the body (`[data-band="total"]`, after `[part="pinned-bottom"]`), not in `[part="body"]`. Find it with `[part~="total-row"]`.
- A cell's column is `data-column-id`; `aria-colindex` is its one-based position among visible columns.
- Rows and body cells are recycled and positioned with transforms, so their DOM order is not visual order; use the indices. Header cells are the exception: the column headers, and the group header cells of each level and pinned side, stand in the document in the order they are shown in, also after a column was hidden and shown again, moved, pinned or scrolled out and back. A header cell that holds the focus or an open popup is never taken out of the document for that; the others are moved around it.
- The advanced filter bar and the side bar are inside one more row (`part="chrome"`, `role="row"`) with a `role="gridcell"` each, because `role="grid"` may only own rows. These cells carry no label of their own: the bar is a `role="group"` named "Advanced filter" (message `advBarLabel`), and the side bar's tab list is named "Tool panels" (`sideBarLabel`). The same holds for every cell of the grid that holds controls: the cell of the pager has no name and the pager in it is a `role="group"` named "Pagination" (`pagerLabel`), and the cells of an application's status-bar items hold a `role="group"` named "Status bar items" (`statusItemsLabel`). A name on such a cell would be read in place of the texts and controls it shows. The list of page sizes is named "Rows per page" (`pagerPageSize`) also where a narrow grid does not show that label.
- [Cell spanning](#cell-spanning): a cell that covers several rows or columns has `data-span="rows"` or `data-span="columns"`, `aria-rowspan` or `aria-colspan`, and `part="cell merged-cell"`; it is the cell of its first row and column (its row can be above the rendered window and is then kept in the DOM). The elements of the positions it covers stay in their rows with `data-span="covered"` and `display: none`. The rows a merged cell crosses have `data-span-row` and an inline `z-index` (upper rows above lower ones), which is what lets the cell paint over the rows below its own.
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

Grouping: `group-row`, `total-row` (both in addition to `row`), `group-lead`, `group-toggle`, `group-label`, `group-count`, `group-value`. Tree data (also a tree or a pivot from a server): `tree-toggle`, the toggle in the cell that shows the hierarchy.

Status bar: `status-bar`, `status-counts`, `status-range`, `status-item`.
Header groups (column groups and pivot keys): `header-group-row`, `header-group-cell`, `header-group-label`, `header-group-toggle`.

Row features: `row-drag-handle`, `row-drop-indicator`, `tooltip`, and `tone-positive`, `tone-negative`, `tone-warning`, `tone-info`, `tone-muted` (in addition to `cell`).

Touch: `range-handle`. Busy indicator: `busy`, `busy-label`.

Charts: `chart-dock` (the row or column of docked charts), `chart-dialog` (a detached chart), `chart`, `chart-header`, `chart-title`, `chart-tools`, `chart-settings`, `chart-plot`, `chart-svg`, `chart-mark` (every bar, point and slice of a chart of up to 250 values; otherwise the one value the pointer or the keyboard is on), `chart-series` (the path of a series in a chart of more values), `chart-legend`, `chart-legend-item`, `chart-legend-toggle` (the button under a legend with more entries than room, which shows all of it), `chart-tooltip`, `chart-note`, `chart-table-wrap`, `chart-table`, `chart-table-pages` (the bar under a table of several pages), `chart-table-page` (its two buttons), `chart-filter` (the line that says what the grid is filtered to through the chart), `chart-filter-clear` (its button), `chart-selection` (the outline around the categories in the filter). Sparklines: `sparkline-tooltip`.

Menus: `submenu` (in addition to `popup menu`; a submenu of the cell context menu or the column menu's Aggregate chooser). Cell context menu: `context-menu` (in addition to `popup menu`), `menu-icon` and `menu-icon-<name>`. Export from the menu: `export-progress` (in addition to `popup`), `export-progress-text`, `export-progress-bar`, `export-cancel` (in addition to `popup-button`). Find: `find-bar` (in addition to `popup`), `find-input`, `find-count`, `find-option`, `find-button`, and in cells `find-match`, `find-current`. Notes: `note-marker`, `note`, `note-meta`, `note-text`, `note-editor` (in addition to `popup`), `note-input`.
Pagination: `pager`, `pager-size`, `pager-status`, `pager-button` (each has `data-go="first | previous | next | last"`), `pager-page`. Rows to another grid: `row-drag-ghost`, `row-send-menu` (in addition to `popup menu`).
Cell spanning: `merged-cell` (in addition to `cell`, on a cell that covers several rows or columns).

Fill handle: `fill-handle`, `fill-preview`. Batch editing: `cell-pending` (on a staged cell, next to `cell`).

Cell renderers: `cell-link`, `cell-badge`, `cell-progress` (with `cell-progress-track` and `cell-progress-bar`), `cell-rating`, `cell-boolean`, `cell-image`, `cell-sparkline`, `cell-button`, `cell-custom`.

[Components](#components): `editor-custom`, `filter-custom`, `header-custom`, `side-custom`, `status-items`, `status-custom` (next to `status-item`), `menu-custom`, `overlay-custom`.

Richer editors: `editor-popup` (with `editor-listbox-popup` or `editor-calendar`), `editor-listbox`, `editor-option`, `editor-option-group`, `editor-list-status`, `editor-chips`, `editor-chip`, `editor-spin`, `editor-spin-button`, `editor-calendar-button`, `calendar-title`, `calendar-nav`, `calendar-day`.
Advanced filter: `chrome` (the row that holds the bar and the side bar), `advanced-filter-bar`, `advanced-filter-input`, `advanced-filter-summary`, `advanced-filter-popup` (the builder dialog, also `popup`), `advanced-filter-builder`.

Side bar: `side-tools`, `side-switch`, `side-bar`, `side-tabs`, `side-tab`, `side-panel`, `side-panel-content`, `side-tree`, `side-zone`, `side-chip`, `side-sections`, `side-section`, `side-section-head`. The filter panel inside a section has its usual parts.

Column menu and filter UI: `filter-part-head`, `header-menu-button`, `filter-indicator`, `filter-cell`, `filter-input`, `filter-summary`, `popup` (every popup; menus also have `menu`, filter popups `filter-popup`, the chooser `chooser-popup`), `menu-item`, `menu-separator`, `filter-panel`, `column-chooser`, `popup-title`, `popup-input`, `popup-button`, `popup-note`, `list`, `list-option`, `drag-ghost`, `drop-indicator`.

Server-side rows: `row-error`, `retry-button`. Master/detail: `detail-toggle`, `detail`, `detail-grid`, `detail-fields`, `detail-label`, `detail-value`, `detail-loading`, `detail-error`, `detail-retry`. Pinned rows: `pinned-top`, `pinned-bottom` (the bands), `pinned-row`, `pinned-cell`.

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
| `--ae-grid-row-bg`, `--ae-grid-row-alt-bg`, `--ae-grid-row-hover-bg`, `--ae-grid-row-selected-bg`, `--ae-grid-row-border-color` | Rows (`row-alt` is every second row). Colour rows with these: pinned and merged cells paint their row's token background, so a `background` set through `::part(row)` does not reach them (set `::part(cell)` as well, or the token). |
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
| `--ae-grid-editor-invalid-color` | Editor outline and message background for an invalid value (default `--ae-color-error`); when set, also the error text of the advanced filter bar and builder |
| `--ae-grid-editor-message-bg`, `--ae-grid-editor-message-fg` | Validation message (text default: `--ae-text-inverse`, white without a theme) |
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
| `--ae-grid-find-match-bg`, `--ae-grid-find-match-fg` | Text that matches the find (default: the system `Mark` / `MarkText` colors) |
| `--ae-grid-find-current-bg`, `--ae-grid-find-current-fg` | The current match (default: the accent color with inverse text; it also has an outline, so it does not differ by colour alone) |
| `--ae-grid-note-marker-color`, `--ae-grid-note-marker-size` | Corner marker of a cell with a note (default `--ae-color-warning`, `7px`) |
| `--ae-grid-note-bg`, `--ae-grid-note-fg`, `--ae-grid-note-border-color` | Note popover (default: the popup colors) |
| `--ae-grid-merged-cell-bg` | Background of a cell merged over rows (default: the background of its row). It should be opaque: the cell lies over the rows it covers. |
| `--ae-grid-pending-color`, `--ae-grid-pending-strength` | Corner mark and background tint of a staged cell (batch editing); default: the warning color at 10% |
| `--ae-grid-fill-handle-color`, `--ae-grid-fill-preview-color` | Fill handle and the outline of the cells a drag would fill (default: the range border color) |
| `--ae-grid-link-color` | Link cells (default: the primary color) |
| `--ae-grid-badge-color` | Border and tint of a badge without a tone |
| `--ae-grid-progress-color`, `--ae-grid-sparkline-color`, `--ae-grid-rating-color` | Progress bar, sparkline and stars (default: the accent color; stars: the text color) |
| `--ae-grid-image-radius`, `--ae-grid-button-border-color` | Corner radius of image cells; border of button cells |
| `--ae-grid-editor-group-fg`, `--ae-grid-calendar-selected-bg`, `--ae-grid-calendar-selected-fg` | Group headings of a `richSelect` list; the selected day of the calendar |
| `--ae-grid-chrome-bg`, `--ae-grid-chrome-fg` | Advanced filter bar and side bar (default: the header colors) |
| `--ae-grid-expression-font-family` | Typed expression in the advanced filter bar (default: `ui-monospace, monospace`) |
| `--ae-grid-side-bar-width` | Width of the side bar while a tool panel is open (default `19rem`; never more than 80% of the grid) |
| `--ae-grid-switch-thumb-color` | Thumb of the pivot mode switch in the Columns panel (default: the grid background) |
| `--ae-grid-pager-height` | Height of the pager while it is one line (default `2.5rem`); a pager that wraps in a narrow grid is taller |
| `--ae-grid-pager-fg`, `--ae-grid-pager-bg` | Text and background of the pager (default: the header's) |
| `--ae-grid-formula-error-color` | Text of a calculated cell that shows an error marker (default: the error text color, see below) |

Row backgrounds must be opaque, because pinned cells take their background from the row.

**Error text.** Text that reports an error (the marker of a calculated cell that could not be computed, such as `#DIV/0!`, the error under the advanced filter bar's field and in the builder, the message of a row that failed to load) is the error color drawn towards the text color: `color-mix(in srgb, var(--ae-color-error, #d92d20) 60%, <text color>)`, a red that is darker on a light background and lighter on a dark one. The error color as it is does not reach 4.5:1 everywhere (the dark theme's is 3.9:1 on its second background). The mix has at least 6:1 on the grid's background and on the header's, with the light and the dark theme of `@aetherui-kit/tokens` and with no theme in either color scheme; in forced colors it is the system's text color, and the cue is the text itself (`#REF!`, the message). A color you set with `--ae-grid-formula-error-color`, `--ae-grid-editor-invalid-color` or `--ae-grid-row-error-fg` is used as it is.
| `--ae-grid-skeleton-color` | Skeleton bar in the cells of rows that are loading |
| `--ae-grid-row-error-fg` | Text of a row that failed to load (default: the error text color, see above) |
| `--ae-grid-detail-bg` | Background of a row's detail |
| `--ae-grid-detail-padding` | Padding around the content of a detail (default `0.5rem`; automatic detail heights assume the default) |
| `--ae-grid-detail-label-fg` | Labels of a `keyValue` detail |
| `--ae-grid-pager-height` | Height of the pager under the rows while it is one line (default `2.5rem`) |
| `--ae-grid-pager-bg`, `--ae-grid-pager-fg`, `--ae-grid-pager-font-size` | Background, text color and font size of the pager |
| `--ae-grid-pinned-row-bg` | Background of pinned rows (must be opaque) |
| `--ae-grid-pinned-row-fg` | Text color of pinned rows |
| `--ae-grid-pinned-row-font-weight` | Font weight of pinned rows (default 600) |
| `--ae-grid-pinned-row-border-color` | Line between the pinned rows and the scrolling rows |
| `--ae-grid-chart-color-1` … `--ae-grid-chart-color-8` | Series colours of [charts](#charts), in order (defaults `#2a78d6`, `#2f8f2f`, `#7d5fe0`, `#d95f0e`, `#c0489a`, `#9a7b00`, `#0a8f7f`, `#d64550`: each at least 3:1 against a light and a dark surface). Keep that contrast when you replace them. |
| `--ae-grid-chart-bg`, `--ae-grid-chart-fg` | Surface and text colour of chart panels (default: the grid's) |
| `--ae-grid-chart-axis-color`, `--ae-grid-chart-grid-color` | Axis lines and labels; grid lines |
| `--ae-grid-chart-height`, `--ae-grid-chart-width` | Height of the charts below the rows (default `18rem`, at most 60% of the grid; charts that do not fit side by side stand in further rows of that height, which the dock scrolls to); width of the charts beside them (default `24rem`, at most 50%) |
| `--ae-grid-chart-font-size` | Text size of chart panels (default `0.8125rem`) |
| `--ae-grid-sparkline-negative` | Negative bars and points of a sparkline (default `#d64550`) |
| `--ae-grid-sparkline-marker` | Marked points of a sparkline and the point of its tooltip (default: the text colour) |
| `--ae-grid-sparkline-axis` | Axis line of a sparkline |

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
- Tree data: parents are resolved once per `data` (a lookup by id for every row), then each sort or filter lays the rows out again in the Worker.
- Rows by id: `applyEdits()`, `selectedRowIds`, rows pinned by id, a paste, `setGroupExpanded` and restoring `view.expansion` find rows through an index of the row ids (with `rowId` set). It is built in slices of about 4 ms with a pause for input and painting in between (0.06 to 0.18 s of work in all for a million rows, 16 MB): for 20,000 to 2,000,000 rows ahead of the first lookup, as soon as the page is idle, and otherwise from the first lookup on. A first `applyEdits()` of one cell or of a thousand then takes 0.1 to 5 ms, like every later one. A lookup that comes before the index is complete reads the ids of the rows it does not hold yet, once for all ids of the call: at a million rows 13 to 25 ms for one id and 20 to 50 ms for a thousand on a quiet machine, and up to 72 ms was seen for one id while the machine was busy with other work. Measured in Chromium on a 4-core development machine by timing the call itself, by the longest gap between two animation frames around it and by the long tasks reported, for row objects and columnar data with text and number ids. The time `applyEdits()` needs for the writes themselves is separate: 100,000 edits in one call take 0.1 to 0.25 s.
- Size: about 205 kB gzip without Lit and 210 kB with it (204,949 and 210,581 bytes for the build these notes were last checked against; 200,111 and 205,752 for the build before it). Measured by bundling `dist/define.js` into one minified module (`esbuild dist/define.js --bundle --minify --format=esm`, plus `--external:lit --external:'lit/*'` for the figure without Lit) and compressing that file with `gzip -9`. The package ships unminified modules (0.8 MB in `dist/`), and every feature is part of the one element: nothing is loaded on demand.
- DOM: the number of elements follows the size of the grid, never the number of rows. With 1,000,000 rows and everything on (20 columns, a column group, row numbers, checkbox selection, the filter row, the advanced filter bar, the side bar open, the status bar, the total row, pinned rows, notes, a cell range, the fill handle, an open detail), `grid.shadowRoot.querySelectorAll('*').length` is 523 in a grid of 1300 × 600 px (12 rows on display), 607 at 1280 × 720 and 797 at 1440 × 900, and at most 105 to 120 more while scrolling through the rows, because rows and cells are reused. (An independent measurement on a page of its own counted 720, and 829 after scrolling.)
- Charts: a chart of rows grouped by a category is computed where sorting runs (the Worker from 50,000 rows) from the row list of the current view, so it costs one pass over the rows per series and nothing on the main thread beyond handing over a column that was not used before (in slices). Measured on a 4-core development machine with 1,000,000 row objects, a text category with 1,000 values and two series: 0.4 s for the first chart, 0.1 s after an edit or a filter change, 0.25 s after a sort, with no frame later than 17 ms. A chart is computed again when the rows, their order or a value changed, never while scrolling.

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
- [Cell spanning](#cell-spanning) costs nothing for the rows that are not on screen: which cell covers a position is found on demand, by reading at most 8,192 rows of the merging column around it (about half a millisecond for a column of objects, measured at 1,000,000 rows), and remembered while the window stays inside that cell. The wide cells of a row are found once per row, and the rows of one block times the work per row are bounded (see [the cost of spans](#the-cost-of-spans)): 199 merging columns with 20 `colSpan` rules each over 5,000 rows show their first rows in about 0.05 s, where a grid without spans takes 0.02 s. There is no pass over all rows when the data, the sort or the filter changes. Scrolling 1,000,000 rows with three merging columns (one of them pinned) and a column of wide cells holds the frame rate of the same grid without spans.

### Busy indicator

A sort, filter, quick filter or grouping that runs in the Worker (from 50,000 rows) sets `aria-busy="true"` on the grid at once. If it is still running 150 ms later, a thin bar appears under the header (`part="busy"`) with a small label (`part="busy-label"`, "Working…"), and the live region says "Working, please wait" once; the result is announced as usual when it arrives. Operations that finish sooner show nothing, so quick ones do not flash. The indicator is positioned over the grid: it takes no space, moves nothing and does not intercept the pointer, and the rows stay usable underneath. With `prefers-reduced-motion: reduce` the bar is whole and still. The `loading` property keeps its own overlay; the indicator is for the grid's own work.

The texts are the messages `working` and `workingAnnounce`; the color is `--ae-grid-busy-color` (default: the accent color).

## AI-generated UI

A model can write a whole grid as data. `@aetherui-kit/agent` validates and renders `ae-grid` in its JSON UI documents, and `@aetherui-kit/mcp` returns the grid's contract to MCP hosts. Almost everything on this page that is plain data can be in such a document: columns with formats, aggregates, editors and conditional formatting, data, sort, filters (compound ones too), groups, the grand total, chosen aggregates, tree data by parent or by path, a pivot, column groups, pinned rows, the `keyValue` detail, row numbers, row drag, the status bar, cell ranges, clipboard options and a whole view. Each value is checked against a schema before anything is rendered: unknown keys, functions, nested cell values, prototype keys and oversized input are rejected, and so is the `{ kind: 'invalid' }` filter that the grid itself reports for a filter it could not read.

- **Limits.** A model-written grid may inline at most 200 columns, 5,000 rows and 100,000 cell values, 8 group levels, 1,000 toggled groups, 64 ranges and 200 options per select editor; the application can assign more rows itself. Every limit is at or below what the grid accepts. The limits of the newer features (pivot fields and generated columns, column groups, pinned rows, detail fields and heights, conditional rules, compound conditions, `flex`, textarea rows) are exactly the grid's, so a document is rejected where the grid alone would clamp or drop with a warning.
- **Not in a document.** `remote` and `messages` are for the application to set: server-side rows need code in the page, and the grid's own labels are not a model's to write. `allowCustomCells`, `cell.kind: 'custom'` and `editor.asyncOptions` need code in the page as well, and `editor.multiple` would put a list into a cell, where a document has text, numbers, booleans and null. The nested grid of `detail` (`field`, `columns`, `rowId`) is left out as well: it is created with default copy options, so the formula guard below would not reach it. A document gets `detail: { template: 'keyValue', fields }`.
- **Components.** The `allowCustom…` switches and the `AeGrid.register…` methods are for the page only and can never be in a document. The keys that name a component (`editor.kind: 'custom'`, `headerCell`, `filterPanel`, a `custom` filter, custom entries of `sideBar.panels`, `statusItems`, `overlays`, a menu item's `content`) are refused in a document as well, each with the reason: the renderer creates the grid, so no page has turned a switch on for it, and the contract cannot know which names a page registered. The built-in filter inside a custom filter is not accepted in its place.
- **Pages, charts, merged cells.** `pagination` and `view.pagination`, `charts` and `view.charts`, `rowSpan` and `colSpan`, the `combined` filter, group `limit`, sparkline `points`, `rowDrop` and `fillDoubleClick` can be in a document, with the grid's limits. A chart needs an `id` and, for a chart of the rows, number columns as `series`; a chart whose series times `maxCategories` is over the 5,000 values at which the grid cuts its categories is refused. So is what the grid would draw differently or not at all, where it alone says so in a note or on the console: a `pie` or `donut` with more than one series to draw, `axis: 'time'` on a chart type without a time axis or over a column that holds no dates, `filterByCategory` where the chart does not group all rows, a `source: 'pivot'` chart without a pivot that has rows and values, `view.pagination` without `pagination`, and a column with `rowSpan` and `colSpan`. Merged cells are held to [the cost of spans](#the-cost-of-spans): a document is refused where the grid would cut a merged cell (more rows than a merged cell covers with those columns) or ignore a `colSpan` (more than 4,096 rules and fields). As in the grid, only the columns of the layout count: not a hidden column, nor one that a folded column group leaves out; when the user shows such a column the grid applies its bound to the new layout. Sparkline points with an x (`xKey`, `yKey`, `xAxis`, `timeZone`) need lists in the cells, which a document's rows do not hold, and the options of `exportPdf()` are arguments that only the page passes. A grid with `rowDrop` cannot have an image column, because a dropped row is not the document's. `detail.remote`, `remote` and the names `page`, `pageSize`, `pageInfo` and `view.page` are refused, the last four with a pointer to `pagination`.
- **One thing at a time.** A document may not set `pivot` (or `view.pivot`) together with `group`, `tree` or `columnGroups`, or `detail` together with `tree`.
- **Column ids.** Ids must be unique, and when the document has `columns`, every id used by a sort, filter, group, range or view must be one of them. (The grid alone ignores unknown ids with a warning.) Ids that start with `ae-grid:` or `pivot:` are reserved for the grid's own columns and rejected; the grid alone drops a column that uses one of its own ids. A sort, a range and the column state of a view may name the generated columns of a pivot.
- **`view` and separate properties.** A document may set `view` and, next to it, a separate `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot` or `aggregates`: the renderer assigns the view first and the separate property after it. Only the same thing in both places is rejected, such as `view.sort` together with `sort`.
- **Locale, currency, time zone.** Text that `Intl` does not accept is rejected; the grid alone falls back to its defaults.
- **Editing.** `editMode="request"` is the default and writes nothing; the edit and paste events become actions for the application. A document may set `editMode: 'apply'`: the grid then writes into its own copy of the document's inline `data` and nowhere else.
- **Patterns.** `editor.pattern` goes through a stricter version of the screen in [Editors](#editors) before the grid sees it: it must compile in unicode mode, braces that are not a readable quantifier and named groups are refused, and the budget for repetitions is far lower than the grid's: two open-ended repetitions that could trade characters, not three. The closer analysis is the same in both, so a pattern the validator accepts is one the grid keeps.
- **Links and images.** A `link` cell must resolve to http, https or mailto: the validator refuses a template whose scheme is not written out and checks the addresses in the rows. An `image` cell shows only `data:image` URLs the document carries (at most 2,000 characters, the limit for a cell of a document); a remote address, an image column with a `formula` and an image address in an editable column are refused, so the page never fetches an address a model wrote.
- **Formulas.** A document's formulas are read with this page's grammar and limits before the grid sees them, and held against the estimate of [the work and the memory of formulas](#limits-and-issues) (`src/internal/formula-cost.ts`, which the validator carries word for word): all calculated columns of a document together take at most 500,000,000 steps over its rows, a twentieth of the grid's bound (0.15 to 1.8 seconds of work over 5,000 rows, about four at the most), one row of one column at most the grid's 2,097,152, and their text at most 134,217,728 bytes as the estimate counts it, an eighth of the grid's bound: text can be three times its estimate, and the grid counts the text itself. A document the validator accepts is one whose calculated columns the grid computes. Rows an application assigns later are held against the grid's own bounds, and a column that goes over them is reported with `too-expensive` like any other.
- **Lower limits.** 1,000 notes, 10,000 `rowFilter` ids, 1,000 choices for a `richSelect` and 200 dependent lists of 200 choices each.
- **Copying.** Agent documents are rendered with `clipboardOptions.guardFormulas` on and cannot turn it off, because their cell text is written by a model.
- **Events.** All events can be mapped to actions except `ae-grid-render`, `ae-grid-export-progress`, `ae-grid-range-change` and `ae-grid-status-change`, which fire many times per gesture, `ae-grid-rows-request`, `ae-grid-filter-values-request` and `ae-grid-editor-options-request`, which only the page can answer, and `ae-grid-context-menu` and `ae-grid-export-start`, which exist to be canceled, before the menu opens and before an export reads its rows (a document maps `ae-grid-context-menu-action` and `ae-grid-export`). The same holds for `ae-grid-page-change` (the page is in `ae-grid-view-change`), `ae-grid-chart-change` and `ae-grid-chart-render`, the row drag events `ae-grid-row-drag-start`, `ae-grid-row-drop` and `ae-grid-row-drag-end`, and `ae-grid-rows-cancel`. The catalog (`component-catalog.json`, and `get_component` of `@aetherui-kit/mcp`) lists every event of the [table of events](#events), all 47; these sixteen are listed with `action: false`, so that the catalog says what the grid fires and which of it a document can use. Details reach an action as size-limited JSON copies.

The contract is `agent-contract.mjs` in this package's repository folder; see the "Data grids" section of the `@aetherui-kit/agent` README for the limits, issue codes and decisions in full.

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridAggregate`, `AeGridGroupItem`, `AeGridGroupKey`, `AeGridExpansion`, `AeGridGroupInfo`, `AeGridRowInfo`, `AeGridTree`, `AeGridTreeInfo`, `AeGridRange`, `AeGridResolvedRange`, `AeGridCopyOptions`, `AeGridCopyResult`, `AeGridPasteChange`, `AeGridPasteRejection`, `AeGridPasteOptions`, `AeGridExportOptions`, `AeGridCsvExportOptions`, `AeGridXlsxExportOptions`, `AeGridPdfExportOptions`, `AeGridRowSpan`, `AeGridColSpan`, `AeGridColSpanRule`, `AeGridCellSpan`, `AeGridEditor`, `AeGridEditorKind`, `AeGridEditorOption`, `AeGridEdit`, `AeGridApplyEditsResult`, `AeGridRejectedEdit`, `AeGridContextMenu`, `AeGridContextMenuItem`, `AeGridContextMenuCustomItem`, `AeGridContextMenuSubmenu`, `AeGridContextMenuBuiltIn`, `AeGridFind`, `AeGridNote`, `AeGridRemote`, `AeGridRowsResponse`, `AeGridFilterValuesResponse`, `AeGridDetail`, `AeGridDetailField`, `AeGridPinnedRow`, `AeGridPinnedRows`, `AeGridComponentRef`, `AeGridComponent`, `AeGridComponentContext`, `AeGridEditorComponent`, `AeGridEditorContext`, `AeGridFilterContext`, `AeGridHeaderContext`, `AeGridToolPanelContext`, `AeGridStatusItemContext`, `AeGridMenuItemContext`, `AeGridOverlayContext`, `AeGridCustomFilter`, `AeGridBuiltInFilter`, `AeGridSideBarCustomPanel`, `AeGridStatusItem`, `AeGridOverlays`, and one `…EventDetail` type per event.

## Not yet supported

A cell that spans rows and columns at once, text shaping and bidirectional reordering in PDF (Arabic joining, Indic and Thai clusters, kerning and ligatures; see [A font of your own](#a-font-of-your-own)), fonts with CFF outlines, WOFF and font fallback over several fonts in PDF, PDF/UA conformance, big-integer arithmetic in formulas, regular expressions in find, pasting notes, editing set lists and match-case conditions in the advanced filter builder (the typed expression and the `advancedFilter` property take them, and the builder keeps them as they are), resizing the side bar by the user (set `--ae-grid-side-bar-width`), the labels of `asyncOptions` choices in cells (the cell shows the stored value, and a paste into such a column is accepted until the editor has been given choices), reordering inside the column chooser list (the side bar's Columns panel reorders), more than two conditions per column filter (the advanced filter takes any number), dragging a whole column group, merged cells for group headers in XLSX, moving several rows at once or moving rows while sorted, filtered (also by `advancedFilter` or `rowFilter`), grouped, pivoted or served by `remote`, tooltips and conditional formats on pinned rows, group rows, the total row and pivot cells, text wrapping with automatic row heights, conditional formats in exports, rows invented for missing path prefixes in a path tree, a total row for tree data, a server's pivot with `applyRowChanges()` (refresh it instead), moving a row to another group or position with an `update` of `applyRowChanges()` (remove and add it), `selectAll()` beyond the loaded rows of a server, details of other kinds than a nested grid or a field list, and pinning rows from the UI. The internals are laid out for these; see `INTERNALS.md` in the repository. Features that do not work together are listed under [Not supported together](#not-supported-together). Of [components](#components): a filter component that tests rows with code of its own (it names a built-in filter instead), components for the headers of column groups and of pivot columns and for the cells of the filter row, an editor that opens outside its cell (a component may open a popover of its own), and custom content for the grid's built-in menu items and for the column menu.

## Not supported together

Combinations that are refused cleanly rather than half done. Each says so (a console warning once, and where the user asked for it an announcement), and nothing is lost by trying.

| Combination | What happens |
| --- | --- |
| [Calculated columns](#calculated-columns) with [server-side rows](#server-side-rows) | The column is shown with empty cells; one console warning. Formulas are computed over all rows of `data`. Compute the value on the server. |
| `pivot`, `group`, `grandTotal`, `aggregates` with server-side rows **without** `remote.pivot` / `remote.group`; `tree` with server-side rows | Not applied while `remote` is set, kept for when it is cleared; one console warning. The side bar's Pivot zone shows a note instead of its chooser. With `remote.group`, `remote.pivot` and `remote.tree` the server computes them (see [What else the server can do](#what-else-the-server-can-do)). |
| `remote.pivot` with `remote.tree` or `remote.group`, `remote.tree` with `remote.group` | One shape at a time: a pivot (while `grid.pivot` is set) wins over a tree, a tree over groups. |
| `applyRowChanges()` while a server's pivot is shown | Nothing is changed and every entry is `missed`; call `refreshRows()`. |
| Committing [pending edits](#batch-editing) while a [pivot](#pivot) is on display | `commitEdits()` returns `{ canceled: true }`, warns and announces it; the edits stay pending. Staging, pasting, filling, Delete, cut and notes do nothing on pivot cells. |
| Pending edits of rows that are not loaded, with `editMode="apply"` | The commit event carries them; the grid does not write them, keeps them pending and reports them in `rejected` (`reason: 'not-loaded'`). |
| [Find](#find-in-grid) over server-side rows | Searches the loaded rows only and says so (`partial: true`). |
| Find, notes, the cell context menu, the fill handle and editing on [pinned rows](#pinned-rows) | Not offered: pinned rows are text. A row pinned by id has all of them in its place among the scrolling rows. |
| Pinned row **objects** with calculated columns | A row object of its own is not a row of the data: its calculated cells are empty unless the object has a value under the column's id. |
| The outer grid's find, notes, ranges, copies and exports with [details](#masterdetail) | They do not reach into a detail; a nested grid has its own. |
| Pending values with formulas, filters, sorting, grouping, aggregates and pivot | By design these read committed values until `commitEdits()` (see [Batch editing](#batch-editing)). |
| `rowFilter` with server-side rows | The grid cannot apply it; requests carry `rowFilter: { mode, count }` for the page to apply. |
| Moving rows (`rowDrag`) while sorted, filtered (also by `advancedFilter` or `rowFilter`), grouped, pivoted or served by `remote` | The handles are disabled; see [Moving rows](#moving-rows). |
| [Charts](#charts) with server-side rows | A chart reads the loaded rows only (at most 20,000) and says so (`partial: true`, a note under the chart). Aggregate on the server and chart the result for anything else. |
| A chart's `rows` while a [pivot](#pivot) is on display | Ignored for that time: a `'range'` chart then charts every row that passes the filters. |
| Charts with [pending edits](#batch-editing) | A chart shows committed values until `commitEdits()`, like filters and aggregates. |
| Charts of [pinned rows](#pinned-rows) and of rows inside a [detail](#masterdetail) | Not read: a chart is of the grid's own rows. A nested grid has its own charts. |
| A chart of the page on display, with [`pagination`](#pagination) over local rows | A chart draws the view, not the page. Give the chart `rows: { start, end }` from `getPage()` (`firstRow`, `lastRow`) to chart a page. |
| `limit` / `limitScope` on an entry of [`pivot.rows` or `pivot.columns`](#pivot) | Not applied: a pivot shows every group. One console warning names the key; it belongs to [`grid.group`](#top-n-and-bottom-n-groups). A chart of the pivot draws every group as well. |
| A group `limit` with a server that groups (`remote.group`) | The grid does not cut a server's groups. The limit is in the `group` of the request for the server to apply, like `orderBy`. |
| A merged cell across a page boundary | Shown as one cell per page (see [Pagination](#pagination)); files and copies of all rows hold the whole cell. |
| `pagination.pageSize: 'auto'` and `keepGroups: false` with server-side rows | `'auto'` is refused with a console warning and the size is 100; `keepGroups` has nothing to apply to, the pages are pages of the server's top level. |
| `remote.pagination` | Not a setting: one console warning. [`pagination`](#pagination) is a property of the grid, for local rows and for a server. |
| A loading [overlay component](#overlays) for rows that are on their way from a server | Rows that were asked for are drawn as loading rows in the body; the loading component shows for the grid's `loading` property only. |
| Sending rows by keyboard (Alt+ArrowRight, `rowDrag`) from a [sparkline](#sparkline-points) cell | The key walks the points of the sparkline there; send the row from another of its cells. |

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- `packages/grid/agent-contract.mjs` is what AI-generated documents may set on the grid. A column, editor, sort, filter, format, group or view key added to `src/types.ts` needs an entry there, and a new interface or event needs a decision there too (`pnpm check:agent-artifacts` fails without one), followed by `pnpm generate:agent-artifacts`. A change to the pattern screen in `src/internal/edit-spec.ts` has to be mirrored in `packages/agent/src/pattern-screen.ts`, which may be stricter but never looser; `src/internal/pattern-cost.ts` is the same file as `packages/agent/src/pattern-cost.ts`, and a change to one is made in both.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
