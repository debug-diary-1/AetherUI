/** CSV (RFC 4180) writer for export. No DOM. */
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import type { Col, PackedColumn } from './contracts.js';
import { cellValue, formattedText, guardFormula, rawText, startsPlain } from './cell-io.js';
import { FileParts } from './chunked.js';
import { RAW_BLANK, RAW_UNITS } from './packed-text.js';

export interface CsvWriterOptions {
  delimiter: ',' | ';' | '\t';
  bom: boolean;
  /** Prefix text cells a spreadsheet would run as a formula. */
  guard: boolean;
  raw: boolean;
  headers: boolean;
}

/** Characters of records that are gathered as text before they are encoded. */
const PIECE = 16384;

/**
 * Writes records as UTF-8 a few kilobytes of text at a time (`FileParts`): the text of a large
 * file is never held as text, and no step at the end has the whole file to encode. A piece
 * ends with a record, so it is encoded as it would be inside the whole text. Every record ends
 * with CRLF; a field is quoted when it contains the delimiter, a quote, a line break,
 * or starts or ends with a space.
 */
export class CsvWriter implements RowSink {
  private readonly parts = new FileParts();
  private buffer: string;
  private readonly quote: RegExp;
  private headed = false;
  // Calculated text that is kept in buffers (packed-text.ts): where most of a block's columns
  // are such columns, their cells are copied from those buffers into the file's, byte for
  // byte, and no text is made of a cell. `byBlock` is the block the choice was made for, and
  // `packed` its columns' buffers by position (null: a column written as text).
  private byBlock: Block | null = null;
  private packed: Array<PackedColumn | null> | null = null;
  private readonly delimiterCode: number;

  constructor(
    private readonly snapshot: CellSnapshot,
    private readonly options: CsvWriterOptions,
  ) {
    this.buffer = options.bom ? '\ufeff' : '';
    this.delimiterCode = options.delimiter.charCodeAt(0);
    this.quote = new RegExp(
      `["\\r\\n${options.delimiter === '\t' ? '\\t' : options.delimiter}]|^ | $`,
    );
  }

