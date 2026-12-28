#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkAgentContract } from './agent-contract-rules.mjs';
import { validatorOnlyRules } from './agent-validator-only-rules.mjs';
import {
  collectTypeAliases,
  compareText,
  isLiteralPublicEvent,
  resolveTypeAlias,
} from './artifact-helpers.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');

/**
 * Packages whose custom elements join the agent catalog. `agentContract` is an optional
 * hand-written module that declares what a model-written document may set on the package's
 * elements: property schemas, limits, guidance and an example (see `packages/grid/agent-contract.mjs`).
 */
const sources = [
  {
    package: '@aetherui-kit/core',
    directory: 'packages/core',
    agentContract: 'packages/core/agent-contract.mjs',
  },
  {
    package: '@aetherui-kit/grid',
    directory: 'packages/grid',
    register: "import '@aetherui-kit/grid/define'",
    agentContract: 'packages/grid/agent-contract.mjs',
  },
];

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const readManifest = (source) => {
  const path = resolve(root, source.directory, 'custom-elements.json');
  if (!existsSync(path)) {
    console.error(
      `Missing ${relative(root, path)}. Run pnpm --filter ${source.package} analyze first.`,
    );
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
};

const loadContracts = async (source) => {
  if (!source.agentContract) return new Map();
  const module = await import(pathToFileURL(resolve(root, source.agentContract)).href);
  const contracts = [module.default].flat();
  for (const contract of contracts) checkAgentContract(contract, source.agentContract);
  return new Map(contracts.map((contract) => [contract.tagName, contract]));
};

const collectComponents = async (source) => {
  const manifest = readManifest(source);
  const typeAliases = collectTypeAliases(resolve(root, source.directory, 'src'));
  const contracts = await loadContracts(source);

  const publicProperties = (declaration, modulePath, contract) => {
    const schemas = contract?.properties ?? {};
    const properties = (declaration.members ?? [])
      .filter(
        (member) =>
          member.kind === 'field' &&
          !member.static &&
          !member.readonly &&
          member.privacy !== 'private' &&
          member.privacy !== 'protected' &&
          !member.name.startsWith('_') &&
          // A host-only property stays out of the contract, with or without an attribute.
          !Object.hasOwn(contract?.hostOnly ?? {}, member.name) &&
          // Property-only fields often hold functions or live objects. They join the
          // contract only when the package declares a schema for their JSON value.
          (typeof member.attribute === 'string' || Object.hasOwn(schemas, member.name)),
      )
      .map((member) => ({
        name: member.name,
        attribute: member.attribute ?? null,
        type: resolveTypeAlias(member.type?.text ?? 'unknown', typeAliases, new Set(), modulePath),
        default: member.default ?? null,
        description: clean(member.description),
        ...(Object.hasOwn(schemas, member.name) ? { schema: schemas[member.name] } : {}),
      }));
    for (const hostProperty of contract?.hostProperties ?? []) {
      properties.push({ default: null, ...hostProperty });
    }
    const names = new Set(properties.map((property) => property.name));
    for (const name of Object.keys(schemas)) {
      if (!names.has(name)) {
        throw new Error(
          `${source.agentContract}: "${name}" is not a public writable property of <${contract.tagName}>.`,
        );
      }
    }
    // A host-only property is a real field of the element that stays out of the contract.
    const fields = new Set(
      (declaration.members ?? [])
        .filter((member) => member.kind === 'field' && !member.static && !member.readonly)
        .map((member) => member.name),
    );
    for (const name of Object.keys(contract?.hostOnly ?? {})) {
      if (!fields.has(name) || names.has(name)) {
        throw new Error(
          `${source.agentContract}: hostOnly "${name}" must be a writable property of <${contract.tagName}> that documents cannot set.`,
        );
      }
    }
    // A name that is refused with a reason although the element has no such property.
    for (const name of Object.keys(contract?.notProperties ?? {})) {
      if (fields.has(name) || names.has(name)) {
        throw new Error(
          `${source.agentContract}: notProperties "${name}" is a property of <${contract.tagName}>; list it under properties or hostOnly.`,
        );
      }
    }
    return properties.sort((a, b) => compareText(a.name, b.name));
  };

  const components = manifest.modules.flatMap((module) =>
    (module.declarations ?? [])
      .filter((declaration) => declaration.kind === 'class' && declaration.tagName)
      .map((declaration) => {
        const contract = contracts.get(declaration.tagName);
        const nonActionEvents = new Set(contract?.nonActionEvents ?? []);
        return {
          tagName: declaration.tagName,
          package: source.package,
          className: declaration.name,
          module: module.path,
          description: clean(declaration.description),
          properties: publicProperties(
            declaration,
            resolve(root, source.directory, module.path),
            contract,
          ),
          events: (declaration.events ?? [])
            .filter(isLiteralPublicEvent)
            .map((event) => ({
              name: event.name,
              type: event.type?.text ?? 'CustomEvent<unknown>',
              description: clean(event.description),
              ...(nonActionEvents.has(event.name) ? { action: false } : {}),
            }))
            .sort((a, b) => compareText(a.name, b.name)),
          slots: (declaration.slots ?? [])
            .map((slot) => ({ name: slot.name ?? '', description: clean(slot.description) }))
            .sort((a, b) => compareText(a.name, b.name)),
          cssParts: (declaration.cssParts ?? [])
            .map((part) => ({ name: part.name, description: clean(part.description) }))
            .sort((a, b) => compareText(a.name, b.name)),
          cssProperties: (declaration.cssProperties ?? [])
            .map((property) => ({ name: property.name, description: clean(property.description) }))
            .sort((a, b) => compareText(a.name, b.name)),
          ...(contract
            ? {
                agent: {
                  register: source.register ?? null,
                  eventDetail: contract.eventDetail ?? null,
                  defaults: contract.defaults ?? {},
                  conflicts: contract.conflicts ?? [],
                  requires: contract.requires ?? [],
                  hostOnly: contract.hostOnly ?? {},
                  hostValues: contract.hostValues ?? {},
                  notProperties: contract.notProperties ?? {},
                  assignLast: contract.assignLast ?? [],
                  textLimits: contract.textLimits ?? [],
                  columnRules: contract.columnRules ?? null,
                  limits: contract.limits ?? {},
                  notes: contract.notes ?? [],
                  example: contract.example ?? null,
                },
              }
            : {}),
        };
      }),
  );

  for (const tagName of contracts.keys()) {
    if (!components.some((component) => component.tagName === tagName)) {
      throw new Error(
        `${source.agentContract}: <${tagName}> is not in the ${source.package} manifest.`,
      );
    }
  }
  return components;
};

const byTagName = (a, b) => compareText(a.tagName, b.tagName);
const componentsBySource = [];
for (const source of sources) componentsBySource.push(await collectComponents(source));
const components = componentsBySource.flat().sort(byTagName);

const manifestOf = (source) => `${source.directory}/custom-elements.json`;
const catalogOf = (catalogSources, catalogComponents) => ({
  schemaVersion: '1.1.0',
  source: manifestOf(catalogSources[0]),
  sources: catalogSources.map(manifestOf),
  components: catalogComponents,
});
/** Shipped inside `@aetherui-kit/core`: the elements of that package only. */
const coreCatalog = catalogOf([sources[0]], [...componentsBySource[0]].sort(byTagName));
/** Shipped with the agent, MCP and docs packages: every element a document may use. */
const catalog = catalogOf(sources, components);

/**
 * Limits every document shares, whatever its components. `packages/agent/src/limits.ts` holds
 * the same numbers for the validator; `scripts/agent-artifacts.test.mjs` compares the two.
 */
const documentLimits = {
  maxNameLength: 200,
  maxTextLength: 20_000,
  maxTotalTextLength: 200_000,
  maxObjectKeys: 1000,
  maxListItems: 10_000,
  maxPropertyValues: 100_000,
  maxValues: 250_000,
};
const ID_PATTERN = '^[A-Za-z][A-Za-z0-9_-]*$';

/**
 * Properties whose value is an element id (`id`) or refers to element ids (`idrefs`). The
 * renderer puts its id prefix in front of both, so a document's ids stay its own.
 */
const idReferences = { 'ae-tabs': ['value'] };
const ARIA_IDREFS =
  /^aria(?:Controls|Labelled[Bb]y|Described[Bb]y|Owns|Details|Flow[Tt]o|Active[Dd]escendant|Error[Mm]essage)$/;
const idRoleOf = (tagName, { name, type }) => {
  if (!/\bstring\b/.test(type)) return undefined;
  if (name === 'id') return 'id';
  if (ARIA_IDREFS.test(name) || idReferences[tagName]?.includes(name)) return 'idrefs';
  return undefined;
};

const jsonValueRef = { $ref: '#/$defs/jsonValue' };
const boundedText = { type: 'string', maxLength: documentLimits.maxTextLength };
/** An object inside a property that has no schema: bounded keys, none of them a prototype key. */
const jsonObject = {
  type: 'object',
  maxProperties: documentLimits.maxObjectKeys,
  propertyNames: {
    maxLength: documentLimits.maxNameLength,
    not: { enum: ['__proto__', 'constructor', 'prototype'] },
  },
  additionalProperties: jsonValueRef,
};
/**
 * A JSON Schema for a property that has only catalog type text, accepting what the validator's
 * type check accepts: literal unions as `enum`, otherwise the kinds of value the text names.
 */
const schemaOfTypeText = (type) => {
  if (/\b(?:any|unknown|AgentUiJsonValue)\b/.test(type)) return jsonValueRef;
  const parts = type
    .trim()
    .replace(/^\((.*)\)$/, '$1')
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  const literal = (part) => {
    if (/^(['"]).*\1$/.test(part)) return [part.slice(1, -1)];
    if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(part)) return [Number(part)];
    if (part === 'true' || part === 'false') return [part === 'true'];
    if (part === 'null') return [null];
    return undefined;
  };
  const literals = parts.map(literal);
  if (literals.every(Boolean)) return { enum: literals.flat() };
  const kinds = [];
  const add = (schema) => {
    if (!kinds.some((kind) => JSON.stringify(kind) === JSON.stringify(schema))) kinds.push(schema);
  };
  for (const part of parts) {
    if (/\[\]$|^(?:Readonly)?Array\s*</.test(part) || /^readonly\s+\[|^\[/.test(part)) {
      // `string[]`, `number[]` and `boolean[]` name the kind of their items; other lists do not.
      const item = /^\(?\s*(string|number|boolean)\s*\)?\[\]$/.exec(part)?.[1];
      const items = item === 'string' ? boundedText : item ? { type: item } : jsonValueRef;
      add({ type: 'array', maxItems: documentLimits.maxListItems, items });
    } else if (/^string$|^`|^['"]/.test(part)) add(boundedText);
    else if (/^number$/.test(part)) add({ type: 'number' });
    else if (/^boolean$|^(?:true|false)$/.test(part)) add({ type: 'boolean' });
    else if (/^null$/.test(part)) add({ type: 'null' });
    else if (/^(?:object|Record\s*<|\{)/.test(part)) add(jsonObject);
  }
  // Type text the validator cannot read matches no value.
  if (kinds.length === 0) return { not: {} };
  return kinds.length === 1 ? kinds[0] : { anyOf: kinds };
};

const escapeRegExp = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];
/** A dot-separated field name with a part that reaches a prototype ("x-keyPath"). */
const UNSAFE_KEY_PATH = `(?:^|\\.)(?:${UNSAFE_KEYS.join('|')})(?:\\.|$)`;
/** A decimal number as text ("x-numeric"), as the validator reads it. */
const NUMERIC_TEXT = '^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$';
/**
 * A contract schema as published: what its "x-" keywords mean is also written in standard JSON
 * Schema wherever that is possible, so another validator refuses the same values. Reserved id
 * prefixes and unsafe field names become a `not`/`pattern`, numeric text a `pattern`, and an
 * object that takes keys of the document's choosing refuses prototype keys and more than 1,000 keys.
 */
const published = (schema) => {
  if (Array.isArray(schema)) return schema.map(published);
  if (schema === null || typeof schema !== 'object') return schema;
  const copy = Object.fromEntries(
    Object.entries(schema).map(([key, value]) =>
      // Lists of names and literal values are not schemas.
      key === 'enum' || key === 'const' || key === 'required' || key.startsWith('x-')
        ? [key, value]
        : [key, published(value)],
    ),
  );
  const refused = [];
  const prefixes = schema['x-reservedPrefixes'];
  // `pattern` alone holds for anything that is not text, so the refusal names the type too.
  if (prefixes) {
    refused.push({ type: 'string', pattern: `^(?:${prefixes.map(escapeRegExp).join('|')})` });
  }
  if (schema['x-keyPath']) refused.push({ type: 'string', pattern: UNSAFE_KEY_PATH });
  // Keys of one object that may not be written together: the object is none of these.
  for (const { keys } of schema['x-notTogether'] ?? []) {
    refused.push({
      type: 'object',
      required: Object.keys(keys),
      properties: Object.fromEntries(
        Object.entries(keys).map(([key, test]) => [
          key,
          test.in ? { enum: test.in } : test.not ? { not: { enum: test.not } } : {},
        ]),
      ),
    });
  }
  if (refused.length > 0) copy.not = refused.length === 1 ? refused[0] : { anyOf: refused };
  if (schema['x-numeric']) copy.pattern = NUMERIC_TEXT;
  const generated = schema['x-generatedPrefixes'];
  const startsWith = (list) => `^(?:${list.map(escapeRegExp).join('|')})`;
  if (generated && schema['x-generatedMaxLength'] !== undefined) {
    // An id the component generates may be longer than one the document declares.
    delete copy.maxLength;
    copy.anyOf = [
      { maxLength: schema.maxLength },
      { pattern: startsWith(generated), maxLength: schema['x-generatedMaxLength'] },
    ];
  }
  const split = schema['x-splitBy'];
  if (split) {
    // Two lists in one: at most `maxItems` items of each side.
    const side = (name) => ({
      contains: {
        type: 'object',
        required: [split.property],
        properties: { [split.property]: name },
      },
      minContains: 0,
      maxContains: split.maxItems,
    });
    const pattern = startsWith(split.prefixes);
    copy.allOf = [side({ type: 'string', pattern }), side({ type: 'string', not: { pattern } })];
  }
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false) {
    copy.maxProperties = Math.min(
      schema.maxProperties ?? documentLimits.maxObjectKeys,
      documentLimits.maxObjectKeys,
    );
    copy.propertyNames = { ...copy.propertyNames, not: { enum: UNSAFE_KEYS } };
  }
  return copy;
};

const actionId = { type: 'string', minLength: 1, maxLength: documentLimits.maxNameLength };
const elementId = {
  type: 'string',
  minLength: 1,
  maxLength: documentLimits.maxNameLength,
  pattern: ID_PATTERN,
};
const idReference = { type: 'string', maxLength: documentLimits.maxNameLength };
/** What a document may put in `props` and `actions` of each component: nothing else passes. */
const componentSchemas = components.map(({ tagName, properties, events, agent }) => {
  const conflicts = (agent?.conflicts ?? []).flatMap(({ property, key, with: others }) =>
    others.map((other) => ({
      required: [property, other],
      // Only an object can have the key: a property that is `true` conflicts with nothing.
      ...(key ? { properties: { [property]: { type: 'object', required: [key] } } } : {}),
    })),
  );
  // What does nothing unless something else is set: the document is without the part in
  // question, or has one of the things it needs (set to something other than false or null).
  const at = ([first, ...rest], schema) => ({
    required: [first],
    properties: { [first]: rest.length > 0 ? { type: 'object', ...at(rest, schema) } : schema },
  });
  const set = { not: { anyOf: [{ enum: [false, null] }, { type: 'array', maxItems: 0 }] } };
  const requires = (agent?.requires ?? []).map(({ property, key, where, needs }) => ({
    anyOf: [
      {
        not: at(
          key ? [property, key] : [property],
          where
            ? {
                type: 'array',
                contains: {
                  type: 'object',
                  required: Object.keys(where),
                  properties: Object.fromEntries(
                    Object.entries(where).map(([name, value]) => [name, { const: value }]),
                  ),
                },
              }
            : {},
        ),
      },
      ...needs.map((group) =>
        group.length === 1 ? at(group[0], set) : { allOf: group.map((path) => at(path, set)) },
      ),
    ],
  }));
  return {
    tagName,
    idProperty: properties.find((property) => idRoleOf(tagName, property) === 'id')?.name,
    props: {
      description: `Properties a document may set on <${tagName}>.`,
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        properties.map((property) => {
          const role = idRoleOf(tagName, property);
          if (property.schema) return [property.name, published(property.schema)];
          const schema = schemaOfTypeText(property.type);
          // An id or a reference to ids is text like any other, with the limits of an id.
          const text = role === 'id' ? elementId : role === 'idrefs' ? idReference : boundedText;
          const narrowed = (entry) => (entry === boundedText ? text : entry);
          return [
            property.name,
            schema.anyOf ? { anyOf: schema.anyOf.map(narrowed) } : narrowed(schema),
          ];
        }),
      ),
      ...(conflicts.length > 0 ? { not: { anyOf: conflicts } } : {}),
      // Text that is shorter in a document that also sets another property.
      ...(agent?.textLimits?.length ? { 'x-textLimits': agent.textLimits } : {}),
      ...(agent?.textLimits?.length || requires.length > 0
        ? {
            allOf: [
              ...(agent.textLimits ?? []).map(({ property, when, maxLength }) => ({
                if: { required: [when] },
                then: { properties: { [property]: { maxLength } } },
              })),
              ...requires,
            ],
          }
        : {}),
    },
    actions: {
      description: `Events of <${tagName}> a document may map to an action identifier.`,
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        events.filter((event) => event.action !== false).map((event) => [event.name, actionId]),
      ),
    },
  };
});

const agentUiSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://debug-diary-1.github.io/AetherUI/docs/agent-ui.schema.json',
  title: 'AetherUI Agent Document',
  description:
    'A constrained, validated document for rendering AetherUI custom elements. Lengths are counted in characters as JSON Schema counts them (Unicode code points). Keywords that start with "x-" are read as annotations by a standard validator; where standard JSON Schema can say the same, it is said as well ("x-reservedPrefixes" and "x-keyPath" as a "not"/"pattern", "x-numeric" as a "pattern"). A document this file accepts is refused by validateAgentUi and the MCP server only for a reason listed under "x-validatorOnly"; a document this file refuses is never accepted by them.',
  // The rules of validateAgentUi that this file cannot express, each with an id.
  'x-validatorOnly': validatorOnlyRules.map(({ id, rule }) => ({ id, rule })),
  type: 'object',
  additionalProperties: false,
  required: ['version', 'root'],
  properties: {
    version: { const: '1' },
    root: { $ref: '#/$defs/node' },
  },
  $defs: {
    jsonValue: {
      anyOf: [
        boundedText,
        { type: 'number' },
        { type: 'boolean' },
        { type: 'null' },
        { type: 'array', maxItems: documentLimits.maxListItems, items: jsonValueRef },
        jsonObject,
      ],
    },
    node: {
      type: 'object',
      additionalProperties: false,
      required: ['component'],
      properties: {
        component: { enum: components.map((component) => component.tagName) },
        id: elementId,
        slot: { type: 'string', maxLength: documentLimits.maxNameLength },
        props: { type: 'object' },
        actions: { type: 'object' },
        children: {
          type: 'array',
          items: { anyOf: [boundedText, { $ref: '#/$defs/node' }] },
        },
      },
      // The properties and events of each component; a component not listed here is not allowed.
      allOf: componentSchemas.map(({ tagName, idProperty }) => ({
        if: { required: ['component'], properties: { component: { const: tagName } } },
        then: {
          properties: {
            props: { $ref: `#/$defs/${tagName}.props` },
            actions: { $ref: `#/$defs/${tagName}.actions` },
          },
          // An element has one id: the node's `id` or the id property, not both.
          ...(idProperty
            ? {
                not: {
                  required: ['id', 'props'],
                  properties: { props: { required: [idProperty] } },
                },
              }
            : {}),
        },
      })),
    },
    ...Object.fromEntries(
      componentSchemas.flatMap(({ tagName, props, actions }) => [
        [`${tagName}.props`, props],
        [`${tagName}.actions`, actions],
      ]),
    ),
  },
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const compactContracts = components.map(({ tagName, properties, events, agent }) => ({
  tagName,
  properties: properties.map((property) => {
    const { name, attribute, type, schema } = property;
    const idRole = idRoleOf(tagName, property);
    return {
      name,
      attribute,
      type,
      ...(schema ? { schema } : {}),
      ...(idRole ? { idRole } : {}),
    };
  }),
  // Events a document may map to an action identifier.
  events: events
    .filter((event) => event.action !== false)
    .map(({ name, type }) => ({
      name,
      type,
      ...(agent?.eventDetail ? { detail: agent.eventDetail } : {}),
    })),
  ...(agent && Object.keys(agent.defaults).length > 0 ? { defaults: agent.defaults } : {}),
  ...(agent && agent.conflicts.length > 0 ? { conflicts: agent.conflicts } : {}),
  ...(agent && agent.requires.length > 0 ? { requires: agent.requires } : {}),
  ...(agent && agent.assignLast.length > 0 ? { assignLast: agent.assignLast } : {}),
  ...(agent && Object.keys(agent.hostOnly).length > 0 ? { hostOnly: agent.hostOnly } : {}),
  ...(agent && Object.keys(agent.hostValues).length > 0 ? { hostValues: agent.hostValues } : {}),
  ...(agent && Object.keys(agent.notProperties).length > 0
    ? { notProperties: agent.notProperties }
    : {}),
  ...(agent && agent.textLimits.length > 0 ? { textLimits: agent.textLimits } : {}),
  ...(agent?.columnRules ? { columnRules: agent.columnRules } : {}),
}));
const generatedTypeScript = `/* AUTO-GENERATED by scripts/generate-agent-artifacts.mjs. */
import type { AgentUiComponentContract } from './types.js';

export const componentCatalog = ${JSON.stringify(compactContracts, null, 2)} as const satisfies readonly AgentUiComponentContract[];
`;

const componentGuide = components.map(({ tagName, description, slots, agent }) => ({
  tagName,
  description,
  slots: slots.map(({ name, description }) => ({ name, description })),
  notes: agent?.notes ?? [],
}));
const generatedWebMcpTypeScript = `/* AUTO-GENERATED by scripts/generate-agent-artifacts.mjs. */

export const agentUiSchema = ${JSON.stringify(agentUiSchema, null, 2)} as const;

export const componentGuide = ${JSON.stringify(componentGuide, null, 2)} as const;
`;

const renderList = (items, render) =>
  items.length ? items.map(render).join('\n') : '- None documented';
const renderAgentNotes = ({ agent }) =>
  agent
    ? `
In agent documents (\`@aetherui-kit/agent\`):
${renderList(agent.notes, (note) => `- ${note}`)}
${
  agent.example
    ? `
Example agent document:

\`\`\`json
${JSON.stringify(agent.example, null, 2)}
\`\`\`
`
    : ''
}`
    : '';
const renderComponent = (component) => `## \`<${component.tagName}>\`

