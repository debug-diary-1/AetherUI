import { expect } from '@open-wc/testing';
import '../../src/features/grouping';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('grouping', [], async (grid) => {
  grid.group = [{ column: 'name' }];
  grid.grandTotal = true;
  await grid.whenIdle();
  expect(grid.group).to.have.length(1);
  // Seven group rows and the total row, all groups closed.
  expect(rowCount(grid)).to.equal(1 + 7 + 1);
});
