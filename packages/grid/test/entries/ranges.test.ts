import { expect } from '@open-wc/testing';
import '../../src/features/ranges';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('ranges', [], async (grid) => {
  grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'id', endColumn: 'name' }];
  await grid.whenIdle();
  expect(grid.ranges).to.have.length(1);
  const csv = await grid.exportCsv();
  expect(await csv.text()).to.contain('Name 0');
  expect((await grid.exportXlsx()).size).to.be.greaterThan(1000);
});
