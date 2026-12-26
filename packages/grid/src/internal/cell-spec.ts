/**
 * Cell renderers as data: validation of a column's `cell` JSON, and the pure rules the renderers
 * rest on (which URLs may be linked or loaded, how a sparkline's numbers are read). Nothing here
 * touches the DOM; `cell-render.ts` draws what this file describes.
 */
import type { AeGridConditionalTone } from '../types.js';
import { SPARK_ALL, SPARK_POINT_NAMES, sparkPlaces } from './spark.js';
import { describe, warn } from './warn.js';

export type CellKind =
  | 'link'
  | 'badge'
  | 'progress'
  | 'rating'
  | 'boolean'
  | 'image'
  | 'sparkline'
  | 'button'
  | 'custom';

const KINDS: readonly string[] = [
  'link',
  'badge',
  'progress',
  'rating',
  'boolean',
  'image',
  'sparkline',
  'button',
  'custom',
];
const TONES: readonly string[] = ['positive', 'negative', 'warning', 'info', 'muted'];
const VARIANTS: readonly string[] = ['line', 'bar', 'area', 'column'];

export const MAX_HREF = 2_048;
/** Characters of a `data:image/…` URL an image cell loads at most (about 24 KB of image). */
export const MAX_DATA_URL = 32_768;
export const MAX_SPARK_POINTS = 200;
/** Charts slice: entries of a list of points that are looked at for those 200. */
export const MAX_SPARK_SCAN = 800;
/** Charts slice: characters of the name of a key of a point, and of the x of a point as text. */
export const MAX_SPARK_KEY = 64;
/**
 * Charts slice: points of a cell that are written when the cell is written as text, as many as
 * entries of any list are. (The text of a cell is made for every cell that is painted.)
 */
export const MAX_SPARK_TEXT_POINTS = 50;
const SPARK_AXES: readonly string[] = ['category', 'number', 'time'];
const MAX_TONE_MAP = 200;
const MAX_FIELD = 200;
const MAX_LABEL = 100;
const MAX_ACTION = 64;
const MAX_RATING = 10;

/** A validated `column.cell`. Created only by `normalizeCell`. */
export interface CellSpec {
  readonly kind: CellKind;
  /** link */
  readonly hrefField: string;
  readonly hrefTemplate: string;
  readonly target: '' | '_blank' | '_self';
  /** badge */
  readonly toneMap: ReadonlyMap<string, AeGridConditionalTone> | null;
  readonly tone: AeGridConditionalTone | null;
  /** progress (`min`, `max`) and rating (`max`) */
  readonly min: number;
  readonly max: number;
  /** image */
  readonly srcField: string;
  readonly altField: string;
  readonly size: number;
  /** sparkline */
  readonly variant: 'line' | 'bar' | 'area' | 'column';
  /** sparkline, charts slice: the points drawn with a marker (`SPARK_*` bits of spark.ts). */
  readonly points: number;
  readonly axis: boolean;
  /** sparkline, charts slice: a tooltip per point. */
  readonly tip: boolean;
  /** sparkline, charts slice: the keys of a point given as an object, and what its x is. */
  readonly xKey: string;
  readonly yKey: string;
  readonly xAxis: 'category' | 'number' | 'time';
  /** sparkline, charts slice: the zone the dates of a time axis are named in; `''`: the runtime's. */
  readonly timeZone: string;
  /** button */
  readonly label: string;
  readonly action: string;
  /** custom */
  readonly name: string;
}

function text(raw: Record<string, unknown>, key: string, what: string, max: number): string {
  const value = raw[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    warn(`${what}.${key} must be a string and was ignored`);
    return '';
  }
  if (value.length > max) warn(`${what}.${key} is longer than ${max} characters and was cut`);
  return value.slice(0, max);
}

function number(
  raw: Record<string, unknown>,
  key: string,
  what: string,
  fallback: number,
  lowest: number,
  highest: number,
): number {
  const value = raw[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    warn(`${what}.${key} must be a finite number and was ignored`);
    return fallback;
  }
  const clamped = Math.min(highest, Math.max(lowest, value));
  if (clamped !== value) warn(`${what}.${key} ${describe(value)} was clamped to ${clamped}`);
  return clamped;
}

/**
 * Copy a cell description into a known shape. `null` is the plain text cell: for `kind: 'text'`,
 * for no description, and for anything that is not understood (with one warning).
 */
