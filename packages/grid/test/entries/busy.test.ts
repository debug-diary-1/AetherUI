import { expect } from '@open-wc/testing';
import '../../src/features/busy';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('busy', [], async (grid) => {
  expect(rowCount(grid)).to.equal(301);
});
