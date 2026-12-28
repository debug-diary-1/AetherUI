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
  // A query that compares much and moves little, in a cell without it and in one with it.
  if (i === 110) return `${'a'.repeat(300)}b`;
  if (i === 126) return `${'a'.repeat(200)}b${'a'.repeat(100)}`;
  if (i === 142) return `${'ж'.repeat(300)}я`;
  if (i === 158) return `${'ж'.repeat(200)}я${'ж'.repeat(100)}`;
  // The query's rarest character many times, compared far each time, and the query at the end.
  if (i === 174) return `${'ab'.repeat(300)}aa`;
  if (i === 190) return `${'жя'.repeat(300)}жж`;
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
    ['ababaa', { matchCase: true }],
    ['жяжяжж', {}],
    [`${'a'.repeat(40)}b${'a'.repeat(39)}`, {}],
    [`${'ж'.repeat(40)}я${'ж'.repeat(39)}`, {}],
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
    // The mark a long text is cut with: in what such a cell shows, and in no value.
    ['xxx\u2026', {}],
    ['\u2026', {}],
    ['Ж\u2026', { matchCase: true }],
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

/**
 * Find over buffered text rules rows out by the bytes of the rarest unit of the query and
 * compares the others by moving through a cell in steps: both must find what the plain search
 * finds whatever the text and the query. Texts and queries of few different characters, made
 * from a seed, so that queries begin again inside themselves, lie at the ends of cells, and
 * are in most cells or in none.
 */
describe('find over buffered text, texts and queries of few characters', () => {
  const COUNT = 50_000;
  let seed = 20240611;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % below;
  };
  const NARROW = ['a', 'b', 'A', ' ', '.', 'ab', 'é'];
  // With a character of two units, one that folds to another (U+10400 and U+10428), and
  // halves of pairs.
  const WIDE = [
    'ж',
    'я',
    'Ж',
    ' ',
    'a',
    'жя',
    '€',
    '😀',
    '\u{10400}',
    '\u{10428}',
    '\ud83d',
    '\ude00',
  ];
  const rows: string[] = [];
  for (let i = 0; i < COUNT; i++) {
    const letters = random(3) === 0 ? WIDE : NARROW;
    let text = '';
    for (let k = random(25); k > 0; k--) text += letters[random(letters.length)];
    rows.push(text);
  }
  const queries: Array<[string, { matchCase?: boolean; wholeCell?: boolean }]> = [];
  for (let k = 0; k < 60; k++) {
    const row = rows[random(COUNT)];
    const length = 1 + random(8);
    let query = row.slice(random(Math.max(1, row.length - length)), row.length).slice(0, length);
    if (query === '') query = 'ab';
    if (random(4) === 0) query = query.toUpperCase();
    if (random(5) === 0) query += NARROW[random(NARROW.length)];
    if (random(6) === 0) query = WIDE[7 + random(5)] + query.slice(0, random(3));
    if (random(9) === 0) query = query.slice(0, random(3)) + WIDE[7 + random(5)];
    queries.push([query, { matchCase: random(3) === 0, wholeCell: random(6) === 0 }]);
  }

  let grid: AeGrid;
  before(async function () {
    this.timeout(60000);
    grid = document.createElement('ae-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Test grid');
    grid.style.cssText = 'width:600px;height:300px';
    document.body.append(grid);
    // The last row is one character that no other row has, and the row before it is longer
    // by one character from column to column: wherever the buffers of a column end, in some
    // column that character is among the last bytes, which fill no word of four.
    rows[COUNT - 1] = 'Q';
    const columns: AeGridColumn[] = [
      { id: 't', width: 100 },
      { id: 'same', type: 'text', formula: 'CONCAT([t], "")', width: 100 },
    ];
    const data: Record<string, string[]> = { t: rows };
    for (let k = 0; k < 4; k++) {
      const pad: string[] = Array.from({ length: COUNT }, () => '');
      pad[COUNT - 2] = 'z'.repeat(k);
      data[`pad${k}`] = pad;
      columns.push({ id: `pad${k}`, width: 40 });
      columns.push({ id: `end${k}`, type: 'text', formula: `CONCAT([t], [pad${k}])`, width: 60 });
    }
    grid.columns = columns;
    grid.data = { columns: data, rowCount: COUNT } as never;
    await grid.whenIdle();
  });
  after(() => grid.remove());

  it('finds what find over the same text as data finds', async function () {
    this.timeout(240000);
    const wrong: string[] = [];
    let some = 0;
    for (const [query, options] of queries) {
      const calculated = await found(grid, query, ['same'], options);
      const plain = await found(grid, query, ['t'], options);
      if (plain.matchCount > 0 && !plain.capped) some++;
      if (calculated.matchCount !== plain.matchCount || calculated.capped !== plain.capped) {
        wrong.push(
          `${JSON.stringify(query)} ${JSON.stringify(options)}: ${calculated.matchCount} and ${plain.matchCount}`,
        );
      }
    }
    expect(wrong).to.deep.equal([]);
    // The queries are not all in every cell or in none.
    expect(some).to.be.greaterThan(20);
  });

  it('steps through the matches as over the same text as data', async function () {
    this.timeout(120000);
    // The rows of the first matches forwards, then backwards from the first.
    const steps = async (query: string, column: string, options: object) => {
      const done = new Promise<void>((resolve) => {
        const on = (event: Event) => {
          const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
          if (detail.query !== query || detail.searching) return;
          grid.removeEventListener('ae-grid-find', on);
          resolve();
        };
        grid.addEventListener('ae-grid-find', on);
      });
      grid.focusCell(0, column);
      grid.find = { query, columns: [column], ...options };
      await done;
      const rows: Array<number | undefined> = [];
      for (let k = 0; k < 4; k++) {
        grid.findNext();
        rows.push(grid.activeCell?.rowIndex);
      }
      for (let k = 0; k < 6; k++) {
        grid.findPrevious();
        rows.push(grid.activeCell?.rowIndex);
      }
      grid.find = null;
      return rows;
    };
    const wrong: string[] = [];
    let moved = 0;
    for (const [query, options] of queries.slice(0, 24)) {
      const calculated = await steps(query, 'same', options);
      const plain = await steps(query, 't', options);
      if (new Set(plain).size > 2) moved++;
      if (JSON.stringify(calculated) !== JSON.stringify(plain)) {
        wrong.push(`${JSON.stringify(query)}: ${calculated.join(',')} and ${plain.join(',')}`);
      }
    }
    expect(wrong).to.deep.equal([]);
    expect(moved).to.be.greaterThan(8);
  });

  it('finds a character in the last bytes of a column', async () => {
    const ends = ['end0', 'end1', 'end2', 'end3'];
    expect((await found(grid, 'Q', ends, { matchCase: true })).matchCount).to.equal(4);
    expect((await found(grid, 'q', ends)).matchCount).to.equal(4);
  });
});

