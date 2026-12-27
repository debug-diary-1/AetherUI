/**
 * The page count that `ae-grid-export-start` announces for a PDF, where it used to differ from
 * the file: nothing to write, rows of the view that are not written, several ranges.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridExportEventDetail,
  AeGridExportStartEventDetail,
  AeGridPdfExportOptions,
} from '../src/index';
import { mount } from './helpers';

const columns = [
  { id: 'id', type: 'number' as const, width: 90 },
  { id: 'name', width: 160 },
  { id: 'amount', type: 'number' as const, width: 120 },
  { id: 'note', width: 220 },
];
const records = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: i,
    name: `name ${i % 2}`,
    amount: i * 3,
    note: `note ${i}`,
  }));
const SHEET = { width: 420, height: 260 };

async function exported(grid: AeGrid, options: AeGridPdfExportOptions) {
  let start: AeGridExportStartEventDetail | undefined;
  let done: AeGridExportEventDetail | undefined;
  const onStart = (event: Event) => {
    start = (event as CustomEvent<AeGridExportStartEventDetail>).detail;
  };
  const onDone = (event: Event) => {
    done = (event as CustomEvent<AeGridExportEventDetail>).detail;
  };
  grid.addEventListener('ae-grid-export-start', onStart);
  grid.addEventListener('ae-grid-export', onDone);
  await grid.exportPdf(options);
  grid.removeEventListener('ae-grid-export-start', onStart);
  grid.removeEventListener('ae-grid-export', onDone);
  return {
    start: start as AeGridExportStartEventDetail,
    done: done as AeGridExportEventDetail,
  };
}

/** What was announced against what was written. */
const pages = (result: Awaited<ReturnType<typeof exported>>) =>
  `announced ${result.start.pageCount}${result.start.pageCountExact ? '' : ' (estimate)'}, written ${result.done.pageCount}`;

