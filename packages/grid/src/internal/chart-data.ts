/**
 * Charts slice: what a chart shows. `computeChart` turns a chart description and the grid's
 * current rows into categories and series of numbers. Rows of the data grouped by a category are
 * aggregated by the pipeline (`GridHost.chartData`, a Worker for large data); what cannot be
 * aggregated there (one point per row, a pivot's rows, rows a server supplies) is read here from a
 * bounded number of rows. Loaded with `chart-view.ts`.
 */
import type { AeGridAggregate, AeGridChartData } from '../types.js';
import type { ChartSpec } from './chart-spec.js';
import {
  MAX_CHART_DIRECT_ROWS,
  MAX_CHART_LABEL,
  MAX_CHART_MARKS,
  MAX_CHART_SERIES,
} from './chart-spec.js';
import { placeable } from './chart-time.js';
import type { Col, GridHost } from './contracts.js';
import { PIVOT_ID_PREFIX, dataRowAt } from './contracts.js';
import { toEpoch, toNumber } from './format.js';
import type { MessageKey } from './messages.js';
import { warn } from './warn.js';

export interface ChartSeries {
  id: string;
  label: string;
  /** One value per category; NaN where the category has none. */
  values: number[];
  /** `scatter`: the x value of each point. */
  x?: number[];
  hidden: boolean;
  /** Position among all series of the chart: what its colour and pattern follow. */
  slot: number;
  col: Col | null;
}

export interface ChartModel {
  spec: ChartSpec;
  title: string;
  categories: string[];
  categoryLabel: string;
  categoryCol: Col | null;
  /**
   * The stored value of each category (of its first row); `undefined` for the category of rows
   * without one, and where categories are not values of a column (row numbers, a pivot).
   */
  keys: unknown[];
  /**
   * A time axis: the moment of each category (epoch milliseconds), ascending; null when the
   * categories stand side by side.
   */
  times: number[] | null;
  /**
   * Cross-filtering: whether activating a mark filters the grid to its category, and, while
   * the category column has a filter, which categories pass it (null without one).
   */
  crossing: boolean;
  selected: boolean[] | null;
  series: ChartSeries[];
  rowCount: number;
  total: number;
  truncated: boolean;
  partial: boolean;
  /** What the reader must know about the numbers: cut lists, rows not loaded. */
  notes: string[];
  /** Why nothing can be drawn; `''` when something can. */
  empty: string;
}

/** The stored value of a category; a value that says nothing (empty, NaN) is `undefined`. */
const keyOf = (value: unknown): unknown =>
  value === null || value === '' || (typeof value === 'number' && value !== value)
    ? undefined
    : value;

/** The column filters of the grid, as its `filters` property reports them. */
export const filtersOf = (h: GridHost): Record<string, unknown> =>
  ((h.element as unknown as { filters?: Record<string, unknown> }).filters ?? {}) as Record<
    string,
    unknown
  >;

/** A number a chart can place: finite and not so large that a span of two overflows. */
export const drawable = (value: number): boolean => Math.abs(value) <= 1e300;

/** A name as a chart shows it: cut where it is longer than any label can use. */
const clip = (text: string): string =>
  text.length > MAX_CHART_LABEL ? `${text.slice(0, MAX_CHART_LABEL - 1)}…` : text;

const AGG_NAMES: Record<string, MessageKey> = {
  avg: 'aggAvg',
  min: 'aggMin',
  max: 'aggMax',
  count: 'aggCount',
};

interface PivotRowInfo {
  pivot?: { level: number; total: boolean };
}

function blankModel(spec: ChartSpec): ChartModel {
  return {
    spec,
    title: spec.title,
    categories: [],
    categoryLabel: '',
    categoryCol: null,
    keys: [],
    times: null,
    crossing: false,
    selected: null,
    series: [],
    rowCount: 0,
    total: 0,
    truncated: false,
    partial: false,
    notes: [],
    empty: '',
  };
}

/** Most categories (or points per series) of a chart with this many series on display. */
function categoryLimit(spec: ChartSpec, visible: number): number {
  return Math.max(
    1,
    Math.min(spec.maxCategories, Math.floor(MAX_CHART_MARKS / Math.max(1, visible))),
  );
}

