/**
 * Richer editors as data: the editor kinds and keys this slice adds on top of `edit-spec.ts`
 * (`richSelect`, `datetime`, `time`, `checkbox`; `spinner`, `precision`, percent and currency
 * aware numbers; `optionsFrom`), their validation, and the rules that hold a value to them.
 * Nothing here touches the DOM; `editor-widgets.ts` builds the controls.
 *
 * A richer editor is an `EditorSpec` of a base kind with `extra` set: `richSelect` is a `select`,
 * `datetime` a `date`, `time` a `text`, `checkbox` a `boolean`. Code that knows nothing about
 * this slice therefore still treats the column sensibly.
 */
import type { AeGridColumnType } from '../types.js';
import { normalizeRef } from './components.js';
import type { ComponentRef } from './components.js';
import { normalizeEditor, parseEdit, formatEditNumber } from './edit-spec.js';
import { sameValue, toStorable } from './edit-spec.js';
import type { EditorOption, EditorSpec, OptionValue, ParseContext, Parsed } from './edit-spec.js';
import { toEpoch } from './format.js';
import { defaultMsg } from './messages.js';
import { describe, warn } from './warn.js';

/** Choices of one `richSelect` (the list is virtualized, so this is a memory bound). */
export const MAX_RICH_OPTIONS = 100_000;
/** Choices one answer to an options request may carry. */
export const MAX_PROVIDED_OPTIONS = 10_000;
const MAX_SELECT_OPTIONS = 1_000;
const MAX_LABEL = 200;
/**
 * Characters of a choice's label that typing in a `richSelect` searches. The list shows the first
 * `MAX_LABEL` of them; a label is not copied for the rest (see `RichOption.whole`).
 */
export const MAX_SEARCH_TEXT = 10_000;
const MAX_DESCRIPTION = 300;
const MAX_MAP_KEYS = 1_000;
const MAX_MAP_OPTIONS = 100_000;
/** Values one cell of a `multiple` editor holds at most. */
export const MAX_MULTIPLE = 200;
const MAX_CUSTOM_LENGTH = 1_000;
const TONES = ['positive', 'negative', 'warning', 'info', 'muted'];

export interface RichOption extends EditorOption {
  readonly description: string;
  readonly group: string;
  readonly tone: string | null;
  /** The label in lower case: what typed and pasted text is compared with. */
  readonly lower: string;
  /**
   * The text of a label that is longer than what the list shows, up to `MAX_SEARCH_TEXT`
   * characters and as it was given, so that typing finds what stands in the part that is cut;
   * '' for a label that is shown whole. It is the caller's string (or a slice of it), not a copy.
   */
  readonly whole: string;
}

export interface EditorExtra {
  /** The control `editor-widgets.ts` builds; null when the base control is used as it is. */
  readonly widget: 'number' | 'richSelect' | 'date' | 'datetime' | 'time' | null;
  /** `kind: 'checkbox'`: Space on the cell toggles the value without opening an editor. */
  readonly toggle: boolean;
  readonly spinner: boolean;
  /** Fraction digits the stored number is rounded to. */
  readonly precision: number | null;
  readonly style: 'decimal' | 'percent' | 'currency';
  readonly currency: string;
  readonly rich: readonly RichOption[];
  readonly allowCustom: boolean;
  readonly multiple: boolean;
  readonly asyncOptions: boolean;
  /** Options chosen by another field of the row: the field, and one derived spec per value. */
  readonly optionsFrom: {
    readonly field: string;
    readonly map: ReadonlyMap<string, EditorSpec>;
  } | null;
  /** Bounds of a `time` editor as `HH:mm[:ss]`. */
  readonly minTime: string;
  readonly maxTime: string;
  /**
   * Components slice: `kind: 'custom'`, the registered editor to show instead of the control of
   * the column's type, which stays the editor's description (and what is used when the component
   * may not run).
   */
  readonly custom: ComponentRef | null;
}

const NO_EXTRA: EditorExtra = {
  widget: null,
  toggle: false,
  spinner: false,
  precision: null,
  style: 'decimal',
  currency: '',
  rich: [],
  allowCustom: false,
  multiple: false,
  asyncOptions: false,
  optionsFrom: null,
  minTime: '',
  maxTime: '',
  custom: null,
};

