import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridView } from '../src/index';
import {
  cell,
  columnar,
  focused,
  headerCells,
  mount,
  nextEvent,
  people,
  peopleColumns,
  press,
  root,
  viewport,
} from './helpers';

const data = people(300);

const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const menuItems = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].map(
    (el) => el,
  );
const itemLabels = (grid: AeGrid) => menuItems(grid).map((el) => el.textContent);
const menuItem = (grid: AeGrid, label: string) =>
  menuItems(grid).find((el) => el.textContent === label) as HTMLElement;
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const menuButton = (grid: AeGrid, columnId: string) =>
  header(grid, columnId).querySelector('[part="header-menu-button"]') as HTMLElement;
const headerIds = (grid: AeGrid) =>
  headerCells(grid).map((el) => el.getAttribute('data-column-id'));
const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;
const activeLabel = (grid: AeGrid) => root(grid).activeElement?.textContent;
const options = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];

function collect(grid: AeGrid, name: string): unknown[] {
  const details: unknown[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent).detail));
  return details;
}

/** Open a column's menu from the keyboard, as a user would. */
async function openMenuByKey(grid: AeGrid, columnId: string): Promise<void> {
  grid.focusCell(-1, columnId);
  press(grid, 'ArrowDown', { altKey: true });
  await grid.whenIdle();
}

async function choose(grid: AeGrid, columnId: string, label: string): Promise<void> {
  await openMenuByKey(grid, columnId);
  menuItem(grid, label).click();
  await grid.whenIdle();
}

function pointer(target: EventTarget, type: string, x: number, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      pointerType: 'mouse',
    }),
  );
}

/** Drag a header from its middle to a client x position, in steps. */
async function dragHeader(grid: AeGrid, columnId: string, toX: number, drop = true) {
  const from = header(grid, columnId).getBoundingClientRect();
  const y = from.top + 10;
  const startX = from.left + from.width / 2;
  pointer(header(grid, columnId), 'pointerdown', startX, y);
  for (let step = 1; step <= 4; step++) {
    pointer(window, 'pointermove', startX + ((toX - startX) * step) / 4, y + 2);
  }
  await grid.whenIdle();
  if (drop) {
    pointer(window, 'pointerup', toX, y + 2);
    await grid.whenIdle();
  }
}

