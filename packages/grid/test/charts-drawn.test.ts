import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridChart,
  AeGridChartChangeEventDetail,
  AeGridChartData,
  AeGridChartRenderEventDetail,
} from '../src/index';
import { mount, root, scrollTo } from './helpers';

// What a chart says about itself agrees with what it draws: the render event with every
// drawing, the description that is read back, the names of a pie, and a legend that can be used
// in a narrow grid.

interface Sale {
  id: string;
  region: string;
  product: string;
  units: number;
  price: number;
  cost: number;
}

const REGIONS = ['North', 'South', 'East', 'West', 'Central'];
const PRODUCTS = ['Fig', 'Kiwi', 'Lime'];

function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    out.push({
      id: `s${i}`,
      region: REGIONS[h % 5],
      product: PRODUCTS[(h >>> 3) % 3],
      units: 1 + ((h >>> 7) % 40),
      price: 5 + ((h >>> 9) % 95),
      cost: 2 + ((h >>> 13) % 50),
    });
  }
  return out;
}

const columns = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'region', header: 'Region', width: 100 },
  { id: 'product', header: 'Product', width: 100 },
  { id: 'units', header: 'Units', type: 'number' as const, width: 90 },
  { id: 'price', header: 'Price', type: 'number' as const, width: 90 },
  { id: 'cost', header: 'Cost', type: 'number' as const, width: 90 },
];

const SIZE = { width: 1000, height: 640 };
const DATA = sales(300);

/** Sums of a column by region, in the order the regions first appear. */
function sums(column: 'units' | 'price' | 'cost'): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of DATA) out.set(row.region, (out.get(row.region) ?? 0) + row[column]);
  return out;
}

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const part = (grid: AeGrid, id: string, name: string) =>
  panel(grid, id).querySelector<HTMLElement>(`.${name}`) as HTMLElement;
const marks = (grid: AeGrid, id: string) => [
  ...panel(grid, id).querySelectorAll<SVGGraphicsElement>('svg.chart-svg .chart-mark'),
];
const titleOf = (grid: AeGrid, id: string) => part(grid, id, 'chart-title').textContent ?? '';
const nameOf = (grid: AeGrid, id: string) =>
  part(grid, id, 'chart-plot').getAttribute('aria-label') ?? '';
const noteOf = (grid: AeGrid, id: string) => part(grid, id, 'chart-note').textContent ?? '';
const legendOf = (grid: AeGrid, id: string) => part(grid, id, 'chart-legend');
const entries = (grid: AeGrid, id: string) => [
  ...legendOf(grid, id).querySelectorAll<HTMLElement>('.chart-legend-item'),
];
const tableHeads = (grid: AeGrid, id: string) =>
  [...panel(grid, id).querySelectorAll('table.chart-table thead th')].map(
    (th) => th.textContent ?? '',
  );
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

/** Everything a change set in motion has happened: the grid is idle and two frames have passed. */
async function settled(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await frame();
  await frame();
  await grid.whenIdle();
}

async function dataOf(grid: AeGrid, id: string): Promise<AeGridChartData> {
  const data = (await grid.getChartData(id)) as AeGridChartData;
  await settled(grid);
  return data;
}

interface Watch {
  /** `change` and `render` in the order they were fired. */
  log: string[];
  renders: AeGridChartRenderEventDetail[];
  changes: AeGridChartChangeEventDetail[];
  /** The marks in the drawing at the moment each render event was fired. */
  marksThen: number[];
}

function watch(grid: AeGrid, id: string): Watch {
  const seen: Watch = { log: [], renders: [], changes: [], marksThen: [] };
  grid.addEventListener('ae-grid-chart-change', (event) => {
    seen.log.push('change');
    seen.changes.push((event as CustomEvent<AeGridChartChangeEventDetail>).detail);
  });
  grid.addEventListener('ae-grid-chart-render', (event) => {
    seen.log.push('render');
    seen.renders.push((event as CustomEvent<AeGridChartRenderEventDetail>).detail);
    seen.marksThen.push(panel(grid, id) ? marks(grid, id).length : -1);
  });
  return seen;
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

function key(target: Element, name: string): boolean {
  return target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
  );
}

