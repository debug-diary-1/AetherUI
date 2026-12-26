import { expect } from '@open-wc/testing';
import {
  cell,
  cells,
  columnar,
  headerCells,
  mount,
  root,
  rows,
  scrollTo,
  texts,
  viewport,
  visibleRows,
} from './helpers';

const lastVisible = (grid: Parameters<typeof visibleRows>[0]) => {
  const visible = visibleRows(grid);
  return visible[visible.length - 1];
};

describe('ae-grid windowing', () => {
  it('keeps the DOM bounded for 100,000 rows of row objects', async () => {
    const data = Array.from({ length: 100_000 }, (_, i) => ({ id: i, label: `row ${i}` }));
    const grid = await mount({ columns: [{ id: 'id', type: 'number' }, { id: 'label' }], data });
    expect(rows(grid).length).to.be.lessThan(40);
    await scrollTo(grid, 32 * 50_000);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(visibleRows(grid)[0])).to.deep.equal(['50000', 'row 50000']);
    expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.lessThan(100);
  });

  it('keeps the DOM bounded for one million rows and reaches the last row', async () => {
    const grid = await mount(columnar(1_000_000));
    expect(grid.rowCount).to.equal(1_000_000);
    expect(grid.getAttribute('aria-rowcount')).to.equal('1000001');
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(rows(grid)[0])[0]).to.equal('0');

    await scrollTo(grid, viewport(grid).scrollHeight);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(lastVisible(grid))[0]).to.equal('999999');
    expect(lastVisible(grid).getAttribute('aria-rowindex')).to.equal('1000001');
  });

  it('scales scrolling so ten million rows stay reachable and precise', async () => {
    const grid = await mount(columnar(10_000_000, 2));
    const el = viewport(grid);
    // The scrollable body stays far below the browser's element height limit.
    expect(el.scrollHeight).to.be.lessThan(9_000_000);

    await scrollTo(grid, el.scrollHeight);
    expect(texts(lastVisible(grid))[0]).to.equal('9999999');

    // A jump to the middle lands near the middle row.
    await scrollTo(grid, Math.round((el.scrollHeight - el.clientHeight) / 2));
    const middle = Number(texts(visibleRows(grid)[0])[0]);
    expect(middle).to.be.within(4_990_000, 5_010_000);

    // A small scroll (one row, like a wheel notch) moves exactly one row, not a scaled jump.
    const before = visibleRows(grid)[0].getBoundingClientRect().top;
    const firstBefore = Number(visibleRows(grid)[0].getAttribute('aria-rowindex'));
    await scrollTo(grid, el.scrollTop + 32);
    const same = root(grid).querySelector(`[role="row"][aria-rowindex="${firstBefore}"]`);
    expect(Math.round(before - (same as HTMLElement).getBoundingClientRect().top)).to.equal(32);

    // scrollToRow addresses rows exactly.
    grid.scrollToRow(7_654_321);
    await grid.whenIdle();
    expect(visibleRows(grid).map((r) => texts(r)[0])).to.include('7654321');

    await scrollTo(grid, 0);
    expect(texts(visibleRows(grid)[0])[0]).to.equal('0');
  });

  it('renders only the visible columns of a 400-column grid', async () => {
    const { data, columns } = columnar(2000, 400);
    const grid = await mount({ data, columns });
    expect(grid.getAttribute('aria-colcount')).to.equal('400');
    expect(cells(rows(grid)[0]).length).to.be.lessThan(16);
    expect(headerCells(grid).length).to.be.lessThan(16);

    await scrollTo(grid, 0, 120 * 300);
    const first = rows(grid)[0];
    expect(cells(first).length).to.be.lessThan(16);
    const indices = cells(first).map((c) => Number(c.getAttribute('aria-colindex')));
    expect(indices).to.include(301);
    expect(indices).to.not.include(1);
    expect(cell(grid, -1, 301)?.textContent).to.equal('C300');
    expect(cell(grid, 0, 301)?.textContent).to.equal(
      String((data.columns.c300 as Float64Array)[0]),
    );

    grid.scrollToColumn('c399');
    await grid.whenIdle();
    const box = viewport(grid).getBoundingClientRect();
    const last = cell(grid, 0, 400) as HTMLElement;
    expect(last.getBoundingClientRect().right).to.be.at.most(box.right + 1);
  });

  it('keeps pinned columns at the edges while the rest scrolls', async () => {
    const { data, columns } = columnar(500, 30);
    const defs = columns.map((col, i) =>
      i === 0
        ? { ...col, pin: 'left' as const }
        : i === 29
          ? { ...col, pin: 'right' as const }
          : col,
    );
    const grid = await mount({ data, columns: defs });
    const box = () => viewport(grid).getBoundingClientRect();
    const left = () => cell(grid, 0, 1) as HTMLElement;
    const right = () => cell(grid, 0, 30) as HTMLElement;
    expect(left().textContent).to.equal('0');
    expect(Math.round(left().getBoundingClientRect().left)).to.equal(Math.round(box().left));
    expect(right()).to.not.equal(null);
    const rightEdge = box().left + viewport(grid).clientWidth;
    expect(Math.round(right().getBoundingClientRect().right)).to.equal(Math.round(rightEdge));

    await scrollTo(grid, 320, 1500);
    const pinnedLeft = cell(grid, 10, 1) as HTMLElement;
    const pinnedRight = cell(grid, 10, 30) as HTMLElement;
    expect(Math.round(pinnedLeft.getBoundingClientRect().left)).to.equal(Math.round(box().left));
    expect(Math.round(pinnedRight.getBoundingClientRect().right)).to.equal(Math.round(rightEdge));
    // Unpinned cells pass underneath the pinned ones.
    expect(cell(grid, 10, 2)).to.equal(null);
    const headerLeft = cell(grid, -1, 1) as HTMLElement;
    expect(Math.round(headerLeft.getBoundingClientRect().left)).to.equal(Math.round(box().left));
    // The header stays at the top while rows scroll underneath.
    expect(Math.round(headerLeft.getBoundingClientRect().top)).to.equal(Math.round(box().top));
    expect(pinnedLeft.textContent).to.equal('10');
    expect(Math.round(pinnedLeft.getBoundingClientRect().top)).to.equal(Math.round(box().top + 36));
  });

  it('follows row-height and resizes with its container', async () => {
    const grid = await mount(columnar(1000));
    const count = rows(grid).length;
    grid.rowHeight = 64;
    await grid.whenIdle();
    expect(rows(grid).length).to.be.lessThan(count);
    expect(rows(grid)[1].getBoundingClientRect().height).to.equal(64);
    grid.style.height = '800px';
    await new Promise((resolve) => setTimeout(resolve, 100));
    await grid.whenIdle();
    expect(visibleRows(grid).length).to.be.greaterThan(10);
    grid.rowHeight = 1e9;
    expect(grid.rowHeight).to.equal(400);
  });
});
