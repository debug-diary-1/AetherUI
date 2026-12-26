import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * End-to-end flows for the <ae-grid> tool stories ("Components / Grid Tools"), with a
 * real keyboard and pointer. Each flow starts from the state the story's play function
 * leaves behind, which the story describes.
 */

type RowId = string | number | null;

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filteredRowCount: number;
  totalRowCount: number;
  pendingCount: number;
  data: Record<string, unknown>[];
  notes: { rowId: RowId; columnId: string; text: string }[];
  find: { query: string } | null;
  pivot: unknown;
  group: { column: string }[];
  advancedFilter: { op: string; conditions: unknown[] } | null;
  activeCell: { rowIndex: number; rowId: RowId; columnId: string } | null;
  getRow(index: number): { rowId: RowId; data: Record<string, unknown> | null } | null;
  getCellElement(index: number, columnId: string): HTMLElement | null;
  getPivotColumns(): { id: string; kind: string }[];
}

async function openToolStory(page: Page, story: string): Promise<Locator> {
  await page.goto(`/iframe.html?id=components-grid-tools--${story}&viewMode=story`);
  // Start only when the story's play function is done, so a flow never races it.
  await page.waitForFunction(() => {
    const preview = (
      window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }
    ).__STORYBOOK_PREVIEW__;
    const phase = preview?.currentRender?.phase;
    return phase === 'completed' || phase === 'finished';
  });
  await expect(page.locator('body.sb-show-errordisplay')).toHaveCount(0);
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

const column = (grid: Locator, columnId: string, rows: number[]) =>
  read(
    grid,
    (element, [id, indices]) => indices.map((index) => element.getRow(index)?.data?.[id]),
    [columnId, rows] as [string, number[]],
  );

const status = (page: Page) => page.locator('[data-grid-status]');
const menu = (grid: Locator) => grid.locator('[part~="context-menu"]');
const menuItem = (grid: Locator, name: string) =>
  menu(grid).getByRole('menuitem', { name, exact: true });

test('a right click opens the cell menu, and its items act on that cell', async ({ page }) => {
  const grid = await openToolStory(page, 'context-menu');
  const row = await read(grid, (element) => element.getRow(3)!.data!);

  // The menu opens at the cell under the pointer, which becomes the active cell.
  await cell(grid, 3, 'country').click({ button: 'right' });
  await expect(menu(grid)).toBeVisible();
  expect(await read(grid, (element) => element.activeCell)).toMatchObject({
    rowIndex: 3,
    columnId: 'country',
  });

  // A custom item is reported with the row and the column; nothing else happens.
  await menuItem(grid, 'Open order').click();
  await expect(menu(grid)).toHaveCount(0);
  await expect(status(page)).toHaveText(
    `Custom item “open-order” on order ${row.id}, column country (${row.country})`,
  );

  // A built-in item works on the cell: filter the column by its value, then clear it.
  await cell(grid, 3, 'country').click({ button: 'right' });
  await menuItem(grid, 'Filter by this value').click();
  await idle(grid);
  const kept = await read(
    grid,
    (element, country) => element.data.filter((item) => item.country === country).length,
    row.country,
  );
  expect(await read(grid, (element) => element.filteredRowCount)).toBe(kept);
  await cell(grid, 0, 'country').click({ button: 'right' });
  await menuItem(grid, "Clear this column's filter").click();
  await idle(grid);
  expect(await read(grid, (element) => element.filteredRowCount)).toBe(40);

  // Escape closes the menu and the focus is on the cell again.
  await cell(grid, 2, 'city').click({ button: 'right' });
  await expect(menu(grid)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(grid)).toHaveCount(0);
  await expect(cell(grid, 2, 'city')).toBeFocused();

  // Shift+right click is left to the browser: the grid's menu stays away.
  await cell(grid, 2, 'city').click({ button: 'right', modifiers: ['Shift'] });
  await expect(menu(grid)).toHaveCount(0);
});

