import { expect } from '@open-wc/testing';
import { defineAll } from '@aetherui-kit/core';
import { defineAeGrid } from '@aetherui-kit/grid';
import { componentCatalog } from '../src/catalog.generated';
import { renderAgentUi, validateAgentUi } from '../src/index';

defineAll();
defineAeGrid();

/**
 * Values of every JSON kind, and the shapes that break a component which trusts its input: an
 * object or a list where text is expected, inside list items and tree nodes too.
 */
const HOSTILE: unknown = { toString: 'x', length: 3, _$litType$: 1, strings: ['<b>'], values: [] };
const SAMPLES: unknown[] = [
  'text',
  '',
  ' ',
  '0',
  '-1',
  'NaN',
  '(',
  '<img src=x onerror=alert(1)>',
  'x'.repeat(5000),
  0,
  -1,
  1.5,
  1e21,
  true,
  false,
  null,
  [],
  ['a', 'b'],
  ['a', 'a'],
  [''],
  [1, null, true],
  [{}],
  [[['x']]],
  [null],
  [HOSTILE],
  [{ id: 'a', label: 'A', value: 'a', text: 'A' }],
  [
    { id: 'a', label: 'A', value: 'a', text: 'A' },
    { id: 'a', label: 'A', value: 'a', text: 'A' },
  ],
  [{ id: HOSTILE, label: HOSTILE, value: HOSTILE, text: HOSTILE }],
  [{ id: 1, label: 2, value: 3, text: 4 }],
  [{ id: null, label: null, value: null, text: null }],
  [{ id: [], label: [], value: [], text: [] }],
  [{ id: 'a', label: 'A', value: 'a', text: 'A', group: HOSTILE, icon: HOSTILE, data: HOSTILE }],
  [{ id: 'a', label: 'A', value: 'a', text: 'A', disabled: 'yes', selected: {} }],
  [{ id: 'a', label: 'A', children: [{ id: HOSTILE, label: [] }] }],
  [{ id: 'a', label: 'A', children: HOSTILE }],
  [{ id: 'a', label: 'A', children: 'text' }],
  [{ id: 'a', label: 'A', children: [null, 1, 'x', []] }],
  {},
  { a: 1 },
  HOSTILE,
];

const CHILDREN: unknown[][] = [
  ['Text'],
  ['', 'a', 'b'],
  [{ component: 'ae-button', children: ['Go'] }],
  [{ component: 'ae-tab' }, { component: 'ae-tab-panel' }, 'loose text'],
  [{ component: 'ae-radio' }, { component: 'ae-accordion-item' }, { component: 'ae-menu-item' }],
  [
    { component: 'ae-dropdown-item' },
    { component: 'ae-breadcrumb-item' },
    { component: 'ae-input' },
  ],
];

const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

describe('@aetherui-kit/agent: every accepted document renders without a page error', function () {
  this.timeout(180_000);

  /** Errors that reached the page while documents were on it. */
  const pageErrors: string[] = [];
  const onError = (event: ErrorEvent): void => {
    pageErrors.push(String(event.error?.message ?? event.message));
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    pageErrors.push(String((event.reason as Error | undefined)?.message ?? event.reason));
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  let savedOnError: OnErrorEventHandler;
  let savedOnRejection: typeof window.onunhandledrejection;
  let surface: HTMLElement;

  before(() => {
    // The test framework turns a page error into a failure of whichever test is running; here
    // the errors are collected and reported with the document that caused them.
    savedOnError = window.onerror;
    savedOnRejection = window.onunhandledrejection;
    window.onerror = null;
    window.onunhandledrejection = null;
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection, true);
  });
  after(() => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onRejection, true);
    window.onerror = savedOnError;
    window.onunhandledrejection = savedOnRejection;
  });
  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:600px;height:300px;overflow:hidden';
    document.body.append(surface);
  });
  afterEach(() => surface.remove());

  /** Renders the accepted documents together; returns the errors, attributed when there are any. */
  async function failuresOf(documents: Array<{ label: string; root: unknown }>): Promise<string[]> {
    const run = async (batch: typeof documents): Promise<string[]> => {
      pageErrors.length = 0;
      const thrown: string[] = [];
      const rendered = batch.map(({ label, root }) => {
        const host = document.createElement('div');
        surface.append(host);
        try {
          return renderAgentUi(host, { version: '1', root });
        } catch (error) {
          thrown.push(`${label}: renderAgentUi threw ${(error as Error).message}`);
          return undefined;
        }
      });
      await frame();
      await frame();
      await settle(30);
      for (const result of rendered) {
        try {
          result?.dispose();
        } catch (error) {
          thrown.push(`dispose threw ${(error as Error).message}`);
        }
      }
      surface.replaceChildren();
      await settle(0);
      return [...thrown, ...pageErrors.splice(0)];
    };
    const accepted = documents.filter(({ root }) => validateAgentUi({ version: '1', root }).ok);
    const together = await run(accepted);
    if (together.length === 0) return [];
    // Something failed: render one at a time to say which document it was.
    const failures: string[] = [];
    for (const entry of accepted) {
      const errors = await run([entry]);
      if (errors.length > 0) failures.push(`${entry.label}: ${errors[0].slice(0, 160)}`);
    }
    return failures.length > 0 ? failures : together.map((error) => `(batch only) ${error}`);
  }

  for (const { tagName, properties } of componentCatalog) {
    it(`<${tagName}>`, async () => {
      const documents: Array<{ label: string; root: unknown }> = [];
      for (const { name } of properties) {
        for (const value of SAMPLES) {
          documents.push({
            label: `${tagName}.${name} = ${JSON.stringify(value).slice(0, 70)}`,
            root: { component: tagName, props: { [name]: value }, children: ['Text'] },
          });
        }
      }
      for (const children of CHILDREN) {
        documents.push({
          label: `${tagName} children ${JSON.stringify(children).slice(0, 70)}`,
          root: { component: tagName, children },
        });
      }
      const failures: string[] = [];
      for (let start = 0; start < documents.length; start += 40) {
        failures.push(...(await failuresOf(documents.slice(start, start + 40))));
      }
      expect(failures, failures.join('\n')).to.deep.equal([]);
    });
  }
});
