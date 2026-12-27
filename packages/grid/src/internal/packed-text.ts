/**
 * Calculated columns slice: the text of a calculated column as the Worker hands it over, a few
 * buffers a column instead of a string a cell. A column of text over hundreds of thousands of
 * rows is millions of strings, and tens of millions of them on the page make the engine's
 * collections of memory pause it; bytes in a buffer are nothing to collect. A cell's text is
 * made when it is read (`get`), from the UTF-16 code units exactly as they were.
 *
 * A stretch of rows is `ends` and `bytes` (`CorePackedText`, made by `packText` in
 * pipeline-core.ts): `ends[k]` is where the text of row k ends in `bytes`, with the top bit set
 * when the row is stored wide (two bytes a code unit, low byte first, from an even offset);
 * other rows take a byte a code unit. A row without bytes is blank.
 */
import type { CorePackedText } from './pipeline-core.js';

export const WIDE = 0x80000000;
const EMPTY = new Uint8Array(0);
const NO_UNITS = new Uint16Array(0);
export const LOW_FIRST = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
export const END = 0x7fffffff;
/** Code units turned into text at a time (arguments of one call). */
const BLOCK = 8192;

export interface Stretch extends CorePackedText {
  /** The row of its first cell. */
  from: number;
}

/** The text of rows `first` to `last` of a stretch, appended to `out`. */
export function unpackRows(
  packed: CorePackedText,
  first: number,
  last: number,
  out: Array<string | null>,
): void {
  const { ends, bytes } = packed;
  let at = first === 0 ? 0 : ends[first - 1] & END;
  for (let k = first; k <= last; k++) {
    const end = ends[k] & END;
    if (end === at) {
      out.push(null);
      continue;
    }
    if (ends[k] >= WIDE) {
      let text = '';
      const units = new Uint16Array(Math.min(BLOCK, (end - at) >> 1));
      for (let p = at + (at & 1); p < end;) {
        let count = 0;
        for (; count < BLOCK && p < end; p += 2) units[count++] = bytes[p] | (bytes[p + 1] << 8);
        text += String.fromCharCode.apply(
          null,
          (count === units.length ? units : units.subarray(0, count)) as unknown as number[],
        );
      }
      out.push(text);
    } else if (end - at <= BLOCK) {
      out.push(String.fromCharCode.apply(null, bytes.subarray(at, end) as unknown as number[]));
    } else {
      let text = '';
      for (let p = at; p < end; p += BLOCK) {
        text += String.fromCharCode.apply(
          null,
          bytes.subarray(p, Math.min(end, p + BLOCK)) as unknown as number[],
        );
      }
      out.push(text);
    }
    at = end;
  }
}

/** Rows read one after the other are made into text a block at a time: this many, of about this much text. */
const BLOCK_ROWS = 256;
const BLOCK_BYTES = 32768;
/** How many rows in a row make a reader one that goes through the column. */
const RUN = 4;

/**
 * Decoders that turn a block of code units into text in one call, where that is exact:
 * windows-1252 (what `latin1` names) is one byte a character and differs from the code units
 * only in 0x80 to 0x9F, and UTF-16 only replaces half a surrogate pair. A block with either goes
 * the slow way. (UTF-16 is read from the bytes of a `Uint16Array`, so only where those are low
 * byte first.)
 */
export const narrowDecoder =
  typeof TextDecoder === 'undefined' ? null : new TextDecoder('windows-1252');
const wideDecoder =
  typeof TextDecoder === 'undefined' || new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1
    ? null
    : // (Without `ignoreBOM` a decoder drops U+FEFF at the start of what it is given.)
      new TextDecoder('utf-16le', { ignoreBOM: true });
/** Below this many code units a decoder costs more than it saves. */
const DECODE_FROM = 64;

function slowText(units: Uint8Array | Uint16Array): string {
  if (units.length <= BLOCK) return String.fromCharCode.apply(null, units as unknown as number[]);
  let text = '';
  for (let p = 0; p < units.length; p += BLOCK) {
    text += String.fromCharCode.apply(
      null,
      units.subarray(p, Math.min(units.length, p + BLOCK)) as unknown as number[],
    );
  }
  return text;
}

