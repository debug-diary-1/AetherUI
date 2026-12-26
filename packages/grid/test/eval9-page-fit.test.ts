/**
 * `pagination.pageSize: 'auto'`: the page holds the rows that fit the height, whatever else
 * takes height from them (the pager, the status bar, pinned rows, the total row, header rows, a
 * horizontal scrollbar), from the first render on and whenever that changes.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, people, peopleColumns, root, viewport } from './helpers';

const q = <T extends HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector(selector) as T | null;

describe('ae-grid pagination: the page size that fits the height', () => {
  const data = people(600);
  const summed = peopleColumns.map((col) =>
    col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
  );
  const wide = Array.from({ length: 30 }, (_, i) => ({ id: `w${i}`, field: 'name', width: 160 }));
  const frames = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  /**
   * A horizontal scrollbar that takes height, which the test browser's scrollbars do not: a
   * border under the rows that is there exactly while the columns are wider than the grid, and
   * that comes and goes when the grid reads the height, as a scrollbar does at layout.
   */
  function scrollbar(grid: AeGrid): void {
    const view = viewport(grid);
    const canvas = view.querySelector('.canvas') as HTMLElement;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.viewport.bar { box-sizing: border-box; border-bottom: 15px solid gray; }');
    root(grid).adoptedStyleSheets = [...root(grid).adoptedStyleSheets, sheet];
    const native = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
    Object.defineProperty(view, 'clientHeight', {
      configurable: true,
      get() {
        view.classList.toggle('bar', canvas.offsetWidth > view.clientWidth);
        return (native as PropertyDescriptor).get?.call(view) as number;
      },
    });
  }

  /** The page rows on display: rows of the body that are not in a band. */
  const pageRows = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('[part~="body"] > [role="row"]')].filter(
      (row) => !row.matches('[part~="total-row"]'),
    );

  /** Every row of the page is in sight, nothing scrolls, and one more row would not fit. */
  function fits(grid: AeGrid, what: string): number {
    const view = viewport(grid);
    const rows = pageRows(grid);
    const size = (grid.getPage() as { pageSize: number }).pageSize;
    expect(rows.length, `${what}: rows drawn`).to.equal(size);
    const tops = rows.map((row) => row.getBoundingClientRect().top);
    const bottoms = rows.map((row) => row.getBoundingClientRect().bottom);
    const first = Math.min(...tops);
    const last = Math.max(...bottoms);
    const rowHeight = rows[0].getBoundingClientRect().height;
    expect(rowHeight, `${what}: row height`).to.equal(grid.rowHeight);
    // Where the rows end: above the bands under them (pinned rows, the total row), and those
    // above a horizontal scrollbar, the status bar and the pager.
    const box = view.getBoundingClientRect();
    const clientBottom = box.top + view.clientTop + view.clientHeight;
    const under = root(grid).querySelector('.bands-bottom') as HTMLElement;
    const limit = clientBottom - under.offsetHeight;
    expect(last, `${what}: the last row ends above what is under the rows`).to.be.at.most(
      limit + 0.5,
    );
    expect(view.scrollHeight, `${what}: nothing to scroll`).to.equal(view.clientHeight);
    expect(size, `${what}: as many rows as fit`).to.equal(
      Math.floor((limit - first + 0.5) / rowHeight),
    );
    const pagerTop = (q(grid, '[part="pager"]') as HTMLElement).getBoundingClientRect().top;
    expect(last, `${what}: above the pager`).to.be.at.most(pagerTop + 0.5);
    for (const part of ['status-bar', 'total-row']) {
      const el = q(grid, `[part~="${part}"]`);
      if (el) {
        expect(last, `${what}: above the ${part}`).to.be.at.most(
          el.getBoundingClientRect().top + 0.5,
        );
      }
    }
    return size;
  }

  const layouts: Array<[string, Record<string, unknown>, number, boolean]> = [
    ['plain', {}, 400, false],
    ['a height that leaves most of a row', {}, 429, false],
    ['status bar', { statusBar: true }, 400, false],
    ['total row', { columns: summed, grandTotal: true }, 400, false],
    ['pinned rows', { pinnedRows: { top: ['p1'], bottom: ['p2', 'p3'] } }, 400, false],
    [
      'header groups',
      { columnGroups: [{ id: 'g', header: 'G', children: ['name', 'amount'] }] },
      400,
      false,
    ],
    ['filter row', { filterRow: true }, 400, false],
    ['low rows', { rowHeight: 20 }, 400, false],
    ['tall rows', { rowHeight: 47 }, 400, false],
    ['horizontal scrollbar', { columns: [...peopleColumns, ...wide] }, 400, true],
    [
      'horizontal scrollbar, tall rows',
      { columns: [...peopleColumns, ...wide], rowHeight: 40 },
      430,
      true,
    ],
    ['columns that fit beside a scrollbar that is not there', {}, 400, true],
    [
      'everything at once',
      {
        columns: [...summed, ...wide],
        grandTotal: true,
        statusBar: true,
        pinnedRows: { top: ['p1'], bottom: ['p2'] },
        columnGroups: [{ id: 'g', header: 'G', children: ['name', 'amount'] }],
        filterRow: true,
        rowHeight: 29,
      },
      520,
      true,
    ],
  ];

  for (const [what, props, height, bar] of layouts) {
    it(`fits on first render and after the height changes: ${what}`, async () => {
      const grid = await mount(
        { rowId: 'id', pagination: { pageSize: 'auto' } },
        { width: 900, height },
      );
      if (bar) scrollbar(grid);
      Object.assign(grid, { columns: peopleColumns, data, ...props });
      // First render: what the grid shows when it says it is idle.
      await grid.whenIdle();
      const first = fits(grid, 'first render');
      // The same a moment later: nothing was still on its way.
      await frames();
      await grid.whenIdle();
      expect(fits(grid, 'two frames later')).to.equal(first);
      // Taller, by a height that is no whole number of rows.
      grid.style.height = `${height + 133}px`;
      await frames();
      await grid.whenIdle();
      const taller = fits(grid, 'taller');
      expect(taller).to.be.greaterThan(first);
      // Lower again, and lower than at first.
      grid.style.height = `${height - 77}px`;
      await frames();
      await grid.whenIdle();
      expect(fits(grid, 'lower')).to.be.below(first);
      // Another page fits like the first.
      grid.goToPage(2);
      await grid.whenIdle();
      fits(grid, 'page 2');
      // Rows of another height.
      grid.rowHeight = grid.rowHeight + 9;
      await grid.whenIdle();
      await frames();
      await grid.whenIdle();
      fits(grid, 'higher rows');
    });
  }

  it('fits again when a horizontal scrollbar comes and goes with the columns', async () => {
    // 600 px: sixteen rows fit, and fifteen above a scrollbar, which would cut the sixteenth
    // by a few pixels.
    const grid = await mount(
      { rowId: 'id', pagination: { pageSize: 'auto' } },
      { width: 900, height: 600 },
    );
    scrollbar(grid);
    Object.assign(grid, { columns: peopleColumns, data });
    await grid.whenIdle();
    const free = fits(grid, 'columns that fit');
    grid.columns = [...peopleColumns, ...wide];
    await grid.whenIdle();
    expect(fits(grid, 'wider than the grid')).to.equal(free - 1);
    await frames();
    await grid.whenIdle();
    expect(fits(grid, 'wider than the grid, two frames later')).to.equal(free - 1);
    grid.columns = peopleColumns;
    await grid.whenIdle();
    expect(fits(grid, 'columns that fit again')).to.equal(free);
    // One column made wider by hand, and narrower.
    grid.setColumnWidth('name', 2400);
    await grid.whenIdle();
    expect(fits(grid, 'one wide column')).to.equal(free - 1);
    grid.setColumnWidth('name', 120);
    await grid.whenIdle();
    expect(fits(grid, 'the column narrow again')).to.equal(free);
  });

  it('fits again when the side bar leaves the columns too little width', async () => {
    const grid = await mount(
      { rowId: 'id', pagination: { pageSize: 'auto' } },
      { width: 900, height: 600 },
    );
    scrollbar(grid);
    Object.assign(grid, { columns: peopleColumns.map((col) => ({ ...col, width: 140 })), data });
    await grid.whenIdle();
    const before = fits(grid, 'before the side bar');
    const overflow = () => {
      const view = viewport(grid);
      return (view.querySelector('.canvas') as HTMLElement).offsetWidth > view.clientWidth;
    };
    expect(overflow()).to.equal(false);
    grid.sideBar = { panels: ['columns'], open: 'columns' };
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    expect(overflow()).to.equal(true);
    expect(fits(grid, 'beside the side bar')).to.equal(before - 1);
    grid.sideBar = false;
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    expect(overflow()).to.equal(false);
    expect(fits(grid, 'without the side bar')).to.equal(before);
  });

  it('fits again when what is under the rows comes and goes', async () => {
    const grid = await mount(
      { columns: summed, data, rowId: 'id', pagination: { pageSize: 'auto' } },
      { width: 900, height: 420 },
    );
    await grid.whenIdle();
    const plain = fits(grid, 'plain');
    grid.statusBar = true;
    await grid.whenIdle();
    expect(fits(grid, 'status bar on')).to.be.below(plain);
    grid.grandTotal = true;
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    const both = fits(grid, 'total row on');
    expect(both).to.be.below(plain - 1);
    grid.pinnedRows = { top: [], bottom: ['p5'] };
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    expect(fits(grid, 'a pinned row')).to.equal(both - 1);
    grid.statusBar = false;
    grid.grandTotal = false;
    grid.pinnedRows = { top: [], bottom: [] };
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    expect(fits(grid, 'plain again')).to.equal(plain);
    // Without the pager the rows have its height too.
    grid.pagination = { pageSize: 'auto', pager: false };
    await grid.whenIdle();
    await frames();
    await grid.whenIdle();
    expect((grid.getPage() as { pageSize: number }).pageSize).to.equal(plain + 1);
    expect(viewport(grid).scrollHeight).to.equal(viewport(grid).clientHeight);
  });

  it('keeps the total row under a page of a fixed size, and every row of the page reachable', async () => {
    const grid = await mount(
      {
        columns: summed,
        data,
        rowId: 'id',
        grandTotal: true,
        pagination: { pageSize: 50 },
      },
      { width: 900, height: 400 },
    );
    await grid.whenIdle();
    grid.focusCell(49, 'name');
    await grid.whenIdle();
    const last = grid.getCellElement(49, 'name') as HTMLElement;
    const total = q(grid, '[part~="total-row"]') as HTMLElement;
    expect(last.getBoundingClientRect().bottom).to.be.at.most(
      total.getBoundingClientRect().top + 0.5,
    );
    expect(total.getBoundingClientRect().bottom).to.be.at.most(
      (q(grid, '[part="pager"]') as HTMLElement).getBoundingClientRect().top + 0.5,
    );
  });
});
