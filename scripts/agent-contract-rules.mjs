/**
 * Rules for the hand-written agent contracts the artifact generator reads
 * (for example `packages/grid/agent-contract.mjs`).
 *
 * A contract's property schemas use the JSON Schema subset that `@aetherui-kit/agent`
 * interprets. The rules below keep that subset closed and make every value bounded: a schema
 * that would let a model-written document carry unbounded text, lists or objects is refused
 * when the artifacts are generated, not discovered in production.
 */

const SCHEMA_KEYWORDS = new Set([
  'description',
  'type',
  'enum',
  'const',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'items',
  'minItems',
  'maxItems',
  'properties',
  'required',
  'additionalProperties',
  'propertyNames',
  'maxProperties',
  'oneOf',
  'discriminator',
  'x-maxValues',
  'x-keyPath',
  'x-numeric',
  'x-safePattern',
  'x-defines',
  'x-ref',
  'x-reservedPrefixes',
  'x-intl',
]);
const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object']);
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isPrimitive = (value) =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** Throws when `schema` uses anything outside the supported, bounded subset. */
export function checkValueSchema(schema, where) {
  const fail = (message) => {
    throw new Error(`${where}: ${message}`);
  };
  if (!isObject(schema)) fail('a schema must be an object');
  for (const keyword of Object.keys(schema)) {
    if (!SCHEMA_KEYWORDS.has(keyword)) fail(`unsupported schema keyword "${keyword}"`);
  }

  if (schema.oneOf !== undefined) {
    const tag = schema.discriminator?.propertyName;
    if (typeof tag !== 'string') fail('oneOf needs discriminator.propertyName');
    if (Object.keys(schema).some((key) => !['oneOf', 'discriminator', 'description'].includes(key)))
      fail('oneOf cannot be combined with other keywords');
    if (!Array.isArray(schema.oneOf) || schema.oneOf.length === 0) fail('oneOf must list variants');
    const seen = new Set();
    schema.oneOf.forEach((variant, index) => {
      const at = `${where}.oneOf[${index}]`;
      checkValueSchema(variant, at);
      const value = variant.properties?.[tag]?.const;
      if (
        variant.type !== 'object' ||
        typeof value !== 'string' ||
        !variant.required?.includes(tag)
      )
        throw new Error(`${at}: a variant is an object that requires a constant string "${tag}"`);
      if (seen.has(value)) throw new Error(`${at}: duplicate "${tag}" value "${value}"`);
      seen.add(value);
    });
    return;
  }

  const types = schema.type === undefined ? [] : [schema.type].flat();
  for (const type of types) if (!SCHEMA_TYPES.has(type)) fail(`unknown type "${type}"`);
  const hasValues = schema.enum !== undefined || schema.const !== undefined;
  if (types.length === 0 && !hasValues) fail('declare type, enum, const or oneOf');
  if (schema.enum !== undefined && !(Array.isArray(schema.enum) && schema.enum.every(isPrimitive)))
    fail('enum must list strings, numbers, booleans or null');
  if (schema.const !== undefined && !isPrimitive(schema.const)) fail('const must be a primitive');
  for (const keyword of ['minLength', 'maxLength', 'minItems', 'maxItems', 'maxProperties']) {
    if (schema[keyword] !== undefined && !isCount(schema[keyword]))
      fail(`${keyword} must be a non-negative integer`);
  }
  for (const keyword of ['minimum', 'maximum', 'exclusiveMinimum']) {
    if (schema[keyword] !== undefined && !Number.isFinite(schema[keyword]))
      fail(`${keyword} must be a number`);
  }
  if (schema['x-maxValues'] !== undefined && !isCount(schema['x-maxValues']))
    fail('x-maxValues must be a non-negative integer');
  for (const keyword of ['x-keyPath', 'x-numeric', 'x-safePattern']) {
    if (schema[keyword] !== undefined && schema[keyword] !== true) fail(`${keyword} must be true`);
  }
  if (schema['x-reservedPrefixes'] !== undefined) {
    const prefixes = schema['x-reservedPrefixes'];
    if (
      !Array.isArray(prefixes) ||
      prefixes.some((prefix) => typeof prefix !== 'string' || !prefix)
    )
      fail('x-reservedPrefixes must be a list of non-empty strings');
  }
  if (
    schema['x-intl'] !== undefined &&
    !['locale', 'currency', 'timeZone'].includes(schema['x-intl'])
  )
    fail('x-intl must be "locale", "currency" or "timeZone"');
  for (const keyword of ['x-defines', 'x-ref']) {
    if (schema[keyword] !== undefined && !/^[a-z][a-z-]*$/.test(schema[keyword]))
      fail(`${keyword} must name a kind of id such as "column"`);
  }

  if (types.includes('string') && !hasValues && !isCount(schema.maxLength))
    fail('a string needs maxLength');
  if (types.includes('array')) {
    if (!isCount(schema.maxItems)) fail('an array needs maxItems');
    if (schema.items === undefined) fail('an array needs items');
  }
  if (schema.items !== undefined) checkValueSchema(schema.items, `${where}.items`);
  if (types.includes('object')) {
    const extra = schema.additionalProperties;
    if (typeof extra !== 'boolean' && !isObject(extra))
      fail('an object needs additionalProperties: false or a schema');
    if (extra === true) fail('additionalProperties: true would accept unchecked values');
    if (isObject(extra)) {
      if (!isCount(schema.maxProperties)) fail('an object with free keys needs maxProperties');
      if (!isCount(schema.propertyNames?.maxLength))
        fail('an object with free keys needs propertyNames.maxLength');
      checkValueSchema(extra, `${where}.additionalProperties`);
    }
  }
  if (schema.propertyNames !== undefined) {
    if (Object.keys(schema.propertyNames).some((key) => !['maxLength', 'x-ref'].includes(key)))
      fail('propertyNames supports maxLength and x-ref only');
  }
  if (schema.properties !== undefined) {
    if (!isObject(schema.properties)) fail('properties must be an object');
    for (const [name, child] of Object.entries(schema.properties)) {
      checkValueSchema(child, `${where}.properties.${name}`);
    }
  }
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required)) fail('required must be an array');
    for (const name of schema.required) {
      if (!Object.hasOwn(schema.properties ?? {}, name))
        fail(`required key "${name}" is not in properties`);
    }
  }
}

