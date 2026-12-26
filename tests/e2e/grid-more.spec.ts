import { expect, test, type Locator, type Page } from '@playwright/test';
import { storyPlayed, watchStoryPlay } from './story-play';

/**
 * End-to-end flows for the <ae-grid> stories under "Components / Grid More": pages, charts,
 * sparklines, merged cells, PDF export, the status bar over dates and the smaller additions, with a real keyboard,
 * pointer and downloads. Each flow starts from the state the story's play function leaves
 * behind, which the story describes.
 */

type RowId = string | number | null;

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filteredRowCount: number;
  data: Record<string, unknown>[];
  filters: Record<string, { kind: string }>;
  ranges: { startRow: number; endRow: number; startColumn: string; endColumn: string }[];
  charts: { id: string; type: string; placement?: string; hiddenSeries?: string[] }[];
  pivot: unknown;
  activeCell: { rowIndex: number; rowId: RowId; columnId: string } | null;
  getPage(): { page: number; pageCount: number; pageSize: number; from: number; to: number } | null;
  getRow(index: number): { rowId: RowId; data: Record<string, unknown> | null } | null;
}

async function openMoreStory(page: Page, story: string): Promise<Locator> {
  await watchStoryPlay(page);
  await page.goto(`/iframe.html?id=components-grid-more--${story}&viewMode=story`);
  // Start only when the story's play function is done, so a flow never races it.
  await storyPlayed(page);
  const grid = page.locator('#storybook-root ae-grid').first();
  await expect(grid).toBeVisible();
  await idle(grid);
  return grid;
}

const idle = (grid: Locator) => grid.evaluate((element) => (element as GridElement).whenIdle());

const read = <T, A = undefined>(
  grid: Locator,
  reader: (grid: GridElement, argument: A) => T,
  argument?: A,
) => grid.evaluate(reader as (element: Element, argument: unknown) => T, argument);

/** A body cell by the row's index in the view and the column id. */
const cell = (grid: Locator, rowIndex: number, columnId: string) =>
  grid.locator(`[part~="row"][aria-rowindex="${rowIndex + 2}"] [data-column-id="${columnId}"]`);

const column = (grid: Locator, columnId: string) =>
  read(grid, (element, id) => element.data.map((row) => row[id]), columnId);

const status = (page: Page) => page.locator('[data-grid-status]');
const marks = (grid: Locator) => grid.locator('[part~="chart-mark"]');

async function fileOf(download: {
  createReadStream(): Promise<NodeJS.ReadableStream>;
}): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test('the pager turns the page with the pointer, the keyboard and its page field', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'pagination');
  const pagerStatus = grid.locator('[part~="pager-status"]');
  const go = (where: string) => grid.locator(`[part~="pager-button"][data-go="${where}"]`);
  // The story ends on the first of 12 pages of 50.
  await expect(pagerStatus).toHaveText('1–50 of 600');
  await expect(go('previous')).toHaveAttribute('aria-disabled', 'true');

  // Pointer: Next.
  await go('next').click();
  await expect(pagerStatus).toHaveText('51–100 of 600');
  await expect(status(page)).toHaveText('Page 2 of 12: rows 51 to 100 of 600 (user)');
  await expect(go('previous')).not.toHaveAttribute('aria-disabled', 'true');

  // Keyboard: Alt+PageDown from a cell turns the page and takes the active cell along.
  await cell(grid, 50, 'customer').click();
  await page.keyboard.press('Alt+PageDown');
  await expect(pagerStatus).toHaveText('101–150 of 600');
  expect(await read(grid, (element) => element.activeCell)).toMatchObject({
    rowIndex: 100,
    columnId: 'customer',
  });
  await page.keyboard.press('Alt+PageUp');
  await expect(pagerStatus).toHaveText('51–100 of 600');

  // The page field takes a number and Enter.
  const field = grid.locator('[part~="pager-page"]');
  await field.fill('7');
  await field.press('Enter');
  await expect(pagerStatus).toHaveText('301–350 of 600');
  await expect(status(page)).toHaveText('Page 7 of 12: rows 301 to 350 of 600 (user)');

  // Fewer rows per page: more pages.
  await grid.locator('[part~="pager-size"]').selectOption('25');
  await idle(grid);
  expect(await read(grid, (element) => element.getPage())).toMatchObject({
    pageSize: 25,
    pageCount: 24,
  });

  // Last: nothing after it.
  await go('last').click();
  await expect(pagerStatus).toHaveText('576–600 of 600');
  await expect(go('next')).toHaveAttribute('aria-disabled', 'true');
});

