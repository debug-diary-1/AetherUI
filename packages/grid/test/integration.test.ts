/**
 * Cross-slice tests: what the feature slices of `<ae-grid>` do together. Each slice has its own
 * test file for what it does alone; this file covers interactions no slice could test by itself.
 * Public interface only: properties, methods, events, the shadow DOM through roles, ARIA and
 * parts, and real key, pointer and clipboard events.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridCopyResult,
  AeGridRangeChangeEventDetail,
  AeGridResolvedRange,
  AeGridView,
} from '../src/index';
import {
  cell,
  cells,
  columnar,
  focused,
  headerCells,
  mount,
  people,
  peopleColumns,
  press,
  root,
  row,
  rows,
  texts,
  viewport,
} from './helpers';
import type { Person } from './helpers';
import { pause, wheel } from './input';

const data = people(300);

const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const isOpen = (grid: AeGrid) => popup(grid) !== null;
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const headerIds = (grid: AeGrid) =>
  headerCells(grid).map((el) => el.getAttribute('data-column-id') as string);
const headerLabels = (grid: AeGrid) =>
  headerCells(grid).map((el) => el.querySelector('[part="header-label"]')?.textContent ?? '');
const filterInput = (grid: AeGrid, columnId: string) =>
  header(grid, columnId).querySelector('[part="filter-input"]') as HTMLInputElement;
const rangeEls = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')];
const shownRanges = (grid: AeGrid) => rangeEls(grid).filter((el) => el.style.display !== 'none');
const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const menuItem = (grid: AeGrid, label: string) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')].find(
    (el) => el.textContent === label,
  ) as HTMLElement;

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

/** Open a column's menu from the keyboard and choose an item, as a user would. */
async function choose(grid: AeGrid, columnId: string, label: string): Promise<void> {
  grid.focusCell(-1, columnId);
  press(grid, 'ArrowDown', { altKey: true });
  await grid.whenIdle();
  menuItem(grid, label).click();
  await grid.whenIdle();
}

/** Type into a control and press Enter, which applies a filter at once. */
async function typeAndEnter(grid: AeGrid, control: HTMLInputElement, value: string): Promise<void> {
  control.focus();
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }),
  );
  await grid.whenIdle();
}

/** Dispatch a clipboard event the way the browser does for Ctrl/⌘+C and Ctrl/⌘+V. */
function clipboardEvent(type: 'copy' | 'paste', target: Element, text?: string) {
  const transfer = new DataTransfer();
  if (text !== undefined) transfer.setData('text/plain', text);
  const event = new ClipboardEvent(type, {
    clipboardData: transfer,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

/** Ctrl+C on whatever has focus in the grid; the text the grid put on the clipboard, or null. */
function copied(grid: AeGrid): string | null {
  const event = clipboardEvent('copy', root(grid).activeElement as Element);
  return event.defaultPrevented
    ? (event.clipboardData as DataTransfer).getData('text/plain')
    : null;
}

function pointer(
  type: string,
  target: EventTarget,
  x: number,
  y: number,
  init: PointerEventInit = {},
): void {
  const options = {
    bubbles: true,
    composed: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    pointerType: 'mouse',
    ...init,
  };
  target.dispatchEvent(new PointerEvent(type, options));
  if (type === 'pointerdown') target.dispatchEvent(new MouseEvent('mousedown', options));
}

const center = (el: Element | null): [number, number] => {
  const rect = (el as Element).getBoundingClientRect();
  return [rect.left + rect.width / 2, rect.top + rect.height / 2];
};

/** Reference: the cells a range covers, counted from the header order on screen. */
function cellsIn(grid: AeGrid, range: AeGridResolvedRange): number {
  const ids = headerIds(grid);
  return (
    (range.endRow - range.startRow + 1) *
    (ids.indexOf(range.endColumn) - ids.indexOf(range.startColumn) + 1)
  );
}

/** Reference: tab-separated text of view rows, read from the rendered cells of the given columns. */
function renderedText(grid: AeGrid, startRow: number, endRow: number, ids: string[]): string {
  const lines: string[] = [];
  for (let r = startRow; r <= endRow; r++) {
    const byId = new Map(
      cells(row(grid, r) as Element).map((el) => [el.getAttribute('data-column-id'), el]),
    );
    lines.push(ids.map((id) => byId.get(id)?.textContent ?? '?').join('\t'));
  }
  return lines.join('\n');
}

const rawText = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const field = (text: string) =>
  /[",\r\n]|^ | $/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

/** Reference: CSV of the whole view for the given columns, from what `getRow` reports. */
function referenceCsv(grid: AeGrid, ids: string[], labels: string[]): string {
  const lines = [labels.map(field).join(',')];
  for (let r = 0; r < grid.rowCount; r++) {
    const record = grid.getRow(r)?.data as Record<string, unknown>;
    lines.push(ids.map((id) => field(rawText(record[id]))).join(','));
  }
  return lines.map((line) => `${line}\r\n`).join('');
}

/** The rows of an uncompressed XLSX export, each as the texts and numbers of its cells. */
/** The worksheet of an exported workbook as XML, whether it was stored or deflated. */
async function sheetXml(blob: Blob): Promise<string> {
  const tail = new DataView(await blob.slice(blob.size - 22).arrayBuffer());
  const count = tail.getUint16(10, true);
  const dirSize = tail.getUint32(12, true);
  const dirStart = tail.getUint32(16, true);
  const dir = new DataView(await blob.slice(dirStart, dirStart + dirSize).arrayBuffer());
  let p = 0;
  for (let i = 0; i < count; i++) {
    const method = dir.getUint16(p + 10, true);
    const packed = dir.getUint32(p + 20, true);
    const nameLength = dir.getUint16(p + 28, true);
    const offset = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    if (name.endsWith('sheet1.xml')) {
      const start = offset + 30 + nameLength;
      const data = blob.slice(start, start + packed);
      const stream =
        method === 0
          ? data.stream()
          : data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream as ReadableStream<Uint8Array>).text();
    }
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return '';
}

/** The texts of the cells of a worksheet, row by row. */
function cellTexts(text: string): string[][] {
  const out: string[][] = [];
  for (const match of text.matchAll(/<row r="\d+"[^>]*>(.*?)<\/row>/g)) {
    out.push(
      [...match[1].matchAll(/<c [^>]*>(?:<is><t[^>]*>(.*?)<\/t><\/is>|<v>(.*?)<\/v>)<\/c>/g)].map(
        (entry) => entry[1] ?? entry[2],
      ),
    );
  }
  return out;
}

async function sheetRows(blob: Blob): Promise<string[][]> {
  const text = await blob.text();
  const out: string[][] = [];
  for (const match of text.matchAll(/<row r="\d+"[^>]*>(.*?)<\/row>/g)) {
    out.push(
      [...match[1].matchAll(/<c [^>]*>(?:<is><t[^>]*>(.*?)<\/t><\/is>|<v>(.*?)<\/v>)<\/c>/g)].map(
        (entry) => entry[1] ?? entry[2],
      ),
    );
  }
  return out;
}

/** Everything a stray key could change in the grid. */
function snapshot(grid: AeGrid) {
  return JSON.stringify({
    ranges: grid.ranges,
    selected: grid.selectedRowIds,
    active: grid.activeCell,
    view: grid.view,
    rowCount: grid.rowCount,
    scrollTop: viewport(grid).scrollTop,
    scrollLeft: viewport(grid).scrollLeft,
  });
}

/** Select rows 1..2 of Name..Amount from the keyboard; the active cell stays on (1, name). */
function selectByKeyboard(grid: AeGrid): AeGridResolvedRange[] {
  grid.focusCell(1, 'name');
  press(grid, 'ArrowDown', { shiftKey: true });
  press(grid, 'ArrowRight', { shiftKey: true });
  return [{ startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'amount' }];
}

describe('ae-grid integration: ranges with column menus, filter panels and the column chooser', () => {
  const openers: Array<{
    name: string;
    role: string;
    open(grid: AeGrid): void;
    /** [aria-rowindex, aria-colindex] of the cell focus returns to. */
    back: [number, number];
  }> = [
    { name: 'column menu', role: 'menu', open: (g) => g.openColumnMenu('city'), back: [1, 6] },
    { name: 'filter panel', role: 'dialog', open: (g) => g.openColumnFilter('city'), back: [1, 6] },
    // The chooser belongs to no column: focus returns to the cell that was active, the anchor.
    { name: 'column chooser', role: 'dialog', open: (g) => g.openColumnChooser(), back: [3, 2] },
  ];

  for (const opener of openers) {
    it(`keeps the range while the ${opener.name} is open; Escape closes it first, then clears the range`, async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
      });
      const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
      const range = selectByKeyboard(grid);
      expect(grid.ranges).to.deep.equal(range);
      const reported = changes.length;

      opener.open(grid);
      await grid.whenIdle();
      const el = popup(grid) as HTMLElement;
      expect(el.getAttribute('role')).to.equal(opener.role);
      expect(el.contains(root(grid).activeElement)).to.equal(true);
      // The range is still selected, drawn and exposed while the popup has focus.
      expect(grid.ranges).to.deep.equal(range);
      expect(shownRanges(grid).length).to.equal(1);
      expect(cell(grid, 1, 2)?.getAttribute('aria-selected')).to.equal('true');
      expect(cell(grid, 1, 4)?.getAttribute('aria-selected')).to.equal('false');

      // Keys pressed in the popup are the popup's: no range, row selection or scrolling follows.
      const keys: Array<[string, KeyboardEventInit]> = [
        ['ArrowDown', {}],
        ['ArrowDown', { shiftKey: true }],
        ['ArrowRight', { shiftKey: true }],
        ['End', {}],
        ['Home', { shiftKey: true }],
        ['PageDown', {}],
        ['a', { ctrlKey: true }],
        ['c', { ctrlKey: true }],
      ];
      for (const [key, init] of keys) press(grid, key, init);
      expect(isOpen(grid), 'the popup stays open').to.equal(true);
      expect(grid.ranges).to.deep.equal(range);
      expect(grid.selectedCount).to.equal(0);
      expect(viewport(grid).scrollTop).to.equal(0);
      expect(changes.length).to.equal(reported);

      // First Escape: the popup closes, focus is back on a cell, the range is untouched.
      expect(press(grid, 'Escape')).to.equal(false);
      expect(isOpen(grid)).to.equal(false);
      expect(focused(grid)).to.deep.equal(opener.back);
      expect(grid.ranges).to.deep.equal(range);
      expect(changes.length).to.equal(reported);

      // Second Escape: now it is the grid's, and it clears the range.
      expect(press(grid, 'Escape')).to.equal(false);
      expect(grid.ranges).to.deep.equal([]);
      expect(changes[changes.length - 1]).to.deep.equal({
        ranges: [],
        cellCount: 0,
        source: 'user',
      });
      await grid.whenIdle();
      expect(shownRanges(grid).length).to.equal(0);
      expect(cell(grid, 1, 2)?.hasAttribute('aria-selected')).to.equal(false);
      // Third Escape: nothing is left to take it.
      expect(press(grid, 'Escape')).to.equal(true);
      expect(focused(grid)).to.deep.equal(opener.back);
    });
  }

  it('copies the range from a header cell after a menu closed there, and leaves copy alone without a range', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const copies = collect(grid, 'ae-grid-copy');
    const pastes = collect(grid, 'ae-grid-paste');
    selectByKeyboard(grid);
    grid.focusCell(-1, 'city');
    press(grid, 'ArrowDown', { altKey: true });
    await grid.whenIdle();
    // Inside the menu, copy and paste are not about cells.
    expect(copied(grid)).to.equal(null);
    expect(
      clipboardEvent('paste', root(grid).activeElement as Element, 'x').defaultPrevented,
    ).to.equal(false);
    expect(copies.length + pastes.length).to.equal(0);

    press(grid, 'Escape');
    expect(focused(grid)).to.deep.equal([1, 6]);
    // Focus is on the header now, and the range is still what is selected: Ctrl+C copies it.
    expect(copied(grid)).to.equal(renderedText(grid, 1, 2, ['name', 'amount']));
    expect(copies.length).to.equal(1);
    expect(copies[0]).to.deep.include({ rowCount: 2, columnCount: 2, source: 'user' });

    // Without a range a header has nothing to copy: the browser's own copy goes ahead.
    press(grid, 'Escape');
    expect(grid.ranges).to.deep.equal([]);
    expect(copied(grid)).to.equal(null);
    expect(copies.length).to.equal(1);
  });

  it('closes a popup on a press in the body, which then selects as usual', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const range = selectByKeyboard(grid);
    grid.openColumnMenu('city');
    await grid.whenIdle();
    expect(isOpen(grid)).to.equal(true);
    expect(grid.ranges).to.deep.equal(range);

    // A plain press: the menu closes, the range is cleared, the pressed cell is active.
    pointer('pointerdown', cell(grid, 4, 3) as Element, ...center(cell(grid, 4, 3)));
    pointer('pointerup', window, ...center(cell(grid, 4, 3)));
    expect(isOpen(grid)).to.equal(false);
    expect(grid.ranges).to.deep.equal([]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 4, columnId: 'amount' });
    expect(focused(grid)).to.deep.equal([6, 3]);

    // A drag that starts while a filter panel is open closes it and selects the dragged cells.
    grid.openColumnFilter('name');
    await grid.whenIdle();
    expect(isOpen(grid)).to.equal(true);
    pointer('pointerdown', cell(grid, 1, 2) as Element, ...center(cell(grid, 1, 2)));
    pointer('pointermove', window, ...center(cell(grid, 3, 4)));
    pointer('pointerup', window, ...center(cell(grid, 3, 4)));
    await grid.whenIdle();
    expect(isOpen(grid)).to.equal(false);
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'joined' },
    ]);
    // Shift+press on a header does not extend the range: it adds a sort key, as headers do.
    header(grid, 'city').dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }),
    );
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'city', direction: 'asc' }]);
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 3, startColumn: 'name', endColumn: 'joined' },
    ]);
  });
});

describe('ae-grid integration: typing in filter inputs while cells are selected', () => {
  const keys: Array<[string, KeyboardEventInit]> = [
    ['a', {}],
    ['A', { shiftKey: true }],
    [' ', {}],
    ['ArrowLeft', {}],
    ['ArrowRight', {}],
    ['ArrowUp', {}],
    ['ArrowDown', {}],
    ['ArrowLeft', { shiftKey: true }],
    ['ArrowDown', { shiftKey: true }],
    ['ArrowRight', { ctrlKey: true, shiftKey: true }],
    ['Home', {}],
    ['End', {}],
    ['Home', { shiftKey: true }],
    ['Home', { ctrlKey: true }],
    ['End', { ctrlKey: true }],
    ['PageDown', {}],
    ['PageUp', {}],
    ['a', { ctrlKey: true }],
    ['a', { metaKey: true }],
    ['c', { ctrlKey: true }],
    ['v', { ctrlKey: true }],
    ['x', { ctrlKey: true }],
    ['Delete', {}],
    ['Backspace', {}],
    ['F2', {}],
    ['F10', { shiftKey: true }],
  ];

  const places: Array<{ name: string; input(grid: AeGrid): Promise<HTMLInputElement> }> = [
    {
      name: 'a filter row input',
      async input(grid) {
        // F2 on a header moves into its filter.
        grid.focusCell(-1, 'name');
        expect(press(grid, 'F2')).to.equal(false);
        return filterInput(grid, 'name');
      },
    },
    {
      name: 'the text field of a filter panel',
      async input(grid) {
        grid.openColumnFilter('name');
        await grid.whenIdle();
        const input = (popup(grid) as HTMLElement).querySelector(
          'input[type="text"]',
        ) as HTMLInputElement;
        input.focus();
        return input;
      },
    },
    {
      name: 'the search field of the column chooser',
      async input(grid) {
        grid.openColumnChooser();
        await grid.whenIdle();
        return (popup(grid) as HTMLElement).querySelector(
          'input[type="search"]',
        ) as HTMLInputElement;
      },
    },
  ];

  for (const place of places) {
    it(`leaves every key, copy and paste in ${place.name} to the input`, async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
        filterRow: true,
        selectedRowIds: ['p3'],
      });
      await grid.whenIdle();
      const range = selectByKeyboard(grid);
      const rangeChanges = collect(grid, 'ae-grid-range-change');
      const copies = collect(grid, 'ae-grid-copy');
      const pastes = collect(grid, 'ae-grid-paste');
      const selects = collect(grid, 'ae-grid-select');
      const moves = collect(grid, 'ae-grid-column-move');

      const input = await place.input(grid);
      expect(root(grid).activeElement === input, 'the input has focus').to.equal(true);
      input.value = 'ad';
      input.setSelectionRange(1, 1);
      const before = snapshot(grid);

      for (const [key, init] of keys) {
        const label = `${Object.keys(init).join('+')} ${JSON.stringify(key)}`;
        // Not cancelled: the browser's own action (typing, moving the caret, selecting all the
        // text, copying it) goes ahead.
        expect(press(grid, key, init), label).to.equal(true);
        expect(root(grid).activeElement === input, `${label} keeps focus`).to.equal(true);
      }
      expect(input.value).to.equal('ad');
      expect(snapshot(grid)).to.equal(before);
      expect(grid.ranges).to.deep.equal(range);
      expect(grid.selectedRowIds).to.deep.equal(['p3']);

      // The clipboard events that follow Ctrl+C and Ctrl+V in a text field are the field's.
      expect(clipboardEvent('copy', input).defaultPrevented).to.equal(false);
      expect(clipboardEvent('paste', input, 'x\ty\nz\tw').defaultPrevented).to.equal(false);
      expect(input.value).to.equal('ad');
      expect(
        rangeChanges.length + copies.length + pastes.length + selects.length + moves.length,
        'no grid event',
      ).to.equal(0);
      expect(snapshot(grid)).to.equal(before);
    });
  }

  it('applies what is typed in the filter row while a range exists, and Escape returns to the header first', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    await grid.whenIdle();
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    grid.ranges = [{ startRow: 0, endRow: 250, startColumn: 'name', endColumn: 'amount' }];
    await grid.whenIdle();
    expect(changes.length).to.equal(1);

    grid.focusCell(-1, 'city');
    press(grid, 'F2');
    const input = filterInput(grid, 'city');
    await typeAndEnter(grid, input, 'oslo');
    const expected = data.filter((entry) => entry.city === 'Oslo').map((entry) => entry.id);
    expect(grid.getRowIds()).to.deep.equal(expected);
    expect(root(grid).activeElement === input, 'typing can go on').to.equal(true);
    // The range is a rectangle of positions: it was cut to the rows that are left, and said so.
    expect(expected.length).to.be.lessThan(251);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: expected.length - 1, startColumn: 'name', endColumn: 'amount' },
    ]);
    expect(changes[changes.length - 1]).to.deep.equal({
      ranges: grid.ranges,
      cellCount: expected.length * 2,
      source: 'api',
    });

    // Escape in the input goes back to the header and keeps the range; the next one clears it.
    expect(press(grid, 'Escape')).to.equal(false);
    expect(focused(grid)).to.deep.equal([1, 6]);
    expect(grid.ranges.length).to.equal(1);
    expect(press(grid, 'Escape')).to.equal(false);
    expect(grid.ranges).to.deep.equal([]);
    expect(grid.filters).to.deep.equal({ city: { kind: 'text', op: 'contains', value: 'oslo' } });
  });
});

describe('ae-grid integration: header keys with a range selected', () => {
  it('moves a column with Ctrl+Shift+Arrow on a header and extends the range only from body cells', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    const moves = collect<{ columnId: string }>(grid, 'ae-grid-column-move');
    const range = selectByKeyboard(grid);
    expect(changes.length).to.equal(2);

    // On a header, Shift+Arrow is nobody's: no range from the header row, no move.
    grid.focusCell(-1, 'amount');
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
      expect(press(grid, key, { shiftKey: true }), `Shift+${key}`).to.equal(true);
    }
    expect(grid.ranges).to.deep.equal(range);
    expect(moves.length).to.equal(0);
    expect(focused(grid)).to.deep.equal([1, 3]);
    expect(changes.length).to.equal(2);

    // Ctrl+Shift+ArrowRight on the header moves the column; it is not a range extension.
    expect(press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true })).to.equal(false);
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['id', 'name', 'joined', 'amount', 'active', 'city']);
    expect(moves.map((move) => move.columnId)).to.deep.equal(['amount']);
    expect(focused(grid)).to.deep.equal([1, 4]);
    expect(live()).to.equal('Amount moved to position 4 of 6');
    // The range still runs from Name to Amount, so Joined, now between them, is inside it.
    expect(grid.ranges).to.deep.equal(range);
    expect(changes.length).to.equal(3);
    expect(changes[2]).to.deep.equal({ ranges: range, cellCount: 6, source: 'api' });
    expect(cell(grid, 2, 3)?.getAttribute('data-column-id')).to.equal('joined');
    expect(cell(grid, 2, 3)?.getAttribute('aria-selected')).to.equal('true');
    expect(cell(grid, 2, 5)?.getAttribute('aria-selected')).to.equal('false');

    // From a body cell the same chord extends the range to the last column instead.
    grid.focusCell(1, 'name');
    expect(press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true })).to.equal(false);
    await grid.whenIdle();
    expect(moves.length).to.equal(1);
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'city' },
    ]);

    // Arrow keys without Shift leave the header for the body and clear the range.
    grid.focusCell(-1, 'city');
    expect(grid.ranges.length).to.equal(1);
    expect(press(grid, 'ArrowDown')).to.equal(false);
    expect(focused(grid)).to.deep.equal([2, 6]);
    expect(grid.ranges).to.deep.equal([]);
  });

  it('selects all cells with Ctrl+A from a header, but not while the header menu is open', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.focusCell(-1, 'name');
    press(grid, 'ArrowDown', { altKey: true });
    await grid.whenIdle();
    expect(press(grid, 'a', { ctrlKey: true })).to.equal(true);
    expect(grid.ranges).to.deep.equal([]);
    press(grid, 'Escape');
    expect(press(grid, 'a', { ctrlKey: true })).to.equal(false);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: data.length - 1, startColumn: 'id', endColumn: 'city' },
    ]);
  });
});

describe('ae-grid integration: copy and export follow the columns and rows on screen', () => {
  it('copies and exports in the column order, visibility and pinning set through the menu and the API', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(40), rowId: 'id' });
    await choose(grid, 'city', 'Pin left');
    await choose(grid, 'joined', 'Hide column');
    grid.moveColumn('amount', 0);
    grid.setColumnPin('id', 'right');
    grid.setColumnVisible('active', false);
    await grid.whenIdle();
    const ids = ['city', 'amount', 'name', 'id'];
    const labels = ['City', 'Amount', 'Name', 'ID'];
    expect(headerIds(grid)).to.deep.equal(ids);
    expect(headerLabels(grid)).to.deep.equal(labels);

    // CSV: the displayed columns, pinned ones where they are shown, hidden ones left out.
    const csv = await (await grid.exportCsv()).text();
    expect(csv).to.equal(referenceCsv(grid, ids, labels));

    // XLSX: the same cells.
    const sheet = await sheetRows(await grid.exportXlsx({ compress: false }));
    expect(sheet.length).to.equal(41);
    expect(sheet[0]).to.deep.equal(labels);
    const first = grid.getRow(0)?.data as unknown as Person;
    expect(sheet[1][0]).to.equal(first.city);
    expect(sheet[1][3]).to.equal(first.id);
    expect(sheet.every((line) => line.length <= 4)).to.equal(true);

    // Copy: a range from the first to the last displayed column crosses both pinned regions.
    grid.ranges = [{ startRow: 2, endRow: 5, startColumn: 'city', endColumn: 'id' }];
    grid.focusCell(2, 'name');
    await grid.whenIdle();
    expect(copied(grid)).to.equal(renderedText(grid, 2, 5, ids));
    // With headers, the header line is in display order too.
    const withHeaders = (await grid.copy({ headers: true })) as AeGridCopyResult;
    expect(withHeaders.text.split('\n')[0]).to.equal(labels.join('\t'));
    expect(withHeaders.text.split('\n').slice(1).join('\n')).to.equal(
      renderedText(grid, 2, 5, ids),
    );

    // Showing a column again and resetting the columns is followed at once.
    grid.resetColumns();
    await grid.whenIdle();
    const all = peopleColumns.map((column) => column.id);
    expect(headerIds(grid)).to.deep.equal(all);
    const reset = await (await grid.exportCsv()).text();
    expect(reset).to.equal(
      referenceCsv(
        grid,
        all,
        peopleColumns.map((column) => column.header),
      ),
    );
  });

  it('copies and exports the rows left by filters set in the filter panel and the filter row', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    await grid.whenIdle();
    // Filter row: a number comparison typed into the Amount filter.
    grid.focusCell(-1, 'amount');
    press(grid, 'F2');
    await typeAndEnter(grid, filterInput(grid, 'amount'), '>= 20');
    // Filter panel: a text condition on Name, opened from the column menu.
    await choose(grid, 'name', 'Filter…');
    const text = (popup(grid) as HTMLElement).querySelector(
      'input[type="text"]',
    ) as HTMLInputElement;
    await typeAndEnter(grid, text, 'a');
    press(grid, 'Escape');
    await grid.whenIdle();
    // And a sort from the menu, so the order is not the data's.
    await choose(grid, 'amount', 'Sort descending');

    const expected = data
      .filter(
        (entry) =>
          entry.amount !== null && entry.amount >= 20 && !!entry.name?.toLowerCase().includes('a'),
      )
      .sort((a, b) => (b.amount as number) - (a.amount as number))
      .map((entry) => entry.id);
    expect(expected.length).to.be.greaterThan(10);
    expect(grid.getRowIds()).to.deep.equal(expected);

    const csv = await (await grid.exportCsv({ columns: ['id'], headers: false })).text();
    expect(csv).to.equal(expected.map((id) => `${id}\r\n`).join(''));
    const sheet = await sheetRows(
      await grid.exportXlsx({ columns: ['id'], headers: false, compress: false }),
    );
    expect(sheet.map((line) => line[0])).to.deep.equal(expected);

    // Select everything and copy: the same rows, in the same order.
    grid.focusCell(0, 'id');
    press(grid, 'a', { ctrlKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: expected.length - 1, startColumn: 'id', endColumn: 'city' },
    ]);
    const lines = (copied(grid) as string).split('\n');
    expect(lines.map((line) => line.split('\t')[0])).to.deep.equal(expected);

    // Clearing the filter from the menu brings every row back into the next export.
    await choose(grid, 'name', 'Clear filter');
    const wider = data.filter((entry) => entry.amount !== null && entry.amount >= 20).length;
    expect(grid.rowCount).to.equal(wider);
    const again = await (await grid.exportCsv({ columns: ['id'], headers: false })).text();
    expect(again.split('\r\n').length - 1).to.equal(wider);
  });
});

describe('ae-grid integration: ranges when columns or rows change under them', () => {
  /** The range rectangle on screen against the cells at its corners. */
  function expectOverlay(
    grid: AeGrid,
    topLeft: HTMLElement | null,
    bottomRight: HTMLElement | null,
  ) {
    const shown = shownRanges(grid);
    expect(shown.length).to.equal(1);
    const rect = shown[0].getBoundingClientRect();
    const a = (topLeft as HTMLElement).getBoundingClientRect();
    const b = (bottomRight as HTMLElement).getBoundingClientRect();
    expect(rect.left).to.be.closeTo(a.left, 1.5);
    expect(rect.top).to.be.closeTo(a.top, 1.5);
    expect(rect.right).to.be.closeTo(b.right, 1.5);
    expect(rect.bottom).to.be.closeTo(b.bottom, 1.5);
  }

  it('re-resolves a range when a column is moved, hidden or pinned, and reports each change', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    grid.ranges = [{ startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'joined' }];
    await grid.whenIdle();
    expect(changes.length).to.equal(1);
    expect(changes[0].cellCount).to.equal(12);
    expectOverlay(grid, cell(grid, 2, 2), cell(grid, 5, 4));

    const check = async (expected: AeGridResolvedRange[], count: number) => {
      await grid.whenIdle();
      expect(grid.ranges).to.deep.equal(expected);
      const cellCount = expected.reduce((sum, range) => sum + cellsIn(grid, range), 0);
      expect(changes.length, 'one event per change').to.equal(count);
      expect(changes[count - 1]).to.deep.equal({ ranges: expected, cellCount, source: 'api' });
      // aria-selected on the rendered cells is exactly the range.
      const order = headerIds(grid);
      for (const el of root(grid).querySelectorAll('[part="body"] [role="gridcell"]')) {
        const r = Number(el.parentElement?.getAttribute('aria-rowindex')) - 2;
        const c = order.indexOf(el.getAttribute('data-column-id') as string);
        const inside = expected.some(
          (range) =>
            r >= range.startRow &&
            r <= range.endRow &&
            c >= order.indexOf(range.startColumn) &&
            c <= order.indexOf(range.endColumn),
        );
        const want = expected.length === 0 ? null : inside ? 'true' : 'false';
        if (el.getAttribute('aria-selected') !== want) {
          expect(`${r},${order[c]}: ${el.getAttribute('aria-selected')}`).to.equal(String(want));
        }
      }
    };

    // A column moved in between the corners is inside the range from then on.
    grid.moveColumn('city', 2);
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['id', 'name', 'city', 'amount', 'joined', 'active']);
    await check([{ startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'joined' }], 2);
    expect(changes[1].cellCount).to.equal(16);
    expectOverlay(grid, cell(grid, 2, 2), cell(grid, 5, 5));

    // A column hidden between the corners leaves it (through the menu this time).
    await choose(grid, 'amount', 'Hide column');
    await check([{ startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'joined' }], 3);
    expect(changes[2].cellCount).to.equal(12);

    // Pinning a corner column moves that corner: the range runs between where its corners are.
    await choose(grid, 'joined', 'Pin left');
    expect(headerIds(grid)).to.deep.equal(['joined', 'id', 'name', 'city', 'active']);
    await check([{ startRow: 2, endRow: 5, startColumn: 'joined', endColumn: 'name' }], 4);
    expectOverlay(grid, cell(grid, 2, 1), cell(grid, 5, 3));
    // Copy reads the columns the range covers now.
    grid.focusCell(2, 'name');
    expect(copied(grid)).to.equal(renderedText(grid, 2, 5, ['joined', 'id', 'name']));

    // Hiding a corner column drops the range, with the event.
    grid.setColumnVisible('name', false);
    await check([], 5);
    expect(shownRanges(grid).length).to.equal(0);
    // Showing it again does not bring the range back.
    grid.setColumnVisible('name', true);
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([]);
    expect(changes.length).to.equal(5);
  });

  it('keeps a range in place when the rows are sorted or filtered, and cuts or drops it when they run out', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    const range = [{ startRow: 30, endRow: 33, startColumn: 'id', endColumn: 'name' }];
    grid.ranges = range;
    grid.focusCell(30, 'id');
    await grid.whenIdle();
    const before = copied(grid);
    expect(before).to.equal(renderedText(grid, 30, 33, ['id', 'name']));

    // Sorting from the menu: the same positions, other rows; nothing to report.
    await choose(grid, 'amount', 'Sort descending');
    expect(grid.ranges).to.deep.equal(range);
    expect(changes.length).to.equal(1);
    grid.focusCell(30, 'id');
    await grid.whenIdle();
    const sorted = copied(grid);
    expect(sorted).to.equal(renderedText(grid, 30, 33, ['id', 'name']));
    expect(sorted).to.not.equal(before);
    expect((sorted as string).split('\n')[0].split('\t')[0]).to.equal(grid.getRow(30)?.rowId);

    // A filter that leaves 32 rows cuts the range to rows 30 and 31.
    const cities = data.filter((entry) => entry.city === 'Lima').slice(0, 32);
    grid.openColumnFilter('id');
    await grid.whenIdle();
    grid.closePopups();
    grid.filters = { id: { kind: 'set', values: cities.map((entry) => entry.id) } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(32);
    expect(grid.ranges).to.deep.equal([
      { startRow: 30, endRow: 31, startColumn: 'id', endColumn: 'name' },
    ]);
    expect(changes.length).to.equal(2);
    expect(changes[1]).to.deep.include({ cellCount: 4, source: 'api' });

    // A filter that leaves fewer rows than the range starts at drops it.
    grid.filters = { id: { kind: 'set', values: cities.slice(0, 5).map((entry) => entry.id) } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(5);
    expect(grid.ranges).to.deep.equal([]);
    expect(changes.length).to.equal(3);
    expect(changes[2]).to.deep.equal({ ranges: [], cellCount: 0, source: 'api' });
    expect(shownRanges(grid).length).to.equal(0);
    expect(root(grid).querySelectorAll('[role="gridcell"][aria-selected]').length).to.equal(0);
  });
});

