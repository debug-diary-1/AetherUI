import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridContextMenuActionEventDetail,
  AeGridContextMenuEventDetail,
} from '../src/index';
import { cell, columnar, mount, nextEvent, people, peopleColumns, press, root } from './helpers';
import { keyPress, mouseClick, mouseMove, pause, touchEnd, touchStart } from './input';

const data = people(300);

const menus = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="menu"]')];
const contextMenu = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part~="context-menu"]');
const isOpen = (grid: AeGrid) => contextMenu(grid) !== null;
const items = (scope: ParentNode) =>
  [...scope.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].filter(
    (el) => el.closest('[role="menu"]') === scope,
  );
const labelOf = (el: Element) => el.querySelector('.menu-label')?.textContent ?? '';
const labels = (grid: AeGrid) => items(contextMenu(grid) as HTMLElement).map(labelOf);
const item = (grid: AeGrid, label: string) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].find(
    (el) => labelOf(el) === label,
  ) as HTMLElement;
const disabled = (grid: AeGrid, label: string) =>
  item(grid, label).getAttribute('aria-disabled') === 'true';
const submenu = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="submenu"]');
const activeLabel = (grid: AeGrid) => {
  const el = root(grid).activeElement;
  return el ? labelOf(el) : '';
};
const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

/** The browser's `contextmenu` event of a right click on an element. */
function rightClick(target: Element, init: MouseEventInit = {}): MouseEvent {
  const rect = target.getBoundingClientRect();
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    composed: true,
    cancelable: true,
    button: 2,
    clientX: rect.left + 6,
    clientY: rect.top + 6,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

async function openAt(grid: AeGrid, rowIndex: number, columnId: string): Promise<void> {
  rightClick(grid.getCellElement(rowIndex, columnId) as HTMLElement);
  await grid.whenIdle();
}

async function choose(grid: AeGrid, label: string): Promise<void> {
  item(grid, label).click();
  await grid.whenIdle();
}

/** Paste is offered where the browser lets a page read the clipboard. */
const paste = typeof navigator.clipboard?.readText === 'function' ? ['Paste'] : [];

/** Results of `copy()` calls the grid makes on itself. */
function copies(grid: AeGrid): Array<Promise<{ text: string }>> {
  const results: Array<Promise<{ text: string }>> = [];
  const copy = grid.copy.bind(grid);
  grid.copy = (options) => {
    const result = copy(options);
    results.push(result);
    return result;
  };
  return results;
}

/** Replace the browser clipboard for one test: record what is written, serve what is read. */
function fakeClipboard(read: string | null) {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const written: { text: string | null; html: string | null } = { text: null, html: null };
  const fake = {
    async write(clipboardItems: ClipboardItem[]) {
      const entry = clipboardItems[0];
      written.text = await (await entry.getType('text/plain')).text();
      written.html = entry.types.includes('text/html')
        ? await (await entry.getType('text/html')).text()
        : null;
    },
    async writeText(text: string) {
      written.text = text;
    },
    async readText() {
      if (read === null) throw new DOMException('Read permission denied.', 'NotAllowedError');
      return read;
    },
  };
  Object.defineProperty(navigator, 'clipboard', { value: fake, configurable: true });
  return {
    written,
    restore() {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    },
  };
}

const editableColumns = peopleColumns.map((col) =>
  col.id === 'id' ? col : { ...col, editable: true },
);

describe('ae-grid context menu', () => {
  describe('opening', () => {
    it('opens on a right click, inside the cell, with the items that apply', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const target = grid.getCellElement(3, 'name') as HTMLElement;
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      const event = rightClick(target);
      await grid.whenIdle();
      expect(event.defaultPrevented).to.equal(true);
      const menu = contextMenu(grid) as HTMLElement;
      expect(menu.getAttribute('role')).to.equal('menu');
      expect(menu.getAttribute('aria-label')).to.equal('Cell menu');
      // Inside the cell: the grid role may only own rows.
      expect(target.contains(menu)).to.equal(true);
      expect(grid.activeCell).to.deep.equal({ rowIndex: 3, rowId: 'p3', columnId: 'name' });
      expect(labels(grid)).to.deep.equal([
        'Copy',
        'Copy with headers',
        // Cut is offered on every data cell now that the grid can cut; disabled where nothing
        // can be edited (below).
        'Cut',
        ...paste,
        'Edit cell',
        'Clear cell',
        'Select all',
        'Show note',
        'Add note…',
        'Delete note',
        'Sort',
        'Filter by this value',
        "Clear this column's filter",
        'Group by this column',
        'Pin column',
        'Hide column',
        'Auto-size this column',
        'Export',
      ]);
      // Focus is on the first item.
      expect(activeLabel(grid)).to.equal('Copy');
      // Nothing here can be edited, nothing is filtered, and there is no note.
      expect(disabled(grid, 'Show note')).to.equal(true);
      expect(disabled(grid, 'Add note…')).to.equal(false);
      expect(disabled(grid, 'Edit cell')).to.equal(true);
      expect(disabled(grid, 'Clear cell')).to.equal(true);
      expect(disabled(grid, 'Cut')).to.equal(true);
      expect(disabled(grid, "Clear this column's filter")).to.equal(true);
      expect(disabled(grid, 'Copy')).to.equal(false);
      expect(requests).to.deep.equal([
        {
          rowIndex: 3,
          rowId: 'p3',
          columnId: 'name',
          value: data[3].name,
          ranges: [],
          rowKind: 'data',
          trigger: 'pointer',
        },
      ]);
      await expect(grid).to.be.accessible();
    });

    it('opens from the keyboard and returns focus to the cell on Escape', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      grid.focusCell(2, 'city');
      expect(press(grid, 'F10', { shiftKey: true })).to.equal(false);
      expect(isOpen(grid)).to.equal(true);
      expect(requests[0].trigger).to.equal('keyboard');
      expect(activeLabel(grid)).to.equal('Copy');
      press(grid, 'Escape');
      expect(isOpen(grid)).to.equal(false);
      expect(root(grid).activeElement === grid.getCellElement(2, 'city')).to.equal(true);

      expect(press(grid, 'ContextMenu')).to.equal(false);
      expect(isOpen(grid)).to.equal(true);
      // Tab leaves a menu; focus goes back to the cell.
      press(grid, 'Tab');
      expect(isOpen(grid)).to.equal(false);
      expect(root(grid).activeElement === grid.getCellElement(2, 'city')).to.equal(true);
    });

    it('moves through the items with the menu keys and type-ahead', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.focusCell(0, 'name');
      press(grid, 'ContextMenu');
      press(grid, 'ArrowDown');
      expect(activeLabel(grid)).to.equal('Copy with headers');
      press(grid, 'End');
      expect(activeLabel(grid)).to.equal('Export');
      press(grid, 'ArrowDown');
      expect(activeLabel(grid)).to.equal('Copy');
      press(grid, 'ArrowUp');
      expect(activeLabel(grid)).to.equal('Export');
      press(grid, 'Home');
      expect(activeLabel(grid)).to.equal('Copy');
      press(grid, 'h');
      expect(activeLabel(grid)).to.equal('Hide column');
      // A letter typed after a moment starts again: the next item that begins with it.
      await pause(650);
      press(grid, 's');
      expect(activeLabel(grid)).to.equal('Select all');
      press(grid, 's');
      expect(activeLabel(grid)).to.equal('Show note');
      await pause(650);
      // Several letters typed quickly match a longer prefix.
      press(grid, 'h');
      press(grid, 'i');
      expect(activeLabel(grid)).to.equal('Hide column');
      await pause(650);
      press(grid, 'c');
      press(grid, 'l');
      expect(activeLabel(grid)).to.equal('Clear cell');
      // The grid did not move its active cell because of these keys.
      expect(grid.activeCell?.rowIndex).to.equal(0);
    });

    it('opens and closes submenus with the arrow keys', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.focusCell(0, 'name');
      press(grid, 'ContextMenu');
      item(grid, 'Sort').focus();
      expect(item(grid, 'Sort').getAttribute('aria-haspopup')).to.equal('menu');
      expect(item(grid, 'Sort').getAttribute('aria-expanded')).to.equal('false');
      press(grid, 'ArrowRight');
      const sub = submenu(grid) as HTMLElement;
      expect(sub.getAttribute('role')).to.equal('menu');
      expect(sub.getAttribute('aria-label')).to.equal('Sort');
      expect(item(grid, 'Sort').getAttribute('aria-expanded')).to.equal('true');
      expect(items(sub).map(labelOf)).to.deep.equal([
        'Sort ascending',
        'Sort descending',
        'Clear sort',
      ]);
      expect(activeLabel(grid)).to.equal('Sort ascending');
      await expect(grid).to.be.accessible();
      // It is beside its item, inside the window.
      const box = sub.getBoundingClientRect();
      expect(box.left).to.be.at.least(item(grid, 'Sort').getBoundingClientRect().right - 8);
      expect(box.right).to.be.at.most(document.documentElement.clientWidth);
      press(grid, 'ArrowDown');
      expect(activeLabel(grid)).to.equal('Sort descending');
      // ArrowLeft and Escape close the submenu only.
      press(grid, 'ArrowLeft');
      expect(submenu(grid)).to.equal(null);
      expect(isOpen(grid)).to.equal(true);
      expect(activeLabel(grid)).to.equal('Sort');
      press(grid, 'Enter');
      expect(activeLabel(grid)).to.equal('Sort ascending');
      press(grid, 'Escape');
      expect(submenu(grid)).to.equal(null);
      expect(isOpen(grid)).to.equal(true);
      // An item of the submenu acts and closes everything.
      press(grid, 'ArrowRight');
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(isOpen(grid)).to.equal(false);
      expect(grid.sort).to.deep.equal([{ column: 'name', direction: 'desc' }]);
      expect(menus(grid).length).to.equal(0);
    });

    it('opens a submenu when the pointer rests on its item', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      await openAt(grid, 0, 'name');
      const exportItem = item(grid, 'Export');
      exportItem.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true }));
      expect(items(submenu(grid) as HTMLElement).map(labelOf)).to.deep.equal([
        'CSV (current view)',
        'Excel (current view)',
        'PDF (current view)', // PDF export slice
      ]);
      // Moving to another item closes it.
      item(grid, 'Copy').dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, composed: true }),
      );
      expect(submenu(grid)).to.equal(null);
    });

    it('leaves the browser menu alone with Shift or Ctrl, on text fields and when disabled', async () => {
      const grid = await mount({ columns: editableColumns, data, rowId: 'id' });
      const target = grid.getCellElement(1, 'name') as HTMLElement;
      expect(rightClick(target, { shiftKey: true }).defaultPrevented).to.equal(false);
      expect(rightClick(target, { ctrlKey: true }).defaultPrevented).to.equal(false);
      expect(isOpen(grid)).to.equal(false);
      // The editor's text field keeps the browser's menu (paste, spelling).
      grid.startEditing(1, 'name');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLElement;
      expect(rightClick(input).defaultPrevented).to.equal(false);
      expect(isOpen(grid)).to.equal(false);
      grid.stopEditing(true);

      grid.contextMenu = false;
      expect(grid.contextMenu).to.equal(false);
      expect(rightClick(target).defaultPrevented).to.equal(false);
      grid.focusCell(1, 'name');
      // Not handled: the key keeps its default, which is the browser's menu.
      expect(press(grid, 'ContextMenu')).to.equal(true);
      expect(grid.openContextMenu(1, 'name')).to.equal(false);
      expect(isOpen(grid)).to.equal(false);
      grid.contextMenu = true;
      expect(grid.openContextMenu(1, 'name')).to.equal(true);
    });

    it('lets a listener cancel the menu without touching the browser menu', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.addEventListener('ae-grid-context-menu', (event) => event.preventDefault(), {
        once: true,
      });
      const event = rightClick(grid.getCellElement(0, 'name') as HTMLElement);
      expect(isOpen(grid)).to.equal(false);
      expect(event.defaultPrevented).to.equal(false);
      // The next request is not cancelled.
      expect(rightClick(grid.getCellElement(0, 'name') as HTMLElement).defaultPrevented).to.equal(
        true,
      );
      expect(isOpen(grid)).to.equal(true);
    });

    it('opens the column menu, not the cell menu, on a header', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const event = rightClick(grid.getCellElement(-1, 'name') as HTMLElement);
      await grid.whenIdle();
      expect(event.defaultPrevented).to.equal(true);
      expect(isOpen(grid)).to.equal(false);
      const menu = root(grid).querySelector('[part~="menu"]') as HTMLElement;
      expect(menu.getAttribute('aria-label')).to.equal('Name column menu');
      grid.closePopups();
      // Shift+F10 on a header is the column menu's, too.
      grid.focusCell(-1, 'city');
      press(grid, 'F10', { shiftKey: true });
      expect(isOpen(grid)).to.equal(false);
      expect(
        (root(grid).querySelector('[part~="menu"]') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('City column menu');
    });

    it('closes when the grid scrolls, on a press outside and through closeContextMenu', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      await openAt(grid, 2, 'name');
      expect(isOpen(grid)).to.equal(true);
      grid.scrollToRow(200);
      expect(isOpen(grid)).to.equal(false);

      await openAt(grid, 200, 'name');
      expect(isOpen(grid)).to.equal(true);
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(isOpen(grid)).to.equal(false);

      grid.focusCell(200, 'name');
      press(grid, 'ContextMenu');
      expect(isOpen(grid)).to.equal(true);
      grid.closeContextMenu();
      expect(isOpen(grid)).to.equal(false);
      // Focus was in the menu, so it went back to the cell.
      expect(root(grid).activeElement === grid.getCellElement(200, 'name')).to.equal(true);
    });

    it('stays inside the window near its edges', async () => {
      const grid = await mount(
        { columns: peopleColumns, data, rowId: 'id' },
        { width: 700, height: 300 },
      );
      grid.style.position = 'fixed';
      grid.style.right = '0';
      grid.style.bottom = '0';
      await grid.whenIdle();
      const target = grid.getCellElement(6, 'city') as HTMLElement;
      const rect = target.getBoundingClientRect();
      rightClick(target, { clientX: rect.right - 2, clientY: rect.bottom - 2 });
      const box = (contextMenu(grid) as HTMLElement).getBoundingClientRect();
      expect(box.right).to.be.at.most(document.documentElement.clientWidth);
      expect(box.bottom).to.be.at.most(document.documentElement.clientHeight);
      expect(box.left).to.be.at.least(0);
      expect(box.top).to.be.at.least(0);
      item(grid, 'Export').focus();
      press(grid, 'ArrowRight');
      const sub = (submenu(grid) as HTMLElement).getBoundingClientRect();
      expect(sub.right).to.be.at.most(document.documentElement.clientWidth);
      expect(sub.bottom).to.be.at.most(document.documentElement.clientHeight);
      expect(sub.left).to.be.at.least(0);
    });
  });

  describe('built-in items', () => {
    it('copies, with and without headers', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const copied = copies(grid);
      await openAt(grid, 4, 'city');
      await choose(grid, 'Copy');
      await openAt(grid, 4, 'city');
      await choose(grid, 'Copy with headers');
      expect((await Promise.all(copied)).map((result) => result.text)).to.deep.equal([
        data[4].city,
        `City\n${data[4].city}`,
      ]);
      // Focus is back on the cell.
      expect(root(grid).activeElement === grid.getCellElement(4, 'city')).to.equal(true);
    });

    it('offers cut only when the grid has a cut method', async () => {
      const grid = await mount({ columns: editableColumns, data: people(20), rowId: 'id' });
      await openAt(grid, 1, 'name');
      const before = labels(grid).includes('Cut');
      grid.closeContextMenu();
      const had = typeof (grid as unknown as { cut?: unknown }).cut === 'function';
      expect(before).to.equal(had);
      let calls = 0;
      (grid as unknown as { cut: () => void }).cut = () => {
        calls++;
      };
      await openAt(grid, 1, 'name');
      expect(labels(grid)).to.include('Cut');
      await choose(grid, 'Cut');
      expect(calls).to.equal(1);
    });

    it('sorts, filters by the value of the cell, and clears that filter', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const city = data[5].city;
      await openAt(grid, 5, 'city');
      await choose(grid, 'Filter by this value');
      const expected = data.filter((row) => row.city === city).map((row) => row.id);
      expect(grid.getRowIds()).to.deep.equal(expected);
      expect(grid.filters).to.deep.equal({
        city: { kind: 'text', op: 'equals', value: city, caseSensitive: true },
      });

      // A number, a date, a boolean and an empty cell.
      grid.filters = {};
      await grid.whenIdle();
      const withAmount = data.findIndex((row) => row.amount !== null);
      await openAt(grid, withAmount, 'amount');
      await choose(grid, 'Filter by this value');
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((row) => row.amount === data[withAmount].amount).map((row) => row.id),
      );
      grid.filters = {};
      await grid.whenIdle();
      const blank = data.findIndex((row) => row.name === null);
      await openAt(grid, blank, 'name');
      await choose(grid, 'Filter by this value');
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((row) => row.name === null).map((row) => row.id),
      );
      grid.filters = {};
      await grid.whenIdle();
      const flagged = data.findIndex((row) => row.active === true);
      await openAt(grid, flagged, 'active');
      await choose(grid, 'Filter by this value');
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((row) => row.active === true).map((row) => row.id),
      );

      await openAt(grid, 0, 'active');
      expect(disabled(grid, "Clear this column's filter")).to.equal(false);
      await choose(grid, "Clear this column's filter");
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(data.length);
    });

    it('pins, hides, auto-sizes and groups by the column of the cell', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const pins = collect<{ source: string }>(grid, 'ae-grid-column-pin');
      await openAt(grid, 0, 'city');
      item(grid, 'Pin column').focus();
      press(grid, 'ArrowRight');
      expect(items(submenu(grid) as HTMLElement).map(labelOf)).to.deep.equal([
        'Pin left',
        'Pin right',
        'Unpin',
      ]);
      expect(disabled(grid, 'Unpin')).to.equal(true);
      await choose(grid, 'Pin left');
      expect(grid.view.pinned).to.deep.equal({ left: ['city'], right: [] });
      expect(pins[0].source).to.equal('user');
      expect(live()).to.equal('City pinned left');

      await openAt(grid, 0, 'city');
      item(grid, 'Pin column').focus();
      press(grid, 'ArrowRight');
      expect(item(grid, 'Pin left').getAttribute('aria-checked')).to.equal('true');
      await choose(grid, 'Unpin');
      expect(grid.view.pinned).to.deep.equal({ left: [], right: [] });

      await openAt(grid, 0, 'joined');
      await choose(grid, 'Hide column');
      expect(grid.view.hidden).to.deep.equal(['joined']);
      // The active cell is on a column that is still there, and has focus.
      expect(grid.activeCell?.columnId).to.not.equal('joined');
      expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');

      grid.setColumnWidth('name', 300);
      await grid.whenIdle();
      await openAt(grid, 0, 'name');
      await choose(grid, 'Auto-size this column');
      expect(grid.view.columnWidths?.name).to.be.lessThan(300);

      await openAt(grid, 0, 'city');
      await choose(grid, 'Group by this column');
      expect(grid.group).to.deep.equal([{ column: 'city' }]);
    });

    it('edits and clears through the editing rules', async () => {
      const rowsData = people(30);
      const grid = await mount({
        columns: editableColumns,
        data: rowsData,
        rowId: 'id',
        editMode: 'apply',
      });
      await openAt(grid, 2, 'city');
      expect(disabled(grid, 'Edit cell')).to.equal(false);
      await choose(grid, 'Edit cell');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      expect(input.value).to.equal(rowsData[2].city);
      grid.stopEditing(true);

      // The id column is not editable.
      await openAt(grid, 2, 'id');
      expect(disabled(grid, 'Edit cell')).to.equal(true);
      grid.closeContextMenu();

      const edits = collect<{ columnId: string; value: unknown }>(grid, 'ae-grid-cell-edit');
      await openAt(grid, 2, 'city');
      expect(disabled(grid, 'Clear cell')).to.equal(false);
      await choose(grid, 'Clear cell');
      expect(edits.length).to.equal(1);
      expect(edits[0].columnId).to.equal('city');
      expect(rowsData[2].city).to.be.oneOf(['', null]);
      expect(grid.undo()).to.equal(true);
      expect(rowsData[2].city).to.equal(people(30)[2].city);
    });

    it('selects all cells and exports', async () => {
      const grid = await mount({ columns: peopleColumns, data: people(40), rowId: 'id' });
      await openAt(grid, 1, 'name');
      await choose(grid, 'Select all');
      expect(grid.ranges).to.deep.equal([
        { startRow: 0, endRow: 39, startColumn: 'id', endColumn: 'city' },
      ]);
      // With a range the export items write the range.
      await openAt(grid, 1, 'name');
      expect(labels(grid)).to.include('Clear cells');
      item(grid, 'Export').focus();
      press(grid, 'ArrowRight');
      expect(items(submenu(grid) as HTMLElement).map(labelOf)).to.deep.equal([
        'CSV (selected range)',
        'Excel (selected range)',
        'PDF (selected range)', // PDF export slice
      ]);
      const exported = nextEvent<{ format: string; rowCount: number }>(grid, 'ae-grid-export');
      await choose(grid, 'CSV (selected range)');
      const detail = (await exported).detail;
      expect(detail.format).to.equal('csv');
      expect(detail.rowCount).to.equal(40);

      grid.ranges = [];
      await grid.whenIdle();
      await openAt(grid, 1, 'name');
      item(grid, 'Export').focus();
      press(grid, 'ArrowRight');
      const xlsx = nextEvent<{ format: string; rowCount: number }>(grid, 'ae-grid-export');
      await choose(grid, 'Excel (current view)');
      expect((await xlsx).detail.format).to.equal('xlsx');
    });
  });

  describe('as data', () => {
    it('shows built-in ids, custom items, separators and submenus as given', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.contextMenu = {
        items: [
          'copy',
          'copyWithHeaders',
          'separator',
          { id: 'open-order', label: 'Open order', icon: 'open' },
          { id: 'off', label: 'Not now', disabled: true },
          { label: 'More', items: ['sortAscending', { id: 'deep', label: 'Deep action' }] },
        ],
      };
      expect(grid.contextMenu).to.deep.equal({
        items: [
          'copy',
          'copyWithHeaders',
          'separator',
          { id: 'open-order', label: 'Open order', icon: 'open' },
          { id: 'off', label: 'Not now', disabled: true },
          { label: 'More', items: ['sortAscending', { id: 'deep', label: 'Deep action' }] },
        ],
      });
      await openAt(grid, 7, 'amount');
      expect(labels(grid)).to.deep.equal([
        'Copy',
        'Copy with headers',
        'Open order',
        'Not now',
        'More',
      ]);
      const menu = contextMenu(grid) as HTMLElement;
      expect(menu.querySelectorAll('[role="separator"]').length).to.equal(1);
      expect(
        item(grid, 'Open order').querySelector('[part~="menu-icon"]')?.getAttribute('part'),
      ).to.equal('menu-icon menu-icon-open');
      expect(disabled(grid, 'Not now')).to.equal(true);
      await expect(grid).to.be.accessible();

      const actions = collect<AeGridContextMenuActionEventDetail>(
        grid,
        'ae-grid-context-menu-action',
      );
      // A disabled item does nothing.
      item(grid, 'Not now').click();
      expect(isOpen(grid)).to.equal(true);
      await choose(grid, 'Open order');
      expect(isOpen(grid)).to.equal(false);
      expect(actions).to.deep.equal([
        {
          id: 'open-order',
          builtIn: false,
          rowIndex: 7,
          rowId: 'p7',
          columnId: 'amount',
          value: data[7].amount,
          ranges: [],
        },
      ]);
      expect(JSON.parse(JSON.stringify(actions[0]))).to.deep.equal(actions[0]);

      await openAt(grid, 7, 'amount');
      item(grid, 'More').focus();
      press(grid, 'ArrowRight');
      await choose(grid, 'Deep action');
      expect(actions[1].id).to.equal('deep');
      expect(grid.sort).to.deep.equal([]);
    });

    it('reports built-in items too, and a listener can stop them', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const actions = collect<AeGridContextMenuActionEventDetail>(
        grid,
        'ae-grid-context-menu-action',
      );
      grid.addEventListener('ae-grid-context-menu-action', (event) => event.preventDefault(), {
        once: true,
      });
      await openAt(grid, 0, 'name');
      await choose(grid, 'Hide column');
      expect(grid.view.hidden).to.deep.equal([]);
      await openAt(grid, 0, 'name');
      await choose(grid, 'Hide column');
      expect(grid.view.hidden).to.deep.equal(['name']);
      expect(actions.map((detail) => [detail.id, detail.builtIn])).to.deep.equal([
        ['hideColumn', true],
        ['hideColumn', true],
      ]);
    });

    it('reports values an event can carry: big integers and dates as text', async () => {
      const grid = await mount({
        columns: [
          { id: 'id' },
          { id: 'big', type: 'number' as const },
          { id: 'when', type: 'date' as const },
          { id: 'obj' },
        ],
        data: [
          { id: 'a', big: 12345678901234567890n, when: new Date(Date.UTC(2024, 0, 2)), obj: {} },
        ],
        rowId: 'id',
        contextMenu: { items: [{ id: 'x', label: 'X' }] },
      });
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      for (const id of ['big', 'when', 'obj']) {
        grid.openContextMenu(0, id);
        grid.closeContextMenu();
      }
      expect(requests.map((detail) => detail.value)).to.deep.equal([
        '12345678901234567890',
        '2024-01-02T00:00:00.000Z',
        null,
      ]);
      expect(() => JSON.stringify(requests)).to.not.throw();
    });

    it('survives hostile descriptions with bounded menus', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const cyclic: { label: string; items: unknown[] } = { label: 'Loop', items: [] };
      cyclic.items.push(cyclic, { id: 'leaf', label: 'Leaf' });
      const many = Array.from({ length: 5000 }, (_, i) => ({ id: `i${i}`, label: `Item ${i}` }));
      const hostile: unknown[] = [
        null,
        42,
        'nope',
        'copy',
        { id: 'no-label' },
        { label: 'no id' },
        { id: 'x'.repeat(500), label: 'long id' },
        { id: 'long', label: 'L'.repeat(5000), icon: '<img src=x onerror=alert(1)>' },
        { id: 'html', label: '<b>bold</b>' },
        { label: 'Empty', items: [] },
        { label: 'Only separators', items: ['separator', 'separator'] },
        cyclic,
        ...many,
      ];
      for (const value of [{ items: hostile }, 'yes', 7, [], { items: 'copy' }, { items: null }]) {
        grid.contextMenu = value as never;
        expect(grid.openContextMenu(0, 'name')).to.equal(true);
        grid.closeContextMenu();
      }
      grid.contextMenu = { items: hostile } as never;
      const started = performance.now();
      grid.openContextMenu(0, 'name');
      expect(performance.now() - started).to.be.lessThan(2000);
      const top = items(contextMenu(grid) as HTMLElement);
      expect(top.length).to.be.at.most(100);
      expect(labelOf(top[0])).to.equal('Copy');
      // Text is text, and long labels are cut.
      expect(item(grid, '<b>bold</b>').querySelector('b')).to.equal(null);
      expect(labelOf(top[1]).length).to.equal(100);
      expect(top[1].querySelector('[part~="menu-icon"]')).to.equal(null);
      expect(labels(grid)).to.not.include('Empty');
      expect(labels(grid)).to.not.include('Only separators');
      // The cycle ends at the depth cap: Loop > Loop > (nothing deeper).
      item(grid, 'Loop').focus();
      press(grid, 'ArrowRight');
      const level2 = submenu(grid) as HTMLElement;
      const inner = items(level2).find((el) => labelOf(el) === 'Loop') as HTMLElement;
      inner.focus();
      press(grid, 'ArrowRight');
      const level3 = [...root(grid).querySelectorAll<HTMLElement>('[part~="submenu"]')].pop();
      expect(items(level3 as HTMLElement).map(labelOf)).to.deep.equal(['Leaf']);
      expect(root(grid).querySelectorAll('[role="menuitem"]').length).to.be.at.most(110);
      grid.closeContextMenu();
      expect(grid.openContextMenu(1e9, 'name')).to.equal(false);
      expect(grid.openContextMenu(0, 'nope')).to.equal(false);
      expect(grid.openContextMenu('0' as never, null as never)).to.equal(false);
    });
  });

  describe('with the other features', () => {
    it('keeps a range it is opened in and replaces one it is opened outside of', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.ranges = [{ startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'joined' }];
      await grid.whenIdle();
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      await openAt(grid, 2, 'amount');
      expect(grid.ranges.length).to.equal(1);
      expect(requests[0].ranges).to.deep.equal([
        { startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'joined' },
      ]);
      const copied = copies(grid);
      await choose(grid, 'Copy');
      expect((await copied[0]).text.split('\n').length).to.equal(3);

      await openAt(grid, 8, 'city');
      expect(grid.ranges).to.deep.equal([]);
      expect(labels(grid)).to.include('Clear cell');
    });

    it('offers expand and collapse on group rows, and nothing about cells there', async () => {
      const grid = await mount({
        columns: peopleColumns.map((col) =>
          col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
        ),
        data,
        rowId: 'id',
        group: [{ column: 'city' }],
        grandTotal: true,
      });
      const groupCell = grid.getCellElement(0, 'name') as HTMLElement;
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      rightClick(groupCell);
      await grid.whenIdle();
      expect(requests[0].rowKind).to.equal('group');
      expect(requests[0].rowId).to.equal(null);
      expect(labels(grid)).to.deep.equal([
        'Copy',
        'Copy with headers',
        'Select all',
        'Expand',
        'Collapse',
        'Expand all',
        'Collapse all',
        'Export',
      ]);
      expect(disabled(grid, 'Copy')).to.equal(true);
      expect(disabled(grid, 'Collapse')).to.equal(true);
      await expect(grid).to.be.accessible();
      await choose(grid, 'Expand');
      expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
      expect(grid.getRowKind(1)).to.equal('data');

      // A data row inside the group: the group items are there, expand and collapse do not apply.
      await openAt(grid, 1, 'name');
      expect(labels(grid)).to.include('Expand all');
      expect(disabled(grid, 'Expand')).to.equal(true);
      expect(disabled(grid, 'Collapse')).to.equal(true);
      await choose(grid, 'Collapse all');
      expect(grid.rowCount).to.equal(5);

      // The total row.
      rightClick(grid.getCellElement(4, 'name') as HTMLElement);
      await grid.whenIdle();
      expect(requests[requests.length - 1].rowKind).to.equal('total');
      expect(disabled(grid, 'Expand')).to.equal(true);
      await choose(grid, 'Expand all');
      expect(grid.rowCount).to.equal(data.length + 5);

      // From the keyboard on a group row.
      grid.focusCell(0, 'name');
      expect(grid.getRowKind(0)).to.equal('group');
      press(grid, 'F10', { shiftKey: true });
      expect(isOpen(grid)).to.equal(true);
      press(grid, 'Escape');
      expect(root(grid).activeElement === grid.getCellElement(0, 'name')).to.equal(true);
    });

    it('expands and collapses tree rows', async () => {
      const tree = [
        { id: 'a', parent: null, name: 'A' },
        { id: 'b', parent: 'a', name: 'B' },
        { id: 'c', parent: 'b', name: 'C' },
        { id: 'd', parent: null, name: 'D' },
      ];
      const grid = await mount({
        columns: [{ id: 'name' }, { id: 'id' }],
        data: tree,
        rowId: 'id',
        tree: { parentField: 'parent' },
      });
      await openAt(grid, 0, 'name');
      expect(labels(grid)).to.not.include('Group by this column');
      expect(disabled(grid, 'Expand')).to.equal(false);
      await choose(grid, 'Expand');
      expect(grid.getRowIds()).to.deep.equal(['a', 'b', 'd']);
      await openAt(grid, 2, 'name');
      // A leaf.
      expect(disabled(grid, 'Expand')).to.equal(true);
      expect(disabled(grid, 'Collapse')).to.equal(true);
      await choose(grid, 'Expand all');
      expect(grid.getRowIds()).to.deep.equal(['a', 'b', 'c', 'd']);
    });

    it('commits an open editor first, and does not open over an invalid one', async () => {
      const rowsData = people(20);
      const grid = await mount({
        columns: editableColumns.map((col) =>
          col.id === 'amount' ? { ...col, editor: { type: 'number' as const, min: 0 } } : col,
        ),
        data: rowsData,
        rowId: 'id',
        editMode: 'apply',
      });
      grid.startEditing(1, 'city');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = 'Quito';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await openAt(grid, 3, 'name');
      expect(rowsData[1].city).to.equal('Quito');
      expect(root(grid).querySelector('[part="editor"]')).to.equal(null);
      expect(isOpen(grid)).to.equal(true);
      grid.closeContextMenu();

      grid.startEditing(2, 'amount');
      const number = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      number.value = '-5';
      number.dispatchEvent(new Event('input', { bubbles: true }));
      const event = rightClick(grid.getCellElement(4, 'name') as HTMLElement);
      await grid.whenIdle();
      expect(isOpen(grid)).to.equal(false);
      expect(event.defaultPrevented).to.equal(false);
      expect(root(grid).querySelector('[part="editor"]')).to.not.equal(null);
      grid.stopEditing(true);
    });

    it('works right to left: the submenu opens with ArrowLeft, towards the left', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id', dir: 'rtl' });
      grid.focusCell(1, 'name');
      press(grid, 'ContextMenu');
      const menu = contextMenu(grid) as HTMLElement;
      expect(menu.dir).to.equal('rtl');
      item(grid, 'Sort').focus();
      // The arrow towards the inline end opens; the other one does nothing here.
      press(grid, 'ArrowRight');
      expect(submenu(grid)).to.equal(null);
      press(grid, 'ArrowLeft');
      const sub = submenu(grid) as HTMLElement;
      expect(activeLabel(grid)).to.equal('Sort ascending');
      expect(sub.getBoundingClientRect().right).to.be.at.most(
        item(grid, 'Sort').getBoundingClientRect().left + 8,
      );
      press(grid, 'ArrowRight');
      expect(submenu(grid)).to.equal(null);
      expect(activeLabel(grid)).to.equal('Sort');
      await expect(grid).to.be.accessible();
    });

    it('opens after a long press with a finger, when it is lifted without moving', async () => {
      for (const cellSelection of ['range', 'none'] as const) {
        const grid = await mount({ columns: peopleColumns, data, rowId: 'id', cellSelection });
        const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
        const rect = (grid.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect();
        await touchStart(rect.left + 20, rect.top + 10);
        await pause(650);
        expect(isOpen(grid)).to.equal(false);
        await touchEnd();
        await pause(60);
        expect(isOpen(grid), cellSelection).to.equal(true);
        expect(requests[0].trigger).to.equal('touch');
        expect(requests[0].rowIndex).to.equal(2);
        expect(requests[0].columnId).to.equal('name');
        grid.closeContextMenu();

        // A short tap opens nothing.
        await touchStart(rect.left + 20, rect.top + 10);
        await pause(60);
        await touchEnd();
        await pause(60);
        expect(isOpen(grid)).to.equal(false);
        grid.remove();
      }
    });

    it('works with a real mouse and real keys', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const rect = (grid.getCellElement(3, 'city') as HTMLElement).getBoundingClientRect();
      await mouseClick(rect.left + 10, rect.top + 10, 'right');
      expect(isOpen(grid)).to.equal(true);
      expect(grid.activeCell?.rowIndex).to.equal(3);
      expect(activeLabel(grid)).to.equal('Copy');
      // Hovering an item with a submenu opens it; a click on one of its items acts.
      const sort = item(grid, 'Sort').getBoundingClientRect();
      await mouseMove(sort.left + 20, sort.top + sort.height / 2);
      const entry = item(grid, 'Sort descending').getBoundingClientRect();
      await mouseMove(entry.left + 20, entry.top + entry.height / 2);
      expect(isOpen(grid)).to.equal(true);
      await mouseClick(entry.left + 20, entry.top + entry.height / 2);
      await grid.whenIdle();
      expect(isOpen(grid)).to.equal(false);
      expect(grid.sort).to.deep.equal([{ column: 'city', direction: 'desc' }]);
      expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');

      // A right click on another cell while the menu is open moves the menu there.
      grid.sort = [];
      await grid.whenIdle();
      grid.scrollToRow(0);
      const first = (grid.getCellElement(1, 'name') as HTMLElement).getBoundingClientRect();
      await mouseClick(first.left + 10, first.top + 10, 'right');
      const second = (grid.getCellElement(5, 'id') as HTMLElement).getBoundingClientRect();
      await mouseClick(second.left + 10, second.top + 10, 'right');
      expect(menus(grid).length).to.equal(1);
      expect(grid.activeCell?.rowIndex).to.equal(5);
      // A press on text or padding of the menu does not close it.
      const box = (contextMenu(grid) as HTMLElement).getBoundingClientRect();
      await mouseClick(box.left + 2, box.top + 2);
      expect(isOpen(grid)).to.equal(true);
      // A click elsewhere in the grid closes it.
      const other = (grid.getCellElement(0, 'id') as HTMLElement).getBoundingClientRect();
      await mouseClick(other.left + 3, other.top + 10);
      expect(isOpen(grid)).to.equal(false);

      // Real keys: Shift+F10 opens, Escape closes and the cell has focus again.
      grid.focusCell(2, 'name');
      await keyPress('Shift+F10');
      expect(isOpen(grid)).to.equal(true);
      await keyPress('ArrowDown');
      expect(activeLabel(grid)).to.equal('Copy with headers');
      await keyPress('Escape');
      expect(isOpen(grid)).to.equal(false);
      expect(root(grid).activeElement === grid.getCellElement(2, 'name')).to.equal(true);
    });

    it('guards formulas in what Copy with headers writes, in text and in HTML', async () => {
      const grid = await mount({
        columns: [
          { id: 'a', header: '=HEAD()' },
          { id: 'b', header: '@b' },
          { id: 'n', header: 'N', type: 'number' as const },
        ],
        data: [
          { a: '=1+1', b: '+2', n: -5 },
          { a: '-3', b: '@x', n: 7 },
        ],
        clipboardOptions: { guardFormulas: true },
      });
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'a', endColumn: 'n' }];
      await grid.whenIdle();
      const clipboard = fakeClipboard('');
      try {
        const copied = copies(grid);
        await openAt(grid, 0, 'a');
        await choose(grid, 'Copy with headers');
        const result = await copied[0];
        // Text that could be read as a formula is prefixed; the negative number is a number.
        const expected = "'=HEAD()\t'@b\tN\n'=1+1\t'+2\t-5\n'-3\t'@x\t7";
        expect(result.text).to.equal(expected);
        expect(clipboard.written.text).to.equal(expected);
        const table = new DOMParser()
          .parseFromString(clipboard.written.html as string, 'text/html')
          .querySelector('table') as HTMLTableElement;
        const cellsOf = [...table.querySelectorAll('th,td')].map((el) => el.textContent);
        expect(cellsOf).to.deep.equal([
          "'=HEAD()",
          "'@b",
          'N',
          "'=1+1",
          "'+2",
          '-5',
          "'-3",
          "'@x",
          '7',
        ]);
        // The same in a CSV file of the range.
        const csv = await (await grid.exportCsv({ scope: 'range' })).text();
        expect(csv).to.equal("'=HEAD(),'@b,N\r\n'=1+1,'+2,-5\r\n'-3,'@x,7\r\n");
      } finally {
        clipboard.restore();
      }
    });

    it('pastes what the clipboard holds, and says so when it may not be read', async () => {
      const rowsData = people(10);
      const grid = await mount({
        columns: editableColumns,
        data: rowsData,
        rowId: 'id',
        editMode: 'apply',
      });
      let clipboard = fakeClipboard('Quito\tLima');
      try {
        const pasted = nextEvent<{ changes: unknown[] }>(grid, 'ae-grid-paste');
        await openAt(grid, 1, 'name');
        expect(disabled(grid, 'Paste')).to.equal(false);
        await choose(grid, 'Paste');
        expect((await pasted).detail.changes.length).to.equal(1);
        await grid.whenIdle();
        expect(rowsData[1].name).to.equal('Quito');
      } finally {
        clipboard.restore();
      }
      clipboard = fakeClipboard(null);
      try {
        await openAt(grid, 1, 'name');
        await choose(grid, 'Paste');
        await pause(20);
        expect(live()).to.equal('Paste failed: the browser did not allow reading the clipboard');
      } finally {
        clipboard.restore();
      }
    });

    it('still works after the grid was removed from the document and put back', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        contextMenu: { items: ['copy', { id: 'mine', label: 'Mine' }, 'sort'] },
      });
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      const actions = collect<AeGridContextMenuActionEventDetail>(
        grid,
        'ae-grid-context-menu-action',
      );
      await openAt(grid, 1, 'name');
      // Removed with the menu open: nothing of it stays behind.
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      expect(isOpen(grid)).to.equal(false);
      parent.append(grid);
      await grid.whenIdle();

      const rect = (grid.getCellElement(2, 'city') as HTMLElement).getBoundingClientRect();
      await mouseClick(rect.left + 10, rect.top + 10, 'right');
      expect(isOpen(grid)).to.equal(true);
      const mine = item(grid, 'Mine').getBoundingClientRect();
      await mouseClick(mine.left + 10, mine.top + mine.height / 2);
      expect(isOpen(grid)).to.equal(false);
      expect(requests.length).to.equal(2);
      expect(actions.map((detail) => detail.id)).to.deep.equal(['mine']);

      // The keyboard path, a submenu, and a built-in action, each once.
      grid.focusCell(3, 'name');
      await keyPress('Shift+F10');
      expect(requests.length).to.equal(3);
      await keyPress('End');
      await keyPress('ArrowRight');
      expect(activeLabel(grid)).to.equal('Sort ascending');
      await keyPress('Enter');
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'name', direction: 'asc' }]);
      expect(actions.map((detail) => detail.id)).to.deep.equal(['mine', 'sortAscending']);

      // A finger.
      grid.sort = [];
      await grid.whenIdle();
      grid.scrollToRow(0);
      const touch = (grid.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect();
      await touchStart(touch.left + 20, touch.top + 10);
      await pause(650);
      await touchEnd();
      await pause(60);
      expect(isOpen(grid)).to.equal(true);
      expect(requests.length).to.equal(4);
      expect(requests[3].trigger).to.equal('touch');
      expect(menus(grid).length).to.equal(1);
    });

    it('works at one million rows', async function () {
      this.timeout(60000);
      const { data: big, columns } = columnar(1_000_000);
      const grid = await mount({ columns, data: big });
      grid.focusCell(999_999, 'c2');
      press(grid, 'ContextMenu');
      expect(isOpen(grid)).to.equal(true);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      const value = (big.columns.c2 as Float64Array)[999_999];
      await choose(grid, 'Filter by this value');
      let expected = 0;
      const column = big.columns.c2 as Float64Array;
      for (let i = 0; i < column.length; i++) if (column[i] === value) expected++;
      expect(grid.rowCount).to.equal(expected);
      await openAt(grid, 0, 'c2');
      item(grid, 'Sort').focus();
      press(grid, 'ArrowRight');
      await choose(grid, 'Sort descending');
      expect(grid.sort).to.deep.equal([{ column: 'c2', direction: 'desc' }]);
      expect(cell(grid, 0, 3)?.textContent).to.not.equal('');
    });
  });
});
