import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridRangeStats, AeGridStatusEventDetail } from '../src/index';
import { columnar, mount, people, peopleColumns, root, row, viewport } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const data = people(400);
const bar = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="status-bar"]');
const itemText = (grid: AeGrid, name: string) =>
  bar(grid)?.querySelector(`[data-item="${name}"] .status-value`)?.textContent ?? null;
const items = (grid: AeGrid) =>
  [...(bar(grid) as HTMLElement).querySelectorAll('[data-item]')].map((el) =>
    el.getAttribute('data-item'),
  );

function collect(grid: AeGrid): AeGridStatusEventDetail[] {
  const out: AeGridStatusEventDetail[] = [];
  grid.addEventListener('ae-grid-status-change', (event) =>
    out.push((event as CustomEvent<AeGridStatusEventDetail>).detail),
  );
  return out;
}

/** Wait until the last reported status passes the test. */
async function settled(
  events: AeGridStatusEventDetail[],
  test: (detail: AeGridStatusEventDetail) => boolean,
): Promise<AeGridStatusEventDetail> {
  for (let i = 0; i < 2000; i++) {
    const last = events[events.length - 1];
    if (last && test(last)) return last;
    await wait(10);
  }
  throw new Error(`the status did not settle: ${JSON.stringify(events[events.length - 1])}`);
}

/** Reference statistics of a list of values: the finite numbers among them. */
function reference(values: unknown[], cellCount: number, truncated = false): AeGridRangeStats {
  const numbers = values.filter(
    (value) => typeof value === 'number' && Number.isFinite(value),
  ) as number[];
  const sum = numbers.reduce((a, b) => a + b, 0);
  return {
    cellCount,
    count: numbers.length,
    sum: numbers.length ? sum : null,
    avg: numbers.length ? sum / numbers.length : null,
    min: numbers.length ? numbers.reduce((a, b) => Math.min(a, b)) : null,
    max: numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : null,
    truncated,
  };
}