describe('ae-grid integration: one view for every slice', () => {
  it('round-trips column order, hidden, pinned, widths, sort, filters and ranges through JSON into a fresh grid', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    await grid.whenIdle();
    // Every part is set the way a user would, each through a different slice.
    await choose(grid, 'city', 'Pin left');
    await choose(grid, 'active', 'Hide column');
    grid.focusCell(-1, 'joined');
    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    press(grid, 'ArrowRight', { altKey: true });
    grid.setColumnWidth('name', 201);
    await choose(grid, 'amount', 'Sort descending');
    grid.focusCell(-1, 'name');
    press(grid, 'F2');
    await typeAndEnter(grid, filterInput(grid, 'name'), 'a');
    press(grid, 'Escape');
    grid.focusCell(3, 'name');
    press(grid, 'ArrowDown', { shiftKey: true });
    press(grid, 'ArrowRight', { shiftKey: true });
    await grid.whenIdle();

    const saved = JSON.parse(JSON.stringify(grid.getView({ ranges: true }))) as AeGridView;
    expect(saved).to.deep.equal({
      sort: [{ column: 'amount', direction: 'desc' }],
      filters: { name: { kind: 'text', op: 'contains', value: 'a' } },
      quickFilter: '',
      columnOrder: ['id', 'name', 'joined', 'amount', 'active', 'city'],
      columnWidths: { id: 90, name: 201, amount: 110, joined: 146, active: 90, city: 110 },
      pinned: { left: ['city'], right: [] },
      hidden: ['active'],
      ranges: [{ startRow: 3, endRow: 4, startColumn: 'name', endColumn: 'joined' }],
    });
    // `grid.view` itself is the same without the ranges: like the row selection, cell ranges
    // are a selection, not view state, and are added on request.
    const plain = JSON.parse(JSON.stringify(grid.view)) as AeGridView;
    const { ranges: savedRanges, ...withoutRanges } = saved;
    expect(savedRanges?.length).to.equal(1);
    expect(plain).to.deep.equal(withoutRanges);

    // A fresh grid given the view first, then columns and data, shows the same thing.
    const fresh = await mount({ view: saved, columns: peopleColumns, data, rowId: 'id' });
    await fresh.whenIdle();
    expect(JSON.parse(JSON.stringify(fresh.getView({ ranges: true })))).to.deep.equal(saved);
    expect(headerIds(fresh)).to.deep.equal(headerIds(grid));
    expect(headerIds(fresh)).to.deep.equal(['city', 'id', 'name', 'joined', 'amount']);
    expect(fresh.getRowIds()).to.deep.equal(grid.getRowIds());
    expect(header(fresh, 'joined').getBoundingClientRect().width).to.be.closeTo(146, 0.5);
    expect(header(fresh, 'amount').getAttribute('aria-sort')).to.equal('descending');
    expect(header(fresh, 'name').hasAttribute('data-filtered')).to.equal(true);
    expect(shownRanges(fresh).length).to.equal(1);
    expect(fresh.getCellElement(3, 'joined')?.getAttribute('aria-selected')).to.equal('true');
    expect(fresh.getCellElement(3, 'amount')?.getAttribute('aria-selected')).to.equal('false');
    // Both grids copy and export the same cells.
    grid.focusCell(3, 'name');
    const original = copied(grid);
    fresh.focusCell(3, 'name');
    expect(copied(fresh)).to.equal(original);
    expect(original).to.equal(renderedText(fresh, 3, 4, ['name', 'joined']));
    expect(await (await fresh.exportCsv()).text()).to.equal(await (await grid.exportCsv()).text());

    // The same view in the other order: columns and data first.
    const late = await mount({ columns: peopleColumns, data, rowId: 'id' });
    late.view = saved;
    await late.whenIdle();
    expect(JSON.parse(JSON.stringify(late.getView({ ranges: true })))).to.deep.equal(saved);
    expect(late.getRowIds()).to.deep.equal(grid.getRowIds());

    // A hostile view does not break either part.
    late.view = {
      columnOrder: ['nope', 'id', 'id'],
      hidden: ['name', 'ghost', 7],
      pinned: { left: ['city', 7], right: 'x' },
      ranges: [{ startRow: -5, endRow: 1e9, startColumn: 'name', endColumn: 'ghost' }, null, 7],
      filters: { name: { kind: 'text', op: 'explode', value: 'a' } },
    } as unknown as AeGridView;
    await late.whenIdle();
    expect(headerIds(late)).to.deep.equal(['city', 'id', 'amount', 'joined', 'active']);
    expect(late.ranges).to.deep.equal([]);
    // A filter that cannot be understood is kept as invalid and matches nothing.
    expect(late.filters).to.deep.equal({ name: { kind: 'invalid' } });
    expect(late.rowCount).to.equal(0);
    late.filters = {};
    await late.whenIdle();
    expect(late.rowCount).to.equal(data.length);

    // A view may hide every column. Nothing can be selected, copied or opened then, nothing
    // throws, and resetting the columns brings the grid back.
    late.view = { hidden: peopleColumns.map((column) => column.id) };
    late.ranges = [{ startRow: 0, endRow: 3, startColumn: 'id', endColumn: 'city' }];
    await late.whenIdle();
    expect(headerIds(late)).to.deep.equal([]);
    expect(late.ranges).to.deep.equal([]);
    late.openColumnChooser();
    late.openColumnMenu('id');
    expect(isOpen(late)).to.equal(false);
    expect((await late.copy()).cellCount).to.equal(0);
    expect(await (await late.exportCsv()).text()).to.equal('');
    late.resetColumns();
    await late.whenIdle();
    expect(headerIds(late)).to.deep.equal(peopleColumns.map((column) => column.id));
  });
});

describe("ae-grid integration: the filter UI under the grid's filter rules", () => {
  const invalidKinds = (grid: AeGrid) =>
    Object.values(grid.filters).filter((filter) => filter.kind === 'invalid').length;

  it('never turns half-typed or empty input into a filter that hides every row', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    await grid.whenIdle();
    const events = collect(grid, 'ae-grid-filter');
    grid.focusCell(-1, 'amount');
    press(grid, 'F2');
    const input = filterInput(grid, 'amount');
    // Number syntax that is not complete yet: nothing is applied, the field is marked.
    for (const typed of ['-', '>', '>=', '1e', '1..', '..5', 'ten', '1,5', ' ']) {
      await typeAndEnter(grid, input, typed);
      expect(grid.filters, JSON.stringify(typed)).to.deep.equal({});
      expect(grid.rowCount, JSON.stringify(typed)).to.equal(data.length);
      if (typed.trim()) expect(input.getAttribute('aria-invalid'), typed).to.equal('true');
    }
    expect(events.length).to.equal(0);
    // A complete one applies; emptying the field removes it again.
    await typeAndEnter(grid, input, '>= 20');
    expect(grid.filters).to.deep.equal({ amount: { kind: 'number', op: 'gte', value: 20 } });
    expect(input.hasAttribute('aria-invalid')).to.equal(false);
    await typeAndEnter(grid, input, '');
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(data.length);

    // The panel: an empty value, and a range with one bound missing, apply nothing invalid.
    press(grid, 'Escape');
    grid.openColumnFilter('amount');
    await grid.whenIdle();
    const panel = popup(grid) as HTMLElement;
    const op = panel.querySelectorAll('select')[1];
    const [from, to] = [...panel.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    await typeAndEnter(grid, from, '');
    expect(grid.filters).to.deep.equal({});
    op.value = 'between';
    op.dispatchEvent(new Event('change', { bubbles: true }));
    await typeAndEnter(grid, from, '30');
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(data.length);
    await typeAndEnter(grid, to, '10');
    expect(grid.filters).to.deep.equal({
      amount: { kind: 'number', op: 'between', value: 10, valueTo: 30 },
    });
    await typeAndEnter(grid, to, '');
    expect(invalidKinds(grid)).to.equal(0);
    // Date fields too.
    grid.openColumnFilter('joined');
    await grid.whenIdle();
    const date = (popup(grid) as HTMLElement).querySelector(
      'input[type="date"]',
    ) as HTMLInputElement;
    await typeAndEnter(grid, date, '');
    await typeAndEnter(grid, date, '2024-03-05');
    expect(grid.filters.joined).to.deep.equal({ kind: 'date', op: 'equals', value: '2024-03-05' });
    expect(invalidKinds(grid)).to.equal(0);
  });

  it('shows a filter the grid could not understand, and lets the user replace or clear it', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    grid.filters = {
      amount: { kind: 'number', op: 'equals', value: 'ten' },
      name: { kind: 'text', op: 'explode', value: 'a' },
      active: { kind: 'nonsense' },
    } as unknown as AeGrid['filters'];
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({
      amount: { kind: 'invalid' },
      name: { kind: 'invalid' },
      active: { kind: 'invalid' },
    });
    expect(grid.rowCount).to.equal(0);
    // Each header says so, in the filter mark, the description and the filter row.
    for (const id of ['amount', 'name', 'active']) {
      const cellEl = header(grid, id);
      expect(cellEl.hasAttribute('data-filtered'), id).to.equal(true);
      const description = root(grid).getElementById(
        cellEl.getAttribute('aria-describedby') as string,
      );
      expect(description?.textContent).to.equal('Filtered: not a valid filter, so no rows match');
      const summary = cellEl.querySelector('[part="filter-summary"]') as HTMLElement;
      expect(summary.textContent).to.equal('not a valid filter, so no rows match');
    }
    await expect(grid).to.be.accessible();

    // The summary opens the panel, which starts empty; a real condition replaces the entry.
    (header(grid, 'amount').querySelector('[part="filter-summary"]') as HTMLElement).click();
    await grid.whenIdle();
    const panel = popup(grid) as HTMLElement;
    expect(panel.getAttribute('aria-label')).to.equal('Filter: Amount');
    const from = panel.querySelector('input[type="number"]') as HTMLInputElement;
    expect(from.value).to.equal('');
    await typeAndEnter(grid, from, '20');
    expect(grid.filters.amount).to.deep.equal({ kind: 'number', op: 'equals', value: 20 });
    press(grid, 'Escape');
    // The menu clears one, the panel's Clear button the other.
    await choose(grid, 'name', 'Clear filter');
    grid.openColumnFilter('active');
    await grid.whenIdle();
    [...(popup(grid) as HTMLElement).querySelectorAll('button')]
      .find((el) => el.textContent === 'Clear')
      ?.click();
    await grid.whenIdle();
    grid.closePopups();
    expect(grid.filters).to.deep.equal({ amount: { kind: 'number', op: 'equals', value: 20 } });
    expect(grid.getRowIds()).to.deep.equal(
      data.filter((entry) => entry.amount === 20).map((entry) => entry.id),
    );
    // The filter row is an input again and shows the new filter.
    expect(filterInput(grid, 'amount').value).to.equal('20');
    expect(filterInput(grid, 'name').value).to.equal('');
  });

  it('filters integers beyond 2^53 exactly from the filter row and the filter panel', async () => {
    const base = 9007199254740992n; // 2^53: the next integers cannot be told apart as doubles
    const rowsOf = [0n, 1n, 2n, 3n, 4n, -1n].map((delta, index) => ({
      id: `r${index}`,
      big: String(base + delta),
    }));
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID' },
        { id: 'big', header: 'Big', type: 'number' as const, width: 220 },
      ],
      data: rowsOf,
      rowId: 'id',
      filterRow: true,
    });
    await grid.whenIdle();
    grid.focusCell(-1, 'big');
    press(grid, 'F2');
    const input = filterInput(grid, 'big');
    await typeAndEnter(grid, input, '9007199254740993');
    expect(grid.filters).to.deep.equal({
      big: { kind: 'number', op: 'equals', value: '9007199254740993' },
    });
    expect(grid.getRowIds()).to.deep.equal(['r1']);
    await typeAndEnter(grid, input, '> 9007199254740993');
    expect(grid.getRowIds()).to.deep.equal(['r2', 'r3', 'r4']);
    // A range typed high to low is ordered exactly.
    await typeAndEnter(grid, input, '9007199254740995..9007199254740993');
    expect(grid.filters.big).to.deep.equal({
      kind: 'number',
      op: 'between',
      value: '9007199254740993',
      valueTo: '9007199254740995',
    });
    expect(grid.getRowIds()).to.deep.equal(['r1', 'r2', 'r3']);
    press(grid, 'Escape');

    // The panel shows the digits it was given and keeps them when the condition changes.
    grid.openColumnFilter('big');
    await grid.whenIdle();
    const panel = popup(grid) as HTMLElement;
    const op = panel.querySelectorAll('select')[1];
    const [from, to] = [...panel.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    expect([op.value, from.value, to.value]).to.deep.equal([
      'between',
      '9007199254740993',
      '9007199254740995',
    ]);
    op.value = 'lte';
    op.dispatchEvent(new Event('change', { bubbles: true }));
    await grid.whenIdle();
    expect(grid.filters.big).to.deep.equal({
      kind: 'number',
      op: 'lte',
      value: '9007199254740993',
    });
    expect(grid.getRowIds()).to.deep.equal(['r0', 'r1', 'r5']);
    await typeAndEnter(grid, from, '9007199254740991');
    // A value a double holds exactly is stored as a number.
    expect(grid.filters.big).to.deep.equal({ kind: 'number', op: 'lte', value: 9007199254740991 });
    expect(grid.getRowIds()).to.deep.equal(['r5']);
    grid.closePopups();
    expect(filterInput(grid, 'big').value).to.equal('<= 9007199254740991');
  });
});

describe('ae-grid integration: accessibility with several slices active', () => {
  it('passes the accessibility audit with a range selected, the filter row on, and a popup open', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data,
      rowId: 'id',
      filterRow: true,
      selectionMode: 'multiple',
      checkboxSelection: true,
      view: { pinned: { left: ['id'], right: ['city'] } },
    });
    await grid.whenIdle();
    selectByKeyboard(grid);
    await grid.whenIdle();
    expect(grid.getAttribute('aria-multiselectable')).to.equal('true');
    expect(shownRanges(grid).length).to.equal(1);
    // The filter row takes space from the body; the range is still drawn over its cells.
    const overlay = shownRanges(grid)[0].getBoundingClientRect();
    const anchor = (cell(grid, 1, 3) as HTMLElement).getBoundingClientRect();
    expect(overlay.top).to.be.closeTo(anchor.top, 1.5);
    expect(overlay.left).to.be.closeTo(anchor.left, 1.5);
    await expect(grid).to.be.accessible();

    // With a filter applied from the filter row and its description on the header.
    grid.focusCell(-1, 'name');
    press(grid, 'F2');
    await typeAndEnter(grid, filterInput(grid, 'name'), 'a');
    await expect(grid).to.be.accessible();
    press(grid, 'Escape');

    for (const open of [
      () => grid.openColumnMenu('amount'),
      () => grid.openColumnFilter('amount'),
      () => grid.openColumnChooser(),
    ]) {
      open();
      await grid.whenIdle();
      expect(isOpen(grid)).to.equal(true);
      expect(grid.ranges.length).to.equal(1);
      await expect(grid).to.be.accessible();
      grid.closePopups();
    }
    // Every rendered data cell says whether it is selected; headers and the checkbox column do not.
    const body = [...root(grid).querySelectorAll('[part="body"] [role="gridcell"]')];
    const marked = body.filter((el) => el.hasAttribute('aria-selected'));
    expect(marked.length).to.equal(
      body.filter((el) => el.getAttribute('data-column-id') !== 'ae-grid:select').length,
    );
    expect(marked.filter((el) => el.getAttribute('aria-selected') === 'true').length).to.equal(4);
    expect(root(grid).querySelectorAll('[role="columnheader"][aria-selected]').length).to.equal(0);
  });
});

describe('ae-grid integration: ranges under scaled scrolling', () => {
  for (const count of [1_000_000, 10_000_000]) {
    it(`draws ranges where their cells are and drag-scrolls row by row in ${count.toLocaleString('en')} rows`, async function () {
      this.timeout(120000);
      const grid = await mount(columnar(count, 3));
      const scroller = viewport(grid);
      const firstVisible = () =>
        Number(
          [...rows(grid)]
            .filter(
              (el) =>
                el.getBoundingClientRect().top >=
                (root(grid).querySelector('[part="header"]') as HTMLElement).getBoundingClientRect()
                  .bottom -
                  0.5,
            )[0]
            .getAttribute('aria-rowindex'),
        ) - 2;
      const expectOnCells = (startRow: number, endRow: number) => {
        const shown = shownRanges(grid);
        expect(shown.length).to.equal(1);
        const rect = shown[0].getBoundingClientRect();
        const a = (grid.getCellElement(startRow, 'c0') as HTMLElement).getBoundingClientRect();
        const b = (grid.getCellElement(endRow, 'c1') as HTMLElement).getBoundingClientRect();
        expect(rect.top).to.be.closeTo(a.top, 1.5);
        expect(rect.left).to.be.closeTo(a.left, 1.5);
        expect(rect.bottom).to.be.closeTo(b.bottom, 1.5);
        expect(rect.right).to.be.closeTo(b.right, 1.5);
      };

      // A scroll position assigned from outside is a proportional position.
      const max = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = Math.round(max / 2);
      scroller.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      const middle = firstVisible();
      expect(middle).to.be.greaterThan(count * 0.45);
      expect(middle).to.be.lessThan(count * 0.55);
      grid.ranges = [
        { startRow: middle + 2, endRow: middle + 5, startColumn: 'c0', endColumn: 'c1' },
      ];
      await grid.whenIdle();
      expectOnCells(middle + 2, middle + 5);
      expect(scroller.scrollTop).to.equal(Math.round(max / 2));

      // Dragging below the body scrolls by rows, not by a share of ten million of them.
      const from = grid.getCellElement(middle + 3, 'c0') as HTMLElement;
      const body = (
        root(grid).querySelector('[part="viewport"]') as HTMLElement
      ).getBoundingClientRect();
      const x = center(from)[0];
      pointer('pointerdown', from, ...center(from));
      pointer('pointermove', window, x, center(from)[1] + 40);
      pointer('pointermove', window, x, body.bottom + 30);
      await wait(400);
      pointer('pointermove', window, x, body.bottom + 30);
      pointer('pointerup', window, x, body.bottom + 30);
      await grid.whenIdle();
      const dragged = grid.ranges[0];
      expect(dragged.startRow).to.equal(middle + 3);
      const visibleRows = Math.ceil(scroller.clientHeight / 32);
      expect(dragged.endRow, 'the range reached past what was visible').to.be.greaterThan(
        middle + visibleRows - 3,
      );
      expect(dragged.endRow - dragged.startRow, 'and went on row by row').to.be.lessThan(200);
      const after = firstVisible();
      expect(after).to.be.greaterThan(middle);
      expect(after - middle).to.be.lessThan(200);
      expect(grid.activeCell).to.deep.include({ rowIndex: middle + 3, columnId: 'c0' });

      // The far end: the maximum shows the last row, and a range there sits on its cells.
      scroller.scrollTop = scroller.scrollHeight;
      scroller.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      grid.ranges = [
        { startRow: count - 4, endRow: count - 1, startColumn: 'c0', endColumn: 'c1' },
      ];
      await grid.whenIdle();
      expectOnCells(count - 4, count - 1);
      const last = (grid.getCellElement(count - 1, 'c0') as HTMLElement).getBoundingClientRect();
      expect(last.bottom).to.be.closeTo(scroller.getBoundingClientRect().bottom, 20);
      // Extending from the keyboard near the end moves exactly one row per key.
      grid.focusCell(count - 20, 'c0');
      for (let i = 0; i < 5; i++) press(grid, 'ArrowDown', { shiftKey: true });
      await grid.whenIdle();
      expect(grid.ranges).to.deep.equal([
        { startRow: count - 20, endRow: count - 15, startColumn: 'c0', endColumn: 'c0' },
      ]);
      expect(rows(grid).length).to.be.lessThan(60);
    });
  }
});

describe('ae-grid integration: one million rows', () => {
  const ROWS = 1_000_000;
  const big = columnar(ROWS, 8);
  const c1 = big.data.columns.c1 as Float64Array;

  it('selects, filters, sorts, rearranges columns, copies and exports with a bounded DOM', async function () {
    this.timeout(150000);
    const grid = await mount({ ...big, filterRow: true });
    await grid.whenIdle();
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    const bounded = () => {
      expect(rows(grid).length).to.be.lessThan(60);
      expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.lessThan(600);
      expect(rangeEls(grid).length).to.be.lessThan(3);
    };

    // A range over every row of three columns, from the keyboard.
    grid.focusCell(0, 'c1');
    press(grid, 'ArrowRight', { shiftKey: true });
    press(grid, 'ArrowRight', { shiftKey: true });
    press(grid, 'ArrowDown', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: ROWS - 1, startColumn: 'c1', endColumn: 'c3' },
    ]);
    expect(changes[changes.length - 1].cellCount).to.equal(3 * ROWS);
    bounded();

    // Column changes through the menu and the API while that range exists.
    await choose(grid, 'c5', 'Pin left');
    grid.moveColumn('c7', 2);
    await choose(grid, 'c4', 'Hide column');
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal(['c5', 'c0', 'c1', 'c7', 'c2', 'c3', 'c6']);
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: ROWS - 1, startColumn: 'c1', endColumn: 'c3' },
    ]);
    expect(changes[changes.length - 1].cellCount).to.equal(4 * ROWS);
    expect(shownRanges(grid).length).to.equal(1);
    bounded();

    // A filter typed into the filter row (runs in the Worker), then a sort from the menu.
    grid.focusCell(-1, 'c1');
    press(grid, 'F2');
    await typeAndEnter(grid, filterInput(grid, 'c1'), '>= 50000');
    let passing = 0;
    let firstPassing = -1;
    let lastPassing = -1;
    for (let i = 0; i < ROWS; i++) {
      if (c1[i] >= 50000) {
        passing++;
        if (firstPassing < 0) firstPassing = i;
        lastPassing = i;
      }
    }
    expect(grid.rowCount).to.equal(passing);
    expect(grid.totalRowCount).to.equal(ROWS);
    // The range was cut to the rows that are left.
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: passing - 1, startColumn: 'c1', endColumn: 'c3' },
    ]);
    expect(changes[changes.length - 1]).to.deep.include({ cellCount: 4 * passing, source: 'api' });
    press(grid, 'Escape');
    await choose(grid, 'c0', 'Sort descending');
    expect(grid.getRow(0)?.rowId).to.equal(lastPassing);
    expect(grid.getRow(passing - 1)?.rowId).to.equal(firstPassing);
    bounded();

    // Copy a thousand rows from the far end of the view.
    const top = passing - 1000;
    grid.ranges = [{ startRow: top, endRow: passing - 1, startColumn: 'c5', endColumn: 'c1' }];
    const result = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    expect(result).to.deep.include({ rowCount: 1000, columnCount: 3, cellCount: 3000 });
    const lines = result.text.split('\n');
    expect(lines.length).to.equal(1000);
    const c5 = big.data.columns.c5 as Float64Array;
    const want: string[] = [];
    for (let i = ROWS - 1, seen = 0; i >= 0; i--) {
      if (c1[i] < 50000) continue;
      if (seen++ >= top) want.push(`${c5[i]}\t${i}\t${c1[i]}`);
    }
    expect(lines.join('\n')).to.equal(want.join('\n'));

    // Export that range, and one column of the whole filtered view.
    const part = await (await grid.exportCsv({ scope: 'range', headers: false })).text();
    expect(part).to.equal(want.map((line) => `${line.replace(/\t/g, ',')}\r\n`).join(''));
    const sheet = await grid.exportXlsx({ scope: 'range' });
    expect(sheet.size).to.be.greaterThan(1000);
    const whole = await (await grid.exportCsv({ columns: ['c0'], headers: false })).text();
    expect(whole.length).to.be.greaterThan(passing * 2);
    expect(whole.startsWith(`${lastPassing}\r\n`)).to.equal(true);
    expect(whole.endsWith(`${firstPassing}\r\n`)).to.equal(true);
    let newlines = 0;
    for (let i = whole.indexOf('\n'); i >= 0; i = whole.indexOf('\n', i + 1)) newlines++;
    expect(newlines).to.equal(passing);

    // The grid still scrolls and paints only a window, with the range drawn where it is.
    grid.scrollToRow(passing - 1);
    await grid.whenIdle();
    expect(shownRanges(grid).length).to.equal(1);
    expect(grid.getCellElement(passing - 1, 'c1')?.getAttribute('aria-selected')).to.equal('true');
    bounded();
    await wait(0);
    expect(isOpen(grid)).to.equal(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Grouping with ranges, clipboard, export, column menus and filters.
// ---------------------------------------------------------------------------------------------

const groupedColumns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number' as const,
    width: 110,
    aggregate: 'sum' as const,
  },
  { id: 'joined', header: 'Joined', type: 'date' as const, width: 130 },
  { id: 'active', header: 'Active', type: 'boolean' as const, width: 90 },
  { id: 'city', header: 'City', width: 110 },
  { id: 'rows', header: 'Rows', field: 'id', width: 90, aggregate: 'count' as const },
];

const options = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
const kinds = (grid: AeGrid, count = grid.rowCount) =>
  Array.from({ length: count }, (_, i) => grid.getRowKind(i));
const until = async (test: () => boolean) => {
  for (let i = 0; i < 200 && !test(); i++) await wait(10);
  expect(test()).to.equal(true);
};

/** Reference: the sum of `amount` and the number of rows per city, with plain objects. */
function byCity(list: Person[]) {
  const out = new Map<string, { count: number; sum: number }>();
  for (const person of list) {
    const entry = out.get(person.city) ?? { count: 0, sum: 0 };
    entry.count++;
    entry.sum += person.amount ?? 0;
    out.set(person.city, entry);
  }
  return out;
}

/**
 * Reference: the raw cells of a displayed row for the given columns, from what `getRow` reports.
 * A group row and the total row: the label in the first column without an aggregate, the
 * aggregates in their columns.
 */
function rawCells(grid: AeGrid, rowIndex: number, ids: string[]): string[] {
  const info = grid.getRow(rowIndex);
  if (!info) return ['?'];
  const byId = new Map(groupedColumns.map((column) => [column.id, column]));
  if (info.kind !== 'group' && info.kind !== 'total') {
    const record = info.data as Record<string, unknown>;
    return ids.map((id) => rawText(record[byId.get(id)?.field ?? id]));
  }
  const aggregates = info.kind === 'group' ? info.group.aggregates : info.aggregates;
  const label =
    info.kind === 'group' ? `${info.group.text} (${info.group.count})` : `Total (${info.count})`;
  const labelId = ids.find((id) => !('aggregate' in (byId.get(id) ?? {})));
  return ids.map((id) =>
    id === labelId ? label : id in aggregates ? rawText(aggregates[id]) : '',
  );
}

async function grouped(extra: Record<string, unknown> = {}): Promise<AeGrid> {
  const grid = await mount({
    columns: groupedColumns,
    data,
    rowId: 'id',
    group: [{ column: 'city' }],
    grandTotal: true,
    ...extra,
  });
  return grid;
}