const fail = (message: string): Parsed => ({ ok: false, message });
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Validate a list of choices: plain values or `{ value, label?, description?, group?, tone? }`. */
export function normalizeRichOptions(input: unknown, what: string, max: number): RichOption[] {
  if (!Array.isArray(input)) {
    if (input !== undefined && input !== null) warn(`${what} must be an array and was ignored`);
    return [];
  }
  if (input.length > max)
    warn(`${what} has ${input.length} entries; only the first ${max} are used`);
  const out: RichOption[] = [];
  const seen = new Set<unknown>();
  let ignored = 0;
  const count = Math.min(input.length, max);
  for (let i = 0; i < count; i++) {
    const entry = input[i] as unknown;
    let value: unknown = entry;
    let fields: Record<string, unknown> = {};
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      fields = entry as Record<string, unknown>;
      value = fields.value;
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
    const text = (field: unknown, limit: number): string =>
      typeof field === 'string' || typeof field === 'number' ? String(field).slice(0, limit) : '';
    const whole =
      text(fields.label, MAX_SEARCH_TEXT) ||
      (value === null ? '' : String(value).slice(0, MAX_SEARCH_TEXT));
    const label = whole.slice(0, MAX_LABEL);
    out.push({
      value: value as OptionValue,
      label,
      description: text(fields.description, MAX_DESCRIPTION),
      group: text(fields.group, MAX_LABEL),
      tone: TONES.includes(fields.tone as string) ? (fields.tone as string) : null,
      lower: label.toLowerCase(),
      whole: whole.length > MAX_LABEL ? whole : '',
    });
  }
  if (ignored) warn(`${what}: ${ignored} unusable or repeated entries were ignored`);
  return out;
}

function flag(raw: Record<string, unknown>, key: string, what: string): boolean {
  const value = raw[key];
  if (value === undefined) return false;
  if (typeof value === 'boolean') return value;
  warn(`${what}.${key} must be a boolean and was ignored`);
  return false;
}

function timeBound(value: unknown, what: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' && TIME.test(value)) return value;
  warn(`${what} must be a time such as "09:30" and was ignored`);
  return '';
}

/**
 * The validated editor of a column: `normalizeEditor` for everything `edit-spec.ts` knows, plus
 * the kinds and keys of this slice. `format` is the column's raw `format` (percent and currency
 * columns read numbers accordingly).
 */
