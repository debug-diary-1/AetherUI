/**
 * Cell editing as data: validation of a column's `editor` JSON, parsing of what the user typed
 * (with the grid's locale) and the rules that decide whether a value may be stored.
 * Nothing here touches the DOM or the grid; `editing.ts` is the only caller besides `columns.ts`.
 */
import { defaultMsg, type Msg } from './messages.js';
import type { AeGridColumnType, AeGridEditorKind } from '../types.js';
import { toEpoch } from './format.js';
import { patternCost } from './pattern-cost.js';
import { describe, warn } from './warn.js';
import type { EditorExtra } from './editors-spec.js';

export const MAX_EDITOR_OPTIONS = 1000;
const MAX_LABEL = 200;
const MAX_PATTERN = 256;
/** Text checked against a `pattern` is never longer than this, which bounds the regex work. */
export const MAX_PATTERN_INPUT = 256;
const DEFAULT_MAX_LENGTH = 10_000;
const MAX_MAX_LENGTH = 100_000;
/** Combinations of repetition lengths and alternatives a pattern may have (see `withinPatternCount`). */
const MAX_PATTERN_WAYS = 2 ** 20;
/** The work the closer analysis of `pattern-cost.ts` may estimate for a pattern. */
const MAX_PATTERN_COST = 2 ** 15;
/** What an open-ended or wide repetition counts as: text checked against a pattern is short. */
const WIDE_REPETITION = 64;

const KINDS: readonly AeGridEditorKind[] = [
  'text',
  'textarea',
  'number',
  'date',
  'boolean',
  'select',
];
/** Multi-line editor: lines a `textarea` editor shows. */
const DEFAULT_ROWS = 3;
const MAX_ROWS = 20;

export type OptionValue = string | number | boolean | null;

export interface EditorOption {
  readonly value: OptionValue;
  readonly label: string;
}

/** A validated editor description. Created only by `normalizeEditor`. */
export interface EditorSpec {
  readonly kind: AeGridEditorKind;
  readonly options: readonly EditorOption[];
  /** Lower bound: a number, or epoch milliseconds for dates. */
  readonly min: number | null;
  readonly max: number | null;
  /**
   * Big integers in editors: the bounds of a number editor as exact whole numbers, when they
   * are whole. A bound beyond 2^53 is only exact here; `min` and `max` hold its nearest double.
   */
  readonly minExact: bigint | null;
  readonly maxExact: bigint | null;
  readonly step: number | null;
  readonly maxLength: number;
  /** Multi-line editor: lines the `textarea` editor shows. */
  readonly rows: number;
  readonly required: boolean;
  readonly pattern: RegExp | null;
  readonly patternMessage: string;
  /** Richer editors slice: what `editors-spec.ts` adds to the kind; absent for a base editor. */
  readonly extra?: EditorExtra;
}

const defaults = new Map<AeGridColumnType, EditorSpec>();

/** The editor a column gets from its `type` alone. */
export function defaultEditor(type: AeGridColumnType): EditorSpec {
  let spec = defaults.get(type);
  if (!spec) {
    spec = {
      kind: type,
      options: [],
      min: null,
      max: null,
      minExact: null,
      maxExact: null,
      step: null,
      maxLength: DEFAULT_MAX_LENGTH,
      rows: DEFAULT_ROWS,
      required: false,
      pattern: null,
      patternMessage: '',
    };
    defaults.set(type, spec);
  }
  return spec;
}

interface Quantifier {
  min: number;
  max: number;
  length: number;
}

/**
 * The quantifier at a position: null when there is none, `false` when a brace starts something
 * that is not a well-formed quantifier (which the screen refuses rather than interprets).
 */
function quantifierAt(source: string, at: number): Quantifier | null | false {
  const ch = source[at];
  let q: Quantifier | null = null;
  if (ch === '*') q = { min: 0, max: Infinity, length: 1 };
  else if (ch === '+') q = { min: 1, max: Infinity, length: 1 };
  else if (ch === '?') q = { min: 0, max: 1, length: 1 };
  else if (ch === '{') {
    // Counts of any number of digits: a count too long to read as a number is no less a count.
    const match = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(at, at + MAX_PATTERN + 8));
    if (!match) return false;
    const count = (digits: string) => (digits.length > 9 ? Infinity : Number(digits));
    const min = count(match[1]);
    const max = match[2] === undefined ? min : match[3] === '' ? Infinity : count(match[3]);
    q = { min, max, length: match[0].length };
  }
  // A trailing "?" makes the quantifier lazy; it repeats just the same.
  if (q && source[at + q.length] === '?') q.length++;
  return q;
}

