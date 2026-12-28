import { expect } from '@open-wc/testing';
import '../../src/features/context-find-notes';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('context-find-notes', [], async (grid) => {
  grid.find = { query: 'Name 3' };
  grid.notes = [{ rowId: 'r1', columnId: 'name', text: 'Check this' }];
  await grid.whenIdle();
  expect(grid.find).to.include({ query: 'Name 3' });
  expect(grid.notes).to.have.length(1);
  expect(grid.contextMenu).to.equal(true);
  expect(grid.openContextMenu(0, 'name')).to.equal(true);
  grid.closeContextMenu();
});
