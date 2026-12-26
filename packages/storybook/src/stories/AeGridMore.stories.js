import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import '@aetherui-kit/grid/define';
import { createOrders, orderColumns } from './grid-data.js';
import {
  button,
  centreOf,
  focusedElement,
  gridIn,
  gridOf,
  headerCell,
  menuItem,
  nextEvent,
  notBusy,
  part,
  parts,
  pointerDrag,
  replaceDownloads,
  rowsOnDisplay,
  setStatus,
  statusOf,
  statusStyle,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import {
  createSales,
  createStock,
  deliveryColumns,
  deliveryRows,
  pageColumns,
  priceColumns,
  priceRows,
  programmeColumns,
  programmeRows,
  salesColumns,
  stockColumns,
  sumBy,
  trendColumns,
  trendRows,
  utcDay,
} from './grid-more-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid More',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
More of \`<ae-grid>\` (package \`@aetherui-kit/grid\`), one feature per story, each set as plain data.

- **Pages:** \`pagination\` with its pager, \`goToPage()\`, Alt+PageDown and Alt+PageUp, and exports of the page on display.
- **Charts:** \`charts\` as data, the seven chart types, a chart from the selected cells (\`charting\`), a chart beside the rows, and sparklines with marked points.
- **Merged cells and PDF:** \`rowSpan\` and \`colSpan\` on a column, what happens when a column has both, and \`exportPdf()\` with notes.
- **Smaller additions:** filling down by a double click on the fill handle, a condition and a value list in one column filter (\`filterMode\`), the top groups of a level (\`limit\`), rows sent from one grid to another (\`rowDrop\`) and a row released outside them, the top area of the side bar's Columns panel, and the status bar over a range of dates.

A time axis, filtering the grid from a chart and sparkline points with an x are under **Components / Grid Charts**; a PDF with a font of the page, tagged PDF, the export notice and the page limit under **Components / Grid Files**. Rows from a server are under **Components / Grid Server**, and code a page registers for editors, filters, headers and other places under **Components / Grid Components**. The [package README](${README}) is the full reference.
`,
      },
    },
  },
};

const gridHeight = '--ae-grid-height: 420px;';
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

// ── Pages ────────────────────────────────────────────────────────────────────

const pageOrders = () => createOrders(600, 51);
const pagination = { pageSize: 25, pageSizes: [25, 50, 100] };
const sayPage = (event) => {
  const { page, pageCount, from, to, rowCount, source } = event.detail;
  setStatus(
    event.currentTarget,
    `Page ${page} of ${pageCount}: rows ${from} to ${to} of ${rowCount} (${source})`,
  );
};

export const Pagination = {
  parameters: {
    docs: {
      description: {
        story:
          "`pagination` shows the rows in pages, with a pager under them: the rows per page, \"26–50 of 600\", First, Previous, a page field, Next and Last. Sorting and filtering still work on all rows; a page is a part of their result. **Alt+PageDown** and **Alt+PageUp** turn the page from any cell, `goToPage()` and `getPage()` do it from code, `ae-grid-page-change` reports every change, and an export with `scope: 'page'` writes the rows of the page on display. `pageSize: 'auto'` shows as many rows as fit the grid's height.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).goToPage(5)}>
          Go to page 5
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).goToPage('last')}
        >
          Last page
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders in pages"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pageColumns}
        .data=${pageOrders()}
        .pagination=${pagination}
        @ae-grid-page-change=${sayPage}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Page 1 of 24</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const orders = pageOrders();
    const go = (where) => parts(grid, 'pager-button').find((item) => item.dataset.go === where);
    await grid.whenIdle();

    // The first page: 25 of 600 rows. The view still counts all rows.
    await expect(grid.getPage()).toEqual({
      page: 1,
      pageCount: 24,
      pageSize: 25,
      rowCount: 600,
      from: 1,
      to: 25,
      firstRow: 0,
      lastRow: 24,
    });
    await expect(grid.rowCount).toBe(600);
    await expect(part(grid, 'pager')).toHaveAttribute('role', 'group');
    await expect(part(grid, 'pager-status')).toHaveTextContent('1–25 of 600');
    await expect(go('previous')).toHaveAttribute('aria-disabled', 'true');

    // The pager turns the page.
    await userEvent.click(go('next'));
    await grid.whenIdle();
    await expect(grid.getPage()).toMatchObject({ page: 2, from: 26, to: 50, firstRow: 25 });
    await expect(part(grid, 'pager-status')).toHaveTextContent('26–50 of 600');
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Page 2 of 24: rows 26 to 50 of 600 (user)',
    );
    await expect(grid.getCellElement(25, 'id')).toHaveTextContent(String(orders[25].id));
    await expect(grid.getCellElement(24, 'id')).toBeNull();

    // Alt+PageDown from a cell: the next page, and the active cell goes with it.
    grid.focusCell(30, 'customer');
    await userEvent.keyboard('{Alt>}{PageDown}{/Alt}');
    await grid.whenIdle();
    await expect(grid.getPage().page).toBe(3);
    await expect(grid.activeCell).toMatchObject({ rowIndex: 50, columnId: 'customer' });
    await userEvent.keyboard('{Alt>}{PageUp}{/Alt}');
    await grid.whenIdle();
    await expect(grid.getPage().page).toBe(2);

    // The arrow keys stay on the page.
    grid.focusCell(49, 'customer');
    await userEvent.keyboard('{ArrowDown}');
    await expect(grid.activeCell.rowIndex).toBe(49);

    // From code.
    await userEvent.click(button(canvasElement, 'Go to page 5'));
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Page 5 of 24: rows 101 to 125 of 600 (api)',
    );
    await expect(grid.view.pagination).toEqual({ page: 5 });

    // An export of the page writes its 25 rows; the view has all 600.
    const page = await (await grid.exportCsv({ scope: 'page' })).text();
    await expect(page.trim().split('\r\n')).toHaveLength(26);
    await expect(page).toContain(String(orders[100].id));
    await expect(page).not.toContain(`\n${orders[125].id},`);

    // Sorting sorts all rows; the pages are pages of the result.
    grid.sort = [{ column: 'total', direction: 'desc' }];
    await grid.whenIdle();
    const largest = Math.max(...orders.map((row) => row.total));
    await expect(grid.getRow(0).data.total).toBe(largest);
    grid.sort = [];
    await grid.whenIdle();

    // Another page size: 12 pages of 50.
    const size = part(grid, 'pager-size');
    await userEvent.selectOptions(size, '50');
    await grid.whenIdle();
    await expect(grid.getPage()).toMatchObject({ pageSize: 50, pageCount: 12 });
    await expect(grid.view.pagination.pageSize).toBe(50);

    // The page field takes a number and Enter.
    const field = part(grid, 'pager-page');
    field.focus();
    field.select();
    await userEvent.keyboard('12{Enter}');
    await grid.whenIdle();
    await expect(grid.getPage()).toMatchObject({ page: 12, from: 551, to: 600 });
    await expect(go('next')).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(go('first'));
    await grid.whenIdle();
    await expect(grid.getPage().page).toBe(1);
    grid.focusCell(0, 'id');
  },
};

// ── Charts ───────────────────────────────────────────────────────────────────

const chartHeight = '--ae-grid-height: 560px;';
const stackedChart = [
  { id: 'sales', type: 'column', category: 'region', series: ['sales', 'cost'], stack: 'stacked' },
];
const chartOf = (grid, id) =>
  grid.shadowRoot.querySelector(`[part~="chart"][data-chart-id="${id}"]`);
