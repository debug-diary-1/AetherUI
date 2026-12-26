import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount } from './helpers';

/** Files of a (small) archive by name, read from the central directory. */
async function unzip(blob: Blob): Promise<Map<string, string>> {
  const tail = new DataView(await blob.slice(blob.size - 22).arrayBuffer());
  const count = tail.getUint16(10, true);
  const dirSize = tail.getUint32(12, true);
  const dirStart = tail.getUint32(16, true);
  const dir = new DataView(await blob.slice(dirStart, dirStart + dirSize).arrayBuffer());
  const files = new Map<string, string>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    const method = dir.getUint16(p + 10, true);
    const packed = dir.getUint32(p + 20, true);
    const nameLength = dir.getUint16(p + 28, true);
    const offset = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    const start = offset + 30 + nameLength;
    const data = blob.slice(start, start + packed);
    const stream =
      method === 0
        ? data.stream()
        : data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    files.set(name, await new Response(stream as ReadableStream<Uint8Array>).text());
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return files;
}

/** What a spreadsheet makes of the text of a cell: `_xHHHH_` is one character. */
const unescape = (text: string) =>
  text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );

interface SheetCell {
  /** `n` for a number cell, `s` for text, `b` for a boolean. */
  type: string;
  value: string;
}

async function readSheet(grid: AeGrid, options: Parameters<AeGrid['exportXlsx']>[0] = {}) {
  const files = await unzip(await grid.exportXlsx(options));
  const text = files.get('xl/worksheets/sheet1.xml') as string;
  const sheet = new DOMParser().parseFromString(text, 'application/xml');
  expect(sheet.querySelector('parsererror') === null, 'the sheet is well-formed').to.equal(true);
  const cells = new Map<string, SheetCell>();
  for (const c of sheet.querySelectorAll('sheetData > row > c')) {
    const inline = c.querySelector('is > t');
    const t = c.getAttribute('t');
    cells.set(c.getAttribute('r') as string, {
      type: t === 'inlineStr' ? 's' : (t ?? 'n'),
      value: inline
        ? unescape(inline.textContent ?? '')
        : (c.querySelector('v')?.textContent ?? ''),
    });
  }
  const rows = [...sheet.querySelectorAll('sheetData > row')];
  /** Cells of a column from row `from` down: `type:value`. */
  const column = (letter: string, from = 2) =>
    rows.slice(from - 1).map((row) => {
      const cell = cells.get(letter + row.getAttribute('r'));
      return cell ? `${cell.type}:${cell.value}` : '';
    });
  const levels = () => rows.map((row) => Number(row.getAttribute('outlineLevel') ?? 0));
  return { text, sheet, cells, rows, column, levels };
}

