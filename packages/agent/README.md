# `@aetherui-kit/agent`

Validated rendering for agent-generated AetherUI documents. The module exposes two interfaces:

- `validateAgentUi(input, policy)` validates structure, component and property allowlists, declared events, URL protocols, depth, node count and the length of every piece of text, and the shape and size of structured properties such as a grid's columns and rows. On success it returns a frozen plain copy of the document.
- `validateAgentUiJson(text, policy)` does the same for a document that is still JSON text, and refuses text with a huge object or deep nesting before parsing it.
- `renderAgentUi(container, input, options)` validates first, replaces the container contents with elements built from that copy, and converts declared component events into structured action data.

Register the AetherUI elements your application allows before rendering:

```ts
import { defineAeButton, defineAeInput } from '@aetherui-kit/core';
import { renderAgentUi } from '@aetherui-kit/agent';

defineAeButton();
defineAeInput();

renderAgentUi(document.querySelector('#surface')!, {
  version: '1',
  root: {
    component: 'ae-button',
    id: 'save',
    children: ['Save'],
    actions: { 'ae-button-click': 'save-profile' },
  },
}, {
  allowedComponents: ['ae-button', 'ae-input'],
  onAction(action) {
    console.log(action.actionId, action.detail);
  },
});
```

Agent documents are JSON data. The renderer rejects unknown interface fields and never evaluates handlers, scripts, or HTML. Use `agent-ui.schema.json` for structured model output and keep the runtime validator at the rendering seam.

The default `maxNodes` is 100 and counts the root, nested components, and every text child (including empty strings). The returned `nodeCount` uses the same definition; it excludes component shadow DOM. Validation stops visiting siblings once the budget is exceeded, and rendering leaves existing content intact on failure. `maxDepth` limits component nesting to 12 by default, and `maxPropertyDepth` limits JSON property nesting to 32. `maxValues` limits the strings, numbers, booleans and nulls that all property values of a document hold together to 250,000 by default: the cells of every grid, the entries of every option list. Each grid may inline 100,000 cells, so without this limit a document of many grids, each within its own limits, could keep a page busy for seconds; with it a document is refused (`limit-exceeded` at the property that goes over) before anything is drawn. A host that renders larger trusted documents raises it: `validateAgentUi(document, { maxValues: 1_000_000 })`. Hosts should also bound incoming JSON size before parsing it.

A limit in the policy is a whole number of at least 1. Anything else (`NaN`, `Infinity`, zero, a negative number, a fraction, text) is ignored and the default applies, and a value above the ceiling is lowered to it: 10,000 nodes, 64 levels of components, 64 levels inside a property, 5,000,000 values. Validation therefore cannot be switched off or made to overflow the stack by the policy.

## Limits on every document

These apply to every component, whatever the policy. Exceeding one gives `limit-exceeded` at the path of the value, and nothing is rendered.

Lengths are counted in characters the way JSON Schema counts `maxLength`: in Unicode code points. A character outside the basic plane, such as most emoji, is one character although a JavaScript string holds it as two UTF-16 units, so 200 emoji fit where 200 characters do. The schema file and the validator count the same way, for every limit on this page.

