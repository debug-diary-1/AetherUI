import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridCellEditEventDetail,
  AeGridColumn,
  AeGridFilter,
  AeGridFilterValuesRequestEventDetail,
  AeGridFilters,
  AeGridRowsRequestEventDetail,
  AeGridSortItem,
} from '../src/index';
import { cell, focused, headerCells, mount, press, root, row, rows, viewport } from './helpers';

type Item = { id: string; n: number; name: string; city: string; qty: number };

const CITIES = ['Oslo', 'Lima', 'Pune', 'Kyiv', 'Quito'];

/** Row `i` of the unsorted, unfiltered server table. A pure function, so a table can have 10,000,000 rows. */
function item(i: number): Item {
  const h = (Math.imul(i + 1, 2654435761) >>> 0) % 1000;
  return { id: `r${i}`, n: i, name: `Name ${h}`, city: CITIES[h % CITIES.length], qty: h % 97 };
}

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 110 },
  { id: 'n', header: 'N', type: 'number', width: 110 },
  { id: 'name', header: 'Name', width: 150 },
  { id: 'city', header: 'City', width: 120 },
  { id: 'qty', header: 'Qty', type: 'number', width: 100 },
];

type Query = { sort: AeGridSortItem[]; filters: AeGridFilters; quickFilter: string };

function passes(value: unknown, filter: AeGridFilter): boolean {
  if (filter.kind === 'text') {
    const text = String(value ?? '').toLowerCase();
    const needle = String(filter.value ?? '').toLowerCase();
    return filter.op === 'equals' ? text === needle : text.includes(needle);
  }
  if (filter.kind === 'number') {
    const number = Number(value);
    const operand = Number(filter.value);
    switch (filter.op) {
      case 'gt':
        return number > operand;
      case 'gte':
        return number >= operand;
      case 'lt':
        return number < operand;
      case 'lte':
        return number <= operand;
      default:
        return number === operand;
    }
  }
  if (filter.kind === 'set') return filter.values.includes(value as string);
  return true;
}

/**
 * The reference: the whole table under a sort, filters and a quick filter, computed the plain
 * way. The fake server answers from it, and the tests compare what the grid shows against it.
 */
function reference(total: number, query: Query): Item[] {
  let list: Item[] = [];
  for (let i = 0; i < total; i++) list.push(item(i));
  for (const id of Object.keys(query.filters)) {
    list = list.filter((entry) => passes(entry[id as keyof Item], query.filters[id]));
  }
  for (const word of query.quickFilter.toLowerCase().split(/\s+/).filter(Boolean)) {
    list = list.filter((entry) =>
      Object.values(entry).some((value) => String(value).toLowerCase().includes(word)),
    );
  }
  for (const key of [...query.sort].reverse()) {
    const field = key.column as keyof Item;
    const sign = key.direction === 'asc' ? 1 : -1;
    // Array.prototype.sort is stable, so applying the keys last to first orders by all of them.
    list.sort((a, b) => (a[field] < b[field] ? -sign : a[field] > b[field] ? sign : 0));
  }
  return list;
}

const NONE: Query = { sort: [], filters: {}, quickFilter: '' };

interface ServerOptions {
  /** Rows in the table. */
  total: number;
  /** Milliseconds before an answer; a function gives each request its own. */
  latency?: number | ((request: AeGridRowsRequestEventDetail) => number);
  /** Requests that fail (decided when the request arrives). */
  fails?: (request: AeGridRowsRequestEventDetail, attempt: number) => boolean;
  /** Leave `rowCount` out of the answers. */
  silentCount?: boolean;
  /** Answer inside the request event. */
  sync?: boolean;
  /** Never answer. */
  mute?: boolean;
}

/** A server in the test: it holds the table and answers the grid's requests like a page would. */
class FakeServer {
  requests: AeGridRowsRequestEventDetail[] = [];
  /** What `provideRows` / `failRows` returned, by request id. */
  accepted = new Map<number, boolean>();
  private open = 0;
  private waiters: Array<() => void> = [];
  private cache = new Map<string, Item[]>();
  private attempts = new Map<string, number>();

  constructor(
    readonly grid: AeGrid,
    readonly options: ServerOptions,
  ) {
    grid.addEventListener('ae-grid-rows-request', (event) => {
      this.handle((event as CustomEvent<AeGridRowsRequestEventDetail>).detail);
    });
  }

  /** The table under a query: analytic for the plain view of a huge table, the reference otherwise. */
  result(query: Query): { count: number; at(i: number): Item } {
    const plain =
      query.sort.length === 0 && !query.quickFilter && !Object.keys(query.filters).length;
    if (plain) return { count: this.options.total, at: item };
    const descending =
      query.sort.length === 1 &&
      query.sort[0].column === 'n' &&
      query.sort[0].direction === 'desc' &&
      !query.quickFilter &&
      !Object.keys(query.filters).length;
    // `n` descending is the table backwards; no need to sort ten million rows for it.
    if (descending)
      return { count: this.options.total, at: (i) => item(this.options.total - 1 - i) };
    const key = JSON.stringify(query);
    let list = this.cache.get(key);
    if (!list) {
      list = reference(this.options.total, query);
      this.cache.set(key, list);
    }
    const rows = list;
    return { count: rows.length, at: (i) => rows[i] };
  }

  private handle(request: AeGridRowsRequestEventDetail): void {
    this.requests.push(request);
    if (this.options.mute) return;
    const key = `${request.startRow}|${JSON.stringify([request.sort, request.filters, request.quickFilter])}`;
    const attempt = (this.attempts.get(key) ?? 0) + 1;
    this.attempts.set(key, attempt);
    const answer = () => {
      if (this.options.fails?.(request, attempt)) {
        this.accepted.set(
          request.requestId,
          this.grid.failRows(request.requestId, 'server said no'),
        );
        return;
      }
      const result = this.result(request);
      const out: Item[] = [];
      for (let i = request.startRow; i < Math.min(request.endRow, result.count); i++) {
        out.push({ ...result.at(i) });
      }
      this.accepted.set(
        request.requestId,
        this.grid.provideRows(
          request.requestId,
          this.options.silentCount ? { rows: out } : { rows: out, rowCount: result.count },
        ),
      );
    };
    if (this.options.sync) {
      answer();
      return;
    }
    const latency = this.options.latency ?? 5;
    this.open++;
    setTimeout(
      () => {
        answer();
        this.open--;
        if (this.open === 0) for (const done of this.waiters.splice(0)) done();
      },
      typeof latency === 'function' ? latency(request) : latency,
    );
  }

