import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { validateAgentUi } from '../packages/agent/dist/index.js';
import { compareSchemaAndValidator } from './agent-schema-parity.mjs';
import { validatorOnlyRuleOf, validatorOnlyRules } from './agent-validator-only-rules.mjs';

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const schema = await readJson('../packages/agent/agent-ui.schema.json');
const catalog = await readJson('../packages/agent/component-catalog.json');
const accepts = new Ajv2020({ strict: false }).compile(schema);

test('the schema file and the validator agree on documents generated from the schema', () => {
  let compared = 0;
  const byRule = new Map();
  for (const seed of [1, 2, 3]) {
    const result = compareSchemaAndValidator({
      schema,
      catalog,
      accepts,
      validate: validateAgentUi,
      seed,
      rounds: 4,
    });
    // The schema never refuses what the validator accepts, and the validator refuses a
    // schema-valid document only under a published validator-only rule.
    assert.deepEqual(result.failures.slice(0, 20), [], `seed ${seed}`);
    compared += result.compared;
    for (const [rule, count] of result.byRule) byRule.set(rule, (byRule.get(rule) ?? 0) + count);
    assert.ok(result.acceptedByBoth > 5000, `documents accepted by both: ${result.acceptedByBoth}`);
    assert.ok(result.refusedByBoth > 5000, `documents refused by both: ${result.refusedByBoth}`);
  }
  assert.ok(compared > 50_000, `documents compared: ${compared}`);
  // The generated documents reach the rules; a rule that nothing reaches is not being tested.
  for (const id of [
    'unique-ids',
    'references',
    'safe-patterns',
    'intl',
    'value-budgets',
    'document-values',
    'document-text',
    'document-size',
    'safe-urls',
    'charts',
  ]) {
    assert.ok((byRule.get(id) ?? 0) > 0, `no generated document was refused under "${id}"`);
  }
  console.log(
    `schema and validator: ${compared} documents; validator-only refusals: ${[...byRule]
      .map(([rule, count]) => `${rule} ${count}`)
      .join(', ')}`,
  );
});

test('a conflict that names a key is the same in the schema file and in the validator', () => {
  // The generated documents rarely set two properties at once, so these pairs are written out.
  const grid = (props) => ({ version: '1', root: { component: 'ae-grid', props } });
  for (const [props, expected] of [
    // Only an object can have the key: `true` next to a view has no page to lose.
    [{ pagination: true, view: {} }, true],
    [{ pagination: { pageSize: 5 }, view: { pagination: { page: 2 } } }, true],
    [{ pagination: { pageSize: 5, page: 2 } }, true],
    [{ pagination: { pageSize: 5, page: 2 }, view: {} }, false],
    [{ view: { sort: [] }, sort: [] }, false],
    [{ view: {}, sort: [] }, true],
    [{ view: { charts: [] }, charts: [] }, false],
    [{ view: {}, charts: [] }, true],
  ]) {
    assert.equal(accepts(grid(props)), expected, `schema: ${JSON.stringify(props)}`);
    assert.equal(validateAgentUi(grid(props)).ok, expected, `validator: ${JSON.stringify(props)}`);
  }
});

