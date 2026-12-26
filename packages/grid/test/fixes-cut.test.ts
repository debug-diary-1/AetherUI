import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridCellEditEventDetail, AeGridCutEventDetail } from '../src/index';
import { mount, root } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

/** Dispatch the clipboard event the browser sends for Ctrl/⌘+X. */
function cutEvent(target: Element) {
  const event = new ClipboardEvent('cut', {
    clipboardData: new DataTransfer(),
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

const focusedCell = (grid: AeGrid) => root(grid).activeElement as HTMLElement;
const settle = async (grid: AeGrid) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await grid.whenIdle();
};

interface Row {
  id: number;
  name: string;
  qty: number | null;
  code: string;
  note: string;
  done: boolean;
  locked: boolean;
}

const makeRows = (): Row[] =>
  Array.from({ length: 8 }, (_, i) => ({
    id: i,
    name: `name ${i}`,
    qty: i * 10,
    code: `C${i}`,
    note: `note ${i}`,
    done: i % 2 === 0,
    locked: i === 2,
  }));

const columns = [
  { id: 'id', type: 'number' as const },
  { id: 'name', editable: true },
  { id: 'qty', type: 'number' as const, editable: true },
  // Not editable.
  { id: 'code' },
  { id: 'note', editable: true, editor: { kind: 'text' as const, required: true } },
  { id: 'done', type: 'boolean' as const, editable: true },
];

async function mountCut(extra: Record<string, unknown> = {}) {
  const data = makeRows();
  const grid = await mount({
    columns,
    data,
    rowId: 'id',
    cellSelection: 'range',
    editMode: 'apply',
    readOnlyField: 'locked',
    ...extra,
  });
  return { grid, data };
}

describe('ae-grid fixes: cut', () => {
  it('copies the range and clears its editable cells as one undo step', async () => {
    const { grid, data } = await mountCut();
    const edits: AeGridCellEditEventDetail[] = [];
    const cuts: AeGridCutEventDetail[] = [];
    grid.addEventListener('ae-grid-cell-edit', (e) => edits.push((e as CustomEvent).detail));
    grid.addEventListener('ae-grid-cut', (e) => cuts.push((e as CustomEvent).detail));
    grid.focusCell(1, 'name');
    grid.ranges = [{ startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'code' }];
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    // The clipboard has the cells as they were, like a copy.
    expect(event.defaultPrevented).to.equal(true);
    expect(event.clipboardData?.getData('text/plain')).to.equal(
      'name 1\t10\tC1\nname 2\t20\tC2\nname 3\t30\tC3',
    );
    await settle(grid);
    // Editable cells are emptied; the read-only row (2) and the column that is not editable stay.
    expect(data.slice(1, 4).map((row) => [row.name, row.qty, row.code])).to.deep.equal([
      ['', null, 'C1'],
      ['name 2', 20, 'C2'],
      ['', null, 'C3'],
    ]);
    expect(grid.getCellElement(1, 'name')?.textContent).to.equal('');
    expect(edits.map((edit) => `${edit.rowId}:${edit.columnId}:${edit.source}`)).to.deep.equal([
      '1:name:user',
      '1:qty:user',
      '3:name:user',
      '3:qty:user',
    ]);
    expect(cuts).to.deep.equal([
      {
        rowCount: 3,
        columnCount: 3,
        cellCount: 9,
        written: true,
        truncated: false,
        cleared: 4,
        requested: 4,
        readOnly: 5,
        required: 0,
        source: 'user',
      },
    ]);
    // Announced, with what was left alone.
    expect(live()).to.contain('Cut 4 cells');
    expect(live()).to.contain('5');

    // One undo step brings every cell back; redo cuts again.
    expect(grid.undo()).to.equal(true);
    await grid.whenIdle();
    expect(data.slice(1, 4).map((row) => [row.name, row.qty])).to.deep.equal([
      ['name 1', 10],
      ['name 2', 20],
      ['name 3', 30],
    ]);
    expect(grid.undo()).to.equal(false);
    expect(grid.redo()).to.equal(true);
    expect(data[1].name).to.equal('');
  });

  it('leaves cells that must have a value, and checkboxes, and says so', async () => {
    const { grid, data } = await mountCut();
    grid.focusCell(4, 'note');
    grid.ranges = [{ startRow: 4, endRow: 5, startColumn: 'note', endColumn: 'done' }];
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal('note 4\ttrue\nnote 5\tfalse');
    await settle(grid);
    expect(data.slice(4, 6).map((row) => [row.note, row.done])).to.deep.equal([
      ['note 4', true],
      ['note 5', false],
    ]);
    expect(live()).to.contain('Cut 0 cells');
    expect(live()).to.contain('4 must have a value');
    expect(grid.undo()).to.equal(false);
  });

  it('cuts the active cell when there is no range, through the method too', async () => {
    const { grid, data } = await mountCut({ cellSelection: 'none' });
    grid.focusCell(6, 'name');
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal('name 6');
    await settle(grid);
    expect(data[6].name).to.equal('');
    expect(live()).to.contain('Cut 1 cell');

    // From code: the same, with the result of the copy and of the clearing.
    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
    let written = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text: string) {
          written = text;
        },
      },
    });
    try {
      grid.focusCell(7, 'qty');
      const result = await grid.cut();
      expect(result).to.deep.include({
        text: '70',
        cellCount: 1,
        written: true,
        cleared: 1,
        requested: 1,
        readOnly: 0,
        required: 0,
      });
      expect(written).to.equal('70');
      expect(data[7].qty).to.equal(null);

      // A clipboard that refuses: nothing is cleared, and that is said.
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          async writeText() {
            throw new DOMException('denied', 'NotAllowedError');
          },
        },
      });
      grid.focusCell(5, 'name');
      const refused = await grid.cut();
      expect(refused).to.deep.include({ written: false, cleared: 0, requested: 0 });
      expect(data[5].name).to.equal('name 5');
      expect(live()).to.contain('nothing was cleared');
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    }
  });

  it('asks for every change with cancelable events in request mode and writes nothing', async () => {
    const { grid, data } = await mountCut({ editMode: 'request' });
    const edits: AeGridCellEditEventDetail[] = [];
    grid.addEventListener('ae-grid-cell-edit', (e) => {
      const detail = (e as CustomEvent<AeGridCellEditEventDetail>).detail;
      edits.push(detail);
      if (detail.rowId === 1) e.preventDefault();
    });
    const cuts: AeGridCutEventDetail[] = [];
    grid.addEventListener('ae-grid-cut', (e) => cuts.push((e as CustomEvent).detail));
    grid.focusCell(0, 'name');
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'qty' }];
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal('name 0\t0\nname 1\t10');
    await settle(grid);
    expect(
      edits.map((edit) => [edit.rowId, edit.columnId, edit.oldValue, edit.newValue]),
    ).to.deep.equal([
      [0, 'name', 'name 0', ''],
      [0, 'qty', 0, null],
      [1, 'name', 'name 1', ''],
      [1, 'qty', 10, null],
    ]);
    // The grid wrote nothing; the application owns the data.
    expect(data.slice(0, 2).map((row) => [row.name, row.qty])).to.deep.equal([
      ['name 0', 0],
      ['name 1', 10],
    ]);
    expect(cuts[0]).to.deep.include({ cleared: 0, requested: 2, readOnly: 0, cellCount: 4 });
    expect(live()).to.contain('2');
    expect(grid.undo()).to.equal(false);
  });

  it('copies but clears nothing in a grid that cannot be edited, and leaves text fields alone', async () => {
    const data = makeRows();
    const grid = await mount({
      columns: columns.map((col) => ({ ...col, editable: false })),
      data,
      rowId: 'id',
      cellSelection: 'range',
      filterRow: true,
    });
    grid.focusCell(0, 'name');
    grid.ranges = [{ startRow: 0, endRow: 0, startColumn: 'name', endColumn: 'qty' }];
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal('name 0\t0');
    await settle(grid);
    expect(data[0].name).to.equal('name 0');
    expect(live()).to.contain('cannot be edited');

    // Ctrl+X in a text field of the grid is the field's own.
    const input = grid.getCellElement(-1, 'name')?.querySelector('input') as HTMLInputElement;
    input.focus();
    const inField = cutEvent(input);
    expect(inField.defaultPrevented).to.equal(false);
    expect(inField.clipboardData?.getData('text/plain')).to.equal('');
  });

  it('cuts ranges set from code when no cell has had focus yet', async () => {
    const { grid, data } = await mountCut();
    const cuts: AeGridCutEventDetail[] = [];
    grid.addEventListener('ae-grid-cut', (e) => cuts.push((e as CustomEvent).detail));
    // No focusCell(): the grid has ranges, and its active cell is still a header.
    grid.ranges = [{ startRow: 3, endRow: 4, startColumn: 'name', endColumn: 'code' }];
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(-1);

    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
    let written = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text: string) {
          written = text;
        },
      },
    });
    try {
      const result = await grid.cut();
      // What was copied is what is emptied: the copy does not need an active cell, so the
      // clearing must not either.
      expect(written).to.equal('name 3\t30\tC3\nname 4\t40\tC4');
      expect(result).to.deep.include({
        cellCount: 6,
        written: true,
        cleared: 4,
        requested: 4,
        readOnly: 2,
        required: 0,
      });
      expect(data.slice(3, 5).map((row) => [row.name, row.qty, row.code])).to.deep.equal([
        ['', null, 'C3'],
        ['', null, 'C4'],
      ]);
      expect(cuts).to.have.length(1);
      expect(cuts[0]).to.deep.include({ cleared: 4, readOnly: 2, source: 'api' });
      expect(live()).to.contain('Cut 4 cells');
      // One undo step, as with a focused cell.
      expect(grid.undo()).to.equal(true);
      await grid.whenIdle();
      expect(data.slice(3, 5).map((row) => [row.name, row.qty])).to.deep.equal([
        ['name 3', 30],
        ['name 4', 40],
      ]);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    }
  });

  it('refuses a selection that is too large to clear, without copying half a cut', async function () {
    this.timeout(30_000);
    const n = 60_000;
    const a = Array.from({ length: n }, (_, i) => `a${i}`);
    const b = Array.from({ length: n }, (_, i) => `b${i}`);
    const grid = await mount({
      columns: [
        { id: 'a', editable: true },
        { id: 'b', editable: true },
      ],
      data: { columns: { a, b }, rowCount: n },
      cellSelection: 'range',
      editMode: 'apply',
    });
    grid.focusCell(0, 'a');
    grid.ranges = [{ startRow: 0, endRow: n - 1, startColumn: 'a', endColumn: 'b' }];
    await grid.whenIdle();
    const event = cutEvent(focusedCell(grid));
    await settle(grid);
    expect(event.clipboardData?.getData('text/plain')).to.equal('');
    expect(a[0]).to.equal('a0');
    expect(live()).to.contain('Too many cells');
  });
});