| What | Limit |
| --- | --- |
| A node's `id` and `slot`, an action identifier, a property that holds ids, a key of an object inside a property that has no schema | 200 characters |
| A text child, a text property, any string inside a property that has no schema | 20,000 characters |
| All of that text in one document, keys included | 200,000 characters |
| Keys of one object (a node, `props`, `actions`, an object inside a property) | 1,000 |
| Items of one list inside a property that has no schema | 10,000 |
| Values inside one property that has no schema: every list item and object field, and what those hold in turn (the property's own value is not counted, so a list of 10,000 strings fits) | 100,000 |
| Strings, numbers, booleans and nulls in all property values of a document together | 250,000 unless the policy sets `maxValues` |
| Issues reported for one document | 100; validation stops there |

A property that has a schema (the columns, data and view of a grid, the entries of an option list) is checked against the limits of its schema instead, listed under [Data grids](#data-grids) and [Option lists and patterns](#option-lists-and-patterns); its text does not count towards the 200,000 characters. Its values do count towards the 250,000 of the document.

A list that the catalog types as `string[]` (the open items of an accordion, the values of a multiple select) holds text only: a number, null, a list or an object as an item is `invalid-property`.

## Option lists and patterns

The lists of entries that core components take have schemas, declared in `packages/core/agent-contract.mjs`. An entry is checked field by field, because the components write these fields into the page: text where they show text, never a number, null, a list or an object (`invalid-property`).

| Property | An entry is | Limits |
| --- | --- | --- |
| `ae-select` `options` | `{ value, label, disabled?, selected? }` | 10,000 entries |
| `ae-combo` `items` | a string, or `{ id, label, disabled? }` | 10,000 entries |
| `ae-autocomplete` `options` | a string, or `{ id, text, group?, disabled?, data? }`; `id` is text or a number, `data` holds strings, numbers, booleans or nulls by key | 10,000 entries |
| `ae-treeview` `data` | `{ id, label, children?, disabled?, icon? }`; `icon` is text | 10,000 nodes in all, 16 levels |

A label, `text` or `group` has at most 2,000 characters; an `id`, a `value`, an `icon` and the name of a field at most 200. An entry may carry other fields, up to 1,000 keys in all. The components do not read them, and each holds text of at most 2,000 characters, a number, a boolean or null, never a list or an object.

`ae-input` `pattern` is a regular expression that the browser checks the text against as soon as the input is drawn. A document's pattern goes through the [pattern screen](#editing) (`unsafe-pattern`) and has at most 256 characters. Without the grid's own condition more passes here than in a grid editor: a repeated group when the next character says where a pass begins (`[a-z0-9]+(-[a-z0-9]+)*`, `(\d{1,3}\.){3}\d{1,3}`), and lookaheads at the start of the pattern (`(?=.*\d)(?=.*[a-z]).{8,}`). A browser compiles the pattern of an input with the `v` flag and ignores, with a message in the console, one that is not valid that way: there a hyphen inside a character class is written `\-` (`[\w.\-]+`, not `[\w.-]+`) and `( ) [ ] { } / |` are escaped. The validator does not refuse such a pattern, since a pattern the browser ignores never runs, but the input then checks nothing; 25 of the 124 everyday patterns in this package's test fixture are written that way. A class that holds `&&` or `--` is refused (`unsafe-pattern`), because the `v` flag reads them as set operations and the class could have other members than the screen assumed. Next to a `pattern` the document's own `value` and `defaultValue` have at most 256 characters each (`limit-exceeded`), because the screen bounds the work for short text. What a person types later is theirs: set `maxlength` where long text should not be typed.

Component names, event names and property names come from the catalog, so they need no limit of their own: an unknown name is rejected, and issue paths and messages quote at most 40 characters of it.

**Bounded work.** An object over the key limit is reported once, without looking at its keys, and a document never produces more than 100 issues. One cost remains for a live JavaScript object: the engine has to list its keys before they can be counted, which takes about 0.3 seconds for a million keys. Text has no such floor. If a document arrives as JSON, pass the text to `validateAgentUiJson`: it scans the text once and rejects an object of more than 1,000 keys, or nesting deeper than 200 levels, in a few milliseconds and without parsing.

## Numbers

Every numeric property has a range, declared with the lists in `packages/core/agent-contract.mjs` (and in `packages/grid/agent-contract.mjs` for the grid, where every number in `columns`, `pagination`, `charts` and the other structured properties has one too). A number outside its range is rejected with `limit-exceeded` and a message that names the range (`Number must be between 0 and 10.`); a fraction where a whole number is expected, and text, `null` or a list where a number is expected, with `invalid-property`.

| Property | Range |
| --- | --- |
| `ae-pagination` `siblingCount` | whole number, 0 to 10 |
| `ae-pagination` `totalPages` | whole number, 0 to 9,007,199,254,740,991 |
| `ae-pagination` `currentPage` | whole number, 1 to 9,007,199,254,740,991 |
| `ae-toast` `duration`, `ae-tooltip` `hoverDelay` and `hideDelay` | 0 to 2,147,483,647 milliseconds |
| `ae-autocomplete` `maxItems` | whole number, 0 to 10,000 |
| `ae-autocomplete` `minChars` | whole number, 0 to 1,000 |
| `ae-textarea` `rows` | whole number, 1 to 1,000 |
| `ae-input` and `ae-textarea` `minlength`, `maxlength` | whole number, 0 to 1,000,000 |
| `ae-input` `min`, `max` | -1e15 to 1e15 |
| `ae-input` `step` | greater than 0, at most 1e15 |
| `ae-progress` `value` | 0 to 1e15 |
| `ae-progress` `max` | greater than 0, at most 1e15 |
| `ae-popover` `offset` | -10,000 to 10,000 pixels |
| `ae-treeview` `indentSize` | 0 to 1,000 pixels |

The first four rows are the ranges the elements keep to themselves, whoever sets the property: `<ae-pagination>` takes a `siblingCount` of at most 10 and draws at most 25 page buttons and gaps in all (near the first or last page the buttons without room on one side are drawn on the other) and shows a `currentPage` beyond `totalPages` as the last page, and a toast or tooltip timer runs for at most 2,147,483,647 ms, the longest time a browser timer keeps. A document that passes is therefore drawn as written. The other rows are numbers the browser takes as they are (a length, a distance, a bound of a native control); their ranges are far wider than any use and keep out a number that only a mistake produces. `maxItems` ends at 10,000 because `options` holds no more entries than that.

## Ids

A node `id` starts with a letter and continues with letters, digits, `_` or `-` (`invalid-node` otherwise), and is unique within the document (`duplicate-id`). An id set through a property, such as the `id` of an `ae-tab`, follows the same rules and shares the same namespace; a node sets one or the other, not both.

The renderer does not use a document's ids as they are. Every DOM id is the document id with a prefix in front, `aeui-<n>-` with a new number for each render (one counter per page, shared by every copy of this package that is loaded), so a document can neither collide with an id the host page uses, nor define a global name on `window`, nor collide with a second render of the same document. The prefix is returned as `result.idPrefix`:

```ts
const { element, idPrefix } = renderAgentUi(surface, document);
surface.querySelector(`#${idPrefix}save`);
```

References between elements of the document keep working: in `ariaLabelledBy`, `ariaControls`, `ariaLabelledby` and the selected tab in `ae-tabs.value`, an id the document declares is rewritten with the prefix. An id it does not declare is left as written and refers to the host page. Actions and WebMCP state report the ids the document wrote: `action.componentId` is `save`, and the `tab` of an `ae-tab-change` action is the tab's document id.

A host that wants its own prefix passes `idPrefix` (a letter followed by up to 63 letters, digits, `_` or `-`). `idPrefix: ''` turns the prefix off; the ids are then exactly the document's, and keeping them apart from the page's ids is the host's job.

## What is rendered

`validateAgentUi` reads every property of the input exactly once and builds a plain, frozen copy while it checks. `result.document` is that copy, and `renderAgentUi` builds elements from it, never from the object it was given. An input whose getter answers differently the second time, or that changes after validation, therefore cannot render something that was not validated. A property that throws when read gives `invalid-property` (or `invalid-document` outside `props`) instead of an exception, and anything that is not a plain object, a list, a string, a finite number, a boolean or null is rejected.

Properties are assigned in the order of the catalog, never in the order of the document's keys, and a component's contract can name properties to assign last (`assignLast`; for `ae-grid`: `view`, `pinnedRows`, `selectedRowIds`, `ranges`, which need the columns, rows and `rowId` they refer to; pinned rows follow the view because a view without pinned rows unpins what was pinned by id). Two documents that differ only in key order render the same.

Elements receive values of their own: each structured property is copied once more for the element, so an element that changes its data changes neither the caller's object nor the validated copy. `result.document` is the frozen copy the render used.

## Data grids

A document can describe a whole `<ae-grid>`: columns, rows, sort, filters and pinned columns, and also groups, a tree, a pivot, grouped headers, pinned rows, a detail under each row and conditional formatting. `@aetherui-kit/agent` knows the grid's contract but does not load the grid, which is an optional peer. Install `@aetherui-kit/grid` and register the element in the host, as for core components:

```ts
import '@aetherui-kit/grid/define';
import { renderAgentUi } from '@aetherui-kit/agent';

renderAgentUi(document.querySelector('#surface')!, {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'sales',
    props: {
      ariaLabel: 'Sales by region',
      rowId: 'order',
      selectionMode: 'single',
      columns: [
        { id: 'order', header: 'Order', type: 'number', width: 90 },
        { id: 'region', header: 'Region' },
        { id: 'amount', header: 'Amount', type: 'number', format: { kind: 'currency', currency: 'USD' } },
      ],
      data: [
        { order: 1001, region: 'North', amount: 18400 },
        { order: 1002, region: 'South', amount: 9200.5 },
      ],
      view: {
        sort: [{ column: 'amount', direction: 'desc' }],
        filters: { amount: { kind: 'number', op: 'gte', value: 5000 } },
        pinned: { left: ['order'] },
      },
    },
    actions: { 'ae-grid-select': 'sale-selected', 'ae-grid-cell-click': 'sale-cell-clicked' },
  },
}, {
  allowedComponents: ['ae-grid'],
  onAction(action) {
    if (action.actionId === 'sale-selected') showSale((action.detail as { rowId: number }).rowId);
  },
});
```

Every structured property (`columns`, `data`, `sort`, `filters`, `group`, `ranges`, `tree`, `pivot`, `aggregates`, `columnGroups`, `pinnedRows`, `detail`, `clipboardOptions`, `pagination`, `charts`, `view`, `selectedRowIds`) is assigned as a property, never as an attribute or HTML. Before anything is rendered, each is checked against a schema, down to every column key, editor rule and cell:

| Limit | Value |
| --- | --- |
| Columns | 200 |
| Inline rows (row objects, or values per columnar column) | 5,000 |
| Cell values in `data` | 100,000 |
| Cell value | string of at most 2,000 characters, number, boolean or `null` |
| Column `id`, `field`, `header`, `readOnlyField`, `ariaLabel`, `tree.parentField` | 200 characters |
| A column id, field name or column group id, and every reference to one (a view, a column group, a filter, a group, a note) | also 200 UTF-16 code units: the grid keeps that much of an id, so 101 emoji are 101 characters and too long. Not counted: a reference to a column the grid generates (an id that starts with `pivot:`, in `sort`, `view.columnOrder`, `columnWidths`, `pinned`, `hidden` and ranges), which has its own limit of 20,000 characters |
| A chart `id`, a context menu item `id`, the `action` of a button cell | 64 characters, and 64 UTF-16 code units |
| Column `width`, `minWidth`, `maxWidth`, `view.columnWidths` | 24–4000 |
| `rowHeight`, `headerHeight` | 16–400 |
| Sort keys | 16 for columns of the data and 16 for generated `pivot:` columns, in one list |
| Filter text, `quickFilter` | 1,000 characters |
| Values in a set filter | 1,000 |
| Number filter operand | a number, or a decimal string of at most 64 characters |
| The N of a `top` or `bottom` number filter | a whole number from 1 to 1,000,000,000 |
| Group levels (`group`, `view.group`) | 8 |
| `view.expansion.toggled` | 1,000 key paths of at most 8 keys; a text key at most 500 characters |
| Cell ranges (`ranges`, `view.ranges`) | 64; row indices 0–1,000,000 |
| Editor `options` | 200 per column; value and label at most 200 characters |
| Editor `maxLength` | 1–10,000 |
| Editor `step` | greater than 0, at most 1e15 |
| Editor `pattern` | 256 characters, screened (see below) |
| Values in `columns` altogether | 20,000 |
| Column `flex` | above 0, at most 1,000 |
| Conditional rules per column | 20 |
| Conditions in a compound filter | 2 |
| Textarea editor `rows` | 1–20 |
| Pivot `rows`, `columns`, `values` | 8, 8, 20 |
| Pivot `maxColumns` | 1–1,900 (a whole number) |
| Column groups | 5 levels, 500 groups, 6,000 entries (groups, column ids and `collapsedShows` ids added up); id and header 200 characters |
| Pinned rows (`pinnedRows`, `view.pinnedRows`) | 50 per band |
| Detail `fields` | 1–100; field and label 200 characters |
| Detail `height`, `maxHeight` | 48–2,000 |
| `view.detailExpanded` | 500 row ids |
| `view.collapsedColumnGroups` | 500 group ids |
| `tree.pathDelimiter` | 1–8 characters |
| `pagination.pageSize`, `view.pagination.pageSize` | 1–1,000,000 (a whole number), or `"auto"` |
| `pagination.pageSizes` | 20 sizes, or `false` |
| Group `limit` | 1–1,000,000 (a whole number) |
| `rowSpan.within` | 8 fields |
| `colSpan`, and `span` of a rule | 1–2,000 (a whole number); 20 rules per column |
| Sparkline `points` | 16 entries |
| Charts (`charts`, `view.charts`) | 8; id 1–64 characters, title 200, 50 `series`, `maxCategories` 1–2,000 |
| Values one chart draws (`series` times `maxCategories`, 100 when left out) | 5,000 |
| Checks on the rows of one merged cell (its rows × the values compared and `colSpan` rules tested for a row) | 262,144 |
| `colSpan` rules and fields of all columns the view shows | 4,096 |

The limits from `flex` down are exactly the grid's own: the grid would clamp or drop what lies beyond them, and a document is told instead. `scripts/agent-artifacts.test.mjs` compares them with the constants in the grid's source.

A document that needs more rows than this is a job for the host application, which can assign `data` on the rendered element itself.

Unknown keys are rejected at every level (`unknown-property`), so a column or an editor cannot carry a renderer, a validator, a formatter string or any key the grid does not define; formatting and editing rules are data such as `{ kind: 'currency', currency: 'USD' }` and `{ kind: 'number', min: 0 }`. Wrong types, unknown column types, formats, aggregates, editor kinds and filter operators, a missing column `id`, and anything that is not JSON data (functions, DOM nodes, class instances, nested objects as cell values) give `invalid-property`. So does `{ kind: 'invalid' }`, the filter the grid itself keeps for one it could not read. Sizes and numbers outside the table above give `limit-exceeded`. The keys `__proto__`, `constructor` and `prototype`, and field names that pass through them, give `unsafe-key`. Each issue has a path such as `$.root.props.columns[2].width`; at most 20 issues are reported per property and 100 per document. Oversized lists are refused by their length, without being read.

`locale` must be a language tag `Intl` accepts (`en-US`; `en_US` is rejected), a currency format's `currency` a well-formed currency code and a date format's `timeZone` a time zone the runtime knows (`invalid-property`). The grid would fall back to its defaults without saying so; a document is told instead. The check is one of form, so that Node and every browser give the same verdict: a well-formed tag for a language the runtime has no data for (`xx-YY`) still passes and falls back to the runtime's default.

Column ids are checked across properties once every property is well-formed. Two columns with the same id give `duplicate-id`. A column id that starts with `ae-grid:` or `pivot:` gives `reserved-id`: the grid uses such ids for columns of its own (`ae-grid:select` is the checkbox column) and would drop a column that took one. The grid's own columns are `ae-grid:select`, `ae-grid:detail`, `ae-grid:rownum` and `ae-grid:rowdrag`. When the document has `columns`, a column id in `sort`, `filters`, `group`, `ranges`, `aggregates`, `pivot`, `columnGroups` or `view` (`sort`, `filters`, `columnOrder`, `columnWidths`, `pinned`, `hidden`, `group`, `ranges`, `aggregates`, `pivot`) that no column declares gives `unknown-reference`. There is one exception: the columns a pivot generates (`pivot:rows`, `pivot:["Norway",2024]:amount:sum`, `pivot:total:amount:sum`) depend on the data, so `sort`, `ranges` and the view's `columnOrder`, `columnWidths`, `pinned` and `hidden` may name an id that starts with `pivot:` without declaring it; the grid ignores one that names no column. Such an id is exempt from the 200-unit limit on column ids and is text of at most 20,000 characters instead, so a generated column whose keys make its id longer than that cannot be named in a document. Column group ids are a kind of their own: unique among the groups (`duplicate-id`), and `view.collapsedColumnGroups` must name one (`unknown-reference`). A document without `columns`, for a grid whose columns the host assigns, is not checked this way. Field names (`field`, `rowId`, `readOnlyField`, `tree.parentField`, `tree.pathField`, `detail.fields`) are not column ids and are not compared with them.

### `view` and separate properties

`view` replaces the whole view: sort, filters, quick filter, column order, widths, pins, hidden columns, groups, expansion, grand total, pivot, chosen aggregates, open details, rows pinned by id, collapsed column groups, the page on display, the charts, and selection and ranges when it carries them. A separate `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates`, `pinnedRows`, `selectedRowIds` or `ranges` next to a `view` is assigned after it and changes that one aspect, whatever the order of the keys: `{ view: { columnWidths }, sort }` is a sorted grid with those widths. Only the same thing set in both places is rejected, with `conflicting-properties` at the separate property: `view.sort` with `sort`, `view.filters` with `filters`, and likewise `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates` and `pinnedRows`, `view.selection` with `selectedRowIds`, `view.ranges` with `ranges` and `view.charts` with `charts`. `pagination` is the setting and `view.pagination` the page on display, so both may be set; only `pagination.page` next to a `view` is rejected, because a view puts the grid on its own page (the first one when it names none) and the page of the setting would be lost: write it as `view.pagination.page`. The keys decide, not their values: `view: { sort: [] }` with `sort` is a conflict, `view: {}` with `sort` is not. The note in the catalog entry, the schema file and the validator say the same.

Some properties exclude each other for another reason, which the issue names: a pivot is shown instead of groups, a tree or column groups, so `pivot` (or `view.pivot`) next to `group`, `tree` or `columnGroups` is rejected; and a document opens a row either into its children or into its detail, so `detail` next to `tree` is rejected (the grid itself can do both). A conflict is decided by the keys that are present: `tree: null` next to `pivot` is still a conflict.

### Grouping, totals and tree data

```json
{
  "columns": [
    { "id": "region", "header": "Region" },
    { "id": "amount", "header": "Amount", "type": "number", "aggregate": "sum" }
  ],
  "view": {
    "group": [{ "column": "region", "orderBy": "aggregate", "orderColumn": "amount", "direction": "desc" }],
    "grandTotal": true,
    "expansion": { "default": "expanded" }
  }
}
```

`group` (or `view.group`) groups rows by up to 8 columns; a column's `aggregate` (`sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `first`, `last`) is shown on every group row and on the `grandTotal` row. `aggregates: { amount: 'avg', rep: null }` (or `view.aggregates`) chooses them on top of the column definitions. `emptyValues: 'sql'` counts an empty string as a value, as a database does.

