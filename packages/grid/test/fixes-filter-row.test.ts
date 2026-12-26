import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { columnar, mount, people, peopleColumns, press, root } from './helpers';

const data = people(600);
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const filterInput = (grid: AeGrid, columnId: string) =>
  header(grid, columnId).querySelector('[part="filter-input"]') as HTMLInputElement;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Type into the control that has focus, as a keyboard does (no change event, focus stays). */
function type(input: HTMLInputElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function mountFiltered() {
  const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
  grid.focusCell(-1, 'name');
  press(grid, 'F2');
  const input = filterInput(grid, 'name');
  expect(root(grid).activeElement === input).to.equal(true);
  type(input, 'grace');
  press(grid, 'Enter');
  await grid.whenIdle();
  expect(grid.rowCount).to.equal(data.filter((row) => row.name === 'grace').length);
  return { grid, input };
}

describe('ae-grid fixes: the filter row shows the current filter while focused', () => {
  it('clears the focused input when filters are cleared from code', async () => {
    const { grid, input } = await mountFiltered();
    grid.filters = {};
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(600);
    expect(input.value).to.equal('');
    // The caret stays where it was: the control still has the focus.
    expect(root(grid).activeElement === input).to.equal(true);
    expect(header(grid, 'name').hasAttribute('data-filtered')).to.equal(false);
    // And typing goes on from the empty control.
    type(input, 'zoe');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ name: { kind: 'text', op: 'contains', value: 'zoe' } });
  });

  it('follows a view assigned from code, also to another filter', async () => {
    const { grid, input } = await mountFiltered();
    grid.view = { filters: { name: { kind: 'text', op: 'contains', value: 'bob' } } };
    await grid.whenIdle();
    expect(input.value).to.equal('bob');
    expect(root(grid).activeElement === input).to.equal(true);
    grid.view = {};
    await grid.whenIdle();
    expect(input.value).to.equal('');
    expect(grid.rowCount).to.equal(600);
  });

  it('drops text typed but not applied when the filter changes from outside', async () => {
    const { grid, input } = await mountFiltered();
    // Typed, and the delayed apply is still pending.
    type(input, 'gracexyz');
    grid.filters = { name: { kind: 'text', op: 'startsWith', value: 'ada' } };
    await grid.whenIdle();
    expect(input.value).to.equal('ada');
    await wait(400);
    // The pending apply was dropped with the text: the outside filter stands.
    expect(grid.filters).to.deep.equal({ name: { kind: 'text', op: 'startsWith', value: 'ada' } });
    expect(input.value).to.equal('ada');
  });

  it("does not fight the user's own typing", async () => {
    const { grid, input } = await mountFiltered();
    // Further typing, applied by the delay: the control keeps what was typed at every step.
    type(input, 'gr');
    await wait(400);
    await grid.whenIdle();
    expect(grid.filters.name).to.deep.include({ value: 'gr' });
    expect(input.value).to.equal('gr');
    type(input, 'gra');
    // A change to another column while this one has unapplied text leaves the text alone.
    grid.filters = { ...grid.filters, city: { kind: 'text', op: 'equals', value: 'Oslo' } };
    await grid.whenIdle();
    expect(input.value).to.equal('gra');
    expect(filterInput(grid, 'city').value).to.equal('Oslo');
    await wait(400);
    await grid.whenIdle();
    expect(grid.filters.name).to.deep.include({ value: 'gra' });
    expect(grid.filters.city).to.deep.include({ value: 'Oslo' });
    // Assigning the very filter the control shows changes nothing in it.
    type(input, 'grac');
    const current = grid.filters;
    grid.filters = current;
    await grid.whenIdle();
    expect(input.value).to.equal('grac');
  });

  it('resets number, date and boolean controls, and an invalid mark, while focused', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    const amount = filterInput(grid, 'amount');
    amount.focus();
    type(amount, '> 5');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.filters.amount).to.deep.equal({ kind: 'number', op: 'gt', value: 5 });
    type(amount, '> five');
    press(grid, 'Enter');
    expect(amount.getAttribute('aria-invalid')).to.equal('true');
    grid.filters = {};
    await grid.whenIdle();
    expect(amount.value).to.equal('');
    expect(amount.hasAttribute('aria-invalid')).to.equal(false);
    expect(root(grid).activeElement === amount).to.equal(true);

    const joined = filterInput(grid, 'joined');
    joined.focus();
    type(joined, '2024-03-05');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.filters.joined).to.deep.include({ kind: 'date', value: '2024-03-05' });
    grid.filters = {};
    await grid.whenIdle();
    expect(joined.value).to.equal('');

    const active = filterInput(grid, 'active') as unknown as HTMLSelectElement;
    active.focus();
    active.value = 'true';
    active.dispatchEvent(new Event('change', { bubbles: true }));
    await grid.whenIdle();
    expect(grid.filters.active).to.deep.equal({ kind: 'set', values: [true] });
    grid.filters = {};
    await grid.whenIdle();
    expect(active.value).to.equal('');
    expect(root(grid).activeElement === (active as unknown as Element)).to.equal(true);
    await expect(grid).to.be.accessible();
  });

  it('keeps the focus when an outside filter needs another kind of control', async () => {
    const { grid, input } = await mountFiltered();
    // A set filter cannot be edited in a text box: the control becomes a summary button.
    grid.filters = { name: { kind: 'set', values: ['ada', 'bob'] } };
    await grid.whenIdle();
    const summary = header(grid, 'name').querySelector('[part="filter-summary"]') as HTMLElement;
    expect(summary.textContent).to.equal('2 values selected');
    expect(root(grid).activeElement === summary).to.equal(true);
    expect(input.isConnected).to.equal(false);
    grid.filters = {};
    await grid.whenIdle();
    const again = filterInput(grid, 'name');
    expect(again.value).to.equal('');
    expect(root(grid).activeElement === again).to.equal(true);
  });

  it('drops unapplied text when the header is rebuilt and the filter changes in the same task', async () => {
    const { grid, input } = await mountFiltered();
    // Typed, not applied; then the columns are assigned again and the filters cleared at once.
    type(input, 'gracexyz');
    grid.columns = [...peopleColumns];
    grid.filters = {};
    await grid.whenIdle();
    await wait(400);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(600);
    const rebuilt = filterInput(grid, 'name');
    expect(rebuilt.value).to.equal('');
    expect(root(grid).activeElement === rebuilt).to.equal(true);

    // The same through a view that clears the filters.
    type(rebuilt, 'bo');
    press(grid, 'Enter');
    await grid.whenIdle();
    type(rebuilt, 'bob');
    grid.columns = [...peopleColumns];
    grid.view = {};
    await grid.whenIdle();
    await wait(400);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    expect(filterInput(grid, 'name').value).to.equal('');

    // Typing still carries on when only the columns are assigned again.
    const again = filterInput(grid, 'name');
    type(again, 'ada');
    grid.columns = [...peopleColumns];
    await grid.whenIdle();
    expect(filterInput(grid, 'name').value).to.equal('ada');
    await wait(400);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ name: { kind: 'text', op: 'contains', value: 'ada' } });
  });

  it('clears the focused control on 1,000,000 rows once the Worker has answered', async function () {
    this.timeout(60_000);
    const big = columnar(1_000_000, 3);
    const grid = await mount({ ...big, filterRow: true }, { width: 600, height: 300 });
    const input = filterInput(grid, 'c1');
    input.focus();
    type(input, '< 100');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.rowCount).to.be.lessThan(5000);
    grid.filters = {};
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(1_000_000);
    expect(input.value).to.equal('');
    expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
  });
});
