/**
 * Charts slice: a chart as data. `normalizeChart` copies whatever was assigned into a known shape
 * (own properties only, every list cut before it is read), `chartJson` writes it back with the
 * keys that differ from the defaults. Nothing here touches the DOM or the rows; the columns a
 * chart names are resolved when it is drawn, so a chart may be assigned before its columns.
 */
import type { AeGridChart, AeGridChartType } from '../types.js';
import { describe, warn } from './warn.js';

/** Most charts a grid holds. */
export const MAX_CHARTS = 8;
/** Most series of a chart. */
export const MAX_CHART_SERIES = 50;
/** Most categories a chart draws (`maxCategories`), and how many it draws when not told. */
export const MAX_CHART_CATEGORIES = 2000;
export const DEFAULT_CHART_CATEGORIES = 100;
/** Most marks (bars, points) a chart draws; categories are cut to stay below it. */
export const MAX_CHART_MARKS = 5000;
/** Most slices of a pie; the categories after them are one slice. */
export const MAX_CHART_SLICES = 12;
/** Most rows read on the main thread for a chart that is not aggregated in the pipeline. */
export const MAX_CHART_DIRECT_ROWS = 20_000;
export const MAX_CHART_TITLE = 200;
export const MAX_CHART_ID = 64;
/** Characters of a category or series name a chart shows. */
export const MAX_CHART_LABEL = 200;
const MAX_COLUMN_ID = 20_000;

export const CHART_TYPES: readonly AeGridChartType[] = [
  'column',
  'bar',
  'line',
  'area',
  'pie',
  'donut',
  'scatter',
];
export const CHART_AGGREGATES = ['sum', 'avg', 'min', 'max', 'count', 'none'] as const;
export const CHART_STACKS = ['none', 'stacked', 'percent'] as const;
export const CHART_ORDERS = ['data', 'category', 'value', 'valueAsc'] as const;
export const CHART_PLACEMENTS = ['below', 'side', 'dialog'] as const;
export const CHART_AXES = ['category', 'time'] as const;

/** A validated chart: every key present. */
export interface ChartSpec {
  id: string;
  type: AeGridChartType;
  source: 'range' | 'pivot';
  rows: { start: number; end: number } | null;
  category: string;
  series: string[];
  aggregate: (typeof CHART_AGGREGATES)[number];
  stack: (typeof CHART_STACKS)[number];
  order: (typeof CHART_ORDERS)[number];
  maxCategories: number;
  /** `time`: the categories of a date column stand where their dates are. */
  axis: (typeof CHART_AXES)[number];
  title: string;
  placement: (typeof CHART_PLACEMENTS)[number];
  legend: boolean;
  labels: boolean;
  table: boolean;
  patterns: boolean;
  hiddenSeries: string[];
  live: boolean;
  /** Cross-filtering: activating a mark filters the grid to its category. */
  filterByCategory: boolean;
}

const own = (input: object, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(input, key)
    ? (input as Record<string, unknown>)[key]
    : undefined;

function oneOf<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T,
  what: string,
): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === 'string' && (allowed as readonly string[]).includes(raw)) return raw as T;
  warn(`${what} ${describe(raw)} is not one of ${allowed.join(', ')}; using "${fallback}"`);
  return fallback;
}

function flag(raw: unknown, fallback: boolean, what: string): boolean {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === 'boolean') return raw;
  warn(`${what} must be true or false; using ${fallback}`);
  return fallback;
}

function idList(raw: unknown, what: string): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    warn(`${what} must be an array of column ids and was ignored`);
    return [];
  }
  const out: string[] = [];
  if (raw.length > MAX_CHART_SERIES) {
    warn(`${what} has more than ${MAX_CHART_SERIES} entries; the rest was ignored`);
  }
  let dropped = 0;
  const length = Math.min(raw.length, MAX_CHART_SERIES);
  for (let i = 0; i < length; i++) {
    const entry: unknown = raw[i];
    if (
      typeof entry === 'string' &&
      entry !== '' &&
      entry.length <= MAX_COLUMN_ID &&
      !out.includes(entry)
    ) {
      out.push(entry);
    } else dropped++;
  }
  if (dropped)
    warn(`${what}: ${dropped} entries that are not column ids (or repeat one) were dropped`);
  return out;
}

/** A row position of a range: a whole number from 0 up, or -1 when it is not one. */
function position(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
    ? Math.min(Math.floor(raw), 0xfffffffe)
    : -1;
}

/**
 * Copy a chart description into a known shape. Null (with one warning) for anything that is not
 * an object. `id` is `''` when none was given; the caller names the chart.
 */
