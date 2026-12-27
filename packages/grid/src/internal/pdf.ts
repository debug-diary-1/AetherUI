/**
 * PDF export slice: a PDF writer with no dependency. Pages of a table with real text, built row
 * by row: a page's content is finished, deflated with the platform's `CompressionStream` and
 * kept as bytes before the next one is started, so the file never exists as one string. The text
 * is in the two standard fonts every reader has (Helvetica and Helvetica-Bold, in the WinAnsi
 * encoding), or in a font the page supplies, of which the glyphs in use are embedded (see
 * `pdf-font.ts`). A tagged file also says what its content is: a table of rows of header and
 * data cells. No DOM, so it also runs outside a browser. See INTERNALS.md, "PDF export".
 */
import type { Block, CellSnapshot, RowSink } from './cell-io.js';
import { SUMMARY_ROW, cellValue, formattedText, rawText } from './cell-io.js';
import { abortable, Slicer } from './chunked.js';
import { BlockSpans } from './export-extras.js';
import type { PdfFont } from './pdf-font.js';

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

/** Characters that are not shown: direction marks, zero-width characters, variation selectors. */
function hidden(point: number): boolean {
  return (
    (point >= 0x200b && point <= 0x200f) ||
    (point >= 0x202a && point <= 0x202e) ||
    (point >= 0x2060 && point <= 0x2069) ||
    (point >= 0xfe00 && point <= 0xfe0f) ||
    (point >= 0xe0100 && point <= 0xe01ef) ||
    point === 0x61c ||
    point === 0xfeff ||
    point === 0x2028 ||
    point === 0x2029
  );
}

/** What stands in for a character a font does not have: a space, a hyphen, a slash, or 0 for nothing. */
function standIn(point: number): number {
  if (point >= 0x2000 && point <= 0x200a) return SPACE;
  if (point === 0xa0 || point === 0x202f || point === 0x205f || point === 0x3000) return SPACE;
  if (point === 0x1680) return SPACE;
  if (point === 0x2212 || (point >= 0x2010 && point <= 0x2012)) return HYPHEN;
  if (point === 0x2044 || point === 0x2215) return 0x2f;
  return 0;
}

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
  const other = standIn(point);
  if (other !== 0) return other;
  return hidden(point) ? -1 : -2;
}

/**
 * Scripts that need a shaping engine or the bidirectional algorithm to be drawn as they are
 * written: Hebrew, Arabic and the other right-to-left scripts, the Indic scripts, Thai, Lao,
 * Tibetan, Myanmar, Khmer and Mongolian. The export has neither: their characters are drawn one
 * glyph each (a run from right to left turned round as a whole) and counted, so that the person
 * who exports is told.
 */
function unshaped(point: number): boolean {
  if (point < 0x300) return false;
  // A combining mark that is still there after composing: it would have to be placed on its
  // letter. The same for the parts of a Hangul syllable written apart and the kana sound marks.
  if (point < 0x590) return point <= 0x36f || (point >= 0x483 && point <= 0x489);
  return (
    point <= 0x109f ||
    (point >= 0x1100 && point <= 0x11ff) ||
    (point >= 0x1ab0 && point <= 0x1aff) ||
    (point >= 0x1dc0 && point <= 0x1dff) ||
    (point >= 0x20d0 && point <= 0x20ff) ||
    point === 0x3099 ||
    point === 0x309a ||
    (point >= 0xfe20 && point <= 0xfe2f) ||
    (point >= 0x1780 && point <= 0x18af) ||
    (point >= 0xa800 && point <= 0xaadf && !(point >= 0xa960 && point <= 0xa97f)) ||
    (point >= 0xfb1d && point <= 0xfdff) ||
    (point >= 0xfe70 && point <= 0xfeff) ||
    (point >= 0x10800 && point <= 0x10fff) ||
    (point >= 0x11000 && point <= 0x11fff) ||
    (point >= 0x1e800 && point <= 0x1efff)
  );
}

/** Letters that are written from right to left. */
function rightToLeft(point: number): boolean {
  return (
    (point >= 0x590 && point <= 0x8ff) ||
    (point >= 0xfb1d && point <= 0xfdff) ||
    (point >= 0xfe70 && point <= 0xfeff) ||
    (point >= 0x10800 && point <= 0x10fff) ||
    (point >= 0x1e800 && point <= 0x1efff)
  );
}

/** How a character takes part in a run of right-to-left text: a letter of it, a digit, or between. */
const RUN_LETTER = 1;
const RUN_DIGIT = 2;
const RUN_BETWEEN = 3;
/** Between letters like any punctuation, but part of a number when it stands between digits. */
const RUN_IN_NUMBER = 4;
const MIRRORED = '()[]{}<>';

function runKind(point: number): number {
  if (rightToLeft(point)) return RUN_LETTER;
  if (point >= 0x30 && point <= 0x39) return RUN_DIGIT;
  if (point === 0x2c || point === 0x2e || point === 0x2d || point === 0x2f || point === 0x3a) {
    return RUN_IN_NUMBER;
  }
  // Spaces and the punctuation of ASCII and Latin-1 go with the letters around them.
  if (point === SPACE || point === 0xa0) return RUN_BETWEEN;
  if (point < 0x30 || (point >= 0x3a && point <= 0x40)) return RUN_BETWEEN;
  if ((point >= 0x5b && point <= 0x60) || (point >= 0x7b && point <= 0x7e)) return RUN_BETWEEN;
  return 0;
}

/** Longest text of one cell that is looked at; the rest could not be shown in a cell anyway. */
const MAX_CELL_CHARS = 4000;

/**
 * One font of the file: how a character becomes a code of the text, how wide a code is, and how
 * codes are written. Encoded text is a string whose characters are those codes; code 10 is a
 * line break in every face.
 */