describe('ae-grid integration: ranges, copy and export over group rows', () => {
  it('clears the range when a plain arrow leads from a row to its group row or parent row', async () => {
    // Grouping answers ArrowLeft on the first cell of a row: it is navigation like any other.
    const grid = await grouped();
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const first = groupedColumns[0].id;
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    grid.focusCell(2, first);
    press(grid, 'ArrowDown', { shiftKey: true });
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(grid.ranges.length).to.equal(1);
    expect(press(grid, 'ArrowLeft')).to.equal(false);
    expect(grid.activeCell?.rowIndex).to.equal(0);
    expect(grid.getRowKind(0)).to.equal('group');
    expect(grid.ranges).to.deep.equal([]);
    expect(changes[changes.length - 1].source).to.equal('user');
    expect(changes[changes.length - 1].cellCount).to.equal(0);
    expect(shownRanges(grid).length).to.equal(0);
    // Toggling the group is not navigation: a range set meanwhile stays.
    grid.ranges = [{ startRow: 1, endRow: 2, startColumn: first }];
    const before = changes.length;
    press(grid, 'ArrowRight'); // already open: moves into the group
    expect(grid.ranges).to.deep.equal([]);
    grid.ranges = [{ startRow: 1, endRow: 2, startColumn: first }];
    grid.focusCell(0, first);
    press(grid, 'Enter'); // collapses; the rows under the range change, the key is not navigation
    await grid.whenIdle();
    expect(grid.getRowKind(1)).to.equal('group');
    expect(grid.ranges.length).to.equal(1);
    expect(changes.length).to.be.above(before);

    const tree = await mount({
      columns: [
        { id: 'id', width: 140 },
        { id: 'parent', width: 90 },
      ],
      data: [
        { id: 'a', parent: null },
        { id: 'b', parent: 'a' },
        { id: 'c', parent: 'a' },
      ],
      rowId: 'id',
      tree: { parentField: 'parent' },
    });
    await tree.whenIdle();
    tree.expandAll();
    await tree.whenIdle();
    tree.focusCell(1, 'id');
    press(tree, 'ArrowDown', { shiftKey: true });
    expect(tree.ranges.length).to.equal(1);
    press(tree, 'ArrowLeft');
    expect(tree.activeCell?.rowId).to.equal('a');
    expect(tree.ranges).to.deep.equal([]);
    // Collapsing with the arrow on the parent's tree cell does not move the active cell.
    tree.ranges = [{ startRow: 0, startColumn: 'parent' }];
    press(tree, 'ArrowLeft');
    await tree.whenIdle();
    expect(tree.rowCount).to.equal(1);
    expect(tree.ranges.length).to.equal(1);
  });

  it('extends a range across group rows and the total row from the keyboard and by dragging', async () => {
    const grid = await grouped();
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const first = (grid.getRow(0) as { group: { count: number } }).group.count;
    // Group, its rows, then the other three groups and the total row.
    expect(kinds(grid).join()).to.equal(
      [
        'group',
        ...Array.from({ length: first }, () => 'data'),
        'group',
        'group',
        'group',
        'total',
      ].join(),
    );
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    const last = grid.rowCount - 1;

    // From the last data row of the open group down over three group rows to the total row.
    grid.scrollToRow(last);
    grid.focusCell(first, 'name');
    for (let i = 0; i < 4; i++) press(grid, 'ArrowDown', { shiftKey: true });
    press(grid, 'ArrowRight', { shiftKey: true });
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: first, endRow: last, startColumn: 'name', endColumn: 'amount' },
    ]);
    // A range is a rectangle of rows and columns: group and total rows in it count as rows.
    expect(changes[changes.length - 1].cellCount).to.equal(5 * 2);
    expect(focused(grid)).to.deep.equal([first + 2, 2]);
    // One rectangle from the top of the first row to the bottom of the total row. It is drawn
    // in two parts that meet: the total row is shown in its band below the scrolling rows.
    const parts = shownRanges(grid).map((el) => el.getBoundingClientRect());
    expect(parts.length).to.equal(2);
    parts.sort((a, b) => a.top - b.top);
    expect(Math.abs(parts[0].bottom - parts[1].top)).to.be.below(2);
    expect(Math.abs(parts[0].left - parts[1].left)).to.be.below(2);
    expect(Math.abs(parts[0].right - parts[1].right)).to.be.below(2);
    const box = {
      top: parts[0].top,
      bottom: parts[1].bottom,
      left: parts[0].left,
      right: parts[0].right,
    };
    const top = (row(grid, first) as Element).getBoundingClientRect();
    const bottom = (row(grid, last) as Element).getBoundingClientRect();
    const left = (cell(grid, first, 2) as Element).getBoundingClientRect();
    const right = (cell(grid, first, 3) as Element).getBoundingClientRect();
    expect(Math.abs(box.top - top.top)).to.be.below(2);
    expect(Math.abs(box.bottom - bottom.bottom)).to.be.below(2);
    expect(Math.abs(box.left - left.left)).to.be.below(2);
    expect(Math.abs(box.right - right.right)).to.be.below(2);
    // Only data cells are marked selected: a group row has no cells of its own.
    expect(cell(grid, first, 2)?.getAttribute('aria-selected')).to.equal('true');
    for (const index of [first + 1, last]) {
      const full = (row(grid, index) as Element).querySelector('[role="gridcell"]') as Element;
      expect(full.hasAttribute('aria-selected')).to.equal(false);
    }
    // Ctrl+C copies the data rows of the range; the group rows and the total row are left out.
    expect(copied(grid)).to.equal(renderedText(grid, first, first, ['name', 'amount']));

    // Ctrl+A: every displayed row, the total row included.
    press(grid, 'a', { ctrlKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: last, startColumn: 'id', endColumn: 'rows' },
    ]);
    const all = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    expect(all.rowCount).to.equal(first);
    expect(all.text).to.equal(
      Array.from({ length: first }, (_, i) =>
        rawCells(
          grid,
          i + 1,
          groupedColumns.map((column) => column.id),
        ).join('\t'),
      ).join('\n'),
    );
    press(grid, 'Escape');
    expect(grid.ranges).to.deep.equal([]);

    // Dragging from a data cell over a group row to the row below it.
    grid.scrollToRow(0);
    await grid.whenIdle();
    grid.setRowExpanded(first + 1, true);
    await grid.whenIdle();
    expect(grid.getRowKind(first + 2)).to.equal('data');
    grid.scrollToRow(first + 2);
    await grid.whenIdle();
    pointer('pointerdown', cell(grid, first, 2) as Element, ...center(cell(grid, first, 2)));
    pointer('pointermove', window, ...center(cell(grid, first + 2, 4)));
    pointer('pointerup', window, ...center(cell(grid, first + 2, 4)));
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: first, endRow: first + 2, startColumn: 'name', endColumn: 'joined' },
    ]);
    expect(shownRanges(grid).length).to.equal(1);
    expect(copied(grid)).to.equal(
      [
        renderedText(grid, first, first, ['name', 'amount', 'joined']),
        renderedText(grid, first + 2, first + 2, ['name', 'amount', 'joined']),
      ].join('\n'),
    );
  });

  it('gives a group row its own keys first, and Shift+arrows to the range', async () => {
    const grid = await grouped({ selectionMode: 'multiple' });
    const expands = collect<{ expanded: boolean; source: string }>(grid, 'ae-grid-expand');
    grid.focusCell(1, 'name');
    press(grid, 'ArrowDown', { shiftKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'name' },
    ]);
    // Enter, Space and the arrows on a group row open and close it; no row gets selected.
    for (const [key, expanded] of [
      ['Enter', true],
      [' ', false],
      ['ArrowRight', true],
      ['ArrowLeft', false],
    ] as const) {
      expect(press(grid, key)).to.equal(false);
      await grid.whenIdle();
      expect(expands[expands.length - 1]).to.deep.include({ expanded, source: 'user' });
      expect(grid.getRow(1)).to.deep.include({ kind: 'group' });
      expect(focused(grid)).to.deep.equal([3, 1]);
    }
    expect(expands.length).to.equal(4);
    expect(grid.selectedRowIds).to.deep.equal([]);
    // A plain arrow that opened or closed the group is not navigation: the range is still there.
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'name' },
    ]);
    // Shift+ArrowRight is the range's also on a group row.
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(grid.ranges).to.deep.equal([
      { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'amount' },
    ]);
    expect(expands.length).to.equal(4);
    // Escape clears the range and leaves the groups alone.
    press(grid, 'Escape');
    expect(grid.ranges).to.deep.equal([]);
    expect(expands.length).to.equal(4);
  });

  it('copies and exports group rows on request, the same way in every format', async () => {
    const grid = await grouped({ filters: { amount: { kind: 'number', op: 'gte', value: 0 } } });
    const passing = data.filter((person) => person.amount !== null && person.amount >= 0);
    const reference = byCity(passing);
    const ids = ['name', 'amount', 'city', 'rows'];
    const labels = ['Name', 'Amount', 'City', 'Rows'];

    // All groups closed: the default export still holds every filtered data row, in the order
    // the grid shows them in when all groups are open.
    expect(grid.rowCount).to.equal(reference.size + 1);
    expect(grid.filteredRowCount).to.equal(passing.length);
    const closed = await (await grid.exportCsv({ columns: ids })).text();
    grid.expandAll();
    await grid.whenIdle();
    const dataRows: number[] = [];
    for (let i = 0; i < grid.rowCount; i++) if (grid.getRowKind(i) === 'data') dataRows.push(i);
    expect(dataRows.length).to.equal(passing.length);
    const lines = (indices: number[]) =>
      indices.map((i) => `${rawCells(grid, i, ids).map(field).join(',')}\r\n`).join('');
    const head = `${labels.join(',')}\r\n`;
    expect(closed).to.equal(head + lines(dataRows));
    expect(await (await grid.exportCsv({ columns: ids })).text()).to.equal(closed);
    const sheet = await sheetRows(await grid.exportXlsx({ columns: ids, compress: false }));
    expect(sheet.length).to.equal(passing.length + 1);

    // With group rows: the rows as displayed. Two groups closed, so their rows are not in it.
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    grid.setRowExpanded(grid.rowCount - 2, false);
    await grid.whenIdle();
    const displayed = Array.from({ length: grid.rowCount }, (_, i) => i);
    const withGroups = await (await grid.exportCsv({ columns: ids, groupRows: true })).text();
    expect(withGroups).to.equal(head + lines(displayed));
    // Independent of `getRow`: the group lines hold the key, the count and the sums.
    const groupLines = withGroups.split('\r\n').filter((line) => / \(\d+\),/.test(line));
    expect(groupLines).to.deep.equal([
      ...[...reference.keys()].sort().map((city) => {
        const entry = reference.get(city) as { count: number; sum: number };
        return `${city} (${entry.count}),${entry.sum},,${entry.count}`;
      }),
      `Total (${passing.length}),${passing.reduce((sum, p) => sum + (p.amount ?? 0), 0)},,${passing.length}`,
    ]);
    const sheetWithGroups = await sheetRows(
      await grid.exportXlsx({ columns: ids, groupRows: true, compress: false }),
    );
    expect(sheetWithGroups.length).to.equal(grid.rowCount + 1);
    expect(sheetWithGroups[1].slice(0, 2)).to.deep.equal(groupLines[0].split(',').slice(0, 2));

    // A range over group rows: copy and both exports write the same rows.
    grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'name', endColumn: 'amount' }];
    const plain = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    const rangeData = [0, 1, 2, 3].filter((i) => grid.getRowKind(i) === 'data');
    expect(plain.rowCount).to.equal(rangeData.length);
    expect(plain.text).to.equal(
      rangeData.map((i) => rawCells(grid, i, ['name', 'amount']).join('\t')).join('\n'),
    );
    const rich = (await grid.copy({ values: 'raw', groupRows: true })) as AeGridCopyResult;
    expect(rich).to.deep.include({ rowCount: 4, columnCount: 2, cellCount: 8 });
    expect(rich.text).to.equal(
      [0, 1, 2, 3].map((i) => rawCells(grid, i, ['name', 'amount']).join('\t')).join('\n'),
    );
    const rangeCsv = await (
      await grid.exportCsv({ scope: 'range', groupRows: true, headers: false })
    ).text();
    expect(rangeCsv).to.equal(lines([0, 1, 2, 3]).replace(/,[^,\r]*,[^,\r]*\r\n/g, '\r\n'));
    // Ctrl+C follows `clipboardOptions`.
    grid.clipboardOptions = { values: 'raw', groupRows: true };
    grid.focusCell(1, 'name');
    expect(copied(grid)).to.equal(rich.text);
    // Formatted text: a count is a count, not a value of its column.
    grid.ranges = [{ startRow: 0, endRow: 0, startColumn: 'id', endColumn: 'rows' }];
    const shown = (await grid.copy({ groupRows: true })) as AeGridCopyResult;
    const info = grid.getRow(0) as { group: { text: string; count: number } };
    const amountText = (row(grid, 0) as Element).querySelector(
      '[part="group-value"][data-column-id="amount"]',
    ) as HTMLElement;
    expect(shown.text.split('\t')).to.deep.equal([
      `${info.group.text} (${info.group.count})`,
      '',
      (amountText.lastChild as Text).data,
      '',
      '',
      '',
      String(info.group.count),
    ]);
  });

  it('keeps ranges as positions when groups open and close and when the grouping changes', async () => {
    const grid = await grouped();
    grid.expandAll();
    await grid.whenIdle();
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    const whole = grid.rowCount;
    grid.ranges = [{ startRow: 2, endRow: whole - 1, startColumn: 'name', endColumn: 'city' }];
    await grid.whenIdle();
    expect(changes.length).to.equal(1);

    // Closing a group moves other rows under the range; the rectangle is cut to the view.
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    const shorter = grid.rowCount;
    expect(shorter).to.be.below(whole);
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: shorter - 1, startColumn: 'name', endColumn: 'city' },
    ]);
    expect(changes.length).to.equal(2);
    expect(changes[1]).to.deep.include({ cellCount: (shorter - 2) * 5, source: 'api' });
    // One range; it reaches the total row, whose part of the rectangle is drawn in its band.
    expect(shownRanges(grid).length).to.equal(2);
    expect(shownRanges(grid).filter((el) => el.closest('[part="body"]')).length).to.equal(1);

    grid.collapseAll();
    await grid.whenIdle();
    // Four groups and the total row are left.
    expect(grid.ranges).to.deep.equal([
      { startRow: 2, endRow: 4, startColumn: 'name', endColumn: 'city' },
    ]);
    expect(((await grid.copy()) as AeGridCopyResult).text).to.equal('');

    // Another grouping, no grouping, tree-less flat rows: the range stays a rectangle of positions.
    grid.group = [{ column: 'active' }, { column: 'city' }];
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      {
        startRow: 2,
        endRow: Math.min(4, grid.rowCount - 1),
        startColumn: 'name',
        endColumn: 'city',
      },
    ]);
    grid.group = [];
    grid.grandTotal = false;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(data.length);
    expect(grid.getAttribute('role')).to.equal('grid');
    const range = grid.ranges[0];
    expect(((await grid.copy()) as AeGridCopyResult).text).to.equal(
      renderedText(grid, range.startRow, range.endRow, [
        'name',
        'amount',
        'joined',
        'active',
        'city',
      ]),
    );
    // A range whose rows are all gone is dropped, with the event.
    grid.ranges = [{ startRow: 200, endRow: 210, startColumn: 'name', endColumn: 'city' }];
    await grid.whenIdle();
    grid.group = [{ column: 'city' }];
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    expect(grid.ranges).to.deep.equal([]);
    expect(changes[changes.length - 1]).to.deep.include({ cellCount: 0, source: 'api' });
    expect(shownRanges(grid).length).to.equal(0);
  });
});

describe('ae-grid integration: grouping with column menus and filters', () => {
  it('groups and ungroups from the header menu', async () => {
    const grid = await mount({ columns: groupedColumns, data, rowId: 'id' });
    const groups = collect<{ group: unknown[]; source: string }>(grid, 'ae-grid-group');
    const views = collect<{ reason: string; source: string }>(grid, 'ae-grid-view-change');
    await choose(grid, 'city', 'Group by this column');
    expect(grid.group.map((item) => item.column)).to.deep.equal(['city']);
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect(grid.rowCount).to.equal(4);
    expect(groups.length).to.equal(1);
    expect(groups[0].source).to.equal('user');
    expect(views.filter((view) => view.reason === 'group')).to.deep.equal([
      { ...views[0], reason: 'group', source: 'user' },
    ]);
    expect(live()).to.contain('Grouped by City');
    // Focus is back on the header the menu belongs to.
    expect(focused(grid)).to.deep.equal([1, 6]);

    // A second level from another column's menu, then the first one removed.
    await choose(grid, 'active', 'Group by this column');
    expect(grid.group.map((item) => item.column)).to.deep.equal(['city', 'active']);
    grid.focusCell(-1, 'city');
    press(grid, 'ArrowDown', { altKey: true });
    await grid.whenIdle();
    expect(menuItem(grid, 'Group by this column')).to.equal(undefined);
    menuItem(grid, 'Ungroup').click();
    await grid.whenIdle();
    expect(grid.group.map((item) => item.column)).to.deep.equal(['active']);
    expect(groups[groups.length - 1].source).to.equal('user');
    await choose(grid, 'active', 'Ungroup');
    expect(grid.group).to.deep.equal([]);
    expect(grid.getAttribute('role')).to.equal('grid');
    expect(grid.rowCount).to.equal(data.length);

    // Tree data has its own hierarchy: no grouping in the menu.
    grid.tree = { parentField: 'missing' };
    await grid.whenIdle();
    grid.openColumnMenu('city');
    await grid.whenIdle();
    expect(isOpen(grid)).to.equal(true);
    expect(menuItem(grid, 'Group by this column')).to.equal(undefined);
    expect(menuItem(grid, 'Ungroup')).to.equal(undefined);
  });

  it('filters grouped rows from the filter panel and the filter row', async () => {
    const grid = await grouped({ filterRow: true });
    const reference = byCity(data);
    // The list of values counts data rows, not group rows.
    grid.openColumnFilter('city');
    const mode = (popup(grid) as HTMLElement).querySelector('select') as HTMLSelectElement;
    mode.value = 'values';
    mode.dispatchEvent(new Event('input', { bubbles: true }));
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => options(grid).length > 0);
    expect(
      options(grid).map((el) => [el.children[1].textContent, el.children[2].textContent]),
    ).to.deep.equal(
      [...reference.keys()].sort().map((city) => [city, String(reference.get(city)?.count)]),
    );
    (options(grid).find((el) => el.children[1].textContent === 'Lima') as HTMLElement).click();
    await grid.whenIdle();
    grid.closePopups();
    expect(grid.filters.city).to.deep.equal({ kind: 'set', values: ['Kyiv', 'Oslo', 'Pune'] });
    // Three groups and the total row are left; the total follows the filter.
    expect(grid.rowCount).to.equal(4);
    expect(kinds(grid).join()).to.equal('group,group,group,total');
    const kept = data.filter((person) => person.city !== 'Lima');
    expect(grid.filteredRowCount).to.equal(kept.length);
    expect(grid.getRow(3)).to.deep.include({ kind: 'total', count: kept.length });

    // A condition typed into the filter row narrows every group.
    await typeAndEnter(grid, filterInput(grid, 'amount'), '>= 20');
    const narrowed = byCity(kept.filter((person) => person.amount !== null && person.amount >= 20));
    for (let i = 0; i < 3; i++) {
      const info = grid.getRow(i) as {
        group: { key: string; count: number; aggregates: Record<string, number> };
      };
      expect(info.group.count).to.equal(narrowed.get(info.group.key)?.count);
      expect(info.group.aggregates.amount).to.equal(narrowed.get(info.group.key)?.sum);
    }
    // Keys typed into a filter input are the input's, also with the grid in treegrid mode.
    const input = filterInput(grid, 'name');
    input.focus();
    const before = snapshot(grid);
    for (const key of ['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'a']) {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      input.dispatchEvent(event);
      if (key !== 'Enter') expect(event.defaultPrevented, key).to.equal(false);
    }
    await grid.whenIdle();
    expect(snapshot(grid)).to.equal(before);

    // A filter that leaves nothing: no groups, the total row says zero.
    await typeAndEnter(grid, filterInput(grid, 'amount'), '> 1000000');
    expect(grid.filteredRowCount).to.equal(0);
    expect(kinds(grid).join()).to.equal('total');
    expect(grid.getRow(0)).to.deep.include({ kind: 'total', count: 0 });
  });

  it('keeps aggregates under their columns when columns move, hide and pin', async () => {
    const grid = await grouped();
    const valueOf = (rowIndex: number, id: string) =>
      (row(grid, rowIndex) as Element).querySelector<HTMLElement>(
        `[part="group-value"][data-column-id="${id}"]`,
      );
    const aligned = (rowIndex: number, id: string) => {
      const value = (valueOf(rowIndex, id) as Element).getBoundingClientRect();
      const head = header(grid, id).getBoundingClientRect();
      expect(Math.abs(value.left - head.left), `${id} left`).to.be.below(1.5);
      expect(Math.abs(value.right - head.right), `${id} right`).to.be.below(1.5);
    };
    const total = grid.rowCount - 1;
    for (const index of [0, total]) {
      aligned(index, 'amount');
      aligned(index, 'rows');
    }
    grid.moveColumn('amount', 5);
    await grid.whenIdle();
    expect(headerIds(grid)).to.deep.equal([
      'id',
      'name',
      'joined',
      'active',
      'city',
      'amount',
      'rows',
    ]);
    aligned(0, 'amount');
    grid.setColumnVisible('rows', false);
    await grid.whenIdle();
    expect(valueOf(0, 'rows')).to.equal(null);
    aligned(total, 'amount');
    grid.setColumnVisible('rows', true);

    // Pinned to either side, the aggregates stay under their headers while the rest scrolls.
    grid.setColumnPin('amount', 'left');
    grid.setColumnPin('rows', 'right');
    grid.setColumnWidth('name', 400);
    await grid.whenIdle();
    for (const left of [0, 150, 1000]) {
      viewport(grid).scrollLeft = left;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      for (const index of [0, total]) {
        aligned(index, 'amount');
        aligned(index, 'rows');
      }
    }
    expect(viewport(grid).scrollLeft).to.be.greaterThan(100);
    // Right to left as well.
    grid.dir = 'rtl';
    await grid.whenIdle();
    viewport(grid).scrollLeft = -120;
    viewport(grid).dispatchEvent(new Event('scroll'));
    await grid.whenIdle();
    aligned(0, 'amount');
    aligned(total, 'rows');
    // Copy and export follow the same column order.
    grid.dir = 'ltr';
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const csv = await (await grid.exportCsv({ groupRows: true })).text();
    const ids = headerIds(grid);
    expect(ids[0]).to.equal('amount');
    expect(ids[ids.length - 1]).to.equal('rows');
    expect(csv.split('\r\n').slice(1, 4)).to.deep.equal(
      [0, 1, 2].map((i) => rawCells(grid, i, ids).map(field).join(',')),
    );
  });

  it('round-trips a view with groups, expansion, the total row and everything else', async () => {
    const grid = await grouped({ selectionMode: 'multiple' });
    await choose(grid, 'name', 'Sort descending');
    await choose(grid, 'joined', 'Hide column');
    await choose(grid, 'amount', 'Pin left');
    grid.moveColumn('city', 1);
    grid.setColumnWidth('name', 201);
    grid.filters = { amount: { kind: 'number', op: 'gt', value: 5 } };
    grid.group = [{ column: 'city' }, { column: 'active' }];
    await grid.whenIdle();
    grid.setGroupExpanded(['Oslo'], true);
    grid.setGroupExpanded(['Oslo', true], true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 1, endRow: 3, startColumn: 'city', endColumn: 'name' }];
    await grid.whenIdle();

    const saved = JSON.parse(JSON.stringify(grid.getView({ ranges: true }))) as AeGridView;
    expect(saved.group).to.deep.equal(grid.group);
    expect(saved.grandTotal).to.equal(true);
    expect(saved.expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [['Oslo'], ['Oslo', true]],
    });
    expect(JSON.stringify(grid.view)).to.not.contain('"ranges"');

    const fresh = await mount({ columns: groupedColumns, data, rowId: 'id', view: saved });
    expect(fresh.getView({ ranges: true })).to.deep.equal(saved);
    expect(fresh.rowCount).to.equal(grid.rowCount);
    expect(kinds(fresh).join()).to.equal(kinds(grid).join());
    expect(headerIds(fresh)).to.deep.equal(headerIds(grid));
    expect(fresh.getAttribute('role')).to.equal('treegrid');
    for (let i = 0; i < grid.rowCount; i++) {
      expect(JSON.stringify(fresh.getRow(i))).to.equal(JSON.stringify(grid.getRow(i)));
    }
    expect(shownRanges(fresh).length).to.equal(1);
    // The same view with the columns assigned afterwards.
    const late = await mount({ view: saved });
    Object.assign(late, { columns: groupedColumns, data, rowId: 'id' });
    await late.whenIdle();
    expect(late.getView({ ranges: true })).to.deep.equal(saved);
    expect(kinds(late).join()).to.equal(kinds(grid).join());
  });

  it('is accessible in treegrid mode with a range, the filter row and a popup', async () => {
    const grid = await grouped({
      filterRow: true,
      selectionMode: 'multiple',
      checkboxSelection: true,
    });
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'name', endColumn: 'amount' }];
    await grid.whenIdle();
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect(cell(grid, 1, 3)?.getAttribute('aria-selected')).to.equal('true');
    await expect(grid).to.be.accessible();
    for (const open of [
      () => grid.openColumnMenu('city'),
      () => grid.openColumnFilter('amount'),
      () => grid.openColumnChooser(),
    ]) {
      open();
      await grid.whenIdle();
      expect(isOpen(grid)).to.equal(true);
      await expect(grid).to.be.accessible();
    }
    grid.closePopups();
    // Focus on a group row with a range around it.
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid integration: one million grouped rows', () => {
  const n = 1_000_000;
  const id = new Float64Array(n);
  const low = new Uint8Array(n);
  const high = new Uint32Array(n);
  const value = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    id[i] = i;
    low[i] = h % 7;
    high[i] = h % 250_000;
    // Quarter steps: every partial sum is exact in a double.
    value[i] = ((h >>> 8) % 4001) / 4 - 500;
  }
  const columns = [
    { id: 'id', type: 'number' as const, width: 100 },
    { id: 'low', type: 'number' as const, width: 100 },
    { id: 'high', type: 'number' as const, width: 100 },
    { id: 'value', type: 'number' as const, width: 140, aggregate: 'sum' as const },
  ];

  it('selects, copies and exports with a low-cardinality and a high-cardinality grouping', async function () {
    this.timeout(180_000);
    const grid = await mount({
      columns,
      data: { columns: { id, low, high, value }, rowCount: n },
      group: [{ column: 'low' }],
      grandTotal: true,
    });
    const bounded = () => {
      expect(rows(grid).length).to.be.below(60);
      expect(root(grid).querySelectorAll('*').length).to.be.below(1500);
    };
    const count = new Uint32Array(7);
    const sum = new Float64Array(7);
    for (let i = 0; i < n; i++) {
      count[low[i]]++;
      sum[low[i]] += value[i];
    }
    expect(grid.rowCount).to.equal(8);
    expect(grid.filteredRowCount).to.equal(n);
    bounded();

    // Seven groups: open one, select across it into the next group row, copy with group rows.
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(8 + count[0]);
    grid.focusCell(count[0] - 1, 'id');
    await grid.whenIdle();
    for (let i = 0; i < 3; i++) press(grid, 'ArrowDown', { shiftKey: true });
    press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: count[0] - 1, endRow: count[0] + 2, startColumn: 'id', endColumn: 'value' },
    ]);
    expect(shownRanges(grid).length).to.equal(1);
    const some = (await grid.copy({ values: 'raw', groupRows: true })) as AeGridCopyResult;
    const lines = some.text.split('\n');
    expect(lines.length).to.equal(4);
    expect(lines[2]).to.equal(`1 (${count[1]})\t\t\t${sum[1]}`);
    expect(lines[3]).to.equal(`2 (${count[2]})\t\t\t${sum[2]}`);
    bounded();

    // Ctrl+A, then an export of the selection with its group rows: every displayed row.
    press(grid, 'a', { ctrlKey: true });
    expect(grid.ranges[0]).to.deep.include({ startRow: 0, endRow: grid.rowCount - 1 });
    const selection = await (
      await grid.exportCsv({ scope: 'range', groupRows: true, headers: false, columns: ['id'] })
    ).text();
    let newlines = 0;
    for (let i = selection.indexOf('\n'); i >= 0; i = selection.indexOf('\n', i + 1)) newlines++;
    expect(newlines).to.equal(grid.rowCount);
    expect(selection.startsWith(`0 (${count[0]}),,,${sum[0]}\r\n`)).to.equal(true);
    expect(selection.endsWith(`Total (${n}),,,${sum.reduce((a, b) => a + b, 0)}\r\n`)).to.equal(
      true,
    );
    press(grid, 'Escape');

    // The whole view: all million data rows, whatever is open.
    grid.collapseAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(8);
    const whole = await (await grid.exportCsv({ columns: ['low'], headers: false })).text();
    expect(whole.length).to.equal(n * 3);
    expect(whole.startsWith('0\r\n')).to.equal(true);
    expect(whole.endsWith('6\r\n')).to.equal(true);
    bounded();

    // 250,000 groups, all open: 1,250,001 rows. A range far down, across group rows.
    grid.group = [{ column: 'high' }];
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(250_001);
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(n + 250_001);
    bounded();
    const top = 1_000_000;
    grid.ranges = [{ startRow: top, endRow: top + 999, startColumn: 'high', endColumn: 'value' }];
    grid.scrollToRow(top + 5);
    await grid.whenIdle();
    expect(shownRanges(grid).length).to.equal(1);
    bounded();
    const far = (await grid.copy({ values: 'raw', groupRows: true })) as AeGridCopyResult;
    expect(far.rowCount).to.equal(1000);
    const want: string[] = [];
    for (let i = top; i < top + 1000; i++) {
      const info = grid.getRow(i);
      if (info?.kind === 'group') {
        want.push(`${info.group.text} (${info.group.count})\t${info.group.aggregates.value}`);
      } else {
        const record = info?.data as { high: number; value: number };
        want.push(`${record.high}\t${record.value}`);
      }
    }
    expect(far.text).to.equal(want.join('\n'));
    expect(want.some((line) => line.includes('('))).to.equal(true);
    const dataOnly = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    expect(dataOnly.text).to.equal(want.filter((line) => !line.includes('(')).join('\n'));

    // Closing everything under the range cuts it to the view, with the event.
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    grid.collapseAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(250_001);
    expect(grid.ranges).to.deep.equal([]);
    expect(changes.length).to.equal(1);
    bounded();
  });
});

// ---------------------------------------------------------------------------------------------
// Cell editing with ranges, clipboard, export, grouping, column menus and filters.
// ---------------------------------------------------------------------------------------------

interface Order {
  id: string;
  item: string;
  qty: number | null;
  city: string;
  day: string | null;
  paid: boolean;
  locked: boolean;
  note: string;
}

const ORDER_CITIES = ['Lima', 'Oslo', 'Pune'];

function orders(count: number): Order[] {
  const out: Order[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `o${i}`,
      item: `Item ${i}`,
      qty: (i * 7) % 40,
      city: ORDER_CITIES[i % 3],
      day: `2024-05-${String((i % 28) + 1).padStart(2, '0')}`,
      paid: i % 2 === 0,
      locked: i % 10 === 9,
      note: `note ${i}`,
    });
  }
  return out;
}

const orderColumns = [
  { id: 'id', header: 'ID', width: 70 },
  {
    id: 'item',
    header: 'Item',
    width: 130,
    editable: true,
    editor: { required: true, maxLength: 20 },
  },
  {
    id: 'qty',
    header: 'Qty',
    type: 'number' as const,
    width: 90,
    editable: true,
    editor: { min: 0, max: 1000 },
    aggregate: 'sum' as const,
  },
  {
    id: 'city',
    header: 'City',
    width: 110,
    editable: true,
    editor: {
      kind: 'select' as const,
      required: true,
      options: ORDER_CITIES.map((value) => ({ value })),
    },
  },
  { id: 'day', header: 'Day', type: 'date' as const, width: 130, editable: true },
  { id: 'paid', header: 'Paid', type: 'boolean' as const, width: 80, editable: true },
  { id: 'note', header: 'Note', width: 110 },
];

const editorEl = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="editor"]');
const editing = (grid: AeGrid) => editorEl(grid) !== null;
const editorInput = (grid: AeGrid) =>
  root(grid).querySelector('[part="editor"] [part="editor-input"]') as HTMLInputElement;

/** Replace the text of the open editor the way typing does. */
function typeInEditor(grid: AeGrid, text: string): void {
  const el = editorInput(grid);
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

interface CellEdit {
  rowId: string | number;
  columnId: string;
  oldValue: unknown;
  newValue: unknown;
  source: string;
}

async function mountOrders(count = 60, props: Record<string, unknown> = {}) {
  const list = orders(count);
  const grid = await mount(
    { columns: orderColumns, data: list, rowId: 'id', readOnlyField: 'locked', ...props },
    { width: 900, height: 400 },
  );
  return { grid, list };
}

/** Reference: rows and the sum of `qty` per city. */
function orderTotals(list: Order[]) {
  const out = new Map<string, { count: number; sum: number }>();
  for (const order of list) {
    const entry = out.get(order.city) ?? { count: 0, sum: 0 };
    entry.count++;
    entry.sum += order.qty ?? 0;
    out.set(order.city, entry);
  }
  return out;
}

/** What the grid reports for its groups and its total row. */
function shownTotals(grid: AeGrid) {
  const out = new Map<string, { count: number; sum: number }>();
  let total: { count: number; sum: number } | null = null;
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (info?.kind === 'group') {
      out.set(String(info.group.key), {
        count: info.group.count,
        sum: info.group.aggregates.qty as number,
      });
    } else if (info?.kind === 'total') {
      total = { count: info.count, sum: info.aggregates.qty as number };
    }
  }
  return { groups: out, total };
}

