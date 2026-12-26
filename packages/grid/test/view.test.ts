import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridView } from '../src/index';
import { cell, headerCells, mount, people, peopleColumns, rows, texts, viewport } from './helpers';

const data = people(300);

const custom: AeGridView = {
  sort: [
    { column: 'city', direction: 'desc' },
    { column: 'amount', direction: 'asc', nulls: 'first' },
  ],
  filters: {
    name: { kind: 'text', op: 'notBlank' },
    amount: { kind: 'number', op: 'between', value: -5, valueTo: 30 },
    joined: { kind: 'date', op: 'after', value: '2024-02-01' },
    active: { kind: 'set', values: [true, null] },
  },
  quickFilter: 'a',
  columnOrder: ['city', 'id', 'name', 'amount', 'joined', 'active'],
  columnWidths: { id: 70, name: 200, amount: 110, joined: 130, active: 90, city: 110 },
  pinned: { left: ['name'], right: ['id'] },
  hidden: ['joined'],
};

describe('ae-grid view state', () => {
  it('reports a complete default view', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    expect(grid.view).to.deep.equal({
      sort: [],
      filters: {},
      quickFilter: '',
      columnOrder: ['id', 'name', 'amount', 'joined', 'active', 'city'],
      columnWidths: { id: 90, name: 140, amount: 110, joined: 130, active: 90, city: 110 },
      pinned: { left: [], right: [] },
      hidden: [],
    });
    expect(JSON.parse(JSON.stringify(grid.view))).to.deep.equal(grid.view);
  });

  it('round-trips: set view, read view, equal; and renders it', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.view = custom;
    await grid.whenIdle();
    expect(grid.view).to.deep.equal(custom);
    expect(grid.getView()).to.deep.equal(custom);
    // Visual order: left-pinned, unpinned in columnOrder, right-pinned; hidden columns are gone.
    expect(headerCells(grid).map((el) => el.getAttribute('data-column-id'))).to.deep.equal([
      'name',
      'city',
      'amount',
      'active',
      'id',
    ]);
    expect(grid.getAttribute('aria-colcount')).to.equal('5');
    expect(headerCells(grid)[0].getBoundingClientRect().width).to.equal(200);
    expect(grid.rowCount).to.be.greaterThan(0).and.lessThan(300);
  });

  it('restores the exact same view on a fresh grid', async () => {
    const first = await mount({ columns: peopleColumns, data, rowId: 'id', view: custom });
    const saved = JSON.stringify(first.view);
    const second = await mount({ columns: peopleColumns, data, rowId: 'id' });
    second.view = JSON.parse(saved);
    await second.whenIdle();
    expect(second.view).to.deep.equal(first.view);
    expect(second.getRowIds()).to.deep.equal(first.getRowIds());
    expect(rows(second).map((r) => texts(r))).to.deep.equal(rows(first).map((r) => texts(r)));
  });

  it('applies a view assigned before the columns', async () => {
    const grid = await mount({ view: custom, data, rowId: 'id', columns: peopleColumns });
    expect(grid.view).to.deep.equal(custom);
  });

  it('returns to the defaults for parts that are left out', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', view: custom });
    grid.view = { sort: [{ column: 'name', direction: 'asc' }] };
    await grid.whenIdle();
    expect(grid.view).to.deep.equal({
      sort: [{ column: 'name', direction: 'asc' }],
      filters: {},
      quickFilter: '',
      columnOrder: ['id', 'name', 'amount', 'joined', 'active', 'city'],
      columnWidths: { id: 90, name: 140, amount: 110, joined: 130, active: 90, city: 110 },
      pinned: { left: [], right: [] },
      hidden: [],
    });
    expect(grid.rowCount).to.equal(300);
  });

  it('reports view changes with their source, and stays quiet when nothing changed', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const changes: Array<{ reason: string; source: string; view: AeGridView }> = [];
    grid.addEventListener('ae-grid-view-change', (e) => changes.push((e as CustomEvent).detail));

    grid.view = grid.getView();
    await grid.whenIdle();
    expect(changes).to.deep.equal([]);

    grid.view = custom;
    await grid.whenIdle();
    expect(changes.length).to.equal(1);
    expect(changes[0].reason).to.equal('view');
    expect(changes[0].source).to.equal('api');
    expect(changes[0].view).to.deep.equal(custom);

    grid.view = grid.getView();
    await grid.whenIdle();
    expect(changes.length).to.equal(1);

    // Activating the header of the second sort key flips it and makes it the only key.
    headerCells(grid)[2].click();
    await grid.whenIdle();
    expect(changes.length).to.equal(2);
    expect(changes[1].reason).to.equal('sort');
    expect(changes[1].source).to.equal('user');
    expect(changes[1].view.sort).to.deep.equal([
      { column: 'amount', direction: 'desc', nulls: 'first' },
    ]);

    grid.quickFilter = '';
    await grid.whenIdle();
    expect(changes[2].reason).to.equal('filter');
    expect(changes[2].view.quickFilter).to.equal('');
  });
});