/**
 * The simple count: whether a pattern can be matched in bounded time, judged without looking
 * at which characters its parts take. The pattern is read as the `u` flag reads it
 * (`compilePattern` only accepts patterns that compile with it, so a brace is always a
 * quantifier and `\u{…}`, `\p{…}` always an escape). A backtracking matcher can try every
 * combination of the lengths its optional and repeated parts may take, so the check multiplies
 * those choices and refuses a pattern whose product exceeds `MAX_PATTERN_WAYS`:
 *
 * - a part that may repeat counts once per length it can take (`a?` 2, `\d{1,3}` 3), an
 *   open-ended or wide one (`+`, `*`, `{2,}`, `{0,99}`) as 64;
 * - a group with alternatives counts once per alternative;
 * - a quantified group (anything but `(…)?`) whose content, at any depth, has a repetition of
 *   variable length in any spelling (`*`, `+`, `?`, `{n,}`, `{n,m}`, lazy or not) or an
 *   alternation is refused outright: `(a+)+`, `(a{1,})+`, `(a|ab)*`, `(a?){20}`. A group whose
 *   content has one fixed length may repeat: `(,\d{3})*`;
 * - backreferences, lookaheads and lookbehinds are refused, and so is anything the screen does
 *   not recognise.
 *
 * Three open-ended repetitions pass, four do not; twenty optional parts pass, twenty-one do not.
 * The count is conservative: it also refuses harmless patterns, which `isSafePattern` then
 * looks at more closely.
 */
export function withinPatternCount(source: string): boolean {
  if (source.length > MAX_PATTERN) return false;
  /** Per open group: does it contain something of variable length, and how many alternatives? */
  const groups: Array<{ variable: boolean; alternatives: number }> = [
    { variable: false, alternatives: 1 },
  ];
  let ways = 1;
  let i = 0;
  const n = source.length;
  const top = () => groups[groups.length - 1];
  const afterAtom = (groupVariable: boolean | null): boolean => {
    const q = quantifierAt(source, i);
    if (q === false) return false;
    if (!q) {
      if (groupVariable) top().variable = true;
      return true;
    }
    i += q.length;
    // A quantifier directly behind a quantifier is not something to interpret.
    if (quantifierAt(source, i) !== null) return false;
    if (groupVariable && q.max > 1) return false;
    const lengths = q.max - q.min + 1;
    ways *= lengths > WIDE_REPETITION ? WIDE_REPETITION : lengths;
    if (q.min !== q.max || groupVariable) top().variable = true;
    return ways <= MAX_PATTERN_WAYS;
  };
  while (i < n) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if (next === undefined) return false;
      if ((next >= '1' && next <= '9') || next === 'k') return false;
      i += 2;
      // \p{..} and \u{..}: skip the braced argument, and only if it is one. Anything else in
      // braces behind such an escape would be a quantifier outside unicode mode.
      if ((next === 'p' || next === 'P' || next === 'u') && source[i] === '{') {
        const argument = (next === 'u' ? /^\{[0-9A-Fa-f]{1,6}\}/ : /^\{[A-Za-z0-9_=]{1,64}\}/).exec(
          source.slice(i, i + 68),
        );
        if (!argument) return false;
        i += argument[0].length;
      }
      if (!afterAtom(null)) return false;
    } else if (ch === '[') {
      i++;
      while (i < n && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      if (i >= n) return false;
      i++;
      if (!afterAtom(null)) return false;
    } else if (ch === '(') {
      i++;
      if (source[i] === '?') {
        // Only groups: `(?:…)` and `(?<name>…)`. Lookaheads and lookbehinds are refused.
        const head = /^\?(?::|<[A-Za-z_$][\w$]*>)/.exec(source.slice(i, i + 64));
        if (!head) return false;
        i += head[0].length;
      }
      groups.push({ variable: false, alternatives: 1 });
      if (groups.length > 32) return false;
    } else if (ch === ')') {
      if (groups.length < 2) return false;
      i++;
      const group = groups.pop() as { variable: boolean; alternatives: number };
      ways *= group.alternatives;
      if (!afterAtom(group.variable)) return false;
    } else if (ch === '|') {
      top().variable = true;
      top().alternatives++;
      i++;
    } else if (ch === '*' || ch === '+' || ch === '?' || ch === '{' || ch === '}' || ch === ']') {
      // A quantifier with nothing to repeat, or a stray bracket: not a pattern the `u` flag
      // accepts, and nothing to interpret here.
      return false;
    } else {
      i++;
      if (!afterAtom(null)) return false;
    }
  }
  return groups.length === 1 && ways * groups[0].alternatives <= MAX_PATTERN_WAYS;
}