  /** Resolves when no answer is on its way. */
  quiet(): Promise<void> {
    if (this.open === 0) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait until the grid has asked for what it shows, the server has answered, and the grid has painted. */
async function settle(grid: AeGrid, server: FakeServer): Promise<void> {
  for (let round = 0; round < 50; round++) {
    const seen = server.requests.length;
    await grid.whenIdle();
    await wait(grid.remote ? (grid.remote.debounce ?? 0) + 15 : 15);
    await server.quiet();
    await grid.whenIdle();
    if (server.requests.length === seen) return;
  }
  throw new Error('the grid kept asking for rows');
}

async function remoteGrid(
  options: ServerOptions,
  props: Record<string, unknown> = {},
  size = { width: 800, height: 400 },
): Promise<{ grid: AeGrid; server: FakeServer }> {
  const grid = await mount({ columns, rowId: 'id' }, size);
  const server = new FakeServer(grid, options);
  Object.assign(grid, { remote: { rowCount: options.total }, ...props });
  await settle(grid, server);
  return { grid, server };
}

const rowTexts = (grid: AeGrid, index: number) =>
  columns.map((col) => grid.getCellElement(index, col.id as string)?.textContent ?? null);

const expected = (entry: Item) => [
  entry.id,
  String(entry.n),
  entry.name,
  entry.city,
  String(entry.qty),
];

/** Every rendered data row shows the row the reference has at its index. */
function expectRendered(grid: AeGrid, server: FakeServer, query: Query = NONE): number {
  const result = server.result(query);
  let checked = 0;
  for (const el of rows(grid)) {
    const index = Number(el.getAttribute('aria-rowindex')) - 2;
    expect(el.getAttribute('aria-busy'), `row ${index} is loaded`).to.equal(null);
    expect(rowTexts(grid, index), `row ${index}`).to.deep.equal(expected(result.at(index)));
    checked++;
  }
  return checked;
}

async function scrollToTop(grid: AeGrid, top: number): Promise<void> {
  const el = viewport(grid);
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
  await grid.whenIdle();
}

describe('ae-grid server-side rows', () => {
  describe('requests and placeholders', () => {
    it('asks only for the blocks under the viewport and shows placeholders until they arrive', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const server = new FakeServer(grid, { total: 5000, latency: 40 });
      grid.remote = { rowCount: 5000 };
      await grid.whenIdle();
      await Promise.resolve();
      // One block covers the first screen.
      expect(server.requests.length).to.equal(1);
      const request = server.requests[0];
      expect(request).to.deep.equal({
        requestId: request.requestId,
        startRow: 0,
        endRow: 100,
        sort: [],
        filters: {},
        quickFilter: '',
      });
      expect(request.requestId).to.be.a('number');
      expect(grid.rowCount).to.equal(5000);
      expect(grid.getAttribute('aria-rowcount')).to.equal('5001');

      // Not loaded: the rows and their cells are there, empty, busy.
      const first = row(grid, 0) as HTMLElement;
      expect(first.getAttribute('aria-busy')).to.equal('true');
      expect(first.getAttribute('part')).to.equal('row');
      const placeholder = cell(grid, 0, 3) as HTMLElement;
      expect(placeholder.getAttribute('aria-busy')).to.equal('true');
      expect(placeholder.getAttribute('role')).to.equal('gridcell');
      expect(placeholder.textContent).to.equal('');
      const before = placeholder.getBoundingClientRect();
      const rowBox = first.getBoundingClientRect();
      const count = rows(grid).length;

      await settle(grid, server);
      // Loaded: the same elements, in the same place, with the rows the server has.
      expect(row(grid, 0)).to.equal(first);
      expect(cell(grid, 0, 3)).to.equal(placeholder);
      expect(first.getAttribute('aria-busy')).to.equal(null);
      expect(placeholder.getAttribute('aria-busy')).to.equal(null);
      const after = placeholder.getBoundingClientRect();
      expect([after.left, after.top, after.width, after.height]).to.deep.equal([
        before.left,
        before.top,
        before.width,
        before.height,
      ]);
      expect(first.getBoundingClientRect().height).to.equal(rowBox.height);
      expect(rows(grid).length).to.equal(count);
      expect(expectRendered(grid, server)).to.be.greaterThan(10);
      expect(server.requests.length).to.equal(1);
      expect(first.getAttribute('data-row-id')).to.equal('r0');
    });

    it('shows what the reference has wherever the grid is scrolled', async () => {
      const { grid, server } = await remoteGrid({
        total: 5000,
        // Answers arrive out of order.
        latency: (request) => 30 - (request.startRow % 300) / 10,
      });
      for (const top of [32 * 480, 32 * 4990, 32 * 95, 32 * 2500, 0]) {
        await scrollToTop(grid, top);
        await settle(grid, server);
        expect(expectRendered(grid, server)).to.be.greaterThan(10);
      }
      // Rows across a block boundary came from two requests.
      await scrollToTop(grid, 32 * 195);
      await settle(grid, server);
      const indices = rows(grid).map((el) => Number(el.getAttribute('aria-rowindex')) - 2);
      expect(Math.min(...indices)).to.be.lessThan(200);
      expect(Math.max(...indices)).to.be.greaterThan(200);
      expectRendered(grid, server);
      const starts = new Set(server.requests.map((request) => request.startRow));
      // Every request was for a block that was on screen at some point.
      for (const start of starts) expect(start % 100).to.equal(0);
      expect(starts.size).to.be.lessThan(12);
    });

    it('waits for the viewport to come to rest while it jumps about', async () => {
      const { grid, server } = await remoteGrid(
        { total: 100_000, latency: 5 },
        { remote: { rowCount: 100_000, debounce: 80 } },
      );
      const asked = server.requests.length;
      const el = viewport(grid);
      // A scrollbar drag: thirty positions far apart, a few milliseconds apart.
      for (let step = 1; step <= 30; step++) {
        el.scrollTop = step * 32 * 3000;
        el.dispatchEvent(new Event('scroll'));
        await wait(4);
      }
      expect(server.requests.length, 'nothing asked while jumping').to.equal(asked);
      // Placeholders meanwhile.
      expect(rows(grid).every((r) => r.getAttribute('aria-busy') === 'true')).to.equal(true);
      await settle(grid, server);
      // Only where it came to rest.
      expect(server.requests.length - asked).to.be.lessThan(3);
      expect(server.requests[server.requests.length - 1].startRow).to.equal(90_000);
      expect(expectRendered(grid, server)).to.be.greaterThan(10);
    });

    it('asks at once when the next rows adjoin the ones shown', async () => {
      const { grid, server } = await remoteGrid(
        { total: 5000, latency: 5 },
        { remote: { rowCount: 5000, debounce: 150 } },
      );
      await scrollToTop(grid, 32 * 75);
      await wait(200);
      const asked = server.requests.length;
      // A wheel step: the window moves by a few rows and now reaches into the next block.
      await scrollToTop(grid, 32 * 85);
      await Promise.resolve();
      expect(server.requests.length).to.equal(asked + 1);
      expect(server.requests[asked].startRow).to.equal(100);
      // A jump is asked for only after the wait.
      await scrollToTop(grid, 32 * 3000);
      await wait(50);
      expect(server.requests.length).to.equal(asked + 1);
    });

    it('keeps a bounded number of blocks and asks again for the ones it dropped', async () => {
      const { grid, server } = await remoteGrid(
        { total: 10_000, latency: 2 },
        { remote: { rowCount: 10_000, maxBlocks: 4, blockSize: 50, debounce: 0 } },
      );
      for (let block = 1; block <= 12; block++) {
        await scrollToTop(grid, 32 * 50 * block);
        await settle(grid, server);
      }
      const asked = server.requests.length;
      expect(server.requests.every((request) => request.endRow - request.startRow === 50)).to.equal(
        true,
      );
      // A block seen a moment ago is still there.
      await scrollToTop(grid, 32 * 50 * 11 + 32 * 10);
      await settle(grid, server);
      expect(server.requests.length).to.equal(asked);
      // The first block was dropped long ago: its rows are placeholders, then loaded again.
      await scrollToTop(grid, 0);
      expect(row(grid, 0)?.getAttribute('aria-busy')).to.equal('true');
      await settle(grid, server);
      expect(server.requests.length).to.be.greaterThan(asked);
      expect(server.requests[server.requests.length - 1].startRow).to.be.lessThan(50);
      expectRendered(grid, server);
      // Only loaded rows have ids: at most 4 blocks of 50.
      expect(grid.getRowIds().length).to.be.at.most(200);
    });

    it('does not ask twice for a short block, a failed block or a block answered in the event', async () => {
      // A server that says nothing about the count and delivers fewer rows than asked for.
      const grid = await mount({ columns, rowId: 'id' });
      const short = new FakeServer(grid, { total: 30, silentCount: true });
      grid.remote = { rowCount: 5000 };
      await settle(grid, short);
      expect(short.requests.length).to.equal(1);
      expect(rowTexts(grid, 3)).to.deep.equal(expected(item(3)));
      // The rows the server did not deliver are loaded and empty, not waiting.
      expect(row(grid, 40)?.getAttribute('aria-busy') ?? null).to.equal(null);
      await wait(120);
      expect(short.requests.length).to.equal(1);

      const failing = await remoteGrid({ total: 5000, fails: () => true });
      await wait(120);
      expect(failing.server.requests.length).to.equal(1);
      expect(failing.grid.getRowKind(0)).to.equal('error');

      const sync = await remoteGrid({ total: 5000, sync: true });
      expect(sync.server.requests.length).to.equal(1);
      expect(sync.server.accepted.get(sync.server.requests[0].requestId)).to.equal(true);
      expectRendered(sync.grid, sync.server);
      await wait(120);
      expect(sync.server.requests.length).to.equal(1);
    });

    it('does not let a silent server hang whenIdle()', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const server = new FakeServer(grid, { total: 5000, mute: true });
      grid.remote = { rowCount: 5000 };
      await grid.whenIdle();
      await wait(100);
      await grid.whenIdle();
      expect(server.requests.length).to.equal(1);
      expect(row(grid, 0)?.getAttribute('aria-busy')).to.equal('true');
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
    });
  });

  describe('sort, filter and quick filter', () => {
    it('leaves sorting to the server and keeps the header working', async () => {
      const { grid, server } = await remoteGrid({ total: 1500 });
      const events: unknown[] = [];
      grid.addEventListener('ae-grid-sort', (event) => events.push((event as CustomEvent).detail));
      const asked = server.requests.length;
      headerCells(grid)[2].click();
      await settle(grid, server);
      const sort: AeGridSortItem[] = [{ column: 'name', direction: 'asc' }];
      expect(grid.sort).to.deep.equal(sort);
      expect(grid.view.sort).to.deep.equal(sort);
      expect(headerCells(grid)[2].getAttribute('aria-sort')).to.equal('ascending');
      expect(events).to.deep.equal([{ sort, rowCount: 1500, source: 'user' }]);
      const request = server.requests[server.requests.length - 1];
      expect(server.requests.length).to.equal(asked + 1);
      expect(request.sort).to.deep.equal([{ column: 'name', direction: 'asc', nulls: 'last' }]);
      expectRendered(grid, server, { ...NONE, sort });

      // A second key, through the property.
      grid.sort = [
        { column: 'city', direction: 'desc' },
        { column: 'qty', direction: 'asc' },
      ];
      await settle(grid, server);
      expectRendered(grid, server, { ...NONE, sort: grid.sort });
      await scrollToTop(grid, 32 * 700);
      await settle(grid, server);
      expectRendered(grid, server, { ...NONE, sort: grid.sort });
    });

    it('leaves filters and the quick filter to the server and takes its row count', async () => {
      const { grid, server } = await remoteGrid({ total: 2000 });
      const events: Array<{ rowCount: number }> = [];
      grid.addEventListener('ae-grid-filter', (event) =>
        events.push((event as CustomEvent).detail),
      );
      const filters: AeGridFilters = { city: { kind: 'text', op: 'contains', value: 'lim' } };
      grid.filters = filters;
      await settle(grid, server);
      const want = reference(2000, { ...NONE, filters });
      expect(want.length).to.be.greaterThan(50).and.lessThan(1000);
      expect(grid.rowCount).to.equal(want.length);
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(want.length + 1));
      expect(server.requests[server.requests.length - 1].filters).to.deep.equal(filters);
      expect(grid.view.filters).to.deep.equal(filters);
      expect(events.length).to.equal(1);
      expectRendered(grid, server, { ...NONE, filters });

      grid.quickFilter = 'name 12';
      await settle(grid, server);
      const both = { sort: [], filters, quickFilter: 'name 12' };
      const fewer = reference(2000, both);
      expect(fewer.length).to.be.greaterThan(0).and.lessThan(want.length);
      expect(grid.rowCount).to.equal(fewer.length);
      expect(server.requests[server.requests.length - 1].quickFilter).to.equal('name 12');
      expectRendered(grid, server, both);

      // Without filters the declared count is back until the server says otherwise.
      grid.view = {};
      await settle(grid, server);
      expect(grid.rowCount).to.equal(2000);
      expectRendered(grid, server);

      // A filter nothing passes.
      grid.filters = { qty: { kind: 'number', op: 'gt', value: 5000 } };
      await settle(grid, server);
      expect(grid.rowCount).to.equal(0);
      expect(rows(grid).length).to.equal(0);
      expect(root(grid).querySelector('[part="empty"]')).to.not.equal(null);
    });

    it('restores a saved view before the first request', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const server = new FakeServer(grid, { total: 1200 });
      const view = {
        sort: [{ column: 'qty', direction: 'desc' as const }],
        filters: { city: { kind: 'set' as const, values: ['Oslo', 'Pune'] } },
        quickFilter: 'name',
      };
      grid.remote = { rowCount: 1200 };
      grid.view = view;
      await settle(grid, server);
      expect(server.requests.length).to.equal(1);
      expect(server.requests[0].sort[0]).to.include({ column: 'qty', direction: 'desc' });
      expect(server.requests[0].filters).to.deep.equal(view.filters);
      expectRendered(grid, server, view);
      expect(grid.view.sort).to.deep.equal(view.sort);
      expect(grid.view.filters).to.deep.equal(view.filters);
      expect(grid.view.quickFilter).to.equal('name');
      // Assigning the same view again is not a new server view.
      const same = grid.view;
      grid.view = same;
      grid.columns = [...columns];
      await settle(grid, server);
      expect(server.requests.length).to.equal(1);
    });

    it('ignores answers to a view that is gone', async () => {
      const { grid, server } = await remoteGrid({ total: 3000, latency: 60 });
      await scrollToTop(grid, 32 * 1000);
      await wait(80);
      const stale = server.requests[server.requests.length - 1];
      expect(server.accepted.has(stale.requestId)).to.equal(false);
      grid.sort = [{ column: 'n', direction: 'desc' }];
      await settle(grid, server);
      // The answer for the unsorted rows came after the sort changed and was refused.
      expect(server.accepted.get(stale.requestId)).to.equal(false);
      expectRendered(grid, server, { ...NONE, sort: grid.sort });
      // Answering twice, or with an id nobody asked with, changes nothing.
      const last = server.requests[server.requests.length - 1];
      expect(grid.provideRows(last.requestId, { rows: [{ id: 'x' }] })).to.equal(false);
      expect(grid.provideRows(987654, { rows: [] })).to.equal(false);
      expect(grid.failRows(987654, 'no')).to.equal(false);
      expectRendered(grid, server, { ...NONE, sort: grid.sort });
    });

    it('refreshRows() drops every row and asks again', async () => {
      const { grid, server } = await remoteGrid({ total: 3000, latency: 30 });
      await scrollToTop(grid, 32 * 520);
      await settle(grid, server);
      const asked = server.requests.length;
      // The table changes on the server.
      (server.options as { total: number }).total = 2400;
      grid.refreshRows();
      await grid.whenIdle();
      expect(rows(grid).every((r) => r.getAttribute('aria-busy') === 'true')).to.equal(true);
      // The count stays what it was until the server says otherwise.
      expect(grid.rowCount).to.equal(3000);
      await settle(grid, server);
      expect(server.requests.length).to.equal(asked + 1);
      expect(server.requests[asked].startRow).to.equal(500);
      expect(grid.rowCount).to.equal(2400);
      expectRendered(grid, server);
    });
  });

  describe('failures', () => {
    it('shows a message with a retry on rows that failed, and loads them on retry', async () => {
      const { grid, server } = await remoteGrid({
        total: 5000,
        fails: (request, attempt) => request.startRow === 0 && attempt === 1,
      });
      expect(grid.getRowKind(0)).to.equal('error');
      expect(grid.getRow(0)).to.equal(null);
      const failed = row(grid, 3) as HTMLElement;
      expect(failed.getAttribute('aria-busy')).to.equal(null);
      const message = failed.querySelector('[part="row-error"]') as HTMLElement;
      expect(message.textContent).to.contain('could not be loaded').and.contain('server said no');
      const only = failed.querySelectorAll('[role="gridcell"]');
      expect(only.length).to.equal(1);
      expect(only[0].getAttribute('aria-colspan')).to.equal('5');
      await expect(grid).to.be.accessible();
      // Error rows are not data: nothing to select or copy.
      expect(grid.getRowIds(0, 20)).to.deep.equal([]);

      const asked = server.requests.length;
      const button = failed.querySelector('[part="retry-button"]') as HTMLElement;
      expect(button.getAttribute('role')).to.equal('button');
      button.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
      );
      // Asked again: the rows are placeholders, then rows.
      expect(grid.getRowKind(0)).to.equal('data');
      expect(row(grid, 3)?.getAttribute('aria-busy')).to.equal('true');
      await settle(grid, server);
      expect(server.requests.length).to.equal(asked + 1);
      expect(server.requests[asked].startRow).to.equal(0);
      expectRendered(grid, server);
    });

    it('retries from the keyboard and keeps focus on the row', async () => {
      const { grid, server } = await remoteGrid({
        total: 5000,
        fails: (request, attempt) => request.startRow === 0 && attempt < 3,
      });
      grid.focusCell(2, 'name');
      expect(focused(grid)).to.deep.equal([4, 1]);
      const active = root(grid).activeElement as HTMLElement;
      expect(active.textContent).to.contain('could not be loaded');
      // Fails again: still an error row, still focused.
      expect(press(grid, 'Enter')).to.equal(false);
      await settle(grid, server);
      expect(grid.getRowKind(2)).to.equal('error');
      expect(focused(grid)).to.deep.equal([4, 1]);
      // Arrow keys cross error rows like any rows.
      press(grid, 'ArrowDown');
      expect(focused(grid)).to.deep.equal([5, 1]);
      press(grid, ' ');
      await settle(grid, server);
      expect(grid.getRowKind(3)).to.equal('data');
      // Focus is on the cell of the column that was active, in the same row.
      expect(focused(grid)).to.deep.equal([5, 3]);
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(item(3).name);
    });

    it('treats an answer without rows as a failure', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const requests: AeGridRowsRequestEventDetail[] = [];
      grid.addEventListener('ae-grid-rows-request', (event) =>
        requests.push((event as CustomEvent<AeGridRowsRequestEventDetail>).detail),
      );
      grid.remote = { rowCount: 500 };
      await grid.whenIdle();
      await Promise.resolve();
      expect(grid.provideRows(requests[0].requestId, 'nope' as never)).to.equal(false);
      await grid.whenIdle();
      expect(grid.getRowKind(0)).to.equal('error');
    });
  });

  describe('keyboard and focus', () => {
    it('moves across rows that are not loaded and keeps focus when they arrive', async () => {
      const { grid, server } = await remoteGrid({ total: 5000, latency: 40 });
      grid.focusCell(0, 'name');
      press(grid, 'End', { ctrlKey: true });
      // The last row is far away: a placeholder has focus.
      expect(focused(grid)).to.deep.equal([5001, 5]);
      const target = root(grid).activeElement as HTMLElement;
      expect(target.getAttribute('aria-busy')).to.equal('true');
      expect(grid.activeCell).to.deep.equal({ rowIndex: 4999, rowId: 4999, columnId: 'qty' });
      await settle(grid, server);
      // Same element, now with its value and the row's id.
      expect(root(grid).activeElement).to.equal(target);
      expect(target.getAttribute('aria-busy')).to.equal(null);
      expect(target.textContent).to.equal(String(item(4999).qty));
      expect(grid.activeCell).to.deep.equal({ rowIndex: 4999, rowId: 'r4999', columnId: 'qty' });

      // Page through unloaded rows.
      press(grid, 'Home', { ctrlKey: true });
      for (let page = 0; page < 12; page++) press(grid, 'PageDown');
      const at = grid.activeCell?.rowIndex as number;
      expect(at).to.be.greaterThan(100);
      expect(focused(grid)).to.deep.equal([at + 2, 1]);
      await settle(grid, server);
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(item(at).id);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowRight');
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(String(at - 1));
    });

    it('loads the block of the active row even when it is scrolled out of view', async () => {
      const { grid, server } = await remoteGrid(
        { total: 5000 },
        { remote: { rowCount: 5000, maxBlocks: 4, blockSize: 20, debounce: 0 } },
      );
      grid.focusCell(5, 'name');
      for (let block = 1; block <= 10; block++) {
        await scrollToTop(grid, 32 * 20 * block * 3);
        await settle(grid, server);
      }
      // The active row is kept in the DOM, with its content.
      const active = root(grid).activeElement as HTMLElement;
      expect(active.textContent).to.equal(item(5).name);
      expect(active.getAttribute('aria-busy')).to.equal(null);
    });
  });

  describe('selection', () => {
    it('selects by id across blocks, views and reloads', async () => {
      const { grid, server } = await remoteGrid(
        { total: 5000 },
        {
          selectionMode: 'multiple',
          checkboxSelection: true,
          remote: { rowCount: 5000, maxBlocks: 4, blockSize: 50, debounce: 0 },
        },
      );
      const events: Array<{ rowId: unknown; selected: boolean; selectedCount: number }> = [];
      grid.addEventListener('ae-grid-select', (event) =>
        events.push((event as CustomEvent).detail),
      );
      ((cell(grid, 2, 1) as HTMLElement).firstElementChild as HTMLElement).click();
      expect(grid.selectedRowIds).to.deep.equal(['r2']);
      expect(events[0]).to.include({ rowId: 'r2', selected: true, selectedCount: 1 });
      await scrollToTop(grid, 32 * 2000);
      await settle(grid, server);
      grid.focusCell(2003, 'name');
      press(grid, ' ');
      expect(grid.selectedRowIds).to.deep.equal(['r2', 'r2003']);
      expect(row(grid, 2003)?.getAttribute('aria-selected')).to.equal('true');
      expect(row(grid, 2004)?.getAttribute('aria-selected')).to.equal('false');

      // Far away and back: block 0 was dropped and loaded again; the row is still selected.
      for (let block = 1; block <= 8; block++) {
        await scrollToTop(grid, 32 * 50 * (60 + block));
        await settle(grid, server);
      }
      expect(grid.selectedRowIds).to.deep.equal(['r2', 'r2003']);
      await scrollToTop(grid, 0);
      expect(row(grid, 2)?.getAttribute('aria-selected')).to.equal('false');
      await settle(grid, server);
      expect(row(grid, 2)?.getAttribute('aria-selected')).to.equal('true');
      expect(row(grid, 3)?.getAttribute('aria-selected')).to.equal('false');

      // Another order: the selection is where the rows are now.
      grid.sort = [{ column: 'n', direction: 'desc' }];
      await settle(grid, server);
      expect(grid.selectedRowIds).to.deep.equal(['r2', 'r2003']);
      expect(row(grid, 2)?.getAttribute('aria-selected')).to.equal('false');
      await scrollToTop(grid, 32 * (4999 - 2003 - 3));
      await settle(grid, server);
      expect(row(grid, 4999 - 2003)?.getAttribute('aria-selected')).to.equal('true');
      expect(row(grid, 4999 - 2003)?.getAttribute('data-row-id')).to.equal('r2003');

      // Ids assigned from outside need not be loaded.
      grid.selectedRowIds = ['r4000', 'r1'];
      expect(grid.selectedCount).to.equal(2);
      expect(grid.getView({ selection: true }).selection).to.deep.equal(['r4000', 'r1']);
      await scrollToTop(grid, 32 * 990);
      await settle(grid, server);
      expect(row(grid, 999)?.getAttribute('aria-selected')).to.equal('true');
    });

    it('select all selects the loaded rows, and says so through a mixed checkbox', async () => {
      const { grid, server } = await remoteGrid(
        { total: 5000 },
        { selectionMode: 'multiple', checkboxSelection: true },
      );
      const all = () =>
        root(grid).querySelector('[part="header"] [role="checkbox"]') as HTMLElement;
      expect(all().getAttribute('aria-checked')).to.equal('false');
      grid.selectAll();
      // One block is loaded: its hundred rows are what "all" can name.
      expect(grid.selectedCount).to.equal(100);
      expect(grid.selectedRowIds[99]).to.equal('r99');
      expect(all().getAttribute('aria-checked')).to.equal('mixed');
      // Activating the checkbox while anything is selected clears.
      all().click();
      expect(grid.selectedCount).to.equal(0);
      expect(all().getAttribute('aria-checked')).to.equal('false');
      all().click();
      expect(grid.selectedCount).to.equal(100);
      await scrollToTop(grid, 32 * 310);
      await settle(grid, server);
      grid.focusCell(315, 'name');
      press(grid, 'a', { ctrlKey: true });
      expect(grid.selectedCount).to.equal(200);
      grid.clearSelection();

      // A result that is loaded whole can be selected whole.
      grid.filters = { n: { kind: 'number', op: 'lt', value: 40 } };
      await settle(grid, server);
      expect(grid.rowCount).to.equal(40);
      grid.selectAll();
      expect(grid.selectedCount).to.equal(40);
      expect(all().getAttribute('aria-checked')).to.equal('true');
      await expect(grid).to.be.accessible();
    });

    it('extends a row selection only over loaded rows', async () => {
      const { grid, server } = await remoteGrid({ total: 5000 }, { selectionMode: 'multiple' });
      (cell(grid, 1, 1) as HTMLElement).click();
      await scrollToTop(grid, 32 * 395);
      await settle(grid, server);
      cell(grid, 402, 1)?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }),
      );
      // Rows 1..99 and 300..402 are loaded (blocks 0, 3 and 4); the rows between have no ids.
      const ids = grid.selectedRowIds;
      expect(ids.length).to.equal(99 + 103);
      expect(ids).to.include('r99').and.include('r300').and.include('r402');
      expect(ids).to.not.include('r100').and.not.include('r403');
    });
  });

  describe('ten million rows and unknown length', () => {
    it('scrolls a declared ten million rows with a bounded DOM', async function () {
      this.timeout(60000);
      const total = 10_000_000;
      const { grid, server } = await remoteGrid({ total, latency: 10 });
      expect(grid.rowCount).to.equal(total);
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(total + 1));
      const body = root(grid).querySelector('[part="body"]') as HTMLElement;
      expect(body.getBoundingClientRect().height).to.be.at.most(8_000_000);
      const el = viewport(grid);

      // The very end.
      await scrollToTop(grid, el.scrollHeight);
      await settle(grid, server);
      expect(rowTexts(grid, total - 1)).to.deep.equal(expected(item(total - 1)));
      expect(row(grid, total - 1)?.getAttribute('aria-rowindex')).to.equal(String(total + 1));
      expect(rows(grid).length).to.be.lessThan(40);
      expectRendered(grid, server);

      // Somewhere in the middle, by index and by the keyboard.
      grid.scrollToRow(6_543_210);
      await settle(grid, server);
      expect(rowTexts(grid, 6_543_210)).to.deep.equal(expected(item(6_543_210)));
      grid.focusCell(6_543_210, 'city');
      for (let step = 0; step < 30; step++) press(grid, 'ArrowDown');
      await settle(grid, server);
      expect(grid.activeCell?.rowIndex).to.equal(6_543_240);
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(item(6_543_240).city);
      expectRendered(grid, server);

      // Sorted by the server.
      grid.sort = [{ column: 'n', direction: 'desc' }];
      await settle(grid, server);
      expect(rowTexts(grid, 6_543_240)).to.deep.equal(expected(item(total - 1 - 6_543_240)));
      // The active cell keeps its position; the row that is there now is another one.
      expect(grid.activeCell).to.deep.equal({
        rowIndex: 6_543_240,
        rowId: `r${total - 1 - 6_543_240}`,
        columnId: 'city',
      });

      // Selecting everything and reading the ids touch loaded rows only.
      grid.selectionMode = 'multiple';
      const started = performance.now();
      grid.selectAll();
      const ids = grid.getRowIds();
      const csv = await (await grid.exportCsv()).text();
      expect(performance.now() - started).to.be.lessThan(5000);
      expect(grid.selectedCount).to.equal(ids.length);
      expect(ids.length).to.be.greaterThan(0).and.at.most(5000);
      expect(csv.trim().split('\n').length).to.equal(ids.length + 1);
      // Requests stayed proportional to what was looked at.
      expect(server.requests.length).to.be.lessThan(20);
      expect(rows(grid).length).to.be.lessThan(40);
    });

    it('grows while the server has more and stops where it ends', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const server = new FakeServer(grid, { total: 260, silentCount: true });
      grid.remote = {};
      expect(grid.remote).to.deep.equal({
        rowCount: null,
        blockSize: 100,
        maxBlocks: 50,
        debounce: 60,
        timeout: 30000,
      });
      await grid.whenIdle();
      // One row that asks for more, and no count for assistive technology yet.
      expect(grid.rowCount).to.equal(1);
      expect(grid.getAttribute('aria-rowcount')).to.equal('-1');
      await settle(grid, server);
      expect(grid.rowCount).to.equal(101);
      expect(grid.getAttribute('aria-rowcount')).to.equal('-1');
      expect(server.requests.length).to.equal(1);
      expectRendered(grid, server);

      const el = viewport(grid);
      await scrollToTop(grid, el.scrollHeight);
      await settle(grid, server);
      expect(grid.rowCount).to.equal(201);
      await scrollToTop(grid, el.scrollHeight);
      await settle(grid, server);
      // The third block came short: that is the end.
      expect(grid.rowCount).to.equal(260);
      expect(grid.getAttribute('aria-rowcount')).to.equal('261');
      expect(server.requests.map((request) => [request.startRow, request.endRow])).to.deep.equal([
        [0, 100],
        [100, 200],
        [200, 300],
      ]);
      await scrollToTop(grid, el.scrollHeight);
      await settle(grid, server);
      expect(rowTexts(grid, 259)).to.deep.equal(expected(item(259)));
      expect(server.requests.length).to.equal(3);
      expectRendered(grid, server);

      // The keyboard reaches the end the same way.
      grid.refreshRows();
      grid.sort = [{ column: 'n', direction: 'desc' }];
      await settle(grid, server);
      grid.focusCell(0, 'id');
      for (let i = 0; i < 6; i++) {
        press(grid, 'End', { ctrlKey: true });
        await settle(grid, server);
      }
      expect(grid.activeCell?.rowIndex).to.equal(259);
      expect((root(grid).activeElement as HTMLElement).textContent).to.equal(String(item(0).qty));
    });

    it('keeps the rows in view where they are when the table turns out longer', async function () {
      this.timeout(20000);
      const { grid, server } = await remoteGrid({ total: 1_000_000 });
      const el = viewport(grid);
      // The middle of a scaled scroll range, assigned from outside.
      await scrollToTop(grid, Math.round(el.scrollHeight / 2));
      await settle(grid, server);
      const first = rows(grid)[4];
      const index = Number(first.getAttribute('aria-rowindex')) - 2;
      const before = first.getBoundingClientRect().top;
      expect(index).to.be.greaterThan(400_000);
      // The next answer reports a longer table.
      server.options.total = 1_300_000;
      grid.refreshRows();
      await settle(grid, server);
      expect(grid.rowCount).to.equal(1_300_000);
      expect(grid.getAttribute('aria-rowcount')).to.equal('1300001');
      const after = row(grid, index) as HTMLElement;
      expect(after === null).to.equal(false);
      expect(Math.abs(after.getBoundingClientRect().top - before)).to.be.at.most(1);
      expectRendered(grid, server);
    });

    it('shows the empty state when an unknown result turns out empty, and takes a stated count', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const server = new FakeServer(grid, { total: 0, silentCount: true });
      grid.remote = { rowCount: null };
      await settle(grid, server);
      expect(grid.rowCount).to.equal(0);
      expect(grid.getAttribute('aria-rowcount')).to.equal('1');
      expect(root(grid).querySelector('[part="empty"]')).to.not.equal(null);

      const stated = await mount({ columns, rowId: 'id' });
      const counting = new FakeServer(stated, { total: 777 });
      stated.remote = { rowCount: null };
      await settle(stated, counting);
      // The first answer said how many rows there are.
      expect(stated.rowCount).to.equal(777);
      expect(stated.getAttribute('aria-rowcount')).to.equal('778');
    });
  });

  describe('with the other features', () => {
    it('copies and exports the loaded rows of what is selected', async () => {
      const { grid, server } = await remoteGrid({ total: 5000 });
      await scrollToTop(grid, 32 * 1010);
      await settle(grid, server);
      // Blocks 0 and 10 are loaded.
      const csv = await (await grid.exportCsv()).text();
      const lines = csv.trim().split(/\r?\n/);
      expect(lines.length).to.equal(201);
      expect(lines[0]).to.equal('ID,N,Name,City,Qty');
      expect(lines[1]).to.equal(`r0,0,${item(0).name},${item(0).city},${item(0).qty}`);
      expect(lines[101]).to.equal(
        `r1000,1000,${item(1000).name},${item(1000).city},${item(1000).qty}`,
      );

      // A range that reaches into rows that are not loaded.
      grid.ranges = [{ startRow: 98, endRow: 1001, startColumn: 'id', endColumn: 'n' }];
      const copied = await grid.copy();
      expect(copied.text.split('\n')).to.deep.equal([
        'r98\t98',
        'r99\t99',
        'r1000\t1000',
        'r1001\t1001',
      ]);
      expect(copied.rowCount).to.equal(4);
      const xlsx = await grid.exportXlsx({ scope: 'range' });
      expect(xlsx.size).to.be.greaterThan(0);
    });

    it('fires the edit event for loaded rows and writes into the rows the page gave', async () => {
      const editable = columns.map((col) => (col.id === 'name' ? { ...col, editable: true } : col));
      const grid = await mount({ columns: editable, rowId: 'id' });
      const given: Item[] = [];
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const request = (event as CustomEvent<AeGridRowsRequestEventDetail>).detail;
        const out: Item[] = [];
        for (let i = request.startRow; i < request.endRow; i++) out.push(item(i));
        given.push(...out);
        setTimeout(() => grid.provideRows(request.requestId, { rows: out }), 30);
      });
      grid.remote = { rowCount: 400 };
      await grid.whenIdle();
      // A row that is not loaded cannot be edited.
      expect(grid.startEditing(1, 'name')).to.equal(false);
      await wait(60);
      await grid.whenIdle();

      const edits: AeGridCellEditEventDetail[] = [];
      grid.addEventListener('ae-grid-cell-edit', (event) =>
        edits.push((event as CustomEvent<AeGridCellEditEventDetail>).detail),
      );
      expect(grid.startEditing(1, 'name')).to.equal(true);
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = 'Edited';
      press(grid, 'Enter');
      expect(edits.length).to.equal(1);
      expect(edits[0]).to.include({
        rowId: 'r1',
        rowIndex: 1,
        columnId: 'name',
        oldValue: item(1).name,
        newValue: 'Edited',
        source: 'user',
      });
      // `request` mode: the page owns the data.
      expect(given[1].name).to.equal(item(1).name);

      grid.editMode = 'apply';
      expect(grid.startEditing(2, 'name')).to.equal(true);
      (root(grid).querySelector('[part="editor-input"]') as HTMLInputElement).value = 'Applied';
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(given[2].name).to.equal('Applied');
      expect(grid.getCellElement(2, 'name')?.textContent).to.equal('Applied');
      expect(grid.undo()).to.equal(true);
      expect(given[2].name).to.equal(item(2).name);
      // Another server view: the history belonged to the rows that are gone.
      grid.applyEdits([{ rowId: 'r3', columnId: 'name', value: 'Again' }]);
      expect(given[3].name).to.equal('Again');
      grid.sort = [{ column: 'n', direction: 'desc' }];
      await grid.whenIdle();
      expect(grid.undo()).to.equal(false);
    });

    it('asks the page for set-filter values', async () => {
      const { grid, server } = await remoteGrid({ total: 2000 });
      const asked: AeGridFilterValuesRequestEventDetail[] = [];
      grid.addEventListener('ae-grid-filter-values-request', (event) => {
        const detail = (event as CustomEvent<AeGridFilterValuesRequestEventDetail>).detail;
        asked.push(detail);
        setTimeout(() => {
          grid.provideFilterValues(detail.requestId, {
            values: [...CITIES, null],
            counts: [5, 4, 3, 2, 1],
          });
        }, 10);
      });
      grid.openColumnFilter('city');
      const mode = root(grid).querySelector('[part="filter-panel"] select') as HTMLSelectElement;
      mode.value = 'values';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(40);
      await grid.whenIdle();
      expect(asked.length).to.equal(1);
      expect(asked[0]).to.include({ columnId: 'city', field: 'city', quickFilter: '' });
      expect(asked[0].limit).to.be.greaterThan(10);
      const options = [...root(grid).querySelectorAll('[part="list-option"]')].map(
        (el) => el.textContent ?? '',
      );
      expect(options.length).to.equal(6);
      expect(options[0]).to.contain('(Blanks)');
      for (const city of CITIES) expect(options.some((text) => text.includes(city))).to.equal(true);
      expect(options.find((text) => text.includes('Oslo'))).to.contain('5');
      // An outdated or unknown request is refused.
      expect(grid.provideFilterValues(asked[0].requestId, { values: [] })).to.equal(false);
      expect(grid.provideFilterValues(123456, { values: [] })).to.equal(false);
      grid.closePopups();
      await settle(grid, server);
    });

    it('keeps column moves, hides and pins working on rows that come and go', async () => {
      const { grid, server } = await remoteGrid({ total: 3000 });
      grid.setColumnPin('city', 'left');
      grid.setColumnVisible('qty', false);
      grid.moveColumn('name', 0);
      await settle(grid, server);
      expect(headerCells(grid).map((el) => el.textContent)).to.deep.equal([
        'City',
        'Name',
        'ID',
        'N',
      ]);
      await scrollToTop(grid, 32 * 1505);
      // Placeholders have the new layout too.
      expect(row(grid, 1505)?.querySelectorAll('[role="gridcell"]').length).to.equal(4);
      await settle(grid, server);
      const shown = [...(row(grid, 1505) as HTMLElement).querySelectorAll('[role="gridcell"]')]
        .sort(
          (a, b) =>
            Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
        )
        .map((el) => el.textContent);
      const want = item(1505);
      expect(shown).to.deep.equal([want.city, want.name, want.id, '1505']);
      const view = grid.view;
      expect(view.pinned).to.deep.equal({ left: ['city'], right: [] });
      expect(view.hidden).to.deep.equal(['qty']);
      // No request was repeated for it: the server view did not change.
      expect(server.requests.length).to.equal(2);
    });

    it('extends a cell range over rows that are not loaded and copies what is', async () => {
      const { grid, server } = await remoteGrid(
        { total: 5000, latency: 40 },
        { remote: { rowCount: 5000, blockSize: 20, debounce: 0 } },
      );
      grid.focusCell(15, 'n');
      for (let step = 0; step < 8; step++) press(grid, 'ArrowDown', { shiftKey: true });
      press(grid, 'ArrowRight', { shiftKey: true });
      expect(grid.ranges).to.deep.equal([
        { startRow: 15, endRow: 23, startColumn: 'n', endColumn: 'name' },
      ]);
      // Rows 20 to 23 are still on their way: the range is there, their cells are busy.
      const waiting = grid.getCellElement(22, 'n') as HTMLElement;
      expect(waiting.getAttribute('aria-busy')).to.equal('true');
      expect(waiting.getAttribute('aria-selected')).to.equal('true');
      expect(root(grid).querySelectorAll('[part="range"]').length).to.equal(1);
      const early = await grid.copy();
      expect(early.rowCount).to.equal(5);
      await settle(grid, server);
      expect(waiting.getAttribute('aria-busy')).to.equal(null);
      const copied = await grid.copy();
      const want: string[] = [];
      for (let i = 15; i <= 23; i++) want.push(`${i}\t${item(i).name}`);
      expect(copied.text.split('\n')).to.deep.equal(want);
      // All cells: a range over every row, whatever is loaded.
      press(grid, 'a', { ctrlKey: true });
      expect(grid.ranges[0]).to.include({ startRow: 0, endRow: 4999 });
      expect((await grid.copy()).rowCount).to.equal(server.requests.length * 20);
    });

    it('ignores grouping, which the server would have to do', async () => {
      const { grid, server } = await remoteGrid({ total: 300 }, { group: [{ column: 'city' }] });
      expect(grid.getAttribute('role')).to.equal('grid');
      expect(grid.rowCount).to.equal(300);
      expect(grid.getRowKind(0)).to.equal('data');
      expectRendered(grid, server);
    });
  });

  describe('input that is not what it should be', () => {
    it('clamps and ignores bad settings', async () => {
      const grid = await mount({ columns, rowId: 'id', data: [{ id: 'local', n: 1 }] });
      for (const bad of ['yes', 7, [1], true]) {
        grid.remote = bad as never;
        expect(grid.remote).to.equal(null);
      }
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(1);
      grid.remote = {
        rowCount: -5,
        blockSize: 1e9,
        maxBlocks: 'many',
        debounce: Infinity,
      } as never;
      expect(grid.remote).to.deep.equal({
        rowCount: null,
        blockSize: 1000,
        maxBlocks: 50,
        debounce: 60,
        timeout: 30000,
      });
      grid.remote = { rowCount: 1e30, blockSize: 0, maxBlocks: 1, debounce: -1 };
      expect(grid.remote).to.deep.equal({
        rowCount: 4294967295,
        blockSize: 10,
        maxBlocks: 4,
        debounce: 0,
        timeout: 30000,
      });
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(4294967295);
      expect(rows(grid).length).to.be.lessThan(40);
      // Back to local rows.
      grid.remote = null;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(1);
      expect(grid.getCellElement(0, 'id')?.textContent).to.equal('local');
      expect(grid.refreshRows()).to.equal(undefined);
      expect(grid.provideRows(1, { rows: [] })).to.equal(false);
    });

    it('survives answers that are not what was asked for', async () => {
      const grid = await mount({ columns, rowId: 'id' });
      const requests: AeGridRowsRequestEventDetail[] = [];
      grid.addEventListener('ae-grid-rows-request', (event) =>
        requests.push((event as CustomEvent<AeGridRowsRequestEventDetail>).detail),
      );
      grid.remote = { rowCount: 1000, blockSize: 20, debounce: 0 };
      await grid.whenIdle();
      await Promise.resolve();
      const many: unknown[] = [];
      for (let i = 0; i < 5000; i++) many.push(i % 3 === 0 ? null : i % 3 === 1 ? 'text' : item(i));
      expect(
        grid.provideRows(requests[0].requestId, { rows: many, rowCount: NaN } as never),
      ).to.equal(true);
      await grid.whenIdle();
      // Twenty rows were taken; what is not an object shows empty; the count stays.
      expect(grid.rowCount).to.equal(1000);
      expect(grid.getCellElement(2, 'id')?.textContent).to.equal('r2');
      expect(grid.getCellElement(0, 'id')?.textContent).to.equal('');
      expect(row(grid, 0)?.getAttribute('aria-busy')).to.equal(null);
      expect(grid.provideRows('1' as never, { rows: [] })).to.equal(false);
      expect(grid.provideRows(undefined as never, undefined as never)).to.equal(false);
      expect(grid.failRows(null as never, {} as never)).to.equal(false);
      // Markup in a row or in a failure message is text.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      viewport(grid).scrollTop = 32 * 500;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      await Promise.resolve();
      const next = requests[requests.length - 1];
      expect(next.startRow).to.equal(500);
      grid.failRows(next.requestId, '<img src=x onerror=alert(1)>'.repeat(100));
      await grid.whenIdle();
      const message = root(grid).querySelector('[part="row-error"]') as HTMLElement;
      expect(message.querySelector('img')).to.equal(null);
      expect(message.textContent?.length).to.be.lessThan(400);
    });
  });

  describe('accessibility', () => {
    it('passes axe while loading and when loaded', async () => {
      const grid = await mount({
        columns,
        rowId: 'id',
        selectionMode: 'multiple',
        checkboxSelection: true,
      });
      const server = new FakeServer(grid, { total: 5000, latency: 300 });
      grid.remote = { rowCount: 5000 };
      await grid.whenIdle();
      expect(row(grid, 0)?.getAttribute('aria-busy')).to.equal('true');
      await expect(grid).to.be.accessible();
      await settle(grid, server);
      expect(grid.getAttribute('role')).to.equal('grid');
      await expect(grid).to.be.accessible();
    });
  });
});