describe('ae-grid hostile input', () => {
  const quiet = async (run: () => Promise<void>) => {
    const original = console.warn;
    const warnings: string[] = [];
    console.warn = (message: string) => warnings.push(String(message));
    try {
      await run();
    } finally {
      console.warn = original;
    }
    return warnings;
  };

  it('ignores or clamps bad column definitions without failing', async () => {
    let grid!: AeGrid;
    const warnings = await quiet(async () => {
      grid = await mount({
        columns: [
          null,
          42,
          'name',
          [],
          {},
          { id: '' },
          { id: 'ok', width: -50, minWidth: 'x', maxWidth: 1e12, type: 'money', pin: 'top' },
          { id: 'ok' },
          { id: 'huge', width: 1e9, align: 'justify', sortable: 'yes', hidden: 0 },
          { id: 'nan', width: NaN, format: { kind: 'number', maximumFractionDigits: 9999 } },
          { id: 'cur', type: 'number', format: { kind: 'currency', currency: '<script>' } },
          { id: 'fmt', type: 'number', format: 'currency' },
          { id: 'date', type: 'date', format: { kind: 'date', timeZone: 'Mars/Phobos' } },
          { id: 'fn', format: { kind: 'eval', code: 'alert(1)' }, render: () => '<b>x</b>' },
          { id: '__proto__', header: { toString: () => 'x' } },
          { id: 'constructor' },
        ] as never,
        data: [
          { ok: '<b>bold</b>', huge: 1, nan: 1.23456, cur: 5, fmt: 6, date: '2024-01-01', fn: 'f' },
        ],
      });
    });
    expect(warnings.length).to.be.greaterThan(5);
    expect(grid.view.columnOrder).to.deep.equal([
      'ok',
      'huge',
      'nan',
      'cur',
      'fmt',
      'date',
      'fn',
      '__proto__',
      'constructor',
    ]);
    const widths = grid.view.columnWidths as Record<string, number>;
    expect(widths.ok).to.equal(48);
    expect(widths.huge).to.equal(2000);
    expect(widths.nan).to.equal(150);
    const shown = (id: string) => {
      grid.scrollToColumn(id);
      return grid.getCellElement(0, id)?.textContent;
    };
    expect(['ok', 'huge', 'nan', 'cur', 'fmt', 'date', 'fn'].map(shown)).to.deep.equal([
      '<b>bold</b>',
      '1',
      '1.235',
      '5',
      '6',
      'Jan 1, 2024',
      'f',
    ]);
    expect(grid.shadowRoot?.querySelector('b')).to.equal(null);
    // Values that are objects or functions never reach the DOM as markup or code.
    expect(shown('__proto__')).to.equal('');
    expect(shown('constructor')).to.equal('');
    expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
  });

  it('caps the number of columns', async () => {
    let grid!: AeGrid;
    await quiet(async () => {
      grid = await mount({
        columns: Array.from({ length: 5000 }, (_, i) => ({ id: `c${i}`, width: 1e7 })),
        data: [{ c0: 1 }],
      });
    });
    expect(grid.getAttribute('aria-colcount')).to.equal('2000');
    expect(viewport(grid).scrollWidth).to.equal(4_000_000);
    expect(grid.shadowRoot?.querySelectorAll('[role="columnheader"]').length).to.be.lessThan(10);
  });

  it('survives values of the wrong kind for every JSON property', async () => {
    let grid!: AeGrid;
    await quiet(async () => {
      grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const bad: unknown[] = [
        null,
        undefined,
        42,
        'x',
        true,
        [],
        {},
        [[]],
        { a: { b: [] } },
        () => 1,
      ];
      for (const value of bad) {
        for (const key of [
          'columns',
          'data',
          'sort',
          'filters',
          'view',
          'quickFilter',
          'selectedRowIds',
        ]) {
          (grid as unknown as Record<string, unknown>)[key] = value;
          await grid.whenIdle();
        }
        (grid as unknown as Record<string, unknown>).rowHeight = value;
        (grid as unknown as Record<string, unknown>).selectionMode = value;
        (grid as unknown as Record<string, unknown>).locale = value;
        (grid as unknown as Record<string, unknown>).rowId = value;
        await grid.whenIdle();
      }
      grid.columns = peopleColumns;
      grid.data = data;
      grid.rowId = 'id';
      await grid.whenIdle();
    });
    expect(grid.rowCount).to.equal(300);
    expect(grid.rowHeight).to.equal(32);
    expect(texts(rows(grid)[0])[0]).to.equal('p0');
  });

  it('drops unknown ids and absurd sizes from a view and lets no row pass a filter it cannot read', async () => {
    let grid!: AeGrid;
    const warnings = await quiet(async () => {
      grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.view = {
        sort: [
          { column: 'ghost', direction: 'asc' },
          { column: 'name', direction: 'sideways' },
          { column: 'amount', direction: 'desc', nulls: 'middle' },
          { column: 'amount', direction: 'asc' },
          'name',
          null,
        ],
        filters: {
          ghost: { kind: 'text', op: 'contains', value: 'x' },
          name: { kind: 'regex', op: 'matches', value: '(a+)+$' },
          amount: { kind: 'number', op: 'gt', value: 'ten' },
          joined: { kind: 'date', op: 'before', value: 'not a date' },
          city: { kind: 'set', values: 'Oslo' },
          active: { kind: 'set', values: [true, { evil: 1 }, () => 1] },
          __proto__: { kind: 'text', op: 'contains', value: 'x' },
        },
        quickFilter: { toString: () => 'x' },
        columnOrder: ['city', 'ghost', 42, 'city', 'id'],
        columnWidths: { id: 1e15, name: -1, amount: 'wide', ghost: 100, city: Infinity },
        pinned: { left: 'id', right: ['ghost', 'city'] },
        hidden: ['ghost', 'name', null],
        selection: [{}, 'p1'],
      } as never;
      await grid.whenIdle();
    });
    expect(warnings.length).to.be.greaterThan(5);
    expect(grid.view).to.deep.equal({
      sort: [{ column: 'amount', direction: 'desc' }],
      // A filter for a real column that cannot be understood is kept as "invalid": it matches
      // no rows instead of silently leaving them unfiltered. Unknown columns are dropped.
      filters: {
        name: { kind: 'invalid' },
        amount: { kind: 'invalid' },
        joined: { kind: 'invalid' },
        city: { kind: 'invalid' },
        active: { kind: 'set', values: [true] },
      },
      quickFilter: '',
      columnOrder: ['city', 'id', 'name', 'amount', 'joined', 'active'],
      columnWidths: { city: 110, id: 2000, name: 48, amount: 110, joined: 130, active: 90 },
      pinned: { left: [], right: ['city'] },
      hidden: ['name'],
    });
    expect(grid.rowCount).to.equal(0);
    expect(grid.shadowRoot?.querySelector('[part="empty"]')).to.not.equal(null);

    // The view reads back as plain JSON and restores the same state; removing the unreadable
    // filters brings the rows back.
    const saved = JSON.parse(JSON.stringify(grid.view));
    await quiet(async () => {
      grid.view = saved;
      await grid.whenIdle();
    });
    expect(grid.view).to.deep.equal(saved);
    expect(grid.rowCount).to.equal(0);
    grid.filters = { active: { kind: 'set', values: [true] } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(data.filter((p) => p.active === true).length);
  });

  it('handles a huge quick filter and set filter quickly', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    await quiet(async () => {
      grid.quickFilter = 'a '.repeat(500_000);
      grid.filters = {
        city: { kind: 'set', values: Array.from({ length: 200_000 }, (_, i) => `v${i}`) },
      };
      await grid.whenIdle();
    });
    expect(grid.quickFilter.length).to.equal(1000);
    expect((grid.filters.city as { values: unknown[] }).values.length).to.equal(10_000);
    expect(grid.rowCount).to.equal(0);
  });
});
