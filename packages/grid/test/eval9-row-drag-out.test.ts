/**
 * A row that is dragged out of its grid. Scrolling at an edge serves a move inside the grid:
 * it stops when the pointer has left the grid, and what the drag scrolled is taken back when the
 * row does not land in the grid. A release outside the grid over nothing that takes rows does
 * nothing: no move, no event but the end of the drag, the undo history as it was.
 *
 * Every drag here is made of real pointer events (a mouse button held down, or a finger).
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridRowDragEndEventDetail,
  AeGridRowDragStartEventDetail,
  AeGridRowDropEventDetail,
  AeGridRowMoveEventDetail,
} from '../src/index';
import { mount, root, viewport } from './helpers';
import {
  keyPress,
  mouseDown,
  mouseTo,
  mouseUp,
  pause,
  touchCancel,
  touchEnd,
  touchMove,
  touchStart,
} from './input';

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
const ids = (grid: AeGrid) => (grid.data as Item[]).map((row) => row.id);
/** What the grids last announced; empty when nothing was announced yet. */
const announced = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';

const handle = (grid: AeGrid, row: number) =>
  grid
    .getCellElement(row, 'ae-grid:rowdrag')
    ?.querySelector('[part="row-drag-handle"]') as HTMLElement;
const centre = (el: Element): [number, number] => {
  const rect = el.getBoundingClientRect();
  return [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)];
};
const line = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="row-drop-indicator"]');
const lineShown = (grid: AeGrid) => {
  const el = line(grid);
  return el !== null && !el.hidden && getComputedStyle(el).display !== 'none';
};

interface Log {
  starts: AeGridRowDragStartEventDetail[];
  drops: AeGridRowDropEventDetail[];
  ends: AeGridRowDragEndEventDetail[];
  moves: AeGridRowMoveEventDetail[];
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
      log.moves.push((event as CustomEvent<AeGridRowMoveEventDetail>).detail),
    );
  }
  return log;
}

const GAP = 64;

/**
 * A grid of 300 rows with room around it, and under it, `GAP` pixels lower, a grid that takes
 * rows. The first has one edit in its undo history.
 */
async function pair(height: number, first: Record<string, unknown> = {}) {
  const a = await mount(
    {
      columns,
      data: items('a', 300),
      rowId: 'id',
      rowDrag: true,
      editMode: 'apply',
      statusBar: true,
      ...first,
    },
    { width: 420, height },
  );
  a.style.margin = `48px 0 ${GAP}px 60px`;
  const b = await mount(
    { columns, data: items('b', 4), rowId: 'id', rowDrop: true, editMode: 'apply' },
    { width: 420, height: 150 },
  );
  b.style.marginLeft = '60px';
  a.setAttribute('aria-label', 'Stock');
  b.setAttribute('aria-label', 'Order');
  await a.whenIdle();
  await b.whenIdle();
  expect(a.applyEdits([{ rowId: 'a0', columnId: 'name', value: 'edited' }]).applied).to.equal(1);
  await a.whenIdle();
  return { a, b };
}

/** The one edit of `pair()` is still the step that undo takes back. */
function undoIntact(a: AeGrid): void {
  expect((a.data as Item[])[ids(a).indexOf('a0')].name).to.equal('edited');
  expect(a.undo(), 'undo has its step').to.equal(true);
  expect((a.data as Item[])[ids(a).indexOf('a0')].name).to.equal('a item 0');
}

const original = items('a', 300).map((row) => row.id);

/** Nothing happened to the rows: order, events, scroll position, the line, the announcement. */
async function untouched(a: AeGrid, log: Log, said: string): Promise<void> {
  // The browser may report the end of a touch after the command that lifted the finger returns.
  await ended(log, 1);
  await a.whenIdle();
  expect(ids(a), 'the rows are where they were').to.deep.equal(original);
  expect(log.moves.length, 'no move').to.equal(0);
  expect(log.drops.length, 'no drop').to.equal(0);
  expect(log.starts.length, 'one drag').to.equal(1);
  expect(log.ends).to.deep.equal([
    {
      rowIds: log.starts[0].rowIds,
      rowCount: 1,
      dropped: false,
      effect: 'none',
      target: null,
      source: 'user',
    },
  ]);
  expect(viewport(a).scrollTop, 'the rows are where the drag found them').to.equal(0);
  expect(line(a), 'no line is left').to.equal(null);
  expect(root(a).querySelector('[part="row-drag-ghost"]'), 'no label is left').to.equal(null);
  expect(announced(), 'nothing was announced').to.equal(said);
  undoIntact(a);
}

