import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAetherUiMcpServer } from '../dist/server.js';

async function withClient(run) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createAetherUiMcpServer();
  const client = new Client({ name: 'aetherui-test', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    await run(client);
  } finally {
    await client.close();
    await server.close();
  }
}

test('lists and reads canonical AetherUI resources', async () => {
  await withClient(async (client) => {
    const { resources } = await client.listResources();
    assert.deepEqual(resources.map((resource) => resource.uri).sort(), [
      'aetherui://agent-ui-schema',
      'aetherui://component-catalog',
    ]);

    const catalog = await client.readResource({ uri: 'aetherui://component-catalog' });
    const parsed = JSON.parse(catalog.contents[0].text);
    assert.ok(parsed.components.some((component) => component.tagName === 'ae-button'));
  });
});

test('looks up components and validates agent documents', async () => {
  await withClient(async (client) => {
    const component = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-button' },
    });
    assert.equal(component.isError, undefined);
    assert.equal(component.structuredContent.component.tagName, 'ae-button');

    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: {
          version: '1',
          root: { component: 'script', children: ['unsafe'] },
        },
      },
    });
    assert.equal(validation.isError, true);
    assert.equal(validation.structuredContent.ok, false);
  });
});

test('returns structured validation issues for deeply nested property values', async () => {
  let data = {};
  for (let index = 0; index < 100; index += 1) data = { child: data };

  await withClient(async (client) => {
    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: {
          version: '1',
          root: { component: 'ae-treeview', props: { data } },
        },
      },
    });

    assert.equal(validation.isError, true);
    assert.equal(validation.structuredContent.ok, false);
    assert.equal(validation.structuredContent.issues[0].code, 'limit-exceeded');
  });
});

test('forwards allowed URL protocols to the runtime validator', async () => {
  await withClient(async (client) => {
    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: {
          version: '1',
          root: { component: 'ae-breadcrumb-item', props: { href: 'ftp://example.com/file' } },
        },
        allowedUrlProtocols: ['ftp:'],
      },
    });

    assert.equal(validation.isError, undefined);
    assert.equal(validation.structuredContent.ok, true);
  });
});

test('normalizes URL protocol names without a trailing colon', async () => {
  await withClient(async (client) => {
    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: {
          version: '1',
          root: { component: 'ae-breadcrumb-item', props: { href: 'https://example.com/' } },
        },
        allowedUrlProtocols: ['https'],
      },
    });

    assert.equal(validation.isError, undefined);
    assert.equal(validation.structuredContent.ok, true);
  });
});

test('counts text nodes and rejects unknown fields through MCP validation', async () => {
  await withClient(async (client) => {
    const document = { version: '1', root: { component: 'ae-alert', children: ['Saved'] } };
    const accepted = await client.callTool({
      name: 'validate_agent_ui',
      arguments: { document, maxNodes: 2 },
    });
    assert.deepEqual(accepted.structuredContent, { ok: true, nodeCount: 2 });
    for (const arguments_ of [
      { document, maxNodes: 1 },
      { document: { ...document, html: '<b>ignored</b>' } },
    ]) {
      const rejected = await client.callTool({ name: 'validate_agent_ui', arguments: arguments_ });
      assert.equal(rejected.isError, true);
      assert.equal(rejected.structuredContent.ok, false);
    }
  });
});

test('returns the grid contract with schemas, limits and a valid example document', async () => {
  await withClient(async (client) => {
    const result = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-grid' },
    });
    assert.equal(result.isError, undefined);
    const { component } = result.structuredContent;
    assert.equal(component.package, '@aetherui-kit/grid');
    assert.equal(component.agent.register, "import '@aetherui-kit/grid/define'");
    assert.deepEqual(
      {
        maxColumns: component.agent.limits.maxColumns,
        maxInlineRows: component.agent.limits.maxInlineRows,
        maxCells: component.agent.limits.maxCells,
      },
      { maxColumns: 200, maxInlineRows: 5000, maxCells: 100000 },
    );
    assert.match(component.agent.notes.join('\n'), /ariaLabel/);

    const property = (name) => component.properties.find((entry) => entry.name === name);
    for (const name of ['ariaLabel', 'columns', 'data', 'filters', 'sort', 'view']) {
      assert.ok(property(name)?.schema, `${name} has a schema`);
    }
    assert.equal(property('columns').schema.maxItems, 200);
    assert.equal(property('columns').schema.items.additionalProperties, false);
    assert.equal(property('data').schema['x-maxValues'], 100000);
    assert.equal(property('data').attribute, null);
    for (const name of ['ae-grid-render', 'ae-grid-export-progress', 'ae-grid-range-change']) {
      assert.equal(component.events.find((event) => event.name === name).action, false, name);
    }
    for (const name of ['ae-grid-cell-edit', 'ae-grid-paste', 'ae-grid-group', 'ae-grid-expand']) {
      assert.equal(component.events.find((event) => event.name === name).action, undefined, name);
    }
    for (const name of [
      'group',
      'ranges',
      'tree',
      'editMode',
      'readOnlyField',
      'clipboardOptions',
    ]) {
      assert.ok(property(name)?.schema, `${name} has a schema`);
    }
    const column = property('columns').schema.items.properties;
    assert.equal(column.editor.properties.pattern['x-safePattern'], true);
    assert.equal(column.editor.properties.options.maxItems, 200);
    assert.equal(property('group').schema.maxItems, 8);
    assert.equal(property('ranges').schema.maxItems, 64);
    assert.deepEqual(component.agent.defaults, { clipboardOptions: { guardFormulas: true } });
    assert.match(component.agent.notes.join('\n'), /editMode: "apply"/);

    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: { document: component.agent.example, allowedComponents: ['ae-grid'] },
    });
    assert.equal(validation.isError, undefined);
    assert.deepEqual(validation.structuredContent, { ok: true, nodeCount: 1 });
  });
});