describe('ae-grid column menu', () => {
  it('opens from the keyboard on the active header and follows the menu pattern', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const name = header(grid, 'name');
    expect(name.getAttribute('aria-haspopup')).to.equal('menu');
    expect(name.getAttribute('aria-label')).to.equal('Name');
    expect(name.textContent).to.equal('Name');
    const button = menuButton(grid, 'name');
    expect(button.getAttribute('role')).to.equal('button');
    expect(button.getAttribute('aria-label')).to.equal('Name column menu');
    expect(button.getAttribute('aria-expanded')).to.equal('false');
    expect(button.hasAttribute('tabindex')).to.equal(false);

    grid.focusCell(-1, 'name');
    expect(press(grid, 'ArrowDown', { altKey: true })).to.equal(false);
    const menu = popup(grid) as HTMLElement;
    expect(menu.getAttribute('role')).to.equal('menu');
    expect(menu.getAttribute('aria-label')).to.equal('Name column menu');
    expect(menu.getRootNode()).to.equal(root(grid));
    expect(button.getAttribute('aria-expanded')).to.equal('true');
    expect(itemLabels(grid)).to.deep.equal([
      'Sort ascending',
      'Sort descending',
      'Clear sort',
      'Filter…',
      'Clear filter',
      'Pin left',
      'Pin right',
      'Unpin',
      'Group by this column',
      'Auto-size this column',
      'Auto-size all columns',
      'Hide column',
      'Choose columns…',
      'Reset columns',
    ]);
    expect(menuItem(grid, 'Sort ascending').getAttribute('role')).to.equal('menuitemcheckbox');
    expect(menuItem(grid, 'Sort ascending').getAttribute('aria-checked')).to.equal('false');
    expect(menuItem(grid, 'Clear sort').getAttribute('aria-disabled')).to.equal('true');
    expect(menuItem(grid, 'Filter…').getAttribute('aria-haspopup')).to.equal('dialog');
    expect(root(grid).querySelectorAll('[role="separator"]').length).to.equal(5);

    // Focus is on the first item; arrows wrap; Home and End jump.
    expect(activeLabel(grid)).to.equal('Sort ascending');
    press(grid, 'ArrowDown');
    expect(activeLabel(grid)).to.equal('Sort descending');
    press(grid, 'ArrowUp');
    press(grid, 'ArrowUp');
    expect(activeLabel(grid)).to.equal('Reset columns');
    press(grid, 'ArrowDown');
    expect(activeLabel(grid)).to.equal('Sort ascending');
    press(grid, 'End');
    expect(activeLabel(grid)).to.equal('Reset columns');
    press(grid, 'Home');
    expect(activeLabel(grid)).to.equal('Sort ascending');
    // Type-ahead: a letter moves to the next item starting with it; a quick prefix narrows.
    press(grid, 'p');
    expect(activeLabel(grid)).to.equal('Pin left');
    await new Promise((resolve) => setTimeout(resolve, 700));
    press(grid, 'p');
    expect(activeLabel(grid)).to.equal('Pin right');
    await new Promise((resolve) => setTimeout(resolve, 700));
    press(grid, 'h');
    press(grid, 'i');
    expect(activeLabel(grid)).to.equal('Hide column');
    // The grid's own keys do not act while the menu has focus.
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: 'name' });
    await expect(grid).to.be.accessible();

    expect(press(grid, 'Escape')).to.equal(false);
    expect(popup(grid)).to.equal(null);
    expect(button.getAttribute('aria-expanded')).to.equal('false');
    expect(root(grid).activeElement).to.equal(name);
    expect(grid.sort).to.deep.equal([]);
  });

  it('opens with Shift+F10, the ContextMenu key, a click on the button and a right click', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.focusCell(-1, 'city');
    press(grid, 'F10', { shiftKey: true });
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('City column menu');
    press(grid, 'Tab');
    expect(popup(grid)).to.equal(null);
    expect(root(grid).activeElement).to.equal(header(grid, 'city'));

    press(grid, 'ContextMenu');
    expect(popup(grid)).to.not.equal(null);
    press(grid, 'Escape');

    // The button opens the menu without sorting; pressing it again closes the menu.
    const button = menuButton(grid, 'amount');
    pointer(button, 'pointerdown', 0, 0);
    button.click();
    await grid.whenIdle();
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('Amount column menu');
    expect(grid.sort).to.deep.equal([]);
    expect(grid.activeCell?.columnId).to.equal('amount');
    pointer(button, 'pointerdown', 0, 0);
    button.click();
    expect(popup(grid)).to.equal(null);

    // A press elsewhere closes it and leaves focus alone.
    button.click();
    expect(popup(grid)).to.not.equal(null);
    pointer(document.body, 'pointerdown', 1, 1);
    expect(popup(grid)).to.equal(null);

    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 2,
      clientX: 200,
      clientY: 20,
    });
    header(grid, 'joined').dispatchEvent(event);
    expect(event.defaultPrevented).to.equal(true);
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('Joined column menu');
    // Body cells keep the browser's context menu when the cell context menu is off (it has its
    // own tests in context-menu.test.ts).
    grid.closePopups();
    grid.contextMenu = false;
    const bodyEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    (cell(grid, 0, 2) as HTMLElement).dispatchEvent(bodyEvent);
    expect(bodyEvent.defaultPrevented).to.equal(false);
    expect(popup(grid)).to.equal(null);
  });

  it('keeps focus and stays open when its text or padding is pressed, or the columns are assigned again', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    await openMenuByKey(grid, 'name');
    const menu = popup(grid) as HTMLElement;
    // A real press on something that cannot take focus would move focus to the header cell and
    // close the menu; the popup prevents that default. Controls keep theirs.
    const pressOn = (target: Element) => {
      const event = new MouseEvent('mousedown', {
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(pressOn(root(grid).querySelector('[role="separator"]') as Element)).to.equal(true);
    expect(pressOn(menu)).to.equal(true);
    expect(pressOn(menuItem(grid, 'Pin left'))).to.equal(false);
    expect(pressOn(menuItem(grid, 'Pin left').lastElementChild as Element)).to.equal(false);

    // Assigning equal column definitions rebuilds the header cells; the menu moves along.
    press(grid, 'End');
    grid.columns = [...grid.columns];
    await grid.whenIdle();
    expect(popup(grid)).to.equal(menu);
    expect(menu.parentElement).to.equal(header(grid, 'name'));
    expect(menu.getBoundingClientRect().width).to.be.greaterThan(100);
    expect(activeLabel(grid)).to.equal('Reset columns');
    expect(menuButton(grid, 'name').getAttribute('aria-expanded')).to.equal('true');
    press(grid, 'Escape');
    expect(root(grid).activeElement).to.equal(header(grid, 'name'));
    expect(menuButton(grid, 'name').getAttribute('aria-expanded')).to.equal('false');

    grid.openColumnFilter('name');
    const panel = popup(grid) as HTMLElement;
    expect(pressOn(panel.querySelector('[part="popup-title"]') as Element)).to.equal(true);
    expect(pressOn(panel.querySelector('label span') as Element)).to.equal(true);
    expect(pressOn(panel.querySelector('select') as Element)).to.equal(false);
    expect(pressOn(panel.querySelector('input') as Element)).to.equal(false);
    expect(pressOn(panel.querySelector('button') as Element)).to.equal(false);
    // A column that is gone takes its popup with it.
    grid.columns = peopleColumns.filter((col) => col.id !== 'name');
    await grid.whenIdle();
    expect(popup(grid)).to.equal(null);
  });

  it('stays inside the window, flipping above and to the other side', async () => {
    const grid = await mount(
      { columns: peopleColumns, data, rowId: 'id' },
      { width: 500, height: 200 },
    );
    grid.style.position = 'fixed';
    grid.style.right = '0';
    grid.style.bottom = '0';
    await grid.whenIdle();
    await openMenuByKey(grid, 'joined');
    const rect = (popup(grid) as HTMLElement).getBoundingClientRect();
    expect(rect.width).to.be.greaterThan(100);
    expect(rect.left).to.be.at.least(0);
    expect(rect.top).to.be.at.least(0);
    expect(rect.right).to.be.at.most(document.documentElement.clientWidth);
    expect(rect.bottom).to.be.at.most(document.documentElement.clientHeight);
    // It is drawn on top: the point in its middle is the popup, not a grid cell.
    const hit = root(grid).elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect((popup(grid) as HTMLElement).contains(hit)).to.equal(true);
  });

  it('sorts through the same path as the header', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const sorts = collect(grid, 'ae-grid-sort');
    await choose(grid, 'amount', 'Sort descending');
    expect(sorts).to.deep.equal([
      { sort: [{ column: 'amount', direction: 'desc' }], rowCount: 300, source: 'user' },
    ]);
    expect(header(grid, 'amount').getAttribute('aria-sort')).to.equal('descending');
    expect(root(grid).activeElement).to.equal(header(grid, 'amount'));

    await openMenuByKey(grid, 'amount');
    expect(menuItem(grid, 'Sort descending').getAttribute('aria-checked')).to.equal('true');
    expect(menuItem(grid, 'Clear sort').hasAttribute('aria-disabled')).to.equal(false);
    // Activating with the keyboard: move to "Sort ascending" and press Enter.
    press(grid, 'Home');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'asc' }]);

    // A column that is part of a multi-column sort changes in place.
    grid.sort = [
      { column: 'city', direction: 'asc' },
      { column: 'amount', direction: 'asc' },
    ];
    await grid.whenIdle();
    await choose(grid, 'amount', 'Sort descending');
    expect(grid.sort).to.deep.equal([
      { column: 'city', direction: 'asc' },
      { column: 'amount', direction: 'desc' },
    ]);
    await choose(grid, 'amount', 'Clear sort');
    expect(grid.sort).to.deep.equal([{ column: 'city', direction: 'asc' }]);
    // A disabled item does nothing and keeps the menu open.
    await openMenuByKey(grid, 'amount');
    menuItem(grid, 'Clear sort').click();
    expect(popup(grid)).to.not.equal(null);

    // A column that cannot be sorted or filtered has no such items.
    grid.closePopups();
    grid.columns = [{ id: 'id', sortable: false, filterable: false }, { id: 'name' }];
    await grid.whenIdle();
    await openMenuByKey(grid, 'id');
    expect(itemLabels(grid).slice(0, 3)).to.deep.equal(['Pin left', 'Pin right', 'Unpin']);
  });

  it('pins, unpins and hides with events, view state and focus', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const pins = collect(grid, 'ae-grid-column-pin');
    const visibility = collect(grid, 'ae-grid-column-visibility');
    const views = collect(grid, 'ae-grid-view-change');

    await choose(grid, 'amount', 'Pin left');
    expect(pins).to.deep.equal([
      { columnId: 'amount', pin: 'left', pinned: { left: ['amount'], right: [] }, source: 'user' },
    ]);
    expect(grid.view.pinned).to.deep.equal({ left: ['amount'], right: [] });
    expect(headerIds(grid)[0]).to.equal('amount');
    expect(root(grid).activeElement).to.equal(header(grid, 'amount'));
    expect(live()).to.equal('Amount pinned left');
    expect((views[0] as { reason: string; source: string }).reason).to.equal('column-state');
    expect((views[0] as { reason: string; source: string }).source).to.equal('user');

    await openMenuByKey(grid, 'amount');
    expect(menuItem(grid, 'Pin left').getAttribute('aria-checked')).to.equal('true');
    menuItem(grid, 'Pin right').click();
    await grid.whenIdle();
    expect(grid.view.pinned).to.deep.equal({ left: [], right: ['amount'] });
    expect(headerIds(grid)[5]).to.equal('amount');
    await choose(grid, 'amount', 'Unpin');
    expect(grid.view.pinned).to.deep.equal({ left: [], right: [] });
    expect(pins.length).to.equal(3);
    expect(headerIds(grid)).to.deep.equal(['id', 'name', 'amount', 'joined', 'active', 'city']);

    await choose(grid, 'amount', 'Hide column');
    expect(visibility).to.deep.equal([
      { columnId: 'amount', visible: false, hidden: ['amount'], source: 'user' },
    ]);
    expect(grid.view.hidden).to.deep.equal(['amount']);
    expect(grid.getAttribute('aria-colcount')).to.equal('5');
    // Focus lands on the header that took the hidden column's place.
    expect(root(grid).activeElement).to.equal(header(grid, 'joined'));
    expect(live()).to.equal('Amount hidden');

    // The last visible column cannot be hidden.
    grid.view = { hidden: ['id', 'name', 'amount', 'joined', 'active'] };
    await grid.whenIdle();
    await openMenuByKey(grid, 'city');
    expect(menuItem(grid, 'Hide column').getAttribute('aria-disabled')).to.equal('true');
    grid.closePopups();
    grid.setColumnVisible('city', false);
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['city']);
  });

  it('auto-sizes from the header and the rendered rows, within bounds, and resets', async () => {
    const long = 'a rather long value that needs room '.repeat(2);
    const grid = await mount({
      columns: [
        { id: 'short', header: 'S', width: 300 },
        { id: 'long', header: 'L', width: 60, maxWidth: 250 },
        { id: 'huge', header: 'H', width: 60 },
        { id: 'fixed', header: 'A much longer header than the width', width: 60, resizable: false },
      ],
      data: Array.from({ length: 50 }, (_, i) => ({
        short: `v${i}`,
        long,
        huge: 'x'.repeat(5000),
        fixed: 'f',
      })),
    });
    const resizes = collect(grid, 'ae-grid-column-resize') as Array<{
      columnId: string;
      width: number;
    }>;
    await choose(grid, 'short', 'Auto-size this column');
    const short = grid.view.columnWidths?.short as number;
    expect(short).to.be.lessThan(140);
    expect(short).to.be.at.least(48);
    expect(resizes).to.deep.equal([{ columnId: 'short', width: short, source: 'user' }]);
    expect(header(grid, 'short').getBoundingClientRect().width).to.equal(short);
    // The text fits: the cell does not overflow.
    const first = cell(grid, 0, 1) as HTMLElement;
    expect(first.scrollWidth).to.be.at.most(first.clientWidth);

    await choose(grid, 'short', 'Auto-size all columns');
    const widths = grid.view.columnWidths as Record<string, number>;
    expect(widths.long).to.equal(250); // the column's own maxWidth
    expect(widths.huge).to.equal(800); // the auto-size cap
    expect(widths.fixed).to.equal(60); // not resizable: left alone
    await openMenuByKey(grid, 'fixed');
    expect(menuItem(grid, 'Auto-size this column').getAttribute('aria-disabled')).to.equal('true');
    grid.closePopups();

    grid.autoSizeColumns(['fixed', 'nope', 7 as unknown as string]);
    grid.autoSizeColumns('fixed' as unknown as string[]);
    await grid.whenIdle();
    expect(grid.view.columnWidths?.fixed).to.be.greaterThan(200);
    expect(resizes[resizes.length - 1]).to.deep.include({ columnId: 'fixed', source: 'api' });

    grid.moveColumn('huge', 0);
    grid.setColumnPin('long', 'right');
    grid.setColumnVisible('short', false);
    await grid.whenIdle();
    await choose(grid, 'huge', 'Reset columns');
    expect(grid.view).to.deep.include({
      columnOrder: ['short', 'long', 'huge', 'fixed'],
      columnWidths: { short: 300, long: 60, huge: 60, fixed: 60 },
      pinned: { left: [], right: [] },
      hidden: [],
    });
    expect(live()).to.equal('Columns reset');
    expect(root(grid).activeElement).to.equal(header(grid, 'huge'));
  });
});

