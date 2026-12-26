/**
 * Cell editing as data: validation of a column's `editor` JSON, parsing of what the user typed
 * (with the grid's locale) and the rules that decide whether a value may be stored.
 * Nothing here touches the DOM or the grid; `editing.ts` is the only caller besides `columns.ts`.
 */
import { defaultMsg, type Msg } from './messages.js';
import type { AeGridColumnType, AeGridEditorKind } from '../types.js';
import { toEpoch } from './format.js';
import { describe, warn } from './warn.js';
import type { EditorExtra } from './editors-spec.js';

export const MAX_EDITOR_OPTIONS = 1000;
const MAX_LABEL = 200;
const MAX_PATTERN = 256;
/** Text checked against a `pattern` is never longer than this, which bounds the regex work. */
export const MAX_PATTERN_INPUT = 256;
const DEFAULT_MAX_LENGTH = 10_000;
const MAX_MAX_LENGTH = 100_000;
/** Combinations of repetition lengths and alternatives a pattern may have (see `isSafePattern`). */
const MAX_PATTERN_WAYS = 2 ** 20;
/** What an open-ended or wide repetition counts as: text checked against a pattern is short. */
const WIDE_REPETITION = 64;

const KINDS: readonly AeGridEditorKind[] = ['text', 'number', 'date', 'boolean', 'select'];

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
  readonly step: number | null;
  readonly maxLength: number;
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
      step: null,
      maxLength: DEFAULT_MAX_LENGTH,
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

function quantifierAt(source: string, at: number): Quantifier | null {
  const ch = source[at];
  let q: Quantifier | null = null;
  if (ch === '*') q = { min: 0, max: Infinity, length: 1 };
  else if (ch === '+') q = { min: 1, max: Infinity, length: 1 };
  else if (ch === '?') q = { min: 0, max: 1, length: 1 };
  else if (ch === '{') {
    const match = /^\{(\d{1,6})(,(\d{0,6}))?\}/.exec(source.slice(at, at + 16));
    if (!match) return null;
    const min = Number(match[1]);
    const max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
    q = { min, max, length: match[0].length };
  }
  // A trailing "?" makes the quantifier lazy; it repeats just the same.
  if (q && source[at + q.length] === '?') q.length++;
  return q;
}

/**
 * Whether a pattern can be matched in bounded time. A backtracking matcher can try every
 * combination of the lengths its optional and repeated parts may take, so the check multiplies
 * those choices and refuses a pattern whose product exceeds `MAX_PATTERN_WAYS`:
 *
 * - a part that may repeat counts once per length it can take (`a?` 2, `\d{1,3}` 3), an
 *   open-ended or wide one (`+`, `*`, `{2,}`, `{0,99}`) as 64;
 * - a group with alternatives counts once per alternative;
 * - a repeated group that contains a repetition of variable length or an alternation
 *   (`(a+)+`, `(a|ab)*`, `(a?){20}`) is refused outright, as are backreferences.
 *
 * Three open-ended repetitions pass, four do not; twenty optional parts pass, twenty-one do not.
 * The check is conservative: it also refuses some harmless patterns.
 */
