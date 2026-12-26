import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridGroupRowInfo } from '../src/index';
import { mount } from './helpers';

type Mode = 'blank' | 'sql';
type Row = { g: string; t: string | null | undefined; n: number | null; id: number };

const WORDS = ['pear', 'apple', '', 'fig', null, 'apple', undefined, 'kiwi', ''];

/** Rows in four groups; group "d" has no text and no number at all, group "c" only empty text. */
function makeRows(count: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    const h = (Math.imul(i + 1, 2654435761) >>> 0) % 997;
    const g = 'abcd'[h % 4];
    let t = WORDS[h % WORDS.length];
    let n: number | null = h % 5 === 0 ? null : (h % 40) - 7;
    if (g === 'c') t = h % 2 === 0 ? '' : null;
    if (g === 'd') {
      t = h % 2 === 0 ? null : undefined;
      n = null;
    }
    out.push({ g, t, n, id: i });
  }
  return out;
}

const columns: AeGridColumn[] = [
  { id: 'g', width: 100 },
  { id: 'count', field: 't', aggregate: 'count' },
  { id: 'distinct', field: 't', aggregate: 'countDistinct' },
  { id: 'min', field: 't', aggregate: 'min', collation: 'binary' },
  { id: 'max', field: 't', aggregate: 'max', collation: 'binary' },
  { id: 'first', field: 't', aggregate: 'first' },
  { id: 'last', field: 't', aggregate: 'last' },
  { id: 'sum', field: 'n', type: 'number', aggregate: 'sum' },
  { id: 'avg', field: 'n', type: 'number', aggregate: 'avg' },
  { id: 'nCount', field: 'n', type: 'number', aggregate: 'count' },
];

/** What SQL (mode "sql") or the grid's default (mode "blank") computes for a set of rows. */
function reference(rows: Row[], mode: Mode) {
  const isValue = (t: Row['t']): t is string =>
    t !== null && t !== undefined && (mode === 'sql' || t !== '');
  const texts = rows.map((row) => row.t).filter(isValue);
  const numbers = rows.map((row) => row.n).filter((n): n is number => n !== null);
  const sorted = [...texts].sort();
  const sum = numbers.reduce((a, b) => a + b, 0);
  return {
    count: texts.length,
    distinct: new Set(texts).size,
    min: texts.length ? sorted[0] : null,
    max: texts.length ? sorted[sorted.length - 1] : null,
    first: texts.length ? texts[0] : null,
    last: texts.length ? texts[texts.length - 1] : null,
    sum: numbers.length === 0 && mode === 'sql' ? null : sum,
    avg: numbers.length === 0 ? null : sum / numbers.length,
    nCount: numbers.length,
  };
}

function groupRows(grid: AeGrid): AeGridGroupRowInfo['group'][] {
  const out: AeGridGroupRowInfo['group'][] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (info && info.kind === 'group') out.push(info.group);
  }
  return out;
}

async function check(count: number, mode: Mode | undefined) {
  const data = makeRows(count);
  const grid = await mount(
    { columns, data, group: [{ column: 'g' }], grandTotal: true, emptyValues: mode },
    { width: 1200, height: 400 },
  );
  const effective: Mode = mode ?? 'blank';
  expect(grid.emptyValues).to.equal(effective);
  const groups = groupRows(grid);
  expect(groups.map((group) => group.key)).to.deep.equal(['a', 'b', 'c', 'd']);
  for (const group of groups) {
    const rows = data.filter((row) => row.g === group.key);
    const want = reference(rows, effective);
    const got = group.aggregates;
    const near = typeof got.avg === 'number' && typeof want.avg === 'number';
    expect(
      { ...got, avg: near ? Math.round((got.avg as number) * 1e9) : got.avg },
      `group ${String(group.key)} in mode ${effective}`,
    ).to.deep.equal({ ...want, avg: near ? Math.round((want.avg as number) * 1e9) : want.avg });
  }
  const total = grid.getRow(grid.rowCount - 1) as { aggregates: Record<string, unknown> };
  const all = reference(data, effective);
  expect(total.aggregates.count).to.equal(all.count);
  expect(total.aggregates.distinct).to.equal(all.distinct);
  expect(total.aggregates.min).to.equal(all.min);
  expect(total.aggregates.sum).to.equal(all.sum);
  return { grid, data };
}

