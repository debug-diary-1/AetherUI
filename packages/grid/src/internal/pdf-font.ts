/**
 * PDF export slice: a font the page supplies, read as hostile input. A TrueType font (outlines in
 * `glyf`) is parsed just far enough to map characters to glyphs and to read their widths; the
 * glyphs a file uses are copied into a small font of their own that the file embeds, numbered in
 * the order of first use. Nothing here trusts a number of the font: every read is checked against
 * the bytes that are there, the work per character and per glyph is bounded, and a font that
 * cannot be read is refused as a whole. No DOM. See INTERNALS.md, "PDF export".
 */
import { describe, warn } from './warn.js';

/** Largest font that is read, in bytes. */
export const PDF_MAX_FONT_BYTES = 32 * 1024 * 1024;
/** Glyphs one embedded font holds at most (two bytes per glyph in the text of the file). */
export const PDF_MAX_FONT_GLYPHS = 65535;

/** Parts of a composite glyph that are followed: more make the glyph empty. */
const MAX_COMPONENTS = 64;
const MAX_TABLES = 512;
/** Longest outline of one glyph that is copied; a longer one (no real glyph is) is left empty. */
const MAX_GLYPH_BYTES = 1 << 18;

/** Flags of a component of a composite glyph. */
const ARG_WORDS = 0x0001;
const HAVE_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const HAVE_XY_SCALE = 0x0040;
const HAVE_TWO_BY_TWO = 0x0080;
const HAVE_INSTRUCTIONS = 0x0100;

interface TableAt {
  offset: number;
  length: number;
}

/** A glyph of the embedded font: where its outline comes from and which character it shows. */
interface Entry {
  /** Glyph of the source font; -1: an empty glyph that only holds a number. */
  glyph: number;
  /** The character the glyph was taken for; -1: none (a part of another glyph, a filler). */
  point: number;
}

class Refused extends Error {}

function fail(why: string): never {
  throw new Refused(why);
}

/**
 * A font given to `exportPdf()`. `PdfFont.read()` answers null (after one console warning) for
 * anything that is not a usable TrueType font.
 */
export class PdfFont {
  private readonly view: DataView;
  private readonly tables = new Map<string, TableAt>();
  private unitsPerEm = 1000;
  private glyphCount = 0;
  private metricCount = 0;
  private longLoca = false;
  /** The character map in use: its offset in the file and its format (4 or 12), or 0. */
  private cmapAt = 0;
  private cmapFormat = 0;
  private cmapLength = 0;
  /** Glyphs of the embedded font, by their number in it. */
  private readonly entries: Entry[] = [{ glyph: 0, point: -1 }];
  /** Character to its number in the embedded font, or -2 when the font has no glyph for it. */
  private readonly codes = new Map<number, number>();
  /** Advance width of every glyph of the embedded font, in thousandths of the font size. */
  readonly widths: number[] = [];
  /** A name for the font in the file: letters, digits and hyphens. */
  name = 'Embedded';
  ascent = 800;
  descent = -200;
  capHeight = 700;
  italicAngle = 0;
  box: [number, number, number, number] = [0, -200, 1000, 800];

  private constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /**
   * Read a font: an `ArrayBuffer` or a `Uint8Array` holding a TrueType font, or the first font
   * of a TrueType collection. `what` names the option in warnings.
   */
  static read(input: unknown, what: string): PdfFont | null {
    let bytes: Uint8Array;
    if (input instanceof Uint8Array) bytes = input;
    else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
    else {
      warn(`${what} must be an ArrayBuffer or a Uint8Array, got ${describe(input)}; it is ignored`);
      return null;
    }
    if (bytes.length > PDF_MAX_FONT_BYTES) {
      warn(`${what} is larger than ${PDF_MAX_FONT_BYTES} bytes and is ignored`);
      return null;
    }
    try {
      const font = new PdfFont(bytes);
      font.open();
      return font;
    } catch (error) {
      const why = error instanceof Refused ? error.message : 'its tables cannot be read';
      warn(`${what} is not a font the PDF export can embed (${why}); it is ignored`);
      return null;
    }
  }

