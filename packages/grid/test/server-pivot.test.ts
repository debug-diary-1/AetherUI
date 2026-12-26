import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridGroupKey, AeGridPivot, AeGridPivotEventDetail } from '../src/index';
import { headerCells, press, root } from './helpers';
import { announced, filtered, pivotOf, sales, serverGrid, settle } from './server-fake';
import type { Row } from './server-fake';

const PIVOT: AeGridPivot = {
  rows: [{ column: 'region' }, { column: 'country' }],
  columns: [{ column: 'year' }],
  values: [{ column: 'qty', aggregate: 'sum' }],
};

/** The row element of a view row (a pivot has header rows above the column headers). */
const row = (grid: AeGrid, index: number) =>
  grid.getCellElement(index, 'pivot:rows')?.closest('[role="row"]') as HTMLElement;

const idOf = (keys: AeGridGroupKey[], value = 'qty:sum') =>
  `pivot:${JSON.stringify(keys)}:${value}`;

/** What the grid shows: the label and the cells of each row, by generated column id. */
function shown(grid: AeGrid): Array<Record<string, unknown> | string> {
  const out: Array<Record<string, unknown> | string> = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    out.push(info && info.data ? { level: info.tree?.level ?? 0, ...info.data } : '…');
  }
  return out;
}

/** The same from the table. */
function expectedRows(table: Row[], pivot: AeGridPivot, open: AeGridGroupKey[][] = []) {
  const result = pivotOf(table, pivot);
  const out: Array<Record<string, unknown>> = [];
  const isOpen = (path: AeGridGroupKey[]) =>
    open.some((entry) => JSON.stringify(entry) === JSON.stringify(path));
  const cells = (values: Record<string, unknown>) => {
    const row: Record<string, unknown> = {};
    for (const column of result.columns) {
      const suffix = `${column.column}:${column.aggregate}`;
      row[column.total ? `pivot:total:${suffix}` : idOf(column.keys ?? [], suffix)] =
        values[column.field];
    }
    return row;
  };
  const visit = (keys: AeGridGroupKey[]): void => {
    for (const node of result.groups(keys)) {
      out.push({ level: keys.length, 'pivot:rows': String(node.key), ...cells(node.values) });
      if (isOpen([...keys, node.key])) visit([...keys, node.key]);
    }
  };
  visit([]);
  if (pivot.grandTotal) out.push({ level: 0, 'pivot:rows': 'Total', ...cells(result.total) });
  return out;
}

