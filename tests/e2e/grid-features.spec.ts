import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * End-to-end flows for the <ae-grid> feature stories ("Components / Grid Features"),
 * with a real keyboard, pointer, wheel and clipboard. Each flow starts from the state
 * the story's play function leaves behind, which the story describes.
 */

type RowId = string | number | null;

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  data: Record<string, unknown>[];
  sort: { column: string; direction: string }[];
  view: { collapsedColumnGroups?: string[]; detailExpanded?: RowId[] };
  activeCell: { rowIndex: number; rowId: RowId; columnId: string } | null;
  scrollElement: HTMLElement;
  getRow(index: number): {
    rowId: RowId;
    data: Record<string, unknown> | null;
    pivot?: { path: unknown[]; level: number; count: number };
  } | null;
  getRowKind(index: number): string | null;
  getCellElement(index: number, columnId: string): HTMLElement | null;
  getDetailElement(rowId: RowId): HTMLElement | null;
  isDetailExpanded(rowId: RowId): boolean;
}

async function openFeatureStory(page: Page, story: string): Promise<Locator> {
  await page.goto(`/iframe.html?id=components-grid-features--${story}&viewMode=story`);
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

/** The element that has DOM focus, looking through shadow roots. */
const focused = (page: Page) =>
  page.evaluate(() => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return {
      part: element?.getAttribute('part') ?? null,
      column: element?.getAttribute('data-column-id') ?? null,
      group: element?.getAttribute('data-group-id') ?? null,
    };
  });

const status = (page: Page) => page.locator('[data-grid-status]');
const ids = (grid: Locator) =>
  read(grid, (element) =>
    Array.from({ length: element.rowCount }, (_, index) => element.getRow(index)?.rowId),
  );

test('pivot shows totals that add up, and a row group opens into its parts', async ({ page }) => {
  const grid = await openFeatureStory(page, 'pivot');
  const ROW_TOTAL = 'pivot:total:total:sum';
  // What the cells show, as numbers of cents.
  const shown = (columnId: string) =>
    read(
      grid,
      (element, column) =>
        Array.from({ length: element.rowCount }, (_, index) => {
          const text = element.getCellElement(index, column)?.textContent ?? '';
          return Math.round(Number(text.replace(/[^0-9.-]/g, '')) * 100);
        }),
      columnId,
    );
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

  // The grand total is the last row and equals the sum of the row groups above it.
  const totals = await shown(ROW_TOTAL);
  const rowCount = totals.length;
  expect(await read(grid, (element) => element.getRow(element.rowCount - 1)?.rowId)).toBe('total');
  expect(Math.abs(sum(totals.slice(0, -1)) - totals[rowCount - 1])).toBeLessThanOrEqual(rowCount);
  // The story left the groups sorted by their total, largest first.
  expect(totals.slice(0, -1)).toEqual(totals.slice(0, -1).toSorted((a, b) => b - a));
  // Across a row, the status columns add up to the row total.
  const columns = await read(grid, (element) =>
    (element as unknown as { getPivotColumns(): { id: string; kind: string }[] })
      .getPivotColumns()
      .filter((column) => column.kind === 'value')
      .map((column) => column.id),
  );
  let across = 0;
  for (const column of columns) across += (await shown(column))[0];
  expect(Math.abs(across - totals[0])).toBeLessThanOrEqual(columns.length);

  // ArrowRight on the row group opens it; its cities add up to the group.
  await grid.locator('[part~="row"]').first().locator('[data-column-id="pivot:rows"]').click();
  await page.keyboard.press('ArrowRight');
  await idle(grid);
  const opened = await shown(ROW_TOTAL);
  const cities = opened.length - rowCount;
  expect(cities).toBeGreaterThan(0);
  expect(await read(grid, (element) => element.getRow(1)?.pivot?.level)).toBe(1);
  expect(Math.abs(sum(opened.slice(1, 1 + cities)) - opened[0])).toBeLessThanOrEqual(cities);
  // The total row is still the last row, with the same value.
  expect(opened.at(-1)).toBe(totals[rowCount - 1]);
});

