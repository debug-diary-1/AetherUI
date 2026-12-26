/**
 * Status bar slice: an optional bar under the rows (`grid.statusBar = true`) with the row counts
 * (total, filtered, selected) and, while cells are selected, the count, sum, average, minimum and
 * maximum of the numbers among them, and the count, the earliest and the latest of the dates. What
 * a cell is follows from the type of its column: the cells of a date column are dates however they
 * are stored (epoch numbers too) and are never added up, and the cells of a yes/no column are
 * neither numbers nor dates.
 *
 * The counts are properties the grid already has. The numbers of a selection are read in slices
 * between tasks, so a selection of a million cells never blocks a frame; a new selection or new
 * data abandons the run in progress, and above `MAX_CELLS` cells the rest is left out and the
 * result says so.
 *
 * The grid element is `role="grid"` and may only own rows, so the bar is hidden from assistive
 * technology and what it shows about a selection is announced through the shared live region.
 */
import type { AeGridRangeStats, AeGridResolvedRange, AeGridStatusEventDetail } from '../types.js';
import { announce } from './announce.js';
import { setStatusBarHeight } from './chrome.js';
import type { MessageKey } from './messages.js';
import type { Col, GridHost, GridLayer } from './contracts.js';
import { toEpoch } from './format.js';
import { distinctCells } from './range-parts.js';

/** Cells read per slice, and in total for one selection. */
const SLICE_CELLS = 20_000;
export const MAX_STATUS_CELLS = 2_000_000;
/** How long the numbers must stand still before they are announced. */
const ANNOUNCE_DELAY = 500;

