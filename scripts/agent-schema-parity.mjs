/**
 * Generates agent documents from the published JSON Schema and compares two verdicts on each:
 * the schema file, checked with a standard validator (ajv), and `validateAgentUi`.
 *
 * For every component and property it builds valid values from the property's schema and then
 * changes one place at a time: text at and over its length limit (in ASCII and in characters
 * outside the basic plane), lists at and over their size, numbers at and beyond their range,
 * wrong kinds of value, unknown and prototype keys, missing required keys, and the texts the
 * validator's own rules look at (patterns, references, locales). Node fields get the same.
 *
 * The two must agree, except that the validator may refuse a schema-valid document when every
 * issue it reports comes from a rule in `agent-validator-only-rules.mjs`.
 */
import { validatorOnlyRuleOf } from './agent-validator-only-rules.mjs';

/** A small deterministic generator (mulberry32), so a failure can be reproduced from its seed. */
const randomOf = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const ASTRAL = '\u{1F600}';
const WORDS = ['North', 'a', 'Total', 'x1', 'été', 'region', '2024-01-02', ''];
const SAFE_PATTERNS = ['[A-Z]{2}\\d{4}', '\\w+@\\w+\\.\\w+', '\\d{1,3}'];
const UNSAFE_PATTERNS = ['(a+)+$', 'a(?=b)', 'a{1,', '(\\w+\\s?)*$'];
const FORMULAS = ['1 + 2', 'ROUND(2.5 * 4, 1)', 'IF(1 > 2, "a", "b")'];
const BAD_FORMULAS = [
  '=SUM(A1:A9)',
  '1 +',
  'EVAL(1)',
  '[no-such-id] * 2',
  `${'('.repeat(60)}1${')'.repeat(60)}`,
];
const INTL = {
  locale: { good: ['en-US', 'de'], bad: ['not a locale', 'xx-'] },
  currency: { good: ['USD', 'EUR'], bad: ['US', 'DOLLARS'] },
  timeZone: { good: ['UTC', 'Europe/Paris'], bad: ['Mars/Olympus', 'utc+99'] },
};
const WRONG_KINDS = [null, true, 7, 1.5, 'text', [], ['a'], {}, { a: 1 }];
/** The longest list and the longest text this tool writes out in full. */
const MAX_BUILT_ITEMS = 10_001;
const MAX_BUILT_TEXT = 20_001;

const typesOf = (schema) =>
  schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];

/**
 * Builds values from a schema. `pools` holds the ids declared so far (by "x-defines" kind), so
 * references name ids that exist.
 */
class Builder {
  constructor(defs, random) {
    this.defs = defs;
    this.random = random;
    this.pools = new Map();
    this.counter = 0;
  }

  pick(list) {
    return list[Math.floor(this.random() * list.length)];
  }

  resolve(schema) {
    return schema.$ref ? this.defs[schema.$ref.replace('#/$defs/', '')] : schema;
  }

  text(schema) {
    const defines = schema['x-defines'];
    if (defines) {
      this.counter += 1;
      const id = `${defines.replace(/\W/g, '')}${this.counter}`;
      this.pools.set(defines, [...(this.pools.get(defines) ?? []), id]);
      return id;
    }
    const pool = schema['x-ref'] ? this.pools.get(schema['x-ref']) : undefined;
    if (pool?.length) return this.pick(pool);
    if (schema['x-safePattern']) return this.pick(SAFE_PATTERNS);
    if (schema['x-formula']) return this.pick(FORMULAS);
    if (schema['x-intl']) return this.pick(INTL[schema['x-intl']].good);
    if (schema['x-numeric']) return this.pick(['12.5', '-3', '1e3']);
    if (schema.pattern) return 'a1';
    const min = schema.minLength ?? 0;
    const word = this.pick(WORDS.filter((entry) => entry.length >= min)) ?? 'x'.repeat(min);
    return schema.maxLength !== undefined ? word.slice(0, schema.maxLength) : word;
  }

  number(schema, integer) {
    const low = schema.exclusiveMinimum ?? schema.minimum ?? 0;
    const high = schema.maximum ?? low + 100;
    const value = low + (high - low) * this.random();
    if (integer) return Math.min(high, Math.max(Math.ceil(low), Math.round(value)));
    return schema.exclusiveMinimum !== undefined && value <= low ? (low + high) / 2 : value;
  }

