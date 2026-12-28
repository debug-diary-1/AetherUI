import { expect } from '@open-wc/testing';
import '../../src/features/formulas';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('formulas', [], async (grid) => {
  grid.columns = [
    ...columns,
    { id: 'double', header: 'Double', type: 'number', formula: '[amount] * 2' },
  ];
  await grid.whenIdle();
  expect(grid.shadowRoot!.querySelector('[role="row"][aria-rowindex="3"]')!.textContent).to.contain(
    '74',
  );
});
