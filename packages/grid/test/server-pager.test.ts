import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridPageChangeEventDetail,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { press, root, row, viewport } from './helpers';
import { announced, filtered, flatOf, groupsOf, sales, serverGrid, settle } from './server-fake';
import type { FakeServer, Row } from './server-fake';

const pager = (grid: AeGrid) => root(grid).querySelector('[part="pager"]') as HTMLElement | null;
const button = (grid: AeGrid, name: string) =>
  root(grid).querySelector(`[part="pager-button"][data-go="${name}"]`) as HTMLButtonElement;
const summary = (grid: AeGrid) =>
  root(grid).querySelector('[part="pager-status"]')?.textContent ?? '';

/** The ids of the rows on display. */
function ids(grid: AeGrid): unknown[] {
  const out: unknown[] = [];
  for (let i = 0; i < grid.rowCount; i++) out.push(grid.getRow(i)?.rowId);
  return out;
}

const page = (table: Row[], index: number, size: number) =>
  table.slice(index * size, (index + 1) * size).map((entry) => entry.id);

async function paged(
  count: number,
  pagination: unknown = { pageSize: 25 },
  props: Record<string, unknown> = {},
  options = {},
): Promise<{ grid: AeGrid; server: FakeServer; table: Row[] }> {
  const table = sales(count);
  // Pages are the grid's `pagination`; with `remote` the server sends them.
  const { grid, server } = await serverGrid(table, {}, { pagination, ...props }, options);
  return { grid, server, table };
}

