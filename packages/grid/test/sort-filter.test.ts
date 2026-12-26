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
