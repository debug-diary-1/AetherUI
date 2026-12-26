import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFillEventDetail } from '../src/index';
import { cell, mount, root } from './helpers';
import { mouseClick, mouseDouble } from './input';

type Item = {
  id: string;
  name: string | null;
  qty: number | null;
  status: string;
  note: string;
  locked: boolean;
};

function items(count: number): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `r${i}`,
      name: `Name ${i}`,
      qty: i,
      status: i < count / 2 ? 'open' : 'closed',
      note: `note ${i}`,
      locked: false,
    });
  }
  return out;
}

const itemColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'name', header: 'Name', width: 120, editable: true },
  { id: 'qty', header: 'Qty', type: 'number', width: 90, editable: true },
  { id: 'status', header: 'Status', width: 110 },
  { id: 'note', header: 'Note', width: 110, editable: true },
];

const handle = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part="fill-handle"]') as HTMLElement;
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;

function centre(el: Element): [number, number] {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
}

/** The event a browser sends for a double click, on the handle. */
function doubleClick(grid: AeGrid): boolean {
  return handle(grid).dispatchEvent(
    new MouseEvent('dblclick', { bubbles: true, composed: true, cancelable: true, detail: 2 }),
  );
}

function fills(grid: AeGrid): AeGridFillEventDetail[] {
  const seen: AeGridFillEventDetail[] = [];
  grid.addEventListener('ae-grid-fill', (event) =>
    seen.push((event as CustomEvent<AeGridFillEventDetail>).detail),
  );
  return seen;
}

async function mountItems(count = 30, props: Record<string, unknown> = {}, data = items(count)) {
  const grid = await mount(
    { columns: itemColumns, data, rowId: 'id', editMode: 'apply', fillHandle: true, ...props },
    { width: 900, height: 420 },
  );
  return { grid, data };
}

async function select(grid: AeGrid, startRow: number, endRow: number, start: string, end = start) {
  grid.focusCell(startRow, start);
  grid.ranges = [{ startRow, endRow, startColumn: start, endColumn: end }];
  await grid.whenIdle();
}

async function settle(grid: AeGrid): Promise<void> {
  // A large fill computes and writes in slices.
  for (let i = 0; i < 400; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await grid.whenIdle();
    if (getComputedStyle(handle(grid)).display !== 'none') return;
  }
}

