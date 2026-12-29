/**
 * `@aetherui-kit/grid/core` alone: the element without any optional feature. This file imports
 * no feature, and the test runner gives every file its own page, so no layer is registered here.
 */
import { expect, fixture, html } from '@open-wc/testing';
import { defineAeGrid } from '../src/core';
import type { AeGrid } from '../src/core';
import { hasLayer, LAYER_ORDER } from '../src/internal/layers';
import { WORKER_ROW_THRESHOLD } from '../src/internal/pipeline';
import { pipelineCore, pipelineParts } from '../src/internal/pipeline-core';
import { expectRulesForRenderedClasses } from './entries/smoke';

defineAeGrid();

const columns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'amount', header: 'Amount', type: 'number' as const, width: 110 },
];
const data = Array.from({ length: 500 }, (_, i) => ({
  id: `r${i}`,
  name: `Name ${String(499 - i).padStart(3, '0')}`,
  amount: (i * 37) % 101,
}));

async function mount(props: Record<string, unknown> = {}) {
  const grid = await fixture<AeGrid>(
    html`<ae-grid aria-label="Core grid" style="width:600px;height:300px"></ae-grid>`,
  );
  Object.assign(grid, { columns, data, rowId: 'id', ...props });
  await grid.whenIdle();
  return grid;
}

