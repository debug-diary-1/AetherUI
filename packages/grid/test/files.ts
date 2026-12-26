/**
 * Reading the grid's files back in tests: the entries of a ZIP (an XLSX workbook) and the objects,
 * pages and text of a PDF. Small readers written for the files the grid writes; they check the
 * structure they walk (offsets, lengths) instead of trusting it.
 */
import { expect } from '@open-wc/testing';

async function inflate(bytes: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- ZIP

/** The files of a ZIP archive by name, as text. */
export async function unzipText(blob: Blob): Promise<Map<string, string>> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true), 'end of central directory').to.equal(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true), 'central header').to.equal(0x02014b50);
    const method = view.getUint16(p + 10, true);
    const packed = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const offset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    const start =
      offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const data = bytes.subarray(start, start + packed);
    files.set(
      name,
      new TextDecoder().decode(method === 8 ? await inflate(data, 'deflate-raw') : data),
    );
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return files;
}

// ---------------------------------------------------------------- PDF

export interface PdfText {
  /** Position of the start of the text, in points from the left and the bottom of the page. */
  x: number;
  y: number;
  font: string;
  size: number;
  text: string;
  /** The codes of the string as written: bytes of a literal, glyph numbers of a hex string. */
  codes: number[];
  /** Text rendering mode (`Tr`): 0 fill, 2 fill and stroke. */
  mode: number;
  /** The marked content the text is in: its number on the page, or -1. */
  mcid: number;
  /** The tag of that marked content (`TD`, `TH`, `H1`), or '' outside any. */
  tag: string;
  /** '' for real content, else `Artifact`, `Header` or `Footer`. */
  artifact: string;
}

export interface PdfPage {
  /** Object number of the page. */
  id: number;
  /** `[0 0 width height]`, inherited from the page tree. */
  width: number;
  height: number;
  /** The content streams of the page, inflated, as Latin-1 text. */
  content: string;
  texts: PdfText[];
  /** `/StructParents`, or -1 in a file without structure. */
  structParents: number;
}

export interface PdfFontInfo {
  id: number;
  /** `/BaseFont`. */
  name: string;
  /** Whether the glyphs are in the file (a composite font with a font program). */
  embedded: boolean;
  /** Code -> text, from the `ToUnicode` map of an embedded font. */
  unicode: Map<number, string> | null;
  /** Width of every code of an embedded font, in thousandths of the font size. */
  widths: number[] | null;
  /** The font program (a TrueType file), inflated. */
  program: Uint8Array | null;
}

export interface PdfElem {
  id: number;
  /** `Document`, `H1`, `Table`, `THead`, `TBody`, `TR`, `TH`, `TD`. */
  role: string;
  /** The dictionary of the element as written. */
  dict: string;
  kids: PdfElem[];
  /** Index of the page of its content in `pages`, or -1. */
  page: number;
  /** Number of its marked content on that page, or -1. */
  mcid: number;
  /** The text of its marked content, lines joined by a line feed. */
  text: string;
}

export interface PdfFile {
  /** The whole file as Latin-1 text (one character per byte). */
  raw: string;
  /** `1.4` (classic cross-reference table) or `1.5` (cross-reference and object streams). */
  version: string;
  /** Object number -> the text between `obj` and `endobj` (a stream's bytes are left out). */
  objects: Map<number, string>;
  trailer: string;
  catalog: string;
  info: string;
  pages: PdfPage[];
  /** `/Kids` counts of every node of the page tree. */
  fanouts: number[];
  fonts: { F1: PdfFontInfo; F2: PdfFontInfo };
  /** The `Document` element of the structure tree, or null in a file without one. */
  structure: PdfElem | null;
  /** Number of objects kept in object streams. */
  packed: number;
}

const latin1 = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
};

const winAnsi = new TextDecoder('windows-1252');

/** The bytes of a literal string of a content stream. */
function unescape(literal: string): number[] {
  const body = literal.slice(1, -1).replace(/\\([\\()])/g, '$1');
  const codes: number[] = [];
  for (let i = 0; i < body.length; i++) codes.push(body.charCodeAt(i));
  return codes;
}

