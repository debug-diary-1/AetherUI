/**
 * Bugs found by building a page on the packed grid with a million rows. Each test fails on the
 * grid as it was packed.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridPivot, AeGridSortItem } from '../src/index';
import { columnar, mount, press, root, row, viewport } from './helpers';
import { media } from './input';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Order {
  id: string;
  name: string;
  city: string;
  total: number;
  note: string;
}

const orders = (count: number): Order[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `o${i}`,
    name: `Name ${i}`,
    city: ['Oslo', 'Lima', 'Pune'][i % 3],
    total: 10 + i,
    note: `Note of order ${i}`,
  }));

const orderColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 160 },
  { id: 'city', header: 'City', width: 110 },
  { id: 'total', header: 'Total', type: 'number', width: 110 },
];

const fieldsDetail = { template: 'keyValue', fields: ['name', 'note'] } as const;

const toggle = (grid: AeGrid, index: number) =>
  row(grid, index)?.querySelector<HTMLElement>('[part="detail-toggle"]') as HTMLElement;
const panel = (grid: AeGrid, index: number) =>
  row(grid, index)?.querySelector<HTMLElement>('[part="detail"]') ?? null;

/** Whether two computed colors are the same color. */
const sameColor = (a: string, b: string) => a.replace(/\s/g, '') === b.replace(/\s/g, '');

/**
 * Where a chevron drawn as two borders of a rotated box points, in degrees clockwise from "up":
 * the corner between its two borders, turned by the rotation of its transform.
 */
function chevronDirection(el: Element): number {
  const style = getComputedStyle(el, '::before');
  const has = (side: string) => parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0;
  const corner =
    has('bottom') && has('right')
      ? 135
      : has('bottom') && has('left')
        ? 225
        : has('top') && has('left')
          ? 315
          : has('top') && has('right')
            ? 45
            : NaN;
  const matrix = new DOMMatrixReadOnly(style.transform);
  const rotation = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
  return Math.round((((corner + rotation) % 360) + 360) % 360);
}

describe('ae-grid fixes: the detail toggle', () => {
  it('has a hit area of at least 24 by 24 pixels, centred in its row, and takes a press', async () => {
    const grid = await mount({
      columns: orderColumns,
      data: orders(20),
      rowId: 'id',
      detail: fieldsDetail,
    });
    const button = toggle(grid, 2);
    const cellBox = (button.parentElement as HTMLElement).getBoundingClientRect();
    const rowBox = (row(grid, 2) as HTMLElement).getBoundingClientRect();
    const box = button.getBoundingClientRect();
    expect(box.width, 'width').to.be.at.least(24);
    expect(box.height, 'height').to.be.at.least(24);
    // Inside its cell, and its middle is the middle of the row's cells.
    expect(box.left).to.be.at.least(cellBox.left - 0.5);
    expect(box.right).to.be.at.most(cellBox.right + 0.5);
    expect(Math.abs(box.top + box.height / 2 - (rowBox.top + rowBox.height / 2))).to.be.below(1);
    // The arrow is drawn in the middle of the hit area, not on the row's edge.
    const arrow = getComputedStyle(button, '::before');
    expect(arrow.position).to.equal('absolute');
    expect(parseFloat(arrow.top)).to.be.closeTo(box.height / 2, 1);

    // A press anywhere in the hit area reaches the toggle.
    for (const [dx, dy] of [
      [0.5, 0.5],
      [0.1, 0.1],
      [0.9, 0.9],
    ]) {
      const hit = root(grid).elementFromPoint(box.left + box.width * dx, box.top + box.height * dy);
      expect(hit === button, `press at ${dx}, ${dy} of the hit area`).to.equal(true);
    }
    (
      root(grid).elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) as HTMLElement
    ).click();
    await grid.whenIdle();
    expect(grid.isDetailExpanded('o2')).to.equal(true);
    expect(toggle(grid, 2).getAttribute('aria-expanded')).to.equal('true');
    // Still centred in the row's cells while the row is taller by its detail.
    const open = toggle(grid, 2).getBoundingClientRect();
    const first = (grid.getCellElement(2, 'id') as HTMLElement).getBoundingClientRect();
    expect(Math.abs(open.top + open.height / 2 - (first.top + first.height / 2))).to.be.below(1);
    expect((panel(grid, 2) as HTMLElement).getBoundingClientRect().top).to.be.at.least(
      open.bottom - 1,
    );
  });

  it('stays within a short row and is operated from the keyboard', async () => {
    const grid = await mount({
      columns: orderColumns,
      data: orders(20),
      rowId: 'id',
      rowHeight: 20,
      detail: fieldsDetail,
    });
    const box = toggle(grid, 1).getBoundingClientRect();
    const rowBox = (row(grid, 1) as HTMLElement).getBoundingClientRect();
    expect(box.width).to.be.at.least(24);
    expect(box.top).to.be.at.least(rowBox.top - 0.5);
    expect(box.bottom).to.be.at.most(rowBox.bottom + 0.5);

    grid.focusCell(1, 'ae-grid:detail');
    await grid.whenIdle();
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.isDetailExpanded('o1')).to.equal(true);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.isDetailExpanded('o1')).to.equal(false);
    await expect(grid).to.be.accessible();
  });

  it('shows its arrow in the light, dark and forced-colors themes', async () => {
    const grid = await mount({
      columns: orderColumns,
      data: orders(20),
      rowId: 'id',
      detail: fieldsDetail,
    });
    try {
      for (const scheme of ['light', 'dark'] as const) {
        await media({ colorScheme: scheme });
        grid.style.colorScheme = scheme;
        await wait(30);
        const arrow = getComputedStyle(toggle(grid, 0), '::before');
        expect(parseFloat(arrow.borderBottomWidth), scheme).to.be.at.least(1.5);
        expect(parseFloat(arrow.width), scheme).to.be.at.least(5);
        expect(
          sameColor(arrow.borderBottomColor, getComputedStyle(grid).backgroundColor),
          `${scheme}: the arrow has the color of the background`,
        ).to.equal(false);
        expect(sameColor(arrow.borderBottomColor, getComputedStyle(grid).color), scheme).to.equal(
          true,
        );
      }
      await media({ forcedColors: 'active' });
      await wait(30);
      const forced = getComputedStyle(toggle(grid, 0), '::before');
      expect(parseFloat(forced.borderBottomWidth)).to.be.at.least(1.5);
      expect(
        sameColor(forced.borderBottomColor, getComputedStyle(grid).backgroundColor),
        'forced colors: the arrow has the color of the background',
      ).to.equal(false);
    } finally {
      await media({});
    }
  });

  it('points to the inline end while closed and down while open, in both directions', async () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const grid = await mount({
        columns: orderColumns,
        data: orders(20),
        rowId: 'id',
        detail: fieldsDetail,
        group: [],
      });
      grid.dir = dir;
      await grid.whenIdle();
      const closed = dir === 'ltr' ? 90 : 270;
      expect(chevronDirection(toggle(grid, 1)), `${dir}, closed`).to.equal(closed);
      grid.setDetailExpanded('o1', true);
      await grid.whenIdle();
      expect(chevronDirection(toggle(grid, 1)), `${dir}, open`).to.equal(180);
      expect(chevronDirection(toggle(grid, 2)), `${dir}, the next row is closed`).to.equal(closed);
      grid.remove();

      // The reference: the toggle of a group row.
      const grouped = await mount({
        columns: orderColumns,
        data: orders(20),
        rowId: 'id',
        group: [{ column: 'city' }],
      });
      grouped.dir = dir;
      await grouped.whenIdle();
      const groupToggle = () =>
        row(grouped, 0)?.querySelector('[part="group-toggle"]') as HTMLElement;
      expect(chevronDirection(groupToggle()), `${dir}, closed group`).to.equal(closed);
      grouped.expandAll();
      await grouped.whenIdle();
      expect(chevronDirection(groupToggle()), `${dir}, open group`).to.equal(180);
      grouped.remove();
    }
  });
});