/** The public properties of the element this layer reads. */
interface GridElement extends HTMLElement {
  statusBar: boolean;
  locale: string;
  readonly totalRowCount: number;
  readonly filteredRowCount: number;
  readonly selectedCount: number;
  selectionMode: string;
  ranges: AeGridResolvedRange[];
  filters: Record<string, unknown>;
  quickFilter: string;
  advancedFilter: unknown;
  rowFilter: unknown;
  group: Array<{ limit?: number }>;
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const CHANGE_EVENTS = ['ae-grid-range-change', 'ae-grid-select'];

const ITEMS: ReadonlyArray<[keyof AeGridRangeStats, MessageKey]> = [
  ['count', 'statusCount'],
  ['sum', 'statusSum'],
  ['avg', 'statusAvg'],
  ['min', 'statusMin'],
  ['max', 'statusMax'],
];

export function statusBarLayer(): GridLayer {
  let host: GridHost | null = null;
  let bar: HTMLElement | null = null;
  let countsEl: HTMLElement | null = null;
  let rangeEl: HTMLElement | null = null;
  let countsKey = '';
  let rangeKey = '';
  /** Identifies the run in progress; a newer one makes it stop. */
  let run = 0;
  let stats: AeGridRangeStats | null = null;
  /** The earliest and the latest date of `stats` as their columns show them. */
  let dateTexts: { earliest: string; latest: string } | null = null;
  let reported = '';
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  /** Watches the height of the bar while there is one. */
  let sizes: ResizeObserver | null = null;
  let numberFormat: Intl.NumberFormat | null = null;
  let numberLocale: string | undefined;

  const grid = () => (host as GridHost).element as GridElement;

  /** Whether a filter is set, and whether a group level keeps its first groups only. */
  let narrowed = { filter: false, limit: false };
  let narrowedFor: unknown = null;

  /**
   * What takes rows out of the view. The settings are read when the view was computed again,
   * which every change of them causes, not with every paint.
   */
  function narrowing(h: GridHost): { filter: boolean; limit: boolean } {
    if (narrowedFor !== h.dataView) {
      narrowedFor = h.dataView;
      const el = grid();
      narrowed = {
        filter:
          Object.keys(el.filters).length > 0 ||
          el.quickFilter !== '' ||
          el.advancedFilter !== null ||
          el.rowFilter !== null,
        limit: el.group.some((level) => level.limit !== undefined),
      };
    }
    return narrowed;
  }

  function number(value: number): string {
    const locale = grid().locale || undefined;
    if (!numberFormat || numberLocale !== locale) {
      numberLocale = locale;
      try {
        numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
      } catch {
        numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
      }
    }
    return numberFormat.format(value);
  }

  function item(name: string, label: string, value: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'status-item';
    el.setAttribute('part', 'status-item');
    el.setAttribute('data-item', name);
    const text = document.createElement('span');
    text.className = 'status-label';
    text.textContent = `${label}: `;
    const amount = document.createElement('span');
    amount.className = 'status-value';
    amount.textContent = value;
    el.append(text, amount);
    return el;
  }

  /**
   * An item that is wider than the bar breaks between its label and its value; a part that is
   * still too wide is cut, and the item then carries all of its text as a tooltip.
   */
  function markCut(): void {
    if (!bar) return;
    for (const el of bar.querySelectorAll<HTMLElement>('.status-item')) {
      let cut = false;
      for (const part of el.children) {
        if (part.scrollWidth > part.clientWidth + 1) cut = true;
      }
      if (cut) el.title = el.textContent ?? '';
      else if (el.hasAttribute('title')) el.removeAttribute('title');
    }
  }

  function remove(): void {
    run++;
    clearTimeout(announceTimer);
    sizes?.disconnect();
    sizes = null;
    if (bar) {
      bar.parentElement?.classList.remove('has-status-bar');
      if (bar.parentElement) setStatusBarHeight(bar.parentElement, null);
      bar.remove();
    }
    bar = countsEl = rangeEl = null;
    countsKey = rangeKey = reported = '';
    stats = null;
    dateTexts = null;
  }

  /** Tell the application (and, for a selection, assistive technology) what the bar shows. */
  function report(): void {
    const h = host;
    if (!h || !bar) return;
    const el = grid();
    const loaded = loadedRows(h);
    const detail: AeGridStatusEventDetail = {
      rowCount: el.totalRowCount,
      filteredRowCount: el.filteredRowCount,
      // Server-side rows: the numbers of a selection can only be those of the loaded rows.
      ...(loaded === undefined ? {} : { loadedRowCount: loaded }),
      selectedCount: el.selectedCount,
      range: stats ? { ...stats } : null,
    };
    const json = JSON.stringify(detail);
    if (json === reported) return;
    reported = json;
    h.emit('ae-grid-status-change', detail);
  }

  /** Server-side rows: the data rows that are loaded. A pivot's rows are groups: it has none. */
  function loadedRows(h: GridHost): number | undefined {
    return h.source.derived ? undefined : h.source.loadedCount?.();
  }

  function showStats(): void {
    if (!rangeEl) return;
    const s = stats;
    if (!s) {
      rangeEl.replaceChildren();
      return;
    }
    const msg = (host as GridHost).msg;
    const children: HTMLElement[] = [];
    for (const [key, label] of ITEMS) {
      const value = s[key] as number | null;
      // A selection of dates alone says nothing about numbers, not even that there are none.
      if (key === 'count' ? value === 0 && !!s.dates : value === null) continue;
      children.push(item(key, msg(label), number(value as number)));
    }
    if (s.dates && dateTexts) {
      children.push(
        item('dates', msg('statusDates'), number(s.dates.count)),
        item('earliest', msg('statusEarliest'), dateTexts.earliest),
        item('latest', msg('statusLatest'), dateTexts.latest),
      );
    }
    if (s.truncated) {
      children.push(
        item(
          'truncated',
          msg('statusTruncatedLabel'),
          msg('statusTruncatedValue', { cells: number(MAX_STATUS_CELLS) }),
        ),
      );
    }
    if (s.partial) {
      children.push(item('partial', msg('statusPartialLabel'), msg('statusPartialValue')));
    }
    rangeEl.replaceChildren(...children);
    markCut();
  }

  function announceStats(): void {
    clearTimeout(announceTimer);
    const s = stats;
    const texts = dateTexts;
    if (!s || (s.count === 0 && !s.dates)) return;
    announceTimer = setTimeout(() => {
      if (stats !== s) return;
      const msg = (host as GridHost).msg;
      const parts: string[] = [];
      if (s.sum !== null) {
        parts.push(
          msg('statusAnnounce', {
            count: number(s.count),
            sum: number(s.sum),
            avg: number(s.avg as number),
            min: number(s.min as number),
            max: number(s.max as number),
          }),
        );
      }
      if (s.dates && texts) {
        parts.push(
          msg('statusAnnounceDates', {
            count: number(s.dates.count),
            earliest: texts.earliest,
            latest: texts.latest,
          }),
        );
      }
      if (parts.length === 0) return;
      let text = parts.join('. ');
      if (s.truncated) {
        text = msg('statusAnnounceTruncated', { text, cells: number(MAX_STATUS_CELLS) });
      }
      if (s.partial) text = msg('statusAnnouncePartial', { text });
      announce(`${text}.`);
    }, ANNOUNCE_DELAY);
  }

  /** Read the numbers of the selected cells in slices; a cell in several ranges counts once. */
  async function compute(boxes: Box[], cellCount: number): Promise<void> {
    const h = host as GridHost;
    const mine = ++run;
    const view = h.view;
    const cols: Col[] = h.layout.cols.map((laid) => laid.col);
    let dates = 0;
    let earliest = Infinity;
    let latest = -Infinity;
    let earliestCol: Col | null = null;
    let latestCol: Col | null = null;
    let count = 0;
    let sum = 0;
    let compensation = 0;
    let min = Infinity;
    let max = -Infinity;
    let read = 0;
    let sliced = 0;
    let truncated = false;
    let partial = false;
    const source0 = h.source;
    outer: for (let k = 0; k < boxes.length; k++) {
      const box = boxes[k];
      for (let r = box.top; r <= box.bottom; r++) {
        // Slices end between rows; each yields to the browser before the next.
        if (sliced >= SLICE_CELLS) {
          sliced = 0;
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (mine !== run || !host) return;
        }
        const width = box.right - box.left + 1;
        if (read + width > MAX_STATUS_CELLS) {
          truncated = true;
          break outer;
        }
        read += width;
        sliced += width;
        const source = view.sourceAt(r);
        // Group rows and total rows have no cells of their own.
        if (source < 0) continue;
        // Server-side rows: a row that is not loaded has no values; the result says so.
        if (!source0.isLoaded(source)) {
          partial = true;
          continue;
        }
        for (let c = box.left; c <= box.right; c++) {
          const col = cols[c];
          if (!col || col.special) continue;
          let seen = false;
          for (let j = 0; j < k && !seen; j++) {
            const other = boxes[j];
            seen = r >= other.top && r <= other.bottom && c >= other.left && c <= other.right;
          }
          if (seen) continue;
          const raw = h.value(source, col);
          // What a cell is follows from its column, not from how the value is stored: a date
          // kept as epoch milliseconds is a date, and a yes/no kept as 0 or 1 is not a number.
          if (col.type === 'date') {
            const epoch = toEpoch(raw);
            if (!Number.isFinite(epoch)) continue;
            dates++;
            if (epoch < earliest) {
              earliest = epoch;
              earliestCol = col;
            }
            if (epoch > latest) {
              latest = epoch;
              latestCol = col;
            }
            continue;
          }
          if (col.type === 'boolean') continue;
          const value = typeof raw === 'bigint' ? Number(raw) : raw;
          if (typeof value !== 'number' || !Number.isFinite(value)) continue;
          count++;
          // Neumaier summation: the error of each addition is carried along.
          const next = sum + value;
          compensation +=
            Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
          sum = next;
          if (value < min) min = value;
          if (value > max) max = value;
        }
      }
    }
    if (mine !== run || !host) return;
    const total = sum + compensation;
    stats = {
      cellCount,
      count,
      sum: count ? total : null,
      avg: count ? total / count : null,
      min: count ? min : null,
      max: count ? max : null,
      truncated,
      ...(partial ? { partial: true as const } : {}),
      ...(dates ? { dates: { count: dates, earliest, latest } } : {}),
    };
    // Each as its own column writes dates.
    dateTexts =
      earliestCol && latestCol
        ? { earliest: h.format(earliest, earliestCol), latest: h.format(latest, latestCol) }
        : null;
    showStats();
    report();
    announceStats();
  }

  function sync(): void {
    const h = host;
    if (!h) return;
    const el = grid();
    if (el.statusBar !== true) {
      if (bar) remove();
      return;
    }
    if (!bar) {
      const base = h.body.closest('.base');
      if (!base) return;
      bar = document.createElement('div');
      bar.className = 'status-bar';
      bar.setAttribute('part', 'status-bar');
      bar.setAttribute('aria-hidden', 'true');
      countsEl = document.createElement('span');
      countsEl.className = 'status-counts';
      countsEl.setAttribute('part', 'status-counts');
      rangeEl = document.createElement('span');
      rangeEl.className = 'status-range';
      rangeEl.setAttribute('part', 'status-range');
      bar.append(countsEl, rangeEl);
      base.appendChild(bar);
      base.classList.add('has-status-bar');
      // The bar wraps in a narrow grid: what is laid out above it follows its real height.
      const shown = bar;
      sizes = new ResizeObserver(() => {
        setStatusBarHeight(base as HTMLElement, `${shown.offsetHeight}px`);
        markCut();
      });
      sizes.observe(shown);
    }
    // Row counts.
    const total = el.totalRowCount;
    const filtered = el.filteredRowCount;
    const selected = el.selectedCount;
    const selecting = el.selectionMode !== 'none';
    const loaded = loadedRows(h);
    // Server-side rows: the server filters, and the grid is told the rows that pass only.
    const remote = h.source.resultRowCount !== undefined;
    const { filter, limit } = narrowing(h);
    const msg = h.msg;
    const nextCounts = `${total}|${filtered}|${selected}|${selecting}|${el.locale}|${loaded}|${remote}|${filter}|${limit}|${msg('statusRows')}|${msg('statusSelected')}`;
    if (nextCounts !== countsKey && countsEl) {
      countsKey = nextCounts;
      const children: HTMLElement[] = [];
      // `Rows` are the rows there are, `Filtered` those that pass the filters. A server's
      // result under a filter is the second number only: nobody has said how many rows it
      // left out, so there is no first one to show.
      if (remote && filter) {
        children.push(item('filtered', msg('statusFiltered'), number(filtered)));
      } else children.push(item('rows', msg('statusRows'), number(total)));
      if (loaded !== undefined) {
        children.push(item('loaded', msg('statusLoaded'), number(loaded)));
      }
      // Only while something is set that takes rows out (a filter, or a group level that keeps
      // its first groups): never because of which rows are on display.
      if (!remote && (filter || limit) && filtered !== total) {
        children.push(item('filtered', msg('statusFiltered'), number(filtered)));
      }
      if (selecting || selected > 0) {
        children.push(item('selected', msg('statusSelected'), number(selected)));
      }
      countsEl.replaceChildren(...children);
      markCut();
    }
    // The selected cells: computed again when the selection, the rows or their values change.
    const ranges = el.ranges;
    const layout = h.layout;
    const nextRange = `${JSON.stringify(ranges)}|${h.contentVersion}|${layout.version}|${h.view.rowCount}`;
    if (nextRange !== rangeKey) {
      rangeKey = nextRange;
      const boxes: Box[] = [];
      for (const range of ranges) {
        const from = layout.byId.get(range.startColumn);
        const to = layout.byId.get(range.endColumn);
        if (!from || !to) continue;
        const box = {
          top: Math.max(0, Math.min(range.startRow, range.endRow)),
          bottom: Math.min(h.view.rowCount - 1, Math.max(range.startRow, range.endRow)),
          left: Math.min(from.index, to.index),
          right: Math.max(from.index, to.index),
        };
        if (box.bottom < box.top) continue;
        boxes.push(box);
      }
      if (boxes.length === 0) {
        run++;
        clearTimeout(announceTimer);
        stats = null;
        dateTexts = null;
        showStats();
      } else {
        // A cell in several ranges counts once, here as in the numbers.
        void compute(boxes, distinctCells(boxes));
      }
    }
    // While a selection is being read, its numbers are reported when they are complete.
    if (stats || ranges.length === 0) report();
  }

  const onChange = () => {
    queueMicrotask(sync);
  };

  return {
    name: 'status-bar',

    connect(h) {
      host = h;
      // A selection can change without a paint of the rows.
      for (const name of CHANGE_EVENTS) h.element.addEventListener(name, onChange);
    },

    disconnect() {
      // Out of the document: the slices that read the selected cells and the announcement stop.
      // The host and the listeners on the grid itself stay (`connect` runs once); the bar is
      // built again by the first paint after the grid is back.
      remove();
    },

    afterPaint() {
      sync();
    },
  };
}
