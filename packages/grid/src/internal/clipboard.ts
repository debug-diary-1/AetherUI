/**
 * Clipboard formats: cells to tab-separated text and an HTML table, and pasted text back to a
 * block of strings and to typed values. Pure functions; the range layer does the wiring.
 */
import type { AeGridPasteRejection } from '../types.js';
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import { cellValue, formattedText, guardFormula, rawText } from './cell-io.js';
import type { Col } from './contracts.js';
import { BlockSpans } from './export-extras.js';

/** Characters after which the text for the clipboard is cut (V8 strings end near 2^29). */
export const MAX_COPY_CHARS = 2 ** 28;

const NEEDS_QUOTES = /["\t\n\r]/;

/** One field of tab-separated text, quoted the way spreadsheets expect. */
export function tsvField(text: string): string {
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const HTML_SPECIAL = /[&<>"\n\r]/;

function htmlText(text: string): string {
  if (!HTML_SPECIAL.test(text)) return text;
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r\n|\r|\n/g, '<br>');
}

export interface ClipboardWriterOptions {
  raw: boolean;
  headers: boolean;
  html: boolean;
  guard: boolean;
}

/**
 * Collects rows as tab-separated lines (and table rows). Text is kept in pieces of bounded size,
 * so a large copy never builds its result by appending to one ever-growing string.
 */
export class ClipboardWriter implements RowSink {
  private textParts: string[] = [];
  private htmlParts: string[] = [];
  private text = '';
  private html = '';
  private first = true;
  private headed: Block | null = null;
  chars = 0;
  cells = 0;

  constructor(
    private readonly snapshot: CellSnapshot,
    private readonly options: ClipboardWriterOptions,
  ) {}

  private line(fields: string[], tag: 'td' | 'th'): void {
    const line = (this.first ? '' : '\n') + fields.join('\t');
    this.first = false;
    this.text += line;
    this.chars += line.length;
    if (this.text.length > 65536) {
      this.textParts.push(this.text);
      this.text = '';
    }
    if (this.options.html) {
      let row = '<tr>';
      const texts = this.cellTexts;
      const spans = this.spanned ? this.spans : null;
      for (let k = 0; k < texts.length; k++) {
        if (!spans) {
          row += `<${tag}>${htmlText(texts[k])}</${tag}>`;
          continue;
        }
        // Cell spanning slice: a spanning cell says how far it reaches; what it covers is left out.
        const down = spans.rows[k];
        const across = spans.cols[k];
        if (down === 0) continue;
        row += `<${tag}${down > 1 ? ` rowspan="${down}"` : ''}${across > 1 ? ` colspan="${across}"` : ''}>${htmlText(texts[k])}</${tag}>`;
      }
      this.html += `${row}</tr>`;
      if (this.html.length > 65536) {
        this.htmlParts.push(this.html);
        this.html = '';
      }
    }
  }

  private cellTexts: string[] = [];
  /** Cell spanning slice: the spanning cells of the rows, when the table is written. */
  private spans: BlockSpans | null | undefined;
  /** Whether a cell of the row being written spans. */
  private spanned = false;

  row(sourceIndex: number, block: Block, viewIndex = -1): boolean {
    const { snapshot, options } = this;
    // Refuse the row that would pass the limit, so the rows counted are the rows written.
    if (this.chars >= MAX_COPY_CHARS) return false;
    if (this.headed === null && (options.headers || snapshot.groupLines)) {
      // Headers come from the first block; later blocks are stacked under it.
      this.headed = block;
      const lines = snapshot.groupLines ? snapshot.groupLines(block) : [];
      if (options.headers) lines.push(block.cols.map((col) => col.header));
      for (const texts of lines) {
        // Group headers and column headers are text from column definitions or, in a pivot, from
        // the data. The HTML table is written from `cellTexts`, so the guard covers both flavours.
        this.cellTexts = texts.map((text) => (options.guard ? guardFormula(text) : text));
        this.line(this.cellTexts.map(tsvField), 'th');
      }
    }
    const fields: string[] = [];
    const texts: string[] = [];
    for (const col of block.cols) {
      const value = cellValue(snapshot, sourceIndex, col);
      const cell = options.raw
        ? rawText(snapshot, value, col)
        : formattedText(snapshot, value, col);
      const text = options.guard && !cell.typed ? guardFormula(cell.text) : cell.text;
      texts.push(text);
      fields.push(tsvField(text));
    }
    this.cellTexts = texts;
    if (options.html && sourceIndex >= 0 && viewIndex >= 0) {
      if (this.spans === undefined) this.spans = BlockSpans.of(snapshot);
      this.spanned = this.spans !== null && this.spans.row(viewIndex, block);
    }
    this.line(fields, 'td');
    this.spanned = false;
    this.cells += fields.length;
    return true;
  }

  finishText(): string {
    this.textParts.push(this.text);
    this.text = '';
    const text = this.textParts.join('');
    this.textParts = [text];
    return text;
  }

  finishHtml(): string {
    if (!this.options.html) return '';
    return `<table><tbody>${this.htmlParts.join('')}${this.html}</tbody></table>`;
  }
}

// ---------------------------------------------------------------- pasted text -> block

export interface ParsedBlock {
  rows: string[][];
  /** Longest row. */
  width: number;
  /** Whether input was left out because it had more cells than `maxCells`. */
  truncated: boolean;
}

/**
 * Whether text without tabs is comma-separated with quoted fields. Plain prose with commas is
 * one cell, as in a spreadsheet; only quotes next to a comma make the commas separators.
 */
function looksLikeCsv(text: string): boolean {
  const head = text.length > 4096 ? text.slice(0, 4096) : text;
  return /(^|,|\n)"(?:[^"]|"")*"(?=,|\r|\n|$)/.test(head) && /",|,"/.test(head);
}

