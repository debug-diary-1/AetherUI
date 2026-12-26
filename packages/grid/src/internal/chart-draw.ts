/**
 * Charts slice: drawing. `drawChart` fills an `<svg>` element from a computed chart
 * (`chart-data.ts`): axes with ticks that cover the values, one element per bar, point or slice
 * (each with its value in `data-value` and a name for assistive technology), and the pattern
 * definitions that tell series apart without colour. The elements are made with DOM calls and
 * text is set as text. Every colour arrives through `DrawPaint`, so the same code draws the
 * chart on screen (custom properties) and the file that is exported (resolved colours).
 * Loaded with `chart-view.ts`.
 */
import { MAX_CHART_SLICES } from './chart-spec.js';
import type { ChartModel, ChartSeries } from './chart-data.js';
import { drawable } from './chart-data.js';
import type { Clock } from './chart-time.js';
import { placeable, timeLabeller, timeShare, timeTicks } from './chart-time.js';
import type { Msg } from './messages.js';

const NS = 'http://www.w3.org/2000/svg';
const FONT = 11;
const PAD = 8;
/** Series colours before they repeat. */
export const CHART_COLORS = 8;
const TEXTURES = 7;
const DASHES = ['', '6 3', '2 3', '8 3 2 3', '1 4'];
/** Most value labels drawn next to marks (`labels`). */
const MAX_VALUE_LABELS = 300;

export interface DrawPaint {
  /** Colour of the n-th colour slot (0 to `CHART_COLORS` - 1). */
  color(index: number): string;
  text: string;
  axis: string;
  grid: string;
  bg: string;
  /** Font family written on the drawing; `''` leaves it to the stylesheet. */
  font: string;
}

export interface DrawOptions {
  width: number;
  height: number;
  rtl: boolean;
  /** Prefix of every id in the drawing; unique per chart on the page. */
  uid: string;
  paint: DrawPaint;
  /**
   * `auto`: colours, and patterns from the ninth series on. `all`: a pattern for every series.
   * `forced`: patterns in the system colours (forced colours).
   */
  texture: 'auto' | 'all' | 'forced';
  msg: Msg;
  /** An axis number. */
  tick(value: number): string;
  /** A value of a series, as its column formats it. */
  value(series: ChartSeries, value: number): string;
  /** `scatter`: an x value, as its column formats it (the name and the tooltip of a point). */
  x(value: number): string;
  /** `scatter`: a number of the x axis. */
  xTick(value: number): string;
  /** A time axis: the clock of the zone the dates are shown in, and the locale of its words. */
  clock: Clock;
  locale: string | undefined;
  /** A share (0 to 1) as a percentage. */
  percent(share: number): string;
  /** Draw the title and the legend inside the drawing (a file that stands on its own). */
  embed: boolean;
  /**
   * Only what takes room beside the drawing is worked out (the legend, the notes): nothing is
   * drawn. The panel lays those out first and then draws once, for the room that is left.
   */
  sketch?: boolean;
}

export interface DrawnMark {
  /**
   * The element of the mark; null where the marks of a series are one path (a chart of more
   * than `MAX_CHART_MARK_ELEMENTS` values). The view then stands one element in for the mark the
   * pointer or the keyboard is on, from `name`, `series`, `column`, `value` and `box`.
   */
  el: SVGElement | null;
  /** Lines of the tooltip. */
  tip(): string[];
  /** The name of the mark for assistive technology. */
  name(): string;
  series: string;
  column: number;
  /** The category of the model the mark is of; -1 where it is of none or of several. */
  category: number;
  /** Cross-filtering: whether the grid is filtered to the mark's category; null without a filter. */
  selected: boolean | null;
  value: number;
  /** `scatter`: the x value. */
  xValue?: number;
  /** Where the mark is, for the tooltip and the pointer: its centre. */
  x: number;
  y: number;
  /** The mark's rectangle in the drawing: x, y, width, height. */
  box: [number, number, number, number];
}

/**
 * Most marks a drawing holds as elements of their own. A chart of more values draws each series
 * as one path, so that no drawing costs more than a frame or two.
 */
export const MAX_CHART_MARK_ELEMENTS = 250;
/** Cross-filtering: outlines drawn around runs of categories the grid is filtered to. */
export const MAX_CHART_OUTLINES = 100;
/** Cross-filtering: how far the marks of categories outside the filter stand back. */
const DIM_OPACITY = 0.35;

export interface LegendEntry {
  /** Series id; `''` for an entry that is not a series (a slice of a pie). */
  key: string;
  label: string;
  slot: number;
  hidden: boolean;
  /** Marker shape of a line or scatter series, or -1 for a filled swatch. */
  shape: number;
}

export interface Drawn {
  /** `marks[row][column]`: a row is a series on display, a column a category (or point, or slice). */
  marks: Array<Array<DrawnMark | undefined>>;
  legend: LegendEntry[];
  /** What was left out of the drawing. */
  notes: string[];
  count: number;
}

function node<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(NS, tag);
  for (const name of Object.keys(attributes)) element.setAttribute(name, String(attributes[name]));
  if (parent) parent.appendChild(element);
  return element;
}

const round = (n: number) => Math.round(n * 100) / 100;

let measurer: CanvasRenderingContext2D | null | undefined;
/** Width of a label at the drawing's font size; an estimate where no canvas is to be had. */
function textWidth(text: string, size = FONT): number {
  if (measurer === undefined) {
    try {
      measurer = document.createElement('canvas').getContext('2d');
    } catch {
      measurer = null;
    }
  }
  if (!measurer) return text.length * size * 0.58;
  measurer.font = `${size}px system-ui, sans-serif`;
  return measurer.measureText(text).width;
}

