import { expect } from '@open-wc/testing';
import '../../src/features/side-bar';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('side-bar', [], async (grid) => {
  grid.sideBar = true;
  await grid.whenIdle();
  expect(grid.sideBar).to.not.equal(false);
  expect(part(grid, 'side-bar')).to.not.equal(null);
});
