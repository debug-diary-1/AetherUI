/**
 * What the features of the second and the third wave do together: pivot, aggregates, the status
 * bar, the total row, server-side rows, master/detail and pinned rows on one side; the cell
 * context menu, find, notes, the fill handle, batch editing, the richer editors, cell renderers,
 * the advanced filter, the row filter, the side bar and calculated columns on the other.
 * Public interface only: properties, methods, events, the shadow DOM through roles, ARIA and
 * parts, and real key and pointer input.
 */
import { expect } from '@open-wc/testing';
import { AeGrid } from '../src/index';
import type {
  AeGridColumn,
  AeGridContextMenuEventDetail,
  AeGridCutEventDetail,
  AeGridEditsCommitEventDetail,
  AeGridFindEventDetail,
  AeGridRowsRequestEventDetail,
  AeGridView,
} from '../src/index';
import { columnar, mount, press, root } from './helpers';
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
      expect(result.committed).to.equal(3);
      expect(result.rejected).to.deep.equal([]);
      expect(grid.pendingCount).to.equal(0);
      // An edit whose row is not loaded in the view that is shown now: it is in the event, the
      // grid does not write it, and it stays pending with the reason.
      grid.scrollToRow(350);
      await settled(grid);
      grid.focusCell(350, 'qty');
      expect(grid.paste('5')?.applied).to.equal(1);
      // (The block of the active row is kept loaded: move it, too.)
      grid.focusCell(0, 'qty');
      grid.scrollToRow(0);
      await settled(grid);
      grid.sort = [];
      await settled(grid);
      expect(grid.pendingEdits).to.deep.equal([
        { rowId: 'o350', columnId: 'qty', oldValue: undefined, value: 5 },
      ]);
      const later = grid.commitEdits();
      expect(commits.length).to.equal(2);
      expect(commits[1].edits.map((edit) => [edit.rowId, edit.value])).to.deep.equal([['o350', 5]]);
      expect(later.committed).to.equal(0);
      expect(later.rejected.map((item) => [item.rowId, item.columnId, item.reason])).to.deep.equal([
        ['o350', 'qty', 'not-loaded'],
      ]);
      expect(grid.pendingCount).to.equal(1);
      // Back in sight, the row shows the pending value again.
      grid.scrollToRow(350);
      await settled(grid);
      expect(textAt(grid, 350, 'qty')).to.equal('5');
      expect(grid.getCellElement(350, 'qty')?.getAttribute('part')).to.contain('cell-pending');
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

  describe('everything on at once', () => {
    const groups = [
      { id: 'facts', header: 'Facts', children: ['price', 'qty', 'total'], collapsible: true },
    ];
    const everything = (data: Order[]) => ({
      columns: columns(),
      data,
      ...EVERYTHING,
      columnGroups: groups,
      pinnedRows: { top: ['o2'] },
      detail: { template: 'keyValue', fields: ['name', 'status'] },
      notes: [{ rowId: 'o1', columnId: 'name', text: 'A note' }],
      sideBar: { open: 'columns' },
      advancedFilterBar: true,
      group: [{ column: 'status' }],
      grandTotal: true,
    });

    it('works again after removal and re-insertion, and every event fires once', async () => {
      const data = orders(60);
      const grid = await mount(everything(data), { width: 1300, height: 640 });
      grid.expandAll();
      await grid.whenIdle();
      const parent = grid.parentElement as HTMLElement;
      for (let round = 0; round < 2; round++) {
        grid.remove();
        parent.append(grid);
        await grid.whenIdle();
      }
      const names = [
        'ae-grid-context-menu',
        'ae-grid-context-menu-action',
        'ae-grid-sort',
        'ae-grid-find',
        'ae-grid-note-change',
        'ae-grid-pending-change',
        'ae-grid-edits-commit',
        'ae-grid-fill',
        'ae-grid-detail-toggle',
        'ae-grid-aggregate-change',
        'ae-grid-pivot',
        'ae-grid-column-group-toggle',
        'ae-grid-cell-action',
      ];
      const counts: Record<string, number> = {};
      for (const name of names) {
        counts[name] = 0;
        grid.addEventListener(name, () => counts[name]++);
      }
      const once = async (name: string, act: () => unknown, times = 1) => {
        const before = counts[name];
        await act();
        await grid.whenIdle();
        await wait(20);
        expect(counts[name] - before, name).to.equal(times);
      };
      // The context menu by keyboard, and one of its items.
      await once('ae-grid-context-menu', () => openMenu(grid, 1, 'price'));
      await once('ae-grid-context-menu-action', () => menuItem(grid, 'Sort').click(), 0);
      grid.closeContextMenu();
      await openMenu(grid, 1, 'price');
      press(grid, 'ArrowDown');
      const sortItem = menuItem(grid, 'Sort');
      sortItem.focus();
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      await once('ae-grid-sort', () => menuItem(grid, 'Sort ascending').click());
      expect(counts['ae-grid-context-menu-action']).to.equal(1);
      // Find, from the keyboard.
      grid.focusCell(1, 'name');
      press(grid, 'f', { ctrlKey: true });
      await grid.whenIdle();
      expect(root(grid).querySelector('[part~="find-bar"]') !== null).to.equal(true);
      const before = counts['ae-grid-find'];
      await found(grid, 'Order 1');
      expect(counts['ae-grid-find'] - before).to.be.at.least(1);
      grid.closeFind();
      grid.find = null;
      // A note, by Shift+F2 and the editor's Save.
      grid.focusCell(2, 'price');
      press(grid, 'F2', { shiftKey: true });
      await grid.whenIdle();
      const editor = noteEditor(grid) as HTMLElement;
      const area = editor.querySelector('textarea') as HTMLTextAreaElement;
      area.value = 'Written after re-insertion';
      area.dispatchEvent(new Event('input', { bubbles: true }));
      await once('ae-grid-note-change', () =>
        (
          [...editor.querySelectorAll('button')].find(
            (el) => el.textContent === 'Save',
          ) as HTMLElement
        ).click(),
      );
      // A pending edit, a fill, a commit.
      grid.focusCell(1, 'qty');
      await once('ae-grid-pending-change', () => grid.paste('8'));
      grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'qty', endColumn: 'qty' }] as never;
      await grid.whenIdle();
      await once('ae-grid-fill', () => press(grid, 'd', { ctrlKey: true }));
      grid.ranges = [];
      await once('ae-grid-edits-commit', () => grid.commitEdits());
      // The detail of a row, with Enter on its toggle cell.
      grid.focusCell(1, 'ae-grid:detail');
      await once('ae-grid-detail-toggle', () => press(grid, 'Enter'));
      await once('ae-grid-detail-toggle', () => press(grid, 'Enter'));
      // The side bar: an aggregate, then the pivot and back.
      const zone = (name: string) =>
        root(grid).querySelector(`[part="side-zone"][aria-label="${name}"]`) as HTMLElement;
      const pick = async (select: HTMLSelectElement, value: string) => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await grid.whenIdle();
        await wait(0);
      };
      await once('ae-grid-aggregate-change', () =>
        pick(zone('Values').querySelector('[data-k="values:add"]') as HTMLSelectElement, 'price'),
      );
      await once('ae-grid-pivot', () =>
        pick(zone('Pivot columns').querySelector('select') as HTMLSelectElement, 'year'),
      );
      expect(grid.pivot?.columns).to.deep.equal([{ column: 'year' }]);
      await once('ae-grid-pivot', () =>
        (
          zone('Pivot columns').querySelector(
            'button[aria-label="Remove Year from Pivot columns"]',
          ) as HTMLElement
        ).click(),
      );
      expect(grid.pivot).to.equal(null);
      // A column group, and the grid is still one grid.
      await once('ae-grid-column-group-toggle', () => grid.setColumnGroupCollapsed('facts', true));
      grid.setColumnGroupCollapsed('facts', false);
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part~="side-bar"]').length).to.equal(1);
      expect(root(grid).querySelectorAll('[part="status-bar"]').length).to.equal(1);
      expect(root(grid).querySelectorAll('[part~="pinned-top"]').length).to.equal(1);
      await expect(grid).to.be.accessible();
    });

    it('is accessible right to left, in dark and in forced colours, with the popups of both waves open', async function () {
      this.timeout(60000);
      const data = orders(60);
      const grid = await mount(everything(data), { width: 1300, height: 640 });
      grid.dir = 'rtl';
      grid.expandAll();
      await grid.whenIdle();
      const check = async (state: string) => {
        await expect(grid, state).to.be.accessible();
      };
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
      // Rows, bands, an open detail, a note and a pending cell.
      grid.setDetailExpanded('o4', true);
      grid.focusCell(2, 'qty');
      grid.paste('9');
      await grid.whenIdle();
      await inEveryScheme('rows');
      // The find bar and a context menu over them; the menu stays inside the window.
      grid.openFind();
      await grid.whenIdle();
      await openMenu(grid, 2, 'price');
      const menu = contextMenu(grid) as HTMLElement;
      expect(menu.getBoundingClientRect().left).to.be.at.least(0);
      expect(menu.getBoundingClientRect().right).to.be.at.most(
        document.documentElement.clientWidth,
      );
      await inEveryScheme('find bar and context menu');
      grid.closeContextMenu();
      grid.closeFind();
      // The column menu's Aggregate submenu (the one submenu mechanism), right to left.
      grid.openColumnMenu('price');
      await grid.whenIdle();
      const aggregate = menuItem(grid, 'Aggregate');
      aggregate.focus();
      press(grid, 'ArrowLeft');
      await grid.whenIdle();
      expect(aggregate.getAttribute('aria-expanded')).to.equal('true');
      const submenu = root(grid).querySelector('[part~="submenu"]') as HTMLElement;
      expect(submenu.getBoundingClientRect().right).to.be.at.most(
        aggregate.getBoundingClientRect().left + 4,
      );
      await inEveryScheme('aggregate submenu');
      press(grid, 'Escape');
      press(grid, 'Escape');
      // A pivot with the side bar, the status bar and the pinned row.
      grid.discardEdits();
      grid.pivot = PIVOT;
      await grid.whenIdle();
      grid.ranges = [
        {
          startRow: 0,
          endRow: 1,
          startColumn: 'pivot:[2020]:total:sum',
          endColumn: 'pivot:[2021]:total:sum',
        },
      ] as never;
      await grid.whenIdle();
      await openMenu(grid, 0, 'pivot:[2020]:total:sum');
      await inEveryScheme('pivot with a context menu');
      grid.closeContextMenu();
      // Narrow: the side bar, the status bar and the bands at 400 px.
      grid.style.width = '400px';
      await pause(80);
      await grid.whenIdle();
      await inEveryScheme('pivot at 400 px');
      const bar = root(grid).querySelector('[part="status-bar"]') as HTMLElement;
      const box = grid.getBoundingClientRect();
      expect(bar.getBoundingClientRect().right).to.be.at.most(box.right + 1);
      expect(bar.getBoundingClientRect().left).to.be.at.least(box.left - 1);
    });

    it('decides the keys where features of both waves meet on a cell', async () => {
      const data = orders(40);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          detail: { template: 'keyValue', fields: ['name', 'status'] },
          pinnedRows: { top: ['o2'] },
          notes: [{ rowId: 'o1', columnId: 'name', text: 'A note' }],
        },
        { width: 1200, height: 500 },
      );
      // The detail cell: F2 goes into the detail, Shift+F2 is no note (the column is the grid's).
      grid.focusCell(1, 'ae-grid:detail');
      press(grid, 'F2', { shiftKey: true });
      await grid.whenIdle();
      expect(noteEditor(grid) === null).to.equal(true);
      expect(grid.isDetailExpanded('o1')).to.equal(false);
      press(grid, 'F2');
      await grid.whenIdle();
      expect(grid.isDetailExpanded('o1')).to.equal(true);
      grid.setDetailExpanded('o1', false);
      await grid.whenIdle();
      // A data cell beside it: Shift+F2 is the note, F2 the editor, Escape closes each.
      grid.focusCell(1, 'price');
      press(grid, 'F2', { shiftKey: true });
      await grid.whenIdle();
      expect(noteEditor(grid) !== null).to.equal(true);
      grid.closeNote();
      grid.focusCell(1, 'price');
      press(grid, 'F2');
      await grid.whenIdle();
      expect(root(grid).querySelector('[part~="editor"]') !== null).to.equal(true);
      grid.stopEditing(true);
      // Shift+F10 on a body cell is the cell menu, on a header cell the column menu.
      grid.focusCell(1, 'price');
      press(grid, 'F10', { shiftKey: true });
      await grid.whenIdle();
      expect(contextMenu(grid) !== null).to.equal(true);
      press(grid, 'Escape');
      expect(contextMenu(grid) === null).to.equal(true);
      // ArrowUp from the first row leads into the pinned row; keys there are the band's own:
      // no cell menu, no note, no editor, and Escape order is untouched.
      grid.focusCell(0, 'price');
      press(grid, 'ArrowUp');
      await grid.whenIdle();
      const pinned = grid.getPinnedCellElement('top', 0, 'price') as HTMLElement;
      expect(root(grid).activeElement === pinned).to.equal(true);
      for (const [key, init] of [
        ['F10', { shiftKey: true }],
        ['F2', { shiftKey: true }],
        ['F2', {}],
        ['d', { ctrlKey: true }],
      ] as const) {
        pinned.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            composed: true,
            cancelable: true,
            ...init,
          }),
        );
      }
      await grid.whenIdle();
      expect(contextMenu(grid) === null).to.equal(true);
      expect(noteEditor(grid) === null).to.equal(true);
      expect(root(grid).querySelector('[part~="editor"]') === null).to.equal(true);
      expect(grid.pendingCount).to.equal(0);
      // Escape, innermost first, with a range, a find bar and the status bar on.
      grid.focusCell(1, 'name');
      grid.openFind();
      await grid.whenIdle();
      grid.focusCell(1, 'name');
      grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'price' }] as never;
      await grid.whenIdle();
      press(grid, 'Escape');
      await grid.whenIdle();
      expect(grid.ranges.length).to.equal(0);
      expect(root(grid).querySelector('[part~="find-bar"]') !== null).to.equal(true);
      press(grid, 'Escape');
      await grid.whenIdle();
      expect(root(grid).querySelector('[part~="find-bar"]') === null).to.equal(true);
    });
  });

  describe('at one million rows with everything on', () => {
    const n = 1_000_000;

    it('keeps the DOM bounded and the main thread free through sort, group, pivot, filter, find and three calculated columns', async function () {
      this.timeout(240000);
      const { data, columns: defs } = columnar(n, 5);
      const c = data.columns as Record<string, Float64Array>;
      // A low-cardinality column to group and pivot by.
      const band = new Float64Array(n);
      const year = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        band[i] = c.c2[i] % 7;
        year[i] = 2020 + (c.c3[i] % 3);
      }
      (data.columns as Record<string, ArrayLike<unknown>>).band = band;
      (data.columns as Record<string, ArrayLike<unknown>>).year = year;
      const all: AeGridColumn[] = [
        ...defs.map((column, index) => ({
          ...column,
          width: 100,
          editable: index === 3,
          cell: index === 1 ? ({ kind: 'progress', max: 100000 } as const) : undefined,
        })),
        { id: 'band', header: 'Band', type: 'number', width: 80 },
        { id: 'year', header: 'Year', type: 'number', width: 80 },
        { id: 'double', header: 'Double', width: 100, formula: '[c1] * 2', aggregate: 'sum' },
        { id: 'sum', header: 'Sum', width: 100, formula: '[double] + [c2]' },
        {
          id: 'size',
          header: 'Size',
          type: 'text',
          width: 80,
          formula: 'IF([c3] >= 50000, "high", "low")',
        },
      ];
      const notes = [];
      for (let i = 0; i < 2000; i++)
        notes.push({ rowId: i * 500, columnId: 'c1', text: `Note ${i}` });
      const grid = await mount(
        {
          columns: all,
          data,
          notes,
          editMode: 'apply',
          editBatch: true,
          fillHandle: true,
          cellSelection: 'range',
          statusBar: true,
          sideBar: { open: 'columns' },
          advancedFilterBar: true,
          pinnedRows: { top: [5], bottom: [{ c0: -1, c1: 1 }] },
          detail: { template: 'keyValue', fields: ['c0', 'c1'] },
          aggregates: { c2: 'sum' },
        },
        { width: 1300, height: 600 },
      );
      await pause(600);
      await grid.whenIdle();
      const tasks: number[] = [];
      const marks: Array<[string, number]> = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tasks.push(entry.duration);
      });
      observer.observe({ entryTypes: ['longtask'] });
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
      const nodes = () => root(grid).querySelectorAll('*').length;
      const scrollTop = async (top: number) => {
        (root(grid).querySelector('[part="viewport"]') as HTMLElement).scrollTop = top;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await grid.whenIdle();
      };
      // A sweep through the rows with a pending cell, an open detail and a find in force.
      grid.focusCell(3, 'c3');
      grid.paste('123');
      grid.setDetailExpanded(4, true);
      const firstFind = found(grid, '77');
      await firstFind;
      await grid.whenIdle();
      const before = nodes();
      const height = (root(grid).querySelector('[part="viewport"]') as HTMLElement).scrollHeight;
      let most = before;
      for (let step = 1; step <= 40; step++) {
        await scrollTop(Math.round((height * step) / 41));
        most = Math.max(most, nodes());
      }
      await scrollTop(0);
      const after = nodes();
      console.log(
        `[wave23 1M] DOM nodes: ${before} at the top, at most ${most} in the sweep, ${after} back at the top`,
      );
      expect(most).to.be.at.most(before + 250);
      expect(after).to.be.at.most(before + 60);
      grid.find = null;
      grid.discardEdits();
      grid.setDetailExpanded(4, false);
      await grid.whenIdle();

      await inTask('sort by a calculated column', () => {
        grid.sort = [{ column: 'sum', direction: 'desc' }];
      });
      expect(Number(textAt(grid, 0, 'sum').replace(/\D/g, ''))).to.be.at.least(
        Number(textAt(grid, 1, 'sum').replace(/\D/g, '')),
      );
      await inTask('clear the sort', () => {
        grid.sort = [];
      });
      await inTask('group by a column, with aggregates of a calculated column', () => {
        grid.group = [{ column: 'band' }];
      });
      expect(grid.rowCount).to.equal(7);
      const group = grid.getRow(0) as unknown as {
        group: { count: number; aggregates: Record<string, number> };
      };
      let expected = 0;
      let rowsInGroup = 0;
      for (let i = 0; i < n; i++) {
        if (band[i] === 0) {
          expected += c.c1[i] * 2;
          rowsInGroup++;
        }
      }
      expect(group.group.count).to.equal(rowsInGroup);
      expect(group.group.aggregates.double).to.equal(expected);
      await inTask('ungroup', () => {
        grid.group = [];
      });
      await inTask('pivot by two columns, a calculated value', () => {
        grid.pivot = {
          rows: [{ column: 'band' }],
          columns: [{ column: 'year' }],
          values: [{ column: 'double', aggregate: 'sum' }],
        };
      });
      expect(grid.rowCount).to.equal(7);
      let cell = 0;
      for (let i = 0; i < n; i++) if (band[i] === 0 && year[i] === 2020) cell += c.c1[i] * 2;
      expect(Number(textAt(grid, 0, 'pivot:[2020]:double:sum').replace(/\D/g, ''))).to.equal(cell);
      await inTask('advanced filter over a calculated column, in the pivot', () => {
        grid.advancedFilter = {
          op: 'and',
          conditions: [{ column: 'size', kind: 'text', op: 'equals', value: 'high' }],
        } as never;
      });
      let kept = 0;
      for (let i = 0; i < n; i++) if (c.c3[i] >= 50000) kept++;
      expect(grid.filteredRowCount).to.equal(kept);
      await inTask('leave the pivot', () => {
        grid.pivot = null;
      });
      expect(grid.rowCount).to.equal(kept);
      await inTask('find in the filtered rows', () => found(grid, '4242'));
      await inTask('find again', () => found(grid, '4243'));
      await inTask('clear find and filter', () => {
        grid.find = null;
        grid.advancedFilter = null;
      });
      const next = columnar(n, 5).data;
      (next.columns as Record<string, ArrayLike<unknown>>).band = band;
      (next.columns as Record<string, ArrayLike<unknown>>).year = year;
      await inTask('new data: three calculated columns computed again', () => {
        grid.data = next as never;
      });
      // The measuring itself is measured: a task that blocks on purpose must be seen.
      const measured = marks.length;
      await inTask('a task that blocks for 120 ms on purpose', () => {
        const from = performance.now();
        while (performance.now() - from < 120);
      });
      observer.disconnect();
      const [calibration] = marks.splice(measured);
      expect(calibration[1], calibration[0]).to.be.at.least(100);
      const report = marks.map(([text]) => text).join('\n  ');
      console.log(`[wave23 1M] main thread:\n  ${report}\n  (${calibration[0]})`);
      const worst = Math.max(0, ...marks.map(([, value]) => value));
      // A shared machine: the bound is generous, the numbers that were seen are in the log.
      expect(worst, report).to.be.below(250);
    });
  });

  describe('messages', () => {
    it('routes the texts of the combined surfaces of both waves through the table', async function () {
      this.timeout(60000);
      const mark = '§';
      const defaults = AeGrid.defaultMessages as Record<string, string>;
      const marked = Object.fromEntries(
        Object.entries(defaults).map(([key, text]) => [key, mark + text]),
      );
      const m = (text: string) => mark + text;
      const data = orders(600).map((row) => ({ ...row, name: m(row.name), status: m(row.status) }));
      const defs = columns().map((column) => ({
        ...column,
        header: m(column.header as string),
        editor: column.id === 'status' ? undefined : column.editor,
      }));
      const said: string[] = [];
      const grid = await mount(
        {
          columns: defs,
          data: data.slice(0, 60),
          ...EVERYTHING,
          columnGroups: [
            {
              id: 'facts',
              header: m('Facts'),
              children: ['price', 'qty', 'total'],
              collapsible: true,
            },
          ],
          pinnedRows: { top: ['o2'], bottom: ['o3'] },
          detail: { template: 'keyValue', fields: ['name', 'status'] },
          notes: [{ rowId: 'o1', columnId: 'name', text: m('A note') }],
          sideBar: { open: 'columns' },
          advancedFilterBar: true,
          grandTotal: true,
          messages: marked,
        },
        { width: 1500, height: 640 },
      );
      const region = document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node.textContent) said.push(node.textContent);
        }
      });
      observer.observe(region, { childList: true, characterData: true, subtree: true });
      const shadow = root(grid);
      // Marked, or without words (numbers and symbols), or a row id of the data; a text that is
      // put together from values and messages ("2020 / Total (sum)") is checked piece by piece.
      const plain = (text: string) =>
        text.startsWith(mark) ||
        /^[\d\s.,:()/%–×✓✗★☆▲▼⋮…·‹›«»↑↓+-]*$/.test(text) ||
        /^o\d+$/.test(text);
      const ok = (text: string) =>
        plain(text) ||
        text
          .split(/ \/ |[()]/)
          .map((piece) => piece.trim())
          .every(plain);
      // English that is still there once every marked message has been taken out.
      // (A phrase that is also part of a message with placeholders cannot be told apart there.)
      const templates = Object.values(defaults).filter((text) => text.includes('{'));
      const phrases = Object.values(defaults)
        .filter(
          (text) =>
            text.length >= 6 &&
            !text.includes('{') &&
            !templates.some((template) => template.includes(text)),
        )
        .sort((a, b) => b.length - a.length);
      const english = (text: string): string[] => {
        let rest = text;
        for (const phrase of phrases) rest = rest.split(mark + phrase).join(' ');
        return phrases.filter((phrase) => rest.includes(phrase));
      };
      const unmarked = (): string[] => {
        const bad: string[] = [];
        for (const el of shadow.querySelectorAll('*')) {
          for (const name of [
            'aria-label',
            'placeholder',
            'title',
            'aria-description',
            'aria-roledescription',
          ]) {
            const value = el.getAttribute(name);
            if (value !== null && value !== '' && !ok(value)) bad.push(`${name}="${value}"`);
            if (value) bad.push(...english(value).map((phrase) => `bare "${phrase}" in ${name}`));
          }
        }
        // Every text of the grid that is not in a style sheet: the data is marked too.
        const walker = document.createTreeWalker(shadow, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = (node.nodeValue ?? '').trim();
          const parent = node.parentElement;
          if (!parent || parent.closest('style')) continue;
          if (parent.tagName === 'OPTION' && /^(true|false)$/.test(text)) continue;
          if (text && !ok(text))
            bad.push(
              `text "${text}" in <${parent.tagName.toLowerCase()} part="${parent.getAttribute('part') ?? ''}">`,
            );
          if (text) bad.push(...english(text).map((phrase) => `bare "${phrase}"`));
        }
        return [...new Set(bad)];
      };
      const check = (state: string) => expect(unmarked(), state).to.deep.equal([]);
      const everySubmenu = async (state: string) => {
        const parents = [
          ...shadow.querySelectorAll<HTMLElement>('[part~="context-menu"] [aria-haspopup="menu"]'),
        ];
        for (const item of parents) {
          item.focus();
          press(grid, 'ArrowRight');
          await pause(20);
          check(`${state}, submenu ${item.textContent}`);
          press(grid, 'ArrowLeft');
        }
      };
      grid.setDetailExpanded('o4', true);
      await grid.whenIdle();
      check('rows, bands, a detail, the side bar and the status bar');

      // A pending cell (also in the pinned row), a range in the status bar.
      grid.focusCell(2, 'qty');
      await grid.paste('9');
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'price', endColumn: 'total' }] as never;
      await grid.whenIdle();
      await pause(50);
      check('a pending cell and a range');
      grid.ranges = [];

      // The total row and a group row: their menus.
      grid.group = [{ column: 'status' }];
      await grid.whenIdle();
      await openMenu(grid, 0, 'price');
      check('menu on a group row');
      await everySubmenu('group row');
      grid.closeContextMenu();
      await openMenu(grid, grid.rowCount - 1, 'qty');
      check('menu on the total row');
      grid.closeContextMenu();
      grid.group = [];
      await grid.whenIdle();

      // Pivot: generated headers, the menu of a pivot cell, the Pivot zone, a refused commit.
      grid.pivot = PIVOT;
      await grid.whenIdle();
      check('pivot');
      await openMenu(grid, 0, 'pivot:[2020]:total:sum');
      check('menu on a pivot cell');
      await everySubmenu('pivot cell');
      grid.closeContextMenu();
      grid.openColumnMenu('pivot:[2020]:total:sum');
      await grid.whenIdle();
      check('column menu of a generated column');
      press(grid, 'Escape');
      // A commit is refused while the pivot is shown, and says so (the console warning is
      // given once per page; the test of the refusal reads it).
      const pendingSaid = said.length;
      expect((await grid.commitEdits()).canceled).to.equal(true);
      await pause(30);
      expect(said.slice(pendingSaid).join(' ')).to.contain(m(defaults.batchPivot));
      await found(grid, m('open'));
      grid.openFind();
      await grid.whenIdle();
      check('find in a pivot');
      grid.closeFind();
      grid.find = null;
      grid.pivot = null;
      grid.discardEdits();
      await grid.whenIdle();

      // Server-side rows: loading and failed rows, find in the loaded rows, the note that a
      // pivot needs the rows, a commit that leaves rows that are not loaded.
      grid.setDetailExpanded('o4', false);
      grid.pinnedRows = null as never;
      grid.columns = defs.filter((column) => !column.formula);
      grid.data = [];
      serve(grid, data);
      grid.remote = { rowCount: data.length };
      await settled(grid);
      check('server-side rows');
      const partial = await found(grid, m('Order 1'));
      expect(partial.partial).to.equal(true);
      grid.openFind();
      await grid.whenIdle();
      expect(shadow.querySelector('[part~="find-count"]')?.textContent).to.contain(
        m(defaults.findPartial).split('{text}')[1],
      );
      check('find over loaded rows');
      grid.closeFind();
      grid.find = null;
      expect(
        [...shadow.querySelectorAll('[part="side-zone"] [part="popup-note"]')].some(
          (el) => el.textContent === m(defaults.sideNoPivotRemote),
        ),
      ).to.equal(true);
      grid.scrollToRow(250);
      await settled(grid);
      check('failed rows');
      grid.scrollToRow(450);
      await settled(grid);
      check('loading rows');
      // A pending edit of a row that the next server view has not loaded.
      grid.scrollToRow(350);
      await settled(grid);
      grid.focusCell(350, 'qty');
      await grid.paste('7');
      // (The block of the active row is kept loaded: move it, too.)
      grid.focusCell(0, 'qty');
      grid.scrollToRow(0);
      await settled(grid);
      grid.sort = [{ column: 'price', direction: 'asc' }];
      await settled(grid);
      const result = grid.commitEdits();
      expect(result.rejected.map((item) => item.message)).to.deep.equal([
        m(defaults.batchNotLoaded),
      ]);
      grid.scrollToRow(0);
      await settled(grid);
      await openMenu(grid, 1, 'price');
      check('menu on a server row');
      grid.closeContextMenu();
      observer.disconnect();
      // What was announced on the way came from the table, too.
      const bare = said.filter((text) => !ok(text) || english(text).length > 0);
      expect(bare).to.deep.equal([]);
      expect(said.length).to.be.greaterThan(5);
    });
  });

  describe('smaller meetings', () => {
    it('sums pending values in the status bar, counts server rows as they arrive, and keeps cut off a pivot', async () => {
      const data = orders(600);
      const grid = await mount(
        {
          columns: columns(),
          data,
          ...EVERYTHING,
          detail: { field: 'lines', columns: [{ id: 'no', header: 'No' }] },
          grandTotal: true,
        },
        { width: 1200, height: 420 },
      );
      // The status bar sums what the cells show: a pending quantity counts, the calculated
      // total beside it still shows the committed inputs.
      const statuses = collect<{ range: { sum: number; count: number } | null }>(
        grid,
        'ae-grid-status-change',
      );
      grid.focusCell(0, 'qty');
      grid.paste('100');
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'qty', endColumn: 'total' }] as never;
      await grid.whenIdle();
      await wait(80);
      expect(textAt(grid, 0, 'qty')).to.equal('100');
      expect(textAt(grid, 0, 'total')).to.equal(String(total(data[0])));
      expect(statuses[statuses.length - 1].range).to.include({
        count: 4,
        sum: 100 + total(data[0]) + data[1].qty + total(data[1]),
      });
      grid.ranges = [];
      grid.discardEdits();
      // The grid's own detail column has no value: its cell items are there, disabled.
      const own = await openMenu(grid, 1, 'ae-grid:detail');
      expect(own?.all).to.include.members(['Cut', 'Edit cell', 'Add note…']);
      for (const label of ['Copy', 'Cut', 'Edit cell', 'Clear cell', 'Add note…']) {
        expect(own?.enabled, label).to.not.include(label);
      }
      grid.closeContextMenu();
      // The column menu's Aggregate choice reports like the side bar's Values zone.
      const changes = collect<{ columnId: string; aggregate: string | null; source: string }>(
        grid,
        'ae-grid-aggregate-change',
      );
      grid.openColumnMenu('price');
      await grid.whenIdle();
      const aggregate = menuItem(grid, 'Aggregate');
      aggregate.focus();
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      (
        [
          ...root(grid).querySelectorAll<HTMLElement>('[part~="submenu"] [role="menuitemradio"]'),
        ].find((el) => labelOf(el) === 'Maximum') as HTMLElement
      ).click();
      await grid.whenIdle();
      expect(changes).to.deep.equal([{ columnId: 'price', aggregate: 'max', source: 'user' }]);
      expect(grid.aggregates).to.deep.equal({ price: 'max' });
      grid.aggregates = { price: 'min' };
      await grid.whenIdle();
      expect(changes.length).to.equal(1);
      // A cut in a pivot is a copy: nothing is emptied, nothing is staged.
      grid.pivot = PIVOT;
      await grid.whenIdle();
      grid.ranges = [
        {
          startRow: 0,
          endRow: 1,
          startColumn: 'pivot:[2020]:total:sum',
          endColumn: 'pivot:[2021]:total:sum',
        },
      ] as never;
      const cuts = collect<AeGridCutEventDetail>(grid, 'ae-grid-cut');
      const before = [0, 1].map((rowIndex) => textAt(grid, rowIndex, 'pivot:[2020]:total:sum'));
      const cut = await grid.cut();
      expect(cut.text.split('\n').length).to.equal(2);
      expect(cut.cleared).to.equal(0);
      expect(cut.requested).to.equal(0);
      expect(cuts.length).to.equal(1);
      expect(grid.pendingCount).to.equal(0);
      expect(
        [0, 1].map((rowIndex) => textAt(grid, rowIndex, 'pivot:[2020]:total:sum')),
      ).to.deep.equal(before);
      grid.pivot = null;
      grid.ranges = [];
      await grid.whenIdle();
      // Server-side rows: the find counts the loaded rows, and counts again when more arrive.
      const finds = collect<AeGridFindEventDetail>(grid, 'ae-grid-find');
      grid.columns = columns().filter((column) => !column.formula);
      grid.data = [];
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const detail = (event as CustomEvent<AeGridRowsRequestEventDetail>).detail;
        grid.provideRows(detail.requestId, {
          rows: data.slice(detail.startRow, detail.endRow) as never,
          rowCount: data.length,
        });
      });
      grid.remote = { rowCount: data.length };
      await settled(grid);
      const first = await found(grid, 'Order');
      expect(first.partial).to.equal(true);
      expect(first.matchCount).to.equal(100);
      grid.scrollToRow(400);
      await settled(grid);
      await wait(200);
      const last = finds[finds.length - 1];
      expect(last.searching).to.equal(false);
      expect(last.matchCount).to.be.greaterThan(100);
      expect(last.partial).to.equal(true);
    });
  });

  describe('top N and conditional rules with the third wave', () => {
    it('decides top N after the advanced filter and the row filter, also on a calculated column', async () => {
      const data = orders(90);
      const grid = await mount(
        { columns: columns(), data, rowId: 'id' },
        { width: 1100, height: 400 },
      );
      const shownIds = () => {
        const out: string[] = [];
        for (let i = 0; i < grid.rowCount; i++) out.push(String(grid.getRow(i)?.rowId));
        return out.sort();
      };
      const topOf = (rows: Order[], count: number) => {
        const sorted = rows.map(total).sort((a, b) => b - a);
        const cut = sorted[Math.min(count, sorted.length) - 1];
        return rows
          .filter((row) => total(row) >= cut)
          .map((row) => row.id)
          .sort();
      };
      // On a calculated column, over all rows (ties are kept).
      grid.filters = { total: { kind: 'number', op: 'top', value: 5 } };
      await grid.whenIdle();
      expect(shownIds()).to.deep.equal(topOf(data, 5));
      // The advanced filter and the row filter decide first which rows compete.
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'status', kind: 'text', op: 'equals', value: 'open' }],
      } as never;
      const left = data.filter((row, index) => index % 2 === 0).map((row) => row.id);
      grid.rowFilter = { ids: left, mode: 'exclude' };
      await grid.whenIdle();
      const competing = data.filter((row) => row.status === 'open' && !left.includes(row.id));
      expect(shownIds()).to.deep.equal(topOf(competing, 5));
      expect(grid.rowCount).to.be.greaterThan(0);
      // And the pivot is made of those rows.
      grid.pivot = {
        rows: [{ column: 'status' }],
        values: [{ column: 'total', aggregate: 'count' }],
      };
      await grid.whenIdle();
      expect(textAt(grid, 0, 'pivot:[]:total:count')).to.equal(String(topOf(competing, 5).length));
      grid.pivot = null;
      grid.rowFilter = null;
      // "The N largest" is about all rows, so it is no condition of an expression.
      const said = await warnings(async () => {
        grid.advancedFilter = {
          op: 'or',
          conditions: [
            { column: 'total', kind: 'number', op: 'top', value: 3 },
            { column: 'status', kind: 'text', op: 'equals', value: 'open' },
          ],
        } as never;
        await grid.whenIdle();
      });
      expect(said.some((text) => text.includes('"top"'))).to.equal(true);
      // Two conditions on one column are a group in an expression, not a compound filter.
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          {
            column: 'price',
            kind: 'compound',
            join: 'or',
            conditions: [
              { kind: 'number', op: 'equals', value: 10 },
              { kind: 'number', op: 'equals', value: 15 },
            ],
          },
        ],
      } as never;
      await grid.whenIdle();
      expect(grid.advancedFilter).to.deep.equal({
        op: 'and',
        conditions: [{ column: '', kind: 'invalid' }],
      });
      expect(grid.rowCount).to.equal(0);
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          { column: 'total', kind: 'number', op: 'top', value: 3 },
          { column: 'status', kind: 'text', op: 'equals', value: 'open' },
        ],
      } as never;
      await grid.whenIdle();
      expect(grid.advancedFilter).to.deep.equal({
        op: 'or',
        conditions: [
          { column: 'total', kind: 'invalid' },
          { column: 'status', kind: 'text', op: 'equals', value: 'open' },
        ],
      });
    });

    it('compares a conditional rule with a calculated column, and reads pending values', async () => {
      const data = orders(30);
      const defs = columns().map((column) =>
        column.id === 'price'
          ? {
              ...column,
              // A price above a tenth of the row's calculated total.
              conditional: [{ when: { op: 'gt', value: 0.1 }, of: 'total', tone: 'warning' }],
            }
          : column,
      );
      const grid = await mount(
        { columns: defs as never, data, ...EVERYTHING },
        { width: 1100, height: 400 },
      );
      const toned = (rowIndex: number) =>
        grid.getCellElement(rowIndex, 'price')?.hasAttribute('data-tone') ?? false;
      for (let rowIndex = 0; rowIndex < 10; rowIndex++) {
        const row = data[rowIndex];
        expect(toned(rowIndex), `row ${rowIndex}`).to.equal(row.price > 0.1 * total(row));
      }
      // Row 0 has qty 1: price > total / 10. A pending price of 0 no longer is.
      expect(toned(0)).to.equal(true);
      grid.focusCell(0, 'price');
      grid.paste('0');
      await grid.whenIdle();
      expect(textAt(grid, 0, 'price')).to.equal('0');
      expect(toned(0)).to.equal(false);
      grid.discardEdits();
      await grid.whenIdle();
      expect(toned(0)).to.equal(true);
    });
  });

  describe('the last fixes of the second wave with the third wave', () => {
    const over = (target: Element) =>
      target.dispatchEvent(
        new PointerEvent('pointerover', {
          bubbles: true,
          composed: true,
          pointerType: 'mouse',
          relatedTarget: null,
        }),
      );
    const tooltip = (grid: AeGrid) =>
      root(grid).querySelector<HTMLElement>('[role="tooltip"][part="tooltip"]');

    it('has no top N in the advanced filter: the typed expression and the builder say so', async () => {
      const data = orders(30);
      const grid = await mount(
        { columns: columns(), data, rowId: 'id', advancedFilterBar: true },
        { width: 1100, height: 420 },
      );
      const input = root(grid).querySelector('[part~="advanced-filter-input"]') as HTMLInputElement;
      input.focus();
      input.value = '[Price] top 3';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await grid.whenIdle();
      // Not an operator of the expression language: the field is invalid, says where, and no
      // filter is set.
      expect(input.getAttribute('aria-invalid')).to.equal('true');
      const described = (input.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .map((id) => root(grid).getElementById(id)?.textContent ?? '')
        .join(' ');
      expect(described).to.contain('Expected =, !=, <, <=, >, >=');
      expect(described).to.contain('at character 9');
      expect(grid.advancedFilter).to.equal(null);
      expect(grid.rowCount).to.equal(30);
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      // The builder offers the comparisons of a number column, without the two ranks.
      grid.openAdvancedFilter();
      await grid.whenIdle();
      const popup = root(grid).querySelector('[part~="advanced-filter-popup"]') as HTMLElement;
      const selects = () => [...popup.querySelectorAll('select')];
      const column = selects()[1];
      column.value = 'price';
      column.dispatchEvent(new Event('change', { bubbles: true }));
      await grid.whenIdle();
      const ops = [...selects()[2].options].map((option) => option.textContent);
      expect(ops).to.include.members(['Equals', 'Greater than', 'Between']);
      expect(ops.some((text) => /top|bottom|largest|smallest/i.test(text ?? ''))).to.equal(false);
      grid.closeAdvancedFilter();
      // The column's own filter panel is where top N lives, beside an advanced filter.
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'status', kind: 'text', op: 'equals', value: 'open' }],
      } as never;
      grid.filters = { price: { kind: 'number', op: 'bottom', value: 2 } };
      await grid.whenIdle();
      const open = data.filter((row) => row.status === 'open');
      const cut = open.map((row) => row.price).sort((a, b) => a - b)[1];
      expect(grid.rowCount).to.equal(open.filter((row) => row.price <= cut).length);
      expect(grid.getView().filters).to.deep.equal({
        price: { kind: 'number', op: 'bottom', value: 2 },
      });
    });

    it('shows header tooltips beside the side bar, and lets a menu close them', async () => {
      const long = 'Total of the quantities and the prices';
      const defs = columns().map((column) =>
        column.id === 'total' ? { ...column, header: long, width: 90 } : column,
      );
      const grid = await mount(
        { columns: defs, data: orders(30), rowId: 'id', sideBar: { open: 'columns' } },
        { width: 1000, height: 420 },
      );
      const label = (grid.getCellElement(-1, 'total') as HTMLElement).querySelector(
        '[part="header-label"]',
      ) as HTMLElement;
      over(label);
      await wait(650);
      const tip = tooltip(grid) as HTMLElement;
      expect(tip.textContent).to.equal(long);
      // Whole, and clear of the side bar.
      const side = (
        root(grid).querySelector('[part~="side-bar"]') as HTMLElement
      ).getBoundingClientRect();
      const box = tip.getBoundingClientRect();
      expect(box.right).to.be.at.most(side.left);
      expect(box.left).to.be.at.least(grid.getBoundingClientRect().left);
      // The row of the Columns panel for that column has the whole name, too.
      const item = [...root(grid).querySelectorAll('[role="treeitem"] .option-label')].find(
        (el) => el.textContent === long,
      );
      expect(item !== undefined).to.equal(true);
      // Opening the cell menu takes the tooltip away: the menu is what is looked at now.
      await openMenu(grid, 2, 'price');
      expect(tooltip(grid) === null).to.equal(true);
      // A tooltip the pointer brings up while the menu is open belongs to the pointer: the
      // Escape that closes the menu closes it as well.
      over(label);
      await wait(650);
      expect(tooltip(grid)?.textContent).to.equal(long);
      expect(contextMenu(grid) !== null).to.equal(true);
      press(grid, 'Escape');
      await grid.whenIdle();
      expect(tooltip(grid) === null).to.equal(true);
      expect(contextMenu(grid) === null).to.equal(true);
      // Focus is back on the cell.
      expect(root(grid).activeElement === grid.getCellElement(2, 'price')).to.equal(true);
    });

    it('counts a cell of overlapping ranges once, also with pending values and after a fill', async () => {
      const data = orders(30);
      const grid = await mount(
        { columns: columns(), data, ...EVERYTHING },
        { width: 1100, height: 420 },
      );
      const statuses = collect<{
        range: { cellCount: number; count: number; sum: number } | null;
      }>(grid, 'ae-grid-status-change');
      const fills = collect<{ target: unknown; changes: unknown[] }>(grid, 'ae-grid-fill');
      const overlapping = [
        { startRow: 0, endRow: 2, startColumn: 'price', endColumn: 'qty' },
        { startRow: 1, endRow: 3, startColumn: 'qty', endColumn: 'qty' },
      ];
      grid.focusCell(0, 'qty');
      grid.paste('7');
      grid.ranges = overlapping as never;
      await grid.whenIdle();
      await wait(100);
      const sumOf = (qty: number[]) =>
        data[0].price + data[1].price + data[2].price + qty.reduce((a, b) => a + b, 0);
      // 6 cells and 3 cells that share 2: 7 cells, the pending 7 among them.
      expect(statuses[statuses.length - 1].range).to.include({
        cellCount: 7,
        count: 7,
        sum: sumOf([7, data[1].qty, data[2].qty, data[3].qty]),
      });
      // Ctrl+D fills the last range from its first row: two cells, each once.
      grid.focusCell(1, 'qty');
      grid.ranges = overlapping as never;
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      await wait(100);
      expect(fills.length).to.equal(1);
      expect(fills[0].target).to.deep.equal({
        startRow: 2,
        endRow: 3,
        startColumn: 'qty',
        endColumn: 'qty',
      });
      expect(fills[0].changes.length).to.equal(2);
      expect(grid.pendingCount).to.equal(3);
      expect(statuses[statuses.length - 1].range).to.include({
        cellCount: 7,
        sum: sumOf([7, data[1].qty, data[1].qty, data[1].qty]),
      });
      // A copy of the two ranges writes each cell once as well, with the pending values.
      const copied = await grid.copy();
      expect(copied.cellCount).to.equal(7);
    });

    it('keeps one sort list for the table and the pivot, with a calculated column in it', async () => {
      const data = orders(60);
      const grid = await mount(
        { columns: columns(), data, rowId: 'id' },
        { width: 1100, height: 420 },
      );
      const sort = [
        { column: 'total', direction: 'desc' },
        { column: 'pivot:[]:total:sum', direction: 'asc' },
      ];
      const said = await warnings(async () => {
        grid.sort = sort as never;
        await grid.whenIdle();
        // The table: by the calculated column; the entry of the pivot waits.
        const totals = [0, 1, 2, 3].map((rowIndex) => Number(textAt(grid, rowIndex, 'total')));
        expect(totals).to.deep.equal(
          data
            .map(total)
            .sort((a, b) => b - a)
            .slice(0, 4),
        );
        expect(grid.getCellElement(-1, 'total')?.getAttribute('aria-sort')).to.equal('descending');
        grid.pivot = {
          rows: [{ column: 'status' }],
          values: [{ column: 'total', aggregate: 'sum' }],
        };
        await grid.whenIdle();
        // The pivot: by its generated column; the entry of the calculated column waits.
        const sums = [0, 1, 2].map((rowIndex) =>
          Number(textAt(grid, rowIndex, 'pivot:[]:total:sum').replace(/\D/g, '')),
        );
        expect(sums).to.deep.equal(sums.slice().sort((a, b) => a - b));
        expect(grid.getCellElement(-1, 'pivot:[]:total:sum')?.getAttribute('aria-sort')).to.equal(
          'ascending',
        );
        expect(grid.sort).to.deep.equal(sort);
        expect(grid.getView().sort).to.deep.equal(sort);
        grid.pivot = null;
        await grid.whenIdle();
        expect(Number(textAt(grid, 0, 'total'))).to.equal(Math.max(...data.map(total)));
      });
      expect(said).to.deep.equal([]);
      expect(grid.sort).to.deep.equal(sort);
    });

    it('applies a rule against another column to renderer cells and calculated cells', async () => {
      const data = orders(30);
      const defs = columns().map((column) => {
        // A renderer cell (a badge would do the same): quantity above a tenth of the price.
        if (column.id === 'qty') {
          return {
            ...column,
            cell: { kind: 'progress', max: 5 },
            conditional: [{ when: { op: 'gt', value: 0.1 }, of: 'price', tone: 'positive' }],
          };
        }
        // A calculated cell against a column of the data: a total of at least three prices.
        if (column.id === 'total') {
          return {
            ...column,
            conditional: [
              { when: { op: 'gte', value: 3 }, of: 'price', tone: 'warning', bold: true },
            ],
          };
        }
        return column;
      });
      const grid = await mount(
        { columns: defs as never, data, rowId: 'id' },
        { width: 1100, height: 420 },
      );
      const tone = (rowIndex: number, id: string) =>
        grid.getCellElement(rowIndex, id)?.getAttribute('data-tone') ?? null;
      let positive = 0;
      let warning = 0;
      for (let rowIndex = 0; rowIndex < 12; rowIndex++) {
        const row = data[rowIndex];
        const wantQty = row.qty > 0.1 * row.price ? 'positive' : null;
        const wantTotal = total(row) >= 3 * row.price ? 'warning' : null;
        expect(tone(rowIndex, 'qty'), `qty ${rowIndex}`).to.equal(wantQty);
        expect(tone(rowIndex, 'total'), `total ${rowIndex}`).to.equal(wantTotal);
        if (wantQty) positive++;
        if (wantTotal) warning++;
      }
      expect(positive).to.be.greaterThan(0).and.lessThan(12);
      expect(warning).to.be.greaterThan(0).and.lessThan(12);
      // The renderer still draws its widget, and the tone is described, not colour alone.
      const cell = grid.getCellElement(0, 'qty') as HTMLElement;
      expect(
        cell.querySelector('[part~="cell-progress"], [role="progressbar"], progress, .progress') !==
          null,
      ).to.equal(true);
      await expect(grid).to.be.accessible();
    });
  });

  describe('formula guard behind white space, over the text sources of the third wave', () => {
    it('guards calculated text, choices, renderer values, boolean words and pending values in every flavour', async () => {
      // White space and zero-width characters a spreadsheet skips before the first character.
      // (Line breaks and every other character of the list are covered where the guard itself
      // is tested; this test is about the sources.)
      const leading = [' ', '\u00a0', '\u200b', '\ufeff', '\u3000', ' \u200b\u00a0'];
      const starts = ['=', '+', '-', '@'];
      const risky = leading.flatMap((space) => starts.map((start) => `${space}${start}1+1`));
      const rows = risky.map((text, i) => ({
        id: `r${i}`,
        text,
        site: text,
        open: text,
        state: text,
        flag: i % 2 === 0,
        pick: text,
        tags: [text, 'b'],
      }));
      const grid = await mount(
        {
          columns: [
            { id: 'id', header: 'ID', width: 50 },
            { id: 'text', header: `${leading[2]}=Text`, width: 100, editable: true },
            {
              id: 'site',
              width: 90,
              cell: { kind: 'link', hrefTemplate: 'https://example.com/{id}' },
            },
            { id: 'open', width: 90, cell: { kind: 'button', label: ' =Open', action: 'go' } },
            { id: 'state', width: 90, cell: { kind: 'badge' } },
            {
              id: 'flag',
              type: 'boolean',
              width: 80,
              format: { kind: 'boolean', trueText: '\u00a0+yes', falseText: '\u200b-no' },
              cell: { kind: 'boolean' },
            },
            {
              id: 'pick',
              width: 90,
              editable: true,
              editor: {
                kind: 'richSelect',
                // A cell holds and a copy writes the stored choice. The label is the editor's;
                // it looks like a formula too, so that no flavour can write it unseen.
                options: risky.map((text, i) => ({ value: text, label: `${text}*LABEL${i}` })),
              },
            },
            {
              id: 'tags',
              width: 110,
              editable: true,
              editor: { kind: 'richSelect', multiple: true, options: [...risky, 'b'] },
            },
            // Calculated text that keeps the white space of its input, plain and as a badge.
            { id: 'made', type: 'text', width: 100, formula: 'CONCAT([text], "")' },
            {
              id: 'shown',
              type: 'text',
              width: 100,
              formula: 'CONCAT([text], "!")',
              cell: { kind: 'badge' },
            },
          ] as never,
          data: rows,
          rowId: 'id',
          editMode: 'apply',
          editBatch: true,
          cellSelection: 'range',
          notes: [{ rowId: 'r0', columnId: 'text', text: ' =HYPERLINK("https://example.com")' }],
          clipboardOptions: { guardFormulas: true, headers: true },
        },
        { width: 1300, height: 300 },
      );
      // A pending value is what leaves, guarded like a stored one.
      grid.focusCell(1, 'text');
      grid.paste('\u3000@staged');
      expect(grid.pendingCount).to.equal(1);

      const formula = /^[\s\u0085\u180e\u200b-\u200d\u2060]*[=+\-@]/;
      const unguarded = (fields: string[]) => fields.filter((field) => formula.test(field));
      const all = grid.columns.map((column) => column.id);
      const tableOf = (html: string) =>
        [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('tr')].map((tr) =>
          [...tr.querySelectorAll('td,th')].map((cell) => cell.textContent ?? ''),
        );
      const copyBoth = () => {
        const transfer = new DataTransfer();
        (root(grid).activeElement ?? grid).dispatchEvent(
          new ClipboardEvent('copy', {
            clipboardData: transfer,
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
        return { text: transfer.getData('text/plain'), html: transfer.getData('text/html') };
      };
      for (const values of ['formatted', 'raw'] as const) {
        grid.clipboardOptions = { guardFormulas: true, headers: true, values };
        grid.focusCell(0, 'id');
        press(grid, 'a', { ctrlKey: true });
        const copied = copyBoth();
        const lines = copied.text.split('\n').map((line) => line.split('\t'));
        expect(lines.length).to.equal(rows.length + 1);
        expect(tableOf(copied.html)).to.deep.equal(lines);
        expect(unguarded(lines.flat())).to.deep.equal([]);
        const at = (line: number, id: string) => lines[line][all.indexOf(id)];
        expect(at(0, 'text')).to.equal(`'${leading[2]}=Text`);
        risky.forEach((text, i) => {
          const line = i + 1;
          expect(at(line, 'text'), `text ${i}`).to.equal(i === 1 ? "'\u3000@staged" : `'${text}`);
          expect(at(line, 'site'), `link ${i}`).to.equal(`'${text}`);
          expect(at(line, 'open'), `button ${i}`).to.equal(`'${text}`);
          expect(at(line, 'state'), `badge ${i}`).to.equal(`'${text}`);
          expect(at(line, 'pick'), `choice ${i}`).to.equal(`'${text}`);
          expect(at(line, 'tags'), `join ${i}`).to.equal(`'${text}, b`);
          expect(at(line, 'made'), `calculated ${i}`).to.equal(`'${text}`);
          expect(at(line, 'shown'), `calculated badge ${i}`).to.equal(`'${text}!`);
          // The boolean in the column's words is text; raw, it is true or false.
          const words = i % 2 === 0 ? "'\u00a0+yes" : "'\u200b-no";
          expect(at(line, 'flag'), `boolean ${i}`).to.equal(
            values === 'formatted' ? words : String(i % 2 === 0),
          );
        });
        expect(copied.text).to.not.contain('Open');
        expect(copied.text).to.not.contain('HYPERLINK');
        expect(copied.text).to.not.contain('LABEL');
        expect(copied.html).to.not.contain('LABEL');
        expect(copied.html).to.not.contain('HYPERLINK');
        // CSV.
        const csv = (await (await grid.exportCsv({ values, delimiter: '\t' } as never)).text())
          .split('\r\n')
          .slice(0, -1)
          .map((line) => line.split('\t'));
        expect(csv.length).to.equal(rows.length + 1);
        expect(unguarded(csv.flat())).to.deep.equal([]);
        expect(csv[3][all.indexOf('made')]).to.equal(`'${risky[2]}`);
        expect(csv[2][all.indexOf('text')]).to.equal("'\u3000@staged");
        expect(csv.flat().join(' ')).to.not.contain('LABEL');
        press(grid, 'Escape');
      }
      // A cut writes the same guarded text before it empties the cells.
      grid.ranges = [{ startRow: 2, endRow: 3, startColumn: 'text', endColumn: 'made' }] as never;
      const cut = await grid.cut();
      const cutLines = cut.text.split('\n').map((line) => line.split('\t'));
      expect(unguarded(cutLines.flat())).to.deep.equal([]);
      expect(cutLines[1][0]).to.equal(`'${risky[2]}`);
      expect(cutLines[1][cutLines[1].length - 1]).to.equal(`'${risky[2]}`);
      // Without the guard the texts leave as they are.
      grid.discardEdits();
      grid.clipboardOptions = { headers: false };
      grid.ranges = [{ startRow: 0, endRow: 0, startColumn: 'text', endColumn: 'made' }] as never;
      const open = (await grid.copy()).text.split('\t');
      expect(open[0]).to.equal(risky[0]);
      expect(open[open.length - 1]).to.equal(risky[0]);
    });
  });
});
