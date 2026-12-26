import { expect, test, type Locator, type Page } from '@playwright/test';
import { storyPlayed, watchStoryPlay } from './story-play';

/**
 * End-to-end flows for the <ae-grid> stories under "Components / Grid Server": groups, a
 * tree, a pivot, pages and details that a server computes. The stories answer the grid's
 * requests from a stand-in in the page; the flows drive the grid with a real keyboard and
 * pointer and read what was asked for. Each flow starts from the state the story's play
 * function leaves behind, which the story describes.
 */

type RowId = string | number | null;

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  sort: { column: string; direction: string }[];
  activeCell: { rowIndex: number; rowId: RowId; columnId: string } | null;
  getPage(): { page: number; pageCount: number } | null;
  getRow(index: number): {
    rowId: RowId;
    data: Record<string, unknown> | null;
    group?: { key: unknown; level: number };
    tree?: { level: number; childCount: number; expanded: boolean };
  } | null;
  getDetailElement(rowId: RowId): (HTMLElement & { rowCount: number }) | null;
}

async function openServerStory(page: Page, story: string): Promise<Locator> {
  await watchStoryPlay(page);
  await page.goto(`/iframe.html?id=components-grid-server--${story}&viewMode=story`);
  // Start only when the story's play function is done, so a flow never races it.
  await storyPlayed(page);
  const grid = page.locator('#storybook-root ae-grid').first();
  await expect(grid).toBeVisible();
  await loaded(grid);
  return grid;
}

/**
 * Nothing is on its way from the stand-in server: no row and no part of the grid is busy.
 * A flow first waits for what its action must show (a status line, an attribute), which
 * proves that the request was made, and then for this.
 */
async function loaded(grid: Locator): Promise<void> {
  await grid.evaluate((element) => (element as GridElement).whenIdle());
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect(grid.locator('[aria-busy="true"]')).toHaveCount(0);
}

const read = <T, A = undefined>(
  grid: Locator,
  reader: (grid: GridElement, argument: A) => T,
  argument?: A,
) => grid.evaluate(reader as (element: Element, argument: unknown) => T, argument);

/** A body cell by the row's index in the view and the column id. */
const cell = (grid: Locator, rowIndex: number, columnId: string) =>
  grid.locator(`[part~="row"][aria-rowindex="${rowIndex + 2}"] [data-column-id="${columnId}"]`);

const status = (page: Page) => page.locator('[data-grid-status]');

const rows = (grid: Locator) =>
  read(grid, (element) =>
    Array.from({ length: element.rowCount }, (_, index) => {
      const row = element.getRow(index);
      return {
        id: row?.rowId ?? null,
        group: row?.group ? { key: row.group.key, level: row.group.level } : null,
        tree: row?.tree ? { level: row.tree.level, expanded: row.tree.expanded } : null,
        data: row?.data ?? null,
      };
    }),
  );

test('opening a group asks the server for that level, down to its rows', async ({ page }) => {
  const grid = await openServerStory(page, 'server-groups');
  const groupRows = grid.locator('[part~="group-row"]');
  // The story ends with the top level only: one group row per country.
  const top = await rows(grid);
  const countries = top.filter((row) => row.group).map((row) => row.group!.key);
  await expect(groupRows).toHaveCount(countries.length);
  await expect(groupRows.nth(1).locator('[part~="group-label"]')).toHaveText('Country: France');

  // Pointer: the toggle of France asks for the cities of France.
  await groupRows.nth(1).locator('[part~="group-toggle"]').click();
  await expect(groupRows.nth(1)).toHaveAttribute('aria-expanded', 'true');
  await expect(status(page)).toHaveText(/^Last request: rows 0 to \d+ of France$/);
  await loaded(grid);
  const cities = (await rows(grid)).filter((row) => row.group?.level === 1);
  expect(cities.length).toBeGreaterThan(0);
  await expect(status(page)).toHaveText(`Last request: rows 0 to ${cities.length} of France`);
  await expect(groupRows.nth(2).locator('[part~="group-label"]')).toHaveText(
    `City: ${String(cities[0].group!.key)}`,
  );

  // Keyboard: ArrowRight on a city opens it, and its rows are orders of that city.
  await groupRows.nth(2).click();
  await page.keyboard.press('ArrowRight');
  await expect(status(page)).toContainText(`of France / ${String(cities[0].group!.key)}`);
  await loaded(grid);
  const first = (await rows(grid))[3];
  expect(first.group).toBeNull();
  expect(first.data).toMatchObject({ country: 'France', city: cities[0].group!.key });

  // ArrowLeft closes the city again, without a request.
  const asked = await status(page).textContent();
  await page.keyboard.press('ArrowLeft');
  await expect(groupRows.nth(2)).toHaveAttribute('aria-expanded', 'false');
  await loaded(grid);
  await expect(status(page)).toHaveText(asked!);
});

