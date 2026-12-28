import { expect } from '@open-wc/testing';
import '../../src/features/pagination';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('pagination', [], async (grid) => {
  grid.pagination = { pageSize: 10 };
  await grid.whenIdle();
  expect(grid.pagination).to.include({ pageSize: 10 });
  expect(grid.shadowRoot!.querySelectorAll('[part="body"] [role="row"]')).to.have.length(10);
});
