import { componentCatalog } from './catalog.generated.js';
import { scanJsonText } from './json-text.js';
import {
  characterCount,
  hasAtMost,
  isPlainObject,
  LIMITS,
  segment,
  shown,
  UNSAFE_KEYS,
} from './limits.js';
import type {
  AgentUiComponentContract,
  AgentUiDocument,
  AgentUiJsonValue,
  AgentUiNode,
  AgentUiPolicy,
  AgentUiPropertyContract,
  AgentUiValidationIssue,
  AgentUiValidationResult,
} from './types.js';
import { checkColumnRules } from './column-rules.js';
import { checkNames, checkValueAgainstSchema, createNameRegistry } from './value-schema.js';

const DEFAULT_MAX_DEPTH = 12;
const DEFAULT_MAX_NODES = 100;
const DEFAULT_MAX_PROPERTY_DEPTH = 32;
/** `string[]`, `number[]` or `boolean[]`: a list whose items the type text names. */
const PRIMITIVE_LIST = /^\(?\s*(string|number|boolean)\s*\)?\[\]$/;
const DEFAULT_URL_PROTOCOLS = ['https:', 'http:', 'mailto:', 'tel:'];
const URL_PROPERTY = /^(?:href|src|action|formAction)$/i;
const DOCUMENT_FIELDS = new Set(['version', 'root']);
const NODE_FIELDS = new Set(['component', 'id', 'slot', 'props', 'actions', 'children']);
/** An element id: usable in a selector without escaping, and never a JavaScript identifier with the render prefix in front. */
const ID = /^[A-Za-z][A-Za-z0-9_-]*$/;

type Code = AgentUiValidationIssue['code'];

const catalogByTag = new Map<string, AgentUiComponentContract>(
  componentCatalog.map((component) => [component.tagName, component]),
);

type JsonKind = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'null';

function jsonKind(value: AgentUiJsonValue): JsonKind {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value as Exclude<JsonKind, 'array' | 'null'>;
}

