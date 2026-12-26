import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFilters, AeGridSortItem } from '../src/index';
import { cell, headerCells, mount, nextEvent, people, peopleColumns } from './helpers';
import type { Person } from './helpers';

const collator = new Intl.Collator(undefined, { numeric: true });
const empty = (value: unknown) => value === null || value === undefined || value === '';

/** A plain reference implementation: stable sort, empties last unless `nulls: 'first'`. */
function referenceSort(rows: Person[], sort: AeGridSortItem[]): string[] {
  const key = (row: Person, column: string): unknown => {
    const value = row[column as keyof Person];
    if (column === 'joined' && value) return Date.parse(value as string);
    if (column === 'active' && value !== null) return value ? 1 : 0;
    return value;
  };
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      for (const item of sort) {
        const x = key(a.row, item.column);
        const y = key(b.row, item.column);
        if (empty(x) && empty(y)) continue;
        if (empty(x) || empty(y)) {
          const last = item.nulls === 'first' ? -1 : 1;
          return empty(x) ? last : -last;
        }
        const order =
          typeof x === 'string' ? collator.compare(x, y as string) : (x as number) - (y as number);
        if (order !== 0) return item.direction === 'asc' ? order : -order;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.row.id);
}

const data = people(600);

async function sorted(sort: AeGridSortItem[]): Promise<AeGrid> {
  return mount({ columns: peopleColumns, data, rowId: 'id', sort });
}

async function filtered(filters: AeGridFilters, quickFilter = ''): Promise<string[]> {
  const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filters, quickFilter });
  return grid.getRowIds() as string[];
}

const ids = (predicate: (row: Person) => boolean) => data.filter(predicate).map((row) => row.id);