export function normalizeChart(input: unknown, where = 'chart'): ChartSpec | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    warn(
      `${where} must be an object such as { type: "column", category: "country" } and was ignored`,
    );
    return null;
  }
  const rawId = own(input, 'id');
  let id = '';
  if (typeof rawId === 'string' && rawId !== '' && rawId.length <= MAX_CHART_ID) id = rawId;
  else if (rawId !== undefined && rawId !== null) {
    warn(
      `${where}.id must be a string of 1 to ${MAX_CHART_ID} characters; the grid names the chart`,
    );
  }
  const what = id ? `chart "${id}"` : where;
  let rows: ChartSpec['rows'] = null;
  const rawRows = own(input, 'rows');
  if (rawRows !== undefined && rawRows !== null) {
    const start = typeof rawRows === 'object' ? position(own(rawRows, 'start')) : -1;
    const end = typeof rawRows === 'object' ? position(own(rawRows, 'end')) : -1;
    if (start < 0 || end < 0) {
      warn(`${what}.rows must be { start, end } with row numbers from 0; every row is charted`);
    } else rows = { start: Math.min(start, end), end: Math.max(start, end) };
  }
  let category = '';
  const rawCategory = own(input, 'category');
  if (typeof rawCategory === 'string' && rawCategory.length <= MAX_COLUMN_ID)
    category = rawCategory;
  else if (rawCategory !== undefined && rawCategory !== null) {
    warn(`${what}.category must be a column id and was ignored`);
  }
  let title = '';
  const rawTitle = own(input, 'title');
  if (typeof rawTitle === 'string') {
    if (rawTitle.length > MAX_CHART_TITLE) {
      warn(`${what}.title is longer than ${MAX_CHART_TITLE} characters and was cut`);
    }
    title = rawTitle.slice(0, MAX_CHART_TITLE);
  } else if (rawTitle !== undefined && rawTitle !== null) {
    warn(`${what}.title must be a string and was ignored`);
  }
  let maxCategories = DEFAULT_CHART_CATEGORIES;
  const rawMax = own(input, 'maxCategories');
  if (rawMax !== undefined && rawMax !== null) {
    if (typeof rawMax !== 'number' || !Number.isFinite(rawMax)) {
      warn(`${what}.maxCategories must be a number; using ${DEFAULT_CHART_CATEGORIES}`);
    } else {
      maxCategories = Math.min(MAX_CHART_CATEGORIES, Math.max(1, Math.floor(rawMax)));
      if (maxCategories !== rawMax) {
        warn(`${what}.maxCategories ${describe(rawMax)} was clamped to ${maxCategories}`);
      }
    }
  }
  return {
    id,
    type: oneOf(own(input, 'type'), CHART_TYPES, 'column', `${what}.type`),
    source: oneOf(own(input, 'source'), ['range', 'pivot'] as const, 'range', `${what}.source`),
    rows,
    category,
    series: idList(own(input, 'series'), `${what}.series`),
    aggregate: oneOf(own(input, 'aggregate'), CHART_AGGREGATES, 'sum', `${what}.aggregate`),
    stack: oneOf(own(input, 'stack'), CHART_STACKS, 'none', `${what}.stack`),
    order: oneOf(own(input, 'order'), CHART_ORDERS, 'data', `${what}.order`),
    maxCategories,
    axis: oneOf(own(input, 'axis'), CHART_AXES, 'category', `${what}.axis`),
    title,
    placement: oneOf(own(input, 'placement'), CHART_PLACEMENTS, 'below', `${what}.placement`),
    legend: flag(own(input, 'legend'), true, `${what}.legend`),
    labels: flag(own(input, 'labels'), false, `${what}.labels`),
    table: flag(own(input, 'table'), false, `${what}.table`),
    patterns: flag(own(input, 'patterns'), false, `${what}.patterns`),
    hiddenSeries: idList(own(input, 'hiddenSeries'), `${what}.hiddenSeries`),
    live: flag(own(input, 'live'), true, `${what}.live`),
    filterByCategory: flag(own(input, 'filterByCategory'), false, `${what}.filterByCategory`),
  };
}

/** A name no chart of the list has: `chart-1`, `chart-2`, ... */
export function freeChartId(taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const id = `chart-${n}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * A list of charts as assigned. Entries beyond `MAX_CHARTS` and entries that are not objects are
 * dropped; a chart without an id, or with one that is taken, gets a free one.
 */
export function normalizeCharts(input: unknown): ChartSpec[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    warn('charts must be an array of chart descriptions; there are no charts');
    return [];
  }
  if (input.length > MAX_CHARTS) {
    warn(`charts has more than ${MAX_CHARTS} entries; the rest was ignored`);
  }
  const out: ChartSpec[] = [];
  const taken = new Set<string>();
  const length = Math.min(input.length, MAX_CHARTS);
  for (let i = 0; i < length; i++) {
    const spec = normalizeChart(input[i], `charts[${i}]`);
    if (!spec) continue;
    if (spec.id !== '' && taken.has(spec.id)) {
      warn(`charts: the id "${spec.id}" is used twice; the second chart was renamed`);
      spec.id = '';
    }
    if (spec.id === '') spec.id = freeChartId(taken);
    taken.add(spec.id);
    out.push(spec);
  }
  return out;
}

/**
 * The chart as JSON: its id, and every other key that differs from its default (`type` like the
 * rest: a column chart has none). This is what `charts`, `view.charts` and the events carry.
 */
export function chartJson(spec: ChartSpec): AeGridChart {
  const out: AeGridChart = { id: spec.id };
  if (spec.type !== 'column') out.type = spec.type;
  if (spec.source !== 'range') out.source = spec.source;
  if (spec.rows) out.rows = { start: spec.rows.start, end: spec.rows.end };
  if (spec.category !== '') out.category = spec.category;
  if (spec.series.length > 0) out.series = [...spec.series];
  if (spec.aggregate !== 'sum') out.aggregate = spec.aggregate;
  if (spec.stack !== 'none') out.stack = spec.stack;
  if (spec.order !== 'data') out.order = spec.order;
  if (spec.maxCategories !== DEFAULT_CHART_CATEGORIES) out.maxCategories = spec.maxCategories;
  if (spec.axis !== 'category') out.axis = spec.axis;
  if (spec.title !== '') out.title = spec.title;
  if (spec.placement !== 'below') out.placement = spec.placement;
  if (!spec.legend) out.legend = false;
  if (spec.labels) out.labels = true;
  if (spec.table) out.table = true;
  if (spec.patterns) out.patterns = true;
  if (spec.hiddenSeries.length > 0) out.hiddenSeries = [...spec.hiddenSeries];
  if (!spec.live) out.live = false;
  if (spec.filterByCategory) out.filterByCategory = true;
  return out;
}