test('Ctrl+F finds text in the cells, and Enter walks the matches', async ({ page }) => {
  const grid = await openToolStory(page, 'find');
  const matches = await read(grid, (element) =>
    element.data.flatMap((row, index) => (row.city === 'Bergen' ? [index] : [])),
  );
  expect(matches.length).toBeGreaterThan(2);

  await cell(grid, 0, 'customer').click();
  await page.keyboard.press('Control+f');
  const bar = grid.locator('[part~="find-bar"]');
  await expect(bar).toBeVisible();
  await expect(grid.locator('[part~="find-input"]')).toBeFocused();

  // Typing counts the matches and goes to the first one, which is marked.
  await page.keyboard.type('bergen');
  await expect(grid.locator('[part~="find-count"]')).toHaveText(`1 of ${matches.length}`);
  expect(await read(grid, (element) => element.activeCell)).toMatchObject({
    rowIndex: matches[0],
    columnId: 'city',
  });
  await expect(grid.locator('mark[part~="find-current"]')).toHaveText('Bergen');

  // Enter and F3 go on, Shift+Enter goes back; the last match wraps to the first.
  await page.keyboard.press('Enter');
  await expect(grid.locator('[part~="find-count"]')).toHaveText(`2 of ${matches.length}`);
  await page.keyboard.press('F3');
  await expect(grid.locator('[part~="find-count"]')).toHaveText(`3 of ${matches.length}`);
  await page.keyboard.press('Shift+Enter');
  await expect(grid.locator('[part~="find-count"]')).toHaveText(`2 of ${matches.length}`);
  expect(await read(grid, (element) => element.activeCell?.rowIndex)).toBe(matches[1]);

  // Escape ends the find and returns to the cell of the match.
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(grid.locator('mark')).toHaveCount(0);
  expect(await read(grid, (element) => element.find)).toBeNull();
  await expect(cell(grid, matches[1], 'city')).toBeFocused();
});

test('a note shows when the pointer rests on its cell, and is added and deleted', async ({
  page,
}) => {
  const grid = await openToolStory(page, 'notes');

  // The popover comes after a short rest and goes when the pointer leaves.
  await cell(grid, 4, 'customer').hover();
  const note = grid.locator('[part~="note"]');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('Prefers delivery before noon');
  await cell(grid, 8, 'status').hover();
  await expect(note).toHaveCount(0);

  // Shift+F2 opens the editor at the active cell; Save writes the note.
  await cell(grid, 0, 'customer').click();
  await page.keyboard.press('Shift+F2');
  const editor = grid.locator('[part~="note-editor"]');
  await expect(editor).toBeVisible();
  await page.keyboard.type('Rush order');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toHaveCount(0);
  await expect(cell(grid, 0, 'customer')).toHaveAttribute('aria-description', 'Note: Rush order');
  expect(await read(grid, (element) => element.notes.at(-1)?.text)).toBe('Rush order');
  await expect(status(page)).toContainText('Note added');

  // The cell menu deletes it without the editor.
  await cell(grid, 0, 'customer').click({ button: 'right' });
  await menuItem(grid, 'Delete note').click();
  await expect(cell(grid, 0, 'customer')).not.toHaveAttribute('data-note');
  await expect(status(page)).toContainText('Note deleted');
});

