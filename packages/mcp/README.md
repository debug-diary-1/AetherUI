# `@aetherui-kit/mcp`

Read-only AetherUI discovery and validation for MCP hosts. The stdio server exposes:

- the full component catalog and agent document schema as resources;
- `get_component` for focused interface lookup;
- `validate_agent_ui` for the same semantic validation used by `@aetherui-kit/agent`.

The catalog covers `@aetherui-kit/core` and the `<ae-grid>` data grid of `@aetherui-kit/grid`. `get_component` with `tagName: "ae-grid"` returns the grid's contract: a JSON schema for each structured property (`columns` with formats, aggregates, editors and conditional rules, `data`, `sort`, `filters`, `group`, `ranges`, `tree`, `pivot`, `aggregates`, `columnGroups`, `pinnedRows`, `detail`, `clipboardOptions`, `pagination`, `charts`, `view`), the limits for a model-written grid (200 columns, 5,000 inline rows, 100,000 cell values, 8 group levels, 64 ranges, 200 editor options; 8 pivot row groups, 8 pivot columns and 20 values; 500 column groups on 5 levels; 50 pinned rows per band; 100 detail fields; 20 conditional rules per column), which events can be actions, which properties only the host application may set and why (`agent.hostOnly`: `remote`, `messages`, `statusItems`, `overlays` and the eight `allowCustom...` switches that let a grid run components the page registered), names a document may try that are not properties, with what to use instead (`agent.notProperties`: `page`, `pageSize` and `pageInfo` point to `pagination`), keys and values inside a property that are refused with a reason (`x-refusedKeys` and `x-refusedValues` in its schema: `headerCell`, `filterPanel`, `editor.kind: "custom"`, a `custom` filter, `detail.remote`, `view.page`), the rules between columns and rows (`agent.columnRules`: formulas that name existing columns, without a circle and within a budget of work, counted with the grid's own estimate of what a formula costs: `maxWork` steps for all calculated columns over all rows and `maxRowWork` for one row of one column, `limit-exceeded` otherwise. A column the grid itself refuses later, over rows the application assigned, is reported by `ae-grid-formula-issues` with the code `too-expensive`; link columns that resolve to http, https or mailto; image columns that read only `data:image` URLs carried by the document, and not at all in a grid that takes dropped rows; `charts`: what a chart may draw, 5,000 values, and which columns it may name; `spans`: the grid's own bound on what columns that merge rows and `colSpan` rules cost, so that no merged cell of a document is cut), what does nothing unless something else is set (`agent.requires`: the page of a view needs `pagination`, a chart of the pivot needs a pivot with rows and values), keys of one object that may not be written together (`x-notTogether` in its schema: `rowSpan` with `colSpan` on a column, a time axis on a bar chart), notes, and an example document of a sorted, filtered sales table with pinned columns, pages and a chart. `validate_agent_ui` checks a grid against those schemas and limits and reports each problem with a code and a path, for example `limit-exceeded` at `$.root.props.data`, `unknown-property` at `$.root.props.columns[0].cellRenderer`, `unsafe-pattern` at `$.root.props.columns[0].editor.pattern` for a regular expression that could take long to match, `unknown-reference` at `$.root.props.sort[0].column` for a sort on a column the document does not declare, `conflicting-properties` at `$.root.props.group` for groups next to a pivot or at `$.root.props.columns[2].colSpan` for a column that also has `rowSpan`, `invalid-property` at `$.root.props.charts[0].source` for a chart of a pivot the document does not have, or `unknown-property` at `$.root.props.remote`, with the reason in the message, for a property that is the host's to set. See the "Data grids" section of the `@aetherui-kit/agent` README for the full list.

Configure an MCP host to spawn the published binary:

```json
{
  "mcpServers": {
    "aetherui": {
      "command": "npx",
      "args": ["-y", "@aetherui-kit/mcp"]
    }
  }
}
```

The server writes only MCP protocol messages to stdout. It does not render UI, execute model output, or mutate projects.

## Limits

`validate_agent_ui` applies every limit of `@aetherui-kit/agent`: 200 characters for an id, a slot or an action identifier, 20,000 for a text child or text property, 200,000 characters of node text per document, 1,000 keys per object, 250,000 strings, numbers, booleans and nulls in all property values of a document, 100 issues per answer, and the grid limits above. Lengths count characters as JSON Schema does (Unicode code points), so the tool and `agent-ui.schema.json` agree on every length; the schema file lists under `x-validatorOnly` the rules that only the tool checks.

Numeric properties have ranges: `get_component` returns `minimum`, `maximum` and `integer` in the schema of each (`siblingCount` of `ae-pagination` is a whole number from 0 to 10, `duration` of `ae-toast` at most 2,147,483,647 ms, `rows` of `ae-textarea` from 1 to 1,000), and `validate_agent_ui` refuses a number outside its range with `limit-exceeded` and a fraction where a whole number is expected with `invalid-property`.

The entries of core option lists are checked as well: `get_component` returns a schema for the `options` of `ae-select` and `ae-autocomplete`, the `items` of `ae-combo`, the `data` of `ae-treeview` and the `pattern` of `ae-input`.

A request is one line of JSON. The server reads lines of at most **32 MiB**. That covers the grid's largest inline data (5,000 rows, 100,000 cells) up to about 300 characters a cell. A host that needs the documented maximum of 2,000 characters in every cell (about 200 MB of JSON) sets the environment variable `AETHERUI_MCP_MAX_REQUEST_BYTES`, a whole number of bytes from 1024 to 268435456 (256 MiB); the server refuses to start with a value it cannot use.

```json
{
  "mcpServers": {
    "aetherui": {
      "command": "npx",
      "args": ["-y", "@aetherui-kit/mcp"],
      "env": { "AETHERUI_MCP_MAX_REQUEST_BYTES": "268435456" }
    }
  }
}
```

A request that is too large is not read into memory. It is answered with a JSON-RPC error, and the server goes on serving:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "error": {
    "code": -32600,
    "message": "Request is larger than 32 MiB and was not read. Send less inline data, or have the host raise AETHERUI_MCP_MAX_REQUEST_BYTES.",
    "data": { "reason": "too-large", "maxBytes": 33554432 }
  }
}
```

The same error, with `reason` `too-many-keys`, answers a request that has an object of more than 100,000 keys; such a request is refused before it is parsed. That is far beyond what a document may contain (1,000 keys), so every request below it is answered by `validate_agent_ui` itself with the same issues `validateAgentUi` reports, for example `limit-exceeded` at `$.root.props` for an object of 1,001 keys. Deep nesting is never refused unread: it is parsed in linear time and answered with the validator's depth issue. The `id` is the request's own when it is a top-level member near the start or at the end of the line, otherwise `null`.

The server answers no faster than the client reads. While more than **16 MiB** of answers wait to be read, it stops reading requests, so a client that sends requests without reading the answers fills its own pipe and blocks; the server's memory stays bounded. It goes on as soon as the client has read what was waiting.

The process exits with code 0 when the client closes its input. If it has to stop for any other reason, such as a client that no longer reads its answers, it writes the reason to stderr as `aetherui-mcp: ...` and exits with code 1.

The package declares Node.js 24 or later in `engines`. It also runs on Node.js 22, which is not tested in this repository.