interface Face {
  /** Width of a code in thousandths of the font size, by code. */
  readonly widths: ArrayLike<number>;
  readonly space: number;
  /** The codes that end a text that was cut. */
  readonly dots: string;
  /** The code written for a character the font does not have. */
  readonly missing: number;
  /** A font of the page: its characters are counted when their script needs shaping. */
  readonly embedded: PdfFont | null;
  /** Bold is drawn with this face by thickening the strokes of the regular font. */
  readonly thicken: boolean;
  /** The code of a character; -1: not shown; -2: the font does not have it. */
  code(point: number): number;
  /** Encoded text as an operand of a text operator. */
  show(text: string): string;
}

function standardFace(bold: boolean): Face {
  const source = bold ? BOLD_WIDTHS : WIDTHS;
  const widths: number[] = [];
  for (let code = 0; code < 256; code++) widths.push(code < SPACE ? 0 : source[code - SPACE]);
  return {
    widths,
    space: SPACE,
    dots: String.fromCharCode(ELLIPSIS),
    missing: 0x3f,
    embedded: null,
    thicken: false,
    code: winAnsi,
    show: literal,
  };
}

const HEX = '0123456789ABCDEF';

function embeddedFace(font: PdfFont, thicken: boolean): Face {
  // The glyphs the layout itself needs come first; a font without one of them does without.
  const space = Math.max(0, font.code(SPACE));
  const question = Math.max(0, font.code(0x3f));
  const ellipsis = font.code(0x2026);
  const period = font.code(0x2e);
  const dots =
    ellipsis >= 0
      ? String.fromCharCode(ellipsis)
      : period >= 0
        ? String.fromCharCode(period, period, period)
        : '';
  // For text from right to left: what every code is to such a run, and the mirror image of a
  // bracket. Nothing of it is looked at until a right-to-left letter has been met.
  const kinds: number[] = [];
  const mirror = new Map<number, number>();
  const opening = new Set<number>();
  const closing = new Set<number>();
  let anyRightToLeft = false;
  const note = (point: number, code: number): void => {
    if (kinds[code] !== undefined) return;
    const kind = runKind(point);
    kinds[code] = kind;
    if (kind === RUN_LETTER) anyRightToLeft = true;
    const at = MIRRORED.indexOf(String.fromCharCode(point));
    if (at >= 0 && point < 0x80) {
      (at & 1 ? closing : opening).add(code);
      const other = font.code(MIRRORED.charCodeAt(at ^ 1));
      if (other >= 0) {
        mirror.set(code, other);
        mirror.set(other, code);
        (at & 1 ? opening : closing).add(other);
        kinds[other] = RUN_BETWEEN;
      }
    }
  };
  /**
   * A line in the order it is drawn, from left to right: a run of right-to-left letters, with
   * the spaces, digits and punctuation between them, is turned round, and the numbers in it
   * are turned back. This is not the bidirectional algorithm: a line that mixes both directions
   * keeps the order of its parts from left to right.
   */
  const visual = (text: string): string => {
    let out = '';
    let i = 0;
    while (i < text.length) {
      if (kinds[text.charCodeAt(i)] !== RUN_LETTER) {
        out += text[i++];
        continue;
      }
      let end = i;
      for (let k = i + 1; k < text.length; k++) {
        const kind = kinds[text.charCodeAt(k)];
        if (kind === RUN_LETTER) end = k;
        else if (kind === undefined || kind === 0) break;
      }
      // A bracket that was opened inside the run is closed with it.
      let open = 0;
      for (let k = i; k <= end; k++) {
        const code = text.charCodeAt(k);
        if (opening.has(code)) open++;
        else if (closing.has(code) && open > 0) open--;
      }
      while (open > 0 && end + 1 < text.length && closing.has(text.charCodeAt(end + 1))) {
        end++;
        open--;
      }
      let digits = '';
      for (let k = end; k >= i; k--) {
        const code = text.charCodeAt(k);
        const kind = kinds[code];
        if (
          kind === RUN_DIGIT ||
          (kind === RUN_IN_NUMBER && digits !== '' && kinds[text.charCodeAt(k - 1)] === RUN_DIGIT)
        ) {
          digits = text[k] + digits;
          continue;
        }
        out += digits;
        digits = '';
        const other = mirror.get(code);
        out += other === undefined ? text[k] : String.fromCharCode(other);
      }
      out += digits;
      i = end + 1;
    }
    return out;
  };
  note(SPACE, space);
  return {
    widths: font.widths,
    space,
    dots,
    missing: question,
    embedded: font,
    thicken,
    code(point: number): number {
      if (point < SPACE) return point === 0x09 ? space : -1;
      if ((point >= 0x7f && point < 0xa0) || point === 0xad || hidden(point)) return -1;
      let code = font.code(point);
      if (code < 0) {
        const other = standIn(point);
        if (other === SPACE) return space;
        if (other === 0) return -2;
        code = font.code(other);
        if (code >= 0) note(other, code);
        return code;
      }
      note(point, code);
      return code;
    },
    show(text: string): string {
      const drawn = anyRightToLeft ? visual(text) : text;
      let out = '<';
      for (let i = 0; i < drawn.length; i++) {
        const code = drawn.charCodeAt(i);
        out += HEX[code >> 12] + HEX[(code >> 8) & 15] + HEX[(code >> 4) & 15] + HEX[code & 15];
      }
      return `${out}>`;
    },
  };
}

/** Whether a text holds characters that compose with the one before them (or, Hangul, with each other). */
function composes(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x300) continue;
    if (
      code <= 0x36f ||
      (code >= 0x483 && code <= 0x489) ||
      (code >= 0x1100 && code <= 0x11ff) ||
      (code >= 0x1ab0 && code <= 0x1aff) ||
      (code >= 0x1dc0 && code <= 0x1dff) ||
      (code >= 0x20d0 && code <= 0x20ff) ||
      code === 0x3099 ||
      code === 0x309a ||
      (code >= 0xfe20 && code <= 0xfe2f)
    ) {
      return true;
    }
  }
  return false;
}

