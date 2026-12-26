/**
 * Fonts for the PDF tests, made here instead of shipped: a small TrueType font written from a list
 * of characters (every glyph a box as wide as asked, or a glyph put together from others), and a
 * reader for the font a PDF embeds.
 */

export interface TestGlyph {
  /** The character the glyph is for. */
  point: number;
  /** Advance width, in units of the font. */
  width: number;
  /** Characters whose glyphs this one is put together from: a composite glyph. */
  parts?: number[];
}

export interface TestFontOptions {
  /** PostScript name. */
  name?: string;
  glyphs: TestGlyph[];
  unitsPerEm?: number;
  /** Character maps written: the basic plane (4), all of Unicode (12) or both. */
  maps?: Array<4 | 12>;
  /** Bytes of hinting program every glyph carries (an embedded font leaves them out). */
  program?: number;
  /** Offsets of the glyphs as halves in two bytes instead of four bytes. */
  shortOffsets?: boolean;
}

/** Characters as glyphs of one width. */
export function boxes(text: string, width = 600): TestGlyph[] {
  return [...new Set(Array.from(text))].map((ch) => ({
    point: ch.codePointAt(0) as number,
    width,
  }));
}

class Bytes {
  private readonly out: number[] = [];
  u8(value: number): this {
    this.out.push(value & 0xff);
    return this;
  }
  u16(value: number): this {
    this.out.push((value >> 8) & 0xff, value & 0xff);
    return this;
  }
  u32(value: number): this {
    this.out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
    return this;
  }
  text(value: string): this {
    for (let i = 0; i < value.length; i++) this.out.push(value.charCodeAt(i));
    return this;
  }
  bytes(value: ArrayLike<number>): this {
    for (let i = 0; i < value.length; i++) this.out.push(value[i]);
    return this;
  }
  pad(): this {
    while (this.out.length % 4 !== 0) this.out.push(0);
    return this;
  }
  get length(): number {
    return this.out.length;
  }
  done(): Uint8Array {
    return new Uint8Array(this.out);
  }
}

/** The outline of a box `width` wide and 700 high, with `program` bytes of hinting. */
function box(width: number, program: number): Uint8Array {
  const out = new Bytes().u16(1).u16(0).u16(0).u16(width).u16(700).u16(3).u16(program);
  for (let i = 0; i < program; i++) out.u8(0xb0 + (i % 8));
  for (let i = 0; i < 4; i++) out.u8(0x01);
  for (const x of [0, width, 0, -width]) out.u16(x);
  for (const y of [0, 0, 700, -700]) out.u16(y);
  return out.pad().done();
}

/** A glyph put together from the glyphs `parts`, each moved 50 units further right. */
function composite(parts: number[], width: number, program: number): Uint8Array {
  const out = new Bytes().u16(0xffff).u16(0).u16(0).u16(width).u16(700);
  parts.forEach((part, index) => {
    const last = index === parts.length - 1;
    // Arguments are words and offsets; more parts follow; a program follows the last.
    out.u16(0x0003 | (last ? (program > 0 ? 0x0100 : 0) : 0x0020));
    out
      .u16(part)
      .u16(index * 50)
      .u16(0);
  });
  if (program > 0) {
    out.u16(program);
    for (let i = 0; i < program; i++) out.u8(0xb0);
  }
  return out.pad().done();
}

