/**
 * XLSX writer with no dependency: a hand-written ZIP container holding the minimal
 * SpreadsheetML parts (one sheet, inline strings, number, date and boolean cells, styles for
 * headers, dates and number formats). No DOM, so it also runs outside a browser.
 */
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import { cellValue, formattedText, isNumericText, numberText, walkChunked } from './cell-io.js';
import { FileParts } from './chunked.js';
import type { Slicer } from './chunked.js';
import type { Col } from './contracts.js';
import { BlockSpans } from './export-extras.js';
import { toEpoch } from './format.js';
import { warn } from './warn.js';

// ---------------------------------------------------------------- ZIP

/**
 * Tables for a CRC-32 that takes eight bytes a step: the first 256 entries are the usual table
 * (one byte a step), entry `k * 256 + n` is the checksum of byte `n` followed by `k` zero bytes.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  for (let k = 1; k < 8; k++) {
    for (let n = 0; n < 256; n++) {
      const before = table[(k - 1) * 256 + n];
      table[k * 256 + n] = ((before >>> 8) ^ table[before & 0xff]) >>> 0;
    }
  }
  return table;
})();

/**
 * Continue a CRC-32. Start with 0xffffffff; the checksum is the final value XOR 0xffffffff.
 * Eight bytes a step (the sheet of a million rows is more than a gigabyte of XML, and a byte a
 * step was a sixth of the time of the export), the rest one by one.
 */