/** Text as a face can draw it: one code per character. */
class Encoder {
  /** Characters written as `?` because the fonts do not have them. */
  replaced = 0;
  /** Characters of scripts that need shaping, written as one glyph each. */
  unshaped = 0;

  /** `breaks`: keep line breaks (as code 10) instead of turning them into spaces. */
  encode(input: string, breaks: boolean, face: Face): string {
    let text = input.length > MAX_CELL_CHARS ? input.slice(0, MAX_CELL_CHARS) : input;
    if (!face.embedded) {
      let plain = true;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code < SPACE || code > 0x7e) {
          plain = false;
          break;
        }
      }
      if (plain) return text;
    }
    // A letter and its combining mark become the one character there is for them: accents, the
    // sound marks of kana, the parts of a Hangul syllable.
    if (composes(text)) text = text.normalize('NFC');
    let out = '';
    for (let i = 0; i < text.length; i++) {
      let point = text.charCodeAt(i);
      if (point === 0x0a || point === 0x0d) {
        if (point === 0x0d && text.charCodeAt(i + 1) === 0x0a) i++;
        out += breaks ? '\n' : String.fromCharCode(face.space);
        continue;
      }
      if (point >= 0xd800 && point <= 0xdbff && i + 1 < text.length) {
        point = text.codePointAt(i) as number;
        if (point > 0xffff) i++;
      }
      const code = face.code(point);
      if (code >= 0) {
        out += String.fromCharCode(code);
        if (face.embedded && point >= 0x300 && unshaped(point)) this.unshaped++;
      } else if (code === -2) {
        out += String.fromCharCode(face.missing);
        this.replaced++;
      }
    }
    return out;
  }
}

/** Width of encoded text in thousandths of the font size. */
function measure(text: string, face: Face): number {
  const widths = face.widths;
  let width = 0;
  for (let i = 0; i < text.length; i++) width += widths[text.charCodeAt(i)] || 0;
  return width;
}

/** The longest start of `text` that fits `limit` (thousandths), with an ellipsis when it is cut. */
function fitText(text: string, face: Face, limit: number): string {
  const widths = face.widths;
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += widths[text.charCodeAt(i)] || 0;
    if (width <= limit) continue;
    const dots = measure(face.dots, face);
    let end = i;
    width -= widths[text.charCodeAt(i)] || 0;
    while (end > 0 && width + dots > limit) {
      end--;
      width -= widths[text.charCodeAt(end)] || 0;
    }
    while (end > 0 && text.charCodeAt(end - 1) === face.space) end--;
    return dots <= limit ? text.slice(0, end) + face.dots : '';
  }
  return text;
}