const marksOf = (grid, id) => [...chartOf(grid, id).querySelectorAll('[part~="chart-mark"]')];
const rendered = (grid) => nextEvent(grid, 'ae-grid-chart-render');
const sayChart = (event) => {
  const { type, categories, series, marks } = event.detail;
  setStatus(
    event.currentTarget,
    `Drawn: ${type}, ${categories} categories, ${series} series, ${marks} marks`,
  );
};

export const Charts = {
  parameters: {
    docs: {
      description: {
        story:
          'A chart is a few lines of JSON in `charts`: a type, the column of the categories and the number columns of the series. The grid draws it as SVG in a panel inside the element and computes it again when the rows change: filter the regions and the chart follows. Here sales and cost are stacked per region. `getChartData()` gives the numbers that are drawn, `updateChart()` changes a chart, `exportChart()` gives the drawing as an SVG or PNG file, the legend switches a series off and on, and the charts are part of `view`. Every mark is named with its category, series and value, and the plot can be walked with the arrow keys.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            (gridOf(event).filters = { region: { kind: 'set', values: ['North', 'South'] } })}
        >
          North and South only
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => (gridOf(event).filters = {})}>
          All regions
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            gridOf(event).exportChart('sales', { format: 'svg', downloadFileName: 'sales' })}
        >
          Save as SVG
        </ae-button>
      </div>
      <ae-grid
        aria-label="Sales and cost by region and month"
        style=${chartHeight}
        locale="en-US"
        row-id="id"
        .columns=${salesColumns}
        .data=${createSales()}
        .charts=${stackedChart}
        @ae-grid-chart-render=${sayChart}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Drawing…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const sales = createSales();
    const salesBy = sumBy(sales, 'region', 'sales');
    await grid.whenIdle();
    await waitFor(() => expect(chartOf(grid, 'sales')).toBeTruthy());

    // The numbers that are drawn are the sums of the rows.
    let data = await grid.getChartData('sales');
    await expect(data.categories).toEqual(['North', 'South', 'East', 'West']);
    await expect(data.series.map((series) => series.id)).toEqual(['sales', 'cost']);
    await expect(data.series[0].values).toEqual(data.categories.map((name) => salesBy.get(name)));
    await expect(marksOf(grid, 'sales')).toHaveLength(8);
    await expect(part(grid, 'chart-title')).toHaveTextContent('2 series by Region');
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Drawn: column, 4 categories, 2 series, 8 marks',
    );

    // Every mark is named; the plot is one stop for the keyboard.
    await expect(marksOf(grid, 'sales')[0]).toHaveAccessibleName(
      `North, Sales: ${dollars.format(salesBy.get('North'))}`,
    );
    await expect(part(grid, 'chart-plot')).toHaveAttribute('role', 'application');

    // The chart follows the rows.
    let drawn = rendered(grid);
    await userEvent.click(button(canvasElement, 'North and South only'));
    await expect(await drawn).toMatchObject({ categories: 2, marks: 4, rowCount: 12 });
    data = await grid.getChartData('sales');
    await expect(data.categories).toEqual(['North', 'South']);
    drawn = rendered(grid);
    await userEvent.click(button(canvasElement, 'All regions'));
    await expect(await drawn).toMatchObject({ categories: 4, rowCount: 24 });

    // The legend switches a series off; that is part of the chart's description.
    const cost = parts(grid, 'chart-legend-item').find((item) => item.textContent.includes('Cost'));
    drawn = rendered(grid);
    await userEvent.click(cost);
    await expect(await drawn).toMatchObject({ marks: 4 });
    await expect(grid.charts[0].hiddenSeries).toEqual(['cost']);
    await expect(grid.view.charts[0]).toMatchObject({ id: 'sales', hiddenSeries: ['cost'] });
    drawn = rendered(grid);
    await expect(grid.updateChart('sales', { hiddenSeries: null })).toBe(true);
    await expect(await drawn).toMatchObject({ marks: 8 });

    // A file: a standalone SVG drawing, saved under the given name.
    const saved = [];
    const restore = replaceDownloads(saved);
    try {
      await userEvent.click(button(canvasElement, 'Save as SVG'));
      await waitFor(() => expect(saved).toHaveLength(1));
      await expect(saved[0].name).toBe('sales.svg');
      await expect(saved[0].blob.type).toContain('image/svg+xml');
      const drawing = await saved[0].blob.text();
      await expect(drawing).toContain('<svg');
      await expect(drawing).toContain('2 series by Region');
      await expect(drawing).not.toContain('var(--');
    } finally {
      restore();
    }
    grid.focusCell(0, 'region');
  },
};

const TYPES = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'];
const typeChart = [
  { id: 'kinds', type: 'column', category: 'month', series: ['sales', 'cost'], order: 'data' },
];
const describeType = (type) =>
  type === 'scatter'
    ? { type, category: 'monthIndex', series: ['sales'], aggregate: 'none' }
    : { type, category: 'month', series: ['sales', 'cost'], aggregate: null };