describe('ae-grid server-side pivot', () => {
  it('asks for the row groups and builds the columns the server names', async () => {
    const table = sales(800);
    const events: AeGridPivotEventDetail[] = [];
    const { grid, server } = await serverGrid(table, { pivot: true }, { pivot: PIVOT });
    grid.addEventListener('ae-grid-pivot', (event) => {
      events.push((event as CustomEvent<AeGridPivotEventDetail>).detail);
    });
    expect(server.requests.length).to.equal(1);
    expect(server.requests[0].pivot).to.deep.equal(PIVOT);
    expect(server.requests[0].groupKeys).to.deep.equal([]);
    expect(server.requests[0].pivotSort).to.deep.equal([]);
    expect(grid.getPivotColumns().map((column) => column.id)).to.deep.equal([
      'pivot:rows',
      idOf([2021]),
      idOf([2022]),
      idOf([2023]),
    ]);
    expect(grid.getPivotColumns()[1]).to.deep.equal({
      id: idOf([2021]),
      kind: 'value',
      keys: [2021],
      column: 'qty',
      aggregate: 'sum',
      header: '2021 / Qty (sum)',
    });
    expect(shown(grid)).to.deep.equal(expectedRows(table, PIVOT));
    expect(grid.pivot).to.deep.equal(PIVOT);
    // The header shows the keys above the value columns.
    const groupCells = [...root(grid).querySelectorAll('[part~="header-group-cell"]')].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(groupCells).to.include.members(['Year', '2021', '2022', '2023']);
    expect(headerCells(grid).map((cell) => cell.textContent?.trim())).to.deep.equal([
      'Region / Country',
      'Qty (sum)',
      'Qty (sum)',
      'Qty (sum)',
    ]);
    // A cell shows the number the server computed.
    const first = expectedRows(table, PIVOT)[0];
    expect(grid.getCellElement(0, idOf([2022]))?.textContent).to.equal(String(first[idOf([2022])]));
    expect(grid.getCellElement(0, 'pivot:rows')?.textContent).to.equal(first['pivot:rows']);
    await settle(grid, server);
  });

  it('reports the pivot once its columns are known', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(table, { pivot: true }, {});
    const events: AeGridPivotEventDetail[] = [];
    grid.addEventListener('ae-grid-pivot', (event) => {
      events.push((event as CustomEvent<AeGridPivotEventDetail>).detail);
    });
    grid.pivot = PIVOT;
    await settle(grid, server);
    const last = events[events.length - 1];
    expect(last.pivot).to.deep.equal(PIVOT);
    expect(last.columnCount).to.equal(3);
    expect(last.totalColumnCount).to.equal(3);
    expect(last.truncated).to.equal(false);
    expect(last.rowCount).to.equal(4);
    expect(announced()).to.equal('Pivot: 4 rows, 3 value columns');
    grid.pivot = null;
    await settle(grid, server);
    expect(events[events.length - 1].pivot).to.equal(null);
    expect(grid.getPivotColumns()).to.deep.equal([]);
    expect(grid.rowCount).to.equal(300);
    expect(grid.getRow(0)?.rowId).to.equal('s0');
    expect(headerCells(grid).length).to.equal(7);
  });

  it('loads the row groups of a row group when it is opened', async () => {
    const table = sales(800);
    const { grid, server } = await serverGrid(table, { pivot: true }, { pivot: PIVOT });
    const regions = pivotOf(table, PIVOT).groups([]);
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect((row(grid, 1) as HTMLElement).getAttribute('aria-expanded')).to.equal('false');
    expect(grid.getCellElement(1, 'pivot:rows')?.getAttribute('data-tree')).to.equal('closed');
    grid.focusCell(1, 'pivot:rows');
    await grid.whenIdle();
    press(grid, 'ArrowRight');
    await settle(grid, server);
    expect(server.requests[1].groupKeys).to.deep.equal([regions[1].key]);
    expect(shown(grid)).to.deep.equal(expectedRows(table, PIVOT, [[regions[1].key]]));
    const child = row(grid, 2) as HTMLElement;
    expect(child.getAttribute('aria-level')).to.equal('2');
    expect(child.hasAttribute('aria-expanded')).to.equal(false);
    expect(grid.getCellElement(2, 'pivot:rows')?.getAttribute('data-tree')).to.equal('leaf');
    const info = grid.getRow(2);
    const countries = pivotOf(table, PIVOT).groups([regions[1].key]);
    expect(info?.pivot).to.deep.equal({
      path: [regions[1].key, countries[0].key],
      level: 1,
      count: countries[0].count,
      total: false,
    });
    expect(info?.rowId).to.equal(JSON.stringify([regions[1].key, countries[0].key]));
    expect(info?.tree?.parentId).to.equal(JSON.stringify([regions[1].key]));
    await expect(grid).to.be.accessible();
  });

  it('sends a sort on a generated column as what it means', async () => {
    const table = sales(800);
    const { grid, server } = await serverGrid(table, { pivot: true }, { pivot: PIVOT });
    const before = server.requests.length;
    grid.sort = [{ column: idOf([2022]), direction: 'desc' }];
    await settle(grid, server);
    const asked = server.since(before);
    expect(asked.length).to.equal(1);
    expect(asked[0].pivotSort).to.deep.equal([
      {
        by: 'value',
        keys: [2022],
        column: 'qty',
        aggregate: 'sum',
        direction: 'desc',
        nulls: 'last',
      },
    ]);
    const order = pivotOf(table, PIVOT)
      .groups([], asked[0].pivotSort)
      .map((node) => String(node.key));
    const labels: string[] = [];
    for (let i = 0; i < grid.rowCount; i++)
      labels.push(String(grid.getRow(i)?.data?.['pivot:rows']));
    expect(labels).to.deep.equal(order);
    expect(order).to.not.deep.equal([...order].sort());
    // The columns stayed while the rows were read again.
    expect(grid.getPivotColumns().length).to.equal(4);
    grid.sort = [{ column: 'pivot:rows', direction: 'desc' }];
    await settle(grid, server);
    expect(server.requests[server.requests.length - 1].pivotSort).to.deep.equal([
      { by: 'rows', direction: 'desc', nulls: 'last' },
    ]);
    expect(String(grid.getRow(0)?.data?.['pivot:rows'])).to.equal('West');
  });

  it('shows row totals and the grand-total row the server computed', async () => {
    const table = sales(500);
    const pivot: AeGridPivot = { ...PIVOT, rowTotals: true, grandTotal: true };
    const { grid, server } = await serverGrid(table, { pivot: true }, { pivot });
    expect(grid.getPivotColumns().map((column) => column.id)).to.deep.equal([
      'pivot:rows',
      idOf([2021]),
      idOf([2022]),
      idOf([2023]),
      'pivot:total:qty:sum',
    ]);
    expect(shown(grid)).to.deep.equal(expectedRows(table, pivot));
    const last = grid.rowCount - 1;
    expect(grid.getRow(last)?.pivot).to.deep.equal({ path: [], level: 0, count: 500, total: true });
    expect(grid.getRow(last)?.rowId).to.equal('total');
    const sum = table.reduce((total, entry) => total + (entry.qty as number), 0);
    const band = root(grid).querySelector('[data-band="total"] [role="row"]') as HTMLElement;
    expect(band.getAttribute('part')).to.equal('row total-row');
    expect(band.querySelector('[data-column-id="pivot:total:qty:sum"]')?.textContent).to.equal(
      String(sum),
    );
    await settle(grid, server);
  });

  it('pivots the filtered rows, and several values', async () => {
    const table = sales(600);
    const pivot: AeGridPivot = {
      rows: [{ column: 'product' }],
      columns: [{ column: 'region' }, { column: 'year' }],
      values: [
        { column: 'qty', aggregate: 'sum' },
        { column: 'price', aggregate: 'max' },
      ],
    };
    const { grid, server } = await serverGrid(table, { pivot: true }, { pivot });
    grid.filters = { country: { kind: 'set', values: ['Norway', 'Japan', 'Peru'] } };
    await settle(grid, server);
    const list = filtered(table, {
      filters: { country: { kind: 'set', values: ['Norway', 'Japan', 'Peru'] } },
    });
    expect(shown(grid)).to.deep.equal(expectedRows(list, pivot));
    // Three regions are left, three years each, two values each.
    expect(grid.getPivotColumns().length).to.equal(1 + 3 * 3 * 2);
    const regions = new Set(grid.getPivotColumns().map((column) => column.keys?.[0]));
    expect([...regions]).to.deep.equal([undefined, 'East', 'North', 'South']);
    const top = [...root(grid).querySelectorAll('[part~="header-group-cell"]')].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(top.slice(0, 2)).to.deep.equal(['Region', 'East']);
  });

  it('says when the server sent only some of the columns', async () => {
    const table = sales(600);
    const pivot: AeGridPivot = {
      ...PIVOT,
      rows: [{ column: 'region' }],
      columns: [{ column: 'country' }],
    };
    const events: AeGridPivotEventDetail[] = [];
    const { grid, server } = await serverGrid(table, { pivot: true }, {}, { maxPivotColumns: 5 });
    grid.addEventListener('ae-grid-pivot', (event) => {
      events.push((event as CustomEvent<AeGridPivotEventDetail>).detail);
    });
    grid.pivot = pivot;
    await settle(grid, server);
    expect(grid.getPivotColumns().length).to.equal(6);
    const last = events[events.length - 1];
    expect(last.columnCount).to.equal(5);
    expect(last.totalColumnCount).to.equal(12);
    expect(last.truncated).to.equal(true);
    expect(announced()).to.contain('5 of 12');
  });

  it('keeps pivot unapplied and says so when the server does not pivot', async () => {
    const table = sales(100);
    const { grid, server } = await serverGrid(table, {}, { pivot: PIVOT });
    expect(server.requests[0].pivot).to.equal(undefined);
    expect(grid.rowCount).to.equal(100);
    expect(grid.getPivotColumns()).to.deep.equal([]);
    expect(grid.pivot).to.deep.equal(PIVOT);
  });

  describe('answers that are not what was asked for', () => {
    const cases: Array<[string, unknown, number]> = [
      [
        'columns that are not a list',
        { groups: [{ key: 'a', values: { x: 1 } }], rowCount: 1, pivotColumns: 'all' },
        1,
      ],
      [
        'columns of the wrong shape',
        {
          groups: [{ key: 'a', values: { x: 1 } }],
          rowCount: 1,
          pivotColumns: [
            null,
            5,
            {},
            { field: '' },
            { field: 'x', keys: 'no', column: 'qty', aggregate: 'sum' },
            { field: 'y', keys: [{}], column: 'nope' },
          ],
        },
        1,
      ],
      [
        'the same column many times',
        {
          groups: [{ key: 'a', values: { x: 1 } }],
          rowCount: 1,
          pivotColumns: Array.from({ length: 5000 }, () => ({
            field: 'x',
            keys: [1],
            column: 'qty',
            aggregate: 'sum',
          })),
        },
        1,
      ],
      [
        'values that are not an object',
        {
          groups: [
            { key: 'a', values: 5 },
            { key: 'b', values: [1] },
          ],
          rowCount: 2,
          pivotColumns: [{ field: 'x', keys: [1], column: 'qty', aggregate: 'sum' }],
        },
        2,
      ],
      ['rows instead of groups', { rows: [{ id: 1 }], rowCount: 1 }, 1],
    ];
    for (const [name, response, count] of cases) {
      it(`neither throws nor hangs on ${name}`, async () => {
        const table = sales(100);
        const { grid, server } = await serverGrid(
          table,
          { pivot: true },
          { pivot: PIVOT },
          { respond: () => response },
        );
        expect(grid.rowCount).to.equal(count);
        expect(grid.getPivotColumns()[0].id).to.equal('pivot:rows');
        grid.getRow(0);
        grid.expandAll();
        await settle(grid, server);
        expect(server.requests.length).to.be.lessThan(10);
      });
    }

    it('shows at most pivot.maxColumns of the columns a server sends', async () => {
      const table = sales(100);
      const columns = Array.from({ length: 400 }, (_, i) => ({
        field: `f${i}`,
        keys: [i],
        column: 'qty',
        aggregate: 'sum',
      }));
      const { grid } = await serverGrid(
        table,
        { pivot: true },
        { pivot: { ...PIVOT, maxColumns: 50 } },
        {
          respond: () => ({
            groups: [{ key: 'a', values: { f3: 7 } }],
            rowCount: 1,
            pivotColumns: columns,
          }),
        },
      );
      expect(grid.getPivotColumns().length).to.equal(51);
      expect(grid.getRow(0)?.data?.[idOf([3])]).to.equal(7);
    });
  });
});
