/**
 * What the features of the second and the third wave do together: pivot, aggregates, the status
 * bar, the total row, server-side rows, master/detail and pinned rows on one side; the cell
 * context menu, find, notes, the fill handle, batch editing, the richer editors, cell renderers,
 * the advanced filter, the row filter, the side bar and calculated columns on the other.
 * Public interface only: properties, methods, events, the shadow DOM through roles, ARIA and
 * parts, and real key and pointer input.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridColumn,
  AeGridContextMenuEventDetail,
  AeGridCutEventDetail,
  AeGridEditsCommitEventDetail,
  AeGridFindEventDetail,
  AeGridRowsRequestEventDetail,
  AeGridView,
} from '../src/index';
import { mount, press, root } from './helpers';
import { media, pause } from './input';

interface Order {
  id: string;
  name: string;
  url: string;
  status: string;
  price: number;
  qty: number;
  year: number;
  done: boolean;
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
      year: 2020 + (i % 2),
      done: i % 2 === 0,
    });
  }
  return out;
}

const total = (row: Order) => row.price * row.qty;

/** Editable columns, renderer columns and a calculated column side by side. */
const columns = (): AeGridColumn[] => [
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
  { id: 'qty', header: 'Qty', type: 'number', width: 80, editable: true, aggregate: 'sum' },
  { id: 'total', header: 'Total', width: 100, formula: '[price] * [qty]', aggregate: 'sum' },
  { id: 'year', header: 'Year', type: 'number', width: 80 },
  { id: 'done', header: 'Done', type: 'boolean', width: 80, cell: { kind: 'boolean' } },
];

const PIVOT = {
  rows: [{ column: 'status' }],
  columns: [{ column: 'year' }],
  values: [
    { column: 'total', aggregate: 'sum' },
    { column: 'qty', aggregate: 'sum' },
  ],
  grandTotal: true,
} as const;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent ?? '';
const textAt = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId)?.textContent ?? '';

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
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

// ---- context menu
const contextMenu = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part~="context-menu"]');
const labelOf = (el: Element) => el.querySelector('.menu-label')?.textContent ?? '';
const menuEntries = (grid: AeGrid) =>
  [
    ...(contextMenu(grid) as HTMLElement).querySelectorAll<HTMLElement>(
      '[role="menuitem"],[role="menuitemcheckbox"]',
    ),
  ].filter((el) => el.closest('[role="menu"]') === contextMenu(grid));
/** The labels of the open menu: every item, and the ones that can be chosen. */
function menuState(grid: AeGrid): { all: string[]; enabled: string[] } {
  const entries = menuEntries(grid);
  return {
    all: entries.map(labelOf),
    enabled: entries.filter((el) => el.getAttribute('aria-disabled') !== 'true').map(labelOf),
  };
}
const menuItem = (grid: AeGrid, label: string) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].find(
    (el) => labelOf(el) === label,
  ) as HTMLElement;

/** Open the menu of a cell with Shift+F10; null when none opens. */
async function openMenu(
  grid: AeGrid,
  rowIndex: number,
  columnId: string,
): Promise<{ all: string[]; enabled: string[] } | null> {
  grid.closeContextMenu();
  grid.focusCell(rowIndex, columnId);
  press(grid, 'F10', { shiftKey: true });
  await grid.whenIdle();
  return contextMenu(grid) ? menuState(grid) : null;
}

// ---- find
function found(grid: AeGrid, query: string): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.searching) return;
      grid.removeEventListener('ae-grid-find', listener);
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', listener);
    grid.find = { query };
  });
}

const noteMarkers = (grid: AeGrid) =>
  root(grid).querySelectorAll<HTMLElement>('[part="note-marker"]').length;
const noteEditor = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="note-editor"]');
/** The fill handle, when it is shown. */
function fillHandle(grid: AeGrid): HTMLElement | null {
  const handle = root(grid).querySelector<HTMLElement>('[part~="fill-handle"]');
  return handle && getComputedStyle(handle).display !== 'none' ? handle : null;
}

// ---- server-side rows
interface Served {
  requests: AeGridRowsRequestEventDetail[];
}

/**
 * Answer the grid's requests from `data`: rows 200 to 299 fail, rows from 400 on are never
 * answered (they stay loading), the rest is delivered at once.
 */
function serve(grid: AeGrid, data: Order[]): Served {
  const served: Served = { requests: [] };
  grid.addEventListener('ae-grid-rows-request', (event) => {
    const detail = (event as CustomEvent<AeGridRowsRequestEventDetail>).detail;
    served.requests.push(detail);
    if (detail.startRow >= 200 && detail.startRow < 300) {
      grid.failRows(detail.requestId, 'No rows today');
      return;
    }
    if (detail.startRow >= 400) return;
    grid.provideRows(detail.requestId, {
      rows: data.slice(detail.startRow, detail.endRow) as never,
      rowCount: data.length,
    });
  });
  return served;
}

async function settled(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await wait(120);
  await grid.whenIdle();
}

const EVERYTHING = {
  rowId: 'id',
  editMode: 'apply',
  editBatch: true,
  fillHandle: true,
  cellSelection: 'range',
  statusBar: true,
} as const;

