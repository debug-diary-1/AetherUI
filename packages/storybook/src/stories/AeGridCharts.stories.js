import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import '@aetherui-kit/grid/define';
import {
  button,
  focusedElement,
  gridIn,
  gridOf,
  nextEvent,
  part,
  setStatus,
  statusOf,
  statusStyle,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import {
  createSales,
  dayColumns,
  dayRows,
  dayTimes,
  salesColumns,
  serviceColumns,
  serviceRows,
  sumBy,
} from './grid-more-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Charts',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
More about the charts and sparklines of \`<ae-grid>\` (package \`@aetherui-kit/grid\`). The basics (\`charts\` as data, the seven types, a chart from the selected cells) are under **Components / Grid More**.

- **A time axis:** \`axis: 'time'\` places the categories of a date column where their dates are, so a gap in the dates is a gap in the drawing.
- **Filtering the grid from a chart:** with \`filterByCategory\` a click on a value, or Enter or Space on the point the keyboard is on, filters the grid to that category. The other charts follow.
- **Sparkline points with an x:** a cell that holds pairs \`[x, y]\` or objects, drawn side by side, on a number axis or on a time axis.

Everything here is plain data. The [package README](${README}#charts) is the full reference.
`,
      },
    },
  },
};

const chartHeight = '--ae-grid-height: 560px;';
const chartOf = (grid, id) =>
  grid.shadowRoot.querySelector(`[part~="chart"][data-chart-id="${id}"]`);
const marksOf = (grid, id) => [...chartOf(grid, id).querySelectorAll('[part~="chart-mark"]')];
const rendered = (grid) => nextEvent(grid, 'ae-grid-chart-render');
const middleOf = (element) => {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
};
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

// ── A time axis ──────────────────────────────────────────────────────────────

const dayChart = [{ id: 'days', type: 'line', category: 'day', series: ['orders'], axis: 'time' }];
const sayAxis = (event) => {
  const grid = event.currentTarget;
  const { type, categories } = event.detail;
  const time = grid.charts[0]?.axis === 'time';
  setStatus(
    grid,
    `Drawn: ${type}, ${categories} ${time ? 'dates on a time axis' : 'categories side by side'}`,
  );
};