export const ChartTypes = {
  name: 'Chart types',
  parameters: {
    docs: {
      description: {
        story:
          "The seven types: `column`, `bar` (horizontal), `line`, `area`, `pie`, `donut` and `scatter`. The buttons call `updateChart(id, { type })`; the type list in the chart's own tools does the same. Columns, bars and areas can be stacked (`stack`). A pie or donut is of one series: it draws the first one that is not switched off, its title, the name of its plot and its legend (a list of the slices) describe that series alone, and a note says which one it is. Every slice is named with its value and its share. A chart reads back (`charts`, `view.charts`) as its `id` and the keys that differ from their defaults, so a column chart reads back without `type`. A scatter chart takes a number column as its x axis and one point per row with `aggregate: 'none'`.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${TYPES.map(
          (type) => html`
            <ae-button
              size="sm"
              variant="secondary"
              @click=${(event) => gridOf(event).updateChart('kinds', describeType(type))}
            >
              ${type}
            </ae-button>
          `,
        )}
      </div>
      <ae-grid
        aria-label="Sales and cost by month"
        style=${chartHeight}
        locale="en-US"
        row-id="id"
        .columns=${salesColumns}
        .data=${createSales()}
        .charts=${typeChart}
        @ae-grid-chart-change=${(event) =>
          setStatus(event.currentTarget, `Chart: ${JSON.stringify(event.detail.charts[0])}`)}
      ></ae-grid>
      <p data-grid-status style="${statusStyle} overflow-wrap: anywhere;">
        Chart: ${JSON.stringify(typeChart[0])}
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const sales = createSales();
    const type = () => chartOf(grid, 'kinds').querySelector('[part~="chart-tools"] select');
    const plot = () => chartOf(grid, 'kinds').querySelector('[part~="chart-plot"]');
    const legend = () => chartOf(grid, 'kinds').querySelector('[part~="chart-legend"]');
    // Every drawing fires `ae-grid-chart-render` once, also when only the type changes.
    const draws = async (name, expected) => {
      const drawn = rendered(grid);
      await userEvent.click(button(canvasElement, name));
      await expect(await drawn).toMatchObject({ chartId: 'kinds', type: name, ...expected });
      await expect(type()).toHaveValue(name);
      await expect(marksOf(grid, 'kinds')).toHaveLength(expected.marks);
    };
    await grid.whenIdle();
    await expect(type()).toHaveValue('column');
    await expect(marksOf(grid, 'kinds')).toHaveLength(12);
    // The legend of series is a toolbar: one tab stop, arrow keys between its entries.
    await expect(legend()).toHaveAttribute('role', 'toolbar');

    // Bars, lines and areas draw the same twelve values: six months, two series.
    for (const name of ['bar', 'line', 'area']) {
      await draws(name, { categories: 6, series: 2, marks: 12 });
      await expect(grid.charts[0].type).toBe(name);
    }
    await expect(marksOf(grid, 'kinds')[0]).toHaveAccessibleName(
      `Jan, Sales: ${dollars.format(sumBy(sales, 'month', 'sales').get('Jan'))}`,
    );

    // A pie is of one series: the first one. The title, the name of the plot and the legend
    // (a list of the slices) describe that series alone, and a note says which one it is.
    await draws('pie', { categories: 6, series: 1, marks: 6 });
    const january = sumBy(sales, 'month', 'sales').get('Jan');
    const all = sales.reduce((sum, row) => sum + row.sales, 0);
    await expect(marksOf(grid, 'kinds')[0]).toHaveAccessibleName(
      `Jan: ${dollars.format(january)}, ${((january / all) * 100).toFixed(1)}%`,
    );
    await expect(chartOf(grid, 'kinds').querySelector('[part~="chart-title"]')).toHaveTextContent(
      'Sales by Month',
    );
    await expect(plot()).toHaveAccessibleName('Sales by Month. Pie, 6 categories, 1 series');
    await expect(legend()).toHaveAttribute('role', 'list');
    await expect(part(grid, 'chart-note')).toHaveTextContent('A pie shows one series: Sales');
    const pie = await grid.getChartData('kinds');
    await expect(pie.series.map((series) => [series.id, series.hidden])).toEqual([
      ['sales', false],
      ['cost', true],
    ]);
    await draws('donut', { categories: 6, series: 1, marks: 6 });

    // A scatter chart: one point per row, the month number on the x axis.
    await draws('scatter', { series: 1, marks: 24 });
    await expect(marksOf(grid, 'kinds')[0]).toHaveAccessibleName(
      `1, Sales: ${dollars.format(sales[0].sales)}`,
    );
    await expect(grid.charts[0]).toMatchObject({ category: 'monthIndex', aggregate: 'none' });

    // Back to columns. A chart reads back as its id and the keys that differ from their
    // defaults, so the type is left out again, like `aggregate` and `order`.
    await draws('column', { categories: 6, series: 2, marks: 12 });
    await expect(grid.charts).toEqual([
      { id: 'kinds', category: 'month', series: ['sales', 'cost'] },
    ]);
    await expect(grid.view.charts).toEqual(grid.charts);

    // The type list in the chart's own tools is the same setting.
    let drawn = rendered(grid);
    await userEvent.selectOptions(type(), 'area');
    await expect(await drawn).toMatchObject({ type: 'area', marks: 12 });
    await expect(grid.charts[0].type).toBe('area');
    drawn = rendered(grid);
    await userEvent.selectOptions(type(), 'column');
    await expect(await drawn).toMatchObject({ type: 'column', marks: 12 });
    await expect(grid.charts[0].type).toBeUndefined();
  },
};

export const ChartFromRange = {
  name: 'Chart from the selected cells',
  parameters: {
    docs: {
      description: {
        story:
          "With `charting` on, the cell context menu has a **Chart** submenu that charts the selected cells in the chosen type: the first column of the range that is not a number column gives the categories, its number columns the series. `createChart()` without `series` does the same from code. A chart with `rows` draws the rows at those positions of the view, so it shows other rows when the order changes. `placement: 'side'` puts a chart beside the rows (in a grid with less than 512 px beside the side bar it is shown below; the setting stays), and Remove in its tools takes it away.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Sales to chart"
        style=${chartHeight}
        locale="en-US"
        row-id="id"
        charting
        .columns=${salesColumns}
        .data=${createSales()}
        @ae-grid-chart-change=${(event) =>
          setStatus(
            event.currentTarget,
            `Charts: ${event.detail.charts.length} (${event.detail.reason}, ${event.detail.source})`,
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>No chart yet: select cells and open the cell menu</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const sales = createSales();
    await grid.whenIdle();
    await expect(grid.charts).toEqual([]);

    // Select month and sales of the first six rows (North), and chart them from the menu.
    grid.ranges = [{ startRow: 0, endRow: 5, startColumn: 'month', endColumn: 'sales' }];
    grid.focusCell(0, 'month');
    await grid.whenIdle();
    await expect(grid.openContextMenu(0, 'month')).toBe(true);
    await waitFor(() => expect(menuItem(grid, 'Chart', 'context-menu')).toBeTruthy());
    await userEvent.click(menuItem(grid, 'Chart', 'context-menu'));
    await waitFor(() => expect(menuItem(grid, 'Lines', 'submenu')).toBeTruthy());
    const drawn = rendered(grid);
    await userEvent.click(menuItem(grid, 'Lines', 'submenu'));
    await expect(await drawn).toMatchObject({ type: 'line', categories: 6, rowCount: 6 });
    await expect(statusOf(canvasElement)).toHaveTextContent('Charts: 1 (create, user)');

    // The chart is data: the rows of the range, the text column, the number columns.
    await expect(grid.charts).toHaveLength(1);
    const [chart] = grid.charts;
    await expect(chart).toMatchObject({
      type: 'line',
      rows: { start: 0, end: 5 },
      category: 'month',
      series: ['monthIndex', 'sales'],
    });
    const data = await grid.getChartData(chart.id);
    await expect(data.categories).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']);
    await expect(data.series[1].values).toEqual(sales.slice(0, 6).map((row) => row.sales));

    // Beside the rows: the setting is kept whatever the width of the canvas.
    await expect(grid.updateChart(chart.id, { placement: 'side', series: ['sales'] })).toBe(true);
    await grid.whenIdle();
    await expect(grid.charts[0]).toMatchObject({ placement: 'side', series: ['sales'] });
    await expect(grid.view.charts[0].placement).toBe('side');

    // Remove takes the chart away.
    const remove = [
      ...chartOf(grid, chart.id).querySelectorAll('[part~="chart-tools"] button'),
    ].find((item) => item.textContent.trim() === 'Remove');
    await expect(remove).toBeInstanceOf(HTMLButtonElement);
    await userEvent.click(remove);
    await waitFor(() => expect(grid.charts).toEqual([]));
    await expect(part(grid, 'chart')).toBeNull();
    await expect(statusOf(canvasElement)).toHaveTextContent('Charts: 0 (remove, user)');
    grid.ranges = [];
    grid.focusCell(0, 'region');
  },
};

export const Sparklines = {
  name: 'Sparklines with marked points',
  parameters: {
    docs: {
      description: {
        story:
          "A sparkline cell can mark points (`points`: first, last, lowest, highest, negative), draw the line of zero (`axis`), and stand its bars on that line (`variant: 'column'`, negative bars hang below it in another colour). Moving the pointer along a sparkline shows the point under it; with the keyboard, **Alt+ArrowRight** and **Alt+ArrowLeft** step through the points, **Alt+Home** and **Alt+End** go to the first and last, and each point is announced.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Weekly sales and profit"
        style="--ae-grid-height: 240px;"
        locale="en-US"
        row-id="id"
        row-height="40"
        .columns=${trendColumns}
        .data=${trendRows}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const cell = grid.getCellElement(0, 'weekly');
    await expect(cell.querySelector('[part~="cell-sparkline"]')).toHaveAccessibleName(
      'Trend of 6 values: lowest 9, highest 22, latest 20',
    );

    // Alt+ArrowRight walks the points; the tooltip says which one and what is special.
    grid.focusCell(0, 'weekly');
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => expect(part(grid, 'sparkline-tooltip')).toHaveTextContent('1 of 6: 12'));
    await userEvent.keyboard('{Alt>}{ArrowRight}{ArrowRight}{/Alt}');
    await waitFor(() =>
      expect(part(grid, 'sparkline-tooltip')).toHaveTextContent('3 of 6: 9 (lowest)'),
    );
    await userEvent.keyboard('{Alt>}{End}{/Alt}');
    await waitFor(() => expect(part(grid, 'sparkline-tooltip')).toHaveTextContent('6 of 6: 20'));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'sparkline-tooltip')).toBeNull());

    // Bars from zero: a negative value says so in words as well.
    grid.focusCell(0, 'profit');
    await userEvent.keyboard('{Alt>}{Home}{ArrowRight}{/Alt}');
    await waitFor(() =>
      expect(part(grid, 'sparkline-tooltip')).toHaveTextContent('2 of 6: -2 (negative)'),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'sparkline-tooltip')).toBeNull());
  },
};

