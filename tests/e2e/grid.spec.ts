import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * End-to-end flows for <ae-grid> through the published Storybook surface, with a
 * real keyboard and pointer. The stories' own play functions cover the same
 * behaviour with synthetic events; these flows add what only a browser can do:
 * the tab order, pointer hit targets and file downloads.
 */

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filteredRowCount: number;
  totalRowCount: number;
  sort: { column: string; direction: string }[];
  filters: Record<string, unknown>;
  activeCell: { rowIndex: number; rowId: string | number | null; columnId: string } | null;
  getRow(index: number): {
    rowId: string | number | null;
    data: Record<string, unknown> | null;
    group?: { expanded: boolean; childCount: number; text: string };
  } | null;
  getRowKind(index: number): string | null;
}

/** Opens a grid story and waits until its play function and the grid have settled. */
async function openGridStory(page: Page, story: string, globals = ''): Promise<Locator> {
  await page.goto(
    `/iframe.html?id=components-grid--${story}&viewMode=story${globals ? `&globals=${globals}` : ''}`,
  );
  // Every grid story has a play function that drives the grid. Start only when it
  // is done, so a flow never races it and always begins from the documented state.
  await page.waitForFunction(() => {
    const preview = (
      window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }
    ).__STORYBOOK_PREVIEW__;
    const phase = preview?.currentRender?.phase;
    return phase === 'completed' || phase === 'finished';
  });
  await expect(page.locator('body.sb-show-errordisplay')).toHaveCount(0);
  const grid = page.locator('#storybook-root ae-grid');
  await expect(grid).toBeVisible();
  await idle(grid);
  return grid;
}

const idle = (grid: Locator) => grid.evaluate((element) => (element as GridElement).whenIdle());

const read = <T>(grid: Locator, reader: (grid: GridElement) => T) =>
  grid.evaluate(reader as (element: Element) => T);

/** Role and position of the element that has DOM focus, looking through shadow roots. */
const focused = (page: Page) =>
  page.evaluate(() => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return {
      role: element?.getAttribute('role') ?? null,
      column: element?.getAttribute('data-column-id') ?? null,
      rowIndex: element?.closest('[part~="row"]')?.getAttribute('aria-rowindex') ?? null,
      text: element?.textContent?.trim() ?? '',
    };
  });

test('grid is a single tab stop with arrow-key navigation', async ({ page }) => {
  const grid = await openGridStory(page, 'keyboard-and-aria');
  const activeCell = () => read(grid, (element) => element.activeCell);

  // The story leaves the first body cell active. Tab from the button before the
  // grid lands on that cell, not on a header, a menu button or another cell.
  await page.getByRole('button', { name: 'Before the grid' }).focus();
  await page.keyboard.press('Tab');
  expect(await focused(page)).toMatchObject({ role: 'gridcell', column: 'id', rowIndex: '2' });

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect(await activeCell()).toMatchObject({ rowIndex: 2, rowId: 1003, columnId: 'customer' });
  expect(await focused(page)).toMatchObject({
    role: 'gridcell',
    column: 'customer',
    rowIndex: '4',
  });

  // The last row is far outside the rendered window; focus follows it there.
  await page.keyboard.press('Control+End');
  await idle(grid);
  expect(await activeCell()).toMatchObject({ rowIndex: 59, rowId: 1060, columnId: 'paid' });
  expect(await focused(page)).toMatchObject({ role: 'gridcell', column: 'paid', rowIndex: '61' });

  // Tab leaves the grid in one step; Shift+Tab returns to the same cell.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'After the grid' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toMatchObject({ role: 'gridcell', column: 'paid', rowIndex: '61' });

  // ArrowUp from the first row reaches the header row.
  await page.keyboard.press('Control+Home');
  await idle(grid);
  await page.keyboard.press('ArrowUp');
  expect(await focused(page)).toMatchObject({ role: 'columnheader', column: 'id' });
  expect(await activeCell()).toMatchObject({ rowIndex: -1, columnId: 'id' });
});