export const TimeAxis = {
  name: 'A time axis',
  parameters: {
    docs: {
      description: {
        story:
          'With `axis: \'time\'` the categories of a `date` column stand where their dates are: three days in a row are close together, and a gap of three weeks is three weeks wide. The rows of one date are still one category (the first day here has two rows, drawn as their sum). It works for `line`, `area` and `column`; the order is the order of time whatever `order` says. Ticks lie on boundaries of the calendar, in the time zone the column shows its dates in (`format.timeZone`, here UTC). A row without a date is left out and counted in a note. Every mark carries its moment as `data-x`, the axis is `data-axis="time"`, and `getChartData()` returns `times`. Without the key the same categories stand side by side, evenly spaced.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).updateChart('days', { axis: 'time' })}
        >
          On a time axis
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).updateChart('days', { axis: null })}
        >
          Side by side
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).updateChart('days', { type: 'column' })}
        >
          Columns
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).updateChart('days', { type: 'line' })}
        >
          Line
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders by day"
        style=${chartHeight}
        locale="en-US"
        row-id="id"
        .columns=${dayColumns}
        .data=${dayRows}
        .charts=${dayChart}
        @ae-grid-chart-render=${sayAxis}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Drawing…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const axis = () => chartOf(grid, 'days').querySelector('[data-axis="time"]');
    const first = dayTimes[0];
    const span = dayTimes.at(-1) - first;
    // Where each mark stands between the first and the last one, from 0 to 1.
    const places = () => {
      const middles = marksOf(grid, 'days').map(middleOf);
      return middles.map((x) => (x - middles[0]) / (middles.at(-1) - middles[0]));
    };
    const draws = async (name, expected) => {
      const drawn = rendered(grid);
      await userEvent.click(button(canvasElement, name));
      await expect(await drawn).toMatchObject({ chartId: 'days', ...expected });
    };
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent('Drawn: line, 7 dates on a time axis');

    // Seven dates in the order of time; the two rows of the first day are one category.
    const data = await grid.getChartData('days');
    await expect(data.times).toEqual(dayTimes);
    await expect(data.categories[0]).toBe('Mar 1, 2024');
    await expect(data.series[0].values).toEqual([18, 15, 9, 20, 14, 8, 11]);
    await expect(grid.charts).toEqual(dayChart);

    // Every mark carries its moment and stands where that moment is on the axis.
    await expect(marksOf(grid, 'days').map((mark) => Number(mark.dataset.x))).toEqual(dayTimes);
    await expect(marksOf(grid, 'days')[0]).toHaveAccessibleName('Mar 1, 2024, Orders: 18');
    const onTime = places();
    for (const [index, time] of dayTimes.entries()) {
      await expect(Math.abs(onTime[index] - (time - first) / span)).toBeLessThan(0.01);
    }
    // The ticks of the time axis lie inside the data.
    await expect(axis()).toBeTruthy();
    const ticks = [...axis().querySelectorAll('.chart-tick[data-tick]')].map((tick) =>
      Number(tick.dataset.tick),
    );
    await expect(ticks.length).toBeGreaterThan(0);
    await expect(ticks.every((tick) => tick >= first && tick <= dayTimes.at(-1))).toBe(true);
    // The row without a day is left out, and the chart says so.
    await expect(part(grid, 'chart-note')).toHaveTextContent(
      '1 category has no date and is left out',
    );

    // Without the key the categories stand side by side: evenly spaced, the blank one too.
    await draws('Side by side', { type: 'line', categories: 8 });
    await expect(axis()).toBeNull();
    await expect(grid.charts[0].axis).toBeUndefined();
    await expect((await grid.getChartData('days')).categories.at(-1)).toBe('(blank)');
    const even = places();
    for (const [index, place] of even.entries()) {
      await expect(Math.abs(place - index / 7)).toBeLessThan(0.01);
    }

    // Columns on the time axis stand at their dates as well.
    await draws('On a time axis', { type: 'line', categories: 7 });
    await draws('Columns', { type: 'column', categories: 7 });
    await expect(axis()).toBeTruthy();
    const columns = places();
    for (const [index, time] of dayTimes.entries()) {
      await expect(Math.abs(columns[index] - (time - first) / span)).toBeLessThan(0.01);
    }
    await draws('Line', { type: 'line', categories: 7 });
    await expect(grid.view.charts).toEqual(dayChart);
    grid.focusCell(0, 'day');
  },
};

// ── Filtering the grid from a chart ──────────────────────────────────────────

const crossCharts = [
  { id: 'regions', category: 'region', series: ['sales'], filterByCategory: true },
  { id: 'months', type: 'bar', category: 'month', series: ['sales'], filterByCategory: true },
];
const sayFilter = (event) => {
  const { filters, rowCount, totalRowCount, source } = event.detail;
  const set = Object.entries(filters).map(([column, filter]) => `${column} = ${filter.value}`);
  setStatus(
    event.currentTarget,
    `${set.length ? `Filtered to ${set.join(' and ')}` : 'No filter'}: ${rowCount} of ${totalRowCount} rows (${source})`,
  );
};

