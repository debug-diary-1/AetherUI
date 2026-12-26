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
  root(grid).querySelector(`.pager-${name}`) as HTMLButtonElement;
const summary = (grid: AeGrid) =>
  root(grid).querySelector('[part="pager-summary"]')?.textContent ?? '';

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
  const { grid, server } = await serverGrid(table, { pagination }, props, options);
  return { grid, server, table };
}

describe('ae-grid server-side pagination', () => {
  it('asks for one page and shows only its rows, with a pager under them', async () => {
    const { grid, server, table } = await paged(240);
    expect(server.requests.length).to.equal(1);
    const request = server.requests[0];
    expect([request.page, request.pageSize, request.startRow, request.endRow]).to.deep.equal([
      0, 25, 0, 25,
    ]);
    expect(grid.rowCount).to.equal(25);
    expect(ids(grid)).to.deep.equal(page(table, 0, 25));
    expect(grid.page).to.equal(0);
    expect(grid.pageSize).to.equal(25);
    expect(grid.pageInfo).to.deep.equal({
      page: 0,
      pageSize: 25,
      pageCount: 10,
      rowCount: 240,
      firstRow: 1,
      lastRow: 25,
      pageSizes: [25, 50, 100, 250],
    });
    expect(summary(grid)).to.equal('Rows 1 to 25 of 240');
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
    grid.page = 3;
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    const request = server.requests[1];
    expect([request.page, request.pageSize, request.startRow, request.endRow]).to.deep.equal([
      3, 25, 75, 100,
    ]);
    expect(ids(grid)).to.deep.equal(page(table, 3, 25));
    expect(viewport(grid).scrollTop).to.equal(0);
    expect(events).to.deep.equal([
      { page: 3, pageSize: 25, pageCount: 10, rowCount: 240, source: 'api' },
    ]);
    expect(reasons).to.deep.equal(['page']);
    expect(announced()).to.equal('Page 4 of 10');
    expect(summary(grid)).to.equal('Rows 76 to 100 of 240');
    expect(grid.getView().page).to.equal(3);
    // A page that was read is kept.
    grid.page = 0;
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table, 0, 25));
    expect('page' in grid.getView()).to.equal(false);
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
    expect(grid.page).to.equal(1);
    expect(ids(grid)).to.deep.equal(page(table, 1, 25));
    button(grid, 'last').click();
    await settle(grid, server);
    expect(grid.page).to.equal(9);
    expect(ids(grid)).to.deep.equal(page(table, 9, 25));
    expect(grid.rowCount).to.equal(15);
    expect(summary(grid)).to.equal('Rows 226 to 240 of 240');
    expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
    expect(button(grid, 'last').getAttribute('aria-disabled')).to.equal('true');
    // A disabled button does nothing.
    button(grid, 'next').click();
    await settle(grid, server);
    expect(grid.page).to.equal(9);
    button(grid, 'previous').click();
    await settle(grid, server);
    expect(grid.page).to.equal(8);
    button(grid, 'first').click();
    await settle(grid, server);
    expect(grid.page).to.equal(0);
    // The page field takes a one-based number and clamps it.
    const field = root(grid).querySelector('[part="pager-page"]') as HTMLInputElement;
    expect(field.value).to.equal('1');
    field.focus();
    field.value = '7';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }),
    );
    await settle(grid, server);
    expect(grid.page).to.equal(6);
    field.value = '999';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid, server);
    expect(grid.page).to.equal(9);
    field.value = 'seven';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(grid, server);
    expect(grid.page).to.equal(9);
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
    expect(grid.pageSize).to.equal(100);
    expect(grid.page).to.equal(2);
    expect(ids(grid)).to.deep.equal(page(table, 2, 100));
    const last = server.requests[server.requests.length - 1];
    expect([last.page, last.pageSize, last.startRow, last.endRow]).to.deep.equal([
      2, 100, 200, 240,
    ]);
    expect(sources.every((source) => source === 'user')).to.equal(true);
    expect(sources.length).to.equal(7);
    expect(grid.getView().pageSize).to.equal(100);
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
    grid.page = 4;
    await settle(grid, server);
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    expect(grid.page).to.equal(0);
    const sort = [{ column: 'qty', direction: 'desc' as const }];
    expect(ids(grid)).to.deep.equal(page(flatOf(table, { sort }), 0, 25));
    grid.page = 2;
    await settle(grid, server);
    const before = server.requests.length;
    grid.refreshRows();
    await settle(grid, server);
    expect(grid.page).to.equal(2);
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
    expect(grid.page).to.equal(0);
    expect(grid.pageInfo?.pageCount).to.equal(Math.ceil(list.length / 25));
    expect(ids(grid)).to.deep.equal(page(list, 0, 25));
  });

  it('shows the last page when a page beyond the end is asked for', async () => {
    const { grid, server, table } = await paged(90);
    grid.page = 500;
    await settle(grid, server);
    expect(grid.page).to.equal(3);
    expect(ids(grid)).to.deep.equal(page(table, 3, 25));
    // The server's data shrank: the page follows.
    server.table = table.slice(0, 30);
    grid.refreshRows();
    await settle(grid, server);
    expect(grid.page).to.equal(1);
    expect(ids(grid)).to.deep.equal(page(table.slice(0, 30), 1, 25));
    expect(summary(grid)).to.equal('Rows 26 to 30 of 30');
  });

  it('pages a result whose length the server does not tell', async () => {
    const { grid, server, table } = await paged(60, { pageSize: 25 }, {}, { silentCount: true });
    expect(grid.pageInfo?.pageCount).to.equal(null);
    expect(grid.pageInfo?.rowCount).to.equal(null);
    expect(summary(grid)).to.equal('Rows 1 to 25');
    expect(button(grid, 'last').getAttribute('aria-disabled')).to.equal('true');
    button(grid, 'next').click();
    await settle(grid, server);
    expect(ids(grid)).to.deep.equal(page(table, 1, 25));
    expect(announced()).to.equal('Page 2');
    button(grid, 'next').click();
    await settle(grid, server);
    // A short page is the end: now the number of pages is known.
    expect(ids(grid)).to.deep.equal(page(table, 2, 25));
    expect(grid.pageInfo?.pageCount).to.equal(3);
    expect(summary(grid)).to.equal('Rows 51 to 60 of 60');
    expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
  });

  it('round-trips the page and the page size through a view', async () => {
    const { grid, server, table } = await paged(300);
    grid.pageSize = 50;
    grid.page = 2;
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    // The sort was set after the page: a new result starts at its first page.
    expect(grid.page).to.equal(0);
    grid.page = 2;
    await settle(grid, server);
    const view = grid.getView();
    expect(view.page).to.equal(2);
    expect(view.pageSize).to.equal(50);
    const other = await serverGrid(table, { pagination: { pageSize: 25 } }, { view });
    await settle(other.grid, other.server);
    expect(other.grid.page).to.equal(2);
    expect(other.grid.pageSize).to.equal(50);
    expect(ids(other.grid)).to.deep.equal(ids(grid));
    expect(ids(grid)).to.deep.equal(
      page(flatOf(table, { sort: [{ column: 'qty', direction: 'desc' }] }), 2, 50),
    );
    const last = other.server.requests[other.server.requests.length - 1];
    expect([last.page, last.pageSize, last.startRow]).to.deep.equal([2, 50, 100]);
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
    grid.page = 1;
    await settle(grid, server);
    // The active cell starts at the top of the new page.
    expect(grid.activeCell?.rowIndex).to.equal(0);
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal([table[3].id, table[25].id]);
    grid.page = 0;
    await settle(grid, server);
    expect((row(grid, 3) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    expect((row(grid, 0) as HTMLElement).getAttribute('aria-selected')).to.equal('false');
  });

  it('pages the groups of a server that groups', async () => {
    const table = sales(400);
    const { grid, server } = await serverGrid(
      table,
      { group: true, pagination: { pageSize: 5 } },
      { group: [{ column: 'country' }] },
    );
    const groups = groupsOf(table, ['country'], []);
    expect(groups.length).to.equal(12);
    expect(grid.rowCount).to.equal(5);
    expect(grid.pageInfo?.pageCount).to.equal(3);
    expect(summary(grid)).to.equal('Rows 1 to 5 of 12');
    grid.setRowExpanded(1, true);
    await settle(grid, server);
    // The rows of an open group are shown with it, on its page.
    expect(grid.rowCount).to.equal(5 + groups[1].count);
    grid.page = 2;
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
          pagerSummary: '{from}–{to} / {total}',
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
    expect(grid.pageInfo).to.equal(null);
    expect(grid.page).to.equal(0);
    expect(grid.pageSize).to.equal(0);
    grid.page = 3;
    await settle(grid, server);
    expect(grid.rowCount).to.equal(50);
    expect(server.requests[0].page).to.equal(undefined);
    // Turned on and off again.
    grid.remote = { pagination: true, debounce: 0 };
    await settle(grid, server);
    expect(pager(grid)).to.not.equal(null);
    expect(grid.pageSize).to.equal(100);
    expect(height(grid)).to.equal(full - 40);
    expect(grid.remote?.pagination).to.deep.equal({ pageSize: 100, pageSizes: [25, 50, 100, 250] });
    grid.remote = { debounce: 0 };
    await settle(grid, server);
    expect(pager(grid)).to.equal(null);
    expect(height(grid)).to.equal(full);
  });

  describe('values that are not pages', () => {
    it('ignores or clamps them', async () => {
      const { grid, server, table } = await paged(100);
      for (const value of [Number.NaN, 'two', null, undefined, {}, Number.POSITIVE_INFINITY]) {
        (grid as unknown as { page: unknown }).page = value;
        (grid as unknown as { pageSize: unknown }).pageSize = value;
      }
      await settle(grid, server);
      expect(grid.page).to.equal(0);
      expect(grid.pageSize).to.equal(25);
      grid.page = -7;
      await settle(grid, server);
      expect(grid.page).to.equal(0);
      grid.page = 1e30;
      await settle(grid, server);
      expect(grid.page).to.equal(3);
      grid.pageSize = 1e9;
      await settle(grid, server);
      expect(grid.pageSize).to.equal(1000);
      expect(grid.page).to.equal(0);
      expect(ids(grid).length).to.equal(100);
      grid.pageSize = 0;
      await settle(grid, server);
      expect(grid.pageSize).to.equal(1);
      expect(ids(grid)).to.deep.equal([table[0].id]);
    });

    it('takes a hostile pagination setting and a hostile view', async () => {
      const { grid, server } = await paged(100, {
        pageSize: 'big',
        pageSizes: [0, -1, 'x', 1e9, 30, 30, 2.4],
      });
      expect(grid.remote?.pagination).to.deep.equal({ pageSize: 100, pageSizes: [1, 2, 30, 1000] });
      grid.view = { page: 'last', pageSize: [] } as never;
      await settle(grid, server);
      expect(grid.page).to.equal(0);
      expect(grid.pageSize).to.equal(100);
      grid.view = { page: 1e30, pageSize: -5 } as never;
      await settle(grid, server);
      expect(grid.pageSize).to.equal(1);
      expect(grid.page).to.equal(99);
      expect(grid.rowCount).to.equal(1);
    });

    it('does not hang on a server that answers every page with too many rows and an absurd count', async () => {
      const table = sales(100);
      const { grid, server } = await serverGrid(
        table,
        { pagination: { pageSize: 10 } },
        {},
        { respond: () => ({ rows: table, rowCount: 1e30 }) },
      );
      expect(grid.rowCount).to.equal(10);
      expect(grid.pageInfo?.rowCount).to.equal(4294967295);
      grid.page = 1e12;
      await settle(grid, server);
      expect(grid.page).to.equal(Math.ceil(4294967295 / 10) - 1);
      expect(grid.rowCount).to.equal(5);
      expect(server.requests.length).to.equal(2);
    });
  });
});
