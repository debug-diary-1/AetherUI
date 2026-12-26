/**
 * Charts slice: what a sparkline cell shows beyond its line. The points of interest (first, last,
 * lowest, highest, negative), the bars of a `column` sparkline by sign, the axis line, and the
 * tooltip of one point with the pointer and the keyboard. The numbers are placed exactly as
 * `sparkPath` (`cell-spec.ts`) places them, so a marker sits on the line it marks.
 */
import { announce } from './announce.js';
import type { CellSpec } from './cell-spec.js';
import type { CellRef, GridHost } from './contracts.js';
import type { MessageKey } from './messages.js';

export const SPARK_FIRST = 1;
export const SPARK_LAST = 2;
export const SPARK_MIN = 4;
export const SPARK_MAX = 8;
export const SPARK_NEGATIVE = 16;
export const SPARK_ALL = 31;

export const SPARK_POINT_NAMES: Readonly<Record<string, number>> = {
  first: SPARK_FIRST,
  last: SPARK_LAST,
  min: SPARK_MIN,
  max: SPARK_MAX,
  negative: SPARK_NEGATIVE,
};

export interface SparkGeometry {
  readonly count: number;
  /** Centre of point `i` along the width. */
  x(index: number): number;
  y(index: number): number;
  /** Where zero is, or the edge nearest to it when the numbers do not reach zero. */
  readonly base: number;
  readonly lowest: number;
  readonly highest: number;
  /** Bars: the `d` of the bars whose index passes the test. */
  bars(pick: (index: number) => boolean): string;
}

const r = (n: number) => Math.round(n * 100) / 100;

/**
 * Where the points of a sparkline stand along its width. Without `at` they are spread evenly
 * (a line from edge to edge, bars in equal slots); with `at` (the share of the width of each
 * point, 0 to 1, ascending: an x axis of numbers or of time) a point stands at its share, and a
 * bar is as wide as the nearest two points allow, with half of that room at both ends.
 */
export function sparkPlaces(
  count: number,
  at: readonly number[] | null,
  bars: boolean,
  width: number,
): { x(index: number): number; bar: number } {
  if (!at || at.length !== count) {
    const slot = count > 0 ? width / count : width;
    const stepX = count > 1 ? width / (count - 1) : 0;
    return {
      x: (index) => (bars ? r((index + 0.5) * slot) : count > 1 ? r(index * stepX) : width / 2),
      bar: Math.max(0.5, slot * 0.8),
    };
  }
  if (!bars) return { x: (index) => r(at[index] * width), bar: 0 };
  let gap = 1;
  for (let i = 1; i < count; i++) {
    const step = at[i] - at[i - 1];
    if (step > 0 && step < gap) gap = step;
  }
  // The shares are of the room between the middles of the first and the last bar.
  const slot = Math.max(
    width / Math.max(count, 1) / 8,
    Math.min(width / count, (width * gap) / (1 + gap)),
  );
  return {
    x: (index) => r(slot / 2 + at[index] * (width - slot)),
    bar: Math.max(0.5, slot * 0.8),
  };
}

export function sparkGeometry(
  values: readonly number[],
  variant: CellSpec['variant'],
  width: number,
  height: number,
  at: readonly number[] | null = null,
): SparkGeometry {
  const count = values.length;
  let low = Infinity;
  let high = -Infinity;
  let lowest = 0;
  let highest = 0;
  for (let i = 0; i < count; i++) {
    if (values[i] < low) {
      low = values[i];
      lowest = i;
    }
    if (values[i] > high) {
      high = values[i];
      highest = i;
    }
  }
  const bars = variant === 'bar' || variant === 'column';
  if (variant !== 'line') {
    if (low > 0) low = 0;
    if (high < 0) high = 0;
  }
  const span = high - low || 1;
  const pad = 1;
  // Two numbers at the ends of what a double holds are further apart than a double can say:
  // their distance is then taken at half scale.
  const share = Number.isFinite(span)
    ? (value: number) => (value - low) / span
    : (value: number) => (value / 2 - low / 2) / (high / 2 - low / 2);
  const yOf = (value: number) => r(pad + (1 - share(value)) * (height - 2 * pad));
  const base = yOf(Math.min(Math.max(0, low), high));
  const places = sparkPlaces(count, at, bars, width);
  const bar = places.bar;
  return {
    count,
    x: places.x,
    y: (index) => yOf(values[index]),
    base,
    lowest,
    highest,
    bars(pick) {
      let d = '';
      for (let i = 0; i < count; i++) {
        if (!pick(i)) continue;
        const top = yOf(values[i]);
        const x = r(places.x(i) - bar / 2);
        const h = Math.abs(base - top) < 0.5 ? 0.5 : r(base - top);
        d += `M${x} ${base}v${-h}h${r(bar)}v${h}z`;
      }
      return d;
    },
  };
}