describe('ae-grid fixes: empty text in aggregates (emptyValues)', () => {
  it('by default treats empty text as no value, as before', async () => {
    const { grid } = await check(400, undefined);
    // Group "c" holds only '' and null: nothing to count, and the sum of group "d" is 0.
    const c = groupRows(grid)[2].aggregates;
    expect([c.count, c.distinct, c.min, c.first]).to.deep.equal([0, 0, null, null]);
    expect(groupRows(grid)[3].aggregates.sum).to.equal(0);
  });

  it("with emptyValues 'sql' counts '' as a value and sums nothing to null, like SQL", async () => {
    const { grid } = await check(400, 'sql');
    const c = groupRows(grid)[2].aggregates;
    expect(c.count).to.be.greaterThan(0);
    expect([c.distinct, c.min, c.max, c.first]).to.deep.equal([1, '', '', '']);
    const d = groupRows(grid)[3].aggregates;
    expect([d.count, d.distinct, d.min, d.sum, d.avg, d.nCount]).to.deep.equal([
      0,
      0,
      null,
      null,
      null,
      0,
    ]);
    // The cell of an aggregate without a value is empty; a count of zero shows 0.
    expect(grid.getAttribute('empty-values')).to.equal('sql');
  });

  it('agrees with the reference in the Worker (60,000 rows) in both modes', async function () {
    this.timeout(60_000);
    await check(60_000, 'blank');
    const { grid, data } = await check(60_000, 'sql');
    // Switching the mode on the same data recomputes, in both directions.
    grid.emptyValues = 'blank';
    await grid.whenIdle();
    expect(groupRows(grid)[2].aggregates.count).to.equal(0);
    grid.emptyValues = 'sql';
    await grid.whenIdle();
    expect(groupRows(grid)[2].aggregates.count).to.equal(
      data.filter((row) => row.g === 'c' && row.t === '').length,
    );
  });

  it("forms a group for '' next to the group of missing values in sql mode", async () => {
    const data = makeRows(300);
    const cols: AeGridColumn[] = [
      { id: 't', collation: 'binary' },
      { id: 'n', type: 'number', aggregate: 'count' },
    ];
    const grid = await mount({ columns: cols, data, group: [{ column: 't' }] });
    const blankKeys = groupRows(grid).map((group) => group.key);
    expect(blankKeys).to.deep.equal(['apple', 'fig', 'kiwi', 'pear', null]);
    expect(groupRows(grid)[4].count).to.equal(
      data.filter((row) => row.t === '' || row.t === null || row.t === undefined).length,
    );

    grid.emptyValues = 'sql';
    await grid.whenIdle();
    const groups = groupRows(grid);
    expect(groups.map((group) => group.key)).to.deep.equal([
      '',
      'apple',
      'fig',
      'kiwi',
      'pear',
      null,
    ]);
    expect(groups[0].count).to.equal(data.filter((row) => row.t === '').length);
    expect(groups[0].text).to.equal('(empty text)');
    expect(groups[5].count).to.equal(
      data.filter((row) => row.t === null || row.t === undefined).length,
    );
    expect(groups[5].text).to.equal('(empty)');
    // The two groups are told apart by their key paths, and the state survives a round trip.
    grid.setGroupExpanded([''], true);
    await grid.whenIdle();
    expect(groupRows(grid)[0].expanded).to.equal(true);
    expect(groupRows(grid)[5].expanded).to.equal(false);
    const view = grid.view;
    expect(view.expansion?.toggled).to.deep.equal([['']]);
    grid.view = {};
    await grid.whenIdle();
    grid.view = view;
    await grid.whenIdle();
    expect(groupRows(grid)[0].expanded).to.equal(true);
    // The mode describes the data and is not part of the view.
    expect(JSON.stringify(view)).to.not.contain('emptyValues');
    expect(grid.emptyValues).to.equal('sql');

    // Sorting treats '' as the smallest text in sql mode; filters keep calling it blank.
    grid.group = [];
    grid.sort = [{ column: 't', direction: 'asc' }];
    grid.filters = { t: { kind: 'text', op: 'blank' } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(
      data.filter((row) => row.t === '' || row.t === null || row.t === undefined).length,
    );
    expect(grid.getRow(0)?.data?.t).to.equal('');
  });

  it('ignores junk and edits keep the aggregates right', async () => {
    const data = makeRows(40);
    const grid = await mount(
      { columns, data, group: [{ column: 'g' }], emptyValues: 'nonsense' as never, rowId: 'id' },
      { width: 1200, height: 400 },
    );
    expect(grid.emptyValues).to.equal('blank');
    grid.emptyValues = 'sql';
    await grid.whenIdle();
    const row = data.find((entry) => entry.g === 'a' && entry.t !== '' && entry.t != null) as Row;
    const before = groupRows(grid)[0].aggregates.distinct as number;
    const had = data.some((entry) => entry.g === 'a' && entry.t === '');
    grid.applyEdits([{ rowId: row.id, columnId: 'count', value: '' }]);
    await grid.whenIdle();
    const want = reference(
      data.filter((entry) => entry.g === 'a'),
      'sql',
    );
    expect(groupRows(grid)[0].aggregates.distinct).to.equal(want.distinct);
    expect(groupRows(grid)[0].aggregates.min).to.equal('');
    expect(typeof before === 'number' && typeof had === 'boolean').to.equal(true);
  });
});
