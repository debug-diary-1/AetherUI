import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { nextEvent } from './helpers';

/**
 * From 50,000 rows the text of a calculated column is computed in the Worker and kept on the
 * page in the buffers it arrives in, not as a string a cell. What a cell, a copy, an export, a
 * filter and a column that reads it see must be the text exactly as it was computed: every
 * UTF-16 code unit, whatever it is, blanks, rows in error, and cells written since.
 */

const ROWS = 60_000;
const LONG = 'x'.repeat(20_000);

/** Eight kinds of text, in turns. */
function textOf(i: number): string {
  switch (i % 8) {
    case 0:
      return `plain ${i}`;
    case 1:
      // One byte a character, with the controls 0x80 to 0x9F, which are not Windows-1252.
      return `caf\u00e9 \u0080\u0085\u0091\u009f\u00ff ${i}`;
    case 2:
      return `Привет ${i}`;
    case 3:
      // Half a surrogate pair: no encoding of text holds it, the code units do.
      return `\ud800 lone \udfff ${i}`;
    case 4:
      return `😀 ${i} 𝒳`;
    case 5:
      return '';
    case 6:
      return i === 6 || i === ROWS - 2 ? LONG : `q${i}`;
    default:
      return ` mixed \u00e9 и \u0100 ${i} `;
  }
}
const fails = (i: number) => i % 1000 === 7;

const columns: AeGridColumn[] = [
  { id: 't', width: 160, editable: true },
  { id: 'd', type: 'number', width: 60 },
  { id: 'same', type: 'text', formula: 'CONCAT([t], "")', width: 160 },
  // Over the length of a cell in the two long rows.
  { id: 'twice', type: 'text', formula: 'CONCAT([t], [t])', width: 160 },
  { id: 'ratio', type: 'text', formula: 'CONCAT([t], "/", 1 / [d])', width: 160 },
  // Columns that read calculated text: its buffers go back to the Worker.
  { id: 'length', type: 'number', formula: 'LEN([same])', width: 80 },
  { id: 'tail', type: 'text', formula: 'CONCAT(RIGHT([twice], 2), "!")', width: 100 },
  { id: 'after', type: 'text', formula: 'CONCAT("<", [ratio], ">")', width: 160 },
];

function data() {
  const t: string[] = [];
  const d = new Float64Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    t.push(textOf(i));
    d[i] = fails(i) ? 0 : 1;
  }
  return { columns: { t, d }, rowCount: ROWS };
}

/** What the columns must hold for a row with this text. */
function expected(text: string, failed: boolean): string[] {
  const long = text.length * 2 > 32_767;
  return [
    text,
    long ? '#VALUE!' : text + text,
    failed ? '#DIV/0!' : `${text}/1`,
    String(text.length),
    long ? '#REF!' : `${(text + text).slice(-2)}!`,
    failed ? '#REF!' : `<${text}/1>`,
  ];
}
const IDS = ['same', 'twice', 'ratio', 'length', 'tail', 'after'];

/** The fields of a tab-separated export, a list a row. */
async function exported(grid: AeGrid): Promise<string[][]> {
  const blob = await grid.exportCsv({
    columns: IDS,
    headers: false,
    delimiter: '\t',
    guardFormulas: false,
  });
  return (await blob.text())
    .split('\r\n')
    .slice(0, -1)
    .map((line) =>
      line
        .split('\t')
        .map((field) => (/^".*"$/s.test(field) ? field.slice(1, -1).replace(/""/g, '"') : field)),
    );
}

/** The value of a cell as the grid reports it: the text itself, in no encoding. */
async function valueOf(grid: AeGrid, row: number, column: string): Promise<unknown> {
  const focused = nextEvent<{ value: unknown }>(grid, 'ae-grid-cell-focus');
  grid.focusCell(row, column);
  return (await focused).detail.value;
}

const rowsShown = (grid: AeGrid) => {
  const out: unknown[] = [];
  for (let i = 0; i < grid.rowCount; i++) out.push(grid.getRow(i)?.rowId);
  return out;
};