export function normalizeCell(input: unknown, columnId: string): CellSpec | null {
  if (input === undefined || input === null) return null;
  const what = `column "${columnId}".cell`;
  if (typeof input !== 'object' || Array.isArray(input)) {
    warn(`${what} must be an object such as { kind: "badge" } and was ignored`);
    return null;
  }
  const raw = input as Record<string, unknown>;
  if (raw.kind === 'text' || raw.kind === undefined) return null;
  if (typeof raw.kind !== 'string' || !KINDS.includes(raw.kind)) {
    warn(`${what}: unknown kind ${describe(raw.kind)}; the cell shows text`);
    return null;
  }
  const kind = raw.kind as CellKind;
  const spec = {
    kind,
    hrefField: '',
    hrefTemplate: '',
    target: '' as CellSpec['target'],
    toneMap: null as Map<string, AeGridConditionalTone> | null,
    tone: null as AeGridConditionalTone | null,
    min: 0,
    max: 100,
    srcField: '',
    altField: '',
    size: 24,
    variant: 'line' as CellSpec['variant'],
    points: 0,
    axis: false,
    tip: true,
    xKey: 'x',
    yKey: 'y',
    xAxis: 'category' as CellSpec['xAxis'],
    timeZone: '',
    label: '',
    action: '',
    name: '',
  };
  switch (kind) {
    case 'link':
      spec.hrefField = text(raw, 'hrefField', what, MAX_FIELD);
      spec.hrefTemplate = text(raw, 'hrefTemplate', what, MAX_HREF);
      if (raw.target !== undefined) {
        if (raw.target === '_blank' || raw.target === '_self') spec.target = raw.target;
        else warn(`${what}.target must be "_blank" or "_self" and was ignored`);
      }
      break;
    case 'badge': {
      if (raw.tone !== undefined) {
        if (TONES.includes(raw.tone as string)) spec.tone = raw.tone as AeGridConditionalTone;
        else warn(`${what}.tone ${describe(raw.tone)} is not a tone and was ignored`);
      }
      const map = raw.toneMap;
      if (map !== undefined && map !== null) {
        if (typeof map !== 'object' || Array.isArray(map)) {
          warn(`${what}.toneMap must be an object of value: tone and was ignored`);
          break;
        }
        const tones = new Map<string, AeGridConditionalTone>();
        let ignored = 0;
        for (const key of Object.keys(map)) {
          if (tones.size >= MAX_TONE_MAP) {
            warn(`${what}.toneMap has more than ${MAX_TONE_MAP} entries; the rest was ignored`);
            break;
          }
          const tone = (map as Record<string, unknown>)[key];
          if (TONES.includes(tone as string)) tones.set(key, tone as AeGridConditionalTone);
          else ignored++;
        }
        if (ignored) warn(`${what}.toneMap: ${ignored} entries that are not tones were ignored`);
        spec.toneMap = tones;
      }
      break;
    }
    case 'progress':
      spec.min = number(raw, 'min', what, 0, -1e15, 1e15);
      spec.max = number(raw, 'max', what, 100, -1e15, 1e15);
      if (spec.max <= spec.min) {
        warn(`${what}: max must be greater than min; using ${spec.min} to ${spec.min + 100}`);
        spec.max = spec.min + 100;
      }
      break;
    case 'rating':
      spec.max = Math.round(number(raw, 'max', what, 5, 1, MAX_RATING));
      break;
    case 'image':
      spec.srcField = text(raw, 'srcField', what, MAX_FIELD);
      spec.altField = text(raw, 'altField', what, MAX_FIELD);
      spec.size = Math.round(number(raw, 'size', what, 24, 12, 96));
      break;
    case 'sparkline':
      if (raw.variant !== undefined) {
        if (VARIANTS.includes(raw.variant as string)) {
          spec.variant = raw.variant as CellSpec['variant'];
        } else warn(`${what}.variant must be "line", "bar", "area" or "column" and was ignored`);
      }
      // charts slice: points of interest, the axis line and the tooltip of a point.
      if (raw.points === true) spec.points = SPARK_ALL;
      else if (Array.isArray(raw.points)) {
        for (const name of raw.points.slice(0, 16) as unknown[]) {
          const bit = typeof name === 'string' ? SPARK_POINT_NAMES[name] : undefined;
          if (typeof bit === 'number') spec.points |= bit;
          else
            warn(`${what}.points: ${describe(name)} is not a point of a sparkline and was ignored`);
        }
      } else if (raw.points !== undefined && raw.points !== null && raw.points !== false) {
        warn(`${what}.points must be true or a list such as ["min", "max"] and was ignored`);
      }
      // A column sparkline has its axis unless told otherwise: the sign of a bar is read from it.
      spec.axis = spec.variant === 'column';
      if (typeof raw.axis === 'boolean') spec.axis = raw.axis;
      else if (raw.axis !== undefined && raw.axis !== null) {
        warn(`${what}.axis must be true or false and was ignored`);
      }
      if (raw.tooltip === false) spec.tip = false;
      else if (raw.tooltip !== undefined && raw.tooltip !== null && raw.tooltip !== true) {
        warn(`${what}.tooltip must be true or false and was ignored`);
      }
      // charts slice: points with an x (pairs, or objects read by two keys) and what the x is.
      spec.xKey = text(raw, 'xKey', what, MAX_SPARK_KEY) || 'x';
      spec.yKey = text(raw, 'yKey', what, MAX_SPARK_KEY) || 'y';
      if (raw.xAxis !== undefined && raw.xAxis !== null) {
        if (typeof raw.xAxis === 'string' && SPARK_AXES.includes(raw.xAxis)) {
          spec.xAxis = raw.xAxis as CellSpec['xAxis'];
        } else warn(`${what}.xAxis must be "category", "number" or "time" and was ignored`);
      }
      if (raw.timeZone !== undefined && raw.timeZone !== null) {
        const zone = text(raw, 'timeZone', what, MAX_SPARK_KEY);
        try {
          if (zone !== '') new Intl.DateTimeFormat(undefined, { timeZone: zone });
          spec.timeZone = zone;
        } catch {
          warn(`${what}.timeZone ${describe(zone)} is not a time zone and was ignored`);
        }
      }
      break;
    case 'button':
      spec.label = text(raw, 'label', what, MAX_LABEL);
      spec.action = text(raw, 'action', what, MAX_ACTION);
      break;
    case 'custom':
      spec.name = text(raw, 'name', what, MAX_LABEL);
      if (spec.name === '') {
        warn(
          `${what}: a "custom" cell needs the name of a registered renderer; the cell shows text`,
        );
        return null;
      }
      break;
    default:
  }
  return spec;
}

