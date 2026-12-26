import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridRangeChangeEventDetail, AeGridResolvedRange } from '../src/index';
import {
  cell,
  columnar,
  focused,
  mount,
  people,
  peopleColumns,
  press,
  root,
  scrollTo,
  viewport,
} from './helpers';

const shift = { shiftKey: true };

/** Press keys the grid must handle. */
function keys(grid: AeGrid, ...list: Array<[string, KeyboardEventInit?]>) {
  for (const [key, init] of list) {
    expect(press(grid, key, init), `${key} is handled`).to.equal(false);
  }
}

const overlays = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part="body"] [part="range"]'),
];

/** Rendered cells that say they are selected, as "row:columnId" in view order. */
function selectedCells(grid: AeGrid): string[] {
  return [...root(grid).querySelectorAll<HTMLElement>('[role="gridcell"][aria-selected="true"]')]
    .map(
      (el) =>
        `${Number(el.parentElement?.getAttribute('aria-rowindex')) - 2}:${el.getAttribute('data-column-id')}`,
    )
    .sort();
}

/** What the DOM should say for a set of ranges, restricted to the rendered cells. */
function expectedCells(grid: AeGrid, ranges: AeGridResolvedRange[]): string[] {
  const ids = grid.view.columnOrder as string[];
  const out: string[] = [];
  for (const el of root(grid).querySelectorAll<HTMLElement>('[role="gridcell"]')) {
    const row = Number(el.parentElement?.getAttribute('aria-rowindex')) - 2;
    const id = el.getAttribute('data-column-id') as string;
    const col = ids.indexOf(id);
    const inside = ranges.some(
      (range) =>
        row >= range.startRow &&
        row <= range.endRow &&
        col >= ids.indexOf(range.startColumn) &&
        col <= ids.indexOf(range.endColumn),
    );
    if (inside) out.push(`${row}:${id}`);
  }
  return out.sort();
}

function pointer(
  type: string,
  target: EventTarget,
  x: number,
  y: number,
  init: PointerEventInit = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: y,
      pointerType: 'mouse',
      ...init,
    }),
  );
}

const center = (el: Element | null) => {
  const box = (el as Element).getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2] as const;
};

/** Press on one cell, move to another, release. */
function dragBetween(grid: AeGrid, from: Element | null, to: Element | null, init = {}) {
  const [x0, y0] = center(from);
  const [x1, y1] = center(to);
  pointer('pointerdown', from as Element, x0, y0, init);
  pointer('pointermove', window, (x0 + x1) / 2, (y0 + y1) / 2);
  pointer('pointermove', window, x1, y1);
  pointer('pointerup', window, x1, y1);
  void grid;
}

const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

