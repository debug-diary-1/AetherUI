# `@aetherui-kit/mcp`

Read-only AetherUI discovery and validation for MCP hosts. The stdio server exposes:

- the full component catalog and agent document schema as resources;
- `get_component` for focused interface lookup;
- `validate_agent_ui` for the same semantic validation used by `@aetherui-kit/agent`.

The catalog covers `@aetherui-kit/core` and the `<ae-grid>` data grid of `@aetherui-kit/grid`. `get_component` with `tagName: "ae-grid"` returns the grid's contract: a JSON schema for each structured property (`columns` with formats, aggregates and editors, `data`, `sort`, `filters`, `group`, `ranges`, `tree`, `clipboardOptions`, `view`), the limits for a model-written grid (200 columns, 5,000 inline rows, 100,000 cell values, 8 group levels, 64 ranges, 200 editor options), which events can be actions, notes, and an example document of a sorted, filtered sales table with pinned columns. `validate_agent_ui` checks a grid against those schemas and limits and reports each problem with a code and a path, for example `limit-exceeded` at `$.root.props.data`, `unknown-property` at `$.root.props.columns[0].cellRenderer`, `unsafe-pattern` at `$.root.props.columns[0].editor.pattern` for a regular expression that could take long to match, or `unknown-reference` at `$.root.props.sort[0].column` for a sort on a column the document does not declare. See the "Data grids" section of the `@aetherui-kit/agent` README for the full list.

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