// ---------------------------------------------------------------- URLs

function resolved(url: string): URL | null {
  if (url.length > MAX_HREF) return null;
  try {
    return new URL(url, document.baseURI);
  } catch {
    return null;
  }
}

/** The address a link cell may point to: http, https or mailto after resolution; else `''`. */
export function safeHref(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed === '') return '';
  const parsed = resolved(trimmed);
  if (!parsed) return '';
  const protocol = parsed.protocol;
  return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' ? parsed.href : '';
}

const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** The address an image cell may load: http, https, or a small bitmap `data:` URL; else `''`. */
export function safeImageSrc(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed === '') return '';
  if (/^data:/i.test(trimmed)) {
    return trimmed.length <= MAX_DATA_URL && DATA_IMAGE.test(trimmed) ? trimmed : '';
  }
  const parsed = resolved(trimmed);
  if (!parsed) return '';
  return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
}

/**
 * Fill the `{field}` placeholders of a link template. Each value is percent-encoded, so that a
 * value cannot change the address beyond its own place in it.
 */
export function fillTemplate(template: string, read: (field: string) => unknown): string {
  let missing = false;
  const href = template.replace(/\{([^{}]{1,200})\}/g, (_match, field: string) => {
    const value = read(field);
    if (value === null || value === undefined || value === '' || typeof value === 'object') {
      missing = true;
      return '';
    }
    return encodeURIComponent(String(value).slice(0, 500));
  });
  return missing ? '' : href;
}

// ---------------------------------------------------------------- sparkline numbers

