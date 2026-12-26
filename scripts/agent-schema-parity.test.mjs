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
  ]) {
    assert.equal(explained(issue), false, issue.message);
  }
});