function crc32(state: number, bytes: Uint8Array): number {
  const T = CRC_TABLE;
  let c = state;
  let i = 0;
  for (const end = bytes.length - 7; i < end; i += 8) {
    const one = c ^ (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24));
    c =
      T[1792 + (one & 0xff)] ^
      T[1536 + ((one >>> 8) & 0xff)] ^
      T[1280 + ((one >>> 16) & 0xff)] ^
      T[1024 + (one >>> 24)] ^
      T[768 + bytes[i + 4]] ^
      T[512 + bytes[i + 5]] ^
      T[256 + bytes[i + 6]] ^
      T[bytes[i + 7]];
  }
  for (; i < bytes.length; i++) c = T[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

const encoder = new TextEncoder();

interface ZipEntry {
  name: Uint8Array;
  crc: number;
  size: number;
  packed: number;
  method: 0 | 8;
  offset: number;
}

/** Sizes and offsets are 32-bit (no ZIP64). */
export const ZIP_LIMIT = 0xfff00000;

function deflateAvailable(): boolean {
  if (typeof CompressionStream === 'undefined') return false;
  try {
    // Throws where the raw format is not supported.
    new CompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

interface DeflateStream {
  writable: WritableStream<Uint8Array>;
  readable: ReadableStream<Uint8Array>;
}
type DeflateConstructor = new (format: 'deflate-raw') => DeflateStream;

type Side<T> = (this: unknown) => T;
/** What a file needs of the writer of its stream. */
interface DeflateWriter {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
/** `undefined`: not looked for yet. `null`: not to be had. */
let ownSides:
  | {
      writable: Side<WritableStream<Uint8Array>>;
      readable: Side<ReadableStream<Uint8Array>>;
      getWriter: WritableStream['getWriter'];
      write: WritableStreamDefaultWriter['write'];
      close: WritableStreamDefaultWriter['close'];
      abort: WritableStreamDefaultWriter['abort'];
      /** The frame's `Reflect.apply`: the page's own may have been replaced like anything else. */
      apply: typeof Reflect.apply;
    }
  | null
  | undefined;

/**
 * The two ends of a stream, read from it as the browser's own compressor has them, or null
 * when the stream is not one.
 *
 * A buffer that was written to the compressor is filled again (`XlsxWriter`), which is right
 * only when the compressor has read it by then. The browser's own has: it deflates a chunk
 * when it is written. What a page put in its place (a polyfill, a wrapper) may keep a chunk
 * and read it later, and neither its looks nor a trial says which it is: the source text of a
 * bound function or of a proxy reads `[native code]`, a constructor can make one kind of
 * stream now and another later, and a stream can read small chunks at once and keep large
 * ones. So the question is put to every stream, and to the browser. `writable` and `readable`
 * of the compressor's interface are getters that throw for anything but a stream the browser
 * made as a compressor, wherever it was made. They are taken from a document nothing has run
 * in (an empty frame, in the page for the length of this call), so that they are the
 * browser's whatever the page did to its own. The caller compares what they return with the
 * ends the stream shows: a page can put ends of its own on a stream of the browser's (on the
 * stream itself, or in a subclass), and those are then used, with buffers of their own.
 * Whatever goes wrong here means "not the browser's", and buffers of its own for that stream.
 */
function ownCompressor(
  stream: DeflateStream,
): (DeflateStream & { writer(): DeflateWriter }) | null {
  if (ownSides === undefined) {
    ownSides = null;
    let frame: HTMLIFrameElement | null = null;
    try {
      frame = document.createElement('iframe');
      frame.hidden = true;
      document.documentElement.append(frame);
      const realm = frame.contentWindow as (Window & typeof globalThis) | null;
      const model = realm?.CompressionStream?.prototype;
      const writable = model && Object.getOwnPropertyDescriptor(model, 'writable')?.get;
      const readable = model && Object.getOwnPropertyDescriptor(model, 'readable')?.get;
      const { getWriter } = realm?.WritableStream?.prototype ?? {};
      const { write, close, abort } = realm?.WritableStreamDefaultWriter?.prototype ?? {};
      const apply = realm?.Reflect?.apply;
      if (writable && readable && getWriter && write && close && abort && apply) {
        ownSides = { writable, readable, getWriter, write, close, abort, apply };
      }
    } catch {
      // No frame, no window in it, no compressor there.
    } finally {
      frame?.remove();
    }
  }
  const own = ownSides;
  if (!own) return null;
  try {
    const writable = own.apply(own.writable, stream, []);
    return {
      writable,
      readable: own.apply(own.readable, stream, []),
      // The way to the stream is the browser's too: a page can put a writer of its own, or a
      // `write()` of its own, on every stream, and such a thing may keep a chunk as well.
      writer() {
        const writer = own.apply(own.getWriter, writable, []);
        return {
          write: (bytes) => own.apply(own.write, writer, [bytes]),
          close: () => own.apply(own.close, writer, []),
          abort: () => own.apply(own.abort, writer, []),
        };
      },
    };
  } catch {
    return null;
  }
}

/** One file of the archive, written in pieces. */
class ZipFile {
  private crc = 0xffffffff;
  private size = 0;
  /** The data of the file as it will stand in the archive, handed over as it comes. */
  private data = new FileParts();
  private packed = 0;
  private writer: DeflateWriter | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private pump: Promise<void> | null = null;
  /** The stream of this file is the browser's own compressor (`ownCompressor()`). */
  private own = false;

  constructor(
    private readonly zip: ZipWriter,
    private readonly name: string,
    compress: boolean,
  ) {
    if (!compress) return;
    const made = new (zip.Deflate as DeflateConstructor)('deflate-raw');
    // Each end is read once: what is checked is what is used.
    const stream: DeflateStream = { writable: made.writable, readable: made.readable };
    const own = ownCompressor(made);
    this.own = own !== null && own.writable === stream.writable && own.readable === stream.readable;
    if (own && this.own) {
      try {
        this.writer = own.writer();
      } catch {
        this.own = false;
      }
    }
    this.writer ??= stream.writable.getWriter();
    const reader = stream.readable.getReader();
    this.reader = reader;
    this.pump = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        this.data.add(value);
        this.packed += value.length;
      }
    })();
    // A file that is dropped (`cancel()`) is never closed: its failure is then nobody's.
    this.pump.catch(() => {});
  }

  /**
   * Drop the file: an export was stopped. What the compressor holds is thrown away, and a
   * `write()` or `close()` that waits for it rejects instead of waiting.
   */
  cancel(): void {
    const ignore = (): void => {};
    this.writer?.abort().catch(ignore);
    this.reader?.cancel().catch(ignore);
  }

  /** Bytes written so far, before compression. */
  get length(): number {
    return this.size;
  }

  /**
   * Whether the bytes given to `write()` have been read when it is done, so that the caller
   * may use their buffer again: a stored file copies them, and the browser's own compressor
   * deflates a chunk when it is written. Anything that stands in for the compressor (a
   * polyfill, a wrapper) may keep the chunk for later, and is given buffers of its own. Which
   * of the two this file's stream is, the browser says (`ownCompressor()`).
   */
  get takesBytes(): boolean {
    return !this.writer || this.own;
  }

  /** Append bytes. Await the result: a compressed file applies backpressure. */
  write(bytes: Uint8Array): Promise<void> | void {
    this.crc = crc32(this.crc, bytes);
    this.size += bytes.length;
    if (this.writer) return this.writer.write(bytes);
    this.data.add(bytes);
    this.packed += bytes.length;
  }

  async close(): Promise<void> {
    if (this.writer) {
      await this.writer.close();
      await this.pump;
    }
    this.zip.place(
      this.name,
      this.data.finish(),
      (this.crc ^ 0xffffffff) >>> 0,
      this.size,
      this.packed,
      this.writer ? 8 : 0,
    );
  }
}

/**
 * Builds a ZIP archive as a list of byte arrays. Files are stored, or deflated with the
 * platform's `CompressionStream`; headers are written once sizes are known, so there are no data
 * descriptors.
 */
export class ZipWriter {
  private parts: BlobPart[] = [];
  private entries: ZipEntry[] = [];
  private offset = 0;
  private readonly time: number;
  private readonly date: number;
  readonly canDeflate = deflateAvailable();
  /** The compressor every file of this archive is made with. */
  readonly Deflate: DeflateConstructor | null = this.canDeflate
    ? (CompressionStream as unknown as DeflateConstructor)
    : null;
  /** The file begun last. */
  private open: ZipFile | null = null;

  constructor(now = new Date()) {
    this.time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    this.date =
      ((Math.max(1980, now.getFullYear()) - 1980) << 9) |
      ((now.getMonth() + 1) << 5) |
      now.getDate();
  }

  /** Bytes in the archive so far. */
  get length(): number {
    return this.offset;
  }

  /** Add a complete, uncompressed file. */
  add(name: string, text: string): void {
    const data = encoder.encode(text);
    this.place(
      name,
      [data],
      (crc32(0xffffffff, data) ^ 0xffffffff) >>> 0,
      data.length,
      data.length,
      0,
    );
  }

  /** Start a file that is written in pieces. Close it before starting another. */
  begin(name: string, compress: boolean): ZipFile {
    this.open = new ZipFile(this, name, compress && this.canDeflate);
    return this.open;
  }

  /** Drop the file that is being written and what was written: the archive will not be finished. */
  cancel(): void {
    this.open?.cancel();
    this.open = null;
    this.parts = [];
  }

  /** Append a finished file: local header, then its data. */
  place(
    name: string,
    chunks: BlobPart[],
    crc: number,
    size: number,
    packed: number,
    method: 0 | 8,
  ): void {
    const nameBytes = encoder.encode(name);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, method, true);
    view.setUint16(10, this.time, true);
    view.setUint16(12, this.date, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, packed, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);
    header.set(nameBytes, 30);
    this.entries.push({ name: nameBytes, crc, size, packed, method, offset: this.offset });
    this.parts.push(header);
    for (const chunk of chunks) this.parts.push(chunk);
    this.offset += header.length + packed;
  }

  /** Write the central directory and return all parts of the archive in order. */
  finish(): BlobPart[] {
    const start = this.offset;
    let size = 0;
    for (const entry of this.entries) {
      const record = new Uint8Array(46 + entry.name.length);
      const view = new DataView(record.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0x0800, true);
      view.setUint16(10, entry.method, true);
      view.setUint16(12, this.time, true);
      view.setUint16(14, this.date, true);
      view.setUint32(16, entry.crc, true);
      view.setUint32(20, entry.packed, true);
      view.setUint32(24, entry.size, true);
      view.setUint16(28, entry.name.length, true);
      view.setUint32(42, entry.offset, true);
      record.set(entry.name, 46);
      this.parts.push(record);
      size += record.length;
    }
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, this.entries.length, true);
    view.setUint16(10, this.entries.length, true);
    view.setUint32(12, size, true);
    view.setUint32(16, start, true);
    this.parts.push(end);
    this.offset += size + end.length;
    // The parts are the caller's from here on.
    const parts = this.parts;
    this.parts = [];
    return parts;
  }
}

