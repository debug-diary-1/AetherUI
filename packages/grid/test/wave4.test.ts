import { expect } from '@open-wc/testing';
import { AeGrid as AeGridClass } from '../src/index';
import type { AeGrid, AeGridPageChangeEventDetail } from '../src/index';
import { readPdf, pdfLines, unzipText } from './files';
import { mount, press, root, rows, viewport } from './helpers';
import { keyPress, media, mouseClick, mouseDouble, mouseMove, pause } from './input';
import { groupsOf, pivotOf, sales, serverGrid, settle } from './server-fake';

/*
 * Features of the fourth round meeting each other: pages, merged cells, charts, rows from a
 * server, components of the page, row transfer and the fill handle, in one grid.
 */

const COUNTRIES = ['Chile', 'Norway', 'Peru', 'Spain'];

interface Entry {
  id: number;
  country: string;
  city: string;
  name: string;
  amount: number;
  units: number;
}

/** Six rows per country and three per city, in runs: what `rowSpan` merges. */
const entries = (count: number, from = 0): Entry[] =>
  Array.from({ length: count }, (_, i) => ({
    id: from + i + 1,
    country: COUNTRIES[Math.floor(i / 6) % COUNTRIES.length],
    city: `City ${Math.floor(i / 3)}`,
    name: `Person ${from + i + 1}`,
    amount: (i * 37) % 500,
    units: (i * 7) % 40,
  }));

const merged = [
  { id: 'id', header: 'ID', type: 'number', width: 70, pin: 'left' },
  { id: 'country', header: 'Country', rowSpan: true, width: 120 },
  { id: 'city', header: 'City', rowSpan: { within: ['country'] }, width: 120 },
  { id: 'name', header: 'Name', width: 140, editable: true },
  { id: 'amount', header: 'Amount', type: 'number', width: 100, editable: true },
  { id: 'units', header: 'Units', type: 'number', width: 100 },
];
const plain = merged.map(({ rowSpan: _rowSpan, ...column }) => column);

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** Layout that follows a measurement (a ResizeObserver) is in place two frames later. */
async function laidOut(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await frame();
  await frame();
  await grid.whenIdle();
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
function boxOf(el: Element | null): Box {
  if (!el) throw new Error('the element is not there');
  const r = el.getBoundingClientRect();
  return {
    left: Math.round(r.left),
    top: Math.round(r.top),
    right: Math.round(r.right),
    bottom: Math.round(r.bottom),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}
const part = (grid: AeGrid, selector: string) => boxOf(root(grid).querySelector(selector));
const cellBox = (grid: AeGrid, rowIndex: number, columnId: string) =>
  boxOf(grid.getCellElement(rowIndex, columnId));
const cellText = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId)?.textContent ?? null;
const centre = (box: Box): [number, number] => [
  (box.left + box.right) / 2,
  (box.top + box.bottom) / 2,
];
/** What is drawn at a point of the grid: the part and the text of the element hit. */
function hit(grid: AeGrid, x: number, y: number): { part: string | null; text: string | null } {
  const el = root(grid).elementFromPoint(x, y);
  const cell = el?.closest('[role="gridcell"], [role="rowheader"], [part~="fill-handle"]') ?? el;
  return { part: cell?.getAttribute('part') ?? null, text: cell?.textContent ?? null };
}

function warnings(): { list: string[]; stop(): void } {
  const list: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    list.push(args.map(String).join(' '));
  };
  return {
    list,
    stop() {
      console.warn = original;
    },
  };
}

async function sheetOf(blob: Blob): Promise<string> {
  const files = await unzipText(blob);
  for (const [name, text] of files) if (name.includes('sheet1')) return text;
  throw new Error('the workbook has no sheet');
}
const mergesOf = (sheet: string) =>
  [...sheet.matchAll(/<mergeCell ref="([A-Z0-9:]+)"\/>/g)].map((match) => match[1]);
const csvLines = async (blob: Blob) => (await blob.text()).trim().split('\r\n');

