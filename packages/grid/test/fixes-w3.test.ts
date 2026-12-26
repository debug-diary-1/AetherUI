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
});