describe('ae-grid fill handle: double click', () => {
  it('is on by default and follows the property and the attribute', async () => {
    const { grid } = await mountItems(5);
    expect(grid.fillDoubleClick).to.equal(true);
    grid.setAttribute('fill-double-click', 'false');
    await grid.whenIdle();
    expect(grid.fillDoubleClick).to.equal(false);
    grid.setAttribute('fill-double-click', '');
    await grid.whenIdle();
    expect(grid.fillDoubleClick).to.equal(true);
    grid.fillDoubleClick = false;
    expect(grid.fillDoubleClick).to.equal(false);
    (grid as unknown as { fillDoubleClick: unknown }).fillDoubleClick = 'yes';
    expect(grid.fillDoubleClick).to.equal(true);
  });

  it('a real double click fills down to the last row beside the selection: one event, one undo step', async () => {
    const { grid, data } = await mountItems(30);
    const seen = fills(grid);
    grid.focusCell(2, 'name');
    await grid.whenIdle();
    await mouseDouble(...centre(handle(grid)));
    await settle(grid);
    expect(seen.length).to.equal(1);
    const detail = seen[0];
    expect(detail.trigger).to.equal('double-click');
    expect(detail.direction).to.equal('down');
    expect(detail.source).to.deep.equal({
      startRow: 2,
      endRow: 2,
      startColumn: 'name',
      endColumn: 'name',
    });
    expect(detail.target).to.deep.equal({
      startRow: 3,
      endRow: 29,
      startColumn: 'name',
      endColumn: 'name',
    });
    expect(detail.changes.length).to.equal(27);
    expect(detail.applied).to.equal(27);
    expect(detail.truncated).to.equal(false);
    // Every row below the source took its value; the rows above did not change.
    expect(data.map((item) => item.name)).to.deep.equal(
      data.map((_, i) => (i >= 2 ? 'Name 2' : `Name ${i}`)),
    );
    expect(live().textContent).to.equal('Filled 27 cells');
    // What was filled is selected together with its source, as after a drag.
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: 29, startColumn: 'name', endColumn: 'name' },
    ]);
    // No editor opened on the cell under the handle.
    expect(root(grid).querySelector('.editor')).to.equal(null);
    expect(grid.undo()).to.equal(true);
    expect(data.map((item) => item.name)).to.deep.equal(data.map((_, i) => `Name ${i}`));
    expect(grid.undo()).to.equal(false);
  });

  it('a single click on the handle fills nothing', async () => {
    const { grid, data } = await mountItems(10);
    const seen = fills(grid);
    grid.focusCell(2, 'name');
    await grid.whenIdle();
    const [x, y] = centre(handle(grid));
    // The lower half of the handle lies over the row below.
    await mouseClick(x, y + 3);
    await grid.whenIdle();
    expect(seen.length).to.equal(0);
    expect(data[3].name).to.equal('Name 3');
  });

  it('ends with the unbroken run of values in the column before the selection', async () => {
    const data = items(30);
    data[12].name = '';
    data[20].name = null;
    const { grid } = await mountItems(30, {}, data);
    const seen = fills(grid);
    grid.focusCell(4, 'qty');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen.length).to.equal(1);
    expect(seen[0].target.startRow).to.equal(5);
    expect(seen[0].target.endRow).to.equal(11);
    expect(data.slice(3, 14).map((item) => item.qty)).to.deep.equal([
      3, 4, 4, 4, 4, 4, 4, 4, 4, 12, 13,
    ]);
  });

  it('looks at the column after the selection when there is none before it', async () => {
    const data = items(12);
    data[6].qty = null;
    const columns = itemColumns.filter((col) => col.id !== 'id');
    const { grid } = await mountItems(12, { columns }, data);
    const seen = fills(grid);
    grid.focusCell(1, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen[0].target.endRow).to.equal(5);
    expect(data.map((item) => item.name)).to.deep.equal([
      'Name 0',
      'Name 1',
      'Name 1',
      'Name 1',
      'Name 1',
      'Name 1',
      'Name 6',
      'Name 7',
      'Name 8',
      'Name 9',
      'Name 10',
      'Name 11',
    ]);
  });

  it('with one data column it fills to the last row', async () => {
    const data = items(8);
    const { grid } = await mountItems(8, { columns: [itemColumns[1]] }, data);
    grid.focusCell(5, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(data.map((item) => item.name).slice(4)).to.deep.equal([
      'Name 4',
      'Name 5',
      'Name 5',
      'Name 5',
    ]);
  });

  it('continues a series from several selected cells, and copies a column beside it', async () => {
    const data = items(10);
    const { grid } = await mountItems(10, {}, data);
    const seen = fills(grid);
    data[0].qty = 10;
    data[1].qty = 20;
    grid.data = data;
    await select(grid, 0, 1, 'name', 'qty');
    doubleClick(grid);
    await settle(grid);
    expect(seen[0].target).to.deep.equal({
      startRow: 2,
      endRow: 9,
      startColumn: 'name',
      endColumn: 'qty',
    });
    expect(seen[0].mode).to.equal('mixed');
    expect(data.map((item) => item.qty)).to.deep.equal([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    // Two texts that are no series repeat.
    expect(data.map((item) => item.name)).to.deep.equal(
      Array.from({ length: 10 }, (_, i) => `Name ${i % 2}`),
    );
    expect(grid.undo()).to.equal(true);
    expect(data.map((item) => item.qty)).to.deep.equal([10, 20, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(data.map((item) => item.name)).to.deep.equal(
      Array.from({ length: 10 }, (_, i) => `Name ${i}`),
    );
  });

  it('skips read-only cells like a drag does', async () => {
    const data = items(10);
    data[4].locked = true;
    data[7].locked = true;
    const { grid } = await mountItems(10, { readOnlyField: 'locked' }, data);
    const seen = fills(grid);
    grid.focusCell(1, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen[0].skippedCount).to.equal(2);
    expect(seen[0].skipped.map((entry) => [entry.rowId, entry.reason])).to.deep.equal([
      ['r4', 'read-only'],
      ['r7', 'read-only'],
    ]);
    expect(data.map((item) => item.name)).to.deep.equal([
      'Name 0',
      'Name 1',
      'Name 1',
      'Name 1',
      'Name 4',
      'Name 1',
      'Name 1',
      'Name 7',
      'Name 1',
      'Name 1',
    ]);
    expect(live().textContent).to.equal(
      'Filled 6 cells; 2 skipped because they are read-only or the value is not allowed',
    );
  });

  it('can be canceled, and listeners can change what is written', async () => {
    const { grid, data } = await mountItems(6);
    const cancel = (event: Event) => event.preventDefault();
    grid.addEventListener('ae-grid-fill', cancel);
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(data.map((item) => item.name)).to.deep.equal(data.map((_, i) => `Name ${i}`));
    grid.removeEventListener('ae-grid-fill', cancel);
    grid.addEventListener('ae-grid-fill', (event) => {
      const detail = (event as CustomEvent<AeGridFillEventDetail>).detail;
      detail.changes = detail.changes.filter((change) => change.rowId !== 'r3');
    });
    doubleClick(grid);
    await settle(grid);
    expect(data.map((item) => item.name)).to.deep.equal([
      'Name 0',
      'Name 0',
      'Name 0',
      'Name 3',
      'Name 0',
      'Name 0',
    ]);
  });

  it('does nothing when turned off, when there is no row below, or the next row has nothing beside it', async () => {
    const data = items(6);
    data[3].name = '';
    const { grid } = await mountItems(6, {}, data);
    const seen = fills(grid);
    grid.fillDoubleClick = false;
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen.length).to.equal(0);
    grid.fillDoubleClick = true;
    // The last row: nothing below.
    grid.focusCell(5, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen.length).to.equal(0);
    expect(live().textContent).to.equal(
      'Nothing to fill: the next row has no value beside the selection',
    );
    // The row below has an empty cell in the column before the selection.
    grid.focusCell(2, 'qty');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen.length).to.equal(0);
    expect(data.map((item) => item.qty)).to.deep.equal([0, 1, 2, 3, 4, 5]);
  });

  it('stops at the next group row, and fills view rows under a sort and a filter', async () => {
    const data = items(12);
    const { grid } = await mountItems(12, { group: [{ column: 'status' }] }, data);
    grid.expandAll();
    await grid.whenIdle();
    const seen = fills(grid);
    // Row 0 is the group "closed" (rows r6..r11), row 7 the group "open".
    expect(grid.getRowKind(0)).to.equal('group');
    expect(grid.getRowKind(7)).to.equal('group');
    grid.focusCell(2, 'note');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(seen[0].target.endRow).to.equal(6);
    expect(data.map((item) => item.note)).to.deep.equal([
      'note 0',
      'note 1',
      'note 2',
      'note 3',
      'note 4',
      'note 5',
      'note 6',
      'note 7',
      'note 7',
      'note 7',
      'note 7',
      'note 7',
    ]);
    grid.group = [];
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    grid.filters = { qty: { kind: 'number', op: 'lt', value: 4 } };
    await grid.whenIdle();
    // View: r3, r2, r1, r0.
    await select(grid, 1, 1, 'name');
    doubleClick(grid);
    await settle(grid);
    expect(data.slice(0, 5).map((item) => item.name)).to.deep.equal([
      'Name 2',
      'Name 2',
      'Name 2',
      'Name 3',
      'Name 4',
    ]);
  });

  it('stages the cells while batch editing is on, and asks only in request mode', async () => {
    const { grid, data } = await mountItems(8, { editBatch: true });
    grid.focusCell(3, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    expect(grid.pendingCount).to.equal(4);
    expect(data[7].name).to.equal('Name 7');
    expect((cell(grid, 7, 2) as HTMLElement).textContent).to.equal('Name 3');
    grid.discardEdits();
    grid.editBatch = false;
    grid.editMode = 'request';
    await grid.whenIdle();
    const seen = fills(grid);
    await select(grid, 3, 3, 'name');
    doubleClick(grid);
    await settle(grid);
    expect(seen.length).to.equal(1);
    expect(seen[0].changes.length).to.equal(4);
    expect(seen[0].applied).to.equal(undefined);
    expect(data.map((item) => item.name)).to.deep.equal(data.map((_, i) => `Name ${i}`));
  });

  it('survives hostile values beside the selection and markup in what it copies', async () => {
    const data = items(8) as unknown as Array<Record<string, unknown>>;
    data[1].name = '<img src=x onerror=alert(1)>';
    data[2].id = { toString: 1 };
    data[3].id = NaN;
    const { grid } = await mountItems(8, {}, data as never);
    const seen = fills(grid);
    grid.focusCell(1, 'name');
    await grid.whenIdle();
    doubleClick(grid);
    await settle(grid);
    // An object counts as a value; NaN is an empty cell, so the run ends before row 3.
    expect(seen[0].target.endRow).to.equal(2);
    expect(data[2].name).to.equal('<img src=x onerror=alert(1)>');
    expect((cell(grid, 2, 2) as HTMLElement).textContent).to.equal('<img src=x onerror=alert(1)>');
    expect(root(grid).querySelector('img')).to.equal(null);
  });

  it('cuts a fill at 100,000 cells and says so', async function () {
    this.timeout(60000);
    const rowCount = 120_000;
    const a = new Float64Array(rowCount).map((_, i) => i);
    const b = new Float64Array(rowCount);
    b[0] = 7;
    const grid = await mount(
      {
        columns: [
          { id: 'a', type: 'number', width: 100 },
          { id: 'b', type: 'number', width: 100, editable: true },
        ],
        data: { columns: { a, b }, rowCount },
        editMode: 'apply',
        fillHandle: true,
      },
      { width: 500, height: 300 },
    );
    const seen = fills(grid);
    grid.focusCell(0, 'b');
    await grid.whenIdle();
    doubleClick(grid);
    // The walk down the column and the writes are sliced: wait for the event, then for the
    // last slice, which sets `applied`.
    const until = async (done: () => boolean) => {
      const start = Date.now();
      while (!done()) {
        if (Date.now() - start > 45000) throw new Error('timed out waiting for the fill');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    await until(() => seen.length > 0);
    await until(() => seen[0].applied !== undefined);
    await settle(grid);
    expect(seen.length).to.equal(1);
    expect(seen[0].truncated).to.equal(true);
    expect(seen[0].changes.length).to.equal(100_000);
    expect(seen[0].target.endRow).to.equal(100_000);
    expect(b[100_000]).to.equal(7);
    expect(b[100_001]).to.equal(0);
    expect(live().textContent).to.equal('Only the first 100,000 cells were filled');
    expect(grid.undo()).to.equal(true);
    expect(b[1]).to.equal(0);
    expect(b[100_000]).to.equal(0);
  });
});
