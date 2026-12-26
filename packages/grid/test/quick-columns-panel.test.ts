import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridColumnVisibilityEventDetail,
  AeGridPivotEventDetail,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { headerCells, mount, people, peopleColumns, root } from './helpers';
import { keyPress } from './input';

const data = people(200);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const groups = [
  { id: 'who', header: 'Who', children: ['id', 'name'] },
  {
    id: 'facts',
    header: 'Facts',
    children: ['amount', { id: 'status', header: 'Status', children: ['joined', 'active'] }],
  },
];

const q = <T extends HTMLElement = HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector<T>(selector) as T;
const all = <T extends HTMLElement = HTMLElement>(grid: AeGrid, selector: string) => [
  ...root(grid).querySelectorAll<T>(selector),
];
const tools = (grid: AeGrid) => q(grid, '[part="side-tools"]');
const pivotSwitch = (grid: AeGrid) => q<HTMLButtonElement>(grid, '[role="switch"]');
const allBox = (grid: AeGrid) => q<HTMLInputElement>(grid, '.side-all input');
const fold = (grid: AeGrid) => q<HTMLButtonElement>(grid, '.side-fold');
const search = (grid: AeGrid) => q<HTMLInputElement>(grid, '.columns-panel > input[type="search"]');
const items = (grid: AeGrid) =>
  all(grid, '[role="treeitem"]').sort(
    (a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')),
  );
const labels = (grid: AeGrid) =>
  items(grid).map((el) => el.querySelector('.option-label')?.textContent);
const item = (grid: AeGrid, label: string) =>
  items(grid).find((el) => el.querySelector('.option-label')?.textContent === label) as HTMLElement;
const zone = (grid: AeGrid, name: string) =>
  q(grid, `[part="side-zone"][aria-label="${name}"]`) as HTMLElement;
const zoneItems = (grid: AeGrid, name: string) =>
  [...zone(grid, name).querySelectorAll('li')].map(
    (el) => el.querySelector('.option-label')?.textContent,
  );
const headers = (grid: AeGrid) =>
  headerCells(grid).map((el) => el.querySelector('[part="header-label"]')?.textContent);
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

async function settle(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await wait(0);
  await grid.whenIdle();
}

async function setAll(grid: AeGrid, checked: boolean): Promise<void> {
  const box = allBox(grid);
  box.checked = checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(grid);
}

async function mountPanel(props: Record<string, unknown> = {}) {
  return mount(
    { columns: peopleColumns, data, rowId: 'id', sideBar: { open: 'columns' }, ...props },
    { width: 900, height: 640 },
  );
}

describe('ae-grid Columns tool panel: the top area', () => {
  it('has a pivot-mode switch, a check box for all columns and, with column groups, a button for all groups', async () => {
    const grid = await mountPanel();
    const area = tools(grid);
    expect(area.getAttribute('role')).to.equal('group');
    expect(area.getAttribute('aria-label')).to.equal('Column tools');
    // Above the search and the tree.
    expect(area.compareDocumentPosition(search(grid)) & Node.DOCUMENT_POSITION_FOLLOWING).to.equal(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('false');
    expect(pivotSwitch(grid).textContent).to.equal('Pivot mode');
    expect(allBox(grid).checked).to.equal(true);
    expect(allBox(grid).indeterminate).to.equal(false);
    expect((allBox(grid).closest('label') as HTMLElement).textContent).to.equal('Show all columns');
    // No column groups: nothing to expand or collapse, and no button for it.
    expect(fold(grid) === null).to.equal(true);
    expect(area.textContent).to.equal('Pivot modeShow all columns');
    await expect(grid).to.be.accessible();
    grid.columnGroups = groups;
    await settle(grid);
    expect(fold(grid).hidden).to.equal(false);
    expect(fold(grid).textContent).to.equal('Collapse all groups');
    expect(fold(grid).getAttribute('aria-expanded')).to.equal('true');
    await expect(grid).to.be.accessible();
  });

  it('hides every column but one, and shows them all again', async () => {
    const grid = await mountPanel();
    const seen = collect<AeGridColumnVisibilityEventDetail>(grid, 'ae-grid-column-visibility');
    const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    await setAll(grid, false);
    // The grid never hides its last column: the first one stays.
    expect(headers(grid)).to.deep.equal(['ID']);
    expect(grid.view.hidden).to.deep.equal(['name', 'amount', 'joined', 'active', 'city']);
    expect(seen.map((detail) => [detail.columnId, detail.visible, detail.source])).to.deep.equal([
      ['name', false, 'user'],
      ['amount', false, 'user'],
      ['joined', false, 'user'],
      ['active', false, 'user'],
      ['city', false, 'user'],
    ]);
    expect(views[views.length - 1].source).to.equal('user');
    expect(allBox(grid).checked).to.equal(false);
    expect(allBox(grid).indeterminate).to.equal(true);
    expect(live().textContent).to.equal('5 columns hidden');
    expect(items(grid).map((el) => el.getAttribute('aria-checked'))).to.deep.equal([
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    seen.length = 0;
    await setAll(grid, true);
    expect(headers(grid)).to.deep.equal(['ID', 'Name', 'Amount', 'Joined', 'Active', 'City']);
    expect(grid.view.hidden).to.deep.equal([]);
    expect(seen.length).to.equal(5);
    expect(allBox(grid).checked).to.equal(true);
    expect(allBox(grid).indeterminate).to.equal(false);
    expect(live().textContent).to.equal('5 columns shown');
  });

  it('is mixed while some columns are hidden, follows changes made elsewhere, and survives the view', async () => {
    const grid = await mountPanel();
    grid.setColumnVisible('amount', false);
    await settle(grid);
    expect(allBox(grid).indeterminate).to.equal(true);
    expect(allBox(grid).checked).to.equal(false);
    const view = grid.view;
    await setAll(grid, true);
    expect(allBox(grid).checked).to.equal(true);
    grid.view = view;
    await settle(grid);
    expect(allBox(grid).indeterminate).to.equal(true);
    expect(headers(grid)).to.deep.equal(['ID', 'Name', 'Joined', 'Active', 'City']);
  });

  it('acts on the columns a search found', async () => {
    const grid = await mountPanel();
    const box = search(grid);
    box.value = 'a';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(grid);
    expect(labels(grid)).to.deep.equal(['Name', 'Amount', 'Active']);
    await setAll(grid, false);
    expect(headers(grid)).to.deep.equal(['ID', 'Joined', 'City']);
    expect(allBox(grid).checked).to.equal(false);
    expect(allBox(grid).indeterminate).to.equal(false);
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(grid);
    expect(allBox(grid).indeterminate).to.equal(true);
    box.value = 'zzz';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(grid);
    expect(allBox(grid).disabled).to.equal(true);
  });

  it('collapses and expands every column group of the tree', async () => {
    const grid = await mountPanel({ columnGroups: groups });
    expect(labels(grid)).to.deep.equal([
      'Who',
      'ID',
      'Name',
      'Facts',
      'Amount',
      'Status',
      'Joined',
      'Active',
      'City',
    ]);
    fold(grid).click();
    await settle(grid);
    expect(labels(grid)).to.deep.equal(['Who', 'Facts', 'City']);
    expect(item(grid, 'Who').getAttribute('aria-expanded')).to.equal('false');
    expect(item(grid, 'Facts').getAttribute('aria-expanded')).to.equal('false');
    expect(fold(grid).textContent).to.equal('Expand all groups');
    expect(fold(grid).getAttribute('aria-expanded')).to.equal('false');
    expect(live().textContent).to.equal('All column groups collapsed');
    // The header groups of the grid are not collapsed by this: it folds the tree of the panel.
    expect(grid.view.collapsedColumnGroups).to.equal(undefined);
    fold(grid).click();
    await settle(grid);
    expect(labels(grid).length).to.equal(9);
    expect(item(grid, 'Status').getAttribute('aria-expanded')).to.equal('true');
    expect(fold(grid).textContent).to.equal('Collapse all groups');
    expect(live().textContent).to.equal('All column groups expanded');
    // One group closed by hand: the button still collapses the rest.
    (item(grid, 'Who').querySelector('.side-twisty') as HTMLElement).click();
    await settle(grid);
    expect(fold(grid).textContent).to.equal('Collapse all groups');
    fold(grid).click();
    await settle(grid);
    expect(labels(grid)).to.deep.equal(['Who', 'Facts', 'City']);
  });

  it('turns pivot mode on with the row groups and aggregates there are, and off again', async () => {
    const grid = await mountPanel({ group: [{ column: 'city' }], aggregates: { amount: 'sum' } });
    const pivots = collect<AeGridPivotEventDetail>(grid, 'ae-grid-pivot');
    const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    pivotSwitch(grid).click();
    await settle(grid);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('true');
    expect(grid.pivot).to.deep.equal({
      rows: [{ column: 'city' }],
      columns: [],
      values: [{ column: 'amount', aggregate: 'sum' }],
    });
    expect(pivots.length).to.equal(1);
    expect(pivots[0].source).to.equal('user');
    expect(views[views.length - 1]).to.deep.include({ reason: 'pivot', source: 'user' });
    // One row per city and one value column: the sums a reference gives.
    const sums = new Map<string, number>();
    for (const person of data)
      sums.set(person.city, (sums.get(person.city) ?? 0) + (person.amount ?? 0));
    const valueColumn = grid.getPivotColumns().filter((column) => column.kind === 'value')[0];
    expect(valueColumn.column).to.equal('amount');
    expect(grid.rowCount).to.equal(sums.size);
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i) as { data: Record<string, unknown>; pivot: { path: string[] } };
      expect(info.data[valueColumn.id]).to.equal(sums.get(info.pivot.path[0]));
    }
    await expect(grid).to.be.accessible();
    // The view carries the pivot, and assigning it elsewhere turns the switch there.
    const view = grid.view;
    expect(view.pivot).to.deep.equal(grid.pivot);
    pivotSwitch(grid).click();
    await settle(grid);
    expect(grid.pivot).to.equal(null);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('false');
    expect(pivots[pivots.length - 1].pivot).to.equal(null);
    expect(grid.group).to.deep.equal([{ column: 'city' }]);
    expect(grid.getRowKind(0)).to.equal('group');
    grid.view = view;
    await settle(grid);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('true');
    expect(grid.pivot?.rows).to.deep.equal([{ column: 'city' }]);
  });

  it('keeps pivot mode when the last pivot column goes, once the switch turned it on', async () => {
    const grid = await mountPanel({ group: [{ column: 'city' }], aggregates: { amount: 'sum' } });
    pivotSwitch(grid).click();
    await settle(grid);
    const add = zone(grid, 'Pivot columns').querySelector('select') as HTMLSelectElement;
    add.value = 'active';
    add.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid);
    expect(grid.pivot?.columns).to.deep.equal([{ column: 'active' }]);
    (
      zone(grid, 'Pivot columns').querySelector(
        'button[aria-label="Remove Active from Pivot columns"]',
      ) as HTMLElement
    ).click();
    await settle(grid);
    expect(grid.pivot).to.deep.equal({
      rows: [{ column: 'city' }],
      columns: [],
      values: [{ column: 'amount', aggregate: 'sum' }],
    });
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('true');
    expect(zoneItems(grid, 'Pivot columns')).to.deep.equal([]);
    pivotSwitch(grid).click();
    await settle(grid);
    expect(grid.pivot).to.equal(null);
    // Pivot mode that began with a pivot column still ends with the last one.
    const again = zone(grid, 'Pivot columns').querySelector('select') as HTMLSelectElement;
    again.value = 'active';
    again.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('true');
    (
      zone(grid, 'Pivot columns').querySelector(
        'button[aria-label="Remove Active from Pivot columns"]',
      ) as HTMLElement
    ).click();
    await settle(grid);
    expect(grid.pivot).to.equal(null);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('false');
  });

  it('follows a pivot set through the property, and is disabled with rows from a server', async () => {
    const grid = await mountPanel();
    grid.pivot = { rows: [{ column: 'city' }], values: [{ column: 'amount', aggregate: 'sum' }] };
    await settle(grid);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('true');
    grid.pivot = null;
    await settle(grid);
    expect(pivotSwitch(grid).getAttribute('aria-checked')).to.equal('false');
    const served = await mount(
      { columns: peopleColumns, remote: { rowCount: 50 }, sideBar: { open: 'columns' } },
      { width: 900, height: 640 },
    );
    expect(pivotSwitch(served).disabled).to.equal(true);
    expect(pivotSwitch(served).title).to.equal('Rows from a server cannot be pivoted');
    pivotSwitch(served).click();
    await settle(served);
    expect(served.pivot).to.equal(null);
  });

  it('is operated with the keyboard: Tab reaches each control, Space works it', async () => {
    const grid = await mountPanel({ columnGroups: groups });
    pivotSwitch(grid).focus();
    await keyPress('Space');
    await settle(grid);
    expect(grid.pivot).to.not.equal(null);
    expect(root(grid).activeElement === pivotSwitch(grid)).to.equal(true);
    await keyPress('Enter');
    await settle(grid);
    expect(grid.pivot).to.equal(null);
    await keyPress('Tab');
    expect(root(grid).activeElement === allBox(grid)).to.equal(true);
    await keyPress('Space');
    await settle(grid);
    expect(grid.view.hidden?.length).to.equal(5);
    await keyPress('Space');
    await settle(grid);
    expect(grid.view.hidden).to.deep.equal([]);
    await keyPress('Tab');
    expect(root(grid).activeElement === fold(grid)).to.equal(true);
    await keyPress('Enter');
    await settle(grid);
    expect(labels(grid)).to.deep.equal(['Who', 'Facts', 'City']);
    // The control that was used keeps the focus although the panel was brought up to date.
    expect(root(grid).activeElement === fold(grid)).to.equal(true);
    await keyPress('Tab');
    expect(root(grid).activeElement === search(grid)).to.equal(true);
  });

  it('takes its texts from the message table and shows hostile headers as text', async () => {
    const grid = await mountPanel({
      columns: [
        { id: 'a', header: '<img src=x onerror=alert(1)>' },
        { id: 'b', header: 'B' },
      ],
      data: [{ a: 1, b: 2 }],
      columnGroups: [{ id: 'g', header: '<b>G</b>', children: ['a', 'b'] }],
      messages: {
        sideColumns: 'Spalten',
        sidePivotMode: 'Pivot',
        sideAllColumns: 'Alle Spalten',
        sideCollapseAll: 'Alle einklappen',
        sideColumnTools: 'Werkzeuge',
      },
    });
    expect(pivotSwitch(grid).textContent).to.equal('Pivot');
    expect((allBox(grid).closest('label') as HTMLElement).textContent).to.equal('Alle Spalten');
    expect(fold(grid).textContent).to.equal('Alle einklappen');
    expect(tools(grid).getAttribute('aria-label')).to.equal('Werkzeuge');
    expect(labels(grid)).to.deep.equal(['<b>G</b>', '<img src=x onerror=alert(1)>', 'B']);
    expect(root(grid).querySelector('img')).to.equal(null);
    await setAll(grid, false);
    expect(grid.view.hidden).to.deep.equal(['b']);
  });

  it('handles many columns in one go', async () => {
    const columns = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, width: 80 }));
    const grid = await mountPanel({ columns, data: [{ c0: 1 }], rowId: '' });
    const seen = collect<AeGridColumnVisibilityEventDetail>(grid, 'ae-grid-column-visibility');
    await setAll(grid, false);
    expect(seen.length).to.equal(399);
    expect(grid.view.hidden?.length).to.equal(399);
    // The tree stays windowed.
    expect(items(grid).length).to.be.lessThan(60);
    await setAll(grid, true);
    expect(grid.view.hidden).to.deep.equal([]);
  });
});
