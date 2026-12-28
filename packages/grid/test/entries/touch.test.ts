import { expect } from '@open-wc/testing';
import '../../src/features/touch';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('touch', [], async (grid) => {
  expect(rowCount(grid)).to.equal(301);
});
