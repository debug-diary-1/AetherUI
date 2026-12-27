import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart, AeGridChartRenderEventDetail } from '../src/index';
import { defineAeGrid } from '../src/index';
import { heap, media } from './input';
import { root } from './helpers';

defineAeGrid();

// A grid that leaves the page with a chart is held by nothing: over rounds of creating and
// removing such a grid, the nodes and listeners that are alive after a collection do not grow.
// A grid that is taken out and put back keeps its charts, and they keep working.

const columns = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'region', header: 'Region', width: 100 },
  { id: 'units', header: 'Units', type: 'number' as const, width: 90 },
  { id: 'price', header: 'Price', type: 'number' as const, width: 90 },
];

function rowsOf(count: number) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    out.push({
      id: `s${i}`,
      region: ['North', 'South', 'East', 'West'][h % 4],
      units: 1 + ((h >>> 7) % 40),
      price: 5 + ((h >>> 9) % 95),
    });
  }
  return out;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await frame();
  await frame();
  await grid.whenIdle();
}

function make(charts: AeGridChart[], count = 400): AeGrid {
  const grid = document.createElement('ae-grid') as AeGrid;
  grid.setAttribute('aria-label', 'Test grid');
  grid.style.cssText = 'display:block;width:900px;height:560px';
  Object.assign(grid, { columns, data: rowsOf(count), rowId: 'id', charts });
  return grid;
}

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`);
const marks = (grid: AeGrid, id: string) => [
  ...(panel(grid, id) as HTMLElement).querySelectorAll('svg.chart-svg .chart-mark'),
];

/** One grid with a chart, shown, used and removed; nothing of it is kept by the test. */
async function round(chart: AeGridChart, before?: (grid: AeGrid) => Promise<void>): Promise<void> {
  const grid = make([chart]);
  document.body.appendChild(grid);
  await settled(grid);
  expect(marks(grid, 'c').length > 0).to.equal(true);
  if (before) await before(grid);
  grid.remove();
  await frame();
}

/** Growth of what is alive over `rounds` rounds, after two rounds of warming up. */
async function growth(
  chart: AeGridChart,
  rounds: number,
  before?: (grid: AeGrid) => Promise<void>,
): Promise<{ nodes: number; listeners: number }> {
  await round(chart, before);
  await round(chart, before);
  const start = await heap();
  for (let i = 0; i < rounds; i++) await round(chart, before);
  const end = await heap();
  return { nodes: end.nodes - start.nodes, listeners: end.listeners - start.listeners };
}

describe('ae-grid charts: a grid that leaves the document', function () {
  this.timeout(60000);

  // A grid with a chart is well over 600 elements and 90 listeners. Six rounds that each left
  // one behind would be thousands of nodes; the bound is a fraction of one grid.
  const ROUNDS = 6;
  const NODES = 200;
  const LISTENERS = 40;

  for (const placement of ['below', 'side', 'dialog'] as const) {
    it(`is released with a chart ${placement === 'dialog' ? 'in a dialog' : `${placement} the rows`}`, async () => {
      const chart: AeGridChart = {
        id: 'c',
        type: 'column',
        category: 'region',
        series: ['units', 'price'],
        placement,
        table: true,
      };
      const grown = await growth(chart, ROUNDS);
      expect(grown.nodes < NODES, `nodes grew by ${grown.nodes}`).to.equal(true);
      expect(grown.listeners < LISTENERS, `listeners grew by ${grown.listeners}`).to.equal(true);
    });
  }

  it('is released when it is removed while its chart is still being loaded and computed', async () => {
    const chart: AeGridChart = { id: 'c', type: 'line', category: 'region', series: ['units'] };
    const quick = async () => {
      const grid = make([chart]);
      document.body.appendChild(grid);
      // The first render only: the chart is computed, or its code arrives, after the grid has
      // gone.
      await grid.updateComplete;
      grid.remove();
      await new Promise((resolve) => setTimeout(resolve, 80));
    };
    await quick();
    await quick();
    const start = await heap();
    for (let i = 0; i < ROUNDS; i++) await quick();
    const end = await heap();
    expect(end.nodes - start.nodes < NODES, `nodes grew by ${end.nodes - start.nodes}`).to.equal(
      true,
    );
    expect(
      end.listeners - start.listeners < LISTENERS,
      `listeners grew by ${end.listeners - start.listeners}`,
    ).to.equal(true);
  });

  it('is released after its chart was used: settings, table, legend, a detached chart docked', async () => {
    const chart: AeGridChart = {
      id: 'c',
      type: 'pie',
      category: 'region',
      series: ['units', 'price'],
    };
    const grown = await growth(chart, ROUNDS, async (grid) => {
      const tools = [
        ...(panel(grid, 'c') as HTMLElement).querySelectorAll<HTMLButtonElement>(
          '.chart-tools button',
        ),
      ];
      tools[0].click();
      grid.updateChart('c', { type: 'line', placement: 'dialog' });
      await settled(grid);
      (panel(grid, 'c') as HTMLElement)
        .querySelector<HTMLButtonElement>('.chart-legend button')
        ?.click();
      grid.updateChart('c', { placement: 'side', table: true });
      await settled(grid);
    });
    expect(grown.nodes < NODES, `nodes grew by ${grown.nodes}`).to.equal(true);
    expect(grown.listeners < LISTENERS, `listeners grew by ${grown.listeners}`).to.equal(true);
  });

  // Removed in the same turn as something that makes the chart work: a value chosen in a chart
  // that filters the grid, a series switched in the legend, another type, another size, a time
  // axis drawn again. Nothing that was started may keep the grid until some later time.
  const withDates = {
    columns: [
      ...columns,
      {
        id: 'day',
        header: 'Day',
        type: 'date' as const,
        format: { kind: 'date' as const, dateStyle: 'medium' as const, timeZone: 'UTC' },
      },
    ],
    data: rowsOf(400).map((row, i) => ({
      ...row,
      day: `2024-0${1 + (i % 6)}-${String(1 + (i % 27)).padStart(2, '0')}`,
    })),
  };
  const click = (target: Element): void => {
    const box = target.getBoundingClientRect();
    target.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        composed: true,
        button: 0,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      }),
    );
  };
  const filtering: AeGridChart = {
    id: 'c',
    type: 'column',
    category: 'region',
    series: ['units', 'price'],
    filterByCategory: true,
  };
  const rightAfter: Array<[string, AeGridChart, (grid: AeGrid) => void | Promise<void>]> = [
    [
      'a value was chosen in a chart that filters the grid',
      filtering,
      (grid) => {
        click(marks(grid, 'c')[1]);
        expect(Object.keys(grid.filters)).to.deep.equal(['region']);
      },
    ],
    [
      'a value was chosen with the keyboard, and the filter cleared with the button',
      filtering,
      async (grid) => {
        const plot = (panel(grid, 'c') as HTMLElement).querySelector('.chart-plot') as HTMLElement;
        const key = (name: string) =>
          plot.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true }),
          );
        plot.focus();
        key('ArrowRight');
        key('Enter');
        await settled(grid);
        (
          (panel(grid, 'c') as HTMLElement).querySelector(
            '.chart-filter button',
          ) as HTMLButtonElement
        ).click();
        expect(grid.filters).to.deep.equal({});
      },
    ],
    [
      'a series was switched off in the legend',
      filtering,
      (grid) => {
        (
          (panel(grid, 'c') as HTMLElement).querySelector('.chart-legend button') as HTMLElement
        ).click();
        expect(grid.charts[0].hiddenSeries).to.deep.equal(['units']);
      },
    ],
    [
      'the type of the chart was changed',
      filtering,
      (grid) => {
        const type = (panel(grid, 'c') as HTMLElement).querySelector(
          '.chart-tools select',
        ) as HTMLSelectElement;
        type.value = 'line';
        type.dispatchEvent(new Event('change', { bubbles: true }));
        expect(grid.charts[0].type).to.equal('line');
      },
    ],
    [
      'the chart was given another size',
      { ...filtering, placement: 'side' },
      async (grid) => {
        grid.style.width = '640px';
        grid.style.height = '420px';
        // The observers have seen the new size; what they asked for has not been drawn yet.
        await new Promise((resolve) => setTimeout(resolve, 0));
      },
    ],
    [
      'a time axis was asked to draw again',
      { id: 'c', type: 'line', category: 'day', series: ['units'], axis: 'time' },
      (grid) => {
        grid.updateChart('c', { type: 'column', stack: 'stacked' });
        grid.filters = { units: { kind: 'number', op: 'gt', value: 10 } };
      },
    ],
  ];
  for (const [what, chart, act] of rightAfter) {
    it(`is released at once when it is removed right after ${what}`, async () => {
      const once = async (): Promise<void> => {
        const grid = make([chart]);
        Object.assign(grid, withDates);
        document.body.appendChild(grid);
        await settled(grid);
        expect(marks(grid, 'c').length > 0).to.equal(true);
        await act(grid);
        grid.remove();
        // A few frames, not seconds: what a removal leaves running is over by then.
        await frame();
        await frame();
        await new Promise((resolve) => setTimeout(resolve, 60));
      };
      await once();
      await once();
      const start = await heap();
      for (let i = 0; i < ROUNDS; i++) await once();
      const end = await heap();
      const nodes = end.nodes - start.nodes;
      const listeners = end.listeners - start.listeners;
      expect(nodes < NODES, `nodes grew by ${nodes}`).to.equal(true);
      expect(listeners < LISTENERS, `listeners grew by ${listeners}`).to.equal(true);
    });
  }

  for (const placement of ['below', 'side', 'dialog'] as const) {
    it(`taken out and put back, a chart ${placement === 'dialog' ? 'in a dialog' : `${placement} the rows`} is shown and follows the grid`, async () => {
      const grid = make([
        { id: 'c', type: 'column', category: 'region', series: ['units', 'price'], placement },
      ]);
      const host = document.createElement('div');
      const other = document.createElement('div');
      document.body.append(host, other);
      try {
        host.appendChild(grid);
        await settled(grid);
        expect(marks(grid, 'c').length).to.equal(8);
        const renders: AeGridChartRenderEventDetail[] = [];
        grid.addEventListener('ae-grid-chart-render', (event) =>
          renders.push((event as CustomEvent<AeGridChartRenderEventDetail>).detail),
        );
        // Out of the document, changed there, and in again somewhere else.
        grid.remove();
        await frame();
        grid.filters = { region: { kind: 'set', values: ['North', 'South'] } };
        other.appendChild(grid);
        await settled(grid);
        const shown = panel(grid, 'c') as HTMLElement;
        expect(shown.isConnected).to.equal(true);
        expect(shown.getBoundingClientRect().width > 100).to.equal(true);
        expect(marks(grid, 'c').length).to.equal(4);
        if (placement === 'dialog') {
          const box = root(grid).querySelector('.chart-dialog') as HTMLElement;
          expect(box.matches(':popover-open')).to.equal(true);
        }
        // It follows the rows again,
        grid.filters = {};
        await settled(grid);
        expect(marks(grid, 'c').length).to.equal(8);
        // its room (the observers are back),
        const count = renders.length;
        const drawnWidth = () =>
          Number(
            ((panel(grid, 'c') as HTMLElement).querySelector('svg.chart-svg') as SVGSVGElement)
              .getAttribute('viewBox')
              ?.split(' ')[2],
          );
        const wide = drawnWidth();
        if (placement === 'dialog') {
          (root(grid).querySelector('.chart-dialog') as HTMLElement).style.width = '320px';
        } else grid.style.width = '520px';
        await settled(grid);
        await settled(grid);
        expect(renders.length > count).to.equal(true);
        expect(drawnWidth() < wide - 100).to.equal(true);
        expect(
          Math.abs(
            drawnWidth() -
              (
                (panel(grid, 'c') as HTMLElement).querySelector('.chart-plot') as HTMLElement
              ).getBoundingClientRect().width,
          ) < 1,
        ).to.equal(true);
        // and the colour mode (the listener is back).
        const fills = () =>
          marks(grid, 'c').filter((mark) => (mark.getAttribute('fill') ?? '').startsWith('url('))
            .length;
        expect(fills()).to.equal(0);
        await media({ forcedColors: 'active' });
        try {
          for (let i = 0; i < 20 && fills() === 0; i++) await frame();
          expect(fills()).to.equal(8);
        } finally {
          await media({ forcedColors: 'none' });
        }
      } finally {
        host.remove();
        other.remove();
      }
    });
  }
});