export function richEditor(
  input: unknown,
  columnId: string,
  type: AeGridColumnType,
  format: unknown,
): EditorSpec {
  const what = `column "${columnId}".editor`;
  const raw =
    input !== null && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;
  const asked = raw ? raw.kind : undefined;
  const fromRaw = raw && raw.optionsFrom !== undefined ? raw.optionsFrom : null;
  const rich = asked === 'richSelect';
  const choice = rich || (asked === 'select' && fromRaw !== null);
  // The base kind the rest of the grid sees; the base normalizer validates the shared keys.
  let baseInput: unknown = input;
  if (raw) {
    const base: Record<string, unknown> = { ...raw };
    // Components slice: a registered editor sits on the editor of the column's type.
    if (asked === 'custom') delete base.kind;
    if (choice || asked === 'time') base.kind = 'text';
    else if (asked === 'datetime') base.kind = 'date';
    else if (asked === 'checkbox') base.kind = 'boolean';
    if (asked === 'time') {
      delete base.min;
      delete base.max;
    }
    baseInput = base;
  }
  let spec = normalizeEditor(baseInput, columnId, type);
  const extra: { -readonly [K in keyof EditorExtra]: EditorExtra[K] } = { ...NO_EXTRA };
  let used = false;

  if (choice && raw) {
    const options = normalizeRichOptions(
      raw.options,
      `${what}.options`,
      rich ? MAX_RICH_OPTIONS : MAX_SELECT_OPTIONS,
    );
    extra.asyncOptions = rich && flag(raw, 'asyncOptions', what);
    const dependent = optionsFrom(fromRaw, what, rich);
    if (options.length === 0 && !extra.asyncOptions && !dependent) {
      warn(`${what}: a "${String(asked)}" editor needs options; using "${type}"`);
    } else {
      spec = { ...spec, kind: 'select', options };
      extra.rich = options;
      if (rich) {
        extra.widget = 'richSelect';
        extra.allowCustom = flag(raw, 'allowCustom', what);
        extra.multiple = flag(raw, 'multiple', what);
      }
      // One derived spec per value of the other field: the same editor with other choices.
      if (dependent) {
        const map = new Map<string, EditorSpec>();
        for (const [key, list] of dependent.map) {
          map.set(key, {
            ...spec,
            options: list,
            extra: { ...extra, rich: list, optionsFrom: null },
          });
        }
        extra.optionsFrom = { field: dependent.field, map };
      }
      used = true;
    }
  } else if (fromRaw !== null) {
    warn(`${what}.optionsFrom needs kind "select" or "richSelect" and was ignored`);
  }

  if (spec.kind === 'number') {
    const style =
      format !== null && typeof format === 'object'
        ? (format as Record<string, unknown>).kind
        : undefined;
    if (style === 'percent') extra.style = 'percent';
    else if (style === 'currency') {
      extra.style = 'currency';
      const code = (format as Record<string, unknown>).currency;
      extra.currency = typeof code === 'string' ? code.slice(0, 3) : '';
    }
    if (raw) {
      extra.spinner = flag(raw, 'spinner', what);
      if (raw.precision !== undefined) {
        if (typeof raw.precision === 'number' && Number.isFinite(raw.precision)) {
          extra.precision = Math.min(15, Math.max(0, Math.floor(raw.precision)));
          if (extra.precision !== raw.precision) {
            warn(`${what}.precision ${describe(raw.precision)} was clamped to ${extra.precision}`);
          }
        } else warn(`${what}.precision must be a number of fraction digits and was ignored`);
      }
    }
    if (extra.style !== 'decimal' || extra.spinner || extra.precision !== null) {
      extra.widget = 'number';
      used = true;
    }
  } else if (spec.kind === 'date' && !choice) {
    // Every date editor gets the calendar; `datetime` also edits the time of day.
    extra.widget = asked === 'datetime' ? 'datetime' : 'date';
    used = true;
  } else if (asked === 'time' && raw) {
    extra.widget = 'time';
    extra.minTime = timeBound(raw.min, `${what}.min`);
    extra.maxTime = timeBound(raw.max, `${what}.max`);
    if (extra.minTime && extra.maxTime && extra.minTime > extra.maxTime) {
      warn(`${what}: min is later than max; min was ignored`);
      extra.minTime = '';
    }
    used = true;
  } else if (asked === 'checkbox') {
    extra.toggle = true;
    used = true;
  }
  // Components slice.
  if (asked === 'custom' && raw) {
    const ref = normalizeRef({ kind: 'custom', name: raw.name, params: raw.params }, what);
    if (ref) {
      extra.custom = ref;
      used = true;
    }
  }
  return used ? { ...spec, extra } : spec;
}

function optionsFrom(
  input: unknown,
  what: string,
  rich: boolean,
): { field: string; map: Map<string, RichOption[]> } | null {
  if (input === null || input === undefined) return null;
  const raw =
    typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  const field = raw ? raw.field : undefined;
  const mapRaw = raw ? raw.map : undefined;
  if (
    typeof field !== 'string' ||
    field === '' ||
    mapRaw === null ||
    typeof mapRaw !== 'object' ||
    Array.isArray(mapRaw)
  ) {
    warn(`${what}.optionsFrom must be { field, map: { value: options } } and was ignored`);
    return null;
  }
  const map = new Map<string, RichOption[]>();
  let total = 0;
  for (const key of Object.keys(mapRaw as object)) {
    if (map.size >= MAX_MAP_KEYS || total >= MAX_MAP_OPTIONS) {
      warn(`${what}.optionsFrom.map is too large; the rest was ignored`);
      break;
    }
    const options = normalizeRichOptions(
      (mapRaw as Record<string, unknown>)[key],
      `${what}.optionsFrom.map[${describe(key)}]`,
      Math.min(rich ? MAX_RICH_OPTIONS : MAX_SELECT_OPTIONS, MAX_MAP_OPTIONS - total),
    );
    total += options.length;
    map.set(key.slice(0, MAX_LABEL), options);
  }
  return { field: field.slice(0, MAX_LABEL), map };
}

