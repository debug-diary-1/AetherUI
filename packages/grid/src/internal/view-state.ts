import type { AeGridFilter, AeGridFilters, AeGridSortItem } from '../types.js';
import type { ColumnModel } from './columns.js';
import { MAX_COLUMNS } from './columns.js';
import { toEpoch } from './format.js';
import { describe, warn } from './warn.js';

const MAX_FILTER_TEXT = 1000;
const MAX_SET_VALUES = 10_000;
const MAX_SORT_KEYS = 16;

const TEXT_OPS = [
  'contains',
  'notContains',
  'equals',
  'notEquals',
  'startsWith',
  'endsWith',
  'blank',
  'notBlank',
];
const NUMBER_OPS = [
  'equals',
  'notEquals',
  'lt',
  'lte',
  'gt',
  'gte',
  'between',
  'blank',
  'notBlank',
];
const DATE_OPS = ['equals', 'notEquals', 'before', 'after', 'between', 'blank', 'notBlank'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A clean copy of a sort model: known sortable columns, one entry per column, valid directions. */
export function normalizeSort(input: unknown, columns: ColumnModel): AeGridSortItem[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    warn('sort must be an array of { column, direction } and was ignored');
    return [];
  }
  const out: AeGridSortItem[] = [];
  const seen = new Set<string>();
  for (const entry of input.slice(0, MAX_COLUMNS)) {
    if (!isObject(entry) || typeof entry.column !== 'string') {
      warn(`sort entry ${describe(entry)} was ignored`);
      continue;
    }
    const col = columns.get(entry.column);
    if (!col) {
      warn(`sort refers to unknown column ${describe(entry.column)}`);
      continue;
    }
    if (!col.sortable) {
      warn(`column "${col.id}" is not sortable; its sort entry was ignored`);
      continue;
    }
    if (seen.has(col.id)) continue;
    if (entry.direction !== 'asc' && entry.direction !== 'desc') {
      warn(`sort direction for "${col.id}" must be "asc" or "desc"; the entry was ignored`);
      continue;
    }
    if (out.length >= MAX_SORT_KEYS) {
      warn(`only the first ${MAX_SORT_KEYS} sort keys are used`);
      break;
    }
    seen.add(col.id);
    const item: AeGridSortItem = { column: col.id, direction: entry.direction };
    if (entry.nulls === 'first') item.nulls = 'first';
    else if (entry.nulls !== undefined && entry.nulls !== 'last') {
      warn(`sort nulls for "${col.id}" must be "first" or "last"`);
    }
    out.push(item);
  }
  return out;
}

function normalizeFilter(raw: Record<string, unknown>, what: string): AeGridFilter | null {
  const op = raw.op;
  switch (raw.kind) {
    case 'text': {
      if (typeof op !== 'string' || !TEXT_OPS.includes(op)) break;
      const filter: AeGridFilter = { kind: 'text', op: op as 'contains' };
      if (op !== 'blank' && op !== 'notBlank') {
        if (typeof raw.value !== 'string' && typeof raw.value !== 'number') break;
        filter.value = String(raw.value).slice(0, MAX_FILTER_TEXT);
      }
      if (raw.caseSensitive === true) filter.caseSensitive = true;
      return filter;
    }
    case 'number': {
      if (typeof op !== 'string' || !NUMBER_OPS.includes(op)) break;
      const filter: AeGridFilter = { kind: 'number', op: op as 'equals' };
      if (op !== 'blank' && op !== 'notBlank') {
        if (typeof raw.value !== 'number' || raw.value !== raw.value) break;
        filter.value = raw.value;
        if (op === 'between') {
          if (typeof raw.valueTo !== 'number' || raw.valueTo !== raw.valueTo) break;
          filter.valueTo = raw.valueTo;
        }
      }
      return filter;
    }
    case 'date': {
      if (typeof op !== 'string' || !DATE_OPS.includes(op)) break;
      const filter: AeGridFilter = { kind: 'date', op: op as 'equals' };
      const usable = (value: unknown): value is string | number =>
        (typeof value === 'string' || typeof value === 'number') &&
        String(value).length <= 64 &&
        !Number.isNaN(toEpoch(value));
      if (op !== 'blank' && op !== 'notBlank') {
        if (!usable(raw.value)) break;
        filter.value = raw.value;
        if (op === 'between') {
          if (!usable(raw.valueTo)) break;
          filter.valueTo = raw.valueTo;
        }
      }
      return filter;
    }
    case 'set': {
      if (!Array.isArray(raw.values)) break;
      if (raw.values.length > MAX_SET_VALUES) {
        warn(`${what}: only the first ${MAX_SET_VALUES} set values are used`);
      }
      const values: Array<string | number | boolean | null> = [];
      for (const value of raw.values.slice(0, MAX_SET_VALUES)) {
        if (value === null || typeof value === 'boolean') values.push(value);
        else if (typeof value === 'string') values.push(value.slice(0, MAX_FILTER_TEXT));
        else if (typeof value === 'number' && value === value) values.push(value);
      }
      return { kind: 'set', values };
    }
  }
  warn(`${what} is not a valid filter and was ignored: ${describe(raw)}`);
  return null;
}

/** A clean copy of a filter model: known filterable columns and well-formed filters only. */
export function normalizeFilters(input: unknown, columns: ColumnModel): AeGridFilters {
  const out: AeGridFilters = {};
  if (input === undefined || input === null) return out;
  if (!isObject(input)) {
    warn('filters must be an object keyed by column id and was ignored');
    return out;
  }
  for (const id of Object.keys(input).slice(0, MAX_COLUMNS)) {
    const col = columns.get(id);
    if (!col) {
      warn(`filters refers to unknown column ${describe(id)}`);
      continue;
    }
    if (!col.filterable) {
      warn(`column "${id}" is not filterable; its filter was ignored`);
      continue;
    }
    const raw = input[id];
    if (raw === null || raw === undefined) continue;
    if (!isObject(raw)) {
      warn(`filters["${id}"] must be an object and was ignored`);
      continue;
    }
    const filter = normalizeFilter(raw, `filters["${id}"]`);
    if (filter) out[id] = filter;
  }
  return out;
}

export function normalizeQuickFilter(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string' || typeof input === 'number') {
    return String(input).slice(0, MAX_FILTER_TEXT);
  }
  warn('quickFilter must be a string and was ignored');
  return '';
}

/** Order-sensitive structural equality for JSON values. */
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