  /** A value the schema accepts; `depth` thins out optional parts further down. */
  value(input, depth = 0) {
    const schema = this.resolve(input);
    if (schema.const !== undefined) return schema.const;
    if (schema.enum) return this.pick(schema.enum);
    if (schema.oneOf) return this.value(this.pick(schema.oneOf), depth);
    if (schema.anyOf && schema.type === undefined && !schema.properties) {
      return this.value(this.pick(schema.anyOf), depth);
    }
    const types = typesOf(schema);
    const usable =
      depth > 5 ? types.filter((type) => type !== 'array' && type !== 'object') : types;
    const type = this.pick(usable.length ? usable : types.length ? types : ['string']);
    switch (type) {
      case 'string':
        return this.text(schema);
      case 'number':
        return this.number(schema, false);
      case 'integer':
        return this.number(schema, true);
      case 'boolean':
        return this.random() < 0.5;
      case 'null':
        return null;
      case 'array': {
        const min = schema.minItems ?? 0;
        const max = Math.min(schema.maxItems ?? 3, min + (depth > 3 ? 1 : 3));
        const length = min + Math.floor(this.random() * (max - min + 1));
        const items = schema.items ?? { type: ['string', 'number', 'boolean', 'null'] };
        return Array.from({ length }, () => this.value(items, depth + 1));
      }
      default:
        return this.object(schema, depth);
    }
  }

  object(schema, depth) {
    const result = {};
    const properties = schema.properties ?? {};
    const required = new Set(schema.required ?? []);
    // One alternative of an `anyOf` of required keys is always taken.
    for (const name of this.pick(schema.anyOf ?? [{ required: [] }]).required ?? []) {
      required.add(name);
    }
    const chance = depth === 0 ? 0.6 : depth < 3 ? 0.35 : 0.15;
    for (const [name, child] of Object.entries(properties)) {
      if (required.has(name) || this.random() < chance) result[name] = this.value(child, depth + 1);
    }
    const additional = schema.additionalProperties;
    if (additional && additional !== true) {
      const keyRef = schema.propertyNames?.['x-ref'];
      const pool = keyRef ? (this.pools.get(keyRef) ?? []) : ['alpha', 'beta', 'gamma'];
      const count = Math.min(pool.length, Math.floor(this.random() * 3));
      for (let index = 0; index < count; index += 1) {
        const key = pool[index];
        if (!Object.hasOwn(properties, key)) result[key] = this.value(additional, depth + 1);
      }
    }
    return result;
  }
}

/** Every place in a value with the schema that describes it, as `{ path, schema }`. */
function placesOf(value, input, defs, path = [], out = []) {
  const schema = input.$ref ? defs[input.$ref.replace('#/$defs/', '')] : input;
  if (out.length > 400) return out;
  out.push({ path, schema });
  if (Array.isArray(value)) {
    const items = schema.items;
    if (items)
      value
        .slice(0, 3)
        .forEach((item, index) => placesOf(item, items, defs, [...path, index], out));
  } else if (value !== null && typeof value === 'object') {
    let shape = schema;
    if (schema.oneOf) {
      const tag = schema.discriminator?.propertyName ?? 'kind';
      shape =
        schema.oneOf.find((variant) => variant.properties?.[tag]?.const === value[tag]) ??
        schema.oneOf.find((variant) => variant.properties?.[tag] === undefined) ??
        schema;
      if (shape !== schema) out.push({ path, schema: shape });
    }
    for (const key of Object.keys(value)) {
      const child =
        shape.properties?.[key] ??
        (typeof shape.additionalProperties === 'object' ? shape.additionalProperties : undefined);
      if (child) placesOf(value[key], child, defs, [...path, key], out);
    }
  }
  return out;
}

const replaced = (value, path, next) => {
  if (path.length === 0) return next;
  const [head, ...rest] = path;
  const copy = Array.isArray(value) ? [...value] : { ...value };
  copy[head] = replaced(value[head], rest, next);
  return copy;
};
const at = (value, path) => path.reduce((current, key) => current[key], value);
/** An object with one more own key; a "__proto__" key stays a key. */
const withKey = (object, key, value) =>
  Object.fromEntries([...Object.entries(object), [key, value]]);

