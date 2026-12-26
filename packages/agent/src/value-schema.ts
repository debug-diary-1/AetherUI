import { isSafePattern } from './pattern-screen.js';
import type { AgentUiSchemaType, AgentUiValidationIssue, AgentUiValueSchema } from './types.js';

/** Issues reported for one property value; checking stops there. */
const MAX_ISSUES_PER_VALUE = 20;
/** Keys that reach an object's prototype when a consumer copies or merges the value. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SIMPLE_KEY = /^[A-Za-z_$][\w$]*$/;
const MAX_KEY_IN_PATH = 40;
/** A decimal number as text, in the form `<ae-grid>` reads number filter operands. */
const NUMERIC_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const MAX_NAME_ISSUES = 20;

interface NamedPlace {
  kind: string;
  name: string;
  path: string;
}

/** Ids a component's properties declare (`x-defines`) and the places that refer to them (`x-ref`). */
export interface NameRegistry {
  defined: Map<string, Set<string>>;
  duplicates: NamedPlace[];
  references: NamedPlace[];
}

export function createNameRegistry(): NameRegistry {
  return { defined: new Map(), duplicates: [], references: [] };
}

type Kind = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object' | 'other';

interface ValueBudget {
  remaining: number;
  max: number;
  path: string;
}

interface Run {
  issues: AgentUiValidationIssue[];
  /** `issues.length` at which checking of this value stops. */
  issueLimit: number;
  budgets: ValueBudget[];
  /** The budget that ran out; nothing inside it is visited any more. */
  spent: ValueBudget | undefined;
  names: NameRegistry | undefined;
}

/** JSON kinds only: functions, symbols, class instances, DOM nodes and non-finite numbers are `other`. */
function kindOf(value: unknown): Kind {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return 'string';
    case 'boolean':
      return 'boolean';
    case 'number':
      return Number.isFinite(value) ? 'number' : 'other';
    case 'object': {
      if (Array.isArray(value)) return 'array';
      // A plain object's prototype is null or an Object.prototype (of any realm).
      const prototype = Object.getPrototypeOf(value);
      return prototype === null || Object.getPrototypeOf(prototype) === null ? 'object' : 'other';
    }
    default:
      return 'other';
  }
}

function childPath(path: string, key: string): string {
  if (SIMPLE_KEY.test(key) && key.length <= MAX_KEY_IN_PATH) return `${path}.${key}`;
  return `${path}[${JSON.stringify(key.slice(0, MAX_KEY_IN_PATH))}]`;
}

function report(
  run: Run,
  path: string,
  code: AgentUiValidationIssue['code'],
  message: string,
): void {
  if (run.issues.length < run.issueLimit) run.issues.push({ path, code, message });
}

function stopped(run: Run): boolean {
  return run.spent !== undefined || run.issues.length >= run.issueLimit;
}

/** Counts one string, number, boolean or null against every enclosing `x-maxValues`. */
function countValue(run: Run): void {
  for (const budget of run.budgets) {
    budget.remaining -= 1;
    if (budget.remaining < 0 && !run.spent) {
      run.spent = budget;
      report(
        run,
        budget.path,
        'limit-exceeded',
        `Value must contain at most ${budget.max} strings, numbers, booleans and nulls.`,
      );
    }
  }
}

function typeMatches(kind: Kind, value: unknown, type: AgentUiSchemaType): boolean {
  return type === 'integer' ? kind === 'number' && Number.isInteger(value) : type === kind;
}

function describeValues(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join(', ');
}

function hasUnsafePart(name: string): boolean {
  return name.split('.').some((part) => UNSAFE_KEYS.has(part));
}

function checkOneOf(value: unknown, schema: AgentUiValueSchema, path: string, run: Run): void {
  const tag = schema.discriminator?.propertyName ?? 'kind';
  const variants = schema.oneOf ?? [];
  if (kindOf(value) !== 'object') {
    report(run, path, 'invalid-property', `Value must be an object with a "${tag}" key.`);
    return;
  }
  const actual = Object.hasOwn(value as object, tag)
    ? (value as Record<string, unknown>)[tag]
    : undefined;
  const variant =
    typeof actual === 'string'
      ? variants.find((candidate) => candidate.properties?.[tag]?.const === actual)
      : undefined;
  if (!variant) {
    const allowed = variants.map((candidate) => candidate.properties?.[tag]?.const);
    report(
      run,
      childPath(path, tag),
      'invalid-property',
      `"${tag}" must be one of ${describeValues(allowed)}.`,
    );
    return;
  }
  check(value, variant, path, run);
}

