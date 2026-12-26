import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridExpandEventDetail,
  AeGridGroupEventDetail,
  AeGridGroupInfo,
  AeGridView,
  AeGridViewChangeEventDetail,
} from '../src/index';
import {
  focused,
  mount,
  nextEvent,
  people,
  peopleColumns,
  press,
  root,
  row,
  rows,
} from './helpers';
import type { Person } from './helpers';

const data = people(600);

/** People columns with an aggregate on some of them. */
const columns = peopleColumns.map((col) =>
  col.id === 'amount'
    ? { ...col, aggregate: 'sum' as const }
    : col.id === 'joined'
      ? { ...col, aggregate: 'max' as const }
      : col,
);

/** Reference grouping: key -> rows, in order of first appearance. */
function groupBy<T, K>(list: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of list) {
    const k = key(item);
    const bucket = out.get(k);
    if (bucket) bucket.push(item);
    else out.set(k, [item]);
  }
  return out;
}

/**
 * Reference sum: the exact sum of the doubles as a rational number (BigInt, scaled by 2^120),
 * rounded once. Independent of the order of the values.
 */
function exactSum(values: readonly number[]): number {
  const view = new DataView(new ArrayBuffer(8));
  let total = 0n;
  for (const value of values) {
    if (value === 0) continue;
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0);
    const exponent = Number((bits >> 52n) & 0x7ffn);
    const mantissa = (bits & 0xfffffffffffffn) | (1n << 52n);
    const shift = exponent - 1075 + 120;
    if (shift < 0) throw new Error('reference: value too small for the fixed scale');
    total += (bits >> 63n ? -1n : 1n) * (mantissa << BigInt(shift));
  }
  return Number(total) / 2 ** 120;
}

const filled = (value: unknown): value is number =>
  typeof value === 'number' && !Number.isNaN(value);

/** Every displayed row, as `getRow` reports it. */
function displayed(grid: AeGrid) {
  const out = [];
  for (let i = 0; i < grid.rowCount; i++) out.push(grid.getRow(i));
  return out;
}

function groupsOf(grid: AeGrid): AeGridGroupInfo[] {
  const out: AeGridGroupInfo[] = [];
  for (const info of displayed(grid)) if (info?.kind === 'group') out.push(info.group);
  return out;
}

const byText = (a: string, b: string) =>
  new Intl.Collator(undefined, { numeric: true }).compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

describe('ae-grid grouping', () => {
  it('groups rows by one column, collapsed, with keys, counts and public read access', async () => {
    const grid = await mount({ columns, data, rowId: 'id', group: [{ column: 'city' }] });
    const reference = groupBy(data, (p) => p.city);
    const keys = [...reference.keys()].sort(byText);

    expect(grid.group).to.deep.equal([{ column: 'city' }]);
    expect(grid.rowCount).to.equal(keys.length);
    expect(grid.filteredRowCount).to.equal(600);
    expect(grid.totalRowCount).to.equal(600);
    expect(groupsOf(grid).map((g) => g.key)).to.deep.equal(keys);
    for (const [i, key] of keys.entries()) {
      const info = grid.getRow(i);
      expect(grid.getRowKind(i)).to.equal('group');
      expect(info?.kind).to.equal('group');
      expect(info?.rowId).to.equal(null);
      if (info?.kind !== 'group') throw new Error('expected a group row');
      expect(info.group).to.deep.include({
        column: 'city',
        key,
        path: [key],
        text: key,
        level: 0,
        count: reference.get(key)?.length,
        childCount: reference.get(key)?.length,
        expanded: false,
      });
    }
    expect(grid.getRowKind(keys.length)).to.equal(null);
    expect(grid.getRowIds()).to.deep.equal([]);
    // The DOM shows the same thing.
    expect(rows(grid).length).to.equal(keys.length);
    expect(row(grid, 0)?.textContent).to.contain(`City: ${keys[0]}`);
    expect(row(grid, 0)?.textContent).to.contain(`(${reference.get(keys[0])?.length})`);
  });

  it('expands a group into its rows, which keep the grid sort', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }],
      sort: [{ column: 'amount', direction: 'desc' }],
    });
    const lima = data.filter((p) => p.city === 'Lima');
    const expected = [
      ...lima.filter((p) => p.amount !== null).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)),
      ...lima.filter((p) => p.amount === null),
    ].map((p) => p.id);
    expect(grid.setRowExpanded(1, true)).to.equal(true);
    await grid.whenIdle();
    expect(grid.getRow(1)).to.have.nested.property('group.expanded', true);
    expect(grid.rowCount).to.equal(4 + lima.length);
    expect(grid.getRowIds()).to.deep.equal(expected);
    expect(grid.getRowKind(2)).to.equal('data');
    expect(grid.getRow(2)).to.deep.equal({
      rowId: expected[0],
      data: lima.find((p) => p.id === expected[0]),
    });
    expect(grid.indexOfRow(expected[3])).to.equal(5);
    expect(grid.getRowKind(2 + lima.length)).to.equal('group');
    // A data row is not a group row.
    expect(grid.setRowExpanded(2, false)).to.equal(false);
    grid.setRowExpanded(1, false);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    expect(grid.indexOfRow(expected[3])).to.equal(-1);
  });

  it('groups by several levels and reports the nesting', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }, { column: 'active' }, { column: 'name' }],
    });
    grid.expandAll();
    await grid.whenIdle();
    const all = displayed(grid);
    // Rebuild the nesting from the displayed rows and compare it with a reference.
    const seen = new Map<string, string[]>();
    const stack: AeGridGroupInfo[] = [];
    for (const info of all) {
      if (!info) throw new Error('missing row');
      if (info.kind === 'group') {
        stack.length = info.group.level;
        stack.push(info.group);
        expect(info.group.path).to.deep.equal(stack.map((g) => g.key));
        expect(info.group.column).to.equal(['city', 'active', 'name'][info.group.level]);
      } else if (!info.kind) {
        expect(stack.length).to.equal(3);
        const id = JSON.stringify(stack[2].path);
        seen.set(id, [...(seen.get(id) ?? []), String(info.rowId)]);
      }
    }
    const reference = groupBy(data, (p) => JSON.stringify([p.city, p.active, p.name]));
    expect(seen.size).to.equal(reference.size);
    for (const [id, list] of reference) {
      expect(seen.get(id), id).to.deep.equal(list.map((p) => p.id));
    }
    // Counts roll up: a group's count is the sum of its subgroups' counts.
    const groups = groupsOf(grid);
    for (const [i, group] of groups.entries()) {
      if (group.level === 2) continue;
      let sum = 0;
      let children = 0;
      for (let j = i + 1; j < groups.length && groups[j].level > group.level; j++) {
        if (groups[j].level === group.level + 1) {
          sum += groups[j].count;
          children++;
        }
      }
      expect(sum).to.equal(group.count);
      expect(children).to.equal(group.childCount);
    }
    expect(all.length).to.equal(600 + groups.length);
    // Empty keys form their own group, placed last.
    const actives = groups.filter((g) => g.level === 1 && g.path[0] === 'Kyiv').map((g) => g.key);
    expect(actives).to.deep.equal([false, null]);
    expect(
      groups.filter((g) => g.level === 1 && g.path[0] === 'Oslo').map((g) => g.key),
    ).to.deep.equal([true, null]);
    expect(groups.find((g) => g.key === null && g.level === 1)?.text).to.equal('(empty)');
  });

  it('applies filters before grouping', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }],
      filters: { amount: { kind: 'number', op: 'gt', value: 20 } },
      quickFilter: 'a',
    });
    const quick = (p: Person) =>
      Object.values(p).some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes('a'),
      );
    const passing = data.filter((p) => (p.amount ?? -Infinity) > 20 && quick(p));
    const reference = groupBy(passing, (p) => p.city);
    expect(grid.filteredRowCount).to.equal(passing.length);
    expect(groupsOf(grid).map((g) => [g.key, g.count])).to.deep.equal(
      [...reference.keys()].sort(byText).map((key) => [key, reference.get(key)?.length]),
    );
    const filter = nextEvent<{ rowCount: number; totalRowCount: number }>(grid, 'ae-grid-filter');
    grid.filters = { city: { kind: 'set', values: ['Oslo'] } };
    const detail = (await filter).detail;
    expect(detail.rowCount).to.equal(data.filter((p) => p.city === 'Oslo' && quick(p)).length);
    expect(detail.totalRowCount).to.equal(600);
    expect(grid.rowCount).to.equal(1);
  });

  it('orders groups by key direction, by the grid sort, by count and by an aggregate', async () => {
    const grid = await mount({ columns, data, rowId: 'id', group: [{ column: 'name' }] });
    const reference = groupBy(data, (p) => p.name);
    const named = [...reference.keys()].filter((k): k is string => k !== null).sort(byText);
    const keys = () => groupsOf(grid).map((g) => g.key);
    expect(keys()).to.deep.equal([...named, null]);

    grid.group = [{ column: 'name', direction: 'desc' }];
    await grid.whenIdle();
    expect(keys()).to.deep.equal([...named.slice().reverse(), null]);

    // Sorting the grouped column orders the groups; empty keys follow the sort's `nulls`.
    grid.group = [{ column: 'name' }];
    grid.sort = [{ column: 'name', direction: 'desc', nulls: 'first' }];
    await grid.whenIdle();
    expect(keys()).to.deep.equal([null, ...named.slice().reverse()]);
    grid.sort = [];

    grid.group = [{ column: 'name', orderBy: 'count', direction: 'desc' }];
    await grid.whenIdle();
    const byCount = [...named, null].sort(
      (a, b) => (reference.get(b)?.length ?? 0) - (reference.get(a)?.length ?? 0),
    );
    expect(keys()).to.deep.equal(byCount);
    expect(groupsOf(grid).map((g) => g.count)).to.deep.equal(
      byCount.map((k) => reference.get(k)?.length),
    );

    grid.group = [{ column: 'name', orderBy: 'aggregate', orderColumn: 'amount' }];
    await grid.whenIdle();
    const total = (k: string | null) =>
      (reference.get(k) ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0);
    const byTotal = [...named, null].sort((a, b) => total(a) - total(b));
    expect(keys()).to.deep.equal(byTotal);
    expect(grid.group).to.deep.equal([
      { column: 'name', orderBy: 'aggregate', orderColumn: 'amount' },
    ]);
  });

  it('orders nested levels independently and keeps rows with their groups', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [
        { column: 'city', orderBy: 'aggregate', orderColumn: 'amount', direction: 'desc' },
        { column: 'active', orderBy: 'count' },
      ],
      sort: [{ column: 'id', direction: 'desc' }],
    });
    grid.expandAll();
    await grid.whenIdle();
    const cities = groupBy(data, (p) => p.city);
    const sum = (list: Person[]) => list.reduce((s, p) => s + (p.amount ?? 0), 0);
    const cityOrder = [...cities.keys()].sort(
      (a, b) => sum(cities.get(b) ?? []) - sum(cities.get(a) ?? []),
    );
    const groups = groupsOf(grid);
    expect(groups.filter((g) => g.level === 0).map((g) => g.key)).to.deep.equal(cityOrder);
    const expectedIds: string[] = [];
    for (const city of cityOrder) {
      const inner = groupBy(cities.get(city) ?? [], (p) => p.active);
      // Ties in count keep key order: false, true, empty.
      const order = [false, true, null]
        .filter((k) => inner.has(k))
        .sort((a, b) => (inner.get(a)?.length ?? 0) - (inner.get(b)?.length ?? 0));
      expect(
        groups.filter((g) => g.level === 1 && g.path[0] === city).map((g) => g.key),
        city,
      ).to.deep.equal(order);
      for (const key of order) {
        expectedIds.push(
          ...(inner.get(key) ?? [])
            .map((p) => p.id)
            .sort((a, b) => -new Intl.Collator(undefined, { numeric: true }).compare(a, b)),
        );
      }
    }
    expect(grid.getRowIds()).to.deep.equal(expectedIds);
  });
});