const TWO: AeGridChart = {
  id: 'c',
  type: 'column',
  category: 'region',
  series: ['units', 'price'],
};

describe('ae-grid charts: what a chart says is what it draws', () => {
  describe('ae-grid-chart-render', () => {
    it('fires once for every drawing, also when the numbers are the same', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const seen = watch(grid, 'c');
      grid.charts = [TWO];
      await settled(grid);
      expect(seen.log).to.deep.equal(['change', 'render']);
      expect(seen.renders[0]).to.deep.equal({
        chartId: 'c',
        type: 'column',
        categories: 5,
        series: 2,
        marks: 10,
        rowCount: 300,
        totalCategories: 5,
        truncated: false,
      });
      const steps: Array<[AeGridChart, Partial<AeGridChartRenderEventDetail>]> = [
        [{ type: 'bar' }, { type: 'bar', series: 2, marks: 10 }],
        [{ stack: 'stacked' }, { type: 'bar', marks: 10 }],
        [{ stack: 'percent' }, { type: 'bar', marks: 10 }],
        [{ title: 'Named by hand' }, { type: 'bar', marks: 10 }],
        [{ labels: true }, { marks: 10 }],
        [{ patterns: true }, { marks: 10 }],
        [{ legend: false }, { marks: 10 }],
        [{ table: true }, { marks: 10 }],
        [{ type: 'line' }, { type: 'line', marks: 10 }],
        [{ type: 'area' }, { type: 'area', marks: 10 }],
        [{ type: 'pie' }, { type: 'pie', series: 1, marks: 5 }],
        [{ type: 'donut' }, { type: 'donut', series: 1, marks: 5 }],
        [{ type: 'column' }, { type: 'column', series: 2, marks: 10 }],
        [{ hiddenSeries: ['price'] }, { series: 1, marks: 5 }],
        [{ maxCategories: 3 }, { categories: 3, marks: 3, truncated: true }],
      ];
      for (const [changes, expected] of steps) {
        const what = JSON.stringify(changes);
        seen.log.length = 0;
        expect(grid.updateChart('c', changes), what).to.equal(true);
        await settled(grid);
        // One drawing, one event, after the change it follows.
        expect(seen.log, what).to.deep.equal(['change', 'render']);
        const last = seen.renders[seen.renders.length - 1];
        expect(last, what).to.deep.include({ chartId: 'c', rowCount: 300, ...expected });
        // The event describes the drawing that is in the document when it fires.
        expect(seen.marksThen[seen.marksThen.length - 1], what).to.equal(last.marks);
        expect(marks(grid, 'c').length, what).to.equal(last.marks);
      }
    });

    it('is there when whenIdle() resolves, and follows its change event', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id', charts: [TWO] }, SIZE);
      await settled(grid);
      const seen = watch(grid, 'c');
      grid.updateChart('c', { type: 'bar' });
      // Reported with the change, not in the middle of the call that made it.
      expect(seen.log).to.deep.equal(['change']);
      await grid.whenIdle();
      expect(seen.log).to.deep.equal(['change', 'render']);
      expect(seen.renders[0].type).to.equal('bar');
      // The changes of one turn are one drawing, reported once, after both changes.
      seen.log.length = 0;
      seen.renders.length = 0;
      grid.updateChart('c', { stack: 'stacked' });
      grid.updateChart('c', { type: 'area' });
      expect(seen.log).to.deep.equal(['change', 'change']);
      await grid.whenIdle();
      expect(seen.log).to.deep.equal(['change', 'change', 'render']);
      expect(seen.renders.map((detail) => detail.type)).to.deep.equal(['area']);
      // A turn later, a change is a drawing of its own.
      grid.updateChart('c', { title: 'Named' });
      await grid.whenIdle();
      grid.updateChart('c', { type: 'line' });
      await grid.whenIdle();
      expect(seen.log).to.deep.equal([
        'change',
        'change',
        'render',
        'change',
        'render',
        'change',
        'render',
      ]);
    });

    it('fires when the chart tools and the legend draw the chart again', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id', charts: [TWO] }, SIZE);
      await settled(grid);
      const seen = watch(grid, 'c');
      const type = panel(grid, 'c').querySelector('.chart-tools select') as HTMLSelectElement;
      type.value = 'bar';
      type.dispatchEvent(new Event('change', { bubbles: true }));
      await settled(grid);
      expect(seen.log).to.deep.equal(['change', 'render']);
      expect(seen.changes[0].source).to.equal('user');
      expect(seen.renders[0]).to.deep.include({ type: 'bar', marks: 10 });
      seen.log.length = 0;
      (entries(grid, 'c')[1] as HTMLButtonElement).click();
      await settled(grid);
      expect(seen.log).to.deep.equal(['change', 'render']);
      expect(seen.renders[1]).to.deep.include({ series: 1, marks: 5 });
    });

    it('fires when the room changes, and not when nothing is drawn', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id', charts: [TWO] }, SIZE);
      await settled(grid);
      const seen = watch(grid, 'c');
      // Scrolling the rows draws no chart.
      await scrollTo(grid, 3000);
      await settled(grid);
      // An update that changes nothing draws nothing.
      expect(grid.updateChart('c', { type: 'column', stack: 'none' })).to.equal(false);
      await settled(grid);
      expect(seen.log).to.deep.equal([]);
      // A narrower grid: the drawing is made again for the new room.
      const before = marks(grid, 'c')[0].getBoundingClientRect().width;
      grid.style.width = '600px';
      await settled(grid);
      await settled(grid);
      expect(seen.renders.length >= 1).to.equal(true);
      expect(seen.log.includes('change')).to.equal(false);
      expect(seen.renders[seen.renders.length - 1]).to.deep.include({ type: 'column', marks: 10 });
      expect(marks(grid, 'c')[0].getBoundingClientRect().width < before).to.equal(true);
      // Moving the chart draws it where it now is; the change comes first.
      seen.log.length = 0;
      grid.updateChart('c', { placement: 'dialog' });
      await settled(grid);
      expect(seen.log[0]).to.equal('change');
      expect(seen.log.filter((name) => name === 'change').length).to.equal(1);
      expect(seen.log.includes('render')).to.equal(true);
      expect(seen.marksThen[seen.marksThen.length - 1]).to.equal(10);
    });
  });

  describe('the description that is read back', () => {
    it('holds the id and the keys that differ from their defaults, and no others', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const seen = watch(grid, 'chart-1');
      // A type that was never given is not read back.
      grid.charts = [{ category: 'region', series: ['units'] }];
      const short = [{ id: 'chart-1', category: 'region', series: ['units'] }];
      expect(grid.charts).to.deep.equal(short);
      expect(grid.view.charts).to.deep.equal(short);
      expect(grid.getView().charts).to.deep.equal(short);
      await settled(grid);
      expect(seen.changes[0].charts).to.deep.equal(short);
      expect(seen.renders[0].type).to.equal('column');

      // Every key written with its default value is left out, `type` like the others.
      grid.charts = [
        {
          id: 'all',
          type: 'column',
          source: 'range',
          rows: null,
          category: '',
          series: [],
          aggregate: 'sum',
          stack: 'none',
          order: 'data',
          maxCategories: 100,
          title: '',
          placement: 'below',
          legend: true,
          labels: false,
          table: false,
          patterns: false,
          hiddenSeries: [],
          live: true,
        },
      ];
      expect(grid.charts).to.deep.equal([{ id: 'all' }]);
      expect(grid.view.charts).to.deep.equal([{ id: 'all' }]);

      // Every key with another value is read back as it was written.
      const full: AeGridChart = {
        id: 'full',
        type: 'bar',
        source: 'pivot',
        rows: { start: 2, end: 9 },
        category: 'region',
        series: ['units', 'price'],
        aggregate: 'avg',
        stack: 'percent',
        order: 'valueAsc',
        maxCategories: 7,
        title: 'A title',
        placement: 'side',
        legend: false,
        labels: true,
        table: true,
        patterns: true,
        hiddenSeries: ['price'],
        live: false,
      };
      grid.charts = [full];
      expect(grid.charts).to.deep.equal([full]);
      expect(grid.view.charts).to.deep.equal([full]);
      // One key at a time: nothing else appears beside it.
      for (const [name, value] of Object.entries(full)) {
        if (name === 'id') continue;
        grid.charts = [{ id: 'one', [name]: value }];
        expect(grid.charts, name).to.deep.equal([{ id: 'one', [name]: value }]);
        expect(grid.view.charts, name).to.deep.equal([{ id: 'one', [name]: value }]);
      }
      // What was read can be assigned, and reads back equal.
      grid.charts = [full, { id: 'all' }];
      const read = grid.charts;
      grid.charts = [];
      expect('charts' in grid.view).to.equal(false);
      grid.charts = read;
      expect(grid.charts).to.deep.equal([full, { id: 'all' }]);
    });

    it('drops a key when a method or a saved view returns it to its default', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      expect(id).to.equal('chart-1');
      expect(grid.charts).to.deep.equal([{ id, category: 'region', series: ['units'] }]);
      const seen = watch(grid, id);
      grid.updateChart(id, { type: 'pie', stack: 'stacked', table: true });
      expect(grid.charts).to.deep.equal([
        { id, type: 'pie', category: 'region', series: ['units'], stack: 'stacked', table: true },
      ]);
      // By value and by null alike.
      grid.updateChart(id, { type: 'column', stack: null, table: false } as never);
      const plain = [{ id, category: 'region', series: ['units'] }];
      expect(grid.charts).to.deep.equal(plain);
      expect(seen.changes[seen.changes.length - 1].charts).to.deep.equal(plain);
      // A view that names the default type restores a chart that reads back without it.
      grid.view = { ...grid.view, charts: [{ id: 'v', type: 'column', category: 'product' }] };
      expect(grid.charts).to.deep.equal([{ id: 'v', category: 'product' }]);
      expect(grid.view.charts).to.deep.equal([{ id: 'v', category: 'product' }]);
      await settled(grid);
      expect((await grid.getChartData('v'))?.type).to.equal('column');
    });
  });

  describe('a pie of more than one series', () => {
    it('is named, listed and tabled as the one series it draws', async () => {
      const caught = warnings();
      try {
        const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
        const seen = watch(grid, 'p1');
        // Warnings are said once per page: this chart has a name of its own.
        grid.charts = [{ ...TWO, id: 'p1', type: 'pie', table: true }];
        const data = await dataOf(grid, 'p1');
        const units = sums('units');
        // The drawing: one slice per region, of the first series.
        expect(
          marks(grid, 'p1').map((mark) => Number(mark.getAttribute('data-value'))),
        ).to.deep.equal([...units.values()]);
        // Title and accessible name speak of that series, not of two.
        expect(titleOf(grid, 'p1')).to.equal('Units by Region');
        expect(nameOf(grid, 'p1')).to.equal('Units by Region. Pie, 5 categories, 1 series');
        expect(panel(grid, 'p1').getAttribute('aria-labelledby')).to.equal(
          part(grid, 'p1', 'chart-title').id,
        );
        // The legend lists the slices and is named after what they are.
        const legend = legendOf(grid, 'p1');
        expect(legend.getAttribute('role')).to.equal('list');
        expect(legend.getAttribute('aria-label')).to.equal('Region');
        expect(entries(grid, 'p1').map((entry) => entry.textContent)).to.deep.equal([
          ...units.keys(),
        ]);
        expect(entries(grid, 'p1').every((entry) => entry.getAttribute('role') === 'listitem')).to
          .be.true;
        // The table holds the series that is drawn, and no other.
        expect(tableHeads(grid, 'p1')).to.deep.equal(['Region', 'Units']);
        expect(panel(grid, 'p1').querySelector('table.chart-table caption')?.textContent).to.equal(
          'Units by Region',
        );
        // The numbers say which series is not drawn.
        expect(data.series.map((series) => [series.id, series.hidden])).to.deep.equal([
          ['units', false],
          ['price', true],
        ]);
        expect(seen.renders[seen.renders.length - 1]).to.deep.include({
          type: 'pie',
          series: 1,
          marks: 5,
        });
        // Said under the chart and, once, to whoever wrote the description.
        expect(noteOf(grid, 'p1')).to.equal('A pie shows one series: Units');
        const said = caught.list.filter((line) => line.includes('draws one series'));
        expect(said.length).to.equal(1);
        expect(said[0]).to.contain('chart "p1"');
        expect(said[0]).to.contain('"Units" is drawn and 1 more is left out');
        // The files carry the same names.
        const svg = await ((await grid.exportChart('p1')) as Blob).text();
        expect(svg).to.contain('<title>Units by Region</title>');
        expect(svg.includes('2 series')).to.equal(false);
        expect(svg.includes('>Price<')).to.equal(false);
        for (const region of units.keys()) expect(svg, region).to.contain(region);
      } finally {
        caught.restore();
      }
    });

    it('draws the first series that is not hidden, in a donut and with three series too', async () => {
      const caught = warnings();
      try {
        const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
        grid.charts = [
          { id: 'c', type: 'donut', category: 'region', series: ['units', 'price', 'cost'] },
        ];
        await dataOf(grid, 'c');
        expect(titleOf(grid, 'c')).to.equal('Units by Region');
        expect(nameOf(grid, 'c')).to.equal('Units by Region. Donut, 5 categories, 1 series');
        expect(noteOf(grid, 'c')).to.equal('A pie shows one series: Units');
        expect(
          caught.list.filter((line) => line.includes('"Units" is drawn and 2 more are left out'))
            .length,
        ).to.equal(1);
        // With the first series switched off the second is the pie, and it is named.
        grid.updateChart('c', { hiddenSeries: ['units'], table: true });
        let data = await dataOf(grid, 'c');
        expect(titleOf(grid, 'c')).to.equal('Price by Region');
        expect(tableHeads(grid, 'c')).to.deep.equal(['Region', 'Price']);
        expect(
          marks(grid, 'c').map((mark) => Number(mark.getAttribute('data-value'))),
        ).to.deep.equal([...sums('price').values()]);
        expect(data.series.map((series) => series.hidden)).to.deep.equal([true, false, true]);
        expect(noteOf(grid, 'c')).to.equal('A pie shows one series: Price');
        // Every other series switched off by the description: nothing is left out, nothing to say.
        grid.updateChart('c', { hiddenSeries: ['units', 'cost'] });
        data = await dataOf(grid, 'c');
        expect(titleOf(grid, 'c')).to.equal('Price by Region');
        expect(noteOf(grid, 'c')).to.equal('');
        // "Largest first" is by the series the slices are of.
        grid.updateChart('c', { order: 'value' });
        data = await dataOf(grid, 'c');
        const price = [...sums('price')].sort((a, b) => b[1] - a[1]);
        expect(data.categories).to.deep.equal(price.map(([name]) => name));
        expect(
          marks(grid, 'c').map((mark) => Number(mark.getAttribute('data-value'))),
        ).to.deep.equal(price.map(([, value]) => value));
        expect(data.series[0].values).to.deep.equal(price.map(([name]) => sums('units').get(name)));
      } finally {
        caught.restore();
      }
    });

    it('keeps a title that was given, and names every series again in another type', async () => {
      const caught = warnings();
      try {
        const grid = await mount({ columns, data: DATA, rowId: 'id' }, SIZE);
        grid.charts = [{ ...TWO, type: 'pie', title: 'Shares' }];
        await dataOf(grid, 'c');
        expect(titleOf(grid, 'c')).to.equal('Shares');
        expect(nameOf(grid, 'c')).to.equal('Shares. Pie, 5 categories, 1 series');
        grid.updateChart('c', { title: null, type: 'column' } as never);
        const data = await dataOf(grid, 'c');
        expect(titleOf(grid, 'c')).to.equal('2 series by Region');
        expect(nameOf(grid, 'c')).to.equal('2 series by Region. Columns, 5 categories, 2 series');
        expect(data.series.map((series) => series.hidden)).to.deep.equal([false, false]);
        expect(marks(grid, 'c').length).to.equal(10);
        expect(noteOf(grid, 'c')).to.equal('');
        const legend = legendOf(grid, 'c');
        expect(legend.getAttribute('role')).to.equal('toolbar');
        expect(legend.getAttribute('aria-label')).to.equal('Series');
        expect(entries(grid, 'c').map((entry) => entry.textContent)).to.deep.equal([
          'Units',
          'Price',
        ]);
        // A pie of one series has nothing to leave out and says nothing.
        caught.list.length = 0;
        grid.charts = [{ id: 'one', type: 'pie', category: 'region', series: ['price'] }];
        await dataOf(grid, 'one');
        expect(titleOf(grid, 'one')).to.equal('Price by Region');
        expect(noteOf(grid, 'one')).to.equal('');
        expect(caught.list.filter((line) => line.includes('draws one series')).length).to.equal(0);
      } finally {
        caught.restore();
      }
    });

    it('cut from a pivot, it is named after the value column it draws', async () => {
      const caught = warnings();
      try {
        const grid = await mount(
          {
            columns,
            data: DATA,
            rowId: 'id',
            pivot: {
              rows: [{ column: 'region' }],
              columns: [{ column: 'product' }],
              values: [{ column: 'units', aggregate: 'sum' as const }],
            },
          },
          { width: 1100, height: 640 },
        );
        const id = grid.createChart({ type: 'pie', table: true }) as string;
        expect(grid.charts).to.deep.equal([{ id, type: 'pie', source: 'pivot', table: true }]);
        const data = await dataOf(grid, id);
        const generated = grid.getPivotColumns().filter((col) => col.id !== 'pivot:rows');
        const first = generated[0] as { id: string; header: string; keys: unknown[] };
        expect(data.series.map((series) => series.hidden)).to.deep.equal([false, true, true]);
        const heads = tableHeads(grid, id);
        expect(heads.length).to.equal(2);
        expect(heads[1]).to.equal(data.series[0].label);
        expect(titleOf(grid, id)).to.equal(`${data.series[0].label} by ${heads[0]}`);
        expect(nameOf(grid, id)).to.equal(`${titleOf(grid, id)}. Pie, 5 categories, 1 series`);
        expect(noteOf(grid, id)).to.equal(`A pie shows one series: ${data.series[0].label}`);
        // The slices are the cells of that column.
        const product = first.keys[0];
        const expected = data.categories.map((region) =>
          DATA.filter((row) => row.region === region && row.product === product).reduce(
            (sum, row) => sum + row.units,
            0,
          ),
        );
        expect(
          marks(grid, id).map((mark) => Number(mark.getAttribute('data-value'))),
        ).to.deep.equal(expected);
        // As columns the same chart is the pivot again, all three series.
        grid.updateChart(id, { type: 'column' });
        await dataOf(grid, id);
        expect(titleOf(grid, id)).to.equal('Pivot');
        expect(marks(grid, id).length).to.equal(15);
      } finally {
        caught.restore();
      }
    });
  });

  describe('legend', () => {
    const NAMES = [
      'Hardware',
      'Software licences',
      'Services',
      'Support contracts',
      'Training',
      'Cloud',
      'Consulting',
      'Accessories',
      'Refurbished',
      'Other income',
    ];

    function many(count: number) {
      const cols: Array<Record<string, unknown>> = [{ id: 'month', header: 'Month' }];
      for (let s = 0; s < count; s++) {
        cols.push({
          id: `s${s}`,
          header: s < NAMES.length ? NAMES[s] : `${NAMES[s % NAMES.length]} ${s}`,
          type: 'number',
        });
      }
      const rows = [];
      for (let r = 0; r < 24; r++) {
        const row: Record<string, unknown> = { month: `M${r % 6}` };
        for (let s = 0; s < count; s++) row[`s${s}`] = 3 + ((r * 7 + s * 13) % 23);
        rows.push(row);
      }
      return { cols, rows, ids: cols.slice(1).map((col) => col.id as string) };
    }

    /** The entries that lie inside the legend's box, wholly. */
    function inSight(grid: AeGrid, id: string): number {
      const box = legendOf(grid, id).getBoundingClientRect();
      return entries(grid, id).filter((entry) => {
        const rect = entry.getBoundingClientRect();
        return (
          rect.top >= box.top - 0.5 &&
          rect.bottom <= box.bottom + 0.5 &&
          rect.left >= box.left - 0.5 &&
          rect.right <= box.right + 0.5
        );
      }).length;
    }

    const active = (grid: AeGrid) => root(grid).activeElement as HTMLElement;

    async function narrow(width: number, count: number, type: AeGridChart['type'] = 'line') {
      const { cols, rows, ids } = many(count);
      const grid = await mount(
        {
          columns: cols,
          data: rows,
          charts: [{ id: 'c', type, category: 'month', series: ids }],
        },
        { width, height: 560 },
      );
      await settled(grid);
      return grid;
    }

    it('shows ten series at 390 pixels without scrolling, and leaves the plot its room', async () => {
      const grid = await narrow(390, 10);
      const legend = legendOf(grid, 'c');
      expect(entries(grid, 'c').length).to.equal(10);
      expect(inSight(grid, 'c')).to.equal(10);
      expect(legend.scrollHeight - legend.clientHeight <= 1).to.equal(true);
      expect(legend.hasAttribute('data-more')).to.equal(false);
      // Nothing is pushed out of the panel, and the plot keeps its smallest height.
      const box = panel(grid, 'c').getBoundingClientRect();
      const plot = part(grid, 'c', 'chart-plot').getBoundingClientRect();
      expect(legend.getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
      expect(plot.height >= 96).to.equal(true);
      // Every entry is at least as large as a pointer target must be.
      for (const entry of entries(grid, 'c')) {
        const rect = entry.getBoundingClientRect();
        expect(rect.height >= 24, entry.textContent ?? '').to.equal(true);
        expect(rect.width >= 24, entry.textContent ?? '').to.equal(true);
      }
    });

    it('at 320 pixels with twenty series it scrolls, says that there is more, and stays in the panel', async () => {
      const grid = await narrow(320, 20);
      const legend = legendOf(grid, 'c');
      const box = panel(grid, 'c').getBoundingClientRect();
      const plot = part(grid, 'c', 'chart-plot').getBoundingClientRect();
      expect(entries(grid, 'c').length).to.equal(20);
      expect(legend.scrollHeight > legend.clientHeight).to.equal(true);
      expect(legend.hasAttribute('data-more')).to.equal(true);
      expect(legend.getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
      expect(plot.height >= 96).to.equal(true);
      // At least two rows of entries are in sight, where two or three entries used to be.
      expect(inSight(grid, 'c') >= 6).to.equal(true);
      await expect(grid).to.be.accessible();
      // The legend is one stop for the keyboard; End brings the last entry into sight.
      const stops = entries(grid, 'c').filter((entry) => entry.tabIndex === 0);
      expect(stops.length).to.equal(1);
      expect(stops[0] === entries(grid, 'c')[0]).to.equal(true);
      stops[0].focus();
      expect(key(active(grid), 'End')).to.equal(false);
      const last = entries(grid, 'c')[19];
      expect(active(grid) === last).to.equal(true);
      await frame();
      const rect = last.getBoundingClientRect();
      const frameBox = legend.getBoundingClientRect();
      expect(rect.top >= frameBox.top - 0.5 && rect.bottom <= frameBox.bottom + 0.5).to.equal(true);
      expect(legend.hasAttribute('data-more')).to.equal(false);
      // Switching the series off there keeps the place and the focus.
      const scrolled = legend.scrollTop;
      expect(scrolled > 0).to.equal(true);
      last.click();
      await settled(grid);
      expect(grid.charts[0].hiddenSeries).to.deep.equal(['s19']);
      expect(active(grid) === entries(grid, 'c')[19]).to.equal(true);
      expect(entries(grid, 'c')[19].getAttribute('aria-pressed')).to.equal('false');
      expect(legendOf(grid, 'c').scrollTop).to.equal(scrolled);
      expect(entries(grid, 'c').filter((entry) => entry.tabIndex === 0).length).to.equal(1);
      expect(entries(grid, 'c')[19].tabIndex).to.equal(0);
    });

    it('is a toolbar that the arrow keys walk, mirrored right to left', async () => {
      const grid = await narrow(390, 10);
      const legend = legendOf(grid, 'c');
      expect(legend.getAttribute('role')).to.equal('toolbar');
      expect(legend.getAttribute('aria-label')).to.equal('Series');
      const list = () => entries(grid, 'c');
      const at = () => list().indexOf(active(grid));
      const stop = () => list().findIndex((entry) => entry.tabIndex === 0);
      expect(list().every((entry) => entry.tagName === 'BUTTON')).to.equal(true);
      expect(list().map((entry) => entry.tabIndex)).to.deep.equal([
        0, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      ]);
      list()[0].focus();
      const walk: Array<[string, number]> = [
        ['ArrowRight', 1],
        ['ArrowRight', 2],
        ['ArrowDown', 3],
        ['ArrowLeft', 2],
        ['ArrowUp', 1],
        ['End', 9],
        ['ArrowRight', 0],
        ['ArrowLeft', 9],
        ['Home', 0],
      ];
      for (const [name, expected] of walk) {
        expect(key(active(grid), name), name).to.equal(false);
        expect(at(), name).to.equal(expected);
        expect(stop(), name).to.equal(expected);
      }
      // Keys that are not the legend's are left alone.
      expect(key(active(grid), 'a')).to.equal(true);
      expect(key(active(grid), 'Tab')).to.equal(true);
      expect(at()).to.equal(0);
      // Space and Enter are the button's own: the entry switches its series.
      list()[2].focus();
      list()[2].click();
      await settled(grid);
      expect(grid.charts[0].hiddenSeries).to.deep.equal(['s2']);
      expect(at()).to.equal(2);
      expect(stop()).to.equal(2);
      // Right to left the arrows change sides.
      grid.setAttribute('dir', 'rtl');
      await settled(grid);
      list()[2].focus();
      expect(key(active(grid), 'ArrowLeft')).to.equal(false);
      expect(at()).to.equal(3);
      expect(key(active(grid), 'ArrowRight')).to.equal(false);
      expect(at()).to.equal(2);
    });

    it('a list of slices that does not fit can be scrolled with the keyboard', async () => {
      const rows = [];
      for (let i = 0; i < 12; i++) {
        rows.push({ name: `A category with a long name, number ${i + 1}`, n: 5 + i });
      }
      const grid = await mount(
        {
          columns: [
            { id: 'name', header: 'Name' },
            { id: 'n', header: 'N', type: 'number' as const },
          ],
          data: rows,
          charts: [{ id: 'c', type: 'pie', category: 'name', series: ['n'] }],
        },
        { width: 320, height: 560 },
      );
      await settled(grid);
      const legend = legendOf(grid, 'c');
      expect(legend.getAttribute('role')).to.equal('list');
      expect(legend.getAttribute('aria-label')).to.equal('Name');
      expect(entries(grid, 'c').length).to.equal(12);
      expect(legend.querySelectorAll('button').length).to.equal(0);
      expect(legend.scrollHeight > legend.clientHeight).to.equal(true);
      // Nothing inside it takes focus, so the list itself does.
      expect(legend.getAttribute('tabindex')).to.equal('0');
      await expect(grid).to.be.accessible();
      expect(legend.hasAttribute('data-more')).to.equal(true);
      legend.scrollTop = legend.scrollHeight;
      await frame();
      await frame();
      expect(legend.hasAttribute('data-more')).to.equal(false);
      // Three slices fit: the list is no stop of its own then.
      grid.data = rows.slice(0, 3).map((row, index) => ({ name: `c${index}`, n: row.n }));
      await settled(grid);
      expect(entries(grid, 'c').length).to.equal(3);
      expect(legendOf(grid, 'c').hasAttribute('tabindex')).to.equal(false);
      expect(legendOf(grid, 'c').hasAttribute('data-more')).to.equal(false);
    });
  });
});
