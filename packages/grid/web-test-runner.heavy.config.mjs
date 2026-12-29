import base from './web-test-runner.config.mjs';

/**
 * The heavy run: `pnpm --filter @aetherui-kit/grid test:heavy`. It is not part of `pnpm test`
 * and no CI job starts it. Its tests compute calculated columns over 250,000 and 1,000,000 rows
 * and hold the page to frames while they do (no task and no late timer of 100 ms), and one file makes more than a
 * gigabyte of text: on a machine that is doing something else the bounds on time fail for no
 * fault of the grid. See INTERNALS.md, "The heavy run", for what a failure means.
 */
export default {
  ...base,
  files: 'test/heavy/**/*.test.ts',
  port: 8018,
  // One file at a time, whatever the base says: the bounds on time need the machine to themselves.
  concurrency: 1,
  // One file builds a million rows of text before its first test.
  testsFinishTimeout: 600000,
};
