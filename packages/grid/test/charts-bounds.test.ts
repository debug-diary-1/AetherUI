import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridChart,
  AeGridChartData,
  AeGridChartRenderEventDetail,
} from '../src/index';
import { mouseMove } from './input';
import { mount, root } from './helpers';

// What a chart builds is bounded: a drawing of many values is a path per series with one
// stand-in element for the value that is looked at, and a long table is filled in slices.
// What a chart shows of a number is rounded like the column, or like an aggregate.

const SIZE = { width: 1000, height: 640 };
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await frame();
  await frame();
  await grid.whenIdle();
}

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const svgOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('svg.chart-svg') as SVGSVGElement;
const plotOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('.chart-plot') as HTMLElement;
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const tipOf = (grid: AeGrid, id: string) => {
  const tip = panel(grid, id).querySelector('.chart-tooltip') as HTMLElement;
  return tip.hidden ? '' : (tip.textContent ?? '');
};
const key = (target: Element, name: string) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
  );
/** The mark the keyboard is on, as assistive technology is given it. */
const activeMark = (grid: AeGrid, id: string) => {
  const ref = plotOf(grid, id).getAttribute('aria-activedescendant');
  return ref ? (root(grid).getElementById(ref) as Element | null) : null;
};

/** `count` rows named n0, n1, ... with `series` number columns of known values. */
function wide(count: number, series: number) {
  const columns: Array<Record<string, unknown>> = [{ id: 'name', header: 'Name' }];
  for (let s = 0; s < series; s++) {
    columns.push({ id: `v${s}`, header: `V${s}`, type: 'number' });
  }
  const data = [];
  for (let i = 0; i < count; i++) {
    const row: Record<string, unknown> = { name: `n${i}` };
    for (let s = 0; s < series; s++) row[`v${s}`] = 1 + ((i * 7 + s * 3) % 11);
    data.push(row);
  }
  return { columns, data, ids: columns.slice(1).map((col) => col.id as string) };
}
const valueAt = (i: number, s: number) => 1 + ((i * 7 + s * 3) % 11);

async function chartOf(
  props: Record<string, unknown>,
  chart: AeGridChart,
  size = SIZE,
): Promise<{ grid: AeGrid; data: AeGridChartData; renders: AeGridChartRenderEventDetail[] }> {
  const grid = await mount(props as never, size);
  const renders: AeGridChartRenderEventDetail[] = [];
  grid.addEventListener('ae-grid-chart-render', (event) =>
    renders.push((event as CustomEvent<AeGridChartRenderEventDetail>).detail),
  );
  grid.charts = [{ id: 'c', ...chart }];
  const data = (await grid.getChartData('c')) as AeGridChartData;
  await settled(grid);
  return { grid, data, renders };
}

