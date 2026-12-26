import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectTypeAliases, resolveTypeAlias } from './artifact-helpers.mjs';

const catalog = JSON.parse(
  await readFile(new URL('../packages/core/component-catalog.json', import.meta.url), 'utf8'),
);

test('the generated catalog contains only literal public AetherUI event names', () => {
  for (const component of catalog.components) {
    for (const event of component.events) {
      assert.match(event.name, /^ae-[a-z0-9-]+$/, `${component.tagName}: ${event.name}`);
    }
  }
});

test('select metadata stays attached to the custom element declaration', () => {
  const select = catalog.components.find((component) => component.tagName === 'ae-select');

  assert.match(select.description, /select dropdown/i);
  assert.ok(select.slots.some((slot) => slot.name === ''));
  assert.ok(select.cssParts.some((part) => part.name === 'select'));
  assert.equal(
    select.events.find((event) => event.name === 'ae-select-change').type.includes('<'),
    true,
  );
});

test('catalog property contracts match their runtime value shapes', () => {
  const property = (tagName, name) =>
    catalog.components
      .find((component) => component.tagName === tagName)
      .properties.find((entry) => entry.name === name);

  assert.match(property('ae-autocomplete', 'options').type, /\[\]$/);
  assert.doesNotMatch(property('ae-autocomplete', 'options').type, /^string\|/);
  assert.match(property('ae-textarea', 'resize').type, /'vertical'/);
  assert.match(property('ae-tooltip', 'placement').type, /'top'/);
  for (const component of catalog.components) {
    for (const entry of component.properties) {
      assert.doesNotMatch(entry.type, /[\r\n]/, `${component.tagName}.${entry.name}`);
    }
  }
});

test('React declarations exclude inferred dynamic event variable names', async () => {
  const reactTypes = await readFile(
    new URL('../packages/core/react.d.ts', import.meta.url),
    'utf8',
  );

  assert.doesNotMatch(reactTypes, /onEventName/);
  assert.doesNotMatch(
    reactTypes,
    /\?: (?:Placement|Strategy|ToastPlacement|ToastVariant|AutocompleteFilterFunction|ComboFilterFunction)\b/,
  );
  assert.match(reactTypes, /import type \{[^}]*SelectOption[^}]*\} from '\.\/dist\/index\.js';/s);
  const generator = await readFile(new URL('./generate-react-types.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(generator, /AutocompleteOption, ComboItem, SelectOption, TreeNode/);
  // The generator must offer a read-only --check mode so CI and publish can
  // verify the committed declarations instead of silently rewriting them.
  assert.match(generator, /--check/);
});

test('same-named divergent aliases do not crash artifact generation', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'aetherui-aliases-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'one'));
  await mkdir(join(directory, 'two'));
  await writeFile(join(directory, 'one', 'types.ts'), "export type Placement = 'top';\n");
  await writeFile(join(directory, 'two', 'types.ts'), "export type Placement = 'bottom';\n");

  const aliases = collectTypeAliases(directory);
  assert.equal(aliases.has('Placement'), false);
  assert.equal(
    resolveTypeAlias('Placement', aliases, new Set(), join(directory, 'one', 'types.ts')),
    "'top'",
  );
  assert.equal(
    resolveTypeAlias('Placement', aliases, new Set(), join(directory, 'two', 'types.ts')),
    "'bottom'",
  );
});

test('generated entries use locale-independent codepoint ordering', () => {
  const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
  for (const component of catalog.components) {
    const names = component.properties.map((property) => property.name);
    assert.deepEqual(names, [...names].sort(compareText), component.tagName);
  }
});