/** A TrueType font with the glyphs asked for; glyph 0 is empty. */
export function makeFont(options: TestFontOptions): Uint8Array {
  const unitsPerEm = options.unitsPerEm ?? 1000;
  const program = options.program ?? 0;
  const glyphs = [...options.glyphs].sort((a, b) => a.point - b.point);
  const index = new Map<number, number>();
  glyphs.forEach((glyph, i) => index.set(glyph.point, i + 1));
  const outlines: Uint8Array[] = [new Uint8Array(0)];
  for (const glyph of glyphs) {
    outlines.push(
      glyph.parts
        ? composite(
            glyph.parts.map((point) => index.get(point) as number),
            glyph.width,
            program,
          )
        : box(glyph.width, program),
    );
  }
  const count = outlines.length;
  const glyf = new Bytes();
  const loca = new Bytes();
  for (const outline of outlines) {
    if (options.shortOffsets) loca.u16(glyf.length / 2);
    else loca.u32(glyf.length);
    glyf.bytes(outline);
  }
  if (options.shortOffsets) loca.u16(glyf.length / 2);
  else loca.u32(glyf.length);

  const head = new Bytes()
    .u32(0x00010000)
    .u32(0x00010000)
    .u32(0)
    .u32(0x5f0f3cf5)
    .u16(0x000b)
    .u16(unitsPerEm)
    .u32(0)
    .u32(0)
    .u32(0)
    .u32(0)
    .u16(0)
    .u16(-200)
    .u16(1000)
    .u16(800)
    .u16(0)
    .u16(8)
    .u16(2)
    .u16(options.shortOffsets ? 0 : 1)
    .u16(0);
  const hhea = new Bytes().u32(0x00010000).u16(800).u16(-200).u16(0).u16(1000);
  for (let i = 0; i < 11; i++) hhea.u16(0);
  hhea.u16(count);
  const maxp = new Bytes().u32(0x00010000).u16(count);
  for (let i = 0; i < 13; i++) maxp.u16(i === 0 ? 4 : i === 1 ? 1 : 0);
  const hmtx = new Bytes().u16(500).u16(0);
  for (const glyph of glyphs) hmtx.u16(glyph.width).u16(0);

  const maps = options.maps ?? [4];
  const basic = glyphs.filter((glyph) => glyph.point <= 0xffff);
  const four = new Bytes();
  {
    const segments = basic.length + 1;
    four
      .u16(4)
      .u16(16 + segments * 8)
      .u16(0)
      .u16(segments * 2)
      .u16(0)
      .u16(0)
      .u16(0);
    for (const glyph of basic) four.u16(glyph.point);
    four.u16(0xffff).u16(0);
    for (const glyph of basic) four.u16(glyph.point);
    four.u16(0xffff);
    for (const glyph of basic) four.u16((index.get(glyph.point) as number) - glyph.point);
    four.u16(1);
    for (let i = 0; i < segments; i++) four.u16(0);
  }
  const twelve = new Bytes()
    .u16(12)
    .u16(0)
    .u32(16 + glyphs.length * 12)
    .u32(0)
    .u32(glyphs.length);
  for (const glyph of glyphs) {
    twelve
      .u32(glyph.point)
      .u32(glyph.point)
      .u32(index.get(glyph.point) as number);
  }
  const cmap = new Bytes().u16(0).u16(maps.length);
  let at = 4 + maps.length * 8;
  for (const format of maps) {
    cmap
      .u16(3)
      .u16(format === 4 ? 1 : 10)
      .u32(at);
    at += format === 4 ? four.length : twelve.length;
  }
  for (const format of maps) cmap.bytes(format === 4 ? four.done() : twelve.done());

  const label = options.name ?? 'TestSans';
  const name = new Bytes()
    .u16(0)
    .u16(1)
    .u16(18)
    .u16(3)
    .u16(1)
    .u16(0x409)
    .u16(6)
    .u16(label.length * 2)
    .u16(0);
  for (let i = 0; i < label.length; i++) name.u16(label.charCodeAt(i));

  const tables: Array<[string, Uint8Array]> = [
    ['cmap', cmap.done()],
    ['glyf', glyf.done()],
    ['head', head.done()],
    ['hhea', hhea.done()],
    ['hmtx', hmtx.done()],
    ['loca', loca.done()],
    ['maxp', maxp.done()],
    ['name', name.done()],
  ];
  const file = new Bytes().u32(0x00010000).u16(tables.length).u16(128).u16(3).u16(0);
  let offset = 12 + tables.length * 16;
  for (const [tag, bytes] of tables) {
    file.text(tag).u32(0).u32(offset).u32(bytes.length);
    offset += (bytes.length + 3) & ~3;
  }
  for (const [, bytes] of tables) file.bytes(bytes).pad();
  return file.done();
}

export interface ReadFont {
  tables: Map<string, Uint8Array>;
  glyphCount: number;
  /** Advance width of a glyph, in units of the font. */
  advance(glyph: number): number;
  /** The bytes of the outline of a glyph (empty: no outline). */
  outline(glyph: number): Uint8Array;
  /** Whether the sums of the tables and of the file are right. */
  sound: boolean;
}

/** Read the tables of a TrueType font; offsets and lengths are checked against the file. */
export function readFont(bytes: Uint8Array): ReadFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sum = (from: number, length: number): number => {
    let total = 0;
    for (let i = from; i + 4 <= from + length; i += 4) total = (total + view.getUint32(i)) >>> 0;
    return total;
  };
  if (view.getUint32(0) !== 0x00010000) throw new Error('not a TrueType font');
  const tables = new Map<string, Uint8Array>();
  let sound = bytes.length % 4 === 0;
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const offset = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    if (offset + length > bytes.length) throw new Error(`table ${tag} is cut off`);
    tables.set(tag, bytes.subarray(offset, offset + length));
    if (tag !== 'head' && sum(offset, (length + 3) & ~3) !== view.getUint32(at + 4)) sound = false;
  }
  if (sound && sum(0, bytes.length) !== 0xb1b0afba) sound = false;
  const table = (tag: string): DataView => {
    const found = tables.get(tag);
    if (!found) throw new Error(`no ${tag} table`);
    return new DataView(found.buffer, found.byteOffset, found.byteLength);
  };
  const glyphCount = table('maxp').getUint16(4);
  const long = table('head').getInt16(50) !== 0;
  const metrics = table('hhea').getUint16(34);
  const loca = table('loca');
  const glyf = tables.get('glyf') as Uint8Array;
  const hmtx = table('hmtx');
  return {
    tables,
    glyphCount,
    sound,
    advance: (glyph) => hmtx.getUint16(Math.min(glyph, metrics - 1) * 4),
    outline: (glyph) => {
      const from = long ? loca.getUint32(glyph * 4) : loca.getUint16(glyph * 2) * 2;
      const to = long ? loca.getUint32(glyph * 4 + 4) : loca.getUint16(glyph * 2 + 2) * 2;
      if (to > glyf.length || to < from) throw new Error(`glyph ${glyph} is outside the font`);
      return glyf.subarray(from, to);
    },
  };
}