describe('ae-grid aggregation', () => {
  const values = [3, -7.25, null, 12.5, NaN, 0, -0.5, undefined, '', 40, 1e15, -1e15, 2.75];
  const cities = ['a', 'b', 'a', 'c', 'b', 'a', 'c', 'a', 'b', 'b', 'a', 'c', 'c'];
  const labels = ['x', null, 'y', 'x', '', 'z', 'y', 'x', 'q', undefined, 'x', 'z', 'q'];
  const dates = [
    '2024-03-01',
    null,
    '2023-01-15',
    '2024-12-31',
    '2022-06-01',
    '',
    '2024-03-01',
    '2021-01-01',
    null,
    '2025-02-02',
    '2024-03-01',
    '2020-05-05',
    '2024-07-07',
  ];
  const list = values.map((v, i) => ({
    id: i,
    city: cities[i],
    v,
    v2: v,
    v3: v,
    v4: v,
    v5: v,
    v6: v,
    v7: v,
    v8: v,
    label: labels[i],
    label2: labels[i],
    label3: labels[i],
    when: dates[i],
    when2: dates[i],
  }));
  const number = (id: string, aggregate: string) => ({ id, type: 'number' as const, aggregate });
  const aggregateColumns = [
    { id: 'id', type: 'number' as const },
    { id: 'city' },
    number('v', 'sum'),
    number('v2', 'avg'),
    number('v3', 'min'),
    number('v4', 'max'),
    number('v5', 'count'),
    number('v6', 'countDistinct'),
    number('v7', 'first'),
    number('v8', 'last'),
    { id: 'label', aggregate: 'min' },
    { id: 'label2', aggregate: 'countDistinct' },
    { id: 'label3', aggregate: 'last' },
    { id: 'when', type: 'date' as const, aggregate: 'min' },
    { id: 'when2', type: 'date' as const, aggregate: 'max' },
  ];

  function reference(items: typeof list) {
    const numbers = items.map((r) => r.v).filter(filled);
    const texts = items.map((r) => r.label).filter((t): t is string => !!t);
    const whens = items.map((r) => r.when).filter((t): t is string => !!t);
    return {
      v: exactSum(numbers),
      v2: numbers.length ? exactSum(numbers) / numbers.length : null,
      v3: numbers.length ? Math.min(...numbers) : null,
      v4: numbers.length ? Math.max(...numbers) : null,
      v5: numbers.length,
      v6: new Set(numbers).size,
      v7: numbers.length ? numbers[0] : null,
      v8: numbers.length ? numbers[numbers.length - 1] : null,
      label: texts.length ? texts.slice().sort(byText)[0] : null,
      label2: new Set(texts).size,
      label3: texts.length ? texts[texts.length - 1] : null,
      when: whens.length ? whens.slice().sort()[0] : null,
      when2: whens.length ? whens.slice().sort()[whens.length - 1] : null,
    };
  }

  it('computes every aggregate per group and for the grand total, skipping empty cells', async () => {
    const grid = await mount({
      columns: aggregateColumns,
      data: list,
      group: [{ column: 'city' }],
      grandTotal: true,
    });
    expect(grid.rowCount).to.equal(4);
    for (const [i, city] of ['a', 'b', 'c'].entries()) {
      const info = grid.getRow(i);
      if (info?.kind !== 'group') throw new Error('expected a group row');
      expect(info.group.aggregates, city).to.deep.equal(
        reference(list.filter((r) => r.city === city)),
      );
    }
    const total = grid.getRow(3);
    expect(grid.getRowKind(3)).to.equal('total');
    if (total?.kind !== 'total') throw new Error('expected the total row');
    expect(total.count).to.equal(list.length);
    expect(total.aggregates).to.deep.equal(reference(list));
    // 1e15 - 1e15 cancels exactly: the sum is what is left of the small values.
    expect(total.aggregates.v).to.equal(3 - 7.25 + 12.5 - 0.5 + 40 + 2.75);
  });

  it('sums exactly: correctly rounded and independent of row order', async () => {
    const tricky = [
      0.1,
      0.2,
      0.3,
      1e16,
      1,
      -1e16,
      0.1,
      0.1,
      0.1,
      0.1,
      0.1,
      0.1,
      0.1,
      2 ** 53,
      1,
      1,
    ];
    const items = tricky.map((v, i) => ({ id: i, g: i % 2 ? 'odd' : 'even', v, w: v }));
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number' },
        { id: 'g' },
        { id: 'v', type: 'number', aggregate: 'sum' },
        { id: 'w', type: 'number', aggregate: 'avg' },
      ],
      data: items,
      group: [{ column: 'g' }],
      grandTotal: true,
    });
    const read = () =>
      displayed(grid).map((info) =>
        info?.kind === 'group'
          ? info.group.aggregates
          : info?.kind === 'total'
            ? info.aggregates
            : null,
      );
    const expected = [
      items.filter((r) => r.g === 'even'),
      items.filter((r) => r.g === 'odd'),
      items,
    ].map((part) => {
      const sum = exactSum(part.map((r) => r.v));
      return { v: sum, w: sum / part.length };
    });
    expect(read()).to.deep.equal(expected);
    // Plain left-to-right addition gets this one wrong; the exact sum does not.
    expect(expected[2].v).to.not.equal(tricky.reduce((a, b) => a + b, 0));
    expect(exactSum([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1])).to.equal(1);
    for (const sort of [
      [{ column: 'v', direction: 'asc' as const }],
      [{ column: 'v', direction: 'desc' as const }],
      [{ column: 'id', direction: 'desc' as const }],
    ]) {
      grid.sort = sort;
      await grid.whenIdle();
      expect(read(), JSON.stringify(sort)).to.deep.equal(expected);
    }
  });

  it('sums integers beyond 2^53 exactly as BigInt', async () => {
    const n = 2000;
    const big = new BigInt64Array(n);
    const digits: string[] = [];
    const key: string[] = [];
    for (let i = 0; i < n; i++) {
      big[i] = (i % 3 === 0 ? -1n : 1n) * (9007199254740993n + BigInt(i) * 1000000007n);
      digits.push((90071992547409930000n + BigInt(i)).toString());
      key.push(`k${i % 4}`);
    }
    const grid = await mount({
      columns: [
        { id: 'key' },
        { id: 'big', type: 'number', aggregate: 'sum' },
        { id: 'digits', type: 'number', aggregate: 'sum' },
        { id: 'bigMax', field: 'big', type: 'number', aggregate: 'max' },
        { id: 'bigAvg', field: 'big', type: 'number', aggregate: 'avg' },
      ],
      data: { columns: { key, big, digits }, rowCount: n },
      group: [{ column: 'key' }],
      grandTotal: true,
    });
    for (let g = 0; g < 4; g++) {
      let sum = 0n;
      let text = 0n;
      let max = -(2n ** 63n);
      let count = 0;
      for (let i = g; i < n; i += 4) {
        sum += big[i];
        text += BigInt(digits[i]);
        if (big[i] > max) max = big[i];
        count++;
      }
      const info = grid.getRow(g);
      if (info?.kind !== 'group') throw new Error('expected a group row');
      expect(info.group.aggregates.big, `sum k${g}`).to.equal(sum);
      expect(info.group.aggregates.digits, `digit strings k${g}`).to.equal(text);
      expect(info.group.aggregates.bigMax, `max k${g}`).to.equal(max);
      expect(info.group.aggregates.bigAvg, `avg k${g}`).to.equal(Number(sum) / count);
    }
    const total = grid.getRow(4);
    if (total?.kind !== 'total') throw new Error('expected the total row');
    expect(total.aggregates.big).to.equal(big.reduce((a, b) => a + b, 0n));
    // The total row shows the exact digits.
    expect(row(grid, 4)?.textContent).to.contain(String(total.aggregates.big));
  });

  it('defines aggregates of nothing: sum 0, count 0, everything else null', async () => {
    const grid = await mount({
      columns: aggregateColumns,
      data: [
        { id: 1, city: 'a' },
        { id: 2, city: 'a', v: NaN, v2: null, label: '' },
      ],
      group: [{ column: 'city' }],
    });
    const info = grid.getRow(0);
    if (info?.kind !== 'group') throw new Error('expected a group row');
    expect(info.group.aggregates).to.deep.equal({
      v: 0,
      v2: null,
      v3: null,
      v4: null,
      v5: 0,
      v6: 0,
      v7: null,
      v8: null,
      label: null,
      label2: 0,
      label3: null,
      when: null,
      when2: null,
    });
  });

  it('handles infinities and groups by exact big-integer keys', async () => {
    const ids = [
      9007199254740993n,
      9007199254740992n,
      9007199254740993n,
      5n,
      5,
      '90071992547409930',
    ];
    const grid = await mount({
      columns: [
        { id: 'big', type: 'number' },
        { id: 'v', type: 'number', aggregate: 'sum' },
        { id: 'w', field: 'v', type: 'number', aggregate: 'avg' },
      ],
      data: ids.map((big, i) => ({ big, v: [Infinity, 2, 3, -Infinity, Infinity, -Infinity][i] })),
      group: [{ column: 'big' }],
      grandTotal: true,
    });
    // 2^53 and 2^53 + 1 are different groups; 5n and 5 are the same one.
    expect(
      displayed(grid).map((info) =>
        info?.kind === 'group'
          ? [info.group.key, info.group.count, info.group.aggregates.v, info.group.aggregates.w]
          : info?.kind === 'total'
            ? ['total', info.count, info.aggregates.v, info.aggregates.w]
            : null,
      ),
    ).to.deep.equal([
      [5, 2, null, null],
      ['9007199254740992', 1, 2, 2],
      ['9007199254740993', 2, Infinity, Infinity],
      ['90071992547409930', 1, -Infinity, -Infinity],
      ['total', 6, null, null],
    ]);
    grid.setGroupExpanded(['9007199254740993'], true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(7);
    expect(grid.view.expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [['9007199254740993']],
    });
  });

  it('shows formatted aggregates under their columns and a total row without grouping', async () => {
    const grid = await mount({
      columns: [
        { id: 'id', width: 90 },
        { id: 'city', width: 110 },
        {
          id: 'amount',
          header: 'Amount',
          type: 'number',
          width: 120,
          aggregate: 'sum',
          format: { kind: 'currency', currency: 'USD' },
        },
        { id: 'name', header: 'Name', width: 140, aggregate: 'countDistinct' },
      ],
      data,
      rowId: 'id',
      locale: 'en-US',
      grandTotal: true,
    });
    // No groups: every row, then the total.
    expect(grid.group).to.deep.equal([]);
    expect(grid.rowCount).to.equal(601);
    expect(grid.filteredRowCount).to.equal(600);
    expect(grid.getRowIds().length).to.equal(600);
    expect(grid.getRowKind(599)).to.equal('data');
    expect(grid.getRowKind(600)).to.equal('total');
    const sum = data.reduce((s, p) => s + (p.amount ?? 0), 0);
    const names = new Set(data.map((p) => p.name).filter(Boolean)).size;
    expect(grid.getRow(600)).to.deep.equal({
      kind: 'total',
      rowId: null,
      data: null,
      count: 600,
      aggregates: { amount: sum, name: names },
    });
    grid.scrollToRow(600);
    await grid.whenIdle();
    const totalRow = row(grid, 600) as HTMLElement;
    expect(totalRow.getAttribute('part')).to.equal('row total-row');
    const value = totalRow.querySelector(
      '[part="group-value"][data-column-id="amount"]',
    ) as HTMLElement;
    expect(value.textContent).to.equal(
      `Amount sum: ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(sum)}`,
    );
    expect(totalRow.querySelector('[part="group-label"]')?.textContent).to.equal('Total');
    expect(totalRow.querySelector('[part="group-count"]')?.textContent).to.equal('(600)');
    // The value sits exactly under its column.
    const header = root(grid).querySelector(
      '[role="columnheader"][data-column-id="amount"]',
    ) as HTMLElement;
    expect(value.getBoundingClientRect().left).to.equal(header.getBoundingClientRect().left);
    expect(value.getBoundingClientRect().width).to.equal(120);

    grid.group = [{ column: 'city' }];
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(5);
    const oslo = data.filter((p) => p.city === 'Oslo');
    const osloRow = rows(grid).find((el) => el.textContent?.includes('city: Oslo')) as HTMLElement;
    expect(
      osloRow.querySelector('[part="group-value"][data-column-id="name"]')?.textContent,
    ).to.equal(`Name distinct count: ${new Set(oslo.map((p) => p.name).filter(Boolean)).size}`);
    grid.grandTotal = false;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    expect(grid.getRowKind(3)).to.equal('group');
  });
});