// ── Merged cells and PDF ─────────────────────────────────────────────────────

export const MergedCells = {
  name: 'Merged cells',
  parameters: {
    docs: {
      description: {
        story:
          '`rowSpan` on a column merges consecutive rows with the same value into one tall cell; `within` keeps a merged cell inside a change of an outer column, so the countries merge only inside their region. `colSpan` makes a cell cover the columns after it: here the heading rows (their `kind` is "section") cover Product, Qty and Price. A merged cell is one cell for the keyboard, for `aria-rowspan` and `aria-colspan`, for a cell range and for `getCellSpan()`. Sorting, filtering and CSV read every row\'s own value.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Price list with merged cells"
        style="--ae-grid-height: 460px;"
        locale="en-US"
        row-id="id"
        .columns=${priceColumns}
        .data=${priceRows}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Region and Country merge downwards; the heading rows span three columns.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // Nordic covers the heading and five items: six rows, one cell.
    const nordic = grid.getCellElement(0, 'region');
    await expect(nordic).toHaveAttribute('aria-rowspan', '6');
    await expect(nordic.getAttribute('part')).toContain('merged-cell');
    await expect(grid.getCellSpan(3, 'region')).toMatchObject({ rowIndex: 0, rowSpan: 6 });
    await expect(grid.getCellElement(3, 'region')).toBe(nordic);
    // Norway: three rows. The empty country of a heading row is never merged.
    await expect(grid.getCellElement(1, 'country')).toHaveAttribute('aria-rowspan', '3');
    await expect(grid.getCellElement(0, 'country')).not.toHaveAttribute('aria-rowspan');
    // A heading covers Product, Qty and Price.
    const heading = grid.getCellElement(0, 'product');
    await expect(heading).toHaveAttribute('aria-colspan', '3');
    await expect(heading).toHaveTextContent('Nordic: prices valid from 1 March 2024');
    await expect(grid.getCellSpan(0, 'price')).toEqual({
      rowIndex: 0,
      columnId: 'product',
      rowSpan: 1,
      columnSpan: 3,
    });

    // The arrow keys step over a merged cell as one cell.
    grid.focusCell(1, 'country');
    await userEvent.keyboard('{ArrowDown}');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 4, columnId: 'country' });
    await userEvent.keyboard('{ArrowLeft}');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 0, columnId: 'region' });

    // A range holds whole cells: it grows over the merged cell it touches.
    grid.ranges = [{ startRow: 2, endRow: 2, startColumn: 'country', endColumn: 'product' }];
    await grid.whenIdle();
    await expect(grid.ranges[0]).toMatchObject({ startRow: 1, endRow: 3 });
    grid.ranges = [];

    // The data is untouched: CSV has every row's own values.
    const csv = await (await grid.exportCsv()).text();
    await expect(csv.match(/Nordic,Norway/g)).toHaveLength(3);
    grid.focusCell(0, 'region');
  },
};

const pdfColumns = orderColumns.filter((column) =>
  ['id', 'customer', 'city', 'placed', 'total'].includes(column.id),
);
const pdfOrders = () => {
  const orders = createOrders(120, 61);
  // One name outside the characters a PDF's built-in fonts hold.
  orders[2].customer = 'Ωmega Tools';
  return orders;
};
const pdfNotes = [
  { rowId: 1001, columnId: 'total', text: 'Checked against the invoice', author: 'Dana' },
];
const pdfOptions = {
  title: 'Orders',
  orientation: 'landscape',
  notes: true,
  downloadFileName: 'orders.pdf',
};

export const SpanPriority = {
  name: 'Row span and column span on one column',
  parameters: {
    docs: {
      description: {
        story:
          'A cell spans rows or columns, never both, and **columns win**. A column may carry `rowSpan` and `colSpan` together, as Session does here: the rows in which its cell is one column wide merge as usual (a workshop of two slots is one tall cell), and every row in which it is wide is a cell of its own that ends the merged cell above it. The two rows of the lunch break (`kind: "break"`) are wide cells over Session and Room, each on its own, although the rows around them have the same title; the Room cells they cover take no part in the merged cells of that column either. The console says once per column that `colSpan` wins. With a plain number as `colSpan` every cell is wide, so `rowSpan` on that column has no effect.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Programme"
        style="--ae-grid-height: 380px;"
        locale="en-US"
        row-id="id"
        .columns=${programmeColumns}
        .data=${programmeRows}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Day, Session and Room merge downwards; a break covers Session and Room.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const spanOf = (rowIndex, columnId) => {
      const {
        rowIndex: row,
        columnId: column,
        rowSpan,
        columnSpan,
      } = grid.getCellSpan(rowIndex, columnId);
      return `${column} ${row}: ${rowSpan}x${columnSpan}`;
    };
    const down = (columnId) => programmeRows.map((_, index) => spanOf(index, columnId));

    // Day has only a row span: Monday is one cell of six rows, Tuesday one of two.
    await expect(grid.getCellElement(0, 'day')).toHaveAttribute('aria-rowspan', '6');
    await expect(grid.getCellElement(6, 'day')).toHaveAttribute('aria-rowspan', '2');

    // Session has both. The workshop merges; each break is a wide cell of its own; the two
    // sessions after the break merge again, although their title is that of the break.
    await expect(down('title')).toEqual([
      'title 0: 2x1',
      'title 0: 2x1',
      'title 2: 1x2',
      'title 3: 1x2',
      'title 4: 2x1',
      'title 4: 2x1',
      'title 6: 2x1',
      'title 6: 2x1',
    ]);
    const workshop = grid.getCellElement(0, 'title');
    await expect(workshop).toHaveAttribute('aria-rowspan', '2');
    await expect(workshop).not.toHaveAttribute('aria-colspan');
    const lunch = grid.getCellElement(2, 'title');
    await expect(lunch).toHaveAttribute('aria-colspan', '2');
    await expect(lunch).not.toHaveAttribute('aria-rowspan');
    await expect(grid.getCellElement(3, 'title')).not.toBe(lunch);

    // Room is covered by the wide cells, so its merged cell ends before them and starts
    // again after them. On Tuesday the rooms differ and stay two cells.
    await expect(down('room')).toEqual([
      'room 0: 2x1',
      'room 0: 2x1',
      'title 2: 1x2',
      'title 3: 1x2',
      'room 4: 2x1',
      'room 4: 2x1',
      'room 6: 1x1',
      'room 7: 1x1',
    ]);
    await expect(grid.getCellElement(2, 'room')).toBe(lunch);

    // The keyboard meets whole cells: down from the workshop is the first break, and right
    // from a break is Seats, the column after the two it covers.
    grid.focusCell(0, 'title');
    await userEvent.keyboard('{ArrowDown}');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 2, columnId: 'title' });
    await userEvent.keyboard('{ArrowRight}');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 2, columnId: 'seats' });
    grid.focusCell(0, 'day');
  },
};