describe('find over buffered text, queries of the commonest characters', () => {
  const COUNT = 50_000;
  const WORDS =
    'the of and to in is that it was for on are as with at be this from have or one'.split(' ');
  const OTHER = 'на не что он как это по но из у за от то все так его к да ты бы'.split(' ');
  let seed = 99;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % below;
  };
  const sentence = (words: string[], between: string) => {
    const parts: string[] = [];
    for (let k = 8 + random(8); k > 0; k--) parts.push(words[random(words.length)]);
    return parts.join(between);
  };
  const narrow: string[] = [];
  const marked: string[] = [];
  const wide: string[] = [];
  for (let i = 0; i < COUNT; i++) {
    narrow.push(sentence(WORDS, ' '));
    // Words set apart by a control of the upper half, which some encodings give a character.
    marked.push(sentence(WORDS, '\u0085'));
    wide.push(sentence(OTHER, ' '));
  }
  // What only the end of one cell has, and what the end of a cell and the start of the next
  // have between them, which is in no cell.
  narrow[20000] += ' att';
  narrow[30000] += ' tha';
  narrow[30001] = `ath ${narrow[30001]}`;
  // A character of two units and halves of one, where the units before them are even and odd
  // in number.
  wide[100] = `😀${wide[100]}`;
  wide[200] = `а😀${wide[200]}`;
  wide[300] += ' \ud83d';
  wide[301] += '  \ud83d';
  wide[400] = `\ude00 ${wide[400]}`;
  wide[401] = `я\ude00 ${wide[401]}`;
  wide[500] += '\u{10428}';
  wide[501] += '\u{10429}';
  wide[502] += '\u{10400} \u{10429}';
  // A pair with a space on either side, and half a pair before a pair.
  wide[600] = `😀 ${wide[600]}`;
  wide[601] += ' 😀';
  wide[602] += ' \ud83d\ud83d\ude00';
  // Many first halves, which a query of a hundred is compared with at length: after the last
  // of them a second half in one cell, and nothing in the other.
  const halves = `${`${'\ud83d'.repeat(99)}я`.repeat(5)}${'\ud83d'.repeat(100)}`;
  wide[700] = `${halves}\ude00`;
  wide[701] = halves;
  // Forms of letters that are far from the letter and its capital: a long s, the signs for
  // kelvin and ohm.
  wide[900] = 'жяжя \u017f \u212a \u2126 ж';
  // A text cut for display in the middle of a pair: the cell shows the first half alone.
  wide[800] = `${'я'.repeat(1999)}😀`;
  wide[801] = `${'я'.repeat(1998)}😀`;

  let grid: AeGrid;
  before(async function () {
    this.timeout(60000);
    grid = document.createElement('ae-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Test grid');
    grid.style.cssText = 'width:600px;height:300px';
    document.body.append(grid);
    grid.columns = [
      { id: 'n', width: 100 },
      { id: 'm', width: 100 },
      { id: 'w', width: 100 },
      { id: 'cn', type: 'text', formula: 'CONCAT([n], "")', width: 100 },
      { id: 'cm', type: 'text', formula: 'CONCAT([m], "")', width: 100 },
      { id: 'cw', type: 'text', formula: 'CONCAT([w], "")', width: 100 },
    ];
    grid.data = { columns: { n: narrow, m: marked, w: wide }, rowCount: COUNT } as never;
    await grid.whenIdle();
  });
  after(() => grid.remove());

  const same = async (
    queries: Array<[string, number | null]>,
    plain: string,
    calculated: string,
    options: { matchCase?: boolean } = {},
  ) => {
    const wrong: string[] = [];
    for (const [query, count] of queries) {
      const one = await found(grid, query, [calculated], options);
      const other = await found(grid, query, [plain], options);
      if (
        one.matchCount !== other.matchCount ||
        one.capped !== other.capped ||
        (count !== null && other.matchCount !== count)
      ) {
        wrong.push(`${JSON.stringify(query)}: ${one.matchCount} and ${other.matchCount}`);
      }
    }
    expect(wrong).to.deep.equal([]);
  };

  it('finds short queries of common letters as over the same text as data', async function () {
    this.timeout(120000);
    const queries: Array<[string, number | null]> = [
      // At the end of one cell only; across two cells, so in none.
      ['att', 1],
      ['ATT', 1],
      ['thaath', 0],
      ['e  t', 0],
      ['tt t', 0],
      ['eee', 0],
      ['the the the', null],
      ['at at', null],
      ['to is', null],
      [' a', null],
    ];
    await same(queries, 'n', 'cn');
    await same(
      queries.filter(([query]) => query !== 'ATT'),
      'n',
      'cn',
      { matchCase: true },
    );
  });

  it('finds a control of the upper half between common letters', async function () {
    this.timeout(120000);
    const queries: Array<[string, number | null]> = [
      ['e\u0085t', null],
      ['\u0085at\u0085at\u0085', null],
      ['t\u0085\u0085', 0],
      // What the control is in an encoding of one byte a character.
      ['e\u2026t', 0],
    ];
    await same(queries, 'm', 'cm');
    await same(queries, 'm', 'cm', { matchCase: true });
    expect((await found(grid, 'e\u0085t', ['cm'])).matchCount).to.be.greaterThan(100);
  });

  it('finds a letter by a form of it that is far from it, among letters of two bytes', async function () {
    this.timeout(60000);
    await same(
      [
        ['s', 1],
        ['S', 1],
        [' s ', 1],
        ['k', 1],
        ['ω', 1],
        ['\u017f \u212a', 1],
        ['ss', 0],
      ],
      'w',
      'cw',
    );
  });

  it('steps through cells with a character of two units, and with half of one, as over data', async function () {
    this.timeout(60000);
    const steps = async (query: string, column: string) => {
      const done = new Promise<void>((resolve) => {
        const on = (event: Event) => {
          const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
          if (detail.query !== query || detail.searching) return;
          grid.removeEventListener('ae-grid-find', on);
          resolve();
        };
        grid.addEventListener('ae-grid-find', on);
      });
      grid.focusCell(0, column);
      grid.find = { query, columns: [column] };
      await done;
      const rows: Array<number | undefined> = [];
      for (let k = 0; k < 7; k++) {
        grid.findNext();
        rows.push(grid.activeCell?.rowIndex);
      }
      for (let k = 0; k < 3; k++) {
        grid.findPrevious();
        rows.push(grid.activeCell?.rowIndex);
      }
      grid.find = null;
      return rows;
    };
    expect(await steps('😀', 'cw')).to.deep.equal([
      100, 200, 600, 601, 602, 700, 801, 700, 602, 601,
    ]);
    expect(await steps('😀', 'w')).to.deep.equal(await steps('😀', 'cw'));
    expect(await steps('\ud83d', 'cw')).to.deep.equal([
      300, 301, 602, 700, 701, 800, 300, 800, 701, 700,
    ]);
    expect(await steps('\ud83d', 'w')).to.deep.equal(await steps('\ud83d', 'cw'));
  });

  it('finds characters of two units and halves of them among letters of two bytes', async function () {
    this.timeout(120000);
    const queries: Array<[string, number | null]> = [
      ['😀', 7],
      ['а😀', 1],
      ['\ud83d', 6],
      ['я\ud83d', 3],
      ['яя\ud83d\u2026', 1],
      [' \ud83d', 3],
      ['\ude00', 2],
      ['\ude00 ', 2],
      ['я\ude00', 1],
      ['\ud83d\ude01', 0],
      // Another pair with the same first half, and one with the same second.
      ['🙈', 0],
      ['\ud83c\ude00', 0],
      ['\ud83d'.repeat(100), 1],
      ['\ud83d\ud83d\ud83d', 2],
    ];
    // The capital of the letter a cell ends with, both of two units.
    await same(queries, 'w', 'cw');
    await same(
      [
        ['\u{10400}', 2],
        // The next letter, of the same first half; both; one with half of the other.
        ['\u{10401}', 2],
        ['\u{10429}', 2],
        ['\u{10400}\u{10401}', 0],
        ['\u{10428} \u{10401}', 1],
        ['\u{10400}\udc29', 0],
        ['\u{1e900}', 0],
      ],
      'w',
      'cw',
    );
    // Case counting, half a pair is found in a pair as well.
    await same(
      queries.slice(0, 14).map(([query]) => [query, null]),
      'w',
      'cw',
      { matchCase: true },
    );
  });
});