describe('fourth wave together', () => {
  describe('the arrangement around the rows', () => {
    const names = { status: 'wave4-status' };
    before(() => {
      AeGridClass.registerStatusItem(names.status, {
        create(context: { element: HTMLElement }) {
          context.element.textContent = 'Synced';
        },
      } as never);
    });
    after(() => {
      AeGridClass.registerStatusItem(names.status, null);
    });

    async function everything(width: number, dir: 'ltr' | 'rtl'): Promise<AeGrid> {
      const grid = await mount({}, { width, height: 720 });
      grid.setAttribute('dir', dir);
      Object.assign(grid, {
        columns: merged,
        data: entries(200),
        rowId: 'id',
        pagination: { pageSize: 20 },
        statusBar: true,
        allowCustomStatusItems: true,
        statusItems: [{ kind: 'custom', name: names.status }],
        advancedFilterBar: true,
        sideBar: { open: 'columns' },
        charts: [
          { id: 'below', category: 'country', series: ['amount'] },
          { id: 'side', category: 'country', series: ['units'], placement: 'side' },
        ],
      });
      await laidOut(grid);
      return grid;
    }

    function boxes(grid: AeGrid) {
      return {
        grid: boxOf(grid),
        bar: part(grid, '[part~="advanced-filter-bar"]'),
        rows: part(grid, '[part="viewport"]'),
        status: part(grid, '[part="status-bar"]'),
        item: part(grid, '[part~="status-custom"]'),
        pager: part(grid, '[part="pager"]'),
        sideBar: part(grid, '[part="side-bar"]'),
        below: part(grid, '[part="chart"][data-chart-id="below"]'),
        side: part(grid, '[part="chart"][data-chart-id="side"]'),
      };
    }

    /** From the top: filter bar, rows, status bar, pager, the charts below; nothing overlaps. */
    function stacked(b: ReturnType<typeof boxes>): void {
      expect(b.bar.bottom).to.be.at.most(b.rows.top + 1);
      expect(b.rows.bottom).to.be.at.most(b.status.top + 1);
      expect(b.status.bottom).to.be.at.most(b.pager.top + 1);
      expect(b.pager.bottom).to.be.at.most(b.below.top + 1);
      expect(b.below.bottom).to.be.at.most(b.grid.bottom + 1);
      expect(b.sideBar.bottom).to.be.at.most(b.status.top + 1);
      // The bars reach over the whole width, under the side bar too.
      for (const whole of [b.bar, b.status, b.pager]) {
        expect(whole.width).to.be.at.least(b.grid.width - 4);
      }
      // The status item of the page is in the status bar.
      expect(b.item.top).to.be.at.least(b.status.top - 1);
      expect(b.item.bottom).to.be.at.most(b.status.bottom + 1);
      expect(b.item.width).to.be.above(0);
    }

    it('is one arrangement at 1366 px: rows, the chart beside them, the side bar; then the bars and the chart below', async () => {
      const grid = await everything(1366, 'ltr');
      const b = boxes(grid);
      stacked(b);
      expect(b.rows.width).to.be.above(400);
      expect(b.rows.right).to.be.at.most(b.side.left + 1);
      expect(b.side.right).to.be.at.most(b.sideBar.left + 1);
      expect(b.sideBar.right).to.be.at.most(b.grid.right + 1);
      expect(b.side.bottom).to.be.at.most(b.status.top + 1);
      expect(b.side.top).to.be.at.least(b.bar.bottom - 1);
      expect(b.below.width).to.be.at.least(b.grid.width - 40);
    });

    it('is mirrored from right to left', async () => {
      const grid = await everything(1366, 'rtl');
      const b = boxes(grid);
      stacked(b);
      expect(b.rows.width).to.be.above(400);
      expect(b.sideBar.left).to.be.at.least(b.grid.left - 1);
      expect(b.sideBar.right).to.be.at.most(b.side.left + 1);
      expect(b.side.right).to.be.at.most(b.rows.left + 1);
      expect(b.side.bottom).to.be.at.most(b.status.top + 1);
    });

    for (const dir of ['ltr', 'rtl'] as const) {
      it(`at 390 px (${dir}) a chart beside the rows is shown below them, and returns when there is room`, async () => {
        const grid = await everything(390, dir);
        let b = boxes(grid);
        stacked(b);
        // The rows keep a width, and both charts are under the pager: one under the other,
        // each as wide as the dock, which scrolls down to the second and never across.
        expect(b.rows.width).to.be.at.least(60);
        expect(b.side.top).to.be.at.least(b.pager.bottom - 1);
        expect(b.side.top).to.be.at.least(b.below.bottom - 1);
        const dock = grid.shadowRoot!.querySelector(
          '[part~="chart-dock"][data-placement="below"]',
        ) as HTMLElement;
        expect(dock.scrollWidth).to.be.at.most(dock.clientWidth);
        expect(Math.abs(b.side.width - dock.clientWidth)).to.be.at.most(1);
        expect(Math.abs(b.below.width - dock.clientWidth)).to.be.at.most(1);
        expect(b.side.left).to.be.at.least(b.grid.left - 1);
        expect(b.side.right).to.be.at.most(b.grid.right + 1);
        dock.scrollTop = dock.scrollHeight;
        expect(boxes(grid).side.bottom).to.be.at.most(b.grid.bottom + 1);
        dock.scrollTop = 0;
        // The setting is as it was: the place is a matter of the room.
        expect(grid.charts[1].placement).to.equal('side');
        grid.style.width = '1200px';
        await laidOut(grid);
        await laidOut(grid);
        b = boxes(grid);
        stacked(b);
        expect(b.side.bottom).to.be.at.most(b.status.top + 1);
        if (dir === 'ltr') expect(b.rows.right).to.be.at.most(b.side.left + 1);
        else expect(b.side.right).to.be.at.most(b.rows.left + 1);
      });
    }

    it('the pager takes its colours and its font size from its custom properties', async () => {
      const grid = await everything(1366, 'ltr');
      grid.style.setProperty('--ae-grid-pager-font-size', '20px');
      grid.style.setProperty('--ae-grid-pager-fg', 'rgb(1, 2, 3)');
      const pager = root(grid).querySelector('[part="pager"]') as HTMLElement;
      expect(getComputedStyle(pager).fontSize).to.equal('20px');
      expect(getComputedStyle(pager).color).to.equal('rgb(1, 2, 3)');
    });

    it('has the pager after the rows and the status bar in the order of the page, and the chart below after it', async () => {
      const grid = await everything(1366, 'ltr');
      const order = (a: string, b: string) =>
        (root(grid).querySelector(a) as Element).compareDocumentPosition(
          root(grid).querySelector(b) as Element,
        ) & Node.DOCUMENT_POSITION_FOLLOWING;
      expect(order('[part="viewport"]', '[part="pager"]')).to.equal(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(order('[part="pager"]', '[part="chart"][data-chart-id="below"]')).to.equal(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
  });

  describe('pages and merged cells', () => {
    async function paged(props: Record<string, unknown> = {}) {
      return mount(
        { columns: merged, data: entries(60), rowId: 'id', pagination: { pageSize: 10 }, ...props },
        { width: 720, height: 500 },
      );
    }

    it('a merged cell ends with the page: every page shows whole cells of its own rows', async () => {
      const grid = await paged();
      // Norway is rows 6 to 11: four of them on the first page, two on the second.
      expect(grid.getCellSpan(8, 'country')).to.deep.equal({
        rowIndex: 6,
        columnId: 'country',
        rowSpan: 4,
        columnSpan: 1,
      });
      expect(grid.getCellElement(6, 'country')?.getAttribute('aria-rowspan')).to.equal('4');
      expect(cellBox(grid, 6, 'country').bottom).to.be.closeTo(cellBox(grid, 9, 'name').bottom, 1);
      grid.goToPage(2);
      await grid.whenIdle();
      expect(grid.getCellSpan(11, 'country')).to.deep.equal({
        rowIndex: 10,
        columnId: 'country',
        rowSpan: 2,
        columnSpan: 1,
      });
      const cell = grid.getCellElement(10, 'country') as HTMLElement;
      expect(cell.textContent).to.equal('Norway');
      expect(cell.getAttribute('aria-rowspan')).to.equal('2');
      const box = boxOf(cell);
      expect(box.top).to.be.closeTo(cellBox(grid, 10, 'name').top, 1);
      expect(box.bottom).to.be.closeTo(cellBox(grid, 11, 'name').bottom, 1);
      // No row of another page is drawn for it.
      const drawn = rows(grid).map((row) => Number(row.getAttribute('aria-rowindex')));
      expect(Math.min(...drawn)).to.equal(12);
      expect(Math.max(...drawn)).to.equal(21);
      // The last cell of the page ends with it as well (Spain is rows 18 to 23).
      expect(grid.getCellSpan(19, 'country')?.rowSpan).to.equal(2);
    });

    it('a click on the lower part of a merged cell and a walk by keys stay on the page', async () => {
      const grid = await paged({ pagination: { pageSize: 10, page: 2 } });
      const turns: number[] = [];
      grid.addEventListener('ae-grid-page-change', (event) =>
        turns.push((event as CustomEvent<AeGridPageChangeEventDetail>).detail.page),
      );
      const box = cellBox(grid, 10, 'country');
      await mouseClick((box.left + box.right) / 2, box.bottom - 6);
      await grid.whenIdle();
      expect(grid.activeCell).to.deep.include({ rowIndex: 10, columnId: 'country' });
      expect(grid.getPage()?.page).to.equal(2);
      // Down: Peru (12 to 17), then Spain's part of this page; up again to Norway's part.
      press(grid, 'ArrowDown');
      expect(grid.activeCell?.rowIndex).to.equal(12);
      press(grid, 'ArrowDown');
      expect(grid.activeCell?.rowIndex).to.equal(18);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowUp');
      expect(grid.activeCell?.rowIndex).to.equal(10);
      await grid.whenIdle();
      expect(turns).to.deep.equal([]);
      // One more step down from the last cell of the page is the next page.
      grid.focusCell(18, 'country');
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      expect(grid.getPage()?.page).to.equal(3);
      expect(grid.activeCell?.rowIndex).to.equal(20);
      expect(grid.getCellSpan(20, 'country')?.rowSpan).to.equal(4);
      expect(turns).to.deep.equal([3]);
    });

    it('a range grows to the merged cells of the page, and the files hold the merged cells of all rows', async () => {
      const grid = await paged({ pagination: { pageSize: 10, page: 2 } });
      grid.ranges = [{ startRow: 11, endRow: 11, startColumn: 'country', endColumn: 'name' }];
      await grid.whenIdle();
      expect(grid.ranges).to.deep.equal([
        { startRow: 9 + 1, endRow: 11, startColumn: 'country', endColumn: 'name' },
      ]);
      // The whole view: Norway is one cell of six rows (sheet rows 8 to 13), whatever the page.
      const all = mergesOf(await sheetOf(await grid.exportXlsx()));
      expect(all).to.include('B8:B13');
      expect(all.filter((ref) => ref.startsWith('B')).length).to.equal(10);
      // The page: its ten rows, the cells cut where the page ends.
      const page = mergesOf(await sheetOf(await grid.exportXlsx({ scope: 'page' })));
      expect(page.filter((ref) => ref.startsWith('B'))).to.deep.equal([
        'B2:B3',
        'B4:B9',
        'B10:B11',
      ]);
      const pdf = await readPdf(await grid.exportPdf({ scope: 'page' }));
      expect(pdf.pages.length).to.equal(1);
      const lines = pdfLines(pdf.pages[0]).filter((line) => /^\d+$/.test(line[0]));
      expect(lines.map((line) => line[0])).to.deep.equal([
        '11',
        '12',
        '13',
        '14',
        '15',
        '16',
        '17',
        '18',
        '19',
        '20',
      ]);
      // A merged cell is written once, in its first row of the page.
      expect(lines[0]).to.include('Norway');
      expect(lines[1]).not.to.include('Norway');
      expect(lines[2]).to.include('Peru');
    });

    it('the page size changes where the cells end, and without pages they are whole again', async () => {
      const grid = await paged();
      grid.pagination = { pageSize: 5 };
      await grid.whenIdle();
      expect(grid.getCellSpan(0, 'country')?.rowSpan).to.equal(5);
      grid.goToPage(2);
      await grid.whenIdle();
      expect(grid.getCellSpan(5, 'country')).to.deep.include({ rowIndex: 5, rowSpan: 1 });
      expect(grid.getCellSpan(6, 'country')).to.deep.include({ rowIndex: 6, rowSpan: 4 });
      grid.pagination = false;
      await grid.whenIdle();
      expect(grid.getCellSpan(6, 'country')).to.deep.include({ rowIndex: 6, rowSpan: 6 });
      expect(grid.getCellElement(6, 'country')?.getAttribute('aria-rowspan')).to.equal('6');
    });
  });

  describe('pages and charts', () => {
    it('a chart draws the rows of the view, not of the page; a chart of some rows draws those rows', async () => {
      const data = entries(60);
      const grid = await mount(
        {
          columns: plain,
          data,
          rowId: 'id',
          pagination: { pageSize: 10 },
          charts: [
            { id: 'all', category: 'country', series: ['amount'] },
            { id: 'some', category: 'name', series: ['amount'], rows: { start: 12, end: 17 } },
          ],
        },
        { width: 900, height: 600 },
      );
      const sums = COUNTRIES.map((country) =>
        data.filter((entry) => entry.country === country).reduce((sum, e) => sum + e.amount, 0),
      );
      const first = await grid.getChartData('all');
      expect(first?.categories).to.deep.equal(COUNTRIES);
      expect(first?.series[0].values).to.deep.equal(sums);
      // Rows 12 to 17 are on the second page; the chart shows them from the first.
      const some = await grid.getChartData('some');
      expect(some?.categories).to.deep.equal(data.slice(12, 18).map((entry) => entry.name));
      expect(some?.series[0].values).to.deep.equal(data.slice(12, 18).map((e) => e.amount));
      grid.goToPage(4);
      await grid.whenIdle();
      expect((await grid.getChartData('all'))?.series[0].values).to.deep.equal(sums);
      expect((await grid.getChartData('some'))?.categories).to.deep.equal(some?.categories);
      // It is what a copy of those rows holds.
      grid.ranges = [{ startRow: 12, endRow: 17, startColumn: 'name', endColumn: 'amount' }];
      const lines = await csvLines(await grid.exportCsv({ scope: 'range', headers: false }));
      expect(lines.map((line) => line.split(',')[0])).to.deep.equal(some?.categories);
      expect(lines.map((line) => Number(line.split(',')[1]))).to.deep.equal(some?.series[0].values);
      // A filter changes the view, so it changes the chart.
      grid.filters = { country: { kind: 'set', values: ['Peru'] } };
      await grid.whenIdle();
      expect((await grid.getChartData('all'))?.categories).to.deep.equal(['Peru']);
    });

    it('with rows from a server the view is the page, and so is the chart', async () => {
      const table = sales(80);
      const { grid, server } = await serverGrid(
        table,
        {},
        {
          pagination: { pageSize: 20 },
          charts: [{ id: 'c', category: 'id', series: ['qty'] }],
        },
      );
      const first = await grid.getChartData('c');
      expect(first?.categories).to.deep.equal(table.slice(0, 20).map((row) => row.id));
      expect(first?.series[0].values).to.deep.equal(table.slice(0, 20).map((row) => row.qty));
      grid.goToPage(3);
      await settle(grid, server);
      const third = await grid.getChartData('c');
      expect(third?.categories).to.deep.equal(table.slice(40, 60).map((row) => row.id));
    });
  });

  describe('pages and the groups of a server', () => {
    it('Alt+PageDown turns the page from a group row, and the keys of the group row stay its own', async () => {
      const table = sales(400);
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        {
          columns: [
            { id: 'country', header: 'Country', width: 140 },
            { id: 'product', header: 'Product', width: 120, rowSpan: true },
            { id: 'qty', header: 'Qty', type: 'number', width: 90, aggregate: 'sum' },
          ],
          group: [{ column: 'country' }],
          sort: [{ column: 'product', direction: 'asc' }],
          pagination: { pageSize: 5 },
        },
      );
      const groups = groupsOf(table, ['country'], []);
      const turns: Array<[number, string]> = [];
      grid.addEventListener('ae-grid-page-change', (event) => {
        const detail = (event as CustomEvent<AeGridPageChangeEventDetail>).detail;
        turns.push([detail.page, detail.source]);
      });
      grid.focusCell(1, 'country');
      await grid.whenIdle();
      press(grid, 'PageDown', { altKey: true });
      await settle(grid, server);
      expect(turns).to.deep.equal([[2, 'user']]);
      expect(grid.getPage()).to.deep.include({ page: 2, pageCount: 3, rowCount: 12 });
      expect(grid.getRow(0)).to.have.nested.property('group.key', groups[5].key);
      // ArrowRight on the group row opens it: its rows are shown on its page.
      grid.focusCell(0, 'country');
      await grid.whenIdle();
      press(grid, 'ArrowRight');
      await settle(grid, server);
      expect(grid.rowCount).to.equal(5 + groups[5].count);
      expect(grid.getPage()?.page).to.equal(2);
      // What the page holds changed, so there is one more event; the page is the same.
      expect(turns.map((turn) => turn[0])).to.deep.equal([2, 2]);
      // Equal products under the group are merged; the cell starts under the group row.
      const span = grid.getCellSpan(1, 'product');
      expect(span?.rowIndex).to.equal(1);
      expect(span?.rowSpan).to.be.above(1);
      expect(span?.rowSpan).to.be.at.most(groups[5].count);
    });
  });

  describe('merged cells with pinned columns, ranges and the fill handle', () => {
    it('a merged cell is cut where the pinned column is, and a range over it is drawn over both', async () => {
      const grid = await mount(
        { columns: merged, data: entries(60), rowId: 'id' },
        { width: 420, height: 400 },
      );
      viewport(grid).scrollLeft = 60;
      await laidOut(grid);
      // Half of the merged cell is under the pinned column: what is hit there is the pinned cell.
      const pinned = cellBox(grid, 2, 'id');
      const country = cellBox(grid, 2, 'country');
      expect(country.left).to.be.below(pinned.right - 20);
      expect(hit(grid, pinned.right - 8, pinned.top + 10).text).to.equal('3');
      expect(hit(grid, pinned.left + 8, pinned.top + 10).text).to.equal('3');
      expect(hit(grid, pinned.right + 8, pinned.top + 10).text).to.equal('Chile');
      // A range that touches the merged cells holds them whole.
      grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'id', endColumn: 'city' }];
      await grid.whenIdle();
      expect(grid.ranges).to.deep.equal([
        { startRow: 0, endRow: 5, startColumn: 'id', endColumn: 'city' },
      ]);
      expect(grid.getCellElement(0, 'country')?.getAttribute('aria-selected')).to.equal('true');
      expect(grid.getCellElement(4, 'id')?.getAttribute('aria-selected')).to.equal('true');
      expect(grid.getCellElement(6, 'id')?.getAttribute('aria-selected')).to.not.equal('true');
    });

    it('the fill handle is on top of a merged cell, and a double click fills down beside it', async () => {
      const data = entries(30);
      const grid = await mount(
        {
          columns: merged.map((column) =>
            column.id === 'country' ? { ...column, editable: true } : column,
          ),
          data,
          rowId: 'id',
          editMode: 'apply',
          fillHandle: true,
        },
        { width: 760, height: 420 },
      );
      const fills: Array<{ trigger: string; target: { startRow: number; endRow: number } }> = [];
      grid.addEventListener('ae-grid-fill', (event) => fills.push((event as CustomEvent).detail));
      // A plain column beside merged ones: the names are filled, the merged cells stay.
      grid.focusCell(2, 'name');
      await grid.whenIdle();
      let handle = part(grid, '[part="fill-handle"]');
      expect(hit(grid, ...centre(handle)).part).to.equal('fill-handle');
      await mouseDouble(...centre(handle));
      await grid.whenIdle();
      expect(fills.length).to.equal(1);
      expect(fills[0].trigger).to.equal('double-click');
      expect(fills[0].target).to.deep.include({ startRow: 3, endRow: 29 });
      expect(data[29].name).to.equal('Person 3');
      expect(grid.getCellSpan(3, 'country')).to.deep.include({ rowIndex: 0, rowSpan: 6 });
      // On a merged cell the handle is at the corner of the whole cell.
      grid.ranges = [];
      grid.focusCell(0, 'country');
      await grid.whenIdle();
      handle = part(grid, '[part="fill-handle"]');
      const whole = cellBox(grid, 0, 'country');
      expect(whole.height).to.be.above(5 * 28);
      expect(Math.abs(centre(handle)[1] - whole.bottom)).to.be.at.most(6);
      expect(hit(grid, ...centre(handle)).part).to.equal('fill-handle');
      await mouseDouble(...centre(handle));
      await grid.whenIdle();
      expect(fills.length).to.equal(2);
      expect(fills[1].target).to.deep.include({ startRow: 6, endRow: 29 });
      // Every row holds the value now, so the column is one merged cell.
      expect(data.every((entry) => entry.country === 'Chile')).to.equal(true);
      expect(grid.getCellSpan(20, 'country')).to.deep.include({ rowIndex: 0, rowSpan: 30 });
    });
  });

  describe('merged cells and components of the page', () => {
    const names = { header: 'wave4-header', editor: 'wave4-editor' };
    before(() => {
      AeGridClass.registerHeader(names.header, {
        create(context: { element: HTMLElement; header: string }) {
          context.element.textContent = `${context.header} (merged)`;
        },
      } as never);
      AeGridClass.registerCellEditor(names.editor, {
        create(context: { element: HTMLElement; value: unknown; header: string }) {
          const input = document.createElement('input');
          input.setAttribute('aria-label', context.header);
          input.value = String(context.value ?? '');
          context.element.append(input);
          return input;
        },
        value: (_context: unknown, input: HTMLInputElement) => input.value,
      } as never);
    });
    after(() => {
      AeGridClass.registerHeader(names.header, null);
      AeGridClass.registerCellEditor(names.editor, null);
    });

    it('a header component and an editor component work on a merged column: the edit writes the row the cell shows', async () => {
      const data = entries(24);
      const grid = await mount(
        {
          columns: merged.map((column) =>
            column.id === 'country'
              ? {
                  ...column,
                  editable: true,
                  headerCell: { kind: 'custom', name: names.header },
                  editor: { kind: 'custom', name: names.editor },
                }
              : column,
          ),
          data,
          rowId: 'id',
          editMode: 'apply',
          allowCustomHeaders: true,
          allowCustomEditors: true,
        },
        { width: 760, height: 420 },
      );
      expect(root(grid).querySelector('[part~="header-custom"]')?.textContent).to.equal(
        'Country (merged)',
      );
      // A covered position leads to the cell that covers it; Enter opens the editor there.
      grid.focusCell(3, 'country');
      await grid.whenIdle();
      expect(grid.activeCell).to.deep.include({ rowIndex: 0, columnId: 'country' });
      press(grid, 'Enter');
      await grid.whenIdle();
      const cell = grid.getCellElement(0, 'country') as HTMLElement;
      const input = cell.querySelector('[part~="editor-custom"] input') as HTMLInputElement;
      expect(input.value).to.equal('Chile');
      expect(root(grid).activeElement === input).to.equal(true);
      input.value = 'Brazil';
      await keyPress('Enter');
      await grid.whenIdle();
      expect(data[0].country).to.equal('Brazil');
      expect(data[1].country).to.equal('Chile');
      // The first row is a cell of its own now, and the rest of the run is one cell.
      expect(grid.getCellSpan(0, 'country')).to.deep.include({ rowIndex: 0, rowSpan: 1 });
      expect(grid.getCellSpan(3, 'country')).to.deep.include({ rowIndex: 1, rowSpan: 5 });
      // A PDF and a workbook hold the merged cells under the plain header text.
      const merges = mergesOf(await sheetOf(await grid.exportXlsx()));
      expect(merges).to.include('B3:B7');
      const pdf = await readPdf(await grid.exportPdf());
      expect(pdfLines(pdf.pages[0])[0]).to.include('Country');
    });
  });

  describe('combined filter, filter components and the Filters tool panel', () => {
    const name = 'wave4-filter';
    const amounts = entries(10).map((entry) => entry.amount);
    before(() => {
      AeGridClass.registerFilter(name, {
        create(context: {
          element: HTMLElement;
          apply(model: unknown, filter: unknown): void;
          clear(): void;
        }) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Best three of the first ten';
          button.addEventListener('click', () =>
            context.apply(
              { best: 3 },
              {
                kind: 'combined',
                condition: { kind: 'number', op: 'top', value: 3 },
                set: { kind: 'set', values: amounts },
              },
            ),
          );
          context.element.append(button);
        },
      } as never);
    });
    after(() => {
      AeGridClass.registerFilter(name, null);
    });

    it('a filter component in the tool panel applies a combined filter: the largest among the rows the list keeps', async () => {
      const data = entries(60);
      const grid = await mount(
        {
          columns: plain.map((column) =>
            column.id === 'amount' ? { ...column, filterPanel: { kind: 'custom', name } } : column,
          ),
          data,
          rowId: 'id',
          allowCustomFilters: true,
          sideBar: { open: 'filters' },
        },
        { width: 1100, height: 500 },
      );
      const heads = [...root(grid).querySelectorAll<HTMLElement>('[part="side-section-head"]')];
      const head = heads.find((el) => (el.textContent ?? '').includes('Amount')) as HTMLElement;
      head.click();
      const body = root(grid).querySelector(
        '[part="side-section"] [part="filter-custom"]',
      ) as HTMLElement;
      (body.querySelector('button') as HTMLButtonElement).click();
      await grid.whenIdle();
      // 0, 37, …, 333 are the first ten amounts; their three largest are rows 8 to 10.
      expect(grid.getRowIds()).to.deep.equal([8, 9, 10]);
      expect(grid.filters.amount).to.deep.equal({
        kind: 'custom',
        name,
        model: { best: 3 },
        filter: {
          kind: 'combined',
          condition: { kind: 'number', op: 'top', value: 3 },
          set: { kind: 'set', values: amounts },
        },
      });
      // Without the component the same filter is the built-in one, with the same rows.
      grid.filters = { amount: (grid.filters.amount as { filter: never }).filter };
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal([8, 9, 10]);
      // The three largest of all rows are other rows.
      grid.filters = { amount: { kind: 'number', op: 'top', value: 3 } };
      await grid.whenIdle();
      const best = [...data].sort((a, b) => b.amount - a.amount).slice(0, 3);
      expect([...grid.getRowIds()].sort()).to.deep.equal(best.map((entry) => entry.id).sort());
      // The view of a paged grid with that filter: one page of three rows.
      grid.pagination = { pageSize: 10 };
      await grid.whenIdle();
      expect(grid.getPage()).to.deep.include({ page: 1, pageCount: 1, rowCount: 3 });
    });
  });

  describe('charts of groups and pivots', () => {
    const summed = plain.map((column) =>
      column.id === 'amount' ? { ...column, aggregate: 'sum' } : column,
    );

    it('a chart of grouped rows with a limit draws the groups that are kept', async () => {
      const data = entries(60);
      const grid = await mount(
        {
          columns: summed,
          data,
          rowId: 'id',
          group: [
            {
              column: 'country',
              limit: 2,
              orderBy: 'aggregate',
              orderColumn: 'amount',
              direction: 'desc',
            },
          ],
          charts: [{ id: 'g', category: 'country', series: ['amount'] }],
        },
        { width: 900, height: 600 },
      );
      const sums = COUNTRIES.map((country) => ({
        country,
        sum: data.filter((e) => e.country === country).reduce((total, e) => total + e.amount, 0),
      })).sort((a, b) => b.sum - a.sum);
      const chart = await grid.getChartData('g');
      expect(chart?.categories).to.deep.equal(sums.slice(0, 2).map((entry) => entry.country));
      expect(chart?.series[0].values).to.deep.equal(sums.slice(0, 2).map((entry) => entry.sum));
    });

    it('a pivot has no limit: the key is named in a warning, and the chart draws every group', async () => {
      const seen = warnings();
      let grid: AeGrid;
      try {
        grid = await mount(
          {
            columns: summed,
            data: entries(60),
            rowId: 'id',
            pivot: {
              rows: [{ column: 'country', limit: 2 }],
              columns: [{ column: 'units' }],
              values: [{ column: 'amount', aggregate: 'sum' }],
            },
            charts: [{ id: 'p', source: 'pivot' }],
          },
          { width: 900, height: 600 },
        );
      } finally {
        seen.stop();
      }
      expect(
        seen.list.filter((text) => text.includes('"limit" belongs to grid.group')).length,
      ).to.equal(1);
      const chart = await grid.getChartData('p');
      expect(chart?.categories).to.deep.equal(COUNTRIES);
      expect(grid.pivot?.rows).to.deep.equal([{ column: 'country' }]);
    });

    it('a group limit goes to a server that groups, which applies it; the grid shows what it is sent', async () => {
      const table = sales(300);
      const group = [
        { column: 'country', limit: 2, orderBy: 'count' as const, direction: 'desc' as const },
      ];
      const { grid, server } = await serverGrid(table, { group: true }, { group });
      expect(server.requests[server.requests.length - 1].group).to.deep.equal(group);
      // The fake server does not know limits: every group it sends is shown.
      expect(grid.rowCount).to.equal(groupsOf(table, ['country'], []).length);
    });

    it('a chart of a pivot from a server draws the groups and the columns the server sent', async () => {
      const table = sales(300);
      const pivot = {
        rows: [{ column: 'region' }],
        columns: [{ column: 'year' }],
        values: [{ column: 'qty', aggregate: 'sum' as const }],
      };
      const { grid, server } = await serverGrid(
        table,
        { pivot: true },
        { pivot, charts: [{ id: 'p', source: 'pivot' }], pagination: { pageSize: 3 } },
      );
      const expected = pivotOf(table, pivot);
      const groups = expected.groups([]);
      expect(groups.length).to.equal(4);
      // Pages of the top level: three row groups on the first page, and in the chart.
      const first = await grid.getChartData('p');
      expect(first?.categories).to.deep.equal(groups.slice(0, 3).map((group) => String(group.key)));
      expect(first?.series.length).to.equal(expected.columns.length);
      expected.columns.forEach((column, index) => {
        expect(first?.series[index].values).to.deep.equal(
          groups.slice(0, 3).map((group) => group.values[column.field]),
        );
      });
      grid.goToPage(2);
      await settle(grid, server);
      const second = await grid.getChartData('p');
      expect(second?.categories).to.deep.equal([String(groups[3].key)]);
    });
  });

  describe('rows sent between a paged grid and a grid with merged cells', () => {
    async function pair() {
      const stock = await mount(
        {
          columns: plain,
          data: entries(40),
          rowId: 'id',
          rowDrag: true,
          rowDrop: true,
          editMode: 'apply',
          pagination: { pageSize: 10, page: 2 },
        },
        { width: 700, height: 300 },
      );
      const order = await mount(
        {
          columns: merged,
          data: entries(12, 1000),
          rowId: 'id',
          rowDrag: true,
          rowDrop: true,
          editMode: 'apply',
        },
        { width: 700, height: 300 },
      );
      stock.setAttribute('aria-label', 'Stock');
      order.setAttribute('aria-label', 'Order');
      await stock.whenIdle();
      await order.whenIdle();
      return { stock, order };
    }
    const ids = (grid: AeGrid) => (grid.data as Entry[]).map((entry) => entry.id);

    async function send(from: AeGrid, rowIndex: number, to: AeGrid): Promise<void> {
      from.focusCell(rowIndex, 'name');
      await from.whenIdle();
      press(from, 'ArrowRight', { altKey: true });
      const menu = root(from).querySelector('[part~="row-send-menu"]') as HTMLElement;
      expect(menu.textContent).to.contain(to.getAttribute('aria-label') as string);
      await keyPress('Enter');
      await from.whenIdle();
      await to.whenIdle();
    }

    it('a row of the page goes to the grid with merged cells, which merges it where it belongs', async () => {
      const { stock, order } = await pair();
      // Row 12 of the view is on page 2: Peru, like the last rows of the other grid's data.
      expect((stock.data as Entry[])[12].country).to.equal('Peru');
      await send(stock, 12, order);
      expect(ids(order)).to.deep.equal([...entries(12, 1000).map((entry) => entry.id), 13]);
      expect(ids(stock)).to.not.include(13);
      // The page keeps its place and is filled up from the next one.
      expect(stock.getPage()).to.deep.include({ page: 2, rowCount: 39, firstRow: 10, lastRow: 19 });
      expect(cellText(stock, 12, 'name')).to.equal('Person 14');
      // In the other grid the row joins the merged cell above it only when the values are equal:
      // rows 6 to 11 there are Norway, the new row is Peru, so it is a cell of its own.
      expect(order.getCellSpan(11, 'country')).to.deep.include({ rowIndex: 6, rowSpan: 6 });
      expect(order.getCellSpan(12, 'country')).to.deep.include({ rowIndex: 12, rowSpan: 1 });
    });

    it('a row out of a merged cell goes to the paged grid; the cell it leaves shrinks', async () => {
      const { stock, order } = await pair();
      await send(order, 1, stock);
      expect(ids(order).length).to.equal(11);
      expect(order.getCellSpan(0, 'country')).to.deep.include({ rowIndex: 0, rowSpan: 5 });
      expect(ids(stock)).to.include(1002);
      expect(stock.getPage()).to.deep.include({ page: 2, pageCount: 5, rowCount: 41 });
      // It arrives after the last row of the page on display: the page is full, so that is the
      // first row of the next page.
      expect(stock.getRowIds()[20]).to.equal(1002);
      stock.goToPage(3);
      await stock.whenIdle();
      expect(cellText(stock, 20, 'name')).to.equal('Person 1002');
    });
  });

  describe('a sparkline in a grid whose rows can be sent', () => {
    it('Alt+ArrowRight walks the points on the sparkline cell and opens the send menu on other cells', async () => {
      const data = entries(8).map((entry, i) => ({ ...entry, trend: [i, i + 3, i + 1, i + 5] }));
      const from = await mount(
        {
          columns: [
            ...plain.slice(0, 4),
            { id: 'trend', header: 'Trend', width: 140, cell: { kind: 'sparkline' } },
          ],
          data,
          rowId: 'id',
          rowDrag: true,
        },
        { width: 760, height: 300 },
      );
      const to = await mount({ columns: plain, data: [], rowId: 'id', rowDrop: true });
      to.setAttribute('aria-label', 'Target');
      await to.whenIdle();
      from.focusCell(1, 'trend');
      await from.whenIdle();
      press(from, 'ArrowRight', { altKey: true });
      await from.whenIdle();
      expect(root(from).querySelector('[part~="row-send-menu"]') === null).to.equal(true);
      const tip = root(from).querySelector('[part="sparkline-tooltip"]') as HTMLElement;
      expect(tip.hidden).to.equal(false);
      expect(tip.textContent).to.contain('1 of 4');
      from.focusCell(1, 'name');
      await from.whenIdle();
      press(from, 'ArrowRight', { altKey: true });
      const menu = root(from).querySelector('[part~="row-send-menu"]') as HTMLElement;
      expect(menu.textContent).to.contain('Target');
      await keyPress('Escape');
    });
  });

  describe('overlay components with rows from a server', () => {
    const name = 'wave4-overlay';
    before(() => {
      const draw = (context: { element: HTMLElement; state: string; filtered: boolean }) => {
        context.element.textContent = `${context.state}${context.filtered ? ' (filtered)' : ''}`;
      };
      AeGridClass.registerOverlay(name, { create: draw, update: draw } as never);
    });
    after(() => {
      AeGridClass.registerOverlay(name, null);
    });

    it('rows on their way are loading rows; the components show for `loading` and for an empty answer', async () => {
      let hold = true;
      const { grid, server } = await serverGrid(
        sales(60),
        {},
        {
          allowCustomOverlays: true,
          overlays: {
            loading: { kind: 'custom', name },
            empty: { kind: 'custom', name },
          },
          pagination: { pageSize: 20 },
        },
        { holds: () => hold },
      );
      const overlay = () =>
        root(grid).querySelector('[part="overlay-custom"]')?.textContent ?? null;
      const loadingRows = () => root(grid).querySelectorAll('.loading-row').length;
      // The first page was asked for and is not there: that is drawn in the rows.
      expect(overlay()).to.equal(null);
      expect(loadingRows()).to.be.above(0);
      // `loading` is the page's own word for "not ready": the component shows.
      grid.loading = true;
      await grid.whenIdle();
      expect(overlay()).to.equal('loading');
      grid.loading = false;
      hold = false;
      server.release();
      await settle(grid, server);
      expect(overlay()).to.equal(null);
      expect(loadingRows()).to.equal(0);
      expect(grid.getPage()).to.deep.include({ page: 1, pageCount: 3, rowCount: 60 });
      // The server answers that no row passes the filter: the empty component, and it knows why.
      grid.filters = { product: { kind: 'set', values: ['nothing'] } };
      await settle(grid, server);
      expect(overlay()).to.equal('empty (filtered)');
      expect(grid.getPage()).to.deep.include({ page: 1, pageCount: 1, rowCount: 0 });
      grid.filters = {};
      await settle(grid, server);
      expect(overlay()).to.equal(null);
      expect(grid.rowCount).to.equal(20);
    });
  });

  describe('calculated columns', () => {
    const list = <T>(count: number, make: (i: number) => T): T[] =>
      Array.from({ length: count }, (_, i) => make(i));

    it('a column that is refused as too expensive shows its marker in a chart, a PDF, a workbook and a CSV file, and nothing hangs', async () => {
      // (A change of case counts four steps a character in text like this, and a row may
      // take 2,097,152.)
      const long = 'ж'.repeat(530_000);
      const grid = await mount(
        {
          columns: [
            { id: 'k', header: 'K', width: 80 },
            { id: 'n', header: 'N', type: 'number', width: 80 },
            { id: 't', header: 'T', width: 80 },
            { id: 'u', header: 'U', type: 'number', formula: 'LEN(UPPER([t]))', width: 100 },
            { id: 'ok', header: 'OK', type: 'number', formula: '[n] * 2', width: 100 },
          ],
          data: list(12, (i) => ({ k: `k${i % 3}`, n: i, t: i === 4 ? long : 'short' })),
          pagination: { pageSize: 5 },
          charts: [{ id: 'c', category: 'k', series: ['u', 'ok'] }],
        },
        { width: 900, height: 600 },
      );
      expect(grid.formulaIssues.map((issue) => `${issue.columnId}: ${issue.code}`)).to.deep.equal([
        'u: too-expensive',
      ]);
      expect(cellText(grid, 0, 'u')).to.equal('#ERROR');
      expect(cellText(grid, 0, 'ok')).to.equal('0');
      // The chart has nothing to draw for the refused column and draws the other one.
      const chart = await grid.getChartData('c');
      expect(chart?.categories).to.deep.equal(['k0', 'k1', 'k2']);
      expect(chart?.series.map((series) => series.id)).to.deep.equal(['u', 'ok']);
      expect(chart?.series[0].values).to.deep.equal([null, null, null]);
      expect(chart?.series[1].values).to.deep.equal([36, 44, 52]);
      // The files hold the marker as text, and the other column's numbers.
      const columns = ['k', 'u', 'ok'];
      const csv = await csvLines(await grid.exportCsv({ columns }));
      expect(csv.slice(0, 3)).to.deep.equal(['K,U,OK', 'k0,#ERROR,0', 'k1,#ERROR,2']);
      expect(csv.length).to.equal(13);
      const sheet = await sheetOf(await grid.exportXlsx({ columns }));
      expect(sheet.match(/<row r="2".*?<\/row>/)?.[0]).to.equal(
        '<row r="2"><c r="A2" t="inlineStr"><is><t>k0</t></is></c><c r="B2" t="inlineStr"><is><t>#ERROR</t></is></c><c r="C2"><v>0</v></c></row>',
      );
      const pdf = await readPdf(await grid.exportPdf({ columns, scope: 'page' }));
      expect(pdfLines(pdf.pages[0]).slice(0, 3)).to.deep.equal([
        ['K', 'U', 'OK'],
        ['k0', '#ERROR', '0'],
        ['k1', '#ERROR', '2'],
      ]);
    });

    it('pages are turned while calculated columns are still being filled in', async function () {
      this.timeout(60000);
      const ROWS = 60_000;
      const id = new Uint32Array(ROWS);
      const price = new Float64Array(ROWS);
      const qty = new Float64Array(ROWS);
      const name: string[] = [];
      for (let i = 0; i < ROWS; i++) {
        id[i] = i;
        price[i] = ((Math.imul(i + 1, 2654435761) >>> 0) % 100000) / 100;
        qty[i] = (Math.imul(i + 7, 40503) >>> 0) % 500;
        name.push(`Customer ${i}`);
      }
      const grid = await mount({}, { width: 1000, height: 400 });
      const turns: number[] = [];
      grid.addEventListener('ae-grid-page-change', (event) =>
        turns.push((event as CustomEvent<AeGridPageChangeEventDetail>).detail.page),
      );
      Object.assign(grid, {
        pagination: { pageSize: 50 },
        columns: [
          { id: 'id', type: 'number', width: 90 },
          { id: 'name', width: 140 },
          { id: 'price', type: 'number', width: 90 },
          { id: 'qty', type: 'number', width: 90 },
          { id: 'total', type: 'number', formula: '[price] * [qty]', width: 110 },
          {
            id: 'label',
            type: 'text',
            formula: 'CONCAT(UPPER([name]), " / ", IF([qty] > 250, "high", "low"))',
            width: 200,
          },
          // Enough work that the page is certainly ahead of it.
          ...list(8, (i) => ({
            id: `w${i}`,
            formula: list(12, () => 'LEN(TRIM(LOWER(UPPER([label]))))').join(' + '),
            width: 70,
          })),
        ],
        data: { columns: { id, name, price, qty }, rowCount: ROWS },
      });
      await grid.updateComplete;
      await frame();
      // The rows and the pages are there while the columns are computed.
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      expect(grid.getPage()).to.deep.include({ page: 1, pageCount: 1200, rowCount: ROWS });
      expect(cellText(grid, 0, 'name')).to.equal('Customer 0');
      expect(grid.goToPage(600)).to.equal(true);
      await frame();
      await frame();
      expect(grid.getPage()).to.deep.include({ page: 600, firstRow: 29950, lastRow: 29999 });
      expect(cellText(grid, 29950, 'name')).to.equal('Customer 29950');
      // The calculated cells of the page are filled in ahead of the whole column.
      for (let i = 0; i < 120 && !cellText(grid, 29950, 'label'); i++) await frame();
      expect(cellText(grid, 29950, 'label')).to.equal(
        `CUSTOMER 29950 / ${qty[29950] > 250 ? 'high' : 'low'}`,
      );
      await grid.whenIdle();
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
      expect(grid.getPage()).to.deep.include({ page: 600, pageCount: 1200 });
      expect(cellText(grid, 29950, 'label')).to.equal(
        `CUSTOMER 29950 / ${qty[29950] > 250 ? 'high' : 'low'}`,
      );
      expect(turns).to.deep.equal([1, 600]);
    });
  });

  describe('right to left with the side bar open', () => {
    it('pages, merged cells, the fill handle, a chart and a PDF are those of the same grid from left to right, mirrored', async () => {
      const data = entries(60);
      const grid = await mount({}, { width: 1200, height: 640 });
      grid.setAttribute('dir', 'rtl');
      Object.assign(grid, {
        columns: merged,
        data,
        rowId: 'id',
        editMode: 'apply',
        fillHandle: true,
        pagination: { pageSize: 10 },
        sideBar: { open: 'columns' },
        statusBar: true,
        charts: [{ id: 'c', category: 'country', series: ['amount'], placement: 'side' }],
      });
      await laidOut(grid);
      const all = boxOf(grid);
      const rowsBox = part(grid, '[part="viewport"]');
      // The side bar is at the inline end, which is the left; the chart is between it and the rows.
      const sideBar = part(grid, '[part="side-bar"]');
      const chart = part(grid, '[part="chart"]');
      expect(sideBar.left).to.be.at.least(all.left - 1);
      expect(sideBar.right).to.be.at.most(chart.left + 1);
      expect(chart.right).to.be.at.most(rowsBox.left + 1);
      // Pinned at the start is the right edge; the merged cell is to its left.
      const pinned = cellBox(grid, 0, 'id');
      const country = cellBox(grid, 0, 'country');
      expect(pinned.right).to.be.closeTo(rowsBox.right, 2);
      expect(country.right).to.be.at.most(pinned.left + 1);
      expect(country.height).to.be.above(5 * 28);
      // The pager reads from the right: "previous" is to the right of "next".
      const go = (name: string) => part(grid, `[part~="pager-button"][data-go="${name}"]`);
      expect(go('previous').left).to.be.at.least(go('next').right - 1);
      expect(go('first').left).to.be.at.least(go('previous').right - 1);
      // The fill handle is at the inline end of the cell: its left corner.
      grid.focusCell(2, 'name');
      await grid.whenIdle();
      const handle = part(grid, '[part="fill-handle"]');
      const nameBox = cellBox(grid, 2, 'name');
      expect(Math.abs(centre(handle)[0] - nameBox.left)).to.be.at.most(6);
      expect(hit(grid, ...centre(handle)).part).to.equal('fill-handle');
      await mouseDouble(...centre(handle));
      await grid.whenIdle();
      expect(data[59].name).to.equal('Person 3');
      // Alt+PageDown turns the page; the merged cells of the next page are whole on it.
      press(grid, 'PageDown', { altKey: true });
      await grid.whenIdle();
      expect(grid.getPage()?.page).to.equal(2);
      expect(grid.getCellSpan(11, 'country')).to.deep.include({ rowIndex: 10, rowSpan: 2 });
      expect(cellBox(grid, 10, 'country').right).to.be.at.most(cellBox(grid, 10, 'id').left + 1);
      // The numbers of the chart and the lines of the PDF do not depend on the direction.
      const sums = COUNTRIES.map((c) =>
        data.filter((entry) => entry.country === c).reduce((sum, e) => sum + e.amount, 0),
      );
      expect((await grid.getChartData('c'))?.series[0].values).to.deep.equal(sums);
      const pdf = await readPdf(await grid.exportPdf({ scope: 'page' }));
      const lines = pdfLines(pdf.pages[0]).filter((line) =>
        line.some((text) => /^\d+$/.test(text)),
      );
      expect(lines.length).to.equal(10);
    });

    it('the pages and groups of a server and a status item of the page', async () => {
      const item = 'wave4-rtl-status';
      AeGridClass.registerStatusItem(item, {
        create(context: { element: HTMLElement }) {
          context.element.textContent = 'Live';
        },
      } as never);
      try {
        const table = sales(400);
        const { grid, server } = await serverGrid(
          table,
          { group: true },
          {
            group: [{ column: 'country' }],
            pagination: { pageSize: 5 },
            sideBar: { open: 'filters' },
            statusBar: true,
            allowCustomStatusItems: true,
            statusItems: [{ kind: 'custom', name: item, align: 'start' }],
          },
          {},
          { width: 1100, height: 480 },
        );
        grid.setAttribute('dir', 'rtl');
        await laidOut(grid);
        const groups = groupsOf(table, ['country'], []);
        const pager = part(grid, '[part="pager"]');
        const status = part(grid, '[part="status-bar"]');
        const all = boxOf(grid);
        expect(status.bottom).to.be.at.most(pager.top + 1);
        expect(pager.width).to.be.at.least(all.width - 4);
        // An item at the start is at the right edge of the status bar.
        const live = part(grid, '[part~="status-custom"]');
        expect(live.right).to.be.at.least(status.right - 40);
        // ArrowLeft opens a group from right to left, and the page stays.
        grid.focusCell(0, 'country');
        await grid.whenIdle();
        press(grid, 'ArrowLeft');
        await settle(grid, server);
        expect(grid.rowCount).to.equal(5 + groups[0].count);
        expect(grid.getPage()).to.deep.include({ page: 1, pageCount: 3 });
        (root(grid).querySelector('[part~="pager-button"][data-go="next"]') as HTMLElement).click();
        await settle(grid, server);
        expect(grid.getPage()?.page).to.equal(2);
        expect(grid.getRow(0)).to.have.nested.property('group.key', groups[5].key);
      } finally {
        AeGridClass.registerStatusItem(item, null);
      }
    });
  });

  describe('right to left: components, a combined filter and rows sent', () => {
    const names = { header: 'wave4-rtl-header', filter: 'wave4-rtl-filter' };
    before(() => {
      AeGridClass.registerHeader(names.header, {
        create(context: { element: HTMLElement; header: string }) {
          context.element.textContent = `${context.header} *`;
        },
      } as never);
      AeGridClass.registerFilter(names.filter, {
        create(context: { element: HTMLElement; apply(model: unknown, filter: unknown): void }) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Small and listed';
          button.addEventListener('click', () =>
            context.apply(
              { small: true },
              {
                kind: 'combined',
                condition: { kind: 'number', op: 'lt', value: 100 },
                set: { kind: 'set', values: [0, 37, 74, 111, 148] },
              },
            ),
          );
          context.element.append(button);
        },
      } as never);
    });
    after(() => {
      AeGridClass.registerHeader(names.header, null);
      AeGridClass.registerFilter(names.filter, null);
    });

    it('a header component, a filter component in the tool panel and the send menu work mirrored', async () => {
      const grid = await mount({}, { width: 1100, height: 420 });
      grid.setAttribute('dir', 'rtl');
      grid.setAttribute('aria-label', 'Stock');
      Object.assign(grid, {
        columns: plain.map((column) =>
          column.id === 'amount'
            ? {
                ...column,
                headerCell: { kind: 'custom', name: names.header },
                filterPanel: { kind: 'custom', name: names.filter },
              }
            : column,
        ),
        data: entries(30),
        rowId: 'id',
        rowDrag: true,
        editMode: 'apply',
        allowCustomHeaders: true,
        allowCustomFilters: true,
        sideBar: { open: 'filters', position: 'start' },
      });
      const target = await mount({
        columns: plain,
        data: [],
        rowId: 'id',
        rowDrop: true,
        editMode: 'apply',
      });
      target.setAttribute('aria-label', 'Order');
      await laidOut(grid);
      // The side bar at the start is on the right; the header component is in its column.
      const sideBar = part(grid, '[part="side-bar"]');
      const rowsBox = part(grid, '[part="viewport"]');
      expect(sideBar.left).to.be.at.least(rowsBox.right - 1);
      const custom = root(grid).querySelector('[part~="header-custom"]') as HTMLElement;
      expect(custom.textContent).to.equal('Amount *');
      expect(boxOf(custom).right).to.be.at.most(cellBox(grid, 0, 'name').left + 1);
      // The filter component in the tool panel applies a combined filter.
      const heads = [...root(grid).querySelectorAll<HTMLElement>('[part="side-section-head"]')];
      (heads.find((el) => (el.textContent ?? '').includes('Amount')) as HTMLElement).click();
      const body = root(grid).querySelector(
        '[part="side-section"] [part="filter-custom"]',
      ) as HTMLElement;
      (body.querySelector('button') as HTMLButtonElement).click();
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal([1, 2, 3]);
      // Alt+ArrowRight opens the menu of places; Enter sends the row.
      grid.focusCell(1, 'name');
      await grid.whenIdle();
      press(grid, 'ArrowRight', { altKey: true });
      const menu = root(grid).querySelector('[part~="row-send-menu"]') as HTMLElement;
      expect(menu.textContent).to.contain('Order');
      await keyPress('Enter');
      await grid.whenIdle();
      await target.whenIdle();
      expect((target.data as Entry[]).map((entry) => entry.id)).to.deep.equal([2]);
    });
  });

  describe('what a scroll costs the style engine', () => {
    it('pinned and merged cells paint the background of their row in every state, without inheriting it', async () => {
      const grid = await mount(
        {
          columns: merged,
          data: entries(60),
          rowId: 'id',
          selectionMode: 'multiple',
          selectedRowIds: [2],
        },
        { width: 420, height: 400 },
      );
      grid.style.setProperty('--ae-grid-row-bg', 'rgb(250, 250, 250)');
      grid.style.setProperty('--ae-grid-row-alt-bg', 'rgb(240, 240, 240)');
      grid.style.setProperty('--ae-grid-row-selected-bg', 'rgb(200, 220, 250)');
      await grid.whenIdle();
      const bg = (el: Element | null | undefined) =>
        getComputedStyle(el as Element).backgroundColor;
      const rowOf = (index: number) => grid.getCellElement(index, 'id')?.parentElement;
      expect(bg(rowOf(0))).to.equal('rgb(250, 250, 250)');
      expect(bg(grid.getCellElement(0, 'id'))).to.equal('rgb(250, 250, 250)');
      expect(bg(grid.getCellElement(0, 'country'))).to.equal('rgb(250, 250, 250)');
      expect(bg(rowOf(1))).to.equal('rgb(200, 220, 250)');
      expect(bg(grid.getCellElement(1, 'id'))).to.equal('rgb(200, 220, 250)');
      expect(bg(rowOf(3))).to.equal('rgb(240, 240, 240)');
      expect(bg(grid.getCellElement(3, 'id'))).to.equal('rgb(240, 240, 240)');
      // The header's pinned cell has the header's background.
      const headerCell = root(grid).querySelector('[part~="header-cell"]') as HTMLElement;
      expect(bg(headerCell)).to.equal(bg(headerCell.parentElement));
      // No rule gives a direct child of a row an inherited background: such a child would be
      // styled again on every frame of a scroll.
      const offenders: string[] = [];
      const walk = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if (rule instanceof CSSStyleRule) {
            if (
              /^\.cell[.[]|\.spacer/.test(rule.selectorText) &&
              /inherit/.test(rule.style.background)
            ) {
              offenders.push(rule.selectorText);
            }
          } else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
        }
      };
      for (const sheet of root(grid).adoptedStyleSheets) walk(sheet.cssRules);
      expect(offenders).to.deep.equal([]);
    });

    it('the cells that cover what scrolls under them are opaque in every kind of row', async () => {
      const covering =
        '.cell.pinned, .cell.group-cell, .group-pin, .group-pin-fill, .group-lead, .group-row-number, .cell.remote-error-cell, .cell[data-span="rows"]';
      const transparent = (grid: AeGrid) =>
        [...root(grid).querySelectorAll(covering)]
          .filter((el) => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)')
          .map((el) => `${el.className} in ${el.parentElement?.className}`);
      const count = (grid: AeGrid, selector: string) =>
        root(grid).querySelectorAll(selector).length;
      const pinnedBoth = merged.map((column) =>
        column.id === 'units' ? { ...column, pin: 'right' } : column,
      );
      // Groups, the total row, row numbers, column groups, pinned at both edges.
      const grouped = await mount(
        {
          columns: pinnedBoth.map((column) =>
            column.id === 'amount' ? { ...column, aggregate: 'sum' } : column,
          ),
          data: entries(60),
          rowId: 'id',
          group: [{ column: 'country' }],
          grandTotal: true,
          rowNumbers: true,
          columnGroups: [{ id: 'g', header: 'Place', children: ['country', 'city'] }],
        },
        { width: 520, height: 420 },
      );
      grouped.expandAll();
      await grouped.whenIdle();
      expect(count(grouped, '.row.group-row .group-cell')).to.be.above(0);
      expect(count(grouped, '.cell[data-span="rows"]')).to.be.above(0);
      expect(transparent(grouped)).to.deep.equal([]);
      // The total row is the last one.
      viewport(grouped).scrollTop = viewport(grouped).scrollHeight;
      await laidOut(grouped);
      expect(count(grouped, '.row.total-row .group-cell')).to.be.above(0);
      expect(transparent(grouped)).to.deep.equal([]);
      // A pivot: its row groups are pinned.
      const pivoted = await mount(
        {
          columns: plain.map((column) =>
            column.id === 'amount' ? { ...column, aggregate: 'sum' } : column,
          ),
          data: entries(60),
          rowId: 'id',
          pivot: {
            rows: [{ column: 'country' }],
            columns: [{ column: 'units' }],
            values: [{ column: 'amount', aggregate: 'sum' }],
            grandTotal: true,
          },
        },
        { width: 520, height: 420 },
      );
      expect(count(pivoted, '.cell.pinned')).to.be.above(0);
      expect(transparent(pivoted)).to.deep.equal([]);
      // An open detail under a row with pinned and merged cells.
      const detailed = await mount(
        {
          columns: pinnedBoth,
          data: entries(30),
          rowId: 'id',
          detail: { template: 'keyValue', fields: ['name', 'city'] },
        },
        { width: 520, height: 420 },
      );
      detailed.setDetailExpanded(2, true);
      await detailed.whenIdle();
      expect(count(detailed, '.row.detail-open')).to.equal(1);
      expect(count(detailed, '.cell.pinned')).to.be.above(0);
      expect(transparent(detailed)).to.deep.equal([]);
      // A server whose answer failed: the row that says so.
      const { grid: failed } = await serverGrid(
        sales(60),
        {},
        {
          columns: [
            { id: 'id', width: 110, pin: 'left' },
            { id: 'product', width: 400 },
            { id: 'qty', width: 400 },
          ],
        },
        { fails: () => true },
        { width: 520, height: 300 },
      );
      expect(count(failed, '.cell.remote-error-cell')).to.be.above(0);
      expect(transparent(failed)).to.deep.equal([]);
    });

    it('a merged cell that starts above the window covers the rows it reaches over', async () => {
      const grid = await mount(
        { columns: merged, data: entries(6000), rowId: 'id' },
        { width: 700, height: 420 },
      );
      // Row 5001 is the first in view: the cell of rows 4998 to 5003 starts above the window.
      viewport(grid).scrollTop = 5001 * 32;
      await laidOut(grid);
      expect(grid.getCellElement(5003, 'name')?.textContent).to.equal('Person 5004');
      expect(grid.getCellSpan(5001, 'country')).to.deep.include({ rowIndex: 4998, rowSpan: 6 });
      const x = cellBox(grid, 5004, 'country').left + 20;
      expect(hit(grid, x, cellBox(grid, 5001, 'name').top + 10).text).to.equal('Norway');
      expect(hit(grid, x, cellBox(grid, 5003, 'name').top + 10).text).to.equal('Norway');
      expect(hit(grid, x, cellBox(grid, 5004, 'name').top + 10).text).to.equal('Peru');
      // Upper rows are above lower ones among the rows merged cells cross.
      const stack = rows(grid)
        .filter((row) => row.hasAttribute('data-span-row'))
        .map((row) => [Number(row.getAttribute('aria-rowindex')), Number(row.style.zIndex)])
        .sort((a, b) => a[0] - b[0]);
      expect(stack.length).to.be.above(10);
      expect(stack.every((entry, i) => i === 0 || entry[1] < stack[i - 1][1])).to.equal(true);
    });
  });

  describe('forced colours', () => {
    afterEach(async () => {
      await media({ forcedColors: 'none' });
    });

    it('the tooltip of a cell is drawn in the system colours, with a border', async () => {
      const grid = await mount(
        {
          columns: [
            { id: 'id', width: 60 },
            { id: 'name', width: 60, tooltip: true },
          ],
          data: [{ id: 1, name: 'A name that is far too long for its column' }],
          rowId: 'id',
        },
        { width: 400, height: 200 },
      );
      await media({ forcedColors: 'active' });
      const probe = document.createElement('div');
      probe.style.cssText = 'color: CanvasText; background: Canvas; border: 1px solid CanvasText';
      document.body.append(probe);
      try {
        const box = cellBox(grid, 0, 'name');
        await mouseMove(...centre(box));
        let tip: HTMLElement | null = null;
        for (let i = 0; i < 40 && !tip; i++) {
          await pause(50);
          tip = root(grid).querySelector('[part="tooltip"]');
        }
        const shown = getComputedStyle(tip as HTMLElement);
        const system = getComputedStyle(probe);
        expect((tip as HTMLElement).textContent).to.equal(
          'A name that is far too long for its column',
        );
        expect(shown.color).to.equal(system.color);
        expect(shown.backgroundColor).to.equal(system.backgroundColor);
        expect(shown.borderTopColor).to.equal(system.borderTopColor);
        expect(shown.borderTopStyle).to.equal('solid');
        expect(shown.color).to.not.equal(shown.backgroundColor);
      } finally {
        probe.remove();
        await mouseMove(1, 1);
      }
    });
  });
});
