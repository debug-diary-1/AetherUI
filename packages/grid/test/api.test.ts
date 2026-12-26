import { expect } from '@open-wc/testing';
import { AeGrid } from '../src/index';
import { cell, columnar, mount, rows, texts, viewport, visibleRows } from './helpers';

describe('ae-grid programmatic interface', () => {
  it('reports the package version', async () => {
    const manifest = await (await fetch('/package.json')).json();
    expect(AeGrid.version).to.equal(manifest.version);
    expect((customElements.get('ae-grid') as typeof AeGrid).version).to.equal(manifest.version);
  });

  it('accepts columns and data in any order and before it is connected', async () => {
    const grid = document.createElement('ae-grid');
    grid.data = [{ a: 2 }, { a: 1 }];
    grid.sort = [{ column: 'a', direction: 'asc' }];
    grid.columns = [{ id: 'a', type: 'number' }];
    expect(grid.rowCount).to.equal(2);
    grid.style.height = '200px';
    document.body.append(grid);
    await grid.whenIdle();
    expect(rows(grid).map((r) => texts(r)[0])).to.deep.equal(['1', '2']);
    grid.remove();
    document.body.append(grid);
    grid.sort = [{ column: 'a', direction: 'desc' }];
    await grid.whenIdle();
    expect(rows(grid).map((r) => texts(r)[0])).to.deep.equal(['2', '1']);
    grid.remove();
  });

  it('reads the view as data', async () => {
    const data = [
      { id: 'x', n: 3 },
      { id: 'y', n: 1 },
      { id: 'z', n: 2 },
    ];
    const grid = await mount({
      columns: [{ id: 'id' }, { id: 'n', type: 'number' }],
      data,
      rowId: 'id',
      sort: [{ column: 'n', direction: 'asc' }],
      filters: { n: { kind: 'number', op: 'gte', value: 2 } },
    });
    expect(grid.rowCount).to.equal(2);
    expect(grid.totalRowCount).to.equal(3);
    expect(grid.getRow(0)).to.deep.equal({ rowId: 'z', data: data[2] });
    expect(grid.getRow(0)?.data).to.equal(data[2]);
    expect(grid.getRow(2)).to.equal(null);
    expect(grid.getRowIds()).to.deep.equal(['z', 'x']);
    expect(grid.indexOfRow('x')).to.equal(1);
    expect(grid.indexOfRow('y')).to.equal(-1);
    expect(grid.getCellElement(1, 'n')?.textContent).to.equal('3');
    expect(grid.getCellElement(-1, 'n')?.getAttribute('role')).to.equal('columnheader');
    expect(grid.scrollElement).to.equal(viewport(grid));

    const columnarGrid = await mount(columnar(10, 2));
    expect(columnarGrid.getRow(3)).to.deep.equal({
      rowId: 3,
      data: {
        c0: 3,
        c1: (columnarGrid.data as never as { columns: { c1: number[] } }).columns.c1[3],
      },
    });
  });

  it('renders a scroll position set from outside before whenIdle resolves', async () => {
    const grid = await mount(columnar(100_000, 3));
    (grid.scrollElement as HTMLElement).scrollTop = 32 * 70_000;
    await grid.whenIdle();
    expect(texts(visibleRows(grid)[0])[0]).to.equal('70000');
    grid.scrollToRow(12);
    expect(texts(visibleRows(grid)[0])[0]).to.equal('12');
  });

  it('displays and sorts integers beyond 2^53 exactly', async () => {
    const values = [
      9007199254740993n,
      9007199254740992n,
      '9007199254740995',
      5,
      null,
      -9007199254740997n,
      9007199254740994n,
    ];
    const grid = await mount({
      locale: 'en-US',
      columns: [
        { id: 'v', type: 'number' },
        { id: 'f', field: 'v', type: 'number', format: { kind: 'number' } },
      ],
      data: values.map((v) => ({ v })),
      sort: [{ column: 'v', direction: 'asc' }],
    });
    expect(rows(grid).map((r) => texts(r)[0])).to.deep.equal([
      '-9007199254740997',
      '5',
      '9007199254740992',
      '9007199254740993',
      '9007199254740994',
      '9007199254740995',
      '',
    ]);
    expect(cell(grid, 3, 2)?.textContent).to.equal('9,007,199,254,740,993');

    grid.data = { columns: { v: new BigInt64Array([3n, 9007199254740993n, 9007199254740992n]) } };
    grid.sort = [{ column: 'v', direction: 'desc' }];
    await grid.whenIdle();
    expect(rows(grid).map((r) => texts(r)[0])).to.deep.equal([
      '9007199254740993',
      '9007199254740992',
      '3',
    ]);
  });

  it('accepts dates as Date objects, epoch milliseconds and ISO strings', async () => {
    const grid = await mount({
      locale: 'en-US',
      columns: [
        { id: 'd', type: 'date', format: { kind: 'date', dateStyle: 'short', timeZone: 'UTC' } },
      ],
      data: [
        { d: '2024-03-01T00:00:00Z' },
        { d: new Date(Date.UTC(2023, 0, 15)) },
        { d: Date.UTC(2025, 5, 30) },
        { d: 'garbage' },
        { d: null },
      ],
      sort: [{ column: 'd', direction: 'asc' }],
    });
    expect(rows(grid).map((r) => texts(r)[0])).to.deep.equal([
      '1/15/23',
      '3/1/24',
      '6/30/25',
      'garbage',
      '',
    ]);
  });

  it('lets a column choose its text collation', async () => {
    const words = ['b', 'A', 'a10', 'a2', 'B', 'é', 'e'];
    const order = async (collation: 'natural' | 'locale' | 'binary') => {
      const grid = await mount({
        locale: 'en',
        columns: [{ id: 'w', collation }],
        data: words.map((w) => ({ w })),
        sort: [{ column: 'w', direction: 'asc' }],
      });
      return rows(grid).map((r) => texts(r)[0]);
    };
    expect(await order('natural')).to.deep.equal(
      [...words].sort(new Intl.Collator('en', { numeric: true }).compare),
    );
    expect(await order('locale')).to.deep.equal([...words].sort(new Intl.Collator('en').compare));
    expect(await order('binary')).to.deep.equal([...words].sort());
    expect(await order('natural')).to.not.deep.equal(await order('binary'));
  });
});
