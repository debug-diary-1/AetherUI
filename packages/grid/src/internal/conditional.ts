/**
 * Row features slice: conditional formatting as data.
 *
 * `column.conditional = [{ when: { op: 'gt', value: 100 }, tone: 'positive', bold: true }]`. A
 * rule's `when` is a column filter (`AeGridFilter`; `kind` defaults to the column's type) and is
 * decided for one value exactly as the filter pipeline decides it for a row. The first rule that
 * matches a cell applies. No DOM here.
 */
import type { AeGridColumnType, AeGridConditionalTone, AeGridFilter } from '../types.js';
import { toEpoch } from './format.js';
import { normalizeFilter } from './view-state.js';
import { describe, warn } from './warn.js';

/** Most rules kept per column. */
export const MAX_CONDITIONAL_RULES = 20;
/** Longest column id accepted in a rule's `of`. */
const MAX_OF_LENGTH = 200;
/** The conditions that can be measured against another column. */
const RELATIVE_OPS = ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between'];

const TONES: readonly AeGridConditionalTone[] = [
  'positive',
  'negative',
  'warning',
  'info',
  'muted',
];
const DAY = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** One validated rule, with its operands prepared. */
export interface ConditionalRule {
  readonly when: AeGridFilter;
  readonly tone: AeGridConditionalTone | null;
  readonly bold: boolean;
  /** Id of the column of the same row that the numbers of `when` are multiples of, or null. */
  readonly of: string | null;
  /** Decides a raw cell value; for a rule with `of`, together with that column's raw value. */
  readonly test: (value: unknown, other?: unknown) => boolean;
}

function numberKey(value: unknown): number {
  switch (typeof value) {
    case 'number':
      return value;
    case 'bigint':
      return Number(value);
    case 'boolean':
      return value ? 1 : 0;
    case 'string':
      return value === '' ? NaN : Number(value);
    default:
      return value instanceof Date ? value.getTime() : NaN;
  }
}

function booleanKey(value: unknown): number {
  if (value === true || value === 1 || value === 'true') return 1;
  if (value === false || value === 0 || value === 'false') return 0;
  return NaN;
}

function textKey(value: unknown): string | null {
  switch (typeof value) {
    case 'string':
      return value === '' ? null : value;
    case 'number':
      return value === value ? String(value) : null;
    case 'boolean':
    case 'bigint':
      return String(value);
    default:
      return value instanceof Date ? value.toISOString() : null;
  }
}

/** Start and end of what a date operand denotes: a whole day for `YYYY-MM-DD`, else an instant. */
function dateBounds(value: unknown): [number, number] | null {
  if (typeof value === 'string' && DATE_ONLY.test(value)) {
    const start = Date.parse(value);
    return start === start ? [start, start + DAY - 1] : null;
  }
  const at = toEpoch(value);
  return at === at ? [at, at] : null;
}

function numberTest(
  op: string,
  a: number,
  b: number,
  key: (value: unknown) => number,
): (value: unknown) => boolean {
  return (value) => {
    const v = key(value);
    const empty = v !== v;
    switch (op) {
      case 'blank':
        return empty;
      case 'notBlank':
        return !empty;
      case 'equals':
        return v === a;
      case 'notEquals':
        return empty || v !== a;
      case 'lt':
        return v < a;
      case 'lte':
        return v <= a;
      case 'gt':
        return v > a;
      case 'gte':
        return v >= a;
      case 'between':
        return v >= a && v <= b;
      case 'notBetween':
        return empty || v < a || v > b;
      default:
        return false;
    }
  };
}

/**
 * The predicate of a number condition whose operands are multiples of another value of the row:
 * `value op a * other`. Products, not a quotient: nothing is divided by zero. A row where
 * either value is not a finite number matches nothing, whatever the condition.
 */
function relativeTest(
  op: string,
  a: number,
  b: number,
): (value: unknown, other?: unknown) => boolean {
  return (value, other) => {
    const v = numberKey(value);
    const o = numberKey(other);
    if (v !== v || !Number.isFinite(o)) return false;
    const x = a * o;
    const y = b * o;
    switch (op) {
      case 'equals':
        return v === x;
      case 'notEquals':
        return v !== x;
      case 'lt':
        return v < x;
      case 'lte':
        return v <= x;
      case 'gt':
        return v > x;
      case 'gte':
        return v >= x;
      case 'between':
        return v >= Math.min(x, y) && v <= Math.max(x, y);
      case 'notBetween':
        return v < Math.min(x, y) || v > Math.max(x, y);
      default:
        return false;
    }
  };
}

