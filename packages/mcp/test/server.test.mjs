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
          root: { component: 'ae-accordion', props: { value: data } },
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

test('screens the pattern of a text input through MCP validation', async () => {
  await withClient(async (client) => {
    const input = (props) => ({
      version: '1',
      root: { component: 'ae-input', props: { label: 'Code', ...props } },
    });
    const check = async (props) =>
      (await client.callTool({ name: 'validate_agent_ui', arguments: { document: input(props) } }))
        .structuredContent;
    // More passes for an input than for a grid editor: repeated groups and lookaheads at the start.
    for (const pattern of [
      '[a-z0-9]+(-[a-z0-9]+)*',
      '(\\d{1,3}\\.){3}\\d{1,3}',
      '(?=.*\\d)(?=.*[a-z]).{8,}',
      '[\\w.\\-]+@[\\w\\-]+\\.[a-z]{2,}',
    ]) {
      assert.deepEqual(await check({ pattern }), { ok: true, nodeCount: 1 }, pattern);
    }
    // A browser ignores a pattern that is not valid with the "v" flag, so it never runs.
    assert.deepEqual(await check({ pattern: '[\\w.-]+' }), { ok: true, nodeCount: 1 });
    // One that the "v" flag reads differently is refused, and the message says why.
    const setOperation = await check({ pattern: '[a&&b]+' });
    assert.equal(setOperation.issues.length, 1);
    assert.equal(setOperation.issues[0].code, 'unsafe-pattern');
    assert.match(setOperation.issues[0].message, /"v" flag.*set operations/);
    for (const pattern of ['(a+)+', '(\\w+\\s?)*', '.+@.+\\..+', 'a(?=b)', '[ --a]']) {
      const refused = await check({ pattern });
      assert.deepEqual(
        refused.issues.map((issue) => `${issue.code} ${issue.path}`),
        ['unsafe-pattern $.root.props.pattern'],
        pattern,
      );
    }
    assert.equal((await check({ pattern: '\\d+', value: '1'.repeat(256) })).ok, true);
    assert.deepEqual(
      (await check({ pattern: '\\d+', value: '1'.repeat(257) })).issues.map(
        (issue) => `${issue.code} ${issue.path}`,
      ),
      ['limit-exceeded $.root.props.value'],
    );
    assert.deepEqual(
      (await check({ pattern: '\\d+', defaultValue: '1'.repeat(257) })).issues.map(
        (issue) => `${issue.code} ${issue.path}`,
      ),
      ['limit-exceeded $.root.props.defaultValue'],
    );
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
    for (const name of [
      'ae-grid-render',
      'ae-grid-export-progress',
      'ae-grid-range-change',
      'ae-grid-status-change',
      'ae-grid-rows-request',
      'ae-grid-filter-values-request',
    ]) {
      assert.equal(component.events.find((event) => event.name === name).action, false, name);
    }
    for (const name of [
      'ae-grid-cell-edit',
      'ae-grid-paste',
      'ae-grid-group',
      'ae-grid-expand',
      'ae-grid-pivot',
      'ae-grid-detail-toggle',
      'ae-grid-column-group-toggle',
      'ae-grid-row-move',
      'ae-grid-tree-issues',
      'ae-grid-cut',
    ]) {
      assert.equal(component.events.find((event) => event.name === name).action, undefined, name);
    }
    for (const name of [
      'group',
      'ranges',
      'tree',
      'editMode',
      'readOnlyField',
      'clipboardOptions',
      'pivot',
      'aggregates',
      'columnGroups',
      'pinnedRows',
      'detail',
    ]) {
      assert.ok(property(name)?.schema, `${name} has a schema`);
    }
    // Flags with an attribute are in the contract by their type; host-only properties are not.
    for (const name of ['rowNumbers', 'rowDrag', 'statusBar', 'autoColumns', 'emptyValues']) {
      assert.ok(property(name), name);
    }
    for (const name of ['remote', 'messages', 'treeIssues', 'allowCustomCells', 'formulaIssues']) {
      assert.equal(property(name), undefined, name);
    }
    assert.deepEqual(Object.keys(component.agent.hostOnly), [
      'remote',
      'messages',
      'allowCustomCells',
      'allowCustomEditors',
      'allowCustomFilters',
      'allowCustomHeaders',
      'allowCustomToolPanels',
      'allowCustomStatusItems',
      'allowCustomMenuItems',
      'allowCustomOverlays',
      'statusItems',
      'overlays',
    ]);
    // The third wave: data properties, the rules between columns and rows, and their events.
    for (const name of [
      'contextMenu',
      'find',
      'notes',
      'fillHandle',
      'editBatch',
      'advancedFilter',
      'advancedFilterBar',
      'rowFilter',
      'sideBar',
    ]) {
      assert.ok(property(name), name);
    }
    const columnKeys = property('columns').schema.items.properties;
    assert.equal(columnKeys.formula['x-formula'], true);
    assert.deepEqual(
      columnKeys.cell.oneOf.map((variant) => variant.properties.kind.const),
      ['text', 'link', 'badge', 'progress', 'rating', 'boolean', 'image', 'sparkline', 'button'],
    );
    assert.equal(columnKeys.editor.properties.asyncOptions, undefined);
    assert.equal(columnKeys.editor.properties.multiple, undefined);
    assert.deepEqual(component.agent.columnRules.formulas, {
      key: 'formula',
      maxColumns: 64,
      maxDepth: 16,
      maxWork: 500000000,
      maxRowWork: 2097152,
      assumedRows: 5000,
      assumedTextLength: 64,
    });
    assert.deepEqual(
      component.agent.columnRules.addresses.map((rule) => `${rule.kind} ${rule.accepts}`),
      ['link link', 'image inline-image'],
    );
    assert.deepEqual(
      {
        notes: property('notes').schema.maxItems,
        rowFilterIds: property('rowFilter').schema.properties.ids.maxItems,
        menuItems: property('contextMenu').schema.properties.items['x-maxListItems'],
        advancedEntries: property('advancedFilter').schema['x-maxObjects'],
      },
      { notes: 1000, rowFilterIds: 10000, menuItems: 100, advancedEntries: 199 },
    );
    const offered = component.events.filter((event) => event.action !== false);
    for (const name of [
      'ae-grid-context-menu-action',
      'ae-grid-cell-action',
      'ae-grid-note-change',
      'ae-grid-edits-commit',
      'ae-grid-fill',
      'ae-grid-find',
      'ae-grid-formula-issues',
      'ae-grid-aggregate-change',
    ]) {
      assert.ok(
        offered.some((event) => event.name === name),
        name,
      );
    }
    for (const name of [
      'ae-grid-context-menu',
      'ae-grid-editor-options-request',
      'ae-grid-page-change',
      'ae-grid-row-drop',
      'ae-grid-chart-render',
    ]) {
      assert.ok(!offered.some((event) => event.name === name), name);
    }
    assert.deepEqual([component.events.length, offered.length], [47, 31]);
    assert.match(component.agent.hostOnly.remote, /row requests/);
    assert.deepEqual(
      {
        pivotRows: property('pivot').schema.properties.rows.maxItems,
        pivotValues: property('pivot').schema.properties.values.maxItems,
        pivotColumns: property('pivot').schema.properties.maxColumns.maximum,
        columnGroups: property('columnGroups').schema['x-maxObjects'],
        columnGroupEntries: property('columnGroups').schema['x-maxListItems'],
        pinnedRows: property('pinnedRows').schema.properties.top.maxItems,
        detailFields: property('detail').schema.properties.fields.maxItems,
      },
      {
        pivotRows: 8,
        pivotValues: 20,
        pivotColumns: 1900,
        columnGroups: 500,
        columnGroupEntries: 6000,
        pinnedRows: 50,
        detailFields: 100,
      },
    );
    assert.deepEqual(Object.keys(property('detail').schema.properties), [
      'template',
      'fields',
      'height',
      'maxHeight',
    ]);
    assert.match(component.agent.notes.join('\n'), /Only the host application can set `remote`/);
    const column = property('columns').schema.items.properties;
    assert.equal(column.editor.properties.pattern['x-safePattern'], 'grid');
    // A searchable list takes a thousand choices, a native select two hundred.
    assert.equal(column.editor.properties.options.maxItems, 1000);
    assert.deepEqual(column.editor.if.properties, { kind: { enum: ['select'] } });
    assert.equal(column.editor.then.properties.options.maxItems, 200);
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
    // The example shows what a listing is read for: columns, rows, a view, pages and a chart.
    const shown = component.agent.example.root.props;
    for (const name of ['columns', 'data', 'view', 'pagination', 'charts']) {
      assert.ok(shown[name] !== undefined, `the example sets "${name}"`);
    }
    assert.deepEqual(Object.keys(shown.view), ['sort', 'filters', 'pinned']);
    assert.deepEqual(
      shown.charts.map((chart) => [chart.id, chart.type, chart.category, chart.series]),
      [['amount-by-region', 'bar', 'region', ['amount']]],
    );
  });
});