/** Other values for one place: the edges of what its schema allows, and what lies just beyond. */
function* variantsOf(current, schema, builder) {
  yield* WRONG_KINDS;
  const types = typesOf(schema);
  if (schema.enum) yield* [...schema.enum, 'not-in-the-list'];
  if (types.includes('string') || schema.maxLength !== undefined) {
    const max = schema.maxLength;
    if (max !== undefined && max < MAX_BUILT_TEXT) {
      for (const unit of ['x', ASTRAL, 'é']) {
        yield unit.repeat(max);
        yield unit.repeat(max + 1);
      }
      yield `${'x'.repeat(Math.max(0, max - 1))}${ASTRAL}`;
    }
    if (schema.minLength) yield 'x'.repeat(schema.minLength - 1);
    yield* [
      '__proto__',
      'a.constructor.b',
      'prototype',
      'ae-grid:select',
      'pivot:rows',
      'no-such-id',
    ];
    yield* ['12.5', '.5e-3', '1,5', '0x10', 'abc', ' 1'];
    yield* SAFE_PATTERNS;
    yield* UNSAFE_PATTERNS;
    if (schema['x-formula']) yield* [...FORMULAS, ...BAD_FORMULAS];
    for (const kind of Object.values(INTL)) yield* [...kind.good, ...kind.bad];
  }
  if (types.includes('number') || types.includes('integer')) {
    for (const edge of [schema.minimum, schema.maximum, schema.exclusiveMinimum]) {
      if (edge !== undefined) yield* [edge, edge - 1, edge + 1, edge + 0.5, edge - 0.5];
    }
    yield* [0, -1, 0.5, 1e15, -1e15, 1e308, 2 ** 53];
  }
  if (Array.isArray(current)) {
    const item = current[0] ?? (schema.items ? builder.value(schema.items, 6) : 'a');
    for (const edge of [schema.maxItems, schema.minItems]) {
      if (edge === undefined || edge >= MAX_BUILT_ITEMS) continue;
      for (const length of [edge - 1, edge, edge + 1]) {
        if (length >= 0) yield Array.from({ length }, () => item);
      }
    }
    yield [...current, ...WRONG_KINDS];
    yield [...current, ...current];
    if (schema.items?.$ref) {
      // A list of anything: what it holds in all, and how deep, is the validator's to bound.
      yield Array.from({ length: 3334 }, () => ({ value: 'a', label: 'A' }));
      yield Array.from({ length: 10 }, () => Array.from({ length: 9999 }, () => 1));
      yield Array.from({ length: 10 }, () => Array.from({ length: 10_000 }, () => 1));
      for (const depth of [31, 32, 33]) {
        let nested = 'leaf';
        for (let level = 0; level < depth; level += 1) nested = [nested];
        yield nested;
      }
    }
  }
  if (current !== null && typeof current === 'object' && !Array.isArray(current)) {
    yield withKey(current, 'notAKey', 1);
    yield withKey(current, '__proto__', 1);
    yield withKey(current, 'constructor', 'x');
    yield withKey(current, 'k'.repeat(201), 1);
    yield withKey(current, ASTRAL.repeat(200), 1);
    yield withKey(current, ASTRAL.repeat(201), 1);
    for (const key of Object.keys(current)) {
      const { [key]: _removed, ...rest } = current;
      yield rest;
    }
    const max = schema.maxProperties;
    if (schema.additionalProperties && max !== undefined && max < MAX_BUILT_ITEMS) {
      const filler = Object.values(current)[0] ?? 1;
      for (const count of [max, max + 1]) {
        yield Object.fromEntries(
          Array.from({ length: count }, (_, index) => [`k${index}`, filler]),
        );
      }
    }
  }
}

/**
 * Runs the comparison. `accepts` is the compiled schema, `validate` the runtime validator.
 * Returns the number of documents compared, how many the validator alone refused under each
 * validator-only rule, and the failures.
 */
