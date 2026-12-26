/**
 * Charts slice: the layer. It keeps the charts of a grid as validated data (`grid.charts`,
 * `view.charts`), makes a chart from the selected cells, and reports changes. Everything that
 * computes or draws a chart is in `chart-view.ts`, which is loaded the first time a grid has a
 * chart to show: a grid without charts carries this file and the description of a chart
 * (`chart-spec.ts`) only. See INTERNALS.md, "Charts".
 */
import type {
  AeGridChangeSource,
  AeGridChart,
  AeGridChartChangeEventDetail,
  AeGridChartData,
  AeGridResolvedRange,
} from '../types.js';
import { announce } from './announce.js';
import type { ChartSpec } from './chart-spec.js';
import {
  MAX_CHARTS,
  chartJson,
  freeChartId,
  normalizeChart,
  normalizeCharts,
} from './chart-spec.js';
import type { Col, GridHost, GridLayer } from './contracts.js';
import { warn } from './warn.js';

/** What the element's public members reach of this layer. */
export interface ChartsLayer extends GridLayer {
  get(): AeGridChart[];
  set(value: unknown, source: AeGridChangeSource): void;
  create(options: unknown, source: AeGridChangeSource): string | null;
  update(id: unknown, changes: unknown, source: AeGridChangeSource): boolean;
  remove(id: unknown, source: AeGridChangeSource): boolean;
  data(id: unknown): Promise<AeGridChartData | null>;
  export(id: unknown, options: unknown): Promise<Blob | null>;
  focus(id: unknown): boolean;
  /** A promise while a chart is being loaded, computed or drawn; null when none is. */
  settled(): Promise<void> | null;
}

/** The part that is loaded on demand (`chart-view.ts`). */
export interface ChartViews {
  /** Bring the panels in line with the charts: create, change and remove them. */
  sync(specs: readonly ChartSpec[]): void;
  afterPaint(): void;
  disconnect(): void;
  data(id: string): Promise<AeGridChartData | null>;
  export(id: string, options: unknown): Promise<Blob | null>;
  focus(id: string): boolean;
  /** Focus to the first floating chart (the last for -1); false when no chart floats. */
  float(step: 1 | -1): boolean;
  settled(): Promise<void> | null;
}

/** What a chart's own controls change, through the layer. */
export interface ChartsApi {
  update(id: string, changes: AeGridChart): void;
  remove(id: string): void;
}

interface RangedElement {
  ranges?: AeGridResolvedRange[];
}

const layers = new WeakMap<HTMLElement, ChartsLayer>();

/** The charts layer of a grid, for the parts of the grid that make a chart (the context menu). */
export function chartsOf(host: GridHost): ChartsLayer | undefined {
  return layers.get(host.element);
}