/** Cut a label to a width, with an ellipsis. */
function fit(text: string, width: number): string {
  if (textWidth(text) <= width) return text;
  let cut = Math.max(1, Math.min(text.length, Math.floor(width / (FONT * 0.55))));
  while (cut > 1 && textWidth(`${text.slice(0, cut)}…`) > width) cut--;
  return `${text.slice(0, cut)}…`;
}

/**
 * Round numbers from at or below `low` to at or above `high`: steps of 1, 2 or 5 times a power
 * of ten. Computed by index, never by adding up, with a fixed most number of ticks, so no pair
 * of numbers makes it run long.
 */
export function niceTicks(low: number, high: number, target = 6): number[] {
  if (!(low <= high) || !drawable(low) || !drawable(high)) return [0, 1];
  if (low === high) {
    if (low === 0) high = 1;
    else if (low > 0) low = 0;
    else high = 0;
  }
  const rough = (high - low) / Math.max(1, Math.min(12, target));
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / magnitude;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitude;
  if (!(step > 0) || !Number.isFinite(step)) return [low, high];
  let first = Math.floor(low / step);
  let last = Math.ceil(high / step);
  for (let guard = 0; last - first > 12 && guard < 8; guard++) {
    step *= 2;
    first = Math.floor(low / step);
    last = Math.ceil(high / step);
  }
  const out: number[] = [];
  const count = Math.min(13, last - first);
  for (let k = 0; k <= count; k++) {
    const value = Number(((first + k) * step).toPrecision(12));
    if (Number.isFinite(value) && (out.length === 0 || value > out[out.length - 1]))
      out.push(value);
  }
  if (out.length < 2) return [low, high];
  // Rounding to twelve digits may leave an end a hair inside the values.
  if (out[0] > low) out[0] = low;
  if (out[out.length - 1] < high) out[out.length - 1] = high;
  return out;
}

/** The outline of a marker around the origin: circle, square, triangle, diamond. */
/** The same outlines at a place in the drawing: many markers in one path. */
function shapeAt(shape: number, r: number, x: number, y: number): string {
  const q = round(r);
  const px = round(x);
  const py = round(y);
  switch (shape % 4) {
    case 1:
      return `M${round(x - q)} ${round(y - q)}h${2 * q}v${2 * q}h${-2 * q}z`;
    case 2:
      return `M${px} ${round(y - r * 1.2)}l${round(r * 1.1)} ${round(r * 2)}h${round(-r * 2.2)}z`;
    case 3:
      return `M${px} ${round(y - r * 1.3)}l${round(r * 1.3)} ${round(r * 1.3)}l${round(-r * 1.3)} ${round(r * 1.3)}l${round(-r * 1.3)} ${round(-r * 1.3)}z`;
    default:
      return `M${round(x - q)} ${py}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`;
  }
}

export function shapePath(shape: number, r: number): string {
  const q = round(r);
  switch (shape % 4) {
    case 1:
      return `M${-q} ${-q}h${2 * q}v${2 * q}h${-2 * q}z`;
    case 2:
      return `M0 ${round(-r * 1.2)}L${round(r * 1.1)} ${round(r * 0.8)}L${round(-r * 1.1)} ${round(r * 0.8)}z`;
    case 3:
      return `M0 ${round(-r * 1.3)}L${round(r * 1.3)} 0L0 ${round(r * 1.3)}L${round(-r * 1.3)} 0z`;
    default:
      return `M${-q} 0a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`;
  }
}

const TEXTURE_PATHS = [
  '',
  'M-2 2L2 -2M0 8L8 0M6 10L10 6',
  'M-2 6L2 10M0 0L8 8M6 -2L10 2',
  'M0 4H8',
  'M4 0V8',
  'M0 4H8M4 0V8',
  'M4 2.5a1.5 1.5 0 1 0 0.01 0z',
  'M0 0h4v4h-4zM4 4h4v4h-4z',
];

