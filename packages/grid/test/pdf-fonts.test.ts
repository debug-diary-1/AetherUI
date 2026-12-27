import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridExportEventDetail } from '../src/index';
import { pdfElems, pdfLines, readPdf } from './files';
import type { PdfFile, PdfText } from './files';
import { boxes, makeFont, readFont } from './fonts';
import { columnar, mount, nextEvent } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

/** Collect console warnings while `run` runs. */
async function warnings(run: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return seen;
}

const TITLES = [
  'Война и мир',
  'Ёжик в тумане — Юрий Норштейн',
  'Αλέξης Ζορμπάς',
  '吾輩は猫である',
  '红楼梦 第一回',
  '한국어 텍스트',
  'Zażółć gęślą jaźń',
  'Plain (paren) \\ back <b>tag</b>',
];

/** What the layout itself writes: headers, numbers, the page line, the marks of a cut text. */
const LAYOUT = ' ?.…-0123456789IDNameQtyPage of';

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 60, type: 'number' },
  { id: 'title', header: 'Название', width: 320 },
];

/** The same with a header every test font has. */
const named: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 60, type: 'number' },
  { id: 'title', header: 'Name', width: 320 },
];

const books = (titles: string[]) => titles.map((title, id) => ({ id, title }));

async function exported(
  grid: AeGrid,
  options: Parameters<AeGrid['exportPdf']>[0],
): Promise<{ pdf: PdfFile; detail: AeGridExportEventDetail; size: number }> {
  const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
  const blob = await grid.exportPdf(options);
  return { pdf: await readPdf(blob), detail: (await done).detail, size: blob.size };
}

/** The text of the data cell of a column in a row of the first page, top row 0. */
const titleOf = (pdf: PdfFile, row: number): string => pdfLines(pdf.pages[0])[row + 1][1];

const find = (pdf: PdfFile, text: string): PdfText =>
  pdf.pages[0].texts.find((each) => each.text === text) as PdfText;