const isPie = (spec: ChartSpec): boolean => spec.type === 'pie' || spec.type === 'donut';

/**
 * The series of a chart that are not drawn: those switched off, and in a pie or donut every
 * series but the first that is left, because a circle holds the shares of one series. What is
 * not drawn is told apart here, once, so that the title, the names for assistive technology, the
 * table, the files and the mark budget all describe the drawing.
 */
function hiddenOf(spec: ChartSpec, ids: readonly string[]): Set<string> {
  const hidden = new Set(spec.hiddenSeries);
  if (isPie(spec)) {
    const drawn = ids.find((id) => !hidden.has(id));
    for (const id of ids) if (id !== drawn) hidden.add(id);
  }
  return hidden;
}

function seriesLabel(h: GridHost, spec: ChartSpec, col: Col): string {
  const name = col.header || col.id;
  const key = AGG_NAMES[spec.aggregate];
  if (!key || spec.type === 'scatter' || spec.source === 'pivot') return name;
  return h.msg('chartSeriesAggregate', { column: name, aggregate: h.msg(key) });
}

/** The chart types whose categories can stand on a time axis. */
const timed = (spec: ChartSpec): boolean =>
  spec.axis === 'time' && (spec.type === 'line' || spec.type === 'area' || spec.type === 'column');

/**
 * A time axis: every category gets the moment of its date, categories without one are left out
 * and counted, and the rest stand in the order of time (which is the order a line is drawn in).
 */
function placeInTime(h: GridHost, model: ChartModel): void {
  const spec = model.spec;
  if (!timed(spec) || model.empty !== '') return;
  const col = model.categoryCol;
  if (!col || col.type !== 'date' || spec.source === 'pivot') {
    if (model.categories.length > 0) model.notes.push(h.msg('chartNoTime'));
    return;
  }
  const count = model.categories.length;
  const at: number[] = [];
  const moments: number[] = [];
  for (let c = 0; c < count; c++) {
    const time = c < model.keys.length ? toEpoch(model.keys[c]) : NaN;
    moments.push(time);
    if (placeable(time)) at.push(c);
  }
  const left = count - at.length;
  if (left > 0) model.notes.push(h.msg('chartNoDate', { count: left }, left));
  at.sort((a, b) => moments[a] - moments[b] || a - b);
  const pick = <T>(list: T[]): T[] => at.map((c) => list[c]);
  model.categories = pick(model.categories);
  model.keys = pick(model.keys);
  if (model.selected) model.selected = pick(model.selected);
  model.times = at.map((c) => moments[c]);
  for (const series of model.series) {
    series.values = pick(series.values);
    if (series.x) series.x = pick(series.x);
  }
}

function finish(h: GridHost, model: ChartModel): ChartModel {
  const spec = model.spec;
  // Every point of a scatter chart has an x. A model that was not read row by row (a chart of
  // the pivot, of categories while a pivot is on display) places its points one after another.
  if (spec.type === 'scatter') {
    for (const series of model.series) {
      series.x ??= Array.from(series.values, (_value, at) => at + 1);
    }
  }
  placeInTime(h, model);
  for (let c = 0; c < model.categories.length; c++) model.categories[c] = clip(model.categories[c]);
  for (const series of model.series) series.label = clip(series.label);
  model.categoryLabel = clip(model.categoryLabel);
  const shown = model.series.filter((series) => !series.hidden);
  const pie = isPie(spec);
  if (model.title === '') {
    const names =
      shown.length === 1
        ? shown[0].label
        : h.msg('chartSeriesCount', { count: shown.length }, shown.length);
    // A pie is of one series, also when it is cut from a pivot: its title names that series.
    if (spec.source === 'pivot' && !(pie && shown.length === 1)) {
      model.title = h.msg('chartTitlePivot');
    } else if (model.categoryLabel !== '') {
      model.title = h.msg('chartTitleBy', { series: names, category: model.categoryLabel });
    } else model.title = names;
  }
  if (model.empty === '' && model.series.length === 0) model.empty = h.msg('chartNoSeries');
  else if (model.empty === '' && model.categories.length === 0) model.empty = h.msg('chartEmpty');
  if (pie && shown.length === 1) {
    // Series the description asks for and a pie cannot show: said under the chart and to the
    // author, never drawn or counted as if they were there.
    const asked = new Set(spec.hiddenSeries);
    const left = model.series.filter((series) => series.hidden && !asked.has(series.id)).length;
    if (left > 0) {
      model.notes.push(h.msg('chartPieSeries', { series: shown[0].label }));
      warn(
        `chart "${spec.id}": a pie or donut draws one series; "${shown[0].label.slice(0, 60)}" is drawn and ${left} more ${left === 1 ? 'is' : 'are'} left out (hide or reorder the series to draw another)`,
      );
    }
  }
  if (model.partial) model.notes.push(h.msg('chartPartial'));
  if (!spec.live) model.notes.push(h.msg('chartFrozen'));
  return model;
}

