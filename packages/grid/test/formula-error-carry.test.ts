import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridColumn,
  AeGridFindEventDetail,
  AeGridStatusEventDetail,
} from '../src/index';
import { pdfLines, readPdf, unzipText } from './files';
import { mount, nextEvent, root } from './helpers';

/**
 * An error in a cell of a calculated column is carried into every calculated column that reads
 * that cell: the reader shows `#REF!` in that row, whatever the kind of the error it read, the
 * types of the two columns and the length of the chain, on the page and in the Worker, and
 * everything that reads calculated values sees the reader's cell as the error cell it is.
 */

const list = <T>(n: number, item: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => item(i));
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const shown = (grid: AeGrid, row: number, column: string) =>
  grid.getCellElement(row, column)?.textContent ?? null;
const issues = (grid: AeGrid) =>
  grid.formulaIssues.map((issue) => `${issue.columnId}: ${issue.code}`);

/** What the reader of a cell in error shows. */
const CARRIED = '#REF!';

/** The raw values of columns, one array per row, read through a CSV export of the view. */
async function exported(grid: AeGrid, ids: string[]): Promise<string[][]> {
  const blob = await grid.exportCsv({
    columns: ids,
    headers: false,
    delimiter: '\t',
    guardFormulas: false,
  });
  const text = await blob.text();
  return text
    .split('\r\n')
    .slice(0, -1)
    .map((line) =>
      line
        .split('\t')
        // A field that starts or ends with a space is quoted.
        .map((field) => (/^".*"$/.test(field) ? field.slice(1, -1).replace(/""/g, '"') : field)),
    );
}

/** One column of an export, as a list. */
const column = async (grid: AeGrid, id: string) =>
  (await exported(grid, [id])).map((row) => row[0]);

/** Ids of the displayed rows. */
function rowIds(grid: AeGrid, from = 0, to = grid.rowCount): unknown[] {
  const out: unknown[] = [];
  for (let i = from; i < Math.min(to, grid.rowCount); i++) out.push(grid.getRow(i)?.rowId);
  return out;
}

async function sheetOf(blob: Blob): Promise<string> {
  const files = await unzipText(blob);
  for (const [name, text] of files) if (name.includes('sheet1')) return text;
  throw new Error('the workbook has no sheet');
}

interface Row {
  id: string;
  n: number;
  d: number | null;
  t: string;
  big: number;
  long: string;
  when: string;
  mark: string;
}

const LONG = 'x'.repeat(20_000);

/**
 * Six rows, each with another way to fail: row 1 divides by zero, row 2 has text where a number
 * is needed, row 3 a product that is not finite, row 4 a text that is too long once it is
 * joined to itself. Rows 0 and 5 are fine. `mark` holds text that looks like a marker.
 */
const rows = (): Row[] => [
  { id: 'r0', n: 8, d: 2, t: '3', big: 2, long: 'ab', when: '2024-03-05', mark: 'plain' },
  { id: 'r1', n: 9, d: 0, t: '4', big: 3, long: 'cd', when: '2024-03-06', mark: '#DIV/0!' },
  { id: 'r2', n: 1, d: 1, t: 'abc', big: 4, long: 'ef', when: '2024-03-07', mark: '#VALUE!' },
  { id: 'r3', n: 3, d: 3, t: '5', big: 1e200, long: 'gh', when: '2024-03-08', mark: '#REF!' },
  { id: 'r4', n: 4, d: 4, t: '6', big: 5, long: LONG, when: '2024-03-09', mark: '#NUM!' },
  { id: 'r5', n: 10, d: 5, t: '7', big: 6, long: 'ij', when: '2024-03-10', mark: '#ERROR' },
];

const base: AeGridColumn[] = [
  { id: 'id', width: 60 },
  { id: 'n', type: 'number', width: 60, editable: true },
  { id: 'd', type: 'number', width: 60, editable: true },
  { id: 't', width: 60, editable: true },
  { id: 'big', type: 'number', width: 60 },
  { id: 'long', width: 60 },
  { id: 'when', type: 'date', width: 100 },
  { id: 'mark', width: 80 },
];

/**
 * The sources: a calculated column of every type and with every kind of error a row can have,
 * with the rows in which it fails and the marker it shows there.
 */