describe('ae-grid fixes: rows that are not loaded yet', () => {
  it('shows the row number and draws the skeleton in data cells only', async () => {
    const grid = await mount({
      columns: orderColumns,
      rowId: 'id',
      rowNumbers: true,
      rowDrag: true,
      selectionMode: 'multiple',
      checkboxSelection: true,
      detail: fieldsDetail,
      // No listener answers: every row stays a placeholder.
      remote: { rowCount: 1_000_000 },
    });
    await grid.whenIdle();
    await wait(50);
    const loading = row(grid, 3) as HTMLElement;
    expect(loading.getAttribute('aria-busy')).to.equal('true');
    const skeleton = (columnId: string) => {
      const cell = grid.getCellElement(3, columnId) as HTMLElement;
      const bar = getComputedStyle(cell, '::after');
      return bar.content !== 'none' && bar.content !== 'normal' && parseFloat(bar.height) > 0;
    };
    // The number of a row is known before its data.
    const number = grid.getCellElement(3, 'ae-grid:rownum') as HTMLElement;
    expect(number.textContent).to.equal('4');
    expect(skeleton('ae-grid:rownum'), 'a bar over the row number').to.equal(false);
    expect(skeleton('ae-grid:rowdrag'), 'a bar over the drag handle').to.equal(false);
    expect(skeleton('ae-grid:select'), 'a bar over the checkbox').to.equal(false);
    expect(skeleton('ae-grid:detail'), 'a bar in the detail column').to.equal(false);
    for (const column of orderColumns) {
      expect(skeleton(column.id), `a bar in the ${column.id} cell`).to.equal(true);
      expect((grid.getCellElement(3, column.id) as HTMLElement).textContent).to.equal('');
    }
    // Nothing to open on a row without data.
    const button = loading.querySelector<HTMLElement>('[part="detail-toggle"]');
    expect(button === null || button.hidden).to.equal(true);
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid fixes: the status bar in a narrow grid', () => {
  const overlap = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;

  it('wraps its items instead of drawing them over each other', async function () {
    this.timeout(60_000);
    const n = 1_000_000;
    const big = columnar(n, 4);
    const grid = await mount(
      {
        ...big,
        statusBar: true,
        selectionMode: 'multiple',
        selectedRowIds: [1, 2, 3],
        filters: { c1: { kind: 'number', op: 'gte', value: 0 } },
      },
      { width: 360, height: 400 },
    );
    await grid.whenIdle();
    // More cells than the bar reads: every item it can show is there.
    grid.ranges = [{ startRow: 0, endRow: grid.rowCount - 1, startColumn: 'c1', endColumn: 'c3' }];
    const bar = root(grid).querySelector('[part="status-bar"]') as HTMLElement;
    const items = () => [...bar.querySelectorAll<HTMLElement>('[part="status-item"]')];
    const start = Date.now();
    while (!items().some((el) => el.dataset.item === 'truncated')) {
      if (Date.now() - start > 30_000) throw new Error('the status bar did not show the selection');
      await wait(50);
    }
    await wait(50);
    const names = items().map((el) => el.dataset.item);
    expect(names).to.include.members(['rows', 'selected', 'count', 'sum', 'avg', 'min', 'max']);
    const boxes = items().map((el) => el.getBoundingClientRect());
    const barBox = bar.getBoundingClientRect();
    const gridBox = grid.getBoundingClientRect();
    for (let i = 0; i < boxes.length; i++) {
      // Every item is drawn whole, inside the bar.
      expect(boxes[i].width, `${names[i]} has a width`).to.be.greaterThan(10);
      expect(items()[i].scrollWidth, `${names[i]} is not cut`).to.be.at.most(
        items()[i].clientWidth || items()[i].scrollWidth,
      );
      expect(boxes[i].left, `${names[i]} starts inside the bar`).to.be.at.least(barBox.left - 0.5);
      expect(boxes[i].right, `${names[i]} ends inside the bar`).to.be.at.most(barBox.right + 0.5);
      expect(boxes[i].top, `${names[i]} is inside the bar`).to.be.at.least(barBox.top - 0.5);
      expect(boxes[i].bottom, `${names[i]} is inside the bar`).to.be.at.most(barBox.bottom + 0.5);
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlap(boxes[i], boxes[j]), `${names[i]} is drawn over ${names[j]}`).to.equal(
          false,
        );
      }
    }
    // The bar took more than one line; the grid kept its size and the rows what is left.
    expect(barBox.height).to.be.greaterThan(40);
    expect(barBox.left).to.be.at.least(gridBox.left);
    expect(barBox.right).to.be.at.most(gridBox.right);
    expect(barBox.bottom).to.be.at.most(gridBox.bottom + 0.5);
    expect(grid.offsetWidth).to.equal(360);
    expect(grid.offsetHeight).to.equal(400);
    expect(grid.scrollWidth).to.be.at.most(grid.clientWidth);
    const view = viewport(grid).getBoundingClientRect();
    expect(view.bottom).to.be.at.most(barBox.top + 0.5);
    expect(view.height).to.be.greaterThan(150);
    // The loading overlay ends where the bar begins.
    grid.loading = true;
    await grid.updateComplete;
    await wait(30);
    const overlay = root(grid).querySelector('.overlay') as HTMLElement;
    expect(overlay.getBoundingClientRect().bottom).to.be.at.most(
      bar.getBoundingClientRect().top + 0.5,
    );
    grid.loading = false;
    await grid.whenIdle();

    // Wide again: one line.
    grid.style.width = '1100px';
    await wait(100);
    await grid.whenIdle();
    const wide = bar.getBoundingClientRect();
    expect(wide.height).to.be.at.most(34);
    expect(new Set(items().map((el) => Math.round(el.getBoundingClientRect().top))).size).to.equal(
      1,
    );
  });
});

