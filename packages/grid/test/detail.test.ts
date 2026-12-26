import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridColumn,
  AeGridDetail,
  AeGridDetailToggleEventDetail,
} from '../src/index';
import {
  cell,
  cells,
  columnar,
  focused,
  headerCells,
  mount,
  press,
  root,
  row,
  rows,
  scrollTo,
  viewport,
} from './helpers';

type Order = { no: string; item: string; qty: number; price: number };
type Customer = {
  id: string;
  name: string;
  city: string;
  total: number;
  note: string;
  orders: Order[];
};

const CITIES = ['Oslo', 'Lima', 'Pune', 'Kyiv'];

function orders(i: number, count = i % 7): Order[] {
  const out: Order[] = [];
  for (let k = 0; k < count; k++) {
    out.push({
      no: `o${i}-${k}`,
      item: `Item ${(i * 31 + k * 17) % 23}`,
      qty: ((i + k * 5) % 9) + 1,
      price: ((i * 7 + k * 13) % 400) / 4,
    });
  }
  return out;
}

function customers(count: number): Customer[] {
  const out: Customer[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `c${i}`,
      name: `Customer ${(i * 37) % count}`,
      city: CITIES[(i * 3) % CITIES.length],
      total: (i * 53) % 1000,
      note: `note <b>${i}</b>`,
      orders: orders(i),
    });
  }
  return out;
}

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 160 },
  { id: 'city', header: 'City', width: 110 },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 110,
    format: { kind: 'number', minimumFractionDigits: 2 },
  },
];

const orderColumns: AeGridColumn[] = [
  { id: 'no', header: 'Order', width: 110 },
  { id: 'item', header: 'Item', width: 140 },
  { id: 'qty', header: 'Qty', type: 'number', width: 80 },
  { id: 'price', header: 'Price', type: 'number', width: 100 },
];

const nestedDetail: AeGridDetail = { field: 'orders', columns: orderColumns, rowId: 'no' };

const toggle = (grid: AeGrid, index: number) =>
  row(grid, index)?.querySelector<HTMLElement>('[part="detail-toggle"]') ?? null;
const region = (grid: AeGrid, index: number) =>
  row(grid, index)?.querySelector<HTMLElement>('[part="detail"]') ?? null;
const nestedOf = (grid: AeGrid, id: string) => grid.getDetailElement(id) as AeGrid | null;

/** Text of the rendered rows of a nested grid, one array per row, without its own toggle column. */
function nestedTexts(nested: AeGrid): string[][] {
  return rows(nested).map((el) => cells(el).map((entry) => entry.textContent ?? ''));
}

const orderTexts = (list: Order[]) =>
  list.map((order) => [order.no, order.item, String(order.qty), String(order.price)]);

async function open(grid: AeGrid, id: string): Promise<AeGrid> {
  grid.setDetailExpanded(id, true);
  await grid.whenIdle();
  const nested = nestedOf(grid, id) as AeGrid;
  await nested.whenIdle();
  return nested;
}

const top = (el: Element | null) => (el as HTMLElement).getBoundingClientRect().top;