export function isSafePattern(source: string): boolean {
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
    if (!q) {
      if (groupVariable) top().variable = true;
      return true;
    }
    i += q.length;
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
      // \p{..} and \u{..}: skip the braced argument so it is not read as a quantifier.
      if ((next === 'p' || next === 'P' || next === 'u') && source[i] === '{') {
        const close = source.indexOf('}', i);
        if (close < 0) return false;
        i = close + 1;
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
        const head = /^\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>)/.exec(source.slice(i, i + 64));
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
    } else if (ch === '*' || ch === '+' || ch === '?') {
      // A quantifier with nothing to repeat: the pattern does not compile anyway.
      return false;
    } else {
      i++;
      if (!afterAtom(null)) return false;
    }
  }
  return groups.length === 1 && ways * groups[0].alternatives <= MAX_PATTERN_WAYS;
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
  const whole = `^(?:${value})$`;
  let compiled: RegExp | null = null;
  for (const flags of ['u', '']) {
    try {
      compiled = new RegExp(whole, flags);
      break;
    } catch {
      // Try without the unicode flag: hand-written patterns often contain identity escapes.
    }
  }
  if (!compiled) {
    warn(`${what}.pattern ${describe(value)} is not a valid regular expression and was ignored`);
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
  if (Number.isFinite(number)) return number;
  warn(
    `${what} must be ${kind === 'date' ? 'an ISO date or epoch milliseconds' : 'a finite number'} and was ignored`,
  );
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
  if (min !== null && max !== null && min > max) {
    warn(`${what}: min is greater than max; min was ignored`);
    min = null;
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
  return { kind, options, min, max, step, maxLength, required, pattern, patternMessage };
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
  else if (typeof value === 'bigint') number = Number(value);
  else if (typeof value === 'string' && value.trim() !== '' && value.length <= 64) {
    number = Number(value);
    if (number !== number) return fail(msg('editNumber'));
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

/**
 * Read a number as people type it in `locale`: the locale's decimal separator, optional grouping
 * in its proper places, the locale's digits, a leading sign, an optional exponent and an optional
 * trailing percent sign (`"25%"` is 0.25). Returns NaN for anything else; never guesses.
 */
export function parseLocaleNumber(text: string, locale: string | undefined): number {
  const syntax = numberSyntax(locale);
  let s = typed(text).trim();
  if (s === '' || s.length > 64) return NaN;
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
  if (!exponent) return NaN;
  let mantissa = exponent[1];
  // A plain "." is accepted as the decimal separator wherever it cannot be a grouping separator.
  const decimal = mantissa.includes(syntax.decimal) || syntax.group === '.' ? syntax.decimal : '.';
  let fraction = '';
  const at = mantissa.lastIndexOf(decimal);
  if (at >= 0) {
    fraction = mantissa.slice(at + decimal.length);
    mantissa = mantissa.slice(0, at);
  }
  if (!/^\d*$/.test(fraction)) return NaN;
  if (syntax.group && mantissa.includes(syntax.group)) {
    const g = escapeRegExp(syntax.group);
    const grouped = new RegExp(
      syntax.pairs ? `^\\d{1,3}(?:${g}\\d{2})*${g}\\d{3}$` : `^\\d{1,3}(?:${g}\\d{3})+$`,
    );
    if (!grouped.test(mantissa)) return NaN;
    mantissa = mantissa.split(syntax.group).join('');
  }
  if (!/^\d*$/.test(mantissa) || (mantissa === '' && fraction === '')) return NaN;
  let number = Number(`${mantissa || '0'}.${fraction || '0'}e${exponent[2] ?? '0'}`);
  if (!Number.isFinite(number)) return NaN;
  if (percent) number /= 100;
  return negative ? -number : number;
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

const messageNumber = (value: number, locale: string | undefined) =>
  numberFormat(locale, { maximumFractionDigits: 20 }).format(value);

const isoDay = (epoch: number) => new Date(epoch).toISOString().slice(0, 10);

export interface ParseContext {
  locale: string | undefined;
  /** Localisation slice: the grid's messages; the defaults when absent. */
  msg?: Msg;
  storage: Storage;
  /** The cell's current value: dates and booleans are written back in the form it has. */
  oldValue: unknown;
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
      const number = parseLocaleNumber(text, ctx.locale);
      if (number !== number) return fail(msg('editNumber'));
      if (spec.min !== null && number < spec.min) {
        return fail(msg('editMin', { min: messageNumber(spec.min, ctx.locale) }));
      }
      if (spec.max !== null && number > spec.max) {
        return fail(msg('editMax', { max: messageNumber(spec.max, ctx.locale) }));
      }
      if (spec.step !== null) {
        const steps = (number - (spec.min ?? 0)) / spec.step;
        if (Math.abs(steps - Math.round(steps)) > 1e-9 * Math.max(1, Math.abs(steps))) {
          return fail(msg('editStep', { step: messageNumber(spec.step, ctx.locale) }));
        }
      }
      // A BigInt array takes whole numbers exactly, beyond what a double can hold.
      value =
        ctx.storage.kind === 'bigint' && /^[+-]?\d{1,30}$/.test(text.trim()) ? text.trim() : number;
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
      if (text.length > spec.maxLength)
        return fail(msg('editMaxLength', { max: String(spec.maxLength) }));
      if (spec.pattern && text !== '' && !spec.pattern.test(text)) {
        return fail(spec.patternMessage || msg('editPattern'));
      }
      value = text;
    }
  }
  return toStorable(value, ctx.storage, msg);
}
