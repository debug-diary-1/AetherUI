/**
 * `autoHeight`: the grid is as tall as its rows, up to `autoHeightMaxRows`. The tests measure the
 * element and its scrolling area in the browser.
 */
import { expect, fixture, html } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { people, peopleColumns, root, rows, viewport } from './helpers';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** A grid with no height of its own, so `autoHeight` decides it. */
async function mountAuto(props: Partial<AeGrid> & Record<string, unknown>, style = 'width:800px') {
  const grid = await fixture<AeGrid>(
    html`<ae-grid aria-label="Test grid" style=${style}></ae-grid>`,
  );
  Object.assign(grid, { columns: peopleColumns, autoHeight: true, ...props });
  await settle(grid);
  return grid;
}

/** The resize observer reports the new height a frame later; wait until nothing moves. */
async function settle(grid: AeGrid) {
  let last = -1;
  for (let i = 0; i < 20; i++) {
    await grid.whenIdle();
    await wait(30);
    const height = grid.getBoundingClientRect().height;
    if (height === last) return;
    last = height;
  }
  throw new Error('the height did not settle');
}

const height = (grid: AeGrid) => grid.getBoundingClientRect().height;
const body = (grid: AeGrid) => root(grid).querySelector('[part="body"]') as HTMLElement;
/** Empty space under the last row, and rows hidden below the fold: both must be 0. */
const slack = (grid: AeGrid) => {
  const view = viewport(grid);
  const last = rows(grid).at(-1)!.getBoundingClientRect();
  const horizontalBar = view.offsetHeight - view.clientHeight - 2 * view.clientTop;
  return {
    empty: Math.round(view.getBoundingClientRect().bottom - horizontalBar - last.bottom),
    hidden: view.scrollHeight - view.clientHeight,
  };
};

