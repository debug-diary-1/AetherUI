import { expect } from '@open-wc/testing';
import '../../src/features/status-bar';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('status-bar', [], async (grid) => {
  grid.statusBar = true;
  await grid.whenIdle();
  expect(part(grid, 'status-bar')).to.not.equal(null);
});
