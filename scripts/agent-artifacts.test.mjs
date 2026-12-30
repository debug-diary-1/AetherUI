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
    }
  }
});

test('core properties that take lists of entries or a pattern have a schema', async () => {
  const core = (await import('../packages/core/agent-contract.mjs')).default;
  const { checkAgentContract } = await import('./agent-contract-rules.mjs');
  for (const contract of core) checkAgentContract(contract, 'packages/core/agent-contract.mjs');
  const withSchema = catalog.components.flatMap((component) =>
    component.properties
      // Numbers have ranges; another test goes through those.
      .filter((property) => property.schema && !/\bnumber\b/.test(property.type))
      .map((property) => `${component.tagName}.${property.name}`),
  );
  assert.deepEqual(withSchema.sort(), [
    'ae-autocomplete.options',
    'ae-combo.items',
    'ae-input.pattern',
    'ae-select.options',
    'ae-sidenav.expandedIds',
    'ae-sidenav.items',
    'ae-treeview.data',
  ]);
  // No property of the catalog takes a list or an object of anything: a list either has a
  // schema or names the kind of its items (`string[]`), and nothing is typed as an object.
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  for (const component of agentCatalog.components) {
    const { properties } = schema.$defs[`${component.tagName}.props`];
    for (const property of component.properties) {
      if (property.schema) continue;
      const published = properties[property.name];
      const text = JSON.stringify(published);
      assert.ok(!text.includes('#/$defs/jsonValue'), `${component.tagName}.${property.name}`);
      if (published.type === 'array') {
        assert.deepEqual(published.items, { type: 'string', maxLength: 20_000 }, property.name);
      }
    }
  }
  // The same limits in every core contract, and the text limit next to a pattern in the schema.
  const input = agentCatalog.components.find((component) => component.tagName === 'ae-input');
  assert.deepEqual(input.agent.textLimits, [
    { property: 'value', when: 'pattern', maxLength: 256 },
    { property: 'defaultValue', when: 'pattern', maxLength: 256 },
  ]);
  assert.deepEqual(schema.$defs['ae-input.props'].allOf, [
    { if: { required: ['pattern'] }, then: { properties: { value: { maxLength: 256 } } } },
    { if: { required: ['pattern'] }, then: { properties: { defaultValue: { maxLength: 256 } } } },
  ]);
  // A browser compiles the pattern of an input with the "v" flag: the screen for it also
  // refuses a class that flag reads as a set operation.
  assert.equal(
    input.properties.find((property) => property.name === 'pattern').schema['x-safePattern'],
    'input',
  );
  const tree = agentCatalog.components.find((component) => component.tagName === 'ae-treeview');
  const data = tree.properties.find((property) => property.name === 'data').schema;
  let levels = 0;
  for (let node = data.items; node; node = node.properties.children?.items) levels += 1;
  assert.equal(levels, tree.agent.limits.maxTreeDepth);
  assert.equal(data['x-maxObjects'], tree.agent.limits.maxOptions);
});

test('the document schema and the validator catalog carry the grid property schemas', async () => {
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  assert.ok(schema.$defs.node.properties.component.enum.includes('ae-grid'));
  assert.deepEqual(
    schema.$defs.node.allOf.find((rule) => rule.if.properties.component.const === 'ae-grid'),
    {
      if: { required: ['component'], properties: { component: { const: 'ae-grid' } } },
      then: {
        properties: {
          props: { $ref: '#/$defs/ae-grid.props' },
          actions: { $ref: '#/$defs/ae-grid.actions' },
        },
      },
    },
  );
  // What the "x-" keywords mean is published a second time in standard keywords where JSON
  // Schema can say it; taking those away leaves the contract schema.
  const withoutStandardCopies = (value) => {
    if (Array.isArray(value)) return value.map(withoutStandardCopies);
    if (value === null || typeof value !== 'object') return value;
    const copy = {};
    for (const [key, child] of Object.entries(value)) {
      if (
        key === 'not' &&
        (value['x-reservedPrefixes'] || value['x-keyPath'] || value['x-notTogether'])
      )
        continue;
      if (key === 'pattern' && value['x-numeric']) continue;
      if (key === 'allOf' && value['x-splitBy']) continue;
      if (key === 'anyOf' && value['x-generatedMaxLength'] !== undefined) {
        copy.maxLength = child[0].maxLength;
        continue;
      }
      copy[key] = withoutStandardCopies(child);
    }
    if (copy.propertyNames?.not) {
      const { not: _unsafe, ...names } = copy.propertyNames;
      if (Object.keys(names).length > 0) copy.propertyNames = names;
      else delete copy.propertyNames;
    }
    return copy;
  };
  const contractSchema = (name) => {
    // An object with free keys is published with the validator's own key limit.
    const withKeyLimit = (value) => {
      if (Array.isArray(value)) return value.map(withKeyLimit);
      if (value === null || typeof value !== 'object') return value;
      const copy = Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, withKeyLimit(child)]),
      );
      if (value.additionalProperties !== undefined && value.additionalProperties !== false) {
        copy.maxProperties = Math.min(value.maxProperties ?? 1000, 1000);
      }
      return copy;
    };
    return withKeyLimit(gridProperty(name).schema);
  };
  const publishedProperties = schema.$defs['ae-grid.props'].properties;
  for (const name of ['data', 'columns', 'view', 'filters', 'pinnedRows', 'tree']) {
    assert.deepEqual(withoutStandardCopies(publishedProperties[name]), contractSchema(name), name);
  }
  const columnId = publishedProperties.columns.items.properties.id;
  assert.deepEqual(columnId.not, {
    anyOf: [
      { type: 'string', pattern: '^(?:ae-grid:|pivot:)' },
      { type: 'string', pattern: '(?:^|\\.)(?:__proto__|constructor|prototype)(?:\\.|$)' },
    ],
  });
  // A row takes keys of the document's choosing: never a prototype key, at most 200 of them.
  assert.deepEqual(publishedProperties.data.items.propertyNames, {
    maxLength: 200,
    not: { enum: ['__proto__', 'constructor', 'prototype'] },
  });
  assert.equal(publishedProperties.data.items.maxProperties, 200);
  const numeric = JSON.stringify(publishedProperties.filters).match(
    /"x-numeric":true,"pattern":"([^"]+)"/,
  );
  assert.ok(numeric, 'numeric text has a pattern');
  for (const [text, valid] of [
    ['12.5', true],
    ['-3', true],
    ['.5e-3', true],
    ['1E3', true],
    ['1,5', false],
    ['0x10', false],
    [' 1', false],
    ['', false],
  ]) {
    assert.equal(new RegExp(JSON.parse(`"${numeric[1]}"`), 'u').test(text), valid, text);
  }
  // An element has one id, also for a standard validator.
  assert.deepEqual(
    schema.$defs.node.allOf.find((rule) => rule.if.properties.component.const === 'ae-tab').then
      .not,
    { required: ['id', 'props'], properties: { props: { required: ['id'] } } },
  );
  assert.deepEqual(
    Object.keys(schema.$defs['ae-grid.props'].properties).sort(),
    agentCatalog.components
      .find((component) => component.tagName === 'ae-grid')
      .properties.map((property) => property.name)
      .sort(),
  );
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

  assert.ok(
    limits.maxColumns <= constant(await source('internal/column-limits.ts'), 'MAX_COLUMNS'),
  );
  assert.ok(limits.minColumnWidth >= constant(columns, 'MIN_WIDTH'));
  assert.ok(limits.maxColumnWidth <= constant(columns, 'MAX_WIDTH'));
  assert.ok(limits.maxNameLength <= constant(columns, 'MAX_TEXT'));
  assert.ok(limits.maxFilterTextLength <= constant(viewState, 'MAX_FILTER_TEXT'));
  assert.ok(limits.maxSetFilterValues <= constant(viewState, 'MAX_SET_VALUES'));
  assert.ok(limits.maxSortKeys <= constant(viewState, 'MAX_SORT_KEYS'));
  assert.ok(limits.maxCellTextLength <= constant(format, 'MAX_CELL_TEXT'));
  assert.ok(limits.minRowHeight >= constant(element, 'MIN_ROW_HEIGHT'));
  assert.ok(limits.maxRowHeight <= constant(element, 'MAX_ROW_HEIGHT'));
  assert.equal(limits.maxAutoHeightRows, constant(element, 'MAX_AUTO_HEIGHT_ROWS'));
  assert.equal(limits.maxColumns, 200);
  assert.equal(limits.maxInlineRows, 5000);
  assert.equal(limits.maxCells, 100_000);

  const grouping = await source('internal/grouping.ts');
  const ranges = await source('internal/ranges.ts');
  const editSpec = await source('internal/edit-spec.ts');
  assert.ok(limits.maxNumberTextLength <= constant(viewState, 'MAX_NUMBER_TEXT'));
  assert.equal(limits.maxRankCount, constant(viewState, 'MAX_RANK_COUNT'));
  assert.equal(limits.maxRankCount, 1_000_000_000);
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
  assert.equal(pattern['x-safePattern'], 'grid');
  assert.ok(pattern.maxLength <= number(grid, 'MAX_PATTERN'));

  // For an editor the validator also runs the grid's screen itself (`gridKeeps`). Both are
  // loaded from their sources here and must decide every pattern of a corpus the same way.
  const { default: ts } = await import('typescript');
  const load = (source) =>
    import(
      `data:text/javascript;base64,${Buffer.from(
        ts.transpileModule(source, {
          compilerOptions: { module: 'ESNext', target: 'ES2022' },
        }).outputText,
      ).toString('base64')}`
    );
  const constants = (text, names) =>
    names.map((name) => text.match(new RegExp(`^const ${name} = .*$`, 'm'))[0]).join('\n');
  const countEnd = grid.indexOf('/**\n * Whether a pattern is kept');
  assert.ok(countEnd > 0, "the grid's simple count has moved; update this test");
  const gridScreen = await load(
    `${constants(grid, ['MAX_PATTERN', 'MAX_PATTERN_WAYS', 'WIDE_REPETITION'])}\n${grid.slice(
      grid.indexOf('interface Quantifier'),
      countEnd,
    )}`,
  );
  // The closer analysis is one text in two packages, with one threshold.
  assert.equal(
    await read('../packages/grid/src/internal/pattern-cost.ts'),
    await read('../packages/agent/src/pattern-cost.ts'),
    'packages/grid/src/internal/pattern-cost.ts and packages/agent/src/pattern-cost.ts differ',
  );
  assert.equal(number(grid, 'MAX_PATTERN_COST'), number(agent, 'MAX_PATTERN_WAYS'));
  assert.match(
    grid,
    /return withinPatternCount\(source\) \|\| patternCost\(source\) <= MAX_PATTERN_COST;/,
  );
  assert.match(agent, /return gridKeeps\(source\) \|\| patternCost\(source\) <= MAX_PATTERN_WAYS;/);
  const start = agent.indexOf('interface GridQuantifier');
  const end = agent.indexOf(
    '// ---------------------------------------------------------------- the screen',
  );
  assert.ok(start > 0 && end > start, 'the copy of the grid screen has moved; update this test');
  const copy = await load(
    `${constants(agent, ['MAX_PATTERN', 'MAX_GRID_PATTERN_WAYS', 'WIDE_REPETITION'])}\n${agent
      .slice(start, end)
      .replace('function gridKeeps', 'export function gridKeeps')}`,
  );
  const parts = [
    'a',
    'a+',
    'a*',
    'a?',
    '\\d{1,3}',
    '(?:a|b)',
    '(a+)',
    '(?<n>a)',
    '[ab]',
    'b{2,}',
    '.',
    '-',
  ];
  const suffixes = ['', '+', '*', '?', '{2}', '{1,70}', '{0,1234567890}', '{,2}', '+?'];
  const corpus = ['', '(a', 'a)', '[a-', 'a{', 'a}', ']', '(?=a)a', '(?<=a)b', '(a)\\1', '\\k<n>'];
  corpus.push(
    '\\u{1F600}+',
    '\\u{1,}',
    '\\p{L}+',
    '\\p{1,}',
    'a'.repeat(257),
    '('.repeat(33) + ')'.repeat(33),
  );
  for (const first of parts) {
    for (const second of parts) {
      for (const suffix of suffixes) {
        corpus.push(`(?:${first}${second})${suffix}`, `(${first}|${second})${suffix}${first}`);
      }
      corpus.push(`${first}${second}${first}${second}${first}`);
    }
  }
  let kept = 0;
  for (const source of corpus) {
    const expected = gridScreen.withinPatternCount(source);
    assert.equal(copy.gridKeeps(source), expected, source.slice(0, 60));
    if (expected) kept += 1;
  }
  assert.ok(kept > 200 && kept < corpus.length - 200, `${kept} of ${corpus.length} kept`);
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
  assert.deepEqual(kinds, ['text', 'number', 'date', 'set', 'compound', 'combined']);
  // A filter that names a panel of the page is refused with the reason, not as a typo.
  assert.match(
    property('filters').schema.additionalProperties['x-refusedValues'].custom,
    /registered/,
  );

  const offered = grid.events.filter((event) => event.action !== false).map((event) => event.name);
  for (const name of [
    'ae-grid-render',
    'ae-grid-export-progress',
    'ae-grid-range-change',
    'ae-grid-status-change',
    'ae-grid-rows-request',
    'ae-grid-filter-values-request',
    'ae-grid-editor-options-request',
    'ae-grid-context-menu',
    'ae-grid-page-change',
    'ae-grid-row-drag-start',
    'ae-grid-row-drop',
    'ae-grid-row-drag-end',
    'ae-grid-rows-cancel',
    'ae-grid-chart-change',
    'ae-grid-chart-render',
  ]) {
    assert.ok(!offered.includes(name), name);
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
    'ae-grid-context-menu-action',
    'ae-grid-cell-action',
    'ae-grid-note-change',
    'ae-grid-edits-commit',
    'ae-grid-pending-change',
    'ae-grid-fill',
    'ae-grid-find',
    'ae-grid-formula-issues',
    'ae-grid-aggregate-change',
  ]) {
    assert.ok(offered.includes(name), name);
  }
  // An event added to the grid is a decision: an action, or listed under nonActionEvents.
  assert.equal(grid.events.length, 47, 'decide whether the new grid event may be an action');
  assert.equal(offered.length, 31);
});

