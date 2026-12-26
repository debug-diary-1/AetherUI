import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { columnar, headerCells, mount, press, root, rows, scrollTo, viewport } from './helpers';

type Sale = { id: string; region: string; product: string; units: number; revenue: number };

const REGIONS = ['North', 'South', 'East', 'West'];

function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `s${i}`,
      region: REGIONS[(i * 7) % REGIONS.length],
      product: `Product ${(i * 13) % 17}`,
      units: (i * 37) % 100,
      revenue: ((i * 911) % 5000) / 4,
    });
  }
  return out;
}

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'region', header: 'Region', width: 120 },
  { id: 'product', header: 'Product', width: 160 },
  { id: 'units', header: 'Units', type: 'number', width: 100 },
  {
    id: 'revenue',
    header: 'Revenue',
    type: 'number',
    width: 130,
    format: { kind: 'number', minimumFractionDigits: 2 },
  },
];

const TOTAL = { region: 'All regions', units: 4950, revenue: 123456.5 };
const TARGET = { id: 'target', region: 'Target', units: 5000 };

/** What a row shows, the plain way: the reference for the cells of pinned rows. */
function expectedTexts(entry: Partial<Sale>): string[] {
  return [
    entry.id ?? '',
    entry.region ?? '',
    entry.product ?? '',
    entry.units === undefined ? '' : String(entry.units),
    entry.revenue === undefined
      ? ''
      : new Intl.NumberFormat(undefined, { minimumFractionDigits: 2 }).format(entry.revenue),
  ];
}

const band = (grid: AeGrid, edge: 'top' | 'bottom') =>
  root(grid).querySelector<HTMLElement>(`[part="pinned-${edge}"]`);

const bandRows = (grid: AeGrid, edge: 'top' | 'bottom') => [
  ...(band(grid, edge)?.querySelectorAll<HTMLElement>('[role="row"]') ?? []),
];

function bandTexts(grid: AeGrid, edge: 'top' | 'bottom'): string[][] {
  return bandRows(grid, edge).map((el) =>
    [...el.querySelectorAll<HTMLElement>('[role="gridcell"]')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
      )
      .map((cell) => cell.textContent ?? ''),
  );
}

/** Rendered body row of a view index when `pinnedTop` rows are pinned above the body. */
const bodyRow = (grid: AeGrid, index: number, pinnedTop: number) =>
  root(grid).querySelector<HTMLElement>(
    `[part="body"] [role="row"][aria-rowindex="${index + 2 + pinnedTop}"]`,
  );

const active = (grid: AeGrid) => root(grid).activeElement as HTMLElement | null;

/** Where focus is: the part of the focused cell, its row's aria-rowindex and its column. */
function focus(grid: AeGrid): [string, number, string] {
  const el = active(grid);
  return [
    el?.getAttribute('part') ?? '',
    Number(el?.parentElement?.getAttribute('aria-rowindex')),
    el?.getAttribute('data-column-id') ?? '',
  ];
}

const box = (el: Element | null) => (el as HTMLElement).getBoundingClientRect();