describe('ae-grid column order, visibility and pinning from code', () => {
  it('moves, hides and pins with events, before and after rendering', async () => {
    const early = document.createElement('ae-grid') as AeGrid;
    early.columns = peopleColumns;
    early.moveColumn('city', 0);
    early.setColumnVisible('name', false);
    early.setColumnPin('joined', 'right');
    expect(early.view.columnOrder).to.deep.equal([
      'city',
      'id',
      'name',
      'amount',
      'joined',
      'active',
    ]);
    expect(early.view.hidden).to.deep.equal(['name']);
    expect(early.view.pinned).to.deep.equal({ left: [], right: ['joined'] });

    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const moves = collect(grid, 'ae-grid-column-move');
    const visibility = collect(grid, 'ae-grid-column-visibility');
    const pins = collect(grid, 'ae-grid-column-pin');
    const change = nextEvent<{ view: AeGridView; reason: string; source: string }>(
      grid,
      'ae-grid-view-change',
    );
    grid.moveColumn('city', 1);
    await grid.whenIdle();
    const order = ['id', 'city', 'name', 'amount', 'joined', 'active'];
    expect(moves).to.deep.equal([
      { columnId: 'city', fromIndex: 5, toIndex: 1, columnOrder: order, source: 'api' },
    ]);
    expect((await change).detail).to.deep.include({ reason: 'column-state', source: 'api' });
    expect(headerIds(grid)).to.deep.equal(order);
    expect(headerCells(grid).map((el) => el.getAttribute('aria-colindex'))).to.deep.equal([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(cell(grid, 0, 2)?.textContent).to.equal(data[0].city);

    // Clamped indices, and no event for a move to the same place.
    grid.moveColumn('id', 99);
    grid.moveColumn('id', 5);
    grid.moveColumn('name', -3);
    expect(grid.view.columnOrder).to.deep.equal([
      'name',
      'city',
      'amount',
      'joined',
      'active',
      'id',
    ]);
    expect(moves.length).to.equal(3);

    grid.setColumnVisible('amount', false);
    grid.setColumnVisible('amount', false);
    grid.setColumnPin('joined', 'left');
    grid.setColumnPin('joined', 'left');
    await grid.whenIdle();
    expect(visibility).to.deep.equal([
      { columnId: 'amount', visible: false, hidden: ['amount'], source: 'api' },
    ]);
    expect(pins).to.deep.equal([
      { columnId: 'joined', pin: 'left', pinned: { left: ['joined'], right: [] }, source: 'api' },
    ]);
    expect(headerIds(grid)).to.deep.equal(['joined', 'name', 'city', 'active', 'id']);
    grid.setColumnVisible('amount', true);
    grid.setColumnPin('joined', null);
    grid.resetColumns();
    await grid.whenIdle();
    expect(visibility.length).to.equal(2);
    expect(pins.length).to.equal(2);
    expect(headerIds(grid)).to.deep.equal(peopleColumns.map((col) => col.id));
  });

  it('round-trips order, pins, visibility and widths through view', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.moveColumn('city', 0);
    grid.setColumnPin('amount', 'right');
    grid.setColumnPin('name', 'left');
    grid.setColumnVisible('joined', false);
    grid.setColumnWidth('city', 222);
    await grid.whenIdle();
    const saved = JSON.parse(JSON.stringify(grid.view)) as AeGridView;
    expect(saved).to.deep.include({
      columnOrder: ['city', 'id', 'name', 'amount', 'joined', 'active'],
      pinned: { left: ['name'], right: ['amount'] },
      hidden: ['joined'],
    });
    expect(saved.columnWidths?.city).to.equal(222);

    const other = await mount({ columns: peopleColumns, data, rowId: 'id' });
    other.view = saved;
    await other.whenIdle();
    expect(other.view).to.deep.equal(saved);
    expect(headerIds(other)).to.deep.equal(['name', 'city', 'id', 'active', 'amount']);
    expect(headerIds(other)).to.deep.equal(headerIds(grid));
    expect(header(other, 'city').getBoundingClientRect().width).to.equal(222);
  });

  it('ignores hostile arguments without throwing or changing anything', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const before = JSON.stringify(grid.view);
    const events = ['ae-grid-column-move', 'ae-grid-column-visibility', 'ae-grid-column-pin'].map(
      (name) => collect(grid, name),
    );
    const anything = [
      undefined,
      null,
      NaN,
      Infinity,
      -1,
      1e12,
      {},
      [],
      'nope',
      '__proto__',
      () => 1,
    ];
    for (const a of anything) {
      for (const b of anything) {
        grid.moveColumn(a as string, b as number);
        grid.setColumnPin(a as string, b as 'left');
        grid.setColumnVisible(a as string, b as boolean);
      }
      grid.openColumnMenu(a as string);
      grid.openColumnFilter(a as string);
      // Without ids, autoSizeColumns means "all columns".
      if (a !== undefined && a !== null) grid.autoSizeColumns(a as string[]);
      expect(popup(grid)).to.equal(null);
    }
    grid.moveColumn('name', Infinity);
    grid.moveColumn('name', -Infinity);
    grid.setColumnPin('name', 'middle' as 'left');
    await grid.whenIdle();
    expect(grid.view.columnOrder).to.deep.equal([
      'name',
      'id',
      'amount',
      'joined',
      'active',
      'city',
    ]);
    grid.moveColumn('name', 1);
    await grid.whenIdle();
    expect(JSON.stringify(grid.view)).to.equal(before);
    expect(events[1]).to.deep.equal([]);
    expect(events[2]).to.deep.equal([]);
    expect(events[0].length).to.equal(3);
  });
});