test("third-wave limits for agent documents are the grid's, or lower where a document is capped", async () => {
  const source = async (file) =>
    readFile(new URL(`../packages/grid/src/internal/${file}`, import.meta.url), 'utf8');
  const constant = (text, name) => {
    const match = text.match(new RegExp(`const ${name} = ([\\d_]+);`));
    assert.ok(match, `packages/grid/src no longer defines ${name}; update this test`);
    return Number(match[1].replaceAll('_', ''));
  };
  const { limits } = gridContract;
  const same = {
    'cell-spec.ts': {
      MAX_HREF: limits.maxLinkLength,
      MAX_TONE_MAP: limits.maxToneMapEntries,
      MAX_LABEL: limits.maxButtonLabelLength,
      MAX_ACTION: limits.maxCellActionLength,
      MAX_RATING: limits.maxRating,
    },
    'formula.ts': {
      MAX_FORMULA_LENGTH: limits.maxFormulaLength,
      MAX_FORMULA_NODES: limits.maxFormulaParts,
      MAX_FORMULA_DEPTH: limits.maxFormulaDepth,
      MAX_FORMULA_COLUMNS: limits.maxFormulaColumns,
      MAX_NESTING: limits.maxFormulaNesting,
      MAX_ARGUMENTS: limits.maxFormulaArguments,
    },
    'editors-spec.ts': { MAX_DESCRIPTION: limits.maxOptionDescriptionLength },
    'context-menu.ts': {
      MAX_MENU_ITEMS: limits.maxMenuItems,
      MAX_MENU_DEPTH: limits.maxMenuDepth,
      MAX_MENU_LABEL: limits.maxMenuLabelLength,
      MAX_MENU_ID: limits.maxMenuIdLength,
    },
    'find.ts': {
      MAX_FIND_QUERY: limits.maxFilterTextLength,
      MAX_FIND_COLUMNS: limits.maxFindColumns,
    },
    'notes.ts': {
      MAX_NOTE_TEXT: limits.maxCellTextLength,
      MAX_NOTE_AUTHOR: limits.maxNoteAuthorLength,
    },
    'adv-model.ts': {
      MAX_ADVANCED_DEPTH: limits.maxAdvancedDepth,
      MAX_ADVANCED_NODES: limits.maxAdvancedEntries,
    },
  };
  for (const [file, constants] of Object.entries(same)) {
    const text = await source(file);
    for (const [name, limit] of Object.entries(constants)) {
      assert.equal(limit, constant(text, name), `${file} ${name}`);
    }
  }
  // Lower on purpose: what a document may carry, not what the grid can hold.
  const editors = await source('editors-spec.ts');
  assert.ok(limits.maxRichOptions < constant(editors, 'MAX_RICH_OPTIONS'));
  assert.ok(limits.maxEditorOptions < constant(editors, 'MAX_SELECT_OPTIONS'));
  assert.ok(limits.maxOptionLists < constant(editors, 'MAX_MAP_KEYS'));
  assert.ok(limits.maxNotes < constant(await source('notes.ts'), 'MAX_NOTES'));
  assert.ok(
    limits.maxRowFilterIds < constant(await source('advanced-filter.ts'), 'MAX_ROW_FILTER_IDS'),
  );
  assert.ok(limits.maxCellTextLength < constant(await source('cell-spec.ts'), 'MAX_DATA_URL'));

  // The validator's copy of the formula limits, and the rules it runs between columns.
  const check = await readFile(
    new URL('../packages/agent/src/formula-check.ts', import.meta.url),
    'utf8',
  );
  for (const [name, limit] of Object.entries({
    MAX_FORMULA_LENGTH: limits.maxFormulaLength,
    MAX_FORMULA_PARTS: limits.maxFormulaParts,
    MAX_FORMULA_NESTING: limits.maxFormulaNesting,
    MAX_FORMULA_ARGUMENTS: limits.maxFormulaArguments,
  })) {
    assert.equal(limit, constant(check, name), name);
  }
  assert.deepEqual(grid.agent.columnRules, gridContract.columnRules);
  assert.deepEqual(grid.agent.columnRules.formulas, {
    key: 'formula',
    maxColumns: 64,
    maxDepth: 16,
    maxWork: 500_000_000,
    maxRowWork: 2_097_152,
    assumedRows: 5000,
    assumedTextLength: 64,
  });
  // What a formula costs is estimated by one text in two packages: the grid's, carried word
  // for word by the validator, which holds documents against the bounds named in it.
  const cost = await source('formula-cost.ts');
  assert.equal(
    cost,
    await readFile(new URL('../packages/agent/src/formula-cost.ts', import.meta.url), 'utf8'),
    'packages/grid/src/internal/formula-cost.ts and packages/agent/src/formula-cost.ts differ',
  );
  assert.equal(limits.maxFormulaWork, constant(cost, 'DOCUMENT_FORMULA_STEPS'));
  assert.equal(limits.maxFormulaRowWork, constant(cost, 'GRID_FORMULA_ROW_STEPS'));
  // The budget of a document is far below what the grid computes. The text of a document has
  // a bound of its own, which the validator holds: three times it is within the grid's, because
  // the grid counts the text itself and that can be three times what the estimate takes it for
  // (a letter that becomes three when its case changes, a number written with 24 characters).
  assert.ok(limits.maxFormulaWork * 10 <= constant(cost, 'GRID_FORMULA_STEPS'));
  assert.ok(constant(cost, 'DOCUMENT_FORMULA_TEXT') * 3 <= constant(cost, 'GRID_FORMULA_TEXT'));
  assert.ok(constant(cost, 'SCALAR_LENGTH') * 3 >= String(-1.2345678901234567e-100).length);
  assert.equal('ΐ'.toUpperCase().length, 3);
  const columnRules = await readFile(
    new URL('../packages/agent/src/column-rules.ts', import.meta.url),
    'utf8',
  );
  assert.match(columnRules, /\btext: DOCUMENT_FORMULA_TEXT,/);
  assert.doesNotMatch(columnRules, /GRID_FORMULA_TEXT/);
  // What a function reads and gives is one table, in the file both packages carry: the grid
  // and the validator build the shape of a call from it, and every function either of them
  // reads has a row.
  const tableOf = (text, declaration) => {
    const start = text.indexOf(declaration);
    assert.ok(start >= 0, `${declaration} has moved; update this test`);
    const table = text.slice(start, text.indexOf('\n]);', start));
    return [...table.matchAll(/^\s*\['([A-Z]+)',/gm)].map((match) => match[1]).sort();
  };
  const formulaSource = await source('formula.ts');
  const priced = tableOf(cost, 'export const FORMULA_FUNCTIONS');
  assert.ok(priced.length >= 21);
  assert.deepEqual(tableOf(formulaSource, 'const FUNCTIONS = new Map'), priced);
  assert.deepEqual(tableOf(check, 'const FUNCTIONS = new Map'), priced);
  for (const [name, text] of [
    ['formula.ts', formulaSource],
    ['formula-check.ts', check],
  ]) {
    assert.match(text, /\bformulaCall\(/, `${name} builds the shape of a call from the table`);
    assert.match(text, /\bformulaText\(/, name);
    assert.doesNotMatch(text, /kind: '(?:concat|same|cut|case|pick|measure|date)'/, name);
  }
  // A number written in a formula is read the same way by both: a piece of text is cut to a
  // count only when the count is such a number.
  assert.match(formulaSource, /node\('n', Number\(token\.text\)\)/);
  assert.match(formulaSource, /formulaNumber\(node\[1\] as number\)/);
  assert.match(check, /formulaNumber\(Number\(token\.text\)\)/);
  // A cell of text counts the same where the grid counts the text itself.
  assert.equal(
    constant(await source('pipeline-core.ts'), 'CALC_CELL_TEXT'),
    constant(cost, 'CELL_TEXT'),
  );
  const formula = grid.properties.find((property) => property.name === 'columns').schema.items
    .properties.formula;
  assert.equal(formula['x-formula'], true);
  // Every function the grid's language has is one the validator reads, with the same arity.
  const functions = (text) =>
    [...text.matchAll(/\['([A-Z]+)', \[(\d+), (\d+|MAX_[A-Z_]+)\]\]/g)].map((match) =>
      match
        .slice(1, 4)
        .join(' ')
        .replace(/MAX_[A-Z_]+/, 'MAX'),
    );
  assert.deepEqual(functions(check), functions(await source('formula.ts')));
  assert.equal(functions(check).length, 21);
});

test("fourth-wave limits for agent documents are the grid's, or lower where a document is capped", async () => {
  const source = async (file) =>
    readFile(new URL(`../packages/grid/src/internal/${file}`, import.meta.url), 'utf8');
  const constant = (text, name) => {
    const match = text.match(new RegExp(`const ${name} = ([\\d_]+);`));
    assert.ok(match, `packages/grid/src no longer defines ${name}; update this test`);
    return Number(match[1].replaceAll('_', ''));
  };
  const { limits } = gridContract;
  const same = {
    'pagination.ts': {
      MAX_PAGE_SIZE: limits.maxPageSize,
      MAX_PAGE_SIZES: limits.maxPageSizes,
    },
    'grouping.ts': { MAX_GROUP_LIMIT: limits.maxGroupLimit },
    'span-model.ts': {
      MAX_ROW_SPAN: limits.maxRowSpanRun,
      MAX_COL_SPAN: limits.maxColSpan,
      MAX_ROW_SPAN_KEYS: limits.maxRowSpanKeys,
      MAX_COL_SPAN_RULES: limits.maxColSpanRules,
      MAX_SPAN_WORK: limits.maxSpanWork,
      MAX_ROW_SPAN_READS: limits.maxRowSpanReads,
      MAX_COL_SPAN_TESTS: limits.maxColSpanTests,
    },
    'chart-spec.ts': {
      MAX_CHARTS: limits.maxCharts,
      MAX_CHART_SERIES: limits.maxChartSeries,
      MAX_CHART_CATEGORIES: limits.maxChartCategories,
      DEFAULT_CHART_CATEGORIES: limits.defaultChartCategories,
      MAX_CHART_MARKS: limits.maxChartMarks,
      MAX_CHART_TITLE: limits.maxChartTitleLength,
      MAX_CHART_ID: limits.maxChartIdLength,
    },
  };
  for (const [file, constants] of Object.entries(same)) {
    const text = await source(file);
    for (const [name, limit] of Object.entries(constants)) {
      assert.equal(limit, constant(text, name), `${file} ${name}`);
    }
  }
  // The grid reads this many entries of a sparkline's `points`; it has no name for the number.
  assert.ok(
    (await source('cell-spec.ts')).includes(`raw.points.slice(0, ${limits.maxSparklinePoints})`),
    'packages/grid/src/internal/cell-spec.ts reads another number of sparkline points',
  );
  // The charts of a document are held to the grid's own limits: the grid draws a chart of
  // more than 250 values as one path per series and pages its table, so there is no lower
  // limit of the document's own.
  assert.equal(limits.maxDocumentChartMarks, undefined);

  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  const props = schema.$defs['ae-grid.props'].properties;
  const column = props.columns.items.properties;
  assert.equal(props.charts.maxItems, limits.maxCharts);
  // A chart of the rows (no `source`, or "range") needs its series; one of the pivot does not.
  assert.deepEqual(
    props.charts.items.oneOf.map((variant) => [
      variant.properties.source?.const,
      variant.required,
      variant.properties.series.minItems,
    ]),
    [
      [undefined, ['id', 'series'], 1],
      ['range', ['id', 'source', 'series'], 1],
      ['pivot', ['id', 'source'], undefined],
    ],
  );
  const chart = props.charts.items.oneOf[2].properties;
  assert.equal(chart.id.maxLength, limits.maxChartIdLength);
  assert.equal(chart.series.maxItems, limits.maxChartSeries);
  assert.equal(chart.hiddenSeries.maxItems, limits.maxChartSeries);
  assert.equal(chart.maxCategories.maximum, limits.maxChartCategories);
  assert.equal(chart.title.maxLength, limits.maxChartTitleLength);
  assert.deepEqual(props.view.properties.charts, props.charts);
  const sizes = props.pagination.properties;
  assert.equal(sizes.pageSize.oneOf[0].maximum, limits.maxPageSize);
  assert.equal(sizes.pageSizes.oneOf[0].maxItems, limits.maxPageSizes);
  assert.equal(sizes.pageSizes.oneOf[0].items.maximum, limits.maxPageSize);
  assert.deepEqual(Object.keys(props.view.properties.pagination.properties), ['page', 'pageSize']);
  assert.equal(props.group.items.properties.limit.maximum, limits.maxGroupLimit);
  assert.equal(column.rowSpan.properties.within.maxItems, limits.maxRowSpanKeys);
  assert.equal(column.colSpan.oneOf[0].maximum, limits.maxColSpan);
  assert.equal(column.colSpan.oneOf[1].properties.rules.maxItems, limits.maxColSpanRules);
  assert.equal(
    column.colSpan.oneOf[1].properties.rules.items.properties.span.maximum,
    limits.maxColSpan,
  );
  // The rules between the charts, the merged cells and the rows are the contract's.
  const grid = (await readJson('../packages/agent/component-catalog.json')).components.find(
    (component) => component.tagName === 'ae-grid',
  );
  assert.deepEqual(grid.agent.columnRules.charts, {
    lists: [['charts'], ['view', 'charts']],
    maxMarks: limits.maxChartMarks,
    defaultCategories: limits.defaultChartCategories,
    assumedPivotSeries: limits.maxPivotValues,
    generatedPrefix: 'pivot:',
  });
  assert.deepEqual(grid.agent.columnRules.spans, {
    rowKey: 'rowSpan',
    columnKey: 'colSpan',
    rulesKey: 'rules',
    fieldKey: 'field',
    withinKey: 'within',
    maxRun: limits.maxRowSpanRun,
    maxWork: limits.maxSpanWork,
    maxTests: limits.maxColSpanTests,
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
  // The grid never reaches its limit of values compared per row inside the column limit, so
  // the validator has no rule for it. Raise the column limit and this says to add one.
  assert.ok(limits.maxColumns * (1 + limits.maxRowSpanKeys) <= limits.maxRowSpanReads);
  // A merged cell covers a power of two of rows, halved from the longest: the validator
  // halves the same way.
  assert.ok(Number.isInteger(Math.log2(limits.maxRowSpanRun)));
  assert.deepEqual(grid.agent.columnRules.outsideRows, ['rowDrop']);
});

test("second-wave limits for agent documents are exactly the grid's", async () => {
  const source = async (file) =>
    readFile(new URL(`../packages/grid/src/internal/${file}`, import.meta.url), 'utf8');
  // A constant of the grid as written: a number, or a product or difference of a number and
  // another constant (`3 * MAX_COLUMNS`, `MAX_COLUMNS - 100`).
  const constant = (text, name, known = {}) => {
    const match = text.match(new RegExp(`const ${name} = ([^;]+);`));
    assert.ok(match, `packages/grid/src no longer defines ${name}; update this test`);
    const terms = match[1].split(/\s*([*-])\s*/);
    const number = (term) => {
      const value = /^[\d_]+$/.test(term) ? Number(term.replaceAll('_', '')) : known[term];
      assert.ok(Number.isFinite(value), `${name} = ${match[1]} is not read by this test`);
      return value;
    };
    if (terms.length === 1) return number(terms[0]);
    assert.equal(terms.length, 3, `${name} = ${match[1]} is not read by this test`);
    return terms[1] === '*'
      ? number(terms[0]) * number(terms[2])
      : number(terms[0]) - number(terms[2]);
  };
  const { limits } = gridContract;
  const MAX_COLUMNS = constant(await source('column-limits.ts'), 'MAX_COLUMNS');

  const pivot = await source('pivot.ts');
  assert.equal(limits.maxPivotRows, constant(pivot, 'MAX_PIVOT_ROWS'));
  assert.equal(limits.maxPivotColumns, constant(pivot, 'MAX_PIVOT_COLUMNS'));
  assert.equal(limits.maxPivotValues, constant(pivot, 'MAX_PIVOT_VALUES'));
  assert.equal(
    limits.maxPivotGeneratedColumns,
    constant(pivot, 'HARD_MAX_COLUMNS', { MAX_COLUMNS }),
  );

  const detail = await source('detail.ts');
  assert.equal(limits.maxDetailFields, constant(detail, 'MAX_FIELDS'));
  assert.equal(limits.minDetailHeight, constant(detail, 'MIN_HEIGHT'));
  assert.equal(limits.maxDetailHeight, constant(detail, 'MAX_HEIGHT'));
  assert.equal(limits.maxDetailExpanded, constant(detail, 'MAX_DETAIL_EXPANDED'));
  assert.equal(limits.maxNameLength, constant(detail, 'MAX_TEXT'));

  assert.equal(limits.maxPinnedRows, constant(await source('pinned-rows.ts'), 'MAX_PINNED_ROWS'));

  const groups = await source('column-groups.ts');
  assert.equal(limits.maxColumnGroupDepth, constant(groups, 'MAX_GROUP_DEPTH'));
  assert.equal(limits.maxColumnGroups, constant(groups, 'MAX_COLUMN_GROUPS'));
  assert.equal(limits.maxColumnGroupEntries, constant(groups, 'MAX_ENTRIES', { MAX_COLUMNS }));
  assert.equal(limits.maxNameLength, constant(groups, 'MAX_TEXT'));

  assert.equal(
    limits.maxConditionalRules,
    constant(await source('conditional.ts'), 'MAX_CONDITIONAL_RULES'),
  );
  assert.equal(
    limits.maxFilterConditions,
    constant(await source('view-state.ts'), 'MAX_FILTER_CONDITIONS'),
  );
  assert.equal(limits.maxFlex, constant(await source('columns.ts'), 'MAX_FLEX'));
  assert.equal(limits.maxEditorRows, constant(await source('edit-spec.ts'), 'MAX_ROWS'));
  // The delimiter of a tree path has no named constant: `setTree` compares its length.
  const delimiter = (await source('grouping.ts')).match(
    /delimiter\.length >= (\d+) && delimiter\.length <= (\d+)/,
  );
  assert.ok(delimiter, 'packages/grid/src no longer checks tree.pathDelimiter this way');
  assert.deepEqual(delimiter.slice(1).map(Number), [1, limits.maxPathDelimiterLength]);

  // The schemas carry exactly these numbers.
  const { properties } = gridContract;
  const column = properties.columns.items.properties;
  assert.equal(properties.pivot.properties.rows.maxItems, limits.maxPivotRows);
  assert.equal(properties.pivot.properties.columns.maxItems, limits.maxPivotColumns);
  assert.equal(properties.pivot.properties.values.maxItems, limits.maxPivotValues);
  assert.equal(properties.pivot.properties.maxColumns.maximum, limits.maxPivotGeneratedColumns);
  assert.equal(properties.detail.properties.fields.maxItems, limits.maxDetailFields);
  assert.deepEqual(
    [properties.detail.properties.height.minimum, properties.detail.properties.height.maximum],
    [limits.minDetailHeight, limits.maxDetailHeight],
  );
  assert.equal(properties.pinnedRows.properties.top.maxItems, limits.maxPinnedRows);
  assert.equal(properties.pinnedRows.properties.bottom.maxItems, limits.maxPinnedRows);
  assert.equal(properties.columnGroups['x-maxObjects'], limits.maxColumnGroups);
  assert.equal(properties.columnGroups['x-maxListItems'], limits.maxColumnGroupEntries);
  assert.equal(column.conditional.maxItems, limits.maxConditionalRules);
  assert.equal(column.flex.maximum, limits.maxFlex);
  assert.equal(column.editor.properties.rows.maximum, limits.maxEditorRows);
  assert.equal(properties.view.properties.detailExpanded.maxItems, limits.maxDetailExpanded);
  // Column groups are written out once per level the grid reads, and no deeper.
  let depth = 0;
  for (let group = properties.columnGroups.items; group?.properties; depth += 1) {
    group = group.properties.children.items;
  }
  assert.equal(depth, limits.maxColumnGroupDepth);
});

test('host-only grid properties and the nested detail grid stay out of documents', async () => {
  const catalog = await readJson('../packages/agent/component-catalog.json');
  const grid = catalog.components.find((component) => component.tagName === 'ae-grid');
  const names = grid.properties.map((property) => property.name);
  assert.deepEqual(Object.keys(grid.agent.hostOnly), [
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
  // Every switch that lets page code run for a grid is the page's: none is a property a
  // document can set, and one added to the grid has to be listed here. The same for the
  // static methods that register the page's components.
  const element = await readFile(
    new URL('../packages/grid/src/ae-grid.ts', import.meta.url),
    'utf8',
  );
  const switches = [...new Set(element.match(/\ballowCustom[A-Z]\w*(?=: \{ attribute: false)/g))];
  assert.equal(switches.length, 8);
  for (const name of switches) assert.ok(Object.hasOwn(grid.agent.hostOnly, name), name);
  assert.ok(!names.some((name) => name.startsWith('allowCustom')));
  const statics = [...element.matchAll(/^  static (register\w+)\(/gm)].map((match) => match[1]);
  assert.equal(statics.length, 8);
  for (const name of statics) assert.ok(Object.hasOwn(grid.agent.notProperties, name), name);
  for (const name of ['remote', 'messages', 'treeIssues']) assert.ok(!names.includes(name), name);
  for (const name of [
    'aggregates',
    'autoColumns',
    'columnGroups',
    'detail',
    'emptyValues',
    'pinnedRows',
    'pivot',
    'rowDrag',
    'rowNumbers',
    'statusBar',
  ]) {
    assert.ok(names.includes(name), name);
  }
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  const props = schema.$defs['ae-grid.props'].properties;
  assert.deepEqual(props.emptyValues, { enum: ['blank', 'sql'] });
  for (const name of ['autoColumns', 'rowDrag', 'rowNumbers', 'statusBar']) {
    assert.deepEqual(props[name], { type: 'boolean' }, name);
  }
  // Only the read-only field list: the nested grid would escape the forced copy guard.
  assert.deepEqual(Object.keys(props.detail.properties), [
    'template',
    'fields',
    'height',
    'maxHeight',
  ]);
  assert.deepEqual(Object.keys(gridContract.notExposed.AeGridDetail), [
    'field',
    'columns',
    'rowId',
    'remote',
    'remoteCache',
  ]);
  // The reasons travel with the schema, so a document that writes one of the keys is told.
  assert.deepEqual(props.detail['x-refusedKeys'], gridContract.notExposed.AeGridDetail);
  assert.deepEqual(props.clipboardOptions.properties.guardFormulas, { const: true });

  const { checkAgentContract } = await import('./agent-contract-rules.mjs');
  const flag = { type: 'boolean' };
  for (const hostOnly of [{ a: 'reason' }, { b: '' }, { b: 1 }, ['b']]) {
    assert.throws(
      () => checkAgentContract({ tagName: 'ae-x', properties: { a: flag }, hostOnly }, 'x.mjs'),
      /hostOnly must map/,
      JSON.stringify(hostOnly),
    );
  }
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
    const reasons = gridContract.notExposed[typeName] ?? {};
    const leftOut = Object.keys(reasons);
    for (const [key, reason] of Object.entries(reasons)) {
      assert.ok(
        typeof reason === 'string' && reason.length > 20,
        `${typeName}.${key} needs a reason`,
      );
      assert.ok(declared.includes(key), `notExposed.${typeName}.${key} is not a key of the type`);
    }
    const inSchema = Object.keys(schema.properties);
    for (const key of declared) {
      assert.ok(
        inSchema.includes(key) || leftOut.includes(key),
        `${typeName}.${key} is not in packages/grid/agent-contract.mjs. Add a schema with limits for it, or list it under notExposed.${typeName}, then run pnpm generate:agent-artifacts.`,
      );
    }
    // A key may be described before the type of this checkout has it, when the contract says so.
    const ahead = gridContractModule.aheadOfTypes[typeName] ?? {};
    for (const [key, reason] of Object.entries(ahead)) {
      assert.ok(inSchema.includes(key), `aheadOfTypes.${typeName}.${key} is not in the schema`);
      assert.ok(
        typeof reason === 'string' && reason.length > 20,
        `${typeName}.${key} needs a reason`,
      );
    }
    for (const key of inSchema) {
      assert.ok(
        declared.includes(key) || Object.hasOwn(ahead, key),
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
    [{ type: 'string', maxLength: 5, 'x-formula': 'yes' }, /x-formula must be true/],
    // A value that is not an object is told apart by its type: two variants cannot share one.
    [
      {
        oneOf: [
          { type: 'string', maxLength: 5 },
          { type: 'string', enum: ['a'] },
        ],
        discriminator: { propertyName: 'kind' },
      },
      /two variants take values of type string/,
    ],
    [
      {
        oneOf: [
          { type: 'integer', minimum: 0, maximum: 5 },
          { type: 'number', minimum: 0, maximum: 5 },
        ],
        discriminator: { propertyName: 'kind' },
      },
      /two variants take values of type number/,
    ],
    // A variant chosen because the value has the key must require the key, and be the only one.
    [
      {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            properties: { items: { type: 'array', maxItems: 2, items: { type: 'number' } } },
          },
        ],
        discriminator: { propertyName: 'items' },
      },
      /must require it/,
    ],
    [
      {
        oneOf: [
          { type: 'object', additionalProperties: false, properties: { a: { type: 'number' } } },
          { type: 'object', additionalProperties: false, properties: { b: { type: 'number' } } },
        ],
        discriminator: { propertyName: 'items' },
      },
      /only one variant may leave out "items"/,
    ],
    // A nested oneOf stands for the values without the key: none of its variants may have it.
    [
      {
        oneOf: [
          {
            oneOf: [
              {
                type: 'object',
                additionalProperties: false,
                required: ['kind'],
                properties: { kind: { const: 'a' }, items: { type: 'number' } },
              },
            ],
            discriminator: { propertyName: 'kind' },
          },
        ],
        discriminator: { propertyName: 'items' },
      },
      /a nested oneOf holds closed objects without "items"/,
    ],
    [
      { type: 'string', maxLength: 5, 'x-safePattern': 'yes' },
      /x-safePattern must be true, "grid" or "input"/,
    ],
    [{ type: 'string', maxLength: 5, 'x-ref': 'Column Id' }, /x-ref must name a kind of id/],
    [{ type: 'string', maxLength: 5, 'x-intl': 'calendar' }, /x-intl must be/],
    [
      { type: 'string', maxLength: 5, 'x-reservedPrefixes': 'ae-grid:' },
      /x-reservedPrefixes must be/,
    ],
    [{ type: 'string', maxLength: 5, 'x-reservedPrefixes': [''] }, /x-reservedPrefixes must be/],
    [
      {
        type: 'object',
        maxProperties: 3,
        propertyNames: { maxLength: 5, pattern: '^a' },
        additionalProperties: { type: 'number' },
      },
      /propertyNames supports maxLength, x-ref and x-generatedPrefixes only/,
    ],
    [{ type: 'array', maxItems: 3, items: { type: 'number' }, 'x-maxObjects': -1 }, /x-maxObjects/],
    [
      { type: 'array', maxItems: 3, items: { type: 'number' }, 'x-maxListItems': 'many' },
      /x-maxListItems/,
    ],
    [{ type: 'string', maxLength: 5, 'x-generatedPrefixes': ['pivot:'] }, /needs x-ref/],
    [
      { type: 'string', maxLength: 5, 'x-ref': 'column', 'x-generatedMaxLength': 50 },
      /x-generatedMaxLength must be/,
    ],
    [
      {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: { a: { type: 'boolean' } },
        },
        'x-splitBy': { property: 'b', prefixes: ['p:'], maxItems: 2 },
      },
      /x-splitBy must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: 'boolean' } },
        dependentSchemas: { a: { properties: { b: { type: 'boolean' } } } },
      },
      /dependentSchemas\.a must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: 'boolean' }, b: { type: 'boolean' } },
        dependentSchemas: { a: { properties: { b: { type: 'string' } } } },
      },
      /dependentSchemas\.a\.properties\.b: a string needs maxLength/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { enum: ['x', 'y'] }, b: { type: 'number' } },
        if: { properties: { a: { const: 'x' } }, required: ['a'] },
        then: { properties: { b: { type: 'integer' } } },
      },
      /if\/then must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { enum: ['x', 'y'] }, b: { type: 'number' } },
        if: { properties: { a: { enum: ['x'] } }, required: ['a'] },
      },
      /if\/then must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { enum: ['x', 'y'] }, b: { type: 'number' } },
        if: { properties: { a: { enum: ['x'] } }, required: ['a'] },
        then: { properties: { c: { type: 'integer' } } },
      },
      /if\/then must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { enum: ['x', 'y'] }, b: { type: 'number' } },
        if: { properties: { a: { enum: ['x'] } }, required: ['a'] },
        then: { properties: { b: { type: 'string' } } },
      },
      /then\.properties\.b: a string needs maxLength/,
    ],
    [
      { type: 'string', maxLength: 5, 'x-ref': 'column', 'x-generatedPrefixes': 'pivot:' },
      /x-generatedPrefixes must be/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: 'boolean' } },
        anyOf: [{ required: ['a'] }, { required: ['b'] }],
      },
      /anyOf must list/,
    ],
    [
      {
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: 'boolean' }, b: { type: 'boolean' } },
        anyOf: [{ required: ['a'] }, { type: 'object' }],
      },
      /anyOf must list/,
    ],
    [
      {
        discriminator: { propertyName: 'kind' },
        oneOf: [
          { type: 'object', additionalProperties: false, properties: {} },
          { type: 'object', additionalProperties: false, properties: {} },
        ],
      },
      /only one variant may leave out "kind"/,
    ],
    [
      {
        discriminator: { propertyName: 'kind' },
        oneOf: [
          {
            type: 'object',
            maxProperties: 2,
            propertyNames: { maxLength: 5 },
            additionalProperties: { type: 'number' },
          },
        ],
      },
      /the variant without "kind" needs additionalProperties: false/,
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
  // Rules between columns and rows name properties the contract describes, and state limits.
  const rows = { type: 'array', maxItems: 2, items: { type: 'number' } };
  const withRules = (columnRules) => () =>
    checkAgentContract(
      { tagName: 'ae-x', properties: { columns: rows, data: rows }, columnRules },
      'x.mjs',
    );
  assert.doesNotThrow(
    withRules({
      columns: 'columns',
      rows: ['data'],
      formulas: {
        key: 'formula',
        maxColumns: 4,
        maxDepth: 2,
        maxWork: 1000,
        maxRowWork: 100,
        assumedRows: 10,
        assumedTextLength: 8,
      },
      addresses: [{ property: 'cell', kind: 'image', field: 'srcField', accepts: 'inline-image' }],
    }),
  );
  for (const columnRules of [
    { columns: 'cols', rows: ['data'] },
    { columns: 'columns', rows: ['rows'] },
    {
      columns: 'columns',
      rows: ['data'],
      formulas: { key: 'formula', maxColumns: 4, maxDepth: 2 },
    },
    {
      columns: 'columns',
      rows: ['data'],
      addresses: [{ property: 'cell', kind: 'image', field: 'srcField', accepts: 'any-url' }],
    },
  ]) {
    assert.throws(withRules(columnRules), /columnRules must name properties/);
  }
  assert.throws(
    () => checkAgentContract({ tagName: 'ae-x', defaults: { open: true } }, 'x.mjs'),
    /defaults\.open needs a schema/,
  );
  for (const assignLast of [['a', 'a'], ['missing'], 'a']) {
    assert.throws(
      () =>
        checkAgentContract(
          { tagName: 'ae-x', properties: { a: { type: 'boolean' } }, assignLast },
          'x.mjs',
        ),
      /assignLast must be a list/,
    );
  }
  const flag = { type: 'boolean' };
  for (const conflicts of [
    [{ property: 'view', with: ['sort'] }],
    [{ property: 'a', with: [] }],
    [{ property: 'a', with: ['a'] }],
    [{ property: 'a', key: 1, with: ['b'] }],
    { property: 'a', with: ['b'] },
  ]) {
    assert.throws(
      () =>
        checkAgentContract(
          { tagName: 'ae-x', properties: { a: flag, b: flag }, conflicts },
          'x.mjs',
        ),
      /conflicts must be a list/,
      JSON.stringify(conflicts),
    );
  }
  assert.doesNotThrow(() =>
    checkAgentContract(
      {
        tagName: 'ae-x',
        properties: { a: flag, b: flag },
        conflicts: [{ property: 'a', key: 'k', with: ['b'] }],
      },
      'x.mjs',
    ),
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

test('the document schema closes the properties and events of every component', async () => {
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  assert.equal(schema.$defs.node.allOf.length, agentCatalog.components.length);
  for (const component of agentCatalog.components) {
    const props = schema.$defs[`${component.tagName}.props`];
    const actions = schema.$defs[`${component.tagName}.actions`];
    assert.equal(props.additionalProperties, false, component.tagName);
    assert.equal(actions.additionalProperties, false, component.tagName);
    assert.deepEqual(
      Object.keys(props.properties).sort(),
      component.properties.map((property) => property.name).sort(),
      component.tagName,
    );
    assert.deepEqual(
      Object.keys(actions.properties).sort(),
      component.events
        .filter((event) => event.action !== false)
        .map((event) => event.name)
        .sort(),
      component.tagName,
    );
    for (const action of Object.values(actions.properties)) {
      assert.deepEqual(action, { type: 'string', minLength: 1, maxLength: 200 });
    }
  }
  const gridActions = Object.keys(schema.$defs['ae-grid.actions'].properties);
  assert.ok(gridActions.includes('ae-grid-select'));
  for (const event of gridContract.nonActionEvents) assert.ok(!gridActions.includes(event), event);

  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const validate = new Ajv2020({ strict: false }).compile(schema);
  const accepts = (root) => validate({ version: '1', root });
  const grid = (props, extra = {}) => ({ component: 'ae-grid', props, ...extra });
  assert.equal(
    accepts(grid({ columns: [{ id: 'a' }], loading: true, selectionMode: 'multiple' })),
    true,
  );
  for (const [label, root] of [
    ['unknown grid property', grid({ onCellClick: 'alert(1)' })],
    ['unknown grid event', grid({}, { actions: { 'ae-grid-nope': 'x' } })],
    ['grid event that is not an action', grid({}, { actions: { 'ae-grid-render': 'x' } })],
    ['unknown button property', { component: 'ae-button', props: { onclick: 'x' } }],
    ['unknown button event', { component: 'ae-button', actions: { click: 'x' } }],
    ['wrong type for an attribute property', grid({ loading: 'yes' })],
    ['unknown literal', { component: 'ae-button', props: { variant: 'evil' } }],
    ['reserved column id', grid({ columns: [{ id: 'ae-grid:select' }] })],
    ['reserved pivot column id', grid({ columns: [{ id: 'pivot:1' }] })],
    ['view.sort next to sort', grid({ sort: [], view: { sort: [] } })],
    ['view.grandTotal next to grandTotal', grid({ view: { grandTotal: false }, grandTotal: true })],
    ['view.pivot next to group', grid({ view: { pivot: {} }, group: [] })],
    [
      'view selection next to selectedRowIds',
      grid({ selectedRowIds: [], view: { selection: [] } }),
    ],
    ['long id', { component: 'ae-button', id: 'a'.repeat(201) }],
    ['id with a space', { component: 'ae-button', id: 'my id' }],
    ['long slot', { component: 'ae-button', slot: 'a'.repeat(201) }],
    ['long action id', { component: 'ae-button', actions: { 'ae-button-click': 'a'.repeat(201) } }],
    ['long text child', { component: 'ae-button', children: ['a'.repeat(20_001)] }],
    ['long text property', { component: 'ae-button', props: { ariaLabel: 'a'.repeat(20_001) } }],
  ]) {
    assert.equal(accepts(root), false, label);
  }
  assert.equal(accepts(grid({ selectedRowIds: [], view: { sort: [] } })), true);

  // What the newer "x-" keywords mean is in standard keywords too: a generated id may be
  // longer than a name, a sort list holds 16 keys for each side, "of" narrows "when", and
  // the value of a "top" or "bottom" filter is a count.
  const keys = (count, id) =>
    Array.from({ length: count }, (_, index) => ({ column: id(index), direction: 'asc' }));
  const own = (index) => `c${index}`;
  const generated = (index) => `pivot:["k${index}"]:amount:sum`;
  const rule = (extra) =>
    grid({ columns: [{ id: 'tip', conditional: [{ bold: true, ...extra }] }] });
  const rank = (op, value) => ({ kind: 'number', op, ...(value === undefined ? {} : { value }) });
  for (const [label, root, expected] of [
    [
      'a generated id of 20,000 characters',
      grid({ sort: keys(1, () => `pivot:${'x'.repeat(19_994)}`) }),
      true,
    ],
    [
      'a generated id of 20,001 characters',
      grid({ sort: keys(1, () => `pivot:${'x'.repeat(19_995)}`) }),
      false,
    ],
    ['a column id of 201 characters', grid({ sort: keys(1, () => 'x'.repeat(201)) }), false],
    [
      'a generated width key of 20,000 characters',
      grid({ view: { columnWidths: { [`pivot:${'x'.repeat(19_994)}`]: 100 } } }),
      true,
    ],
    [
      'a generated width key of 20,001 characters',
      grid({ view: { columnWidths: { [`pivot:${'x'.repeat(19_995)}`]: 100 } } }),
      false,
    ],
    ['16 sort keys of each side', grid({ sort: [...keys(16, own), ...keys(16, generated)] }), true],
    ['17 sort keys of the data', grid({ sort: [...keys(17, own), ...keys(1, generated)] }), false],
    [
      '17 sort keys of a pivot',
      grid({ view: { sort: [...keys(1, own), ...keys(17, generated)] } }),
      false,
    ],
    [
      'a rule measured against another column',
      rule({ when: { op: 'gte', value: 0.2 }, of: 'fare' }),
      true,
    ],
    [
      'such a rule with a text condition',
      rule({ when: { op: 'contains', value: 'a' }, of: 'fare' }),
      false,
    ],
    ['such a rule without a value', rule({ when: { op: 'gte' }, of: 'fare' }), false],
    ['the same condition without "of"', rule({ when: { op: 'contains', value: 'a' } }), true],
    ['the 1,000,000,000 largest values', grid({ filters: { fare: rank('top', 1e9) } }), true],
    ['the 1,000,000,001 largest values', grid({ filters: { fare: rank('top', 1e9 + 1) } }), false],
    ['the smallest values without a count', grid({ filters: { fare: rank('bottom') } }), false],
    ['a count as text', grid({ view: { filters: { fare: rank('bottom', '3') } } }), false],
    ['a fraction for another operator', grid({ filters: { fare: rank('gte', 2.5) } }), true],
    [
      'the largest values as one of two conditions',
      grid({ filters: { fare: { kind: 'compound', join: 'and', conditions: [rank('top', 3)] } } }),
      false,
    ],
    ['the largest values as the condition of a rule', rule({ when: rank('top', 3) }), false],
  ]) {
    assert.equal(accepts(root), expected, label);
  }
  // A view that does not carry the key is no conflict, not even an empty one.
  assert.equal(accepts(grid({ sort: [], group: [], filters: {}, view: {} })), true);
  assert.equal(accepts(grid({ sort: [], view: { filters: {} } })), true);
});

test('the catalog says apply-mode edits go to a copy the grid owns', async () => {
  const stale = /objects? (?:you )?passed to the renderer\)|into the document's own inline/;
  for (const file of [
    'packages/agent/component-catalog.json',
    'packages/mcp/component-catalog.json',
    'packages/docs/public/component-catalog.json',
    'packages/docs/public/llms-full.txt',
  ]) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, stale, file);
    assert.match(text, /its own copy of the document\\?'s inline `data`/, file);
  }
});

