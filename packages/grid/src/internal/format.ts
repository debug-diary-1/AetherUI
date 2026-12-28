import type { AeGridFormat } from '../types.js';
import type { Col } from './contracts.js';
import { sparkText } from './cell-spec.js';
import { describe, warn } from './warn.js';

export const MAX_CELL_TEXT = 2000;
const STYLES = ['full', 'long', 'medium', 'short'];

function digits(value: unknown, what: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20) {
    return value;
  }
  warn(`${what} must be an integer from 0 to 20 and was ignored`);
  return undefined;
}

function fraction(raw: Record<string, unknown>, what: string) {
  let min = digits(raw.minimumFractionDigits, `${what}.minimumFractionDigits`);
  const max = digits(raw.maximumFractionDigits, `${what}.maximumFractionDigits`);
  if (min !== undefined && max !== undefined && min > max) min = max;
  const out: { minimumFractionDigits?: number; maximumFractionDigits?: number } = {};
  if (min !== undefined) out.minimumFractionDigits = min;
  if (max !== undefined) out.maximumFractionDigits = max;
  return out;
}

function oneOf<T extends string>(value: unknown, allowed: readonly string[], what: string) {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && allowed.includes(value)) return value as T;
  warn(`${what}: unknown value ${describe(value)} was ignored`);
  return undefined;
}

/** Copy a format into a known shape, dropping anything that is not understood. */
export function normalizeFormat(input: unknown, columnId: string): AeGridFormat | null {
  const what = `column "${columnId}".format`;
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    warn(`${what} must be an object such as { kind: "number" } and was ignored`);
    return null;
  }
  const raw = input as Record<string, unknown>;
  switch (raw.kind) {
    case 'number': {
      const format: AeGridFormat = { kind: 'number', ...fraction(raw, what) };
      if (typeof raw.useGrouping === 'boolean') format.useGrouping = raw.useGrouping;
      const notation = oneOf<'standard' | 'compact'>(
        raw.notation,
        ['standard', 'compact'],
        `${what}.notation`,
      );
      if (notation) format.notation = notation;
      return format;
    }
    case 'currency': {
      if (typeof raw.currency !== 'string' || !/^[A-Za-z]{3}$/.test(raw.currency)) {
        warn(`${what}.currency must be a three-letter ISO 4217 code; the format was ignored`);
        return null;
      }
      const format: AeGridFormat = {
        kind: 'currency',
        currency: raw.currency.toUpperCase(),
        ...fraction(raw, what),
      };
      const display = oneOf<'symbol' | 'narrowSymbol' | 'code' | 'name'>(
        raw.currencyDisplay,
        ['symbol', 'narrowSymbol', 'code', 'name'],
        `${what}.currencyDisplay`,
      );
      if (display) format.currencyDisplay = display;
      return format;
    }
    case 'percent':
      return { kind: 'percent', ...fraction(raw, what) };
    case 'date': {
      const format: AeGridFormat = { kind: 'date' };
      const dateStyle = oneOf<'full'>(raw.dateStyle, STYLES, `${what}.dateStyle`);
      const timeStyle = oneOf<'full'>(raw.timeStyle, STYLES, `${what}.timeStyle`);
      if (dateStyle) format.dateStyle = dateStyle;
      if (timeStyle) format.timeStyle = timeStyle;
      if (typeof raw.timeZone === 'string' && raw.timeZone.length <= 64) {
        format.timeZone = raw.timeZone;
      } else if (raw.timeZone !== undefined) {
        warn(`${what}.timeZone must be an IANA time zone name and was ignored`);
      }
      return format;
    }
    case 'boolean': {
      const format: AeGridFormat = { kind: 'boolean' };
      if (typeof raw.trueText === 'string') format.trueText = raw.trueText.slice(0, 100);
      if (typeof raw.falseText === 'string') format.falseText = raw.falseText.slice(0, 100);
      return format;
    }
    default:
      warn(`${what}: unknown kind ${describe(raw.kind)}; values are shown unformatted`);
      return null;
  }
}

/** Numeric reading of a cell value; NaN when it has none. */
export function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'string' || typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return NaN;
}

const BIG_INTEGER = /^[+-]?\d{16,}$/;

/** A value that is an integer too large for a double: a bigint, or a string of 16 or more digits. */
export function toBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && BIG_INTEGER.test(value)) {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }
  return null;
}

/** Epoch milliseconds of a date-like cell value; NaN when it has none. */
export function toEpoch(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value !== '') return Date.parse(value);
  return NaN;
}

function cap(text: string): string {
  return text.length > MAX_CELL_TEXT ? `${text.slice(0, MAX_CELL_TEXT)}…` : text;
}

function plain(value: unknown): string {
  switch (typeof value) {
    case 'string':
      return cap(value);
    case 'number':
    case 'boolean':
    case 'bigint':
      return String(value);
    case 'object':
      if (value instanceof Date)
        return value.getTime() === value.getTime() ? value.toISOString() : '';
      if (Array.isArray(value)) {
        return cap(
          value
            .slice(0, 50)
            .map((entry) => (entry !== null && typeof entry === 'object' ? '' : plain(entry)))
            .join(', '),
        );
      }
      return '';
    default:
      return '';
  }
}

