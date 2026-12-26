/**
 * Touch and pointer slice: cell ranges for a finger. A long press on a data cell starts a range
 * and a drag in the same gesture extends it; afterwards two handles at the corners of the range
 * resize it. See INTERNALS.md, "Touch".
 */
import type { AeGridRange, AeGridResolvedRange } from '../types.js';
import { announce } from './announce.js';
import type { CellRef, GridHost, GridLayer, LaidCol } from './contracts.js';

/** How long a finger must rest on a cell (ms). Android reports a long press after about this. */
const LONG_PRESS = 450;
/** Movement that makes a press a pan (px). */
const SLOP = 10;
/** Distance from an edge of the body at which a drag scrolls (px). */
const EDGE = 32;
/** Side of a handle's touch target (px); the visible knob is smaller (styles.ts). */
const HANDLE = 44;

interface GridElement extends HTMLElement {
  cellSelection: 'range' | 'none';
  ranges: AeGridResolvedRange[];
  readonly scrollElement: HTMLElement | null;
}

interface Corner {
  row: number;
  col: string;
}

interface Selecting {
  pointerId: number;
  anchor: Corner;
  focus: Corner;
  /** Ranges kept in front of the one being changed. */
  others: AeGridRange[];
  x: number;
  y: number;
  frame: number;
}

