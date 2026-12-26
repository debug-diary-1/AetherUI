import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { MAX_SPARK_POINTS, MAX_SPARK_SCAN, sparkPoints } from '../src/internal/cell-spec';
import { mount, press, root } from './helpers';

// Sparkline points with an x: pairs `[x, y]` or objects read by two keys, on an x axis of
// categories (a name), of numbers or of time (the point stands where its x is).

const SIZE = { width: 700, height: 400 };
const DAY = 86_400_000;

const columnsWith = (cell: Record<string, unknown>, more: Record<string, unknown> = {}) => [
  { id: 'name', header: 'Name', width: 120 },
  { id: 'trend', header: 'Trend', width: 200, cell: { kind: 'sparkline', ...cell }, ...more },
];
const rowsOf = (...trends: unknown[]) =>
  trends.map((trend, i) => ({ id: `r${i}`, name: `Row ${i}`, trend }));

const svgOf = (grid: AeGrid, row: number) =>
  (grid.getCellElement(row, 'trend') as HTMLElement).querySelector(
    'svg.cell-sparkline',
  ) as SVGSVGElement | null;
const pathOf = (grid: AeGrid, row: number, name: string) =>
  (svgOf(grid, row) as SVGSVGElement).querySelector<SVGPathElement>(`.cell-sparkline-${name}`);
const mainPath = (grid: AeGrid, row: number) =>
  ((svgOf(grid, row) as SVGSVGElement).querySelector('path') as SVGPathElement).getAttribute('d') ??
  '';
const tipOf = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('.cell-sparkline-tip');
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';
const nameOf = (grid: AeGrid, row: number) =>
  (svgOf(grid, row) as SVGSVGElement).getAttribute('aria-label');

/** The x of every point of a line path. */
const lineXs = (d: string): number[] =>
  [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[1]));
const lineYs = (d: string): number[] =>
  [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[2]));
/** The bars of a bar path: left edge and width. */
const bars = (d: string | null | undefined): Array<{ x: number; w: number }> =>
  [...(d ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)v(-?[\d.]+)h(-?[\d.]+)/g)].map((match) => ({
    x: Number(match[1]),
    w: Number(match[4]),
  }));
const dots = (d: string | null | undefined): number[] =>
  [...(d ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)].map((match) => Number(match[1]));

function hover(grid: AeGrid, row: number, share: number): void {
  const svg = svgOf(grid, row) as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  svg.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      composed: true,
      pointerType: 'mouse',
      clientX: rect.left + rect.width * share,
      clientY: rect.top + rect.height / 2,
    }),
  );
}

function warnings(): { list: string[]; restore(): void } {
  const original = console.warn;
  const list: string[] = [];
  console.warn = (...args: unknown[]) => {
    list.push(args.map(String).join(' '));
  };
  return { list, restore: () => (console.warn = original) };
}