describe('ae-grid integration: who gets a key when cells can be edited', () => {
  it('leaves group rows to grouping, starts edits on data cells, and never on headers', async () => {
    const { grid } = await mountOrders(60, {
      editMode: 'apply',
      group: [{ column: 'city' }],
      grandTotal: true,
      filterRow: true,
    });
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const expands = collect<{ expanded: boolean }>(grid, 'ae-grid-expand');
    const edits = collect<CellEdit>(grid, 'ae-grid-cell-edit');
    const total = grid.rowCount - 1;

    // A group row: Enter and Space toggle it, the arrows open and close it. No editor, ever.
    grid.focusCell(0, 'item');
    for (const [key, expanded] of [
      ['Enter', false],
      [' ', true],
      ['ArrowLeft', false],
      ['ArrowRight', true],
    ] as const) {
      expect(press(grid, key), key).to.equal(false);
      await grid.whenIdle();
      expect(expands[expands.length - 1].expanded, key).to.equal(expanded);
      expect(editing(grid), key).to.equal(false);
    }
    for (const key of ['F2', 'x', '5', 'Backspace']) {
      press(grid, key);
      expect(editing(grid), key).to.equal(false);
    }
    press(grid, 'Delete');
    expect(edits.length).to.equal(0);
    expect(expands.length).to.equal(4);
    expect(grid.getRowKind(0)).to.equal('group');

    // The total row has nothing to edit either.
    grid.focusCell(total, 'qty');
    for (const key of ['Enter', 'F2', 'x']) {
      press(grid, key);
      expect(editing(grid), key).to.equal(false);
    }

    // A data cell: Enter, F2 and a printable key open the editor before ranges sees the key.
    grid.focusCell(1, 'item');
    for (const [key, value] of [
      ['Enter', 'Item 0'],
      ['F2', 'Item 0'],
      ['Q', 'Q'],
    ] as const) {
      expect(press(grid, key), key).to.equal(false);
      expect(editing(grid), key).to.equal(true);
      expect(editorInput(grid).value, key).to.equal(value);
      expect(
        (editorEl(grid) as HTMLElement).parentElement?.getAttribute('data-column-id'),
      ).to.equal('item');
      editorInput(grid).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      expect(editing(grid), key).to.equal(false);
    }
    expect(grid.ranges).to.deep.equal([]);
    expect(expands.length).to.equal(4);

    // A header cell: its keys are the header's and the column menu's.
    const sorts = collect<unknown>(grid, 'ae-grid-sort');
    grid.focusCell(-1, 'item');
    press(grid, 'x');
    press(grid, 'Backspace');
    press(grid, 'Delete');
    expect(editing(grid)).to.equal(false);
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(sorts.length).to.equal(1);
    press(grid, 'ArrowDown', { altKey: true });
    await grid.whenIdle();
    expect(isOpen(grid)).to.equal(true);
    // Letters typed in the menu move among its items.
    press(grid, 'h');
    expect(root(grid).activeElement?.textContent).to.equal('Hide column');
    expect(editing(grid)).to.equal(false);
    press(grid, 'Escape');
    expect(isOpen(grid)).to.equal(false);
    // F2 on a header goes to its filter input, which is not a cell editor.
    press(grid, 'F2');
    const input = filterInput(grid, 'item');
    expect(root(grid).activeElement === input).to.equal(true);
    for (const key of ['Enter', 'F2', 'x', 'Delete', 'Backspace']) {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
      );
      expect(editing(grid), key).to.equal(false);
    }
    await typeAndEnter(grid, input, 'Item 1');
    expect(grid.filters.item).to.deep.include({ kind: 'text' });
    expect(edits.length).to.equal(0);
  });

  it('gives every key and clipboard event to an open editor', async () => {
    const { grid, list } = await mountOrders(60, {
      editMode: 'apply',
      selectionMode: 'multiple',
      group: [{ column: 'city' }],
    });
    grid.expandAll();
    await grid.whenIdle();
    grid.focusCell(2, 'item');
    press(grid, 'ArrowDown', { shiftKey: true });
    press(grid, 'ArrowRight', { shiftKey: true });
    const range = [{ startRow: 2, endRow: 3, startColumn: 'item', endColumn: 'qty' }];
    expect(grid.ranges).to.deep.equal(range);
    const events: string[] = [];
    for (const name of [
      'ae-grid-range-change',
      'ae-grid-copy',
      'ae-grid-paste',
      'ae-grid-expand',
      'ae-grid-select',
      'ae-grid-sort',
      'ae-grid-cell-edit',
    ]) {
      grid.addEventListener(name, () => events.push(name));
    }
    // F2 opens the editor on the anchor; the range stays where it is.
    expect(press(grid, 'F2')).to.equal(false);
    expect(editing(grid)).to.equal(true);
    expect(grid.ranges).to.deep.equal(range);
    const control = editorInput(grid);
    const before = snapshot(grid);
    const keys: Array<[string, KeyboardEventInit?]> = [
      ['ArrowLeft'],
      ['ArrowRight'],
      ['ArrowUp'],
      ['ArrowDown'],
      ['ArrowLeft', { shiftKey: true }],
      ['ArrowDown', { shiftKey: true }],
      ['ArrowRight', { ctrlKey: true, shiftKey: true }],
      ['Home'],
      ['End'],
      ['Home', { ctrlKey: true }],
      ['PageDown'],
      [' '],
      ['a'],
      ['a', { ctrlKey: true }],
      ['c', { ctrlKey: true }],
      ['v', { ctrlKey: true }],
      ['z', { ctrlKey: true }],
      ['y', { ctrlKey: true }],
      ['Delete'],
      ['Backspace'],
      ['F2'],
      ['ArrowDown', { altKey: true }],
      ['F10', { shiftKey: true }],
    ];
    for (const [key, init] of keys) {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      });
      control.dispatchEvent(event);
      const name = `${key} ${JSON.stringify(init ?? {})}`;
      expect(event.defaultPrevented, name).to.equal(false);
      expect(editing(grid), name).to.equal(true);
      expect(root(grid).activeElement === control, name).to.equal(true);
    }
    // Copy and paste inside the editor are the control's own.
    expect(clipboardEvent('copy', control).defaultPrevented).to.equal(false);
    expect(clipboardEvent('paste', control, 'x\ty').defaultPrevented).to.equal(false);
    await grid.whenIdle();
    expect(snapshot(grid)).to.equal(before);
    expect(isOpen(grid)).to.equal(false);
    expect(events).to.deep.equal([]);
    expect(list[0].item).to.equal('Item 0');

    // Escape: first the editor (the change is discarded), then the range.
    typeInEditor(grid, 'Changed');
    control.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(editing(grid)).to.equal(false);
    expect(grid.ranges).to.deep.equal(range);
    expect(events).to.deep.equal([]);
    expect(press(grid, 'Escape')).to.equal(false);
    expect(grid.ranges).to.deep.equal([]);
  });
});

describe('ae-grid integration: paste, Delete and undo', () => {
  it('reports a paste and writes nothing while the application applies edits', async () => {
    const { grid, list } = await mountOrders();
    const before = JSON.stringify(list);
    const pastes = collect<{ changes: unknown[]; applied?: number }>(grid, 'ae-grid-paste');
    grid.focusCell(1, 'item');
    const event = clipboardEvent('paste', root(grid).activeElement as Element, 'New\t5\nOther\t6');
    expect(event.defaultPrevented).to.equal(true);
    await grid.whenIdle();
    expect(pastes.length).to.equal(1);
    expect(pastes[0].changes).to.deep.equal([
      { rowId: 'o1', rowIndex: 1, columnId: 'item', value: 'New', text: 'New' },
      { rowId: 'o1', rowIndex: 1, columnId: 'qty', value: 5, text: '5' },
      { rowId: 'o2', rowIndex: 2, columnId: 'item', value: 'Other', text: 'Other' },
      { rowId: 'o2', rowIndex: 2, columnId: 'qty', value: 6, text: '6' },
    ]);
    expect('applied' in pastes[0]).to.equal(false);
    expect(JSON.stringify(list)).to.equal(before);
    expect(grid.undo()).to.equal(false);
    // Delete asks for each cell and writes nothing either.
    const edits = collect<CellEdit>(grid, 'ae-grid-cell-edit');
    press(grid, 'Delete');
    expect(edits).to.deep.equal([
      { rowId: 'o1', rowIndex: 1, columnId: 'qty', oldValue: 7, newValue: null, source: 'user' },
      { rowId: 'o2', rowIndex: 2, columnId: 'qty', oldValue: 14, newValue: null, source: 'user' },
    ]);
    expect(JSON.stringify(list)).to.equal(before);
    // The changes of a paste are edits: handing them to applyEdits writes them, as one step.
    expect(grid.applyEdits(pastes[0].changes as never)).to.deep.equal({ applied: 4, rejected: [] });
    expect(list[1].item).to.equal('New');
    expect(list[2].qty).to.equal(6);
    expect(grid.undo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(before);
  });

  it("applies an unprevented paste as one undo step under the editors' rules", async () => {
    const { grid, list } = await mountOrders(60, { editMode: 'apply' });
    const original = JSON.stringify(list);
    const edits = collect<CellEdit>(grid, 'ae-grid-cell-edit');
    grid.focusCell(7, 'item');
    // Rows 7 to 9 (row 9 is locked), columns Item to Note.
    const text = [
      ['Seven', '70', 'Oslo', '2025-01-02', 'true', 'n'],
      ['x'.repeat(21), '5000', 'Rome', 'not a date', 'false', 'n'],
      ['Nine', '9', 'Pune', '2025-01-03', 'true', 'n'],
    ]
      .map((line) => line.join('\t'))
      .join('\n');
    const detail = grid.paste(text) as {
      changes: unknown[];
      rejected: Array<{ rowId: string; columnId: string; reason: string }>;
      applied: number;
    };
    await grid.whenIdle();
    // Row 7: every editable cell that changes. `city` was Oslo already, `paid` false -> true.
    expect(list[7]).to.deep.include({
      item: 'Seven',
      qty: 70,
      city: 'Oslo',
      day: '2025-01-02',
      paid: true,
    });
    expect(list[7].note).to.equal('note 7');
    // Row 8: only `paid` passes the rules (true -> false).
    expect(list[8]).to.deep.include({
      item: 'Item 8',
      qty: 16,
      city: 'Pune',
      day: '2024-05-09',
      paid: false,
    });
    // Row 9 is read-only.
    expect(JSON.stringify(list[9])).to.equal(JSON.stringify(orders(10)[9]));
    expect(detail.applied).to.equal(5);
    expect(
      detail.rejected.map((entry) => `${entry.rowId}.${entry.columnId}:${entry.reason}`).sort(),
    ).to.deep.equal(
      [
        'o7.note:read-only',
        'o8.item:invalid',
        'o8.qty:invalid',
        'o8.city:invalid',
        'o8.day:not-a-date',
        'o8.note:read-only',
        'o9.item:read-only',
        'o9.qty:read-only',
        'o9.city:read-only',
        'o9.day:read-only',
        'o9.paid:read-only',
        'o9.note:read-only',
      ].sort(),
    );
    expect(live()).to.contain('5 cells pasted');
    // The paste was asked for as a whole: no event per cell.
    expect(edits.length).to.equal(0);
    // The pasted rectangle is selected, and copying it gives the edited values back.
    expect(grid.ranges).to.deep.equal([
      { startRow: 7, endRow: 9, startColumn: 'item', endColumn: 'note' },
    ]);
    const copy = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    expect(copy.text.split('\n')[0]).to.equal('Seven\t70\tOslo\t2025-01-02\ttrue\tnote 7');
    const csv = await (await grid.exportCsv({ columns: ['id', 'item', 'qty'] })).text();
    expect(csv.split('\r\n')[8]).to.equal('o7,Seven,70');

    // One undo takes the whole paste back (asking for each cell), one redo repeats it.
    const pasted = JSON.stringify(list);
    expect(grid.undo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(original);
    expect(edits.length).to.equal(5);
    expect(edits.every((edit) => edit.source === 'undo')).to.equal(true);
    expect(grid.undo()).to.equal(false);
    expect(grid.redo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(pasted);
    grid.undo();

    // Ctrl+V does the same; a listener can take changes out, or refuse the paste.
    grid.addEventListener(
      'ae-grid-paste',
      (event) => {
        const changes = (event as CustomEvent<{ changes: Array<{ columnId: string }> }>).detail
          .changes;
        changes.splice(
          changes.findIndex((change) => change.columnId === 'qty'),
          1,
        );
      },
      { once: true },
    );
    press(grid, 'Escape');
    grid.focusCell(0, 'item');
    clipboardEvent('paste', root(grid).activeElement as Element, 'Zero\t1');
    await grid.whenIdle();
    expect(list[0]).to.deep.include({ item: 'Zero', qty: 0 });
    grid.addEventListener('ae-grid-paste', (event) => event.preventDefault(), { once: true });
    clipboardEvent('paste', root(grid).activeElement as Element, 'Never\t2');
    await grid.whenIdle();
    expect(list[0]).to.deep.include({ item: 'Zero', qty: 0 });
    expect(grid.undo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(original);
  });

  it('clears the selected editable cells with Delete as one undo step', async () => {
    const { grid, list } = await mountOrders(60, { editMode: 'apply' });
    const original = JSON.stringify(list);
    const edits = collect<CellEdit>(grid, 'ae-grid-cell-edit');
    // One cell.
    grid.focusCell(3, 'qty');
    expect(press(grid, 'Delete')).to.equal(false);
    expect(list[3].qty).to.equal(null);
    expect(edits).to.deep.equal([
      { rowId: 'o3', rowIndex: 3, columnId: 'qty', oldValue: 21, newValue: null, source: 'user' },
    ]);
    expect(editing(grid)).to.equal(false);
    expect(focused(grid)).to.deep.equal([5, 3]);
    // A required cell keeps its value, and says why.
    grid.focusCell(3, 'item');
    press(grid, 'Delete');
    expect(list[3].item).to.equal('Item 3');
    expect(live()).to.contain('must have a value');
    expect(grid.undo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(original);

    // A range: rows 7 to 9, Item to Note. Item and City are required, Paid is a checkbox, Note
    // is not editable and row 9 is locked, so Qty and Day of rows 7 and 8 are cleared.
    edits.length = 0;
    grid.ranges = [{ startRow: 7, endRow: 9, startColumn: 'item', endColumn: 'note' }];
    grid.focusCell(7, 'item');
    grid.ranges = [{ startRow: 7, endRow: 9, startColumn: 'item', endColumn: 'note' }];
    press(grid, 'Delete');
    await grid.whenIdle();
    expect(edits.map((edit) => `${edit.rowId}.${edit.columnId}`)).to.deep.equal([
      'o7.qty',
      'o7.day',
      'o8.qty',
      'o8.day',
    ]);
    expect(list[7]).to.deep.include({ item: 'Item 7', qty: null, day: null, paid: false });
    expect(list[8]).to.deep.include({ qty: null, day: null, city: 'Pune' });
    expect(JSON.stringify(list[9])).to.equal(JSON.stringify(orders(10)[9]));
    expect(live()).to.contain('4 cells cleared');
    // The range is still selected; one undo restores all four cells.
    expect(grid.ranges.length).to.equal(1);
    expect(grid.undo()).to.equal(true);
    expect(JSON.stringify(list)).to.equal(original);
    expect(grid.undo()).to.equal(false);

    // A listener can refuse single cells.
    grid.addEventListener('ae-grid-cell-edit', (event) => {
      if ((event as CustomEvent<CellEdit>).detail.rowId === 'o7') event.preventDefault();
    });
    press(grid, 'Delete');
    expect(list[7].qty).to.equal(9);
    expect(list[8].qty).to.equal(null);

    // A grid without editable columns does not claim the key.
    const plain = await mount({ columns: peopleColumns, data, rowId: 'id' });
    plain.focusCell(1, 'name');
    expect(press(plain, 'Delete')).to.equal(true);
  });

  it('applies edits requested before the first render', async () => {
    const list = orders(20);
    const grid = document.createElement('ae-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Early edits');
    grid.style.cssText = 'display:block;width:800px;height:300px';
    Object.assign(grid, { columns: orderColumns, data: list, rowId: 'id' });
    document.body.append(grid);
    try {
      expect(grid.applyEdits([{ rowId: 'o3', columnId: 'qty', value: 99 }])).to.deep.equal({
        applied: 0,
        rejected: [],
      });
      grid.applyEdits([{ rowId: 'o4', columnId: 'item', value: 'Early' }]);
      await grid.whenIdle();
      expect(list[3].qty).to.equal(99);
      expect(list[4].item).to.equal('Early');
      expect(grid.getCellElement(3, 'qty')?.textContent).to.equal('99');
      // Each call is its own undo step, as it is after the first render.
      expect(grid.undo()).to.equal(true);
      expect(list[4].item).to.equal('Item 4');
      expect(list[3].qty).to.equal(99);
      expect(grid.undo()).to.equal(true);
      expect(list[3].qty).to.equal(21);
    } finally {
      grid.remove();
    }
  });
});

describe('ae-grid integration: edits under grouping, sorting and filters', () => {
  it('updates aggregates and the total, and moves a row whose group value was edited', async () => {
    const { grid, list } = await mountOrders(60, {
      editMode: 'apply',
      group: [{ column: 'city' }],
      grandTotal: true,
    });
    grid.expandAll();
    await grid.whenIdle();
    const view = JSON.stringify(grid.getView({ ranges: true }));
    const check = () => {
      const want = orderTotals(list);
      const shown = shownTotals(grid);
      expect([...shown.groups.keys()]).to.deep.equal([...want.keys()].sort());
      for (const [city, entry] of want) expect(shown.groups.get(city), city).to.deep.equal(entry);
      expect(shown.total).to.deep.equal({
        count: list.length,
        sum: list.reduce((sum, order) => sum + (order.qty ?? 0), 0),
      });
    };
    check();

    // An aggregated column, through the editor.
    expect(grid.getRow(1)?.rowId).to.equal('o0');
    expect(grid.startEditing(1, 'qty')).to.equal(true);
    typeInEditor(grid, '500');
    editorInput(grid).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(list[0].qty).to.equal(500);
    check();
    const groupValue = (row(grid, 0) as Element).querySelector(
      '[part="group-value"][data-column-id="qty"]',
    ) as HTMLElement;
    expect((groupValue.lastChild as Text).data).to.equal(
      String(orderTotals(list).get('Lima')?.sum),
    );

    // The grouped column, through the select editor: the row moves to its new group.
    const from = grid.indexOfRow('o3');
    expect(grid.startEditing(from, 'city')).to.equal(true);
    const select = editorInput(grid) as unknown as HTMLSelectElement;
    expect(select.localName).to.equal('select');
    select.selectedIndex = ORDER_CITIES.indexOf('Pune');
    select.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    select.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(list[3].city).to.equal('Pune');
    check();
    const to = grid.indexOfRow('o3');
    expect(to).to.not.equal(from);
    let group = to;
    while (grid.getRowKind(group) !== 'group') group--;
    expect(grid.getRow(group)).to.deep.nested.include({ 'group.key': 'Pune' });
    expect(editing(grid)).to.equal(false);

    // A paste and a Delete over rows of two groups.
    grid.focusCell(1, 'qty');
    grid.paste('1\n2\n3');
    await grid.whenIdle();
    check();
    grid.ranges = [
      { startRow: 0, endRow: grid.rowCount - 1, startColumn: 'qty', endColumn: 'qty' },
    ];
    press(grid, 'Delete');
    await grid.whenIdle();
    check();
    expect(shownTotals(grid).total?.sum).to.equal(
      list.filter((order) => order.locked).reduce((sum, order) => sum + (order.qty ?? 0), 0),
    );
    // Undo and redo run the aggregates again.
    for (let i = 0; i < 4; i++) {
      expect(grid.undo()).to.equal(true);
      await grid.whenIdle();
      check();
    }
    expect(JSON.stringify(list)).to.equal(JSON.stringify(orders(60)));
    expect(grid.undo()).to.equal(false);
    grid.redo();
    await grid.whenIdle();
    check();
    // Nothing of this is part of the view.
    press(grid, 'Escape');
    expect(JSON.stringify(grid.getView({ ranges: true }))).to.equal(
      view.replace('"ranges":[]', `"ranges":${JSON.stringify(grid.ranges)}`),
    );
    expect(JSON.stringify(grid.view)).to.equal(
      JSON.stringify(JSON.parse(view), (k, v) => (k === 'ranges' ? undefined : v)),
    );
  });

  it('marks cells read-only and selected at once, and is accessible while editing in a treegrid', async () => {
    const { grid } = await mountOrders(60, {
      editMode: 'apply',
      group: [{ column: 'city' }],
      grandTotal: true,
      filterRow: true,
    });
    grid.expandAll();
    await grid.whenIdle();
    // Row 4 of the view is o9 (locked) in the first group: Lima holds o0, o3, o6, o9, ...
    const locked = grid.indexOfRow('o9');
    grid.ranges = [
      { startRow: locked - 1, endRow: locked, startColumn: 'item', endColumn: 'note' },
    ];
    await grid.whenIdle();
    const attributes = (rowIndex: number, id: string) => {
      const el = grid.getCellElement(rowIndex, id) as HTMLElement;
      return [el.getAttribute('aria-readonly'), el.getAttribute('aria-selected')];
    };
    expect(attributes(locked - 1, 'item')).to.deep.equal([null, 'true']);
    expect(attributes(locked - 1, 'note')).to.deep.equal(['true', 'true']);
    expect(attributes(locked, 'item')).to.deep.equal(['true', 'true']);
    expect(attributes(locked, 'id')).to.deep.equal(['true', 'false']);
    expect(attributes(locked - 2, 'qty')).to.deep.equal([null, 'false']);
    expect(grid.getAttribute('role')).to.equal('treegrid');
    await expect(grid).to.be.accessible();

    // With an editor open, valid and invalid.
    expect(grid.startEditing(locked - 1, 'qty')).to.equal(true);
    await expect(grid).to.be.accessible();
    typeInEditor(grid, '5000');
    editorInput(grid).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(editing(grid)).to.equal(true);
    expect(editorInput(grid).getAttribute('aria-invalid')).to.equal('true');
    await expect(grid).to.be.accessible();
    expect(grid.stopEditing(true)).to.equal(true);
    // A locked cell does not open, also not from a range.
    expect(grid.startEditing(locked, 'qty')).to.equal(false);
    grid.focusCell(locked, 'qty');
    press(grid, 'Enter');
    expect(editing(grid)).to.equal(false);
  });

  it('keeps the active cell on its row when large data is replaced under a sort', async () => {
    const big = columnar(60_000, 3);
    const grid = await mount({
      columns: big.columns,
      data: big.data,
      sort: [{ column: 'c1', direction: 'asc' }],
    });
    grid.focusCell(7, 'c1');
    const id = grid.getRow(7)?.rowId;
    expect(grid.activeCell).to.deep.include({ rowIndex: 7, rowId: id });
    // The same rows again, as an application does after it saved an edit.
    const next = columnar(60_000, 3);
    grid.data = next.data;
    await grid.whenIdle();
    expect(grid.activeCell).to.deep.include({ rowIndex: 7, rowId: id, columnId: 'c1' });
    expect(focused(grid)).to.deep.equal([9, 2]);
    // With row ids the cell follows its row to wherever the new data sorts it.
    const rowsOf = (count: number, bump: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: `r${i}`,
        value: ((Math.imul(i + 1, 2654435761) >>> 0) % 100000) + (i === 12345 ? bump : 0),
      }));
    const keyed = await mount({
      columns: [
        { id: 'id', width: 120 },
        { id: 'value', type: 'number', width: 120 },
      ],
      data: rowsOf(60_000, 0),
      rowId: 'id',
      sort: [{ column: 'value', direction: 'asc' }],
    });
    const at = keyed.indexOfRow('r12345');
    keyed.focusCell(at, 'value');
    keyed.data = rowsOf(60_000, 1_000_000);
    await keyed.whenIdle();
    expect(keyed.activeCell).to.deep.include({ rowIndex: 59_999, rowId: 'r12345' });
    expect(focused(keyed)).to.deep.equal([60_001, 2]);
    // The header stays the header.
    keyed.focusCell(-1, 'value');
    keyed.data = rowsOf(60_000, 0);
    await keyed.whenIdle();
    expect(keyed.activeCell).to.deep.include({ rowIndex: -1 });
  });
});

describe('ae-grid integration: edits while a column is on its way to the Worker', () => {
  it('sorts by the edited value when the edit arrives during the hand-over', async function () {
    this.timeout(60_000);
    const count = 400_000;
    const name: string[] = [];
    for (let i = 0; i < count; i++) name.push(`n${String((i * 7919) % count).padStart(7, '0')}`);
    const grid = await mount({
      columns: [
        { id: 'name', width: 200, editable: true },
        { id: 'other', width: 100 },
      ],
      data: { columns: { name, other: new Float64Array(count) }, rowCount: count },
      editMode: 'apply',
    });
    // Row 5 is in the first slice of the column, which is sent before the first pause.
    grid.sort = [{ column: 'name', direction: 'asc' }];
    for (let i = 0; i < 5 && grid.getAttribute('aria-busy') !== 'true'; i++) await wait(0);
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    expect(grid.applyEdits([{ rowId: 5, columnId: 'name', value: 'a first' }])).to.deep.include({
      applied: 1,
    });
    // And one more while the second attempt is under way.
    await wait(5);
    const busy = grid.getAttribute('aria-busy') === 'true';
    grid.applyEdits([{ rowId: 399_990, columnId: 'name', value: 'a second' }]);
    await grid.whenIdle();
    expect(grid.getRow(0)?.rowId).to.equal(5);
    if (busy) expect(grid.getRow(1)?.rowId).to.equal(399_990);
    expect(grid.getCellElement(0, 'name')?.textContent).to.equal('a first');
    // The filter list counts the edited values too.
    grid.filters = { name: { kind: 'text', op: 'startsWith', value: 'a ' } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(2);
  });
});

describe('ae-grid integration: editing one million grouped, sorted and filtered rows', () => {
  const n = 1_000_000;
  const id = new Float64Array(n);
  const low = new Uint8Array(n);
  const value = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    id[i] = i;
    low[i] = h % 7;
    value[i] = (h >>> 8) % 4001;
  }
  const columns = [
    { id: 'id', type: 'number' as const, width: 100 },
    {
      id: 'low',
      type: 'number' as const,
      width: 100,
      editable: true,
      editor: { min: 0, max: 6, step: 1 },
    },
    {
      id: 'value',
      type: 'number' as const,
      width: 140,
      editable: true,
      aggregate: 'sum' as const,
    },
  ];

  it('re-sorts, re-filters and re-aggregates after edits, a paste and an undo', async function () {
    this.timeout(180_000);
    const grid = await mount({
      columns,
      data: { columns: { id, low, value }, rowCount: n },
      editMode: 'apply',
      group: [{ column: 'low' }],
      grandTotal: true,
      sort: [{ column: 'value', direction: 'desc' }],
      filters: { value: { kind: 'number', op: 'gte', value: 100 } },
    });
    const bounded = () => {
      expect(rows(grid).length).to.be.below(60);
      expect(root(grid).querySelectorAll('*').length).to.be.below(1500);
    };
    const reference = () => {
      const count = new Float64Array(7);
      const sum = new Float64Array(7);
      for (let i = 0; i < n; i++) {
        // (An emptied cell of a Float64Array is NaN, which passes no filter.)
        if (!(value[i] >= 100)) continue;
        count[low[i]]++;
        sum[low[i]] += value[i];
      }
      return { count, sum };
    };
    const check = () => {
      const want = reference();
      let total = 0;
      let rowsLeft = 0;
      for (let g = 0, i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i);
        if (info?.kind === 'group') {
          expect(info.group.key).to.equal(g);
          expect(info.group.count, `count of ${g}`).to.equal(want.count[g]);
          expect(info.group.aggregates.value, `sum of ${g}`).to.equal(want.sum[g]);
          total += want.sum[g];
          rowsLeft += want.count[g];
          g++;
          // Skip the rows of an open group.
          if (info.group.expanded) i += info.group.count;
        } else if (info?.kind === 'total') {
          expect(info.aggregates.value).to.equal(total);
          expect(info.count).to.equal(rowsLeft);
        }
      }
      expect(grid.filteredRowCount).to.equal(rowsLeft);
    };
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    check();
    bounded();

    // Through the editor: the largest value of group 0 becomes small but still passes the filter.
    const first = grid.getRow(1)?.rowId as number;
    expect(value[first]).to.equal(4000);
    expect(grid.startEditing(1, 'value')).to.equal(true);
    typeInEditor(grid, '150');
    editorInput(grid).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(value[first]).to.equal(150);
    check();
    // The row moved down in its group to where 150 sorts.
    const moved = grid.indexOfRow(first);
    expect(moved).to.be.greaterThan(1000);
    const valueAt = (index: number) => {
      const info = grid.getRow(index);
      return info && info.data ? (info.data as { value: number }).value : NaN;
    };
    expect(valueAt(moved - 1)).to.be.at.least(150);
    expect(valueAt(moved + 1)).to.be.at.most(150);
    bounded();

    // Below the filter: the row leaves the view, the group and the total.
    const second = grid.getRow(1)?.rowId as number;
    grid.applyEdits([{ rowId: second, columnId: 'value', value: 5 }]);
    await grid.whenIdle();
    expect(grid.indexOfRow(second)).to.equal(-1);
    check();

    // The grouped column: the row moves to another group.
    const third = grid.getRow(1)?.rowId as number;
    expect(low[third]).to.equal(0);
    expect(grid.startEditing(1, 'low')).to.equal(true);
    typeInEditor(grid, '3');
    editorInput(grid).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(low[third]).to.equal(3);
    check();
    bounded();

    // A paste over three rows and a Delete of a range, then everything undone.
    grid.focusCell(2, 'value');
    const pasted = grid.paste('3999\n3998\n3997') as { applied: number };
    expect(pasted.applied).to.equal(3);
    await grid.whenIdle();
    check();
    grid.ranges = [{ startRow: 5, endRow: 204, startColumn: 'value', endColumn: 'value' }];
    grid.focusCell(5, 'value');
    grid.ranges = [{ startRow: 5, endRow: 204, startColumn: 'value', endColumn: 'value' }];
    press(grid, 'Delete');
    await grid.whenIdle();
    check();
    bounded();
    for (let i = 0; i < 5; i++) {
      expect(grid.undo(), `undo ${i}`).to.equal(true);
      await grid.whenIdle();
    }
    expect(grid.undo()).to.equal(false);
    check();
    expect(value[first]).to.equal(4000);
    expect(low[third]).to.equal(0);
    expect(grid.getRow(1)?.rowId).to.equal(first);
    // Copy and export read the edited data.
    grid.applyEdits([{ rowId: first, columnId: 'value', value: 4000.5 }]);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'value' }];
    const copy = (await grid.copy({ values: 'raw', groupRows: true })) as AeGridCopyResult;
    const want = reference();
    expect(copy.text).to.equal(`0 (${want.count[0]})\t\t${want.sum[0]}\n${first}\t0\t4000.5`);
    bounded();
  });
});

// ---------------------------------------------------------------------------------------------
// Second wave: pivot mode, chosen aggregates and the status bar with the rest of the grid.

type Sale = Record<string, unknown>;

const saleColumns = [
  { id: 'id', header: 'ID', type: 'number' as const, width: 80 },
  { id: 'region', header: 'Region', width: 120 },
  { id: 'product', header: 'Product', width: 120 },
  {
    id: 'year',
    header: 'Year',
    type: 'number' as const,
    format: { kind: 'number' as const, useGrouping: false },
  },
  { id: 'half', header: 'Half' },
  { id: 'amount', header: 'Amount', type: 'number' as const, aggregate: 'sum' as const },
  { id: 'qty', header: 'Qty', type: 'number' as const },
];

