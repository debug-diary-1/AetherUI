import { expect } from '@open-wc/testing';
import '../../src/features/components';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('components', [], async (grid) => {
  expect(grid.statusItems).to.deep.equal([]);
});