export function drawChart(svg: SVGSVGElement, model: ChartModel, o: DrawOptions): Drawn {
  while (svg.firstChild) svg.firstChild.remove();
  const spec = model.spec;
  const type = spec.type;
  const W = Math.max(160, Math.round(o.width));
  const H = Math.max(120, Math.round(o.height));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  // Positions are computed left to right and mirrored where the grid reads right to left; every
  // text is anchored explicitly, so the direction of the document does not move it.
  svg.setAttribute('direction', 'ltr');
  const paint = o.paint;
  const forced = o.texture === 'forced';
  const drawn: Drawn = { marks: [], legend: [], notes: [], count: 0 };
  const defs = node('defs', {}, svg);
  const back = node('g', { 'aria-hidden': 'true' }, svg);
  const plot = node('g', {}, svg);
  const front = node('g', { 'aria-hidden': 'true' }, svg);

  const X = (x: number) => (o.rtl ? W - x : x);
  const anchorStart = o.rtl ? 'end' : 'start';
  const anchorEnd = o.rtl ? 'start' : 'end';

  function text(
    parent: Element,
    content: string,
    x: number,
    y: number,
    anchor: string,
    size = FONT,
    color = paint.axis,
  ): SVGTextElement {
    const el = node(
      'text',
      { x: round(X(x)), y: round(y), 'text-anchor': anchor, 'font-size': size },
      parent,
    );
    el.style.setProperty('fill', color);
    el.style.setProperty('unicode-bidi', 'plaintext');
    if (paint.font) el.setAttribute('font-family', paint.font);
    el.textContent = content;
    return el;
  }

  function line(parent: Element, x1: number, y1: number, x2: number, y2: number, color: string) {
    const el = node(
      'line',
      { x1: round(X(x1)), y1: round(y1), x2: round(X(x2)), y2: round(y2), 'stroke-width': 1 },
      parent,
    );
    el.style.setProperty('stroke', color);
    return el;
  }

  const colorOf = (slot: number) => (forced ? 'CanvasText' : paint.color(slot % CHART_COLORS));
  const textureOf = (slot: number) =>
    o.texture === 'auto' ? Math.floor(slot / CHART_COLORS) % (TEXTURES + 1) : (slot % TEXTURES) + 1;
  const patterns = new Map<number, string>();
  /** What fills the marks of a slot: its colour, or a pattern in its colour. */
  function fillOf(slot: number): string {
    const texture = textureOf(slot);
    if (texture === 0) return colorOf(slot);
    let id = patterns.get(slot);
    if (!id) {
      id = `${o.uid}-p${slot}`;
      patterns.set(slot, id);
      const pattern = node(
        'pattern',
        { id, width: 8, height: 8, patternUnits: 'userSpaceOnUse' },
        defs,
      );
      const ground = node('rect', { width: 8, height: 8 }, pattern);
      ground.style.setProperty('fill', forced ? 'Canvas' : colorOf(slot));
      if (!forced) ground.style.setProperty('fill-opacity', '0.3');
      const lines = node('path', { d: TEXTURE_PATHS[texture], 'stroke-width': 1.5 }, pattern);
      const solid = texture >= 6;
      lines.style.setProperty(solid ? 'fill' : 'stroke', colorOf(slot));
      if (!solid) lines.style.setProperty('fill', 'none');
    }
    return `url(#${id})`;
  }
  function setFill(el: SVGElement, value: string, opacity?: number): void {
    // A pattern is referenced by attribute, which resolves inside the drawing's own tree.
    if (value.startsWith('url(')) el.setAttribute('fill', value);
    else {
      el.style.setProperty('fill', value);
      if (opacity !== undefined) el.style.setProperty('fill-opacity', String(opacity));
    }
  }

  /**
   * One mark of the drawing: an element of its own, or (`el` null) a place in the path of its
   * series. `box` is the mark's rectangle before mirroring.
   */
  function mark(
    el: SVGElement | null,
    row: number,
    column: number,
    seriesId: string,
    value: number,
    name: () => string,
    tip: () => string[],
    x: number,
    y: number,
    box: [number, number, number, number],
    category: number = column,
  ): DrawnMark {
    // Cross-filtering: a mark of a category the grid is filtered to says so in its name; the
    // others stand back. (Not by colour alone: see the outline of the chosen categories.)
    const picked = model.selected;
    const selected = picked ? category >= 0 && picked[category] === true : null;
    const base = name;
    if (selected) name = () => o.msg('chartMarkFiltered', { name: base() });
    if (el) {
      el.setAttribute('class', 'chart-mark');
      el.setAttribute('part', 'chart-mark');
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', name());
      el.setAttribute('id', `${o.uid}-m${row}-${column}`);
      el.setAttribute('data-series', seriesId);
      el.setAttribute('data-category', String(column));
      el.setAttribute('data-value', String(value));
      if (selected !== null) {
        el.setAttribute('data-selected', String(selected));
        if (!selected) el.setAttribute('opacity', String(DIM_OPACITY));
      }
    }
    while (drawn.marks.length <= row) drawn.marks.push([]);
    const entry: DrawnMark = {
      el,
      tip,
      name,
      series: seriesId,
      column,
      category,
      selected,
      value,
      x: X(x),
      y,
      box: [o.rtl ? W - box[0] - box[2] : box[0], box[1], box[2], box[3]],
    };
    drawn.marks[row][column] = entry;
    drawn.count++;
    return entry;
  }

  function message(content: string): Drawn {
    const el = text(front, content, W / 2, H / 2, 'middle', 13, paint.text);
    el.setAttribute('class', 'chart-empty');
    return drawn;
  }

  const shown = model.series.filter((series) => !series.hidden);
  const lineLike = type === 'line' || type === 'scatter';
  if (type !== 'pie' && type !== 'donut') {
    drawn.legend = model.series.map((series) => ({
      key: series.id,
      label: series.label,
      slot: series.slot,
      hidden: series.hidden,
      shape: lineLike ? series.slot % 4 : -1,
    }));
  }

  // ---- room for what a file carries inside the drawing
  let top = PAD;
  let bottom = H - PAD;
  if (o.embed && model.title) {
    text(
      front,
      fit(model.title, W - 2 * PAD),
      W / 2,
      PAD + 13,
      'middle',
      14,
      paint.text,
    ).setAttribute('font-weight', '600');
    top += 24;
  }

  /** The legend inside the drawing, in rows above `bottom`; returns the height it took. */
  function embedLegend(entries: LegendEntry[]): number {
    const live = entries.filter((entry) => !entry.hidden);
    if (!o.embed || !spec.legend || live.length < 2) return 0;
    const rows: Array<Array<{ entry: LegendEntry; width: number }>> = [[]];
    let used = 0;
    for (const entry of live) {
      const width = 18 + textWidth(entry.label) + 14;
      if (used + width > W - 2 * PAD && rows[rows.length - 1].length > 0) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1].push({ entry, width });
      used += width;
    }
    const height = rows.length * 16 + 4;
    let y = H - PAD - height + 12;
    for (const row of rows) {
      let x = PAD;
      for (const item of row) {
        swatch(front, item.entry, x + 6, y - 4);
        text(front, item.entry.label, x + 16, y, anchorStart, FONT, paint.text);
        x += item.width;
      }
      y += 16;
    }
    return height;
  }

  function swatch(parent: Element, entry: LegendEntry, x: number, y: number): void {
    if (entry.shape >= 0) {
      const el = node(
        'path',
        { d: shapePath(entry.shape, 4), transform: `translate(${round(X(x))} ${round(y)})` },
        parent,
      );
      setFill(el, colorOf(entry.slot));
      return;
    }
    const el = node('rect', { x: round(X(x) - 5), y: round(y - 5), width: 10, height: 10 }, parent);
    setFill(el, fillOf(entry.slot));
    el.style.setProperty('stroke', colorOf(entry.slot));
  }

  if (model.empty !== '') return message(model.empty);
  if (shown.length === 0) return message(o.msg('chartAllHidden'));

  // ---------------------------------------------------------------- pie and donut
  if (type === 'pie' || type === 'donut') {
    const series = shown[0];
    const slices: Array<{ label: string; value: number; category: number; folded: number }> = [];
    let skipped = 0;
    for (let c = 0; c < model.categories.length; c++) {
      const value = series.values[c];
      if (value !== value) continue;
      if (!(value > 0) || !drawable(value)) {
        skipped++;
        continue;
      }
      if (slices.length < MAX_CHART_SLICES - 1) {
        slices.push({ label: model.categories[c], value, category: c, folded: 0 });
      } else if (slices.length === MAX_CHART_SLICES - 1) {
        slices.push({ label: model.categories[c], value, category: c, folded: 1 });
      } else {
        const other = slices[slices.length - 1];
        other.value += value;
        other.folded++;
      }
    }
    const last = slices[slices.length - 1];
    if (last && last.folded > 1) {
      last.label = o.msg('chartOther', { count: last.folded }, last.folded);
      last.category = -1;
    }
    if (skipped > 0) drawn.notes.push(o.msg('chartPieSkipped', { count: skipped }, skipped));
    drawn.legend = slices.map((slice, index) => ({
      key: '',
      label: slice.label,
      slot: index,
      hidden: false,
      shape: -1,
    }));
    if (o.sketch) return drawn;
    bottom -= embedLegend(drawn.legend);
    if (slices.length === 0) return message(o.msg('chartPieEmpty'));
    let total = 0;
    for (const slice of slices) total += slice.value;
    const cx = W / 2;
    const cy = (top + bottom) / 2;
    const labelRoom = Math.min(110, W / 4);
    const radius = Math.max(10, Math.min((W - 2 * PAD) / 2 - labelRoom, (bottom - top) / 2 - 14));
    const inner = type === 'donut' ? radius * 0.55 : 0;
    let angle = -Math.PI / 2;
    const point = (r: number, a: number) =>
      `${round(X(cx + r * Math.cos(a)))} ${round(cy + r * Math.sin(a))}`;
    const sweep = o.rtl ? 0 : 1;
    const chosen: SVGElement[] = [];
    slices.forEach((slice, index) => {
      const share = total > 0 ? slice.value / total : 0;
      const end = angle + share * 2 * Math.PI;
      // A whole circle is two half arcs: one arc from a point to itself draws nothing.
      const cuts = share > 0.999 ? [angle, angle + Math.PI, end] : [angle, end];
      let d = `M${point(radius, cuts[0])}`;
      for (let k = 1; k < cuts.length; k++) {
        const large = cuts[k] - cuts[k - 1] > Math.PI ? 1 : 0;
        d += `A${round(radius)} ${round(radius)} 0 ${large} ${sweep} ${point(radius, cuts[k])}`;
      }
      if (inner > 0) {
        d += `L${point(inner, cuts[cuts.length - 1])}`;
        for (let k = cuts.length - 2; k >= 0; k--) {
          const large = cuts[k + 1] - cuts[k] > Math.PI ? 1 : 0;
          d += `A${round(inner)} ${round(inner)} 0 ${large} ${1 - sweep} ${point(inner, cuts[k])}`;
        }
      } else if (cuts.length === 2) d += `L${round(X(cx))} ${round(cy)}`;
      d += 'z';
      const el = node('path', { d, 'stroke-width': 1.5 }, plot);
      setFill(el, fillOf(index));
      el.style.setProperty('stroke', forced ? 'CanvasText' : paint.bg);
      const valueText = o.value(series, slice.value);
      const shareText = o.percent(share);
      el.setAttribute('data-share', String(share));
      if (slice.folded > 1) el.setAttribute('data-other', String(slice.folded));
      const mid = (angle + end) / 2;
      mark(
        el,
        0,
        index,
        series.id,
        slice.value,
        () =>
          o.msg('chartSliceLabel', { category: slice.label, value: valueText, share: shareText }),
        () => [slice.label, `${series.label}: ${valueText}`, shareText],
        cx + ((radius + inner) / 2) * Math.cos(mid),
        cy + ((radius + inner) / 2) * Math.sin(mid),
        [cx - radius, cy - radius, 2 * radius, 2 * radius],
        slice.category,
      );
      if (slice.category >= 0) el.setAttribute('data-category', String(slice.category));
      else el.removeAttribute('data-category');
      // Cross-filtering: the slices the grid is filtered to are outlined, and drawn last.
      if (model.selected && slice.category >= 0 && model.selected[slice.category]) {
        el.style.setProperty('stroke', forced ? 'Highlight' : paint.text);
        el.setAttribute('stroke-width', '3');
        el.setAttribute('stroke-dasharray', '6 3');
        chosen.push(el);
      }
      // Every slice is named next to it: the legend is not the only way to tell them apart.
      if (share >= 0.02) {
        const lx = cx + (radius + 8) * Math.cos(mid);
        const ly = cy + (radius + 8) * Math.sin(mid) + 4;
        const right = Math.cos(mid) >= 0;
        const room = right ? W - PAD - lx : lx - PAD;
        const label = `${slice.label} ${shareText}`;
        text(
          front,
          fit(label, Math.max(24, room)),
          lx,
          ly,
          right ? anchorStart : anchorEnd,
          FONT,
          paint.text,
        );
      }
      angle = end;
    });
    for (const el of chosen) plot.appendChild(el);
    return drawn;
  }

  // ---------------------------------------------------------------- charts with axes
  bottom -= embedLegend(drawn.legend);
  const C = model.categories.length;
  if (C === 0) return message(o.msg('chartEmpty'));
  const scatter = type === 'scatter';
  const horizontal = type === 'bar';
  const stacked = spec.stack !== 'none' && (type === 'column' || type === 'bar' || type === 'area');
  const percent = stacked && spec.stack === 'percent';
  const S = shown.length;
  const lo: number[][] = [];
  const hi: number[][] = [];
  let min = Infinity;
  let max = -Infinity;
  let bad = 0;
  for (let s = 0; s < S; s++) {
    lo.push(Array.from({ length: C }, () => NaN));
    hi.push(Array.from({ length: C }, () => NaN));
  }
  for (let c = 0; c < C; c++) {
    let above = 0;
    let below = 0;
    let total = 0;
    if (percent) {
      for (let s = 0; s < S; s++) {
        const value = shown[s].values[c];
        if (value === value && drawable(value)) total += Math.abs(value);
      }
    }
    for (let s = 0; s < S; s++) {
      const value = shown[s].values[c];
      if (value !== value) continue;
      if (!drawable(value) || (scatter && !drawable((shown[s].x as number[])[c]))) {
        // Infinity, or a number too large to place: counted and said, never drawn.
        if (!scatter || value === value) bad++;
        continue;
      }
      if (stacked) {
        const part = percent ? (total > 0 ? (value / total) * 100 : 0) : value;
        const base = part >= 0 ? above : below;
        lo[s][c] = base;
        hi[s][c] = base + part;
        if (part >= 0) above = hi[s][c];
        else below = hi[s][c];
      } else {
        lo[s][c] = 0;
        hi[s][c] = value;
      }
      if (!drawable(hi[s][c])) {
        lo[s][c] = hi[s][c] = NaN;
        bad++;
        continue;
      }
      min = Math.min(min, hi[s][c], lineLike ? hi[s][c] : lo[s][c]);
      max = Math.max(max, hi[s][c], lineLike ? hi[s][c] : lo[s][c]);
    }
  }
  if (bad > 0) drawn.notes.push(o.msg('chartNotFinite', { count: bad }, bad));
  if (o.sketch) return drawn;
  if (min === Infinity) return message(o.msg('chartNoValues'));
  let places = 0;
  for (let s = 0; s < S; s++) for (let c = 0; c < C; c++) if (hi[s][c] === hi[s][c]) places++;
  // More values than a drawing holds elements for: every series is one path then.
  const merged = places > MAX_CHART_MARK_ELEMENTS;
  if (percent) {
    min = min < 0 ? -100 : 0;
    max = max > 0 ? 100 : 0;
    if (min === max) max = 100;
  }
  const axisTitle = S === 1 && !percent ? shown[0].label : '';
  const valueRoom = horizontal ? W - 2 * PAD - 80 : bottom - top - 30;
  const ticks = niceTicks(min, max, Math.max(2, Math.floor(valueRoom / (horizontal ? 70 : 34))));
  const t0 = ticks[0];
  const tN = ticks[ticks.length - 1];
  const scale = (value: number) => (tN === t0 ? 0.5 : (value - t0) / (tN - t0));
  const tickText = ticks.map((tick) => (percent ? o.percent(tick / 100) : o.tick(tick)));

  // x of a scatter chart: a second number axis, or a time axis over a date column.
  let xTicks: number[] = [];
  let xScale = (_value: number) => 0.5;
  let timeText: ((time: number) => string) | null = null;
  const dated = !!model.categoryCol && model.categoryCol.type === 'date';
  if (scatter) {
    let xMin = Infinity;
    let xMax = -Infinity;
    for (let s = 0; s < S; s++) {
      const xs = shown[s].x as number[];
      for (let c = 0; c < C; c++) {
        if (hi[s][c] !== hi[s][c]) continue;
        xMin = Math.min(xMin, xs[c]);
        xMax = Math.max(xMax, xs[c]);
      }
    }
    if (dated && placeable(xMin) && placeable(xMax)) {
      // Dates on x: the axis runs from the first to the last moment, ticked by the calendar.
      const axis = timeTicks(xMin, xMax, Math.max(2, Math.floor((W - 80) / 96)), o.clock);
      xTicks = axis.ticks;
      timeText = timeLabeller(o.locale, o.clock, axis.unit, xMax - xMin);
      xScale = (value: number) => timeShare(value, xMin, xMax);
    } else {
      xTicks = niceTicks(xMin, xMax, Math.max(2, Math.floor((W - 80) / 90)));
      const x0 = xTicks[0];
      const xN = xTicks[xTicks.length - 1];
      xScale = (value: number) => (xN === x0 ? 0.5 : (value - x0) / (xN - x0));
    }
  }
  // Categories on a time axis (`axis: 'time'`): their moments, and the room between two of them.
  const times = !scatter && !horizontal ? model.times : null;
  let timeLow = 0;
  let timeHigh = 0;
  let timeGap = 0;
  if (times) {
    timeLow = times.length > 0 ? times[0] : 0;
    timeHigh = times.length > 0 ? times[times.length - 1] : 0;
    timeGap = Infinity;
    for (let c = 1; c < times.length; c++) {
      const gap = times[c] - times[c - 1];
      if (gap > 0 && gap < timeGap) timeGap = gap;
    }
    if (timeGap === Infinity) timeGap = 0;
    if (type === 'column') {
      // A column is as wide as the nearest two dates allow, and the first and the last stand
      // inside the axis: half of that room is added at both ends.
      timeLow -= timeGap / 2;
      timeHigh += timeGap / 2;
    }
  }

  let widest = 0;
  for (const label of horizontal ? model.categories : tickText) {
    widest = Math.max(widest, textWidth(label));
    if (widest > 140) break;
  }
  const leftTitle = horizontal ? model.categoryLabel : axisTitle;
  const bottomTitle = horizontal ? axisTitle : model.categoryLabel;
  const left = PAD + Math.min(horizontal ? 120 : 90, widest) + 8 + (leftTitle ? 16 : 0);
  const right = W - PAD - (horizontal || scatter ? 12 : 4);
  const axisBottom = bottom - 18 - (bottomTitle ? 16 : 0);
  const plotW = Math.max(20, right - left);
  const plotH = Math.max(20, axisBottom - top - 6);
  const plotTop = axisBottom - plotH;
  const vy = (value: number) => axisBottom - plotH * scale(value);
  const vx = (value: number) => left + plotW * scale(value);

  if (leftTitle) {
    const el = text(front, fit(leftTitle, plotH), 0, 0, 'middle', FONT, paint.text);
    el.removeAttribute('x');
    el.removeAttribute('y');
    el.setAttribute(
      'transform',
      `translate(${round(X(PAD + 9))} ${round(plotTop + plotH / 2)}) rotate(${o.rtl ? 90 : -90})`,
    );
  }
  if (bottomTitle) {
    text(front, fit(bottomTitle, plotW), left + plotW / 2, bottom - 4, 'middle', FONT, paint.text);
  }

  // ---- the value axis: grid lines and numbers
  const valueAxis = node('g', { class: 'chart-axis chart-axis-value' }, back);
  for (let k = 0; k < ticks.length; k++) {
    const tick = node('g', { class: 'chart-tick', 'data-tick': String(ticks[k]) }, valueAxis);
    if (horizontal) {
      const x = vx(ticks[k]);
      line(tick, x, plotTop, x, axisBottom, paint.grid);
      text(tick, tickText[k], x, axisBottom + 13, 'middle');
    } else {
      const y = vy(ticks[k]);
      line(tick, left, y, right, y, paint.grid);
      text(tick, fit(tickText[k], 90), left - 6, y + 3.5, anchorEnd);
    }
  }
  const zero = t0 <= 0 && tN >= 0 ? 0 : t0;
  if (horizontal) line(back, vx(zero), plotTop, vx(zero), axisBottom, paint.axis);
  else line(back, left, vy(zero), right, vy(zero), paint.axis);

  // ---- the other axis: categories, or the x numbers of a scatter chart
  const categoryAxis = node('g', { class: 'chart-axis chart-axis-category' }, back);
  const band = (horizontal ? plotH : plotW) / C;
  // A line on a time axis keeps its markers inside the plot.
  const inset = times && type !== 'column' ? Math.min(6, plotW / 4) : 0;
  /** Where category `c` stands along the category axis (its middle). */
  const centre = (c: number): number =>
    times
      ? left + inset + (plotW - 2 * inset) * timeShare(times[c], timeLow, timeHigh)
      : left + (c + 0.5) * band;
  /** The room a category has: its band, or what the nearest two dates leave. */
  const room =
    times && timeHigh > timeLow && timeGap > 0
      ? (plotW * timeGap) / (timeHigh - timeLow)
      : times
        ? Math.min(plotW, 44)
        : band;
  // ---- cross-filtering: an outline around the categories the grid is filtered to. It is there
  // whether the marks have elements of their own or not, and it is not a colour.
  if (model.selected && !scatter) {
    const picked = model.selected;
    let outlines = 0;
    for (let c = 0; c < C && outlines < MAX_CHART_OUTLINES; c++) {
      if (!picked[c]) continue;
      let end = c;
      // Neighbours in a row of bands share one outline.
      while (!times && end + 1 < C && picked[end + 1]) end++;
      let x = left;
      let y = plotTop;
      let w = plotW;
      let h = plotH;
      if (horizontal) {
        y = plotTop + c * band;
        h = (end - c + 1) * band;
      } else if (times) {
        w = Math.max(8, Math.min(plotW, room));
        x = Math.max(left, Math.min(left + plotW - w, centre(c) - w / 2));
      } else {
        x = left + c * band;
        w = (end - c + 1) * band;
      }
      const outline = node(
        'rect',
        {
          class: 'chart-selection',
          part: 'chart-selection',
          'data-category': String(c),
          'data-to': String(end),
          x: round(o.rtl ? W - x - w : x),
          y: round(y),
          width: round(w),
          height: round(h),
          'stroke-width': 1.5,
          'stroke-dasharray': '5 3',
          'fill-opacity': 0.08,
        },
        back,
      );
      outline.style.setProperty('fill', forced ? 'Highlight' : paint.text);
      outline.style.setProperty('stroke', forced ? 'Highlight' : paint.text);
      outlines++;
      c = end;
    }
  }

  if (scatter) {
    for (const tick of xTicks) {
      const group = node('g', { class: 'chart-tick', 'data-tick': String(tick) }, categoryAxis);
      const x = left + plotW * xScale(tick);
      line(group, x, plotTop, x, axisBottom, paint.grid);
      text(group, timeText ? timeText(tick) : o.xTick(tick), x, axisBottom + 13, 'middle');
    }
  } else if (times) {
    categoryAxis.setAttribute('data-axis', 'time');
    const first = times.length > 0 ? times[0] : 0;
    const last = times.length > 0 ? times[times.length - 1] : 0;
    const axis = timeTicks(first, last, Math.max(2, Math.floor(plotW / 96)), o.clock);
    const name = timeLabeller(o.locale, o.clock, axis.unit, last - first);
    categoryAxis.setAttribute('data-unit', axis.unit);
    categoryAxis.setAttribute('data-step', String(axis.step));
    let edge = -Infinity;
    for (const tick of axis.ticks) {
      const group = node('g', { class: 'chart-tick', 'data-tick': String(tick) }, categoryAxis);
      const x = left + inset + (plotW - 2 * inset) * timeShare(tick, timeLow, timeHigh);
      line(group, x, plotTop, x, axisBottom, paint.grid);
      // A name that would run into the one before it is left out; its line stays.
      const label = name(tick);
      const half = textWidth(label) / 2;
      if (x - half < edge + 6) continue;
      edge = x + half;
      text(group, label, x, axisBottom + 13, 'middle');
    }
  } else if (horizontal) {
    const every = Math.max(1, Math.ceil(14 / band));
    for (let c = 0; c < C; c += every) {
      text(
        categoryAxis,
        fit(model.categories[c], 120),
        left - 6,
        plotTop + (c + 0.5) * band + 3.5,
        anchorEnd,
      );
    }
  } else {
    let widestLabel = 0;
    for (let c = 0; c < C && c < 200; c++) {
      widestLabel = Math.max(widestLabel, Math.min(96, textWidth(model.categories[c])));
    }
    const every = Math.max(1, Math.ceil((widestLabel + 10) / band));
    for (let c = 0; c < C; c += every) {
      text(
        categoryAxis,
        fit(model.categories[c], Math.max(24, Math.min(96, band * every - 6))),
        left + (c + 0.5) * band,
        axisBottom + 13,
        'middle',
      );
    }
  }

  const labels: Array<{ x: number; y: number; text: string; anchor: string }> = [];
  // Names and tooltips are made when they are asked for: a drawing of thousands of values
  // formats the few that are looked at.
  const nameOf = (series: ChartSeries, c: number) => () =>
    o.msg('chartPointLabel', {
      category: scatter ? o.x((series.x as number[])[c]) : model.categories[c],
      series: series.label,
      value: o.value(series, series.values[c]),
    });
  const tipOf = (series: ChartSeries, s: number, c: number) => () => {
    const tip = [
      scatter
        ? `${model.categoryLabel || o.msg('chartX')}: ${o.x((series.x as number[])[c])}`
        : model.categories[c],
      `${series.label}: ${o.value(series, series.values[c])}`,
    ];
    if (percent) tip.push(o.percent(Math.abs(hi[s][c] - lo[s][c]) / 100));
    return tip;
  };
  const wantLabels = spec.labels && !merged;
  /** The marks of a series as one path, where they have no elements of their own. */
  const seriesPath = (series: ChartSeries, d: string): SVGPathElement => {
    const path = node(
      'path',
      { d, class: 'chart-series', part: 'chart-series', 'data-series': series.id },
      plot,
    );
    path.setAttribute('aria-hidden', 'true');
    return path;
  };

  if (type === 'column' || type === 'bar') {
    const slots = stacked ? 1 : S;
    const inner = Math.max(1, Math.min((horizontal ? band : room) * 0.8, 44 * slots));
    const thick = inner / slots;
    for (let s = 0; s < S; s++) {
      const series = shown[s];
      const fill = fillOf(series.slot);
      let all = '';
      for (let c = 0; c < C; c++) {
        if (hi[s][c] !== hi[s][c]) continue;
        const value = series.values[c];
        const along =
          (horizontal ? (c + 0.5) * band : centre(c) - left) -
          inner / 2 +
          (stacked ? 0 : s * thick);
        const a = scale(Math.min(lo[s][c], hi[s][c]));
        const b = scale(Math.max(lo[s][c], hi[s][c]));
        let x: number;
        let y: number;
        let w: number;
        let h: number;
        if (horizontal) {
          x = left + plotW * a;
          w = Math.max(1, plotW * (b - a));
          y = plotTop + along;
          h = Math.max(1, thick - (stacked ? 0 : 1));
        } else {
          x = left + along;
          w = Math.max(1, thick - (stacked ? 0 : 1));
          h = Math.max(1, plotH * (b - a));
          y = axisBottom - plotH * b;
        }
        let el: SVGElement | null = null;
        if (merged) {
          all += `M${round(o.rtl ? W - x - w : x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`;
        } else {
          el = node(
            'rect',
            { x: round(o.rtl ? W - x - w : x), y: round(y), width: round(w), height: round(h) },
            plot,
          );
          setFill(el, fill);
          // A gap in the surface colour between neighbours; an outline where colours are forced.
          el.style.setProperty('stroke', forced ? 'CanvasText' : paint.bg);
          el.setAttribute('stroke-width', forced ? '1' : '0.5');
        }
        const entry = mark(
          el,
          s,
          c,
          series.id,
          value,
          nameOf(series, c),
          tipOf(series, s, c),
          x + w / 2,
          y + h / 2,
          [x, y, w, h],
        );
        if (times) {
          entry.xValue = times[c];
          if (el) el.setAttribute('data-x', String(times[c]));
        }
        if (!wantLabels) continue;
        const valueText = o.value(series, value);
        if (spec.labels && stacked) {
          // Inside its segment, where it fits.
          if (h >= 12 && w >= textWidth(valueText, 10) + 4) {
            labels.push({ x: x + w / 2, y: y + h / 2 + 3.5, text: valueText, anchor: 'middle' });
          }
        } else if (spec.labels) {
          const negative = hi[s][c] < lo[s][c];
          labels.push(
            horizontal
              ? {
                  x: negative ? x - 4 : x + w + 4,
                  y: y + h / 2 + 3.5,
                  text: valueText,
                  anchor: negative ? anchorEnd : anchorStart,
                }
              : {
                  x: x + w / 2,
                  y: negative ? y + h + 11 : y - 3,
                  text: valueText,
                  anchor: 'middle',
                },
          );
        }
      }
      if (merged && all !== '') {
        const path = seriesPath(series, all);
        setFill(path, fill);
        path.style.setProperty('stroke', forced ? 'CanvasText' : paint.bg);
        path.setAttribute('stroke-width', forced ? '1' : '0.5');
      }
    }
  } else {
    const dense = C > 80;
    const cxOf = (s: number, c: number) =>
      scatter ? left + plotW * xScale((shown[s].x as number[])[c]) : centre(c);
    for (let s = 0; s < S; s++) {
      const series = shown[s];
      const color = colorOf(series.slot);
      if (!scatter) {
        // Runs of points between gaps: a category without a value breaks the line.
        let run: number[] = [];
        const runs: number[][] = [];
        for (let c = 0; c <= C; c++) {
          if (c < C && hi[s][c] === hi[s][c]) run.push(c);
          else if (run.length > 0) {
            runs.push(run);
            run = [];
          }
        }
        let d = '';
        for (const points of runs) {
          points.forEach((c, k) => {
            d += `${k === 0 ? 'M' : 'L'}${round(X(cxOf(s, c)))} ${round(vy(hi[s][c]))}`;
          });
          if (type === 'area') {
            let area = '';
            points.forEach((c, k) => {
              area += `${k === 0 ? 'M' : 'L'}${round(X(cxOf(s, c)))} ${round(vy(hi[s][c]))}`;
            });
            for (let k = points.length - 1; k >= 0; k--) {
              area += `L${round(X(cxOf(s, points[k])))} ${round(vy(lo[s][points[k]]))}`;
            }
            const shape = node('path', { d: `${area}z`, class: 'chart-area' }, plot);
            setFill(shape, fillOf(series.slot), stacked ? 0.75 : 0.3);
          }
        }
        const path = node(
          'path',
          { d, class: 'chart-line', fill: 'none', 'stroke-width': 2 },
          plot,
        );
        path.style.setProperty('stroke', color);
        path.setAttribute('stroke-linejoin', 'round');
        const dash = DASHES[(forced ? series.slot : Math.floor(series.slot / 4)) % DASHES.length];
        if (dash) path.setAttribute('stroke-dasharray', dash);
      }
      const r = dense ? 2.2 : 3.6;
      let all = '';
      for (let c = 0; c < C; c++) {
        if (hi[s][c] !== hi[s][c]) continue;
        const value = series.values[c];
        const x = cxOf(s, c);
        const y = vy(hi[s][c]);
        let el: SVGElement | null = null;
        if (merged) all += shapeAt(series.slot, r, X(x), y);
        else {
          el = node(
            'path',
            {
              d: shapePath(series.slot, r),
              transform: `translate(${round(X(x))} ${round(y)})`,
              'stroke-width': 1,
            },
            plot,
          );
          setFill(el, color, scatter ? 0.8 : undefined);
          el.style.setProperty('stroke', forced ? 'Canvas' : paint.bg);
        }
        const entry = mark(
          el,
          s,
          c,
          series.id,
          value,
          nameOf(series, c),
          tipOf(series, s, c),
          x,
          y,
          [x - r - 1, y - r - 1, 2 * r + 2, 2 * r + 2],
        );
        if (scatter || times) {
          entry.xValue = times ? times[c] : (series.x as number[])[c];
          if (el) el.setAttribute('data-x', String(entry.xValue));
        }
        if (wantLabels) {
          labels.push({ x, y: y - 7, text: o.value(series, value), anchor: 'middle' });
        }
      }
      if (merged && all !== '') {
        const path = seriesPath(series, all);
        setFill(path, color, scatter ? 0.8 : undefined);
        path.style.setProperty('stroke', forced ? 'Canvas' : paint.bg);
        path.setAttribute('stroke-width', '1');
      }
    }
  }
  if (labels.length <= MAX_VALUE_LABELS) {
    for (const label of labels) {
      const el = text(front, label.text, label.x, label.y, label.anchor, 10, paint.text);
      el.setAttribute('class', 'chart-value');
      // A rim in the surface colour keeps the number readable over a fill or a pattern.
      el.style.setProperty('stroke', forced ? 'Canvas' : paint.bg);
      el.setAttribute('stroke-width', '3');
      el.setAttribute('stroke-linejoin', 'round');
      el.setAttribute('paint-order', 'stroke');
    }
  }
  return drawn;
}