function checkString(value: string, schema: AgentUiValueSchema, path: string, run: Run): void {
  if (schema.maxLength !== undefined && value.length > schema.maxLength) {
    report(
      run,
      path,
      'limit-exceeded',
      `Text must be at most ${schema.maxLength} characters long.`,
    );
  } else if (schema.minLength !== undefined && value.length < schema.minLength) {
    report(
      run,
      path,
      'invalid-property',
      schema.minLength === 1
        ? 'Text must not be empty.'
        : `Text must be at least ${schema.minLength} characters long.`,
    );
  } else if (schema['x-keyPath'] && hasUnsafePart(value)) {
    report(
      run,
      path,
      'unsafe-key',
      'A field name must not contain __proto__, constructor or prototype.',
    );
  } else if (schema['x-numeric'] && !NUMERIC_TEXT.test(value)) {
    report(run, path, 'invalid-property', 'Text must be a decimal number such as "12.5".');
  } else if (schema['x-safePattern'] && !isSafePattern(value)) {
    report(
      run,
      path,
      'unsafe-pattern',
      'Pattern must be a regular expression that is valid in unicode mode, without backreferences, lookarounds, named groups, repeated groups that contain a repetition or an alternation, or more than three open-ended repetitions.',
    );
  } else if (run.names) {
    const defines = schema['x-defines'];
    if (defines !== undefined) {
      const known = run.names.defined.get(defines) ?? new Set<string>();
      run.names.defined.set(defines, known);
      if (known.has(value)) run.names.duplicates.push({ kind: defines, name: value, path });
      known.add(value);
    }
    const ref = schema['x-ref'];
    if (ref !== undefined) run.names.references.push({ kind: ref, name: value, path });
  }
}

function checkNumber(value: number, schema: AgentUiValueSchema, path: string, run: Run): void {
  const { minimum, maximum } = schema;
  if ((minimum !== undefined && value < minimum) || (maximum !== undefined && value > maximum)) {
    const range =
      minimum !== undefined && maximum !== undefined
        ? `between ${minimum} and ${maximum}`
        : minimum !== undefined
          ? `at least ${minimum}`
          : `at most ${maximum}`;
    report(run, path, 'limit-exceeded', `Number must be ${range}.`);
  } else if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
    report(run, path, 'limit-exceeded', `Number must be greater than ${schema.exclusiveMinimum}.`);
  }
}

const PRIMITIVE: AgentUiValueSchema = { type: ['string', 'number', 'boolean', 'null'] };

function checkArray(
  value: readonly unknown[],
  schema: AgentUiValueSchema,
  path: string,
  run: Run,
): void {
  // Lengths are checked before any item is visited, so an oversized list costs nothing.
  if (schema.maxItems !== undefined && value.length > schema.maxItems) {
    report(run, path, 'limit-exceeded', `List must have at most ${schema.maxItems} items.`);
    return;
  }
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    report(run, path, 'invalid-property', `List must have at least ${schema.minItems} items.`);
    return;
  }
  const items = schema.items ?? PRIMITIVE;
  for (let index = 0; index < value.length && !stopped(run); index += 1) {
    check(value[index], items, `${path}[${index}]`, run);
  }
}

function checkObject(
  value: Record<string, unknown>,
  schema: AgentUiValueSchema,
  path: string,
  run: Run,
): void {
  const keys = Object.keys(value);
  if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
    report(run, path, 'limit-exceeded', `Object must have at most ${schema.maxProperties} keys.`);
    return;
  }
  for (const name of schema.required ?? []) {
    if (!Object.hasOwn(value, name)) {
      report(run, childPath(path, name), 'invalid-property', `"${name}" is required.`);
    }
  }
  const properties = schema.properties ?? {};
  const additional = schema.additionalProperties ?? false;
  const maxKeyLength = schema.propertyNames?.maxLength;
  const keyRef = schema.propertyNames?.['x-ref'];
  for (const key of keys) {
    if (stopped(run)) return;
    const keyPath = childPath(path, key);
    if (UNSAFE_KEYS.has(key)) {
      report(run, keyPath, 'unsafe-key', `The key "${key}" is not allowed.`);
    } else if (Object.hasOwn(properties, key)) {
      check(value[key], properties[key], keyPath, run);
    } else if (additional === false) {
      report(run, keyPath, 'unknown-property', `Unknown key "${key.slice(0, MAX_KEY_IN_PATH)}".`);
    } else if (maxKeyLength !== undefined && key.length > maxKeyLength) {
      report(run, keyPath, 'limit-exceeded', `Keys must be at most ${maxKeyLength} characters.`);
    } else if (additional !== true) {
      if (keyRef !== undefined)
        run.names?.references.push({ kind: keyRef, name: key, path: keyPath });
      check(value[key], additional, keyPath, run);
    }
  }
}