export function chartsLayer(): ChartsLayer {
  let host: GridHost | null = null;
  let specs: ChartSpec[] = [];
  let views: ChartViews | null = null;
  let loading: Promise<void> | null = null;

  const json = () => specs.map(chartJson);

  const api: ChartsApi = {
    update: (id, changes) => void layer.update(id, changes, 'user'),
    remove: (id) => void layer.remove(id, 'user'),
  };

  /** Load the drawing part once there is something to draw, then hand it the charts. */
  const show = () => {
    if (views) {
      views.sync(specs);
      return;
    }
    const h = host;
    if (!h || loading || specs.length === 0) return;
    loading = import('./chart-view.js').then(
      (module) => {
        loading = null;
        views = module.createChartViews(h, api);
        views.sync(specs);
      },
      (error: unknown) => {
        loading = null;
        warn(`charts could not be loaded: ${String(error)}`);
      },
    );
  };

  const changed = (
    chartId: string | null,
    reason: AeGridChartChangeEventDetail['reason'],
    source: AeGridChangeSource,
  ) => {
    show();
    const h = host;
    if (!h) return;
    h.emit('ae-grid-chart-change', { chartId, reason, charts: json(), source });
    h.viewChanged('charts', source);
  };

  /** The columns a chart made without `series` is about: those of the cell ranges, else all shown. */
  function columnsInSight(h: GridHost, ranges: readonly AeGridResolvedRange[]): Col[] {
    const cols = h.layout.cols;
    const out: Col[] = [];
    for (const laid of cols) {
      if (laid.col.special) continue;
      let inside = ranges.length === 0;
      for (let r = 0; r < ranges.length && !inside; r++) {
        const from = h.layout.byId.get(ranges[r].startColumn);
        const to = h.layout.byId.get(ranges[r].endColumn);
        if (!from || !to) continue;
        inside =
          laid.index >= Math.min(from.index, to.index) &&
          laid.index <= Math.max(from.index, to.index);
      }
      if (inside) out.push(laid.col);
    }
    return out;
  }

  const layer: ChartsLayer = {
    name: 'charts',

    connect(h) {
      host = h;
      layers.set(h.element, layer);
      show();
    },

    disconnect() {
      views?.disconnect();
    },

    afterPaint() {
      views?.afterPaint();
    },

    keydown(event) {
      // F6 on a cell leads into the charts that float over the grid (Shift+F6: the last first).
      if (event.key !== 'F6' || event.altKey || event.ctrlKey || event.metaKey) return false;
      return views !== null && views.float(event.shiftKey ? -1 : 1);
    },

    viewState() {
      return specs.length > 0 ? { charts: json() } : {};
    },

    applyView(view) {
      const before = JSON.stringify(json());
      specs = normalizeCharts(view.charts);
      if (JSON.stringify(json()) !== before) show();
      return false;
    },

    get: json,

    set(value, source) {
      const before = JSON.stringify(json());
      specs = normalizeCharts(value);
      if (JSON.stringify(json()) === before) return;
      changed(null, 'assign', source);
    },

    create(options, source) {
      const h = host;
      const given =
        options !== null && typeof options === 'object' && !Array.isArray(options)
          ? (options as Record<string, unknown>)
          : {};
      const has = (key: string) =>
        Object.prototype.hasOwnProperty.call(given, key) &&
        given[key] !== undefined &&
        given[key] !== null;
      const spec = normalizeChart(given, 'createChart()');
      if (!spec) return null;
      if (specs.length >= MAX_CHARTS) {
        warn(`createChart(): a grid holds at most ${MAX_CHARTS} charts`);
        if (h) announce(h.msg('chartTooMany', { count: MAX_CHARTS }));
        return null;
      }
      const taken = new Set(specs.map((entry) => entry.id));
      if (spec.id === '' || taken.has(spec.id)) {
        if (spec.id !== '')
          warn(`createChart(): the id "${spec.id}" is taken; the chart was renamed`);
        spec.id = freeChartId(taken);
      }
      // A pivot on display is what its cells are about: charted as a pivot unless told otherwise.
      if (h && h.source.derived && !has('source')) spec.source = 'pivot';
      if (spec.source === 'range' && !has('series')) {
        if (!h) return null;
        const ranges = (h.element as RangedElement).ranges ?? [];
        const cols = columnsInSight(h, ranges);
        if (!has('category')) {
          const named = cols.find((col) => col.type !== 'number');
          spec.category = named ? named.id : '';
        }
        spec.series = cols
          .filter((col) => col.type === 'number' && col.id !== spec.category)
          .slice(0, 50)
          .map((col) => col.id);
        if (!has('rows') && ranges.length > 0) {
          let start = Infinity;
          let end = -1;
          for (const range of ranges) {
            start = Math.min(start, range.startRow, range.endRow);
            end = Math.max(end, range.startRow, range.endRow);
          }
          // A range over every row stands for "the rows of the view", however many there are later.
          const whole = start <= 0 && end >= h.view.rowCount - 1;
          if (!whole && end >= 0) spec.rows = { start, end };
        }
        if (spec.series.length === 0) {
          announce(h.msg('chartNoNumbers'));
          return null;
        }
      }
      specs = [...specs, spec];
      changed(spec.id, 'create', source);
      if (h && source === 'user') announce(h.msg('chartCreated'));
      return spec.id;
    },

    update(id, changes, source) {
      const at = specs.findIndex((entry) => entry.id === id);
      if (at < 0 || changes === null || typeof changes !== 'object' || Array.isArray(changes)) {
        return false;
      }
      const merged: Record<string, unknown> = { ...chartJson(specs[at]) };
      for (const key of Object.keys(changes).slice(0, 64)) {
        if (key !== 'id') merged[key] = (changes as Record<string, unknown>)[key];
      }
      const next = normalizeChart(merged, `updateChart("${specs[at].id}")`);
      if (!next) return false;
      next.id = specs[at].id;
      if (JSON.stringify(chartJson(next)) === JSON.stringify(chartJson(specs[at]))) return false;
      specs = specs.map((entry, index) => (index === at ? next : entry));
      changed(next.id, 'update', source);
      return true;
    },

    remove(id, source) {
      const at = specs.findIndex((entry) => entry.id === id);
      if (at < 0) return false;
      const removed = specs[at].id;
      specs = specs.filter((_entry, index) => index !== at);
      changed(removed, 'remove', source);
      if (host && source === 'user') announce(host.msg('chartRemoved'));
      return true;
    },

    async data(id) {
      if (typeof id !== 'string' || !specs.some((entry) => entry.id === id)) return null;
      show();
      if (loading) await loading;
      return views ? views.data(id) : null;
    },

    async export(id, options) {
      if (typeof id !== 'string' || !specs.some((entry) => entry.id === id)) return null;
      show();
      if (loading) await loading;
      return views ? views.export(id, options) : null;
    },

    focus(id) {
      return typeof id === 'string' && views !== null && views.focus(id);
    },

    settled() {
      if (loading) return loading.then(() => views?.settled() ?? undefined);
      return views ? views.settled() : null;
    },
  };
  return layer;
}