type Formatter = { format(value: number): string };

/** Turns raw values into cell text through `Intl`, with one cached formatter per column. */
export class CellFormatter {
  private locale: string | undefined;
  private cache = new Map<string, Formatter | null>();

  /** Set the locale; an invalid tag falls back to the runtime default. */
  setLocale(locale: string | undefined): void {
    let next: string | undefined;
    if (typeof locale === 'string' && locale !== '') {
      try {
        next = Intl.getCanonicalLocales(locale)[0];
      } catch {
        warn(`locale ${describe(locale)} is not a valid language tag; using the default`);
      }
    }
    this.locale = next;
    this.cache.clear();
  }

  get resolvedLocale(): string | undefined {
    return this.locale;
  }

  /** Forget cached formatters (call when column definitions change). */
  reset(): void {
    this.cache.clear();
  }

  private whole: Intl.NumberFormat | null = null;
  private wholeLocale: string | undefined;

  /**
   * A whole number the grid itself shows (a row number), written like the numbers of the cells:
   * with the digits and the grouping of the locale.
   */
  count(value: number): string {
    if (!this.whole || this.wholeLocale !== this.locale) {
      this.wholeLocale = this.locale;
      this.whole = new Intl.NumberFormat(this.locale, { maximumFractionDigits: 0 });
    }
    return this.whole.format(value);
  }

  private formatter(col: Col): Formatter | null {
    let formatter = this.cache.get(col.id);
    if (formatter !== undefined) return formatter;
    formatter = null;
    const format = col.format;
    try {
      if (format && format.kind === 'date') {
        const options: Intl.DateTimeFormatOptions = {};
        if (format.dateStyle) options.dateStyle = format.dateStyle;
        if (format.timeStyle) options.timeStyle = format.timeStyle;
        if (!format.dateStyle && !format.timeStyle) options.dateStyle = 'medium';
        if (format.timeZone) options.timeZone = format.timeZone;
        formatter = new Intl.DateTimeFormat(this.locale, options);
      } else if (!format && col.type === 'date') {
        formatter = new Intl.DateTimeFormat(this.locale, { dateStyle: 'medium' });
      } else if (format && format.kind === 'number') {
        formatter = new Intl.NumberFormat(this.locale, {
          minimumFractionDigits: format.minimumFractionDigits,
          maximumFractionDigits:
            format.maximumFractionDigits === undefined
              ? undefined
              : Math.max(format.maximumFractionDigits, format.minimumFractionDigits ?? 0),
          useGrouping: format.useGrouping ?? true,
          notation: format.notation,
        });
      } else if (format && format.kind === 'currency') {
        formatter = new Intl.NumberFormat(this.locale, {
          style: 'currency',
          currency: format.currency,
          currencyDisplay: format.currencyDisplay,
          minimumFractionDigits: format.minimumFractionDigits,
          maximumFractionDigits: format.maximumFractionDigits,
        });
      } else if (format && format.kind === 'percent') {
        formatter = new Intl.NumberFormat(this.locale, {
          style: 'percent',
          minimumFractionDigits: format.minimumFractionDigits,
          maximumFractionDigits: format.maximumFractionDigits,
        });
      }
    } catch (error) {
      warn(`column "${col.id}": format rejected by Intl (${describe(String(error))})`);
      formatter = null;
      if (col.type === 'date' || (format && format.kind === 'date')) {
        // A rejected option (for example an unknown time zone) still leaves a readable date.
        formatter = new Intl.DateTimeFormat(this.locale, { dateStyle: 'medium' });
      }
    }
    this.cache.set(col.id, formatter);
    return formatter;
  }

  text(value: unknown, col: Col): string {
    if (value === null || value === undefined) return '';
    // Charts slice: a sparkline cell of points with an x is its points, `x: y`.
    if (col.cell && col.cell.kind === 'sparkline' && typeof value === 'object') {
      const points = sparkText(value, col.cell);
      if (points !== null) return cap(points);
    }
    const format = col.format;
    if (format && format.kind === 'boolean') {
      if (value === true) return format.trueText ?? 'true';
      if (value === false) return format.falseText ?? 'false';
      return plain(value);
    }
    const formatter = this.formatter(col);
    if (formatter) {
      const dateLike = format ? format.kind === 'date' : true;
      if (!dateLike) {
        const big = toBigInt(value);
        // Intl.NumberFormat formats bigint exactly.
        if (big !== null) return formatter.format(big as unknown as number);
      }
      const number = dateLike ? toEpoch(value) : toNumber(value);
      if (number === number && (dateLike ? Math.abs(number) <= 8.64e15 : true)) {
        return formatter.format(number);
      }
    }
    return plain(value);
  }
}
