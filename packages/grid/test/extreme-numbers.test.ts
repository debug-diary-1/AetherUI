/**
 * Numbers set on the grid far outside what a page would write: very large, negative, fractional,
 * `NaN`, `Infinity` and text. Every numeric option is read into a fixed range before anything is
 * drawn, so the grid keeps drawing a screenful of rows, in bounded time, whatever it is given.
 *
 * The time bound is seconds, far above what the work takes, so that a slow machine passes.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { cell, mount, people, peopleColumns, root } from './helpers';

const EXTREMES: unknown[] = [
  7_300_000,
  2 ** 31,
  2 ** 53,
  6e18,
  1e300,
  Number.MAX_VALUE,
  Infinity,
  -Infinity,
  -(2 ** 40),
  -1,
  0,
  0.25,
  Number.NaN,
  '12',
  'several',
  null,
];
const data = people(2000);
/** Rows of 16px (the least row height) in a grid 400px high, with room for what is drawn ahead. */
const MOST_ROWS = 120;
/** Elements of a grid of 400 by 800 pixels: generous, and far below one element per data row. */
const MOST_ELEMENTS = 6000;

async function settle(grid: AeGrid, props: Record<string, unknown>): Promise<void> {
  Object.assign(grid, props);
  await grid.whenIdle();
  const drawn = root(grid).querySelectorAll('[role="row"]').length;
  expect(drawn, JSON.stringify(props).slice(0, 120)).to.be.at.most(MOST_ROWS);
  expect(root(grid).querySelectorAll('*').length).to.be.at.most(MOST_ELEMENTS);
}

describe('numeric options with extreme values', function () {
  this.timeout(120_000);
  let warned: typeof console.warn;
  before(() => {
    // Each value outside its range is reported once on the console; that is not under test here.
    warned = console.warn;
    console.warn = () => {};
  });
  after(() => {
    console.warn = warned;
  });

  it('row and header heights', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    const started = performance.now();
    for (const value of EXTREMES) await settle(grid, { rowHeight: value, headerHeight: value });
    expect(performance.now() - started).to.be.below(30_000);
  });

  it('column sizes and merged columns', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    const started = performance.now();
    for (const value of EXTREMES) {
      await settle(grid, {
        columns: peopleColumns.map((column, index) => ({
          ...column,
          width: value,
          minWidth: value,
          maxWidth: value,
          flex: index === 1 ? value : undefined,
          colSpan: index === 0 ? value : undefined,
        })),
      });
    }
    expect(performance.now() - started).to.be.below(30_000);
  });

  it('pages', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    const started = performance.now();
    for (const value of EXTREMES) {
      await settle(grid, { pagination: { pageSize: value, page: value, pageSizes: [value, 25] } });
      // The pager offers sizes; it never has one entry for every page.
      expect(root(grid).querySelectorAll('[part~="pager"] *').length).to.be.below(200);
      const shown = grid.getPage()!;
      expect(shown.pageSize, String(value)).to.be.within(1, 1_000_000);
      expect(shown.page, String(value)).to.be.within(1, shown.pageCount);
    }
    // The setting is live: an ordinary size is taken as written.
    await settle(grid, { pagination: { pageSize: 30, page: 2 } });
    expect(grid.getPage()).to.include({ pageSize: 30, page: 2, pageCount: 67 });
    expect(performance.now() - started).to.be.below(30_000);
  });

  it('cells that draw marks, and editors', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    const started = performance.now();
    for (const value of EXTREMES) {
      await settle(grid, {
        columns: [
          { id: 'id', width: 90 },
          { id: 'amount', type: 'number', cell: { kind: 'rating', max: value } },
          {
            id: 'amount2',
            field: 'amount',
            type: 'number',
            cell: { kind: 'progress', min: value, max: value },
          },
          {
            id: 'amount3',
            field: 'amount',
            type: 'number',
            editable: true,
            format: { minimumFractionDigits: value, maximumFractionDigits: value },
            editor: { kind: 'number', step: value, precision: value, min: value, max: value },
          },
          {
            id: 'name',
            editable: true,
            editor: { kind: 'textarea', rows: value, maxLength: value },
          },
        ],
      });
      // A rating draws one mark for each point of its scale, which is 10 points at most.
      expect((cell(grid, 0, 2)?.textContent ?? '').length, String(value)).to.be.within(1, 10);
    }
    // The setting is live: an ordinary rating draws that many marks.
    await settle(grid, {
      columns: [
        { id: 'id', width: 90 },
        { id: 'amount', type: 'number', cell: { kind: 'rating', max: 7 } },
      ],
    });
    expect(cell(grid, 0, 2)?.textContent).to.match(/^[★☆]{7}$/);
    expect(performance.now() - started).to.be.below(30_000);
  });

  it('groups, pivot columns, charts and row details', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    const started = performance.now();
    for (const value of EXTREMES) {
      await settle(grid, {
        group: [{ column: 'city', limit: value }],
        charts: [
          {
            id: 'by-city',
            type: 'bar',
            category: 'city',
            series: ['amount'],
            maxCategories: value,
          },
        ],
        detail: { template: 'keyValue', fields: ['name', 'city'], height: value, maxHeight: value },
      });
      await settle(grid, {
        group: [],
        charts: [],
        detail: null,
        pivot: {
          rows: ['city'],
          columns: ['name'],
          values: [{ column: 'amount' }],
          maxColumns: value,
        },
      });
      await settle(grid, { pivot: null });
    }
    // The settings are live: ordinary values group, chart and pivot the rows.
    await settle(grid, {
      charts: [
        { id: 'by-city', type: 'bar', category: 'city', series: ['amount'], maxCategories: 3 },
      ],
    });
    const chart = (await grid.getChartData('by-city'))!;
    expect(chart.categories).to.have.length(3);
    expect(chart.totalCategories).to.equal(4);
    await settle(grid, {
      charts: [],
      pivot: { rows: ['city'], columns: ['name'], values: [{ column: 'amount' }], maxColumns: 4 },
    });
    // Four generated columns and the total of each row.
    const few = grid.getPivotColumns().length;
    expect(few).to.be.within(1, 5);
    await settle(grid, {
      pivot: { rows: ['city'], columns: ['name'], values: [{ column: 'amount' }], maxColumns: 40 },
    });
    expect(grid.getPivotColumns().length).to.be.above(few);
    expect(performance.now() - started).to.be.below(60_000);
  });

  it('selected ranges', async () => {
    const grid = await mount({ columns: peopleColumns, data, cellSelection: true });
    const started = performance.now();
    for (const value of EXTREMES) {
      await settle(grid, {
        ranges: [{ startRow: value, endRow: value, startColumn: 'id', endColumn: 'city' }],
      });
    }
    expect(performance.now() - started).to.be.below(30_000);
  });
});