/** The series columns of a range chart: the named columns that exist and hold numbers. */
function seriesColumns(h: GridHost, spec: ChartSpec, byId: Map<string, Col>): Col[] {
  const out: Col[] = [];
  for (const id of spec.series) {
    const col = byId.get(id);
    if (!col) {
      warn(
        `chart "${spec.id}": the series column "${id.slice(0, 60)}" does not exist and was left out`,
      );
    } else if (col.type !== 'number' && spec.aggregate !== 'count') {
      warn(
        `chart "${spec.id}": the series column "${id.slice(0, 60)}" is not a number column and was left out`,
      );
    } else out.push(col);
  }
  return out;
}

/** Rows charted one by one (no aggregation, and every scatter chart). */
function rowsModel(h: GridHost, spec: ChartSpec, category: Col | null, cols: Col[]): ChartModel {
  const model = blankModel(spec);
  const view = h.view;
  const source = h.source;
  const scatter = spec.type === 'scatter';
  // A scatter chart without a category column reads x from its first series.
  let xCol = category;
  let yCols = cols;
  if (scatter && !xCol && cols.length > 1) {
    xCol = cols[0];
    yCols = cols.slice(1);
  }
  model.categoryCol = xCol;
  model.categoryLabel = xCol ? xCol.header || xCol.id : '';
  const hidden = hiddenOf(
    spec,
    yCols.map((col) => col.id),
  );
  model.series = yCols.map((col, slot) => ({
    id: col.id,
    label: col.header || col.id,
    values: [],
    hidden: hidden.has(col.id),
    slot,
    col,
    ...(scatter ? { x: [] as number[] } : {}),
  }));
  const top = spec.rows ? spec.rows.start : 0;
  const bottom = Math.min(view.rowCount - 1, spec.rows ? spec.rows.end : view.rowCount - 1);
  const span = Math.max(0, bottom - top + 1);
  const visible = model.series.filter((series) => !series.hidden).length;
  const limit = categoryLimit(spec, visible);
  // A scatter chart of many rows shows evenly spaced ones; other charts show the first rows.
  const step = scatter ? Math.max(1, Math.ceil(span / limit)) : 1;
  let read = 0;
  let unloaded = false;
  const date = !!xCol && xCol.type === 'date';
  for (let i = top; i <= bottom && model.categories.length < limit; i += step) {
    if (++read > MAX_CHART_DIRECT_ROWS) break;
    const at = dataRowAt(h, i);
    if (at < 0) {
      if (i < view.rowCount && view.sourceAt(i) >= 0 && !source.isLoaded(view.sourceAt(i))) {
        unloaded = true;
      }
      continue;
    }
    let x = NaN;
    if (scatter) {
      x = xCol
        ? date
          ? toEpoch(source.value(at, xCol))
          : toNumber(source.value(at, xCol))
        : model.categories.length + 1;
    }
    model.categories.push(
      xCol ? h.format(source.value(at, xCol), xCol) || h.msg('chartBlank') : String(i + 1),
    );
    if (xCol) model.keys.push(keyOf(source.value(at, xCol)));
    for (const series of model.series) {
      series.values.push(toNumber(source.value(at, series.col as Col)));
      if (series.x) series.x.push(x);
    }
  }
  model.rowCount = model.categories.length;
  model.total = span;
  model.partial = unloaded;
  model.truncated = span > model.categories.length && !unloaded;
  if (model.truncated) {
    model.notes.push(
      h.msg(scatter ? 'chartPointsCut' : 'chartRowsCut', {
        shown: model.categories.length,
        total: span,
      }),
    );
  }
  return model;
}

