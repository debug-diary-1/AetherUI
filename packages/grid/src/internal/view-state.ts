import type {
  AeGridCompoundFilter,
  AeGridCondition,
  AeGridFilter,
  AeGridFilters,
  AeGridSetFilter,
  AeGridSortItem,
} from '../types.js';
import type { ColumnModel } from './columns.js';
import { MAX_COLUMNS } from './column-limits.js';
import { normalizeCustomFilter } from './custom-filter.js';
import { toEpoch } from './format.js';
import { describe, warn } from './warn.js';

const MAX_FILTER_TEXT = 1000;
const MAX_SET_VALUES = 10_000;
/** Most conditions one compound filter joins. */
export const MAX_FILTER_CONDITIONS = 2;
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
  'top',
  'bottom',
];
/** Most rows a `top` or `bottom` filter can ask for. */
const MAX_RANK_COUNT = 1_000_000_000;
const DATE_OPS = ['equals', 'notEquals', 'before', 'after', 'between', 'blank', 'notBlank'];

const NUMERIC_TEXT = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const INTEGER_TEXT = /^[+-]?\d+$/;
const MAX_NUMBER_TEXT = 400;

/**
 * A number filter operand in its stored, JSON-safe form: a number, or a decimal string for an
 * integer that a double cannot hold. Accepts numbers, numeric strings and BigInts; null if the
 * value is none of these.
 */
