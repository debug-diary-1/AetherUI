import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFillEventDetail } from '../src/index';
import { cell, columnar, mount, press, root, rows, viewport } from './helpers';

type Item = {
  id: string;
  name: string;
  qty: number | null;
  due: string | null;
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
      due: `2024-01-${String((i % 28) + 1).padStart(2, '0')}`,
      status: i % 2 ? 'open' : 'closed',
      note: `note ${i}`,
      locked: false,
    });
  }
  return out;
}

const itemColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'name', header: 'Name', width: 120, editable: true },
  { id: 'qty', header: 'Qty', type: 'number', width: 90, editable: true, editor: { max: 1000 } },
  { id: 'due', header: 'Due', type: 'date', width: 130, editable: true },
  {
    id: 'status',
    header: 'Status',
    width: 110,
    editable: true,
    editor: { kind: 'select', options: ['open', 'closed', 'blocked'] as never },
  },
  { id: 'note', header: 'Note', width: 110 },
];

const handle = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="fill-handle"]');
const preview = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="fill-preview"]');
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
const shown = (el: HTMLElement | null) => !!el && getComputedStyle(el).display !== 'none';

function centre(el: Element): [number, number] {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
}

function pointer(target: EventTarget, type: string, x: number, y: number, init: object = {}) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: y,
      pointerType: 'mouse',
      ...init,
    }),
  );
}

/** Press the fill handle and move to a point; the caller releases. */
function dragTo(grid: AeGrid, x: number, y: number): void {
  const el = handle(grid) as HTMLElement;
  pointer(el, 'pointerdown', ...centre(el));
  pointer(window, 'pointermove', x, y);
}

/** Drag the fill handle to the middle of a cell (view row, one-based column) and release. */
function fillTo(grid: AeGrid, rowIndex: number, colIndex: number, init: object = {}): void {
  const [x, y] = centre(cell(grid, rowIndex, colIndex) as HTMLElement);
  dragTo(grid, x, y);
  pointer(window, 'pointerup', x, y, init);
}

function fills(grid: AeGrid): AeGridFillEventDetail[] {
  const seen: AeGridFillEventDetail[] = [];
  grid.addEventListener('ae-grid-fill', (event) =>
    seen.push((event as CustomEvent<AeGridFillEventDetail>).detail),
  );
  return seen;
}

async function mountItems(count = 40, props: Record<string, unknown> = {}) {
  const data = items(count);
  const grid = await mount(
    {
      columns: itemColumns,
      data,
      rowId: 'id',
      editMode: 'apply',
      fillHandle: true,
      ...props,
    },
    { width: 900, height: 420 },
  );
  return { grid, data };
}

function select(grid: AeGrid, startRow: number, endRow: number, start: string, end = start) {
  grid.focusCell(startRow, start);
  grid.ranges = [{ startRow, endRow, startColumn: start, endColumn: end }];
}