describe('ae-grid fixes: a cell range across open details', () => {
  const rangeBoxes = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')]
      .filter((el) => el.style.display !== 'none')
      .map((el) => el.getBoundingClientRect());
  const inside = (box: DOMRect, x: number, y: number) =>
    x > box.left && x < box.right && y > box.top && y < box.bottom;

  it('tints and frames the cells, not the detail panels', async () => {
    const grid = await mount(
      {
        columns: orderColumns,
        data: orders(12),
        rowId: 'id',
        editMode: 'apply',
        detail: { ...fieldsDetail, height: 90 },
      },
      { width: 700, height: 600 },
    );
    grid.setDetailExpanded('o2', true);
    grid.setDetailExpanded('o4', true);
    grid.setDetailExpanded('o5', true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 1, endRow: 5, startColumn: 'name', endColumn: 'total' }];
    await grid.whenIdle();

    const boxes = rangeBoxes(grid);
    // Every selected cell is under the range.
    for (let r = 1; r <= 5; r++) {
      for (const id of ['name', 'city', 'total']) {
        const cell = (grid.getCellElement(r, id) as HTMLElement).getBoundingClientRect();
        const [x, y] = [cell.left + cell.width / 2, cell.top + cell.height / 2];
        expect(
          boxes.some((box) => inside(box, x, y)),
          `cell ${r}/${id} is under the range`,
        ).to.equal(true);
      }
    }
    // No part of a detail panel is.
    for (const r of [2, 4, 5]) {
      const detail = (panel(grid, r) as HTMLElement).getBoundingClientRect();
      expect(detail.height).to.be.greaterThan(80);
      for (const box of boxes) {
        const shared = Math.min(box.bottom, detail.bottom) - Math.max(box.top, detail.top);
        expect(shared, `the range covers the detail of row ${r}`).to.be.at.most(1);
      }
    }
    // The pieces are the runs of rows between the details: 1-2, 3-4, 5.
    expect(boxes.length).to.equal(3);
    const cellsOf = (r: number) =>
      (grid.getCellElement(r, 'name') as HTMLElement).getBoundingClientRect();
    expect(Math.abs(boxes[0].top - cellsOf(1).top)).to.be.below(1.5);
    expect(Math.abs(boxes[0].bottom - cellsOf(2).bottom)).to.be.below(1.5);
    expect(Math.abs(boxes[1].top - cellsOf(3).top)).to.be.below(1.5);
    expect(Math.abs(boxes[1].bottom - cellsOf(4).bottom)).to.be.below(1.5);
    expect(Math.abs(boxes[2].top - cellsOf(5).top)).to.be.below(1.5);
    expect(Math.abs(boxes[2].bottom - cellsOf(5).bottom)).to.be.below(1.5);

    // Where a detail interrupts the range, the border is open on both sides of it.
    const pieceEls = [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')].filter(
      (el) => el.style.display !== 'none',
    );
    expect(pieceEls.map((el) => el.className)).to.deep.equal([
      'range cut-bottom',
      'range cut-top cut-bottom',
      'range cut-top',
    ]);

    // Closing a detail joins the pieces again; with none open there is one rectangle.
    grid.setDetailExpanded('o2', false);
    await grid.whenIdle();
    expect(rangeBoxes(grid).length).to.equal(2);
    grid.setDetailExpanded('o4', false);
    grid.setDetailExpanded('o5', false);
    await grid.whenIdle();
    expect(rangeBoxes(grid).length).to.equal(1);
    expect(Math.abs(rangeBoxes(grid)[0].bottom - cellsOf(5).bottom)).to.be.below(1.5);
  });

  it('leaves the border open where the range goes on below a detail taller than the viewport', async () => {
    const grid = await mount(
      {
        columns: orderColumns,
        data: orders(40),
        rowId: 'id',
        detail: { ...fieldsDetail, height: 900 },
      },
      { width: 700, height: 300 },
    );
    grid.setDetailExpanded('o3', true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 1, endRow: 20, startColumn: 'name', endColumn: 'total' }];
    await grid.whenIdle();
    const pieces = [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')].filter(
      (el) => el.style.display !== 'none',
    );
    // Rows 1 to 3 are in view; the rest of the range is far below the detail of row 3.
    expect(pieces.length).to.equal(1);
    const cellBox = (grid.getCellElement(3, 'name') as HTMLElement).getBoundingClientRect();
    expect(Math.abs(pieces[0].getBoundingClientRect().bottom - cellBox.bottom)).to.be.below(1.5);
    expect(cellBox.bottom).to.be.below(viewport(grid).getBoundingClientRect().bottom);
    expect(pieces[0].className).to.equal('range cut-bottom');
  });

  it('copies, cuts and exports the cells of such a range without the content of the details', async () => {
    const grid = await mount(
      {
        columns: orderColumns,
        data: orders(12),
        rowId: 'id',
        detail: { ...fieldsDetail, height: 90 },
      },
      { width: 700, height: 600 },
    );
    grid.setDetailExpanded('o2', true);
    grid.setDetailExpanded('o3', true);
    await grid.whenIdle();
    expect((panel(grid, 2) as HTMLElement).textContent).to.contain('Note of order 2');
    grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'name', endColumn: 'total' }];
    await grid.whenIdle();
    const expected = [1, 2, 3, 4]
      .map((i) => [`Name ${i}`, ['Oslo', 'Lima', 'Pune'][i % 3], String(10 + i)].join('\t'))
      .join('\n');
    for (const type of ['copy', 'cut'] as const) {
      const data = new DataTransfer();
      const event = new ClipboardEvent(type, {
        clipboardData: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      grid.focusCell(1, 'name');
      grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'name', endColumn: 'total' }];
      await grid.whenIdle();
      (root(grid).activeElement as HTMLElement).dispatchEvent(event);
      await grid.whenIdle();
      expect(data.getData('text/plain'), type).to.equal(expected);
      expect(data.getData('text/html'), type).to.not.contain('Note of order');
      expect(data.getData('text/html'), type).to.contain('Name 2');
    }
    const csv = await (await grid.exportCsv({ scope: 'range' })).text();
    expect(csv).to.not.contain('Note of order');
    expect(csv).to.contain('Name 3');
    expect(csv.trim().split(/\r?\n/).length).to.equal(5);
  });
});

