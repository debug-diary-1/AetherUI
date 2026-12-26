import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { storyPlayed, watchStoryPlay } from './story-play';

/**
 * End-to-end flows for the <ae-grid> stories under "Components / Grid Files": a PDF with a
 * font of the page, a tagged PDF, the notice of an export started from the cell menu, and
 * the page limit of a PDF, with real downloads. Each flow starts from the state the story's
 * play function leaves behind, which the story describes.
 */

interface GridElement extends HTMLElement {
  whenIdle(): Promise<void>;
  rowCount: number;
}

async function openFilesStory(page: Page, story: string): Promise<Locator> {
  await watchStoryPlay(page);
  await page.goto(`/iframe.html?id=components-grid-files--${story}&viewMode=story`);
  // Start only when the story's play function is done, so a flow never races it.
  await storyPlayed(page);
  const grid = page.locator('#storybook-root ae-grid').first();
  await expect(grid).toBeVisible();
  await grid.evaluate((element) => (element as GridElement).whenIdle());
  return grid;
}

const cell = (grid: Locator, rowIndex: number, columnId: string) =>
  grid.locator(`[part~="row"][aria-rowindex="${rowIndex + 2}"] [data-column-id="${columnId}"]`);
const status = (page: Page) => page.locator('[data-grid-status]');

async function textOf(download: Download): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('latin1');
}

const saves = async (page: Page, name: string): Promise<{ download: Download; file: string }> => {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  return { download, file: await textOf(download) };
};

/** The page objects of a PDF whose objects are not kept in object streams. */
const pagesOf = (file: string) => file.match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;

test('a PDF with a font of the page embeds the font and counts what it cannot shape', async ({
  page,
}) => {
  await openFilesStory(page, 'pdf-font');

  // The standard fonts: no font in the file, 71 characters written as "?".
  const plain = await saves(page, 'Standard fonts');
  expect(plain.download.suggestedFilename()).toBe('customers.pdf');
  expect(plain.file.startsWith('%PDF-')).toBe(true);
  expect(plain.file.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(plain.file).not.toContain('/FontFile2');
  await expect(status(page)).toContainText('Written as ?: 71. Of scripts that need shaping: 0.');

  // The font of the page: embedded as a TrueType font with a map back to Unicode.
  const whole = await saves(page, 'With a font of the page');
  expect(whole.file).toContain('/FontFile2');
  expect(whole.file).toContain('/ToUnicode');
  expect(whole.file.length).toBeGreaterThan(plain.file.length);
  await expect(status(page)).toContainText('Written as ?: 0. Of scripts that need shaping: 27.');

  // A font that lacks one character of the table.
  await saves(page, 'With a font that lacks ✓');
  await expect(status(page)).toContainText('Written as ?: 1. Of scripts that need shaping: 27.');
});

test('a tagged PDF carries its structure, and an untagged one is smaller', async ({ page }) => {
  await openFilesStory(page, 'tagged-pdf');

  const tagged = await saves(page, 'Save as PDF');
  expect(tagged.download.suggestedFilename()).toBe('orders.pdf');
  expect(tagged.file.slice(0, 8)).toBe('%PDF-1.5');
  expect(tagged.file).toContain('/StructTreeRoot');
  expect(tagged.file).toContain('/Lang (en-US)');
  expect(tagged.file).toContain('/Title (Orders to print)');
  await expect(status(page)).toContainText('tagged: true');

  const plain = await saves(page, 'Save without tags');
  expect(plain.download.suggestedFilename()).toBe('orders-untagged.pdf');
  expect(plain.file.slice(0, 8)).toBe('%PDF-1.4');
  expect(plain.file).not.toContain('/StructTreeRoot');
  expect(plain.file).toContain('/Lang (en-US)');
  expect(pagesOf(plain.file)).toBeGreaterThan(1);
  expect(plain.file.length).toBeLessThan(tagged.file.length);
  await expect(status(page)).toContainText('tagged: false');
});

test('a PDF from the cell menu stops at 2,000 pages and says so until the notice is closed', async ({
  page,
}) => {
  // 2,000 pages are written for real here.
  test.setTimeout(180_000);
  const grid = await openFilesStory(page, 'export-notice');
  const notice = grid.locator('[part~="export-progress"]');
  await expect(notice).toHaveCount(0);

  await cell(grid, 1, 'site').click({ button: 'right' });
  await grid
    .locator('[part~="context-menu"]')
    .getByRole('menuitem', { name: 'Export', exact: true })
    .click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 150_000 }),
    grid.getByRole('menuitem', { name: 'PDF (current view)', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('export.pdf');
  const file = await textOf(download);
  expect(file.startsWith('%PDF-')).toBe(true);
  expect(pagesOf(file)).toBe(2000);
  await expect(status(page)).toHaveText('Exported: pdf');

  // The limit cut the file short: the notice stays, with the rows that were written.
  await expect(notice).toBeVisible();
  await expect(notice.locator('[part~="export-progress-text"]')).toHaveText(
    /^Exported the first [\d,]+ rows to PDF; the rest did not fit$/,
  );
  await notice.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(notice).toHaveCount(0);
});

test('maxPages cuts a PDF to that many pages, and the page can refuse a file that is cut', async ({
  page,
}) => {
  await openFilesStory(page, 'pdf-limits');
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));
  // The story ends with the switch on: a file that would be cut short is refused.
  const refuse = page.getByRole('checkbox', { name: 'Refuse a file that would be cut short' });
  await expect(refuse).toBeChecked();
  await page.getByRole('button', { name: 'PDF of at most 3 pages', exact: true }).click();
  await expect(status(page)).toHaveText('No file: AbortError');
  await expect(page.locator('[data-start]')).toHaveText(
    /^Before the export: about [\d,]+ pages, cut short: true, refused$/,
  );
  expect(downloads).toHaveLength(0);

  // Without the refusal the file is written: three pages of the 200,000 rows.
  await refuse.uncheck();
  const { download, file } = await saves(page, 'PDF of at most 3 pages');
  expect(download.suggestedFilename()).toBe('readings.pdf');
  expect(file.startsWith('%PDF-')).toBe(true);
  await expect(page.locator('[data-done]')).toHaveText(
    /^The file: 3 pages, \d+ rows, cut short: true$/,
  );
  await expect(page.locator('[data-start]')).toHaveText(
    /^Before the export: about [\d,]+ pages, cut short: true$/,
  );
  await expect(status(page)).toHaveText(/^Saved \d+ bytes$/);
  expect(downloads).toHaveLength(1);
});