test('llms resources use deployment-base-relative links', async () => {
  const llms = await readFile(new URL('../packages/docs/public/llms.txt', import.meta.url), 'utf8');

  assert.doesNotMatch(llms, /^\s*- \/\S+/m);
  assert.match(llms, /- component-catalog\.json/);
  assert.match(llms, /- getting-started\/installation\//);
});

// --- Components outside @aetherui-kit/core and their agent contracts -------------------------

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const agentCatalog = await readJson('../packages/agent/component-catalog.json');
const gridContractModule = await import('../packages/grid/agent-contract.mjs');
const gridContract = gridContractModule.default;
const grid = agentCatalog.components.find((component) => component.tagName === 'ae-grid');
const gridProperty = (name) => grid.properties.find((property) => property.name === name);

test('the core catalog lists core elements only; agent, MCP and docs catalogs add the grid', async () => {
  assert.ok(catalog.components.every((component) => component.package === '@aetherui-kit/core'));
  assert.deepEqual(catalog.sources, ['packages/core/custom-elements.json']);

  assert.equal(grid.package, '@aetherui-kit/grid');
  assert.deepEqual(agentCatalog.sources, [
    'packages/core/custom-elements.json',
    'packages/grid/custom-elements.json',
  ]);
  assert.deepEqual(
    agentCatalog.components.filter((component) => component.package === '@aetherui-kit/core'),
    catalog.components,
  );
  for (const copy of [
    '../packages/mcp/component-catalog.json',
    '../packages/docs/public/component-catalog.json',
  ]) {
    assert.deepEqual(await readJson(copy), agentCatalog, copy);
  }
});

test('the grid contract exposes JSON properties with schemas and nothing read-only', () => {
  const names = grid.properties.map((property) => property.name);
  for (const name of ['ariaLabel', 'checkboxSelection', 'columns', 'loading', 'selectionMode']) {
    assert.ok(names.includes(name), name);
  }
  // Read-only members and methods are never settable from a document.
  for (const name of [
    'rowCount',
    'totalRowCount',
    'selectedCount',
    'activeCell',
    'scrollElement',
  ]) {
    assert.ok(!names.includes(name), name);
  }
  // A property without an attribute is in the contract only when it has a schema.
  for (const property of grid.properties) {
    assert.ok(property.attribute !== null || property.schema, property.name);
  }
  // Property-only fields join the contract because the grid declares a schema for them.
  for (const name of ['data', 'filters', 'selectedRowIds', 'sort', 'view']) {
    assert.equal(gridProperty(name).attribute, null, name);
    assert.ok(gridProperty(name).schema, name);
  }
  assert.equal(gridProperty('ariaLabel').attribute, 'aria-label');
  assert.equal(gridProperty('selectionMode').type, "'none'|'single'|'multiple'");
  assert.equal(grid.agent.eventDetail, 'bounded-json');
  assert.equal(grid.events.find((event) => event.name === 'ae-grid-render').action, false);
  assert.ok(grid.events.filter((event) => event.action !== false).length >= 7);
});

test('core property-only fields stay out of the agent contract', () => {
  // Filter callbacks and similar live values have no attribute and no schema.
  for (const component of catalog.components) {
    for (const property of component.properties) {
      assert.equal(typeof property.attribute, 'string', `${component.tagName}.${property.name}`);
      assert.equal(property.schema, undefined, `${component.tagName}.${property.name}`);
    }
  }
});

test('the document schema and the validator catalog carry the grid property schemas', async () => {
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  assert.ok(schema.$defs.node.properties.component.enum.includes('ae-grid'));
  assert.deepEqual(schema.$defs.node.allOf, [
    {
      if: { required: ['component'], properties: { component: { const: 'ae-grid' } } },
      then: { properties: { props: { $ref: '#/$defs/ae-grid.props' } } },
    },
  ]);
  assert.deepEqual(
    schema.$defs['ae-grid.props'].properties.columns,
    gridProperty('columns').schema,
  );
  assert.deepEqual(Object.keys(schema.$defs['ae-grid.props'].properties).sort(), [
    'ariaLabel',
    ...Object.keys(gridContract.properties),
  ]);
  for (const copy of [
    '../packages/mcp/agent-ui.schema.json',
    '../packages/docs/public/agent-ui.schema.json',
  ]) {
    assert.deepEqual(await readJson(copy), schema, copy);
  }

  const generated = await readFile(
    new URL('../packages/agent/src/catalog.generated.ts', import.meta.url),
    'utf8',
  );
  const contracts = JSON.parse(
    generated.slice(
      generated.indexOf('componentCatalog = ') + 'componentCatalog = '.length,
      generated.lastIndexOf(' as const satisfies'),
    ),
  );
  const compact = contracts.find((component) => component.tagName === 'ae-grid');
  assert.deepEqual(compact.properties.find((property) => property.name === 'data').schema, {
    ...gridProperty('data').schema,
  });
  assert.ok(!compact.events.some((event) => event.name === 'ae-grid-render'));
  assert.ok(compact.events.every((event) => event.detail === 'bounded-json'));
  const button = contracts.find((component) => component.tagName === 'ae-button');
  assert.ok(button.events.every((event) => event.detail === undefined));
});

test('grid limits for agent documents stay within what the grid itself accepts', async () => {
  const source = async (file) =>
    readFile(new URL(`../packages/grid/src/${file}`, import.meta.url), 'utf8');
  const constant = (text, name) => {
    const match = text.match(new RegExp(`const ${name} = ([\\d_]+)`));
    assert.ok(match, `packages/grid/src no longer defines ${name}; update this test`);
    return Number(match[1].replaceAll('_', ''));
  };
  const columns = await source('internal/columns.ts');
  const viewState = await source('internal/view-state.ts');
  const format = await source('internal/format.ts');
  const element = await source('ae-grid.ts');
  const { limits } = gridContract;

  assert.ok(limits.maxColumns <= constant(columns, 'MAX_COLUMNS'));
  assert.ok(limits.minColumnWidth >= constant(columns, 'MIN_WIDTH'));
  assert.ok(limits.maxColumnWidth <= constant(columns, 'MAX_WIDTH'));
  assert.ok(limits.maxNameLength <= constant(columns, 'MAX_TEXT'));
  assert.ok(limits.maxFilterTextLength <= constant(viewState, 'MAX_FILTER_TEXT'));
  assert.ok(limits.maxSetFilterValues <= constant(viewState, 'MAX_SET_VALUES'));
  assert.ok(limits.maxSortKeys <= constant(viewState, 'MAX_SORT_KEYS'));
  assert.ok(limits.maxCellTextLength <= constant(format, 'MAX_CELL_TEXT'));
  assert.ok(limits.minRowHeight >= constant(element, 'MIN_ROW_HEIGHT'));
  assert.ok(limits.maxRowHeight <= constant(element, 'MAX_ROW_HEIGHT'));
  assert.equal(limits.maxColumns, 200);
  assert.equal(limits.maxInlineRows, 5000);
  assert.equal(limits.maxCells, 100_000);

  const grouping = await source('internal/grouping.ts');
  const ranges = await source('internal/ranges.ts');
  const editSpec = await source('internal/edit-spec.ts');
  assert.ok(limits.maxNumberTextLength <= constant(viewState, 'MAX_NUMBER_TEXT'));
  assert.ok(limits.maxGroupLevels <= constant(grouping, 'MAX_GROUP_LEVELS'));
  assert.ok(limits.maxToggledGroups <= constant(grouping, 'MAX_TOGGLED'));
  assert.ok(limits.maxGroupKeyLength <= constant(grouping, 'MAX_KEY_TEXT'));
  assert.ok(limits.maxRanges <= constant(ranges, 'MAX_RANGES'));
  assert.ok(limits.maxEditorOptions <= constant(editSpec, 'MAX_EDITOR_OPTIONS'));
  assert.ok(limits.maxNameLength <= constant(editSpec, 'MAX_LABEL'));
  assert.ok(limits.maxPatternLength <= constant(editSpec, 'MAX_PATTERN'));
  // An edited value always fits the size-limited detail of an action (10,000 characters).
  assert.ok(limits.maxEditorTextLength <= constant(editSpec, 'DEFAULT_MAX_LENGTH'));
  assert.ok(limits.maxEditorTextLength <= constant(editSpec, 'MAX_MAX_LENGTH'));
});

test('the validator screens regular expressions at least as strictly as the grid', async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
  const grid = await read('../packages/grid/src/internal/edit-spec.ts');
  const agent = await read('../packages/agent/src/pattern-screen.ts');
  // The screen in the agent package is a copy (it cannot import the optional grid). Its budget
  // constants must not be looser than the grid's; packages/agent/test/grid.test.ts compares the
  // behaviour of both on a corpus of patterns.
  const number = (text, name) => {
    const match = text.match(new RegExp(`const ${name} = ([\\d_]+)(?: \\*\\* (\\d+))?;`));
    assert.ok(match, `${name} is no longer a plain constant; update this test`);
    const base = Number(match[1].replaceAll('_', ''));
    return match[2] === undefined ? base : base ** Number(match[2]);
  };
  assert.ok(number(agent, 'MAX_PATTERN') <= number(grid, 'MAX_PATTERN'));
  assert.ok(number(agent, 'MAX_PATTERN_WAYS') <= number(grid, 'MAX_PATTERN_WAYS'));
  assert.ok(number(agent, 'WIDE_REPETITION') >= number(grid, 'WIDE_REPETITION'));
  assert.equal(number(grid, 'MAX_PATTERN_WAYS'), 2 ** 20);

  const pattern = gridContract.properties.columns.items.properties.editor.properties.pattern;
  assert.equal(pattern['x-safePattern'], true);
  assert.ok(pattern.maxLength <= number(grid, 'MAX_PATTERN'));
});

