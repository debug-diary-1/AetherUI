import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFindEventDetail } from '../src/index';
import { mount, root } from './helpers';

/**
 * Find over many rows: a count that is still running is never shown as the number of matches,
 * a search does not format values it cannot match or has seen before, and it counts the cells
 * of calculated columns when they are all there.
 */

const countEl = (grid: AeGrid) => root(grid).querySelector('[part="find-count"]') as HTMLElement;

/** The next `ae-grid-find` that reports a finished search. */
function finished(grid: AeGrid): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.searching) return;
      grid.removeEventListener('ae-grid-find', listener);
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', listener);
  });
}

/**
 * Run `act` while the count for `query` is still running: when the grid turns `aria-busy` for
 * it, which a mutation observer hears before the next slice of the count can run. Waiting a
 * turn of the event loop instead is a race the count can win on a machine whose timers are late.
 */
function whileCounting(grid: AeGrid, query: string, act: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const ended = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.query !== query || detail.searching) return;
      stop();
      reject(new Error(`the count for "${query}" ended before the grid was busy with it`));
    };
    const observer = new MutationObserver(() => {
      if (grid.getAttribute('aria-busy') !== 'true') return;
      stop();
      act();
      resolve();
    });
    const stop = () => {
      observer.disconnect();
      grid.removeEventListener('ae-grid-find', ended);
    };
    grid.addEventListener('ae-grid-find', ended);
    observer.observe(grid, { attributes: true, attributeFilter: ['aria-busy'] });
  });
}

function collect(grid: AeGrid): AeGridFindEventDetail[] {
  const details: AeGridFindEventDetail[] = [];
  grid.addEventListener('ae-grid-find', (event) =>
    details.push((event as CustomEvent<AeGridFindEventDetail>).detail),
  );
  return details;
}

/**
 * A clock that says ten more milliseconds have passed each time it is read: every slice of a
 * count ends at its first look at the clock, so a count over a few thousand rows takes many
 * slices, as one over a million rows does with the real clock.
 */
function fastClock(): () => void {
  const real = performance.now;
  let skew = 0;
  performance.now = function now(this: Performance) {
    skew += 10;
    return real.call(performance) + skew;
  };
  return () => {
    performance.now = real;
  };
}

/** Every text the count of the find bar shows from now on, in order. */
function record(grid: AeGrid): { texts: string[]; stop(): void } {
  const texts: string[] = [];
  const el = countEl(grid);
  const observer = new MutationObserver(() => {
    const text = el.textContent ?? '';
    if (texts.at(-1) !== text) texts.push(text);
  });
  observer.observe(el, { childList: true, characterData: true, subtree: true });
  return { texts, stop: () => observer.disconnect() };
}

// More cells than the grid counts in one go (50,000), so the count runs in slices.
const people = Array.from({ length: 13000 }, (_, i) => ({
  id: i,
  name: `Person ${i} ${i % 3 === 0 ? 'Ada' : 'Bo'}`,
  city: ['Oslo', 'Lima', 'Pune', 'Adana'][i % 4],
  zone: 'north',
}));
const peopleColumns = [
  { id: 'id', type: 'number' as const, width: 80 },
  { id: 'name', width: 180 },
  { id: 'city', width: 120 },
  { id: 'zone', width: 80 },
];
/** Cells of `people` that contain "ada", whatever the case. */
const ADA = people.filter((p) => /ada/i.test(p.name)).length + people.length / 4;

