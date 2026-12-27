/**
 * An export that is refused in `ae-grid-export-start` has read nothing: no cell, no group or
 * total row, no formatted number.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount } from './helpers';

describe('<ae-grid> export: nothing is read before the start event allows it', () => {
  const reads = { cells: 0, rows: 0, numbers: 0 };

  /** Rows whose every read of a value is counted. */
  const records = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      const record = { id: i } as Record<string, unknown>;
      for (const [key, value] of [
        ['name', `name ${i % 3}`],
        ['amount', i * 3],
      ] as const) {
        Object.defineProperty(record, key, {
          enumerable: true,
          get() {
            reads.cells++;
            return value;
          },
        });
      }
      return record;
    });

  async function grouped(): Promise<AeGrid> {
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number' as const, width: 90 },
        { id: 'name', width: 160 },
        { id: 'amount', type: 'number' as const, width: 120, aggregate: 'sum' as const },
      ],
      data: records(24),
      rowId: 'id',
      group: [{ column: 'name' }],
      grandTotal: true,
      cellSelection: 'range',
      locale: 'en-US',
    });
    grid.expandAll();
    await grid.whenIdle();
    grid.ranges = [{ startRow: 0, endRow: 12, startColumn: 'id', endColumn: 'amount' }] as never;
    await grid.whenIdle();
    // What describes a group row or the total row (key, text, count, aggregates) is read
    // through here, by the grid's own code too.
    const getRow = grid.getRow.bind(grid);
    grid.getRow = ((index: number) => {
      reads.rows++;
      return getRow(index);
    }) as typeof grid.getRow;
    grid.addEventListener('ae-grid-export-start', (event) => event.preventDefault());
    return grid;
  }

  const run = (grid: AeGrid, format: string, options: Record<string, unknown>) =>
    format === 'csv'
      ? grid.exportCsv(options)
      : format === 'xlsx'
        ? grid.exportXlsx(options)
        : grid.exportPdf(options);

  for (const format of ['pdf', 'csv', 'xlsx']) {
    it(`a ${format} export refused at its start has read no cell, no group row and formatted no number`, async () => {
      const grid = await grouped();
      const seen: string[] = [];
      const toLocaleString = Number.prototype.toLocaleString;
      try {
        for (const groupRows of [false, true]) {
          for (const scope of ['view', 'page', 'range']) {
            await grid.whenIdle();
            await new Promise((resolve) => requestAnimationFrame(resolve));
            reads.cells = reads.rows = reads.numbers = 0;
            Number.prototype.toLocaleString = function (this: number, ...args: never[]) {
              reads.numbers++;
              return toLocaleString.apply(this, args);
            } as typeof toLocaleString;
            const outcome = await run(grid, format, { scope, groupRows }).then(
              () => 'a file',
              (error: Error) => error.name,
            );
            Number.prototype.toLocaleString = toLocaleString;
            expect(outcome).to.equal('AbortError');
            if (reads.cells + reads.rows + reads.numbers > 0) {
              seen.push(
                `${scope}${groupRows ? ', group rows' : ''}: ${reads.cells} cells, ${reads.rows} rows, ${reads.numbers} numbers`,
              );
            }
          }
        }
      } finally {
        Number.prototype.toLocaleString = toLocaleString;
      }
      expect(seen).to.deep.equal([]);
    });
  }
});
