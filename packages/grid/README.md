# @aetherui-kit/grid

`<ae-grid>` is a data grid built as one framework-agnostic web component on Lit.

- **Windowed in both directions.** Only the visible rows and columns are in the DOM, as plain recycled elements in one shadow root. One million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling.
- **Index-based row model.** Sorting and filtering produce index arrays over your rows and never copy or change them. From 50,000 rows the work runs in a Worker, so the page stays responsive.
- **The whole description is JSON.** Columns, formats, filters, sort and the complete view state are plain data with no callbacks, so a view can be saved, restored, diffed, or written by an AI. Everything assigned is validated; bad input is ignored or clamped with a console warning.
- **ARIA grid keyboard model that survives recycling.** One tab stop, full arrow/Home/End/Page navigation including the header row, and the focused cell stays focused while its row is scrolled out of view, sorted or filtered.

This is the foundation release, with in-place cell editing (see [Editing](#editing)). Range selection and clipboard, row grouping and aggregation, export, column menus, server-side rows and master/detail are not in it yet (see [Not yet supported](#not-yet-supported)).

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
| Rows displayed | `grid.rowCount` (after filtering); `grid.totalRowCount` (in `data`) |
| Row at display position | `grid.getRow(index)` → `{ rowId, data }`; ids of a range: `grid.getRowIds(start, end)`; position of an id: `grid.indexOfRow(rowId)` |
| Scroll a row into view | `grid.scrollToRow(index)`; a column: `grid.scrollToColumn(columnId)` |
| Focus a cell | `grid.focusCell(index, columnId)` (`index` -1 is the header row) |
| Wait until settled | `await grid.whenIdle()` — covers Worker sorting and filtering, rendering, and a scroll position you just set. Event form: `ae-grid-render`. |
| The scrolling element | `grid.scrollElement` (the same element as `::part(viewport)`), for both directions |
| Find a rendered cell | `grid.getCellElement(index, columnId)`, or query the open shadow root (see [Rendered DOM](#rendered-dom)) |
| Let users edit | `editable: true` on a column, then listen for `ae-grid-cell-edit`, or set `grid.editMode = 'apply'` (see [Editing](#editing)) |
| Change cells from code | `grid.applyEdits([{ rowId, columnId, value }])`; revert with `grid.undo()`, repeat with `grid.redo()` |
| Open or close the editor | `grid.startEditing(index, columnId)`; `grid.stopEditing()` commits, `grid.stopEditing(true)` discards |
| Save and restore the view | `const saved = JSON.stringify(grid.view)` … `grid.view = JSON.parse(saved)` |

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
| `editMode` | `edit-mode` | `'request' \| 'apply'` | `'request'` | Who writes a committed edit: you (`request`) or the grid (`apply`). See [Who writes the data](#who-writes-the-data). |
| `readOnlyField` | `read-only-field` | `string` | `''` | Field holding a boolean per row; rows where it is `true` cannot be edited. See [Read-only cells](#read-only-cells). |

Read-only properties: `rowCount`, `totalRowCount`, `selectedCount`, `activeCell` (`{ rowIndex, rowId, columnId }` or `null`), `scrollElement`, and the static `AeGrid.version`.

Give the grid an accessible name with `aria-label` or `aria-labelledby` on the host. The host carries `role="grid"`, `aria-rowcount`, `aria-colcount`, `aria-multiselectable` and `aria-busy`.

Options that affect rendering: `rowHeight` (default 32) and `headerHeight` (default 36). Overscan is fixed at 4 rows above and below and 2 columns on each side. There are no animations.

## Methods

| Method | Returns | Description |
| --- | --- | --- |
| `whenIdle()` | `Promise<void>` | Resolves when pending sorting, filtering (including Worker runs) and rendering are finished and the DOM shows the current state, including a scroll position set just before the call. It does not resolve before the element has been connected to a document for the first time. |
| `getView(options?)` | `AeGridView` | Same as `view`. `getView({ selection: true })` adds `selection`, the selected row ids. |
| `getRow(rowIndex)` | `{ rowId, data } \| null` | Row at a position of the current view. For row-object data, `data` is your original object; for columnar data it is a new object with one key per field. |
| `getRowIds(start?, end?)` | `(string \| number)[]` | Ids of view rows `start` (inclusive, default 0) to `end` (exclusive, default `rowCount`). |
| `indexOfRow(rowId)` | `number` | Position of a row in the current view, or `-1` if it is filtered out or unknown. |
| `scrollToRow(rowIndex)` | `void` | Scrolls the minimum distance that makes the row fully visible. Renders synchronously. |
| `scrollToColumn(columnId)` | `void` | Scrolls the column into view. |
| `focusCell(rowIndex, columnId)` | `void` | Makes the cell active, scrolls it into view and focuses it. `rowIndex` `-1` is the header row. |
| `focus(options?)` | `void` | Scrolls the active cell into view and focuses it. |
| `getCellElement(rowIndex, columnId)` | `HTMLElement \| null` | The rendered cell, or `null` when it is outside the rendered window. |
| `setColumnWidth(columnId, width)` | `void` | Sets a width in CSS pixels, clamped to the column's limits. |
| `selectAll()` | `void` | Selects every row of the current view (`selectionMode="multiple"`). |
| `clearSelection()` | `void` | Deselects every row. |
| `applyEdits(edits)` | `{ applied, rejected }` | Writes `[{ rowId, columnId, value }, …]` into `data` in place, as one undo step. See [Changing cells from code](#changing-cells-from-code). |
| `undo()` / `redo()` | `boolean` | Reverts / repeats the latest write the grid made. `false` when there is nothing to undo or redo. |
| `startEditing(rowIndex, columnId)` | `boolean` | Opens the editor on a cell of the current view, as Enter does. `false` when the cell cannot be edited, or an open editor holds an invalid value. |
| `stopEditing(cancel?)` | `boolean` | Closes the open editor: commits its value, or discards it with `true`. `false` when the value is invalid and the editor stays open. |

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
| `editable` | `boolean` | `false` | `true`: users can edit the column's cells. See [Editing](#editing). |
| `editor` | object | an editor for `type` | The control and its validation rules, see [Editors](#editors). |
| `readOnlyField` | `string` | – | Field holding a boolean per row; where it is `true`, this column's cell is read-only. |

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

Validation: unknown column ids, entries of the wrong type, unknown operators and non-sortable or non-filterable columns are dropped; widths are clamped to the column's limits; long strings and lists are cut. Each problem is reported once with `console.warn`. Nothing in a view can execute code.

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

- `editMode="request"` (default): the grid writes nothing. The cell keeps showing your data. Apply the change yourself: call `grid.applyEdits([{ rowId, columnId, value: newValue }])`, or update your data and assign `data` again. When the listener assigns `data`, the grid waits until it has sorted and filtered the new data, finds the edited row again by its id, keeps the focus on it, and only then makes the move that belongs to the key (Enter: the row below; Tab: the next editable cell); `await grid.whenIdle()` covers it. Set `rowId` for this, since without it a row is identified by its index in `data`.
- `editMode="apply"`: unless you call `preventDefault()`, the grid writes `newValue` into `data` in place, exactly as `applyEdits()` would.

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

### Undo and redo

Ctrl/⌘+Z on a cell, or `grid.undo()`, reverts the latest write the grid made: one committed edit in `apply` mode, or one whole `applyEdits()` call. Ctrl/⌘+Y, Ctrl/⌘+Shift+Z or `grid.redo()` repeats it. Each cell about to change dispatches a cancelable `ae-grid-cell-edit` with `source: 'undo'` or `'redo'` (`oldValue` is the current value); cells whose event is canceled are left alone. With the keyboard, focus moves to the first changed cell when it is in the view, and the result is announced.

The history holds the last 100 steps and at most 200,000 cell changes. It is cleared when `data` or `rowId` is assigned, and a new write clears what could be redone. In `request` mode, edits you apply with `applyEdits()` from the event listener are undoable in the same way; the listener is called again for the undo, and its `applyEdits()` call is then recognized as part of that undo. Inside an open editor, Ctrl+Z is the text field's own undo.

### After an edit: sorting and filtering

Right after a write, the grid brings its sort and filter keys up to date for the written cells (also the copies its Worker holds), in time proportional to the number of cells. If the current sort, a column filter or the quick filter reads the edited column, the view is recomputed immediately: the row moves to its sorted position, or leaves the view when it no longer passes the filters. Below 50,000 rows that happens in the grid's next update (a microtask later), above when the Worker answers; `await grid.whenIdle()` covers both. The active cell stays on its row. An editor that is open on that row (after Tab) moves with it and is scrolled into view; if the row leaves the view, that editor closes without committing and says so.

Edits to columns the view does not read recompute nothing. `grid.view` is not changed by editing.

### Read-only cells

A cell can be edited by the user when all of these hold: its column has `editable: true`; the row's `readOnlyField` value (the grid property) is not `true`; the row's value of the column's own `readOnlyField` is not `true`; and the column's field is not the `rowId` field. `true`, `1` and `'true'` count as true.

```js
grid.readOnlyField = 'locked';                       // rows with locked: true are read-only
{ id: 'price', editable: true, readOnlyField: 'priceFixed' } // one cell per row
```

In a grid with at least one visible editable column, every data cell that cannot be edited has `aria-readonly="true"`, as the ARIA grid pattern asks; editable cells have no `aria-readonly`. A grid without editable columns has none at all.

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
| Enter, F2, a printable key or Backspace on an editable cell | Open the editor (see [Editing](#starting-committing-cancelling)) |
| Ctrl/⌘+Z; Ctrl/⌘+Y or Ctrl/⌘+Shift+Z | Undo; redo writes the grid made |
| Tab / Shift+Tab | Leave the grid (inside an editor: commit and edit the next / previous editable cell) |

Shift+Arrow is reserved for range selection and does nothing yet. In right-to-left layouts ArrowLeft and ArrowRight follow the visual direction, and pinned `left`/`right` mean inline start/end.

When focus enters the grid (Tab, or `grid.focus()`), the active cell is scrolled into view.

Pointer: pressing a cell makes it active and focuses it; clicking a header sorts; dragging the handle at the end of a header resizes the column; double-clicking an editable cell opens its editor.

Starting an edit by composing text with an input method on a cell is not supported; open the editor with Enter or F2 first.

## Events

All events bubble and are composed. They report every effective change; `detail.source` is `'user'` for interaction and `'api'` for properties and methods, so a controlled wrapper can ignore its own writes. Assigning a value equal to the current one fires nothing.

| Event | `detail` | When |
| --- | --- | --- |
| `ae-grid-sort` | `{ sort, rowCount, source }` | The sort changed and has been applied. |
| `ae-grid-filter` | `{ filters, quickFilter, rowCount, totalRowCount, source }` | Filters or the quick filter changed and have been applied. |
| `ae-grid-select` | `{ rowId, selected, selectedCount, source }` | The selection changed. `rowId` is `null` for changes of several rows; read `selectedRowIds` for the list. |
| `ae-grid-cell-focus` | `{ rowIndex, rowId, columnId, columnIndex, value }` | The active cell changed. `rowIndex` `-1` (with `rowId` `null`, `value` `undefined`) is the header row; `columnIndex` is one-based. |
| `ae-grid-cell-click` | `{ rowIndex, rowId, columnId, value }` | A body cell was clicked. |
| `ae-grid-column-resize` | `{ columnId, width, source }` | A column was resized: once at the end of a drag, and per keyboard step or `setColumnWidth` call. |
| `ae-grid-view-change` | `{ view, reason, source }` | Any part of `view` changed. `reason` is `'sort'`, `'filter'`, `'column-resize'` or `'view'` (assignment of `view`). |
| `ae-grid-render` | `{ firstRow, lastRow, rowCount }` | The rendered window or its content changed (`firstRow`/`lastRow` are `-1` with no rows). Fires often while scrolling. |
| `ae-grid-cell-edit` | `{ rowId, rowIndex, columnId, oldValue, newValue, source }` | A cell value is about to change: an editor was committed (`source: 'user'`), or a write is being undone or redone (`'undo'`, `'redo'`). Cancelable; see [Who writes the data](#who-writes-the-data). `rowIndex` is the row's position in the view, `-1` when it is filtered out. `applyEdits()` does not fire it. |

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
            └─ [part="cell"]    role="gridcell" aria-colindex data-column-id aria-readonly
               └─ [part="editor"]             only in the cell being edited
                  ├─ [part="editor-input"]    <input> or <select>, aria-label, aria-invalid
                  └─ [part="editor-message"]  validation message, hidden while valid
```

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

`base`, `viewport`, `header`, `header-row`, `header-cell`, `header-label`, `sort-indicator`, `resize-handle`, `body`, `row`, `cell`, `checkbox`, `empty`, `loading`, `editor`, `editor-input`, `editor-message`.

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
| `--ae-grid-editor-bg`, `--ae-grid-editor-fg`, `--ae-grid-editor-border-color` | Cell editor (default: grid background, text color and accent color) |
| `--ae-grid-editor-invalid-color` | Editor outline and message background for an invalid value (default `--ae-color-error`) |
| `--ae-grid-editor-message-bg`, `--ae-grid-editor-message-fg` | Validation message |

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

## TypeScript

The package exports the `AeGrid` class, `defineAeGrid`, and types for everything above: `AeGridColumn`, `AeGridFormat`, `AeGridData`, `AeGridColumnarData`, `AeGridSortItem`, `AeGridFilter`, `AeGridFilters`, `AeGridView`, `AeGridRowId`, `AeGridCellPosition`, `AeGridEditor`, `AeGridEditorKind`, `AeGridEditorOption`, `AeGridEdit`, `AeGridApplyEditsResult`, `AeGridRejectedEdit`, and one `…EventDetail` type per event.

## Not yet supported

Cell range selection and clipboard, row grouping, aggregation, tree data and pivoting, export, column menus and filter UI, column reordering by drag, server-side or infinite row sources, master/detail, variable row heights, and custom cell renderers. The internals are laid out for these; see `INTERNALS.md` in the repository.

## For maintainers

- `packages/grid/INTERNALS.md` describes the modules, the pipeline, the render loop and how to add features.
- The package is not yet in `.github/workflows/publish.yml`. Before the first release, the owner has to create the package on npm and configure trusted publishing for it; then add it to the publish workflow.
- Tests run in Chromium with `pnpm --filter @aetherui-kit/grid test`.

## License

MIT
