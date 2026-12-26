import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridChart,
  AeGridChartChangeEventDetail,
  AeGridChartData,
  AeGridChartRenderEventDetail,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { DEFAULT_MESSAGES } from '../src/internal/messages';
import { media, pause } from './input';
import { columnar, mount, root } from './helpers';

// ---------------------------------------------------------------- data and reference

interface Sale {
  id: string;
  region: string;
  product: string;
  day: string;
  units: number | null;
  price: number;
  delta: number;
}

const REGIONS = ['North', 'South', 'East', 'West', 'Central'];
const PRODUCTS = ['Fig', 'Kiwi', 'Lime'];

/** Deterministic rows of whole numbers, so sums are exact; some cells are empty. */
function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    out.push({
      id: `s${i}`,
      region: REGIONS[h % 5],
      product: PRODUCTS[(h >>> 3) % 3],
      day: `2024-${String(((h >>> 5) % 12) + 1).padStart(2, '0')}-01`,
      units: h % 13 === 0 ? null : (h >>> 7) % 40,
      price: 5 + ((h >>> 9) % 95),
      delta: ((h >>> 11) % 61) - 30,
    });
  }
  return out;
}

const columns = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'region', header: 'Region', width: 100 },
  { id: 'product', header: 'Product', width: 100 },
  { id: 'day', header: 'Day', type: 'date' as const, width: 120 },
  { id: 'units', header: 'Units', type: 'number' as const, width: 90, editable: true },
  { id: 'price', header: 'Price', type: 'number' as const, width: 90, editable: true },
  { id: 'delta', header: 'Delta', type: 'number' as const, width: 90 },
];

type Fn = 'sum' | 'avg' | 'min' | 'max' | 'count';

/** Reference: categories in order of first appearance, each with the aggregate of a column. */
function reference(
  rows: readonly Record<string, unknown>[],
  category: string,
  column: string,
  fn: Fn = 'sum',
): Map<string, number | null> {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const key = String(row[category]);
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    const value = row[column];
    if (typeof value === 'number') list.push(value);
  }
  const out = new Map<string, number | null>();
  for (const [key, list] of groups) {
    if (fn === 'count') out.set(key, list.length);
    else if (list.length === 0) out.set(key, null);
    else if (fn === 'sum')
      out.set(
        key,
        list.reduce((a, b) => a + b, 0),
      );
    else if (fn === 'avg') out.set(key, list.reduce((a, b) => a + b, 0) / list.length);
    else if (fn === 'min') out.set(key, Math.min(...list));
    else out.set(key, Math.max(...list));
  }
  return out;
}

// ---------------------------------------------------------------- reading a chart

const SIZE = { width: 1000, height: 640 };

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const panels = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('.chart')];
const svgOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('svg.chart-svg') as SVGSVGElement;
const plotOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('.chart-plot') as HTMLElement;
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const noteOf = (grid: AeGrid, id: string) =>
  (panel(grid, id).querySelector('.chart-note') as HTMLElement).textContent ?? '';
const emptyText = (grid: AeGrid, id: string) =>
  svgOf(grid, id).querySelector('.chart-empty')?.textContent ?? '';
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';

/** The values the marks of a series carry, by category label. */
function drawn(grid: AeGrid, id: string, data: AeGridChartData, series: string) {
  const out = new Map<string, number>();
  for (const mark of marks(grid, id)) {
    if (mark.getAttribute('data-series') !== series) continue;
    const category = data.categories[Number(mark.getAttribute('data-category'))];
    out.set(category, Number(mark.getAttribute('data-value')));
  }
  return out;
}

/** The numbers of the data table of a chart: one map per series column, by row header. */
function tabled(grid: AeGrid, id: string): Map<string, Map<string, number>> {
  const table = panel(grid, id).querySelector('table.chart-table') as HTMLTableElement;
  const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent ?? '');
  const out = new Map<string, Map<string, number>>();
  for (const head of heads.slice(1)) out.set(head, new Map());
  for (const tr of table.querySelectorAll('tbody tr')) {
    const name = tr.querySelector('th')?.textContent ?? '';
    [...tr.querySelectorAll('td')].forEach((td, index) => {
      const value = td.getAttribute('data-value');
      if (value !== null)
        (out.get(heads[index + 1]) as Map<string, number>).set(name, Number(value));
    });
  }
  return out;
}

const ticksOf = (grid: AeGrid, id: string, axis: 'value' | 'category' = 'value') =>
  [...svgOf(grid, id).querySelectorAll(`.chart-axis-${axis} .chart-tick`)].map((tick) =>
    Number(tick.getAttribute('data-tick')),
  );

function present<K>(map: Map<K, number | null>): Map<K, number> {
  const out = new Map<K, number>();
  for (const [key, value] of map) if (value !== null) out.set(key, value);
  return out;
}

async function chartOf(
  props: Record<string, unknown>,
  chart: AeGridChart,
  size = SIZE,
): Promise<{ grid: AeGrid; id: string; data: AeGridChartData }> {
  const grid = await mount(props as never, size);
  const id = grid.createChart(chart) as string;
  expect(id, 'createChart() returns an id').to.be.a('string');
  const data = (await grid.getChartData(id)) as AeGridChartData;
  await grid.whenIdle();
  return { grid, id, data };
}

async function dataOf(grid: AeGrid, id: string): Promise<AeGridChartData> {
  const data = (await grid.getChartData(id)) as AeGridChartData;
  await grid.whenIdle();
  return data;
}

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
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

const rgb = (text: string): [number, number, number] => {
  const probe = document.createElement('span');
  probe.style.color = text;
  document.body.appendChild(probe);
  const parts = getComputedStyle(probe).color.match(/[\d.]+/g) as string[];
  probe.remove();
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
};
const luminance = ([r, g, b]: [number, number, number]) => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const DATA = sales(400);

