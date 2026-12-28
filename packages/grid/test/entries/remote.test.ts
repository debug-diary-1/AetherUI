import { expect } from '@open-wc/testing';
import '../../src/features/remote';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('remote', [], async (grid) => {
  let asked = 0;
  grid.addEventListener('ae-grid-rows-request', () => (asked += 1));
  grid.remote = { rowCount: 1000 };
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(grid.remote).to.not.equal(null);
  expect(asked).to.be.greaterThan(0);
  grid.remote = null;
});
