import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridRangeChangeEventDetail } from '../src/index';
import { columnar, mount, people, peopleColumns, root, viewport } from './helpers';
import { media, pause, touchDrag, touchEnd, touchStart, wheel } from './input';

const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';

/**
 * The exact scroll position in pixels of rows, read from what is on screen: the row at the top
 * edge of the body and how far it is scrolled out. Independent of the grid's own bookkeeping.
 */
function virtualTop(grid: AeGrid, rowHeight = 32): number {
  const el = viewport(grid);
  const header = root(grid).querySelector('[part="header"]') as HTMLElement;
  const top = header.getBoundingClientRect().bottom;
  for (const row of root(grid).querySelectorAll<HTMLElement>('[part="body"] [role="row"]')) {
    const box = row.getBoundingClientRect();
    if (box.top <= top + 0.01 && box.bottom > top + 0.01) {
      return (Number(row.getAttribute('aria-rowindex')) - 2) * rowHeight + (top - box.top);
    }
  }
  return el.scrollTop === 0 ? 0 : NaN;
}

function center(el: Element): [number, number] {
  const box = el.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

const cellCenter = (grid: AeGrid, row: number, column: string) =>
  center(grid.getCellElement(row, column) as HTMLElement);

function rangeEvents(grid: AeGrid): AeGridRangeChangeEventDetail[] {
  const details: AeGridRangeChangeEventDetail[] = [];
  grid.addEventListener('ae-grid-range-change', (event) =>
    details.push((event as CustomEvent<AeGridRangeChangeEventDetail>).detail),
  );
  return details;
}

const letters: AeGridColumn[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, width: 120 }));
const letterRows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    a: `a${i}`,
    b: `b${i}`,
    c: `c${i}`,
    d: `d${i}`,
    e: `e${i}`,
  }));