/**
 * Whether a pattern is kept: the simple count passes it, or the closer analysis does. That
 * analysis looks at the characters: a repetition whose next character says whether it goes on
 * costs nothing, so `[a-z0-9]+(-[a-z0-9]+)*`, `\d{1,3}(\.\d{1,3}){3}` and a lookahead at the
 * start pass although the count refuses them. Both read the pattern as the `u` flag does.
 */
export function isSafePattern(source: string): boolean {
  if (source.length > MAX_PATTERN) return false;
  return withinPatternCount(source) || patternCost(source) <= MAX_PATTERN_COST;
}

function compilePattern(value: unknown, what: string): RegExp | null {
  if (typeof value !== 'string' || value === '') {
    warn(`${what}.pattern must be a non-empty string and was ignored`);
    return null;
  }
  if (value.length > MAX_PATTERN) {
    warn(`${what}.pattern is longer than ${MAX_PATTERN} characters and was ignored`);
    return null;
  }
  // Unicode mode only. Without the flag the same text can mean something else (`\u{1,}` is
  // "u, once or more", `a{1,` is literal), and the screen below reads patterns one way.
  let compiled: RegExp | null = null;
  try {
    compiled = new RegExp(`^(?:${value})$`, 'u');
  } catch {
    compiled = null;
  }
  if (!compiled) {
    warn(
      `${what}.pattern ${describe(value)} is not a valid regular expression (with the u flag) and was ignored`,
    );
    return null;
  }
  if (!isSafePattern(value)) {
    warn(
      `${what}.pattern ${describe(value)} was ignored: its repetitions and alternatives can take too long to match`,
    );
    return null;
  }
  return compiled;
}

function bound(value: unknown, kind: AeGridEditorKind, what: string): number | null {
  if (value === undefined || value === null) return null;
  let number = NaN;
  if (kind === 'date') number = toEpoch(value);
  else if (typeof value === 'number') number = value;
  // Big integers in editors: a bound may be a string of digits or a BigInt, as in number filters.
  else if (typeof value === 'bigint') number = Number(value);
  else if (typeof value === 'string' && NUMERIC_BOUND.test(value.trim())) number = Number(value);
  if (Number.isFinite(number)) return number;
  warn(
    `${what} must be ${kind === 'date' ? 'an ISO date or epoch milliseconds' : 'a finite number or a string of digits'} and was ignored`,
  );
  return null;
}

const NUMERIC_BOUND = /^[+-]?(\d{1,40}\.?\d{0,40}|\.\d{1,40})(e[+-]?\d{1,3})?$/i;
const WHOLE_BOUND = /^[+-]?\d{1,40}$/;

/** The exact whole number of a number editor's bound, or null when it is not whole. */
function exactBound(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isSafeInteger(value) ? BigInt(value) : null;
  if (typeof value === 'string' && WHOLE_BOUND.test(value.trim())) return BigInt(value.trim());
  return null;
}

function normalizeOptions(input: unknown, what: string): EditorOption[] {
  if (!Array.isArray(input)) {
    if (input !== undefined) warn(`${what}.options must be an array and was ignored`);
    return [];
  }
  if (input.length > MAX_EDITOR_OPTIONS) {
    warn(
      `${what}.options has ${input.length} entries; only the first ${MAX_EDITOR_OPTIONS} are used`,
    );
  }
  const out: EditorOption[] = [];
  const seen = new Set<unknown>();
  let ignored = 0;
  const count = Math.min(input.length, MAX_EDITOR_OPTIONS);
  for (let i = 0; i < count; i++) {
    const entry = input[i] as unknown;
    let value: unknown = entry;
    let label: unknown;
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      value = (entry as Record<string, unknown>).value;
      label = (entry as Record<string, unknown>).label;
    }
    const usable =
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value));
    if (!usable || seen.has(value)) {
      ignored++;
      continue;
    }
    seen.add(value);
    const text =
      typeof label === 'string' || typeof label === 'number'
        ? String(label)
        : value === null
          ? ''
          : String(value);
    out.push({ value: value as OptionValue, label: text.slice(0, MAX_LABEL) });
  }
  if (ignored) warn(`${what}.options: ${ignored} unusable or repeated entries were ignored`);
  return out;
}