describe('ae-grid fixes: the width of the scrolling area', () => {
  const headerWidth = (grid: AeGrid) =>
    [
      ...root(grid).querySelectorAll<HTMLElement>(
        '[part="header"] > .header-row [role="columnheader"]',
      ),
    ].reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
  const widest = (grid: AeGrid) =>
    Math.max(
      ...[...root(grid).querySelectorAll<HTMLElement>('[role="row"]')].map((el) => el.scrollWidth),
    );
  const settle = async (grid: AeGrid) => {
    await grid.whenIdle();
    await wait(60);
    await grid.whenIdle();
  };

  it('is that of the columns again after a pivot, with group rows and a total row', async () => {
    const grid = await mount(
      {
        columns: orderColumns.map((column) => ({ ...column, width: 200 })),
        data: orders(300).map((order, i) => ({ ...order, name: `Name ${i % 40}` })),
        rowId: 'id',
        group: [{ column: 'city' }],
        grandTotal: true,
      },
      { width: 502, height: 400 },
    );
    await settle(grid);
    expect(viewport(grid).scrollWidth).to.equal(800);
    grid.expandAll();
    await settle(grid);
    // Forty generated columns: far wider than the four columns of the data.
    grid.pivot = {
      rows: [{ column: 'city' }],
      columns: [{ column: 'name' }],
      values: [{ column: 'total', aggregate: 'sum' }],
    };
    await settle(grid);
    expect(viewport(grid).scrollWidth).to.be.greaterThan(3000);
    viewport(grid).scrollLeft = 2000;
    await settle(grid);
    grid.pivot = null as never;
    await settle(grid);
    expect(Math.round(headerWidth(grid))).to.equal(800);
    expect(widest(grid), 'no row is wider than the columns').to.be.at.most(800);
    expect(viewport(grid).scrollWidth).to.equal(800);

    // Fewer columns under group rows that were rows of data a moment ago.
    grid.collapseAll();
    grid.setColumnVisible('name', false);
    grid.setColumnVisible('total', false);
    await settle(grid);
    expect(Math.round(headerWidth(grid))).to.equal(400);
    expect(widest(grid), 'no row is wider than the viewport').to.be.at.most(500);
    expect(viewport(grid).scrollWidth).to.equal(viewport(grid).clientWidth);
  });
});