test('the limits the generator publishes are the ones the validator enforces', async () => {
  const source = await readFile(
    new URL('../packages/agent/src/limits.ts', import.meta.url),
    'utf8',
  );
  const limit = (name) =>
    Number(source.match(new RegExp(`${name}: ([\\d_]+)`))[1].replaceAll('_', ''));
  const validator = await readFile(
    new URL('../packages/agent/src/validate.ts', import.meta.url),
    'utf8',
  );
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  const { node, jsonValue } = schema.$defs;
  assert.equal(node.properties.id.maxLength, limit('maxNameLength'));
  assert.equal(node.properties.slot.maxLength, limit('maxNameLength'));
  assert.equal(node.properties.children.items.anyOf[0].maxLength, limit('maxTextLength'));
  assert.equal(jsonValue.anyOf[0].maxLength, limit('maxTextLength'));
  assert.equal(jsonValue.anyOf[4].maxItems, limit('maxListItems'));
  assert.equal(jsonValue.anyOf[5].maxProperties, limit('maxObjectKeys'));
  assert.equal(jsonValue.anyOf[5].propertyNames.maxLength, limit('maxNameLength'));
  // The rules the schema cannot express name the validator's own numbers.
  const rule = (id) => schema['x-validatorOnly'].find((entry) => entry.id === id).rule;
  const shown = (name) => limit(name).toLocaleString('en-US');
  assert.ok(rule('document-text').includes(`${shown('maxTotalTextLength')} characters`));
  assert.ok(rule('document-values').includes(`at most ${shown('maxValues')} strings`));
  assert.ok(rule('untyped-values').includes(`at most ${shown('maxPropertyValues')} values`));
  const defaults = Object.fromEntries(
    [...validator.matchAll(/const DEFAULT_(MAX_\w+) = (\d+);/g)].map((match) => [
      match[1],
      match[2],
    ]),
  );
  assert.ok(
    rule('document-size').includes(`${defaults.MAX_NODES} nodes and ${defaults.MAX_DEPTH} levels`),
  );
  assert.ok(rule('untyped-values').includes(`at most ${defaults.MAX_PROPERTY_DEPTH} levels`));

  assert.ok(validator.includes(`/${node.properties.id.pattern}/`), 'the id pattern is the same');

  const llms = await readFile(new URL('../packages/docs/public/llms.txt', import.meta.url), 'utf8');
  for (const text of ['200 characters', '20,000 characters', '200,000 characters', '1,000 keys']) {
    assert.ok(llms.includes(text), text);
  }
});

