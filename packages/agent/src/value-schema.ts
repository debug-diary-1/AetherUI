import { checkFormula, formulaIssue } from './formula-check.js';
import { hasAtLeast, hasAtMost, LIMITS, UNSAFE_KEYS } from './limits.js';
import { screenPattern } from './pattern-screen.js';
import type { AgentUiSchemaType, AgentUiValidationIssue, AgentUiValueSchema } from './types.js';

/** Issues reported for one property value; checking stops there. */
const MAX_ISSUES_PER_VALUE = 20;
/** Returned by a check whose value is not usable; `undefined` is never a valid JSON value. */
const INVALID = undefined;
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

/** What a budget counts: `x-maxValues`, `x-maxObjects` or `x-maxListItems`. */
type Counted = 'values' | 'objects' | 'items';

interface ValueBudget {
  counts: Counted;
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
  /** The values a whole document may still hold; checking stops when it runs out. */
  total: ValueCount | undefined;
  /**
   * Keys that mean the same wherever they are written and that no document sets, with the
   * reason: an object that does not know such a key says why, unless it has a reason of its own.
   */
  refused: { readonly [name: string]: string } | undefined;
}

/** A count of strings, numbers, booleans and nulls shared by every property of a document. */
export interface ValueCount {
  remaining: number;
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
  return (
    run.spent !== undefined ||
    run.issues.length >= run.issueLimit ||
    (run.total !== undefined && run.total.remaining < 0)
  );
}

const COUNTED_NAMES = {
  values: 'strings, numbers, booleans and nulls',
  objects: 'objects',
  items: 'list items in all',
};
const BUDGET_KEYWORDS = [
  ['x-maxValues', 'values'],
  ['x-maxObjects', 'objects'],
  ['x-maxListItems', 'items'],
] as const;

/**
 * Counts against every enclosing budget of one kind: a string, number, boolean or null
 * (`x-maxValues`), an object (`x-maxObjects`) or the items of a list (`x-maxListItems`).
 */