describe('ae-grid sorting', () => {
  it('sorts numbers, text, dates and booleans, with empty values last in both directions', async () => {
    for (const column of ['amount', 'name', 'joined', 'active', 'city']) {
      for (const direction of ['asc', 'desc'] as const) {
        const sort = [{ column, direction }];
        const grid = await sorted(sort);
        expect(grid.getRowIds(), `${column} ${direction}`).to.deep.equal(referenceSort(data, sort));
      }
    }
  });

  it('is stable and supports several keys and nulls first', async () => {
    const sort: AeGridSortItem[] = [
      { column: 'city', direction: 'asc' },
      { column: 'active', direction: 'desc', nulls: 'first' },
      { column: 'amount', direction: 'desc' },
    ];
    const grid = await sorted(sort);
    expect(grid.getRowIds()).to.deep.equal(referenceSort(data, sort));
    expect(grid.sort).to.deep.equal(sort);
    // The caller's rows are untouched.
    expect(data[0].id).to.equal('p0');
    expect(grid.data).to.equal(data);
  });

  it('collates text with the locale: case and accents next to their letters, digits numerically', async () => {
    const grid = await mount({
      columns: [{ id: 'v' }],
      data: ['item 10', 'b', 'item 2', 'A', 'É', 'a', 'e', 'Z'].map((v) => ({ v })),
      sort: [{ column: 'v', direction: 'asc' }],
    });
    const shown = Array.from({ length: 8 }, (_, i) => cell(grid, i, 1)?.textContent);
    expect(shown).to.deep.equal(['a', 'A', 'b', 'e', 'É', 'item 2', 'item 10', 'Z']);
  });

  it('sorts from the header with pointer and reports aria-sort and events', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const amount = headerCells(grid)[2];
    expect(amount.getAttribute('aria-sort')).to.equal('none');

    let event = nextEvent<{ sort: AeGridSortItem[]; source: string; rowCount: number }>(
      grid,
      'ae-grid-sort',
    );
    amount.click();
    await grid.whenIdle();
    expect((await event).detail).to.deep.equal({
      sort: [{ column: 'amount', direction: 'asc' }],
      rowCount: 600,
      source: 'user',
    });
    expect(headerCells(grid)[2].getAttribute('aria-sort')).to.equal('ascending');
    expect(grid.getRowIds()).to.deep.equal(
      referenceSort(data, [{ column: 'amount', direction: 'asc' }]),
    );

    amount.click();
    await grid.whenIdle();
    expect(headerCells(grid)[2].getAttribute('aria-sort')).to.equal('descending');

    // Shift+click adds a second key; aria-sort stays on the primary key only.
    headerCells(grid)[5].dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }),
    );
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([
      { column: 'amount', direction: 'desc' },
      { column: 'city', direction: 'asc' },
    ]);
    expect(headerCells(grid)[5].getAttribute('aria-sort')).to.equal('none');
    expect(headerCells(grid)[5].textContent).to.contain('2');

    event = nextEvent(grid, 'ae-grid-sort');
    amount.click();
    await grid.whenIdle();
    expect((await event).detail.sort).to.deep.equal([]);
    expect(grid.getRowIds(0, 3)).to.deep.equal(['p0', 'p1', 'p2']);
  });

  it('does not sort a column marked sortable: false', async () => {
    const grid = await mount({
      columns: [{ id: 'id', sortable: false }, { id: 'name' }],
      data,
      sort: [{ column: 'id', direction: 'desc' }],
    });
    expect(grid.sort).to.deep.equal([]);
    expect(headerCells(grid)[0].hasAttribute('aria-sort')).to.equal(false);
    headerCells(grid)[0].click();
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([]);
  });

  it('sorts and filters 200,000 typed-array rows off the main thread with the same result', async () => {
    const n = 200_000;
    const value = new Float64Array(n);
    const group = new Int32Array(n);
    const label: string[] = [];
    for (let i = 0; i < n; i++) {
      value[i] = (Math.imul(i + 1, 2654435761) >>> 0) % 5000;
      group[i] = i % 7;
      label.push(`n${value[i] % 300}`);
    }
    const grid = await mount({
      columns: [{ id: 'value', type: 'number' }, { id: 'group', type: 'number' }, { id: 'label' }],
      data: { columns: { value, group, label }, rowCount: n },
    });
    grid.sort = [
      { column: 'label', direction: 'asc' },
      { column: 'value', direction: 'desc' },
    ];
    grid.filters = { group: { kind: 'number', op: 'lt', value: 3 } };
    expect(grid.getAttribute('aria-busy')).to.equal(null);
    const done = grid.whenIdle();
    await grid.updateComplete;
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    await done;
    expect(grid.hasAttribute('aria-busy')).to.equal(false);

    const expected: number[] = [];
    for (let i = 0; i < n; i++) if (group[i] < 3) expected.push(i);
    expected.sort((a, b) => collator.compare(label[a], label[b]) || value[b] - value[a] || a - b);
    expect(grid.rowCount).to.equal(expected.length);
    expect(grid.getRowIds(0, 500)).to.deep.equal(expected.slice(0, 500));
    expect(grid.getRowIds(expected.length - 500)).to.deep.equal(expected.slice(-500));
    // The caller's typed arrays are still usable (not transferred away).
    expect(value.length).to.equal(n);
    expect(cell(grid, 0, 1)?.textContent).to.equal(String(value[expected[0]]));
  });
});