test('what a grid would ignore or cut is refused by the schema file and the validator alike', () => {
  // Rules between keys and between properties, written out: generated documents seldom hit them.
  const grid = (props) => ({ version: '1', root: { component: 'ae-grid', props } });
  const columns = [
    { id: 'region' },
    { id: 'day', type: 'date' },
    { id: 'amount', type: 'number' },
    { id: 'units', type: 'number' },
  ];
  const chart = (extra) => ({ id: 'c', category: 'region', series: ['amount'], ...extra });
  const pivot = { rows: [{ column: 'region' }], values: [{ column: 'amount' }] };
  const ofPivot = { id: 'p', source: 'pivot' };
  for (const [props, expected] of [
    // A column merges rows or spans columns; the off values are no conflict.
    [{ columns: [{ id: 'a', rowSpan: true, colSpan: 2 }] }, false],
    [{ columns: [{ id: 'a', rowSpan: { by: 'b' }, colSpan: { field: 'n' } }] }, false],
    [{ columns: [{ id: 'a', rowSpan: false, colSpan: 2 }] }, true],
    [{ columns: [{ id: 'a', rowSpan: true, colSpan: 1 }] }, true],
    [
      {
        columns: [
          { id: 'a', rowSpan: true },
          { id: 'b', colSpan: 2 },
        ],
      },
      true,
    ],
    // The page of a view is read while the grid shows pages.
    [{ view: { pagination: { page: 2 } } }, false],
    [{ pagination: false, view: { pagination: { page: 2 } } }, false],
    [{ pagination: true, view: { pagination: { page: 2 } } }, true],
    [{ pagination: { pageSize: 10 }, view: { pagination: { page: 2 } } }, true],
    [{ pagination: false, view: {} }, true],
    // A chart of the pivot needs a pivot, wherever either is written.
    [{ columns, charts: [ofPivot] }, false],
    [{ columns, charts: [chart(), ofPivot] }, false],
    [{ columns, view: { charts: [ofPivot] } }, false],
    [{ columns, pivot: null, charts: [ofPivot] }, false],
    [{ columns, pivot: {}, charts: [ofPivot] }, false],
    [{ columns, pivot: { rows: pivot.rows }, charts: [ofPivot] }, false],
    [{ columns, pivot: { values: pivot.values }, charts: [ofPivot] }, false],
    [{ columns, pivot: { rows: [], values: pivot.values }, charts: [ofPivot] }, false],
    [{ columns, pivot, charts: [ofPivot] }, true],
    [{ columns, pivot, view: { charts: [ofPivot] } }, true],
    [{ columns, view: { pivot, charts: [ofPivot] } }, true],
    [{ columns, charts: [chart()] }, true],
    // Settings of a chart that do nothing next to another.
    [{ columns, charts: [chart({ category: 'day', axis: 'time' })] }, true],
    [{ columns, charts: [chart({ category: 'day', axis: 'time', type: 'line' })] }, true],
    [{ columns, charts: [chart({ category: 'day', axis: 'category', type: 'bar' })] }, true],
    [{ columns, charts: [chart({ category: 'day', axis: 'time', type: 'bar' })] }, false],
    [{ columns, charts: [chart({ category: 'day', axis: 'time', type: 'pie' })] }, false],
    [{ columns, charts: [chart({ category: 'day', axis: 'time', type: 'scatter' })] }, false],
    [{ columns, pivot, charts: [{ ...ofPivot, axis: 'time' }] }, false],
    [{ columns, charts: [chart({ filterByCategory: true })] }, true],
    [{ columns, charts: [chart({ filterByCategory: true, rows: null })] }, true],
    [{ columns, charts: [chart({ filterByCategory: false, aggregate: 'none' })] }, true],
    [{ columns, charts: [chart({ filterByCategory: true, aggregate: 'none' })] }, false],
    [{ columns, charts: [chart({ filterByCategory: true, rows: { start: 0, end: 1 } })] }, false],
    [
      { columns, charts: [chart({ filterByCategory: true, type: 'scatter', category: 'units' })] },
      false,
    ],
    [{ columns, pivot, charts: [{ ...ofPivot, filterByCategory: true }] }, false],
    // Keys the grid has that a document cannot use.
    [{ columns: [{ id: 't', cell: { kind: 'sparkline', xAxis: 'time' } }] }, false],
    [{ columns, maxPages: 10 }, false],
  ]) {
    assert.equal(accepts(grid(props)), expected, `schema: ${JSON.stringify(props)}`);
    assert.equal(validateAgentUi(grid(props)).ok, expected, `validator: ${JSON.stringify(props)}`);
  }
  // What depends on the columns or the rows is the validator's, each under a published rule.
  const rule = { when: { op: 'blank' }, span: 2 };
  const wide = (count) =>
    Array.from({ length: count }, (_, index) => ({ id: `w${index}`, colSpan: 2 }));
  const hiding = (list, id) =>
    list.map((column) => (column.id === id ? { ...column, hidden: true } : column));
  for (const [props, id] of [
    [{ columns, charts: [chart({ type: 'pie', series: ['amount', 'units'] })] }, 'charts'],
    [
      {
        columns,
        pivot: { rows: pivot.rows, values: [...pivot.values, { column: 'units' }] },
        charts: [{ ...ofPivot, type: 'donut' }],
      },
      'charts',
    ],
    [{ columns, charts: [chart({ axis: 'time' })] }, 'charts'],
    [{ columns, charts: [{ id: 'c', series: ['amount'], axis: 'time' }] }, 'charts'],
    [{ columns, charts: [{ id: 'c', series: ['amount'], filterByCategory: true }] }, 'charts'],
    [{ columns: [{ id: 'a', rowSpan: true }, ...wide(32)] }, 'merged-cells'],
    [
      {
        columns: [{ id: 'a', rowSpan: true }, ...wide(32)],
        data: Array.from({ length: 4097 }, () => ({ a: 1 })),
      },
      'merged-cells',
    ],
    [
      {
        columns: Array.from({ length: 196 }, (_, index) => ({
          id: `c${index}`,
          colSpan: { field: 'n', rules: Array.from({ length: 20 }, () => rule) },
        })),
      },
      'merged-cells',
    ],
    // A view that lists hidden columns says so for every column: `w3` is shown again.
    [
      { columns: [{ id: 'a', rowSpan: true }, ...hiding(wide(32), 'w3')], view: { hidden: [] } },
      'merged-cells',
    ],
    // A group that cannot be folded shows all its columns, whatever the view lists.
    [
      {
        columns: [{ id: 'a', rowSpan: true }, ...wide(32)],
        columnGroups: [{ id: 'pair', children: ['w3', 'w4'] }],
        view: { collapsedColumnGroups: ['pair'] },
      },
      'merged-cells',
    ],
    // With a pivot the grid lays out other columns, and every column of the document counts.
    [
      {
        columns: [{ id: 'a', rowSpan: true }, ...hiding(wide(32), 'w3'), ...columns],
        pivot,
      },
      'merged-cells',
    ],
  ]) {
    const result = validateAgentUi(grid(props));
    assert.equal(accepts(grid(props)), true, `schema: ${JSON.stringify(props).slice(0, 200)}`);
    assert.equal(result.ok, false, JSON.stringify(props).slice(0, 200));
    assert.deepEqual(result.issues.map(validatorOnlyRuleOf), [id], result.issues[0].message);
  }
  // Inside the bounds: the same documents one step smaller.
  for (const props of [
    { columns: [{ id: 'a', rowSpan: true }, ...wide(31)] },
    {
      columns: [{ id: 'a', rowSpan: true }, ...wide(32)],
      data: Array.from({ length: 4096 }, () => ({ a: 1 })),
    },
    {
      columns: Array.from({ length: 195 }, (_, index) => ({
        id: `c${index}`,
        colSpan: { field: 'n', rules: Array.from({ length: 20 }, () => rule) },
      })),
    },
    {
      columns,
      charts: [chart({ type: 'pie', series: ['amount', 'units'], hiddenSeries: ['units'] })],
    },
    // Columns the grid does not lay out cost it nothing: hidden by the column, by the view,
    // or left out by a folded group.
    { columns: [{ id: 'a', rowSpan: true }, ...hiding(wide(32), 'w3')] },
    { columns: [{ id: 'a', rowSpan: true }, ...wide(32)], view: { hidden: ['w3'] } },
    {
      columns: [{ id: 'a', rowSpan: true }, ...wide(32)],
      columnGroups: [{ id: 'pair', children: ['w3', 'w4'], collapsible: true }],
      view: { collapsedColumnGroups: ['pair'] },
    },
    {
      columns: Array.from({ length: 196 }, (_, index) => ({
        id: `c${index}`,
        colSpan: { field: 'n', rules: Array.from({ length: 20 }, () => rule) },
        ...(index === 40 ? { hidden: true } : {}),
      })),
    },
  ]) {
    assert.equal(validateAgentUi(grid(props)).ok, true, JSON.stringify(props).slice(0, 200));
    assert.equal(accepts(grid(props)), true);
  }
});

