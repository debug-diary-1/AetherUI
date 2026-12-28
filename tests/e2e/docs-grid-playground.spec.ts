import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * End-to-end flows for the Grid playground page of the docs site, served with its
 * base path. They use the page as a reader does: the controls of the page, the
 * keyboard and pointer, and a file download.
 */

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
  filteredRowCount: number;
  totalRowCount: number;
  data: { rowCount: number; columns: Record<string, ArrayLike<number | string>> };
  pivot: unknown;
  getRow(index: number): {
    data: Record<string, unknown> | null;
    group?: { childCount: number; key: unknown };
  } | null;
  getRowKind(index: number): string | null;
  getCellElement(rowIndex: number, columnId: string): HTMLElement | null;
  getPivotColumns(): { id: string }[];
  scrollToColumn(columnId: string): void;
}

const PAGE = 'components/grid-playground/';
const PAYMENTS = ['Cash', 'Credit card', 'Dispute', 'No charge'];

const idle = (grid: Locator) => grid.evaluate((element) => (element as GridElement).whenIdle());

const read = <T>(grid: Locator, reader: (grid: GridElement) => T) =>
  grid.evaluate(reader as (element: Element) => T);

/**
 * Everything the page writes to the console as a warning or an error, and every uncaught error.
 * Lit's notice that it runs in dev mode is left out: a dev server prints it, the built site does not.
 */
function watchConsole(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('Lit is in dev mode')) return;
    if (message.type() === 'error' || message.type() === 'warning') {
      messages.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => messages.push(`uncaught: ${error.message}`));
  return messages;
}

/** Opens the playground and waits until the sample trips are in the grid. */
async function openPlayground(page: Page): Promise<Locator> {
  await page.goto(PAGE);
  const grid = page.locator('#pg-grid');
  await expect(page.locator('#pg-tools')).toBeVisible({ timeout: 60_000 });
  await idle(grid);
  return grid;
}

/** How many trips of the data the grid holds were paid each way, counted in the page. */
const paymentCounts = (grid: Locator) =>
  read(grid, (element) => {
    const counts: Record<string, number> = {};
    const payment = element.data.columns.payment;
    for (let i = 0; i < element.data.rowCount; i++) {
      counts[payment[i]] = (counts[payment[i]] ?? 0) + 1;
    }
    return counts;
  });

const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('the playground generates its sample trips and says what they are', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);

  await expect(page.locator('#pg-count')).toHaveText('100,000 of 100,000 rows shown');
  await expect(page.getByText('generated sample data', { exact: false }).first()).toBeVisible();
  expect(await read(grid, (element) => element.totalRowCount)).toBe(100_000);

  // The rows come from a fixed seed: the first trip is the same on every visit.
  const first = await read(grid, (element) => {
    const { trip, payment, rate, fare, distance } = element.data.columns;
    return [trip[0], payment[0], rate[0], fare[0], distance[0]];
  });
  expect(first).toEqual([1, 'No charge', 'Standard rate', 65, 11.5]);
  await expect(grid.locator('[part~="row"]').first().locator('[data-column-id="fare"]')).toHaveText(
    '$65.00',
  );

  // Every way of paying and every rate occurs, so no preset of the page comes up empty.
  const counts = await paymentCounts(grid);
  expect(Object.keys(counts).sort()).toEqual(PAYMENTS);
  expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(100_000);

  expect(messages).toEqual([]);
});

