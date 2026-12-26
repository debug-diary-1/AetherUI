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
}

export interface PdfPage {
  /** `[0 0 width height]`, inherited from the page tree. */
  width: number;
  height: number;
  /** The content streams of the page, inflated, as Latin-1 text. */
  content: string;
  texts: PdfText[];
}

export interface PdfFile {
  /** The whole file as Latin-1 text (one character per byte). */
  raw: string;
  /** Object number -> the text between `obj` and `endobj` (a stream's bytes are left out). */
  objects: Map<number, string>;
  trailer: string;
  info: string;
  pages: PdfPage[];
  /** `/Kids` counts of every node of the page tree. */
  fanouts: number[];
}

const latin1 = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
};

const winAnsi = new TextDecoder('windows-1252');

/** The text of a literal string of a content stream, as Unicode. */
function unescape(literal: string): string {
  const body = literal.slice(1, -1).replace(/\\([\\()])/g, '$1');
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i);
  return winAnsi.decode(bytes);
}

/** The text operators of a content stream: every `Tj` with where and in which font it is shown. */
export function pdfTexts(content: string): PdfText[] {
  const texts: PdfText[] = [];
  const tokens =
    content.match(/\((?:\\[\s\S]|[^\\()])*\)|\/[A-Za-z0-9]+|-?\d*\.?\d+|[A-Za-z*]+/g) ?? [];
  let stack: string[] = [];
  let x = 0;
  let y = 0;
  let font = '';
  let size = 0;
  for (const token of tokens) {
    if (/^[A-Za-z*]+$/.test(token)) {
      if (token === 'BT') x = y = 0;
      else if (token === 'Tf') {
        font = stack[stack.length - 2];
        size = Number(stack[stack.length - 1]);
      } else if (token === 'Td') {
        x += Number(stack[stack.length - 2]);
        y += Number(stack[stack.length - 1]);
      } else if (token === 'Tj') {
        texts.push({ x, y, font, size, text: unescape(stack[stack.length - 1]) });
      }
      stack = [];
    } else {
      stack.push(token);
    }
  }
  return texts;
}

/**
 * Parse a PDF the way a reader does: from `startxref` to the cross-reference table, from there to
 * every object, from the catalog through the page tree to the pages and their content.
 */
export async function readPdf(blob: Blob): Promise<PdfFile> {
  expect(blob.type).to.equal('application/pdf');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const raw = latin1(bytes);
  expect(raw.startsWith('%PDF-1.4\n'), 'header').to.equal(true);
  const tail = /startxref\n(\d+)\n%%EOF\n$/.exec(raw);
  expect(tail !== null, 'startxref at the end').to.equal(true);
  const xrefAt = Number((tail as RegExpExecArray)[1]);
  const head = /^xref\n0 (\d+)\n/.exec(raw.slice(xrefAt, xrefAt + 40));
  expect(head !== null, 'xref where startxref says').to.equal(true);
  const size = Number((head as RegExpExecArray)[1]);
  const table = xrefAt + (head as RegExpExecArray)[0].length;
  expect(raw.slice(table, table + 20)).to.equal('0000000000 65535 f \n');
  const objects = new Map<number, string>();
  const streams = new Map<number, Uint8Array>();
  for (let id = 1; id < size; id++) {
    const entry = raw.slice(table + id * 20, table + id * 20 + 20);
    expect(/^\d{10} 00000 n \n$/.test(entry), `xref entry ${id}`).to.equal(true);
    const at = Number(entry.slice(0, 10));
    const start = `${id} 0 obj\n`;
    expect(raw.startsWith(start, at), `object ${id} at its offset`).to.equal(true);
    const dictEnd = raw.indexOf('>>', at);
    const stream = raw.startsWith('\nstream\n', raw.indexOf('\n', dictEnd));
    const length = /\/Length (\d+)/.exec(raw.slice(at, dictEnd));
    if (stream && length && raw.slice(at, dictEnd).indexOf('/Type') < 0) {
      const from = raw.indexOf('stream\n', dictEnd) + 7;
      const to = from + Number(length[1]);
      expect(raw.startsWith('\nendstream\nendobj\n', to), `stream ${id} has its length`).to.equal(
        true,
      );
      streams.set(id, bytes.subarray(from, to));
      objects.set(id, raw.slice(at + start.length, dictEnd + 2));
    } else {
      const endAt = raw.indexOf('\nendobj\n', at);
      expect(endAt > at, `object ${id} ends`).to.equal(true);
      objects.set(id, raw.slice(at + start.length, endAt));
    }
  }
  const trailer = raw.slice(raw.indexOf('trailer\n', xrefAt), raw.indexOf('startxref', xrefAt));
  expect(trailer).to.contain(`/Size ${size}`);
  const ref = (text: string, key: string): number => {
    const found = new RegExp(`/${key} (\\d+) 0 R`).exec(text);
    expect(found !== null, `/${key} reference`).to.equal(true);
    return Number((found as RegExpExecArray)[1]);
  };
  const catalog = objects.get(ref(trailer, 'Root')) as string;
  expect(catalog).to.contain('/Type /Catalog');
  const info = objects.get(ref(trailer, 'Info')) as string;
  const rootId = ref(catalog, 'Pages');
  const root = objects.get(rootId) as string;
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(root) as RegExpExecArray;
  expect(root).to.contain('/Font << /F1 3 0 R /F2 4 0 R >>');
  expect(objects.get(3)).to.contain('/BaseFont /Helvetica /Encoding /WinAnsiEncoding');
  expect(objects.get(4)).to.contain('/BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding');
  const pages: PdfPage[] = [];
  const fanouts: number[] = [];
  const content = async (id: number): Promise<string> => {
    const dict = objects.get(id) as string;
    const data = streams.get(id) as Uint8Array;
    return latin1(dict.includes('/FlateDecode') ? await inflate(data, 'deflate') : data);
  };
  const walk = async (id: number, parent: number): Promise<number> => {
    const node = objects.get(id) as string;
    if (parent > 0) expect(ref(node, 'Parent'), `parent of ${id}`).to.equal(parent);
    if (node.includes('/Type /Pages')) {
      const kids = (/\/Kids \[([^\]]*)\]/.exec(node) as RegExpExecArray)[1]
        .split(' 0 R')
        .map((kid) => kid.trim())
        .filter(Boolean)
        .map(Number);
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
    const ids = list
      ? list[1]
          .split(' 0 R')
          .map((each) => each.trim())
          .filter(Boolean)
          .map(Number)
      : [ref(node, 'Contents')];
    let text = '';
    for (const each of ids) text += await content(each);
    pages.push({
      width: Number(box[1]),
      height: Number(box[2]),
      content: text,
      texts: pdfTexts(text),
    });
    return 1;
  };
  await walk(rootId, 0);
  return { raw, objects, trailer, info, pages, fanouts };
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