test('the validator-only rules are published where a model and a host read them', async () => {
  const ids = validatorOnlyRules.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    schema['x-validatorOnly'],
    validatorOnlyRules.map(({ id, rule }) => ({ id, rule })),
  );
  const llmsFull = await readFile(
    new URL('../packages/docs/public/llms-full.txt', import.meta.url),
    'utf8',
  );
  const readme = await readFile(new URL('../packages/agent/README.md', import.meta.url), 'utf8');
  for (const { id, rule } of validatorOnlyRules) {
    assert.ok(llmsFull.includes(`\`${id}\`: ${rule}`), `llms-full.txt: ${id}`);
    assert.ok(readme.includes(`\`${id}\``), `packages/agent/README.md: ${id}`);
  }
});

test('formulas over the budget of work are refused under the published rule for formulas', () => {
  const join = `CONCAT(${Array(16).fill('[t]').join(',')})`;
  const grid = (props) => ({
    version: '1',
    root: { component: 'ae-grid', props: { ariaLabel: 'Orders', ...props } },
  });
  const documents = {
    // (Text with letters beyond U+00FF: its case counts four steps a character, and it takes
    // two bytes a character.)
    'all rows': grid({
      columns: [
        { id: 't' },
        ...Array.from({ length: 13 }, (_, index) => ({
          id: `c${index}`,
          formula: 'LEN(UPPER(UPPER([t])))',
        })),
      ],
      data: Array.from({ length: 5000 }, () => ({ t: 'ж'.repeat(1000) })),
    }),
    'the text they hold': grid({
      columns: [
        { id: 't' },
        ...Array.from({ length: 14 }, (_, index) => ({
          id: `c${index}`,
          type: 'text',
          formula: '[t]',
        })),
      ],
      data: Array.from({ length: 5000 }, () => ({ t: 'ж'.repeat(1000) })),
    }),
    'one row': grid({
      columns: [
        { id: 't' },
        { id: 'long', type: 'text', formula: join },
        { id: 'deep', formula: `LEN(${'UPPER('.repeat(17)}[long]${')'.repeat(17)})` },
      ],
      data: [{ t: 'ж'.repeat(2000) }],
    }),
    'rows the application assigns': grid({
      columns: [
        { id: 't' },
        { id: 'long', type: 'text', formula: join },
        ...Array.from({ length: 10 }, (_, index) => ({
          id: `c${index}`,
          formula: 'LEN(UPPER(LOWER(UPPER([long]))))',
        })),
      ],
    }),
  };
  for (const [label, document] of Object.entries(documents)) {
    // The schema of one property cannot count work over columns and rows.
    assert.equal(accepts(document), true, `${label}: schema`);
    const result = validateAgentUi(document);
    assert.equal(result.ok, false, label);
    assert.deepEqual(
      result.issues.map((issue) => `${issue.code} ${validatorOnlyRuleOf(issue)}`),
      ['limit-exceeded formulas'],
      label,
    );
  }
});