/** Wait until `count` drags have ended, or fail. */
async function ended(log: Log, count: number): Promise<void> {
  const start = Date.now();
  while (log.ends.length < count) {
    if (Date.now() - start > 4000) throw new Error('the drag did not end');
    await pause(16);
  }
}

/** Move the pressed mouse from one point to another in steps, a frame or so apart. */
async function glide(from: [number, number], to: [number, number], steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await mouseTo(
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    );
    await pause(16);
  }
}

/** Wait until the rows have scrolled, or fail. */
async function scrolled(grid: AeGrid): Promise<number> {
  const start = Date.now();
  while (viewport(grid).scrollTop === 0) {
    if (Date.now() - start > 4000) throw new Error('the rows did not scroll at the edge');
    await pause(16);
  }
  return viewport(grid).scrollTop;
}

for (const height of [200, 330]) {
  describe(`ae-grid rows dragged out of a grid ${height} px high`, () => {
    it('does not scroll the rows a row leaves through the bottom edge for the grid below', async () => {
      const { a, b } = await pair(height);
      const log = watch(a, b);
      const from = centre(handle(a, 1));
      const target = (b.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect();
      const to: [number, number] = [from[0] + 40, Math.round(target.top + 4)];
      const firstShown = a.getRow(0)?.rowId;
      await mouseDown(from[0], from[1]);
      // A drag of about a second: through the bottom edge, the status bar and the space
      // between the grids, into the grid below, and a rest there.
      const tops: number[] = [];
      for (let i = 1; i <= 30; i++) {
        await mouseTo(from[0] + (40 * i) / 30, from[1] + ((to[1] - from[1]) * i) / 30);
        await pause(16);
        tops.push(viewport(a).scrollTop);
      }
      await pause(400);
      tops.push(viewport(a).scrollTop);
      expect(Math.max(...tops), 'the rows never scrolled').to.equal(0);
      // The rows are bound for the other grid: its line shows, this grid's does not.
      expect(lineShown(b)).to.equal(true);
      expect(lineShown(a)).to.equal(false);
      await mouseUp();
      await a.whenIdle();
      await b.whenIdle();
      expect(log.drops.length).to.equal(1);
      expect(log.drops[0]).to.deep.include({ index: 2, beforeRowId: 'b2', effect: 'move' });
      expect(log.moves.length).to.equal(0);
      expect(ids(b)).to.deep.equal(['b0', 'b1', 'a1', 'b2', 'b3']);
      expect(ids(a)).to.deep.equal(original.filter((id) => id !== 'a1'));
      // The user's place in the grid the row left.
      expect(viewport(a).scrollTop).to.equal(0);
      expect(a.getRow(0)?.rowId).to.equal(firstShown);
    });

    it('scrolls at the edge while the pointer is in the grid, stops when it has left, and takes the scrolling back when the row does not land', async () => {
      const { a, b } = await pair(height);
      const log = watch(a, b);
      const said = announced();
      const from = centre(handle(a, 1));
      const box = a.getBoundingClientRect();
      const body = viewport(a).getBoundingClientRect();
      await mouseDown(from[0], from[1]);
      // To the bottom edge of the rows, and a stay there: the rows scroll.
      const edge: [number, number] = [from[0], Math.round(body.bottom - 8)];
      await glide(from, edge, 4);
      const first = await scrolled(a);
      expect(first).to.be.greaterThan(0);
      expect(lineShown(a)).to.equal(true);
      // Out through the bottom, 32 px under the grid, short of the grid below.
      const out: [number, number] = [from[0], Math.round(box.bottom + 32)];
      expect(out[1]).to.be.below(b.getBoundingClientRect().top - 8);
      await glide(edge, out, 3);
      const left = viewport(a).scrollTop;
      await pause(350);
      expect(viewport(a).scrollTop, 'no scrolling once the pointer is outside').to.equal(left);
      expect(lineShown(a), 'no line while the row would go nowhere').to.equal(false);
      await mouseUp();
      await untouched(a, log, said);
    });

    it('moves nothing when the row is released outside the grid: above it, beside it, far away', async () => {
      const places: Array<[string, (box: DOMRect, from: [number, number]) => [number, number]]> = [
        ['above', (box, from) => [from[0], Math.round(box.top - 20)]],
        ['at the start side', (box, from) => [Math.round(box.left - 30), from[1] - 40]],
        ['at the end side', (box, from) => [Math.round(box.right + 30), from[1] + 40]],
        ['under it', (box, from) => [from[0] + 10, Math.round(box.bottom + 32)]],
      ];
      for (const [where, point] of places) {
        const { a, b } = await pair(height);
        const log = watch(a, b);
        const said = announced();
        const from = centre(handle(a, 3));
        const out = point(a.getBoundingClientRect(), from);
        await mouseDown(from[0], from[1]);
        await glide(from, out, 6);
        await pause(60);
        expect(lineShown(a), where).to.equal(false);
        await mouseUp();
        await untouched(a, log, said);
        a.remove();
        b.remove();
      }
    });

    it('moves the row to the line when it is released over the header, the status bar or back among the rows', async () => {
      const { a, b } = await pair(height);
      const log = watch(a, b);
      const header = (
        root(a).querySelector('[part~="header"]') as HTMLElement
      ).getBoundingClientRect();
      const bar = (
        root(a).querySelector('[part="status-bar"]') as HTMLElement
      ).getBoundingClientRect();
      // Row 3 to the header: the line is in front of the first row.
      let from = centre(handle(a, 3));
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0], Math.round(header.top + header.height / 2)], 5);
      expect(lineShown(a)).to.equal(true);
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(1);
      expect(log.moves[0]).to.deep.include({
        rowId: 'a3',
        fromIndex: 3,
        toIndex: 0,
        beforeRowId: 'a0',
      });
      expect(ids(a).slice(0, 5)).to.deep.equal(['a3', 'a0', 'a1', 'a2', 'a4']);
      expect(viewport(a).scrollTop).to.equal(0);
      // Row 0 to the status bar: the line is where the release leaves it, after a row in sight.
      from = centre(handle(a, 0));
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0], Math.round(bar.top + bar.height / 2)], 5);
      expect(lineShown(a)).to.equal(true);
      const y = (line(a) as HTMLElement).getBoundingClientRect().top;
      // The row whose top the line lies on is the row the moved one lands in front of.
      let beforeId: unknown = null;
      for (let i = 0; i < a.rowCount; i++) {
        const cell = a.getCellElement(i, 'name');
        if (cell && Math.abs(cell.getBoundingClientRect().top - y) <= 2)
          beforeId = a.getRow(i)?.rowId;
      }
      expect(typeof beforeId).to.equal('string');
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(2);
      expect(log.moves[1].rowId).to.equal('a3');
      expect(log.moves[1].beforeRowId).to.equal(beforeId);
      expect(log.moves[1].toIndex).to.be.greaterThan(1);
      expect(ids(a).indexOf('a3')).to.equal(ids(a).indexOf(beforeId as string) - 1);
      // Out of the grid and back in: the row lands, and the line was back.
      const row = ids(a).indexOf('a1');
      from = centre(handle(a, row));
      const box = a.getBoundingClientRect();
      const moves = log.moves.length;
      await mouseDown(from[0], from[1]);
      await glide(from, [Math.round(box.right + 30), from[1]], 4);
      expect(lineShown(a)).to.equal(false);
      const target = (a.getCellElement(row + 2, 'name') as HTMLElement).getBoundingClientRect();
      await glide(
        [Math.round(box.right + 30), from[1]],
        [from[0] + 60, Math.round(target.top + 4)],
        4,
      );
      expect(lineShown(a)).to.equal(true);
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(moves + 1);
      expect(log.moves[moves]).to.deep.include({ rowId: 'a1', fromIndex: row, toIndex: row + 1 });
      // Every drag ended without rows leaving.
      expect(log.ends.map((end) => end.dropped)).to.deep.equal([false, false, false]);
      expect(log.drops.length).to.equal(0);
    });

    it('Escape during a drag moves nothing and takes back what the drag scrolled', async () => {
      const { a, b } = await pair(height);
      const log = watch(a, b);
      const said = announced();
      const from = centre(handle(a, 2));
      const body = viewport(a).getBoundingClientRect();
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0], Math.round(body.bottom - 8)], 4);
      expect(await scrolled(a)).to.be.greaterThan(0);
      await keyPress('Escape');
      await pause(50);
      expect(viewport(a).scrollTop).to.equal(0);
      expect(line(a)).to.equal(null);
      const at = viewport(a).scrollTop;
      await pause(200);
      expect(viewport(a).scrollTop, 'nothing scrolls after Escape').to.equal(at);
      await mouseUp();
      await untouched(a, log, said);
    });

    it('keeps the place when the row lands in the grid: what the drag scrolled stays', async () => {
      const { a, b } = await pair(height);
      const log = watch(a, b);
      const from = centre(handle(a, 1));
      const body = viewport(a).getBoundingClientRect();
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0], Math.round(body.bottom - 8)], 4);
      await scrolled(a);
      await pause(250);
      // Back into the middle of the rows: the scrolling stops and the row is released there.
      await mouseTo(from[0], Math.round((body.top + body.bottom) / 2 + 18));
      await pause(60);
      const top = viewport(a).scrollTop;
      expect(top).to.be.greaterThan(0);
      await pause(250);
      expect(viewport(a).scrollTop, 'no scrolling away from the edge').to.equal(top);
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(1);
      expect(log.moves[0].rowId).to.equal('a1');
      expect(log.moves[0].toIndex).to.be.greaterThan(3);
      expect(ids(a).indexOf('a1')).to.equal(log.moves[0].toIndex);
      expect(viewport(a).scrollTop).to.equal(top);
      expect(log.ends.map((end) => end.dropped)).to.deep.equal([false]);
    });
  });
}