/**
 * The editor of one row: with `optionsFrom`, the choices that belong to the row's value of the
 * other field (the editor's own `options` when the map has none for it).
 */
export function rowSpec(spec: EditorSpec, read: (field: string) => unknown): EditorSpec {
  const from = spec.extra ? spec.extra.optionsFrom : null;
  if (!from) return spec;
  const key = read(from.field);
  const found = key === null || key === undefined ? undefined : from.map.get(String(key));
  return found ?? spec;
}

// ---------------------------------------------------------------- numbers

interface NumberMarks {
  percent: string[];
  currency: string[];
}

const marksCache = new Map<string, NumberMarks>();

/** The percent sign and the ways a currency is written in a locale, for stripping them. */
function numberMarks(locale: string | undefined, currency: string): NumberMarks {
  const key = `${locale ?? ''}|${currency}`;
  let marks = marksCache.get(key);
  if (marks) return marks;
  marks = { percent: ['%', '\u066a'], currency: [] };
  const parts = (options: Intl.NumberFormatOptions): Intl.NumberFormatPart[] => {
    try {
      return new Intl.NumberFormat(locale || undefined, options).formatToParts(1);
    } catch {
      return [];
    }
  };
  for (const part of parts({ style: 'percent' })) {
    if (part.type === 'percentSign' && !marks.percent.includes(part.value)) {
      marks.percent.push(part.value);
    }
  }
  if (currency) {
    marks.currency.push(currency);
    for (const display of ['symbol', 'narrowSymbol', 'name'] as const) {
      for (const part of parts({ style: 'currency', currency, currencyDisplay: display })) {
        const value = part.value.trim();
        if (part.type === 'currency' && value && !marks.currency.includes(value)) {
          marks.currency.push(value);
        }
      }
    }
    // Longest first, so "US$" goes before "$".
    marks.currency.sort((a, b) => b.length - a.length);
  }
  if (marksCache.size > 50) marksCache.clear();
  marksCache.set(key, marks);
  return marks;
}

/** A number moved by `places` decimal places without binary rounding noise (12.5 → 0.125). */
function shift(value: number, places: number): number {
  if (!Number.isFinite(value) || value === 0) return value;
  const [mantissa, exponent] = value.toExponential().split('e');
  return Number(`${mantissa}e${Number(exponent) + places}`);
}

function round(value: number, places: number): number {
  return shift(Math.round(shift(value, places)), -places);
}

/**
 * A number as a number editor shows it: every digit, the locale's decimal separator. With
 * `percent` (the editor of a column whose format is a percentage) it is the number of percent:
 * 0.25 is shown as 25, which is what a bare number typed there means.
 */
export function richNumberText(
  value: unknown,
  locale: string | undefined,
  percent = false,
): string {
  const shown =
    percent && typeof value === 'number' && Number.isFinite(value) ? round(value * 100, 10) : value;
  return formatEditNumber(shown, locale);
}

/**
 * Read a number typed (`typed`) or pasted into a column with a richer number editor. A percent
 * sign, as the locale writes it and wherever it stands, divides by 100 (`12,5 %` is 0.125); in a
 * currency column the currency's symbol, code or name may stand before or after the number.
 * `precision` rounds the stored number.
 */
export function parseRichNumber(
  spec: EditorSpec,
  text: string,
  ctx: ParseContext,
  typed = false,
): Parsed {
  const extra = spec.extra ?? NO_EXTRA;
  let s = text.trim();
  if (s !== '' && s.length <= 200) {
    const marks = numberMarks(ctx.locale, extra.currency);
    // Typed into the editor of a percent column, a bare number is a number of percent: 12 is
    // 12 %, stored as 0.12. A value that comes without an editor (a paste, a fill) is the
    // number itself unless it carries a percent sign, so a copied 0.12 is pasted as 0.12.
    let percent = typed && extra.style === 'percent';
    for (const sign of marks.percent) {
      if (s.includes(sign)) {
        percent = true;
        s = s.split(sign).join('').trim();
      }
    }
    if (extra.style === 'currency') {
      const lower = s.toLowerCase();
      for (const mark of marks.currency) {
        const at = lower.indexOf(mark.toLowerCase());
        if (at >= 0) {
          s = (s.slice(0, at) + s.slice(at + mark.length)).trim();
          break;
        }
      }
    }
    // The base number rules read a trailing percent sign.
    if (percent) s += '%';
  }
  // Everything else (the locale's separators, bounds, step, what the column can store, exact
  // integers) is the base editor's: this only prepares the text for it.
  const parsed = parseEdit(spec, s, ctx);
  if (!parsed.ok || extra.precision === null || typeof parsed.value !== 'number') return parsed;
  const rounded = round(parsed.value, extra.precision);
  return rounded === parsed.value
    ? parsed
    : toStorable(rounded, ctx.storage, ctx.msg ?? defaultMsg);
}

