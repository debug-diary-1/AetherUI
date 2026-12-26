/**
 * PDF export slice: a PDF writer with no dependency. Pages of a table with real text (the two
 * standard fonts every reader has, Helvetica and Helvetica-Bold, in the WinAnsi encoding), built
 * row by row: a page's content is finished, deflated with the platform's `CompressionStream` and
 * kept as bytes before the next one is started, so the file never exists as one string. No DOM,
 * so it also runs outside a browser. See INTERNALS.md, "PDF export".
 */
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import { SUMMARY_ROW, cellValue, formattedText, rawText } from './cell-io.js';
import { BlockSpans } from './export-extras.js';

// ---------------------------------------------------------------- text

/**
 * Advance widths of Helvetica and Helvetica-Bold for the codes 32..255 of the WinAnsi encoding,
 * in thousandths of the font size (from the fonts' published metrics; 0: the code has no glyph).
 */
// prettier-ignore
const WIDTHS: readonly number[] = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
// prettier-ignore
const BOLD_WIDTHS: readonly number[] = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

/** Characters of Windows-1252 outside Latin-1: Unicode code point to WinAnsi code. */
// prettier-ignore
const HIGH: Record<number, number> = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };

const SPACE = 0x20;
const HYPHEN = 0x2d;
const ELLIPSIS = 0x85;
const LINE_BREAK = 0x0a;

/**
 * WinAnsi code of a character: its own code in Windows-1252; a space for every Unicode space; a
 * hyphen-minus for the minus sign and the other hyphens; -1 for characters that are not shown
 * (direction marks, zero-width characters, the soft hyphen, controls); -2 for a character the
 * fonts do not have.
 */
function winAnsi(point: number): number {
  if (point < 0x7f) return point >= SPACE ? point : point === 0x09 ? SPACE : -1;
  if (point < 0xa0) return -1;
  if (point <= 0xff) return point === 0xad ? -1 : point;
  const high = HIGH[point];
  if (high !== undefined) return high;
  if (point >= 0x2000 && point <= 0x200a) return SPACE;
  if (point === 0x202f || point === 0x205f || point === 0x3000 || point === 0x1680) return SPACE;
  if (point === 0x2212 || (point >= 0x2010 && point <= 0x2012)) return HYPHEN;
  if (point === 0x2044 || point === 0x2215) return 0x2f;
  if (
    (point >= 0x200b && point <= 0x200f) ||
    (point >= 0x202a && point <= 0x202e) ||
    (point >= 0x2060 && point <= 0x2069) ||
    point === 0x61c ||
    point === 0xfeff ||
    point === 0x2028 ||
    point === 0x2029
  ) {
    return -1;
  }
  return -2;
}

/** Longest text of one cell that is looked at; the rest could not be shown in a cell anyway. */
const MAX_CELL_CHARS = 4000;

/** Text as the fonts can draw it: one character per byte of the WinAnsi encoding. */
class Encoder {
  /** Characters written as `?` because the fonts do not have them. */
  replaced = 0;

  /** `breaks`: keep line breaks (as code 10) instead of turning them into spaces. */
  encode(input: string, breaks: boolean): string {
    let text = input.length > MAX_CELL_CHARS ? input.slice(0, MAX_CELL_CHARS) : input;
    let plain = true;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < SPACE || code > 0x7e) {
        plain = false;
        break;
      }
    }
    if (plain) return text;
    // A letter and its combining accent become the one character the encoding has.
    if (/[\u0300-\u036f]/.test(text)) text = text.normalize('NFC');
    let out = '';
    for (let i = 0; i < text.length; i++) {
      let point = text.charCodeAt(i);
      if (point === 0x0a || point === 0x0d) {
        if (point === 0x0d && text.charCodeAt(i + 1) === 0x0a) i++;
        out += breaks ? '\n' : ' ';
        continue;
      }
      if (point >= 0xd800 && point <= 0xdbff && i + 1 < text.length) {
        point = text.codePointAt(i) as number;
        if (point > 0xffff) i++;
      }
      const code = winAnsi(point);
      if (code >= 0) out += String.fromCharCode(code);
      else if (code === -2) {
        out += '?';
        this.replaced++;
      }
    }
    return out;
  }
}

/** Width of encoded text in thousandths of the font size. */
function measure(text: string, bold: boolean): number {
  const widths = bold ? BOLD_WIDTHS : WIDTHS;
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= SPACE) width += widths[code - SPACE];
  }
  return width;
}