test('the grid contract screens every new kind of input and keeps noisy events out of actions', async () => {
  const grid = (await readJson('../packages/agent/component-catalog.json')).components.find(
    (component) => component.tagName === 'ae-grid',
  );
  const property = (name) => grid.properties.find((entry) => entry.name === name);

  for (const name of ['readOnlyField', 'rowId']) {
    assert.equal(property(name).schema['x-keyPath'], true, name);
  }
  assert.equal(property('tree').schema.properties.parentField['x-keyPath'], true);
  const column = property('columns').schema.items.properties;
  assert.equal(column.id['x-defines'], 'column');
  assert.equal(column.readOnlyField['x-keyPath'], true);
  assert.equal(property('sort').schema.items.properties.column['x-ref'], 'column');
  assert.equal(property('filters').schema.propertyNames['x-ref'], 'column');
  assert.deepEqual(property('editMode').schema.enum, ['request', 'apply']);
  assert.deepEqual(property('clipboardOptions').schema.properties.guardFormulas, { const: true });
  assert.deepEqual(grid.agent.defaults, { clipboardOptions: { guardFormulas: true } });

  const kinds = property('filters').schema.additionalProperties.oneOf.map(
    (variant) => variant.properties.kind.const,
  );
  assert.deepEqual(kinds, ['text', 'number', 'date', 'set']);

  const offered = grid.events.filter((event) => event.action !== false).map((event) => event.name);
  for (const name of ['ae-grid-render', 'ae-grid-export-progress', 'ae-grid-range-change']) {
    assert.ok(!offered.includes(name), name);
  }
  for (const name of ['ae-grid-cell-edit', 'ae-grid-paste', 'ae-grid-group', 'ae-grid-expand']) {
    assert.ok(offered.includes(name), name);
  }
  // An event added to the grid is a decision: an action, or listed under nonActionEvents.
  assert.equal(grid.events.length, 19, 'decide whether the new grid event may be an action');
});