export const PdfExport = {
  name: 'PDF export',
  parameters: {
    docs: {
      description: {
        story:
          '`exportPdf()` writes a PDF the grid builds itself: real text that can be searched and selected, with the header row on every page and "Page 1 of 3" under it. Options choose the paper, the orientation, a title, how wide tables meet the page (`fit`) and whether long text wraps. `notes: true` adds a last column with the notes of each row, as it does for CSV; XLSX writes them as comments. **Without a font of the page the text is Latin only:** the file then uses the fonts every PDF reader has, which hold the Windows-1252 characters (English and the Western European languages). Every other character is written as `?`, and the export says how many (`replacedCharacters`): the third customer here has a Greek letter in its name. For other scripts the page hands over a font (see *Grid Files / PDF with a font of the page*). A PDF holds at most 2,000 pages unless `maxPages` asks for more.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).exportPdf(pdfOptions)}
        >
          Save as PDF
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders to export"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pdfColumns}
        .data=${pdfOrders()}
        .notes=${pdfNotes}
        @ae-grid-export=${(event) => {
          const { format, rowCount, pageCount, replacedCharacters } = event.detail;
          setStatus(
            event.currentTarget,
            `${format}: ${rowCount} rows on ${pageCount} pages, ${replacedCharacters} character written as ?`,
          );
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Nothing exported yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const saved = [];
    const restore = replaceDownloads(saved);
    try {
      const exported = nextEvent(grid, 'ae-grid-export');
      await userEvent.click(button(canvasElement, 'Save as PDF'));
      const detail = await exported;
      await expect(detail).toMatchObject({ format: 'pdf', rowCount: 120, replacedCharacters: 1 });
      await expect(detail.pageCount).toBeGreaterThan(1);
      await waitFor(() => expect(saved).toHaveLength(1));
      await expect(saved[0].name).toBe('orders.pdf');
      await expect(saved[0].blob.type).toBe('application/pdf');
      const bytes = new Uint8Array(await saved[0].blob.arrayBuffer());
      await expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
      await expect(statusOf(canvasElement)).toHaveTextContent(
        `pdf: 120 rows on ${detail.pageCount} pages, 1 character written as ?`,
      );
    } finally {
      restore();
    }

    // The same notes column in CSV, and without compression the PDF's text can be read.
    const csv = await (await grid.exportCsv({ notes: true })).text();
    await expect(csv.split('\r\n')[0]).toBe('Order,Customer,City,Placed,Total,Notes');
    await expect(csv.split('\r\n')[1]).toContain('Total: Checked against the invoice (Dana)');
    const plain = await (await grid.exportPdf({ compress: false, title: 'Orders' })).text();
    await expect(plain).toContain('(Orders)');
    await expect(plain).toContain('?mega Tools');
    await expect(plain).not.toContain('Ωmega');
  },
};

// ── Smaller additions ────────────────────────────────────────────────────────

const fillRows = () =>
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', ''].map((day, index) => ({
    id: index + 1,
    day,
    shift: index === 0 ? 'Early' : '',
    crew: index < 2 ? 2 + index * 2 : null,
  }));
const fillColumns = [
  { id: 'day', header: 'Day', width: 100 },
  { id: 'shift', header: 'Shift', width: 130, editable: true },
  { id: 'crew', header: 'Crew', type: 'number', width: 100, editable: true },
];

export const FillDoubleClick = {
  name: 'Fill by double click',
  parameters: {
    docs: {
      description: {
        story:
          'A **double click on the fill handle** fills down to the end of the data beside the selection, as in a spreadsheet: the run goes on for as long as the cell beside it has a value, so here it stops at the last day. It is an ordinary fill: one cell is copied, two numbers in a constant step are continued, one `ae-grid-fill` event (with `trigger: \'double-click\'`) and one undo step. `fill-double-click="false"` turns it off.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Shifts of a week"
        style="--ae-grid-height: 340px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        fill-handle
        .columns=${fillColumns}
        .data=${fillRows()}
        @ae-grid-fill=${(event) =>
          setStatus(
            event.currentTarget,
            `Fill ${event.detail.direction} (${event.detail.mode}, by ${event.detail.trigger}): ${event.detail.changes.length} cells`,
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Double-click the square at the corner of a cell</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const column = (id) => rowsOnDisplay(grid).map((row) => row.data[id]);
    await grid.whenIdle();

    // One cell: copied down to Sunday, the last row with a day.
    grid.focusCell(0, 'shift');
    await waitFor(() => expect(part(grid, 'fill-handle')).toBeTruthy());
    await userEvent.dblClick(part(grid, 'fill-handle'));
    await notBusy(grid);
    await expect(column('shift')).toEqual([...Array(7).fill('Early'), '']);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Fill down (copy, by double-click): 6 cells',
    );
    await expect(grid.ranges[0]).toMatchObject({ startRow: 0, endRow: 6, startColumn: 'shift' });

    // Two numbers in a step: the series goes on.
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'crew', endColumn: 'crew' }];
    grid.focusCell(0, 'crew');
    await grid.whenIdle();
    await userEvent.dblClick(part(grid, 'fill-handle'));
    await notBusy(grid);
    await expect(column('crew')).toEqual([2, 4, 6, 8, 10, 12, 14, null]);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Fill down (series, by double-click): 5 cells',
    );

    // One undo step each.
    grid.undo();
    await grid.whenIdle();
    await expect(column('crew')).toEqual([2, 4, null, null, null, null, null, null]);
    grid.redo();
    await grid.whenIdle();
    await expect(column('crew')[6]).toBe(14);
    grid.ranges = [];
    grid.focusCell(0, 'day');
  },
};

const bothColumns = pageColumns.map((column) =>
  column.id === 'customer' ? { ...column, filterMode: 'both' } : column,
);
const sayFilter = (event) =>
  setStatus(
    event.currentTarget,
    `${event.currentTarget.filteredRowCount} of ${event.currentTarget.totalRowCount} rows · ${JSON.stringify(event.currentTarget.filters)}`,
  );

export const CombinedFilter = {
  name: 'Condition and values in one filter',
  parameters: {
    docs: {
      description: {
        story:
          "A column can hold a condition and a value list at the same time: `{ kind: 'combined', condition, set }`. A row passes when it passes both. `filterMode` on a column says how its filter panel opens: `'condition'` (the default), `'values'`, or `'both'`, which shows the two parts under their own headings with a Clear button each. With one part left, the filter is that part alone.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            (gridOf(event).filters = {
              customer: {
                kind: 'combined',
                condition: { kind: 'text', op: 'contains', value: 'a' },
                set: { kind: 'set', values: ['Atlas Cycles', 'Cobalt Labs', 'Pine & Oak'] },
              },
            })}
        >
          Contains "a", among three customers
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => (gridOf(event).filters = {})}>
          Clear
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a combined filter"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${bothColumns}
        .data=${createOrders(300, 71)}
        @ae-grid-filter=${sayFilter}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>300 of 300 rows</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const orders = createOrders(300, 71);
    await grid.whenIdle();

    // Both parts at once: a row has to be one of the three customers and contain an "a".
    await userEvent.click(button(canvasElement, 'Contains "a", among three customers'));
    await grid.whenIdle();
    const kept = orders.filter(
      (row) =>
        ['Atlas Cycles', 'Cobalt Labs', 'Pine & Oak'].includes(row.customer) &&
        row.customer.toLowerCase().includes('a'),
    );
    await expect(grid.filteredRowCount).toBe(kept.length);
    await expect(new Set(rowsOnDisplay(grid).map((row) => row.data.customer))).toEqual(
      new Set(kept.map((row) => row.customer)),
    );
    await expect(grid.view.filters.customer.kind).toBe('combined');

    // The panel shows both parts, each with its own heading.
    grid.openColumnFilter('customer');
    await waitFor(() => expect(part(grid, 'filter-popup')).toBeTruthy());
    await expect(parts(grid, 'filter-part-head')).toHaveLength(2);

    // Clearing the condition leaves the value list alone, in its plain shape.
    const clearCondition = parts(grid, 'filter-part-head')[0].querySelector('button');
    await userEvent.click(clearCondition);
    await grid.whenIdle();
    await expect(grid.filters.customer).toEqual({
      kind: 'set',
      values: ['Atlas Cycles', 'Cobalt Labs', 'Pine & Oak'],
    });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'filter-popup')).toBeNull());
    await expect(focusedElement()).toBe(headerCell(grid, 'customer'));

    await userEvent.click(button(canvasElement, 'Clear'));
    await grid.whenIdle();
    await expect(grid.filteredRowCount).toBe(300);
  },
};

