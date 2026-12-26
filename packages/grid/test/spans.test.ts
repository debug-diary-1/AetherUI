import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { focused, mount, press, root, row, scrollTo, viewport } from './helpers';

interface Trade {
  id: string;
  region: string;
  country: string;
  city: string | null;
  qty: number;
  kind: string;
  wide: number;
}

/** Regions of 12 rows, countries of 4, cities of 2: a reference can say every merged cell. */
function trades(count: number): Trade[] {
  const out: Trade[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `t${i}`,
      region: `Region ${Math.floor(i / 12)}`,
      country: `Country ${Math.floor(i / 4) % 3}`,
      city: i % 10 === 9 ? null : `City ${Math.floor(i / 2)}`,
      qty: i,
      kind: i % 6 === 5 ? 'section' : 'row',
      wide: i % 6 === 5 ? 3 : 1,
    });
  }
  return out;
}

const columns = (extra: Partial<Record<string, Partial<AeGridColumn>>> = {}): AeGridColumn[] =>
  [
    { id: 'region', header: 'Region', width: 120, rowSpan: true },
    { id: 'country', header: 'Country', width: 120, rowSpan: { within: ['region'] } },
    { id: 'city', header: 'City', width: 120, rowSpan: true },
    { id: 'id', header: 'ID', width: 90 },
    { id: 'qty', header: 'Qty', type: 'number' as const, width: 90 },
    { id: 'kind', header: 'Kind', width: 90 },
  ].map((column) => ({ ...column, ...extra[column.id] }));

const shown = (el: Element | null) => !!el && getComputedStyle(el).display !== 'none';

/** The element at a position itself (not the cell that covers it). */
function own(grid: AeGrid, rowIndex: number, columnId: string): HTMLElement | null {
  return (
    row(grid, rowIndex)?.querySelector<HTMLElement>(`[data-column-id="${columnId}"]`) ?? null
  );
}

/** Rows a column's cell at `index` should cover, from the data: [first, last]. */
function expected(data: Trade[], index: number, key: (trade: Trade) => unknown): [number, number] {
  const value = key(data[index]);
  if (value === null) return [index, index];
  let top = index;
  while (top > 0 && key(data[top - 1]) === value) top--;
  let bottom = index;
  while (bottom < data.length - 1 && key(data[bottom + 1]) === value) bottom++;
  return [top, bottom];
}

describe('<ae-grid> cell spanning: rows', () => {
  it('merges consecutive equal values into the cell of their first row', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    // Region 0 covers rows 0..11.
    const anchor = own(grid, 0, 'region') as HTMLElement;
    expect(anchor.getAttribute('aria-rowspan')).to.equal('12');
    expect(anchor.textContent).to.equal('Region 0');
    expect(shown(anchor)).to.equal(true);
    for (let r = 1; r < 8; r++) expect(shown(own(grid, r, 'region')), `row ${r}`).to.equal(false);
    // The cell is as tall as its rows that are in view.
    const top = (anchor.getBoundingClientRect().top - viewport(grid).getBoundingClientRect().top) | 0;
    expect(top).to.equal(36);
    expect(anchor.getBoundingClientRect().height).to.be.greaterThan(32 * 9);
    // Every position answers with the cell that covers it.
    for (const index of [0, 1, 5, 11, 12, 13, 30, 59]) {
      for (const id of ['region', 'country', 'city'] as const) {
        const [first, last] =
          id === 'country'
            ? expected(data, index, (t) => `${t.region}/${t.country}`)
            : expected(data, index, (t) => t[id]);
        expect(grid.getCellSpan(index, id), `${id} ${index}`).to.deep.equal({
          rowIndex: first,
          columnId: id,
          rowSpan: last - first + 1,
          columnSpan: 1,
        });
      }
    }
    // Empty cells never merge; other columns are untouched.
    expect(grid.getCellSpan(9, 'city')).to.deep.equal({
      rowIndex: 9,
      columnId: 'city',
      rowSpan: 1,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(3, 'qty')?.rowSpan).to.equal(1);
    expect(own(grid, 3, 'qty')?.hasAttribute('aria-rowspan')).to.equal(false);
    await expect(grid).to.be.accessible();
  });

  it('draws a merged cell whose first row is far above the window', async () => {
    const data = trades(4000).map((trade, i) => ({ ...trade, region: `R${Math.floor(i / 1000)}` }));
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    await scrollTo(grid, 1500 * 32);
    const cell = grid.getCellElement(1500, 'region') as HTMLElement;
    expect(cell.textContent).to.equal('R1');
    expect(cell.getAttribute('aria-rowspan')).to.equal('1000');
    expect(cell.closest('[role="row"]')?.getAttribute('aria-rowindex')).to.equal('1002');
    const box = cell.getBoundingClientRect();
    const body = (root(grid).querySelector('[part="body"]') as HTMLElement).getBoundingClientRect();
    const view = viewport(grid).getBoundingClientRect();
    // It covers the whole visible height of its column.
    expect(box.top).to.be.at.most(view.top + 36);
    expect(box.bottom).to.be.at.least(view.bottom - 1);
    expect(box.left).to.equal(body.left);
    // The text is held at the top of what is in view.
    const range = document.createRange();
    range.selectNodeContents(cell);
    const text = range.getBoundingClientRect();
    expect(text.top).to.be.at.least(view.top + 36);
    expect(text.bottom).to.be.at.most(view.top + 36 + 34);
    // The DOM stays bounded.
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
  });

  it('steps over a merged cell with the arrow keys and keeps the row of the walk', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    grid.focusCell(5, 'id');
    expect(grid.activeCell?.rowIndex).to.equal(5);
    press(grid, 'ArrowLeft'); // city: rows 4..5
    expect(grid.activeCell).to.include({ rowIndex: 4, columnId: 'city' });
    expect(focused(grid)).to.deep.equal([6, 3]);
    press(grid, 'ArrowLeft'); // country: rows 4..7
    expect(grid.activeCell).to.include({ rowIndex: 4, columnId: 'country' });
    press(grid, 'ArrowLeft'); // region: rows 0..11
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.include({ rowIndex: 12, columnId: 'region' });
    press(grid, 'ArrowUp');
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
    // Back along the row the walk came on: row 5, not row 0.
    grid.focusCell(5, 'id');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowRight');
    press(grid, 'ArrowRight');
    press(grid, 'ArrowRight');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
  });
});
