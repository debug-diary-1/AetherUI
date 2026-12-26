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

The default `maxNodes` is 100 and counts the root, nested components, and every text child (including empty strings). The returned `nodeCount` uses the same definition; it excludes component shadow DOM. Validation stops visiting siblings once the budget is exceeded, and rendering leaves existing content intact on failure. `maxDepth` limits component nesting to 12 by default, and `maxPropertyDepth` limits JSON property nesting to 32. Hosts should also bound incoming JSON size before parsing it.

A limit in the policy is a whole number of at least 1. Anything else (`NaN`, `Infinity`, zero, a negative number, a fraction, text) is ignored and the default applies, and a value above the ceiling is lowered to it: 10,000 nodes, 64 levels of components, 64 levels inside a property. Validation therefore cannot be switched off or made to overflow the stack by the policy.

## Limits on every document

These apply to every component, whatever the policy. Exceeding one gives `limit-exceeded` at the path of the value, and nothing is rendered.

| What | Limit |
| --- | --- |
| A node's `id` and `slot`, an action identifier, a property that holds ids, a key of an object inside a property that has no schema | 200 characters |
| A text child, a text property, any string inside a property that has no schema | 20,000 characters |
| All of that text in one document, keys included | 200,000 characters |
| Keys of one object (a node, `props`, `actions`, an object inside a property) | 1,000 |
| Items of one list inside a property that has no schema | 10,000 |
| Strings, numbers, booleans and nulls inside a property that has no schema | 10,000 |
| Issues reported for one document | 100; validation stops there |

