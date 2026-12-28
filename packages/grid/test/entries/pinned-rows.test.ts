import { expect } from '@open-wc/testing';
import '../../src/features/pinned-rows';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('pinnedRows', [], async (grid) => {
  grid.pinnedRows = { top: ['r5'], bottom: [] };
  await grid.whenIdle();
  expect(grid.pinnedRows.top).to.have.length(1);
});