const SOURCES: Array<{
  id: string;
  type: AeGridColumn['type'];
  formula: string;
  fails: Record<number, string>;
}> = [
  // Division by zero, in a number column.
  { id: 'ratio', type: 'number', formula: '[n] / [d]', fails: { 1: '#DIV/0!' } },
  // A value of the wrong kind.
  { id: 'twice', type: 'number', formula: '[t] * 2', fails: { 2: '#VALUE!' } },
  // A number that is not finite.
  { id: 'huge', type: 'number', formula: '[big] * [big] * [big]', fails: { 3: '#NUM!' } },
  // The same errors in a text column.
  { id: 'label', type: 'text', formula: 'CONCAT("q", [n] / [d])', fails: { 1: '#DIV/0!' } },
  { id: 'named', type: 'text', formula: 'CONCAT([t] * 2, " units")', fails: { 2: '#VALUE!' } },
  // A text over the length a cell holds.
  { id: 'joined', type: 'text', formula: 'CONCAT([long], [long])', fails: { 4: '#VALUE!' } },
  // In a date column and in a boolean column.
  { id: 'later', type: 'date', formula: '[when] + [n] / [d]', fails: { 1: '#DIV/0!' } },
  { id: 'more', type: 'boolean', formula: '[n] / [d] > 1', fails: { 1: '#DIV/0!' } },
];

/**
 * The readers of a source `[s]`: one of every type, and the functions that look at blanks,
 * which an error is not.
 */
const readers = (s: string): AeGridColumn[] => [
  { id: `${s}:number`, type: 'number', formula: `LEN([${s}]) + 1` },
  { id: `${s}:text`, type: 'text', formula: `CONCAT("<", [${s}], ">")` },
  { id: `${s}:boolean`, type: 'boolean', formula: `ISBLANK([${s}])` },
  { id: `${s}:date`, type: 'date', formula: `IF(ISBLANK([${s}]), [when], [when])` },
  { id: `${s}:else`, type: 'text', formula: `COALESCE([${s}], "none")` },
  { id: `${s}:least`, type: 'number', formula: `MIN(LEN([${s}]), 5)` },
  { id: `${s}:same`, type: 'boolean', formula: `[${s}] = [${s}]` },
];