test('grid sorts when a header is clicked', async ({ page }) => {
  const grid = await openGridStory(page, 'basic');
  const header = (column: string) =>
    grid.locator(`[part~="header-cell"][data-column-id="${column}"]`);
  const totals = () =>
    read(grid, (element) =>
      Array.from({ length: element.rowCount }, (_, index) => element.getRow(index)!.data!.total),
    ) as Promise<number[]>;
  const ascending = (values: number[]) => values.toSorted((a, b) => a - b);

  await expect(header('total')).toHaveAttribute('aria-sort', 'none');
  const unsorted = await totals();
  expect(unsorted).not.toEqual(ascending(unsorted));

  await header('total').locator('[part~="header-label"]').click();
  await idle(grid);
  await expect(header('total')).toHaveAttribute('aria-sort', 'ascending');
  expect(await read(grid, (element) => element.sort)).toEqual([
    { column: 'total', direction: 'asc' },
  ]);
  expect(await totals()).toEqual(ascending(unsorted));
  // The first rendered row shows the smallest total.
  await expect(
    grid.locator('[part~="row"][aria-rowindex="2"] [data-column-id="total"]'),
  ).toHaveText(
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
      Math.min(...unsorted),
    ),
  );

  await header('total').locator('[part~="header-label"]').click();
  await idle(grid);
  await expect(header('total')).toHaveAttribute('aria-sort', 'descending');
  expect(await totals()).toEqual(ascending(unsorted).toReversed());

  // Shift+click adds a second sort key and keeps the first.
  await header('country')
    .locator('[part~="header-label"]')
    .click({ modifiers: ['Shift'] });
  await idle(grid);
  expect(await read(grid, (element) => element.sort)).toEqual([
    { column: 'total', direction: 'desc' },
    { column: 'country', direction: 'asc' },
  ]);

  // A third click on the first column clears the sort.
  await header('total').locator('[part~="header-label"]').click();
  await idle(grid);
  await expect(header('total')).toHaveAttribute('aria-sort', 'none');
  expect(await totals()).toEqual(unsorted);
});

test('grid filters through the filter row', async ({ page }) => {
  const grid = await openGridStory(page, 'column-tools');
  const counts = () =>
    read(grid, (element) => ({ shown: element.filteredRowCount, all: element.totalRowCount }));

  // The story's play function leaves "ber" in the City filter.
  const cityFilter = grid.locator('[data-column-id="city"] [part~="filter-input"]');
  await expect(cityFilter).toHaveValue('ber');
  const filtered = await counts();
  expect(filtered.shown).toBeLessThan(filtered.all);

  // Emptying a filter-row control removes that filter.
  await cityFilter.fill('');
  await cityFilter.press('Enter');
  await idle(grid);
  expect(await read(grid, (element) => element.filters)).toEqual({});
  expect((await counts()).shown).toBe(filtered.all);

  // The number control of the filter row understands a small syntax.
  const totalFilter = grid.locator('[data-column-id="total"] [part~="filter-input"]');
  await totalFilter.fill('>= 1500');
  await totalFilter.press('Enter');
  await idle(grid);
  expect(await read(grid, (element) => element.filters)).toEqual({
    total: { kind: 'number', op: 'gte', value: 1500 },
  });
  const expensive = await counts();
  expect(expensive.shown).toBeGreaterThan(0);
  expect(expensive.shown).toBeLessThan(expensive.all);
  await expect(grid.locator('[part~="header-cell"][data-column-id="total"]')).toHaveAttribute(
    'data-filtered',
    '',
  );
});

test('grid edits a cell, rejects an invalid value and undoes the write', async ({ page }) => {
  const grid = await openGridStory(page, 'editing');
  const cell = grid.locator('[part~="row"][aria-rowindex="4"] [data-column-id="quantity"]');
  const editor = grid.locator('[part~="editor-input"]');
  const quantity = () => read(grid, (element) => element.getRow(2)!.data!.quantity);
  const original = (await quantity()) as number;
  await expect(cell).toHaveText(String(original));

  // A double click opens the one editor of the grid inside the cell.
  await cell.dblclick();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(String(original));
  await expect(editor).toHaveAttribute('aria-required', 'true');

  // The column's rule is min 1: 0 is refused, the editor stays open and explains.
  await editor.fill('0');
  await page.keyboard.press('Enter');
  await expect(editor).toHaveAttribute('aria-invalid', 'true');
  await expect(grid.locator('[part~="editor-message"]')).toBeVisible();
  expect(await quantity()).toBe(original);

  // A valid value is committed with Enter, written into the data and shown.
  const next = original === 12 ? 13 : 12;
  await editor.fill(String(next));
  await page.keyboard.press('Enter');
  await idle(grid);
  await expect(editor).toHaveCount(0);
  await expect(cell).toHaveText(String(next));
  expect(await quantity()).toBe(next);
  // Enter moved the active cell one row down and focus is back on a cell.
  expect(await read(grid, (element) => element.activeCell)).toMatchObject({
    rowIndex: 3,
    columnId: 'quantity',
  });
  expect(await focused(page)).toMatchObject({ role: 'gridcell', column: 'quantity' });
  await expect(page.locator('[data-grid-status]')).toContainText('written by the grid');

  // Ctrl+Z on a cell undoes the write; the Redo button repeats it.
  await page.keyboard.press('Control+z');
  await idle(grid);
  await expect(cell).toHaveText(String(original));
  await page.getByRole('button', { name: 'Redo' }).click();
  await idle(grid);
  await expect(cell).toHaveText(String(next));
  await page.getByRole('button', { name: 'Undo' }).click();
  await idle(grid);
  expect(await quantity()).toBe(original);

  // A row whose `locked` field is true does not open an editor.
  const locked = grid.locator('[part~="row"][aria-rowindex="6"] [data-column-id="quantity"]');
  await expect(locked).toHaveAttribute('aria-readonly', 'true');
  await locked.dblclick();
  await expect(editor).toHaveCount(0);
});

