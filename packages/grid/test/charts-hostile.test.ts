import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart, AeGridChartData } from '../src/index';
import { mount, root } from './helpers';

const SIZE = { width: 1000, height: 640 };

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const panels = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('.chart')];
const svgOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('svg.chart-svg') as SVGSVGElement;
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const noteOf = (grid: AeGrid, id: string) =>
  (panel(grid, id).querySelector('.chart-note') as HTMLElement).textContent ?? '';
const emptyText = (grid: AeGrid, id: string) =>
  svgOf(grid, id).querySelector('.chart-empty')?.textContent ?? '';
const ticksOf = (grid: AeGrid, id: string) =>
  [...svgOf(grid, id).querySelectorAll('.chart-axis-value .chart-tick')].map((tick) =>
    Number(tick.getAttribute('data-tick')),
  );

async function dataOf(grid: AeGrid, id: string): Promise<AeGridChartData> {
  const data = (await grid.getChartData(id)) as AeGridChartData;
  await grid.whenIdle();
  return data;
}

function warnings(): { list: string[]; restore(): void } {
  const original = console.warn;
  const list: string[] = [];
  console.warn = (...args: unknown[]) => {
    list.push(args.map(String).join(' '));
  };
  return {
    list,
    restore() {
      console.warn = original;
    },
  };
}

/** Record the chart requests that go to a Worker while `run` runs. */
async function workerRequests(run: () => Promise<void>): Promise<Array<Record<string, unknown>>> {
  const seen: Array<Record<string, unknown>> = [];
  const original = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
    if (
      message !== null &&
      typeof message === 'object' &&
      (message as { t?: string }).t === 'chart'
    ) {
      seen.push(message as Record<string, unknown>);
    }
    return (original as (...args: unknown[]) => void).call(this, message, ...rest);
  } as typeof original;
  try {
    await run();
  } finally {
    Worker.prototype.postMessage = original;
  }
  return seen;
}

interface Order {
  id: number;
  shop: string;
  qty: number;
  cents: number;
}

/** Row objects with text categories, as application data is. */
function orders(count: number, shops: number): Order[] {
  const rows: Order[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    rows.push({ id: i, shop: `shop ${h % shops}`, qty: (h >>> 8) % 50, cents: (h >>> 4) % 10000 });
  }
  return rows;
}

const orderColumns = [
  { id: 'id', type: 'number' as const, width: 90 },
  { id: 'shop', header: 'Shop', width: 120 },
  { id: 'qty', header: 'Qty', type: 'number' as const, width: 90 },
  { id: 'cents', header: 'Cents', type: 'number' as const, width: 90 },
];

function sumBy(rows: readonly Order[], column: 'qty' | 'cents'): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) out.set(row.shop, (out.get(row.shop) ?? 0) + row[column]);
  return out;
}

const simple = [
  { id: 'name', header: 'Name' },
  { id: 'n', header: 'N', type: 'number' as const },
  { id: 'm', header: 'M', type: 'number' as const },
];

