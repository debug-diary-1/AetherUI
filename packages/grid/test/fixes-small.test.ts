/**
 * Small faults reported against the first release of the grid, one `describe` each. Every case
 * crosses the public interface only.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, press, root } from './helpers';

describe('ae-grid small fixes', function () {
  this.timeout(60_000);

  describe('"Filter by this value" on a yes/no column', () => {
    // What a yes/no column may hold, and what the grid reads it as.
    const HELD: Array<[unknown, 'yes' | 'no' | 'empty']> = [
      [true, 'yes'],
      [1, 'yes'],
      ['true', 'yes'],
      [false, 'no'],
      [0, 'no'],
      ['false', 'no'],
      [null, 'empty'],
      [undefined, 'empty'],
      ['', 'empty'],
      // Not a yes or a no: an empty cell to sorts, filters and groups.
      [2, 'empty'],
      ['yes', 'empty'],
    ];
    const records = () => HELD.map(([flag], id) => ({ id, flag }));
    const idsOf = (kind: 'yes' | 'no' | 'empty') =>
      HELD.map(([, reading], id) => (reading === kind ? id : -1)).filter((id) => id >= 0);

    async function filterBy(grid: AeGrid, rowIndex: number): Promise<void> {
      expect(grid.openContextMenu(rowIndex, 'flag')).to.equal(true);
      await grid.whenIdle();
      const item = [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.querySelector('.menu-label')?.textContent === 'Filter by this value',
      ) as HTMLElement;
      item.focus();
      press(grid, 'Enter');
      await grid.whenIdle();
    }
    const shownIds = (grid: AeGrid) =>
      Array.from({ length: grid.filteredRowCount }, (_, i) => grid.getRow(i)?.rowId);

    for (const shape of ['row objects', 'columns'] as const) {
      for (const [flag, reading] of HELD) {
        // A column of an array holds every value; `undefined` is a hole there too.
        const name = typeof flag === 'string' ? `'${flag}'` : String(flag);
        it(`keeps the rows that show the same as a cell holding ${name} (${shape})`, async () => {
          const data =
            shape === 'row objects'
              ? records()
              : {
                  rowCount: HELD.length,
                  columns: { id: HELD.map((_, id) => id), flag: HELD.map(([held]) => held) },
                };
          const grid = await mount({
            columns: [
              { id: 'id', type: 'number' },
              { id: 'flag', type: 'boolean' },
            ],
            data,
            rowId: 'id',
          });
          const id = HELD.findIndex(([held]) => Object.is(held, flag));
          await filterBy(grid, id);
          expect(grid.filters).to.deep.equal({
            flag: {
              kind: 'set',
              values: [reading === 'yes' ? true : reading === 'no' ? false : null],
            },
          });
          // The row the menu was opened on stays, with every row that reads the same.
          expect(shownIds(grid)).to.deep.equal(idsOf(reading));
          expect(shownIds(grid)).to.include(id);
        });
      }
    }

    it('keeps the rows of a column of bytes that hold 1', async () => {
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'flag', type: 'boolean' },
        ],
        data: {
          rowCount: 6,
          columns: {
            id: Int32Array.from([0, 1, 2, 3, 4, 5]),
            flag: Uint8Array.from([1, 0, 1, 1, 0, 0]),
          },
        },
        rowId: 'id',
      });
      await filterBy(grid, 0);
      expect(shownIds(grid)).to.deep.equal([0, 2, 3]);
      grid.filters = {};
      await grid.whenIdle();
      await filterBy(grid, 1);
      expect(shownIds(grid)).to.deep.equal([1, 4, 5]);
    });
  });
});
