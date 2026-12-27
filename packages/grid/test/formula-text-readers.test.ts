import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFindEventDetail } from '../src/index';
import './helpers';

/**
 * Readers that go through calculated text kept in buffers without making a text of every cell
 * (find rules out spans of rows at once, a CSV export copies bytes): what they find and write
 * must be what they find and write for the same text in a column of the data, cell for cell
 * and byte for byte. So every case here asks the same thing twice, of the calculated columns
 * and of data columns that hold the text those must show, and compares.
 */

const ROWS = 60_000;

/** Text with everything a reader treats specially, in turns. */
function textOf(i: number): string {
  // Longer than a cell shows: what is cut off is not found, and is written to a file.
  // A run of rows that begin with a byte order mark, which a decoder of text may drop.
  if (i >= 1000 && i < 1400) return `\ufeffЖ ${i}`;
  if (i >= 1400 && i < 1800) return `\ufeffz ${i}`;
  if (i === 30) return `${'x'.repeat(2100)} tailneedle`;
  // Queries that begin again inside themselves, narrow and wide.
  if (i === 78) return 'aaaab abab ababac';
  if (i === 94) return 'жжжжя жяжя жяжяжю';
  if (i === 62) return `${MANY} tail`;
  if (i === 46) return `${'Ж'.repeat(2100)} tailneedle`;
  switch (i % 16) {
    case 0:
      return `plain ${i}`;
    case 1:
      return `caf\u00e9 \u0080\u0085\u009f\u00ff ${i}`;
    case 2:
      // Stored wide.
      switch ((i >> 4) % 4) {
        case 0:
          // A pair, half a pair, quotes and the delimiters.
          return `Привет 😀 "${i}" \ude00 €;,`;
        case 1:
          // A space at the end; letters whose low bytes are those of a quote and a comma.
          return `ТЬ ${i} `;
        case 2:
          // Spaces in front of what starts a formula, and of what does not.
          return i % 3 === 0 ? `  =Жук${i}` : `  Жук;,\t${i}`;
        default:
          // A full-width equals sign.
          return `\uff1d${i}`;
      }
    case 3:
      return `say "hi", ${i}`;
    case 4:
      return ` leading ${i}`;
    case 5:
      return '';
    case 6:
      return `trailing ${i} `;
    case 7:
      return `=SUM(${i})`;
    case 8:
      return `  +${i}`;
    case 9:
      return `-${i};a\tb`;
    case 10:
      return `@two\nlines ${i}`;
    case 11:
      return `\u00e9=${i}`;
    case 12:
      // Ends with half a pair, and the next row begins with the other half.
      return `😀 ${i} \ud83d`;
    case 13:
      return `\ude00\u00a0=${i}`;
    case 14:
      return `needle ${i % 97}`;
    default:
      return `Needle\r${i}`;
  }
}
const fails = (i: number) => i % 500 === 3;

/** A hundred different letters. */
let MANY = '';
for (let k = 0; k < 100; k++) MANY += String.fromCharCode(0x4e00 + k);

const columns: AeGridColumn[] = [
  { id: 'd', type: 'number', width: 50 },
  { id: 'x', width: 60 },
  // The data, and what the calculated columns must show of it.
  { id: 't', width: 100, editable: true },
  { id: 'u', width: 100, editable: true },
  { id: 'up', width: 100, editable: true },
  { id: 'lo', width: 100, editable: true },
  { id: 'same', type: 'text', formula: 'CONCAT([t], "")', width: 100 },
  { id: 'ratio', type: 'text', formula: 'CONCAT([t], "/", 1 / [d])', width: 100 },
  { id: 'upper', type: 'text', formula: 'UPPER([t])', width: 100 },
  { id: 'lower', type: 'text', formula: 'LOWER([t])', width: 100 },
  // With a renderer: a file gets the value, find reads what the cell shows.
  { id: 'tb', field: 't', width: 100, cell: { kind: 'badge' } },
  { id: 'tl', field: 't', width: 100, cell: { kind: 'link' } },
  { id: 'badge', type: 'text', formula: 'CONCAT([t], "")', width: 100, cell: { kind: 'badge' } },
  { id: 'link', type: 'text', formula: 'CONCAT([t], "")', width: 100, cell: { kind: 'link' } },
];
const CALCULATED = ['same', 'ratio', 'upper', 'lower', 'badge', 'link'];
const DATA = ['t', 'u', 'up', 'lo', 'tb', 'tl'];

const ratioOf = (text: string, failed: boolean) => (failed ? '#DIV/0!' : `${text}/1`);