describe('ae-grid rows dragged in a grid that is inside another tree', () => {
  /** A grid inside a shadow tree of an element of the page, with room around it. */
  async function shadowed(mode: 'open' | 'closed'): Promise<AeGrid> {
    const outer = document.createElement('div');
    outer.style.cssText = 'margin:48px 0 64px 60px;width:420px';
    const tree = outer.attachShadow({ mode });
    const grid = document.createElement('ae-grid') as AeGrid;
    grid.style.cssText = 'display:block;width:420px;height:230px';
    grid.setAttribute('aria-label', 'Stock');
    tree.appendChild(grid);
    document.body.appendChild(outer);
    Object.assign(grid, {
      columns,
      data: items('a', 300),
      rowId: 'id',
      rowDrag: true,
      editMode: 'apply',
    });
    await grid.whenIdle();
    cleanups.push(() => outer.remove());
    return grid;
  }
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const clean of cleanups.splice(0)) clean();
  });

  for (const mode of ['open', 'closed'] as const) {
    it(`moves a row inside a grid in ${mode === 'open' ? 'an open' : 'a closed'} shadow tree, and nothing on a release outside it`, async () => {
      const a = await shadowed(mode);
      const log = watch(a);
      let from = centre(handle(a, 1));
      const target = (a.getCellElement(3, 'name') as HTMLElement).getBoundingClientRect();
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0] + 30, Math.round(target.top + 4)], 5);
      expect(lineShown(a)).to.equal(true);
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(1);
      expect(log.moves[0]).to.deep.include({ rowId: 'a1', fromIndex: 1, toIndex: 2 });
      expect(ids(a).slice(0, 4)).to.deep.equal(['a0', 'a2', 'a1', 'a3']);
      // At the edge it scrolls; outside it does not, and a release there moves nothing.
      from = centre(handle(a, 0));
      const body = viewport(a).getBoundingClientRect();
      const box = a.getBoundingClientRect();
      await mouseDown(from[0], from[1]);
      await glide(from, [from[0], Math.round(body.bottom - 8)], 4);
      expect(await scrolled(a)).to.be.greaterThan(0);
      await glide(
        [from[0], Math.round(body.bottom - 8)],
        [from[0], Math.round(box.bottom + 30)],
        3,
      );
      const left = viewport(a).scrollTop;
      await pause(300);
      expect(viewport(a).scrollTop).to.equal(left);
      expect(lineShown(a)).to.equal(false);
      await mouseUp();
      await a.whenIdle();
      expect(log.moves.length).to.equal(1);
      expect(ids(a).slice(0, 4)).to.deep.equal(['a0', 'a2', 'a1', 'a3']);
      expect(viewport(a).scrollTop).to.equal(0);
      expect(log.ends.map((end) => end.dropped)).to.deep.equal([false, false]);
    });
  }

  it('moves a row inside the nested grid of a detail, and leaves both grids alone on a release over the outer one', async () => {
    const outer = await mount(
      {
        columns,
        data: items('o', 6).map((row) => ({ ...row, parts: items(`${row.id}-`, 6) })),
        rowId: 'id',
        detail: { field: 'parts', columns, rowId: 'id', height: 240 },
      },
      { width: 520, height: 420 },
    );
    outer.setDetailExpanded('o1', true);
    await outer.whenIdle();
    const nested = outer.getDetailElement('o1') as AeGrid;
    nested.rowDrag = true;
    nested.editMode = 'apply';
    await nested.whenIdle();
    const log = watch(nested);
    const order = () => (nested.data as Item[]).map((row) => row.id);
    let from = centre(handle(nested, 0));
    const target = (nested.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect();
    await mouseDown(from[0], from[1]);
    await glide(from, [from[0] + 30, Math.round(target.top + 4)], 5);
    expect(lineShown(nested)).to.equal(true);
    await mouseUp();
    await nested.whenIdle();
    expect(log.moves.length).to.equal(1);
    expect(order().slice(0, 3)).to.deep.equal(['o1-1', 'o1-0', 'o1-2']);
    // Out of the nested grid, onto a row of the outer one, which takes no rows.
    from = centre(handle(nested, 0));
    const away = (outer.getCellElement(0, 'name') as HTMLElement).getBoundingClientRect();
    const outerRows = ids(outer);
    await mouseDown(from[0], from[1]);
    await glide(from, [Math.round(away.left + 20), Math.round(away.top + 10)], 6);
    expect(lineShown(nested)).to.equal(false);
    await mouseUp();
    await nested.whenIdle();
    await outer.whenIdle();
    expect(log.moves.length).to.equal(1);
    expect(order().slice(0, 3)).to.deep.equal(['o1-1', 'o1-0', 'o1-2']);
    expect(ids(outer)).to.deep.equal(outerRows);
    expect(log.ends.map((end) => [end.dropped, end.target])).to.deep.equal([
      [false, null],
      [false, null],
    ]);
  });

  it('gives a drop zone with a shadow tree the rows, and reads from its host that it moved them', async () => {
    const { a, b } = await pair(200);
    b.remove();
    const zone = document.createElement('div');
    zone.style.cssText = 'margin-left:60px;width:420px;height:70px';
    zone.setAttribute('data-ae-grid-drop', 'Basket');
    zone.setAttribute('data-ae-grid-drop-effect', 'move');
    const inner = document.createElement('p');
    inner.textContent = 'Drop rows here';
    inner.style.cssText = 'margin:0;height:70px;background:#ddd';
    zone.attachShadow({ mode: 'open' }).appendChild(inner);
    document.body.appendChild(zone);
    cleanups.push(() => zone.remove());
    const seen: string[] = [];
    let got = '';
    zone.addEventListener('dragover', (event) => {
      if (seen[seen.length - 1] !== 'dragover') seen.push('dragover');
      event.preventDefault();
    });
    zone.addEventListener('drop', (event) => {
      seen.push('drop');
      got = (event.dataTransfer as DataTransfer).getData('application/json');
    });
    const log = watch(a);
    const from = centre(handle(a, 1));
    const to = centre(zone);
    await mouseDown(from[0], from[1]);
    const tops: number[] = [];
    for (let i = 1; i <= 20; i++) {
      await mouseTo(from[0] + ((to[0] - from[0]) * i) / 20, from[1] + ((to[1] - from[1]) * i) / 20);
      await pause(16);
      tops.push(viewport(a).scrollTop);
    }
    await pause(300);
    // Over the element that takes the rows the grid does not scroll, as over another grid.
    expect(Math.max(...tops, viewport(a).scrollTop)).to.equal(0);
    expect(lineShown(a)).to.equal(false);
    await mouseUp();
    await a.whenIdle();
    expect(seen).to.deep.equal(['dragover', 'drop']);
    expect((JSON.parse(got) as { rowIds: string[] }).rowIds).to.deep.equal(['a1']);
    expect(log.ends).to.deep.equal([
      {
        rowIds: ['a1'],
        rowCount: 1,
        dropped: true,
        effect: 'move',
        target: 'element',
        source: 'user',
      },
    ]);
    expect(log.moves.length).to.equal(0);
    expect(ids(a)).to.deep.equal(original.filter((id) => id !== 'a1'));
    expect(viewport(a).scrollTop).to.equal(0);
  });
});

