import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridAggregateChangeEventDetail,
  AeGridFilterEventDetail,
  AeGridPivotEventDetail,
  AeGridSideBar,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { headerCells, mount, nextEvent, people, peopleColumns, root, viewport } from './helpers';

const data = people(300);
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
  root(grid).querySelector<T>(selector);
const all = <T extends HTMLElement = HTMLElement>(grid: AeGrid, selector: string) => [
  ...root(grid).querySelectorAll<T>(selector),
];
const sideBar = (grid: AeGrid) => q(grid, '[part="side-bar"]');
const tabs = (grid: AeGrid) => all<HTMLButtonElement>(grid, '[role="tab"]');
const tab = (grid: AeGrid, name: string) =>
  tabs(grid).find((el) => el.textContent === name) as HTMLButtonElement;
const panel = (grid: AeGrid) => q(grid, '[role="tabpanel"]') as HTMLElement;
const tree = (grid: AeGrid) => q(grid, '[role="tree"]') as HTMLElement;
const items = (grid: AeGrid) =>
  all(grid, '[role="treeitem"]').sort(
    (a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')),
  );
const item = (grid: AeGrid, label: string) =>
  items(grid).find((el) => el.querySelector('.option-label')?.textContent === label) as HTMLElement;
function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}
const labels = (grid: AeGrid) =>
  items(grid).map((el) => el.querySelector('.option-label')?.textContent);
const activeItem = (grid: AeGrid) =>
  q(grid, `#${tree(grid).getAttribute('aria-activedescendant')}`) as HTMLElement;
const zone = (grid: AeGrid, name: string) =>
  q(grid, `[part="side-zone"][aria-label="${name}"]`) as HTMLElement;
const zoneItems = (grid: AeGrid, name: string) =>
  [...zone(grid, name).querySelectorAll('li')].map(
    (el) => el.querySelector('.option-label')?.textContent,
  );
const sections = (grid: AeGrid) => all(grid, '[part="side-section"]').filter((el) => !el.hidden);
const sectionHead = (grid: AeGrid, name: string) =>
  all<HTMLButtonElement>(grid, '[part="side-section-head"]').find(
    (el) => el.querySelector('.option-label')?.textContent === name,
  ) as HTMLButtonElement;
const headers = (grid: AeGrid) =>
  headerCells(grid).map((el) => el.querySelector('[part="header-label"]')?.textContent);
const active = (grid: AeGrid) => root(grid).activeElement;

function key(target: HTMLElement, name: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    }),
  );
}

async function choose(grid: AeGrid, select: HTMLElement, value: string): Promise<void> {
  (select as HTMLSelectElement).value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await grid.whenIdle();
  await wait(0);
}

async function openPanel(grid: AeGrid, name: string): Promise<void> {
  tab(grid, name).click();
  await grid.whenIdle();
  await wait(0);
}

async function warnings(run: () => Promise<void>): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return seen;
}