/** Copy an editor description into a known shape; anything not understood is dropped with a warning. */
export function normalizeEditor(
  input: unknown,
  columnId: string,
  type: AeGridColumnType,
): EditorSpec {
  const fallback = defaultEditor(type);
  if (input === undefined) return fallback;
  const what = `column "${columnId}".editor`;
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    warn(`${what} must be an object such as { kind: "number" } and was ignored`);
    return fallback;
  }
  const raw = input as Record<string, unknown>;
  let kind: AeGridEditorKind = type;
  if (raw.kind !== undefined) {
    if (KINDS.includes(raw.kind as AeGridEditorKind)) kind = raw.kind as AeGridEditorKind;
    else warn(`${what}: unknown kind ${describe(raw.kind)}; using "${type}"`);
  }
  let options: EditorOption[] = [];
  if (kind === 'select') {
    options = normalizeOptions(raw.options, what);
    if (options.length === 0) {
      warn(`${what}: a "select" editor needs options; using "${type}"`);
      kind = type;
    }
  }
  const ranged = kind === 'number' || kind === 'date';
  let min = ranged ? bound(raw.min, kind, `${what}.min`) : null;
  const max = ranged ? bound(raw.max, kind, `${what}.max`) : null;
  let minExact = kind === 'number' && min !== null ? exactBound(raw.min) : null;
  const maxExact = kind === 'number' && max !== null ? exactBound(raw.max) : null;
  // Compared exactly where both are whole: two bounds beyond 2^53 can share a double.
  if (min !== null && max !== null && (minExact ?? min) > (maxExact ?? max)) {
    warn(`${what}: min is greater than max; min was ignored`);
    min = null;
    minExact = null;
  }
  let step: number | null = null;
  if (raw.step !== undefined && kind === 'number') {
    if (typeof raw.step === 'number' && Number.isFinite(raw.step) && raw.step > 0) step = raw.step;
    else warn(`${what}.step must be a positive number and was ignored`);
  }
  let maxLength = DEFAULT_MAX_LENGTH;
  if (raw.maxLength !== undefined) {
    if (typeof raw.maxLength === 'number' && Number.isFinite(raw.maxLength)) {
      maxLength = Math.min(MAX_MAX_LENGTH, Math.max(1, Math.floor(raw.maxLength)));
      if (maxLength !== raw.maxLength) {
        warn(`${what}.maxLength ${describe(raw.maxLength)} was clamped to ${maxLength}`);
      }
    } else {
      warn(`${what}.maxLength must be a number and was ignored`);
    }
  }
  let rows = DEFAULT_ROWS;
  if (raw.rows !== undefined && kind === 'textarea') {
    if (typeof raw.rows === 'number' && Number.isFinite(raw.rows)) {
      rows = Math.min(MAX_ROWS, Math.max(1, Math.floor(raw.rows)));
      if (rows !== raw.rows) warn(`${what}.rows ${describe(raw.rows)} was clamped to ${rows}`);
    } else {
      warn(`${what}.rows must be a number and was ignored`);
    }
  }
  let required = false;
  if (raw.required !== undefined) {
    if (typeof raw.required === 'boolean') required = raw.required;
    else warn(`${what}.required must be a boolean and was ignored`);
  }
  let pattern: RegExp | null = null;
  if (raw.pattern !== undefined && kind === 'text') pattern = compilePattern(raw.pattern, what);
  if (pattern) maxLength = Math.min(maxLength, MAX_PATTERN_INPUT);
  const patternMessage =
    typeof raw.patternMessage === 'string' ? raw.patternMessage.slice(0, MAX_LABEL) : '';
  return {
    kind,
    options,
    min,
    max,
    minExact,
    maxExact,
    step,
    maxLength,
    rows,
    required,
    pattern,
    patternMessage,
  };
}

// ---------------------------------------------------------------- storage

/** What the place a value is written to can hold. */
export type Storage =
  | { kind: 'any' }
  | { kind: 'float' }
  | { kind: 'int'; min: number; max: number }
  | { kind: 'bigint'; min: bigint; max: bigint };

const ANY: Storage = { kind: 'any' };
const FLOAT: Storage = { kind: 'float' };