${component.description || `${component.className} custom element.`}

Package: \`${component.package}\`

Properties:
${renderList(component.properties, (property) => `- \`${property.name}\` (${property.type}${property.default ? `, default ${property.default}` : ''}): ${property.description || 'No description.'}`)}

Events:
${renderList(component.events, (event) => `- \`${event.name}\` (${event.type}): ${event.description || 'No description.'}`)}

Slots:
${renderList(component.slots, (slot) => `- \`${slot.name || 'default'}\`: ${slot.description || 'No description.'}`)}

CSS parts:
${renderList(component.cssParts, (part) => `- \`${part.name}\`: ${part.description || 'No description.'}`)}
${renderAgentNotes(component)}`;

const count = (value) => value.toLocaleString('en-US');
/** One llms.txt rule per element that lives outside @aetherui-kit/core. */
const packageRules = components
  .filter((component) => component.package !== sources[0].package)
  .map((component) => {
    const register = component.agent?.register;
    const limits = component.agent?.limits ?? {};
    const inline =
      limits.maxColumns && limits.maxInlineRows && limits.maxCells
        ? ` In model-generated documents it takes at most ${count(limits.maxColumns)} columns, ${count(limits.maxInlineRows)} inline rows and ${count(limits.maxCells)} cell values; llms-full.txt lists every limit.`
        : '';
    return `- \`<${component.tagName}>\` comes from ${component.package}${register ? `; register it with \`${register}\`` : ''}.${inline}`;
  });

/** The ranges met most often, read from the catalog so that the text follows the contract. */
const rangeOf = (tagName, name) =>
  components
    .find((component) => component.tagName === tagName)
    ?.properties.find((property) => property.name === name)?.schema;
const siblingRange = rangeOf('ae-pagination', 'siblingCount');
const durationRange = rangeOf('ae-toast', 'duration');
const numericRule =
  siblingRange && durationRange
    ? `\`siblingCount\` of \`<ae-pagination>\` is ${siblingRange.minimum} to ${siblingRange.maximum} (the element draws at most ${2 * siblingRange.maximum + 5} page buttons and gaps), and \`duration\` of \`<ae-toast>\` at most ${count(durationRange.maximum)} ms; llms-full.txt lists every range.`
    : 'llms-full.txt lists every range.';