describe('ae-grid server-side pagination', () => {
  it('asks for one page and shows only its rows, with a pager under them', async () => {
    const { grid, server, table } = await paged(240);
    expect(server.requests.length).to.equal(1);
    const request = server.requests[0];
    // The page of a request is counted from 1, like every page the grid names.
    expect([request.page, request.pageSize, request.startRow, request.endRow]).to.deep.equal([
      1, 25, 0, 25,
    ]);
    expect(grid.rowCount).to.equal(25);
    expect(ids(grid)).to.deep.equal(page(table, 0, 25));
    expect(grid.getPage()).to.deep.equal({
      page: 1,
      pageSize: 25,
      pageCount: 10,
      rowCount: 240,
      from: 1,
      to: 25,
      firstRow: 0,
      lastRow: 24,
    });
    expect(grid.pagination).to.deep.equal({
      pageSize: 25,
      page: 1,
      pageSizes: [25, 50, 100, 250],
      pager: true,
      keepGroups: true,
    });
    // Not a key of `remote`.
    expect('pagination' in (grid.remote as object)).to.equal(false);
    expect(summary(grid)).to.equal('1–25 of 240');
    expect(pager(grid)?.getAttribute('role')).to.equal('group');
    expect(pager(grid)?.getAttribute('aria-label')).to.equal('Pagination');
    // The pager takes its height from the rows: nothing is hidden behind it.
    const base = root(grid).querySelector('[part="base"]') as HTMLElement;
    const foot = (
      (pager(grid) as HTMLElement).parentElement as HTMLElement
    ).getBoundingClientRect();
    expect(Math.round(base.getBoundingClientRect().bottom)).to.equal(Math.round(foot.top));
    expect(Math.round(foot.bottom)).to.equal(Math.round(grid.getBoundingClientRect().bottom - 1));
    expect(Math.round(foot.height)).to.equal(40);
  });

  it('moves to another page from the property, and reports it', async () => {
    const { grid, server, table } = await paged(240);
    const events: AeGridPageChangeEventDetail[] = [];
    const reasons: string[] = [];
    grid.addEventListener('ae-grid-page-change', (event) => {
      events.push((event as CustomEvent<AeGridPageChangeEventDetail>).detail);
    });
    grid.addEventListener('ae-grid-view-change', (event) => {
      reasons.push((event as CustomEvent<AeGridViewChangeEventDetail>).detail.reason);
    });
    grid.scrollToRow(20);
    await settle(grid, server);
    grid.goToPage(4);
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    const request = server.requests[1];
    expect([request.page, request.pageSize, request.startRow, request.endRow]).to.deep.equal([
      4, 25, 75, 100,
    ]);
    expect(ids(grid)).to.deep.equal(page(table, 3, 25));
    expect(viewport(grid).scrollTop).to.equal(0);
    expect(events).to.deep.equal([
      {
        page: 4,
        pageSize: 25,
        pageCount: 10,
        rowCount: 240,
        from: 76,
        to: 100,
        firstRow: 0,
        lastRow: 24,
        source: 'api',
      },
    ]);
    expect(reasons).to.deep.equal(['pagination']);
    expect(announced()).to.equal('Page 4 of 10, rows 76 to 100 of 240');
    expect(summary(grid)).to.equal('76–100 of 240');
    expect(grid.getView().pagination).to.deep.equal({ page: 4 });
    // A page that was read is kept.
    grid.goToPage(1);
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table, 0, 25));
    expect('pagination' in grid.getView()).to.equal(false);
  });

  it('is driven by the buttons, the page field and the size select of the pager', async () => {
    const { grid, server, table } = await paged(240);
    const sources: string[] = [];
    grid.addEventListener('ae-grid-page-change', (event) => {
      sources.push((event as CustomEvent<AeGridPageChangeEventDetail>).detail.source);
    });
    expect(button(grid, 'first').getAttribute('aria-disabled')).to.equal('true');
    expect(button(grid, 'previous').getAttribute('aria-disabled')).to.equal('true');
    expect(button(grid, 'next').hasAttribute('aria-disabled')).to.equal(false);
    expect(button(grid, 'next').getAttribute('aria-label')).to.equal('Next page');
    button(grid, 'next').click();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table, 1, 25));
    button(grid, 'last').click();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(10);
    expect(ids(grid)).to.deep.equal(page(table, 9, 25));
    expect(grid.rowCount).to.equal(15);
    expect(summary(grid)).to.equal('226–240 of 240');
    expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
    expect(button(grid, 'last').getAttribute('aria-disabled')).to.equal('true');
    // A disabled button does nothing.
    button(grid, 'next').click();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(10);
    button(grid, 'previous').click();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(9);
    button(grid, 'first').click();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(1);
    // The page field takes a one-based number and clamps it.
    const field = root(grid).querySelector('[part="pager-page"]') as HTMLInputElement;
    expect(field.value).to.equal('1');
    field.focus();
    field.value = '7';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }),
    );
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(7);
    field.value = '999';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(10);
    field.value = 'seven';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(10);
    expect(field.value).to.equal('10');
    field.blur();
    // Another size: the page that holds the row that was first stays on display.
    const size = root(grid).querySelector('[part="pager-size"]') as HTMLSelectElement;
    expect([...size.options].map((option) => option.value)).to.deep.equal([
      '25',
      '50',
      '100',
      '250',
    ]);
    size.value = '100';
    size.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid, server);
    expect(grid.getPage()?.pageSize).to.equal(100);
    expect(grid.getPage()?.page).to.equal(3);
    expect(ids(grid)).to.deep.equal(page(table, 2, 100));
    const last = server.requests[server.requests.length - 1];
    expect([last.page, last.pageSize, last.startRow, last.endRow]).to.deep.equal([
      3, 100, 200, 240,
    ]);
    expect(sources.every((source) => source === 'user')).to.equal(true);
    expect(sources.length).to.equal(7);
    expect(grid.getView().pagination).to.deep.equal({ page: 3, pageSize: 100 });
  });

  it('comes after the rows in the tab order and passes axe', async () => {
    const { grid } = await paged(240);
    const base = root(grid).querySelector('[part="base"]') as HTMLElement;
    const strip = pager(grid) as HTMLElement;
    expect(base.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).to.not.equal(0);
    const cell = strip.closest('[role="gridcell"]') as HTMLElement;
    expect(cell.parentElement?.getAttribute('role')).to.equal('row');
    for (const control of strip.querySelectorAll('button, select, input')) {
      expect((control as HTMLElement).tabIndex).to.equal(0);
    }
    await expect(grid).to.be.accessible();
    // Keys pressed in the pager are not the grid's.
    grid.focusCell(2, 'id');
    await grid.whenIdle();
    button(grid, 'next').focus();
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(2);
  });

  it('starts at the first page under a new sort or filter and stays on refresh', async () => {
    const { grid, server, table } = await paged(240);
    grid.goToPage(5);
    await settle(grid, server);
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(1);
    const sort = [{ column: 'qty', direction: 'desc' as const }];
    expect(ids(grid)).to.deep.equal(page(flatOf(table, { sort }), 0, 25));
    grid.goToPage(3);
    await settle(grid, server);
    const before = server.requests.length;
    grid.refreshRows();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(3);
    expect(server.requests.length).to.equal(before + 1);
    expect(server.requests[before].startRow).to.equal(50);
    expect(ids(grid)).to.deep.equal(page(flatOf(table, { sort }), 2, 25));
    // A filter that leaves fewer pages.
    grid.filters = { product: { kind: 'set', values: ['Fig'] } };
    await settle(grid, server);
    const list = flatOf(
      filtered(table, { filters: { product: { kind: 'set', values: ['Fig'] } } }),
      {
        sort,
      },
    );
    expect(grid.getPage()?.page).to.equal(1);
    expect(grid.getPage()?.pageCount).to.equal(Math.ceil(list.length / 25));
    expect(ids(grid)).to.deep.equal(page(list, 0, 25));
  });

  it('shows the last page when a page beyond the end is asked for', async () => {
    const { grid, server, table } = await paged(90);
    grid.goToPage(501);
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(4);
    expect(ids(grid)).to.deep.equal(page(table, 3, 25));
    // The server's data shrank: the page follows.
    server.table = table.slice(0, 30);
    grid.refreshRows();
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table.slice(0, 30), 1, 25));
    expect(summary(grid)).to.equal('26–30 of 30');
  });

  it('pages a result whose length the server does not tell', async () => {
    const { grid, server, table } = await paged(60, { pageSize: 25 }, {}, { silentCount: true });
    expect(grid.getPage()?.pageCount).to.equal(null);
    expect(grid.getPage()?.rowCount).to.equal(null);
    expect(summary(grid)).to.equal('1–25');
    expect(button(grid, 'last').getAttribute('aria-disabled')).to.equal('true');
    button(grid, 'next').click();
    await settle(grid, server);
    expect(ids(grid)).to.deep.equal(page(table, 1, 25));
    expect(announced()).to.equal('Page 2');
    expect(button(grid, 'last').getAttribute('aria-disabled')).to.equal('true');
    expect(grid.goToPage('last')).to.equal(false);
    button(grid, 'next').click();
    await settle(grid, server);
    // A short page is the end: now the number of pages is known.
    expect(ids(grid)).to.deep.equal(page(table, 2, 25));
    expect(grid.getPage()?.pageCount).to.equal(3);
    expect(summary(grid)).to.equal('51–60 of 60');
    expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
  });

  it('round-trips the page and the page size through a view', async () => {
    const { grid, server, table } = await paged(300);
    const size = root(grid).querySelector('[part="pager-size"]') as HTMLSelectElement;
    size.value = '50';
    size.dispatchEvent(new Event('change', { bubbles: true }));
    grid.goToPage(3);
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    // The sort was set after the page: a new result starts at its first page.
    expect(grid.getPage()?.page).to.equal(1);
    grid.goToPage(3);
    await settle(grid, server);
    const view = grid.getView();
    expect(view.pagination).to.deep.equal({ page: 3, pageSize: 50 });
    const other = await serverGrid(table, {}, { pagination: { pageSize: 25 }, view });
    await settle(other.grid, other.server);
    expect(other.grid.getPage()?.page).to.equal(3);
    expect(other.grid.getPage()?.pageSize).to.equal(50);
    expect(ids(other.grid)).to.deep.equal(ids(grid));
    expect(ids(grid)).to.deep.equal(
      page(flatOf(table, { sort: [{ column: 'qty', direction: 'desc' }] }), 2, 50),
    );
    const last = other.server.requests[other.server.requests.length - 1];
    expect([last.page, last.pageSize, last.startRow]).to.deep.equal([3, 50, 100]);
  });

  it('keeps the selection by id from page to page', async () => {
    const { grid, server, table } = await paged(
      100,
      { pageSize: 25 },
      { selectionMode: 'multiple' },
    );
    grid.focusCell(3, 'id');
    await grid.whenIdle();
    press(grid, ' ');
    grid.goToPage(2);
    await settle(grid, server);
    // The active cell starts at the top of the new page.
    expect(grid.activeCell?.rowIndex).to.equal(0);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal([table[3].id, table[25].id]);
    grid.goToPage(1);
    await settle(grid, server);
    expect((row(grid, 3) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    expect((row(grid, 0) as HTMLElement).getAttribute('aria-selected')).to.equal('false');
  });

  it('pages the groups of a server that groups', async () => {
    const table = sales(400);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }], pagination: { pageSize: 5 } },
    );
    const groups = groupsOf(table, ['country'], []);
    expect(groups.length).to.equal(12);
    expect(grid.rowCount).to.equal(5);
    expect(grid.getPage()?.pageCount).to.equal(3);
    expect(summary(grid)).to.equal('1–5 of 12');
    grid.setRowExpanded(1, true);
    await settle(grid, server);
    // The rows of an open group are shown with it, on its page.
    expect(grid.rowCount).to.equal(5 + groups[1].count);
    grid.goToPage(3);
    await settle(grid, server);
    expect(grid.rowCount).to.equal(2);
    expect(grid.getRow(0)).to.have.nested.property('group.key', groups[10].key);
    expect(server.requests[server.requests.length - 1].groupKeys).to.deep.equal([]);
    expect(server.requests[server.requests.length - 1].startRow).to.equal(10);
  });

  it('takes its texts from the message table', async () => {
    const { grid } = await paged(
      100,
      { pageSize: 25 },
      {
        messages: {
          pagerRows: '{first}–{last} / {total}',
          pagerNext: 'Weiter',
          pagerLabel: 'Seiten',
        },
      },
    );
    expect(summary(grid)).to.equal('1–25 / 100');
    expect(button(grid, 'next').getAttribute('aria-label')).to.equal('Weiter');
    expect(pager(grid)?.getAttribute('aria-label')).to.equal('Seiten');
  });

  it('has no pager and no page while rows are not paged', async () => {
    const table = sales(50);
    const { grid, server } = await serverGrid(table, {}, {});
    const height = (grid: AeGrid) =>
      Math.round(
        (root(grid).querySelector('[part="base"]') as HTMLElement).getBoundingClientRect().height,
      );
    const full = height(grid);
    expect(pager(grid)).to.equal(null);
    expect(grid.getPage()).to.equal(null);
    expect(grid.pagination).to.equal(false);
    expect(grid.goToPage(4)).to.equal(false);
    await settle(grid, server);
    expect(grid.rowCount).to.equal(50);
    expect(server.requests[0].page).to.equal(undefined);
    // Turned on and off again: the rows are asked for again, in pages and then in blocks.
    grid.pagination = true;
    await settle(grid, server);
    expect(pager(grid)).to.not.equal(null);
    expect(grid.getPage()?.pageSize).to.equal(100);
    expect(height(grid)).to.equal(full - 40);
    expect(server.requests[server.requests.length - 1].page).to.equal(1);
    grid.pagination = false;
    await settle(grid, server);
    expect(pager(grid)).to.equal(null);
    expect(height(grid)).to.equal(full);
    expect(grid.rowCount).to.equal(50);
    expect(server.requests[server.requests.length - 1].page).to.equal(undefined);
  });

  it('is one setting for local rows and for a server: the same grid pages both', async () => {
    const table = sales(120);
    const { grid, server } = await serverGrid(table, {}, { pagination: { pageSize: 25, page: 2 } });
    // The page the setting names is where the server's pages start.
    expect(server.requests[0].page).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table, 1, 25));
    const strip = pager(grid);
    // Rows are local again: the same pager, over pages cut from the rows.
    grid.remote = null;
    grid.data = table;
    await grid.whenIdle();
    expect(pager(grid) === strip).to.equal(true);
    expect(grid.rowCount).to.equal(120);
    expect(grid.getPage()).to.deep.include({ page: 2, pageCount: 5, rowCount: 120, firstRow: 25 });
    expect(summary(grid)).to.equal('26–50 of 120');
  });

  it('warns about remote.pagination, which is not a setting, and about a size a server cannot page by', async () => {
    const said: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => void said.push(args.join(' '));
    try {
      const table = sales(60);
      const { grid, server } = await serverGrid(
        table,
        { pagination: { pageSize: 5 } },
        { pagination: { pageSize: 'auto' } },
      );
      expect(
        said.filter((text) => text.includes('remote.pagination is not a setting')).length,
      ).to.equal(1);
      expect(
        said.filter((text) => text.includes('"auto" does not work with server-side rows')).length,
      ).to.equal(1);
      // Pages of the default size, and no "Fit" in the size list.
      expect(grid.getPage()?.pageSize).to.equal(100);
      expect(server.requests[0].pageSize).to.equal(100);
      const size = root(grid).querySelector('[part="pager-size"]') as HTMLSelectElement;
      expect([...size.options].map((option) => option.value)).to.deep.equal([
        '25',
        '50',
        '100',
        '250',
      ]);
      said.length = 0;
      grid.pagination = { pageSize: 5000, pageSizes: [500, 5000] };
      await settle(grid, server);
      expect(
        said.filter((text) => text.includes('at most 1000 with server-side rows')).length,
      ).to.equal(1);
      expect(grid.getPage()?.pageSize).to.equal(1000);
      expect([...size.options].map((option) => option.value)).to.deep.equal(['500', '1000']);
    } finally {
      console.warn = warn;
    }
  });

  describe('values that are not pages', () => {
    it('ignores or clamps them', async () => {
      const { grid, server, table } = await paged(100);
      for (const value of [Number.NaN, 'two', null, undefined, {}, Number.POSITIVE_INFINITY]) {
        expect((grid as unknown as { goToPage(page: unknown): boolean }).goToPage(value)).to.equal(
          false,
        );
      }
      await settle(grid, server);
      expect(grid.getPage()?.page).to.equal(1);
      expect(grid.getPage()?.pageSize).to.equal(25);
      grid.goToPage(-7);
      await settle(grid, server);
      expect(grid.getPage()?.page).to.equal(1);
      grid.goToPage(1e30);
      await settle(grid, server);
      expect(grid.getPage()?.page).to.equal(4);
      grid.pagination = { pageSize: 1e9 };
      await settle(grid, server);
      expect(grid.getPage()?.pageSize).to.equal(1000);
      expect(grid.getPage()?.page).to.equal(1);
      expect(ids(grid).length).to.equal(100);
      // Not a size: the default one.
      grid.pagination = { pageSize: 0 };
      await settle(grid, server);
      expect(grid.getPage()?.pageSize).to.equal(100);
      grid.pagination = { pageSize: 1 };
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal([table[0].id]);
    });

    it('takes a hostile pagination setting and a hostile view', async () => {
      const { grid, server } = await paged(100, {
        pageSize: 'big',
        pageSizes: [0, -1, 'x', 1e9, 30, 30, 2.4],
      });
      expect(grid.pagination).to.deep.equal({
        pageSize: 100,
        page: 1,
        pageSizes: [30],
        pager: true,
        keepGroups: true,
      });
      grid.view = { pagination: { page: 'last', pageSize: [] } } as never;
      await settle(grid, server);
      expect(grid.getPage()?.page).to.equal(1);
      expect(grid.getPage()?.pageSize).to.equal(100);
      // Not a page and not a size: both are ignored.
      grid.view = { pagination: { page: 1e30, pageSize: -5 } } as never;
      await settle(grid, server);
      expect(grid.getPage()?.pageSize).to.equal(100);
      expect(grid.getPage()?.page).to.equal(1);
      // A size above what one answer holds is the largest one; a page past the end is the last.
      grid.view = { pagination: { page: 9e15, pageSize: 5000 } } as never;
      await settle(grid, server);
      expect(grid.getPage()?.pageSize).to.equal(1000);
      expect(grid.getPage()?.page).to.equal(1);
      grid.view = { pagination: { page: 77, pageSize: 1 } } as never;
      await settle(grid, server);
      expect(grid.getPage()?.pageSize).to.equal(1);
      expect(grid.getPage()?.page).to.equal(77);
      expect(grid.rowCount).to.equal(1);
      for (const hostile of ['x', 7, [], null, { page: {}, pageSize: Number.NaN }]) {
        grid.view = { pagination: hostile } as never;
        await settle(grid, server);
        expect(grid.getPage()?.page).to.equal(1);
      }
    });

    it('does not hang on a server that answers every page with too many rows and an absurd count', async () => {
      const table = sales(100);
      const { grid, server } = await serverGrid(
        table,
        {},
        { pagination: { pageSize: 10 } },
        { respond: () => ({ rows: table, rowCount: 1e30 }) },
      );
      expect(grid.rowCount).to.equal(10);
      expect(grid.getPage()?.rowCount).to.equal(4294967295);
      grid.goToPage(1e12);
      await settle(grid, server);
      expect(grid.getPage()?.page).to.equal(Math.ceil(4294967295 / 10));
      expect(grid.rowCount).to.equal(5);
      expect(server.requests.length).to.equal(2);
    });
  });
});
