# E2E Testing Suite

This directory contains end-to-end tests for AetherUI components using Playwright.

## 🎯 Test Types

### 1. **Visual Regression Tests**
Catch visual bugs by comparing screenshots against baselines.

**Example:** Combo component HTML rendering bug would be caught by:
```typescript
// Verifies highlight is rendered as HTML, not escaped text
const innerHTML = await option.innerHTML();
expect(innerHTML).toContain('<span class="highlight"');
expect(innerHTML).not.toContain('&lt;span');
```

### 2. **Interaction Tests**
Test user interactions like clicks, keyboard navigation, form submissions.

### 3. **Accessibility Tests**
Verify ARIA attributes, roles, and keyboard navigation.

## 🚀 Running Tests

### Run all E2E tests
```bash
pnpm test:e2e
```

### Run tests in UI mode (interactive)
```bash
pnpm test:e2e:ui
```

### Run tests in headed mode (see browser)
```bash
pnpm test:e2e:headed
```

### Update visual snapshots
```bash
pnpm test:e2e:update-snapshots
```

### Run specific test file
```bash
pnpm test:e2e combo.visual.spec.ts
```

## 📸 Visual Regression Testing

### First Time Setup
1. Run tests to generate baseline screenshots:
   ```bash
   pnpm test:e2e:update-snapshots
   ```

2. Commit the screenshots to git:
   ```bash
   git add tests/e2e/**/*.png
   git commit -m "test: add visual regression baselines"
   ```

### Updating Baselines
When you intentionally change component visuals:
```bash
pnpm test:e2e:update-snapshots
git add tests/e2e/**/*.png
git commit -m "test: update visual baselines after design change"
```

## 🧪 Writing New Tests

### Visual Test Template
```typescript
test.describe('MyComponent', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?path=/story/components-mycomponent--default');
    await page.waitForSelector('my-component');
  });

  test('renders default state', async ({ page }) => {
    await expect(page).toHaveScreenshot('mycomponent-default.png');
  });
});
```

### Interaction Test Template
```typescript
test('user can interact with component', async ({ page }) => {
  const button = page.getByRole('button');
  await button.click();

  await expect(page.getByText('Success')).toBeVisible();
  await expect(page).toHaveScreenshot('mycomponent-clicked.png');
});
```

## Docs site flows

Specs named `docs-*.spec.ts` run in their own Playwright project, `docs`, against the docs site instead of Storybook. `pnpm test:e2e` starts the docs dev server for them; `pnpm test:e2e:static` serves the built site (`packages/docs/dist`, from `pnpm build`) with `scripts/serve-docs.js` beside the built Storybook. `DOCS_URL` names another address, base path included:

```bash
DOCS_URL=http://127.0.0.1:4321/docs/ pnpm exec playwright test --project=docs
```

## 🤝 CI Integration

Tests run automatically on:
- Every push to `main`
- Every pull request

CI will:
1. Run unit tests
2. Build Storybook
3. Run Storybook test runner (interaction tests)
4. Run Playwright E2E tests (visual regression)
5. Upload test reports and screenshots if tests fail

## 📊 Test Reports

After running tests locally:
```bash
npx playwright show-report
```

On CI failures:
- Check the "playwright-report" artifact
- Check the "playwright-screenshots" artifact

## 🐛 Debugging

### Debug specific test
```bash
npx playwright test --debug combo.visual.spec.ts
```

### View trace for failed test
```bash
npx playwright show-trace test-results/path/to/trace.zip
```

## 📝 Best Practices

1. **Always update baselines intentionally** - Don't auto-update without reviewing changes
2. **Keep test descriptions clear** - Describe what you're testing, not how
3. **Wait for animations** - Use `await page.waitForTimeout(300)` after animations
4. **Test critical paths first** - Focus on components that have had bugs
5. **Use meaningful screenshot names** - `component-state.png` not `test-1.png`

## 🎨 Component Coverage

### ✅ Covered
- Combo (including highlight rendering bug prevention)
- Input
- Select
- Textarea
- Badge
- Spinner
- Switch
- Progress
- Breadcrumb (including aria-current validation)
- Pagination
- Drawer
- Popover
- Menu
- Grid (single tab stop and arrow keys, header sort, filter row, cell editing with validation and undo, group toggle, CSV download, light/dark tokens)
- Grid features (pivot totals, a detail row with a nested grid, server-side blocks while scrolling, column group collapse, moving a row by keyboard and by its handle, right to left, cut to the clipboard)
- Grid tools (the cell menu by right click, find with Ctrl+F, a note by hover and Shift+F2, a series by dragging the fill handle, batch edits held and saved, a searchable dropdown and the calendar, button and link cells, a calculated column after an edit, a typed advanced filter, a pivot built in the side bar)
- Grid more (the pager by pointer, Alt+PageDown and its page field, a chart's legend, tools and arrow keys, a chart from a right click on selected cells, sparkline points by pointer and keyboard, merged cells, a PDF download, a double click on the fill handle, a condition and a value list in one filter panel, a group limit, a row dragged from one grid to another, a row released outside the grids, a column with a row span and a column span, the status bar over a range of dates, the Columns panel's pivot switch)
- Grid charts (a chart on a time axis switched off and on, a click on a bar and Enter and Space on a point that filter the grid, Clear filter, sparkline points named by their x)
- Grid files (a PDF with a font built in the page, a tagged and an untagged PDF, a PDF from the cell menu that stops at 2,000 pages with its notice, `maxPages` and a refused export)
- Grid server (a group, a tree row and a detail opened against a stand-in server in the page, a pivot sorted by the server, pages asked for one at a time)
- Grid components (a registered cell editor, filter panel, header, tool panel, menu item and empty overlay, each also with its switch off)

### 🔄 Priority for Additional Coverage
Add more tests as bugs are discovered or for critical user flows.