/** The predicate of a validated filter for values of a column type, or null when there is none. */
function compile(
  filter: AeGridFilter,
  type: AeGridColumnType,
): ((value: unknown) => boolean) | null {
  const key = type === 'date' ? toEpoch : type === 'boolean' ? booleanKey : numberKey;
  switch (filter.kind) {
    case 'text': {
      const op = filter.op;
      const exact = filter.caseSensitive === true;
      const needle = exact ? (filter.value ?? '') : (filter.value ?? '').toLowerCase();
      return (value) => {
        let s = textKey(value);
        if (op === 'blank') return s === null;
        if (op === 'notBlank') return s !== null;
        if (s === null) return op === 'notContains' || op === 'notEquals';
        if (!exact) s = s.toLowerCase();
        switch (op) {
          case 'contains':
            return s.indexOf(needle) !== -1;
          case 'notContains':
            return s.indexOf(needle) === -1;
          case 'equals':
            return s === needle;
          case 'notEquals':
            return s !== needle;
          case 'startsWith':
            return s.lastIndexOf(needle, 0) === 0;
          case 'endsWith':
            return s.length >= needle.length && s.indexOf(needle, s.length - needle.length) !== -1;
          default:
            return false;
        }
      };
    }
    case 'number':
      return numberTest(filter.op, Number(filter.value), Number(filter.valueTo), key);
    case 'date': {
      if (filter.op === 'blank' || filter.op === 'notBlank')
        return numberTest(filter.op, 0, 0, key);
      const from = dateBounds(filter.value);
      if (!from) return null;
      switch (filter.op) {
        case 'equals':
          return numberTest('between', from[0], from[1], key);
        case 'notEquals':
          return numberTest('notBetween', from[0], from[1], key);
        case 'before':
          return numberTest('lt', from[0], 0, key);
        case 'after':
          return numberTest('gt', from[1], 0, key);
        default: {
          const to = dateBounds(filter.valueTo);
          return to ? numberTest('between', from[0], to[1], key) : null;
        }
      }
    }
    case 'set': {
      let blank = false;
      const numeric = type !== 'text';
      const keys = new Set<string | number>();
      for (const entry of filter.values) {
        if (entry === null || entry === '') blank = true;
        else if (numeric) {
          const k = key(entry);
          if (k === k) keys.add(k);
        } else keys.add(String(entry));
      }
      return (value) => {
        const k = numeric ? key(value) : textKey(value);
        return k === null || k !== k ? blank : keys.has(k);
      };
    }
    case 'compound': {
      // Two conditions of one kind, joined; each is decided like the simple filter.
      const tests: Array<(value: unknown) => boolean> = [];
      for (const condition of filter.conditions) {
        const test = compile(condition, type);
        if (!test) return null;
        tests.push(test);
      }
      if (tests.length === 0) return null;
      const all = filter.join === 'and';
      return (value) => {
        for (const test of tests) if (test(value) !== all) return !all;
        return all;
      };
    }
    default:
      return null;
  }
}