describe('text of calculated columns from the Worker', () => {
  let grid: AeGrid;
  let source: ReturnType<typeof data>;
  before(async function () {
    this.timeout(60000);
    source = data();
    // One grid for all the tests: a fixture is removed after the test that made it.
    grid = document.createElement('ae-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Test grid');
    grid.style.cssText = 'width:1300px;height:400px';
    document.body.append(grid);
    grid.columns = columns;
    grid.data = source as never;
    await grid.whenIdle();
  });
  after(() => grid.remove());

  it('holds every row as it was computed', async function () {
    this.timeout(60000);
    expect(grid.formulaIssues).to.deep.equal([]);
    const rows = await exported(grid);
    expect(rows.length).to.equal(ROWS);
    const wrong: string[] = [];
    for (let i = 0; i < ROWS && wrong.length < 5; i++) {
      // A file is UTF-8, which has no half of a pair: those rows are read below.
      if (i % 8 === 3) continue;
      const want = expected(source.columns.t[i], fails(i));
      // (An export leaves an empty field for a blank.)
      if (rows[i].join('\u0001') !== want.join('\u0001')) {
        wrong.push(`row ${i}: ${rows[i].join('|').slice(0, 200)}`);
      }
    }
    expect(wrong).to.deep.equal([]);
  });

  it('gives a cell its text code unit for code unit', async () => {
    for (const row of [0, 1, 2, 3, 4, 9, 11, 15, 59_995, 59_999]) {
      const text = source.columns.t[row];
      expect(await valueOf(grid, row, 'same'), `row ${row}`).to.equal(text);
      expect(await valueOf(grid, row, 'twice'), `row ${row}, twice`).to.equal(text + text);
      expect(await valueOf(grid, row, 'after'), `row ${row}, after`).to.equal(`<${text}/1>`);
    }
    // A blank, the long rows and a row in error.
    expect(await valueOf(grid, 5, 'same')).to.equal(null);
    expect(await valueOf(grid, 6, 'same')).to.equal(LONG);
    expect(await valueOf(grid, 6, 'twice')).to.equal('#VALUE!');
    expect(await valueOf(grid, ROWS - 2, 'tail')).to.equal('#REF!');
    expect(await valueOf(grid, 7, 'ratio')).to.equal('#DIV/0!');
    expect(await valueOf(grid, 3, 'length')).to.equal(source.columns.t[3].length);
    expect(grid.getCellElement(3, 'same')?.textContent).to.equal(source.columns.t[3]);
  });

  it('filters by the text, by the marker of a row in error and by a blank', async function () {
    this.timeout(60000);
    grid.filters = { same: { kind: 'text', op: 'equals', value: 'Привет 40002' } };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal([40_002]);
    grid.filters = {
      same: { kind: 'text', op: 'contains', value: '\u0085\u0091\u009f\u00ff 5999' },
    };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal([59_993]);
    grid.filters = { ratio: { kind: 'text', op: 'startsWith', value: '#DIV' } };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal(Array.from({ length: 60 }, (_, k) => k * 1000 + 7));
    grid.filters = { twice: { kind: 'text', op: 'equals', value: '#VALUE!' } };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal([6, ROWS - 2]);
    grid.filters = { same: { kind: 'text', op: 'blank' } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(ROWS / 8);
    expect(grid.getRow(0)?.rowId).to.equal(5);
    grid.filters = {};
    await grid.whenIdle();
  });

  it('follows a cell that is written, in the cell, in a filter and in the columns that read it', async function () {
    this.timeout(60000);
    // The filter above put the column's text into the Worker; the write must reach it there.
    expect(grid.applyEdits([{ rowId: 10, columnId: 't', value: 'written é и' }]).applied).to.equal(
      1,
    );
    expect(grid.applyEdits([{ rowId: 12, columnId: 't', value: '' }]).applied).to.equal(1);
    await grid.whenIdle();
    expect(await valueOf(grid, 10, 'same')).to.equal('written é и');
    expect(await valueOf(grid, 10, 'after')).to.equal('<written é и/1>');
    expect(await valueOf(grid, 10, 'length')).to.equal(11);
    expect(await valueOf(grid, 12, 'same')).to.equal(null);
    expect(await valueOf(grid, 12, 'length')).to.equal(0);
    grid.filters = { same: { kind: 'text', op: 'startsWith', value: 'written' } };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal([10]);
    // A column whose text was not in the Worker yet goes there with the written cell.
    grid.filters = { after: { kind: 'text', op: 'startsWith', value: '<written' } };
    await grid.whenIdle();
    expect(rowsShown(grid)).to.deep.equal([10]);
    grid.filters = {};
    await grid.whenIdle();
    const rows = await exported(grid);
    expect(rows[10]).to.deep.equal(expected('written é и', false));
    expect(rows[12]).to.deep.equal(expected('', false));
    expect(rows[9]).to.deep.equal(expected(source.columns.t[9], false));
  });

  it('sorts by calculated text as by the same text in a column of the data', async function () {
    this.timeout(60000);
    grid.sort = [{ column: 'same', direction: 'asc' }];
    await grid.whenIdle();
    const byFormula = rowsShown(grid).slice(0, 2000);
    const last = rowsShown(grid).slice(-200);
    grid.sort = [{ column: 't', direction: 'asc' }];
    await grid.whenIdle();
    expect(rowsShown(grid).slice(0, 2000)).to.deep.equal(byFormula);
    expect(rowsShown(grid).slice(-200)).to.deep.equal(last);
    grid.sort = [];
    await grid.whenIdle();
  });
});
