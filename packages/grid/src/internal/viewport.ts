/**
 * Row geometry and scroll scaling.
 *
 * Browsers cap the height of an element (about 33.5 million px in Chromium, less elsewhere), so
 * the scrollable body is never taller than MAX_BODY_HEIGHT. The truth is `virtualTop`, the exact
 * top of the viewport in unscaled pixels; the element's `scrollTop` is only a projection of it.
 */

/** Where rows are and how tall. Fixed heights today; a variable-height model implements the same interface. */
export interface RowMetrics {
  readonly count: number;
  /** Height of all rows. */
  readonly total: number;
  top(index: number): number;
  height(index: number): number;
  /** Index of the row containing virtual offset `y`, clamped to valid rows. */
  indexAt(y: number): number;
  /** Master/detail slice: rows differ in height, so the renderer sizes each row from `height()`. */
  readonly variable?: boolean;
  /**
   * Quick slice: with pagination only the view rows `first..last` have a place (`last < first`
   * for an empty page); rows outside have no height and are not rendered. Absent: every row.
   */
  readonly page?: { readonly first: number; readonly last: number };
  /**
   * With a page: how far above the first row of the page a row before it lies (0 for the rows
   * of the page and after it). `top()` is 0 for such a row; a row that is rendered although it
   * is before the page (the first row of a merged cell that reaches into the page) is placed
   * that much higher, out of sight, like a row above the viewport.
   */
  above?(index: number): number;
}

export class FixedRowMetrics implements RowMetrics {
  readonly total: number;

  constructor(
    readonly count: number,
    private readonly rowHeight: number,
  ) {
    this.total = count * rowHeight;
  }

  top(index: number): number {
    return index * this.rowHeight;
  }

  height(): number {
    return this.rowHeight;
  }

  indexAt(y: number): number {
    if (this.count === 0) return 0;
    const index = Math.floor(y / this.rowHeight);
    return index < 0 ? 0 : index >= this.count ? this.count - 1 : index;
  }
}

/**
 * Master/detail slice: all rows are `rowHeight` tall except a few that are taller. The tall rows
 * are kept as a sorted list with prefix sums, so every answer is a binary search over them and
 * nothing depends on the number of rows.
 */
export class SparseRowMetrics implements RowMetrics {
  readonly variable = true;
  readonly total: number;
  /** Virtual top of every tall row. */
  private readonly tops: Float64Array;
  /** Extra height of all tall rows before the k-th. */
  private readonly before: Float64Array;

  /**
   * @param at view indices of the tall rows, ascending and distinct
   * @param extra how much taller than `rowHeight` each of them is
   */
  constructor(
    readonly count: number,
    private readonly rowHeight: number,
    private readonly at: ArrayLike<number>,
    private readonly extra: ArrayLike<number>,
  ) {
    const n = at.length;
    this.tops = new Float64Array(n);
    this.before = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) {
      this.tops[k] = at[k] * rowHeight + this.before[k];
      this.before[k + 1] = this.before[k] + extra[k];
    }
    this.total = count * rowHeight + this.before[n];
  }

  /** Number of tall rows with an index below `index`. */
  private below(index: number): number {
    let lo = 0;
    let hi = this.at.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.at[mid] < index) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  top(index: number): number {
    return index * this.rowHeight + this.before[this.below(index)];
  }

  height(index: number): number {
    const k = this.below(index);
    return k < this.at.length && this.at[k] === index
      ? this.rowHeight + this.extra[k]
      : this.rowHeight;
  }

  indexAt(y: number): number {
    if (this.count === 0) return 0;
    // The last tall row that starts at or above y.
    let lo = 0;
    let hi = this.tops.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.tops[mid] <= y) lo = mid + 1;
      else hi = mid;
    }
    let index: number;
    if (lo === 0) {
      index = Math.floor(y / this.rowHeight);
    } else {
      const k = lo - 1;
      const end = this.tops[k] + this.rowHeight + this.extra[k];
      index = y < end ? this.at[k] : this.at[k] + 1 + Math.floor((y - end) / this.rowHeight);
    }
    return index < 0 ? 0 : index >= this.count ? this.count - 1 : index;
  }
}

/** Tallest scrollable body the grid creates. Safe in every current engine. */
export const MAX_BODY_HEIGHT = 8_000_000;
/** Physical pixels kept free near the ends of a scaled body. */
const EDGE_ROOM = 200_000;

/**
 * Maps between the scroll container's physical `scrollTop` and the exact virtual offset.
 *
 * Below MAX_BODY_HEIGHT the two are equal. Above it there are two ways a position comes about:
 *
 * - Someone else put the scroll container there (a `scrollTop` assignment, a scrollbar drag,
 *   `scrollTo`): the physical position is the truth and the virtual one is a pure proportional
 *   function of it. The grid never answers such a position by moving the container.
 * - A wheel or touch gesture moved it (`precise`): the content moves by the same number of
 *   pixels, the virtual position drifts away from the proportional one, and the container is
 *   re-anchored when the gesture reaches a physical end early or has stopped. Whether a movement
 *   belongs to the gesture is decided by its size: up to one viewport height always does, and
 *   beyond that as far as the gesture's own events account for (`allowance`: the distance the
 *   wheel events asked for, or the finger travelled), so one wheel step of several viewports is
 *   still exact while a far jump assigned during a gesture is still a position.
 */