describe('ae-grid second and third wave together', () => {
  describe('the cell context menu on every kind of row', () => {
    const CHANGING = [
      'Cut',
      'Paste',
      'Edit cell',
      'Clear cell',
      'Fill down',
      'Fill right',
      'Show note',
      'Add note…',
      'Delete note',
      'Filter by this value',
      "Clear this column's filter",
      'Group by this column',
    ];

    it('offers on a pivot cell and on the pivot total row only what applies to aggregates', async () => {
      const data = orders(60);
      const grid = await mount(
        { columns: columns(), data, ...EVERYTHING, pivot: PIVOT },
        { width: 1100, height: 400 },
      );
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      const value = grid.getPivotColumns().find((column) => column.kind === 'value')?.id as string;
      for (const rowIndex of [0, grid.rowCount - 1]) {
        const menu = await openMenu(grid, rowIndex, value);
        expect(menu, `row ${rowIndex}`).to.not.equal(null);
        // Nothing that changes data, notes or filters: the cells are aggregates.
        for (const label of CHANGING) expect(menu?.all, label).to.not.include(label);
        expect(menu?.enabled).to.include.members(['Copy', 'Copy with headers', 'Sort', 'Export']);
        expect(menu?.all).to.include.members(['Expand all', 'Collapse all', 'Pin column']);
        const request = requests[requests.length - 1];
        expect(request.rowKind).to.equal('pivot');
        expect(request.rowId).to.equal(grid.getRow(rowIndex)?.rowId);
        expect(request.value).to.equal(Number(textAt(grid, rowIndex, value).replace(/\D/g, '')));
        await expect(grid).to.be.accessible();
      }
      expect(requests[requests.length - 1].rowId).to.equal('total');
      // Copy copies the aggregate that is shown.
      await openMenu(grid, 0, value);
      const copied = new Promise<{ text: string }>((resolve) => {
        const copy = grid.copy.bind(grid);
        grid.copy = (options) => {
          const result = copy(options);
          void result.then(resolve as never);
          return result;
        };
      });
      menuItem(grid, 'Copy').click();
      const expected = data
        .filter((row) => row.status === 'blocked' && row.year === 2020)
        .reduce((sum, row) => sum + total(row), 0);
      expect((await copied).text).to.equal(String(expected));
      // The keyboard: the context menu key opens it too, Escape returns to the cell.
      grid.focusCell(1, value);
      press(grid, 'ContextMenu');
      await grid.whenIdle();
      expect(contextMenu(grid) !== null).to.equal(true);
      press(grid, 'Escape');
      expect(root(grid).activeElement === grid.getCellElement(1, value)).to.equal(true);
    });

    it('offers on the pinned total row and on group rows nothing about cells, and has no menu on pinned rows', async () => {
      const data = orders(60);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          group: [{ column: 'status' }],
          grandTotal: true,
          pinnedRows: { top: ['o2'] },
        },
        { width: 1100, height: 400 },
      );
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      const last = grid.rowCount - 1;
      expect(grid.getRowKind(last)).to.equal('total');
      // The total row is drawn in its band below the scrolling rows; a real right click reaches it.
      const totalCell = grid.getCellElement(last, 'total') as HTMLElement;
      const at = totalCell.getBoundingClientRect();
      totalCell.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          composed: true,
          cancelable: true,
          button: 2,
          clientX: at.left + 5,
          clientY: at.top + 5,
        }),
      );
      await grid.whenIdle();
      expect(requests[requests.length - 1].rowKind).to.equal('total');
      for (const label of CHANGING) expect(menuState(grid).all, label).to.not.include(label);
      expect(menuState(grid).enabled).to.include.members(['Expand all', 'Collapse all', 'Export']);
      grid.closeContextMenu();
      const group = await openMenu(grid, 0, 'name');
      expect(requests[requests.length - 1].rowKind).to.equal('group');
      for (const label of CHANGING) expect(group?.all, label).to.not.include(label);
      grid.closeContextMenu();

      // A pinned row is not a row of the view: the grid opens no menu there and leaves the
      // browser's alone.
      const before = requests.length;
      const pinned = grid.getPinnedCellElement('top', 0, 'name') as HTMLElement;
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        composed: true,
        cancelable: true,
        button: 2,
        clientX: 10,
        clientY: 10,
      });
      pinned.dispatchEvent(event);
      await grid.whenIdle();
      expect(event.defaultPrevented).to.equal(false);
      expect(contextMenu(grid) === null).to.equal(true);
      expect(requests.length).to.equal(before);
    });

    it('offers on calculated, read-only and renderer cells what can be done there', async () => {
      const data = orders(30);
      const grid = await mount(
        { columns: columns(), data, ...EVERYTHING, editBatch: false },
        { width: 1100, height: 400 },
      );
      // A calculated cell: nothing can change it.
      const calculated = await openMenu(grid, 1, 'total');
      for (const label of ['Cut', 'Clear cell', 'Fill down', 'Fill right', 'Edit cell']) {
        expect(calculated?.all, label).to.include(label);
        expect(calculated?.enabled, label).to.not.include(label);
      }
      expect(calculated?.enabled).to.include.members(['Copy', 'Filter by this value', 'Add note…']);
      // A renderer cell in an editable column: everything.
      const link = await openMenu(grid, 1, 'name');
      expect(link?.enabled).to.include.members(['Cut', 'Clear cell', 'Fill down', 'Edit cell']);
      grid.closeContextMenu();
    });

    it('cuts for real: the value of renderer cells, never calculated cells, and as pending edits in a batch', async () => {
      const data = orders(30);
      const grid = await mount(
        { columns: columns(), data, ...EVERYTHING, editBatch: false },
        { width: 1100, height: 400 },
      );
      const cuts = collect<AeGridCutEventDetail>(grid, 'ae-grid-cut');
      const written: string[] = [];
      const clipboard = navigator.clipboard;
      const original = clipboard.write?.bind(clipboard);
      const originalText = clipboard.writeText?.bind(clipboard);
      clipboard.writeText = async (text: string) => {
        written.push(text);
      };
      clipboard.write = async (items: ClipboardItem[]) => {
        written.push(await (await items[0].getType('text/plain')).text());
      };
      try {
        // name (a link, editable), price (editable) ... total (calculated), in rows 1 and 2.
        grid.ranges = [
          { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'total' },
        ] as never;
        await grid.whenIdle();
        await openMenu(grid, 1, 'name');
        expect(menuState(grid).enabled).to.include('Cut');
        menuItem(grid, 'Cut').click();
        await wait(50);
        await grid.whenIdle();
        expect(cuts.length).to.equal(1);
        // The copy holds the values (the link's text, not its address), the calculated ones too.
        expect(written[written.length - 1].split('\n')[0]).to.equal(
          ['Order 1', 'closed', '15', '2', '30'].join('\t'),
        );
        // name, status, price and qty of two rows were emptied; the calculated cells were left.
        expect(cuts[0].readOnly).to.equal(2);
        expect(cuts[0].cleared).to.equal(8 - cuts[0].required);
        expect(data[1].name).to.equal('');
        expect(data[1].price).to.equal(null);
        expect(textAt(grid, 1, 'total')).to.equal('0');
        expect(live()).to.contain('cannot be edited');

        // In a batch nothing is written: the cells are pending, and the calculated column still
        // shows what the stored values give.
        grid.editBatch = true;
        grid.ranges = [
          { startRow: 5, endRow: 5, startColumn: 'price', endColumn: 'total' },
        ] as never;
        await grid.whenIdle();
        await openMenu(grid, 5, 'price');
        menuItem(grid, 'Cut').click();
        await wait(50);
        await grid.whenIdle();
        expect(cuts.length).to.equal(2);
        expect(grid.pendingCount).to.equal(2);
        expect(data[5].price).to.equal(35);
        expect(textAt(grid, 5, 'price')).to.equal('');
        expect(textAt(grid, 5, 'total')).to.equal(String(total(data[5])));
        expect(written[written.length - 1]).to.equal(['35', '1', '35'].join('\t'));
      } finally {
        if (original) clipboard.write = original;
        if (originalText) clipboard.writeText = originalText;
      }
    });

    it('has no menu on rows that are loading or failed, and the full menu on loaded server rows', async () => {
      const data = orders(1000);
      const grid = await mount(
        { columns: columns().filter((column) => !column.formula), ...EVERYTHING },
        { width: 1100, height: 400 },
      );
      serve(grid, data);
      grid.remote = { rowCount: 1000 };
      await settled(grid);
      const requests = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      const loaded = await openMenu(grid, 3, 'price');
      expect(loaded?.enabled).to.include.members([
        'Copy',
        'Cut',
        'Edit cell',
        'Fill down',
        'Add note…',
        'Filter by this value',
      ]);
      // The grid does not group rows it does not have.
      expect(loaded?.all).to.not.include('Group by this column');
      expect(requests[requests.length - 1]).to.deep.include({ rowKind: 'data', rowId: 'o3' });
      grid.closeContextMenu();
      const before = requests.length;
      for (const [rowIndex, kind] of [
        [250, 'error'],
        [450, 'data'],
      ] as const) {
        grid.scrollToRow(rowIndex);
        await settled(grid);
        expect(grid.getRowKind(rowIndex)).to.equal(kind);
        expect(grid.getRow(rowIndex)?.data ?? null, `row ${rowIndex}`).to.equal(null);
        expect(await openMenu(grid, rowIndex, 'price'), `row ${rowIndex}`).to.equal(null);
        expect(grid.openContextMenu(rowIndex, 'price')).to.equal(false);
      }
      expect(requests.length).to.equal(before);
    });

    it('opens the nested grid’s own menu inside a detail, with renderers and editors working there', async () => {
      const data = orders(20).map((row, i) => ({
        ...row,
        lines: [
          { no: 1, sku: `=S${i}`, ok: true, qty: 2 },
          { no: 2, sku: 'B', ok: false, qty: 3 },
        ],
      }));
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          editBatch: false,
          clipboardOptions: { guardFormulas: true },
          detail: {
            field: 'lines',
            rowId: 'no',
            columns: [
              { id: 'no', type: 'number' },
              {
                id: 'sku',
                editable: true,
                editor: { kind: 'richSelect', options: ['A', 'B', 'C'] },
              },
              { id: 'ok', type: 'boolean', cell: { kind: 'boolean' } },
              { id: 'qty', type: 'number', editable: true },
              { id: 'double', formula: '[qty] * 2' },
            ],
          },
        },
        { width: 1100, height: 500 },
      );
      const outer = collect<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu');
      grid.setDetailExpanded('o0', true);
      await settled(grid);
      const nested = grid.getDetailElement('o0') as AeGrid;
      await nested.whenIdle();
      // Renderers and calculated columns inside the detail.
      expect(nested.getCellElement(0, 'ok')?.querySelector('[part~="cell-boolean"]')).to.not.equal(
        null,
      );
      expect(nested.getCellElement(1, 'double')?.textContent).to.equal('6');
      // Its own menu, and the outer grid hears nothing.
      const inner = collect<AeGridContextMenuEventDetail>(nested, 'ae-grid-context-menu');
      nested.focusCell(0, 'sku');
      press(nested, 'F10', { shiftKey: true });
      await nested.whenIdle();
      expect(contextMenu(nested) !== null).to.equal(true);
      expect(contextMenu(grid) === null).to.equal(true);
      expect(inner.length).to.equal(1);
      expect(outer.length).to.equal(0);
      nested.closeContextMenu();
      // The nested grid follows the outer one: it writes (editMode) and it guards formulas.
      expect(nested.editMode).to.equal('apply');
      const copied = await nested.copy({
        ranges: [{ startRow: 0, endRow: 0, startColumn: 'sku', endColumn: 'sku' }],
      } as never);
      expect(copied.text).to.equal("'=S0");
      // A richer editor inside the detail: the list opens, a choice is written into the row.
      expect(nested.startEditing(1, 'sku')).to.equal(true);
      await nested.whenIdle();
      const input = root(nested).querySelector('[part~="editor"] input, input[part~="editor"]');
      expect(input?.getAttribute('role')).to.equal('combobox');
      nested.stopEditing(true);
      expect(nested.applyEdits([{ rowId: 2, columnId: 'qty', value: 9 }]).applied).to.equal(1);
      await nested.whenIdle();
      expect(data[0].lines[1].qty).to.equal(9);
      expect(nested.getCellElement(1, 'double')?.textContent).to.equal('18');
      // Find in the outer grid does not look inside details.
      expect((await found(grid, '=S0')).matchCount).to.equal(0);
    });
  });

  describe('find, notes, fill and pending edits where rows are not plain rows', () => {
    it('finds the displayed text of pivot cells, and leaves notes, fill and editing out of a pivot', async () => {
      const data = orders(60);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          notes: [{ rowId: 'o1', columnId: 'name', text: 'A note' }],
        },
        { width: 1100, height: 400 },
      );
      expect(noteMarkers(grid)).to.equal(1);
      // An edit is pending when the pivot is turned on.
      grid.focusCell(4, 'qty');
      expect(grid.paste('99')?.applied).to.equal(1);
      expect(grid.pendingCount).to.equal(1);
      const pending = collect(grid, 'ae-grid-pending-change');
      grid.pivot = PIVOT;
      await grid.whenIdle();
      const value = grid.getPivotColumns().find((column) => column.kind === 'value')?.id as string;
      // The pivot is computed from stored values: a pending value does not feed it.
      const expected = data
        .filter((row) => row.status === 'blocked' && row.year === 2020)
        .reduce((sum, row) => sum + total(row), 0);
      expect(textAt(grid, 0, value)).to.equal(String(expected));
      // Find works on what the pivot shows: a row key, an aggregate.
      expect((await found(grid, 'blocked')).matchCount).to.equal(1);
      expect((await found(grid, String(expected))).matchCount).to.be.at.least(1);
      grid.find = null;
      // No notes on pivot rows: no marker, and neither the method nor Shift+F2 opens the editor.
      expect(noteMarkers(grid)).to.equal(0);
      expect(grid.editNote(0, value)).to.equal(false);
      grid.focusCell(0, value);
      press(grid, 'F2', { shiftKey: true });
      await grid.whenIdle();
      expect(noteEditor(grid) === null).to.equal(true);
      // No editing, no paste, no fill: nothing is staged and nothing is written.
      expect(grid.startEditing(0, value)).to.equal(false);
      expect(grid.paste('5')).to.equal(null);
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: value, endColumn: value }] as never;
      await grid.whenIdle();
      expect(fillHandle(grid) === null).to.equal(true);
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      grid.ranges = [];
      // The pending edit is still pending, unmarked (its cell is not shown), and cannot be
      // committed while the pivot is shown; that is said, not done silently.
      expect(grid.pendingCount).to.equal(1);
      expect(pending).to.deep.equal([]);
      expect(root(grid).querySelectorAll('[data-pending]').length).to.equal(0);
      const commits = collect<AeGridEditsCommitEventDetail>(grid, 'ae-grid-edits-commit');
      const said = await warnings(async () => {
        expect(grid.commitEdits()).to.deep.equal({ committed: 0, rejected: [], canceled: true });
      });
      expect(said.join('\n')).to.contain('pivot');
      expect(live()).to.contain('cannot be committed while a pivot is shown');
      expect(commits).to.deep.equal([]);
      const menu = await openMenu(grid, 0, value);
      expect(menu?.all).to.include.members(['Commit pending changes', 'Discard pending changes']);
      expect(menu?.enabled).to.not.include('Commit pending changes');
      expect(menu?.enabled).to.include('Discard pending changes');
      grid.closeContextMenu();
      // Back to the rows: the note and the pending edit are where they were, and commit works.
      grid.pivot = null;
      await grid.whenIdle();
      expect(noteMarkers(grid)).to.equal(1);
      expect(textAt(grid, 4, 'qty')).to.equal('99');
      expect(grid.commitEdits().committed).to.equal(1);
      expect(data[4].qty).to.equal(99);
    });

    it('refuses fill, paste, notes and editing on group rows and the total row', async () => {
      const data = orders(30);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          group: [{ column: 'status' }],
          grandTotal: true,
        },
        { width: 1100, height: 400 },
      );
      grid.expandAll();
      await grid.whenIdle();
      const last = grid.rowCount - 1;
      for (const rowIndex of [0, last]) {
        expect(grid.editNote(rowIndex, 'name'), `note ${rowIndex}`).to.equal(false);
        expect(grid.startEditing(rowIndex, 'qty'), `edit ${rowIndex}`).to.equal(false);
      }
      // A fill and a paste across a group row change the data rows and skip the group row.
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'qty', endColumn: 'qty' }] as never;
      await grid.whenIdle();
      grid.focusCell(0, 'qty');
      const pasted = grid.paste('7\n7\n7\n7');
      expect(pasted?.applied).to.equal(3);
      expect(grid.pendingCount).to.equal(3);
      // Aggregates (group rows, the total row, the status bar's row counts) read stored values
      // until the commit.
      const stored = data.reduce((sum, row) => sum + row.qty, 0);
      expect(textAt(grid, last, 'qty')).to.contain(String(stored));
      grid.commitEdits();
      await grid.whenIdle();
      const committed = data.reduce((sum, row) => sum + row.qty, 0);
      expect(committed).to.not.equal(stored);
      expect(textAt(grid, grid.rowCount - 1, 'qty')).to.contain(String(committed));
    });

    it('keeps notes, pending edits and fill on loaded server rows by row id, and searches the loaded rows', async () => {
      const data = orders(1000);
      const grid = await mount(
        {
          columns: columns().filter((column) => !column.formula),
          ...EVERYTHING,
          notes: [
            { rowId: 'o3', columnId: 'name', text: 'Server note' },
            // Row 450 is never loaded; its position must not be taken for an id.
            { rowId: 450, columnId: 'name', text: 'Not for a row that is loading' },
          ],
        },
        { width: 1100, height: 400 },
      );
      const served = serve(grid, data);
      grid.remote = { rowCount: 1000 };
      await settled(grid);
      expect(noteMarkers(grid)).to.equal(1);
      expect(grid.getCellElement(3, 'name')?.getAttribute('aria-description')).to.contain(
        'Server note',
      );
      // Find: the loaded rows only, said in the bar's count and in the event.
      const first = await found(grid, 'Order 45');
      expect(first.partial).to.equal(true);
      expect(first.matchCount).to.equal(1);
      expect(live()).to.contain('in the loaded rows');
      grid.find = null;
      // A staged edit and a fill on loaded rows.
      grid.focusCell(4, 'qty');
      expect(grid.paste('77')?.applied).to.equal(1);
      grid.ranges = [{ startRow: 4, endRow: 6, startColumn: 'qty', endColumn: 'qty' }] as never;
      await grid.whenIdle();
      expect(fillHandle(grid) !== null).to.equal(true);
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(3);
      expect([4, 5, 6].map((rowIndex) => textAt(grid, rowIndex, 'qty'))).to.deep.equal([
        '77',
        '77',
        '77',
      ]);
      grid.ranges = [];
      // Another server view (a sort): the staged edits stay pending by row id although their
      // rows are gone for a moment, and return to their cells when the rows load.
      const before = served.requests.length;
      grid.sort = [{ column: 'name', direction: 'asc' }];
      expect(grid.pendingCount).to.equal(3);
      await settled(grid);
      expect(served.requests.length).to.be.greaterThan(before);
      expect(grid.pendingCount).to.equal(3);
      expect(grid.pendingEdits.map((edit) => edit.rowId).sort()).to.deep.equal(['o4', 'o5', 'o6']);
      expect(textAt(grid, 4, 'qty')).to.equal('77');
      expect(grid.getCellElement(4, 'qty')?.getAttribute('part')).to.contain('cell-pending');
      // Nothing can be staged, pasted or noted on rows that are not loaded.
      grid.scrollToRow(450);
      await settled(grid);
      grid.focusCell(450, 'qty');
      expect(grid.paste('5')?.applied ?? 0).to.equal(0);
      expect(grid.editNote(450, 'name')).to.equal(false);
      expect(grid.getCellElement(450, 'name')?.hasAttribute('data-note')).to.equal(false);
      expect(grid.pendingCount).to.equal(3);
      // The commit event carries every edit; the grid writes the rows it has.
      const commits = collect<AeGridEditsCommitEventDetail>(grid, 'ae-grid-edits-commit');
      const result = grid.commitEdits();
      expect(commits.length).to.equal(1);
      expect(commits[0].edits.map((edit) => [edit.rowId, edit.columnId, edit.value])).to.deep.equal(
        [
          ['o4', 'qty', 77],
          ['o5', 'qty', 77],
          ['o6', 'qty', 77],
        ],
      );
      expect(result.committed + result.rejected.length).to.equal(3);
      for (const refusal of result.rejected) expect(refusal.reason).to.equal('not-loaded');
      expect(grid.pendingCount).to.equal(result.rejected.length);
    });

    it('shows pending values, renderer labels and calculated values in pinned rows, as text', async () => {
      const data = orders(40);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          notes: [{ rowId: 'o2', columnId: 'name', text: 'Pinned too' }],
          pinnedRows: { top: ['o2'], bottom: [{ name: 'Target', price: 5, qty: 2, done: true }] },
        },
        { width: 1100, height: 400 },
      );
      const pinned = (columnId: string) =>
        grid.getPinnedCellElement('top', 0, columnId) as HTMLElement;
      // The label of the boolean renderer and the calculated value, as the cell below shows them.
      expect(pinned('done').textContent).to.equal('Yes');
      expect(pinned('total').textContent).to.equal(String(total(data[2])));
      expect(pinned('name').textContent).to.equal('Order 2');
      expect(pinned('name').querySelector('a') === null).to.equal(true);
      // A pending value is shown and marked in both places; a fill reaches the row the same way.
      grid.focusCell(2, 'qty');
      expect(grid.paste('55')?.applied).to.equal(1);
      await grid.whenIdle();
      expect(pinned('qty').textContent).to.equal('55');
      expect(pinned('qty').getAttribute('part')).to.equal('pinned-cell cell-pending');
      expect(pinned('price').getAttribute('part')).to.equal('pinned-cell');
      await expect(grid).to.be.accessible();
      grid.discardEdits();
      await grid.whenIdle();
      expect(pinned('qty').textContent).to.equal(String(data[2].qty));
      expect(pinned('qty').getAttribute('part')).to.equal('pinned-cell');
      // The note is on the row among the scrolling rows; find counts that row once.
      expect(noteMarkers(grid)).to.equal(1);
      expect(pinned('name').hasAttribute('data-note')).to.equal(false);
      expect((await found(grid, 'Order 2')).matchCount).to.equal(11);
      // A row object of its own has no calculated values and no renderer labels.
      const own = (columnId: string) =>
        grid.getPinnedCellElement('bottom', 0, columnId) as HTMLElement;
      expect(own('name').textContent).to.equal('Target');
      expect(own('total').textContent).to.equal('');
    });
  });

  describe('calculated columns, filters and aggregates across both waves', () => {
    it('aggregates calculated columns in group rows, the pinned total row, the status bar and a pivot', async () => {
      const data = orders(60);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          editBatch: false,
          group: [{ column: 'status' }],
          grandTotal: true,
        },
        { width: 1100, height: 400 },
      );
      const sumOf = (rows: Order[]) => rows.reduce((sum, row) => sum + total(row), 0);
      const first = grid.getRow(0) as unknown as {
        group: { key: string; aggregates: Record<string, number> };
      };
      const inGroup = data.filter((row) => row.status === first.group.key);
      expect(first.group.aggregates.total).to.equal(sumOf(inGroup));
      const last = grid.rowCount - 1;
      expect(textAt(grid, last, 'total')).to.contain(String(sumOf(data)));
      // `aggregates` chooses another function for the calculated column; the total row follows.
      grid.aggregates = { total: 'max' };
      await grid.whenIdle();
      const again = grid.getRow(0) as unknown as { group: { aggregates: Record<string, number> } };
      expect(again.group.aggregates.total).to.equal(Math.max(...inGroup.map(total)));
      expect(textAt(grid, grid.rowCount - 1, 'total')).to.contain(
        String(Math.max(...data.map(total))),
      );
      // The status bar sums the calculated cells of a range.
      grid.expandAll();
      await grid.whenIdle();
      const statuses = collect<{ range: { sum: number; count: number } | null }>(
        grid,
        'ae-grid-status-change',
      );
      grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'total', endColumn: 'total' }] as never;
      await grid.whenIdle();
      await wait(50);
      const shown = [1, 2, 3, 4].map((rowIndex) => Number(textAt(grid, rowIndex, 'total')));
      const range = statuses[statuses.length - 1].range;
      expect(range?.count).to.equal(4);
      expect(range?.sum).to.equal(shown.reduce((a, b) => a + b, 0));
      grid.ranges = [];
      // A pivot whose value is the calculated column.
      grid.pivot = PIVOT;
      await grid.whenIdle();
      for (let rowIndex = 0; rowIndex < grid.rowCount - 1; rowIndex++) {
        const status = textAt(grid, rowIndex, 'pivot:rows');
        for (const year of [2020, 2021]) {
          expect(textAt(grid, rowIndex, `pivot:[${year}]:total:sum`), `${status} ${year}`).to.equal(
            String(sumOf(data.filter((row) => row.status === status && row.year === year))),
          );
        }
      }
      expect(
        Number(textAt(grid, grid.rowCount - 1, 'pivot:[2020]:total:sum').replace(/\D/g, '')),
      ).to.equal(sumOf(data.filter((row) => row.year === 2020)));
    });

    for (const count of [90, 60000]) {
      it(`filters a pivot by the advanced filter, the row filter and a compound column filter (${count} rows)`, async function () {
        this.timeout(30000);
        const data = orders(count);
        const grid = await mount(
          { columns: columns(), data, rowId: 'id', pivot: PIVOT, advancedFilterBar: true },
          { width: 1100, height: 400 },
        );
        const expectPivot = async (keep: (row: Order) => boolean, what: string) => {
          await grid.whenIdle();
          const kept = data.filter(keep);
          expect(grid.filteredRowCount, what).to.equal(kept.length);
          const statuses = [...new Set(kept.map((row) => row.status))].sort();
          expect(grid.rowCount, what).to.equal(statuses.length + 1);
          for (let rowIndex = 0; rowIndex < statuses.length; rowIndex++) {
            const status = textAt(grid, rowIndex, 'pivot:rows');
            expect(status, what).to.equal(statuses[rowIndex]);
            const sum = kept
              .filter((row) => row.status === status && row.year === 2020)
              .reduce((a, row) => a + total(row), 0);
            expect(
              Number(textAt(grid, rowIndex, 'pivot:[2020]:total:sum').replace(/\D/g, '')),
              `${what} ${status}`,
            ).to.equal(sum);
          }
        };
        // The advanced filter names columns of the data, a calculated one among them.
        grid.advancedFilter = {
          op: 'and',
          conditions: [
            { column: 'total', kind: 'number', op: 'gte', value: 100 },
            {
              op: 'or',
              conditions: [
                { column: 'status', kind: 'text', op: 'equals', value: 'open' },
                { column: 'status', kind: 'text', op: 'equals', value: 'closed' },
              ],
            },
          ],
        } as never;
        const adv = (row: Order) => total(row) >= 100 && row.status !== 'blocked';
        await expectPivot(adv, 'advanced filter');
        expect(
          root(grid).querySelector('[part~="advanced-filter-summary"]')?.textContent,
        ).to.contain('Total');
        // The builder offers the columns of the data, not the generated ones.
        grid.openAdvancedFilter();
        await grid.whenIdle();
        const offered = [
          ...(root(grid).querySelector('[part~="advanced-filter-popup"]') as HTMLElement)
            .querySelectorAll('select')[1]
            .querySelectorAll('option'),
        ].map((option) => option.textContent);
        expect(offered).to.include.members(['Status', 'Total', 'Year']);
        expect(offered.some((label) => (label ?? '').startsWith('pivot'))).to.equal(false);
        grid.closeAdvancedFilter();
        // A compound column filter (two conditions on one column) narrows it further.
        grid.filters = {
          qty: {
            kind: 'compound',
            join: 'or',
            conditions: [
              { kind: 'number', op: 'equals', value: 5 },
              { kind: 'number', op: 'equals', value: 4 },
            ],
          },
        } as never;
        const compound = (row: Order) => adv(row) && (row.qty === 5 || row.qty === 4);
        await expectPivot(compound, 'compound filter');
        // The row filter leaves rows out by id.
        const ids = data.filter((row, index) => index % 4 === 0).map((row) => row.id);
        grid.rowFilter = { ids, mode: 'exclude' };
        const left = new Set(ids);
        await expectPivot((row) => compound(row) && !left.has(row.id), 'row filter');
        // The view carries the pivot and the advanced filter together.
        const view = grid.view;
        expect(view.pivot).to.deep.equal(grid.pivot);
        expect(view.advancedFilter).to.deep.equal(grid.advancedFilter);
        grid.advancedFilter = null;
        grid.filters = {};
        grid.rowFilter = null;
        await expectPivot(() => true, 'no filters');
      });
    }

    it('sends the advanced filter and the row filter to the server with the rows request', async () => {
      const data = orders(1000);
      const grid = await mount(
        { columns: columns().filter((column) => !column.formula), rowId: 'id' },
        { width: 1100, height: 400 },
      );
      const served = serve(grid, data);
      grid.remote = { rowCount: 1000 };
      await settled(grid);
      expect('advancedFilter' in served.requests[0]).to.equal(false);
      expect('rowFilter' in served.requests[0]).to.equal(false);
      const advanced = {
        op: 'and',
        conditions: [{ column: 'status', kind: 'text', op: 'equals', value: 'open' }],
      };
      let before = served.requests.length;
      grid.advancedFilter = advanced as never;
      await settled(grid);
      // A new server view: the rows are asked for again, with the expression as data.
      expect(served.requests.length).to.be.greaterThan(before);
      let request = served.requests[served.requests.length - 1];
      expect(request.startRow).to.equal(0);
      expect(request.advancedFilter).to.deep.equal(grid.advancedFilter);
      expect('rowFilter' in request).to.equal(false);
      before = served.requests.length;
      grid.rowFilter = { ids: ['o1', 'o2', 'o3'], mode: 'exclude' };
      await settled(grid);
      expect(served.requests.length).to.be.greaterThan(before);
      request = served.requests[served.requests.length - 1];
      // The ids stay with the page that assigned them: the request says which list is in force.
      expect(request.rowFilter).to.deep.equal({ mode: 'exclude', count: 3 });
      expect(request.advancedFilter).to.deep.equal(grid.advancedFilter);
      // The grid does not filter the rows itself: it shows what the server answers.
      expect(grid.rowCount).to.equal(1000);
      before = served.requests.length;
      grid.advancedFilter = null;
      grid.rowFilter = null;
      await settled(grid);
      request = served.requests[served.requests.length - 1];
      expect(served.requests.length).to.be.greaterThan(before);
      expect('advancedFilter' in request).to.equal(false);
      expect('rowFilter' in request).to.equal(false);
    });

    it('warns that calculated columns are empty with server-side rows', async () => {
      const data = orders(300);
      const grid = await mount({ columns: columns(), rowId: 'id' }, { width: 1100, height: 400 });
      serve(grid, data);
      const said = await warnings(async () => {
        grid.remote = { rowCount: 300 };
        await settled(grid);
      });
      expect(said.filter((text) => text.includes('calculated columns')).length).to.equal(1);
      expect(textAt(grid, 3, 'name')).to.equal('Order 3');
      expect(textAt(grid, 3, 'total')).to.equal('');
      // Back to local rows: the column is computed again.
      grid.remote = null;
      grid.data = data;
      await grid.whenIdle();
      expect(textAt(grid, 3, 'total')).to.equal(String(total(data[3])));
    });

    it('applies emptyValues "sql" to calculated text, and guards every text that leaves the grid', async () => {
      const hostile = ['=1+1', '+2', '-3', '@x'];
      const data = hostile.map((text, index) => ({
        id: `r${index}`,
        key: text,
        label: index === 3 ? '' : text,
        n: index + 1,
      }));
      const grid = await mount(
        {
          columns: [
            { id: 'id', header: 'ID' },
            { id: 'key', header: 'Key', cell: { kind: 'badge' } },
            { id: 'label', header: 'Label' },
            { id: 'n', header: 'N', type: 'number' },
            // A calculated text that starts like a formula, and one that is '' for one row.
            { id: 'echo', header: 'Echo', type: 'text', formula: 'CONCAT([key], "!")' },
            { id: 'blank', header: 'Blank', type: 'text', formula: 'IF([n] > 3, "", [key])' },
          ] as never,
          data,
          rowId: 'id',
          clipboardOptions: { guardFormulas: true },
          emptyValues: 'sql',
          pivot: {
            rows: [{ column: 'echo' }],
            values: [
              { column: 'n', aggregate: 'sum' },
              { column: 'blank', aggregate: 'count' },
              { column: 'label', aggregate: 'count' },
            ],
          },
        },
        { width: 1000, height: 400 },
      );
      await grid.whenIdle();
      // Row keys of the pivot are calculated texts that start like formulas: guarded in a copy
      // and in the CSV.
      const keys = hostile.map((text) => `${text}!`).sort();
      const shown: string[] = [];
      for (let rowIndex = 0; rowIndex < grid.rowCount; rowIndex++) {
        shown.push(textAt(grid, rowIndex, 'pivot:rows'));
      }
      expect(shown.slice().sort()).to.deep.equal(keys);
      grid.cellSelection = 'range';
      grid.ranges = [
        {
          startRow: 0,
          endRow: grid.rowCount - 1,
          startColumn: 'pivot:rows',
          endColumn: 'pivot:rows',
        },
      ] as never;
      const copied = await grid.copy();
      expect(copied.text.split('\n')).to.deep.equal(shown.map((text) => `'${text}`));
      const csv = await (await grid.exportCsv()).text();
      for (const text of shown) expect(csv, text).to.contain(`'${text}`);
      expect(csv).to.not.match(/(^|,|")[=+\-@]\d?[^,\n]*!/m);
      // SQL empties: '' in a stored text column is a value and is counted. A calculated text is
      // never '': the formula language has one empty value, so its count skips the row in
      // either mode.
      const column = (id: string) => {
        const out: string[] = [];
        for (let rowIndex = 0; rowIndex < grid.rowCount; rowIndex++) {
          out.push(textAt(grid, rowIndex, id));
        }
        return out.sort();
      };
      expect(column('pivot:[]:label:count')).to.deep.equal(['1', '1', '1', '1']);
      expect(column('pivot:[]:blank:count')).to.deep.equal(['0', '1', '1', '1']);
      grid.emptyValues = 'blank';
      await grid.whenIdle();
      expect(column('pivot:[]:label:count')).to.deep.equal(['0', '1', '1', '1']);
      expect(column('pivot:[]:blank:count')).to.deep.equal(['0', '1', '1', '1']);
      // Out of the pivot: the cells of renderer and calculated columns are guarded the same way,
      // and the advanced filter still calls '' blank.
      grid.pivot = null;
      grid.ranges = [];
      await grid.whenIdle();
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'key', endColumn: 'echo' }] as never;
      const cells = (await grid.copy()).text.split('\n').map((line) => line.split('\t'));
      for (const line of cells) {
        expect(line[0].startsWith("'"), line.join('|')).to.equal(true);
        expect(line[3].startsWith("'"), line.join('|')).to.equal(true);
      }
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'blank', kind: 'text', op: 'blank' }],
      } as never;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(1);
      expect(grid.getRow(0)?.rowId).to.equal('r3');
    });
  });

  describe('columns, the side bar and the view', () => {
    it('gives flex columns the width the side bar leaves, and takes it back when the bar closes', async () => {
      const data = orders(30);
      const grid = await mount(
        {
          columns: [
            { id: 'id', header: 'ID', width: 80 },
            { id: 'name', header: 'Name', flex: 2, minWidth: 60 },
            { id: 'total', header: 'Total', flex: 1, minWidth: 60, formula: '[price] * [qty]' },
          ] as never,
          data,
          rowId: 'id',
        },
        { width: 900, height: 400 },
      );
      const widths = () =>
        ['id', 'name', 'total'].map(
          (id) => (grid.getCellElement(0, id) as HTMLElement).getBoundingClientRect().width,
        );
      const viewportWidth = () =>
        (root(grid).querySelector('[part="viewport"]') as HTMLElement).clientWidth;
      const fits = (what: string) => {
        const [id, name, sum] = widths();
        expect(Math.round(id + name + sum), what).to.equal(viewportWidth());
        expect(Math.abs(name - 2 * sum), what).to.be.at.most(2);
      };
      fits('closed');
      const closed = widths();
      grid.sideBar = { open: 'columns' };
      await grid.whenIdle();
      await wait(50);
      await grid.whenIdle();
      fits('open');
      expect(widths()[1]).to.be.lessThan(closed[1]);
      grid.sideBar = false;
      await grid.whenIdle();
      await wait(50);
      await grid.whenIdle();
      fits('closed again');
      expect(widths()).to.deep.equal(closed);
      // A one-off fit with the side bar open fits the width that is left, too.
      grid.sideBar = { open: 'filters' };
      await grid.whenIdle();
      await wait(50);
      grid.sizeColumnsToFit();
      await grid.whenIdle();
      const [id, name, sum] = widths();
      expect(Math.round(id + name + sum)).to.equal(viewportWidth());
    });

    it('generates columns from the data and lets the third-wave features work on them', async () => {
      const data = orders(20).map(({ id, name, qty, done }) => ({ id, name, qty, done }));
      const grid = await mount(
        { data, rowId: 'id', sideBar: { open: 'columns' } },
        { width: 1000, height: 560 },
      );
      expect(grid.columns.map((column) => column.id)).to.deep.equal(['id', 'name', 'qty', 'done']);
      const tree = [...root(grid).querySelectorAll('[role="treeitem"] .option-label')].map(
        (el) => el.textContent,
      );
      expect(tree.length).to.equal(4);
      expect((await found(grid, 'Order 1')).matchCount).to.equal(11);
      grid.find = null;
      const menu = await openMenu(grid, 2, 'name');
      expect(menu?.enabled).to.include.members(['Copy', 'Filter by this value', 'Add note…']);
      grid.closeContextMenu();
      // Columns given later replace the generated ones; a formula and a renderer among them work.
      grid.columns = [
        { id: 'name', header: 'Name', cell: { kind: 'link', hrefField: 'id' } },
        { id: 'qty', header: 'Qty', type: 'number' },
        { id: 'twice', header: 'Twice', formula: '[qty] * 2' },
      ] as never;
      await grid.whenIdle();
      expect(textAt(grid, 3, 'twice')).to.equal(String(data[3].qty * 2));
      expect(grid.getCellElement(3, 'name')?.querySelector('a') !== null).to.equal(true);
    });

    it('round-trips a view with every key of both waves, with rows and with a pivot', async () => {
      const data = orders(60);
      const groups = [
        { id: 'facts', header: 'Facts', children: ['price', 'qty', 'total'], collapsible: true },
      ];
      const props = {
        columns: columns(),
        data,
        rowId: 'id',
        columnGroups: groups,
        detail: { template: 'keyValue', fields: ['name', 'status'] },
        sideBar: true,
      };
      const first = await mount({ ...props }, { width: 1200, height: 500 });
      const advanced = {
        op: 'and',
        conditions: [
          { column: 'total', kind: 'number', op: 'gte', value: 20 },
          {
            op: 'not',
            conditions: [{ column: 'status', kind: 'text', op: 'equals', value: 'blocked' }],
          },
        ],
      };
      first.view = {
        sort: [{ column: 'total', direction: 'desc' }],
        filters: {
          qty: {
            kind: 'compound',
            join: 'or',
            conditions: [
              { kind: 'number', op: 'gte', value: 2 },
              { kind: 'number', op: 'equals', value: 1 },
            ],
          },
        },
        quickFilter: 'order',
        columnOrder: ['name', 'id', 'status', 'price', 'qty', 'total', 'year', 'done'],
        columnWidths: { name: 150, id: 80 },
        pinned: { left: ['name'], right: [] },
        hidden: ['year'],
        group: [{ column: 'status' }],
        expansion: { default: 'expanded', toggled: [['closed']] },
        grandTotal: true,
        aggregates: { total: 'avg', price: 'max' },
        detailExpanded: ['o3'],
        pinnedRows: { top: ['o5'], bottom: ['o7'] },
        collapsedColumnGroups: ['facts'],
        advancedFilter: advanced,
        sideBar: { open: 'filters' },
      } as never;
      await first.whenIdle();
      const saved = first.getView();
      for (const key of [
        'sort',
        'filters',
        'quickFilter',
        'columnOrder',
        'columnWidths',
        'pinned',
        'hidden',
        'group',
        'expansion',
        'grandTotal',
        'aggregates',
        'detailExpanded',
        'pinnedRows',
        'collapsedColumnGroups',
        'advancedFilter',
        'sideBar',
      ]) {
        expect(saved, key).to.have.property(key);
      }
      const second = await mount({ ...props }, { width: 1200, height: 500 });
      second.view = JSON.parse(JSON.stringify(saved)) as AeGridView;
      await second.whenIdle();
      expect(second.getView()).to.deep.equal(saved);
      // The same rows in the same order, with the same details, bands and panels.
      const ids = (grid: AeGrid) => {
        const out: unknown[] = [];
        for (let i = 0; i < grid.rowCount; i++)
          out.push(grid.getRow(i)?.rowId ?? grid.getRowKind(i));
        return out;
      };
      expect(ids(second)).to.deep.equal(ids(first));
      expect(second.isDetailExpanded('o3')).to.equal(true);
      expect(second.getPinnedCellElement('top', 0, 'name')?.textContent).to.equal('Order 5');
      expect(root(second).querySelector('[part~="side-panel"]:not([hidden])') !== null).to.equal(
        true,
      );
      await expect(second).to.be.accessible();

      // With a pivot the column keys name generated columns; the filters stay about the data.
      first.view = {
        pivot: PIVOT,
        sort: [{ column: 'pivot:[2020]:total:sum', direction: 'desc' }],
        hidden: ['pivot:[2021]:qty:sum'],
        columnWidths: { 'pivot:rows': 180 },
        filters: { qty: { kind: 'number', op: 'gte', value: 2 } },
        advancedFilter: advanced,
        aggregates: { price: 'max' },
        pinnedRows: { top: ['o5'] },
        sideBar: { open: 'columns' },
      } as never;
      await first.whenIdle();
      const pivoted = first.getView();
      expect(pivoted.pivot).to.deep.equal(PIVOT);
      second.view = JSON.parse(JSON.stringify(pivoted)) as AeGridView;
      await second.whenIdle();
      expect(second.getView()).to.deep.equal(pivoted);
      const cells = (grid: AeGrid) => {
        const out: string[] = [];
        for (let i = 0; i < grid.rowCount; i++) {
          out.push(`${textAt(grid, i, 'pivot:rows')}=${textAt(grid, i, 'pivot:[2020]:total:sum')}`);
        }
        return out;
      };
      expect(cells(second)).to.deep.equal(cells(first));
      expect(cells(second).length).to.be.greaterThan(1);
      // An empty view takes everything back.
      second.view = {};
      await second.whenIdle();
      expect(second.pivot).to.equal(null);
      expect(second.advancedFilter).to.equal(null);
      expect(second.rowCount).to.equal(60);
    });
  });
});