test('a chart follows its legend and its tools, and the arrow keys walk its points', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'charts');
  await expect(marks(grid)).toHaveCount(8);

  // The legend switches a series off and on.
  const cost = grid.locator('[part~="chart-legend-item"]', { hasText: 'Cost' });
  await cost.click();
  await expect(marks(grid)).toHaveCount(4);
  expect(await read(grid, (element) => element.charts[0].hiddenSeries)).toEqual(['cost']);
  await cost.click();
  await expect(marks(grid)).toHaveCount(8);

  // The plot is one tab stop; the arrow keys move through its points, which show their values.
  const plot = grid.locator('[part~="chart-plot"]');
  await plot.focus();
  const tip = grid.locator('[part~="chart-tooltip"]');
  await page.keyboard.press('ArrowRight');
  await expect(tip).toContainText('North');
  await expect(tip).toContainText('Sales: $3,500');
  await page.keyboard.press('ArrowRight');
  await expect(tip).toContainText('South');
  await page.keyboard.press('ArrowDown');
  await expect(tip).toContainText('Cost: $2,700');
  await page.keyboard.press('End');
  await expect(tip).toContainText('West');

  // The tools: another type, and the numbers as a table.
  const tools = grid.locator('[part~="chart-tools"]');
  await tools.getByLabel('Chart type').selectOption('bar');
  await expect.poll(() => read(grid, (element) => element.charts[0].type)).toBe('bar');
  await expect(marks(grid)).toHaveCount(8);
  await tools.getByRole('button', { name: 'Table', exact: true }).click();
  const table = grid.locator('[part~="chart-table"]');
  await expect(table).toBeVisible();
  await expect(table.getByRole('rowheader', { name: 'North', exact: true })).toBeVisible();

  // A real file: the drawing as SVG.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as SVG', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sales.svg');
  const drawing = (await fileOf(download)).toString('utf8');
  expect(drawing).toContain('<svg');
  expect(drawing).toContain('2 series by Region');
});

test('a right click on selected cells charts them, and Remove takes the chart away', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'chart-from-range');
  await expect(grid.locator('[part~="chart"]')).toHaveCount(0);

  // Select Month to Sales of the first four rows with the pointer.
  await cell(grid, 0, 'month').click();
  await cell(grid, 3, 'sales').click({ modifiers: ['Shift'] });
  expect(await read(grid, (element) => element.ranges)).toEqual([
    expect.objectContaining({ startRow: 0, endRow: 3, startColumn: 'month', endColumn: 'sales' }),
  ]);

  // The cell menu has a Chart submenu with the types.
  await cell(grid, 1, 'sales').click({ button: 'right' });
  const menu = grid.locator('[part~="context-menu"]');
  await menu.getByRole('menuitem', { name: 'Chart', exact: true }).click();
  await grid.getByRole('menuitem', { name: 'Columns', exact: true }).click();
  // Four months, and the two number columns of the range as series.
  await expect(marks(grid)).toHaveCount(8);
  await expect(status(page)).toHaveText('Charts: 1 (create, user)');
  // The chart is its id and what differs from the defaults: a column chart has no `type`.
  expect(await read(grid, (element) => element.charts)).toEqual([
    {
      id: 'chart-1',
      rows: { start: 0, end: 3 },
      category: 'month',
      series: ['monthIndex', 'sales'],
    },
  ]);

  // Beside the rows is a setting of the chart.
  const tools = grid.locator('[part~="chart-tools"]');
  await tools.getByLabel('Where the chart is shown').selectOption('side');
  await expect.poll(() => read(grid, (element) => element.charts[0].placement)).toBe('side');

  await tools.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(grid.locator('[part~="chart"]')).toHaveCount(0);
  await expect(status(page)).toHaveText('Charts: 0 (remove, user)');
});