describe('ae-grid text columns in the Worker', () => {
  const n = 60_000;
  const words = ['alpha', 'Bravo', 'charlie', 'Delta', 'écho', 'item'];
  const url: Array<string | null> = [];
  const tag: Array<string | null> = [];
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    // Unique, URL-like, with digit runs of different lengths and mixed case.
    url.push(
      h % 97 === 0
        ? null
        : `https://www.${words[h % 6]}.example.com/Item-${h % 5000}/${i.toString(36)}?ref=${h % 13}`,
    );
    // Few distinct values, some of which only differ by case.
    tag.push(h % 53 === 0 ? null : `${words[h % 6]}${h % 4 === 0 ? '' : ` ${h % 12}`}`);
  }
  const columns = [
    { id: 'url' },
    { id: 'urlBinary', field: 'url', collation: 'binary' as const },
    { id: 'urlLocale', field: 'url', collation: 'locale' as const },
    { id: 'tag' },
  ];
  const make = () => mount({ columns, data: { columns: { url, tag }, rowCount: n } });

  /** Reference order: empties last, then the comparison, then source order. */
  function order(values: Array<string | null>, compare: (a: string, b: string) => number) {
    return Array.from({ length: n }, (_, i) => i).sort((a, b) => {
      const x = values[a];
      const y = values[b];
      if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
      return compare(x, y) || a - b;
    });
  }

  it('sorts unique and repeated strings by each collation exactly like a reference sort', async () => {
    const grid = await make();
    const binary = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const cases: Array<[string, Array<string | null>, (a: string, b: string) => number]> = [
      ['url', url, new Intl.Collator(undefined, { numeric: true }).compare],
      ['urlBinary', url, binary],
      ['urlLocale', url, new Intl.Collator(undefined).compare],
      ['tag', tag, new Intl.Collator(undefined, { numeric: true }).compare],
    ];
    for (const [column, values, compare] of cases) {
      grid.sort = [{ column, direction: 'asc' }];
      await grid.whenIdle();
      expect(grid.getRowIds(), column).to.deep.equal(order(values, compare));
    }
    grid.sort = [{ column: 'url', direction: 'desc' }];
    await grid.whenIdle();
    const descending = order(url, (a, b) => -cases[0][2](a, b));
    expect(grid.getRowIds(0, 300)).to.deep.equal(descending.slice(0, 300));
  });

  it('filters unique and repeated strings like a reference filter', async () => {
    const grid = await make();
    const check = async (
      filters: AeGridFilters,
      values: Array<string | null>,
      keep: (value: string | null) => boolean,
    ) => {
      grid.filters = filters;
      await grid.whenIdle();
      const expected: number[] = [];
      for (let i = 0; i < n; i++) if (keep(values[i])) expected.push(i);
      expect(grid.getRowIds(), JSON.stringify(filters)).to.deep.equal(expected);
    };
    const lower = (value: string | null) => (value ?? '').toLowerCase();
    await check({ url: { kind: 'text', op: 'contains', value: 'ITEM-12' } }, url, (v) =>
      lower(v).includes('item-12'),
    );
    await check(
      { url: { kind: 'text', op: 'contains', value: 'ITEM-12', caseSensitive: true } },
      url,
      () => false,
    );
    await check({ url: { kind: 'text', op: 'endsWith', value: 'ref=7' } }, url, (v) =>
      lower(v).endsWith('ref=7'),
    );
    await check({ url: { kind: 'text', op: 'notContains', value: 'bravo' } }, url, (v) =>
      v === null ? true : !lower(v).includes('bravo'),
    );
    await check({ url: { kind: 'text', op: 'blank' } }, url, (v) => v === null);
    await check({ tag: { kind: 'text', op: 'equals', value: 'BRAVO 3' } }, tag, (v) =>
      v === null ? false : lower(v) === 'bravo 3',
    );
    await check(
      { tag: { kind: 'text', op: 'startsWith', value: 'Bravo', caseSensitive: true } },
      tag,
      (v) => (v ?? '').startsWith('Bravo'),
    );
    await check({ tag: { kind: 'text', op: 'notEquals', value: 'item' } }, tag, (v) =>
      v === null ? true : lower(v) !== 'item',
    );
    await check({ tag: { kind: 'text', op: 'notBlank' } }, tag, (v) => v !== null);
  });
});