describe('ae-grid column reordering', () => {
  it('moves the active header with Ctrl+Shift+Arrow, keeping focus and announcing', async () => {
    const grid = await mount({
      columns: peopleColumns.map((col) =>
        col.id === 'id' ? { ...col, pin: 'left' as const } : col,
      ),
      data,
      rowId: 'id',
    });
    const moves = collect(grid, 'ae-grid-column-move') as Array<{
      source: string;
      toIndex: number;
    }>;
    grid.focusCell(-1, 'amount');
    const amount = header(grid, 'amount');
    expect(press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true })).to.equal(false);
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['id', 'name', 'joined', 'amount', 'active', 'city']);
    expect(moves[0]).to.deep.include({
      columnId: 'amount',
      fromIndex: 2,
      toIndex: 3,
      source: 'user',
    });
    expect(root(grid).activeElement).to.equal(amount);
    expect(focused(grid)).to.deep.equal([1, 4]);
    expect(live()).to.equal('Amount moved to position 4 of 6');

    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    press(grid, 'ArrowLeft', { metaKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['id', 'amount', 'name', 'joined', 'active', 'city']);
    // The pinned region is a boundary: the column stays among the unpinned ones.
    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(headerIds(grid)[1]).to.equal('amount');
    expect(live()).to.equal('Amount is already first');
    expect(moves.length).to.equal(3);
    // A pinned column alone in its region cannot move either.
    grid.focusCell(-1, 'id');
    press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(headerIds(grid)[0]).to.equal('id');
    expect(live()).to.equal('ID is already last');
    // Body cells are not affected by the shortcut: there it extends a cell range to the last
    // column (ranges.test.ts), or does nothing when cell selection is off.
    grid.focusCell(0, 'name');
    expect(press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true })).to.equal(false);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 0, startColumn: 'name', endColumn: 'city' },
    ]);
    grid.cellSelection = 'none';
    expect(press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true })).to.equal(true);
    await grid.whenIdle();
    expect(moves.length).to.equal(3);
    expect(headerIds(grid)).to.deep.equal(['id', 'amount', 'name', 'joined', 'active', 'city']);
  });

  it('follows the visual direction in right-to-left layouts', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.dir = 'rtl';
    await grid.whenIdle();
    grid.focusCell(-1, 'name');
    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(grid.view.columnOrder?.slice(0, 3)).to.deep.equal(['id', 'amount', 'name']);
  });

  it('reorders by dragging a header, with a drop indicator, and does not sort', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const moves = collect(grid, 'ae-grid-column-move');
    const target = header(grid, 'active').getBoundingClientRect();
    await dragHeader(grid, 'name', target.right - 5, false);
    const indicator = root(grid).querySelector('[part="drop-indicator"]') as HTMLElement;
    const ghost = root(grid).querySelector('[part="drag-ghost"]') as HTMLElement;
    expect(ghost.textContent).to.equal('Name');
    expect(indicator.hidden).to.equal(false);
    expect(Math.abs(indicator.getBoundingClientRect().left - target.right)).to.be.lessThan(3);
    pointer(window, 'pointerup', target.right - 5, target.top + 10);
    // The click a browser sends after the drag is not a sort.
    header(grid, 'name').click();
    await grid.whenIdle();
    expect(root(grid).querySelector('[part="drop-indicator"]')).to.equal(null);
    expect(root(grid).querySelector('[part="drag-ghost"]')).to.equal(null);
    expect(headerIds(grid)).to.deep.equal(['id', 'amount', 'joined', 'active', 'name', 'city']);
    expect(moves).to.deep.equal([
      {
        columnId: 'name',
        fromIndex: 1,
        toIndex: 4,
        columnOrder: ['id', 'amount', 'joined', 'active', 'name', 'city'],
        source: 'user',
      },
    ]);
    expect(grid.sort).to.deep.equal([]);
    expect(live()).to.equal('Name moved to position 5 of 6');

    // A press without movement is still a click that sorts.
    pointer(header(grid, 'city'), 'pointerdown', 700, 10);
    pointer(window, 'pointerup', 700, 10);
    header(grid, 'city').click();
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'city', direction: 'asc' }]);

    // Escape cancels a drag.
    await dragHeader(grid, 'id', header(grid, 'city').getBoundingClientRect().right - 4, false);
    expect(root(grid).querySelector('[part="drag-ghost"]')).to.not.equal(null);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root(grid).querySelector('[part="drag-ghost"]')).to.equal(null);
    pointer(window, 'pointerup', 0, 0);
    await grid.whenIdle();
    expect(moves.length).to.equal(1);
  });

  it('keeps a dragged column inside its pinned region and scrolls near the edges', async () => {
    const wide = columnar(100, 30);
    const grid = await mount({
      columns: wide.columns.map((col, i) =>
        i < 2
          ? { ...col, pin: 'left' as const }
          : i === 29
            ? { ...col, pin: 'right' as const }
            : col,
      ),
      data: wide.data,
    });
    // An unpinned column dragged over the pinned ones lands first among the unpinned.
    await dragHeader(grid, 'c4', header(grid, 'c0').getBoundingClientRect().left + 5);
    expect(grid.view.columnOrder?.slice(0, 5)).to.deep.equal(['c0', 'c1', 'c4', 'c2', 'c3']);
    expect(grid.view.pinned).to.deep.equal({ left: ['c0', 'c1'], right: ['c29'] });
    // A pinned column dragged far to the end stays last among its region.
    await dragHeader(grid, 'c0', viewport(grid).getBoundingClientRect().right - 200);
    expect(grid.view.columnOrder?.slice(0, 3)).to.deep.equal(['c1', 'c0', 'c4']);
    expect(grid.view.pinned).to.deep.equal({ left: ['c1', 'c0'], right: ['c29'] });

    // Holding the pointer near the end of the unpinned columns scrolls them.
    const edge = header(grid, 'c29').getBoundingClientRect().left - 10;
    await dragHeader(grid, 'c4', edge, false);
    const start = Date.now();
    while (viewport(grid).scrollLeft < 300 && Date.now() - start < 5000) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    expect(viewport(grid).scrollLeft).to.be.at.least(300);
    pointer(window, 'pointerup', edge, 10);
    await grid.whenIdle();
    const order = grid.view.columnOrder as string[];
    expect(order.indexOf('c4')).to.be.greaterThan(4);
    expect(order[order.length - 1]).to.equal('c29');
    expect(grid.view.pinned?.right).to.deep.equal(['c29']);
  });
});