test('returns the fourth-wave contract and applies its rules through MCP validation', async () => {
  await withClient(async (client) => {
    const result = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-grid' },
    });
    const { component } = result.structuredContent;
    const property = (name) => component.properties.find((entry) => entry.name === name);
    // Paging, charts and merged cells are data with schemas; the switches are booleans.
    for (const name of ['pagination', 'charts']) assert.ok(property(name)?.schema, name);
    for (const name of ['charting', 'rowDrop', 'fillDoubleClick']) assert.ok(property(name), name);
    const column = property('columns').schema.items.properties;
    for (const name of ['rowSpan', 'colSpan', 'filterMode']) assert.ok(column[name], name);
    assert.deepEqual(Object.keys(property('view').schema.properties.pagination.properties), [
      'page',
      'pageSize',
    ]);
    // What a document may not write is there with its reason, for a model to read.
    assert.match(component.agent.notProperties.pageSize, /`pagination: \{ page, pageSize \}`/);
    assert.match(component.agent.notProperties.registerFilter, /registered by code in the page/);
    assert.match(component.agent.hostOnly.allowCustomEditors, /registered in code/);
    assert.equal(column.headerCell, undefined);
    const columnSchema = property('columns').schema.items;
    assert.match(columnSchema['x-refusedKeys'].headerCell, /registered/);
    assert.match(column.editor['x-refusedKeys'].name, /kind: "custom"/);
    assert.match(column.editor.properties.kind['x-refusedValues'].custom, /registered/);
    assert.match(
      property('filters').schema.additionalProperties['x-refusedValues'].custom,
      /Write the built-in filter itself/,
    );
    assert.match(property('detail').schema['x-refusedKeys'].remote, /only code in the page/);
    assert.match(property('view').schema['x-refusedKeys'].page, /view\.pagination/);
    assert.deepEqual(component.agent.columnRules.charts, {
      lists: [['charts'], ['view', 'charts']],
      maxMarks: 5000,
      defaultCategories: 100,
      assumedPivotSeries: 20,
      generatedPrefix: 'pivot:',
    });
    assert.deepEqual(component.agent.columnRules.spans, {
      rowKey: 'rowSpan',
      columnKey: 'colSpan',
      rulesKey: 'rules',
      fieldKey: 'field',
      withinKey: 'within',
      maxRun: 8192,
      maxWork: 262144,
      maxTests: 4096,
      // Which columns the grid lays out: only those count.
      shown: {
        hiddenKey: 'hidden',
        viewKey: 'view',
        viewHiddenKey: 'hidden',
        orderKey: 'columnOrder',
        groupsKey: 'columnGroups',
        childrenKey: 'children',
        foldableKey: 'collapsible',
        showsKey: 'collapsedShows',
        foldedKey: 'collapsedColumnGroups',
        everyColumnWhen: [['pivot'], ['view', 'pivot']],
      },
    });
    assert.deepEqual(component.agent.columnRules.outsideRows, ['rowDrop']);
    assert.match(component.agent.notes.join('\n'), /Components of the page are not available/);

    const columns = [
      { id: 'id' },
      { id: 'region' },
      { id: 'amount', type: 'number' },
      { id: 'units', type: 'number' },
    ];
    const grid = (props) => ({
      version: '1',
      root: { component: 'ae-grid', props: { ariaLabel: 'Orders', columns, ...props } },
    });
    const chart = { id: 'by-region', type: 'column', category: 'region', series: ['amount'] };
    const accepted = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: grid({
          pagination: { pageSize: 25, pageSizes: [25, 50] },
          charting: true,
          charts: [chart],
          group: [{ column: 'region', limit: 5 }],
          filters: {
            amount: {
              kind: 'combined',
              condition: { kind: 'number', op: 'gt', value: 100 },
              set: { kind: 'set', values: [200, 300] },
            },
          },
          view: { pagination: { page: 2 } },
        }),
      },
    });
    assert.deepEqual(accepted.structuredContent, { ok: true, nodeCount: 1 });
    // The keys of this round that a document may write.
    const dated = [...columns, { id: 'day', type: 'date' }];
    const written = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: grid({
          columns: dated,
          charts: [
            { id: 'trend', type: 'line', category: 'day', series: ['amount'], axis: 'time' },
            { ...chart, filterByCategory: true },
            { ...chart, id: 'share', type: 'donut' },
          ],
        }),
      },
    });
    assert.deepEqual(written.structuredContent, { ok: true, nodeCount: 1 });
    assert.deepEqual(
      component.agent.requires.map((rule) => [rule.property, rule.key ?? '', rule.needs.length]),
      [
        ['view', 'pagination', 1],
        ['charts', '', 2],
        ['view', 'charts', 2],
      ],
    );
    // The cancelable event of an export stays with the page.
    const exportStart = component.events.find((event) => event.name === 'ae-grid-export-start');
    assert.equal(exportStart.action, false);

    for (const [props, expected, said] of [
      [
        { pageSize: 25 },
        'unknown-property $.root.props.pageSize',
        /`pagination: \{ page, pageSize \}`/,
      ],
      [{ view: { page: 2 } }, 'unknown-property $.root.props.view.page', /view\.pagination/],
      [
        { remote: { pagination: true } },
        'unknown-property $.root.props.remote',
        /set `pagination`/,
      ],
      [
        { allowCustomFilters: true },
        'unknown-property $.root.props.allowCustomFilters',
        /host application/,
      ],
      [
        {
          filters: {
            amount: {
              kind: 'custom',
              name: 'slider',
              model: 1,
              filter: { kind: 'number', op: 'gt', value: 1 },
            },
          },
        },
        'invalid-property $.root.props.filters.amount.kind',
        /registered/,
      ],
      [
        { columns: [...columns, { id: 'x', editor: { kind: 'custom' } }] },
        'invalid-property $.root.props.columns[4].editor.kind',
        /registered/,
      ],
      [
        { statusItems: [{ kind: 'custom', name: 'clock' }] },
        'unknown-property $.root.props.statusItems',
        /host application/,
      ],
      [
        { charts: [{ ...chart, id: undefined }] },
        'invalid-property $.root.props.charts[0].id',
        /./,
      ],
      [
        { charts: [{ ...chart, series: ['region'] }] },
        'invalid-property $.root.props.charts[0].series[0]',
        /does not hold numbers/,
      ],
      [
        {
          charts: [
            { ...chart, series: ['amount', 'units'], maxCategories: 2000 },
            {
              ...chart,
              id: 'b',
              series: ['amount', 'units', 'id'],
              aggregate: 'count',
              maxCategories: 2000,
            },
          ],
        },
        'limit-exceeded $.root.props.charts[1]',
        /asks for 6,000/,
      ],
      [
        { pagination: { pageSize: 25, page: 3 }, view: { sort: [] } },
        'conflicting-properties $.root.props.view',
        /view\.pagination\.page/,
      ],
      [
        { columns: [...columns, { id: 'picture', cell: { kind: 'image' } }], rowDrop: true },
        'unsafe-url $.root.props.columns[4].cell',
        /dropped row/,
      ],
      [
        {
          columns: [
            ...Array.from({ length: 30 }, (_, index) => ({ id: `m${index}`, rowSpan: true })),
            ...Array.from({ length: 10 }, (_, index) => ({
              id: `s${index}`,
              colSpan: {
                rules: Array.from({ length: 20 }, () => ({
                  when: { kind: 'text', op: 'equals', value: 'x' },
                  span: 2,
                })),
              },
            })),
          ],
        },
        'limit-exceeded $.root.props.columns[0].rowSpan',
        /230 checks for every row here.*a merged cell covers at most 1,024 rows/,
      ],
      // This round: what the grid would ignore, or draw as something else, without a word.
      [
        { columns: [...columns, { id: 'both', rowSpan: true, colSpan: 2 }] },
        'conflicting-properties $.root.props.columns[4].colSpan',
        /"colSpan" cannot be set together with "rowSpan" here/,
      ],
      [
        { view: { pagination: { page: 2 } } },
        'invalid-property $.root.props.view.pagination',
        /"view\.pagination" needs "pagination" to be set/,
      ],
      [
        { charts: [{ id: 'totals', source: 'pivot' }] },
        'invalid-property $.root.props.charts[0].source',
        /needs "pivot\.rows" and "pivot\.values", or "view\.pivot\.rows" and "view\.pivot\.values" to be set/,
      ],
      [
        { pivot: { rows: [{ column: 'region' }] }, charts: [{ id: 'totals', source: 'pivot' }] },
        'invalid-property $.root.props.charts[0].source',
        /stays empty without them/,
      ],
      [
        {
          pivot: {
            rows: [{ column: 'region' }],
            values: [{ column: 'amount' }, { column: 'units' }],
          },
          charts: [{ id: 'totals', source: 'pivot', type: 'pie' }],
        },
        'invalid-property $.root.props.charts[0].type',
        /this pivot has several/,
      ],
      [
        { charts: [{ ...chart, type: 'pie', series: ['amount', 'units'] }] },
        'invalid-property $.root.props.charts[0].series[1]',
        /A pie chart draws one series/,
      ],
      [
        { charts: [{ ...chart, type: 'line', axis: 'time' }] },
        'invalid-property $.root.props.charts[0].axis',
        /must name a column with type: "date"/,
      ],
      [
        { charts: [{ ...chart, type: 'bar', axis: 'time' }] },
        'conflicting-properties $.root.props.charts[0].axis',
        /a time axis is for the chart types/,
      ],
      [
        { charts: [{ ...chart, filterByCategory: true, aggregate: 'none' }] },
        'conflicting-properties $.root.props.charts[0].filterByCategory',
        /only in a chart that groups all rows/,
      ],
      [
        { columns: [...columns, { id: 'trend', cell: { kind: 'sparkline', xAxis: 'time' } }] },
        'unknown-property $.root.props.columns[4].cell.xAxis',
        /points with an x/,
      ],
      [{ font: 'AAEAAAAL' }, 'unknown-property $.root.props.font', /An option of `exportPdf\(\)`/],
    ]) {
      const refused = await client.callTool({
        name: 'validate_agent_ui',
        arguments: { document: JSON.parse(JSON.stringify(grid(props))) },
      });
      const issue = refused.structuredContent.issues[0];
      assert.equal(`${issue.code} ${issue.path}`, expected);
      assert.match(issue.message, said, expected);
    }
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
    [grid({ remote: { blockSize: 100 } }), 'unknown-property $.root.props.remote'],
    [grid({ allowCustomCells: true }), 'unknown-property $.root.props.allowCustomCells'],
    [
      grid({ columns: [{ id: 'n', cell: { kind: 'custom', name: 'x' } }] }),
      'invalid-property $.root.props.columns[0].cell.kind',
    ],
    [
      grid({
        columns: [{ id: 'logo', cell: { kind: 'image' } }],
        data: [{ logo: 'https://tracker.example/pixel.gif' }],
      }),
      'unsafe-url $.root.props.data[0].logo',
    ],
    [
      grid({
        columns: [{ id: 'n', cell: { kind: 'link', hrefTemplate: 'javascript:alert({n})' } }],
      }),
      'unsafe-url $.root.props.columns[0].cell.hrefTemplate',
    ],
    [
      grid({
        columns: [{ id: 'n', cell: { kind: 'link' } }],
        data: [{ n: 'data:text/html,<script>alert(1)</script>' }],
      }),
      'unsafe-url $.root.props.data[0].n',
    ],
    [
      grid({ columns: [{ id: 'n' }, { id: 'f', formula: '=SUM(A1:A9)' }] }),
      'invalid-property $.root.props.columns[1].formula',
    ],
    [
      grid({ columns: [{ id: 'n' }, { id: 'f', formula: `${'('.repeat(60)}1${')'.repeat(60)}` }] }),
      'limit-exceeded $.root.props.columns[1].formula',
    ],
    [
      grid({ columns: [{ id: 'b' }, { id: 'a', formula: '[a] + [b]' }] }),
      'invalid-property $.root.props.columns[1].formula',
    ],
    [
      grid({
        columns: [
          { id: 't' },
          { id: 'long', type: 'text', formula: `CONCAT(${Array(16).fill('[t]').join(',')})` },
          { id: 'f', formula: Array(100).fill('[long]').join('+') },
        ],
        data: Array.from({ length: 100 }, () => ({ t: `${'1'.repeat(1999)}x` })),
      }),
      'limit-exceeded $.root.props.columns[2].formula',
    ],
    // One row is enough when one row is more than the grid computes: seventeen changes of
    // case over 32,000 characters with letters beyond U+00FF, at four steps a character.
    [
      grid({
        columns: [
          { id: 't' },
          { id: 'long', type: 'text', formula: `CONCAT(${Array(16).fill('[t]').join(',')})` },
          { id: 'f', formula: `LEN(${'UPPER('.repeat(17)}[long]${')'.repeat(17)})` },
        ],
        data: [{ t: 'ж'.repeat(2000) }],
      }),
      'limit-exceeded $.root.props.columns[2].formula',
    ],
    [
      grid({
        columns: [{ id: 'n', editable: true, editor: { kind: 'richSelect', asyncOptions: true } }],
      }),
      'unknown-property $.root.props.columns[0].editor.asyncOptions',
    ],
    [
      grid({ contextMenu: { items: [{ id: 'run', label: 'Run', onSelect: 'alert(1)' }] } }),
      'unknown-property $.root.props.contextMenu.items[0].onSelect',
    ],
    [
      grid({
        columns: [{ id: 'n' }],
        notes: Array.from({ length: 1001 }, () => ({ rowId: 1, columnId: 'n', text: 'x' })),
      }),
      'limit-exceeded $.root.props.notes',
    ],
    [
      grid({ rowFilter: { ids: Array.from({ length: 10001 }, (_, id) => id) } }),
      'limit-exceeded $.root.props.rowFilter.ids',
    ],
    [grid({ messages: { menuSortAsc: 'x' } }), 'unknown-property $.root.props.messages'],
    [
      grid({ detail: { template: 'keyValue', fields: ['n'], columns: [{ id: 'n' }] } }),
      'unknown-property $.root.props.detail.columns',
    ],
    [
      grid({ pivot: { values: Array.from({ length: 21 }, () => ({ column: 'n' })) } }),
      'limit-exceeded $.root.props.pivot.values',
    ],
    [
      grid({ pivot: { rows: [{ column: 'n' }] }, group: [{ column: 'n' }] }),
      'conflicting-properties $.root.props.group',
    ],
    [
      grid({ columns: [{ id: 'n' }], pivot: { rows: [{ column: 'pivot:rows' }] } }),
      'unknown-reference $.root.props.pivot.rows[0].column',
    ],
    [
      grid({
        columnGroups: Array.from({ length: 501 }, (_, n) => ({ id: `g${n}`, children: [] })),
      }),
      'limit-exceeded $.root.props.columnGroups',
    ],
    [
      grid({
        columnGroups: [
          { id: 'a', children: Array.from({ length: 3000 }, () => 'n') },
          { id: 'b', children: Array.from({ length: 3000 }, () => 'n') },
        ],
      }),
      'limit-exceeded $.root.props.columnGroups',
    ],
    [
      grid({ pinnedRows: { top: Array.from({ length: 51 }, (_, n) => n) } }),
      'limit-exceeded $.root.props.pinnedRows.top',
    ],
    [
      JSON.parse(
        '{"version":"1","root":{"component":"ae-grid","props":{"pinnedRows":{"top":[{"__proto__":{"polluted":true}}]}}}}',
      ),
      'unsafe-key $.root.props.pinnedRows.top[0].__proto__',
    ],
    [
      grid({ columns: [{ id: 'n', conditional: [{ when: 'value > 1', tone: 'info' }] }] }),
      'invalid-property $.root.props.columns[0].conditional[0].when',
    ],
    [
      grid({
        filters: {
          n: {
            kind: 'compound',
            join: 'and',
            conditions: Array.from({ length: 3 }, () => ({ kind: 'number', op: 'gt', value: 1 })),
          },
        },
      }),
      'limit-exceeded $.root.props.filters.n.conditions',
    ],
    [grid({ columns: [{ id: 'ae-grid:rownum' }] }), 'reserved-id $.root.props.columns[0].id'],
    [grid({ tree: {} }), 'invalid-property $.root.props.tree'],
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

    // The host-only properties say why, through MCP as in the library.
    const remote = await client.callTool({
      name: 'validate_agent_ui',
      arguments: { document: grid({ remote: { rowCount: 10 } }) },
    });
    assert.match(
      remote.structuredContent.issues[0].message,
      /can only be set by the host application.*row requests/,
    );

    const secondWave = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: grid({
          ariaLabel: 'Sales',
          rowId: 'order',
          rowNumbers: true,
          statusBar: true,
          columns: [
            { id: 'order', type: 'number' },
            { id: 'region' },
            { id: 'quarter' },
            {
              id: 'amount',
              type: 'number',
              flex: 1,
              conditional: [{ when: { op: 'lt', value: 0 }, tone: 'negative', bold: true }],
            },
          ],
          data: [{ order: 1, region: 'North', quarter: 'Q1', amount: 10 }],
          detail: { template: 'keyValue', fields: ['region', { field: 'amount', label: 'Sum' }] },
          pinnedRows: { bottom: [{ region: 'Total', amount: 10 }] },
          view: {
            pivot: {
              rows: [{ column: 'region' }],
              columns: [{ column: 'quarter' }],
              values: [{ column: 'amount', aggregate: 'sum' }],
              rowTotals: true,
            },
            sort: [{ column: 'pivot:total:amount:sum', direction: 'desc' }],
            detailExpanded: [1],
          },
        }),
      },
    });
    assert.deepEqual(secondWave.structuredContent, { ok: true, nodeCount: 1 });

    // One sort list for the table and the pivot, and a rule measured against another column.
    const tips = (props) =>
      grid({
        ariaLabel: 'Trips',
        columns: [
          { id: 'fare', type: 'number' },
          {
            id: 'tip',
            type: 'number',
            conditional: [{ when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' }],
          },
        ],
        data: [{ fare: 40, tip: 10 }],
        ...props,
      });
    const pivotKeys = (count) =>
      Array.from({ length: count }, (_, index) => ({
        column: `pivot:["k${index}"]:fare:sum`,
        direction: 'desc',
      }));
    const waiting = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: tips({ sort: [{ column: 'fare', direction: 'asc' }, ...pivotKeys(16)] }),
      },
    });
    assert.deepEqual(waiting.structuredContent, { ok: true, nodeCount: 1 });
    for (const [document, expected] of [
      [tips({ sort: pivotKeys(17) }), 'limit-exceeded $.root.props.sort'],
      [
        tips({ sort: [{ column: `pivot:${'x'.repeat(19_995)}`, direction: 'asc' }] }),
        'limit-exceeded $.root.props.sort[0].column',
      ],
      [
        tips({
          columns: [
            { id: 'fare', type: 'number' },
            {
              id: 'tip',
              conditional: [{ when: { op: 'contains', value: '1' }, of: 'fare', bold: true }],
            },
          ],
        }),
        'invalid-property $.root.props.columns[1].conditional[0].when.op',
      ],
      [
        tips({
          columns: [
            {
              id: 'tip',
              conditional: [{ when: { op: 'gte', value: 0.2 }, of: 'fare', bold: true }],
            },
          ],
        }),
        'unknown-reference $.root.props.columns[0].conditional[0].of',
      ],
      [
        tips({ filters: { tip: { kind: 'number', op: 'top', value: 1_000_000_001 } } }),
        'limit-exceeded $.root.props.filters.tip.value',
      ],
      [
        tips({
          filters: {
            tip: {
              kind: 'compound',
              join: 'or',
              conditions: [{ kind: 'number', op: 'bottom', value: 3 }],
            },
          },
        }),
        'invalid-property $.root.props.filters.tip.conditions[0].op',
      ],
    ]) {
      const refused = await client.callTool({
        name: 'validate_agent_ui',
        arguments: { document },
      });
      const issue = refused.structuredContent.issues[0];
      assert.equal(`${issue.code} ${issue.path}`, expected);
    }
    const ranked = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: tips({ filters: { tip: { kind: 'number', op: 'top', value: 1_000_000_000 } } }),
      },
    });
    assert.equal(ranked.structuredContent.ok, true);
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

