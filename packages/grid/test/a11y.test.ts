import { expect } from '@open-wc/testing';
import {
  cell,
  headerCells,
  mount,
  people,
  peopleColumns,
  root,
  row,
  rows,
  scrollTo,
} from './helpers';

describe('ae-grid accessibility', () => {
  it('exposes the grid structure with counts and indices', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(500), rowId: 'id' });
    expect(grid.getAttribute('role')).to.equal('grid');
    expect(grid.getAttribute('aria-label')).to.equal('Test grid');
    expect(grid.getAttribute('aria-rowcount')).to.equal('501');
    expect(grid.getAttribute('aria-colcount')).to.equal('6');
    const groups = root(grid).querySelectorAll('[role="rowgroup"]');
    expect(groups.length).to.equal(2);
    const header = root(grid).querySelector('[part="header"] [role="row"]') as HTMLElement;
    expect(header.getAttribute('aria-rowindex')).to.equal('1');
    expect(headerCells(grid).map((el) => el.getAttribute('role'))).to.deep.equal(
      Array(6).fill('columnheader'),
    );
    expect(headerCells(grid).map((el) => el.getAttribute('aria-colindex'))).to.deep.equal([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(rows(grid)[0].getAttribute('aria-rowindex')).to.equal('2');
    expect(cell(grid, 0, 4)?.getAttribute('role')).to.equal('gridcell');
    expect(row(grid, 0)?.getAttribute('data-row-id')).to.equal('p0');
    expect(cell(grid, 0, 4)?.getAttribute('data-column-id')).to.equal('joined');

    await scrollTo(grid, 32 * 300);
    const indices = rows(grid).map((el) => Number(el.getAttribute('aria-rowindex')));
    expect(Math.min(...indices)).to.be.greaterThan(290);
    expect(new Set(indices).size).to.equal(indices.length);
    expect(grid.getCellElement(300, 'name')?.textContent).to.equal(people(500)[300].name ?? '');
  });

  it('passes axe with data, sorting and a checkbox column', async () => {
    const grid = await mount({
      columns: peopleColumns.map((col, i) => (i === 0 ? { ...col, pin: 'left' as const } : col)),
      data: people(200),
      rowId: 'id',
      selectionMode: 'multiple',
      checkboxSelection: true,
      sort: [{ column: 'amount', direction: 'desc' }],
    });
    grid.selectedRowIds = ['p3', 'p4'];
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
  });

  it('passes axe when empty and when loading', async () => {
    const grid = await mount({ columns: peopleColumns, data: [] });
    await expect(grid).to.be.accessible();
    grid.loading = true;
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
  });

  it('announces sorting and filter results politely', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(100), rowId: 'id' });
    const live = document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
    expect(live.getAttribute('aria-live')).to.equal('polite');
    grid.sort = [
      { column: 'name', direction: 'asc' },
      { column: 'amount', direction: 'desc' },
    ];
    await grid.whenIdle();
    expect(live.textContent).to.equal('Sorted by Name ascending, then Amount descending');
    grid.quickFilter = 'oslo';
    await grid.whenIdle();
    expect(live.textContent).to.equal(`${grid.rowCount} of 100 rows shown`);
  });
});
