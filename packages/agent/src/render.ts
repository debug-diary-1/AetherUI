import { componentCatalog } from './catalog.generated.js';
import { boundedEventDetail } from './event-detail.js';
import { isPlainObject } from './limits.js';
import { validateAgentUi } from './validate.js';
import type {
  AgentUiAction,
  AgentUiComponentContract,
  AgentUiNode,
  AgentUiRenderOptions,
  AgentUiRenderResult,
} from './types.js';
import { AgentUiValidationError } from './types.js';

export const AGENT_UI_ACTION_EVENT = 'aetherui-agent-action';

const ID_PREFIX = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
/** One counter for the page, so two bundled copies of this module never hand out the same prefix. */
const RENDER_COUNT = Symbol.for('@aetherui-kit/agent.renderCount');
function nextRender(): number {
  const shared = globalThis as { [RENDER_COUNT]?: unknown };
  const previous = shared[RENDER_COUNT];
  const next = (typeof previous === 'number' && Number.isSafeInteger(previous) ? previous : 0) + 1;
  shared[RENDER_COUNT] = next;
  return next;
}

const contracts = new Map(
  (componentCatalog as readonly AgentUiComponentContract[]).map((component) => [
    component.tagName,
    component,
  ]),
);

/** `tag event` pairs whose detail is reduced to bounded JSON before it reaches an action. */
const boundedDetailEvents = new Set(
  (componentCatalog as readonly AgentUiComponentContract[]).flatMap((component) =>
    component.events
      .filter((event) => event.detail === 'bounded-json')
      .map((event) => `${component.tagName} ${event.name}`),
  ),
);

/**
 * A copy of validated JSON data that an element may keep and change. The validated document is
 * frozen; an element (a grid with `editMode: "apply"`, say) gets data of its own.
 */
function ownCopy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ownCopy);
  if (!isPlainObject(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) copy[key] = ownCopy(value[key]);
  return copy;
}

/** The ids a document declares: node ids and id-typed properties. */
function declaredIds(node: AgentUiNode, ids = new Set<string>()): Set<string> {
  if (node.id) ids.add(node.id);
  for (const property of contracts.get(node.component)?.properties ?? []) {
    const value = property.idRole === 'id' ? node.props?.[property.name] : undefined;
    if (typeof value === 'string' && value) ids.add(value);
  }
  for (const child of node.children ?? []) {
    if (typeof child !== 'string') declaredIds(child, ids);
  }
  return ids;
}

/**
 * Validates a document and renders it into `container`, replacing what was there.
 *
 * The document is rendered from the frozen copy the validator took, never from the caller's
 * object. Property values are handed to elements as copies of their own, so an element that
 * changes its data changes neither the caller's object nor the validated copy.
 *
 * DOM ids are the document's ids with `idPrefix` in front, and id references between elements
 * of the document (`ariaLabelledBy`, `ariaControls`, a tab's id in `ae-tabs.value`) are
 * rewritten to match. Actions report the document's own ids.
 *
 * An element that throws while it is created or while it takes a property is reported like a
 * document that does not validate: an `AgentUiValidationError` with the path of the property,
 * and `container` keeps what it held.
 */
