# AetherUI DataTable

> **Deprecated.** `@aetherui-kit/datatable` gets no new features and will be removed. Use
> [`@aetherui-kit/grid`](https://www.npmjs.com/package/@aetherui-kit/grid) (`<ae-grid>`) for new work,
> and see [Moving to the grid](#moving-to-the-grid) below.

A client-side data table web component with sorting, filtering, pagination, row selection, and column resizing.

## Features

- Client-side data processing: the table sorts, filters, and pages the `data` array it is given
- Sorting (including multi-column with Ctrl/Cmd-click)
- Filtering (global and per-column)
- Optional pagination
- Row selection
- Customizable cells and headers
- Keyboard sorting and column resizing, with table/row/cell semantics

Not included: server-side data processing, row virtualization, pinned columns, and cell editing.
Every rendered row is a DOM element, so paginate large data sets. If you need large data,
pinned columns, or editing, see `@aetherui-kit/grid`.

## Registration and keyboard controls

Import the package before using its custom elements. Bundlers retain this registration import:

```js
import '@aetherui-kit/datatable';
```

Tab to a column's sort button and press Enter or Space to cycle through ascending,
descending, and unsorted. Tab to its resize separator and use Left/Right to change
the width by 10 pixels, Shift+Left/Right for 50 pixels, or Home for the 50-pixel minimum.
Keyboard and mouse resizing are bounded to 50–10000 pixels; the separator announces its current pixel width as layout changes.
Set `aria-label` on the table to give it a name appropriate to its data.

Selection events expose `detail.selectedRows`, an array of string keys derived from
`id`, then `_id`, then serialized row data. Use unique, stable IDs for mutable rows.
In multiple mode, select-all selects the visible rows; single mode offers only row
controls. Changing to single mode retains the first selection, and disabling
selection clears it.

## Pagination

Pagination is off by default, and the table then renders every row. Set `paginated` to split
rows into pages and show the page controls; `page-size` (property `pageSize`, default 10) sets
the rows per page.

```html
<ae-datatable paginated page-size="25" .data="${tableData}" .columns="${columns}"></ae-datatable>
```

`page-size` is a whole number of rows: a fraction counts as the whole number below it (at least
1), and a size that is not a positive number shows every row on one page. It can be set before
or after `data` and is kept when `data` is re-assigned. Changing
it returns to the first page. The current page is kept when `data` changes and moves to the last
remaining page if it no longer exists. `ae-datatable-page` fires when a page control is used,
with `detail.page` and `detail.paginationState` (`page`, `pageSize`, `totalItems`, `totalPages`).

## Usage

```html
<ae-datatable
  .data="${tableData}"
  .columns="${columns}"
  selectable
  @ae-datatable-select="${handleSelection}"
  @ae-datatable-sort="${handleSort}"
>
</ae-datatable>
```

```js
// Define column configuration
const columns = [
  {
    id: 'name',
    header: 'Name',
    field: 'name',
    sortable: true
  },
  {
    id: 'email',
    header: 'Email',
    field: 'email',
    sortable: true
  },
  {
    id: 'age',
    header: 'Age',
    field: 'age',
    sortable: true,
    align: 'right'
  }
];

// Sample data
const tableData = [
  { id: '1', name: 'John Doe', email: 'john@example.com', age: 30 },
  { id: '2', name: 'Jane Smith', email: 'jane@example.com', age: 25 },
  // ...more rows
];

// Handle events
function handleSelection(e) {
  console.log('Selected rows:', e.detail.selectedRows);
}

function handleSort(e) {
  // detail: { columnId, direction, sortState }
  // direction is 'asc', 'desc' or 'none'; sortState lists every sorted column as { id, direction, desc }
  console.log('Sorted column:', e.detail.columnId, e.detail.direction);
  console.log('Sort state:', e.detail.sortState);
}
```

`ColumnDef.frozen` is declared in the column type but is not implemented: setting it has no
effect, and it is deprecated.

## Documentation

For detailed documentation, see the [DataTable documentation](../../context-doc/components/datatable.md).

## Moving to the grid

`<ae-grid>` renders only the rows and columns on screen, keeps header and body aligned, and works
under a strict content security policy. For a short list, set `auto-height` so that it is as tall
as its rows.

```js
// Rows, sorting, filtering and selection:
import '@aetherui-kit/grid/core';
import '@aetherui-kit/grid/features/pagination'; // only if the table was `paginated`
import { defineAeGrid } from '@aetherui-kit/grid/core';

defineAeGrid();
```

`import '@aetherui-kit/grid/define'` loads every feature instead.

| `ae-datatable` | `ae-grid` |
| --- | --- |
| `data`, `columns` | `data`, `columns`. Set `rowId` to the field that identifies a row. |
| column `id`, `field`, `header` | The same; `header` is text. |
| column `width: '120px'` | `width: 120` (a number of pixels), or `flex: 1` to share the free width. |
| column `align`, `hidden`, `sortable`, `filterable`, `resizable` | The same. |
| column `accessor`, `renderer`, `sortFn`, `filterFn` | Columns are data, without callbacks. Use `type` (`'text'`, `'number'`, `'date'`, `'boolean'`) with `format` for display, sorting and filtering, a `cell` display such as a badge or a button, or a renderer registered with `AeGrid.registerCellRenderer`. |
| `sortable`, `filterable`, `resizable` on the table | On by default; turn them off per column. |
| `selectable`, `selectionMode` | `selectionMode`: `'none'` (default), `'single'` or `'multiple'`; `checkboxSelection` adds the checkbox column. |
| `paginated`, `pageSize` | `pagination = { pageSize }`, with the `pagination` feature. |
| `emptyMessage` | `messages = { empty: '…' }`. |
| `ae-datatable-sort` | `ae-grid-sort`, with the whole `sort` list. |
| `ae-datatable-filter` | `ae-grid-filter`; the quick filter is the `quickFilter` property. |
| `ae-datatable-select` | `ae-grid-select`; read `selectedRowIds`. |
| `ae-datatable-page` | `ae-grid-page-change`. |
| `ae-datatable-resize` | `ae-grid-column-resize`. |
| `toolbar`, `footer` and `empty` slots | Not slots: put a toolbar next to the grid; `statusBar` and the `empty` message cover the other two. |
| `--ae-datatable-*` properties | `--ae-grid-*` properties, listed in the grid README. |

The [grid README](https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md) is the full reference.