A property that has a schema (the columns, data and view of a grid) is checked against the limits of its schema instead, listed under [Data grids](#data-grids); its text does not count towards the 200,000 characters.

Component names, event names and property names come from the catalog, so they need no limit of their own: an unknown name is rejected, and issue paths and messages quote at most 40 characters of it.

**Bounded work.** An object over the key limit is reported once, without looking at its keys, and a document never produces more than 100 issues. One cost remains for a live JavaScript object: the engine has to list its keys before they can be counted, which takes about 0.3 seconds for a million keys. Text has no such floor. If a document arrives as JSON, pass the text to `validateAgentUiJson`: it scans the text once and rejects an object of more than 1,000 keys, or nesting deeper than 200 levels, in a few milliseconds and without parsing.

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

Properties are assigned in the order of the catalog, never in the order of the document's keys, and a component's contract can name properties to assign last (`assignLast`; for `ae-grid`: `view`, `selectedRowIds`, `ranges`, which need the columns, rows and `rowId` they refer to). Two documents that differ only in key order render the same.

Elements receive values of their own: each structured property is copied once more for the element, so an element that changes its data changes neither the caller's object nor the validated copy. `result.document` is the frozen copy the render used.

## Data grids

A document can describe a whole `<ae-grid>`: columns, rows, sort, filters and pinned columns. `@aetherui-kit/agent` knows the grid's contract but does not load the grid, which is an optional peer. Install `@aetherui-kit/grid` and register the element in the host, as for core components:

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

Every structured property (`columns`, `data`, `sort`, `filters`, `group`, `ranges`, `tree`, `clipboardOptions`, `view`, `selectedRowIds`) is assigned as a property, never as an attribute or HTML. Before anything is rendered, each is checked against a schema, down to every column key, editor rule and cell:

| Limit | Value |
| --- | --- |
| Columns | 200 |
| Inline rows (row objects, or values per columnar column) | 5,000 |
| Cell values in `data` | 100,000 |
| Cell value | string of at most 2,000 characters, number, boolean or `null` |
| Column `id`, `field`, `header`, `readOnlyField`, `ariaLabel`, `tree.parentField` | 200 characters |
| Column `width`, `minWidth`, `maxWidth`, `view.columnWidths` | 24–4000 |
| `rowHeight`, `headerHeight` | 16–400 |
| Sort keys | 16 |
| Filter text, `quickFilter` | 1,000 characters |
| Values in a set filter | 1,000 |
| Number filter operand | a number, or a decimal string of at most 64 characters |
| Group levels (`group`, `view.group`) | 8 |
| `view.expansion.toggled` | 1,000 key paths of at most 8 keys; a text key at most 500 characters |
| Cell ranges (`ranges`, `view.ranges`) | 64; row indices 0–1,000,000 |
| Editor `options` | 200 per column; value and label at most 200 characters |
| Editor `maxLength` | 1–10,000 |
| Editor `pattern` | 256 characters, screened (see below) |
| Values in `columns` altogether | 20,000 |

A document that needs more rows than this is a job for the host application, which can assign `data` on the rendered element itself.

Unknown keys are rejected at every level (`unknown-property`), so a column or an editor cannot carry a renderer, a validator, a formatter string or any key the grid does not define; formatting and editing rules are data such as `{ kind: 'currency', currency: 'USD' }` and `{ kind: 'number', min: 0 }`. Wrong types, unknown column types, formats, aggregates, editor kinds and filter operators, a missing column `id`, and anything that is not JSON data (functions, DOM nodes, class instances, nested objects as cell values) give `invalid-property`. So does `{ kind: 'invalid' }`, the filter the grid itself keeps for one it could not read. Sizes and numbers outside the table above give `limit-exceeded`. The keys `__proto__`, `constructor` and `prototype`, and field names that pass through them, give `unsafe-key`. Each issue has a path such as `$.root.props.columns[2].width`; at most 20 issues are reported per property and 100 per document. Oversized lists are refused by their length, without being read.

`locale` must be a language tag `Intl` accepts (`en-US`; `en_US` is rejected), a currency format's `currency` a well-formed currency code and a date format's `timeZone` a time zone the runtime knows (`invalid-property`). The grid would fall back to its defaults without saying so; a document is told instead. The check is one of form, so that Node and every browser give the same verdict: a well-formed tag for a language the runtime has no data for (`xx-YY`) still passes and falls back to the runtime's default.

Column ids are checked across properties once every property is well-formed. Two columns with the same id give `duplicate-id`. A column id that starts with `ae-grid:` or `pivot:` gives `reserved-id`: the grid uses such ids for columns of its own (`ae-grid:select` is the checkbox column) and would drop a column that took one. When the document has `columns`, a column id in `sort`, `filters`, `group`, `ranges` or `view` (`sort`, `filters`, `columnOrder`, `columnWidths`, `pinned`, `hidden`, `group`, `ranges`) that no column declares gives `unknown-reference`. A document without `columns`, for a grid whose columns the host assigns, is not checked this way. Field names (`field`, `rowId`, `readOnlyField`, `tree.parentField`) are not column ids and are not compared with them.

### `view` or separate properties, not both

`view` replaces the whole view: sort, filters, quick filter, column order, widths, pins, hidden columns, groups, expansion, grand total, and selection and ranges when it carries them. Next to a separate `sort`, `filters`, `quickFilter`, `group` or `grandTotal`, the result would depend on which the grid is given first, so a document that sets `view` together with any of them is rejected with `conflicting-properties` at the separate property, whatever the order of the keys. The same goes for `view.selection` with `selectedRowIds` and `view.ranges` with `ranges`. Put everything in `view`, or use the separate properties without `view`. The note in the catalog entry, the schema file and the validator say the same.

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

`group` (or `view.group`) groups rows by up to 8 columns; a column's `aggregate` (`sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `first`, `last`) is shown on every group row and on the `grandTotal` row. `tree: { parentField }` shows rows as a tree instead; it needs `rowId`.

### Editing

`editable: true` on a column lets the user edit its cells, with rules in `editor`: `kind` (`text`, `number`, `date`, `boolean`, `select` with `options`), `min`, `max`, `step`, `maxLength`, `required`, `pattern` and `patternMessage`. `readOnlyField` names a boolean field that locks a row.

- **`editMode: 'request'` (the default) writes nothing.** Map `ae-grid-cell-edit` to an action; its detail is `{ rowId, rowIndex, columnId, oldValue, newValue, source }`. The application decides, and applies the change with `element.applyEdits([{ rowId, columnId, value: newValue }])` or by rendering a new document.
- **`editMode: 'apply'` is allowed in a document.** The grid then writes accepted edits and pastes into its own copy of the inline `data`. The object you passed to `renderAgentUi` and the validated copy stay as they were; read the current rows from `element.data`. The grid cannot reach any other data, refuses field paths through `__proto__`, `constructor` and `prototype`, and still fires the events.
- **One action per cell.** Delete over a cell range, and undo or redo of a write that changed many cells, fire one `ae-grid-cell-edit` per cell, so a handler receives one action for each. Collect them before calling a model.
- **A paste** is reported by `ae-grid-paste` with `{ changes, rejected, range, truncated, source }`; each change is `{ rowId, rowIndex, columnId, value, text }`. In `request` mode nothing is written. The action does not carry `applied`, which the grid sets after the event.

`editor.pattern` is a regular expression that arrives as data. The validator compiles it in unicode mode (the `u` flag) and refuses (`unsafe-pattern`) any pattern that does not compile there or that could take long to match: backreferences, lookarounds and named groups; a repeated group that contains a repetition of variable length or an alternation (`(a+)+`, `(a|ab)*`, `(a?){20}`); and patterns whose repetitions and alternatives multiply to more than 32,768 combinations (2^15, where an open-ended repetition such as `+`, `*` or `{2,}` counts as 64): two open-ended repetitions and up to three optional parts pass, three open-ended ones (`a*a*a*b`, `.*a.*b.*c`) do not. A repetition is not counted when its end is forced and nothing before it was counted: it repeats one character class and is followed by a required literal the class cannot match, as each `\w+` in `\w+@\w+\.\w+` or the first part of `[^@\s]+@[^@\s]+\.[^@\s]+`. Four open-ended repetitions are refused in any case, because the grid itself would ignore such a pattern. The slowest pattern found that passes takes about 7 ms to fail on 256 characters (it was about 70 ms on the same machine before). Unicode mode is required because without it a brace can stand for something else than it looks like: `\u{1,}` then means "one or more u" and `a{,5}` is literal text, which hides a repetition from any screen. For the same reason a repetition count of more than six digits is refused. In practice: escape only syntax characters (`\.` and `\{`, not `\-`). This is the screen `<ae-grid>` applies itself, made stricter in these points and with lookarounds and named groups refused, so a pattern the validator accepts is one the grid uses. The grid only checks text of at most 256 characters against a pattern.

### Copying

`cellSelection: 'range'` lets the user select rectangles of cells and copy them. Cell text in an agent document is written by a model, and a spreadsheet runs pasted text that starts with `=`, `+`, `-` or `@` as a formula. The renderer therefore sets `clipboardOptions.guardFormulas` to `true` on every grid it renders, and a document may not set it to `false` (`invalid-property`). A host that trusts the data can assign `element.clipboardOptions` after rendering. Exports (`exportCsv()`, `exportXlsx()`) are methods only the host calls; pass `guardFormulas: true` there too.

### Grid actions

These events can be mapped to actions: `ae-grid-select`, `ae-grid-cell-click`, `ae-grid-cell-focus`, `ae-grid-sort`, `ae-grid-filter`, `ae-grid-group`, `ae-grid-expand`, `ae-grid-column-resize`, `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`, `ae-grid-view-change`, `ae-grid-copy`, `ae-grid-paste`, `ae-grid-export` and `ae-grid-cell-edit`. Three cannot (`unknown-event`), because they fire many times for one gesture and an action usually costs a model call: `ae-grid-render` (while scrolling), `ae-grid-export-progress` (several times a second) and `ae-grid-range-change` (once per cell a drag crosses). A host that needs them listens on the rendered element.

The `detail` an action receives is a size-limited JSON copy: at most 5,000 values, 8 levels of nesting and 10,000 characters per string, without functions, DOM nodes or class instances. Within an object the plain values are copied first and lists last, and a list is cut at whole entries, so the `source`, `range` and `truncated` of a large paste survive while its `changes` are cut after about 1,000 cells. An action whose detail was cut carries `detailTruncated: true`; do not apply a cut change list as if it were complete. `preventDefault()` is not available to an action handler: to veto an edit in `apply` mode, listen to the element's own cancelable event.

Applying the document's own `view`, `sort`, `filters` or `group` is reported too; `detail.source` is `'api'` for those and `'user'` for interaction.

Give the grid an `ariaLabel`. Its full contract, with the schema of every property and an example document, is the `ae-grid` entry of `component-catalog.json`.

### Schemas for structured properties

A property in the catalog can carry a `schema` (exported types: `AgentUiValueSchema`, `AgentUiSchemaType`). The validator then checks the value against it instead of the property's type text. Schemas use this subset of JSON Schema, with the standard meaning: `type` (one or several of `string`, `number`, `integer`, `boolean`, `null`, `array`, `object`), `enum`, `const`, `minLength`, `maxLength`, `minimum`, `maximum`, `exclusiveMinimum`, `items`, `minItems`, `maxItems`, `properties`, `required`, `additionalProperties` (`false` or a schema), `propertyNames.maxLength`, `maxProperties`, and `oneOf` with `discriminator.propertyName`. The same schemas are part of `agent-ui.schema.json`, where a standard JSON Schema validator reads the extensions below as annotations; only `validateAgentUi` and the MCP server enforce them.

| Extension | Meaning | Issue code |
| --- | --- | --- |
| `x-maxValues` | Caps the number of strings, numbers, booleans and nulls inside a value | `limit-exceeded` |
| `x-keyPath: true` | The string is a field name; no dot-separated part may be `__proto__`, `constructor` or `prototype` | `unsafe-key` |
| `x-numeric: true` | The string is a decimal number (`"12.5"`, `"1e3"`) | `invalid-property` |
| `x-safePattern: true` | The string is a regular expression that compiles in unicode mode and passes the screen described under [Editing](#editing) | `unsafe-pattern` |
| `x-defines: "<kind>"` | The string declares an id of that kind; ids of a kind are unique within a component | `duplicate-id` |
| `x-ref: "<kind>"` | The string (or, in `propertyNames`, each key) names a declared id of that kind | `unknown-reference` |
| `x-reservedPrefixes: [...]` | The string must not start with one of these prefixes, which the component keeps for ids of its own | `reserved-id` |
| `x-intl: "locale" \| "currency" \| "timeZone"` | The string is a language tag, a currency code or a time zone that `Intl` accepts | `invalid-property` |

A component's catalog entry can also carry `defaults`: property values the renderer assigns when a document is silent, merged under the document's keys for an object value. It can carry `conflicts`: pairs of properties a document must not set together (`conflicting-properties`), and `assignLast`: properties the renderer assigns after all others. A property can carry `idRole` (`id` or `idrefs`) so the renderer knows to prefix it.

In `agent-ui.schema.json` every component has a closed `props` and a closed `actions` schema: a standard JSON Schema validator on its own rejects an unknown property, an unknown event, an event that cannot be an action, a reserved id, a conflicting pair, and text over the limits above. `pnpm test:agent-evals` compares the schema file with `validateAgentUi` on a few thousand generated documents. What the schema file cannot express, and only the validator enforces, is listed in the schema's description: unique ids, the text budget of a document, safe URL protocols, the `x-` extensions other than reserved prefixes, and the policy limits.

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
