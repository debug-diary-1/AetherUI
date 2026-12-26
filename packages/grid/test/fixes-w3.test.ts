import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, root, scrollTo } from './helpers';

const settle = async (grid: AeGrid) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await grid.whenIdle();
};

interface Order {
  id: string;
  name: string;
  status: string;
  qty: number;
  price: number;
}

const makeOrders = (count: number): Order[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `o${i}`,
    name: `Order ${i}`,
    status: ['open', 'held', 'done'][i % 3],
    qty: (i % 7) + 1,
    price: 10 + (i % 5),
  }));

const orderColumns = [
  { id: 'name', width: 140 },
  { id: 'status', width: 110 },
  { id: 'qty', type: 'number' as const, width: 90, aggregate: 'sum' as const },
  { id: 'price', type: 'number' as const, width: 90, aggregate: 'sum' as const },
];

/** Rows of the view that are not data rows: group rows and the total row. */
const otherRows = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[role="row"].group-row, [role="row"].total-row'),
];

const labelOf = (el: Element) => el.querySelector('.menu-label')?.textContent ?? '';
/** The entries of the open cell context menu: label → disabled. */
function menuState(grid: AeGrid): Record<string, boolean> {
  const menu = root(grid).querySelector<HTMLElement>('[part~="context-menu"]');
  const state: Record<string, boolean> = {};
  if (!menu) return state;
  for (const el of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
    if (el.closest('[role="menu"]') === menu) {
      state[labelOf(el)] = el.getAttribute('aria-disabled') === 'true';
    }
  }
  return state;
}

