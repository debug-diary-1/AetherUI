/**
 * An exact running sum of doubles for the main thread: values are added one at a time and the
 * sum is rounded once when it is read, so it does not depend on the order of the values.
 *
 * It is the summation of the pipeline core (`exactSum` and `wideSum` in `pipeline-core.ts`, which
 * has to carry its own copy because the core is one self-contained function): Shewchuk's partial
 * sums while everything is below 2^1022, and from the first value or partial sum beyond that, one
 * integer slot per exponent, folded into a BigInt. Partial sums near the largest double would
 * otherwise overflow to Infinity and NaN, which never cancel. Keep the two in step.
 */

const WIDE = 4.49423283715579e307; // 2^1022
const float = new Float64Array(1);
const words = new Uint32Array(float.buffer);
float[0] = 1;
/** Which of the two words holds sign and exponent (it depends on the byte order). */
const TOP = words[1] === 0x3ff00000 ? 1 : 0;
const LOW = 1 - TOP;
const WORD = BigInt(4294967296);
const NONE = BigInt(0);
const ONE = BigInt(1);

/** 2^k as a double, written bit by bit so that it is exact down to the smallest one. */
function power(k: number): number {
  if (k > 1023) return Infinity;
  if (k >= -1022) {
    words[TOP] = (k + 1023) << 20;
    words[LOW] = 0;
  } else {
    const bit = k + 1074;
    words[TOP] = bit >= 32 ? 1 << (bit - 32) : 0;
    words[LOW] = bit >= 32 ? 0 : (1 << bit) >>> 0;
  }
  return float[0];
}

/**
 * `magnitude * 2^scale` (and a little more when `sticky`), rounded once to the nearest double,
 * ties to even: Infinity from 2^1024 - 2^970 on, as IEEE 754 rounds.
 */
function round(magnitude: bigint, scale: number, sticky: boolean): number {
  if (magnitude === NONE) return 0;
  // 53 bits are kept, fewer where the result is subnormal.
  let shift = magnitude.toString(2).length - 53;
  if (shift < -1074 - scale) shift = -1074 - scale;
  if (shift <= 0) return Number(magnitude) * power(scale);
  const by = BigInt(shift);
  let top = magnitude >> by;
  const rest = magnitude - (top << by);
  const half = ONE << BigInt(shift - 1);
  if (rest > half || (rest === half && (sticky || (top & ONE) === ONE))) top += ONE;
  return Number(top) * power(scale + shift);
}

export class ExactSum {
  /** Finite values added. */
  count = 0;
  private partials = new Float64Array(128);
  private np = 0;
  /** Set once the sum goes on as integers per exponent. */
  private hi: Float64Array | null = null;
  private lo: Float64Array | null = null;
  private mark: Uint8Array | null = null;
  private used: Int32Array | null = null;
  private usedCount = 0;
  private held = 0;
  private total = NONE;

  /** Add a finite number. Anything else is ignored: the caller decides what it means. */
  add(value: number): void {
    if (value - value !== 0) return;
    this.count++;
    if (this.hi) {
      this.wide(value);
      return;
    }
    let x = value;
    // Below 2^1022 neither this addition nor the rounding at the end can overflow.
    if (x >= WIDE || x <= -WIDE) {
      this.widen();
      this.wide(x);
      return;
    }
    const partials = this.partials;
    const np = this.np;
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
    this.np = k + 1;
    // The largest partial sum is the last one.
    if (x >= WIDE || x <= -WIDE) this.widen();
  }

  /** The exact sum, rounded once; Infinity or -Infinity when it is beyond the range of a double. */
  sum(): number {
    if (this.hi) {
      const total = this.folded();
      return total < NONE ? -round(-total, -1074, false) : round(total, -1074, false);
    }
    const partials = this.partials;
    if (this.np === 0) return 0;
    let p = this.np - 1;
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

  /**
   * The sum divided by the number of values, NaN without values. When the sum itself is beyond
   * the range of a double, the mean is computed exactly: it may well be in range.
   */
  mean(): number {
    if (this.count === 0) return NaN;
    const sum = this.sum();
    if (sum - sum === 0 || !this.hi) return sum / this.count;
    const total = this.folded();
    const negative = total < NONE;
    const scaled = (negative ? -total : total) << BigInt(64);
    const n = BigInt(this.count);
    const quotient = scaled / n;
    const mean = round(quotient, -1138, quotient * n !== scaled);
    return negative ? -mean : mean;
  }

  /** Go on as integers: the partial sums so far are doubles like any other value. */
  private widen(): void {
    this.hi = new Float64Array(2048);
    this.lo = new Float64Array(2048);
    this.mark = new Uint8Array(2048);
    this.used = new Int32Array(2048);
    for (let j = 0; j < this.np; j++) this.wide(this.partials[j]);
    this.np = 0;
  }

  private wide(x: number): void {
    const hi = this.hi as Float64Array;
    const lo = this.lo as Float64Array;
    float[0] = x;
    const word = words[TOP];
    let e = (word >>> 20) & 0x7ff;
    let top = word & 0xfffff;
    // A subnormal has the exponent of the smallest normal number and no leading one.
    if (e === 0) e = 1;
    else top += 0x100000;
    const mark = this.mark as Uint8Array;
    if (mark[e] === 0) {
      mark[e] = 1;
      (this.used as Int32Array)[this.usedCount++] = e;
    }
    if (word >>> 31 !== 0) {
      hi[e] -= top;
      lo[e] -= words[LOW];
    } else {
      hi[e] += top;
      lo[e] += words[LOW];
    }
    // A slot stays exact for 2^20 values.
    if (++this.held === 1048576) this.folded();
  }

  /** Every slot folded into the total, in units of 2^-1074. */
  private folded(): bigint {
    const hi = this.hi as Float64Array;
    const lo = this.lo as Float64Array;
    const used = this.used as Int32Array;
    const mark = this.mark as Uint8Array;
    for (let i = 0; i < this.usedCount; i++) {
      const e = used[i];
      const part = BigInt(hi[e]) * WORD + BigInt(lo[e]);
      if (part !== NONE) this.total += part << BigInt(e - 1);
      hi[e] = 0;
      lo[e] = 0;
      mark[e] = 0;
    }
    this.usedCount = 0;
    this.held = 0;
    return this.total;
  }
}