/** Validate `column.conditional`. Rules that cannot be understood are dropped with a warning. */
export function normalizeConditional(
  input: unknown,
  columnId: string,
  type: AeGridColumnType,
): readonly ConditionalRule[] {
  if (input === undefined || input === null) return [];
  const what = `column "${columnId}".conditional`;
  if (!Array.isArray(input)) {
    warn(`${what} must be an array of rules and was ignored`);
    return [];
  }
  if (input.length > MAX_CONDITIONAL_RULES) {
    warn(`${what} has ${input.length} rules; only the first ${MAX_CONDITIONAL_RULES} are used`);
  }
  const rules: ConditionalRule[] = [];
  for (let i = 0; i < Math.min(input.length, MAX_CONDITIONAL_RULES); i++) {
    const raw = input[i] as Record<string, unknown> | null;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      warn(`${what}[${i}] is not a rule and was ignored`);
      continue;
    }
    let tone: AeGridConditionalTone | null = null;
    if (raw.tone !== undefined && raw.tone !== null) {
      if (TONES.includes(raw.tone as AeGridConditionalTone))
        tone = raw.tone as AeGridConditionalTone;
      else warn(`${what}[${i}].tone must be one of ${TONES.join(', ')}, got ${describe(raw.tone)}`);
    }
    const bold = raw.bold === true;
    if (raw.bold !== undefined && typeof raw.bold !== 'boolean') {
      warn(`${what}[${i}].bold must be a boolean`);
    }
    if (tone === null && !bold) {
      warn(`${what}[${i}] has neither a tone nor bold and was ignored`);
      continue;
    }
    const when = raw.when as Record<string, unknown> | null;
    if (when === null || typeof when !== 'object' || Array.isArray(when)) {
      warn(`${what}[${i}].when must be a condition such as { op: 'gt', value: 100 }`);
      continue;
    }
    // The condition is a column filter; its kind defaults to the column's type. A boolean column
    // compares like a number column (true is 1, false is 0).
    const kind = when.kind ?? (type === 'boolean' ? 'number' : type);
    let value = when.value;
    if (type === 'boolean' && typeof value === 'boolean') value = value ? 1 : 0;
    const filter = normalizeFilter(
      kind === 'compound'
        ? { kind, join: when.join, conditions: when.conditions }
        : {
            kind,
            op: when.op,
            value,
            valueTo: when.valueTo,
            values: when.values,
            caseSensitive: when.caseSensitive,
          },
      `${what}[${i}].when`,
    );
    if (filter.kind === 'invalid') continue;
    if (filter.kind === 'number' && (filter.op === 'top' || filter.op === 'bottom')) {
      // A rule looks at one cell; the N largest values are a statement about a column.
      warn(`${what}[${i}].when cannot be "${filter.op}"; the rule was ignored`);
      continue;
    }
    if (raw.of !== undefined && raw.of !== null) {
      // Measured against another column of the row: one number condition, nothing else.
      const of = raw.of;
      if (typeof of !== 'string' || of === '' || of.length > MAX_OF_LENGTH) {
        warn(
          `${what}[${i}].of must be a column id of at most ${MAX_OF_LENGTH} characters; the rule was ignored`,
        );
        continue;
      }
      if (filter.kind !== 'number' || !RELATIVE_OPS.includes(filter.op)) {
        warn(
          `${what}[${i}].of needs a number condition (${RELATIVE_OPS.join(', ')}) in "when"; the rule was ignored`,
        );
        continue;
      }
      const test = relativeTest(filter.op, Number(filter.value), Number(filter.valueTo));
      rules.push({ when: filter, tone, bold, of, test });
      continue;
    }
    const test = compile(filter, type);
    if (!test) continue;
    rules.push({ when: filter, tone, bold, of: null, test });
  }
  return rules;
}

/**
 * The first rule a value satisfies, or null. `other` reads another column of the same row, for
 * the rules that compare with one.
 */
export function matchConditional(
  rules: readonly ConditionalRule[],
  value: unknown,
  other: (columnId: string) => unknown,
): ConditionalRule | null {
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (rule.of === null ? rule.test(value) : rule.test(value, other(rule.of))) return rule;
  }
  return null;
}

// ---------------------------------------------------------------- cell spanning slice

/**
 * The test of one condition (`when`, a column filter as in a conditional rule) for values of a
 * column type, or null when it cannot be understood. Used by `column.colSpan` rules.
 */
export function conditionTest(
  when: unknown,
  type: AeGridColumnType,
  what: string,
): ((value: unknown) => boolean) | null {
  if (when === null || typeof when !== 'object' || Array.isArray(when)) {
    warn(`${what} must be a condition such as { op: 'equals', value: 'total' }`);
    return null;
  }
  const raw = when as Record<string, unknown>;
  const kind = raw.kind ?? (type === 'boolean' ? 'number' : type);
  let value = raw.value;
  if (type === 'boolean' && typeof value === 'boolean') value = value ? 1 : 0;
  const filter = normalizeFilter(
    kind === 'compound'
      ? { kind, join: raw.join, conditions: raw.conditions }
      : {
          kind,
          op: raw.op,
          value,
          valueTo: raw.valueTo,
          values: raw.values,
          caseSensitive: raw.caseSensitive,
        },
    what,
  );
  if (filter.kind === 'invalid') return null;
  if (filter.kind === 'number' && (filter.op === 'top' || filter.op === 'bottom')) {
    warn(`${what} cannot be "${filter.op}"; the rule was ignored`);
    return null;
  }
  return compile(filter, filter.kind === 'compound' ? type : kindType(filter.kind, type));
}

/** The value type a condition of a kind is decided for; a set takes the column's own. */
function kindType(kind: string, type: AeGridColumnType): AeGridColumnType {
  return kind === 'text' || kind === 'number' || kind === 'date' ? kind : type;
}