function data() {
  const t: string[] = [];
  const u: string[] = [];
  const up: string[] = [];
  const lo: string[] = [];
  const x: string[] = [];
  const d = new Float64Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    const text = textOf(i);
    x.push(`row, ${i}`);
    t.push(text);
    u.push(ratioOf(text, fails(i)));
    up.push(text.toUpperCase());
    lo.push(text.toLowerCase());
    d[i] = fails(i) ? 0 : 1;
  }
  return { columns: { d, x, t, u, up, lo }, rowCount: ROWS };
}

/** The matches of a query in some columns, when the search is done. */
function found(
  grid: AeGrid,
  query: string,
  ids: string[],
  options: { matchCase?: boolean; wholeCell?: boolean } = {},
): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const on = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.query !== query || detail.searching) return;
      grid.removeEventListener('ae-grid-find', on);
      grid.find = null;
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', on);
    grid.find = { query, columns: ids, ...options };
  });
}

async function bytes(grid: AeGrid, ids: string[], options: object): Promise<Uint8Array> {
  const blob = await grid.exportCsv({ columns: ids, headers: false, ...options });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Where two files differ first, with what stands there, or null. */
function difference(a: Uint8Array, b: Uint8Array): string | null {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) {
      const show = (file: Uint8Array) =>
        JSON.stringify(new TextDecoder().decode(file.subarray(Math.max(0, i - 30), i + 30)));
      return `at byte ${i}: ${show(a)} and ${show(b)}`;
    }
  }
  return a.length === b.length ? null : `${a.length} and ${b.length} bytes`;
}