// ---------------------------------------------------------------- SpreadsheetML

/** Rows a worksheet can hold, including the header row. */
export const XLSX_MAX_ROWS = 1048576;
const MAX_CELL_CHARS = 32767;
const MS_PER_DAY = 86400000;
/** Days between 1899-12-30 (serial 0) and 1970-01-01. */
const EPOCH_SERIAL = 25569;
const PIECE = 131072;
/** Characters of sheet XML that are gathered as text before they are encoded. */
const TEXT_PIECE = 8192;

/** Cell spanning slice: merged regions written at most; spreadsheets get slow far below this. */
export const XLSX_MAX_MERGES = 100_000;
/** Notes-in-exports slice: comments written at most (as many as the grid holds notes). */
export const XLSX_MAX_COMMENTS = 100_000;

/** Deepest outline level a worksheet row can have. */
export const XLSX_MAX_OUTLINE = 7;

const XML_UNSAFE =
  // oxlint-disable-next-line no-control-regex
  /[&<>\u0000-\u0008\u000b-\u001f\ufffe\uffff]|_x[0-9A-Fa-f]{4}_|^\s|\s$/;

/**
 * Text for a `<t>` element: escaped, without characters XML cannot hold, at most 32,767 long.
 * A carriage return is written as `_x000D_`, the escape spreadsheets read back as the character
 * (an XML parser turns a literal CR or CR LF into LF); text that already looks like such an
 * escape gets its underscore escaped, so it stays text.
 */