test('applies the grid schemas and limits through MCP validation', async () => {
  const grid = (props) => ({ version: '1', root: { component: 'ae-grid', props } });
  const cases = [
    [
      grid({ columns: [{ id: 'n' }], data: Array.from({ length: 5001 }, (_, n) => ({ n })) }),
      'limit-exceeded $.root.props.data',
    ],
    [
      grid({ columns: Array.from({ length: 201 }, (_, index) => ({ id: `c${index}` })) }),
      'limit-exceeded $.root.props.columns',
    ],
    [
      grid({ columns: [{ id: 'n', cellRenderer: 'p => p.value' }] }),
      'unknown-property $.root.props.columns[0].cellRenderer',
    ],
    [
      grid({ columns: [{ id: 'n', width: 1000000 }] }),
      'limit-exceeded $.root.props.columns[0].width',
    ],
    [
      grid({ filters: { n: { kind: 'text', op: 'matchesRegex', value: '(a+)+$' } } }),
      'invalid-property $.root.props.filters.n.op',
    ],
    [
      JSON.parse(
        '{"version":"1","root":{"component":"ae-grid","props":{"data":[{"__proto__":{"polluted":true}}]}}}',
      ),
      'unsafe-key $.root.props.data[0].__proto__',
    ],
    [grid({ data: [{ n: { nested: true } }] }), 'invalid-property $.root.props.data[0].n'],
    [
      grid({ columns: [{ id: 'n', editable: true, editor: { pattern: '(a+)+$' } }] }),
      'unsafe-pattern $.root.props.columns[0].editor.pattern',
    ],
    [
      grid({ columns: [{ id: 'n', editable: true, editor: { pattern: '(\\u{1,})+$' } }] }),
      'unsafe-pattern $.root.props.columns[0].editor.pattern',
    ],
    [
      grid({ columns: [{ id: 'n', editor: { validate: 'value => true' } }] }),
      'unknown-property $.root.props.columns[0].editor.validate',
    ],
    [grid({ filters: { n: { kind: 'invalid' } } }), 'invalid-property $.root.props.filters.n.kind'],
    [
      grid({ group: Array.from({ length: 9 }, (_, index) => ({ column: `c${index}` })) }),
      'limit-exceeded $.root.props.group',
    ],
    [grid({ tree: { parentField: '__proto__' } }), 'unsafe-key $.root.props.tree.parentField'],
    [
      grid({ columns: [{ id: 'n' }], sort: [{ column: 'm', direction: 'asc' }] }),
      'unknown-reference $.root.props.sort[0].column',
    ],
    [grid({ columns: [{ id: 'n' }, { id: 'n' }] }), 'duplicate-id $.root.props.columns[1].id'],
    [
      grid({ clipboardOptions: { guardFormulas: false } }),
      'invalid-property $.root.props.clipboardOptions.guardFormulas',
    ],
  ];

  await withClient(async (client) => {
    for (const [document, expected] of cases) {
      const validation = await client.callTool({
        name: 'validate_agent_ui',
        arguments: { document },
      });
      assert.equal(validation.isError, true, expected);
      assert.deepEqual(
        validation.structuredContent.issues.map(({ code, path }) => `${code} ${path}`),
        [expected],
      );
    }

    const accepted = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: grid({
          ariaLabel: 'Numbers',
          columns: [
            {
              id: 'n',
              type: 'number',
              aggregate: 'sum',
              editable: true,
              editor: { kind: 'number', min: 0, max: 10 },
            },
            { id: 'kind', editable: true, editor: { pattern: '[a-z]{1,8}' } },
          ],
          data: { columns: { n: [3, 1, 2], kind: ['a', 'b', 'a'] } },
          editMode: 'apply',
          view: {
            sort: [{ column: 'n', direction: 'asc' }],
            group: [{ column: 'kind' }],
            expansion: { default: 'expanded' },
            grandTotal: true,
          },
        }),
      },
    });
    assert.deepEqual(accepted.structuredContent, { ok: true, nodeCount: 1 });
    assert.equal({}.polluted, undefined);
  });
});

test('lists ae-grid in the catalog and schema resources', async () => {
  await withClient(async (client) => {
    const catalog = await client.readResource({ uri: 'aetherui://component-catalog' });
    const tags = JSON.parse(catalog.contents[0].text).components.map((entry) => entry.tagName);
    assert.ok(tags.includes('ae-grid'));

    const schema = JSON.parse(
      (await client.readResource({ uri: 'aetherui://agent-ui-schema' })).contents[0].text,
    );
    assert.ok(schema.$defs.node.properties.component.enum.includes('ae-grid'));
    assert.equal(schema.$defs['ae-grid.props'].properties.columns.maxItems, 200);

    const unknown = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-table' },
    });
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text, /ae-grid/);
  });
});
