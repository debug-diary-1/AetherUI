/**
 * Reading cells out of the grid for the clipboard and for export: which rows and columns (blocks),
 * how a value becomes text, and a walker that feeds rows to a sink in time slices. No DOM.
 */
import type { Col, RowSource, RowView } from './contracts.js';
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
}

/** Rows a snapshot covers (including rows that turn out not to be data rows). */
export function rowTotal(blocks: readonly Block[]): number {
  let total = 0;
  for (const block of blocks) total += Math.max(0, block.bottom - block.top + 1);
  return total;
}

/** Receives data rows in order. Returning `false` stops the walk (a limit was reached). */
export interface RowSink {
  row(sourceIndex: number, block: Block): boolean | void;
  /** Called between time slices, for sinks that have asynchronous output to flush. */
  drain?(): Promise<void>;
}

export interface WalkResult {
  /** Data rows given to the sink. */
  rows: number;
  /** Whether the walk stopped before the end. */
  stopped: boolean;
}

/** Feed every data row of the snapshot to the sink, synchronously. Only for small snapshots. */
export function walkSync(snapshot: CellSnapshot, sink: RowSink, maxRows = Infinity): WalkResult {
  let rows = 0;
  for (const block of snapshot.blocks) {
    for (let v = block.top; v <= block.bottom; v++) {
      const sourceIndex = snapshot.view.sourceAt(v);
      // Rows that are not data rows (group headers, detail rows) have no cells to give.
      if (sourceIndex < 0) continue;
      if (rows >= maxRows || sink.row(sourceIndex, block) === false) return { rows, stopped: true };
      rows++;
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
    for (let v = block.top; v <= block.bottom; v++) {
      passed++;
      const sourceIndex = snapshot.view.sourceAt(v);
      if (sourceIndex < 0) continue;
      if (rows >= maxRows || sink.row(sourceIndex, block) === false) return { rows, stopped: true };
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
  if (sink.drain) await sink.drain();
  return { rows, stopped: false };
}

/** Cells that would be read as a formula by a spreadsheet (OWASP CSV injection guidance). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** Neutralize a text cell that a spreadsheet would run as a formula. */
export function guardFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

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
    kind === 'boolean' ||
    value instanceof Date ||
    (kind === 'string' && col.type === 'number' && NUMERIC.test(value as string));
  return out;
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
        out.text = Number.isFinite(value) ? String(value) : '';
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
