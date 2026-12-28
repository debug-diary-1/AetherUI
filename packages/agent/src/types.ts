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
 * is the one that applies. At most one variant may leave that key out of its properties; it
 * applies to a value that does not have the key, and it may itself be a `oneOf` over another
 * key. At most one variant may describe the key without a constant; it applies to a value that
 * has the key with any other value. A variant whose `type` is not `object` applies to values of
 * that JSON type (a text among objects).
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
  readonly exclusiveMinimum?: number;
  readonly items?: AgentUiValueSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly properties?: { readonly [name: string]: AgentUiValueSchema };
  readonly required?: readonly string[];
  /** An object must have all the keys of at least one of these entries. Nothing else goes in `anyOf`. */
  readonly anyOf?: readonly { readonly required: readonly string[] }[];
  /** `false` rejects keys that `properties` does not list; a schema checks their values. */
  readonly additionalProperties?: boolean | AgentUiValueSchema;
  readonly propertyNames?: {
    readonly maxLength?: number;
    readonly 'x-maxUnits'?: number;
    readonly 'x-ref'?: string;
    readonly 'x-generatedPrefixes'?: readonly string[];
    readonly 'x-generatedMaxLength'?: number;
  };
  /**
   * When the object has the key, these property schemas apply in place of the ones in
   * `properties` (each must accept no more than the one it replaces), and these keys are
   * required as well.
   */
  readonly dependentSchemas?: {
    readonly [key: string]: {
      readonly properties: { readonly [name: string]: AgentUiValueSchema };
      readonly required?: readonly string[];
    };
  };
  /**
   * One condition on the value of a property, with `then`: when the object has the property
   * and its value is one of `enum`, the property schemas of `then` apply in place of the ones
   * in `properties` (each must accept no more than the one it replaces), and the keys of
   * `then.required` are required as well.
   */
  readonly if?: {
    readonly properties: { readonly [name: string]: { readonly enum: readonly string[] } };
    readonly required: readonly string[];
  };
  readonly then?: {
    readonly properties: { readonly [name: string]: AgentUiValueSchema };
    readonly required?: readonly string[];
  };
  readonly maxProperties?: number;
  readonly oneOf?: readonly AgentUiValueSchema[];
  readonly discriminator?: { readonly propertyName: string };
  /** Maximum number of strings, numbers, booleans and nulls anywhere inside the value. */
  readonly 'x-maxValues'?: number;
  /** Maximum number of objects anywhere inside the value (the value itself is not counted). */
  readonly 'x-maxObjects'?: number;
  /** Maximum number of list items in the value and in every list inside it, added up. */
  readonly 'x-maxListItems'?: number;
  /** The string names a field: no dot-separated part may be `__proto__`, `constructor` or `prototype`. */
  readonly 'x-keyPath'?: boolean;
  /** The string is a decimal number such as `"12.5"`, `"1e3"` or `"1234567890123456789"`. */
  readonly 'x-numeric'?: boolean;
  /**
   * The string is a regular expression that compiles in unicode mode and can be matched in
   * bounded time. `'grid'`: it is also one `<ae-grid>` keeps for an editor. `'input'`: none
   * of its classes holds `&&` or `--`, which a browser reads as set operations in the pattern
   * of an input.
   */
  readonly 'x-safePattern'?: true | 'grid' | 'input';
  /**
   * The string is a formula of the grid's formula language: values, column references in
   * brackets, operators and a fixed list of functions, within the language's limits. What its
   * references name is a rule between columns (`columnRules`).
   */
  readonly 'x-formula'?: boolean;
  /** The string declares an id of this kind (for example `"column"`); ids of a kind are unique within a component. */
  readonly 'x-defines'?: string;
  /** The string (or, in `propertyNames`, each key) must be an id declared with `x-defines` of this kind. */
  readonly 'x-ref'?: string;
  /** The string must not start with any of these prefixes, which the component keeps for its own ids. */
  readonly 'x-reservedPrefixes'?: readonly string[];
  /**
   * With `x-ref`: an id that starts with one of these prefixes is one the component generates
   * itself (the columns of a grid's pivot), so it is not compared with the declared ids.
   */
  readonly 'x-generatedPrefixes'?: readonly string[];
  /** With `x-generatedPrefixes`: how long a generated id may be, in place of `maxLength`. */
  readonly 'x-generatedMaxLength'?: number;
  /**
   * The most UTF-16 code units the text may have, next to `maxLength`, which counts characters:
   * a character outside the Basic Multilingual Plane is one character and two units. For text a
   * component cuts by units (a grid column id), so that the text a document writes is the text
   * the component keeps. An id the component generates (`x-generatedPrefixes`) is not counted.
   */
  readonly 'x-maxUnits'?: number;
  /**
   * A list of objects that holds two lists in one: the items whose `property` is text that
   * starts with one of `prefixes`, and the others. Neither may hold more than `maxItems`.
   */
  readonly 'x-splitBy'?: {
    readonly property: string;
    readonly prefixes: readonly string[];
    readonly maxItems: number;
  };
  /** The string must be accepted by `Intl` as a language tag, a currency code or a time zone. */
  readonly 'x-intl'?: 'locale' | 'currency' | 'timeZone';
  /**
   * Keys the component has, or had, that a document may not write in this object, each with
   * the reason (it needs code in the page, or another key replaced it). Such a key is refused
   * as `unknown-property` like any key the schema does not list, and the issue gives the reason.
   */
  readonly 'x-refusedKeys'?: { readonly [key: string]: string };
  /**
   * Texts a document may not use here although the component knows them, each with the
   * reason: next to `enum`, values the list leaves out; next to `oneOf`, values of its
   * discriminator that no variant takes. Refused as `invalid-property`, with the reason.
   */
  readonly 'x-refusedValues'?: { readonly [value: string]: string };
  /**
   * Keys of one object that a document may not write together, each set with the reason. A
   * set applies when the object has every key in it and every key passes its test: `{}` any
   * value, `{ in }` one of these values, `{ not }` none of them. Refused as
   * `conflicting-properties` at the last key of the set.
   */
  readonly 'x-notTogether'?: readonly {
    readonly keys: {
      readonly [key: string]: {
        readonly in?: readonly (string | number | boolean | null)[];
        readonly not?: readonly (string | number | boolean | null)[];
      };
    };
    readonly reason: string;
  }[];
}