test('a detail row opens with the pointer, holds a working grid, and F6 leaves it', async ({
  page,
}) => {
  const grid = await openFeatureStory(page, 'detail-nested-grid');
  const rowCount = await read(grid, (element) => element.rowCount);
  const toggle = grid.locator('[part~="row"][data-row-id="acc-3"] [part~="detail-toggle"]');

  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await idle(grid);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await read(grid, (element) => element.view.detailExpanded)).toEqual(['acc-1', 'acc-3']);
  // The detail is not a row of its own.
  expect(await read(grid, (element) => element.rowCount)).toBe(rowCount);

  // The nested grid shows the account's orders and sorts on a header click.
  const nested = grid.locator('[part~="row"][data-row-id="acc-3"] ae-grid');
  await expect(nested).toBeVisible();
  const orders = await read(grid, (element) =>
    (element.data[2].orders as { no: number; total: number }[]).map((order) => order.total),
  );
  expect(await read(nested, (element) => element.rowCount)).toBe(orders.length);
  await nested
    .locator('[part~="header-cell"][data-column-id="total"] [part~="header-label"]')
    .click();
  await idle(nested);
  expect(await read(nested, (element) => element.getRow(0)?.data?.total)).toBe(Math.min(...orders));
  // The click inside the detail did not sort the outer grid.
  expect(await read(grid, (element) => element.sort)).toEqual([]);

  // F6 inside the detail returns to the row's toggle cell; Enter closes the detail.
  await page.keyboard.press('F6');
  await expect.poll(async () => (await focused(page)).column).toBe('ae-grid:detail');
  expect(await read(grid, (element) => element.activeCell?.rowId)).toBe('acc-3');
  await page.keyboard.press('Enter');
  await idle(grid);
  await expect(nested).toHaveCount(0);
  expect(await read(grid, (element) => element.isDetailExpanded('acc-3'))).toBe(false);
});

test('server-side rows load block by block while the wheel scrolls', async ({ page }) => {
  const grid = await openFeatureStory(page, 'server-side-rows');
  // The story ends on the server's result for "oslo", sorted by total.
  const rowCount = await read(grid, (element) => element.rowCount);
  expect(rowCount).toBeGreaterThan(500);
  await grid.evaluate((element) => {
    const requests: number[][] = [];
    (window as unknown as { gridRequests: number[][] }).gridRequests = requests;
    element.addEventListener('ae-grid-rows-request', (event) => {
      const { startRow, endRow } = (event as CustomEvent<{ startRow: number; endRow: number }>)
        .detail;
      requests.push([startRow, endRow]);
    });
  });
  const requests = () =>
    page.evaluate(() => (window as unknown as { gridRequests: number[][] }).gridRequests);
  const loadedRows = () =>
    read(
      grid,
      (element) =>
        Array.from({ length: element.rowCount }, (_, index) => element.getRow(index)?.data).filter(
          Boolean,
        ).length,
    );
  expect(await loadedRows()).toBe(100);

  // Scroll with the wheel: the grid asks for the next blocks, and only for those.
  await grid.hover();
  for (let step = 0; step < 8; step++) {
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(60);
  }
  const top = await read(grid, (element) => Math.floor(element.scrollElement.scrollTop / 32));
  expect(top).toBeGreaterThan(200);
  await expect
    .poll(() => read(grid, (element, index) => element.getRow(index)?.data !== null, top))
    .toBe(true);
  const asked = await requests();
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every(([start, end]) => start % 100 === 0 && end - start === 100)).toBe(true);
  expect(asked.some(([start]) => start <= top && top < start + 100)).toBe(true);
  // A block far below was never asked for, and its rows are not loaded.
  expect(asked.some(([start]) => start >= 800)).toBe(false);
  expect(await read(grid, (element) => element.getRow(900)?.data)).toBeNull();
  expect(await loadedRows()).toBeLessThan(rowCount);

  // The rows in view are the server's: all from Oslo, in the server's order.
  const totals = await read(
    grid,
    (element, index) =>
      Array.from({ length: 8 }, (_, offset) => element.getRow(index + offset)?.data).map(
        (row) => [row?.city, row?.total] as [string, number],
      ),
    top,
  );
  expect(totals.every(([city]) => city === 'Oslo')).toBe(true);
  expect(totals.map(([, total]) => total)).toEqual(
    totals.map(([, total]) => total).toSorted((a, b) => a - b),
  );
});

