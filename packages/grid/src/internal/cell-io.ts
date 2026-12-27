/**
 * Reading cells out of the grid for the clipboard and for export: which rows and columns (blocks),
 * how a value becomes text, and a walker that feeds rows to a sink in time slices. No DOM.
 */
import type { CellNote, Col, RowSource, RowView, SpanLookup } from './contracts.js';
import type { Slicer } from './chunked.js';
import { toEpoch } from './format.js';

/** A rectangle of cells: view rows `top`..`bottom` inclusive, and the columns in output order. */
export interface Block {
  top: number;
  bottom: number;
  cols: readonly Col[];
}

/**
 * What a copy or an export reads. The view and the source are the ones current when the operation
 * started, so assigning new data while it runs does not mix two data sets.
 */
export interface CellSnapshot {
  blocks: readonly Block[];
  view: RowView;
  source: RowSource;
  /** Text of a value as the grid shows it. */
  format(value: unknown, col: Col): string;
  /**
   * Rows that are not data rows (group rows, the total row). When present, the walkers call it
   * for such a row; returning true means the row is written, and its cells are then read through
   * `cellValue` with `SUMMARY_ROW` as the source index. Absent: such rows are left out.
   */
  summary?(viewIndex: number, block: Block): boolean;
  /** Value of a cell of the row last accepted by `summary`. */
  summaryValue?(col: Col): unknown;
  /**
   * Column groups slice: the lines of column group headers a writer puts above a block's column
   * headers, outermost level first, one text per column of the block. Absent: none.
   */
  groupLines?(block: Block): string[][];
  /**
   * Column groups slice: for the same lines, how far every header reaches (`groupHeaderRuns`).
   * Absent: a writer that draws boxes lets a header reach to the next one of its line.
   */
  groupRuns?(block: Block): number[][];
  /**
   * Row features slice: one-based position of the row being written among the rows written. The
   * walkers keep it up to date; it is the value of a cell of the row number column.
   */
  rowNumber?: number;
  /**
   * Depth of a row under the group rows (or tree rows) above it: 0 for an outermost row. For a
   * row accepted by `summary` (`sourceIndex` is `SUMMARY_ROW`) it is the depth of that row.
   * Absent: the rows are flat.
   */
  outline?(viewIndex: number, sourceIndex: number): number;
  // ---- cell spanning and notes-in-exports slices (see export-extras.ts)
  /** The cells of `view` that span, when the output is to show them. Absent: none do. */
  spans?: SpanLookup;
  /** Layout index of a column, to ask `spans`; -1 for a column that is not in the layout. */
  layoutIndex?(col: Col): number;
  /** The note on a cell of a data row. Absent: notes are not written as comments. */
  note?(sourceIndex: number, col: Col): CellNote | null;
  /**
   * Value of a column the output adds (the notes of a row's cells as text), or `undefined` for
   * every column of the data. Absent: there is no such column.
   */
  extra?(sourceIndex: number, col: Col): string | undefined;
}

/**
 * Column groups slice: one line per group level for these columns. A group's header stands in
 * the first column of each run of adjacent columns of that group; the other cells are empty.
 */