describe('fixes: third wave, second batch', () => {
  describe('row ids on rows that are not data rows', () => {
    it('gives the grand total row no row id when its element showed a data row before', async () => {
      const grid = await mount({
        columns: orderColumns,
        data: makeOrders(30),
        rowId: 'id',
        grandTotal: true,
      });
      // Seven rows match: the total row is now where the eighth data row was.
      grid.filters = { qty: { kind: 'number', op: 'equals', value: 3 } };
      await settle(grid);
      const totals = otherRows(grid).filter((el) => el.classList.contains('total-row'));
      expect(totals.length).to.equal(1);
      expect(totals[0].hasAttribute('data-row-id')).to.equal(false);
      // The data rows keep theirs.
      const first = root(grid).querySelector<HTMLElement>('[part="body"] [role="row"]');
      expect(first?.getAttribute('data-row-id')).to.match(/^o\d+$/);
    });

    it('gives group rows no row id after their elements were recycled from data rows', async () => {
      const grid = await mount(
        {
          columns: orderColumns,
          data: makeOrders(120),
          rowId: 'id',
          group: [{ column: 'status' }],
          grandTotal: true,
        },
        { width: 520, height: 300 },
      );
      grid.expandAll();
      await settle(grid);
      // A long sweep: every element is used for data rows and for group rows in turn.
      let groupRows = 0;
      for (const top of [400, 1200, 2400, 900, 1500, 0, 1400, 2800]) {
        await scrollTo(grid, top);
        groupRows += otherRows(grid).filter((el) => el.classList.contains('group-row')).length;
        const stale = otherRows(grid).filter((el) => el.hasAttribute('data-row-id'));
        expect(stale.map((el) => el.getAttribute('data-row-id'))).to.deep.equal([]);
      }
      expect(groupRows).to.be.greaterThan(3);
    });
  });

  describe('context menu on cells that cannot be changed', () => {
    const editableOrders = () => makeOrders(12).map((order, i) => ({ ...order, locked: i === 2 }));
    const editableColumns = [
      { id: 'name', width: 140, editable: true },
      // Not editable.
      { id: 'status', width: 110 },
      { id: 'qty', type: 'number' as const, width: 90, editable: true },
      { id: 'price', type: 'number' as const, width: 90, editable: true },
      { id: 'total', type: 'number' as const, width: 90, formula: '[qty] * [price]' },
    ];
    const mountEditable = () =>
      mount({
        columns: editableColumns,
        data: editableOrders(),
        rowId: 'id',
        editMode: 'apply',
        readOnlyField: 'locked',
        fillHandle: true,
        cellSelection: 'range',
      });
    const one = (row: number, column: string) => [
      { startRow: row, endRow: row, startColumn: column, endColumn: column },
    ];
    const open = async (grid: AeGrid, row: number, column: string) => {
      grid.closeContextMenu();
      expect(grid.openContextMenu(row, column)).to.equal(true);
      await settle(grid);
      return menuState(grid);
    };

    it('disables Cut, Clear and Fill for a one-cell range on a read-only cell', async () => {
      const grid = await mountEditable();
      // A column that is not editable, a calculated column, and an editable column in a
      // read-only row.
      for (const [row, column] of [
        [1, 'status'],
        [1, 'total'],
        [2, 'name'],
      ] as const) {
        grid.ranges = one(row, column);
        const state = await open(grid, row, column);
        expect(state.Copy, `copy ${column}`).to.equal(false);
        expect(state.Cut, `cut ${column}`).to.equal(true);
        expect(state['Clear cells'], `clear ${column}`).to.equal(true);
        expect(state['Fill down'], `fill down ${column}`).to.equal(true);
        expect(state['Fill right'], `fill right ${column}`).to.equal(true);
      }
      grid.closeContextMenu();
    });

    it('keeps them enabled when a cell of the selection can be changed', async () => {
      const grid = await mountEditable();
      grid.ranges = one(1, 'name');
      let state = await open(grid, 1, 'name');
      expect([state.Copy, state.Cut, state['Clear cells'], state['Fill down']]).to.deep.equal([
        false,
        false,
        false,
        false,
      ]);
      // The read-only row and the next one: the second row can be changed.
      grid.ranges = [{ startRow: 2, endRow: 3, startColumn: 'name', endColumn: 'status' }];
      state = await open(grid, 2, 'name');
      expect([state.Cut, state['Clear cells'], state['Fill down']]).to.deep.equal([
        false,
        false,
        false,
      ]);
      // Two ranges, neither with a cell that can be changed.
      grid.ranges = [
        { startRow: 0, endRow: 5, startColumn: 'status', endColumn: 'status' },
        { startRow: 2, endRow: 2, startColumn: 'name', endColumn: 'total' },
      ];
      state = await open(grid, 2, 'name');
      expect([state.Copy, state.Cut, state['Clear cells'], state['Fill down']]).to.deep.equal([
        false,
        true,
        true,
        true,
      ]);
      grid.closeContextMenu();
    });
  });

  describe('pinned row objects and calculated columns', () => {
    it('shows the value a pinned row object carries for a calculated column', async () => {
      const grid = await mount({
        columns: [
          { id: 'name', width: 140 },
          { id: 'qty', type: 'number', width: 90 },
          { id: 'price', type: 'number', width: 90 },
          {
            id: 'total',
            type: 'number',
            width: 120,
            formula: '[qty] * [price]',
            format: { kind: 'currency', currency: 'USD' },
          },
          { id: 'band', type: 'text', width: 90, formula: 'IF([qty] > 3, "high", "low")' },
        ],
        data: makeOrders(8),
        rowId: 'id',
        pinnedRows: {
          top: [{ name: 'Target', qty: 3, price: 5, total: 99, band: 'goal' }, 'o4'],
          bottom: [{ name: 'No total', qty: 1 }],
        },
      } as never);
      const pinned = (edge: 'top' | 'bottom', index: number) =>
        ['name', 'qty', 'price', 'total', 'band'].map(
          (id) => grid.getPinnedCellElement(edge, index, id)?.textContent ?? null,
        );
      // The object's own values, formatted like the column; nothing is calculated for it.
      expect(pinned('top', 0)).to.deep.equal(['Target', '3', '5', '$99.00', 'goal']);
      // A row pinned by id shows what is calculated for the row: 5 × 14.
      expect(pinned('top', 1)).to.deep.equal(['Order 4', '5', '14', '$70.00', 'high']);
      // Without a value for the calculated column the cell is empty.
      expect(pinned('bottom', 0)).to.deep.equal(['No total', '1', '', '', '']);
    });
  });

  describe('filter row and pivot', () => {
    it('shows no filter band under the headers of a pivot, and brings it back after', async () => {
      const grid = await mount({
        columns: orderColumns,
        data: makeOrders(30),
        rowId: 'id',
        filterRow: true,
      });
      const header = () => root(grid).querySelector('[part="header"]') as HTMLElement;
      const band = () => ({
        cells: root(grid).querySelectorAll('[part~="filter-cell"]').length,
        controls: header().querySelectorAll('input, select, button.filter-summary').length,
        // The height of the row of column headers: one header height, plus the filter row.
        height: Math.round(
          (
            [...header().querySelectorAll('.header-row')].pop() as HTMLElement
          ).getBoundingClientRect().height,
        ),
      });
      const table = band();
      expect(table.cells).to.equal(4);
      expect(table.controls).to.be.at.least(4);
      expect(table.height).to.be.greaterThan(grid.headerHeight);

      grid.pivot = {
        rows: ['status'],
        columns: ['name'],
        values: [{ column: 'qty', aggregate: 'sum' }],
      } as never;
      await settle(grid);
      const pivot = band();
      expect(pivot.cells).to.equal(0);
      expect(pivot.controls).to.equal(0);
      expect(pivot.height).to.equal(grid.headerHeight);
      // The first row starts right under the headers.
      const firstRow = root(grid).querySelector('[part="body"] [role="row"]') as HTMLElement;
      expect(
        Math.abs(firstRow.getBoundingClientRect().top - header().getBoundingClientRect().bottom),
      ).to.be.below(1.5);
      expect(grid.filterRow).to.equal(true);

      grid.pivot = null;
      await settle(grid);
      expect(band()).to.deep.equal(table);
      // And it works: typing into the control of a column filters it.
      const input = header().querySelector<HTMLInputElement>(
        '[data-column-id="name"] [part~="filter-cell"] input',
      ) as HTMLInputElement;
      input.value = 'Order 2';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }),
      );
      await settle(grid);
      expect(grid.filters).to.deep.equal({
        name: { kind: 'text', op: 'contains', value: 'Order 2' },
      });
      expect(grid.rowCount).to.equal(11);
    });
  });

  describe('group and total rows with pinned columns', () => {
    const wide = Array.from({ length: 40 }, (_, i) => ({
      id: `w${i}`,
      name: `Order ${i}`,
      status: ['open', 'closed'][i % 2],
      a: i * 1000 + 1,
      b: i * 2000 + 2,
      c: i * 3000 + 3,
      d: i * 4000 + 4,
      e: i,
    }));
    const sum = { type: 'number' as const, width: 120, aggregate: 'sum' as const };
    const wideColumns = (pinnedAggregate: boolean) => [
      { id: 'name', width: 140, pin: 'left' as const },
      { id: 'status', width: 110 },
      { id: 'a', ...sum },
      { id: 'b', ...sum },
      { id: 'c', ...sum },
      { id: 'd', ...sum },
      pinnedAggregate
        ? { id: 'e', ...sum, width: 110, pin: 'right' as const }
        : { id: 'e', type: 'number' as const, width: 110, pin: 'right' as const },
    ];

    /**
     * Sweep the grid sideways. At every stop, in the first group row and in the total row, the
     * points inside the panes of the pinned columns must not show an aggregate of a column that
     * scrolls. Returns what was found in the wrong pane, and how often a scrolling aggregate
     * was seen between the panes (so the check is known to look at something).
     */
    async function sweep(grid: AeGrid, rtl: boolean) {
      const shadow = root(grid);
      const view = shadow.querySelector('[part="viewport"]') as HTMLElement;
      const wrong: string[] = [];
      let between = 0;
      for (const left of [0, 60, 150, 260, 320]) {
        await scrollTo(grid, 0, rtl ? -left : left);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const start = (grid.getCellElement(-1, 'name') as HTMLElement).getBoundingClientRect();
        const end = (grid.getCellElement(-1, 'e') as HTMLElement).getBoundingClientRect();
        for (const selector of ['.group-row', '.total-row']) {
          const box = (shadow.querySelector(selector) as HTMLElement).getBoundingClientRect();
          const y = box.top + box.height / 2;
          const at = (x: number) => {
            const el = shadow.elementFromPoint(x, y);
            return el?.closest('.group-value')?.getAttribute('data-column-id') ?? null;
          };
          for (const pane of [start, end]) {
            for (let x = pane.left + 4; x < pane.right - 2; x += 12) {
              const id = at(x);
              if (id !== null && id !== 'e' && id !== 'name') {
                wrong.push(`${selector} at scroll ${left}: ${id} in the pane of a pinned column`);
              }
            }
          }
          const from = Math.min(start.right, end.right);
          const to = Math.max(start.left, end.left);
          for (let x = from + 6; x < to - 6; x += 12) if (at(x) !== null) between++;
        }
      }
      return { wrong, between };
    }

    for (const dir of ['ltr', 'rtl'] as const) {
      for (const pinnedAggregate of [false, true]) {
        const what = pinnedAggregate ? 'with' : 'without';
        it(`keeps scrolling aggregates out of the pinned panes (${dir}, pinned column ${what} an aggregate)`, async () => {
          const grid = await mount(
            {
              columns: wideColumns(pinnedAggregate),
              data: wide,
              rowId: 'id',
              group: [{ column: 'status' }],
              grandTotal: true,
            },
            { width: 520, height: 300 },
          );
          grid.setAttribute('dir', dir);
          await settle(grid);
          const { wrong, between } = await sweep(grid, dir === 'rtl');
          expect(wrong).to.deep.equal([]);
          expect(between).to.be.greaterThan(20);
          if (pinnedAggregate) {
            // The aggregate of the pinned column is in its pane, under its header.
            const value = root(grid).querySelector(
              '.total-row .group-value[data-column-id="e"]',
            ) as HTMLElement;
            const header = (grid.getCellElement(-1, 'e') as HTMLElement).getBoundingClientRect();
            const box = value.getBoundingClientRect();
            expect(Math.abs(box.left - header.left)).to.be.below(1.5);
            expect(Math.abs(box.right - header.right)).to.be.below(1.5);
            expect(value.textContent).to.contain('780');
          }
        });
      }
    }
  });

  describe('status bar in a narrow grid', () => {
    const big = Array.from({ length: 5000 }, (_, i) => ({
      id: `b${i}`,
      name: `Order ${i}`,
      status: ['open', 'closed'][i % 2],
      qty: i * 1234.5678,
      price: 10 + i,
    }));
    const bigColumns = [
      { id: 'name', width: 160 },
      { id: 'status', width: 120 },
      { id: 'qty', type: 'number' as const, width: 120 },
      { id: 'price', type: 'number' as const, width: 120 },
    ];
    const bar = (grid: AeGrid) => root(grid).querySelector('[part~="status-bar"]') as HTMLElement;
    const items = (grid: AeGrid) => [...bar(grid).querySelectorAll<HTMLElement>('.status-item')];
    const clipped = (el: Element) => el.scrollWidth > el.clientWidth + 1;
    /** The items whose text is cut (the item itself, or its label or value), as `item: text`. */
    const cut = (grid: AeGrid) =>
      items(grid)
        .filter((el) => clipped(el) || [...el.children].some(clipped))
        .map((el) => `${el.getAttribute('data-item')}: ${el.textContent}`);
    /** Wait until the numbers of the selection are in the bar and it has been laid out. */
    const filled = async (grid: AeGrid, count: number) => {
      for (let i = 0; i < 100 && items(grid).length < count; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await settle(grid);
      // Two frames: the bar's new height reaches what is laid out above it after the first.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    };

    it('shows every item whole at 390 px with the side bar open', async () => {
      const grid = await mount(
        {
          columns: bigColumns,
          data: big,
          rowId: 'id',
          statusBar: true,
          sideBar: { open: 'columns' },
          selectionMode: 'multiple',
          cellSelection: 'range',
        } as never,
        { width: 390, height: 520 },
      );
      grid.filters = { status: { kind: 'text', op: 'contains', value: 'open' } };
      await settle(grid);
      grid.ranges = [{ startRow: 0, endRow: 400, startColumn: 'qty', endColumn: 'price' }];
      await filled(grid, 7);
      const shown = items(grid);
      expect(shown.map((el) => el.getAttribute('data-item'))).to.deep.equal([
        'rows',
        'filtered',
        'selected',
        'count',
        'sum',
        'avg',
        'min',
        'max',
      ]);
      // Nothing is cut, so nothing needs a tooltip.
      expect(cut(grid)).to.deep.equal([]);
      expect(shown.filter((el) => el.hasAttribute('title')).length).to.equal(0);
      const box = bar(grid).getBoundingClientRect();
      const outer = grid.getBoundingClientRect();
      // The bar runs across the whole grid, under the side bar too (whose width is a share of
      // the grid at this size), so the items share lines.
      expect(box.width).to.be.greaterThan(outer.width - 4);
      expect(box.height).to.be.lessThan(100);
      // No horizontal overflow, in the bar or of the bar.
      expect(bar(grid).scrollWidth).to.be.at.most(bar(grid).clientWidth);
      expect(box.left).to.be.at.least(outer.left - 0.5);
      expect(box.right).to.be.at.most(outer.right + 0.5);
      // Every item lies inside the bar: none is hidden below its lower edge either.
      expect(bar(grid).scrollHeight).to.be.at.most(bar(grid).clientHeight);
      for (const el of shown) {
        const r = el.getBoundingClientRect();
        const name = el.getAttribute('data-item');
        expect(r.left, `${name} left`).to.be.at.least(box.left - 0.5);
        expect(r.right, `${name} right`).to.be.at.most(box.right + 0.5);
        expect(r.top, `${name} top`).to.be.at.least(box.top - 0.5);
        expect(r.bottom, `${name} bottom`).to.be.at.most(box.bottom + 0.5);
      }
      // The side bar and the rows end where the bar starts.
      const side = (
        root(grid).querySelector('[part~="side-bar"]') as HTMLElement
      ).getBoundingClientRect();
      const view = (
        root(grid).querySelector('[part="viewport"]') as HTMLElement
      ).getBoundingClientRect();
      expect(side.bottom).to.be.at.most(box.top + 0.5);
      expect(view.bottom).to.be.at.most(box.top + 0.5);
      expect(side.height).to.be.greaterThan(300);
      // A grid that grows keeps the bar across its whole width.
      grid.style.width = '640px';
      await filled(grid, 7);
      const wide = grid.getBoundingClientRect();
      expect(wide.width).to.equal(640);
      expect(bar(grid).getBoundingClientRect().width).to.be.greaterThan(wide.width - 4);
      expect(bar(grid).getBoundingClientRect().right).to.be.at.most(wide.right + 0.5);
    });

    it('breaks an item between label and value, and gives a cut item a tooltip', async () => {
      const grid = await mount(
        {
          columns: bigColumns,
          data: big,
          rowId: 'id',
          statusBar: true,
          selectionMode: 'multiple',
          cellSelection: 'range',
        },
        { width: 96, height: 600 },
      );
      grid.ranges = [{ startRow: 0, endRow: 4999, startColumn: 'qty', endColumn: 'price' }];
      await filled(grid, 7);
      expect(bar(grid).scrollWidth).to.be.at.most(bar(grid).clientWidth);
      const sum = items(grid).find((el) => el.getAttribute('data-item') === 'sum') as HTMLElement;
      const [label, value] = [...sum.children] as HTMLElement[];
      // The value is on a line of its own, under the label.
      expect(value.getBoundingClientRect().top).to.be.at.least(
        label.getBoundingClientRect().bottom - 0.5,
      );
      // What is cut can be read in full: the item's text is its tooltip.
      const cutNow = cut(grid);
      expect(cutNow.some((text) => text.startsWith('sum: '))).to.equal(true);
      for (const el of items(grid)) {
        const isCut = clipped(el) || [...el.children].some(clipped);
        expect(el.getAttribute('title'), el.getAttribute('data-item') ?? '').to.equal(
          isCut ? el.textContent : null,
        );
      }
      // Wider again: nothing is cut and the tooltips are gone.
      grid.style.width = '700px';
      await new Promise((resolve) => setTimeout(resolve, 60));
      await settle(grid);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(cut(grid)).to.deep.equal([]);
      expect(items(grid).filter((el) => el.hasAttribute('title')).length).to.equal(0);
    });
  });
});
