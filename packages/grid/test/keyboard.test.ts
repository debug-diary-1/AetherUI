import { expect } from '@open-wc/testing';
import {
  cell,
  columnar,
  focused,
  headerCells,
  mount,
  nextEvent,
  people,
  peopleColumns,
  press,
  root,
  scrollTo,
  viewport,
} from './helpers';

type Key = string | [string, KeyboardEventInit];

/** [aria-rowindex, aria-colindex] of the focused cell after pressing keys the grid must handle. */
function at(grid: Parameters<typeof press>[0], ...keys: Key[]) {
  for (const key of keys) {
    const handled = typeof key === 'string' ? !press(grid, key) : !press(grid, key[0], key[1]);
    expect(handled, `key ${String(key)} is handled`).to.equal(true);
  }
  return focused(grid);
}

const activeBox = (grid: Parameters<typeof press>[0]) =>
  (root(grid).activeElement as HTMLElement).getBoundingClientRect();

describe('ae-grid keyboard and focus', () => {
  it('is a single tab stop on the active cell', async () => {
    const grid = await mount(columnar(1000, 6));
    const stops = () => [...root(grid).querySelectorAll('[tabindex="0"]')];
    expect(stops().length).to.equal(1);
    expect(stops()[0]).to.equal(headerCells(grid)[0]);
    grid.focus();
    expect(focused(grid)).to.deep.equal([1, 1]);
    at(grid, 'ArrowDown', 'ArrowRight');
    expect(stops().length).to.equal(1);
    expect(stops()[0]).to.equal(cell(grid, 0, 2));
    expect(
      root(grid).querySelectorAll('[role="gridcell"][tabindex="-1"]').length,
    ).to.be.greaterThan(10);
  });

  it('moves with arrows, Home/End, Ctrl+Home/End and PageUp/PageDown', async () => {
    const grid = await mount(columnar(1000, 6));
    grid.focus();
    expect(at(grid, 'ArrowRight', 'ArrowRight')).to.deep.equal([1, 3]);
    expect(at(grid, 'ArrowDown')).to.deep.equal([2, 3]);
    expect(at(grid, 'ArrowDown', 'ArrowDown', 'ArrowLeft')).to.deep.equal([4, 2]);
    expect(at(grid, 'ArrowUp')).to.deep.equal([3, 2]);
    expect(at(grid, 'End')).to.deep.equal([3, 6]);
    expect(at(grid, 'ArrowRight')).to.deep.equal([3, 6]);
    expect(at(grid, 'Home')).to.deep.equal([3, 1]);
    expect(at(grid, 'ArrowLeft')).to.deep.equal([3, 1]);
    expect(at(grid, ['End', { ctrlKey: true }])).to.deep.equal([1001, 6]);
    expect(at(grid, 'ArrowDown')).to.deep.equal([1001, 6]);
    expect(at(grid, ['Home', { ctrlKey: true }])).to.deep.equal([2, 1]);
    expect(at(grid, 'ArrowUp')).to.deep.equal([1, 1]);
    expect(at(grid, 'ArrowUp')).to.deep.equal([1, 1]);

    // The body shows (400 - 36) / 32 = 11 full rows; a page moves by 10.
    expect(at(grid, 'ArrowDown', 'PageDown')).to.deep.equal([12, 1]);
    expect(at(grid, 'PageDown')).to.deep.equal([22, 1]);
    expect(at(grid, 'PageUp')).to.deep.equal([12, 1]);
    expect(at(grid, 'PageUp', 'PageUp')).to.deep.equal([2, 1]);
  });

  it('scrolls the active cell into view across the window and pinned regions', async () => {
    const { data, columns } = columnar(5000, 60);
    columns[0] = { ...columns[0], pin: 'left' } as (typeof columns)[0];
    columns[59] = { ...columns[59], pin: 'right' } as (typeof columns)[0];
    const grid = await mount({ data, columns });
    const box = viewport(grid).getBoundingClientRect();
    const inView = () => {
      const r = activeBox(grid);
      return (
        r.top >= box.top + 36 - 1 &&
        r.bottom <= box.top + viewport(grid).clientHeight + 1 &&
        r.left >= box.left - 1 &&
        r.right <= box.left + viewport(grid).clientWidth + 1
      );
    };
    grid.focus();
    at(grid, 'ArrowDown');
    for (let i = 0; i < 40; i++) press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([42, 1]);
    expect(inView()).to.equal(true);
    expect(viewport(grid).scrollTop).to.be.greaterThan(0);

    for (let i = 0; i < 30; i++) press(grid, 'ArrowRight');
    expect(focused(grid)).to.deep.equal([42, 31]);
    expect(inView()).to.equal(true);
    const pinnedLeft = (cell(grid, 40, 1) as HTMLElement).getBoundingClientRect();
    expect(activeBox(grid).left).to.be.at.least(pinnedLeft.right - 1);

    // From the last unpinned column into the right-pinned column and back.
    expect(at(grid, 'End')).to.deep.equal([42, 60]);
    expect(at(grid, 'ArrowLeft')).to.deep.equal([42, 59]);
    const pinnedRight = (cell(grid, 40, 60) as HTMLElement).getBoundingClientRect();
    expect(activeBox(grid).right).to.be.at.most(pinnedRight.left + 1);
    expect(at(grid, 'Home', 'ArrowRight')).to.deep.equal([42, 2]);
    expect(activeBox(grid).left).to.be.at.least(pinnedLeft.right - 1);

    expect(at(grid, ['End', { ctrlKey: true }])).to.deep.equal([5001, 60]);
    expect(inView()).to.equal(true);
    expect(root(grid).activeElement?.textContent).to.equal(
      String((data.columns.c59 as Float64Array)[4999]),
    );
  });

  it('keeps focus on the active cell while it is scrolled out of the window and back', async () => {
    const grid = await mount(columnar(100_000, 40));
    grid.focus();
    at(grid, 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight');
    const active = root(grid).activeElement as HTMLElement;
    expect(focused(grid)).to.deep.equal([3, 3]);

    await scrollTo(grid, 32 * 60_000, 3000);
    expect(document.activeElement).to.equal(grid);
    expect(root(grid).activeElement).to.equal(active);
    expect(focused(grid)).to.deep.equal([3, 3]);
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);

    // Keys continue from the active cell, not from the scroll position.
    expect(at(grid, 'ArrowDown')).to.deep.equal([4, 3]);
    expect(viewport(grid).scrollTop).to.be.lessThan(32 * 5);
    expect(document.activeElement).to.equal(grid);

    await scrollTo(grid, 32 * 60_000, 0);
    await scrollTo(grid, 0, 0);
    expect(focused(grid)).to.deep.equal([4, 3]);
    expect(root(grid).activeElement?.getAttribute('tabindex')).to.equal('0');
  });

  it('moves exactly one row per key in the middle of ten million rows', async () => {
    const grid = await mount(columnar(10_000_000, 2));
    grid.focusCell(5_000_000, 'c0');
    expect(focused(grid)).to.deep.equal([5_000_002, 1]);
    expect(root(grid).activeElement?.textContent).to.equal('5000000');
    for (let i = 0; i < 25; i++) press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([5_000_027, 1]);
    expect(root(grid).activeElement?.textContent).to.equal('5000025');
    const box = viewport(grid).getBoundingClientRect();
    expect(activeBox(grid).bottom).to.be.at.most(box.bottom + 1);
    expect(activeBox(grid).top).to.be.at.least(box.top + 36 - 1);
    for (let i = 0; i < 30; i++) press(grid, 'ArrowUp');
    expect(root(grid).activeElement?.textContent).to.equal('4999995');
    expect(activeBox(grid).top).to.be.at.least(box.top + 36 - 1);
  });

  it('brings the active cell back into view when focus returns to the grid', async () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    try {
      for (const rowCount of [20_000, 1_000_000]) {
        const grid = await mount(columnar(rowCount, 40));
        const box = viewport(grid).getBoundingClientRect();
        const visible = () => {
          const r = activeBox(grid);
          return (
            r.top >= box.top + 36 - 1 &&
            r.bottom <= box.top + viewport(grid).clientHeight + 1 &&
            r.left >= box.left - 1 &&
            r.right <= box.left + viewport(grid).clientWidth + 1
          );
        };
        grid.focusCell(5000, 'c20');
        outside.focus();
        expect(document.activeElement).to.equal(outside);
        await scrollTo(grid, Math.round(viewport(grid).scrollHeight / 2), 0);

        grid.focus();
        expect(document.activeElement, `${rowCount} rows`).to.equal(grid);
        expect(focused(grid)).to.deep.equal([5002, 21]);
        expect(root(grid).activeElement?.textContent).to.equal(
          String((grid.data as never as { columns: Record<string, number[]> }).columns.c20[5000]),
        );
        expect(visible(), `${rowCount} rows: visible after focus()`).to.equal(true);

        // The same when focus arrives the way Tab delivers it: directly on the tab stop.
        outside.focus();
        await scrollTo(grid, 0, 0);
        (root(grid).querySelector('[tabindex="0"]') as HTMLElement).focus();
        await grid.whenIdle();
        expect(focused(grid)).to.deep.equal([5002, 21]);
        expect(visible(), `${rowCount} rows: visible after tabbing in`).to.equal(true);
        expect(at(grid, 'ArrowDown')).to.deep.equal([5003, 21]);
        expect(visible()).to.equal(true);
      }
    } finally {
      outside.remove();
    }
  });

  it('follows the active row through sorting and filtering', async () => {
    const data = people(600);
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.focusCell(5, 'name');
    expect(grid.activeCell).to.deep.equal({ rowIndex: 5, rowId: 'p5', columnId: 'name' });

    grid.sort = [{ column: 'amount', direction: 'desc' }];
    await grid.whenIdle();
    const moved = grid.getRowIds().indexOf('p5');
    expect(moved).to.not.equal(5);
    expect(grid.activeCell).to.deep.equal({ rowIndex: moved, rowId: 'p5', columnId: 'name' });
    expect(document.activeElement).to.equal(grid);
    expect(focused(grid)).to.deep.equal([moved + 2, 2]);
    expect(root(grid).activeElement?.textContent).to.equal(data[5].name ?? '');
    expect(activeBox(grid).bottom).to.be.at.most(viewport(grid).getBoundingClientRect().bottom + 1);

    grid.filters = { city: { kind: 'set', values: [data[5].city] } };
    await grid.whenIdle();
    expect(grid.activeCell?.rowId).to.equal('p5');
    expect(focused(grid)).to.deep.equal([grid.getRowIds().indexOf('p5') + 2, 2]);

    // When the active row is filtered out, focus stays in the grid at the same position.
    const index = grid.activeCell?.rowIndex as number;
    grid.filters = { id: { kind: 'text', op: 'notEquals', value: 'p5' } };
    await grid.whenIdle();
    expect(document.activeElement).to.equal(grid);
    expect(grid.activeCell?.rowIndex).to.equal(Math.min(index, grid.rowCount - 1));
    expect(grid.activeCell?.rowId).to.not.equal('p5');

    grid.quickFilter = 'matches nothing at all';
    await grid.whenIdle();
    expect(document.activeElement).to.equal(grid);
    expect(focused(grid)).to.deep.equal([1, 2]);
  });

  it('sorts from a focused header with Enter and Space, adding keys with Shift', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(50), rowId: 'id' });
    grid.focus();
    at(grid, 'ArrowRight', 'ArrowRight', 'Enter');
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'asc' }]);
    expect(focused(grid)).to.deep.equal([1, 3]);
    expect(root(grid).activeElement?.getAttribute('aria-sort')).to.equal('ascending');
    at(grid, ' ');
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
    at(grid, 'ArrowRight', ['Enter', { shiftKey: true }]);
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([
      { column: 'amount', direction: 'desc' },
      { column: 'joined', direction: 'asc' },
    ]);
    expect(document.activeElement).to.equal(grid);
    expect(focused(grid)).to.deep.equal([1, 4]);
  });

  it('leaves Tab and unrelated keys alone, and Shift+Arrow when cell selection is off', async () => {
    // With the default cellSelection="range", Shift+Arrow extends a cell range (ranges.test.ts).
    const grid = await mount({ ...columnar(100, 4), cellSelection: 'none' });
    grid.focus();
    press(grid, 'ArrowDown');
    for (const key of ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) {
      expect(press(grid, key, { shiftKey: true }), key).to.equal(true);
    }
    expect(press(grid, 'Tab')).to.equal(true);
    expect(press(grid, 'x')).to.equal(true);
    expect(focused(grid)).to.deep.equal([2, 1]);
  });

  it('reports the active cell and focuses cells on pointer down', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(50), rowId: 'id' });
    const event = nextEvent<Record<string, unknown>>(grid, 'ae-grid-cell-focus');
    (cell(grid, 3, 3) as HTMLElement).dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
    );
    expect((await event).detail).to.deep.equal({
      rowIndex: 3,
      rowId: 'p3',
      columnId: 'amount',
      columnIndex: 3,
      value: people(50)[3].amount,
    });
    expect(focused(grid)).to.deep.equal([5, 3]);
    const click = nextEvent<Record<string, unknown>>(grid, 'ae-grid-cell-click');
    (cell(grid, 4, 1) as HTMLElement).click();
    expect((await click).detail).to.deep.equal({
      rowIndex: 4,
      rowId: 'p4',
      columnId: 'id',
      value: 'p4',
    });
  });

  it('resizes columns from the keyboard and with the pointer', async () => {
    const grid = await mount({
      columns: [
        { id: 'a', width: 100, minWidth: 60, maxWidth: 140 },
        { id: 'b', width: 100, resizable: false },
      ],
      data: [{ a: 1, b: 2 }],
    });
    const widths: unknown[] = [];
    grid.addEventListener('ae-grid-column-resize', (e) => widths.push((e as CustomEvent).detail));
    const changes: unknown[] = [];
    grid.addEventListener('ae-grid-view-change', (e) =>
      changes.push((e as CustomEvent).detail.reason),
    );
    grid.focus();
    at(grid, ['ArrowRight', { altKey: true }]);
    expect(headerCells(grid)[0].getBoundingClientRect().width).to.equal(116);
    expect((cell(grid, 0, 1) as HTMLElement).getBoundingClientRect().width).to.equal(116);
    expect(focused(grid)).to.deep.equal([1, 1]);
    at(grid, ['ArrowRight', { altKey: true }], ['ArrowRight', { altKey: true }]);
    expect(grid.view.columnWidths?.a).to.equal(140);
    at(grid, ['ArrowLeft', { altKey: true }]);
    expect(widths).to.deep.equal([
      { columnId: 'a', width: 116, source: 'user' },
      { columnId: 'a', width: 132, source: 'user' },
      { columnId: 'a', width: 140, source: 'user' },
      { columnId: 'a', width: 124, source: 'user' },
    ]);

    const handle = headerCells(grid)[0].querySelector('[part="resize-handle"]') as HTMLElement;
    expect(headerCells(grid)[1].querySelector('[part="resize-handle"]')).to.equal(null);
    const x = handle.getBoundingClientRect().left;
    handle.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0, clientX: x }),
    );
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: x - 500 }));
    expect(headerCells(grid)[0].getBoundingClientRect().width).to.equal(60);
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: x - 500 }));
    await grid.whenIdle();
    expect(widths[4]).to.deep.equal({ columnId: 'a', width: 60, source: 'user' });
    expect(changes.length).to.be.greaterThan(0);
    expect(new Set(changes)).to.deep.equal(new Set(['column-resize']));
    expect(grid.sort).to.deep.equal([]);

    grid.setColumnWidth('a', 90);
    await grid.whenIdle();
    expect(widths[5]).to.deep.equal({ columnId: 'a', width: 90, source: 'api' });
  });

  it('mirrors horizontal keys and pinning in right-to-left layouts', async () => {
    const { data, columns } = columnar(50, 30);
    columns[0] = { ...columns[0], pin: 'left' } as (typeof columns)[0];
    const grid = await mount({ data, columns });
    grid.setAttribute('dir', 'rtl');
    await scrollTo(grid, 0, 0);
    const box = viewport(grid).getBoundingClientRect();
    const first = cell(grid, 0, 1) as HTMLElement;
    const nearRight = () =>
      expect(Math.round(first.getBoundingClientRect().right)).to.be.within(
        Math.round(box.right) - 20,
        Math.round(box.right),
      );
    nearRight();
    grid.focus();
    expect(at(grid, 'ArrowDown', 'ArrowLeft', 'ArrowLeft')).to.deep.equal([2, 3]);
    expect(at(grid, 'ArrowRight')).to.deep.equal([2, 2]);
    for (let i = 0; i < 20; i++) press(grid, 'ArrowLeft');
    expect(focused(grid)).to.deep.equal([2, 22]);
    expect(activeBox(grid).left).to.be.at.least(box.left - 1);
    nearRight();
  });
});