describe('ae-grid pinned rows', () => {
  describe('the bands', () => {
    it('shows rows by id and row objects above and below the scrolling rows', async () => {
      const data = sales(200);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        pinnedRows: { top: ['s5', TARGET], bottom: [TOTAL, 's150'] },
      });
      expect(grid.pinnedRows).to.deep.equal({ top: ['s5', TARGET], bottom: [TOTAL, 's150'] });
      expect(bandTexts(grid, 'top')).to.deep.equal([expectedTexts(data[5]), expectedTexts(TARGET)]);
      expect(bandTexts(grid, 'bottom')).to.deep.equal([
        expectedTexts(TOTAL),
        expectedTexts(data[150]),
      ]);
      // Rows are numbered in the order they are read: header, top band, rows, bottom band.
      expect(grid.rowCount).to.equal(200);
      expect(grid.getAttribute('aria-rowcount')).to.equal('205');
      expect(bandRows(grid, 'top').map((el) => el.getAttribute('aria-rowindex'))).to.deep.equal([
        '2',
        '3',
      ]);
      expect(rows(grid)[0].getAttribute('aria-rowindex')).to.equal('4');
      expect(rows(grid)[0].getAttribute('data-row-id')).to.equal('s0');
      expect(bandRows(grid, 'bottom').map((el) => el.getAttribute('aria-rowindex'))).to.deep.equal([
        '204',
        '205',
      ]);
      expect(band(grid, 'top')?.getAttribute('role')).to.equal('rowgroup');
      // The bands are where they say: under the header and at the lower edge, the rows between.
      const view = box(viewport(grid));
      const header = box(root(grid).querySelector('[part="header"]'));
      const top = box(band(grid, 'top'));
      const bottom = box(band(grid, 'bottom'));
      expect(top.top).to.equal(header.bottom);
      expect(top.height).to.equal(64);
      expect(bottom.height).to.equal(64);
      expect(Math.abs(bottom.bottom - (view.top + viewport(grid).clientHeight))).to.be.at.most(0.5);
      expect(box(bodyRow(grid, 0, 2)).top).to.equal(top.bottom);
      // A row pinned by id is also still in its place among the rows.
      expect(bodyRow(grid, 5, 2)?.getAttribute('data-row-id')).to.equal('s5');
      // Scrolled: the bands stay, the rows move under them.
      await scrollTo(grid, 32 * 100);
      expect(box(band(grid, 'top')).top).to.equal(top.top);
      expect(box(band(grid, 'bottom')).top).to.equal(bottom.top);
      expect(bandTexts(grid, 'top')[0]).to.deep.equal(expectedTexts(data[5]));
      const first = bodyRow(grid, 100, 2) as HTMLElement;
      expect(box(first).top).to.equal(top.bottom);
      expect(first.getAttribute('data-row-id')).to.equal('s100');
      // The last row ends where the bottom band begins.
      await scrollTo(grid, viewport(grid).scrollHeight);
      expect(Math.abs(box(bodyRow(grid, 199, 2)).bottom - bottom.top)).to.be.at.most(0.5);
      await expect(grid).to.be.accessible();
    });

    it('stays aligned with the columns, pinned columns and horizontal scrolling', async () => {
      const wide: AeGridColumn[] = [...columns];
      for (let i = 0; i < 30; i++) {
        wide.push({ id: `x${i}`, field: 'units', header: `X${i}`, type: 'number', width: 110 });
      }
      const grid = await mount({
        columns: wide,
        data: sales(100),
        rowId: 'id',
        pinnedRows: { top: [TARGET], bottom: ['s3'] },
        selectionMode: 'multiple',
        checkboxSelection: true,
      });
      grid.setColumnPin('region', 'left');
      grid.setColumnPin('revenue', 'right');
      await grid.whenIdle();
      const aligned = () => {
        const heads = new Map(
          headerCells(grid).map((el) => [el.getAttribute('data-column-id'), box(el)]),
        );
        let checked = 0;
        for (const edge of ['top', 'bottom'] as const) {
          const cells = bandRows(grid, edge)[0].querySelectorAll('[role="gridcell"]');
          // Windowed like the body: not every column has a cell.
          expect(cells.length).to.be.lessThan(20);
          for (const cell of cells) {
            const head = heads.get(cell.getAttribute('data-column-id'));
            if (!head) continue;
            expect(
              Math.abs(box(cell).left - head.left),
              cell.getAttribute('data-column-id') ?? '',
            ).to.be.at.most(0.5);
            expect(box(cell).width).to.equal(head.width);
            checked++;
          }
        }
        return checked;
      };
      expect(aligned()).to.be.greaterThan(10);
      await scrollTo(grid, 0, 1500);
      expect(aligned()).to.be.greaterThan(10);
      // Pinned columns stay at the edges of the bands too.
      const view = box(viewport(grid));
      const left = bandRows(grid, 'top')[0].querySelector('[data-column-id="region"]');
      const right = bandRows(grid, 'top')[0].querySelector('[data-column-id="revenue"]');
      expect(box(left).left).to.equal(view.left + 44);
      expect(Math.abs(box(right).right - (view.left + viewport(grid).clientWidth))).to.be.at.most(
        0.5,
      );
      expect(left?.textContent).to.equal('Target');
      // The grid's own columns have nothing to show in a pinned row.
      expect(
        bandRows(grid, 'top')[0].querySelector('[data-column-id="ae-grid:select"]')
          ?.childElementCount,
      ).to.equal(0);
      // Moving, hiding and resizing columns carries the bands along.
      grid.moveColumn('units', 0);
      grid.setColumnVisible('product', false);
      grid.setColumnWidth('id', 200);
      await grid.whenIdle();
      expect(aligned()).to.be.greaterThan(10);
      expect(bandRows(grid, 'top')[0].querySelector('[data-column-id="product"]')).to.equal(null);
    });

    it('takes no part in sorting, filtering, selection, ranges, copies or exports', async () => {
      const data = sales(60);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        selectionMode: 'multiple',
        pinnedRows: { top: ['s7'], bottom: [TOTAL] },
      });
      const top = bandTexts(grid, 'top');
      const bottom = bandTexts(grid, 'bottom');
      grid.sort = [{ column: 'units', direction: 'desc' }];
      grid.filters = { region: { kind: 'text', op: 'equals', value: 'North' } };
      grid.quickFilter = 'north';
      await grid.whenIdle();
      const reference = data
        .filter((entry) => entry.region === 'North')
        .sort((a, b) => b.units - a.units);
      expect(grid.rowCount).to.equal(reference.length);
      const rendered = rows(grid).map((el) => el.getAttribute('data-row-id'));
      expect(rendered.length).to.be.greaterThan(8);
      expect(rendered).to.deep.equal(reference.slice(0, rendered.length).map((entry) => entry.id));
      // s7 is not a North row: it is gone from the rows and still pinned.
      expect(data[7].region).to.not.equal('North');
      expect(bandTexts(grid, 'top')).to.deep.equal(top);
      expect(bandTexts(grid, 'bottom')).to.deep.equal(bottom);
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(reference.length + 3));
      expect(bandRows(grid, 'bottom')[0].getAttribute('aria-rowindex')).to.equal(
        String(reference.length + 3),
      );
      grid.selectAll();
      expect(grid.selectedCount).to.equal(reference.length);
      expect(bandRows(grid, 'top')[0].hasAttribute('aria-selected')).to.equal(false);
      const lines = (await (await grid.exportCsv()).text()).trim().split(/\r?\n/);
      expect(lines.length).to.equal(reference.length + 1);
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'region' }];
      expect((await grid.copy()).text.split('\n')).to.deep.equal(
        reference.slice(0, 2).map((entry) => `${entry.id}\t${entry.region}`),
      );
      // A press on a pinned row neither selects nor moves the active cell or the range.
      const cell = grid.getPinnedCellElement('top', 0, 'region') as HTMLElement;
      expect(cell.textContent).to.equal(data[7].region);
      const events: string[] = [];
      for (const name of ['ae-grid-select', 'ae-grid-cell-click', 'ae-grid-range-change']) {
        grid.addEventListener(name, () => events.push(name));
      }
      const before = grid.activeCell;
      cell.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
      cell.click();
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
      await grid.whenIdle();
      expect(events).to.deep.equal([]);
      expect(grid.activeCell).to.deep.equal(before);
      // An edit of the row shows in the band as well.
      grid.filters = {};
      grid.quickFilter = '';
      grid.sort = [];
      grid.applyEdits([{ rowId: 's7', columnId: 'product', value: 'Renamed' }]);
      await grid.whenIdle();
      expect(grid.getPinnedCellElement('top', 0, 'product')?.textContent).to.equal('Renamed');
    });

    it('keeps the bands in place when there are no rows', async () => {
      const grid = await mount({
        columns,
        data: [],
        rowId: 'id',
        pinnedRows: { top: [TARGET], bottom: [TOTAL] },
      });
      const empty = box(root(grid).querySelector('[part="empty"]'));
      expect(empty.top).to.equal(box(band(grid, 'top')).bottom);
      expect(Math.abs(empty.bottom - box(band(grid, 'bottom')).top)).to.be.at.most(0.5);
      expect(
        Math.abs(
          box(band(grid, 'bottom')).bottom -
            (box(viewport(grid)).top + viewport(grid).clientHeight),
        ),
      ).to.be.at.most(0.5);
      expect(grid.getAttribute('aria-rowcount')).to.equal('3');
      // The keyboard goes from the header through both bands.
      grid.focusCell(-1, 'region');
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'region']);
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 3, 'region']);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowUp');
      expect(focus(grid)).to.deep.equal(['header-cell', 1, 'region']);
      await expect(grid).to.be.accessible();
    });
  });

  describe('keyboard and focus', () => {
    it('moves between the header, the bands and the rows with the arrow keys', async () => {
      const data = sales(40);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        pinnedRows: { top: [TARGET, 's2'], bottom: [TOTAL, 's9'] },
      });
      const focusEvents: number[] = [];
      grid.addEventListener('ae-grid-cell-focus', (event) =>
        focusEvents.push((event as CustomEvent).detail.rowIndex),
      );
      grid.focusCell(-1, 'product');
      expect(press(grid, 'ArrowDown')).to.equal(false);
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'product']);
      // One tab stop in the whole grid, and it is not in a band.
      const stops = () => [...root(grid).querySelectorAll('[tabindex="0"]')];
      expect(stops().length).to.equal(1);
      expect(stops()[0].getAttribute('part')).to.equal('header-cell');
      // Inside a band: left, right, Home, End.
      press(grid, 'ArrowRight');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'units']);
      expect(active(grid)?.textContent).to.equal('5000');
      press(grid, 'Home');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'id']);
      press(grid, 'End');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'revenue']);
      press(grid, 'ArrowLeft');
      press(grid, 'ArrowLeft');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 2, 'product']);
      // The grid's active cell has not moved, and keys in a band are not keys on it.
      expect(grid.activeCell).to.include({ rowIndex: -1, columnId: 'product' });
      expect(press(grid, 'Enter')).to.equal(true);
      expect(grid.sort).to.deep.equal([]);
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 3, 'product']);
      expect(active(grid)?.textContent).to.equal(data[2].product);
      // On into the rows, and back.
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['cell', 4, 'product']);
      expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'product' });
      press(grid, 'ArrowDown');
      expect(grid.activeCell?.rowIndex).to.equal(1);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowUp');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 3, 'product']);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowUp');
      expect(focus(grid)).to.deep.equal(['header-cell', 1, 'product']);
      // The lower edge: the last row leads into the bottom band, which ends the grid.
      press(grid, 'End', { ctrlKey: true });
      await grid.whenIdle();
      expect(grid.activeCell).to.include({ rowIndex: 39, columnId: 'revenue' });
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 44, 'revenue']);
      expect(active(grid)?.textContent).to.equal(expectedTexts(TOTAL)[4]);
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 45, 'revenue']);
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', 45, 'revenue']);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowUp');
      expect(focus(grid)).to.deep.equal(['cell', 43, 'revenue']);
      expect(grid.activeCell?.rowIndex).to.equal(39);
      // From a band, Ctrl+Home is the first cell of the rows.
      press(grid, 'ArrowDown');
      press(grid, 'Home', { ctrlKey: true });
      await grid.whenIdle();
      expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'id' });
      expect(focus(grid)).to.deep.equal(['cell', 4, 'id']);
      expect(stops().length).to.equal(1);
      expect(focusEvents.every((index) => index >= -1 && index < 40)).to.equal(true);
    });

    it('keeps focus on a pinned cell while the grid repaints and scrolls', async () => {
      const wide: AeGridColumn[] = [...columns];
      for (let i = 0; i < 30; i++)
        wide.push({ id: `x${i}`, field: 'units', header: `X${i}`, width: 110 });
      const data = sales(500);
      const grid = await mount({
        columns: wide,
        data,
        rowId: 'id',
        pinnedRows: { top: ['s1'], bottom: [TOTAL] },
      });
      grid.focusCell(499, 'units');
      await grid.whenIdle();
      press(grid, 'ArrowDown');
      const cell = active(grid) as HTMLElement;
      expect(focus(grid)).to.deep.equal(['pinned-cell', 503, 'units']);
      // Sorting, new data and scrolling repaint the rows; the pinned cell keeps the focus.
      grid.sort = [{ column: 'units', direction: 'asc' }];
      await grid.whenIdle();
      await scrollTo(grid, 0);
      await scrollTo(grid, 2000, 1800);
      expect(active(grid)).to.equal(cell);
      expect(cell.isConnected).to.equal(true);
      // Arrowing sideways scrolls the columns along.
      for (let i = 0; i < 20; i++) press(grid, 'ArrowRight');
      await grid.whenIdle();
      expect(focus(grid)[2]).to.equal('x18');
      const view = box(viewport(grid));
      expect(box(active(grid)).right).to.be.at.most(view.left + viewport(grid).clientWidth + 0.5);
      expect(box(active(grid)).left).to.be.at.least(view.left);
      // When the focused pinned row goes away, focus goes back to the active cell.
      grid.pinnedRows = { top: ['s1'] };
      await grid.whenIdle();
      expect(band(grid, 'bottom')?.childElementCount).to.equal(0);
      expect(active(grid)?.getAttribute('part')).to.equal('cell');
      expect(grid.contains(document.activeElement)).to.equal(true);
    });
  });

  describe('with the other features', () => {
    it('keeps group rows, tree toggles, editing and details working under a top band', async () => {
      const data = sales(80);
      const grid = await mount({
        columns: columns.map((col) => (col.id === 'product' ? { ...col, editable: true } : col)),
        data,
        rowId: 'id',
        group: [{ column: 'region' }],
        pinnedRows: { top: [TARGET, 's4'], bottom: [TOTAL] },
        editMode: 'apply',
      });
      expect(grid.getAttribute('role')).to.equal('treegrid');
      expect(grid.rowCount).to.equal(4);
      expect(grid.getAttribute('aria-rowcount')).to.equal('8');
      await expect(grid).to.be.accessible();
      // A click on the second group row opens that group, not the one two rows further.
      const second = bodyRow(grid, 1, 2) as HTMLElement;
      const key = grid.getRow(1)?.kind === 'group' ? grid.getRow(1) : null;
      second
        .querySelector('[part="group-toggle"]')
        ?.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
        );
      await grid.whenIdle();
      const members = data.filter(
        (entry) => entry.region === (key as { group: { key: unknown } }).group.key,
      );
      expect(grid.rowCount).to.equal(4 + members.length);
      expect(bodyRow(grid, 2, 2)?.getAttribute('data-row-id')).to.equal(members[0].id);
      expect(bodyRow(grid, 1, 2)?.getAttribute('aria-expanded')).to.equal('true');
      // The keyboard: ArrowUp on the first group row leads into the band; Enter toggles a group.
      grid.focusCell(0, 'region');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(bodyRow(grid, 0, 2)?.getAttribute('aria-expanded')).to.equal('true');
      press(grid, 'Enter');
      await grid.whenIdle();
      press(grid, 'ArrowUp');
      expect(focus(grid)[0]).to.equal('pinned-cell');
      expect(focus(grid)[1]).to.equal(3);
      // A double click edits the cell that was clicked.
      const target = grid.getCellElement(3, 'product') as HTMLElement;
      expect(target.textContent).to.equal(members[1].product);
      target.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, composed: true, button: 0 }),
      );
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      expect(input.value).to.equal(members[1].product);
      expect(target.contains(input)).to.equal(true);
      input.value = 'Edited';
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(members[1].product).to.equal('Edited');
      // Master/detail under a band: the toggle opens its own row.
      grid.group = [];
      grid.detail = { template: 'keyValue', fields: ['product'] };
      await grid.whenIdle();
      const sixth = bodyRow(grid, 6, 2) as HTMLElement;
      (sixth.querySelector('[part="detail-toggle"]') as HTMLElement).click();
      await grid.whenIdle();
      expect(grid.isDetailExpanded('s6')).to.equal(true);
      expect(bodyRow(grid, 6, 2)?.querySelector('[part="detail"]')?.textContent).to.contain(
        data[6].product,
      );
      await expect(grid).to.be.accessible();
    });

    it('shows a row pinned by id when the server has sent it', async () => {
      const grid = await mount({
        columns,
        rowId: 'id',
        pinnedRows: { top: ['s3'], bottom: [TOTAL] },
      });
      const table = sales(5000);
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const { requestId, startRow, endRow } = (event as CustomEvent).detail;
        setTimeout(() => {
          grid.provideRows(requestId, { rows: table.slice(startRow, endRow), rowCount: 5000 });
        }, 5);
      });
      grid.remote = { rowCount: 5000, debounce: 0 };
      await grid.whenIdle();
      // Not loaded yet: only the row object is pinned.
      expect(bandRows(grid, 'top').length).to.equal(0);
      expect(bandTexts(grid, 'bottom')).to.deep.equal([expectedTexts(TOTAL)]);
      expect(grid.getAttribute('aria-rowcount')).to.equal('5002');
      await new Promise((resolve) => setTimeout(resolve, 60));
      await grid.whenIdle();
      expect(bandTexts(grid, 'top')).to.deep.equal([expectedTexts(table[3])]);
      expect(grid.getAttribute('aria-rowcount')).to.equal('5003');
      expect(bodyRow(grid, 0, 1)?.getAttribute('data-row-id')).to.equal('s0');
      expect(bodyRow(grid, 0, 1)?.hasAttribute('aria-busy')).to.equal(false);
    });
  });

  describe('view state and input', () => {
    it('round-trips pinned ids through grid.view', async () => {
      const data = sales(50);
      const grid = await mount({ columns, data, rowId: 'id' });
      const changes: Array<[string, string]> = [];
      grid.addEventListener('ae-grid-view-change', (event) => {
        const detail = (event as CustomEvent).detail;
        changes.push([detail.reason, detail.source]);
      });
      expect(grid.view.pinnedRows).to.equal(undefined);
      expect(grid.pinnedRows).to.deep.equal({ top: [], bottom: [] });
      grid.pinnedRows = { top: ['s1', TARGET, 's2'], bottom: ['s3'] };
      await grid.whenIdle();
      expect(changes).to.deep.equal([['pinned-rows', 'api']]);
      // A view holds ids; a row object is data and is not part of it.
      expect(grid.view.pinnedRows).to.deep.equal({ top: ['s1', 's2'], bottom: ['s3'] });
      const saved = JSON.parse(JSON.stringify(grid.view));
      const other = await mount({ columns, data, rowId: 'id', pinnedRows: { top: [TOTAL] } });
      other.view = saved;
      await other.whenIdle();
      expect(other.view.pinnedRows).to.deep.equal(saved.pinnedRows);
      expect(bandTexts(other, 'top')).to.deep.equal([
        expectedTexts(TOTAL),
        expectedTexts(data[1]),
        expectedTexts(data[2]),
      ]);
      expect(bandTexts(other, 'bottom')).to.deep.equal([expectedTexts(data[3])]);
      // A view without the key unpins the ids and leaves the row object.
      other.view = {};
      await other.whenIdle();
      expect(bandTexts(other, 'top')).to.deep.equal([expectedTexts(TOTAL)]);
      expect(bandRows(other, 'bottom').length).to.equal(0);
      expect(other.view.pinnedRows).to.equal(undefined);
      expect(other.getAttribute('aria-rowcount')).to.equal('52');
      expect(rows(other)[0].getAttribute('aria-rowindex')).to.equal('3');
    });

    it('ignores and bounds input that is not a list of rows', async () => {
      const data = sales(200);
      const grid = await mount({ columns, data, rowId: 'id' });
      for (const bad of [
        's1',
        5,
        ['s1'],
        true,
        { top: 's1', bottom: 7 },
        { top: [null, [], true, NaN] },
      ]) {
        grid.pinnedRows = bad as never;
        await grid.whenIdle();
        expect(grid.pinnedRows, JSON.stringify(bad)).to.deep.equal({ top: [], bottom: [] });
        expect(bandRows(grid, 'top').length + bandRows(grid, 'bottom').length).to.equal(0);
      }
      expect(grid.getAttribute('aria-rowcount')).to.equal('201');
      // At most 50 rows a band; an id is pinned once; ids that are not rows are not shown.
      grid.pinnedRows = {
        top: data.map((entry) => entry.id),
        bottom: ['s1', 's1', 'nobody', 12345, { region: '<img src=x onerror=alert(1)>' }],
      };
      await grid.whenIdle();
      expect(grid.pinnedRows.top?.length).to.equal(50);
      expect(bandRows(grid, 'top').length).to.equal(50);
      expect(grid.pinnedRows.bottom?.length).to.equal(4);
      expect(bandRows(grid, 'bottom').length).to.equal(2);
      // Text, never markup.
      expect(band(grid, 'bottom')?.querySelector('img')).to.equal(null);
      expect(bandTexts(grid, 'bottom')[1][1]).to.equal('<img src=x onerror=alert(1)>');
      expect(grid.getAttribute('aria-rowcount')).to.equal('253');
      grid.view = { pinnedRows: { top: [{ region: 'x' }, 's9', {}], bottom: 'all' } as never };
      await grid.whenIdle();
      expect(grid.view.pinnedRows).to.deep.equal({ top: ['s9'], bottom: [] });
      grid.view = { pinnedRows: ['s1'] as never };
      await grid.whenIdle();
      expect(grid.view.pinnedRows).to.equal(undefined);
      expect(grid.getPinnedCellElement('top', 0, 'id')).to.equal(null);
      expect(grid.getPinnedCellElement('side' as never, 0, 'id')).to.equal(null);
      grid.pinnedRows = null;
      await grid.whenIdle();
      expect(rows(grid)[0].getAttribute('aria-rowindex')).to.equal('2');
      expect(box(rows(grid)[0]).top).to.equal(
        box(root(grid).querySelector('[part="header"]')).bottom,
      );
    });
  });

  describe('one million rows', () => {
    it('pins rows above and below a million scrolling rows', async function () {
      this.timeout(30000);
      const n = 1_000_000;
      const { data, columns: cols } = columnar(n);
      const grid = await mount({
        columns: cols,
        data,
        pinnedRows: { top: [999_999, { c0: -1, c1: 42 }], bottom: [0, 500_000] },
      });
      expect(bandTexts(grid, 'top').map((texts) => texts[0])).to.deep.equal(['999999', '-1']);
      expect(bandTexts(grid, 'bottom').map((texts) => texts[0])).to.deep.equal(['0', '500000']);
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(n + 5));
      expect(bandRows(grid, 'bottom')[1].getAttribute('aria-rowindex')).to.equal(String(n + 5));
      const el = viewport(grid);
      const top = box(band(grid, 'top'));
      const bottom = box(band(grid, 'bottom'));
      // Scaled scrolling reaches the last row, which ends at the bottom band.
      await scrollTo(grid, el.scrollHeight);
      const last = bodyRow(grid, n - 1, 2) as HTMLElement;
      expect(last === null).to.equal(false);
      expect(last.getAttribute('aria-rowindex')).to.equal(String(n + 3));
      expect(Math.abs(box(last).bottom - bottom.top)).to.be.at.most(1);
      expect(box(band(grid, 'top')).top).to.equal(top.top);
      // The middle, and the start: rows begin under the top band.
      grid.scrollToRow(500_000);
      await grid.whenIdle();
      const middle = box(bodyRow(grid, 500_000, 2));
      expect(middle.top).to.be.at.least(top.bottom - 0.5);
      expect(middle.bottom).to.be.at.most(bottom.top + 0.5);
      await scrollTo(grid, 0);
      expect(box(bodyRow(grid, 0, 2)).top).to.equal(top.bottom);
      expect(rows(grid).length).to.be.lessThan(40);
      // Sorted: the rows turn around, the bands do not.
      grid.sort = [{ column: 'c0', direction: 'desc' }];
      await grid.whenIdle();
      expect(grid.getCellElement(0, 'c0')?.textContent).to.equal('999999');
      expect(bandTexts(grid, 'top').map((texts) => texts[0])).to.deep.equal(['999999', '-1']);
      // The keyboard crosses from the last row into the band.
      grid.focusCell(n - 1, 'c1');
      await grid.whenIdle();
      press(grid, 'ArrowDown');
      expect(focus(grid)).to.deep.equal(['pinned-cell', n + 4, 'c1']);
      press(grid, 'ArrowUp');
      expect(grid.activeCell?.rowIndex).to.equal(n - 1);
    });
  });
});
