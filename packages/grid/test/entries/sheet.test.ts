import { expect } from '@open-wc/testing';
import '../../src/features/sheet';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('sheet', [], async (grid) => {
  grid.fillHandle = true;
  grid.editBatch = true;
  await grid.whenIdle();
  expect(grid.fillHandle).to.equal(true);
  expect(grid.editBatch).to.equal(true);
  expect(grid.pendingEdits).to.deep.equal([]);
});