function xmlText(input: string): string {
  const text = input.length > MAX_CELL_CHARS ? input.slice(0, MAX_CELL_CHARS) : input;
  if (!XML_UNSAFE.test(text)) return text;
  return (
    text
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_')
      .replace(/\r/g, '_x000D_')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  );
}

function xmlAttribute(text: string): string {
  return xmlText(text).replace(/"/g, '&quot;');
}

function stringCell(ref: string, text: string, style: string): string {
  if (text === '') return '';
  const space = text.charCodeAt(0) <= 32 || text.charCodeAt(text.length - 1) <= 32;
  return `<c r="${ref}"${style} t="inlineStr"><is><t${space ? ' xml:space="preserve"' : ''}>${xmlText(text)}</t></is></c>`;
}

/** Column letters: 0 -> A, 25 -> Z, 26 -> AA. */
function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Remove what a sheet name cannot contain; never empty, at most 31 characters. */
export function sheetName(input: unknown): string {
  const name = (typeof input === 'string' ? input : '')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/^'+|'+$/g, '')
    .trim()
    .slice(0, 31);
  return name || 'Sheet1';
}

type CellKind = 'n' | 'd' | 'b' | 's';

interface ColumnStyle {
  kind: CellKind;
  /** ` s="N"` attribute, or '' for the default style. */
  style: string;
}

export interface XlsxWriterOptions {
  sheetName: string;
  headers: boolean;
  /** Typed cells from values; otherwise every cell is the text the grid shows. */
  raw: boolean;
  compress: boolean;
  locale: string | undefined;
  /**
   * Deepest outline level of the rows (0: none). Above 0 every row carries the level the
   * snapshot's `outline` gives it, and the sheet says that summary rows stand above their rows.
   */
  outline?: number;
}

/**
 * Whether a value of a number column is a whole number that a number cell (a double) cannot hold
 * digit for digit.
 */
function tooBigForNumberCell(value: unknown): boolean {
  if (typeof value === 'bigint') {
    return value > 9007199254740991n || value < -9007199254740991n;
  }
  return (
    typeof value === 'string' &&
    value.length > 15 &&
    isNumericText(value) &&
    !/[.e]/i.test(value) &&
    value.replace(/[^\d]/g, '').length > 15
  );
}

/** Number format code of a column, or null for the General format. */
function formatCode(col: Col, locale: string | undefined): string | null {
  const format = col.format;
  if (col.type === 'date' || (format && format.kind === 'date')) {
    return format && format.kind === 'date' && format.timeStyle
      ? 'yyyy-mm-dd hh:mm:ss'
      : 'yyyy-mm-dd';
  }
  if (!format) return null;
  const zeros = (count: number) => (count > 0 ? `.${'0'.repeat(Math.min(count, 20))}` : '');
  switch (format.kind) {
    case 'number': {
      if (format.notation === 'compact') return null;
      const min = format.minimumFractionDigits ?? 0;
      // Optional digits have no good format code ("#" leaves a bare decimal point).
      if (min === 0 && format.maximumFractionDigits !== 0) return null;
      return `${format.useGrouping === false ? '0' : '#,##0'}${zeros(min)}`;
    }
    case 'percent':
      return `0${zeros(format.minimumFractionDigits ?? 0)}%`;
    case 'currency': {
      let symbol = format.currency;
      let before = true;
      let digits = 2;
      try {
        const formatter = new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: format.currency,
          currencyDisplay: format.currencyDisplay,
        });
        digits = formatter.resolvedOptions().minimumFractionDigits ?? 2;
        const parts = formatter.formatToParts(1);
        const at = parts.findIndex((part) => part.type === 'currency');
        if (at >= 0) {
          symbol = parts[at].value;
          before = at < parts.findIndex((part) => part.type === 'integer');
        }
      } catch {
        // Keep the code as the symbol.
      }
      const number = `#,##0${zeros(format.minimumFractionDigits ?? digits)}`;
      const literal = `"${symbol.replace(/"/g, '')}"`;
      return before ? `${literal}${number}` : `${number}\\ ${literal}`;
    }
    default:
      return null;
  }
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/**
 * Writes one worksheet row by row. Sheet XML is encoded in pieces as it is produced, so the file
 * never exists as one string; with compression only the deflated bytes are kept.
 */