/** Classify a column of a columnar data set; row objects and plain arrays hold anything. */
export function storageOf(column: unknown): Storage {
  if (!ArrayBuffer.isView(column) || column instanceof DataView) return ANY;
  if (column instanceof BigInt64Array)
    return { kind: 'bigint', min: -(2n ** 63n), max: 2n ** 63n - 1n };
  if (column instanceof BigUint64Array) return { kind: 'bigint', min: 0n, max: 2n ** 64n - 1n };
  if (column instanceof Int8Array) return { kind: 'int', min: -128, max: 127 };
  if (column instanceof Uint8Array || column instanceof Uint8ClampedArray) {
    return { kind: 'int', min: 0, max: 255 };
  }
  if (column instanceof Int16Array) return { kind: 'int', min: -32768, max: 32767 };
  if (column instanceof Uint16Array) return { kind: 'int', min: 0, max: 65535 };
  if (column instanceof Int32Array) return { kind: 'int', min: -2147483648, max: 2147483647 };
  if (column instanceof Uint32Array) return { kind: 'int', min: 0, max: 4294967295 };
  // Float32Array, Float64Array and any later floating-point array.
  return FLOAT;
}

export type Parsed = { ok: true; value: unknown } | { ok: false; message: string };

/** Whole numbers are kept exact up to this many digits (what a BigInt array column accepts). */
const MAX_EXACT_DIGITS = 30;

/**
 * Big integers in editors: the kind of big integers a number column holds in row objects or a
 * plain array (`bigint` values or strings of digits), or null when it holds ordinary numbers.
 */
export type BigKind = 'bigint' | 'string' | null;

const WHOLE_TEXT = /^[+-]?\d{1,30}$/;

/**
 * Big integers in editors: bring a value written from code (`applyEdits`) into the kind of a
 * big-integer column. Whole numbers given as BigInt, digits or a safe integer are stored in the
 * column's kind; a number beyond 2^53 has been rounded before it got here and is refused.
 */
export function toBigKind(value: unknown, kind: BigKind, msg: Msg = defaultMsg): Parsed {
  if (kind === null) return { ok: true, value };
  let whole: bigint | null = null;
  if (typeof value === 'bigint') whole = value;
  else if (typeof value === 'string' && WHOLE_TEXT.test(value.trim())) whole = BigInt(value.trim());
  else if (typeof value === 'number' && Number.isInteger(value)) {
    if (!Number.isSafeInteger(value)) return fail(msg('editInexact'));
    whole = BigInt(value);
  }
  if (whole === null) return { ok: true, value };
  return { ok: true, value: kind === 'bigint' ? whole : whole.toString() };
}

const fail = (message: string): Parsed => ({ ok: false, message });

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || value !== value;
}

/** Two cell values that mean the same: equal, both empty, or dates at the same instant. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (isEmpty(a) && isEmpty(b)) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return false;
}

/**
 * Turn a value into what `storage` can hold, or say why it cannot. Typed arrays only hold
 * numbers: an empty value becomes NaN in a floating-point array and is refused by integer and
 * bigint arrays, which have no way to store "no value".
 */
export function toStorable(value: unknown, storage: Storage, msg: Msg = defaultMsg): Parsed {
  if (typeof value === 'function' || typeof value === 'symbol') {
    return fail(msg('editCannotStore'));
  }
  if (value === undefined) value = null;
  if (storage.kind === 'any') return { ok: true, value };
  if (value instanceof Date) value = value.getTime();
  if (typeof value === 'boolean') value = value ? 1 : 0;
  if (storage.kind === 'bigint') {
    let big: bigint | null = null;
    if (typeof value === 'bigint') big = value;
    else if (typeof value === 'number' && Number.isSafeInteger(value)) big = BigInt(value);
    else if (typeof value === 'string' && /^[+-]?\d{1,30}$/.test(value)) big = BigInt(value);
    if (big === null) return fail(msg('editWholeNumber'));
    if (big < storage.min) return fail(msg('editMin', { min: String(storage.min) }));
    if (big > storage.max) return fail(msg('editMax', { max: String(storage.max) }));
    return { ok: true, value: big };
  }
  let number: number;
  if (value === null || value === '') number = NaN;
  else if (typeof value === 'number') number = value;
  else if (typeof value === 'bigint') {
    number = Number(value);
    // Big integers in editors: a whole number a double cannot hold is refused, never rounded.
    if (BigInt(number) !== value) return fail(msg('editInexact'));
  } else if (typeof value === 'string' && value.trim() !== '' && value.length <= 64) {
    number = Number(value);
    if (number !== number) return fail(msg('editNumber'));
    const text = value.trim();
    if (WHOLE_BOUND.test(text) && Number.isFinite(number) && BigInt(number) !== BigInt(text)) {
      return fail(msg('editInexact'));
    }
  } else return fail(msg('editNumber'));
  if (storage.kind === 'float') return { ok: true, value: number };
  if (number !== number) return fail(msg('editRequired'));
  if (!Number.isInteger(number)) return fail(msg('editWholeNumber'));
  if (number < storage.min) return fail(msg('editMin', { min: String(storage.min) }));
  if (number > storage.max) return fail(msg('editMax', { max: String(storage.max) }));
  return { ok: true, value: number };
}

