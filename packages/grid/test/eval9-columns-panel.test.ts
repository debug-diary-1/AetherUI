/**
 * The Columns panel has a button that folds all column groups only while a column has a group.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, people, peopleColumns, root } from './helpers';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const q = <T extends HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector(selector) as T | null;

describe('ae-grid Columns panel: the button for all column groups', () => {
  const tools = (grid: AeGrid) => q(grid, '[part="side-tools"]') as HTMLElement;
  const fold = (grid: AeGrid) => q<HTMLButtonElement>(grid, '.side-fold');
  const settle = async (grid: AeGrid) => {
    await grid.whenIdle();
    await wait(0);
    await grid.whenIdle();
  };
  /** No such button in the panel, shown or hidden, and no text of one. */
  const none = (grid: AeGrid, what: string) => {
    expect(fold(grid) === null, what).to.equal(true);
    expect(root(grid).querySelectorAll('[aria-expanded].popup-button').length, what).to.equal(0);
    expect(tools(grid).textContent, what).to.equal('Pivot modeShow all columns');
    expect(tools(grid).innerHTML, what).to.not.contain('all groups');
  };

  it('is not there while no column has a group, in every way of having none', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(30),
      rowId: 'id',
      sideBar: { open: 'columns' },
    });
    await settle(grid);
    none(grid, 'no column groups');
    grid.columnGroups = [{ id: 'who', header: 'Who', children: ['id', 'name'] }];
    await settle(grid);
    expect((fold(grid) as HTMLElement).textContent).to.equal('Collapse all groups');
    expect(getComputedStyle(fold(grid) as HTMLElement).display).to.not.equal('none');
    // The groups go while the button has the focus: the focus stays in the tools.
    (fold(grid) as HTMLElement).focus();
    grid.columnGroups = [];
    await settle(grid);
    none(grid, 'groups removed');
    expect(root(grid).activeElement === tools(grid).querySelector('input')).to.equal(true);
    // Groups that hold no column of the grid are no groups of the tree.
    grid.columnGroups = [{ id: 'ghost', header: 'Ghost', children: ['nope', 'nada'] }];
    await settle(grid);
    none(grid, 'a group of unknown columns');
    grid.columnGroups = [{ id: 'empty', header: 'Empty', children: [] }];
    await settle(grid);
    none(grid, 'an empty group');
    // Grouped rows and a pivot are not column groups.
    grid.columnGroups = [];
    grid.group = [{ column: 'city' }];
    await settle(grid);
    none(grid, 'row groups');
    grid.pivot = { rows: [{ column: 'city' }], values: [{ column: 'amount', aggregate: 'sum' }] };
    await settle(grid);
    none(grid, 'pivot mode');
    grid.pivot = null;
    grid.group = [];
    // And back: one group brings the button back, where it was.
    grid.columnGroups = [{ id: 'who', header: 'Who', children: ['id', 'name'] }];
    await settle(grid);
    const button = fold(grid) as HTMLElement;
    expect(button.textContent).to.equal('Collapse all groups');
    expect(button.parentElement === tools(grid).querySelector('.side-tools-row')).to.equal(true);
    expect(button.previousElementSibling?.textContent).to.equal('Show all columns');
    button.click();
    await settle(grid);
    expect(button.textContent).to.equal('Expand all groups');
    await expect(grid).to.be.accessible();
  });

  it('is not there for generated columns, a side bar at the start, or one opened later', async () => {
    const auto = await mount({ data: people(10), sideBar: { open: 'columns', position: 'start' } });
    await settle(auto);
    none(auto, 'generated columns, at the start');
    const later = await mount({ columns: peopleColumns, data: people(10), sideBar: true });
    await settle(later);
    later.sideBar = { open: 'columns' };
    await settle(later);
    none(later, 'opened later');
  });
});