/**
 * The text operators of a content stream: every `Tj` with where, in which font and inside which
 * marked content it is shown. `fonts` gives the code-to-text map of the fonts whose strings are
 * glyph numbers; a code without an entry reads as U+FFFD.
 */
export function pdfTexts(
  content: string,
  fonts: Record<string, Map<number, string> | null> = {},
): PdfText[] {
  const texts: PdfText[] = [];
  const tokens =
    content.match(
      /\((?:\\[\s\S]|[^\\()])*\)|<<|>>|<[0-9A-Fa-f]*>|\/[A-Za-z0-9]+|-?\d*\.?\d+|[A-Za-z*]+/g,
    ) ?? [];
  let stack: string[] = [];
  let x = 0;
  let y = 0;
  let font = '';
  let size = 0;
  let mode = 0;
  const marks: Array<{ tag: string; mcid: number; artifact: string }> = [];
  for (const token of tokens) {
    if (/^[A-Za-z*]+$/.test(token)) {
      if (token === 'BT') x = y = 0;
      else if (token === 'Tf') {
        font = stack[stack.length - 2];
        size = Number(stack[stack.length - 1]);
      } else if (token === 'Tr') {
        mode = Number(stack[stack.length - 1]);
      } else if (token === 'Td') {
        x += Number(stack[stack.length - 2]);
        y += Number(stack[stack.length - 1]);
      } else if (token === 'BMC' || token === 'BDC') {
        const tag = stack[0].slice(1);
        const at = stack.indexOf('/MCID');
        const kind = stack.indexOf('/Subtype');
        marks.push({
          tag,
          mcid: at >= 0 ? Number(stack[at + 1]) : -1,
          artifact: tag === 'Artifact' ? (kind >= 0 ? stack[kind + 1].slice(1) : 'Artifact') : '',
        });
      } else if (token === 'EMC') {
        expect(marks.length > 0, 'EMC closes a marked content').to.equal(true);
        marks.pop();
      } else if (token === 'Tj') {
        const shown = stack[stack.length - 1];
        const mark = marks[marks.length - 1];
        let codes: number[];
        let text: string;
        if (shown.startsWith('<')) {
          const hex = shown.slice(1, -1);
          expect(hex.length % 4, 'a glyph string has four digits a glyph').to.equal(0);
          codes = [];
          for (let i = 0; i < hex.length; i += 4) codes.push(parseInt(hex.slice(i, i + 4), 16));
          const map = fonts[font.slice(1)];
          text = codes.map((code) => map?.get(code) ?? '\ufffd').join('');
        } else {
          codes = unescape(shown);
          text = winAnsi.decode(new Uint8Array(codes));
        }
        texts.push({
          x,
          y,
          font,
          size,
          text,
          codes,
          mode,
          mcid: mark ? mark.mcid : -1,
          tag: mark && !mark.artifact ? mark.tag : '',
          artifact: mark ? mark.artifact : '',
        });
      }
      stack = [];
    } else {
      stack.push(token);
    }
  }
  expect(marks.length, 'every marked content is closed').to.equal(0);
  return texts;
}

