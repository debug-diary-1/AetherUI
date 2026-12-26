# `@aetherui-kit/agent`

Validated rendering for agent-generated AetherUI documents. The module exposes two interfaces:

- `validateAgentUi(input, policy)` validates structure, component and property allowlists, declared events, URL protocols, depth, and node count, and the shape and size of structured properties such as a grid's columns and rows.
- `renderAgentUi(container, input, options)` validates first, replaces the container contents, and converts declared component events into structured action data.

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

`columns`, `data`, `sort`, `filters`, `view` and `selectedRowIds` are assigned as properties, never as attributes or HTML. Before anything is rendered, each is checked against a schema, down to every column key and cell:

| Limit | Value |
| --- | --- |
| Columns | 200 |
| Inline rows (row objects, or values per columnar column) | 5,000 |
| Cell values in `data` | 100,000 |
| Cell value | string of at most 2,000 characters, number, boolean or `null` |
| Column `id`, `field`, `header`, `ariaLabel` | 200 characters |
| Column `width`, `minWidth`, `maxWidth`, `view.columnWidths` | 24–4000 |
| `rowHeight`, `headerHeight` | 16–400 |
| Sort keys | 16 |
| Filter text, `quickFilter` | 1,000 characters |
| Values in a set filter | 1,000 |

A document that needs more rows than this is a job for the host application, which can assign `data` on the rendered element itself.

Unknown keys are rejected at every level (`unknown-property`), so a column cannot carry a renderer, a formatter string or any key the grid does not define; formatting is data such as `{ kind: 'currency', currency: 'USD' }`. Wrong types, unknown column types, formats and filter operators, a missing column `id`, and anything that is not JSON data (functions, DOM nodes, class instances, nested objects as cell values) give `invalid-property`. Sizes and numbers outside the table above give `limit-exceeded`. The keys `__proto__`, `constructor` and `prototype`, and field names that pass through them, give `unsafe-key`. Each issue has a path such as `$.root.props.columns[2].width`; at most 20 issues are reported per property. Oversized lists are refused by their length, without being read.

Every grid event except `ae-grid-render`, which fires while scrolling, can be mapped to an action: `ae-grid-select`, `ae-grid-cell-click`, `ae-grid-cell-focus`, `ae-grid-sort`, `ae-grid-filter`, `ae-grid-column-resize` and `ae-grid-view-change`. The `detail` an action receives is a JSON copy with at most 5,000 values, 8 levels and 2,000 characters per string. Applying the document's own `view`, `sort` or `filters` is reported too; `detail.source` is `'api'` for those and `'user'` for interaction.

Give the grid an `ariaLabel`. Its full contract, with the schema of every property and an example document, is the `ae-grid` entry of `component-catalog.json`.

### Schemas for structured properties

A property in the catalog can carry a `schema` (exported types: `AgentUiValueSchema`, `AgentUiSchemaType`). The validator then checks the value against it instead of the property's type text. Schemas use this subset of JSON Schema, with the standard meaning: `type` (one or several of `string`, `number`, `integer`, `boolean`, `null`, `array`, `object`), `enum`, `const`, `minLength`, `maxLength`, `minimum`, `maximum`, `items`, `minItems`, `maxItems`, `properties`, `required`, `additionalProperties` (`false` or a schema), `propertyNames.maxLength`, `maxProperties`, and `oneOf` with `discriminator.propertyName`. Two extensions: `x-maxValues` caps the number of strings, numbers, booleans and nulls inside a value, and `x-keyPath` marks a string as a field name that must not pass through `__proto__`, `constructor` or `prototype`. The same schemas are part of `agent-ui.schema.json`.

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