describe('ae-grid without a usable Worker', () => {
  const n = 60_000;
  const value = new Float64Array(n);
  for (let i = 0; i < n; i++) value[i] = (i * 7919) % n;
  const expected = Array.from({ length: n }, (_, i) => i).sort((a, b) => value[b] - value[a]);

  async function sortWith(FakeWorker: unknown): Promise<string[]> {
    const realWorker = window.Worker;
    const realWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (message: string) => warnings.push(String(message));
    (window as unknown as { Worker: unknown }).Worker = FakeWorker;
    try {
      const grid = await mount({
        columns: [{ id: 'value', type: 'number' }],
        data: { columns: { value }, rowCount: n },
      });
      grid.sort = [{ column: 'value', direction: 'desc' }];
      await grid.whenIdle();
      expect(grid.getRowIds(0, 50)).to.deep.equal(expected.slice(0, 50));
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
    } finally {
      window.Worker = realWorker;
      console.warn = realWarn;
    }
    return warnings.filter((message) => message.includes('main thread'));
  }

  it('falls back to the main thread when the Worker cannot be created', async () => {
    const warnings = await sortWith(
      class {
        constructor() {
          throw new Error('blocked by policy');
        }
      },
    );
    expect(warnings.length).to.equal(1);
  });

  it('finishes the pending request on the main thread when the Worker fails', async () => {
    const warnings = await sortWith(
      class {
        onerror: ((event: Event) => void) | null = null;
        postMessage(message: { t: string }) {
          if (message.t === 'run') setTimeout(() => this.onerror?.(new Event('error')), 0);
        }
        terminate() {}
      },
    );
    expect(warnings.length).to.be.at.most(1);
  });
});