describe('ae-grid master/detail', () => {
  describe('the toggle and the detail', () => {
    it('adds a column of toggles and opens a nested grid under a row', async () => {
      const data = customers(200);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      expect(grid.detail).to.deep.equal({ ...nestedDetail, maxHeight: 320 });
      // One more column, first, with a name but no text.
      expect(grid.getAttribute('aria-colcount')).to.equal('5');
      expect(headerCells(grid)[0].textContent).to.equal('Details');
      expect(headerCells(grid)[0].getBoundingClientRect().width).to.equal(40);
      const button = toggle(grid, 3) as HTMLElement;
      expect(button.getAttribute('role')).to.equal('button');
      expect(button.getAttribute('aria-expanded')).to.equal('false');
      expect(button.getAttribute('aria-label')).to.equal('Details');
      expect(button.parentElement?.getAttribute('role')).to.equal('gridcell');
      expect(region(grid, 3)).to.equal(null);
      expect(grid.isDetailExpanded('c3')).to.equal(false);

      const events: AeGridDetailToggleEventDetail[] = [];
      grid.addEventListener('ae-grid-detail-toggle', (event) =>
        events.push((event as CustomEvent<AeGridDetailToggleEventDetail>).detail),
      );
      const clicks: unknown[] = [];
      grid.addEventListener('ae-grid-cell-click', (event) => clicks.push(event));
      const below = top(row(grid, 4));
      button.click();
      await grid.whenIdle();
      expect(events).to.deep.equal([{ rowId: 'c3', rowIndex: 3, expanded: true, source: 'user' }]);
      expect(clicks.length).to.equal(0);
      expect(grid.isDetailExpanded('c3')).to.equal(true);
      expect(button.getAttribute('aria-expanded')).to.equal('true');
      const detail = region(grid, 3) as HTMLElement;
      expect(detail.getAttribute('role')).to.equal('group');
      expect(detail.getAttribute('aria-label')).to.equal('Details');
      expect(button.getAttribute('aria-controls')).to.equal(detail.id);
      // The detail is content of the toggle's cell: nothing was added to the rows of the grid.
      expect(detail.parentElement).to.equal(button.parentElement);
      expect(grid.rowCount).to.equal(200);
      expect(grid.getAttribute('aria-rowcount')).to.equal('201');
      expect(row(grid, 4)?.getAttribute('aria-rowindex')).to.equal('6');

      // A grid of its own, over the row's orders.
      const nested = nestedOf(grid, 'c3') as AeGrid;
      expect(nested.localName).to.equal('ae-grid');
      expect(nested.parentElement).to.equal(detail);
      await nested.whenIdle();
      expect(nested.data).to.equal(data[3].orders);
      expect(nested.getAttribute('role')).to.equal('grid');
      expect(nestedTexts(nested)).to.deep.equal(orderTexts(data[3].orders));

      // The row grew by the detail; the rows after it moved down by as much, and nothing else.
      const box = (row(grid, 3) as HTMLElement).getBoundingClientRect();
      const inner = detail.getBoundingClientRect();
      expect(box.height).to.equal(32 + inner.height);
      expect(inner.top).to.equal(box.top + 32);
      expect(top(row(grid, 4))).to.equal(below + inner.height);
      expect(inner.width).to.equal(viewport(grid).clientWidth);
      // The cells keep their height.
      expect((cell(grid, 3, 2) as HTMLElement).getBoundingClientRect().height).to.equal(32);

      button.click();
      await grid.whenIdle();
      expect(events[1]).to.deep.equal({
        rowId: 'c3',
        rowIndex: 3,
        expanded: false,
        source: 'user',
      });
      expect(region(grid, 3)).to.equal(null);
      expect(button.getAttribute('aria-expanded')).to.equal('false');
      expect(button.hasAttribute('aria-controls')).to.equal(false);
      expect(top(row(grid, 4))).to.equal(below);
      expect((row(grid, 3) as HTMLElement).getBoundingClientRect().height).to.equal(32);
      expect(grid.getDetailElement('c3')).to.equal(null);
    });

    it('sizes a detail from its rows up to a cap, or to a fixed height', async () => {
      const data = customers(40);
      data[9].orders = orders(9, 60);
      const grid = await mount(
        { columns, data, rowId: 'id', detail: nestedDetail },
        {
          width: 800,
          height: 900,
        },
      );
      const heightOf = async (index: number) => {
        grid.setDetailExpanded(`c${index}`, true);
        await grid.whenIdle();
        return (region(grid, index) as HTMLElement).getBoundingClientRect().height;
      };
      // Header, rows, borders and padding: 36 + n * 32 + 2 + 17.
      expect(await heightOf(1)).to.equal(36 + 32 + 2 + 17);
      expect(await heightOf(4)).to.equal(36 + 4 * 32 + 2 + 17);
      // No orders: room for the nested grid's empty state.
      expect(await heightOf(7)).to.equal(36 + 64 + 2 + 17);
      // Sixty orders: capped, and the nested grid scrolls.
      expect(await heightOf(9)).to.equal(320);
      const big = nestedOf(grid, 'c9') as AeGrid;
      await big.whenIdle();
      expect(big.rowCount).to.equal(60);
      expect(rows(big).length).to.be.lessThan(20);
      // Every row fits without scrolling in the small ones.
      const small = nestedOf(grid, 'c4') as AeGrid;
      await small.whenIdle();
      expect(small.scrollElement?.scrollHeight).to.equal(small.scrollElement?.clientHeight);

      grid.detail = { ...nestedDetail, height: 150 };
      await grid.whenIdle();
      expect((region(grid, 1) as HTMLElement).getBoundingClientRect().height).to.equal(150);
      expect((region(grid, 9) as HTMLElement).getBoundingClientRect().height).to.equal(150);
      grid.detail = { ...nestedDetail, maxHeight: 100 };
      await grid.whenIdle();
      expect((region(grid, 4) as HTMLElement).getBoundingClientRect().height).to.equal(100);
      expect((region(grid, 1) as HTMLElement).getBoundingClientRect().height).to.equal(87);
    });

    it('shows a list of fields as text with the keyValue template', async () => {
      const data = customers(30);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        detail: {
          template: 'keyValue',
          fields: ['name', { field: 'total', label: 'Sum' }, 'note', 'missing'],
        },
      });
      expect(grid.detail).to.deep.equal({
        template: 'keyValue',
        fields: ['name', { field: 'total', label: 'Sum' }, 'note', 'missing'],
        maxHeight: 320,
      });
      grid.setDetailExpanded('c2', true);
      await grid.whenIdle();
      const detail = region(grid, 2) as HTMLElement;
      const list = grid.getDetailElement('c2') as HTMLElement;
      expect(list.localName).to.equal('dl');
      expect(list.getAttribute('part')).to.equal('detail-fields');
      const labels = [...list.querySelectorAll('dt')].map((el) => el.textContent);
      const values = [...list.querySelectorAll('dd')].map((el) => el.textContent);
      // Labels: the column's header, the given label, else the field name.
      expect(labels).to.deep.equal(['Name', 'Sum', 'note', 'missing']);
      // Values as the column formats them; markup is text; a missing field is empty.
      expect(values).to.deep.equal([data[2].name, '106.00', 'note <b>2</b>', '']);
      expect(list.querySelector('b')).to.equal(null);
      expect(detail.getBoundingClientRect().height).to.equal(4 * 26 + 17);
      // Read-only text that can take focus, so it can be read and scrolled.
      expect(detail.tabIndex).to.equal(0);
      await expect(grid).to.be.accessible();
    });

    it('passes axe with details closed and open', async () => {
      const grid = await mount({
        columns,
        data: customers(60),
        rowId: 'id',
        detail: nestedDetail,
        selectionMode: 'multiple',
        checkboxSelection: true,
      });
      await expect(grid).to.be.accessible();
      await open(grid, 'c5');
      await open(grid, 'c6');
      expect(grid.getAttribute('role')).to.equal('grid');
      await expect(grid).to.be.accessible();
      // After the checkbox column, and offset by it.
      expect(headerCells(grid).map((el) => el.getAttribute('data-column-id'))).to.deep.equal([
        'ae-grid:select',
        'ae-grid:detail',
        'id',
        'name',
        'city',
        'total',
      ]);
      const detail = region(grid, 5) as HTMLElement;
      expect(detail.getBoundingClientRect().left).to.equal(
        viewport(grid).getBoundingClientRect().left,
      );
    });
  });

  describe('keyboard and focus', () => {
    it('toggles with Enter and Space on the toggle cell', async () => {
      const grid = await mount({
        columns,
        data: customers(100),
        rowId: 'id',
        detail: nestedDetail,
      });
      const events: AeGridDetailToggleEventDetail[] = [];
      grid.addEventListener('ae-grid-detail-toggle', (event) =>
        events.push((event as CustomEvent<AeGridDetailToggleEventDetail>).detail),
      );
      grid.focusCell(2, 'name');
      press(grid, 'ArrowLeft');
      press(grid, 'ArrowLeft');
      expect(focused(grid)).to.deep.equal([4, 1]);
      expect(press(grid, 'Enter')).to.equal(false);
      await grid.whenIdle();
      expect(events).to.deep.equal([{ rowId: 'c2', rowIndex: 2, expanded: true, source: 'user' }]);
      // Focus stays on the toggle cell; the next row is still one arrow away.
      expect(focused(grid)).to.deep.equal([4, 1]);
      expect(toggle(grid, 2)?.getAttribute('aria-expanded')).to.equal('true');
      press(grid, 'ArrowDown');
      expect(focused(grid)).to.deep.equal([5, 1]);
      press(grid, 'ArrowUp');
      expect(press(grid, ' ')).to.equal(false);
      await grid.whenIdle();
      expect(events[1]).to.include({ rowId: 'c2', expanded: false });
      expect(region(grid, 2)).to.equal(null);
      // On other cells Enter and Space mean what they always mean.
      press(grid, 'ArrowRight');
      expect(press(grid, 'Enter')).to.equal(true);
      expect(events.length).to.equal(2);
      // Nothing to toggle in the header.
      grid.focusCell(-1, 'id');
      press(grid, 'ArrowLeft');
      expect(focused(grid)).to.deep.equal([1, 1]);
      expect(press(grid, 'Enter')).to.equal(true);
      expect(press(grid, 'F2')).to.equal(true);
      expect(events.length).to.equal(2);
    });

    it('goes into the detail with F2 and back to the row with Escape or F6', async () => {
      const data = customers(100);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      const outerFocus: number[] = [];
      grid.addEventListener('ae-grid-cell-focus', (event) =>
        outerFocus.push((event as CustomEvent).detail.rowIndex),
      );
      grid.focusCell(5, 'id');
      press(grid, 'ArrowLeft');
      // F2 on a closed row opens it and moves into it.
      expect(press(grid, 'F2')).to.equal(false);
      await grid.whenIdle();
      const nested = nestedOf(grid, 'c5') as AeGrid;
      await nested.whenIdle();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(root(grid).activeElement).to.equal(nested);
      expect(focused(nested)).to.not.equal(null);
      // The nested grid has the keyboard: its arrows move its cell, not the outer one.
      const before = grid.activeCell;
      nested.focusCell(0, 'no');
      press(nested, 'ArrowDown');
      press(nested, 'ArrowRight');
      expect(nested.activeCell).to.include({ rowIndex: 1, columnId: 'item' });
      expect((root(nested).activeElement as HTMLElement).textContent).to.equal(
        data[5].orders[1].item,
      );
      expect(grid.activeCell).to.deep.equal(before);
      expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'ae-grid:detail' });
      expect(outerFocus.every((index) => index === 5)).to.equal(true);

      // Escape: back on the toggle cell of the row.
      expect(press(nested, 'Escape')).to.equal(false);
      expect(root(grid).activeElement).to.equal(cell(grid, 5, 1));
      expect(focused(grid)).to.deep.equal([7, 1]);
      // In again (the row is open: F2 only moves), and out with F6.
      press(grid, 'F2');
      await nested.whenIdle();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(root(grid).activeElement).to.equal(nested);
      expect(grid.isDetailExpanded('c5')).to.equal(true);
      press(nested, 'F6');
      expect(root(grid).activeElement).to.equal(cell(grid, 5, 1));

      // Escape first belongs to the nested grid when it has something to dismiss.
      press(grid, 'F2');
      await nested.whenIdle();
      await new Promise((resolve) => setTimeout(resolve, 0));
      nested.focusCell(0, 'no');
      press(nested, 'ArrowDown', { shiftKey: true });
      expect(nested.ranges.length).to.equal(1);
      press(nested, 'Escape');
      expect(nested.ranges.length).to.equal(0);
      expect(root(grid).activeElement).to.equal(nested);
      press(nested, 'Escape');
      expect(root(grid).activeElement).to.equal(cell(grid, 5, 1));

      // No trap: every tab stop inside is an ordinary one, and nothing is inert.
      expect(root(grid).querySelector('[inert]')).to.equal(null);
      expect(
        (root(nested).querySelector('[tabindex="0"]') as HTMLElement).getAttribute('role'),
      ).to.be.oneOf(['gridcell', 'columnheader']);
    });

    it('keeps the row of a focused detail rendered while the grid scrolls', async () => {
      const grid = await mount({
        columns,
        data: customers(2000),
        rowId: 'id',
        detail: nestedDetail,
      });
      const nested = await open(grid, 'c4');
      nested.focusCell(1, 'item');
      const inner = root(nested).activeElement as HTMLElement;
      expect(grid.activeCell).to.include({ rowIndex: 4, columnId: 'ae-grid:detail' });
      await scrollTo(grid, 32 * 1200);
      // Far away, and the detail with the focused cell is still there, untouched.
      expect(nestedOf(grid, 'c4')).to.equal(nested);
      expect(root(grid).activeElement).to.equal(nested);
      expect(root(nested).activeElement).to.equal(inner);
      await scrollTo(grid, 0);
      expect(root(nested).activeElement).to.equal(inner);
    });

    it('moves focus into a keyValue detail and back', async () => {
      const grid = await mount({
        columns,
        data: customers(50),
        rowId: 'id',
        detail: { template: 'keyValue', fields: ['name', 'city'] },
      });
      grid.focusCell(1, 'id');
      press(grid, 'ArrowLeft');
      press(grid, 'F2');
      await grid.whenIdle();
      const detail = region(grid, 1) as HTMLElement;
      expect(root(grid).activeElement).to.equal(detail);
      expect(grid.activeCell).to.include({ rowIndex: 1, columnId: 'ae-grid:detail' });
      // Arrow keys inside are not the grid's.
      expect(press(grid, 'ArrowDown')).to.equal(true);
      expect(grid.activeCell?.rowIndex).to.equal(1);
      press(grid, 'Escape');
      expect(root(grid).activeElement).to.equal(cell(grid, 1, 1));
    });
  });

  describe('the nested grid', () => {
    it('sorts, selects and scrolls on its own, and keeps its events to itself', async () => {
      const data = customers(100);
      data[8].orders = orders(8, 3000);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
        detail: nestedDetail,
      });
      const heard: string[] = [];
      for (const name of [
        'ae-grid-sort',
        'ae-grid-render',
        'ae-grid-cell-click',
        'ae-grid-cell-focus',
        'ae-grid-select',
        'ae-grid-view-change',
        'ae-grid-range-change',
      ]) {
        grid.addEventListener(name, () => heard.push(name));
      }
      const nested = await open(grid, 'c8');
      heard.length = 0;
      const inside: string[] = [];
      nested.addEventListener('ae-grid-sort', () => inside.push('sort'));
      // Three thousand orders in a detail: windowed like any grid.
      expect(nested.rowCount).to.equal(3000);
      expect(rows(nested).length).to.be.lessThan(20);
      headerCells(nested)[2].click();
      await nested.whenIdle();
      const sorted = [...data[8].orders].sort((a, b) => a.qty - b.qty);
      expect(nestedTexts(nested).slice(0, 5)).to.deep.equal(orderTexts(sorted).slice(0, 5));
      expect(inside).to.deep.equal(['sort']);
      await scrollTo(nested, 32 * 2000);
      expect(nested.getCellElement(2005, 'no')?.textContent).to.equal(sorted[2005].no);
      // A click and a drag inside are the nested grid's.
      nested
        .getCellElement(2004, 'item')
        ?.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
        );
      nested.getCellElement(2004, 'item')?.click();
      await grid.whenIdle();
      expect(grid.selectedCount).to.equal(0);
      expect(grid.ranges).to.deep.equal([]);
      expect(grid.sort).to.deep.equal([]);
      // The outer grid heard nothing of it, except that its own active cell went to the row.
      expect(heard.filter((name) => name !== 'ae-grid-cell-focus')).to.deep.equal([]);
      expect(grid.activeCell).to.include({ rowIndex: 8, columnId: 'ae-grid:detail' });
    });

    it('builds the nested grid again with its view when its row comes back', async () => {
      const data = customers(3000);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      const nested = await open(grid, 'c6');
      nested.sort = [{ column: 'price', direction: 'desc' }];
      nested.setColumnWidth('item', 222);
      await nested.whenIdle();
      await scrollTo(grid, 32 * 2000);
      // Out of the window: its elements are gone.
      expect(grid.getDetailElement('c6')).to.equal(null);
      expect(nested.isConnected).to.equal(false);
      expect(grid.isDetailExpanded('c6')).to.equal(true);
      await scrollTo(grid, 0);
      const again = nestedOf(grid, 'c6') as AeGrid;
      expect(again).to.not.equal(nested);
      await again.whenIdle();
      expect(again.sort).to.deep.equal([{ column: 'price', direction: 'desc' }]);
      expect(again.view.columnWidths?.item).to.equal(222);
      const sorted = [...data[6].orders].sort((a, b) => b.price - a.price);
      expect(nestedTexts(again)).to.deep.equal(orderTexts(sorted));
    });

    it('shows no rows for a field that is not an array', async () => {
      const data = customers(10) as unknown as Array<Record<string, unknown>>;
      data[1].orders = 'not rows';
      data[2].orders = null;
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      const one = await open(grid, 'c1');
      const two = await open(grid, 'c2');
      expect(one.rowCount).to.equal(0);
      expect(two.rowCount).to.equal(0);
      expect(root(one).querySelector('[part="empty"]')).to.not.equal(null);
    });
  });

  describe('with sort, filter and grouping', () => {
    it('keeps a detail with its row through sort and filter', async () => {
      const data = customers(300);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      await open(grid, 'c10');
      // Not rendered yet: it opens when its row is.
      expect(grid.setDetailExpanded('c250', true)).to.equal(true);
      expect(grid.getDetailElement('c250')).to.equal(null);
      grid.sort = [{ column: 'total', direction: 'desc' }];
      await grid.whenIdle();
      const sorted = [...data].sort((a, b) => b.total - a.total);
      const at = sorted.findIndex((entry) => entry.id === 'c10');
      expect(grid.indexOfRow('c10')).to.equal(at);
      grid.scrollToRow(at);
      await grid.whenIdle();
      expect(row(grid, at)?.getAttribute('data-row-id')).to.equal('c10');
      expect(toggle(grid, at)?.getAttribute('aria-expanded')).to.equal('true');
      const nested = nestedOf(grid, 'c10') as AeGrid;
      await nested.whenIdle();
      expect(nestedTexts(nested)).to.deep.equal(orderTexts(data[10].orders));
      // Its neighbours are closed.
      expect(toggle(grid, at + 1)?.getAttribute('aria-expanded')).to.equal('false');
      expect(region(grid, at + 1)).to.equal(null);

      // Filtered out: nothing is shown for it, but it is still open when it comes back.
      grid.filters = { id: { kind: 'text', op: 'equals', value: 'c250' } };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(1);
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(1);
      expect(toggle(grid, 0)?.getAttribute('aria-expanded')).to.equal('true');
      expect(grid.isDetailExpanded('c10')).to.equal(true);
      expect(grid.view.detailExpanded).to.deep.equal(['c10', 'c250']);
      grid.filters = {};
      grid.sort = [];
      await grid.whenIdle();
      grid.scrollToRow(10);
      await grid.whenIdle();
      expect(toggle(grid, 10)?.getAttribute('aria-expanded')).to.equal('true');
      expect(toggle(grid, 9)?.getAttribute('aria-expanded')).to.equal('false');
      // New data with the same ids: still the same rows.
      grid.data = customers(300);
      await grid.whenIdle();
      expect(toggle(grid, 10)?.getAttribute('aria-expanded')).to.equal('true');
      expect(region(grid, 10)).to.not.equal(null);
    });

    it('opens details of rows inside groups and leaves group rows alone', async () => {
      const data = customers(120);
      const grid = await mount({
        columns: columns.map((col) =>
          col.id === 'total' ? { ...col, aggregate: 'sum' as const } : col,
        ),
        data,
        rowId: 'id',
        group: [{ column: 'city' }],
        grandTotal: true,
        detail: nestedDetail,
      });
      expect(grid.getAttribute('role')).to.equal('treegrid');
      expect(grid.rowCount).to.equal(CITIES.length + 1);
      // Group rows and the total row have one cell and no toggle.
      expect(toggle(grid, 0)).to.equal(null);
      expect(toggle(grid, CITIES.length)).to.equal(null);
      grid.setRowExpanded(1, true);
      await grid.whenIdle();
      const group = grid.getRow(1);
      const members = data.filter(
        (entry) => entry.city === (group?.kind === 'group' ? group.group.key : ''),
      );
      expect(grid.rowCount).to.equal(CITIES.length + 1 + members.length);
      // The second member of the group.
      const id = members[1].id;
      expect(row(grid, 3)?.getAttribute('data-row-id')).to.equal(id);
      (toggle(grid, 3) as HTMLElement).click();
      await grid.whenIdle();
      const nested = nestedOf(grid, id) as AeGrid;
      await nested.whenIdle();
      expect(nestedTexts(nested)).to.deep.equal(orderTexts(members[1].orders));
      expect(grid.rowCount).to.equal(CITIES.length + 1 + members.length);
      // Group rows keep their places and their treegrid attributes.
      expect(row(grid, 1)?.getAttribute('aria-expanded')).to.equal('true');
      expect(row(grid, 1)?.getAttribute('aria-level')).to.equal('1');
      expect(row(grid, 3)?.getAttribute('aria-level')).to.equal('2');
      expect(row(grid, 3)?.hasAttribute('aria-expanded')).to.equal(false);
      await expect(grid).to.be.accessible();

      // Keyboard on the group row is the group's; on the row's toggle cell it is the detail's.
      grid.focusCell(1, 'name');
      press(grid, 'ArrowLeft');
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(CITIES.length + 1);
      // The row is hidden with its group, and its detail with it.
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(0);
      expect(grid.isDetailExpanded(id)).to.equal(true);
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      expect(region(grid, 3)).to.not.equal(null);
      expect((row(grid, 3) as HTMLElement).getBoundingClientRect().height).to.be.greaterThan(32);
      expect(top(row(grid, 4))).to.equal(
        (row(grid, 3) as HTMLElement).getBoundingClientRect().bottom,
      );
    });

    it('works on tree rows', async () => {
      const data = customers(30).map((entry, i) => ({
        ...entry,
        parent: i === 0 ? null : `c${Math.floor((i - 1) / 3)}`,
      }));
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        tree: { parentField: 'parent' },
        detail: { template: 'keyValue', fields: ['city'] },
      });
      grid.expandAll();
      await grid.whenIdle();
      expect(grid.getAttribute('role')).to.equal('treegrid');
      grid.setDetailExpanded('c1', true);
      await grid.whenIdle();
      const at = grid.indexOfRow('c1');
      expect(region(grid, at)?.textContent).to.contain(data[1].city);
      // The tree's own toggle still works on the tree cell.
      grid.focusCell(at, 'id');
      press(grid, 'ArrowLeft');
      await grid.whenIdle();
      expect(grid.getRow(at)?.kind === undefined && grid.getRow(at)?.tree?.expanded).to.equal(
        false,
      );
      expect(region(grid, at)).to.not.equal(null);
    });
  });

  describe('with selection, ranges, clipboard, export and editing', () => {
    it('leaves details out of selection, ranges, copies and exports', async () => {
      const data = customers(50);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
        detail: nestedDetail,
      });
      await open(grid, 'c1');
      await open(grid, 'c3');
      grid.selectAll();
      expect(grid.selectedCount).to.equal(50);
      expect(grid.getRowIds().length).to.equal(50);
      const csv = await (await grid.exportCsv()).text();
      const lines = csv.trim().split(/\r?\n/);
      expect(lines.length).to.equal(51);
      expect(lines[0]).to.equal('ID,Name,City,Total');
      expect(lines[2]).to.equal(`c1,${data[1].name},${data[1].city},${data[1].total}`);
      // A range across rows with open details holds their cells and nothing of the details.
      grid.ranges = [{ startRow: 0, endRow: 4, startColumn: 'id', endColumn: 'name' }];
      const copied = await grid.copy();
      expect(copied.text.split('\n')).to.deep.equal(
        data.slice(0, 5).map((entry) => `${entry.id}\t${entry.name}`),
      );
      // Shift+Arrow from the row above an open detail reaches the next row, not the detail.
      grid.ranges = [];
      grid.focusCell(1, 'name');
      press(grid, 'ArrowDown', { shiftKey: true });
      expect(grid.ranges).to.deep.equal([
        { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'name' },
      ]);
      // The toggle column is not a column of data.
      press(grid, 'a', { ctrlKey: true });
      expect(grid.ranges[0]).to.include({ startColumn: 'id', endColumn: 'total' });
    });

    it('edits a cell of a row whose detail is open', async () => {
      const data = customers(20);
      const grid = await mount({
        columns: columns.map((col) => (col.id === 'name' ? { ...col, editable: true } : col)),
        data,
        rowId: 'id',
        editMode: 'apply',
        detail: nestedDetail,
      });
      await open(grid, 'c2');
      expect(grid.startEditing(2, 'name')).to.equal(true);
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      expect(input.getBoundingClientRect().height).to.be.lessThan(33);
      input.value = 'Renamed';
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(data[2].name).to.equal('Renamed');
      expect(grid.getCellElement(2, 'name')?.textContent).to.equal('Renamed');
      expect(region(grid, 2)).to.not.equal(null);
      // Enter moved down to the next row, past the detail.
      expect(grid.activeCell).to.include({ rowIndex: 3, columnId: 'name' });
      // The toggle cell is not editable.
      expect(grid.startEditing(2, 'ae-grid:detail')).to.equal(false);
    });

    it('follows column pins, moves and horizontal scrolling', async () => {
      const wide: AeGridColumn[] = [...columns];
      for (let i = 0; i < 12; i++)
        wide.push({ id: `x${i}`, field: 'city', header: `X${i}`, width: 150 });
      const grid = await mount({
        columns: wide,
        data: customers(40),
        rowId: 'id',
        detail: nestedDetail,
      });
      await open(grid, 'c1');
      grid.setColumnPin('city', 'left');
      grid.setColumnPin('total', 'right');
      grid.moveColumn('name', 3);
      await grid.whenIdle();
      const detail = region(grid, 1) as HTMLElement;
      const box = viewport(grid).getBoundingClientRect();
      const start = detail.getBoundingClientRect();
      expect(start.left).to.equal(box.left);
      expect(start.width).to.equal(viewport(grid).clientWidth);
      await scrollTo(grid, 0, 700);
      // Scrolled sideways: the detail stays where the viewport is.
      const after = (region(grid, 1) as HTMLElement).getBoundingClientRect();
      expect(after.left).to.equal(box.left);
      expect(after.width).to.equal(start.width);
      expect(toggle(grid, 1)?.getAttribute('aria-expanded')).to.equal('true');
      expect(grid.view.pinned).to.deep.equal({ left: ['city'], right: ['total'] });
      // The toggle column is not part of the column state.
      expect(grid.view.columnOrder).to.not.include('ae-grid:detail');
    });
  });

  describe('with server-side rows', () => {
    it('opens details of loaded rows and keeps them through eviction and reload', async () => {
      const total = 20000;
      const make = (i: number) => ({
        id: `c${i}`,
        name: `Customer ${i}`,
        city: CITIES[i % 4],
        total: i,
        orders: orders(i, (i % 3) + 1),
      });
      const grid = await mount({ columns, rowId: 'id', detail: nestedDetail });
      let requests = 0;
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const { requestId, startRow, endRow } = (event as CustomEvent).detail;
        requests++;
        setTimeout(() => {
          const out = [];
          for (let i = startRow; i < Math.min(endRow, total); i++) out.push(make(i));
          grid.provideRows(requestId, { rows: out, rowCount: total });
        }, 5);
      });
      const settle = async () => {
        for (let round = 0; round < 40; round++) {
          const seen = requests;
          await grid.whenIdle();
          await new Promise((resolve) => setTimeout(resolve, 30));
          await grid.whenIdle();
          if (seen === requests) return;
        }
      };
      grid.remote = { rowCount: total, blockSize: 50, maxBlocks: 4, debounce: 0 };
      // A row that is not loaded has no toggle to press.
      await grid.whenIdle();
      expect(row(grid, 2)?.getAttribute('aria-busy')).to.equal('true');
      expect(toggle(grid, 2)?.hidden ?? true).to.equal(true);
      await settle();
      expect(toggle(grid, 2)?.hidden).to.equal(false);
      (toggle(grid, 2) as HTMLElement).click();
      await grid.whenIdle();
      const nested = nestedOf(grid, 'c2') as AeGrid;
      await nested.whenIdle();
      expect(nestedTexts(nested)).to.deep.equal(orderTexts(make(2).orders));
      const tall = (row(grid, 2) as HTMLElement).getBoundingClientRect().height;
      expect(tall).to.equal(32 + 36 + 3 * 32 + 2 + 17);
      // Far away, the block of row 2 is dropped: the row is an ordinary row until it is back.
      for (const at of [3000, 6000, 9000, 12000, 15000]) {
        await scrollTo(grid, at * 32);
        await settle();
      }
      expect(grid.isDetailExpanded('c2')).to.equal(true);
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(0);
      expect(rows(grid).every((el) => el.getBoundingClientRect().height === 32)).to.equal(true);
      await scrollTo(grid, 0);
      await settle();
      expect(toggle(grid, 2)?.getAttribute('aria-expanded')).to.equal('true');
      expect((row(grid, 2) as HTMLElement).getBoundingClientRect().height).to.equal(tall);
      const again = nestedOf(grid, 'c2') as AeGrid;
      await again.whenIdle();
      expect(nestedTexts(again)).to.deep.equal(orderTexts(make(2).orders));
      expect(top(row(grid, 3))).to.equal(
        (row(grid, 2) as HTMLElement).getBoundingClientRect().bottom,
      );
      await expect(grid).to.be.accessible();
    });
  });

  describe('view state and API', () => {
    it('round-trips the open rows through grid.view', async () => {
      const data = customers(100);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      const changes: Array<{ reason: string; source: string }> = [];
      grid.addEventListener('ae-grid-view-change', (event) =>
        changes.push((event as CustomEvent).detail),
      );
      expect(grid.view.detailExpanded).to.equal(undefined);
      expect(grid.setDetailExpanded('c4', true)).to.equal(true);
      expect(grid.setDetailExpanded('c4', true)).to.equal(false);
      expect(grid.setDetailExpanded('c2', true)).to.equal(true);
      await grid.whenIdle();
      expect(grid.view.detailExpanded).to.deep.equal(['c4', 'c2']);
      expect(changes.map((entry) => [entry.reason, entry.source])).to.deep.equal([
        ['detail', 'api'],
      ]);
      const saved = JSON.parse(JSON.stringify(grid.view));

      const other = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      other.view = saved;
      await other.whenIdle();
      expect(other.isDetailExpanded('c2')).to.equal(true);
      expect(toggle(other, 4)?.getAttribute('aria-expanded')).to.equal('true');
      expect(toggle(other, 3)?.getAttribute('aria-expanded')).to.equal('false');
      expect(other.view).to.deep.equal(grid.view);
      // A view without the key closes everything.
      other.view = {};
      await other.whenIdle();
      expect(root(other).querySelectorAll('[part="detail"]').length).to.equal(0);
      expect(other.view.detailExpanded).to.equal(undefined);

      // The view can come before the setting and the data.
      const late = await mount({ columns });
      late.view = saved;
      late.rowId = 'id';
      late.detail = nestedDetail;
      late.data = data;
      await late.whenIdle();
      expect(toggle(late, 2)?.getAttribute('aria-expanded')).to.equal('true');
      expect(late.view.detailExpanded).to.deep.equal(['c4', 'c2']);
    });

    it('keeps working after the grid was taken out of the document and put back', async () => {
      const data = customers(40);
      const grid = await mount({ columns, data, rowId: 'id', detail: nestedDetail });
      const first = await open(grid, 'c1');
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      expect(grid.getDetailElement('c1')).to.equal(null);
      parent.appendChild(grid);
      await grid.whenIdle();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await grid.whenIdle();
      // The open detail is built again, and toggles still answer.
      const again = nestedOf(grid, 'c1') as AeGrid;
      expect(again === null).to.equal(false);
      expect(again === first).to.equal(false);
      await again.whenIdle();
      expect(nestedTexts(again)).to.deep.equal(orderTexts(data[1].orders));
      (toggle(grid, 3) as HTMLElement).click();
      await grid.whenIdle();
      expect(grid.isDetailExpanded('c3')).to.equal(true);
      expect(region(grid, 3) === null).to.equal(false);
    });

    it('ignores and bounds what is not a setting or a row id', async () => {
      const data = customers(700);
      const grid = await mount({ columns, data, rowId: 'id' });
      for (const bad of [
        'orders',
        7,
        [],
        {},
        { field: 'orders' },
        { field: 5, columns: [] },
        { template: 'html', fields: ['name'] },
        { template: 'keyValue', fields: [] },
        { template: 'keyValue', fields: [1, null, {}] },
      ]) {
        grid.detail = bad as never;
        expect(grid.detail, JSON.stringify(bad)).to.equal(null);
      }
      await grid.whenIdle();
      expect(grid.getAttribute('aria-colcount')).to.equal('4');
      // Without a setting nothing opens.
      expect(grid.setDetailExpanded('c1', true)).to.equal(false);
      grid.detail = { field: 'orders', columns: orderColumns, height: 1e9, maxHeight: -3 } as never;
      expect(grid.detail).to.deep.equal({
        field: 'orders',
        columns: orderColumns,
        height: 2000,
        maxHeight: 48,
      });
      grid.detail = nestedDetail;
      for (const bad of [null, undefined, {}, [], NaN, true]) {
        expect(grid.setDetailExpanded(bad as never, true)).to.equal(false);
        expect(grid.isDetailExpanded(bad as never)).to.equal(false);
        expect(grid.getDetailElement(bad as never)).to.equal(null);
      }
      // At most 500 rows are open; the oldest close.
      const ids = data.map((entry) => entry.id);
      grid.view = { detailExpanded: [...ids, {}, null, 'c1'] as never };
      await grid.whenIdle();
      expect(grid.view.detailExpanded?.length).to.equal(500);
      for (let i = 500; i < 520; i++) grid.setDetailExpanded(`c${i}`, true);
      await grid.whenIdle();
      expect(grid.view.detailExpanded?.length).to.equal(500);
      expect(grid.isDetailExpanded('c0')).to.equal(false);
      expect(grid.isDetailExpanded('c519')).to.equal(true);
      grid.view = { detailExpanded: 'all' as never };
      await grid.whenIdle();
      expect(grid.view.detailExpanded).to.equal(undefined);
      // Rows that do not exist are remembered, not shown.
      grid.setDetailExpanded('nobody', true);
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(0);
      expect(grid.view.detailExpanded).to.deep.equal(['nobody']);
      // Taking the setting away takes the column and the details away.
      grid.setDetailExpanded('c1', true);
      grid.detail = null;
      await grid.whenIdle();
      expect(grid.getAttribute('aria-colcount')).to.equal('4');
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(0);
      expect(root(grid).querySelectorAll('[part="detail-toggle"]').length).to.equal(0);
      expect((row(grid, 1) as HTMLElement).getBoundingClientRect().height).to.equal(32);
    });
  });

  describe('one million rows', () => {
    it('opens details near the end and in many places without disturbing scrolling', async function () {
      this.timeout(60000);
      const n = 1_000_000;
      const { data, columns: cols } = columnar(n);
      const grid = await mount({
        columns: cols,
        data,
        detail: { template: 'keyValue', fields: ['c0', 'c1', 'c2'], height: 120 },
      });
      const el = viewport(grid);
      // Scaled scrolling: the end of the scroll range is the last row.
      await scrollTo(grid, el.scrollHeight);
      expect(row(grid, n - 1)).to.not.equal(null);
      const target = n - 6;
      const before = top(row(grid, target));
      const above = top(row(grid, target - 2));
      (toggle(grid, target) as HTMLElement).click();
      await grid.whenIdle();
      // The row did not move; the rows after it moved down by the detail.
      expect(grid.isDetailExpanded(target)).to.equal(true);
      expect(Math.abs(top(row(grid, target)) - before)).to.be.at.most(1);
      expect(Math.abs(top(row(grid, target - 2)) - above)).to.be.at.most(1);
      expect((row(grid, target) as HTMLElement).getBoundingClientRect().height).to.equal(152);
      expect(region(grid, target)?.textContent).to.contain(String(target));
      expect(top(row(grid, target + 1)) - top(row(grid, target))).to.equal(152);
      // The last row is still the end of the scroll range.
      await scrollTo(grid, el.scrollHeight);
      const last = (row(grid, n - 1) as HTMLElement).getBoundingClientRect();
      expect(Math.abs(last.bottom - el.getBoundingClientRect().bottom)).to.be.at.most(2);

      // Away and back: still open, in the same place relative to its neighbours.
      await scrollTo(grid, 0);
      expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(0);
      grid.scrollToRow(target);
      await grid.whenIdle();
      expect(toggle(grid, target)?.getAttribute('aria-expanded')).to.equal('true');
      expect(top(row(grid, target + 1)) - top(row(grid, target))).to.equal(152);

      // Many open rows all over the data.
      const opened: number[] = [target];
      for (let k = 0; k < 300; k++) {
        const index = (k * 3331 + 17) % n;
        grid.setDetailExpanded(index, true);
        opened.push(index);
      }
      await grid.whenIdle();
      expect(grid.view.detailExpanded?.length).to.equal(301);
      for (const index of [opened[40], opened[200], 500_000, n - 1, 0]) {
        grid.scrollToRow(index);
        await grid.whenIdle();
        const shown = row(grid, index) as HTMLElement;
        expect(shown, `row ${index}`).to.not.equal(null);
        const box = shown.getBoundingClientRect();
        const view = el.getBoundingClientRect();
        expect(box.top).to.be.at.least(view.top + 35);
        expect(box.top + 32).to.be.at.most(view.bottom + 1);
        expect(shown.getBoundingClientRect().height).to.equal(opened.includes(index) ? 152 : 32);
        expect(grid.getCellElement(index, 'c0')?.textContent).to.equal(String(index));
        // Rows are laid end to end.
        const next = row(grid, index + 1);
        if (next) expect(Math.abs(top(next) - box.bottom)).to.be.at.most(0.5);
        expect(rows(grid).length).to.be.lessThan(40);
      }
      // Keyboard navigation crosses open rows one row at a time.
      grid.focusCell(opened[200], 'c1');
      press(grid, 'ArrowDown');
      press(grid, 'ArrowDown');
      expect(grid.activeCell?.rowIndex).to.equal(opened[200] + 2);
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(
        grid.getCellElement(opened[200] + 2, 'c1')?.textContent,
      );
      // Sorted, the details are where their rows went.
      grid.sort = [{ column: 'c0', direction: 'desc' }];
      await grid.whenIdle();
      const at = n - 1 - opened[40];
      expect(grid.indexOfRow(opened[40])).to.equal(at);
      grid.scrollToRow(at);
      await grid.whenIdle();
      expect(toggle(grid, at)?.getAttribute('aria-expanded')).to.equal('true');
      expect((row(grid, at) as HTMLElement).getBoundingClientRect().height).to.equal(152);
    });
  });
});