export class ScrollScale {
  /** Height of all rows. */
  virtualHeight = 0;
  /** Height of the scrollable body element. */
  bodyHeight = 0;
  /** Visible height of the body. */
  viewportHeight = 0;
  /** Exact top of the viewport in virtual pixels. */
  virtualTop = 0;
  /** `virtualTop - scrollTop`: subtract from a row's virtual top to get its physical top. */
  offset = 0;
  private lastPhysical = 0;
  /** The position was put there from outside; it is kept as it is when sizes change. */
  private external = false;
  /** A gesture moved the content 1:1, so `scrollTop` no longer is the proportional position. */
  private drifted = false;

  get scaled(): boolean {
    return this.virtualHeight > this.bodyHeight;
  }

  get maxVirtualTop(): number {
    return Math.max(0, this.virtualHeight - this.viewportHeight);
  }

  get maxPhysicalTop(): number {
    return Math.max(0, this.bodyHeight - this.viewportHeight);
  }

  /** The physical scrollTop this scale last saw or asked for. */
  get physicalTop(): number {
    return this.lastPhysical;
  }

  /** Update sizes. Returns the physical scrollTop that keeps the current position. */
  resize(virtualHeight: number, viewportHeight: number): number {
    this.virtualHeight = virtualHeight;
    this.bodyHeight = Math.min(virtualHeight, MAX_BODY_HEIGHT);
    this.viewportHeight = viewportHeight;
    if (this.external) {
      // Keep the container where it was put (the browser clamps it to the new range).
      const physical = Math.min(this.lastPhysical, this.maxPhysicalTop);
      this.place(physical, false);
      return physical;
    }
    return this.moveTo(this.virtualTop);
  }

  /** Go to an exact virtual offset. Returns the physical scrollTop to apply. */
  moveTo(virtualTop: number): number {
    const top = Math.min(Math.max(0, virtualTop), this.maxVirtualTop);
    this.virtualTop = top;
    const physical = this.project(top);
    this.offset = top - physical;
    this.lastPhysical = physical;
    this.external = false;
    this.drifted = false;
    return physical;
  }

  /** Take a physical position as the truth: the virtual position is its proportional image. */
  private place(physical: number, atEnd: boolean): void {
    const maxPhysical = this.maxPhysicalTop;
    const maxVirtual = this.maxVirtualTop;
    if (!this.scaled) {
      this.virtualTop = Math.min(Math.max(0, physical), maxVirtual);
    } else if (atEnd || physical >= maxPhysical - 1) {
      this.virtualTop = maxVirtual;
    } else if (physical <= 0) {
      this.virtualTop = 0;
    } else {
      this.virtualTop = Math.min((physical / maxPhysical) * maxVirtual, maxVirtual);
    }
    this.offset = this.virtualTop - physical;
    this.lastPhysical = physical;
    this.external = true;
    this.drifted = false;
  }

  /** Physical position that represents a virtual offset proportionally. */
  private project(virtualTop: number): number {
    if (!this.scaled) return virtualTop;
    const maxVirtual = this.maxVirtualTop;
    const maxPhysical = this.maxPhysicalTop;
    if (maxVirtual <= 0) return 0;
    let physical = Math.round((virtualTop / maxVirtual) * maxPhysical);
    // Near either end keep as much physical room as there is virtual distance left, so small
    // scroll movements can always reach the very first and last row.
    physical = Math.max(physical, Math.min(virtualTop, EDGE_ROOM));
    physical = Math.min(physical, maxPhysical - Math.min(maxVirtual - virtualTop, EDGE_ROOM));
    return Math.round(physical);
  }

  /**
   * The browser reports that it actually applied `physical` after `moveTo` (it rounds and clamps).
   * Keeps the virtual position and absorbs the difference into the offset.
   */
  settle(physical: number): void {
    this.offset = this.virtualTop - physical;
    this.lastPhysical = physical;
  }

  /**
   * The container is at `physical` and the grid did not put it there. `precise` says a wheel or
   * touch gesture is under way; `atEnd` that the container cannot scroll further down;
   * `allowance` how far the events of that gesture can have moved it at most.
   * Returns a physical position to apply when a gesture needs re-anchoring, else null. It is
   * always null for a position that did not come from a gesture.
   */
  scrolled(physical: number, precise = false, atEnd = false, allowance = 0): number | null {
    if (physical === this.lastPhysical) return null;
    const delta = physical - this.lastPhysical;
    if (!this.scaled || !precise || Math.abs(delta) > Math.max(this.viewportHeight, allowance, 1)) {
      this.place(physical, atEnd);
      return null;
    }
    // A small movement by a gesture: content moves by exactly the scrolled distance.
    this.lastPhysical = physical;
    this.virtualTop = Math.min(Math.max(0, this.virtualTop + delta), this.maxVirtualTop);
    this.offset = this.virtualTop - physical;
    this.external = false;
    this.drifted = true;
    // Running into a physical edge before the virtual one: re-anchor so scrolling can continue.
    const atEdge = physical <= 0 || atEnd || physical >= this.maxPhysicalTop;
    const atVirtualEdge = this.virtualTop <= 0 || this.virtualTop >= this.maxVirtualTop;
    if (atEdge && !atVirtualEdge) return this.moveTo(this.virtualTop);
    return null;
  }

  /**
   * Physical position to apply when a gesture has stopped, so the scrollbar thumb is truthful;
   * null when no gesture moved the content or it is already there.
   */
  reanchor(): number | null {
    if (!this.scaled || !this.drifted) return null;
    this.drifted = false;
    const projected = this.project(this.virtualTop);
    if (projected === this.lastPhysical) return null;
    return this.moveTo(this.virtualTop);
  }
}