/** The pivot on display: one category per row group that shows no children, one series per value column. */
function pivotModel(h: GridHost, spec: ChartSpec): ChartModel {
  const model = blankModel(spec);
  const source = h.source;
  if (!source.derived) {
    model.empty = h.msg('chartNoPivot');
    return model;
  }
  const wanted = spec.series.length > 0 ? new Set(spec.series) : null;
  let rowsCol: Col | null = null;
  const cols: Col[] = [];
  let more = 0;
  for (const laid of h.layout.cols) {
    const col = laid.col;
    if (col.special || !col.id.startsWith(PIVOT_ID_PREFIX)) continue;
    if (col.id === `${PIVOT_ID_PREFIX}rows`) {
      rowsCol = col;
      continue;
    }
    if (wanted ? !wanted.has(col.id) : col.id.startsWith(`${PIVOT_ID_PREFIX}total:`)) continue;
    if (cols.length < MAX_CHART_SERIES) cols.push(col);
    else more++;
  }
  const hidden = hiddenOf(
    spec,
    cols.map((col) => col.id),
  );
  model.series = cols.map((col, slot) => ({
    id: col.id,
    label: col.header || col.id,
    values: [],
    hidden: hidden.has(col.id),
    slot,
    col,
  }));
  model.categoryCol = rowsCol;
  model.categoryLabel = rowsCol ? rowsCol.header || rowsCol.id : '';
  if (more > 0) {
    model.truncated = true;
    model.notes.push(h.msg('chartSeriesCut', { shown: cols.length, total: cols.length + more }));
  }
  const view = h.view;
  const grid = h.element as HTMLElement & { getRow?(index: number): PivotRowInfo | null };
  const visible = model.series.filter((series) => !series.hidden).length;
  const limit = categoryLimit(spec, visible);
  const scan = Math.min(view.rowCount, MAX_CHART_DIRECT_ROWS);
  const path: string[] = [];
  let leaves = 0;
  let level = -1;
  let pending = -1;
  // A row is a category when the row after it is not one of its children.
  const take = (index: number) => {
    leaves++;
    if (model.categories.length >= limit) return;
    const at = view.sourceAt(index);
    model.categories.push(path.slice(0, level + 1).join(' / ') || h.msg('chartBlank'));
    for (const series of model.series) {
      series.values.push(toNumber(source.value(at, series.col as Col)));
    }
  };
  // The pivot's own tables say how deep a row is; the public description of a row is the way
  // round when a layer shaped the view and did not pass them on.
  const table = view.pivot ?? h.dataView.pivot;
  for (let i = 0; i < scan; i++) {
    const at = view.sourceAt(i);
    let pivot: { level: number; total: boolean } | undefined;
    if (table) {
      if (at >= 0 && at < table.nodeCount) {
        pivot = { level: table.level[at], total: at === table.totalNode };
      }
    } else {
      const info = typeof grid.getRow === 'function' ? grid.getRow(i) : null;
      pivot = info ? info.pivot : undefined;
    }
    if (!pivot || pivot.total) continue;
    if (pending >= 0 && pivot.level <= level) take(pending);
    level = pivot.level;
    path[level] = at >= 0 && rowsCol ? h.text(at, rowsCol) : '';
    pending = i;
  }
  if (pending >= 0) take(pending);
  model.rowCount = leaves;
  model.total = leaves;
  if (leaves > model.categories.length || view.rowCount > scan) {
    model.truncated = true;
    model.notes.push(
      h.msg('chartCategoriesCut', { shown: model.categories.length, total: leaves }),
    );
  }
  return model;
}