export function groupHeaderLines(
  cols: readonly Col[],
  pathOf: (columnId: string) => readonly { id: string; header: string }[],
): string[][] {
  const paths = cols.map((col) => pathOf(col.id));
  let depth = 0;
  for (const path of paths) if (path.length > depth) depth = path.length;
  const lines: string[][] = [];
  for (let level = 0; level < depth; level++) {
    const line: string[] = [];
    for (let i = 0; i < paths.length; i++) {
      const group = paths[i][level];
      const before = i > 0 ? paths[i - 1][level] : undefined;
      line.push(group && (!before || before.id !== group.id) ? group.header : '');
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Column groups slice: for the lines of `groupHeaderLines`, the columns every header reaches
 * over: the number of adjacent columns of its group where the header stands, 0 for a column
 * under the header to its left, -1 for a column that is in no group of that level.
 */
export function groupHeaderRuns(
  cols: readonly Col[],
  pathOf: (columnId: string) => readonly { id: string; header: string }[],
): number[][] {
  const paths = cols.map((col) => pathOf(col.id));
  let depth = 0;
  for (const path of paths) if (path.length > depth) depth = path.length;
  const lines: number[][] = [];
  for (let level = 0; level < depth; level++) {
    const line: number[] = [];
    for (let i = 0; i < paths.length; i++) {
      const group = paths[i][level];
      if (!group) line.push(-1);
      else if (i > 0 && paths[i - 1][level]?.id === group.id) line.push(0);
      else {
        let run = 1;
        while (i + run < paths.length && paths[i + run][level]?.id === group.id) run++;
        line.push(run);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Source index the walkers give a sink for a row accepted by `CellSnapshot.summary`. */
export const SUMMARY_ROW = -1;

/** Value of a cell, for a data row or for a row accepted by `CellSnapshot.summary`. */
export function cellValue(snapshot: CellSnapshot, sourceIndex: number, col: Col): unknown {
  // Row features slice: the row number column has no field; its value is the row's position.
  if (col.special === 'rownum') return sourceIndex === SUMMARY_ROW ? undefined : snapshot.rowNumber;
  if (sourceIndex !== SUMMARY_ROW) {
    // Notes-in-exports slice: a column that is not in the data.
    if (snapshot.extra) {
      const added = snapshot.extra(sourceIndex, col);
      if (added !== undefined) return added;
    }
    return snapshot.source.value(sourceIndex, col);
  }
  return snapshot.summaryValue ? snapshot.summaryValue(col) : undefined;
}

/**
 * Text that stands in a cell of a summary row as it is, whatever the column's type and format
 * (the label of a group, a count). `CellSnapshot.format` returns its text.
 */
export class SummaryText {
  constructor(readonly text: string) {}
}

/** Rows a snapshot covers (including rows that turn out not to be data rows). */
export function rowTotal(blocks: readonly Block[]): number {
  let total = 0;
  for (const block of blocks) total += Math.max(0, block.bottom - block.top + 1);
  return total;
}

/**
 * Receives rows in order: data rows by source index, and `SUMMARY_ROW` for a row the snapshot's
 * `summary` accepted (read cells with `cellValue`). Returning `false` stops the walk (a limit
 * was reached).
 */
export interface RowSink {
  row(sourceIndex: number, block: Block, viewIndex: number): boolean | void;
  /** Called between time slices, for sinks that have asynchronous output to flush. */
  drain?(): Promise<void>;
}

export interface WalkResult {
  /** Data rows given to the sink. */
  rows: number;
  /** Whether the walk stopped before the end. */
  stopped: boolean;
}

/**
 * Server-side rows slice: the stretches of a block's rows that can be read. All of it, unless the
 * view says that only some rows are loaded; rows that are not are left out of copies and exports,
 * and are never walked (a block can span millions of them).
 */
function readable(snapshot: CellSnapshot, block: Block): Array<[number, number]> {
  return snapshot.view.loadedSpans
    ? snapshot.view.loadedSpans(block.top, block.bottom)
    : [[block.top, block.bottom]];
}

/** Feed every data row of the snapshot to the sink, synchronously. Only for small snapshots. */
export function walkSync(snapshot: CellSnapshot, sink: RowSink, maxRows = Infinity): WalkResult {
  let rows = 0;
  for (const block of snapshot.blocks) {
    for (const [top, bottom] of readable(snapshot, block)) {
      for (let v = top; v <= bottom; v++) {
        let sourceIndex = snapshot.view.sourceAt(v);
        if (sourceIndex < 0) {
          // Rows that are not data rows have cells only when the snapshot describes them.
          if (!snapshot.summary || !snapshot.summary(v, block)) continue;
          sourceIndex = SUMMARY_ROW;
        }
        snapshot.rowNumber = rows + 1;
        if (rows >= maxRows || sink.row(sourceIndex, block, v) === false) {
          return { rows, stopped: true };
        }
        rows++;
      }
    }
  }
  return { rows, stopped: false };
}

/**
 * Feed every data row to the sink in time slices. `progress` is called after each slice with the
 * number of view rows passed so far.
 */
export async function walkChunked(
  snapshot: CellSnapshot,
  sink: RowSink,
  slicer: Slicer,
  maxRows = Infinity,
  progress?: (rowsDone: number) => void,
): Promise<WalkResult> {
  let rows = 0;
  let passed = 0;
  let sinceCheck = 0;
  for (const block of snapshot.blocks) {
    // Look at the clock about every 320 cells: every 64 rows of 5 columns, every row of a wide grid.
    const every = Math.max(1, Math.floor(320 / Math.max(1, block.cols.length)));
    for (const [top, bottom] of readable(snapshot, block)) {
      for (let v = top; v <= bottom; v++) {
        passed++;
        let sourceIndex = snapshot.view.sourceAt(v);
        if (sourceIndex < 0) {
          if (!snapshot.summary || !snapshot.summary(v, block)) continue;
          sourceIndex = SUMMARY_ROW;
        }
        snapshot.rowNumber = rows + 1;
        if (rows >= maxRows || sink.row(sourceIndex, block, v) === false) {
          return { rows, stopped: true };
        }
        rows++;
        if (++sinceCheck < every) continue;
        sinceCheck = 0;
        if (slicer.due) {
          if (sink.drain) await sink.drain();
          if (progress) progress(passed);
          await slicer.pause();
        }
      }
    }
  }
  if (sink.drain) await sink.drain();
  return { rows, stopped: false };
}

/**
 * What a program that reads a cell may drop, trim or not show in front of the first character it
 * looks at. Described by Unicode properties, not by a list of characters: every separator and
 * white space (`Z`), every control, format, private-use and unassigned character and lone
 * surrogate (`C`; the byte order mark and the zero-width characters are format characters), and
 * everything Unicode marks as ignorable by default (variation selectors, fillers, tags).
 */
const DROPPED = /^[\p{Z}\p{C}\p{Default_Ignorable_Code_Point}]+/u;

/** A symbol that may have a compatibility form of `=`, `+`, `-` or `@` (full-width `＝`, small `﹢`). */
const SYMBOL = /^[\p{S}\p{P}]/u;

/** `=`, `+`, `-`, `@`. */
function startsFormulaCode(code: number): boolean {
  return code === 61 || code === 43 || code === 45 || code === 64;
}

/**
 * Whether a spreadsheet would read the text as a formula (OWASP CSV injection guidance): it
 * starts with a tab or a carriage return, or its first character after everything `DROPPED`
 * describes is `=`, `+`, `-` or `@`, or a character whose compatibility form (NFKC) is one of
 * them. A spreadsheet trims a cell before it decides, and a reader of an HTML table or of a file
 * drops characters it cannot show, so `"  =1+1"`, a formula on the second line of a cell and
 * `"\u001f=1+1"` count as well.
 */
function startsFormula(text: string): boolean {
  if (text.length === 0) return false;
  let code = text.charCodeAt(0);
  if (code === 9 || code === 13) return true;
  let at = 0;
  // Printable ASCII is the common first character and is never dropped.
  if (code <= 32 || code >= 127) {
    const dropped = DROPPED.exec(text);
    if (dropped) {
      at = dropped[0].length;
      if (at >= text.length) return false;
      code = text.charCodeAt(at);
    }
  }
  if (code < 128) return startsFormulaCode(code);
  // Letters and digits of any script stop here; only a symbol is normalized.
  const rest = at === 0 ? text : text.slice(at, at + 2);
  if (!SYMBOL.test(rest)) return false;
  const first = String.fromCodePoint(rest.codePointAt(0) as number).normalize('NFKC');
  return first.length > 0 && startsFormulaCode(first.charCodeAt(0));
}

const plainStarts = new Uint8Array(65536);

/**
 * Whether no text that begins with this code unit starts a formula, so that `guardFormula`
 * leaves it as it is whatever follows: the unit is no half of a pair (the character is then not
 * known from its first unit), nothing `DROPPED` describes (what follows it would decide), and
 * does not start a formula by itself, which is all `startsFormula` asks of a first character
 * that is not dropped. For a writer that has the code units of a
 * cell and no text of it.
 */
export function startsPlain(code: number): boolean {
  let known = plainStarts[code];
  if (known === 0) {
    const text = String.fromCharCode(code);
    known = plainStarts[code] =
      (code >= 0xd800 && code <= 0xdfff) || startsFormula(text) || DROPPED.test(text) ? 2 : 1;
  }
  return known === 1;
}

/**
 * Neutralize a text cell that a spreadsheet would run as a formula. The one guard of every
 * flavour: the plain-text and HTML flavours of a copy and of a cut, and the delimited exports.
 */
export function guardFormula(text: string): string {
  return startsFormula(text) ? `'${text}` : text;
}

const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

/** Whether a string is a plain decimal number (so it is not text an attacker could shape). */
export function isNumericText(text: string): boolean {
  return NUMERIC.test(text);
}

/** ISO 8601 text of an instant: the date alone at midnight UTC, else date and time. */
export function isoText(epoch: number): string {
  const iso = new Date(epoch).toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

/** Text of a cell and whether it came from a number, date or boolean rather than from text. */
export interface CellText {
  text: string;
  /** True when the text cannot have been shaped by whoever wrote the data (never guarded). */
  typed: boolean;
}

const out: CellText = { text: '', typed: false };

/**
 * Text of a value as shown in the grid. The returned object is reused by the next call.
 */
export function formattedText(snapshot: CellSnapshot, value: unknown, col: Col): CellText {
  const kind = typeof value;
  // The grid cuts long text for display; a copy or an export gets all of it.
  out.text =
    kind === 'string' && col.type === 'text' && col.format === null
      ? (value as string)
      : snapshot.format(value, col);
  out.typed =
    kind === 'number' ||
    kind === 'bigint' ||
    // A boolean shown through `format.trueText` / `falseText` is text chosen by the column definition.
    (kind === 'boolean' && out.text === String(value)) ||
    value instanceof Date ||
    (kind === 'string' && col.type === 'number' && NUMERIC.test(value as string));
  return out;
}

/**
 * The digits of a finite number, as `String()` gives them. For a number with a fraction (and a
 * whole one beyond 31 bits) they are made by `JSON.stringify`, which writes the same text: the
 * engine keeps the text `String()` makes of such a number in a table, where it outlives the
 * collections of short-lived objects, and the millions of them an export of a million rows
 * makes then have to be collected with everything else on the page, in long tasks. Whole
 * numbers of up to 31 bits are not kept that way, and `String()` is twice as fast for them.
 */
export function numberText(value: number): string {
  return (value | 0) === value ? String(value) : JSON.stringify(value);
}

/**
 * Unformatted text of a value: numbers as digits, booleans as `true`/`false`, dates as ISO 8601,
 * text as it is stored. The returned object is reused by the next call.
 */
export function rawText(snapshot: CellSnapshot, value: unknown, col: Col): CellText {
  out.typed = true;
  switch (typeof value) {
    case 'number':
      if (col.type === 'date') {
        out.text = Math.abs(value) <= 8.64e15 ? isoText(value) : '';
      } else {
        out.text = Number.isFinite(value) ? numberText(value) : '';
      }
      return out;
    case 'bigint':
      out.text = String(value);
      return out;
    case 'boolean':
      out.text = value ? 'true' : 'false';
      return out;
    case 'string':
      out.text = value;
      out.typed = col.type === 'number' && NUMERIC.test(value);
      return out;
    case 'object':
      if (value instanceof Date) {
        const epoch = toEpoch(value);
        out.text = epoch === epoch ? isoText(epoch) : '';
        return out;
      }
      break;
    default:
      break;
  }
  out.text = value === null || value === undefined ? '' : snapshot.format(value, col);
  out.typed = false;
  return out;
}
