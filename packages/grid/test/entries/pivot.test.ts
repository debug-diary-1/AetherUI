import { expect } from '@open-wc/testing';
import '../../src/features/pivot';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('pivot', ['grouping', 'column-groups'], async (grid) => {
  grid.pivot = {
    rows: [{ column: 'name' }],
    columns: [{ column: 'id' }],
    values: [{ column: 'amount', aggregate: 'sum' }],
  };
  await grid.whenIdle();
  expect(grid.pivot).to.not.equal(null);
  expect(rowCount(grid)).to.be.lessThan(20);
});