describe('ae-grid autoHeight', () => {
  it('is 24rem tall without it, whatever the rows', async () => {
    const grid = await mountAuto({ data: people(3), autoHeight: false });
    expect(height(grid)).to.equal(384);
    expect(grid.hasAttribute('auto-height')).to.be.false;
  });

  it('is as tall as its rows and its header', async () => {
    const grid = await mountAuto({ data: people(3) });
    expect(grid.hasAttribute('auto-height')).to.be.true;
    expect(rows(grid)).to.have.length(3);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });
    // Three rows of 32, a header of 36 and the border.
    expect(height(grid)).to.equal(3 * 32 + 36 + 2);
  });

  it('follows the attribute', async () => {
    const grid = await fixture<AeGrid>(
      html`<ae-grid aria-label="Test grid" auto-height auto-height-max-rows="4"></ae-grid>`,
    );
    Object.assign(grid, { columns: peopleColumns, data: people(10) });
    await settle(grid);
    expect(grid.autoHeight).to.be.true;
    expect(grid.autoHeightMaxRows).to.equal(4);
    expect(height(grid)).to.equal(4 * 32 + 36 + 2);
  });

  it('grows and shrinks with the rows, the filter and the row height', async () => {
    const grid = await mountAuto({ data: people(3) });
    grid.data = people(8);
    await settle(grid);
    expect(height(grid)).to.equal(8 * 32 + 36 + 2);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });

    grid.quickFilter = 'p0';
    await settle(grid);
    expect(rows(grid)).to.have.length(1);
    expect(height(grid)).to.equal(32 + 36 + 2);

    grid.quickFilter = '';
    grid.rowHeight = 40;
    await settle(grid);
    expect(height(grid)).to.equal(8 * 40 + 36 + 2);

    grid.data = people(2);
    await settle(grid);
    expect(height(grid)).to.equal(2 * 40 + 36 + 2);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });
  });

  it('makes room for the status bar, the filter row and a horizontal scrollbar', async () => {
    const grid = await mountAuto(
      { data: people(4), statusBar: true, filterRow: true },
      'width:240px',
    );
    expect(viewport(grid).scrollWidth).to.be.greaterThan(viewport(grid).clientWidth);
    expect(rows(grid)).to.have.length(4);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });
    expect(height(grid)).to.be.greaterThan(4 * 32 + 36 + 2);
  });

  it('stops growing at autoHeightMaxRows and scrolls from there', async () => {
    const grid = await mountAuto({ data: people(200), autoHeightMaxRows: 10 });
    expect(height(grid)).to.equal(10 * 32 + 36 + 2);
    expect(viewport(grid).scrollHeight).to.be.greaterThan(viewport(grid).clientHeight);
    // Still virtual: far fewer rows in the DOM than in the data.
    expect(rows(grid).length).to.be.lessThan(40);

    grid.autoHeightMaxRows = 5;
    await settle(grid);
    expect(height(grid)).to.equal(5 * 32 + 36 + 2);
  });

  it('reads autoHeightMaxRows as a whole number from 1 to 500, and 50 otherwise', async () => {
    const grid = await mountAuto({ data: people(3) });
    expect(grid.autoHeightMaxRows).to.equal(50);
    const read = (value: unknown) => {
      grid.autoHeightMaxRows = value as number;
      return grid.autoHeightMaxRows;
    };
    expect(read(7.9)).to.equal(7);
    expect(read(0)).to.equal(1);
    expect(read(-3)).to.equal(1);
    expect(read(1e9)).to.equal(500);
    expect(read(Number.NaN)).to.equal(50);
    expect(read(Number.POSITIVE_INFINITY)).to.equal(50);
    expect(read('many')).to.equal(50);
    expect(read(undefined)).to.equal(50);
  });

  it('keeps three rows of height for the "no rows" message', async () => {
    const grid = await mountAuto({ data: [] });
    expect(height(grid)).to.equal(3 * 32 + 36 + 2);
    grid.data = people(1);
    await settle(grid);
    expect(height(grid)).to.equal(32 + 36 + 2);
  });

  it('respects a max-height of the page and scrolls inside it', async () => {
    const grid = await mountAuto({ data: people(20) }, 'width:800px;max-height:200px');
    expect(height(grid)).to.equal(200);
    expect(viewport(grid).scrollHeight).to.be.greaterThan(viewport(grid).clientHeight);

    grid.data = people(2);
    await settle(grid);
    expect(height(grid)).to.equal(2 * 32 + 36 + 2);

    grid.data = people(20);
    await settle(grid);
    expect(height(grid)).to.equal(200);
  });

  it('keeps its rows in view when the header becomes taller than the grid was', async () => {
    const grid = await mountAuto({ data: people(1) });
    expect(height(grid)).to.equal(32 + 36 + 2);

    grid.headerHeight = 100;
    await settle(grid);
    expect(height(grid)).to.equal(32 + 100 + 2);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });
  });

  it('still grows above a min-height of the page', async () => {
    const grid = await mountAuto({ data: people(3) }, 'width:800px;min-height:200px');
    expect(height(grid)).to.equal(200);

    grid.data = people(8);
    await settle(grid);
    expect(height(grid)).to.equal(8 * 32 + 36 + 2);
    expect(slack(grid)).to.deep.equal({ empty: 0, hidden: 0 });
  });

  it('is as tall as one page with pagination', async () => {
    const short = await mountAuto({
      data: people(30),
      pagination: { pageSize: 3, pager: false },
    });
    expect(height(short)).to.equal(3 * 32 + 36 + 2);
    expect(slack(short)).to.deep.equal({ empty: 0, hidden: 0 });

    const paged = await mountAuto({ data: people(30), pagination: { pageSize: 10 } });
    const pager = root(paged).querySelector('[part~="pager"]') as HTMLElement;
    // The pager's own border makes its box a pixel taller or shorter than its height.
    expect(height(paged)).to.be.closeTo(
      10 * 32 + 36 + 2 + pager.getBoundingClientRect().height,
      1.5,
    );
    expect(slack(paged)).to.deep.equal({ empty: 0, hidden: 0 });
  });

  it('gives the height back when a page is fitted to it, even with the same rows', async () => {
    const grid = await mountAuto({
      data: people(3),
      pagination: { pageSize: 3, pager: false },
    });
    expect(height(grid)).to.equal(3 * 32 + 36 + 2);

    grid.pagination = { pageSize: 'auto', pager: false };
    await settle(grid);
    expect(height(grid)).to.equal(384);
  });

  it('goes back to the fixed height when turned off', async () => {
    const grid = await mountAuto({ data: people(3) });
    grid.autoHeight = false;
    await settle(grid);
    expect(height(grid)).to.equal(384);
    grid.autoHeight = true;
    await settle(grid);
    expect(height(grid)).to.equal(3 * 32 + 36 + 2);
  });

  it('keeps the keyboard model: the last row is reachable and no row is cut', async () => {
    const grid = await mountAuto({ data: people(6) });
    const last = rows(grid).at(-1)!;
    expect(last.getBoundingClientRect().bottom).to.be.at.most(
      viewport(grid).getBoundingClientRect().bottom,
    );
    expect(body(grid).getBoundingClientRect().height).to.equal(6 * 32);
    await expect(grid).to.be.accessible();
  });
});