/** Rows a server supplies, grouped here from what is loaded (a bounded number of rows). */
function loadedModel(
  h: GridHost,
  spec: ChartSpec,
  category: Col,
  cols: Col[],
  model: ChartModel,
): ChartModel {
  const view = h.view;
  const source = h.source;
  const top = spec.rows ? spec.rows.start : 0;
  const bottom = Math.min(view.rowCount - 1, spec.rows ? spec.rows.end : view.rowCount - 1);
  const slots = new Map<string, number>();
  const counts: number[][] = [];
  const fn = spec.aggregate;
  let read = 0;
  let rows = 0;
  for (let i = top; i <= bottom; i++) {
    if (++read > MAX_CHART_DIRECT_ROWS) break;
    const at = dataRowAt(h, i);
    if (at < 0) continue;
    rows++;
    const name = h.text(at, category) || h.msg('chartBlank');
    let slot = slots.get(name);
    if (slot === undefined) {
      slot = model.categories.length;
      slots.set(name, slot);
      model.categories.push(name);
      model.keys.push(keyOf(source.value(at, category)));
      counts.push(cols.map(() => 0));
      for (const series of model.series) series.values.push(NaN);
    }
    for (let s = 0; s < cols.length; s++) {
      const value = toNumber(source.value(at, cols[s]));
      if (value !== value) continue;
      const values = model.series[s].values;
      const before = values[slot];
      const seen = counts[slot][s]++;
      if (fn === 'count') values[slot] = seen + 1;
      else if (seen === 0) values[slot] = value;
      else if (fn === 'min') values[slot] = Math.min(before, value);
      else if (fn === 'max') values[slot] = Math.max(before, value);
      else values[slot] = before + value;
    }
  }
  if (fn === 'avg') {
    for (let s = 0; s < cols.length; s++) {
      const values = model.series[s].values;
      for (let c = 0; c < values.length; c++) values[c] /= counts[c][s];
    }
  }
  model.rowCount = rows;
  model.total = model.categories.length;
  model.partial = true;
  const limit = categoryLimit(spec, model.series.filter((series) => !series.hidden).length);
  if (model.categories.length > limit) {
    model.notes.push(h.msg('chartCategoriesCut', { shown: limit, total: model.categories.length }));
    model.categories.length = limit;
    model.keys.length = Math.min(model.keys.length, limit);
    for (const series of model.series) series.values.length = limit;
    model.truncated = true;
  }
  return model;
}

/**
 * Cross-filtering that was asked for where it cannot apply: said once per chart and reason (the
 * setting is kept as it was given, and a click on such a chart filters nothing).
 */
function cannotFilter(spec: ChartSpec, reason: string): void {
  if (spec.filterByCategory) {
    warn(`chart "${spec.id}": filterByCategory was ignored: ${reason}`);
  }
}

/**
 * Compute a chart. Null when the answer is stale already (the data was replaced while it was
 * computed); the caller asks again when the grid tells it about the new rows.
 */
