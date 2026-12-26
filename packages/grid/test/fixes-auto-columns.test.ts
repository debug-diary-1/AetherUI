import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { columnar, headerCells, mount, rows, texts } from './helpers';

const headers = (grid: AeGrid) =>
  headerCells(grid).map((el) => (el.textContent ?? '').replace(/[▲▼]\d*$/, ''));
const text = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId)?.textContent;
const shape = (grid: AeGrid) => grid.columns.map((col) => `${col.id}:${col.type}`);

/** Run `work` and return what it logged with console.warn. */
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

const orders = [
  { id: 1, customer: 'Ada', total: 12.5, paid: true, placed: '2024-03-05', note: null },
  { id: 2, customer: 'Bob', total: 7, paid: false, placed: '2024-03-06T10:30:00Z', note: 'call' },
  { id: 3, customer: 'Cy', total: null, paid: true, placed: null, extra: 'late key' },
];

describe('ae-grid fixes: columns generated from the data', () => {
  it('draws row objects that came without columns', async () => {
    const grid = await mount({ data: orders });
    expect(grid.rowCount).to.equal(3);
    // Keys in the order they first appear; the header is the field name.
    expect(headers(grid)).to.deep.equal([
      'id',
      'customer',
      'total',
      'paid',
      'placed',
      'note',
      'extra',
    ]);
    expect(texts(rows(grid)[1]).slice(0, 2)).to.deep.equal(['2', 'Bob']);
    // The generated definitions are plain data and are read like assigned ones.
    expect(grid.columns).to.deep.equal([
      { id: 'id', field: 'id', header: 'id', type: 'number' },
      { id: 'customer', field: 'customer', header: 'customer', type: 'text' },
      { id: 'total', field: 'total', header: 'total', type: 'number' },
      { id: 'paid', field: 'paid', header: 'paid', type: 'boolean' },
      { id: 'placed', field: 'placed', header: 'placed', type: 'date' },
      { id: 'note', field: 'note', header: 'note', type: 'text' },
      { id: 'extra', field: 'extra', header: 'extra', type: 'text' },
    ]);
    expect(JSON.parse(JSON.stringify(grid.columns))).to.deep.equal(grid.columns);
    expect(grid.autoColumns).to.equal(true);
    expect(grid.getAttribute('aria-colcount')).to.equal('7');
    // They behave like any column: sorting, filtering, the view.
    grid.sort = [{ column: 'total', direction: 'desc' }];
    grid.filters = { paid: { kind: 'set', values: [true] } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(2);
    expect(text(grid, 0, 'customer')).to.equal('Ada');
    grid.setColumnWidth('customer', 222);
    const view = grid.view;
    expect(view.columnOrder).to.deep.equal([
      'id',
      'customer',
      'total',
      'paid',
      'placed',
      'note',
      'extra',
    ]);
    expect(view.columnWidths?.customer).to.equal(222);
    await expect(grid).to.be.accessible();
  });

  it('is read at once, and stops as soon as columns are assigned', async () => {
    const grid = await mount({});
    expect(grid.columns).to.deep.equal([]);
    grid.data = orders;
    // No waiting: the normal read path already answers.
    expect(shape(grid).slice(0, 2)).to.deep.equal(['id:number', 'customer:text']);
    await grid.whenIdle();
    expect(headers(grid).length).to.equal(7);

    const own: AeGridColumn[] = [{ id: 'customer', header: 'Customer' }];
    grid.columns = own;
    expect(grid.columns === own).to.equal(true);
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal(['Customer']);
    // New data with other fields changes nothing now.
    grid.data = [{ customer: 'Di', city: 'Oslo' }];
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal(['Customer']);
    expect(grid.columns === own).to.equal(true);

    // Empty columns means none were given: the data describes them again.
    grid.columns = [];
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal(['customer', 'city']);
  });

  it('never generates when data and columns arrive together, in either order', async () => {
    const own: AeGridColumn[] = [{ id: 'total', header: 'Total', type: 'number', width: 90 }];
    const seen = await warnings(async () => {
      const first = await mount({ data: orders, columns: own });
      expect(headers(first)).to.deep.equal(['Total']);
      const second = await mount({ columns: own, data: orders });
      expect(headers(second)).to.deep.equal(['Total']);
      expect(second.columns === own).to.equal(true);
    });
    expect(seen).to.deep.equal([]);
  });

  it('keeps the generated columns and their state while the data keeps its fields', async () => {
    const grid = await mount({ data: orders });
    const generated = grid.columns;
    grid.setColumnWidth('customer', 240);
    grid.sort = [{ column: 'id', direction: 'desc' }];
    await grid.whenIdle();
    // A refresh with the same fields: same definitions, same widths, same sort.
    grid.data = orders.map((row) => ({ ...row, total: 1 }));
    await grid.whenIdle();
    expect(grid.columns === generated).to.equal(true);
    expect(grid.view.columnWidths?.customer).to.equal(240);
    expect(text(grid, 0, 'id')).to.equal('3');
    // No rows: nothing to learn from, the columns stay.
    grid.data = [];
    await grid.whenIdle();
    expect(headers(grid).length).to.equal(7);
    // Other fields: other columns.
    grid.data = [{ sku: 'A-1', qty: 4 }];
    await grid.whenIdle();
    expect(shape(grid)).to.deep.equal(['sku:text', 'qty:number']);
    expect(headers(grid)).to.deep.equal(['sku', 'qty']);
  });

  it('applies a view that was assigned before anything else', async () => {
    const grid = await mount({});
    grid.view = { sort: [{ column: 'total', direction: 'asc' }], hidden: ['note', 'extra'] };
    grid.data = orders;
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal(['id', 'customer', 'total', 'paid', 'placed']);
    expect(grid.sort).to.deep.equal([{ column: 'total', direction: 'asc' }]);
    expect(text(grid, 0, 'customer')).to.equal('Bob');
    // The same view still applies when the real columns arrive later.
    grid.columns = [
      { id: 'customer', header: 'Customer' },
      { id: 'total', header: 'Total', type: 'number' },
      { id: 'note', header: 'Note' },
    ];
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal(['Customer', 'Total']);
    expect(grid.sort).to.deep.equal([{ column: 'total', direction: 'asc' }]);
  });

  it('reads field names and types from columnar data', async () => {
    const n = 1_000_000;
    const big = columnar(n, 2).data;
    const id = new BigInt64Array(n);
    const flag = Array.from({ length: 200 }, (_, i) => i % 2 === 0);
    const when = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)));
    const start = performance.now();
    const grid = await mount({
      data: {
        rowCount: n,
        columns: { ...big.columns, id, label: Array.from({ length: n }, () => 'x') },
      },
    });
    // Only a bounded sample is read, whatever the row count.
    expect(shape(grid)).to.deep.equal(['c0:number', 'c1:number', 'id:number', 'label:text']);
    expect(performance.now() - start).to.be.lessThan(3000);
    expect(grid.rowCount).to.equal(n);
    expect(headers(grid)).to.deep.equal(['c0', 'c1', 'id', 'label']);
    expect(texts(rows(grid)[2])[0]).to.equal('2');

    grid.data = { columns: { flag, when, mixed: [1, 'two', null], empty: [null, undefined] } };
    await grid.whenIdle();
    expect(shape(grid)).to.deep.equal(['flag:boolean', 'when:date', 'mixed:text', 'empty:text']);
    expect(grid.rowCount).to.equal(2);
  });

  it('survives hostile keys and caps the number of columns', async () => {
    const hostile = JSON.parse(
      '[{"__proto__": {"polluted": 1}, "constructor": "c", "prototype": "p", "a.b": 1, "": 2,' +
        ' "ae-grid:select": 3, "ok": 4, "nested": {"x": 1}, "list": [1, 2], "<img onerror=alert(1)>": "x"}]',
    ) as Record<string, unknown>[];
    hostile[0]['k'.repeat(300)] = 1;
    const grid = await mount({ data: hostile });
    // Only fields that can be read safely as one cell value become columns.
    expect(shape(grid)).to.deep.equal(['ok:number', '<img onerror=alert(1)>:text']);
    expect(headers(grid)).to.deep.equal(['ok', '<img onerror=alert(1)>']);
    expect(grid.shadowRoot?.querySelector('img') === null).to.equal(true);
    expect(({} as Record<string, unknown>).polluted).to.equal(undefined);

    // Very many keys: a capped number of columns and one warning.
    const wide: Record<string, number> = {};
    for (let i = 0; i < 20000; i++) wide[`f${i}`] = i;
    const start = performance.now();
    const seen = await warnings(async () => {
      grid.data = Array.from({ length: 300 }, () => wide);
      await grid.whenIdle();
    });
    expect(performance.now() - start).to.be.lessThan(2000);
    expect(grid.columns.length).to.equal(500);
    expect(grid.columns[499].id).to.equal('f499');
    expect(seen.length).to.equal(1);
    expect(seen[0]).to.contain('500');
    expect(headerCells(grid).length).to.be.lessThan(40);

    // Rows that are not objects describe nothing; the grid does not throw.
    for (const junk of [[null, 5, 'text', [1, 2], undefined], [[1, 2]], { columns: {} }, 7]) {
      grid.columns = [];
      grid.data = junk as never;
      await grid.whenIdle();
    }
    grid.data = [null, { late: 1 }];
    await grid.whenIdle();
    expect(shape(grid)).to.deep.equal(['late:number']);
  });

  it('can be turned off, and then says why nothing is drawn', async () => {
    let grid!: AeGrid;
    const seen = await warnings(async () => {
      grid = await mount({ autoColumns: false, data: orders });
      grid.data = [...orders];
      await grid.whenIdle();
    });
    expect(grid.columns).to.deep.equal([]);
    expect(headers(grid)).to.deep.equal([]);
    expect(grid.rowCount).to.equal(3);
    expect(seen.length).to.equal(1);
    expect(seen[0]).to.contain('columns');
    grid.autoColumns = true;
    await grid.whenIdle();
    expect(headers(grid).length).to.equal(7);
    grid.autoColumns = false;
    await grid.whenIdle();
    expect(headers(grid)).to.deep.equal([]);
    expect(grid.columns).to.deep.equal([]);

    // As an attribute: on unless it says false.
    const host = document.createElement('div');
    host.innerHTML =
      '<ae-grid auto-columns="false" style="width:400px;height:200px"></ae-grid><ae-grid></ae-grid>';
    document.body.append(host);
    const [off, on] = [...host.querySelectorAll<AeGrid>('ae-grid')];
    expect(off.autoColumns).to.equal(false);
    expect(on.autoColumns).to.equal(true);
    off.setAttribute('auto-columns', '');
    expect(off.autoColumns).to.equal(true);
    host.remove();
  });
});