describe('ae-grid side bar', () => {
  describe('the bar and its tabs', () => {
    it('is off by default and takes room from the rows when on', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      expect(grid.sideBar).to.equal(false);
      expect(sideBar(grid) === null).to.equal(true);
      const width = viewport(grid).clientWidth;
      grid.sideBar = true;
      await grid.whenIdle();
      expect(grid.sideBar).to.deep.equal({
        panels: ['columns', 'filters'],
        open: null,
        position: 'end',
      });
      expect(viewport(grid).clientWidth).to.equal(width - 36);
      const list = q(grid, '[role="tablist"]') as HTMLElement;
      expect(list.getAttribute('aria-orientation')).to.equal('vertical');
      expect(list.getAttribute('aria-label')).to.equal('Tool panels');
      expect(tabs(grid).map((el) => el.textContent)).to.deep.equal(['Columns', 'Filters']);
      expect(tabs(grid).map((el) => el.getAttribute('aria-selected'))).to.deep.equal([
        'false',
        'false',
      ]);
      expect(panel(grid).hidden).to.equal(true);
      // The bar is at the inline end, beside the rows.
      const bar = (sideBar(grid) as HTMLElement).getBoundingClientRect();
      expect(bar.left).to.be.at.least(viewport(grid).getBoundingClientRect().right - 1);
      grid.sideBar = false;
      await grid.whenIdle();
      expect(sideBar(grid) === null).to.equal(true);
      expect(viewport(grid).clientWidth).to.equal(width);
    });

    it('opens and closes a panel from its tab, by pointer and keyboard', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id', sideBar: true });
      const width = viewport(grid).clientWidth;
      const changed = nextEvent<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
      tab(grid, 'Columns').click();
      const detail = (await changed).detail;
      expect(detail.reason).to.equal('side-bar');
      expect(detail.source).to.equal('user');
      expect(detail.view.sideBar).to.deep.equal({ open: 'columns' });
      await grid.whenIdle();
      expect(panel(grid).hidden).to.equal(false);
      expect(panel(grid).getAttribute('aria-labelledby')).to.equal(tab(grid, 'Columns').id);
      expect(tab(grid, 'Columns').getAttribute('aria-selected')).to.equal('true');
      expect(tab(grid, 'Columns').getAttribute('aria-expanded')).to.equal('true');
      expect(tab(grid, 'Columns').getAttribute('aria-controls')).to.equal(panel(grid).id);
      expect(viewport(grid).clientWidth).to.equal(width + 36 - 304);
      expect((grid.sideBar as AeGridSideBar).open).to.equal('columns');
      // Arrow keys move between the tabs; only one is a tab stop.
      expect(active(grid) === tab(grid, 'Columns')).to.equal(true);
      key(tab(grid, 'Columns'), 'ArrowDown');
      expect(active(grid) === tab(grid, 'Filters')).to.equal(true);
      expect(tabs(grid).map((el) => el.tabIndex)).to.deep.equal([-1, 0]);
      key(tab(grid, 'Filters'), 'ArrowDown');
      expect(active(grid) === tab(grid, 'Columns')).to.equal(true);
      key(tab(grid, 'Columns'), 'End');
      expect(active(grid) === tab(grid, 'Filters')).to.equal(true);
      // Activating another tab swaps the panel; activating the open one closes it.
      tab(grid, 'Filters').click();
      await grid.whenIdle();
      expect(q(grid, '.filters-panel') !== null).to.equal(true);
      expect(q(grid, '.columns-panel') === null).to.equal(true);
      expect(grid.view.sideBar).to.deep.equal({ open: 'filters' });
      tab(grid, 'Filters').click();
      await grid.whenIdle();
      expect(panel(grid).hidden).to.equal(true);
      expect('sideBar' in grid.view).to.equal(false);
      expect(viewport(grid).clientWidth).to.equal(width);
      expect(tab(grid, 'Filters').getAttribute('aria-expanded')).to.equal('false');
      // Escape in a panel goes back to its tab.
      await openPanel(grid, 'Columns');
      tree(grid).focus();
      key(tree(grid), 'Escape');
      expect(active(grid) === tab(grid, 'Columns')).to.equal(true);
    });

    it('round-trips the open panel through the view', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id', sideBar: true });
      await openPanel(grid, 'Filters');
      const saved = JSON.parse(JSON.stringify(grid.view));
      expect(saved.sideBar).to.deep.equal({ open: 'filters' });
      const other = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
        view: saved,
      });
      expect((other.sideBar as AeGridSideBar).open).to.equal('filters');
      expect(q(other, '.filters-panel') !== null).to.equal(true);
      expect(JSON.parse(JSON.stringify(other.view))).to.deep.equal(saved);
      // A view without the key goes back to what the property says.
      other.view = {};
      await other.whenIdle();
      expect((other.sideBar as AeGridSideBar).open).to.equal('columns');
      expect('sideBar' in other.view).to.equal(false);
      other.view = { sideBar: { open: null } };
      await other.whenIdle();
      expect((other.sideBar as AeGridSideBar).open).to.equal(null);
      expect(other.view.sideBar).to.deep.equal({ open: null });
    });

    it('takes its settings as data and ignores what it cannot use', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const seen = await warnings(async () => {
        for (const value of [7, 'columns', [], () => 1]) {
          grid.sideBar = value as never;
          await grid.whenIdle();
          expect(grid.sideBar).to.equal(false);
        }
        grid.sideBar = {
          panels: ['filters', 'nope', 'filters', {}, '__proto__'],
          open: 'columns',
          position: 'top',
        } as never;
        await grid.whenIdle();
        expect(grid.sideBar).to.deep.equal({ panels: ['filters'], open: null, position: 'end' });
        expect(tabs(grid).map((el) => el.textContent)).to.deep.equal(['Filters']);
        grid.sideBar = Object.create({ panels: ['filters'], open: 'filters' });
        await grid.whenIdle();
        expect(grid.sideBar).to.deep.equal({
          panels: ['columns', 'filters'],
          open: null,
          position: 'end',
        });
        grid.view = { sideBar: { open: 'constructor' } } as never;
        await grid.whenIdle();
        expect((grid.sideBar as AeGridSideBar).open).to.equal(null);
        grid.view = { sideBar: 'filters' } as never;
        await grid.whenIdle();
        expect((grid.sideBar as AeGridSideBar).open).to.equal(null);
      });
      expect(seen.length).to.be.greaterThan(0);
    });

    it('sits at the inline start when asked, and mirrors right to left', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { position: 'start', open: 'columns' },
      });
      const bar = (sideBar(grid) as HTMLElement).getBoundingClientRect();
      const body = viewport(grid).getBoundingClientRect();
      expect(bar.right).to.be.at.most(body.left + 1);
      // The tabs are at the outer edge.
      expect(tab(grid, 'Columns').getBoundingClientRect().left).to.be.lessThan(
        panel(grid).getBoundingClientRect().left,
      );
      const rtl = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
        dir: 'rtl',
      });
      const rtlBar = (sideBar(rtl) as HTMLElement).getBoundingClientRect();
      expect(rtlBar.right).to.be.at.most(viewport(rtl).getBoundingClientRect().left + 1);
      expect(tab(rtl, 'Columns').getBoundingClientRect().left).to.be.lessThan(
        panel(rtl).getBoundingClientRect().left,
      );
      // Towards the leaves is the left arrow.
      rtl.columnGroups = groups;
      await rtl.whenIdle();
      await wait(0);
      tree(rtl).focus();
      key(tree(rtl), 'Home');
      key(tree(rtl), 'ArrowRight');
      expect(activeItem(rtl).getAttribute('aria-expanded')).to.equal('false');
      key(tree(rtl), 'ArrowLeft');
      expect(activeItem(rtl).getAttribute('aria-expanded')).to.equal('true');
    });

    it('uses the message table', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
      });
      grid.messages = { sideColumns: 'Spalten', sideRowGroups: 'Zeilengruppen' };
      await grid.whenIdle();
      expect(tabs(grid).map((el) => el.textContent)).to.deep.equal(['Spalten', 'Filters']);
      expect(tree(grid).getAttribute('aria-label')).to.equal('Spalten');
      expect(zone(grid, 'Zeilengruppen') !== null).to.equal(true);
      expect((grid.sideBar as AeGridSideBar).open).to.equal('columns');
    });
  });

  describe('columns panel', () => {
    it('lists the columns as a tree and shows or hides them', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
        checkboxSelection: true,
        rowNumbers: true,
        sideBar: { open: 'columns' },
      });
      // The grid's own columns (checkbox, row number) are not listed.
      expect(labels(grid)).to.deep.equal(['ID', 'Name', 'Amount', 'Joined', 'Active', 'City']);
      expect(items(grid).map((el) => el.getAttribute('aria-checked'))).to.deep.equal(
        Array(6).fill('true'),
      );
      expect(item(grid, 'Amount').getAttribute('aria-level')).to.equal('1');
      expect(item(grid, 'Amount').getAttribute('aria-posinset')).to.equal('3');
      expect(item(grid, 'Amount').getAttribute('aria-setsize')).to.equal('6');
      tree(grid).focus();
      expect(activeItem(grid) === item(grid, 'ID')).to.equal(true);
      key(tree(grid), 'ArrowDown');
      key(tree(grid), 'ArrowDown');
      expect(activeItem(grid) === item(grid, 'Amount')).to.equal(true);
      const sources: string[] = [];
      grid.addEventListener('ae-grid-column-visibility', (event) => {
        sources.push((event as CustomEvent).detail.source);
      });
      key(tree(grid), ' ');
      await grid.whenIdle();
      expect(sources).to.deep.equal(['user']);
      expect(item(grid, 'Amount').getAttribute('aria-checked')).to.equal('false');
      expect(grid.view.hidden).to.deep.equal(['amount']);
      expect(headers(grid).includes('Amount')).to.equal(false);
      // Focus and the active item stay where they were.
      expect(active(grid) === tree(grid)).to.equal(true);
      expect(activeItem(grid) === item(grid, 'Amount')).to.equal(true);
      // A click toggles too.
      item(grid, 'Amount').click();
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal([]);
      // A change made elsewhere shows in the panel.
      grid.setColumnVisible('city', false);
      await grid.whenIdle();
      await wait(0);
      expect(item(grid, 'City').getAttribute('aria-checked')).to.equal('false');
      // The last visible column stays.
      for (const name of ['ID', 'Name', 'Amount', 'Joined', 'Active']) item(grid, name).click();
      await grid.whenIdle();
      expect(
        items(grid).filter((el) => el.getAttribute('aria-checked') === 'true').length,
      ).to.equal(1);
      key(tree(grid), 'Home');
      key(tree(grid), 'End');
      expect(activeItem(grid) === item(grid, 'City')).to.equal(true);
    });

    it('searches', async () => {
      // Tall enough for the windowed tree to hold every column above the three zones.
      const grid = await mount(
        {
          columns: peopleColumns,
          data,
          rowId: 'id',
          columnGroups: groups,
          sideBar: { open: 'columns' },
        },
        { width: 800, height: 560 },
      );
      const search = q<HTMLInputElement>(grid, '.columns-panel input[type="search"]');
      (search as HTMLInputElement).value = 'A';
      (search as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      // Matching columns with the headings above them.
      expect(labels(grid)).to.deep.equal(['Who', 'Name', 'Facts', 'Amount', 'Status', 'Active']);
      (search as HTMLInputElement).value = 'zzz';
      (search as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      expect(labels(grid)).to.deep.equal([]);
      expect(tree(grid).hasAttribute('aria-activedescendant')).to.equal(false);
      (search as HTMLInputElement).value = '';
      (search as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      expect(labels(grid).length).to.equal(9);
    });

    it('shows column groups as branches', async () => {
      const grid = await mount(
        {
          columns: peopleColumns,
          data,
          rowId: 'id',
          columnGroups: groups,
          sideBar: { open: 'columns' },
        },
        { width: 800, height: 560 },
      );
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
      expect(items(grid).map((el) => el.getAttribute('aria-level'))).to.deep.equal([
        '1',
        '2',
        '2',
        '1',
        '2',
        '2',
        '3',
        '3',
        '1',
      ]);
      expect(item(grid, 'Facts').getAttribute('aria-expanded')).to.equal('true');
      expect(item(grid, 'Status').getAttribute('aria-setsize')).to.equal('2');
      expect(item(grid, 'City').getAttribute('aria-posinset')).to.equal('3');
      tree(grid).focus();
      key(tree(grid), 'End');
      key(tree(grid), 'ArrowUp');
      expect(activeItem(grid) === item(grid, 'Active')).to.equal(true);
      // Left goes to the parent, then collapses it; right expands and enters.
      key(tree(grid), 'ArrowLeft');
      expect(activeItem(grid) === item(grid, 'Status')).to.equal(true);
      key(tree(grid), 'ArrowLeft');
      expect(item(grid, 'Status').getAttribute('aria-expanded')).to.equal('false');
      expect(labels(grid).includes('Joined')).to.equal(false);
      key(tree(grid), 'ArrowRight');
      expect(item(grid, 'Status').getAttribute('aria-expanded')).to.equal('true');
      key(tree(grid), 'ArrowRight');
      expect(activeItem(grid) === item(grid, 'Joined')).to.equal(true);
      // Space on a heading hides or shows all its columns.
      key(tree(grid), 'ArrowLeft');
      key(tree(grid), ' ');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal(['joined', 'active']);
      expect(item(grid, 'Status').getAttribute('aria-checked')).to.equal('false');
      expect(item(grid, 'Facts').getAttribute('aria-checked')).to.equal('mixed');
      key(tree(grid), 'Enter');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal([]);
      // The twisty collapses by pointer.
      (item(grid, 'Who').querySelector('.side-twisty') as HTMLElement).click();
      expect(item(grid, 'Who').getAttribute('aria-expanded')).to.equal('false');
      expect(grid.view.hidden).to.deep.equal([]);
    });

    it('reorders columns with the keyboard and by dragging', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
      });
      tree(grid).focus();
      key(tree(grid), 'ArrowDown');
      const moves: unknown[] = [];
      grid.addEventListener('ae-grid-column-move', (event) =>
        moves.push((event as CustomEvent).detail.source),
      );
      key(tree(grid), 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      expect(moves).to.deep.equal(['user']);
      expect(grid.view.columnOrder).to.deep.equal([
        'id',
        'amount',
        'name',
        'joined',
        'active',
        'city',
      ]);
      expect(labels(grid).slice(0, 3)).to.deep.equal(['ID', 'Amount', 'Name']);
      expect(headers(grid).slice(0, 3)).to.deep.equal(['ID', 'Amount', 'Name']);
      // The moved column is still the active item, and the tree still has the focus.
      expect(activeItem(grid) === item(grid, 'Name')).to.equal(true);
      expect(active(grid) === tree(grid)).to.equal(true);
      key(tree(grid), 'ArrowUp', { altKey: true });
      key(tree(grid), 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(grid.view.columnOrder?.[0]).to.equal('name');
      // At the edge nothing moves.
      key(tree(grid), 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(moves.length).to.equal(3);
      // Dragging the grip of City above Amount.
      const grip = item(grid, 'City').querySelector('.side-grip') as HTMLElement;
      const target = item(grid, 'Amount').getBoundingClientRect();
      const pointer = (type: string, x: number, y: number) =>
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          cancelable: true,
          pointerId: 1,
          clientX: x,
          clientY: y,
          button: 0,
        });
      grip.dispatchEvent(pointer('pointerdown', 0, 0));
      tree(grid).dispatchEvent(pointer('pointermove', target.left + 20, target.top + 4));
      expect((q(grid, '.side-drop') as HTMLElement).hidden).to.equal(false);
      tree(grid).dispatchEvent(pointer('pointerup', target.left + 20, target.top + 4));
      await grid.whenIdle();
      expect(grid.view.columnOrder).to.deep.equal([
        'name',
        'id',
        'city',
        'amount',
        'joined',
        'active',
      ]);
      expect((q(grid, '.side-drop') as HTMLElement).hidden).to.equal(true);
      expect(moves.length).to.equal(4);
    });

    it('drives the row groups', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
      });
      const add = () => zone(grid, 'Row groups').querySelector('select') as HTMLSelectElement;
      expect(zoneItems(grid, 'Row groups')).to.deep.equal([]);
      const grouped = nextEvent<{ group: unknown; source: string }>(grid, 'ae-grid-group');
      await choose(grid, add(), 'city');
      const detail = (await grouped).detail;
      expect(detail.source).to.equal('user');
      expect(detail.group).to.deep.equal([{ column: 'city' }]);
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['City']);
      // The grouped column is no longer offered, and focus is on the control that added it.
      expect([...add().options].map((option) => option.value).includes('city')).to.equal(false);
      expect(active(grid) === add()).to.equal(true);
      await choose(grid, add(), 'active');
      expect(grid.group).to.deep.equal([{ column: 'city' }, { column: 'active' }]);
      expect(grid.getRowKind(0)).to.equal('group');
      const button = (label: string) =>
        zone(grid, 'Row groups').querySelector(
          `button[aria-label="${label}"]`,
        ) as HTMLButtonElement;
      expect(button('Move City up').disabled).to.equal(true);
      button('Move Active up').click();
      await grid.whenIdle();
      await wait(0);
      expect(grid.group).to.deep.equal([{ column: 'active' }, { column: 'city' }]);
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['Active', 'City']);
      // Focus stays on a move button of the same column.
      expect(active(grid) === button('Move Active down')).to.equal(true);
      button('Remove Active from Row groups').click();
      await grid.whenIdle();
      await wait(0);
      expect(grid.group).to.deep.equal([{ column: 'city' }]);
      expect(active(grid) === add()).to.equal(true);
      // A group set elsewhere shows up.
      grid.group = [{ column: 'name' }];
      await grid.whenIdle();
      await wait(0);
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['Name']);
      // Dropping a dragged column on the zone groups by it.
      const grip = item(grid, 'Joined').querySelector('.side-grip') as HTMLElement;
      const box = zone(grid, 'Row groups').getBoundingClientRect();
      const pointer = (type: string, x: number, y: number) =>
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          clientX: x,
          clientY: y,
        });
      grip.dispatchEvent(pointer('pointerdown', 0, 0));
      tree(grid).dispatchEvent(pointer('pointermove', box.left + 10, box.top + 6));
      tree(grid).dispatchEvent(pointer('pointerup', box.left + 10, box.top + 6));
      await grid.whenIdle();
      expect(grid.group).to.deep.equal([{ column: 'name' }, { column: 'joined' }]);
      // Tree data has no row groups.
      grid.group = [];
      grid.tree = { parentField: 'city' };
      await grid.whenIdle();
      await wait(0);
      expect(zone(grid, 'Row groups').querySelector('select') === null).to.equal(true);
      expect(zone(grid, 'Row groups').textContent).to.contain('cannot be grouped');
    });

    it('sets the aggregate of a column', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        group: [{ column: 'city' }],
        sideBar: { open: 'columns' },
      });
      const add = () => zone(grid, 'Values').querySelector('[data-k="values:add"]') as HTMLElement;
      const changed = nextEvent<AeGridAggregateChangeEventDetail>(grid, 'ae-grid-aggregate-change');
      await choose(grid, add(), 'amount');
      expect((await changed).detail).to.deep.equal({
        columnId: 'amount',
        aggregate: 'sum',
        source: 'user',
      });
      // The choice is view state (`grid.aggregates`), as from the column menu; the column
      // definitions are not touched.
      expect(grid.aggregates).to.deep.equal({ amount: 'sum' });
      expect(grid.view.aggregates).to.deep.equal({ amount: 'sum' });
      expect(grid.columns === peopleColumns).to.equal(true);
      expect('aggregate' in peopleColumns[2]).to.equal(false);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Amount']);
      const oslo = data.filter((row) => row.city === 'Kyiv');
      const sum = oslo.reduce((total, row) => total + (row.amount ?? 0), 0);
      const first = grid.getRow(0) as unknown as { group: { aggregates: Record<string, unknown> } };
      expect(first.group.aggregates.amount).to.equal(sum);
      const pick = () =>
        zone(grid, 'Values').querySelector(
          '[aria-label="Aggregate of Amount"]',
        ) as HTMLSelectElement;
      expect([...pick().options].map((option) => option.value)).to.deep.equal([
        'sum',
        'avg',
        'min',
        'max',
        'count',
        'countDistinct',
        'first',
        'last',
      ]);
      await choose(grid, pick(), 'max');
      expect(grid.aggregates.amount).to.equal('max');
      expect(active(grid) === pick()).to.equal(true);
      // A text column has no sum.
      await choose(grid, add(), 'name');
      expect(grid.aggregates.name).to.equal('count');
      const ofName = zone(grid, 'Values').querySelector(
        '[aria-label="Aggregate of Name"]',
      ) as HTMLSelectElement;
      expect([...ofName.options].map((option) => option.value).includes('sum')).to.equal(false);
      // The column order, widths and hidden columns are not touched.
      grid.setColumnVisible('joined', false);
      await grid.whenIdle();
      (
        zone(grid, 'Values').querySelector(
          'button[aria-label="Remove Amount from Values"]',
        ) as HTMLElement
      ).click();
      await grid.whenIdle();
      await wait(0);
      expect(grid.aggregates.amount ?? null).to.equal(null);
      expect(grid.aggregates.name).to.equal('count');
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Name']);
      expect(grid.view.hidden).to.deep.equal(['joined']);
      expect(grid.group).to.deep.equal([{ column: 'city' }]);
    });

    it('drives grid.pivot from the three zones, and leaves pivot mode with the last pivot column', async () => {
      const grid = await mount(
        {
          columns: peopleColumns,
          data,
          rowId: 'id',
          group: [{ column: 'city' }],
          aggregates: { amount: 'sum' },
          sideBar: { open: 'columns' },
        },
        { width: 900, height: 640 },
      );
      const pivots = collect<AeGridPivotEventDetail>(grid, 'ae-grid-pivot');
      const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
      const aggregateChanges = collect(grid, 'ae-grid-aggregate-change');
      const select = (name: string) => zone(grid, name).querySelector('select') as HTMLElement;
      expect(zoneItems(grid, 'Pivot columns')).to.deep.equal([]);
      // The first pivot column: pivot mode, with the group levels as rows and the aggregates as values.
      await choose(grid, select('Pivot columns'), 'active');
      await grid.whenIdle();
      expect(grid.pivot).to.deep.equal({
        rows: [{ column: 'city' }],
        columns: [{ column: 'active' }],
        values: [{ column: 'amount', aggregate: 'sum' }],
      });
      expect(pivots[pivots.length - 1].source).to.equal('user');
      expect(views[views.length - 1]).to.deep.include({ reason: 'pivot', source: 'user' });
      expect(grid.getPivotColumns().some((column) => column.kind === 'value')).to.equal(true);
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['City']);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Amount']);
      expect(zoneItems(grid, 'Pivot columns')).to.deep.equal(['Active']);
      // A column is a row group or a pivot column, not both.
      const offered = (name: string) =>
        [...(select(name) as HTMLSelectElement).options].map((option) => option.value);
      expect(offered('Row groups')).to.not.include('active');
      expect(offered('Pivot columns')).to.not.include('city');
      await expect(grid).to.be.accessible();

      // The zones edit the pivot now: rows, values and columns.
      await choose(grid, select('Row groups'), 'joined');
      await choose(grid, select('Pivot columns'), 'id');
      await choose(
        grid,
        zone(grid, 'Values').querySelector('[aria-label="Aggregate of Amount"]') as HTMLElement,
        'max',
      );
      await choose(
        grid,
        zone(grid, 'Values').querySelector('[data-k="values:add"]') as HTMLElement,
        'name',
      );
      await grid.whenIdle();
      expect(grid.pivot).to.deep.equal({
        rows: [{ column: 'city' }, { column: 'joined' }],
        columns: [{ column: 'active' }, { column: 'id' }],
        values: [
          { column: 'amount', aggregate: 'max' },
          { column: 'name', aggregate: 'count' },
        ],
      });
      (
        zone(grid, 'Pivot columns').querySelector('button[aria-label="Move ID up"]') as HTMLElement
      ).click();
      await grid.whenIdle();
      expect(grid.pivot?.columns).to.deep.equal([{ column: 'id' }, { column: 'active' }]);
      // The group levels and the aggregates of the rows were not touched, and no column's
      // aggregate changed.
      expect(grid.group).to.deep.equal([{ column: 'city' }]);
      expect(grid.aggregates).to.deep.equal({ amount: 'sum' });
      expect(aggregateChanges).to.deep.equal([]);

      // Removing the pivot columns, down to the last one: the rows are back as they were.
      for (const name of ['ID', 'Active']) {
        (
          zone(grid, 'Pivot columns').querySelector(
            `button[aria-label="Remove ${name} from Pivot columns"]`,
          ) as HTMLElement
        ).click();
        await grid.whenIdle();
      }
      expect(grid.pivot).to.equal(null);
      expect(pivots[pivots.length - 1].pivot).to.equal(null);
      expect(grid.getRowKind(0)).to.equal('group');
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['City']);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Amount']);
      expect(zoneItems(grid, 'Pivot columns')).to.deep.equal([]);
      expect(grid.columns === peopleColumns).to.equal(true);
    });

    it('says that rows from a server cannot be pivoted', async () => {
      const grid = await mount({
        columns: peopleColumns,
        rowId: 'id',
        remote: { rowCount: 100 },
        sideBar: { open: 'columns' },
      });
      expect(zone(grid, 'Pivot columns').querySelector('select') === null).to.equal(true);
      expect(zone(grid, 'Pivot columns').textContent).to.contain('cannot be pivoted');
    });
  });

  describe('filters panel', () => {
    it('has a section per filterable column that holds the filter panel', async () => {
      const columns = peopleColumns.map((column) =>
        column.id === 'joined' ? { ...column, filterable: false } : column,
      );
      const grid = await mount({ columns, data, rowId: 'id', sideBar: { open: 'filters' } });
      expect(
        sections(grid).map((el) => el.querySelector('.option-label')?.textContent),
      ).to.deep.equal(['ID', 'Name', 'Amount', 'Active', 'City']);
      const head = sectionHead(grid, 'Amount');
      expect(head.getAttribute('aria-expanded')).to.equal('false');
      head.click();
      expect(head.getAttribute('aria-expanded')).to.equal('true');
      const body = q(grid, `#${head.getAttribute('aria-controls')}`) as HTMLElement;
      expect(body.hidden).to.equal(false);
      expect(body.getAttribute('role')).to.equal('group');
      expect(body.getAttribute('aria-labelledby')).to.equal(head.id);
      // The same panel as the column menu's.
      expect(body.querySelector('[part="filter-panel"]') !== null).to.equal(true);
      const [mode, op] = [...body.querySelectorAll('select')];
      expect(mode.value).to.equal('condition');
      op.value = 'gt';
      op.dispatchEvent(new Event('change', { bubbles: true }));
      const value = body.querySelector('input[type="number"]') as HTMLInputElement;
      const filtered = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      value.focus();
      value.value = '30';
      value.dispatchEvent(new Event('input', { bubbles: true }));
      value.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      const detail = (await filtered).detail;
      expect(detail.source).to.equal('user');
      expect(detail.filters).to.deep.equal({ amount: { kind: 'number', op: 'gt', value: 30 } });
      expect(grid.rowCount).to.equal(data.filter((row) => (row.amount ?? -99) > 30).length);
      await grid.whenIdle();
      await wait(0);
      // The control being used is still there, with the focus.
      expect(active(grid) === value).to.equal(true);
      // The section says that it filters, in its name too.
      expect(head.parentElement?.classList.contains('filtered')).to.equal(true);
      expect(head.getAttribute('aria-label')).to.equal('Amount, filtered: > 30');
      expect(q(grid, '.filters-panel [role="status"]')?.textContent).to.equal('1 column filtered');
      // Closing with the panel's own button goes back to the heading.
      const close = [...body.querySelectorAll('button')].find((el) => el.textContent === 'Close');
      (close as HTMLElement).click();
      expect(head.getAttribute('aria-expanded')).to.equal('false');
      expect(active(grid) === head).to.equal(true);
      expect(body.childElementCount).to.equal(0);
    });

    it('follows filters set elsewhere, searches and clears all', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'filters' },
      });
      sectionHead(grid, 'Name').click();
      grid.filters = {
        name: { kind: 'text', op: 'startsWith', value: 'a' },
        city: { kind: 'set', values: ['Oslo'] },
      };
      await grid.whenIdle();
      await wait(0);
      expect(sectionHead(grid, 'City').getAttribute('aria-label')).to.equal(
        'City, filtered: one value selected',
      );
      expect(q(grid, '.filters-panel [role="status"]')?.textContent).to.equal('2 columns filtered');
      // The open section shows the new filter.
      const body = q(
        grid,
        `#${sectionHead(grid, 'Name').getAttribute('aria-controls')}`,
      ) as HTMLElement;
      expect(body.querySelectorAll('select')[1].value).to.equal('startsWith');
      expect((body.querySelector('input[type="text"]') as HTMLInputElement).value).to.equal('a');
      // Arrow keys move between the headings; one of them is a tab stop.
      const heads = all<HTMLButtonElement>(grid, '[part="side-section-head"]');
      expect(heads.filter((el) => el.tabIndex === 0).length).to.equal(1);
      heads[0].focus();
      key(heads[0], 'ArrowDown');
      expect(active(grid) === heads[1]).to.equal(true);
      expect(heads.map((el) => el.tabIndex)).to.deep.equal([-1, 0, -1, -1, -1, -1]);
      key(heads[1], 'End');
      expect(active(grid) === heads[5]).to.equal(true);
      key(heads[5], 'Home');
      expect(active(grid) === heads[0]).to.equal(true);
      // Search.
      const search = q<HTMLInputElement>(grid, '.filters-panel input[type="search"]');
      (search as HTMLInputElement).value = 'ci';
      (search as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      expect(
        sections(grid).map((el) => el.querySelector('.option-label')?.textContent),
      ).to.deep.equal(['City']);
      expect(sectionHead(grid, 'City').tabIndex).to.equal(0);
      // Clear all.
      const clear = [
        ...(panel(grid).querySelectorAll('button') as NodeListOf<HTMLButtonElement>),
      ].find((el) => el.textContent === 'Clear all') as HTMLButtonElement;
      expect(clear.disabled).to.equal(false);
      const filtered = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      clear.click();
      expect((await filtered).detail.filters).to.deep.equal({});
      await grid.whenIdle();
      await wait(0);
      expect(clear.disabled).to.equal(true);
      expect(grid.rowCount).to.equal(300);
      expect(sectionHead(grid, 'City').hasAttribute('aria-label')).to.equal(false);
      expect(active(grid) === search).to.equal(true);
    });

    it('opens the advanced filter builder', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'filters' },
      });
      const button = [...panel(grid).querySelectorAll('button')].find(
        (el) => el.textContent === 'Advanced filter…',
      ) as HTMLButtonElement;
      button.click();
      const dialog = q(grid, '[part~="advanced-filter-popup"]') as HTMLElement;
      expect(dialog.getAttribute('role')).to.equal('dialog');
      await expect(grid).to.be.accessible();
      grid.closeAdvancedFilter();
    });
  });

  describe('many columns', () => {
    it('stays small in the DOM and reachable by keyboard with 500 columns', async () => {
      const columns = Array.from({ length: 500 }, (_, index) => ({
        id: `c${index}`,
        header: `Column ${index}`,
        type: 'number' as const,
        width: 90,
      }));
      const rows = Array.from({ length: 50 }, (_, r) => {
        const row: Record<string, number> = {};
        for (let c = 0; c < 500; c++) row[`c${c}`] = r * c;
        return row;
      });
      const grid = await mount({
        columns,
        data: rows,
        columnGroups: [
          { id: 'low', header: 'Low', children: columns.slice(0, 250).map((column) => column.id) },
        ],
        sideBar: { open: 'columns' },
      });
      expect(all(grid, '[role="treeitem"]').length).to.be.lessThan(40);
      expect(items(grid)[0].getAttribute('aria-setsize')).to.equal('251');
      tree(grid).focus();
      key(tree(grid), 'End');
      expect(activeItem(grid).textContent).to.equal('Column 499');
      expect(activeItem(grid).getAttribute('aria-posinset')).to.equal('251');
      expect(all(grid, '[role="treeitem"]').length).to.be.lessThan(40);
      // The active item is on screen.
      const box = tree(grid).getBoundingClientRect();
      const at = activeItem(grid).getBoundingClientRect();
      expect(at.top).to.be.at.least(box.top - 1);
      expect(at.bottom).to.be.at.most(box.bottom + 1);
      key(tree(grid), ' ');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal(['c499']);
      key(tree(grid), 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(grid.view.columnOrder?.slice(-2)).to.deep.equal(['c499', 'c498']);
      // Scrolling the tree far away keeps the active item in the DOM.
      tree(grid).scrollTop = 0;
      tree(grid).dispatchEvent(new Event('scroll'));
      expect(activeItem(grid).textContent).to.equal('Column 499');
      // Search goes through all of them.
      const search = q<HTMLInputElement>(grid, '.columns-panel input[type="search"]');
      (search as HTMLInputElement).value = 'column 37';
      (search as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      expect(labels(grid).slice(0, 4)).to.deep.equal([
        'Low',
        'Column 37',
        'Column 370',
        'Column 371',
      ]);
      // One match inside the group, ten beside it.
      expect(items(grid)[1].getAttribute('aria-setsize')).to.equal('1');
      expect(items(grid)[2].getAttribute('aria-setsize')).to.equal('11');
      expect(tree(grid).scrollHeight).to.equal(12 * 28);
      // The filters panel: 500 sections, one tab stop among their headings.
      await openPanel(grid, 'Filters');
      const heads = all<HTMLButtonElement>(grid, '[part="side-section-head"]');
      expect(heads.length).to.equal(500);
      expect(heads.filter((el) => el.tabIndex === 0).length).to.equal(1);
      expect(all(grid, '[part="filter-panel"]').length).to.equal(0);
      heads[0].focus();
      key(heads[0], 'End');
      expect(active(grid) === heads[499]).to.equal(true);
    });
  });

  describe('leaving and entering the document', () => {
    it('keeps working after the grid was removed and inserted again', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        sideBar: { open: 'columns' },
      });
      tree(grid).focus();
      key(tree(grid), ' ');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal(['id']);
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      const counts: Record<string, number> = {};
      const names = [
        'ae-grid-column-visibility',
        'ae-grid-column-move',
        'ae-grid-view-change',
        'ae-grid-group',
        'ae-grid-filter',
        'ae-grid-aggregate-change',
      ];
      for (const name of names) {
        counts[name] = 0;
        grid.addEventListener(name, () => counts[name]++);
      }
      // The tree: keyboard.
      tree(grid).focus();
      key(tree(grid), ' ');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal([]);
      expect(counts['ae-grid-column-visibility']).to.equal(1);
      key(tree(grid), 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      expect(counts['ae-grid-column-move']).to.equal(1);
      expect(labels(grid).slice(0, 2)).to.deep.equal(['Name', 'ID']);
      // The zones.
      await choose(grid, zone(grid, 'Row groups').querySelector('select') as HTMLElement, 'city');
      expect(counts['ae-grid-group']).to.equal(1);
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['City']);
      await choose(
        grid,
        zone(grid, 'Values').querySelector('[data-k="values:add"]') as HTMLElement,
        'amount',
      );
      expect(counts['ae-grid-aggregate-change']).to.equal(1);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Amount']);
      // The tabs and the filters panel.
      const before = counts['ae-grid-view-change'];
      await openPanel(grid, 'Filters');
      expect(counts['ae-grid-view-change']).to.equal(before + 1);
      sectionHead(grid, 'City').click();
      const body = q(grid, `#${sectionHead(grid, 'City').getAttribute('aria-controls')}`);
      const value = body?.querySelector('input[type="text"]') as HTMLInputElement;
      value.value = 'os';
      value.dispatchEvent(new Event('input', { bubbles: true }));
      value.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await grid.whenIdle();
      await wait(0);
      expect(counts['ae-grid-filter']).to.equal(1);
      expect(grid.filters).to.deep.equal({ city: { kind: 'text', op: 'contains', value: 'os' } });
      expect(sectionHead(grid, 'City').getAttribute('aria-label')).to.equal(
        'City, filtered: contains "os"',
      );
    });
  });

  describe('accessibility', () => {
    it('passes axe closed, with each panel open, and while grouped', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        columnGroups: groups,
        sideBar: true,
      });
      await expect(grid).to.be.accessible();
      await openPanel(grid, 'Columns');
      tree(grid).focus();
      await expect(grid).to.be.accessible();
      grid.group = [{ column: 'city' }];
      grid.columns = peopleColumns.map((column) =>
        column.id === 'amount' ? { ...column, aggregate: 'sum' as const } : column,
      );
      await grid.whenIdle();
      await wait(0);
      expect(grid.getAttribute('role')).to.equal('treegrid');
      expect(zoneItems(grid, 'Row groups')).to.deep.equal(['City']);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Amount']);
      await expect(grid).to.be.accessible();
      await openPanel(grid, 'Filters');
      grid.filters = { name: { kind: 'text', op: 'contains', value: 'a' } };
      await grid.whenIdle();
      sectionHead(grid, 'Name').click();
      sectionHead(grid, 'Active').click();
      await wait(50);
      await expect(grid).to.be.accessible();
      // With the advanced filter bar as well.
      grid.advancedFilterBar = true;
      await grid.whenIdle();
      await expect(grid).to.be.accessible();
      const bar = (q(grid, '[part="advanced-filter-bar"]') as HTMLElement).getBoundingClientRect();
      const side = (sideBar(grid) as HTMLElement).getBoundingClientRect();
      expect(side.top).to.be.at.least(bar.bottom - 1);
    });
  });
});