export async function computeChart(h: GridHost, spec: ChartSpec): Promise<ChartModel | null> {
  if (spec.source === 'pivot') {
    cannotFilter(spec, 'a chart of the pivot has no category column of the data to filter by');
    return finish(h, pivotModel(h, spec));
  }
  const byId = new Map<string, Col>();
  for (const col of h.dataColumns()) byId.set(col.id, col);
  let category = spec.category === '' ? null : (byId.get(spec.category) ?? null);
  if (spec.category !== '' && !category) {
    warn(`chart "${spec.id}": the category column "${spec.category.slice(0, 60)}" does not exist`);
  }
  const cols = seriesColumns(h, spec, byId);
  if (
    spec.type === 'scatter' &&
    category &&
    category.type !== 'number' &&
    category.type !== 'date'
  ) {
    warn(
      `chart "${spec.id}": a scatter chart needs a number or date column for x; its first series is used`,
    );
    category = null;
  }
  // Rows of the data are not on display while a pivot is: only the aggregated chart can read them.
  const pivoting = h.source.derived === true;
  if (cols.length === 0) return finish(h, blankModel(spec));
  if (!pivoting && (spec.type === 'scatter' || spec.aggregate === 'none' || !category)) {
    cannotFilter(
      spec,
      spec.type === 'scatter'
        ? 'a scatter chart draws a point per row, not categories'
        : !category
          ? 'the chart has no category column'
          : 'with aggregate "none" a value is one row, not a category',
    );
    return finish(h, rowsModel(h, spec, category, cols));
  }
  const model = blankModel(spec);
  if (!category) {
    cannotFilter(spec, 'the chart has no category column');
    model.empty = h.msg('chartNeedsCategory');
    return finish(h, model);
  }
  model.categoryCol = category;
  model.categoryLabel = category.header || category.id;
  const hidden = hiddenOf(
    spec,
    cols.map((col) => col.id),
  );
  model.series = cols.map((col, slot) => ({
    id: col.id,
    label: seriesLabel(h, spec, col),
    values: [],
    hidden: hidden.has(col.id),
    slot,
    col,
  }));
  const fn: AeGridAggregate =
    spec.aggregate === 'none' || spec.type === 'scatter' ? 'sum' : spec.aggregate;
  const limit = categoryLimit(spec, model.series.filter((series) => !series.hidden).length);
  // "By value" is by the first series; in a pie that is the series the slices are of.
  const lead = isPie(spec)
    ? Math.max(
        0,
        model.series.findIndex((series) => !series.hidden),
      )
    : 0;
  const asked = lead === 0 ? cols : [cols[lead], ...cols.filter((_col, at) => at !== lead)];
  // Cross-filtering: a chart that filters the grid by its categories is computed from the rows
  // the other filters leave, so that it keeps the categories there are to choose from.
  const crossing = spec.filterByCategory && !spec.rows;
  if (spec.rows) {
    cannotFilter(
      spec,
      'the chart reads a stretch of rows (rows), and a category there is not all of its rows',
    );
  }
  const filtered = crossing && Object.prototype.hasOwnProperty.call(filtersOf(h), category.id);
  const pending = h.chartData({
    category,
    series: asked.map((col) => ({ col, fn })),
    rows: spec.rows && !pivoting ? { top: spec.rows.start, bottom: spec.rows.end } : null,
    limit,
    // A time axis is in the order of time: the earliest categories are the ones that are kept.
    order: timed(spec) && category.type === 'date' ? 'category' : spec.order,
    locale: h.locale,
    // Also without a filter of the column yet: the chart reads the same rows, in the same
    // order, before and after it filters (the view on display may be grouped; these rows are not).
    ...(crossing ? { except: true } : {}),
  });
  if (!pending) {
    // Of a stretch of rows the reason was given above.
    if (!spec.rows) {
      cannotFilter(spec, 'the rows come from a server, and the chart reads only the loaded ones');
    }
    return finish(h, loadedModel(h, spec, category, cols, model));
  }
  const source = h.dataSource;
  const values = await pending;
  if (!values || h.dataSource !== source) return null;
  // A scatter chart comes here while a pivot is on display (its rows are not to be read one by
  // one then): a point per x value, at that x.
  const xs: number[] = [];
  const date = category.type === 'date';
  for (let c = 0; c < values.first.length; c++) {
    const key = c === values.blank ? undefined : source.value(values.first[c], category);
    model.categories.push(c === values.blank ? h.msg('chartBlank') : h.format(key, category));
    model.keys.push(keyOf(key));
    xs.push(c === values.blank ? NaN : date ? toEpoch(key) : toNumber(key));
  }
  for (let s = 0; s < model.series.length; s++) {
    model.series[s].values = Array.from(values.values[asked.indexOf(cols[s])]);
    if (spec.type === 'scatter') model.series[s].x = [...xs];
  }
  model.crossing = crossing;
  if (filtered && values.passing) model.selected = Array.from(values.passing, (rows) => rows > 0);
  model.rowCount = values.rows;
  model.total = values.total;
  if (values.total > values.first.length) {
    model.truncated = true;
    model.notes.push(
      h.msg('chartCategoriesCut', { shown: values.first.length, total: values.total }),
    );
  }
  return finish(h, model);
}

/** The model as `getChartData()` reports it. */
export function chartData(model: ChartModel): AeGridChartData {
  const number = (value: number) => (value === value ? value : null);
  return {
    chartId: model.spec.id,
    type: model.spec.type,
    categories: [...model.categories],
    categoryLabel: model.categoryLabel,
    ...(model.times ? { times: [...model.times] } : {}),
    series: model.series.map((series) => ({
      id: series.id,
      label: series.label,
      values: series.values.map(number),
      ...(series.x ? { x: series.x.map(number) } : {}),
      hidden: series.hidden,
    })),
    rowCount: model.rowCount,
    totalCategories: model.total,
    truncated: model.truncated,
    partial: model.partial,
  };
}