/** Row `i` of the sales table: a pure function, so a server table can have ten million rows. */
function saleAt(i: number): Sale {
  const regions = ['North', 'South', 'East', 'West'];
  const products = ['Apple', 'Pear', 'Fig'];
  const h = Math.imul(i + 1, 2654435761) >>> 0;
  return {
    id: i,
    region: regions[h % 4],
    product: products[(h >>> 3) % 3],
    year: 2023 + ((h >>> 5) % 3),
    half: (h >>> 7) % 2 ? 'H2' : 'H1',
    amount: h % 9 === 0 ? null : ((h >>> 9) % 801) / 4 - 100,
    qty: (h >>> 4) % 7,
  };
}

/** Deterministic rows; amounts in quarter steps, so every sum is exact in a double. */
function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) out.push(saleAt(i));
  return out;
}

const statusOf = (grid: AeGrid) => {
  const out: Array<{ range: Record<string, unknown> | null }> = [];
  grid.addEventListener('ae-grid-status-change', (event) =>
    out.push((event as CustomEvent<{ range: Record<string, unknown> | null }>).detail),
  );
  return out;
};

describe('ae-grid integration: pivot, aggregates and the status bar with the other layers', () => {
  const saleData = sales(240);
  const twoLevels = {
    rows: [{ column: 'region' }, { column: 'product' }],
    columns: [{ column: 'year' }, { column: 'half' }],
    values: [
      { column: 'amount', aggregate: 'sum' as const },
      { column: 'qty', aggregate: 'max' as const },
    ],
    rowTotals: true,
    grandTotal: true,
  };

  it('round-trips one view carrying group, aggregates, expansion, ranges and then a pivot', async () => {
    const grid = await mount(
      { columns: saleColumns, data: saleData, rowId: 'id' },
      { width: 1000, height: 420 },
    );
    grid.group = [{ column: 'region' }, { column: 'product', direction: 'desc' }];
    grid.aggregates = { amount: 'avg', qty: 'max', half: 'countDistinct' };
    grid.grandTotal = true;
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    grid.filters = { qty: { kind: 'number', op: 'gte', value: 1 } };
    grid.setColumnPin('region', 'left');
    grid.setColumnVisible('id', false);
    grid.moveColumn('qty', 1);
    grid.setColumnWidth('amount', 171);
    await grid.whenIdle();
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    grid.setRowExpanded(1, true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'qty', endColumn: 'amount' }];
    await grid.whenIdle();

    const shownRows = (g: AeGrid, count: number) =>
      Array.from({ length: Math.min(count, g.rowCount) }, (_, i) => {
        const info = g.getRow(i) as { kind: string; rowId: unknown; group?: { text: string } };
        if (!info) return `none at ${i} of ${g.rowCount}`;
        return `${info.kind}:${info.kind === 'group' ? info.group?.text : String(info.rowId)}`;
      });
    const saved = JSON.parse(JSON.stringify(grid.getView({ ranges: true }))) as AeGridView;
    // Everything is in it.
    expect(saved.group).to.deep.equal(grid.group);
    expect(saved.aggregates).to.deep.equal({ amount: 'avg', qty: 'max', half: 'countDistinct' });
    expect(saved.grandTotal).to.equal(true);
    expect((saved.expansion as { toggled: unknown[] }).toggled.length).to.equal(2);
    expect(saved.ranges?.length).to.equal(1);
    expect(saved.pinned).to.deep.equal({ left: ['region'], right: [] });
    expect(saved.hidden).to.deep.equal(['id']);
    // The plain view leaves the ranges out; everything else is the same.
    const plain = JSON.parse(JSON.stringify(grid.view)) as AeGridView;
    expect('ranges' in plain).to.equal(false);
    expect({ ...plain, ranges: saved.ranges }).to.deep.equal(saved);

    const fresh = await mount(
      { columns: saleColumns, data: saleData, rowId: 'id' },
      { width: 1000, height: 420 },
    );
    fresh.view = saved;
    await fresh.whenIdle();
    expect(JSON.parse(JSON.stringify(fresh.getView({ ranges: true })))).to.deep.equal(saved);
    expect(fresh.rowCount).to.equal(grid.rowCount);
    expect(shownRows(fresh, 12)).to.deep.equal(shownRows(grid, 12));
    expect((fresh.getRow(0) as { group: { aggregates: unknown } }).group.aggregates).to.deep.equal(
      (grid.getRow(0) as { group: { aggregates: unknown } }).group.aggregates,
    );
    expect(headerIds(fresh)).to.deep.equal(headerIds(grid));
    expect(shownRanges(fresh).length).to.equal(1);

    // Pivot mode on top: the view names the pivot, the generated columns and a sort on one of
    // them; group, aggregates and expansion stay in it for when the pivot is left.
    grid.pivot = twoLevels;
    await grid.whenIdle();
    const generated = grid.getPivotColumns();
    const total = generated[generated.length - 2].id;
    grid.sort = [{ column: total, direction: 'desc' }];
    grid.setColumnWidth(total, 190);
    grid.setColumnPin(total, 'right');
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'pivot:rows', endColumn: total }];
    await grid.whenIdle();
    const pivoted = JSON.parse(JSON.stringify(grid.getView({ ranges: true }))) as AeGridView;
    expect(pivoted.pivot).to.deep.equal(twoLevels);
    expect(pivoted.sort).to.deep.equal([{ column: total, direction: 'desc' }]);
    expect(pivoted.ranges?.length).to.equal(1);

    const second = await mount(
      { columns: saleColumns, data: saleData, rowId: 'id' },
      { width: 1000, height: 420 },
    );
    second.view = pivoted;
    await second.whenIdle();
    expect(JSON.parse(JSON.stringify(second.getView({ ranges: true })))).to.deep.equal(pivoted);
    expect(second.getPivotColumns()).to.deep.equal(grid.getPivotColumns());
    expect(second.rowCount).to.equal(grid.rowCount);
    for (let i = 0; i < grid.rowCount; i++) {
      expect(second.getRow(i)?.data, `row ${i}`).to.deep.equal(grid.getRow(i)?.data);
    }
    expect(headerIds(second)).to.deep.equal(headerIds(grid));
    // Leaving the pivot on the restored grid brings back what the first view described.
    second.pivot = null;
    await second.whenIdle();
    grid.pivot = null;
    await grid.whenIdle();
    expect(second.group).to.deep.equal(grid.group);
    expect(second.aggregates).to.deep.equal(grid.aggregates);
    expect(second.filters).to.deep.equal(grid.filters);
    // The restored grid never had the first grid's column state: its own columns are as defined.
    expect(headerIds(second)).to.deep.equal(saleColumns.map((column) => column.id));
    // Which groups were open before the pivot is not part of a pivoted view (its `expansion`
    // is that of the pivot's rows): the first grid remembers, the restored one starts collapsed.
    expect(shownRows(grid, 2)).to.deep.equal(shownRows(fresh, 2));
    expect(grid.rowCount).to.equal(fresh.rowCount);
    expect(kinds(second).join()).to.equal('group,group,group,group,total');
  });

  it('reaches the cells of the header rows above the column headers with the arrow keys', async () => {
    const grid = await mount(
      { columns: saleColumns, data: saleData, pivot: twoLevels },
      { width: 700, height: 360 },
    );
    await grid.whenIdle();
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 3));
    const generated = grid.getPivotColumns();
    const first = generated[1].id; // 2023 / H1 / Amount (sum)
    const activeText = () => (root(grid).activeElement as HTMLElement).textContent;
    const tabStops = () =>
      root(grid).querySelectorAll('[role="grid"] [tabindex="0"], [tabindex="0"]');
    const focusEvents = collect<{ rowIndex: number; columnId: string }>(grid, 'ae-grid-cell-focus');

    grid.focusCell(-1, first);
    expect(focused(grid)).to.deep.equal([3, 2]);
    // Up: the row of halves, then the row of years; further up there is nothing. These are the
    // header group cells every multi-row header has: they take the focus, and the active cell
    // stays the column header the walk started from.
    press(grid, 'ArrowUp');
    expect(focused(grid)).to.deep.equal([2, 2]);
    expect(activeText()).to.equal('H1');
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: first });
    expect(root(grid).activeElement?.getAttribute('role')).to.equal('columnheader');
    expect(root(grid).activeElement?.getAttribute('aria-colspan')).to.equal('2');
    press(grid, 'ArrowUp');
    expect(focused(grid)).to.deep.equal([1, 2]);
    expect(activeText()).to.equal('2023');
    expect(root(grid).activeElement?.getAttribute('aria-colspan')).to.equal('4');
    press(grid, 'ArrowUp');
    expect(focused(grid)).to.deep.equal([1, 2]);
    expect(focusEvents.map((detail) => detail.rowIndex)).to.deep.equal([-1]);
    // Exactly one tab stop, and it is the focused cell.
    expect(tabStops().length).to.equal(1);
    expect(tabStops()[0] === root(grid).activeElement).to.equal(true);
    // Enter and Space do nothing there (a pivot's header groups do not collapse); no sort.
    press(grid, 'Enter');
    press(grid, ' ');
    expect(grid.sort).to.deep.equal([]);
    expect(root(grid).activeElement?.hasAttribute('aria-expanded')).to.equal(false);

    // Sideways: one press per cell, whatever it spans.
    press(grid, 'ArrowRight');
    expect(activeText()).to.equal('2024');
    expect(focused(grid)).to.deep.equal([1, 6]);
    press(grid, 'ArrowDown');
    expect(activeText()).to.equal('H1');
    expect(focused(grid)).to.deep.equal([2, 6]);
    press(grid, 'ArrowRight');
    expect(activeText()).to.equal('H2');
    expect(focused(grid)).to.deep.equal([2, 8]);
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowLeft');
    expect(activeText()).to.equal('H2');
    expect(focused(grid)).to.deep.equal([2, 4]);
    // Down to the column header and into the body, and back up the same column. The cell was
    // entered from the right, so the column under it that the walk is on is its last one.
    press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([3, 5]);
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: generated[4].id });
    press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([4, 5]);
    press(grid, 'ArrowUp');
    press(grid, 'ArrowUp');
    press(grid, 'ArrowUp');
    expect(activeText()).to.equal('2023');

    // The row-label column names the pivot columns in the rows above its header.
    press(grid, 'ArrowLeft');
    expect(activeText()).to.equal('Year');
    expect(focused(grid)).to.deep.equal([1, 1]);
    press(grid, 'ArrowLeft');
    expect(focused(grid)).to.deep.equal([1, 1]);
    press(grid, 'ArrowDown');
    expect(activeText()).to.equal('Half');
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: 'pivot:rows' });
    // The API addresses the column headers and the rows; anything above is the column header.
    grid.focusCell(-9, generated[3].id);
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: generated[3].id });
    expect(grid.getCellElement(-3, first) === null).to.equal(true);

    // End: the last columns are the row totals, under one "Total" cell that covers both rows.
    grid.focusCell(-1, first);
    press(grid, 'ArrowUp');
    press(grid, 'End');
    expect(activeText()).to.equal('Total');
    expect(root(grid).activeElement?.getAttribute('aria-rowspan')).to.equal('2');
    expect(root(grid).activeElement?.getAttribute('aria-colspan')).to.equal('2');
    expect(tabStops().length).to.equal(1);
    // Down from it: the header of its last column (where End went), not of some other column.
    press(grid, 'ArrowDown');
    expect(grid.activeCell?.columnId).to.equal(generated[generated.length - 1].id);

    // The focused header cell survives horizontal scrolling, like the active row does.
    grid.focusCell(-1, first);
    press(grid, 'ArrowUp');
    press(grid, 'ArrowUp');
    expect(activeText()).to.equal('2023');
    const cell = root(grid).activeElement;
    viewport(grid).scrollLeft = 4000;
    await grid.whenIdle();
    await wait(30);
    expect(root(grid).activeElement === cell).to.equal(true);
    expect((cell as HTMLElement).isConnected).to.equal(true);
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(activeText()).to.equal('2024');
    const box = (root(grid).activeElement as HTMLElement).getBoundingClientRect();
    const view = viewport(grid).getBoundingClientRect();
    expect(box.right > view.left && box.left < view.right, 'the cell is in view').to.equal(true);
    await expect(grid).to.be.accessible();

    // A new pivot with one level less: the focused group cell is gone, focus is not lost.
    grid.pivot = { ...twoLevels, columns: [{ column: 'year' }] };
    await grid.whenIdle();
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 2));
    expect(root(grid).activeElement !== null, 'focus stays in the grid').to.equal(true);
    expect(tabStops().length).to.equal(1);
    // Leaving pivot mode: no header rows are left, and the active cell is a column header.
    grid.pivot = null;
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part="header-group-cell"]').length).to.equal(0);
    expect(grid.activeCell?.rowIndex).to.equal(-1);
    press(grid, 'ArrowUp');
    expect(grid.activeCell?.rowIndex).to.equal(-1);
  });

  it('shows the column groups again when the pivot ends, and exports either header', async () => {
    const grid = await mount(
      {
        columns: saleColumns,
        data: saleData,
        columnGroups: [
          { id: 'where', header: 'Where', children: ['region', 'product'] },
          { id: 'numbers', header: 'Numbers', children: ['amount', 'qty'] },
        ],
      },
      { width: 900, height: 360 },
    );
    await grid.whenIdle();
    const groupTexts = () =>
      [...root(grid).querySelectorAll<HTMLElement>('[part="header-group-cell"]')].map(
        (el) => el.textContent,
      );
    const groupRows = () => root(grid).querySelectorAll('[part="header-group-row"]').length;
    expect(groupTexts()).to.deep.equal(['Where', 'Numbers']);
    expect(groupRows()).to.equal(1);
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 2));

    // The pivot's header replaces the groups: they name columns that are not on display.
    grid.pivot = twoLevels;
    await grid.whenIdle();
    expect(groupRows()).to.equal(2);
    expect(groupTexts()).to.not.include('Where');
    expect(groupTexts()).to.include.members(['Year', 'Half', '2023', 'H1']);
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 3));
    expect(grid.columnGroups.map((group) => group.id)).to.deep.equal(['where', 'numbers']);
    // One export path for either header: the lines above the column headers.
    const pivoted = await (await grid.exportCsv({ groupHeaders: true })).text();
    const lines = pivoted.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0].split(',').slice(0, 3)).to.deep.equal(['Year', '2023', '']);
    expect(lines[1].split(',').slice(0, 4)).to.deep.equal(['Half', 'H1', '', 'H2']);
    expect(lines[2].split(',')[0]).to.equal('Region / Product');
    await expect(grid).to.be.accessible();

    grid.pivot = null;
    await grid.whenIdle();
    expect(groupTexts()).to.deep.equal(['Where', 'Numbers']);
    expect(groupRows()).to.equal(1);
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 2));
    const plain = await (await grid.exportCsv({ groupHeaders: true })).text();
    expect(
      plain
        .replace(/^\uFEFF/, '')
        .split('\r\n')[0]
        .split(','),
    ).to.deep.equal(['', 'Where', '', '', '', 'Numbers', '']);
  });

  it('sorts row groups by a pivot column whose key is an integer beyond 2^53', async function () {
    this.timeout(60_000);
    const keys = [9007199254740993n, 9007199254740995n, -9007199254740997n, 12n];
    for (const n of [600, 60_000]) {
      const big = new BigInt64Array(n);
      const group = new Uint8Array(n);
      const amount = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const h = Math.imul(i + 1, 2654435761) >>> 0;
        big[i] = keys[h % 4];
        group[i] = (h >>> 4) % 9;
        amount[i] = ((h >>> 8) % 401) / 4 - 30;
      }
      const grid = await mount({
        columns: [
          { id: 'group', type: 'number' },
          { id: 'big', type: 'number' },
          { id: 'amount', type: 'number' },
        ],
        data: { columns: { group, big, amount }, rowCount: n },
        pivot: {
          rows: [{ column: 'group' }],
          columns: [{ column: 'big' }],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      });
      await grid.whenIdle();
      const generated = grid.getPivotColumns().filter((col) => col.kind === 'value');
      expect(generated.map((col) => (col.keys as unknown[])[0])).to.deep.equal([
        '-9007199254740997',
        12,
        '9007199254740993',
        '9007199254740995',
      ]);
      for (const [index, want] of [
        [2, 9007199254740993n],
        [0, -9007199254740997n],
        [1, 12n],
      ] as Array<[number, bigint]>) {
        const sums = new Float64Array(9);
        for (let i = 0; i < n; i++) if (big[i] === want) sums[group[i]] += amount[i];
        const order = [...sums.keys()].sort((a, b) => sums[b] - sums[a] || a - b);
        grid.sort = [{ column: generated[index].id, direction: 'desc' }];
        await grid.whenIdle();
        expect(grid.sort).to.deep.equal([{ column: generated[index].id, direction: 'desc' }]);
        const shown = Array.from(
          { length: 9 },
          (_, i) => (grid.getRow(i) as { pivot: { path: number[] } }).pivot.path[0],
        );
        expect(shown, `${n} rows, sorted by ${String(want)}`).to.deep.equal(order);
        expect((grid.getRow(0) as { data: Sale }).data[generated[index].id]).to.equal(
          sums[order[0]],
        );
      }
      grid.remove();
    }
  });

  it('reports the cells of a range across group rows in the status bar', async () => {
    const grid = await grouped({ statusBar: true });
    const status = statusOf(grid);
    const changes = collect<AeGridRangeChangeEventDetail>(grid, 'ae-grid-range-change');
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const first = (grid.getRow(0) as { group: { count: number } }).group.count;
    // From inside the open group over three group rows to the total row, three columns wide.
    grid.ranges = [
      { startRow: 2, endRow: grid.rowCount - 1, startColumn: 'name', endColumn: 'joined' },
    ];
    await grid.whenIdle();
    const numbers: number[] = [];
    // The cells of the date column are dates: counted, with the earliest and the latest.
    const joined: number[] = [];
    for (let i = 2; i <= first; i++) {
      const person = (grid.getRow(i) as { data: Person }).data;
      if (typeof person.amount === 'number') numbers.push(person.amount);
      if (person.joined !== null) joined.push(Date.parse(person.joined));
    }
    const sum = numbers.reduce((a, b) => a + b, 0);
    const want = {
      cellCount: (grid.rowCount - 2) * 3,
      count: numbers.length,
      sum,
      avg: sum / numbers.length,
      min: Math.min(...numbers),
      max: Math.max(...numbers),
      truncated: false,
      dates: { count: joined.length, earliest: Math.min(...joined), latest: Math.max(...joined) },
    };
    await until(
      () => status.length > 0 && status[status.length - 1].range?.cellCount === want.cellCount,
    );
    // Group rows and the total row count as rows of the rectangle; their aggregates are not
    // values of cells, so the numbers are those of the data rows alone.
    expect(status[status.length - 1].range).to.deep.equal(want);
    expect(changes[changes.length - 1].cellCount).to.equal(want.cellCount);
    // Collapsing the group moves other rows under the range: no data cells are left in it.
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    await until(() => status[status.length - 1].range?.count === 0);
    const after = status[status.length - 1].range as Record<string, unknown>;
    expect(after.sum).to.equal(null);
    expect(after.cellCount).to.equal(changes[changes.length - 1].cellCount);
  });
});

describe('ae-grid integration: copy and export of a pivot over one million rows', () => {
  it('writes the pivot rows on display, in slices, and stays bounded', async function () {
    this.timeout(180_000);
    const n = 1_000_000;
    const low = new Uint8Array(n);
    const across = new Uint8Array(n);
    const mid = new Uint16Array(n);
    const value = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const h = Math.imul(i + 1, 2654435761) >>> 0;
      low[i] = h % 7;
      across[i] = (h >>> 3) % 12;
      mid[i] = (h >>> 7) % 500;
      value[i] = ((h >>> 8) % 4001) / 4 - 500;
    }
    const grid = await mount(
      {
        columns: [
          { id: 'low', type: 'number' },
          { id: 'across', type: 'number' },
          { id: 'mid', type: 'number' },
          { id: 'value', type: 'number' },
        ],
        data: { columns: { low, across, mid, value }, rowCount: n },
        pivot: {
          rows: [{ column: 'low' }, { column: 'mid' }],
          columns: [{ column: 'across' }],
          values: [
            { column: 'value', aggregate: 'sum' },
            { column: 'value', aggregate: 'count' },
          ],
          rowTotals: true,
          grandTotal: true,
        },
        statusBar: true,
      },
      { width: 900, height: 420 },
    );
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    const rowCount = 7 + 7 * 500 + 1;
    expect(grid.rowCount).to.equal(rowCount);
    // Reference: one pass over the data. Cell (low, mid | all, across | total).
    const cell = (l: number, m: number, a: number) => ((l * 501 + m) * 13 + a) * 2;
    const ref = new Float64Array(8 * 501 * 13 * 2);
    for (let i = 0; i < n; i++) {
      for (const l of [low[i], 7]) {
        for (const m of l === 7 ? [500] : [mid[i], 500]) {
          for (const a of [across[i], 12]) {
            const at = cell(l, m, a);
            ref[at] += value[i];
            ref[at + 1]++;
          }
        }
      }
    }
    const generated = grid.getPivotColumns();
    expect(generated.length).to.equal(1 + 13 * 2);
    const line = (l: number, m: number, label: string) => {
      const out = [label];
      for (let a = 0; a <= 12; a++) {
        const at = cell(l, m, a);
        out.push(ref[at + 1] === 0 ? '' : String(ref[at]), String(ref[at + 1]));
      }
      return out;
    };
    const lines: string[][] = [];
    for (let l = 0; l < 7; l++) {
      lines.push(line(l, 500, String(l)));
      for (let m = 0; m < 500; m++) lines.push(line(l, m, String(m)));
    }
    lines.push(line(7, 500, 'Total'));
    const bounded = () => {
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.below(60);
      expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.below(1500);
    };

    // CSV of the whole view: every pivot row on display, the total row last.
    const progress = collect<{ rowsDone: number }>(grid, 'ae-grid-export-progress');
    const csv = (await (await grid.exportCsv({ headers: false })).text()).split('\r\n');
    expect(csv.length).to.equal(rowCount + 1);
    for (const i of [0, 1, 2, 250, 501, 502, 1777, rowCount - 2, rowCount - 1]) {
      expect(csv[i], `csv line ${i}`).to.equal(lines[i].join(','));
    }
    let mismatches = 0;
    for (let i = 0; i < rowCount; i++) if (csv[i] !== lines[i].join(',')) mismatches++;
    expect(mismatches).to.equal(0);
    expect(progress.length, 'reported in slices').to.be.above(0);

    // XLSX: the same rows, numbers as numbers, headers flattened to the whole path.
    const sheet = await sheetRows(await grid.exportXlsx({ compress: false }));
    expect(sheet.length).to.equal(rowCount + 1);
    expect(sheet[0]).to.deep.equal(generated.map((col) => col.header));
    for (const i of [0, 3, 501, 2000, rowCount - 1]) {
      expect(sheet[i + 1], `sheet row ${i}`).to.deep.equal(lines[i].filter((text) => text !== ''));
    }

    // A range of 600 rows over every column, copied as raw values; the status bar adds it up.
    const status = statusOf(grid);
    grid.ranges = [
      {
        startRow: 400,
        endRow: 999,
        startColumn: 'pivot:rows',
        endColumn: generated[generated.length - 1].id,
      },
    ];
    await grid.whenIdle();
    const copy = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    expect(copy.rowCount).to.equal(600);
    expect(copy.columnCount).to.equal(27);
    const copied = copy.text.split('\n');
    for (let i = 0; i < 600; i++) {
      if (copied[i] !== lines[400 + i].join('\t')) throw new Error(`copied line ${i} differs`);
    }
    let count = 0;
    let sum = 0;
    for (let i = 400; i < 1000; i++) {
      // The row labels are text; the value cells are numbers.
      for (const text of lines[i].slice(1)) {
        if (text === '') continue;
        count++;
        sum += Number(text);
      }
    }
    await until(() => status.length > 0 && status[status.length - 1].range?.cellCount === 600 * 27);
    const range = status[status.length - 1].range as { count: number; sum: number };
    expect(range.sum).to.equal(sum);
    expect(range.count).to.equal(count);
    bounded();
    grid.scrollToRow(3000);
    await grid.whenIdle();
    bounded();
  });
});

describe('ae-grid integration: the total row and the pinned rows share the bands', () => {
  const pinnedRowsOf = (grid: AeGrid, edge: 'top' | 'bottom') => [
    ...root(grid).querySelectorAll<HTMLElement>(`[part="pinned-${edge}"] [role="row"]`),
  ];
  const totalRow = (grid: AeGrid) =>
    root(grid).querySelector<HTMLElement>('[data-band="total"] [role="row"]');
  const box = (el: Element | null) => (el as HTMLElement).getBoundingClientRect();
  const indexOf = (el: Element | null | undefined) => Number(el?.getAttribute('aria-rowindex'));
  /** Where focus is: the `aria-rowindex` of the focused cell's row and the cell's column. */
  const focusAt = (grid: AeGrid): [number, string] => {
    const el = root(grid).activeElement;
    return [indexOf(el?.parentElement), el?.getAttribute('data-column-id') ?? ''];
  };
  /** Lower edge of what the viewport shows (a horizontal scroll bar is not part of it). */
  const edgeOf = (grid: AeGrid) => box(viewport(grid)).top + viewport(grid).clientHeight;

  it('stacks the pinned bottom rows and the total row, numbers them in reading order and reaches them by keyboard', async () => {
    const data = sales(400);
    const grid = await mount(
      {
        columns: saleColumns,
        data,
        rowId: 'id',
        // A view replaces the whole view state, the total row included: it says both.
        view: { pinned: { left: ['id'], right: [] }, grandTotal: true },
        pinnedRows: { top: [3], bottom: [{ region: 'Target', amount: 12.5 }, 7] },
      },
      { width: 420, height: 400 },
    );
    expect(grid.view.pinned).to.deep.equal({ left: ['id'], right: [] });
    // The total is a row of the view; the pinned rows are not.
    expect(grid.rowCount).to.equal(401);
    expect(grid.getRowKind(400)).to.equal('total');
    // Reading order: header 1, pinned top 2, the rows 3 to 402, pinned bottom 403 and 404, total 405.
    const check = (where: string) => {
      expect(grid.getAttribute('aria-rowcount'), where).to.equal('405');
      const numbers = [...root(grid).querySelectorAll('[role="row"]')].map(indexOf);
      expect(new Set(numbers).size, `${where}: no row number twice`).to.equal(numbers.length);
      expect(Math.min(...numbers), where).to.equal(1);
      expect(Math.max(...numbers), where).to.equal(405);
      expect(pinnedRowsOf(grid, 'top').map(indexOf), where).to.deep.equal([2]);
      expect(pinnedRowsOf(grid, 'bottom').map(indexOf), where).to.deep.equal([403, 404]);
      expect(root(grid).querySelectorAll('[part~="total-row"]').length, where).to.equal(1);
      expect(indexOf(totalRow(grid)), where).to.equal(405);
      // Stacked without gaps down to the lower edge, the total last.
      const [first, second] = pinnedRowsOf(grid, 'bottom').map(box);
      const total = box(totalRow(grid));
      expect(Math.abs(first.bottom - second.top), where).to.be.below(1.5);
      expect(Math.abs(second.bottom - total.top), where).to.be.below(1.5);
      expect(Math.abs(total.bottom - edgeOf(grid)), where).to.be.below(1.5);
      expect(total.height, where).to.be.above(20);
      // No scrolling row shows through below the first pinned bottom row.
      for (const el of root(grid).querySelectorAll('[part="body"] [role="row"]')) {
        const number = indexOf(el);
        expect(number >= 3 && number <= 402, `${where}: body row ${number}`).to.equal(true);
      }
      // The pinned column stays at the inline start in every band.
      const start = box(viewport(grid)).left;
      for (const el of [...pinnedRowsOf(grid, 'bottom'), ...pinnedRowsOf(grid, 'top')]) {
        const id = el.querySelector('[data-column-id="id"]');
        expect(Math.abs(box(id).left - start), `${where}: pinned id cell`).to.be.below(1.5);
      }
      // The total's sum is under its column whenever that column is in view.
      const value = totalRow(grid)?.querySelector('.group-value[data-column-id="amount"]');
      const head = grid.getCellElement(-1, 'amount');
      if (value && head) {
        expect(Math.abs(box(value).right - box(head).right), `${where}: sum`).to.be.below(1.5);
      }
    };
    check('at the start');
    grid.scrollToRow(200);
    await grid.whenIdle();
    check('in the middle');
    viewport(grid).scrollLeft = 10_000;
    await grid.whenIdle();
    check('scrolled sideways');
    expect(viewport(grid).scrollLeft).to.be.above(100);
    expect(grid.getCellElement(-1, 'amount') !== null).to.equal(true);
    grid.scrollToRow(399);
    await grid.whenIdle();
    check('at the end');
    // The last scrolling row ends where the pinned bottom rows begin.
    const lastRow = (grid.getCellElement(399, 'id') as HTMLElement).parentElement;
    expect(indexOf(lastRow)).to.equal(402);
    expect(Math.abs(box(lastRow).bottom - box(pinnedRowsOf(grid, 'bottom')[0]).top)).to.be.below(
      1.5,
    );
    const sum = data.reduce((total, entry) => total + (entry.amount ?? 0), 0);
    expect((grid.getRow(400) as { aggregates: Record<string, number> }).aggregates.amount).to.equal(
      sum,
    );

    // Keyboard: ArrowDown walks the rows in reading order and ArrowUp walks back.
    grid.focusCell(399, 'region');
    await grid.whenIdle();
    expect(focusAt(grid)).to.deep.equal([402, 'region']);
    const walk: number[] = [];
    for (let i = 0; i < 4; i++) {
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      walk.push(focusAt(grid)[0]);
    }
    // The fourth press has nowhere to go.
    expect(walk).to.deep.equal([403, 404, 405, 405]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 400 });
    const back: number[] = [];
    for (let i = 0; i < 3; i++) {
      press(grid, 'ArrowUp');
      await grid.whenIdle();
      back.push(focusAt(grid)[0]);
    }
    expect(back).to.deep.equal([404, 403, 402]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 399, columnId: 'region' });
    // Ctrl+End goes to the last row of the view, which is the total row.
    press(grid, 'End', { ctrlKey: true });
    await grid.whenIdle();
    expect(focusAt(grid)[0]).to.equal(405);
    check('after the keys');
    await expect(grid).to.be.accessible();
  });

  it('draws a range over the total row in its band, copies it, and gives the space back without a total', async () => {
    const data = sales(400);
    const grid = await mount(
      {
        columns: saleColumns,
        data,
        rowId: 'id',
        grandTotal: true,
        pinnedRows: { bottom: [7] },
      },
      { width: 900, height: 400 },
    );
    grid.scrollToRow(399);
    await grid.whenIdle();
    grid.ranges = [{ startRow: 398, endRow: 400, startColumn: 'region', endColumn: 'amount' }];
    await grid.whenIdle();
    const parts = [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')].filter(
      (el) => el.style.display !== 'none',
    );
    expect(parts.length).to.equal(2);
    const inBody = parts.find((el) => el.closest('[part="body"]')) as HTMLElement;
    const inBand = parts.find((el) => el.closest('[data-band="total"]')) as HTMLElement;
    expect(inBody !== undefined && inBand !== undefined).to.equal(true);
    // The part among the rows covers rows 398 and 399 and stops at the pinned row.
    const rowBox = (index: number) =>
      box((grid.getCellElement(index, 'region') as HTMLElement).parentElement);
    expect(Math.abs(box(inBody).top - rowBox(398).top)).to.be.below(1.5);
    expect(Math.abs(box(inBody).bottom - rowBox(399).bottom)).to.be.below(1.5);
    // The part over the total row is where the total row is, under the same columns.
    const total = box(totalRow(grid));
    expect(Math.abs(box(inBand).top - total.top)).to.be.below(1.5);
    expect(Math.abs(box(inBand).bottom - total.bottom)).to.be.below(1.5);
    expect(Math.abs(box(inBand).left - box(inBody).left)).to.be.below(1.5);
    expect(Math.abs(box(inBand).right - box(inBody).right)).to.be.below(1.5);
    expect(Math.abs(box(inBand).left - box(grid.getCellElement(-1, 'region')).left)).to.be.below(
      1.5,
    );
    // The pinned row between them is not part of the range.
    const pinned = box(pinnedRowsOf(grid, 'bottom')[0]);
    expect(box(inBody).bottom).to.be.at.most(pinned.top + 1.5);
    expect(box(inBand).top).to.be.at.least(pinned.bottom - 1.5);
    const copy = (await grid.copy({ values: 'raw', groupRows: true })) as AeGridCopyResult;
    expect(copy.rowCount).to.equal(3);
    const lines = copy.text.split('\n');
    const sum = data.reduce((all, entry) => all + (entry.amount ?? 0), 0);
    expect(lines[2].split('\t').pop()).to.equal(String(sum));

    // A range of the total row alone has only the part in the band.
    grid.ranges = [{ startRow: 400, endRow: 400, startColumn: 'region', endColumn: 'amount' }];
    await grid.whenIdle();
    const shown = [...root(grid).querySelectorAll<HTMLElement>('[part="range"]')].filter(
      (el) => el.style.display !== 'none',
    );
    expect(shown.length).to.equal(1);
    expect(shown[0].closest('[data-band="total"]') !== null).to.equal(true);

    // Without the total the band is gone and the pinned row is the last thing in the grid.
    grid.ranges = [{ startRow: 398, endRow: 399, startColumn: 'region', endColumn: 'amount' }];
    grid.grandTotal = false;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(400);
    expect(totalRow(grid) === null).to.equal(true);
    expect(root(grid).querySelectorAll('[data-band="total"] [part="range"]').length).to.equal(0);
    expect(grid.getAttribute('aria-rowcount')).to.equal('402');
    expect(indexOf(pinnedRowsOf(grid, 'bottom')[0])).to.equal(402);
    expect(Math.abs(box(pinnedRowsOf(grid, 'bottom')[0]).bottom - edgeOf(grid))).to.be.below(1.5);
    grid.scrollToRow(399);
    await grid.whenIdle();
    expect(Math.abs(rowBox(399).bottom - box(pinnedRowsOf(grid, 'bottom')[0]).top)).to.be.below(
      1.5,
    );
    await expect(grid).to.be.accessible();
  });
});