  private field(text: string): string {
    return this.quote.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  private record(fields: string[]): void {
    this.buffer += `${fields.join(this.options.delimiter)}\r\n`;
    if (this.buffer.length > PIECE) this.flush();
  }

  private flush(): void {
    if (this.buffer) this.parts.text(this.buffer);
    this.buffer = '';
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

  /** The text of a cell as it stands in the file. */
  private cell(sourceIndex: number, col: Col): string {
    const { snapshot, options } = this;
    const value = cellValue(snapshot, sourceIndex, col);
    const cell = options.raw ? rawText(snapshot, value, col) : formattedText(snapshot, value, col);
    return this.field(options.guard && !cell.typed ? guardFormula(cell.text) : cell.text);
  }

  /** The buffers of a column whose cells can be copied as bytes, or null. */
  private packedOf(col: Col): PackedColumn | null {
    const { snapshot } = this;
    // (Text without a format is written as it is, formatted or raw: see `formattedText`.)
    if (col.formula === undefined || col.type !== 'text' || col.format !== null) return null;
    if (col.special || snapshot.extra || !snapshot.source.packed) return null;
    return snapshot.source.packed(col) ?? null;
  }

  /** Choose, for a block, between text and bytes. */
  private plan(block: Block): void {
    this.byBlock = block;
    const packed = block.cols.map((col) => this.packedOf(col));
    let count = 0;
    for (const column of packed) if (column) count++;
    // Text before bytes has to be encoded by itself, once a record: worth it for a few columns.
    this.packed = count >= 4 && count >= 2 * (packed.length - count) ? packed : null;
  }

  /**
   * Write a cell of a packed column from its code units, as UTF-8. False (and nothing written)
   * for a cell that is not what the buffers hold or that the guard has to look at: a row in
   * error or written since, and, where formulas are guarded, text whose first
   * character starts a formula or may (see `startsPlain`).
   */
  private bytes(column: PackedColumn, sourceIndex: number): boolean {
    const codes = column.codes;
    if (codes !== null && codes[sourceIndex] !== 0) return false;
    const text = column.data;
    const kind = text.raw(sourceIndex);
    // (A blank cell is an empty field.)
    if (kind === RAW_BLANK) return true;
    if (kind !== RAW_UNITS) return false;
    const source = text.rawBytes;
    const from = text.rawFrom;
    const end = text.rawEnd;
    const wide = text.rawWide;
    const first = wide ? source[from] | (source[from + 1] << 8) : source[from];
    if (this.options.guard) {
      // The guard passes over spaces in front (`DROPPED`), and so does this.
      const step = wide ? 2 : 1;
      let p = from;
      while (p < end && source[p] === 32 && (!wide || source[p + 1] === 0)) p += step;
      if (p < end && !startsPlain(wide ? source[p] | (source[p + 1] << 8) : source[p])) {
        return false;
      }
    }
    const delimiter = this.delimiterCode;
    // As `field` does: in quotes when it holds a quote, the delimiter or a line break, or has
    // a space at either end; a quote inside is written twice.
    let quoted = first === 32;
    let quotes = 0;
    let at: number;
    let target: Uint8Array | null;
    if (!wide) {
      if (source[end - 1] === 32) quoted = true;
      let high = 0;
      for (let p = from; p < end; p++) {
        const code = source[p];
        if (code >= 128) high++;
        else if (code === 34) quotes++;
        else if (code === 13 || code === 10 || code === delimiter) quoted = true;
      }
      if (quotes > 0) quoted = true;
      // Text gathered so far comes first.
      this.flushShort();
      target = this.parts.reserve(end - from + high + quotes + 2);
      if (!target) return false;
      at = this.parts.mark;
      if (quoted) target[at++] = 34;
      if (high === 0 && quotes === 0) {
        for (let p = from; p < end; p++) target[at++] = source[p];
      } else {
        // A code unit from U+0080 to U+00FF is two bytes of UTF-8.
        for (let p = from; p < end; p++) {
          const code = source[p];
          if (code < 128) {
            target[at++] = code;
            if (code === 34) target[at++] = 34;
          } else {
            target[at++] = 0xc0 | (code >> 6);
            target[at++] = 0x80 | (code & 63);
          }
        }
      }
    } else {
      if (source[end - 2] === 32 && source[end - 1] === 0) quoted = true;
      for (let p = from; p < end; p += 2) {
        if (source[p + 1] !== 0) continue;
        const code = source[p];
        if (code === 34) quotes++;
        else if (code === 13 || code === 10 || code === delimiter) quoted = true;
      }
      if (quotes > 0) quoted = true;
      this.flushShort();
      // At most three bytes for a code unit (a pair of surrogates is four for two).
      target = this.parts.reserve(((end - from) >> 1) * 3 + quotes + 2);
      if (!target) return false;
      at = this.parts.mark;
      if (quoted) target[at++] = 34;
      for (let p = from; p < end; p += 2) {
        let code = source[p] | (source[p + 1] << 8);
        if (code < 128) {
          target[at++] = code;
          if (code === 34) target[at++] = 34;
          continue;
        }
        if (code < 0x800) {
          target[at++] = 0xc0 | (code >> 6);
          target[at++] = 0x80 | (code & 63);
          continue;
        }
        if (code >= 0xd800 && code <= 0xdfff) {
          const next = p + 2 < end ? source[p + 2] | (source[p + 3] << 8) : 0;
          if (code < 0xdc00 && next >= 0xdc00 && next <= 0xdfff) {
            const point = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
            target[at++] = 0xf0 | (point >> 18);
            target[at++] = 0x80 | ((point >> 12) & 63);
            target[at++] = 0x80 | ((point >> 6) & 63);
            target[at++] = 0x80 | (point & 63);
            p += 2;
            continue;
          }
          // Half a pair: the replacement character, as the encoder of text writes it.
          code = 0xfffd;
        }
        target[at++] = 0xe0 | (code >> 12);
        target[at++] = 0x80 | ((code >> 6) & 63);
        target[at++] = 0x80 | (code & 63);
      }
    }
    if (quoted) target[at++] = 34;
    this.parts.wrote(at - this.parts.mark);
    return true;
  }

  /**
   * `flush` between two cells written as bytes: a little text (a quoted cell, a marker) is
   * written unit by unit, which costs less than a call of the encoder. Text with anything
   * beyond U+07FF goes to the encoder, which knows about surrogate pairs.
   */
  private flushShort(): void {
    const text = this.buffer;
    const n = text.length;
    if (n === 0) return;
    const target = n <= 256 ? this.parts.reserve(2 * n) : null;
    if (!target) {
      this.flush();
      return;
    }
    let at = this.parts.mark;
    for (let k = 0; k < n; k++) {
      const code = text.charCodeAt(k);
      if (code < 128) target[at++] = code;
      else if (code < 0x800) {
        target[at++] = 0xc0 | (code >> 6);
        target[at++] = 0x80 | (code & 63);
      } else {
        // (Nothing was counted as written.)
        this.flush();
        return;
      }
    }
    this.parts.wrote(at - this.parts.mark);
    this.buffer = '';
  }

  /** The delimiter or the end of a record (ASCII), after bytes or after text. */
  private mark(text: string): void {
    if (this.buffer !== '') {
      this.buffer += text;
      return;
    }
    const target = this.parts.reserve(text.length);
    if (!target) {
      this.buffer = text;
      return;
    }
    const at = this.parts.mark;
    for (let k = 0; k < text.length; k++) target[at + k] = text.charCodeAt(k);
    this.parts.wrote(text.length);
  }

  row(sourceIndex: number, block: Block): void {
    if (!this.headed) this.header(block);
    if (this.byBlock !== block) this.plan(block);
    const cols = block.cols;
    const packed = this.packed;
    if (!packed) {
      const fields: string[] = [];
      for (const col of cols) fields.push(this.cell(sourceIndex, col));
      this.record(fields);
      return;
    }
    const delimiter = this.options.delimiter;
    for (let c = 0; c < cols.length; c++) {
      if (c > 0) this.mark(delimiter);
      let column = packed[c];
      if (column && column.data.retired) column = packed[c] = this.packedOf(cols[c]);
      if (column && this.bytes(column, sourceIndex)) continue;
      this.buffer += this.cell(sourceIndex, cols[c]);
    }
    this.mark('\r\n');
    if (this.buffer.length > PIECE) this.flush();
  }

  /** The pieces of the file, in order. */
  finish(): BlobPart[] {
    this.flush();
    return this.parts.finish();
  }
}