describe('ae-grid fixes: fitting the columns to the viewport', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const fitColumns = (extra: (id: string, i: number) => Partial<AeGridColumn> = () => ({})) =>
    ids.map((id, i): AeGridColumn => ({
      id,
      type: i > 2 ? 'number' : 'text',
      width: 166,
      aggregate: i > 2 ? 'sum' : undefined,
      ...extra(id, i),
    }));
  const fitData = Array.from({ length: 200 }, (_, r) =>
    Object.fromEntries(ids.map((id, i) => [id, i > 2 ? r * (i + 1) : `${id}${r % 7}`])),
  );
  const headers = (grid: AeGrid) => [
    ...root(grid).querySelectorAll<HTMLElement>(
      '[part="header"] > .header-row [role="columnheader"]',
    ),
  ];
  const settle = async (grid: AeGrid) => {
    await grid.whenIdle();
    await wait(60);
    await grid.whenIdle();
  };
  /** The columns fill the viewport exactly and nothing makes the grid scroll sideways. */
  function expectFit(grid: AeGrid, what: string): void {
    const view = viewport(grid);
    const total = headers(grid).reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    expect(Math.round(total), `${what}: the columns are as wide as the viewport`).to.equal(
      view.clientWidth,
    );
    expect(view.scrollWidth, `${what}: nothing to scroll sideways`).to.equal(view.clientWidth);
    for (const el of root(grid).querySelectorAll<HTMLElement>('[role="row"]')) {
      expect(el.scrollWidth, `${what}: a row is wider than the viewport`).to.be.at.most(
        view.clientWidth,
      );
    }
  }
  const variants: Array<[string, Record<string, unknown>, ((grid: AeGrid) => void)?]> = [
    ['a total row', { grandTotal: true }],
    ['row numbers', { rowNumbers: true }],
    ['a checkbox column', { selectionMode: 'multiple', checkboxSelection: true }],
    ['a detail column', { detail: { template: 'keyValue', fields: ['a', 'b'] } }],
    ['a drag column', { rowDrag: true }],
    [
      "all of the grid's own columns and a total row",
      {
        grandTotal: true,
        rowNumbers: true,
        rowDrag: true,
        selectionMode: 'multiple',
        checkboxSelection: true,
        detail: { template: 'keyValue', fields: ['a', 'b'] },
        statusBar: true,
      },
    ],
    [
      'columns pinned left and right',
      {
        grandTotal: true,
        columns: fitColumns((id) =>
          id === 'a' ? { pin: 'left' } : id === 'h' ? { pin: 'right' } : {},
        ),
      },
    ],
    [
      'column groups',
      {
        grandTotal: true,
        columnGroups: [
          { id: 'one', header: 'One', children: ['a', 'b', 'c'] },
          { id: 'two', header: 'Two', children: ['d', 'e'], collapsible: true },
        ],
      },
    ],
    [
      'a right-to-left grid',
      {
        grandTotal: true,
        rowNumbers: true,
        columns: fitColumns((id) => (id === 'a' ? { pin: 'left' } : {})),
      },
      (grid) => {
        grid.dir = 'rtl';
      },
    ],
  ];

  for (const [name, props, prepare] of variants) {
    it(`sizeColumnsToFit() leaves nothing to scroll sideways with ${name}`, async () => {
      const grid = await mount(
        { columns: fitColumns(), data: fitData, ...props },
        { width: 1238, height: 420 },
      );
      prepare?.(grid);
      await settle(grid);
      expect(viewport(grid).scrollWidth).to.be.greaterThan(viewport(grid).clientWidth);
      grid.sizeColumnsToFit();
      await settle(grid);
      expectFit(grid, name);
      // The fit follows the size of the grid.
      grid.style.width = '1000px';
      await settle(grid);
      expectFit(grid, `${name}, narrower`);
    });

    it(`flex columns leave nothing to scroll sideways with ${name}`, async () => {
      const base = (props.columns as AeGridColumn[] | undefined) ?? fitColumns();
      const grid = await mount(
        {
          data: fitData,
          ...props,
          columns: base.map((column) => ({ ...column, width: undefined, minWidth: 60, flex: 1 })),
        },
        { width: 1238, height: 420 },
      );
      prepare?.(grid);
      await settle(grid);
      expectFit(grid, name);
    });
  }

  it("keeps fitting when the grid's own columns, pins or hidden columns change the room", async () => {
    const grid = await mount(
      { columns: fitColumns(), data: fitData, grandTotal: true },
      { width: 1238, height: 420 },
    );
    await settle(grid);
    grid.sizeColumnsToFit();
    await settle(grid);
    expectFit(grid, 'fitted');
    const steps: Array<[string, () => void]> = [
      ['row numbers', () => (grid.rowNumbers = true)],
      [
        'a checkbox column',
        () => Object.assign(grid, { selectionMode: 'multiple', checkboxSelection: true }),
      ],
      ['a detail column', () => (grid.detail = { template: 'keyValue', fields: ['a'] })],
      ['a drag column', () => (grid.rowDrag = true)],
      ['a pinned column', () => grid.setColumnPin('c', 'right')],
      ['a hidden column', () => grid.setColumnVisible('d', false)],
      ['the column shown again', () => grid.setColumnVisible('d', true)],
      ['without row numbers', () => (grid.rowNumbers = false)],
    ];
    for (const [what, change] of steps) {
      change();
      await settle(grid);
      expectFit(grid, `after ${what}`);
    }
    // A width set by hand ends the fit.
    grid.setColumnWidth('e', 300);
    await settle(grid);
    grid.rowDrag = false;
    await settle(grid);
    expect(
      Math.round(headers(grid).find((el) => el.dataset.columnId === 'e')!.offsetWidth),
    ).to.equal(300);
  });

  it('remembers a fit asked for before the grid has rendered or has columns', async () => {
    const grid = document.createElement('ae-grid') as AeGrid;
    grid.style.cssText = 'display:block;width:1238px;height:420px';
    document.body.append(grid);
    try {
      Object.assign(grid, { columns: fitColumns(), data: fitData, grandTotal: true });
      // In the same task: nothing is rendered yet.
      grid.sizeColumnsToFit();
      await settle(grid);
      expectFit(grid, 'asked before the first render');

      // New columns end a fit; asking again in the same task fits the new ones.
      grid.columns = fitColumns()
        .slice(0, 6)
        .map((column) => ({ ...column, width: 300 }));
      grid.sizeColumnsToFit();
      await settle(grid);
      expectFit(grid, 'asked with new columns in the same task');
    } finally {
      grid.remove();
    }

    // Asked before there are columns at all.
    const late = document.createElement('ae-grid') as AeGrid;
    late.style.cssText = 'display:block;width:1238px;height:420px';
    late.autoColumns = false;
    document.body.append(late);
    try {
      late.sizeColumnsToFit();
      await settle(late);
      Object.assign(late, { columns: fitColumns(), data: fitData });
      await settle(late);
      expectFit(late, 'asked before the columns');
    } finally {
      late.remove();
    }
  });
});

