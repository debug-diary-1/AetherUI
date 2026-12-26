import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChartData, AeGridStatusEventDetail } from '../src/index';
import { mount, row } from './helpers';

/**
 * Sums of numbers near the largest a double holds. Partial sums of such numbers overflow, and the
 * exact summation then took a step per value for every value. What a sum is: the exact sum of the
 * values rounded once, so Infinity only when the exact sum is beyond the range; partial sums
 * that overflow do not matter. The reference below adds the values as integers.
 */

const view = new DataView(new ArrayBuffer(8));
/** A finite double as a whole number of 2^-1074. */
function units(x: number): bigint {
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  let significand = bits & ((1n << 52n) - 1n);
  if (exponent !== 0) significand |= 1n << 52n;
  const whole = significand << BigInt(Math.max(exponent, 1) - 1);
  return bits >> 63n ? -whole : whole;
}

/** `numerator / denominator` in units of 2^-1074, rounded once to a double, ties to even. */
function rounded(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const negative = numerator < 0n;
  const scaled = (negative ? -numerator : numerator) << 200n;
  const quotient = scaled / denominator;
  const sticky = quotient * denominator !== scaled;
  // Nothing below 2^-1074 is kept: the last 200 bits always go.
  const shift = Math.max(quotient.toString(2).length - 53, 200);
  let top = quotient >> BigInt(shift);
  const rest = quotient - (top << BigInt(shift));
  const half = 1n << BigInt(shift - 1);
  if (rest > half || (rest === half && (sticky || (top & 1n) === 1n))) top += 1n;
  let value = Number(top);
  let power = shift - 200 - 1074;
  // 2^power in steps that are exact; the last one may overflow, as the sum then does.
  while (power > 0) {
    const step = Math.min(power, 900);
    value *= 2 ** step;
    power -= step;
  }
  while (power < 0) {
    const step = Math.min(-power, 900);
    // `top` has 53 bits, so the product stays a normal number until the last step.
    value /= 2 ** step;
    power += step;
  }
  return negative ? -value : value;
}

/** What the grid's `sum` and `avg` of these values are; NaN is no value. */
function reference(values: ArrayLike<number>): { sum: number | null; avg: number | null } {
  let infinite = 0;
  let total = 0n;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const x = values[i];
    if (x !== x) continue;
    count++;
    if (x === Infinity || x === -Infinity) infinite += x;
    else total += units(x);
  }
  if (count === 0) return { sum: 0, avg: null };
  if (infinite !== 0) {
    // One infinity decides the sum; both together have none.
    return infinite !== infinite ? { sum: null, avg: null } : { sum: infinite, avg: infinite };
  }
  // The average is the sum divided by the count; of a sum beyond the range, the exact mean.
  const sum = rounded(total, 1n);
  return { sum, avg: Number.isFinite(sum) ? sum / count : rounded(total, BigInt(count)) };
}

const KEYS = ['mixed', 'huge', 'tiny', 'negative'] as const;

/** `count` rows in four groups: every shape of sum that used to block the page. */
function hugeData(count: number) {
  const k: string[] = [];
  const v = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const key = KEYS[i % 4];
    const j = (i - (i % 4)) / 4;
    k.push(key);
    if (key === 'mixed') {
      // Two up, two down: the running sum is beyond the range after every second value, and
      // the exact sum is an ordinary (huge) number.
      v[i] = (j % 4 < 2 ? 1 : -1) * (1e308 + (j % 1000) * 1e292);
    } else if (key === 'huge') {
      v[i] = 1.2e308 + (j % 500) * 1e305;
    } else if (key === 'tiny') {
      // Pairs that cancel, and between them numbers 600 orders of magnitude smaller.
      v[i] =
        j % 4 === 0 ? 1.7e308 : j % 4 === 2 ? -1.7e308 : j % 4 === 1 ? 1e-300 * (j + 1) : 5e-324;
    } else {
      v[i] = -1.5e308 - (j % 300) * 1e304;
    }
  }
  return { k, v };
}

const columnsFor = [
  { id: 'k', width: 140 },
  { id: 'v', type: 'number' as const, width: 220, aggregate: 'sum' as const },
  { id: 'mean', field: 'v', type: 'number' as const, width: 220, aggregate: 'avg' as const },
];
/** The same sum through a number format. */
const formatted = {
  id: 'shown',
  field: 'v',
  type: 'number' as const,
  width: 220,
  aggregate: 'sum' as const,
  format: { kind: 'number' as const, maximumFractionDigits: 0 },
};