  // ---------------------------------------------------------------- reading

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) fail('a table ends before its data');
    return this.bytes[at];
  }

  private u16(at: number): number {
    if (at < 0 || at + 2 > this.bytes.length) fail('a table ends before its data');
    return this.view.getUint16(at);
  }

  private i16(at: number): number {
    if (at < 0 || at + 2 > this.bytes.length) fail('a table ends before its data');
    return this.view.getInt16(at);
  }

  private u32(at: number): number {
    if (at < 0 || at + 4 > this.bytes.length) fail('a table ends before its data');
    return this.view.getUint32(at);
  }

  private table(tag: string, least: number): TableAt {
    const found = this.tables.get(tag);
    if (!found) fail(`it has no "${tag.trim()}" table`);
    if ((found as TableAt).length < least) fail(`its "${tag.trim()}" table is too short`);
    return found as TableAt;
  }

  private open(): void {
    let start = 0;
    let version = this.u32(0);
    if (version === 0x74746366) {
      // A collection: its first font. The tables of a font are at offsets of the whole file.
      if (this.u32(8) < 1) fail('the collection is empty');
      start = this.u32(12);
      version = this.u32(start);
    }
    if (version === 0x4f54544f) fail('its outlines are CFF, not TrueType');
    if (version === 0x774f4646 || version === 0x774f4632) fail('it is WOFF: give the font itself');
    if (version !== 0x00010000 && version !== 0x74727565) fail('it is not a TrueType font');
    const count = this.u16(start + 4);
    if (count > MAX_TABLES) fail('it has too many tables');
    for (let i = 0; i < count; i++) {
      const at = start + 12 + i * 16;
      const tag = String.fromCharCode(
        this.u8(at),
        this.u8(at + 1),
        this.u8(at + 2),
        this.u8(at + 3),
      );
      const offset = this.u32(at + 8);
      const length = this.u32(at + 12);
      if (offset + length > this.bytes.length) fail(`its "${tag.trim()}" table is cut off`);
      if (!this.tables.has(tag)) this.tables.set(tag, { offset, length });
    }
    const head = this.table('head', 54);
    if (this.u32(head.offset + 12) !== 0x5f0f3cf5) fail('its "head" table is damaged');
    this.unitsPerEm = this.u16(head.offset + 18);
    if (this.unitsPerEm < 16 || this.unitsPerEm > 16384) fail('its size of an em is out of range');
    const scale = 1000 / this.unitsPerEm;
    this.box = [
      Math.round(this.i16(head.offset + 36) * scale),
      Math.round(this.i16(head.offset + 38) * scale),
      Math.round(this.i16(head.offset + 40) * scale),
      Math.round(this.i16(head.offset + 42) * scale),
    ];
    this.longLoca = this.i16(head.offset + 50) !== 0;
    const maxp = this.table('maxp', 6);
    this.glyphCount = this.u16(maxp.offset + 4);
    if (this.glyphCount < 1) fail('it has no glyphs');
    const hhea = this.table('hhea', 36);
    this.ascent = Math.round(this.i16(hhea.offset + 4) * scale);
    this.descent = Math.round(this.i16(hhea.offset + 6) * scale);
    this.metricCount = this.u16(hhea.offset + 34);
    if (this.metricCount < 1 || this.metricCount > this.glyphCount) {
      fail('its count of widths is out of range');
    }
    const hmtx = this.table('hmtx', this.metricCount * 4);
    if (hmtx.length < this.metricCount * 4) fail('its "hmtx" table is too short');
    this.table('loca', (this.glyphCount + 1) * (this.longLoca ? 4 : 2));
    this.table('glyf', 0);
    this.capHeight = this.ascent;
    const os2 = this.tables.get('OS/2');
    if (os2 && os2.length >= 90 && this.u16(os2.offset) >= 2) {
      const cap = Math.round(this.i16(os2.offset + 88) * scale);
      if (cap > 0) this.capHeight = cap;
    }
    const post = this.tables.get('post');
    if (post && post.length >= 8) {
      this.italicAngle = Math.round(this.view.getInt32(post.offset + 4) / 65536);
    }
    this.readName();
    this.chooseMap();
    this.widths.push(this.advance(0));
  }

  /** The PostScript name of the font, as far as it is plain. */
  private readName(): void {
    const name = this.tables.get('name');
    if (!name || name.length < 6) return;
    const count = Math.min(this.u16(name.offset + 2), 400);
    const strings = name.offset + this.u16(name.offset + 4);
    for (let i = 0; i < count; i++) {
      const at = name.offset + 6 + i * 12;
      if (at + 12 > name.offset + name.length) return;
      if (this.u16(at + 6) !== 6) continue;
      const platform = this.u16(at);
      const length = Math.min(this.u16(at + 8), 126);
      const from = strings + this.u16(at + 10);
      if (from + length > name.offset + name.length) continue;
      let text = '';
      const step = platform === 1 ? 1 : 2;
      for (let k = step - 1; k < length; k += step) {
        const code = this.u8(from + k);
        if (
          (code >= 0x30 && code <= 0x39) ||
          (code >= 0x41 && code <= 0x5a) ||
          (code >= 0x61 && code <= 0x7a) ||
          code === 0x2d
        ) {
          text += String.fromCharCode(code);
        }
      }
      if (text) {
        this.name = text.slice(0, 40);
        return;
      }
    }
  }

  /** Pick the character map: all of Unicode (format 12) before the basic plane (format 4). */
  private chooseMap(): void {
    const cmap = this.table('cmap', 4);
    const count = Math.min(this.u16(cmap.offset + 2), 64);
    let best = 0;
    for (let i = 0; i < count; i++) {
      const at = cmap.offset + 4 + i * 8;
      if (at + 8 > cmap.offset + cmap.length) break;
      const platform = this.u16(at);
      const encoding = this.u16(at + 2);
      const sub = cmap.offset + this.u32(at + 4);
      if (sub + 8 > cmap.offset + cmap.length) continue;
      const format = this.u16(sub);
      let rank = 0;
      let length = 0;
      if (format === 12 && ((platform === 3 && encoding === 10) || platform === 0)) {
        rank = 4;
        length = this.u32(sub + 4);
        if (length < 16 || 16 + this.u32(sub + 12) * 12 > length) continue;
      } else if (format === 4 && ((platform === 3 && encoding === 1) || platform === 0)) {
        rank = platform === 3 ? 3 : 2;
        length = this.u16(sub + 2);
        const segments = this.u16(sub + 6) >> 1;
        if (length < 16 + segments * 8) continue;
      } else {
        continue;
      }
      if (sub + length > cmap.offset + cmap.length || rank <= best) continue;
      best = rank;
      this.cmapAt = sub;
      this.cmapFormat = format;
      this.cmapLength = length;
    }
    if (best === 0) fail('it has no Unicode character map');
  }

  /** The glyph of the source font for a character, or 0. */
  private glyphOf(point: number): number {
    const at = this.cmapAt;
    let glyph = 0;
    if (this.cmapFormat === 12) {
      let low = 0;
      let high = this.u32(at + 12) - 1;
      while (low <= high) {
        const mid = (low + high) >>> 1;
        const group = at + 16 + mid * 12;
        if (point < this.u32(group)) high = mid - 1;
        else if (point > this.u32(group + 4)) low = mid + 1;
        else {
          glyph = this.u32(group + 8) + (point - this.u32(group));
          break;
        }
      }
    } else if (point <= 0xffff) {
      const segments = this.u16(at + 6) >> 1;
      const ends = at + 14;
      const starts = ends + segments * 2 + 2;
      const deltas = starts + segments * 2;
      const ranges = deltas + segments * 2;
      let low = 0;
      let high = segments - 1;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.u16(ends + mid * 2) < point) low = mid + 1;
        else high = mid;
      }
      if (low < segments && this.u16(starts + low * 2) <= point) {
        const range = this.u16(ranges + low * 2);
        if (range === 0) {
          glyph = (point + this.u16(deltas + low * 2)) & 0xffff;
        } else {
          const where = ranges + low * 2 + range + (point - this.u16(starts + low * 2)) * 2;
          if (where + 2 <= at + this.cmapLength) {
            glyph = this.u16(where);
            if (glyph !== 0) glyph = (glyph + this.u16(deltas + low * 2)) & 0xffff;
          }
        }
      }
    }
    return glyph > 0 && glyph < this.glyphCount ? glyph : 0;
  }

  /** Advance width of a glyph of the source font, in thousandths of the font size. */
  private advance(glyph: number): number {
    if (glyph < 0) return 0;
    const hmtx = this.tables.get('hmtx') as TableAt;
    const index = Math.min(glyph, this.metricCount - 1);
    return Math.round((this.u16(hmtx.offset + index * 4) * 1000) / this.unitsPerEm);
  }

  // ---------------------------------------------------------------- glyphs in use

  private add(glyph: number, point: number): number {
    // Number 10 is the line break of the text being laid out: no glyph takes it.
    if (this.entries.length === 10) {
      this.entries.push({ glyph: -1, point: -1 });
      this.widths.push(0);
    }
    if (this.entries.length >= PDF_MAX_FONT_GLYPHS) return -2;
    this.entries.push({ glyph, point });
    this.widths.push(this.advance(glyph));
    return this.entries.length - 1;
  }

  /**
   * The number of a character in the embedded font (its glyph is taken into the font on first
   * use), or -2 when the font has no glyph for it.
   */
  code(point: number): number {
    let code = this.codes.get(point);
    if (code === undefined) {
      code = -2;
      try {
        const glyph = this.glyphOf(point);
        if (glyph > 0) code = this.add(glyph, point);
      } catch {
        // The character map points outside the font: the font has no such character.
      }
      this.codes.set(point, code);
    }
    return code;
  }

  /** Glyphs taken into the embedded font so far, the empty glyph 0 included. */
  get used(): number {
    return this.entries.length;
  }

  /** The character every number of the embedded font stands for (-1: none), for the text map. */
  points(): number[] {
    return this.entries.map((entry) => entry.point);
  }

  // ---------------------------------------------------------------- the embedded font

  /** Where the outline of a glyph of the source font is: [offset, length], or null for none. */
  private outline(glyph: number): [number, number] | null {
    const loca = this.tables.get('loca') as TableAt;
    const glyf = this.tables.get('glyf') as TableAt;
    let from: number;
    let to: number;
    if (this.longLoca) {
      from = this.u32(loca.offset + glyph * 4);
      to = this.u32(loca.offset + glyph * 4 + 4);
    } else {
      from = this.u16(loca.offset + glyph * 2) * 2;
      to = this.u16(loca.offset + glyph * 2 + 2) * 2;
    }
    if (to <= from || to > glyf.length || to - from < 10 || to - from > MAX_GLYPH_BYTES)
      return null;
    return [glyf.offset + from, to - from];
  }

  /**
   * The outline of one glyph for the embedded font: without its hinting program, and with the
   * parts of a composite glyph renumbered (they are taken into the font as they are met).
   */
  private glyphBytes(glyph: number, numbers: Map<number, number>): Uint8Array | null {
    const where = this.outline(glyph);
    if (!where) return null;
    const [at, length] = where;
    const end = at + length;
    const contours = this.i16(at);
    if (contours >= 0) {
      // Header, the last point of every contour, the length of the program, the program, points.
      const program = at + 10 + contours * 2;
      if (program + 2 > end) return null;
      const skip = this.u16(program);
      if (program + 2 + skip > end) return null;
      const out = new Uint8Array(length - skip);
      out.set(this.bytes.subarray(at, program), 0);
      out.set(this.bytes.subarray(program + 2 + skip, end), program + 2 - at);
      return out;
    }
    const out = new Uint8Array(length);
    out.set(this.bytes.subarray(at, end), 0);
    const view = new DataView(out.buffer);
    let p = 10;
    for (let n = 0; n < MAX_COMPONENTS; n++) {
      if (p + 4 > length) return null;
      const flags = view.getUint16(p);
      const part = view.getUint16(p + 2);
      if (part >= this.glyphCount) return null;
      let number = numbers.get(part);
      if (number === undefined) {
        number = this.add(part, -1);
        if (number < 0) return null;
        numbers.set(part, number);
      }
      view.setUint16(p, flags & ~HAVE_INSTRUCTIONS);
      view.setUint16(p + 2, number);
      p += 4 + (flags & ARG_WORDS ? 4 : 2);
      if (flags & HAVE_SCALE) p += 2;
      else if (flags & HAVE_XY_SCALE) p += 4;
      else if (flags & HAVE_TWO_BY_TWO) p += 8;
      if (p > length) return null;
      // What follows the last part is the hinting program, which is left out.
      if (!(flags & MORE_COMPONENTS)) return out.subarray(0, p);
    }
    return null;
  }

  /**
   * The embedded font: the glyphs in use, numbered as the text of the file numbers them, with
   * the tables a reader needs to draw them. `pause` is asked every few hundred glyphs.
   */
  async subset(pause?: () => Promise<void> | null): Promise<Uint8Array> {
    const numbers = new Map<number, number>();
    for (let i = 0; i < this.entries.length; i++) {
      const glyph = this.entries[i].glyph;
      if (glyph >= 0 && !numbers.has(glyph)) numbers.set(glyph, i);
    }
    const outlines: Array<Uint8Array | null> = [];
    let total = 0;
    // Parts of composite glyphs are added to the entries while this runs.
    for (let i = 0; i < this.entries.length; i++) {
      let bytes: Uint8Array | null = null;
      const glyph = this.entries[i].glyph;
      if (glyph >= 0 && total < PDF_MAX_FONT_BYTES) {
        try {
          bytes = this.glyphBytes(glyph, numbers);
        } catch {
          // An outline that points outside the font is an empty glyph.
        }
      }
      outlines.push(bytes);
      if (bytes) total += (bytes.length + 3) & ~3;
      if (pause && i % 256 === 255) await pause();
    }
    const count = outlines.length;
    const glyf = new Uint8Array(total);
    const loca = new Uint8Array((count + 1) * 4);
    const locaView = new DataView(loca.buffer);
    const hmtx = new Uint8Array(count * 4);
    const hmtxView = new DataView(hmtx.buffer);
    const source = this.tables.get('hmtx') as TableAt;
    let at = 0;
    for (let i = 0; i < count; i++) {
      locaView.setUint32(i * 4, at);
      const bytes = outlines[i];
      if (bytes) {
        glyf.set(bytes, at);
        at += (bytes.length + 3) & ~3;
      }
      const glyph = this.entries[i].glyph;
      if (glyph >= 0) {
        const index = Math.min(glyph, this.metricCount - 1);
        hmtxView.setUint16(i * 4, this.u16(source.offset + index * 4));
        // The left side bearing: beside the width, or in the list after the widths.
        const side =
          glyph < this.metricCount
            ? source.offset + glyph * 4 + 2
            : source.offset + this.metricCount * 4 + (glyph - this.metricCount) * 2;
        if (side + 2 <= source.offset + source.length) hmtxView.setInt16(i * 4 + 2, this.i16(side));
      }
      if (pause && i % 1024 === 1023) await pause();
    }
    locaView.setUint32(count * 4, at);
    const copy = (tag: string, length: number): Uint8Array => {
      const from = this.tables.get(tag) as TableAt;
      return this.bytes.slice(from.offset, from.offset + Math.min(length, from.length));
    };
    const head = copy('head', 54);
    const headView = new DataView(head.buffer);
    headView.setUint32(8, 0);
    headView.setInt16(50, 1);
    const hhea = copy('hhea', 36);
    new DataView(hhea.buffer).setUint16(34, count);
    const maxp = copy('maxp', 32);
    new DataView(maxp.buffer).setUint16(4, count);
    const tables: Array<[string, Uint8Array]> = [
      ['glyf', glyf],
      ['head', head],
      ['hhea', hhea],
      ['hmtx', hmtx],
      ['loca', loca],
      ['maxp', maxp],
    ];
    let size = 12 + tables.length * 16;
    for (const [, bytes] of tables) size += (bytes.length + 3) & ~3;
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x00010000);
    view.setUint16(4, tables.length);
    // The search fields for six tables: 4 is the largest power of two, so 64, 2 and 32.
    view.setUint16(6, 64);
    view.setUint16(8, 2);
    view.setUint16(10, tables.length * 16 - 64);
    let offset = 12 + tables.length * 16;
    let headAt = 0;
    for (let i = 0; i < tables.length; i++) {
      const [tag, bytes] = tables[i];
      const record = 12 + i * 16;
      for (let k = 0; k < 4; k++) out[record + k] = tag.charCodeAt(k);
      out.set(bytes, offset);
      if (tag === 'head') headAt = offset;
      view.setUint32(record + 4, checksum(out, offset, (bytes.length + 3) & ~3));
      view.setUint32(record + 8, offset);
      view.setUint32(record + 12, bytes.length);
      offset += (bytes.length + 3) & ~3;
      if (pause) await pause();
    }
    view.setUint32(headAt + 8, (0xb1b0afba - checksum(out, 0, size)) >>> 0);
    return out;
  }
}

/** The sum of the big-endian 32-bit words of a part of a font; `length` is a multiple of four. */
function checksum(bytes: Uint8Array, from: number, length: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + from, length);
  let sum = 0;
  for (let i = 0; i + 4 <= length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}
