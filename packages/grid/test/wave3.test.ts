/**
 * What the slices of the third wave do together: the cell context menu, find and notes; the fill
 * handle, batch editing, the richer editors and the cell renderers; the advanced filter, the side
 * bar and the calculated columns. Each slice has its own test file for what it does alone.
 * Public interface only: properties, methods, events, the shadow DOM through roles, ARIA and
 * parts, and real key and pointer input.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridColumn,
  AeGridFillEventDetail,
  AeGridFindEventDetail,
  AeGridNote,
  AeGridPasteEventDetail,
  AeGridRowId,
} from '../src/index';
import { columnar, headerCells, mount, press, root } from './helpers';
import { keyPress, media, mouseClick, pause } from './input';

interface Order {
  id: string;
  name: string;
  url: string;
  status: string;
  price: number;
  qty: number;
  done: boolean;
  ticket: string;
}

const STATUSES = ['open', 'closed', 'blocked'];

function orders(count: number): Order[] {
  const out: Order[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `o${i}`,
      name: `Order ${i}`,
      url: `https://example.com/orders/${i}`,
      status: STATUSES[i % 3],
      price: 10 + (i % 7) * 5,
      qty: (i % 5) + 1,
      done: i % 2 === 0,
      ticket: `T-${i}`,
    });
  }
  return out;
}

const total = (row: Order) => row.price * row.qty;
const size = (row: Order) => (total(row) >= 100 ? 'large' : 'small');

/** Editable columns, renderer columns and calculated columns side by side. */
function columns(overrides: Record<string, Partial<AeGridColumn>> = {}): AeGridColumn[] {
  const base: AeGridColumn[] = [
    { id: 'id', header: 'ID', width: 70 },
    {
      id: 'name',
      header: 'Name',
      width: 130,
      editable: true,
      cell: { kind: 'link', hrefField: 'url' },
    },
    {
      id: 'status',
      header: 'Status',
      width: 100,
      editable: true,
      editor: { kind: 'select', options: STATUSES as never },
      cell: { kind: 'badge' },
    },
    { id: 'price', header: 'Price', type: 'number', width: 90, editable: true },
    {
      id: 'qty',
      header: 'Qty',
      type: 'number',
      width: 80,
      editable: true,
      aggregate: 'sum',
    },
    {
      id: 'total',
      header: 'Total',
      width: 100,
      formula: '[price] * [qty]',
      aggregate: 'sum',
    },
    {
      id: 'size',
      header: 'Size',
      type: 'text',
      width: 90,
      formula: 'IF([price] * [qty] >= 100, "large", "small")',
    },
    {
      id: 'done',
      header: 'Done',
      type: 'boolean',
      width: 80,
      cell: { kind: 'boolean' },
    },
    {
      id: 'ticket',
      header: 'Ticket',
      width: 100,
      cell: { kind: 'button', label: 'Open', action: 'open-ticket' },
    },
  ];
  return base.map((column) => ({ ...column, ...overrides[column.id] }));
}

async function mountOrders(
  count = 40,
  props: Record<string, unknown> = {},
  overrides: Record<string, Partial<AeGridColumn>> = {},
  size_ = { width: 1000, height: 400 },
) {
  const data = orders(count);
  const grid = await mount(
    {
      columns: columns(overrides),
      data,
      rowId: 'id',
      editMode: 'apply',
      ...props,
    },
    size_,
  );
  return { grid, data };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent ?? '';
const cellAt = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId) as HTMLElement;
const textAt = (grid: AeGrid, rowIndex: number, columnId: string) =>
  cellAt(grid, rowIndex, columnId).textContent ?? '';

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

/** Ids of the displayed data rows. */
function rowIds(grid: AeGrid): AeGridRowId[] {
  const out: AeGridRowId[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (info && info.rowId !== null && info.rowId !== undefined) out.push(info.rowId);
  }
  return out;
}

// ---- context menu
const contextMenu = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part~="context-menu"]');
const labelOf = (el: Element) => el.querySelector('.menu-label')?.textContent ?? '';
const menuLabels = (grid: AeGrid) =>
  [
    ...(contextMenu(grid) as HTMLElement).querySelectorAll<HTMLElement>(
      '[role="menuitem"],[role="menuitemcheckbox"]',
    ),
  ]
    .filter((el) => el.closest('[role="menu"]') === contextMenu(grid))
    .map(labelOf);
const menuItem = (grid: AeGrid, label: string) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].find(
    (el) => labelOf(el) === label,
  ) as HTMLElement;

async function openMenu(grid: AeGrid, rowIndex: number, columnId: string): Promise<string[]> {
  grid.focusCell(rowIndex, columnId);
  expect(press(grid, 'F10', { shiftKey: true })).to.equal(false);
  await grid.whenIdle();
  return menuLabels(grid);
}

async function chooseItem(grid: AeGrid, label: string): Promise<void> {
  menuItem(grid, label).click();
  await grid.whenIdle();
}

/** Results of the `copy()` calls the grid makes on itself. */
function copies(grid: AeGrid): Array<Promise<{ text: string }>> {
  const results: Array<Promise<{ text: string }>> = [];
  const copy = grid.copy.bind(grid);
  grid.copy = (options) => {
    const result = copy(options);
    results.push(result as Promise<{ text: string }>);
    return result;
  };
  return results;
}

// ---- find
function finished(grid: AeGrid): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.searching) return;
      grid.removeEventListener('ae-grid-find', listener);
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', listener);
  });
}

async function findCount(grid: AeGrid, query: string, columnIds?: string[]): Promise<number> {
  const done = finished(grid);
  grid.find = columnIds ? { query, columns: columnIds } : { query };
  return (await done).matchCount;
}

const findBar = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="find-bar"]');
const findInput = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>('[part~="find-input"]') as HTMLInputElement;

// ---- notes
const noteMarkers = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part="note-marker"]'),
];
/** Row id and column of every rendered cell that carries a note marker. */
function noted(grid: AeGrid): string[] {
  return noteMarkers(grid)
    .map((marker) => {
      const cellEl = marker.parentElement as HTMLElement;
      const index = Number(cellEl.parentElement?.getAttribute('aria-rowindex')) - 2;
      return `${String(grid.getRow(index)?.rowId)}/${cellEl.getAttribute('data-column-id')}`;
    })
    .sort();
}
const noteEditor = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="note-editor"]');
const noteArea = (grid: AeGrid) =>
  root(grid).querySelector<HTMLTextAreaElement>('[part~="note-input"]') as HTMLTextAreaElement;
const noteButton = (grid: AeGrid, label: string) =>
  [...(noteEditor(grid) as HTMLElement).querySelectorAll('button')].find(
    (el) => el.textContent === label,
  ) as HTMLButtonElement;

// ---- editing
const editorInput = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>('[part="editor"] [part="editor-input"]');

async function edit(grid: AeGrid, rowIndex: number, columnId: string, text: string) {
  expect(grid.startEditing(rowIndex, columnId)).to.equal(true);
  const input = editorInput(grid) as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  press(grid, 'Enter');
  await grid.whenIdle();
}