export interface AgentUiPropertyContract {
  name: string;
  attribute: string | null;
  type: string;
  /** When present, the value is checked against this schema instead of the `type` text. */
  schema?: AgentUiValueSchema;
  /**
   * `id`: the value becomes the element's DOM id. `idrefs`: the value is one or more ids,
   * separated by spaces, of elements in the same document. Both are rendered with the id prefix.
   */
  idRole?: 'id' | 'idrefs';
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
  /**
   * Property values the renderer assigns when a document leaves them out. For an object value,
   * the document's keys are merged over the default's.
   */
  defaults?: {
    readonly [name: string]: AgentUiJsonValue | { readonly [key: string]: AgentUiJsonValue };
  };
  /**
   * Properties the renderer assigns after all others, in this order, because the element reads
   * other properties when they are set. Every other property is assigned in catalog order, so
   * the order of the keys in a document never matters.
   */
  assignLast?: readonly string[];
  /**
   * What does nothing unless something else is set. `property` (with `key`, that key of it)
   * is the part in question; with `where`, it is a list and only an item with these values
   * counts. `needs` lists groups of paths (a property, then keys inside it): in one of the
   * groups every path must then be set, to something other than `false`, `null` or an empty
   * list. Refused as `invalid-property`.
   */
  requires?: readonly {
    readonly property: string;
    readonly key?: string;
    readonly where?: { readonly [key: string]: string | number | boolean };
    readonly needs: readonly (readonly (readonly string[])[])[];
    readonly reason: string;
  }[];
  /**
   * Properties that may not be set together: `property` (or, with `key`, `property` holding
   * that key) excludes each property named in `with`. `reason` says why, in place of the
   * default "the result would depend on their order".
   */
  conflicts?: readonly {
    readonly property: string;
    readonly key?: string;
    readonly with: readonly string[];
    readonly reason?: string;
  }[];
  /**
   * Properties of the element that only the host application may set, with the reason. A
   * document that sets one is rejected as `unknown-property`, and the issue gives the reason.
   */
  hostOnly?: { readonly [name: string]: string };
  /**
   * Values the renderer assigns to host-only properties of every element it builds from a
   * document, which the document therefore cannot change.
   */
  hostValues?: { readonly [name: string]: string | number | boolean };
  /**
   * Names that are not properties of the element but that a document may try as one (a name
   * of an earlier version, a method or an option of one), each with what to say. Refused as
   * `unknown-property`, and the issue gives the text. The names here and under `hostOnly`
   * mean the same wherever they are written, so a key of that name inside a property (an
   * option of a method written into `pagination`, say) is refused with the same text, unless
   * the object knows the key or has a reason of its own for it (`x-refusedKeys`).
   */
  notProperties?: { readonly [name: string]: string };
  /**
   * Text properties that are shorter when another property is set: `property` holds at most
   * `maxLength` characters in a document that also sets `when`.
   */
  textLimits?: readonly {
    readonly property: string;
    readonly when: string;
    readonly maxLength: number;
  }[];
  /** Rules between the columns of the component and its rows; see `AgentUiColumnRules`. */
  columnRules?: AgentUiColumnRules;
}

