/**
 * Charts slice: the chart panels. This module (with `chart-data.ts`, `chart-draw.ts` and
 * `chart-styles.ts`) is loaded by the charts layer the first time a grid has a chart to show.
 *
 * A panel is one chart: a title, its controls, the plot (an SVG the keyboard can walk point by
 * point), a legend whose entries switch series off, notes about what the drawing leaves out, and
 * the same numbers as a table. Panels sit in cells of the chrome row (`chrome.ts`): under the
 * rows, beside them, or in a dialog over the grid. A panel computes its chart again when the
 * grid's rows, their order or their values changed, and draws again when its size did.
 * See INTERNALS.md, "Charts".
 */
import type {
  AeGridChart,
  AeGridChartData,
  AeGridChartRenderEventDetail,
  AeGridChartType,
  AeGridFilter,
  AeGridFilters,
} from '../types.js';
import { announce } from './announce.js';
import type { ChartModel, ChartSeries } from './chart-data.js';
import { chartData, computeChart, filtersOf } from './chart-data.js';
import type { DrawOptions, DrawPaint, Drawn, DrawnMark, LegendEntry } from './chart-draw.js';
import { CHART_COLORS, drawChart, shapePath } from './chart-draw.js';
import { clockOf } from './chart-time.js';
import type { ChartSpec } from './chart-spec.js';
import {
  CHART_AGGREGATES,
  CHART_ORDERS,
  CHART_PLACEMENTS,
  CHART_STACKS,
  CHART_TYPES,
  MAX_CHART_CATEGORIES,
  MAX_CHART_SERIES,
  MAX_CHART_TITLE,
} from './chart-spec.js';
import { adoptChartStyles } from './chart-styles.js';
import type { ChartViews, ChartsApi } from './charts.js';
import { chromeOf } from './chrome.js';
import type { Col, GridHost } from './contracts.js';
import { toEpoch } from './format.js';
import type { MessageKey } from './messages.js';
import { h } from './popup.js';
import { warn } from './warn.js';

const NS = 'http://www.w3.org/2000/svg';
/** How long a panel waits for further changes before it computes (ms). */
const SETTLE_MS = 20;
/**
 * Beside the rows there is room for a chart only in a grid that is wide enough: next to the side
 * bar the rows and the chart need 16rem each. In a narrower grid a chart placed beside the rows
 * is shown below them; its `placement` stays what it is and it returns when there is room.
 */
const BESIDE_ROOM = 512;
/** How long a chart that changed the filters waits for the grid's filter event, to say both. */
const SAY_WAIT_MS = 5000;
/**
 * The part of the room the plot and the legend share that the plot keeps when the legend shows
 * every entry. A legend that would take more keeps to its bounds, and offers all on request.
 */
const PLOT_SHARE = 0.4;
const BELOW = 'min(var(--ae-grid-chart-height, 18rem), 60%)';
const SIDE = 'min(var(--ae-grid-chart-width, 24rem), 50%)';

const TYPE_KEYS: Record<AeGridChartType, MessageKey> = {
  column: 'chartTypeColumn',
  bar: 'chartTypeBar',
  line: 'chartTypeLine',
  area: 'chartTypeArea',
  pie: 'chartTypePie',
  donut: 'chartTypeDonut',
  scatter: 'chartTypeScatter',
};
const STACK_KEYS: Record<string, MessageKey> = {
  none: 'chartStackNone',
  stacked: 'chartStackStacked',
  percent: 'chartStackPercent',
};
const PLACE_KEYS: Record<string, MessageKey> = {
  below: 'chartPlaceBelow',
  side: 'chartPlaceSide',
  dialog: 'chartPlaceDialog',
};
const AGG_KEYS: Record<string, MessageKey> = {
  sum: 'aggSum',
  avg: 'aggAvg',
  min: 'aggMin',
  max: 'aggMax',
  count: 'aggCount',
  none: 'chartAggNone',
};
const ORDER_KEYS: Record<string, MessageKey> = {
  data: 'chartOrderData',
  category: 'chartOrderCategory',
  value: 'chartOrderValue',
  valueAsc: 'chartOrderValueAsc',
};

const SCREEN: DrawPaint = {
  color: (index) => `var(--_cc${index + 1})`,
  text: 'var(--_chart-fg)',
  axis: 'var(--_chart-axis)',
  grid: 'var(--_chart-grid)',
  bg: 'var(--_chart-bg)',
  font: '',
};