describe('ae-grid cell ranges', () => {
  it('extends a range from the active cell with Shift and the navigation keys', async () => {
    const grid = await mount(columnar(1000, 6));
    const events: AeGridRangeChangeEventDetail[] = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      events.push((event as CustomEvent<AeGridRangeChangeEventDetail>).detail),
    );
    grid.focusCell(2, 'c1');
    expect(grid.ranges).to.deep.equal([]);

    keys(grid, ['ArrowDown', shift], ['ArrowRight', shift]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: 3, startColumn: 'c1', endColumn: 'c2' },
    ]);
    expect(events).to.deep.equal([
      {
        ranges: [{ startRow: 2, endRow: 3, startColumn: 'c1', endColumn: 'c1' }],
        cellCount: 2,
        source: 'user',
      },
      {
        ranges: [{ startRow: 2, endRow: 3, startColumn: 'c1', endColumn: 'c2' }],
        cellCount: 4,
        source: 'user',
      },
    ]);
    // The active cell keeps focus: it is the corner the range grows from.
    expect(focused(grid)).to.deep.equal([4, 2]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 2, columnId: 'c1' });

    // Crossing back over the anchor flips the rectangle.
    keys(grid, ['ArrowUp', shift], ['ArrowUp', shift], ['ArrowLeft', shift], ['ArrowLeft', shift]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 2, startColumn: 'c0', endColumn: 'c1' },
    ]);

    keys(grid, ['End', shift]);
    expect(grid.ranges[0]).to.deep.include({ startColumn: 'c1', endColumn: 'c5' });
    keys(grid, ['Home', shift]);
    expect(grid.ranges[0]).to.deep.include({ startColumn: 'c0', endColumn: 'c1' });

    // The body shows 11 full rows; a page is 10.
    keys(grid, ['PageDown', shift]);
    expect(grid.ranges[0]).to.deep.include({ startRow: 2, endRow: 11 });
    keys(grid, ['PageDown', shift], ['PageUp', shift]);
    expect(grid.ranges[0]).to.deep.include({ startRow: 2, endRow: 11 });

    keys(grid, ['End', { shiftKey: true, ctrlKey: true }]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: 999, startColumn: 'c1', endColumn: 'c5' },
    ]);
    keys(grid, ['Home', { shiftKey: true, ctrlKey: true }]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 2, startColumn: 'c0', endColumn: 'c1' },
    ]);
    keys(grid, ['ArrowDown', { shiftKey: true, metaKey: true }]);
    expect(grid.ranges[0]).to.deep.include({ startRow: 2, endRow: 999 });
    expect(focused(grid)).to.deep.equal([4, 2]);
  });

  it('clears the range on plain navigation and on Escape, and keeps the grid keyboard model', async () => {
    const grid = await mount(columnar(200, 5));
    grid.focusCell(4, 'c2');
    keys(grid, ['ArrowDown', shift], ['ArrowRight', shift]);
    expect(grid.ranges.length).to.equal(1);

    keys(grid, ['ArrowRight']);
    expect(grid.ranges).to.deep.equal([]);
    expect(focused(grid)).to.deep.equal([6, 4]);
    expect(overlays(grid).length).to.equal(0);
    expect(selectedCells(grid)).to.deep.equal([]);
    expect(root(grid).querySelectorAll('[role="gridcell"][aria-selected]').length).to.equal(0);
    expect(grid.hasAttribute('aria-multiselectable')).to.equal(false);

    keys(grid, ['ArrowUp', shift]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 3, endRow: 4, startColumn: 'c3', endColumn: 'c3' },
    ]);
    keys(grid, ['Escape']);
    expect(grid.ranges).to.deep.equal([]);
    expect(press(grid, 'Escape'), 'Escape without a range is not taken').to.equal(true);
    expect(focused(grid)).to.deep.equal([6, 4]);

    for (const key of ['Home', 'End', 'PageDown', 'PageUp', 'ArrowLeft', 'ArrowDown']) {
      keys(grid, ['ArrowDown', shift]);
      expect(grid.ranges.length, key).to.equal(1);
      keys(grid, [key]);
      expect(grid.ranges, key).to.deep.equal([]);
    }
    // One tab stop, focus still on a cell, Tab is left to the browser.
    expect(root(grid).querySelectorAll('[tabindex="0"]').length).to.equal(1);
    expect(press(grid, 'Tab')).to.equal(true);

    // Nothing to extend from the header row.
    grid.focusCell(-1, 'c1');
    expect(press(grid, 'ArrowRight', shift)).to.equal(true);
    expect(grid.ranges).to.deep.equal([]);
  });

  it('selects every cell with Ctrl+A, and rows as well in multiple row selection', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(40), rowId: 'id' });
    grid.focusCell(3, 'name');
    keys(grid, ['a', { ctrlKey: true }]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 39, startColumn: 'id', endColumn: 'city' },
    ]);
    expect(grid.selectedCount).to.equal(0);

    const rows = await mount({
      columns: peopleColumns,
      data: people(40),
      rowId: 'id',
      selectionMode: 'multiple',
      checkboxSelection: true,
    });
    rows.focusCell(3, 'name');
    keys(rows, ['a', { metaKey: true }]);
    expect(rows.selectedCount).to.equal(40);
    // The checkbox column is not data and never part of a range.
    expect(rows.ranges).to.deep.equal([
      { startRow: 0, endRow: 39, startColumn: 'id', endColumn: 'city' },
    ]);
    rows.focusCell(3, 'ae-grid:select');
    expect(press(rows, 'ArrowDown', shift)).to.equal(true);
  });

  it('exposes range membership on rendered cells and draws one rectangle per range', async () => {
    const grid = await mount(columnar(500, 8));
    grid.focusCell(1, 'c1');
    keys(grid, ['ArrowDown', shift], ['ArrowDown', shift], ['ArrowRight', shift]);
    await grid.whenIdle();
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));
    expect(selectedCells(grid).length).to.equal(6);
    expect(cell(grid, 0, 1)?.getAttribute('aria-selected')).to.equal('false');
    expect(grid.getAttribute('aria-multiselectable')).to.equal('true');

    const boxes = overlays(grid);
    expect(boxes.length).to.equal(1);
    expect(boxes[0].getAttribute('aria-hidden')).to.equal('true');
    const box = boxes[0].getBoundingClientRect();
    const first = (cell(grid, 1, 2) as HTMLElement).getBoundingClientRect();
    const last = (cell(grid, 3, 3) as HTMLElement).getBoundingClientRect();
    expect(box.left).to.be.closeTo(first.left, 1);
    expect(box.top).to.be.closeTo(first.top, 1);
    expect(box.right).to.be.closeTo(last.right, 1);
    expect(box.bottom).to.be.closeTo(last.bottom, 1);
    await expect(grid).to.be.accessible();

    // Scrolled away, recycled cells carry the state of their new position.
    await scrollTo(grid, 32 * 200);
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));
    await scrollTo(grid, 0);
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));

    grid.ranges = [];
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[role="gridcell"][aria-selected]').length).to.equal(0);
    expect(overlays(grid).length).to.equal(0);
    await scrollTo(grid, 32 * 100);
    expect(root(grid).querySelectorAll('[role="gridcell"][aria-selected]').length).to.equal(0);
  });

  it('keeps the rectangle right across pinned columns while scrolling sideways', async () => {
    const { data, columns } = columnar(300, 30);
    columns[0] = { ...columns[0], pin: 'left' } as (typeof columns)[0];
    columns[29] = { ...columns[29], pin: 'right' } as (typeof columns)[0];
    const grid = await mount({ data, columns });
    // Pinned left column to the fourth unpinned column.
    grid.ranges = [{ startRow: 2, endRow: 4, startColumn: 'c0', endColumn: 'c4' }];
    await grid.whenIdle();
    const box = () => overlays(grid)[0].getBoundingClientRect();
    const edge = (row: number, id: string) =>
      (grid.getCellElement(row, id) as HTMLElement).getBoundingClientRect();
    expect(box().left).to.be.closeTo(edge(2, 'c0').left, 1);
    expect(box().right).to.be.closeTo(edge(2, 'c4').right, 1);

    // c1 and c2 are now under the pinned column; the rectangle still starts at its left edge.
    await scrollTo(grid, 0, 260);
    expect(box().left).to.be.closeTo(edge(2, 'c0').left, 1);
    expect(box().right).to.be.closeTo(edge(2, 'c4').right, 1);

    // All unpinned columns of the range are scrolled out: only the pinned part remains.
    await scrollTo(grid, 0, 1200);
    expect(box().left).to.be.closeTo(edge(2, 'c0').left, 1);
    expect(box().right).to.be.closeTo(edge(2, 'c0').right, 1);

    // A range of unpinned columns never shows through a pinned column.
    grid.ranges = [{ startRow: 2, endRow: 4, startColumn: 'c1', endColumn: 'c3' }];
    await scrollTo(grid, 0, 180);
    expect(box().left).to.be.closeTo(edge(2, 'c0').right, 1);
    expect(box().right).to.be.closeTo(edge(2, 'c3').right, 1);
    expect(overlays(grid)[0].classList.contains('cut-start')).to.equal(true);
    await scrollTo(grid, 0, 1200);
    expect(box().width).to.equal(0);

    // Through to the pinned right column, whatever the scroll position.
    grid.ranges = [{ startRow: 0, endRow: 0, startColumn: 'c27', endColumn: 'c29' }];
    await scrollTo(grid, 0, 0);
    expect(box().left).to.be.closeTo(edge(0, 'c29').left, 1);
    expect(box().right).to.be.closeTo(edge(0, 'c29').right, 1);
    await scrollTo(grid, 0, 100000);
    expect(box().left).to.be.closeTo(edge(0, 'c27').left, 1);
    expect(box().right).to.be.closeTo(edge(0, 'c29').right, 1);

    const rtl = await mount({ data, columns });
    rtl.dir = 'rtl';
    rtl.ranges = [{ startRow: 1, endRow: 2, startColumn: 'c0', endColumn: 'c2' }];
    await rtl.whenIdle();
    const mirrored = overlays(rtl)[0].getBoundingClientRect();
    const start = (rtl.getCellElement(1, 'c0') as HTMLElement).getBoundingClientRect();
    const end = (rtl.getCellElement(2, 'c2') as HTMLElement).getBoundingClientRect();
    expect(mirrored.right).to.be.closeTo(start.right, 1);
    expect(mirrored.left).to.be.closeTo(end.left, 1);
    rtl.focusCell(1, 'c1');
    keys(rtl, ['ArrowLeft', shift]);
    expect(rtl.ranges).to.deep.equal([
      { startRow: 1, endRow: 1, startColumn: 'c1', endColumn: 'c2' },
    ]);
  });

  it('selects by dragging, extends with Shift+press and adds ranges with Ctrl+press', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(60), rowId: 'id' });
    const events: AeGridRangeChangeEventDetail[] = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      events.push((event as CustomEvent<AeGridRangeChangeEventDetail>).detail),
    );
    // A press alone moves the active cell and makes no range.
    const [x, y] = center(cell(grid, 1, 2));
    pointer('pointerdown', cell(grid, 1, 2) as Element, x, y);
    pointer('pointerup', window, x, y);
    expect(grid.ranges).to.deep.equal([]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 1, columnId: 'name' });

    dragBetween(grid, cell(grid, 1, 2), cell(grid, 4, 4));
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 4, startColumn: 'name', endColumn: 'joined' },
    ]);
    expect(events[events.length - 1].source).to.equal('user');
    expect(events[events.length - 1].cellCount).to.equal(12);
    expect(grid.activeCell).to.deep.include({ rowIndex: 1, columnId: 'name' });
    // Moving after the release changes nothing.
    pointer('pointermove', window, ...center(cell(grid, 8, 6)));
    expect(grid.ranges[0].endRow).to.equal(4);
    // Nor does a move with no button down after a release the grid never saw.
    pointer('pointerdown', cell(grid, 1, 2) as Element, ...center(cell(grid, 1, 2)));
    pointer('pointermove', window, ...center(cell(grid, 8, 6)), { buttons: 0 });
    expect(grid.ranges).to.deep.equal([]);
    dragBetween(grid, cell(grid, 1, 2), cell(grid, 4, 4));

    // Shift+press extends from the active cell and leaves it active and focused.
    const target = cell(grid, 6, 1) as HTMLElement;
    pointer('pointerdown', target, ...center(target), shift);
    pointer('pointerup', window, ...center(target));
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 6, startColumn: 'id', endColumn: 'name' },
    ]);
    expect(focused(grid)).to.deep.equal([3, 2]);
    const down = new MouseEvent('mousedown', {
      bubbles: true,
      composed: true,
      cancelable: true,
      shiftKey: true,
    });
    target.dispatchEvent(down);
    expect(down.defaultPrevented, 'Shift+press does not move focus').to.equal(true);

    // Ctrl+press starts a further range.
    dragBetween(grid, cell(grid, 8, 5), cell(grid, 9, 6), { ctrlKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 6, startColumn: 'id', endColumn: 'name' },
      { startRow: 8, endRow: 9, startColumn: 'active', endColumn: 'city' },
    ]);
    expect(overlays(grid).length).to.equal(2);
    await grid.whenIdle();
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));
    await expect(grid).to.be.accessible();

    // A plain press starts over.
    pointer('pointerdown', cell(grid, 2, 3) as Element, ...center(cell(grid, 2, 3)));
    pointer('pointerup', window, 0, 0);
    expect(grid.ranges).to.deep.equal([]);

    // The header and touch input do not start ranges.
    dragBetween(grid, cell(grid, -1, 2), cell(grid, 3, 3));
    expect(grid.ranges).to.deep.equal([]);
    dragBetween(grid, cell(grid, 1, 2), cell(grid, 3, 3), { pointerType: 'touch' });
    expect(grid.ranges).to.deep.equal([]);
  });

  it('leaves Ctrl+click to row selection, and adds a range only when dragged', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(30),
      rowId: 'id',
      selectionMode: 'multiple',
    });
    const click = (el: HTMLElement, init: MouseEventInit) => {
      const [x, y] = center(el);
      pointer('pointerdown', el, x, y, init);
      pointer('pointerup', window, x, y);
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, ...init }));
    };
    for (const index of [2, 5, 7]) click(cell(grid, index, 2) as HTMLElement, { ctrlKey: true });
    expect(grid.selectedRowIds).to.deep.equal(['p2', 'p5', 'p7']);
    expect(grid.ranges, 'toggling rows makes no cell ranges').to.deep.equal([]);
    expect(overlays(grid).length).to.equal(0);
    expect(root(grid).querySelectorAll('[role="gridcell"][aria-selected]').length).to.equal(0);
    // A Ctrl+drag does add one, next to an existing range.
    grid.ranges = [{ startRow: 0, startColumn: 'id' }];
    dragBetween(grid, cell(grid, 3, 3), cell(grid, 4, 4), { ctrlKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 0, startColumn: 'id', endColumn: 'id' },
      { startRow: 3, endRow: 4, startColumn: 'amount', endColumn: 'joined' },
    ]);
    // A plain click selects its row and clears the ranges; Shift+click extends rows and cells alike.
    click(cell(grid, 1, 2) as HTMLElement, {});
    expect(grid.selectedRowIds).to.deep.equal(['p1']);
    expect(grid.ranges).to.deep.equal([]);
    click(cell(grid, 3, 4) as HTMLElement, { shiftKey: true });
    expect(grid.selectedRowIds).to.deep.equal(['p1', 'p2', 'p3']);
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'joined' },
    ]);
  });

  it('scrolls while a drag is held at an edge', async () => {
    const grid = await mount(columnar(2000, 30), { width: 600, height: 300 });
    const box = viewport(grid).getBoundingClientRect();
    const from = cell(grid, 1, 2) as HTMLElement;
    pointer('pointerdown', from, ...center(from));
    pointer('pointermove', window, box.left + 200, box.top + 150);
    expect(grid.ranges.length).to.equal(1);
    // Hold below the bottom edge and beyond the right edge.
    pointer('pointermove', window, box.right + 30, box.bottom + 40);
    await frames(12);
    const scroller = viewport(grid);
    expect(scroller.scrollTop).to.be.greaterThan(60);
    expect(scroller.scrollLeft).to.be.greaterThan(60);
    const range = grid.ranges[0];
    expect(range.startRow).to.equal(1);
    expect(range.endRow).to.be.greaterThan(8);
    expect(Number(range.endColumn.slice(1))).to.be.greaterThan(5);
    pointer('pointerup', window, box.right + 30, box.bottom + 40);
    const top = scroller.scrollTop;
    await frames(4);
    expect(scroller.scrollTop, 'scrolling stops with the drag').to.equal(top);
    // The rendered cells agree with the range after all that recycling.
    await grid.whenIdle();
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));
  });

  it('reads and writes ranges as JSON and ignores hostile input', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(30), rowId: 'id' });
    const events: AeGridRangeChangeEventDetail[] = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      events.push((event as CustomEvent<AeGridRangeChangeEventDetail>).detail),
    );
    grid.ranges = [
      { startRow: 5, endRow: 2, startColumn: 'joined', endColumn: 'name' },
      { startRow: 7, startColumn: 'city' },
    ];
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'joined' },
      { startRow: 7, endRow: 7, startColumn: 'city', endColumn: 'city' },
    ]);
    expect(events).to.deep.equal([{ ranges: grid.ranges, cellCount: 13, source: 'api' }]);
    // Assigning what is already there reports nothing.
    grid.ranges = JSON.parse(JSON.stringify(grid.ranges));
    expect(events.length).to.equal(1);

    const hostile: unknown[] = [
      null,
      7,
      'x',
      [],
      { startRow: 'a', startColumn: 'id' },
      { startRow: 1 },
      { startRow: 1, startColumn: 'nope' },
      { startRow: 1, startColumn: 'ae-grid:select' },
      { startRow: NaN, startColumn: 'id' },
      { startRow: Infinity, startColumn: 'id' },
      { startRow: 1e9, startColumn: 'id' },
      { startRow: -5.7, endRow: 1e12, startColumn: 'id', endColumn: 'city', __proto__: { x: 1 } },
    ];
    grid.ranges = hostile as never;
    // Only the last one is usable; it is clamped to the rows that exist.
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 29, startColumn: 'id', endColumn: 'city' },
    ]);
    for (const bad of [null, undefined, 5, 'ranges', { startRow: 1 }]) {
      grid.ranges = bad as never;
      expect(grid.ranges, String(bad)).to.deep.equal([]);
    }
    grid.ranges = Array.from({ length: 5000 }, (_, i) => ({ startRow: i % 30, startColumn: 'id' }));
    expect(grid.ranges.length).to.equal(64);
    expect(overlays(grid).length).to.equal(64);

    grid.cellSelection = 'nonsense' as never;
    expect(grid.cellSelection).to.equal('range');
    grid.cellSelection = 'none';
    expect(grid.ranges).to.deep.equal([]);
    grid.focusCell(2, 'name');
    expect(press(grid, 'ArrowDown', shift)).to.equal(true);
    dragBetween(grid, cell(grid, 1, 2), cell(grid, 4, 4));
    expect(grid.ranges).to.deep.equal([]);
    // Ranges can still be set from code.
    grid.ranges = [{ startRow: 1, startColumn: 'id' }];
    expect(grid.ranges.length).to.equal(1);
    grid.setAttribute('cell-selection', 'range');
    expect(grid.cellSelection).to.equal('range');
  });

  it('keeps ranges positional through sorting, filtering and column changes', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(50), rowId: 'id' });
    grid.ranges = [{ startRow: 10, endRow: 45, startColumn: 'name', endColumn: 'active' }];
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: 10, endRow: 45, startColumn: 'name', endColumn: 'active' },
    ]);
    const events: AeGridRangeChangeEventDetail[] = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      events.push((event as CustomEvent<AeGridRangeChangeEventDetail>).detail),
    );
    // A shorter view cuts the range; a view that ends above it drops it.
    grid.filters = { city: { kind: 'set', values: ['Oslo', 'Lima'] } };
    await grid.whenIdle();
    const shown = grid.rowCount;
    expect(shown).to.be.greaterThan(11).and.lessThan(45);
    expect(grid.ranges).to.deep.equal([
      { startRow: 10, endRow: shown - 1, startColumn: 'name', endColumn: 'active' },
    ]);
    expect(events[events.length - 1]).to.deep.include({ source: 'api' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));

    // Columns follow their ids when the order changes.
    grid.view = { ...grid.view, columnOrder: ['city', 'active', 'joined', 'amount', 'name', 'id'] };
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: 10, endRow: shown - 1, startColumn: 'active', endColumn: 'name' },
    ]);
    // Hiding a corner column drops the range.
    grid.view = { ...grid.view, hidden: ['name'] };
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([]);
    expect(overlays(grid).length).to.equal(0);
  });

  it('round-trips ranges through the view when asked', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(30), rowId: 'id' });
    expect('ranges' in grid.view).to.equal(false);
    grid.ranges = [{ startRow: 3, endRow: 6, startColumn: 'name', endColumn: 'amount' }];
    grid.sort = [{ column: 'name', direction: 'asc' }];
    await grid.whenIdle();
    const saved = JSON.parse(JSON.stringify(grid.getView({ ranges: true })));
    expect(saved.ranges).to.deep.equal([
      { startRow: 3, endRow: 6, startColumn: 'name', endColumn: 'amount' },
    ]);

    // Before columns and data: applied once both are there.
    const other = document.createElement('ae-grid');
    other.view = saved;
    other.ranges = saved.ranges;
    expect(other.ranges).to.deep.equal([]);
    other.columns = peopleColumns;
    other.data = people(30);
    other.rowId = 'id';
    other.style.height = '300px';
    document.body.append(other);
    await other.whenIdle();
    expect(other.getView({ ranges: true })).to.deep.equal(saved);
    expect(overlays(other).length).to.equal(1);
    other.remove();
  });

  it('stays bounded and exact with a range over 1,000,000 rows', async function () {
    this.timeout(60000);
    const grid = await mount(columnar(1_000_000, 5));
    grid.focusCell(0, 'c0');
    keys(grid, ['End', { shiftKey: true, ctrlKey: true }]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 999_999, startColumn: 'c0', endColumn: 'c4' },
    ]);
    // The far corner is in view, the anchor row is kept for focus, and the DOM stays small.
    expect(grid.getCellElement(999_999, 'c4')).to.not.equal(null);
    expect(focused(grid)).to.deep.equal([2, 1]);
    const rendered = root(grid).querySelectorAll('[role="gridcell"]').length;
    expect(rendered).to.be.lessThan(200);
    expect(selectedCells(grid).length).to.equal(rendered);
    expect(overlays(grid).length).to.equal(1);

    const check = () => {
      const box = overlays(grid)[0].getBoundingClientRect();
      const view = viewport(grid).getBoundingClientRect();
      // One element, never taller than the viewport plus its margins, covering what is visible.
      expect(box.height).to.be.lessThan(view.height + 600);
      expect(box.top).to.be.lessThan(view.top + 37);
      expect(box.bottom).to.be.greaterThan(view.bottom - 20);
      expect(selectedCells(grid)).to.deep.equal(expectedCells(grid, grid.ranges));
    };
    check();
    grid.scrollToRow(500_000);
    await grid.whenIdle();
    check();
    grid.scrollToRow(0);
    await grid.whenIdle();
    check();

    // A range in the middle is drawn exactly where its rows are.
    grid.ranges = [{ startRow: 700_001, endRow: 700_003, startColumn: 'c1', endColumn: 'c2' }];
    grid.scrollToRow(700_004);
    await grid.whenIdle();
    const box = overlays(grid)[0].getBoundingClientRect();
    const first = (grid.getCellElement(700_001, 'c1') as HTMLElement).getBoundingClientRect();
    const last = (grid.getCellElement(700_003, 'c2') as HTMLElement).getBoundingClientRect();
    expect(box.top).to.be.closeTo(first.top, 1);
    expect(box.bottom).to.be.closeTo(last.bottom, 1);
    expect(box.left).to.be.closeTo(first.left, 1);
    expect(box.right).to.be.closeTo(last.right, 1);
    expect(selectedCells(grid).length).to.equal(6);

    // Ctrl+A and a filter over the same data.
    keys(grid, ['a', { ctrlKey: true }]);
    expect(grid.ranges[0]).to.deep.include({ startRow: 0, endRow: 999_999 });
    grid.filters = { c0: { kind: 'number', op: 'lt', value: 1000 } };
    await grid.whenIdle();
    expect(grid.ranges[0]).to.deep.include({ startRow: 0, endRow: 999 });
  });

  it('announces what is selected', async () => {
    const grid = await mount(columnar(100, 5));
    const live = () =>
      (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;
    grid.focusCell(0, 'c0');
    keys(grid, ['ArrowDown', shift], ['ArrowRight', shift], ['ArrowRight', shift]);
    expect(live()).to.equal('2 rows by 3 columns selected');
    keys(grid, ['ArrowUp', shift], ['ArrowLeft', shift], ['ArrowLeft', shift]);
    expect(live()).to.equal('1 row by 1 column selected');
    keys(grid, ['Escape']);
    expect(live()).to.equal('Selection cleared');
  });
});