test('returns the range of a numeric property and refuses a number outside it', async () => {
  await withClient(async (client) => {
    const component = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-pagination' },
    });
    const range = (name) =>
      component.structuredContent.component.properties.find((property) => property.name === name)
        .schema;
    assert.deepEqual(range('siblingCount'), { type: 'integer', minimum: 0, maximum: 10 });
    assert.deepEqual(range('totalPages'), {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    });
    assert.deepEqual(range('currentPage'), {
      type: 'integer',
      minimum: 1,
      maximum: Number.MAX_SAFE_INTEGER,
    });

    const pagination = (props) => ({
      version: '1',
      root: { component: 'ae-pagination', props: { ariaLabel: 'Pages', ...props } },
    });
    const validate = async (document) =>
      (await client.callTool({ name: 'validate_agent_ui', arguments: { document } }))
        .structuredContent;
    assert.equal((await validate(pagination({ totalPages: 90, siblingCount: 10 }))).ok, true);

    const many = await validate(pagination({ totalPages: 2_400_000, siblingCount: 310_000 }));
    assert.equal(many.ok, false);
    assert.deepEqual(
      many.issues.map(({ code, path, message }) => [code, path, message]),
      [['limit-exceeded', '$.root.props.siblingCount', 'Number must be between 0 and 10.']],
    );
    const half = await validate(pagination({ totalPages: 8.5 }));
    assert.deepEqual(
      half.issues.map(({ code, path }) => [code, path]),
      [['invalid-property', '$.root.props.totalPages']],
    );
    const long = await validate({
      version: '1',
      root: { component: 'ae-toast', props: { message: 'Saved', duration: 2_147_483_648 } },
    });
    assert.deepEqual(
      long.issues.map(({ code, path, message }) => [code, path, message]),
      [['limit-exceeded', '$.root.props.duration', 'Number must be between 0 and 2147483647.']],
    );
  });
});

