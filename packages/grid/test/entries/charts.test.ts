import { expect } from '@open-wc/testing';
import '../../src/features/charts';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('charts', [], async (grid) => {
  grid.charting = true;
  await grid.whenIdle();
  expect(grid.charts).to.deep.equal([]);
});