/**
 * Split delimited text into rows of fields. Fields may be quoted with `"`, in which case they can
 * contain the delimiter, line breaks and doubled quotes. Lines end with LF, CRLF or CR; one line
 * break at the very end is ignored (spreadsheets add it).
 */
export function parseDelimited(
  input: string,
  delimiter: 'auto' | '\t' | ',' | ';',
  maxCells: number,
): ParsedBlock {
  const rows: string[][] = [];
  let width = 0;
  let cells = 0;
  let truncated = false;
  const text = input;
  const separator =
    delimiter === 'auto' ? (text.includes('\t') || !looksLikeCsv(text) ? '\t' : ',') : delimiter;
  const separatorCode = separator.charCodeAt(0);
  const length = text.length;
  let row: string[] = [];
  let i = 0;
  let pendingField = false;
  const endRow = () => {
    rows.push(row);
    if (row.length > width) width = row.length;
    row = [];
  };
  while (i < length) {
    if (cells >= maxCells) {
      truncated = true;
      break;
    }
    let field = '';
    if (text.charCodeAt(i) === 34) {
      // Quoted: up to the closing quote; "" is a quote.
      i++;
      let start = i;
      for (;;) {
        const quote = text.indexOf('"', i);
        if (quote < 0) {
          field += text.slice(start);
          i = length;
          break;
        }
        if (text.charCodeAt(quote + 1) === 34) {
          field += text.slice(start, quote + 1);
          i = start = quote + 2;
          continue;
        }
        field += text.slice(start, quote);
        i = quote + 1;
        break;
      }
    }
    // Unquoted text, or whatever follows a closing quote, up to the next separator or line end.
    const start = i;
    while (i < length) {
      const code = text.charCodeAt(i);
      if (code === 10 || code === 13 || code === separatorCode) break;
      i++;
    }
    field += text.slice(start, i);
    row.push(field);
    cells++;
    pendingField = false;
    if (i >= length) break;
    const code = text.charCodeAt(i);
    if (code === 13 || code === 10) {
      i += code === 13 && text.charCodeAt(i + 1) === 10 ? 2 : 1;
      endRow();
    } else {
      i++;
      // A separator at the very end still opens one more (empty) field.
      pendingField = true;
    }
  }
  if (pendingField && !truncated) row.push('');
  if (row.length > 0) endRow();
  return { rows, width, truncated };
}

// ---------------------------------------------------------------- pasted text -> value

interface NumberSymbols {
  group: string;
  decimal: string;
  /** Locale digit -> ASCII digit, or null when the locale uses ASCII digits. */
  digits: Map<string, string> | null;
  grouped: RegExp | null;
}

type DateOrder = 'dmy' | 'mdy' | 'ymd';