describe('<ae-grid> PDF export: a font of the page', () => {
  it('writes Cyrillic, Greek, CJK and extended Latin that a reader gets back', async () => {
    const grid = await mount({ columns, data: books(TITLES), rowId: 'id', locale: 'en-US' });
    // Without a font the standard fonts hold Windows-1252 only: the titles are lost.
    const plain = await exported(grid, {});
    expect(plain.pdf.fonts.F1.embedded).to.equal(false);
    expect(titleOf(plain.pdf, 0)).to.equal('????? ? ???');
    expect(plain.detail.replacedCharacters).to.equal(80);
    // With a font that has the characters, every title is in the file as it is in the grid.
    const font = makeFont({ glyphs: boxes(TITLES.join('') + LAYOUT + 'Название') });
    const seen = await warnings(async () => {
      const { pdf, detail } = await exported(grid, { font });
      expect(detail.replacedCharacters).to.equal(0);
      expect(detail.unshapedCharacters).to.equal(0);
      expect(pdfLines(pdf.pages[0])).to.deep.equal([
        ['ID', 'Название'],
        ...TITLES.map((title, id) => [String(id), title]),
        ['Page 1 of 1'],
      ]);
      // The glyphs are in the file, as a subset named after the font, with a map back to text.
      expect(pdf.fonts.F1.embedded).to.equal(true);
      expect(pdf.fonts.F1.name).to.equal('AEGRID+TestSans');
      expect(pdf.raw).not.to.contain('Война');
      const title = find(pdf, 'Война и мир');
      expect(title.font).to.equal('/F1');
      expect(title.codes.length).to.equal(11);
      expect(new Set(title.codes).size).to.equal(9);
      // No bold font was given: bold is the same font, filled and stroked.
      expect(pdf.fonts.F2.id).to.equal(pdf.fonts.F1.id);
      expect(find(pdf, 'Название').mode).to.equal(2);
      expect(title.mode).to.equal(0);
    });
    expect(seen).to.deep.equal([]);
    expect(live()).to.equal('Exported 8 rows to PDF');
    // An ArrayBuffer is taken as well as a view of bytes.
    const again = await exported(grid, { font: font.buffer as ArrayBuffer });
    expect(titleOf(again.pdf, 3)).to.equal('吾輩は猫である');
  });

  it('embeds only the glyphs in use, renumbered, with their widths and without hinting', async () => {
    const glyphs = [
      ...boxes(LAYOUT + 'bc'),
      { point: 0x41, width: 700 },
      { point: 0xa8, width: 300 },
      { point: 0xc4, width: 720, parts: [0x41, 0xa8] },
      { point: 0x4e2d, width: 1000 },
      ...boxes('unused glyphs XYZ'.replace(/[ uned]/g, '')),
    ];
    const font = makeFont({ glyphs, program: 6, shortOffsets: true, unitsPerEm: 2000 });
    const grid = await mount({
      columns: named,
      data: books(['AÄ中', 'b']),
      rowId: 'id',
      locale: 'en-US',
    });
    const { pdf, detail } = await exported(grid, { font });
    expect(detail.replacedCharacters).to.equal(0);
    expect(titleOf(pdf, 0)).to.equal('AÄ中');
    const face = pdf.fonts.F1;
    const unicode = face.unicode as Map<number, string>;
    const widths = face.widths as number[];
    const code = (ch: string): number =>
      [...unicode.entries()].find(([, text]) => text === ch)?.[0] ?? -1;
    // Widths in thousandths of the font size: the font counts 2000 units to the em.
    expect([
      widths[code('A')],
      widths[code('Ä')],
      widths[code('中')],
      widths[code('b')],
    ]).to.deep.equal([350, 360, 500, 300]);
    // Number 10 is kept free (it is the line break of the layout): an empty glyph without text.
    expect(unicode.has(10)).to.equal(false);
    expect(widths[10]).to.equal(0);
    expect(code('X')).to.equal(-1);
    const subset = readFont(face.program as Uint8Array);
    expect(subset.sound).to.equal(true);
    expect([...subset.tables.keys()].join(' ')).to.equal('glyf head hhea hmtx loca maxp');
    expect(subset.glyphCount).to.equal(widths.length);
    expect(subset.glyphCount < glyphs.length).to.equal(true);
    expect(subset.outline(0).length).to.equal(0);
    expect(subset.outline(10).length).to.equal(0);
    expect(subset.advance(code('A'))).to.equal(700);
    // The outline is the font's, without the six bytes of hinting program.
    const clean = readFont(makeFont({ glyphs: [{ point: 0x41, width: 700 }] }));
    expect([...subset.outline(code('A'))].join()).to.equal([...clean.outline(1)].join());
    // A glyph put together from others brings them along, under their new numbers: the
    // diaeresis is in the font although no text shows it alone.
    const composite = subset.outline(code('Ä'));
    const view = new DataView(composite.buffer, composite.byteOffset, composite.byteLength);
    expect(view.getInt16(0)).to.equal(-1);
    expect(view.getUint16(10) & 0x0100).to.equal(0);
    expect(view.getUint16(12)).to.equal(code('A'));
    const second = view.getUint16(20);
    expect(view.getUint16(18) & 0x0120).to.equal(0);
    expect(unicode.has(second)).to.equal(false);
    expect(subset.advance(second)).to.equal(300);
    expect(subset.outline(second).length).to.equal(clean.outline(1).length);
    expect(composite.length).to.equal(28);
  });

  it('writes ? for what the font lacks and counts it; spaces and dashes fall back', async () => {
    const font = makeFont({ glyphs: boxes(LAYOUT + 'abcxy') });
    const grid = await mount({
      columns: named,
      data: books(['a\u00a0b\u2009c \u2212 д 😀', 'x\u200by\u00ad\u200e', 'A\u0308']),
      rowId: 'id',
      locale: 'en-US',
      messages: { pdfReplaced: '{count} replaced' },
    });
    const seen = await warnings(async () => {
      const { pdf, detail } = await exported(grid, { font });
      expect(titleOf(pdf, 0)).to.equal('a b c - ? ?');
      // Characters that are not drawn anywhere are left out, not replaced.
      expect(titleOf(pdf, 1)).to.equal('xy');
      // A letter and its accent are one character where there is one (which this font lacks).
      expect(titleOf(pdf, 2)).to.equal('?');
      expect(detail.replacedCharacters).to.equal(3);
    });
    // The font is the caller's: what it lacks is in the event and announced, not in the console.
    expect(seen).to.deep.equal([]);
    expect(live()).to.equal('3 replaced');
    // A character beyond the basic plane needs a font that maps all of Unicode.
    const wide = makeFont({
      glyphs: [...boxes(LAYOUT + 'abcxy'), { point: 0x1f600, width: 900 }],
      maps: [4, 12],
    });
    const { pdf, detail } = await exported(grid, { font: wide });
    expect(titleOf(pdf, 0)).to.equal('a b c - ? 😀');
    expect(detail.replacedCharacters).to.equal(2);
  });

  it('composes what Unicode can compose and counts the marks that are left', async () => {
    // Kana with a separate sound mark, a Hangul syllable in its three parts, a letter with an
    // accent: each is one character. An accent without such a character stays a mark.
    const font = makeFont({
      glyphs: [
        ...boxes(LAYOUT + 'がか한éx'),
        { point: 0x301, width: 0 },
        { point: 0x3099, width: 0 },
      ],
    });
    const grid = await mount({
      columns: named,
      data: books(['か\u3099', '\u1112\u1161\u11ab', 'e\u0301', 'x\u0301']),
      rowId: 'id',
      locale: 'en-US',
    });
    const { pdf, detail } = await exported(grid, { font });
    expect([0, 1, 2, 3].map((row) => titleOf(pdf, row))).to.deep.equal([
      'が',
      '한',
      'é',
      'x\u0301',
    ]);
    expect(detail.replacedCharacters).to.equal(0);
    expect(detail.unshapedCharacters).to.equal(1);
  });

  it('takes a second font for bold text', async () => {
    const glyphs = boxes(LAYOUT + 'abc');
    const font = makeFont({ glyphs });
    const boldFont = makeFont({ glyphs: boxes(LAYOUT + 'abc', 650), name: 'Test-Bold' });
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 60 },
        { id: 'title', header: 'Name', width: 200 },
      ],
      data: books(['abc']),
      rowId: 'id',
      locale: 'en-US',
    });
    const { pdf } = await exported(grid, { font, boldFont, title: 'cab' });
    expect(pdf.fonts.F1.name).to.equal('AEGRID+TestSans');
    expect(pdf.fonts.F2.name).to.equal('AEGRIB+Test-Bold');
    expect(pdf.fonts.F2.id).not.to.equal(pdf.fonts.F1.id);
    const header = find(pdf, 'Name');
    expect([header.font, header.mode]).to.deep.equal(['/F2', 0]);
    expect((pdf.fonts.F2.widths as number[])[header.codes[0]]).to.equal(650);
    expect(find(pdf, 'cab').font).to.equal('/F2');
    expect(find(pdf, 'abc').font).to.equal('/F1');
    // A bold font alone is not a font for the file.
    const seen = await warnings(async () => {
      const alone = await exported(grid, { boldFont });
      expect(alone.pdf.fonts.F1.name).to.equal('Helvetica');
      expect(alone.pdf.fonts.F2.name).to.equal('Helvetica-Bold');
    });
    expect(seen.length).to.equal(1);
    expect(seen[0]).to.contain('exportPdf options.boldFont needs a font');
  });

  it('counts and announces scripts it cannot shape; a run from right to left is turned round', async () => {
    const hebrew = 'שלום עולם';
    const arabic = 'مرحبا';
    const mixed = 'abc שלום 12 עולם (א) xyz';
    const font = makeFont({ glyphs: boxes(LAYOUT + hebrew + arabic + mixed + 'हिन्दी') });
    const grid = await mount({
      columns: named,
      data: books([hebrew, arabic, mixed, 'हिन्दी']),
      rowId: 'id',
      locale: 'en-US',
    });
    const turned = (text: string) => Array.from(text).reverse().join('');
    const seen = await warnings(async () => {
      const { pdf, detail } = await exported(grid, { font });
      // Drawn from left to right, so the first letter of the word is the last glyph.
      expect(titleOf(pdf, 0)).to.equal(turned(hebrew));
      expect(titleOf(pdf, 1)).to.equal(turned(arabic));
      // Numbers keep their order and brackets their sides; the text around stays where it is.
      expect(titleOf(pdf, 2)).to.equal(`abc (א) ${turned('עולם')} 12 ${turned('שלום')} xyz`);
      // No right-to-left run here, but the marks of the script would need to be placed.
      expect(titleOf(pdf, 3)).to.equal('हिन्दी');
      expect(detail.replacedCharacters).to.equal(0);
      expect(detail.unshapedCharacters).to.equal(8 + 5 + 9 + 6);
    });
    expect(seen).to.deep.equal([]);
    expect(live()).to.equal(
      'Exported to PDF; 28 characters of scripts that need shaping are not drawn as they are written',
    );
    // In the standard fonts the same characters are not in the file at all.
    const plain = await exported(grid, {});
    expect(plain.detail.unshapedCharacters).to.equal(0);
    expect(plain.detail.replacedCharacters).to.equal(28);
  });

  it('measures with the widths of the font: a long text is cut or wrapped to its column', async () => {
    const text = 'abc abc abc abc abc abc abc abc abc abc abc abc';
    const font = makeFont({ glyphs: boxes(LAYOUT + 'abc') });
    const grid = await mount({
      columns: [
        { id: 'title', header: 'Name', width: 100 },
        { id: 'id', header: 'ID', width: 300 },
      ],
      data: books([text]),
      rowId: 'id',
      locale: 'en-US',
    });
    const cut = await exported(grid, { font });
    const [shown, next] = pdfLines(cut.pdf.pages[0])[1];
    expect(shown.endsWith('…')).to.equal(true);
    expect(text.startsWith(shown.slice(0, -1))).to.equal(true);
    const cell = find(cut.pdf, shown);
    const room = find(cut.pdf, next).x - cell.x;
    // Every glyph is 600 thousandths wide: the cut text fills its column and does not leave it.
    const width = (cell.codes.length * 600 * cell.size) / 1000;
    expect(width <= room && width > room - 4 * 0.6 * cell.size).to.equal(true);
    const wrapped = await exported(grid, { font, wrap: true, maxLines: 20 });
    const td = pdfElems(wrapped.pdf.structure, 'TD')[0];
    expect(td.text.split('\n').length > 3).to.equal(true);
    expect(td.text.replace(/\n/g, ' ')).to.equal(text);
  });
});

