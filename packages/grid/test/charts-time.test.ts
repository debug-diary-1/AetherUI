import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart, AeGridChartData } from '../src/index';
import { clockOf, timeLabeller, timeTicks } from '../src/internal/chart-time';
import { mount, root } from './helpers';

// A time axis: the categories of a date column stand where their dates are, gaps included, and
// the axis is ticked by units of the calendar in the zone the dates are shown in.

const SIZE = { width: 1000, height: 640 };
const DAY = 86_400_000;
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
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const noteOf = (grid: AeGrid, id: string) =>
  (panel(grid, id).querySelector('.chart-note') as HTMLElement).textContent ?? '';
const axisOf = (grid: AeGrid, id: string) =>
  svgOf(grid, id).querySelector('.chart-axis-category') as SVGGElement;
const ticksOf = (grid: AeGrid, id: string) =>
  [...axisOf(grid, id).querySelectorAll('.chart-tick')].map((tick) => ({
    time: Number(tick.getAttribute('data-tick')),
    text: tick.querySelector('text')?.textContent ?? '',
    x: Number(tick.querySelector('line')?.getAttribute('x1')),
  }));
/** The middle of a mark along x, in the units of the drawing. */
const middle = (mark: SVGGraphicsElement): number => {
  const box = mark.getBBox();
  const matrix = mark.transform.baseVal.consolidate()?.matrix;
  return box.x + box.width / 2 + (matrix ? matrix.e : 0);
};

const utc = { kind: 'date' as const, dateStyle: 'medium' as const, timeZone: 'UTC' };
const columns = [
  { id: 'day', header: 'Day', type: 'date' as const, format: utc },
  { id: 'units', header: 'Units', type: 'number' as const },
  { id: 'cost', header: 'Cost', type: 'number' as const },
  { id: 'name', header: 'Name' },
];
/** Days of 2024 with gaps: the 1st, 2nd, 3rd, then the 10th, then the 31st of January. */
const GAPPED = ['2024-01-03', '2024-01-01', '2024-01-31', '2024-01-02', '2024-01-10'];
const rowsOf = (days: readonly string[]) =>
  days.map((day, i) => ({ day, units: 10 + i, cost: 3 * i + 1, name: `n${i}` }));

async function chartOf(
  props: Record<string, unknown>,
  chart: AeGridChart,
  size = SIZE,
): Promise<{ grid: AeGrid; data: AeGridChartData }> {
  const grid = await mount(props as never, size);
  grid.charts = [{ id: 'c', ...chart }];
  const data = (await grid.getChartData('c')) as AeGridChartData;
  await settled(grid);
  return { grid, data };
}

