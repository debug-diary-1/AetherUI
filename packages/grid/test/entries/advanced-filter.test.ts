import { expect } from '@open-wc/testing';
import '../../src/features/advanced-filter';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('advanced-filter', [], async (grid) => {
  grid.advancedFilterBar = true;
  grid.rowFilter = { ids: ['r1', 'r2'], mode: 'include' };
  await grid.whenIdle();
  expect(grid.advancedFilterBar).to.equal(true);
  expect(rowCount(grid)).to.equal(3);
});
