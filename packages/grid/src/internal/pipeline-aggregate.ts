/**
 * The aggregation kernels of the row pipeline: group keys, distinct codes, exact sums and one
 * aggregate per group node. A part of `pipelineCore` (see `CorePart` in `pipeline-core.ts`): the
 * grouping, pivot and charts features register it, and the core entry does not import it.
 *
 * Like `pipelineCore` itself, `aggregatePart` is ONE self-contained function whose source text is
 * loaded into the Worker: it must reference nothing but its argument (no imports other than
 * types, no module-level helpers) and sticks to plain syntax.
 */
import type {
  CoreAggregate,
  CoreAggValues,
  CoreEnv,
  CoreNodes,
  StoredColumn,
} from './pipeline-core.js';

export function aggregatePart(env: CoreEnv): void {
  const exactRanks = env.exactRanks;
  const dictOrder = env.dictOrder;
  const sortKeys = env.sortKeys;

  /**
   * Numeric group keys: two rows are in the same group exactly when their keys are equal (or both
   * empty). Numbers are their own keys. Strings get a rank that is unique per distinct string, in
   * collation order with ties broken by code units, because strings a collation calls equal
   * ("01" and "1" under numeric ordering) are still different groups.
   */
  function groupKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 'b') return exactRanks(col, rowCount);
    if (col.kind !== 's') return col.data as ArrayLike<number>;
    const rankKey = collation + '|' + (locale || '');
    if (col.urank && col.urankLocale === rankKey) return col.urank;
    // The position of each distinct string in the collation's order, ties in code-unit order:
    // the same order the sort keys are made from, so the collator has run already when the
    // column was sorted before.
    const order = dictOrder(col, rowCount, locale, collation);
    const codes = col.codes as Uint32Array;
    const rankOf = new Float64Array(order.length + 1);
    rankOf[0] = NaN;
    for (let j = 0; j < order.length; j++) rankOf[order[j]] = j;
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) keys[i] = rankOf[codes[i]];
    col.urank = keys;
    col.urankLocale = rankKey;
    col.usize = order.length;
    return keys;
  }

  /** Number of distinct codes of the column `distinctCodes` was last called for. */
  let codeSize = 0;

  /** Dense codes 0..codeSize-1 of a column's distinct values, NaN for empty. */
  function distinctCodes(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 's') {
      const ranks = groupKeys(col, rowCount, locale, collation);
      codeSize = col.usize || 0;
      return ranks;
    }
    if (col.kind === 'b') {
      // Exact ranks are dense codes of the distinct values already.
      const ranks = exactRanks(col, rowCount);
      codeSize = col.usize || 0;
      return ranks;
    }
    if (col.groupCodes) {
      codeSize = col.groupCodeSize || 0;
      return col.groupCodes;
    }
    const data = col.data as ArrayLike<number>;
    const ids = new Map<number, number>();
    const codes = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      const v = data[i];
      if (v !== v) {
        codes[i] = NaN;
        continue;
      }
      let id = ids.get(v);
      if (id === undefined) {
        id = ids.size;
        ids.set(v, id);
      }
      codes[i] = id;
    }
    col.groupCodes = codes;
    col.groupCodeSize = ids.size;
    codeSize = ids.size;
    return codes;
  }

  /** Non-overlapping partial sums of the exact summation, smallest magnitude first. */
  const partials = new Float64Array(128);
  /** Number of non-empty values the last summation saw. */
  let seen = 0;
  /**
   * The last sum is beyond the range of a double although no value is infinite; `beyondMean`
   * is then the exact mean of the values, which may well be in range.
   */
  let beyond = false;
  let beyondMean = NaN;

  // Sums near the largest double. Two partial sums of 2^1023 or more add up to Infinity, and
  // from then on the partials hold Infinity and NaN, never cancel, and grow by one with every
  // value: a sum of n such values took n * n steps. From the first value or partial sum of 2^1022
  // or more, the summation therefore goes on in a form that cannot overflow: every double is a
  // whole number of 2^-1074, so the values are added as integers, in one slot per exponent, and
  // the slots are folded into one BigInt at the end. That is exact for any values and any number
  // of them, and it is linear.
  const WIDE = 4.49423283715579e307; // 2^1022
  const wideFloat = new Float64Array(1);
  const wideWords = new Uint32Array(wideFloat.buffer);
  wideFloat[0] = 1;
  /** Which of the two words holds sign and exponent (it depends on the byte order). */
  const wideTop = wideWords[1] === 0x3ff00000 ? 1 : 0;
  const wideLow = 1 - wideTop;
  /** Per exponent: the sum of the upper 21 and of the lower 32 bits of the significands. */
  let wideHi: Float64Array | null = null;
  let wideLo: Float64Array | null = null;
  let wideMark: Uint8Array | null = null;
  /** The exponents that hold something, in the order they were first used. */
  let wideUsed: Int32Array | null = null;
  let wideCount = 0;
  /** Values added since the slots were folded: a slot stays exact for 2^20 of them. */
  let wideHeld = 0;
  /** The folded slots, in units of 2^-1074. */
  let wideTotal = BigInt(0);
  const wideWord = BigInt(4294967296);

  function wideAdd(x: number): void {
    const hi = wideHi as Float64Array;
    const lo = wideLo as Float64Array;
    wideFloat[0] = x;
    const word = wideWords[wideTop];
    let e = (word >>> 20) & 0x7ff;
    let top = word & 0xfffff;
    // A subnormal has the exponent of the smallest normal number and no leading one.
    if (e === 0) e = 1;
    else top += 0x100000;
    if ((wideMark as Uint8Array)[e] === 0) {
      (wideMark as Uint8Array)[e] = 1;
      (wideUsed as Int32Array)[wideCount++] = e;
    }
    if (word >>> 31 !== 0) {
      hi[e] -= top;
      lo[e] -= wideWords[wideLow];
    } else {
      hi[e] += top;
      lo[e] += wideWords[wideLow];
    }
    if (++wideHeld === 1048576) wideFold();
  }

  function wideFold(): void {
    const hi = wideHi as Float64Array;
    const lo = wideLo as Float64Array;
    const used = wideUsed as Int32Array;
    const none = BigInt(0);
    for (let i = 0; i < wideCount; i++) {
      const e = used[i];
      const part = BigInt(hi[e]) * wideWord + BigInt(lo[e]);
      if (part !== none) wideTotal += part << BigInt(e - 1);
      hi[e] = 0;
      lo[e] = 0;
      (wideMark as Uint8Array)[e] = 0;
    }
    wideCount = 0;
    wideHeld = 0;
  }

  /** 2^k as a double, written bit by bit so that it is exact down to the smallest one. */
  function widePower(k: number): number {
    if (k > 1023) return Infinity;
    if (k >= -1022) {
      wideWords[wideTop] = (k + 1023) << 20;
      wideWords[wideLow] = 0;
    } else {
      const bit = k + 1074;
      wideWords[wideTop] = bit >= 32 ? 1 << (bit - 32) : 0;
      wideWords[wideLow] = bit >= 32 ? 0 : (1 << bit) >>> 0;
    }
    return wideFloat[0];
  }

  /**
   * `magnitude * 2^scale` (and a little more when `sticky`), rounded once to the nearest double,
   * ties to even: Infinity from 2^1024 - 2^970 on, as IEEE 754 rounds.
   */
  function wideRound(magnitude: bigint, scale: number, sticky: boolean): number {
    if (magnitude === BigInt(0)) return 0;
    // 53 bits are kept, fewer where the result is subnormal.
    let shift = magnitude.toString(2).length - 53;
    if (shift < -1074 - scale) shift = -1074 - scale;
    if (shift <= 0) return Number(magnitude) * widePower(scale);
    const one = BigInt(1);
    const by = BigInt(shift);
    let top = magnitude >> by;
    const rest = magnitude - (top << by);
    const half = one << BigInt(shift - 1);
    if (rest > half || (rest === half && (sticky || (top & one) === one))) top += one;
    return Number(top) * widePower(scale + shift);
  }

  /**
   * The summation of `exactSum`, continued without overflow: the `np` partial sums so far and
   * the values of `rows[at..to)`.
   */
  function wideSum(
    data: ArrayLike<number>,
    rows: Uint32Array,
    at: number,
    to: number,
    np: number,
    infinite: number,
    count: number,
  ): number {
    if (!wideHi) {
      wideHi = new Float64Array(2048);
      wideLo = new Float64Array(2048);
      wideMark = new Uint8Array(2048);
      wideUsed = new Int32Array(2048);
    }
    wideTotal = BigInt(0);
    for (let j = 0; j < np; j++) wideAdd(partials[j]);
    for (let i = at; i < to; i++) {
      const x = data[rows[i]];
      if (x !== x) continue;
      count++;
      if (x === Infinity || x === -Infinity) infinite += x;
      else wideAdd(x);
    }
    wideFold();
    const total = wideTotal;
    wideTotal = BigInt(0);
    seen = count;
    // Infinity, -Infinity, or NaN when both occur.
    if (infinite !== 0) return infinite;
    const negative = total < BigInt(0);
    const magnitude = negative ? -total : total;
    const sum = wideRound(magnitude, -1074, false);
    if (sum === Infinity) {
      // The sum has no double; the mean of the same values has one.
      const scaled = magnitude << BigInt(64);
      const n = BigInt(count);
      const quotient = scaled / n;
      const mean = wideRound(quotient, -1138, quotient * n !== scaled);
      beyond = true;
      beyondMean = negative ? -mean : mean;
    }
    return negative ? -sum : sum;
  }

  /**
   * The exact sum of the non-empty values of `rows[from..to)`, rounded once to a double
   * (Shewchuk's algorithm, as in Python's `math.fsum`). The result does not depend on row order.
   * A sum beyond the range of a double is Infinity or -Infinity, as that rounding gives; partial
   * sums beyond the range do not matter (`wideSum`).
   */
  function exactSum(data: ArrayLike<number>, rows: Uint32Array, from: number, to: number): number {
    let np = 0;
    let infinite = 0;
    let count = 0;
    beyond = false;
    for (let i = from; i < to; i++) {
      let x = data[rows[i]];
      if (x !== x) continue;
      if (x === Infinity || x === -Infinity) {
        count++;
        infinite += x;
        continue;
      }
      // Below 2^1022 neither this addition nor the rounding at the end can overflow.
      if (x >= WIDE || x <= -WIDE) return wideSum(data, rows, i, to, np, infinite, count);
      count++;
      let k = 0;
      for (let j = 0; j < np; j++) {
        let y = partials[j];
        if (Math.abs(x) < Math.abs(y)) {
          const t = x;
          x = y;
          y = t;
        }
        const hi = x + y;
        const lo = y - (hi - x);
        if (lo !== 0) partials[k++] = lo;
        x = hi;
      }
      partials[k] = x;
      np = k + 1;
      // The largest partial sum is the last one.
      if (x >= WIDE || x <= -WIDE) return wideSum(data, rows, i + 1, to, np, infinite, count);
    }
    seen = count;
    // Infinity, -Infinity, or NaN when both occur.
    if (infinite !== 0) return infinite;
    if (np === 0) return 0;
    let p = np - 1;
    let hi = partials[p];
    let lo = 0;
    while (p > 0) {
      const x = hi;
      const y = partials[--p];
      hi = x + y;
      lo = y - (hi - x);
      if (lo !== 0) break;
    }
    // Round half to even across the remaining partials.
    if (p > 0 && ((lo < 0 && partials[p - 1] < 0) || (lo > 0 && partials[p - 1] > 0))) {
      const y = lo * 2;
      const x = hi + y;
      if (y === x - hi) hi = x;
    }
    return hi;
  }

  /** Exact sum of a big-integer column's values: a bigint while every value is an integer. */
  function bigSum(
    data: ArrayLike<bigint | number | null>,
    rows: Uint32Array,
    from: number,
    to: number,
  ): bigint | number {
    let whole = BigInt(0);
    let rest = 0;
    let inexact = false;
    let count = 0;
    for (let i = from; i < to; i++) {
      const v = data[rows[i]];
      if (v === null || v === undefined) continue;
      if (typeof v === 'bigint') {
        whole += v;
        count++;
      } else if (v === v) {
        count++;
        if (Number.isInteger(v)) {
          whole += BigInt(v);
        } else {
          rest += v;
          inexact = true;
        }
      }
    }
    seen = count;
    return inexact ? Number(whole) + rest : whole;
  }

  /**
   * One aggregate for every group node of level `only` (or of every level plus the grand total
   * when `only` is -1). Each node's value is computed from its own rows, so nothing is rolled up
   * from rounded intermediate results.
   */
  function aggregate(agg: CoreAggregate, only: number, x: CoreNodes): CoreAggValues {
    const store = env.store;
    const sql = env.sql;
    const G = x.nodeCount;
    const rows = x.rows;
    const col = store[agg.col];
    const fn = agg.fn;
    if (col && col.kind === 'b' && (fn === 'sum' || fn === 'avg')) {
      const data = col.data as ArrayLike<bigint | number | null>;
      const big: Array<bigint | number | null> = [];
      for (let g = 0; g <= G; g++) big.push(null);
      const one = function (from: number, to: number): bigint | number | null {
        const sum = bigSum(data, rows, from, to);
        if (fn === 'sum') return (agg.blank || sql) && seen === 0 ? null : sum;
        return seen === 0 ? null : Number(sum) / seen;
      };
      for (let g = 0; g < G; g++) {
        if (only < 0 || x.level[g] === only) big[g] = one(x.start[g], x.start[g] + x.span[g]);
      }
      if (only < 0) big[G] = one(0, x.rowCount);
      return { kind: 'big', values: big };
    }
    const byRow = fn === 'min' || fn === 'max' || fn === 'first' || fn === 'last';
    const out = new Float64Array(G + 1);
    out.fill(byRow ? -1 : NaN);
    const result: CoreAggValues = { kind: byRow ? 'row' : 'num', values: out };
    if (!col) return result;
    const text = col.kind === 's';
    const data = col.data as ArrayLike<unknown>;
    const filled = function (row: number): boolean {
      const v = data[row];
      return text ? v !== null && v !== undefined && (sql || v !== '') : v === v && v !== null;
    };
    let kernel: (from: number, to: number) => number;
    if (fn === 'sum' || fn === 'avg') {
      if (text) return result;
      const numbers = data as ArrayLike<number>;
      kernel =
        fn === 'sum'
          ? function (from, to) {
              const sum = exactSum(numbers, rows, from, to);
              // Empty values: SQL's SUM over no values is NULL, not 0 (and so in a pivot cell).
              return (agg.blank || sql) && seen === 0 ? NaN : sum;
            }
          : function (from, to) {
              const sum = exactSum(numbers, rows, from, to);
              if (seen === 0) return NaN;
              // A sum that overflowed although every value is finite still has a mean.
              return beyond ? beyondMean : sum / seen;
            };
    } else if (fn === 'count') {
      kernel = function (from, to) {
        let count = 0;
        for (let i = from; i < to; i++) if (filled(rows[i])) count++;
        return count;
      };
    } else if (fn === 'countDistinct') {
      const codes = distinctCodes(col, x.sourceCount, x.locale, agg.collation);
      const stamp = new Int32Array(codeSize);
      let tick = 0;
      kernel = function (from, to) {
        tick++;
        let count = 0;
        for (let i = from; i < to; i++) {
          const code = codes[rows[i]];
          if (code === code && stamp[code] !== tick) {
            stamp[code] = tick;
            count++;
          }
        }
        return count;
      };
    } else if (fn === 'min' || fn === 'max') {
      const keys = sortKeys(col, x.sourceCount, x.locale, agg.collation);
      const sign = fn === 'min' ? 1 : -1;
      kernel = function (from, to) {
        let best = -1;
        let bestKey = 0;
        for (let i = from; i < to; i++) {
          const row = rows[i];
          const key = keys[row] * sign;
          if (key !== key) continue;
          // Ties keep the first row in display order.
          if (best < 0 || key < bestKey) {
            best = row;
            bestKey = key;
          }
        }
        return best;
      };
    } else if (fn === 'first') {
      kernel = function (from, to) {
        for (let i = from; i < to; i++) if (filled(rows[i])) return rows[i];
        return -1;
      };
    } else if (fn === 'last') {
      kernel = function (from, to) {
        for (let i = to - 1; i >= from; i--) if (filled(rows[i])) return rows[i];
        return -1;
      };
    } else {
      return result;
    }
    for (let g = 0; g < G; g++) {
      if (only < 0 || x.level[g] === only) out[g] = kernel(x.start[g], x.start[g] + x.span[g]);
    }
    if (only < 0) out[G] = kernel(0, x.rowCount);
    return result;
  }

  env.groupKeys = groupKeys;
  env.distinctCodes = distinctCodes;
  env.codeSize = function () {
    return codeSize;
  };
  env.aggregate = aggregate;
}
