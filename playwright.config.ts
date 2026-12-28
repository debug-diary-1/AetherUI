import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for E2E and visual regression tests
 * @see https://playwright.dev/docs/test-configuration
 */
/* Where the docs site is served, base path included. The specs named docs-*.spec.ts run against it. */
const docsURL = process.env.DOCS_URL || 'http://127.0.0.1:4321/docs/';
const DOCS_SPECS = '**/docs-*.spec.ts';
/* Skip visual regression tests in CI until baseline infrastructure is stable */
const VISUAL_SPECS = process.env.CI ? ['**/*.visual.spec.ts'] : [];

export default defineConfig({
  testDir: './tests/e2e',

  testIgnore: VISUAL_SPECS,

  /* Store snapshots per platform (linux/darwin/win32) to handle rendering differences */
  snapshotPathTemplate:
    '{testDir}/{testFileDir}/__snapshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}',

  /* Run tests in files in parallel */
  fullyParallel: true,

  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,

  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,

  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,

  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [['html'], ['list'], ...(process.env.CI ? [['github']] : [])],

  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: process.env.STORYBOOK_URL || 'http://localhost:6006',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',

    /* Take screenshot on failure */
    screenshot: 'only-on-failure',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      testIgnore: [...VISUAL_SPECS, DOCS_SPECS],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'docs',
      testMatch: [DOCS_SPECS],
      use: { ...devices['Desktop Chrome'], baseURL: docsURL },
    },
  ],

  /* Run your local dev server before starting the tests */
  webServer: process.env.CI
    ? undefined
    : [
        {
          command: 'pnpm storybook',
          url: 'http://localhost:6006',
          reuseExistingServer: !process.env.CI,
          timeout: 120 * 1000,
        },
        {
          command: 'pnpm --filter @aetherui-kit/docs dev --host 127.0.0.1 --port 4321',
          url: docsURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120 * 1000,
        },
      ],

  /* Folder for test artifacts such as screenshots, videos, traces, etc. */
  outputDir: 'test-results/',

  /* Visual comparison settings */
  expect: {
    toHaveScreenshot: {
      /* Maximum pixel ratio for differences */
      maxDiffPixelRatio: 0.01,

      /* Threshold for differences */
      threshold: 0.2,
    },
  },
});