const PLAIN_NUMBER = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const SPACES = /[\s\u00a0\u202f\u2009]/g;
const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const NUMERIC_DATE =
  /^(\d{1,4})([./-])(\d{1,2})\2(\d{1,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i;
const TRUE_WORDS = new Set(['true', 'yes', 'y', '1', 'on', '✓']);
const FALSE_WORDS = new Set(['false', 'no', 'n', '0', 'off']);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const pad = (value: number, size = 2) => String(value).padStart(size, '0');

export type ParsedValue =
  | { ok: true; value: unknown }
  | { ok: false; reason: AeGridPasteRejection['reason'] };

const EMPTY: ParsedValue = { ok: true, value: null };

/**
 * Turns pasted text into a value of a column's type, reading numbers and dates the way the
 * grid's locale writes them. Created once per paste; `Intl` is consulted once per locale.
 */
export class ValueParser {
  private readonly symbols: NumberSymbols;
  private readonly order: DateOrder;
  private readonly currencyWords = new Map<string, RegExp | null>();

  constructor(private readonly locale: string | undefined) {
    let group = ',';
    let decimal = '.';
    let digits: Map<string, string> | null = null;
    let order: DateOrder = 'mdy';
    try {
      for (const part of new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(
        1234567.5,
      )) {
        if (part.type === 'group') group = part.value;
        else if (part.type === 'decimal') decimal = part.value;
      }
      const local = [...new Intl.NumberFormat(locale, { useGrouping: false }).format(9876543210)];
      if (local.length === 10 && local[0] !== '9') {
        digits = new Map(local.map((char, index) => [char, String(9 - index)]));
      }
      const seen = new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      })
        .formatToParts(new Date(Date.UTC(2001, 1, 3, 12)))
        .map((part) => part.type)
        .filter((type) => type === 'day' || type === 'month' || type === 'year')
        .map((type) => type[0])
        .join('');
      if (seen === 'dmy' || seen === 'mdy' || seen === 'ymd') order = seen;
    } catch {
      // An unusable locale: read numbers and dates the en-US way.
    }
    // Every kind of space separates groups the same way.
    if (/^[\s\u00a0\u202f\u2009]$/.test(group)) group = ' ';
    this.symbols = {
      group,
      decimal,
      digits,
      // Groups of three, or of two before a last group of three (Indian grouping).
      grouped: group
        ? new RegExp(`^\\d{1,3}(?:${escapeRegExp(group)}\\d{2,3})*${escapeRegExp(group)}\\d{3}$`)
        : null,
    };
    this.order = order;
  }

  /** Words and symbols a currency column may write next to the number. */
  private currencyWord(col: Col): RegExp | null {
    const format = col.format;
    if (!format || format.kind !== 'currency') return null;
    let word = this.currencyWords.get(col.id);
    if (word !== undefined) return word;
    const words = new Set<string>([format.currency]);
    try {
      for (const display of ['symbol', 'narrowSymbol', 'code'] as const) {
        for (const part of new Intl.NumberFormat(this.locale, {
          style: 'currency',
          currency: format.currency,
          currencyDisplay: display,
        }).formatToParts(1)) {
          if (part.type === 'currency') words.add(part.value);
        }
      }
    } catch {
      // Only the code is known.
    }
    word = new RegExp([...words].map(escapeRegExp).join('|'), 'gi');
    this.currencyWords.set(col.id, word);
    return word;
  }

  private number(input: string, col: Col): ParsedValue {
    const { symbols } = this;
    let text = input;
    if (symbols.digits) {
      const digits = symbols.digits;
      text = text.replace(/[^ -~]/g, (char) => digits.get(char) ?? char);
    }
    text = text.replace(/[\u2212\u2012\u2013]/g, '-');
    let negative = false;
    const accounting = /^\((.*)\)$/.exec(text);
    if (accounting) {
      negative = true;
      text = accounting[1];
    }
    const word = this.currencyWord(col);
    if (word) text = text.replace(word, '');
    text = text
      .replace(/\p{Sc}/gu, '')
      .replace(SPACES, ' ')
      .trim();
    let percent = false;
    if (text.endsWith('%') || text.startsWith('%')) {
      percent = true;
      text = text.replace('%', '').trim();
    }
    const sign = /^([+-])\s*/.exec(text);
    if (sign) {
      if (sign[1] === '-') negative = !negative;
      text = text.slice(sign[0].length);
    }
    let body: string | null = null;
    // First the way the locale writes numbers, with optional grouping in the right places...
    const pieces = text.split(symbols.decimal);
    if (pieces.length <= 2) {
      let whole: string | null = pieces[0];
      if (symbols.group && whole.includes(symbols.group)) {
        whole =
          symbols.grouped && symbols.grouped.test(whole)
            ? whole.split(symbols.group).join('')
            : null;
      }
      if (whole !== null) {
        const candidate = pieces.length === 2 ? `${whole}.${pieces[1]}` : whole;
        if (PLAIN_NUMBER.test(candidate)) body = candidate;
      }
    }
    // ...then plain decimal notation, which is what a raw copy contains.
    if (body === null && PLAIN_NUMBER.test(text)) body = text;
    if (body === null) return { ok: false, reason: 'not-a-number' };
    if (!percent && /^\d{16,}$/.test(body)) {
      // An integer too large for a double is kept exact, as the grid shows such strings exactly.
      return { ok: true, value: (negative ? '-' : '') + body };
    }
    let value = Number(body);
    if (!Number.isFinite(value)) return { ok: false, reason: 'not-a-number' };
    if (percent) value /= 100;
    return { ok: true, value: negative ? -value : value };
  }

  private date(text: string, current: unknown): ParsedValue {
    let iso: string | null = null;
    const exact = ISO_DATE.exec(text);
    if (exact) {
      const normalized = exact[4] === undefined ? text : text.replace(' ', 'T');
      // Date.parse rolls February 30 over into March; a pasted date has to exist.
      const day = new Date(Date.UTC(Number(exact[1]), Number(exact[2]) - 1, Number(exact[3])));
      const real =
        day.getUTCMonth() === Number(exact[2]) - 1 && day.getUTCDate() === Number(exact[3]);
      if (real && Date.parse(normalized) === Date.parse(normalized)) iso = normalized;
    } else {
      const numeric = NUMERIC_DATE.exec(text);
      if (numeric) {
        const a = Number(numeric[1]);
        const b = Number(numeric[3]);
        const c = Number(numeric[4]);
        let year: number;
        let month: number;
        let day: number;
        if (numeric[1].length > 2 || this.order === 'ymd') [year, month, day] = [a, b, c];
        else if (this.order === 'dmy') [day, month, year] = [a, b, c];
        else [month, day, year] = [a, b, c];
        const yearText = numeric[1].length > 2 || this.order === 'ymd' ? numeric[1] : numeric[4];
        if (yearText.length <= 2) year += year < 69 ? 2000 : 1900;
        const check = new Date(Date.UTC(year, month - 1, day));
        const real =
          year >= 1 &&
          year <= 9999 &&
          check.getUTCFullYear() === year &&
          check.getUTCMonth() === month - 1 &&
          check.getUTCDate() === day;
        if (real) {
          iso = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
          if (numeric[5] !== undefined) {
            let hour = Number(numeric[5]);
            const half = numeric[8] ? numeric[8].toLowerCase() : '';
            if (half === 'pm' && hour < 12) hour += 12;
            if (half === 'am' && hour === 12) hour = 0;
            const minute = Number(numeric[6]);
            const second = Number(numeric[7] ?? 0);
            if (hour > 23 || minute > 59 || second > 59) iso = null;
            else iso += `T${pad(hour)}:${pad(minute)}:${pad(second)}`;
          }
        }
      } else if (/\d{4}/.test(text) && /[a-z]/i.test(text)) {
        // Dates written with month names ("Mar 5, 2024"); read as local time.
        const parsed = new Date(text);
        if (parsed.getTime() === parsed.getTime()) {
          iso = `${pad(parsed.getFullYear(), 4)}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
          if (parsed.getHours() || parsed.getMinutes() || parsed.getSeconds()) {
            iso += `T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
          }
        }
      }
    }
    if (iso === null) return { ok: false, reason: 'not-a-date' };
    // Keep the representation the cell already uses: epoch milliseconds, Date object, or text.
    if (typeof current === 'number') return { ok: true, value: Date.parse(iso) };
    if (current instanceof Date) return { ok: true, value: new Date(Date.parse(iso)) };
    return { ok: true, value: iso };
  }

  /**
   * Parse `text` for `col`. `current` is the value the cell holds now; a date keeps its
   * representation. Empty text clears a number, date or boolean cell (`null`).
   */
  parse(text: string, col: Col, current: unknown): ParsedValue {
    if (col.type === 'text') return { ok: true, value: text };
    const trimmed = text.replace(SPACES, ' ').trim();
    if (trimmed === '') return EMPTY;
    if (col.type === 'number') return this.number(trimmed, col);
    if (col.type === 'date') return this.date(trimmed, current);
    const word = trimmed.toLowerCase();
    const format = col.format && col.format.kind === 'boolean' ? col.format : null;
    if (TRUE_WORDS.has(word) || (format?.trueText && word === format.trueText.toLowerCase())) {
      return { ok: true, value: true };
    }
    if (FALSE_WORDS.has(word) || (format?.falseText && word === format.falseText.toLowerCase())) {
      return { ok: true, value: false };
    }
    return { ok: false, reason: 'not-a-boolean' };
  }
}
