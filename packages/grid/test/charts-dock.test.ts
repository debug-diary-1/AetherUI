import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart } from '../src/index';
import { media } from './input';
import { mount, root } from './helpers';

// Charts docked under or beside the rows: however narrow the grid and however many charts, the
// dock holds them without a scroll bar across. Charts that do not fit side by side stand under
// one another, and the dock scrolls down to them.

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await grid.whenIdle();
    await frame();
  }
  await grid.whenIdle();
}

const columns = [
  { id: 'month', header: 'Month' },
  { id: 'sales', header: 'Sales', type: 'number' as const },
  { id: 'cost', header: 'Cost', type: 'number' as const },
];
const data = Array.from({ length: 36 }, (_, i) => ({
  month: `M${i % 6}`,
  sales: 10 + ((i * 7) % 13),
  cost: 4 + ((i * 5) % 9),
}));

const TYPES: Array<AeGridChart['type']> = ['column', 'line', 'pie', 'bar', 'area', 'donut'];
const chartsOf = (count: number, placement: 'below' | 'side'): AeGridChart[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `c${i}`,
    type: TYPES[i % TYPES.length],
    category: 'month',
    series: ['sales', 'cost'],
    placement,
  }));

const docks = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('.chart-dock')];
const panels = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('.chart-dock > .chart'),
];

/** What must hold of every dock on display, whatever its width. */
function check(grid: AeGrid, count: number, what: string): void {
  const shown = docks(grid).filter((dock) => dock.getBoundingClientRect().width > 0);
  expect(shown.length > 0, what).to.equal(true);
  expect(panels(grid).length, what).to.equal(count);
  for (const dock of shown) {
    // Nothing to scroll across, and no scroll position across either.
    expect(
      dock.scrollWidth <= dock.clientWidth,
      `${what}: ${dock.scrollWidth} in ${dock.clientWidth}`,
    ).to.equal(true);
    expect(dock.scrollLeft, what).to.equal(0);
    const box = dock.getBoundingClientRect();
    for (const panel of dock.querySelectorAll<HTMLElement>(':scope > .chart')) {
      const rect = panel.getBoundingClientRect();
      // The whole width of every chart is inside the dock, and a chart is wide enough to read.
      expect(
        rect.left >= box.left - 1 && rect.right <= box.right + 1,
        `${what}: ${panel.dataset.chartId}`,
      ).to.equal(true);
      expect(
        rect.width >= Math.min(256, dock.clientWidth) - 1,
        `${what}: ${panel.dataset.chartId} is ${rect.width} wide`,
      ).to.equal(true);
      expect(
        rect.height >= 190,
        `${what}: ${panel.dataset.chartId} is ${rect.height} high`,
      ).to.equal(true);
      // What a chart draws is as wide as its plot.
      const plot = panel.querySelector('.chart-plot') as HTMLElement;
      expect(plot.scrollWidth <= plot.clientWidth + 1, what).to.equal(true);
    }
  }
  // The grid itself has nothing to scroll across because of its charts.
  const chrome = root(grid).querySelector('.chrome') as HTMLElement | null;
  if (chrome) expect(chrome.scrollWidth <= chrome.clientWidth + 1, what).to.equal(true);
}

const WIDTHS = [280, 320, 324, 390, 520, 760, 1100];
const COUNTS = [1, 2, 3, 5, 8];