describe('ae-grid column chooser', () => {
  it('lists every column with a checkbox and shows or hides them', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.setColumnVisible('joined', false);
    await grid.whenIdle();
    const visibility = collect(grid, 'ae-grid-column-visibility');
    grid.focusCell(2, 'name');
    grid.openColumnChooser();
    const dialog = popup(grid) as HTMLElement;
    expect(dialog.getAttribute('role')).to.equal('dialog');
    expect(dialog.getAttribute('aria-label')).to.equal('Choose columns');
    const search = dialog.querySelector('input[type="search"]') as HTMLInputElement;
    expect(root(grid).activeElement).to.equal(search);
    const list = dialog.querySelector('[role="listbox"]') as HTMLElement;
    expect(list.getAttribute('aria-multiselectable')).to.equal('true');
    expect(
      options(grid).map((el) => [el.textContent, el.getAttribute('aria-selected')]),
    ).to.deep.equal([
      ['ID', 'true'],
      ['Name', 'true'],
      ['Amount', 'true'],
      ['Joined', 'false'],
      ['Active', 'true'],
      ['City', 'true'],
    ]);
    expect(dialog.querySelector('[part="popup-note"]')?.textContent).to.equal(
      '5 of 6 columns shown',
    );
    await expect(grid).to.be.accessible();

    // Pointer: clicking an option toggles its column.
    options(grid)[3].click();
    options(grid)[0].click();
    await grid.whenIdle();
    expect(visibility).to.deep.equal([
      { columnId: 'joined', visible: true, hidden: [], source: 'user' },
      { columnId: 'id', visible: false, hidden: ['id'], source: 'user' },
    ]);
    expect(headerIds(grid)).to.deep.equal(['name', 'amount', 'joined', 'active', 'city']);
    expect(popup(grid)).to.equal(dialog);

    // Keyboard: the list is one tab stop with an active option.
    list.focus();
    expect(list.getAttribute('aria-activedescendant')).to.equal(options(grid)[0].id);
    press(grid, 'ArrowDown');
    press(grid, 'ArrowDown');
    expect(list.getAttribute('aria-activedescendant')).to.equal(options(grid)[2].id);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal(['id', 'amount']);
    expect(options(grid)[2].getAttribute('aria-selected')).to.equal('false');
    expect(live()).to.equal('Amount hidden');
    press(grid, 'End');
    expect(list.getAttribute('aria-activedescendant')).to.equal(options(grid)[5].id);
    // The grid's active cell did not move under the popup.
    expect(grid.activeCell).to.deep.include({ rowIndex: 2, columnId: 'name' });

    // Search narrows the list; "show all" then applies to the results.
    search.value = 'a';
    search.dispatchEvent(new Event('input'));
    expect(options(grid).map((el) => el.textContent)).to.deep.equal(['Name', 'Amount', 'Active']);
    const all = dialog.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(all.indeterminate).to.equal(true);
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal(['id']);
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal(['id', 'name', 'amount', 'active']);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    // Hiding everything stops at the last visible column.
    all.click();
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden?.length).to.equal(5);
    expect(headerIds(grid).length).to.equal(1);
    expect(popup(grid)).to.equal(dialog);
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal([]);

    search.focus();
    press(grid, 'Escape');
    expect(popup(grid)).to.equal(null);
    // Focus returns to the grid's active cell (its column was hidden for a while, so the
    // active cell moved to another column of the same row).
    expect(grid.activeCell?.rowIndex).to.equal(2);
    expect(root(grid).activeElement).to.equal(
      grid.getCellElement(2, grid.activeCell?.columnId as string),
    );
  });

  it('stays open and focused when its own column is hidden, and opens from the menu', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    await openMenuByKey(grid, 'name');
    menuItem(grid, 'Choose columns…').click();
    const dialog = popup(grid) as HTMLElement;
    expect(dialog.getAttribute('aria-label')).to.equal('Choose columns');
    const list = dialog.querySelector('[role="listbox"]') as HTMLElement;
    list.focus();
    press(grid, 'ArrowDown');
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal(['name']);
    expect(popup(grid)).to.equal(dialog);
    expect(dialog.isConnected).to.equal(true);
    expect(dialog.getBoundingClientRect().width).to.be.greaterThan(100);
    expect(root(grid).activeElement).to.equal(list);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal([]);
    await expect(grid).to.be.accessible();
  });

  it('stays usable with 500 columns', async () => {
    const wide = columnar(50, 500);
    const grid = await mount({ columns: wide.columns, data: wide.data });
    grid.openColumnChooser();
    const dialog = popup(grid) as HTMLElement;
    const list = dialog.querySelector('[role="listbox"]') as HTMLElement;
    expect(options(grid).length).to.be.lessThan(20);
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('500');
    list.focus();
    press(grid, 'End');
    await grid.whenIdle();
    expect(options(grid).length).to.be.lessThan(20);
    const last = root(grid).getElementById(list.getAttribute('aria-activedescendant') as string);
    expect(last?.textContent).to.equal('C499');
    expect(last?.getAttribute('aria-posinset')).to.equal('500');
    const box = list.getBoundingClientRect();
    const at = (last as HTMLElement).getBoundingClientRect();
    expect(at.top).to.be.at.least(box.top);
    expect(at.bottom).to.be.at.most(box.bottom + 1);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal(['c499']);

    const search = dialog.querySelector('input[type="search"]') as HTMLInputElement;
    search.value = 'c49';
    search.dispatchEvent(new Event('input'));
    expect(options(grid).map((el) => el.textContent)).to.deep.equal(
      ['C49', ...Array.from({ length: 10 }, (_, i) => `C49${i}`)].slice(0, options(grid).length),
    );
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('11');
    // Hide all 500 but one, then show them again: one view change each, bounded DOM throughout.
    search.value = '';
    search.dispatchEvent(new Event('input'));
    const all = dialog.querySelector('input[type="checkbox"]') as HTMLInputElement;
    all.click();
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden?.length).to.equal(499);
    all.click();
    await grid.whenIdle();
    expect(grid.view.hidden).to.deep.equal([]);
    expect(options(grid).length).to.be.lessThan(20);
    expect(popup(grid)).to.equal(dialog);
  });
});