interface RowsRequest {
  requestId: number;
  startRow: number;
  endRow: number;
  sort: Array<{ column: string; direction: string }>;
  filters: Record<string, unknown>;
  quickFilter: string;
}

/**
 * A server in the test: it holds the sales table (in its own order, whatever sort it is asked
 * for) and answers the grid's requests the way a page would. `mute(request)` leaves one unanswered.
 */
function serve(grid: AeGrid, total: number, mute: (request: RowsRequest) => boolean = () => false) {
  const requests: RowsRequest[] = [];
  const rowsOf = new Map<number, Sale>();
  let open = 0;
  grid.addEventListener('ae-grid-rows-request', (event) => {
    const request = (event as CustomEvent<RowsRequest>).detail;
    requests.push(request);
    if (mute(request)) return;
    open++;
    setTimeout(() => {
      const out: Sale[] = [];
      for (let i = request.startRow; i < Math.min(request.endRow, total); i++) {
        // The same object for a row every time, as a page that caches would give.
        let entry = rowsOf.get(i);
        if (!entry) rowsOf.set(i, (entry = saleAt(i)));
        out.push(entry);
      }
      grid.provideRows(request.requestId, { rows: out, rowCount: total });
      open--;
    }, 2);
  });
  return {
    requests,
    rowsOf,
    /** Until the grid has asked for what it shows, the answers are in and the grid has painted. */
    async settle(): Promise<void> {
      for (let round = 0; round < 60; round++) {
        const seen = requests.length;
        await grid.whenIdle();
        await wait(25);
        if (open === 0 && requests.length === seen) {
          await grid.whenIdle();
          return;
        }
      }
      throw new Error('the grid kept asking for rows');
    },
  };
}

describe('ae-grid integration: server-side rows with the other layers', () => {
  const saleIds = saleColumns.map((column) => column.id);
  const shown = (grid: AeGrid, index: number) =>
    texts((grid.getCellElement(index, 'id') as HTMLElement).parentElement as Element);
  const expected = (i: number) => {
    const entry = saleAt(i);
    return [
      String(entry.id),
      entry.region,
      entry.product,
      String(entry.year),
      entry.half,
      entry.amount === null ? '' : String(entry.amount),
      String(entry.qty),
    ];
  };

  it('leaves pivot, groups, the total row and aggregates out while rows are remote, with one warning, and brings them back', async () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...parts: unknown[]) => {
      warnings.push(parts.join(' '));
    };
    try {
      const pivot = {
        rows: ['region'],
        columns: ['year'],
        values: [{ column: 'amount', aggregate: 'sum' as const }],
        grandTotal: true,
      };
      const grid = await mount({
        columns: saleColumns,
        rowId: 'id',
        statusBar: true,
        group: [{ column: 'region' }],
        grandTotal: true,
        aggregates: { qty: 'sum' },
        pivot,
        sort: [{ column: 'amount', direction: 'desc' }],
      });
      const server = serve(grid, 100_000);
      grid.remote = { rowCount: 100_000, debounce: 0 };
      await server.settle();
      const told = () =>
        warnings.filter((text) => text.includes('are not applied while rows are remote')).length;
      const plain = (count: number) => {
        // The rows as the server gives them: no group rows, no total row, the columns as set.
        expect(grid.rowCount).to.equal(count);
        expect(headerIds(grid)).to.deep.equal(saleIds);
        expect(grid.getRowKind(0)).to.equal('data');
        expect(grid.getRowKind(count - 1)).to.equal('data');
        expect(grid.getAttribute('role')).to.equal('grid');
        expect(grid.getAttribute('aria-rowcount')).to.equal(String(count + 1));
        expect(
          root(grid).querySelectorAll('[part~="group-row"], [part~="total-row"]').length,
        ).to.equal(0);
        expect(root(grid).querySelectorAll('[part~="header-group-row"]').length).to.equal(0);
        expect(shown(grid, 0)).to.deep.equal(expected(0));
        expect(shown(grid, 5)).to.deep.equal(expected(5));
      };
      plain(100_000);
      expect(told()).to.equal(1);
      // Sorting stays the server's: every request carries it, untouched by the pivot.
      const last = () => server.requests[server.requests.length - 1];
      expect(last().sort.length).to.equal(1);
      expect(last().sort[0]).to.deep.include({ column: 'amount', direction: 'desc' });
      // The settings are kept and reported, they are just not applied.
      expect(grid.pivot?.rows[0]).to.deep.include({ column: 'region' });
      expect(grid.group).to.deep.equal([{ column: 'region' }]);
      expect(grid.grandTotal).to.equal(true);
      expect(grid.view.pivot?.rows[0]).to.deep.include({ column: 'region' });

      // Changing them while remote neither hangs nor warns again.
      grid.group = [{ column: 'product' }];
      grid.aggregates = { qty: 'max', amount: 'min' };
      grid.pivot = { ...pivot, rows: ['product'] };
      grid.sort = [{ column: 'qty', direction: 'asc' }];
      await server.settle();
      plain(100_000);
      expect(told()).to.equal(1);
      expect(last().sort.length).to.equal(1);
      expect(last().sort[0]).to.deep.include({ column: 'qty', direction: 'asc' });
      grid.scrollToRow(99_999);
      await server.settle();
      expect(shown(grid, 99_999)).to.deep.equal(expected(99_999));
      await expect(grid).to.be.accessible();

      // Local rows again: the pivot is applied to them.
      grid.remote = null;
      grid.data = sales(600);
      await grid.whenIdle();
      expect(grid.getCellElement(-1, 'pivot:rows') !== null).to.equal(true);
      expect(grid.getCellElement(-1, 'region') === null).to.equal(true);
      expect(grid.getAttribute('role')).to.equal('treegrid');
      // Three products and the pivot's own total row.
      expect(grid.rowCount).to.equal(4);
      // And remote once more: suspended again, the user's columns are back.
      const before = server.requests.length;
      grid.remote = { rowCount: 100_000, debounce: 0 };
      await server.settle();
      expect(server.requests.length).to.be.above(before);
      plain(100_000);
      // Without the pivot and the groups there is nothing to say.
      grid.pivot = null;
      grid.group = [];
      grid.grandTotal = false;
      grid.aggregates = {};
      await server.settle();
      plain(100_000);
      expect(told()).to.equal(1);
    } finally {
      console.warn = original;
    }
  });

  it('counts loaded rows in the status bar, reads, copies, exports, edits and pastes loaded rows only, and gives up on a request nobody answers', async () => {
    const total = 10_000;
    const grid = await mount({
      columns: saleColumns.map((column) => ({ ...column, editable: true })),
      rowId: 'id',
      statusBar: true,
      editMode: 'apply',
    });
    const status = statusOf(grid) as Array<Record<string, unknown>>;
    // Rows 300 to 399 are never answered.
    const server = serve(grid, total, (request) => request.startRow === 300);
    grid.remote = { rowCount: total, debounce: 0, timeout: 1000 };
    await server.settle();
    const lastStatus = () => status[status.length - 1] as Record<string, unknown>;
    await until(() => status.length > 0 && lastStatus().loadedRowCount === 100);
    expect(lastStatus()).to.deep.include({ rowCount: total, filteredRowCount: total });
    const bar = () => root(grid).querySelector('[part="status-bar"]') as HTMLElement;
    const barItem = (name: string) =>
      bar().querySelector(`[data-item="${name}"]`)?.textContent ?? null;
    expect(barItem('rows')).to.equal('Rows: 10,000');
    expect(barItem('loaded')).to.equal('Loaded: 100');

    // A range over rows 90 to 109: rows 100 and up are not loaded.
    grid.ranges = [{ startRow: 90, endRow: 109, startColumn: 'amount', endColumn: 'qty' }];
    await grid.whenIdle();
    const reference = (from: number, to: number) => {
      let count = 0;
      let sum = 0;
      for (let i = from; i <= to; i++) {
        const entry = saleAt(i);
        for (const value of [entry.amount, entry.qty]) {
          if (value === null) continue;
          count++;
          sum += value;
        }
      }
      return { count, sum };
    };
    await until(() => (lastStatus().range as { cellCount?: number } | null)?.cellCount === 40);
    // Whether the rest was loaded by now or not, the numbers say what they cover.
    const first = lastStatus().range as { count: number; sum: number; partial?: true };
    if (first.partial) {
      expect(first).to.deep.include(reference(90, 99));
      expect(barItem('partial')).to.equal('Of: the loaded rows');
    }
    // The grid loads what it shows: scroll there, and the numbers are those of all twenty rows.
    grid.scrollToRow(105);
    await server.settle();
    await until(() => {
      const range = lastStatus().range as { count: number; partial?: true } | null;
      return range !== null && !range.partial && range.count === reference(90, 109).count;
    });
    expect(lastStatus().range).to.deep.include(reference(90, 109));
    expect((lastStatus().range as object).hasOwnProperty('partial')).to.equal(false);
    expect(barItem('partial')).to.equal(null);
    expect(lastStatus().loadedRowCount).to.equal(200);

    // Copy and export hold the loaded rows of the range, in order.
    grid.ranges = [{ startRow: 195, endRow: 204, startColumn: 'id', endColumn: 'region' }];
    await grid.whenIdle();
    const copy = (await grid.copy({ values: 'raw' })) as AeGridCopyResult;
    const lines = copy.text.split('\n');
    expect(lines).to.deep.equal([195, 196, 197, 198, 199].map((i) => `${i}\t${saleAt(i).region}`));
    const csv = await (await grid.exportCsv({ scope: 'range', headers: false })).text();
    expect(csv.trim().split(/\r?\n/)).to.deep.equal(
      [195, 196, 197, 198, 199].map((i) => `${i},${saleAt(i).region}`),
    );
    const whole = await (await grid.exportCsv({ headers: false })).text();
    expect(whole.trim().split(/\r?\n/).length).to.equal(200);

    // Paste over loaded and not loaded rows: only loaded rows take values.
    grid.ranges = [{ startRow: 198, endRow: 201, startColumn: 'qty', endColumn: 'qty' }];
    await grid.whenIdle();
    const pasted = grid.paste('41\n42\n43\n44');
    await grid.whenIdle();
    expect(pasted !== null).to.equal(true);
    expect((server.rowsOf.get(198) as Sale).qty).to.equal(41);
    expect((server.rowsOf.get(199) as Sale).qty).to.equal(42);
    // Rows 200 and 201 were not loaded: when they arrive they hold the server's values.
    grid.scrollToRow(203);
    await server.settle();
    expect(shown(grid, 198)[6]).to.equal('41');
    expect(shown(grid, 200)).to.deep.equal(expected(200));
    expect(shown(grid, 201)).to.deep.equal(expected(201));
    // An edit of a loaded row works as always; one of a row that is not loaded is refused.
    const edits = grid.applyEdits([
      { rowId: 199, columnId: 'qty', value: 7 },
      { rowId: 5000, columnId: 'qty', value: 7 },
    ]);
    expect(edits.applied).to.equal(1);
    expect(edits.rejected.length).to.equal(1);
    expect((server.rowsOf.get(199) as Sale).qty).to.equal(7);

    // The block nobody answers: whenIdle() does not wait for it, and after `timeout` its rows
    // are shown as failed, with a way to ask again.
    grid.ranges = [];
    grid.scrollToRow(350);
    const asked = performance.now();
    await grid.whenIdle();
    expect(performance.now() - asked).to.be.below(900);
    await wait(60);
    const muted = server.requests.filter((request) => request.startRow === 300);
    expect(muted.length).to.equal(1);
    expect(grid.getRowKind(350)).to.equal('data');
    expect(grid.getRow(350)?.data).to.equal(null);
    expect(
      (grid.getCellElement(350, 'id') as HTMLElement).parentElement?.getAttribute('aria-busy'),
    ).to.equal('true');
    await until(() => grid.getRowKind(350) === 'error');
    expect(performance.now() - asked).to.be.above(900);
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part="row-error"]').length).to.be.above(0);
    expect(root(grid).querySelector('[part="row-error"]')?.textContent).to.contain(
      'did not answer in time',
    );
    // The late answer is outdated; Retry asks again.
    expect(grid.provideRows(muted[0].requestId, { rows: [saleAt(300)] })).to.equal(false);
    (root(grid).querySelector('[part="retry-button"]') as HTMLElement).dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
    );
    await wait(30);
    expect(server.requests.filter((request) => request.startRow === 300).length).to.equal(2);
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid integration: master/detail, row heights and the bands', () => {
  const box = (el: Element | null | undefined) => (el as HTMLElement).getBoundingClientRect();
  const rowOf = (grid: AeGrid, index: number, columnId = 'id') =>
    (grid.getCellElement(index, columnId) as HTMLElement).parentElement as HTMLElement;
  const toggles = (grid: AeGrid) => root(grid).querySelectorAll('[part="detail-toggle"]').length;
  const pinnedBottom = (grid: AeGrid) =>
    root(grid).querySelector('[part="pinned-bottom"]') as HTMLElement;
  const DETAIL = { template: 'keyValue' as const, fields: ['region', 'product'], height: 120 };
  /** Sum and count of the numbers in `amount` and `qty` of these sales. */
  const numbersOf = (entries: Sale[]) => {
    let count = 0;
    let sum = 0;
    for (const entry of entries) {
      for (const value of [entry.amount, entry.qty]) {
        if (value === null) continue;
        count++;
        sum += value;
      }
    }
    return { count, sum };
  };

  it('opens details inside groups, between the bands and the total row, under a range and the status bar', async () => {
    const data = sales(2000);
    const grid = await mount(
      {
        columns: saleColumns,
        data,
        rowId: 'id',
        detail: DETAIL,
        group: [{ column: 'region' }],
        grandTotal: true,
        statusBar: true,
        pinnedRows: { bottom: [{ region: 'Target', amount: 1 }] },
      },
      { width: 900, height: 460 },
    );
    const status = statusOf(grid);
    grid.expandAll();
    await grid.whenIdle();
    const count = grid.rowCount;
    expect(count).to.equal(2000 + 4 + 1);
    expect(grid.getRowKind(0)).to.equal('group');
    expect(grid.getRowKind(1)).to.equal('data');
    expect(grid.getRowKind(count - 1)).to.equal('total');
    const rowCountAttr = grid.getAttribute('aria-rowcount');
    // Group rows and the total row have no toggle; every data row has one.
    expect(rowOf(grid, 1).querySelectorAll('[part="detail-toggle"]').length).to.equal(1);
    expect(
      root(grid).querySelectorAll(
        '[part~="group-row"] [part="detail-toggle"], [part~="total-row"] [part="detail-toggle"]',
      ).length,
    ).to.equal(0);
    const plain = box(rowOf(grid, 1)).height;
    const second = (grid.getRow(2) as { rowId: number }).rowId;
    const events: Array<Record<string, unknown>> = [];
    grid.addEventListener('ae-grid-detail-toggle', (event) =>
      events.push((event as CustomEvent<Record<string, unknown>>).detail),
    );
    expect(grid.setDetailExpanded(second, true)).to.equal(true);
    await grid.whenIdle();
    expect(events.length).to.equal(1);
    expect(events[0]).to.deep.include({ rowId: second, rowIndex: 2, expanded: true });
    // The row is taller; nothing else about the rows changed.
    expect(grid.rowCount).to.equal(count);
    expect(grid.getAttribute('aria-rowcount')).to.equal(rowCountAttr);
    expect(Math.abs(box(rowOf(grid, 2)).height - (plain + 120))).to.be.below(1.5);
    expect(Math.abs(box(rowOf(grid, 3)).top - box(rowOf(grid, 2)).bottom)).to.be.below(1.5);
    // The detail region (the element around what `getDetailElement()` returns) fills the rest.
    const region = grid.getDetailElement(second)?.closest('[part="detail"]');
    expect(Math.abs(box(region).bottom - box(rowOf(grid, 2)).bottom)).to.be.below(1.5);
    expect(Math.abs(box(region).height - 120)).to.be.below(1.5);
    // A range across the open detail covers the cells of the rows as they are now, in two
    // pieces: the detail of row 2 is not part of it.
    grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'amount', endColumn: 'qty' }];
    await grid.whenIdle();
    const pieces = shownRanges(grid).map(box);
    expect(pieces.length).to.equal(2);
    expect(Math.abs(pieces[0].top - box(rowOf(grid, 1)).top)).to.be.below(1.5);
    expect(Math.abs(pieces[0].bottom - box(grid.getCellElement(2, 'qty')).bottom)).to.be.below(1.5);
    expect(Math.abs(pieces[1].top - box(rowOf(grid, 3)).top)).to.be.below(1.5);
    expect(Math.abs(pieces[1].bottom - box(rowOf(grid, 4)).bottom)).to.be.below(1.5);
    expect(pieces[1].top - pieces[0].bottom).to.be.above(110);
    const picked = [1, 2, 3, 4].map((i) => (grid.getRow(i) as { data: Sale }).data);
    await until(() => status.length > 0 && status[status.length - 1].range?.cellCount === 8);
    expect(status[status.length - 1].range).to.deep.include(numbersOf(picked));

    // Closing the group hides the row and its detail; the state is kept for when it is back.
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    expect(grid.getDetailElement(second) === null).to.equal(true);
    expect(grid.isDetailExpanded(second)).to.equal(true);
    expect(grid.view.detailExpanded).to.deep.equal([second]);
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    expect(grid.getDetailElement(second) !== null).to.equal(true);
    expect(grid.indexOfRow(second)).to.equal(2);
    expect(Math.abs(box(rowOf(grid, 2)).height - (plain + 120))).to.be.below(1.5);

    // At the end: the last data row with an open detail ends where the pinned row begins, and
    // the total row is below that.
    grid.ranges = [];
    const lastData = count - 2;
    const lastId = (grid.getRow(lastData) as { rowId: number }).rowId;
    grid.setDetailExpanded(lastId, true);
    grid.scrollToRow(lastData);
    await grid.whenIdle();
    viewport(grid).scrollTop = viewport(grid).scrollHeight;
    await grid.whenIdle();
    expect(Math.abs(box(rowOf(grid, lastData)).height - (plain + 120))).to.be.below(1.5);
    expect(Math.abs(box(rowOf(grid, lastData)).bottom - box(pinnedBottom(grid)).top)).to.be.below(
      1.5,
    );
    const total = box(root(grid).querySelector('[part~="total-row"]'));
    expect(Math.abs(total.top - box(pinnedBottom(grid)).bottom)).to.be.below(1.5);
    expect(root(grid).querySelector('[part~="total-row"]')?.getAttribute('aria-rowindex')).to.equal(
      rowCountAttr,
    );
    // ArrowDown from the row with the open detail walks into the pinned row and on to the total.
    grid.focusCell(lastData, 'region');
    await grid.whenIdle();
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(root(grid).activeElement?.getAttribute('part')).to.equal('pinned-cell');
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(grid.activeCell).to.deep.include({ rowIndex: count - 1 });
    await expect(grid).to.be.accessible();

    // A pivot has no rows to open: the toggles go, and come back with the open details.
    grid.pivot = {
      rows: ['region'],
      columns: ['year'],
      values: [{ column: 'amount', aggregate: 'sum' }],
    };
    await grid.whenIdle();
    expect(toggles(grid)).to.equal(0);
    expect(grid.getCellElement(-1, 'ae-grid:detail') === null).to.equal(true);
    expect(grid.getDetailElement(second) === null).to.equal(true);
    grid.pivot = null;
    await grid.whenIdle();
    grid.scrollToRow(0);
    await grid.whenIdle();
    expect(toggles(grid)).to.be.above(3);
    expect(grid.isDetailExpanded(second)).to.equal(true);
    expect(grid.getDetailElement(second) !== null).to.equal(true);
  });

  it('keeps rows exact with open details in ten million server rows, between pinned rows, under a range', async () => {
    const total = 10_000_000;
    const grid = await mount(
      {
        columns: saleColumns,
        rowId: 'id',
        detail: DETAIL,
        statusBar: true,
        pinnedRows: { top: [{ region: 'Target', amount: 1 }], bottom: [total - 3] },
      },
      { width: 900, height: 460 },
    );
    const status = statusOf(grid);
    const server = serve(grid, total);
    grid.remote = { rowCount: total, debounce: 0 };
    // Open before the rows are loaded: the state is by id.
    grid.setDetailExpanded(total - 10, true);
    grid.setDetailExpanded(4, true);
    await server.settle();
    const top = root(grid).querySelector('[part="pinned-top"]') as HTMLElement;
    const bounded = () => {
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.below(80);
      expect(server.rowsOf.size).to.be.below(6000);
    };
    const plain = box(rowOf(grid, 1)).height;
    expect(Math.abs(box(rowOf(grid, 4)).height - (plain + 120))).to.be.below(1.5);
    expect(Math.abs(box(rowOf(grid, 5)).top - box(rowOf(grid, 4)).bottom)).to.be.below(1.5);
    // The header, the pinned top row and the rows; the row pinned by id is not loaded yet.
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(total + 2));
    expect(rowOf(grid, 0).getAttribute('aria-rowindex')).to.equal('3');
    bounded();

    // The far end, by row and by the scroll bar's end.
    grid.scrollToRow(total - 10);
    await server.settle();
    const open = rowOf(grid, total - 10);
    expect(open.getAttribute('aria-rowindex')).to.equal(String(total - 10 + 3));
    expect(Math.abs(box(open).height - (plain + 120))).to.be.below(1.5);
    expect(Math.abs(box(rowOf(grid, total - 9)).top - box(open).bottom)).to.be.below(1.5);
    expect(texts(open).slice(1)).to.deep.equal(
      [String(total - 10), saleAt(total - 10).region, saleAt(total - 10).product].concat(
        texts(open).slice(4),
      ),
    );
    viewport(grid).scrollTop = viewport(grid).scrollHeight;
    await server.settle();
    // The last row ends where the pinned bottom row begins; the row pinned by id is loaded now.
    expect(Math.abs(box(rowOf(grid, total - 1)).bottom - box(pinnedBottom(grid)).top)).to.be.below(
      1.5,
    );
    expect(pinnedBottom(grid).textContent).to.contain(saleAt(total - 3).product);
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(total + 3));
    expect(
      pinnedBottom(grid).querySelector('[role="row"]')?.getAttribute('aria-rowindex'),
    ).to.equal(String(total + 3));
    // A range over the open detail: the rectangle and the numbers are those of the rows.
    grid.ranges = [
      { startRow: total - 11, endRow: total - 8, startColumn: 'amount', endColumn: 'qty' },
    ];
    await grid.whenIdle();
    // The detail of row total - 10 is open inside it: two pieces, around the detail.
    const pieces = shownRanges(grid).map(box);
    expect(pieces.length).to.equal(2);
    expect(Math.abs(pieces[0].top - box(rowOf(grid, total - 11)).top)).to.be.below(1.5);
    expect(
      Math.abs(pieces[0].bottom - box(grid.getCellElement(total - 10, 'qty')).bottom),
    ).to.be.below(1.5);
    expect(Math.abs(pieces[1].top - box(rowOf(grid, total - 9)).top)).to.be.below(1.5);
    expect(Math.abs(pieces[1].bottom - box(rowOf(grid, total - 8)).bottom)).to.be.below(1.5);
    await until(() => status.length > 0 && status[status.length - 1].range?.cellCount === 8);
    expect(status[status.length - 1].range).to.deep.include(
      numbersOf([11, 10, 9, 8].map((back) => saleAt(total - back))),
    );
    // The keyboard walks row by row across the open detail and stays between the bands.
    grid.focusCell(total - 12, 'region');
    await grid.whenIdle();
    for (let i = total - 11; i <= total - 8; i++) {
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      expect(grid.activeCell).to.deep.include({ rowIndex: i, rowId: i });
      const cellBox = box(root(grid).activeElement);
      expect(cellBox.top).to.be.at.least(box(top).bottom - 1.5);
      expect(cellBox.bottom).to.be.at.most(box(pinnedBottom(grid)).top + 1.5);
    }
    bounded();
    // The middle of the table.
    grid.scrollToRow(5_000_000);
    await server.settle();
    expect(texts(rowOf(grid, 5_000_000))[2]).to.equal(saleAt(5_000_000).region);
    expect(rowOf(grid, 5_000_000).getAttribute('aria-rowindex')).to.equal('5000003');
    bounded();
    await expect(grid).to.be.accessible();
  });

  it('walks the header rows of a pivot, the column headers, a pinned row and the first row with the arrow keys', async () => {
    const grid = await mount({
      columns: saleColumns,
      data: sales(600),
      rowId: 'id',
      pivot: {
        rows: ['region'],
        columns: ['year', 'half'],
        values: [{ column: 'amount', aggregate: 'sum' }],
      },
      pinnedRows: { top: [{ 'pivot:rows': 'Pinned' }] },
    });
    const at = (): number =>
      Number(root(grid).activeElement?.closest('[role="row"]')?.getAttribute('aria-rowindex'));
    const column = grid.getPivotColumns()[0].id;
    // Reading order: two header rows of the pivot, the column headers, the pinned row, the rows.
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 4));
    grid.focusCell(0, column);
    await grid.whenIdle();
    expect(at()).to.equal(5);
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      press(grid, 'ArrowUp');
      await grid.whenIdle();
      seen.push(at());
    }
    expect(seen).to.deep.equal([4, 3, 2, 1, 1]);
    // Header group cells take the focus; the active cell is the column header below them.
    expect(grid.activeCell).to.deep.include({ rowIndex: -1 });
    const back: number[] = [];
    for (let i = 0; i < 5; i++) {
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      back.push(at());
    }
    expect(back).to.deep.equal([2, 3, 4, 5, 6]);
    expect(grid.activeCell).to.deep.include({ rowIndex: 1, columnId: column });
    const numbers = [...root(grid).querySelectorAll('[role="row"]')].map((el) =>
      Number(el.getAttribute('aria-rowindex')),
    );
    expect(new Set(numbers).size).to.equal(numbers.length);
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid integration: one view carries the state of every layer', () => {
  it('round-trips columns, sort, filters, groups, the total, aggregates, open details, pinned rows and ranges through JSON', async () => {
    const data = sales(800);
    const props = {
      columns: saleColumns,
      data,
      rowId: 'id',
      detail: { template: 'keyValue' as const, fields: ['region', 'product'], height: 96 },
      statusBar: true,
    };
    const grid = await mount(props, { width: 900, height: 460 });
    // Every piece of state through the interface it belongs to.
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    grid.filters = { qty: { kind: 'number', op: 'gte', value: 2 } };
    grid.quickFilter = 'a';
    grid.moveColumn('qty', 1);
    grid.setColumnWidth('region', 180);
    grid.setColumnPin('product', 'left');
    grid.setColumnVisible('half', false);
    grid.group = [{ column: 'region' }];
    grid.grandTotal = true;
    grid.aggregates = { qty: 'max' };
    await grid.whenIdle();
    grid.expandAll();
    grid.setGroupExpanded(['South'], false);
    await grid.whenIdle();
    const open = [2, 5].map((index) => (grid.getRow(index) as { rowId: number }).rowId);
    for (const id of open) grid.setDetailExpanded(id, true);
    grid.pinnedRows = { top: [open[0]], bottom: [data[10].id, { region: 'Target', amount: 1 }] };
    grid.ranges = [
      { startRow: 1, endRow: 6, startColumn: 'qty', endColumn: 'amount' },
      { startRow: 9, endRow: 9, startColumn: 'region', endColumn: 'region' },
    ];
    await grid.whenIdle();
    const saved = JSON.parse(JSON.stringify(grid.getView({ ranges: true }))) as AeGridView;
    // The view says all of it.
    expect(saved).to.deep.include({
      quickFilter: 'a',
      hidden: ['half'],
      pinned: { left: ['product'], right: [] },
      group: [{ column: 'region' }],
      grandTotal: true,
      aggregates: { qty: 'max' },
      detailExpanded: open,
      pinnedRows: { top: [open[0]], bottom: [data[10].id] },
    });
    expect(saved.columnOrder?.indexOf('qty')).to.equal(1);
    expect(saved.columnWidths?.region).to.equal(180);
    expect(saved.expansion).to.deep.equal({ default: 'expanded', toggled: [['South']] });
    expect(saved.ranges?.length).to.equal(2);
    expect(saved.sort?.[0]).to.deep.include({ column: 'amount', direction: 'desc' });

    const picture = (target: AeGrid) => ({
      rowCount: target.rowCount,
      ariaRowCount: target.getAttribute('aria-rowcount'),
      headers: headerIds(target),
      rows: [0, 1, 2, 3, 4, 5, 6, 7].map((index) => {
        const entry = target.getRow(index) as { rowId: unknown; kind?: string };
        const first = target.getCellElement(index, entry.kind ? 'product' : 'id') as HTMLElement;
        // Cells in column order: DOM order is not visual order.
        return [entry.kind ?? 'data', entry.rowId, texts(first.parentElement as Element).join('|')];
      }),
      details: root(target).querySelectorAll('[part="detail"]').length,
      pinned: [...root(target).querySelectorAll('[part="pinned-row"]')].map(
        (el) => `${el.getAttribute('aria-rowindex')}:${texts(el).join('|')}`,
      ),
      total: root(target).querySelector('[part~="total-row"]')?.textContent,
      ranges: target.ranges,
      rangeParts: shownRanges(target).length,
      widths: headerCells(target).map((el) => Math.round(el.getBoundingClientRect().width)),
    });
    const before = picture(grid);
    expect(before.details).to.equal(2);
    expect(before.pinned.length).to.equal(3);

    // A fresh grid with the same data and settings, and nothing but the saved view.
    const fresh = await mount(props, { width: 900, height: 460 });
    const changes: string[] = [];
    fresh.addEventListener('ae-grid-view-change', (event) =>
      changes.push((event as CustomEvent<{ reason: string }>).detail.reason),
    );
    fresh.view = saved;
    await fresh.whenIdle();
    expect(fresh.pinnedRows).to.deep.equal({ top: [open[0]], bottom: [data[10].id] });
    // The row object pinned at the bottom is not view state: the page sets it, the ids stay.
    fresh.pinnedRows = {
      ...fresh.pinnedRows,
      bottom: [data[10].id, { region: 'Target', amount: 1 }],
    };
    await fresh.whenIdle();
    expect(JSON.parse(JSON.stringify(fresh.getView({ ranges: true })))).to.deep.equal(saved);
    expect(picture(fresh)).to.deep.equal(before);
    await until(() => {
      const bar = root(fresh).querySelector('[part="status-range"]')?.textContent ?? '';
      return bar === root(grid).querySelector('[part="status-range"]')?.textContent && bar !== '';
    });
    await expect(fresh).to.be.accessible();
    // Assigning the same view again changes nothing.
    const quiet = changes.length;
    fresh.view = JSON.parse(JSON.stringify(saved)) as AeGridView;
    await fresh.whenIdle();
    expect(picture(fresh)).to.deep.equal(before);
    expect(changes.length - quiet).to.be.at.most(1);
  });
});