test('a tree row opens with the pointer and the keyboard, one request per parent', async ({
  page,
}) => {
  const grid = await openServerStory(page, 'server-tree');
  const names = async () => (await rows(grid)).map((row) => row.data?.name);
  // The story ends with the three top rows.
  expect(await names()).toEqual(['Europe', 'Americas', 'Asia-Pacific']);

  // Pointer: the toggle is at the start of the cell.
  const americas = (await cell(grid, 1, 'name').boundingBox())!;
  await page.mouse.click(americas.x + 14, americas.y + americas.height / 2);
  await expect(status(page)).toHaveText(/^Last request: rows 0 to \d+ under am$/);
  await loaded(grid);
  const open = await rows(grid);
  expect(open[1].tree).toEqual({ level: 0, expanded: true });
  const children = open.filter((row) => row.tree?.level === 1);
  expect(children.length).toBeGreaterThan(0);
  expect(open.slice(2, 2 + children.length)).toEqual(children);
  await expect(status(page)).toHaveText(`Last request: rows 0 to ${children.length} under am`);

  // Keyboard: ArrowRight on the first child asks for its children.
  await cell(grid, 2, 'population').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(status(page)).toContainText(`under ${String(children[0].id)}`);
  await loaded(grid);
  expect((await rows(grid))[3].tree).toEqual({ level: 2, expanded: false });

  // ArrowLeft closes it.
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => (await rows(grid)).filter((row) => row.tree?.level === 2))
    .toEqual([]);
});

test('a click on a pivot column header sends the sort to the server', async ({ page }) => {
  const grid = await openServerStory(page, 'server-pivot');
  const openColumn = 'pivot:["Open"]:total:sum';
  const header = grid.locator(`[part~="header-cell"][data-column-id='${openColumn}']`);
  await expect(header).toHaveAttribute('aria-sort', 'none');

  // The story ends in the order of the countries' names.
  expect((await rows(grid))[0].id).toBe('["Denmark"]');
  await header.click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  // The answer to the sorted request puts another country first.
  await expect.poll(async () => (await rows(grid))[0].id).not.toBe('["Denmark"]');
  await loaded(grid);
  // The rows come back in the server's order: the smallest "Open" total first.
  const values = (await rows(grid))
    .filter((row) => row.id !== 'total')
    .map((row) => row.data?.[openColumn] as number);
  expect(values.length).toBeGreaterThan(1);
  expect(values).toEqual(values.toSorted((a, b) => a - b));
  // The total row stays last.
  expect((await rows(grid)).at(-1)?.id).toBe('total');
});

test('the pager asks the server for one page at a time', async ({ page }) => {
  const grid = await openServerStory(page, 'server-pages');
  const pagerStatus = grid.locator('[part~="pager-status"]');
  await expect(pagerStatus).toHaveText('1–20 of 600');

  // Pointer: Next asks for rows 20 to 40.
  await grid.locator('[part~="pager-button"][data-go="next"]').click();
  await expect(pagerStatus).toHaveText('21–40 of 600');
  await expect(status(page)).toHaveText('Last request: rows 20 to 40 (page 2)');
  await loaded(grid);
  // The view holds the rows of the page only.
  expect(await read(grid, (element) => element.rowCount)).toBe(20);

  // Keyboard: Alt+PageDown from a cell.
  await cell(grid, 0, 'customer').click();
  await page.keyboard.press('Alt+PageDown');
  await expect(pagerStatus).toHaveText('41–60 of 600');
  await expect(status(page)).toHaveText('Last request: rows 40 to 60 (page 3)');
  await loaded(grid);

  // A sort is the server's work and starts at the first page.
  await grid.locator('[part~="header-cell"][data-column-id="total"]').click();
  await expect(pagerStatus).toHaveText('1–20 of 600');
  await expect(status(page)).toHaveText('Last request: rows 0 to 20 (page 1)');
  await loaded(grid);
  expect(await read(grid, (element) => element.sort)).toEqual([
    { column: 'total', direction: 'asc' },
  ]);
  const totals = (await rows(grid)).map((row) => row.data?.total as number);
  expect(totals).toHaveLength(20);
  expect(totals).toEqual(totals.toSorted((a, b) => a - b));
});

test('a detail is asked for when it is first opened, and kept after that', async ({ page }) => {
  const grid = await openServerStory(page, 'remote-detail');
  const toggle = (rowId: string) =>
    grid.locator(`[part~="row"][data-row-id="${rowId}"] [part~="detail-toggle"]`);
  const loading = grid.locator('[part~="detail-loading"]');
  const nestedRows = (rowId: string) =>
    read(grid, (element, id) => element.getDetailElement(id)?.rowCount ?? null, rowId);

  // With the answers held back, an opened detail says that it is loading.
  await page.getByRole('button', { name: 'Hold the answers', exact: true }).click();
  await toggle('c-2').click();
  await expect(toggle('c-2')).toHaveAttribute('aria-expanded', 'true');
  await expect(loading).toHaveText('Loading details');
  await expect(status(page)).toHaveText('Last request: the detail of c-2');

  // The answer fills it: Cobalt Labs has two orders.
  await page.getByRole('button', { name: 'Release the answers', exact: true }).click();
  await expect(loading).toHaveCount(0);
  await expect.poll(() => nestedRows('c-2')).toBe(2);

  // Closing and opening again shows the kept detail at once, with the answers held back.
  await page.getByRole('button', { name: 'Hold the answers', exact: true }).click();
  await toggle('c-2').click();
  await expect(toggle('c-2')).toHaveAttribute('aria-expanded', 'false');
  await toggle('c-2').click();
  await expect(toggle('c-2')).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => nestedRows('c-2')).toBe(2);
  await expect(loading).toHaveCount(0);

  // A detail that was never opened is asked for.
  await toggle('c-3').click();
  await expect(loading).toHaveText('Loading details');
  await expect(status(page)).toHaveText('Last request: the detail of c-3');
  await page.getByRole('button', { name: 'Release the answers', exact: true }).click();
  await expect.poll(() => nestedRows('c-3')).toBe(4);
});
