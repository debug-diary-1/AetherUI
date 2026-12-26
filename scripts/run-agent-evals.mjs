#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { validateAgentUi } from '../packages/agent/dist/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

/**
 * Cases can describe large values without spelling them out. Anywhere in a document:
 * `{ "$repeat": { "count": 5001, "value": { "n": 1 } } }` is a list of 5,001 such values,
 * `{ "$text": { "count": 201, "value": "x" } }` is that text 201 times over,
 * `{ "$keys": { "count": 1001, "prefix": "k", "value": 1 } }` is an object with the keys k0 to k1000,
 * `{ "$nest": { "count": 100, "node": { "component": "ae-alert" } } }` is 100 such nodes, each the
 * only child of the one before.
 */
function expand(value) {
  if (Array.isArray(value)) return value.map(expand);
  if (typeof value !== 'object' || value === null) return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === '$repeat') {
    const { count, value: item } = value.$repeat;
    return Array.from({ length: count }, () => expand(item));
  }
  if (keys.length === 1 && keys[0] === '$text') return value.$text.value.repeat(value.$text.count);
  if (keys.length === 1 && keys[0] === '$keys') {
    const { count, prefix, value: item } = value.$keys;
    return Object.fromEntries(
      Array.from({ length: count }, (_, index) => [`${prefix}${index}`, expand(item)]),
    );
  }
  if (keys.length === 1 && keys[0] === '$nest') {
    let node = expand(value.$nest.node);
    for (let level = 1; level < value.$nest.count; level += 1) {
      node = { ...expand(value.$nest.node), children: [node] };
    }
    return node;
  }
  // Object.fromEntries defines own keys, so a "__proto__" key in a case stays a key.
  return Object.fromEntries(keys.map((key) => [key, expand(value[key])]));
}

const catalog = readJson('packages/agent/component-catalog.json');
const cases = [
  ...readJson('docs/agents/evals/cases.json'),
  // The example every agent contract publishes must itself be a valid, accessible document.
  ...catalog.components
    .filter((component) => component.agent?.example)
    .map((component) => ({
      id: `catalog-example-${component.tagName}`,
      document: component.agent.example,
      expected: { valid: true, components: [component.tagName], accessible: true },
    })),
];
const accessibleNames = new Set(['label', 'ariaLabel', 'placeholder']);
const labelRequired = new Set([
  'ae-autocomplete',
  'ae-combo',
  'ae-grid',
  'ae-input',
  'ae-modal',
  'ae-pagination',
  'ae-select',
  'ae-textarea',
  'ae-treeview',
]);

function collect(node, result = { components: [], actions: [] }) {
  result.components.push(node.component);
  result.actions.push(...Object.values(node.actions ?? {}));
  for (const child of node.children ?? []) {
    if (typeof child !== 'string') collect(child, result);
  }
  return result;
}

function hasAccessibleInterface(node) {
  const props = node.props ?? {};
  if (
    labelRequired.has(node.component) &&
    !Object.keys(props).some((name) => accessibleNames.has(name) && Boolean(props[name]))
  ) {
    return false;
  }
  if (
    node.component === 'ae-checkbox' &&
    !(node.children ?? []).some((child) => typeof child === 'string' && child.trim())
  ) {
    return false;
  }
  return (node.children ?? []).every(
    (child) => typeof child === 'string' || hasAccessibleInterface(child),
  );
}

/**
 * The published JSON Schema, checked on its own with a standard validator. It cannot express
 * everything the runtime validator enforces, but a document it accepts must never have an
 * unknown component, property or event, a reserved id or two properties that conflict.
 */
const schemaAccepts = new Ajv2020({ strict: false }).compile(
  readJson('packages/agent/agent-ui.schema.json'),
);
const schemaCodes = new Set([
  'unknown-component',
  'unknown-property',
  'unknown-event',
  'reserved-id',
  'conflicting-properties',
]);