/** The numbers of a sparkline cell: an array, or text with `,` `;` `|` or spaces between them. */
export function sparkValues(value: unknown): number[] {
  let parts: readonly unknown[];
  if (Array.isArray(value)) parts = value;
  else if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    parts = Array.prototype.slice.call(value, 0, MAX_SPARK_POINTS) as unknown[];
  } else if (typeof value === 'string') {
    parts = value.slice(0, 8_000).split(/[\s,;|]+/);
  } else return [];
  const out: number[] = [];
  for (let i = 0; i < parts.length && out.length < MAX_SPARK_POINTS; i++) {
    const part = parts[i];
    const n =
      typeof part === 'number'
        ? part
        : typeof part === 'string' && part !== ''
          ? Number(part)
          : NaN;
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Charts slice: the points of a sparkline cell, and what their x says about them. */
export interface SparkData {
  values: number[];
  /**
   * The x of each point: a number, or the milliseconds of a date. Null when the points have no
   * x that places them (plain numbers, or an x axis of categories).
   */
  xs: number[] | null;
  /** The share of the width each point stands at (0 to 1, ascending); null: spread evenly. */
  at: number[] | null;
  /** The x of each point as it was given, as text (an x axis of categories); null without one. */
  labels: string[] | null;
}

const NO_X: Pick<SparkData, 'xs' | 'at' | 'labels'> = { xs: null, at: null, labels: null };

/** An own data property of a point; anything else (inherited, a getter that throws) is nothing. */
function ownOf(point: object, key: string): unknown {
  try {
    return Object.prototype.hasOwnProperty.call(point, key)
      ? (point as Record<string, unknown>)[key]
      : undefined;
  } catch {
    return undefined;
  }
}

const numberOf = (part: unknown): number =>
  typeof part === 'number' ? part : typeof part === 'string' && part !== '' ? Number(part) : NaN;

/**
 * Charts slice: the points of a sparkline cell. Plain numbers (an array, or text) are what
 * `sparkValues` reads. A list whose entries are pairs `[x, y]` or objects (read by the column's
 * `xKey` and `yKey`, own properties only) is a list of points with an x: at most
 * `MAX_SPARK_SCAN` entries are looked at, the first `MAX_SPARK_POINTS` with a finite y are kept,
 * and with `xAxis: 'number'` or `'time'` those whose x is no number (no date) are dropped and the
 * rest stand in the order of x.
 */
export function sparkPoints(
  value: unknown,
  spec: Pick<CellSpec, 'xKey' | 'yKey' | 'xAxis'>,
): SparkData {
  if (!Array.isArray(value) || !shapedPoints(value)) return { values: sparkValues(value), ...NO_X };
  return pointsOf(value, spec, MAX_SPARK_POINTS);
}

/** Whether a list is one of points with an x: its first entry that is not empty is an object. */
function shapedPoints(value: readonly unknown[]): boolean {
  const scan = Math.min(value.length, MAX_SPARK_SCAN);
  for (let i = 0; i < scan; i++) {
    const entry: unknown = value[i];
    if (entry !== null && typeof entry === 'object') return true;
    if (entry !== null && entry !== undefined && entry !== '') return false;
  }
  return false;
}

function pointsOf(
  value: readonly unknown[],
  spec: Pick<CellSpec, 'xKey' | 'yKey' | 'xAxis'>,
  most: number,
): SparkData {
  const scan = Math.min(value.length, MAX_SPARK_SCAN);
  const placed = spec.xAxis !== 'category';
  const ys: number[] = [];
  const xs: number[] = [];
  const labels: string[] = [];
  for (let i = 0; i < scan && ys.length < most; i++) {
    const entry: unknown = value[i];
    let x: unknown;
    let y: unknown = entry;
    if (Array.isArray(entry)) {
      x = entry[0];
      y = entry[1];
    } else if (entry instanceof Date) {
      continue;
    } else if (entry !== null && typeof entry === 'object') {
      x = ownOf(entry, spec.xKey);
      y = ownOf(entry, spec.yKey);
    }
    const n = numberOf(y);
    if (!Number.isFinite(n)) continue;
    if (placed) {
      let at = NaN;
      if (spec.xAxis === 'number') at = numberOf(x);
      else if (x instanceof Date) at = x.getTime();
      else if (typeof x === 'number') at = x;
      else if (typeof x === 'string' && x !== '' && x.length <= MAX_SPARK_KEY) at = Date.parse(x);
      // What a date can be bounds the times; a number only has to be finite.
      if (!Number.isFinite(at) || (spec.xAxis === 'time' && Math.abs(at) > 8.64e15)) continue;
      xs.push(at);
    } else {
      let label = '';
      if (typeof x === 'string') label = x.slice(0, MAX_SPARK_KEY);
      else if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'bigint') {
        label = String(x);
      } else if (x instanceof Date && x.getTime() === x.getTime()) {
        label = x.toISOString().slice(0, 10);
      }
      labels.push(label);
    }
    ys.push(n);
  }
  if (!placed) return { values: ys, xs: null, at: null, labels };
  const order = ys.map((_y, i) => i).sort((a, b) => xs[a] - xs[b] || a - b);
  const sortedX = order.map((i) => xs[i]);
  const low = sortedX.length > 0 ? sortedX[0] : 0;
  const high = sortedX.length > 0 ? sortedX[sortedX.length - 1] : 0;
  // Two numbers at the ends of what a double holds: their distance is taken at half scale.
  const span = high / 2 - low / 2;
  return {
    values: order.map((i) => ys[i]),
    xs: sortedX,
    at: sortedX.map((x) => (span > 0 ? (x / 2 - low / 2) / span : 0.5)),
    labels: null,
  };
}

