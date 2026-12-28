import { expect } from '@open-wc/testing';
import '../../src/features/detail';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('detail', [], async (grid) => {
  grid.detail = { template: 'keyValue', fields: ['name', 'amount'] };
  await grid.whenIdle();
  expect(grid.detail).to.not.equal(null);
  expect(grid.setDetailExpanded('r1', true)).to.equal(true);
  await grid.whenIdle();
  expect(grid.isDetailExpanded('r1')).to.equal(true);
});