/**
 * The next value of a spinner: `steps` steps up or down from `current`, on the grid of `step`
 * (counted from `min`, or 0) and inside `min` and `max`. A value between two steps moves to the
 * next one in that direction, as a native number input does.
 */
export function spin(spec: EditorSpec, current: number, steps: number): number {
  const extra = spec.extra ?? NO_EXTRA;
  const unit = spec.step ?? (extra.style === 'percent' ? 0.01 : 1);
  const base = spec.min ?? 0;
  const from = current === current ? current : base;
  const at = (from - base) / unit;
  const slack = 1e-9 * Math.max(1, Math.abs(at));
  const index = (steps > 0 ? Math.floor(at + slack) : Math.ceil(at - slack)) + steps;
  let next = round(base + index * unit, 12);
  if (spec.max !== null && next > spec.max) {
    next = round(base + Math.floor((spec.max - base) / unit + slack) * unit, 12);
  }
  if (spec.min !== null && next < spec.min) next = spec.min;
  return next;
}

// ---------------------------------------------------------------- choices

function findOption(options: readonly RichOption[], value: unknown, text: string) {
  const lower = text.toLowerCase();
  let byLabel: RichOption | undefined;
  for (const option of options) {
    if (sameValue(option.value, value) && value !== null && value !== undefined && value !== '') {
      return option;
    }
    if (!byLabel && text !== '' && (String(option.value) === text || option.lower === lower)) {
      byLabel = option;
    }
  }
  return byLabel;
}

/** One value against the choices: the option's value, a custom value, or undefined (refused). */
export function choiceValue(spec: EditorSpec, value: unknown, text: string): unknown {
  const extra = spec.extra ?? NO_EXTRA;
  const option = findOption(extra.rich, value, text);
  if (option) return option.value;
  // Choices that only the page knows cannot be checked here.
  const open = extra.allowCustom || (extra.asyncOptions && extra.rich.length === 0);
  if (!open) return undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const custom = (typeof value === 'string' ? value : text).trim();
  return custom === '' || custom.length > MAX_CUSTOM_LENGTH ? undefined : custom;
}

function sameList(a: unknown, b: readonly unknown[]): boolean {
  return Array.isArray(a) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
}

/** The values of a `multiple` editor as stored: an array, the old one when nothing changed. */
export function multipleValue(
  spec: EditorSpec,
  values: readonly unknown[],
  ctx: ParseContext,
): Parsed {
  const msg = ctx.msg ?? defaultMsg;
  if (values.length === 0) {
    if (spec.required) return fail(msg('editRequired'));
    const old = ctx.oldValue;
    return toStorable(Array.isArray(old) ? (old.length === 0 ? old : []) : null, ctx.storage, msg);
  }
  if (ctx.storage.kind !== 'any') return fail(msg('editCannotStore'));
  return {
    ok: true,
    value: sameList(ctx.oldValue, values) ? ctx.oldValue : values.slice(0, MAX_MULTIPLE),
  };
}

// ---------------------------------------------------------------- dates and times

/** `YYYY-MM-DDTHH:mm[:ss]` (UTC) of a date-like value, for a `datetime-local` control. */
export function toLocalDateTime(value: unknown): string {
  const epoch = toEpoch(value);
  if (epoch !== epoch || Math.abs(epoch) > 8.64e15) return '';
  const iso = new Date(epoch).toISOString();
  if (!/^\d{4}-/.test(iso)) return '';
  return iso.slice(17, 19) === '00' ? iso.slice(0, 16) : iso.slice(0, 19);
}