/** Resolve a CSS color (a system color name too) to what the browser computes for it. */
function computedColor(color: string): string {
  const probe = document.createElement('span');
  probe.style.color = color;
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

describe('ae-grid touch and pointer', () => {
  describe('wheel and touch scrolling under scaled scrolling', () => {
    it('moves by exactly the wheel delta at one million rows, however large the step', async function () {
      this.timeout(60000);
      const grid = await mount(columnar(1_000_000, 3));
      const el = viewport(grid);
      // Scrolling is scaled: the rows are four times as tall as the scrollable body.
      expect(el.scrollHeight).to.be.lessThan(9_000_000);
      const [x, y] = center(el);
      let expected = 0;
      // Smaller than the viewport, larger than it, many viewports, and back.
      for (const delta of [120, 300, 500, 3000, 20_000, -3000, -500, 64]) {
        await wheel(x, y, delta);
        await pause(120);
        await grid.whenIdle();
        expected += delta;
        expect(Math.round(virtualTop(grid)), `after a step of ${delta}`).to.equal(expected);
      }
      // Far from the start too, where one physical pixel stands for four pixels of rows.
      grid.scrollToRow(600_000);
      await grid.whenIdle();
      await pause(450);
      const before = virtualTop(grid);
      await wheel(x, y, 4000);
      await pause(120);
      expect(Math.round(virtualTop(grid) - before)).to.equal(4000);
      await wheel(x, y, -9000);
      await pause(120);
      expect(Math.round(virtualTop(grid) - before)).to.equal(-5000);
      // Once the gesture is over the scrollbar is made truthful again and the rows stay put.
      const settled = virtualTop(grid);
      await pause(700);
      expect(Math.round(virtualTop(grid) - settled)).to.equal(0);
      const share = el.scrollTop / (el.scrollHeight - el.clientHeight);
      expect(Math.abs(share - settled / (1_000_000 * 32 - (el.clientHeight - 36)))).to.be.lessThan(
        0.001,
      );
    });

    it('treats a synthetic wheel event of a large delta the same, and a far jump as a position', async function () {
      this.timeout(60000);
      const grid = await mount(columnar(1_000_000, 3));
      const el = viewport(grid);
      const step = el.clientHeight * 5;
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: step, bubbles: true }));
      el.scrollTop += step;
      await grid.whenIdle();
      expect(Math.round(virtualTop(grid))).to.equal(step);
      // Lines and pages are deltas too.
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 30, deltaMode: 1, bubbles: true }));
      el.scrollTop += 1200;
      await grid.whenIdle();
      expect(Math.round(virtualTop(grid))).to.equal(step + 1200);

      // A position assigned during the gesture that the wheel cannot account for is a position:
      // the middle of the scroll range shows the middle of the rows.
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
      el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2);
      await grid.whenIdle();
      const middle = virtualTop(grid) / 32;
      expect(middle).to.be.within(499_000, 501_000);
      // And without any gesture a small assignment is proportional as well.
      await pause(450);
      const before = virtualTop(grid);
      el.scrollTop += 100;
      await grid.whenIdle();
      const ratio = (virtualTop(grid) - before) / 100;
      expect(ratio).to.be.within(3.9, 4.1);
    });

    it('moves by exactly the finger and fling distance at one million rows', async function () {
      this.timeout(60000);
      const grid = await mount(columnar(1_000_000, 3));
      const el = viewport(grid);
      grid.scrollToRow(500_000);
      await grid.whenIdle();
      await pause(450);
      const steps: number[] = [];
      let last = el.scrollTop;
      let jumps = 0;
      let lastTop = virtualTop(grid);
      el.addEventListener('scroll', () => {
        const top = virtualTop(grid);
        const moved = el.scrollTop - last;
        // Every scroll step of the gesture moves the rows by its own distance.
        if (Math.abs(top - lastTop - moved) > 1) jumps++;
        steps.push(moved);
        last = el.scrollTop;
        lastTop = top;
      });
      const before = virtualTop(grid);
      const physical = el.scrollTop;
      const [x, y] = center(el);
      await touchStart(x, y + 120);
      await touchDrag([x, y + 120], [x, y - 140], 5);
      await touchEnd();
      // Before the gesture is re-anchored (which moves the scrollbar, not the rows).
      await pause(250);
      expect(steps.length).to.be.greaterThan(3);
      expect(jumps).to.equal(0);
      const moved = virtualTop(grid) - before;
      expect(moved).to.be.greaterThan(200);
      expect(Math.round(moved)).to.equal(Math.round(el.scrollTop - physical));
      expect(grid.ranges.length).to.equal(0);
    });
  });

  describe('touch range selection', () => {
    it('starts a range with a long press, extends it by dragging and shows handles', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: letters, data: letterRows(400) });
      const events = rangeEvents(grid);
      const from = cellCenter(grid, 1, 'b');
      await touchStart(...from);
      await pause(200);
      // Not yet: a tap or the start of a pan.
      expect(grid.ranges.length).to.equal(0);
      await pause(450);
      expect(grid.ranges).to.deep.equal([
        { startRow: 1, endRow: 1, startColumn: 'b', endColumn: 'b' },
      ]);
      expect(grid.activeCell).to.deep.include({ rowIndex: 1, columnId: 'b' });
      expect(live()).to.equal('Selection started; drag to extend');

      await touchDrag(from, cellCenter(grid, 4, 'd'));
      // The drag selected and did not pan.
      expect(viewport(grid).scrollTop).to.equal(0);
      expect(grid.ranges).to.deep.equal([
        { startRow: 1, endRow: 4, startColumn: 'b', endColumn: 'd' },
      ]);
      await touchEnd();
      await pause(50);
      expect(events[0]).to.deep.include({ cellCount: 1, source: 'user' });
      expect(events[events.length - 1]).to.deep.include({ cellCount: 12, source: 'user' });
      expect((grid.getCellElement(3, 'c') as HTMLElement).getAttribute('aria-selected')).to.equal(
        'true',
      );
      // Lifting the finger keeps the range and the active cell.
      expect(grid.ranges.length).to.equal(1);
      expect(grid.activeCell).to.deep.include({ rowIndex: 1, columnId: 'b' });

      // Two handles at the corners, with a target of 44 px, hidden from assistive technology.
      const handles = [...root(grid).querySelectorAll<HTMLElement>('[part="range-handle"]')];
      expect(handles.length).to.equal(2);
      const first = (grid.getCellElement(1, 'b') as HTMLElement).getBoundingClientRect();
      const last = (grid.getCellElement(4, 'd') as HTMLElement).getBoundingClientRect();
      const near = (handle: HTMLElement, x: number, y: number) => {
        const [hx, hy] = center(handle);
        return Math.abs(hx - x) <= 1.5 && Math.abs(hy - y) <= 1.5;
      };
      expect(near(handles[0], first.left, first.top)).to.equal(true);
      expect(near(handles[1], last.right, last.bottom)).to.equal(true);
      for (const handle of handles) {
        const box = handle.getBoundingClientRect();
        expect([box.width, box.height]).to.deep.equal([44, 44]);
        expect(handle.getAttribute('aria-hidden')).to.equal('true');
      }
      await expect(grid).to.be.accessible();

      // Dragging the end handle moves that corner; the other stays.
      const grip = center(handles[1]);
      await touchStart(...grip);
      await touchDrag(grip, cellCenter(grid, 7, 'e'));
      await touchEnd();
      await pause(50);
      expect(grid.ranges).to.deep.equal([
        { startRow: 1, endRow: 7, startColumn: 'b', endColumn: 'e' },
      ]);
      // Dragging the start handle past the end corner turns the range around it.
      const start = center(
        root(grid).querySelector('[part="range-handle"]:not([data-end])') as Element,
      );
      await touchStart(...start);
      await touchDrag(start, cellCenter(grid, 9, 'a'));
      await touchEnd();
      await pause(50);
      expect(grid.ranges).to.deep.equal([
        { startRow: 7, endRow: 9, startColumn: 'a', endColumn: 'e' },
      ]);
      expect(viewport(grid).scrollTop).to.equal(0);

      // Copy works on what the finger selected.
      const copied = await grid.copy();
      expect(copied.text.split('\n')[0]).to.equal('a7\tb7\tc7\td7\te7');

      // A mouse press takes the handles away; the keyboard never shows them.
      const cell = grid.getCellElement(2, 'a') as HTMLElement;
      cell.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'mouse' }),
      );
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part="range-handle"]').length).to.equal(0);
    });

    it('leaves taps and swipes alone, and scrolls when a drag reaches the edge', async function () {
      this.timeout(30000);
      const grid = await mount({
        columns: letters,
        data: letterRows(400),
        selectionMode: 'multiple',
      });
      // A swipe pans and selects nothing.
      const from = cellCenter(grid, 6, 'b');
      await touchStart(...from);
      await touchDrag(from, [from[0], from[1] - 150], 6);
      await touchEnd();
      await pause(700);
      expect(viewport(grid).scrollTop).to.be.greaterThan(100);
      expect(grid.ranges.length).to.equal(0);
      expect(grid.selectedCount).to.equal(0);
      viewport(grid).scrollTop = 0;
      await grid.whenIdle();
      await pause(450);

      // A long press held near the bottom edge scrolls the rows under the finger.
      const el = viewport(grid);
      const box = el.getBoundingClientRect();
      const start = cellCenter(grid, 3, 'c');
      await touchStart(...start);
      await pause(600);
      const edge: [number, number] = [start[0], box.top + el.clientHeight - 8];
      await touchDrag(start, edge, 4);
      await pause(500);
      await touchEnd();
      await pause(50);
      expect(el.scrollTop).to.be.greaterThan(100);
      const [range] = grid.ranges;
      expect(range.startRow).to.equal(3);
      // The range ends at the row that was under the finger when it was lifted.
      const bottomRow = Math.floor((el.scrollTop + el.clientHeight - 36 - 8) / 32);
      expect(Math.abs(range.endRow - bottomRow)).to.be.at.most(1);
      // No row was selected by the press.
      expect(grid.selectedCount).to.equal(0);

      // With cell selection off a long press does nothing.
      grid.cellSelection = 'none';
      viewport(grid).scrollTop = 0;
      await grid.whenIdle();
      const again = cellCenter(grid, 1, 'b');
      await touchStart(...again);
      await pause(600);
      await touchEnd();
      expect(grid.ranges.length).to.equal(0);
      expect(root(grid).querySelectorAll('[part="range-handle"]').length).to.equal(0);
    });

    it('selects across pinned columns at one million rows', async function () {
      this.timeout(60000);
      const { columns, data } = columnar(1_000_000, 6);
      const grid = await mount({
        columns: columns.map((col, i) => ({
          ...col,
          width: 120,
          pin: i === 0 ? ('left' as const) : undefined,
        })),
        data,
      });
      grid.scrollToRow(750_000);
      await grid.whenIdle();
      await pause(450);
      const top = Math.floor(virtualTop(grid) / 32) + 3;
      const from = cellCenter(grid, top, 'c2');
      await touchStart(...from);
      await pause(600);
      await touchDrag(from, cellCenter(grid, top + 3, 'c0'));
      await touchEnd();
      await pause(50);
      expect(grid.ranges).to.deep.equal([
        { startRow: top, endRow: top + 3, startColumn: 'c0', endColumn: 'c2' },
      ]);
      // The handles sit on the corners of the range, also far down the scaled body.
      const handles = [...root(grid).querySelectorAll<HTMLElement>('[part="range-handle"]')];
      const corner = (grid.getCellElement(top + 3, 'c2') as HTMLElement).getBoundingClientRect();
      const [hx, hy] = center(handles[1]);
      expect(Math.abs(hx - corner.right)).to.be.at.most(1.5);
      expect(Math.abs(hy - corner.bottom)).to.be.at.most(1.5);
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
    });
  });

  describe('touch on headers', () => {
    it('moves a column after a long press and opens the menu when the finger does not move', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: letters, data: letterRows(50) });
      const moves: unknown[] = [];
      grid.addEventListener('ae-grid-column-move', (event) =>
        moves.push((event as CustomEvent).detail),
      );
      const label = (id: string) =>
        center(
          (grid.getCellElement(-1, id) as HTMLElement).querySelector(
            '[part="header-label"]',
          ) as Element,
        );
      const from = label('b');
      await touchStart(...from);
      await pause(600);
      expect(root(grid).querySelector('[part="drag-ghost"]')?.textContent).to.equal('b');
      const target = (grid.getCellElement(-1, 'd') as HTMLElement).getBoundingClientRect();
      await touchDrag(from, [target.right - 10, from[1]]);
      expect(root(grid).querySelector('[part="drop-indicator"]') !== null).to.equal(true);
      await touchEnd();
      await pause(50);
      expect(grid.view.columnOrder).to.deep.equal(['a', 'c', 'd', 'b', 'e']);
      expect(moves.length).to.equal(1);
      expect(moves[0]).to.deep.include({ columnId: 'b', fromIndex: 1, toIndex: 3, source: 'user' });
      // Neither the press nor the drop sorted the column.
      expect(grid.sort).to.deep.equal([]);
      expect(root(grid).querySelector('[part="drag-ghost"]')).to.equal(null);

      // A swipe across the header pans the columns instead.
      grid.style.width = '300px';
      await grid.whenIdle();
      const swipe = label('c');
      await touchStart(...swipe);
      await touchDrag(swipe, [swipe[0] - 100, swipe[1]], 5);
      await touchEnd();
      await pause(600);
      expect(viewport(grid).scrollLeft).to.be.greaterThan(40);
      expect(grid.view.columnOrder).to.deep.equal(['a', 'c', 'd', 'b', 'e']);
      viewport(grid).scrollLeft = 0;
      grid.style.width = '';
      await grid.whenIdle();

      // Held and lifted: the column menu, like a right click.
      const hold = label('a');
      await touchStart(...hold);
      await pause(600);
      await touchEnd();
      await pause(100);
      const menu = root(grid).querySelector('[role="menu"]') as HTMLElement;
      expect(menu !== null).to.equal(true);
      expect(grid.sort).to.deep.equal([]);
      expect(menu.contains(root(grid).activeElement)).to.equal(true);
    });

    it('resizes a column by dragging its handle with a finger', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: letters, data: letterRows(50) });
      const handle = (grid.getCellElement(-1, 'b') as HTMLElement).querySelector(
        '[part="resize-handle"]',
      ) as HTMLElement;
      // The handle does not pan: the browser hands the drag to the grid.
      expect(getComputedStyle(handle).touchAction).to.equal('none');
      const from = center(handle);
      await touchStart(...from);
      await touchDrag(from, [from[0] + 60, from[1]], 6);
      await touchEnd();
      await pause(50);
      expect(grid.view.columnWidths?.b).to.equal(180);
      expect(grid.view.columnWidths?.c).to.equal(120);
      expect(viewport(grid).scrollLeft).to.equal(0);

      // Under a coarse pointer the header controls are at least 24 x 24 CSS pixels.
      if (matchMedia('(pointer: coarse)').matches) {
        const box = handle.getBoundingClientRect();
        expect(box.width).to.be.at.least(24);
        expect(box.height).to.be.at.least(24);
        const button = (grid.getCellElement(-1, 'b') as HTMLElement).querySelector(
          '[part="header-menu-button"]',
        ) as HTMLElement;
        const size = button.getBoundingClientRect();
        expect(Math.min(size.width, size.height)).to.be.at.least(24);
        // And the handle does not lie over the menu button.
        expect(size.right).to.be.at.most(box.left + 0.5);
      }
    });
  });

  describe('forced colors', () => {
    afterEach(() => media({}));

    it('draws focus, selection, ranges and the editor with system colors', async function () {
      this.timeout(30000);
      await media({ forcedColors: 'active' });
      expect(matchMedia('(forced-colors: active)').matches).to.equal(true);
      const highlight = computedColor('Highlight');
      const grid = await mount({
        columns: peopleColumns.map((col) => ({ ...col, editable: true })),
        data: people(30),
        rowId: 'id',
        selectionMode: 'multiple',
        checkboxSelection: true,
        rowDrag: true,
        selectedRowIds: ['p2'],
        ranges: [{ startRow: 4, endRow: 6, startColumn: 'name', endColumn: 'amount' }],
      });
      grid.focusCell(1, 'name');
      const focus = getComputedStyle(grid.getCellElement(1, 'name') as HTMLElement);
      expect([focus.outlineStyle, focus.outlineWidth, focus.outlineColor]).to.deep.equal([
        'solid',
        '2px',
        highlight,
      ]);
      const selected = getComputedStyle(
        root(grid).querySelector('[role="row"][aria-selected="true"]') as HTMLElement,
      );
      expect([selected.outlineStyle, selected.outlineColor]).to.deep.equal(['solid', highlight]);
      const plain = getComputedStyle(
        root(grid).querySelector(
          '[part="body"] [role="row"][aria-selected="false"]',
        ) as HTMLElement,
      );
      expect(plain.outlineStyle).to.equal('none');
      const check = getComputedStyle(
        root(grid).querySelector('[role="checkbox"][aria-checked="true"]') as HTMLElement,
      );
      expect(check.backgroundColor).to.equal(highlight);
      const range = getComputedStyle(root(grid).querySelector('[part="range"]') as HTMLElement);
      expect([range.borderTopStyle, range.borderTopWidth, range.borderTopColor]).to.deep.equal([
        'solid',
        '2px',
        highlight,
      ]);

      grid.startEditing(1, 'name');
      await grid.whenIdle();
      const editor = getComputedStyle(root(grid).querySelector('[part="editor"]') as HTMLElement);
      expect([editor.outlineStyle, editor.outlineColor]).to.deep.equal(['solid', highlight]);
      grid.stopEditing(true);

      // A row drop indicator and a column group focus ring are system colors too.
      const handle = (grid.getCellElement(0, 'ae-grid:rowdrag') as HTMLElement).querySelector(
        '[part="row-drag-handle"]',
      ) as HTMLElement;
      const box = handle.getBoundingClientRect();
      const fire = (target: EventTarget, type: string, y: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            cancelable: true,
            clientX: box.left + 4,
            clientY: y,
            button: 0,
            buttons: 1,
            pointerId: 1,
          }),
        );
      fire(handle, 'pointerdown', box.top + 4);
      fire(window, 'pointermove', box.top + 80);
      const indicator = getComputedStyle(
        root(grid).querySelector('[part="row-drop-indicator"]') as HTMLElement,
      );
      expect(indicator.backgroundColor).to.equal(highlight);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fire(window, 'pointerup', box.top + 80);
    });
  });
});
