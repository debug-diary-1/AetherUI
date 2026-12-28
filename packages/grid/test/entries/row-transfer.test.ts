import { expect } from '@open-wc/testing';
import '../../src/features/row-transfer';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('row-transfer', [], async (grid) => {
  grid.rowDrop = true;
  await grid.whenIdle();
  expect(grid.rowDrop).to.equal(true);
});