describe('ae-grid fixes: one sort list for the table and the pivot', () => {
  const tripColumns: AeGridColumn[] = [
    { id: 'zone', header: 'Zone' },
    { id: 'vendor', header: 'Vendor' },
    { id: 'tripFare', header: 'Fare', type: 'number' },
    { id: 'tripTip', header: 'Tip', type: 'number' },
  ];
  const trips = Array.from({ length: 60 }, (_, i) => ({
    zone: `Zone ${i % 5}`,
    vendor: `Vendor ${i % 3}`,
    tripFare: (i * 37) % 101,
    tripTip: (i * 11) % 17,
  }));
  const tripPivot: AeGridPivot = {
    rows: [{ column: 'zone' }],
    columns: [{ column: 'vendor' }],
    values: [{ column: 'tripFare', aggregate: 'sum' }],
  };
  const settle = async (grid: AeGrid) => {
    await grid.whenIdle();
    await wait(30);
    await grid.whenIdle();
  };
  /** Run with `console.warn` recorded. */
  async function warnings(run: () => Promise<void>): Promise<string[]> {
    const seen: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      seen.push(args.map(String).join(' '));
    };
    try {
      await run();
    } finally {
      console.warn = original;
    }
    return seen;
  }
  const column = (grid: AeGrid, id: string) =>
    [...Array(grid.rowCount).keys()].map(
      (i) => (grid.getCellElement(i, id) as HTMLElement | null)?.textContent ?? '',
    );
  const sortedHeaders = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('[role="columnheader"][aria-sort]')]
      .filter((el) => el.getAttribute('aria-sort') !== 'none')
      .map((el) => `${el.dataset.columnId}:${el.getAttribute('aria-sort')}`);

  it('keeps a sort of the other side without a warning and applies it when its columns are back', async () => {
    const grid = await mount({ columns: tripColumns, data: trips }, { width: 900, height: 500 });
    const events: AeGridSortItem[][] = [];
    grid.addEventListener('ae-grid-sort', (event) =>
      events.push((event as CustomEvent<{ sort: AeGridSortItem[] }>).detail.sort),
    );
    const fareSort: AeGridSortItem = { column: 'tripFare', direction: 'desc' };
    const rowsSort: AeGridSortItem = { column: 'pivot:rows', direction: 'desc' };
    const plainOrder = () => column(grid, 'tripFare').slice(0, 8);

    const seen = await warnings(async () => {
      grid.sort = [fareSort];
      await settle(grid);
      const sortedByFare = plainOrder();
      expect(sortedByFare[0]).to.equal('100');
      expect(sortedHeaders(grid)).to.deep.equal(['tripFare:descending']);
      expect(events.length).to.equal(1);

      // To the pivot: the sort stays in the list and is not applied.
      grid.pivot = tripPivot;
      await settle(grid);
      expect(grid.sort).to.deep.equal([fareSort]);
      expect(grid.view.sort).to.deep.equal([fareSort]);
      expect(sortedHeaders(grid)).to.deep.equal([]);
      expect(column(grid, 'pivot:rows').slice(0, 2)).to.deep.equal(['Zone 0', 'Zone 1']);

      // A sort of the pivot joins it.
      grid.sort = [fareSort, rowsSort];
      await settle(grid);
      expect(column(grid, 'pivot:rows').slice(0, 2)).to.deep.equal(['Zone 4', 'Zone 3']);
      expect(sortedHeaders(grid)).to.deep.equal(['pivot:rows:descending']);
      expect(grid.sort).to.deep.equal([fareSort, rowsSort]);

      // Back to the table: the first is applied again, the pivot's waits.
      grid.pivot = null as never;
      await settle(grid);
      expect(plainOrder()).to.deep.equal(sortedByFare);
      expect(sortedHeaders(grid)).to.deep.equal(['tripFare:descending']);
      expect(grid.sort).to.deep.equal([fareSort, rowsSort]);
      expect(grid.view.sort).to.deep.equal([fareSort, rowsSort]);

      // And to the pivot again.
      grid.pivot = tripPivot;
      await settle(grid);
      expect(column(grid, 'pivot:rows').slice(0, 2)).to.deep.equal(['Zone 4', 'Zone 3']);
      grid.pivot = null as never;
      await settle(grid);
    });
    expect(seen, 'no warning for a sort of the other side').to.deep.equal([]);
    // The list changed twice (two assignments); switching sides is not a change of the sort.
    expect(events).to.deep.equal([[fareSort], [fareSort, rowsSort]]);
  });

  it('keeps the waiting entries when a header is clicked, and drops them when the sort is assigned', async () => {
    const grid = await mount(
      { columns: tripColumns, data: trips, sort: [{ column: 'tripTip', direction: 'asc' }] },
      { width: 900, height: 500 },
    );
    grid.pivot = tripPivot;
    await settle(grid);
    // A click on the header of the row labels sorts the pivot; the table's sort waits.
    (grid.getCellElement(-1, 'pivot:rows') as HTMLElement).click();
    await settle(grid);
    expect(grid.sort).to.deep.equal([
      { column: 'pivot:rows', direction: 'asc' },
      { column: 'tripTip', direction: 'asc' },
    ]);
    grid.pivot = null as never;
    await settle(grid);
    expect(sortedHeaders(grid)).to.deep.equal(['tripTip:ascending']);
    // A click in the table replaces the table's sort only.
    (grid.getCellElement(-1, 'zone') as HTMLElement).click();
    await settle(grid);
    expect(grid.sort).to.deep.equal([
      { column: 'zone', direction: 'asc' },
      { column: 'pivot:rows', direction: 'asc' },
    ]);
    grid.sort = [];
    await settle(grid);
    expect(grid.sort).to.deep.equal([]);
    grid.pivot = tripPivot;
    await settle(grid);
    expect(sortedHeaders(grid)).to.deep.equal([]);
  });

  it('carries both sides through a JSON round trip of the view, in either mode', async () => {
    const sort: AeGridSortItem[] = [
      { column: 'tripTip', direction: 'desc' },
      { column: 'pivot:rows', direction: 'desc' },
    ];
    const first = await mount({ columns: tripColumns, data: trips, sort, pivot: tripPivot });
    await settle(first);
    const pivoted = JSON.parse(JSON.stringify(first.view));
    expect(pivoted.sort).to.deep.equal(sort);
    first.pivot = null as never;
    await settle(first);
    const plain = JSON.parse(JSON.stringify(first.view));
    expect(plain.sort).to.deep.equal(sort);
    const tips = column(first, 'tripTip').slice(0, 6);

    const seen = await warnings(async () => {
      // The pivoted view on a fresh grid: the pivot is sorted; without it, the table is.
      const second = await mount({ columns: tripColumns, data: trips });
      second.view = pivoted;
      await settle(second);
      expect(column(second, 'pivot:rows').slice(0, 2)).to.deep.equal(['Zone 4', 'Zone 3']);
      expect(second.view.sort).to.deep.equal(sort);
      second.pivot = null as never;
      await settle(second);
      expect(column(second, 'tripTip').slice(0, 6)).to.deep.equal(tips);

      // The plain view on a fresh grid: the table is sorted; with a pivot, the pivot is.
      const third = await mount({ columns: tripColumns, data: trips });
      third.view = plain;
      await settle(third);
      expect(column(third, 'tripTip').slice(0, 6)).to.deep.equal(tips);
      expect(third.view.sort).to.deep.equal(sort);
      third.pivot = tripPivot;
      await settle(third);
      expect(column(third, 'pivot:rows').slice(0, 2)).to.deep.equal(['Zone 4', 'Zone 3']);
    });
    expect(seen).to.deep.equal([]);
  });

  it('warns for a sort that names a column of neither side', async () => {
    const grid = await mount({ columns: tripColumns, data: trips });
    const plain = await warnings(async () => {
      grid.sort = [{ column: 'noSuchColumnOne', direction: 'asc' }];
      await settle(grid);
    });
    expect(plain.length).to.equal(1);
    expect(plain[0]).to.contain('unknown column noSuchColumnOne');
    expect(grid.sort).to.deep.equal([]);
    grid.pivot = tripPivot;
    await settle(grid);
    const pivoted = await warnings(async () => {
      grid.sort = [
        { column: 'noSuchColumnTwo', direction: 'asc' },
        { column: 'pivot:nothing:of:the:kind', direction: 'asc' },
        { column: 'zone', direction: 'asc' },
      ];
      await settle(grid);
    });
    expect(pivoted.length).to.equal(2);
    expect(pivoted[0]).to.contain('unknown column noSuchColumnTwo');
    expect(pivoted[1]).to.contain('unknown column pivot:nothing:of:the:kind');
    expect(grid.sort).to.deep.equal([{ column: 'zone', direction: 'asc' }]);

    // Without a pivot, an id with the pivot's prefix waits; one longer than any generated id
    // names nothing.
    grid.pivot = null as never;
    await settle(grid);
    const long = await warnings(async () => {
      grid.sort = [
        { column: 'pivot:rows', direction: 'asc' },
        { column: `pivot:${'x'.repeat(20_000)}`, direction: 'asc' },
      ];
      await settle(grid);
    });
    expect(long.length).to.equal(1);
    expect(long[0]).to.contain('unknown column pivot:xxx');
    expect(grid.sort).to.deep.equal([{ column: 'pivot:rows', direction: 'asc' }]);
  });

  it('announces a sort when the order of the rows on display changes, not for an entry that waits', async () => {
    const grid = await mount({ columns: tripColumns, data: trips });
    const live = () =>
      (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent ?? '';
    grid.sort = [{ column: 'zone', direction: 'asc' }];
    await settle(grid);
    expect(live()).to.contain('Zone');
    // An entry for the pivot joins the list: the rows on display are ordered as before.
    grid.sort = [
      { column: 'zone', direction: 'asc' },
      { column: 'pivot:rows', direction: 'desc' },
    ];
    await settle(grid);
    expect(live()).to.not.contain('cleared');
    expect(live()).to.contain('Zone');
  });
});