let instances = 0;

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The browser reads the URL after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function fileName(input: string, extension: string): string {
  let name = input
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120);
  if (!name) name = 'chart';
  return name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`;
}

/** Cells of the table of a chart that are in the document at once: more rows are more pages. */
const MAX_CHART_TABLE_CELLS = 400;
const MAX_TABLE_PAGE_ROWS = 100;
const MIN_TABLE_PAGE_ROWS = 10;

/** What of a chart decides its numbers: a change of anything else only draws again. */
function dataKey(spec: ChartSpec): string {
  return JSON.stringify([
    spec.source,
    spec.rows,
    spec.category,
    spec.series,
    spec.aggregate,
    spec.order,
    spec.maxCategories,
    // A time axis orders and cuts the categories by time, where the type has one.
    spec.axis === 'time' &&
      (spec.type === 'line' || spec.type === 'area' || spec.type === 'column'),
    spec.type === 'scatter',
    // A pie draws one series: which series are drawn, and so the title, depend on it.
    spec.type === 'pie' || spec.type === 'donut',
    spec.hiddenSeries,
    spec.live,
    // A chart that filters the grid is computed from other rows than one that does not.
    spec.filterByCategory,
  ]);
}

interface Panel {
  readonly el: HTMLElement;
  spec: ChartSpec;
  model: ChartModel | null;
  apply(spec: ChartSpec): void;
  /** The grid's rows or values changed; `columnsOnly` when only the columns on display did. */
  stale(columnsOnly: boolean): void;
  /** The messages or the locale changed: every text is written again. */
  retext(): void;
  settled(): Promise<void> | null;
  export(options: unknown): Promise<Blob | null>;
  focus(): boolean;
  /** Put the panel where its chart belongs for the room there is now. */
  place(): void;
  /** Observe and listen (the grid is in a document) / stop, so that nothing outside holds it. */
  attach(): void;
  release(): void;
  destroy(): void;
  /** The dialog a detached chart is shown in, while it is. */
  dialog: HTMLElement | null;
}

let numbersFor: string | undefined;
let numbersMade: Record<'compact' | 'whole' | 'rounded' | 'small' | 'share', Intl.NumberFormat>;
/** The number formats of the grid's locale, made once for it. */
function numbers(locale: string | undefined): typeof numbersMade {
  if (numbersMade && numbersFor === locale) return numbersMade;
  const make = (options: Intl.NumberFormatOptions) => {
    try {
      return new Intl.NumberFormat(locale, options);
    } catch {
      return new Intl.NumberFormat(undefined, options);
    }
  };
  numbersFor = locale;
  numbersMade = {
    compact: make({ notation: 'compact', maximumFractionDigits: 2 }),
    whole: make({ maximumFractionDigits: 0 }),
    // A column without a format shows its cells as they are stored. An aggregate is not a
    // stored value (an average, a sum with the noise of binary fractions): it is rounded as
    // the status bar rounds its aggregates, to four places, or four digits below one.
    rounded: make({ maximumFractionDigits: 4, useGrouping: false }),
    small: make({ maximumSignificantDigits: 4, useGrouping: false }),
    share: make({ style: 'percent', maximumFractionDigits: 1 }),
  };
  return numbersMade;
}

// One chart is drawn per task, whichever grid of the page it belongs to: charts whose numbers
// arrive together, or whose room changes together, take turns, so that what one task builds is
// what one chart holds.
const turns: Array<() => void> = [];
let turnTaken = false;
const nextTurn = (): void => {
  turnTaken = false;
  const job = turns.shift();
  if (job) takeTurn(job);
};
function takeTurn(job: () => void): void {
  turnTaken = true;
  setTimeout(nextTurn, 0);
  job();
}

/**
 * Stop something after a while, unless it is gone by then. The timer holds it weakly, and this
 * function is its own scope on purpose: a callback made where the thing is made would share
 * that scope's variables, the grid among them, and keep them until it runs.
 */
function stopLater(thing: { stop(): void }, after: number): void {
  if (typeof WeakRef !== 'function') return;
  const held = new WeakRef(thing);
  setTimeout(() => held.deref()?.stop(), after);
}

export function createChartViews(host: GridHost, api: ChartsApi): ChartViews {
  const root = host.element.shadowRoot as ShadowRoot;
  adoptChartStyles(root);
  const chrome = chromeOf(host);
  const prefix = `ae-grid-chart-${++instances}`;
  const panels = new Map<string, Panel>();
  const docks: Record<'below' | 'side', HTMLElement | null> = { below: null, side: null };
  const forcedQuery =
    typeof matchMedia === 'function' ? matchMedia('(forced-colors: active)') : null;
  let seen: unknown[] = [];
  let textKey = '';
  let textVersion = -1;

  const msg: GridHost['msg'] = (key, params, plural) => host.msg(key, params, plural);

  /** Whether an element is among the grid's rows: a cell, not a control of the grid or the page. */
  const viewportHolds = (element: HTMLElement): boolean => host.body.contains(element);

  /**
   * Focus to the floating chart after `from` in the order of the list (before it for -1), or to
   * the first (the last) without `from`. False when there is none in that direction.
   */
  function floatFrom(from: Panel | null, step: 1 | -1): boolean {
    const floating = [...panels.values()].filter((panel) => panel.dialog !== null);
    const at = from ? floating.indexOf(from) : step > 0 ? -1 : floating.length;
    const next = floating[at + step];
    return next ? next.focus() : false;
  }
  const rtl = () => getComputedStyle(host.element).direction === 'rtl';

  let narrow = false;
  /** The dock a placement means for the room there is. */
  const dockOf = (placement: 'below' | 'side'): 'below' | 'side' =>
    placement === 'side' && narrow ? 'below' : placement;

  /** Whether the room beside the rows changed sides of the limit; the panels then move. */
  function checkRoom(): void {
    const side = chrome.side.hidden ? 0 : chrome.side.offsetWidth;
    const next = host.element.clientWidth - side < BESIDE_ROOM;
    if (next === narrow) return;
    narrow = next;
    for (const panel of panels.values()) panel.place();
    layout();
  }
  let roomFrame = 0;
  // Not in the observer's own turn: moving a dock resizes what is observed.
  const room =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (roomFrame) return;
          roomFrame = requestAnimationFrame(() => {
            roomFrame = 0;
            checkRoom();
          });
        })
      : null;
  /**
   * What reaches a grid from outside it (the listener on the media query, which the window
   * keeps, and the observers) exists only while the grid is in a document: a grid that was
   * removed is then held by nothing here, and one that is put back gets them again.
   */
  let attached = false;
  function attach(): void {
    if (attached || !host.element.isConnected) return;
    attached = true;
    room?.observe(host.element);
    room?.observe(chrome.side);
    for (const panel of panels.values()) panel.attach();
  }
  function release(): void {
    if (!attached) return;
    attached = false;
    room?.disconnect();
    if (roomFrame) cancelAnimationFrame(roomFrame);
    roomFrame = 0;
    for (const panel of panels.values()) panel.release();
  }

  function dock(placement: 'below' | 'side'): HTMLElement {
    let el = docks[placement];
    if (!el) {
      el = h('div', 'chart-dock', { part: 'chart-dock', 'data-placement': placement });
      // The charts below are the last thing in the grid, in the order of the page as well.
      chrome
        .cell(`charts-${placement}`, placement === 'side', placement === 'below')
        .appendChild(el);
      docks[placement] = el;
    }
    return el;
  }

  /** Show the cells that hold a chart and give them their room; hide the others. */
  function layout(): void {
    const used = { below: false, side: false, dialog: false };
    for (const panel of panels.values()) {
      const placement = panel.spec.placement;
      used[placement === 'dialog' ? 'dialog' : dockOf(placement)] = true;
    }
    if (used.below) dock('below');
    if (used.side) dock('side');
    if (used.dialog) chrome.cell('charts-float');
    chrome.show('charts-below', used.below);
    chrome.show('charts-side', used.side);
    chrome.show('charts-float', used.dialog);
    chrome.setVar('--_chart-below', used.below ? BELOW : null);
    chrome.setVar('--_chart-side', used.side ? SIDE : null);
  }

  function createPanel(first: ChartSpec, number: number): Panel {
    const uid = `${prefix}-${number}`;
    let spec = first;
    let model: ChartModel | null = null;
    let drawn: Drawn | null = null;
    let destroyed = false;
    let timer: ReturnType<typeof setTimeout> | 0 = 0;
    let running = false;
    let again = false;
    let wait: { promise: Promise<void>; resolve(): void } | null = null;
    /** A drawing that waits for its turn. */
    let queued = false;
    let frame = 0;
    let active: [number, number] | null = null;
    let settingsOpen = false;
    let lastNote = '';
    let lastDock: 'below' | 'side' = first.placement === 'side' ? 'side' : 'below';
    let width = 0;
    let height = 0;

    const el = h('div', 'chart', { part: 'chart', role: 'group', 'data-chart-id': spec.id });
    const titleEl = h('div', 'chart-title', {
      part: 'chart-title',
      id: `${uid}-title`,
      role: 'heading',
      'aria-level': '3',
    });
    el.setAttribute('aria-labelledby', titleEl.id);
    const header = h('div', 'chart-header', { part: 'chart-header' });
    const tools = h('div', 'chart-tools', { part: 'chart-tools', role: 'group' });
    header.append(titleEl, tools);
    const settings = h('div', 'chart-settings', {
      part: 'chart-settings',
      role: 'group',
      id: `${uid}-settings`,
    });
    settings.hidden = true;
    const plot = h('div', 'chart-plot', {
      part: 'chart-plot',
      role: 'application',
      tabindex: '0',
      'aria-describedby': `${uid}-hint ${uid}-note`,
    });
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'chart-svg');
    svg.setAttribute('part', 'chart-svg');
    svg.setAttribute('focusable', 'false');
    /**
     * Where the marks of a series are one path, this element is the mark the pointer or the
     * keyboard is on: assistive technology is given one mark at a time, never thousands.
     */
    const standIn = document.createElementNS(NS, 'rect');
    standIn.setAttribute('class', 'chart-mark chart-mark-at');
    standIn.setAttribute('part', 'chart-mark');
    standIn.setAttribute('role', 'img');
    standIn.setAttribute('id', `${uid}-at`);
    standIn.setAttribute('fill', 'none');
    standIn.setAttribute('pointer-events', 'none');
    /** Never in the document: what a drawing would need beside it is worked out on it. */
    const scratch = document.createElementNS(NS, 'svg');
    const cursor = document.createElementNS(NS, 'rect');
    cursor.setAttribute('class', 'chart-cursor');
    cursor.setAttribute('aria-hidden', 'true');
    cursor.setAttribute('rx', '3');
    const tooltip = h('div', 'chart-tooltip', { part: 'chart-tooltip', role: 'tooltip' });
    tooltip.hidden = true;
    plot.append(svg, tooltip);
    const legend = h('div', 'chart-legend', { part: 'chart-legend', id: `${uid}-legend` });
    legend.hidden = true;
    /**
     * Under a legend that has more entries than room: it gives the legend the room of the plot,
     * and gives it back. Beside the legend, not in it: the legend holds its entries only.
     */
    const legendToggle = h('button', 'chart-legend-toggle', {
      type: 'button',
      part: 'chart-legend-toggle',
      'aria-controls': `${uid}-legend`,
      'aria-expanded': 'false',
    });
    legendToggle.hidden = true;
    /** The whole legend is shown in place of the plot. Of the panel, not of the chart's settings. */
    let legendOpen = false;
    /** The series whose legend entry is the legend's one tab stop. */
    let legendStop = '';
    const note = h('div', 'chart-note', { part: 'chart-note', id: `${uid}-note` });
    /** Cross-filtering: what the grid is filtered to through this chart, and the way back. */
    const filterBar = h('div', 'chart-filter', { part: 'chart-filter', role: 'group' });
    const filterText = h('span', 'chart-filter-text', { id: `${uid}-filter` });
    filterBar.hidden = true;
    const crossHint = h('span', 'chart-hint', { id: `${uid}-cross` });
    const hint = h('span', 'chart-hint', { id: `${uid}-hint` });
    /** What a floating panel is and how the keyboard leaves it: the description of its dialog. */
    const floatHint = h('span', 'chart-hint', { id: `${uid}-float` });
    const tableWrap = h('div', 'chart-table-wrap', {
      part: 'chart-table-wrap',
      role: 'region',
      tabindex: '0',
    });
    tableWrap.hidden = true;
    el.append(
      header,
      settings,
      plot,
      legend,
      legendToggle,
      filterBar,
      note,
      hint,
      crossHint,
      tableWrap,
    );

    // ---- controls: built once, relabelled when the messages change

    function select(
      values: readonly string[],
      keys: Record<string, MessageKey>,
      change: (value: string) => void,
    ): HTMLSelectElement {
      const control = h('select', 'chart-control', {});
      for (const value of values) {
        const option = h('option', '', { value });
        option.dataset.key = keys[value];
        control.appendChild(option);
      }
      control.addEventListener('change', () => change(control.value));
      return control;
    }
    function button(key: MessageKey, press: () => void): HTMLButtonElement {
      const control = h('button', 'chart-control', { type: 'button' });
      control.dataset.key = key;
      control.addEventListener('click', press);
      return control;
    }
    const update = (changes: AeGridChart) => api.update(spec.id, changes);

    const typeSelect = select(CHART_TYPES, TYPE_KEYS, (value) =>
      update({ type: value as AeGridChartType }),
    );
    const stackSelect = select(CHART_STACKS, STACK_KEYS, (value) =>
      update({ stack: value as ChartSpec['stack'] }),
    );
    const settingsButton = button('chartSettings', () => {
      settingsOpen = !settingsOpen;
      syncControls();
      if (settingsOpen) buildSettings();
      queueDraw();
    });
    settingsButton.setAttribute('aria-controls', settings.id);
    const tableButton = button('chartTable', () => update({ table: !spec.table }));
    const svgButton = button('chartDownloadSvg', () => void save('svg'));
    const pngButton = button('chartDownloadPng', () => void save('png'));
    const placeSelect = select(CHART_PLACEMENTS, PLACE_KEYS, (value) => {
      update({ placement: value as ChartSpec['placement'] });
      // The panel moved in the document and took the control with it.
      placeSelect.focus({ preventScroll: true });
    });
    const removeButton = button('chartRemove', () => api.remove(spec.id));
    const clearButton = h('button', 'chart-control', {
      type: 'button',
      part: 'chart-filter-clear',
    });
    clearButton.addEventListener('click', () => clearFilter());
    filterBar.append(filterText, clearButton);
    tools.append(
      typeSelect,
      stackSelect,
      settingsButton,
      tableButton,
      svgButton,
      pngButton,
      placeSelect,
      removeButton,
    );

    async function save(format: 'svg' | 'png'): Promise<void> {
      const name = (model && model.title) || msg('chartFileName');
      const blob = await exportChart({ format, downloadFileName: name });
      announce(
        msg(blob ? 'chartDownloaded' : 'chartDownloadFailed', { name: fileName(name, format) }),
      );
    }

    function retext(): void {
      tools.setAttribute('aria-label', msg('chartTools'));
      hint.textContent = msg('chartHint');
      crossHint.textContent = msg('chartFilterHint');
      clearButton.textContent = msg('chartFilterClear');
      floatHint.textContent = msg('chartFloatHint');
      plot.setAttribute('aria-roledescription', msg('chartRole'));
      typeSelect.setAttribute('aria-label', msg('chartType'));
      stackSelect.setAttribute('aria-label', msg('chartStack'));
      placeSelect.setAttribute('aria-label', msg('chartPlacement'));
      for (const option of tools.querySelectorAll('option')) {
        option.textContent = msg(option.dataset.key as MessageKey);
      }
      for (const control of tools.querySelectorAll('button')) {
        control.textContent = msg(control.dataset.key as MessageKey);
      }
      if (settingsOpen) buildSettings();
      if (model) schedule();
      else plot.setAttribute('aria-label', spec.title || msg('chartRole'));
    }

    /** Bring the controls in line with the chart; never rebuilt, so focus stays where it is. */
    function syncControls(): void {
      typeSelect.value = spec.type;
      stackSelect.value = spec.stack;
      stackSelect.hidden = !(spec.type === 'column' || spec.type === 'bar' || spec.type === 'area');
      placeSelect.value = spec.placement;
      tableButton.setAttribute('aria-pressed', String(spec.table));
      settingsButton.setAttribute('aria-expanded', String(settingsOpen));
      settings.hidden = !settingsOpen;
    }

    // ---- settings: the chart's data and looks as a form

    function field(labelKey: MessageKey, control: HTMLElement, check = false): HTMLLabelElement {
      const label = h('label', check ? 'chart-check' : '', {});
      const caption = h('span', '', {}, msg(labelKey));
      if (check) label.append(control, caption);
      else label.append(caption, control);
      return label;
    }

    function buildSettings(): void {
      const focused = root.activeElement;
      const focusKey =
        focused instanceof HTMLElement && settings.contains(focused)
          ? focused.dataset.k
          : undefined;
      settings.textContent = '';
      settings.setAttribute('aria-label', msg('chartSettings'));
      const title = h('input', '', { type: 'text', maxlength: String(MAX_CHART_TITLE) });
      title.dataset.k = 'title';
      title.value = spec.title;
      title.addEventListener('change', () => update({ title: title.value }));
      settings.appendChild(field('chartSettingTitle', title));
      if (spec.source === 'range') {
        const cols = host.dataColumns();
        const category = h('select', '', {});
        category.dataset.k = 'category';
        category.appendChild(h('option', '', { value: '' }, msg('chartCategoryNone')));
        for (const col of cols.slice(0, 500)) {
          category.appendChild(h('option', '', { value: col.id }, col.header || col.id));
        }
        category.value = spec.category;
        category.addEventListener('change', () => update({ category: category.value }));
        settings.appendChild(field('chartSettingCategory', category));
        const aggregate = h('select', '', {});
        aggregate.dataset.k = 'aggregate';
        for (const value of CHART_AGGREGATES) {
          aggregate.appendChild(h('option', '', { value }, msg(AGG_KEYS[value])));
        }
        aggregate.value = spec.aggregate;
        aggregate.addEventListener('change', () =>
          update({ aggregate: aggregate.value as ChartSpec['aggregate'] }),
        );
        settings.appendChild(field('chartSettingAggregate', aggregate));
        const order = h('select', '', {});
        order.dataset.k = 'order';
        for (const value of CHART_ORDERS) {
          order.appendChild(h('option', '', { value }, msg(ORDER_KEYS[value])));
        }
        order.value = spec.order;
        order.addEventListener('change', () =>
          update({ order: order.value as ChartSpec['order'] }),
        );
        settings.appendChild(field('chartSettingOrder', order));
        const most = h('input', '', {
          type: 'number',
          min: '1',
          max: String(MAX_CHART_CATEGORIES),
          step: '1',
        });
        most.dataset.k = 'max';
        most.value = String(spec.maxCategories);
        most.addEventListener('change', () => {
          const value = Number(most.value);
          if (Number.isFinite(value) && value >= 1) update({ maxCategories: value });
          else most.value = String(spec.maxCategories);
        });
        settings.appendChild(field('chartSettingMax', most));
        const series = h('fieldset', '', {});
        series.appendChild(h('legend', '', {}, msg('chartSettingSeries')));
        const numbers = cols.filter((col) => col.type === 'number').slice(0, 200);
        for (const col of numbers) {
          const box = h('input', '', { type: 'checkbox' });
          box.dataset.k = `series:${col.id}`;
          box.checked = spec.series.includes(col.id);
          box.addEventListener('change', () => {
            const next = box.checked
              ? [...spec.series, col.id].slice(0, MAX_CHART_SERIES)
              : spec.series.filter((id) => id !== col.id);
            update({ series: next });
          });
          const label = h('label', 'chart-check', {});
          label.append(box, h('span', '', {}, col.header || col.id));
          series.appendChild(label);
        }
        settings.appendChild(series);
      }
      const toggles: Array<[MessageKey, keyof ChartSpec]> = [
        ['chartSettingLegend', 'legend'],
        ['chartSettingLabels', 'labels'],
        ['chartSettingPatterns', 'patterns'],
        ['chartSettingLive', 'live'],
        ['chartSettingFilter', 'filterByCategory'],
      ];
      for (const [key, name] of toggles) {
        const box = h('input', '', { type: 'checkbox' });
        box.dataset.k = name;
        box.checked = spec[name] === true;
        box.addEventListener('change', () => update({ [name]: box.checked }));
        settings.appendChild(field(key, box, true));
      }
      // Dates where they are in time, for the types that have such an axis.
      const time = h('input', '', { type: 'checkbox' });
      time.dataset.k = 'axis';
      time.checked = spec.axis === 'time';
      time.addEventListener('change', () => update({ axis: time.checked ? 'time' : 'category' }));
      settings.appendChild(field('chartSettingTime', time, true));
      if (focusKey) {
        for (const control of settings.querySelectorAll<HTMLElement>('[data-k]')) {
          if (control.dataset.k === focusKey) control.focus({ preventScroll: true });
        }
      }
    }

    // ---- numbers as text

    function formats(current: ChartModel): Pick<
      DrawOptions,
      'tick' | 'value' | 'x' | 'xTick' | 'percent'
    > & {
      count(value: number): string;
    } {
      const { compact, whole, rounded, small, share } = numbers(host.locale);
      // A column's own format, when it has one, and whole numbers as its cells show them.
      // Everything else is rounded (see `numbers`).
      const plain = (col: Col | null, value: number): string => {
        if (col && (col.format || Number.isInteger(value) || !Number.isFinite(value))) {
          return host.format(value, col);
        }
        if (Number.isInteger(value)) return whole.format(value);
        return Math.abs(value) < 1 ? small.format(value) : rounded.format(value);
      };
      const counted = current.spec.source === 'range' && current.spec.aggregate === 'count';
      const xCol = current.categoryCol;
      const dated = !!xCol && xCol.type === 'date';
      return {
        tick: (value) => compact.format(value),
        value: (series: ChartSeries, value: number) =>
          counted ? whole.format(value) : plain(series.col, value),
        x: (value) => (dated ? host.format(value, xCol) : plain(xCol, value)),
        xTick: (value) => (dated ? host.format(value, xCol) : compact.format(value)),
        percent: (value) => share.format(value),
        count: (value: number) => whole.format(value),
      };
    }

    function drawOptions(current: ChartModel): DrawOptions {
      const forced = !!forcedQuery && forcedQuery.matches;
      forcedThen = forced;
      return {
        width,
        height,
        rtl: rtl(),
        uid,
        paint: SCREEN,
        texture: forced ? 'forced' : current.spec.patterns ? 'all' : 'auto',
        msg,
        embed: false,
        ...formats(current),
        ...timing(current),
      };
    }

    /** The clock a time axis is ticked by: the zone the category column shows its dates in. */
    function timing(current: ChartModel): Pick<DrawOptions, 'clock' | 'locale'> {
      const format = current.categoryCol ? current.categoryCol.format : null;
      const zone = format && format.kind === 'date' ? format.timeZone : undefined;
      return { clock: clockOf(zone), locale: host.locale };
    }

    // ---- drawing

    /** A drawing that is due whatever the room is (the colours changed). */
    let frameAlways = false;

    /**
     * Draw at the next frame: for the room the plot has then, unless `always`. A request made
     * for a room that the chart was meanwhile drawn for is no drawing.
     */
    function queueDraw(always = false): void {
      if (always) frameAlways = true;
      if (frame || destroyed) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const must = frameAlways;
        frameAlways = false;
        if (!must) {
          const box = plot.getBoundingClientRect();
          if (Math.abs(box.width - width) < 1 && Math.abs(box.height - height) < 1) return;
        }
        draw(false);
      });
    }

    /**
     * Draw the chart as its model and description are now, and say so: one
     * `ae-grid-chart-render` per drawing, whatever made the drawing new (numbers, the
     * description, the room, the colours). A chart waits for its turn where another was drawn in
     * this task, and what asks for a drawing while one waits is drawn with it. `later` is for an
     * update that is being applied: the drawing is made once the call that changes the chart has
     * returned, so the changes of one turn are one drawing, reported after their
     * `ae-grid-chart-change`.
     */
    function draw(later: boolean): void {
      if (destroyed || !model || queued) return;
      if (!later && !turnTaken) {
        takeTurn(drawNow);
        return;
      }
      queued = true;
      hold();
      const job = (): void => {
        queued = false;
        // Whatever a drawing runs into, `settled()` does not wait for it for ever.
        try {
          drawNow();
        } finally {
          settle();
        }
      };
      if (later) queueMicrotask(() => (turnTaken ? turns.push(job) : takeTurn(job)));
      else turns.push(job);
    }

    function drawNow(): void {
      if (destroyed || !model) return;
      const current = model;
      paint(current);
      // The legend and the notes are laid out after the drawing and take their room from the
      // plot: the drawing is made once more for the room that is left, before anyone is told
      // about it.
      const box = plot.getBoundingClientRect();
      if (
        box.width > 0 &&
        box.height > 0 &&
        (Math.abs(box.width - width) >= 1 || Math.abs(box.height - height) >= 1)
      ) {
        paint(current);
      }
      host.emit('ae-grid-chart-render', {
        chartId: current.spec.id,
        type: current.spec.type,
        categories: current.categories.length,
        series: current.series.filter((series) => !series.hidden).length,
        marks: drawn ? drawn.count : 0,
        rowCount: current.rowCount,
        totalCategories: current.total,
        truncated: current.truncated,
      } satisfies AeGridChartRenderEventDetail);
    }

    function paint(current: ChartModel): void {
      titleEl.textContent = current.title;
      standIn.remove();
      // What takes room beside the drawing is laid out first: the table, the legend and the
      // notes. The drawing is then made once, for the room that is left.
      drawTable(current);
      drawn = drawChart(scratch, current, { ...drawOptions(current), sketch: true });
      scratch.textContent = '';
      const scrolled = drawLegend(current, drawn);
      showFilter(current);
      const notes = [...current.notes, ...drawn.notes].join(' ');
      note.textContent = notes;
      note.hidden = notes === '';
      if (notes !== lastNote) {
        lastNote = notes;
        if (notes !== '') announce(notes);
      }
      // Measured for the height the panel is given, not for what an earlier drawing added to it.
      if (el.style.minHeight !== '') el.style.minHeight = '';
      legendRoom(scrolled);
      panelFloor();
      const box = plot.getBoundingClientRect();
      // While the legend has the room of the plot, the drawing keeps the size it had: a file
      // made meanwhile is the drawing that was on display.
      if (!legendOpen || width <= 0 || height <= 0) {
        width = box.width > 0 ? box.width : 480;
        height = box.height > 0 ? box.height : 260;
      }
      drawn = drawChart(svg, current, drawOptions(current));
      svg.appendChild(cursor);
      const shown = current.series.filter((series) => !series.hidden).length;
      plot.setAttribute(
        'aria-label',
        msg('chartPlotLabel', {
          title: current.title,
          type: msg(TYPE_KEYS[current.spec.type]),
          categories: current.categories.length,
          series: shown,
        }),
      );
      // The entries of the legend are filled like the marks that are drawn now.
      const entries = drawn.legend;
      const items = legend.hidden ? [] : [...legend.children];
      for (let at = 0; at < items.length && at < entries.length; at++) {
        items[at].firstElementChild?.replaceWith(swatch(entries[at]));
      }
      // The point the keyboard was on stays the point, when it still exists.
      if (active && !markAt(active[0], active[1])) active = null;
      showActive(false);
    }

    function swatch(entry: LegendEntry): SVGSVGElement {
      const icon = document.createElementNS(NS, 'svg');
      icon.setAttribute('width', '12');
      icon.setAttribute('height', '12');
      icon.setAttribute('viewBox', '0 0 12 12');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      const source = (drawn as Drawn).marks;
      // The swatch is filled like a mark of the series, pattern included.
      let like: SVGElement | null = null;
      const row = entry.key
        ? (model as ChartModel).series
            .filter((series) => !series.hidden)
            .findIndex((series) => series.id === entry.key)
        : 0;
      const marks = source[row] ?? [];
      if (entry.key) like = marks.find((mark) => mark !== undefined)?.el ?? null;
      else like = marks[entry.slot]?.el ?? null;
      // A series whose marks are one path: the path has its fill, a marker is drawn anew.
      let whole = false;
      if (!like && entry.key) {
        for (const path of svg.querySelectorAll<SVGElement>('.chart-series')) {
          if (path.getAttribute('data-series') === entry.key) like = path;
        }
        whole = like !== null;
      }
      const shape =
        entry.shape >= 0 && like
          ? whole
            ? document.createElementNS(NS, 'path')
            : (like.cloneNode(false) as SVGElement)
          : document.createElementNS(NS, 'rect');
      if (entry.shape >= 0 && like) {
        if (whole) {
          shape.setAttribute('d', shapePath(entry.slot, 3.6));
          const fill = like.getAttribute('fill');
          if (fill) shape.setAttribute('fill', fill);
          else shape.style.setProperty('fill', like.style.getPropertyValue('fill'));
        }
        shape.setAttribute('transform', 'translate(6 6)');
      } else {
        shape.setAttribute('x', '1');
        shape.setAttribute('y', '1');
        shape.setAttribute('width', '10');
        shape.setAttribute('height', '10');
        if (like) {
          const fill = like.getAttribute('fill');
          if (fill) shape.setAttribute('fill', fill);
          else shape.style.setProperty('fill', like.style.getPropertyValue('fill'));
          shape.style.setProperty('stroke', 'var(--_chart-fg)');
          shape.setAttribute('stroke-width', '0.5');
        } else {
          shape.style.setProperty('fill', `var(--_cc${(entry.slot % CHART_COLORS) + 1})`);
        }
      }
      for (const name of [
        'id',
        'class',
        'part',
        'role',
        'aria-label',
        'data-series',
        'data-category',
        'data-value',
        'data-x',
      ]) {
        shape.removeAttribute(name);
      }
      icon.appendChild(shape);
      return icon;
    }

    /** Build the entries. Returns how far the reader had scrolled the list that was replaced. */
    function drawLegend(current: ChartModel, result: Drawn): number {
      const focused = root.activeElement;
      const focusKey =
        focused instanceof HTMLElement && legend.contains(focused)
          ? focused.dataset.key
          : undefined;
      // Read only where there is something to scroll: the read lays the document out.
      const scrolled = legend.hidden || legend.childElementCount === 0 ? 0 : legend.scrollTop;
      legend.textContent = '';
      const entries = result.legend;
      legend.hidden = !current.spec.legend || entries.length < 2;
      if (legend.hidden) return 0;
      // Entries that switch a series are a toolbar with one tab stop; the slices of a pie are a
      // list, named after what the slices are.
      const switches = entries.some((entry) => entry.key !== '');
      legend.setAttribute('role', switches ? 'toolbar' : 'list');
      legend.setAttribute(
        'aria-label',
        switches ? msg('chartLegend') : current.categoryLabel || msg('chartCategoryColumn'),
      );
      if (!entries.some((entry) => entry.key !== '' && entry.key === legendStop)) {
        legendStop = entries.find((entry) => entry.key !== '')?.key ?? '';
      }
      for (const entry of entries) {
        const item = entry.key
          ? h('button', 'chart-legend-item', {
              type: 'button',
              part: 'chart-legend-item',
              'aria-pressed': String(!entry.hidden),
              tabindex: entry.key === legendStop ? '0' : '-1',
            })
          : h('span', 'chart-legend-item', { part: 'chart-legend-item', role: 'listitem' });
        item.dataset.key = entry.key;
        item.append(swatch(entry), h('span', '', {}, entry.label));
        if (entry.key) {
          item.addEventListener('click', () => {
            const hiddenNow = spec.hiddenSeries.includes(entry.key);
            update({
              hiddenSeries: hiddenNow
                ? spec.hiddenSeries.filter((id) => id !== entry.key)
                : [...spec.hiddenSeries, entry.key],
            });
            announce(
              msg(hiddenNow ? 'chartSeriesShown' : 'chartSeriesHidden', { series: entry.label }),
            );
          });
        }
        legend.appendChild(item);
        if (focusKey !== undefined && focusKey !== '' && focusKey === entry.key) {
          item.focus({ preventScroll: true });
        }
      }
      return scrolled;
    }

    /**
     * Give the legend its room, once everything else beside the plot is laid out. Every entry is
     * in sight where the plot can spare the room for it (`chart-legend-all`). Where it cannot,
     * the legend keeps to its bounds and scrolls, and a button under it shows all of it in the
     * room of the plot (`chart-legend-open`). Decided by measuring, with every drawing: a panel
     * of another size is drawn again, and the entries may have changed.
     */
    function legendRoom(scrolled: number): void {
      // The plot is laid out for the measuring; the button stays where it is, with the focus.
      el.classList.remove('chart-legend-open');
      let all = false;
      let more = false;
      if (!legend.hidden) {
        legend.classList.add('chart-legend-all');
        // The room the plot and the legend share, with what the button takes while it is shown.
        const last = legendToggle.hidden ? legend : legendToggle;
        const room = last.getBoundingClientRect().bottom - plot.getBoundingClientRect().top;
        const left = room - legend.scrollHeight;
        const least = parseFloat(getComputedStyle(plot).minHeight) || 0;
        all = left >= least - 0.5 && left >= room * PLOT_SHARE - 0.5;
        if (!all) {
          legend.classList.remove('chart-legend-all');
          // What does not fit beside the smallest plot does not fit within the bounds either;
          // what only takes too large a share may (that is measured).
          more = left < least - 0.5 || legend.scrollHeight - legend.clientHeight > 1;
        }
      }
      if (!more) legendOpen = false;
      if (!more && root.activeElement === legendToggle) plot.focus({ preventScroll: true });
      // Written only where something changed: every write is a layout for the next read.
      if (legendToggle.hidden === more) legendToggle.hidden = !more;
      const expanded = String(legendOpen);
      if (legendToggle.getAttribute('aria-expanded') !== expanded) {
        legendToggle.setAttribute('aria-expanded', expanded);
      }
      if (more) {
        const text = legendOpen
          ? msg('chartLegendLess')
          : msg('chartLegendAll', { count: legend.childElementCount });
        if (legendToggle.textContent !== text) legendToggle.textContent = text;
        if (legendOpen) el.classList.add('chart-legend-open');
      }
      // Built again, the list is where the reader had scrolled it.
      if (scrolled > 0) legend.scrollTop = scrolled;
      legendFlow();
    }

    /**
     * A panel too short for what stands around its plot (the tools in three rows, a row of the
     * legend, the notes) is made as high as they are, and its dock scrolls to the rest: nothing
     * is cut off at the lower edge of a panel, out of reach of the pointer.
     */
    function panelFloor(): void {
      const over = el.scrollHeight - el.clientHeight;
      if (over > 1) el.style.minHeight = `${Math.ceil(el.offsetHeight + over)}px`;
    }

    /**
     * Focus into the chart: on its plot, or, while the legend has the room of the plot and the
     * plot is not on display, on the button that brings the plot back. Never on what is hidden.
     */
    function focusPlot(): boolean {
      const target = el.classList.contains('chart-legend-open') ? legendToggle : plot;
      target.focus({ preventScroll: true });
      return root.activeElement === target;
    }

    /** Show the whole legend in the room of the plot, or give the room back. */
    function openLegend(open: boolean, focus = false): void {
      if (legendOpen === open) return;
      legendOpen = open;
      draw(false);
      if (focus) legendToggle.focus();
    }
    legendToggle.addEventListener('click', () => openLegend(!legendOpen));
    /** Escape gives the room back to the plot, before it means anything else to the panel. */
    function legendEscape(event: KeyboardEvent): void {
      if (!legendOpen || event.key !== 'Escape') return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      openLegend(false, true);
    }
    legendToggle.addEventListener('keydown', legendEscape);
    legend.addEventListener('keydown', legendEscape);

    /**
     * A legend with more entries than its room scrolls. Say that there is more below, and make
     * a list without controls of its own a stop for the keyboard, which scrolls it.
     */
    function legendFlow(): void {
      if (legend.hidden) return;
      const over = legend.scrollHeight - legend.clientHeight > 1;
      const more = over && legend.scrollTop + legend.clientHeight < legend.scrollHeight - 1;
      legend.toggleAttribute('data-more', more);
      if (over && !legend.querySelector('button')) legend.setAttribute('tabindex', '0');
      else legend.removeAttribute('tabindex');
    }
    legend.addEventListener('scroll', legendFlow, { passive: true });
    legend.addEventListener('focusin', (event) => {
      const item = event.target instanceof HTMLElement ? event.target : null;
      if (!item || item === legend || !item.dataset.key || item.dataset.key === legendStop) return;
      for (const other of legend.querySelectorAll('button')) other.tabIndex = -1;
      item.tabIndex = 0;
      legendStop = item.dataset.key;
    });
    legend.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const items = [...legend.querySelectorAll<HTMLElement>('button')];
      const at = items.indexOf(root.activeElement as HTMLElement);
      if (at < 0) return;
      const forward = rtl() ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl() ? 'ArrowRight' : 'ArrowLeft';
      let next = -1;
      if (event.key === forward || event.key === 'ArrowDown') next = (at + 1) % items.length;
      else if (event.key === backward || event.key === 'ArrowUp') {
        next = (at - 1 + items.length) % items.length;
      } else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      if (next < 0) return;
      event.preventDefault();
      event.stopPropagation();
      // Focus moves the tab stop (see `focusin`) and scrolls the entry into the legend's box.
      items[next].focus();
    });

    /** What the table on display was built from; it is built again only for other numbers. */
    let tableKey: unknown[] = [];
    /** The page of a table of more rows than are shown at once. */
    let tablePage = 0;

    /**
     * The values as a table. It holds a bounded number of cells: a table of more rows is read
     * a page at a time, with its whole size told to assistive technology.
     */
    function drawTable(current: ChartModel, turn = false): void {
      tableWrap.hidden = !current.spec.table;
      if (tableWrap.hidden) {
        if (tableKey.length > 0) {
          tableWrap.textContent = '';
          tableKey = [];
          tablePage = 0;
        }
        return;
      }
      const shown = current.series.filter((series) => !series.hidden);
      const key: unknown[] = [current.categories, current.title, current.categoryLabel, ...shown];
      const same = key.length === tableKey.length && key.every((part, at) => part === tableKey[at]);
      if (same && !turn) return;
      tableKey = key;
      const count = current.categories.length;
      const perPage = Math.max(
        MIN_TABLE_PAGE_ROWS,
        Math.min(MAX_TABLE_PAGE_ROWS, Math.floor(MAX_CHART_TABLE_CELLS / (shown.length + 1))),
      );
      const pages = Math.max(1, Math.ceil(count / perPage));
      // Other numbers start at their first rows; the same numbers stay on their page.
      tablePage = same ? Math.max(0, Math.min(tablePage, pages - 1)) : 0;
      const from = tablePage * perPage;
      const to = Math.min(count, from + perPage);
      const focused = root.activeElement;
      const held =
        focused instanceof HTMLElement && tableWrap.contains(focused) ? focused.dataset.turn : '';
      tableWrap.textContent = '';
      tableWrap.setAttribute('aria-label', msg('chartTableLabel', { title: current.title }));
      const format = formats(current);
      const table = h('table', 'chart-table', { part: 'chart-table' });
      table.appendChild(h('caption', '', {}, current.title));
      const head = h('tr', '', {});
      head.appendChild(
        h('th', '', { scope: 'col' }, current.categoryLabel || msg('chartCategoryColumn')),
      );
      for (const series of shown) head.appendChild(h('th', '', { scope: 'col' }, series.label));
      const thead = h('thead', '', {});
      thead.appendChild(head);
      const body = h('tbody', '', {});
      if (pages > 1) {
        // The rows that are not here are still rows of this table.
        table.setAttribute('aria-rowcount', String(count + 1));
        head.setAttribute('aria-rowindex', '1');
      }
      for (let c = from; c < to; c++) {
        const row = h('tr', '', {});
        if (pages > 1) row.setAttribute('aria-rowindex', String(c + 2));
        // Cross-filtering: a category the grid is filtered to says so, here in words.
        const chosen = current.selected ? current.selected[c] === true : null;
        if (chosen !== null) row.dataset.selected = String(chosen);
        row.appendChild(
          h(
            'th',
            '',
            { scope: 'row' },
            chosen
              ? msg('chartMarkFiltered', { name: current.categories[c] })
              : current.categories[c],
          ),
        );
        for (const series of shown) {
          const value = series.values[c];
          const cell = h('td', '', {}, value === value ? format.value(series, value) : '');
          if (value === value) cell.dataset.value = String(value);
          row.appendChild(cell);
        }
        body.appendChild(row);
      }
      table.append(thead, body);
      tableWrap.appendChild(table);
      if (pages === 1) return;
      const bar = h('div', 'chart-table-pages', { part: 'chart-table-pages', role: 'group' });
      bar.setAttribute('aria-label', msg('chartTablePages'));
      const go = (name: 'previous' | 'next', label: string, target: number): HTMLElement => {
        const button = h('button', '', { type: 'button', part: 'chart-table-page' }, label);
        button.dataset.turn = name;
        // Not `disabled`: the keyboard stays on the button at the first and the last page.
        const off = target < 0 || target >= pages;
        if (off) button.setAttribute('aria-disabled', 'true');
        button.addEventListener('click', () => {
          if (off || !model) return;
          tablePage = target;
          drawTable(model, true);
          tableWrap.scrollTop = 0;
        });
        return button;
      };
      const text = msg('chartTableRows', {
        from: format.count(from + 1),
        to: format.count(to),
        total: format.count(count),
      });
      const status = h('span', 'chart-table-range', {}, text);
      const previous = go('previous', msg('chartTablePrevious'), tablePage - 1);
      const next = go('next', msg('chartTableNext'), tablePage + 1);
      bar.append(previous, status, next);
      tableWrap.appendChild(bar);
      if (turn) {
        announce(text);
        (held === 'previous' ? previous : next).focus({ preventScroll: true });
      }
    }

    // ---- the point under the pointer or the keyboard

    const markAt = (row: number, column: number): DrawnMark | undefined =>
      drawn ? (drawn.marks[row] ?? [])[column] : undefined;

    function showTip(mark: DrawnMark | undefined): void {
      if (!mark) {
        tooltip.hidden = true;
        return;
      }
      tooltip.textContent = mark.tip().join('\n');
      tooltip.hidden = false;
      const w = tooltip.offsetWidth;
      const t = tooltip.offsetHeight;
      let left = mark.x + 10;
      if (left + w > width - 2) left = mark.x - 10 - w;
      let top = mark.y - t - 8;
      if (top < 2) top = mark.y + 12;
      tooltip.style.left = `${Math.max(2, Math.min(left, width - w - 2))}px`;
      tooltip.style.top = `${Math.max(2, Math.min(top, height - t - 2))}px`;
    }

    function showActive(tip: boolean): void {
      const mark = active ? markAt(active[0], active[1]) : undefined;
      if (!mark) {
        standIn.remove();
        cursor.setAttribute('visibility', 'hidden');
        plot.removeAttribute('aria-activedescendant');
        if (tip) showTip(undefined);
        return;
      }
      let el = mark.el as SVGGraphicsElement | null;
      if (!el) {
        // One of many values in one path: the stand-in becomes this mark.
        const [x, y, w, t] = mark.box;
        standIn.setAttribute('x', String(x));
        standIn.setAttribute('y', String(y));
        standIn.setAttribute('width', String(Math.max(1, w)));
        standIn.setAttribute('height', String(Math.max(1, t)));
        standIn.setAttribute('aria-label', mark.name());
        standIn.setAttribute('data-series', mark.series);
        standIn.setAttribute('data-category', String(mark.column));
        standIn.setAttribute('data-value', String(mark.value));
        if (mark.selected === null) standIn.removeAttribute('data-selected');
        else standIn.setAttribute('data-selected', String(mark.selected));
        if (mark.xValue === undefined) standIn.removeAttribute('data-x');
        else standIn.setAttribute('data-x', String(mark.xValue));
        if (standIn.parentNode !== svg) svg.insertBefore(standIn, cursor);
        el = standIn as unknown as SVGGraphicsElement;
      } else standIn.remove();
      const box = el.getBBox();
      const matrix = el.transform.baseVal.consolidate()?.matrix;
      cursor.setAttribute('x', String(box.x + (matrix ? matrix.e : 0) - 3));
      cursor.setAttribute('y', String(box.y + (matrix ? matrix.f : 0) - 3));
      cursor.setAttribute('width', String(box.width + 6));
      cursor.setAttribute('height', String(box.height + 6));
      cursor.setAttribute('visibility', 'visible');
      plot.setAttribute('aria-activedescendant', el.id);
      if (tip) showTip(mark);
    }

    /** The next mark from a position in a direction: along the categories, or across the series. */
    function step(from: [number, number], dRow: number, dColumn: number): [number, number] | null {
      const marks = drawn ? drawn.marks : [];
      let [row, column] = from;
      const widest = marks.reduce((most, entries) => Math.max(most, entries.length), 0);
      for (let guard = 0; guard < marks.length + widest + 2; guard++) {
        row += dRow;
        column += dColumn;
        if (row < 0 || row >= marks.length || column < 0 || column >= widest) return null;
        if (markAt(row, column)) return [row, column];
      }
      return null;
    }

    function edge(row: number, last: boolean): [number, number] | null {
      const entries = drawn ? (drawn.marks[row] ?? []) : [];
      if (last) {
        for (let c = entries.length - 1; c >= 0; c--) if (entries[c]) return [row, c];
      } else {
        for (let c = 0; c < entries.length; c++) if (entries[c]) return [row, c];
      }
      return null;
    }

    function firstMark(): [number, number] | null {
      const marks = drawn ? drawn.marks : [];
      for (let row = 0; row < marks.length; row++) {
        const at = edge(row, false);
        if (at) return at;
      }
      return null;
    }

    plot.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const forward = rtl() ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl() ? 'ArrowRight' : 'ArrowLeft';
      let next: [number, number] | null | undefined;
      if (event.key === 'Escape') {
        if (!active && tooltip.hidden) return;
        active = null;
        showActive(true);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        // Cross-filtering: the point the keyboard is on filters the grid to its category.
        const mark = active ? markAt(active[0], active[1]) : undefined;
        if (!mark || !model || !model.crossing || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        filterTo(mark);
        return;
      }
      if (!active) {
        if (
          !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
        ) {
          return;
        }
        next = firstMark();
      } else if (event.key === forward) next = step(active, 0, 1);
      else if (event.key === backward) next = step(active, 0, -1);
      else if (event.key === 'ArrowDown') next = step(active, 1, 0) ?? step(active, 0, 1);
      else if (event.key === 'ArrowUp') next = step(active, -1, 0) ?? step(active, 0, -1);
      else if (event.key === 'Home') next = edge(active[0], false);
      else if (event.key === 'End') next = edge(active[0], true);
      else return;
      event.preventDefault();
      if (next) active = next;
      showActive(true);
    });
    plot.addEventListener('focus', () => {
      if (active) showActive(true);
    });
    plot.addEventListener('blur', () => showTip(undefined));
    /** A point inside a mark that has no element of its own (with a margin for thin bars). */
    const within = (mark: DrawnMark, x: number, y: number): boolean =>
      x >= mark.box[0] - 2 &&
      x <= mark.box[0] + mark.box[2] + 2 &&
      y >= mark.box[1] - 2 &&
      y <= mark.box[1] + mark.box[3] + 2;
    /**
     * The mark a pointer is on: the one under it, else the nearest within 24 px. Where marks have
     * no elements of their own, "under it" is the rectangle of the mark with a margin for thin
     * bars, and of several such the one the pointer is in, or nearest to.
     */
    function markUnder(event: MouseEvent): DrawnMark | undefined {
      if (!drawn) return undefined;
      const box = plot.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      let best: DrawnMark | undefined;
      let inside: DrawnMark | undefined;
      let off = Infinity;
      const target = event.target instanceof Element ? event.target.closest('.chart-mark') : null;
      let nearest = 24 * 24;
      for (const entries of drawn.marks) {
        for (const mark of entries) {
          if (!mark) continue;
          if (target && mark.el === target) return mark;
          if (!target && !mark.el && within(mark, x, y)) {
            const dx = Math.max(mark.box[0] - x, 0, x - mark.box[0] - mark.box[2]);
            const dy = Math.max(mark.box[1] - y, 0, y - mark.box[1] - mark.box[3]);
            if (dx + dy < off) {
              off = dx + dy;
              inside = mark;
            }
          }
          const distance = (mark.x - x) * (mark.x - x) + (mark.y - y) * (mark.y - y);
          if (distance < nearest) {
            nearest = distance;
            best = mark;
          }
        }
      }
      return inside ?? best;
    }
    plot.addEventListener('pointermove', (event) => {
      if (!drawn) return;
      showTip(markUnder(event));
    });
    // Cross-filtering: a click on a value filters the grid to its category.
    plot.addEventListener('click', (event) => {
      if (!model || !model.crossing || event.button !== 0) return;
      const mark = markUnder(event);
      if (!mark) return;
      // The keyboard goes on from the value that was clicked.
      for (let row = 0; drawn && row < drawn.marks.length; row++) {
        const column = drawn.marks[row].indexOf(mark);
        if (column >= 0) active = [row, column];
      }
      filterTo(mark);
    });

    // ---- cross-filtering: the grid filtered to a category of this chart

    /** The column filter that keeps the rows of one category: by its stored value, as it is. */
    function filterOf(col: Col, key: unknown): AeGridFilter {
      const blank = key === undefined || key === null || key === '';
      switch (col.type) {
        case 'number':
          if (blank) return { kind: 'number', op: 'blank' };
          return {
            kind: 'number',
            op: 'equals',
            value: typeof key === 'bigint' ? key.toString() : (key as number | string),
          };
        case 'date': {
          // The moment, not the text: `2024-03-05` as text would mean the whole day, and a
          // category is one moment.
          const time = toEpoch(key);
          if (blank || time !== time) return { kind: 'date', op: 'blank' };
          return { kind: 'date', op: 'equals', value: time };
        }
        case 'boolean': {
          // As the grid reads booleans: true, 1 and 'true'; false, 0 and 'false'; else empty.
          const yes = key === true || key === 1 || key === 'true';
          const no = key === false || key === 0 || key === 'false';
          return { kind: 'set', values: [yes ? true : no ? false : null] };
        }
        default:
          if (blank) return { kind: 'text', op: 'blank' };
          return { kind: 'text', op: 'equals', value: String(key), caseSensitive: true };
      }
    }

    /** Filter the grid to the category of a mark, or take that filter away when it is there. */
    function filterTo(mark: DrawnMark): void {
      const current = model;
      const col = current ? current.categoryCol : null;
      if (!current || !current.crossing || !col) return;
      if (mark.category < 0 || mark.category >= current.categories.length) {
        announce(msg('chartFilterOther'));
        return;
      }
      const column = col.header || col.id;
      const filters = { ...(filtersOf(host) as AeGridFilters) };
      const wanted = filterOf(col, current.keys[mark.category]);
      // The one category the grid is filtered to, however that filter was written: it goes.
      // So does the filter this chart would write, where the chart has not yet been computed
      // with it (a second key press at once, a chart that does not follow the data).
      const picked = current.selected;
      const same =
        JSON.stringify(filters[col.id]) === JSON.stringify(wanted) ||
        (!!picked &&
          picked[mark.category] === true &&
          picked.filter((chosen) => chosen).length === 1 &&
          col.id in filters);
      if (same) delete filters[col.id];
      else filters[col.id] = wanted;
      say(
        same
          ? msg('chartFilterOff', { column })
          : msg('chartFilterOn', { column, category: current.categories[mark.category] }),
      );
      host.setFilters(filters, 'user');
    }

    /** The announcement that waits for the grid's filter event; `stop()` gives it up. */
    let saying: { stop(): void } | null = null;

    /**
     * Say what the chart did to the filters, with the rows that are left. The grid announces
     * the rows itself when the filter is applied, and the live region holds one text: both are
     * said together then.
     *
     * Nothing here outlives the grid. The listener is on the grid's own element, and the timer
     * that gives up waiting (a filter that changes nothing fires no event) holds the wait only
     * weakly: a grid that is removed in the meantime is released at once, not when the timer
     * runs.
     */
    function say(text: string): void {
      announce(text);
      saying?.stop();
      const element = host.element;
      const onFilter = (event: Event): void => {
        wait.stop();
        const detail = (event as CustomEvent<{ rowCount: number; totalRowCount: number }>).detail;
        const rows = msg('rowsShown', { count: detail.rowCount, total: detail.totalRowCount });
        queueMicrotask(() => announce(msg('chartFilterSaid', { change: text, rows })));
      };
      const wait = {
        stop(): void {
          element.removeEventListener('ae-grid-filter', onFilter);
          if (saying === wait) saying = null;
        },
      };
      saying = wait;
      element.addEventListener('ae-grid-filter', onFilter);
      stopLater(wait, SAY_WAIT_MS);
    }

    function clearFilter(): void {
      const col = model ? model.categoryCol : null;
      if (!col) return;
      const filters = { ...(filtersOf(host) as AeGridFilters) };
      if (!(col.id in filters)) return;
      delete filters[col.id];
      // The button goes with the filter: the keyboard goes on in the chart.
      if (root.activeElement === clearButton) focusPlot();
      say(msg('chartFilterOff', { column: col.header || col.id }));
      host.setFilters(filters, 'user');
    }

    /** The line that says what the grid is filtered to through this chart. */
    function showFilter(current: ChartModel): void {
      plot.classList.toggle('chart-crossing', current.crossing);
      plot.setAttribute(
        'aria-describedby',
        `${uid}-hint${current.crossing ? ` ${uid}-cross` : ''} ${uid}-note${current.selected ? ` ${uid}-filter` : ''}`,
      );
      const picked = current.selected;
      if (!picked || !current.categoryCol) {
        filterBar.hidden = true;
        return;
      }
      let count = 0;
      let first = -1;
      for (let c = 0; c < picked.length; c++) {
        if (!picked[c]) continue;
        if (first < 0) first = c;
        count++;
      }
      filterText.textContent =
        count === 0
          ? msg('chartFilteredNone', {
              column: current.categoryCol.header || current.categoryCol.id,
            })
          : msg(
              'chartFiltered',
              {
                count: numbers(host.locale).whole.format(count),
                category: current.categories[first],
              },
              count,
            );
      filterBar.setAttribute('aria-labelledby', filterText.id);
      filterBar.hidden = false;
    }
    plot.addEventListener('pointerleave', () => {
      if (active && root.activeElement === plot) showActive(true);
      else showTip(undefined);
    });

    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const box = plot.getBoundingClientRect();
            if (Math.abs(box.width - width) >= 1 || Math.abs(box.height - height) >= 1) queueDraw();
          })
        : null;
    const onForced = () => queueDraw(true);
    let listening = false;
    let forcedThen = false;
    function attachPanel(): void {
      if (listening) return;
      listening = true;
      resize?.observe(plot);
      forcedQuery?.addEventListener('change', onForced);
      // The colour mode may have changed while nobody listened.
      if (model && !!forcedQuery && forcedQuery.matches !== forcedThen) queueDraw(true);
    }
    function releasePanel(): void {
      if (!listening) return;
      listening = false;
      resize?.disconnect();
      forcedQuery?.removeEventListener('change', onForced);
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      onDragEnd();
      // What was to be said with the next filter event is not said to a page the grid has left.
      saying?.stop();
    }

    // ---- computing

    /** `settled()` stays pending from here until `settle()` finds nothing left to do. */
    function hold(): void {
      if (wait) return;
      let resolve!: () => void;
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      wait = { promise, resolve };
    }

    function settle(): void {
      if (running || timer || queued) return;
      const done = wait;
      wait = null;
      done?.resolve();
    }

    function schedule(): void {
      if (destroyed) return;
      hold();
      if (running) {
        again = true;
        return;
      }
      if (!timer) timer = setTimeout(() => void run(), SETTLE_MS);
    }

    async function run(): Promise<void> {
      timer = 0;
      running = true;
      again = false;
      try {
        const computed = await computeChart(host, spec);
        if (destroyed) return;
        if (computed && computed.spec === spec) {
          model = computed;
          draw(false);
        } else if (computed) again = true;
      } catch (error) {
        warn(`chart "${spec.id}" could not be computed: ${String(error)}`);
      } finally {
        running = false;
        if (again && !destroyed) timer = setTimeout(() => void run(), SETTLE_MS);
        else settle();
      }
    }

    // ---- files

    function resolved(): DrawPaint {
      const probe = h('span', '', {});
      probe.style.display = 'none';
      el.appendChild(probe);
      const read = (value: string) => {
        probe.style.color = '';
        probe.style.color = value;
        return getComputedStyle(probe).color || '#000';
      };
      const colors: string[] = [];
      for (let index = 0; index < CHART_COLORS; index++) colors.push(read(SCREEN.color(index)));
      const paint: DrawPaint = {
        color: (index) => colors[index],
        text: read(SCREEN.text),
        axis: read(SCREEN.axis),
        grid: read(SCREEN.grid),
        bg: read(SCREEN.bg),
        font: getComputedStyle(el).fontFamily || 'sans-serif',
      };
      probe.remove();
      return paint;
    }

    async function exportChart(input: unknown): Promise<Blob | null> {
      while (wait) await wait.promise;
      if (destroyed || !model) return null;
      const options =
        input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
      const format = options.format === 'png' ? 'png' : 'svg';
      if (options.format !== undefined && options.format !== 'svg' && options.format !== 'png') {
        warn('exportChart(): format must be "svg" or "png"; using "svg"');
      }
      const rawScale = options.scale;
      const scale =
        typeof rawScale === 'number' && Number.isFinite(rawScale)
          ? Math.min(4, Math.max(1, rawScale))
          : 2;
      const paint = resolved();
      const file = document.createElementNS(NS, 'svg');
      const w = Math.max(480, Math.round(width));
      const t = Math.max(320, Math.round(height) + 60);
      const result = drawChart(file, model, {
        ...drawOptions(model),
        width: w,
        height: t,
        uid: `${uid}-file`,
        paint,
        texture: model.spec.patterns ? 'all' : 'auto',
        embed: true,
      });
      void result;
      file.setAttribute('xmlns', NS);
      const ground = document.createElementNS(NS, 'rect');
      ground.setAttribute('width', '100%');
      ground.setAttribute('height', '100%');
      ground.setAttribute('fill', paint.bg);
      file.insertBefore(ground, file.firstChild);
      const name = document.createElementNS(NS, 'title');
      name.textContent = model.title;
      file.insertBefore(name, file.firstChild);
      const text = new XMLSerializer().serializeToString(file);
      let blob: Blob | null = new Blob([text], { type: 'image/svg+xml' });
      if (format === 'png') blob = await raster(text, w, t, scale);
      const rawName = options.downloadFileName;
      if (blob && typeof rawName === 'string') download(blob, fileName(rawName, format));
      else if (rawName !== undefined && typeof rawName !== 'string') {
        warn('exportChart(): downloadFileName must be a string');
      }
      return blob;
    }

    function raster(text: string, w: number, t: number, scale: number): Promise<Blob | null> {
      return new Promise((resolve) => {
        const image = new Image();
        const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
        image.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(t * scale);
            const context = canvas.getContext('2d');
            if (!context) {
              resolve(null);
              return;
            }
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            canvas.toBlob((blob) => resolve(blob), 'image/png');
          } catch {
            resolve(null);
          }
        };
        image.onerror = () => resolve(null);
        image.src = url;
      });
    }

    // ---- the dialog of a detached chart

    let dialog: HTMLElement | null = null;
    let drag: { x: number; y: number; left: number; top: number } | null = null;

    /**
     * Where the focus was before it came into the floating panel: Escape gives it back.
     * `'grid'` is the grid's active cell, whichever element shows it by then.
     */
    let cameFrom: HTMLElement | 'grid' | null = null;

    /**
     * A detached chart is a floating panel beside the work, not a step in it: a dialog that is
     * not modal. It is shown from data without taking the focus and leaves the rest of the page
     * in use; F6 leads into it from the cells and out again, and Escape inside it docks the chart
     * and gives the focus back.
     */
    function openDialog(): HTMLElement {
      const about = floatHint;
      about.textContent = msg('chartFloatHint');
      const box = h('div', 'chart-dialog', {
        part: 'chart-dialog',
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': titleEl.id,
        'aria-describedby': about.id,
      });
      box.appendChild(about);
      if (typeof box.showPopover === 'function') box.setAttribute('popover', 'manual');
      else (box as HTMLElement).classList.add('no-popover');
      cameFrom = null;
      box.addEventListener('focusin', (event) => {
        const from = event.relatedTarget;
        // Focus that moves inside the panel, or that the panel is given by a call, changes
        // nothing about where it came from.
        if (!(from instanceof HTMLElement) || box.contains(from)) return;
        cameFrom = viewportHolds(from) ? 'grid' : from;
      });
      box.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'F6') {
          // On to the next floating chart; from the last one back to the cells.
          event.preventDefault();
          event.stopPropagation();
          if (!floatFrom(panel, event.shiftKey ? -1 : 1)) toGrid();
          return;
        }
        if (event.key !== 'Escape' || event.shiftKey) return;
        // Escape puts the chart back beside the rows; the chart itself stays. The focus returns
        // to where it was before it came into the panel, or stays with the chart.
        event.preventDefault();
        event.stopPropagation();
        const back = cameFrom;
        cameFrom = null;
        update({ placement: lastDock });
        if (back === 'grid' && host.active) toGrid();
        else if (back instanceof HTMLElement && back.isConnected) {
          back.focus({ preventScroll: true });
        } else focusPlot();
      });
      header.addEventListener('pointerdown', onDragStart);
      return box;
    }

    /** Focus to the grid's active cell; without one the chart keeps it. */
    function toGrid(): void {
      if (host.active) host.setActive(host.active.row, host.active.col.col.id, true, false);
    }

    function placeDialog(box: HTMLElement): void {
      const around = host.element.getBoundingClientRect();
      const view = document.documentElement;
      const w = box.offsetWidth;
      const t = box.offsetHeight;
      const left = around.left + (around.width - w) / 2;
      const top = around.top + Math.min(32, Math.max(0, (around.height - t) / 2));
      box.style.left = `${Math.round(Math.max(4, Math.min(left, view.clientWidth - w - 4)))}px`;
      box.style.top = `${Math.round(Math.max(4, Math.min(top, view.clientHeight - t - 4)))}px`;
    }

    function showDialog(box: HTMLElement): void {
      if (!box.isConnected) return;
      try {
        if (box.hasAttribute('popover') && !box.matches(':popover-open')) box.showPopover();
      } catch {
        // Not connected yet, or shown already.
      }
    }

    function onDragStart(event: PointerEvent): void {
      if (!dialog || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest('button, select, input')) return;
      const box = dialog.getBoundingClientRect();
      drag = { x: event.clientX, y: event.clientY, left: box.left, top: box.top };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragEnd);
      window.addEventListener('pointercancel', onDragEnd);
      event.preventDefault();
    }
    function onDragMove(event: PointerEvent): void {
      if (!drag || !dialog) return;
      const view = document.documentElement;
      const left = drag.left + event.clientX - drag.x;
      const top = drag.top + event.clientY - drag.y;
      dialog.style.left = `${Math.round(Math.max(4 - dialog.offsetWidth + 48, Math.min(left, view.clientWidth - 48)))}px`;
      dialog.style.top = `${Math.round(Math.max(4, Math.min(top, view.clientHeight - 32)))}px`;
    }
    function onDragEnd(): void {
      drag = null;
      window.removeEventListener('pointermove', onDragMove);
      window.removeEventListener('pointerup', onDragEnd);
      window.removeEventListener('pointercancel', onDragEnd);
    }

    /** Put the panel where its chart says it belongs. */
    function place(): void {
      if (spec.placement === 'dialog') {
        if (!dialog) {
          dialog = openDialog();
          dialog.appendChild(el);
          chrome.cell('charts-float').appendChild(dialog);
          showDialog(dialog);
          placeDialog(dialog);
        }
        return;
      }
      lastDock = spec.placement;
      const parent = dock(dockOf(spec.placement));
      if (el.parentElement !== parent) parent.appendChild(el);
      if (dialog) {
        header.removeEventListener('pointerdown', onDragStart);
        dialog.remove();
        dialog = null;
      }
    }

    const panel: Panel = {
      el,
      get spec() {
        return spec;
      },
      get model() {
        return model;
      },
      get dialog() {
        return dialog;
      },
      set dialog(_value) {
        // Read-only from outside.
      },
      apply(next) {
        const before = spec;
        spec = next;
        syncControls();
        if (settingsOpen) buildSettings();
        if (before.placement !== next.placement || !el.isConnected) place();
        if (!model || dataKey(before) !== dataKey(next)) schedule();
        else {
          model = { ...model, spec: next, title: next.title || (before.title ? '' : model.title) };
          if (model.title === '') schedule();
          else draw(true);
        }
      },
      stale(columnsOnly) {
        // The columns on display decide the series of a pivot chart only.
        if (columnsOnly && spec.source !== 'pivot') return;
        if (spec.live || !model) schedule();
      },
      retext,
      settled: () => (wait ? wait.promise : null),
      export: exportChart,
      focus() {
        if (!el.isConnected) return false;
        return focusPlot();
      },
      place,
      attach: attachPanel,
      release: releasePanel,
      destroy() {
        destroyed = true;
        if (timer) clearTimeout(timer);
        timer = 0;
        releasePanel();
        dialog?.remove();
        el.remove();
        const done = wait;
        wait = null;
        done?.resolve();
      },
    };
    retext();
    syncControls();
    place();
    schedule();
    return panel;
  }

  let serial = 0;

  /** What of the grid a chart is computed from; a change makes every live chart compute again. */
  function gridKey(): unknown[] {
    return [
      host.layout,
      host.view,
      host.dataView,
      host.source,
      host.dataSource,
      host.contentVersion,
    ];
  }

  const views: ChartViews = {
    sync(specs) {
      attach();
      checkRoom();
      const wanted = new Set<string>();
      for (const spec of specs) {
        wanted.add(spec.id);
        const panel = panels.get(spec.id);
        if (!panel) {
          const made = createPanel(spec, ++serial);
          panels.set(spec.id, made);
          if (attached) made.attach();
        } else if (panel.spec !== spec) panel.apply(spec);
      }
      for (const [id, panel] of panels) {
        if (wanted.has(id)) continue;
        // Focus inside a chart that goes away returns to the grid's active cell.
        const focused = root.activeElement;
        const inside = focused !== null && panel.el.contains(focused);
        panel.destroy();
        panels.delete(id);
        if (inside && host.active) {
          host.setActive(host.active.row, host.active.col.col.id, true, false);
        }
      }
      // Panels stand in the order of the list. One that is in its place is left alone: moving
      // an element takes the focus from what is inside it.
      const next = new Map<HTMLElement, Element | null>();
      for (const spec of specs) {
        const panel = panels.get(spec.id);
        const parent = panel && !panel.dialog ? panel.el.parentElement : null;
        if (!panel || !parent) continue;
        const expected = next.has(parent)
          ? (next.get(parent) as Element | null)
          : parent.firstElementChild;
        if (expected !== panel.el) parent.insertBefore(panel.el, expected);
        next.set(parent, panel.el.nextElementSibling);
      }
      layout();
      seen = gridKey();
    },

    afterPaint() {
      if (panels.size === 0) return;
      // The first paint after the grid was put back into a document.
      attach();
      // Other messages or another locale: every text of every chart is written again. Both
      // count as content of the grid, so the texts are compared only when that changed.
      if (host.contentVersion !== textVersion) {
        textVersion = host.contentVersion;
        const overrides = (host.element as HTMLElement & { messages?: unknown }).messages;
        const key = `${host.locale ?? ''}|${JSON.stringify(overrides ?? null)}`;
        if (key !== textKey) {
          const first = textKey === '';
          textKey = key;
          if (!first) for (const panel of panels.values()) panel.retext();
        }
      }
      const now = gridKey();
      let same = now.length === seen.length;
      for (let i = 1; same && i < now.length; i++) same = now[i] === seen[i];
      const columns = now[0] !== seen[0];
      if (!same || columns) {
        seen = now;
        for (const panel of panels.values()) panel.stale(same);
      }
      // A dialog loses its place in the top layer when the grid leaves the document.
      for (const panel of panels.values()) {
        const box = panel.dialog;
        if (
          box &&
          box.isConnected &&
          box.hasAttribute('popover') &&
          !box.matches(':popover-open')
        ) {
          try {
            box.showPopover();
          } catch {
            // Shown already.
          }
        }
      }
    },

    disconnect() {
      // The panels stay the grid's and are shown again with it; a computation that is under way
      // finishes and draws into them. Nothing else may reach the grid from outside it.
      release();
    },

    async data(id): Promise<AeGridChartData | null> {
      const grid = host.element as HTMLElement & { whenIdle?(): Promise<void> };
      if (typeof grid.whenIdle === 'function') await grid.whenIdle();
      const panel = panels.get(id);
      let waiting = panel ? panel.settled() : null;
      while (waiting) {
        await waiting;
        waiting = panel ? panel.settled() : null;
      }
      return panel && panel.model ? chartData(panel.model) : null;
    },

    export(id, options) {
      const panel = panels.get(id);
      return panel ? panel.export(options) : Promise.resolve(null);
    },

    focus(id) {
      const panel = panels.get(id);
      return panel ? panel.focus() : false;
    },

    float(step) {
      return floatFrom(null, step);
    },

    settled() {
      const waiting: Array<Promise<void>> = [];
      for (const panel of panels.values()) {
        const promise = panel.settled();
        if (promise) waiting.push(promise);
      }
      return waiting.length > 0 ? Promise.all(waiting).then(() => undefined) : null;
    },
  };
  return views;
}