describe('readers of calculated text kept in buffers', () => {
  let grid: AeGrid;
  before(async function () {
    this.timeout(60000);
    // One grid for all the tests: a fixture is removed after the test that made it.
    grid = document.createElement('ae-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Test grid');
    grid.style.cssText = 'width:1300px;height:400px';
    document.body.append(grid);
    grid.columns = columns;
    grid.data = data() as never;
    await grid.whenIdle();
  });
  after(() => grid.remove());

  const QUERIES: Array<[string, { matchCase?: boolean; wholeCell?: boolean }]> = [
    ['needle', {}],
    ['needle', { matchCase: true }],
    ['NEEDLE 5', {}],
    ['needle 5', { wholeCell: true }],
    ['Needle 5', { wholeCell: true, matchCase: true }],
    ['#div/0!', {}],
    ['#DIV/0!', { wholeCell: true }],
    ['/1', {}],
    ['привет', {}],
    ['"2"', {}],
    ['ть 18 ', { wholeCell: true }],
    ['€;', { matchCase: true }],
    ['\u0085\u009f', {}],
    ['"hi", 59', {}],
    ['is nowhere', {}],
    ['AAAB', {}],
    ['ababac', { matchCase: true }],
    ['жжжя', {}],
    ['ЖЯЖЯЖЮ', {}],
    ['\ufeffж 1399', { wholeCell: true }],
    ['\ufeffz 14', {}],
    // More different characters than are compared as code units.
    [`${MANY} tail`, {}],
    [MANY.slice(3, 80), { matchCase: true }],
    ['tailneedle', {}],
    ['xxxx', { matchCase: true }],
    ['writ', {}],
    ['😀 5999', {}],
    ['\ud83d', {}],
    ['\ude00', {}],
    ['', {}],
  ];

  async function sameCounts(): Promise<void> {
    const wrong: string[] = [];
    for (const [query, options] of QUERIES) {
      if (query === '') continue;
      const calculated = await found(grid, query, CALCULATED, options);
      const plain = await found(grid, query, DATA, options);
      const name = `${JSON.stringify(query)} ${JSON.stringify(options)}`;
      if (calculated.matchCount !== plain.matchCount || calculated.capped !== plain.capped) {
        wrong.push(`${name}: ${calculated.matchCount} and ${plain.matchCount}`);
      }
    }
    expect(wrong).to.deep.equal([]);
  }

  it('finds in them what it finds in the same text of data columns', async function () {
    this.timeout(120000);
    await sameCounts();
    // The counts are of something: one that is known.
    const some = await found(grid, 'needle 5', CALCULATED.slice(0, 4), { wholeCell: true });
    let expected = 0;
    for (let i = 0; i < ROWS; i++) {
      const text = textOf(i);
      for (const shown of [text, ratioOf(text, fails(i)), text.toUpperCase(), text.toLowerCase()]) {
        if (shown.toLowerCase() === 'needle 5') expected++;
      }
    }
    expect(some.matchCount).to.equal(expected);
    expect(expected).to.be.greaterThan(100);
  });

  it('writes them to a CSV file as it writes the same text of data columns', async function () {
    this.timeout(120000);
    const wrong: string[] = [];
    for (const options of [
      {},
      { guardFormulas: false },
      { delimiter: ';' },
      { delimiter: '\t', guardFormulas: false },
      { bom: true },
      { values: 'raw' },
    ]) {
      for (const [calculated, plain] of [
        [CALCULATED, DATA],
        // After columns that are written as text.
        [
          ['d', 'x', ...CALCULATED],
          ['d', 'x', ...DATA],
        ],
      ]) {
        const differs = difference(
          await bytes(grid, calculated, options),
          await bytes(grid, plain, options),
        );
        if (differs)
          wrong.push(`${JSON.stringify(options)}, ${calculated.length} columns: ${differs}`);
      }
    }
    expect(wrong).to.deep.equal([]);
    const size = (await bytes(grid, CALCULATED, {})).length;
    expect(size).to.be.greaterThan(ROWS * 40);
  });

  it('does both for cells that were written since and for rows that came into error', async function () {
    this.timeout(120000);
    const edits: Array<{ rowId: number; columnId: string; value: unknown }> = [];
    const write = (row: number, text: string, failed: boolean) => {
      edits.push(
        { rowId: row, columnId: 't', value: text },
        { rowId: row, columnId: 'u', value: ratioOf(text, failed) },
        { rowId: row, columnId: 'up', value: text.toUpperCase() },
        { rowId: row, columnId: 'lo', value: text.toLowerCase() },
      );
    };
    // (No longer than the longest text of the data: a longer one computes the columns again.)
    write(0, 'writ needle 5', false);
    write(14, 'writ "x", =1', false);
    write(300, '=writ', false);
    // Into error, and out of it.
    edits.push(
      { rowId: 310, columnId: 'd', value: 0 },
      { rowId: 310, columnId: 'u', value: '#DIV/0!' },
    );
    edits.push(
      { rowId: 503, columnId: 'd', value: 1 },
      { rowId: 503, columnId: 'u', value: `${textOf(503)}/1` },
    );
    write(301, '', false);
    write(59_999, 'needle 5', false);
    // A row at a time: a few written cells are kept beside the buffers, many compute the
    // columns again.
    for (let k = 0; k < edits.length; k += 2) {
      expect(grid.applyEdits(edits.slice(k, k + 2)).applied).to.equal(2);
    }
    await grid.whenIdle();
    expect(grid.getCellElement(0, 'upper')?.textContent).to.equal('WRIT NEEDLE 5');
    await sameCounts();
    expect((await found(grid, 'writ', CALCULATED.slice(0, 4))).matchCount).to.equal(12);
    for (const options of [{}, { guardFormulas: false }]) {
      expect(
        difference(await bytes(grid, CALCULATED, options), await bytes(grid, DATA, options)),
      ).to.equal(null);
    }
  });

  it('sorts by them as by the data when more cells were written than a stretch has rows', async function () {
    this.timeout(240000);
    // Cells written empty: they stay beside the buffers however many they are, and go to the
    // Worker with the buffers when the column's keys are wanted there.
    for (let from = 20_000; from < 30_000; from += 100) {
      const edits: Array<{ rowId: number; columnId: string; value: unknown }> = [];
      for (let row = from; row < from + 100; row++) {
        edits.push(
          { rowId: row, columnId: 't', value: '' },
          { rowId: row, columnId: 'u', value: ratioOf('', fails(row)) },
          { rowId: row, columnId: 'up', value: '' },
          { rowId: row, columnId: 'lo', value: '' },
        );
      }
      // (Cells that were empty already are not written.)
      grid.applyEdits(edits);
    }
    await grid.whenIdle();
    expect(grid.getCellElement(0, 'x')?.textContent).to.equal('row, 0');
    const order = async (column: string, direction: 'asc' | 'desc') => {
      grid.sort = [{ column, direction }];
      await grid.whenIdle();
      return bytes(grid, ['x'], {});
    };
    for (const [calculated, plain] of [
      ['upper', 'up'],
      ['ratio', 'u'],
    ]) {
      for (const direction of ['asc', 'desc'] as const) {
        expect(
          difference(await order(calculated, direction), await order(plain, direction)),
          `${calculated} ${direction}`,
        ).to.equal(null);
      }
    }
    grid.sort = [];
    await grid.whenIdle();
    await sameCounts();
  });
});