describe('ae-grid integration: every text of every layer is a message', () => {
  // Every message is replaced by a marker without Latin letters, and so are the headers and the
  // values. Whatever Latin text is then found in the shadow DOM, in an attribute read to users or
  // in an announcement was written past the message table.
  const markers = (): Record<string, string> => {
    const defaults = (customElements.get('ae-grid') as unknown as typeof AeGrid).defaultMessages;
    return Object.fromEntries(Object.keys(defaults).map((key, i) => [key, `§${i}`]));
  };
  const ATTRIBUTES = [
    'aria-label',
    'aria-description',
    'aria-roledescription',
    'aria-valuetext',
    'aria-placeholder',
    'placeholder',
    'title',
    'alt',
  ];
  const latin = (text: string) => /[A-Za-z]{2,}/.test(text.replace(/§\d+/g, ''));

  function leaks(grid: AeGrid): string[] {
    const bad: string[] = [];
    const visit = (shadow: ShadowRoot) => {
      const walker = document.createTreeWalker(shadow, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.tagName === 'STYLE') continue;
        const text = node.nodeValue ?? '';
        if (latin(text)) {
          bad.push(
            `"${text.trim()}" in <${parent.tagName.toLowerCase()} part="${parent.getAttribute('part')}" class="${parent.className}">`,
          );
        }
      }
      for (const el of shadow.querySelectorAll('*')) {
        for (const name of ATTRIBUTES) {
          const value = el.getAttribute(name);
          if (value !== null && latin(value)) bad.push(`${name}="${value}"`);
        }
        // A nested grid of a detail speaks with the same messages.
        if (el.shadowRoot && el.localName === 'ae-grid') visit(el.shadowRoot);
      }
    };
    visit(root(grid));
    return bad;
  }

  /** Everything the grids announce while a test runs. */
  function listen(): { said: string[]; stop(): void } {
    let region = document.querySelector('[data-ae-grid-announcer]');
    if (!region) {
      region = document.createElement('div');
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('data-ae-grid-announcer', '');
      document.body.appendChild(region);
    }
    const said: string[] = [];
    const observer = new MutationObserver(() => {
      const text = (region as Element).textContent ?? '';
      if (text) said.push(text);
    });
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    return { said, stop: () => observer.disconnect() };
  }

  const WORDS = ['αβγ', 'δεζ', 'ηθι', ''];
  const columns = [
    { id: 'n', header: 'Ν', type: 'number' as const, aggregate: 'sum' as const, width: 90 },
    {
      id: 't',
      header: 'Τ',
      width: 140,
      editable: true,
      tooltip: true,
      editor: { kind: 'textarea' as const, required: true },
      conditional: [{ when: { op: 'contains' as const, value: 'β' }, tone: 'positive' as const }],
    },
    {
      id: 'k',
      header: 'Κ',
      type: 'number' as const,
      width: 90,
      editable: true,
      editor: { min: 0 },
    },
    {
      id: 'b',
      header: 'Β',
      type: 'boolean' as const,
      format: { kind: 'boolean' as const, trueText: '✓', falseText: '✗' },
      width: 90,
    },
  ];
  const makeRows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: i,
      n: i * 3,
      t: WORDS[i % WORDS.length],
      k: i % 5,
      b: i % 2 === 0,
      more: [{ x: i, y: 'λμ' }],
    }));

  it('finds no text outside the message table in a flat grid with every option on', async function () {
    this.timeout(60000);
    const heard = listen();
    const grid = await mount(
      {
        columns,
        data: makeRows(60),
        rowId: 'id',
        messages: markers(),
        editMode: 'apply',
        selectionMode: 'multiple',
        checkboxSelection: true,
        filterRow: true,
        statusBar: true,
        rowNumbers: true,
        rowDrag: true,
        grandTotal: true,
        pinnedRows: { top: [0], bottom: [{ t: 'νξο', n: 1 }] },
        detail: {
          template: 'keyValue',
          fields: [
            { field: 't', label: 'Τ' },
            { field: 'n', label: 'Ν' },
          ],
          height: 80,
        },
        columnGroups: [{ id: 'g', header: 'Γ', children: ['n', 't'], collapsible: true }],
      },
      { width: 900, height: 420 },
    );
    await grid.whenIdle();
    expect(leaks(grid), 'at rest').to.deep.equal([]);

    // The status bar with numbers selected, an open detail, a collapsed column group.
    grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'n', endColumn: 'k' }];
    grid.setDetailExpanded(2, true);
    await grid.whenIdle();
    await wait(450);
    expect(leaks(grid), 'range, status bar and detail').to.deep.equal([]);
    grid.setColumnGroupCollapsed('g', true);
    await grid.whenIdle();
    grid.setColumnGroupCollapsed('g', false);
    await grid.whenIdle();

    // Filters, a compound one among them: the filter row's summaries and the header labels.
    grid.filters = {
      t: {
        kind: 'compound',
        join: 'or',
        conditions: [
          { kind: 'text', op: 'contains', value: 'β' },
          { kind: 'text', op: 'startsWith', value: 'η' },
        ],
      },
      n: { kind: 'number', op: 'gte', value: 3 },
    };
    await grid.whenIdle();
    expect(leaks(grid), 'filters in force').to.deep.equal([]);

    // The column menu (with the aggregate chooser), the filter panels and the chooser.
    for (const id of ['n', 't', 'b']) {
      grid.openColumnMenu(id);
      await grid.whenIdle();
      expect(leaks(grid), `menu of ${id}`).to.deep.equal([]);
      const sub = [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.getAttribute('aria-haspopup') === 'true' || el.hasAttribute('aria-expanded'),
      );
      if (sub) {
        sub.click();
        await grid.whenIdle();
        expect(leaks(grid), `submenu of ${id}`).to.deep.equal([]);
        // Choosing an aggregate is announced.
        const choices = [
          ...root(grid).querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]'),
        ];
        choices[choices.length - 2].click();
        await grid.whenIdle();
      }
      grid.closePopups();
      grid.openColumnFilter(id);
      await wait(60);
      expect(leaks(grid), `filter panel of ${id}`).to.deep.equal([]);
      for (const select of root(grid).querySelectorAll<HTMLSelectElement>(
        '[part="filter-panel"] select',
      )) {
        for (const option of select.options) {
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          await wait(40);
          expect(leaks(grid), `filter panel of ${id}, ${option.value}`).to.deep.equal([]);
        }
      }
      grid.closePopups();
    }
    grid.openColumnChooser();
    await grid.whenIdle();
    expect(leaks(grid), 'chooser').to.deep.equal([]);
    grid.closePopups();
    grid.filters = {};
    await grid.whenIdle();

    // An editor that refuses its value shows why; a cut says what it did.
    grid.focusCell(1, 't');
    press(grid, 'F2');
    await grid.whenIdle();
    const input = root(grid).querySelector<HTMLTextAreaElement>('[part="editor"] textarea');
    expect(input !== null, 'the textarea editor is open').to.equal(true);
    (input as HTMLTextAreaElement).value = '';
    (input as HTMLTextAreaElement).dispatchEvent(new Event('input', { bubbles: true }));
    press(grid, 'Enter', { ctrlKey: true });
    await grid.whenIdle();
    expect(leaks(grid), 'a refused edit').to.deep.equal([]);
    press(grid, 'Escape');
    press(grid, 'Escape');
    grid.focusCell(3, 'k');
    press(grid, 'F2');
    await grid.whenIdle();
    const number = root(grid).querySelector<HTMLInputElement>('[part="editor"] input');
    (number as HTMLInputElement).value = '-5';
    (number as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(leaks(grid), 'a number below the minimum').to.deep.equal([]);
    press(grid, 'Escape');
    press(grid, 'Escape');
    grid.ranges = [{ startRow: 5, endRow: 6, startColumn: 'n', endColumn: 'k' }];
    await grid.cut();
    await grid.whenIdle();
    grid.sort = [{ column: 'n', direction: 'desc' }];
    await grid.whenIdle();
    await grid.exportCsv();
    expect(leaks(grid), 'after a cut, a sort and an export').to.deep.equal([]);

    // Nothing to show, and loading.
    grid.quickFilter = 'ωωω';
    await grid.whenIdle();
    expect(leaks(grid), 'no rows').to.deep.equal([]);
    grid.quickFilter = '';
    grid.loading = true;
    await grid.whenIdle();
    expect(leaks(grid), 'loading').to.deep.equal([]);
    grid.loading = false;
    await wait(450);
    heard.stop();
    expect(heard.said.length).to.be.greaterThan(3);
    expect(heard.said.filter(latin), 'announcements').to.deep.equal([]);
  });

  it('finds none in groups, a tree, a pivot and a nested detail grid', async function () {
    this.timeout(60000);
    const heard = listen();
    const data = makeRows(80).map((row, i) => ({ ...row, t: i % 9 === 0 ? null : row.t }));
    const grid = await mount(
      {
        columns,
        data,
        rowId: 'id',
        messages: markers(),
        emptyValues: 'sql',
        group: [{ column: 't' }],
        grandTotal: true,
        statusBar: true,
        detail: {
          field: 'more',
          columns: [
            { id: 'x', header: 'Χ', type: 'number' },
            { id: 'y', header: 'Υ' },
          ],
          height: 120,
        },
      },
      { width: 900, height: 480 },
    );
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(leaks(grid), 'groups').to.deep.equal([]);
    let first = 0;
    while (grid.getRowKind(first) !== 'data') first++;
    grid.setDetailExpanded(grid.getRow(first)?.rowId as number, true);
    await grid.whenIdle();
    await wait(60);
    expect(root(grid).querySelector('ae-grid') !== null, 'a nested grid').to.equal(true);
    expect(leaks(grid), 'a nested detail grid').to.deep.equal([]);
    grid.group = [];
    grid.detail = null;

    // A tree whose parent links needed repairs.
    grid.data = makeRows(12).map((row, i) => ({ ...row, parent: i === 0 ? 99 : i === 3 ? 3 : 0 }));
    grid.tree = { parentField: 'parent' };
    await grid.whenIdle();
    expect(grid.treeIssues !== null).to.equal(true);
    expect(leaks(grid), 'a tree').to.deep.equal([]);
    grid.tree = null;

    // A pivot: generated headers, the header groups above them, totals, an empty key.
    grid.data = data;
    grid.pivot = {
      rows: [{ column: 'b' }],
      columns: [{ column: 't' }, { column: 'k' }],
      values: [
        { column: 'n', aggregate: 'sum' },
        { column: 'n', aggregate: 'countDistinct' },
      ],
      rowTotals: true,
      grandTotal: true,
      maxColumns: 8,
    };
    await grid.whenIdle();
    expect(grid.getPivotColumns().length).to.be.greaterThan(4);
    expect(leaks(grid), 'a pivot').to.deep.equal([]);
    grid.openColumnMenu(grid.getPivotColumns()[1].id);
    await grid.whenIdle();
    expect(leaks(grid), 'the menu of a pivot column').to.deep.equal([]);
    grid.closePopups();
    const text = await (await grid.exportCsv({ groupHeaders: true })).text();
    expect(latin(text), 'the exported headers of a pivot').to.equal(false);
    grid.pivot = null;
    await grid.whenIdle();
    await wait(450);
    heard.stop();
    expect(heard.said.filter(latin), 'announcements').to.deep.equal([]);
  });

  it('finds none while rows are remote: loading, failed and timed-out blocks', async function () {
    this.timeout(60000);
    const heard = listen();
    const grid = await mount(
      {
        columns: columns.map((column) => ({ ...column, editable: false })),
        rowId: 'id',
        messages: markers(),
        statusBar: true,
        filterRow: true,
        pivot: { rows: [{ column: 'b' }], values: [{ column: 'n', aggregate: 'sum' }] },
      },
      { width: 900, height: 360 },
    );
    const requests: Array<{ requestId: number; startRow: number; endRow: number }> = [];
    grid.addEventListener('ae-grid-rows-request', (event) => {
      requests.push((event as CustomEvent).detail);
    });
    grid.remote = { rowCount: 400, blockSize: 20, timeout: 1000 };
    await grid.whenIdle();
    await wait(60);
    // Nothing answered yet: placeholders.
    expect(requests.length).to.be.greaterThan(0);
    expect(leaks(grid), 'loading rows').to.deep.equal([]);
    // One block fails without a reason, the next request is answered, the last one times out.
    grid.failRows(requests[0].requestId);
    await grid.whenIdle();
    expect(grid.getRowKind(0)).to.equal('error');
    expect(leaks(grid), 'a failed block').to.deep.equal([]);
    const retry = root(grid).querySelector<HTMLElement>('[part="retry-button"]') as HTMLElement;
    const before = requests.length;
    retry.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    retry.click();
    await grid.whenIdle();
    await wait(40);
    expect(requests.length).to.be.greaterThan(before);
    const again = requests[requests.length - 1];
    grid.provideRows(again.requestId, {
      rows: makeRows(again.endRow).slice(again.startRow),
      rowCount: 400,
    });
    await grid.whenIdle();
    expect(grid.getRowKind(0)).to.equal('data');
    grid.ranges = [{ startRow: 0, endRow: 60, startColumn: 'n', endColumn: 'k' }];
    grid.openColumnFilter('t');
    await wait(60);
    expect(leaks(grid), 'loaded rows, a partial range, a filter panel').to.deep.equal([]);
    grid.closePopups();
    grid.scrollToRow(200);
    await grid.whenIdle();
    await wait(1400);
    await grid.whenIdle();
    expect(grid.getRowKind(200)).to.equal('error');
    expect(leaks(grid), 'a block that timed out').to.deep.equal([]);
    await wait(450);
    heard.stop();
    expect(heard.said.filter(latin), 'announcements').to.deep.equal([]);
  });
});

describe('ae-grid integration: survives removal and re-insertion', () => {
  // `connect` runs once per layer, `disconnect` every time the element leaves the document:
  // whatever a layer lets go there must be back, exactly once, when the grid is inserted again.
  const count = (grid: AeGrid, name: string) => {
    const seen = { n: 0 };
    grid.addEventListener(name, () => seen.n++);
    return seen;
  };
  async function reinsert(grid: AeGrid): Promise<void> {
    const parent = grid.parentElement as HTMLElement;
    grid.remove();
    await wait(30);
    parent.append(grid);
    await grid.whenIdle();
    await wait(30);
    await grid.whenIdle();
  }
  const dataRow = (grid: AeGrid, from = 0): number => {
    let index = from;
    while (grid.getRowKind(index) !== 'data') index++;
    return index;
  };

  it('keeps groups, details, pinned rows, column groups, ranges, editing, the filter row, the status bar and touch working', async function () {
    this.timeout(60000);
    const grid = await mount(
      {
        columns: saleColumns.map((column) =>
          column.id === 'qty' ? { ...column, editable: true } : column,
        ),
        data: sales(400),
        rowId: 'id',
        editMode: 'apply',
        group: [{ column: 'region' }],
        grandTotal: true,
        filterRow: true,
        statusBar: true,
        pinnedRows: { top: [3], bottom: [5] },
        detail: { template: 'keyValue', fields: ['region', 'product'], height: 80 },
        columnGroups: [
          {
            id: 'numbers',
            header: 'Numbers',
            children: ['amount', 'qty'],
            collapsible: true,
            collapsedShows: ['amount'],
          },
        ],
      },
      { width: 1000, height: 460 },
    );
    await grid.whenIdle();
    const expands = count(grid, 'ae-grid-expand');
    const details = count(grid, 'ae-grid-detail-toggle');
    const edits = count(grid, 'ae-grid-cell-edit');
    const toggles = count(grid, 'ae-grid-column-group-toggle');
    const filters = count(grid, 'ae-grid-filter');
    const sorts = count(grid, 'ae-grid-sort');
    const status = statusOf(grid);

    await reinsert(grid);
    await reinsert(grid);
    expect(root(grid).querySelectorAll('[part="status-bar"]').length).to.equal(1);
    expect(root(grid).querySelectorAll('[part="header-group-row"]').length).to.equal(1);
    // One filter cell per column of the data (the detail column has none).
    expect(root(grid).querySelectorAll('.filter-cell').length).to.equal(saleColumns.length);
    expect(grid.getPinnedCellElement('top', 0, 'id')?.textContent).to.equal('3');
    expect(grid.getPinnedCellElement('bottom', 0, 'id')?.textContent).to.equal('5');

    // A double click on a group row opens it, once.
    const before = grid.rowCount;
    expect(grid.getRowKind(0)).to.equal('group');
    (grid.getCellElement(0, 'region') as HTMLElement).dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, composed: true }),
    );
    await grid.whenIdle();
    expect(expands.n).to.equal(1);
    expect(grid.rowCount).to.be.greaterThan(before);

    // The detail toggle of a row, once.
    const first = dataRow(grid);
    const id = grid.getRow(first)?.rowId as number;
    const cellOf = (index: number) => grid.getCellElement(index, 'id') as HTMLElement;
    const toggle = (cellOf(first).parentElement as HTMLElement).querySelector<HTMLElement>(
      '[part="detail-toggle"]',
    ) as HTMLElement;
    toggle.click();
    await grid.whenIdle();
    expect(details.n).to.equal(1);
    expect(grid.isDetailExpanded(id)).to.equal(true);
    expect(grid.getDetailElement(id) !== null).to.equal(true);
    expect(root(grid).querySelectorAll('[part="detail"]').length).to.equal(1);

    // A column menu from the keyboard: one popup; a sort chosen in it: one event.
    grid.focusCell(-1, 'product');
    press(grid, 'ArrowDown', { altKey: true });
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part~="popup"]').length).to.equal(1);
    menuItem(grid, 'Sort ascending').click();
    await grid.whenIdle();
    expect(sorts.n).to.equal(1);
    expect(isOpen(grid)).to.equal(false);

    // A drag over cells: one range, and the status bar reports it.
    const from = dataRow(grid, first + 2);
    const a = grid.getCellElement(from, 'amount') as HTMLElement;
    const b = grid.getCellElement(from + 2, 'qty') as HTMLElement;
    pointer('pointerdown', a, ...center(a));
    pointer('pointermove', window, ...center(b));
    pointer('pointerup', window, ...center(b));
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: from, endRow: from + 2, startColumn: 'amount', endColumn: 'qty' },
    ]);
    expect(shownRanges(grid).length).to.equal(1);
    await until(() =>
      status.some((detail) => detail.range !== null && detail.range.cellCount === 6),
    );
    expect(root(grid).querySelector('[part="status-range"]')?.textContent).to.not.equal('');

    // An edit, once.
    grid.focusCell(from, 'qty');
    press(grid, 'F2');
    await grid.whenIdle();
    expect(editing(grid)).to.equal(true);
    typeInEditor(grid, '77');
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(edits.n).to.equal(1);
    expect(grid.getRow(from)?.data?.qty).to.equal(77);

    // A column group collapses, once, by its toggle.
    (root(grid).querySelector('[part="header-group-toggle"]') as HTMLElement).click();
    await grid.whenIdle();
    expect(toggles.n).to.equal(1);
    expect(headerIds(grid)).to.not.include('qty');
    grid.setColumnGroupCollapsed('numbers', false);

    // The filter row filters, once.
    await typeAndEnter(grid, filterInput(grid, 'product'), 'a');
    await grid.whenIdle();
    expect(filters.n).to.equal(1);
    grid.filters = {};
    await grid.whenIdle();

    // A long press with a finger starts a range and shows its handles.
    grid.expandAll();
    await grid.whenIdle();
    const target = grid.getCellElement(dataRow(grid, 2), 'product') as HTMLElement;
    pointer('pointerdown', target, ...center(target), { pointerType: 'touch', isPrimary: true });
    await wait(600);
    pointer('pointerup', window, ...center(target), { pointerType: 'touch', isPrimary: true });
    await grid.whenIdle();
    expect(grid.ranges.length).to.equal(1);
    expect(grid.ranges[0].startColumn).to.equal('product');
    expect(root(grid).querySelectorAll('.range-handle').length).to.equal(2);

    // The grid follows its size again: fewer columns fit, fewer are rendered.
    const wide = headerCells(grid).length;
    grid.style.width = '260px';
    await until(() => headerCells(grid).length < wide);
    await expect(grid).to.be.accessible();
  });

  it('keeps a pivot working: its header groups, a sort by a generated column, one pivot event', async () => {
    const grid = await mount(
      {
        columns: saleColumns,
        data: sales(600),
        pivot: {
          rows: ['region'],
          columns: ['year'],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      },
      { width: 900, height: 360 },
    );
    await grid.whenIdle();
    const pivots = count(grid, 'ae-grid-pivot');
    const sorts = count(grid, 'ae-grid-sort');
    const texts = () =>
      cells((grid.getCellElement(0, 'pivot:rows') as HTMLElement).parentElement as Element).map(
        (cell) => cell.textContent,
      );
    const shown = texts();
    await reinsert(grid);
    expect(pivots.n, 'the same pivot is not reported again').to.equal(0);
    expect(root(grid).querySelectorAll('[part="header-group-row"]').length).to.equal(1);
    expect(texts()).to.deep.equal(shown);
    const column = grid.getPivotColumns()[1].id;
    (grid.getCellElement(-1, column) as HTMLElement).click();
    await grid.whenIdle();
    expect(sorts.n).to.equal(1);
    expect(grid.sort).to.deep.equal([{ column, direction: 'asc' }]);
    grid.pivot = null;
    await grid.whenIdle();
    expect(pivots.n).to.equal(1);
    expect(root(grid).querySelectorAll('[part="header-group-row"]').length).to.equal(0);
  });

  it('keeps server-side rows working: one request per block, answers accepted, open requests still expire', async function () {
    this.timeout(30000);
    const grid = await mount({ columns: saleColumns, rowId: 'id', statusBar: true });
    const requests: RowsRequest[] = [];
    let answer = true;
    grid.addEventListener('ae-grid-rows-request', (event) => {
      const request = (event as CustomEvent<RowsRequest>).detail;
      requests.push(request);
      if (!answer) return;
      setTimeout(() => {
        const rows = [];
        for (let i = request.startRow; i < Math.min(request.endRow, 5000); i++)
          rows.push(saleAt(i));
        grid.provideRows(request.requestId, { rows, rowCount: 5000 });
      }, 2);
    });
    grid.remote = { rowCount: 5000, blockSize: 50, timeout: 1000, debounce: 0 };
    await until(() => grid.getRowKind(0) === 'data');
    // Leave while a request is open, come back: it still expires, and its rows offer Retry.
    answer = false;
    grid.scrollToRow(2000);
    await until(() => requests.some((request) => request.startRow === 2000));
    await reinsert(grid);
    await until(() => grid.getRowKind(2000) === 'error');
    answer = true;
    const asked = requests.length;
    const retry = root(grid).querySelector<HTMLElement>('[part="retry-button"]') as HTMLElement;
    retry.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    retry.click();
    await until(() => grid.getRowKind(2000) === 'data');
    expect(requests.length - asked, 'one request for the block').to.be.at.most(2);
    // A scroll asks for the new block once.
    grid.scrollToRow(4000);
    await until(() => grid.getRowKind(4000) === 'data');
    const starts = requests.slice(asked).map((request) => request.startRow);
    expect(new Set(starts).size, `each block once: ${starts.join()}`).to.equal(starts.length);
    expect(root(grid).querySelectorAll('[part="status-bar"]').length).to.equal(1);
    expect(root(grid).querySelector('[data-item="loaded"]') !== null).to.equal(true);
  });
});

