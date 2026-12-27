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
});