test('an issue the schema could have expressed is not attributed to a validator-only rule', () => {
  const explained = (issue) => validatorOnlyRules.some((rule) => rule.matches(issue));
  for (const issue of [
    { code: 'limit-exceeded', message: 'Text must be at most 200 characters long.' },
    { code: 'limit-exceeded', message: 'List must have at most 200 items.' },
    { code: 'unknown-property', message: 'Unknown key "x".' },
    { code: 'unsafe-key', message: 'The key "__proto__" is not allowed.' },
    { code: 'invalid-property', message: 'Text must be a decimal number such as "12.5".' },
    { code: 'conflicting-properties', message: '"sort" cannot be set together with "view.sort".' },
    { code: 'reserved-id', message: 'Ids that start with "ae-grid:" are reserved.' },
    {
      code: 'conflicting-properties',
      path: '$.root.props.columns[0].colSpan',
      message: '"colSpan" cannot be set together with "rowSpan" here: a cell covers several rows.',
    },
    {
      code: 'conflicting-properties',
      path: '$.root.props.charts[0].axis',
      message: '"axis" cannot be set together with "type" here: a time axis is for some types.',
    },
    {
      code: 'invalid-property',
      path: '$.root.props.charts[0].source',
      message: 'source: "pivot" in "charts" needs "pivot" or "view.pivot" to be set: a chart.',
    },
    {
      code: 'invalid-property',
      path: '$.root.props.view.pagination',
      message: '"view.pagination" needs "pagination" to be set: the page of a view is read.',
    },
  ]) {
    assert.equal(explained(issue), false, issue.message);
  }
});
