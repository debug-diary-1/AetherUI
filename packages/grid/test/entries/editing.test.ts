import { expect } from '@open-wc/testing';
import '../../src/features/editing';
import { columns, expectRulesForRenderedClasses, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('editing', [], async (grid) => {
  grid.editMode = 'apply';
  expect(grid.startEditing(0, 'name')).to.equal(true);
  await grid.whenIdle();
  expect(grid.shadowRoot!.querySelector('input')).to.not.equal(null);
  expectRulesForRenderedClasses(grid);
  grid.stopEditing(true);
  expect(grid.applyEdits([{ rowId: 'r0', columnId: 'name', value: 'Changed' }]).applied).to.equal(
    1,
  );
  expect(grid.undo()).to.equal(true);
});
