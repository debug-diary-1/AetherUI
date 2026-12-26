import { componentCatalog } from './catalog.generated.js';
import { boundedEventDetail } from './event-detail.js';
import { validateAgentUi } from './validate.js';
import type {
  AgentUiAction,
  AgentUiComponentContract,
  AgentUiDocument,
  AgentUiNode,
  AgentUiRenderOptions,
  AgentUiRenderResult,
} from './types.js';
import { AgentUiValidationError } from './types.js';

export const AGENT_UI_ACTION_EVENT = 'aetherui-agent-action';

const contracts = new Map(
  (componentCatalog as readonly AgentUiComponentContract[]).map((component) => [
    component.tagName,
    component,
  ]),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `tag event` pairs whose detail is reduced to bounded JSON before it reaches an action. */
const boundedDetailEvents = new Set(
  (componentCatalog as readonly AgentUiComponentContract[]).flatMap((component) =>
    component.events
      .filter((event) => event.detail === 'bounded-json')
      .map((event) => `${component.tagName} ${event.name}`),
  ),
);

export function renderAgentUi(
  container: Element,
  input: unknown,
  options: AgentUiRenderOptions = {},
): AgentUiRenderResult {
  const validation = validateAgentUi(input, options);
  if (!validation.ok) throw new AgentUiValidationError(validation.issues);

  const disposers: Array<() => void> = [];
  const build = (node: AgentUiNode): HTMLElement => {
    const element = document.createElement(node.component);
    if (node.id) element.id = node.id;
    if (node.slot) element.slot = node.slot;

    const props: Record<string, unknown> = { ...node.props };
    // Contract defaults apply where the document is silent; its keys win inside an object.
    for (const [name, fallback] of Object.entries(contracts.get(node.component)?.defaults ?? {})) {
      const given = props[name];
      if (given === undefined) props[name] = fallback;
      else if (isPlainObject(fallback) && isPlainObject(given)) {
        props[name] = { ...fallback, ...given };
      }
    }
    for (const [name, value] of Object.entries(props)) {
      (element as unknown as Record<string, unknown>)[name] = value;
    }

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
          detail: copy ? copy.detail : raw,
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

    for (const child of node.children ?? []) {
      element.append(typeof child === 'string' ? document.createTextNode(child) : build(child));
    }
    return element;
  };

  const element = build((validation.document as AgentUiDocument).root);
  container.replaceChildren(element);

  return {
    element,
    nodeCount: validation.nodeCount,
    dispose(): void {
      disposers.forEach((dispose) => dispose());
      element.remove();
    },
  };
}