function check(value: unknown, schema: AgentUiValueSchema, path: string, run: Run): void {
  if (stopped(run)) return;
  if (schema.oneOf) {
    checkOneOf(value, schema, path, run);
    return;
  }

  const kind = kindOf(value);
  if (kind === 'other') {
    report(
      run,
      path,
      'invalid-property',
      'Value must be JSON data: text, a finite number, a boolean, null, a list or a plain object.',
    );
    return;
  }
  if (schema.type !== undefined) {
    const types = typeof schema.type === 'string' ? [schema.type] : schema.type;
    if (!types.some((type) => typeMatches(kind, value, type))) {
      report(run, path, 'invalid-property', `Value must be of type ${types.join(' or ')}.`);
      return;
    }
  }
  if (schema.const !== undefined && value !== schema.const) {
    report(run, path, 'invalid-property', `Value must be ${JSON.stringify(schema.const)}.`);
    return;
  }
  if (schema.enum && !(schema.enum as readonly unknown[]).includes(value)) {
    report(run, path, 'invalid-property', `Value must be one of ${describeValues(schema.enum)}.`);
    return;
  }

  const max = schema['x-maxValues'];
  const budget = max === undefined ? undefined : { remaining: max, max, path };
  if (budget) run.budgets.push(budget);

  if (kind === 'array') checkArray(value as readonly unknown[], schema, path, run);
  else if (kind === 'object') checkObject(value as Record<string, unknown>, schema, path, run);
  else {
    countValue(run);
    if (kind === 'string') checkString(value as string, schema, path, run);
    else if (kind === 'number') checkNumber(value as number, schema, path, run);
  }

  if (budget) {
    run.budgets.pop();
    if (run.spent === budget) run.spent = undefined;
  }
}

/**
 * Checks one property value against its schema and appends what is wrong to `issues`.
 *
 * The walk is driven by the schema, never by the value: lists and objects over their size limit
 * are not entered, unknown keys are not descended into, and at most 20 issues are reported, so
 * the work is bounded by the limits the schema declares. A value that passes is JSON data all
 * the way down.
 */
export function checkValueAgainstSchema(
  value: unknown,
  schema: AgentUiValueSchema,
  path: string,
  issues: AgentUiValidationIssue[],
  names?: NameRegistry,
): void {
  check(value, schema, path, {
    issues,
    issueLimit: issues.length + MAX_ISSUES_PER_VALUE,
    budgets: [],
    spent: undefined,
    names,
  });
}

/**
 * Reports ids declared twice and references to ids that nothing declares. A kind of id is only
 * checked when the component's properties declared at least one, so a document that leaves the
 * declaring property (a grid's `columns`) to the host is not second-guessed.
 */
export function checkNames(names: NameRegistry, issues: AgentUiValidationIssue[]): void {
  const limit = issues.length + MAX_NAME_ISSUES;
  const shown = (name: string) => JSON.stringify(name.slice(0, MAX_KEY_IN_PATH));
  for (const { kind, name, path } of names.duplicates) {
    if (issues.length >= limit) return;
    issues.push({
      path,
      code: 'duplicate-id',
      message: `The ${kind} id ${shown(name)} is used more than once.`,
    });
  }
  for (const { kind, name, path } of names.references) {
    if (issues.length >= limit) return;
    const known = names.defined.get(kind);
    if (known && !known.has(name)) {
      issues.push({
        path,
        code: 'unknown-reference',
        message: `No ${kind} has the id ${shown(name)}.`,
      });
    }
  }
}
