import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridGroupItem } from '../src/index';
import { focused, mount, press, root } from './helpers';

interface Sale {
  id: number;
  region: string;
  product: string;
  units: number | null;
  tag: string;
}

/** Deterministic sales: 5 regions, 12 products, whole units (some empty), one pair with none. */
function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) {
    const h = (Math.imul(i + 1, 2654435761) >>> 0) % 9973;
    const region = `R${h % 5}`;
    const product = `P${String((h >> 3) % 12).padStart(2, '0')}`;
    // No sale of P03 in R2 has units: that pair has no sum.
    const none = (region === 'R2' && product === 'P03') || h % 19 === 0;
    out.push({ id: i, region, product, units: none ? null : (h % 9) - 2, tag: `t${h % 3}` });
  }
  return out;
}

const data = sales(1500);
const columns = [
  { id: 'id', type: 'number' as const },
  { id: 'region' },
  { id: 'product' },
  { id: 'units', type: 'number' as const, aggregate: 'sum' as const },
  { id: 'tag' },
];

interface Bucket {
  region: string;
  product: string;
  rows: Sale[];
  /** Sum of the units; 0 when no row has any, as the grid's `sum` is. */
  sum: number;
}

/** GROUP BY region, product: one bucket per pair, in key order. */
function pairs(rows: readonly Sale[]): Bucket[] {
  const map = new Map<string, Bucket>();
  for (const row of rows) {
    const key = `${row.region}|${row.product}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { region: row.region, product: row.product, rows: [], sum: 0 };
      map.set(key, bucket);
    }
    bucket.rows.push(row);
    bucket.sum += row.units ?? 0;
  }
  return [...map.values()].sort((a, b) =>
    a.region !== b.region ? (a.region < b.region ? -1 : 1) : a.product < b.product ? -1 : 1,
  );
}

/** ORDER BY value (no value last), ties in the order given; then LIMIT. */
function firstBy<T>(
  list: readonly T[],
  value: (item: T) => number | null,
  desc: boolean,
  limit: number,
): T[] {
  return list
    .map((item, at) => ({ item, at, v: value(item) }))
    .sort((a, b) => {
      if (a.v === null || b.v === null)
        return a.v === null && b.v === null ? a.at - b.at : a.v === null ? 1 : -1;
      return a.v === b.v ? a.at - b.at : (a.v < b.v ? -1 : 1) * (desc ? -1 : 1);
    })
    .slice(0, limit)
    .map((entry) => entry.item);
}

const sum = (rows: readonly Sale[]) => rows.reduce((total, row) => total + (row.units ?? 0), 0);

/** What the grid shows, expanded: group rows as [level, key, count, sum of units], data rows by id. */
function shown(grid: AeGrid) {
  const groups: Array<[number, unknown, number, unknown]> = [];
  const ids: number[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (info?.kind === 'group') {
      groups.push([
        info.group.level,
        info.group.key,
        info.group.count,
        info.group.aggregates.units,
      ]);
    } else if (info && info.kind === undefined) ids.push(info.rowId as number);
  }
  return { groups, ids };
}

/** The same for a reference: kept pairs under their regions, pairs ordered by `order`. */
function expected(kept: readonly Bucket[], order: (list: Bucket[]) => Bucket[]) {
  const groups: Array<[number, unknown, number, unknown]> = [];
  const ids: number[] = [];
  const regions = [...new Set(kept.map((bucket) => bucket.region))].sort();
  for (const region of regions) {
    const mine = order(kept.filter((bucket) => bucket.region === region));
    const all = mine.flatMap((bucket) => bucket.rows);
    groups.push([0, region, all.length, sum(all)]);
    for (const bucket of mine) {
      groups.push([1, bucket.product, bucket.rows.length, bucket.sum]);
      for (const row of bucket.rows) ids.push(row.id);
    }
  }
  return { groups, ids };
}

const bySum = (desc: boolean) => (list: Bucket[]) =>
  firstBy(list, (bucket) => bucket.sum, desc, list.length);

async function warnings(work: () => Promise<void> | void): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await work();
  } finally {
    console.warn = original;
  }
  return seen;
}

const topPairs = (limit: number, direction: 'asc' | 'desc' = 'desc'): AeGridGroupItem[] => [
  { column: 'region' },
  {
    column: 'product',
    orderBy: 'aggregate',
    orderColumn: 'units',
    direction,
    limit,
    limitScope: 'level',
  },
];

describe('ae-grid group limit: the first N groups of a level', () => {
  it('keeps the N pairs with the largest sum over a two-level grouping, as one ranking', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: topPairs(7),
      grandTotal: true,
    });
    grid.expandAll();
    await grid.whenIdle();
    const all = pairs(data);
    expect(all.length).to.equal(60);
    const kept = firstBy(all, (bucket) => bucket.sum, true, 7);
    // The ranking crosses regions: a region may keep several pairs and another none.
    expect(new Set(kept.map((bucket) => bucket.region)).size).to.be.lessThan(5);
    const want = expected(kept, bySum(true));
    const got = shown(grid);
    expect(got.groups).to.deep.equal(want.groups);
    expect(got.ids).to.deep.equal(want.ids);
    // The rows that left are gone like filtered rows: counts and the total describe what stays.
    const rows = kept.flatMap((bucket) => bucket.rows);
    expect(grid.filteredRowCount).to.equal(rows.length);
    expect(grid.totalRowCount).to.equal(data.length);
    const total = grid.getRow(grid.rowCount - 1);
    if (total?.kind !== 'total') throw new Error('expected the total row');
    expect(total.count).to.equal(rows.length);
    expect(total.aggregates).to.deep.equal({ units: sum(rows) });
    expect(grid.group).to.deep.equal(topPairs(7));
  });

  it('keeps the N smallest with direction asc', async () => {
    const grid = await mount({ columns, data, rowId: 'id', group: topPairs(5, 'asc') });
    grid.expandAll();
    await grid.whenIdle();
    const all = pairs(data);
    const kept = firstBy(all, (bucket) => bucket.sum, false, 5);
    expect(shown(grid)).to.deep.equal(expected(kept, bySum(false)));
    // The pair no row of which has units sums to 0, like the grid's own sum: the smallest here.
    expect([kept[0].region, kept[0].product, kept[0].sum]).to.deep.equal(['R2', 'P03', 0]);
    // A limit of all pairs, or more, keeps every row.
    for (const limit of [60, 61, 1_000_000]) {
      grid.group = topPairs(limit, 'asc');
      grid.expandAll();
      await grid.whenIdle();
      expect(grid.filteredRowCount).to.equal(data.length);
      expect(shown(grid)).to.deep.equal(expected(all, bySum(false)));
    }
  });

  it('puts groups without a value last in both directions', async () => {
    const rows = [
      { id: 1, a: 'A', b: 'x', v: null },
      { id: 2, a: 'A', b: 'y', v: 7 },
      { id: 3, a: 'B', b: 'x', v: 3 },
      { id: 4, a: 'B', b: 'y', v: null },
      { id: 5, a: 'B', b: 'z', v: 9 },
    ];
    const group = (direction: 'asc' | 'desc', limit: number): AeGridGroupItem[] => [
      { column: 'a' },
      {
        column: 'b',
        orderBy: 'aggregate',
        orderColumn: 'v',
        direction,
        limit,
        limitScope: 'level',
      },
    ];
    const grid = await mount({
      columns: [
        { id: 'id' },
        { id: 'a' },
        { id: 'b' },
        { id: 'v', type: 'number', aggregate: 'max' },
      ],
      data: rows,
      rowId: 'id',
      group: group('desc', 3),
    });
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal([2, 5, 3]);
    grid.group = group('asc', 3);
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal([2, 3, 5]);
    // The fourth place goes to the first pair without a value, in key order.
    grid.group = group('asc', 4);
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal([2, 1, 3, 5]);
  });

  it('ranks under each parent by default', async () => {
    const group: AeGridGroupItem[] = [
      { column: 'region' },
      {
        column: 'product',
        orderBy: 'aggregate',
        orderColumn: 'units',
        direction: 'desc',
        limit: 2,
      },
    ];
    const grid = await mount({ columns, data, rowId: 'id', group });
    grid.expandAll();
    await grid.whenIdle();
    const all = pairs(data);
    const kept: Bucket[] = [];
    for (const region of ['R0', 'R1', 'R2', 'R3', 'R4']) {
      kept.push(
        ...firstBy(
          all.filter((b) => b.region === region),
          (b) => b.sum,
          true,
          2,
        ),
      );
    }
    expect(kept.length).to.equal(10);
    expect(shown(grid)).to.deep.equal(expected(kept, bySum(true)));
    // `limitScope: "parent"` is the default and is not kept in the model.
    grid.group = [group[0], { ...group[1], limitScope: 'parent' }];
    await grid.whenIdle();
    expect(grid.group).to.deep.equal(group);
  });

  it('breaks ties by key order, in both directions', async () => {
    const rows = [
      { id: 1, a: 'A', b: 'x', v: 10 },
      { id: 2, a: 'A', b: 'y', v: 4 },
      { id: 3, a: 'A', b: 'y', v: 6 },
      { id: 4, a: 'B', b: 'x', v: 10 },
      { id: 5, a: 'B', b: 'y', v: 5 },
      { id: 6, a: 'C', b: 'x', v: 10 },
    ];
    const grid = await mount({
      columns: [
        { id: 'id' },
        { id: 'a' },
        { id: 'b' },
        { id: 'v', type: 'number', aggregate: 'sum' },
      ],
      data: rows,
      rowId: 'id',
      group: [
        { column: 'a' },
        {
          column: 'b',
          orderBy: 'aggregate',
          orderColumn: 'v',
          direction: 'desc',
          limit: 2,
          limitScope: 'level',
        },
      ],
    });
    grid.expandAll();
    await grid.whenIdle();
    // Four pairs sum to 10: the first two in key order stay.
    expect(grid.getRowIds()).to.deep.equal([1, 2, 3]);
    grid.group = [
      { column: 'a' },
      {
        column: 'b',
        orderBy: 'aggregate',
        orderColumn: 'v',
        direction: 'asc',
        limit: 2,
        limitScope: 'level',
      },
    ];
    grid.expandAll();
    await grid.whenIdle();
    // The smallest is B/y (5); of the four tens the first in key order is A/x.
    expect(grid.getRowIds()).to.deep.equal([1, 5]);
    // By count: A/y has two rows, every other pair one; the tie goes to A/x.
    grid.group = [
      { column: 'a' },
      { column: 'b', orderBy: 'count', direction: 'desc', limit: 2, limitScope: 'level' },
    ];
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal([2, 3, 1]);
    // By key: the first three pairs as laid out; a descending outer level turns the layout.
    grid.group = [
      { column: 'a', direction: 'desc' },
      { column: 'b', limit: 3, limitScope: 'level' },
    ];
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal([6, 4, 5]);
  });

  it('limits the outer level first, then the inner one over what is left', async () => {
    const group: AeGridGroupItem[] = [
      { column: 'region', orderBy: 'count', direction: 'desc', limit: 2 },
      {
        column: 'product',
        orderBy: 'aggregate',
        orderColumn: 'units',
        direction: 'desc',
        limit: 3,
        limitScope: 'level',
      },
    ];
    const grid = await mount({ columns, data, rowId: 'id', group });
    grid.expandAll();
    await grid.whenIdle();
    const counts = new Map<string, number>();
    for (const row of data) counts.set(row.region, (counts.get(row.region) ?? 0) + 1);
    const regions = firstBy(
      [...counts.keys()].sort(),
      (region) => counts.get(region) as number,
      true,
      2,
    );
    const inside = pairs(data.filter((row) => regions.includes(row.region)));
    const kept = firstBy(inside, (bucket) => bucket.sum, true, 3);
    const got = shown(grid);
    expect(got.ids.slice().sort((a, b) => a - b)).to.deep.equal(
      kept.flatMap((bucket) => bucket.rows.map((row) => row.id)).sort((a, b) => a - b),
    );
    expect(got.groups.filter((entry) => entry[0] === 1).length).to.equal(3);
    // The regions are ordered by the rows they still have.
    const left = got.groups.filter((entry) => entry[0] === 0).map((entry) => entry[2]);
    expect([...left].sort((a, b) => b - a)).to.deep.equal(left);
  });

  it('counts after the filters, and works with sort, selection and export', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: topPairs(4),
      filters: { tag: { kind: 'set', values: ['t0', 't2'] } },
      sort: [{ column: 'id', direction: 'desc' }],
      selectionMode: 'multiple',
    });
    grid.expandAll();
    await grid.whenIdle();
    const passing = data.filter((row) => row.tag !== 't1');
    const kept = firstBy(pairs(passing), (bucket) => bucket.sum, true, 4);
    const want = expected(kept, bySum(true));
    const got = shown(grid);
    expect(got.groups).to.deep.equal(want.groups);
    // Rows inside a pair follow the sort.
    const ids = kept.flatMap((bucket) => bucket.rows.map((row) => row.id)).sort((a, b) => a - b);
    expect([...got.ids].sort((a, b) => a - b)).to.deep.equal(ids);
    const firstPair = got.groups.findIndex((entry) => entry[0] === 1);
    const size = got.groups[firstPair][2];
    expect(got.ids.slice(0, size)).to.deep.equal(got.ids.slice(0, size).sort((a, b) => b - a));
    // Select all selects the rows that stayed, and the export writes them.
    grid.selectAll();
    await grid.whenIdle();
    expect([...grid.selectedRowIds].sort((a, b) => (a as number) - (b as number))).to.deep.equal(
      ids,
    );
    expect(grid.selectedCount).to.equal(ids.length);
    const csv = await (await grid.exportCsv({ columns: ['id'], groupRows: false })).text();
    expect(
      csv
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map(Number)
        .sort((a, b) => a - b),
    ).to.deep.equal(ids);
  });

  it('round-trips through the view', async () => {
    const grid = await mount({ columns, data, rowId: 'id' });
    grid.group = topPairs(6);
    grid.expandAll();
    await grid.whenIdle();
    const saved = JSON.parse(JSON.stringify(grid.view)) as { group: AeGridGroupItem[] };
    expect(saved.group).to.deep.equal(topPairs(6));
    const other = await mount({ columns, data, rowId: 'id' });
    other.view = saved;
    await other.whenIdle();
    expect(other.group).to.deep.equal(topPairs(6));
    expect(shown(other)).to.deep.equal(shown(grid));
    expect(shown(other).ids.length).to.be.greaterThan(0);
    // Without the limit every row is back.
    other.group = [{ column: 'region' }, { column: 'product' }];
    await other.whenIdle();
    expect(other.filteredRowCount).to.equal(data.length);
  });

  it('ignores a limit that is not a whole number of 1 or more, and caps a huge one', async () => {
    const grid = await mount({ columns, data, rowId: 'id' });
    const hostile: unknown[] = [
      0,
      -3,
      1.5,
      '5',
      NaN,
      Infinity,
      {},
      [2],
      true,
      '<img src=x onerror=alert(1)>',
    ];
    const said = await warnings(async () => {
      for (const limit of hostile) {
        grid.group = [{ column: 'region', limit, limitScope: 'level' } as never];
        await grid.whenIdle();
        expect(grid.group, String(limit)).to.deep.equal([{ column: 'region' }]);
        expect(grid.filteredRowCount).to.equal(data.length);
        expect(grid.rowCount).to.equal(5);
      }
    });
    expect(said.some((line) => line.includes('limit must be a whole number'))).to.equal(true);
    const capped = await warnings(async () => {
      grid.group = [{ column: 'region', limit: 5e9, limitScope: '__proto__' } as never];
      await grid.whenIdle();
    });
    expect(grid.group).to.deep.equal([{ column: 'region', limit: 1_000_000 }]);
    expect(grid.rowCount).to.equal(5);
    expect(capped.some((line) => line.includes('limit is at most 1000000'))).to.equal(true);
    expect(capped.some((line) => line.includes('limitScope must be'))).to.equal(true);
    // A scope without a limit means nothing and is dropped.
    grid.group = [{ column: 'region', limitScope: 'level' }];
    await grid.whenIdle();
    expect(grid.group).to.deep.equal([{ column: 'region' }]);
    expect(root(grid).querySelector('img')).to.equal(null);
  });

  it('gives group rows their place among the groups that stayed, and the keyboard works them', async () => {
    const grid = await mount({ columns, data, rowId: 'id', group: topPairs(3) });
    await grid.whenIdle();
    const kept = firstBy(pairs(data), (bucket) => bucket.sum, true, 3);
    const regions = [...new Set(kept.map((bucket) => bucket.region))].sort();
    expect(grid.rowCount).to.equal(regions.length);
    const first = grid.getCellElement(0, 'id')?.closest('[role="row"]') as HTMLElement;
    expect(first.getAttribute('aria-level')).to.equal('1');
    expect(first.getAttribute('aria-posinset')).to.equal('1');
    expect(first.getAttribute('aria-setsize')).to.equal(String(regions.length));
    expect(first.getAttribute('aria-expanded')).to.equal('false');
    grid.focusCell(0, 'id');
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    const inner = kept.filter((bucket) => bucket.region === regions[0]).length;
    expect(grid.rowCount).to.equal(regions.length + inner);
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(focused(grid)?.[0]).to.equal(3);
    const child = root(grid).activeElement?.closest('[role="row"]') as HTMLElement;
    expect(child.getAttribute('aria-level')).to.equal('2');
    expect(child.getAttribute('aria-setsize')).to.equal(String(inner));
    await expect(grid).to.be.accessible();
  });

  it('gives the same rows in the Worker (60,000 rows) as a reference', async function () {
    this.timeout(30000);
    const big = sales(60_000);
    const grid = await mount({
      columns,
      data: big,
      rowId: 'id',
      group: topPairs(9),
      filters: { tag: { kind: 'set', values: ['t1', 't2'] } },
    });
    grid.expandAll();
    await grid.whenIdle();
    const kept = firstBy(
      pairs(big.filter((row) => row.tag !== 't0')),
      (bucket) => bucket.sum,
      true,
      9,
    );
    const want = expected(kept, bySum(true));
    expect(grid.filteredRowCount).to.equal(want.ids.length);
    const groups: Array<[number, unknown, number, unknown]> = [];
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i);
      if (info?.kind === 'group') {
        groups.push([
          info.group.level,
          info.group.key,
          info.group.count,
          info.group.aggregates.units,
        ]);
      }
    }
    expect(groups).to.deep.equal(want.groups);
    expect(grid.getRowIds()).to.deep.equal(want.ids);
  });
});
