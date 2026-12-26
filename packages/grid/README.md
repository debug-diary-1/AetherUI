# @aetherui-kit/grid

`<ae-grid>` is a data grid built as one framework-agnostic web component on Lit.

- **Windowed in both directions.** Only the visible rows and columns are in the DOM, as plain recycled elements in one shadow root. One million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling.
- **Index-based row model.** Sorting and filtering produce index arrays over your rows and never copy or change them. From 50,000 rows the work runs in a Worker, so the page stays responsive.
- **The whole description is JSON.** Columns, formats, filters, sort and the complete view state are plain data with no callbacks, so a view can be saved, restored, diffed, or written by an AI. Everything assigned is validated; bad input is ignored or clamped with a console warning.
- **ARIA grid keyboard model that survives recycling.** One tab stop, full arrow/Home/End/Page navigation including the header row, and the focused cell stays focused while its row is scrolled out of view, sorted or filtered.

- **Column menus and filter UI.** Every header has a menu (sort, filter, pin, hide, auto-size); there is a filter panel per column, an optional filter row, column reordering by drag or keyboard, and a column chooser (see [Column menu, filter UI and column chooser](#column-menu-filter-ui-and-column-chooser)).
- **Cell ranges, clipboard and export.** Spreadsheet-style range selection, copy and paste, and CSV and XLSX export that handle a million rows without freezing the page (see [Cell ranges, clipboard and export](#cell-ranges-clipboard-and-export)).

Cell editing, row grouping and aggregation, server-side rows and master/detail are not in it yet (see [Not yet supported](#not-yet-supported)).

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
| Rows displayed | `grid.rowCount` (after filtering); `grid.totalRowCount` (in `data`) |
| Row at display position | `grid.getRow(index)` → `{ rowId, data }`; ids of a range: `grid.getRowIds(start, end)`; position of an id: `grid.indexOfRow(rowId)` |
| Scroll a row into view | `grid.scrollToRow(index)`; a column: `grid.scrollToColumn(columnId)` |
| Focus a cell | `grid.focusCell(index, columnId)` (`index` -1 is the header row) |
| Wait until settled | `await grid.whenIdle()` — covers Worker sorting and filtering, rendering, and a scroll position you just set. Event form: `ae-grid-render`. |
| The scrolling element | `grid.scrollElement` (the same element as `::part(viewport)`), for both directions |
| Find a rendered cell | `grid.getCellElement(index, columnId)`, or query the open shadow root (see [Rendered DOM](#rendered-dom)) |
| Save and restore the view | `const saved = JSON.stringify(grid.view)` … `grid.view = JSON.parse(saved)` |
| Select cells | `grid.ranges = [{ startRow: 0, endRow: 9, startColumn: 'id', endColumn: 'total' }]`; read: `grid.ranges`; clear: `grid.ranges = []` |
| Copy the selected cells | `const { text, written } = await grid.copy()` (from a click handler); raw values: `grid.copy({ values: 'raw' })` |
| Paste text | `grid.paste(text)` fires `ae-grid-paste` with the typed changes and returns its detail; the grid does not change data |
| Export | `const blob = await grid.exportCsv()` / `await grid.exportXlsx()`; save as a file: `grid.exportCsv({ downloadFileName: 'orders.csv' })` |
| Which build is this | `AeGrid.version` is the package version. A build handed over as a tarball is made with `pnpm --filter @aetherui-kit/grid build`, then `pnpm pack` in `packages/grid`; the tarball is named `aetherui-kit-grid-<version>-<short commit>.tgz` after the commit it was built from (`git rev-parse --short HEAD`), and contains `dist/`, `README.md`, `LICENSE` and `package.json`. |

## Properties

| Property | Attribute | Type | Default | Notes |
| --- | --- | --- | --- | --- |
| `columns` | `columns` (JSON) | `AeGridColumn[]` | `[]` | See [Columns](#columns). At most 2,000 columns are used. |
| `data` | – | `object[]` or `{ columns, rowCount? }` | `[]` | Never copied or changed. Assign a new value to show changed data. |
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

Read-only properties: `rowCount`, `totalRowCount`, `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the static `AeGrid.version`.

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. There are no animations.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished and the DOM shows the current state, including a scroll position set just before the call. It does not resolve before the element has been connected to a document for the first time. |
| `getView(options?)` | `AeGridView` | Same as `view`. `getView({ selection: true })` adds `selection`, the selected row ids; `getView({ ranges: true })` adds `ranges`. |
| `getRow(rowIndex)` | `{ rowId, data } \| null` | Row at a position of the current view. For row-object data, `data` is your original object; for columnar data it is a new object with one key per field. |
| `getRowIds(start?, end?)` | `(string \| number)[]` | Ids of view rows `start` (inclusive, default 0) to `end` (exclusive, default `rowCount`). |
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
| `paste(text, options?)` | `AeGridPasteEventDetail \| null` | Parses `text` and fires `ae-grid-paste`, as Ctrl/⌘+V does; returns the event's detail, or `null` when there is nothing to paste or nowhere to paste it. The grid does not change data. See [Paste](#paste). |
| `exportCsv(options?)` | `Promise<Blob>` | The current view or the selected ranges as CSV. See [Export](#export). |
| `exportXlsx(options?)` | `Promise<Blob>` | The current view or the selected ranges as an XLSX workbook. See [Export](#export). |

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

`rowCount` defaults to the length of the shortest column. The grid reads your data and never copies or changes it, so mutating it in place is not noticed: assign `data` again (a new array, or the same object re-assigned) to refresh. With `rowId` set, selection and the active cell stay on the same rows across a `data` change; without it they stay on the same indices.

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

## Column menu, filter UI and column chooser

Every column header has a menu button (`::part(header-menu-button)`) and, while the column is filtered, a filter mark (`::part(filter-indicator)`). Everything these do goes through the same state as the properties and methods: the result is in `grid.sort`, `grid.filters` and `grid.view`, the usual events fire with `source: 'user'`, and nothing is stored anywhere else.

### Column menu

Open it with the button, a right click on the header, or from the keyboard on a header cell: Alt+ArrowDown, Shift+F10 or the ContextMenu key. Code can call `grid.openColumnMenu(columnId)`.

| Item | Effect |
| --- | --- |
| Sort ascending / Sort descending | Sorts by this column alone; if the column is already one of several sort keys, only its direction changes. Choosing the checked direction again clears it. |
| Clear sort | Removes the column from the sort. |
| Filter… | Opens the [filter panel](#filter-panel). |
| Clear filter | Removes the column's filter. |
| Pin left / Pin right / Unpin | Freezes the column at the inline-start or inline-end edge. |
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

Drag a header to move its column; a line shows where it will be placed and the unpinned columns scroll when the pointer nears their edge. From the keyboard, Ctrl+Shift+ArrowLeft/ArrowRight (⌘ on macOS) on a header cell moves the column one place and announces the new position. Both move a column only among the columns of its own region (left-pinned, unpinned or right-pinned); use the menu to change the region. `grid.moveColumn(columnId, toIndex)` moves to any position of `view.columnOrder`. Escape cancels a drag. Dragging needs a mouse or pen; on touch screens use the menu and the chooser.

### Column chooser

`grid.openColumnChooser()`, or "Choose columns…" in a column menu, opens a searchable list of all columns with a checkbox each. It is a `role="listbox"` with one tab stop: ArrowUp/ArrowDown, Home/End, PageUp/PageDown move, Space or Enter toggles, Ctrl+A toggles all; "Show all" applies to the search results. Only the options in view are rendered, so it stays usable with thousands of columns. The last visible column cannot be hidden.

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
}
```

Assigning `grid.view = saved` restores exactly that view; reading it back gives an equal object. Assignment replaces the whole view: a key that is left out returns to what the column definitions say (`grid.view = {}` resets everything). Use the `sort`, `filters` and `quickFilter` properties to change one aspect.

Columns are displayed as left-pinned, then unpinned, then right-pinned columns, each group in `columnOrder`.

`columnOrder`, `columnWidths`, `pinned` and `hidden` are what the column menu, dragging, the column chooser and `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns` and `resetColumns` change. The filter row setting (`filterRow`) is a property of the grid, not part of the view.

Validation: unknown column ids, entries of the wrong type and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut. A filter for a filterable column that cannot be understood is kept as `{ kind: 'invalid' }` and matches no rows (see [Filtering](#filtering)). Each problem is reported once with `console.warn`. Nothing in a view can execute code.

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

While a range is extended, the **active cell stays where it is and keeps DOM focus**: it is the corner the range grows from, and the next plain arrow key moves from it. The other corner is scrolled into view, and the size of the selection is announced ("3 rows by 2 columns selected"). Touch input scrolls and does not select ranges. `cell-selection="none"` turns the keyboard and pointer behaviour off; `ranges` can still be assigned, and copy, paste and export keep working.

Rules:

- A range is a rectangle of **positions**, like a spreadsheet selection: sorting or filtering changes which rows are inside it. When the view gets shorter the range is cut to the rows that exist, and it is dropped when it starts beyond them or when one of its corner columns is hidden or removed. Ranges assigned before the grid has rows are applied when the rows arrive.
- The checkbox column is never part of a range.
- Row selection and cell ranges are independent. A click with `selectionMode` set still selects rows as described under [Selection](#selection), and Ctrl/⌘+click only toggles a row. Shift+click extends both the row selection and the cell range; set `cell-selection="none"` if a grid should select rows only.
- Invalid input is ignored with one console warning each: entries that are not objects, row numbers that are not finite numbers, unknown column ids, more than 64 ranges.

Each range is drawn as one rectangle (`::part(range)`) over the rows, positioned from the row and column geometry rather than from rendered cells, so it is correct for a million rows and across pinned columns. Rendered cells inside a range have `aria-selected="true"`, the other rendered cells `aria-selected="false"`, and the host has `aria-multiselectable="true"`; without a range, cells carry no `aria-selected`.

### Copy

Ctrl/⌘+C, or `grid.copy()`, copies the selected ranges, or the active cell when there is no range.

- **`text/plain`**: tab-separated values, one line per row, lines separated by `\n`. Text is copied whole, also where the cell shows it cut at 2,000 characters. A value that contains a tab, a line break or a double quote is wrapped in double quotes with quotes doubled, as spreadsheets expect.
- **`text/html`**: the same cells as a `<table>`, for spreadsheets that prefer it. Cell text is escaped. Left out above 200,000 cells.
- Several ranges are copied one under the other, in the order they were made. Rows that are not data rows are skipped.

Options, for one call (`grid.copy(options)`) or as defaults for Ctrl/⌘+C (`grid.clipboardOptions = options`):

| Option | Default | Meaning |
| --- | --- | --- |
| `values` | `'formatted'` | `'formatted'`: the text shown in the cells. `'raw'`: unformatted values: numbers as digits (`-1234.5`), booleans as `true`/`false`, dates as ISO 8601, text as stored. |
| `headers` | `false` | Put the column headers in the first line. |
| `html` | `true` | Also write the `text/html` table. |
| `guardFormulas` | `false` | Prefix text cells that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`. |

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

Ctrl/⌘+V, or `grid.paste(text)`, reads tab-separated text (what spreadsheets put on the clipboard). **The grid never changes your data.** It fires a cancelable `ae-grid-paste` event that lists what should change, and you apply it:

```js
grid.addEventListener('ae-grid-paste', (event) => {
  const { changes, rejected, range } = event.detail;
  for (const { rowId, columnId, value } of changes) rowsById.get(rowId)[columnId] = value;
  grid.data = [...rows]; // assign again to show the new values
});
```

| `detail` member | Meaning |
| --- | --- |
| `changes` | `{ rowId, rowIndex, columnId, value, text }` per cell: `text` is what was pasted, `value` is the text parsed for the column's type |
| `rejected` | `{ rowId, rowIndex, columnId, text, reason }` for text that is not a value of the column's type (`'not-a-number'`, `'not-a-date'`, `'not-a-boolean'`); such cells are not in `changes` |
| `range` | The rectangle the paste covers, as a range |
| `truncated` | `true` when cells were left out because of the limit |
| `source` | `'user'` for Ctrl/⌘+V, `'api'` for `paste()` |

- **Where**: at the top left cell of the current range, or at the active cell when there is no range. Columns are taken in display order; the block is cut at the last row and column.
- **Fill**: when the selection is a whole multiple of the pasted block in a direction, the block is repeated to fill it (one value fills the whole selection; a 2-row block fills a 6-row selection three times). Otherwise the block is pasted once from the top left cell.
- **Parsing by column type**, with the grid's `locale`: numbers accept the locale's decimal and grouping characters and digits, plain notation (`1234.5`, `1e3`), currency symbols, `%` (divides by 100) and accounting negatives `(5)`; dates accept ISO 8601, the locale's numeric order (`3/5/2024`, `5.3.2024`) and month names `Date` understands, and are returned in the representation the cell already has (ISO text, epoch milliseconds, or a `Date`); booleans accept `true/false`, `yes/no`, `y/n`, `1/0`, `on/off` and the column's `trueText`/`falseText`. Empty text gives `null` for these types. Text columns get the text unchanged.
- **Format**: fields are separated by tabs and may be quoted with `"` (then they may contain tabs, line breaks and doubled quotes). Text without tabs is split at commas only when it uses quoted fields (`"Doe, Jane",42`); plain text with commas is one cell. `paste(text, { delimiter: ',' })` (or `';'`, `'\t'`) forces a separator.
- **Limits**: at most 200,000 cells per paste and 16 million characters of text; beyond that `truncated` is `true` and the cut is announced.
- Calling `preventDefault()` on the event stops what follows it: the pasted rectangle does not become the selected range.
- Only `text/plain` is read from the clipboard. Paste into an `<input>` inside the grid is left to the input.

### Export

```js
const csv = await grid.exportCsv(); // Blob, text/csv
const xlsx = await grid.exportXlsx({ sheetName: 'Orders' }); // Blob, .xlsx
await grid.exportCsv({ scope: 'range', bom: true, downloadFileName: 'selection.csv' });
```

Both methods wait for pending sorting and filtering, then write **the current view**: the filtered rows in sorted order, the visible columns in display order, with a header row. They return a `Promise<Blob>` and fire `ae-grid-export` (`{ format, rowCount, columnCount, size, truncated }`) when done. The work runs in slices of about 10 ms, so the page keeps responding; `ae-grid-export-progress` (`{ operation, rowsDone, rowCount }`) fires about ten times a second. A million rows take seconds rather than minutes; how many depends on the data, the format and the machine.

Options common to both (plain data except `signal`):

| Option | Default | Meaning |
| --- | --- | --- |
| `scope` | `'view'` | `'view'`: every row of the view. `'range'`: the selected ranges, one under the other (the active cell when there is none); the header row comes from the first range. |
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

## Keyboard

The grid is a single tab stop: the active cell has `tabindex="0"`, every other cell `-1`, and DOM focus is on the cell itself. The active row is kept in the DOM while it is scrolled out of the window, so focus is never lost; the next key continues from that cell and scrolls it back into view.

| Key | Action |
| --- | --- |
| Arrow keys | Move one cell. ArrowUp from the first row enters the header row; ArrowDown from a header enters the first row. |
| Home / End | First / last cell of the row |
| Ctrl+Home / Ctrl+End | First cell of the first row / last cell of the last row |
| PageUp / PageDown | Move by one page of rows |
| Enter or Space on a header | Cycle the column's sort; with Shift (or Ctrl/⌘) add it as a further sort key |
| Alt+ArrowRight / Alt+ArrowLeft on a header | Resize the column by 16 px |
| Alt+ArrowDown, Shift+F10 or ContextMenu on a header | Open the [column menu](#column-menu) |
| F2 on a header | Move into the column's filter: the filter row control, or the filter panel |
| Ctrl/⌘+Shift+ArrowLeft / ArrowRight on a header | Move the column one place within its pinned region |
| Escape in a menu, panel or filter control | Close it and return to the header cell |
| Space | Toggle selection of the row (when selection is enabled) |
| Shift+Space | Select the range from the last toggled row (`multiple`) |
| Ctrl/⌘+A | Select all cells as a range; with `multiple` row selection also all rows |
| Shift+Arrow keys, Shift+Home/End, Shift+PageUp/PageDown | Extend a cell range from the active cell (add Ctrl/⌘ to go to the edge) |
| Escape | Clear the cell ranges |
| Ctrl/⌘+C | Copy the ranges, or the active cell |
| Ctrl/⌘+V | Paste at the range or the active cell (fires `ae-grid-paste`) |
| Space or Enter on the header checkbox cell | Select or clear all rows (`multiple`) |
| Tab / Shift+Tab | Leave the grid |

The range keys are described under [Cell ranges](#cell-ranges); with `cell-selection="none"` the grid leaves Shift+Arrow alone. In right-to-left layouts ArrowLeft and ArrowRight follow the visual direction, and pinned `left`/`right` mean inline start/end.

When focus enters the grid (Tab, or `grid.focus()`), the active cell is scrolled into view.

Pointer: pressing a cell makes it active and focuses it; dragging across cells selects a range; clicking a header sorts; dragging the handle at the end of a header resizes the column; dragging a header moves the column; the button in a header (or a right click on it) opens the column menu.

## Events

All events bubble and are composed. They report every effective change; `detail.source` is `'user'` for interaction and `'api'` for properties and methods, so a controlled wrapper can ignore its own writes. Assigning a value equal to the current one fires nothing.

| Event | `detail` | When |
| --- | --- | --- |
| `ae-grid-sort` | `{ sort, rowCount, source }` | The sort changed and has been applied. |
| `ae-grid-filter` | `{ filters, quickFilter, rowCount, totalRowCount, source }` | Filters or the quick filter changed and have been applied. |
| `ae-grid-select` | `{ rowId, selected, selectedCount, source }` | The selection changed. `rowId` is `null` for changes of several rows; read `selectedRowIds` for the list. |
| `ae-grid-cell-focus` | `{ rowIndex, rowId, columnId, columnIndex, value }` | The active cell changed. `rowIndex` `-1` (with `rowId` `null`, `value` `undefined`) is the header row; `columnIndex` is one-based. |
| `ae-grid-cell-click` | `{ rowIndex, rowId, columnId, value }` | A body cell was clicked. |
| `ae-grid-column-resize` | `{ columnId, width, source }` | A column was resized: once at the end of a drag, per keyboard step or `setColumnWidth` call, and once per column that auto-sizing changed. |
| `ae-grid-column-move` | `{ columnId, fromIndex, toIndex, columnOrder, source }` | A column moved. Indices are positions in `view.columnOrder`. |
| `ae-grid-column-visibility` | `{ columnId, visible, hidden, source }` | A column was shown or hidden; `hidden` lists all hidden ids. One event per column. |
| `ae-grid-column-pin` | `{ columnId, pin, pinned, source }` | A column was pinned (`'left'`, `'right'`) or unpinned (`null`); `pinned` is `{ left, right }`. |
| `ae-grid-view-change` | `{ view, reason, source }` | Any part of `view` changed. `reason` is `'sort'`, `'filter'`, `'column-resize'`, `'column-state'` (order, visibility, pins, auto-size, reset) or `'view'` (assignment of `view`). |
| `ae-grid-render` | `{ firstRow, lastRow, rowCount }` | The rendered window or its content changed (`firstRow`/`lastRow` are `-1` with no rows). Fires often while scrolling. |
| `ae-grid-range-change` | `{ ranges, cellCount, source }` | The cell ranges changed. Fires for every cell a drag crosses. `source` is `'api'` also when a new view or layout cut or dropped a range. |
| `ae-grid-copy` | `{ rowCount, columnCount, cellCount, written, truncated, source }` | A copy finished. `written` is `false` when the browser refused the clipboard. |
| `ae-grid-paste` | `{ changes, rejected, range, truncated, source }` | Text was pasted. **Cancelable.** The grid does not apply the changes. |
| `ae-grid-export` | `{ format, rowCount, columnCount, size, truncated }` | `exportCsv()` or `exportXlsx()` finished. |
| `ae-grid-export-progress` | `{ operation, rowsDone, rowCount }` | Progress of an export or a large copy (`operation` is `'csv'`, `'xlsx'` or `'copy'`), about ten times a second. |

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
         │  └─ [part="cell"]    role="gridcell" aria-colindex data-column-id (aria-selected while a cell range exists)
         └─ [part="range"]      one per cell range, aria-hidden, drawn over the rows
```

- A row's position in the view is `aria-rowindex - 2` (the header row is 1). `data-row-id` is the row's id.
- A cell's column is `data-column-id`; `aria-colindex` is its one-based position among visible columns.
- Elements are recycled and positioned with transforms, so DOM order is not visual order; use the indices.
- With more than 8,000,000 px of rows (250,000 rows at the default height) the scroll height is capped and scrolling is scaled: wheel, touch and keyboard still move by exact pixels, while a position you give the scroll element yourself (`scrollElement.scrollTop = …`, `scrollTo`, dragging the scrollbar) maps proportionally: `0` shows the first row, the maximum (`scrollHeight - clientHeight`, or anything larger) shows the last row, and a position in between shows the row at the same share of the view. The grid never changes a scroll position you assigned, and it renders the rows for it in the same animation frame when it is assigned inside `requestAnimationFrame` during scrolling. Use `scrollToRow` to reach an exact row, not `scrollTop` arithmetic.
- A header cell also contains its controls: `[part="filter-indicator"]`, `[part="header-menu-button"]` (`role="button"`) and, with `filterRow`, `[part="filter-cell"]` holding a `[part="filter-input"]` or `[part="filter-summary"]`. The header cell is named by its text through `aria-label` and has `aria-haspopup="menu"`.
- A popup (`[part~="popup"]`: column menu, filter panel, column chooser) is a child of a header cell in the shadow root, because `role="grid"` may only own rows; it is drawn in the browser's top layer (`popover`), so it is not clipped by the grid and flips to stay inside the window. While one is open, `textContent` of that header cell includes the popup's text; with `filterRow` it also includes the option labels of a boolean column's select and the text of a summary button. Read `[part="header-label"]` for the header text alone.
- Sort and filter results are announced through one visually hidden `aria-live="polite"` element appended to `document.body` (`[data-ae-grid-announcer]`), because a live region is not a valid child of `role="grid"`.

## Slots

| Slot | Shown | Default content |
| --- | --- | --- |
| `empty` | when the view has no rows and the grid is not loading | `No rows to show` |
| `loading` | while `loading` is set | `Loading…` |

## CSS parts

`base`, `viewport`, `header`, `header-row`, `header-cell`, `header-label`, `sort-indicator`, `resize-handle`, `body`, `row`, `cell`, `checkbox`, `empty`, `loading`, `range`.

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

Row backgrounds must be opaque, because pinned cells take their background from the row.

Density: set `row-height` and, if wanted, `--ae-grid-cell-padding-x` and `--ae-grid-font-size`.

```html
<ae-grid row-height="24" style="--ae-grid-cell-padding-x: 0.5rem; --ae-grid-font-size: 0.75rem"></ae-grid>
```

## Performance notes

- Sorting and filtering run on the main thread below 50,000 rows and in a Worker from there on. The Worker is created from an inline Blob; if that is not possible (for example a Content Security Policy without `worker-src blob:`) or the Worker fails, the grid warns once and does the work on the main thread.
- The first sort or filter on a column extracts that column's values once and sends them to the Worker; later operations on the same column reuse them. The hand-over is done in slices of about 16 ms with a pause for input and painting in between, so a million strings do not block the page.
- Sorting is a stable radix sort over numeric keys; text is first reduced to collation ranks, so the collator runs once per distinct string, and it runs on strings that are already in code-unit order, which saves most of its comparisons. Ranks are kept per column and collation, so reversing a sort or sorting again is immediate.
- Text filters and the quick filter decide once per distinct value for columns with repeated values. The quick filter does not look at columns whose text cannot contain a word (a letter in a number, say), searches the numbers and dates of a column as one text, and stops at the first column that contains the word.
- Number columns containing integers beyond 2^53 are ranked exactly on the main thread before sorting; an exact number filter on such a column is evaluated on the main thread (in slices when it runs for the Worker).

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridRange`, `AeGridResolvedRange`, `AeGridCopyOptions`, `AeGridCopyResult`, `AeGridPasteChange`, `AeGridPasteRejection`, `AeGridPasteOptions`, `AeGridExportOptions`, `AeGridCsvExportOptions`, `AeGridXlsxExportOptions`, and one `…EventDetail` type per event.

## Not yet supported

Cell editing (paste reports the changes but does not apply them; there is no cut, delete or fill handle), row grouping, aggregation, tree data and pivoting, column groups (multi-row headers), server-side or infinite row sources, master/detail, variable row heights, and custom cell renderers. The internals are laid out for these; see `INTERNALS.md` in the repository.

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
