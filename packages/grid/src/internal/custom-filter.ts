/**
 * Components slice: the filter of a column whose panel a registered component draws, as data.
 * `{ kind: 'custom', name, model, filter }`: `model` is the component's own state and `filter`
 * the built-in filter it stands for. The grid evaluates `filter` and nothing else, in the
 * pipeline like any column filter, so no code of the page runs per row and a saved view filters
 * the same with the component missing or switched off. Pure: no registry, no DOM.
 */
import type { AeGridBuiltInFilter, AeGridCustomFilter, AeGridFilter } from '../types.js';
import { MAX_COMPONENT_JSON, boundedJson, validName } from './components.js';
import { warn } from './warn.js';

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A clean copy of a custom filter, or null when it cannot be kept (the caller then keeps
 * `{ kind: 'invalid' }`, which matches no rows). `normalize` is `normalizeFilter`.
 */
export function normalizeCustomFilter(
  raw: Record<string, unknown>,
  what: string,
  normalize: (raw: Record<string, unknown>, what: string, quiet?: boolean) => AeGridFilter,
): AeGridCustomFilter | null {
  if (!validName(raw.name)) return null;
  const model = raw.model === undefined ? null : boundedJson(raw.model);
  if (model === undefined) {
    warn(`${what}.model must be JSON of at most ${MAX_COMPONENT_JSON} characters`);
    return null;
  }
  // The rows are decided by a built-in filter: without one there is nothing to evaluate.
  const inner = raw.filter;
  if (!isObject(inner) || inner.kind === 'custom' || inner.kind === 'invalid') {
    warn(`${what}.filter must be the built-in filter the custom filter stands for`);
    return null;
  }
  const filter = normalize(inner, `${what}.filter`);
  if (filter.kind === 'invalid' || filter.kind === 'custom') return null;
  return { kind: 'custom', name: raw.name, model, filter };
}

/** The filter the pipeline, the server and the built-in panel work with. */
export function builtInFilter(filter: AeGridFilter): Exclude<AeGridFilter, AeGridCustomFilter>;
export function builtInFilter(
  filter: AeGridFilter | undefined,
): Exclude<AeGridFilter, AeGridCustomFilter> | undefined;
export function builtInFilter(
  filter: AeGridFilter | undefined,
): Exclude<AeGridFilter, AeGridCustomFilter> | undefined {
  return filter && filter.kind === 'custom' ? filter.filter : filter;
}

export type { AeGridBuiltInFilter };