export class XlsxWriter implements RowSink {
  private readonly zip = new ZipWriter();
  private readonly sheet: ReturnType<ZipWriter['begin']>;
  private readonly styles = new Map<Col, ColumnStyle>();
  private readonly names: string[] = [];
  private xml = '';
  /** The piece of the sheet that is being filled, and the bytes of it that are. */
  private piece: Uint8Array | null = null;
  private used = 0;
  /**
   * Pieces that were written and are free to be filled again, and those that `drain()` will
   * free. Without them every piece is a new buffer, a gigabyte and more for a million rows,
   * and the browser frees a buffer that went through a stream only in a full collection:
   * those came every few seconds, each a long task on a page that holds that many rows.
   */
  private spare: Uint8Array[] = [];
  private lent: Uint8Array[] = [];
  private pending: Uint8Array[] = [];
  private queued = 0;
  private rowNumber = 0;
  private headed = false;
  private readonly outline: number;
  /** Whether a row was refused because the sheet or the archive is full. */
  full = false;
  // ---- cell spanning slice
  private readonly spans: BlockSpans | null;
  /** Merged regions as four numbers each: first column, first row, last column, last row. */
  private merges: number[] = [];
  private mergesFull = false;
  // ---- notes-in-exports slice
  /** Whether the workbook has a comments part (decided before the first row: the content types name it). */
  private readonly commented: boolean;
  private comments: Array<{ column: number; row: number; text: string; author: string }> = [];
  private commentsFull = false;
  /** Merged regions and comments written. */
  mergeCount = 0;
  commentCount = 0;

  constructor(
    private readonly snapshot: CellSnapshot,
    private readonly options: XlsxWriterOptions,
  ) {
    this.outline = Math.max(0, Math.min(XLSX_MAX_OUTLINE, Math.floor(options.outline ?? 0)));
    this.spans = BlockSpans.of(snapshot);
    this.commented = !!snapshot.note;
    const commentTypes = this.commented
      ? '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>'
      : '';
    // Styles: 0 default, 1 header, then one per distinct number format.
    const codes: string[] = [];
    let widest = 0;
    for (const block of snapshot.blocks) {
      widest = Math.max(widest, block.cols.length);
      for (const col of block.cols) {
        if (this.styles.has(col)) continue;
        const date = col.type === 'date' || (col.format !== null && col.format.kind === 'date');
        const kind: CellKind = date
          ? 'd'
          : col.type === 'number'
            ? 'n'
            : col.type === 'boolean'
              ? 'b'
              : 's';
        let style = '';
        const code = kind === 'n' || kind === 'd' ? formatCode(col, options.locale) : null;
        if (code !== null && options.raw) {
          let at = codes.indexOf(code);
          if (at < 0) at = codes.push(code) - 1;
          style = ` s="${at + 2}"`;
        }
        this.styles.set(col, { kind, style });
      }
    }
    for (let c = 0; c < widest; c++) this.names.push(columnName(c));

    const zip = this.zip;
    zip.add(
      '[Content_Types].xml',
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${commentTypes}</Types>`,
    );
    zip.add(
      '_rels/.rels',
      `${XML}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    );
    zip.add(
      'xl/workbook.xml',
      `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${xmlAttribute(options.sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
    zip.add(
      'xl/_rels/workbook.xml.rels',
      `${XML}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    );
    const formats = codes
      .map(
        (code, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xmlAttribute(code)}"/>`,
      )
      .join('');
    const xfs = codes
      .map(
        (_, index) =>
          `<xf numFmtId="${164 + index}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
      )
      .join('');
    zip.add(
      'xl/styles.xml',
      `${XML}<styleSheet xmlns="${NS}">${codes.length ? `<numFmts count="${codes.length}">${formats}</numFmts>` : ''}<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${codes.length + 2}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    );

    this.sheet = zip.begin('xl/worksheets/sheet1.xml', options.compress);
    const first = snapshot.blocks.length ? snapshot.blocks[0] : null;
    const widths = first
      ? first.cols
          .map((col, index) => {
            const width = Math.min(255, Math.max(1, Math.round((col.width / 7) * 100) / 100));
            return `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`;
          })
          .join('')
      : '';
    // Column groups slice: the group header rows are frozen with the header row.
    const frozen =
      (options.headers ? 1 : 0) +
      (first && snapshot.groupLines ? snapshot.groupLines(first).length : 0);
    this.xml = `${XML}<worksheet xmlns="${NS}"${this.commented ? ` xmlns:r="${REL}"` : ''}>${
      // Group rows stand above the rows they summarize.
      this.outline > 0 ? '<sheetPr><outlinePr summaryBelow="0"/></sheetPr>' : ''
    }${
      frozen
        ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
        : ''
    }${
      this.outline > 0
        ? `<sheetFormatPr defaultRowHeight="15" outlineLevelRow="${this.outline}"/>`
        : ''
    }${widths ? `<cols>${widths}</cols>` : ''}<sheetData>`;
  }

