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
  'anyOf',
  'additionalProperties',
  'propertyNames',
  'maxProperties',
  'oneOf',
  'discriminator',
  'x-maxValues',
  'x-maxObjects',
  'x-maxListItems',
  'x-keyPath',
  'x-numeric',
  'x-safePattern',
  'x-formula',
  'x-defines',
  'x-ref',
  'x-reservedPrefixes',
  'x-generatedPrefixes',
  'x-generatedMaxLength',
  'x-maxUnits',
  'x-splitBy',
  'dependentSchemas',
  'if',
  'then',
  'x-intl',
  'x-refusedKeys',
  'x-refusedValues',
  'x-notTogether',
]);
const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object']);
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isPrimitive = (value) =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value);
/** A map from names to the reason a document is given: a sentence, not a word. */
const isReasons = (value) =>
  isObject(value) &&
  Object.keys(value).length > 0 &&
  Object.values(value).every((reason) => typeof reason === 'string' && reason.length > 20);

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
    if (
      Object.keys(schema).some(
        (key) => !['oneOf', 'discriminator', 'description', 'x-refusedValues'].includes(key),
      )
    )
      fail('oneOf cannot be combined with other keywords');
    if (schema['x-refusedValues'] !== undefined) {
      // Values of the discriminator that no variant takes, each with the reason.
      const taken = schema.oneOf.map((variant) => variant.properties?.[tag]?.const);
      if (
        !isReasons(schema['x-refusedValues']) ||
        Object.keys(schema['x-refusedValues']).some((value) => taken.includes(value))
      )
        fail(`x-refusedValues must map values of "${tag}" that no variant takes to a reason`);
    }
    if (!Array.isArray(schema.oneOf) || schema.oneOf.length === 0) fail('oneOf must list variants');
    const seen = new Set();
    const scalarTypes = new Set();
    let untagged = 0;
    let present = 0;
    schema.oneOf.forEach((variant, index) => {
      const at = `${where}.oneOf[${index}]`;
      checkValueSchema(variant, at);
      // A variant for values that are not objects is chosen by its JSON type.
      const variantTypes = variant.oneOf ? ['object'] : [variant.type].flat();
      if (!variantTypes.includes('object')) {
        for (const type of variantTypes) {
          const name = type === 'integer' ? 'number' : type;
          if (scalarTypes.has(name))
            throw new Error(`${at}: two variants take values of type ${name}`);
          scalarTypes.add(name);
        }
        return;
      }
      // A nested oneOf stands for the values without the key, told apart by another key.
      if (variant.oneOf) {
        const closed = variant.oneOf.every(
          (inner) =>
            inner.type === 'object' &&
            inner.additionalProperties === false &&
            inner.properties?.[tag] === undefined,
        );
        if (!closed || variant.discriminator.propertyName === tag)
          throw new Error(`${at}: a nested oneOf holds closed objects without "${tag}"`);
        if ((untagged += 1) > 1) throw new Error(`${at}: only one variant may leave out "${tag}"`);
        return;
      }
      // One variant may leave the key out: it describes the values that do not have it. It
      // has to be closed, so that a value with the key can never match it.
      if (variant.type === 'object' && variant.properties?.[tag] === undefined) {
        if (variant.additionalProperties !== false)
          throw new Error(`${at}: the variant without "${tag}" needs additionalProperties: false`);
        if ((untagged += 1) > 1) throw new Error(`${at}: only one variant may leave out "${tag}"`);
        return;
      }
      // One variant may describe the key without a constant: it takes a value that has the key.
      if (variant.type === 'object' && variant.properties[tag].const === undefined) {
        if (!variant.required?.includes(tag))
          throw new Error(`${at}: the variant for a value with "${tag}" must require it`);
        if ((present += 1) > 1)
          throw new Error(`${at}: only one variant may describe "${tag}" without a constant`);
        return;
      }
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
  for (const keyword of ['x-maxValues', 'x-maxObjects', 'x-maxListItems']) {
    if (schema[keyword] !== undefined && !isCount(schema[keyword]))
      fail(`${keyword} must be a non-negative integer`);
  }
  for (const keyword of ['x-keyPath', 'x-numeric', 'x-formula']) {
    if (schema[keyword] !== undefined && schema[keyword] !== true) fail(`${keyword} must be true`);
  }
  if (schema['x-refusedKeys'] !== undefined) {
    // Keys a closed object does not have, each with the reason a document is given.
    const refused = schema['x-refusedKeys'];
    if (
      !isReasons(refused) ||
      !types.includes('object') ||
      schema.additionalProperties !== false ||
      Object.keys(refused).some((key) => Object.hasOwn(schema.properties ?? {}, key))
    )
      fail(
        'x-refusedKeys must map keys that a closed object (additionalProperties: false) does not have to a reason',
      );
  }
  if (schema['x-refusedValues'] !== undefined) {
    // Texts an enum does not list, each with the reason a document is given.
    const refused = schema['x-refusedValues'];
    if (
      !isReasons(refused) ||
      !Array.isArray(schema.enum) ||
      Object.keys(refused).some((value) => schema.enum.includes(value))
    )
      fail('x-refusedValues must map texts that the enum does not list to a reason');
  }
  if (schema['x-notTogether'] !== undefined) {
    // Keys of one object that a document may not write together, each set with its reason.
    const sets = schema['x-notTogether'];
    const isTest = (test) =>
      isObject(test) &&
      Object.keys(test).length <= 1 &&
      Object.entries(test).every(
        ([name, values]) =>
          ['in', 'not'].includes(name) &&
          Array.isArray(values) &&
          values.length > 0 &&
          values.every(isPrimitive),
      );
    if (
      !Array.isArray(sets) ||
      sets.length === 0 ||
      !types.includes('object') ||
      !sets.every(
        (set) =>
          isObject(set) &&
          Object.keys(set).every((key) => ['keys', 'reason'].includes(key)) &&
          isReasons({ reason: set.reason }) &&
          isObject(set.keys) &&
          Object.keys(set.keys).length >= 2 &&
          Object.entries(set.keys).every(
            ([key, test]) => Object.hasOwn(schema.properties ?? {}, key) && isTest(test),
          ),
      )
    )
      fail(
        'x-notTogether must be a list of { keys: { name: {} | { in: [...] } | { not: [...] } }, reason } over two or more properties of an object',
      );
  }
  if (
    schema['x-safePattern'] !== undefined &&
    ![true, 'grid', 'input'].includes(schema['x-safePattern'])
  )
    fail('x-safePattern must be true, "grid" or "input"');
  const isPrefixList = (prefixes) =>
    Array.isArray(prefixes) && prefixes.every((prefix) => typeof prefix === 'string' && prefix);
  for (const keyword of ['x-reservedPrefixes', 'x-generatedPrefixes']) {
    if (schema[keyword] !== undefined && !isPrefixList(schema[keyword]))
      fail(`${keyword} must be a list of non-empty strings`);
  }
  if (schema['x-generatedPrefixes'] !== undefined && schema['x-ref'] === undefined)
    fail('x-generatedPrefixes needs x-ref');
  if (schema['x-generatedMaxLength'] !== undefined) {
    if (!isCount(schema['x-generatedMaxLength']) || schema['x-generatedPrefixes'] === undefined)
      fail('x-generatedMaxLength must be a non-negative integer next to x-generatedPrefixes');
  }
  if (schema['x-maxUnits'] !== undefined) {
    if (!isCount(schema['x-maxUnits']) || schema.maxLength === undefined)
      fail('x-maxUnits must be a non-negative integer next to maxLength');
  }
  if (schema['x-splitBy'] !== undefined) {
    const split = schema['x-splitBy'];
    const valid =
      isObject(split) &&
      Object.keys(split).sort().join() === 'maxItems,prefixes,property' &&
      typeof split.property === 'string' &&
      isPrefixList(split.prefixes) &&
      isCount(split.maxItems) &&
      types.includes('array') &&
      Object.hasOwn(schema.items?.properties ?? {}, split.property);
    if (!valid)
      fail(
        'x-splitBy must be { property, prefixes, maxItems } on an array whose items have the property',
      );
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
    const names = schema.propertyNames;
    const supported = [
      'maxLength',
      'x-maxUnits',
      'x-ref',
      'x-generatedPrefixes',
      'x-generatedMaxLength',
    ];
    if (names['x-maxUnits'] !== undefined && !isCount(names['x-maxUnits']))
      fail('propertyNames.x-maxUnits must be a count');
    if (Object.keys(names).some((key) => !supported.includes(key)))
      fail('propertyNames supports maxLength, x-ref and x-generatedPrefixes only');
    if (names['x-generatedMaxLength'] !== undefined) {
      if (!isCount(names['x-generatedMaxLength']) || names['x-generatedPrefixes'] === undefined)
        fail('propertyNames.x-generatedMaxLength must be a count next to x-generatedPrefixes');
    }
    if (names['x-generatedPrefixes'] !== undefined) {
      if (!isPrefixList(names['x-generatedPrefixes']) || names['x-ref'] === undefined)
        fail('propertyNames.x-generatedPrefixes must be a list of prefixes next to x-ref');
    }
  }
  if (schema.properties !== undefined) {
    if (!isObject(schema.properties)) fail('properties must be an object');
    for (const [name, child] of Object.entries(schema.properties)) {
      checkValueSchema(child, `${where}.properties.${name}`);
    }
  }
  if (schema.dependentSchemas !== undefined) {
    // Only "with this key, these properties are narrower": each replaces one of `properties`.
    const dependent = schema.dependentSchemas;
    if (!types.includes('object') || !isObject(dependent) || Object.keys(dependent).length === 0)
      fail('dependentSchemas must be an object of { properties } on an object');
    for (const [key, entry] of Object.entries(dependent)) {
      const at = `${where}.dependentSchemas.${key}`;
      const known = (name) => Object.hasOwn(schema.properties ?? {}, name);
      const valid =
        known(key) &&
        isObject(entry) &&
        Object.keys(entry).every((name) => name === 'properties' || name === 'required') &&
        isObject(entry.properties) &&
        Object.keys(entry.properties).length > 0 &&
        Object.keys(entry.properties).every(known) &&
        (entry.required === undefined ||
          (Array.isArray(entry.required) && entry.required.every(known)));
      if (!valid)
        fail(`dependentSchemas.${key} must be { properties, required? } over keys of properties`);
      for (const [name, child] of Object.entries(entry.properties)) {
        checkValueSchema(child, `${at}.properties.${name}`);
      }
    }
  }
  if (schema.if !== undefined || schema.then !== undefined) {
    // Only "when this property has one of these values, these properties are narrower".
    const known = (name) => Object.hasOwn(schema.properties ?? {}, name);
    const condition = schema.if;
    const names = isObject(condition?.properties) ? Object.keys(condition.properties) : [];
    const test = condition?.properties?.[names[0]];
    const consequence = schema.then;
    const valid =
      types.includes('object') &&
      isObject(condition) &&
      Object.keys(condition).sort().join() === 'properties,required' &&
      names.length === 1 &&
      known(names[0]) &&
      Array.isArray(condition.required) &&
      condition.required.join() === names[0] &&
      isObject(test) &&
      Object.keys(test).join() === 'enum' &&
      Array.isArray(test.enum) &&
      test.enum.length > 0 &&
      test.enum.every((entry) => typeof entry === 'string') &&
      isObject(consequence) &&
      Object.keys(consequence).every((name) => name === 'properties' || name === 'required') &&
      isObject(consequence.properties) &&
      Object.keys(consequence.properties).length > 0 &&
      Object.keys(consequence.properties).every(known) &&
      (consequence.required === undefined ||
        (Array.isArray(consequence.required) && consequence.required.every(known)));
    if (!valid)
      fail(
        'if/then must be { properties: { key: { enum: [text] } }, required: [key] } and { properties, required? } over keys of properties',
      );
    for (const [name, child] of Object.entries(consequence.properties)) {
      checkValueSchema(child, `${where}.then.properties.${name}`);
    }
  }
  if (schema.anyOf !== undefined) {
    // Only "one of these sets of keys": the one use of anyOf that keeps a schema bounded.
    const valid =
      types.includes('object') &&
      Array.isArray(schema.anyOf) &&
      schema.anyOf.length > 1 &&
      schema.anyOf.every(
        (entry) =>
          isObject(entry) &&
          Object.keys(entry).join() === 'required' &&
          Array.isArray(entry.required) &&
          entry.required.length > 0 &&
          entry.required.every((name) => Object.hasOwn(schema.properties ?? {}, name)),
      );
    if (!valid) fail('anyOf must list two or more { required: [keys of properties] } of an object');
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
  for (const [name, value] of Object.entries(contract.hostValues ?? {})) {
    if (!Object.hasOwn(contract.hostOnly ?? {}, name))
      fail(`hostValues.${name} must be listed under hostOnly`);
    if (!['boolean', 'number', 'string'].includes(typeof value))
      fail(`hostValues.${name} must be a boolean, a number or text`);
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
          (entry.reason === undefined || (typeof entry.reason === 'string' && entry.reason)) &&
          Array.isArray(entry.with) &&
          entry.with.length > 0 &&
          entry.with.every(
            (name) => typeof name === 'string' && name !== entry.property && known(name),
          ),
      );
    if (!valid)
      fail(
        'conflicts must be a list of { property, key?, with, reason? } naming properties of the contract',
      );
  }
  if (contract.requires !== undefined) {
    const known = (name) =>
      typeof name === 'string' && Object.hasOwn(contract.properties ?? {}, name);
    const path = (parts) =>
      Array.isArray(parts) &&
      [1, 2, 3].includes(parts.length) &&
      known(parts[0]) &&
      parts.every((part) => typeof part === 'string' && part !== '');
    const valid =
      Array.isArray(contract.requires) &&
      contract.requires.every(
        (entry) =>
          isObject(entry) &&
          Object.keys(entry).every((key) =>
            ['property', 'key', 'where', 'needs', 'reason'].includes(key),
          ) &&
          known(entry.property) &&
          (entry.key === undefined || (typeof entry.key === 'string' && entry.key !== '')) &&
          (entry.where === undefined ||
            (isObject(entry.where) &&
              Object.keys(entry.where).length > 0 &&
              Object.values(entry.where).every((value) => value !== null && isPrimitive(value)))) &&
          isReasons({ reason: entry.reason }) &&
          Array.isArray(entry.needs) &&
          entry.needs.length > 0 &&
          entry.needs.every(
            (group) => Array.isArray(group) && group.length > 0 && group.every(path),
          ),
      );
    if (!valid)
      fail(
        'requires must be a list of { property, key?, where?, needs, reason } where needs lists groups of paths, each of one to three names that start at a property of the contract',
      );
  }
  if (contract.hostOnly !== undefined) {
    const entries = isObject(contract.hostOnly) ? Object.entries(contract.hostOnly) : null;
    const valid = entries?.every(
      ([name, reason]) =>
        typeof reason === 'string' && reason && !Object.hasOwn(contract.properties ?? {}, name),
    );
    if (!valid)
      fail('hostOnly must map properties that have no schema in the contract to a reason');
  }
  if (contract.notProperties !== undefined) {
    const valid =
      isReasons(contract.notProperties) &&
      Object.keys(contract.notProperties).every(
        (name) =>
          !Object.hasOwn(contract.properties ?? {}, name) &&
          !Object.hasOwn(contract.hostOnly ?? {}, name),
      );
    if (!valid)
      fail(
        'notProperties must map names that are neither properties of the contract nor host-only to a reason',
      );
  }
  if (contract.textLimits !== undefined) {
    const valid =
      Array.isArray(contract.textLimits) &&
      contract.textLimits.every(
        (entry) =>
          isObject(entry) &&
          typeof entry.property === 'string' &&
          typeof entry.when === 'string' &&
          entry.property !== entry.when &&
          Object.hasOwn(contract.properties ?? {}, entry.when) &&
          Number.isInteger(entry.maxLength) &&
          entry.maxLength >= 0,
      );
    if (!valid)
      fail(
        'textLimits must be a list of { property, when, maxLength } where "when" has a schema in the contract',
      );
  }
  if (contract.columnRules !== undefined) {
    const rules = contract.columnRules;
    const declared = (name) => Object.hasOwn(contract.properties ?? {}, name);
    const names = (list) => Array.isArray(list) && list.every((name) => typeof name === 'string');
    const formulas = rules.formulas;
    const valid =
      isObject(rules) &&
      declared(rules.columns) &&
      names(rules.rows) &&
      rules.rows.every(declared) &&
      Object.entries(rules.rowObjects ?? {}).every(
        ([name, bands]) => declared(name) && names(bands),
      ) &&
      (formulas === undefined ||
        (typeof formulas.key === 'string' &&
          [
            'maxColumns',
            'maxDepth',
            'maxWork',
            'maxRowWork',
            'assumedRows',
            'assumedTextLength',
          ].every((limit) => Number.isInteger(formulas[limit]) && formulas[limit] >= 1))) &&
      (rules.addresses ?? []).every(
        (rule) =>
          isObject(rule) &&
          ['property', 'kind', 'field'].every((key) => typeof rule[key] === 'string') &&
          (rule.template === undefined || typeof rule.template === 'string') &&
          ['link', 'inline-image'].includes(rule.accepts),
      );
    if (!valid)
      fail(
        'columnRules must name properties that have a schema in the contract (columns, rows, rowObjects), give formulas a key with maxColumns, maxDepth, maxWork, maxRowWork, assumedRows and assumedTextLength, and give every address rule a property, kind, field and accepts: "link" or "inline-image"',
      );
    const counts = (entry, keys) =>
      keys.every((key) => Number.isInteger(entry[key]) && entry[key] >= 1);
    const { outsideRows, spans, charts } = rules;
    if (outsideRows !== undefined && !(names(outsideRows) && outsideRows.every(declared)))
      fail('columnRules.outsideRows must list properties that have a schema in the contract');
    if (
      spans !== undefined &&
      !(
        isObject(spans) &&
        ['rowKey', 'columnKey', 'rulesKey', 'fieldKey', 'withinKey'].every(
          (key) => typeof spans[key] === 'string',
        ) &&
        counts(spans, ['maxRun', 'maxWork', 'maxTests']) &&
        // The rows of a merged cell are halved from `maxRun`.
        Number.isInteger(Math.log2(spans.maxRun)) &&
        (spans.shown === undefined ||
          (isObject(spans.shown) &&
            [
              'hiddenKey',
              'viewKey',
              'viewHiddenKey',
              'orderKey',
              'groupsKey',
              'childrenKey',
              'foldableKey',
              'showsKey',
              'foldedKey',
            ].every((key) => typeof spans.shown[key] === 'string' && spans.shown[key] !== '') &&
            declared(spans.shown.viewKey) &&
            declared(spans.shown.groupsKey) &&
            Array.isArray(spans.shown.everyColumnWhen) &&
            spans.shown.everyColumnWhen.every(
              (path) => names(path) && path.length > 0 && declared(path[0]),
            )))
      )
    )
      fail(
        'columnRules.spans must be { rowKey, columnKey, rulesKey, fieldKey, withinKey, maxRun, maxWork, maxTests } with a power of two as maxRun, and an optional shown: { hiddenKey, viewKey, viewHiddenKey, orderKey, groupsKey, childrenKey, foldableKey, showsKey, foldedKey, everyColumnWhen } that names properties with a schema',
      );
    if (
      charts !== undefined &&
      !(
        isObject(charts) &&
        Array.isArray(charts.lists) &&
        charts.lists.length > 0 &&
        charts.lists.every((path) => names(path) && path.length > 0 && declared(path[0])) &&
        typeof charts.generatedPrefix === 'string' &&
        charts.generatedPrefix !== '' &&
        counts(charts, ['maxMarks', 'defaultCategories', 'assumedPivotSeries'])
      )
    )
      fail(
        'columnRules.charts must be { lists, maxMarks, defaultCategories, assumedPivotSeries, generatedPrefix } where every list starts at a property that has a schema in the contract',
      );
  }
  for (const key of ['notes', 'nonActionEvents']) {
    const value = contract[key] ?? [];
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string'))
      fail(`${key} must be an array of strings`);
  }
}
