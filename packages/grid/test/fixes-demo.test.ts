/**
 * Bugs found by building a page on the packed grid with a million rows. Each test fails on the
 * grid as it was packed.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { mount, press, root, row } from './helpers';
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