describe('ae-grid group expansion and view state', () => {
  it('expands and collapses through methods and reports each change', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }, { column: 'active' }],
    });
    const counts = groupBy(data, (p) => p.city);
    let expand = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    let change = nextEvent<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    grid.setGroupExpanded(['Lima'], true);
    expect((await expand).detail).to.deep.equal({
      rowIndex: 1,
      path: ['Lima'],
      expanded: true,
      rowCount: 4 + 2,
      source: 'api',
    });
    const changed = (await change).detail;
    expect(changed.reason).to.equal('expand');
    expect(changed.source).to.equal('api');
    expect(changed.view.expansion).to.deep.equal({ default: 'collapsed', toggled: [['Lima']] });

    grid.setGroupExpanded(['Lima', false], true);
    await grid.whenIdle();
    const limaFalse = (counts.get('Lima') ?? []).filter((p) => p.active === false).length;
    expect(grid.rowCount).to.equal(6 + limaFalse);
    expect(grid.view.expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [['Lima'], ['Lima', false]],
    });

    expand = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    grid.expandAll();
    expect((await expand).detail).to.deep.equal({
      rowIndex: -1,
      path: null,
      expanded: true,
      rowCount: 600 + groupsOf(grid).length,
      source: 'api',
    });
    expect(grid.view.expansion).to.deep.equal({ default: 'expanded', toggled: [] });
    expect(groupsOf(grid).every((g) => g.expanded)).to.equal(true);

    // Collapsing one group while all are expanded is the exception now.
    grid.setGroupExpanded(['Oslo'], false);
    await grid.whenIdle();
    expect(grid.view.expansion).to.deep.equal({ default: 'expanded', toggled: [['Oslo']] });
    expect(grid.rowCount).to.equal(600 - (counts.get('Oslo')?.length ?? 0) + groupsOf(grid).length);

    change = nextEvent<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    grid.collapseAll();
    expect((await change).detail.view.expansion).to.equal(undefined);
    expect(grid.rowCount).to.equal(4);
    // Nothing changes, nothing is reported.
    let fired = 0;
    grid.addEventListener('ae-grid-expand', () => fired++);
    grid.collapseAll();
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    expect(fired).to.equal(0);
  });

  it('reports group changes and keeps expansion through sorting and filtering', async () => {
    const grid = await mount({ columns, data, rowId: 'id' });
    const event = nextEvent<AeGridGroupEventDetail>(grid, 'ae-grid-group');
    const change = nextEvent<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    grid.group = [{ column: 'city' }];
    expect((await event).detail).to.deep.equal({
      group: [{ column: 'city' }],
      rowCount: 4,
      source: 'api',
    });
    expect((await change).detail.reason).to.equal('group');
    grid.setGroupExpanded(['Pune'], true);
    await grid.whenIdle();
    const pune = data.filter((p) => p.city === 'Pune');
    grid.sort = [{ column: 'amount', direction: 'asc' }];
    grid.filters = { name: { kind: 'text', op: 'notBlank' } };
    await grid.whenIdle();
    const info = grid.getRow(3);
    expect(info).to.have.nested.property('group.key', 'Pune');
    expect(info).to.have.nested.property('group.expanded', true);
    expect(grid.rowCount).to.equal(4 + pune.filter((p) => p.name !== null).length);
    // A group that is filtered away comes back in the state it was left in.
    grid.filters = { city: { kind: 'set', values: ['Oslo'] } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(1);
    grid.filters = {};
    await grid.whenIdle();
    expect(grid.getRow(3)).to.have.nested.property('group.expanded', true);
    // Other group columns: the remembered groups no longer apply.
    grid.group = [{ column: 'active' }];
    await grid.whenIdle();
    expect(grid.view.expansion).to.equal(undefined);
    let fired = 0;
    grid.addEventListener('ae-grid-group', () => fired++);
    grid.group = [{ column: 'active' }];
    await grid.whenIdle();
    expect(fired).to.equal(0);
    grid.group = [];
    await grid.whenIdle();
    expect(fired).to.equal(1);
    expect(grid.rowCount).to.equal(600);
    expect(grid.getAttribute('role')).to.equal('grid');
  });

  it('keeps expansion across new data and ignores calls while the groups are stale', async () => {
    const grid = await mount({ columns, data, rowId: 'id', group: [{ column: 'city' }] });
    grid.setGroupExpanded(['Oslo'], true);
    await grid.whenIdle();
    const before = grid.rowCount;
    const half = data.slice(0, 300);
    grid.data = half;
    // Nothing is grouped until the pipeline has run for the new rows.
    expect(grid.setRowExpanded(0, true)).to.equal(false);
    expect(grid.getRow(0)).to.equal(null);
    await grid.whenIdle();
    expect(grid.rowCount).to.be.lessThan(before);
    expect(grid.rowCount).to.equal(4 + half.filter((p) => p.city === 'Oslo').length);
    expect(grid.getRow(2)).to.have.nested.property('group.expanded', true);
    grid.data = [];
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(0);
    expect(root(grid).querySelector('[part="empty"]')).to.not.equal(null);
    grid.data = data;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(before);
  });

  it('round-trips grouping, expansion and the total row through the view', async () => {
    const custom: AeGridView = {
      sort: [{ column: 'amount', direction: 'desc' }],
      filters: { name: { kind: 'text', op: 'notBlank' } },
      quickFilter: '',
      columnOrder: ['id', 'name', 'amount', 'joined', 'active', 'city'],
      columnWidths: { id: 90, name: 140, amount: 110, joined: 130, active: 90, city: 110 },
      pinned: { left: [], right: [] },
      hidden: ['city'],
      group: [{ column: 'city', orderBy: 'count', direction: 'desc' }, { column: 'active' }],
      expansion: { default: 'collapsed', toggled: [['Kyiv'], ['Kyiv', null], ['Oslo']] },
      grandTotal: true,
    };
    const grid = await mount({ columns, data, rowId: 'id' });
    // The default view has none of the grouping keys.
    expect(grid.view).to.not.have.any.keys('group', 'expansion', 'grandTotal');
    grid.view = custom;
    await grid.whenIdle();
    expect(grid.view).to.deep.equal(custom);
    expect(JSON.parse(JSON.stringify(grid.view))).to.deep.equal(custom);
    expect(grid.group).to.deep.equal(custom.group);
    expect(grid.grandTotal).to.equal(true);

    const second = await mount({ columns, data, rowId: 'id' });
    second.view = JSON.parse(JSON.stringify(grid.view));
    await second.whenIdle();
    expect(second.view).to.deep.equal(grid.view);
    expect(second.rowCount).to.equal(grid.rowCount);
    expect(displayed(second)).to.deep.equal(displayed(grid));
    expect(rows(second).map((el) => el.textContent)).to.deep.equal(
      rows(grid).map((el) => el.textContent),
    );
    const open = groupsOf(grid)
      .filter((g) => g.expanded)
      .map((g) => g.path);
    expect(open).to.have.deep.members([['Kyiv'], ['Kyiv', null], ['Oslo']]);

    // A view applied before columns and data, and a view without grouping resets it.
    const third = await mount({ view: custom, columns, data, rowId: 'id' });
    expect(third.view).to.deep.equal(custom);
    third.view = { sort: [] };
    await third.whenIdle();
    expect(third.group).to.deep.equal([]);
    expect(third.grandTotal).to.equal(false);
    expect(third.rowCount).to.equal(600);
    expect(third.view).to.not.have.any.keys('group', 'expansion', 'grandTotal');
  });

  it('keeps the remembered expansion bounded', async () => {
    const n = 5000;
    const items = Array.from({ length: n }, (_, i) => ({ id: i, key: `k${i}` }));
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number' },
        { id: 'key', collation: 'binary' },
      ],
      data: items,
      group: [{ column: 'key' }],
    });
    expect(grid.rowCount).to.equal(n);
    for (let i = 0; i < 2500; i++) grid.setGroupExpanded([`k${i}`], true);
    await grid.whenIdle();
    const toggled = grid.view.expansion?.toggled ?? [];
    expect(toggled.length).to.equal(2000);
    // The oldest were dropped from memory, not from the screen.
    expect(toggled[0]).to.deep.equal(['k500']);
    expect(grid.rowCount).to.equal(n + 2500);
    // A stored view cannot exceed the cap either.
    grid.view = {
      group: [{ column: 'key' }],
      expansion: { toggled: items.map((item) => [item.key]) },
    };
    await grid.whenIdle();
    expect(grid.view.expansion?.toggled?.length).to.equal(2000);
    expect(grid.rowCount).to.equal(n + 2000);
  });
});

