const MAX_DEPTH = 8;
const MAX_VALUES = 5000;
const MAX_TEXT = 10_000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface BoundedDetail {
  detail: unknown;
  /** Whether text was cut or entries were left out because of the size limits. */
  truncated: boolean;
}

type Kind = 'scalar' | 'object' | 'list' | 'other';

function kindOf(value: unknown): Kind {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return 'scalar';
  if (typeof value === 'number') return Number.isFinite(value) ? 'scalar' : 'other';
  if (typeof value !== 'object') return 'other';
  if (Array.isArray(value)) return 'list';
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null ? 'object' : 'other';
}

/**
 * A size-limited JSON copy of an event detail: at most 5,000 strings, numbers, booleans and
 * nulls, 8 levels of nesting, and 10,000 characters per string (longer text is cut).
 *
 * Within an object, plain values are copied first, then nested objects, then lists, so the
 * small facts of a detail (`source`, `truncated`, a `range`) survive when a long list such as a
 * paste's `changes` uses up the budget. A list is cut at whole entries, never inside one.
 * Functions, DOM nodes and class instances are left out; that is not reported as truncation.
 */
export function boundedEventDetail(input: unknown): BoundedDetail {
  let remaining = MAX_VALUES;
  let truncated = false;

  const copy = (value: unknown, depth: number): unknown => {
    const kind = kindOf(value);
    if (kind === 'other') return undefined;
    if (kind === 'scalar') {
      if (remaining <= 0) {
        truncated = true;
        return undefined;
      }
      remaining -= 1;
      if (typeof value === 'string' && value.length > MAX_TEXT) {
        truncated = true;
        return value.slice(0, MAX_TEXT);
      }
      return value;
    }
    if (depth >= MAX_DEPTH) {
      truncated = true;
      return undefined;
    }
    if (kind === 'list') {
      const list = value as unknown[];
      const items: unknown[] = [];
      for (let index = 0; index < list.length; index += 1) {
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        const before = truncated;
        truncated = false;
        const item = copy(list[index], depth + 1);
        const cut = truncated;
        truncated = before || cut;
        // An entry that did not fit completely is dropped, with everything after it.
        if (cut && remaining <= 0) break;
        if (item !== undefined) items.push(item);
      }
      return items;
    }
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    const keys = Object.keys(source).filter((key) => !UNSAFE_KEYS.has(key));
    for (const pass of ['scalar', 'object', 'list'] as const) {
      for (const key of keys) {
        if (kindOf(source[key]) !== pass) continue;
        const item = copy(source[key], depth + 1);
        if (item !== undefined) result[key.slice(0, 200)] = item;
      }
    }
    return result;
  };

  const detail = copy(input, 0);
  return { detail, truncated };
}
