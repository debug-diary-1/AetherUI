import { expect, test, type Locator, type Page } from '@playwright/test';
import { storyPlayed, watchStoryPlay } from './story-play';

/**
 * End-to-end flows for the <ae-grid> stories under "Components / Grid Charts": a chart on a
 * time axis, filtering the grid from a chart, and sparkline points with an x, with a real
 * pointer and keyboard. Each flow starts from the state the story's play function leaves
 * behind, which the story describes.
 */

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filters: Record<string, { kind: string; op?: string; value?: unknown }>;
  charts: { id: string; type?: string; axis?: string }[];
  view: { filters?: Record<string, unknown> };
  focusChart(id: string): boolean;
}

async function openChartStory(page: Page, story: string): Promise<Locator> {
  await watchStoryPlay(page);
  await page.goto(`/iframe.html?id=components-grid-charts--${story}&viewMode=story`);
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

const cell = (grid: Locator, rowIndex: number, columnId: string) =>
  grid.locator(`[part~="row"][aria-rowindex="${rowIndex + 2}"] [data-column-id="${columnId}"]`);
const status = (page: Page) => page.locator('[data-grid-status]');
const chart = (grid: Locator, id: string) => grid.locator(`[part~="chart"][data-chart-id="${id}"]`);
const marks = (grid: Locator, id: string) => chart(grid, id).locator('[part~="chart-mark"]');
const middle = async (mark: Locator) => {
  const box = (await mark.boundingBox())!;
  return box.x + box.width / 2;
};

test('a time axis puts dates where they are, and the buttons switch it off and on', async ({
  page,
}) => {
  const grid = await openChartStory(page, 'time-axis');
  const days = marks(grid, 'days');
  const axis = chart(grid, 'days').locator('[data-axis="time"]');
  // The story ends as a line on a time axis: seven dates.
  await expect(status(page)).toHaveText('Drawn: line, 7 dates on a time axis');
  await expect(days).toHaveCount(7);
  await expect(axis).toHaveCount(1);

  // 1 to 3 March are a day apart, 3 to 11 March eight days: eight times as far.
  const onTime = await Promise.all([0, 1, 2, 3].map((index) => middle(days.nth(index))));
  expect((onTime[3] - onTime[2]) / (onTime[1] - onTime[0])).toBeCloseTo(8, 0);

  // The pointer on a point shows its date as the column writes it.
  await days.nth(3).hover();
  await expect(chart(grid, 'days').locator('[part~="chart-tooltip"]')).toContainText(
    'Mar 11, 2024',
  );

  // Side by side: the same distance between all neighbours, and the row without a day is back.
  await page.getByRole('button', { name: 'Side by side', exact: true }).click();
  await expect(status(page)).toHaveText('Drawn: line, 8 categories side by side');
  await expect(axis).toHaveCount(0);
  const even = await Promise.all([0, 1, 2, 3].map((index) => middle(days.nth(index))));
  expect((even[3] - even[2]) / (even[1] - even[0])).toBeCloseTo(1, 1);
  expect(await read(grid, (element) => element.charts[0].axis)).toBeUndefined();

  // Back on the time axis, as columns.
  await page.getByRole('button', { name: 'On a time axis', exact: true }).click();
  await expect(status(page)).toHaveText('Drawn: line, 7 dates on a time axis');
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await expect(status(page)).toHaveText('Drawn: column, 7 dates on a time axis');
  await expect(days).toHaveCount(7);
  const columns = await Promise.all([0, 1, 2, 3].map((index) => middle(days.nth(index))));
  expect((columns[3] - columns[2]) / (columns[1] - columns[0])).toBeCloseTo(8, 0);
});

test('a click on a bar filters the grid, the other chart follows, and Clear takes it away', async ({
  page,
}) => {
  const grid = await openChartStory(page, 'cross-filter');
  const line = (id: string) => chart(grid, id).locator('[part~="chart-filter"]');
  // The story ends without a filter.
  await expect(status(page)).toHaveText('No filter: 24 of 24 rows (user)');
  await expect(marks(grid, 'regions')).toHaveCount(4);

  // Pointer: the bar of West.
  await marks(grid, 'regions').nth(3).click();
  await expect(status(page)).toHaveText('Filtered to region = West: 6 of 24 rows (user)');
  await idle(grid);
  expect(await read(grid, (element) => element.filters)).toEqual({
    region: { kind: 'text', op: 'equals', value: 'West', caseSensitive: true },
  });
  await expect(cell(grid, 0, 'region')).toHaveText('West');
  await expect(line('regions')).toContainText('The grid is filtered to West.');
  // All four regions stay; the one in the filter says so, the others are marked as outside.
  await expect(marks(grid, 'regions')).toHaveCount(4);
  await expect(marks(grid, 'regions').nth(3)).toHaveAttribute('data-selected', 'true');
  await expect(marks(grid, 'regions').nth(3)).toHaveAccessibleName(
    /^West, Sales: .* \(in the filter\)$/,
  );
  await expect(marks(grid, 'regions').nth(0)).toHaveAttribute('data-selected', 'false');
  // The months chart draws the months of West: its January is the first row's sales.
  const january = await cell(grid, 0, 'sales').innerText();
  await expect(marks(grid, 'months').nth(0)).toHaveAccessibleName(`Jan, Sales: ${january}`);

  // Another bar replaces the filter of that column.
  await marks(grid, 'regions').nth(1).click();
  await expect(status(page)).toHaveText('Filtered to region = South: 6 of 24 rows (user)');
  await expect(line('regions')).toContainText('The grid is filtered to South.');

  // Clear filter under the chart.
  await chart(grid, 'regions').getByRole('button', { name: 'Clear filter', exact: true }).click();
  await expect(status(page)).toHaveText('No filter: 24 of 24 rows (user)');
  await expect(line('regions')).toBeHidden();
  await idle(grid);
  expect(await read(grid, (element) => element.rowCount)).toBe(24);
});

test('Enter and Space on a point of a chart filter the grid, and the same point clears it', async ({
  page,
}) => {
  const grid = await openChartStory(page, 'cross-filter');
  const tip = chart(grid, 'months').locator('[part~="chart-tooltip"]');
  const plot = chart(grid, 'months').locator('[part~="chart-plot"]');

  // The plot is one tab stop; the arrow keys walk its points.
  await plot.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tip).toContainText('Jan');
  await page.keyboard.press('End');
  await expect(tip).toContainText('Jun');

  // Enter filters to the point the keyboard is on, and the keyboard stays in the plot.
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Filtered to month = Jun: 4 of 24 rows (user)');
  await expect(plot).toBeFocused();
  await expect(chart(grid, 'months').locator('[part~="chart-filter"]')).toContainText(
    'The grid is filtered to Jun.',
  );
  await idle(grid);
  expect(await read(grid, (element) => element.view.filters)).toEqual({
    month: { kind: 'text', op: 'equals', value: 'Jun', caseSensitive: true },
  });

  // Space on another point replaces it; Space on the same point takes it away.
  await page.keyboard.press('Home');
  await expect(tip).toContainText('Jan');
  await page.keyboard.press('Space');
  await expect(status(page)).toHaveText('Filtered to month = Jan: 4 of 24 rows (user)');
  await page.keyboard.press('Space');
  await expect(status(page)).toHaveText('No filter: 24 of 24 rows (user)');
  await expect(plot).toBeFocused();
});

