export type AgentUiJsonValue =
  | string
  | number
  | boolean
  | null
  | AgentUiJsonValue[]
  | { [key: string]: AgentUiJsonValue };

export interface AgentUiNode {
  component: string;
  id?: string;
  slot?: string;
  props?: Record<string, AgentUiJsonValue>;
  children?: Array<AgentUiNode | string>;
  actions?: Record<string, string>;
}

export interface AgentUiDocument {
  version: '1';
  root: AgentUiNode;
}

export type AgentUiSchemaType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null'
  | 'array'
  | 'object';

/**
 * Shape and limits of one JSON value: the subset of JSON Schema the validator interprets.
 * Keywords apply only to values of the matching type, as in JSON Schema. `oneOf` is always
 * discriminated: the variant whose `discriminator.propertyName` constant equals the value's
 * is the one that applies.
 */
export interface AgentUiValueSchema {
  readonly description?: string;
  readonly type?: AgentUiSchemaType | readonly AgentUiSchemaType[];
  readonly enum?: readonly (string | number | boolean | null)[];
  readonly const?: string | number | boolean | null;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly items?: AgentUiValueSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly properties?: { readonly [name: string]: AgentUiValueSchema };
  readonly required?: readonly string[];
  /** `false` rejects keys that `properties` does not list; a schema checks their values. */
  readonly additionalProperties?: boolean | AgentUiValueSchema;
  readonly propertyNames?: { readonly maxLength?: number };
  readonly maxProperties?: number;
  readonly oneOf?: readonly AgentUiValueSchema[];
  readonly discriminator?: { readonly propertyName: string };
  /** Maximum number of strings, numbers, booleans and nulls anywhere inside the value. */
  readonly 'x-maxValues'?: number;
  /** The string names a field: no dot-separated part may be `__proto__`, `constructor` or `prototype`. */
  readonly 'x-keyPath'?: boolean;
}

export interface AgentUiPropertyContract {
  name: string;
  attribute: string | null;
  type: string;
  /** When present, the value is checked against this schema instead of the `type` text. */
  schema?: AgentUiValueSchema;
}

export interface AgentUiEventContract {
  name: string;
  type: string;
  /** `bounded-json`: the event detail is reduced to size-limited JSON data before it reaches an action. */
  detail?: 'bounded-json';
}

export interface AgentUiComponentContract {
  tagName: string;
  properties: readonly AgentUiPropertyContract[];
  /** Events a document may map to an action identifier. */
  events: readonly AgentUiEventContract[];
}

export interface AgentUiPolicy {
  /** Maximum component nesting, counting the root as 1. Default: 12. */
  maxDepth?: number;
  /** Maximum rendered element and text nodes, including the root. Default: 100. */
  maxNodes?: number;
  /** Maximum nesting within each JSON property value. Default: 32. */
  maxPropertyDepth?: number;
  allowedComponents?: readonly string[];
  allowedUrlProtocols?: readonly string[];
}

export interface AgentUiValidationIssue {
  path: string;
  code:
    | 'invalid-document'
    | 'invalid-node'
    | 'unknown-component'
    | 'unknown-property'
    | 'invalid-property'
    | 'unknown-event'
    | 'invalid-action'
    | 'unsafe-url'
    | 'unsafe-key'
    | 'limit-exceeded';
  message: string;
}

export type AgentUiValidationResult =
  | { ok: true; document: AgentUiDocument; nodeCount: number }
  | { ok: false; issues: AgentUiValidationIssue[] };

export interface AgentUiAction {
  actionId: string;
  componentId?: string;
  component: string;
  eventName: string;
  detail: unknown;
}

export interface AgentUiRenderOptions extends AgentUiPolicy {
  onAction?: (action: AgentUiAction) => void;
}

export interface AgentUiRenderResult {
  element: HTMLElement;
  /** Number of element and text nodes created from the document (excludes shadow DOM). */
  nodeCount: number;
  dispose(): void;
}

export class AgentUiValidationError extends Error {
  constructor(readonly issues: AgentUiValidationIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n'));
    this.name = 'AgentUiValidationError';
  }
}
