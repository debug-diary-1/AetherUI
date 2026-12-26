import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { columnar, mount, rows, viewport } from './helpers';

const widthOf = (grid: AeGrid, id: string) =>
  Math.round((grid.getCellElement(-1, id) as HTMLElement).getBoundingClientRect().width);
const widths = (grid: AeGrid, ids: string[]) => ids.map((id) => widthOf(grid, id));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for a condition');
    await wait(10);
  }
}

/** Give the grid's viewport this width (the element is wider by its borders) and let it settle. */
async function resize(grid: AeGrid, width: number): Promise<void> {
  const extra = grid.offsetWidth - viewport(grid).clientWidth;
  grid.style.width = `${width + extra}px`;
  await until(() => viewport(grid).clientWidth === width);
  await wait(50);
  await grid.whenIdle();
}

/** Mount a grid whose viewport is exactly `width` wide. */
async function mountSized(props: Record<string, unknown>, width: number): Promise<AeGrid> {
  const grid = await mount(props, { width, height: 300 });
  await resize(grid, width);
  return grid;
}

const data = Array.from({ length: 5 }, (_, i) => ({ a: i, b: `b${i}`, c: `c${i}`, d: i * 2 }));
const ids = ['a', 'b', 'c', 'd'];

describe('ae-grid fixes: column sizing', () => {
  it('gives flex columns the leftover width in proportion, within their limits', async () => {
    const columns: AeGridColumn[] = [
      { id: 'a', type: 'number', width: 100 },
      { id: 'b', flex: 1 },
      { id: 'c', flex: 3 },
      { id: 'd', type: 'number', width: 100 },
    ];
    const grid = await mountSized({ columns, data }, 800);
    const available = viewport(grid).clientWidth;
    expect(available).to.equal(800);
    // 600 px are left over: one share is 150.
    expect(widths(grid, ids)).to.deep.equal([100, 150, 450, 100]);
    expect(viewport(grid).scrollWidth).to.equal(available);
    expect(
      Math.round((grid.getCellElement(0, 'c') as HTMLElement).getBoundingClientRect().width),
    ).to.equal(450);

    // The limits hold, and what one column cannot take goes to the others.
    grid.columns = [
      { id: 'a', type: 'number', width: 100 },
      { id: 'b', flex: 1 },
      { id: 'c', flex: 3, maxWidth: 300 },
      { id: 'd', type: 'number', width: 100 },
    ];
    await grid.whenIdle();
    expect(widths(grid, ids)).to.deep.equal([100, 300, 300, 100]);
    grid.columns = [
      { id: 'a', type: 'number', width: 100 },
      { id: 'b', flex: 1, minWidth: 250 },
      { id: 'c', flex: 3 },
      { id: 'd', type: 'number', width: 100 },
    ];
    await grid.whenIdle();
    expect(widths(grid, ids)).to.deep.equal([100, 250, 350, 100]);

    // Not enough room: flex columns stay at their minimum and the grid scrolls.
    await resize(grid, 300);
    expect(widths(grid, ids)).to.deep.equal([100, 250, 48, 100]);
    expect(viewport(grid).scrollWidth).to.equal(498);

    // Hiding a column hands its width to the flex columns; widths never leave gaps.
    await resize(grid, 801);
    grid.setColumnVisible('d', false);
    await grid.whenIdle();
    const now = widths(grid, ['a', 'b', 'c']);
    expect(sum(now)).to.equal(801);
    expect(now[0]).to.equal(100);
    await expect(grid).to.be.accessible();
  });

  it('follows the size of the grid, also with 1,000,000 rows', async function () {
    this.timeout(60_000);
    const big = columnar(1_000_000, 4);
    const columns: AeGridColumn[] = big.columns.map((col, i) =>
      i === 0
        ? { ...col, width: 120 }
        : { id: col.id, header: col.header, type: 'number', flex: i },
    );
    const grid = await mountSized({ columns, data: big.data }, 720);
    const flexIds = ['c1', 'c2', 'c3'];
    const expectFill = () => {
      const available = viewport(grid).clientWidth;
      const all = widths(grid, ['c0', ...flexIds]);
      expect(sum(all), 'fills the viewport').to.equal(available);
      const share = (available - 120) / 6;
      // Where every column is above its minimum, the shares are 1 : 2 : 3.
      if (share >= 48) {
        all.slice(1).forEach((w, i) => expect(Math.abs(w - share * (i + 1))).to.be.lessThan(2));
      }
      expect(viewport(grid).scrollWidth).to.equal(available);
    };
    expectFill();
    let longest = 0;
    let last = performance.now();
    let running = true;
    const beat = () => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      if (running) setTimeout(beat, 0);
    };
    beat();
    for (const width of [500, 900, 610, 1000, 333]) {
      await resize(grid, width);
      expectFill();
      expect(rows(grid).length).to.be.lessThan(40);
    }
    running = false;
    // Resizing lays out the columns again, not the rows: no long task.
    expect(longest).to.be.lessThan(200);
    expect(grid.rowCount).to.equal(1_000_000);
  });

  it('keeps flexed widths out of the view, and explicit widths in it', async () => {
    const columns: AeGridColumn[] = [
      { id: 'a', type: 'number', width: 100 },
      { id: 'b', flex: 1 },
      { id: 'c', flex: 1 },
      { id: 'd', type: 'number', width: 100 },
    ];
    const grid = await mountSized({ columns, data }, 800);
    expect(widths(grid, ids)).to.deep.equal([100, 300, 300, 100]);
    // A flexing column has no width of its own to save.
    expect(grid.view.columnWidths).to.deep.equal({ a: 100, d: 100 });
    const flexible = JSON.parse(JSON.stringify(grid.view));

    // A width set by the user (or by code) is that column's width from then on.
    grid.setColumnWidth('b', 180);
    await grid.whenIdle();
    expect(widths(grid, ids)).to.deep.equal([100, 180, 420, 100]);
    expect(grid.view.columnWidths).to.deep.equal({ a: 100, b: 180, d: 100 });
    const fixed = JSON.parse(JSON.stringify(grid.view));

    // Both views restore on a grid of another size: flex follows that grid, a width stays.
    const other = await mountSized({ columns, data, view: flexible }, 600);
    expect(widths(other, ids)).to.deep.equal([100, 200, 200, 100]);
    other.view = fixed;
    await other.whenIdle();
    expect(widths(other, ids)).to.deep.equal([100, 180, 220, 100]);
    expect(other.view).to.deep.equal(fixed);
    // The default view flexes again.
    other.view = {};
    await other.whenIdle();
    expect(widths(other, ids)).to.deep.equal([100, 200, 200, 100]);

    // Hostile values: no flex, with a warning; a huge share is capped, not an overflow.
    const seen: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      seen.push(args.map(String).join(' '));
    };
    try {
      other.columns = [
        { id: 'a', flex: -1 as number, width: 100 },
        { id: 'b', flex: 'wide' as unknown as number, width: 100 },
        { id: 'c', flex: Infinity, width: 100 },
        { id: 'd', flex: 1e12 },
      ];
      await other.whenIdle();
    } finally {
      console.warn = original;
    }
    expect(widths(other, ids)).to.deep.equal([100, 100, 100, 300]);
    expect(seen.filter((text) => text.includes('flex')).length).to.equal(4);
  });

  it('sizeColumnsToFit fits the unpinned columns to the viewport and keeps fitting', async () => {
    const columns: AeGridColumn[] = [
      { id: 'a', type: 'number', width: 100, pin: 'left' },
      { id: 'b', width: 100 },
      { id: 'c', width: 200, maxWidth: 220 },
      { id: 'd', width: 300, minWidth: 150 },
    ];
    const grid = await mountSized({ columns, data }, 800);
    expect(widths(grid, ids)).to.deep.equal([100, 100, 200, 300]);
    const events: Array<{ columnId: string; width: number; source: string }> = [];
    grid.addEventListener('ae-grid-column-resize', (e) => events.push((e as CustomEvent).detail));
    grid.sizeColumnsToFit();
    await grid.whenIdle();
    // 700 px for the three, in proportion to their widths: c stops at its maximum, b and d
    // share the rest 1 : 3.
    expect(widths(grid, ids)).to.deep.equal([100, 120, 220, 360]);
    expect(viewport(grid).scrollWidth).to.equal(800);
    expect(events.map((event) => [event.columnId, event.width, event.source])).to.deep.equal([
      ['b', 120, 'api'],
      ['c', 220, 'api'],
      ['d', 360, 'api'],
    ]);
    // The fitted widths are widths like any other: they are in the view.
    expect(grid.view.columnWidths).to.deep.equal({ a: 100, b: 120, c: 220, d: 360 });

    // Stable under resize: the same columns keep the same proportions in the new width.
    await resize(grid, 600);
    expect(widths(grid, ids)).to.deep.equal([100, 84, 166, 250]);
    await resize(grid, 400);
    // d cannot go below its minimum.
    expect(widths(grid, ids)[3]).to.equal(150);
    expect(sum(widths(grid, ids))).to.equal(400);
    await resize(grid, 800);
    expect(widths(grid, ids)).to.deep.equal([100, 120, 220, 360]);

    // A width chosen for one column ends the fitting; the grid no longer changes widths.
    grid.setColumnWidth('b', 90);
    await resize(grid, 500);
    expect(widths(grid, ids)).to.deep.equal([100, 90, 220, 360]);
    // Asking again fits again; hidden columns are not counted.
    grid.setColumnVisible('c', false);
    grid.sizeColumnsToFit();
    await grid.whenIdle();
    expect(sum(widths(grid, ['a', 'b', 'd']))).to.equal(500);
    // Nothing to fit: no error.
    grid.columns = [];
    grid.autoColumns = false;
    grid.sizeColumnsToFit();
    await grid.whenIdle();
  });
});