describe('<ae-grid> PDF export: the page count announced before the file', () => {
  it('announces the one page of a file that has no table', async () => {
    const grid = await mount({ columns, data: records(5), rowId: 'id' });
    // No column: nothing to lay out, and the file is one empty page.
    expect(pages(await exported(grid, { columns: [] }))).to.equal('announced 1, written 1');
    // Columns and no row: the header on one page.
    grid.quickFilter = 'no row has this';
    await grid.whenIdle();
    const empty = await exported(grid, { pageSize: SHEET });
    expect(empty.start.rowCount).to.equal(0);
    expect(pages(empty)).to.equal('announced 1, written 1');
    // The same over the two sheets its columns are split over.
    expect(pages(await exported(grid, { pageSize: SHEET, fit: 'split' }))).to.equal(
      'announced 2, written 2',
    );
  });

  // Views that hold rows an export does not write unless it is asked to.
  const VIEWS: Array<[string, Record<string, unknown>, (grid: AeGrid) => void]> = [
    ['group rows', { group: [{ column: 'name' }] }, (grid) => grid.expandAll()],
    [
      'group rows and a total row',
      { group: [{ column: 'name' }], grandTotal: true },
      (grid) => grid.expandAll(),
    ],
    ['a total row', { grandTotal: true }, () => {}],
    ['pinned rows', { pinnedRows: { top: [0], bottom: [1] } }, () => {}],
    [
      'an open detail',
      { detail: { template: 'keyValue', fields: ['note'] } },
      (grid) => grid.setDetailExpanded(0, true),
    ],
    [
      'a pivot',
      {
        pivot: {
          rows: ['name'],
          columns: [],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      },
      (grid) => grid.expandAll(),
    ],
  ];

  for (const [name, props, open] of VIEWS) {
    for (const scope of ['view', 'page'] as const) {
      for (const groupRows of [false, true]) {
        it(`counts the rows that are written: ${name}, scope ${scope}${groupRows ? ', with group rows' : ''}`, async () => {
          const wrong: string[] = [];
          // Row counts on both sides of the end of a page (some 9 rows on this sheet).
          for (const count of [2, 7, 8, 9, 10, 11, 17, 18, 19, 20]) {
            const grid = await mount({ columns, data: records(count), rowId: 'id', ...props });
            open(grid);
            await grid.whenIdle();
            const result = await exported(grid, { pageSize: SHEET, scope, groupRows });
            if (
              result.start.pageCountExact !== true ||
              result.start.pageCount !== result.done.pageCount
            ) {
              wrong.push(`${count} rows: ${pages(result)}`);
            }
            grid.remove();
          }
          expect(wrong).to.deep.equal([]);
        });
      }
    }
  }

  it('calls the count an estimate where the rows that are written were not counted', async () => {
    // More rows than are counted one by one, in a view with a row that is not written.
    const count = 200_001;
    const grid = await mount({
      columns: [columns[0]],
      data: { rowCount: count, columns: { id: Float64Array.from({ length: count }, (_, i) => i) } },
      grandTotal: true,
    });
    const page = await exported(grid, { scope: 'page', maxPages: 1 });
    expect(page.start.pageCountExact).to.equal(false);
    // The current view of data rows needs no count, whatever its size.
    const view = await exported(grid, { scope: 'view', maxPages: 1 });
    expect(view.start.pageCountExact).to.equal(true);
    expect(view.start.pageCount).to.equal(page.start.pageCount);
  });

  it('calls the count of several ranges an estimate, which can be above the file or below', async () => {
    const grid = await mount({ columns, data: records(60), rowId: 'id', cellSelection: 'range' });
    const wide = { startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'note' };
    const narrow = { startRow: 5, endRow: 44, startColumn: 'id', endColumn: 'id' };
    // A short range over two sheets first: every row is counted on two sheets, and the long
    // range of one column takes half of that.
    grid.ranges = [wide, narrow] as never;
    await grid.whenIdle();
    const above = await exported(grid, { pageSize: SHEET, scope: 'range', fit: 'split' });
    expect(above.start.pageCountExact).to.equal(false);
    expect(above.start.pageCount as number).to.be.greaterThan(above.done.pageCount as number);
    // The other way round every row is counted on one sheet, and each range starts a page.
    grid.ranges = [narrow, wide] as never;
    await grid.whenIdle();
    const below = await exported(grid, { pageSize: SHEET, scope: 'range', fit: 'split' });
    expect(below.start.pageCountExact).to.equal(false);
    expect(below.start.pageCount as number).to.be.lessThan(below.done.pageCount as number);
  });

  it('counts the rows that are written of a range over group rows, and of a tree', async () => {
    const grid = await mount({
      columns,
      data: records(18),
      rowId: 'id',
      group: [{ column: 'name' }],
      cellSelection: 'range',
    });
    grid.expandAll();
    await grid.whenIdle();
    grid.ranges = [{ startRow: 0, endRow: 10, startColumn: 'id', endColumn: 'name' }] as never;
    await grid.whenIdle();
    // Eleven rows of the view, two of them group rows: nine rows are one page, eleven are two.
    const range = await exported(grid, { pageSize: SHEET, scope: 'range' });
    expect(pages(range)).to.equal('announced 1, written 1');
    const tree = await mount({
      columns: [...columns, { id: 'parent', type: 'number' as const }],
      data: records(19).map((row, i) => ({ ...row, parent: i === 0 ? null : 0 })),
      rowId: 'id',
      tree: { parentField: 'parent' },
    });
    tree.expandAll();
    await tree.whenIdle();
    for (const scope of ['view', 'page'] as const) {
      const result = await exported(tree, { pageSize: SHEET, scope, columns: ['id', 'name'] });
      expect(result.start.pageCountExact, scope).to.equal(true);
      expect(result.start.pageCount, scope).to.equal(result.done.pageCount);
    }
  });
});