test('every id the grid reserves for its own columns starts with a reserved prefix', async () => {
  const { readdir } = await import('node:fs/promises');
  const directory = new URL('../packages/grid/src/', import.meta.url);
  const files = (await readdir(directory, { recursive: true })).filter(
    (file) => file.endsWith('.ts') && !file.includes('__tests__') && !file.endsWith('.test.ts'),
  );
  const { reservedColumnIdPrefixes } = gridContractModule;
  assert.deepEqual(reservedColumnIdPrefixes, ['ae-grid:', 'pivot:']);
  const reserved = [];
  for (const file of files) {
    const source = await readFile(new URL(file, directory), 'utf8');
    for (const [, name, id] of source.matchAll(/const (\w*COLUMN_ID\w*)\s*=\s*'([^']+)'/g)) {
      reserved.push(`${name} = ${id}`);
      assert.ok(
        reservedColumnIdPrefixes.some((prefix) => id.startsWith(prefix)),
        `${file}: ${name} = '${id}' is not covered by a reserved prefix`,
      );
    }
  }
  for (const id of [
    'SELECT_COLUMN_ID = ae-grid:select',
    'DETAIL_COLUMN_ID = ae-grid:detail',
    'ROW_NUMBER_COLUMN_ID = ae-grid:rownum',
    'ROW_DRAG_COLUMN_ID = ae-grid:rowdrag',
  ]) {
    assert.ok(reserved.includes(id), `${id} missing from ${reserved.join(', ')}`);
  }
  // The pivot's generated ids are the one kind a document may refer to without declaring it.
  const pivot = await readFile(new URL('internal/pivot.ts', directory), 'utf8');
  assert.match(pivot, /const PIVOT_ROWS_ID = 'pivot:rows'/);
  assert.deepEqual(gridContractModule.generatedColumnIdPrefixes, ['pivot:']);
});