test('explains an export option written inside a property of the grid', async () => {
  await withClient(async (client) => {
    const validation = await client.callTool({
      name: 'validate_agent_ui',
      arguments: {
        document: {
          version: '1',
          root: {
            component: 'ae-grid',
            props: {
              ariaLabel: 'Orders',
              columns: [{ id: 'id' }],
              data: [{ id: 'o-1' }],
              pagination: { pageSize: 25, maxPages: 12 },
            },
          },
        },
      },
    });
    assert.equal(validation.structuredContent.ok, false);
    const [issue] = validation.structuredContent.issues;
    assert.equal(issue.code, 'unknown-property');
    assert.equal(issue.path, '$.root.props.pagination.maxPages');
    assert.match(
      issue.message,
      /^The key "maxPages" cannot be set by a document\. An option of `exportPdf\(\)`/,
    );

    const component = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-grid' },
    });
    // The reason is the one the contract gives for the name at the top of the element.
    const reason = component.structuredContent.component.agent.notProperties.maxPages;
    assert.ok(issue.message.endsWith(reason));
  });
});

test('lists every event of the grid and marks the ones that cannot be actions', async () => {
  await withClient(async (client) => {
    const result = await client.callTool({
      name: 'get_component',
      arguments: { tagName: 'ae-grid' },
    });
    const events = result.structuredContent.component.events;
    assert.equal(events.length, 47);
    const names = events.map((event) => event.name);
    // Listed, although no document can map it: it exists to be canceled by the page.
    assert.ok(names.includes('ae-grid-export-start'));
    assert.equal(events.find((event) => event.name === 'ae-grid-export-start').action, false);
    assert.equal(events.filter((event) => event.action === false).length, 16);
    assert.ok(names.includes('ae-grid-cell-edit'));
    assert.equal(events.find((event) => event.name === 'ae-grid-cell-edit').action, undefined);
  });
});