test('a sparkline of points with an x names the point under the pointer by its x', async ({
  page,
}) => {
  const grid = await openChartStory(page, 'sparkline-points');
  const tip = grid.locator('[part~="sparkline-tooltip"]');
  const point = async (rowIndex: number, columnId: string, share: number) => {
    const box = (await cell(grid, rowIndex, columnId)
      .locator('[part~="cell-sparkline"]')
      .boundingBox())!;
    await page.mouse.move(box.x + box.width * share, box.y + box.height / 2);
  };

  // Names: the bars of the weekdays.
  await point(0, 'week', 0.3);
  await expect(tip).toHaveText('Tue: 8 (highest)');

  // A time axis: 9 January stands at 40 % of the width, 21 January at the end.
  await point(0, 'load', 0.4);
  await expect(tip).toHaveText('Jan 9, 2024: 140 (highest)');
  await point(0, 'load', 0.98);
  await expect(tip).toHaveText('Jan 21, 2024: 110 (last)');
  // Between 9 and 21 January there is no point: the nearest one is shown.
  await point(0, 'load', 0.62);
  await expect(tip).toHaveText('Jan 9, 2024: 140 (highest)');

  // A number axis, given out of order in the data: x 2 stands at 20 % of the width.
  await point(1, 'depth', 0.2);
  await expect(tip).toHaveText('2: 3');
  await point(1, 'depth', 0.98);
  await expect(tip).toHaveText('10: 2 (last, lowest)');

  // The keyboard walks the points in the order of x.
  await cell(grid, 1, 'service').click();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.press('Alt+Home');
  await expect(tip).toHaveText('0: 6 (first, highest)');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(tip).toHaveText('2: 3');
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
});