const rows = (grid: AeGrid) =>
  [...grid.shadowRoot!.querySelectorAll<HTMLElement>('[part="body"] [role="row"]')].sort(
    (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
  );
const firstCells = (grid: AeGrid) =>
  rows(grid)
    .slice(0, 3)
    .map((row) => row.querySelector('[role="gridcell"]')!.textContent);

describe('ae-grid core entry', () => {
  let warnings: string[] = [];
  let errors: unknown[] = [];
  const realWarn = console.warn;
  const realError = console.error;
  const onError = (event: ErrorEvent | PromiseRejectionEvent) => errors.push(event);

  beforeEach(() => {
    warnings = [];
    errors = [];
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
    console.error = (...args: unknown[]) => errors.push(args.join(' '));
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onError);
  });

  afterEach(() => {
    console.warn = realWarn;
    console.error = realError;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onError);
    expect(errors, 'errors on the page').to.deep.equal([]);
  });

  it('registers no feature', () => {
    expect(LAYER_ORDER.filter((name) => hasLayer(name))).to.deep.equal([]);
  });

  it('renders a window of the rows, virtualized, without a warning', async () => {
    const grid = await mount();
    expect(grid.getAttribute('aria-rowcount')).to.equal('501');
    expect(rows(grid).length).to.be.greaterThan(5).and.lessThan(40);
    expect(firstCells(grid)).to.deep.equal(['r0', 'r1', 'r2']);
    expect(warnings).to.deep.equal([]);
    expectRulesForRenderedClasses(grid);
    await expect(grid).to.be.accessible();
  });

  it('sorts and filters', async () => {
    const grid = await mount();
    grid.sort = [{ column: 'name', direction: 'asc' }];
    await grid.whenIdle();
    expect(firstCells(grid)).to.deep.equal(['r499', 'r498', 'r497']);

    grid.filters = { amount: { kind: 'number', op: 'lt', value: 1 } };
    await grid.whenIdle();
    expect(Number(grid.getAttribute('aria-rowcount')) - 1).to.equal(
      data.filter((row) => row.amount === 0).length,
    );

    grid.filters = {};
    grid.quickFilter = 'Name 007';
    await grid.whenIdle();
    expect(grid.getAttribute('aria-rowcount')).to.equal('2');
    expect(warnings).to.deep.equal([]);
  });

  it('sorts and filters 100,000 rows in its Worker, with no pipeline part of a feature', async () => {
    // The grouping, pivot and aggregation stages are parts that feature entries register; none
    // is here, and the Worker is made of the core's own source alone.
    expect(pipelineParts()).to.deep.equal([]);
    const n = 100_000;
    expect(n).to.be.greaterThan(WORKER_ROW_THRESHOLD);
    const many = Array.from({ length: n }, (_, i) => ({
      id: `r${i}`,
      name: `Name ${String((i * 7919) % 1000).padStart(3, '0')}`,
      amount: (i * 7919) % n,
    }));
    // Count the runs that are posted to a Worker: the right rows alone would not tell the
    // Worker's work from the same work done on the main thread.
    const post = Worker.prototype.postMessage;
    let posted = 0;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      posted++;
      return (post as (...a: unknown[]) => void).apply(this, args);
    };
    after(() => {
      Worker.prototype.postMessage = post;
    });
    const grid = await mount({ data: many });
    grid.sort = [
      { column: 'name', direction: 'desc' },
      { column: 'amount', direction: 'asc' },
    ];
    grid.filters = { amount: { kind: 'number', op: 'lt', value: 50_000 } };
    await grid.updateComplete;
    // Busy while the Worker runs: the work left the main thread.
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    await grid.whenIdle();
    const expected = many
      .filter((row) => row.amount < 50_000)
      .sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : a.amount - b.amount))
      .map((row) => row.id);
    expect(posted, 'runs posted to the Worker').to.be.greaterThan(0);
    expect(grid.rowCount).to.equal(expected.length);
    expect(grid.getRowIds(0, 50)).to.deep.equal(expected.slice(0, 50));
    expect(grid.getRowIds(expected.length - 50)).to.deep.equal(expected.slice(-50));

    grid.quickFilter = 'name 42 7';
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal(
      // Every word in some column.
      expected.filter((id) => {
        const row = many[Number(id.slice(1))];
        const cells = [row.id, row.name.toLowerCase(), String(row.amount)];
        return ['name', '42', '7'].every((word) => cells.some((cell) => cell.includes(word)));
      }),
    );
    // A Worker that failed to start or to run would have warned and fallen back.
    expect(warnings).to.deep.equal([]);
  });

  it('filters and sorts a request that names a stage no feature brought', () => {
    // No layer asks for groups, a tree or a pivot without its feature; a request that does all
    // the same is answered as if it did not, on the main thread and in the Worker alike.
    const core = pipelineCore(pipelineParts());
    core.setColumn('amount', { kind: 'n', type: 'number', data: [3, 1, 2, 5, 4] });
    const request = {
      rowCount: 5,
      filters: [{ col: 'amount', kind: 'number' as const, op: 'lt', a: 5 }],
      quick: '',
      quickCols: [],
      sort: [{ col: 'amount', dir: 1 as const, nullsFirst: false, collation: 'binary' }],
      locale: 'en',
    };
    const plain = core.run(request);
    expect([...plain.index!]).to.deep.equal([1, 2, 0, 4]);
    const asked = core.run({ ...request, group: { levels: [], aggs: [] } });
    expect([...asked.index!]).to.deep.equal([1, 2, 0, 4]);
    expect(asked.groups).to.equal(undefined);
  });

  it('sorts from a header click', async () => {
    const grid = await mount();
    const header = grid.shadowRoot!.querySelector<HTMLElement>(
      '[role="columnheader"][aria-colindex="3"]',
    )!;
    header.click();
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'asc' }]);
  });

  it('selects rows and moves the active cell with the keyboard', async () => {
    const grid = await mount({ selectionMode: 'multiple' });
    grid.selectedRowIds = ['r1', 'r3'];
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal(['r1', 'r3']);

    grid.focusCell(0, 'id');
    await grid.whenIdle();
    const press = (key: string) =>
      grid.shadowRoot!.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
      );
    press('ArrowDown');
    press('ArrowRight');
    await grid.whenIdle();
    expect(grid.activeCell).to.include({ rowIndex: 1, columnId: 'name' });
    press('End');
    press('PageDown');
    await grid.whenIdle();
    expect(grid.activeCell!.rowIndex).to.be.greaterThan(3);
    expectRulesForRenderedClasses(grid);
  });

  it('scrolls to a far row', async () => {
    const grid = await mount();
    grid.scrollToRow(480);
    await grid.whenIdle();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(rows(grid).some((row) => row.getAttribute('aria-rowindex') === '482')).to.be.true;
  });

  it('reads the view and takes it back', async () => {
    const grid = await mount();
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    await grid.whenIdle();
    const view = grid.view;
    expect(view.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
    grid.view = {};
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([]);
    grid.view = view;
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
  });

  it('answers for missing features as if they were off', async () => {
    const grid = await mount();
    expect(grid.group).to.deep.equal([]);
    expect(grid.pivot).to.equal(null);
    expect(grid.pagination).to.equal(false);
    expect(grid.ranges).to.deep.equal([]);
    expect(grid.charts).to.deep.equal([]);
    expect(grid.notes).to.deep.equal([]);
    expect(grid.find).to.equal(null);
    expect(grid.contextMenu).to.equal(false);
    expect(grid.fillHandle).to.equal(false);
    expect(grid.undo()).to.equal(false);
    expect(grid.pendingEdits).to.deep.equal([]);
    expect(warnings).to.deep.equal([]);
  });

  it('says once which entry to import when a missing feature is asked for', async () => {
    const grid = await mount();
    grid.group = [{ columnId: 'name' }];
    grid.group = [{ columnId: 'name' }];
    grid.pagination = { pageSize: 10 };
    await grid.whenIdle();
    expect(warnings).to.have.length(2);
    expect(warnings[0]).to.contain('`group` needs the "grouping" feature');
    expect(warnings[0]).to.contain('@aetherui-kit/grid/features/grouping');
    expect(warnings[1]).to.contain('@aetherui-kit/grid/features/pagination');
    // The grid keeps working without them.
    expect(grid.group).to.deep.equal([]);
    expect(grid.getAttribute('aria-rowcount')).to.equal('501');

    let message = '';
    await grid.exportCsv().catch((error: Error) => (message = error.message));
    expect(message).to.contain('`exportCsv()` needs the "ranges" feature');
  });
});