describe('ae-grid charts: the docks at any width', function () {
  this.timeout(120000);

  for (const dir of ['ltr', 'rtl'] as const) {
    for (const placement of ['below', 'side'] as const) {
      it(`one to eight charts ${placement} the rows never need a scroll across, ${dir === 'rtl' ? 'right to left' : 'left to right'}`, async () => {
        for (const count of COUNTS) {
          const grid = await mount({ columns, data }, { width: WIDTHS[0], height: 620 });
          grid.setAttribute('dir', dir);
          grid.charts = chartsOf(count, placement);
          await settled(grid);
          for (const width of WIDTHS) {
            grid.style.width = `${width}px`;
            await settled(grid);
            check(grid, count, `${count} ${placement} at ${width} ${dir}`);
          }
          grid.remove();
        }
      });
    }
  }

  it('two charts in a grid of 324 pixels stand under one another, each as wide as the dock', async () => {
    const grid = await mount({ columns, data }, { width: 324, height: 620 });
    grid.charts = chartsOf(2, 'below');
    await settled(grid);
    const dock = docks(grid)[0];
    const [first, second] = panels(grid).map((panel) => panel.getBoundingClientRect());
    expect(dock.scrollWidth).to.equal(dock.clientWidth);
    expect(Math.abs(first.width - dock.clientWidth) <= 1).to.equal(true);
    expect(Math.abs(second.width - dock.clientWidth) <= 1).to.equal(true);
    expect(second.top >= first.bottom - 1).to.equal(true);
    // The second chart is reached by scrolling the dock down, and is whole then.
    expect(dock.scrollHeight > dock.clientHeight).to.equal(true);
    panels(grid)[1].scrollIntoView({ block: 'nearest' });
    await frame();
    const box = dock.getBoundingClientRect();
    const shown = panels(grid)[1].getBoundingClientRect();
    expect(shown.bottom <= box.bottom + 1).to.equal(true);
    expect(panels(grid)[1].querySelectorAll('.chart-mark').length > 0).to.equal(true);
    // Wide again, they stand side by side and nothing scrolls.
    grid.style.width = '900px';
    await settled(grid);
    const [left, right] = panels(grid).map((panel) => panel.getBoundingClientRect());
    expect(Math.abs(left.top - right.top) <= 1).to.equal(true);
    expect(right.left >= left.right - 1).to.equal(true);
    expect(dock.scrollHeight <= dock.clientHeight).to.equal(true);
    expect(dock.scrollWidth <= dock.clientWidth).to.equal(true);
  });

  it('three charts where two fit: two in the first row, the third as wide as the dock', async () => {
    const grid = await mount({ columns, data }, { width: 600, height: 620 });
    grid.charts = chartsOf(3, 'below');
    await settled(grid);
    const dock = docks(grid)[0];
    const [a, b, c] = panels(grid).map((panel) => panel.getBoundingClientRect());
    expect(Math.abs(a.top - b.top) <= 1).to.equal(true);
    expect(c.top >= a.bottom - 1).to.equal(true);
    expect(Math.abs(c.width - dock.clientWidth) <= 1).to.equal(true);
    expect(dock.scrollWidth <= dock.clientWidth).to.equal(true);
    // A line between neighbours, across and down, and none doubled at the edge of the dock.
    const second = getComputedStyle(panels(grid)[1]);
    const third = getComputedStyle(panels(grid)[2]);
    expect(second.borderInlineStartWidth).to.equal('1px');
    expect(third.borderBlockStartWidth).to.equal('1px');
    const edge = dock.getBoundingClientRect();
    expect(Math.abs(a.left - (edge.left - 1)) < 0.5).to.equal(true);
    expect(Math.abs(a.top - (edge.top - 1)) < 0.5).to.equal(true);
    expect(Math.abs(b.right - edge.right) < 0.5 || dock.clientWidth < edge.width).to.equal(true);
  });

  it('with the side bar open, charts under and beside the rows, and a large text size', async () => {
    const grid = await mount(
      { columns, data, sideBar: { open: 'columns' } },
      { width: 560, height: 640 },
    );
    grid.charts = [
      ...chartsOf(3, 'below'),
      { ...chartsOf(1, 'side')[0], id: 's0' },
      { ...chartsOf(1, 'side')[0], id: 's1' },
    ];
    await settled(grid);
    for (const width of [300, 420, 560, 820, 1200]) {
      grid.style.width = `${width}px`;
      await settled(grid);
      check(grid, 5, `mixed at ${width}`);
    }
    // Text twice as large: the smallest width of a chart grows with it, the dock still holds.
    grid.style.setProperty('--ae-grid-chart-font-size', '1.625rem');
    grid.style.fontSize = '26px';
    for (const width of [280, 360, 700]) {
      grid.style.width = `${width}px`;
      await settled(grid);
      check(grid, 5, `large text at ${width}`);
    }
  });

  it('passes the accessibility checks stacked, in light, dark and forced colours', async () => {
    const grid = await mount({ columns, data }, { width: 324, height: 620 });
    grid.charts = chartsOf(2, 'below');
    await settled(grid);
    await expect(grid).to.be.accessible();
    await media({ colorScheme: 'dark' });
    try {
      await settled(grid);
      await expect(grid).to.be.accessible();
    } finally {
      await media({ colorScheme: 'light' });
    }
    await media({ forcedColors: 'active' });
    try {
      await settled(grid);
      await expect(grid).to.be.accessible();
      check(grid, 2, 'forced colours');
    } finally {
      await media({ forcedColors: 'none' });
    }
  });
});
