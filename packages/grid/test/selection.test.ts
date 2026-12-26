import { expect } from '@open-wc/testing';
import {
  cell,
  columnar,
  focused,
  headerCells,
  mount,
  people,
  peopleColumns,
  press,
  root,
  row,
} from './helpers';

const click = (el: Element | null, init: MouseEventInit = {}) =>
  (el as HTMLElement).dispatchEvent(
    new MouseEvent('click', { bubbles: true, composed: true, ...init }),
  );

describe('ae-grid selection', () => {
  it('does not select anything by default', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(20), rowId: 'id' });
    click(cell(grid, 2, 2));
    expect(grid.selectedRowIds).to.deep.equal([]);
    expect(row(grid, 2)?.hasAttribute('aria-selected')).to.equal(false);
    expect(grid.hasAttribute('aria-multiselectable')).to.equal(false);
  });

  it('selects one row at a time in single mode', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(20),
      rowId: 'id',
      selectionMode: 'single',
    });
    const events: unknown[] = [];
    grid.addEventListener('ae-grid-select', (e) => events.push((e as CustomEvent).detail));
    click(cell(grid, 2, 2));
    click(cell(grid, 4, 1));
    expect(grid.selectedRowIds).to.deep.equal(['p4']);
    expect(row(grid, 4)?.getAttribute('aria-selected')).to.equal('true');
    expect(row(grid, 2)?.getAttribute('aria-selected')).to.equal('false');
    expect(events).to.deep.equal([
      { rowId: 'p2', selected: true, selectedCount: 1, source: 'user' },
      { rowId: 'p4', selected: true, selectedCount: 1, source: 'user' },
    ]);
    click(cell(grid, 4, 1), { ctrlKey: true });
    expect(grid.selectedCount).to.equal(0);
  });

  it('supports click, Ctrl+click and Shift+click ranges in multiple mode', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(40),
      rowId: 'id',
      selectionMode: 'multiple',
    });
    expect(grid.getAttribute('aria-multiselectable')).to.equal('true');
    click(cell(grid, 1, 1));
    click(cell(grid, 3, 1), { ctrlKey: true });
    expect(grid.selectedRowIds).to.deep.equal(['p1', 'p3']);
    click(cell(grid, 6, 1), { shiftKey: true });
    expect(grid.selectedRowIds).to.deep.equal(['p3', 'p4', 'p5', 'p6']);
    click(cell(grid, 0, 1));
    expect(grid.selectedRowIds).to.deep.equal(['p0']);
  });

  it('selects with the keyboard: Space, Shift+Space and Ctrl+A', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(40),
      rowId: 'id',
      selectionMode: 'multiple',
    });
    grid.focusCell(2, 'name');
    expect(press(grid, ' ')).to.equal(false);
    expect(grid.selectedRowIds).to.deep.equal(['p2']);
    press(grid, 'ArrowDown');
    press(grid, 'ArrowDown');
    press(grid, ' ', { shiftKey: true });
    expect(grid.selectedRowIds).to.deep.equal(['p2', 'p3', 'p4']);
    press(grid, ' ');
    expect(grid.selectedRowIds).to.deep.equal(['p2', 'p3']);
    expect(press(grid, 'a', { ctrlKey: true })).to.equal(false);
    expect(grid.selectedCount).to.equal(40);
    expect(focused(grid)).to.deep.equal([6, 2]);
  });

  it('offers a checkbox column with select-all over the filtered rows', async () => {
    const data = people(200);
    const grid = await mount({
      columns: peopleColumns,
      data,
      rowId: 'id',
      selectionMode: 'multiple',
      checkboxSelection: true,
    });
    expect(grid.getAttribute('aria-colcount')).to.equal('7');
    const all = () => headerCells(grid)[0].querySelector('[role="checkbox"]') as HTMLElement;
    const box = (index: number) => cell(grid, index, 1)?.querySelector('[role="checkbox"]');
    expect(all().getAttribute('aria-checked')).to.equal('false');

    // With a checkbox column, clicking elsewhere in a row does not select it.
    click(cell(grid, 1, 3));
    expect(grid.selectedCount).to.equal(0);
    click(box(1));
    click(box(3));
    expect(grid.selectedRowIds).to.deep.equal(['p1', 'p3']);
    expect(box(1)?.getAttribute('aria-checked')).to.equal('true');
    expect(box(2)?.getAttribute('aria-checked')).to.equal('false');
    expect(all().getAttribute('aria-checked')).to.equal('mixed');

    grid.filters = { city: { kind: 'set', values: ['Oslo'] } };
    await grid.whenIdle();
    const oslo = data.filter((p) => p.city === 'Oslo').map((p) => p.id);
    click(all());
    expect(all().getAttribute('aria-checked')).to.equal('true');
    expect(new Set(grid.selectedRowIds)).to.deep.equal(new Set([...oslo, 'p1', 'p3']));

    // Selection belongs to rows, so it survives clearing the filter and sorting.
    grid.filters = {};
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    await grid.whenIdle();
    expect(all().getAttribute('aria-checked')).to.equal('mixed');
    const shown = grid.getRowIds(0, 12);
    for (let i = 0; i < 12; i++) {
      const selected = oslo.includes(shown[i] as string) || shown[i] === 'p1' || shown[i] === 'p3';
      expect(row(grid, i)?.getAttribute('aria-selected')).to.equal(String(selected));
    }

    // Space on the header checkbox cell toggles everything.
    grid.focusCell(-1, grid.view.columnOrder?.[0] as string);
    press(grid, 'ArrowLeft');
    expect(root(grid).activeElement).to.equal(headerCells(grid)[0]);
    press(grid, ' ');
    expect(grid.selectedCount).to.equal(200);
    press(grid, ' ');
    expect(grid.selectedCount).to.equal(0);
  });

  it('accepts and reports selection through properties, methods and the view', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(30),
      rowId: 'id',
      selectionMode: 'multiple',
    });
    const events: unknown[] = [];
    grid.addEventListener('ae-grid-select', (e) => events.push((e as CustomEvent).detail));
    grid.selectedRowIds = ['p7', 'p2', 'nope'];
    expect(grid.selectedRowIds).to.deep.equal(['p2', 'p7']);
    expect(row(grid, 7)?.getAttribute('aria-selected')).to.equal('true');
    expect(events).to.deep.equal([
      { rowId: null, selected: true, selectedCount: 2, source: 'api' },
    ]);
    expect(grid.getView({ selection: true }).selection).to.deep.equal(['p2', 'p7']);
    expect(grid.view.selection).to.equal(undefined);

    grid.selectAll();
    expect(grid.selectedCount).to.equal(30);
    grid.clearSelection();
    expect(grid.selectedCount).to.equal(0);

    grid.view = { selection: ['p5'] };
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal(['p5']);

    // New data with the same ids keeps the selection on the same rows.
    grid.data = people(30).reverse();
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal(['p5']);
    expect(grid.indexOfRow('p5')).to.equal(24);
    grid.scrollToRow(24);
    expect(row(grid, 24)?.getAttribute('aria-selected')).to.equal('true');
  });

  it('selects all of one million rows without listing them', async () => {
    const grid = await mount({ ...columnar(1_000_000, 2), selectionMode: 'multiple' });
    grid.selectAll();
    expect(grid.selectedCount).to.equal(1_000_000);
    expect(row(grid, 3)?.getAttribute('aria-selected')).to.equal('true');
    grid.clearSelection();
    expect(grid.selectedCount).to.equal(0);
  });

  it('applies a selection assigned before data by the rules of the mode', async () => {
    // Single mode keeps one row of a selection that was waiting for data.
    const single = await mount({ columns: peopleColumns, rowId: 'id', selectionMode: 'single' });
    single.selectedRowIds = ['p3', 'p5'];
    expect(single.selectedRowIds).to.deep.equal([]);
    single.data = people(20);
    await single.whenIdle();
    expect(single.selectedRowIds).to.deep.equal(['p3']);

    // The mode may be assigned after the selection.
    const late = await mount({ columns: peopleColumns, rowId: 'id' });
    late.selectedRowIds = ['p1', 'p2'];
    late.selectionMode = 'multiple';
    late.data = people(20);
    await late.whenIdle();
    expect(late.selectedRowIds).to.deep.equal(['p1', 'p2']);

    // Without a selection mode nothing is selected.
    const none = await mount({ columns: peopleColumns, rowId: 'id' });
    none.selectedRowIds = ['p1'];
    none.data = people(20);
    await none.whenIdle();
    expect(none.selectedRowIds).to.deep.equal([]);
    expect(none.selectedCount).to.equal(0);
  });

  it('forgets a selection that was cleared before data arrived', async () => {
    const cleared = async (clear: (grid: Awaited<ReturnType<typeof mount>>) => void) => {
      const grid = await mount({ columns: peopleColumns, rowId: 'id', selectionMode: 'multiple' });
      grid.selectedRowIds = ['p1', 'p2'];
      clear(grid);
      grid.data = people(20);
      await grid.whenIdle();
      return grid.selectedRowIds;
    };
    expect(await cleared((grid) => (grid.selectedRowIds = []))).to.deep.equal([]);
    expect(await cleared((grid) => grid.clearSelection())).to.deep.equal([]);
    expect(
      await cleared((grid) => {
        grid.selectionMode = 'none';
        grid.selectionMode = 'multiple';
      }),
    ).to.deep.equal([]);
  });
});