function count(run: Run, counted: Counted, amount = 1): void {
  for (const budget of run.budgets) {
    if (budget.counts !== counted) continue;
    budget.remaining -= amount;
    if (budget.remaining < 0 && !run.spent) {
      run.spent = budget;
      report(
        run,
        budget.path,
        'limit-exceeded',
        `Value must contain at most ${budget.max} ${COUNTED_NAMES[counted]}.`,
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

/** The reason a schema gives for refusing a key or a text, when it gives one. */
function reasonFor(
  reasons: { readonly [name: string]: string } | undefined,
  name: unknown,
): string | undefined {
  return reasons !== undefined && typeof name === 'string' && Object.hasOwn(reasons, name)
    ? reasons[name]
    : undefined;
}

function hasUnsafePart(name: string): boolean {
  return name.split('.').some((part) => UNSAFE_KEYS.has(part));
}

/**
 * The own enumerable properties of an object, each read exactly once, so everything after this
 * works on values that cannot change or throw. Null when the object has too many keys: they are
 * listed once (JavaScript offers no cheaper count) and then left alone.
 */
function readObject(
  value: object,
  schema: AgentUiValueSchema,
  path: string,
  run: Run,
): Record<string, unknown> | null {
  const keys = Object.keys(value);
  const max = Math.min(schema.maxProperties ?? LIMITS.maxObjectKeys, LIMITS.maxObjectKeys);
  if (keys.length > max) {
    report(run, path, 'limit-exceeded', `Object must have at most ${max} keys.`);
    return null;
  }
  // No prototype: a "__proto__" key stays an ordinary key until it is reported.
  const own = Object.create(null) as Record<string, unknown>;
  for (const key of keys) own[key] = (value as Record<string, unknown>)[key];
  return own;
}

function checkOneOf(
  own: Record<string, unknown>,
  schema: AgentUiValueSchema,
  path: string,
  run: Run,
): unknown {
  const tag = schema.discriminator?.propertyName ?? 'kind';
  const variants = schema.oneOf ?? [];
  const actual = own[tag];
  // A value without the key is checked by the one variant that does not have it either.
  const untagged = (candidate: AgentUiValueSchema) => candidate.properties?.[tag] === undefined;
  // A variant that describes the key without a constant takes every other value of the key.
  const present = (candidate: AgentUiValueSchema) =>
    candidate.properties?.[tag] !== undefined && candidate.properties[tag].const === undefined;
  const variant = Object.hasOwn(own, tag)
    ? ((typeof actual === 'string'
        ? variants.find((candidate) => candidate.properties?.[tag]?.const === actual)
        : undefined) ?? variants.find(present))
    : variants.find((candidate) => untagged(candidate) && !isScalarVariant(candidate));
  if (!variant) {
    const allowed = variants
      .filter((candidate) => candidate.properties?.[tag]?.const !== undefined)
      .map((candidate) => candidate.properties?.[tag]?.const);
    const reason = reasonFor(schema['x-refusedValues'], actual);
    report(
      run,
      childPath(path, tag),
      'invalid-property',
      reason !== undefined
        ? `"${tag}": ${JSON.stringify(actual)} cannot be used by a document here. ${reason}`
        : variants.every(isScalarVariant)
          ? `Value must be of type ${variantTypes(schema).join(' or ')}.`
          : allowed.length === 0
            ? `An object with "${tag}" is not allowed here.`
            : `"${tag}" must be one of ${describeValues(allowed)}${variants.some(untagged) ? ', or left out' : ''}.`,
    );
    return INVALID;
  }
  return variant.oneOf ? checkOneOf(own, variant, path, run) : checkObject(own, variant, path, run);
}

/** The JSON types the variants of a `oneOf` take between them. */
function variantTypes(schema: AgentUiValueSchema): string[] {
  const types = new Set<string>();
  for (const candidate of schema.oneOf ?? []) {
    if (!isScalarVariant(candidate)) types.add('object');
    else for (const type of [candidate.type].flat()) if (type !== undefined) types.add(type);
  }
  return [...types];
}

/** A variant of a `oneOf` for values that are not objects: chosen by the JSON type. */
function isScalarVariant(candidate: AgentUiValueSchema): boolean {
  if (candidate.oneOf || candidate.type === undefined) return false;
  const types = typeof candidate.type === 'string' ? [candidate.type] : candidate.type;
  return !types.includes('object');
}

const intlProbes = {
  locale: (value: string) => Intl.getCanonicalLocales(value).length === 1,
  currency: (value: string) =>
    new Intl.NumberFormat('en', { style: 'currency', currency: value }).resolvedOptions()
      .currency !== undefined,
  timeZone: (value: string) =>
    new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone !== undefined,
};
const intlNames = { locale: 'language tag', currency: 'currency code', timeZone: 'time zone' };

/** Whether `Intl` accepts the text; malformed tags, codes and unknown zones make it throw. */
function intlAccepts(kind: keyof typeof intlProbes, value: string): boolean {
  try {
    return intlProbes[kind](value);
  } catch {
    return false;
  }
}

/** The longest a string or key may be: an id the component generates has a limit of its own. */
function maxLengthOf(
  value: string,
  schema: {
    readonly maxLength?: number;
    readonly 'x-generatedPrefixes'?: readonly string[];
    readonly 'x-generatedMaxLength'?: number;
  },
): number | undefined {
  const generated = schema['x-generatedMaxLength'];
  return generated !== undefined && isGenerated(value, schema['x-generatedPrefixes'])
    ? generated
    : schema.maxLength;
}

/** Whether text is longer in UTF-16 code units than its schema allows (`x-maxUnits`). */
function overUnits(
  value: string,
  schema: {
    readonly 'x-maxUnits'?: number;
    readonly 'x-generatedPrefixes'?: readonly string[];
  },
): boolean {
  const units = schema['x-maxUnits'];
  return (
    units !== undefined &&
    value.length > units &&
    !isGenerated(value, schema['x-generatedPrefixes'])
  );
}

function unitsMessage(what: 'Text' | 'Keys', units: number): string {
  return `${what} must be at most ${units} UTF-16 code units long: a character outside the Basic Multilingual Plane counts as two.`;
}

function checkString(value: string, schema: AgentUiValueSchema, path: string, run: Run): void {
  const maxLength = maxLengthOf(value, schema);
  if (maxLength !== undefined && !hasAtMost(value, maxLength)) {
    report(run, path, 'limit-exceeded', `Text must be at most ${maxLength} characters long.`);
  } else if (overUnits(value, schema)) {
    report(run, path, 'limit-exceeded', unitsMessage('Text', schema['x-maxUnits'] as number));
  } else if (schema.minLength !== undefined && !hasAtLeast(value, schema.minLength)) {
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
  } else if (schema['x-reservedPrefixes']?.some((prefix) => value.startsWith(prefix))) {
    report(
      run,
      path,
      'reserved-id',
      `Ids that start with ${describeValues(schema['x-reservedPrefixes'] ?? [])} are reserved.`,
    );
  } else if (schema['x-intl'] && !intlAccepts(schema['x-intl'], value)) {
    report(run, path, 'invalid-property', `Text must be a valid ${intlNames[schema['x-intl']]}.`);
  } else if (schema['x-numeric'] && !NUMERIC_TEXT.test(value)) {
    report(run, path, 'invalid-property', 'Text must be a decimal number such as "12.5".');
  } else if (schema['x-formula']) {
    const result = checkFormula(value);
    if (!result.ok) {
      const { code, message } = formulaIssue(result);
      report(run, path, code, message);
    }
  } else if (schema['x-safePattern']) {
    const use = schema['x-safePattern'];
    const verdict = screenPattern(value, use === true ? 'any' : use);
    if (verdict === 'browser') {
      report(
        run,
        path,
        'unsafe-pattern',
        'A character class in the pattern of an input must not contain && or --: browsers compile the pattern with the "v" flag, which reads them as set operations.',
      );
    } else if (verdict !== 'ok') {
      report(
        run,
        path,
        'unsafe-pattern',
        'Pattern must be a regular expression that is valid in unicode mode, without backreferences, lookbehind or named groups, and one that cannot take long to match: no repeated group whose passes can share characters, as in (a+)+ or (a|ab)*, and at most two open-ended repetitions that can trade characters with what follows them.',
      );
    }
  } else if (run.names) {
    const defines = schema['x-defines'];
    if (defines !== undefined) {
      const known = run.names.defined.get(defines) ?? new Set<string>();
      run.names.defined.set(defines, known);
      if (known.has(value)) run.names.duplicates.push({ kind: defines, name: value, path });
      known.add(value);
    }
    const ref = schema['x-ref'];
    if (ref !== undefined && !isGenerated(value, schema['x-generatedPrefixes']))
      run.names.references.push({ kind: ref, name: value, path });
  }
}

/** Whether an id is one the component makes itself, which no document declares. */
function isGenerated(name: string, prefixes: readonly string[] | undefined): boolean {
  return prefixes?.some((prefix) => name.startsWith(prefix)) ?? false;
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
): unknown {
  // Lengths are checked before any item is visited, so an oversized list costs nothing.
  const length = value.length;
  if (schema.maxItems !== undefined && length > schema.maxItems) {
    report(run, path, 'limit-exceeded', `List must have at most ${schema.maxItems} items.`);
    return INVALID;
  }
  if (schema.minItems !== undefined && length < schema.minItems) {
    report(run, path, 'invalid-property', `List must have at least ${schema.minItems} items.`);
    return INVALID;
  }
  // Counted as a whole before any item is visited, for the same reason.
  count(run, 'items', length);
  const items = schema.items ?? PRIMITIVE;
  const copy: unknown[] = [];
  for (let index = 0; index < length && !stopped(run); index += 1) {
    copy.push(check(value[index], items, `${path}[${index}]`, run));
  }
  const split = schema['x-splitBy'];
  if (split && !stopped(run)) {
    // Counted on the copies: plain objects whose keys were read once.
    let generated = 0;
    let others = 0;
    for (const item of copy) {
      const name =
        typeof item === 'object' && item !== null
          ? (item as Record<string, unknown>)[split.property]
          : undefined;
      if (typeof name !== 'string') continue;
      if (isGenerated(name, split.prefixes)) generated += 1;
      else others += 1;
    }
    if (generated > split.maxItems || others > split.maxItems) {
      report(
        run,
        path,
        'limit-exceeded',
        `List must have at most ${split.maxItems} items whose "${split.property}" starts with ${describeValues(split.prefixes)}, and at most ${split.maxItems} others.`,
      );
      return INVALID;
    }
  }
  return Object.freeze(copy);
}

/** Checks an object already read by `readObject` and returns a frozen plain copy. */
function checkObject(
  value: Record<string, unknown>,
  schema: AgentUiValueSchema,
  path: string,
  run: Run,
): unknown {
  const keys = Object.keys(value);
  const copy: Record<string, unknown> = {};
  for (const name of schema.required ?? []) {
    if (!Object.hasOwn(value, name)) {
      report(run, childPath(path, name), 'invalid-property', `"${name}" is required.`);
    }
  }
  const alternatives = schema.anyOf;
  if (
    alternatives &&
    !alternatives.some((entry) => entry.required.every((name) => Object.hasOwn(value, name)))
  ) {
    const names = alternatives.map((entry) =>
      entry.required.map((name) => `"${name}"`).join(' and '),
    );
    report(run, path, 'invalid-property', `Object must have ${names.join(', or ')}.`);
  }
  let properties = schema.properties ?? {};
  for (const [name, dependent] of Object.entries(schema.dependentSchemas ?? {})) {
    if (!Object.hasOwn(value, name)) continue;
    // What the object must be now that it has this key: narrower schemas for some properties.
    properties = { ...properties, ...dependent.properties };
    for (const needed of dependent.required ?? []) {
      if (!Object.hasOwn(value, needed)) {
        report(
          run,
          childPath(path, needed),
          'invalid-property',
          `"${needed}" is required next to "${name}".`,
        );
      }
    }
  }
  if (schema.if && schema.then) {
    // What the object must be now that one of its properties has one of these values.
    const [name, test] = Object.entries(schema.if.properties)[0];
    const actual = Object.hasOwn(value, name) ? value[name] : undefined;
    if (typeof actual === 'string' && test.enum.includes(actual)) {
      properties = { ...properties, ...schema.then.properties };
      for (const needed of schema.then.required ?? []) {
        if (!Object.hasOwn(value, needed)) {
          report(
            run,
            childPath(path, needed),
            'invalid-property',
            `"${needed}" is required when "${name}" is "${actual}".`,
          );
        }
      }
    }
  }
  const additional = schema.additionalProperties ?? false;
  const names = schema.propertyNames;
  const keyRef = schema.propertyNames?.['x-ref'];
  const generated = schema.propertyNames?.['x-generatedPrefixes'];
  for (const key of keys) {
    if (stopped(run)) return INVALID;
    const keyPath = childPath(path, key);
    if (UNSAFE_KEYS.has(key)) {
      report(run, keyPath, 'unsafe-key', `The key "${key}" is not allowed.`);
    } else if (Object.hasOwn(properties, key)) {
      copy[key] = check(value[key], properties[key], keyPath, run);
    } else if (additional === false) {
      const reason = reasonFor(schema['x-refusedKeys'], key) ?? reasonFor(run.refused, key);
      report(
        run,
        keyPath,
        'unknown-property',
        reason === undefined
          ? `Unknown key "${key.slice(0, MAX_KEY_IN_PATH)}".`
          : `The key "${key}" cannot be set by a document. ${reason}`,
      );
    } else if (names && !hasAtMost(key, maxLengthOf(key, names) ?? Infinity)) {
      report(
        run,
        keyPath,
        'limit-exceeded',
        `Keys must be at most ${maxLengthOf(key, names)} characters.`,
      );
    } else if (names && overUnits(key, names)) {
      report(run, keyPath, 'limit-exceeded', unitsMessage('Keys', names['x-maxUnits'] as number));
    } else if (additional !== true) {
      if (keyRef !== undefined && !isGenerated(key, generated))
        run.names?.references.push({ kind: keyRef, name: key, path: keyPath });
      copy[key] = check(value[key], additional, keyPath, run);
    } else {
      copy[key] = value[key];
    }
  }
  for (const set of schema['x-notTogether'] ?? []) {
    const names = Object.keys(set.keys);
    const applies = names.every((name) => {
      if (!Object.hasOwn(value, name)) return false;
      const test = set.keys[name];
      const actual = value[name] as string | number | boolean | null;
      if (test.in) return test.in.includes(actual);
      return !test.not || !test.not.includes(actual);
    });
    if (!applies) continue;
    const last = names[names.length - 1];
    const others = names.slice(0, -1).map((name) => `"${name}"`);
    report(
      run,
      childPath(path, last),
      'conflicting-properties',
      `"${last}" cannot be set together with ${others.join(' and ')} here: ${set.reason}`,
    );
  }
  return Object.freeze(copy);
}

/** Checks a value and returns a frozen plain copy of it; the copy is only used when no issue was reported. */
function check(value: unknown, schema: AgentUiValueSchema, path: string, run: Run): unknown {
  if (stopped(run)) return INVALID;
  const kind = kindOf(value);
  // An object counts against the budgets around it, not against one it declares itself.
  if (kind === 'object') {
    count(run, 'objects');
    if (stopped(run)) return INVALID;
  }
  if (schema.oneOf) {
    if (kind !== 'object') {
      const scalar = schema.oneOf.find(
        (candidate) =>
          isScalarVariant(candidate) &&
          [candidate.type]
            .flat()
            .some((type) => type !== undefined && typeMatches(kind, value, type)),
      );
      // A value that is not an object goes to the variant for its type.
      if (scalar) return check(value, scalar, path, run);
      const tag = schema.discriminator?.propertyName ?? 'kind';
      // Variants that are told apart by their type alone have no key to ask for.
      const tagged = schema.oneOf.some((candidate) => candidate.properties?.[tag] !== undefined);
      report(
        run,
        path,
        'invalid-property',
        tagged
          ? `Value must be an object with a "${tag}" key.`
          : `Value must be of type ${variantTypes(schema).join(' or ')}.`,
      );
      return INVALID;
    }
    const own = readObject(value as object, schema, path, run);
    return own ? checkOneOf(own, schema, path, run) : INVALID;
  }

  if (kind === 'other') {
    report(
      run,
      path,
      'invalid-property',
      'Value must be JSON data: text, a finite number, a boolean, null, a list or a plain object.',
    );
    return INVALID;
  }
  if (schema.type !== undefined) {
    const types = typeof schema.type === 'string' ? [schema.type] : schema.type;
    if (!types.some((type) => typeMatches(kind, value, type))) {
      report(run, path, 'invalid-property', `Value must be of type ${types.join(' or ')}.`);
      return INVALID;
    }
  }
  if (schema.const !== undefined && value !== schema.const) {
    report(run, path, 'invalid-property', `Value must be ${JSON.stringify(schema.const)}.`);
    return INVALID;
  }
  if (schema.enum && !(schema.enum as readonly unknown[]).includes(value)) {
    const reason = reasonFor(schema['x-refusedValues'], value);
    report(
      run,
      path,
      'invalid-property',
      reason === undefined
        ? `Value must be one of ${describeValues(schema.enum)}.`
        : `${JSON.stringify(value)} cannot be used by a document here. ${reason}`,
    );
    return INVALID;
  }

  const budgets: ValueBudget[] = [];
  for (const [keyword, counts] of BUDGET_KEYWORDS) {
    const max = schema[keyword];
    if (max !== undefined) budgets.push({ counts, remaining: max, max, path });
  }
  run.budgets.push(...budgets);

  let copy: unknown = value;
  if (kind === 'array') copy = checkArray(value as readonly unknown[], schema, path, run);
  else if (kind === 'object') {
    const own = readObject(value as object, schema, path, run);
    copy = own ? checkObject(own, schema, path, run) : INVALID;
  } else {
    count(run, 'values');
    // The caller reports a document that holds more values than it may.
    if (run.total) run.total.remaining -= 1;
    if (kind === 'string') checkString(value as string, schema, path, run);
    else if (kind === 'number') checkNumber(value as number, schema, path, run);
  }

  for (const budget of budgets) {
    run.budgets.pop();
    if (run.spent === budget) run.spent = undefined;
  }
  return copy;
}

/**
 * Checks one property value against its schema, appends what is wrong to `issues` (up to
 * `issueLimit` in all) and returns a frozen plain copy of the value.
 *
 * The walk is driven by the schema, never by the value: lists and objects over their size limit
 * are not entered, unknown keys are not descended into, and at most 20 issues are reported, so
 * the work is bounded by the limits the schema declares. Every property is read once, into the
 * copy, so a value that passes is JSON data all the way down and the copy is what was checked.
 * The copy is meaningful only when no issue was added.
 *
 * `total` counts the strings, numbers, booleans and nulls of a whole document. When it runs
 * out (`remaining` below zero) checking stops without an issue: the caller reports it.
 */
export function checkValueAgainstSchema(
  value: unknown,
  schema: AgentUiValueSchema,
  path: string,
  issues: AgentUiValidationIssue[],
  names?: NameRegistry,
  issueLimit = Infinity,
  total?: ValueCount,
  refused?: { readonly [name: string]: string },
): unknown {
  return check(value, schema, path, {
    issues,
    issueLimit: Math.min(issues.length + MAX_ISSUES_PER_VALUE, issueLimit),
    budgets: [],
    spent: undefined,
    names,
    total,
    refused,
  });
}

/**
 * Reports ids declared twice and references to ids that nothing declares. A kind of id is only
 * checked when the component's properties declared at least one, so a document that leaves the
 * declaring property (a grid's `columns`) to the host is not second-guessed.
 */
export function checkNames(
  names: NameRegistry,
  issues: AgentUiValidationIssue[],
  issueLimit = Infinity,
): void {
  const limit = Math.min(issues.length + MAX_NAME_ISSUES, issueLimit);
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
