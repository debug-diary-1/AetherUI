import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridPageChangeEventDetail,
  AeGridPageInfo,
  AeGridRowsRequestEventDetail,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { focused, mount, people, peopleColumns, press, root, rows, viewport } from './helpers';
import type { Person } from './helpers';
import { keyPress } from './input';

const data = people(600);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits for what a resize observer or a server's answer brings, however busy the machine is. */
async function until(condition: () => boolean, timeout = 15000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for a condition');
    await wait(10);
  }
}
const pager = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="pager"]');
const button = (grid: AeGrid, go: string) =>
  root(grid).querySelector(`[part="pager-button"][data-go="${go}"]`) as HTMLButtonElement;
const status = (grid: AeGrid) =>
  (root(grid).querySelector('[part="pager-status"]') as HTMLElement).textContent;
const sizeList = (grid: AeGrid) =>
  root(grid).querySelector('[part="pager-size"]') as HTMLSelectElement;
const pageField = (grid: AeGrid) =>
  root(grid).querySelector('[part="pager-page"]') as HTMLInputElement;
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
const page = (grid: AeGrid) => grid.getPage() as AeGridPageInfo;

/** View indices of the rendered rows of the body, ascending. */
const rendered = (grid: AeGrid) =>
  rows(grid)
    .filter((el) => el.closest('[part="body"]'))
    .map((el) => Number(el.getAttribute('aria-rowindex')) - 2);

/** Ids of the rows of the page on display, read through the public interface. */
function pageIds(grid: AeGrid): unknown[] {
  const at = page(grid);
  const out: unknown[] = [];
  for (let i = at.firstRow; i <= at.lastRow && i >= 0; i++) {
    const info = grid.getRow(i);
    if (info && info.kind === undefined) out.push(info.rowId);
  }
  return out;
}

function events(grid: AeGrid) {
  const pages: AeGridPageChangeEventDetail[] = [];
  const views: AeGridViewChangeEventDetail[] = [];
  grid.addEventListener('ae-grid-page-change', (event) =>
    pages.push((event as CustomEvent<AeGridPageChangeEventDetail>).detail),
  );
  grid.addEventListener('ae-grid-view-change', (event) =>
    views.push((event as CustomEvent<AeGridViewChangeEventDetail>).detail),
  );
  return { pages, views };
}

async function enter(grid: AeGrid, control: HTMLInputElement | HTMLSelectElement, value: string) {
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  await grid.whenIdle();
}

async function warnings(work: () => Promise<void> | void): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await work();
  } finally {
    console.warn = original;
  }
  return seen;
}

const paged = (props: Record<string, unknown> = {}, size = { width: 900, height: 400 }) =>
  mount(
    { columns: peopleColumns, data, rowId: 'id', pagination: { pageSize: 50 }, ...props },
    size,
  );