const limitColumns = pageColumns.map((column) =>
  column.id === 'total' ? { ...column, aggregate: 'sum' } : column,
);
const topThree = [
  { column: 'country', orderBy: 'aggregate', orderColumn: 'total', direction: 'desc', limit: 3 },
];
const topCities = [
  { column: 'country' },
  {
    column: 'city',
    orderBy: 'aggregate',
    orderColumn: 'total',
    direction: 'desc',
    limit: 2,
    limitScope: 'level',
  },
];

export const GroupLimit = {
  name: 'Top groups',
  parameters: {
    docs: {
      description: {
        story:
          "`limit` on a group level keeps the first N groups in the level's order, so with `orderBy: 'aggregate'` and `direction: 'desc'` it is \"the N largest\". The rows of the groups that go leave the view like filtered rows: counts, aggregates and the total row describe the rows that stay. `limitScope: 'level'` ranks all groups of a level in one list, whatever their parent: the second button keeps the two cities with the largest totals and shows them under their countries.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).group = topThree)}
        >
          The 3 countries with the largest totals
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).group = topCities)}
        >
          The 2 cities with the largest totals
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).group = [{ column: 'country' }])}
        >
          All countries
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders grouped by country, the largest first"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        grand-total
        .columns=${limitColumns}
        .data=${createOrders(400, 81)}
        .group=${topThree}
        @ae-grid-render=${(event) =>
          setStatus(
            event.currentTarget,
            `${event.currentTarget.filteredRowCount} of ${event.currentTarget.totalRowCount} rows in the groups shown`,
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const orders = createOrders(400, 81);
    const ranked = (field) =>
      [...sumBy(orders, field, 'total')].toSorted((a, b) => b[1] - a[1]).map(([key]) => key);
    const groups = () =>
      rowsOnDisplay(grid)
        .filter((row) => row.group)
        .map((row) => row.group.key);
    await grid.whenIdle();

    // Three groups, the largest sums first; the rest of the rows left the view.
    const countries = ranked('country').slice(0, 3);
    await expect(groups()).toEqual(countries);
    const rowsKept = orders.filter((row) => countries.includes(row.country));
    await expect(grid.filteredRowCount).toBe(rowsKept.length);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      `${rowsKept.length} of 400 rows in the groups shown`,
    );
    await expect(grid.view.group[0]).toMatchObject({ column: 'country', limit: 3 });

    // One ranking over all cities: two cities stay, under their countries.
    await userEvent.click(button(canvasElement, 'The 2 cities with the largest totals'));
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    const cities = ranked('city').slice(0, 2);
    const shown = rowsOnDisplay(grid)
      .filter((row) => row.group?.level === 1)
      .map((row) => row.group.key);
    await expect(new Set(shown)).toEqual(new Set(cities));
    await expect(grid.filteredRowCount).toBe(
      orders.filter((row) => cities.includes(row.city)).length,
    );

    // Without a limit every country is back.
    await userEvent.click(button(canvasElement, 'All countries'));
    await grid.whenIdle();
    await expect(groups()).toHaveLength(new Set(orders.map((row) => row.country)).size);
    await expect(grid.filteredRowCount).toBe(400);
    grid.collapseAll();
    await grid.whenIdle();
    grid.focusCell(0, 'id');
  },
};

const orderStart = () => [{ sku: 'TP-01', item: 'Tape', stock: 60 }];
const sayDrop = (event) => {
  const { rowIds, effect, index } = event.detail;
  setStatus(event.currentTarget, `Took ${rowIds.join(', ')} (${effect}) at position ${index + 1}`);
};

