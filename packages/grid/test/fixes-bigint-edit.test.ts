import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridCellEditEventDetail, AeGridColumn } from '../src/index';
import { mount, press, root } from './helpers';

const control = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>(
    '[part="editor"] [part="editor-input"]',
  ) as HTMLInputElement;
const editorOpen = (grid: AeGrid) => root(grid).querySelector('[part="editor"]') !== null;
const message = (grid: AeGrid) =>
  (root(grid).querySelector('[part="editor-message"]') as HTMLElement | null)?.textContent ?? '';

/** Open the editor, replace its text, press Enter. 'ok', or the validation message. */
function commit(grid: AeGrid, rowIndex: number, columnId: string, text: string): string {
  if (!grid.startEditing(rowIndex, columnId)) return 'not editable';
  const el = control(grid);
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  press(grid, 'Enter');
  const result = editorOpen(grid) ? message(grid) : 'ok';
  grid.stopEditing(true);
  return result;
}

/** Kind and digits of a value: failing assertions on BigInt values cannot be reported by the runner. */
const sig = (value: unknown) => `${typeof value}:${String(value)}`;

const ID = '1234567890123456789';
const columns: AeGridColumn[] = [
  { id: 'key', width: 80 },
  { id: 'id', type: 'number', width: 220, editable: true },
  { id: 'big', type: 'number', width: 220, editable: true },
  { id: 'plain', type: 'number', width: 160, editable: true },
];

function rows() {
  return Array.from({ length: 12 }, (_, i) => ({
    key: `r${i}`,
    id: `123456789012345678${i % 10}`,
    big: 1234567890123456780n + BigInt(i % 10),
    plain: i,
  }));
}