/**
 * Rules that hold between the columns a component is given and its rows, checked once every
 * property is well-formed. A column is an object with an `id` and an optional `field`
 * (default: the id) that names the key read from each row.
 */
export interface AgentUiColumnRules {
  /** The property that lists the columns. */
  readonly columns: string;
  /** Properties that hold rows: a list of row objects, or `{ columns: { field: [values] } }`. */
  readonly rows: readonly string[];
  /** Properties that hold lists of row objects under these keys, such as pinned rows. */
  /** Row objects elsewhere, by property and the keys of its lists. */
  readonly rowObjects?: { readonly [property: string]: readonly string[] };
  /**
   * Calculated columns: `key` holds a formula that names other columns in brackets. A formula
   * must be readable, name columns of the document, and not lead back to its own column. At
   * most `maxColumns` columns are calculated and at most `maxDepth` build on one another.
   * `maxWork` bounds the steps they cost over all rows of the document, and `maxRowWork` the
   * steps one row of one column may take, both by the component's own estimate of what a
   * formula costs (`formula-cost.ts`, the same file in the grid). A document that carries no
   * rows is measured for `assumedRows` rows whose text is `assumedTextLength` long.
   */
  readonly formulas?: {
    readonly key: string;
    readonly maxColumns: number;
    readonly maxDepth: number;
    readonly maxWork: number;
    readonly maxRowWork: number;
    readonly assumedRows: number;
    readonly assumedTextLength: number;
  };
  /**
   * Columns that draw an address read from the rows. A column whose `property` object has
   * `kind` reads the row field named by its `field` key (default: the column's own field), or
   * fills a `template` with row values. `link`: every such value resolves to http, https or
   * mailto, and a template writes its scheme out. `inline-image`: every such value is a
   * `data:image` URL, the column is not calculated and its field is not editable, so that
   * nothing a document says can make the page fetch an address.
   */
  readonly addresses?: readonly {
    readonly property: string;
    readonly kind: string;
    readonly field: string;
    readonly template?: string;
    readonly accepts: 'link' | 'inline-image';
  }[];
  /**
   * Properties that, when `true`, let rows into the component that the document did not write
   * (rows a user drops on it). An `inline-image` column is refused next to one: such a row
   * could carry the address of a remote image.
   */
  readonly outsideRows?: readonly string[];
  /**
   * Merged cells, bounded as the component bounds them. A column whose `rowKey` is set merges
   * its cells over rows: for every row the component compares one value for the column and
   * one for each field under `withinKey`, and tests every rule under `rulesKey` and the field
   * under `fieldKey` of every column that has `columnKey` (a number above 1 counts as one).
   * Those rules and fields number at most `maxTests`. One merged cell covers at most
   * `maxRun` rows, halved until that many rows times the values and tests of a row is at
   * most `maxWork`; a document is refused when its rows (`maxRun` when it carries none) are
   * more than one merged cell would cover, because the component would cut the cell.
   */
  readonly spans?: {
    readonly rowKey: string;
    readonly columnKey: string;
    readonly rulesKey: string;
    readonly fieldKey: string;
    readonly withinKey: string;
    readonly maxRun: number;
    readonly maxWork: number;
    readonly maxTests: number;
    /**
     * Which columns the component lays out, so that only those count. A view (`viewKey`) that
     * lists hidden columns (`viewHiddenKey`) decides alone which are hidden: a column the list
     * names is left out, and a column's own flag (`hiddenKey`) is not read, so a flagged column
     * the list leaves out counts. `hiddenKey` applies only when the view has no such list. A
     * column is also left out when a group of columns (`groupsKey`,
     * nested under `childrenKey`) that can be folded (`foldableKey`) is listed as folded by
     * the view (`foldedKey`) and does not keep the column (`showsKey`, or else its first
     * column in the view's order, `orderKey`). Where one of `everyColumnWhen` is set the
     * component lays out other columns, and every column counts. Without `shown` every column
     * counts.
     */
    readonly shown?: {
      readonly hiddenKey: string;
      readonly viewKey: string;
      readonly viewHiddenKey: string;
      readonly orderKey: string;
      readonly groupsKey: string;
      readonly childrenKey: string;
      readonly foldableKey: string;
      readonly showsKey: string;
      readonly foldedKey: string;
      readonly everyColumnWhen: readonly (readonly string[])[];
    };
  };
  /**
   * Charts, each an object in one of `lists` (a property, or a key of a property). A chart
   * draws one value per series and category: its `series` (for a chart with
   * `source: "pivot"` that names none, `assumedPivotSeries`) times its `maxCategories`
   * (`defaultCategories` when left out) is at most `maxMarks`. A `pie` or `donut` chart draws
   * one series, a time axis needs a date column as category, and a chart that filters by
   * its category needs one. The series of a chart of the rows are
   * columns of the document that hold numbers (or any column with
   * `aggregate: "count"`), and no column is listed twice. Ids that start with
   * `generatedPrefix` belong to charts with `source: "pivot"`, and those name no others.
   */
  readonly charts?: {
    readonly lists: readonly (readonly string[])[];
    readonly maxMarks: number;
    readonly defaultCategories: number;
    readonly assumedPivotSeries: number;
    readonly generatedPrefix: string;
  };
}