  /**
   * Decide which number columns are written as text, before the first row is written: a column
   * with a whole number that a number cell cannot hold exactly (beyond 2^53) is text in every
   * row, so one column never mixes number cells and text cells. Reads the rows in slices; columns
   * stored in a typed array of numbers are not read at all.
   */
  async prepare(slicer: Slicer, maxRows = Infinity): Promise<void> {
    if (!this.options.raw) return;
    const { snapshot, styles } = this;
    const open = new Map<Block, Col[]>();
    let left = 0;
    for (const block of snapshot.blocks) {
      const cols = block.cols.filter((col) => {
        if ((styles.get(col) as ColumnStyle).kind !== 'n') return false;
        const stored = snapshot.source.column ? snapshot.source.column(col.field) : undefined;
        // Numbers in a typed array are doubles or small integers; so are their aggregates.
        return !(
          ArrayBuffer.isView(stored) &&
          !(stored instanceof BigInt64Array) &&
          !(stored instanceof BigUint64Array)
        );
      });
      open.set(block, cols);
      left += cols.length;
    }
    if (left === 0) return;
    const sink: RowSink = {
      row: (sourceIndex, block) => {
        const cols = open.get(block) as Col[];
        for (let c = cols.length - 1; c >= 0; c--) {
          const col = cols[c];
          const style = styles.get(col) as ColumnStyle;
          if (style.kind === 'n' && !tooBigForNumberCell(cellValue(snapshot, sourceIndex, col))) {
            continue;
          }
          if (style.kind === 'n') styles.set(col, { kind: 's', style: '' });
          cols.splice(c, 1);
          left--;
        }
        return left > 0;
      },
    };
    await walkChunked(snapshot, sink, slicer, maxRows);
  }

  /**
   * Encode what was written since the last call into the piece of the sheet that is being
   * filled, once it is some rows of text (`TEXT_PIECE`) or with `force`, which also closes the
   * piece so that `drain()` takes it. (No character spans two calls: the text ends with a
   * closed element.)
   */
  private flush(force: boolean): void {
    if (!force && this.xml.length < TEXT_PIECE) return;
    const xml = this.xml;
    this.xml = '';
    if (xml) {
      // A character is three bytes at most (a pair of surrogates is four for two).
      const need = xml.length * 3;
      if (need > PIECE) {
        this.cut();
        const bytes = encoder.encode(xml);
        this.pending.push(bytes);
        this.queued += bytes.length;
      } else {
        if (this.piece && this.used + need > this.piece.length) this.cut();
        const piece = (this.piece ??= this.spare.pop() ?? new Uint8Array(PIECE));
        const written = encoder.encodeInto(xml, piece.subarray(this.used)).written;
        this.used += written;
        this.queued += written;
      }
    }
    if (force) this.cut();
  }

  /** Close the piece that is being filled: it is handed to the archive as it is. */
  private cut(): void {
    if (this.piece && this.used > 0) {
      this.pending.push(this.piece.subarray(0, this.used));
      if (this.sheet.takesBytes) this.lent.push(this.piece);
    }
    this.piece = null;
    this.used = 0;
  }

  /** Write the header row of a block. Called by `row` for the first block; call it directly when there are no rows. */
  header(block: Block): void {
    if (this.headed) return;
    this.headed = true;
    // Column groups slice: the group header lines come first.
    const lines = this.snapshot.groupLines ? this.snapshot.groupLines(block) : [];
    if (this.options.headers) lines.push(block.cols.map((col) => col.header));
    for (const texts of lines) {
      const r = ++this.rowNumber;
      let xml = `<row r="${r}">`;
      texts.forEach((text, index) => {
        if (text !== '') xml += stringCell(this.names[index] + r, text, ' s="1"');
      });
      this.xml += `${xml}</row>`;
    }
  }