test('every key of the grid public JSON types is in the agent contract or deliberately left out', async () => {
  const { default: ts } = await import('typescript');
  const path = new URL('../packages/grid/src/types.ts', import.meta.url);
  const source = ts.createSourceFile(
    'types.ts',
    await readFile(path, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const members = new Map();
  for (const statement of source.statements) {
    if (!ts.isInterfaceDeclaration(statement)) continue;
    members.set(
      statement.name.text,
      statement.members.filter(ts.isPropertySignature).map((member) => member.name.text),
    );
  }

  for (const [typeName, schema] of Object.entries(gridContractModule.publicTypes)) {
    const declared = members.get(typeName);
    assert.ok(declared, `${typeName} is no longer an interface in packages/grid/src/types.ts`);
    const leftOut = gridContract.notExposed[typeName] ?? [];
    const inSchema = Object.keys(schema.properties);
    for (const key of declared) {
      assert.ok(
        inSchema.includes(key) || leftOut.includes(key),
        `${typeName}.${key} is not in packages/grid/agent-contract.mjs. Add a schema with limits for it, or list it under notExposed.${typeName}, then run pnpm generate:agent-artifacts.`,
      );
    }
    for (const key of inSchema) {
      assert.ok(
        declared.includes(key),
        `packages/grid/agent-contract.mjs describes ${typeName}.${key}, which the type does not have.`,
      );
    }
  }
  // Every other interface is either an event detail (output) or listed as not being input.
  const uncovered = [...members.keys()].filter(
    (name) =>
      !Object.hasOwn(gridContractModule.publicTypes, name) &&
      !gridContractModule.outputTypes.includes(name) &&
      !name.endsWith('EventDetail'),
  );
  assert.deepEqual(
    uncovered,
    [],
    'packages/grid/agent-contract.mjs: add these types to publicTypes (settable from a document) or outputTypes (never input)',
  );
});

test('agent contracts cannot declare unbounded or unsupported schemas', async () => {
  const { checkAgentContract, checkValueSchema } = await import('./agent-contract-rules.mjs');
  for (const [name, schema] of Object.entries(gridContract.properties)) {
    assert.doesNotThrow(() => checkValueSchema(schema, name));
  }
  const refused = [
    [{ type: 'string' }, /maxLength/],
    [{ type: 'array', items: { type: 'number' } }, /maxItems/],
    [{ type: 'array', maxItems: 3 }, /items/],
    [{ type: 'object', properties: {} }, /additionalProperties/],
    [{ type: 'object', additionalProperties: true }, /unchecked/],
    [{ type: 'object', additionalProperties: { type: 'number' } }, /maxProperties/],
    [
      { type: 'object', maxProperties: 3, additionalProperties: { type: 'number' } },
      /propertyNames/,
    ],
    [{ type: 'string', maxLength: 5, pattern: '^a' }, /unsupported schema keyword "pattern"/],
    [{ type: 'string', maxLength: 5, 'x-safePattern': 'yes' }, /x-safePattern must be true/],
    [{ type: 'string', maxLength: 5, 'x-ref': 'Column Id' }, /x-ref must name a kind of id/],
    [
      {
        type: 'object',
        maxProperties: 3,
        propertyNames: { maxLength: 5, pattern: '^a' },
        additionalProperties: { type: 'number' },
      },
      /propertyNames supports maxLength and x-ref only/,
    ],
    [{ $ref: '#/$defs/x' }, /unsupported schema keyword/],
    [{}, /declare type/],
    [{ type: 'function' }, /unknown type/],
    [{ oneOf: [{ type: 'object', additionalProperties: false }] }, /discriminator/],
    [
      { type: 'object', additionalProperties: false, required: ['id'], properties: {} },
      /required key "id"/,
    ],
    [
      {
        type: 'array',
        maxItems: 2,
        items: { type: 'array', maxItems: 2, items: { type: 'string' } },
      },
      /maxLength/,
    ],
  ];
  for (const [schema, message] of refused) {
    assert.throws(() => checkValueSchema(schema, 'test'), message, JSON.stringify(schema));
  }
  assert.throws(
    () => checkAgentContract({ tagName: 'ae-x', properties: { a: { type: 'string' } } }, 'x.mjs'),
    /x\.mjs <ae-x> a: a string needs maxLength/,
  );
  assert.throws(() => checkAgentContract({ tagName: 'grid' }, 'x.mjs'), /tagName/);
  assert.throws(
    () => checkAgentContract({ tagName: 'ae-x', defaults: { open: true } }, 'x.mjs'),
    /defaults\.open needs a schema/,
  );
});

test('the published document schema is valid JSON Schema and agrees with the contract', async () => {
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  // Non-strict: the x- keywords (value budgets, key paths, numeric text, pattern screening and
  // id references) are annotations to a standard validator; only the runtime validator and the
  // MCP server enforce them.
  const validate = new Ajv2020({ strict: false }).compile(schema);
  const gridDocument = (props) => ({ version: '1', root: { component: 'ae-grid', props } });

  assert.equal(validate(gridContract.example), true, JSON.stringify(validate.errors));
  assert.equal(
    validate({ version: '1', root: { component: 'ae-button', children: ['Save'] } }),
    true,
  );
  for (const props of [
    { columns: Array.from({ length: 201 }, (_, index) => ({ id: `c${index}` })) },
    { columns: [{ id: 'a', cellRenderer: 'params => params.value' }] },
    { columns: [{ id: 'a', width: 1_000_000 }] },
    { columns: [{ header: 'No id' }] },
    { data: Array.from({ length: 5001 }, () => ({ a: 1 })) },
    { data: [{ a: { nested: true } }] },
    { filters: { a: { kind: 'text', op: 'matchesRegex' } } },
    { view: { sort: [{ column: 'a', direction: 'up' }] } },
    { rowHeight: 9000 },
    { filters: { a: { kind: 'invalid' } } },
    { group: Array.from({ length: 9 }, () => ({ column: 'a' })) },
    { columns: [{ id: 'a', editor: { kind: 'richtext' } }] },
    { columns: [{ id: 'a', editor: { step: 0 } }] },
    { columns: [{ id: 'a', editor: { pattern: 'a'.repeat(257) } }] },
    { columns: [{ id: 'a', aggregate: 'median' }] },
    { clipboardOptions: { guardFormulas: false } },
    { ranges: [{ startRow: -1, startColumn: 'a' }] },
    { view: { expansion: { toggled: [[]] } } },
    { tree: {} },
    { editMode: 'write' },
  ]) {
    assert.equal(validate(gridDocument(props)), false, JSON.stringify(props).slice(0, 80));
  }

  const cases = await readJson('../docs/agents/evals/cases.json');
  const validGrids = cases.filter(
    (entry) => entry.expected.valid && entry.document.root.component === 'ae-grid',
  );
  assert.ok(validGrids.length >= 8);
  for (const entry of validGrids) {
    assert.equal(validate(entry.document), true, `${entry.id}: ${JSON.stringify(validate.errors)}`);
  }
});

test('llms resources tell a model where the grid comes from and what it may inline', async () => {
  const llms = await readFile(new URL('../packages/docs/public/llms.txt', import.meta.url), 'utf8');
  assert.match(llms, /`<ae-grid>` comes from @aetherui-kit\/grid/);
  assert.match(llms, /200 columns, 5,000 inline rows and 100,000 cell values/);

  const full = await readFile(
    new URL('../packages/docs/public/llms-full.txt', import.meta.url),
    'utf8',
  );
  const section = full.slice(full.indexOf('## `<ae-grid>`'));
  assert.match(section, /Package: `@aetherui-kit\/grid`/);
  assert.match(section, /In agent documents/);
  assert.match(section, /Always set `ariaLabel`/);
  assert.match(section, /`editMode: "request"` \(the default\) the grid writes nothing/);
  assert.match(section, /rejected \(`unsafe-pattern`\)/);
  assert.match(section, /at most 8 levels/);
  const example = section.match(/```json\n([\s\S]*?)```/)?.[1];
  assert.deepEqual(JSON.parse(example), gridContract.example);
});