describe('ae-grid charts', () => {
  describe('values', () => {
    it('draws one bar per category whose value is the sum computed from the data', async () => {
      const renders = [] as AeGridChartRenderEventDetail[];
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      grid.addEventListener('ae-grid-chart-render', (event) =>
        renders.push((event as CustomEvent<AeGridChartRenderEventDetail>).detail),
      );
      const id = grid.createChart({
        type: 'column',
        category: 'region',
        series: ['units', 'price'],
        table: true,
      }) as string;
      const data = await dataOf(grid, id);
      const units = present(reference(DATA, 'region', 'units'));
      const price = present(reference(DATA, 'region', 'price'));
      // Categories in the order of their first row.
      expect(data.categories).to.deep.equal([...units.keys()]);
      expect(data.categories.length).to.equal(5);
      expect(marks(grid, id).length).to.equal(10);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([...units]);
      expect([...drawn(grid, id, data, 'price')]).to.deep.equal([...price]);
      // The data-table alternative holds the same numbers.
      const table = tabled(grid, id);
      expect([...(table.get('Units') as Map<string, number>)]).to.deep.equal([...units]);
      expect([...(table.get('Price') as Map<string, number>)]).to.deep.equal([...price]);
      // And so does what the method reports.
      expect(data.series.map((series) => series.id)).to.deep.equal(['units', 'price']);
      expect(data.series[0].values).to.deep.equal([...units.values()]);
      expect(data.rowCount).to.equal(400);
      expect(data.totalCategories).to.equal(5);
      expect(data.truncated).to.equal(false);
      expect(renders[renders.length - 1]).to.deep.equal({
        chartId: id,
        type: 'column',
        categories: 5,
        series: 2,
        marks: 10,
        rowCount: 400,
        totalCategories: 5,
        truncated: false,
      });
    });

    for (const fn of ['sum', 'avg', 'min', 'max', 'count'] as const) {
      it(`aggregates with ${fn} exactly as a direct computation does`, async () => {
        const { grid, id, data } = await chartOf(
          { columns, data: DATA, rowId: 'id' },
          { type: 'bar', category: 'product', series: ['units', 'delta'], aggregate: fn },
        );
        const units = present(reference(DATA, 'product', 'units', fn));
        const delta = present(reference(DATA, 'product', 'delta', fn));
        expect([...drawn(grid, id, data, 'units')]).to.deep.equal([...units]);
        expect([...drawn(grid, id, data, 'delta')]).to.deep.equal([...delta]);
        expect(data.series[0].label).to.equal(
          fn === 'sum'
            ? 'Units'
            : `Units (${DEFAULT_MESSAGES[`agg${fn[0].toUpperCase()}${fn.slice(1)}` as 'aggAvg']})`,
        );
      });
    }

    it('charts a date column as categories, in date order when asked', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id', locale: 'en-US' },
        { type: 'line', category: 'day', series: ['price'], order: 'category' },
      );
      const byDay = reference(DATA, 'day', 'price');
      const days = [...byDay.keys()].sort();
      expect(days.length).to.equal(12);
      expect(data.categories[0]).to.equal('Jan 1, 2024');
      expect(data.categories[11]).to.equal('Dec 1, 2024');
      expect(data.series[0].values).to.deep.equal(days.map((day) => byDay.get(day)));
      expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')))).to.deep.equal(
        days.map((day) => byDay.get(day)),
      );
      // One line through the twelve points.
      const line = svgOf(grid, id).querySelector('.chart-line') as SVGPathElement;
      expect((line.getAttribute('d') as string).match(/[ML]/g)?.length).to.equal(12);
    });

    it('orders categories by label, by value and as the rows are', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      const sums = present(reference(DATA, 'region', 'units'));
      expect((await dataOf(grid, id)).categories).to.deep.equal([...sums.keys()]);
      grid.updateChart(id, { order: 'category' });
      expect((await dataOf(grid, id)).categories).to.deep.equal([...sums.keys()].sort());
      grid.updateChart(id, { order: 'value' });
      const down = [...sums].sort((a, b) => b[1] - a[1]);
      let data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal(down.map((entry) => entry[0]));
      expect(data.series[0].values).to.deep.equal(down.map((entry) => entry[1]));
      grid.updateChart(id, { order: 'valueAsc' });
      data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal(down.reverse().map((entry) => entry[0]));
      expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')))).to.deep.equal(
        down.map((entry) => entry[1]),
      );
    });

    it('charts rows one by one when nothing is aggregated', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA.slice(0, 30), rowId: 'id' },
        { type: 'column', category: 'id', series: ['price'], aggregate: 'none' },
      );
      expect(data.categories).to.deep.equal(DATA.slice(0, 30).map((row) => row.id));
      expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')))).to.deep.equal(
        DATA.slice(0, 30).map((row) => row.price),
      );
    });

    it('a category without numbers has no mark and no number in the table', async () => {
      const rows = [
        { id: 'a', region: 'North', units: 3 },
        { id: 'b', region: 'South', units: null },
        { id: 'c', region: 'East', units: 0 },
      ];
      const { grid, id, data } = await chartOf(
        { columns: columns.slice(0, 5), data: rows, rowId: 'id' },
        { category: 'region', series: ['units'], table: true },
      );
      expect(data.series[0].values).to.deep.equal([3, null, 0]);
      expect(marks(grid, id).map((mark) => mark.getAttribute('data-category'))).to.deep.equal([
        '0',
        '2',
      ]);
      const cells = [...panel(grid, id).querySelectorAll('tbody td')];
      expect(cells.map((cell) => cell.textContent)).to.deep.equal(['3', '', '0']);
      expect(cells.map((cell) => cell.getAttribute('data-value'))).to.deep.equal(['3', null, '0']);
    });
  });

  describe('axes and geometry', () => {
    it('the ticks of the value axis cover every value, zero included, in even steps', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { type: 'column', category: 'region', series: ['units', 'delta'] },
      );
      const values = data.series.flatMap((series) => series.values as number[]);
      const ticks = ticksOf(grid, id);
      expect(ticks.length).to.be.within(3, 13);
      expect(ticks[0]).to.be.at.most(Math.min(0, ...values));
      expect(ticks[ticks.length - 1]).to.be.at.least(Math.max(...values));
      expect(ticks).to.include(0);
      const step = ticks[1] - ticks[0];
      for (let i = 2; i < ticks.length; i++) {
        expect(ticks[i] - ticks[i - 1]).to.be.closeTo(step, Math.abs(step) * 1e-9);
      }
      // A step is 1, 2 or 5 times a power of ten.
      const mantissa = step / 10 ** Math.floor(Math.log10(step));
      expect([1, 2, 5].some((n) => Math.abs(mantissa - n) < 1e-9)).to.equal(true);
      // The labels of the ticks are on the drawing.
      const texts = [...svgOf(grid, id).querySelectorAll('.chart-axis-value text')];
      expect(texts.length).to.equal(ticks.length);
    });

    it('ticks reach below zero when values are negative, and bars hang from the zero line', async () => {
      const rows = [
        { id: 'a', region: 'North', delta: -30 },
        { id: 'b', region: 'South', delta: 45 },
        { id: 'c', region: 'East', delta: -5 },
      ];
      const { grid, id } = await chartOf(
        { columns: [columns[1], columns[6]], data: rows },
        { type: 'column', category: 'region', series: ['delta'] },
      );
      const ticks = ticksOf(grid, id);
      expect(ticks[0]).to.be.at.most(-30);
      expect(ticks[ticks.length - 1]).to.be.at.least(45);
      const [north, south, east] = marks(grid, id).map((mark) => mark.getBBox());
      // The positive bar ends where the negative ones begin: the zero line.
      expect(south.y + south.height).to.be.closeTo(north.y, 0.6);
      expect(east.y).to.be.closeTo(north.y, 0.6);
      // Lengths are in proportion to the values.
      expect(north.height / south.height).to.be.closeTo(30 / 45, 0.02);
      expect(east.height / north.height).to.be.closeTo(5 / 30, 0.03);
    });

    it('the length of a bar is in proportion to its value, for columns and for bars', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { type: 'column', category: 'region', series: ['units'] },
      );
      const values = data.series[0].values as number[];
      let boxes = marks(grid, id).map((mark) => mark.getBBox());
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].height / boxes[0].height).to.be.closeTo(values[i] / values[0], 0.01);
        expect(boxes[i].x).to.be.greaterThan(boxes[i - 1].x);
      }
      grid.updateChart(id, { type: 'bar' });
      await dataOf(grid, id);
      boxes = marks(grid, id).map((mark) => mark.getBBox());
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].width / boxes[0].width).to.be.closeTo(values[i] / values[0], 0.01);
        expect(boxes[i].y).to.be.greaterThan(boxes[i - 1].y);
      }
    });

    it('stacks series on one another, positives up and negatives down', async () => {
      const rows = [
        { id: 'a', region: 'North', units: 10, price: 30, delta: -20 },
        { id: 'b', region: 'South', units: 25, price: 5, delta: 10 },
      ];
      const { grid, id } = await chartOf(
        { columns: [columns[1], columns[4], columns[5], columns[6]], data: rows },
        {
          type: 'column',
          category: 'region',
          series: ['units', 'price', 'delta'],
          stack: 'stacked',
        },
      );
      const box = (series: string, category: number) =>
        (
          marks(grid, id).find(
            (mark) =>
              mark.getAttribute('data-series') === series &&
              mark.getAttribute('data-category') === String(category),
          ) as SVGGraphicsElement
        ).getBBox();
      // North: units 10 then price 30 on top of it; delta -20 below the zero line.
      const units = box('units', 0);
      const price = box('price', 0);
      const delta = box('delta', 0);
      expect(price.y + price.height).to.be.closeTo(units.y, 0.6);
      expect(delta.y).to.be.closeTo(units.y + units.height, 0.6);
      expect(price.height / units.height).to.be.closeTo(3, 0.1);
      expect(delta.height / units.height).to.be.closeTo(2, 0.1);
      expect(units.x).to.be.closeTo(price.x, 0.01);
      // South: three positives on one another.
      expect(box('delta', 1).y + box('delta', 1).height).to.be.closeTo(box('price', 1).y, 0.6);
      const ticks = ticksOf(grid, id);
      expect(ticks[0]).to.be.at.most(-20);
      expect(ticks[ticks.length - 1]).to.be.at.least(40);
      // The marks still carry the values themselves.
      expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')))).to.deep.equal([
        10, 25, 30, 5, -20, 10,
      ]);
    });

    it('stacks to 100 percent: every column is as long as the axis', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { type: 'bar', category: 'region', series: ['units', 'price'], stack: 'percent' },
      );
      const ticks = ticksOf(grid, id);
      expect(ticks[0]).to.equal(0);
      expect(ticks[ticks.length - 1]).to.equal(100);
      expect(ticks.length).to.be.within(3, 13);
      const axis = [...svgOf(grid, id).querySelectorAll('.chart-axis-value text')];
      expect(axis[0].textContent).to.equal('0%');
      expect(axis[axis.length - 1].textContent).to.equal('100%');
      const all = marks(grid, id);
      const widths = new Map<string, number>();
      for (const mark of all) {
        const key = mark.getAttribute('data-category') as string;
        widths.set(key, (widths.get(key) ?? 0) + mark.getBBox().width);
      }
      const totals = [...widths.values()];
      for (const total of totals) expect(total).to.be.closeTo(totals[0], 1);
      // A segment's share of the bar is its share of the category's total.
      const units = data.series[0].values as number[];
      const price = data.series[1].values as number[];
      const first = all.find(
        (mark) =>
          mark.getAttribute('data-series') === 'units' &&
          mark.getAttribute('data-category') === '0',
      ) as SVGGraphicsElement;
      expect(first.getBBox().width / totals[0]).to.be.closeTo(
        units[0] / (units[0] + price[0]),
        0.01,
      );
      expect(Number(first.getAttribute('data-value'))).to.equal(units[0]);
    });

    it('draws areas under lines, and breaks a line where a category has no value', async () => {
      const rows = [
        { id: 'a', region: 'N', units: 4 },
        { id: 'b', region: 'S', units: 9 },
        { id: 'c', region: 'E', units: null },
        { id: 'd', region: 'W', units: 2 },
        { id: 'e', region: 'C', units: 6 },
      ];
      const { grid, id } = await chartOf(
        { columns: [columns[1], columns[4]], data: rows },
        { type: 'area', category: 'region', series: ['units'] },
      );
      const line = svgOf(grid, id).querySelector('.chart-line') as SVGPathElement;
      // Two runs: N-S and W-C.
      expect((line.getAttribute('d') as string).match(/M/g)?.length).to.equal(2);
      expect(svgOf(grid, id).querySelectorAll('.chart-area').length).to.equal(2);
      expect(marks(grid, id).length).to.equal(4);
      const ys = marks(grid, id).map((mark) => mark.getBoundingClientRect().top);
      // Higher values sit higher: 9 above 6 above 4 above 2.
      expect(ys[1]).to.be.lessThan(ys[3]);
      expect(ys[3]).to.be.lessThan(ys[0]);
      expect(ys[0]).to.be.lessThan(ys[2]);
    });
  });

  describe('pie and donut', () => {
    const pieColumns = [
      { id: 'name', header: 'Name' },
      { id: 'n', header: 'N', type: 'number' as const },
      { id: 'm', header: 'M', type: 'number' as const },
    ];

    it('a slice per category, each with its share of the total', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id', locale: 'en-US' },
        { type: 'pie', category: 'region', series: ['price'] },
      );
      const sums = present(reference(DATA, 'region', 'price'));
      const total = [...sums.values()].reduce((a, b) => a + b, 0);
      const slices = marks(grid, id);
      expect(slices.length).to.equal(5);
      expect(slices.map((slice) => Number(slice.getAttribute('data-value')))).to.deep.equal([
        ...sums.values(),
      ]);
      let shares = 0;
      slices.forEach((slice, index) => {
        const share = Number(slice.getAttribute('data-share'));
        expect(share).to.be.closeTo([...sums.values()][index] / total, 1e-12);
        shares += share;
      });
      expect(shares).to.be.closeTo(1, 1e-9);
      // A slice is named by its category, its value and its share: not by colour alone.
      const first = [...sums][0];
      expect(slices[0].getAttribute('aria-label')).to.equal(
        `${first[0]}: ${first[1]}, ${((first[1] / total) * 100).toFixed(1)}%`,
      );
      // And every slice has its name written next to it.
      const labels = [...svgOf(grid, id).querySelectorAll('text')].map((text) => text.textContent);
      for (const name of sums.keys()) {
        expect(labels.some((label) => (label as string).startsWith(name))).to.equal(true);
      }
    });

    it('leaves out zero and negative values and says how many', async () => {
      const rows = [
        { name: 'a', n: 30 },
        { name: 'b', n: -10 },
        { name: 'c', n: 0 },
        { name: 'd', n: 10 },
        { name: 'e', n: null },
      ];
      const { grid, id } = await chartOf(
        { columns: pieColumns, data: rows },
        { type: 'pie', category: 'name', series: ['n'] },
      );
      const slices = marks(grid, id);
      expect(slices.map((slice) => slice.getAttribute('data-value'))).to.deep.equal(['30', '10']);
      expect(slices.map((slice) => slice.getAttribute('data-category'))).to.deep.equal(['0', '3']);
      expect(slices.map((slice) => Number(slice.getAttribute('data-share')))).to.deep.equal([
        0.75, 0.25,
      ]);
      expect(noteOf(grid, id)).to.equal(
        '2 categories with a zero or negative value are not in the pie',
      );
    });

    it('a pie whose values are all zero or negative draws nothing and says why', async () => {
      const rows = [
        { name: 'a', n: 0 },
        { name: 'b', n: -5 },
      ];
      const { grid, id } = await chartOf(
        { columns: pieColumns, data: rows },
        { type: 'donut', category: 'name', series: ['n'] },
      );
      expect(marks(grid, id).length).to.equal(0);
      expect(emptyText(grid, id)).to.equal('A pie needs at least one value above zero');
      // A negative total (-8 and 3): the pie is of the values above zero and says what it left out.
      grid.data = [
        { name: 'a', n: -8 },
        { name: 'b', n: 3 },
      ];
      await dataOf(grid, id);
      expect(marks(grid, id).map((mark) => mark.getAttribute('data-value'))).to.deep.equal(['3']);
      expect(noteOf(grid, id)).to.equal(
        '1 category with a zero or negative value is not in the pie',
      );
    });

    it('a single slice is a whole circle', async () => {
      const { grid, id } = await chartOf(
        { columns: pieColumns, data: [{ name: 'only', n: 7 }] },
        { type: 'pie', category: 'name', series: ['n'] },
      );
      const [slice] = marks(grid, id);
      expect(marks(grid, id).length).to.equal(1);
      expect(slice.getAttribute('data-share')).to.equal('1');
      // Two half arcs: one arc from a point to itself would draw nothing.
      expect((slice.getAttribute('d') as string).match(/A/g)?.length).to.equal(2);
      const box = slice.getBBox();
      expect(box.width).to.be.greaterThan(60);
      expect(box.width).to.be.closeTo(box.height, 1);
      grid.updateChart(id, { type: 'donut' });
      await dataOf(grid, id);
      // A ring: the outer and the inner circle, two arcs each.
      expect((marks(grid, id)[0].getAttribute('d') as string).match(/A/g)?.length).to.equal(4);
    });

    it('folds what is beyond twelve slices into one named slice', async () => {
      const rows = Array.from({ length: 30 }, (_, i) => ({ name: `n${i}`, n: 100 - i }));
      const { grid, id } = await chartOf(
        { columns: pieColumns, data: rows },
        { type: 'pie', category: 'name', series: ['n'] },
      );
      const slices = marks(grid, id);
      expect(slices.length).to.equal(12);
      const rest = rows.slice(11).reduce((sum, row) => sum + row.n, 0);
      expect(Number(slices[11].getAttribute('data-value'))).to.equal(rest);
      expect(slices[11].getAttribute('data-other')).to.equal('19');
      expect(slices[11].getAttribute('aria-label')).to.match(/^Other \(19\): /);
      const total = rows.reduce((sum, row) => sum + row.n, 0);
      expect(
        slices.reduce((sum, slice) => sum + Number(slice.getAttribute('data-value')), 0),
      ).to.equal(total);
    });

    it('shows the first series of several and says which', async () => {
      const rows = [
        { name: 'a', n: 1, m: 5 },
        { name: 'b', n: 3, m: 5 },
      ];
      const { grid, id } = await chartOf(
        { columns: pieColumns, data: rows },
        { type: 'pie', category: 'name', series: ['n', 'm'] },
      );
      expect(marks(grid, id).map((mark) => mark.getAttribute('data-series'))).to.deep.equal([
        'n',
        'n',
      ]);
      expect(noteOf(grid, id)).to.equal('A pie shows one series: N');
    });
  });

  describe('scatter', () => {
    it('a point per row at its two numbers, with ticks that cover both axes', async () => {
      const rows = DATA.slice(0, 60);
      const { grid, id, data } = await chartOf(
        { columns, data: rows, rowId: 'id' },
        { type: 'scatter', category: 'price', series: ['delta'] },
      );
      const points = marks(grid, id);
      expect(points.length).to.equal(60);
      expect(points.map((point) => Number(point.getAttribute('data-x')))).to.deep.equal(
        rows.map((row) => row.price),
      );
      expect(points.map((point) => Number(point.getAttribute('data-value')))).to.deep.equal(
        rows.map((row) => row.delta),
      );
      expect(data.series[0].x).to.deep.equal(rows.map((row) => row.price));
      const xs = ticksOf(grid, id, 'category');
      const ys = ticksOf(grid, id, 'value');
      expect(xs[0]).to.be.at.most(Math.min(...rows.map((row) => row.price)));
      expect(xs[xs.length - 1]).to.be.at.least(Math.max(...rows.map((row) => row.price)));
      expect(ys[0]).to.be.at.most(Math.min(...rows.map((row) => row.delta)));
      expect(ys[ys.length - 1]).to.be.at.least(Math.max(...rows.map((row) => row.delta)));
      // A larger x is further along, a larger y further up.
      const at = (index: number) => points[index].getBoundingClientRect();
      const byPrice = rows
        .map((row, index) => ({ row, index }))
        .sort((a, b) => a.row.price - b.row.price);
      const low = byPrice[0];
      const high = byPrice[byPrice.length - 1];
      expect(at(low.index).left).to.be.lessThan(at(high.index).left);
      const byDelta = rows
        .map((row, index) => ({ row, index }))
        .sort((a, b) => a.row.delta - b.row.delta);
      expect(at(byDelta[0].index).top).to.be.greaterThan(at(byDelta[byDelta.length - 1].index).top);
    });

    it('shows evenly spaced rows of a long range and says so', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: sales(5000), rowId: 'id' },
        { type: 'scatter', category: 'price', series: ['units'] },
      );
      expect(marks(grid, id).length).to.be.at.most(100);
      expect(data.truncated).to.equal(true);
      expect(data.totalCategories).to.equal(5000);
      expect(noteOf(grid, id)).to.equal('Showing 100 of 5000 rows, evenly spaced');
    });

    it('reads x from the first series when the category is not a number', async () => {
      const warned = warnings();
      try {
        const { grid, id } = await chartOf(
          { columns, data: DATA.slice(0, 10), rowId: 'id' },
          { type: 'scatter', category: 'region', series: ['price', 'delta'] },
        );
        expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-x')))).to.deep.equal(
          DATA.slice(0, 10).map((row) => row.price),
        );
        expect(marks(grid, id)[0].getAttribute('data-series')).to.equal('delta');
        expect(warned.list.some((text) => text.includes('scatter'))).to.equal(true);
      } finally {
        warned.restore();
      }
    });
  });

  describe('follows the grid', () => {
    it('follows the column filters and the quick filter', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      grid.filters = { product: { kind: 'set', values: ['Fig', 'Lime'] } };
      let data = await dataOf(grid, id);
      let rows = DATA.filter((row) => row.product !== 'Kiwi');
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(rows, 'region', 'units')),
      ]);
      expect(data.rowCount).to.equal(rows.length);
      grid.quickFilter = 'north';
      data = await dataOf(grid, id);
      rows = rows.filter((row) => row.region === 'North');
      expect(data.categories).to.deep.equal(['North']);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(rows, 'region', 'units')),
      ]);
      grid.filters = {};
      grid.quickFilter = '';
      data = await dataOf(grid, id);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(DATA, 'region', 'units')),
      ]);
    });

    it('follows the sort: categories come in the order of the rows', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['price'] },
      );
      grid.sort = [{ column: 'region', direction: 'desc' }];
      let data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal(['West', 'South', 'North', 'East', 'Central']);
      const sums = present(reference(DATA, 'region', 'price'));
      expect(marks(grid, id).map((mark) => Number(mark.getAttribute('data-value')))).to.deep.equal(
        data.categories.map((name) => sums.get(name)),
      );
      grid.sort = [{ column: 'region', direction: 'asc' }];
      data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal(['Central', 'East', 'North', 'South', 'West']);
    });

    it('follows edits, also of a column the view does not sort or filter by', async () => {
      const rows = sales(200);
      const { grid, id } = await chartOf(
        { columns, data: rows, rowId: 'id', editMode: 'apply' },
        { category: 'region', series: ['units', 'price'] },
      );
      const result = grid.applyEdits([
        { rowId: 's0', columnId: 'price', value: 1000 },
        { rowId: 's1', columnId: 'units', value: 500 },
        { rowId: 's2', columnId: 'region', value: 'Atlantis' },
      ]);
      expect(result.applied).to.equal(3);
      let data = await dataOf(grid, id);
      // `rows` was written in place: the reference reads the same objects.
      expect(rows[0].price).to.equal(1000);
      expect(data.categories).to.include('Atlantis');
      expect([...drawn(grid, id, data, 'price')]).to.deep.equal([
        ...present(reference(rows, 'region', 'price')),
      ]);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(rows, 'region', 'units')),
      ]);
      grid.undo();
      data = await dataOf(grid, id);
      expect(data.categories).not.to.include('Atlantis');
      expect([...drawn(grid, id, data, 'price')]).to.deep.equal([
        ...present(reference(sales(200), 'region', 'price')),
      ]);
    });

    it('follows new data and new columns', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      const next = sales(90).map((row) => ({ ...row, region: row.product }));
      grid.data = next;
      let data = await dataOf(grid, id);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(next, 'region', 'units')),
      ]);
      grid.columns = columns.map((col) =>
        col.id === 'units' ? { ...col, header: 'Pieces' } : col,
      );
      data = await dataOf(grid, id);
      expect(data.series[0].label).to.equal('Pieces');
      expect(panel(grid, id).querySelector('.chart-title')?.textContent).to.equal(
        'Pieces by Region',
      );
    });

    it('a chart that does not follow the data keeps its numbers and says so', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'], live: false },
      );
      expect(noteOf(grid, id)).to.equal('The chart does not follow the data');
      grid.filters = { region: { kind: 'set', values: ['North'] } };
      await grid.whenIdle();
      await pause(60);
      const after = await dataOf(grid, id);
      expect(grid.rowCount).to.be.lessThan(400);
      expect(after.categories).to.deep.equal(data.categories);
      expect(marks(grid, id).length).to.equal(5);
      // Following again brings it up to date.
      grid.updateChart(id, { live: true });
      expect((await dataOf(grid, id)).categories).to.deep.equal(['North']);
    });

    it('charts the rows of a cell range, and other rows when the order changes', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id', cellSelection: 'range' }, SIZE);
      grid.ranges = [{ startRow: 10, endRow: 49, startColumn: 'region', endColumn: 'price' }];
      await grid.whenIdle();
      const id = grid.createChart({ type: 'column' }) as string;
      const data = await dataOf(grid, id);
      // The first column that is not a number column is the category; number columns are series.
      expect(grid.charts[0]).to.deep.equal({
        id,
        type: 'column',
        rows: { start: 10, end: 49 },
        category: 'region',
        series: ['units', 'price'],
      });
      const part = DATA.slice(10, 50);
      expect(data.rowCount).to.equal(40);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(part, 'region', 'units')),
      ]);
      expect([...drawn(grid, id, data, 'price')]).to.deep.equal([
        ...present(reference(part, 'region', 'price')),
      ]);
      // The range is a place in the view: sorted, rows 10 to 49 are other rows.
      grid.sort = [{ column: 'price', direction: 'desc' }];
      const sorted = await dataOf(grid, id);
      const order = DATA.map((row, index) => ({ row, index })).sort(
        (a, b) => b.row.price - a.row.price || a.index - b.index,
      );
      const now = order.slice(10, 50).map((entry) => entry.row);
      expect([...drawn(grid, id, sorted, 'price')]).to.deep.equal([
        ...present(reference(now, 'region', 'price')),
      ]);
    });

    it('survives leaving the document and follows changes made meanwhile', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      grid.filters = { region: { kind: 'set', values: ['East', 'West'] } };
      parent.appendChild(grid);
      const data = await dataOf(grid, id);
      expect(panels(grid).length).to.equal(1);
      expect(data.categories.slice().sort()).to.deep.equal(['East', 'West']);
      expect(marks(grid, id).length).to.equal(2);
    });
  });

  describe('charts as data', () => {
    it('reports only what differs from the defaults, and round-trips through the view', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      expect(grid.charts).to.deep.equal([]);
      expect('charts' in grid.getView()).to.equal(false);
      const id = grid.createChart({
        type: 'bar',
        category: 'region',
        series: ['units', 'price'],
        stack: 'stacked',
        aggregate: 'avg',
        order: 'value',
        maxCategories: 3,
        title: 'Averages',
        placement: 'side',
        labels: true,
        hiddenSeries: ['price'],
      }) as string;
      const expected = {
        id,
        type: 'bar',
        category: 'region',
        series: ['units', 'price'],
        aggregate: 'avg',
        stack: 'stacked',
        order: 'value',
        maxCategories: 3,
        title: 'Averages',
        placement: 'side',
        labels: true,
        hiddenSeries: ['price'],
      };
      expect(grid.charts).to.deep.equal([expected]);
      const view = JSON.parse(JSON.stringify(grid.getView()));
      expect(view.charts).to.deep.equal([expected]);
      const first = await dataOf(grid, id);

      const other = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      other.view = view;
      await other.whenIdle();
      expect(other.charts).to.deep.equal([expected]);
      const second = await dataOf(other, id);
      expect(second).to.deep.equal(first);
      expect(panel(other, id).querySelector('.chart-title')?.textContent).to.equal('Averages');
      expect(marks(other, id).length).to.equal(3);
      // A view without charts takes them away.
      other.view = { sort: [] };
      await other.whenIdle();
      expect(other.charts).to.deep.equal([]);
      expect(panels(other).length).to.equal(0);
    });

    it('fires ae-grid-chart-change and ae-grid-view-change for every change', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const changes = collect<AeGridChartChangeEventDetail>(grid, 'ae-grid-chart-change');
      const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      await grid.whenIdle();
      expect(grid.updateChart(id, { type: 'line' })).to.equal(true);
      expect(grid.updateChart(id, { type: 'line' })).to.equal(false);
      expect(grid.updateChart('nope', { type: 'pie' })).to.equal(false);
      await grid.whenIdle();
      grid.charts = [{ id: 'a', type: 'pie', category: 'product', series: ['price'] }];
      await grid.whenIdle();
      expect(grid.removeChart('a')).to.equal(true);
      expect(grid.removeChart('a')).to.equal(false);
      await grid.whenIdle();
      expect(changes.map((change) => [change.chartId, change.reason, change.source])).to.deep.equal(
        [
          [id, 'create', 'api'],
          [id, 'update', 'api'],
          [null, 'assign', 'api'],
          ['a', 'remove', 'api'],
        ],
      );
      expect(changes[1].charts).to.deep.equal([
        { id, type: 'line', category: 'region', series: ['units'] },
      ]);
      expect(changes[3].charts).to.deep.equal([]);
      // The view changed each time, and says that it was the charts.
      expect(views.map((view) => [view.reason, view.source])).to.deep.equal([
        ['charts', 'api'],
        ['charts', 'api'],
        ['charts', 'api'],
        ['charts', 'api'],
      ]);
      expect((views[1].view.charts as AeGridChart[])[0].type).to.equal('line');
      expect('charts' in views[3].view).to.equal(false);
      expect(panels(grid).length).to.equal(0);
    });

    it('a key set to null returns to its default', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const id = grid.createChart({
        type: 'pie',
        category: 'region',
        series: ['units'],
        title: 'T',
        stack: 'percent',
      }) as string;
      grid.updateChart(id, { title: null, stack: null, type: null } as never);
      expect(grid.charts).to.deep.equal([
        { id, type: 'column', category: 'region', series: ['units'] },
      ]);
    });

    it('keeps at most eight charts and says so', async () => {
      const grid = await mount({ columns, data: DATA.slice(0, 20), rowId: 'id' }, SIZE);
      const warned = warnings();
      try {
        const ids: Array<string | null> = [];
        for (let i = 0; i < 9; i++) {
          ids.push(grid.createChart({ category: 'region', series: ['units'] }));
        }
        expect(ids.slice(0, 8).every((id) => typeof id === 'string')).to.equal(true);
        expect(new Set(ids.slice(0, 8)).size).to.equal(8);
        expect(ids[8]).to.equal(null);
        expect(live()).to.equal('A grid shows at most 8 charts; remove one first');
        expect(grid.charts.length).to.equal(8);
        // An assigned list is cut the same way.
        grid.charts = Array.from({ length: 500 }, () => ({
          category: 'region',
          series: ['price'],
        }));
        expect(grid.charts.length).to.equal(8);
        expect(new Set(grid.charts.map((chart) => chart.id)).size).to.equal(8);
        await grid.whenIdle();
        expect(panels(grid).length).to.equal(8);
      } finally {
        warned.restore();
      }
    });

    it('gives a chart whose id is taken another one', async () => {
      const grid = await mount({ columns, data: DATA.slice(0, 20), rowId: 'id' }, SIZE);
      const warned = warnings();
      try {
        expect(grid.createChart({ id: 'mine', category: 'region', series: ['units'] })).to.equal(
          'mine',
        );
        const second = grid.createChart({ id: 'mine', category: 'region', series: ['price'] });
        expect(second).to.be.a('string');
        expect(second).not.to.equal('mine');
        expect(grid.charts.map((chart) => chart.id)).to.deep.equal(['mine', second]);
      } finally {
        warned.restore();
      }
    });
  });

  describe('legend, table and tools', () => {
    it('a legend entry per series switches the series off and on', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units', 'price', 'delta'] },
      );
      const entries = () => [
        ...panel(grid, id).querySelectorAll<HTMLButtonElement>('.chart-legend button'),
      ];
      expect(entries().map((entry) => entry.textContent)).to.deep.equal([
        'Units',
        'Price',
        'Delta',
      ]);
      expect(entries().map((entry) => entry.getAttribute('aria-pressed'))).to.deep.equal([
        'true',
        'true',
        'true',
      ]);
      const changes = collect<AeGridChartChangeEventDetail>(grid, 'ae-grid-chart-change');
      entries()[1].focus();
      entries()[1].click();
      const data = await dataOf(grid, id);
      expect(grid.charts[0].hiddenSeries).to.deep.equal(['price']);
      expect(changes[0].source).to.equal('user');
      expect(entries()[1].getAttribute('aria-pressed')).to.equal('false');
      expect(
        new Set(marks(grid, id).map((mark) => mark.getAttribute('data-series'))),
      ).to.deep.equal(new Set(['units', 'delta']));
      expect(data.series.map((series) => series.hidden)).to.deep.equal([false, true, false]);
      // Focus stays on the entry, and the change is announced.
      expect(root(grid).activeElement === entries()[1]).to.equal(true);
      expect(live()).to.equal('Price hidden');
      // The colour of a series is its own: hiding one does not repaint the others.
      const fill = (series: string) =>
        (
          marks(grid, id).find((mark) => mark.getAttribute('data-series') === series) as SVGElement
        ).style.getPropertyValue('fill');
      expect(fill('delta')).to.equal('var(--_cc3)');
      entries()[1].click();
      await dataOf(grid, id);
      expect(grid.charts[0].hiddenSeries).to.equal(undefined);
      expect(marks(grid, id).length).to.equal(15);
      expect(fill('delta')).to.equal('var(--_cc3)');
    });

    it('one series needs no legend; with every series hidden the chart says so', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      expect((panel(grid, id).querySelector('.chart-legend') as HTMLElement).hidden).to.equal(true);
      grid.updateChart(id, { series: ['units', 'price'], hiddenSeries: ['units', 'price'] });
      await dataOf(grid, id);
      expect(marks(grid, id).length).to.equal(0);
      expect(emptyText(grid, id)).to.equal('Every series is hidden');
      expect((panel(grid, id).querySelector('.chart-legend') as HTMLElement).hidden).to.equal(
        false,
      );
    });

    it('the tools change the type, the stacking, the table and remove the chart', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units', 'price'] },
      );
      const tools = panel(grid, id).querySelector('.chart-tools') as HTMLElement;
      const [type, stack, place] = [...tools.querySelectorAll('select')];
      const button = (label: string) =>
        [...tools.querySelectorAll('button')].find((el) => el.textContent === label) as HTMLElement;
      expect([...type.options].map((option) => option.textContent)).to.deep.equal([
        'Columns',
        'Bars',
        'Lines',
        'Areas',
        'Pie',
        'Donut',
        'Scatter',
      ]);
      type.value = 'line';
      type.dispatchEvent(new Event('change'));
      await dataOf(grid, id);
      expect(grid.charts[0].type).to.equal('line');
      expect(svgOf(grid, id).querySelectorAll('.chart-line').length).to.equal(2);
      // Lines do not stack: the control is not offered.
      expect(stack.hidden).to.equal(true);
      type.value = 'area';
      type.dispatchEvent(new Event('change'));
      stack.value = 'stacked';
      stack.dispatchEvent(new Event('change'));
      await dataOf(grid, id);
      expect(stack.hidden).to.equal(false);
      expect(grid.charts[0].stack).to.equal('stacked');
      button('Table').click();
      await dataOf(grid, id);
      expect(button('Table').getAttribute('aria-pressed')).to.equal('true');
      expect(panel(grid, id).querySelectorAll('table.chart-table').length).to.equal(1);
      expect(grid.charts[0].table).to.equal(true);
      place.value = 'side';
      place.dispatchEvent(new Event('change'));
      await dataOf(grid, id);
      expect(grid.charts[0].placement).to.equal('side');
      button('Remove').click();
      await grid.whenIdle();
      expect(grid.charts).to.deep.equal([]);
      expect(panels(grid).length).to.equal(0);
      expect(live()).to.equal('Chart removed');
    });

    it('the settings choose the columns, the aggregate, the order and the title', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      const tools = panel(grid, id).querySelector('.chart-tools') as HTMLElement;
      const toggle = [...tools.querySelectorAll('button')].find(
        (el) => el.textContent === 'Settings',
      ) as HTMLElement;
      const settings = panel(grid, id).querySelector('.chart-settings') as HTMLElement;
      expect(settings.hidden).to.equal(true);
      expect(toggle.getAttribute('aria-expanded')).to.equal('false');
      toggle.click();
      expect(settings.hidden).to.equal(false);
      expect(toggle.getAttribute('aria-expanded')).to.equal('true');
      const control = (key: string) =>
        settings.querySelector(`[data-k="${key}"]`) as HTMLInputElement & HTMLSelectElement;
      // Every control has a label.
      for (const el of settings.querySelectorAll('input, select')) {
        expect(el.closest('label')?.textContent?.trim().length).to.be.greaterThan(0);
      }
      control('category').value = 'product';
      control('category').dispatchEvent(new Event('change'));
      control('aggregate').value = 'max';
      control('aggregate').dispatchEvent(new Event('change'));
      control('series:price').checked = true;
      control('series:price').dispatchEvent(new Event('change'));
      control('title').value = 'Best';
      control('title').dispatchEvent(new Event('change'));
      control('max').value = '2';
      control('max').dispatchEvent(new Event('change'));
      const data = await dataOf(grid, id);
      expect(grid.charts[0]).to.deep.equal({
        id,
        type: 'column',
        category: 'product',
        series: ['units', 'price'],
        aggregate: 'max',
        maxCategories: 2,
        title: 'Best',
      });
      const max = present(reference(DATA, 'product', 'price', 'max'));
      expect(data.categories.length).to.equal(2);
      expect(data.series[1].values).to.deep.equal([...max.values()].slice(0, 2));
      expect(panel(grid, id).querySelector('.chart-title')?.textContent).to.equal('Best');
      // The form shows the state it made.
      expect(control('category').value).to.equal('product');
      expect(control('series:price').checked).to.equal(true);
      expect(control('max').value).to.equal('2');
    });
  });

  describe('placement', () => {
    const boxOf = (grid: AeGrid, selector: string) =>
      (root(grid).querySelector(selector) as HTMLElement).getBoundingClientRect();

    it('below the rows by default: the rows give up the height', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const before = boxOf(grid, '[part="base"]');
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      await dataOf(grid, id);
      const base = boxOf(grid, '[part="base"]');
      const dock = boxOf(grid, '[part="chart-dock"]');
      expect(before.height).to.equal(640 - 2);
      expect(dock.height).to.be.closeTo(288, 1);
      expect(base.height).to.be.closeTo(before.height - dock.height, 1);
      expect(dock.top).to.be.closeTo(base.bottom, 1);
      expect(dock.width).to.be.closeTo(base.width, 1);
      // The chart is a cell of the chrome row: the grid role owns rows only.
      const cell = panel(grid, id).closest('[role="gridcell"]') as HTMLElement;
      expect(cell.parentElement?.getAttribute('role')).to.equal('row');
      // Rows still scroll to the last one above the chart.
      grid.scrollToRow(399);
      await grid.whenIdle();
      const last = grid.getCellElement(399, 'id') as HTMLElement;
      expect(last.getBoundingClientRect().bottom).to.be.at.most(dock.top + 1);
      grid.removeChart(id);
      await grid.whenIdle();
      expect(boxOf(grid, '[part="base"]').height).to.equal(before.height);
    });

    it('beside the rows: the rows give up the width', async () => {
      const { grid } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'], placement: 'side' },
      );
      const base = boxOf(grid, '[part="base"]');
      const dock = boxOf(grid, '[part="chart-dock"]');
      expect(dock.width).to.be.closeTo(384, 1);
      expect(dock.left).to.be.closeTo(base.right, 1);
      expect(base.width + dock.width).to.be.closeTo(1000 - 2, 1);
      expect(dock.height).to.be.closeTo(base.height, 1);
    });

    it('the height and the width follow the custom properties', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      grid.style.setProperty('--ae-grid-chart-height', '200px');
      grid.style.setProperty('--ae-grid-chart-width', '300px');
      grid.charts = [
        { id: 'a', category: 'region', series: ['units'] },
        { id: 'b', category: 'region', series: ['price'], placement: 'side' },
      ];
      await dataOf(grid, 'a');
      await dataOf(grid, 'b');
      const below = (panel(grid, 'a').parentElement as HTMLElement).getBoundingClientRect();
      const side = (panel(grid, 'b').parentElement as HTMLElement).getBoundingClientRect();
      expect(below.height).to.be.closeTo(200, 1);
      expect(side.width).to.be.closeTo(300, 1);
      // The two do not overlap each other or the rows: the charts beside stand beside the rows,
      // and the charts below lie under both, across the whole width.
      const base = boxOf(grid, '[part="base"]');
      expect(side.bottom).to.be.at.most(below.top + 1);
      expect(below.width).to.be.closeTo(1000 - 2, 1);
      expect(base.bottom).to.be.at.most(below.top + 1);
      expect(base.right).to.be.at.most(side.left + 1);
    });

    it('detached into a dialog, and docked again with Escape', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      const full = 640 - 2;
      grid.updateChart(id, { placement: 'dialog' });
      const data = await dataOf(grid, id);
      const dialog = panel(grid, id).parentElement as HTMLElement;
      expect(dialog.getAttribute('role')).to.equal('dialog');
      expect(dialog.getAttribute('part')).to.equal('chart-dialog');
      expect(dialog.matches(':popover-open')).to.equal(true);
      // Named by the chart's title.
      const title = root(grid).getElementById(dialog.getAttribute('aria-labelledby') as string);
      expect(title?.textContent).to.equal('Units by Region');
      expect(boxOf(grid, '[part="base"]').height).to.equal(full);
      const box = dialog.getBoundingClientRect();
      expect(box.width).to.be.greaterThan(280);
      expect(box.left).to.be.at.least(0);
      expect(box.top).to.be.at.least(0);
      expect(marks(grid, id).length).to.equal(5);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...present(reference(DATA, 'region', 'units')),
      ]);
      // Escape puts it back under the rows and keeps the focus in the chart.
      plotOf(grid, id).focus();
      plotOf(grid, id).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await dataOf(grid, id);
      expect(grid.charts[0].placement).to.equal(undefined);
      expect(root(grid).querySelectorAll('[role="dialog"].chart-dialog').length).to.equal(0);
      expect(panel(grid, id).parentElement?.getAttribute('part')).to.equal('chart-dock');
      expect(root(grid).activeElement === plotOf(grid, id)).to.equal(true);
      expect(boxOf(grid, '[part="base"]').height).to.be.lessThan(full);
    });

    it('lives next to the side bar and the status bar without covering them', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA,
          rowId: 'id',
          statusBar: true,
          sideBar: { open: 'columns' },
          charts: [
            { id: 'a', category: 'region', series: ['units'] },
            { id: 'b', category: 'region', series: ['price'], placement: 'side' },
          ],
        },
        { width: 1200, height: 700 },
      );
      await dataOf(grid, 'a');
      await dataOf(grid, 'b');
      const rects = [
        '[part="base"]',
        '.chrome-charts-below',
        '.chrome-charts-side',
        '.chrome-side',
      ].map((selector) => boxOf(grid, selector));
      const overlap = (a: DOMRect, b: DOMRect) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      for (let i = 0; i < rects.length; i++) {
        expect(rects[i].width, `box ${i}`).to.be.greaterThan(50);
        for (let j = i + 1; j < rects.length; j++) {
          expect(overlap(rects[i], rects[j]), `boxes ${i} and ${j}`).to.equal(false);
        }
      }
      const status = boxOf(grid, '[part="status-bar"]');
      expect(status.bottom).to.be.at.most(rects[1].top + 1);
    });
  });

  describe('keyboard and names', () => {
    const key = (grid: AeGrid, id: string, name: string) =>
      plotOf(grid, id).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: name,
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    const activeMark = (grid: AeGrid, id: string) => {
      const active = plotOf(grid, id).getAttribute('aria-activedescendant');
      return active ? (root(grid).getElementById(active) as Element) : null;
    };
    const at = (grid: AeGrid, id: string) => {
      const mark = activeMark(grid, id);
      return mark
        ? `${mark.getAttribute('data-series')}:${mark.getAttribute('data-category')}`
        : '';
    };

    it('the arrow keys walk the points; every point has a name and a tooltip', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id', locale: 'en-US' },
        { category: 'region', series: ['units', 'price'] },
      );
      expect(grid.focusChart(id)).to.equal(true);
      const plot = plotOf(grid, id);
      expect(root(grid).activeElement === plot).to.equal(true);
      expect(plot.getAttribute('tabindex')).to.equal('0');
      expect(plot.getAttribute('aria-label')).to.equal(
        '2 series by Region. Columns, 5 categories, 2 series',
      );
      expect(plot.getAttribute('aria-roledescription')).to.equal('chart');
      const hint = root(grid).getElementById(
        (plot.getAttribute('aria-describedby') as string).split(' ')[0],
      );
      expect(hint?.textContent).to.equal(DEFAULT_MESSAGES.chartHint);
      expect(at(grid, id)).to.equal('');
      expect(key(grid, id, 'ArrowRight')).to.equal(false);
      expect(at(grid, id)).to.equal('units:0');
      const units = data.series[0].values as number[];
      expect(activeMark(grid, id)?.getAttribute('role')).to.equal('img');
      expect(activeMark(grid, id)?.getAttribute('aria-label')).to.equal(
        `${data.categories[0]}, Units: ${units[0]}`,
      );
      const tip = panel(grid, id).querySelector('.chart-tooltip') as HTMLElement;
      expect(tip.hidden).to.equal(false);
      expect(tip.getAttribute('role')).to.equal('tooltip');
      expect(tip.textContent).to.equal(`${data.categories[0]}\nUnits: ${units[0]}`);
      key(grid, id, 'ArrowRight');
      expect(at(grid, id)).to.equal('units:1');
      key(grid, id, 'ArrowDown');
      expect(at(grid, id)).to.equal('price:1');
      key(grid, id, 'End');
      expect(at(grid, id)).to.equal('price:4');
      // At the end the key is still the chart's: the page does not scroll.
      expect(key(grid, id, 'ArrowRight')).to.equal(false);
      expect(at(grid, id)).to.equal('price:4');
      key(grid, id, 'Home');
      expect(at(grid, id)).to.equal('price:0');
      key(grid, id, 'ArrowUp');
      expect(at(grid, id)).to.equal('units:0');
      key(grid, id, 'ArrowLeft');
      expect(at(grid, id)).to.equal('units:0');
      // Escape leaves the points and hides the tooltip.
      expect(key(grid, id, 'Escape')).to.equal(false);
      expect(at(grid, id)).to.equal('');
      expect(tip.hidden).to.equal(true);
      // With nothing to leave, Escape is not the chart's.
      expect(key(grid, id, 'Escape')).to.equal(true);
      // Tab is never taken.
      expect(key(grid, id, 'Tab')).to.equal(true);
    });

    it('every mark of every chart type is named with its category, series and value', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id', locale: 'en-US' },
        { category: 'region', series: ['units', 'price'] },
      );
      for (const type of ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const) {
        grid.updateChart(id, { type, category: type === 'scatter' ? 'price' : 'region' });
        const data = await dataOf(grid, id);
        const all = marks(grid, id);
        expect(all.length, type).to.be.greaterThan(0);
        const ids = new Set<string>();
        for (const mark of all) {
          expect(mark.getAttribute('role'), type).to.equal('img');
          const label = mark.getAttribute('aria-label') as string;
          const value = String(Number(mark.getAttribute('data-value')));
          expect(label, type).to.include(value);
          if (type !== 'scatter') {
            const category = data.categories[Number(mark.getAttribute('data-category'))];
            expect(label.startsWith(category), `${type}: ${label}`).to.equal(true);
          }
          ids.add(mark.id);
        }
        expect(ids.size, type).to.equal(all.length);
      }
    });

    it('in a right-to-left grid the chart is mirrored and the arrow keys follow', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      grid.setAttribute('dir', 'rtl');
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      await dataOf(grid, id);
      const boxes = marks(grid, id).map((mark) => mark.getBoundingClientRect());
      // The first category is the rightmost.
      for (let i = 1; i < boxes.length; i++)
        expect(boxes[i].left).to.be.lessThan(boxes[i - 1].left);
      // The value axis is at the right.
      const tick = svgOf(grid, id).querySelector('.chart-axis-value text') as SVGTextElement;
      expect(tick.getBoundingClientRect().left).to.be.greaterThan(boxes[0].right);
      grid.focusChart(id);
      key(grid, id, 'ArrowLeft');
      expect(at(grid, id)).to.equal('units:0');
      key(grid, id, 'ArrowLeft');
      expect(at(grid, id)).to.equal('units:1');
      key(grid, id, 'ArrowRight');
      expect(at(grid, id)).to.equal('units:0');
    });

    it('the pointer shows the tooltip of the mark it is on', async () => {
      const { grid, id, data } = await chartOf(
        { columns, data: DATA, rowId: 'id', locale: 'en-US' },
        { category: 'region', series: ['units'] },
      );
      const target = marks(grid, id)[2];
      const box = target.getBoundingClientRect();
      target.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          composed: true,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
        }),
      );
      const tip = panel(grid, id).querySelector('.chart-tooltip') as HTMLElement;
      expect(tip.hidden).to.equal(false);
      expect(tip.textContent).to.equal(`${data.categories[2]}\nUnits: ${data.series[0].values[2]}`);
      const plot = plotOf(grid, id).getBoundingClientRect();
      const tipBox = tip.getBoundingClientRect();
      expect(tipBox.left).to.be.at.least(plot.left);
      expect(tipBox.right).to.be.at.most(plot.right + 1);
      plotOf(grid, id).dispatchEvent(new PointerEvent('pointerleave'));
      expect(tip.hidden).to.equal(true);
    });

    it('passes the accessibility checks docked, with its table, and in a dialog', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA.slice(0, 60),
          rowId: 'id',
          charts: [
            { id: 'a', category: 'region', series: ['units', 'price'], table: true },
            { id: 'b', type: 'pie', category: 'product', series: ['price'], placement: 'side' },
          ],
        },
        { width: 1200, height: 700 },
      );
      await dataOf(grid, 'a');
      await dataOf(grid, 'b');
      await expect(grid).to.be.accessible();
      const table = panel(grid, 'a').querySelector('table') as HTMLTableElement;
      expect(table.querySelector('caption')?.textContent).to.equal('2 series by Region');
      expect(
        [...table.querySelectorAll('thead th')].map((th) => th.getAttribute('scope')),
      ).to.deep.equal(['col', 'col', 'col']);
      expect(table.querySelector('tbody th')?.getAttribute('scope')).to.equal('row');
      // The table can be scrolled with the keyboard.
      const wrap = table.parentElement as HTMLElement;
      expect(wrap.getAttribute('tabindex')).to.equal('0');
      expect(wrap.getAttribute('aria-label')).to.equal('Data of 2 series by Region');
      grid.updateChart('a', { placement: 'dialog' });
      await dataOf(grid, 'a');
      const settings = [...panel(grid, 'a').querySelectorAll('button')].find(
        (el) => el.textContent === 'Settings',
      ) as HTMLElement;
      settings.click();
      await expect(grid).to.be.accessible();
    });
  });
});
