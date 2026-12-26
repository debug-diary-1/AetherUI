/**
 * Fixed limits of an agent document, the same for every component. Limits of structured
 * properties (a grid's columns, rows and cells) come from the component's schema instead.
 */
export const LIMITS = {
  // Every length below is in characters as JSON Schema counts them: Unicode code points.
  /** Characters in a node `id`, a `slot`, an action identifier or an id-typed property. */
  maxNameLength: 200,
  /** Characters in one text child, or in one string of a property that has no schema. */
  maxTextLength: 20_000,
  /** Characters in all text children and all strings of properties without a schema. */
  maxTotalTextLength: 200_000,
  /** Keys in any one object: the document, a node, `props`, `actions`, an object in a value. */
  maxObjectKeys: 1000,
  /** Items in any one list of a property that has no schema. */
  maxListItems: 10_000,
  /**
   * Values inside one property that has no schema: every list item and object field, and
   * what those hold in turn. The property's own value is not counted, so a list of 10,000
   * strings fits.
   */
  maxPropertyValues: 100_000,
  /**
   * Strings, numbers, booleans and nulls in all property values of a document together,
   * unless the policy sets `maxValues`. One grid may inline 100,000 cells.
   */
  maxValues: 250_000,
  /** Issues reported for one document; validation stops there. */
  maxIssues: 100,
  /** Ceilings for the policy options: larger, non-finite or non-numeric values are clamped. */
  maxDepthCeiling: 64,
  maxNodesCeiling: 10_000,
  maxPropertyDepthCeiling: 64,
  maxValuesCeiling: 5_000_000,
  /** Nesting of lists and objects in JSON text handed to `validateAgentUiJson`. */
  maxJsonTextDepth: 200,
} as const;

/**
 * The number of characters in text, counted the way JSON Schema counts `maxLength`: in Unicode
 * code points, so a character outside the basic plane (most emoji) is one character although
 * it takes two UTF-16 units in a JavaScript string.
 */
export function characterCount(text: string): number {
  let pairs = 0;
  for (let index = text.length - 2; index >= 0; index -= 1) {
    const low = text.charCodeAt(index + 1);
    if (low < 0xdc00 || low > 0xdfff) continue;
    const high = text.charCodeAt(index);
    if (high >= 0xd800 && high <= 0xdbff) {
      pairs += 1;
      index -= 1;
    }
  }
  return text.length - pairs;
}

/** Whether text has at most `max` characters. Text that is short enough anyway is not scanned. */
export function hasAtMost(text: string, max: number): boolean {
  return text.length <= max || (text.length <= 2 * max && characterCount(text) <= max);
}

/** Whether text has at least `min` characters. */
export function hasAtLeast(text: string, min: number): boolean {
  return text.length >= 2 * min || (text.length >= min && characterCount(text) >= min);
}

/** Keys that reach an object's prototype when a consumer copies or merges the value. */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const SHOWN = 40;

/** A name as it appears in an issue: quoted and cut, so hostile names cannot bloat a report. */
export function shown(name: string): string {
  return JSON.stringify(name.length > SHOWN ? `${name.slice(0, SHOWN)}…` : name);
}

const PLAIN_SEGMENT = /^[\w$-]{1,60}$/;

/** `path.name` for ordinary names, a quoted and cut segment for anything else. */
export function segment(path: string, name: string): string {
  return PLAIN_SEGMENT.test(name)
    ? `${path}.${name}`
    : `${path}[${JSON.stringify(name.slice(0, SHOWN))}]`;
}

/** A plain object: its prototype is null or an `Object.prototype` (of any realm). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}