export const RowsBetweenGrids = {
  name: 'Rows from one grid to another',
  parameters: {
    docs: {
      description: {
        story:
          'A drag of a row handle can leave its grid: set `rowDrag` on the grid the rows come from and `rowDrop` on the grid that takes them. A line shows where the rows will go; holding Ctrl copies instead of moving. From the keyboard, **Alt+ArrowRight** on a row opens "Send rows to", which lists the grids with `rowDrop` by their label. With `edit-mode="apply"` the grids write the change themselves; the cancelable events `ae-grid-row-drag-start`, `ae-grid-row-drop` and `ae-grid-row-drag-end` report it.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div
        style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;"
      >
        <ae-grid
          data-stock
          aria-label="Stock"
          style="--ae-grid-height: 300px;"
          locale="en-US"
          row-id="sku"
          edit-mode="apply"
          row-drag
          .columns=${stockColumns}
          .data=${createStock()}
        ></ae-grid>
        <ae-grid
          data-order
          aria-label="Order"
          style="--ae-grid-height: 300px;"
          locale="en-US"
          row-id="sku"
          edit-mode="apply"
          row-drop
          .columns=${stockColumns}
          .data=${orderStart()}
          @ae-grid-row-drop=${sayDrop}
        ></ae-grid>
      </div>
      <p data-grid-status style=${statusStyle}>Drag a row of Stock by its handle onto Order</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const stock = canvasElement.querySelector('[data-stock]');
    const order = canvasElement.querySelector('[data-order]');
    const ids = (grid) => grid.data.map((row) => row.sku);
    await stock.whenIdle();
    await order.whenIdle();

    // Alt+ArrowRight on a row lists the places that take rows.
    stock.focusCell(1, 'item');
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => expect(part(stock, 'row-send-menu')).toBeTruthy());
    const targets = [...part(stock, 'row-send-menu').querySelectorAll('[role="menuitem"]')];
    await expect(targets.map((item) => item.textContent.trim())).toEqual(['Order']);
    const dropped = nextEvent(order, 'ae-grid-row-drop');
    await userEvent.keyboard('{Enter}');
    await expect(await dropped).toMatchObject({ rowIds: ['CB-15'], effect: 'move', from: stock });
    await stock.whenIdle();
    await order.whenIdle();

    // The row moved: it is at the end of Order and no longer in Stock.
    await expect(ids(order)).toEqual(['TP-01', 'CB-15']);
    await expect(ids(stock)).toEqual(['PW-40', 'ST-06', 'SH-04', 'EP-32', 'DB-90']);
    await expect(statusOf(canvasElement)).toHaveTextContent('Took CB-15 (move) at position 2');
    await expect(part(stock, 'row-send-menu')).toBeNull();

    // A listener can refuse rows: canceling the drop leaves both grids as they were.
    const refuse = (event) => event.preventDefault();
    order.addEventListener('ae-grid-row-drop', refuse);
    stock.focusCell(0, 'item');
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => expect(part(stock, 'row-send-menu')).toBeTruthy());
    const ended = nextEvent(stock, 'ae-grid-row-drag-end');
    await userEvent.keyboard('{Enter}');
    await expect(await ended).toMatchObject({ dropped: false, effect: 'none' });
    order.removeEventListener('ae-grid-row-drop', refuse);
    await expect(ids(order)).toEqual(['TP-01', 'CB-15']);
    await expect(ids(stock)).toHaveLength(5);
  },
};

const panelColumns = orderColumns.map((column) =>
  column.id === 'total' ? { ...column, aggregate: 'sum' } : column,
);
const panelGroups = [
  { id: 'who', header: 'Who and where', children: ['customer', 'country', 'city'] },
  { id: 'what', header: 'What', children: ['status', 'placed', 'quantity', 'total', 'paid'] },
];
const panelSideBar = { panels: ['columns'], open: 'columns' };
const panelGroup = [{ column: 'country' }];

const sayDragEnd = (event) => {
  const { rowIds, dropped, effect, target } = event.detail;
  setStatus(
    event.currentTarget,
    dropped
      ? `${rowIds.join(', ')}: dropped (${effect}, on ${target === 'grid' ? 'a grid' : 'an element'})`
      : `${rowIds.join(', ')}: not dropped, nothing moved`,
  );
};