export function renderAgentUi(
  container: Element,
  input: unknown,
  options: AgentUiRenderOptions = {},
): AgentUiRenderResult {
  const validation = validateAgentUi(input, options);
  if (!validation.ok) throw new AgentUiValidationError(validation.issues);

  const { root } = validation.document;
  const requested = options.idPrefix;
  const idPrefix =
    requested === '' || (typeof requested === 'string' && ID_PREFIX.test(requested))
      ? requested
      : `aeui-${nextRender()}-`;
  const ids = declaredIds(root);
  const domId = (id: string): string => (ids.has(id) ? `${idPrefix}${id}` : id);
  const documentId = (value: unknown): unknown =>
    typeof value === 'string' && value.startsWith(idPrefix) && ids.has(value.slice(idPrefix.length))
      ? value.slice(idPrefix.length)
      : value;
  /** Ids an element reports at the top level of an event detail, as the document wrote them. */
  const withDocumentIds = (detail: unknown): unknown => {
    if (idPrefix === '' || ids.size === 0) return detail;
    if (!isPlainObject(detail)) return documentId(detail);
    const keys = Object.keys(detail);
    if (!keys.some((key) => documentId(detail[key]) !== detail[key])) return detail;
    const copy: Record<string, unknown> = {};
    for (const key of keys) copy[key] = documentId(detail[key]);
    return copy;
  };

  const disposers: Array<() => void> = [];
  /** Where the renderer is, for the issue of an element that throws. */
  let place = '$.root';
  const build = (node: AgentUiNode, path: string): HTMLElement => {
    place = path;
    const contract = contracts.get(node.component);
    const element = document.createElement(node.component);
    if (node.id) element.id = domId(node.id);
    if (node.slot) element.slot = node.slot;

    const props: Record<string, unknown> = {};
    for (const name of Object.keys(node.props ?? {})) props[name] = ownCopy(node.props?.[name]);
    for (const property of contract?.properties ?? []) {
      const value = props[property.name];
      if (!property.idRole || typeof value !== 'string') continue;
      props[property.name] =
        property.idRole === 'id' ? domId(value) : value.split(/(\s+)/).map(domId).join('');
      // An element that reflects its id only after an update would be invisible to
      // getElementById until then, and a sibling that looks it up now would miss it.
      if (property.idRole === 'id' && property.attribute) {
        element.setAttribute(property.attribute, props[property.name] as string);
      }
    }
    // Contract defaults apply where the document is silent; its keys win inside an object.
    for (const [name, fallback] of Object.entries(contract?.defaults ?? {})) {
      const given = props[name];
      if (given === undefined) props[name] = ownCopy(fallback);
      else if (isPlainObject(fallback) && isPlainObject(given)) {
        props[name] = { ...fallback, ...given };
      }
    }
    // Catalog order, then the properties that depend on others: never the document's key order.
    const last = contract?.assignLast ?? [];
    const order = [
      ...(contract?.properties ?? []).map((property) => property.name),
      ...last,
    ].filter((name, index, names) =>
      last.includes(name) ? names.lastIndexOf(name) === index : true,
    );
    for (const name of order) {
      if (!Object.hasOwn(props, name)) continue;
      place = `${path}.props.${name}`;
      (element as unknown as Record<string, unknown>)[name] = props[name];
    }
    // What the contract decides for a document: host-only properties it cannot set.
    for (const [name, value] of Object.entries(contract?.hostValues ?? {})) {
      (element as unknown as Record<string, unknown>)[name] = value;
    }
    place = path;

    for (const [eventName, actionId] of Object.entries(node.actions ?? {})) {
      const bounded = boundedDetailEvents.has(`${node.component} ${eventName}`);
      const listener = (event: Event): void => {
        if (event.composedPath()[0] !== element) return;
        const raw = event instanceof CustomEvent ? event.detail : undefined;
        const copy = bounded ? boundedEventDetail(raw) : undefined;
        const action: AgentUiAction = {
          actionId,
          componentId: node.id,
          component: node.component,
          eventName,
          detail: withDocumentIds(copy ? copy.detail : raw),
          ...(copy?.truncated ? { detailTruncated: true as const } : {}),
        };
        options.onAction?.(action);
        container.dispatchEvent(
          new CustomEvent<AgentUiAction>(AGENT_UI_ACTION_EVENT, {
            detail: action,
            bubbles: true,
            composed: true,
          }),
        );
      };
      element.addEventListener(eventName, listener);
      disposers.push(() => element.removeEventListener(eventName, listener));
    }

    (node.children ?? []).forEach((child, index) => {
      element.append(
        typeof child === 'string'
          ? document.createTextNode(child)
          : build(child, `${path}.children[${index}]`),
      );
      place = path;
    });
    return element;
  };

  let element: HTMLElement;
  try {
    element = build(root, '$.root');
  } catch (error) {
    // The last resort: validation passed, and an element still refused what it was given.
    disposers.forEach((dispose) => dispose());
    const reason = error instanceof Error ? error.message : String(error);
    throw new AgentUiValidationError([
      {
        path: place,
        code: place.includes('.props.') ? 'invalid-property' : 'invalid-node',
        message: `The element could not be rendered: ${reason.slice(0, 200)}`,
      },
    ]);
  }
  container.replaceChildren(element);

  return {
    element,
    idPrefix,
    document: validation.document,
    nodeCount: validation.nodeCount,
    dispose(): void {
      disposers.forEach((dispose) => dispose());
      element.remove();
    },
  };
}