test('a sparkline shows the point under the pointer and the points the keys walk to', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'sparklines');
  const tip = grid.locator('[part~="sparkline-tooltip"]');
  const sparkline = cell(grid, 0, 'weekly').locator('[part~="cell-sparkline"]');
  const box = (await sparkline.boundingBox())!;

  // Pointer: the first point at the left end, the last at the right end.
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await expect(tip).toHaveText('1 of 6: 12 (first)');
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await expect(tip).toHaveText('6 of 6: 20 (last)');
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await expect(tip).toHaveCount(0);

  // Keyboard: Alt+Home and Alt+ArrowRight from the cell; the lowest point says so.
  await cell(grid, 0, 'product').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Alt+Home');
  await expect(tip).toHaveText('1 of 6: 12 (first)');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(tip).toHaveText('3 of 6: 9 (lowest)');
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
});

test('a merged cell is one cell for the pointer, the arrow keys and a range', async ({ page }) => {
  const grid = await openMoreStory(page, 'merged-cells');
  const active = () => read(grid, (element) => element.activeCell);

  // A click anywhere in the tall Norway cell lands on its first row.
  const norway = cell(grid, 1, 'country');
  await expect(norway).toHaveAttribute('aria-rowspan', '3');
  const box = (await norway.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 6);
  expect(await active()).toMatchObject({ rowIndex: 1, columnId: 'country' });

  // ArrowDown steps over it to Sweden; ArrowRight goes into the row it came from.
  await page.keyboard.press('ArrowDown');
  expect(await active()).toMatchObject({ rowIndex: 4, columnId: 'country' });
  await page.keyboard.press('ArrowRight');
  expect(await active()).toMatchObject({ rowIndex: 4, columnId: 'product' });

  // A range that reaches a merged cell holds all of it.
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await read(grid, (element) => element.ranges[0])).toMatchObject({
    startRow: 4,
    endRow: 5,
    startColumn: 'country',
    endColumn: 'product',
  });

  // The heading row covers Product, Qty and Price: it ends where Price ends.
  const heading = cell(grid, 0, 'product');
  await expect(heading).toHaveAttribute('aria-colspan', '3');
  const headingBox = (await heading.boundingBox())!;
  const priceBox = (await cell(grid, 1, 'price').boundingBox())!;
  expect(headingBox.x + headingBox.width).toBeCloseTo(priceBox.x + priceBox.width, 0);
});

test('a column with a row span and a column span: a wide cell ends the merged cell', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'span-priority');
  const active = () => read(grid, (element) => element.activeCell);
  const workshop = cell(grid, 0, 'title');
  const lunch = cell(grid, 2, 'title');
  await expect(workshop).toHaveAttribute('aria-rowspan', '2');
  await expect(lunch).toHaveAttribute('aria-colspan', '2');
  await expect(lunch).not.toHaveAttribute('aria-rowspan');

  // The break is as wide as Session and Room together and one row high.
  const lunchBox = (await lunch.boundingBox())!;
  const titleBox = (await workshop.boundingBox())!;
  const roomBox = (await cell(grid, 0, 'room').boundingBox())!;
  expect(lunchBox.width).toBeCloseTo(titleBox.width + roomBox.width, 0);
  expect(lunchBox.height).toBeLessThan(titleBox.height * 0.6);

  // A click where Room would be in the row of a break lands on the wide cell.
  await page.mouse.click(roomBox.x + roomBox.width / 2, lunchBox.y + lunchBox.height / 2);
  expect(await active()).toMatchObject({ rowIndex: 2, columnId: 'title' });
  // Each break is a cell of its own: ArrowDown goes to the second, then to the merged
  // sessions after it, which are one cell of two rows.
  await page.keyboard.press('ArrowDown');
  expect(await active()).toMatchObject({ rowIndex: 3, columnId: 'title' });
  await page.keyboard.press('ArrowDown');
  expect(await active()).toMatchObject({ rowIndex: 4, columnId: 'title' });
  await expect(cell(grid, 4, 'title')).toHaveAttribute('aria-rowspan', '2');
  await page.keyboard.press('ArrowDown');
  expect(await active()).toMatchObject({ rowIndex: 6, columnId: 'title' });
});

