import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { mount } from './helpers';

interface Trade {
  id: string;
  region: string;
  country: string;
  qty: number;
  kind: string;
  wide: number;
}

/** Twelve rows to a region; every sixth row asks for a cell of three columns. */
function trades(count: number): Trade[] {
  const out: Trade[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `t${i}`,
      region: `Region ${Math.floor(i / 12)}`,
      country: `Country ${Math.floor(i / 4) % 3}`,
      qty: i,
      kind: i % 6 === 5 ? 'section' : 'row',
      wide: i % 6 === 5 ? 3 : 1,
    });
  }
  return out;
}

describe('<ae-grid> cell spanning: a column that asks for both', () => {
  /** Collect console warnings while `run` runs. */
  async function warned(run: () => Promise<unknown>): Promise<string[]> {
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
  const both = (colSpan: unknown): AeGridColumn[] =>
    [
      { id: 'both-region', field: 'region', header: 'Region', width: 120, rowSpan: true, colSpan },
      { id: 'country', header: 'Country', width: 120 },
      { id: 'qty', header: 'Qty', type: 'number', width: 90 },
    ] as AeGridColumn[];

  it('says once per column that colSpan wins, and merges the rows that are not wide', async () => {
    // Rows 0-11 are one region; rows 5 and 11 are wide.
    const data = trades(24);
    let grid!: AeGrid;
    const seen = await warned(async () => {
      grid = await mount({
        columns: both({ field: 'wide' }),
        data,
        rowId: 'id',
      });
      // Setting the same columns again says nothing new.
      grid.columns = both({ field: 'wide' });
      await grid.whenIdle();
    });
    expect(seen).to.deep.equal([
      '[ae-grid] column "both-region" has rowSpan and colSpan: colSpan wins, a cell that covers several columns in a row is not merged with the rows around it',
    ]);
    const span = (index: number) => {
      const cell = grid.getCellSpan(index, 'both-region');
      return cell ? [cell.rowIndex, cell.rowSpan, cell.columnSpan] : null;
    };
    // The wide rows are cells of their own; the rows between them merge.
    expect(span(0)).to.deep.equal([0, 5, 1]);
    expect(span(4)).to.deep.equal([0, 5, 1]);
    expect(span(5)).to.deep.equal([5, 1, 3]);
    expect(span(6)).to.deep.equal([6, 5, 1]);
    expect(span(11)).to.deep.equal([11, 1, 3]);
    expect(span(12)).to.deep.equal([12, 5, 1]);
  });

  it('says that rowSpan has no effect when every cell is wide', async () => {
    let grid!: AeGrid;
    const seen = await warned(async () => {
      grid = await mount({
        columns: both(2).map((column) =>
          column.id === 'both-region' ? { ...column, id: 'always-wide' } : column,
        ),
        data: trades(24),
        rowId: 'id',
      });
    });
    expect(seen).to.deep.equal([
      '[ae-grid] column "always-wide" has rowSpan and colSpan: every cell covers 2 columns, so rowSpan has no effect',
    ]);
    const cell = grid.getCellSpan(3, 'always-wide');
    expect([cell?.rowIndex, cell?.rowSpan, cell?.columnSpan]).to.deep.equal([3, 1, 2]);
    // A column with one of the two says nothing.
    const quiet = await warned(async () => {
      grid.columns = [
        { id: 'only-rows', field: 'region', rowSpan: true },
        { id: 'only-columns', field: 'kind', colSpan: 2 },
        { id: 'qty', type: 'number' },
      ] as AeGridColumn[];
      await grid.whenIdle();
    });
    expect(quiet).to.deep.equal([]);
  });

  it('lists sixteen such columns at most, then says once that there are more', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      id: `flood-${index}`,
      field: 'region',
      rowSpan: true,
      colSpan: { field: 'wide' },
    })) as AeGridColumn[];
    const seen = await warned(async () => {
      await mount({ columns: many, data: trades(4), rowId: 'id' });
    });
    const listed = seen.filter((text) => text.includes('has rowSpan and colSpan'));
    // Two columns of the tests above were listed already.
    expect(listed.length).to.equal(14);
    expect(seen.filter((text) => text.includes('more than 16 columns')).length).to.equal(1);
  });
});