test('the larger set is generated in slices, with a progress line', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);
  const before = await read(grid, (element) =>
    Array.from({ length: 50 }, (_, i) => element.data.columns.total[i * 1999]),
  );

  // Collect what the progress line says while the rows are made.
  await page.evaluate(() => {
    const line = document.querySelector('#pg-load-text')!;
    const seen = new Set<string>();
    (window as unknown as { progressSeen: Set<string> }).progressSeen = seen;
    new MutationObserver(() => seen.add(line.textContent ?? '')).observe(line, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await page.locator('#pg-size').selectOption('1000000');
  await expect(page.locator('#pg-count')).toHaveText('1,000,000 of 1,000,000 rows shown', {
    timeout: 120_000,
  });
  await idle(grid);

  const seen = await page.evaluate(() => [
    ...(window as unknown as { progressSeen: Set<string> }).progressSeen,
  ]);
  expect(seen.length).toBeGreaterThan(5);
  expect(seen.every((text) => text.endsWith('of 1,000,000'))).toBe(true);

  // The smaller set is the start of the larger one.
  const after = await read(grid, (element) =>
    Array.from({ length: 50 }, (_, i) => element.data.columns.total[i * 1999]),
  );
  expect(after).toEqual(before);
  expect(await read(grid, (element) => element.data.rowCount)).toBe(1_000_000);

  // The second grid now asks for rows of the larger set: its middle row is trip 500,000.
  const remote = page.locator('#pg-rgrid');
  await page.locator('#pg-r-jump').click();
  const middle = remote.locator('[part~="row"] [data-column-id="trip"]', { hasText: /^500,000$/ });
  await expect(middle).toBeVisible({ timeout: 30_000 });
  const expected = await read(grid, (element) => element.data.columns.payment[499_999]);
  await expect(
    middle
      .locator('xpath=ancestor::*[contains(@part,"row")][1]')
      .locator('[data-column-id="payment"]'),
  ).toHaveText(String(expected));

  expect(messages).toEqual([]);
});

test('grouping and pivoting show the counts of the data', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);
  const counts = await paymentCounts(grid);

  await page.locator('#pg-group').selectOption('payment');
  await expect(page.locator('#pg-said')).toHaveText('Grouped by payment');
  const groups = await read(grid, (element) =>
    Array.from({ length: element.rowCount }, (_, index) => {
      const row = element.getRow(index);
      return [element.getRowKind(index), row?.group?.key, row?.group?.childCount];
    }),
  );
  expect(groups).toEqual(PAYMENTS.map((payment) => ['group', payment, counts[payment]]));

  // A pivot: payment types down, rates across, with a total per row and a grand total.
  await page.locator('#pg-group').selectOption('');
  await page.locator('#pg-show').selectOption('rate');
  await expect(page.locator('#pg-said')).toHaveText('Pivot of 100,000 trips');
  // The totals stand at the end of the pivot's columns, out of view until scrolled to.
  const total = await read(grid, (element) =>
    element
      .getPivotColumns()
      .map((column) => column.id)
      .find((id) => id.startsWith('pivot:total') && id.endsWith(':trip:count'))!,
  );
  await grid.evaluate((element, id) => (element as GridElement).scrollToColumn(id), total);
  await idle(grid);
  const totals = await grid.evaluate((node, total) => {
    const element = node as GridElement;
    return Array.from({ length: element.rowCount }, (_, index) => [
      element.getCellElement(index, 'pivot:rows')?.textContent?.trim(),
      element.getCellElement(index, total)?.textContent?.trim(),
    ]);
  }, total);
  const text = (count: number) => count.toLocaleString('en-US');
  expect(totals.slice(0, 4)).toEqual(PAYMENTS.map((payment) => [payment, text(counts[payment])]));
  expect(totals[4][1]).toBe('100,000');
  // What belongs to the plain table waits while the pivot is shown.
  await expect(page.locator('#pg-group')).toBeDisabled();

  await page.locator('#pg-show').selectOption('');
  await expect(page.locator('#pg-said')).toHaveText('Back to all trips');
  await expect(page.locator('#pg-group')).toBeEnabled();
  expect(await read(grid, (element) => element.rowCount)).toBe(100_000);

  expect(messages).toEqual([]);
});

test('a cell is edited with the keyboard and the edit is undone', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);
  const fare = () => read(grid, (element) => element.data.columns.fare[0]);
  const cell = grid.locator('[part~="row"]').first().locator('[data-column-id="fare"]');
  expect(await fare()).toBe(65);

  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('99.5');
  await page.keyboard.press('Enter');
  await idle(grid);
  expect(await fare()).toBe(99.5);
  await expect(cell).toHaveText('$99.50');
  await expect(page.locator('#pg-said')).toContainText('Edited fare on trip 1');

  await page.keyboard.press('Control+Z');
  await idle(grid);
  expect(await fare()).toBe(65);
  await expect(cell).toHaveText('$65.00');

  expect(messages).toEqual([]);
});

test('a filtered view is exported as a CSV download', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);
  const expected = await read(grid, (element) => {
    const { rate, payment } = element.data.columns;
    let count = 0;
    for (let i = 0; i < element.data.rowCount; i++) {
      if (rate[i] === 'JFK' && payment[i] === 'Cash') count++;
    }
    return count;
  });
  expect(expected).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'JFK, paid in cash' }).click();
  await expect(page.locator('#pg-count')).toHaveText(
    `${expected.toLocaleString('en-US')} of 100,000 rows shown`,
  );

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sample-trips.csv');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const lines = Buffer.concat(chunks).toString('utf8').trim().split(/\r?\n/);
  expect(lines[0]).toContain('Trip');
  expect(lines[0]).toContain('Payment');
  // The button column of the page is not data and stays out of the file.
  expect(lines[0]).not.toContain('Details');
  expect(lines).toHaveLength(expected + 1);
  expect(lines.slice(1).every((line) => line.includes('JFK') && line.includes('Cash'))).toBe(true);
  await expect(page.locator('#pg-note')).toContainText('CSV file of');

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('#pg-count')).toHaveText('100,000 of 100,000 rows shown');
  expect(messages).toEqual([]);
});