describe('ae-grid charts: bounded work and rounded numbers', () => {
  describe('many values', () => {
    for (const type of ['column', 'bar', 'line', 'area'] as const) {
      it(`${type}: more values than a drawing holds elements for are a path per series, and every value can be reached`, async () => {
        const { columns, data, ids } = wide(300, 8);
        const { grid, renders } = await chartOf(
          { columns, data },
          { type, category: 'name', series: ids, maxCategories: 300 },
        );
        // 2,400 values are drawn and reported,
        expect(renders[renders.length - 1]).to.deep.include({ categories: 300, marks: 2400 });
        // as eight paths, not as 2,400 elements.
        expect(marks(grid, 'c').length).to.equal(0);
        const paths = [...svgOf(grid, 'c').querySelectorAll('path.chart-series')];
        expect(paths.map((path) => path.getAttribute('data-series'))).to.deep.equal(ids);
        expect(paths.every((path) => path.getAttribute('aria-hidden') === 'true')).to.equal(true);
        expect(svgOf(grid, 'c').querySelectorAll('*').length < 400).to.equal(true);
        // The keyboard walks the values: one element stands in for the value it is on.
        const plot = plotOf(grid, 'c');
        plot.focus();
        key(plot, 'ArrowRight');
        let at = activeMark(grid, 'c') as Element;
        expect(at.getAttribute('role')).to.equal('img');
        expect(at.getAttribute('aria-label')).to.equal(`n0, V0: ${valueAt(0, 0)}`);
        expect(at.getAttribute('data-value')).to.equal(String(valueAt(0, 0)));
        expect(tipOf(grid, 'c')).to.equal(`n0\nV0: ${valueAt(0, 0)}`);
        key(plot, 'End');
        at = activeMark(grid, 'c') as Element;
        expect(at.getAttribute('aria-label')).to.equal(`n299, V0: ${valueAt(299, 0)}`);
        expect(at.getAttribute('data-category')).to.equal('299');
        key(plot, 'ArrowDown');
        at = activeMark(grid, 'c') as Element;
        expect(at.getAttribute('aria-label')).to.equal(`n299, V1: ${valueAt(299, 1)}`);
        expect(at.getAttribute('data-series')).to.equal('v1');
        // There is one such element, and it is where its value is drawn.
        expect(marks(grid, 'c').length).to.equal(1);
        const box = at.getBoundingClientRect();
        const frameBox = svgOf(grid, 'c').getBoundingClientRect();
        expect(box.width >= 1 && box.height >= 1).to.equal(true);
        expect(box.right > frameBox.left + frameBox.width / 2).to.equal(true);
        key(plot, 'Escape');
        expect(activeMark(grid, 'c') === null).to.equal(true);
        expect(marks(grid, 'c').length).to.equal(0);
      });
    }

    it('scatter: thousands of points are a path per series; the pointer finds the point under it', async () => {
      const count = 1500;
      const columns = [
        { id: 'x', header: 'X', type: 'number' as const },
        { id: 'y', header: 'Y', type: 'number' as const },
      ];
      const data = [];
      for (let i = 0; i < count; i++) data.push({ x: i, y: (i * 37) % 101 });
      const { grid, renders } = await chartOf(
        { columns, data },
        { type: 'scatter', category: 'x', series: ['y'], maxCategories: 2000 },
      );
      expect(renders[renders.length - 1]).to.deep.include({ marks: 1500 });
      expect(marks(grid, 'c').length).to.equal(0);
      expect(svgOf(grid, 'c').querySelectorAll('path.chart-series').length).to.equal(1);
      const plot = plotOf(grid, 'c');
      plot.focus();
      key(plot, 'ArrowRight');
      key(plot, 'End');
      const at = activeMark(grid, 'c') as Element;
      expect(at.getAttribute('data-x')).to.equal('1499');
      expect(at.getAttribute('data-value')).to.equal(String((1499 * 37) % 101));
      expect(at.getAttribute('aria-label')).to.equal(`1499, Y: ${(1499 * 37) % 101}`);
      // The pointer on that point shows the same value.
      key(plot, 'Escape');
      plot.blur();
      key(plot, 'ArrowRight');
      const first = activeMark(grid, 'c') as Element;
      const box = first.getBoundingClientRect();
      key(plot, 'Escape');
      await mouseMove(box.left + box.width / 2, box.top + box.height / 2);
      await frame();
      expect(tipOf(grid, 'c')).to.equal('X: 0\nY: 0');
      await mouseMove(2, 2);
    });

    it('two hundred and fifty values keep their elements; more and the series are paths', async () => {
      const { columns, data, ids } = wide(126, 2);
      const { grid } = await chartOf(
        { columns, data: data.slice(0, 125) },
        { type: 'column', category: 'name', series: ids, maxCategories: 2000 },
      );
      expect(marks(grid, 'c').length).to.equal(250);
      expect(svgOf(grid, 'c').querySelectorAll('path.chart-series').length).to.equal(0);
      grid.data = data;
      await settled(grid);
      expect(marks(grid, 'c').length).to.equal(0);
      expect(svgOf(grid, 'c').querySelectorAll('path.chart-series').length).to.equal(2);
      // Patterns and the legend's swatches follow the paths.
      grid.updateChart('c', { patterns: true });
      await settled(grid);
      const fills = [...svgOf(grid, 'c').querySelectorAll('path.chart-series')].map(
        (path) => path.getAttribute('fill') ?? '',
      );
      expect(fills.every((fill) => fill.startsWith('url(#'))).to.equal(true);
      const swatches = [...panel(grid, 'c').querySelectorAll('.chart-legend-item svg > *')].map(
        (shape) => shape.getAttribute('fill') ?? '',
      );
      expect(swatches).to.deep.equal(fills);
    });
  });

  describe('a long table', () => {
    const tableOf = (grid: AeGrid) =>
      panel(grid, 'c').querySelector('table.chart-table') as HTMLElement;
    const rowsOf = (grid: AeGrid) => [...tableOf(grid).querySelectorAll('tbody tr')];
    const pager = (grid: AeGrid) =>
      panel(grid, 'c').querySelector('.chart-table-pages') as HTMLElement | null;
    const turnOf = (grid: AeGrid, name: string) =>
      pager(grid)?.querySelector(`button[data-turn="${name}"]`) as HTMLButtonElement;
    const rangeOf = (grid: AeGrid) => pager(grid)?.querySelector('.chart-table-range')?.textContent;

    it('shows a hundred rows at a time, tells its whole size, and pages with buttons', async () => {
      const { columns, data, ids } = wide(2000, 2);
      const { grid } = await chartOf(
        { columns, data, locale: 'en-US' },
        { type: 'line', category: 'name', series: ids, maxCategories: 2000, table: true },
      );
      const said: string[] = [];
      const table = tableOf(grid);
      expect(rowsOf(grid).length).to.equal(100);
      // The whole chart with its table is a bounded number of elements.
      expect(panel(grid, 'c').querySelectorAll('*').length < 700).to.equal(true);
      // Assistive technology is told how many rows the table has, and which these are.
      expect(table.getAttribute('aria-rowcount')).to.equal('2001');
      expect(table.querySelector('thead tr')?.getAttribute('aria-rowindex')).to.equal('1');
      expect(rowsOf(grid)[0].getAttribute('aria-rowindex')).to.equal('2');
      expect(rowsOf(grid)[99].getAttribute('aria-rowindex')).to.equal('101');
      expect(pager(grid)?.getAttribute('role')).to.equal('group');
      expect(pager(grid)?.getAttribute('aria-label')).to.equal('Rows of the table');
      expect(rangeOf(grid)).to.equal('Rows 1 to 100 of 2,000');
      expect(turnOf(grid, 'previous').getAttribute('aria-disabled')).to.equal('true');
      expect(turnOf(grid, 'next').hasAttribute('aria-disabled')).to.equal(false);
      expect(turnOf(grid, 'next').textContent).to.equal('Next rows');
      // The next rows: by keyboard, with the focus staying on the button.
      turnOf(grid, 'next').focus();
      turnOf(grid, 'next').click();
      expect(rangeOf(grid)).to.equal('Rows 101 to 200 of 2,000');
      expect(rowsOf(grid).length).to.equal(100);
      expect(rowsOf(grid)[0].querySelector('th')?.textContent).to.equal('n100');
      expect(rowsOf(grid)[0].getAttribute('aria-rowindex')).to.equal('102');
      expect(
        [...rowsOf(grid)[34].querySelectorAll('td')].map((cell) => cell.getAttribute('data-value')),
      ).to.deep.equal([String(valueAt(134, 0)), String(valueAt(134, 1))]);
      expect(root(grid).activeElement === turnOf(grid, 'next')).to.equal(true);
      said.push(document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '');
      // To the last page: eighteen more turns; one more does nothing.
      for (let turn = 0; turn < 18; turn++) turnOf(grid, 'next').click();
      expect(rangeOf(grid)).to.equal('Rows 1,901 to 2,000 of 2,000');
      expect(rowsOf(grid)[99].querySelector('th')?.textContent).to.equal('n1999');
      expect(turnOf(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
      expect(root(grid).activeElement === turnOf(grid, 'next')).to.equal(true);
      turnOf(grid, 'next').click();
      expect(rangeOf(grid)).to.equal('Rows 1,901 to 2,000 of 2,000');
      turnOf(grid, 'previous').focus();
      turnOf(grid, 'previous').click();
      expect(rangeOf(grid)).to.equal('Rows 1,801 to 1,900 of 2,000');
      expect(root(grid).activeElement === turnOf(grid, 'previous')).to.equal(true);
      // Another type, another size: the same numbers, the same table on the same page.
      const first = rowsOf(grid)[0];
      grid.updateChart('c', { type: 'area' });
      await settled(grid);
      grid.style.width = '700px';
      await settled(grid);
      expect(rowsOf(grid)[0] === first).to.equal(true);
      expect(rangeOf(grid)).to.equal('Rows 1,801 to 1,900 of 2,000');
      // Other numbers: a new table, from its first rows; few enough rows need no pages.
      grid.filters = { name: { kind: 'text', op: 'startsWith', value: 'n1' } };
      await settled(grid);
      expect(rangeOf(grid)).to.equal('Rows 1 to 100 of 1,111');
      expect(rowsOf(grid)[0].querySelector('th')?.textContent).to.equal('n1');
      grid.filters = { name: { kind: 'text', op: 'startsWith', value: 'n199' } };
      await settled(grid);
      expect(rowsOf(grid).length).to.equal(11);
      expect(pager(grid) === null).to.equal(true);
      expect(tableOf(grid).hasAttribute('aria-rowcount')).to.equal(false);
      // Closed, the table is gone.
      grid.updateChart('c', { table: false });
      await settled(grid);
      expect(panel(grid, 'c').querySelector('table.chart-table') === null).to.equal(true);
      expect(said[0]).to.equal('Rows 101 to 200 of 2,000');
    });

    it('holds a bounded number of cells, however many series and categories', async () => {
      const { columns, data, ids } = wide(100, 50);
      const { grid } = await chartOf(
        { columns, data, locale: 'en-US' },
        { type: 'column', category: 'name', series: ids, table: true },
      );
      // 5,000 values and a table of 5,100 cells: ten rows of fifty-one at a time, the fewest.
      expect(rowsOf(grid).length).to.equal(10);
      expect(tableOf(grid).querySelectorAll('th, td').length).to.equal(11 * 51);
      expect(rangeOf(grid)).to.equal('Rows 1 to 10 of 100');
      expect(svgOf(grid, 'c').querySelectorAll('*').length < 500).to.equal(true);
      expect(panel(grid, 'c').querySelectorAll('*').length < 1400).to.equal(true);
      for (let turn = 0; turn < 9; turn++) turnOf(grid, 'next').click();
      expect(rangeOf(grid)).to.equal('Rows 91 to 100 of 100');
      expect(rowsOf(grid).length).to.equal(10);
      expect(
        [...rowsOf(grid)[9].querySelectorAll('td')].map((cell) => cell.getAttribute('data-value')),
      ).to.deep.equal(ids.map((_, s) => String(valueAt(99, s))));
      // Four series: eighty rows of five cells. One series: a hundred categories are one page.
      grid.updateChart('c', { series: ['v0', 'v1', 'v2', 'v3'] });
      await settled(grid);
      expect(rowsOf(grid).length).to.equal(80);
      expect(rangeOf(grid)).to.equal('Rows 1 to 80 of 100');
      grid.updateChart('c', { series: ['v0'] });
      await settled(grid);
      expect(rowsOf(grid).length).to.equal(100);
      expect(pager(grid) === null).to.equal(true);
    });

    it('charts that change together are drawn one in a task', async () => {
      const { columns, data, ids } = wide(40, 3);
      const grid = await mount({ columns, data }, { width: 1000, height: 900 });
      const charts: AeGridChart[] = [];
      for (let k = 0; k < 8; k++) {
        charts.push({ id: `c${k}`, type: 'column', category: 'name', series: ids, table: true });
      }
      grid.charts = charts;
      await settled(grid);
      const typeOf = (k: number) => {
        const first = svgOf(grid, `c${k}`).querySelector('.chart-mark') as SVGGraphicsElement;
        const box = first.getBBox();
        return box.width > box.height ? 'bar' : 'column';
      };
      expect(charts.map((_, k) => typeOf(k)).filter((type) => type === 'bar').length).to.equal(0);
      const rendered: string[] = [];
      grid.addEventListener('ae-grid-chart-render', (event) =>
        rendered.push((event as CustomEvent<AeGridChartRenderEventDetail>).detail.chartId),
      );
      // A fresh task, then eight changes in one turn.
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (let k = 0; k < 8; k++) grid.updateChart(`c${k}`, { type: 'bar' });
      expect(rendered.length).to.equal(0);
      // However long this task goes on, one chart is drawn in it.
      for (let hop = 0; hop < 50; hop++) await Promise.resolve();
      expect(rendered).to.deep.equal(['c0']);
      expect(charts.map((_, k) => typeOf(k)).filter((type) => type === 'bar').length).to.equal(1);
      await grid.whenIdle();
      expect(rendered).to.deep.equal(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
      expect(charts.map((_, k) => typeOf(k)).filter((type) => type === 'bar').length).to.equal(8);
    });
  });

  describe('numbers as text', () => {
    const columns = [
      { id: 'name', header: 'Name' },
      { id: 'plain', header: 'Plain', type: 'number' as const },
      {
        id: 'one',
        header: 'One',
        type: 'number' as const,
        format: { kind: 'number' as const, maximumFractionDigits: 1 },
      },
      {
        id: 'money',
        header: 'Money',
        type: 'number' as const,
        format: { kind: 'currency' as const, currency: 'USD' },
      },
    ];
    const rows = [
      { name: 'a', plain: 1, one: 1, money: 1 },
      { name: 'a', plain: 2, one: 2, money: 2 },
      { name: 'a', plain: 2, one: 2, money: 2 },
      { name: 'b', plain: 0.1, one: 0.1, money: 0.1 },
      { name: 'b', plain: 0.2, one: 0.2, money: 0.2 },
      { name: 'c', plain: 0.00001234567, one: 7, money: 7 },
      { name: 'c', plain: 0.00001234568, one: 7, money: 7 },
      { name: 'd', plain: 123456.123456789, one: 5, money: 5 },
    ];
    const names = (grid: AeGrid, series: string) =>
      marks(grid, 'c')
        .filter((mark) => mark.getAttribute('data-series') === series)
        .map((mark) => mark.getAttribute('aria-label'));
    const cells = (grid: AeGrid) =>
      [...panel(grid, 'c').querySelectorAll('table.chart-table tbody tr')].map((row) =>
        [...row.querySelectorAll('td')].map((cell) => cell.textContent),
      );

    it('an average is rounded like an aggregate, or like its column, in names, tooltip, labels and table', async () => {
      const { grid, data } = await chartOf(
        { columns, data: rows, locale: 'en-US' },
        {
          type: 'column',
          category: 'name',
          series: ['plain', 'one', 'money'],
          aggregate: 'avg',
          table: true,
          labels: true,
        },
      );
      // The numbers themselves are exact.
      expect(data.series[0].values[0]).to.equal(5 / 3);
      expect(marks(grid, 'c')[0].getAttribute('data-value')).to.equal(String(5 / 3));
      // A column without a format: four places, four digits below one, integers as they are.
      expect(names(grid, 'plain')).to.deep.equal([
        'a, Plain (average): 1.6667',
        'b, Plain (average): 0.15',
        'c, Plain (average): 0.00001235',
        'd, Plain (average): 123456.1235',
      ]);
      // A column with a format: its format.
      expect(names(grid, 'one')).to.deep.equal([
        'a, One (average): 1.7',
        'b, One (average): 0.2',
        'c, One (average): 7',
        'd, One (average): 5',
      ]);
      expect(names(grid, 'money')).to.deep.equal([
        'a, Money (average): $1.67',
        'b, Money (average): $0.15',
        'c, Money (average): $7.00',
        'd, Money (average): $5.00',
      ]);
      expect(cells(grid)).to.deep.equal([
        ['1.6667', '1.7', '$1.67'],
        ['0.15', '0.2', '$0.15'],
        ['0.00001235', '7', '$7.00'],
        ['123456.1235', '5', '$5.00'],
      ]);
      const labels = [...svgOf(grid, 'c').querySelectorAll('.chart-value')].map(
        (label) => label.textContent,
      );
      expect(labels.slice(0, 4)).to.deep.equal(['1.6667', '0.15', '0.00001235', '123456.1235']);
      const plot = plotOf(grid, 'c');
      plot.focus();
      key(plot, 'ArrowRight');
      expect(tipOf(grid, 'c')).to.equal('a\nPlain (average): 1.6667');
      // No text of the chart holds a float written out.
      expect(
        [...svgOf(grid, 'c').querySelectorAll('text')].some((text) =>
          /[\d.]{13,}/.test(text.textContent ?? ''),
        ),
      ).to.equal(false);
      expect(
        marks(grid, 'c').some((mark) => /[\d.]{13,}/.test(mark.getAttribute('aria-label') ?? '')),
      ).to.equal(false);
    });

    it('a sum with the noise of binary fractions, a pie and another locale are rounded too', async () => {
      const { grid, data } = await chartOf(
        { columns, data: rows, locale: 'de' },
        { type: 'column', category: 'name', series: ['plain'], table: true },
      );
      expect(data.series[0].values[1]).to.equal(0.1 + 0.2);
      expect(names(grid, 'plain')).to.deep.equal([
        'a, Plain: 5',
        'b, Plain: 0,3',
        'c, Plain: 0,00002469',
        'd, Plain: 123456,1235',
      ]);
      expect(cells(grid)).to.deep.equal([['5'], ['0,3'], ['0,00002469'], ['123456,1235']]);
      grid.updateChart('c', { type: 'pie', aggregate: 'avg' });
      await settled(grid);
      const slices = marks(grid, 'c').map((mark) => mark.getAttribute('aria-label') ?? '');
      expect(slices[0].startsWith('a: 1,6667, ')).to.equal(true);
      expect(slices.some((name) => /[\d,]{13,}/.test(name))).to.equal(false);
      // One point per row shows the stored values as the cells do.
      grid.updateChart('c', { type: 'line', aggregate: 'none', category: '' });
      await settled(grid);
      expect(names(grid, 'plain')[7]).to.equal('8, Plain: 123456,1235');
      expect(names(grid, 'plain')[0]).to.equal('1, Plain: 1');
    });

    it('whole numbers and fractions of one column read alike, grouped or not as its cells are', async () => {
      const cols = [
        { id: 'name', header: 'Name' },
        { id: 'plain', header: 'Plain', type: 'number' as const },
        {
          id: 'grouped',
          header: 'Grouped',
          type: 'number' as const,
          format: { kind: 'number' as const, maximumFractionDigits: 2 },
        },
      ];
      const data = [
        { name: 'a', plain: 1234567, grouped: 1234567 },
        { name: 'b', plain: 1234567.5, grouped: 1234567.5 },
        { name: 'c', plain: -1234567.123456, grouped: -1234567.123456 },
      ];
      const { grid } = await chartOf(
        { columns: cols, data, locale: 'en-US' },
        { type: 'column', category: 'name', series: ['plain', 'grouped'], table: true },
      );
      // A column without a format shows its cells without grouping: so does its chart.
      expect(names(grid, 'plain')).to.deep.equal([
        'a, Plain: 1234567',
        'b, Plain: 1234567.5',
        'c, Plain: -1234567.1235',
      ]);
      expect(names(grid, 'grouped')).to.deep.equal([
        'a, Grouped: 1,234,567',
        'b, Grouped: 1,234,567.5',
        'c, Grouped: -1,234,567.12',
      ]);
      expect(cells(grid)).to.deep.equal([
        ['1234567', '1,234,567'],
        ['1234567.5', '1,234,567.5'],
        ['-1234567.1235', '-1,234,567.12'],
      ]);
    });

    it('a scatter point is named with the formats of both columns, not with the axis format', async () => {
      const cols = [
        { id: 'x', header: 'X', type: 'number' as const },
        {
          id: 'w',
          header: 'W',
          type: 'number' as const,
          format: { kind: 'number' as const, maximumFractionDigits: 1 },
        },
        { id: 'y', header: 'Y', type: 'number' as const },
      ];
      const data = [
        { x: 1499, w: 1499, y: 1 / 3 },
        { x: 2500.123456789, w: 2500.123456789, y: 2 },
        { x: 0.000123456789, w: 0.000123456789, y: 3 },
      ];
      const { grid } = await chartOf(
        { columns: cols, data, locale: 'en-US' },
        { type: 'scatter', category: 'x', series: ['y'] },
      );
      expect(names(grid, 'y')).to.deep.equal([
        '1499, Y: 0.3333',
        '2500.1235, Y: 2',
        '0.0001235, Y: 3',
      ]);
      const plot = plotOf(grid, 'c');
      plot.focus();
      key(plot, 'ArrowRight');
      expect(tipOf(grid, 'c')).to.equal('X: 1499\nY: 0.3333');
      // The axis keeps its short numbers.
      const ticks = [...svgOf(grid, 'c').querySelectorAll('text')].map((text) => text.textContent);
      expect(ticks).to.include('2.5K');
      grid.updateChart('c', { category: 'w' });
      await settled(grid);
      expect(names(grid, 'y')).to.deep.equal(['1,499, Y: 0.3333', '2,500.1, Y: 2', '0, Y: 3']);
    });

    it('a pivot of averages and the file of a chart are rounded like the panel', async () => {
      const { grid } = await chartOf(
        {
          columns,
          data: rows,
          locale: 'en-US',
          pivot: {
            rows: [{ column: 'name' }],
            values: [
              { column: 'plain', aggregate: 'avg' },
              { column: 'money', aggregate: 'avg' },
            ],
          },
        },
        { source: 'pivot', type: 'column', table: true, labels: true },
      );
      const data = (await grid.getChartData('c')) as AeGridChartData;
      expect(data.series.length).to.equal(2);
      expect(data.series[0].values[0]).to.equal(5 / 3);
      const [plainId, moneyId] = data.series.map((series) => series.id);
      const valueOf = (name: string | null) =>
        (name ?? '').slice((name ?? '').lastIndexOf(': ') + 2);
      expect(names(grid, plainId).map(valueOf)).to.deep.equal([
        '1.6667',
        '0.15',
        '0.00001235',
        '123456.1235',
      ]);
      expect(names(grid, moneyId).map(valueOf)).to.deep.equal(['$1.67', '$0.15', '$7.00', '$5.00']);
      expect(cells(grid)).to.deep.equal([
        ['1.6667', '$1.67'],
        ['0.15', '$0.15'],
        ['0.00001235', '$7.00'],
        ['123456.1235', '$5.00'],
      ]);
      // The file: the same labels as text, and no float written out.
      const file = await ((await grid.exportChart('c')) as Blob).text();
      const doc = new DOMParser().parseFromString(file, 'image/svg+xml');
      const texts = [...doc.querySelectorAll('text')].map((text) => text.textContent ?? '');
      expect(texts).to.include('1.6667');
      expect(texts).to.include('$1.67');
      expect(texts.some((text) => /[\d.]{13,}/.test(text))).to.equal(false);
    });
  });
});