/**
 * Charts slice: the text of a sparkline cell whose value is a list of points with an x, for
 * what writes cells as formatted text (copy, export): `x: y` for the first
 * `MAX_SPARK_TEXT_POINTS` points, in the order they are drawn. Null for any other value: that is text as it always was.
 */
export function sparkText(
  value: unknown,
  spec: Pick<CellSpec, 'xKey' | 'yKey' | 'xAxis'>,
): string | null {
  // (A list of numbers, the common cell, is told apart by its first entry and costs nothing here.)
  if (!Array.isArray(value) || !shapedPoints(value)) return null;
  const data = pointsOf(value, spec, MAX_SPARK_TEXT_POINTS);
  const parts: string[] = [];
  for (let i = 0; i < data.values.length; i++) {
    let x = '';
    if (data.labels) x = data.labels[i];
    else if (data.xs) {
      const at = data.xs[i];
      if (spec.xAxis === 'time') {
        // A date as the grid writes dates in text: ISO 8601, the day alone at midnight UTC.
        const iso = new Date(at).toISOString();
        x = at % 86_400_000 === 0 ? iso.slice(0, 10) : iso;
      } else x = String(at);
    }
    parts.push(x === '' ? String(data.values[i]) : `${x}: ${data.values[i]}`);
  }
  return parts.join(', ');
}

/**
 * The `d` of a sparkline path in a box of `width` × `height` (y grows downwards). With `at`
 * (charts slice) the points stand at those shares of the width instead of evenly.
 */
export function sparkPath(
  values: readonly number[],
  variant: CellSpec['variant'],
  width: number,
  height: number,
  at: readonly number[] | null = null,
): string {
  const count = values.length;
  if (count === 0) return '';
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  // Bars and areas stand on zero when the numbers do not cross it.
  if (variant !== 'line') {
    if (low > 0) low = 0;
    if (high < 0) high = 0;
  }
  const span = high - low || 1;
  const pad = 1;
  const y = (value: number) =>
    Math.round((pad + (1 - (value - low) / span) * (height - 2 * pad)) * 100) / 100;
  const r = (n: number) => Math.round(n * 100) / 100;
  const places =
    at && at.length === count ? sparkPlaces(count, at, variant === 'bar', width) : null;
  if (variant === 'bar') {
    const slot = width / count;
    const bar = places ? places.bar : Math.max(0.5, slot * 0.8);
    const base = y(Math.min(Math.max(0, low), high));
    let d = '';
    for (let i = 0; i < count; i++) {
      const top = y(values[i]);
      const x = places ? r(places.x(i) - bar / 2) : r(i * slot + (slot - bar) / 2);
      // A value of zero still gets a hairline, so that the bar is there.
      const h = Math.abs(base - top) < 0.5 ? 0.5 : r(base - top);
      d += `M${x} ${base}v${-h}h${r(bar)}v${h}z`;
    }
    return d;
  }
  const stepX = count > 1 ? width / (count - 1) : 0;
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = places ? places.x(i) : r(count > 1 ? i * stepX : 0);
    d += `${i === 0 ? 'M' : 'L'}${count > 1 ? x : 0} ${y(values[i])}`;
  }
  if (count === 1) d += `L${width} ${y(values[0])}`;
  if (variant === 'area') {
    const base = y(Math.min(Math.max(0, low), high));
    d += `L${width} ${base}L0 ${base}z`;
  }
  return d;
}