describe('ae-grid rows dragged out of a grid by touch', () => {
  for (const height of [200, 330]) {
    it(`a finger lifted outside the grid, or taken away by the system, moves nothing (${height} px)`, async () => {
      for (const end of ['lifted', 'cancelled'] as const) {
        const { a, b } = await pair(height);
        const log = watch(a, b);
        const said = announced();
        const from = centre(handle(a, 2));
        const body = viewport(a).getBoundingClientRect();
        const box = a.getBoundingClientRect();
        await touchStart(from[0], from[1]);
        for (let i = 1; i <= 4; i++) {
          await touchMove(from[0], from[1] + ((body.bottom - 8 - from[1]) * i) / 4);
          await pause(16);
        }
        // At the edge the rows scroll under a finger as under a mouse.
        expect(await scrolled(a), end).to.be.greaterThan(0);
        if (end === 'lifted') {
          await touchMove(from[0], Math.round(box.bottom + 32));
          await pause(60);
          const left = viewport(a).scrollTop;
          await pause(250);
          expect(viewport(a).scrollTop, 'no scrolling outside').to.equal(left);
          await touchEnd();
        } else {
          await touchCancel();
        }
        await untouched(a, log, said);
        a.remove();
        b.remove();
      }
    });
  }

  it('a finger moves a row inside the grid, and to the grid below without scrolling the first', async () => {
    const { a, b } = await pair(200);
    const log = watch(a, b);
    let from = centre(handle(a, 0));
    const target = (a.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect();
    await touchStart(from[0], from[1]);
    for (let i = 1; i <= 5; i++) {
      await touchMove(from[0], from[1] + ((target.top + 4 - from[1]) * i) / 5);
      await pause(16);
    }
    await touchEnd();
    await ended(log, 1);
    await a.whenIdle();
    expect(log.moves.length).to.equal(1);
    expect(log.moves[0]).to.deep.include({ rowId: 'a0', fromIndex: 0, toIndex: 1 });
    expect(ids(a).slice(0, 3)).to.deep.equal(['a1', 'a0', 'a2']);
    from = centre(handle(a, 0));
    const other = (b.getCellElement(1, 'name') as HTMLElement).getBoundingClientRect();
    await touchStart(from[0], from[1]);
    for (let i = 1; i <= 24; i++) {
      await touchMove(from[0] + 30, from[1] + ((other.top + 4 - from[1]) * i) / 24);
      await pause(16);
      expect(viewport(a).scrollTop).to.equal(0);
    }
    await pause(300);
    expect(viewport(a).scrollTop).to.equal(0);
    await touchEnd();
    await ended(log, 2);
    await a.whenIdle();
    await b.whenIdle();
    expect(log.drops.length).to.equal(1);
    expect(ids(b)).to.deep.equal(['b0', 'a1', 'b1', 'b2', 'b3']);
    expect(ids(a)[0]).to.equal('a0');
    expect(viewport(a).scrollTop).to.equal(0);
  });
});