/** Dispatch a paste the way the browser does for Ctrl/⌘+V on the focused cell. */
function pasteText(grid: AeGrid, text: string): void {
  const transfer = new DataTransfer();
  transfer.setData('text/plain', text);
  const target = root(grid).activeElement ?? grid;
  target.dispatchEvent(
    new ClipboardEvent('paste', {
      clipboardData: transfer,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
}

/** Dispatch a copy the way the browser does for Ctrl/⌘+C and read both flavours back. */
function copyEvent(grid: AeGrid): { text: string; html: string } {
  const transfer = new DataTransfer();
  const target = root(grid).activeElement ?? grid;
  target.dispatchEvent(
    new ClipboardEvent('copy', {
      clipboardData: transfer,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
  return {
    text: transfer.getData('text/plain'),
    html: transfer.getData('text/html'),
  };
}

const widgetOf = (grid: AeGrid, rowIndex: number, columnId: string) =>
  cellAt(grid, rowIndex, columnId).querySelector<HTMLElement>('.cell-widget');

describe('ae-grid third wave together', () => {
  describe('the cell context menu and the other features', () => {
    it('offers fill and the pending edits only while those features are on', async () => {
      const { grid } = await mountOrders();
      const plain = await openMenu(grid, 2, 'price');
      for (const label of [
        'Fill down',
        'Fill right',
        'Commit pending changes',
        'Discard pending changes',
      ]) {
        expect(plain.includes(label), label).to.equal(false);
      }
      expect(plain.includes('Add note…')).to.equal(true);
      grid.closeContextMenu();
      grid.fillHandle = true;
      grid.editBatch = true;
      await grid.whenIdle();
      const full = await openMenu(grid, 2, 'price');
      expect(full.includes('Fill down')).to.equal(true);
      expect(full.includes('Fill right')).to.equal(true);
      // Nothing is pending yet: the two items are there and cannot be chosen.
      expect(menuItem(grid, 'Commit pending changes').getAttribute('aria-disabled')).to.equal(
        'true',
      );
      expect(menuItem(grid, 'Discard pending changes').getAttribute('aria-disabled')).to.equal(
        'true',
      );
      await expect(grid).to.be.accessible();
      grid.closeContextMenu();
      // A custom description can name them like any built-in item.
      grid.contextMenu = { items: ['fillDown', 'commitEdits', 'discardEdits'] };
      expect(await openMenu(grid, 2, 'price')).to.deep.equal([
        'Fill down',
        'Commit pending changes',
        'Discard pending changes',
      ]);
    });

    it('fills down, then commits and discards the pending edits from the menu', async () => {
      const { grid, data } = await mountOrders(20, {
        fillHandle: true,
        editBatch: true,
      });
      const fills = collect<AeGridFillEventDetail>(grid, 'ae-grid-fill');
      const commits = collect<{ count: number }>(grid, 'ae-grid-edits-commit');
      const before = data[3].price;
      await openMenu(grid, 3, 'price');
      await chooseItem(grid, 'Fill down');
      await grid.whenIdle();
      expect(fills.length).to.equal(1);
      expect(fills[0].trigger).to.equal('keyboard');
      // Batch editing is on: the fill is staged, the data is untouched.
      expect(data[3].price).to.equal(before);
      expect(textAt(grid, 3, 'price')).to.equal(String(data[2].price));
      expect(grid.pendingCount).to.equal(data[2].price === before ? 0 : 1);
      await edit(grid, 5, 'qty', '9');
      const staged = grid.pendingCount;
      expect(staged).to.be.greaterThan(0);
      await openMenu(grid, 5, 'qty');
      expect(menuItem(grid, 'Commit pending changes').getAttribute('aria-disabled')).to.not.equal(
        'true',
      );
      await chooseItem(grid, 'Commit pending changes');
      expect(commits.length).to.equal(1);
      expect(commits[0].count).to.equal(staged);
      expect(grid.pendingCount).to.equal(0);
      expect(data[5].qty).to.equal(9);
      expect(data[3].price).to.equal(data[2].price);
      await edit(grid, 6, 'qty', '8');
      expect(grid.pendingCount).to.equal(1);
      await openMenu(grid, 6, 'qty');
      await chooseItem(grid, 'Discard pending changes');
      expect(grid.pendingCount).to.equal(0);
      expect(data[6].qty).to.not.equal(8);
      expect(textAt(grid, 6, 'qty')).to.equal(String(data[6].qty));
    });

    it('adds and edits a note on a calculated cell and on a renderer cell', async () => {
      const { grid } = await mountOrders();
      const changes = collect<{
        rowId: string;
        columnId: string;
        text: string | null;
      }>(grid, 'ae-grid-note-change');
      for (const columnId of ['total', 'name', 'ticket']) {
        expect((await openMenu(grid, 1, columnId)).includes('Add note…'), columnId).to.equal(true);
        await chooseItem(grid, 'Add note…');
        expect(noteEditor(grid) !== null, columnId).to.equal(true);
        noteArea(grid).value = `about ${columnId}`;
        noteArea(grid).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        noteButton(grid, 'Save').click();
        await grid.whenIdle();
        expect((await openMenu(grid, 1, columnId)).includes('Edit note…'), columnId).to.equal(true);
        grid.closeContextMenu();
      }
      expect(
        changes.map((change) => `${change.rowId}/${change.columnId}/${change.text}`),
      ).to.deep.equal(['o1/total/about total', 'o1/name/about name', 'o1/ticket/about ticket']);
      expect(noted(grid)).to.deep.equal(['o1/name', 'o1/ticket', 'o1/total']);
      // The widget stays the content of a renderer cell; the marker is beside it.
      expect(widgetOf(grid, 1, 'name')?.textContent).to.equal('Order 1');
      expect(cellAt(grid, 1, 'name').getAttribute('aria-description')).to.equal('Note: about name');
      await expect(grid).to.be.accessible();
    });

    it('filters by the value of a calculated cell and of a renderer cell', async () => {
      const { grid, data } = await mountOrders(60);
      // A calculated number.
      const target = total(data[4]);
      await openMenu(grid, 4, 'total');
      await chooseItem(grid, 'Filter by this value');
      expect(grid.filters.total).to.deep.equal({
        kind: 'number',
        op: 'equals',
        value: target,
      });
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => total(row) === target).map((row) => row.id),
      );
      grid.filters = {};
      await grid.whenIdle();
      // A calculated text.
      await openMenu(grid, 0, 'size');
      await chooseItem(grid, 'Filter by this value');
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => size(row) === size(data[0])).map((row) => row.id),
      );
      grid.filters = {};
      await grid.whenIdle();
      // A badge: the value, which is also what it shows.
      await openMenu(grid, 1, 'status');
      await chooseItem(grid, 'Filter by this value');
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => row.status === data[1].status).map((row) => row.id),
      );
      grid.filters = {};
      await grid.whenIdle();
      // A button whose label is the same in every row: the filter is on the value under it.
      await openMenu(grid, 7, 'ticket');
      await chooseItem(grid, 'Filter by this value');
      expect(rowIds(grid)).to.deep.equal(['o7']);
    });

    it('filters by the stored value of a cell with a pending change', async () => {
      const { grid, data } = await mountOrders(30, { editBatch: true });
      await edit(grid, 2, 'qty', '77');
      expect(textAt(grid, 2, 'qty')).to.equal('77');
      await openMenu(grid, 2, 'qty');
      await chooseItem(grid, 'Filter by this value');
      // Filters run over the committed values, so the row the menu was opened on stays.
      expect(grid.filters.qty).to.deep.equal({
        kind: 'number',
        op: 'equals',
        value: data[2].qty,
      });
      expect(rowIds(grid).includes('o2')).to.equal(true);
    });

    it('copies the value of a renderer cell, not what the widget shows', async () => {
      const { grid, data } = await mountOrders();
      const results = copies(grid);
      await openMenu(grid, 3, 'ticket');
      expect(widgetOf(grid, 3, 'ticket')?.textContent).to.equal('Open');
      await chooseItem(grid, 'Copy');
      expect((await results[0]).text).to.equal(data[3].ticket);
      await openMenu(grid, 3, 'done');
      await chooseItem(grid, 'Copy');
      expect((await results[1]).text).to.equal(String(data[3].done));
      await openMenu(grid, 3, 'name');
      await chooseItem(grid, 'Copy');
      expect((await results[2]).text).to.equal(data[3].name);
      // A calculated cell copies its result.
      await openMenu(grid, 3, 'total');
      await chooseItem(grid, 'Copy');
      expect((await results[3]).text).to.equal(String(total(data[3])));
    });
  });

  describe('find and the other features', () => {
    it('searches what a renderer cell displays and flags the cell', async () => {
      const { grid, data } = await mountOrders(30);
      // The button shows "Open" in every row; the value under it is the ticket number.
      expect(await findCount(grid, 'Open', ['ticket'])).to.equal(data.length);
      expect(await findCount(grid, 'T-1', ['ticket'])).to.equal(0);
      const flagged = cellAt(grid, 2, 'ticket');
      expect(await findCount(grid, 'open', ['ticket'])).to.equal(data.length);
      expect(flagged.getAttribute('data-find')).to.equal('match');
      // The widget is still the only content: no text was written beside it.
      expect(flagged.textContent).to.equal('Open');
      expect(flagged.querySelectorAll('mark').length).to.equal(0);
      // A boolean mark displays Yes or No.
      expect(await findCount(grid, 'yes', ['done'])).to.equal(
        data.filter((row) => row.done).length,
      );
      expect(await findCount(grid, 'true', ['done'])).to.equal(0);
      // A link and a badge display their value.
      expect(await findCount(grid, 'Order 1', ['name'])).to.equal(
        data.filter((row) => row.name.includes('Order 1')).length,
      );
      expect(await findCount(grid, 'blocked', ['status'])).to.equal(
        data.filter((row) => row.status === 'blocked').length,
      );
      // Going to a match marks that cell as the current one.
      grid.findNext();
      await grid.whenIdle();
      const active = grid.activeCell as { rowIndex: number; columnId: string };
      expect(active.columnId).to.equal('status');
      expect(cellAt(grid, active.rowIndex, 'status').getAttribute('data-find')).to.equal('current');
      await expect(grid).to.be.accessible();
      grid.find = null;
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[data-find]').length).to.equal(0);
      expect(widgetOf(grid, 2, 'ticket')?.textContent).to.equal('Open');
    });

    it('searches the displayed results of calculated columns', async () => {
      const { grid, data } = await mountOrders(40, { locale: 'en-US' });
      const shown = (row: Order) => total(row).toLocaleString('en-US');
      expect(await findCount(grid, '120', ['total'])).to.equal(
        data.filter((row) => shown(row).includes('120')).length,
      );
      expect(await findCount(grid, 'large', ['size'])).to.equal(
        data.filter((row) => size(row) === 'large').length,
      );
      const marks = [...root(grid).querySelectorAll('[part~="find-match"]')].map(
        (el) => el.textContent,
      );
      expect(marks.length).to.be.greaterThan(0);
      expect(marks.every((text) => text === 'large')).to.equal(true);
    });

    it('sees staged values and follows an edit, a fill, a commit and a discard', async () => {
      const { grid, data } = await mountOrders(20, {
        editBatch: true,
        fillHandle: true,
      });
      expect(await findCount(grid, 'zebra')).to.equal(0);
      // A pending value is what the cell displays, so it is found.
      let done = finished(grid);
      await edit(grid, 1, 'name', 'zebra one');
      expect((await done).matchCount).to.equal(1);
      expect(data[1].name).to.equal('Order 1');
      expect(cellAt(grid, 1, 'name').getAttribute('data-find')).to.equal('match');
      // A fill of the pending value into the next two rows.
      grid.ranges = [{ startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'name' }] as never;
      grid.focusCell(1, 'name');
      done = finished(grid);
      press(grid, 'd', { ctrlKey: true });
      expect((await done).matchCount).to.equal(3);
      // The commit writes them; they are still found.
      done = finished(grid);
      expect(grid.commitEdits().committed).to.equal(3);
      expect((await done).matchCount).to.equal(3);
      expect(data[3].name).to.equal('zebra one');
      // A further pending value that is then discarded.
      done = finished(grid);
      await edit(grid, 5, 'name', 'zebra two');
      expect((await done).matchCount).to.equal(4);
      done = finished(grid);
      grid.discardEdits();
      expect((await done).matchCount).to.equal(3);
      // An edit that removes a match.
      grid.editBatch = false;
      done = finished(grid);
      await edit(grid, 1, 'name', 'Order 1');
      expect((await done).matchCount).to.equal(2);
    });
  });

  describe('notes and the other features', () => {
    const notes = (): AeGridNote[] => [
      { rowId: 'o3', columnId: 'total', text: 'checked' },
      { rowId: 'o7', columnId: 'name', text: 'call back' },
      { rowId: 'o12', columnId: 'status', text: 'why blocked?' },
    ];

    it('follow their rows through the advanced filter, the row filter and a calculated sort', async () => {
      const { grid, data } = await mountOrders(30, { notes: notes() });
      expect(noted(grid)).to.deep.equal(['o12/status', 'o3/total', 'o7/name']);
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          {
            column: 'total',
            kind: 'number',
            op: 'equals',
            value: total(data[3]),
          },
          { column: 'id', kind: 'text', op: 'equals', value: 'o12' },
        ],
      };
      await grid.whenIdle();
      const kept = data.filter((row) => total(row) === total(data[3]) || row.id === 'o12');
      expect(rowIds(grid)).to.deep.equal(kept.map((row) => row.id));
      expect(noted(grid)).to.deep.equal(
        ['o12/status', 'o3/total', 'o7/name'].filter((entry) =>
          kept.some((row) => entry.startsWith(`${row.id}/`)),
        ),
      );
      grid.advancedFilter = null;
      grid.rowFilter = { ids: ['o7', 'o12', 'o20'] };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(['o7', 'o12', 'o20']);
      expect(noted(grid)).to.deep.equal(['o12/status', 'o7/name']);
      grid.rowFilter = { ids: ['o7'], mode: 'exclude' };
      await grid.whenIdle();
      expect(noted(grid).includes('o7/name')).to.equal(false);
      grid.rowFilter = null;
      // Sorted by a calculated column, the notes are on the same rows at their new places.
      grid.sort = [{ column: 'total', direction: 'desc' }];
      await grid.whenIdle();
      const sorted = [...data].sort((a, b) => total(b) - total(a));
      expect(rowIds(grid).slice(0, 5)).to.deep.equal(sorted.slice(0, 5).map((row) => row.id));
      const at = sorted.findIndex((row) => row.id === 'o3');
      grid.scrollToRow(at);
      await grid.whenIdle();
      expect(cellAt(grid, at, 'total').hasAttribute('data-note')).to.equal(true);
      expect(cellAt(grid, at, 'total').getAttribute('aria-description')).to.equal('Note: checked');
      expect(grid.showNote(at, 'total')).to.equal(true);
    });

    it('keep their description next to a formula error and a pending mark', async () => {
      const data = orders(6);
      const grid = await mount({
        columns: [
          ...columns(),
          {
            id: 'ratio',
            header: 'Ratio',
            width: 90,
            formula: '[price] / ([qty] - 1)',
          },
        ],
        data,
        rowId: 'id',
        editMode: 'apply',
        editBatch: true,
        notes: [
          { rowId: 'o0', columnId: 'ratio', text: 'divides by zero' },
          { rowId: 'o1', columnId: 'price', text: 'ask sales' },
        ],
      });
      // Row 0 has qty 1: the ratio is an error, and the cell has a note as well.
      const error = cellAt(grid, 0, 'ratio');
      expect(error.textContent).to.equal('#DIV/0!');
      const description = error.getAttribute('aria-description') ?? '';
      expect(description).to.contain('Note: divides by zero');
      expect(description).to.contain('zero');
      expect(description.length).to.be.greaterThan('Note: divides by zero'.length);
      // A pending change on a cell with a note: mark, part and both descriptions.
      await edit(grid, 1, 'price', '99');
      const pending = cellAt(grid, 1, 'price');
      expect(pending.getAttribute('part')).to.equal('cell cell-pending');
      expect(pending.hasAttribute('data-note')).to.equal(true);
      expect(pending.getAttribute('aria-description')).to.equal('Note: ask sales');
      expect((pending.getAttribute('aria-describedby') ?? '') !== '').to.equal(true);
      grid.discardEdits();
      await grid.whenIdle();
      expect(pending.getAttribute('part')).to.equal('cell');
      expect(pending.getAttribute('aria-description')).to.equal('Note: ask sales');
      expect(pending.hasAttribute('aria-describedby')).to.equal(false);
      await expect(grid).to.be.accessible();
    });

    it('keeps the tone of a cell that gets and loses a pending mark', async () => {
      const { grid } = await mountOrders(
        10,
        { editBatch: true },
        {
          qty: {
            conditional: [{ when: { op: 'gt', value: 3 }, tone: 'positive' }],
          } as never,
        },
      );
      const toned = cellAt(grid, 3, 'qty');
      expect(toned.getAttribute('part')).to.equal('cell tone-positive');
      const described = toned.getAttribute('aria-describedby') as string;
      await edit(grid, 3, 'qty', '5');
      expect(toned.getAttribute('part')).to.equal('cell tone-positive cell-pending');
      expect((toned.getAttribute('aria-describedby') as string).startsWith(described)).to.equal(
        true,
      );
      grid.discardEdits();
      await grid.whenIdle();
      expect(toned.getAttribute('part')).to.equal('cell tone-positive');
      expect(toned.getAttribute('aria-describedby')).to.equal(described);
    });
  });

  describe('fill, paste and the calculated and renderer columns', () => {
    it('refuses to fill a calculated column and fills the others', async () => {
      const { grid, data } = await mountOrders(12, { fillHandle: true });
      const fills = collect<AeGridFillEventDetail>(grid, 'ae-grid-fill');
      const totalsBefore = data.map(total);
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'qty', endColumn: 'size' }] as never;
      grid.focusCell(0, 'qty');
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(fills.length).to.equal(1);
      // qty is filled; total and size are computed and say why they are skipped.
      expect(fills[0].changes.every((change) => change.columnId === 'qty')).to.equal(true);
      expect(fills[0].changes.length).to.equal(3);
      expect(
        fills[0].skipped.map((entry) => `${entry.columnId}:${entry.reason}`).sort(),
      ).to.deep.equal(
        ['size', 'size', 'size', 'total', 'total', 'total'].map((id) => `${id}:read-only`),
      );
      for (let r = 1; r <= 3; r++) expect(data[r].qty).to.equal(data[0].qty);
      // The calculated cells follow the filled inputs; nothing was written into them.
      for (let r = 1; r <= 3; r++) {
        expect(textAt(grid, r, 'total')).to.equal(String(data[r].price * data[0].qty));
        expect('total' in data[r]).to.equal(false);
      }
      expect(textAt(grid, 0, 'total')).to.equal(String(totalsBefore[0]));
      expect(live()).to.contain('skipped');
    });

    it('fills a renderer column with the value', async () => {
      const { grid, data } = await mountOrders(8, { fillHandle: true });
      grid.ranges = [{ startRow: 2, endRow: 4, startColumn: 'name', endColumn: 'status' }] as never;
      grid.focusCell(2, 'name');
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      for (const r of [3, 4]) {
        expect(data[r].name).to.equal('Order 2');
        expect(data[r].status).to.equal(data[2].status);
        const link = widgetOf(grid, r, 'name') as HTMLAnchorElement;
        expect(link.textContent).to.equal('Order 2');
        // The link's address comes from another field of the row, which the fill did not touch.
        expect(link.href).to.equal(data[r].url);
        expect(widgetOf(grid, r, 'status')?.textContent).to.equal(data[2].status);
      }
    });

    it('refuses a paste into a calculated column and writes the rest', async () => {
      const { grid, data } = await mountOrders(8);
      const pastes = collect<AeGridPasteEventDetail>(grid, 'ae-grid-paste');
      const cellEdits = collect<unknown>(grid, 'ae-grid-cell-edit');
      grid.focusCell(1, 'qty');
      // qty, total, size for two rows.
      pasteText(grid, '7\t999\thuge\r\n8\t998\ttiny');
      await grid.whenIdle();
      expect(pastes.length).to.equal(1);
      expect(cellEdits.length).to.equal(0);
      expect(data[1].qty).to.equal(7);
      expect(data[2].qty).to.equal(8);
      const rejected = pastes[0].rejected.map(
        (entry) => `${entry.rowIndex}/${entry.columnId}/${entry.reason}`,
      );
      expect(rejected.sort()).to.deep.equal(
        ['1/size', '1/total', '2/size', '2/total'].map((entry) => `${entry}/read-only`),
      );
      expect(pastes[0].applied).to.equal(2);
      // The calculated cells show what the formula gives for the pasted inputs.
      expect(textAt(grid, 1, 'total')).to.equal(String(data[1].price * 7));
      expect(textAt(grid, 2, 'total')).to.equal(String(data[2].price * 8));
      expect(textAt(grid, 1, 'size')).to.equal(data[1].price * 7 >= 100 ? 'large' : 'small');
      // A paste that only targets a calculated cell changes nothing and says so.
      grid.ranges = [];
      grid.focusCell(4, 'total');
      pasteText(grid, '5');
      await grid.whenIdle();
      expect(pastes[1].applied).to.equal(0);
      expect(pastes[1].rejected.length).to.equal(1);
      expect(textAt(grid, 4, 'total')).to.equal(String(total(data[4])));
    });

    it('pastes values into renderer columns', async () => {
      const { grid, data } = await mountOrders(8);
      grid.focusCell(2, 'name');
      pasteText(grid, 'Renamed\tblocked');
      await grid.whenIdle();
      expect(data[2].name).to.equal('Renamed');
      expect(data[2].status).to.equal('blocked');
      expect(widgetOf(grid, 2, 'name')?.textContent).to.equal('Renamed');
      expect(widgetOf(grid, 2, 'status')?.textContent).to.equal('blocked');
      // A value the select editor does not offer is refused, as it is in a text cell.
      grid.ranges = [];
      grid.focusCell(3, 'status');
      const pastes = collect<AeGridPasteEventDetail>(grid, 'ae-grid-paste');
      pasteText(grid, 'unknown');
      await grid.whenIdle();
      expect(pastes[0].applied).to.equal(0);
      expect(data[3].status).to.equal(STATUSES[0]);
    });
  });

  describe('batch editing with calculated columns and aggregates', () => {
    it('computes formulas and aggregates from committed values until the commit', async () => {
      const { grid, data } = await mountOrders(12, {
        editBatch: true,
        group: [{ column: 'status' }],
        grandTotal: true,
      });
      grid.expandAll();
      await grid.whenIdle();
      const groupSum = (status: string, of: (row: Order) => number) =>
        data.filter((row) => row.status === status).reduce((sum, row) => sum + of(row), 0);
      const aggregates = (rowIndex: number) =>
        (
          grid.getRow(rowIndex) as unknown as {
            group: { aggregates: Record<string, number> };
          }
        ).group.aggregates;
      // Row 0 is the group row of the first status; row 1 its first data row.
      const first = grid.getRow(1)?.rowId as string;
      const row = data.find((entry) => entry.id === first) as Order;
      const committedTotal = total(row);
      const qtySum = groupSum(row.status, (entry) => entry.qty);
      const totalSum = groupSum(row.status, total);
      expect(aggregates(0).qty).to.equal(qtySum);
      expect(aggregates(0).total).to.equal(totalSum);
      await edit(grid, 1, 'qty', '50');
      // The cell shows the pending value; the formula and the aggregates still read `data`.
      expect(textAt(grid, 1, 'qty')).to.equal('50');
      expect(row.qty).to.not.equal(50);
      expect(textAt(grid, 1, 'total')).to.equal(String(committedTotal));
      expect(aggregates(0).qty).to.equal(qtySum);
      expect(aggregates(0).total).to.equal(totalSum);
      expect(cellAt(grid, 1, 'total').hasAttribute('data-pending')).to.equal(false);
      // A copy carries what the cells show: the pending input and the committed result.
      grid.ranges = [{ startRow: 1, endRow: 1, startColumn: 'qty', endColumn: 'total' }] as never;
      grid.focusCell(1, 'qty');
      expect(copyEvent(grid).text).to.equal(`50\t${committedTotal}`);
      expect(grid.commitEdits().committed).to.equal(1);
      await grid.whenIdle();
      expect(row.qty).to.equal(50);
      const at = rowIds(grid).indexOf(first);
      const viewIndex = [...Array(grid.rowCount).keys()].find(
        (index) => grid.getRow(index)?.rowId === first,
      ) as number;
      expect(at).to.be.greaterThan(-1);
      expect(textAt(grid, viewIndex, 'total')).to.equal(String(row.price * 50));
      expect(aggregates(0).qty).to.equal(groupSum(row.status, (entry) => entry.qty));
      expect(aggregates(0).total).to.equal(groupSum(row.status, total));
    });

    it('filters by committed values while a change is pending, and by the new ones after', async () => {
      const { grid, data } = await mountOrders(30, { editBatch: true });
      const big = (row: Order) => total(row) >= 150;
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'total', kind: 'number', op: 'gte', value: 150 }],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(data.filter(big).map((row) => row.id));
      // Stage a change that would take the first row out: it stays until the commit.
      const firstId = rowIds(grid)[0] as string;
      await edit(grid, 0, 'qty', '1');
      expect(rowIds(grid)[0]).to.equal(firstId);
      expect(textAt(grid, 0, 'qty')).to.equal('1');
      grid.commitEdits();
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(data.filter(big).map((row) => row.id));
      expect(rowIds(grid).includes(firstId)).to.equal(
        big(data.find((row) => row.id === firstId) as Order),
      );
      // The row filter names rows, so a pending change never moves a row in or out of it.
      grid.advancedFilter = null;
      grid.rowFilter = { ids: ['o1', 'o2'] };
      await grid.whenIdle();
      await edit(grid, 0, 'name', 'changed');
      expect(rowIds(grid)).to.deep.equal(['o1', 'o2']);
      expect(grid.pendingCount).to.equal(1);
    });

    it('filters calculated columns with the advanced filter, the typed bar and the row filter together', async () => {
      const { grid, data } = await mountOrders(60, { advancedFilterBar: true });
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { column: 'size', kind: 'text', op: 'equals', value: 'large' },
          {
            op: 'or',
            conditions: [
              { column: 'total', kind: 'number', op: 'lt', value: 130 },
              {
                column: 'status',
                kind: 'text',
                op: 'equals',
                value: 'blocked',
              },
            ],
          },
        ],
      };
      await grid.whenIdle();
      const reference = (row: Order) =>
        size(row) === 'large' && (total(row) < 130 || row.status === 'blocked');
      expect(rowIds(grid)).to.deep.equal(data.filter(reference).map((row) => row.id));
      const some = data
        .filter(reference)
        .slice(0, 3)
        .map((row) => row.id);
      grid.rowFilter = { ids: [...some, 'o0'] };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data
          .filter((row) => reference(row) && [...some, 'o0'].includes(row.id))
          .map((row) => row.id),
      );
      // The bar shows the filter in words, calculated columns by their headers.
      const summary = root(grid).querySelector('[part="advanced-filter-summary"]') as HTMLElement;
      expect(summary.textContent).to.contain('Size');
      expect(summary.textContent).to.contain('Total');
    });
  });

  describe('keys that more than one feature could take', () => {
    const editorOpen = (grid: AeGrid) => root(grid).querySelector('[part="editor"]') !== null;

    it('gives F2 to the editor and Shift+F2 to the note, whatever the column shows', async () => {
      const { grid } = await mountOrders(20, { notes: [] });
      for (const id of ['price', 'name', 'status']) {
        grid.focusCell(1, id);
        expect(press(grid, 'F2'), id).to.equal(false);
        expect(editorOpen(grid), id).to.equal(true);
        expect(noteEditor(grid), id).to.equal(null);
        press(grid, 'Escape');
        expect(editorOpen(grid), id).to.equal(false);
        expect(press(grid, 'F2', { shiftKey: true }), id).to.equal(false);
        expect(editorOpen(grid), id).to.equal(false);
        expect(noteEditor(grid), id).to.not.equal(null);
        press(grid, 'Escape');
        expect(noteEditor(grid), id).to.equal(null);
        expect(root(grid).activeElement === cellAt(grid, 1, id), id).to.equal(true);
      }
      // A calculated cell is read-only: F2 opens nothing there, Shift+F2 still writes a note.
      grid.focusCell(1, 'total');
      press(grid, 'F2');
      expect(editorOpen(grid)).to.equal(false);
      press(grid, 'F2', { shiftKey: true });
      expect(noteEditor(grid)).to.not.equal(null);
      press(grid, 'Escape');
      // A header has no notes: F2 goes to the column's filter there, with or without Shift.
      grid.focusCell(-1, 'price');
      press(grid, 'F2', { shiftKey: true });
      expect(noteEditor(grid)).to.equal(null);
      expect(root(grid).querySelector('[part~="filter-panel"]')).to.not.equal(null);
      grid.closePopups();
    });

    it('performs a link or a button on Enter also where the column can be edited, and edits with F2', async () => {
      const { grid, data } = await mountOrders(
        20,
        { selectionMode: 'multiple' },
        { ticket: { editable: true } },
      );
      const actions = collect<{ rowId: AeGridRowId; columnId: string; action: string }>(
        grid,
        'ae-grid-cell-action',
      );
      let followed = 0;
      root(grid).addEventListener(
        'click',
        (event) => {
          if (!(event.target as Element).closest('a')) return;
          followed++;
          event.preventDefault();
        },
        true,
      );
      // Link in an editable column: Enter follows it, Space selects the row, F2 and typing edit.
      grid.focusCell(2, 'name');
      expect(press(grid, 'Enter')).to.equal(false);
      expect(followed).to.equal(1);
      expect(editorOpen(grid)).to.equal(false);
      expect(press(grid, ' ')).to.equal(false);
      expect(grid.selectedRowIds).to.deep.equal(['o2']);
      expect(followed).to.equal(1);
      press(grid, 'F2');
      expect(editorOpen(grid)).to.equal(true);
      (editorInput(grid) as HTMLInputElement).value = 'Renamed';
      (editorInput(grid) as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
      // Inside the editor Enter commits; it does not follow the link.
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(data[2].name).to.equal('Renamed');
      expect(followed).to.equal(1);
      expect(widgetOf(grid, 2, 'name')?.textContent).to.equal('Renamed');

      // Button in an editable column: Enter and Space press it; the row is not selected by it.
      grid.focusCell(3, 'ticket');
      expect(press(grid, 'Enter')).to.equal(false);
      expect(press(grid, ' ')).to.equal(false);
      expect(
        actions.map((detail) => `${detail.rowId}/${detail.columnId}/${detail.action}`),
      ).to.deep.equal(['o3/ticket/open-ticket', 'o3/ticket/open-ticket']);
      expect(editorOpen(grid)).to.equal(false);
      expect(grid.selectedRowIds).to.deep.equal(['o2']);
      press(grid, 'F2');
      expect(editorOpen(grid)).to.equal(true);
      press(grid, 'Escape');
      // A printable key starts an edit there as on any editable cell.
      press(grid, 'x');
      expect(editorOpen(grid)).to.equal(true);
      expect((editorInput(grid) as HTMLInputElement).value).to.equal('x');
      press(grid, 'Escape');
      expect(actions.length).to.equal(2);
      // From any other cell of the row Space selects it.
      grid.focusCell(3, 'id');
      press(grid, ' ');
      expect(grid.selectedRowIds).to.deep.equal(['o2', 'o3']);
    });

    it('fills with Ctrl+D and Ctrl+R only from a cell, and only while the fill handle is on', async () => {
      const { grid, data } = await mountOrders(20, { fillHandle: true });
      const fills = collect<AeGridFillEventDetail>(grid, 'ae-grid-fill');
      grid.focusCell(3, 'price');
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(fills.length).to.equal(1);
      expect(data[3].price).to.equal(data[2].price);
      // In an editor the key is the editor's: nothing is filled.
      grid.startEditing(4, 'price');
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(true);
      expect(press(grid, 'r', { ctrlKey: true })).to.equal(true);
      press(grid, 'Escape');
      // In the find bar it is the field's.
      grid.openFind();
      expect(root(grid).activeElement === findInput(grid)).to.equal(true);
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(true);
      grid.closeFind();
      // In an open menu the menu keeps the keys.
      await openMenu(grid, 5, 'price');
      press(grid, 'd', { ctrlKey: true });
      grid.closeContextMenu();
      await grid.whenIdle();
      expect(fills.length).to.equal(1);
      // Off: the browser's.
      grid.fillHandle = false;
      await grid.whenIdle();
      grid.focusCell(6, 'price');
      expect(press(grid, 'd', { ctrlKey: true })).to.equal(true);
      expect(fills.length).to.equal(1);
    });

    it('opens find with Ctrl+F from a cell, and leaves the key to an open editor and to the side bar', async () => {
      const { grid, data } = await mountOrders(20, { sideBar: { open: 'columns' } });
      grid.focusCell(1, 'price');
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(false);
      expect(root(grid).activeElement === findInput(grid)).to.equal(true);
      // Again in the bar: the text is selected, a second bar is not opened.
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(false);
      expect(root(grid).querySelectorAll('[part~="find-bar"]').length).to.equal(1);
      grid.closeFind();
      // In a cell editor every key is the editor's: the grid does not take Ctrl+F there, and
      // the value being typed is neither committed nor lost.
      grid.startEditing(1, 'price');
      const input = editorInput(grid) as HTMLInputElement;
      input.value = '77';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(true);
      expect(editorOpen(grid)).to.equal(true);
      expect(findBar(grid)).to.equal(null);
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(data[1].price).to.equal(77);
      // The side bar is a panel of its own, with its own search fields: the key is not taken
      // there either. From a header cell it is.
      const tree = root(grid).querySelector('[role="tree"]') as HTMLElement;
      tree.focus();
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(true);
      expect(findBar(grid)).to.equal(null);
      grid.focusCell(-1, 'price');
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(false);
      expect(root(grid).activeElement === findInput(grid)).to.equal(true);
      grid.closeFind();
      // Ctrl+Shift+F and Ctrl+Alt+F are not the grid's.
      grid.focusCell(1, 'price');
      expect(press(grid, 'f', { ctrlKey: true, shiftKey: true })).to.equal(true);
      expect(findBar(grid)).to.equal(null);
    });

    it('opens the cell menu on a cell and the column menu on a header, with Shift+F10 and ContextMenu', async () => {
      const { grid } = await mountOrders(20, { notes: [], fillHandle: true });
      for (const [key, init] of [
        ['F10', { shiftKey: true }],
        ['ContextMenu', {}],
      ] as const) {
        for (const id of ['price', 'name', 'ticket', 'total']) {
          grid.focusCell(2, id);
          expect(press(grid, key, init), `${key} on ${id}`).to.equal(false);
          await grid.whenIdle();
          expect(contextMenu(grid), `${key} on ${id}`).to.not.equal(null);
          press(grid, 'Escape');
          expect(contextMenu(grid)).to.equal(null);
          expect(root(grid).activeElement === cellAt(grid, 2, id)).to.equal(true);
        }
        grid.focusCell(-1, 'price');
        expect(press(grid, key, init)).to.equal(false);
        await grid.whenIdle();
        expect(contextMenu(grid)).to.equal(null);
        expect(root(grid).querySelector('[role="menu"]')).to.not.equal(null);
        press(grid, 'Escape');
        expect(root(grid).querySelector('[role="menu"]')).to.equal(null);
      }
      // In an editor the key is the editor's (the browser's menu for the text field).
      grid.startEditing(2, 'price');
      expect(press(grid, 'F10', { shiftKey: true })).to.equal(true);
      expect(contextMenu(grid)).to.equal(null);
      press(grid, 'Escape');
    });

    it('closes the innermost thing first on Escape', async () => {
      const { grid } = await mountOrders(
        20,
        {
          notes: [{ rowId: 'o2', columnId: 'price', text: 'Check this price' }],
          fillHandle: true,
          editBatch: true,
        },
        { price: { tooltip: 'Net price' } as never },
      );
      const note = () => root(grid).querySelector<HTMLElement>('[part~="note"]');
      grid.openFind();
      findInput(grid).value = 'Order';
      findInput(grid).dispatchEvent(new Event('input', { bubbles: true }));
      grid.focusCell(2, 'price');
      grid.ranges = [{ startRow: 2, endRow: 4, startColumn: 'price', endColumn: 'qty' }];
      await grid.whenIdle();
      // Submenu, menu.
      await openMenu(grid, 2, 'price');
      expect(contextMenu(grid)).to.not.equal(null);
      press(grid, 'Escape');
      expect(contextMenu(grid)).to.equal(null);
      expect(grid.ranges.length).to.equal(1);
      expect(findBar(grid)).to.not.equal(null);
      // Editor: Escape cancels it and nothing else.
      press(grid, 'F2');
      expect(editorOpen(grid)).to.equal(true);
      press(grid, 'Escape');
      expect(editorOpen(grid)).to.equal(false);
      expect(grid.ranges.length).to.equal(1);
      // Note popover (shown on focus), then the range, then the find bar.
      grid.showNote(2, 'price');
      await grid.whenIdle();
      expect(note()).to.not.equal(null);
      press(grid, 'Escape');
      expect(note()).to.equal(null);
      expect(grid.ranges.length).to.equal(1);
      expect(findBar(grid)).to.not.equal(null);
      press(grid, 'Escape');
      expect(grid.ranges).to.deep.equal([]);
      expect(findBar(grid)).to.not.equal(null);
      press(grid, 'Escape');
      expect(findBar(grid)).to.equal(null);
      expect(root(grid).activeElement === cellAt(grid, 2, 'price')).to.equal(true);
      // Nothing left to close: pending edits are not discarded by Escape.
      await edit(grid, 3, 'price', '99');
      expect(grid.pendingCount).to.equal(1);
      press(grid, 'Escape');
      press(grid, 'Escape');
      expect(grid.pendingCount).to.equal(1);
      // Note editor over a find bar: the editor closes, the bar stays.
      grid.openFind();
      grid.editNote(4, 'price');
      await grid.whenIdle();
      expect(noteEditor(grid)).to.not.equal(null);
      press(grid, 'Escape');
      expect(noteEditor(grid)).to.equal(null);
      expect(findBar(grid)).to.not.equal(null);
      grid.closeFind();
    });
  });

  // ---- side bar
  const tree = (grid: AeGrid) => root(grid).querySelector('[role="tree"]') as HTMLElement;
  const treeItems = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('[role="treeitem"]')].sort(
      (a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')),
    );
  const treeLabels = (grid: AeGrid) =>
    treeItems(grid).map((el) => el.querySelector('.option-label')?.textContent);
  const treeItem = (grid: AeGrid, label: string) =>
    treeItems(grid).find(
      (el) => el.querySelector('.option-label')?.textContent === label,
    ) as HTMLElement;
  const zone = (grid: AeGrid, name: string) =>
    root(grid).querySelector(`[part="side-zone"][aria-label="${name}"]`) as HTMLElement;
  const zoneItems = (grid: AeGrid, name: string) =>
    [...zone(grid, name).querySelectorAll('li')].map(
      (el) => el.querySelector('.option-label')?.textContent,
    );
  const headers = (grid: AeGrid) =>
    headerCells(grid).map((el) => el.querySelector('[part="header-label"]')?.textContent);
  function keyOn(target: HTMLElement, name: string, init: KeyboardEventInit = {}): void {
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

  describe('the side bar and the other features', () => {
    it('lists calculated and renderer columns, hides and reorders them, and aggregates them', async () => {
      const { grid, data } = await mountOrders(
        40,
        { sideBar: { open: 'columns' }, group: [{ column: 'status' }] },
        {},
        // Tall enough for the windowed tree to hold every column above the three zones.
        { width: 1300, height: 640 },
      );
      expect(treeLabels(grid)).to.deep.equal([
        'ID',
        'Name',
        'Status',
        'Price',
        'Qty',
        'Total',
        'Size',
        'Done',
        'Ticket',
      ]);
      // Hide and show a calculated column and a renderer column.
      for (const name of ['Total', 'Name', 'Ticket']) {
        treeItem(grid, name).click();
        await grid.whenIdle();
        expect(headers(grid).includes(name), name).to.equal(false);
        expect(treeItem(grid, name).getAttribute('aria-checked')).to.equal('false');
        treeItem(grid, name).click();
        await grid.whenIdle();
        expect(headers(grid).includes(name), name).to.equal(true);
      }
      // A column another formula reads may be hidden: the formula still has its value.
      treeItem(grid, 'Price').click();
      await grid.whenIdle();
      grid.expandAll();
      await grid.whenIdle();
      const firstData = (() => {
        for (let i = 0; i < grid.rowCount; i++) if (grid.getRowKind(i) === 'data') return i;
        return -1;
      })();
      const firstRow = data.find((row) => row.id === grid.getRow(firstData)?.rowId) as Order;
      expect(textAt(grid, firstData, 'total')).to.equal(String(total(firstRow)));
      treeItem(grid, 'Price').click();
      await grid.whenIdle();

      // Reorder with the keyboard: the calculated column moves before Qty, a renderer column too.
      tree(grid).focus();
      keyOn(tree(grid), 'Home');
      for (let i = 0; i < 5; i++) keyOn(tree(grid), 'ArrowDown');
      keyOn(tree(grid), 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(treeLabels(grid).slice(3, 6)).to.deep.equal(['Price', 'Total', 'Qty']);
      expect(headers(grid).slice(3, 6)).to.deep.equal(['Price', 'Total', 'Qty']);
      expect(textAt(grid, firstData, 'total')).to.equal(String(total(firstRow)));
      keyOn(tree(grid), 'End');
      keyOn(tree(grid), 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(treeLabels(grid).slice(-2)).to.deep.equal(['Ticket', 'Done']);
      expect(widgetOf(grid, firstData, 'ticket')?.textContent).to.equal('Open');

      // Values: the calculated column is there with its aggregate, which can be changed.
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Total', 'Qty']);
      const changes = collect<{ columnId: string; aggregate: string | null; source: string }>(
        grid,
        'ae-grid-aggregate-change',
      );
      const pick = (name: string) =>
        zone(grid, 'Values').querySelector(`[aria-label="Aggregate of ${name}"]`) as HTMLElement;
      await choose(grid, pick('Total'), 'max');
      expect(changes).to.deep.equal([{ columnId: 'total', aggregate: 'max', source: 'user' }]);
      const group = grid.getRow(0) as unknown as {
        group: { key: unknown; aggregates: Record<string, unknown> };
      };
      const inGroup = data.filter((row) => row.status === group.group.key);
      expect(group.group.aggregates.total).to.equal(Math.max(...inGroup.map(total)));
      expect(group.group.aggregates.qty).to.equal(inGroup.reduce((sum, row) => sum + row.qty, 0));
      // The choice is view state (`grid.aggregates`); the definitions, formula included, are untouched.
      expect(grid.columns.find((column) => column.id === 'total')?.formula).to.equal(
        '[price] * [qty]',
      );
      expect(textAt(grid, firstData, 'total')).to.equal(String(total(firstRow)));
      // A renderer column counts; a text formula has no sum.
      const add = () => zone(grid, 'Values').querySelector('[data-k="values:add"]') as HTMLElement;
      await choose(grid, add(), 'name');
      expect(grid.aggregates.name).to.equal('count');
      expect(grid.columns.find((column) => column.id === 'name')?.cell).to.deep.equal({
        kind: 'link',
        hrefField: 'url',
      });
      expect(widgetOf(grid, firstData, 'name')?.tagName).to.equal('A');
      await choose(grid, add(), 'size');
      expect(grid.aggregates.size).to.equal('count');
      const ofSize = pick('Size') as HTMLSelectElement;
      expect([...ofSize.options].map((option) => option.value).includes('sum')).to.equal(false);
      (
        zone(grid, 'Values').querySelector(
          'button[aria-label="Remove Total from Values"]',
        ) as HTMLElement
      ).click();
      await grid.whenIdle();
      await wait(0);
      expect(zoneItems(grid, 'Values')).to.deep.equal(['Name', 'Qty', 'Size']);
      expect(textAt(grid, firstData, 'total')).to.equal(String(total(firstRow)));
    });

    it('keeps the focused control in sight at 400 px with the side bar, the find bar, a menu and an editor', async function () {
      this.timeout(60000);
      const { grid } = await mountOrders(
        30,
        {
          sideBar: { open: 'columns' },
          notes: [{ rowId: 'o1', columnId: 'name', text: 'Call back' }],
          fillHandle: true,
          editBatch: true,
          advancedFilterBar: true,
        },
        {},
        { width: 400, height: 400 },
      );
      const box = () => grid.getBoundingClientRect();
      /** The element is what a press on its start and on its middle would reach. */
      const reachable = (el: Element, what: string) => {
        const rect = el.getBoundingClientRect();
        expect(rect.width, `${what} width`).to.be.greaterThan(0);
        for (const x of [rect.left + Math.min(6, rect.width / 2), rect.left + rect.width / 2]) {
          const hit = root(grid).elementFromPoint(x, rect.top + rect.height / 2);
          expect(hit === el || el.contains(hit), `${what} is covered at ${Math.round(x)}`).to.equal(
            true,
          );
        }
      };
      const inside = (el: Element, what: string) => {
        const rect = el.getBoundingClientRect();
        expect(rect.left, `${what} left`).to.be.at.least(box().left - 0.5);
        expect(rect.right, `${what} right`).to.be.at.most(box().right + 0.5);
      };
      const check = async (state: string) => {
        const focus = root(grid).activeElement as HTMLElement;
        expect(focus, state).to.not.equal(null);
        const shown = focus.getAttribute('aria-activedescendant');
        reachable(shown ? (root(grid).getElementById(shown) as HTMLElement) : focus, state);
        await expect(grid, state).to.be.accessible();
      };

      /** The same state in light, in dark and in forced colours. */
      const inEveryScheme = async (state: string) => {
        await check(state);
        await media({ colorScheme: 'dark' });
        grid.style.colorScheme = 'dark';
        await pause(50);
        await check(`${state}, dark`);
        grid.style.colorScheme = '';
        await media({ forcedColors: 'active' });
        await pause(50);
        await check(`${state}, forced colours`);
        await media({});
        await pause(50);
      };

      grid.focusCell(0, 'id');
      await check('side bar');
      grid.openFind();
      await grid.whenIdle();
      inside(findBar(grid) as HTMLElement, 'find bar');
      await check('find bar');
      // The bar gets out of the way of what has the focus: the side bar's tree, a cell.
      tree(grid).focus();
      await grid.whenIdle();
      await check('tree with the find bar');
      inside(findBar(grid) as HTMLElement, 'find bar');
      for (const [rowIndex, id] of [
        [0, 'id'],
        [8, 'id'],
      ] as const) {
        grid.focusCell(rowIndex, id);
        await grid.whenIdle();
        await check(`cell ${rowIndex} with the find bar`);
      }
      // A menu over all of it.
      await openMenu(grid, 1, 'id');
      const menu = contextMenu(grid) as HTMLElement;
      expect(menu.getBoundingClientRect().left).to.be.at.least(0);
      expect(menu.getBoundingClientRect().right).to.be.at.most(
        document.documentElement.clientWidth,
      );
      await inEveryScheme('context menu');
      expect(contextMenu(grid)).to.not.equal(null);
      expect(findBar(grid)).to.not.equal(null);
      press(grid, 'Escape');
      // An editor, in the narrow viewport that is left.
      grid.focusCell(1, 'name');
      press(grid, 'F2');
      await grid.whenIdle();
      expect(root(grid).activeElement === editorInput(grid)).to.equal(true);
      await inEveryScheme('editor');
      expect(root(grid).activeElement === editorInput(grid)).to.equal(true);
      press(grid, 'Escape');
      // The builder at this width.
      grid.closeFind();
      grid.openAdvancedFilter();
      await grid.whenIdle();
      const dialog = root(grid).querySelector('[part~="advanced-filter-popup"]') as HTMLElement;
      expect(dialog.getBoundingClientRect().right).to.be.at.most(
        document.documentElement.clientWidth,
      );
      await inEveryScheme('builder');
      // A real press in the builder is the builder's: it does not fall through to the rows.
      const selects = () => dialog.querySelectorAll('select').length;
      const before = selects();
      const add = [...dialog.querySelectorAll('button')].find(
        (el) => el.textContent === 'Add condition',
      ) as HTMLElement;
      const at = add.getBoundingClientRect();
      await mouseClick(at.left + at.width / 2, at.top + at.height / 2);
      await grid.whenIdle();
      expect(root(grid).querySelector('[part~="advanced-filter-popup"]') === dialog).to.equal(true);
      expect(selects()).to.be.greaterThan(before);
      grid.closeAdvancedFilter();
    });
  });

  describe('removal and re-insertion', () => {
    it('works again by real interaction, every event once', async function () {
      this.timeout(60000);
      const { grid, data } = await mountOrders(
        30,
        {
          sideBar: { open: 'columns' },
          notes: [],
          fillHandle: true,
          editBatch: true,
          advancedFilterBar: true,
          selectionMode: 'multiple',
        },
        {
          status: {
            editor: { kind: 'richSelect', asyncOptions: true } as never,
          },
        },
        { width: 1400, height: 500 },
      );
      // Everything was open once before the grid leaves.
      grid.openFind();
      await openMenu(grid, 1, 'price');
      grid.closeContextMenu();
      grid.showNote(1, 'price');
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      await wait(20);
      parent.append(grid);
      await grid.whenIdle();
      expect(findBar(grid)).to.equal(null);
      expect(contextMenu(grid)).to.equal(null);

      const counts: Record<string, number> = {};
      const names = [
        'ae-grid-context-menu',
        'ae-grid-context-menu-action',
        'ae-grid-note-change',
        'ae-grid-find',
        'ae-grid-fill',
        'ae-grid-pending-change',
        'ae-grid-edits-commit',
        'ae-grid-cell-action',
        'ae-grid-editor-options-request',
        'ae-grid-filter',
        'ae-grid-column-visibility',
        'ae-grid-aggregate-change',
        'ae-grid-formula-issues',
      ];
      for (const name of names) {
        counts[name] = 0;
        grid.addEventListener(name, (event) => {
          if (name === 'ae-grid-find' && (event as CustomEvent).detail.searching) return;
          counts[name]++;
        });
      }
      const seen = (name: string) => counts[`ae-grid-${name}`];

      // Context menu and a note, by keyboard.
      grid.focusCell(2, 'total');
      await keyPress('Shift+F10');
      await grid.whenIdle();
      expect(seen('context-menu')).to.equal(1);
      await chooseItem(grid, 'Add note…');
      expect(seen('context-menu-action')).to.equal(1);
      noteArea(grid).value = 'Looks high';
      noteButton(grid, 'Save').click();
      await grid.whenIdle();
      expect(seen('note-change')).to.equal(1);
      expect(noted(grid)).to.deep.equal(['o2/total']);

      // Find, by real keys.
      grid.focusCell(0, 'id');
      await keyPress('Control+f');
      expect(root(grid).activeElement === findInput(grid)).to.equal(true);
      const found = finished(grid);
      findInput(grid).value = 'Order 2';
      findInput(grid).dispatchEvent(new Event('input', { bubbles: true }));
      expect((await found).matchCount).to.equal(11);
      await wait(50);
      // The count, then the first match the bar went to.
      expect(seen('find')).to.equal(2);
      await keyPress('Escape');
      expect(findBar(grid)).to.equal(null);
      expect(seen('find')).to.equal(3);

      // Fill and edit: staged; the formula waits for the commit.
      grid.focusCell(3, 'price');
      await keyPress('Control+d');
      await grid.whenIdle();
      expect(seen('fill')).to.equal(1);
      expect(seen('pending-change')).to.equal(1);
      await keyPress('F2');
      await keyPress('Control+a');
      await keyPress('4');
      await keyPress('2');
      await keyPress('Enter');
      await grid.whenIdle();
      expect(seen('pending-change')).to.equal(2);
      expect(textAt(grid, 3, 'price')).to.equal('42');
      expect(textAt(grid, 3, 'total')).to.equal(String(total(data[3])));
      await openMenu(grid, 3, 'price');
      await chooseItem(grid, 'Commit pending changes');
      expect(seen('edits-commit')).to.equal(1);
      expect(seen('context-menu')).to.equal(2);
      expect(seen('context-menu-action')).to.equal(2);
      expect(data[3].price).to.equal(42);
      expect(textAt(grid, 3, 'total')).to.equal(String(42 * data[3].qty));
      expect(grid.pendingCount).to.equal(0);

      // A button cell and an editor that asks for its options.
      grid.focusCell(4, 'ticket');
      await keyPress('Enter');
      expect(seen('cell-action')).to.equal(1);
      grid.focusCell(4, 'status');
      await keyPress('F2');
      await keyPress('ArrowDown');
      await wait(400);
      expect(seen('editor-options-request')).to.equal(1);
      await keyPress('Escape');
      await keyPress('Escape');
      expect(root(grid).querySelector('[part="editor"]')).to.equal(null);

      // The advanced filter, typed; over a calculated column.
      const field = root(grid).querySelector('[part~="advanced-filter-input"]') as HTMLInputElement;
      field.focus();
      field.value = '[Total] >= 100';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await keyPress('Enter');
      await grid.whenIdle();
      expect(seen('filter')).to.equal(1);
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => total(row) >= 100).map((row) => row.id),
      );

      // The side bar.
      tree(grid).focus();
      await keyPress('Space');
      await grid.whenIdle();
      expect(seen('column-visibility')).to.equal(1);
      expect(grid.view.hidden).to.deep.equal(['id']);
      await choose(
        grid,
        zone(grid, 'Values').querySelector('[data-k="values:add"]') as HTMLElement,
        'price',
      );
      expect(seen('aggregate-change')).to.equal(1);

      // A formula that stops making sense is reported once.
      grid.columns = grid.columns.map((column) =>
        column.id === 'size' ? { ...column, formula: '[nowhere] + 1' } : column,
      );
      await grid.whenIdle();
      expect(seen('formula-issues')).to.equal(1);
      expect(grid.formulaIssues.length).to.equal(1);
      // Nothing fired a second time behind the scenes.
      expect(counts).to.deep.equal({
        'ae-grid-context-menu': 2,
        'ae-grid-context-menu-action': 2,
        'ae-grid-note-change': 1,
        'ae-grid-find': 3,
        'ae-grid-fill': 1,
        'ae-grid-pending-change': 3,
        'ae-grid-edits-commit': 1,
        'ae-grid-cell-action': 1,
        'ae-grid-editor-options-request': 1,
        'ae-grid-filter': 1,
        'ae-grid-column-visibility': 1,
        'ae-grid-aggregate-change': 1,
        'ae-grid-formula-issues': 1,
      });
    });
  });

  describe('formula guard', () => {
    it('guards every text that leaves the grid: both clipboard flavours and CSV', async () => {
      const signs = ['=', '+', '-', '@'];
      const rows = signs.map((sign, i) => ({
        id: `r${i}`,
        sign,
        text: `${sign}SUM(A1:A9)`,
        site: `${sign}cmd|' /C calc'!A0`,
        open: `${sign}2+5`,
        state: `${sign}state`,
        flag: i % 2 === 0,
        pick: `${sign}v`,
        tags: [`${sign}a`, `${sign}b`],
        n: i === 0 ? 0 : -i,
      }));
      const grid = await mount(
        {
          columns: [
            { id: 'sign', header: '=Sign', width: 60 },
            { id: 'text', header: '+Text', width: 110, editable: true },
            // Renderers: what leaves is the value, never the widget's own label.
            {
              id: 'site',
              width: 110,
              cell: { kind: 'link', hrefTemplate: 'https://example.com/{id}' },
            },
            { id: 'open', width: 90, cell: { kind: 'button', label: '=Open', action: 'go' } },
            { id: 'state', width: 90, cell: { kind: 'badge' } },
            // A boolean in the column's own words is text shaped by the page.
            {
              id: 'flag',
              type: 'boolean',
              width: 80,
              format: { kind: 'boolean', trueText: '+yes', falseText: '-no' },
              cell: { kind: 'boolean' },
            },
            // Choices: option labels that look like formulas, single and multiple.
            {
              id: 'pick',
              width: 90,
              editable: true,
              editor: {
                kind: 'richSelect',
                options: signs.map((sign) => ({ value: `${sign}v`, label: `${sign}Label` })),
              },
            },
            {
              id: 'tags',
              width: 110,
              editable: true,
              editor: {
                kind: 'richSelect',
                multiple: true,
                options: signs.flatMap((sign) => [`${sign}a`, `${sign}b`]),
              },
            },
            { id: 'n', type: 'number', width: 60 },
            // Calculated: text results, a numeric result and an error marker.
            { id: 'made', type: 'text', width: 100, formula: 'CONCAT([sign], "1+1")' },
            {
              id: 'shown',
              type: 'text',
              width: 100,
              formula: 'CONCAT([sign], "x")',
              cell: { kind: 'badge' },
            },
            { id: 'num', width: 70, formula: '[n] * 3' },
            { id: 'err', width: 80, formula: '1 / [n]' },
          ] as never,
          data: rows,
          rowId: 'id',
          editMode: 'apply',
          editBatch: true,
          notes: [{ rowId: 'r0', columnId: 'text', text: '=HYPERLINK("https://example.com")' }],
          clipboardOptions: { guardFormulas: true, headers: true },
        },
        { width: 1400, height: 300 },
      );
      // A staged value is what a copy and an export read.
      await edit(grid, 1, 'text', '@staged');
      expect(grid.pendingCount).to.equal(1);

      const risky = /^[=+\-@\t\r]/;
      const number = /^-?\d+(\.\d+)?$/;
      const unguarded = (fields: string[]) =>
        fields.filter((field) => risky.test(field) && !number.test(field));
      const tableOf = (html: string) =>
        [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('tr')].map((tr) =>
          [...tr.querySelectorAll('td,th')].map((cell) => cell.textContent ?? ''),
        );
      const all = grid.columns.map((column) => column.id);

      for (const values of ['formatted', 'raw'] as const) {
        grid.clipboardOptions = { guardFormulas: true, headers: true, values };
        grid.focusCell(0, 'sign');
        press(grid, 'a', { ctrlKey: true });
        const copied = copyEvent(grid);
        const lines = copied.text.split('\n').map((line) => line.split('\t'));
        const table = tableOf(copied.html);
        expect(lines.length, values).to.equal(5);
        expect(table, values).to.deep.equal(lines);
        expect(unguarded(lines.flat()), `text, ${values}`).to.deep.equal([]);
        const at = (line: number, id: string) => lines[line][all.indexOf(id)];
        // Headers.
        expect(at(0, 'sign')).to.equal("'=Sign");
        expect(at(0, 'text')).to.equal("'+Text");
        signs.forEach((sign, i) => {
          const line = i + 1;
          expect(at(line, 'sign')).to.equal(`'${sign}`);
          expect(at(line, 'text')).to.equal(i === 1 ? "'@staged" : `'${sign}SUM(A1:A9)`);
          // Link, button and badge cells: the value, guarded; never "=Open".
          expect(at(line, 'site')).to.equal(`'${sign}cmd|' /C calc'!A0`);
          expect(at(line, 'open')).to.equal(`'${sign}2+5`);
          expect(at(line, 'state')).to.equal(`'${sign}state`);
          expect(at(line, 'pick').startsWith(`'${sign}`), at(line, 'pick')).to.equal(true);
          expect(at(line, 'tags')).to.equal(`'${sign}a, ${sign}b`);
          expect(at(line, 'made')).to.equal(`'${sign}1+1`);
          expect(at(line, 'shown')).to.equal(`'${sign}x`);
          // Numbers keep their sign; an error marker is no formula.
          expect(at(line, 'n')).to.equal(String(rows[i].n));
          expect(at(line, 'num')).to.equal(String(rows[i].n * 3));
          expect(at(line, 'err')).to.equal(i === 0 ? '#DIV/0!' : String(1 / rows[i].n));
        });
        // The boolean in the column's words is guarded as text; raw, it is true/false.
        expect(lines.slice(1).map((line) => line[all.indexOf('flag')])).to.deep.equal(
          values === 'formatted'
            ? ["'+yes", "'-no", "'+yes", "'-no"]
            : ['true', 'false', 'true', 'false'],
        );
        expect(copied.text).to.not.contain('Open');
        expect(copied.text).to.not.contain('HYPERLINK');
        expect(copied.html).to.not.contain('HYPERLINK');

        const csv = (await (await grid.exportCsv({ values, delimiter: '\t' } as never)).text())
          .split('\r\n')
          .slice(0, -1)
          .map((line) => line.split('\t'));
        expect(csv.length, `csv ${values}`).to.equal(5);
        expect(unguarded(csv.flat()), `csv, ${values}`).to.deep.equal([]);
        expect(csv.map((line) => line.length)).to.deep.equal(Array(5).fill(all.length));
        expect(csv[2][all.indexOf('text')]).to.equal("'@staged");
        expect(csv[1][all.indexOf('made')]).to.equal("'=1+1");
        expect(csv.flat().join(' ')).to.not.contain('HYPERLINK');
      }
      press(grid, 'Escape');

      // Without the guard everything is as stored, so the guard is what made the difference.
      grid.clipboardOptions = { headers: false };
      grid.focusCell(0, 'sign');
      press(grid, 'a', { ctrlKey: true });
      const open = copyEvent(grid).text.split('\n')[0].split('\t');
      expect(open[all.indexOf('text')]).to.equal('=SUM(A1:A9)');
      expect(open[all.indexOf('made')]).to.equal('=1+1');
      expect(open[all.indexOf('tags')]).to.equal('=a, =b');
    });
  });

  describe('at one million rows', () => {
    const n = 1_000_000;
    const ROW = 32;
    /** Renderer columns, three calculated columns (one of them text) and notes over columnar data. */
    function big() {
      const { data, columns: defs } = columnar(n, 5);
      const cells: Array<AeGridColumn['cell']> = [
        undefined,
        { kind: 'progress', max: 100000 },
        { kind: 'rating', max: 5 },
        { kind: 'badge', tone: 'info' },
        { kind: 'button', label: 'Go', action: 'go' },
      ];
      const all: AeGridColumn[] = [
        ...defs.map((column, index) => ({
          ...column,
          width: 100,
          editable: index === 3,
          cell: cells[index],
        })),
        { id: 'double', header: 'Double', width: 100, formula: '[c1] * 2' },
        { id: 'sum', header: 'Sum', width: 100, formula: '[double] + [c2]' },
        {
          id: 'band',
          header: 'Band',
          type: 'text',
          width: 80,
          formula: 'IF([c3] >= 50000, "high", "low")',
        },
      ];
      const notes: AeGridNote[] = [];
      for (let i = 0; i < 20000; i++) {
        notes.push({ rowId: i * 50, columnId: i % 2 ? 'c1' : 'sum', text: `Note ${i}` });
      }
      return { data, columns: all, notes, c: data.columns as Record<string, Float64Array> };
    }
    const scrollTop = async (grid: AeGrid, top: number) => {
      (root(grid).querySelector('[part="viewport"]') as HTMLElement).scrollTop = top;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await grid.whenIdle();
    };

    it('keeps the DOM bounded through a long sweep with renderers, notes, find marks and pending cells', async function () {
      this.timeout(240000);
      const { data, columns: defs, notes, c } = big();
      const grid = await mount(
        { columns: defs, data, notes, editMode: 'apply', editBatch: true, fillHandle: true },
        { width: 900, height: 400 },
      );
      expect(grid.formulaIssues).to.deep.equal([]);
      const done = finished(grid);
      grid.find = { query: '7' };
      expect((await done).matchCount).to.be.greaterThan(1000);
      for (let i = 0; i < 10; i++) {
        grid.focusCell(i * 100000, 'c3');
        grid.paste(String(i));
      }
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(10);
      const count = () => root(grid).querySelectorAll('*').length;
      const sweep = async () => {
        for (let step = 0; step <= 40; step++)
          await scrollTop(grid, Math.floor((ROW * n * step) / 40));
        for (let step = 40; step >= 0; step -= 7)
          await scrollTop(grid, Math.floor((ROW * n * step) / 40));
      };
      await sweep();
      const before = count();
      expect(before).to.be.lessThan(1500);
      await sweep();
      await sweep();
      const after = count();
      console.log(`[wave3 perf] DOM nodes after one sweep ${before}, after three ${after}`);
      expect(after).to.equal(before);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      // The far end is right: a calculated cell, its note, a renderer.
      const last = n - 1;
      grid.focusCell(last, 'sum');
      await grid.whenIdle();
      expect(textAt(grid, last, 'sum')).to.equal(String(c.c1[last] * 2 + c.c2[last]));
      expect(textAt(grid, last, 'band')).to.equal(c.c3[last] >= 50000 ? 'high' : 'low');
      grid.focusCell(999_950, 'c1');
      await grid.whenIdle();
      expect(cellAt(grid, 999_950, 'c1').querySelector('[part="note-marker"]')).to.not.equal(null);
      expect(widgetOf(grid, 999_950, 'c1')?.getAttribute('aria-valuenow')).to.equal(
        String(c.c1[999_950]),
      );
    });

    it('keeps main-thread tasks short while it finds, filters and calculates', async function () {
      this.timeout(300000);
      const { data, columns: defs, notes, c } = big();
      // Everything the test itself computes is ready before the observer starts.
      let expected = 0;
      for (let i = 0; i < n; i++) {
        if (c.c3[i] >= 50000 && (c.c1[i] * 2 + c.c2[i] > 250000 || c.c1[i] < 1000)) expected++;
      }
      const ids = new Int32Array(n / 2);
      for (let i = 0; i < ids.length; i++) ids[i] = i * 2;
      const next = columnar(n, 5).data;
      const grid = await mount({ columns: defs, data, notes }, { width: 900, height: 400 });
      await pause(400);
      const tasks: number[] = [];
      const marks: Array<[string, number]> = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tasks.push(entry.duration);
      });
      observer.observe({ entryTypes: ['longtask'] });
      // Each change starts in a task of its own, as a key press or a click would.
      const inTask = (name: string, change: () => void | Promise<unknown>) =>
        new Promise<void>((resolve) => {
          setTimeout(async () => {
            const from = tasks.length;
            const start = performance.now();
            await change();
            await pause(0);
            await grid.whenIdle();
            const took = performance.now() - start;
            await pause(80);
            const worst = Math.max(0, ...tasks.slice(from));
            marks.push([
              `${name}: ${Math.round(took)} ms, longest task ${Math.round(worst)} ms`,
              worst,
            ]);
            resolve();
          }, 30);
        });
      const found = () => finished(grid);
      await inTask('find "77" in every column', () => {
        const done = found();
        grid.find = { query: '77' };
        return done;
      });
      await inTask('find "78" in every column', () => {
        const done = found();
        grid.find = { query: '78' };
        return done;
      });
      for (let i = 0; i < 3; i++) await inTask('next match', () => void grid.findNext());
      await inTask('find in a calculated column', () => {
        const done = found();
        grid.find = { query: 'high', columns: ['band'] };
        return done;
      });
      // A text no cell shows: every cell of every column is looked at.
      let none = -1;
      await inTask('find a text that is nowhere (8,000,000 cells)', async () => {
        const done = found();
        grid.find = { query: 'nowhere-1' };
        none = (await done).matchCount;
      });
      expect(none).to.equal(0);
      await inTask('close find', () => void (grid.find = null));
      await inTask('advanced filter over calculated columns', () => {
        grid.advancedFilter = {
          op: 'and',
          conditions: [
            { column: 'band', kind: 'text', op: 'equals', value: 'high' },
            {
              op: 'or',
              conditions: [
                { column: 'sum', kind: 'number', op: 'gt', value: 250000 },
                { column: 'c1', kind: 'number', op: 'lt', value: 1000 },
              ],
            },
          ],
        };
      });
      expect(grid.rowCount).to.equal(expected);
      await inTask('sort by a calculated column', () => {
        grid.sort = [{ column: 'sum', direction: 'desc' }];
      });
      await inTask('find under the filter and the sort', () => {
        const done = found();
        grid.find = { query: '99' };
        return done;
      });
      await inTask('clear the filter, the sort and the find', () => {
        grid.find = null;
        grid.sort = [];
        grid.advancedFilter = null;
      });
      await inTask('row filter with 500,000 ids', () => {
        grid.rowFilter = { ids };
      });
      expect(grid.rowCount).to.equal(n / 2);
      await inTask('clear the row filter', () => void (grid.rowFilter = null));
      // New data: the three calculated columns are computed again.
      await inTask('new data, three calculated columns', () => {
        grid.data = next;
      });
      expect(grid.rowCount).to.equal(n);
      for (let step = 1; step <= 10; step++) {
        await inTask(`scroll ${step}`, () => scrollTop(grid, Math.floor((ROW * n * step) / 10)));
      }
      observer.disconnect();
      const worst = Math.max(0, ...tasks);
      console.log(`[wave3 perf] ${marks.map(([text]) => text).join('; ')}`);
      console.log(
        `[wave3 perf] long tasks (> 50 ms): ${tasks.length}, longest ${Math.round(worst)} ms`,
      );
      // 50 ms is what a long task is; the test machine is shared, so a task may take up to
      // twice that before this fails (as in responsiveness.test.ts).
      expect(
        worst,
        marks
          .filter(([, ms]) => ms >= 50)
          .map(([text]) => text)
          .join('; '),
      ).to.be.lessThan(100);
    });
  });

  describe('moving rows', () => {
    it('is refused while the advanced filter or the row filter hides rows', async () => {
      const { grid, data } = await mountOrders(12, { rowDrag: true });
      const order = () => data.map((row) => row.id).join();
      const start = order();
      const moves = collect<unknown>(grid, 'ae-grid-row-move');
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'total', kind: 'number', op: 'gte', value: 50 }],
      };
      await grid.whenIdle();
      grid.focusCell(1, 'id');
      expect(press(grid, 'ArrowDown', { altKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(order()).to.equal(start);
      expect(live()).to.contain('sorted, filtered or grouped');
      grid.advancedFilter = null;
      grid.rowFilter = { ids: ['o0', 'o1', 'o5', 'o7'] };
      await grid.whenIdle();
      grid.focusCell(1, 'id');
      press(grid, 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      expect(order()).to.equal(start);
      expect(moves.length).to.equal(0);
      // Without them the row moves.
      grid.rowFilter = null;
      await grid.whenIdle();
      grid.focusCell(1, 'id');
      press(grid, 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      expect(moves.length).to.equal(1);
      expect(data.slice(0, 3).map((row) => row.id)).to.deep.equal(['o0', 'o2', 'o1']);
      // The calculated column and the renderer cells follow the row.
      expect(textAt(grid, 2, 'total')).to.equal(String(total(data[2])));
      expect(widgetOf(grid, 2, 'name')?.textContent).to.equal('Order 1');
    });
  });
});
