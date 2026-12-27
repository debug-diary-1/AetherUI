import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart, AeGridChartData } from '../src/index';
import { mount, root } from './helpers';

// Cross-filtering: with `filterByCategory` a click on a value (or Enter on the point the keyboard
// is on) filters the grid to the value's category. The chart keeps every category and marks
// the chosen ones; every other chart follows the filter.

const SIZE = { width: 1000, height: 700 };
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await grid.whenIdle();
    await frame();
  }
  await grid.whenIdle();
}

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const plotOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('.chart-plot') as HTMLElement;
const svgOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('svg.chart-svg') as SVGSVGElement;
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const markOf = (grid: AeGrid, id: string, series: string, category: number) =>
  svgOf(grid, id).querySelector<SVGGraphicsElement>(
    `.chart-mark[data-series="${series}"][data-category="${category}"]`,
  ) as SVGGraphicsElement;
const outlines = (grid: AeGrid, id: string) =>
  [...svgOf(grid, id).querySelectorAll('.chart-selection')].map(
    (el) => `${el.getAttribute('data-category')}-${el.getAttribute('data-to')}`,
  );
const barOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('.chart-filter') as HTMLElement;
const barText = (grid: AeGrid, id: string) =>
  barOf(grid, id).hidden ? null : barOf(grid, id).querySelector('.chart-filter-text')?.textContent;
const clearOf = (grid: AeGrid, id: string) =>
  barOf(grid, id).querySelector('button') as HTMLButtonElement;
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';
const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    }),
  );
/** A click in the middle of an element, as a pointer makes it. */
function click(target: Element): void {
  const box = target.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 0,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    }),
  );
}
const activeMark = (grid: AeGrid, id: string): Element | null => {
  const plot = plotOf(grid, id);
  const at = plot.getAttribute('aria-activedescendant');
  return at ? root(grid).querySelector(`#${at}`) : null;
};

interface Sale {
  id: string;
  region: string | null;
  product: string;
  units: number;
  cost: number;
  year: number;
  day: string;
  open: boolean;
}
const REGIONS = ['North', 'South', 'East', 'West'];
const PRODUCTS = ['Ale', 'Bread', 'Cheese'];
function sales(count: number): Sale[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    region: REGIONS[(i * 7) % 4],
    product: PRODUCTS[i % 3],
    units: (i * 13) % 17,
    cost: ((i * 5) % 11) + 0.5,
    year: 2020 + (i % 3),
    day: `2024-01-${String(1 + (i % 5) * 3).padStart(2, '0')}`,
    open: i % 4 === 0,
  }));
}
const columns = [
  { id: 'region', header: 'Region' },
  { id: 'product', header: 'Product' },
  { id: 'units', header: 'Units', type: 'number' as const },
  { id: 'cost', header: 'Cost', type: 'number' as const },
  { id: 'year', header: 'Year', type: 'number' as const },
  {
    id: 'day',
    header: 'Day',
    type: 'date' as const,
    format: { kind: 'date' as const, dateStyle: 'medium' as const, timeZone: 'UTC' },
  },
  { id: 'open', header: 'Open', type: 'boolean' as const },
];

/** The sum of a field per value of another, in order of first appearance. */
function sumBy<T>(rows: readonly T[], by: (row: T) => unknown, of: (row: T) => number) {
  const out = new Map<unknown, number>();
  for (const row of rows) out.set(by(row), (out.get(by(row)) ?? 0) + of(row));
  return out;
}

async function gridWith(
  charts: AeGridChart[],
  props: Record<string, unknown> = {},
  count = 240,
): Promise<{ grid: AeGrid; data: Sale[] }> {
  const data = sales(count);
  const grid = await mount({ columns, data, rowId: 'id', ...props } as never, SIZE);
  grid.charts = charts;
  await settled(grid);
  return { grid, data };
}
const dataOf = async (grid: AeGrid, id: string) => (await grid.getChartData(id)) as AeGridChartData;

const byRegion: AeGridChart = {
  id: 'r',
  type: 'column',
  category: 'region',
  series: ['units'],
  filterByCategory: true,
};

