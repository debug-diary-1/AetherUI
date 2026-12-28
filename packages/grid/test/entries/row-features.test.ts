import { expect } from '@open-wc/testing';
import '../../src/features/row-features';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('row-features', [], async (grid) => {
  grid.rowNumbers = true;
  grid.rowDrag = true;
  await grid.whenIdle();
  expect(
    grid.shadowRoot!.querySelector('[part~="row-drag-handle"], [part~="drag-handle"]'),
  ).to.not.equal(null);
});
