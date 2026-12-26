import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridExportEventDetail } from '../src/index';
import { pdfLines, readPdf } from './files';
import { columnar, mount, nextEvent, root } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

interface Order {
  id: string;
  customer: string;
  amount: number;
  placed: string;
  paid: boolean;
  region: string;
}

const REGIONS = ['North', 'South', 'West'];

function orders(count: number): Order[] {
  const out: Order[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `o${i}`,
      customer: `Customer ${i}`,
      amount: i * 1234.5 - 2000,
      placed: `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      paid: i % 3 === 0,
      region: REGIONS[Math.floor(i / 4) % 3],
    });
  }
  return out;
}

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 80 },
  { id: 'customer', header: 'Customer', width: 160 },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number',
    width: 120,
    format: { kind: 'currency', currency: 'EUR' },
  },
  {
    id: 'placed',
    header: 'Placed',
    type: 'date',
    width: 120,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  {
    id: 'paid',
    header: 'Paid',
    type: 'boolean',
    width: 70,
    format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
  },
  { id: 'region', header: 'Region', width: 100 },
];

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

/** What the file can show of a text the grid shows: the spaces and the minus of `Intl` as ASCII. */
const asWritten = (text: string) =>
  text
    .replace(/[\u00a0\u202f\u2009]/g, (space) => (space === '\u00a0' ? space : ' '))
    .replace(/\u2212/g, '-');

/** The texts of the data cells the grid shows in a row, by column id. */
function shown(grid: AeGrid, rowIndex: number, ids: string[]): string[] {
  return ids.map((id) => (grid.getCellElement(rowIndex, id) as HTMLElement).textContent ?? '');
}

describe('<ae-grid> PDF export: the file', () => {
  it('writes a PDF a reader can walk: cross-references, page tree, fonts, text', async () => {
    const grid = await mount({ columns, data: orders(100), rowId: 'id', locale: 'en-US' });
    const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
    const blob = await grid.exportPdf({ title: 'Orders' });
    const pdf = await readPdf(blob);
    const detail = (await done).detail;
    expect(detail).to.deep.equal({
      format: 'pdf',
      rowCount: 100,
      columnCount: 6,
      size: blob.size,
      truncated: false,
      pageCount: 3,
      replacedCharacters: 0,
      unshapedCharacters: 0,
      tagged: true,
    });
    expect(live()).to.equal('Exported 100 rows to PDF');
    // A4 portrait by default, three pages, every page with the header row and its number.
    expect(pdf.pages.length).to.equal(3);
    expect([pdf.pages[0].width, pdf.pages[0].height]).to.deep.equal([595.28, 841.89]);
    expect(pdf.info).to.contain('/Title (Orders)');
    const header = ['ID', 'Customer', 'Amount', 'Placed', 'Paid', 'Region'];
    const first = pdfLines(pdf.pages[0]);
    expect(first[0]).to.deep.equal(['Orders']);
    expect(first[1]).to.deep.equal(header);
    pdf.pages.forEach((page, index) => {
      const lines = pdfLines(page);
      expect(lines[index === 0 ? 1 : 0], `header of page ${index + 1}`).to.deep.equal(header);
      expect(lines[lines.length - 1]).to.deep.equal([`Page ${index + 1} of 3`]);
    });
    // Every row once, in order, with the text the grid shows.
    const ids = ['id', 'customer', 'amount', 'placed', 'paid', 'region'];
    const body = pdf.pages.flatMap((page, index) => pdfLines(page).slice(index === 0 ? 2 : 1, -1));
    expect(body.length).to.equal(100);
    for (const index of [0, 1, 2, 7]) {
      expect(body[index], `row ${index}`).to.deep.equal(shown(grid, index, ids).map(asWritten));
    }
    expect(body[0]).to.deep.equal([
      'o0',
      'Customer 0',
      '-€2,000.00',
      'Jan 1, 2024',
      'Yes',
      'North',
    ]);
    expect(body[99][0]).to.equal('o99');
    // Headers are bold, cells are not; numbers end at the right edge of their column.
    const texts = pdf.pages[0].texts;
    expect(texts.find((text) => text.text === 'Customer')?.font).to.equal('/F2');
    expect(texts.find((text) => text.text === 'Customer 0')?.font).to.equal('/F1');
    expect(texts.find((text) => text.text === 'Customer 0')?.size).to.equal(9);
    const amounts = texts.filter((text) => /^-?€/.test(text.text));
    expect(amounts.length).to.be.greaterThan(30);
    expect(amounts[0].x).to.be.greaterThan(amounts[amounts.length - 1].x);
  });

  it('follows the paper, the orientation, the margin and the font size, within limits', async () => {
    const grid = await mount({ columns, data: orders(10), rowId: 'id' });
    const size = async (options: Parameters<AeGrid['exportPdf']>[0]) => {
      const page = (await readPdf(await grid.exportPdf(options))).pages[0];
      return [page.width, page.height];
    };
    expect(await size({ pageSize: 'letter' })).to.deep.equal([612, 792]);
    expect(await size({ pageSize: 'legal', orientation: 'landscape' })).to.deep.equal([1008, 612]);
    expect(await size({ pageSize: 'a3' })).to.deep.equal([841.89, 1190.55]);
    expect(await size({ pageSize: 'a5', orientation: 'landscape' })).to.deep.equal([
      595.28, 419.53,
    ]);
    expect(await size({ pageSize: 'tabloid' })).to.deep.equal([792, 1224]);
    expect(await size({ pageSize: { width: 300, height: 500 } })).to.deep.equal([300, 500]);
    // Absurd sizes are brought inside what a PDF page can be.
    expect(await size({ pageSize: { width: 1, height: 1e9 } })).to.deep.equal([144, 14400]);
    const seen = await warnings(async () => {
      expect(
        await size({
          pageSize: 'postcard' as never,
          orientation: 'sideways' as never,
          margin: 'wide' as never,
          fontSize: Number.NaN,
        }),
      ).to.deep.equal([595.28, 841.89]);
    });
    expect(seen.length).to.equal(4);
    // Names every object answers to are not paper sizes.
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(await size({ pageSize: name as never, orientation: 'landscape' })).to.deep.equal([
        841.89, 595.28,
      ]);
    }
    // The margin moves the table; the font size is clamped to 4..24.
    const left = async (options: Parameters<AeGrid['exportPdf']>[0]) => {
      const texts = (await readPdf(await grid.exportPdf(options))).pages[0].texts;
      return texts.find((text) => text.text === 'ID') as { x: number; size: number };
    };
    const narrow = await left({ margin: 10, fit: 'split' });
    const wide = await left({ margin: 100, fit: 'split' });
    expect(Math.round(wide.x - narrow.x)).to.equal(90);
    expect((await left({ fontSize: 500 })).size).to.equal(24);
    expect((await left({ fontSize: -3 })).size).to.equal(4);
    expect((await left({ fontSize: 12 })).size).to.equal(12);
  });

  it('fits the columns to the page width, or splits them over pages', async () => {
    const many: AeGridColumn[] = [];
    for (let c = 0; c < 12; c++) many.push({ id: `c${c}`, header: `Col ${c}`, width: 100 });
    const data = Array.from({ length: 5 }, (_, r) =>
      Object.fromEntries(many.map((col, c) => [col.id, `r${r}c${c}`])),
    );
    const grid = await mount({ columns: many, data });
    // 12 columns of 75 points are 900 points; the page holds 523: everything is made smaller.
    const fitted = await readPdf(await grid.exportPdf());
    expect(fitted.pages.length).to.equal(1);
    const scale = (595.28 - 72) / 900;
    expect(fitted.pages[0].texts[0].size).to.be.closeTo(9 * scale, 0.01);
    expect(pdfLines(fitted.pages[0])[0].length).to.equal(12);
    // Split: the size stays, the columns that do not fit follow on the next page.
    const split = await readPdf(await grid.exportPdf({ fit: 'split' }));
    expect(split.pages.length).to.equal(2);
    expect(split.pages[0].texts[0].size).to.equal(9);
    expect(pdfLines(split.pages[0])[0]).to.deep.equal(many.slice(0, 6).map((col) => col.header));
    expect(pdfLines(split.pages[1])[0]).to.deep.equal(many.slice(6).map((col) => col.header));
    expect(pdfLines(split.pages[1])[1]).to.deep.equal([
      'r0c6',
      'r0c7',
      'r0c8',
      'r0c9',
      'r0c10',
      'r0c11',
    ]);
    expect(pdfLines(split.pages[1])[6]).to.deep.equal(['Page 2 of 2']);
    // Far too wide for half size: half size, and split.
    const wide: AeGridColumn[] = [];
    for (let c = 0; c < 40; c++) wide.push({ id: `c${c}`, header: `Col ${c}`, width: 100 });
    const wideGrid = await mount({ columns: wide, data: [{ c0: 'a', c39: 'z' }] });
    const both = await readPdf(await wideGrid.exportPdf());
    expect(both.pages[0].texts[0].size).to.equal(4.5);
    // 37.5 points a column: 13 fit the 523 points between the margins.
    expect(both.pages.length).to.equal(4);
    expect(pdfLines(both.pages[0])[0].length).to.equal(13);
    expect(both.pages.flatMap((page) => pdfLines(page)[0]).length).to.equal(40);
  });

  it('leaves out what is switched off: headers, their repetition, page numbers, compression', async () => {
    const grid = await mount({ columns, data: orders(100), rowId: 'id', locale: 'en-US' });
    const plain = await readPdf(
      await grid.exportPdf({ headers: false, pageNumbers: false, compress: false }),
    );
    expect(pdfLines(plain.pages[0])[0][0]).to.equal('o0');
    expect(plain.pages.every((page) => !page.content.includes('Page '))).to.equal(true);
    // Not deflated: the text of a cell can be read in the file as it is.
    expect(plain.raw).to.contain('(Customer 5) Tj');
    expect(plain.raw).not.to.contain('/FlateDecode');
    const packed = await grid.exportPdf({ headers: false, pageNumbers: false });
    expect((await readPdf(packed)).raw).to.contain('/FlateDecode');
    expect(packed.size).to.be.lessThan(plain.raw.length / 2);
    const once = await readPdf(await grid.exportPdf({ repeatHeaders: false }));
    expect(pdfLines(once.pages[0])[0][0]).to.equal('ID');
    expect(pdfLines(once.pages[1])[0][0]).not.to.equal('ID');
    // Values as stored instead of as shown.
    const raw = await readPdf(
      await grid.exportPdf({ values: 'raw', columns: ['amount', 'placed', 'paid'] }),
    );
    expect(pdfLines(raw.pages[0])[1]).to.deep.equal(['-2000', '2024-01-01', 'true']);
  });

  it('builds a page tree a reader can search when there are thousands of pages', async function () {
    this.timeout(60000);
    const grid = await mount(columnar(40_000, 3));
    const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
    const progress: Array<{ operation: string; rowsDone: number; rowCount: number }> = [];
    grid.addEventListener('ae-grid-export-progress', (event) =>
      progress.push((event as CustomEvent).detail),
    );
    const pdf = await readPdf(await grid.exportPdf({ fontSize: 6, margin: 20 }));
    const detail = (await done).detail;
    expect(detail.rowCount).to.equal(40_000);
    expect(pdf.pages.length).to.equal(detail.pageCount);
    expect(pdf.pages.length).to.be.greaterThan(400);
    // No node of the tree has more than 32 children, and the root is not a flat list.
    expect(Math.max(...pdf.fanouts)).to.be.at.most(32);
    expect(pdf.fanouts.length).to.be.greaterThan(10);
    const last = pdfLines(pdf.pages[pdf.pages.length - 1]);
    expect(last[last.length - 1]).to.deep.equal([
      `Page ${pdf.pages.length.toLocaleString('en-US')} of ${pdf.pages.length.toLocaleString('en-US')}`,
    ]);
    expect(progress.length).to.be.greaterThan(0);
    expect(progress[0]).to.deep.include({ operation: 'pdf', rowCount: 40_000 });
  });

  it('stops when aborted, before and while it runs', async () => {
    const grid = await mount(columnar(200_000, 4));
    const aborted = new AbortController();
    aborted.abort();
    let error: Error | null = null;
    await grid.exportPdf({ signal: aborted.signal }).catch((reason: Error) => (error = reason));
    expect((error as unknown as Error).name).to.equal('AbortError');
    const controller = new AbortController();
    grid.addEventListener('ae-grid-export-progress', () => controller.abort(), { once: true });
    let finished = false;
    grid.addEventListener('ae-grid-export', () => (finished = true));
    error = null;
    await grid.exportPdf({ signal: controller.signal }).catch((reason: Error) => (error = reason));
    expect((error as unknown as Error).name).to.equal('AbortError');
    expect(finished).to.equal(false);
  });

  it('writes a page with the headers for an empty grid, and a page for no columns', async () => {
    const empty = await mount({ columns, data: [], rowId: 'id' });
    const pdf = await readPdf(await empty.exportPdf());
    expect(pdf.pages.length).to.equal(1);
    expect(pdfLines(pdf.pages[0])).to.deep.equal([
      ['ID', 'Customer', 'Amount', 'Placed', 'Paid', 'Region'],
      ['Page 1 of 1'],
    ]);
    const bare = await mount({ columns: [], data: [] });
    const none = await readPdf(await bare.exportPdf({ pageNumbers: false }));
    expect(none.pages.length).to.equal(1);
    expect(none.pages[0].texts.length).to.equal(0);
  });

  it('saves the file under a safe name when asked', async () => {
    const grid = await mount({ columns, data: orders(3), rowId: 'id' });
    const saved: string[] = [];
    const capture = (event: MouseEvent) => {
      const link = event.target as HTMLAnchorElement;
      if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
      saved.push(link.download);
      event.preventDefault();
    };
    document.addEventListener('click', capture, true);
    try {
      await grid.exportPdf({ downloadFileName: 'orders' });
      await grid.exportPdf({ downloadFileName: '../x<y>.PDF' });
      await grid.exportPdf();
    } finally {
      document.removeEventListener('click', capture, true);
    }
    expect(saved).to.deep.equal(['orders.pdf', 'x y .PDF']);
  });
});

describe('<ae-grid> PDF export: text', () => {
  it('writes the characters of Windows-1252, maps what Intl emits and marks the rest', async () => {
    const data = [
      { id: 'a', text: 'Zoë Müller – “déjà vu” €5 ™ … œ Š ž', n: -1234567.5 },
      { id: 'b', text: 'Łódź Иван 山田 محمد ✓ 😀', n: 0.5 },
      { id: 'c', text: 'e\u0301te\u0301 a\u00adb\u200bc\u200e\u200fd x\ty', n: 7 },
      { id: 'd', text: '<b>bold</b> (a) \\ b &amp; =1+1', n: 8 },
    ];
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 60 },
        { id: 'text', header: 'Tëxt', width: 300 },
        {
          id: 'n',
          header: 'N',
          type: 'number',
          width: 140,
          format: { kind: 'number', minimumFractionDigits: 2 },
        },
      ],
      data,
      rowId: 'id',
      locale: 'sv-SE',
    });
    // Swedish numbers have a no-break space between groups and a real minus sign.
    const cellText = (grid.getCellElement(0, 'n') as HTMLElement).textContent as string;
    expect(cellText).to.match(/^\u2212/);
    expect(cellText).to.contain('\u00a0');
    const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
    let blob: Blob | null = null;
    const seen = await warnings(async () => {
      blob = await grid.exportPdf({ compress: false });
    });
    const pdf = await readPdf(blob as unknown as Blob);
    const lines = pdfLines(pdf.pages[0]);
    expect(lines[0]).to.deep.equal(['ID', 'Tëxt', 'N']);
    // Every character of Windows-1252 is itself; the minus sign is a hyphen-minus.
    expect(lines[1]).to.deep.equal([
      'a',
      'Zoë Müller – “déjà vu” €5 ™ … œ Š ž',
      '-1\u00a0234\u00a0567,50',
    ]);
    // One byte per character: the euro sign is 0x80 of the encoding, é is 0xE9.
    expect(pdf.raw).to.contain(
      'd\u00e9j\u00e0 vu\u0094 \u00805 \u0099 \u0085 \u009c \u008a \u009e) Tj',
    );
    // What the fonts do not have is a question mark each (a pair of surrogates is one character).
    expect(lines[2][1]).to.equal('?ód? ???? ?? ???? ? ?');
    // A letter with a combining accent becomes the one character; invisible characters are left
    // out (soft hyphen, zero-width space, direction marks); a tab is a space.
    expect(lines[3][1]).to.equal('été abcd x y');
    // Markup is text, and the characters with a meaning in a PDF string are escaped.
    expect(lines[4][1]).to.equal('<b>bold</b> (a) \\ b &amp; =1+1');
    expect(pdf.raw).to.contain('(<b>bold</b> \\(a\\) \\\\ b &amp; =1+1) Tj');
    // Never silently: the count is in the event, in a warning and in the announcement.
    const detail = (await done).detail;
    expect(detail.replacedCharacters).to.equal(14);
    expect(seen.filter((line) => line.includes('14 characters')).length).to.equal(1);
    expect(live()).to.equal(
      'Exported to PDF; 14 characters are not in its fonts and were written as ?',
    );
  });

  it('cuts long text with an ellipsis, or wraps it into lines', async () => {
    const long = 'The quick brown fox jumps over the lazy dog and keeps running through the field';
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 60 },
        { id: 'text', header: 'Text', width: 160 },
      ],
      data: [
        { id: 'a', text: long },
        { id: 'b', text: 'first line\nsecond line' },
        { id: 'c', text: 'Supercalifragilisticexpialidocious-and-more-of-the-same-word' },
      ],
      rowId: 'id',
    });
    const cut = pdfLines((await readPdf(await grid.exportPdf())).pages[0]);
    expect(cut[1][1]).to.match(/^The quick brown fox .*…$/);
    expect(cut[1][1].length).to.be.lessThan(40);
    // Without wrapping a line break is a space.
    expect(cut[2][1]).to.equal('first line second line');
    const wrapped = await readPdf(await grid.exportPdf({ wrap: true, maxLines: 3 }));
    const texts = wrapped.pages[0].texts.filter((text) => text.x > 60 && text.size === 9);
    const parts = texts.map((text) => text.text);
    // Three lines at most for the long text, the last one cut; every word of the first lines whole.
    expect(parts.slice(1, 4).join(' ')).to.match(
      /^The quick brown fox jumps over the lazy dog and .*…$/,
    );
    expect(parts[4]).to.equal('first line');
    expect(parts[5]).to.equal('second line');
    // A word longer than the column is broken, not lost.
    expect(parts.slice(6).join('')).to.match(/^Supercalifragilisticexpialidocious-and-more/);
    // The lines of one cell stand under each other, a line height apart.
    expect(texts[1].x).to.equal(texts[2].x);
    expect(texts[1].y - texts[2].y).to.be.closeTo(9 * 1.25, 0.01);
    const one = await readPdf(await grid.exportPdf({ wrap: true, maxLines: 1 }));
    expect(one.pages[0].texts.filter((text) => text.x > 60 && text.size === 9).length).to.equal(4);
  });

  it('mirrors the table for right to left', async () => {
    const grid = await mount({ columns, data: orders(3), rowId: 'id', locale: 'en-US' });
    const x = async (options: Parameters<AeGrid['exportPdf']>[0], text: string) =>
      (
        (await readPdf(await grid.exportPdf(options))).pages[0].texts.find(
          (each) => each.text === text,
        ) as {
          x: number;
        }
      ).x;
    expect(await x({}, 'ID')).to.be.lessThan(await x({}, 'Region'));
    expect(await x({ direction: 'rtl' }, 'ID')).to.be.greaterThan(
      await x({ direction: 'rtl' }, 'Region'),
    );
    // `start` is the right side: the text of the first column ends at the right margin.
    expect(await x({ direction: 'rtl' }, 'o0')).to.be.greaterThan(500);
    // The direction of the grid is the default.
    grid.setAttribute('dir', 'rtl');
    await grid.whenIdle();
    expect(await x({}, 'ID')).to.be.greaterThan(await x({}, 'Region'));
    expect(await x({ direction: 'ltr' }, 'ID')).to.be.lessThan(
      await x({ direction: 'ltr' }, 'Region'),
    );
  });

  it('ignores options that are not what they should be, with a warning each', async () => {
    const grid = await mount({ columns, data: orders(3), rowId: 'id' });
    const seen = await warnings(async () => {
      const pdf = await readPdf(
        await grid.exportPdf({
          fit: 'squeeze',
          wrap: 'yes',
          maxLines: 'many',
          direction: 'up',
          title: 42,
          pageNumbers: 'no',
          repeatHeaders: 1,
          groupPageBreaks: 'x',
          spans: 'x',
          compress: 'x',
          notes: 'x',
          columns: ['id', 'nope', 7],
        } as never),
      );
      expect(pdfLines(pdf.pages[0])).to.deep.equal([
        ['ID'],
        ['o0'],
        ['o1'],
        ['o2'],
        ['Page 1 of 1'],
      ]);
    });
    expect(seen.length).to.equal(13);
    const other = await warnings(async () => {
      const pdf = await readPdf(await grid.exportPdf('landscape' as never));
      expect(pdf.pages[0].width).to.equal(595.28);
    });
    expect(other.length).to.equal(1);
    // A title is cut, and one that is not ASCII is stored as UTF-16.
    const titled = await readPdf(await grid.exportPdf({ title: `Übersicht ${'x'.repeat(500)}` }));
    expect(titled.info).to.contain('/Title <FEFF00DC0062');
    expect((/\/Title <([0-9A-F]+)>/.exec(titled.info) as RegExpExecArray)[1].length).to.equal(
      4 + 200 * 4,
    );
  });
});

describe('<ae-grid> PDF export: with other features', () => {
  it('writes group rows and the total row in bold, and can start a page per group', async () => {
    const grid = await mount({
      columns: columns.map((col) =>
        col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
      ),
      data: orders(24),
      rowId: 'id',
      locale: 'en-US',
      group: [{ column: 'region' }],
      grandTotal: true,
    });
    grid.expandAll();
    await grid.whenIdle();
    const plain = await readPdf(await grid.exportPdf());
    // Without group rows: the 24 data rows.
    expect(pdfLines(plain.pages[0]).length).to.equal(1 + 24 + 1);
    const pdf = await readPdf(await grid.exportPdf({ groupRows: true }));
    const lines = pdfLines(pdf.pages[0]);
    expect(lines.length).to.equal(1 + 3 + 24 + 1 + 1);
    expect(lines[1][0]).to.equal('North (8)');
    const label = pdf.pages[0].texts.find((text) => text.text === 'North (8)');
    expect(label?.font).to.equal('/F2');
    // The sum of the group stands in the amount column, formatted like its cells.
    const sums = pdf.pages[0].texts.filter((text) => text.font === '/F2' && /€/.test(text.text));
    expect(sums.length).to.equal(4);
    // The rows of a group are indented under it.
    const row = pdf.pages[0].texts.find((text) => text.text === 'o0') as { x: number };
    expect(row.x).to.be.greaterThan((label as { x: number }).x);
    expect(lines[lines.length - 2][0]).to.equal('Total (24)');
    const paged = await readPdf(await grid.exportPdf({ groupRows: true, groupPageBreaks: true }));
    expect(paged.pages.length).to.equal(3);
    expect(paged.pages.map((page) => pdfLines(page)[1][0])).to.deep.equal([
      'North (8)',
      'South (8)',
      'West (8)',
    ]);
  });

  it('exports the selected ranges, each as its own table', async () => {
    const grid = await mount({ columns, data: orders(30), rowId: 'id', locale: 'en-US' });
    grid.ranges = [
      { startRow: 2, endRow: 4, startColumn: 'customer', endColumn: 'amount' },
      { startRow: 10, endRow: 11, startColumn: 'id', endColumn: 'id' },
    ];
    const pdf = await readPdf(await grid.exportPdf({ scope: 'range' }));
    expect(pdf.pages.length).to.equal(2);
    expect(pdfLines(pdf.pages[0])).to.deep.equal([
      ['Customer', 'Amount'],
      ['Customer 2', '€469.00'],
      ['Customer 3', '€1,703.50'],
      ['Customer 4', '€2,938.00'],
      ['Page 1 of 2'],
    ]);
    expect(pdfLines(pdf.pages[1])).to.deep.equal([['ID'], ['o10'], ['o11'], ['Page 2 of 2']]);
  });

  it('follows sorting, filtering, hidden and moved columns, and column group headers', async () => {
    const grid = await mount({
      columns: [
        { id: 'region', header: 'Region', width: 100 },
        { id: 'id', header: 'ID', width: 80 },
        { id: 'customer', header: 'Customer', width: 160 },
        { id: 'paid', header: 'Paid', type: 'boolean', width: 70, hidden: true },
      ] as AeGridColumn[],
      columnGroups: [{ id: 'who', header: 'Who', children: ['customer', 'region'] }],
      data: orders(30),
      rowId: 'id',
      view: {
        sort: [{ column: 'customer', direction: 'desc' }],
        filters: { region: { kind: 'text', op: 'equals', value: 'West' } },
        columnOrder: ['id', 'customer', 'region', 'paid'],
      },
    });
    expect(grid.rowCount).to.equal(8);
    const pdf = await readPdf(await grid.exportPdf({ groupHeaders: true }));
    const lines = pdfLines(pdf.pages[0]);
    expect(lines[0]).to.deep.equal(['Who']);
    expect(lines[1]).to.deep.equal(['ID', 'Customer', 'Region']);
    expect(lines.length).to.equal(2 + grid.rowCount + 1);
    const top = (grid.getRow(0) as { data: Order }).data;
    expect(lines[2]).to.deep.equal([top.id, top.customer, 'West']);
    // The group header starts where its first column starts.
    const texts = pdf.pages[0].texts;
    expect(texts.find((text) => text.text === 'Who')?.x).to.equal(
      texts.find((text) => text.text === 'Customer')?.x,
    );
  });

  it('is offered in the context menu', async () => {
    const grid = await mount({ columns, data: orders(5), rowId: 'id' });
    const cell = grid.getCellElement(0, 'id') as HTMLElement;
    const rect = cell.getBoundingClientRect();
    cell.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        composed: true,
        cancelable: true,
        button: 2,
        clientX: rect.left + 4,
        clientY: rect.top + 4,
      }),
    );
    await grid.whenIdle();
    const item = (label: string) =>
      [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.querySelector('.menu-label')?.textContent === label,
      ) as HTMLElement;
    item('Export').focus();
    item('Export').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }),
    );
    const saved: string[] = [];
    const capture = (event: MouseEvent) => {
      const link = event.target as HTMLAnchorElement;
      if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
      saved.push(link.download);
      event.preventDefault();
    };
    document.addEventListener('click', capture, true);
    try {
      const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
      item('PDF (current view)').click();
      expect((await done).detail).to.deep.include({ format: 'pdf', rowCount: 5, pageCount: 1 });
    } finally {
      document.removeEventListener('click', capture, true);
    }
    expect(saved).to.deep.equal(['export.pdf']);
  });

  it('takes its words from the message table', async () => {
    const grid = await mount({
      columns,
      data: orders(2),
      rowId: 'id',
      messages: { pdfPage: 'Seite {page} von {pages}', pdfReplaced: '{count} Zeichen ersetzt' },
    });
    grid.data = [{ id: 'x', customer: 'Иван' }];
    await grid.whenIdle();
    const pdf = await readPdf(await grid.exportPdf());
    const lines = pdfLines(pdf.pages[0]);
    expect(lines[lines.length - 1]).to.deep.equal(['Seite 1 von 1']);
    expect(live()).to.equal('4 Zeichen ersetzt');
  });
});