// ---------------------------------------------------------------- numbers and dates

interface NumberSyntax {
  decimal: string;
  group: string;
  minus: string;
  /** Maps the locale's digits to ASCII digits; null when they are ASCII already. */
  digits: Map<string, string> | null;
  /** Locales such as en-IN group by two digits after the first three. */
  pairs: boolean;
  plain: Intl.NumberFormat;
}

const syntaxCache = new Map<string, NumberSyntax>();

function numberFormat(locale: string | undefined, options?: Intl.NumberFormatOptions) {
  try {
    return new Intl.NumberFormat(locale || undefined, options);
  } catch {
    return new Intl.NumberFormat(undefined, options);
  }
}

/** Spaces of every kind and typographic apostrophes are typed as their keyboard equivalents. */
function typed(text: string): string {
  return text.replace(/[\u00a0\u202f\u2009\u2007]/g, ' ').replace(/[\u2019\u02bc]/g, "'");
}

function numberSyntax(locale: string | undefined): NumberSyntax {
  const key = locale || '';
  let syntax = syntaxCache.get(key);
  if (syntax) return syntax;
  const parts = numberFormat(locale).formatToParts(-1234567.5);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  const plain = numberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 });
  const sample = numberFormat(locale, { useGrouping: false }).format(9876543210);
  let digits: Map<string, string> | null = null;
  const chars = [...sample];
  if (chars.length === 10 && sample !== '9876543210') {
    digits = new Map();
    for (let d = 0; d < 10; d++) digits.set(chars[9 - d], String(d));
  }
  const groups = parts.filter((p) => p.type === 'integer').map((p) => p.value.length);
  syntax = {
    decimal: typed(part('decimal') ?? '.'),
    group: typed(part('group') ?? ''),
    minus: part('minusSign') ?? '-',
    digits,
    pairs: groups.slice(1, -1).some((length) => length === 2),
    plain,
  };
  if (syntaxCache.size > 50) syntaxCache.clear();
  syntaxCache.set(key, syntax);
  return syntax;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A number as typed: its double, and its exact value when it is a whole number. */
interface TypedNumber {
  number: number;
  /**
   * The exact whole number, when the text denotes one of at most 30 digits; `'long'` for a whole
   * number with more digits than are kept exact; null for a fraction.
   */
  whole: bigint | 'long' | null;
  /** Written with an exponent (`1e21`): the person asked for a double, not for digits. */
  scientific: boolean;
}

/**
 * Read a number as people type it in `locale`: the locale's decimal separator, optional grouping
 * in its proper places, the locale's digits, a leading sign, an optional exponent and an optional
 * trailing percent sign (`"25%"` is 0.25). Null for anything else; never guesses.
 */