/** Where the dictionary that starts at `at` (`<<`) ends: the index after its `>>`. */
function dictEnd(raw: string, at: number): number {
  let depth = 0;
  for (let i = at; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') {
      for (i++; raw[i] !== ')'; i++) if (raw[i] === '\\') i++;
    } else if (ch === '<' && raw[i + 1] === '<') {
      depth++;
      i++;
    } else if (ch === '>' && raw[i + 1] === '>') {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

const refs = (list: string): number[] =>
  list
    .split(' 0 R')
    .map((each) => each.trim())
    .filter(Boolean)
    .map(Number);

/**
 * Parse a PDF the way a reader does: from `startxref` to the cross-reference table (or stream),
 * from there to every object (those kept in object streams too), from the catalog through the
 * page tree to the pages, their fonts and content, and through the structure tree to the marked
 * content of every element.
 */
export async function readPdf(blob: Blob): Promise<PdfFile> {
  expect(blob.type).to.equal('application/pdf');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const raw = latin1(bytes);
  const version = raw.slice(5, 8);
  expect(/^%PDF-1\.[45]\n/.test(raw), 'header').to.equal(true);
  const tail = /startxref\n(\d+)\n%%EOF\n$/.exec(raw);
  expect(tail !== null, 'startxref at the end').to.equal(true);
  const xrefAt = Number((tail as RegExpExecArray)[1]);
  const objects = new Map<number, string>();
  const streams = new Map<number, Uint8Array>();
  /** Read the object written at `at`: its text, and the bytes of its stream. */
  const direct = (id: number, at: number): void => {
    const start = `${id} 0 obj\n`;
    expect(raw.startsWith(start, at), `object ${id} at its offset`).to.equal(true);
    const from = at + start.length;
    const end = raw.startsWith('<<', from) ? dictEnd(raw, from) : -1;
    if (end > 0 && raw.startsWith('\nstream\n', end)) {
      const dict = raw.slice(from, end);
      const length = /\/Length (\d+)/.exec(dict);
      expect(length !== null, `stream ${id} says its length`).to.equal(true);
      const data = end + 8;
      const to = data + Number((length as RegExpExecArray)[1]);
      expect(raw.startsWith('\nendstream\nendobj\n', to), `stream ${id} has its length`).to.equal(
        true,
      );
      streams.set(id, bytes.subarray(data, to));
      objects.set(id, dict);
    } else {
      const endAt = raw.indexOf('\nendobj\n', at);
      expect(endAt > at, `object ${id} ends`).to.equal(true);
      objects.set(id, raw.slice(from, endAt));
    }
  };
  const data = async (id: number): Promise<Uint8Array> => {
    const dict = objects.get(id) as string;
    const stream = streams.get(id) as Uint8Array;
    expect(stream !== undefined, `object ${id} is a stream`).to.equal(true);
    return dict.includes('/FlateDecode') ? await inflate(stream, 'deflate') : stream;
  };
  let trailer: string;
  let size: number;
  let packed = 0;
  if (version === '1.4') {
    const head = /^xref\n0 (\d+)\n/.exec(raw.slice(xrefAt, xrefAt + 40));
    expect(head !== null, 'xref where startxref says').to.equal(true);
    size = Number((head as RegExpExecArray)[1]);
    const table = xrefAt + (head as RegExpExecArray)[0].length;
    expect(raw.slice(table, table + 20)).to.equal('0000000000 65535 f \n');
    for (let id = 1; id < size; id++) {
      const entry = raw.slice(table + id * 20, table + id * 20 + 20);
      expect(/^\d{10} 00000 n \n$/.test(entry), `xref entry ${id}`).to.equal(true);
      direct(id, Number(entry.slice(0, 10)));
    }
    trailer = raw.slice(raw.indexOf('trailer\n', xrefAt), raw.indexOf('startxref', xrefAt));
  } else {
    // A cross-reference stream: an object of its own, the last of the file.
    const head = /^(\d+) 0 obj\n/.exec(raw.slice(xrefAt, xrefAt + 20));
    expect(head !== null, 'cross-reference stream where startxref says').to.equal(true);
    const xref = Number((head as RegExpExecArray)[1]);
    direct(xref, xrefAt);
    trailer = objects.get(xref) as string;
    expect(trailer).to.contain('/Type /XRef');
    expect(trailer).to.contain('/W [1 4 2]');
    size = Number((/\/Size (\d+)/.exec(trailer) as RegExpExecArray)[1]);
    expect(size, 'the cross-reference stream is the last object').to.equal(xref + 1);
    let table = await data(xref);
    if (trailer.includes('/Predictor 12')) {
      expect(trailer).to.contain('/Columns 7');
      expect(table.length, 'a row of eight bytes an object').to.equal(size * 8);
      const plain = new Uint8Array(size * 7);
      for (let row = 0; row < size; row++) {
        expect(table[row * 8], 'every row says "up"').to.equal(2);
        for (let k = 0; k < 7; k++) {
          const above = row > 0 ? plain[(row - 1) * 7 + k] : 0;
          plain[row * 7 + k] = (table[row * 8 + 1 + k] + above) & 0xff;
        }
      }
      table = plain;
    }
    expect(table.length, 'seven bytes an object').to.equal(size * 7);
    const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
    expect(table[0], 'object 0 is free').to.equal(0);
    const inside: Array<{ id: number; stream: number; index: number }> = [];
    for (let id = 1; id < size; id++) {
      const kind = table[id * 7];
      const first = view.getUint32(id * 7 + 1);
      const second = view.getUint16(id * 7 + 5);
      expect(kind === 1 || kind === 2, `entry ${id} is in use`).to.equal(true);
      if (kind === 1) {
        expect(second, `generation of ${id}`).to.equal(0);
        if (id !== xref) direct(id, first);
        else expect(first).to.equal(xrefAt);
      } else {
        inside.push({ id, stream: first, index: second });
      }
    }
    packed = inside.length;
    // The objects kept in object streams: a list of numbers and offsets, then the objects.
    const opened = new Map<number, { ids: number[]; bodies: string[] }>();
    for (const each of inside) {
      let stream = opened.get(each.stream);
      if (!stream) {
        const dict = objects.get(each.stream) as string;
        expect(dict, `object stream ${each.stream}`).to.contain('/Type /ObjStm');
        const text = latin1(await data(each.stream));
        const count = Number((/\/N (\d+)/.exec(dict) as RegExpExecArray)[1]);
        const first = Number((/\/First (\d+)/.exec(dict) as RegExpExecArray)[1]);
        const index = text.slice(0, first).trim().split(/\s+/).map(Number);
        expect(index.length, `index of object stream ${each.stream}`).to.equal(count * 2);
        stream = { ids: [], bodies: [] };
        for (let i = 0; i < count; i++) {
          const from = first + index[i * 2 + 1];
          const to = i + 1 < count ? first + index[i * 2 + 3] : text.length;
          stream.ids.push(index[i * 2]);
          stream.bodies.push(text.slice(from, to).trim());
        }
        opened.set(each.stream, stream);
      }
      expect(stream.ids[each.index], `object ${each.id} in its stream`).to.equal(each.id);
      expect(stream.bodies[each.index].includes('stream'), 'no stream inside a stream').to.equal(
        false,
      );
      objects.set(each.id, stream.bodies[each.index]);
    }
  }
  expect(trailer).to.contain(`/Size ${size}`);
  const ref = (text: string, key: string): number => {
    const found = new RegExp(`/${key} ?(\\d+) 0 R`).exec(text);
    expect(found !== null, `/${key} reference`).to.equal(true);
    return Number((found as RegExpExecArray)[1]);
  };
  const catalog = objects.get(ref(trailer, 'Root')) as string;
  expect(catalog).to.contain('/Type /Catalog');
  const info = objects.get(ref(trailer, 'Info')) as string;
  const rootId = ref(catalog, 'Pages');
  const root = objects.get(rootId) as string;
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(root) as RegExpExecArray;
  const resources = /\/Font << \/F1 (\d+) 0 R \/F2 (\d+) 0 R >>/.exec(root);
  expect(resources !== null, 'the two fonts of the pages').to.equal(true);
  const fontOf = async (id: number): Promise<PdfFontInfo> => {
    const font = objects.get(id) as string;
    expect(font).to.contain('/Type /Font');
    const name = (/\/BaseFont \/([^ /]+)/.exec(font) as RegExpExecArray)[1];
    if (!font.includes('/Subtype /Type0')) {
      expect(font).to.contain('/Subtype /Type1');
      expect(font).to.contain('/Encoding /WinAnsiEncoding');
      return { id, name, embedded: false, unicode: null, widths: null, program: null };
    }
    expect(font).to.contain('/Encoding /Identity-H');
    const descendant = objects.get(
      Number((/\/DescendantFonts \[(\d+) 0 R\]/.exec(font) as RegExpExecArray)[1]),
    ) as string;
    expect(descendant).to.contain('/Subtype /CIDFontType2');
    expect(descendant).to.contain(`/BaseFont /${name}`);
    expect(descendant).to.contain('/CIDToGIDMap /Identity');
    const widths = (/\/W \[0 \[([^\]]*)\]\]/.exec(descendant) as RegExpExecArray)[1]
      .trim()
      .split(/\s+/)
      .map(Number);
    const descriptor = objects.get(ref(descendant, 'FontDescriptor')) as string;
    expect(descriptor).to.contain(`/FontName /${name}`);
    const program = await data(ref(descriptor, 'FontFile2'));
    const programDict = objects.get(ref(descriptor, 'FontFile2')) as string;
    expect(programDict).to.contain(`/Length1 ${program.length}`);
    const map = latin1(await data(ref(font, 'ToUnicode')));
    const unicode = new Map<number, string>();
    const blocks = map.match(/\d+ beginbfchar\n[\s\S]*?endbfchar/g) ?? [];
    for (const block of blocks) {
      const lines = block.split('\n').slice(1, -1);
      expect(lines.length, 'a block says how many it holds').to.equal(parseInt(block, 10));
      expect(lines.length <= 100, 'at most a hundred to a block').to.equal(true);
      for (const line of lines) {
        const pair = /^<([0-9A-F]{4})> <((?:[0-9A-F]{4})+)>$/.exec(line);
        expect(pair !== null, `map line ${line}`).to.equal(true);
        const to = (pair as RegExpExecArray)[2];
        let text = '';
        for (let i = 0; i < to.length; i += 4) {
          text += String.fromCharCode(parseInt(to.slice(i, i + 4), 16));
        }
        unicode.set(parseInt((pair as RegExpExecArray)[1], 16), text);
      }
    }
    return { id, name, embedded: true, unicode, widths, program };
  };
  const resource = resources as RegExpExecArray;
  const fonts = { F1: await fontOf(Number(resource[1])), F2: await fontOf(Number(resource[2])) };
  const maps = { F1: fonts.F1.unicode, F2: fonts.F2.unicode };
  const pages: PdfPage[] = [];
  const pageIndex = new Map<number, number>();
  const fanouts: number[] = [];
  const walk = async (id: number, parent: number): Promise<number> => {
    const node = objects.get(id) as string;
    if (parent > 0) expect(ref(node, 'Parent'), `parent of ${id}`).to.equal(parent);
    if (node.includes('/Type /Pages')) {
      const kids = refs((/\/Kids \[([^\]]*)\]/.exec(node) as RegExpExecArray)[1]);
      fanouts.push(kids.length);
      let count = 0;
      for (const kid of kids) count += await walk(kid, id);
      expect(
        Number((/\/Count (\d+)/.exec(node) as RegExpExecArray)[1]),
        `/Count of ${id}`,
      ).to.equal(count);
      return count;
    }
    expect(node).to.contain('/Type /Page ');
    const list = /\/Contents \[([^\]]*)\]/.exec(node);
    const ids = list ? refs(list[1]) : [ref(node, 'Contents')];
    let text = '';
    for (const each of ids) text += latin1(await data(each));
    const structParents = /\/StructParents (\d+)/.exec(node);
    pageIndex.set(id, pages.length);
    pages.push({
      id,
      width: Number(box[1]),
      height: Number(box[2]),
      content: text,
      texts: pdfTexts(text, maps),
      structParents: structParents ? Number(structParents[1]) : -1,
    });
    return 1;
  };
  await walk(rootId, 0);

  // The structure tree: every element says its parent; every marked content of a page is the
  // content of exactly one element, and the list of parents of the page says which.
  let structure: PdfElem | null = null;
  if (catalog.includes('/StructTreeRoot')) {
    expect(catalog).to.contain('/MarkInfo << /Marked true >>');
    const treeId = ref(catalog, 'StructTreeRoot');
    const tree = objects.get(treeId) as string;
    expect(tree).to.contain('/Type/StructTreeRoot');
    const parents = new Map<number, number[]>();
    const numbers = objects.get(ref(tree, 'ParentTree')) as string;
    for (const leafId of refs((/\/Kids\[([^\]]*)\]/.exec(numbers) as RegExpExecArray)[1])) {
      const leaf = objects.get(leafId) as string;
      const limits = /\/Limits\[(\d+) (\d+)\]/.exec(leaf) as RegExpExecArray;
      const nums = (/\/Nums\[([^\]]*)\]/.exec(leaf) as RegExpExecArray)[1]
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      expect(nums.length % 4, 'pairs of a key and a reference').to.equal(0);
      for (let i = 0; i < nums.length; i += 4) {
        const key = Number(nums[i]);
        expect(key >= Number(limits[1]) && key <= Number(limits[2]), 'key in its limits').to.equal(
          true,
        );
        const list = objects.get(Number(nums[i + 1])) as string;
        expect(/^\[[\d R]*\]$/.test(list), `parents of page ${key}`).to.equal(true);
        parents.set(key, refs(list.slice(1, -1)));
      }
    }
    expect(parents.size, 'a list of parents for every page').to.equal(pages.length);
    expect(tree).to.contain(`/ParentTreeNextKey ${pages.length}`);
    const claimed = pages.map(() => new Set<number>());
    const read = (id: number, parent: number): PdfElem => {
      const dict = objects.get(id) as string;
      expect(dict !== undefined, `element ${id}`).to.equal(true);
      expect(ref(dict, 'P'), `parent of element ${id}`).to.equal(parent);
      const role = (/\/S\/([A-Za-z0-9]+)/.exec(dict) as RegExpExecArray)[1];
      const elem: PdfElem = { id, role, dict, kids: [], page: -1, mcid: -1, text: '' };
      const list = /\/K\[([^\]]*)\]/.exec(dict);
      const one = /\/K (\d+)>>$/.exec(dict);
      if (list) {
        for (const kid of refs(list[1])) elem.kids.push(read(kid, id));
      } else if (one) {
        elem.mcid = Number(one[1]);
        elem.page = pageIndex.get(ref(dict, 'Pg')) as number;
        expect(elem.page >= 0, `page of element ${id}`).to.equal(true);
        const page = pages[elem.page];
        expect(
          (parents.get(page.structParents) as number[])[elem.mcid],
          `parent of content ${elem.mcid} of page ${elem.page}`,
        ).to.equal(id);
        expect(claimed[elem.page].has(elem.mcid), 'content of one element only').to.equal(false);
        claimed[elem.page].add(elem.mcid);
        const shown = page.texts.filter((text) => text.mcid === elem.mcid);
        expect(
          shown.every((text) => text.tag === role),
          `content ${elem.mcid} is tagged ${role}`,
        ).to.equal(true);
        elem.text = shown.map((text) => text.text).join('\n');
      }
      return elem;
    };
    structure = read(ref(tree, 'K'), treeId);
    expect(structure.role).to.equal('Document');
    pages.forEach((page, index) => {
      expect(page.structParents, `/StructParents of page ${index}`).to.equal(index);
      const marked = new Set(page.texts.filter((text) => text.mcid >= 0).map((text) => text.mcid));
      expect(marked.size, `every marked content of page ${index} has its element`).to.equal(
        claimed[index].size,
      );
      expect((parents.get(index) as number[]).length, `list of parents of page ${index}`).to.equal(
        claimed[index].size,
      );
      // Nothing is left unsaid: text is the content of an element or an artifact.
      expect(
        page.texts.every((text) => text.mcid >= 0 || text.artifact !== ''),
        `all text of page ${index} is content or artifact`,
      ).to.equal(true);
    });
  }
  return {
    raw,
    version,
    objects,
    trailer,
    catalog,
    info,
    pages,
    fanouts,
    fonts,
    structure,
    packed,
  };
}

/** The elements of a structure tree with a role, in reading order. */
export function pdfElems(root: PdfElem | null, role: string): PdfElem[] {
  const out: PdfElem[] = [];
  const visit = (elem: PdfElem): void => {
    if (elem.role === role) out.push(elem);
    for (const kid of elem.kids) visit(kid);
  };
  if (root) visit(root);
  return out;
}

/** The texts of a page as lines: grouped by height, top line first, each from left to right. */
export function pdfLines(page: PdfPage): string[][] {
  const byY = new Map<number, PdfText[]>();
  for (const text of page.texts) {
    const key = Math.round(text.y * 10);
    const line = byY.get(key);
    if (line) line.push(text);
    else byY.set(key, [text]);
  }
  return [...byY.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, line]) => line.sort((a, b) => a.x - b.x).map((text) => text.text));
}