/** Which of the points of interest point `index` is: a set of `SPARK_*` bits. */
export function sparkKinds(
  values: readonly number[],
  geometry: SparkGeometry,
  index: number,
): number {
  let kinds = 0;
  if (index === 0) kinds |= SPARK_FIRST;
  if (index === values.length - 1) kinds |= SPARK_LAST;
  if (index === geometry.lowest) kinds |= SPARK_MIN;
  if (index === geometry.highest) kinds |= SPARK_MAX;
  if (values[index] < 0) kinds |= SPARK_NEGATIVE;
  return kinds;
}

/** A dot per chosen point: a subpath without length, which a round line cap turns into a disc. */
export function sparkDots(geometry: SparkGeometry, pick: (index: number) => boolean): string {
  let d = '';
  for (let i = 0; i < geometry.count; i++) {
    if (pick(i)) d += `M${geometry.x(i)} ${geometry.y(i)}h0`;
  }
  return d;
}

// ---------------------------------------------------------------- the tooltip of a point

const SVG = 'http://www.w3.org/2000/svg';

/** A sparkline on display whose points have tooltips. */
export interface SparkWidget {
  root: SVGSVGElement;
  values: readonly number[];
  /** Where the points stand (shares of the width), when they are not spread evenly. */
  at: readonly number[] | null;
  /** What each point is called by its x, when the points have one. */
  names: readonly string[] | null;
  variant: CellSpec['variant'];
  /** Changes with what the widget shows. */
  key: string;
}

export interface SparkPoints {
  connect(host: GridHost): void;
  /** Keys on the active cell when it shows a sparkline with tooltips. */
  keydown(host: GridHost, event: KeyboardEvent, active: CellRef): boolean;
  /** The tooltip goes when its cell moved or shows something else. */
  afterPaint(): void;
  hide(): void;
}

const NOTES: ReadonlyArray<[number, MessageKey]> = [
  [SPARK_FIRST, 'sparkFirst'],
  [SPARK_LAST, 'sparkLast'],
  [SPARK_MIN, 'sparkLowest'],
  [SPARK_MAX, 'sparkHighest'],
  [SPARK_NEGATIVE, 'sparkNegative'],
];

/**
 * The tooltip of one sparkline point: one for the grid, inside the cell it describes and shown in
 * the top layer. The pointer shows the point under it; Alt+ArrowLeft/ArrowRight/Home/End walk the
 * points of the active cell and say them; Escape, another key, a scroll or a change closes it.
 */