describe('ae-grid filtering', () => {
  it('applies text filters', async () => {
    const name = (row: Person) => (row.name ?? '').toLowerCase();
    expect(await filtered({ name: { kind: 'text', op: 'contains', value: 'A' } })).to.deep.equal(
      ids((row) => name(row).includes('a')),
    );
    expect(
      await filtered({ name: { kind: 'text', op: 'equals', value: 'Ada', caseSensitive: true } }),
    ).to.deep.equal(ids((row) => row.name === 'Ada'));
    expect(
      await filtered({ name: { kind: 'text', op: 'startsWith', value: 'item' } }),
    ).to.deep.equal(ids((row) => name(row).startsWith('item')));
    expect(await filtered({ name: { kind: 'text', op: 'endsWith', value: 'E' } })).to.deep.equal(
      ids((row) => name(row).endsWith('e')),
    );
    expect(await filtered({ name: { kind: 'text', op: 'notContains', value: 'o' } })).to.deep.equal(
      ids((row) => !name(row).includes('o')),
    );
    expect(await filtered({ name: { kind: 'text', op: 'blank' } })).to.deep.equal(
      ids((row) => row.name === null),
    );
    expect(await filtered({ name: { kind: 'text', op: 'notBlank' } })).to.deep.equal(
      ids((row) => row.name !== null),
    );
  });

  it('applies number filters', async () => {
    const has = (row: Person): row is Person & { amount: number } => row.amount !== null;
    expect(await filtered({ amount: { kind: 'number', op: 'gt', value: 20 } })).to.deep.equal(
      ids((row) => has(row) && row.amount > 20),
    );
    expect(await filtered({ amount: { kind: 'number', op: 'lte', value: 0 } })).to.deep.equal(
      ids((row) => has(row) && row.amount <= 0),
    );
    expect(
      await filtered({ amount: { kind: 'number', op: 'between', value: 5, valueTo: 10 } }),
    ).to.deep.equal(ids((row) => has(row) && row.amount >= 5 && row.amount <= 10));
    expect(await filtered({ amount: { kind: 'number', op: 'equals', value: 3.5 } })).to.deep.equal(
      ids((row) => row.amount === 3.5),
    );
    expect(
      await filtered({ amount: { kind: 'number', op: 'notEquals', value: 3.5 } }),
    ).to.deep.equal(ids((row) => row.amount !== 3.5));
    expect(await filtered({ amount: { kind: 'number', op: 'blank' } })).to.deep.equal(
      ids((row) => row.amount === null),
    );
  });

  it('applies date filters, treating a date without time as the whole day', async () => {
    const at = (row: Person) => (row.joined ? Date.parse(row.joined) : NaN);
    expect(
      await filtered({ joined: { kind: 'date', op: 'before', value: '2024-03-01' } }),
    ).to.deep.equal(ids((row) => at(row) < Date.parse('2024-03-01')));
    expect(
      await filtered({ joined: { kind: 'date', op: 'after', value: '2024-10-15' } }),
    ).to.deep.equal(ids((row) => at(row) > Date.parse('2024-10-15')));
    expect(
      await filtered({ joined: { kind: 'date', op: 'equals', value: '2024-05-09' } }),
    ).to.deep.equal(ids((row) => row.joined === '2024-05-09'));
    expect(
      await filtered({
        joined: { kind: 'date', op: 'between', value: '2024-02-01', valueTo: '2024-02-29' },
      }),
    ).to.deep.equal(ids((row) => !!row.joined && row.joined.startsWith('2024-02')));
  });

  it('applies set filters to text, boolean and empty values', async () => {
    expect(await filtered({ city: { kind: 'set', values: ['Oslo', 'Pune'] } })).to.deep.equal(
      ids((row) => row.city === 'Oslo' || row.city === 'Pune'),
    );
    expect(await filtered({ active: { kind: 'set', values: [true, null] } })).to.deep.equal(
      ids((row) => row.active !== false),
    );
    expect(await filtered({ city: { kind: 'set', values: [] } })).to.deep.equal([]);
  });

  it('combines column filters and the quick filter', async () => {
    expect(
      await filtered(
        {
          city: { kind: 'set', values: ['Lima'] },
          amount: { kind: 'number', op: 'gte', value: 0 },
        },
        'ADA',
      ),
    ).to.deep.equal(
      ids(
        (row) =>
          row.city === 'Lima' &&
          row.amount !== null &&
          row.amount >= 0 &&
          (row.name ?? '').toLowerCase().includes('ada'),
      ),
    );
    // Every word must match somewhere in the row.
    expect(await filtered({}, 'oslo bob')).to.deep.equal(
      ids((row) => row.city === 'Oslo' && (row.name ?? '').toLowerCase() === 'bob'),
    );
    expect(await filtered({}, 'p59')).to.deep.equal(ids((row) => row.id.startsWith('p59')));
  });

  it('accepts numbers, numeric strings and BigInts as number filter operands', async () => {
    const same = async (operand: unknown, value: number) => {
      const filters = { amount: { kind: 'number', op: 'gte', value: operand } } as AeGridFilters;
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filters });
      expect(grid.getRowIds(), String(operand)).to.deep.equal(
        ids((row) => row.amount !== null && row.amount >= value),
      );
      return grid.filters.amount;
    };
    expect(await same(12, 12)).to.deep.equal({ kind: 'number', op: 'gte', value: 12 });
    expect(await same('12', 12)).to.deep.equal({ kind: 'number', op: 'gte', value: 12 });
    expect(await same(' 12.50 ', 12.5)).to.deep.equal({ kind: 'number', op: 'gte', value: 12.5 });
    expect(await same('1.2e1', 12)).to.deep.equal({ kind: 'number', op: 'gte', value: 12 });
    expect(await same(BigInt(12), 12)).to.deep.equal({ kind: 'number', op: 'gte', value: 12 });
    expect(
      await filtered({
        amount: { kind: 'number', op: 'between', value: '-3', valueTo: BigInt(4) },
      }),
    ).to.deep.equal(ids((row) => row.amount !== null && row.amount >= -3 && row.amount <= 4));
  });

  for (const n of [500, 60_000]) {
    it(`compares integers beyond 2^53 exactly in number filters (${n} rows)`, async () => {
      // Neighbouring 64-bit integers that all collapse to a handful of doubles.
      const base = BigInt('1234567890123456000');
      const big = new BigInt64Array(n);
      const text: Array<string | null> = [];
      for (let i = 0; i < n; i++) {
        big[i] = base + BigInt((Math.imul(i + 1, 2654435761) >>> 0) % 2000);
        text.push(i % 50 === 0 ? null : big[i].toString());
      }
      const grid = await mount({
        columns: [
          { id: 'big', type: 'number' },
          { id: 'text', type: 'number' },
        ],
        data: { columns: { big, text }, rowCount: n },
      });
      const run = async (column: 'big' | 'text', filter: Record<string, unknown>) => {
        grid.filters = { [column]: { kind: 'number', ...filter } } as AeGridFilters;
        await grid.whenIdle();
        return grid.getRowIds() as number[];
      };
      const where = (column: 'big' | 'text', keep: (value: bigint) => boolean, empty = false) => {
        const out: number[] = [];
        for (let i = 0; i < n; i++) {
          if (column === 'text' && text[i] === null ? empty : keep(big[i])) out.push(i);
        }
        return out;
      };
      const a = big[7];
      const b = a + BigInt(300);
      for (const column of ['big', 'text'] as const) {
        for (const operand of [a.toString(), a]) {
          expect(await run(column, { op: 'equals', value: operand })).to.deep.equal(
            where(column, (v) => v === a),
          );
          expect(await run(column, { op: 'notEquals', value: operand })).to.deep.equal(
            where(column, (v) => v !== a, true),
          );
          expect(await run(column, { op: 'lt', value: operand })).to.deep.equal(
            where(column, (v) => v < a),
          );
          expect(await run(column, { op: 'lte', value: operand })).to.deep.equal(
            where(column, (v) => v <= a),
          );
          expect(await run(column, { op: 'gt', value: operand })).to.deep.equal(
            where(column, (v) => v > a),
          );
          expect(await run(column, { op: 'gte', value: operand })).to.deep.equal(
            where(column, (v) => v >= a),
          );
          expect(await run(column, { op: 'between', value: operand, valueTo: b })).to.deep.equal(
            where(column, (v) => v >= a && v <= b),
          );
        }
        // A plain number operand still works against the big column.
        expect(await run(column, { op: 'lt', value: 5 })).to.deep.equal([]);
        expect((await run(column, { op: 'gt', value: 5 })).length).to.equal(
          where(column, () => true).length,
        );
      }
      expect(where('big', (v) => v === a).length).to.be.greaterThan(0);

      // The filter model stays plain JSON and restores the same rows.
      grid.filters = { big: { kind: 'number', op: 'between', value: a, valueTo: b } };
      await grid.whenIdle();
      const view = JSON.parse(JSON.stringify(grid.view));
      expect(view.filters.big).to.deep.equal({
        kind: 'number',
        op: 'between',
        value: a.toString(),
        valueTo: b.toString(),
      });
      const rowsBefore = grid.getRowIds();
      grid.filters = {};
      await grid.whenIdle();
      grid.view = view;
      await grid.whenIdle();
      expect(grid.view).to.deep.equal(view);
      expect(grid.getRowIds()).to.deep.equal(rowsBefore);
    });
  }

  it('lets no row pass a filter it cannot understand, and says so', async () => {
    const original = console.warn;
    const warnings: string[] = [];
    console.warn = (message: string) => warnings.push(String(message));
    try {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const bad: unknown[] = [
        { kind: 'number', op: 'gt', value: 'ten' },
        { kind: 'number', op: 'between', value: 1 },
        { kind: 'number', op: 'near', value: 1 },
        { kind: 'number', op: 'equals', value: '0x10' },
        { kind: 'number', op: 'equals', value: '9'.repeat(1000) },
        { kind: 'range', min: 1 },
        'amount > 3',
        7,
      ];
      for (const filter of bad) {
        grid.filters = { amount: filter } as AeGridFilters;
        await grid.whenIdle();
        expect(grid.rowCount, JSON.stringify(filter)).to.equal(0);
        expect(grid.filters).to.deep.equal({ amount: { kind: 'invalid' } });
      }
      expect(warnings.some((message) => message.includes('no rows match'))).to.equal(true);
      grid.filters = { amount: null } as unknown as AeGridFilters;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(600);
      expect(grid.filters).to.deep.equal({});
    } finally {
      console.warn = original;
    }
  });

  for (const n of [700, 60_000]) {
    it(`matches the same rows as a plain reference for the quick filter (${n} rows)`, async () => {
      const words = ['Alpha', 'bravo', 'False alarm', 'truck', 'zulu', 'Tz', '2021', 'e'];
      const rowsData = Array.from({ length: n }, (_, i) => {
        const h = Math.imul(i + 1, 2654435761) >>> 0;
        return {
          id: i,
          word: h % 19 === 0 ? null : words[h % words.length],
          unique: `u${i.toString(36)}-${h % 977}`,
          count: h % 23 === 0 ? null : h % 40,
          price: (h % 100_000) / 8,
          tiny: h % 31 === 0 ? 1e21 : h % 37 === 0 ? -Infinity : (h % 7) / 1000,
          day:
            h % 29 === 0
              ? null
              : `2021-${String((h % 12) + 1).padStart(2, '0')}-${String((h % 28) + 1).padStart(2, '0')}`,
          stamp: new Date(1_600_000_000_000 + (h % 90_000_000) * 1000).toISOString(),
          flag: h % 17 === 0 ? null : h % 2 === 0,
        };
      });
      const columns = [
        { id: 'id', type: 'number' as const },
        { id: 'word' },
        { id: 'unique' },
        { id: 'count', type: 'number' as const },
        { id: 'price', type: 'number' as const },
        { id: 'tiny', type: 'number' as const },
        { id: 'day', type: 'date' as const },
        { id: 'stamp', type: 'date' as const },
        { id: 'flag', type: 'boolean' as const },
      ];
      // The text each column contributes, as documented: the raw value, not the formatted one.
      const cellTexts = rowsData.map((row) =>
        [
          String(row.id),
          row.word,
          row.unique,
          row.count === null ? null : String(row.count),
          String(row.price),
          String(row.tiny),
          row.day === null ? null : new Date(row.day).toISOString(),
          row.stamp,
          row.flag === null ? null : String(row.flag),
        ]
          .filter((value): value is string => value !== null)
          .map((value) => value.toLowerCase()),
      );
      const reference = (query: string) => {
        const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
        const out: number[] = [];
        for (let i = 0; i < n; i++) {
          if (tokens.every((token) => cellTexts[i].some((value) => value.includes(token)))) {
            out.push(i);
          }
        }
        return out;
      };
      const grid = await mount({ columns, data: rowsData, rowId: 'id' });
      const queries = [
        'bravo',
        'ALPHA',
        'ru',
        'als',
        'tru',
        'e',
        'tz',
        't',
        '2021',
        '2021-03',
        '03-1',
        ':46',
        '.000z',
        '12.5',
        '0.006',
        'e+21',
        'infinity',
        '-inf',
        '77',
        'u1 9',
        'bravo 2021-0 true',
        'alpha false 3',
        'zulu nothing',
        'u2f',
      ];
      for (const query of queries) {
        grid.quickFilter = query;
        await grid.whenIdle();
        expect(grid.getRowIds(), `"${query}"`).to.deep.equal(reference(query));
      }
      expect(reference('ru').length).to.be.greaterThan(0);
      expect(reference('2021-03').length).to.be.greaterThan(0);
    });
  }

  it('reports filter changes and shows the empty state when nothing matches', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const event = nextEvent<Record<string, unknown>>(grid, 'ae-grid-filter');
    grid.quickFilter = 'no such thing';
    await grid.whenIdle();
    expect((await event).detail).to.deep.equal({
      filters: {},
      quickFilter: 'no such thing',
      rowCount: 0,
      totalRowCount: 600,
      source: 'api',
    });
    expect(grid.rowCount).to.equal(0);
    expect(grid.getAttribute('aria-rowcount')).to.equal('1');
    expect(grid.shadowRoot?.querySelector('[part="empty"]')).to.not.equal(null);
    grid.quickFilter = '';
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(600);
  });
});