/** The longest start of `text` that fits `limit` (thousandths), with an ellipsis when it is cut. */
function fitText(text: string, bold: boolean, limit: number): string {
  const widths = bold ? BOLD_WIDTHS : WIDTHS;
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += widths[text.charCodeAt(i) - SPACE] || 0;
    if (width <= limit) continue;
    const dots = widths[ELLIPSIS - SPACE];
    let end = i;
    width -= widths[text.charCodeAt(i) - SPACE] || 0;
    while (end > 0 && width + dots > limit) {
      end--;
      width -= widths[text.charCodeAt(end) - SPACE] || 0;
    }
    while (end > 0 && text.charCodeAt(end - 1) === SPACE) end--;
    return dots <= limit ? text.slice(0, end) + String.fromCharCode(ELLIPSIS) : '';
  }
  return text;
}

/** Break encoded text into at most `maxLines` lines that fit `limit`; the last one is cut. */
function wrapText(text: string, bold: boolean, limit: number, maxLines: number): string[] {
  const widths = bold ? BOLD_WIDTHS : WIDTHS;
  const lines: string[] = [];
  let start = 0;
  while (start < text.length && lines.length < maxLines) {
    if (lines.length === maxLines - 1) {
      // The last line takes what is left, cut to the width.
      let rest = text.slice(start);
      const at = rest.indexOf('\n');
      const more = at >= 0 && at < rest.length - 1;
      if (at >= 0) rest = rest.slice(0, at);
      let line = fitText(rest, bold, limit);
      if (more && line === rest) {
        line = fitText(`${rest}${String.fromCharCode(ELLIPSIS)}`, bold, limit);
      }
      lines.push(line);
      break;
    }
    let width = 0;
    let space = -1;
    let end = start;
    for (; end < text.length; end++) {
      const code = text.charCodeAt(end);
      if (code === LINE_BREAK) break;
      width += widths[code - SPACE] || 0;
      if (width > limit && end > start) break;
      if (code === SPACE) space = end;
    }
    if (end >= text.length || text.charCodeAt(end) === LINE_BREAK) {
      lines.push(text.slice(start, end));
      start = end + 1;
      continue;
    }
    // Break after the last space of the line, else inside the word.
    if (space > start) {
      lines.push(text.slice(start, space));
      start = space + 1;
    } else {
      lines.push(text.slice(start, end));
      start = end;
    }
    while (text.charCodeAt(start) === SPACE) start++;
  }
  return lines.length > 0 ? lines : [''];
}

/** A PDF literal string of encoded text. */
function literal(text: string): string {
  return /[\\()]/.test(text) ? `(${text.replace(/[\\()]/g, '\\$&')})` : `(${text})`;
}

/** A number as PDF wants it: at most two decimals, no exponent. */
function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