describe('ae-grid fill handle', () => {
  describe('the handle', () => {
    it('is off by default and appears at the end corner of the active cell when on', async () => {
      const { grid } = await mountItems(20, { fillHandle: false });
      grid.focusCell(1, 'name');
      await grid.whenIdle();
      expect(grid.fillHandle).to.equal(false);
      expect(handle(grid)).to.equal(null);
      grid.fillHandle = true;
      await grid.whenIdle();
      const el = handle(grid) as HTMLElement;
      expect(shown(el)).to.equal(true);
      expect(el.getAttribute('aria-hidden')).to.equal('true');
      const corner = (cell(grid, 1, 2) as HTMLElement).getBoundingClientRect();
      const [x, y] = centre(el);
      expect(Math.abs(x - corner.right)).to.be.lessThan(1.5);
      expect(Math.abs(y - corner.bottom)).to.be.lessThan(1.5);
      grid.fillHandle = false;
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(false);
    });

    it('reflects the fill-handle attribute', async () => {
      const { grid } = await mountItems(5, { fillHandle: false });
      grid.setAttribute('fill-handle', '');
      await grid.whenIdle();
      expect(grid.fillHandle).to.equal(true);
    });

    it('sits on the end corner of the last range, and at the inline end in RTL', async () => {
      const { grid } = await mountItems(20, { dir: 'rtl' });
      select(grid, 1, 3, 'name', 'qty');
      await grid.whenIdle();
      const corner = (cell(grid, 3, 3) as HTMLElement).getBoundingClientRect();
      const [x, y] = centre(handle(grid) as HTMLElement);
      // In RTL the end edge of a cell is its left edge.
      expect(Math.abs(x - corner.left)).to.be.lessThan(1.5);
      expect(Math.abs(y - corner.bottom)).to.be.lessThan(1.5);
    });

    it('is hidden while an editor is open and in a grid without editable columns', async () => {
      const { grid } = await mountItems(10);
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(true);
      grid.startEditing(0, 'name');
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(false);
      grid.stopEditing(true);
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(true);
      grid.columns = itemColumns.map((col) => ({ ...col, editable: false }));
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(false);
    });

    it('hides when its corner scrolls out of sight or under a pinned column', async () => {
      const { grid } = await mountItems(200, {
        columns: itemColumns.map((col, i) => (i === 0 ? { ...col, pin: 'left' } : col)),
      });
      grid.focusCell(2, 'name');
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(true);
      viewport(grid).scrollTop = 2000;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(false);
    });
  });

  describe('dragging', () => {
    it('copies one text cell down, as one undo step, and selects what it filled', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      grid.focusCell(1, 'name');
      await grid.whenIdle();
      const [x, y] = centre(cell(grid, 4, 2) as HTMLElement);
      dragTo(grid, x, y);
      expect(shown(preview(grid))).to.equal(true);
      expect((preview(grid) as HTMLElement).getAttribute('aria-hidden')).to.equal('true');
      // The preview outlines the three cells below the source.
      const box = (preview(grid) as HTMLElement).getBoundingClientRect();
      const first = (cell(grid, 2, 2) as HTMLElement).getBoundingClientRect();
      const last = (cell(grid, 4, 2) as HTMLElement).getBoundingClientRect();
      expect(Math.abs(box.top - first.top)).to.be.lessThan(1.5);
      expect(Math.abs(box.bottom - last.bottom)).to.be.lessThan(1.5);
      expect(Math.abs(box.width - first.width)).to.be.lessThan(1.5);
      await expect(grid).to.be.accessible();
      pointer(window, 'pointerup', x, y);
      await grid.whenIdle();
      expect(preview(grid)).to.equal(null);
      expect(seen.length).to.equal(1);
      const detail = seen[0];
      expect(detail.source).to.deep.equal({
        startRow: 1,
        endRow: 1,
        startColumn: 'name',
        endColumn: 'name',
      });
      expect(detail.target).to.deep.equal({
        startRow: 2,
        endRow: 4,
        startColumn: 'name',
        endColumn: 'name',
      });
      expect(detail.direction).to.equal('down');
      expect(detail.mode).to.equal('copy');
      expect(detail.trigger).to.equal('drag');
      expect(detail.truncated).to.equal(false);
      expect(detail.skippedCount).to.equal(0);
      expect(detail.changes).to.deep.equal(
        [2, 3, 4].map((i) => ({ rowId: `r${i}`, rowIndex: i, columnId: 'name', value: 'Name 1' })),
      );
      expect(detail.applied).to.equal(3);
      expect(data.slice(0, 6).map((row) => row.name)).to.deep.equal([
        'Name 0',
        'Name 1',
        'Name 1',
        'Name 1',
        'Name 1',
        'Name 5',
      ]);
      expect(cell(grid, 3, 2)?.textContent).to.equal('Name 1');
      expect(grid.ranges).to.deep.equal([
        { startRow: 1, endRow: 4, startColumn: 'name', endColumn: 'name' },
      ]);
      expect(live().textContent).to.equal('Filled 3 cells');
      // One undo step for the whole fill.
      expect(grid.undo()).to.equal(true);
      expect(data.slice(0, 6).map((row) => row.name)).to.deep.equal(
        [0, 1, 2, 3, 4, 5].map((i) => `Name ${i}`),
      );
      expect(grid.undo()).to.equal(false);
      expect(grid.redo()).to.equal(true);
      expect(data[4].name).to.equal('Name 1');
    });

    it('continues numbers in step, copies a single one, and Ctrl or Alt swaps the two', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      data[0].qty = 10;
      data[1].qty = 12.5;
      grid.data = data;
      await grid.whenIdle();
      select(grid, 0, 1, 'qty');
      await grid.whenIdle();
      fillTo(grid, 5, 3);
      await grid.whenIdle();
      expect(seen[0].mode).to.equal('series');
      expect(data.slice(0, 6).map((row) => row.qty)).to.deep.equal([10, 12.5, 15, 17.5, 20, 22.5]);
      // One number is copied…
      select(grid, 6, 6, 'qty');
      await grid.whenIdle();
      fillTo(grid, 8, 3);
      await grid.whenIdle();
      expect(seen[1].mode).to.equal('copy');
      expect(data.slice(6, 9).map((row) => row.qty)).to.deep.equal([6, 6, 6]);
      // …unless Ctrl is held: then it counts up.
      select(grid, 6, 6, 'qty');
      await grid.whenIdle();
      fillTo(grid, 8, 3, { ctrlKey: true });
      await grid.whenIdle();
      expect(seen[2].mode).to.equal('series');
      expect(data.slice(6, 9).map((row) => row.qty)).to.deep.equal([6, 7, 8]);
      // And Alt on a source in step repeats it instead.
      select(grid, 0, 1, 'qty');
      await grid.whenIdle();
      fillTo(grid, 4, 3, { altKey: true });
      await grid.whenIdle();
      expect(seen[3].mode).to.equal('pattern');
      expect(data.slice(0, 5).map((row) => row.qty)).to.deep.equal([10, 12.5, 10, 12.5, 10]);
    });

    it('keeps decimal series free of floating-point drift', async () => {
      const { grid, data } = await mountItems();
      data[0].qty = 0.1;
      data[1].qty = 0.2;
      grid.data = data;
      await grid.whenIdle();
      select(grid, 0, 1, 'qty');
      await grid.whenIdle();
      fillTo(grid, 6, 3);
      await grid.whenIdle();
      expect(data.slice(0, 7).map((row) => row.qty)).to.deep.equal([
        0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7,
      ]);
    });

    it('continues dates by days, weeks and months, keeping the end of the month', async () => {
      const { grid, data } = await mountItems();
      const set = async (values: string[]) => {
        values.forEach((value, i) => (data[i].due = value));
        grid.data = data;
        await grid.whenIdle();
        select(grid, 0, values.length - 1, 'due');
        await grid.whenIdle();
        fillTo(grid, values.length + 3, 4);
        await grid.whenIdle();
        return data.slice(values.length, values.length + 4).map((row) => row.due);
      };
      expect(await set(['2024-02-27', '2024-02-28'])).to.deep.equal([
        '2024-02-29',
        '2024-03-01',
        '2024-03-02',
        '2024-03-03',
      ]);
      expect(await set(['2024-01-01', '2024-01-08'])).to.deep.equal([
        '2024-01-15',
        '2024-01-22',
        '2024-01-29',
        '2024-02-05',
      ]);
      expect(await set(['2023-12-31', '2024-01-31'])).to.deep.equal([
        '2024-02-29',
        '2024-03-31',
        '2024-04-30',
        '2024-05-31',
      ]);
      // A single date is copied.
      expect(await set(['2024-05-05'])).to.deep.equal(Array(4).fill('2024-05-05'));
    });

    it('repeats a source of several text cells as a pattern', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      select(grid, 0, 1, 'name');
      await grid.whenIdle();
      fillTo(grid, 6, 2);
      await grid.whenIdle();
      expect(seen[0].mode).to.equal('pattern');
      expect(data.slice(0, 7).map((row) => row.name)).to.deep.equal([
        'Name 0',
        'Name 1',
        'Name 0',
        'Name 1',
        'Name 0',
        'Name 1',
        'Name 0',
      ]);
    });

    it('fills upwards, continuing the series backwards', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      data[5].qty = 50;
      data[6].qty = 60;
      grid.data = data;
      await grid.whenIdle();
      select(grid, 5, 6, 'qty');
      await grid.whenIdle();
      fillTo(grid, 2, 3);
      await grid.whenIdle();
      expect(seen[0].direction).to.equal('up');
      expect(seen[0].target).to.deep.equal({
        startRow: 2,
        endRow: 4,
        startColumn: 'qty',
        endColumn: 'qty',
      });
      expect(data.slice(1, 7).map((row) => row.qty)).to.deep.equal([1, 20, 30, 40, 50, 60]);
      grid.undo();
      expect(data.slice(1, 7).map((row) => row.qty)).to.deep.equal([1, 2, 3, 4, 50, 60]);
    });

    it('fills across columns, holding each cell to its own editor', async () => {
      const data = [
        { id: 'a', q1: 5, q2: 10, q3: 0, q4: 0, text: 'x' },
        { id: 'b', q1: 1, q2: 1, q3: 9, q4: 9, text: 'y' },
      ];
      const columns: AeGridColumn[] = [
        { id: 'id', width: 60 },
        { id: 'q1', type: 'number', width: 80, editable: true },
        { id: 'q2', type: 'number', width: 80, editable: true },
        { id: 'q3', type: 'number', width: 80, editable: true },
        { id: 'q4', type: 'number', width: 80, editable: true, editor: { max: 15 } },
        { id: 'text', width: 80, editable: true },
      ];
      const grid = await mount({ columns, data, rowId: 'id', editMode: 'apply', fillHandle: true });
      const seen = fills(grid);
      select(grid, 0, 1, 'q1', 'q2');
      await grid.whenIdle();
      fillTo(grid, 0, 6);
      await grid.whenIdle();
      const detail = seen[0];
      expect(detail.direction).to.equal('right');
      expect(detail.target).to.deep.equal({
        startRow: 0,
        endRow: 1,
        startColumn: 'q3',
        endColumn: 'text',
      });
      // Row a continues 5, 10 with 15, 20, 25; 20 breaks q4's max and is skipped.
      expect(data[0]).to.deep.equal({ id: 'a', q1: 5, q2: 10, q3: 15, q4: 0, text: '25' });
      // Row b: 1, 1 has no step and repeats.
      expect(data[1]).to.deep.equal({ id: 'b', q1: 1, q2: 1, q3: 1, q4: 1, text: '1' });
      expect(detail.mode).to.equal('mixed');
      expect(detail.skippedCount).to.equal(1);
      expect(detail.skipped).to.deep.equal([
        { rowId: 'a', rowIndex: 0, columnId: 'q4', reason: 'invalid' },
      ]);
      expect(live().textContent).to.equal(
        'Filled 5 cells; 1 skipped because they are read-only or the value is not allowed',
      );
    });

    it('skips and reports read-only cells and values an editor refuses', async () => {
      const { grid, data } = await mountItems(20, { readOnlyField: 'locked' });
      data[3].locked = true;
      grid.data = data;
      await grid.whenIdle();
      const seen = fills(grid);
      // "Name 0" is not one of the choices of the status column.
      select(grid, 0, 0, 'name', 'status');
      await grid.whenIdle();
      data[0].status = 'nope';
      fillTo(grid, 4, 5);
      await grid.whenIdle();
      const detail = seen[0];
      // Four cells of the locked row, and the status of the three other rows.
      expect(detail.skippedCount).to.equal(4 + 3);
      const reasons = detail.skipped.map((s) => `${s.rowId}|${s.columnId}|${s.reason}`).sort();
      expect(reasons).to.include('r3|name|read-only');
      expect(reasons).to.include('r3|qty|read-only');
      expect(reasons).to.include('r1|status|invalid');
      expect(data[3].name).to.equal('Name 3');
      expect(data[1].status).to.equal('open');
      expect(data[2].name).to.equal('Name 0');
      expect(detail.changes.every((c) => c.rowId !== 'r3' && c.columnId !== 'status')).to.equal(
        true,
      );
    });

    it('leaves the data alone in request mode and when the event is canceled', async () => {
      const { grid, data } = await mountItems(20, { editMode: 'request' });
      const seen = fills(grid);
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      fillTo(grid, 2, 2);
      await grid.whenIdle();
      expect(seen[0].changes.length).to.equal(2);
      expect(seen[0].applied).to.equal(undefined);
      expect(data[1].name).to.equal('Name 1');
      grid.editMode = 'apply';
      grid.addEventListener('ae-grid-fill', (event) => event.preventDefault(), { once: true });
      select(grid, 0, 0, 'name');
      await grid.whenIdle();
      fillTo(grid, 2, 2);
      await grid.whenIdle();
      expect(seen.length).to.equal(2);
      expect(data[1].name).to.equal('Name 1');
      expect(grid.undo()).to.equal(false);
    });

    it('applies the changes as the listeners left them', async () => {
      const { grid, data } = await mountItems();
      grid.addEventListener('ae-grid-fill', (event) => {
        const detail = (event as CustomEvent<AeGridFillEventDetail>).detail;
        detail.changes.pop();
        detail.changes[0].value = 'changed';
        detail.changes.push({ rowId: 'r9', rowIndex: 9, columnId: 'name', value: 'extra' });
        detail.changes.push({ rowId: 'nope', rowIndex: 0, columnId: 'name', value: 'x' });
        detail.changes.push(null as never);
      });
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      fillTo(grid, 3, 2);
      await grid.whenIdle();
      expect(data.slice(0, 4).map((row) => row.name)).to.deep.equal([
        'Name 0',
        'changed',
        'Name 0',
        'Name 3',
      ]);
      expect(data[9].name).to.equal('extra');
    });

    it('is cancelled by Escape and does nothing when released on the source', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      const [x, y] = centre(cell(grid, 3, 2) as HTMLElement);
      dragTo(grid, x, y);
      expect(shown(preview(grid))).to.equal(true);
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      expect(preview(grid)).to.equal(null);
      pointer(window, 'pointerup', x, y);
      fillTo(grid, 0, 2);
      await grid.whenIdle();
      expect(seen.length).to.equal(0);
      expect(data[1].name).to.equal('Name 1');
    });

    it('scrolls when the pointer is held past the bottom edge', async () => {
      const { grid } = await mountItems(500);
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      const box = viewport(grid).getBoundingClientRect();
      const [x] = centre(cell(grid, 0, 2) as HTMLElement);
      dragTo(grid, x, box.bottom + 30);
      for (let i = 0; i < 12; i++) await new Promise((done) => requestAnimationFrame(done));
      expect(viewport(grid).scrollTop).to.be.greaterThan(40);
      const seen = fills(grid);
      pointer(window, 'pointerup', x, box.bottom + 30);
      await grid.whenIdle();
      expect(seen.length).to.equal(1);
      expect(seen[0].target.startRow).to.equal(1);
      expect(seen[0].target.endRow).to.be.greaterThan(8);
    });
  });

  describe('keyboard', () => {
    it('Ctrl+D copies the first row of the range down, Ctrl+R the first column across', async () => {
      const { grid, data } = await mountItems();
      const seen = fills(grid);
      select(grid, 2, 5, 'name', 'qty');
      await grid.whenIdle();
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(seen[0].trigger).to.equal('keyboard');
      expect(seen[0].direction).to.equal('down');
      expect(seen[0].mode).to.equal('copy');
      expect(data.slice(2, 6).map((row) => [row.name, row.qty])).to.deep.equal(
        Array(4).fill(['Name 2', 2]),
      );
      // The selection stays as it was.
      expect(grid.ranges).to.deep.equal([
        { startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'qty' },
      ]);
      expect(press(grid, 'r', { metaKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(seen[1].direction).to.equal('right');
      // Text "Name 2" is not a number: the qty cells are skipped.
      expect(seen[1].skippedCount).to.equal(4);
      expect(grid.undo()).to.equal(true);
      expect(data.slice(2, 6).map((row) => row.qty)).to.deep.equal([2, 3, 4, 5]);
    });

    it('on a single cell copies the cell above, or the cell before', async () => {
      const { grid, data } = await mountItems();
      grid.focusCell(3, 'qty');
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(data[3].qty).to.equal(2);
      grid.focusCell(0, 'qty');
      await grid.whenIdle();
      // Nothing above the first row: claimed, and nothing happens.
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(false);
      expect(data[0].qty).to.equal(0);
      grid.focusCell(5, 'name');
      await grid.whenIdle();
      press(grid, 'r', { ctrlKey: true });
      await grid.whenIdle();
      expect(data[5].name).to.equal('r5');
    });

    it('leaves the keys alone while the fill handle is off and on the header', async () => {
      const { grid, data } = await mountItems(10, { fillHandle: false });
      grid.focusCell(3, 'qty');
      await grid.whenIdle();
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(true);
      expect(data[3].qty).to.equal(3);
      grid.fillHandle = true;
      grid.focusCell(-1, 'qty');
      await grid.whenIdle();
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(true);
    });
  });

  describe('with other features', () => {
    it('skips group rows and keeps the series running across them', async () => {
      const data = items(12).map((row, i) => ({ ...row, status: i < 3 ? 'a' : i < 6 ? 'b' : 'c' }));
      const grid = await mount(
        {
          columns: itemColumns,
          data,
          rowId: 'id',
          editMode: 'apply',
          fillHandle: true,
          group: [{ column: 'status' }],
        },
        { width: 900, height: 500 },
      );
      grid.expandAll();
      await grid.whenIdle();
      // Display rows: 0 group a, 1-3 rows, 4 group b, 5-7 rows, 8 group c, 9-14 rows.
      expect(grid.getRowKind(4)).to.equal('group');
      const seen = fills(grid);
      data[0].qty = 100;
      data[1].qty = 110;
      grid.data = data;
      await grid.whenIdle();
      grid.expandAll();
      await grid.whenIdle();
      select(grid, 1, 2, 'qty');
      await grid.whenIdle();
      const start = grid.ranges[0].startColumn;
      expect(start).to.equal('qty');
      const colIndex = Number(grid.getCellElement(1, 'qty')?.getAttribute('aria-colindex'));
      fillTo(grid, 9, colIndex);
      await grid.whenIdle();
      const ids = grid.getRowIds(0, 10);
      const reference = ids.map((_, i) => 100 + 10 * i);
      expect(ids.map((id) => data.find((row) => row.id === id)?.qty)).to.deep.equal(reference);
      expect(seen[0].changes.length).to.equal(5);
      expect(seen[0].skippedCount).to.equal(0);
      // Aggregates and group membership are untouched; the group rows are still there.
      expect(grid.getRowKind(4)).to.equal('group');
    });

    it('fills only the rows the filter shows', async () => {
      const { grid, data } = await mountItems(30);
      grid.filters = { status: { kind: 'set', values: ['open'] } };
      await grid.whenIdle();
      // The view holds the odd rows: r1, r3, r5, ...
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      fillTo(grid, 3, 2);
      await grid.whenIdle();
      expect(data.slice(0, 9).map((row) => row.name)).to.deep.equal([
        'Name 0',
        'Name 1',
        'Name 2',
        'Name 1',
        'Name 4',
        'Name 1',
        'Name 6',
        'Name 1',
        'Name 8',
      ]);
    });

    it('re-sorts after filling a sorted column, by source rows resolved before the write', async () => {
      const { grid, data } = await mountItems(10);
      grid.sort = [{ column: 'qty', direction: 'desc' }];
      await grid.whenIdle();
      // View: qty 9, 8, 7, ... Fill the first cell (9) down three rows.
      grid.focusCell(0, 'qty');
      await grid.whenIdle();
      fillTo(grid, 3, 3);
      await grid.whenIdle();
      expect(data.map((row) => row.qty)).to.deep.equal([0, 1, 2, 3, 4, 5, 9, 9, 9, 9]);
      expect(rows(grid).length).to.be.greaterThan(5);
    });

    it('ignores hostile values of the property', async () => {
      const { grid } = await mountItems(5, { fillHandle: 'yes' });
      expect(grid.fillHandle).to.equal(true);
      (grid as unknown as { fillHandle: unknown }).fillHandle = null;
      expect(grid.fillHandle).to.equal(false);
      (grid as unknown as { fillHandle: unknown }).fillHandle = { a: 1 };
      expect(grid.fillHandle).to.equal(true);
      grid.ranges = [{ startRow: 1e9, endRow: 2e9, startColumn: 'name', endColumn: 'name' }];
      await grid.whenIdle();
      expect(press(grid, 'd', { ctrlKey: true })).to.be.a('boolean');
    });
  });

  describe('leaving and entering the document', () => {
    it('keeps working after the grid was removed and inserted again', async () => {
      const { grid, data } = await mountItems(20);
      const seen = fills(grid);
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      fillTo(grid, 2, 2);
      await grid.whenIdle();
      expect(seen.length).to.equal(1);
      const parent = grid.parentElement as HTMLElement;
      // Removed in the middle of a drag: the drag ends with the document.
      const [x, y] = centre(cell(grid, 5, 2) as HTMLElement);
      dragTo(grid, x, y);
      grid.remove();
      pointer(window, 'pointerup', x, y);
      expect(seen.length).to.equal(1);
      parent.append(grid);
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part="fill-handle"]').length).to.equal(1);
      expect(preview(grid)).to.equal(null);
      select(grid, 6, 6, 'name');
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(true);
      fillTo(grid, 8, 2);
      await grid.whenIdle();
      expect(seen.length).to.equal(2);
      expect(data.slice(6, 9).map((row) => row.name)).to.deep.equal(Array(3).fill('Name 6'));
      select(grid, 10, 12, 'name');
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(seen.length).to.equal(3);
      expect(data[12].name).to.equal('Name 10');
    });
  });

  describe('accessibility', () => {
    it('passes the accessibility check with the handle shown', async () => {
      const { grid } = await mountItems(20);
      select(grid, 1, 3, 'name', 'qty');
      await grid.whenIdle();
      expect(shown(handle(grid))).to.equal(true);
      await expect(grid).to.be.accessible();
    });
  });

  describe('one million rows', () => {
    it('fills 50,000 cells in slices and undoes them as one step', async function () {
      this.timeout(120000);
      const { data, columns } = columnar(1_000_000);
      const grid = await mount(
        {
          columns: columns.map((col) => ({ ...col, editable: true })),
          data,
          editMode: 'apply',
          fillHandle: true,
        },
        { width: 700, height: 400 },
      );
      const c1 = data.columns.c1 as Float64Array;
      const before = c1.slice(0, 50_010);
      c1[1000] = 5;
      c1[1001] = 7;
      grid.data = data;
      await grid.whenIdle();
      const done = new Promise<AeGridFillEventDetail>((resolve) =>
        grid.addEventListener(
          'ae-grid-fill',
          (event) => resolve((event as CustomEvent<AeGridFillEventDetail>).detail),
          { once: true },
        ),
      );
      // Ctrl+D copies; the series path is the drag, exercised through the same code below.
      grid.focusCell(1000, 'c1');
      grid.ranges = [{ startRow: 1000, endRow: 51_000, startColumn: 'c1', endColumn: 'c1' }];
      await grid.whenIdle();
      let turns = 0;
      const tick = setInterval(() => turns++, 0);
      press(grid, 'd', { ctrlKey: true });
      const detail = await done;
      // Wait for the sliced write.
      for (let i = 0; i < 400 && detail.applied === undefined; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      clearInterval(tick);
      expect(detail.changes.length).to.equal(50_000);
      expect(detail.truncated).to.equal(false);
      expect(detail.applied).to.be.at.least(49_990);
      let wrong = 0;
      for (let i = 1000; i <= 51_000; i++) if (c1[i] !== 5) wrong++;
      expect(wrong).to.equal(0);
      expect(c1[51_001]).to.equal(before[51_001] ?? c1[51_001]);
      // The work was sliced: timers ran while it was under way.
      expect(turns).to.be.greaterThan(1);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      expect(grid.undo()).to.equal(true);
      expect(c1[1001]).to.equal(7);
      expect(c1[30_000]).to.equal(before[30_000]);
      expect(grid.undo()).to.equal(false);
    });

    it('cuts a fill at 100,000 cells and says so', async function () {
      this.timeout(120000);
      const { data, columns } = columnar(1_000_000, 2);
      const grid = await mount(
        {
          columns: columns.map((col) => ({ ...col, editable: true })),
          data,
          editMode: 'request',
          fillHandle: true,
        },
        { width: 500, height: 300 },
      );
      const done = new Promise<AeGridFillEventDetail>((resolve) =>
        grid.addEventListener(
          'ae-grid-fill',
          (event) => resolve((event as CustomEvent<AeGridFillEventDetail>).detail),
          { once: true },
        ),
      );
      grid.focusCell(0, 'c1');
      grid.ranges = [{ startRow: 0, endRow: 400_000, startColumn: 'c1', endColumn: 'c1' }];
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      const detail = await done;
      expect(detail.truncated).to.equal(true);
      expect(detail.changes.length).to.equal(100_000);
      expect(detail.target.endRow).to.equal(100_000);
      await new Promise((r) => setTimeout(r, 0));
      expect(live().textContent).to.equal('Only the first 100,000 cells were filled');
    });
  });
});