describe('fixes: find over many rows', () => {
  describe('a count that is still running', () => {
    it('is shown as "that many and more", and as the number of matches only when it is', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: peopleColumns, data: people, rowId: 'id' });
      grid.openFind();
      await grid.updateComplete;
      const restore = fastClock();
      const shown = record(grid);
      let detail: AeGridFindEventDetail;
      try {
        const done = finished(grid);
        grid.find = { query: 'ada' };
        detail = await done;
      } finally {
        restore();
      }
      await grid.updateComplete;
      shown.stop();
      expect(detail.matchCount).to.equal(ADA);
      expect(detail.capped).to.equal(false);
      // The count took many slices, and the bar followed it.
      expect(shown.texts.length).to.be.greaterThan(5);
      expect(shown.texts.at(-1)).to.equal(`${ADA.toLocaleString()} matches`);
      // Before the end: "Searching…", then "N+ matches" with N growing. Never "N matches".
      const interim = shown.texts.slice(0, -1);
      const partial = interim.filter((text) => text !== 'Searching…');
      expect(partial.length).to.be.greaterThan(3);
      expect(partial.every((text) => /^[\d,]+\+ matches$/.test(text))).to.equal(true);
      const numbers = partial.map((text) => Number(text.replace(/[^\d]/g, '')));
      expect(numbers).to.deep.equal([...numbers].sort((a, b) => a - b));
      expect(numbers.at(-1)).to.be.at.most(ADA);
    });

    it('says the place of the current match the same way while it runs', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: peopleColumns, data: people, rowId: 'id' });
      grid.openFind();
      await grid.updateComplete;
      const restore = fastClock();
      const shown = record(grid);
      try {
        const done = finished(grid);
        grid.find = { query: 'ada' };
        // To the first match while the count runs.
        grid.findNext();
        await done;
      } finally {
        restore();
      }
      await grid.updateComplete;
      shown.stop();
      expect(shown.texts.at(-1)).to.equal(`1 of ${ADA.toLocaleString()}`);
      const placed = shown.texts.slice(0, -1).filter((text) => text.startsWith('1 of '));
      expect(placed.length).to.be.greaterThan(3);
      expect(placed.every((text) => /^1 of [\d,]+\+$/.test(text))).to.equal(true);
    });

    it('is never an interim one in a small grid, however late the clock is', async () => {
      const few = people.slice(0, 600);
      const grid = await mount({ columns: peopleColumns, data: few, rowId: 'id' });
      grid.openFind();
      await grid.updateComplete;
      const events = collect(grid);
      const restore = fastClock();
      try {
        grid.find = { query: 'ada' };
        const expected = few.filter((p) => /ada/i.test(p.name)).length + few.length / 4;
        expect(countEl(grid).textContent).to.equal(`${expected.toLocaleString()} matches`);
        expect(events.at(-1)).to.deep.include({
          query: 'ada',
          matchCount: expected,
          searching: false,
        });
        expect(events.some((event) => event.searching)).to.equal(false);
      } finally {
        restore();
      }
    });

    it('is given up for a new query, for no query and when the bar is closed with Escape', async function () {
      this.timeout(30000);
      const grid = await mount({ columns: peopleColumns, data: people, rowId: 'id' });
      grid.openFind();
      await grid.updateComplete;
      const events = collect(grid);
      const restore = fastClock();
      const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
      try {
        // A new query while the first is counted: the first never reports an end.
        let done!: Promise<AeGridFindEventDetail>;
        let acted = whileCounting(grid, 'ada', () => {
          done = finished(grid);
          grid.find = { query: 'Lima' };
        });
        expect(grid.hasAttribute('aria-busy')).to.equal(false);
        grid.find = { query: 'ada' };
        await acted;
        const detail = await done;
        expect(detail.query).to.equal('Lima');
        expect(detail.matchCount).to.equal(people.length / 4);
        expect(events.filter((event) => event.query === 'ada' && !event.searching)).to.deep.equal(
          [],
        );
        // No query while one is counted.
        events.length = 0;
        acted = whileCounting(grid, 'Bo', () => {
          grid.find = null;
        });
        expect(grid.hasAttribute('aria-busy')).to.equal(false);
        grid.find = { query: 'Bo' };
        await acted;
        for (let i = 0; i < 20; i++) await turn();
        expect(events.at(-1)).to.deep.include({ query: '', matchCount: 0, searching: false });
        expect(events.filter((event) => event.query === 'Bo' && !event.searching)).to.deep.equal(
          [],
        );
        expect(countEl(grid).textContent).to.equal('');
        // Escape in the bar while one is counted.
        events.length = 0;
        acted = whileCounting(grid, 'Person', () => {
          const field = root(grid).querySelector('[part~="find-input"]') as HTMLInputElement;
          field.focus();
          field.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
          );
        });
        expect(grid.hasAttribute('aria-busy')).to.equal(false);
        grid.find = { query: 'Person' };
        await acted;
        for (let i = 0; i < 20; i++) await turn();
        expect(grid.find).to.equal(null);
        expect(root(grid).querySelector('[part~="find-bar"]')).to.equal(null);
        expect(
          events.filter((event) => event.query === 'Person' && !event.searching),
        ).to.deep.equal([]);
      } finally {
        restore();
      }
    });
  });

  describe('what a search formats', () => {
    const ROWS = 5000;
    const orders = Array.from({ length: ROWS }, (_, i) => ({
      id: i,
      name: `Customer ${i}`,
      // Mostly different amounts, a few of them more than once, and some odd values.
      amount:
        i === 7
          ? 0
          : i === 8
            ? -0
            : i === 9
              ? 'n/a'
              : i === 10
                ? null
                : ((Math.imul(i + 1, 2654435761) >>> 0) % 1_000_000) / 100,
      qty: i % 50,
      share: (i % 200) / 200,
      when:
        i % 2 === 0 ? new Date(Date.UTC(2021, 0, 1 + (i % 300))) : Date.UTC(2021, 0, 1 + (i % 300)),
      paid: i % 3 === 0,
    }));
    const orderColumns = [
      { id: 'id', type: 'number' as const, width: 80 },
      { id: 'name', width: 160 },
      {
        id: 'amount',
        type: 'number' as const,
        format: { kind: 'currency' as const, currency: 'USD' },
        width: 120,
      },
      { id: 'qty', type: 'number' as const, width: 80 },
      { id: 'share', type: 'number' as const, format: { kind: 'percent' as const }, width: 90 },
      { id: 'when', type: 'date' as const, width: 140 },
      { id: 'paid', type: 'boolean' as const, width: 80 },
    ];

    /** Count the numbers and dates the page formats while something runs. */
    function countFormats(): { calls: () => number; restore: () => void } {
      let calls = 0;
      const restores: Array<() => void> = [];
      for (const proto of [Intl.NumberFormat.prototype, Intl.DateTimeFormat.prototype]) {
        const original = Object.getOwnPropertyDescriptor(proto, 'format') as PropertyDescriptor;
        Object.defineProperty(proto, 'format', {
          configurable: true,
          get(this: Intl.NumberFormat) {
            const format = (original.get as () => (value: number) => string).call(this);
            return (value: number) => {
              calls++;
              return format(value);
            };
          },
        });
        restores.push(() => Object.defineProperty(proto, 'format', original));
      }
      return { calls: () => calls, restore: () => restores.forEach((undo) => undo()) };
    }

    /** What each cell of a column shows, read from the grid a screen of rows at a time. */
    async function texts(grid: AeGrid, columnId: string): Promise<string[]> {
      const out: string[] = [];
      let missing = 0;
      for (let row = 0; row < ROWS; row += 8) {
        // The last row of the stretch is brought into view; the seven before it are above it.
        grid.scrollToRow(Math.min(ROWS - 1, row + 7));
        await grid.whenIdle();
        for (let i = row; i < Math.min(ROWS, row + 8); i++) {
          const cell = grid.getCellElement(i, columnId);
          if (!cell) missing++;
          out.push(cell?.textContent ?? '');
        }
      }
      expect(missing).to.equal(0);
      grid.scrollToRow(0);
      await grid.whenIdle();
      return out;
    }

    it('finds the same cells as their texts say, for numbers, dates and yes/no', async function () {
      this.timeout(120000);
      const grid = await mount({ columns: orderColumns, data: orders, rowId: 'id' } as never, {
        width: 900,
        height: 400,
      });
      const shown: Record<string, string[]> = {};
      for (const id of ['amount', 'qty', 'share', 'when', 'paid'])
        shown[id] = await texts(grid, id);
      expect(shown.amount[7]).to.equal('$0.00');
      expect(shown.amount[8]).to.equal('-$0.00');
      expect(shown.amount[9]).to.equal('n/a');
      expect(shown.amount[10]).to.equal('');
      const queries: Array<[string, string[]]> = [
        ['$4', ['amount']],
        ['-$', ['amount']],
        ['n/a', ['amount']],
        ['.5', ['amount', 'share']],
        ['49', ['qty', 'amount']],
        ['5%', ['share']],
        ['12.5%', ['share']],
        ['Jan 5', ['when']],
        ['2021', ['when']],
        ['true', ['paid']],
        ['ALS', ['paid']],
        ['zzz', ['amount', 'qty', 'share', 'when', 'paid']],
      ];
      for (const [query, columns] of queries) {
        const expected = columns.reduce(
          (sum, id) =>
            sum +
            shown[id].filter((text) => text.toLowerCase().includes(query.toLowerCase())).length,
          0,
        );
        const done = finished(grid);
        grid.find = { query, columns };
        const detail = await done;
        expect(detail.capped, query).to.equal(false);
        expect(detail.matchCount, `"${query}" in ${columns.join(', ')}`).to.equal(expected);
      }
      // Each of them matched something somewhere, but the last.
      const done = finished(grid);
      grid.find = { query: '-$' };
      expect((await done).matchCount).to.equal(1);
    });

    it('does not format numbers for a query no number can match, nor a value twice', async function () {
      this.timeout(60000);
      const grid = await mount({ columns: orderColumns, data: orders, rowId: 'id' } as never, {
        width: 900,
        height: 400,
      });
      const formats = countFormats();
      try {
        // A name: no formatted number or percentage has letters in it. Dates may (months), and
        // are formatted once for each of the 300 days there are.
        let done = finished(grid);
        grid.find = { query: 'Customer 49' };
        let detail = await done;
        expect(detail.matchCount).to.equal(111);
        await grid.whenIdle();
        const forName = formats.calls();
        // (Old behaviour: every cell of the four formatted columns, 20,000 and more.)
        expect(forName).to.be.lessThan(2000);
        // Digits: quantities and shares are formatted once per value, amounts each.
        done = finished(grid);
        grid.find = { query: '49' };
        detail = await done;
        expect(detail.matchCount).to.be.greaterThan(100);
        await grid.whenIdle();
        expect(formats.calls() - forName).to.be.lessThan(ROWS + 2000);
      } finally {
        formats.restore();
      }
    });
  });

  describe('calculated columns that are still computed', () => {
    it('counts their cells when they are complete, and exactly', async function () {
      this.timeout(60000);
      const ROWS = 60_000;
      const name: string[] = [];
      const qty = new Float64Array(ROWS);
      for (let i = 0; i < ROWS; i++) {
        name.push(`Customer ${i}`);
        qty[i] = i % 7;
      }
      const grid = await mount({}, { width: 900, height: 400 });
      const events = collect(grid);
      grid.columns = [
        { id: 'name', width: 160 },
        { id: 'qty', type: 'number', width: 80 },
        { id: 'label', type: 'text', formula: 'UPPER([name])', width: 200 },
        ...Array.from({ length: 6 }, (_, i) => ({
          id: `w${i}`,
          formula: Array.from({ length: 10 }, () => 'LEN(TRIM(LOWER([label])))').join(' + '),
          width: 70,
        })),
      ] as never;
      grid.data = { columns: { name, qty }, rowCount: ROWS } as never;
      await grid.updateComplete;
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      const done = finished(grid);
      // Asked for with the rows there and the calculated columns far from complete. Upper
      // case, so only the calculated text matches: 59, 590-599, 5900-5999 and 59000-59999.
      grid.find = { query: 'CUSTOMER 59', matchCase: true };
      const detail = await done;
      expect(detail.matchCount).to.equal(1111);
      expect(detail.capped).to.equal(false);
      // No count was reported as finished before that one.
      expect(events.filter((event) => !event.searching)).to.deep.equal([detail]);
      expect(events[0].searching).to.equal(true);
      await grid.whenIdle();
      expect(grid.formulaIssues).to.deep.equal([]);
    });
  });
});
