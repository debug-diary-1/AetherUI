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

test('switch is a tab stop that toggles with Space, Enter and click', async ({ page }) => {
  await page.goto('/iframe.html?id=components-switch--default&viewMode=story');
  const toggle = page.locator('ae-switch');
  await expect(toggle).toBeVisible();
  const checked = () =>
    toggle.evaluate((element) => (element as HTMLElement & { checked: boolean }).checked);
  await toggle.evaluate((element) => {
    (element as HTMLElement & { checked: boolean }).checked = false;
    const counter = window as unknown as { switchChanges: number };
    counter.switchChanges = 0;
    element.addEventListener('ae-switch-change', () => counter.switchChanges++);
    // A known starting point for Tab, placed just before the switch.
    const before = document.createElement('input');
    before.setAttribute('aria-label', 'Before');
    before.dataset.testid = 'before';
    element.before(before);
  });

  await page.getByTestId('before').focus();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();

  await page.keyboard.press('Space');
  expect(await checked()).toBe(true);
  await page.keyboard.press('Enter');
  expect(await checked()).toBe(false);

  // Clicking the label text toggles exactly once.
  await toggle.click();
  expect(await checked()).toBe(true);
  expect(
    await page.evaluate(() => (window as unknown as { switchChanges: number }).switchChanges),
  ).toBe(3);
});

test('manual tabs are one tab stop with arrow-key focus and Enter selection', async ({ page }) => {
  await page.goto('/iframe.html?id=components-tabs--manual-activation&viewMode=story');
  const group = page.locator('ae-tabs');
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await group.evaluate((element) => {
    const before = document.createElement('input');
    before.setAttribute('aria-label', 'Before');
    element.before(before);
  });

  await page.getByRole('textbox', { name: 'Before' }).focus();
  await page.keyboard.press('Tab');
  await expect(tabs.nth(0)).toBeFocused();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'First Tab' })).toBeVisible();

  await page.keyboard.press('Enter');
  const panel = page.getByRole('tabpanel', { name: 'Third Tab' });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(panel).toBeFocused();

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
});

test('popover trigger is one tab stop that reports its expanded state', async ({ page }) => {
  await page.goto('/iframe.html?id=components-popover--without-arrow&viewMode=story');
  const popover = page.locator('ae-popover');
  const trigger = popover.getByRole('button');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await popover.evaluate((element) => {
    const before = document.createElement('input');
    before.setAttribute('aria-label', 'Before');
    element.before(before);
  });

  // No extra wrapper stop: one Shift+Tab leaves the trigger.
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('textbox', { name: 'Before' })).toBeFocused();
});

test('Escape closes a popover and returns focus from its content to the trigger', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=components-popover--without-arrow&viewMode=story');
  const popover = page.locator('ae-popover');
  const trigger = popover.getByRole('button');
  await popover.evaluate((element) => {
    const name = document.createElement('input');
    name.setAttribute('aria-label', 'Name');
    element.append(name);
  });

  await trigger.focus();
  await page.keyboard.press('Enter');
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.focus();
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