export const RowReleasedOutside = {
  name: 'A row released outside the grids',
  parameters: {
    docs: {
      description: {
        story:
          'A drag of a row handle that ends over nothing that takes rows **does nothing**: no row moves in either grid, `ae-grid-row-move` and `ae-grid-row-drop` do not fire, and the one event is `ae-grid-row-drag-end` with `dropped: false`, `effect: "none"` and `target: null`. While the pointer is outside the grid its own line is not shown and its rows do not scroll, so nothing suggests that a release would move the row. Over the other grid (`rowDrop`) the line shows where the row will go, and a release there drops it. Drag a row of Stock below the two grids and let go, then drag one onto Order.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div
        style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;"
      >
        <ae-grid
          data-stock
          aria-label="Stock"
          style="--ae-grid-height: 260px;"
          locale="en-US"
          row-id="sku"
          edit-mode="apply"
          row-drag
          .columns=${stockColumns}
          .data=${createStock()}
          @ae-grid-row-drag-end=${sayDragEnd}
        ></ae-grid>
        <ae-grid
          data-order
          aria-label="Order"
          style="--ae-grid-height: 260px;"
          locale="en-US"
          row-id="sku"
          edit-mode="apply"
          row-drop
          .columns=${stockColumns}
          .data=${orderStart()}
        ></ae-grid>
      </div>
      <p data-grid-status style=${statusStyle}>Drag a row of Stock by its handle</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const stock = canvasElement.querySelector('[data-stock]');
    const order = canvasElement.querySelector('[data-order]');
    const ids = (grid) => grid.data.map((row) => row.sku);
    const handle = (rowIndex) =>
      stock.getCellElement(rowIndex, 'ae-grid:rowdrag').querySelector('[part~="row-drag-handle"]');
    const lineShown = (grid) => {
      const line = part(grid, 'row-drop-indicator');
      return Boolean(line) && !line.hidden && getComputedStyle(line).display !== 'none';
    };
    await stock.whenIdle();
    await order.whenIdle();
    const stockBefore = ids(stock);
    const fired = [];
    const note = (event) => fired.push(event.type);
    const watched = ['ae-grid-row-move', 'ae-grid-row-drop'];
    for (const grid of [stock, order]) {
      for (const type of watched) grid.addEventListener(type, note);
    }
    try {
      // The pointer goes down on the handle of the first row and moves below both grids.
      const below = Math.round(
        Math.max(stock.getBoundingClientRect().bottom, order.getBoundingClientRect().bottom) + 24,
      );
      let ended = nextEvent(stock, 'ae-grid-row-drag-end');
      let release = await pointerDrag(centreOf(handle(0)), [centreOf(handle(0))[0] + 8, below]);
      // Outside there is no line in either grid.
      await expect(lineShown(stock)).toBe(false);
      await expect(lineShown(order)).toBe(false);
      release();
      await expect(await ended).toMatchObject({
        rowIds: ['PW-40'],
        dropped: false,
        effect: 'none',
        target: null,
      });
      await stock.whenIdle();
      await order.whenIdle();
      // Nothing moved and nothing but the end of the drag was reported.
      await expect(ids(stock)).toEqual(stockBefore);
      await expect(ids(order)).toEqual(['TP-01']);
      await expect(fired).toEqual([]);
      await expect(statusOf(canvasElement)).toHaveTextContent('PW-40: not dropped, nothing moved');

      // Onto the first row of Order: the line is in Order, and a release drops the row there.
      ended = nextEvent(stock, 'ae-grid-row-drag-end');
      release = await pointerDrag(centreOf(handle(0)), centreOf(order.getCellElement(0, 'item')));
      await expect(lineShown(order)).toBe(true);
      await expect(lineShown(stock)).toBe(false);
      release();
      await expect(await ended).toMatchObject({
        rowIds: ['PW-40'],
        dropped: true,
        effect: 'move',
        target: 'grid',
      });
      await stock.whenIdle();
      await order.whenIdle();
      await expect(ids(order)).toEqual(['PW-40', 'TP-01']);
      await expect(ids(stock)).toEqual(stockBefore.slice(1));
      await expect(fired).toEqual(['ae-grid-row-drop']);
    } finally {
      for (const grid of [stock, order]) {
        for (const type of watched) grid.removeEventListener(type, note);
      }
    }
  },
};

export const ColumnsPanelTools = {
  name: 'Columns panel: pivot mode and all columns',
  parameters: {
    docs: {
      description: {
        story:
          "The top area of the side bar's Columns panel has three controls. The **Pivot mode** switch turns a pivot on with what the rows are grouped and aggregated by, and off again. The **Show all columns** check box shows every column or hides all but the first; it is mixed while only some are shown. **Expand all groups / Collapse all groups** opens or closes every column group of the tree; it is there only when the columns have groups.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Orders with the columns panel"
        style="--ae-grid-height: 520px;"
        locale="en-US"
        row-id="id"
        .columns=${panelColumns}
        .columnGroups=${panelGroups}
        .data=${createOrders(200, 91)}
        .group=${panelGroup}
        .sideBar=${panelSideBar}
        @ae-grid-pivot=${(event) =>
          setStatus(
            event.currentTarget,
            event.currentTarget.pivot
              ? `Pivot mode: ${JSON.stringify(event.currentTarget.pivot)}`
              : 'Pivot mode is off: the rows are shown',
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Pivot mode is off: the rows are shown</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const tools = part(grid, 'side-tools');
    const visible = () => grid.columns.filter((column) => !column.hidden).length;

    // Show all columns: checked while every column is shown; unchecking hides all but one.
    const all = tools.querySelector('input[type="checkbox"]');
    await expect(all).toBeChecked();
    await userEvent.click(all);
    await grid.whenIdle();
    await expect(parts(grid, 'header-cell')).toHaveLength(1);
    await userEvent.click(all);
    await grid.whenIdle();
    await expect(parts(grid, 'header-cell').length).toBeGreaterThan(1);
    grid.setColumnVisible('paid', false);
    await grid.whenIdle();
    await waitFor(() => expect(all.indeterminate).toBe(true));
    grid.setColumnVisible('paid', true);
    await grid.whenIdle();
    await waitFor(() => expect(all).toBeChecked());
    await expect(visible()).toBe(orderColumns.length);

    // Collapse all groups closes the branches of the tree, Expand all opens them.
    const tree = part(grid, 'side-tree');
    const branches = () => [...tree.querySelectorAll('[role="treeitem"][aria-expanded]')];
    const toggle = [...tools.querySelectorAll('button')].find((item) =>
      item.textContent.includes('all groups'),
    );
    await expect(toggle).toHaveTextContent('Collapse all groups');
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(branches().every((item) => item.getAttribute('aria-expanded') === 'false')).toBe(true),
    );
    await expect(toggle).toHaveTextContent('Expand all groups');
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(branches().every((item) => item.getAttribute('aria-expanded') === 'true')).toBe(true),
    );

    // Pivot mode: the row groups and the aggregated columns become a pivot.
    const pivotMode = part(grid, 'side-switch');
    await expect(pivotMode).toHaveAttribute('role', 'switch');
    await expect(pivotMode).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(pivotMode);
    await grid.whenIdle();
    await expect(grid.pivot).toMatchObject({
      rows: [{ column: 'country' }],
      columns: [],
      values: [{ column: 'total', aggregate: 'sum' }],
    });
    await expect(pivotMode).toHaveAttribute('aria-checked', 'true');
    await expect(statusOf(canvasElement)).toHaveTextContent('Pivot mode: {"rows"');
    await userEvent.click(part(grid, 'side-switch'));
    await grid.whenIdle();
    await expect(grid.pivot).toBeNull();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Pivot mode is off: the rows are shown',
    );
  },
};

// ── The status bar over dates ────────────────────────────────────────────────

const rangeOver = (startColumn, endColumn) => (event) => {
  gridOf(event).ranges = [{ startRow: 0, endRow: 3, startColumn, endColumn }];
};
const sayRange = (event) => {
  const range = event.detail.range;
  if (!range) return setStatus(event.currentTarget, 'No cells selected');
  const day = (time) => new Date(time).toISOString().slice(0, 10);
  const dates = range.dates
    ? `${range.dates.count} dates from ${day(range.dates.earliest)} to ${day(range.dates.latest)}`
    : 'no dates';
  return setStatus(
    event.currentTarget,
    `${range.cellCount} cells: ${range.count} numbers (sum ${range.sum ?? 'none'}), ${dates}`,
  );
};

export const DateRangeStatus = {
  name: 'Status bar over dates',
  parameters: {
    docs: {
      description: {
        story:
          'What a cell is follows from the type of its column. The cells of a `date` column are dates, also when they are stored as milliseconds: the status bar never adds them up or averages them. For the dates of a selection it shows **Dates** (how many cells hold a date), **Earliest** and **Latest**, written as the column writes dates. A range across columns of several types keeps the kinds apart: Count, Sum, Average, Min and Max are over its numbers alone, and the cells of a `boolean` column take no part. `ae-grid-status-change` reports the same in `range.dates` (`count`, `earliest`, `latest` in milliseconds).',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${rangeOver('placed', 'shipped')}>
          Select the dates
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${rangeOver('placed', 'total')}>
          Select dates, Paid and Total
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${rangeOver('paid', 'paid')}>
          Select Paid
        </ae-button>
      </div>
      <ae-grid
        aria-label="Deliveries"
        style="--ae-grid-height: 300px;"
        locale="en-US"
        row-id="id"
        cell-selection="range"
        status-bar
        .columns=${deliveryColumns}
        .data=${deliveryRows}
        @ae-grid-status-change=${sayRange}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>No cells selected</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const items = () =>
      Object.fromEntries(
        parts(grid, 'status-item').map((item) => [item.dataset.item, item.textContent.trim()]),
      );
    const selects = async (name) => {
      const reported = new Promise((resolve) => {
        const listen = (event) => {
          if (!event.detail.range) return;
          grid.removeEventListener('ae-grid-status-change', listen);
          resolve(event.detail.range);
        };
        grid.addEventListener('ae-grid-status-change', listen);
      });
      await userEvent.click(button(canvasElement, name));
      return reported;
    };

    // Eight cells of two date columns, one of them empty: seven dates, nothing to add up.
    let range = await selects('Select the dates');
    await expect(range).toMatchObject({
      cellCount: 8,
      count: 0,
      sum: null,
      avg: null,
      dates: { count: 7, earliest: utcDay('2024-02-27'), latest: utcDay('2024-03-15') },
    });
    await waitFor(() => expect(items().dates).toBe('Dates: 7'));
    await expect(items()).toEqual({
      rows: 'Rows: 4',
      dates: 'Dates: 7',
      earliest: 'Earliest: Feb 27, 2024',
      latest: 'Latest: Mar 15, 2024',
    });
    await expect(statusOf(canvasElement)).toHaveTextContent(
      '8 cells: 0 numbers (sum none), 7 dates from 2024-02-27 to 2024-03-15',
    );

    // Dates, a boolean column and a number column: the numbers are those of Total alone.
    range = await selects('Select dates, Paid and Total');
    await expect(range).toMatchObject({
      cellCount: 16,
      count: 4,
      sum: 500.5,
      avg: 125.125,
      min: 60,
      max: 240,
      dates: { count: 7 },
    });
    await waitFor(() => expect(items().sum).toBe('Sum: 500.5'));
    await expect(items()).toMatchObject({
      count: 'Count: 4',
      avg: 'Average: 125.125',
      min: 'Min: 60',
      max: 'Max: 240',
      dates: 'Dates: 7',
      earliest: 'Earliest: Feb 27, 2024',
      latest: 'Latest: Mar 15, 2024',
    });

    // Yes and no are neither numbers nor dates.
    range = await selects('Select Paid');
    await expect(range).toMatchObject({ cellCount: 4, count: 0, sum: null });
    await expect(range.dates).toBeUndefined();
    await waitFor(() => expect(items().count).toBe('Count: 0'));
    await expect(items()).toEqual({ rows: 'Rows: 4', count: 'Count: 0' });
  },
};