test('dragging the fill handle continues a series, and one undo takes it back', async ({
  page,
}) => {
  const grid = await openToolStory(page, 'fill-handle');
  const before = await column(grid, 'planned', [0, 1, 2, 3, 4]);
  expect(before.slice(0, 2)).toEqual([12, 8]);

  // Select 12 and 8, then drag the square at their corner three rows down.
  await cell(grid, 0, 'planned').click();
  await cell(grid, 1, 'planned').click({ modifiers: ['Shift'] });
  const handle = grid.locator('[part~="fill-handle"]');
  await expect(handle).toBeVisible();
  const from = (await handle.boundingBox())!;
  const to = (await cell(grid, 4, 'planned').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await expect(grid.locator('[part~="fill-preview"]')).toBeVisible();
  await page.mouse.up();
  await idle(grid);

  // The step of minus four goes on.
  expect(await column(grid, 'planned', [0, 1, 2, 3, 4])).toEqual([12, 8, 4, 0, -4]);
  await expect(status(page)).toHaveText(
    'Fill down (series, by drag): 3 cells to change, 0 skipped',
  );

  await page.keyboard.press('Control+z');
  await idle(grid);
  expect(await column(grid, 'planned', [0, 1, 2, 3, 4])).toEqual(before);
});

test('batch edits are held, can be undone, and are written when saved', async ({ page }) => {
  const grid = await openToolStory(page, 'batch-editing');
  const before = await column(grid, 'quantity', [3]);

  await cell(grid, 3, 'quantity').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect(cell(grid, 3, 'quantity')).toHaveAttribute('data-pending', '');
  await expect(cell(grid, 3, 'quantity')).toHaveText('7');
  await expect(status(page)).toHaveText('1 pending change');
  // The data does not have it yet.
  expect(await column(grid, 'quantity', [3])).toEqual(before);

  // Undo walks the held steps.
  await page.keyboard.press('Control+z');
  await expect(cell(grid, 3, 'quantity')).not.toHaveAttribute('data-pending');
  expect(await read(grid, (element) => element.pendingCount)).toBe(0);
  await page.keyboard.press('Control+y');
  await expect(cell(grid, 3, 'quantity')).toHaveAttribute('data-pending', '');

  await page.getByRole('button', { name: 'Save changes' }).click();
  await idle(grid);
  expect(await column(grid, 'quantity', [3])).toEqual([7]);
  await expect(cell(grid, 3, 'quantity')).not.toHaveAttribute('data-pending');
  await expect(status(page)).toHaveText('No pending changes (commit)');
});

test('a searchable dropdown, its dependent list and the calendar work with the pointer', async ({
  page,
}) => {
  const grid = await openToolStory(page, 'richer-editors');
  const option = (name: string) => grid.locator('[part~="editor-option"]', { hasText: name });

  // Type to search, press a choice to take it.
  await cell(grid, 2, 'country').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('aus');
  await expect(grid.locator('[part~="editor-option"]')).toHaveCount(1);
  await option('Austria').click();
  await idle(grid);
  expect(await column(grid, 'country', [2])).toEqual(['Austria']);

  // The city list now offers that country's cities.
  await cell(grid, 2, 'city').click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(grid.locator('[part~="editor-option"]')).toHaveText(['Vienna', 'Graz']);
  await option('Graz').click();
  await idle(grid);
  expect(await column(grid, 'city', [2])).toEqual(['Graz']);

  // The calendar opens from the button after the date field; a press on a day chooses it.
  await cell(grid, 2, 'due').dblclick();
  await grid.locator('[part~="editor-calendar-button"]').click();
  const calendar = grid.locator('[part~="editor-calendar"]');
  await expect(calendar).toBeVisible();
  await expect(grid.locator('[part~="calendar-title"]')).toHaveText('March 2024');
  await calendar.getByRole('gridcell', { name: 'Wednesday, March 20, 2024' }).click();
  await expect(calendar).toBeHidden();
  await expect(grid.locator('[part~="editor-input"]')).toHaveValue('2024-03-20');
  await page.keyboard.press('Enter');
  await idle(grid);
  expect(await column(grid, 'due', [2])).toEqual(['2024-03-20']);
  await expect(cell(grid, 2, 'due')).toHaveText('Mar 20, 2024');
});

test('a button cell reports its action and a link cell is a real link', async ({ page }) => {
  const grid = await openToolStory(page, 'cell-displays');

  await cell(grid, 1, 'open').getByRole('button', { name: 'Open' }).click();
  await expect(status(page)).toHaveText('Action “open-project” on p-2 (column open)');
  // Space presses the button of the active cell too.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(status(page)).toHaveText('Action “open-project” on p-3 (column open)');

  const link = cell(grid, 0, 'name').getByRole('link', { name: 'Harbour crane' });
  await expect(link).toHaveAttribute('href', 'https://example.com/projects/harbour-crane');
  await expect(link).toHaveAttribute('rel', /noopener/);
  // An address that is not http, https or mailto stays text.
  await expect(cell(grid, 3, 'name').getByRole('link')).toHaveCount(0);
  await expect(cell(grid, 1, 'progress').getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '15',
  );
});

test('a calculated column follows an edit of its inputs', async ({ page }) => {
  const grid = await openToolStory(page, 'calculated-columns');
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  // Corner boards: 3.20 × 150 with no discount.
  await expect(cell(grid, 1, 'net')).toHaveText(usd.format(480));
  await expect(cell(grid, 1, 'size')).toHaveText('small');
  await cell(grid, 1, 'price').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await idle(grid);
  await expect(cell(grid, 1, 'net')).toHaveText(usd.format(600));
  await expect(cell(grid, 1, 'size')).toHaveText('large');
  await expect(cell(grid, 1, 'unit')).toHaveText(usd.format(4));

  // A calculated cell cannot be edited.
  await cell(grid, 1, 'net').dblclick();
  await expect(grid.locator('[part~="editor"]')).toHaveCount(0);
});

test('an expression typed in the advanced filter bar filters the rows', async ({ page }) => {
  const grid = await openToolStory(page, 'advanced-filter');
  const input = grid.locator('[part~="advanced-filter-input"]');
  const passing = await read(
    grid,
    (element) =>
      element.data.filter((row) => row.country === 'Norway' && row.status !== 'Open').length,
  );

  await input.click();
  await page.keyboard.type('[Country] = "Norway" AND NOT [Status] = "Open"');
  await page.keyboard.press('Enter');
  await idle(grid);
  expect(await read(grid, (element) => element.filteredRowCount)).toBe(passing);
  await expect(grid.locator('[part~="advanced-filter-summary"]')).toContainText(
    'Country equals "Norway"',
  );
  await expect(status(page)).toContainText(`${passing} of 200 rows · advanced filter:`);

  // The builder shows the same filter; Clear removes it.
  await grid
    .locator('[part~="advanced-filter-bar"]')
    .getByRole('button', { name: 'Edit…' })
    .click();
  const builder = grid.locator('[part~="advanced-filter-popup"]');
  await expect(builder).toBeVisible();
  await expect(builder.getByLabel('Column').first()).toHaveValue('country');
  await builder.getByRole('button', { name: 'Clear' }).click();
  await expect(builder).toHaveCount(0);
  await idle(grid);
  expect(await read(grid, (element) => element.advancedFilter)).toBeNull();
  expect(await read(grid, (element) => element.filteredRowCount)).toBe(200);
});

test('the side bar hides a column and builds a pivot with the pointer', async ({ page }) => {
  const grid = await openToolStory(page, 'side-bar');
  const tree = grid.locator('[part~="side-tree"]');

  // A press on a column in the tree hides it, another shows it again.
  const city = tree.getByRole('treeitem', { name: 'City' });
  await city.click();
  await expect(city).toHaveAttribute('aria-checked', 'false');
  await expect(grid.locator('[part~="header-cell"][data-column-id="city"]')).toHaveCount(0);
  await city.click();
  await expect(grid.locator('[part~="header-cell"][data-column-id="city"]')).toHaveCount(1);

  // The rows are grouped by country with a sum of the totals; a pivot column makes a pivot.
  expect(await read(grid, (element) => element.group)).toEqual([{ column: 'country' }]);
  await grid.getByLabel('Pivot by…').selectOption('status');
  await idle(grid);
  await expect(grid).toHaveAttribute('role', 'treegrid');
  const generated = await read(grid, (element) =>
    element.getPivotColumns().map((item) => item.kind),
  );
  expect(generated.filter((kind) => kind === 'value')).toHaveLength(4);
  await expect(page.locator('[data-grid-status]')).toContainText('Pivot: {"rows"');

  await grid.getByRole('button', { name: 'Remove Status from Pivot columns' }).click();
  await idle(grid);
  expect(await read(grid, (element) => element.pivot)).toBeNull();
  await expect(grid).toHaveAttribute('role', 'treegrid');
});