test('Save as PDF downloads a PDF file with the pages the grid reports', async ({ page }) => {
  await openMoreStory(page, 'pdf-export');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as PDF', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('orders.pdf');
  const file = await fileOf(download);
  expect(file.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(file.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);

  // The file has as many page objects as the export event counted.
  const pages = file.toString('latin1').match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
  expect(pages).toBeGreaterThan(1);
  await expect(status(page)).toHaveText(
    `pdf: 120 rows on ${pages} pages, 1 character written as ?`,
  );
});

test('a double click on the fill handle fills down to the end of the data beside it', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'fill-double-click');
  // The story ends with "Early" in the seven rows that have a day.
  expect(await column(grid, 'shift')).toEqual([...Array<string>(7).fill('Early'), '']);

  // Change the first shift, then double-click the handle of that cell.
  await cell(grid, 0, 'shift').click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Late');
  await page.keyboard.press('Enter');
  await idle(grid);
  await cell(grid, 0, 'shift').click();
  await grid.locator('[part~="fill-handle"]').dblclick();
  await expect(status(page)).toHaveText('Fill down (copy, by double-click): 6 cells');
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  expect(await column(grid, 'shift')).toEqual([...Array<string>(7).fill('Late'), '']);

  // One undo step takes the fill back, and leaves the typed value.
  await page.keyboard.press('ControlOrMeta+Z');
  await expect
    .poll(() => column(grid, 'shift'))
    .toEqual(['Late', ...Array<string>(6).fill('Early'), '']);
});

test('the filter panel holds a condition and a value list at the same time', async ({ page }) => {
  const grid = await openMoreStory(page, 'combined-filter');
  const customers = (await column(grid, 'customer')) as string[];
  const withA = customers.filter((name) => name.startsWith('A'));
  expect(new Set(withA).size).toBeGreaterThan(1);

  // Open the panel from the column menu: it has both parts.
  await grid
    .locator('[part~="header-cell"][data-column-id="customer"] [part~="header-menu-button"]')
    .click();
  await grid.getByRole('menuitem', { name: 'Filter…', exact: true }).click();
  const panel = grid.locator('[part~="filter-panel"]');
  await expect(panel.locator('[part~="filter-part-head"]')).toHaveCount(2);

  // A condition alone is a plain text filter.
  await panel.getByLabel(/^Condition/).selectOption('startsWith');
  await panel.getByRole('textbox', { name: 'Value', exact: true }).fill('A');
  await expect.poll(() => read(grid, (element) => element.filteredRowCount)).toBe(withA.length);
  expect(await read(grid, (element) => element.filters.customer.kind)).toBe('text');

  // Unchecking one of the values the condition keeps makes it a combined filter.
  await panel.getByRole('option', { name: /^Alpine Tools/ }).click();
  await expect
    .poll(() => read(grid, (element) => element.filteredRowCount))
    .toBe(withA.filter((name) => name !== 'Alpine Tools').length);
  expect(await read(grid, (element) => element.filters.customer.kind)).toBe('combined');
  await expect(status(page)).toContainText('"kind":"combined"');

  // Each part has its own Clear; with one part left the filter is that part.
  await panel.getByRole('button', { name: 'Clear the condition' }).click();
  await expect.poll(() => read(grid, (element) => element.filters.customer?.kind)).toBe('set');
  await panel.getByRole('button', { name: 'Clear the values' }).click();
  await expect.poll(() => read(grid, (element) => element.filteredRowCount)).toBe(300);
  expect(await read(grid, (element) => element.filters)).toEqual({});
});