/** Throws when an agent contract module is malformed. */
export function checkAgentContract(contract, file) {
  const fail = (message) => {
    throw new Error(`${file}: ${message}`);
  };
  if (!isObject(contract) || !/^ae-[a-z0-9-]+$/.test(contract.tagName ?? ''))
    fail('a contract needs a tagName such as "ae-grid"');
  const where = `${file} <${contract.tagName}>`;
  if (!isObject(contract.properties ?? {})) fail('properties must be an object of schemas');
  for (const [name, schema] of Object.entries(contract.properties ?? {})) {
    checkValueSchema(schema, `${where} ${name}`);
  }
  for (const property of contract.hostProperties ?? []) {
    if (typeof property.name !== 'string' || typeof property.type !== 'string')
      fail('a host property needs a name and a type');
    if (property.schema === undefined) fail(`host property "${property.name}" needs a schema`);
    checkValueSchema(property.schema, `${where} ${property.name}`);
  }
  if (contract.eventDetail !== undefined && contract.eventDetail !== 'bounded-json')
    fail('eventDetail must be "bounded-json"');
  for (const name of Object.keys(contract.defaults ?? {})) {
    if (!Object.hasOwn(contract.properties ?? {}, name))
      fail(`defaults.${name} needs a schema under properties`);
  }
  if (contract.assignLast !== undefined) {
    const names = contract.assignLast;
    const valid =
      Array.isArray(names) &&
      new Set(names).size === names.length &&
      names.every(
        (name) => typeof name === 'string' && Object.hasOwn(contract.properties ?? {}, name),
      );
    if (!valid) fail('assignLast must be a list of distinct properties of the contract');
  }
  if (contract.conflicts !== undefined) {
    const known = (name) =>
      typeof name === 'string' && Object.hasOwn(contract.properties ?? {}, name);
    const valid =
      Array.isArray(contract.conflicts) &&
      contract.conflicts.every(
        (entry) =>
          known(entry?.property) &&
          (entry.key === undefined || typeof entry.key === 'string') &&
          Array.isArray(entry.with) &&
          entry.with.length > 0 &&
          entry.with.every(
            (name) => typeof name === 'string' && name !== entry.property && known(name),
          ),
      );
    if (!valid)
      fail(
        'conflicts must be a list of { property, key?, with } naming properties of the contract',
      );
  }
  for (const key of ['notes', 'nonActionEvents']) {
    const value = contract[key] ?? [];
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string'))
      fail(`${key} must be an array of strings`);
  }
}