describe('ae-grid fixes: big integers in editors', () => {
  it('keeps every digit and the kind of value when a 19-digit id is edited', async () => {
    const data = rows();
    const grid = await mount(
      { columns, data, rowId: 'key', editMode: 'apply' },
      { width: 900, height: 400 },
    );
    const seen: AeGridCellEditEventDetail[] = [];
    grid.addEventListener('ae-grid-cell-edit', (event) =>
      seen.push((event as CustomEvent<AeGridCellEditEventDetail>).detail),
    );
    // The editor shows every digit.
    grid.startEditing(0, 'id');
    expect(control(grid).value).to.equal('1234567890123456780');
    grid.stopEditing(true);

    expect(commit(grid, 0, 'id', '1234567890123456787')).to.equal('ok');
    expect(data[0].id).to.equal('1234567890123456787');
    expect(typeof data[0].id).to.equal('string');
    expect(seen[0].newValue).to.equal('1234567890123456787');

    expect(commit(grid, 1, 'big', '1234567890123456783')).to.equal('ok');
    expect(sig(data[1].big)).to.equal('bigint:1234567890123456783');

    // A small whole number keeps the kind the column holds.
    expect(commit(grid, 2, 'id', '42')).to.equal('ok');
    expect(data[2].id).to.equal('42');
    expect(commit(grid, 2, 'big', '-7')).to.equal('ok');
    expect(sig(data[2].big)).to.equal('bigint:-7');

    // An emptied cell is still recognised as part of a big-integer column afterwards.
    expect(commit(grid, 3, 'id', '')).to.equal('ok');
    expect(data[3].id).to.equal(null);
    expect(commit(grid, 3, 'id', ID)).to.equal('ok');
    expect(data[3].id).to.equal(ID);

    // Grouping separators of the locale are read, the digits stay exact.
    grid.locale = 'en-US';
    await grid.whenIdle();
    expect(commit(grid, 4, 'id', '9,223,372,036,854,775,807')).to.equal('ok');
    expect(data[4].id).to.equal('9223372036854775807');

    // Undo restores the exact old value in its own kind.
    grid.undo();
    expect(data[4].id).to.equal('1234567890123456784');
    await grid.whenIdle();
    expect(grid.getCellElement(0, 'id')?.textContent).to.contain('787');
  });

  it('never rounds: what cannot be stored exactly is refused with a message', async () => {
    const data = rows();
    const float = new Float64Array([1, 2, 3]);
    const big = new BigInt64Array([1n, 2n, 3n]);
    const grid = await mount(
      { columns, data, rowId: 'key', editMode: 'apply' },
      { width: 900, height: 400 },
    );
    // A column of ordinary numbers cannot hold 2^53 + 1.
    expect(commit(grid, 0, 'plain', '9007199254740993')).to.match(/exactly/);
    expect(data[0].plain).to.equal(0);
    // ... but whole numbers a double holds exactly are still fine there.
    expect(commit(grid, 0, 'plain', '9007199254740992')).to.equal('ok');
    expect(data[0].plain).to.equal(9007199254740992);
    expect(commit(grid, 1, 'plain', '1e21')).to.equal('ok');
    expect(data[1].plain).to.equal(1e21);
    // A fraction next to a big whole part would be rounded.
    expect(commit(grid, 0, 'id', '1234567890123456789.5')).to.match(/exactly/);
    expect(data[0].id).to.equal('1234567890123456780');
    // More digits than the grid keeps exact.
    expect(commit(grid, 0, 'id', '1'.repeat(40))).to.match(/digits|exactly/);
    expect(data[0].id).to.equal('1234567890123456780');

    const typed = await mount(
      {
        columns: [
          { id: 'float', type: 'number', editable: true },
          { id: 'big', type: 'number', editable: true },
        ],
        data: { columns: { float, big } },
        editMode: 'apply',
      },
      { width: 500, height: 300 },
    );
    expect(commit(typed, 0, 'float', '9007199254740993')).to.match(/exactly/);
    expect(float[0]).to.equal(1);
    expect(commit(typed, 0, 'big', '9223372036854775807')).to.equal('ok');
    expect(sig(big[0])).to.equal('bigint:9223372036854775807');
    expect(commit(typed, 1, 'big', '9223372036854775808')).to.match(/at most/);
    expect(sig(big[1])).to.equal('bigint:2');
    // applyEdits() into a floating-point array does not round either.
    const result = typed.applyEdits([
      { rowId: 2, columnId: 'float', value: '9007199254740993' },
      { rowId: 1, columnId: 'float', value: 9007199254740993n },
      { rowId: 0, columnId: 'float', value: 18014398509481984n },
    ]);
    expect(result.applied).to.equal(1);
    expect(result.rejected.map((entry) => entry.reason)).to.deep.equal([
      'invalid-value',
      'invalid-value',
    ]);
    expect([float[0], float[1], float[2]]).to.deep.equal([18014398509481984, 2, 3]);
  });

  it('validates min, max and step exactly for big integers', async () => {
    const data = rows();
    const grid = await mount(
      {
        columns: [
          { id: 'key' },
          {
            id: 'id',
            type: 'number',
            editable: true,
            editor: { min: '1234567890123456000', max: '1234567890123457001', step: 7 },
          },
          {
            id: 'big',
            type: 'number',
            editable: true,
            editor: { min: 0, max: 9007199254740993n as unknown as number },
          },
        ] as AeGridColumn[],
        data,
        rowId: 'key',
        editMode: 'apply',
      },
      { width: 900, height: 400 },
    );
    // Doubles cannot tell these from the bounds: 1234567890123456000 - 1 and + 1001 + 1.
    expect(commit(grid, 0, 'id', '1234567890123455999')).to.match(/at least/);
    expect(commit(grid, 0, 'id', '1234567890123457002')).to.match(/at most/);
    // min + 7 * 143 = ...7001 is on the step; one more is not.
    expect(commit(grid, 0, 'id', '1234567890123457001')).to.equal('ok');
    expect(data[0].id).to.equal('1234567890123457001');
    expect(commit(grid, 1, 'id', '1234567890123456008')).to.match(/multiple/);
    expect(commit(grid, 1, 'id', '1234567890123456007')).to.equal('ok');
    expect(data[1].id).to.equal('1234567890123456007');
    expect(commit(grid, 0, 'big', '9007199254740994')).to.match(/at most 9,007,199,254,740,993/);
    expect(commit(grid, 0, 'big', '9007199254740993')).to.equal('ok');
    expect(sig(data[0].big)).to.equal('bigint:9007199254740993');
  });

  it('applyEdits and paste keep big integers exact and in the kind of the column', async () => {
    const data = rows();
    const grid = await mount(
      { columns, data, rowId: 'key', editMode: 'apply' },
      { width: 900, height: 400 },
    );
    const result = grid.applyEdits([
      { rowId: 'r0', columnId: 'id', value: 1234567890123456999n },
      { rowId: 'r1', columnId: 'big', value: '1234567890123456998' },
      { rowId: 'r2', columnId: 'id', value: 17 },
      // A number that large has been rounded already; it is refused, not stored.
      { rowId: 'r3', columnId: 'id', value: Number('1234567890123456789') },
      { rowId: 'r4', columnId: 'big', value: 2 ** 60 },
      { rowId: 'r5', columnId: 'big', value: null },
    ]);
    expect(data[0].id).to.equal('1234567890123456999');
    expect(sig(data[1].big)).to.equal('bigint:1234567890123456998');
    expect(data[2].id).to.equal('17');
    expect(data[3].id).to.equal('1234567890123456783');
    expect(sig(data[4].big)).to.equal('bigint:1234567890123456784');
    expect(data[5].big).to.equal(null);
    expect(result.applied).to.equal(4);
    expect(result.rejected).to.deep.equal([
      { rowId: 'r3', columnId: 'id', reason: 'invalid-value' },
      { rowId: 'r4', columnId: 'big', reason: 'invalid-value' },
    ]);

    grid.ranges = [{ startRow: 6, endRow: 7, startColumn: 'id', endColumn: 'big' }];
    await grid.whenIdle();
    const detail = grid.paste(
      '1234567890123456001\t1234567890123456002\n5\t1,234,567,890,123,456,004',
    );
    expect(detail?.applied).to.equal(4);
    expect(data[6].id).to.equal('1234567890123456001');
    expect(sig(data[6].big)).to.equal('bigint:1234567890123456002');
    expect(data[7].id).to.equal('5');
    expect(sig(data[7].big)).to.equal('bigint:1234567890123456004');
    // Ordinary number columns are written as before.
    grid.ranges = [{ startRow: 6, startColumn: 'plain' }];
    await grid.whenIdle();
    const refused = grid.paste('1234567890123456789');
    expect(refused?.applied).to.equal(0);
    expect(refused?.rejected[0].reason).to.equal('invalid');
    expect(data[6].plain).to.equal(6);
  });

  it('stays exact on a columnar BigInt64Array of 1,000,000 rows', async () => {
    const n = 1_000_000;
    const id = new BigInt64Array(n);
    for (let i = 0; i < n; i++) id[i] = 1234567890123000000n + BigInt(i);
    const grid = await mount(
      {
        columns: [{ id: 'id', type: 'number', editable: true, width: 240 }],
        data: { columns: { id }, rowCount: n },
        editMode: 'apply',
      },
      { width: 400, height: 300 },
    );
    grid.scrollToRow(999_999);
    await grid.whenIdle();
    expect(commit(grid, 999_999, 'id', '1234567890123999997')).to.equal('ok');
    expect(sig(id[999_999])).to.equal('bigint:1234567890123999997');
    expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
  });
});