describe('ae-grid grouping keyboard, pointer and accessibility', () => {
  const setup = () =>
    mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }, { column: 'active' }],
      grandTotal: true,
    });

  it('follows the treegrid keyboard pattern on group rows', async () => {
    const grid = await setup();
    grid.focusCell(1, 'id');
    expect(focused(grid)).to.deep.equal([3, 1]);
    const groupRow = row(grid, 1) as HTMLElement;
    expect(groupRow.getAttribute('aria-expanded')).to.equal('false');

    // ArrowRight opens a closed group; again moves to its first child.
    const expand = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    expect(press(grid, 'ArrowRight')).to.equal(false);
    expect((await expand).detail).to.deep.include({ rowIndex: 1, expanded: true, source: 'user' });
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('true');
    expect(focused(grid)).to.deep.equal([3, 1]);
    press(grid, 'ArrowRight');
    expect(focused(grid)).to.deep.equal([4, 1]);
    expect(grid.getRow(2)).to.have.nested.property('group.path').deep.equal(['Lima', false]);

    // Enter and Space toggle.
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(row(grid, 2)?.getAttribute('aria-expanded')).to.equal('true');
    expect(focused(grid)).to.deep.equal([4, 1]);
    press(grid, ' ');
    await grid.whenIdle();
    expect(row(grid, 2)?.getAttribute('aria-expanded')).to.equal('false');
    press(grid, ' ');
    await grid.whenIdle();

    // Into the rows and back: ArrowLeft on the first cell of a data row goes to its group.
    press(grid, 'ArrowDown');
    expect(grid.getRowKind(3)).to.equal('data');
    expect(focused(grid)).to.deep.equal([5, 1]);
    press(grid, 'ArrowRight');
    expect(focused(grid)).to.deep.equal([5, 2]);
    press(grid, 'ArrowLeft');
    expect(focused(grid)).to.deep.equal([5, 1]);
    press(grid, 'ArrowLeft');
    expect(focused(grid)).to.deep.equal([4, 1]);

    // ArrowLeft closes an open group; on a closed group it moves to the parent.
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(row(grid, 2)?.getAttribute('aria-expanded')).to.equal('false');
    expect(focused(grid)).to.deep.equal([4, 1]);
    press(grid, 'ArrowLeft');
    expect(focused(grid)).to.deep.equal([3, 1]);
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('false');
    // A closed outermost group: nothing left to do, and the key is still consumed.
    expect(press(grid, 'ArrowLeft')).to.equal(false);
    expect(focused(grid)).to.deep.equal([3, 1]);
    expect(grid.rowCount).to.equal(5);

    // The other keys still navigate, and Tab is not trapped.
    press(grid, 'End', { ctrlKey: true });
    expect(grid.activeCell?.rowIndex).to.equal(4);
    expect(grid.activeCell?.rowId).to.equal(null);
    expect(root(grid).activeElement?.textContent).to.contain('Total');
    press(grid, 'ArrowUp');
    expect(focused(grid)).to.deep.equal([5, 1]);
    expect(press(grid, 'Tab')).to.equal(true);
    expect(root(grid).querySelectorAll('[tabindex="0"]').length).to.equal(1);
  });

  it('mirrors the arrow keys in right-to-left layouts', async () => {
    const grid = await setup();
    grid.dir = 'rtl';
    grid.focusCell(0, 'id');
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(row(grid, 0)?.getAttribute('aria-expanded')).to.equal('true');
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(row(grid, 0)?.getAttribute('aria-expanded')).to.equal('false');
  });

  it('keeps focus on a sensible row when groups close around it', async () => {
    const grid = await setup();
    grid.expandAll();
    await grid.whenIdle();
    const target = grid.indexOfRow('p17');
    grid.focusCell(target, 'name');
    expect(grid.activeCell?.rowId).to.equal('p17');
    const city = data[17].city;
    // Groups above open and close: the focused row keeps focus.
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    expect(grid.activeCell?.rowId).to.equal('p17');
    expect(root(grid).activeElement?.textContent).to.equal(data[17].name ?? '');
    // Its own group closes: focus moves to the group row that now hides it.
    grid.setGroupExpanded([city], false);
    await grid.whenIdle();
    const active = grid.activeCell;
    expect(active?.rowId).to.equal(null);
    expect(grid.getRow(active?.rowIndex ?? -1)).to.have.nested.property('group.key', city);
    expect(root(grid).activeElement).to.equal(grid.getCellElement(active?.rowIndex ?? -1, 'name'));
    expect(root(grid).activeElement?.textContent).to.contain(`City: ${city}`);
    grid.collapseAll();
    await grid.whenIdle();
    expect(root(grid).activeElement?.textContent).to.contain(`City: ${city}`);
    grid.expandAll();
    await grid.whenIdle();
    expect(root(grid).activeElement?.textContent).to.contain(`City: ${city}`);
    expect(document.activeElement).to.equal(grid);
  });

  it('toggles with the pointer on the chevron and by double click', async () => {
    const grid = await setup();
    const toggle = () => row(grid, 0)?.querySelector('[part="group-toggle"]') as HTMLElement;
    const down = (el: Element) =>
      el.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
      );
    const expand = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    down(toggle());
    expect((await expand).detail).to.deep.include({ rowIndex: 0, expanded: true, source: 'user' });
    await grid.whenIdle();
    expect(row(grid, 0)?.getAttribute('aria-expanded')).to.equal('true');
    expect(focused(grid)).to.deep.equal([2, 1]);
    // Pressing the label focuses the row without toggling.
    down(row(grid, 1)?.querySelector('[part="group-label"]') as HTMLElement);
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([3, 1]);
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('false');
    row(grid, 1)
      ?.querySelector('[part="group-label"]')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('true');
    down(toggle());
    await grid.whenIdle();
    expect(row(grid, 0)?.getAttribute('aria-expanded')).to.equal('false');
  });

  it('still toggles by double click after the grid was removed and inserted again', async () => {
    const grid = await setup();
    const parent = grid.parentElement as HTMLElement;
    grid.remove();
    parent.append(grid);
    await grid.whenIdle();
    const label = () => row(grid, 1)?.querySelector('[part="group-label"]') as HTMLElement;
    const before = row(grid, 1)?.getAttribute('aria-expanded');
    expect(before).to.equal('false');
    label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('true');
    label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('false');
  });

  it('keeps the group label in view while scrolling sideways', async () => {
    const wideColumns = [
      { id: 'city', width: 300 },
      ...Array.from({ length: 30 }, (_, i) => ({
        id: `n${i}`,
        field: 'amount',
        type: 'number' as const,
        width: 160,
        aggregate: 'sum' as const,
      })),
    ];
    const grid = await mount({ columns: wideColumns, data, group: [{ column: 'city' }] });
    const box = grid.getBoundingClientRect();
    const label = () => row(grid, 0)?.querySelector('[part="group-lead"]') as HTMLElement;
    expect(label().getBoundingClientRect().left).to.be.closeTo(box.left + 1, 1);
    const element = grid.scrollElement as HTMLElement;
    element.scrollLeft = 2000;
    element.dispatchEvent(new Event('scroll'));
    await grid.whenIdle();
    expect(label().getBoundingClientRect().left).to.be.closeTo(box.left + 1, 1);
    expect(label().getBoundingClientRect().width).to.be.at.most(300);
    // Aggregates stay under their columns, also for columns that scrolled into view.
    const header = root(grid).querySelector(
      '[role="columnheader"][data-column-id="n14"]',
    ) as HTMLElement;
    const value = row(grid, 0)?.querySelector(
      '[part="group-value"][data-column-id="n14"]',
    ) as HTMLElement;
    expect(value.getBoundingClientRect().left).to.be.closeTo(
      header.getBoundingClientRect().left,
      0.5,
    );
    grid.setColumnWidth('city', 400);
    await grid.whenIdle();
    expect(value.isConnected).to.equal(false);
    const moved = row(grid, 0)?.querySelector(
      '[part="group-value"][data-column-id="n14"]',
    ) as HTMLElement;
    expect(moved.getBoundingClientRect().left).to.be.closeTo(
      header.getBoundingClientRect().left,
      0.5,
    );
  });

  it('exposes treegrid semantics on group rows and their rows', async () => {
    const grid = await setup();
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect(grid.getAttribute('aria-rowcount')).to.equal('6');
    const cities = [...groupBy(data, (p) => p.city).keys()].sort(byText);
    for (const [i, city] of cities.entries()) {
      const el = row(grid, i) as HTMLElement;
      expect(el.getAttribute('role')).to.equal('row');
      expect(el.getAttribute('aria-level')).to.equal('1');
      expect(el.getAttribute('aria-posinset')).to.equal(String(i + 1));
      expect(el.getAttribute('aria-setsize')).to.equal('4');
      expect(el.getAttribute('aria-expanded')).to.equal('false');
      expect(el.getAttribute('part')).to.equal('row group-row');
      const cell = el.querySelector('[role="gridcell"]') as HTMLElement;
      expect(cell.getAttribute('aria-colspan')).to.equal('6');
      expect(cell.textContent).to.contain(`City: ${city}`);
    }
    const total = row(grid, 4) as HTMLElement;
    expect(total.hasAttribute('aria-expanded')).to.equal(false);
    expect(total.hasAttribute('aria-level')).to.equal(false);

    grid.expandAll();
    await grid.whenIdle();
    const first = grid.getRow(1);
    if (first?.kind !== 'group') throw new Error('expected a group row');
    expect(row(grid, 0)?.getAttribute('aria-expanded')).to.equal('true');
    expect(row(grid, 1)?.getAttribute('aria-level')).to.equal('2');
    expect(row(grid, 1)?.getAttribute('aria-setsize')).to.equal('2');
    const dataRow = row(grid, 2) as HTMLElement;
    expect(dataRow.getAttribute('aria-level')).to.equal('3');
    expect(dataRow.getAttribute('aria-posinset')).to.equal('1');
    expect(dataRow.getAttribute('aria-setsize')).to.equal(String(first.group.count));
    expect(dataRow.hasAttribute('aria-expanded')).to.equal(false);
    expect(dataRow.getAttribute('part')).to.equal('row');
    expect(dataRow.querySelectorAll('[role="gridcell"]').length).to.equal(6);

    // Recycled row elements do not keep group attributes: collapse, then remove the grouping.
    grid.collapseAll();
    await grid.whenIdle();
    grid.group = [];
    grid.grandTotal = false;
    await grid.whenIdle();
    expect(grid.getAttribute('role')).to.equal('grid');
    for (const el of rows(grid)) {
      for (const name of ['aria-level', 'aria-expanded', 'aria-posinset', 'aria-setsize']) {
        expect(el.hasAttribute(name), name).to.equal(false);
      }
      expect(el.getAttribute('part')).to.equal('row');
      expect(el.classList.contains('group-row')).to.equal(false);
    }
  });

  it('passes axe collapsed, expanded, with a total row and with selection', async () => {
    const grid = await setup();
    await expect(grid).to.be.accessible();
    grid.expandAll();
    grid.selectionMode = 'multiple';
    grid.checkboxSelection = true;
    await grid.whenIdle();
    grid.selectAll();
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
    grid.group = [];
    await grid.whenIdle();
    grid.scrollToRow(600);
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
  });

  it('announces grouping and bulk expansion politely', async () => {
    const grid = await mount({ columns, data, rowId: 'id' });
    const live = () => document.querySelector('[data-ae-grid-announcer]')?.textContent;
    grid.group = [{ column: 'city' }, { column: 'active' }];
    await grid.whenIdle();
    expect(live()).to.equal('Grouped by City, then Active');
    grid.expandAll();
    await grid.whenIdle();
    expect(live()).to.equal('All groups expanded');
    grid.collapseAll();
    await grid.whenIdle();
    expect(live()).to.equal('All groups collapsed');
    grid.group = [];
    await grid.whenIdle();
    expect(live()).to.equal('Grouping cleared');
  });

  it('selects all filtered rows, also those inside collapsed groups', async () => {
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      group: [{ column: 'city' }],
      selectionMode: 'multiple',
      checkboxSelection: true,
      filters: { name: { kind: 'text', op: 'notBlank' } },
    });
    const passing = data.filter((p) => p.name !== null).length;
    grid.selectAll();
    expect(grid.selectedCount).to.equal(passing);
    const check = () =>
      root(grid)
        .querySelector('[role="columnheader"] [role="checkbox"]')
        ?.getAttribute('aria-checked');
    await grid.whenIdle();
    expect(check()).to.equal('true');
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    expect(row(grid, 1)?.getAttribute('aria-selected')).to.equal('true');
    expect(row(grid, 0)?.hasAttribute('aria-selected')).to.equal(false);
    // Space on a group row toggles the group, not a selection.
    grid.focusCell(0, 'id');
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.selectedCount).to.equal(passing);
    expect(grid.rowCount).to.equal(4);
    grid.clearSelection();
    expect(check()).to.equal('false');
  });
});