describe('ae-grid fixes: XLSX fidelity', () => {
  it('writes a number column with integers on both sides of 2^53 as text in every row', async () => {
    const ids = ['12', '9007199254740993', '1234567890123456789', '7', '-1234567890123456789'];
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number' },
        { id: 'big', type: 'number' },
        { id: 'small', type: 'number' },
        { id: 'amount', type: 'number' },
        { id: 'name' },
      ],
      data: ids.map((id, i) => ({
        id,
        big: BigInt(id),
        small: BigInt(i * 1000),
        amount: i === 2 ? 'n/a' : i + 0.5,
        name: `row ${i}`,
      })),
    });
    const book = await readSheet(grid);
    // No digit is lost and no cell of the column is a number cell.
    expect(book.column('A')).to.deep.equal(ids.map((id) => `s:${id}`));
    expect(book.column('B')).to.deep.equal(ids.map((id) => `s:${id}`));
    // Columns whose values all fit stay number cells; stray text does not change a column.
    expect(book.column('C')).to.deep.equal(['n:0', 'n:1000', 'n:2000', 'n:3000', 'n:4000']);
    expect(book.column('D')).to.deep.equal(['n:0.5', 'n:1.5', 's:n/a', 'n:3.5', 'n:4.5']);

    // A filter that leaves only small ids: what is written decides, not what is stored.
    grid.filters = { id: { kind: 'number', op: 'between', value: 0, valueTo: 100 } };
    await grid.whenIdle();
    const small = await readSheet(grid);
    expect(small.column('A')).to.deep.equal(['n:12', 'n:7']);
    grid.filters = {};
    await grid.whenIdle();

    // The text the grid shows is text everywhere, as before.
    const shown = await readSheet(grid, { values: 'formatted' });
    expect(shown.column('C').every((cell) => cell.startsWith('s:'))).to.equal(true);
  });

  it('keeps one cell type for big-integer columns of columnar data, group rows included', async () => {
    const n = 4000;
    const id = new BigInt64Array(n);
    const low = new BigInt64Array(n);
    const amount = new Float64Array(n);
    const city = Array.from({ length: n }, (_, i) => ['Oslo', 'Rome'][i % 2]);
    const base = BigInt('9007199254740000');
    for (let i = 0; i < n; i++) {
      // Crosses 2^53 (9007199254740992) at i = 992.
      id[i] = base + BigInt(i);
      low[i] = BigInt(i);
      amount[i] = i / 4;
    }
    const grid = await mount({
      columns: [
        { id: 'city' },
        { id: 'id', type: 'number', aggregate: 'sum' },
        { id: 'low', type: 'number', aggregate: 'sum' },
        { id: 'amount', type: 'number', aggregate: 'sum' },
      ],
      data: { rowCount: n, columns: { city, id, low, amount } },
      group: [{ column: 'city' }],
    });
    await grid.whenIdle();
    const book = await readSheet(grid);
    const ids = book.column('B');
    expect(ids.length).to.equal(n);
    expect(ids.filter((cell) => !cell.startsWith('s:')).length).to.equal(0);
    // Grouped order: Oslo holds the even rows.
    expect(ids[0]).to.equal('s:9007199254740000');
    expect(ids[1999]).to.equal(`s:${base + BigInt(3998)}`);
    expect(book.column('C').filter((cell) => !cell.startsWith('n:')).length).to.equal(0);
    expect(book.column('D')[1]).to.equal('n:0.5');

    // With group rows the sums of the id column are beyond 2^53 too: still one type.
    const grouped = await readSheet(grid, { groupRows: true });
    const sums = grouped.column('B');
    let oslo = BigInt(0);
    for (let i = 0; i < n; i += 2) oslo += id[i];
    expect(sums[0]).to.equal(`s:${oslo}`);
    expect(sums.filter((cell) => cell !== '' && !cell.startsWith('s:')).length).to.equal(0);
  });

  it('keeps carriage returns in text and says what cannot be stored', async () => {
    const texts = [
      'line one\r\nline two',
      'old mac\rline',
      '\r',
      'unix\nline',
      'tab\there',
      'nul\u0000gone',
      '_x000D_ is text',
      'trailing\r\n',
    ];
    const grid = await mount({
      columns: [
        { id: 't', header: 'Two\r\nlines' },
        { id: 'n', type: 'number' },
      ],
      data: texts.map((t, n) => ({ t, n })),
    });
    const book = await readSheet(grid);
    // A literal CR would be turned into LF by whatever reads the file.
    expect(book.text.includes('\r')).to.equal(false);
    expect(book.column('A', 1)).to.deep.equal([
      's:Two\r\nlines',
      's:line one\r\nline two',
      's:old mac\rline',
      's:\r',
      's:unix\nline',
      's:tab\there',
      // NUL cannot be stored in a sheet.
      's:nulgone',
      's:_x000D_ is text',
      's:trailing\r\n',
    ]);
    expect(book.sheet.querySelectorAll('t').length).to.equal(10);
    const shown = await readSheet(grid, { values: 'formatted', headers: false });
    expect(shown.cells.get('A1')?.value).to.equal('line one\r\nline two');
  });

  it('writes outline levels for group rows with groupRows: true', async () => {
    const data = Array.from({ length: 24 }, (_, i) => ({
      id: i,
      country: ['NO', 'IT'][i % 2],
      city: [
        ['Oslo', 'Bergen'],
        ['Rome', 'Milan'],
      ][i % 2][(i >> 1) % 2],
      amount: i,
    }));
    const grid = await mount({
      columns: [
        { id: 'country' },
        { id: 'city' },
        { id: 'id', type: 'number' },
        { id: 'amount', type: 'number', aggregate: 'sum' },
      ],
      data,
      rowId: 'id',
      group: [{ column: 'country' }, { column: 'city' }],
      grandTotal: true,
    });
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    const book = await readSheet(grid, { groupRows: true });
    const kinds = Array.from({ length: grid.rowCount }, (_, i) => {
      const info = grid.getRow(i);
      return info?.kind === 'group' ? info.group.level : info?.kind === 'total' ? 0 : 2;
    });
    // Header row, then every displayed row at its depth: countries 0, cities 1, rows 2.
    expect(book.levels()).to.deep.equal([0, ...kinds]);
    expect(kinds.filter((level) => level === 2).length).to.equal(24);
    expect(kinds.slice(0, 3)).to.deep.equal([0, 1, 2]);
    // Group rows stand above their rows.
    expect(book.sheet.querySelector('sheetPr > outlinePr')?.getAttribute('summaryBelow')).to.equal(
      '0',
    );
    expect(book.sheet.querySelector('sheetFormatPr')?.getAttribute('outlineLevelRow')).to.equal(
      '2',
    );
    // Parts in the order the format requires.
    expect([...book.sheet.documentElement.children].map((el) => el.localName)).to.deep.equal([
      'sheetPr',
      'sheetViews',
      'sheetFormatPr',
      'cols',
      'sheetData',
    ]);

    // A collapsed group has no rows under it in the file.
    grid.collapseAll();
    await grid.whenIdle();
    const collapsed = await readSheet(grid, { groupRows: true });
    expect(collapsed.levels()).to.deep.equal([0, 0, 0, 0].slice(0, grid.rowCount + 1));

    // Without group rows the sheet is flat and says nothing about outlines.
    const flat = await readSheet(grid);
    expect(flat.rows.length).to.equal(25);
    expect(flat.levels().every((level) => level === 0)).to.equal(true);
    expect(flat.sheet.querySelector('sheetPr') === null).to.equal(true);
    expect(flat.sheet.querySelector('sheetFormatPr') === null).to.equal(true);
  });

  it('writes tree depth as outline levels, capped at 7', async () => {
    // A chain ten deep, and two more roots with one child each.
    const data: { id: number; parent: number | null; name: string }[] = [];
    for (let i = 0; i < 10; i++)
      data.push({ id: i, parent: i === 0 ? null : i - 1, name: `n${i}` });
    data.push({ id: 20, parent: null, name: 'b' }, { id: 21, parent: 20, name: 'b1' });
    const grid = await mount({
      columns: [{ id: 'name' }, { id: 'id', type: 'number' }],
      data,
      rowId: 'id',
      tree: { parentField: 'parent' },
    });
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(12);
    const book = await readSheet(grid, { groupRows: true });
    expect(book.levels()).to.deep.equal([0, 0, 1, 2, 3, 4, 5, 6, 7, 7, 7, 0, 1]);
    expect(book.sheet.querySelector('sheetFormatPr')?.getAttribute('outlineLevelRow')).to.equal(
      '7',
    );
    expect(book.column('A')).to.deep.equal(data.map((row) => `s:${row.name}`));
  });
});