`tree: { parentField }` shows rows as a tree instead; it needs `rowId`. `tree: { pathField, pathDelimiter }` builds the tree from each row's own path, written as one string (`"docs/api/grid.md"`), since a cell cannot hold a list. One of the two fields is required. In a tree, aggregates are rolled up into every row that has children.

### Pivot, grouped headers, pinned rows and details

```json
{
  "pivot": {
    "rows": [{ "column": "region" }],
    "columns": [{ "column": "quarter" }],
    "values": [{ "column": "amount", "aggregate": "sum" }],
    "rowTotals": true,
    "grandTotal": true
  },
  "sort": [{ "column": "pivot:total:amount:sum", "direction": "desc" }]
}
```

- **`pivot`** turns the rows into a cross table. Its fields name columns of the document; `sort` and the column state of a view name the generated columns. `sort` is one list for the table and the pivot: it may hold entries for columns of the data and for generated `pivot:` columns at once, with or without a pivot set, and the grid keeps the entries of the side that is not shown until it is. A generated id is at most 20,000 characters long. Filters apply to the data before pivoting.
- **`columnGroups`** puts spanning header cells above the columns: `[{ id, header, children: ['order', { id, children: [...] }], collapsible, collapsedShows }]`. The schema is written out once per level, so a group on a sixth level is refused as `invalid-property` where a column id is expected.
- **`pinnedRows: { top, bottom }`** keeps rows in view. An entry is the id of a row of `data`, or a row object of its own (a target, a total) with cell values like a row of `data`. A view pins by id only.
- **`detail: { template: 'keyValue', fields: ['email', { field: 'vat', label: 'VAT number' }] }`** gives every row a toggle that opens a read-only list of its fields, set as text. **The nested grid form of `detail` (`field`, `columns`, `rowId`) is not available in a document** (`unknown-property`). The grid builds that nested grid itself with its default copy options, so the formula guard described under [Copying](#copying) would not cover it, and its rows would have to be lists inside cells. A host that wants a nested grid assigns `element.detail` after rendering.
- **`top` and `bottom` number filters**: `filters: { amount: { kind: 'number', op: 'top', value: 10 } }` keeps the rows with the 10 largest values of the column, `bottom` the 10 smallest, among the rows that pass every other filter and the quick filter. Rows that tie with the last value kept are kept too, and rows without a value never are. `value` is then a whole number from 1 to 1,000,000,000, written as a number: the grid alone also reads a count written as text (`"10"`), but text is how a document writes an operand too large for a number, and a count never is. The two operators are refused inside a `compound` filter and in `conditional[].when` (`invalid-property`).
- **`conditional`** on a column marks cells by their value: `[{ when: { op: 'lt', value: 0 }, tone: 'negative', bold: true }]`. `when` is a filter; its `kind` may be left out and is then the column's type, in which case the validator checks the operator and the type of the operands but not that they fit each other. `tone` is one of `positive`, `negative`, `warning`, `info`, `muted`; a rule needs a tone or `bold`. With `of: 'otherColumnId'` the numbers of `when` count in units of that column's value in the same row: `{ when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' }` on a tip column marks a tip of at least 0.2 times the fare. `of` names a column of the document, and `when` must then be one number comparison (`equals`, `notEquals`, `lt`, `lte`, `gt`, `gte`, `between`) with a `value`. There are no colors, styles or class names to set, and the grid shows a tone as a mark and a description as well as a tint.
- **`rowNumbers`, `rowDrag`, `statusBar`, `autoColumns`** are flags. A row move is reported by `ae-grid-row-move`; in `request` mode the grid does not move the row.

**Host-only properties.** `remote` (server-side rows) and `messages` (the texts of the grid's own menus, buttons and announcements) cannot be set by a document. Server-side rows need code in the page that answers the grid's requests, and the labels of the grid's controls belong to the application: a model that could rewrite them could make a menu item say anything. Both are rejected as `unknown-property`, with the reason in the message. The host assigns them on the rendered element.

### Editing

`editable: true` on a column lets the user edit its cells, with rules in `editor`: `kind` (`text`, `textarea` with `rows`, `number`, `date`, `boolean`, `select` with `options`), `min`, `max`, `step`, `maxLength`, `required`, `pattern` and `patternMessage`. `min` and `max` are numbers, ISO dates, or strings of digits for whole numbers beyond 2^53 (`"9007199254740993"`): JSON has no BigInt. `readOnlyField` names a boolean field that locks a row.

- **`editMode: 'request'` (the default) writes nothing.** Map `ae-grid-cell-edit` to an action; its detail is `{ rowId, rowIndex, columnId, oldValue, newValue, source }`. The application decides, and applies the change with `element.applyEdits([{ rowId, columnId, value: newValue }])` or by rendering a new document.
- **`editMode: 'apply'` is allowed in a document.** The grid then writes accepted edits and pastes into its own copy of the inline `data`. The object you passed to `renderAgentUi` and the validated copy stay as they were; read the current rows from `element.data`. The grid cannot reach any other data, refuses field paths through `__proto__`, `constructor` and `prototype`, and still fires the events.
- **One action per cell.** Delete over a cell range, and undo or redo of a write that changed many cells, fire one `ae-grid-cell-edit` per cell, so a handler receives one action for each. Collect them before calling a model.
- **A paste** is reported by `ae-grid-paste` with `{ changes, rejected, range, truncated, source }`; each change is `{ rowId, rowIndex, columnId, value, text }`. In `request` mode nothing is written. The action does not carry `applied`, which the grid sets after the event.

`editor.pattern` is a regular expression that arrives as data. The validator compiles it in unicode mode (the `u` flag) and refuses (`unsafe-pattern`) any pattern that does not compile there or that could take long to match. Two estimates bound the matching work, and a pattern passes when either does.

The first multiplies the choices a backtracking matcher has. It refuses backreferences, lookarounds and named groups; a repeated group that contains a repetition of variable length or an alternation (`(a+)+`, `(a|ab)*`, `(a?){20}`); and patterns whose repetitions and alternatives multiply to more than 32,768 combinations (2^15, where an open-ended repetition such as `+`, `*` or `{2,}` counts as 64): two open-ended repetitions and up to three optional parts pass, three open-ended ones (`a*a*a*b`, `.*a.*b.*c`) do not. A repetition is not counted when its end is forced and nothing before it was counted: it repeats one character class and is followed by a required literal the class cannot match, as each `\w+` in `\w+@\w+\.\w+` or the first part of `[^@\s]+@[^@\s]+\.[^@\s]+`.

The second reads the pattern as a tree and asks, at every choice the matcher has, whether the next character of the text decides it: repeat once more or go on, enter an optional part or skip it, take one alternative or another. A choice costs nothing when the characters that can start one way and the characters that can start the other have nothing in common, so `a*b*c*` and `(0|[1-9]\d*)\.\d+` pass, however many repetitions such a pattern has. A group may repeat when one pass through it has exactly one way to match: `[a-z0-9]+(-[a-z0-9]+)*` passes, because the hyphen that starts a pass cannot be taken by the letters before it, and `(a+)+`, `(-?[a-z]+)*` and `([-a-z]+)*` do not. A group that repeats a bounded number of times counts its ways to that power, and lookaheads at the start of the pattern are checked once each. What remains undecided is multiplied as in the first estimate, times the characters one way can run through, and has the same budget. `.+@.+\..+` and `\S+@\S+\.\S+` stay refused: three repetitions that can trade characters took 6 to 9 ms for a first, failing match on 256 characters, against 2 to 3 ms for the slowest pattern that passes (measured on one machine); `[^@\s]+@[^@\s]+\.[^@\s]+` says nearly the same and passes.

A grid editor has one more condition. `<ae-grid>` applies a screen of its own and ignores a pattern that fails it, so the validator refuses for `editor.pattern` what the grid would ignore. The grid runs the same second estimate (one source text in both packages, compared by a test) next to a simple count of its own, so in practice the two agree: of 124 everyday validation patterns the validator refuses the same two for a grid editor as anywhere else (`.+@.+\..+` and `\S+@\S+\.\S+`), and `[a-z0-9]+(-[a-z0-9]+)*`, `\d{1,3}(\.\d{1,3}){3}` and a password rule with lookaheads at the start are accepted. A pattern the validator accepts for an editor is one the grid uses. Unicode mode is required because without it a brace can stand for something else than it looks like: `\u{1,}` then means "one or more u" and `a{,5}` is literal text, which hides a repetition from any screen. For the same reason a repetition count of more than six digits is refused. In practice: escape only syntax characters (`\.` and `\{`, not `\-` outside a class). The grid only checks text of at most 256 characters against a pattern.

### Calculated columns and cell renderers

`formula` on a column computes its values from other columns: `"[price] * [qty]"`, `"IF([net] >= 1000, \"large\", \"small\")"`. The formula is data in a small fixed language (numbers, text in double quotes, column ids in brackets, `+ - * / % ^`, comparisons, `AND`, `OR`, `NOT`, and the functions ROUND, FLOOR, CEIL, ABS, MIN, MAX, IF, COALESCE, LEN, LOWER, UPPER, TRIM, CONCAT, LEFT, RIGHT, MID, YEAR, MONTH, DAY, DATEDIFF and ISBLANK). Nothing in it is ever run as code, by the validator or by the grid. The validator reads every formula with the grid's own grammar and limits, so a document is refused where the grid would show an error marker in every cell:

| What | Limit | Issue |
| --- | --- | --- |
| Not a formula (`=SUM(A1:A9)`, a bare word, a name that is not a function, a wrong number of arguments) | – | `invalid-property` |
| Length, parts (values, operators and calls), nesting | 1,000 characters, 500 parts, 48 levels, 50 arguments | `limit-exceeded` |
| A column id that is not a column of the document | – | `unknown-reference` |
| Columns that read each other in a circle, or themselves | – | `invalid-property` |
| Calculated columns, and how many build on one another | 64, 16 | `limit-exceeded` |
| The work of all formulas over all rows | 500,000,000 steps | `limit-exceeded` |
| The text all calculated columns hold, as the estimate counts it | 134,217,728 bytes | `limit-exceeded` |
| The work of one row of one calculated column | 2,097,152 steps | `limit-exceeded` |

These three limits are about what a formula costs, which depends on the text it reads. A document within the other limits can ask for minutes of work: nested `UPPER` and `LOWER` over text joined to 32,000 characters, in 64 columns over 5,000 rows. `<ae-grid>` therefore estimates the cost of its calculated columns before it computes them, and the validator uses the same estimate: one source file, `formula-cost.ts`, is carried word for word by both packages, and a test compares the two copies. The estimate follows the work the grid does. A step is a value, a column reference, an operator or a function call, plus one for every character that part reads. `LEN`, `ISBLANK` and `COALESCE` read nothing, `IF` reads its condition only, and `LEFT`, `RIGHT` and `MID` read the piece they take. A change of case (`UPPER`, `LOWER`) and a comparison of text count one step a character in plain text (no character beyond U+00FF) and four otherwise; a date function counts a hundred. The length of a result is read from the formula: joined text is as long as its parts together (at most 32,767 characters, the longest text a calculated cell keeps), trimmed text and text in another case as long as what it was made from, a piece as long as its count when that is a number written in the formula (`LEFT([note], 20)` is twenty characters, however long the note; with a count that is computed, the whole text), a number 8 characters. A column costs its steps over all rows, plus one for every character its results hold and, when it stores text, sixteen for every cell. The lengths are the document's own, measured as the grid measures them: for every column a formula reads, the longest value the rows hold, the lengths of all its values added up (a number is as long as it is written out, an empty cell counts nothing), neither taken below the 8 characters a row of a number column counts, and whether all its text is plain. One long note among 5,000 short ones costs what it holds, not 5,000 times its length. A calculated column holds numbers unless it says `type: "text"`, and a number costs 8 characters wherever it is read.

Three bounds are held against that estimate. All calculated columns of a document together take at most 500,000,000 steps: a twentieth of what the grid computes for one grid (10,000,000,000 steps, in the background), because a document is something a model wrote and a reader did not ask to wait for. The number stands for a time: over 5,000 rows a step measured between 0.3 nanoseconds (joins and the case of plain text, comparisons) and 3.5 (numbers and dates read from text), so the budget is 0.15 to 1.8 seconds of work, done between pauses after the rows are on the screen; text made only of the few letters that become three in capitals takes up to 9 nanoseconds a step, about four seconds. `UPPER([note])` over 5,000 notes of 400 characters fits in every one of the 64 calculated columns a document may have when the notes are plain Latin text (818 steps a row). With notes in Cyrillic, 62 columns of `LEN(UPPER([note]))` fit and the 63rd does not. And one row of one column takes at most 2,097,152 steps, which is the grid's own bound: the grid computes a row at a time between pauses and does not compute a column whose row can take longer. The third bound is on memory: the calculated columns with `type: "text"` take at most 134,217,728 bytes together as the estimate counts them (a byte for a character, two in text with characters beyond U+00FF, sixteen for a cell), an eighth of the 1,073,741,824 the grid holds. The grid counts the text itself, and that can be three times its estimate: a letter can become three when its case changes (`UPPER("ΐ")`), and a number that is joined into text counts 8 characters and is written with up to 24. Of the Cyrillic notes above, 32 text columns of `UPPER([note])` fit and the 33rd does not. So a document the validator accepts is one whose calculated columns the grid computes; a test gives generated documents to both and compares the answers. A document that carries no rows gets them from the application, so it is measured for the 5,000 rows a document could carry, with 64 characters for a column that may hold text (not taken for plain) and 8 for one with `type: "number"` or `"boolean"` (32 for a date). Arithmetic on numbers fits the widest table a document can describe: 64 calculated columns of 87 values and their operators each, over 5,000 rows, are within the budget (88 values each are not).

The grid holds its own bounds against the rows it really has. When an application assigns more or longer rows than a document was measured for, or a user types long text into a column a formula reads, a column can still go over them: the grid does not compute it, its cells show `#ERROR`, and `formulaIssues` and the `ae-grid-formula-issues` action list it with the code `too-expensive` (the columns that read it with `depends-on-error`). The other columns are computed. Nothing a document or its rows contain makes the grid do more work than its bounds allow.

`cell: { kind }` draws a column's values with one of the grid's own renderers. The value is untouched, so sorting, filters, copies and exports work on it.

- `text`, `boolean`, `badge` (`toneMap`, `tone`), `progress` (`min`, `max`), `rating` (`max` up to 10) and `sparkline` (numbers as text in the cell, `"3,5,4,8"`; `variant`: `line`, `bar`, `area`).
- `button` (`label`, `action`): a press fires `ae-grid-cell-action` with `{ rowId, columnId, action }`. Map it to an action; the button does nothing else.
- `link`: the address is the value of `hrefField` (default: the cell's own value), or `hrefTemplate` filled with row fields (`"https://shop.example/orders/{id}"`). The grid renders only http, https and mailto addresses and percent-encodes every value it puts into a template. The validator refuses (`unsafe-url`) a template that does not start with `https://`, `http://`, `mailto:` or as a relative address (`/`, `./`, `../`, `?`, `#`) written out before the first placeholder, because `{a}:{b}` could spell any scheme; and without a template it checks every address the rows hold, in `data` and in pinned row objects.
- `image`: a document may show only pictures it carries itself. Every value of `srcField` (default: the cell's own value) must be empty or a `data:image/png|jpeg|gif|webp|avif;base64,…` URL (`unsafe-url` otherwise), at most 2,000 characters long because that is the limit for a cell of a document. An address the page would have to fetch is refused: a remote image written by a model makes the reader's browser send a request the reader never chose, which tells the address's owner that the document was opened, when and from where. For the same reason an image column cannot have a `formula` (it could build an address from the rows) and its address cannot sit in an `editable` column.

`cell.kind: "custom"`, `allowCustomCells` and `AeGrid.registerCellRenderer()` are not available to documents: they run code the page registered.

### Menu, find, notes, filters and batches

- **`contextMenu`**: `true` (the default) is the grid's own cell menu, `false` none, `{ items }` a menu of the document's: built-in ids (`copy`, `copyWithHeaders`, `cut`, `paste`, `export`, `exportCsv`, `exportXlsx`, `exportPdf`, `editCell`, `clearCells`, `fillDown`, `fillRight`, `commitEdits`, `discardEdits`, `selectAll`, the note, expand, pin, sort, filter and group items, with `charting` the items `chart`, `chartColumn`, `chartBar`, `chartLine`, `chartArea`, `chartPie`, `chartDonut` and `chartScatter`, and `separator`), custom items `{ id, label, icon, disabled }` and submenus `{ label, items }`, at most 100 entries on 3 levels. A custom item carries no behaviour: choosing it fires `ae-grid-context-menu-action` with its `id`, the row and the column, which the document maps to an action. `icon` is one of `open`, `info`, `star`, `flag`, `link` and `delete`. Copies and CSV exports started from the menu are guarded like any other (see [Copying](#copying)): cell text, header text and the text a formula builds get an apostrophe in front where a spreadsheet would run them.
- **`find: { query, matchCase, wholeCell, columns }`** highlights matches in the text the cells display (plain text: no wildcards, no regular expressions) and reports them through `ae-grid-find`.
- **`notes: [{ rowId, columnId, text, author, time }]`**: at most 1,000 in a document (the grid takes 100,000), text up to 2,000 characters, shown as text. `columnId` must be a column of the document; a `rowId` that no row has is ignored by the grid. `ae-grid-note-change` reports a note the user wrote, changed or deleted.
- **`advancedFilter`** (also `view.advancedFilter`, not both): `{ op: "and" | "or", conditions }`, where an entry is a condition (a column filter plus `column`; no `top`, `bottom` or `compound`) or a group `{ op: "and" | "or" | "not", conditions }`. Groups nest 5 levels and hold 199 entries in all, as in the grid, which counts the outermost group as its two hundredth. `advancedFilterBar: true` shows the filter as text.
- **`rowFilter: { ids, mode }`** keeps (`include`) or leaves out (`exclude`) rows by `rowId` value: at most 10,000 ids in a document (the grid takes 1,000,000).
- **`sideBar`**: `true`, or `{ panels: ["columns", "filters"], open, position }`; `view.sideBar: { open }` is the open panel. A panel of the page's own (`{ kind: "custom" }`) is not available, see [What stays with the page](#what-stays-with-the-page). A change of aggregate made there is `ae-grid-aggregate-change`.
- **Richer editors**: `richSelect` (a searchable list of at most 1,000 `options` with `description`, `group` and `tone`; `allowCustom` for free text), `datetime`, `time`, `checkbox`, and for numbers `spinner` and `precision`. `optionsFrom: { field, map }` makes the choices depend on another field of the row (at most 200 lists of 200 choices). `asyncOptions` is not available (the page would have to answer `ae-grid-editor-options-request`), nor is `multiple` (the cell would hold a list, and a cell of a document holds text, a number, a boolean or null).
- **`editBatch: true`** stages edits; the menu items `commitEdits` and `discardEdits` end the batch, and `ae-grid-edits-commit` carries the staged cells. A document cannot call `commitEdits()` itself. Use it with `editMode: "apply"`: an action detail holds about 1,250 edits (see below), and in `request` mode the grid lets go of the batch when it is committed, so a larger one could not be recovered from the action. The same holds for `fillHandle: true` and `ae-grid-fill`.

### Pages, combined filters and group limits

- **`pagination`**: `true` shows the rows a page at a time (100 a page), or `{ pageSize, page, pageSizes, pager, keepGroups }`: `pageSize` a whole number or `"auto"` (as many rows as fit the height), `page` counted from 1, `pageSizes` the sizes the pager offers or `false` for none, `pager: false` to hide the grid's own pager, `keepGroups: true` to keep a group and its rows on one page. Sorting, filtering, grouping and selection work on all rows; the page is a part of their result. The page a user turned to is part of the view (`view.pagination: { page, pageSize }`), so `ae-grid-view-change` reports it, and a saved view restores it. The grid reads `view.pagination` only while `pagination` is on, so a document whose view has it without `pagination` (or next to `pagination: false`) is refused (`invalid-property` at `view.pagination`): the page it names would never be shown.
- The names of an earlier draft are refused with a pointer to `pagination`: the properties `page`, `pageSize` and `pageInfo`, and `view.page` and `view.pageSize`. Pages of server-side rows belong to `remote`, which only the host application sets.
- **A condition and a list of values on one column**: `{ kind: "combined", condition, set }`, where `condition` is a `text`, `number`, `date` or `compound` filter and `set` a `set` filter. A row passes both. It is a column filter only (`filters`, `view.filters`); `advancedFilter` and `conditional` do not take it. `filterMode: "condition" | "values" | "both"` on a column chooses what its filter menu offers.
- **Top groups**: `group: [{ column, orderBy: "aggregate", orderColumn, direction: "desc", limit: 10 }]` keeps the first ten groups of the level in their order; `limitScope` is `"parent"` (within each parent group) or `"level"`. A pivot shows every group of its rows and columns and the grid drops a limit written there, so `limit` in `pivot` is refused, with that reason.

### Merged cells

`rowSpan: true` on a column merges consecutive rows with equal values into one cell; `{ by, within, blanks }` reads the values of another field, requires up to 8 more fields to be equal as well, and merges empty cells too. `colSpan: 2` lets every cell of a column cover the next column, `{ field }` reads the number from the row, and `{ rules: [{ when, span, field }] }` applies the first of up to 20 rules whose `when` matches; `when` is a condition like the one of `conditional`, with the same checks. A cell covers rows or columns, never both, and so does a column of a document: one with `rowSpan` and `colSpan` is refused (`conflicting-properties` at its `colSpan`), because the grid would let `colSpan` win and say so on the console only. `rowSpan: false` and `colSpan: 1` are the off values and are no conflict.

The grid bounds what merged cells cost, and a document is held to that bound instead of being cut by it. For every row the grid compares one value per column with `rowSpan` and one per `within` field, and tests every `colSpan` rule and `field` of all columns (a plain number above 1 counts as one). It spends at most 262,144 of these checks on the rows of one merged cell, by letting the cell cover fewer rows:

| Checks for one row | Rows one merged cell covers |
| --- | --- |
| up to 32 | 8,192 |
| up to 64 | 4,096 |
| up to 128 | 2,048 |
| ... | halved each time |
| up to 8,192 | 32 |

A run of equal values that is longer goes on in a second cell, which is not what the document wrote. So a document with columns that merge is refused (`limit-exceeded` at the first merging column) when it has more rows than one merged cell would cover: 5,000 rows allow 32 checks a row (three merging columns with a `within` field each and a column of twenty rules, say), 2,000 rows allow 128, and 500 rows allow 512. When the application assigns the rows the document may spend 32, the most that leaves a merged cell its 8,192 rows. Columns that span columns cut no merged cell and are not counted without a merging column, but all columns together have at most 4,096 `colSpan` rules and fields (`limit-exceeded` at the column that crosses it): beyond that the grid ignores the `colSpan` of the remaining columns. The grid's third limit, 4,096 values compared for a row, cannot be reached with 200 columns.

Only the columns the grid shows count: not a hidden column, nor one that a folded column group (`view.collapsedColumnGroups`) leaves out. A list in `view.hidden` replaces the columns' own `hidden`: the columns it names are hidden, and a column with `hidden: true` that it leaves out is shown and counts (`view: { hidden: [] }` shows every column); without the list, `hidden: true` hides a column. With a `pivot` every column counts. The bound is the grid's own, so it comes back when the user shows such a column: the grid then covers fewer rows with one merged cell, or ignores the `colSpan` of the columns beyond 4,096 rules, and says so once on the console.

### Charts

`charts` is a list of at most 8 charts of the grid's rows, drawn by the grid next to the table, each with a toolbar, a legend and, with `table: true`, its numbers as a table:

```json
{
  "charting": true,
  "charts": [
    {
      "id": "by-region",
      "type": "column",
      "category": "region",
      "series": ["amount", "units"],
      "aggregate": "sum",
      "order": "value",
      "title": "Amount and units by region"
    }
  ]
}
```

`type` is `column`, `bar`, `line`, `area`, `pie`, `donut` or `scatter`. `category` names the column whose values become the categories, `series` up to 50 columns to draw, `aggregate` how the rows of a category are combined (`sum`, `avg`, `min`, `max`, `count`, or `none` for one point per row). `stack`, `order`, `placement` (`below`, `side`, `dialog`), `legend`, `labels`, `table`, `patterns`, `hiddenSeries`, `rows: { start, end }`, `title` and `live` are settings of the chart. `charting: true` also lets the user create and change charts from the cell menu. `axis: "time"` puts the dates of a date column on a time scale, and `filterByCategory: true` lets a click on a value (or Enter on it) filter the grid to that category, which `ae-grid-filter` reports with `source: "user"`. `source: "pivot"` charts the pivot on display: `series` then names generated `pivot:` columns, or is left out for the totals. Charts are part of the view (`view.charts`, not next to `charts`).

A document is held to what the grid would draw as written:

- Every chart has an `id`, used once (`duplicate-id`). The grid would name a chart without one and rename a second chart with the same id, and the application could not find it again.
- A chart of the rows names its `series`, each once, and they are number columns of the document, or any column with `aggregate: "count"`. The grid leaves out a column that holds no numbers, and a chart without series draws nothing. The `category` of a scatter chart is a number or date column (or left out: x is then read from the first series).
- Generated `pivot:` ids belong to charts with `source: "pivot"`, and such a chart names no others. It needs a pivot with `rows` and `values` (`pivot` or `view.pivot`): a chart of the pivot has one category per row group and one series per value, and without either it stays empty, so it is refused (`invalid-property` at its `source`).
- A `pie` or `donut` draws one series, the first of `series` that `hiddenSeries` does not list. A second one is refused (`invalid-property`), not dropped; so is a pie of the pivot that names no series while the pivot has several values or any `columns`, where the grid would draw the first of them.
- `axis: "time"` is for the types `column`, `line` and `area` and a `category` that names a column with `type: "date"`; anywhere else the grid shows the categories side by side with a note. A `scatter` chart over a date column has calendar ticks without it.
- `filterByCategory: true` works where a chart groups all rows of the data by its `category`: it needs a `category` and is refused next to `type: "scatter"`, `aggregate: "none"`, `rows` and `source: "pivot"`.
- Keys of a chart that do not go together are `conflicting-properties` at the second of them; a setting that needs a column the chart does not name is `invalid-property`.
- A chart draws one value per series and category. The grid cuts the categories of a chart at 5,000 values, so `series` times `maxCategories` (1–2,000; 100 when left out) above 5,000 is refused: three series of 2,000 categories would be drawn as 1,666.
- The charts of a document have no limit of their own beyond these: eight charts of 5,000 values each are accepted. The grid draws a chart of more than 250 values as one line or shape per series, without an element or a label per value, pages its table, and draws the charts one after another; measured on the machine that runs these tests, eight such charts with labels, legends and tables came to some 8,300 elements and 0.6 seconds, with no task over a tenth of a second. An earlier version of the validator capped all charts of a document at 10,000 values, when the same document made some 95,000 elements.

Read back (`grid.charts`, `view.charts`, the detail of `ae-grid-view-change`), a chart has its `id` and the keys that differ from their defaults: a column chart comes back without `type`, a chart without a time axis without `axis`. `ae-grid-chart-change` and `ae-grid-chart-render` cannot be mapped to actions, because a chart is computed again whenever the rows change; a chart the user created or changed is reported by `ae-grid-view-change`. Exporting a chart (`exportChart()`) and reading its numbers (`getChartData()`) are for the host application.

### Rows from another grid

`rowDrop: true` lets a user drop rows on the grid that were dragged from another grid of the page (`rowDrag: true` there); with `editMode: "apply"` the grid puts copies of them into its own copy of `data`. Such a grid also takes rows that did not start in a grid, from a script or another window, which the grid reads as hostile text and copies as plain data. A document therefore cannot have both `rowDrop: true` and a column drawn as images (`unsafe-url`): the rows of the document carry their pictures inline, and a dropped row could name a remote address. The row drag events (`ae-grid-row-drag-start`, `ae-grid-row-drop`, `ae-grid-row-drag-end`) cannot be mapped to actions: they carry whole rows, `ae-grid-row-drop` holds the element the rows came from, and they are canceled or answered by code in the page. `ae-grid-row-move`, the move within one grid, can.

### What stays with the page

A page can register components of its own with the grid (cell editors, filter panels, header content, side bar panels, status bar items, menu item content, overlays) and turn each kind on for a grid it created: `allowCustomEditors`, `allowCustomFilters` and the other `allowCustom...` properties. None of this is available to a document. The renderer creates the grid of a document, so no page has turned a switch on for it, and the contract cannot know which names a page registered; a document that could set a switch would hand its own `params` to page code. Refused, each with that reason in the issue:

| In a document | Issue |
| --- | --- |
| `editor: { kind: "custom" }`, `cell: { kind: "custom" }` | `invalid-property` at `kind` |
| `editor.name`, `editor.params`, `headerCell`, `filterPanel` on a column | `unknown-property` |
| A filter `{ kind: "custom", name, model, filter }`, in `filters` or `view.filters` | `invalid-property` at `kind` |
| A side bar panel `{ kind: "custom" }` | `invalid-property` at `kind` |
| `content` on a custom menu item | `unknown-property` |
| The properties `statusItems`, `overlays` and every `allowCustom...` | `unknown-property` ("can only be set by the host application") |

The built-in filter inside a custom filter (`filter`) is not a way around it: the entry is refused as a whole, and the document writes the built-in filter itself.

The same holds for what only code in the page can call or answer: the static `register...` methods, the options of the export methods (`signal`, `downloadFileName`, and of `exportPdf()` the font files `font` and `boldFont`, which are bytes, and `maxPages` and `tagged`), `remote`, and `detail.remote` and `detail.remoteCache` (the content of a detail would be asked of the page). The export options are arguments of a method: no property, view key, menu item or clipboard option carries one, which a generator test checks, and their names are refused with that explanation. An export a user starts from the cell menu uses the grid's defaults (a PDF stops at 2,000 pages). A host that wants any of these sets them on the rendered element.

Sparkline cells of a document are numbers in text (`"3, 5, 4"`), drawn evenly spaced. Points with an x (`xKey`, `yKey`, `xAxis`, `timeZone`) are read from cells that hold lists of pairs or objects, and a cell of a document holds text, a number, a boolean or null, so the four keys are refused (`unknown-property`, with the reason) instead of being accepted and ignored.

**The reason follows the name.** What the contract explains for the grid as a whole is explained wherever a document writes it: the options of the export methods (`font`, `boldFont`, `maxPages`, `tagged`, `signal`, `downloadFileName`), the methods that register components (`registerCellRenderer` and the others), the names `page`, `pageSize` and `pageInfo`, and the properties only the page sets (`remote`, `messages`, `statusItems`, `overlays`, the `allowCustom...` switches). Written as a property of the grid such a name is refused with its reason; written inside a property (`pagination: { pageSize: 25, maxPages: 12 }`, a view, a column, a chart, a menu item, any object of the document that does not have a key of that name) it is refused with the same reason: `The key "maxPages" cannot be set by a document. An option of exportPdf(), ...`. An object that has a reason of its own for a key gives that one (`view.page` points to `view.pagination`). The same goes for keys of one object that are keys of nothing else in a grid, wherever they are written: `headerCell` and `filterPanel` (a column), `asyncOptions` (an editor), `remoteCache` (`detail`), and a sparkline's `xKey`, `yKey` and `xAxis`; a sparkline's `timeZone` is explained in a cell of any kind, and is a key of its own in `format`. Any other unknown key is `Unknown key "...".`

### Copying

`cellSelection: 'range'` lets the user select rectangles of cells and copy them. Cell text in an agent document is written by a model, and a spreadsheet runs pasted text that starts with `=`, `+`, `-` or `@` as a formula, also behind white space or a zero-width character. The renderer therefore sets `clipboardOptions.guardFormulas` to `true` on every grid it renders, and a document may not set it to `false` (`invalid-property`). The guard covers a cut (Ctrl/⌘+X) as well. A host that trusts the data can assign `element.clipboardOptions` after rendering. The grid's own cell menu offers Copy, Cut and Export unless a document replaces it: its copies are guarded as above, its CSV export guards text the same way (the default of a CSV export), and its XLSX export writes text cells as text, never as formulas. A choice of a select or a `richSelect` is copied as its value and a button cell as the cell's value, both guarded; their labels are never copied. A host that calls `exportCsv()` or `exportXlsx()` itself chooses its own options.

### Grid actions

These events can be mapped to actions: `ae-grid-select`, `ae-grid-cell-click`, `ae-grid-cell-focus`, `ae-grid-sort`, `ae-grid-filter`, `ae-grid-group`, `ae-grid-expand`, `ae-grid-column-resize`, `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`, `ae-grid-view-change`, `ae-grid-copy`, `ae-grid-cut`, `ae-grid-paste`, `ae-grid-export`, `ae-grid-cell-edit`, `ae-grid-pivot`, `ae-grid-detail-toggle`, `ae-grid-column-group-toggle`, `ae-grid-row-move`, `ae-grid-tree-issues`, `ae-grid-context-menu-action`, `ae-grid-cell-action`, `ae-grid-find`, `ae-grid-note-change`, `ae-grid-pending-change`, `ae-grid-edits-commit`, `ae-grid-fill`, `ae-grid-aggregate-change` and `ae-grid-formula-issues`. Sixteen cannot (`unknown-event`): `ae-grid-editor-options-request` is for the page to answer, and `ae-grid-context-menu` and `ae-grid-export-start` fire before the menu opens and before an export reads its rows so that page code can cancel them, which an action cannot do (the export that was made is `ae-grid-export`). Seven fire many times for one gesture or one change, and an action usually costs a model call: `ae-grid-render` (while scrolling), `ae-grid-export-progress` (several times a second), `ae-grid-range-change` (once per cell a drag crosses), `ae-grid-status-change` (on every change of the selection), `ae-grid-page-change` (on every page turn, and whenever a sort, a filter or an edit changes what the page holds; the page is in `ae-grid-view-change`), and `ae-grid-chart-change` and `ae-grid-chart-render` (a chart is computed again whenever the rows change). Three belong to server-side rows, which only code in the page can supply: `ae-grid-rows-request`, `ae-grid-filter-values-request` and `ae-grid-rows-cancel`. Three carry rows between grids and are canceled or answered by the page: `ae-grid-row-drag-start`, `ae-grid-row-drop` (whose detail holds an element, which is not data) and `ae-grid-row-drag-end`. A host that needs them listens on the rendered element.

The `detail` an action receives is a size-limited JSON copy: at most 5,000 values, 8 levels of nesting and 10,000 characters per string, without functions, DOM nodes or class instances. Within an object the plain values are copied first and lists last, and a list is cut at whole entries, so the `source`, `range` and `truncated` of a large paste survive while its `changes` are cut after about 1,000 cells. An action whose detail was cut carries `detailTruncated: true`; do not apply a cut change list as if it were complete. `preventDefault()` is not available to an action handler: to veto an edit in `apply` mode, listen to the element's own cancelable event.

Applying the document's own `view`, `sort`, `filters` or `group` is reported too; `detail.source` is `'api'` for those and `'user'` for interaction.

Give the grid an `ariaLabel`. Its full contract, with the schema of every property and an example document, is the `ae-grid` entry of `component-catalog.json`.

### Schemas for structured properties

A property in the catalog can carry a `schema` (exported types: `AgentUiValueSchema`, `AgentUiSchemaType`). The validator then checks the value against it instead of the property's type text. Schemas use this subset of JSON Schema, with the standard meaning: `type` (one or several of `string`, `number`, `integer`, `boolean`, `null`, `array`, `object`), `enum`, `const`, `minLength`, `maxLength`, `minimum`, `maximum`, `exclusiveMinimum`, `items`, `minItems`, `maxItems`, `properties`, `required`, `additionalProperties` (`false` or a schema), `propertyNames.maxLength`, `maxProperties`, `oneOf` with `discriminator.propertyName` (object variants are told apart by a constant under that key; one variant may leave the key out and applies to a value without it, or be a second `oneOf` for those values; one may require the key without a constant and applies to any value that has it; a variant whose `type` is not `object` applies to values of that type, as a menu item is a string, a custom item or a submenu), `anyOf` in one form only: a list of `{ required: [...] }`, for an object that needs one of several sets of keys, `dependentSchemas` in one form only: `{ key: { properties, required? } }`, narrower schemas for some properties of an object that has the key, and `if`/`then` in one form only: `if: { properties: { key: { enum: [...] } }, required: [key] }` with `then: { properties, required? }`, narrower schemas for some properties of an object whose `key` has one of those values (the `value` of a `top` or `bottom` number filter is a count). The same schemas are part of `agent-ui.schema.json`, where a standard JSON Schema validator reads the extensions below as annotations; only `validateAgentUi` and the MCP server enforce them.

| Extension | Meaning | Issue code |
| --- | --- | --- |
| `x-maxValues` | Caps the number of strings, numbers, booleans and nulls inside a value | `limit-exceeded` |
| `x-maxObjects` | Caps the number of objects inside a value, at any depth | `limit-exceeded` |
| `x-maxListItems` | Caps the items of the value and of every list inside it, added up | `limit-exceeded` |
| `x-keyPath: true` | The string is a field name; no dot-separated part may be `__proto__`, `constructor` or `prototype` | `unsafe-key` |
| `x-numeric: true` | The string is a decimal number (`"12.5"`, `"1e3"`) | `invalid-property` |
| `x-safePattern: true \| "grid" \| "input"` | The string is a regular expression that compiles in unicode mode and passes the screen described under [Editing](#editing). `"grid"`: it is also one `<ae-grid>` keeps for an editor. `"input"`: no class holds `&&` or `--`, which a browser reads as set operations in the pattern of an input | `unsafe-pattern` |
| `x-formula: true` | The string is a formula of the grid's formula language, within its limits (see [Calculated columns](#calculated-columns-and-cell-renderers)) | `invalid-property`, `limit-exceeded` |
| `x-defines: "<kind>"` | The string declares an id of that kind; ids of a kind are unique within a component | `duplicate-id` |
| `x-ref: "<kind>"` | The string (or, in `propertyNames`, each key) names a declared id of that kind | `unknown-reference` |
| `x-generatedPrefixes: [...]` | Next to `x-ref`: an id with one of these prefixes is generated by the component and is not compared with the declared ids | – |
| `x-generatedMaxLength` | Next to `x-generatedPrefixes`: how long such a generated id may be, in place of `maxLength` | `limit-exceeded` |
| `x-splitBy: { property, prefixes, maxItems }` | The list holds two lists in one: items whose `property` starts with one of the prefixes, and the others. Neither may hold more than `maxItems` | `limit-exceeded` |
| `x-reservedPrefixes: [...]` | The string must not start with one of these prefixes, which the component keeps for ids of its own | `reserved-id` |
| `x-intl: "locale" \| "currency" \| "timeZone"` | The string is a language tag, a currency code or a time zone that `Intl` accepts | `invalid-property` |
| `x-refusedKeys: { key: reason }` | On a closed object: keys the component has, or had, that a document may not write there. Refused like any unknown key, and the issue gives the reason | `unknown-property` |
| `x-refusedValues: { value: reason }` | Next to `enum`: texts the list leaves out on purpose. Next to `oneOf`: values of its discriminator that no variant takes. The issue gives the reason | `invalid-property` |
| `x-notTogether: [{ keys, reason }]` | On an object: keys a document may not write together. `keys` maps each key to `{}` (any value), `{ in: [...] }` (one of these values) or `{ not: [...] }` (none of them); the set applies when the object has every key and each passes. Reported at the last key, with the reason | `conflicting-properties` |

A component's catalog entry can carry `columnRules`, for what no schema of one property can say: which property holds the columns and which the rows, that formulas (`formulas: { key, maxColumns, maxDepth, maxWork, maxRowWork }`) name columns of the document without a circle and within a budget of work over all rows and for one row, and that a column drawn as links or images reads only addresses of an accepted kind from the rows (`addresses: [{ property, kind, field, template, accepts: "link" | "inline-image" }]`). `outsideRows` lists switches that let rows into the component which the document did not write, next to which an `inline-image` column is refused; `spans: { rowKey, columnKey, rulesKey, fieldKey, withinKey, maxRun, maxWork, maxTests }` holds merged cells to the component's own bound (see [Merged cells](#merged-cells)); and `charts: { lists, maxMarks, defaultCategories, assumedPivotSeries, generatedPrefix }` what the charts draw and which columns they may name (see [Charts](#charts)). The validator runs them once every property is valid on its own.

A component's catalog entry can also carry `defaults`: property values the renderer assigns when a document is silent, merged under the document's keys for an object value. It can carry `conflicts`: pairs of properties a document must not set together (`conflicting-properties`), each with an optional `reason` for the message; `requires`: what does nothing unless something else is set, as `{ property, key?, where?, needs, reason }` (the property, or that key of it, or with `where` an item of that list with these values, needs every path of one of the groups in `needs` to be set to something other than `false`, `null` or an empty list; `invalid-property` otherwise); `assignLast`: properties the renderer assigns after all others; `hostOnly`: properties of the element that only the host application may set, each with the reason the `unknown-property` issue gives; `hostValues`: values the renderer assigns to host-only properties of every element it builds, which a document therefore cannot change; and `notProperties`: names that are not properties of the element but that a document may try as one (a name of an earlier version, a method), each with what the issue adds. A property can carry `idRole` (`id` or `idrefs`) so the renderer knows to prefix it.

In `agent-ui.schema.json` every component has a closed `props` and a closed `actions` schema: a standard JSON Schema validator on its own rejects an unknown property, an unknown event, an event that cannot be an action, a reserved id, a conflicting pair, a missing requirement, keys of an object that do not go together, a prototype key, a field name that reaches a prototype, numeric text that is not a number, and text or lists over their limits. Where an `x-` keyword can be said in standard JSON Schema it is said a second time (`x-reservedPrefixes` and `x-keyPath` as a `not`/`pattern`, `x-numeric` as a `pattern`, `x-notTogether` as a `not` over `required` keys, and a component's `requires` as an `anyOf` under the `allOf` of its `props`).

### Rules only the validator checks

The schema file never refuses a document that `validateAgentUi` accepts. The other way round, the validator refuses a schema-valid document only for one of these reasons, which standard JSON Schema cannot express. The schema file lists them under `x-validatorOnly`:

| Rule | What the validator checks |
| --- | --- |
| `unique-ids` | An element id (a node `id` or an id property) is used once in a document, and so is every id a property declares with "x-defines", such as a grid column id. |
| `references` | Text marked "x-ref" (and a key under a `propertyNames` with "x-ref") names an id that the same node declares with "x-defines" of that kind, unless it starts with one of the "x-generatedPrefixes". Checked only when the node declares ids of that kind. |
| `safe-patterns` | Text marked "x-safePattern" is a regular expression that compiles in unicode mode and passes the pattern screen: no backreferences, lookbehind or named groups, and a bounded number of ways to match. With "grid" it is also a pattern `<ae-grid>` keeps for an editor, which runs the same analysis; with "input" no class holds `&&` or `--`, which a browser reads as set operations in the pattern of an input. |
| `formulas` | Text marked "x-formula" is a formula of the grid's formula language (numbers, text in quotes, column ids in brackets, + - * / and comparisons, AND, OR, NOT and its listed functions): at most 500 values, operators and calls, nested at most 48 deep, 50 arguments to a function. Its column ids are columns of the same grid; calculated columns do not refer to each other in a circle, build on one another at most 16 deep, and number at most 64. By the estimate the grid makes of what a formula costs, all of them take at most 500,000,000 steps over the rows of the document, one row of one column at most 2,097,152, and the calculated text columns hold at most 134,217,728 bytes of text together (one for a character, two in text with characters beyond U+00FF, sixteen for a cell). |
| `cell-addresses` | A grid column drawn as links (`cell.kind: "link"`) resolves to http, https or mailto: its `hrefTemplate` starts with one of those schemes or as a relative address, written out before the first placeholder, and without a template every address in the rows does. A column drawn as images (`cell.kind: "image"`) reads only `data:image` URLs (PNG, JPEG, GIF, WebP or AVIF in base64) carried in the rows; it has no `formula` of its own, its address field belongs to no editable column, and the grid does not take dropped rows (`rowDrop`). |
| `charts` | A grid chart draws one value per series and category: its `series` (for a chart with `source: "pivot"` that names none, 20) times its `maxCategories` (100 when left out) is at most 5,000. A chart of the rows names columns of the data: number columns as `series` (any column with `aggregate: "count"`), and a number or date column as the `category` of a scatter chart; a chart with `source: "pivot"` names generated `pivot:` columns only. No column is listed twice in `series` or `hiddenSeries`. A `pie` or `donut` chart has one series that `hiddenSeries` does not list; one with `source: "pivot"` that names none needs a pivot with one value and no `columns`. `axis: "time"` needs a `category` that names a date column, and `filterByCategory: true` a `category`. |
| `merged-cells` | Merged cells of a grid are bounded as the grid bounds them. For every row the grid compares one value for each column with `rowSpan` and one for each of its `within` fields, and tests the `colSpan` rules and fields of all columns (a rule counts 1, `field` 1, a number above 1 counts 1): at most 4,096 rules and fields. Only the columns the grid shows count. A list in `view.hidden` says which columns are hidden and replaces the columns' own `hidden`: a column the list names does not count, and a column with `hidden: true` that the list leaves out is shown and counts (an empty list hides nothing). Without that list a column with `hidden: true` does not count. A column that a folded column group leaves out does not count either; with a pivot every column counts. One merged cell covers at most 8,192 rows, halved until that many rows times the values and tests of a row is at most 262,144; a document with columns that merge is refused when it has more rows than that (8,192 when it carries no rows), because the grid would cut the cell. |
| `text-units` | Text and keys marked "x-maxUnits" have at most that many UTF-16 code units, next to "maxLength", which counts characters: a character outside the Basic Multilingual Plane (an emoji, for one) is one character and two units. A grid keeps the first 200 units of a column id or column group id, so a longer id would not be the id a view, a column group or a filter refers to. Text that starts with one of the "x-generatedPrefixes" of its schema is not counted: an id the grid generates itself (a `pivot:` column in a sort, the column order, widths, pins or hidden columns) has the limit of "x-generatedMaxLength" only. |
| `intl` | Text marked "x-intl" is a language tag, currency code or time zone that `Intl` accepts. |
| `value-budgets` | "x-maxValues", "x-maxObjects" and "x-maxListItems" cap what one property value holds in all: strings, numbers, booleans and nulls; objects; and the items of all its lists together. |
| `document-values` | All property values of a document together hold at most 250,000 strings, numbers, booleans and nulls (the `maxValues` policy option). |
| `untyped-values` | A property that has only a catalog type and no schema holds at most 100,000 values in all (list items, object fields and what those hold), nested at most 32 levels (the `maxPropertyDepth` policy option). |
| `document-text` | The text children of a document and the strings of properties that have only a catalog type hold at most 200,000 characters in all. |
| `document-size` | A document has at most 100 nodes and 12 levels of components (the `maxNodes` and `maxDepth` policy options). |
| `safe-urls` | A URL property (`href`, `src`, `action`, `formAction`) is a relative URL or uses an allowed protocol: https, http, mailto or tel by default (the `allowedUrlProtocols` policy option). |
| `allowed-components` | With the `allowedComponents` policy option, only the listed components are accepted. |

`pnpm test:agent-evals` holds the two to this: it generates tens of thousands of documents from the schema file (valid values, then one place changed at a time: text at and over its length in ASCII and in characters outside the basic plane, lists at and over their size, numbers at and beyond their range, wrong kinds of value, unknown and prototype keys, missing keys) and fails when the schema refuses what the validator accepts, or when the validator refuses a schema-valid document with an issue that is not one of these rules.

Schemas are generated, not written here. A package declares them in an agent contract module next to its component (`packages/grid/agent-contract.mjs`), and `scripts/generate-agent-artifacts.mjs` refuses a contract that leaves a string, list or object unbounded.

## WebMCP (experimental)

[WebMCP](https://developer.chrome.com/docs/ai/webmcp) lets a page register tools that an in-browser agent can call. `@aetherui-kit/agent/webmcp` registers two tools for a surface on your page:

- `aetherui_list_components` (read-only) describes the allowed components: properties, events, and slots.
- `aetherui_render_ui` renders an agent document into the surface through `renderAgentUi`. Its input schema is `agent-ui.schema.json`, narrowed to the allowed components. A rejected document leaves the surface unchanged and returns the validation issues, so the agent can correct it.

```ts
import { defineAeButton } from '@aetherui-kit/core';
import { registerAgentUiTools } from '@aetherui-kit/agent/webmcp';

defineAeButton();

const tools = new AbortController();
const registered = await registerAgentUiTools(document.querySelector('#surface')!, {
  allowedComponents: ['ae-button'],
  surfaceDescription: 'Actions for the current order.',
  signal: tools.signal,
  onAction(action) {
    if (action.actionId === 'save-profile') saveProfile();
  },
});
```

The agent can also follow up on what the user does, if the host opts in:

- `shareState: true` registers `aetherui_get_ui_state`, which returns the current `value`, `checked`, `selected`, `expanded`, `open`, and similar values of rendered components that have an `id`. For an `ae-grid` these are `selectedRowIds` and `view` (the sort, filters, column order and widths the user has arrived at).
- `shareActions: true` registers `aetherui_wait_for_action`, which returns the next declared action the user triggers, such as `{ "actionId": "confirm-refund", "componentId": "confirm" }`. Actions that happen before the agent asks are queued; a wait ends with `timeout`, `replaced`, or `unregistered` otherwise. With `shareState`, the result also includes the current state.

Both tools are marked `untrustedContentHint`, because their values come from the user. Event details are reduced to JSON data. The host's `onAction` still runs for every action.

`allowedComponents` is required. The host policy (`maxNodes`, `maxDepth`, URL protocols) applies to every agent document, and declared events reach `onAction` on the page, never the agent. The call resolves to `true` once the tools are registered, and to `false` without registering anything when the browser does not provide `document.modelContext` or `signal` is already aborted. Aborting `signal` unregisters both tools and leaves rendered content in place. Use `toolPrefix` to register several surfaces on one page, for example `checkout_render_ui`.

WebMCP is a Chrome origin trial (Chrome 149+) and may change. Enable it locally with `chrome://flags/#enable-webmcp-testing`. In Chrome 154, declarative WebMCP forms (`<form toolname>`) include only native form controls; AetherUI form elements inside such a form are not part of the tool's input schema, so use this imperative module for agent access to AetherUI surfaces.