test('a CSV file of the reader replaces the sample trips, and they come back', async ({ page }) => {
  const messages = watchConsole(page);
  const grid = await openPlayground(page);

  await page.locator('#pg-file').setInputFiles({
    name: 'cities.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('City,People\nOslo,709000\n"Bergen, west",289000\n'),
  });
  await expect(page.locator('#pg-said')).toHaveText('cities.csv: 2 rows');
  expect(await read(grid, (element) => element.getRow(1)?.data)).toMatchObject({
    c0: 'Bergen, west',
    c1: 289000,
  });
  // Controls that are about trips step aside.
  await expect(page.locator('#pg-g-sum')).toBeHidden();
  await expect(page.locator('#pg-remote')).toBeHidden();

  await page.getByRole('button', { name: 'Back to the sample trips' }).click();
  await expect(page.locator('#pg-count')).toHaveText('100,000 of 100,000 rows shown');
  await expect(page.locator('#pg-g-sum')).toBeVisible();
  expect(messages).toEqual([]);
});

test('the controls have names, and the page follows the dark theme', async ({ page }) => {
  const grid = await openPlayground(page);

  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.pg button, .pg select, .pg input, .pg textarea')]
      .filter((control) => {
        const labelled = (control as HTMLInputElement).labels?.length;
        return !(labelled || control.getAttribute('aria-label') || control.textContent?.trim());
      })
      .map((control) => control.id),
  );
  // Buttons whose text is set when they are shown have none while hidden.
  expect(unnamed.filter((id) => id !== 'pg-x-all')).toEqual([]);

  // The first control is reached with the keyboard, and a group of controls opens with it.
  await page.locator('#pg-size').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open a CSV file of your own…' })).toBeFocused();
  const edit = page.locator('#pg-g-edit');
  await edit.locator('summary').focus();
  const wasOpen = await edit.evaluate((element) => (element as HTMLDetailsElement).open);
  await page.keyboard.press('Enter');
  expect(await edit.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(!wasOpen);

  const background = () =>
    grid.evaluate((element) => getComputedStyle(element).getPropertyValue('--ae-grid-bg'));
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
  const light = await background();
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  const dark = await background();
  expect(dark).not.toBe(light);
  expect(dark).toBe(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--sl-color-bg'),
    ),
  );
});

test('every link to the Grid page names a section that exists', async ({ page }) => {
  await openPlayground(page);
  const links = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('main a[href*="components/grid/"]')].map(
      (link) => link.href,
    ),
  );
  expect(links.length).toBeGreaterThan(20);

  await page.goto('components/grid/');
  // The Grid page links back, under the same base path.
  await expect(page.getByRole('link', { name: 'Grid playground' }).first()).toBeVisible();
  const ids = new Set(
    await page.evaluate(() => [...document.querySelectorAll('[id]')].map((element) => element.id)),
  );
  const gridPage = new URL(page.url());
  const missing = links.filter((href) => {
    const url = new URL(href);
    return url.pathname !== gridPage.pathname || (url.hash && !ids.has(url.hash.slice(1)));
  });
  expect(missing).toEqual([]);
});

test.describe('at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the page does not scroll sideways, whatever is switched on', async ({ page }) => {
    const messages = watchConsole(page);
    const grid = await openPlayground(page);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    // Every group of controls open, then a chart, a pivot, the side bar and the Shortlist.
    await page.evaluate(() => {
      for (const group of document.querySelectorAll<HTMLDetailsElement>('.pg details')) {
        group.open = true;
      }
    });
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await page.locator('#pg-chart').selectOption('pay-days');
    await expect(page.locator('#pg-said')).toHaveText('Chart drawn from all the rows of the view');
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await page.locator('#pg-show').selectOption('passengers');
    await expect(page.locator('#pg-said')).toHaveText('Pivot of 100,000 trips');
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await page.locator('#pg-show').selectOption('');
    await idle(grid);

    await page.locator('#pg-drag').check();
    await expect(page.locator('#pg-shortlist')).toBeVisible();
    await page.locator('#pg-side').check();
    await page.locator('#pg-save-view').click();
    await expect(page.locator('#pg-view-json')).toHaveValue(/"charts"/);
    await idle(grid);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    expect(messages).toEqual([]);
  });
});
