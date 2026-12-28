import { expect } from '@open-wc/testing';
import '../../src/features/column-groups';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('column-groups', [], async (grid) => {
  grid.columnGroups = [{ id: 'who', header: 'Who', children: ['id', 'name'] }];
  await grid.whenIdle();
  expect(grid.columnGroups).to.have.length(1);
  expect(grid.shadowRoot!.textContent).to.contain('Who');
});