export function createSparkPoints(
  widgetOf: (cell: HTMLElement | null) => SparkWidget | null,
  number: (host: GridHost, value: number) => string,
  width: number,
  height: number,
): SparkPoints {
  let host: GridHost | null = null;
  let tip: {
    cell: HTMLElement;
    root: SVGSVGElement;
    key: string;
    index: number;
    top: number;
    x: number;
  } | null = null;
  let el: HTMLElement | null = null;
  let cursor: SVGPathElement | null = null;
  const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

  /** The Escape key press that closed the tooltip from the listener on the document. */
  let closedBy: KeyboardEvent | null = null;

  function onDocumentKey(event: KeyboardEvent): void {
    // Escape takes the tooltip away wherever the focus is. From a cell of the grid the key press
    // is used up by that (see `keydown`); from anywhere else it goes on to what has the focus.
    if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || !tip) return;
    hide();
    closedBy = event;
  }

  function hide(): void {
    if (!tip) return;
    el?.remove();
    cursor?.remove();
    tip = null;
    document.removeEventListener('keydown', onDocumentKey, true);
  }

  /** What the tooltip of a point says: its place, its value and what is special about it. */
  function textOf(
    h: GridHost,
    values: readonly number[],
    index: number,
    kinds: number,
    names: readonly string[] | null,
  ): string {
    const notes: string[] = [];
    for (const [bit, key] of NOTES) if (kinds & bit) notes.push(h.msg(key));
    let list = notes.join(', ');
    try {
      list = new Intl.ListFormat(h.locale, { style: 'short', type: 'unit' }).format(notes);
    } catch {
      // The joined list stands.
    }
    // A point with an x is called by it; one without, by its place in the row.
    const named = names !== null && names[index] !== undefined && names[index] !== '';
    return h.msg(
      named
        ? notes.length > 0
          ? 'sparkPointAtNoted'
          : 'sparkPointAt'
        : notes.length > 0
          ? 'sparkPointNoted'
          : 'sparkPoint',
      {
        index: index + 1,
        count: values.length,
        x: named ? (names as readonly string[])[index] : '',
        value: number(h, values[index]),
        notes: list,
      },
    );
  }

  function show(h: GridHost, cell: HTMLElement, widget: SparkWidget, index: number): string {
    const geometry = sparkGeometry(widget.values, widget.variant, width, height, widget.at);
    const text = textOf(
      h,
      widget.values,
      index,
      sparkKinds(widget.values, geometry, index),
      widget.names,
    );
    // Without the top layer a tooltip inside the cell would be clipped by it.
    if (!topLayer) return text;
    if (!el || !cursor) {
      el = document.createElement('div');
      el.className = 'tooltip cell-sparkline-tip';
      el.setAttribute('part', 'sparkline-tooltip');
      el.setAttribute('role', 'tooltip');
      el.setAttribute('popover', 'manual');
      cursor = document.createElementNS(SVG, 'path');
      cursor.setAttribute('class', 'cell-sparkline-cursor');
    }
    if (!tip) document.addEventListener('keydown', onDocumentKey, true);
    el.textContent = text;
    cursor.setAttribute('d', `M${geometry.x(index)} ${geometry.y(index)}h0`);
    if (cursor.parentNode !== widget.root) widget.root.appendChild(cursor);
    // Inside the cell it describes: `role="grid"` may only own rows.
    if (el.parentNode !== cell) cell.appendChild(el);
    if (!el.matches(':popover-open')) el.showPopover();
    tip = { cell, root: widget.root, key: widget.key, index, top: h.virtualTop, x: h.scrollX };
    const rect = widget.root.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const px = rect.left + (geometry.x(index) / width) * rect.width;
    const above = rect.top - 6 - box.height;
    el.style.top = `${above >= 4 ? above : rect.bottom + 6}px`;
    el.style.left = `${Math.max(4, Math.min(px - box.width / 2, window.innerWidth - box.width - 4))}px`;
    return text;
  }

  function onPointerMove(event: PointerEvent): void {
    const h = host;
    // A finger has no hover.
    if (!h || event.pointerType === 'touch' || !(event.target instanceof Element)) return;
    const cell = event.target.closest<HTMLElement>('[role="gridcell"]');
    const widget = widgetOf(cell);
    if (!cell || !widget) {
      hide();
      return;
    }
    const rect = widget.root.getBoundingClientRect();
    const count = widget.values.length;
    if (rect.width <= 0 || event.clientX < rect.left - 4 || event.clientX > rect.right + 4) {
      hide();
      return;
    }
    const share = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const bars = widget.variant === 'bar' || widget.variant === 'column';
    let index: number;
    if (widget.at && widget.at.length === count) {
      // Points that stand where their x is: the one nearest to the pointer.
      const places = sparkPlaces(count, widget.at, bars, width);
      const x = share * width;
      index = 0;
      for (let i = 1; i < count; i++) {
        if (Math.abs(places.x(i) - x) < Math.abs(places.x(index) - x)) index = i;
      }
    } else {
      index = Math.min(
        count - 1,
        bars ? Math.floor(share * count) : Math.round(share * (count - 1)),
      );
    }
    if (tip && tip.cell === cell && tip.index === index && tip.key === widget.key) return;
    show(h, cell, widget, index);
  }

  function onPointerOut(event: PointerEvent): void {
    if (!tip) return;
    const to = event.relatedTarget;
    if (!(to instanceof Node) || !tip.cell.contains(to)) hide();
  }

  return {
    connect(h) {
      host = h;
      // On the grid's own body: they stay for the lifetime of the element.
      h.body.addEventListener('pointermove', onPointerMove);
      h.body.addEventListener('pointerout', onPointerOut);
      h.body.addEventListener('focusout', hide);
    },

    keydown(h, event, active) {
      if (event === closedBy) {
        closedBy = null;
        return true;
      }
      const walks =
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'Home' ||
          event.key === 'End');
      if (!walks) {
        // Any other key leaves the point: the active cell may move.
        if (event.key !== 'Alt') hide();
        return false;
      }
      const cell = h.cellElement(active.row, active.col.col.id);
      const widget = widgetOf(cell);
      if (!cell || !widget) return false;
      const last = widget.values.length - 1;
      const at = tip && tip.cell === cell && tip.key === widget.key ? tip.index : -1;
      let index: number;
      if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = last;
      else if (at < 0) index = event.key === 'ArrowRight' ? 0 : last;
      else index = Math.min(last, Math.max(0, at + (event.key === 'ArrowRight' ? 1 : -1)));
      announce(show(h, cell, widget, index));
      return true;
    },

    afterPaint() {
      const h = host;
      if (!tip || !h) return;
      const widget = widgetOf(tip.cell);
      if (
        !widget ||
        widget.root !== tip.root ||
        widget.key !== tip.key ||
        !tip.cell.isConnected ||
        h.virtualTop !== tip.top ||
        h.scrollX !== tip.x
      ) {
        hide();
      }
    },

    hide,
  };
}
