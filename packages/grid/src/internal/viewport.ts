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

/** Tallest scrollable body the grid creates. Safe in every current engine. */
export const MAX_BODY_HEIGHT = 8_000_000;
/** Physical pixels kept free near the ends of a scaled body. */
const EDGE_ROOM = 200_000;

/**
 * Maps between the scroll container's physical `scrollTop` and the exact virtual offset.
 *
 * Below MAX_BODY_HEIGHT the two are equal. Above it, small scroll movements (wheel, keyboard,
 * touch) move the content by the same number of pixels, and large jumps (dragging the scrollbar
 * thumb) map proportionally, so both precise scrolling and "drag to the end" work.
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

  get scaled(): boolean {
    return this.virtualHeight > this.bodyHeight;
  }

  get maxVirtualTop(): number {
    return Math.max(0, this.virtualHeight - this.viewportHeight);
  }

  get maxPhysicalTop(): number {
    return Math.max(0, this.bodyHeight - this.viewportHeight);
  }

  /** Update sizes. Returns the physical scrollTop that keeps the current virtual position. */
  resize(virtualHeight: number, viewportHeight: number): number {
    this.virtualHeight = virtualHeight;
    this.bodyHeight = Math.min(virtualHeight, MAX_BODY_HEIGHT);
    this.viewportHeight = viewportHeight;
    return this.moveTo(this.virtualTop);
  }

  /** Go to an exact virtual offset. Returns the physical scrollTop to apply. */
  moveTo(virtualTop: number): number {
    const top = Math.min(Math.max(0, virtualTop), this.maxVirtualTop);
    this.virtualTop = top;
    const physical = this.project(top);
    this.offset = top - physical;
    this.lastPhysical = physical;
    return physical;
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
   * The user scrolled the container to `physical`. Updates `virtualTop`.
   * Returns a physical position to re-apply when the projection needs re-anchoring, else null.
   */
  scrolled(physical: number): number | null {
    if (physical === this.lastPhysical) return null;
    if (!this.scaled) {
      this.virtualTop = physical;
      this.offset = 0;
      this.lastPhysical = physical;
      return null;
    }
    const delta = physical - this.lastPhysical;
    this.lastPhysical = physical;
    const maxPhysical = this.maxPhysicalTop;
    if (Math.abs(delta) > Math.max(this.viewportHeight, 1)) {
      // A jump (scrollbar drag, scrollTop assignment): map the whole range proportionally.
      const maxVirtual = this.maxVirtualTop;
      this.virtualTop =
        physical >= maxPhysical
          ? maxVirtual
          : physical <= 0
            ? 0
            : (physical / maxPhysical) * maxVirtual;
      this.offset = this.virtualTop - physical;
      return null;
    }
    // A small movement: content moves by exactly the scrolled distance.
    this.virtualTop = Math.min(Math.max(0, this.virtualTop + delta), this.maxVirtualTop);
    this.offset = this.virtualTop - physical;
    // Running into a physical edge before the virtual one: re-anchor so scrolling can continue.
    const atEdge = physical <= 0 || physical >= maxPhysical;
    const atVirtualEdge = this.virtualTop <= 0 || this.virtualTop >= this.maxVirtualTop;
    if (atEdge && !atVirtualEdge) return this.moveTo(this.virtualTop);
    return null;
  }

  /** Physical position to apply when scrolling has stopped, so the scrollbar thumb is truthful; null if already there. */
  reanchor(): number | null {
    if (!this.scaled) return null;
    const projected = this.project(this.virtualTop);
    if (projected === this.lastPhysical) return null;
    return this.moveTo(this.virtualTop);
  }
}