export const CrossFilter = {
  name: 'Filtering the grid from a chart',
  parameters: {
    docs: {
      description: {
        story:
          'With `filterByCategory: true` a chart filters the grid: a click on a bar, a point or a slice, or **Enter** or **Space** on the point the keyboard is on, sets the column filter of the category column to that category, by its stored value and through the path a filter of the user takes (`ae-grid-filter` with `source: "user"`). The same category again, or **Clear filter** under the chart, takes it away. A chart that filters keeps all its categories and tells the chosen one apart by more than colour: a dashed outline, the other marks at 35 % opacity, "(in the filter)" in the name of the mark and a line of text under the chart. The other chart follows: it shows its own categories for the rows the first one left. Nothing but `filters` is stored, so the state is saved and restored with `view`.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Sales by region and month"
        style=${chartHeight}
        locale="en-US"
        row-id="id"
        .columns=${salesColumns}
        .data=${createSales()}
        .charts=${crossCharts}
        @ae-grid-filter=${sayFilter}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Click a bar, or press Enter on a point of a chart</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const sales = createSales();
    const northByMonth = sumBy(
      sales.filter((row) => row.region === 'North'),
      'month',
      'sales',
    );
    const line = (id) => chartOf(grid, id).querySelector('[part~="chart-filter"]');
    const clear = (id) => chartOf(grid, id).querySelector('[part~="chart-filter-clear"]');
    const chosen = (id) => marksOf(grid, id).map((mark) => mark.dataset.selected ?? null);
    const north = { kind: 'text', op: 'equals', value: 'North', caseSensitive: true };
    const month = (value) => ({ kind: 'text', op: 'equals', value, caseSensitive: true });
    await grid.whenIdle();
    await expect(grid.charts).toEqual(crossCharts);
    await expect(marksOf(grid, 'regions')).toHaveLength(4);
    await expect(marksOf(grid, 'months')).toHaveLength(6);
    await expect(chosen('regions')).toEqual([null, null, null, null]);

    // Pointer: a click on the bar of North filters the grid to the rows of North.
    let filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.click(marksOf(grid, 'regions')[0]);
    await expect(await filtered).toMatchObject({ source: 'user', rowCount: 6 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ region: north });
    await expect(grid.rowCount).toBe(6);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Filtered to region = North: 6 of 24 rows (user)',
    );
    // The chart keeps its four regions and marks the one in the filter.
    await expect(chosen('regions')).toEqual(['true', 'false', 'false', 'false']);
    await expect(marksOf(grid, 'regions')[0]).toHaveAccessibleName(
      `North, Sales: ${dollars.format(sumBy(sales, 'region', 'sales').get('North'))} (in the filter)`,
    );
    await expect(marksOf(grid, 'regions')[1]).toHaveAttribute('opacity', '0.35');
    await expect(
      chartOf(grid, 'regions').querySelectorAll('[part~="chart-selection"]'),
    ).toHaveLength(1);
    await expect(line('regions')).toHaveTextContent('The grid is filtered to North.');
    // The other chart follows: the months of North alone.
    await expect(marksOf(grid, 'months')[0]).toHaveAccessibleName(
      `Jan, Sales: ${dollars.format(northByMonth.get('Jan'))}`,
    );
    await expect(chosen('months')).toEqual([null, null, null, null, null, null]);

    // Keyboard: the arrow keys walk the points of the other chart, Enter filters to the point.
    await expect(grid.focusChart('months')).toBe(true);
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await waitFor(() =>
      expect(chartOf(grid, 'months').querySelector('[part~="chart-tooltip"]')).toHaveTextContent(
        `Feb Sales: ${dollars.format(northByMonth.get('Feb'))}`,
      ),
    );
    filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.keyboard('{Enter}');
    await expect(await filtered).toMatchObject({ source: 'user', rowCount: 1 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ region: north, month: month('Feb') });
    await expect(chosen('months')).toEqual(['false', 'true', 'false', 'false', 'false', 'false']);
    await expect(line('months')).toHaveTextContent('The grid is filtered to Feb.');
    // The keyboard stays in the plot, and the first chart shows February for every region.
    await expect(focusedElement().getAttribute('part')).toContain('chart-plot');
    await expect(marksOf(grid, 'regions')[0]).toHaveAccessibleName(
      `North, Sales: ${dollars.format(northByMonth.get('Feb'))} (in the filter)`,
    );

    // The same category again takes the filter of that column away; Space does what Enter does.
    filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.keyboard('{Enter}');
    await expect(await filtered).toMatchObject({ rowCount: 6 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ region: north });
    await userEvent.keyboard('{ArrowRight}');
    filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.keyboard(' ');
    await expect(await filtered).toMatchObject({ rowCount: 1 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ region: north, month: month('Mar') });
    // The state is the filters, so a saved view holds it.
    await expect(grid.view.filters).toEqual(grid.filters);

    // Escape leaves the points of the plot.
    await userEvent.keyboard('{Escape}');

    // Clear filter under a chart removes the filter of its column and leaves the other.
    filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.click(clear('months'));
    await expect(await filtered).toMatchObject({ rowCount: 6 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ region: north });
    filtered = nextEvent(grid, 'ae-grid-filter');
    await userEvent.click(clear('regions'));
    await expect(await filtered).toMatchObject({ rowCount: 24 });
    await grid.whenIdle();
    await expect(grid.filters).toEqual({});
    await expect(chosen('regions')).toEqual([null, null, null, null]);
    await expect(line('regions')).not.toBeVisible();
    await expect(statusOf(canvasElement)).toHaveTextContent('No filter: 24 of 24 rows (user)');
    // Take the pointer off the charts, so no value is left marked as the one under it.
    for (const id of ['regions', 'months']) {
      await userEvent.hover(chartOf(grid, id).querySelector('[part~="chart-plot"]'));
      await userEvent.unhover(chartOf(grid, id).querySelector('[part~="chart-plot"]'));
    }
    grid.focusCell(0, 'region');
  },
};

// ── Sparkline points with an x ───────────────────────────────────────────────

/** The x of every point of a sparkline's line, read from its path (0 to 100). */
const pathXs = (svg) =>
  [
    ...svg
      .querySelector('path')
      .getAttribute('d')
      .matchAll(/[ML](-?[\d.]+) /g),
  ].map((match) => Number(match[1]));

export const SparklinePoints = {
  name: 'Sparkline points with an x',
  parameters: {
    docs: {
      description: {
        story:
          "A sparkline cell can hold points with an x: a list of pairs `[x, y]`, or of objects read by `xKey` and `yKey`. `xAxis` says what the x is. `'category'` (the default): a name, the points are spread evenly in the order given (the weekdays here). `'time'`: a date, and `'number'`: a number; the points then stand where their x is, in the order of x, so a gap in the dates or the numbers is a gap in the drawing. A point with an x is called by it in the tooltip and by the keyboard (`Tue: 8 (highest)`, `Jan 9, 2024: 140 (highest)`), and the image is named with the span. An entry whose x is no date or no number is dropped. Where a cell is written as text (copy, CSV) it is its points as `x: y`.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Services with their trends"
        style="--ae-grid-height: 200px;"
        locale="en-US"
        row-id="id"
        row-height="40"
        .columns=${serviceColumns}
        .data=${serviceRows}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const image = async (rowIndex, columnId) => {
      grid.focusCell(rowIndex, columnId);
      await grid.whenIdle();
      return grid.getCellElement(rowIndex, columnId).querySelector('[part~="cell-sparkline"]');
    };
    const tip = () => part(grid, 'sparkline-tooltip');
    const walks = async (keys, text) => {
      await userEvent.keyboard(`{Alt>}${keys}{/Alt}`);
      await waitFor(() => expect(tip()).toHaveTextContent(text));
    };
    await grid.whenIdle();

    // Pairs: the x is a name, the points are spread evenly.
    await expect(await image(0, 'week')).toHaveAccessibleName(
      'Trend of 5 values: lowest 3, highest 8, latest 4',
    );
    await walks('{Home}', 'Mon: 3 (first, lowest)');
    await walks('{ArrowRight}', 'Tue: 8 (highest)');
    await walks('{End}', 'Fri: 4 (last)');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tip()).toBeNull());

    // Objects on a time axis: 1, 2, 9 and 21 January stand at 0, 5, 40 and 100 of the width.
    const load = await image(0, 'load');
    await expect(load).toHaveAccessibleName(
      'Trend of 4 values from Jan 1, 2024 to Jan 21, 2024: lowest 95, highest 140, latest 110',
    );
    await expect(pathXs(load)).toEqual([0, 5, 40, 100]);
    await walks('{Home}', 'Jan 1, 2024: 120 (first)');
    await walks('{ArrowRight}{ArrowRight}', 'Jan 9, 2024: 140 (highest)');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tip()).toBeNull());
    // An entry without a date is dropped: three points are left of four.
    await expect(await image(1, 'load')).toHaveAccessibleName(
      'Trend of 3 values from Jan 1, 2024 to Jan 16, 2024: lowest 280, highest 310, latest 310',
    );

    // Objects on a number axis, given out of order: the points stand in the order of x.
    await expect(await image(1, 'depth')).toHaveAccessibleName(
      'Trend of 3 values from 0 to 10: lowest 2, highest 6, latest 2',
    );
    await walks('{Home}', '0: 6 (first, highest)');
    await walks('{ArrowRight}', '2: 3');
    await walks('{End}', '10: 2 (last, lowest)');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tip()).toBeNull());

    // As text, a cell of points is its points: dates as ISO 8601.
    const csv = await (await grid.exportCsv({ values: 'formatted' })).text();
    await expect(csv).toContain('"Mon: 3, Tue: 8, Wed: 5, Thu: 6, Fri: 4"');
    await expect(csv).toContain('"2024-01-01: 300, 2024-01-15: 280, 2024-01-16: 310"');
    await expect(csv).toContain('"0: 6, 2: 3, 10: 2"');
    grid.focusCell(0, 'service');
  },
};