export function touchLayer(): GridLayer {
  let host: GridHost | null = null;
  /** A touch rests on a cell and may become a long press. */
  let press: { pointerId: number; x: number; y: number; cell: Corner; timer: number } | null = null;
  let selecting: Selecting | null = null;
  /** The last pointer that touched the grid was a finger: the range has handles. */
  let coarse = false;
  let handles: [HTMLElement, HTMLElement] | null = null;
  let handleKey = '';

  const grid = () => (host as GridHost).element as GridElement;
  const rtl = () => getComputedStyle((host as GridHost).element).direction === 'rtl';

  // ---------------------------------------------------------------- geometry

  /** The visible part of the body, in client coordinates. */
  function bodyBox(): { left: number; right: number; top: number; bottom: number } | null {
    const h = host as GridHost;
    const viewport = grid().scrollElement;
    if (!viewport) return null;
    const rect = viewport.getBoundingClientRect();
    const left = rect.left + viewport.clientLeft;
    const top = rect.top + viewport.clientTop + viewport.clientHeight - h.bodyHeight;
    return { left, right: left + viewport.clientWidth, top, bottom: top + h.bodyHeight };
  }

  /** The data cell under a point (clamped into the body), from the row metrics and the layout. */
  function cellAt(x: number, y: number): Corner | null {
    const h = host as GridHost;
    const box = bodyBox();
    const layout = h.layout;
    const rows = h.view.rowCount;
    if (!box || rows === 0) return null;
    const cy = Math.min(box.bottom - 1, Math.max(box.top, y));
    const cx = Math.min(box.right - 1, Math.max(box.left, x));
    const row = h.metrics.indexAt(h.virtualTop + (cy - box.top));
    // Distance from the inline start of the viewport.
    const inView = rtl() ? box.right - cx : cx - box.left;
    const width = h.viewportWidth;
    let list: readonly LaidCol[];
    let local: number;
    if (layout.left.length > 0 && inView < layout.leftWidth) {
      list = layout.left;
      local = inView;
    } else if (layout.right.length > 0 && inView >= width - layout.rightWidth) {
      list = layout.right;
      local = inView - (width - layout.rightWidth);
    } else {
      list = layout.center;
      local = inView + h.scrollX - layout.leftWidth;
    }
    let found: LaidCol | null = null;
    for (const laid of list) {
      if (laid.col.special) continue;
      // The last data column that starts at or before the point; the first one otherwise.
      if (found === null || laid.x <= local) found = laid;
      if (laid.x > local) break;
    }
    if (!found) {
      found = layout.cols.find((laid) => !laid.col.special) ?? null;
      if (!found) return null;
    }
    return { row, col: found.col.id };
  }

  /**
   * Inline position, in body coordinates, of an edge of a column; null when that edge is not in
   * sight (scrolled under a pinned region or out of the viewport).
   */
  function columnEdge(laid: LaidCol, end: boolean): number | null {
    const h = host as GridHost;
    const layout = h.layout;
    const scrollX = h.scrollX;
    const offset = laid.x + (end ? laid.width : 0);
    const leftCount = layout.left.length;
    if (laid.index < leftCount) return scrollX + offset;
    const bandEnd = scrollX + h.viewportWidth - layout.rightWidth;
    if (laid.index >= leftCount + layout.center.length) return bandEnd + offset;
    const at = layout.leftWidth + offset;
    return at < scrollX + layout.leftWidth || at > bandEnd ? null : at;
  }

  // ---------------------------------------------------------------- the range

  function apply(state: Selecting): void {
    (host as GridHost).setCellRanges(
      [
        ...state.others,
        {
          startRow: state.anchor.row,
          endRow: state.focus.row,
          startColumn: state.anchor.col,
          endColumn: state.focus.col,
        },
      ],
      'user',
    );
  }

  /** Extend the range to the cell under the finger, and scroll while the finger is at an edge. */
  function track(): void {
    const h = host;
    const state = selecting;
    if (!h || !state) return;
    const cell = cellAt(state.x, state.y);
    if (cell && (cell.row !== state.focus.row || cell.col !== state.focus.col)) {
      state.focus = cell;
      apply(state);
    }
    const box = bodyBox();
    if (!box || state.frame) return;
    const layout = h.layout;
    const start = box.left + (rtl() ? layout.rightWidth : layout.leftWidth);
    const end = box.right - (rtl() ? layout.leftWidth : layout.rightWidth);
    const dy = state.y < box.top + EDGE ? -1 : state.y > box.bottom - EDGE ? 1 : 0;
    let dx = state.x < start + EDGE ? -1 : state.x > end - EDGE ? 1 : 0;
    if (rtl()) dx = -dx;
    if (dx === 0 && dy === 0) return;
    state.frame = requestAnimationFrame(() => {
      if (selecting !== state || !host) return;
      state.frame = 0;
      // Exact pixels through the grid, also where scrolling is scaled.
      if (host.scrollBy(dx * 12, dy * Math.max(8, Math.round(host.bodyHeight / 16)))) track();
    });
  }

  function onMove(event: PointerEvent): void {
    if (press && event.pointerId === press.pointerId) {
      if (Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) > SLOP) endPress();
    }
    if (selecting && event.pointerId === selecting.pointerId) {
      selecting.x = event.clientX;
      selecting.y = event.clientY;
      event.preventDefault();
      track();
    }
  }

  function onUp(event: PointerEvent): void {
    if (press && event.pointerId === press.pointerId) endPress();
    if (selecting && event.pointerId === selecting.pointerId) endSelecting();
  }

  function listen(on: boolean): void {
    const change = on ? window.addEventListener : window.removeEventListener;
    change.call(window, 'pointermove', onMove as EventListener);
    change.call(window, 'pointerup', onUp as EventListener);
    change.call(window, 'pointercancel', onUp as EventListener);
  }

  function endPress(): void {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    if (!selecting) listen(false);
  }

  function endSelecting(): void {
    if (!selecting) return;
    cancelAnimationFrame(selecting.frame);
    selecting = null;
    (host as GridHost).overlay.removeAttribute('data-touch-select');
    if (!press) listen(false);
    // The click that ends the gesture must not move the active cell or toggle a row.
    const swallow = (event: Event) => event.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
  }

  function beginSelecting(
    pointerId: number,
    anchor: Corner,
    focus: Corner,
    others: AeGridRange[],
    x: number,
    y: number,
  ): void {
    const h = host as GridHost;
    endSelecting();
    selecting = { pointerId, anchor, focus, others, x, y, frame: 0 };
    // While this is set, the grid's `touchmove` listener keeps the browser from panning.
    h.overlay.setAttribute('data-touch-select', '');
    listen(true);
  }

  /** The finger rested: the cell under it becomes a range of one cell, and the active cell. */
  function longPress(): void {
    const h = host;
    const held = press;
    if (!h || !held) return;
    press = null;
    coarse = true;
    h.setActive(held.cell.row, held.cell.col, true, false);
    beginSelecting(held.pointerId, held.cell, held.cell, [], held.x, held.y);
    apply(selecting as Selecting);
    announce(h.msg('touchSelectionStarted'));
  }

  /** While a range is being dragged the browser must not pan, select text or open its menu. */
  const onTouchMove = (event: TouchEvent): void => {
    if (!host || !event.cancelable) return;
    if (selecting || host.overlay.matches('[data-reordering], [data-row-dragging]')) {
      event.preventDefault();
    }
  };

  const onContextMenu = (event: Event): void => {
    if (selecting) {
      event.preventDefault();
    } else if (press) {
      // The browser's own long press came first: it is the same signal.
      event.preventDefault();
      clearTimeout(press.timer);
      longPress();
    }
  };

  // ---------------------------------------------------------------- handles

  function onHandleDown(event: PointerEvent): void {
    const h = host;
    if (!h || event.button !== 0) return;
    const ranges = grid().ranges;
    const last = ranges[ranges.length - 1];
    if (!last) return;
    event.preventDefault();
    event.stopPropagation();
    const end = (event.currentTarget as HTMLElement).hasAttribute('data-end');
    const startCorner = { row: last.startRow, col: last.startColumn };
    const endCorner = { row: last.endRow, col: last.endColumn };
    // The corner that is not dragged stays where it is.
    beginSelecting(
      event.pointerId,
      end ? startCorner : endCorner,
      end ? endCorner : startCorner,
      ranges.slice(0, -1),
      event.clientX,
      event.clientY,
    );
  }

  function removeHandles(): void {
    if (!handles) return;
    for (const el of handles) el.remove();
    handles = null;
    handleKey = '';
  }

  function layoutHandles(): void {
    const h = host as GridHost;
    const ranges = coarse && grid().cellSelection === 'range' ? grid().ranges : [];
    const last = ranges[ranges.length - 1];
    if (!last) {
      removeHandles();
      return;
    }
    if (!handles) {
      const make = (end: boolean) => {
        const el = document.createElement('div');
        el.className = 'range-handle';
        el.setAttribute('part', 'range-handle');
        // Not in the accessibility tree: the keyboard extends ranges with Shift+arrows.
        el.setAttribute('aria-hidden', 'true');
        if (end) el.setAttribute('data-end', '');
        el.addEventListener('pointerdown', onHandleDown);
        // A press on a handle is not a press on the cell under it.
        el.addEventListener('click', (event) => event.stopPropagation());
        h.body.appendChild(el);
        return el;
      };
      handles = [make(false), make(true)];
      handleKey = '';
    }
    const metrics = h.metrics;
    const startCol = h.layout.byId.get(last.startColumn);
    const endCol = h.layout.byId.get(last.endColumn);
    const x0 = startCol ? columnEdge(startCol, false) : null;
    const x1 = endCol ? columnEdge(endCol, true) : null;
    // The total row is shown in a band below the scrolling rows, where a handle inside the body
    // could not be reached: a corner on that row has its handle on the body's lower edge, which
    // is where the rectangle passes into the band.
    const hosted = h.bandRow;
    const edge =
      Math.min(h.virtualTop + h.bodyHeight, hosted >= 0 ? metrics.top(hosted) : Infinity) -
      h.scrollOffset;
    const y0 = last.startRow === hosted ? edge : metrics.top(last.startRow) - h.scrollOffset;
    const y1 =
      last.endRow === hosted
        ? edge
        : // The lower edge of the row's cells: an open detail below them is not in the range.
          metrics.top(last.endRow) + h.rowHeight - h.scrollOffset;
    const visible = (y: number) =>
      y + h.scrollOffset >= h.virtualTop - 1 &&
      y + h.scrollOffset <= h.virtualTop + h.bodyHeight + 1;
    const half = HANDLE / 2;
    const key = `${x0}|${x1}|${y0}|${y1}|${h.virtualTop}|${h.bodyHeight}`;
    if (key === handleKey) return;
    handleKey = key;
    const place = (el: HTMLElement, x: number | null, y: number) => {
      const shown = x !== null && visible(y);
      el.hidden = !shown;
      if (shown)
        el.style.cssText = `top:${y - half}px;inset-inline-start:${(x as number) - half}px`;
    };
    place(handles[0], x0, y0);
    place(handles[1], x1, y1);
  }

  // ---------------------------------------------------------------- the layer

  return {
    name: 'touch',

    connect(next) {
      host = next;
      // Not passive: it must be able to stop the pan once a long press has started a range.
      next.element.addEventListener('touchmove', onTouchMove, { passive: false });
      next.element.addEventListener('contextmenu', onContextMenu);
    },

    disconnect() {
      endPress();
      if (selecting) endSelecting();
      // The listeners on `window` go; those on the grid itself stay, because `connect` runs
      // once and they are needed again when the grid is put back. The handles are laid out again
      // by the next paint.
      listen(false);
      removeHandles();
    },

    pointerdown(event: PointerEvent, hit: CellRef | null) {
      const h = host;
      if (!h) return false;
      const touch = event.pointerType === 'touch';
      // Handles are for fingers: a mouse or pen press takes them away again.
      if (coarse !== touch && !(event.target as Element | null)?.closest?.('.range-handle')) {
        coarse = touch;
        if (!touch) removeHandles();
      }
      endPress();
      if (!touch || !event.isPrimary || grid().cellSelection !== 'range') return false;
      if (!hit || hit.row < 0 || hit.col.col.special) return false;
      const cell = { row: hit.row, col: hit.col.col.id };
      press = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        cell,
        timer: window.setTimeout(longPress, LONG_PRESS),
      };
      listen(true);
      // Not claimed: a tap still makes the cell active and selects its row.
      return false;
    },

    afterPaint() {
      if (!host) return;
      layoutHandles();
      // A range that was dragged ends where its rows went (a sort, a filter): stop the drag.
      if (selecting && grid().ranges.length === 0) endSelecting();
    },
  };
}