describe('ae-grid charts: filtering the grid from a chart', () => {
  describe('a click on a value', () => {
    it('is off unless the chart asks for it', async () => {
      const { grid } = await gridWith([{ id: 'r', category: 'region', series: ['units'] }]);
      expect(grid.charts[0]).to.deep.equal({ id: 'r', category: 'region', series: ['units'] });
      click(markOf(grid, 'r', 'units', 1));
      const plot = plotOf(grid, 'r');
      plot.focus();
      key(plot, 'ArrowRight');
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(240);
      expect(plot.classList.contains('chart-crossing')).to.equal(false);
      expect(plot.getAttribute('aria-describedby')?.includes('-cross')).to.equal(false);
      expect(barOf(grid, 'r').hidden).to.equal(true);
    });

    it('filters the grid to the category; the chart keeps its categories and marks the one', async () => {
      const { grid, data } = await gridWith([
        byRegion,
        { id: 'plain', type: 'column', category: 'region', series: ['units'] },
        { id: 'p', type: 'bar', category: 'product', series: ['cost'], filterByCategory: true },
      ]);
      const before = await dataOf(grid, 'r');
      const events: Array<Record<string, unknown>> = [];
      grid.addEventListener('ae-grid-filter', (event) =>
        events.push((event as CustomEvent).detail as Record<string, unknown>),
      );
      const category = before.categories.indexOf('South');
      click(markOf(grid, 'r', 'units', category));
      expect(live()).to.equal('Grid filtered to Region: South');
      await settled(grid);
      // Said once more with what the grid says of every filter, so that neither is lost.
      expect(live()).to.equal('Grid filtered to Region: South. 60 of 240 rows shown');
      // The grid: a column filter by the stored value, set as by a user.
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: 'South', caseSensitive: true },
      });
      expect(events.length).to.equal(1);
      expect(events[0].source).to.equal('user');
      const south = data.filter((row) => row.region === 'South');
      expect(grid.rowCount).to.equal(south.length);
      // The chart that filtered: every category, the same numbers as before.
      const after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal(before.categories);
      expect(after.series[0].values).to.deep.equal(before.series[0].values);
      const sums = sumBy(
        data,
        (row) => row.region,
        (row) => row.units,
      );
      expect(after.series[0].values).to.deep.equal(after.categories.map((name) => sums.get(name)));
      // The chosen category is told apart without colour: an outline, a name, a line of text.
      expect(marks(grid, 'r').map((mark) => mark.getAttribute('data-selected'))).to.deep.equal(
        after.categories.map((name) => String(name === 'South')),
      );
      expect(outlines(grid, 'r')).to.deep.equal([`${category}-${category}`]);
      const chosen = markOf(grid, 'r', 'units', category);
      expect(chosen.getAttribute('aria-label')).to.equal(
        `South, Units: ${sums.get('South')} (in the filter)`,
      );
      expect(chosen.hasAttribute('opacity')).to.equal(false);
      expect(markOf(grid, 'r', 'units', (category + 1) % 4).getAttribute('opacity')).to.equal(
        '0.35',
      );
      expect(barText(grid, 'r')).to.equal('The grid is filtered to South.');
      expect(clearOf(grid, 'r').textContent).to.equal('Clear filter');
      // A chart that does not filter follows like any other: it shows what the grid shows.
      const plain = await dataOf(grid, 'plain');
      expect(plain.categories).to.deep.equal(['South']);
      expect(plain.series[0].values).to.deep.equal([sums.get('South')]);
      expect(marks(grid, 'plain')[0].hasAttribute('data-selected')).to.equal(false);
      expect(barOf(grid, 'plain').hidden).to.equal(true);
      // A chart that filters by another column follows too, and marks nothing of its own.
      const products = await dataOf(grid, 'p');
      const costs = sumBy(
        south,
        (row) => row.product,
        (row) => row.cost,
      );
      expect(products.categories.length).to.equal(3);
      expect(products.series[0].values).to.deep.equal(
        products.categories.map((name) => costs.get(name)),
      );
      expect(outlines(grid, 'p')).to.deep.equal([]);
      expect(barOf(grid, 'p').hidden).to.equal(true);
    });

    it('another category replaces the filter; the same one and the button take it away', async () => {
      const { grid } = await gridWith([byRegion]);
      const names = (await dataOf(grid, 'r')).categories;
      click(markOf(grid, 'r', 'units', 0));
      await settled(grid);
      click(markOf(grid, 'r', 'units', 2));
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[2], caseSensitive: true },
      });
      expect(outlines(grid, 'r')).to.deep.equal(['2-2']);
      // The same value again: the filter goes.
      click(markOf(grid, 'r', 'units', 2));
      expect(live()).to.equal('Filter on Region cleared');
      await settled(grid);
      expect(live()).to.equal('Filter on Region cleared. 240 of 240 rows shown');
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(240);
      expect(outlines(grid, 'r')).to.deep.equal([]);
      expect(marks(grid, 'r').some((mark) => mark.hasAttribute('data-selected'))).to.equal(false);
      expect(barOf(grid, 'r').hidden).to.equal(true);
      // The button: the filter goes, and the keyboard is in the chart, not on a button that left.
      click(markOf(grid, 'r', 'units', 1));
      await settled(grid);
      const clear = clearOf(grid, 'r');
      clear.focus();
      clear.click();
      expect(live()).to.equal('Filter on Region cleared');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect(barOf(grid, 'r').hidden).to.equal(true);
      expect(root(grid).activeElement === plotOf(grid, 'r')).to.equal(true);
    });

    it('other filters stay: the chart shows the categories they leave', async () => {
      const { grid, data } = await gridWith([byRegion]);
      grid.filters = { units: { kind: 'number', op: 'gt', value: 8 } };
      grid.quickFilter = 'ale';
      await settled(grid);
      const passing = data.filter((row) => row.units > 8 && row.product === 'Ale');
      expect(grid.rowCount).to.equal(passing.length);
      const names = (await dataOf(grid, 'r')).categories;
      click(markOf(grid, 'r', 'units', 1));
      await settled(grid);
      expect(Object.keys(grid.filters).sort()).to.deep.equal(['region', 'units']);
      expect(grid.rowCount).to.equal(passing.filter((row) => row.region === names[1]).length);
      const after = await dataOf(grid, 'r');
      const sums = sumBy(
        passing,
        (row) => row.region,
        (row) => row.units,
      );
      expect(after.categories).to.deep.equal(names);
      expect(after.series[0].values).to.deep.equal(names.map((name) => sums.get(name)));
      expect(after.rowCount).to.equal(passing.length);
      // An edit is followed while the filter is on.
      const row = passing.find((entry) => entry.region === names[0]) as Sale;
      grid.applyEdits([{ rowId: row.id, columnId: 'units', value: row.units + 100 }]);
      await settled(grid);
      const edited = await dataOf(grid, 'r');
      expect(edited.series[0].values[0]).to.equal((sums.get(names[0]) as number) + 100);
      // Clearing leaves the other filters alone.
      clearOf(grid, 'r').click();
      await settled(grid);
      expect(Object.keys(grid.filters)).to.deep.equal(['units']);
      expect(grid.quickFilter).to.equal('ale');
    });

    it('keeps the order of a sorted grid while it filters', async () => {
      const { grid } = await gridWith([byRegion], {
        sort: [{ column: 'units', direction: 'desc' }],
      });
      const before = await dataOf(grid, 'r');
      click(markOf(grid, 'r', 'units', 3));
      await settled(grid);
      const after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal(before.categories);
      expect(after.series[0].values).to.deep.equal(before.series[0].values);
      expect(outlines(grid, 'r')).to.deep.equal(['3-3']);
    });
  });

  describe('the keyboard', () => {
    it('Enter and Space on a point filter to its category and take the filter away', async () => {
      const { grid } = await gridWith([byRegion]);
      const names = (await dataOf(grid, 'r')).categories;
      const plot = plotOf(grid, 'r');
      expect(plot.getAttribute('aria-describedby')?.split(' ').length).to.equal(3);
      const hint = root(grid).querySelector(
        `#${(plot.getAttribute('aria-describedby') as string).split(' ')[1]}`,
      ) as HTMLElement;
      expect(hint.textContent).to.equal('Enter filters the grid to the category of the point');
      plot.focus();
      // Without a point, Enter is not the chart's key.
      expect(key(plot, 'Enter')).to.equal(true);
      expect(grid.filters).to.deep.equal({});
      key(plot, 'ArrowRight');
      key(plot, 'ArrowRight');
      expect(key(plot, 'Enter')).to.equal(false);
      expect(live()).to.equal(`Grid filtered to Region: ${names[1]}`);
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[1], caseSensitive: true },
      });
      // The point is still the point, and says that it is in the filter.
      const at = activeMark(grid, 'r') as Element;
      expect(at.getAttribute('data-category')).to.equal('1');
      expect(at.getAttribute('aria-label')?.endsWith('(in the filter)')).to.equal(true);
      // The description of the plot now includes what the grid is filtered to.
      const described = (plot.getAttribute('aria-describedby') as string).split(' ');
      expect(described.length).to.equal(4);
      expect(root(grid).querySelector(`#${described[3]}`)?.textContent).to.equal(
        `The grid is filtered to ${names[1]}.`,
      );
      expect(key(plot, ' ')).to.equal(false);
      expect(live()).to.equal('Filter on Region cleared');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect(root(grid).activeElement === plot).to.equal(true);
    });

    it('the table says in words which categories are in the filter, and the checks pass', async () => {
      const { grid } = await gridWith([{ ...byRegion, table: true }]);
      const names = (await dataOf(grid, 'r')).categories;
      click(markOf(grid, 'r', 'units', 2));
      await settled(grid);
      await expect(grid).to.be.accessible();
      const heads = [...panel(grid, 'r').querySelectorAll('tbody th')].map(
        (cell) => cell.textContent,
      );
      expect(heads).to.deep.equal(
        names.map((name, c) => (c === 2 ? `${name} (in the filter)` : name)),
      );
    });
  });

  describe('state', () => {
    it('is the grid filter: saved with the view, and read from a filter set any other way', async () => {
      const { grid, data } = await gridWith([byRegion]);
      const names = (await dataOf(grid, 'r')).categories;
      click(markOf(grid, 'r', 'units', 0));
      await settled(grid);
      const view = JSON.parse(JSON.stringify(grid.view)) as Record<string, unknown>;
      expect(view.charts).to.deep.equal([
        { id: 'r', category: 'region', series: ['units'], filterByCategory: true },
      ]);
      expect(view.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[0], caseSensitive: true },
      });
      const other = await mount({ columns, data, rowId: 'id' } as never, SIZE);
      other.view = view as never;
      await settled(other);
      expect(outlines(other, 'r')).to.deep.equal(['0-0']);
      expect(barText(other, 'r')).to.equal(`The grid is filtered to ${names[0]}.`);
      expect((await dataOf(other, 'r')).categories).to.deep.equal(names);
      // A filter of the column set through the property: the chart marks what passes it.
      other.filters = { region: { kind: 'set', values: [names[1], names[2]] } };
      await settled(other);
      expect(outlines(other, 'r')).to.deep.equal(['1-2']);
      expect(barText(other, 'r')).to.equal('The grid is filtered to 2 of these categories.');
      other.filters = { region: { kind: 'text', op: 'contains', value: 'zzz' } };
      await settled(other);
      expect(other.rowCount).to.equal(0);
      expect((await dataOf(other, 'r')).categories).to.deep.equal(names);
      expect(outlines(other, 'r')).to.deep.equal([]);
      expect(marks(other, 'r').every((mark) => mark.getAttribute('opacity') === '0.35')).to.equal(
        true,
      );
      expect(barText(other, 'r')).to.equal('The filter on Region leaves none of these categories.');
      // A click replaces whatever filter the column had.
      click(markOf(other, 'r', 'units', 3));
      await settled(other);
      expect(other.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[3], caseSensitive: true },
      });
      // Switched off, the chart shows what the grid shows.
      other.updateChart('r', { filterByCategory: false });
      await settled(other);
      expect((await dataOf(other, 'r')).categories).to.deep.equal([names[3]]);
      expect(other.charts[0]).to.deep.equal({ id: 'r', category: 'region', series: ['units'] });
      expect(barOf(other, 'r').hidden).to.equal(true);
    });

    it('the settings of the chart switch it on', async () => {
      const { grid } = await gridWith([{ id: 'r', category: 'region', series: ['units'] }]);
      const settings = [
        ...panel(grid, 'r').querySelectorAll<HTMLButtonElement>('.chart-tools button'),
      ].find((button) => button.hasAttribute('aria-controls')) as HTMLButtonElement;
      settings.click();
      await settled(grid);
      const box = panel(grid, 'r').querySelector(
        'input[data-k="filterByCategory"]',
      ) as HTMLInputElement;
      expect(box.checked).to.equal(false);
      expect(box.closest('label')?.textContent).to.equal('Click a value to filter the grid');
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled(grid);
      expect(grid.charts[0].filterByCategory).to.equal(true);
      click(markOf(grid, 'r', 'units', 0));
      await settled(grid);
      expect(Object.keys(grid.filters)).to.deep.equal(['region']);
    });
  });

  describe('kinds of categories and of charts', () => {
    it('filters by the stored value: numbers, dates, booleans and rows without a value', async () => {
      const { grid, data } = await gridWith([
        { id: 'y', type: 'line', category: 'year', series: ['units'], filterByCategory: true },
        {
          id: 'd',
          type: 'column',
          category: 'day',
          series: ['units'],
          axis: 'time',
          filterByCategory: true,
        },
        { id: 'o', type: 'bar', category: 'open', series: ['units'], filterByCategory: true },
      ]);
      // A number: the point of a line (the nearest one to the pointer).
      const years = (await dataOf(grid, 'y')).categories;
      click(markOf(grid, 'y', 'units', 1));
      await settled(grid);
      expect(grid.filters).to.deep.equal({ year: { kind: 'number', op: 'equals', value: 2021 } });
      expect(grid.rowCount).to.equal(data.filter((row) => row.year === 2021).length);
      expect((await dataOf(grid, 'y')).categories).to.deep.equal(years);
      expect(outlines(grid, 'y')).to.deep.equal(['1-1']);
      clearOf(grid, 'y').click();
      await settled(grid);
      // A date on a time axis: the outline stands at the date.
      const days = await dataOf(grid, 'd');
      click(markOf(grid, 'd', 'units', 2));
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        day: { kind: 'date', op: 'equals', value: Date.parse('2024-01-07') },
      });
      expect(grid.rowCount).to.equal(data.filter((row) => row.day === '2024-01-07').length);
      expect((await dataOf(grid, 'd')).times).to.deep.equal(days.times);
      expect(outlines(grid, 'd')).to.deep.equal(['2-2']);
      const outline = svgOf(grid, 'd').querySelector('.chart-selection') as SVGRectElement;
      const column = markOf(grid, 'd', 'units', 2).getBBox();
      const around = outline.getBBox();
      expect(around.x <= column.x && around.x + around.width >= column.x + column.width).to.equal(
        true,
      );
      expect(barText(grid, 'd')).to.equal('The grid is filtered to Jan 7, 2024.');
      clearOf(grid, 'd').click();
      await settled(grid);
      // A boolean: a set filter of the one value; the bars of a bar chart lie, so does the outline.
      const open = await dataOf(grid, 'o');
      const yes = open.categories.findIndex(
        (_name, c) =>
          open.series[0].values[c] ===
          sumBy(
            data,
            (row) => row.open,
            (row) => row.units,
          ).get(true),
      );
      click(markOf(grid, 'o', 'units', yes));
      await settled(grid);
      expect(grid.filters).to.deep.equal({ open: { kind: 'set', values: [true] } });
      expect(grid.rowCount).to.equal(data.filter((row) => row.open).length);
      const lying = (
        svgOf(grid, 'o').querySelector('.chart-selection') as SVGRectElement
      ).getBBox();
      expect(lying.width > lying.height).to.equal(true);
    });

    it('rows without a category are filtered to with the blank filter', async () => {
      const data = sales(60).map((row, i) =>
        i % 5 === 0 ? { ...row, region: i % 2 ? '' : null } : row,
      );
      const grid = await mount({ columns, data, rowId: 'id' } as never, SIZE);
      grid.charts = [byRegion];
      await settled(grid);
      const names = (await dataOf(grid, 'r')).categories;
      const blank = names.indexOf('(blank)');
      expect(blank >= 0).to.equal(true);
      click(markOf(grid, 'r', 'units', blank));
      await settled(grid);
      expect(grid.filters).to.deep.equal({ region: { kind: 'text', op: 'blank' } });
      expect(grid.rowCount).to.equal(12);
      expect(outlines(grid, 'r')).to.deep.equal([`${blank}-${blank}`]);
      expect(barText(grid, 'r')).to.equal('The grid is filtered to (blank).');
    });

    it('a pie: a slice is outlined; the slice of several categories filters nothing and says so', async () => {
      const data = Array.from({ length: 300 }, (_, i) => ({
        id: `p${i}`,
        city: `City ${String(i % 30).padStart(2, '0')}`,
        units: 1 + (i % 30),
      }));
      const grid = await mount(
        {
          columns: [
            { id: 'city', header: 'City' },
            { id: 'units', header: 'Units', type: 'number' },
          ],
          data,
          rowId: 'id',
        } as never,
        SIZE,
      );
      grid.charts = [
        { id: 'pie', type: 'pie', category: 'city', series: ['units'], filterByCategory: true },
      ];
      await settled(grid);
      const slices = marks(grid, 'pie');
      const other = slices.find((slice) => slice.hasAttribute('data-other')) as SVGGraphicsElement;
      expect(other !== undefined).to.equal(true);
      click(other);
      expect(live()).to.equal('This slice holds several categories and cannot filter the grid');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      const slice = marks(grid, 'pie')[3];
      const category = Number(slice.getAttribute('data-category'));
      const name = (await dataOf(grid, 'pie')).categories[category];
      click(slice);
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        city: { kind: 'text', op: 'equals', value: name, caseSensitive: true },
      });
      expect(grid.rowCount).to.equal(10);
      const now = marks(grid, 'pie');
      expect(now.length).to.equal(slices.length);
      const chosen = now.filter((mark) => mark.getAttribute('data-selected') === 'true');
      expect(chosen.length).to.equal(1);
      expect(chosen[0].getAttribute('data-category')).to.equal(String(category));
      expect(chosen[0].getAttribute('stroke-dasharray')).to.equal('6 3');
      expect(chosen[0].getAttribute('aria-label')?.endsWith('(in the filter)')).to.equal(true);
      // The slice of the rest is never in the filter.
      expect(
        (now.find((mark) => mark.hasAttribute('data-other')) as Element).getAttribute(
          'data-selected',
        ),
      ).to.equal('false');
    });

    it('more values than have elements: the place of a value filters, and the outline shows it', async () => {
      const data = Array.from({ length: 1200 }, (_, i) => ({
        id: `m${i}`,
        code: `C${String(i % 400).padStart(3, '0')}`,
        units: 5 + (i % 9),
      }));
      const grid = await mount(
        {
          columns: [
            { id: 'code', header: 'Code' },
            { id: 'units', header: 'Units', type: 'number' },
          ],
          data,
          rowId: 'id',
        } as never,
        SIZE,
      );
      grid.charts = [
        {
          id: 'm',
          type: 'column',
          category: 'code',
          series: ['units'],
          maxCategories: 400,
          filterByCategory: true,
        },
      ];
      await settled(grid);
      expect(marks(grid, 'm').length).to.equal(0);
      const plot = plotOf(grid, 'm');
      plot.focus();
      key(plot, 'ArrowRight');
      for (let step = 0; step < 37; step++) key(plot, 'ArrowRight');
      const at = activeMark(grid, 'm') as Element;
      expect(at.getAttribute('data-category')).to.equal('37');
      // The pointer on that place.
      const box = at.getBoundingClientRect();
      key(plot, 'Escape');
      plot.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          composed: true,
          button: 0,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
        }),
      );
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        code: { kind: 'text', op: 'equals', value: 'C037', caseSensitive: true },
      });
      expect(grid.rowCount).to.equal(3);
      expect((await dataOf(grid, 'm')).categories.length).to.equal(400);
      expect(outlines(grid, 'm')).to.deep.equal(['37-37']);
      // The keyboard is on the value that was clicked, and it says it is in the filter.
      const again = activeMark(grid, 'm') as Element;
      expect(again.getAttribute('data-category')).to.equal('37');
      expect(again.getAttribute('data-selected')).to.equal('true');
      expect(again.getAttribute('aria-label')?.endsWith('(in the filter)')).to.equal(true);
      // A filter that keeps hundreds of categories apart draws a bounded number of outlines.
      grid.filters = {
        code: {
          kind: 'set',
          values: Array.from({ length: 200 }, (_, i) => `C${String(i * 2).padStart(3, '0')}`),
        },
      };
      await settled(grid);
      expect(svgOf(grid, 'm').querySelectorAll('.chart-selection').length).to.equal(100);
      expect(barText(grid, 'm')).to.equal('The grid is filtered to 200 of these categories.');
    });

    it('computed in the Worker for large data, with the same numbers', async () => {
      const data = sales(60_000);
      const grid = await mount({ columns, data, rowId: 'id' } as never, SIZE);
      grid.charts = [byRegion];
      await settled(grid);
      grid.filters = { units: { kind: 'number', op: 'lt', value: 9 } };
      await settled(grid);
      const names = (await dataOf(grid, 'r')).categories;
      await settled(grid);
      click(markOf(grid, 'r', 'units', 2));
      await settled(grid);
      const passing = data.filter((row) => row.units < 9);
      expect(grid.rowCount).to.equal(passing.filter((row) => row.region === names[2]).length);
      const after = await dataOf(grid, 'r');
      const sums = sumBy(
        passing,
        (row) => row.region,
        (row) => row.units,
      );
      expect(after.categories).to.deep.equal(names);
      expect(after.series[0].values).to.deep.equal(names.map((name) => sums.get(name)));
      expect(outlines(grid, 'r')).to.deep.equal(['2-2']);
    });
  });

  describe('with other features', () => {
    it('the advanced filter and the row filter are among the filters that stay', async () => {
      const { grid, data } = await gridWith([byRegion]);
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          { column: 'product', kind: 'text', op: 'equals', value: 'Bread' },
          { column: 'cost', kind: 'number', op: 'gt', value: 9 },
        ],
      };
      const left = data.filter((row) => row.year === 2022).map((row) => row.id);
      grid.rowFilter = { ids: left, mode: 'exclude' };
      await settled(grid);
      const passing = data.filter(
        (row) => row.year !== 2022 && (row.product === 'Bread' || row.cost > 9),
      );
      expect(grid.rowCount).to.equal(passing.length);
      const names = (await dataOf(grid, 'r')).categories;
      click(markOf(grid, 'r', 'units', 0));
      await settled(grid);
      expect(grid.rowCount).to.equal(passing.filter((row) => row.region === names[0]).length);
      const sums = sumBy(
        passing,
        (row) => row.region,
        (row) => row.units,
      );
      const after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal(names);
      expect(after.series[0].values).to.deep.equal(names.map((name) => sums.get(name)));
      // The advanced filter is not the column's filter: taking the chart's filter away leaves it.
      clearOf(grid, 'r').click();
      await settled(grid);
      expect(grid.rowCount).to.equal(passing.length);
      expect(grid.advancedFilter !== null).to.equal(true);
    });

    it('large data with an advanced filter: a click, then another filter straight away', async () => {
      const data = sales(60_000);
      const grid = await mount({ columns, data, rowId: 'id' } as never, SIZE);
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { column: 'product', kind: 'text', op: 'contains', value: 'ea' },
          { column: 'cost', kind: 'number', op: 'gt', value: 3 },
        ],
      };
      grid.charts = [byRegion, { id: 'plain', category: 'product', series: ['units'] }];
      const names = (await dataOf(grid, 'r')).categories;
      await settled(grid);
      const advanced = data.filter((row) => row.product === 'Bread' && row.cost > 3);
      expect(grid.rowCount).to.equal(advanced.length);
      click(markOf(grid, 'r', 'units', 1));
      // Before anything has settled: the next change of the filters.
      grid.filters = { ...grid.filters, year: { kind: 'number', op: 'equals', value: 2021 } };
      await settled(grid);
      await dataOf(grid, 'r');
      await settled(grid);
      const others = advanced.filter((row) => row.year === 2021);
      const both = others.filter((row) => row.region === names[1]);
      expect(Object.keys(grid.filters).sort()).to.deep.equal(['region', 'year']);
      expect(grid.rowCount).to.equal(both.length);
      const sums = sumBy(
        others,
        (row) => row.region,
        (row) => row.units,
      );
      // Every category the other filters leave, in the order of their rows.
      const after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal([...sums.keys()]);
      expect(after.series[0].values).to.deep.equal([...sums.values()]);
      expect(after.categories.length).to.equal(4);
      const chosen = after.categories.indexOf(names[1] as string);
      expect(outlines(grid, 'r')).to.deep.equal([`${chosen}-${chosen}`]);
      // The view's own advanced filter still holds after the chart's requests: a change that
      // runs the view again gives the rows it should.
      grid.filters = { region: grid.filters.region };
      await settled(grid);
      expect(grid.rowCount).to.equal(advanced.filter((row) => row.region === names[1]).length);
      const plain = await dataOf(grid, 'plain');
      const perProduct = sumBy(
        advanced.filter((row) => row.region === names[1]),
        (row) => row.product,
        (row) => row.units,
      );
      expect(plain.series[0].values).to.deep.equal(
        plain.categories.map((name) => perProduct.get(name)),
      );
    });

    it('tree data: Enter on a point filters and Enter again takes the filter away', async () => {
      const data = sales(90).map((row, i) => ({
        ...row,
        parent: i % 9 === 0 ? null : `s${i - (i % 9)}`,
      }));
      const grid = await mount(
        { columns, data, rowId: 'id', tree: { parentField: 'parent' } } as never,
        SIZE,
      );
      grid.charts = [byRegion];
      await settled(grid);
      const before = await dataOf(grid, 'r');
      const sums = sumBy(
        data,
        (row) => row.region,
        (row) => row.units,
      );
      expect(before.categories).to.deep.equal([...sums.keys()]);
      expect(before.series[0].values).to.deep.equal([...sums.values()]);
      const plot = plotOf(grid, 'r');
      plot.focus();
      key(plot, 'ArrowRight');
      key(plot, 'End');
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: before.categories[3], caseSensitive: true },
      });
      const during = await dataOf(grid, 'r');
      expect(during.categories).to.deep.equal(before.categories);
      expect(during.series[0].values).to.deep.equal(before.series[0].values);
      expect(outlines(grid, 'r')).to.deep.equal(['3-3']);
      expect((activeMark(grid, 'r') as Element).getAttribute('data-category')).to.equal('3');
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect((await dataOf(grid, 'r')).categories).to.deep.equal(before.categories);
    });

    it('grouped rows and a pivot on display: the chart reads rows of the data either way', async () => {
      const { grid, data } = await gridWith([byRegion], { group: [{ column: 'product' }] });
      const names = (await dataOf(grid, 'r')).categories;
      const sums = sumBy(
        data,
        (row) => row.region,
        (row) => row.units,
      );
      // The order of the data, not of the groups: the same before and after the chart filters.
      expect(names).to.deep.equal([...sums.keys()]);
      const plot = plotOf(grid, 'r');
      plot.focus();
      key(plot, 'ArrowRight');
      key(plot, 'ArrowRight');
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[1], caseSensitive: true },
      });
      let after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal(names);
      expect(after.series[0].values).to.deep.equal(names.map((name) => sums.get(name)));
      expect(outlines(grid, 'r')).to.deep.equal(['1-1']);
      // The point is still that category: Enter again takes the filter away.
      expect((activeMark(grid, 'r') as Element).getAttribute('data-category')).to.equal('1');
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect((await dataOf(grid, 'r')).categories).to.deep.equal(names);
      key(plot, 'Enter');
      await settled(grid);
      expect(Object.keys(grid.filters)).to.deep.equal(['region']);
      grid.group = [];
      grid.pivot = {
        rows: [{ column: 'product' }],
        values: [{ column: 'units', aggregate: 'sum' }],
      };
      grid.charts = [
        byRegion,
        { id: 'pv', source: 'pivot', type: 'column', filterByCategory: true },
      ];
      await settled(grid);
      after = await dataOf(grid, 'r');
      expect(after.categories).to.deep.equal(names);
      expect(after.series[0].values).to.deep.equal(names.map((name) => sums.get(name)));
      expect(outlines(grid, 'r')).to.deep.equal(['1-1']);
      // The chart of the pivot follows the filter, and does not filter itself.
      const chosen = names[1];
      const pivoted = await dataOf(grid, 'pv');
      const perProduct = sumBy(
        data.filter((row) => row.region === chosen),
        (row) => row.product,
        (row) => row.units,
      );
      expect(pivoted.series[0].values).to.deep.equal(
        pivoted.categories.map((name) => perProduct.get(name)),
      );
      expect(plotOf(grid, 'pv').classList.contains('chart-crossing')).to.equal(false);
      const kept = JSON.stringify(grid.filters);
      click(marks(grid, 'pv')[0]);
      await settled(grid);
      expect(JSON.stringify(grid.filters)).to.equal(kept);
    });
  });

  describe('the filter is exactly the category', () => {
    const count = (id: string, category: string, more: Partial<AeGridChart> = {}): AeGridChart => ({
      id,
      type: 'column',
      category,
      series: ['n'],
      aggregate: 'count',
      filterByCategory: true,
      ...more,
    });

    it('for moments of one day, text that differs in case or spaces, and numbers held as text', async () => {
      const whens = [
        '2024-03-05',
        '2024-03-05T08:00:00Z',
        '2024-03-05T08:00:00Z',
        '2024-03-05T17:30:00Z',
        '2024-03-06',
        Date.parse('2024-03-05T17:30:00Z'),
      ];
      const words = ['north', 'North', 'NORTH', ' North', 'North ', 'Nörth', 'north'];
      const amounts = [5, '5', 5.0, '05', 50, '5e0', 7];
      const flags = [true, 1, 'true', false, 0, 'false', null, 'yes', true, false];
      const data = Array.from({ length: 84 }, (_, i) => ({
        id: `e${i}`,
        when: whens[i % whens.length],
        word: words[i % words.length],
        amount: amounts[i % amounts.length],
        flag: flags[i % flags.length],
        n: 1,
      }));
      const grid = await mount(
        {
          columns: [
            {
              id: 'when',
              header: 'When',
              type: 'date',
              format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
            },
            { id: 'word', header: 'Word', collation: 'locale' },
            { id: 'amount', header: 'Amount', type: 'number' },
            { id: 'flag', header: 'Flag', type: 'boolean' },
            { id: 'n', header: 'N', type: 'number' },
          ],
          data,
          rowId: 'id',
        } as never,
        SIZE,
      );
      grid.charts = [
        count('w', 'when'),
        count('t', 'word'),
        count('a', 'amount'),
        count('f', 'flag'),
      ];
      await settled(grid);
      for (const id of ['w', 't', 'a', 'f']) {
        const before = await dataOf(grid, id);
        expect(before.series[0].values.reduce((sum, value) => sum + (value ?? 0), 0)).to.equal(84);
        for (let c = 0; c < before.categories.length; c++) {
          click(markOf(grid, id, 'n', c));
          await settled(grid);
          // The rows that are left are the rows of the bar, no more and no fewer.
          expect(grid.rowCount, `${id} ${before.categories[c]}`).to.equal(
            before.series[0].values[c],
          );
          expect(outlines(grid, id), `${id} ${before.categories[c]}`).to.deep.equal([`${c}-${c}`]);
          const now = await dataOf(grid, id);
          expect(now.series[0].values).to.deep.equal(before.series[0].values);
        }
        clearOf(grid, id).click();
        await settled(grid);
        expect(grid.rowCount).to.equal(84);
      }
      // What the categories were: three moments of 5 March and one of 6 March; six spellings;
      // 5 (in five spellings), 50 and 7.
      expect((await dataOf(grid, 'w')).categories.length).to.equal(4);
      expect((await dataOf(grid, 't')).categories.length).to.equal(6);
      expect((await dataOf(grid, 'a')).series[0].values).to.deep.equal([60, 12, 12]);
      // true, 1 and 'true'; false, 0 and 'false'; and what is neither.
      expect((await dataOf(grid, 'f')).categories.length).to.equal(3);
    });

    it('a filter written another way is read, and a click on its one category takes it away', async () => {
      const { grid, data } = await gridWith([
        { id: 'd', type: 'column', category: 'day', series: ['units'], filterByCategory: true },
      ]);
      const days = await dataOf(grid, 'd');
      // As the context menu or a saved view writes a day: the text of the date.
      grid.filters = { day: { kind: 'date', op: 'equals', value: '2024-01-04' } };
      await settled(grid);
      const at = days.categories.indexOf('Jan 4, 2024');
      expect(outlines(grid, 'd')).to.deep.equal([`${at}-${at}`]);
      expect(grid.rowCount).to.equal(data.filter((row) => row.day === '2024-01-04').length);
      click(markOf(grid, 'd', 'units', at));
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      // Of several categories in the filter, a click keeps the one.
      grid.filters = { day: { kind: 'date', op: 'before', value: '2024-01-08' } };
      await settled(grid);
      expect(outlines(grid, 'd').length).to.equal(1);
      expect(barText(grid, 'd')).to.equal('The grid is filtered to 3 of these categories.');
      click(markOf(grid, 'd', 'units', at));
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        day: { kind: 'date', op: 'equals', value: Date.parse('2024-01-04') },
      });
    });
  });

  describe('before the chart is computed again', () => {
    it('a second Enter at once, and a chart that does not follow the data, take the filter away', async () => {
      const { grid } = await gridWith([byRegion, { ...byRegion, id: 'still', live: false }]);
      const names = (await dataOf(grid, 'r')).categories;
      const plot = plotOf(grid, 'r');
      plot.focus();
      key(plot, 'ArrowRight');
      key(plot, 'Enter');
      // Nothing has been computed or drawn since: the same key is the way back.
      await grid.updateComplete;
      key(plot, 'Enter');
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect(live()).to.equal('Filter on Region cleared. 240 of 240 rows shown');
      // The frozen chart: a click filters, the next click on the same value takes it away, and
      // its drawing stays as it was.
      const drawn = marks(grid, 'still').length;
      click(markOf(grid, 'still', 'units', 2));
      await settled(grid);
      expect(grid.filters).to.deep.equal({
        region: { kind: 'text', op: 'equals', value: names[2], caseSensitive: true },
      });
      expect(marks(grid, 'still').length).to.equal(drawn);
      expect(outlines(grid, 'still')).to.deep.equal([]);
      expect(outlines(grid, 'r')).to.deep.equal(['2-2']);
      click(markOf(grid, 'still', 'units', 2));
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      expect(outlines(grid, 'r')).to.deep.equal([]);
    });
  });

  describe('where it does not apply, and hostile input', () => {
    it('charts that are not rows of the data by category filter nothing', async () => {
      const { grid } = await gridWith([
        {
          id: 'rows',
          type: 'column',
          category: 'region',
          series: ['units'],
          rows: { start: 0, end: 20 },
          filterByCategory: true,
        },
        {
          id: 'each',
          type: 'line',
          category: 'region',
          series: ['units'],
          aggregate: 'none',
          maxCategories: 12,
          filterByCategory: true,
        },
        { id: 'xy', type: 'scatter', category: 'units', series: ['cost'], filterByCategory: true },
      ]);
      for (const id of ['rows', 'each', 'xy']) {
        const plot = plotOf(grid, id);
        expect(plot.classList.contains('chart-crossing')).to.equal(false);
        click(marks(grid, id)[1]);
        plot.focus();
        key(plot, 'ArrowRight');
        key(plot, 'Enter');
      }
      await settled(grid);
      expect(grid.filters).to.deep.equal({});
      // The setting is kept as it was given.
      expect(grid.charts.map((chart) => chart.filterByCategory)).to.deep.equal([true, true, true]);
    });

    it('says once in the console why a chart cannot filter, and nothing where it can', async () => {
      const original = console.warn;
      const warned: string[] = [];
      console.warn = (...args: unknown[]) => {
        warned.push(args.map(String).join(' '));
      };
      const about = (id: string) => warned.filter((line) => line.includes(`chart "${id}"`));
      const on = { series: ['units'], filterByCategory: true as const };
      try {
        const { grid } = await gridWith([
          { id: 'w-rows', category: 'region', rows: { start: 0, end: 20 }, ...on },
          { id: 'w-each', type: 'line', category: 'region', aggregate: 'none', ...on },
          {
            id: 'w-xy',
            type: 'scatter',
            category: 'units',
            series: ['cost'],
            filterByCategory: true,
          },
          { id: 'w-none', ...on },
          { id: 'w-gone', category: 'nowhere', ...on },
          { id: 'w-fine', category: 'region', ...on },
          { id: 'w-off', category: 'region', rows: { start: 0, end: 20 }, series: ['units'] },
        ]);
        const said = (id: string) => about(id).filter((line) => line.includes('filterByCategory'));
        expect(said('w-rows')).to.deep.equal([
          '[ae-grid] chart "w-rows": filterByCategory was ignored: the chart reads a stretch of rows (rows), and a category there is not all of its rows',
        ]);
        expect(said('w-each')).to.deep.equal([
          '[ae-grid] chart "w-each": filterByCategory was ignored: with aggregate "none" a value is one row, not a category',
        ]);
        expect(said('w-xy')).to.deep.equal([
          '[ae-grid] chart "w-xy": filterByCategory was ignored: a scatter chart draws a point per row, not categories',
        ]);
        expect(said('w-none')).to.deep.equal([
          '[ae-grid] chart "w-none": filterByCategory was ignored: the chart has no category column',
        ]);
        expect(said('w-gone')).to.deep.equal([
          '[ae-grid] chart "w-gone": filterByCategory was ignored: the chart has no category column',
        ]);
        // A chart that can filter, and one that was not asked to, say nothing of it.
        expect(said('w-fine')).to.deep.equal([]);
        expect(said('w-off')).to.deep.equal([]);
        // Once: computing the charts again (a filter, an edit, another type) repeats nothing.
        const count = warned.filter((line) => line.includes('filterByCategory')).length;
        grid.filters = { units: { kind: 'number', op: 'gt', value: 3 } };
        await settled(grid);
        grid.updateChart('w-rows', { type: 'bar' });
        grid.updateChart('w-xy', { maxCategories: 50 });
        await settled(grid);
        expect(warned.filter((line) => line.includes('filterByCategory')).length).to.equal(count);
        // A chart that stops being able to filter says so then, with the reason of that time.
        grid.updateChart('w-fine', { type: 'scatter', category: 'units' });
        await settled(grid);
        expect(said('w-fine')).to.deep.equal([
          '[ae-grid] chart "w-fine": filterByCategory was ignored: a scatter chart draws a point per row, not categories',
        ]);
        // A chart of the pivot.
        grid.pivot = {
          rows: [{ column: 'product' }],
          values: [{ column: 'units', aggregate: 'sum' }],
        };
        grid.charts = [{ id: 'w-pivot', source: 'pivot', filterByCategory: true }];
        await settled(grid);
        await dataOf(grid, 'w-pivot');
        expect(said('w-pivot')).to.deep.equal([
          '[ae-grid] chart "w-pivot": filterByCategory was ignored: a chart of the pivot has no category column of the data to filter by',
        ]);
        // Charts of rows of the data while the pivot is on display: each one either filters
        // (it is drawn by category then, whatever its type) or has said once why it does not.
        const before = warned.length;
        grid.charts = [
          {
            id: 'p-xy',
            type: 'scatter',
            category: 'units',
            series: ['cost'],
            filterByCategory: true,
          },
          { id: 'p-each', type: 'line', category: 'region', aggregate: 'none', ...on },
          { id: 'p-rows', category: 'region', rows: { start: 0, end: 20 }, ...on },
          { id: 'p-fine', category: 'region', ...on },
        ];
        await settled(grid);
        for (const id of ['p-xy', 'p-each', 'p-rows', 'p-fine']) {
          await dataOf(grid, id);
          const crossing = plotOf(grid, id).classList.contains('chart-crossing');
          expect(said(id).length, id).to.equal(crossing ? 0 : 1);
        }
        expect(plotOf(grid, 'p-fine').classList.contains('chart-crossing')).to.equal(true);
        expect(plotOf(grid, 'p-rows').classList.contains('chart-crossing')).to.equal(false);
        expect(warned.length - before <= 3).to.equal(true);
      } finally {
        console.warn = original;
      }
    });

    it('says nothing of a chart that can filter while the grid has no rows or no columns yet', async () => {
      const original = console.warn;
      const warned: string[] = [];
      console.warn = (...args: unknown[]) => {
        warned.push(args.map(String).join(' '));
      };
      try {
        const chart = {
          id: 'w-early',
          category: 'region',
          series: ['units'],
          filterByCategory: true,
        };
        // The chart first, then the columns without rows, then the rows.
        const grid = await mount({ charts: [chart] } as never, SIZE);
        await settled(grid);
        grid.columns = columns as never;
        grid.data = [];
        await settled(grid);
        grid.data = sales(60) as never;
        await settled(grid);
        await dataOf(grid, 'w-early');
        expect(warned.filter((line) => line.includes('filterByCategory'))).to.deep.equal([]);
        expect(plotOf(grid, 'w-early').classList.contains('chart-crossing')).to.equal(true);
      } finally {
        console.warn = original;
      }
    });

    it('says the same of a chart over rows that a server supplies', async () => {
      const original = console.warn;
      const warned: string[] = [];
      console.warn = (...args: unknown[]) => {
        warned.push(args.map(String).join(' '));
      };
      try {
        const all = sales(300);
        const grid = await mount({ columns, rowId: 'id' } as never, SIZE);
        grid.addEventListener('ae-grid-rows-request', (event) => {
          const detail = (
            event as CustomEvent<{ requestId: number; startRow: number; endRow: number }>
          ).detail;
          grid.provideRows(detail.requestId, {
            rows: all.slice(detail.startRow, detail.endRow) as never,
            rowCount: all.length,
          });
        });
        grid.remote = { rowCount: all.length, blockSize: 100, debounce: 0 };
        await settled(grid);
        grid.charts = [
          { id: 'w-remote', category: 'region', series: ['units'], filterByCategory: true },
          {
            id: 'w-stretch',
            category: 'region',
            series: ['units'],
            rows: { start: 0, end: 20 },
            filterByCategory: true,
          },
        ];
        await dataOf(grid, 'w-remote');
        await dataOf(grid, 'w-stretch');
        await settled(grid);
        // One reason for a chart: of a stretch of rows it is the stretch.
        expect(warned.filter((line) => line.includes('filterByCategory'))).to.deep.equal([
          '[ae-grid] chart "w-remote": filterByCategory was ignored: the rows come from a server, and the chart reads only the loaded ones',
          '[ae-grid] chart "w-stretch": filterByCategory was ignored: the chart reads a stretch of rows (rows), and a category there is not all of its rows',
        ]);
        expect(plotOf(grid, 'w-remote').classList.contains('chart-crossing')).to.equal(false);
      } finally {
        console.warn = original;
      }
    });

    it('a setting that is no boolean is ignored with a warning; a column that is gone filters nothing', async () => {
      const original = console.warn;
      const warned: string[] = [];
      console.warn = (...args: unknown[]) => {
        warned.push(args.map(String).join(' '));
      };
      try {
        const { grid } = await gridWith([
          { ...byRegion, filterByCategory: 'yes' as never },
          { id: 'gone', category: 'nowhere', series: ['units'], filterByCategory: true },
        ]);
        expect(warned.some((line) => line.includes('filterByCategory'))).to.equal(true);
        expect(grid.charts[0]).to.deep.equal({ id: 'r', category: 'region', series: ['units'] });
        click(markOf(grid, 'r', 'units', 0));
        await settled(grid);
        expect(grid.filters).to.deep.equal({});
        expect(plotOf(grid, 'gone').classList.contains('chart-crossing')).to.equal(false);
        // The column leaves while the chart filters by it: the chart says it has no category
        // and the grid keeps what `filters` holds.
        grid.updateChart('r', { filterByCategory: true });
        await settled(grid);
        click(markOf(grid, 'r', 'units', 0));
        await settled(grid);
        expect(Object.keys(grid.filters)).to.deep.equal(['region']);
        grid.columns = columns.filter((column) => column.id !== 'region');
        await settled(grid);
        const kept = JSON.stringify(grid.filters);
        expect(plotOf(grid, 'r').classList.contains('chart-crossing')).to.equal(false);
        expect(barOf(grid, 'r').hidden).to.equal(true);
        click(marks(grid, 'r')[0]);
        await settled(grid);
        expect(JSON.stringify(grid.filters)).to.equal(kept);
      } finally {
        console.warn = original;
      }
    });
  });
});