test('grid groups open and close with the pointer and the keyboard', async ({ page }) => {
  const grid = await openGridStory(page, 'grouping-and-aggregates');
  const row = (index: number) => grid.locator(`[part~="row"][aria-rowindex="${index + 2}"]`);
  const rowCount = () => read(grid, (element) => element.rowCount);
  const group = (index: number) =>
    grid.evaluate((element, position) => (element as GridElement).getRow(position)!.group!, index);

  await expect(grid).toHaveAttribute('role', 'treegrid');
  // A known starting point: every group closed.
  await page.getByRole('button', { name: 'Collapse all' }).click();
  await idle(grid);
  const collapsed = await rowCount();
  await expect(row(0)).toHaveAttribute('aria-expanded', 'false');
  await expect(row(0)).toHaveAttribute('aria-level', '1');
  expect(await read(grid, (element) => element.getRowKind(element.rowCount - 1))).toBe('total');

  // The chevron toggles on press.
  const first = await group(0);
  await row(0).locator('[part~="group-toggle"]').click();
  await idle(grid);
  await expect(row(0)).toHaveAttribute('aria-expanded', 'true');
  expect(await rowCount()).toBe(collapsed + first.childCount);
  await expect(row(1)).toHaveAttribute('aria-level', '2');

  // Enter on the focused subgroup row opens it and shows its orders.
  const city = await group(1);
  await row(1).click();
  await page.keyboard.press('Enter');
  await idle(grid);
  await expect(row(1)).toHaveAttribute('aria-expanded', 'true');
  expect(await rowCount()).toBe(collapsed + first.childCount + city.childCount);
  expect(await read(grid, (element) => element.getRowKind(2))).toBe('data');
  await expect(row(2)).toHaveAttribute('aria-level', '3');

  // ArrowLeft closes the subgroup again, and Collapse all closes the rest.
  await page.keyboard.press('ArrowLeft');
  await idle(grid);
  await expect(row(1)).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Collapse all' }).click();
  await idle(grid);
  expect(await rowCount()).toBe(collapsed);
});

test('grid exports the current view as a CSV download', async ({ page }) => {
  const grid = await openGridStory(page, 'ranges-copy-and-export');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('orders.csv');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const records = Buffer.concat(chunks).toString('utf8').trimEnd().split('\r\n');
  expect(records[0]).toBe('Order,Customer,Country,City,Status,Placed,Qty,Total,Paid');
  expect(records).toHaveLength((await read(grid, (element) => element.rowCount)) + 1);
  await expect(page.locator('[data-grid-status]')).toContainText('Exported CSV: 80 rows');
});

for (const theme of ['light', 'dark']) {
  test(`grid follows the ${theme} theme tokens`, async ({ page }) => {
    const grid = await openGridStory(page, 'basic', `theme:${theme}`);
    await expect(grid).toHaveCSS(
      'background-color',
      theme === 'dark' ? 'rgb(17, 24, 39)' : 'rgb(255, 255, 255)',
    );
    await expect(grid.locator('[part~="row"][aria-rowindex="2"] [part~="cell"]').first()).toHaveCSS(
      'color',
      theme === 'dark' ? 'rgb(249, 250, 251)' : 'rgb(17, 24, 39)',
    );
  });
}
