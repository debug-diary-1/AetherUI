import { expect, test, type Locator, type Page } from '@playwright/test';
import { storyPlayed, watchStoryPlay } from './story-play';

/**
 * End-to-end flows for the <ae-grid> stories under "Components / Grid Components": code a
 * page registered for an editor, a filter panel, a header, a tool panel, a menu item and
 * the overlays, used with a real keyboard and pointer. Every story ends with its switch
 * on; a flow that turns it off checks that the built-in part takes over.
 */

type RowId = string | number | null;

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filteredRowCount: number;
  data: Record<string, unknown>[];
  filters: Record<string, { kind: string; name?: string; model?: unknown }>;
  sort: { column: string; direction: string }[];
  getRow(index: number): { rowId: RowId; data: Record<string, unknown> | null } | null;
}

async function openComponentStory(page: Page, story: string): Promise<Locator> {
  await watchStoryPlay(page);
  await page.goto(`/iframe.html?id=components-grid-components--${story}&viewMode=story`);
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

const status = (page: Page) => page.locator('[data-grid-status]');
const switchOff = (page: Page) =>
  page.getByRole('button', { name: 'Switch off', exact: true }).click();

test('a registered cell editor commits through the grid, and the text field takes over when it is switched off', async ({
  page,
}) => {
  const grid = await openComponentStory(page, 'cell-editor');
  const priority = (rowIndex: number) =>
    read(grid, (element, index) => element.getRow(index)?.data?.priority, rowIndex);
  const custom = grid.locator('[part~="editor-custom"]');
  expect(await priority(1)).toBe('Normal');

  // A double click opens the registered editor; a press on a choice commits it.
  await cell(grid, 1, 'priority').dblclick();
  await expect(custom).toBeVisible();
  await expect(custom.getByRole('button', { name: 'Normal' })).toBeFocused();
  await custom.getByRole('button', { name: 'High' }).click();
  await expect(custom).toHaveCount(0);
  await expect(cell(grid, 1, 'priority')).toHaveText('High');
  expect(await priority(1)).toBe('High');

  // Escape cancels, and Ctrl+Z undoes the commit as one step.
  await cell(grid, 1, 'priority').click();
  await page.keyboard.press('F2');
  await expect(custom).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(custom).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cell(grid, 1, 'priority')).toHaveText('Normal');

  // Switched off: the same column opens the grid's text field, under the same rules.
  await switchOff(page);
  await cell(grid, 1, 'priority').dblclick();
  const input = grid.locator('[part~="editor-input"]');
  await expect(input).toBeFocused();
  await expect(custom).toHaveCount(0);
  await input.fill('Urgent');
  await page.keyboard.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill('Low');
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  expect(await priority(1)).toBe('Low');
});