const llms = `# AetherUI

> Headless, accessible custom elements built with Lit. Register elements explicitly, import one token theme, and use the documented properties and custom events.

## Canonical resources

- component-catalog.json — machine-readable element interfaces
- agent-ui.schema.json — constrained runtime-generated UI document
- llms-full.txt — complete property, event, slot, and CSS-part reference
- getting-started/installation/ — installation and registration
- getting-started/integrations/react/ — React 19 JSX typing

## Rules

- Import from @aetherui-kit/core or a documented subpath and call the matching define function once.
- Import @aetherui-kit/tokens/light.css or @aetherui-kit/tokens/dark.css once.
- Listen for documented ae-* CustomEvents; read payloads from event.detail.
- Treat accessibility and keyboard behavior as part of each element's interface.
- For model-generated interfaces, emit the JSON schema and validate it with @aetherui-kit/agent before rendering.
- In a model-generated document, an \`id\`, a \`slot\`, an action identifier and a key inside a JSON property have at most ${count(documentLimits.maxNameLength)} characters; a text child or text property at most ${count(documentLimits.maxTextLength)} characters; all node text together at most ${count(documentLimits.maxTotalTextLength)} characters; an object at most ${count(documentLimits.maxObjectKeys)} keys. Lengths count characters as JSON Schema does (Unicode code points: an emoji is one character). Properties with a schema of their own (the data of \`<ae-grid>\`, option lists) have their own limits, and all property values of a document together hold at most ${count(documentLimits.maxValues)} strings, numbers, booleans and nulls unless the host raises \`maxValues\`.
- An \`id\` starts with a letter, continues with letters, digits, \`_\` or \`-\`, and is unique within the document. The renderer puts a prefix in front of it in the page, and rewrites id references between elements of the document to match.
- Set only the properties and events the catalog lists for a component; anything else is rejected, by the validator and by the JSON schema alone.
- A numeric property has a range in the schema (\`minimum\`, \`maximum\`, \`integer\` for a count); a number outside it is rejected. ${numericRule}
${packageRules.join('\n')}${packageRules.length ? '\n' : ''}`;