function dateTimeValue(spec: EditorSpec, text: string, ctx: ParseContext): Parsed {
  const msg = ctx.msg ?? defaultMsg;
  const s = text.trim();
  if (s === '')
    return spec.required ? fail(msg('editRequired')) : toStorable(null, ctx.storage, msg);
  const epoch = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(s)
    ? Date.parse(`${s}Z`)
    : NaN;
  if (epoch !== epoch) return fail(msg('editDate'));
  const shown = (bound: number) => toLocalDateTime(bound).replace('T', ' ');
  if (spec.min !== null && epoch < spec.min)
    return fail(msg('editDateMin', { min: shown(spec.min) }));
  if (spec.max !== null && epoch > spec.max)
    return fail(msg('editDateMax', { max: shown(spec.max) }));
  const old = ctx.oldValue;
  const value =
    ctx.storage.kind !== 'any' || typeof old === 'number'
      ? epoch
      : old instanceof Date
        ? new Date(epoch)
        : new Date(epoch).toISOString();
  return toStorable(value, ctx.storage, msg);
}

function timeValue(spec: EditorSpec, text: string, ctx: ParseContext): Parsed {
  const msg = ctx.msg ?? defaultMsg;
  const extra = spec.extra ?? NO_EXTRA;
  const s = text.trim();
  if (s === '') return spec.required ? fail(msg('editRequired')) : toStorable('', ctx.storage, msg);
  if (!TIME.test(s)) return fail(msg('editTime'));
  if (extra.minTime && s < extra.minTime) return fail(msg('editDateMin', { min: extra.minTime }));
  if (extra.maxTime && s > extra.maxTime) return fail(msg('editDateMax', { max: extra.maxTime }));
  return toStorable(s, ctx.storage, msg);
}

/** The text of a richer date or time control, validated and turned into the value to store. */
export function parseRichText(spec: EditorSpec, text: string, ctx: ParseContext): Parsed | null {
  const widget = spec.extra ? spec.extra.widget : null;
  if (widget === 'number') return parseRichNumber(spec, text, ctx, true);
  if (widget === 'datetime') return dateTimeValue(spec, text, ctx);
  if (widget === 'time') return timeValue(spec, text, ctx);
  return null;
}

/**
 * Hold a value the user gave a cell without an editor (a paste, a fill, Delete, a batch commit)
 * to the rules of a richer editor. Null when the base rules of `edit-spec.ts` apply.
 */
export function validateRich(
  spec: EditorSpec,
  value: unknown,
  text: string,
  ctx: ParseContext,
): Parsed | null {
  const extra = spec.extra;
  if (!extra) return null;
  const msg = ctx.msg ?? defaultMsg;
  const empty = value === null || value === undefined || value === '';
  switch (extra.widget) {
    case 'number':
      return parseRichNumber(
        spec,
        empty ? '' : typeof value === 'number' ? richNumberText(value, ctx.locale) : text,
        ctx,
      );
    case 'datetime':
      return dateTimeValue(
        spec,
        empty ? '' : toLocalDateTime(value) || text.replace(' ', 'T').replace(/Z$/, ''),
        ctx,
      );
    case 'time':
      return timeValue(spec, empty ? '' : typeof value === 'string' ? value : text, ctx);
    case 'richSelect': {
      if (extra.multiple) {
        const parts: unknown[] = Array.isArray(value)
          ? value.slice(0, MAX_MULTIPLE)
          : empty
            ? []
            : text
                .split(',')
                .map((part) => part.trim())
                .filter(Boolean)
                .slice(0, MAX_MULTIPLE);
        const values: unknown[] = [];
        for (const part of parts) {
          const one = choiceValue(spec, part, typeof part === 'string' ? part : String(part ?? ''));
          if (one === undefined) return fail(msg('editNotAChoice'));
          if (!values.some((v) => sameValue(v, one))) values.push(one);
        }
        return multipleValue(spec, values, ctx);
      }
      if (empty)
        return spec.required ? fail(msg('editRequired')) : toStorable(null, ctx.storage, msg);
      const one = choiceValue(spec, value, text);
      return one === undefined ? fail(msg('editNotAChoice')) : toStorable(one, ctx.storage, msg);
    }
    default:
      return null;
  }
}
