const MAX_DEPTH = 8;
const MAX_VALUES = 5000;
const MAX_TEXT = 2000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * A size-limited JSON copy of an event detail: at most 5,000 strings, numbers, booleans and
 * nulls, 8 levels of nesting, and 2,000 characters per string (longer text is cut). Functions,
 * DOM nodes, class instances and anything past a limit are left out, so the result is safe to
 * serialize and to hand to a model.
 */
export function boundedEventDetail(detail: unknown): unknown {
  let remaining = MAX_VALUES;
  const copy = (value: unknown, depth: number): unknown => {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
      if (remaining <= 0) return undefined;
      remaining -= 1;
      return typeof value === 'string' && value.length > MAX_TEXT
        ? value.slice(0, MAX_TEXT)
        : value;
    }
    if (typeof value === 'number') {
      if (remaining <= 0 || !Number.isFinite(value)) return undefined;
      remaining -= 1;
      return value;
    }
    if (typeof value !== 'object' || depth >= MAX_DEPTH) return undefined;
    if (Array.isArray(value)) {
      const items: unknown[] = [];
      for (let index = 0; index < value.length && remaining > 0; index += 1) {
        const item = copy(value[index], depth + 1);
        if (item !== undefined) items.push(item);
      }
      return items;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== null && Object.getPrototypeOf(prototype) !== null) return undefined;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (remaining <= 0) break;
      if (UNSAFE_KEYS.has(key)) continue;
      const item = copy((value as Record<string, unknown>)[key], depth + 1);
      if (item !== undefined) result[key.slice(0, MAX_TEXT)] = item;
    }
    return result;
  };
  return copy(detail, 0);
}