/** Code units as text. */
function textOf(units: Uint8Array | Uint16Array): string {
  const n = units.length;
  if (n < DECODE_FROM) return slowText(units);
  if (units instanceof Uint8Array) {
    if (!narrowDecoder) return slowText(units);
    for (let p = 0; p < n; p++) if ((units[p] & 0xe0) === 0x80) return slowText(units);
    return narrowDecoder.decode(units);
  }
  if (!wideDecoder) return slowText(units);
  for (let p = 0; p < n; p++) if ((units[p] & 0xf800) === 0xd800) return slowText(units);
  return wideDecoder.decode(units);
}

/** A text column in stretches of rows, filled front to back, with the cells written since. */
/** Arrays to make the text of a short row from, by its length: no array is made for a row. */
const SHORT = 256;
const shorts: number[][] = [];
const one: Array<string | null> = [];

/** The text of one row: what a reader in no order (a paint, a sorted view) asks for. */
function single(stretch: Stretch, row: number): string | null {
  const { ends, bytes } = stretch;
  const end = ends[row] & END;
  let at = row === 0 ? 0 : ends[row - 1] & END;
  if (end === at) return null;
  const wide = ends[row] >= WIDE;
  if (wide) at += at & 1;
  const count = wide ? (end - at) >> 1 : end - at;
  if (count > SHORT) {
    one.length = 0;
    unpackRows(stretch, row, row, one);
    return one[0];
  }
  const units = (shorts[count] ??= Array.from({ length: count }, () => 0));
  if (wide) for (let k = 0; k < count; k++, at += 2) units[k] = bytes[at] | (bytes[at + 1] << 8);
  else for (let k = 0; k < count; k++) units[k] = bytes[at + k];
  return String.fromCharCode.apply(null, units);
}

/** What `PackedText.raw` answers. */
export const RAW_OTHER = 0;
export const RAW_BLANK = 1;
export const RAW_UNITS = 2;

export class PackedText {
  readonly rowCount: number;
  /** The stretches, in the order of their rows and without gaps. */
  readonly stretches: Stretch[] = [];
  /** The column was computed again or dropped: these buffers are no longer what it holds. */
  retired = false;
  /** Cells written after the column was computed (an edit of a cell the formula reads). */
  written: Map<number, string | null> | null = null;
  private last: Stretch | null = null;
  // A reader that goes through the column row by row (an export, find, the keys of a sort made
  // here) gets its rows from one text for a block of them, which costs a fraction of making
  // each row's text from its bytes; a reader of single rows (a paint) does not pay for a block.
  private previous = -2;
  private run = 0;
  private blockIn: Stretch | null = null;
  private blockFirst = 0;
  private blockText = '';
  /** Where each row of the block begins in `blockText`, and where the last one ends. */
  private blockAt = new Uint32Array(BLOCK_ROWS + 1);
  private blockRows = 0;

  constructor(rowCount: number) {
    this.rowCount = rowCount;
  }

  /** The next stretch: the rows from `from`, which is where the last one ended. */
  add(from: number, packed: CorePackedText): void {
    this.stretches.push({ from, ends: packed.ends, bytes: packed.bytes });
  }

  /** The stretch a row is in, or null for a row the column does not have. */
  stretchAt(index: number): Stretch | null {
    return this.stretchOf(index);
  }

