#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateAgentUi } from '../packages/agent/dist/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

/**
 * Cases can describe large lists without spelling them out: anywhere in a document,
 * `{ "$repeat": { "count": 5001, "value": { "n": 1 } } }` stands for a list of 5,001 such values.
 */
function expand(value) {
  if (Array.isArray(value)) return value.map(expand);
  if (typeof value !== 'object' || value === null) return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === '$repeat') {
    const { count, value: item } = value.$repeat;
    return Array.from({ length: count }, () => expand(item));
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

const failures = [];
for (const testCase of cases) {
  const result = validateAgentUi(expand(testCase.document), testCase.policy);
  const expected = testCase.expected;
  if (result.ok !== expected.valid) {
    failures.push(`${testCase.id}: expected valid=${expected.valid}, received ${result.ok}`);
    continue;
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
    const paths = new Set(result.issues.map((issue) => issue.path));
    for (const path of expected.issuePaths ?? []) {
      if (!paths.has(path)) failures.push(`${testCase.id}: missing issue at ${path}`);
    }
  }
}

if (failures.length) {
  failures.forEach((failure) => console.error(`FAIL ${failure}`));
  process.exit(1);
}

console.log(`Agent UI evals passed: ${cases.length}/${cases.length}`);
