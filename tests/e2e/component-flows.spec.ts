import { expect, test } from '@playwright/test';

test('autocomplete filters and selects through the published Storybook surface', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=components-autocomplete--with-min-chars&viewMode=story');
  const autocomplete = page.locator('ae-autocomplete');
  await expect(autocomplete).toBeVisible();

  const input = autocomplete.locator('input[role="combobox"]');
  await input.fill('Austr');
  const option = autocomplete.locator('[role="option"]', { hasText: 'Austria' });
  await expect(option).toBeVisible();
  await option.click();

  await expect(input).toHaveValue('Austria');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
});

test('alert exposes its close behavior through the published Storybook surface', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=components-alert--all&viewMode=story');
  const alert = page.locator('ae-alert[closable]').last();
  await expect
    .poll(() => alert.evaluate((element) => (element as HTMLElement & { open: boolean }).open))
    .toBe(true);

  await alert.locator('[part="close"]').click();

  await expect
    .poll(() => alert.evaluate((element) => (element as HTMLElement & { open: boolean }).open))
    .toBe(false);
});

test('radio group is one tab stop with arrow-key selection', async ({ page }) => {
  await page.goto('/iframe.html?id=components-radio--none-selected&viewMode=story');
  const group = page.locator('ae-radio-group');
  const radios = page.locator('ae-radio');
  await expect(radios).toHaveCount(3);
  await page.evaluate(() => {
    const events: string[] = [];
    (window as unknown as { radioEvents: string[] }).radioEvents = events;
    for (const type of ['ae-radio-change', 'ae-radio-group-change']) {
      document.addEventListener(type, () => events.push(type));
    }
  });
  const value = () =>
    group.evaluate((element) => (element as HTMLElement & { value: string }).value);

  // Tab enters on the first radio without selecting it.
  await page.getByTestId('before').focus();
  await page.keyboard.press('Tab');
  await expect(radios.nth(0)).toBeFocused();
  expect(await value()).toBe('');

  // Arrows move focus and selection, wrapping at the ends.
  await page.keyboard.press('ArrowDown');
  await expect(radios.nth(1)).toBeFocused();
  expect(await value()).toBe('b');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(radios.nth(2)).toBeFocused();
  expect(await value()).toBe('c');

  // Tab and Shift+Tab leave the group; coming back lands on the checked radio.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('after')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(radios.nth(2)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('before')).toBeFocused();

  // A pointer click selects once and takes focus.
  await page.evaluate(
    () => ((window as unknown as { radioEvents: string[] }).radioEvents.length = 0),
  );
  await radios.nth(0).click();
  await expect(radios.nth(0)).toBeFocused();
  expect(await value()).toBe('a');
  const events = await page.evaluate(
    () => (window as unknown as { radioEvents: string[] }).radioEvents,
  );
  expect(events.toSorted()).toEqual(['ae-radio-change', 'ae-radio-group-change']);
});

test('checkbox is a tab stop that toggles with Space and click', async ({ page }) => {
  await page.goto('/iframe.html?id=components-checkbox--default&viewMode=story');
  const checkbox = page.locator('ae-checkbox');
  await expect(checkbox).toBeVisible();
  const checked = () =>
    checkbox.evaluate((element) => (element as HTMLElement & { checked: boolean }).checked);
  // The story's play function leaves it checked; start from a known state.
  await checkbox.evaluate((element) => {
    (element as HTMLElement & { checked: boolean }).checked = false;
    const counter = window as unknown as { checkboxChanges: number };
    counter.checkboxChanges = 0;
    element.addEventListener('ae-checkbox-change', () => counter.checkboxChanges++);
  });

  await page.getByTestId('before').focus();
  await page.keyboard.press('Tab');
  await expect(checkbox).toBeFocused();

  await page.keyboard.press('Space');
  expect(await checked()).toBe(true);

  // Clicking the label text toggles exactly once.
  await checkbox.click();
  expect(await checked()).toBe(false);
  await expect(checkbox).toBeFocused();
  expect(
    await page.evaluate(() => (window as unknown as { checkboxChanges: number }).checkboxChanges),
  ).toBe(2);

  await page.keyboard.press('Tab');
  await expect(page.getByTestId('after')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(checkbox).toBeFocused();
});