/** Break encoded text into at most `maxLines` lines that fit `limit`; the last one is cut. */
function wrapText(text: string, face: Face, limit: number, maxLines: number): string[] {
  const widths = face.widths;
  const lines: string[] = [];
  let start = 0;
  while (start < text.length && lines.length < maxLines) {
    if (lines.length === maxLines - 1) {
      // The last line takes what is left, cut to the width.
      let rest = text.slice(start);
      const at = rest.indexOf('\n');
      const more = at >= 0 && at < rest.length - 1;
      if (at >= 0) rest = rest.slice(0, at);
      let line = fitText(rest, face, limit);
      if (more && line === rest) line = fitText(`${rest}${face.dots}`, face, limit);
      lines.push(line);
      break;
    }
    let width = 0;
    let space = -1;
    let end = start;
    for (; end < text.length; end++) {
      const code = text.charCodeAt(end);
      if (code === LINE_BREAK) break;
      width += widths[code] || 0;
      if (width > limit && end > start) break;
      if (code === face.space) space = end;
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
    while (text.charCodeAt(start) === face.space) start++;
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
/**
 * Cells (rows times columns) up to which a file is tagged unless the options say otherwise: the
 * structure is an object per cell, which makes a file about four times as large and twice as
 * slow to write, so a large export gets it only when asked.
 */
export const PDF_AUTO_TAGGED_CELLS = 200_000;
/** Cells up to which a file can be tagged at all; a larger export is always written untagged. */
export const PDF_MAX_TAGGED_CELLS = 1_000_000;
/** Rows of one `TBody` of a tagged table: a reader never meets a list of a million children. */
const BODY_ROWS = 1024;
/** Objects of one object stream, and the size of text at which it is closed. */
const STREAM_OBJECTS = 400;
const STREAM_CHARS = 1 << 16;
/** With `fit: "width"` the table is made smaller down to this share of its size, then it is split. */
const MIN_SCALE = 0.5;
/** Narrowest column, in points before scaling. */
const MIN_COLUMN = 18;
/** CSS pixels to points. */
const PX = 0.75;

export interface PdfWriterOptions {
  /** Stops the export: what is being deflated is dropped, and the pauses reject. */
  signal?: AbortSignal;
  /** Pages the file holds at most; a row that would need one more is refused (`full`). */
  maxPages: number;
  /** Page size in points, orientation applied. */
  width: number;
  height: number;
  margin: number;
  fontSize: number;
  title: string;
  /** A name for the properties of a file without a title (the grid's accessible name). */
  name?: string;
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
  /** The page's fonts for all text and for bold text; null: the standard fonts. */
  font: PdfFont | null;
  boldFont: PdfFont | null;
  /** Write the structure of the content: a table of rows of header and data cells. */
  tagged: boolean;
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
  /** Object number of the page, and the structure element of each of its marked contents. */
  pageId: number;
  parents: number[];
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
  /** Per header line, how far the header of a column group reaches; null: not known. */
  runs: Array<number[] | null>;
}

interface Cell {
  lines: string[];
  bold: boolean;
  /** Columns the cell covers (1 unless it is wide). */
  across: number;
  indent: number;
  /**
   * In a tagged file: the object number of the cell's structure element, written when the cell
   * is placed; 0 for text that is not content (a header repeated on a later page).
   */
  elem: number;
  /** The rest of the element's dictionary: its type, its parent and its attributes. */
  role: string;
}

/** What `BDC` says about content that is not part of the document's structure. */
const ARTIFACT = '/Artifact BMC\n';
const ARTIFACT_HEADER = '/Artifact <</Type /Pagination /Subtype /Header>> BDC\n';
const ARTIFACT_FOOTER = '/Artifact <</Type /Pagination /Subtype /Footer>> BDC\n';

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
  /** Object number of the content of every page, in order, and of the page itself. */
  private pageContents: number[] = [];
  private pageIds: number[] = [];
  /** Finished pages that are not deflated yet. */
  private pending: Array<{ id: number; content: string; pageId: number; parents: number[] }> = [];
  private readonly encoder = new Encoder();
  /** The faces of regular and of bold text. */
  private readonly regular: Face;
  private readonly strong: Face;
  private readonly tagged: boolean;
  /** Objects that wait in the open object stream, and the closed streams that wait for `drain()`. */
  private stream = { id: 0, ids: [] as number[], bodies: [] as string[], chars: 0 };
  private closed: Array<{ id: number; ids: number[]; bodies: string[] }> = [];
  /** Per page, the object that lists the structure element of each marked content. */
  private parentLists: number[] = [];
  /** Structure elements: the document, its children, and the table being written. */
  private docElem = 0;
  private docKids: number[] = [];
  private tableElem = 0;
  private tableKids: number[] = [];
  private bodyElem = 0;
  private bodyRows: number[] = [];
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
    this.regular = options.font ? embeddedFace(options.font, false) : standardFace(false);
    this.strong = options.font
      ? options.boldFont
        ? embeddedFace(options.boldFont, false)
        : embeddedFace(options.font, true)
      : standardFace(true);
    this.tagged = options.tagged;
    // Object streams and the cross-reference stream of a tagged file are of PDF 1.5.
    this.put(bytesOf(`%PDF-${this.tagged ? '1.5' : '1.4'}\n%\u00e2\u00e3\u00cf\u00d3\n`));
    if (this.tagged) this.docElem = this.nextId++;
  }

  /**
   * How many pages `rows` rows of the table that was started with `header()` take, before any
   * of them is written: the count the writer will arrive at for rows of one line, by the same
   * additions `row()` and `place()` make. The first page has the title above its rows and so
   * holds fewer than the pages after it, which start with the header lines when they are
   * repeated and with nothing when they are not. With `wrap` (rows of several lines) or page
   * breaks before groups it is a lower bound: every row counted as one line, no break forced.
   * A file has at least one page: without rows the header stands on one, and without a table
   * `finish()` writes an empty one.
   */
  estimatePages(rows: number): number {
    const table = this.table;
    // No table (no column to write): `finish()` still writes a page, an empty one.
    if (!table) return 1;
    if (rows <= 0) return table.bands.length;
    const { options } = this;
    const rowHeight = table.lineHeight + 2 * table.padY;
    const limit =
      options.height - options.margin - (options.pageNumbers ? options.fontSize * 2 : 0);
    // Rows that go under `top` before `row()` breaks the page: at least one, as there.
    const room = (top: number): number => {
      let y = top;
      let count = 0;
      while (count === 0 || y + rowHeight <= limit) {
        y += rowHeight;
        count++;
        // (A page higher than any real one: counted by division from here.)
        if (count === 4096) return count + Math.max(0, Math.floor((limit - y) / rowHeight));
      }
      return count;
    };
    // The page that `header()` began: the title once, and the header lines.
    const first = room(this.y);
    let pages = 1;
    if (rows > first) {
      // A later page: its header lines are one line each, like the rows.
      let top = options.margin;
      if (options.repeatHeaders) for (let n = 0; n < table.head.length; n++) top += rowHeight;
      pages += Math.ceil((rows - first) / room(top));
    }
    return pages * table.bands.length;
  }

  /** Characters written as `?` because the fonts do not have them. */
  get replaced(): number {
    return this.encoder.replaced;
  }

  /** Characters of scripts that need shaping, written as one glyph each. */
  get unshaped(): number {
    return this.encoder.unshaped;
  }

  /** Whether the file says what its content is (a structure tree). */
  get isTagged(): boolean {
    return this.tagged;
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

  /**
   * An object without a stream of its own that is kept in an object stream: the structure
   * elements of a tagged file, of which there is one per cell, deflate to a tenth together.
   * Its place is noted as -(stream * 65536 + index) - 1.
   */
  private packed(id: number, body: string): void {
    const stream = this.stream;
    if (stream.ids.length === 0) stream.id = this.nextId++;
    this.offsets[id] = -(stream.id * 65536 + stream.ids.length) - 1;
    stream.ids.push(id);
    stream.bodies.push(body);
    stream.chars += body.length;
    if (stream.ids.length >= STREAM_OBJECTS || stream.chars >= STREAM_CHARS) {
      this.closed.push(stream);
      this.stream = { id: 0, ids: [], bodies: [], chars: 0 };
    }
  }

  /** The operator that selects the font of regular or bold text at a size. */
  private fontOp(bold: boolean, size: number): string {
    const face = bold ? this.strong : this.regular;
    // Without a bold font of the page, bold is the regular font with its outlines stroked.
    const shared = !!face.embedded && !this.options.boldFont;
    if (!shared) return `/F${bold ? 2 : 1} ${num(size)} Tf\n`;
    return bold
      ? `/F1 ${num(size)} Tf 2 Tr ${num(size * 0.03)} w 0 G\n`
      : `/F1 ${num(size)} Tf 0 Tr\n`;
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
          pageId: 0,
          parents: [],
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
    // Header lines are bold.
    const encode = (text: string): string => this.encoder.encode(text, false, this.strong);
    const head: string[][] = [];
    const runs: Array<number[] | null> = [];
    if (snapshot.groupLines) {
      const reach = snapshot.groupRuns ? snapshot.groupRuns(block) : [];
      snapshot.groupLines(block).forEach((line, index) => {
        head.push(line.map(encode));
        runs.push(reach[index] && reach[index].length === cols.length ? reach[index] : null);
      });
    }
    if (options.headers) {
      head.push(cols.map((col) => encode(col.header)));
      runs.push(null);
    }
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
      runs,
    };
  }

  // ---------------------------------------------------------------- pages

  private beginPage(): void {
    const table = this.table as Table;
    for (const band of table.bands) {
      band.fills = band.lines = band.text = '';
      band.tx = band.ty = 0;
      band.bold = null;
      band.pageId = this.nextId++;
      band.parents = [];
      band.open.fill(-1);
    }
    this.y = this.options.margin;
    this.rowsOnPage = 0;
    this.dataRows = 0;
    this.started = true;
    if (!this.titled) {
      this.titled = true;
      const title = this.encoder.encode(this.options.title, false, this.strong);
      if (title) {
        const size = this.options.fontSize * 1.4;
        const band = table.bands[0];
        const limit = ((this.options.width - 2 * this.options.margin) / size) * 1000;
        const text = fitText(title, this.strong, limit);
        const width = (measure(text, this.strong) / 1000) * size;
        const x = this.options.rtl
          ? this.options.width - this.options.margin - width
          : this.options.margin;
        const baseline = this.options.height - (this.y + size * 0.8);
        const shown = `${this.fontOp(true, size)}${num(x)} ${num(baseline)} Td ${this.strong.show(text)} Tj\n`;
        if (this.tagged) {
          // The title is the heading of the document.
          const elem = this.nextId++;
          band.text += `/H1 <</MCID ${band.parents.length}>> BDC\n${shown}EMC\n`;
          this.packed(
            elem,
            `<</S/H1/P ${this.docElem} 0 R/Pg ${band.pageId} 0 R/K ${band.parents.length}>>`,
          );
          band.parents.push(elem);
          this.docKids.push(elem);
        } else {
          band.text += shown;
        }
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
    // The header lines are content where the table starts, and a repetition on every later page.
    const real = this.tagged && !this.headed;
    const section = real ? this.nextId++ : 0;
    const lines: number[] = [];
    table.head.forEach((line, index) => {
      const cells: Array<Cell | null> = [];
      const tr = real ? this.nextId++ : 0;
      const kids: number[] = [];
      const headers = index === table.head.length - 1 && this.options.headers;
      for (let k = 0; k < cols.length; k++) {
        let across = 1;
        const run = headers ? null : table.runs[index];
        if (run) {
          // A column group's header reaches over the columns of its group that are on this
          // page; a column in no group has an empty cell of its own.
          const band = table.bandOf[k];
          if (run[k] === 0 && k > 0 && table.bandOf[k - 1] === band) {
            cells.push(null);
            continue;
          }
          while (
            run[k] >= 0 &&
            k + across < cols.length &&
            run[k + across] === 0 &&
            table.bandOf[k + across] === band
          ) {
            across++;
          }
        } else if (!headers) {
          // Without that knowledge: up to the next header of the line.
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
        const elem = real ? this.nextId++ : 0;
        if (real) kids.push(elem);
        cells.push({
          lines: [fitText(line[k], this.strong, limit)],
          bold: true,
          across,
          indent: 0,
          elem,
          role: `/S/TH/P ${tr} 0 R/A<</O/Table/Scope/Column${across > 1 ? `/ColSpan ${across}` : ''}>>`,
        });
      }
      this.place(cells, ROW_HEAD, null);
      if (real) {
        this.packed(tr, `<</S/TR/P ${section} 0 R/K[${kids.map((id) => `${id} 0 R`).join(' ')}]>>`);
        lines.push(tr);
      }
    });
    if (real) {
      this.packed(
        section,
        `<</S/THead/P ${this.tableElem} 0 R/K[${lines.map((id) => `${id} 0 R`).join(' ')}]>>`,
      );
      this.tableKids.push(section);
    }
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
      // The bands and rules of the table are decoration, not content.
      const drawn =
        this.tagged && (band.fills || strokes)
          ? `${ARTIFACT}${band.fills}${strokes}EMC\n`
          : `${band.fills}${strokes}`;
      const content = `q\n${drawn}BT\n0 g\n${band.text}ET\nQ\n`;
      this.pending.push({
        id: this.nextId++,
        content,
        pageId: band.pageId,
        parents: band.parents,
      });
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
        const face = cell.bold ? this.strong : this.regular;
        let marked = false;
        for (let n = 0; n < cell.lines.length; n++) {
          const line = cell.lines[n];
          if (line === '') continue;
          if (this.tagged && !marked) {
            marked = true;
            if (cell.elem > 0) {
              band.text += `/T${kind === ROW_HEAD ? 'H' : 'D'} <</MCID ${band.parents.length}>> BDC\n`;
            } else {
              band.text += kind === ROW_HEAD ? ARTIFACT_HEADER : ARTIFACT;
            }
          }
          const textWidth = (measure(line, face) / 1000) * table.font;
          let x = innerLeft;
          if (side === 1) x += Math.max(0, (innerRight - innerLeft - textWidth) / 2);
          else if (side === 2) x = innerRight - textWidth;
          const baseline =
            pageHeight - (top + table.padY + table.font * 0.92 + n * table.lineHeight);
          if (band.bold !== cell.bold) {
            band.bold = cell.bold;
            band.text += this.fontOp(cell.bold, table.font);
          }
          const dx = num(x - band.tx);
          const dy = num(baseline - band.ty);
          band.text += `${dx} ${dy} Td ${face.show(line)} Tj\n`;
          band.tx += Number(dx);
          band.ty += Number(dy);
        }
        if (marked) band.text += 'EMC\n';
        if (cell.elem > 0) {
          // The element of the cell: with its content when it has any, on the page it is on.
          this.packed(
            cell.elem,
            marked
              ? `<<${cell.role}/Pg ${band.pageId} 0 R/K ${band.parents.length}>>`
              : `<<${cell.role}>>`,
          );
          if (marked) band.parents.push(cell.elem);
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
    this.endTable();
    this.table = this.layout(block);
    if (this.tagged) this.tableElem = this.nextId++;
    this.remaining = block.cols.map(() => 0);
    this.carry = block.cols.map(() => null);
    this.coveredDown = block.cols.map(() => false);
    this.headed = false;
    this.beginPage();
  }

  /** Close the rows written since the last `TBody`. */
  private endBody(): void {
    if (this.bodyRows.length === 0) return;
    this.packed(
      this.bodyElem,
      `<</S/TBody/P ${this.tableElem} 0 R/K[${this.bodyRows.map((id) => `${id} 0 R`).join(' ')}]>>`,
    );
    this.tableKids.push(this.bodyElem);
    this.bodyRows = [];
    this.bodyElem = 0;
  }

  /** Close the structure element of the table being written. */
  private endTable(): void {
    if (!this.tagged || this.tableElem === 0) return;
    this.endBody();
    this.packed(
      this.tableElem,
      `<</S/Table/P ${this.docElem} 0 R/K[${this.tableKids.map((id) => `${id} 0 R`).join(' ')}]>>`,
    );
    this.docKids.push(this.tableElem);
    this.tableKids = [];
    this.tableElem = 0;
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
      const face = summary ? this.strong : this.regular;
      const text = this.encoder.encode(shown.text, options.wrap, face);
      const limit = (Math.max(0, width - 2 * table.padX - indent) / table.font) * 1000;
      const lines = options.wrap
        ? wrapText(text, face, limit, options.maxLines)
        : [fitText(text, face, limit)];
      const cell: Cell = { lines, bold: summary, across: reach, indent, elem: 0, role: '' };
      if (this.tagged) {
        cell.elem = this.nextId++;
        // The row's element takes the number after its cells: see below.
        cell.role =
          down > 1 || across > 1
            ? `/A<</O/Table${down > 1 ? `/RowSpan ${down}` : ''}${across > 1 ? `/ColSpan ${across}` : ''}>>`
            : '';
      }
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
      // A merged cell that goes on from the page before shows its text again at the top: a
      // repetition for the eye, not a second cell.
      for (let k = 0; k < cols.length; k++) {
        const carried = this.carry[k];
        if (cells[k] === null && this.coveredDown[k] && carried) {
          cells[k] = { ...carried, elem: 0 };
          this.coveredDown[k] = false;
        }
      }
    }
    if (this.tagged) {
      const tr = this.nextId++;
      if (this.bodyElem === 0) this.bodyElem = this.nextId++;
      let kids = '';
      for (const cell of cells) {
        if (!cell || cell.elem === 0) continue;
        cell.role = `/S/TD/P ${tr} 0 R${cell.role}`;
        kids += `${kids ? ' ' : ''}${cell.elem} 0 R`;
      }
      this.packed(tr, `<</S/TR/P ${this.bodyElem} 0 R/K[${kids}]>>`);
      this.bodyRows.push(tr);
    }
    this.place(cells, summary ? ROW_SUMMARY : ROW_DATA, below);
    if (this.bodyRows.length >= BODY_ROWS) this.endBody();
    this.dataRows++;
    return true;
  }

  /** Deflate the finished pages and keep their bytes. */
  async drain(): Promise<void> {
    const pending = this.pending;
    this.pending = [];
    // Deflating is work of this thread too: it gives way like the walk over the rows does.
    const slicer = new Slicer(this.options.signal, 6);
    for (const page of pending) {
      if (slicer.due) await slicer.pause();
      const raw = bytesOf(page.content);
      if (this.canDeflate) {
        const packed = await deflate(raw, this.options.signal);
        this.object(page.id, `<< /Length ${packed.length} /Filter /FlateDecode >>`, packed);
      } else {
        this.object(page.id, `<< /Length ${raw.length} >>`, raw);
      }
      this.pageContents.push(page.id);
      this.pageIds.push(page.pageId);
      if (this.tagged) {
        const list = this.nextId++;
        this.packed(list, `[${page.parents.map((id) => `${id} 0 R`).join(' ')}]`);
        this.parentLists.push(list);
      }
    }
    await this.drainStreams(slicer);
  }

  /** Write the object streams that are closed. */
  private async drainStreams(slicer: Slicer): Promise<void> {
    const closed = this.closed;
    this.closed = [];
    for (const stream of closed) {
      if (slicer.due) await slicer.pause();
      // First the number and the offset of every object, then the objects.
      let index = '';
      let at = 0;
      for (let i = 0; i < stream.ids.length; i++) {
        index += `${stream.ids[i]} ${at} `;
        at += stream.bodies[i].length + 1;
      }
      const raw = bytesOf(`${index}\n${stream.bodies.join('\n')}\n`);
      const head = `/Type /ObjStm /N ${stream.ids.length} /First ${index.length + 1}`;
      if (this.canDeflate) {
        const packed = await deflate(raw, this.options.signal);
        this.object(
          stream.id,
          `<< ${head} /Length ${packed.length} /Filter /FlateDecode >>`,
          packed,
        );
      } else {
        this.object(stream.id, `<< ${head} /Length ${raw.length} >>`, raw);
      }
    }
  }

  /** A stream object, deflated when the platform can. */
  private async streamObject(id: number, entries: string, raw: Uint8Array): Promise<void> {
    if (this.canDeflate) {
      const packed = await deflate(raw, this.options.signal);
      this.object(id, `<< ${entries} /Length ${packed.length} /Filter /FlateDecode >>`, packed);
    } else {
      this.object(id, `<< ${entries} /Length ${raw.length} >>`, raw);
    }
  }

  /**
   * The objects of a font of the page: the composite font the text selects (object `id`), the
   * font of its glyphs, its description, the glyphs in use as a TrueType font of their own, and
   * the map from the codes of the text back to characters, which is what makes the text of the
   * file text that can be searched and copied.
   */
  private async embed(
    id: number,
    font: PdfFont,
    tag: string,
    breathe: (index: number) => Promise<void>,
    pause?: () => Promise<void> | null,
  ): Promise<void> {
    const program = await font.subset(pause);
    const points = font.points();
    const name = `${tag}+${font.name}`;
    const file = this.nextId++;
    await this.streamObject(file, `/Length1 ${program.length}`, program);
    const descriptor = this.nextId++;
    this.object(
      descriptor,
      `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${font.box.join(' ')}] /ItalicAngle ${font.italicAngle} /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.capHeight} /StemV 80 /FontFile2 ${file} 0 R >>`,
    );
    const descendant = this.nextId++;
    let widths = '';
    for (let i = 0; i < points.length; i++) {
      widths += `${i % 16 === 0 ? '\n' : ' '}${font.widths[i] || 0}`;
      await breathe(i);
    }
    this.object(
      descendant,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /DW 1000 /W [0 [${widths}\n]] /CIDToGIDMap /Identity >>`,
    );
    // Code to character, a hundred to a block; a character beyond the basic plane as two units.
    const pairs: string[] = [];
    const hex = (value: number): string => value.toString(16).toUpperCase().padStart(4, '0');
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (point < 0) continue;
      const text =
        point > 0xffff
          ? hex(0xd800 + ((point - 0x10000) >> 10)) + hex(0xdc00 + ((point - 0x10000) & 0x3ff))
          : hex(point);
      pairs.push(`<${hex(i)}> <${text}>\n`);
      await breathe(i);
    }
    let map =
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (let i = 0; i < pairs.length; i += 100) {
      const block = pairs.slice(i, i + 100);
      map += `${block.length} beginbfchar\n${block.join('')}endbfchar\n`;
      await breathe(255);
    }
    map += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    const unicode = this.nextId++;
    await this.streamObject(unicode, '', bytesOf(map));
    this.object(
      id,
      `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`,
    );
  }

  /**
   * Close the last page and write the page tree, the fonts, the structure tree and the
   * cross-reference. A file of tens of thousands of pages has as many footers and page objects,
   * so this is sliced too: `pause` is asked after every few hundred objects and yields when the
   * slice is used up.
   */
  async finish(pause?: () => Promise<void> | null): Promise<Uint8Array[]> {
    const { options, tagged } = this;
    const breathe = async (index: number): Promise<void> => {
      if (pause && index % 256 === 255) await pause();
    };
    this.endPage();
    this.endTable();
    await this.drain();
    const media = `[0 0 ${num(options.width)} ${num(options.height)}]`;
    // Every page: its footer (the number of pages is known only now), then its dictionary.
    if (this.pageContents.length === 0) {
      // A file needs a page: nothing was written (no columns), so it is an empty one.
      this.pending.push({
        id: this.nextId++,
        content: 'q\nQ\n',
        pageId: this.nextId++,
        parents: [],
      });
      await this.drain();
    }
    const count = this.pageContents.length;
    const pageIds = this.pageIds;
    const contentsOf: string[] = [];
    let level: Array<{ id: number; count: number }> = [];
    const face = this.regular;
    for (let i = 0; i < count; i++) {
      let contents = `${this.pageContents[i]} 0 R`;
      if (options.pageNumbers) {
        const size = Math.max(6, options.fontSize * 0.85);
        const label = fitText(
          this.encoder.encode(options.pageLabel(i + 1, count), false, face),
          face,
          ((options.width - 2 * options.margin) / size) * 1000,
        );
        const width = (measure(label, face) / 1000) * size;
        const footer = this.nextId++;
        const text = `BT\n${this.fontOp(false, size)}0.35 g ${num((options.width - width) / 2)} ${num(options.margin * 0.5 + size * 0.3)} Td ${face.show(label)} Tj\nET\n`;
        // The number of the page is not part of what the document says.
        const stream = bytesOf(tagged ? `${ARTIFACT_FOOTER}${text}EMC\n` : text);
        this.object(footer, `<< /Length ${stream.length} >>`, stream);
        contents = `[${contents} ${footer} 0 R]`;
      }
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
      // A page of a tagged file names its entry in the list of structure parents.
      const structure = tagged ? ` /StructParents ${i} /Tabs /S` : '';
      this.object(
        pageIds[i],
        `<< /Type /Page /Parent ${parentOf.get(pageIds[i])} 0 R /Contents ${contentsOf[i]}${structure} >>`,
      );
      await breathe(i);
    }
    for (const node of nodes) {
      this.object(
        node.id,
        `<< /Type /Pages /Parent ${parentOf.get(node.id)} 0 R /Kids [${node.kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${node.count} >>`,
      );
    }
    // The resources and the page size are inherited from the root of the tree. Without a bold
    // font of the page, bold text is drawn with the regular one.
    const shared = !!options.font && !options.boldFont;
    this.object(
      2,
      `<< /Type /Pages /Kids [${level.map((kid) => `${kid.id} 0 R`).join(' ')}] /Count ${count} /MediaBox ${media} /Resources << /Font << /F1 3 0 R /F2 ${shared ? 3 : 4} 0 R >> >> >>`,
    );
    const language =
      options.language && /^[A-Za-z0-9-]{1,35}$/.test(options.language)
        ? ` /Lang (${options.language})`
        : '';
    let marked = '';
    if (tagged) {
      // The structure: the document holds the title and the tables; the list of parents says for
      // every page which element each of its marked contents belongs to.
      const root = this.nextId++;
      this.packed(
        this.docElem,
        `<</S/Document/P ${root} 0 R/K[${this.docKids.map((id) => `${id} 0 R`).join(' ')}]>>`,
      );
      const leaves: Array<{ id: number; from: number; to: number }> = [];
      for (let i = 0; i < count; i += 64) {
        const to = Math.min(count, i + 64) - 1;
        let nums = '';
        for (let k = i; k <= to; k++) nums += `${k} ${this.parentLists[k]} 0 R `;
        const id = this.nextId++;
        this.packed(id, `<</Limits[${i} ${to}]/Nums[${nums}]>>`);
        leaves.push({ id, from: i, to });
        await breathe(255);
      }
      const tree = this.nextId++;
      this.packed(tree, `<</Kids[${leaves.map((leaf) => `${leaf.id} 0 R`).join(' ')}]>>`);
      this.packed(
        root,
        `<</Type/StructTreeRoot/K ${this.docElem} 0 R/ParentTree ${tree} 0 R/ParentTreeNextKey ${count}>>`,
      );
      marked = ` /MarkInfo << /Marked true >> /StructTreeRoot ${root} 0 R${options.title || options.name ? ' /ViewerPreferences << /DisplayDocTitle true >>' : ''}`;
    }
    this.object(1, `<< /Type /Catalog /Pages 2 0 R${language}${marked} >>`);
    if (options.font) {
      await this.embed(3, options.font, 'AEGRID', breathe, pause);
      if (options.boldFont) await this.embed(4, options.boldFont, 'AEGRIB', breathe, pause);
    } else {
      this.object(
        3,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      );
    }
    if (!options.font || shared) {
      // Object 4 stays the standard bold font where no bold font of the page takes its place.
      this.object(
        4,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      );
    }
    const now = new Date();
    const two = (value: number) => String(value).padStart(2, '0');
    const stamp = `D:${now.getUTCFullYear()}${two(now.getUTCMonth() + 1)}${two(now.getUTCDate())}${two(now.getUTCHours())}${two(now.getUTCMinutes())}${two(now.getUTCSeconds())}Z`;
    const named = options.title || options.name || '';
    const title = named ? ` /Title ${infoString(named.slice(0, 200))}` : '';
    this.object(5, `<< /Producer (AetherUI grid)${title} /CreationDate (${stamp}) >>`);
    if (tagged) {
      // The objects kept in object streams can only be found through a cross-reference stream.
      if (this.stream.ids.length > 0) {
        this.closed.push(this.stream);
        this.stream = { id: 0, ids: [], bodies: [], chars: 0 };
      }
      await this.drainStreams(new Slicer(this.options.signal, 6));
      const xref = this.nextId++;
      const size = this.nextId;
      const start = this.offset;
      this.offsets[xref] = start;
      // Seven bytes an entry: its kind, then an offset or the number of an object stream, then
      // the index in that stream. Each entry is written as its difference from the one before
      // (the "up" predictor of PNG, a byte in front of every row saying so): the entries of the
      // objects of one stream differ by one, which deflates to almost nothing. A file that is
      // not deflated has the entries as they are: the predictor belongs to the filter.
      const predict = this.canDeflate;
      const row = predict ? 8 : 7;
      const table = new Uint8Array(size * row);
      const entry = new Uint8Array(7);
      const before = new Uint8Array(7);
      for (let id = 0; id < size; id++) {
        const at = id === 0 ? undefined : this.offsets[id];
        let kind = 0;
        let first = 0;
        let second = id === 0 ? 0xffff : 0;
        if (at !== undefined && at < 0) {
          kind = 2;
          first = Math.floor((-at - 1) / 65536);
          second = (-at - 1) % 65536;
        } else if (at !== undefined) {
          kind = 1;
          first = at;
        }
        entry[0] = kind;
        entry[1] = (first / 0x1000000) & 0xff;
        entry[2] = (first >>> 16) & 0xff;
        entry[3] = (first >>> 8) & 0xff;
        entry[4] = first & 0xff;
        entry[5] = second >> 8;
        entry[6] = second & 0xff;
        const p = id * row;
        if (predict) {
          table[p] = 2;
          for (let k = 0; k < 7; k++) {
            table[p + 1 + k] = (entry[k] - before[k]) & 0xff;
            before[k] = entry[k];
          }
        } else {
          table.set(entry, p);
        }
        if (id % 4096 === 0) await breathe(255);
      }
      await this.streamObject(
        xref,
        `/Type /XRef /Size ${size} /W [1 4 2] /Root 1 0 R /Info 5 0 R${predict ? ' /DecodeParms << /Predictor 12 /Columns 7 >>' : ''}`,
        table,
      );
      this.put(bytesOf(`startxref\n${start}\n%%EOF\n`));
      this.flush();
      return this.parts;
    }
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

/** Bytes given to the deflater at a time. */
const DEFLATE_PIECE = 1 << 16;
const unheard = (): void => {};

/**
 * Deflate with the zlib wrapper, which is what the `FlateDecode` filter of PDF reads. An export
 * that is stopped does not wait for the stream: the stream is cancelled, and the call rejects
 * with an `AbortError` at once.
 */
function deflate(bytes: Uint8Array, signal?: AbortSignal): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate') as unknown as {
    writable: WritableStream<Uint8Array>;
    readable: ReadableStream<Uint8Array>;
  };
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  return abortable(deflated(bytes, writer, reader, signal), signal, () => {
    // What the stream still holds is dropped; that it then fails is expected.
    writer.abort().catch(unheard);
    reader.cancel().catch(unheard);
  });
}

async function deflated(
  bytes: Uint8Array,
  writer: WritableStreamDefaultWriter<Uint8Array>,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const read = (async (): Promise<void> => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
    }
  })();
  // A stream that fails (it was cancelled) is reported by `read`; these two only feed it.
  if (bytes.length <= DEFLATE_PIECE) {
    writer.write(bytes).catch(unheard);
  } else {
    // Deflating is work of this thread: a large stream (a font, the cross-references of a
    // million objects) goes in pieces, and other tasks get their turn between them.
    const slicer = new Slicer(signal, 6);
    try {
      for (let at = 0; at < bytes.length; at += DEFLATE_PIECE) {
        await writer.write(bytes.subarray(at, at + DEFLATE_PIECE));
        if (slicer.due) await slicer.pause();
      }
    } catch (error) {
      read.catch(unheard);
      throw error;
    }
  }
  writer.close().catch(unheard);
  await read;
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