test('a registered filter panel applies a built-in filter, which stays when it is switched off', async ({
  page,
}) => {
  const grid = await openComponentStory(page, 'filter');
  const totals = (await read(grid, (element) => element.data.map((row) => row.total))) as number[];
  const under = totals.filter((total) => total < 500).length;
  expect(under).toBeGreaterThan(0);
  const openPanel = async () => {
    await grid
      .locator('[part~="header-cell"][data-column-id="total"] [part~="header-menu-button"]')
      .click();
    await grid.getByRole('menuitem', { name: 'Filter…', exact: true }).click();
  };

  // The column menu opens the registered panel.
  await openPanel();
  const custom = grid.locator('[part~="filter-custom"]');
  await expect(custom).toBeVisible();
  await custom.getByRole('button', { name: 'Under 500' }).click();
  await expect.poll(() => read(grid, (element) => element.filteredRowCount)).toBe(under);
  await expect(custom.getByRole('button', { name: 'Under 500' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await read(grid, (element) => element.filters.total)).toMatchObject({
    kind: 'custom',
    name: 'story-band',
    model: { band: 'Under 500' },
  });
  await page.keyboard.press('Escape');
  await expect(custom).toHaveCount(0);

  // Switched off: the rows stay filtered, and the panel is the grid's own.
  await switchOff(page);
  await idle(grid);
  expect(await read(grid, (element) => element.filteredRowCount)).toBe(under);
  await openPanel();
  await expect(grid.locator('[part~="filter-panel"]')).toBeVisible();
  await expect(custom).toHaveCount(0);
});

test('a registered header keeps the sorting of its header cell', async ({ page }) => {
  const grid = await openComponentStory(page, 'header');
  const header = grid.locator('[part~="header-cell"][data-column-id="total"]');
  const custom = header.locator('[part~="header-custom"]');
  await header.scrollIntoViewIfNeeded();
  await expect(custom).toHaveText('Total (USD)');

  await custom.click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(custom).toHaveText('Total (USD) ↑');
  await custom.click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect(custom).toHaveText('Total (USD) ↓');
  expect(await read(grid, (element) => element.sort)).toEqual([
    { column: 'total', direction: 'desc' },
  ]);

  // Switched off: the header text, with the same sort.
  await switchOff(page);
  await expect(custom).toHaveCount(0);
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect(header.locator('[part~="header-label"]')).toHaveText('Total');
});

test('a registered tool panel is a tab of the side bar and follows the grid', async ({ page }) => {
  const grid = await openComponentStory(page, 'tool-panel');
  const tab = (name: string) => grid.getByRole('tab', { name, exact: true });
  const custom = grid.locator('[part~="side-custom"]');
  await expect(tab('Summary')).toHaveAttribute('aria-selected', 'true');
  await expect(custom).toContainText('Rows shown: 200 of 200');

  // The tabs switch between the grid's panel and the registered one.
  await tab('Columns').click();
  await expect(tab('Columns')).toHaveAttribute('aria-selected', 'true');
  await expect(custom).toHaveCount(0);
  await tab('Summary').click();
  await expect(custom).toContainText('Sorted by: none');

  // The panel is told when the grid changes: sort by a header click.
  await grid.locator('[part~="header-cell"][data-column-id="customer"]').click();
  await expect(custom).toContainText('Sorted by: customer asc');
  await page.getByRole('button', { name: 'Open orders only', exact: true }).click();
  const open = await read(
    grid,
    (element) => element.data.filter((row) => row.status === 'Open').length,
  );
  await expect(custom).toContainText(`Rows shown: ${open} of 200`);

  // Switched off: the tab is gone.
  await switchOff(page);
  await expect(tab('Summary')).toHaveCount(0);
  await expect(tab('Columns')).toHaveCount(1);
});

test('a menu item with registered content is chosen like any menu item', async ({ page }) => {
  const grid = await openComponentStory(page, 'menu-item');
  const id = await read(grid, (element) => element.getRow(4)!.rowId);
  const menu = grid.locator('[part~="context-menu"]');

  await cell(grid, 4, 'customer').click({ button: 'right' });
  const custom = menu.locator('[part~="menu-custom"]');
  await expect(custom).toHaveText(`Open order #${id}`);
  await menu.getByRole('menuitem', { name: 'Open order', exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(status(page)).toHaveText(`Chosen: open-order on order ${id}`);

  // Switched off: the item shows its label and still works.
  await switchOff(page);
  await cell(grid, 5, 'customer').click({ button: 'right' });
  await expect(custom).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Open order', exact: true }).click();
  const next = await read(grid, (element) => element.getRow(5)!.rowId);
  await expect(status(page)).toHaveText(`Chosen: open-order on order ${next}`);
});

test('a registered empty overlay offers a way out, and the grid shows its own when it is switched off', async ({
  page,
}) => {
  const grid = await openComponentStory(page, 'overlays');
  const overlay = grid.locator('[part~="overlay-custom"]');
  await expect(overlay).toHaveCount(0);

  await page.getByRole('button', { name: 'Filter everything out', exact: true }).click();
  await expect(overlay).toContainText('None of the 200 orders match');
  // The button inside the overlay is the page's own and can be pressed.
  await overlay.getByRole('button', { name: 'Clear the quick filter' }).click();
  await expect(overlay).toHaveCount(0);
  expect(await read(grid, (element) => element.rowCount)).toBe(200);

  // Switched off: the grid's own empty overlay.
  await switchOff(page);
  await page.getByRole('button', { name: 'Filter everything out', exact: true }).click();
  await idle(grid);
  await expect(overlay).toHaveCount(0);
  expect(await read(grid, (element) => element.rowCount)).toBe(0);
  await expect(grid.locator('[part~="empty"]')).toHaveText('No rows to show');
});