function expectedJsonKinds(contractType: string): Set<JsonKind> | undefined {
  if (/\b(?:any|unknown|AgentUiJsonValue)\b/.test(contractType)) return undefined;

  const kinds = new Set<JsonKind>();
  for (const rawPart of contractType.split('|')) {
    const part = rawPart.trim();
    if (/\[\]$|^(?:Readonly)?Array\s*</.test(part) || /^readonly\s+\[|^\[/.test(part)) {
      kinds.add('array');
    } else if (/^string$|^`|^['"]/.test(part)) {
      kinds.add('string');
    } else if (/^number$/.test(part)) {
      kinds.add('number');
    } else if (/^boolean$|^(?:true|false)$/.test(part)) {
      kinds.add('boolean');
    } else if (/^null$/.test(part)) {
      kinds.add('null');
    } else if (/^(?:object|Record\s*<|\{)/.test(part)) {
      kinds.add('object');
    }
  }
  return kinds.size > 0 ? kinds : undefined;
}

function expectedLiteralValues(contractType: string): AgentUiJsonValue[] | undefined {
  const normalized = contractType.trim().replace(/^\((.*)\)$/, '$1');
  const parts = normalized
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  const values: AgentUiJsonValue[] = [];
  for (const part of parts) {
    if (/^(['"]).*\1$/.test(part)) {
      values.push(part.slice(1, -1));
    } else if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(part)) {
      values.push(Number(part));
    } else if (part === 'true' || part === 'false') {
      values.push(part === 'true');
    } else if (part === 'null') {
      values.push(null);
    } else {
      return undefined;
    }
  }
  return values;
}

/**
 * The kinds an item of a list may have, when every list the type text names is a list of
 * text, numbers or booleans (`string[]`). Undefined for lists of anything else.
 */
function expectedItemKinds(contractType: string): Set<JsonKind> | undefined {
  const kinds = new Set<JsonKind>();
  for (const rawPart of contractType.split('|')) {
    const part = rawPart.trim();
    const match = PRIMITIVE_LIST.exec(part);
    if (match) kinds.add(match[1] as JsonKind);
    else if (/\[\]$|^(?:Readonly)?Array\s*<|^readonly\s+\[|^\[/.test(part)) return undefined;
  }
  return kinds.size > 0 ? kinds : undefined;
}

function matchesPropertyType(value: AgentUiJsonValue, contractType: string): boolean {
  if (/\b(?:any|unknown|AgentUiJsonValue)\b/.test(contractType)) return true;
  const expectedKinds = expectedJsonKinds(contractType);
  if (!expectedKinds || !expectedKinds.has(jsonKind(value))) return false;
  if (Array.isArray(value)) {
    const itemKinds = expectedItemKinds(contractType);
    if (itemKinds && !value.every((item) => itemKinds.has(jsonKind(item)))) return false;
  }
  const expectedValues = expectedLiteralValues(contractType);
  return !expectedValues || expectedValues.some((expected) => Object.is(expected, value));
}

function isSafeUrl(value: string, protocols: readonly string[]): boolean {
  if (value.includes('\\') || /^[\\/]{2}/.test(value)) return false;
  const base = new URL('https://aetherui.invalid/');
  try {
    const parsed = new URL(value, base);
    const hasExplicitScheme = /^[a-z][a-z\d+.-]*:/i.test(value);
    return hasExplicitScheme ? protocols.includes(parsed.protocol) : parsed.origin === base.origin;
  } catch {
    return false;
  }
}

/** A whole number of at least 1, lowered to the ceiling; anything else is the default. */
function limit(value: unknown, fallback: number, ceiling: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? Math.min(value, ceiling)
    : fallback;
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const length = Math.min(value.length, LIMITS.maxObjectKeys);
  const list: string[] = [];
  for (let index = 0; index < length; index += 1) {
    const item: unknown = value[index];
    if (typeof item === 'string') list.push(item);
  }
  return list;
}

/** Thrown to leave the traversal once the issue limit is reached. */
const HALT = Symbol('halt');

/** One map per contract; the contracts are the entries of the generated catalog. */
const WITHHELD = new WeakMap<object, { readonly [name: string]: string } | undefined>();

/**
 * The names a contract explains for the whole element (`notProperties`, `hostOnly`), for an
 * object inside a property that does not know such a key: an option of a method written into
 * `pagination` is refused with the same reason as at the top of the element.
 */
function withheldKeys(contract: {
  readonly hostOnly?: { readonly [name: string]: string };
  readonly notProperties?: { readonly [name: string]: string };
}): { readonly [name: string]: string } | undefined {
  if (WITHHELD.has(contract)) return WITHHELD.get(contract);
  const names: Record<string, string> = Object.create(null);
  let any = false;
  for (const reasons of [contract.hostOnly, contract.notProperties]) {
    for (const name of Object.keys(reasons ?? {})) {
      names[name] = (reasons as { readonly [name: string]: string })[name];
      any = true;
    }
  }
  const result = any ? names : undefined;
  WITHHELD.set(contract, result);
  return result;
}

function validate(input: unknown, policy: AgentUiPolicy): AgentUiValidationResult {
  const issues: AgentUiValidationIssue[] = [];
  const maxDepth = limit(policy.maxDepth, DEFAULT_MAX_DEPTH, LIMITS.maxDepthCeiling);
  const maxNodes = limit(policy.maxNodes, DEFAULT_MAX_NODES, LIMITS.maxNodesCeiling);
  const maxPropertyDepth = limit(
    policy.maxPropertyDepth,
    DEFAULT_MAX_PROPERTY_DEPTH,
    LIMITS.maxPropertyDepthCeiling,
  );
  // An allow-list that is not a list allows nothing.
  const allowed = policy.allowedComponents;
  const allowedComponents =
    allowed === undefined || allowed === null ? undefined : new Set(stringList(allowed) ?? []);
  const allowedUrlProtocols = stringList(policy.allowedUrlProtocols) ?? DEFAULT_URL_PROTOCOLS;
  const maxValues = limit(policy.maxValues, LIMITS.maxValues, LIMITS.maxValuesCeiling);
  const ids = new Set<string>();
  /** Strings, numbers, booleans and nulls the properties of the document may still hold. */
  const values = { remaining: maxValues };
  let nodeCount = 0;
  let textLength = 0;

  const report = (path: string, code: Code, message: string): void => {
    issues.push({ path, code, message });
    if (issues.length >= LIMITS.maxIssues) throw HALT;
  };

  /** Counts text against the per-string and per-document limits. False when it does not fit. */
  const takeText = (text: string, path: string, most: number = LIMITS.maxTextLength): boolean => {
    if (!hasAtMost(text, most)) {
      report(
        path,
        'limit-exceeded',
        most === LIMITS.maxTextLength
          ? `Text must be at most ${most} characters.`
          : `A key must be at most ${most} characters long.`,
      );
      return false;
    }
    textLength += characterCount(text);
    if (textLength > LIMITS.maxTotalTextLength) {
      report(
        path,
        'limit-exceeded',
        `The text of a document must be at most ${LIMITS.maxTotalTextLength} characters in all.`,
      );
      throw HALT;
    }
    return true;
  };

  /** Ends validation when the properties of the document hold more values than it may. */
  const checkValueTotal = (path: string): void => {
    if (values.remaining >= 0) return;
    report(
      path,
      'limit-exceeded',
      `The properties of a document must hold at most ${maxValues} values in all.`,
    );
    throw HALT;
  };

  /** A name of at most 200 characters; reports and returns false otherwise. */
  const takeName = (value: string, path: string, what: string): boolean => {
    if (hasAtMost(value, LIMITS.maxNameLength)) return true;
    report(
      path,
      'limit-exceeded',
      `${what} must be at most ${LIMITS.maxNameLength} characters long.`,
    );
    return false;
  };

  /** Checks an element id (a node's `id` or an id-typed property) and records it. */
  const takeId = (value: string, path: string, code: Code): void => {
    if (!takeName(value, path, 'An id')) return;
    if (!ID.test(value)) {
      report(
        path,
        code,
        'An id must start with a letter and contain only letters, digits, "_" and "-".',
      );
    } else if (ids.has(value)) {
      report(
        path,
        'duplicate-id',
        `The id ${shown(value)} is used more than once in the document.`,
      );
    } else {
      ids.add(value);
    }
  };

  /** The keys of an object, or null (reported) when there are too many to look at. */
  const keysOf = (value: object, path: string): string[] | null => {
    const keys = Object.keys(value);
    if (keys.length <= LIMITS.maxObjectKeys) return keys;
    report(path, 'limit-exceeded', `Object must have at most ${LIMITS.maxObjectKeys} keys.`);
    return null;
  };

  /**
   * Copies the value of a property that has no schema: JSON data only, every property read once,
   * within the depth, size and text limits. Returns `undefined` (reported) when it is not usable.
   */
  const copyJson = (input: unknown, path: string): AgentUiJsonValue | undefined => {
    let remaining = LIMITS.maxPropertyValues;
    const ancestors = new Set<object>();
    const fail = (at: string, code: Code, message: string): undefined => {
      report(at, code, message);
      return undefined;
    };
    const copy = (value: unknown, at: string, depth: number): AgentUiJsonValue | undefined => {
      if (depth > maxPropertyDepth) {
        return fail(path, 'limit-exceeded', `Property value exceeds depth ${maxPropertyDepth}.`);
      }
      // The property's own value is not counted: a list of 10,000 items holds 10,000 values.
      if (depth > 0) remaining -= 1;
      if (remaining < 0) {
        return fail(
          path,
          'limit-exceeded',
          `Property value must contain at most ${LIMITS.maxPropertyValues} values.`,
        );
      }
      const leaf =
        value === null ||
        typeof value === 'boolean' ||
        typeof value === 'string' ||
        (typeof value === 'number' && Number.isFinite(value));
      if (leaf) {
        values.remaining -= 1;
        checkValueTotal(path);
      }
      if (value === null || typeof value === 'boolean') return value;
      if (typeof value === 'string') return takeText(value, at) ? value : undefined;
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      const list = Array.isArray(value);
      if (!list && !isPlainObject(value)) {
        return fail(path, 'invalid-node', 'Property value must be JSON.');
      }
      const container = value as object;
      if (ancestors.has(container)) {
        return fail(path, 'invalid-node', 'Property value must be JSON.');
      }
      ancestors.add(container);
      let result: AgentUiJsonValue | undefined;
      if (list) {
        const items = container as unknown[];
        const length = items.length;
        if (length > LIMITS.maxListItems) {
          result = fail(
            at,
            'limit-exceeded',
            `List must have at most ${LIMITS.maxListItems} items.`,
          );
        } else {
          const out: AgentUiJsonValue[] = [];
          for (let index = 0; index < length; index += 1) {
            const item = copy(items[index], `${at}[${index}]`, depth + 1);
            if (item === undefined) break;
            out.push(item);
          }
          if (out.length === length) result = Object.freeze(out) as AgentUiJsonValue[];
        }
      } else {
        const keys = keysOf(container, at);
        if (keys) {
          const out: Record<string, AgentUiJsonValue> = {};
          let complete = true;
          for (const key of keys) {
            if (UNSAFE_KEYS.has(key)) {
              fail(segment(at, key), 'unsafe-key', `The key "${key}" is not allowed.`);
              complete = false;
              break;
            }
            // A key is text a model wrote, like any value: bounded, and part of the budget.
            if (!takeText(key, segment(at, key), LIMITS.maxNameLength)) {
              complete = false;
              break;
            }
            const item = copy(
              (container as Record<string, unknown>)[key],
              segment(at, key),
              depth + 1,
            );
            if (item === undefined) {
              complete = false;
              break;
            }
            out[key] = item;
          }
          if (complete) result = Object.freeze(out);
        }
      }
      ancestors.delete(container);
      return result;
    };
    return copy(input, path, 0);
  };

  const visitProps = (
    input: unknown,
    path: string,
    contract: AgentUiComponentContract,
  ): Record<string, AgentUiJsonValue> | undefined => {
    if (!isPlainObject(input)) {
      report(path, 'invalid-node', 'props must be an object.');
      return undefined;
    }
    const names = keysOf(input, path);
    if (!names) return undefined;

    const properties = new Map<string, AgentUiPropertyContract>(
      contract.properties.map((property) => [property.name, property] as const),
    );
    const registry = createNameRegistry();
    const issuesBeforeProps = issues.length;
    const props: Record<string, AgentUiJsonValue> = {};
    for (const name of names) {
      const propertyPath = segment(path, name);
      const property = properties.get(name);
      if (!property) {
        const reason = Object.hasOwn(contract.hostOnly ?? {}, name)
          ? contract.hostOnly?.[name]
          : undefined;
        const hint = Object.hasOwn(contract.notProperties ?? {}, name)
          ? ` ${contract.notProperties?.[name]}`
          : '';
        report(
          propertyPath,
          'unknown-property',
          reason === undefined
            ? `Property ${shown(name)} is not exposed by ${contract.tagName}.${hint}`
            : `Property ${shown(name)} of ${contract.tagName} can only be set by the host application, not by a document. ${reason}`,
        );
        continue;
      }
      let value: unknown;
      const before = issues.length;
      try {
        // The only read of this property: everything below works on the copy.
        const raw = input[name];
        value = property.schema
          ? checkValueAgainstSchema(
              raw,
              property.schema,
              propertyPath,
              issues,
              registry,
              LIMITS.maxIssues,
              values,
              withheldKeys(contract),
            )
          : copyJson(raw, propertyPath);
      } catch (error) {
        if (error === HALT) throw error;
        report(propertyPath, 'invalid-property', 'Property value could not be read.');
        continue;
      }
      if (issues.length >= LIMITS.maxIssues) throw HALT;
      checkValueTotal(propertyPath);
      if (issues.length > before || value === undefined) continue;

      if (!property.schema && !matchesPropertyType(value as AgentUiJsonValue, property.type)) {
        report(
          propertyPath,
          'invalid-property',
          `Property "${name}" must match catalog type ${property.type}.`,
        );
        continue;
      }
      if (typeof value === 'string') {
        if (URL_PROPERTY.test(name) && !isSafeUrl(value, allowedUrlProtocols)) {
          report(propertyPath, 'unsafe-url', `URL protocol is not allowed.`);
        }
        if (property.idRole === 'id') takeId(value, propertyPath, 'invalid-property');
        else if (property.idRole === 'idrefs') takeName(value, propertyPath, 'An id reference');
      }
      props[name] = value as AgentUiJsonValue;
    }

    const given = new Set(names);
    for (const { property, when, maxLength } of contract.textLimits ?? []) {
      const text = props[property];
      if (given.has(when) && typeof text === 'string' && !hasAtMost(text, maxLength)) {
        report(
          segment(path, property),
          'limit-exceeded',
          `"${property}" must be at most ${maxLength} characters long in a document that sets "${when}".`,
        );
      }
    }
    for (const conflict of contract.conflicts ?? []) {
      const holder = props[conflict.property];
      const applies =
        given.has(conflict.property) &&
        (conflict.key === undefined ||
          (isPlainObject(holder) && Object.hasOwn(holder, conflict.key)));
      if (!applies) continue;
      const other = conflict.key ? `${conflict.property}.${conflict.key}` : conflict.property;
      for (const name of conflict.with) {
        if (!given.has(name)) continue;
        report(
          segment(path, name),
          'conflicting-properties',
          `"${name}" cannot be set together with "${other}": ${conflict.reason ?? 'the result would depend on their order'}. Set one of them.`,
        );
      }
    }

    for (const rule of contract.requires ?? []) {
      const holder = props[rule.property];
      if (!given.has(rule.property)) continue;
      if (rule.key !== undefined && !(isPlainObject(holder) && Object.hasOwn(holder, rule.key)))
        continue;
      const value: unknown =
        rule.key === undefined ? holder : (holder as Record<string, unknown>)[rule.key];
      const name = rule.key === undefined ? rule.property : `${rule.property}.${rule.key}`;
      let at =
        rule.key === undefined
          ? segment(path, rule.property)
          : segment(segment(path, rule.property), rule.key);
      if (rule.where) {
        const where = Object.entries(rule.where);
        const index = Array.isArray(value)
          ? value.findIndex(
              (item: unknown) =>
                isPlainObject(item) &&
                where.every(([key, wanted]) => Object.hasOwn(item, key) && item[key] === wanted),
            )
          : -1;
        if (index < 0) continue;
        at = segment(`${at}[${index}]`, where[0][0]);
      }
      // `props` holds the checked copies. A property that was given and refused is not in
      // it: that is reported already, and is not reported a second time as missing.
      const isSet = ([first, ...rest]: readonly string[]): boolean => {
        if (!given.has(first)) return false;
        if (!Object.hasOwn(props, first)) return true;
        let needed: unknown = props[first];
        for (const part of rest) {
          needed = isPlainObject(needed) && Object.hasOwn(needed, part) ? needed[part] : undefined;
        }
        return (
          needed !== undefined &&
          needed !== false &&
          needed !== null &&
          !(Array.isArray(needed) && needed.length === 0)
        );
      };
      if (rule.needs.some((group) => group.every(isSet))) continue;
      const needs = rule.needs
        .map((group) => group.map((parts) => `"${parts.join('.')}"`).join(' and '))
        .join(', or ');
      const what = rule.where
        ? `${Object.entries(rule.where)
            .map(([key, wanted]) => `${key}: ${JSON.stringify(wanted)}`)
            .join(', ')} in "${name}"`
        : `"${name}"`;
      report(at, 'invalid-property', `${what} needs ${needs} to be set: ${rule.reason}`);
    }

    // Ids are compared across properties once each property is well-formed on its own.
    if (issues.length === issuesBeforeProps) {
      checkNames(registry, issues, LIMITS.maxIssues);
      if (issues.length >= LIMITS.maxIssues) throw HALT;
    }
    // And so are the columns with one another and with the rows.
    if (issues.length === issuesBeforeProps && contract.columnRules) {
      checkColumnRules(props, contract.columnRules, path, (place, code, message) => {
        if (issues.length < LIMITS.maxIssues) report(place, code, message);
      });
      if (issues.length >= LIMITS.maxIssues) throw HALT;
    }
    return Object.freeze(props);
  };

  const visitActions = (
    input: unknown,
    path: string,
    contract: AgentUiComponentContract,
  ): Record<string, string> | undefined => {
    if (!isPlainObject(input)) {
      report(path, 'invalid-action', 'actions must be an object.');
      return undefined;
    }
    const names = keysOf(input, path);
    if (!names) return undefined;
    const events = new Set(contract.events.map((event) => event.name));
    const actions: Record<string, string> = {};
    for (const eventName of names) {
      const actionPath = segment(path, eventName);
      if (!events.has(eventName)) {
        report(
          actionPath,
          'unknown-event',
          `Event ${shown(eventName)} cannot be mapped to an action on ${contract.tagName}.`,
        );
        continue;
      }
      const actionId: unknown = input[eventName];
      if (typeof actionId !== 'string' || actionId.length === 0) {
        report(actionPath, 'invalid-action', 'Action identifiers must be non-empty strings.');
      } else if (takeName(actionId, actionPath, 'An action identifier')) {
        actions[eventName] = actionId;
      }
    }
    return Object.freeze(actions);
  };

  const visit = (
    candidate: unknown,
    path: string,
    depth: number,
  ): AgentUiNode | string | undefined => {
    nodeCount += 1;
    if (nodeCount > maxNodes) {
      report(path, 'limit-exceeded', `Document exceeds ${maxNodes} nodes.`);
      throw HALT;
    }
    // maxDepth measures component nesting; text leaves share their parent's depth.
    if (typeof candidate === 'string') return takeText(candidate, path) ? candidate : undefined;
    if (!isPlainObject(candidate)) {
      report(path, 'invalid-node', 'Expected a node with a component name.');
      return undefined;
    }
    // Each field of the node is read once, here; a getter cannot answer differently later.
    const component: unknown = candidate.component;
    if (typeof component !== 'string') {
      report(path, 'invalid-node', 'Expected a node with a component name.');
      return undefined;
    }
    if (depth > maxDepth) {
      report(path, 'limit-exceeded', `Document exceeds depth ${maxDepth}.`);
      return undefined;
    }

    const fields = keysOf(candidate, path);
    if (!fields) return undefined;
    for (const name of fields) {
      if (!NODE_FIELDS.has(name)) {
        report(segment(path, name), 'invalid-node', `Unknown field ${shown(name)}.`);
      }
    }

    const contract = catalogByTag.get(component);
    if (!contract || (allowedComponents && !allowedComponents.has(component))) {
      report(
        `${path}.component`,
        'unknown-component',
        `Component ${shown(component)} is not allowed.`,
      );
      return undefined;
    }

    const node: AgentUiNode = { component };

    const id: unknown = candidate.id;
    if (id !== undefined) {
      if (typeof id !== 'string') report(`${path}.id`, 'invalid-node', 'id must be a string.');
      else {
        takeId(id, `${path}.id`, 'invalid-node');
        node.id = id;
      }
    }
    const slot: unknown = candidate.slot;
    if (slot !== undefined) {
      if (typeof slot !== 'string') {
        report(`${path}.slot`, 'invalid-node', 'slot must be a string.');
      } else if (takeName(slot, `${path}.slot`, 'A slot name')) {
        node.slot = slot;
      }
    }

    const props: unknown = candidate.props;
    if (props !== undefined) {
      const copy = visitProps(props, `${path}.props`, contract);
      if (copy) {
        node.props = copy;
        const idProperty = contract.properties.find((property) => property.idRole === 'id');
        if (node.id !== undefined && idProperty && Object.hasOwn(copy, idProperty.name)) {
          report(
            `${path}.props.${idProperty.name}`,
            'conflicting-properties',
            `"props.${idProperty.name}" cannot be set together with the node's "id". Set one of them.`,
          );
        }
      }
    }

    const actions: unknown = candidate.actions;
    if (actions !== undefined) {
      const copy = visitActions(actions, `${path}.actions`, contract);
      if (copy) node.actions = copy;
    }

    const children: unknown = candidate.children;
    if (children !== undefined) {
      if (!Array.isArray(children)) {
        report(`${path}.children`, 'invalid-node', 'children must be an array.');
      } else {
        const length = children.length;
        const copies: Array<AgentUiNode | string> = [];
        for (let index = 0; index < length; index += 1) {
          const child = visit(children[index], `${path}.children[${index}]`, depth + 1);
          if (child !== undefined) copies.push(child);
        }
        node.children = Object.freeze(copies) as Array<AgentUiNode | string>;
      }
    }
    return Object.freeze(node);
  };

  let root: AgentUiNode | string | undefined;
  try {
    const version: unknown = isPlainObject(input) ? input.version : undefined;
    const rootInput: unknown = isPlainObject(input) ? input.root : undefined;
    if (!isPlainObject(input) || version !== '1' || !isPlainObject(rootInput)) {
      return {
        ok: false,
        issues: [
          {
            path: '$',
            code: 'invalid-document',
            message: 'Expected an object with version "1" and a root node.',
          },
        ],
      };
    }
    const fields = keysOf(input, '$');
    for (const name of fields ?? []) {
      if (!DOCUMENT_FIELDS.has(name)) {
        report(segment('$', name), 'invalid-document', `Unknown field ${shown(name)}.`);
      }
    }
    root = visit(rootInput, '$.root', 1);
  } catch (error) {
    // HALT: the issue limit, the node limit or the text budget ended the traversal.
    if (error !== HALT) {
      issues.push({
        path: '$',
        code: 'invalid-document',
        message: 'The document could not be read: reading one of its properties failed.',
      });
    }
  }
  if (issues.length > 0 || typeof root !== 'object') return { ok: false, issues };
  const document: AgentUiDocument = Object.freeze({ version: '1', root });
  return { ok: true, document, nodeCount };
}