describe('an error in a calculated cell is carried into the cells that read it', () => {
  describe('every kind of error, source and reader', () => {
    for (const source of SOURCES) {
      it(`a ${source.type} column that shows ${Object.values(source.fails)[0]} in a row is an error to every reader of that row`, async () => {
        const read = readers(source.id);
        const grid = await mount(
          { columns: [...base, { ...source }, ...read], data: rows(), rowId: 'id' },
          { width: 1600, height: 400 },
        );
        expect(issues(grid)).to.deep.equal([]);
        const ids = read.map((col) => col.id);
        const values = await exported(grid, [source.id, ...ids]);
        for (let row = 0; row < 6; row++) {
          const marker = source.fails[row];
          if (marker) {
            // The source shows its own error, every reader the error of a reader.
            expect(values[row], `row ${row}`).to.deep.equal([marker, ...ids.map(() => CARRIED)]);
          } else {
            for (const value of values[row]) expect(value, `row ${row}`).not.to.match(/^#/);
            // What the readers make of a value, for one of them. (A date is a number of
            // milliseconds to a formula, and a date in the file.)
            if (source.type !== 'date') expect(values[row][2]).to.equal(`<${values[row][0]}>`);
          }
        }
        // In the cells too, with a description that says why.
        const failing = Number(Object.keys(source.fails)[0]);
        const cell = grid.getCellElement(failing, ids[0]) as HTMLElement;
        expect(cell.textContent).to.equal(CARRIED);
        expect(cell.hasAttribute('data-formula-error')).to.equal(true);
        expect(cell.getAttribute('aria-description')).to.equal(
          'A cell this formula reads holds an error',
        );
        expect(shown(grid, 0, ids[0])).not.to.equal(CARRIED);
      });
    }

    it('carries the error through a chain of columns, of any types', async () => {
      const grid = await mount({
        columns: [
          ...base,
          { id: 'a', type: 'number', formula: '[n] / [d]' },
          { id: 'b', type: 'text', formula: 'CONCAT("b", [a])' },
          { id: 'c', type: 'number', formula: 'LEN([b]) * 2' },
          { id: 'e', type: 'boolean', formula: '[c] > 0' },
          { id: 'f', type: 'text', formula: 'IF([e], "yes", "no")' },
        ],
        data: rows(),
        rowId: 'id',
      });
      expect(await exported(grid, ['a', 'b', 'c', 'e', 'f'])).to.deep.equal([
        ['4', 'b4', '4', 'true', 'yes'],
        ['#DIV/0!', CARRIED, CARRIED, CARRIED, CARRIED],
        ['1', 'b1', '4', 'true', 'yes'],
        ['1', 'b1', '4', 'true', 'yes'],
        ['1', 'b1', '4', 'true', 'yes'],
        ['2', 'b2', '4', 'true', 'yes'],
      ]);
      expect(issues(grid)).to.deep.equal([]);
    });

    it('is an error only where the cell is read, and the reader\u2019s own error does not hide it', async () => {
      const grid = await mount({
        columns: [
          ...base,
          { id: 'a', type: 'number', formula: '[n] / [d]' },
          // The branch that reads the cell is not taken in row 1 (n is 9).
          { id: 'untaken', type: 'text', formula: 'IF([n] > 8, "big", CONCAT("a", [a]))' },
          { id: 'taken', type: 'text', formula: 'IF([n] > 8, CONCAT("a", [a]), "small")' },
          // Text in arithmetic is an error of its own in every row.
          { id: 'both', type: 'number', formula: '[a] + "x"' },
          // So is a date that is none.
          { id: 'dated', type: 'number', formula: 'YEAR([a])' },
          // And in a text column.
          { id: 'worded', type: 'text', formula: 'CONCAT("v", [a] + "x")' },
          // The left side decides, and the first argument is returned: the cell is not read.
          { id: 'decided', type: 'boolean', formula: '[n] > 100 AND [a] > 0' },
          { id: 'first', type: 'text', formula: 'COALESCE([id], [a])' },
          // Read after all.
          { id: 'undecided', type: 'boolean', formula: '[n] > 100 OR [a] > 0' },
        ],
        data: rows(),
        rowId: 'id',
      });
      expect(await exported(grid, ['untaken', 'taken', 'both', 'dated', 'worded'])).to.deep.equal([
        ['a4', 'small', '#VALUE!', '1970', '#VALUE!'],
        ['big', CARRIED, CARRIED, CARRIED, CARRIED],
        ['a1', 'small', '#VALUE!', '1970', '#VALUE!'],
        ['a1', 'small', '#VALUE!', '1970', '#VALUE!'],
        ['a1', 'small', '#VALUE!', '1970', '#VALUE!'],
        ['big', 'a2', '#VALUE!', '1970', '#VALUE!'],
      ]);
      expect(await exported(grid, ['decided', 'first', 'undecided'])).to.deep.equal([
        ['false', 'r0', 'true'],
        ['false', 'r1', CARRIED],
        ['false', 'r2', 'true'],
        ['false', 'r3', 'true'],
        ['false', 'r4', 'true'],
        ['false', 'r5', 'true'],
      ]);
    });

    it('reads text that looks like a marker as the text it is', async () => {
      const grid = await mount({
        columns: [
          ...base,
          { id: 'echo', type: 'text', formula: '[mark]' },
          { id: 'reads', type: 'text', formula: 'CONCAT([echo], "!")' },
          { id: 'length', type: 'number', formula: 'LEN([echo])' },
        ],
        data: rows(),
        rowId: 'id',
      });
      expect(await exported(grid, ['echo', 'reads', 'length'])).to.deep.equal([
        ['plain', 'plain!', '5'],
        ['#DIV/0!', '#DIV/0!!', '7'],
        ['#VALUE!', '#VALUE!!', '7'],
        ['#REF!', '#REF!!', '5'],
        ['#NUM!', '#NUM!!', '5'],
        ['#ERROR', '#ERROR!', '6'],
      ]);
      // Nor is such a cell marked or described as an error.
      expect(shown(grid, 1, 'echo')).to.equal('#DIV/0!');
      expect(root(grid).querySelectorAll('[data-formula-error]').length).to.equal(0);
      expect(grid.getCellElement(3, 'echo')?.hasAttribute('aria-description')).to.equal(false);
    });

    it('shows the same marker as the reader of a column that could not be computed at all', async () => {
      const grid = await mount(
        {
          columns: [
            ...base,
            { id: 'broken', type: 'number', formula: '[n] +' },
            { id: 'whole', type: 'number', formula: '[broken] + 1' },
            { id: 'nowhere', type: 'number', formula: '[nope] + 1' },
            { id: 'lost', type: 'text', formula: 'CONCAT([nowhere], "!")' },
            { id: 'round', type: 'number', formula: '[round] + 1' },
            { id: 'turned', type: 'text', formula: 'CONCAT([round], "!")' },
            { id: 'a', type: 'number', formula: '[n] / [d]' },
            { id: 'cell', type: 'number', formula: '[a] + 1' },
          ],
          data: rows(),
          rowId: 'id',
        },
        { width: 2400, height: 400 },
      );
      // A column in error is an issue of the column and of its readers; a cell in error is not.
      expect(issues(grid)).to.deep.equal([
        'broken: syntax',
        'whole: depends-on-error',
        'nowhere: unknown-column',
        'lost: depends-on-error',
        'round: cycle',
        'turned: depends-on-error',
      ]);
      expect(await exported(grid, ['whole', 'lost', 'turned', 'cell'])).to.deep.equal([
        [CARRIED, CARRIED, CARRIED, '5'],
        [CARRIED, CARRIED, CARRIED, CARRIED],
        [CARRIED, CARRIED, CARRIED, '2'],
        [CARRIED, CARRIED, CARRIED, '2'],
        [CARRIED, CARRIED, CARRIED, '2'],
        [CARRIED, CARRIED, CARRIED, '3'],
      ]);
      // Each says its own reason.
      expect(grid.getCellElement(1, 'whole')?.getAttribute('aria-description')).to.equal(
        'The formula reads the column "broken", which cannot be computed',
      );
      expect(grid.getCellElement(1, 'cell')?.getAttribute('aria-description')).to.equal(
        'A cell this formula reads holds an error',
      );
    });
  });

  describe('above the Worker threshold', () => {
    const ROWS = 60_000;
    /** The rows that fail: none on the first screen. */
    const fails = (i: number) => i % 1000 === 777 || i === ROWS - 1;
    const columnar = () => {
      const n = new Float64Array(ROWS);
      const d = new Float64Array(ROWS);
      const name: string[] = [];
      for (let i = 0; i < ROWS; i++) {
        n[i] = (i % 50) + 1;
        d[i] = fails(i) ? 0 : (i % 4) + 1;
        name.push(`Customer ${i}`);
      }
      return { columns: { n, d, name }, rowCount: ROWS };
    };
    const columns: AeGridColumn[] = [
      { id: 'n', type: 'number', width: 70 },
      { id: 'd', type: 'number', width: 70 },
      { id: 'name', width: 140 },
      { id: 'ratio', type: 'number', formula: '[n] / [d]' },
      { id: 'label', type: 'text', formula: 'CONCAT([name], ": ", [n] / [d])' },
      // A number that reads a number and a text, a text that reads both, and a chain.
      { id: 'plus', type: 'number', formula: '[ratio] + 1' },
      { id: 'size', type: 'number', formula: 'LEN([label])' },
      { id: 'both', type: 'text', formula: 'CONCAT([label], " / ", [ratio])' },
      { id: 'chain', type: 'text', formula: 'CONCAT("c", [size] + [plus])' },
    ];

    it('carries the errors of the rows that fail, and of no other row', async function () {
      this.timeout(60000);
      const data = columnar();
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = columns;
      grid.data = data as never;
      await grid.whenIdle();
      expect(issues(grid)).to.deep.equal([]);
      const values = await exported(grid, ['ratio', 'label', 'plus', 'size', 'both', 'chain']);
      expect(values.length).to.equal(ROWS);
      const wrong: string[] = [];
      for (let i = 0; i < ROWS && wrong.length < 5; i++) {
        const ratio = data.columns.n[i] / data.columns.d[i];
        const label = `Customer ${i}: ${ratio}`;
        const expected = fails(i)
          ? ['#DIV/0!', '#DIV/0!', CARRIED, CARRIED, CARRIED, CARRIED]
          : [
              String(ratio),
              label,
              String(ratio + 1),
              String(label.length),
              `${label} / ${ratio}`,
              `c${label.length + (ratio + 1)}`,
            ];
        if (values[i].join('|') !== expected.join('|'))
          wrong.push(`row ${i}: ${values[i].join('|')}`);
      }
      expect(wrong).to.deep.equal([]);
    });

    it('never shows a reader a value for a cell in error while the columns are being computed', async function () {
      this.timeout(120000);
      // The rows that fail are on the first screen, and the columns take the Worker long enough
      // (seconds) that the cells in view are computed on the page first, each for its row alone.
      const data = columnar();
      for (const i of [1, 3]) data.columns.d[i] = 0;
      const slow = list(8, (k) => ({
        id: `w${k}`,
        type: 'number' as const,
        formula: list(12, () => 'LEN(TRIM(LOWER(UPPER([both]))))').join(' + '),
        width: 70,
      }));
      const grid = await mount({}, { width: 1400, height: 400 });
      grid.columns = [...columns, ...slow];
      grid.data = data as never;
      const seen = new Map<string, Set<string>>();
      const note = (id: string, text: string | null) => {
        if (!seen.has(id)) seen.set(id, new Set());
        (seen.get(id) as Set<string>).add(text ?? '');
      };
      let early = false;
      const readerIds = ['plus', 'size', 'both', 'chain', 'w0'];
      for (let i = 0; i < 3000; i++) {
        await frame();
        const busy = grid.getAttribute('aria-busy') === 'true';
        for (const id of readerIds) for (const row of [1, 3]) note(id, shown(grid, row, id));
        // A row that does not fail, for comparison.
        note('fine', shown(grid, 2, 'plus'));
        if (busy && shown(grid, 1, 'chain') === CARRIED && shown(grid, 3, 'w0') === CARRIED) {
          early = true;
        }
        if (!busy && i > 2) break;
      }
      await grid.whenIdle();
      // Whatever was painted for a reader of a failed cell was nothing yet, or the error.
      for (const id of readerIds) {
        expect(
          [...(seen.get(id) as Set<string>)].filter((text) => text !== ''),
          id,
        ).to.deep.equal([CARRIED]);
      }
      expect([...(seen.get('fine') as Set<string>)].filter((text) => text !== '')).to.deep.equal([
        String(data.columns.n[2] / data.columns.d[2] + 1),
      ]);
      // And the error was there before the columns were complete.
      expect(early, 'the readers showed the error while the grid was still computing').to.equal(
        true,
      );
      for (const id of readerIds) expect(shown(grid, 1, id)).to.equal(CARRIED);
    });

    it('follows an edit of one cell, and of more rows than are followed one by one', async function () {
      this.timeout(120000);
      const data = columnar();
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = columns.map((col) => (col.id === 'd' ? { ...col, editable: true } : col));
      grid.data = data as never;
      await grid.whenIdle();
      const at = async (row: number) =>
        (await exported(grid, ['ratio', 'plus', 'size', 'chain']))[row].join('|');
      // From a value to an error and back, in one row.
      expect(await at(5)).to.equal('3|4|13|c17');
      expect(grid.applyEdits([{ rowId: 5, columnId: 'd', value: 0 }]).applied).to.equal(1);
      await grid.whenIdle();
      expect(await at(5)).to.equal(['#DIV/0!', CARRIED, CARRIED, CARRIED].join('|'));
      expect(shown(grid, 5, 'chain')).to.equal(CARRIED);
      grid.applyEdits([{ rowId: 5, columnId: 'd', value: 3 }]);
      await grid.whenIdle();
      expect(await at(5)).to.equal('2|3|13|c16');
      // From an error to a value: row 777.
      expect(await at(777)).to.equal(['#DIV/0!', CARRIED, CARRIED, CARRIED].join('|'));
      grid.applyEdits([{ rowId: 777, columnId: 'd', value: 2 }]);
      await grid.whenIdle();
      expect(await at(777)).to.equal('14|15|16|c31');
      // 25,000 rows at once: the columns are computed again as a whole.
      const many = list(25_000, (i) => ({ rowId: i, columnId: 'd', value: i % 2 === 0 ? 0 : 1 }));
      expect(grid.applyEdits(many).applied).to.equal(25_000);
      await grid.whenIdle();
      const values = await exported(grid, ['ratio', 'plus', 'chain']);
      const wrong: string[] = [];
      for (let i = 0; i < 25_000 && wrong.length < 5; i++) {
        const n = data.columns.n[i];
        const label = `Customer ${i}: ${n}`;
        const expected =
          i % 2 === 0
            ? ['#DIV/0!', CARRIED, CARRIED]
            : [String(n), String(n + 1), `c${label.length + n + 1}`];
        if (values[i].join('|') !== expected.join('|'))
          wrong.push(`row ${i}: ${values[i].join('|')}`);
      }
      expect(wrong).to.deep.equal([]);
      expect(values[25_777].join('|')).to.equal(['#DIV/0!', CARRIED, CARRIED].join('|'));
    });
  });

  describe('edits on the page', () => {
    const columns: AeGridColumn[] = [
      ...base,
      { id: 'a', type: 'number', formula: '[n] / [d]' },
      { id: 'label', type: 'text', formula: 'CONCAT("q", [t] * 2)' },
      { id: 'b', type: 'number', formula: '[a] + 1' },
      { id: 'c', type: 'text', formula: 'CONCAT([label], "/", [b])' },
      { id: 'e', type: 'number', formula: 'LEN([c])' },
    ];
    const read = async (grid: AeGrid, row: number) =>
      (await exported(grid, ['a', 'label', 'b', 'c', 'e']))[row];

    it('a source cell edited from an error to a value and back takes its readers with it', async () => {
      const grid = await mount(
        { columns, data: rows(), rowId: 'id' },
        { width: 1400, height: 400 },
      );
      expect(await read(grid, 1)).to.deep.equal(['#DIV/0!', 'q8', CARRIED, CARRIED, CARRIED]);
      expect(await read(grid, 2)).to.deep.equal(['1', '#VALUE!', '2', CARRIED, CARRIED]);
      // The number source: from an error to a value.
      grid.applyEdits([{ rowId: 'r1', columnId: 'd', value: 3 }]);
      await grid.whenIdle();
      expect(await read(grid, 1)).to.deep.equal(['3', 'q8', '4', 'q8/4', '4']);
      expect(shown(grid, 1, 'b')).to.equal('4');
      expect(grid.getCellElement(1, 'b')?.hasAttribute('data-formula-error')).to.equal(false);
      // And back.
      grid.applyEdits([{ rowId: 'r1', columnId: 'd', value: 0 }]);
      await grid.whenIdle();
      expect(await read(grid, 1)).to.deep.equal(['#DIV/0!', 'q8', CARRIED, CARRIED, CARRIED]);
      expect(shown(grid, 1, 'e')).to.equal(CARRIED);
      // The text source: from an error to a value and back.
      grid.applyEdits([{ rowId: 'r2', columnId: 't', value: '21' }]);
      await grid.whenIdle();
      expect(await read(grid, 2)).to.deep.equal(['1', 'q42', '2', 'q42/2', '5']);
      grid.applyEdits([{ rowId: 'r2', columnId: 't', value: 'no number' }]);
      await grid.whenIdle();
      expect(await read(grid, 2)).to.deep.equal(['1', '#VALUE!', '2', CARRIED, CARRIED]);
      // A row that was fine, into an error, with undo.
      grid.applyEdits([{ rowId: 'r0', columnId: 'd', value: 0 }]);
      await grid.whenIdle();
      expect(await read(grid, 0)).to.deep.equal(['#DIV/0!', 'q6', CARRIED, CARRIED, CARRIED]);
      expect(grid.undo()).to.equal(true);
      await grid.whenIdle();
      expect(await read(grid, 0)).to.deep.equal(['4', 'q6', '5', 'q6/5', '4']);
    });
  });

  describe('in everything that reads calculated values', () => {
    /** Twelve rows in three groups; rows 1, 4 and 7 divide by zero. */
    const data = () =>
      list(12, (i) => ({
        id: `r${i}`,
        k: `k${i % 3}`,
        n: i + 1,
        d: i % 3 === 1 && i < 9 ? 0 : 1,
      }));
    const columns: AeGridColumn[] = [
      { id: 'id', header: 'ID', width: 60 },
      { id: 'k', header: 'K', width: 60 },
      { id: 'n', header: 'N', type: 'number', width: 60 },
      { id: 'd', header: 'D', type: 'number', width: 60 },
      { id: 'a', header: 'A', type: 'number', formula: '[n] / [d]', width: 80 },
      // The readers: a number and a text.
      { id: 'b', header: 'B', type: 'number', formula: '[a] * 2', width: 80 },
      { id: 'c', header: 'C', type: 'text', formula: 'CONCAT("c", [a])', width: 80 },
      // The same errors made in the column itself, to compare with.
      { id: 'direct', header: 'Direct', type: 'number', formula: '[n] / [d] * 2', width: 80 },
    ];
    const FAILED = ['r1', 'r4', 'r7'];

    it('sorts and filters the cells as it does cells with an error of their own', async () => {
      const grid = await mount({ columns, data: data(), rowId: 'id' }, { width: 900, height: 500 });
      grid.sort = [{ column: 'b', direction: 'desc' }];
      await grid.whenIdle();
      const byReader = rowIds(grid);
      // Blanks last, in either direction.
      expect(byReader.slice(0, 3)).to.deep.equal(['r11', 'r10', 'r9']);
      expect((byReader.slice(9) as string[]).sort()).to.deep.equal(FAILED);
      grid.sort = [{ column: 'direct', direction: 'desc' }];
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(byReader);
      grid.sort = [];
      grid.filters = { b: { kind: 'number', op: 'blank' } };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(FAILED);
      grid.filters = { b: { kind: 'number', op: 'gt', value: 0 } };
      await grid.whenIdle();
      expect(rowIds(grid).length).to.equal(9);
      // In a text column the marker is the cell's text.
      grid.filters = { c: { kind: 'text', op: 'contains', value: '#ref' } };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(FAILED);
      grid.filters = {};
      grid.quickFilter = '#REF';
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(FAILED);
    });

    it('groups by them and leaves them out of aggregates, the total, a pivot and a chart', async () => {
      const sum = (ids: number[]) => ids.reduce((total, i) => total + (i + 1) * 2, 0);
      const grid = await mount(
        {
          columns: columns.map((col) =>
            col.id === 'b' || col.id === 'direct' ? { ...col, aggregate: 'sum' as const } : col,
          ),
          data: data(),
          rowId: 'id',
          group: [{ column: 'k' }],
          grandTotal: true,
          charts: [{ id: 'chart', category: 'k', series: ['b', 'direct'] }],
        },
        { width: 900, height: 600 },
      );
      const groups: Record<string, { b: unknown; direct: unknown }> = {};
      let total: { b: unknown; direct: unknown } | null = null;
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          kind?: string;
          group?: { key: string; aggregates: { b: unknown; direct: unknown } };
          aggregates?: { b: unknown; direct: unknown };
        };
        if (info.kind === 'group' && info.group) groups[info.group.key] = info.group.aggregates;
        if (info.kind === 'total' && info.aggregates) total = info.aggregates;
      }
      // k1 holds rows 1, 4, 7 (in error) and 10.
      expect(groups).to.deep.equal({
        k0: { b: sum([0, 3, 6, 9]), direct: sum([0, 3, 6, 9]) },
        k1: { b: sum([10]), direct: sum([10]) },
        k2: { b: sum([2, 5, 8, 11]), direct: sum([2, 5, 8, 11]) },
      });
      expect(total).to.deep.equal({
        b: sum([0, 2, 3, 5, 6, 8, 9, 10, 11]),
        direct: sum([0, 2, 3, 5, 6, 8, 9, 10, 11]),
      });
      const chart = await grid.getChartData('chart');
      expect(chart?.categories).to.deep.equal(['k0', 'k1', 'k2']);
      expect(chart?.series.map((series) => series.values)).to.deep.equal([
        [sum([0, 3, 6, 9]), sum([10]), sum([2, 5, 8, 11])],
        [sum([0, 3, 6, 9]), sum([10]), sum([2, 5, 8, 11])],
      ]);
      // Grouped by the text reader: the cells in error are a group of their marker.
      grid.group = [{ column: 'c' }];
      await grid.whenIdle();
      const keys: Record<string, number> = {};
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          kind?: string;
          group?: { key: string; count: number };
        };
        if (info.kind === 'group' && info.group) keys[info.group.key] = info.group.count;
      }
      expect(keys[CARRIED]).to.equal(3);
      expect(Object.keys(keys).length).to.equal(10);
      // A pivot of the number reader.
      grid.group = [];
      grid.pivot = {
        rows: [{ column: 'k' }],
        values: [
          { column: 'b', aggregate: 'sum' },
          { column: 'b', aggregate: 'count' },
        ],
      };
      await grid.whenIdle();
      const pivot: Record<string, unknown[]> = {};
      const generated = grid.getPivotColumns().filter((col) => col.kind !== 'rows');
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          pivot?: { path: string[] };
          data: Record<string, unknown>;
        };
        if (info.pivot && info.pivot.path.length === 1) {
          pivot[info.pivot.path[0]] = generated.map((col) => info.data[col.id]);
        }
      }
      expect(pivot).to.deep.equal({
        k0: [sum([0, 3, 6, 9]), 4],
        k1: [sum([10]), 1],
        k2: [sum([2, 5, 8, 11]), 4],
      });
    });

    it('counts them as no numbers in the status bar', async () => {
      const grid = await mount(
        { columns, data: data(), rowId: 'id', statusBar: true },
        { width: 900, height: 500 },
      );
      const events: AeGridStatusEventDetail[] = [];
      grid.addEventListener('ae-grid-status-change', (event) =>
        events.push((event as CustomEvent<AeGridStatusEventDetail>).detail),
      );
      const stats = async (columnId: string) => {
        grid.ranges = [];
        await wait(20);
        events.length = 0;
        grid.ranges = [{ startRow: 0, endRow: 5, startColumn: columnId, endColumn: columnId }];
        for (let i = 0; i < 500; i++) {
          const last = events[events.length - 1];
          if (last && last.range && last.range.cellCount === 6) return last.range;
          await wait(10);
        }
        throw new Error('the status did not settle');
      };
      // Rows 0 to 5: rows 1 and 4 are in error.
      const reader = await stats('b');
      expect(reader).to.deep.equal({
        cellCount: 6,
        count: 4,
        sum: 2 + 6 + 8 + 12,
        avg: 7,
        min: 2,
        max: 12,
        truncated: false,
      });
      expect(await stats('direct')).to.deep.equal(reader);
    });

    it('writes the marker into copies, CSV, a workbook and a PDF, and finds it', async () => {
      const grid = await mount(
        { columns, data: data(), rowId: 'id', find: { query: '' } },
        { width: 900, height: 500 },
      );
      const ids = ['id', 'a', 'b', 'c'];
      const csv = (await (await grid.exportCsv({ columns: ids })).text()).trim().split('\r\n');
      expect(csv.slice(0, 3)).to.deep.equal([
        'ID,A,B,C',
        'r0,1,2,c1',
        `r1,#DIV/0!,${CARRIED},${CARRIED}`,
      ]);
      const sheet = await sheetOf(await grid.exportXlsx({ columns: ids }));
      expect(sheet.match(/<row r="3".*?<\/row>/)?.[0]).to.equal(
        `<row r="3"><c r="A3" t="inlineStr"><is><t>r1</t></is></c><c r="B3" t="inlineStr"><is><t>#DIV/0!</t></is></c><c r="C3" t="inlineStr"><is><t>${CARRIED}</t></is></c><c r="D3" t="inlineStr"><is><t>${CARRIED}</t></is></c></row>`,
      );
      const pdf = await readPdf(await grid.exportPdf({ columns: ids }));
      expect(pdfLines(pdf.pages[0]).slice(0, 3)).to.deep.equal([
        ['ID', 'A', 'B', 'C'],
        ['r0', '1', '2', 'c1'],
        ['r1', '#DIV/0!', CARRIED, CARRIED],
      ]);
      // A copy of rows 0 and 1.
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'a', endColumn: 'c' }];
      const copy = await grid.copy();
      expect(copy.text).to.equal(`1\t2\tc1\n#DIV/0!\t${CARRIED}\t${CARRIED}`);
      grid.ranges = [];
      // Find matches what the cells show: two readers in each of three rows.
      const found = nextEvent<AeGridFindEventDetail>(grid, 'ae-grid-find');
      grid.find = { query: CARRIED };
      let detail = (await found).detail;
      for (let i = 0; i < 200 && detail.searching; i++) {
        detail = (await nextEvent<AeGridFindEventDetail>(grid, 'ae-grid-find')).detail;
      }
      expect(detail.matchCount).to.equal(6);
    });

    it('shows the marker in a key and value detail and reports it as the value of the cell', async () => {
      const grid = await mount(
        {
          columns,
          data: data(),
          rowId: 'id',
          detail: { template: 'keyValue', fields: ['a', 'b', 'c'] },
        },
        { width: 900, height: 500 },
      );
      grid.setDetailExpanded('r1', true);
      await grid.whenIdle();
      const fields = grid.getDetailElement('r1') as HTMLElement;
      expect([...fields.querySelectorAll('dd')].map((el) => el.textContent)).to.deep.equal([
        '#DIV/0!',
        CARRIED,
        CARRIED,
      ]);
      grid.setDetailExpanded('r1', false);
      await grid.whenIdle();
      const focused = nextEvent<{ value: unknown; columnId: string }>(grid, 'ae-grid-cell-focus');
      grid.focusCell(1, 'b');
      const detail = (await focused).detail;
      expect([detail.columnId, detail.value]).to.deep.equal(['b', CARRIED]);
      // The rows of the data hold no calculated values, in error or not.
      expect(Object.keys(grid.getRow(1)?.data as object)).to.deep.equal(['id', 'k', 'n', 'd']);
      expect(root(grid).querySelectorAll('[data-formula-error]').length).to.be.greaterThan(0);
    });
  });
});
