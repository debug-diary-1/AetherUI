/**
 * Small faults reported against the first release of the grid, one `describe` each. Every case
 * crosses the public interface only.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridExportEventDetail,
  AeGridExportStartEventDetail,
  AeGridPdfExportOptions,
} from '../src/index';
import { readPdf } from './files';
import { mount, people, peopleColumns, press, root, viewport } from './helpers';
import { sales, serverGrid, settle } from './server-fake';

describe('ae-grid small fixes', function () {
  this.timeout(60_000);

  describe('"Filter by this value" on a yes/no column', () => {
    // What a yes/no column may hold, and what the grid reads it as.
    const HELD: Array<[unknown, 'yes' | 'no' | 'empty']> = [
      [true, 'yes'],
      [1, 'yes'],
      ['true', 'yes'],
      [false, 'no'],
      [0, 'no'],
      ['false', 'no'],
      [null, 'empty'],
      [undefined, 'empty'],
      ['', 'empty'],
      // Not a yes or a no: an empty cell to sorts, filters and groups.
      [2, 'empty'],
      ['yes', 'empty'],
    ];
    const records = () => HELD.map(([flag], id) => ({ id, flag }));
    const idsOf = (kind: 'yes' | 'no' | 'empty') =>
      HELD.map(([, reading], id) => (reading === kind ? id : -1)).filter((id) => id >= 0);

    async function filterBy(grid: AeGrid, rowIndex: number): Promise<void> {
      expect(grid.openContextMenu(rowIndex, 'flag')).to.equal(true);
      await grid.whenIdle();
      const item = [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.querySelector('.menu-label')?.textContent === 'Filter by this value',
      ) as HTMLElement;
      item.focus();
      press(grid, 'Enter');
      await grid.whenIdle();
    }
    const shownIds = (grid: AeGrid) =>
      Array.from({ length: grid.filteredRowCount }, (_, i) => grid.getRow(i)?.rowId);

    for (const shape of ['row objects', 'columns'] as const) {
      for (const [flag, reading] of HELD) {
        // A column of an array holds every value; `undefined` is a hole there too.
        const name = typeof flag === 'string' ? `'${flag}'` : String(flag);
        it(`keeps the rows that show the same as a cell holding ${name} (${shape})`, async () => {
          const data =
            shape === 'row objects'
              ? records()
              : {
                  rowCount: HELD.length,
                  columns: { id: HELD.map((_, id) => id), flag: HELD.map(([held]) => held) },
                };
          const grid = await mount({
            columns: [
              { id: 'id', type: 'number' },
              { id: 'flag', type: 'boolean' },
            ],
            data,
            rowId: 'id',
          });
          const id = HELD.findIndex(([held]) => Object.is(held, flag));
          await filterBy(grid, id);
          expect(grid.filters).to.deep.equal({
            flag: {
              kind: 'set',
              values: [reading === 'yes' ? true : reading === 'no' ? false : null],
            },
          });
          // The row the menu was opened on stays, with every row that reads the same.
          expect(shownIds(grid)).to.deep.equal(idsOf(reading));
          expect(shownIds(grid)).to.include(id);
        });
      }
    }

    it('keeps the rows of a column of bytes that hold 1', async () => {
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'flag', type: 'boolean' },
        ],
        data: {
          rowCount: 6,
          columns: {
            id: Int32Array.from([0, 1, 2, 3, 4, 5]),
            flag: Uint8Array.from([1, 0, 1, 1, 0, 0]),
          },
        },
        rowId: 'id',
      });
      await filterBy(grid, 0);
      expect(shownIds(grid)).to.deep.equal([0, 2, 3]);
      grid.filters = {};
      await grid.whenIdle();
      await filterBy(grid, 1);
      expect(shownIds(grid)).to.deep.equal([1, 4, 5]);
    });
  });

  describe('the page count a PDF export announces before it starts', () => {
    const columns = [
      { id: 'id', type: 'number' as const, width: 90 },
      { id: 'name', width: 160 },
      { id: 'amount', type: 'number' as const, width: 120 },
      { id: 'note', width: 220 },
    ];
    const records = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: i,
        name: `name ${i % 7}`,
        amount: i * 3,
        note: `a note that is long enough to need a second line when lines wrap, row ${i}`,
      }));

    /** Export, and return what was announced before and reported after. */
    async function exported(
      grid: AeGrid,
      options: AeGridPdfExportOptions,
    ): Promise<{ start: AeGridExportStartEventDetail; done: AeGridExportEventDetail; blob: Blob }> {
      let start: AeGridExportStartEventDetail | undefined;
      let done: AeGridExportEventDetail | undefined;
      const onStart = (event: Event) => {
        start = (event as CustomEvent<AeGridExportStartEventDetail>).detail;
      };
      const onDone = (event: Event) => {
        done = (event as CustomEvent<AeGridExportEventDetail>).detail;
      };
      grid.addEventListener('ae-grid-export-start', onStart);
      grid.addEventListener('ae-grid-export', onDone);
      const blob = await grid.exportPdf(options);
      grid.removeEventListener('ae-grid-export-start', onStart);
      grid.removeEventListener('ae-grid-export', onDone);
      return {
        start: start as AeGridExportStartEventDetail,
        done: done as AeGridExportEventDetail,
        blob,
      };
    }

    // A small sheet, so that a sweep of row counts crosses many page ends: every count from
    // one row to several pages, each end of a page with the count before and after it.
    const SHEET = { width: 420, height: 260 };
    const SHAPES: Array<[string, AeGridPdfExportOptions, object]> = [
      ['a title, page numbers and repeated headers', { title: 'Orders' }, {}],
      ['no title', {}, {}],
      ['a title and headers on the first page only', { title: 'Orders', repeatHeaders: false }, {}],
      ['no page numbers', { title: 'Orders', pageNumbers: false }, {}],
      ['no headers at all', { title: 'Orders', headers: false }, {}],
      ['a larger font', { title: 'Orders', fontSize: 13 }, {}],
      ['a margin that is no whole number', { title: 'Orders', margin: 21.37, fontSize: 7.3 }, {}],
      ['columns split over two sheets', { title: 'Orders', fit: 'split' }, {}],
      [
        'two lines of headers',
        { title: 'Orders', groupHeaders: true },
        { columnGroups: [{ id: 'both', header: 'Both', children: ['name', 'amount'] }] },
      ],
    ];

    for (const [name, options, props] of SHAPES) {
      it(`is the number of pages the file has: ${name}`, async () => {
        const grid = await mount({ columns, data: records(90), rowId: 'id', ...props });
        const wrong: string[] = [];
        let most = 0;
        for (let count = 1; count <= 90; count++) {
          grid.rowFilter = { ids: Array.from({ length: count }, (_, i) => i), mode: 'include' };
          await grid.whenIdle();
          const { start, done } = await exported(grid, { pageSize: SHEET, ...options });
          expect(start.rowCount).to.equal(count);
          if (start.pageCount !== done.pageCount || start.pageCountExact !== true) {
            wrong.push(`${count} rows: announced ${start.pageCount}, written ${done.pageCount}`);
          }
          most = Math.max(most, done.pageCount as number);
        }
        expect(wrong).to.deep.equal([]);
        // The sweep did cross page ends.
        expect(most).to.be.greaterThan(4);
      });
    }

    it('is the number of pages a reader finds in the file', async () => {
      const grid = await mount({ columns, data: records(70), rowId: 'id' });
      const { start, done, blob } = await exported(grid, { pageSize: SHEET, title: 'Orders' });
      const pdf = await readPdf(blob);
      expect(start.pageCount).to.equal(pdf.pages.length);
      expect(done.pageCount).to.equal(pdf.pages.length);
      // The first page has the title above its rows, and so one row fewer than the next ones.
      expect(pdf.pages.length).to.be.greaterThan(3);
    });

    it('says beforehand that the page limit cuts the file exactly when it does', async () => {
      const grid = await mount({ columns, data: records(90), rowId: 'id' });
      const wrong: string[] = [];
      const cut: boolean[] = [];
      for (let count = 20; count <= 60; count++) {
        grid.rowFilter = { ids: Array.from({ length: count }, (_, i) => i), mode: 'include' };
        await grid.whenIdle();
        const { start, done } = await exported(grid, {
          pageSize: SHEET,
          title: 'Orders',
          maxPages: 3,
        });
        cut.push(done.truncated);
        if (start.truncated !== done.truncated) {
          wrong.push(`${count} rows: announced ${start.truncated}, was ${done.truncated}`);
        }
      }
      expect(wrong).to.deep.equal([]);
      // Both sides of the limit were in the sweep.
      expect(cut[0]).to.equal(false);
      expect(cut[cut.length - 1]).to.equal(true);
    });

    it('is called an estimate where rows can take more than a line or a page of their own', async () => {
      const grid = await mount({
        columns,
        data: records(60),
        rowId: 'id',
        cellSelection: 'range',
      });
      const plain = await exported(grid, { pageSize: SHEET });
      expect(plain.start.pageCountExact).to.equal(true);
      // Lines that wrap: more pages than rows of one line take.
      const wrapped = await exported(grid, { pageSize: SHEET, wrap: true });
      expect(wrapped.start.pageCountExact).to.equal(false);
      expect(wrapped.start.pageCount).to.equal(plain.done.pageCount);
      expect(wrapped.done.pageCount as number).to.be.greaterThan(wrapped.start.pageCount as number);
      // Two ranges: each is a table that starts a page.
      grid.ranges = [
        { startRow: 0, endRow: 2, startColumn: 'id', endColumn: 'name' },
        { startRow: 10, endRow: 12, startColumn: 'id', endColumn: 'name' },
      ] as never;
      await grid.whenIdle();
      const ranges = await exported(grid, { pageSize: SHEET, scope: 'range' });
      expect(ranges.start.pageCountExact).to.equal(false);
      expect(ranges.done.pageCount).to.equal(2);
      // A page break before every group: seven groups of three rows are seven pages.
      grid.ranges = [];
      grid.data = records(21);
      grid.group = [{ column: 'name' }];
      await grid.whenIdle();
      grid.expandAll();
      await grid.whenIdle();
      const groups = await exported(grid, {
        pageSize: SHEET,
        groupRows: true,
        groupPageBreaks: true,
      });
      expect(groups.start.pageCountExact).to.equal(false);
      expect(groups.done.pageCount).to.equal(7);
      expect(groups.start.pageCount as number).to.be.lessThan(7);
      // Group rows without page breaks are rows of one line like the others.
      const outlined = await exported(grid, { pageSize: SHEET, groupRows: true });
      expect(outlined.start.pageCountExact).to.equal(true);
      expect(outlined.start.pageCount).to.equal(outlined.done.pageCount);
    });

    it('has no page count for a CSV or an XLSX file', async () => {
      const grid = await mount({ columns, data: records(10), rowId: 'id' });
      const starts: AeGridExportStartEventDetail[] = [];
      grid.addEventListener('ae-grid-export-start', (event) => {
        starts.push((event as CustomEvent<AeGridExportStartEventDetail>).detail);
      });
      await grid.exportCsv();
      await grid.exportXlsx();
      expect(starts.map((detail) => Object.keys(detail).sort().join())).to.deep.equal([
        'columnCount,format,rowCount,truncated',
        'columnCount,format,rowCount,truncated',
      ]);
    });
  });

  describe('counts in what the grid announces and labels', () => {
    const live = () =>
      (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const REGIONS = ['North', 'South', 'East', 'West'];
    const records = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: i,
        region: REGIONS[i % 4],
        group: `g${i % 1500}`,
        units: 1 + (i % 7),
      }));
    const columns = [
      { id: 'region', header: 'Region' },
      { id: 'group' },
      { id: 'units', type: 'number' as const },
    ];
    // How each locale writes the numbers of these tests.
    const LOCALES: Array<[string, (value: number) => string]> = [
      ['en-US', (value) => value.toLocaleString('en-US')],
      ['de-DE', (value) => value.toLocaleString('de-DE')],
    ];

    for (const [locale, written] of LOCALES) {
      it(`says the rows a filter leaves as the locale writes numbers (${locale})`, async () => {
        const grid = await mount({ columns, data: records(6000), rowId: 'id', locale });
        grid.filters = { region: { kind: 'set', values: ['North'] } };
        await grid.whenIdle();
        expect(written(1500)).to.not.equal('1500');
        expect(live()).to.equal(`${written(1500)} of ${written(6000)} rows shown`);
      });

      it(`says the rows a chart's filter leaves the same way (${locale})`, async () => {
        const grid = await mount(
          {
            columns,
            data: records(6000),
            rowId: 'id',
            locale,
            charts: [
              {
                id: 'r',
                type: 'column',
                category: 'region',
                series: ['units'],
                filterByCategory: true,
              },
            ],
          },
          { width: 1000, height: 700 },
        );
        for (let turn = 0; turn < 3; turn++) {
          await grid.whenIdle();
          await frame();
        }
        const data = await grid.getChartData('r');
        const category = (data as { categories: string[] }).categories.indexOf('South');
        const mark = root(grid).querySelector(
          `.chart[data-chart-id="r"] .chart-mark[data-series="units"][data-category="${category}"]`,
        ) as SVGGraphicsElement;
        const box = mark.getBoundingClientRect();
        mark.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            composed: true,
            cancelable: true,
            clientX: box.left + box.width / 2,
            clientY: box.top + box.height / 2,
          }),
        );
        for (let turn = 0; turn < 3; turn++) {
          await grid.whenIdle();
          await frame();
        }
        expect(grid.filteredRowCount).to.equal(1500);
        expect(live()).to.equal(
          `Grid filtered to Region: South. ${written(1500)} of ${written(6000)} rows shown`,
        );
      });

      it(`says the size of a pivot the same way (${locale})`, async () => {
        const grid = await mount({ columns, data: records(6000), rowId: 'id', locale });
        grid.pivot = {
          rows: [{ column: 'group' }],
          columns: [{ column: 'region' }],
          values: [{ column: 'units', aggregate: 'sum' }],
        };
        await grid.whenIdle();
        expect(live()).to.equal(`Pivot: ${written(1500)} rows, 4 value columns`);
      });

      it(`names a row by its place the same way, on its drag handle (${locale})`, async () => {
        const grid = await mount({
          columns,
          data: records(1200),
          rowId: 'id',
          locale,
          rowDrag: true,
        });
        grid.scrollToRow(1100);
        await grid.whenIdle();
        const handle = (grid.getCellElement(1100, 'region') as HTMLElement)
          .closest('[role="row"]')
          ?.querySelector('[part~="row-drag-handle"]') as HTMLElement;
        const cell = handle.closest('[role="gridcell"]') as HTMLElement;
        const label = handle.getAttribute('aria-label') ?? cell.getAttribute('aria-label');
        expect(label).to.equal(`Move row ${written(1101)}`);
      });

      it(`says which rows a server could not load the same way (${locale})`, async () => {
        const { grid, server } = await serverGrid(
          sales(3000),
          { rowCount: 3000, blockSize: 100 },
          { locale },
          { fails: (request) => request.startRow >= 2000 },
        );
        grid.scrollToRow(2050);
        await settle(grid, server);
        expect(live()).to.equal(`Rows ${written(2001)} to ${written(2100)} could not be loaded`);
      });

      it(`says the longest text an editor takes the same way (${locale})`, async () => {
        const grid = await mount({
          columns: [{ id: 'region', editable: true, editor: { kind: 'text', maxLength: 1200 } }],
          data: records(4),
          rowId: 'id',
          locale,
          editMode: 'apply',
        });
        expect(grid.startEditing(0, 'region')).to.equal(true);
        await grid.whenIdle();
        const input = root(grid).querySelector(
          '[part="editor"] [part="editor-input"]',
        ) as HTMLInputElement;
        // (Set, not typed: the field itself takes no more than its `maxlength`.)
        input.removeAttribute('maxlength');
        input.value = 'x'.repeat(1201);
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        press(grid, 'Enter');
        await grid.whenIdle();
        const message = root(grid).querySelector('[part="editor-message"]') as HTMLElement;
        expect(message.textContent).to.equal(`Must be at most ${written(1200)} characters`);
      });
    }

    it('still picks the plural form by the number, not by its text', async () => {
      const grid = await mount({ columns, data: records(40), rowId: 'id', locale: 'en-US' });
      grid.addEventListener('ae-grid-column-visibility', () => {});
      grid.setColumnVisible('units', false);
      await grid.whenIdle();
      grid.messages = {
        formulaIssuesFound: '{count} many',
        'formulaIssuesFound#one': '{count} one',
      };
      grid.columns = [...columns, { id: 'bad', formula: '[nothing] +' }];
      await grid.whenIdle();
      expect(live()).to.equal('1 one');
    });
  });

  describe('the page size that fits, after the height of the grid changed', () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const summed = peopleColumns.map((col) =>
      col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
    );
    const groups = [{ id: 'g', header: 'G', children: ['name', 'amount'] }];
    const pinned = { top: ['p1'], bottom: ['p2', 'p3'] };
    const LAYOUTS: Array<[string, Record<string, unknown>]> = [
      ['plain', {}],
      ['header groups', { columnGroups: groups }],
      ['a filter row', { filterRow: true }],
      ['a status bar', { statusBar: true }],
      ['pinned rows', { pinnedRows: pinned }],
      ['a total row', { columns: summed, grandTotal: true }],
      [
        'all of them',
        {
          columns: summed,
          grandTotal: true,
          columnGroups: groups,
          filterRow: true,
          statusBar: true,
          pinnedRows: pinned,
        },
      ],
    ];
    // Growing by less than a row, shrinking by other steps, heights that are no whole number,
    // and jumps of many rows both ways.
    const HEIGHTS: number[] = [];
    for (let height = 380; height <= 720; height += 7) HEIGHTS.push(height);
    for (let height = 716; height >= 380; height -= 5) HEIGHTS.push(height);
    for (let height = 390.5; height <= 560; height += 13.3) HEIGHTS.push(height);
    HEIGHTS.push(700, 380, 431, 432, 431, 720, 400);

    /** The page rows on display: rows of the body that are not in a band. */
    const pageRows = (grid: AeGrid) =>
      [...root(grid).querySelectorAll<HTMLElement>('[part~="body"] > [role="row"]')].filter(
        (row) => !row.matches('[part~="total-row"]'),
      );

    /** What is wrong at this height: nothing when the page holds exactly the rows that fit. */
    function wrongAt(grid: AeGrid, height: number): string | null {
      const view = viewport(grid);
      const rows = pageRows(grid);
      const size = (grid.getPage() as { pageSize: number }).pageSize;
      if (rows.length === 0) return `${height}: no rows`;
      const first = Math.min(...rows.map((row) => row.getBoundingClientRect().top));
      const rowHeight = rows[0].getBoundingClientRect().height;
      // Where the rows end, from the page's geometry: above the bands under them, and those
      // above a horizontal scrollbar, the status bar and the pager.
      const box = view.getBoundingClientRect();
      const under = root(grid).querySelector('.bands-bottom') as HTMLElement;
      const limit = box.top + view.clientTop + view.clientHeight - under.offsetHeight;
      const fit = Math.floor((limit - first + 0.5) / rowHeight);
      const scroll = view.scrollHeight - view.clientHeight;
      return size === fit && rows.length === size && scroll === 0
        ? null
        : `${height}: page of ${size}, ${rows.length} drawn, ${fit} fit, ${scroll} to scroll`;
    }

    it('holds the rows that fit once a height that changed with every frame has come to rest', async () => {
      const grid = await mount(
        {
          columns: peopleColumns,
          data: people(600),
          rowId: 'id',
          pagination: { pageSize: 'auto' },
          statusBar: true,
          filterRow: true,
        },
        { width: 800, height: 400 },
      );
      await grid.whenIdle();
      const wrong: string[] = [];
      for (const [from, to, step] of [
        [400, 700, 11],
        [700, 380, -9],
        [380, 615, 3.5],
      ]) {
        // As when a splitter is dragged: a new height with every frame, and no pause.
        for (let height = from; step > 0 ? height <= to : height >= to; height += step) {
          grid.style.height = `${height}px`;
          await frame();
        }
        await grid.whenIdle();
        const found = wrongAt(grid, to);
        if (found) wrong.push(found);
      }
      expect(wrong).to.deep.equal([]);
    });

    for (const bars of ['scrollbars over the rows', 'scrollbars that take room'] as const) {
      for (const [name, props] of LAYOUTS) {
        for (const wait of ['whenIdle()', 'a frame'] as const) {
          it(`holds exactly the rows that fit at every height, after ${wait}: ${name}, ${bars}`, async () => {
            const grid = await mount(
              {
                columns: peopleColumns,
                data: people(600),
                rowId: 'id',
                pagination: { pageSize: 'auto' },
                ...props,
              },
              { width: 800, height: 400 },
            );
            if (bars === 'scrollbars that take room') {
              // As on a desktop with classic scrollbars: a page that is too long for a moment
              // brings a scrollbar, which takes width, and the columns then need one too.
              const sheet = new CSSStyleSheet();
              sheet.replaceSync('.viewport::-webkit-scrollbar { width: 15px; height: 15px; }');
              root(grid).adoptedStyleSheets = [...root(grid).adoptedStyleSheets, sheet];
              const total = viewport(grid).clientWidth - 8;
              grid.columns = (
                (props.columns as typeof peopleColumns | undefined) ?? peopleColumns
              ).map((col) => ({ ...col, width: total / peopleColumns.length }));
            }
            await grid.whenIdle();
            await frame();
            await grid.whenIdle();
            const wrong: string[] = [];
            const sizes = new Set<number>();
            for (const height of HEIGHTS) {
              grid.style.height = `${height}px`;
              if (wait === 'a frame') await frame();
              await grid.whenIdle();
              const found = wrongAt(grid, height);
              if (found) wrong.push(found);
              sizes.add((grid.getPage() as { pageSize: number }).pageSize);
            }
            expect(wrong).to.deep.equal([]);
            // The sweep went through many page sizes.
            expect(sizes.size).to.be.greaterThan(6);
          });
        }
      }
    }
  });
});
