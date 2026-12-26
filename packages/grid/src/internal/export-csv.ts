/** CSV (RFC 4180) writer for export. No DOM. */
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import { cellValue, formattedText, guardFormula, rawText } from './cell-io.js';

export interface CsvWriterOptions {
  delimiter: ',' | ';' | '\t';
  bom: boolean;
  /** Prefix text cells a spreadsheet would run as a formula. */
  guard: boolean;
  raw: boolean;
  headers: boolean;
}

const PIECE = 262144;

/**
 * Collects records as text pieces of bounded size (never one string for the whole file). Every
 * record ends with CRLF; a field is quoted when it contains the delimiter, a quote, a line break,
 * or starts or ends with a space.
 */
export class CsvWriter implements RowSink {
  private parts: string[] = [];
  private buffer: string;
  private readonly quote: RegExp;
  private headed = false;

  constructor(
    private readonly snapshot: CellSnapshot,
    private readonly options: CsvWriterOptions,
  ) {
    this.buffer = options.bom ? '\ufeff' : '';
    this.quote = new RegExp(
      `["\\r\\n${options.delimiter === '\t' ? '\\t' : options.delimiter}]|^ | $`,
    );
  }

  private field(text: string): string {
    return this.quote.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  private record(fields: string[]): void {
    this.buffer += `${fields.join(this.options.delimiter)}\r\n`;
    if (this.buffer.length > PIECE) {
      this.parts.push(this.buffer);
      this.buffer = '';
    }
  }

  /** Write the header record of a block. Called by `row` for the first block; call it directly when there are no rows. */
  header(block: Block): void {
    if (this.headed) return;
    this.headed = true;
    // Column groups slice: the group header lines come first.
    const lines = this.snapshot.groupLines ? this.snapshot.groupLines(block) : [];
    if (this.options.headers) lines.push(block.cols.map((col) => col.header));
    for (const texts of lines) {
      this.record(texts.map((text) => this.field(this.options.guard ? guardFormula(text) : text)));
    }
  }

  row(sourceIndex: number, block: Block): void {
    const { snapshot, options } = this;
    if (!this.headed) this.header(block);
    const fields: string[] = [];
    for (const col of block.cols) {
      const value = cellValue(snapshot, sourceIndex, col);
      const cell = options.raw
        ? rawText(snapshot, value, col)
        : formattedText(snapshot, value, col);
      fields.push(this.field(options.guard && !cell.typed ? guardFormula(cell.text) : cell.text));
    }
    this.record(fields);
  }

  /** The pieces of the file, in order. */
  finish(): string[] {
    if (this.buffer) this.parts.push(this.buffer);
    this.buffer = '';
    return this.parts;
  }
}