describe('ae-grid status bar', () => {
  it('is off by default and takes its height from the rows when on', async () => {
    const grid = await mount({ columns: peopleColumns, data });
    expect(bar(grid) === null).to.equal(true);
    const before = viewport(grid).getBoundingClientRect().height;
    const events = collect(grid);
    grid.statusBar = true;
    await grid.whenIdle();
    await settled(events, (detail) => detail.rowCount === 400);
    // The grid learns its new height from a ResizeObserver, a frame later.
    await wait(60);
    await grid.whenIdle();
    const el = bar(grid) as HTMLElement;
    expect(el.getAttribute('aria-hidden')).to.equal('true');
    const box = el.getBoundingClientRect();
    const view = viewport(grid).getBoundingClientRect();
    expect(box.height).to.be.greaterThan(20);
    expect(Math.abs(view.bottom - box.top)).to.be.below(1);
    expect(Math.abs(before - view.height - box.height)).to.be.below(1);
    expect(Math.abs(box.bottom - grid.getBoundingClientRect().bottom)).to.be.below(2);
    // The last row can still be reached above the bar.
    grid.scrollToRow(399);
    await grid.whenIdle();
    expect((row(grid, 399) as HTMLElement).getBoundingClientRect().bottom).to.be.at.most(
      box.top + 1,
    );
    expect(items(grid)).to.deep.equal(['rows']);
    expect(itemText(grid, 'rows')).to.equal('400');
    expect(events[events.length - 1]).to.deep.equal({
      rowCount: 400,
      filteredRowCount: 400,
      selectedCount: 0,
      range: null,
    });
    await expect(grid).to.be.accessible();
    // The attribute works too, and turning it off gives the height back.
    grid.statusBar = false;
    await grid.whenIdle();
    expect(bar(grid) === null).to.equal(true);
    expect(Math.abs(viewport(grid).getBoundingClientRect().height - before)).to.be.below(1);
    grid.setAttribute('status-bar', '');
    await grid.whenIdle();
    expect(bar(grid) !== null).to.equal(true);
    // Not a boolean: off.
    (grid as unknown as { statusBar: unknown }).statusBar = 'yes';
    await grid.whenIdle();
    expect(bar(grid) === null).to.equal(true);
  });

  it('counts total, filtered and selected rows', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data,
      rowId: 'id',
      statusBar: true,
      selectionMode: 'multiple',
    });
    const events = collect(grid);
    expect(items(grid)).to.deep.equal(['rows', 'selected']);
    expect(itemText(grid, 'selected')).to.equal('0');
    grid.filters = { city: { kind: 'text', op: 'equals', value: 'Oslo' } };
    grid.selectedRowIds = ['p1', 'p2', 'p3'];
    await grid.whenIdle();
    const oslo = data.filter((person) => person.city === 'Oslo').length;
    await settled(
      events,
      (detail) => detail.filteredRowCount === oslo && detail.selectedCount === 3,
    );
    expect(items(grid)).to.deep.equal(['rows', 'filtered', 'selected']);
    expect(itemText(grid, 'rows')).to.equal('400');
    expect(itemText(grid, 'filtered')).to.equal(String(oslo));
    expect(itemText(grid, 'selected')).to.equal('3');
    grid.filters = {};
    grid.clearSelection();
    grid.data = people(1234);
    await grid.whenIdle();
    await settled(events, (detail) => detail.rowCount === 1234 && detail.selectedCount === 0);
    expect(itemText(grid, 'rows')).to.equal('1,234');
    expect(items(grid)).to.deep.equal(['rows', 'selected']);
    await expect(grid).to.be.accessible();
  });

  it('shows count, sum, average, minimum and maximum of the selected numbers', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data,
      statusBar: true,
      cellSelection: 'range',
    });
    const events = collect(grid);
    // Names, amounts and dates of rows 3 to 42: only the amounts are numbers; some are empty.
    // The dates are counted on their own, with the earliest and the latest.
    grid.ranges = [{ startRow: 3, endRow: 42, startColumn: 'name', endColumn: 'joined' }];
    const want = reference(
      data.slice(3, 43).map((person) => person.amount),
      40 * 3,
    );
    const joined = data
      .slice(3, 43)
      .map((person) => (person.joined === null ? Number.NaN : Date.parse(person.joined)))
      .filter((epoch) => Number.isFinite(epoch));
    const got = await settled(events, (detail) => detail.range !== null);
    expect(got.range).to.deep.equal({
      ...want,
      dates: { count: joined.length, earliest: Math.min(...joined), latest: Math.max(...joined) },
    });
    expect(want.count).to.be.within(30, 39);
    expect(items(grid)).to.deep.equal([
      'rows',
      'count',
      'sum',
      'avg',
      'min',
      'max',
      'dates',
      'earliest',
      'latest',
    ]);
    expect(itemText(grid, 'count')).to.equal(String(want.count));
    expect(itemText(grid, 'sum')).to.equal(
      new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(want.sum as number),
    );
    expect(itemText(grid, 'min')).to.equal(String(want.min));
    // Announced politely once the numbers stand still.
    await wait(700);
    expect(live()).to.contain(`count ${want.count}, sum `);
    expect(live()).to.contain(`minimum ${want.min}`);

    // Two overlapping ranges: a cell counts once.
    grid.ranges = [
      { startRow: 0, endRow: 9, startColumn: 'amount', endColumn: 'amount' },
      { startRow: 5, endRow: 14, startColumn: 'name', endColumn: 'amount' },
    ];
    // Five amounts are in both: 10 + 20 - 5 cells, in the cell count as in the numbers.
    const union = reference(
      data.slice(0, 15).map((person) => person.amount),
      25,
    );
    expect((await settled(events, (detail) => detail.range?.cellCount === 25)).range).to.deep.equal(
      union,
    );

    // No numbers in the selection: a count of 0 and nothing else.
    grid.ranges = [{ startRow: 0, endRow: 5, startColumn: 'name', endColumn: 'name' }];
    const none = await settled(events, (detail) => detail.range?.cellCount === 6);
    expect(none.range).to.deep.equal(reference([], 6));
    expect(items(grid)).to.deep.equal(['rows', 'count']);
    expect(itemText(grid, 'count')).to.equal('0');

    // The numbers follow the rows: a sort puts other rows under the same range.
    grid.ranges = [{ startRow: 0, endRow: 4, startColumn: 'amount', endColumn: 'amount' }];
    await settled(events, (detail) => detail.range?.cellCount === 5);
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    await grid.whenIdle();
    const top = data
      .map((person) => person.amount)
      .filter((amount) => amount !== null)
      .sort((a, b) => (b as number) - (a as number))
      .slice(0, 5);
    expect(
      (await settled(events, (detail) => detail.range?.sum === (reference(top, 5).sum as number)))
        .range,
    ).to.deep.equal(reference(top, 5));
    // Clearing the selection clears the numbers.
    grid.ranges = [];
    await settled(events, (detail) => detail.range === null);
    expect(items(grid)).to.deep.equal(['rows']);
    await expect(grid).to.be.accessible();
  });

  it('follows edits, skips group rows and reads the cells of a pivot', async () => {
    const grid = await mount({
      columns: peopleColumns.map((col) => ({ ...col, editable: true })),
      data: people(50),
      rowId: 'id',
      editMode: 'apply',
      statusBar: true,
      cellSelection: 'range',
    });
    const events = collect(grid);
    grid.ranges = [{ startRow: 0, endRow: 9, startColumn: 'amount', endColumn: 'amount' }];
    const rows = people(50);
    const first = reference(
      rows.slice(0, 10).map((person) => person.amount),
      10,
    );
    await settled(events, (detail) => detail.range?.sum === first.sum);
    expect(grid.applyEdits([{ rowId: 'p0', columnId: 'amount', value: 1000.5 }]).applied).to.equal(
      1,
    );
    await grid.whenIdle();
    const edited = reference([1000.5, ...rows.slice(1, 10).map((person) => person.amount)], 10);
    expect((await settled(events, (detail) => detail.range?.max === 1000.5)).range).to.deep.equal(
      edited,
    );

    // Grouped: group rows in the range have no cells; only the data rows of open groups count.
    grid.group = [{ column: 'city' }];
    await grid.whenIdle();
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const size = (grid.getRow(0) as { group: { count: number } }).group.count;
    grid.ranges = [
      { startRow: 0, endRow: grid.rowCount - 1, startColumn: 'amount', endColumn: 'amount' },
    ];
    const values = Array.from(
      { length: size },
      (_, i) => (grid.getRow(i + 1) as { data: { amount: number } }).data.amount,
    );
    expect(
      (await settled(events, (detail) => detail.range?.cellCount === grid.rowCount)).range,
    ).to.deep.equal(reference(values, grid.rowCount));

    // Pivot: the selected cells are the aggregates on display.
    grid.group = [];
    grid.pivot = {
      rows: [{ column: 'city' }],
      columns: [{ column: 'active' }],
      values: [{ column: 'amount', aggregate: 'sum' }],
    };
    await grid.whenIdle();
    const ids = grid.getPivotColumns().map((col) => col.id);
    grid.ranges = [{ startRow: 0, endRow: 3, startColumn: ids[1], endColumn: ids[ids.length - 1] }];
    const cells: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      for (const id of ids.slice(1))
        cells.push((grid.getRow(i) as { data: Record<string, unknown> }).data[id]);
    }
    expect(
      (await settled(events, (detail) => detail.range?.cellCount === cells.length)).range,
    ).to.deep.equal(reference(cells, cells.length));
  });

  it('reads a selection of millions of cells in slices, bounded, and abandons stale runs', async function () {
    this.timeout(120_000);
    const n = 1_000_000;
    const big = columnar(n, 4);
    const grid = await mount({ ...big, statusBar: true, cellSelection: 'range' });
    const events = collect(grid);
    const c1 = big.data.columns.c1 as Float64Array;
    // One column, every row: exact against a plain loop (integers: every partial sum is exact).
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < n; i++) {
      sum += c1[i];
      if (c1[i] < min) min = c1[i];
      if (c1[i] > max) max = c1[i];
    }
    grid.ranges = [{ startRow: 0, endRow: n - 1, startColumn: 'c1', endColumn: 'c1' }];
    // The work is sliced: frames are painted before the result is there.
    let frames = 0;
    const count = () => {
      frames++;
      if (!events.some((detail) => detail.range !== null)) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    const one = await settled(events, (detail) => detail.range !== null);
    expect(frames).to.be.greaterThan(1);
    expect(one.range).to.deep.equal({
      cellCount: n,
      count: n,
      sum,
      avg: sum / n,
      min,
      max,
      truncated: false,
    });
    expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.below(400);

    // Every cell: four million. The first two million are read and the bar says so.
    grid.ranges = [{ startRow: 0, endRow: n - 1, startColumn: 'c0', endColumn: 'c3' }];
    const all = await settled(events, (detail) => detail.range?.cellCount === 4 * n);
    expect(all.range?.truncated).to.equal(true);
    expect(all.range?.count).to.equal(2_000_000);
    let part = 0;
    for (let i = 0; i < 500_000; i++) {
      for (const id of ['c0', 'c1', 'c2', 'c3']) part += (big.data.columns[id] as Float64Array)[i];
    }
    expect(all.range?.sum).to.equal(part);
    expect(items(grid)).to.include('truncated');

    // A new selection abandons the one being read: its result never arrives.
    const before = events.length;
    grid.ranges = [{ startRow: 0, endRow: n - 1, startColumn: 'c0', endColumn: 'c3' }];
    grid.ranges = [{ startRow: 10, endRow: 12, startColumn: 'c1', endColumn: 'c2' }];
    const small = await settled(events, (detail) => detail.range?.cellCount === 6);
    await wait(300);
    expect(
      events.slice(before).filter((detail) => detail.range?.cellCount === 4 * n).length,
    ).to.equal(0);
    expect(events[events.length - 1]).to.deep.equal(small);
    expect(small.range?.count).to.equal(6);
  });
});
