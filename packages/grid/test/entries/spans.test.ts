import { expect } from '@open-wc/testing';
import '../../src/features/spans';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('spans', [], async (grid) => {
  grid.columns = [{ ...columns[0], rowSpan: true }, columns[1], columns[2]];
  await grid.whenIdle();
  expect(rowCount(grid)).to.equal(301);
});