describe('<ae-grid> PDF export: a font is hostile input', () => {
  const data = books(['abc']);
  const good = () => makeFont({ glyphs: boxes(LAYOUT + 'abc') });

  /** Export with `font`; the file must be whole either way. Answers whether it was embedded. */
  async function attempt(grid: AeGrid, font: unknown): Promise<boolean> {
    const pdf = await readPdf(await grid.exportPdf({ font } as never));
    expect(pdf.pages.length).to.equal(1);
    expect(pdfElems(pdf.structure, 'TD').length).to.equal(2);
    if (!pdf.fonts.F1.embedded) expect(titleOf(pdf, 0)).to.equal('abc');
    return pdf.fonts.F1.embedded;
  }

  it('refuses what is not a TrueType font with one warning and writes the standard fonts', async () => {
    const grid = await mount({ columns: named, data, rowId: 'id', locale: 'en-US' });
    const font = good();
    const tagged = (tag: string) => {
      const copy = font.slice();
      for (let i = 0; i < 4; i++) copy[i] = tag.charCodeAt(i);
      return copy;
    };
    const cases: Array<[string, unknown, string]> = [
      ['a string', 'Helvetica', 'must be an ArrayBuffer or a Uint8Array'],
      ['a number', 42, 'must be an ArrayBuffer or a Uint8Array'],
      ['an object', { length: 12 }, 'must be an ArrayBuffer or a Uint8Array'],
      ['null', null, 'must be an ArrayBuffer or a Uint8Array'],
      ['zeros', new Uint8Array(4096), 'it is not a TrueType font'],
      ['CFF outlines', tagged('OTTO'), 'its outlines are CFF, not TrueType'],
      ['WOFF', tagged('wOFF'), 'it is WOFF'],
      ['a cut directory', font.slice(0, 20), 'a table ends before its data'],
      ['a cut table', font.slice(0, font.length - 40), 'table is cut off'],
      ['too large', new Uint8Array(32 * 1024 * 1024 + 1), 'is larger than 33554432 bytes'],
    ];
    for (const [name, input, why] of cases) {
      const seen = await warnings(async () => {
        expect(await attempt(grid, input), name).to.equal(false);
      });
      expect(seen.length, name).to.equal(1);
      expect(seen[0], name).to.contain('exportPdf options.font');
      expect(seen[0], name).to.contain(why);
    }
    // The same reason is said once, however many fonts have it.
    const quiet = await warnings(async () => {
      expect(await attempt(grid, new Uint8Array(0))).to.equal(false);
      expect(await attempt(grid, tagged('wOF2'))).to.equal(false);
    });
    expect(quiet).to.deep.equal([]);
    expect(await attempt(grid, font)).to.equal(true);
  });

  it('survives damaged tables: glyphs outside the font, endless and self-made composites', async () => {
    const grid = await mount({ columns: named, data, rowId: 'id', locale: 'en-US' });
    // A glyph made of itself, and one of a hundred parts: both are in the file as text.
    const own = makeFont({
      glyphs: [...boxes(LAYOUT + 'bc'), { point: 0x61, width: 600, parts: [0x61] }],
    });
    expect(await attempt(grid, own)).to.equal(true);
    const many = makeFont({
      glyphs: [
        ...boxes(LAYOUT + 'bc'),
        { point: 0x61, width: 600, parts: Array.from({ length: 100 }, () => 0x62) },
      ],
    });
    const pdf = await readPdf(await grid.exportPdf({ font: many }));
    expect(titleOf(pdf, 0)).to.equal('abc');
    const a = [...(pdf.fonts.F1.unicode as Map<number, string>)].find(([, ch]) => ch === 'a');
    expect(
      readFont(pdf.fonts.F1.program as Uint8Array).outline((a as [number, string])[0]).length,
    ).to.equal(0);
    // Every byte of the tables set to each of four values in turn, a few hundred fonts: none
    // may throw, hang or leave a file a reader cannot walk.
    const font = good();
    const start = performance.now();
    let embedded = 0;
    let refused = 0;
    const seen = await warnings(async () => {
      let seed = 7;
      const random = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed;
      };
      for (let round = 0; round < 240; round++) {
        const copy = font.slice();
        const edits = 1 + (round % 4);
        for (let i = 0; i < edits; i++) {
          const at = 12 + (random() % (copy.length - 12));
          copy[at] = [0x00, 0xff, 0x7f, 0x80][random() % 4];
        }
        if (await attempt(grid, copy)) embedded++;
        else refused++;
      }
    });
    expect(embedded + refused).to.equal(240);
    expect(`${embedded > 20} ${refused > 20}`, `${embedded} embedded, ${refused} refused`).to.equal(
      'true true',
    );
    // A font that is refused says why, and the standard fonts that take its place then lack
    // the characters of the text; a font that is embedded with a damaged character map loses
    // characters without a word in the console (the event counts them).
    expect(
      seen.filter(
        (each) =>
          !each.includes('exportPdf options.font') &&
          !each.includes('are not in the standard fonts of the file'),
      ),
    ).to.deep.equal([]);
    expect(performance.now() - start < 30000).to.equal(true);
  });
});

