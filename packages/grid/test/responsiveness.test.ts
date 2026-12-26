import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { mount, root } from './helpers';
import { media, pause } from './input';

const announcer = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null;

/** Record every text the live region is given from now on; returns the list and how to stop. */
function announcements(): { said: string[]; stop(): void } {
  const said: string[] = [];
  const observer = new MutationObserver((records) => {
    const region = announcer();
    for (const record of records) {
      if (!region || !region.contains(record.target)) continue;
      for (const node of record.addedNodes) if (node.textContent) said.push(node.textContent);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return { said, stop: () => observer.disconnect() };
}
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const busy = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="busy"]');
const rowText = (grid: AeGrid, row: number, column: string) =>
  (grid.getCellElement(row, column) as HTMLElement).textContent ?? '';

const FIRST = ['Anna', 'Björn', 'Chloé', 'Dmitri', 'Elena', 'Farid', 'Grace', 'Hiro', 'Ines'];
const LAST = ['Andersson', 'Baker', 'Costa', 'Dubois', 'Eriksen', 'Fischer', 'García', 'Haddad'];

/** A deterministic pseudo-random sequence in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
}

interface Order {
  id: number;
  customer: string;
  price: number;
  qty: number;
  ordered: string;
}

/** A table shaped like application data: row objects with names, prices, quantities and dates. */
function orders(count: number): Order[] {
  const next = random(20240607);
  const rows: Order[] = [];
  for (let i = 0; i < count; i++) {
    rows[i] = {
      id: i,
      customer: `${FIRST[(next() * FIRST.length) | 0]} ${LAST[(next() * LAST.length) | 0]} ${(next() * 90000) | 0}`,
      price: Math.round(next() * 1e6) / 100,
      qty: (next() * 500) | 0,
      ordered: new Date(1.6e12 + next() * 1e11).toISOString().slice(0, 10),
    };
  }
  return rows;
}

const orderColumns: AeGridColumn[] = [
  { id: 'id', type: 'number', width: 90 },
  { id: 'customer', header: 'Customer', width: 220 },
  { id: 'price', header: 'Price', type: 'number', width: 120 },
  { id: 'qty', header: 'Qty', type: 'number', width: 80 },
  { id: 'ordered', header: 'Ordered', type: 'date', width: 140 },
];

/**
 * Counts how many rows are read without the event loop getting a turn. Rows are objects whose
 * `price` and `customer` are accessors; a message-channel ping marks every turn of the loop.
 */
function countedRows(count: number) {
  const price = new Float64Array(count);
  const next = random(99);
  for (let i = 0; i < count; i++) price[i] = Math.round(next() * 1e6) / 100;
  const stats = { reads: 0, burst: 0, maxBurst: 0, turn: 0, lastTurn: -1, work: 0 };
  const read = () => {
    stats.reads++;
    // A read costs a little, as reading a real row does, so that how many rows fit into one
    // stretch of work does not depend on how fast an empty accessor is.
    let work = stats.work;
    for (let k = 0; k < 150; k++) work = (work * 31 + k) | 0;
    stats.work = work;
    if (stats.lastTurn !== stats.turn) {
      stats.lastTurn = stats.turn;
      stats.burst = 0;
    }
    if (++stats.burst > stats.maxBurst) stats.maxBurst = stats.burst;
  };
  class Row {
    constructor(readonly id: number) {}
    get price(): number {
      read();
      return price[this.id];
    }
    get customer(): string {
      read();
      return `Customer ${(this.id * 7919) % count}`;
    }
  }
  const rows: Row[] = [];
  for (let i = 0; i < count; i++) rows[i] = new Row(i);
  const channel = new MessageChannel();
  let running = true;
  channel.port1.onmessage = () => {
    stats.turn++;
    if (running) channel.port2.postMessage(0);
  };
  channel.port2.postMessage(0);
  return {
    rows,
    price,
    stats,
    reset() {
      stats.reads = stats.burst = stats.maxBurst = 0;
    },
    stop() {
      running = false;
      channel.port1.close();
    },
  };
}

/**
 * Most rows that may be read in one turn of the event loop. Slices are sized by time, so the
 * number depends on the machine; what was wrong before is the whole column in one turn.
 */
const SLICED = 500_000;

const countedColumns: AeGridColumn[] = [
  { id: 'id', type: 'number', width: 100 },
  { id: 'price', type: 'number', width: 140, editable: true },
  { id: 'customer', width: 240 },
];

describe('ae-grid responsiveness', () => {
  describe('busy indicator', () => {
    it('shows after a moment while the Worker sorts one million rows, without moving anything', async function () {
      this.timeout(120000);
      const grid = await mount({ columns: orderColumns, data: orders(1_000_000) });
      const { said, stop } = announcements();
      const firstRow = () =>
        (
          root(grid).querySelector('[part="body"] [role="row"]') as HTMLElement
        ).getBoundingClientRect();
      const before = { grid: grid.getBoundingClientRect(), row: firstRow() };

      const started = performance.now();
      grid.sort = [{ column: 'customer', direction: 'asc' }];
      await grid.updateComplete;
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      // Not at once: an operation that is over quickly shows nothing.
      expect(busy(grid)).to.equal(null);
      let shownAt = -1;
      while (grid.hasAttribute('aria-busy')) {
        if (shownAt < 0 && busy(grid)) {
          shownAt = performance.now() - started;
          break;
        }
        await frame();
      }
      expect(shownAt, 'the sort of one million texts takes longer than the delay').to.be.at.least(
        150,
      );
      const indicator = busy(grid) as HTMLElement;
      expect(indicator.getAttribute('aria-hidden')).to.equal('true');
      const label = indicator.querySelector('[part="busy-label"]') as HTMLElement;
      expect(label.textContent).to.equal('Working…');
      const style = getComputedStyle(indicator);
      expect(style.position).to.equal('absolute');
      expect(style.pointerEvents).to.equal('none');
      expect(getComputedStyle(indicator, '::before').animationName).to.equal('ae-grid-busy');
      // It lies over the first rows, below the header, and nothing has moved.
      const header = (
        root(grid).querySelector('[part="header"]') as HTMLElement
      ).getBoundingClientRect();
      const box = indicator.getBoundingClientRect();
      expect(Math.abs(box.top - header.bottom)).to.be.at.most(1);
      expect(box.height).to.be.at.most(4);
      const during = { grid: grid.getBoundingClientRect(), row: firstRow() };
      expect([during.grid.width, during.grid.height]).to.deep.equal([
        before.grid.width,
        before.grid.height,
      ]);
      expect([during.row.top, during.row.left, during.row.height]).to.deep.equal([
        before.row.top,
        before.row.left,
        before.row.height,
      ]);
      await expect(grid).to.be.accessible();

      await grid.whenIdle();
      expect(busy(grid)).to.equal(null);
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
      await pause(50);
      stop();
      // Said once, politely, and followed by the result.
      expect((announcer() as HTMLElement).getAttribute('aria-live')).to.equal('polite');
      expect(said.filter((text) => text === 'Working, please wait').length).to.equal(1);
      expect(said[said.length - 1]).to.equal('Sorted by Customer ascending');
      // The rows are sorted (natural order of the text).
      const first = rowText(grid, 0, 'customer');
      expect(first.startsWith('Anna Andersson')).to.equal(true);

      // The same sort again is quick: the indicator never appears before the delay has passed.
      let early = 0;
      const watch = new MutationObserver(() => {
        if (busy(grid) && performance.now() - again < 150) early++;
      });
      watch.observe(root(grid), { childList: true, subtree: true });
      const again = performance.now();
      grid.sort = [{ column: 'customer', direction: 'desc' }];
      await grid.whenIdle();
      watch.disconnect();
      expect(early).to.equal(0);
      expect(busy(grid)).to.equal(null);
    });

    it('sits under a header with column groups and a filter row', async function () {
      this.timeout(60000);
      const grid = await mount({
        columns: orderColumns,
        columnGroups: [{ id: 'order', header: 'Order', children: ['price', 'qty', 'ordered'] }],
        filterRow: true,
        data: orders(400_000),
      });
      const header = root(grid).querySelector('[part="header"]') as HTMLElement;
      expect(root(grid).querySelectorAll('[part~="header-group-row"]').length).to.equal(1);
      grid.sort = [{ column: 'customer', direction: 'asc' }];
      let top = -1;
      let bottom = -2;
      let rows = 0;
      let filters = 0;
      while (grid.hasAttribute('aria-busy') || grid.isUpdatePending) {
        const indicator = busy(grid);
        if (indicator && top < 0) {
          top = indicator.getBoundingClientRect().top;
          bottom = header.getBoundingClientRect().bottom;
          rows = header.querySelectorAll('[role="row"]').length;
          filters = header.querySelectorAll('[part~="filter-cell"]').length;
        }
        await frame();
      }
      // A group row and the column row with its filter inputs: the bar is below all of it.
      expect(rows).to.equal(2);
      expect(filters).to.be.greaterThan(0);
      expect(bottom - header.getBoundingClientRect().top).to.be.greaterThan(80);
      expect(Math.abs(top - bottom)).to.be.at.most(1);
    });

    it('stays away for small data and for the loading state, and takes its text from messages', async function () {
      this.timeout(60000);
      const small = await mount({ columns: orderColumns, data: orders(2000) });
      let seen = 0;
      const watch = new MutationObserver(() => {
        if (busy(small)) seen++;
      });
      watch.observe(root(small), { childList: true, subtree: true });
      small.sort = [{ column: 'customer', direction: 'asc' }];
      small.quickFilter = 'anna';
      await small.whenIdle();
      await pause(250);
      // `loading` has its own overlay: no second indicator.
      small.loading = true;
      await small.whenIdle();
      await pause(250);
      expect(small.getAttribute('aria-busy')).to.equal('true');
      watch.disconnect();
      expect(seen).to.equal(0);
      small.remove();

      const grid = await mount({
        columns: orderColumns,
        data: orders(400_000),
        messages: { working: 'Arbeitet…', workingAnnounce: 'Bitte warten' },
      });
      grid.sort = [{ column: 'customer', direction: 'asc' }];
      let label = '';
      let live = '';
      while (grid.hasAttribute('aria-busy') || grid.isUpdatePending) {
        const indicator = busy(grid);
        if (indicator && !label) {
          label = indicator.textContent ?? '';
          live = (announcer() as HTMLElement).textContent ?? '';
        }
        await frame();
      }
      expect(label).to.equal('Arbeitet…');
      expect(live).to.equal('Bitte warten');
      expect(busy(grid)).to.equal(null);
    });

    it('does not animate when reduced motion is asked for', async function () {
      this.timeout(60000);
      await media({ reducedMotion: 'reduce' });
      try {
        expect(matchMedia('(prefers-reduced-motion: reduce)').matches).to.equal(true);
        const grid = await mount({ columns: orderColumns, data: orders(400_000) });
        grid.sort = [{ column: 'customer', direction: 'asc' }];
        let animation = '';
        let width = 0;
        let full = 0;
        while (grid.hasAttribute('aria-busy') || grid.isUpdatePending) {
          const indicator = busy(grid);
          if (indicator && !animation) {
            const bar = getComputedStyle(indicator, '::before');
            animation = bar.animationName;
            width = parseFloat(bar.width);
            full = indicator.getBoundingClientRect().width;
          }
          await frame();
        }
        // Still a sign of work (the whole bar), but nothing moves.
        expect(animation).to.equal('none');
        expect(Math.abs(width - full)).to.be.at.most(1);
      } finally {
        await media({});
      }
    });
  });

  describe('main-thread work around Worker operations', () => {
    it('reads a number column of one million rows in slices before sorting it', async function () {
      this.timeout(120000);
      const counted = countedRows(1_000_000);
      try {
        const grid = await mount({ columns: countedColumns, data: counted.rows });
        counted.reset();
        grid.sort = [{ column: 'price', direction: 'desc' }];
        await grid.whenIdle();
        // Every row was read, but never a large part of them in one turn of the event loop
        // (before, building the request read all one million rows in one task).
        expect(counted.stats.reads).to.be.at.least(1_000_000);
        expect(counted.stats.maxBurst).to.be.at.most(SLICED);

        // The result is the reference order.
        const order = Array.from({ length: 1_000_000 }, (_, i) => i).sort(
          (a, b) => counted.price[b] - counted.price[a] || a - b,
        );
        for (const row of [0, 1, 2, 3]) {
          expect(rowText(grid, row, 'id').replace(/\D/g, '')).to.equal(String(order[row]));
        }
        grid.scrollToRow(999_999);
        await grid.whenIdle();
        expect(rowText(grid, 999_999, 'id').replace(/\D/g, '')).to.equal(String(order[999_999]));

        // Sorting again reads nothing: the keys are kept (in the Worker).
        counted.reset();
        grid.sort = [{ column: 'price', direction: 'asc' }];
        await grid.whenIdle();
        expect(counted.stats.reads).to.be.lessThan(1000);

        // Text is handed over in slices as well.
        counted.reset();
        grid.sort = [{ column: 'customer', direction: 'asc' }];
        await grid.whenIdle();
        expect(counted.stats.reads).to.be.at.least(1_000_000);
        expect(counted.stats.maxBurst).to.be.at.most(SLICED);
        // And so are the keys of a number filter.
        grid.sort = [];
        grid.data = counted.rows.slice();
        await grid.whenIdle();
        counted.reset();
        grid.filters = { price: { kind: 'number', op: 'gt', value: 9990 } };
        await grid.whenIdle();
        expect(counted.stats.reads).to.be.at.least(1_000_000);
        expect(counted.stats.maxBurst).to.be.at.most(SLICED);
        let reference = 0;
        for (let i = 0; i < counted.price.length; i++) if (counted.price[i] > 9990) reference++;
        expect(grid.rowCount).to.equal(reference);
      } finally {
        counted.stop();
      }
    });

    it('ranks integers beyond 2^53 exactly after reading the column in slices', async function () {
      this.timeout(60000);
      const count = 120_000;
      const base = 9007199254740992n; // 2^53
      const exact = new Map<number, bigint | string>([
        [17, base + 3n],
        [40_000, base + 1n],
        [77_777, (base + 2n).toString()],
        [119_999, base + 4n],
        [5, -(base + 1n)],
        [6, -(base + 2n)],
      ]);
      const data = Array.from({ length: count }, (_, i) => ({
        id: i,
        amount: exact.get(i) ?? (i * 7919) % 100_000,
        qty: (i * 31) % 500,
      }));
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'amount', type: 'number' },
          { id: 'qty', type: 'number', aggregate: 'sum' },
        ],
        data,
      });
      const ids = (rows: number[]) =>
        rows.map((row) => rowText(grid, row, 'id').replace(/\D/g, ''));
      grid.sort = [{ column: 'amount', direction: 'desc' }];
      await grid.updateComplete;
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      await grid.whenIdle();
      // As doubles 2^53+1 … 2^53+4 collapse to two values; the order must be the exact one.
      expect(ids([0, 1, 2, 3])).to.deep.equal(['119999', '17', '77777', '40000']);
      grid.sort = [{ column: 'amount', direction: 'asc' }];
      await grid.whenIdle();
      expect(ids([0, 1])).to.deep.equal(['6', '5']);
      // An exact filter on the column, first asked of new data (nothing is cached).
      grid.sort = [];
      grid.data = data.slice();
      await grid.whenIdle();
      grid.filters = { amount: { kind: 'number', op: 'gt', value: '9007199254740994' } };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(2);
      expect(ids([0, 1])).to.deep.equal(['17', '119999']);

      // Grouping with an aggregate asks the same question of its columns.
      grid.filters = {};
      grid.data = data.slice();
      await grid.whenIdle();
      grid.group = [{ column: 'qty' }];
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(500);
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
    });

    it('keeps the result right when cells, the sort or the data change while a column is read', async function () {
      this.timeout(120000);
      const count = 300_000;
      const price = new Float64Array(count);
      const next = random(7);
      for (let i = 0; i < count; i++) price[i] = Math.round(next() * 1e6) / 100;
      const make = () =>
        Array.from({ length: count }, (_, i) => ({ id: i, price: price[i], qty: i % 97 }));
      const data = make();
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'price', type: 'number', editable: true },
          { id: 'qty', type: 'number' },
        ],
        data,
        rowId: 'id',
        editMode: 'apply',
      });
      const firstId = () => rowText(grid, 0, 'id').replace(/\D/g, '');

      // A cell written while the column is being read: the sort sees the new value.
      grid.sort = [{ column: 'price', direction: 'desc' }];
      await grid.updateComplete;
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      const result = grid.applyEdits([{ rowId: 5, columnId: 'price', value: 1e9 }]);
      expect(result.applied).to.equal(1);
      await grid.whenIdle();
      expect(firstId()).to.equal('5');
      expect(data[5].price).to.equal(1e9);

      // A second sort that replaces the first while its column is being read.
      const fresh = make();
      grid.data = fresh;
      grid.sort = [{ column: 'qty', direction: 'desc' }];
      await grid.updateComplete;
      grid.sort = [{ column: 'price', direction: 'asc' }];
      await grid.whenIdle();
      let min = 0;
      for (let i = 1; i < count; i++) if (price[i] < price[min]) min = i;
      expect(firstId()).to.equal(String(min));
      expect(grid.sort).to.deep.equal([{ column: 'price', direction: 'asc' }]);

      // New data while the column of the old data is being read.
      const other = make();
      other[42].price = -1;
      grid.sort = [];
      grid.data = make();
      await grid.whenIdle();
      grid.sort = [{ column: 'price', direction: 'asc' }];
      await grid.updateComplete;
      grid.data = other;
      await grid.whenIdle();
      expect(firstId()).to.equal('42');
      expect(grid.rowCount).to.equal(count);
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
    });

    it('causes no long main-thread task while it sorts and filters one million rows', async function () {
      this.timeout(180000);
      const grid = await mount({ columns: orderColumns, data: orders(1_000_000), rowId: 'id' });
      await pause(300);
      const tasks: number[] = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tasks.push(entry.duration);
      });
      observer.observe({ entryTypes: ['longtask'] });
      // Each change starts in a task of its own, as a click or a key press would.
      const inTask = (change: () => void) =>
        new Promise<void>((resolve) => {
          setTimeout(async () => {
            change();
            await pause(0);
            await grid.whenIdle();
            await pause(60);
            resolve();
          }, 30);
        });
      const steps: Array<() => void> = [
        () => (grid.sort = [{ column: 'price', direction: 'asc' }]),
        () => (grid.sort = [{ column: 'price', direction: 'desc' }]),
        () => (grid.sort = [{ column: 'customer', direction: 'asc' }]),
        () => (grid.sort = [{ column: 'customer', direction: 'desc' }]),
        () => (grid.sort = [{ column: 'ordered', direction: 'asc' }]),
        () => (grid.sort = []),
        () => (grid.quickFilter = 'garcía 42'),
        () => (grid.quickFilter = ''),
        () => (grid.filters = { qty: { kind: 'number', op: 'gt', value: 400 } }),
        () => (grid.getCellElement(-1, 'price') as HTMLElement).click(),
        () => (grid.filters = {}),
        () => (grid.group = [{ column: 'qty' }]),
      ];
      for (const step of steps) await inTask(step);
      observer.disconnect();
      expect(grid.rowCount).to.equal(500);
      // The budget is 50 ms per task, which is what a long task is. The test machine is shared,
      // so one task is allowed to run up to twice that before this fails; the slicing itself is
      // checked without a clock in the tests above.
      const worst = tasks.length ? Math.max(...tasks) : 0;
      expect(worst, `long tasks observed: ${tasks.map(Math.round).join(', ')}`).to.be.lessThan(100);
    });
  });
});