const failures = [];
for (const testCase of cases) {
  const document = expand(testCase.document);
  const result = validateAgentUi(document, testCase.policy);
  const expected = testCase.expected;
  if (result.ok !== expected.valid) {
    failures.push(`${testCase.id}: expected valid=${expected.valid}, received ${result.ok}`);
    continue;
  }
  // A policy narrows what the host allows; the schema file describes the whole catalog.
  const accepted = testCase.policy ? expected.valid : schemaAccepts(document);
  if (expected.valid && !accepted) {
    failures.push(
      `${testCase.id}: the JSON Schema rejects a valid document: ${JSON.stringify(schemaAccepts.errors?.[0])}`,
    );
  }
  if (accepted && (expected.issueCodes ?? []).some((code) => schemaCodes.has(code))) {
    failures.push(`${testCase.id}: the JSON Schema accepts what the validator rejects`);
  }

  if (result.ok) {
    const observed = collect(result.document.root);
    for (const component of expected.components ?? []) {
      if (!observed.components.includes(component))
        failures.push(`${testCase.id}: missing component ${component}`);
    }
    for (const action of expected.actions ?? []) {
      if (!observed.actions.includes(action))
        failures.push(`${testCase.id}: missing action ${action}`);
    }
    if (expected.accessible && !hasAccessibleInterface(result.document.root)) {
      failures.push(`${testCase.id}: accessible name heuristic failed`);
    }
  } else {
    const codes = new Set(result.issues.map((issue) => issue.code));
    for (const code of expected.issueCodes ?? []) {
      if (!codes.has(code)) failures.push(`${testCase.id}: missing issue code ${code}`);
    }
    if (expected.issueCount !== undefined && result.issues.length !== expected.issueCount) {
      failures.push(
        `${testCase.id}: expected ${expected.issueCount} issues, received ${result.issues.length}`,
      );
    }
    const paths = new Set(result.issues.map((issue) => issue.path));
    for (const path of expected.issuePaths ?? []) {
      if (!paths.has(path)) failures.push(`${testCase.id}: missing issue at ${path}`);
    }
  }
}

/**
 * For every component, every property that has only type text and every event: the schema
 * file and the validator must give the same verdict on the same small document.
 */
const samples = [
  'text',
  '',
  'primary',
  0,
  1.5,
  -1,
  true,
  false,
  null,
  [],
  ['a'],
  [1],
  {},
  { a: 1 },
  { ['k'.repeat(200)]: 1 },
  { ['k'.repeat(201)]: 1 },
  [{ ['k'.repeat(201)]: 1 }],
  [[{ nested: { ['k'.repeat(201)]: 1 } }]],
  JSON.parse('{"__proto__":1}'),
  JSON.parse('[{"constructor":1}]'),
  'x'.repeat(201),
  'x'.repeat(20_001),
];
let compared = 0;
const compare = (label, node) => {
  const document = { version: '1', root: node };
  const runtime = validateAgentUi(document).ok;
  compared += 1;
  if (schemaAccepts(document) !== runtime) {
    failures.push(`${label}: the validator says ${runtime}, the JSON Schema says ${!runtime}`);
  }
};
for (const { tagName: component, properties, events } of catalog.components) {
  compare(`${component}`, { component });
  compare(`${component} unknown property`, { component, props: { notAProperty: 1 } });
  compare(`${component} unknown event`, { component, actions: { 'ae-not-an-event': 'x' } });
  compare(`${component} unknown field`, { component, style: 'color:red' });
  for (const { name, action } of events) {
    compare(`${component} ${name}`, { component, actions: { [name]: 'do-it' } });
    compare(`${component} ${name} (long)`, { component, actions: { [name]: 'x'.repeat(201) } });
    if (action === false) compare(`${component} ${name} (empty)`, { component, actions: {} });
  }
  for (const { name, type, schema } of properties) {
    if (schema) continue;
    const literals = [...type.matchAll(/'([^']*)'/g)].map((match) => match[1]);
    for (const value of [...samples, ...literals]) {
      compare(`${component}.${name} = ${JSON.stringify(value).slice(0, 30)}`, {
        component,
        props: { [name]: value },
      });
    }
  }
}
for (const id of [
  'save',
  'Save_1-b',
  '1st',
  'my id',
  'a.b',
  '',
  'x'.repeat(200),
  'x'.repeat(201),
]) {
  compare(`id ${id.slice(0, 20)}`, { component: 'ae-button', id });
  compare(`slot ${id.slice(0, 20)}`, { component: 'ae-button', slot: id });
}
for (const text of ['', 'x'.repeat(20_000), 'x'.repeat(20_001)]) {
  compare(`text child of ${text.length}`, { component: 'ae-button', children: [text] });
}

if (failures.length) {
  failures.slice(0, 50).forEach((failure) => console.error(`FAIL ${failure}`));
  if (failures.length > 50) console.error(`... and ${failures.length - 50} more`);
  process.exit(1);
}

console.log(`Agent UI evals passed: ${cases.length}/${cases.length}`);
console.log(`JSON Schema and validator agree on ${compared}/${compared} generated documents`);