/**
 * Checks a document against the component catalog and the policy.
 *
 * The input may be a live object. Each of its properties is read once, into a frozen plain copy
 * that is checked as it is taken and returned as `document`, so what a getter or proxy answers
 * later does not matter, and the caller's object is never kept. The function does not throw:
 * a property that cannot be read is an issue.
 *
 * Work is bounded: at most 1,000 keys per object are looked at, at most 100 issues are
 * reported, and lists and text over their limits are refused by length. The one cost that
 * cannot be bounded for a live object is listing the keys of an object that has millions of
 * them; when the document arrives as text, `validateAgentUiJson` refuses that before parsing.
 */
export function validateAgentUi(
  input: unknown,
  policy: AgentUiPolicy = {},
): AgentUiValidationResult {
  try {
    return validate(input, isPlainObject(policy) ? policy : {});
  } catch {
    return {
      ok: false,
      issues: [
        {
          path: '$',
          code: 'invalid-document',
          message: 'The document or the policy could not be read.',
        },
      ],
    };
  }
}

/**
 * Checks a document that arrives as JSON text, the usual form of model output.
 *
 * The text is scanned before it is parsed, in one pass that stops at the first object with more
 * than 1,000 keys or nesting deeper than 200, so hostile text is refused without building it.
 */
export function validateAgentUiJson(
  text: unknown,
  policy: AgentUiPolicy = {},
): AgentUiValidationResult {
  const invalid = (code: Code, message: string): AgentUiValidationResult => ({
    ok: false,
    issues: [{ path: '$', code, message }],
  });
  if (typeof text !== 'string') return invalid('invalid-document', 'Expected JSON text.');
  const scan = scanJsonText(text, {
    maxDepth: LIMITS.maxJsonTextDepth,
    maxKeys: LIMITS.maxObjectKeys,
  });
  if (!scan.ok) {
    return invalid(
      'limit-exceeded',
      scan.reason === 'too-deep'
        ? `JSON text is nested deeper than ${LIMITS.maxJsonTextDepth} levels (character ${scan.offset}).`
        : `JSON text has an object with more than ${LIMITS.maxObjectKeys} keys (character ${scan.offset}).`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return invalid('invalid-document', 'Text is not valid JSON.');
  }
  return validateAgentUi(parsed, policy);
}