function readLocaleNumber(text: string, locale: string | undefined): TypedNumber | null {
  const syntax = numberSyntax(locale);
  let s = typed(text).trim();
  if (s === '' || s.length > 64) return null;
  if (syntax.digits) {
    let mapped = '';
    for (const ch of s) mapped += syntax.digits.get(ch) ?? ch;
    s = mapped;
  }
  let percent = false;
  if (s.endsWith('%')) {
    percent = true;
    s = s.slice(0, -1).trim();
  }
  let negative = false;
  if (s.startsWith('-') || s.startsWith('\u2212') || s.startsWith(syntax.minus)) {
    negative = true;
    s = s.slice(s.startsWith(syntax.minus) ? syntax.minus.length : 1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  const exponent = /^(.*?)(?:[eE]([+-]?\d{1,3}))?$/.exec(s);
  if (!exponent) return null;
  let mantissa = exponent[1];
  // A plain "." is accepted as the decimal separator wherever it cannot be a grouping separator.
  const decimal = mantissa.includes(syntax.decimal) || syntax.group === '.' ? syntax.decimal : '.';
  let fraction = '';
  const at = mantissa.lastIndexOf(decimal);
  if (at >= 0) {
    fraction = mantissa.slice(at + decimal.length);
    mantissa = mantissa.slice(0, at);
  }
  if (!/^\d*$/.test(fraction)) return null;
  if (syntax.group && mantissa.includes(syntax.group)) {
    const g = escapeRegExp(syntax.group);
    const grouped = new RegExp(
      syntax.pairs ? `^\\d{1,3}(?:${g}\\d{2})*${g}\\d{3}$` : `^\\d{1,3}(?:${g}\\d{3})+$`,
    );
    if (!grouped.test(mantissa)) return null;
    mantissa = mantissa.split(syntax.group).join('');
  }
  if (!/^\d*$/.test(mantissa) || (mantissa === '' && fraction === '')) return null;
  let number = Number(`${mantissa || '0'}.${fraction || '0'}e${exponent[2] ?? '0'}`);
  if (!Number.isFinite(number)) return null;
  if (percent) number /= 100;
  // Big integers in editors: the digits of a whole number, before a double has rounded them.
  let whole: bigint | 'long' | null = null;
  if (!percent) {
    let digits = (mantissa + fraction).replace(/^0+(?=\d)/, '');
    const shift = Number(exponent[2] ?? '0') - fraction.length;
    if (shift < 0) {
      const cut = digits.length + shift;
      // Whole only if everything behind the decimal point is zero.
      digits = /^0*$/.test(digits.slice(Math.max(0, cut)))
        ? cut > 0
          ? digits.slice(0, cut)
          : '0'
        : '';
    } else if (digits !== '0' && digits !== '') {
      digits = digits.length + shift > MAX_EXACT_DIGITS ? 'long' : digits + '0'.repeat(shift);
    }
    if (digits === 'long' || digits.length > MAX_EXACT_DIGITS) whole = 'long';
    else if (digits !== '') whole = BigInt(negative ? `-${digits}` : digits);
  }
  return { number: negative ? -number : number, whole, scientific: exponent[2] !== undefined };
}

/**
 * Read a number as people type it in `locale` (see `readLocaleNumber`). Returns NaN for anything
 * that is not a number; never guesses.
 */
export function parseLocaleNumber(text: string, locale: string | undefined): number {
  const read = readLocaleNumber(text, locale);
  return read ? read.number : NaN;
}

/** A number as the editor shows it: every digit, the locale's decimal separator, no grouping. */
export function formatEditNumber(value: unknown, locale: string | undefined): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') {
    return Number.isFinite(value) ? numberSyntax(locale).plain.format(value) : '';
  }
  return typeof value === 'string' ? value : '';
}

const ISO_DAY = /^[+-]?\d{4,6}-\d{2}-\d{2}$/;

/** The calendar day (UTC) of a date-like value as `YYYY-MM-DD`, or '' when it has none. */
export function toIsoDay(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const epoch = toEpoch(value);
  if (epoch !== epoch || Math.abs(epoch) > 8.64e15) return '';
  const iso = new Date(epoch).toISOString();
  // Years outside 0000–9999 are written with a sign and six digits, which a date input rejects.
  return /^\d{4}-/.test(iso) ? iso.slice(0, 10) : '';
}

const messageNumber = (value: number | bigint, locale: string | undefined) =>
  numberFormat(locale, { maximumFractionDigits: 20 }).format(value);

const isoDay = (epoch: number) => new Date(epoch).toISOString().slice(0, 10);

export interface ParseContext {
  locale: string | undefined;
  /** Localisation slice: the grid's messages; the defaults when absent. */
  msg?: Msg;
  storage: Storage;
  /** The cell's current value: dates and booleans are written back in the form it has. */
  oldValue: unknown;
  /** Big integers in editors: the kind of big integers the column holds, if it holds any. */
  big?: BigKind;
}

/**
 * What the user entered, validated against the editor's rules and turned into the value to store.
 * `raw` is the text of a text, number or date control, the checked state of a boolean control, or
 * the index of the chosen option (-1 for none) of a select control.
 */