test('a group limit keeps the largest groups, and their rows are the rows of the view', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'group-limit');
  const groupRows = grid.locator('[part~="group-row"]');
  // The story ends with every country, closed.
  await expect(groupRows).toHaveCount(await read(grid, countCountries));

  await page.getByRole('button', { name: 'The 3 countries with the largest totals' }).click();
  await expect(groupRows).toHaveCount(3);
  const largest = await read(grid, (element) => {
    const sums = new Map<string, { sum: number; rows: number }>();
    for (const row of element.data) {
      const entry = sums.get(row.country as string) ?? { sum: 0, rows: 0 };
      entry.sum += row.total as number;
      entry.rows += 1;
      sums.set(row.country as string, entry);
    }
    return [...sums].toSorted((a, b) => b[1].sum - a[1].sum).slice(0, 3);
  });
  // In the order of their totals, and the count of each is the number of its rows.
  await expect(groupRows.locator('[part~="group-label"]')).toHaveText(
    largest.map(([country]) => `Country: ${country}`),
  );
  await expect(groupRows.locator('[part~="group-count"]')).toHaveText(
    largest.map(([, entry]) => `(${entry.rows})`),
  );
  const kept = largest.reduce((sum, [, entry]) => sum + entry.rows, 0);
  await expect(status(page)).toHaveText(`${kept} of 400 rows in the groups shown`);

  // A group opens with the pointer like any group.
  await groupRows.first().locator('[part~="group-toggle"]').click();
  await expect(groupRows.first()).toHaveAttribute('aria-expanded', 'true');
  expect(await read(grid, (element) => element.getRow(1)?.data?.country)).toBe(largest[0][0]);
});

function countCountries(element: GridElement): number {
  return new Set(element.data.map((row) => row.country)).size;
}

test('a row is dragged from one grid to another, and Ctrl copies it', async ({ page }) => {
  await openMoreStory(page, 'rows-between-grids');
  const stock = page.locator('ae-grid[data-stock]');
  const order = page.locator('ae-grid[data-order]');
  const skus = (grid: Locator) => read(grid, (element) => element.data.map((row) => row.sku));
  // The story ends with one row sent over by keyboard.
  expect(await skus(order)).toEqual(['TP-01', 'CB-15']);
  expect(await skus(stock)).toEqual(['PW-40', 'ST-06', 'SH-04', 'EP-32', 'DB-90']);

  const dragFirstRow = async (toRow: number, edge: 'top' | 'bottom') => {
    const handle = (await stock
      .locator('[part~="row"][aria-rowindex="2"] [part~="row-drag-handle"]')
      .boundingBox())!;
    const target = (await order
      .locator(`[part~="row"][aria-rowindex="${toRow + 2}"]`)
      .boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      target.x + 80,
      edge === 'top' ? target.y + 4 : target.y + target.height - 4,
      { steps: 12 },
    );
    // The grid that takes the rows shows where they will go.
    await expect(order.locator('[part~="row-drop-indicator"]')).toBeVisible();
    await page.mouse.up();
    await idle(stock);
    await idle(order);
  };

  // Move: below the last row of Order.
  await dragFirstRow(1, 'bottom');
  expect(await skus(order)).toEqual(['TP-01', 'CB-15', 'PW-40']);
  expect(await skus(stock)).toEqual(['ST-06', 'SH-04', 'EP-32', 'DB-90']);
  await expect(status(page)).toHaveText('Took PW-40 (move) at position 3');

  // Copy: with Ctrl held the row stays in Stock.
  await page.keyboard.down('Control');
  await dragFirstRow(0, 'top');
  await page.keyboard.up('Control');
  expect(await skus(order)).toEqual(['ST-06', 'TP-01', 'CB-15', 'PW-40']);
  expect(await skus(stock)).toEqual(['ST-06', 'SH-04', 'EP-32', 'DB-90']);
  await expect(status(page)).toHaveText('Took ST-06 (copy) at position 1');
});