export function compareSchemaAndValidator({
  schema,
  catalog,
  accepts,
  validate,
  seed = 1,
  rounds = 3,
}) {
  const defs = schema.$defs;
  const failures = [];
  const byRule = new Map();
  const seen = new Set();
  let compared = 0;
  let refusedByBoth = 0;
  let acceptedByBoth = 0;

  const compare = (label, root) => {
    const document = { version: '1', root };
    let key;
    try {
      key = JSON.stringify(document);
    } catch {
      return;
    }
    if (key.length < 2000) {
      if (seen.has(key)) return;
      seen.add(key);
    }
    compared += 1;
    const bySchema = accepts(document);
    const result = validate(document);
    if (bySchema && result.ok) acceptedByBoth += 1;
    else if (!bySchema && !result.ok) refusedByBoth += 1;
    else if (!bySchema) {
      failures.push(
        `${label}: the schema refuses what the validator accepts (${accepts.errors?.[0]?.instancePath} ${accepts.errors?.[0]?.message})`,
      );
    } else {
      const unexplained = result.issues.filter((issue) => !validatorOnlyRuleOf(issue));
      if (unexplained.length > 0) {
        const { code, path, message } = unexplained[0];
        failures.push(
          `${label}: the validator refuses a schema-valid document for a reason that is not a validator-only rule: ${code} ${path} ${message}`,
        );
      } else {
        for (const issue of result.issues) {
          const rule = validatorOnlyRuleOf(issue);
          byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
        }
      }
    }
  };

  const random = randomOf(seed);
  for (const { tagName, properties, events } of catalog.components) {
    const propsSchema = defs[`${tagName}.props`];
    const node = (props, extra = {}) => ({ component: tagName, props, ...extra });

    // Node fields.
    compare(`${tagName}`, { component: tagName });
    compare(`${tagName} unknown field`, { component: tagName, style: 'color:red' });
    compare(`${tagName} unknown property`, node({ notAProperty: 1 }));
    compare(`${tagName} prototype property`, node(withKey({}, '__proto__', 1)));
    for (const unit of ['x', ASTRAL]) {
      for (const length of [1, 200, 201]) {
        const name = unit.repeat(length);
        compare(`${tagName} slot of ${length}`, { component: tagName, slot: name });
        compare(`${tagName} id of ${length}`, { component: tagName, id: `a${name}`.slice(0, -1) });
        for (const { name: event } of events) {
          compare(`${tagName} ${event} action of ${length}`, {
            component: tagName,
            actions: { [event]: name },
          });
        }
      }
      for (const length of [20_000, 20_001]) {
        compare(`${tagName} text child of ${length}`, {
          component: tagName,
          children: [unit.repeat(length)],
        });
      }
    }
    compare(`${tagName} unknown event`, {
      component: tagName,
      actions: { 'ae-not-an-event': 'x' },
    });
    for (const { name: event } of events) {
      for (const action of ['', 'do-it', 7, null, {}]) {
        compare(`${tagName} ${event} = ${JSON.stringify(action)}`, {
          component: tagName,
          actions: { [event]: action },
        });
      }
    }
    for (const child of [7, null, [], {}, { component: 'ae-not-a-component' }, 'text']) {
      compare(`${tagName} child ${JSON.stringify(child)}`, {
        component: tagName,
        children: [child],
      });
    }

    // Each property on its own, then changed in one place at a time.
    for (const { name } of properties) {
      const propertySchema = propsSchema.properties[name];
      for (let round = 0; round < rounds; round += 1) {
        const builder = new Builder(defs, random);
        const value = builder.value(propertySchema);
        compare(`${tagName}.${name}`, node({ [name]: value }));
        for (const { path, schema: place } of placesOf(value, propertySchema, defs)) {
          for (const variant of variantsOf(at(value, path), place, builder)) {
            compare(
              `${tagName}.${name}${path.map((key) => `[${JSON.stringify(key)}]`).join('')} = ${String(JSON.stringify(variant)).slice(0, 60)}`,
              node({ [name]: replaced(value, path, variant) }),
            );
          }
        }
      }
    }

    // Whole nodes: every property together, so references and conflicts between properties count.
    for (let round = 0; round < rounds * 4; round += 1) {
      const builder = new Builder(defs, random);
      const props = {};
      for (const { name } of properties) {
        if (random() < 0.5) props[name] = builder.value(propsSchema.properties[name]);
      }
      compare(`${tagName} whole node ${round}`, node(props));
      // The same thing in a second place: a key of an object property next to a property.
      for (const [holder, held] of Object.entries(props)) {
        if (held === null || typeof held !== 'object' || Array.isArray(held)) continue;
        for (const { name } of properties) {
          if (Object.hasOwn(held, name) || random() < 0.7) continue;
          const inner = propsSchema.properties[holder].properties?.[name];
          if (!inner) continue;
          compare(
            `${tagName} ${holder}.${name} beside ${name}`,
            node({
              ...props,
              [holder]: { ...held, [name]: builder.value(inner) },
              [name]: builder.value(propsSchema.properties[name]),
            }),
          );
        }
      }
      if (properties.some((property) => property.name === 'id')) {
        compare(
          `${tagName} node id beside props.id`,
          node({ ...props, id: 'inner' }, { id: 'outer' }),
        );
      }
      // Ids changed inside a whole node: references between properties, and ids used twice.
      for (const [name, value] of Object.entries(props)) {
        const places = placesOf(value, propsSchema.properties[name], defs).filter(
          ({ path, schema: place }) =>
            path.length > 0 && typeof at(value, path) === 'string' && !place.enum,
        );
        for (const { path } of places.slice(0, 12)) {
          for (const text of ['no-such-id', ...[...builder.pools.values()].flat().slice(0, 2)]) {
            compare(
              `${tagName} whole node ${name}${path.map((key) => `[${JSON.stringify(key)}]`).join('')} = ${text}`,
              node({ ...props, [name]: replaced(value, path, text) }),
            );
          }
        }
      }
      // Text that is shorter next to another property.
      for (const { property, when, maxLength } of propsSchema['x-textLimits'] ?? []) {
        for (const length of [maxLength, maxLength + 1]) {
          for (const unit of ['x', ASTRAL]) {
            const text = unit.repeat(length);
            compare(
              `${tagName}.${property} of ${length} with ${when}`,
              node({
                ...props,
                [property]: text,
                [when]: builder.value(propsSchema.properties[when]),
              }),
            );
            compare(
              `${tagName}.${property} of ${length} without ${when}`,
              node({ [property]: text }),
            );
          }
        }
      }
    }
  }

  // Rules about a whole document: how many nodes, how deep, how much text, how many values.
  const leaf = { component: 'ae-badge' };
  const nested = (levels) => {
    let node = { ...leaf };
    for (let level = 1; level < levels; level += 1)
      node = { component: 'ae-badge', children: [node] };
    return node;
  };
  for (const count of [99, 100]) {
    compare(`${count + 1} nodes`, {
      component: 'ae-badge',
      children: Array.from({ length: count }, () => leaf),
    });
  }
  for (const levels of [12, 13]) compare(`${levels} levels`, nested(levels));
  for (const extra of ['', 'x']) {
    compare(`text of 200,000${extra ? ' and one' : ''} characters`, {
      component: 'ae-badge',
      children: [...Array.from({ length: 10 }, () => 'x'.repeat(20_000)), extra],
    });
  }
  const list = defs['ae-accordion.props']?.properties.value;
  if (list?.type === 'array') {
    // Empty strings: values that add nothing to the text of the document.
    const full = Array.from({ length: list.maxItems }, () => '');
    for (const extra of [[], ['']]) {
      compare(`${25 * list.maxItems + extra.length} values in a document`, {
        component: 'ae-badge',
        children: [
          ...Array.from({ length: 25 }, () => ({
            component: 'ae-accordion',
            props: { value: full },
          })),
          { component: 'ae-accordion', props: { value: extra } },
        ],
      });
    }
  }
  compare('an id used twice', {
    component: 'ae-badge',
    id: 'a',
    children: [{ component: 'ae-badge', id: 'a' }],
  });
  for (const href of [
    'https://example.com/',
    '/docs',
    'javascript:alert(1)',
    'data:text/html,x',
    '//host/path',
  ]) {
    compare(`href ${href}`, { component: 'ae-breadcrumb-item', props: { href } });
  }
  return { compared, acceptedByBoth, refusedByBoth, byRule, failures };
}