test('the catalog marks id properties and conflicting properties for the validator', async () => {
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
  const roles = contracts.flatMap((component) =>
    component.properties
      .filter((property) => property.idRole)
      .map((property) => `${component.tagName}.${property.name}: ${property.idRole}`),
  );
  for (const role of [
    'ae-tab.id: id',
    'ae-tab-panel.id: id',
    'ae-tab.ariaControls: idrefs',
    'ae-tab-panel.ariaLabelledby: idrefs',
    'ae-tabs.value: idrefs',
    'ae-button.ariaLabelledBy: idrefs',
  ]) {
    assert.ok(roles.includes(role), `${role} missing from ${roles.join(', ')}`);
  }
  // No other property is called id or holds ids without being marked.
  for (const component of contracts) {
    for (const property of component.properties) {
      if (/^id$|^aria(Controls|Labelled[Bb]y|Described[Bb]y|Owns)$/.test(property.name)) {
        assert.ok(property.idRole, `${component.tagName}.${property.name}`);
      }
    }
  }
  const grid = contracts.find((component) => component.tagName === 'ae-grid');
  assert.deepEqual(grid.conflicts, gridContract.conflicts);
  // The view first, then what changes one aspect of it, then what needs the rows.
  assert.deepEqual(grid.assignLast, [
    'view',
    'aggregates',
    'filters',
    'advancedFilter',
    'rowFilter',
    'grandTotal',
    'group',
    'pivot',
    'quickFilter',
    'sort',
    'pinnedRows',
    'selectedRowIds',
    'ranges',
    'notes',
    'find',
    'charts',
  ]);
  const excludedBy = (property, key) =>
    gridContract.conflicts
      .filter((entry) => entry.property === property && entry.key === key)
      .flatMap((entry) => entry.with);
  // Only the same thing in both places conflicts: no entry excludes a property for any view.
  assert.deepEqual(excludedBy('view'), []);
  for (const key of ['sort', 'filters', 'quickFilter', 'grandTotal', 'aggregates', 'ranges']) {
    assert.deepEqual(excludedBy('view', key), [key]);
  }
  assert.deepEqual(excludedBy('view', 'selection'), ['selectedRowIds']);
  assert.deepEqual(excludedBy('view', 'pinnedRows'), ['pinnedRows']);
  assert.deepEqual(excludedBy('view', 'group'), ['group', 'pivot']);
  assert.deepEqual(excludedBy('view', 'pivot'), ['pivot', 'group', 'tree', 'columnGroups']);
  // Every separate property that a view also carries is assigned after the view.
  for (const entry of gridContract.conflicts.filter((conflict) => conflict.property === 'view')) {
    for (const name of entry.with) {
      if (name === 'tree' || name === 'columnGroups') continue;
      assert.ok(grid.assignLast.indexOf(name) > 0, name);
    }
  }
  // A conflict that names a key holds for an object with that key only: `pagination: true`
  // next to a view has no page to lose, in the validator and in the schema file alike.
  assert.deepEqual(excludedBy('pagination', 'page'), ['view']);
  const published = JSON.parse(
    await readFile(new URL('../packages/agent/agent-ui.schema.json', import.meta.url), 'utf8'),
  );
  const paged = published.$defs['ae-grid.props'].not.anyOf.find(
    (entry) => entry.required[0] === 'pagination',
  );
  assert.deepEqual(paged, {
    required: ['pagination', 'view'],
    properties: { pagination: { type: 'object', required: ['page'] } },
  });
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const accepts = new Ajv2020({ strict: false }).compile(published);
  for (const [props, expected] of [
    [{ pagination: true, view: {} }, true],
    [{ pagination: { pageSize: 5 }, view: { pagination: { page: 2 } } }, true],
    [{ pagination: { pageSize: 5, page: 2 } }, true],
    [{ pagination: { pageSize: 5, page: 2 }, view: {} }, false],
  ]) {
    const document = { version: '1', root: { component: 'ae-grid', props } };
    assert.equal(accepts(document), expected, JSON.stringify(props));
  }
  assert.deepEqual(excludedBy('pivot'), ['group', 'tree', 'columnGroups']);
  assert.deepEqual(excludedBy('detail'), ['tree']);
  assert.deepEqual(grid.hostOnly, gridContract.hostOnly);
  assert.match(gridContract.notes.join(' '), /conflicting-properties/);
  assert.match(gridContract.notes.join(' '), /reserved-id/);
});