describe('ae-grid sparkline points with an x', () => {
  describe('pairs and objects', () => {
    it('reads pairs, objects by their keys, and plain numbers as before', async () => {
      const pairs = [
        ['Mon', 3],
        ['Tue', 8],
        ['Wed', 5],
      ];
      const objects = [
        { x: 'Mon', y: 3 },
        { x: 'Tue', y: 8 },
        { x: 'Wed', y: 5 },
      ];
      const grid = await mount(
        { columns: columnsWith({}), data: rowsOf(pairs, objects, [3, 8, 5], '3,8,5') },
        SIZE,
      );
      // The same three values, spread evenly: the same drawing four times.
      const d = mainPath(grid, 2);
      expect(lineXs(d).length).to.equal(3);
      expect(mainPath(grid, 0)).to.equal(d);
      expect(mainPath(grid, 1)).to.equal(d);
      expect(mainPath(grid, 3)).to.equal(d);
      expect(nameOf(grid, 0)).to.equal('Trend of 3 values: lowest 3, highest 8, latest 5');
      // A point with a name is called by it; a plain number by its place.
      hover(grid, 0, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('Tue: 8 (highest)');
      hover(grid, 1, 1);
      expect(tipOf(grid)?.textContent).to.equal('Wed: 5 (last)');
      hover(grid, 2, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('2 of 3: 8 (highest)');
      // The keyboard says the same.
      grid.focusCell(0, 'trend');
      press(grid, 'ArrowRight', { altKey: true });
      expect(live()).to.equal('Mon: 3 (first, lowest)');
      press(grid, 'End', { altKey: true });
      expect(live()).to.equal('Wed: 5 (last)');
    });

    it('xKey and yKey name the keys of an object; only own properties are read', async () => {
      const inherited = Object.create({ when: 'Inherited', amount: 99 }) as Record<string, unknown>;
      inherited.amount = 4;
      const grid = await mount(
        {
          columns: columnsWith({ xKey: 'when', yKey: 'amount' }),
          data: rowsOf(
            [
              { when: 'Q1', amount: 10, x: 'wrong', y: 1000 },
              { when: 'Q2', amount: '20' },
              { when: 'Q3', amount: 15 },
            ],
            // Other keys, an inherited x, a missing y and what is no point at all are dropped or
            // read as far as they go.
            [inherited, { when: 'B', amount: 6 }, { when: 'C' }, null, 'text', { amount: 8 }],
          ),
        },
        SIZE,
      );
      expect(nameOf(grid, 0)).to.equal('Trend of 3 values: lowest 10, highest 20, latest 15');
      hover(grid, 0, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('Q2: 20 (highest)');
      // The inherited name is not read (the point is called by its place); y is its own.
      expect(nameOf(grid, 1)).to.equal('Trend of 3 values: lowest 4, highest 8, latest 8');
      hover(grid, 1, 0);
      expect(tipOf(grid)?.textContent).to.equal('1 of 3: 4 (first, lowest)');
      hover(grid, 1, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('B: 6');
      hover(grid, 1, 1);
      expect(tipOf(grid)?.textContent).to.equal('3 of 3: 8 (last, highest)');
    });
  });

  describe('an x axis of numbers', () => {
    it('places each point where its x is, in the order of x', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ xAxis: 'number', points: ['max'] }),
          data: rowsOf([
            [10, 5],
            [0, 1],
            [1, 9],
            [4, 3],
          ]),
          locale: 'en-US',
        },
        SIZE,
      );
      // x 0, 1, 4, 10 of a width of 100: at 0, 10, 40 and 100.
      expect(lineXs(mainPath(grid, 0))).to.deep.equal([0, 10, 40, 100]);
      // y follows its x: 1, 9, 3, 5 (the highest value is the second point).
      const ys = lineYs(mainPath(grid, 0));
      expect(ys[1] < ys[3] && ys[3] < ys[2] && ys[2] < ys[0]).to.equal(true);
      expect(dots(pathOf(grid, 0, 'points')?.getAttribute('d'))).to.deep.equal([10]);
      expect(nameOf(grid, 0)).to.equal(
        'Trend of 4 values from 0 to 10: lowest 1, highest 9, latest 5',
      );
      // The pointer finds the point nearest to it, not the one of an even spread.
      hover(grid, 0, 0.12);
      expect(tipOf(grid)?.textContent).to.equal('1: 9 (highest)');
      hover(grid, 0, 0.38);
      expect(tipOf(grid)?.textContent).to.equal('4: 3');
      hover(grid, 0, 0.8);
      expect(tipOf(grid)?.textContent).to.equal('10: 5 (last)');
    });

    it('bars stand at their x, as wide as the nearest two allow, inside the cell', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ xAxis: 'number', variant: 'bar' }),
          data: rowsOf(
            [
              [0, 2],
              [1, 4],
              [2, 3],
              [9, 5],
            ],
            // The same x for all: one place, never a division by nothing.
            [
              [5, 1],
              [5, 2],
            ],
            [[7, 3]],
          ),
        },
        SIZE,
      );
      const drawn = bars(mainPath(grid, 0));
      expect(drawn.length).to.equal(4);
      const mid = drawn.map((bar) => bar.x + bar.w / 2);
      // The middles are spread by x: 0, 1, 2 and 9 of 9.
      const whole = mid[3] - mid[0];
      expect(Math.abs((mid[1] - mid[0]) / whole - 1 / 9) < 0.01).to.equal(true);
      expect(Math.abs((mid[2] - mid[0]) / whole - 2 / 9) < 0.01).to.equal(true);
      // Neighbours do not overlap, and nothing leaves the drawing.
      expect(drawn[1].x >= drawn[0].x + drawn[0].w).to.equal(true);
      expect(drawn[0].x >= 0 && drawn[3].x + drawn[3].w <= 100).to.equal(true);
      expect(bars(mainPath(grid, 1)).length).to.equal(2);
      expect(bars(mainPath(grid, 1)).every((bar) => bar.x >= 0 && bar.x + bar.w <= 100)).to.equal(
        true,
      );
      expect(bars(mainPath(grid, 2)).length).to.equal(1);
    });
  });

  describe('an x axis of time', () => {
    const days = (list: Array<[string, number]>) => list.map(([day, y]) => ({ x: day, y }));

    it('keeps the gaps between dates and names the dates in the locale', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ xAxis: 'time', timeZone: 'UTC' }),
          data: rowsOf(
            days([
              ['2024-01-11', 7],
              ['2024-01-01', 2],
              ['2024-01-02', 4],
              ['2024-01-21', 3],
            ]),
            // Dates as milliseconds and as Date objects, hours apart: named with the time.
            [
              [Date.parse('2024-03-05T06:00:00Z'), 1],
              [new Date('2024-03-05T18:30:00Z'), 5],
            ],
          ),
          locale: 'en-US',
        },
        SIZE,
      );
      // 1, 2, 11 and 21 January: at 0, 5, 50 and 100 of the width.
      expect(lineXs(mainPath(grid, 0))).to.deep.equal([0, 5, 50, 100]);
      expect(nameOf(grid, 0)).to.equal(
        'Trend of 4 values from Jan 1, 2024 to Jan 21, 2024: lowest 2, highest 7, latest 3',
      );
      hover(grid, 0, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('Jan 11, 2024: 7 (highest)');
      hover(grid, 0, 0.04);
      expect(tipOf(grid)?.textContent).to.equal('Jan 2, 2024: 4');
      hover(grid, 1, 1);
      expect(tipOf(grid)?.textContent).to.equal('Mar 5, 2024, 6:30 PM: 5 (last, highest)');
      // Another locale and another zone: other words, another clock.
      grid.locale = 'de';
      grid.columns = columnsWith({ xAxis: 'time', timeZone: 'Asia/Tokyo' });
      await grid.whenIdle();
      hover(grid, 1, 1);
      expect(tipOf(grid)?.textContent).to.equal('06.03.2024, 03:30: 5 (last, highest)');
      expect(nameOf(grid, 0)).to.equal(
        'Trend of 4 values from 01.01.2024 to 21.01.2024: lowest 2, highest 7, latest 3',
      );
    });

    it('column bars and marked points follow the dates, and the value of the cell is left as it is', async () => {
      const grid = await mount(
        {
          columns: columnsWith({
            xAxis: 'time',
            variant: 'column',
            points: ['min'],
            timeZone: 'UTC',
          }),
          data: rowsOf(
            days([
              ['2024-01-01', 2],
              ['2024-01-03', -4],
              ['2024-01-09', 6],
            ]),
          ),
          locale: 'en-US',
        },
        SIZE,
      );
      const up = bars(mainPath(grid, 0));
      const down = bars(pathOf(grid, 0, 'negative')?.getAttribute('d'));
      expect(up.length).to.equal(2);
      expect(down.length).to.equal(1);
      const mid = [up[0], down[0], up[1]].map((bar) => bar.x + bar.w / 2);
      expect(Math.abs((mid[1] - mid[0]) / (mid[2] - mid[0]) - 2 / 8) < 0.01).to.equal(true);
      // The marked lowest point is the negative bar.
      expect(bars(pathOf(grid, 0, 'points')?.getAttribute('d'))[0].x).to.equal(down[0].x);
      // On bars too the pointer finds the nearest date.
      hover(grid, 0, 0.3);
      expect(tipOf(grid)?.textContent).to.equal('Jan 3, 2024: -4 (lowest, negative)');
      // The value of the cell is untouched: the data still holds the objects.
      expect((grid.data[0] as { trend: unknown[] }).trend.length).to.equal(3);
    });

    it('as text (export, copy) a cell of points is its points, x and value', async () => {
      const grid = await mount(
        {
          columns: [
            { id: 'name', header: 'Name' },
            { id: 'week', header: 'Week', cell: { kind: 'sparkline' } },
            {
              id: 'load',
              header: 'Load',
              cell: { kind: 'sparkline', xKey: 'at', yKey: 'ms', xAxis: 'time' },
            },
            { id: 'curve', header: 'Curve', cell: { kind: 'sparkline', xAxis: 'number' } },
            { id: 'plain', header: 'Plain', cell: { kind: 'sparkline' } },
          ],
          data: [
            {
              name: 'a',
              week: [
                ['Mon', 3],
                ['Tue', 8],
              ],
              load: [
                { at: '2024-01-09', ms: 95 },
                { at: '2024-01-01T06:30:00Z', ms: 120 },
                { at: 'never', ms: 1 },
              ],
              curve: [
                [10, 5],
                [0.5, 1],
              ],
              plain: [3, 8, 5],
            },
          ],
        },
        SIZE,
      );
      const csv = await (await grid.exportCsv({ values: 'formatted' })).text();
      expect(csv.trim().split(/\r?\n/)).to.deep.equal([
        'Name,Week,Load,Curve,Plain',
        'a,"Mon: 3, Tue: 8","2024-01-01T06:30:00.000Z: 120, 2024-01-09: 95","0.5: 1, 10: 5","3, 8, 5"',
      ]);
      // Text that a spreadsheet would run is guarded, whatever the type of the column; and a
      // long list is its first fifty points.
      grid.columns = [
        { id: 'week', header: 'Week', cell: { kind: 'sparkline' } },
        { id: 'curve', header: 'Curve', type: 'number', cell: { kind: 'sparkline' } },
        { id: 'plain', header: 'Plain', cell: { kind: 'sparkline', xAxis: 'number' } },
      ];
      grid.data = [
        {
          week: [['=1+1', 3]],
          curve: [{ x: '@SUM(A1)', y: 2 }],
          plain: Array.from({ length: 120 }, (_, i) => [i, i * 2]),
        },
      ];
      await grid.whenIdle();
      const guarded = await (
        await grid.exportCsv({ values: 'formatted', headers: false, guardFormulas: true })
      ).text();
      const long = Array.from({ length: 50 }, (_, i) => `${i}: ${i * 2}`).join(', ');
      expect(guarded.trim()).to.equal(`'=1+1: 3,'@SUM(A1): 2,"${long}"`);
      grid.columns = [
        { id: 'name', header: 'Name' },
        { id: 'week', header: 'Week', cell: { kind: 'sparkline' } },
        {
          id: 'load',
          header: 'Load',
          cell: { kind: 'sparkline', xKey: 'at', yKey: 'ms', xAxis: 'time' },
        },
        { id: 'curve', header: 'Curve', cell: { kind: 'sparkline', xAxis: 'number' } },
        { id: 'plain', header: 'Plain', cell: { kind: 'sparkline' } },
      ];
      grid.data = [
        {
          name: 'a',
          week: [
            ['Mon', 3],
            ['Tue', 8],
          ],
          load: [
            { at: '2024-01-09', ms: 95 },
            { at: '2024-01-01T06:30:00Z', ms: 120 },
          ],
          curve: [
            [10, 5],
            [0.5, 1],
          ],
          plain: [3, 8, 5],
        },
      ];
      await grid.whenIdle();
      grid.ranges = [{ startRow: 0, endRow: 0, startColumn: 'name', endColumn: 'plain' }];
      await grid.whenIdle();
      const copied = await grid.copy();
      expect(copied.text.trim()).to.equal(
        [
          'a',
          'Mon: 3, Tue: 8',
          '2024-01-01T06:30:00.000Z: 120, 2024-01-09: 95',
          '0.5: 1, 10: 5',
          '3, 8, 5',
        ].join('\t'),
      );
    });

    it('drops what is no date and shows text when nothing is left', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ xAxis: 'time', timeZone: 'UTC' }),
          data: rowsOf(
            [
              ['2024-02-01', 1],
              ['no date', 2],
              [null, 3],
              [NaN, 4],
              [9e15, 5],
              [Infinity, 6],
              ['2024-02-03', 7],
              ['2024-02-02', 'x'],
            ],
            [
              ['never', 1],
              [{}, 2],
            ],
            [['2024-02-01', 5]],
          ),
          locale: 'en-US',
        },
        SIZE,
      );
      expect(lineXs(mainPath(grid, 0))).to.deep.equal([0, 100]);
      expect(nameOf(grid, 0)).to.equal(
        'Trend of 2 values from Feb 1, 2024 to Feb 3, 2024: lowest 1, highest 7, latest 7',
      );
      // Nothing that can be placed: the cell shows no chart.
      expect(svgOf(grid, 1) === null).to.equal(true);
      // One date: one value, named with its date.
      expect(nameOf(grid, 2)).to.equal('Trend of 1 value: 5 at Feb 1, 2024');
    });
  });

  describe('hostile input', () => {
    it('reads at most 800 entries and keeps at most 200 points', () => {
      const spec = { xKey: 'x', yKey: 'y', xAxis: 'number' as const };
      // A million points: the first 200 are kept.
      const million = Array.from({ length: 1_000_000 }, (_, i) => [i, i % 7]);
      const kept = sparkPoints(million, spec);
      expect(kept.values.length).to.equal(MAX_SPARK_POINTS);
      expect((kept.xs as number[])[199]).to.equal(199);
      // A thousand entries that are no points, then good ones: only the first 800 are looked at.
      let reads = 0;
      const junk: unknown[] = Array.from({ length: 5000 }, (_, i) => {
        const point = {};
        Object.defineProperty(point, 'y', {
          enumerable: true,
          get() {
            reads++;
            return i < 1000 ? 'no' : 3;
          },
        });
        return point;
      });
      expect(sparkPoints(junk, { ...spec, xAxis: 'category' }).values.length).to.equal(0);
      expect(reads).to.equal(MAX_SPARK_SCAN);
      // A getter that throws, a pair that is too short, nested lists, numbers of every kind.
      const thrower = {};
      Object.defineProperty(thrower, 'y', {
        get() {
          throw new Error('no');
        },
      });
      const odd = sparkPoints(
        [
          thrower,
          [1],
          [],
          [[1, 2], 3],
          [2, Infinity],
          [3, NaN],
          [4, '5'],
          [1e308, 1],
          [-1e308, 2],
          [5, 6],
        ],
        spec,
      );
      expect(odd.values).to.deep.equal([2, 5, 6, 1]);
      expect(odd.xs).to.deep.equal([-1e308, 4, 5, 1e308]);
      expect((odd.at as number[]).every((share) => share >= 0 && share <= 1)).to.equal(true);
      expect((odd.at as number[])[0]).to.equal(0);
      expect((odd.at as number[])[3]).to.equal(1);
      // Text and typed arrays are numbers, as they were.
      expect(sparkPoints('1,2,3', spec)).to.deep.equal({
        values: [1, 2, 3],
        xs: null,
        at: null,
        labels: null,
      });
      expect(sparkPoints(new Float32Array([1, 2]), spec).values).to.deep.equal([1, 2]);
      expect(sparkPoints({ x: 1, y: 2 }, spec).values).to.deep.equal([]);
      // A name is cut at 64 characters.
      const long = sparkPoints([['n'.repeat(500), 1]], { ...spec, xAxis: 'category' });
      expect((long.labels as string[])[0].length).to.equal(64);
    });

    it('ignores keys and axes it does not understand, with a warning, and never throws', async () => {
      const warned = warnings();
      try {
        const grid = await mount(
          {
            columns: columnsWith({
              xKey: 5,
              yKey: 'v'.repeat(500),
              xAxis: 'logarithmic',
              timeZone: 'Mars/Olympus',
            }),
            data: rowsOf([
              ['a', 1],
              ['b', 2],
            ]),
          },
          SIZE,
        );
        // Pairs need no keys: the cell is drawn, on the default axis.
        expect(lineXs(mainPath(grid, 0))).to.deep.equal([0, 100]);
        const said = warned.list.join('\n');
        expect(said).to.include('.xKey must be a string');
        expect(said).to.include('.yKey is longer than 64 characters');
        expect(said).to.include('.xAxis must be "category", "number" or "time"');
        expect(said).to.include('.timeZone Mars/Olympus is not a time zone');
        // A key named like a property of every object reads nothing.
        grid.columns = columnsWith({ xKey: '__proto__', yKey: 'constructor' });
        grid.data = rowsOf([{ x: 1, y: 2 }]);
        await grid.whenIdle();
        expect(svgOf(grid, 0) === null).to.equal(true);
      } finally {
        warned.restore();
      }
    });

    it('scrolling a thousand rows of dated points creates no elements', async () => {
      const data = Array.from({ length: 1000 }, (_, r) => ({
        id: `r${r}`,
        name: `Row ${r}`,
        trend: Array.from({ length: 30 }, (_, i) => ({
          x: Date.parse('2024-01-01') + (i * i + r) * DAY,
          y: (i * 7 + r) % 13,
        })),
      }));
      const grid = await mount(
        {
          columns: columnsWith({ xAxis: 'time', points: true, axis: true }),
          data,
          rowId: 'id',
        },
        SIZE,
      );
      const viewport = root(grid).querySelector('[part="viewport"]') as HTMLElement;
      const scroll = async (top: number) => {
        viewport.scrollTop = top;
        await grid.whenIdle();
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      };
      await scroll(300);
      hover(grid, 12, 0.5);
      await scroll(600);
      let created = 0;
      const create = Document.prototype.createElement;
      const createNS = Document.prototype.createElementNS;
      Document.prototype.createElement = function (this: Document, ...args: unknown[]) {
        created++;
        return (create as (...rest: unknown[]) => HTMLElement).apply(this, args);
      } as typeof create;
      Document.prototype.createElementNS = function (this: Document, ...args: unknown[]) {
        created++;
        return (createNS as (...rest: unknown[]) => Element).apply(this, args);
      } as typeof createNS;
      try {
        for (let top = 900; top <= 20_000; top += 1700) await scroll(top);
        hover(grid, Math.floor(viewport.scrollTop / 32) + 2, 0.3);
        expect(tipOf(grid) !== null).to.equal(true);
      } finally {
        Document.prototype.createElement = create;
        Document.prototype.createElementNS = createNS;
      }
      expect(created).to.equal(0);
    });
  });
});