export function parseEdit(
  spec: EditorSpec,
  raw: string | boolean | number,
  ctx: ParseContext,
): Parsed {
  const msg = ctx.msg ?? defaultMsg;
  let value: unknown;
  switch (spec.kind) {
    case 'boolean': {
      const on = raw === true;
      const old = ctx.oldValue;
      value =
        ctx.storage.kind !== 'any' || typeof old === 'number'
          ? on
            ? 1
            : 0
          : old === 'true' || old === 'false'
            ? String(on)
            : on;
      break;
    }
    case 'select': {
      const option = typeof raw === 'number' ? spec.options[raw] : undefined;
      if (!option || option.value === null || option.value === '') {
        if (spec.required) return fail(msg('editRequired'));
        value = option ? option.value : null;
      } else {
        value = option.value;
      }
      break;
    }
    case 'number': {
      const text = String(raw);
      if (text.trim() === '') {
        if (spec.required) return fail(msg('editRequired'));
        value = null;
        break;
      }
      const read = readLocaleNumber(text, ctx.locale);
      if (!read) return fail(msg('editNumber'));
      const number = read.number;
      const big = ctx.big ?? null;
      const exactPlace = big !== null || ctx.storage.kind === 'bigint';
      if (read.whole === 'long') {
        // More digits than are kept exact. Only a number written with an exponent, in a place
        // that holds doubles, is meant as a double.
        if (exactPlace) return fail(msg('editMaxDigits', { max: String(MAX_EXACT_DIGITS) }));
        if (!read.scientific) return fail(msg('editInexact'));
      }
      const whole = typeof read.whole === 'bigint' ? read.whole : null;
      // Compared as exact whole numbers where possible: a bigint and a number compare exactly.
      const v: number | bigint = whole !== null ? whole : number;
      const min = spec.minExact ?? spec.min;
      const max = spec.maxExact ?? spec.max;
      if (min !== null && v < min) {
        return fail(msg('editMin', { min: messageNumber(min, ctx.locale) }));
      }
      if (max !== null && v > max) {
        return fail(msg('editMax', { max: messageNumber(max, ctx.locale) }));
      }
      if (spec.step !== null) {
        const base = spec.minExact ?? (spec.min === null ? BigInt(0) : null);
        if (whole !== null && base !== null && Number.isSafeInteger(spec.step)) {
          if ((whole - base) % BigInt(spec.step) !== BigInt(0)) {
            return fail(msg('editStep', { step: messageNumber(spec.step, ctx.locale) }));
          }
        } else {
          const steps = (number - (spec.min ?? 0)) / spec.step;
          if (Math.abs(steps - Math.round(steps)) > 1e-9 * Math.max(1, Math.abs(steps))) {
            return fail(msg('editStep', { step: messageNumber(spec.step, ctx.locale) }));
          }
        }
      }
      if (whole !== null && ctx.storage.kind === 'bigint') {
        // A BigInt array takes whole numbers exactly, beyond what a double can hold.
        value = whole;
      } else if (whole !== null && big !== null) {
        // A column of big integers keeps its kind: BigInt values, or strings of digits.
        value = big === 'bigint' ? whole : whole.toString();
      } else if (
        whole !== null &&
        !read.scientific &&
        ctx.storage.kind !== 'int' &&
        BigInt(number) !== whole
      ) {
        // Every digit was typed, a double would round them, and the place holds doubles.
        return fail(msg('editInexact'));
      } else if (whole === null && big !== null && Math.abs(number) > Number.MAX_SAFE_INTEGER) {
        // A fraction next to a whole part that large loses digits in a double.
        return fail(msg('editInexact'));
      } else {
        value = number;
      }
      break;
    }
    case 'date': {
      const text = String(raw).trim();
      if (text === '') {
        if (spec.required) return fail(msg('editRequired'));
        value = null;
        break;
      }
      const epoch = ISO_DAY.test(text) ? Date.parse(text) : NaN;
      if (epoch !== epoch) return fail(msg('editDate'));
      if (spec.min !== null && epoch < spec.min)
        return fail(msg('editDateMin', { min: isoDay(spec.min) }));
      if (spec.max !== null && epoch > spec.max) {
        return fail(msg('editDateMax', { max: isoDay(spec.max) }));
      }
      const old = ctx.oldValue;
      value =
        ctx.storage.kind !== 'any' || typeof old === 'number'
          ? epoch
          : old instanceof Date
            ? new Date(epoch)
            : text;
      break;
    }
    default: {
      const text = String(raw);
      if (spec.required && text.trim() === '') return fail(msg('editRequired'));
      if (text.length > spec.maxLength) {
        return fail(msg('editMaxLength', { max: String(spec.maxLength) }));
      }
      // The length rule above already keeps long text from a pattern; this is the backstop.
      if (
        spec.pattern &&
        text !== '' &&
        (text.length > MAX_PATTERN_INPUT || !spec.pattern.test(text))
      ) {
        return fail(spec.patternMessage || msg('editPattern'));
      }
      value = text;
    }
  }
  return toStorable(value, ctx.storage, msg);
}
