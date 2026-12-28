import { expect } from '@open-wc/testing';
import '../../src/features/column-menu';
import { columns, expectRulesForRenderedClasses, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('column-menu', [], async (grid) => {
  grid.filterRow = true;
  await grid.whenIdle();
  grid.openColumnMenu('name');
  await grid.whenIdle();
  expect(grid.shadowRoot!.querySelector('[role="menu"]')).to.not.equal(null);
  expectRulesForRenderedClasses(grid);
  grid.closePopups();
});