describe('<ae-grid> PDF export: the structure of the file', () => {
  const wide: AeGridColumn[] = [
    { id: 'id', header: 'ID', width: 60, type: 'number' },
    { id: 'title', header: 'Name', width: 200 },
    { id: 'qty', header: 'Qty', width: 80, type: 'number' },
  ];
  const rowsOf = (count: number) =>
    Array.from({ length: count }, (_, id) => ({ id, title: `Name ${id}`, qty: id * 3 }));

  it('says what the content is: a heading, a table of header and data cells, artifacts', async () => {
    const grid = await mount({ columns: wide, data: rowsOf(100), rowId: 'id', locale: 'en-US' });
    const { pdf, detail, size } = await exported(grid, { title: 'Stock' });
    expect(detail.tagged).to.equal(true);
    expect(pdf.version).to.equal('1.5');
    expect(pdf.packed > 300).to.equal(true);
    expect(pdf.catalog).to.contain('/Lang (en-US)');
    expect(pdf.catalog).to.contain('/ViewerPreferences << /DisplayDocTitle true >>');
    expect(pdf.info).to.contain('/Title (Stock)');
    expect(pdf.pages.length).to.equal(3);
    const doc = pdf.structure;
    expect(doc?.kids.map((kid) => kid.role)).to.deep.equal(['H1', 'Table']);
    expect(doc?.kids[0].text).to.equal('Stock');
    const table = doc?.kids[1];
    expect(table?.kids.map((kid) => kid.role)).to.deep.equal(['THead', 'TBody']);
    // The header row once, whatever the number of pages; every header says it heads a column.
    const head = pdfElems(doc, 'TH');
    expect(head.map((th) => th.text)).to.deep.equal(['ID', 'Name', 'Qty']);
    expect(head.every((th) => th.dict.includes('/A<</O/Table/Scope/Column>>'))).to.equal(true);
    expect(pdfElems(doc, 'THead')[0].kids.length).to.equal(1);
    // The rows in the order of the grid, each with its cells, across the pages.
    const rows = pdfElems(doc, 'TR').slice(1);
    expect(rows.length).to.equal(100);
    expect(
      rows.every((tr) => tr.kids.length === 3 && tr.kids.every((td) => td.role === 'TD')),
    ).to.equal(true);
    expect(rows.map((tr) => tr.kids.map((td) => td.text).join('|')).join('\n')).to.equal(
      rowsOf(100)
        .map((row) => `${row.id}|${row.title}|${row.qty}`)
        .join('\n'),
    );
    expect(rows[0].kids[0].page).to.equal(0);
    expect(rows[99].kids[2].page).to.equal(2);
    // What is repeated or drawn for the eye is no content: the header row of later pages, the
    // page numbers, fills and rules.
    for (const [index, page] of pdf.pages.entries()) {
      const kinds = page.texts.filter((text) => ['ID', 'Name', 'Qty'].includes(text.text));
      expect(kinds.map((text) => text.artifact).join()).to.equal(
        index === 0 ? ',,' : 'Header,Header,Header',
      );
      const footer = page.texts.filter((text) => text.text === `Page ${index + 1} of 3`);
      expect(footer.map((text) => text.artifact)).to.deep.equal(['Footer']);
      expect(page.content).to.contain('/Artifact BMC');
      expect(/\/Type \/Page [^>]*\/Tabs \/S/.test(pdf.objects.get(page.id) as string)).to.equal(
        true,
      );
    }
    // Without tags: the plain file of before, a third of the size.
    const plain = await exported(grid, { title: 'Stock', tagged: false });
    expect(plain.detail.tagged).to.equal(false);
    expect(plain.pdf.version).to.equal('1.4');
    expect(plain.pdf.structure).to.equal(null);
    expect(plain.pdf.packed).to.equal(0);
    expect(plain.pdf.catalog).not.to.contain('/MarkInfo');
    expect(plain.pdf.pages.every((page) => !/BDC|BMC|EMC/.test(page.content))).to.equal(true);
    expect(pdfLines(plain.pdf.pages[0])).to.deep.equal(pdfLines(pdf.pages[0]));
    expect(plain.size < size).to.equal(true);
    const seen = await warnings(async () => {
      const wrong = await exported(grid, { tagged: 'yes' } as never);
      expect(wrong.detail.tagged).to.equal(true);
    });
    expect(seen.length).to.equal(1);
    expect(seen[0]).to.contain('tagged');
  });

  it('gives merged cells and group headers their spans, and repeats nothing as content', async () => {
    const data = Array.from({ length: 90 }, (_, id) => ({
      id,
      region: `Region ${Math.floor(id / 30)}`,
      title: `Name ${id}`,
      qty: id,
    }));
    const grid = await mount({
      columns: [
        { id: 'region', header: 'Region', width: 120, rowSpan: true },
        { id: 'id', header: 'ID', width: 60, type: 'number' },
        { id: 'title', header: 'Name', width: 200 },
        { id: 'qty', header: 'Qty', width: 80, type: 'number' },
      ] as AeGridColumn[],
      columnGroups: [{ id: 'item', header: 'Item', children: ['id', 'title'] }],
      data,
      rowId: 'id',
      locale: 'en-US',
    });
    const { pdf } = await exported(grid, { groupHeaders: true });
    const doc = pdf.structure;
    // Two header rows; the group header spans its two columns.
    const headRows = pdfElems(doc, 'THead')[0].kids;
    expect(headRows.length).to.equal(2);
    // A column outside the group has an empty cell of its own in that row.
    expect(headRows[0].kids.map((th) => th.text)).to.deep.equal(['', 'Item', '']);
    expect(headRows[0].kids[1].dict).to.contain('/A<</O/Table/Scope/Column/ColSpan 2>>');
    expect(headRows[0].kids[2].dict).to.contain('/A<</O/Table/Scope/Column>>');
    expect(headRows[1].kids.map((th) => th.text)).to.deep.equal(['Region', 'ID', 'Name', 'Qty']);
    // A merged cell is one cell of the first of its rows, with the number of rows it covers.
    const regions = pdfElems(doc, 'TD').filter((td) => td.text.startsWith('Region'));
    expect(regions.map((td) => td.text)).to.deep.equal(['Region 0', 'Region 1', 'Region 2']);
    expect(regions.every((td) => td.dict.includes('/A<</O/Table/RowSpan 30>>'))).to.equal(true);
    const rows = pdfElems(doc, 'TBody').flatMap((body) => body.kids);
    expect(rows.length).to.equal(90);
    expect(rows.map((tr) => tr.kids.length).join('')).to.equal(`4${'3'.repeat(29)}`.repeat(3));
    // Where a merged cell goes on over a page break, its text is shown again for the eye only.
    expect(pdf.pages.length > 1).to.equal(true);
    const again = pdf.pages[1].texts.filter((text) => text.text.startsWith('Region '));
    expect(again[0].artifact).to.equal('Artifact');
    expect(again[0].mcid).to.equal(-1);
  });

  it('names the language and the document when the options do not', async () => {
    const grid = await mount({ columns: wide, data: rowsOf(3), rowId: 'id' });
    // No locale: the language the page says, else the browser's.
    const fallback = document.documentElement.lang || navigator.language;
    expect(fallback.length > 1).to.equal(true);
    const plain = await exported(grid, {});
    expect(plain.pdf.catalog).to.contain(`/Lang (${fallback})`);
    // No title: nothing is drawn, the properties carry the accessible name of the grid.
    expect(plain.pdf.info).to.contain('/Title (Test grid)');
    expect(plain.pdf.catalog).to.contain('/DisplayDocTitle true');
    expect(plain.pdf.structure?.kids.map((kid) => kid.role)).to.deep.equal(['Table']);
    expect(pdfLines(plain.pdf.pages[0])[0]).to.deep.equal(['ID', 'Name', 'Qty']);
    grid.setAttribute('lang', 'el');
    grid.removeAttribute('aria-label');
    const greek = await exported(grid, {});
    expect(greek.pdf.catalog).to.contain('/Lang (el)');
    expect(greek.pdf.info).not.to.contain('/Title');
    expect(greek.pdf.catalog).not.to.contain('/DisplayDocTitle');
    // The locale of the grid says more than the page around it; a title is the title.
    grid.locale = 'de-CH';
    await grid.whenIdle();
    const swiss = await exported(grid, { title: 'Lager', tagged: false });
    expect(swiss.pdf.catalog).to.contain('/Lang (de-CH)');
    expect(swiss.pdf.info).to.contain('/Title (Lager)');
  });

  it('leaves the structure out of a large export unless it is asked for', async () => {
    // 2,001 rows of 100 columns: just over 200,000 cells. The files are not walked here (a
    // reader in a test takes seconds for 200,000 elements): their first line says the kind.
    const { data, columns: hundred } = columnar(2001, 100);
    const grid = await mount({ columns: hundred, data, locale: 'en-US' });
    const write = async (options: Parameters<AeGrid['exportPdf']>[0]) => {
      const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
      const blob = await grid.exportPdf(options);
      const head = await blob.slice(0, 8).text();
      return { head, tagged: (await done).detail.tagged, size: blob.size };
    };
    const seen = await warnings(async () => {
      const large = await write({});
      expect([large.head, large.tagged]).to.deep.equal(['%PDF-1.4', false]);
      const asked = await write({ tagged: true });
      expect([asked.head, asked.tagged]).to.deep.equal(['%PDF-1.5', true]);
      expect(asked.size > large.size * 2).to.equal(true);
      // One row fewer is within the limit.
      grid.data = columnar(2000, 100).data;
      await grid.whenIdle();
      const within = await write({});
      expect([within.head, within.tagged]).to.deep.equal(['%PDF-1.5', true]);
      const refused = await write({ tagged: false });
      expect([refused.head, refused.tagged]).to.deep.equal(['%PDF-1.4', false]);
    });
    expect(seen).to.deep.equal([]);
  });

  it('keeps the structure of a file that is not deflated and of one with a font', async () => {
    const grid = await mount({ columns: wide, data: rowsOf(30), rowId: 'id', locale: 'en-US' });
    const plain = await exported(grid, { compress: false });
    expect(plain.pdf.raw).not.to.contain('/FlateDecode');
    expect(plain.pdf.raw).not.to.contain('/Predictor');
    expect(pdfElems(plain.pdf.structure, 'TD').length).to.equal(90);
    const font = makeFont({ glyphs: boxes(LAYOUT + 'Name') });
    const { pdf } = await exported(grid, { font, compress: false });
    expect(
      pdfElems(pdf.structure, 'TD')
        .map((td) => td.text)
        .slice(0, 3),
    ).to.deep.equal(['0', 'Name 0', '0']);
    expect(pdf.raw).to.contain('/Type /Font /Subtype /Type0 /BaseFont /AEGRID+TestSans');
  });
});