const valuesOf = (data: { k: string[]; v: Float64Array }, key: string | null) =>
  Array.from(data.v).filter((_, i) => key === null || data.k[i] === key);

type Aggregates = Record<string, number | null>;
function groupsOf(grid: AeGrid): Map<string, Aggregates> {
  const out = new Map<string, Aggregates>();
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i) as {
      kind?: string;
      group?: { key: unknown; aggregates: Aggregates };
      aggregates?: Aggregates;
    };
    if (info.kind === 'group' && info.group) out.set(String(info.group.key), info.group.aggregates);
    if (info.kind === 'total') out.set('(total)', info.aggregates as Aggregates);
  }
  return out;
}

const cellText = (grid: AeGrid, index: number, columnId: string) =>
  (row(grid, index) as HTMLElement).querySelector<HTMLElement>(
    `.group-value[data-column-id="${columnId}"]`,
  )?.textContent;

/** The longest gap between two frames while `work` runs to its end. */
async function frameGap(work: () => Promise<void>): Promise<number> {
  let last = performance.now();
  let longest = 0;
  let running = true;
  const tick = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (running) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await work();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  running = false;
  return longest;
}

describe('ae-grid sums of numbers near the largest number', function () {
  this.timeout(60000);
  const ROWS = 20_000;
  const data = hugeData(ROWS);

  it('sums groups and the grand total exactly, whatever the partial sums do', async () => {
    const grid = await mount(
      {
        columns: [...columnsFor, formatted],
        data: { columns: data, rowCount: ROWS },
        group: [{ column: 'k' }],
        grandTotal: true,
      },
      { width: 1100, height: 400 },
    );
    await grid.whenIdle();
    const shown = groupsOf(grid);
    expect([...shown.keys()].sort()).to.deep.equal([
      '(total)',
      'huge',
      'mixed',
      'negative',
      'tiny',
    ]);
    for (const key of [...KEYS, null]) {
      const want = reference(valuesOf(data, key));
      const got = shown.get(key ?? '(total)') as Aggregates;
      expect(got.v, `sum of ${key}`).to.equal(want.sum);
      expect(got.mean, `average of ${key}`).to.equal(want.avg);
    }
    // What the shapes are, so that the reference cannot agree with the grid by accident.
    const mixed = shown.get('mixed') as Aggregates;
    expect(Number.isFinite(mixed.v)).to.equal(true);
    expect(Math.abs(mixed.v as number)).to.be.within(1e294, 1e297);
    expect((shown.get('huge') as Aggregates).v).to.equal(Infinity);
    expect((shown.get('huge') as Aggregates).mean).to.be.within(1.2e308, 1.7e308);
    expect((shown.get('negative') as Aggregates).v).to.equal(-Infinity);
    expect((shown.get('negative') as Aggregates).mean).to.be.within(-1.6e308, -1.5e308);
    const tiny = shown.get('tiny') as Aggregates;
    expect(tiny.v as number).to.be.within(1e-295, 1e-292);
    // A sum beyond the range is shown as the infinity it rounds to.
    const index = (key: string) => {
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as { group?: { key: unknown } };
        if (info.group && info.group.key === key) return i;
      }
      return -1;
    };
    // It is shown as a cell holding that number is: as text without a format, as the
    // locale's sign for it with one.
    expect(cellText(grid, index('huge'), 'v')).to.match(/: Infinity$/);
    expect(cellText(grid, index('negative'), 'v')).to.match(/: -Infinity$/);
    expect(cellText(grid, index('huge'), 'shown')).to.match(/: ∞$/);
    expect(cellText(grid, index('negative'), 'shown')).to.match(/: -∞$/);
    // An ordinary number of 296 digits.
    expect(cellText(grid, index('mixed'), 'shown')).to.match(/: -[\d,]{300,}$/);
  });

  it('takes no longer for such numbers than for any others: 20,000 rows in one group', async () => {
    const v = new Float64Array(ROWS);
    for (let i = 0; i < ROWS; i++) v[i] = (i % 3 === 0 ? -1 : 1) * (1e308 + (i % 977) * 1e292);
    const one = Array.from({ length: ROWS }, () => 'all');
    const grid = await mount({
      columns: columnsFor,
      data: { columns: { k: one, v }, rowCount: ROWS },
    });
    await grid.whenIdle();
    const start = performance.now();
    const gap = await frameGap(async () => {
      grid.group = [{ column: 'k' }];
      grid.grandTotal = true;
      await grid.whenIdle();
    });
    const took = performance.now() - start;
    const want = reference(v);
    const shown = groupsOf(grid);
    expect((shown.get('all') as Aggregates).v).to.equal(want.sum);
    expect((shown.get('(total)') as Aggregates).v).to.equal(want.sum);
    expect((shown.get('all') as Aggregates).mean).to.equal(want.avg);
    // It took 1.5 s and more; a sum of 20,000 numbers is a matter of milliseconds.
    expect(took, 'time to group and sum').to.be.below(600);
    expect(gap, 'longest frame gap').to.be.below(600);
  });

  it('keeps ordinary sums as they were: exact, and the same in any order', async () => {
    const values = [
      0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 1e16, 1, -1e16, 4.4e307, -4.4e307,
    ];
    const k = values.map((_, i) => (i < 10 ? 'tenths' : i < 13 ? 'classic' : 'near'));
    const grid = await mount({
      columns: columnsFor,
      data: { columns: { k, v: Float64Array.from(values) }, rowCount: values.length },
      group: [{ column: 'k' }],
      grandTotal: true,
    });
    await grid.whenIdle();
    const shown = groupsOf(grid);
    expect((shown.get('tenths') as Aggregates).v).to.equal(1);
    expect((shown.get('tenths') as Aggregates).mean).to.equal(0.1);
    expect((shown.get('classic') as Aggregates).v).to.equal(1);
    expect((shown.get('near') as Aggregates).v).to.equal(0);
    expect((shown.get('(total)') as Aggregates).v).to.equal(2);
    grid.sort = [{ column: 'v', direction: 'desc' }];
    await grid.whenIdle();
    expect((groupsOf(grid).get('(total)') as Aggregates).v).to.equal(2);
    expect((groupsOf(grid).get('tenths') as Aggregates).v).to.equal(1);
  });

  it('reads NaN as no value, one infinity as the sum, and both infinities as no sum', async () => {
    const shapes: Record<string, number[]> = {
      plus: [1e308, Infinity, 1e308, NaN, -1e308],
      minus: [-Infinity, 1.7e308, 1.7e308, NaN],
      both: [Infinity, 1e308, -Infinity, 1e308],
      holes: [NaN, 1.7e308, NaN, 1.7e308, -1.7e308, NaN, 5e-324],
      none: [NaN, NaN],
      // The largest number and half of its last place: the tie goes to the even neighbour, which
      // is beyond the range; a hair less stays the largest number.
      tie: [Number.MAX_VALUE, 2 ** 970],
      under: [Number.MAX_VALUE, 2 ** 969],
      back: [Number.MAX_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE, -Number.MAX_VALUE, 3],
    };
    const k: string[] = [];
    const v: number[] = [];
    for (const [key, list] of Object.entries(shapes)) {
      for (const value of list) {
        k.push(key);
        v.push(value);
      }
    }
    const grid = await mount({
      columns: columnsFor,
      data: { columns: { k, v: Float64Array.from(v) }, rowCount: v.length },
      group: [{ column: 'k' }],
    });
    await grid.whenIdle();
    const shown = groupsOf(grid);
    for (const key of Object.keys(shapes)) {
      const want = reference(shapes[key]);
      expect((shown.get(key) as Aggregates).v, `sum of ${key}`).to.equal(want.sum);
      expect((shown.get(key) as Aggregates).mean, `average of ${key}`).to.equal(want.avg);
    }
    expect((shown.get('plus') as Aggregates).v).to.equal(Infinity);
    expect((shown.get('minus') as Aggregates).v).to.equal(-Infinity);
    expect((shown.get('both') as Aggregates).v).to.equal(null);
    expect((shown.get('holes') as Aggregates).v).to.equal(1.7e308);
    expect((shown.get('none') as Aggregates).v).to.equal(0);
    expect((shown.get('none') as Aggregates).mean).to.equal(null);
    expect((shown.get('tie') as Aggregates).v).to.equal(Infinity);
    expect((shown.get('under') as Aggregates).v).to.equal(Number.MAX_VALUE);
    expect((shown.get('back') as Aggregates).v).to.equal(3);
    // No sum: the cell is empty, like every aggregate without a value.
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i) as { group?: { key: unknown } };
      if (info.group?.key === 'both') expect(cellText(grid, i, 'v')).to.match(/: $/);
    }
  });

  it('gives a pivot the same sums, in time', async () => {
    const side = data.k.map((_, i) => ((i >> 2) % 2 === 0 ? 'east' : 'west'));
    const grid = await mount({
      columns: [...columnsFor, { id: 'side', width: 100 }],
      data: { columns: { ...data, side }, rowCount: ROWS },
    });
    await grid.whenIdle();
    const start = performance.now();
    const gap = await frameGap(async () => {
      grid.pivot = {
        rows: [{ column: 'k' }],
        columns: [{ column: 'side' }],
        values: [
          { column: 'v', aggregate: 'sum' },
          { column: 'v', aggregate: 'avg' },
        ],
        rowTotals: true,
        grandTotal: true,
      };
      await grid.whenIdle();
    });
    const took = performance.now() - start;
    const generated = grid.getPivotColumns();
    let checked = 0;
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i) as {
        kind?: string;
        data: Record<string, number | null>;
        pivot?: { path: unknown[] };
      };
      const key = info.pivot && info.pivot.path.length ? String(info.pivot.path[0]) : null;
      for (const col of generated) {
        if (col.kind === 'rows') continue;
        const which = col.keys && col.keys.length ? String(col.keys[0]) : null;
        const values = Array.from(data.v).filter(
          (_, r) => (key === null || data.k[r] === key) && (which === null || side[r] === which),
        );
        const want = reference(values);
        expect(info.data[col.id], `${key} ${col.id}`).to.equal(
          col.aggregate === 'sum' ? want.sum : want.avg,
        );
        checked++;
      }
    }
    // Four groups and the total, two sides and the row total, two values.
    expect(checked).to.equal(5 * 3 * 2);
    expect(took, 'time to pivot').to.be.below(600);
    expect(gap, 'longest frame gap').to.be.below(600);
  });

  it('gives a chart the same sums, in time', async () => {
    const grid = await mount(
      { columns: columnsFor, data: { columns: data, rowCount: ROWS } },
      { width: 900, height: 500 },
    );
    await grid.whenIdle();
    const start = performance.now();
    let chart: AeGridChartData | null = null;
    const gap = await frameGap(async () => {
      const id = grid.createChart({ category: 'k', series: ['v'], aggregate: 'sum' }) as string;
      chart = await grid.getChartData(id);
      await grid.whenIdle();
    });
    const took = performance.now() - start;
    const got = chart as unknown as AeGridChartData;
    expect(got.categories.slice().sort()).to.deep.equal(['huge', 'mixed', 'negative', 'tiny']);
    for (let c = 0; c < got.categories.length; c++) {
      const want = reference(valuesOf(data, got.categories[c])).sum as number;
      // The data of the chart has the sum as it is; an infinite one is not drawn.
      expect(got.series[0].values[c], got.categories[c]).to.equal(want);
    }
    expect(took, 'time to chart').to.be.below(600);
    expect(gap, 'longest frame gap').to.be.below(600);
  });

  it('sums the selected cells in the status bar exactly', async () => {
    const grid = await mount({
      columns: columnsFor.slice(0, 2),
      data: { columns: data, rowCount: ROWS },
      statusBar: true,
      cellSelection: 'range',
    });
    await grid.whenIdle();
    const events: AeGridStatusEventDetail[] = [];
    grid.addEventListener('ae-grid-status-change', (event) =>
      events.push((event as CustomEvent<AeGridStatusEventDetail>).detail),
    );
    const settle = async (cells: number) => {
      const start = Date.now();
      for (;;) {
        const last = events[events.length - 1];
        if (last && last.range && last.range.cellCount === cells && last.range.sum !== null) {
          return last.range;
        }
        if (Date.now() - start > 30000) throw new Error('the status did not settle');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    // Rows 0 to 7999: two thousand of each shape.
    grid.ranges = [{ startRow: 0, endRow: 7999, startColumn: 'v', endColumn: 'v' }];
    const all = await settle(8000);
    const want = reference(data.v.subarray(0, 8000));
    expect(all.count).to.equal(8000);
    expect(all.sum).to.equal(want.sum);
    expect(all.avg).to.equal(want.avg);
    // The cells that cancel: what is left is the sum of the tiny numbers between them.
    const tinyRows = Array.from({ length: 40 }, (_, j) => j * 4 + 2);
    grid.ranges = tinyRows.map((r) => ({
      startRow: r,
      endRow: r,
      startColumn: 'v',
      endColumn: 'v',
    }));
    const tiny = await settle(40);
    const tinyWant = reference(tinyRows.map((r) => data.v[r]));
    expect(tiny.sum).to.equal(tinyWant.sum);
    expect(tiny.sum as number).to.be.within(1e-299, 1e-294);
    expect(tiny.avg).to.equal(tinyWant.avg);
  });
});