describe('ae-grid charts: large and hostile input', () => {
  describe('large data', () => {
    it('aggregates in the Worker, and the result is the one computed directly', async () => {
      const rows = orders(60_000, 37);
      const grid = await mount({ columns: orderColumns, data: rows, rowId: 'id' }, SIZE);
      let id = '';
      let data = null as AeGridChartData | null;
      const requests = await workerRequests(async () => {
        id = grid.createChart({
          type: 'bar',
          category: 'shop',
          series: ['qty', 'cents'],
        }) as string;
        data = await dataOf(grid, id);
      });
      // The rows were not reduced on the main thread: the request went to the Worker.
      expect(requests.length).to.equal(1);
      const result = data as unknown as AeGridChartData;
      const qty = sumBy(rows, 'qty');
      const cents = sumBy(rows, 'cents');
      expect(result.categories).to.deep.equal([...qty.keys()]);
      expect(result.series[0].values).to.deep.equal([...qty.values()]);
      expect(result.series[1].values).to.deep.equal([...cents.values()]);
      expect(result.rowCount).to.equal(60_000);
      expect(marks(grid, id).length).to.equal(74);
      expect(
        marks(grid, id)
          .filter((mark) => mark.getAttribute('data-series') === 'cents')
          .map((mark) => Number(mark.getAttribute('data-value'))),
      ).to.deep.equal([...cents.values()]);
    });

    it('follows filter, sort and edits of large data through the Worker', async () => {
      const rows = orders(60_000, 12);
      const grid = await mount(
        { columns: orderColumns, data: rows, rowId: 'id', editMode: 'apply' },
        SIZE,
      );
      const id = grid.createChart({ category: 'shop', series: ['qty'] }) as string;
      await dataOf(grid, id);
      let data = null as AeGridChartData | null;
      let requests = await workerRequests(async () => {
        grid.filters = { cents: { kind: 'number', op: 'lt', value: 2500 } };
        data = await dataOf(grid, id);
      });
      expect(requests.length).to.be.at.least(1);
      const few = rows.filter((row) => row.cents < 2500);
      let result = data as unknown as AeGridChartData;
      expect(result.rowCount).to.equal(few.length);
      expect(
        new Map(result.categories.map((name, i) => [name, result.series[0].values[i]])),
      ).to.deep.equal(sumBy(few, 'qty'));
      // Sorted: the categories come in the order of the rows, and a range names rows of that order.
      grid.filters = {};
      grid.sort = [{ column: 'cents', direction: 'desc' }];
      grid.updateChart(id, { rows: { start: 0, end: 9_999 } });
      result = await dataOf(grid, id);
      const sorted = rows
        .map((row, index) => ({ row, index }))
        .sort((a, b) => b.row.cents - a.row.cents || a.index - b.index)
        .slice(0, 10_000)
        .map((entry) => entry.row);
      expect(result.rowCount).to.equal(10_000);
      expect(result.categories).to.deep.equal([...sumBy(sorted, 'qty').keys()]);
      expect(result.series[0].values).to.deep.equal([...sumBy(sorted, 'qty').values()]);
      // An edit of the charted column, which the view neither sorts nor filters by.
      grid.sort = [];
      grid.updateChart(id, { rows: null } as never);
      await dataOf(grid, id);
      requests = await workerRequests(async () => {
        grid.applyEdits([
          { rowId: 7, columnId: 'qty', value: 1_000_000 },
          { rowId: 59_999, columnId: 'shop', value: 'a new shop' },
        ]);
        data = await dataOf(grid, id);
      });
      expect(requests.length).to.be.at.least(1);
      result = data as unknown as AeGridChartData;
      expect(rows[7].qty).to.equal(1_000_000);
      expect(result.categories).to.include('a new shop');
      expect(
        new Map(result.categories.map((name, i) => [name, result.series[0].values[i]])),
      ).to.deep.equal(sumBy(rows, 'qty'));
    });

    it('orders by value and keeps the largest when the categories are cut', async () => {
      const rows = orders(60_000, 500);
      const grid = await mount({ columns: orderColumns, data: rows, rowId: 'id' }, SIZE);
      const id = grid.createChart({
        category: 'shop',
        series: ['cents'],
        order: 'value',
        maxCategories: 10,
      }) as string;
      const data = await dataOf(grid, id);
      const top = [...sumBy(rows, 'cents')].sort((a, b) => b[1] - a[1]).slice(0, 10);
      expect(data.series[0].values).to.deep.equal(top.map((entry) => entry[1]));
      expect(data.categories).to.deep.equal(top.map((entry) => entry[0]));
      expect(data.totalCategories).to.equal(500);
      expect(data.truncated).to.equal(true);
      expect(noteOf(grid, id)).to.equal('Showing 10 of 500 categories');
    });

    it('100,000 categories are cut to the cap, and the chart says so', async () => {
      const n = 100_000;
      const names: string[] = Array.from({ length: n });
      const values = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        names[i] = `c${i}`;
        values[i] = i % 97;
      }
      const grid = await mount(
        {
          columns: [
            { id: 'name', header: 'Name' },
            { id: 'v', header: 'V', type: 'number' },
          ],
          data: { columns: { name: names, v: values }, rowCount: n },
        },
        SIZE,
      );
      const id = grid.createChart({ category: 'name', series: ['v'] }) as string;
      let data = await dataOf(grid, id);
      // 100 categories unless the chart asks for more.
      expect(data.categories.length).to.equal(100);
      expect(data.categories[0]).to.equal('c0');
      expect(data.categories[99]).to.equal('c99');
      expect(data.series[0].values.slice(0, 5)).to.deep.equal([0, 1, 2, 3, 4]);
      expect(data.totalCategories).to.equal(n);
      expect(data.truncated).to.equal(true);
      expect(marks(grid, id).length).to.equal(100);
      expect(noteOf(grid, id)).to.equal('Showing 100 of 100,000 categories');
      // The note is announced too.
      expect(
        (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent,
      ).to.equal('Showing 100 of 100,000 categories');
      // Asking for everything gets the most a chart draws.
      const warned = warnings();
      try {
        grid.updateChart(id, { maxCategories: 1e9 });
      } finally {
        warned.restore();
      }
      expect(grid.charts[0].maxCategories).to.equal(2000);
      data = await dataOf(grid, id);
      expect(data.categories.length).to.equal(2000);
      expect(marks(grid, id).length).to.be.at.most(2000);
      expect(noteOf(grid, id)).to.equal('Showing 2,000 of 100,000 categories');
      expect(svgOf(grid, id).querySelectorAll('*').length).to.be.lessThan(9000);
    });

    it('a chart removed while it is computed leaves nothing behind', async () => {
      const rows = orders(60_000, 9);
      const grid = await mount({ columns: orderColumns, data: rows, rowId: 'id' }, SIZE);
      const id = grid.createChart({ category: 'shop', series: ['qty'] }) as string;
      const pending = grid.getChartData(id);
      grid.removeChart(id);
      expect(await pending).to.equal(null);
      await grid.whenIdle();
      expect(panels(grid).length).to.equal(0);
      expect(root(grid).querySelectorAll('.chart-dock .chart').length).to.equal(0);
      // New data while a chart is computed: the chart ends up with the new data.
      const next = grid.createChart({ category: 'shop', series: ['qty'] }) as string;
      void grid.getChartData(next);
      const other = orders(51_000, 4);
      grid.data = other;
      const data = await dataOf(grid, next);
      expect(data.rowCount).to.equal(51_000);
      expect(data.series[0].values).to.deep.equal([...sumBy(other, 'qty').values()]);
    });
  });

  describe('caps', () => {
    it('keeps at most fifty series and at most five thousand marks', async () => {
      const cols: Array<Record<string, unknown>> = [{ id: 'name', header: 'Name' }];
      for (let s = 0; s < 80; s++) cols.push({ id: `v${s}`, type: 'number', width: 60 });
      const rows = [];
      for (let i = 0; i < 3000; i++) {
        const row: Record<string, unknown> = { name: `n${i}` };
        for (let s = 0; s < 80; s++) row[`v${s}`] = (i + s) % 9;
        rows.push(row);
      }
      const warned = warnings();
      try {
        const grid = await mount({ columns: cols, data: rows }, SIZE);
        const id = grid.createChart({
          category: 'name',
          series: cols.slice(1).map((col) => col.id as string),
          maxCategories: 2000,
        }) as string;
        expect((grid.charts[0].series as string[]).length).to.equal(50);
        expect(warned.list.some((text) => text.includes('50'))).to.equal(true);
        const data = await dataOf(grid, id);
        expect(data.series.length).to.equal(50);
        // 50 series: 100 categories, however many were asked for.
        expect(data.categories.length).to.equal(100);
        // Five thousand values are drawn, as one path per series: no element per value.
        expect(marks(grid, id).length).to.equal(0);
        expect(svgOf(grid, id).querySelectorAll('path.chart-series').length).to.equal(50);
        expect(svgOf(grid, id).querySelectorAll('*').length < 500).to.equal(true);
        expect(data.truncated).to.equal(true);
        expect(noteOf(grid, id)).to.equal('Showing 100 of 3,000 categories');
        // Ten thousand names, most of them of no column: cut before anything is looked up.
        const many = Array.from({ length: 10_000 }, (_, i) => `x${i}`);
        grid.updateChart(id, { series: many });
        expect((grid.charts[0].series as string[]).length).to.equal(50);
        await dataOf(grid, id);
        expect(emptyText(grid, id)).to.equal('No number column to chart');
        // The same name ten thousand times is one series.
        grid.updateChart(id, { series: Array.from({ length: 10_000 }, () => 'v1') });
        expect(grid.charts[0].series).to.deep.equal(['v1']);
      } finally {
        warned.restore();
      }
    });

    it('charts one by one at most a bounded number of rows and says so', async () => {
      const rows = Array.from({ length: 5000 }, (_, i) => ({ name: `n${i}`, n: i % 13, m: 1 }));
      const grid = await mount({ columns: simple, data: rows }, SIZE);
      const id = grid.createChart({ category: 'name', series: ['n'], aggregate: 'none' }) as string;
      const data = await dataOf(grid, id);
      expect(data.categories.length).to.equal(100);
      expect(data.series[0].values).to.deep.equal(rows.slice(0, 100).map((row) => row.n));
      expect(data.truncated).to.equal(true);
      expect(noteOf(grid, id)).to.equal('Showing the first 100 of 5,000 rows');
    });

    it('long labels are cut: to 200 characters as data, to what fits on the drawing', async () => {
      const long = 'L'.repeat(5000);
      const rows = [
        { name: long, n: 2 },
        { name: 'b', n: 3 },
      ];
      const grid = await mount({ columns: simple, data: rows }, SIZE);
      const warned = warnings();
      let id = '';
      try {
        id = grid.createChart({
          category: 'name',
          series: ['n'],
          table: true,
          title: 'T'.repeat(5000),
        }) as string;
        await dataOf(grid, id);
      } finally {
        warned.restore();
      }
      expect(warned.list.some((text) => text.includes('title'))).to.equal(true);
      expect((grid.charts[0].title as string).length).to.equal(200);
      const texts = [...svgOf(grid, id).querySelectorAll('text')].map(
        (text) => text.textContent ?? '',
      );
      expect(Math.max(...texts.map((text) => text.length))).to.be.at.most(60);
      expect(texts.some((text) => text.startsWith('LLL') && text.endsWith('…'))).to.equal(true);
      // A name is at most 200 characters, wherever it is shown.
      expect(panel(grid, id).querySelector('tbody th')?.textContent).to.equal(
        `${'L'.repeat(199)}…`,
      );
      // The drawing stays inside its box.
      const plot = (
        panel(grid, id).querySelector('.chart-plot') as HTMLElement
      ).getBoundingClientRect();
      for (const mark of marks(grid, id)) {
        const box = mark.getBoundingClientRect();
        expect(box.left).to.be.at.least(plot.left - 1);
        expect(box.right).to.be.at.most(plot.right + 1);
      }
    });
  });

  describe('numbers that cannot be drawn', () => {
    it('NaN is no value; infinite and absurdly large values are left out and counted', async () => {
      const rows = [
        { name: 'a', n: 4, m: 1 },
        { name: 'b', n: NaN, m: 2 },
        { name: 'c', n: Infinity, m: 3 },
        { name: 'd', n: -Infinity, m: 4 },
        { name: 'e', n: 1e308, m: 5 },
        { name: 'f', n: -2, m: 6 },
      ];
      const grid = await mount({ columns: simple, data: rows }, SIZE);
      const id = grid.createChart({
        category: 'name',
        series: ['n', 'm'],
        aggregate: 'none',
      }) as string;
      const data = await dataOf(grid, id);
      expect(data.series[0].values).to.deep.equal([4, null, Infinity, -Infinity, 1e308, -2]);
      const drawn = marks(grid, id).filter((mark) => mark.getAttribute('data-series') === 'n');
      expect(drawn.map((mark) => mark.getAttribute('data-value'))).to.deep.equal(['4', '-2']);
      expect(noteOf(grid, id)).to.equal('3 values are not finite numbers and are not drawn');
      // The axis is made of the values that are drawn.
      const ticks = ticksOf(grid, id);
      expect(ticks.every((tick) => Number.isFinite(tick))).to.equal(true);
      expect(ticks[0]).to.be.at.most(-2);
      expect(ticks[ticks.length - 1]).to.be.at.least(6);
      expect(ticks[ticks.length - 1]).to.be.at.most(10);
      // Every number on the drawing is finite.
      for (const el of svgOf(grid, id).querySelectorAll('*')) {
        for (const attribute of el.attributes) {
          expect(
            /NaN|Infinity/.test(attribute.value) && attribute.name !== 'data-value',
            attribute.name,
          ).to.equal(false);
        }
      }
      for (const type of ['bar', 'line', 'area', 'pie', 'donut'] as const) {
        grid.updateChart(id, { type });
        await dataOf(grid, id);
        for (const el of svgOf(grid, id).querySelectorAll('*')) {
          for (const name of [
            'd',
            'x',
            'y',
            'width',
            'height',
            'transform',
            'x1',
            'y1',
            'x2',
            'y2',
          ]) {
            const value = el.getAttribute(name);
            expect(
              value === null || !/NaN|Infinity/.test(value),
              `${type} ${name}=${value}`,
            ).to.equal(true);
          }
        }
      }
    });

    it('sums that overflow are left out; a stack of huge values does not break the axis', async () => {
      const rows = [
        { name: 'a', n: 1e308, m: 5 },
        { name: 'a', n: 1e308, m: 5 },
        { name: 'b', n: 9e299, m: 9e299 },
        { name: 'c', n: 3, m: 4 },
      ];
      const grid = await mount({ columns: simple, data: rows }, SIZE);
      const id = grid.createChart({
        category: 'name',
        series: ['n', 'm'],
        stack: 'stacked',
      }) as string;
      const data = await dataOf(grid, id);
      expect(data.series[0].values[0]).to.equal(Infinity);
      const values = marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')));
      expect(values.includes(Infinity)).to.equal(false);
      expect(noteOf(grid, id)).to.match(
        /^\d+ values? (is|are) not (a )?finite numbers? and (is|are) not drawn$/,
      );
      const ticks = ticksOf(grid, id);
      expect(ticks.length).to.be.within(2, 13);
      expect(ticks.every((tick) => Number.isFinite(tick))).to.equal(true);
      for (const mark of marks(grid, id)) {
        const box = mark.getBBox();
        expect(Number.isFinite(box.width) && Number.isFinite(box.height)).to.equal(true);
      }
    });

    it('all values equal, all zero, one value, and tiny differences still make an axis', async () => {
      const grid = await mount({ columns: simple, data: [{ name: 'a', n: 0, m: 0 }] }, SIZE);
      const id = grid.createChart({ category: 'name', series: ['n'] }) as string;
      const cases: Array<[number[], number, number]> = [
        [[0, 0, 0], 0, 0],
        [[7, 7, 7], 0, 7],
        [[-3, -3], -3, 0],
        [[5], 0, 5],
        [[1e-12, 2e-12], 0, 2e-12],
        [[1e15, 1e15 + 2], 0, 1e15 + 2],
        [[-1e300, 1e300], -1e300, 1e300],
        [[0.1 + 0.2, 0.3], 0, 0.30000000000000004],
      ];
      for (const [values, low, high] of cases) {
        grid.data = values.map((n, i) => ({ name: `k${i}`, n, m: 0 }));
        await dataOf(grid, id);
        const ticks = ticksOf(grid, id);
        expect(ticks.length, String(values)).to.be.within(2, 13);
        expect(ticks[0], String(values)).to.be.at.most(low);
        expect(ticks[ticks.length - 1], String(values)).to.be.at.least(high);
        for (let i = 1; i < ticks.length; i++) {
          expect(ticks[i], String(values)).to.be.greaterThan(ticks[i - 1]);
        }
        expect(marks(grid, id).length, String(values)).to.equal(values.length);
      }
    });

    it('no rows, no columns and no data draw a message instead of a chart', async () => {
      const grid = await mount({ columns: simple, data: [] }, SIZE);
      const id = grid.createChart({ category: 'name', series: ['n'] }) as string;
      await dataOf(grid, id);
      expect(emptyText(grid, id)).to.equal('No rows to chart');
      expect(marks(grid, id).length).to.equal(0);
      grid.data = [{ name: 'a', n: null, m: null }];
      await dataOf(grid, id);
      expect(emptyText(grid, id)).to.equal('No values to chart');
      const warned = warnings();
      try {
        grid.columns = [{ id: 'other' }];
        await dataOf(grid, id);
        expect(emptyText(grid, id)).to.equal('No number column to chart');
        expect(warned.list.some((text) => text.includes('does not exist'))).to.equal(true);
        // A range far outside the rows.
        grid.columns = simple;
        grid.data = [{ name: 'a', n: 1, m: 2 }];
        grid.updateChart(id, { rows: { start: 1e9, end: 2e9 } });
        await dataOf(grid, id);
        expect(emptyText(grid, id)).to.equal('No rows to chart');
      } finally {
        warned.restore();
      }
    });
  });

  describe('hostile descriptions', () => {
    it('charts given as anything but a list of objects never throw', async () => {
      const grid = await mount(
        {
          columns: simple,
          data: [
            { name: 'a', n: 1, m: 2 },
            { name: 'b', n: 3, m: 4 },
          ],
        },
        SIZE,
      );
      const warned = warnings();
      try {
        for (const bad of [
          'x',
          5,
          null,
          undefined,
          true,
          { a: 1 },
          () => 1,
          Symbol('s'),
          new Map(),
        ]) {
          grid.charts = bad as never;
          expect(grid.charts, String(bad)).to.deep.equal([]);
        }
        const cyclic: Record<string, unknown> = { type: 'bar', category: 'name', series: ['n'] };
        cyclic.self = cyclic;
        cyclic.series = ['n', cyclic];
        grid.charts = [
          null,
          5,
          'x',
          [],
          { type: {}, series: 'n' },
          { id: {}, type: 'nope', stack: 7, order: [], aggregate: 'median', placement: 'top' },
          { rows: { start: -5, end: 1e99 }, maxCategories: -1, source: 'sql' },
          { rows: { start: NaN, end: 'x' }, hiddenSeries: 5, legend: 'yes', live: 0 },
          cyclic,
          JSON.parse('{"__proto__": {"polluted": 1}, "type": "line", "series": ["n"]}'),
        ] as never;
        expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
        const charts = grid.charts;
        expect(charts.length).to.be.within(1, 8);
        const text = JSON.stringify(charts);
        expect(text.length).to.be.lessThan(4000);
        for (const chart of charts) {
          expect(typeof chart.id).to.equal('string');
          // A column chart reads back without a type, like every key that has its default.
          expect([undefined, 'bar', 'line', 'area', 'pie', 'donut', 'scatter']).to.include(
            chart.type,
          );
          expect(
            chart.stack === undefined || ['stacked', 'percent'].includes(chart.stack),
          ).to.equal(true);
          expect(
            chart.placement === undefined || ['side', 'dialog'].includes(chart.placement),
          ).to.equal(true);
          if (chart.rows) {
            expect(Number.isInteger(chart.rows.start) && chart.rows.start >= 0).to.equal(true);
            expect(Number.isInteger(chart.rows.end) && chart.rows.end >= chart.rows.start).to.equal(
              true,
            );
          }
          if (chart.maxCategories !== undefined) expect(chart.maxCategories).to.be.within(1, 2000);
        }
        expect(warned.list.length).to.be.at.least(5);
        // Every chart that came through is drawn, or says why not.
        await grid.whenIdle();
        for (const chart of charts) await dataOf(grid, chart.id as string);
        expect(panels(grid).length).to.equal(charts.length);
        // The same through the view and the methods.
        grid.view = { charts: 'nope' } as never;
        await grid.whenIdle();
        expect(grid.charts).to.deep.equal([]);
        for (const bad of [
          'x',
          42,
          [],
          null,
          undefined,
          { series: {} },
          { type: 'pie', rows: 'all' },
        ]) {
          const id = grid.createChart(bad as never);
          expect(id === null || typeof id === 'string').to.equal(true);
        }
        const id = grid.charts[0].id as string;
        for (const bad of ['x', 42, [], null, undefined]) {
          expect(grid.updateChart(id, bad as never)).to.equal(false);
          expect(grid.updateChart(bad as never, { type: 'pie' })).to.equal(false);
          expect(grid.removeChart(bad as never)).to.equal(false);
        }
        // The id of a chart cannot be changed.
        grid.updateChart(id, { id: 'other', type: 'line' });
        expect(grid.charts[0].id).to.equal(id);
        expect(grid.charts[0].type).to.equal('line');
        await grid.whenIdle();
      } finally {
        warned.restore();
      }
    });

    it('markup in labels, headers and titles is text', async () => {
      const evil = '<img src=x onerror="window.__chartEvil = 1">';
      const rows = [
        { name: evil, n: 3, m: 1 },
        { name: '<script>window.__chartEvil = 2</script>', n: 4, m: 2 },
        { name: '"><svg onload=alert(1)>', n: 5, m: 3 },
      ];
      const cols = [
        { id: 'name', header: `<b>${evil}</b>` },
        { id: 'n', header: evil, type: 'number' as const },
        { id: 'm', header: '</text><script>1</script>', type: 'number' as const },
      ];
      const grid = await mount({ columns: cols, data: rows }, SIZE);
      const id = grid.createChart({
        category: 'name',
        series: ['n', 'm'],
        table: true,
        title: `${evil}</div><script>window.__chartEvil = 3</script>`,
      }) as string;
      for (const type of ['column', 'pie', 'line'] as const) {
        grid.updateChart(id, { type });
        await dataOf(grid, id);
        const shadow = root(grid);
        expect(shadow.querySelectorAll('img, script, [onerror], [onload]').length, type).to.equal(
          0,
        );
        expect(shadow.querySelectorAll('svg svg').length, type).to.equal(0);
      }
      expect((window as unknown as { __chartEvil?: number }).__chartEvil).to.equal(undefined);
      expect(panel(grid, id).querySelector('.chart-title')?.textContent).to.equal(
        `${evil}</div><script>window.__chartEvil = 3</script>`,
      );
      expect(panel(grid, id).querySelector('tbody th')?.textContent).to.equal(evil);
      expect(panel(grid, id).querySelector('.chart-legend button')?.textContent).to.equal(evil);
      // The file carries the text as text too.
      const blob = (await grid.exportChart(id)) as Blob;
      const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
      expect(doc.querySelector('parsererror')).to.equal(null);
      expect(doc.querySelectorAll('script, img, image, [onerror], [onload]').length).to.equal(0);
      expect(doc.querySelector('title')?.textContent).to.include('<script>');
    });

    it('every type of chart is drawn while a pivot is on display, also one that reads rows', async () => {
      const rows = Array.from({ length: 240 }, (_, i) => ({
        name: `n${i % 6}`,
        kind: `k${i % 3}`,
        n: (i * 7) % 11,
        m: i % 5,
      }));
      const failures: string[] = [];
      const onError = (event: ErrorEvent) => {
        failures.push(String(event.message));
        event.preventDefault();
      };
      const onRejection = (event: PromiseRejectionEvent) => {
        failures.push(String(event.reason));
        event.preventDefault();
      };
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
      try {
        const grid = await mount(
          {
            columns: [...simple, { id: 'kind', header: 'Kind' }],
            data: rows,
            pivot: {
              rows: [{ column: 'name' }],
              values: [{ column: 'n', aggregate: 'sum' }],
            },
          } as never,
          SIZE,
        );
        await grid.whenIdle();
        const types = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const;
        for (const type of types) {
          const charts: AeGridChart[] = [
            { id: 'rows', type, category: type === 'scatter' ? 'm' : 'name', series: ['n'] },
            {
              id: 'each',
              type,
              category: type === 'scatter' ? 'm' : 'name',
              series: ['n'],
              aggregate: 'none',
            },
            { id: 'pivot', type, source: 'pivot' },
          ];
          grid.charts = charts;
          await grid.whenIdle();
          for (const chart of charts) {
            const data = await dataOf(grid, chart.id as string);
            const what = `${type} ${chart.id}`;
            expect(data.type, what).to.equal(type);
            // Drawn, or said why not: never a panel that stayed empty after an error.
            const drawn = marks(grid, chart.id as string).length;
            const said = emptyText(grid, chart.id as string);
            expect(drawn > 0 || said !== '', what).to.equal(true);
            for (const series of data.series) {
              expect(series.values.length, what).to.equal(data.categories.length);
              if (series.x) expect(series.x.length, what).to.equal(data.categories.length);
            }
          }
          // A scatter chart of rows of the data, read while the pivot is shown: a point per
          // x value, at that x, with the sum of the rows that have it.
          if (type === 'scatter') {
            const data = await dataOf(grid, 'rows');
            const sums = new Map<number, number>();
            for (const row of rows) sums.set(row.m, (sums.get(row.m) ?? 0) + row.n);
            const points = new Map(
              (data.series[0].x as number[]).map((x, at) => [x, data.series[0].values[at]]),
            );
            expect(points).to.deep.equal(sums);
            expect(marks(grid, 'rows').length).to.equal(5);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(failures).to.deep.equal([]);
      } finally {
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
      }
    });

    it('many changes in a row end in the last state', async () => {
      const rows = Array.from({ length: 300 }, (_, i) => ({ name: `n${i % 6}`, n: i, m: i % 5 }));
      const grid = await mount({ columns: simple, data: rows }, SIZE);
      const id = grid.createChart({ category: 'name', series: ['n'] }) as string;
      const types = ['column', 'bar', 'line', 'area', 'pie', 'donut'] as const;
      for (let i = 0; i < 200; i++) {
        grid.updateChart(id, {
          type: types[i % types.length],
          series: i % 2 ? ['n'] : ['n', 'm'],
          maxCategories: 2 + (i % 5),
        } as AeGridChart);
      }
      grid.updateChart(id, { type: 'column', series: ['m'], maxCategories: 4 });
      const data = await dataOf(grid, id);
      expect(data.type).to.equal('column');
      expect(data.series.map((series) => series.id)).to.deep.equal(['m']);
      expect(data.categories.length).to.equal(4);
      expect(marks(grid, id).length).to.equal(4);
      expect(marks(grid, id).every((mark) => mark.tagName === 'rect')).to.equal(true);
      expect(panels(grid).length).to.equal(1);
    });
  });
});