describe('ae-grid: a conditional rule that compares with another column of the row', () => {
  const fareColumns = (rules: unknown): AeGridColumn[] => [
    { id: 'trip', header: 'Trip' },
    { id: 'fare', header: 'Fare', type: 'number', editable: true },
    { id: 'tip', header: 'Tip', type: 'number', conditional: rules as never },
  ];
  const fares = [
    { trip: 'a', fare: 10, tip: 2 }, // exactly 20 %
    { trip: 'b', fare: 10, tip: 1.9 },
    { trip: 'c', fare: 50, tip: 30 },
    { trip: 'd', fare: null, tip: 5 }, // nothing to compare with
    { trip: 'e', fare: 0, tip: 0 },
    { trip: 'f', fare: 40, tip: null },
    { trip: 'g', fare: 20, tip: 1 }, // 5 %
  ];
  const tones = (grid: AeGrid, id = 'tip') =>
    fares.map((_, i) => (grid.getCellElement(i, id) as HTMLElement).getAttribute('data-tone'));

  it('tones a tip of at least a fifth of the fare, and follows edits of the fare', async () => {
    const grid = await mount({
      columns: fareColumns([
        { when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' },
        {
          when: { op: 'between', value: 0, valueTo: 0.06 },
          of: 'fare',
          tone: 'negative',
          bold: true,
        },
      ]),
      data: fares.map((entry) => ({ ...entry })),
      rowId: 'trip',
      editMode: 'apply',
    });
    await grid.whenIdle();
    // 0 is at least 0.2 x 0; a row without a fare, or without a tip, matches nothing.
    expect(tones(grid)).to.deep.equal([
      'positive',
      null,
      'positive',
      null,
      'positive',
      null,
      'negative',
    ]);
    expect((grid.getCellElement(6, 'tip') as HTMLElement).hasAttribute('data-bold')).to.equal(true);
    // The fare of the second row drops: 1.9 is now more than a fifth of it.
    grid.applyEdits([{ rowId: 'b', columnId: 'fare', value: 9 }]);
    await grid.whenIdle();
    expect(tones(grid)[1]).to.equal('positive');
    grid.applyEdits([{ rowId: 'a', columnId: 'fare', value: 1000 }]);
    await grid.whenIdle();
    expect(tones(grid)[0]).to.equal('negative');
    // A hidden column is still a column of the row.
    grid.setColumnVisible('fare', false);
    await grid.whenIdle();
    expect(tones(grid)[2]).to.equal('positive');
    await expect(grid).to.be.accessible();
  });

  it('refuses a rule it cannot compare, with a warning, and keeps the others', async () => {
    const seen: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      seen.push(args.map(String).join(' '));
    };
    try {
      const grid = await mount({
        columns: fareColumns([
          // Each of these would match every row if its "of" were only ignored.
          { when: { op: 'gte', value: 0 }, of: 7, tone: 'info' },
          { when: { op: 'gte', value: 0 }, of: 'x'.repeat(201), tone: 'info' },
          { when: { op: 'notBlank' }, of: 'fare', tone: 'info' },
          { when: { kind: 'set', values: [2, 1.9, 30, 5, 0, 1] }, of: 'fare', tone: 'info' },
          { when: { op: 'gt', value: 0.5 }, of: 'noSuchFareColumn', tone: 'warning' },
          { when: { op: 'gt', value: 0.5 }, of: 'fare', tone: 'warning' },
        ]),
        data: fares.map((entry) => ({ ...entry })),
        rowId: 'trip',
      });
      await grid.whenIdle();
      // The rule on a column that does not exist matches nothing; the next one decides.
      expect(tones(grid)).to.deep.equal([null, null, 'warning', null, null, null, null]);
      expect(seen.filter((text) => text.includes('.of')).length).to.equal(5);
      expect(seen.some((text) => text.includes('noSuchFareColumn'))).to.equal(true);
    } finally {
      console.warn = original;
    }
  });

  it('matches nothing in rows of a server-side result that are not loaded', async () => {
    const grid = await mount({
      columns: fareColumns([{ when: { op: 'lte', value: 1 }, of: 'fare', tone: 'muted' }]),
      rowId: 'trip',
      remote: { rowCount: 50 },
    });
    await grid.whenIdle();
    await wait(30);
    expect((grid.getCellElement(2, 'tip') as HTMLElement).getAttribute('data-tone')).to.equal(null);
  });
});