/**
 * Limits a host may tighten or relax. A value that is not a whole number of at least 1 (NaN,
 * Infinity, a negative number, text) is ignored and the default applies; values above the
 * ceiling are lowered to it.
 */
export interface AgentUiPolicy {
  /** Maximum component nesting, counting the root as 1. Default: 12. Ceiling: 64. */
  maxDepth?: number;
  /** Maximum rendered element and text nodes, including the root. Default: 100. Ceiling: 10,000. */
  maxNodes?: number;
  /** Maximum nesting within each JSON property value. Default: 32. Ceiling: 64. */
  maxPropertyDepth?: number;
  /**
   * Maximum number of strings, numbers, booleans and nulls in all property values of the
   * document together: the rows of every grid, the options of every list. Default: 250,000.
   * Ceiling: 5,000,000. A page draws what a document holds, so this bounds the work of one
   * render whatever the number of components.
   */
  maxValues?: number;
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
    | 'unsafe-pattern'
    | 'unknown-reference'
    | 'duplicate-id'
    | 'reserved-id'
    | 'conflicting-properties'
    | 'limit-exceeded';
  message: string;
}

export type AgentUiValidationResult =
  /** `document` is a frozen plain copy of the input, taken while it was checked. */
  | { ok: true; document: AgentUiDocument; nodeCount: number }
  | { ok: false; issues: AgentUiValidationIssue[] };

export interface AgentUiAction {
  actionId: string;
  componentId?: string;
  component: string;
  eventName: string;
  detail: unknown;
  /**
   * Present (`true`) when `detail` is a size-limited copy from which text was cut or entries
   * were left out. Read the complete detail from the element's own event when it matters.
   */
  detailTruncated?: true;
}

export interface AgentUiRenderOptions extends AgentUiPolicy {
  onAction?: (action: AgentUiAction) => void;
  /**
   * Put in front of every DOM id the document sets, so its ids cannot collide with the page's
   * or become global names on `window`. Default: `aeui-<n>-`, different for every render.
   * Letters, digits, `_` and `-`, starting with a letter, at most 64 characters; anything else
   * is ignored. An empty string turns the prefix off.
   */
  idPrefix?: string;
}

export interface AgentUiRenderResult {
  element: HTMLElement;
  /** The prefix of the DOM ids: the node with `id: "save"` is `#${idPrefix}save`. */
  idPrefix: string;
  /** The frozen copy of the document that was validated and rendered. */
  document: AgentUiDocument;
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