describe('ae-grid charts: the time axis', () => {
  describe('ticks', () => {
    const UTC = clockOf('UTC');
    const iso = (time: number) => new Date(time).toISOString();

    it('stand on boundaries of the calendar, in the unit the span calls for', () => {
      const at = (text: string) => Date.parse(text);
      const cases: Array<[string, string, number, string, number, string[]]> = [
        // from, to, wanted, unit, step, the ticks
        [
          '2024-01-01T00:00:00Z',
          '2024-01-01T00:00:50Z',
          6,
          'second',
          15,
          ['00:00:00', '00:00:15', '00:00:30', '00:00:45'].map((t) => `2024-01-01T${t}.000Z`),
        ],
        [
          '2024-01-01T08:10:00Z',
          '2024-01-01T11:50:00Z',
          6,
          'hour',
          1,
          ['09', '10', '11'].map((h) => `2024-01-01T${h}:00:00.000Z`),
        ],
        [
          '2024-01-01T00:00:00Z',
          '2024-01-31T00:00:00Z',
          6,
          'week',
          1,
          ['01', '08', '15', '22', '29'].map((d) => `2024-01-${d}T00:00:00.000Z`),
        ],
        [
          '2024-01-15T00:00:00Z',
          '2024-07-20T00:00:00Z',
          8,
          'month',
          1,
          ['02', '03', '04', '05', '06', '07'].map((m) => `2024-${m}-01T00:00:00.000Z`),
        ],
        [
          '2019-03-01T00:00:00Z',
          '2024-07-20T00:00:00Z',
          4,
          'year',
          2,
          ['2020', '2022', '2024'].map((y) => `${y}-01-01T00:00:00.000Z`),
        ],
        [
          '2023-11-20T00:00:00Z',
          '2025-02-10T00:00:00Z',
          6,
          'month',
          3,
          ['2024-01', '2024-04', '2024-07', '2024-10', '2025-01'].map(
            (m) => `${m}-01T00:00:00.000Z`,
          ),
        ],
      ];
      for (const [from, to, wanted, unit, step, expected] of cases) {
        const axis = timeTicks(at(from), at(to), wanted, UTC);
        expect([axis.unit, axis.step], `${from} to ${to}`).to.deep.equal([unit, step]);
        expect(axis.ticks.map(iso), `${from} to ${to}`).to.deep.equal(expected);
      }
    });

    it('follow the clock of the zone, also across a change of the clock', () => {
      const berlin = clockOf('Europe/Berlin');
      // Midnights in Berlin around the end of summer time (27 October 2024).
      const axis = timeTicks(
        Date.parse('2024-10-25T12:00:00Z'),
        Date.parse('2024-10-29T12:00:00Z'),
        6,
        berlin,
      );
      expect(axis.unit).to.equal('day');
      expect(axis.ticks.map(iso)).to.deep.equal([
        '2024-10-25T22:00:00.000Z',
        '2024-10-26T22:00:00.000Z',
        '2024-10-27T23:00:00.000Z',
        '2024-10-28T23:00:00.000Z',
      ]);
      // A zone that is three quarters of an hour off: its full hours.
      const nepal = timeTicks(
        Date.parse('2024-01-01T00:00:00Z'),
        Date.parse('2024-01-01T03:00:00Z'),
        4,
        clockOf('Asia/Kathmandu'),
      );
      expect(nepal.ticks.map(iso)).to.deep.equal([
        '2024-01-01T00:15:00.000Z',
        '2024-01-01T01:15:00.000Z',
        '2024-01-01T02:15:00.000Z',
      ]);
      // A zone nobody knows is the zone of the machine, never an error.
      const unknown = clockOf('Not/A_Zone');
      expect(unknown.zone).to.equal(undefined);
      expect(timeTicks(0, 3 * DAY, 4, unknown).ticks.length >= 1).to.equal(true);
    });

    it('are named in the locale, with as much of the date as the step tells apart', () => {
      const span = 200 * DAY;
      expect(
        timeLabeller('en-US', UTC, 'month', span)(Date.parse('2024-03-01T00:00:00Z')),
      ).to.equal('Mar 2024');
      expect(timeLabeller('de', UTC, 'month', span)(Date.parse('2024-03-01T00:00:00Z'))).to.equal(
        'März 2024',
      );
      expect(
        timeLabeller('en-US', UTC, 'day', 20 * DAY)(Date.parse('2024-03-05T00:00:00Z')),
      ).to.equal('Mar 5');
      expect(
        timeLabeller('en-US', UTC, 'day', 400 * DAY)(Date.parse('2024-03-05T00:00:00Z')),
      ).to.equal('Mar 5, 2024');
      expect(
        timeLabeller('en-US', UTC, 'year', 4000 * DAY)(Date.parse('2024-01-01T00:00:00Z')),
      ).to.equal('2024');
      expect(
        timeLabeller('en-GB', UTC, 'hour', 5 * 3_600_000)(Date.parse('2024-03-05T14:00:00Z')),
      ).to.equal('14:00');
      expect(
        timeLabeller(
          'en-US',
          clockOf('America/New_York'),
          'hour',
          5 * 3_600_000,
        )(Date.parse('2024-03-05T14:00:00Z')),
      ).to.equal('9:00 AM');
      // A locale nobody knows is the default one, never an error.
      expect(timeLabeller('not a locale', UTC, 'year', span)(0)).to.equal('1970');
    });

    it('are bounded for any two numbers', () => {
      const hostile: Array<[number, number]> = [
        [NaN, 5],
        [0, Infinity],
        [-Infinity, Infinity],
        [9e15, 8.64e15],
        [-8.64e15, 8.64e15],
        [8.64e15, 8.64e15],
        [0, 0],
        [5, 1],
        [0, 1],
        [-62135596800000, 253402300799000],
      ];
      for (const [low, high] of hostile) {
        for (const wanted of [-5, 0, 2, 7, 1e9, NaN]) {
          const axis = timeTicks(low, high, wanted, UTC);
          expect(axis.ticks.length <= 24, `${low} ${high} ${wanted}`).to.equal(true);
          expect(
            axis.ticks.every(
              (tick, at) => tick >= low && tick <= high && (at === 0 || tick > axis.ticks[at - 1]),
            ),
            `${low} ${high} ${wanted}`,
          ).to.equal(true);
        }
      }
      expect(timeTicks(NaN, 5, 4, UTC).ticks).to.deep.equal([]);
      expect(timeTicks(0, 0, 4, UTC).ticks).to.deep.equal([0]);
      // The whole of what a date can be: ticks of thousands of years.
      const all = timeTicks(-8.64e15, 8.64e15, 6, UTC);
      expect(all.unit).to.equal('year');
      expect(all.ticks.length >= 2 && all.ticks.length <= 24).to.equal(true);
    });
  });

  describe('a line over dates', () => {
    it('places every point at its date, keeps the gaps, and orders by time', async () => {
      const { grid, data } = await chartOf(
        { columns, data: rowsOf(GAPPED), locale: 'en-US' },
        { type: 'line', category: 'day', series: ['units'], axis: 'time' },
      );
      // In the order of time, whatever the order of the rows.
      expect(data.categories).to.deep.equal([
        'Jan 1, 2024',
        'Jan 2, 2024',
        'Jan 3, 2024',
        'Jan 10, 2024',
        'Jan 31, 2024',
      ]);
      expect(data.times).to.deep.equal(
        ['01', '02', '03', '10', '31'].map((d) => Date.parse(`2024-01-${d}`)),
      );
      expect(data.series[0].values).to.deep.equal([11, 13, 10, 14, 12]);
      const points = marks(grid, 'c');
      expect(points.map((mark) => mark.getAttribute('data-x'))).to.deep.equal(
        (data.times as number[]).map(String),
      );
      expect(points.map((mark) => mark.getAttribute('data-value'))).to.deep.equal([
        '11',
        '13',
        '10',
        '14',
        '12',
      ]);
      // The distance between two points is the time between them: one day is a thirtieth of the
      // way from the first to the last.
      const xs = points.map(middle);
      const whole = xs[4] - xs[0];
      expect(whole > 300).to.equal(true);
      const share = (at: number) => (xs[at] - xs[0]) / whole;
      expect(Math.abs(share(1) - 1 / 30) < 0.002).to.equal(true);
      expect(Math.abs(share(2) - 2 / 30) < 0.002).to.equal(true);
      expect(Math.abs(share(3) - 9 / 30) < 0.002).to.equal(true);
      // The axis: weeks, on Mondays, named in the locale, each where its date is.
      const axis = axisOf(grid, 'c');
      expect(axis.getAttribute('data-axis')).to.equal('time');
      expect([axis.getAttribute('data-unit'), axis.getAttribute('data-step')]).to.deep.equal([
        'week',
        '1',
      ]);
      const ticks = ticksOf(grid, 'c');
      expect(ticks.map((tick) => tick.text)).to.deep.equal([
        'Jan 1',
        'Jan 8',
        'Jan 15',
        'Jan 22',
        'Jan 29',
      ]);
      expect(ticks.map((tick) => tick.time)).to.deep.equal(
        ['01', '08', '15', '22', '29'].map((d) => Date.parse(`2024-01-${d}`)),
      );
      for (const tick of ticks) {
        const expected = xs[0] + (whole * (tick.time - Date.parse('2024-01-01'))) / (30 * DAY);
        expect(Math.abs(tick.x - expected) < 0.6, tick.text).to.equal(true);
      }
      // Without the setting the same chart stands side by side, in the order of the rows.
      grid.updateChart('c', { axis: null });
      const flat = (await grid.getChartData('c')) as AeGridChartData;
      await settled(grid);
      expect(flat.times).to.equal(undefined);
      expect(flat.categories[0]).to.equal('Jan 3, 2024');
      const even = marks(grid, 'c').map(middle);
      expect(Math.abs(even[1] - even[0] - (even[4] - even[3])) < 0.6).to.equal(true);
      expect(axisOf(grid, 'c').hasAttribute('data-axis')).to.equal(false);
      expect(grid.charts[0].axis).to.equal(undefined);
    });

    it('is read back, saved in the view, and set in the settings form', async () => {
      const { grid } = await chartOf(
        { columns, data: rowsOf(GAPPED), locale: 'en-US' },
        { type: 'line', category: 'day', series: ['units'], axis: 'time' },
      );
      expect(grid.charts).to.deep.equal([
        { id: 'c', type: 'line', category: 'day', series: ['units'], axis: 'time' },
      ]);
      expect(grid.view.charts).to.deep.equal(grid.charts);
      // The default is not written, and a value nobody knows is the default with a warning.
      const warned: string[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => warned.push(args.map(String).join(' '));
      try {
        grid.updateChart('c', { axis: 'logarithmic' as never });
        expect(grid.charts[0].axis).to.equal(undefined);
        expect(
          warned.some((text) => text.includes('axis') && text.includes('category, time')),
        ).to.equal(true);
        grid.updateChart('c', { axis: 'category' });
        expect(grid.charts[0].axis).to.equal(undefined);
      } finally {
        console.warn = original;
      }
      await settled(grid);
      // The settings form has it as a checkbox.
      (
        [...panel(grid, 'c').querySelectorAll<HTMLButtonElement>('.chart-tools button')].find(
          (button) => button.textContent === 'Settings',
        ) as HTMLButtonElement
      ).click();
      await settled(grid);
      const box = panel(grid, 'c').querySelector('input[data-k="axis"]') as HTMLInputElement;
      expect(box.closest('label')?.textContent).to.equal('Dates on a time axis');
      expect(box.checked).to.equal(false);
      box.click();
      await settled(grid);
      expect(grid.charts[0].axis).to.equal('time');
      expect(axisOf(grid, 'c').getAttribute('data-axis')).to.equal('time');
      const again = panel(grid, 'c').querySelector('input[data-k="axis"]') as HTMLInputElement;
      expect(again.checked).to.equal(true);
    });

    it('follows filter, sort and edits, and aggregates the rows of a date', async () => {
      const days = [
        '2024-03-01',
        '2024-03-01',
        '2024-03-04',
        '2024-03-02',
        '2024-03-04',
        '2024-03-09',
      ];
      const data = days.map((day, i) => ({ id: i, day, units: i + 1, cost: 1, name: `n${i % 2}` }));
      const { grid } = await chartOf(
        {
          columns: columns.map((col) => ({ ...col, editable: true })),
          data,
          rowId: 'id',
          locale: 'en-US',
        },
        { type: 'line', category: 'day', series: ['units'], axis: 'time' },
      );
      const read = async () => {
        const now = (await grid.getChartData('c')) as AeGridChartData;
        await settled(grid);
        return {
          days: (now.times as number[]).map((time) => new Date(time).toISOString().slice(8, 10)),
          values: now.series[0].values,
          drawn: marks(grid, 'c').map((mark) => Number(mark.getAttribute('data-value'))),
        };
      };
      expect(await read()).to.deep.equal({
        days: ['01', '02', '04', '09'],
        values: [3, 4, 8, 6],
        drawn: [3, 4, 8, 6],
      });
      grid.filters = { name: { kind: 'text', op: 'equals', value: 'n0' } };
      expect(await read()).to.deep.equal({
        days: ['01', '04'],
        values: [1, 8],
        drawn: [1, 8],
      });
      grid.filters = {};
      // Sorting the rows does not move a point: the axis is time.
      grid.sort = [{ column: 'units', direction: 'desc' }];
      expect((await read()).days).to.deep.equal(['01', '02', '04', '09']);
      // An edit of a value and an edit of a date both arrive.
      const done = grid.applyEdits([
        { rowId: 5, columnId: 'units', value: 60 },
        { rowId: 3, columnId: 'day', value: '2024-03-20' },
      ]);
      expect(done.applied).to.equal(2);
      expect(await read()).to.deep.equal({
        days: ['01', '04', '09', '20'],
        values: [3, 8, 60, 4],
        drawn: [3, 8, 60, 4],
      });
    });
  });

  describe('other types', () => {
    it('columns stand at their dates, as wide as the nearest two allow, inside the axis', async () => {
      const { grid, data } = await chartOf(
        { columns, data: rowsOf(GAPPED), locale: 'en-US' },
        { type: 'column', category: 'day', series: ['units', 'cost'], axis: 'time' },
      );
      const times = data.times as number[];
      const units = marks(grid, 'c').filter((mark) => mark.getAttribute('data-series') === 'units');
      const cost = marks(grid, 'c').filter((mark) => mark.getAttribute('data-series') === 'cost');
      expect(units.length).to.equal(5);
      // The middle of each pair of columns is at its date.
      const mid = units.map(
        (mark, at) => (mark.getBBox().x + cost[at].getBBox().x + cost[at].getBBox().width) / 2,
      );
      const perDay = (mid[4] - mid[0]) / 30;
      for (let at = 0; at < 5; at++) {
        const expected = mid[0] + (perDay * (times[at] - times[0])) / DAY;
        expect(Math.abs(mid[at] - expected) < 0.6, `column ${at}`).to.equal(true);
      }
      // A pair is narrower than a day, and neighbours a day apart do not touch.
      const pair = cost[0].getBBox().x + cost[0].getBBox().width - units[0].getBBox().x;
      expect(pair <= perDay * 0.8 + 0.5 && pair >= 2).to.equal(true);
      expect(units[1].getBBox().x > cost[0].getBBox().x + cost[0].getBBox().width).to.equal(true);
      // The first and the last column are inside the plot.
      const frameBox = svgOf(grid, 'c').viewBox.baseVal;
      expect(units[0].getBBox().x > 0).to.equal(true);
      expect(cost[4].getBBox().x + cost[4].getBBox().width < frameBox.width).to.equal(true);
      // Stacked, and as an area: the same places.
      grid.updateChart('c', { stack: 'stacked' });
      await settled(grid);
      const stackedUnits = marks(grid, 'c').filter(
        (mark) => mark.getAttribute('data-series') === 'units',
      );
      // (The value axis is wider now, so the plot is narrower: the shares of time are the same.)
      const at = stackedUnits.map((mark) => mark.getBBox().x + mark.getBBox().width / 2);
      expect(
        Math.abs((at[3] - at[0]) / (at[4] - at[0]) - (mid[3] - mid[0]) / (mid[4] - mid[0])),
      ).to.be.lessThan(0.003);
      grid.updateChart('c', { type: 'area' });
      await settled(grid);
      expect(axisOf(grid, 'c').getAttribute('data-axis')).to.equal('time');
      expect(
        marks(grid, 'c')
          .map((mark) => mark.getAttribute('data-x'))
          .slice(0, 5),
      ).to.deep.equal(times.map(String));
    });

    it('a scatter chart over a date column is ticked by the calendar without being asked', async () => {
      const days = ['2023-11-20', '2024-02-10', '2024-06-01', '2025-02-10'];
      const { grid } = await chartOf(
        { columns, data: rowsOf(days), locale: 'en-US' },
        { type: 'scatter', category: 'day', series: ['units'] },
      );
      const ticks = ticksOf(grid, 'c');
      expect(ticks.map((tick) => tick.text)).to.deep.equal([
        'Jan 2024',
        'Apr 2024',
        'Jul 2024',
        'Oct 2024',
        'Jan 2025',
      ]);
      // The axis runs from the first to the last date; a tick is where its date is.
      const xs = marks(grid, 'c').map(middle);
      const first = Date.parse(days[0]);
      const last = Date.parse(days[3]);
      for (const tick of ticks) {
        const expected = xs[0] + ((xs[3] - xs[0]) * (tick.time - first)) / (last - first);
        expect(Math.abs(tick.x - expected) < 0.6, tick.text).to.equal(true);
      }
      // A point is named with the column's own format.
      expect(marks(grid, 'c')[0].getAttribute('aria-label')).to.equal('Nov 20, 2023, Units: 10');
      // Numbers on x keep their number axis.
      grid.updateChart('c', { category: 'cost' });
      await settled(grid);
      expect(ticksOf(grid, 'c').every((tick) => /^\d/.test(tick.text))).to.equal(true);
    });

    it('bars, pies and columns that are not dates keep their categories', async () => {
      const { grid, data } = await chartOf(
        { columns, data: rowsOf(GAPPED), locale: 'en-US' },
        { type: 'bar', category: 'day', series: ['units'], axis: 'time' },
      );
      // A horizontal bar chart has no time axis: categories in the order of the rows, no note.
      expect(data.times).to.equal(undefined);
      expect(data.categories[0]).to.equal('Jan 3, 2024');
      expect(noteOf(grid, 'c')).to.equal('');
      grid.updateChart('c', { type: 'pie' });
      await settled(grid);
      expect(((await grid.getChartData('c')) as AeGridChartData).times).to.equal(undefined);
      expect(noteOf(grid, 'c')).to.equal('');
      // A line over a column that holds no dates says why it is not on a time axis.
      grid.updateChart('c', { type: 'line', category: 'name' });
      const named = (await grid.getChartData('c')) as AeGridChartData;
      await settled(grid);
      expect(named.times).to.equal(undefined);
      expect(named.categories).to.deep.equal(['n0', 'n1', 'n2', 'n3', 'n4']);
      expect(noteOf(grid, 'c')).to.equal(
        'A time axis needs a date column; the categories are shown side by side',
      );
      expect(axisOf(grid, 'c').hasAttribute('data-axis')).to.equal(false);
    });
  });

  describe('dates that are hard to place', () => {
    it('leaves out what is no date and says how many; one date stands in the middle', async () => {
      const days = ['2024-05-01', '', 'not a date', '2024-05-03', null, '2024-05-02'];
      const data = days.map((day, i) => ({ day, units: i + 1, cost: 1, name: `n${i}` }));
      const { grid, data: read } = await chartOf(
        { columns, data, locale: 'en-US' },
        { type: 'line', category: 'day', series: ['units'], axis: 'time' },
      );
      expect((read.times as number[]).map((time) => new Date(time).getUTCDate())).to.deep.equal([
        1, 2, 3,
      ]);
      expect(read.series[0].values).to.deep.equal([1, 6, 4]);
      // Rows without a date, and rows whose date cannot be read, are one category.
      expect(noteOf(grid, 'c')).to.equal('1 category has no date and is left out');
      expect(marks(grid, 'c').length).to.equal(3);
      // A single date: one point in the middle of the plot, one tick that names it.
      grid.data = [{ day: '2024-05-01', units: 4, cost: 1, name: 'a' }];
      const one = (await grid.getChartData('c')) as AeGridChartData;
      await settled(grid);
      expect(one.times).to.deep.equal([Date.parse('2024-05-01')]);
      const box = svgOf(grid, 'c').viewBox.baseVal;
      const x = middle(marks(grid, 'c')[0]);
      expect(x > box.width * 0.3 && x < box.width * 0.75).to.equal(true);
      expect(ticksOf(grid, 'c').length).to.equal(1);
      // No date at all: nothing to draw, said in the chart.
      grid.data = [{ day: 'x', units: 4, cost: 1, name: 'a' }];
      await grid.getChartData('c');
      await settled(grid);
      expect(marks(grid, 'c').length).to.equal(0);
      expect(svgOf(grid, 'c').querySelector('.chart-empty')?.textContent).to.equal(
        'No rows to chart',
      );
    });

    it('spans of seconds and of thousands of years are ticked, right to left too', async () => {
      const seconds = [0, 20, 45, 59].map((s) => ({
        day: Date.parse('2024-01-01T10:00:00Z') + s * 1000,
        units: s,
        cost: 1,
        name: 'a',
      }));
      const { grid } = await chartOf(
        { columns, data: seconds, locale: 'en-GB' },
        { type: 'line', category: 'day', series: ['units'], axis: 'time' },
      );
      expect(axisOf(grid, 'c').getAttribute('data-unit')).to.equal('second');
      expect(ticksOf(grid, 'c').map((tick) => tick.text)[0]).to.equal('10:00:00');
      const far = [-60_000_000_000_000, -1, 0, 8_000_000_000_000_000, 9e15, Infinity].map(
        (day, i) => ({ day, units: i, cost: 1, name: 'a' }),
      );
      grid.data = far;
      const read = (await grid.getChartData('c')) as AeGridChartData;
      await settled(grid);
      expect(read.times).to.deep.equal([-60_000_000_000_000, -1, 0, 8_000_000_000_000_000]);
      expect(noteOf(grid, 'c')).to.equal('2 categories have no date and are left out');
      expect(axisOf(grid, 'c').getAttribute('data-unit')).to.equal('year');
      const ticks = ticksOf(grid, 'c');
      expect(ticks.length >= 2 && ticks.length <= 24).to.equal(true);
      // Right to left the axis is mirrored: later is further left.
      grid.dir = 'rtl';
      grid.data = rowsOf(GAPPED);
      await grid.getChartData('c');
      await settled(grid);
      const xs = marks(grid, 'c').map(middle);
      expect(xs.every((x, at) => at === 0 || x < xs[at - 1])).to.equal(true);
      const mirrored = ticksOf(grid, 'c');
      expect(mirrored.every((tick, at) => at === 0 || tick.x < mirrored[at - 1].x)).to.equal(true);
    });

    it('two thousand dates are a path per series on the time axis; the keyboard walks them in time', async () => {
      const data = Array.from({ length: 2000 }, (_, i) => ({
        day: Date.parse('2020-01-01') + ((i * 7919) % 2000) * DAY,
        units: i,
        cost: 1,
        name: 'a',
      }));
      const { grid, data: read } = await chartOf(
        { columns, data, locale: 'en-US' },
        { type: 'column', category: 'day', series: ['units'], axis: 'time', maxCategories: 2000 },
      );
      const times = read.times as number[];
      expect(times.length).to.equal(2000);
      expect(times.every((time, at) => at === 0 || time > times[at - 1])).to.equal(true);
      expect(marks(grid, 'c').length).to.equal(0);
      expect(svgOf(grid, 'c').querySelectorAll('path.chart-series').length).to.equal(1);
      const plot = panel(grid, 'c').querySelector('.chart-plot') as HTMLElement;
      const key = (name: string) =>
        plot.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
        );
      plot.focus();
      key('ArrowRight');
      const at = () =>
        root(grid).getElementById(plot.getAttribute('aria-activedescendant') ?? '') as Element;
      expect(at().getAttribute('data-x')).to.equal(String(times[0]));
      expect(at().getAttribute('aria-label')?.startsWith('Jan 1, 2020, Units: ')).to.equal(true);
      key('End');
      expect(at().getAttribute('data-x')).to.equal(String(times[1999]));
      expect(axisOf(grid, 'c').getAttribute('data-unit')).to.equal('year');
    });
  });
});