describe('ae-grid grouping with hostile input', () => {
  it('ignores or clamps bad group, aggregate, expansion and total values', async () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (message: string) => warnings.push(String(message));
    try {
      const hostile: unknown[] = [
        'nope',
        42,
        { column: 'city' },
        [{ column: 'missing' }, { column: 7 }, null, [], { column: 'city' }, { column: 'city' }],
        [{ column: 'city', orderBy: 'evil', direction: 'sideways', orderColumn: {} }],
        [{ column: 'city', orderBy: 'aggregate', orderColumn: 'name' }],
        [{ column: 'city', orderBy: 'aggregate' }],
        [{ column: '__proto__' }, { column: 'constructor' }],
        Array.from({ length: 5000 }, () => ({ column: 'city' })),
      ];
      const grid = await mount({
        columns: [
          ...peopleColumns.slice(0, 5),
          { id: 'city', aggregate: 'sum' },
          { id: 'x1', field: 'amount', type: 'number', aggregate: 'median' },
          { id: 'x2', field: 'amount', type: 'number', aggregate: { fn: 'sum' } },
          { id: 'x3', field: 'joined', type: 'date', aggregate: 'avg' },
        ],
        data,
        rowId: 'id',
      });
      for (const value of hostile) {
        (grid as unknown as { group: unknown }).group = value;
        await grid.whenIdle();
        const group = grid.group;
        expect(group.length, JSON.stringify(value)?.slice(0, 80)).to.be.at.most(1);
        for (const item of group) expect(item).to.deep.equal({ column: 'city' });
        expect(grid.rowCount).to.equal(group.length ? 4 : 600);
      }
      // No column kept an invalid aggregate.
      (grid as unknown as { group: unknown }).group = ['city'];
      await grid.whenIdle();
      expect(grid.getRow(0)).to.have.nested.property('group.aggregates').deep.equal({});

      // More levels than allowed: the first eight are used.
      const many = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}` }));
      const wide = await mount({
        columns: many,
        data: [Object.fromEntries(many.map((col) => [col.id, 1]))],
        group: many.map((col) => ({ column: col.id })),
      });
      expect(wide.group.length).to.equal(8);
      wide.expandAll();
      await wide.whenIdle();
      expect(wide.rowCount).to.equal(9);

      const badViews: unknown[] = [
        { group: 'city', expansion: 'all', grandTotal: 'yes' },
        { group: [{ column: 'city' }], expansion: { default: 'open', toggled: 'Oslo' } },
        {
          group: [{ column: 'city' }],
          expansion: {
            toggled: [
              'Oslo',
              [],
              [{}],
              [['Oslo']],
              [NaN],
              ['x'.repeat(5000)],
              Array(50).fill('Oslo'),
              ['Nowhere'],
              ['Oslo', 'too', 'deep'],
              ['Oslo'],
            ],
          },
        },
        {
          group: [{ column: 'city' }],
          expansion: { toggled: [[1], [true], [null]] },
          grandTotal: 1,
        },
      ];
      for (const view of badViews) {
        (grid as unknown as { view: unknown }).view = view;
        await grid.whenIdle();
        expect(grid.grandTotal).to.equal(false);
        expect(JSON.parse(JSON.stringify(grid.view))).to.deep.equal(grid.view);
      }
      (grid as unknown as { view: unknown }).view = badViews[2];
      await grid.whenIdle();
      // Only well-formed paths are kept; only the one that names a group opens something.
      expect(grid.view.expansion?.toggled).to.deep.equal([
        ['Nowhere'],
        ['Oslo', 'too', 'deep'],
        ['Oslo'],
      ]);
      expect(
        groupsOf(grid)
          .filter((g) => g.expanded)
          .map((g) => g.key),
      ).to.deep.equal(['Oslo']);

      // Methods with nonsense arguments do nothing.
      const before = grid.rowCount;
      const loose = grid as unknown as Record<string, (...args: unknown[]) => unknown>;
      expect(loose.setRowExpanded(NaN, true)).to.equal(false);
      expect(loose.setRowExpanded(-1, true)).to.equal(false);
      expect(loose.setRowExpanded(1e9, true)).to.equal(false);
      expect(loose.setRowExpanded('0', true)).to.equal(false);
      loose.setGroupExpanded('Oslo', true);
      loose.setGroupExpanded([{}], true);
      loose.setGroupExpanded(null, true);
      expect(loose.getRowKind(-1)).to.equal(null);
      expect(loose.getRowKind(1.5)).to.equal(null);
      expect(loose.getRow(1e9)).to.equal(null);
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(before);
      expect(warnings.length).to.be.greaterThan(5).and.lessThan(60);
    } finally {
      console.warn = original;
    }
  });

  it('shows group keys and aggregates as text, never as markup', async () => {
    const evil = '<img src=x onerror="window.__pwned = 1">';
    const grid = await mount({
      columns: [
        { id: 'k', header: '<b>K</b>' },
        { id: 'label', header: '<i>L</i>', aggregate: 'first' },
      ],
      data: [
        { k: evil, label: evil },
        { k: evil, label: '<script>window.__pwned = 1</script>' },
      ],
      group: [{ column: 'k' }],
      grandTotal: true,
    });
    expect(root(grid).querySelector('img, script, b, i')).to.equal(null);
    expect(row(grid, 0)?.querySelector('[part="group-label"]')?.textContent).to.equal(
      `<b>K</b>: ${evil}`,
    );
    expect(row(grid, 0)?.querySelector('[part="group-value"]')?.textContent).to.equal(
      `<i>L</i> first: ${evil}`,
    );
    expect((window as unknown as { __pwned?: number }).__pwned).to.equal(undefined);
    expect(grid.getRow(0)).to.have.nested.property('group.key', evil);
  });

  it('keeps groups apart that a collation would call equal, and merges equal numbers', async () => {
    const grid = await mount({
      columns: [{ id: 'zip' }, { id: 'n', type: 'number' }],
      data: [
        { zip: '01234', n: 1 },
        { zip: '1234', n: '1' },
        { zip: '01234', n: 1.0 },
        { zip: 1234, n: -0 },
        { zip: '', n: 0 },
        { zip: null, n: null },
      ],
      group: [{ column: 'zip' }],
    });
    expect(groupsOf(grid).map((g) => [g.key, g.count])).to.deep.equal([
      ['01234', 2],
      ['1234', 2],
      [null, 2],
    ]);
    grid.group = [{ column: 'n' }];
    await grid.whenIdle();
    expect(groupsOf(grid).map((g) => [g.key, g.count])).to.deep.equal([
      [0, 2],
      [1, 3],
      [null, 1],
    ]);
  });
});

describe('ae-grid grouping at one million rows', () => {
  const n = 1_000_000;
  const low = new Uint8Array(n);
  const high = new Uint32Array(n);
  const value = new Float64Array(n);
  const id = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    id[i] = i;
    low[i] = h % 7;
    high[i] = h % 400_000;
    // Quarter steps, positive and negative: every partial sum is exact in a double.
    value[i] = ((h >>> 8) % 4001) / 4 - 500;
  }
  const bigColumns = [
    { id: 'id', type: 'number' as const, width: 100 },
    { id: 'low', type: 'number' as const, width: 100 },
    { id: 'high', type: 'number' as const, width: 100 },
    { id: 'value', type: 'number' as const, width: 140, aggregate: 'sum' as const },
    { id: 'peak', field: 'value', type: 'number' as const, width: 140, aggregate: 'max' as const },
  ];
  const bigData = { columns: { id, low, high, value }, rowCount: n };

  function referenceBy(keys: ArrayLike<number>, size: number) {
    const count = new Uint32Array(size);
    const sum = new Float64Array(size);
    const max = new Float64Array(size).fill(-Infinity);
    for (let i = 0; i < n; i++) {
      const k = keys[i];
      count[k]++;
      sum[k] += value[i];
      if (value[i] > max[k]) max[k] = value[i];
    }
    return { count, sum, max };
  }

  /** Count pipeline runs handed to a Worker while `action` runs. */
  async function workerRuns(action: () => Promise<void>): Promise<number> {
    const original = Worker.prototype.postMessage;
    let runs = 0;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      if ((args[0] as { t?: string })?.t === 'run') runs++;
      return (original as (...rest: unknown[]) => void).apply(this, args);
    } as typeof original;
    try {
      await action();
    } finally {
      Worker.prototype.postMessage = original;
    }
    return runs;
  }

  it('groups by a low-cardinality column and expands without running the pipeline again', async function () {
    this.timeout(120_000);
    let grid!: AeGrid;
    const initial = await workerRuns(async () => {
      grid = await mount({
        columns: bigColumns,
        data: bigData,
        group: [{ column: 'low' }],
        grandTotal: true,
        sort: [{ column: 'value', direction: 'desc' }],
      });
    });
    // The grouping itself is computed in the Worker.
    expect(initial).to.be.greaterThan(0);
    const reference = referenceBy(low, 7);
    expect(grid.rowCount).to.equal(8);
    expect(grid.filteredRowCount).to.equal(n);
    for (let k = 0; k < 7; k++) {
      const info = grid.getRow(k);
      if (info?.kind !== 'group') throw new Error('expected a group row');
      expect(info.group.key).to.equal(k);
      expect(info.group.count).to.equal(reference.count[k]);
      expect(info.group.aggregates).to.deep.equal({
        value: reference.sum[k],
        peak: reference.max[k],
      });
    }
    const total = grid.getRow(7);
    if (total?.kind !== 'total') throw new Error('expected the total row');
    expect(total.count).to.equal(n);
    expect(total.aggregates.value).to.equal(reference.sum.reduce((a, b) => a + b, 0));

    const runs = await workerRuns(async () => {
      grid.setRowExpanded(3, true);
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(8 + reference.count[3]);
      expect(root(grid).querySelectorAll('[part~="row"]').length).to.be.lessThan(60);
      // The rows of the group, largest value first.
      const first = grid.getRow(4);
      expect(first?.data?.low).to.equal(3);
      expect(first?.data?.value).to.equal(reference.max[3]);
      grid.scrollToRow(4 + reference.count[3] - 1);
      await grid.whenIdle();
      expect(grid.getRow(3 + reference.count[3])?.data?.low).to.equal(3);
      expect(grid.getRowKind(4 + reference.count[3])).to.equal('group');
      expect(root(grid).querySelectorAll('[part~="row"]').length).to.be.lessThan(60);
      grid.expandAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(n + 8);
      grid.focusCell(n + 7, 'id');
      expect(root(grid).activeElement?.textContent).to.contain('Total');
      expect(grid.indexOfRow(123_456)).to.be.greaterThan(0);
      grid.collapseAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(8);
    });
    expect(runs).to.equal(0);
  });

  it('groups by a high-cardinality column into hundreds of thousands of groups', async function () {
    this.timeout(120_000);
    const grid = await mount({
      columns: bigColumns,
      data: bigData,
      group: [{ column: 'high' }],
      grandTotal: true,
    });
    const reference = referenceBy(high, 400_000);
    let groups = 0;
    for (let k = 0; k < 400_000; k++) if (reference.count[k]) groups++;
    expect(groups).to.be.greaterThan(300_000);
    expect(grid.rowCount).to.equal(groups + 1);
    expect(root(grid).querySelectorAll('[part~="row"]').length).to.be.lessThan(60);
    // Every group, in key order, against the reference.
    let seen = 0;
    for (let i = 0; i < groups; i += 1) {
      const info = grid.getRow(i);
      if (info?.kind !== 'group') throw new Error(`expected a group row at ${i}`);
      const k = info.group.key as number;
      if (i % 997 === 0 || i > groups - 50) {
        expect(info.group.count, `count ${k}`).to.equal(reference.count[k]);
        expect(info.group.aggregates, `aggregates ${k}`).to.deep.equal({
          value: reference.sum[k],
          peak: reference.max[k],
        });
      }
      seen += info.group.count;
    }
    expect(seen).to.equal(n);

    const runs = await workerRuns(async () => {
      grid.scrollToRow(groups - 1);
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part~="row"]').length).to.be.lessThan(60);
      grid.setRowExpanded(200_000, true);
      await grid.whenIdle();
      const info = grid.getRow(200_000);
      if (info?.kind !== 'group') throw new Error('expected a group row');
      expect(grid.rowCount).to.equal(groups + 1 + info.group.count);
      expect(grid.getRow(200_001)?.data?.high).to.equal(info.group.key);
      grid.expandAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(n + groups + 1);
      grid.focusCell(n + groups - 1, 'value');
      press(grid, 'ArrowDown');
      expect(root(grid).activeElement?.textContent).to.contain('Total');
      expect(root(grid).querySelectorAll('[part~="row"]').length).to.be.lessThan(60);
      grid.collapseAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(groups + 1);
    });
    expect(runs).to.equal(0);

    // Ordering hundreds of thousands of groups by an aggregate, and a second level.
    grid.group = [
      { column: 'high', orderBy: 'aggregate', orderColumn: 'value', direction: 'desc' },
    ];
    await grid.whenIdle();
    let best = -Infinity;
    for (let k = 0; k < 400_000; k++)
      if (reference.count[k] && reference.sum[k] > best) best = reference.sum[k];
    expect(grid.getRow(0)).to.have.nested.property('group.aggregates.value', best);
    grid.group = [{ column: 'low' }, { column: 'high' }];
    grid.filters = { value: { kind: 'number', op: 'gte', value: 0 } };
    await grid.whenIdle();
    let passing = 0;
    for (let i = 0; i < n; i++) if (value[i] >= 0) passing++;
    expect(grid.filteredRowCount).to.equal(passing);
    expect(grid.rowCount).to.equal(8);
    expect(groupsOf(grid).reduce((sum, g) => sum + g.count, 0)).to.equal(passing);
  });
});