  private stretchOf(index: number): Stretch | null {
    const last = this.last;
    if (last && index >= last.from && index < last.from + last.ends.length) return last;
    const list = this.stretches;
    let low = 0;
    let high = list.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (list[middle].from <= index) low = middle;
      else high = middle - 1;
    }
    const found = list[low];
    if (!found || index < found.from || index >= found.from + found.ends.length) return null;
    this.last = found;
    return found;
  }

  /** Make the rows from `first` of a stretch into one text, as many as a block holds. */
  private block(stretch: Stretch, first: number, limit: number): void {
    const { ends, bytes } = stretch;
    const begin = first === 0 ? 0 : ends[first - 1] & END;
    const at = this.blockAt;
    let rows = 0;
    let wide = false;
    let units = 0;
    let from = begin;
    for (let k = first; k < ends.length && rows < limit; k++) {
      const end = ends[k] & END;
      if (rows > 0 && end - begin > BLOCK_BYTES) break;
      at[rows++] = units;
      if (ends[k] >= WIDE) {
        wide = true;
        units += (end - from - (from & 1)) >> 1;
      } else units += end - from;
      from = end;
    }
    at[rows] = units;
    if (!wide) this.blockText = textOf(bytes.subarray(begin, from));
    else {
      const all = new Uint16Array(units);
      let p = begin;
      let u = 0;
      for (let k = first; k < first + rows; k++) {
        const end = ends[k] & END;
        if (ends[k] >= WIDE) {
          for (p += p & 1; p < end; p += 2) all[u++] = bytes[p] | (bytes[p + 1] << 8);
        } else {
          while (p < end) all[u++] = bytes[p++];
        }
      }
      this.blockText = textOf(all);
    }
    this.blockIn = stretch;
    this.blockFirst = first;
    this.blockRows = rows;
  }

  get(index: number): string | null {
    if (this.written !== null) {
      const value = this.written.get(index);
      if (value !== undefined) return value;
    }
    const stretch = this.stretchOf(index);
    if (!stretch) return null;
    const row = index - stretch.from;
    this.run = index === this.previous + 1 ? this.run + 1 : 0;
    this.previous = index;
    let k = row - this.blockFirst;
    if (this.blockIn !== stretch || k < 0 || k >= this.blockRows) {
      if (this.run < RUN) return single(stretch, row);
      // As many rows as the run is long so far, twice: a short run (equal keys of a sort keep
      // their rows together) does not pay for a whole block.
      this.block(stretch, row, Math.min(BLOCK_ROWS, 2 * this.run));
      k = 0;
    }
    const from = this.blockAt[k];
    const to = this.blockAt[k + 1];
    return from === to ? null : this.blockText.slice(from, to);
  }

  /**
   * For a reader of code units (the CSV export, find): where the units of a row are, without
   * making text of them. `RAW_OTHER` for a row that is not what the buffers hold (written since,
   * or no row of the column), `RAW_BLANK` for a blank one; else `RAW_UNITS`, and `rawBytes`,
   * `rawFrom` and `rawEnd` are the row: a byte a code unit, or, with `rawWide`, two bytes a code
   * unit, the low one first.
   */
  raw(index: number): number {
    if (this.written !== null && this.written.has(index)) return RAW_OTHER;
    const stretch = this.stretchOf(index);
    if (!stretch) return RAW_OTHER;
    const row = index - stretch.from;
    const end = stretch.ends[row] & END;
    let from = row === 0 ? 0 : stretch.ends[row - 1] & END;
    if (from === end) return RAW_BLANK;
    const wide = stretch.ends[row] >= WIDE;
    if (wide) from += from & 1;
    this.rawBytes = stretch.bytes;
    this.rawOf = stretch;
    this.rawFrom = from;
    this.rawEnd = end;
    this.rawWide = wide;
    return RAW_UNITS;
  }

  rawBytes: Uint8Array = EMPTY;
  private rawOf: Stretch | null = null;
  private unitsOf: Stretch | null = null;
  private units: Uint16Array = NO_UNITS;

  /**
   * After `raw` answered for a row stored two bytes a unit: the bytes of its stretch as units,
   * in which the row is `rawFrom / 2` to `rawEnd / 2` (such a row starts on an even byte). Null
   * where the low byte of a unit is not the first or the bytes do not start on an even one,
   * and the bytes have to be put together.
   */
  rawUnits(): Uint16Array | null {
    const stretch = this.rawOf as Stretch;
    if (!LOW_FIRST || (stretch.bytes.byteOffset & 1) !== 0) return null;
    if (stretch !== this.unitsOf) {
      const { bytes } = stretch;
      this.unitsOf = stretch;
      this.units = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
    }
    return this.units;
  }
  rawFrom = 0;
  rawEnd = 0;
  rawWide = false;

  set(index: number, value: string | null): void {
    if (this.written === null) this.written = new Map();
    this.written.set(index, value);
  }
}
