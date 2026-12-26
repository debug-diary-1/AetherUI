# @aetherui-kit/grid

`<ae-grid>` is a data grid built as one framework-agnostic web component on Lit.

- **Windowed in both directions.** Only the visible rows and columns are in the DOM, as plain recycled elements in one shadow root. One million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling.
- **Index-based row model.** Sorting and filtering produce index arrays over your rows and never copy or change them. From 50,000 rows the work runs in a Worker, so the page stays responsive.
- **The whole description is JSON.** Columns, formats, filters, sort and the complete view state are plain data with no callbacks, so a view can be saved, restored, diffed, or written by an AI. Everything assigned is validated; bad input is ignored or clamped with a console warning.
- **ARIA grid keyboard model that survives recycling.** One tab stop, full arrow/Home/End/Page navigation including the header row, and the focused cell stays focused while its row is scrolled out of view, sorted or filtered.

- **Grouping and aggregation as data.** Group rows by one or more columns, with exact sums, averages and other aggregates per group and a grand-total row; one million rows grouped into hundreds of thousands of groups stay usable. See [Grouping and aggregation](#grouping-and-aggregation).
- **Tree data.** Rows that name their parent row are shown as an expandable hierarchy with the same keyboard model. See [Tree data](#tree-data).

Cell editing, range selection and clipboard, export, column menus, server-side rows and master/detail are not in it yet (see [Not yet supported](#not-yet-supported)).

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
| Save and restore the view | `const saved = JSON.stringify(grid.view)` … `grid.view = JSON.parse(saved)` |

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
| `group` | – | `AeGridGroupItem[]` | `[]` | Group levels, outermost first. See [Grouping and aggregation](#grouping-and-aggregation). |
| `grandTotal` | `grand-total` | `boolean` | `false` | Adds a last row with the aggregates of all filtered rows. |
| `tree` | – | `{ parentField: string } \| null` | `null` | Shows rows as a hierarchy. See [Tree data](#tree-data). |

Read-only properties: `rowCount` (rows on display), `filteredRowCount` (data rows that pass the filters, displayed or inside collapsed groups), `totalRowCount`, `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the static `AeGrid.version`.

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. There are no animations.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished and the DOM shows the current state, including a scroll position set just before the call. It does not resolve before the element has been connected to a document for the first time. |
| `getView(options?)` | `AeGridView` | Same as `view`. `getView({ selection: true })` adds `selection`, the selected row ids. |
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
| `selectAll()` | `void` | Selects every row of the current view (`selectionMode="multiple"`). |
| `clearSelection()` | `void` | Deselects every row. |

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

### Value types

- **text**: strings. Numbers and booleans are shown and compared as their text. `null`, `undefined` and `''` are empty.
- **number**: numbers, or numeric strings. Integers beyond 2^53 are displayed and sorted exactly when given as `BigInt` values, as a `BigInt64Array`/`BigUint64Array` column, or as decimal strings of 16 or more digits. (Number *filters* compare such values as doubles.) `null`, `undefined`, `''` and `NaN` are empty.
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
| `'number'` | `equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`, `blank`, `notBlank` | `value: number`; `valueTo: number` for `between` (inclusive) |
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

The quick filter compares the same text: `grid.quickFilter = 'ada 2024'` keeps rows where both words occur somewhere in the row.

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

Aggregates are shown through the column's `format`; `count` and `countDistinct` are shown as plain integers.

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
  // group: [{ column: 'country' }]                              only while rows are grouped
  // expansion: { default: 'collapsed', toggled: [['Norway']] }  only when some group is open
  // grandTotal: true                                            only when the total row is on
}
```

The three grouping keys are left out of the view while they have their default values, and a view without them restores "not grouped".

Assigning `grid.view = saved` restores exactly that view; reading it back gives an equal object. Assignment replaces the whole view: a key that is left out returns to what the column definitions say (`grid.view = {}` resets everything). Use the `sort`, `filters` and `quickFilter` properties to change one aspect.

Columns are displayed as left-pinned, then unpinned, then right-pinned columns, each group in `columnOrder`.

Validation: unknown column ids, entries of the wrong type, unknown operators and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut; at most 8 group levels and 2,000 toggled groups are used, and key paths that are not arrays of strings, finite numbers, booleans or `null` are dropped. Each problem is reported once with `console.warn`. Nothing in a view can execute code.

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
| Space | Toggle selection of the row (when selection is enabled) |
| Shift+Space | Select the range from the last toggled row (`multiple`) |
| Ctrl/⌘+A | Select all rows (`multiple`) |
| Space or Enter on the header checkbox cell | Select or clear all rows (`multiple`) |
| ArrowRight on a group row | Expand the group; when it is expanded, move to its first child row |
| ArrowLeft on a group row | Collapse the group; when it is collapsed, move to its parent group row |
| Enter or Space on a group row | Expand or collapse the group |
| ArrowLeft on the first cell of a row inside a group | Move to the row's group row |
| ArrowRight on the tree cell of a closed tree row | Expand the row (otherwise it moves one cell, as usual) |
| ArrowLeft on the tree cell of a tree row | Collapse the row; when it is closed or has no children and the cell is the first, move to the parent row |
| Enter on the tree cell of a tree row with children | Expand or collapse the row (also Space when selection is off) |
| Tab / Shift+Tab | Leave the grid |

Shift+Arrow is reserved for range selection and does nothing yet. In right-to-left layouts ArrowLeft and ArrowRight follow the visual direction (ArrowLeft expands a group), and pinned `left`/`right` mean inline start/end.

A group row and the total row are one cell that spans all columns; ArrowUp/ArrowDown, Home/End, PageUp/PageDown and Ctrl+Home/Ctrl+End move through them like through any other row. When a group closes over the focused row, focus moves to that group row.

When focus enters the grid (Tab, or `grid.focus()`), the active cell is scrolled into view.

Pointer: pressing a cell makes it active and focuses it; clicking a header sorts; dragging the handle at the end of a header resizes the column.

## Events

All events bubble and are composed. They report every effective change; `detail.source` is `'user'` for interaction and `'api'` for properties and methods, so a controlled wrapper can ignore its own writes. Assigning a value equal to the current one fires nothing.

| Event | `detail` | When |
| --- | --- | --- |
| `ae-grid-sort` | `{ sort, rowCount, source }` | The sort changed and has been applied. `rowCount` is the number of filtered data rows. |
| `ae-grid-filter` | `{ filters, quickFilter, rowCount, totalRowCount, source }` | Filters or the quick filter changed and have been applied. `rowCount` is the number of data rows that pass (`filteredRowCount`). |
| `ae-grid-select` | `{ rowId, selected, selectedCount, source }` | The selection changed. `rowId` is `null` for changes of several rows; read `selectedRowIds` for the list. |
| `ae-grid-cell-focus` | `{ rowIndex, rowId, columnId, columnIndex, value }` | The active cell changed. `rowIndex` `-1` (with `rowId` `null`, `value` `undefined`) is the header row; `columnIndex` is one-based. |
| `ae-grid-cell-click` | `{ rowIndex, rowId, columnId, value }` | A body cell was clicked. |
| `ae-grid-column-resize` | `{ columnId, width, source }` | A column was resized: once at the end of a drag, and per keyboard step or `setColumnWidth` call. |
| `ae-grid-view-change` | `{ view, reason, source }` | Any part of `view` changed. `reason` is `'sort'`, `'filter'`, `'column-resize'`, `'group'` (`group` or `grandTotal`), `'expand'` or `'view'` (assignment of `view`). |
| `ae-grid-group` | `{ group, rowCount, source }` | The group levels changed and have been applied. `rowCount` is the number of rows on display. |
| `ae-grid-expand` | `{ rowIndex, path, expanded, rowCount, source }` | A group was expanded or collapsed (`rowIndex`: its display position, `path`: its key path), or all groups were (`rowIndex` `-1`, `path` `null`). `rowCount` is the number of rows on display afterwards. |
| `ae-grid-render` | `{ firstRow, lastRow, rowCount }` | The rendered window or its content changed (`firstRow`/`lastRow` are `-1` with no rows). Fires often while scrolling. |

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
         └─ [part="row"]        role="row" aria-rowindex aria-selected data-row-id
            └─ [part="cell"]    role="gridcell" aria-colindex data-column-id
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
- A row's position in the view is `aria-rowindex - 2` (the header row is 1). `data-row-id` is the row's id.
- A cell's column is `data-column-id`; `aria-colindex` is its one-based position among visible columns.
- Elements are recycled and positioned with transforms, so DOM order is not visual order; use the indices.
- With more than 8,000,000 px of rows (250,000 rows at the default height) the scroll height is capped and scrolling is scaled: wheel, touch and keyboard still move by exact pixels, a jump of the scrollbar maps proportionally. Use `scrollToRow` to reach an exact row, not `scrollTop` arithmetic.
- Sort and filter results are announced through one visually hidden `aria-live="polite"` element appended to `document.body` (`[data-ae-grid-announcer]`), because a live region is not a valid child of `role="grid"`.

## Slots

| Slot | Shown | Default content |
| --- | --- | --- |
| `empty` | when the view has no rows and the grid is not loading | `No rows to show` |
| `loading` | while `loading` is set | `Loading…` |

## CSS parts

`base`, `viewport`, `header`, `header-row`, `header-cell`, `header-label`, `sort-indicator`, `resize-handle`, `body`, `row`, `cell`, `checkbox`, `empty`, `loading`, and for grouping `group-row`, `total-row` (both in addition to `row`), `group-lead`, `group-toggle`, `group-label`, `group-count`, `group-value`.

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
| `--ae-grid-group-row-bg`, `--ae-grid-group-row-fg`, `--ae-grid-group-font-weight` | Group rows (weight also applies to the total row) |
| `--ae-grid-group-indent` | Indentation per group level (default `1.25rem`) |
| `--ae-grid-group-count-fg` | Row count on group rows |
| `--ae-grid-total-row-bg` | Grand-total row |

Row backgrounds must be opaque, because pinned cells take their background from the row.

Density: set `row-height` and, if wanted, `--ae-grid-cell-padding-x` and `--ae-grid-font-size`.

```html
<ae-grid row-height="24" style="--ae-grid-cell-padding-x: 0.5rem; --ae-grid-font-size: 0.75rem"></ae-grid>
```

## Performance notes

- Sorting and filtering run on the main thread below 50,000 rows and in a Worker from there on. The Worker is created from an inline Blob; if that is not possible (for example a Content Security Policy without `worker-src blob:`) or the Worker fails, the grid warns once and does the work on the main thread.
- The first sort or filter on a column extracts that column's values once and sends them to the Worker; later operations on the same column reuse them.
- Sorting is a stable radix sort over numeric keys; text is first reduced to collation ranks, so the collator runs once per distinct string.
- Number columns containing integers beyond 2^53 are ranked exactly on the main thread before sorting.
- Grouping and aggregation run in the same place as sorting (the Worker from 50,000 rows). The result comes back as typed arrays describing the group tree, so hundreds of thousands of groups cost a few megabytes, not objects. Expanding or collapsing costs one step per visible group and no work per data row; the DOM stays at the visible rows.
- Every aggregate of every group is computed from the group's own rows, so each group level costs one more pass over the rows per aggregated column.
- Tree data: parents are resolved once per `data` (a lookup by id for every row), then each sort or filter lays the rows out again in the Worker. With `rowId` set and a million rows, the lookup of a row by id for `setGroupExpanded` and for restoring `view.expansion` builds an id index on first use.

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridAggregate`, `AeGridGroupItem`, `AeGridGroupKey`, `AeGridExpansion`, `AeGridGroupInfo`, `AeGridRowInfo`, `AeGridTree`, `AeGridTreeInfo`, and one `…EventDetail` type per event.

## Not yet supported

Cell editing, cell range selection and clipboard, pivoting, tree data from a path field and aggregates rolled up a tree, a pinned (always visible) total row, export, column menus and filter UI, column reordering by drag, server-side or infinite row sources, master/detail, variable row heights, and custom cell renderers. The internals are laid out for these; see `INTERNALS.md` in the repository.

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