test('a column group collapses and expands with the pointer and the keyboard', async ({ page }) => {
  const grid = await openFeatureStory(page, 'column-groups');
  const header = (columnId: string) =>
    grid.locator(`[part~="header-cell"][data-column-id="${columnId}"]`);
  const group = (groupId: string) =>
    grid.locator(`[part~="header-group-cell"][data-group-id="${groupId}"]`);
  const collapsed = () => read(grid, (element) => element.view.collapsedColumnGroups ?? []);

  // Pointer: the arrow of "Facts" leaves only the column named in `collapsedShows`.
  await expect(header('status')).toBeVisible();
  await group('facts').locator('[part~="header-group-toggle"]').click();
  await idle(grid);
  expect(await collapsed()).toEqual(['facts']);
  await expect(group('facts')).toHaveAttribute('aria-expanded', 'false');
  await expect(header('status')).toHaveCount(0);
  await expect(header('placed')).toHaveCount(0);
  await expect(header('quantity')).toHaveCount(0);
  await expect(header('total')).toBeVisible();
  await expect(status(page)).toContainText('Group “facts” collapsed');
  // A press on the group cell itself, outside the arrow, does not sort or toggle.
  await group('order').click();
  await idle(grid);
  expect(await read(grid, (element) => element.sort)).toEqual([]);
  expect(await collapsed()).toEqual(['facts']);

  // Keyboard: ArrowUp from the remaining column reaches its groups, innermost first;
  // Space on the collapsed one expands it.
  await header('total').locator('[part~="header-label"]').click();
  await idle(grid);
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await focused(page)).group).toBe('amounts');
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await focused(page)).group).toBe('facts');
  await page.keyboard.press('Space');
  await idle(grid);
  expect(await collapsed()).toEqual([]);
  await expect(header('status')).toBeVisible();
  await expect(group('facts')).toHaveAttribute('aria-expanded', 'true');
  // The grid is still a single tab stop while a group cell has the focus.
  expect(
    await read(grid, (element) => element.shadowRoot!.querySelectorAll('[tabindex="0"]').length),
  ).toBe(1);
});

test('a row moves with Alt+Arrow and by dragging its handle', async ({ page }) => {
  const grid = await openFeatureStory(page, 'row-numbers-and-moves');
  const before = await ids(grid);
  const cell = (rowId: RowId, columnId: string) =>
    grid.locator(`[part~="row"][data-row-id="${rowId}"] [data-column-id="${columnId}"]`);

  // Keyboard: Alt+ArrowDown twice moves the row two places down, in the data too.
  await cell(before[3], 'city').click();
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('Alt+ArrowDown');
  await idle(grid);
  const moved = await ids(grid);
  expect(moved.indexOf(before[3])).toBe(5);
  expect(moved.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(await read(grid, (element) => element.data.map((row) => row.id))).toEqual(moved);
  await expect(status(page)).toHaveText(`Order ${before[3]} moved from position 5 to 6 (user)`);
  // Focus stayed with the row, and its row number is its new position.
  expect(await read(grid, (element) => element.activeCell)).toMatchObject({
    rowIndex: 5,
    rowId: before[3],
  });
  await expect(cell(before[3], 'ae-grid:rownum')).toHaveText('6');
  // The first row cannot move up: nothing changes.
  await cell(moved[0], 'city').click();
  await page.keyboard.press('Alt+ArrowUp');
  await idle(grid);
  expect(await ids(grid)).toEqual(moved);

  // Pointer: drag the handle of the first row down past the third row.
  const handle = await cell(moved[0], 'ae-grid:rowdrag')
    .locator('[part~="row-drag-handle"]')
    .boundingBox();
  const target = await cell(moved[2], 'city').boundingBox();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2, target!.y + target!.height - 4, {
    steps: 8,
  });
  await expect(grid.locator('[part~="row-drop-indicator"]')).toBeVisible();
  await page.mouse.up();
  await idle(grid);
  const dragged = await ids(grid);
  expect(dragged.slice(0, 3)).toEqual([moved[1], moved[2], moved[0]]);
  expect(await read(grid, (element) => element.data.map((row) => row.id))).toEqual(dragged);
  await expect(status(page)).toHaveText(`Order ${moved[0]} moved from position 1 to 3 (user)`);
});