const validatorOnlyText = `# Rules only the validator checks

A document that agent-ui.schema.json accepts is refused by \`validateAgentUi\` and the MCP server only for one of these reasons; the schema file lists them under \`x-validatorOnly\`.

${validatorOnlyRules.map(({ id, rule }) => `- \`${id}\`: ${rule}`).join('\n')}
`;
const llmsFull = `${llms}\n${validatorOnlyText}\n# Complete component catalog\n\n${components.map(renderComponent).join('\n')}`;

const artifacts = new Map([
  ['packages/core/component-catalog.json', json(coreCatalog)],
  ['packages/docs/public/component-catalog.json', json(catalog)],
  ['packages/agent/component-catalog.json', json(catalog)],
  ['packages/mcp/component-catalog.json', json(catalog)],
  ['packages/docs/public/agent-ui.schema.json', json(agentUiSchema)],
  ['packages/agent/agent-ui.schema.json', json(agentUiSchema)],
  ['packages/mcp/agent-ui.schema.json', json(agentUiSchema)],
  ['packages/agent/src/catalog.generated.ts', generatedTypeScript],
  ['packages/agent/src/webmcp.generated.ts', generatedWebMcpTypeScript],
  ['packages/docs/public/llms.txt', llms],
  ['packages/docs/public/llms-full.txt', llmsFull],
]);

let stale = false;
for (const [path, content] of artifacts) {
  const absolutePath = resolve(root, path);
  if (checkOnly) {
    let current = '';
    try {
      current = readFileSync(absolutePath, 'utf8');
    } catch {
      // Missing is stale.
    }
    if (current !== content) {
      console.error(`Stale generated artifact: ${relative(root, absolutePath)}`);
      stale = true;
    }
  } else {
    writeFileSync(absolutePath, content);
    console.log(`Wrote ${relative(root, absolutePath)}`);
  }
}

if (stale) {
  console.error('Run pnpm generate:agent-artifacts.');
  process.exit(1);
}