function numberOperand(raw: unknown): number | string | null {
  if (typeof raw === 'number') return raw === raw ? raw : null;
  let big: bigint | null = null;
  if (typeof raw === 'bigint') {
    big = raw;
  } else if (typeof raw === 'string') {
    const text = raw.trim();
    if (text.length === 0 || text.length > MAX_NUMBER_TEXT || !NUMERIC_TEXT.test(text)) return null;
    if (!INTEGER_TEXT.test(text)) return Number(text);
    big = BigInt(text);
  }
  if (big === null) return null;
  const safe = BigInt(Number.MAX_SAFE_INTEGER);
  if (big >= -safe && big <= safe) return Number(big);
  const digits = big.toString();
  return digits.length > MAX_NUMBER_TEXT ? null : digits;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A sort list as it was given (cleaned), and the part of it that orders the rows on display. */
export interface ResolvedSort {
  /** Every valid entry, in the order given: what `sort` and `view.sort` return. */
  all: AeGridSortItem[];
  /** The entries whose column is on display now. */
  applied: AeGridSortItem[];
}

/**
 * A clean copy of a sort model: known sortable columns, one entry per column, valid directions.
 *
 * The list is one for the table and the pivot. An entry names a column of the displayed set
 * (`columns`) or of the other one (`waiting`: the columns of the data while a pivot is shown,
 * a generated `pivot:` column while it is not). An entry of the other set is kept, without a
 * warning, and is not applied until its columns are displayed. Only an entry that names a
 * column of neither set is dropped with a warning.
 */
export function resolveSort(
  input: unknown,
  columns: Pick<ColumnModel, 'get'>,
  waiting: (id: string) => { id: string; sortable: boolean } | undefined = () => undefined,
): ResolvedSort {
  const all: AeGridSortItem[] = [];
  const out: AeGridSortItem[] = [];
  if (input === undefined || input === null) return { all, applied: out };
  if (!Array.isArray(input)) {
    warn('sort must be an array of { column, direction } and was ignored');
    return { all, applied: out };
  }
  const seen = new Set<string>();
  let kept = 0;
  for (const entry of input.slice(0, MAX_COLUMNS)) {
    if (!isObject(entry) || typeof entry.column !== 'string') {
      warn(`sort entry ${describe(entry)} was ignored`);
      continue;
    }
    const shown = columns.get(entry.column);
    const col = shown ?? waiting(entry.column);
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
    // The limit holds for each side: the keys of the table and those of the pivot.
    if ((shown ? out.length : kept) >= MAX_SORT_KEYS) {
      warn(`only the first ${MAX_SORT_KEYS} sort keys are used`);
      if (shown) break;
      continue;
    }
    seen.add(col.id);
    const item: AeGridSortItem = { column: col.id, direction: entry.direction };
    if (entry.nulls === 'first') item.nulls = 'first';
    else if (entry.nulls !== undefined && entry.nulls !== 'last') {
      warn(`sort nulls for "${col.id}" must be "first" or "last"`);
    }
    all.push(item);
    if (shown) out.push(item);
    else kept++;
  }
  return { all, applied: out };
}

/** A clean copy of one filter. A filter that cannot be understood becomes `{ kind: 'invalid' }`. */
export function normalizeFilter(
  raw: Record<string, unknown>,
  what: string,
  quiet = false,
): AeGridFilter {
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
      if (op === 'top' || op === 'bottom') {
        // A count of rows, and a statement about the whole column: not half of two conditions.
        const count = numberOperand(raw.value);
        if (quiet || typeof count !== 'number' || !Number.isInteger(count)) break;
        if (count < 1 || count > MAX_RANK_COUNT) break;
        filter.value = count;
        return filter;
      }
      if (op !== 'blank' && op !== 'notBlank') {
        const value = numberOperand(raw.value);
        if (value === null) break;
        filter.value = value;
        if (op === 'between') {
          const valueTo = numberOperand(raw.valueTo);
          if (valueTo === null) break;
          filter.valueTo = valueTo;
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
    case 'compound': {
      if ((raw.join !== 'and' && raw.join !== 'or') || !Array.isArray(raw.conditions)) break;
      // Quick slice: a value list among conditions that all have to hold is the combined filter
      // in another spelling (two conditions at most, and the list).
      if (
        !quiet &&
        raw.join === 'and' &&
        raw.conditions.length <= MAX_FILTER_CONDITIONS + 1 &&
        raw.conditions.filter((entry) => isObject(entry) && entry.kind === 'set').length === 1
      ) {
        const rest = raw.conditions.filter((entry) => !isObject(entry) || entry.kind !== 'set');
        return normalizeFilter(
          {
            kind: 'combined',
            condition:
              rest.length === 0
                ? undefined
                : rest.length === 1
                  ? rest[0]
                  : { kind: 'compound', join: 'and', conditions: rest },
            set: raw.conditions.find((entry) => isObject(entry) && entry.kind === 'set'),
          },
          what,
        );
      }
      if (raw.conditions.length > MAX_FILTER_CONDITIONS) {
        warn(`${what}: only the first ${MAX_FILTER_CONDITIONS} conditions are used`);
      }
      const conditions: AeGridCondition[] = [];
      let usable = raw.conditions.length > 0;
      for (const entry of raw.conditions.slice(0, MAX_FILTER_CONDITIONS)) {
        const kind = isObject(entry) ? entry.kind : undefined;
        // Conditions are single text, number or date filters, all of one kind.
        if (kind !== 'text' && kind !== 'number' && kind !== 'date') usable = false;
        else {
          const condition = normalizeFilter(entry as Record<string, unknown>, what, true);
          if (condition.kind === 'invalid') usable = false;
          else if (conditions.length > 0 && conditions[0].kind !== condition.kind) usable = false;
          else conditions.push(condition as AeGridCondition);
        }
        if (!usable) break;
      }
      if (!usable) break;
      // One condition is that condition.
      if (conditions.length === 1) return conditions[0];
      return { kind: 'compound', join: raw.join, conditions };
    }
    case 'combined': {
      // Quick slice: a condition and a value list at once. Not inside another filter.
      if (quiet) break;
      const hasCondition = raw.condition !== undefined && raw.condition !== null;
      const hasSet = raw.set !== undefined && raw.set !== null;
      if (!hasCondition && !hasSet) break;
      let condition: AeGridFilter | null = null;
      if (hasCondition) {
        if (!isObject(raw.condition)) break;
        const kind = raw.condition.kind;
        // The condition is what the panel's condition part can hold; anything else is no filter.
        if (kind !== 'text' && kind !== 'number' && kind !== 'date' && kind !== 'compound') break;
        // A compound is read as a part (`quiet`): it holds no list in its turn, and what is wrong
        // with it is said below, once. A single condition says what is wrong with it itself.
        condition = normalizeFilter(raw.condition, what, kind === 'compound');
        if (condition.kind === 'invalid') {
          if (kind === 'compound') break;
          return condition;
        }
      }
      let set: AeGridFilter | null = null;
      if (hasSet) {
        if (!isObject(raw.set) || !Array.isArray(raw.set.values)) break;
        set = normalizeFilter({ kind: 'set', values: raw.set.values }, what);
        if (set.kind !== 'set') break;
      }
      // One part is that part.
      if (!condition) return set as AeGridFilter;
      if (!set) return condition;
      return {
        kind: 'combined',
        condition: condition as AeGridCondition | AeGridCompoundFilter,
        set: set as AeGridSetFilter,
      };
    }
    case 'custom': {
      // Components slice: data only (see custom-filter.ts); never half of a compound.
      const custom = quiet ? null : normalizeCustomFilter(raw, what, normalizeFilter);
      if (custom) return custom;
      break;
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
  // Leaving the rows unfiltered would present wrong data as the answer, so nothing matches.
  if (raw.kind !== 'invalid' && !quiet) {
    warn(`${what} is not a valid filter, so no rows match it: ${describe(raw)}`);
  }
  return { kind: 'invalid' };
}

/**
 * A clean copy of a filter model. Entries for unknown or non-filterable columns are dropped;
 * an entry for a filterable column that is not a well-formed filter is kept as
 * `{ kind: 'invalid' }`, which matches no rows.
 */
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
      warn(`filters["${id}"] must be an object, so no rows match it`);
      out[id] = { kind: 'invalid' };
      continue;
    }
    out[id] = normalizeFilter(raw, `filters["${id}"]`);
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
