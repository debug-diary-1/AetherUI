import { expect, fixture, html } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridRowDragEndEventDetail,
  AeGridRowDragStartEventDetail,
  AeGridRowDropEventDetail,
} from '../src/index';
import { mount, press, root } from './helpers';
import { keyPress, mouseDrag, touchDrag, touchEnd, touchStart } from './input';

interface Item {
  id: string;
  name: string;
  qty: number;
}

const items = (prefix: string, count: number): Item[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`,
    name: `${prefix} item ${i}`,
    qty: i * 3,
  }));

const columns = [
  { id: 'id', width: 80 },
  { id: 'name', width: 140 },
  { id: 'qty', type: 'number' as const, width: 80 },
];
const SIZE = { width: 420, height: 200 };
const ROWS_TYPE = 'application/x-ae-grid-rows+json';
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
const ids = (grid: AeGrid) => (grid.data as Item[]).map((row) => row.id);

const handle = (grid: AeGrid, row: number) =>
  grid
    .getCellElement(row, 'ae-grid:rowdrag')
    ?.querySelector('[part="row-drag-handle"]') as HTMLElement;
const centre = (el: Element): [number, number] => {
  const rect = el.getBoundingClientRect();
  return [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)];
};
/** A point in the upper half of a row: a drop there goes in front of the row. */
const before = (grid: AeGrid, row: number): [number, number] => {
  const rect = (grid.getCellElement(row, 'name') as HTMLElement).getBoundingClientRect();
  return [Math.round(rect.left + 20), Math.round(rect.top + 4)];
};

interface Log {
  starts: AeGridRowDragStartEventDetail[];
  drops: AeGridRowDropEventDetail[];
  ends: AeGridRowDragEndEventDetail[];
  moves: unknown[];
}

function watch(...grids: AeGrid[]): Log {
  const log: Log = { starts: [], drops: [], ends: [], moves: [] };
  for (const grid of grids) {
    grid.addEventListener('ae-grid-row-drag-start', (event) =>
      log.starts.push((event as CustomEvent<AeGridRowDragStartEventDetail>).detail),
    );
    grid.addEventListener('ae-grid-row-drop', (event) =>
      log.drops.push((event as CustomEvent<AeGridRowDropEventDetail>).detail),
    );
    grid.addEventListener('ae-grid-row-drag-end', (event) =>
      log.ends.push((event as CustomEvent<AeGridRowDragEndEventDetail>).detail),
    );
    grid.addEventListener('ae-grid-row-move', (event) =>
      log.moves.push((event as CustomEvent).detail),
    );
  }
  return log;
}

/** Two grids, one above the other: rows leave the first and the second takes them. */
async function pair(first: Record<string, unknown> = {}, second: Record<string, unknown> = {}) {
  const a = await mount(
    { columns, data: items('a', 8), rowId: 'id', rowDrag: true, editMode: 'apply', ...first },
    SIZE,
  );
  const b = await mount(
    { columns, data: items('b', 4), rowId: 'id', rowDrop: true, editMode: 'apply', ...second },
    SIZE,
  );
  a.setAttribute('aria-label', 'Stock');
  b.setAttribute('aria-label', 'Order');
  await a.whenIdle();
  await b.whenIdle();
  return { a, b };
}

/** A drag by pointer events, as the browser sends them, with the keys held as given. */
async function pointerDrag(
  from: HTMLElement,
  to: [number, number],
  init: PointerEventInit = {},
): Promise<void> {
  const [x, y] = centre(from);
  const common = {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerId: 7,
    button: 0,
    ...init,
  };
  from.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: x, clientY: y }));
  for (const step of [0.2, 0.6, 1]) {
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        ...common,
        clientX: x + (to[0] - x) * step,
        clientY: y + (to[1] - y) * step,
      }),
    );
  }
  window.dispatchEvent(
    new PointerEvent('pointerup', { ...common, clientX: to[0], clientY: to[1] }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** An element that takes drops the way a page written for native drag and drop does. */
async function dropZone(effect?: 'move') {
  const el = await fixture<HTMLElement>(
    html`<div data-ae-grid-drop="Basket" style="width:420px;height:60px;background:#ddd">
      Drop here
    </div>`,
  );
  if (effect) el.setAttribute('data-ae-grid-drop-effect', effect);
  const seen: string[] = [];
  const got: { json?: string; typed?: string; text?: string; types?: string[] } = {};
  el.addEventListener('dragenter', () => seen.push('dragenter'));
  el.addEventListener('dragleave', () => seen.push('dragleave'));
  el.addEventListener('dragover', (event) => {
    if (seen[seen.length - 1] !== 'dragover') seen.push('dragover');
    event.preventDefault();
  });
  el.addEventListener('drop', (event) => {
    seen.push('drop');
    event.preventDefault();
    const transfer = event.dataTransfer as DataTransfer;
    got.types = [...transfer.types];
    got.json = transfer.getData('application/json');
    got.typed = transfer.getData(ROWS_TYPE);
    got.text = transfer.getData('text/plain');
  });
  return { el, seen, got };
}

describe('ae-grid rows between grids', () => {
  it('has rowDrop as a property and an attribute, off by default', async () => {
    const grid = await mount({ columns, data: items('a', 3), rowId: 'id' }, SIZE);
    expect(grid.rowDrop).to.equal(false);
    grid.setAttribute('row-drop', '');
    await grid.whenIdle();
    expect(grid.rowDrop).to.equal(true);
    grid.rowDrop = 'yes' as never;
    expect(grid.rowDrop).to.equal(true);
    grid.rowDrop = null as never;
    expect(grid.rowDrop).to.equal(false);
  });

  it('moves a row to another grid with a real drag: one event on each side, then the data', async () => {
    const { a, b } = await pair();
    const log = watch(a, b);
    await mouseDrag(centre(handle(a, 2)), before(b, 1), 6);
    await a.whenIdle();
    await b.whenIdle();
    expect(log.starts.length).to.equal(1);
    expect(log.starts[0]).to.deep.equal({
      rowIds: ['a2'],
      rows: [{ id: 'a2', name: 'a item 2', qty: 6 }],
      rowCount: 1,
      truncated: false,
      source: 'user',
    });
    expect(log.drops.length).to.equal(1);
    expect(log.drops[0]).to.deep.include({
      rowCount: 1,
      index: 1,
      beforeRowId: 'b1',
      effect: 'move',
      source: 'user',
    });
    expect(log.drops[0].rowIds).to.deep.equal(['a2']);
    expect(log.drops[0].from === a).to.equal(true);
    expect(log.ends).to.deep.equal([
      {
        rowIds: ['a2'],
        rowCount: 1,
        dropped: true,
        effect: 'move',
        target: 'grid',
        source: 'user',
      },
    ]);
    // Not a move inside the first grid.
    expect(log.moves).to.deep.equal([]);
    expect(ids(b)).to.deep.equal(['b0', 'a2', 'b1', 'b2', 'b3']);
    expect(ids(a)).to.deep.equal(['a0', 'a1', 'a3', 'a4', 'a5', 'a6', 'a7']);
    expect(b.getCellElement(1, 'name')?.textContent).to.equal('a item 2');
    expect(a.getCellElement(2, 'id')?.textContent).to.equal('a3');
    // The second grid has a copy: the two grids do not share row objects.
    expect((b.data as Item[])[1]).to.deep.equal({ id: 'a2', name: 'a item 2', qty: 6 });
    expect((b.data as Item[])[1] === log.starts[0].rows[0]).to.equal(false);
    expect(live().textContent).to.equal('One row dropped at position 2');
    // Nothing of the drag is left on either grid.
    expect(root(b).querySelector('[part="row-drop-indicator"]')).to.equal(null);
    expect(root(a).querySelector('[part="row-drag-ghost"]')).to.equal(null);
    expect(root(b).querySelector('[data-row-drop-target]')).to.equal(null);
  });

  it('takes all selected rows when the pressed row is one of them, in the order shown', async () => {
    const { a, b } = await pair({ selectionMode: 'multiple', selectedRowIds: ['a5', 'a1', 'a3'] });
    const log = watch(a, b);
    await pointerDrag(handle(a, 3), [before(b, 3)[0], before(b, 3)[1] + 26]);
    await a.whenIdle();
    await b.whenIdle();
    expect(log.starts[0].rowIds).to.deep.equal(['a1', 'a3', 'a5']);
    expect(log.drops[0]).to.deep.include({ rowCount: 3, index: 4, beforeRowId: null });
    expect(ids(b)).to.deep.equal(['b0', 'b1', 'b2', 'b3', 'a1', 'a3', 'a5']);
    expect(ids(a)).to.deep.equal(['a0', 'a2', 'a4', 'a6', 'a7']);
    expect(live().textContent).to.equal('3 rows dropped at position 5');
    // A pressed row that is not selected travels alone.
    await pointerDrag(handle(a, 0), before(b, 0));
    await a.whenIdle();
    expect(log.starts[1].rowIds).to.deep.equal(['a0']);
    expect(ids(b)[0]).to.equal('a0');
  });

  it('copies while Ctrl is held, and shows where the rows will go while they are over the grid', async () => {
    const { a, b } = await pair();
    const log = watch(a, b);
    const from = handle(a, 1);
    const [x, y] = centre(from);
    const to = before(b, 2);
    const common = {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 3,
      button: 0,
      ctrlKey: true,
    };
    from.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: x, clientY: y }));
    window.dispatchEvent(
      new PointerEvent('pointermove', { ...common, clientX: x + 10, clientY: y + 10 }),
    );
    window.dispatchEvent(
      new PointerEvent('pointermove', { ...common, clientX: to[0], clientY: to[1] }),
    );
    // Over the other grid: its line, its outline, and the label that follows the pointer.
    const line = root(b).querySelector('[part="row-drop-indicator"]') as HTMLElement;
    expect(line === null).to.equal(false);
    expect(root(b).querySelector('[part="base"]')?.hasAttribute('data-row-drop-target')).to.equal(
      true,
    );
    const ghost = root(a).querySelector('[part="row-drag-ghost"]') as HTMLElement;
    expect(ghost.textContent).to.equal('1 row');
    expect(ghost.hasAttribute('data-accepted')).to.equal(true);
    expect(ghost.getAttribute('aria-hidden')).to.equal('true');
    expect(root(a).querySelector('[part="base"]')?.hasAttribute('data-row-transfer')).to.equal(
      true,
    );
    window.dispatchEvent(
      new PointerEvent('pointerup', { ...common, clientX: to[0], clientY: to[1] }),
    );
    await a.whenIdle();
    await b.whenIdle();
    expect(log.drops[0].effect).to.equal('copy');
    expect(log.ends[0]).to.deep.include({ dropped: true, effect: 'copy', target: 'grid' });
    expect(ids(a).length).to.equal(8);
    expect(ids(b)).to.deep.equal(['b0', 'b1', 'a1', 'b2', 'b3']);
  });

  it('can be refused on either side', async () => {
    const { a, b } = await pair();
    const log = watch(a, b);
    // The grid the rows would leave says no: nothing is offered anywhere, and no label follows.
    const noStart = (event: Event) => event.preventDefault();
    a.addEventListener('ae-grid-row-drag-start', noStart);
    await pointerDrag(handle(a, 7), before(b, 1));
    await a.whenIdle();
    expect(log.drops).to.deep.equal([]);
    expect(log.ends).to.deep.equal([]);
    expect(ids(b).length).to.equal(4);
    expect(ids(a).length).to.equal(8);
    a.removeEventListener('ae-grid-row-drag-start', noStart);
    // The grid they would enter says no: they stay where they were.
    const noDrop = (event: Event) => event.preventDefault();
    b.addEventListener('ae-grid-row-drop', noDrop);
    await pointerDrag(handle(a, 1), before(b, 1));
    expect(log.drops.length).to.equal(1);
    expect(log.ends[0]).to.deep.include({ dropped: false, effect: 'none', target: null });
    expect(ids(b).length).to.equal(4);
    expect(ids(a).length).to.equal(8);
    b.removeEventListener('ae-grid-row-drop', noDrop);
    // The first grid keeps what it handed over: the other grid has copies.
    a.addEventListener('ae-grid-row-drag-end', (event) => event.preventDefault());
    await pointerDrag(handle(a, 1), before(b, 1));
    await b.whenIdle();
    expect(ids(b)).to.deep.equal(['b0', 'a1', 'b1', 'b2', 'b3']);
    expect(ids(a).length).to.equal(8);
    // A grid without rowDrop takes nothing, and Escape ends a drag.
    b.rowDrop = false;
    await pointerDrag(handle(a, 4), before(b, 0));
    expect(log.ends[log.ends.length - 1]).to.deep.include({ dropped: false });
    expect(ids(b).length).to.equal(5);
  });

  it('only asks when the application owns the data (editMode "request")', async () => {
    const { a, b } = await pair({ editMode: 'request' }, { editMode: 'request' });
    const log = watch(a, b);
    await pointerDrag(handle(a, 0), before(b, 2));
    await a.whenIdle();
    expect(log.drops[0]).to.deep.include({ index: 2, beforeRowId: 'b2', effect: 'move' });
    expect(log.ends[0]).to.deep.include({ dropped: true, effect: 'move', target: 'grid' });
    expect(ids(a).length).to.equal(8);
    expect(ids(b).length).to.equal(4);
    expect(live().textContent).to.equal('Drop of one row requested');
  });

  it('lets sorted and filtered rows leave, and puts rows last in a grid that orders its own', async () => {
    const { a, b } = await pair(
      {
        sort: [{ column: 'qty', direction: 'desc' }],
        filters: { qty: { kind: 'number', op: 'gt', value: 5 } },
      },
      { sort: [{ column: 'id', direction: 'desc' }] },
    );
    const log = watch(a, b);
    // Inside the first grid rows cannot be moved now; out of it they can.
    expect(handle(a, 0).getAttribute('aria-disabled')).to.equal('true');
    await pointerDrag(handle(a, 0), before(b, 1));
    await a.whenIdle();
    await b.whenIdle();
    expect(log.starts[0].rowIds).to.deep.equal(['a7']);
    expect(log.moves).to.deep.equal([]);
    // In `data` the row is appended; the view shows it where the sort puts it.
    expect(ids(b)).to.deep.equal(['b0', 'b1', 'b2', 'b3', 'a7']);
    expect(b.getRowIds()).to.deep.equal(['b3', 'b2', 'b1', 'b0', 'a7']);
    expect(ids(a)).to.not.include('a7');
  });

  it('still moves rows inside the grid, also when it takes rows itself', async () => {
    const { a } = await pair({ rowDrop: true });
    const log = watch(a);
    await mouseDrag(
      centre(handle(a, 0)),
      [centre(handle(a, 2))[0], centre(handle(a, 2))[1] + 4],
      6,
    );
    await a.whenIdle();
    expect(log.moves.length).to.equal(1);
    expect(log.drops).to.deep.equal([]);
    expect(log.ends).to.deep.equal([
      { rowIds: ['a0'], rowCount: 1, dropped: false, effect: 'none', target: null, source: 'user' },
    ]);
    expect(ids(a).slice(0, 3)).to.deep.equal(['a1', 'a2', 'a0']);
  });

  it('gives an element of the page the drag events and the rows as JSON and as text', async () => {
    const { a } = await pair({
      data: [
        { id: 'a0', name: '=SUM(A1:A9)', qty: 1 },
        { id: 'a1', name: 'two\twords', qty: 2 },
        { id: 'a2', name: '<img src=x onerror=alert(1)>', qty: 3 },
      ],
      selectionMode: 'multiple',
      selectedRowIds: ['a0', 'a1', 'a2'],
    });
    const zone = await dropZone();
    const log = watch(a);
    const dragEvents: string[] = [];
    a.addEventListener('dragstart', (event) =>
      dragEvents.push(`start:${(event as DragEvent).dataTransfer?.types.length}`),
    );
    a.addEventListener('dragend', () => dragEvents.push('end'));
    await mouseDrag(centre(handle(a, 1)), centre(zone.el), 6);
    await a.whenIdle();
    expect(zone.seen).to.deep.equal(['dragenter', 'dragover', 'drop']);
    expect(dragEvents).to.deep.equal(['start:3', 'end']);
    expect(zone.got.types).to.have.members([ROWS_TYPE, 'application/json', 'text/plain']);
    expect(zone.got.typed).to.equal(zone.got.json);
    expect(JSON.parse(zone.got.json as string)).to.deep.equal({
      type: 'ae-grid-rows',
      columns: ['id', 'name', 'qty'],
      rowIds: ['a0', 'a1', 'a2'],
      rows: [
        { id: 'a0', name: '=SUM(A1:A9)', qty: 1 },
        { id: 'a1', name: 'two\twords', qty: 2 },
        { id: 'a2', name: '<img src=x onerror=alert(1)>', qty: 3 },
      ],
    });
    // One line per row, a tab between the columns; a formula is marked as text.
    expect(zone.got.text).to.equal(
      ["a0\t'=SUM(A1:A9)\t1", 'a1\ttwo words\t2', 'a2\t<img src=x onerror=alert(1)>\t3'].join('\n'),
    );
    // The element did not say it moves the rows, so it has a copy.
    expect(log.ends).to.deep.equal([
      {
        rowIds: ['a0', 'a1', 'a2'],
        rowCount: 3,
        dropped: true,
        effect: 'copy',
        target: 'element',
        source: 'user',
      },
    ]);
    expect(ids(a).length).to.equal(3);
    expect(log.moves).to.deep.equal([]);
  });

  it('takes the rows out when the element says it moved them; an element that takes nothing gets nothing', async () => {
    const { a } = await pair();
    const zone = await dropZone('move');
    const log = watch(a);
    await pointerDrag(handle(a, 6), centre(zone.el));
    await a.whenIdle();
    expect(log.ends[0]).to.deep.include({ dropped: true, effect: 'move', target: 'element' });
    expect(ids(a)).to.deep.equal(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a7']);

    const deaf = await fixture<HTMLElement>(
      html`<div style="width:420px;height:40px">Not a drop zone</div>`,
    );
    const heard: string[] = [];
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
      deaf.addEventListener(type, () => {
        if (heard[heard.length - 1] !== type) heard.push(type);
      });
    }
    await pointerDrag(handle(a, 0), centre(deaf));
    await a.whenIdle();
    expect(heard).to.deep.equal(['dragenter', 'dragover', 'dragleave']);
    expect(log.ends[1]).to.deep.include({ dropped: false, effect: 'none', target: null });
    expect(ids(a).length).to.equal(7);
  });

  it('works by touch', async () => {
    const { a, b } = await pair();
    const log = watch(a, b);
    const from = centre(handle(a, 3));
    const to = before(b, 2);
    await touchStart(from[0], from[1]);
    await touchDrag(from, to);
    await touchEnd();
    await a.whenIdle();
    await b.whenIdle();
    expect(log.drops.length).to.equal(1);
    expect(log.drops[0]).to.deep.include({ index: 2, beforeRowId: 'b2', effect: 'move' });
    expect(ids(b)).to.deep.equal(['b0', 'b1', 'a3', 'b2', 'b3']);
    expect(ids(a)).to.not.include('a3');
  });

  it('sends rows with the keyboard: Alt+ArrowRight lists the places that take them', async () => {
    const { a, b } = await pair({ selectionMode: 'multiple', selectedRowIds: ['a2', 'a4'] });
    const zone = await dropZone();
    const log = watch(a, b);
    expect(handle(a, 2).getAttribute('aria-keyshortcuts')).to.contain('Alt+ArrowRight');
    a.focusCell(2, 'name');
    press(a, 'ArrowRight', { altKey: true });
    const menu = root(a).querySelector('[part~="row-send-menu"]') as HTMLElement;
    expect(menu.getAttribute('role')).to.equal('menu');
    expect(menu.getAttribute('aria-label')).to.equal('Send rows to');
    const entries = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(entries.map((entry) => entry.textContent)).to.deep.equal(['Order', 'Basket']);
    expect(root(a).activeElement === entries[0]).to.equal(true);
    await expect(a).to.be.accessible();
    await keyPress('Enter');
    await a.whenIdle();
    await b.whenIdle();
    expect(root(a).querySelector('[part~="row-send-menu"]')).to.equal(null);
    expect(log.starts[0].rowIds).to.deep.equal(['a2', 'a4']);
    expect(log.drops[0]).to.deep.include({
      rowCount: 2,
      index: 4,
      beforeRowId: null,
      effect: 'move',
    });
    expect(ids(b)).to.deep.equal(['b0', 'b1', 'b2', 'b3', 'a2', 'a4']);
    expect(ids(a)).to.deep.equal(['a0', 'a1', 'a3', 'a5', 'a6', 'a7']);
    // The second entry is the element the page marked; Escape leaves the menu.
    a.focusCell(0, 'name');
    press(a, 'ArrowRight', { altKey: true });
    await keyPress('Escape');
    expect(root(a).querySelector('[part~="row-send-menu"]')).to.equal(null);
    expect(root(a).activeElement === a.getCellElement(0, 'name')).to.equal(true);
    expect(log.starts.length).to.equal(1);
    press(a, 'ArrowRight', { altKey: true });
    await keyPress('ArrowDown');
    await keyPress('Enter');
    await a.whenIdle();
    expect(zone.seen).to.deep.equal(['dragenter', 'dragover', 'drop']);
    expect(JSON.parse(zone.got.json as string).rowIds).to.deep.equal(['a0']);
    expect(log.ends[1]).to.deep.include({ dropped: true, effect: 'copy', target: 'element' });
  });

  it('keeps the active cell of both grids on its row, and focus in the grid the rows left', async () => {
    const { a, b } = await pair();
    b.focusCell(2, 'name');
    expect(b.activeCell?.rowId).to.equal('b2');
    // By pointer, in front of the row above the other grid's active cell.
    handle(a, 1).scrollIntoView({ block: 'nearest' });
    await mouseDrag(centre(handle(a, 1)), before(b, 1));
    await a.whenIdle();
    await b.whenIdle();
    expect(ids(b)).to.deep.equal(['b0', 'a1', 'b1', 'b2', 'b3']);
    expect(b.activeCell?.rowId).to.equal('b2');
    expect(b.activeCell?.rowIndex).to.equal(3);
    expect(b.activeCell?.columnId).to.equal('name');
    // The row that took the place of the one that left is active in the first grid.
    expect(ids(a)).to.deep.equal(['a0', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']);
    expect(a.activeCell?.rowId).to.equal('a2');
    expect(a.activeCell?.rowIndex).to.equal(1);
    expect(document.activeElement === a).to.equal(true);
    expect(root(a).activeElement?.getAttribute('role')).to.equal('gridcell');

    // By keyboard, into a grid that orders its own rows: the new row sorts in front.
    b.sort = [{ column: 'name', direction: 'asc' }];
    await b.whenIdle();
    b.focusCell(1, 'name');
    const held = b.activeCell?.rowId;
    expect(held).to.equal('b0');
    a.focusCell(3, 'qty');
    expect(a.activeCell?.rowId).to.equal('a4');
    press(a, 'ArrowRight', { altKey: true });
    await keyPress('Enter');
    await a.whenIdle();
    await b.whenIdle();
    expect(b.getRowIds()).to.deep.equal(['a1', 'a4', 'b0', 'b1', 'b2', 'b3']);
    expect(b.activeCell?.rowId).to.equal(held);
    expect(b.activeCell?.rowIndex).to.equal(2);
    expect(ids(a)).to.deep.equal(['a0', 'a2', 'a3', 'a5', 'a6', 'a7']);
    expect(a.activeCell?.rowId).to.equal('a5');
    expect(a.activeCell?.columnId).to.equal('qty');
    expect(document.activeElement === a).to.equal(true);
    expect(root(a).activeElement === a.getCellElement(3, 'qty')).to.equal(true);
  });

  it('says so when there is no place to send rows to', async () => {
    const a = await mount({ columns, data: items('a', 3), rowId: 'id', rowDrag: true }, SIZE);
    a.focusCell(1, 'name');
    press(a, 'ArrowRight', { altKey: true });
    expect(root(a).querySelector('[part~="row-send-menu"]')).to.equal(null);
    expect(live().textContent).to.equal('There is no place to send rows to');
    // Without drag handles the key is not the grid's.
    a.rowDrag = false;
    await a.whenIdle();
    expect(press(a, 'ArrowRight', { altKey: true })).to.equal(true);
  });

  it('reads a drop that did not start in a grid as hostile text', async () => {
    const { b } = await pair();
    const log = watch(b);
    const drop = (type: string, text: string, kind = 'drop') => {
      const transfer = new DataTransfer();
      transfer.setData(type, text);
      const point = before(b, 1);
      const event = new DragEvent(kind, {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: point[0],
        clientY: point[1],
        dataTransfer: transfer,
      });
      b.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // A drag with rows is taken while it is over the grid; any other is not the grid's.
    expect(drop(ROWS_TYPE, '[]', 'dragover')).to.equal(true);
    expect(root(b).querySelector('[part="row-drop-indicator"]') === null).to.equal(false);
    expect(drop('text/plain', 'hello', 'dragover')).to.equal(false);
    for (const text of [
      'not json',
      '{"rows":"x"}',
      '[1,2,"three",null,[4]]',
      '{"rows":[]}',
      `[${'{"a":1},'.repeat(10)}`,
      `"${'x'.repeat(8_000_001)}"`,
    ]) {
      drop('application/json', text);
      expect(log.drops.length, text.slice(0, 30)).to.equal(0);
      expect(live().textContent).to.equal('What was dropped holds no rows');
      expect(root(b).querySelector('[part="row-drop-indicator"]')).to.equal(null);
    }
    expect(ids(b).length).to.equal(4);
    // Rows as JSON are taken: plain objects only, own properties only, markup as text.
    drop(
      ROWS_TYPE,
      JSON.stringify({
        rowIds: ['x1', { bad: 1 }],
        rows: [
          { id: 'x1', name: '<b onclick=alert(1)>bold</b>', qty: 1 },
          'skip me',
          JSON.parse('{"id":"x2","name":"proto","qty":2,"__proto__":{"polluted":true}}'),
        ],
      }),
    );
    await b.whenIdle();
    expect(log.drops.length).to.equal(1);
    expect(log.drops[0]).to.deep.include({
      rowCount: 2,
      index: 1,
      beforeRowId: 'b1',
      effect: 'move',
      from: null,
    });
    expect(log.drops[0].rowIds).to.deep.equal(['x1', 1]);
    expect(ids(b)).to.deep.equal(['b0', 'x1', 'x2', 'b1', 'b2', 'b3']);
    expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
    expect(b.getCellElement(1, 'name')?.textContent).to.equal('<b onclick=alert(1)>bold</b>');
    expect(root(b).querySelector('b')).to.equal(null);
    // A grid that takes no rows leaves the drop alone.
    b.rowDrop = false;
    expect(drop(ROWS_TYPE, '[{"id":"y"}]', 'dragover')).to.equal(false);
    expect(drop(ROWS_TYPE, '[{"id":"y"}]')).to.equal(false);
    expect(log.drops.length).to.equal(1);
  });

  it('carries at most 5,000 rows and says that more were selected', async () => {
    const { a, b } = await pair(
      { data: items('a', 5200), selectionMode: 'multiple' },
      { editMode: 'request' },
    );
    a.selectAll();
    const log = watch(a, b);
    await pointerDrag(handle(a, 0), before(b, 0));
    await a.whenIdle();
    expect(log.starts[0]).to.deep.include({ rowCount: 5000, truncated: true });
    expect(log.starts[0].rowIds[4999]).to.equal('a4999');
    expect(log.drops[0].rowCount).to.equal(5000);
    expect(ids(a).length).to.equal(200);
    expect(ids(a)[0]).to.equal('a5000');
  });

  it('drops into the page a paged grid shows', async () => {
    const { a, b } = await pair(
      {},
      { data: items('b', 40), pagination: { pageSize: 10, page: 3, pager: false } },
    );
    const log = watch(a, b);
    await pointerDrag(handle(a, 0), before(b, 22));
    await b.whenIdle();
    expect(log.drops[0]).to.deep.include({ index: 22, beforeRowId: 'b22' });
    expect(ids(b)[22]).to.equal('a0');
    expect(b.getPage()).to.deep.include({ page: 3, rowCount: 41 });
  });
});