describe('ae-grid pagination', () => {
  describe('pages', () => {
    it('is off by default; the attribute and the property turn it on', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      expect(grid.pagination).to.equal(false);
      expect(grid.getPage()).to.equal(null);
      expect(grid.goToPage(2)).to.equal(false);
      expect(pager(grid) === null).to.equal(true);
      expect(grid.rowCount).to.equal(600);
      const height = (root(grid).querySelector('[part="base"]') as HTMLElement).offsetHeight;

      grid.setAttribute('pagination', '');
      await grid.whenIdle();
      expect(grid.pagination).to.deep.equal({
        pageSize: 100,
        page: 1,
        pageSizes: [25, 50, 100, 250],
        pager: true,
        keepGroups: true,
      });
      expect(grid.getPage()).to.deep.equal({
        page: 1,
        pageCount: 6,
        pageSize: 100,
        rowCount: 600,
        from: 1,
        to: 100,
        firstRow: 0,
        lastRow: 99,
      });
      expect(pager(grid) === null).to.equal(false);
      // The pager takes its height from the rows, not from the page around the grid.
      const pagerHeight = (pager(grid) as HTMLElement).parentElement?.offsetHeight as number;
      expect(pagerHeight).to.be.greaterThan(20);
      expect((root(grid).querySelector('[part="base"]') as HTMLElement).offsetHeight).to.equal(
        height - pagerHeight,
      );
      // All rows stay rows of the view: the count and the row indices are those of all rows.
      expect(grid.rowCount).to.equal(600);
      expect(grid.getAttribute('aria-rowcount')).to.equal('601');

      grid.removeAttribute('pagination');
      await grid.whenIdle();
      expect(grid.pagination).to.equal(false);
      expect(pager(grid) === null).to.equal(true);
      expect((root(grid).querySelector('[part="base"]') as HTMLElement).offsetHeight).to.equal(
        height,
      );
    });

    it('renders the rows of one page only, and scrolls inside the page', async () => {
      const grid = await paged();
      grid.goToPage(3);
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({
        page: 3,
        from: 101,
        to: 150,
        firstRow: 100,
        lastRow: 149,
      });
      expect(rendered(grid)[0]).to.equal(100);
      expect(rendered(grid).every((index) => index >= 100 && index <= 149)).to.equal(true);
      expect(grid.getCellElement(100, 'id')?.textContent).to.equal('p100');
      expect(grid.getCellElement(99, 'id')).to.equal(null);
      // The row indices are the rows' places among all rows.
      expect(rows(grid)[0].getAttribute('aria-rowindex')).to.equal('102');
      // The scroll height is the page's: 50 rows.
      const body = root(grid).querySelector('[part="body"]') as HTMLElement;
      const rowHeight = rows(grid)[0].offsetHeight;
      expect(body.offsetHeight).to.equal(50 * rowHeight);
      const el = viewport(grid);
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      const last = rendered(grid);
      expect(last[last.length - 1]).to.equal(149);
      expect(last.every((index) => index >= 100 && index <= 149)).to.equal(true);
      expect(grid.getCellElement(150, 'id')).to.equal(null);
      // The last page holds what is left.
      grid.pagination = { pageSize: 70, page: 9 };
      await grid.whenIdle();
      expect(page(grid)).to.deep.equal({
        page: 9,
        pageCount: 9,
        pageSize: 70,
        rowCount: 600,
        from: 561,
        to: 600,
        firstRow: 560,
        lastRow: 599,
      });
      expect(rendered(grid)[0]).to.equal(560);
    });

    it('keeps a page that is asked for before the rows are there', async () => {
      const grid = await mount(
        { columns: peopleColumns, rowId: 'id', pagination: { pageSize: 50, page: 3 } },
        { width: 900, height: 400 },
      );
      expect(page(grid)).to.deep.include({ page: 1, pageCount: 1, rowCount: 0 });
      grid.view = { pagination: { page: 4 }, sort: [{ column: 'id', direction: 'asc' }] };
      grid.data = data;
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({ page: 4, pageCount: 12, firstRow: 150 });
      expect(rendered(grid)[0]).to.equal(150);
      expect(grid.view.pagination).to.deep.equal({ page: 4 });
    });

    it('turns pages from code and says so once per change', async () => {
      const grid = await paged();
      const seen = events(grid);
      expect(grid.goToPage('next')).to.equal(true);
      await grid.whenIdle();
      expect(seen.pages).to.deep.equal([
        {
          page: 2,
          pageCount: 12,
          pageSize: 50,
          rowCount: 600,
          from: 51,
          to: 100,
          firstRow: 50,
          lastRow: 99,
          source: 'api',
        },
      ]);
      expect(seen.views.length).to.equal(1);
      expect(seen.views[0]).to.deep.include({ reason: 'pagination', source: 'api' });
      expect(seen.views[0].view.pagination).to.deep.equal({ page: 2 });
      expect(grid.goToPage('last')).to.equal(true);
      expect(grid.goToPage('next')).to.equal(false);
      expect(grid.goToPage(99)).to.equal(false);
      await grid.whenIdle();
      expect(page(grid).page).to.equal(12);
      expect(grid.goToPage('previous')).to.equal(true);
      expect(grid.goToPage('first')).to.equal(true);
      expect(grid.goToPage(-5)).to.equal(false);
      expect(grid.goToPage(4.9)).to.equal(true);
      await grid.whenIdle();
      expect(page(grid).page).to.equal(4);
      expect((grid.pagination as { page: number }).page).to.equal(4);
      expect(pageIds(grid)).to.deep.equal(data.slice(150, 200).map((row) => row.id));
    });
  });

  describe('the pager', () => {
    it('has labelled controls and says what is on the page', async () => {
      const grid = await paged();
      const bar = pager(grid) as HTMLElement;
      expect(bar.getAttribute('role')).to.equal('group');
      expect(bar.getAttribute('aria-label')).to.equal('Pagination');
      expect(bar.closest('[role="gridcell"]')?.parentElement?.getAttribute('role')).to.equal('row');
      expect(status(grid)).to.equal('1\u201350 of 600');
      expect(
        ['first', 'previous', 'next', 'last'].map((go) => [
          button(grid, go).getAttribute('aria-label'),
          button(grid, go).getAttribute('aria-disabled'),
        ]),
      ).to.deep.equal([
        ['First page', 'true'],
        ['Previous page', 'true'],
        ['Next page', null],
        ['Last page', null],
      ]);
      expect([...sizeList(grid).options].map((option) => option.value)).to.deep.equal([
        '25',
        '50',
        '100',
        '250',
      ]);
      expect(sizeList(grid).value).to.equal('50');
      expect((sizeList(grid).labels as NodeList)[0].textContent).to.equal('Rows per page');
      expect(pageField(grid).value).to.equal('1');
      expect(pageField(grid).max).to.equal('12');
      expect((pageField(grid).labels as NodeList)[0].textContent).to.equal('Page');
      expect(
        root(grid).getElementById(pageField(grid).getAttribute('aria-describedby') as string)
          ?.textContent,
      ).to.equal('of 12');
      await expect(grid).to.be.accessible();
      grid.goToPage('last');
      await grid.whenIdle();
      expect(status(grid)).to.equal('551\u2013600 of 600');
      expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
      expect(button(grid, 'first').hasAttribute('aria-disabled')).to.equal(false);
      await expect(grid).to.be.accessible();
    });

    it('turns pages with its buttons and its page field', async () => {
      const grid = await paged();
      const seen = events(grid);
      button(grid, 'next').click();
      await grid.whenIdle();
      expect(page(grid).page).to.equal(2);
      expect(seen.pages[0]).to.deep.include({ page: 2, source: 'user' });
      expect(seen.views[0]).to.deep.include({ reason: 'pagination', source: 'user' });
      expect(live().textContent).to.equal('Page 2 of 12, rows 51 to 100 of 600');
      expect(pageField(grid).value).to.equal('2');
      button(grid, 'last').click();
      await grid.whenIdle();
      expect(page(grid).page).to.equal(12);
      // A button that cannot be used does nothing.
      button(grid, 'next').click();
      await grid.whenIdle();
      expect(seen.pages.length).to.equal(2);
      button(grid, 'previous').click();
      button(grid, 'first').click();
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      await enter(grid, pageField(grid), '7');
      expect(page(grid).page).to.equal(7);
      expect(rendered(grid)[0]).to.equal(300);
      // Past the end is the last page; not a number is the page on display.
      await enter(grid, pageField(grid), '4000');
      expect(page(grid).page).to.equal(12);
      expect(pageField(grid).value).to.equal('12');
      await enter(grid, pageField(grid), '');
      expect(page(grid).page).to.equal(12);
      expect(pageField(grid).value).to.equal('12');
    });

    it('changes the page size and keeps the first row of the page on display', async () => {
      const grid = await paged();
      grid.goToPage(5);
      await grid.whenIdle();
      const seen = events(grid);
      await enter(grid, sizeList(grid), '25');
      expect(page(grid)).to.deep.include({
        pageSize: 25,
        page: 9,
        pageCount: 24,
        from: 201,
        to: 225,
      });
      expect(seen.pages.length).to.equal(1);
      expect(seen.pages[0]).to.deep.include({ pageSize: 25, page: 9, source: 'user' });
      expect(grid.view.pagination).to.deep.equal({ page: 9, pageSize: 25 });
      expect((grid.pagination as { pageSize: number }).pageSize).to.equal(25);
      await enter(grid, sizeList(grid), '250');
      expect(page(grid)).to.deep.include({
        pageSize: 250,
        page: 1,
        pageCount: 3,
        from: 1,
        to: 250,
      });
      // Back at the configured size, the view no longer carries a size.
      await enter(grid, sizeList(grid), '50');
      expect(grid.view.pagination).to.equal(undefined);
    });

    it('is worked with the keyboard and keeps focus on a button that reaches the end', async () => {
      const grid = await paged({ pagination: { pageSize: 250 } });
      button(grid, 'next').focus();
      await keyPress('Enter');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(2);
      await keyPress('Space');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(3);
      // The last page: the button is disabled for assistive technology and still has focus.
      expect(button(grid, 'next').getAttribute('aria-disabled')).to.equal('true');
      expect(root(grid).activeElement === button(grid, 'next')).to.equal(true);
      await keyPress('Enter');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(3);
      await keyPress('Shift+Tab');
      expect(root(grid).activeElement === pageField(grid)).to.equal(true);
      await keyPress('1');
      await keyPress('Enter');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      expect(root(grid).activeElement === pageField(grid)).to.equal(true);
    });

    it('can be left out, or shown without the size list', async () => {
      const grid = await paged({ pagination: { pageSize: 40, pager: false } });
      expect(pager(grid) === null).to.equal(true);
      expect(page(grid).pageCount).to.equal(15);
      grid.goToPage(2);
      await grid.whenIdle();
      expect(rendered(grid)[0]).to.equal(40);
      grid.pagination = { pageSize: 40, pageSizes: false };
      await grid.whenIdle();
      expect(pager(grid) === null).to.equal(false);
      expect((sizeList(grid).closest('.pager-group') as HTMLElement).hidden).to.equal(true);
      expect((grid.pagination as { pageSizes: unknown }).pageSizes).to.equal(false);
      // The size in effect is always in the list.
      grid.pagination = { pageSize: 40, pageSizes: [10, 500] };
      await grid.whenIdle();
      expect([...sizeList(grid).options].map((option) => option.value)).to.deep.equal([
        '10',
        '40',
        '500',
      ]);
      expect(sizeList(grid).value).to.equal('40');
    });

    it('takes its words from the message table and its numbers from the locale', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data: people(2400),
        rowId: 'id',
        locale: 'de-DE',
        pagination: { pageSize: 1200, pageSizes: [1200, 2000] },
        messages: {
          pagerLabel: 'Seiten',
          pagerRows: 'Zeilen {first} bis {last} von {total}',
          pagerPage: 'Seite',
          pagerOf: 'von {pages}',
          pagerPageSize: 'Zeilen pro Seite',
          pagerNext: 'N\u00e4chste Seite',
          pagerAnnounce: 'Seite {page} von {pages}',
        },
      });
      expect((pager(grid) as HTMLElement).getAttribute('aria-label')).to.equal('Seiten');
      expect(status(grid)).to.equal('Zeilen 1 bis 1.200 von 2.400');
      expect(button(grid, 'next').getAttribute('aria-label')).to.equal('N\u00e4chste Seite');
      expect(button(grid, 'last').getAttribute('aria-label')).to.equal('Last page');
      expect([...sizeList(grid).options].map((option) => option.textContent)).to.deep.equal([
        '1.200',
        '2.000',
      ]);
      button(grid, 'next').click();
      await grid.whenIdle();
      expect(live().textContent).to.equal('Seite 2 von 2');
      // New words while the pager is shown.
      grid.messages = { pagerRows: '{first}-{last}/{total}' };
      await grid.whenIdle();
      expect(status(grid)).to.equal('1.201-2.400/2.400');
      expect((pager(grid) as HTMLElement).getAttribute('aria-label')).to.equal('Pagination');
    });
  });

  describe('the keyboard in the rows', () => {
    it('keeps the navigation keys on the page', async () => {
      const grid = await paged();
      grid.goToPage(2);
      await grid.whenIdle();
      grid.focusCell(50, 'name');
      press(grid, 'ArrowUp');
      // Above the first row of the page is the header.
      expect(focused(grid)).to.deep.equal([1, 2]);
      press(grid, 'ArrowDown');
      expect(focused(grid)).to.deep.equal([52, 2]);
      press(grid, 'End', { ctrlKey: true });
      expect(focused(grid)).to.deep.equal([101, 6]);
      press(grid, 'ArrowDown');
      expect(focused(grid)).to.deep.equal([101, 6]);
      press(grid, 'PageDown');
      expect(focused(grid)).to.deep.equal([101, 6]);
      press(grid, 'Home', { ctrlKey: true });
      expect(focused(grid)).to.deep.equal([52, 1]);
      press(grid, 'PageUp');
      expect(focused(grid)).to.deep.equal([52, 1]);
      press(grid, 'PageDown');
      const row = (focused(grid) as [number, number])[0];
      expect(row).to.be.greaterThan(52);
      expect(row).to.be.lessThan(102);
      expect(page(grid).page).to.equal(2);
    });

    it('turns the page with Alt+PageDown and Alt+PageUp and keeps focus in the rows', async () => {
      const grid = await paged();
      const seen = events(grid);
      grid.focusCell(3, 'city');
      press(grid, 'PageDown', { altKey: true });
      await grid.whenIdle();
      expect(page(grid).page).to.equal(2);
      expect(seen.pages[0]).to.deep.include({ page: 2, source: 'user' });
      // The active cell is the first row of the new page, in the same column, and has focus.
      expect(focused(grid)).to.deep.equal([52, 6]);
      expect(grid.activeCell).to.deep.include({ rowIndex: 50, rowId: 'p50', columnId: 'city' });
      expect(viewport(grid).scrollTop).to.equal(0);
      press(grid, 'PageUp', { altKey: true });
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      expect(focused(grid)).to.deep.equal([2, 6]);
      press(grid, 'PageUp', { altKey: true });
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      expect(seen.pages.length).to.equal(2);
    });

    it('goes to the page of a cell or row that code asks for', async () => {
      const grid = await paged();
      grid.focusCell(275, 'name');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(6);
      expect(focused(grid)).to.deep.equal([277, 2]);
      expect(grid.getCellElement(275, 'id')?.textContent).to.equal('p275');
      grid.scrollToRow(12);
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      expect(grid.getCellElement(12, 'id')?.textContent).to.equal('p12');
      // The active cell came along: it is always on the page.
      expect(grid.activeCell?.rowIndex).to.equal(0);
    });
  });

  describe('with other features', () => {
    it('pages the sorted and filtered rows; fewer rows bring the page back in range', async () => {
      const grid = await paged();
      grid.sort = [
        { column: 'amount', direction: 'desc' },
        { column: 'id', direction: 'asc' },
      ];
      await grid.whenIdle();
      const sorted = [...data].sort((a, b) => {
        if (a.amount === null || b.amount === null) {
          if (a.amount !== b.amount) return a.amount === null ? 1 : -1;
        } else if (a.amount !== b.amount) return b.amount - a.amount;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      // The grid orders ids naturally (p2 before p10); the reference must too.
      const natural = new Intl.Collator(undefined, { numeric: true });
      sorted.sort((a, b) => (a.amount === b.amount ? natural.compare(a.id, b.id) : 0));
      grid.goToPage(4);
      await grid.whenIdle();
      expect(pageIds(grid)).to.deep.equal(sorted.slice(150, 200).map((row) => row.id));
      const seen = events(grid);
      grid.filters = { city: { kind: 'set', values: ['Oslo'] } };
      await grid.whenIdle();
      const oslo = sorted.filter((row) => row.city === 'Oslo');
      const pages = Math.ceil(oslo.length / 50);
      expect(pages).to.be.lessThan(4);
      expect(page(grid)).to.deep.include({ page: pages, pageCount: pages, rowCount: oslo.length });
      expect(pageIds(grid)).to.deep.equal(oslo.slice((pages - 1) * 50).map((row) => row.id));
      expect(status(grid)).to.equal(
        `${(pages - 1) * 50 + 1}\u2013${oslo.length} of ${oslo.length}`,
      );
      expect(seen.pages.length).to.equal(1);
      expect(seen.pages[0]).to.deep.include({ page: pages, pageCount: pages, source: 'api' });
      // No rows: one empty page.
      grid.quickFilter = 'no such text anywhere';
      await grid.whenIdle();
      expect(page(grid)).to.deep.equal({
        page: 1,
        pageCount: 1,
        pageSize: 50,
        rowCount: 0,
        from: 0,
        to: 0,
        firstRow: -1,
        lastRow: -1,
      });
      expect(status(grid)).to.equal('No rows to page');
      expect(rendered(grid)).to.deep.equal([]);
      await expect(grid).to.be.accessible();
    });

    it('a focused cell that a sort moves takes its page with it; an unfocused one comes to the page', async () => {
      const grid = await paged();
      grid.focusCell(3, 'name');
      grid.sort = [{ column: 'id', direction: 'desc' }];
      await grid.whenIdle();
      // p3 is near the end now; the page followed the focused cell.
      const at = grid.indexOfRow('p3');
      expect(at).to.be.greaterThan(500);
      expect(grid.activeCell?.rowId).to.equal('p3');
      expect(page(grid).page).to.equal(Math.floor(at / 50) + 1);
      // Without focus in the rows the page stays and the active cell comes to it.
      (document.activeElement as HTMLElement).blur();
      button(grid, 'first').focus();
      grid.sort = [];
      await grid.whenIdle();
      grid.goToPage(2);
      await grid.whenIdle();
      grid.sort = [{ column: 'id', direction: 'desc' }];
      await grid.whenIdle();
      expect(page(grid).page).to.equal(2);
      expect(grid.activeCell?.rowIndex).to.be.within(50, 99);
    });

    it('keeps a group and its open rows on one page, or counts every row', async () => {
      const grid = await mount(
        {
          columns: peopleColumns,
          data,
          rowId: 'id',
          group: [{ column: 'name' }],
          pagination: { pageSize: 4 },
        },
        { width: 900, height: 400 },
      );
      // 11 names (one of them empty): three pages of groups.
      expect(page(grid)).to.deep.include({
        pageCount: 3,
        rowCount: 11,
        from: 1,
        to: 4,
        firstRow: 0,
        lastRow: 3,
      });
      expect(status(grid)).to.equal('1\u20134 of 11');
      grid.setRowExpanded(1, true);
      await grid.whenIdle();
      const second = grid.getRow(1);
      if (second?.kind !== 'group') throw new Error('expected a group row');
      const size = second.group.count;
      // The page still holds four groups, and the rows of the open one.
      expect(page(grid)).to.deep.include({
        pageCount: 3,
        rowCount: 11,
        from: 1,
        to: 4,
        firstRow: 0,
        lastRow: 3 + size,
      });
      expect(grid.getRowKind(3 + size)).to.equal('group');
      grid.goToPage(2);
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({
        page: 2,
        from: 5,
        to: 8,
        firstRow: 4 + size,
        lastRow: 7 + size,
      });
      expect(rendered(grid)).to.deep.equal([4 + size, 5 + size, 6 + size, 7 + size]);
      expect(rows(grid)[0].getAttribute('aria-posinset')).to.equal('5');
      expect(rows(grid)[0].getAttribute('aria-setsize')).to.equal('11');
      // A row inside the open group is on the first page.
      grid.focusCell(2, 'id');
      await grid.whenIdle();
      expect(page(grid).page).to.equal(1);
      await expect(grid).to.be.accessible();

      // Every displayed row counted: the open group goes on over the pages.
      grid.pagination = { pageSize: 4, keepGroups: false };
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({
        pageCount: Math.ceil((11 + size) / 4),
        rowCount: 11 + size,
        firstRow: 0,
        lastRow: 3,
      });
      grid.goToPage(2);
      await grid.whenIdle();
      expect(rendered(grid)).to.deep.equal([4, 5, 6, 7]);
      expect(grid.getRowKind(4)).to.equal('data');
    });

    it('leaves the total row under every page and reaches it from the last row of the page', async () => {
      const columns = peopleColumns.map((col) =>
        col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
      );
      const grid = await mount(
        { columns, data, rowId: 'id', grandTotal: true, pagination: { pageSize: 50 } },
        { width: 900, height: 400 },
      );
      expect(grid.rowCount).to.equal(601);
      expect(page(grid)).to.deep.include({ pageCount: 12, rowCount: 600, lastRow: 49 });
      const total = root(grid).querySelector('[data-band="total"] [role="row"]') as HTMLElement;
      expect(total.getAttribute('aria-rowindex')).to.equal('602');
      grid.goToPage('last');
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({ page: 12, firstRow: 550, lastRow: 599 });
      grid.goToPage(2);
      await grid.whenIdle();
      grid.focusCell(99, 'amount');
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      expect(focused(grid)?.[0]).to.equal(602);
      expect(page(grid).page).to.equal(2);
      press(grid, 'ArrowUp');
      await grid.whenIdle();
      expect(focused(grid)?.[0]).to.equal(101);
      expect(page(grid).page).to.equal(2);
    });

    it('selects across pages, and select all means all rows', async () => {
      const grid = await paged({ selectionMode: 'multiple' });
      grid.focusCell(2, 'name');
      press(grid, ' ');
      grid.goToPage(3);
      await grid.whenIdle();
      grid.focusCell(120, 'name');
      press(grid, ' ');
      await grid.whenIdle();
      expect(grid.selectedRowIds).to.deep.equal(['p2', 'p120']);
      expect(
        rows(grid)
          .find((el) => el.getAttribute('aria-rowindex') === '122')
          ?.getAttribute('aria-selected'),
      ).to.equal('true');
      grid.goToPage(1);
      await grid.whenIdle();
      expect(
        rows(grid)
          .find((el) => el.getAttribute('aria-rowindex') === '4')
          ?.getAttribute('aria-selected'),
      ).to.equal('true');
      grid.selectAll();
      expect(grid.selectedCount).to.equal(600);
    });

    it('exports the page, the view or a range', async () => {
      const grid = await paged();
      grid.goToPage(3);
      await grid.whenIdle();
      const lines = async (options: Record<string, unknown>) =>
        (await (await grid.exportCsv({ columns: ['id'], headers: false, ...options })).text())
          .trim()
          .split(/\r?\n/);
      expect(await lines({ scope: 'page' })).to.deep.equal(
        data.slice(100, 150).map((row) => row.id),
      );
      expect((await lines({})).length).to.equal(600);
      // A range may reach over pages: the rows are rows of one view.
      grid.ranges = [{ startRow: 148, endRow: 152, startColumn: 'id', endColumn: 'id' }];
      await grid.whenIdle();
      expect(await lines({ scope: 'range' })).to.deep.equal([
        'p148',
        'p149',
        'p150',
        'p151',
        'p152',
      ]);
      // Without pagination the page is every displayed row.
      grid.pagination = false;
      await grid.whenIdle();
      expect((await lines({ scope: 'page' })).length).to.equal(600);
      const said = await warnings(async () => {
        expect((await lines({ scope: 'pages' })).length).to.equal(600);
      });
      expect(said.some((line) => line.includes('scope must be one of'))).to.equal(true);
    });

    it('round-trips the page and a chosen size through the view', async () => {
      const grid = await paged();
      expect(grid.view.pagination).to.equal(undefined);
      await enter(grid, sizeList(grid), '25');
      grid.goToPage(7);
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.whenIdle();
      const saved = JSON.parse(JSON.stringify(grid.view));
      expect(saved.pagination).to.deep.equal({ page: 7, pageSize: 25 });
      const other = await paged();
      other.view = saved;
      await other.whenIdle();
      expect(page(other)).to.deep.equal(page(grid));
      expect(pageIds(other)).to.deep.equal(pageIds(grid));
      expect(pageIds(other).length).to.equal(25);
      expect(sizeList(other).value).to.equal('25');
      // A view without the key is the first page at the configured size.
      other.view = { sort: [] };
      await other.whenIdle();
      expect(page(other)).to.deep.include({ page: 1, pageSize: 50 });
      // A grid without pagination ignores the key.
      const plain = await mount({ columns: peopleColumns, data, rowId: 'id' });
      plain.view = saved;
      await plain.whenIdle();
      expect(plain.getPage()).to.equal(null);
      expect(plain.view.pagination).to.equal(undefined);
    });

    it('fits the page to the height with pageSize "auto"', async () => {
      const grid = await paged({ pagination: { pageSize: 'auto' } }, { width: 900, height: 400 });
      // The grid learns its height under the pager from its resize observer.
      const rowHeight = rows(grid)[0].offsetHeight;
      const header = (root(grid).querySelector('[part="header"]') as HTMLElement).offsetHeight;
      const fits = () => Math.floor((viewport(grid).clientHeight - header) / rowHeight);
      await until(
        () =>
          page(grid).pageSize === fits() &&
          viewport(grid).scrollHeight === viewport(grid).clientHeight &&
          rendered(grid).length === fits(),
      );
      await grid.whenIdle();
      const at = page(grid);
      expect(at.pageSize).to.equal(Math.floor((viewport(grid).clientHeight - header) / rowHeight));
      expect(at.pageSize).to.be.greaterThan(3);
      expect(at.pageCount).to.equal(Math.ceil(600 / at.pageSize));
      // Nothing to scroll: the page is what fits.
      expect(viewport(grid).scrollHeight).to.equal(viewport(grid).clientHeight);
      expect(rendered(grid).length).to.equal(at.pageSize);
      expect(sizeList(grid).value).to.equal('auto');
      expect(sizeList(grid).options[0].textContent).to.equal('Fit');
      grid.style.height = '600px';
      await until(() => page(grid).pageSize === fits() && fits() > at.pageSize + 3);
      await grid.whenIdle();
      expect(page(grid).pageSize).to.be.greaterThan(at.pageSize + 3);
      expect(viewport(grid).scrollHeight).to.equal(viewport(grid).clientHeight);
      // A fixed size from the list, and back.
      await enter(grid, sizeList(grid), '25');
      expect(page(grid).pageSize).to.equal(25);
      expect(grid.view.pagination).to.deep.equal({ pageSize: 25 });
      await enter(grid, sizeList(grid), 'auto');
      expect(grid.view.pagination).to.equal(undefined);
    });

    it('asks a server for the page: the rows of the page are the rows of the view', async () => {
      const grid = await mount(
        { columns: peopleColumns, rowId: 'id' },
        { width: 900, height: 400 },
      );
      const requests: AeGridRowsRequestEventDetail[] = [];
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const request = (event as CustomEvent<AeGridRowsRequestEventDetail>).detail;
        requests.push(request);
        const out: Person[] = [];
        for (let i = request.startRow; i < Math.min(request.endRow, 5000); i++) {
          out.push({
            id: `r${i}`,
            name: `n${i}`,
            amount: i,
            joined: null,
            active: null,
            city: 'Oslo',
          });
        }
        grid.provideRows(request.requestId, { rows: out, rowCount: 5000 });
      });
      grid.remote = { rowCount: 5000 };
      grid.pagination = { pageSize: 20, page: 101 };
      await grid.whenIdle();
      await until(() => grid.getCellElement(0, 'id')?.textContent === 'r2000');
      await grid.whenIdle();
      expect(page(grid)).to.deep.equal({
        page: 101,
        pageCount: 250,
        pageSize: 20,
        rowCount: 5000,
        from: 2001,
        to: 2020,
        firstRow: 0,
        lastRow: 19,
      });
      expect(grid.rowCount).to.equal(20);
      expect(grid.getRow(19)?.rowId).to.equal('r2019');
      expect(
        requests.map((request) => [
          request.page,
          request.pageSize,
          request.startRow,
          request.endRow,
        ]),
      ).to.deep.equal([[101, 20, 2000, 2020]]);
    });
  });

  describe('hostile input', () => {
    it('ignores what is not a setting, with a warning, and never throws', async () => {
      const grid = await paged();
      const said = await warnings(async () => {
        for (const value of ['50', 7, [], () => 1, NaN] as unknown[]) {
          grid.pagination = value as never;
          await grid.whenIdle();
          expect(grid.pagination, String(value)).to.equal(false);
        }
        grid.pagination = {
          pageSize: -4,
          page: 2.5,
          pageSizes: [0, 10, '20', 10, 1e9, null, 30],
          pager: 'yes',
          keepGroups: 1,
          constructor: 5,
        } as never;
        await grid.whenIdle();
        expect(grid.pagination).to.deep.equal({
          pageSize: 100,
          page: 1,
          pageSizes: [10, 30],
          pager: true,
          keepGroups: true,
        });
        grid.pagination = {
          pageSize: 5e12,
          page: 1e300,
          pageSizes: Array.from({ length: 400 }, (_, i) => i + 1),
        };
        await grid.whenIdle();
        expect(page(grid)).to.deep.include({ pageSize: 1_000_000, page: 1, pageCount: 1 });
        expect(sizeList(grid).options.length).to.equal(21);
        for (const wanted of [NaN, Infinity, '3', null, {}, 'sideways'] as unknown[]) {
          expect(grid.goToPage(wanted as never)).to.equal(false);
        }
      });
      expect(said.some((line) => line.includes('pagination must be true, false or'))).to.equal(
        true,
      );
      expect(said.some((line) => line.includes('pagination.pageSize must be'))).to.equal(true);
      expect(said.some((line) => line.includes('pagination.pageSize is at most 1000000'))).to.equal(
        true,
      );
      expect(said.some((line) => line.includes('pagination.page must be'))).to.equal(true);
      expect(said.some((line) => line.includes('pagination.pager must be a boolean'))).to.equal(
        true,
      );
      expect(said.some((line) => line.includes('only the first 20 sizes'))).to.equal(true);
      expect(said.some((line) => line.includes('goToPage takes'))).to.equal(true);
    });

    it('reads a hostile view key as no key, and shows markup in messages as text', async () => {
      const grid = await paged({
        messages: { pagerRows: '<img src=x onerror=alert(1)>{first}', pagerLabel: '"><b>x</b>' },
      });
      expect(root(grid).querySelector('img')).to.equal(null);
      expect(status(grid)).to.equal('<img src=x onerror=alert(1)>1');
      expect((pager(grid) as HTMLElement).getAttribute('aria-label')).to.equal('"><b>x</b>');
      const said = await warnings(async () => {
        for (const value of [
          '2',
          5,
          [3],
          { page: '4', pageSize: {} },
          { page: -1, pageSize: 0 },
        ] as unknown[]) {
          grid.view = { pagination: value } as never;
          await grid.whenIdle();
          expect(page(grid), JSON.stringify(value)).to.deep.include({ page: 1, pageSize: 50 });
        }
        grid.view = { pagination: { page: 1e9, pageSize: 100 } };
        await grid.whenIdle();
        expect(page(grid)).to.deep.include({ page: 6, pageSize: 100 });
      });
      expect(said.some((line) => line.includes('view.pagination'))).to.equal(true);
    });
  });

  describe('many rows', () => {
    it('turns pages over 60,000 grouped and sorted rows', async function () {
      this.timeout(30000);
      const big = people(60_000);
      const grid = await mount(
        {
          columns: peopleColumns,
          data: big,
          rowId: 'id',
          sort: [{ column: 'amount', direction: 'desc' }],
          pagination: { pageSize: 1000 },
        },
        { width: 900, height: 400 },
      );
      expect(page(grid)).to.deep.include({ pageCount: 60, rowCount: 60_000 });
      grid.goToPage(60);
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({ page: 60, firstRow: 59_000, lastRow: 59_999 });
      expect(rendered(grid)[0]).to.equal(59_000);
      grid.scrollToRow(59_999);
      await grid.whenIdle();
      const last = rendered(grid);
      expect(last[last.length - 1]).to.equal(59_999);
      // The rows with no amount are last in a descending sort.
      expect(grid.getCellElement(59_999, 'amount')?.textContent).to.equal('');
      grid.group = [{ column: 'city' }, { column: 'name' }];
      grid.pagination = { pageSize: 3 };
      grid.expandAll();
      await grid.whenIdle();
      expect(page(grid)).to.deep.include({
        pageCount: 2,
        rowCount: 4,
        from: 1,
        to: 3,
        firstRow: 0,
      });
      grid.goToPage(2);
      await grid.whenIdle();
      const at = page(grid);
      expect(at).to.deep.include({ page: 2, from: 4, to: 4, lastRow: grid.rowCount - 1 });
      expect(grid.getRowKind(at.firstRow)).to.equal('group');
      expect(rendered(grid)[0]).to.equal(at.firstRow);
    });
  });
});