  row(sourceIndex: number, block: Block, viewIndex = -1): boolean {
    if (!this.headed) this.header(block);
    if (this.rowNumber >= XLSX_MAX_ROWS || this.sheet.length + this.queued > ZIP_LIMIT) {
      this.full = true;
      return false;
    }
    const { snapshot, names } = this;
    const raw = this.options.raw;
    const r = ++this.rowNumber;
    let level = 0;
    if (this.outline > 0 && snapshot.outline) {
      level = Math.min(this.outline, Math.max(0, snapshot.outline(viewIndex, sourceIndex) | 0));
    }
    let xml = level > 0 ? `<row r="${r}" outlineLevel="${level}">` : `<row r="${r}">`;
    const cols = block.cols;
    // Cell spanning slice: the spanning cells that start in this row become merged regions. Every
    // cell keeps its own value; a spreadsheet shows the first one of a region.
    const spans = this.spans;
    if (spans && sourceIndex >= 0 && viewIndex >= 0 && spans.row(viewIndex, block)) {
      for (let c = 0; c < cols.length; c++) {
        if (spans.rows[c] <= 1 && spans.cols[c] <= 1) continue;
        if (this.merges.length >= XLSX_MAX_MERGES * 4) {
          if (!this.mergesFull) {
            this.mergesFull = true;
            warn(`export to XLSX: only the first ${XLSX_MAX_MERGES} merged cells are written`);
          }
          break;
        }
        this.merges.push(c, r, c + spans.cols[c] - 1, r + spans.rows[c] - 1);
      }
    }
    const note = sourceIndex >= 0 ? snapshot.note : undefined;
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      // Notes-in-exports slice: the note of the cell becomes a comment on it.
      const noted = note ? note(sourceIndex, col) : null;
      if (noted) {
        if (this.comments.length < XLSX_MAX_COMMENTS) {
          this.comments.push({ column: c, row: r, text: noted.text, author: noted.author });
        } else if (!this.commentsFull) {
          this.commentsFull = true;
          warn(`export to XLSX: only the first ${XLSX_MAX_COMMENTS} notes are written`);
        }
      }
      const value = cellValue(snapshot, sourceIndex, col);
      if (value === null || value === undefined || value === '') continue;
      const ref = names[c] + r;
      if (!raw) {
        xml += stringCell(ref, formattedText(snapshot, value, col).text, '');
        continue;
      }
      const style = this.styles.get(col) as ColumnStyle;
      if (style.kind === 'n') {
        let number: number | null = null;
        if (typeof value === 'number') number = value;
        else if (typeof value === 'bigint') {
          // Beyond 2^53 a number cell would lose digits; such integers are written as text.
          if (!tooBigForNumberCell(value)) number = Number(value);
        } else if (typeof value === 'string' && isNumericText(value)) {
          if (!tooBigForNumberCell(value)) number = Number(value);
        }
        if (number !== null) {
          if (Number.isFinite(number)) {
            xml += `<c r="${ref}"${style.style}><v>${numberText(number)}</v></c>`;
          }
          continue;
        }
      } else if (style.kind === 'd') {
        const epoch = toEpoch(value);
        const serial = epoch / MS_PER_DAY + EPOCH_SERIAL;
        // Serials below 61 fall in the 1900 leap-year gap; dates beyond year 9999 do not exist.
        if (serial >= 61 && serial < 2958466) {
          xml += `<c r="${ref}"${style.style}><v>${serial}</v></c>`;
          continue;
        }
      } else if (style.kind === 'b' && typeof value === 'boolean') {
        xml += `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
        continue;
      }
      let text: string;
      if (typeof value === 'string') text = value;
      else if (typeof value === 'bigint') text = String(value);
      else if (typeof value === 'number' && col.type === 'number') {
        // A number in a column written as text: its digits, as a number cell would hold them.
        if (!Number.isFinite(value)) continue;
        text = String(value);
      } else text = snapshot.format(value, col);
      xml += stringCell(ref, text, '');
    }
    this.xml += `${xml}</row>`;
    this.flush(false);
    return true;
  }

  /** The export was stopped: nothing waits for the compressor any more. */
  cancel(): void {
    this.zip.cancel();
  }

  /** Hand encoded pieces to the archive (and to the compressor, which applies backpressure). */
  async drain(): Promise<void> {
    const pending = this.pending;
    this.pending = [];
    // What is in the piece that is being filled stays queued.
    this.queued = this.used;
    const lent = this.lent;
    this.lent = [];
    for (const bytes of pending) await this.sheet.write(bytes);
    // Written: the archive has read them (`takesBytes`), so they can be filled again.
    for (const piece of lent) this.spare.push(piece);
  }

  /** Close the sheet and the archive. Returns the parts of the file in order. */
  async finish(): Promise<BlobPart[]> {
    this.xml += '</sheetData>';
    // Cell spanning slice: the merged regions, cut to the rows that were written.
    const merges = this.merges;
    let refs = '';
    let opened = false;
    for (let i = 0; i < merges.length; i += 4) {
      const last = Math.min(merges[i + 3], this.rowNumber);
      if (last === merges[i + 1] && merges[i + 2] === merges[i]) continue;
      refs += `<mergeCell ref="${columnName(merges[i])}${merges[i + 1]}:${columnName(merges[i + 2])}${last}"/>`;
      this.mergeCount++;
      if (refs.length < PIECE) continue;
      this.xml += (opened ? '' : '<mergeCells>') + refs;
      opened = true;
      refs = '';
      this.flush(true);
    }
    if (opened || refs) this.xml += `${opened ? '' : '<mergeCells>'}${refs}</mergeCells>`;
    this.xml += `${this.commented ? '<legacyDrawing r:id="rId1"/>' : ''}</worksheet>`;
    this.flush(true);
    await this.drain();
    await this.sheet.close();
    if (this.commented) await this.writeComments();
    return this.zip.finish();
  }

  /**
   * Notes-in-exports slice: the comments part, the drawing that gives every comment its box
   * (spreadsheets show a comment only when it has one), and the sheet's relationships to both.
   */
  private async writeComments(): Promise<void> {
    const comments = this.comments;
    const compress = this.options.compress;
    this.commentCount = comments.length;
    const authors: string[] = [];
    const ids = new Map<string, number>();
    for (const comment of comments) {
      if (!ids.has(comment.author)) ids.set(comment.author, authors.push(comment.author) - 1);
    }
    if (authors.length === 0) authors.push('');
    // Both parts are written in pieces: a hundred thousand comments are tens of megabytes of XML.
    const pieces = async (
      name: string,
      head: string,
      tail: string,
      one: (comment: (typeof comments)[number], index: number) => string,
    ): Promise<void> => {
      const file = this.zip.begin(name, compress);
      let xml = head;
      for (let i = 0; i < comments.length; i++) {
        xml += one(comments[i], i);
        if (xml.length < PIECE) continue;
        await file.write(encoder.encode(xml));
        xml = '';
      }
      await file.write(encoder.encode(xml + tail));
      await file.close();
    };
    await pieces(
      'xl/comments1.xml',
      `${XML}<comments xmlns="${NS}"><authors>${authors.map((name) => `<author>${xmlText(name)}</author>`).join('')}</authors><commentList>`,
      '</commentList></comments>',
      (comment) =>
        `<comment ref="${columnName(comment.column)}${comment.row}" authorId="${ids.get(comment.author)}"><text><r><t xml:space="preserve">${xmlText(comment.text)}</t></r></text></comment>`,
    );
    // Shape ids are handed out in blocks of 1,024; the map names the blocks in use.
    const blocks: number[] = [];
    for (let block = 1; block <= Math.floor((1025 + comments.length) / 1024); block++) {
      blocks.push(block);
    }
    await pieces(
      'xl/drawings/vmlDrawing1.vml',
      `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${blocks.join(',')}"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>`,
      '</xml>',
      (comment, index) => {
        // The box stands to the right of its cell, four rows tall; it is hidden until pointed at.
        const top = Math.max(0, comment.row - 2);
        return `<v:shape id="_x0000_s${1025 + index}" type="#_x0000_t202" style="position:absolute;margin-left:60pt;margin-top:2pt;width:160pt;height:64pt;z-index:${index + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"/></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${comment.column + 1}, 15, ${top}, 2, ${comment.column + 3}, 31, ${top + 4}, 1</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${comment.row - 1}</x:Row><x:Column>${comment.column}</x:Column></x:ClientData></v:shape>`;
      },
    );
    this.zip.add(
      'xl/worksheets/_rels/sheet1.xml.rels',
      `${XML}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/><Relationship Id="rId2" Type="${REL}/comments" Target="../comments1.xml"/></Relationships>`,
    );
  }
}
