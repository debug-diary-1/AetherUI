import { availableParallelism } from 'node:os';

import { esbuildPlugin } from '@web/dev-server-esbuild';
import { playwrightLauncher } from '@web/test-runner-playwright';

/**
 * Real input for the tests that need it (test/input.ts): wheel steps and touch points are sent
 * through the browser's input pipeline, and media features are emulated, which synthetic DOM
 * events cannot do. Commands are `ae-grid-input` with a `type`.
 */
function realInputPlugin() {
  const sessions = new WeakMap();
  const cdp = async (page) => {
    let session = sessions.get(page);
    if (!session) {
      session = await page.context().newCDPSession(page);
      sessions.set(page, session);
    }
    return session;
  };
  return {
    name: 'ae-grid-real-input',
    async executeCommand({ command, payload, session }) {
      if (command !== 'ae-grid-input' || session.browser.type !== 'playwright') return undefined;
      const page = session.browser.getPage(session.id);
      const input = payload ?? {};
      if (input.type === 'accessibility') {
        // What the browser's accessibility tree holds for one element (test/accessibility.ts):
        // the computed role, name and description and the states. The test leaves the element
        // in a global, because a selector does not reach into a shadow tree.
        const client = await cdp(page);
        const { result } = await client.send('Runtime.evaluate', {
          expression: 'globalThis.__aeGridAccessibilityTarget',
        });
        if (!result.objectId) throw new Error('No element to look up');
        const { nodes } = await client.send('Accessibility.getPartialAXTree', {
          objectId: result.objectId,
          fetchRelatives: false,
        });
        const node = nodes[0];
        const states = {};
        for (const property of node?.properties ?? []) states[property.name] = property.value.value;
        return {
          ignored: node?.ignored ?? true,
          role: node?.role?.value ?? '',
          name: node?.name?.value ?? '',
          description: node?.description?.value ?? '',
          states,
        };
      }
      if (input.type === 'heap') {
        // What is alive after a collection (test/input.ts `heap()`): DOM nodes and listeners of
        // the page, attached or not, and the JavaScript heap. A leak is a count that grows with
        // every round of the same work.
        const client = await cdp(page);
        await client.send('Performance.enable');
        for (let round = 0; round < 3; round++) await client.send('HeapProfiler.collectGarbage');
        const { metrics } = await client.send('Performance.getMetrics');
        const read = (name) => metrics.find((metric) => metric.name === name)?.value ?? -1;
        return {
          nodes: read('Nodes'),
          listeners: read('JSEventListeners'),
          used: read('JSHeapUsedSize'),
        };
      }
      if (input.type === 'wheel') {
        await page.mouse.move(input.x, input.y);
        await page.mouse.wheel(input.deltaX ?? 0, input.deltaY ?? 0);
      } else if (input.type === 'touch') {
        const client = await cdp(page);
        await client.send('Emulation.setTouchEmulationEnabled', {
          enabled: true,
          maxTouchPoints: 1,
        });
        await client.send('Input.dispatchTouchEvent', {
          type: input.phase,
          // A touch that ends, or that the system takes away, has no points left.
          touchPoints:
            input.phase === 'touchEnd' || input.phase === 'touchCancel'
              ? []
              : [{ x: input.x, y: input.y }],
        });
      } else if (input.type === 'mouse') {
        // Context menu, find and notes slice: a real press of a mouse button (focus moves, and a
        // right button asks for the context menu), or a move without a press.
        if (input.button === 'none') await page.mouse.move(input.x, input.y, { steps: 3 });
        // Quick slice: `count: 2` is a double click (two presses that the browser reports as one).
        else if (input.count === 2) await page.mouse.dblclick(input.x, input.y);
        else await page.mouse.click(input.x, input.y, { button: input.button ?? 'left' });
      } else if (input.type === 'drag') {
        // Quick slice: a real drag with the left button, in steps, so that a draggable element
        // starts the browser's own drag and drop.
        await page.mouse.move(input.x, input.y);
        await page.mouse.down();
        const steps = input.steps ?? 8;
        for (let i = 1; i <= steps; i++) {
          await page.mouse.move(
            input.x + ((input.toX - input.x) * i) / steps,
            input.y + ((input.toY - input.y) * i) / steps,
          );
          await page.waitForTimeout(20);
        }
        await page.mouse.up();
      } else if (input.type === 'pointer') {
        // A drag in parts, so that a test can look at the page, wait or press a key while the
        // button is down: press, move (in steps), release.
        if (input.phase === 'down') {
          await page.mouse.move(input.x, input.y);
          await page.mouse.down();
        } else if (input.phase === 'move') {
          await page.mouse.move(input.x, input.y, { steps: input.steps ?? 1 });
        } else await page.mouse.up();
      } else if (input.type === 'key') {
        await page.keyboard.press(input.key);
      } else if (input.type === 'viewport') {
        // The size of the window, for layouts that depend on it; without a size, the size a
        // test page starts with.
        await page.setViewportSize({ width: input.width ?? 800, height: input.height ?? 600 });
      } else if (input.type === 'media') {
        await page.emulateMedia({
          forcedColors: input.forcedColors ?? null,
          reducedMotion: input.reducedMotion ?? null,
          colorScheme: input.colorScheme ?? null,
        });
      } else {
        throw new Error(`Unknown input type ${input.type}`);
      }
      return true;
    },
  };
}

export default {
  // test/heavy is a run of its own (`pnpm test:heavy`, web-test-runner.heavy.config.mjs): rows by
  // the million, text by the gigabyte and bounds on single frames, for a quiet machine.
  files: ['test/**/*.test.ts', '!test/heavy/**'],
  port: 8017,
  nodeResolve: true,
  // Test files run side by side, each in a browser page of its own, on up to four cores: the
  // suite is some 150 files and took ten minutes of a CI run one file at a time. `--concurrency 1`
  // on the command line brings back one file at a time, for a test that fails only in company.
  concurrency: Math.max(1, Math.min(4, availableParallelism())),
  browsers: [
    playwrightLauncher({
      product: 'chromium',
      launchOptions: {
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      },
    }),
  ],
  plugins: [
    realInputPlugin(),
    esbuildPlugin({
      ts: true,
      tsconfig: './tsconfig.json',
    }),
  ],
  testFramework: {
    config: {
      timeout: 20000,
    },
  },
  testsFinishTimeout: 180000,
};