test('what the grid would ignore without a word is refused in the contract and the published schema', async () => {
  const { checkAgentContract, checkValueSchema } = await import('./agent-contract-rules.mjs');
  const published = await readJson('../packages/agent/agent-ui.schema.json');
  const props = published.$defs['ae-grid.props'];

  // A column with `rowSpan` and `colSpan`: the grid lets one win. The off values are no conflict.
  const column = gridProperty('columns').schema.items;
  assert.deepEqual(
    column['x-notTogether'].map((set) => set.keys),
    [{ rowSpan: { not: [false] }, colSpan: { not: [1] } }],
  );
  assert.deepEqual(props.properties.columns.items.not, {
    type: 'object',
    required: ['rowSpan', 'colSpan'],
    properties: { rowSpan: { not: { enum: [false] } }, colSpan: { not: { enum: [1] } } },
  });
  // Settings of a chart that do nothing next to another: every variant of a chart says so.
  const [rows, range, pivot] = gridProperty('charts').schema.items.oneOf;
  assert.deepEqual(rows['x-notTogether'], range['x-notTogether']);
  assert.deepEqual(
    rows['x-notTogether'].map((set) => Object.keys(set.keys).join('+')),
    ['type+axis', 'type+filterByCategory', 'aggregate+filterByCategory', 'rows+filterByCategory'],
  );
  assert.deepEqual(
    pivot['x-notTogether'].map((set) => Object.keys(set.keys).join('+')),
    ['source+axis', 'source+filterByCategory'],
  );
  // The chart types of a time axis are the grid's (`timed` in chart-data.ts).
  const chartData = await readFile(
    new URL('../packages/grid/src/internal/chart-data.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    chartData,
    /spec\.axis === 'time' && \(spec\.type === 'line' \|\| spec\.type === 'area' \|\| spec\.type === 'column'\)/,
  );
  assert.deepEqual(
    gridProperty('charts').schema.items.oneOf[0].properties.type.enum.filter(
      (type) => !rows['x-notTogether'][0].keys.type.in.includes(type),
    ),
    ['column', 'line', 'area'],
  );

  // What needs something else to be set. A chart of the pivot needs row groups and values,
  // both in the pivot that is on display.
  const pivotShown = [
    [
      ['pivot', 'rows'],
      ['pivot', 'values'],
    ],
    [
      ['view', 'pivot', 'rows'],
      ['view', 'pivot', 'values'],
    ],
  ];
  assert.deepEqual(
    grid.agent.requires.map(({ property, key, where, needs }) => ({ property, key, where, needs })),
    [
      { property: 'view', key: 'pagination', where: undefined, needs: [[['pagination']]] },
      { property: 'charts', key: undefined, where: { source: 'pivot' }, needs: pivotShown },
      { property: 'view', key: 'charts', where: { source: 'pivot' }, needs: pivotShown },
    ],
  );
  assert.deepEqual(grid.agent.requires, gridContract.requires);
  const on = { not: { anyOf: [{ enum: [false, null] }, { type: 'array', maxItems: 0 }] } };
  assert.deepEqual(props.allOf[0], {
    anyOf: [
      {
        not: {
          required: ['view'],
          properties: {
            view: { type: 'object', required: ['pagination'], properties: { pagination: {} } },
          },
        },
      },
      { required: ['pagination'], properties: { pagination: on } },
    ],
  });
  assert.equal(props.allOf.length, 3);
  assert.deepEqual(props.allOf[1].anyOf[2], {
    allOf: [
      {
        required: ['view'],
        properties: {
          view: {
            type: 'object',
            required: ['pivot'],
            properties: {
              pivot: { type: 'object', required: ['rows'], properties: { rows: on } },
            },
          },
        },
      },
      {
        required: ['view'],
        properties: {
          view: {
            type: 'object',
            required: ['pivot'],
            properties: {
              pivot: { type: 'object', required: ['values'], properties: { values: on } },
            },
          },
        },
      },
    ],
  });
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const accepts = new Ajv2020({ strict: false }).compile(published);
  const pivotOn = { rows: [{ column: 'a' }], values: [{ column: 'a' }] };
  for (const [written, expected] of [
    [{ columns: [{ id: 'a', rowSpan: true, colSpan: 2 }] }, false],
    [{ columns: [{ id: 'a', rowSpan: { blanks: true }, colSpan: { field: 'n' } }] }, false],
    [{ columns: [{ id: 'a', rowSpan: false, colSpan: 2 }] }, true],
    [{ columns: [{ id: 'a', rowSpan: true, colSpan: 1 }] }, true],
    [{ view: { pagination: { page: 2 } } }, false],
    [{ pagination: false, view: { pagination: { page: 2 } } }, false],
    [{ pagination: true, view: { pagination: { page: 2 } } }, true],
    [{ pagination: { pageSize: 5 }, view: { pagination: { page: 2 } } }, true],
    [{ view: {} }, true],
    [{ charts: [{ id: 'p', source: 'pivot' }] }, false],
    [{ charts: [{ id: 'c', series: ['a'] }] }, true],
    [
      {
        charts: [
          { id: 'c', series: ['a'] },
          { id: 'p', source: 'pivot' },
        ],
      },
      false,
    ],
    [{ pivot: null, charts: [{ id: 'p', source: 'pivot' }] }, false],
    [{ pivot: {}, charts: [{ id: 'p', source: 'pivot' }] }, false],
    [{ pivot: { rows: pivotOn.rows }, charts: [{ id: 'p', source: 'pivot' }] }, false],
    [{ pivot: { ...pivotOn, values: [] }, charts: [{ id: 'p', source: 'pivot' }] }, false],
    [{ pivot: pivotOn, charts: [{ id: 'p', source: 'pivot' }] }, true],
    [{ view: { pivot: pivotOn, charts: [{ id: 'p', source: 'pivot' }] } }, true],
    [{ view: { charts: [{ id: 'p', source: 'pivot' }] } }, false],
    [{ charts: [{ id: 'c', series: ['a'], axis: 'time', type: 'bar' }] }, false],
    [{ charts: [{ id: 'c', series: ['a'], axis: 'time', type: 'area' }] }, true],
    [{ charts: [{ id: 'c', series: ['a'], axis: 'time' }] }, true],
    [{ charts: [{ id: 'c', series: ['a'], filterByCategory: true, aggregate: 'none' }] }, false],
    [{ charts: [{ id: 'c', series: ['a'], filterByCategory: false, aggregate: 'none' }] }, true],
    [{ pivot: pivotOn, charts: [{ id: 'p', source: 'pivot', filterByCategory: true }] }, false],
  ]) {
    const document = { version: '1', root: { component: 'ae-grid', props: written } };
    assert.equal(accepts(document), expected, JSON.stringify(written));
  }

  // The contract's own rules for the two forms.
  const object = (extra) => ({
    type: 'object',
    additionalProperties: false,
    properties: { a: { type: 'boolean' }, b: { type: 'boolean' } },
    ...extra,
  });
  const reason = 'the component would draw one of them only';
  assert.doesNotThrow(() =>
    checkValueSchema(
      object({ 'x-notTogether': [{ keys: { a: {}, b: { in: [true] } }, reason }] }),
      'x',
    ),
  );
  for (const sets of [
    [],
    [{ keys: { a: {} }, reason }],
    [{ keys: { a: {}, c: {} }, reason }],
    [{ keys: { a: {}, b: {} }, reason: 'no' }],
    [{ keys: { a: {}, b: { among: [true] } }, reason }],
    [{ keys: { a: {}, b: { in: [{}] } }, reason }],
  ]) {
    assert.throws(
      () => checkValueSchema(object({ 'x-notTogether': sets }), 'x'),
      /x-notTogether must be/,
      JSON.stringify(sets),
    );
  }
  const contract = (requires) => ({
    tagName: 'ae-x',
    properties: { a: object({}), b: { type: 'boolean' } },
    requires,
  });
  assert.doesNotThrow(() =>
    checkAgentContract(contract([{ property: 'a', key: 'a', needs: [[['b']]], reason }]), 'x.mjs'),
  );
  for (const requires of [
    [{ property: 'c', needs: [[['b']]], reason }],
    [{ property: 'a', needs: [], reason }],
    [{ property: 'a', needs: [[['c']]], reason }],
    [{ property: 'a', needs: [['b']], reason }],
    [{ property: 'a', needs: [[]], reason }],
    [{ property: 'a', needs: [[['b', 'x', 'y', 'z']]], reason }],
    [{ property: 'a', needs: [[['b']]] }],
    [{ property: 'a', where: {}, needs: [[['b']]], reason }],
  ]) {
    assert.throws(
      () => checkAgentContract(contract(requires), 'x.mjs'),
      /requires must be a list/,
      JSON.stringify(requires),
    );
  }
});

test('the options of a PDF export that only a page can pass reach no document', async () => {
  // `exportPdf()` takes them as an argument. No property of the grid, key of the view, menu
  // item or clipboard option of a document carries an export option, so a font file (bytes)
  // or a page limit cannot arrive in JSON; the names are refused with a reason.
  const types = await readFile(new URL('../packages/grid/src/types.ts', import.meta.url), 'utf8');
  const options = types.slice(types.indexOf('export interface AeGridPdfExportOptions'));
  for (const name of ['font', 'boldFont', 'maxPages', 'tagged']) {
    assert.match(options.slice(0, options.indexOf('\n}\n')), new RegExp(`\\n  ${name}\\?:`), name);
    assert.ok(Object.hasOwn(grid.agent.notProperties, name), name);
    assert.equal(gridProperty(name), undefined, name);
  }
  const keys = new Set();
  const walk = (schema) => {
    if (Array.isArray(schema)) return schema.forEach(walk);
    if (schema === null || typeof schema !== 'object') return;
    for (const key of Object.keys(schema.properties ?? {})) keys.add(key);
    for (const [key, child] of Object.entries(schema)) {
      if (!key.startsWith('x-') && key !== 'enum' && key !== 'required') walk(child);
    }
  };
  for (const schema of Object.values(gridContract.properties)) walk(schema);
  for (const name of ['font', 'boldFont', 'maxPages', 'tagged', 'signal', 'downloadFileName']) {
    assert.ok(!keys.has(name), `a schema of the grid contract has the key "${name}"`);
  }
  // No property of the element is typed with the export options either.
  for (const property of grid.properties) {
    assert.doesNotMatch(property.type, /ExportOptions/, property.name);
  }
  // The cancelable event of an export is not an action; the finished export is.
  const exportEvents = Object.fromEntries(
    grid.events
      .filter((event) => /export/.test(event.name))
      .map((e) => [e.name, e.action !== false]),
  );
  assert.deepEqual(exportEvents, {
    'ae-grid-export': true,
    'ae-grid-export-progress': false,
    'ae-grid-export-start': false,
  });
  // Points with an x need a list in the cell, which a document's rows cannot hold.
  const sparkline = gridProperty('columns').schema.items.properties.cell.oneOf.find(
    (variant) => variant.properties.kind.const === 'sparkline',
  );
  assert.deepEqual(Object.keys(sparkline['x-refusedKeys']), ['xKey', 'yKey', 'xAxis', 'timeZone']);
  const cells = types.slice(types.indexOf("kind: 'sparkline';"));
  for (const name of Object.keys(sparkline['x-refusedKeys'])) {
    assert.match(cells.slice(0, cells.indexOf("kind: 'button';")), new RegExp(`${name}\\?:`), name);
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

test('every number a document may set has a range, in the contract and in the published schema', async () => {
  const catalog = await readJson('../packages/agent/component-catalog.json');
  const schema = await readJson('../packages/agent/agent-ui.schema.json');
  const bounded = (entry) =>
    (Number.isFinite(entry.minimum) || Number.isFinite(entry.exclusiveMinimum)) &&
    Number.isFinite(entry.maximum);
  const isNumeric = (entry) => {
    const types = [entry.type].flat().filter(Boolean);
    return types.length > 0 && types.every((type) => type === 'number' || type === 'integer');
  };
  /** Every schema under `entry` that takes numbers and nothing else, with where it is. */
  const numbers = (entry, where, found = []) => {
    if (Array.isArray(entry))
      entry.forEach((item, index) => numbers(item, `${where}[${index}]`, found));
    else if (entry !== null && typeof entry === 'object') {
      if (isNumeric(entry) && entry.enum === undefined && entry.const === undefined)
        found.push([where, entry]);
      for (const [key, value] of Object.entries(entry)) {
        if (key === 'enum' || key === 'required' || key.startsWith('x-')) continue;
        numbers(value, `${where}.${key}`, found);
      }
    }
    return found;
  };
  let properties = 0;
  let nested = 0;
  for (const component of catalog.components) {
    const published = schema.$defs[`${component.tagName}.props`].properties;
    for (const property of component.properties) {
      const where = `${component.tagName}.${property.name}`;
      if (/\bnumber\b/.test(property.type)) {
        // The type text alone says "a number": the contract has to say which numbers.
        assert.ok(property.schema, `${where} is a number without a schema in its agent contract`);
        assert.ok(isNumeric(property.schema), `${where} must take numbers only`);
        properties += 1;
      }
      if (!property.schema) continue;
      for (const [at, entry] of numbers(property.schema, where)) {
        assert.ok(bounded(entry), `${at} has no lower or no upper bound`);
        nested += 1;
      }
      // The published schema refuses the same numbers.
      for (const [at, entry] of numbers(published[property.name], where))
        assert.ok(bounded(entry), `published ${at} has no lower or no upper bound`);
      if (isNumeric(property.schema)) {
        for (const keyword of ['type', 'minimum', 'maximum', 'exclusiveMinimum'])
          assert.equal(
            published[property.name][keyword],
            property.schema[keyword],
            `${where} ${keyword}`,
          );
      }
    }
  }
  assert.equal(properties, 25);
  assert.ok(nested > 60, `${nested} numeric schemas`);
});

test('the ranges of the core contract are the ones the elements keep to', async () => {
  const { limits } = await import('../packages/core/agent-contract.mjs');
  const source = async (file) =>
    readFile(new URL(`../packages/core/src/${file}`, import.meta.url), 'utf8');
  const constant = (text, name) => {
    const match = text.match(new RegExp(`export const ${name} = ([\\w.]+);`));
    assert.ok(match, `packages/core/src no longer defines ${name}; update this test`);
    return match[1] === 'Number.MAX_SAFE_INTEGER'
      ? Number.MAX_SAFE_INTEGER
      : Number(match[1].replaceAll('_', ''));
  };
  const pages = await source('pagination/pages.ts');
  assert.equal(limits.maxSiblingCount, constant(pages, 'MAX_SIBLING_COUNT'));
  assert.equal(limits.maxPages, constant(pages, 'MAX_TOTAL_PAGES'));
  assert.equal(
    limits.maxDelay,
    constant(await source('internal/timer-delay.ts'), 'MAX_TIMER_DELAY'),
  );

  const catalog = await readJson('../packages/agent/component-catalog.json');
  const range = (tagName, name) => {
    const { schema } = catalog.components
      .find((component) => component.tagName === tagName)
      .properties.find((property) => property.name === name);
    return [schema.type, schema.minimum, schema.maximum];
  };
  assert.deepEqual(range('ae-pagination', 'siblingCount'), ['integer', 0, limits.maxSiblingCount]);
  assert.deepEqual(range('ae-pagination', 'totalPages'), ['integer', 0, limits.maxPages]);
  assert.deepEqual(range('ae-pagination', 'currentPage'), ['integer', 1, limits.maxPages]);
  assert.deepEqual(range('ae-toast', 'duration'), ['number', 0, limits.maxDelay]);
  assert.deepEqual(range('ae-tooltip', 'hoverDelay'), ['number', 0, limits.maxDelay]);
  assert.deepEqual(range('ae-tooltip', 'hideDelay'), ['number', 0, limits.maxDelay]);
  // A list in a document holds no more entries than this, so a larger limit would do nothing.
  assert.deepEqual(range('ae-autocomplete', 'maxItems'), ['integer', 0, limits.maxOptions]);
});

test('the grid README and the catalog name the same events', async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
  const readme = await read('../packages/grid/README.md');
  const listed = grid.events.map((event) => event.name);

  // The table under "## Events" is the list of what the grid fires.
  const start = readme.indexOf('\n## Events\n');
  assert.ok(start > 0, 'the grid README has an "Events" section');
  const section = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const documented = [...section.matchAll(/^\| `(ae-grid-[a-z-]+)` \|/gm)].map((match) => match[1]);
  assert.equal(new Set(documented).size, documented.length, 'an event is in the table once');

  // Events the grid fires that the catalog leaves out on purpose. There are none: an event a
  // document cannot use is listed with `action: false` instead, so the catalog still describes it.
  const notListed = [];
  assert.deepEqual(
    documented.filter((name) => !notListed.includes(name)).sort(),
    [...listed].sort(),
    'the table of the README and the catalog name the same events',
  );
  for (const name of notListed) assert.ok(!listed.includes(name), name);
  assert.equal(listed.length, 47);

  // The README names the events that cannot be actions, and they are the contract's.
  const sentence = readme
    .split('\n')
    .find((line) => line.startsWith('- **Events.** All events can be mapped to actions except'));
  assert.ok(sentence, 'the grid README says which events cannot be actions');
  const told = sentence.slice(0, sentence.indexOf('The catalog ('));
  const withheld = [...told.matchAll(/`(ae-grid-[a-z-]+)`/g)]
    .map((match) => match[1])
    // Named as what a document maps instead.
    .filter(
      (name) =>
        !['ae-grid-context-menu-action', 'ae-grid-export', 'ae-grid-view-change'].includes(name),
    );
  assert.deepEqual([...new Set(withheld)].sort(), [...gridContract.nonActionEvents].sort());
  assert.deepEqual(
    grid.events
      .filter((event) => event.action === false)
      .map((event) => event.name)
      .sort(),
    [...gridContract.nonActionEvents].sort(),
  );

  // No text names an event the grid does not fire. Other names of that shape are listed here:
  // custom properties (`--ae-grid-...`) are left out by the pattern.
  const otherNames = new Set([
    // The `type` of the rows a drag carries, and part of its media type.
    'ae-grid-rows',
  ]);
  for (const path of [
    '../packages/grid/README.md',
    '../packages/agent/README.md',
    '../packages/mcp/README.md',
    '../packages/docs/src/content/docs/agentic-ui/generate-safely.mdx',
    '../packages/docs/src/content/docs/components/grid.mdx',
    '../CHANGELOG.md',
  ]) {
    const text = await read(path);
    for (const match of text.matchAll(/(?:^|[^-a-z])(ae-grid-[a-z]+(?:-[a-z]+)*)/gm)) {
      const name = match[1];
      assert.ok(
        listed.includes(name) || otherNames.has(name),
        `${path} names ${name}, which the grid does not fire`,
      );
    }
  }
});

test('the pagination texts say what the sibling limit bounds', async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
  const { default: coreContract, limits } = await import('../packages/core/agent-contract.mjs');
  const note = coreContract.find((entry) => entry.tagName === 'ae-pagination').notes.join(' ');
  const pagination = catalog.components.find((component) => component.tagName === 'ae-pagination');
  const texts = {
    'the contract note': note,
    'the catalog': JSON.stringify(pagination),
    'the element': await read('../packages/core/src/pagination/ae-pagination.ts'),
    'the page model': await read('../packages/core/src/pagination/pages.ts'),
    'the docs page': await read('../packages/docs/src/content/docs/components/pagination.mdx'),
    'the agent README': await read('../packages/agent/README.md'),
    'llms-full.txt': await read('../packages/docs/public/llms-full.txt'),
  };
  // Near an end of the range the buttons that do not fit on one side are drawn on the other:
  // page 1 of 80 with 10 siblings has 22 page buttons after it. So the limit of 10 is a limit
  // of `siblingCount`, and the bound on what is drawn is the 25 entries.
  for (const [where, text] of Object.entries(texts)) {
    assert.doesNotMatch(text, /at most \d+ (?:page buttons|siblings) on each side/i, where);
    assert.doesNotMatch(text, /Most page buttons shown on each side/, where);
  }
  assert.match(note, new RegExp(`at most ${2 * limits.maxSiblingCount + 5} page buttons and gaps`));
  assert.match(note, /pages 1 to 23, a gap and page 80/);
});

test('the merged-cells rule says that a list of hidden columns in the view replaces the flags', async () => {
  const { validatorOnlyRules } = await import('./agent-validator-only-rules.mjs');
  const published = JSON.parse(
    await readFile(new URL('../packages/mcp/agent-ui.schema.json', import.meta.url), 'utf8'),
  )['x-validatorOnly'].find((entry) => entry.id === 'merged-cells').rule;
  const rule = validatorOnlyRules.find((entry) => entry.id === 'merged-cells').rule;
  assert.equal(published, rule);
  // `view.hidden`, when present, is the whole statement: a column with `hidden: true` that the
  // list leaves out is shown, and counts (`packages/agent/test/grid-shown-columns.test.ts`).
  assert.match(rule, /`view\.hidden`[^.]*replaces the columns' own `hidden`/);
  assert.match(rule, /a column with `hidden: true` that the list leaves out is shown and counts/);
  assert.doesNotMatch(rule, /\(`hidden: true`, or listed in `view\.hidden`\)/);
  const note = gridContract.notes.find((entry) => entry.startsWith('What merged cells cost'));
  assert.match(note, /replaces the columns' own `hidden`/);
});

test('the text-units rule says which text is not counted', async () => {
  const { validatorOnlyRules } = await import('./agent-validator-only-rules.mjs');
  const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
  const rule = validatorOnlyRules.find((entry) => entry.id === 'text-units').rule;
  const published = JSON.parse(await read('../packages/mcp/agent-ui.schema.json'))[
    'x-validatorOnly'
  ].find((entry) => entry.id === 'text-units').rule;
  assert.equal(published, rule);
  // A generated id is exempt (`overUnits` in packages/agent/src/value-schema.ts).
  assert.match(rule, /"x-generatedPrefixes"[^.]*is not counted/);
  assert.match(rule, /"x-generatedMaxLength"/);
  const readme = await read('../packages/agent/README.md');
  const row = readme.split('\n').find((line) => line.startsWith('| A column id, field name'));
  assert.ok(row, 'the README has the row on the unit limit');
  assert.match(row, /Not counted: a reference to a column the grid generates/);
  assert.ok(
    row.includes(`${gridContract.limits.maxGeneratedIdLength.toLocaleString('en-US')} characters`),
  );
  assert.ok(readme.includes(`| \`text-units\` | ${rule} |`));
  // The types say that a view's list of hidden columns takes the place of the columns' flags.
  const types = await read('../packages/agent/src/types.ts');
  assert.match(types, /`hiddenKey` applies only when the view has no such list/);
});