describe('ae-grid integration: the evaluation fixes with the second-wave layers', () => {
  const widths = (grid: AeGrid) =>
    headerCells(grid).map((el) => Math.round(el.getBoundingClientRect().width));
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  it('cuts data cells only, with column groups, row numbers, the drag column and the detail column', async () => {
    const data = sales(40);
    const grid = await mount(
      {
        columns: saleColumns.map((column) => ({ ...column, editable: column.id !== 'id' })),
        data,
        rowId: 'id',
        editMode: 'apply',
        rowNumbers: true,
        rowDrag: true,
        detail: { template: 'keyValue', fields: ['region'], height: 60 },
        columnGroups: [{ id: 'numbers', header: '=Numbers', children: ['amount', 'qty'] }],
      },
      { width: 1100, height: 400 },
    );
    const cuts = collect<{ cleared: number; readOnly: number; cellCount: number }>(
      grid,
      'ae-grid-cut',
    );
    // Everything: the grid's own columns are not cells of the data, so they are neither copied
    // nor counted.
    grid.focusCell(0, 'id');
    press(grid, 'a', { ctrlKey: true });
    expect(grid.ranges.length).to.equal(1);
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'qty' }];
    // The cut the browser sends for Ctrl/⌘+X, with the grid's clipboard options.
    grid.clipboardOptions = { headers: true, groupHeaders: true, guardFormulas: true };
    grid.focusCell(0, 'id');
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'qty' }];
    const event = new ClipboardEvent('cut', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    (root(grid).activeElement as HTMLElement).dispatchEvent(event);
    await wait(0);
    await grid.whenIdle();
    await until(() => cuts.length === 1);
    const result = cuts[0];
    const lines = (event.clipboardData as DataTransfer).getData('text/plain').split('\n');
    // The group header line, the column headers, two rows; with the guard on, a group header
    // that looks like a formula is written as text.
    expect(lines.length).to.equal(4);
    expect(lines[0].split('\t')).to.deep.equal(['', '', '', '', '', "'=Numbers", '']);
    expect(lines[1].split('\t')).to.deep.equal(saleColumns.map((column) => column.header));
    expect(result.cellCount).to.equal(14);
    expect(result.cleared).to.equal(12);
    expect(result.readOnly).to.equal(2);
    expect(cuts.length).to.equal(1);
    expect(data[0].id).to.equal(0);
    expect(data[0].region === null || data[0].region === '').to.equal(true);
    expect(data[1].qty).to.equal(null);
    expect(data[2].qty).to.equal(saleAt(2).qty);
    // The row numbers and the handles are still there, and one undo brings the cells back.
    expect(grid.getCellElement(0, 'ae-grid:rownum')?.textContent).to.equal('1');
    grid.undo();
    await grid.whenIdle();
    expect(data[0].region).to.equal(saleAt(0).region);
    expect(data[1].qty).to.equal(saleAt(1).qty);
  });

  it('applies a compound filter before grouping and pivoting, in conditional rules and in the filter row', async () => {
    const data = sales(900);
    const compound = {
      kind: 'compound' as const,
      join: 'or' as const,
      conditions: [
        { kind: 'number' as const, op: 'lt' as const, value: 20 },
        { kind: 'number' as const, op: 'gte' as const, value: 880 },
      ],
    };
    const keep = (sale: Sale) => sale.id < 20 || sale.id >= 880;
    const grid = await mount(
      {
        columns: saleColumns.map((column) =>
          column.id === 'qty'
            ? {
                ...column,
                conditional: [
                  {
                    when: {
                      kind: 'compound',
                      join: 'and',
                      conditions: [
                        { kind: 'number', op: 'gte', value: 3 },
                        { kind: 'number', op: 'lte', value: 5 },
                      ],
                    },
                    tone: 'warning',
                  },
                ],
              }
            : column,
        ),
        data,
        rowId: 'id',
        filterRow: true,
        filters: { id: compound },
        group: [{ column: 'region' }],
        grandTotal: true,
      },
      { width: 1000, height: 420 },
    );
    await grid.whenIdle();
    const kept = data.filter(keep);
    expect(grid.filteredRowCount).to.equal(kept.length);
    // The total row sums the rows the filter keeps.
    const totalRow = grid.getRow(grid.rowCount - 1);
    expect(totalRow?.kind).to.equal('total');
    expect((totalRow as { aggregates: Record<string, number> }).aggregates.amount).to.equal(
      kept.reduce((total, sale) => total + (sale.amount ?? 0), 0),
    );
    // The filter row shows a summary instead of an input, since one input cannot hold it.
    const cellOfFilter = header(grid, 'id').querySelector('.filter-cell') as HTMLElement;
    expect(cellOfFilter.querySelector('input')).to.equal(null);
    expect(cellOfFilter.textContent).to.include('20').and.include('880').and.include(' or ');
    // A conditional rule with two conditions marks exactly the cells that satisfy both.
    grid.expandAll();
    await grid.whenIdle();
    let checked = 0;
    for (let i = 0; i < grid.rowCount && checked < 12; i++) {
      if (grid.getRowKind(i) !== 'data') continue;
      const el = grid.getCellElement(i, 'qty');
      if (!el) continue;
      const qty = grid.getRow(i)?.data?.qty as number;
      expect(el.getAttribute('data-tone'), `qty ${qty}`).to.equal(
        qty >= 3 && qty <= 5 ? 'warning' : null,
      );
      checked++;
    }
    expect(checked).to.be.greaterThan(5);
    // Group rows and the total row show values of many rows: they take no tone.
    expect(root(grid).querySelectorAll('[part~="group-row"] [data-tone]').length).to.equal(0);
    expect(root(grid).querySelectorAll('[part~="total-row"] [data-tone]').length).to.equal(0);

    // The same filter decides what a pivot counts.
    grid.group = [];
    grid.pivot = {
      rows: ['region'],
      values: [{ column: 'id', aggregate: 'count' }],
      grandTotal: true,
    };
    await grid.whenIdle();
    const last = grid.getRow(grid.rowCount - 1)?.data as Record<string, unknown>;
    expect(
      last['pivot:total:id:count'] ?? Object.values(last).find((v) => v === kept.length),
    ).to.equal(kept.length);
    // A pivot cell is an aggregate: no tone there either.
    expect(root(grid).querySelectorAll('[data-tone]').length).to.equal(0);
    await expect(grid).to.be.accessible();
  });

  it('sends a compound filter to the server with the rows request and the values request', async () => {
    const grid = await mount({ columns: saleColumns, rowId: 'id', filterRow: true });
    const server = serve(grid, 300);
    grid.remote = { rowCount: 300, blockSize: 50 };
    await server.settle();
    const compound = {
      kind: 'compound' as const,
      join: 'and' as const,
      conditions: [
        { kind: 'text' as const, op: 'startsWith' as const, value: 'N' },
        { kind: 'text' as const, op: 'notContains' as const, value: 'x' },
      ],
    };
    grid.filters = { region: compound };
    await server.settle();
    const sent = server.requests[server.requests.length - 1];
    expect(sent.filters).to.deep.equal({ region: compound });
    const values = collect<{ filters: unknown; columnId: string }>(
      grid,
      'ae-grid-filter-values-request',
    );
    grid.openColumnFilter('product');
    await wait(60);
    const mode = root(grid).querySelector<HTMLSelectElement>(
      '[part="filter-panel"] > .popup-field select',
    );
    if (mode && mode.value !== 'values') {
      mode.value = 'values';
      mode.dispatchEvent(new Event('change'));
      await wait(60);
    }
    expect(values.length).to.be.greaterThan(0);
    expect(values[0].columnId).to.equal('product');
    expect(values[0].filters).to.deep.equal({ region: compound });
    grid.closePopups();
  });

  it('flexes and fits columns beside column groups, pinned columns and the columns of its own, also right to left', async () => {
    for (const dir of ['ltr', 'rtl']) {
      const grid = await mount(
        {
          columns: [
            { id: 'id', header: 'ID', type: 'number', width: 70, pin: 'left' },
            { id: 'region', header: 'Region', flex: 1 },
            { id: 'product', header: 'Product', flex: 2 },
            { id: 'amount', header: 'Amount', type: 'number', width: 110 },
            { id: 'qty', header: 'Qty', type: 'number', width: 90, pin: 'right' },
          ],
          data: sales(50),
          rowId: 'id',
          rowNumbers: true,
          rowDrag: true,
          checkboxSelection: true,
          selectionMode: 'multiple',
          detail: { template: 'keyValue', fields: ['region'], height: 60 },
          columnGroups: [{ id: 'what', header: 'What', children: ['region', 'product'] }],
        },
        { width: 1000, height: 300 },
      );
      grid.dir = dir;
      await grid.whenIdle();
      await wait(30);
      await grid.whenIdle();
      const view = viewport(grid).clientWidth;
      const ids = headerIds(grid);
      // The grid's own columns come first in a fixed order, then the pinned column.
      expect(ids.slice(0, 5), dir).to.deep.equal([
        'ae-grid:rowdrag',
        'ae-grid:rownum',
        'ae-grid:select',
        'ae-grid:detail',
        'id',
      ]);
      const all = widths(grid);
      expect(Math.abs(sum(all) - view), `${dir}: the columns fill the viewport`).to.be.at.most(2);
      const at = (id: string) => all[ids.indexOf(id)];
      expect(Math.abs(at('product') - 2 * at('region')), dir).to.be.at.most(2);
      // The group's header cell is exactly as wide as its two flexing columns.
      const group = root(grid).querySelector('[part="header-group-cell"]') as HTMLElement;
      expect(
        Math.abs(group.getBoundingClientRect().width - at('region') - at('product')),
        dir,
      ).to.be.at.most(1);
      const regionBox = header(grid, 'region').getBoundingClientRect();
      const groupBox = group.getBoundingClientRect();
      expect(
        Math.abs(dir === 'rtl' ? groupBox.right - regionBox.right : groupBox.left - regionBox.left),
        `${dir}: the group starts where its first column starts`,
      ).to.be.at.most(1);
      // Narrower: the flexing columns give way, the others keep their widths.
      grid.style.width = '800px';
      await until(() => Math.abs(sum(widths(grid)) - viewport(grid).clientWidth) <= 2);
      expect(widths(grid)[headerIds(grid).indexOf('amount')]).to.equal(110);
      // Fit: the unpinned columns share the width; the grid's own and the pinned ones stay.
      grid.columns = (grid.columns as Array<Record<string, unknown>>).map((column) => {
        const { flex: _flex, ...rest } = column;
        return { ...rest, width: 140 };
      });
      await grid.whenIdle();
      expect(sum(widths(grid))).to.be.greaterThan(viewport(grid).clientWidth);
      grid.sizeColumnsToFit();
      await grid.whenIdle();
      expect(Math.abs(sum(widths(grid)) - viewport(grid).clientWidth), `${dir}: fit`).to.be.at.most(
        3,
      );
      expect(widths(grid)[headerIds(grid).indexOf('id')]).to.equal(140);
      expect(widths(grid)[headerIds(grid).indexOf('qty')]).to.equal(140);
    }
  });

  it('fits the generated columns of a pivot to the viewport', async () => {
    const grid = await mount(
      {
        columns: saleColumns,
        data: sales(300),
        pivot: {
          rows: ['region'],
          columns: ['year'],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      },
      { width: 1200, height: 300 },
    );
    await grid.whenIdle();
    expect(sum(widths(grid))).to.be.below(viewport(grid).clientWidth - 50);
    grid.sizeColumnsToFit();
    await grid.whenIdle();
    expect(Math.abs(sum(widths(grid)) - viewport(grid).clientWidth)).to.be.at.most(3);
  });

  it('treats empty text as a value with emptyValues "sql" in pivot keys, pivot values and the status bar', async () => {
    const data = [
      { id: 0, t: 'a', n: 1 },
      { id: 1, t: '', n: 2 },
      { id: 2, t: null, n: 3 },
      { id: 3, t: '', n: null },
      { id: 4, t: 'a', n: null },
    ];
    const columns = [
      { id: 'id', type: 'number' as const },
      { id: 't', header: 'T' },
      { id: 'n', header: 'N', type: 'number' as const },
    ];
    const pivot = {
      rows: ['t'],
      values: [
        { column: 'n', aggregate: 'sum' as const },
        { column: 't', aggregate: 'count' as const },
      ],
    };
    const shown = (grid: AeGrid) => {
      const out: Record<string, unknown[]> = {};
      for (let i = 0; i < grid.rowCount; i++) {
        const row = grid.getRow(i)?.data as Record<string, unknown>;
        out[String(row['pivot:rows'])] = [
          row['pivot:total:n:sum'] ?? row['pivot:n:sum'],
          row['pivot:total:t:count'] ?? row['pivot:t:count'],
        ];
      }
      return out;
    };
    const blank = await mount(
      { columns, data, pivot, statusBar: true },
      { width: 700, height: 300 },
    );
    await blank.whenIdle();
    // By default '' and null are one key, "no value", and neither counts.
    expect(blank.rowCount).to.equal(2);
    const sql = await mount(
      { columns, data, pivot, statusBar: true, emptyValues: 'sql' },
      { width: 700, height: 300 },
    );
    await sql.whenIdle();
    // '' is a key of its own with its own label, and it counts as a value of the text column.
    expect(sql.rowCount).to.equal(3);
    const labels = [0, 1, 2].map((i) => sql.getCellElement(i, 'pivot:rows')?.textContent);
    expect(labels).to.include('(empty text)').and.include('(empty)').and.include('a');
    const ids = sql.getPivotColumns().map((column) => column.id);
    const at = (label: string, column: string) =>
      sql.getCellElement(labels.indexOf(label), column)?.textContent;
    expect(at('(empty text)', ids[2])).to.equal('2');
    expect(at('(empty)', ids[2])).to.equal('0');
    expect(at('a', ids[2])).to.equal('2');
    expect(at('(empty text)', ids[1])).to.equal('2');
    void shown;
    // The status bar reads numbers of cells: no value is no number in either mode.
    for (const grid of [blank, sql]) {
      grid.pivot = null;
      await grid.whenIdle();
      const status = statusOf(grid);
      grid.ranges = [{ startRow: 0, endRow: 4, startColumn: 'n', endColumn: 'n' }];
      await until(() => status.some((detail) => detail.range !== null));
      const range = status[status.length - 1].range as Record<string, unknown>;
      expect(range.count).to.equal(3);
      expect(range.sum).to.equal(6);
    }
  });

  it('edits in a textarea below an open detail and in a row of the pinned band', async () => {
    const data = sales(60);
    const grid = await mount(
      {
        columns: saleColumns.map((column) =>
          column.id === 'product'
            ? { ...column, editable: true, editor: { kind: 'textarea' as const, rows: 4 } }
            : column,
        ),
        data,
        rowId: 'id',
        editMode: 'apply',
        detail: { template: 'keyValue', fields: ['region', 'product'], height: 130 },
        pinnedRows: { top: [0] },
      },
      { width: 900, height: 760 },
    );
    grid.setDetailExpanded(1, true);
    grid.setDetailExpanded(2, true);
    await grid.whenIdle();
    grid.focusCell(4, 'product');
    press(grid, 'F2');
    await grid.whenIdle();
    const area = root(grid).querySelector<HTMLTextAreaElement>('[part="editor"] textarea');
    expect(area !== null).to.equal(true);
    // The editor sits on its cell although two rows above it are taller than the others.
    const cellBox = (grid.getCellElement(4, 'product') as HTMLElement).getBoundingClientRect();
    const editorBox = (editorEl(grid) as HTMLElement).getBoundingClientRect();
    expect(Math.abs(editorBox.top - cellBox.top)).to.be.at.most(2);
    expect(Math.abs(editorBox.left - cellBox.left)).to.be.at.most(2);
    expect(editorBox.height).to.be.greaterThan(cellBox.height);
    (area as HTMLTextAreaElement).value = 'one\ntwo';
    (area as HTMLTextAreaElement).dispatchEvent(
      new Event('input', { bubbles: true, composed: true }),
    );
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(editing(grid)).to.equal(false);
    expect(data[4].product).to.equal('one\ntwo');
    // The rows keep their heights: the edit of a multi-line value does not grow its row.
    expect(
      Math.round((grid.getCellElement(4, 'product') as HTMLElement).getBoundingClientRect().height),
    ).to.equal(Math.round(cellBox.height));
    await expect(grid).to.be.accessible();
  });

  it('writes outline levels and frozen header rows to XLSX for groups under column groups and for a pivot', async () => {
    const levelsOf = async (blob: Blob) => {
      const text = await sheetXml(blob);
      const rows = [...text.matchAll(/<row r="(\d+)"([^>]*)>/g)].map((match) => ({
        r: Number(match[1]),
        level: Number(/outlineLevel="(\d+)"/.exec(match[2])?.[1] ?? 0),
      }));
      const pane = /<pane [^>]*ySplit="(\d+)"/.exec(text)?.[1];
      return { rows, pane: pane === undefined ? 0 : Number(pane), text };
    };
    const grid = await mount(
      {
        columns: saleColumns,
        data: sales(120),
        rowId: 'id',
        group: [{ column: 'region' }, { column: 'product' }],
        columnGroups: [{ id: 'numbers', header: 'Numbers', children: ['amount', 'qty'] }],
      },
      { width: 900, height: 320 },
    );
    grid.expandAll();
    await grid.whenIdle();
    const grouped = await levelsOf(await grid.exportXlsx({ groupRows: true, groupHeaders: true }));
    // One line of group headers and the column headers are frozen; the rows below are outlined.
    expect(grouped.pane).to.equal(2);
    expect(grouped.rows.slice(0, 2).map((row) => row.level)).to.deep.equal([0, 0]);
    const levels = grouped.rows.slice(2).map((row) => row.level);
    expect(levels[0]).to.equal(0);
    expect(levels[1]).to.equal(1);
    expect(levels[2]).to.equal(2);
    expect(Math.max(...levels)).to.equal(2);
    expect(cellTexts(grouped.text)[0]).to.include('Numbers');

    // A pivot: its two header levels and the column headers are frozen; row groups are outlined.
    grid.group = [];
    grid.pivot = {
      rows: ['region', 'product'],
      columns: ['year', 'half'],
      values: [{ column: 'amount', aggregate: 'sum' }],
      grandTotal: true,
    };
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    const blob = await grid.exportXlsx({ groupRows: true, groupHeaders: true });
    const pivoted = await levelsOf(blob);
    expect(pivoted.pane).to.equal(3);
    const sheet = cellTexts(pivoted.text);
    expect(sheet[0][0]).to.equal('Year');
    expect(sheet[1][0]).to.equal('Half');
    expect(sheet[2][0]).to.equal('Region / Product');
    const body = pivoted.rows.slice(3).map((row) => row.level);
    expect(body[0]).to.equal(0);
    expect(body[1]).to.equal(1);
    expect(Math.max(...body)).to.equal(1);
  });

  it('guards headers that come from data: pivot keys and group headers in copies and CSV', async () => {
    const data = sales(60).map((sale, i) => ({ ...sale, half: i % 2 ? '=HYPERLINK("x")' : '+1' }));
    const grid = await mount(
      {
        columns: saleColumns,
        data,
        pivot: {
          rows: ['region'],
          columns: ['half'],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      },
      { width: 900, height: 320 },
    );
    await grid.whenIdle();
    const ids = grid.getPivotColumns().map((column) => column.id);
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: ids[0], endColumn: ids[ids.length - 1] }];
    const copy = await grid.copy({
      headers: true,
      groupHeaders: true,
      guardFormulas: true,
      html: true,
    });
    const lines = copy.text.split('\n');
    const keys = lines[0].split('\t').filter((text) => text !== '' && text !== 'Half');
    expect(keys.length).to.equal(2);
    // A field with quotes in it is quoted as a whole; the guard is the first character inside.
    for (const key of keys) expect(key.replace(/^"/, '').startsWith("'"), key).to.equal(true);
    for (const text of lines[1].split('\t').slice(1)) {
      expect(text.replace(/^"/, '').startsWith("'"), text).to.equal(true);
    }
    const csv = (await (await grid.exportCsv({ groupHeaders: true })).text()).replace(
      /^\uFEFF/,
      '',
    );
    const first = csv.split('\r\n')[0];
    expect(first).to.include("'+1").and.include(`"'=HYPERLINK(""x"")"`);
    expect(
      /(^|,)"?[=+]/.test(csv.split('\r\n').slice(0, 2).join(',')),
      'no header starts a formula',
    ).to.equal(false);
  });

  it('generates columns for a pivot from the data, and none for server-side rows', async () => {
    const grid = await mount({
      data: sales(200),
      pivot: { rows: ['region'], values: [{ column: 'amount', aggregate: 'sum' }] },
    });
    await grid.whenIdle();
    // The fields of the data became columns, and the pivot is over them.
    expect((grid.columns as Array<{ id: string }>).map((column) => column.id)).to.include.members([
      'region',
      'amount',
    ]);
    expect(grid.getPivotColumns().map((column) => column.id)).to.deep.equal([
      'pivot:rows',
      'pivot:[]:amount:sum',
    ]);
    expect(grid.rowCount).to.equal(new Set(sales(200).map((sale) => sale.region)).size);

    // Server-side rows: `data` is not shown, so nothing is generated from it; the page names the
    // columns, and the grid says so once.
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
    try {
      const remote = await mount({ data: sales(5), remote: { rowCount: 100 } });
      await remote.whenIdle();
      expect(remote.columns).to.deep.equal([]);
      expect(headerCells(remote).length).to.equal(0);
      expect(warnings.filter((text) => text.includes('columns')).length).to.equal(1);
      const server = serve(remote, 100);
      remote.columns = saleColumns;
      await server.settle();
      expect(remote.getRowKind(0)).to.equal('data');
      expect(headerIds(remote)).to.deep.equal(saleColumns.map((column) => column.id));
    } finally {
      console.warn = original;
    }
  });
});

describe('ae-grid integration: column groups, row features and touch with bands, details and remote rows', () => {
  const box = (el: Element | null | undefined) => (el as Element).getBoundingClientRect();

  it('lays out pinned rows, the total row, an open detail and the status bar right to left', async () => {
    const grid = await mount(
      {
        columns: saleColumns.map((column) => ({
          ...column,
          width: 160,
          pin: column.id === 'id' ? ('left' as const) : undefined,
        })),
        data: sales(200),
        rowId: 'id',
        grandTotal: true,
        statusBar: true,
        pinnedRows: { top: [7], bottom: [9] },
        detail: { template: 'keyValue', fields: ['region', 'product'], height: 90 },
        columnGroups: [{ id: 'numbers', header: 'Numbers', children: ['amount', 'qty'] }],
      },
      { width: 700, height: 460 },
    );
    grid.dir = 'rtl';
    grid.setDetailExpanded(1, true);
    await grid.whenIdle();
    await wait(30);
    await grid.whenIdle();
    const view = box(viewport(grid));
    const aligned = (what: string) => {
      for (const id of ['id', 'region', 'product']) {
        const head = box(grid.getCellElement(-1, id));
        const cellsOf: Array<[string, Element | null]> = [
          ['a row', grid.getCellElement(0, id)],
          ['the pinned top row', grid.getPinnedCellElement('top', 0, id)],
          ['the pinned bottom row', grid.getPinnedCellElement('bottom', 0, id)],
        ];
        for (const [name, el] of cellsOf) {
          expect(el !== null, `${what}: ${name} has a cell for ${id}`).to.equal(true);
          expect(Math.abs(box(el).right - head.right), `${what}: ${name}, ${id}`).to.be.at.most(1);
          expect(Math.abs(box(el).width - head.width), `${what}: ${name}, ${id}`).to.be.at.most(1);
        }
      }
      // The total row is one cell over all columns; its aggregate stands under its column.
      const value = root(grid).querySelector(
        '[data-band="total"] [part="group-value"][data-column-id="amount"]',
      );
      const amount = box(grid.getCellElement(-1, 'amount'));
      expect(value !== null, `${what}: the total of amount`).to.equal(true);
      expect(box(value).right, `${what}: the total of amount`).to.be.at.most(amount.right + 1);
      expect(box(value).left, `${what}: the total of amount`).to.be.at.least(amount.left - 1);
    };
    // The pinned column is at the right edge, the first unpinned column to its left.
    expect(Math.abs(box(grid.getCellElement(-1, 'id')).right - view.right)).to.be.at.most(40 + 1);
    expect(box(grid.getCellElement(-1, 'region')).right).to.be.below(
      box(grid.getCellElement(-1, 'id')).left + 1,
    );
    aligned('at rest');
    // The detail fills the viewport's width and stays in it.
    const region = (grid.getDetailElement(1) as HTMLElement).closest('[part="detail"]');
    expect(box(region).right).to.be.at.most(view.right + 1);
    expect(box(region).left).to.be.at.least(view.left - 1);
    expect(box(region).width).to.be.greaterThan(view.width - 80);
    // The bands and the status bar are inside the grid, the total row below the pinned bottom row.
    const total = box(grid.getCellElement(grid.rowCount - 1, 'region'));
    expect(total.top).to.be.at.least(
      box(grid.getPinnedCellElement('bottom', 0, 'region')).bottom - 1,
    );
    const bar = box(root(grid).querySelector('[part="status-bar"]'));
    expect(bar.top).to.be.at.least(total.bottom - 1);
    expect(bar.bottom).to.be.at.most(box(grid).bottom + 1);
    // Scrolled sideways (towards the left in this direction) everything still lines up, and the
    // pinned column has not moved.
    const pinned = box(grid.getCellElement(-1, 'id')).right;
    viewport(grid).scrollLeft = -300;
    await grid.whenIdle();
    await wait(30);
    expect(Math.abs(box(grid.getCellElement(-1, 'id')).right - pinned)).to.be.at.most(1);
    aligned('scrolled');
    const group = root(grid).querySelector('[part="header-group-cell"]') as HTMLElement;
    expect(Math.abs(box(group).right - box(grid.getCellElement(-1, 'amount')).right)).to.be.at.most(
      1,
    );
    await expect(grid).to.be.accessible();
  });

  it('places the touch handles of a range below open details and on the total row', async () => {
    const grid = await mount(
      {
        columns: saleColumns,
        data: sales(8),
        rowId: 'id',
        grandTotal: true,
        detail: { template: 'keyValue', fields: ['region', 'product'], height: 110 },
      },
      { width: 900, height: 620 },
    );
    grid.setDetailExpanded(1, true);
    await grid.whenIdle();
    const press = async (rowIndex: number, columnId: string) => {
      const target = grid.getCellElement(rowIndex, columnId) as HTMLElement;
      pointer('pointerdown', target, ...center(target), { pointerType: 'touch', isPrimary: true });
      await wait(600);
      pointer('pointerup', window, ...center(target), { pointerType: 'touch', isPrimary: true });
      await grid.whenIdle();
    };
    await press(3, 'product');
    const handles = () => [...root(grid).querySelectorAll<HTMLElement>('.range-handle')];
    const near = (handle: Element, x: number, y: number, what: string) => {
      const rect = box(handle);
      const [cx, cy] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
      expect(Math.abs(cx - x), `${what}: x`).to.be.at.most(rect.width);
      expect(Math.abs(cy - y), `${what}: y`).to.be.at.most(rect.height);
    };
    expect(handles().length).to.equal(2);
    // Row 3 is below a row that is 110 pixels taller: the handles are on its cell all the same.
    const cellBox = box(grid.getCellElement(3, 'product'));
    near(handles()[0], cellBox.left, cellBox.top, 'start handle');
    near(handles()[1], cellBox.right, cellBox.bottom, 'end handle');
    // A range that ends on the row with the open detail: the handle is on the corner of its
    // cells, not under the detail.
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'region', endColumn: 'product' }];
    await grid.whenIdle();
    const openCell = box(grid.getCellElement(1, 'product'));
    const corner = box(handles()[1]);
    expect(Math.abs(corner.left + corner.width / 2 - openCell.right)).to.be.at.most(2);
    expect(Math.abs(corner.top + corner.height / 2 - openCell.bottom)).to.be.at.most(2);
    // A range that ends on the total row, which is shown in the band below the rows.
    const last = grid.rowCount - 1;
    grid.ranges = [{ startRow: 5, endRow: last, startColumn: 'region', endColumn: 'product' }];
    await grid.whenIdle();
    expect(handles().length).to.equal(2);
    const from = box(grid.getCellElement(5, 'region'));
    near(handles()[0], from.left, from.top, 'start handle of the range into the total');
    // The end is on the total row, in its band: the handle is on the body's lower edge, where
    // the rectangle passes into the band, and a finger can reach it there.
    const band = box(root(grid).querySelector('[data-band="total"]'));
    const edge = box(grid.getCellElement(-1, 'product'));
    near(handles()[1], edge.right, band.top, 'end handle of the range into the total');
    const end = box(handles()[1]);
    const hit = root(grid).elementFromPoint(end.left + end.width / 2, end.top + end.height / 4);
    expect(hit === handles()[1], 'the handle can be pressed').to.equal(true);
  });

  it('scrolls by exactly the wheel delta at ten million remote rows with an open detail', async function () {
    this.timeout(60000);
    const grid = await mount(
      {
        columns: saleColumns,
        rowId: 'id',
        detail: { template: 'keyValue', fields: ['region', 'product'], height: 100 },
      },
      { width: 800, height: 400 },
    );
    const server = serve(grid, 10_000_000);
    grid.remote = { rowCount: 10_000_000, blockSize: 100, debounce: 0 };
    await server.settle();
    grid.scrollToRow(6_000_000);
    await server.settle();
    grid.setDetailExpanded(6_000_002, true);
    await server.settle();
    await wait(500);
    const el = viewport(grid);
    const [x, y] = center(el);
    const topOf = (index: number) => box(grid.getCellElement(index, 'id')).top;
    for (const delta of [120, 64, -120, 240]) {
      await server.settle();
      // A row that is rendered before and after the step.
      const indices = [...root(grid).querySelectorAll('[part="body"] [role="row"]')]
        .map((row) => Number(row.getAttribute('aria-rowindex')) - 2)
        .sort((a, b) => a - b);
      const index = indices[Math.floor(indices.length / 2)];
      const before = topOf(index);
      await wheel(x, y, delta);
      await pause(150);
      await grid.whenIdle();
      expect(Math.round(topOf(index) - before), `a step of ${delta}`).to.equal(-delta);
    }
  });

  it('refuses to move rows of a pivot and server-side rows, and says why', async () => {
    const pivoted = await mount({
      columns: saleColumns,
      data: sales(100),
      rowDrag: true,
      editMode: 'apply',
      pivot: { rows: ['region'], values: [{ column: 'amount', aggregate: 'sum' }] },
    });
    await pivoted.whenIdle();
    const moves = collect(pivoted, 'ae-grid-row-move');
    pivoted.focusCell(1, 'pivot:rows');
    press(pivoted, 'ArrowDown', { altKey: true });
    await pivoted.whenIdle();
    expect(live()).to.equal('The rows of a pivot cannot be moved');
    expect(moves.length).to.equal(0);
    expect(pivoted.activeCell?.rowIndex).to.equal(1);
    for (const handle of root(pivoted).querySelectorAll('[part="row-drag-handle"]')) {
      expect(handle.getAttribute('aria-disabled')).to.equal('true');
    }

    const remote = await mount({ columns: saleColumns, rowId: 'id', rowDrag: true });
    const server = serve(remote, 500);
    remote.remote = { rowCount: 500 };
    await server.settle();
    const remoteMoves = collect(remote, 'ae-grid-row-move');
    remote.focusCell(2, 'region');
    press(remote, 'ArrowDown', { altKey: true });
    await remote.whenIdle();
    expect(live()).to.equal('Rows cannot be moved while the server decides their order');
    expect(remoteMoves.length).to.equal(0);
    const handle = root(remote).querySelector('[part="row-drag-handle"]') as HTMLElement;
    expect(handle.getAttribute('aria-disabled')).to.equal('true');
    pointer('pointerdown', handle, ...center(handle));
    pointer('pointermove', window, center(handle)[0], center(handle)[1] + 80);
    pointer('pointerup', window, center(handle)[0], center(handle)[1] + 80);
    await remote.whenIdle();
    expect(remoteMoves.length).to.equal(0);
    expect(remote.getRow(2)?.rowId).to.equal(2);
  });

  it('shows tooltips and tones on the cells of the scrolling rows only', async () => {
    const long = 'a text that is much too long for a column this narrow to show';
    const grid = await mount(
      {
        columns: [
          { id: 'id', type: 'number', width: 60 },
          {
            id: 'note',
            width: 90,
            tooltip: true,
            conditional: [{ when: { op: 'contains', value: 'long' }, tone: 'info' }],
          },
          {
            id: 'n',
            type: 'number',
            aggregate: 'sum',
            conditional: [{ when: { op: 'gte', value: 0 }, tone: 'positive' }],
          },
        ],
        data: Array.from({ length: 30 }, (_, i) => ({ id: i, note: long, n: i })),
        rowId: 'id',
        grandTotal: true,
        pinnedRows: { top: [4] },
      },
      { width: 500, height: 360 },
    );
    await grid.whenIdle();
    const over = async (el: Element) => {
      el.dispatchEvent(
        new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'mouse' }),
      );
      await wait(700);
    };
    await over(grid.getCellElement(2, 'note') as HTMLElement);
    expect(root(grid).querySelectorAll('[role="tooltip"]').length).to.equal(1);
    expect(grid.getCellElement(2, 'note')?.getAttribute('data-tone')).to.equal('info');
    (grid.getCellElement(2, 'note') as HTMLElement).dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, composed: true, pointerType: 'mouse' }),
    );
    await wait(50);
    expect(root(grid).querySelectorAll('[role="tooltip"]').length).to.equal(0);
    // A pinned row and the total row are outside the scrolling rows: no tooltip, no tone, and no
    // reference to a tooltip that does not exist.
    const pinned = grid.getPinnedCellElement('top', 0, 'note') as HTMLElement;
    await over(pinned);
    expect(root(grid).querySelectorAll('[role="tooltip"]').length).to.equal(0);
    expect(pinned.hasAttribute('aria-describedby')).to.equal(false);
    expect(pinned.hasAttribute('data-tone')).to.equal(false);
    const total = grid.getCellElement(grid.rowCount - 1, 'n') as HTMLElement;
    await over(total);
    expect(root(grid).querySelectorAll('[role="tooltip"]').length).to.equal(0);
    expect(total.hasAttribute('data-tone')).to.equal(false);
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid integration: the order number of a multi-column sort is readable', () => {
  const TOKENS = {
    light: {
      '--ae-color-primary': '#3b82f6',
      '--ae-text-primary': '#111827',
      '--ae-bg-primary': '#ffffff',
      '--ae-bg-secondary': '#f9fafb',
    },
    dark: {
      '--ae-color-primary': '#3b82f6',
      '--ae-text-primary': '#f9fafb',
      '--ae-bg-primary': '#111827',
      '--ae-bg-secondary': '#1f2937',
    },
  };
  /** A computed color as [r, g, b] in 0..1, from `rgb()` or `color(srgb …)`. */
  const channels = (color: string): number[] => {
    const numbers = (color.match(/-?\d*\.?\d+(e-?\d+)?/g) ?? []).map(Number);
    return color.startsWith('color(')
      ? numbers.slice(0, 3)
      : numbers.slice(0, 3).map((n) => n / 255);
  };
  const luminance = (color: string): number => {
    const [r, g, b] = channels(color).map((c) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** The first background that is not transparent, from an element up to the grid. */
  const backgroundOf = (el: Element): string => {
    for (
      let node: Element | null = el;
      node;
      node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host
    ) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color;
    }
    return 'rgb(255, 255, 255)';
  };

  for (const scheme of ['light', 'dark'] as const) {
    it(`has a contrast of at least 4.5:1 on the header with the ${scheme} tokens`, async () => {
      const grid = await mount({
        columns: peopleColumns,
        data: people(30),
        sort: [
          { column: 'city', direction: 'asc' },
          { column: 'amount', direction: 'desc' },
        ],
      });
      grid.style.colorScheme = scheme;
      for (const [name, value] of Object.entries(TOKENS[scheme]))
        grid.style.setProperty(name, value);
      await grid.whenIdle();
      const marks = [...root(grid).querySelectorAll<HTMLElement>('[part="sort-indicator"]')].filter(
        (el) => el.textContent !== '',
      );
      expect(marks.map((el) => el.textContent).sort()).to.deep.equal(['▲1', '▼2']);
      for (const mark of marks) {
        const ratio = contrast(getComputedStyle(mark).color, backgroundOf(mark));
        expect(ratio, `${scheme}: ${mark.textContent} at ${ratio.toFixed(2)}:1`).to.be.at.least(
          4.5,
        );
      }
      await expect(grid).to.be.accessible();
    });
  }
});