test('a right-to-left grid mirrors the arrow keys, pinning and scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 720 });
  const grid = await openFeatureStory(page, 'right-to-left');
  const box = async (columnId: string) =>
    (await grid
      .locator(`[part~="row"]`)
      .first()
      .locator(`[data-column-id="${columnId}"]`)
      .boundingBox())!;
  const edge = async () => {
    const viewport = (await grid.locator('[part~="viewport"]').boundingBox())!;
    return viewport.x + viewport.width;
  };

  // The pinned order column sits at the right edge, after the row numbers.
  const number = await box('ae-grid:rownum');
  expect(Math.abs(number.x + number.width - (await edge()))).toBeLessThanOrEqual(2);
  const pinned = await box('id');
  expect(pinned.x + pinned.width).toBeLessThanOrEqual(number.x + 1);

  // ArrowLeft walks to the following columns and scrolls them into view, towards the left.
  await grid.locator('[part~="row"]').first().locator('[data-column-id="id"]').click();
  for (const column of ['customer', 'country', 'city', 'quantity', 'total']) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await focused(page)).column).toBe(column);
  }
  await idle(grid);
  const last = await box('total');
  const viewport = (await grid.locator('[part~="viewport"]').boundingBox())!;
  expect(last.x).toBeGreaterThanOrEqual(viewport.x - 1);
  expect(await read(grid, (element) => element.scrollElement.scrollLeft)).toBeLessThan(0);
  // The pinned column did not move while the others scrolled under it.
  const still = await box('id');
  expect(Math.abs(still.x - pinned.x)).toBeLessThanOrEqual(1);

  // ArrowRight goes back; Home is the first cell of the row, at the right.
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await focused(page)).column).toBe('quantity');
  await page.keyboard.press('Home');
  await expect.poll(async () => (await focused(page)).column).toBe('ae-grid:rownum');
});

test('Ctrl+X cuts the selected cells to the clipboard and Ctrl+Z brings them back', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const grid = await openFeatureStory(page, 'cut');
  const rows = (indexes: number[]) =>
    read(
      grid,
      (element, list) => list.map((index) => ({ ...element.getRow(index)!.data })),
      indexes,
    );
  const before = await rows([3, 4]);

  // Select Order to Qty on two rows with the keyboard, then cut.
  await grid.locator('[part~="row"][data-row-id="1004"] [data-column-id="id"]').click();
  await page.keyboard.press('Shift+ArrowDown');
  for (let step = 0; step < 3; step++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+x');
  await expect(status(page)).toHaveText(
    'Cut of 8 cells: 2 cannot be edited and 2 need a value, so they were left.',
  );
  await idle(grid);

  // The clipboard has all eight cells, as tab-separated lines.
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split('\t')),
  ).toEqual(before.map((row) => [String(row.id), row.customer, row.city, String(row.quantity)]));
  // Customer and Qty were emptied; the order number and the required city were left.
  const after = await rows([3, 4]);
  for (const [index, row] of after.entries()) {
    expect(row.id).toBe(before[index].id);
    expect(row.city).toBe(before[index].city);
    expect(row.customer || null).toBeNull();
    expect(row.quantity ?? null).toBeNull();
  }

  // One undo step restores every cell.
  await page.keyboard.press('Control+z');
  await idle(grid);
  expect(await rows([3, 4])).toEqual(before);
});