/** The bytes of a string whose characters are all below 256. */
function bytesOf(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** A text string for the document information: ASCII as it is, else UTF-16 with a byte order mark. */
function infoString(text: string): string {
  // oxlint-disable-next-line no-control-regex
  if (/^[\u0020-\u007e]*$/.test(text)) return literal(text);
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
}

// ---------------------------------------------------------------- options

/** Paper sizes in points (1/72 inch), portrait. */
export const PDF_PAGE_SIZES: Readonly<Record<string, readonly [number, number]>> = {
  a3: [841.89, 1190.55],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  letter: [612, 792],
  legal: [612, 1008],
  tabloid: [792, 1224],
};

/** Smallest and largest side of a page, in points (the largest is the limit of the format). */
export const PDF_MIN_SIDE = 144;
export const PDF_MAX_SIDE = 14400;
/** Pages a file can be asked to hold at most (`maxPages`); the export stops there and says so. */
export const PDF_MAX_PAGES = 50_000;
/**
 * Pages a file holds unless `maxPages` asks for more. A PDF is read and printed: a file of tens
 * of thousands of pages is tens of megabytes and many seconds of work that nobody asked for by
 * choosing "PDF" in a menu over a large table.
 */
export const PDF_DEFAULT_MAX_PAGES = 2000;
/** With `fit: "width"` the table is made smaller down to this share of its size, then it is split. */
const MIN_SCALE = 0.5;
/** Narrowest column, in points before scaling. */
const MIN_COLUMN = 18;
/** CSS pixels to points. */
const PX = 0.75;

export interface PdfWriterOptions {
  /** Pages the file holds at most; a row that would need one more is refused (`full`). */
  maxPages: number;
  /** Page size in points, orientation applied. */
  width: number;
  height: number;
  margin: number;
  fontSize: number;
  title: string;
  headers: boolean;
  repeatHeaders: boolean;
  pageNumbers: boolean;
  fit: 'width' | 'split';
  wrap: boolean;
  maxLines: number;
  /** Columns run from right to left and `start` is the right side. */
  rtl: boolean;
  /** Unformatted values instead of the text the grid shows. */
  raw: boolean;
  compress: boolean;
  language: string | undefined;
  /** The text under a page: its number and the number of pages. */
  pageLabel(page: number, pages: number): string;
  /** Whether a new page starts before this row (the first row of an outermost group). */
  breakBefore?(viewIndex: number): boolean;
}

// ---------------------------------------------------------------- layout

/** The columns of a block that stand side by side on one page. */
interface Band {
  /** First and last column of the block in this band. */
  first: number;
  last: number;
  /** Inline offset of every column of the band from the table's start edge, and the band's width. */
  offsets: number[];
  width: number;
  // The page being written.
  fills: string;
  lines: string;
  text: string;
  /** Text position and font the content stream is at. */
  tx: number;
  ty: number;
  bold: boolean | null;
  /** Top of the vertical line being drawn at each column boundary; -1: none. */
  open: number[];
}

interface Table {
  block: Block;
  scale: number;
  font: number;
  lineHeight: number;
  padX: number;
  padY: number;
  /** Width of every column of the block, in points. */
  widths: number[];
  /** 0 start, 1 center, 2 end; by physical side once `rtl` is applied. */
  aligns: number[];
  bands: Band[];
  bandOf: number[];
  /** Header lines (column group lines, then the column headers), encoded. */
  head: string[][];
}

interface Cell {
  lines: string[];
  bold: boolean;
  /** Columns the cell covers (1 unless it is wide). */
  across: number;
  indent: number;
}

const ROW_HEAD = 0;
const ROW_DATA = 1;
const ROW_SUMMARY = 2;
/** Size of the pieces the file is collected in. */
const BUFFER = 1 << 18;

/**
 * Writes the rows of a snapshot as a table over as many pages as it takes. Use: `header()` for
 * the first block when there may be no rows, `row()` per row (a `RowSink`), `drain()` between
 * time slices, `finish()` for the parts of the file.
 */
export class PdfWriter implements RowSink {
  private parts: Uint8Array[] = [];
  /** Small pieces are gathered here, so the file has thousands of parts and not millions. */
  private buffer = new Uint8Array(BUFFER);
  private used = 0;
  private offset = 0;
  /** Byte offset of every object, by object number. */
  private offsets: number[] = [0];
  private nextId = 6;
  /** Object number of the content of every page, in order. */
  private pageContents: number[] = [];
  /** Finished pages that are not deflated yet. */
  private pending: Array<{ id: number; content: string }> = [];
  private readonly encoder = new Encoder();
  private readonly spans: BlockSpans | null;
  private table: Table | null = null;
  /** Distance of the next row from the top of the page. */
  private y = 0;
  private rowsOnPage = 0;
  /** Rows of the table (not header lines) on the page being written. */
  private dataRows = 0;
  private titled = false;
  /** Whether the table being written has had its header lines. */
  private headed = false;
  /** Per column of the block: rows the merged cell above still covers, and its text. */
  private remaining: number[] = [];
  private carry: Array<Cell | null> = [];
  private readonly canDeflate: boolean;
  /** Whether a row was refused because the file has its most pages. */
  full = false;

  constructor(
    private readonly snapshot: CellSnapshot,
    private readonly options: PdfWriterOptions,
  ) {
    this.spans = BlockSpans.of(snapshot);
    let deflate = false;
    if (options.compress && typeof CompressionStream !== 'undefined') {
      try {
        new CompressionStream('deflate');
        deflate = true;
      } catch {
        // Stored without compression.
      }
    }
    this.canDeflate = deflate;
    this.put(bytesOf('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'));
  }

  /**
   * About how many pages `rows` rows of the table that was started with `header()` take, before
   * any of them is written: the rows of one line that fit a page, times the pages a row is
   * split over. Exact for rows of one line; a lower bound with `wrap` or group page breaks.
   */
  estimatePages(rows: number): number {
    const table = this.table;
    if (!table) return rows > 0 ? 1 : 0;
    const { options } = this;
    const rowHeight = table.lineHeight + 2 * table.padY;
    const limit =
      options.height - options.margin - (options.pageNumbers ? options.fontSize * 2 : 0);
    // The room under what the first page has above its rows (header lines, and the title once).
    const perPage = Math.max(1, Math.floor((limit - this.y) / rowHeight));
    return Math.max(1, Math.ceil(rows / perPage)) * table.bands.length;
  }

  /** Characters written as `?` because the fonts do not have them. */
  get replaced(): number {
    return this.encoder.replaced;
  }

  /** Pages finished or begun. */
  get pageCount(): number {
    return this.pageContents.length + this.pending.length + this.openPages();
  }

  private openPages(): number {
    return this.table && this.started ? this.table.bands.length : 0;
  }

  /** Whether the page being written has anything on it. */
  private started = false;

  private put(bytes: Uint8Array): void {
    this.offset += bytes.length;
    if (bytes.length > BUFFER - this.used) {
      this.flush();
      if (bytes.length >= BUFFER >> 2) {
        this.parts.push(bytes);
        return;
      }
    }
    this.buffer.set(bytes, this.used);
    this.used += bytes.length;
  }

  private flush(): void {
    if (this.used === 0) return;
    this.parts.push(this.buffer.subarray(0, this.used));
    this.buffer = new Uint8Array(BUFFER);
    this.used = 0;
  }

  private object(id: number, body: string, stream?: Uint8Array): void {
    this.offsets[id] = this.offset;
    if (!stream) {
      this.put(bytesOf(`${id} 0 obj\n${body}\nendobj\n`));
      return;
    }
    this.put(bytesOf(`${id} 0 obj\n${body}\nstream\n`));
    this.put(stream);
    this.put(bytesOf('\nendstream\nendobj\n'));
  }

  // ---------------------------------------------------------------- table layout

  private layout(block: Block): Table {
    const { options, snapshot } = this;
    const cols = block.cols;
    const content = options.width - 2 * options.margin;
    const natural = cols.map((col) => Math.max(MIN_COLUMN, (col.width || 100) * PX));
    let total = 0;
    for (const width of natural) total += width;
    let scale = 1;
    if (options.fit === 'width' && total > content) scale = Math.max(MIN_SCALE, content / total);
    const widths = natural.map((width) => Math.min(content, width * scale));
    const bands: Band[] = [];
    const bandOf: number[] = [];
    let band: Band | null = null;
    for (let k = 0; k < cols.length; k++) {
      // Rounding must not push the last column of a table that fits onto a page of its own.
      if (!band || band.width + widths[k] > content + 0.01) {
        band = {
          first: k,
          last: k,
          offsets: [],
          width: 0,
          fills: '',
          lines: '',
          text: '',
          tx: 0,
          ty: 0,
          bold: null,
          open: [],
        };
        bands.push(band);
      }
      band.last = k;
      band.offsets.push(band.width);
      band.width += widths[k];
      bandOf.push(bands.length - 1);
    }
    for (const each of bands)
      each.open = Array.from({ length: each.last - each.first + 2 }, () => -1);
    const font = options.fontSize * scale;
    const encode = (text: string): string => this.encoder.encode(text, false);
    const head: string[][] = [];
    if (snapshot.groupLines)
      for (const line of snapshot.groupLines(block)) head.push(line.map(encode));
    if (options.headers) head.push(cols.map((col) => encode(col.header)));
    return {
      block,
      scale,
      font,
      lineHeight: font * 1.25,
      padX: font * 0.45,
      padY: font * 0.3,
      widths,
      aligns: cols.map((col) => {
        // `start` and `end` follow the direction; `left` and `right` are sides of the page.
        switch (col.align) {
          case 'center':
            return 1;
          case 'left':
            return 0;
          case 'right':
            return 2;
          case 'end':
            return options.rtl ? 0 : 2;
          default:
            return options.rtl ? 2 : 0;
        }
      }),
      bands,
      bandOf,
      head,
    };
  }

  // ---------------------------------------------------------------- pages

  private beginPage(): void {
    const table = this.table as Table;
    for (const band of table.bands) {
      band.fills = band.lines = band.text = '';
      band.tx = band.ty = 0;
      band.bold = null;
      band.open.fill(-1);
    }
    this.y = this.options.margin;
    this.rowsOnPage = 0;
    this.dataRows = 0;
    this.started = true;
    if (!this.titled) {
      this.titled = true;
      const title = this.encoder.encode(this.options.title, false);
      if (title) {
        const size = this.options.fontSize * 1.4;
        const band = table.bands[0];
        const limit = ((this.options.width - 2 * this.options.margin) / size) * 1000;
        const text = fitText(title, true, limit);
        const width = (measure(text, true) / 1000) * size;
        const x = this.options.rtl
          ? this.options.width - this.options.margin - width
          : this.options.margin;
        const baseline = this.options.height - (this.y + size * 0.8);
        band.text += `/F2 ${num(size)} Tf ${num(x)} ${num(baseline)} Td ${literal(text)} Tj\n`;
        band.tx = x;
        band.ty = baseline;
        this.y += size * 1.6;
      }
    }
    if (table.head.length > 0 && (this.options.repeatHeaders || !this.headed)) this.head();
    this.headed = true;
  }

  /** The header lines of the table, at the top of a page. */
  private head(): void {
    const table = this.table as Table;
    const cols = table.block.cols;
    table.head.forEach((line, index) => {
      const cells: Array<Cell | null> = [];
      const headers = index === table.head.length - 1 && this.options.headers;
      for (let k = 0; k < cols.length; k++) {
        let across = 1;
        if (!headers) {
          // A column group's header reaches over its columns: up to the next header of the line.
          const band = table.bandOf[k];
          if (
            line[k] === '' &&
            k > 0 &&
            table.bandOf[k - 1] === band &&
            cells[k - 1] !== undefined
          ) {
            let before = k - 1;
            while (before > 0 && line[before] === '' && table.bandOf[before - 1] === band) before--;
            if (line[before] !== '') {
              cells.push(null);
              continue;
            }
          }
          while (
            line[k] !== '' &&
            k + across < cols.length &&
            line[k + across] === '' &&
            table.bandOf[k + across] === band
          ) {
            across++;
          }
        }
        const width = table.widths.slice(k, k + across).reduce((sum, each) => sum + each, 0);
        const limit = (Math.max(0, width - 2 * table.padX) / table.font) * 1000;
        cells.push({ lines: [fitText(line[k], true, limit)], bold: true, across, indent: 0 });
      }
      this.place(cells, ROW_HEAD, null);
    });
  }

  private endPage(): void {
    const table = this.table;
    if (!table || !this.started) return;
    this.started = false;
    for (const band of table.bands) {
      // The vertical lines that are still open end at the last row.
      for (let i = 0; i < band.open.length; i++) {
        if (band.open[i] >= 0) this.vertical(band, i, this.y);
      }
      const strokes = band.lines ? `0.5 w 0.72 G\n${band.lines}S\n` : '';
      const content = `q\n${band.fills}${strokes}BT\n0 g\n${band.text}ET\nQ\n`;
      this.pending.push({ id: this.nextId++, content });
    }
  }

  /** Physical left edge of the band's column boundary `i` (0: before its first column). */
  private edge(band: Band, i: number): number {
    const inline = i <= band.last - band.first ? band.offsets[i] : band.width;
    return this.options.rtl
      ? this.options.width - this.options.margin - inline
      : this.options.margin + inline;
  }

  private vertical(band: Band, i: number, bottom: number): void {
    const x = num(this.edge(band, i));
    const height = this.options.height;
    band.lines += `${x} ${num(height - band.open[i])} m ${x} ${num(height - bottom)} l\n`;
    band.open[i] = -1;
  }

  /**
   * Put one row on the page. `cells` has an entry per column of the block: a cell, or null for a
   * position another cell covers. `below`: per column whether its cell goes on in the next row.
   */
  private place(cells: Array<Cell | null>, kind: number, below: boolean[] | null): void {
    const table = this.table as Table;
    const { options } = this;
    let lineCount = 1;
    for (const cell of cells)
      if (cell && cell.lines.length > lineCount) lineCount = cell.lines.length;
    const rowHeight = lineCount * table.lineHeight + 2 * table.padY;
    const top = this.y;
    const bottom = top + rowHeight;
    const pageHeight = options.height;
    for (const band of table.bands) {
      const x0 = this.edge(band, 0);
      const x1 = this.edge(band, band.last - band.first + 1);
      const left = Math.min(x0, x1);
      if (kind !== ROW_DATA) {
        band.fills += `${kind === ROW_HEAD ? '0.9' : '0.95'} g ${num(left)} ${num(pageHeight - bottom)} ${num(band.width)} ${num(rowHeight)} re f\n`;
      }
      if (this.rowsOnPage === 0) {
        band.lines += `${num(x0)} ${num(pageHeight - top)} m ${num(x1)} ${num(pageHeight - top)} l\n`;
      }
      // The line under the row, in stretches: not under a merged cell that goes on below.
      let from = -1;
      for (let k = band.first; k <= band.last + 1; k++) {
        const open = k <= band.last && !(below && below[k]);
        if (open && from < 0) from = k;
        if (!open && from >= 0) {
          band.lines += `${num(this.edge(band, from - band.first))} ${num(pageHeight - bottom)} m ${num(this.edge(band, k - band.first))} ${num(pageHeight - bottom)} l\n`;
          from = -1;
        }
      }
      for (let k = band.first; k <= band.last; k++) {
        const i = k - band.first;
        const cell = cells[k];
        // A vertical line stands where a cell starts; a wide cell has none inside.
        const starts = cell !== null || (kind !== ROW_HEAD && this.coveredDown[k]);
        if (starts && band.open[i] < 0) band.open[i] = top;
        else if (!starts && band.open[i] >= 0) this.vertical(band, i, top);
        if (!cell) continue;
        let width = 0;
        for (let n = 0; n < cell.across && k + n <= band.last; n++) width += table.widths[k + n];
        const a = this.edge(band, i);
        const cellLeft = options.rtl ? a - width : a;
        // The box the text stands in: the cell without its padding and the indent of its level.
        const innerLeft = cellLeft + table.padX + (options.rtl ? 0 : cell.indent);
        const innerRight = cellLeft + width - table.padX - (options.rtl ? cell.indent : 0);
        // The header of a column group starts where its columns start.
        const side = kind === ROW_HEAD && cell.across > 1 ? (options.rtl ? 2 : 0) : table.aligns[k];
        for (let n = 0; n < cell.lines.length; n++) {
          const line = cell.lines[n];
          if (line === '') continue;
          const textWidth = (measure(line, cell.bold) / 1000) * table.font;
          let x = innerLeft;
          if (side === 1) x += Math.max(0, (innerRight - innerLeft - textWidth) / 2);
          else if (side === 2) x = innerRight - textWidth;
          const baseline =
            pageHeight - (top + table.padY + table.font * 0.92 + n * table.lineHeight);
          if (band.bold !== cell.bold) {
            band.bold = cell.bold;
            band.text += `/F${cell.bold ? 2 : 1} ${num(table.font)} Tf\n`;
          }
          const dx = num(x - band.tx);
          const dy = num(baseline - band.ty);
          band.text += `${dx} ${dy} Td ${literal(line)} Tj\n`;
          band.tx += Number(dx);
          band.ty += Number(dy);
        }
      }
      const end = band.last - band.first + 1;
      if (band.open[end] < 0) band.open[end] = top;
    }
    this.y = bottom;
    this.rowsOnPage++;
  }

  /** Per column: the position is covered by a merged cell from a row above (no cell, but a line). */
  private coveredDown: boolean[] = [];

  // ---------------------------------------------------------------- rows

  /** Start the table of a block (and its first page). Call it directly when there are no rows. */
  header(block: Block): void {
    if (this.table && this.table.block === block) return;
    this.endPage();
    this.table = this.layout(block);
    this.remaining = block.cols.map(() => 0);
    this.carry = block.cols.map(() => null);
    this.coveredDown = block.cols.map(() => false);
    this.headed = false;
    this.beginPage();
  }

  row(sourceIndex: number, block: Block, viewIndex = -1): boolean {
    const { snapshot, options } = this;
    if (!this.table || this.table.block !== block) {
      if (this.pageCount >= this.options.maxPages) {
        this.full = true;
        return false;
      }
      this.header(block);
    }
    const table = this.table as Table;
    const cols = block.cols;
    const summary = sourceIndex === SUMMARY_ROW;
    const spans = this.spans;
    const spanned = !summary && !!spans && viewIndex >= 0 && spans.row(viewIndex, block);
    const level = snapshot.outline ? Math.max(0, snapshot.outline(viewIndex, sourceIndex) | 0) : 0;
    const cells: Array<Cell | null> = [];
    const below: boolean[] = [];
    let first = true;
    for (let k = 0; k < cols.length; k++) {
      const col = cols[k];
      let down = 1;
      let across = 1;
      if (spanned) {
        down = (spans as BlockSpans).rows[k];
        across = (spans as BlockSpans).cols[k];
      }
      this.coveredDown[k] = false;
      if (down === 0) {
        // Covered: by the merged cell above (its box goes on), or by a wide cell of this row.
        if (this.remaining[k] > 0) {
          this.remaining[k]--;
          this.coveredDown[k] = true;
        }
        below.push(this.remaining[k] > 0);
        cells.push(null);
        continue;
      }
      // A wide cell is cut at the end of its page.
      let reach = across;
      while (reach > 1 && table.bandOf[k + reach - 1] !== table.bandOf[k]) reach--;
      let width = 0;
      for (let n = 0; n < reach; n++) width += table.widths[k + n];
      const indent = first && level > 0 ? Math.min(width / 2, level * table.font * 0.9) : 0;
      first = false;
      const value = cellValue(snapshot, sourceIndex, col);
      const shown = options.raw
        ? rawText(snapshot, value, col)
        : formattedText(snapshot, value, col);
      const text = this.encoder.encode(shown.text, options.wrap);
      const limit = (Math.max(0, width - 2 * table.padX - indent) / table.font) * 1000;
      const lines = options.wrap
        ? wrapText(text, summary, limit, options.maxLines)
        : [fitText(text, summary, limit)];
      const cell: Cell = { lines, bold: summary, across: reach, indent };
      cells.push(cell);
      this.remaining[k] = down - 1;
      this.carry[k] = down > 1 ? cell : null;
      below.push(down > 1);
    }
    let lineCount = 1;
    for (const cell of cells)
      if (cell && cell.lines.length > lineCount) lineCount = cell.lines.length;
    const height = lineCount * table.lineHeight + 2 * table.padY;
    const limit =
      options.height - options.margin - (options.pageNumbers ? options.fontSize * 2 : 0);
    const forced = summary && this.dataRows > 0 && !!options.breakBefore?.(viewIndex);
    if (forced || (this.y + height > limit && this.dataRows > 0)) {
      if (this.pageCount + table.bands.length > this.options.maxPages) {
        this.full = true;
        return false;
      }
      this.endPage();
      this.beginPage();
      // A merged cell that goes on from the page before shows its text again at the top.
      for (let k = 0; k < cols.length; k++) {
        if (cells[k] === null && this.coveredDown[k] && this.carry[k]) {
          cells[k] = this.carry[k];
          this.coveredDown[k] = false;
        }
      }
    }
    this.place(cells, summary ? ROW_SUMMARY : ROW_DATA, below);
    this.dataRows++;
    return true;
  }

  /** Deflate the finished pages and keep their bytes. */
  async drain(): Promise<void> {
    const pending = this.pending;
    this.pending = [];
    for (const page of pending) {
      const raw = bytesOf(page.content);
      if (this.canDeflate) {
        const packed = await deflate(raw);
        this.object(page.id, `<< /Length ${packed.length} /Filter /FlateDecode >>`, packed);
      } else {
        this.object(page.id, `<< /Length ${raw.length} >>`, raw);
      }
      this.pageContents.push(page.id);
    }
  }

  /**
   * Close the last page and write the page tree, the fonts and the cross-reference table. A file
   * of tens of thousands of pages has as many footers and page objects, so this is sliced too:
   * `pause` is asked after every few hundred objects and yields when the slice is used up.
   */
  async finish(pause?: () => Promise<void> | null): Promise<Uint8Array[]> {
    const { options } = this;
    const breathe = async (index: number): Promise<void> => {
      if (pause && index % 256 === 255) await pause();
    };
    this.endPage();
    await this.drain();
    const media = `[0 0 ${num(options.width)} ${num(options.height)}]`;
    // Every page: its footer (the number of pages is known only now), then its dictionary.
    if (this.pageContents.length === 0) {
      // A file needs a page: nothing was written (no columns), so it is an empty one.
      this.pending.push({ id: this.nextId++, content: 'q\nQ\n' });
      await this.drain();
    }
    const count = this.pageContents.length;
    const pageIds: number[] = [];
    const contentsOf: string[] = [];
    let level: Array<{ id: number; count: number }> = [];
    for (let i = 0; i < count; i++) {
      let contents = `${this.pageContents[i]} 0 R`;
      if (options.pageNumbers) {
        const size = Math.max(6, options.fontSize * 0.85);
        const label = fitText(
          this.encoder.encode(options.pageLabel(i + 1, count), false),
          false,
          ((options.width - 2 * options.margin) / size) * 1000,
        );
        const width = (measure(label, false) / 1000) * size;
        const footer = this.nextId++;
        const stream = bytesOf(
          `BT\n/F1 ${num(size)} Tf 0.35 g ${num((options.width - width) / 2)} ${num(options.margin * 0.5 + size * 0.3)} Td ${literal(label)} Tj\nET\n`,
        );
        this.object(footer, `<< /Length ${stream.length} >>`, stream);
        contents = `[${contents} ${footer} 0 R]`;
      }
      pageIds.push(this.nextId++);
      contentsOf.push(contents);
      level.push({ id: pageIds[i], count: 1 });
      await breathe(i);
    }
    // The page tree: nodes of at most 32 children, so a reader finds a page in a few steps.
    const parentOf = new Map<number, number>();
    const nodes: Array<{ id: number; kids: number[]; count: number }> = [];
    while (level.length > 32) {
      const next: Array<{ id: number; count: number }> = [];
      for (let i = 0; i < level.length; i += 32) {
        const kids = level.slice(i, i + 32);
        const id = this.nextId++;
        let total = 0;
        for (const kid of kids) {
          parentOf.set(kid.id, id);
          total += kid.count;
        }
        nodes.push({ id, kids: kids.map((kid) => kid.id), count: total });
        next.push({ id, count: total });
      }
      level = next;
    }
    for (const kid of level) parentOf.set(kid.id, 2);
    for (let i = 0; i < count; i++) {
      this.object(
        pageIds[i],
        `<< /Type /Page /Parent ${parentOf.get(pageIds[i])} 0 R /Contents ${contentsOf[i]} >>`,
      );
      await breathe(i);
    }
    for (const node of nodes) {
      this.object(
        node.id,
        `<< /Type /Pages /Parent ${parentOf.get(node.id)} 0 R /Kids [${node.kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${node.count} >>`,
      );
    }
    // The resources and the page size are inherited from the root of the tree.
    this.object(
      2,
      `<< /Type /Pages /Kids [${level.map((kid) => `${kid.id} 0 R`).join(' ')}] /Count ${count} /MediaBox ${media} /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
    );
    const language =
      options.language && /^[A-Za-z0-9-]{1,35}$/.test(options.language)
        ? ` /Lang (${options.language})`
        : '';
    this.object(1, `<< /Type /Catalog /Pages 2 0 R${language} >>`);
    this.object(
      3,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    );
    this.object(
      4,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    );
    const now = new Date();
    const two = (value: number) => String(value).padStart(2, '0');
    const stamp = `D:${now.getUTCFullYear()}${two(now.getUTCMonth() + 1)}${two(now.getUTCDate())}${two(now.getUTCHours())}${two(now.getUTCMinutes())}${two(now.getUTCSeconds())}Z`;
    const title = options.title ? ` /Title ${infoString(options.title.slice(0, 200))}` : '';
    this.object(5, `<< /Producer (AetherUI grid)${title} /CreationDate (${stamp}) >>`);
    const size = this.nextId;
    const start = this.offset;
    let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let id = 1; id < size; id++) {
      xref += `${String(this.offsets[id]).padStart(10, '0')} 00000 n \n`;
      if (id % 4096 === 0) {
        this.put(bytesOf(xref));
        xref = '';
        await breathe(255);
      }
    }
    this.put(
      bytesOf(
        `${xref}trailer\n<< /Size ${size} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`,
      ),
    );
    this.flush();
    return this.parts;
  }
}

/** Deflate with the zlib wrapper, which is what the `FlateDecode` filter of PDF reads. */
async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate') as unknown as {
    writable: WritableStream<Uint8Array>;
    readable: ReadableStream<Uint8Array>;
  };
  const writer = stream.writable.getWriter();
  void writer.write(bytes);
  void writer.close();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