test('a row released outside the grids moves nothing; released on the other grid it is dropped', async ({
  page,
}) => {
  await openMoreStory(page, 'row-released-outside');
  const stock = page.locator('ae-grid[data-stock]');
  const order = page.locator('ae-grid[data-order]');
  const skus = (grid: Locator) => read(grid, (element) => element.data.map((row) => row.sku));
  const line = (grid: Locator) => grid.locator('[part~="row-drop-indicator"]');
  // The story ends with PW-40 dropped onto Order.
  expect(await skus(order)).toEqual(['PW-40', 'TP-01']);
  expect(await skus(stock)).toEqual(['CB-15', 'ST-06', 'SH-04', 'EP-32', 'DB-90']);

  const handle = (await stock
    .locator('[part~="row"][aria-rowindex="3"] [part~="row-drag-handle"]')
    .boundingBox())!;
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const stockBox = (await stock.boundingBox())!;
  const orderBox = (await order.boundingBox())!;
  const below = Math.max(stockBox.y + stockBox.height, orderBox.y + orderBox.height) + 30;

  // Inside its own grid the line shows where the row would go.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 70, { steps: 8 });
  await expect(line(stock)).toBeVisible();
  // Below both grids there is no line, and letting go there moves nothing.
  await page.mouse.move(from.x + 40, below, { steps: 8 });
  await expect(line(stock)).toBeHidden();
  await expect(line(order)).toBeHidden();
  await page.mouse.up();
  await expect(status(page)).toHaveText('ST-06: not dropped, nothing moved');
  await idle(stock);
  expect(await skus(stock)).toEqual(['CB-15', 'ST-06', 'SH-04', 'EP-32', 'DB-90']);
  expect(await skus(order)).toEqual(['PW-40', 'TP-01']);

  // The same row onto the lower half of the last row of Order: dropped at the end.
  const last = (await order.locator('[part~="row"][aria-rowindex="3"]').boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(last.x + 80, last.y + last.height - 4, { steps: 12 });
  await expect(line(order)).toBeVisible();
  await page.mouse.up();
  await expect(status(page)).toHaveText('ST-06: dropped (move, on a grid)');
  await idle(stock);
  await idle(order);
  expect(await skus(order)).toEqual(['PW-40', 'TP-01', 'ST-06']);
  expect(await skus(stock)).toEqual(['CB-15', 'SH-04', 'EP-32', 'DB-90']);
});

test('the Columns panel switches pivot mode and shows or hides all columns', async ({ page }) => {
  const grid = await openMoreStory(page, 'columns-panel-tools');
  const headers = grid.locator('[part~="header-cell"]');
  const shown = await headers.count();
  const tools = grid.locator('[part~="side-tools"]');

  // The check box hides all but the first column, and shows all again.
  const all = tools.getByRole('checkbox');
  await expect(all).toBeChecked();
  await all.click();
  await expect(headers).toHaveCount(1);
  await all.click();
  await expect(headers).toHaveCount(shown);

  // The switch works with the keyboard: Space turns the pivot on and off.
  const pivotMode = grid.locator('[part~="side-switch"]');
  await pivotMode.focus();
  await page.keyboard.press('Space');
  await expect(pivotMode).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toContainText('Pivot mode: {"rows":[{"column":"country"}]');
  expect(await read(grid, (element) => element.pivot !== null)).toBe(true);
  await page.keyboard.press('Space');
  await expect(pivotMode).toHaveAttribute('aria-checked', 'false');
  await expect(status(page)).toHaveText('Pivot mode is off: the rows are shown');
});

test('a range over date cells shows Dates, Earliest and Latest in the status bar, and no sum', async ({
  page,
}) => {
  const grid = await openMoreStory(page, 'date-range-status');
  const item = (name: string) => grid.locator(`[part~="status-item"][data-item="${name}"]`);

  // Pointer: from the first Placed cell to the last Shipped cell.
  await cell(grid, 0, 'placed').click();
  await cell(grid, 3, 'shipped').click({ modifiers: ['Shift'] });
  await expect(item('dates')).toHaveText('Dates: 7');
  await expect(item('earliest')).toHaveText('Earliest: Feb 27, 2024');
  await expect(item('latest')).toHaveText('Latest: Mar 15, 2024');
  await expect(item('sum')).toHaveCount(0);
  await expect(item('avg')).toHaveCount(0);
  await expect(status(page)).toHaveText(
    '8 cells: 0 numbers (sum none), 7 dates from 2024-02-27 to 2024-03-15',
  );

  // Keyboard: two columns further, over Paid to Total. The numbers are those of Total.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(item('sum')).toHaveText('Sum: 500.5');
  await expect(item('count')).toHaveText('Count: 4');
  await expect(item('dates')).toHaveText('Dates: 7');

  // Two cells of Placed: the later row holds the earlier date.
  await cell(grid, 2, 'placed').click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(item('dates')).toHaveText('Dates: 2');
  await expect(item('earliest')).toHaveText('Earliest: Mar 8, 2024');
  await expect(item('latest')).toHaveText('Latest: Mar 11, 2024');
  await expect(item('sum')).toHaveCount(0);
});
