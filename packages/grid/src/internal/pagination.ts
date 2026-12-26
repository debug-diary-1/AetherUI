/**
 * Quick slice: client-side pagination. The rows of the view are shown one page at a time, with a
 * pager under the rows (internal/pager-bar.ts).
 *
 * A page is a WINDOW over the view, not another view: every view index keeps its meaning for the
 * layers that hold on to them (grouping, ranges, editing, selection), `aria-rowindex` stays the
 * row's place among all rows, and nothing is copied per row. The grid wraps its row metrics in
 * `PageRowMetrics`, in which only the rows of the page have a height, and the renderer draws no
 * row outside `metrics.page`. The grid asks this layer three things: the window (`window`), where
 * the active row has to be so that it is on the page (`place`, `follow`), and where a navigation
 * key may go (`clampKey`). See INTERNALS.md, "Pagination".
 */
import type { AeGridChangeSource, AeGridPageInfo, AeGridPagination } from '../types.js';
import { announce } from './announce.js';
import { chromeOf } from './chrome.js';
import { ROW_TOTAL } from './contracts.js';
import type { CellRef, GridHost, GridLayer, RowView } from './contracts.js';
import { pagerBar } from './pager-bar.js';
import type { PagerBar } from './pager-bar.js';
import type { RowMetrics } from './viewport.js';
import { warn } from './warn.js';

/** Rows of a page when `pageSize` is not given. */
export const DEFAULT_PAGE_SIZE = 100;
/** The largest page size. A page is scrolled like any rows, so its size costs nothing. */
export const MAX_PAGE_SIZE = 1_000_000;
/** Sizes the pager offers when `pageSizes` is not given. */
export const DEFAULT_PAGE_SIZES: readonly number[] = [25, 50, 100, 250];
/** The most sizes the pager offers. */
export const MAX_PAGE_SIZES = 20;
/** Height of the pager. */
const PAGER_HEIGHT = 'var(--ae-grid-pager-height, 2.5rem)';

/** Row metrics of one page: rows `first..last` of `whole` and nothing else. */
export class PageRowMetrics implements RowMetrics {
  readonly count: number;
  readonly total: number;
  readonly variable?: boolean;
  readonly page: { readonly first: number; readonly last: number };
  private readonly offset: number;

  constructor(
    readonly whole: RowMetrics,
    first: number,
    last: number,
  ) {
    this.count = whole.count;
    if (whole.variable) this.variable = true;
    this.page = { first, last };
    this.offset = last < first ? 0 : whole.top(first);
    this.total = last < first ? 0 : whole.top(last) + whole.height(last) - this.offset;
  }

  top(index: number): number {
    const { first, last } = this.page;
    if (last < first || index <= first) return 0;
    return index > last ? this.total : this.whole.top(index) - this.offset;
  }

  height(index: number): number {
    return index < this.page.first || index > this.page.last ? 0 : this.whole.height(index);
  }

  indexAt(y: number): number {
    const { first, last } = this.page;
    if (last < first) return first;
    const index = this.whole.indexAt(y + this.offset);
    return index < first ? first : index > last ? last : index;
  }
}

interface Config {
  pageSize: number | 'auto';
  /** Sizes for the pager's list; empty for none. */
  pageSizes: number[];
  pager: boolean;
  keepGroups: boolean;
}

export interface PaginationLayer extends GridLayer {
  get(): AeGridPagination | false;
  set(value: unknown): void;
  /** What is on display; null while pagination is off. */
  info(): AeGridPageInfo | null;
  goTo(page: unknown, source: AeGridChangeSource): boolean;
  /** The view rows of the page on display, or null while pagination is off. */
  window(
    view: RowView,
    bodyHeight: number,
    rowHeight: number,
  ): { first: number; last: number; page: number } | null;
  /** Turn to the page that holds a view row (the active cell moved there). */
  follow(view: RowView, row: number): void;
  /**
   * Where the active row has to be: a row off the page takes the page with it when `follow`,
   * and otherwise comes to the first row of the page.
   */
  place(view: RowView, row: number, follow: boolean): number;
  /** Where a navigation key that would go from row `from` to row `to` may go. */
  clampKey(from: number, to: number, key: string): number;
}

let instances = 0;

function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

function normalize(input: unknown): Config | null {
  if (input === undefined || input === null || input === false) return null;
  const config: Config = {
    pageSize: DEFAULT_PAGE_SIZE,
    pageSizes: [...DEFAULT_PAGE_SIZES],
    pager: true,
    keepGroups: true,
  };
  if (input === true) return config;
  if (typeof input !== 'object' || Array.isArray(input)) {
    warn('pagination must be true, false or { pageSize, page, pageSizes, pager, keepGroups }');
    return null;
  }
  const raw = input as Record<string, unknown>;
  if (raw.pageSize === 'auto') config.pageSize = 'auto';
  else if (raw.pageSize !== undefined) {
    const size = whole(raw.pageSize, 1, Number.MAX_SAFE_INTEGER);
    if (size === null) warn(`pagination.pageSize must be a whole number of 1 or more, or "auto"`);
    else {
      if (size > MAX_PAGE_SIZE) warn(`pagination.pageSize is at most ${MAX_PAGE_SIZE}`);
      config.pageSize = Math.min(size, MAX_PAGE_SIZE);
    }
  }
  if (raw.pageSizes === false) config.pageSizes = [];
  else if (Array.isArray(raw.pageSizes)) {
    const sizes = new Set<number>();
    for (const entry of raw.pageSizes.slice(0, 200)) {
      const size = whole(entry, 1, MAX_PAGE_SIZE);
      if (size === null) warn('pagination.pageSizes: an entry that is not a page size was ignored');
      else if (sizes.size < MAX_PAGE_SIZES) sizes.add(size);
    }
    if (raw.pageSizes.length > MAX_PAGE_SIZES) {
      warn(`pagination.pageSizes: only the first ${MAX_PAGE_SIZES} sizes are used`);
    }
    config.pageSizes = [...sizes];
  } else if (raw.pageSizes !== undefined && raw.pageSizes !== true) {
    warn('pagination.pageSizes must be an array of page sizes or false');
  }
  for (const key of ['pager', 'keepGroups'] as const) {
    if (typeof raw[key] === 'boolean') config[key] = raw[key] as boolean;
    else if (raw[key] !== undefined) warn(`pagination.${key} must be a boolean`);
  }
  return config;
}

export function paginationLayer(): PaginationLayer {
  let host: GridHost | null = null;
  const id = `ae-grid-pager-${++instances}`;
  let config: Config | null = null;
  /** One-based page asked for; `window` keeps it inside the pages there are. */
  let page = 1;
  /** A size chosen in the pager or assigned with the view; null for the configured one. */
  let chosen: number | 'auto' | null = null;
  /** What `window` last worked out. */
  let now: AeGridPageInfo | null = null;
  /** View index of a total row after the paged rows, or -1. */
  let totalRow = -1;
  /** What the last `ae-grid-page-change` said (or the first layout, which says nothing). */
  let told = '';
  let source: AeGridChangeSource = 'api';
  let bar: PagerBar | null = null;
  let barFor = '';

  const sizeSetting = (): number | 'auto' => chosen ?? (config as Config).pageSize;

  /** The rows that are paged: all of the view but a total row at its end. */
  const pagedEnd = (view: RowView): number => {
    const count = view.rowCount;
    return count > 0 && view.kindAt(count - 1) === ROW_TOTAL ? count - 1 : count;
  };

  /** The top-level rows of a grouped view or a tree when groups stay whole; null otherwise. */
  const tops = (view: RowView) => ((config as Config).keepGroups ? (view.topRows ?? null) : null);

  /** Zero-based number of the paged unit (row, or top-level row) a view row belongs to. */
  const unitOf = (view: RowView, row: number): number => {
    const list = tops(view);
    if (!list) return row;
    // The last top-level row at or above `row`.
    let low = 0;
    let high = list.count - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (list.at(mid) <= row) low = mid;
      else high = mid - 1;
    }
    return low;
  };

  const compute = (view: RowView, bodyHeight: number, rowHeight: number): AeGridPageInfo => {
    const end = pagedEnd(view);
    totalRow = end < view.rowCount ? end : -1;
    const list = tops(view);
    const units = list ? list.count : end;
    const setting = sizeSetting();
    const size =
      setting === 'auto' ? Math.max(1, Math.floor(bodyHeight / Math.max(1, rowHeight))) : setting;
    const pageCount = Math.max(1, Math.ceil(units / size));
    const shown = Math.min(pageCount, Math.max(1, page));
    // While the rows are not there yet (no data, or a sort or filter still running) the page
    // that was asked for is kept for when they are.
    if (units > 0 && !(host as GridHost).pending) page = shown;
    const from = (shown - 1) * size;
    const to = Math.min(units, from + size);
    let firstRow = -1;
    let lastRow = -1;
    if (to > from) {
      firstRow = list ? list.at(from) : from;
      lastRow = (to < units ? (list ? list.at(to) : to) : end) - 1;
    }
    return {
      page: shown,
      pageCount,
      pageSize: size,
      rowCount: units,
      firstRow,
      lastRow,
      from: to > from ? from + 1 : 0,
      to: to > from ? to : 0,
    };
  };

  const measure = (view: RowView): AeGridPageInfo => {
    const h = host as GridHost;
    return compute(view, h.bodyHeight, h.rowHeight);
  };

  const number = (value: number): string => {
    try {
      return new Intl.NumberFormat(host?.locale).format(value);
    } catch {
      return String(value);
    }
  };

  const setSize = (size: number | 'auto', from: AeGridChangeSource) => {
    if (!config || !host || size === sizeSetting()) return;
    // The first row of the page stays on display at the new size.
    const anchor = now && now.from > 0 ? now.from - 1 : 0;
    chosen = size === config.pageSize ? null : size;
    const next = size === 'auto' ? measure(host.view).pageSize : size;
    page = Math.floor(anchor / next) + 1;
    source = from;
    host.viewChanged('pagination', from);
    host.repaint();
  };

  /**
   * Build, rebuild or remove the pager. The foot is reserved as soon as the setting is known, so
   * the rows are measured without it only until the grid sees its own new height.
   */
  function syncBar(): void {
    const h = host;
    if (!h) return;
    if (!config || !config.pager) {
      if (bar) {
        bar.el.remove();
        bar = null;
        barFor = '';
        chromeOf(h).setFoot(null);
      }
      return;
    }
    const key = `${h.msg('pagerLabel')}|${h.msg('pagerRows')}|${h.msg('pagerPage')}|${h.msg('pagerOf')}|${h.msg('pagerPageSize')}|${h.msg('pagerNext')}|${h.locale}`;
    if (bar && barFor === key) return;
    const chrome = chromeOf(h);
    const held = bar ? (h.overlay.getRootNode() as ShadowRoot).activeElement : null;
    const part = held instanceof HTMLElement && bar?.el.contains(held) ? held : null;
    bar = pagerBar(
      h.msg,
      number,
      { goTo: (to) => layer.goTo(to, 'user'), setSize: (size) => setSize(size, 'user') },
      id,
    );
    barFor = key;
    chrome.foot.setAttribute('aria-label', h.msg('pagerLabel'));
    chrome.foot.replaceChildren(bar.el);
    chrome.setFoot(PAGER_HEIGHT);
    // A pager that was rebuilt under the focus gives it to the same control.
    if (part) {
      const again = part.id
        ? bar.el.querySelector<HTMLElement>(`#${part.id}`)
        : bar.el.querySelector<HTMLElement>(`[data-go="${part.getAttribute('data-go')}"]`);
      again?.focus();
    }
  }

  const layer: PaginationLayer = {
    name: 'pagination',

    connect(next) {
      host = next;
      syncBar();
    },

    get() {
      if (!config) return false;
      return {
        pageSize: sizeSetting(),
        page: now ? now.page : page,
        pageSizes: config.pageSizes.length > 0 ? [...config.pageSizes] : false,
        pager: config.pager,
        keepGroups: config.keepGroups,
      };
    },

    set(value) {
      const next = normalize(value);
      const was = config !== null;
      config = next;
      chosen = null;
      page = 1;
      if (next && value !== true) {
        const wanted = (value as Record<string, unknown>).page;
        if (wanted !== undefined) {
          const at = whole(wanted, 1, Number.MAX_SAFE_INTEGER);
          if (at === null) warn('pagination.page must be a whole number of 1 or more');
          else page = at;
        }
      }
      now = null;
      // Turning pages on or off says nothing; what is on display afterwards is the start.
      if (was !== (next !== null)) told = '';
      syncBar();
      host?.repaint();
    },

    info() {
      if (!config || !host) return null;
      return { ...(now ?? measure(host.view)) };
    },

    goTo(wanted, from) {
      if (!config || !host) return false;
      const current = now ?? measure(host.view);
      let next: number | null = null;
      if (wanted === 'first') next = 1;
      else if (wanted === 'last') next = current.pageCount;
      else if (wanted === 'next') next = current.page + 1;
      else if (wanted === 'previous') next = current.page - 1;
      else if (typeof wanted === 'number' && Number.isFinite(wanted)) next = Math.floor(wanted);
      if (next === null) {
        warn('goToPage takes a page number, "first", "previous", "next" or "last"');
        return false;
      }
      next = Math.min(current.pageCount, Math.max(1, next));
      if (next === current.page) return false;
      page = next;
      source = from;
      host.viewChanged('pagination', from);
      host.repaint();
      return true;
    },

    window(view, bodyHeight, rowHeight) {
      if (!config) return null;
      now = compute(view, bodyHeight, rowHeight);
      return { first: now.firstRow < 0 ? 0 : now.firstRow, last: now.lastRow, page: now.page };
    },

    follow(view, row) {
      if (!config || !host || row < 0 || row >= pagedEnd(view)) return;
      const size = (now ?? measure(view)).pageSize;
      page = Math.floor(unitOf(view, row) / size) + 1;
    },

    place(view, row, follow) {
      if (!config || !host || row < 0 || row >= pagedEnd(view)) return row;
      const at = measure(view);
      if (row >= at.firstRow && row <= at.lastRow) return row;
      if (follow) {
        page = Math.floor(unitOf(view, row) / at.pageSize) + 1;
        return row;
      }
      return at.firstRow;
    },

    clampKey(from, to, key) {
      // The header and the total row (in its band under the pages) are reached as always.
      if (!config || !now || to < 0 || to === totalRow || now.lastRow < 0) return to;
      const { firstRow, lastRow } = now;
      // From the header, the rows start at the top of the page.
      if (from < 0) return Math.min(lastRow, to + firstRow);
      if (key === 'ArrowDown' && from === lastRow && totalRow >= 0) return totalRow;
      if (to < firstRow) return key === 'ArrowUp' && from === firstRow ? -1 : firstRow;
      return Math.min(to, lastRow);
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      // Alt+PageDown and Alt+PageUp turn the page from any cell.
      if (!config || !active || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return false;
      }
      if (event.key !== 'PageDown' && event.key !== 'PageUp') return false;
      event.preventDefault();
      layer.goTo(event.key === 'PageDown' ? 'next' : 'previous', 'user');
      return true;
    },

    viewState() {
      if (!config) return {};
      const state: { page?: number; pageSize?: number | 'auto' } = {};
      const shown = now ? now.page : page;
      if (shown > 1) state.page = shown;
      if (chosen !== null) state.pageSize = chosen;
      return state.page === undefined && state.pageSize === undefined ? {} : { pagination: state };
    },

    applyView(view) {
      if (!config) return false;
      const raw = view.pagination;
      page = 1;
      chosen = null;
      if (raw !== undefined && raw !== null) {
        if (typeof raw !== 'object' || Array.isArray(raw)) {
          warn('view.pagination must be { page, pageSize } and was ignored');
          return false;
        }
        const input = raw as Record<string, unknown>;
        if (input.page !== undefined) {
          const at = whole(input.page, 1, Number.MAX_SAFE_INTEGER);
          if (at === null) warn('view.pagination.page must be a whole number of 1 or more');
          else page = at;
        }
        if (input.pageSize !== undefined) {
          const size = input.pageSize === 'auto' ? 'auto' : whole(input.pageSize, 1, MAX_PAGE_SIZE);
          if (size === null) {
            warn(
              `view.pagination.pageSize must be a whole number from 1 to ${MAX_PAGE_SIZE}, or "auto"`,
            );
          } else if (size !== config.pageSize) chosen = size;
        }
      }
      return false;
    },

    afterPaint() {
      const h = host;
      if (!h) return;
      // The pager's words follow the message table and the locale.
      syncBar();
      if (!config || !now) return;
      if (bar) {
        const setting = sizeSetting();
        const sizes = config.pageSizes.length > 0 ? new Set(config.pageSizes) : null;
        // The size in effect is always in the list.
        if (sizes && setting !== 'auto') sizes.add(setting);
        bar.update({
          page: now.page,
          pageCount: now.pageCount,
          pageSize: now.pageSize,
          auto: setting === 'auto',
          sizes: sizes ? [...sizes].sort((a, b) => a - b) : [],
          offerAuto: config.pageSize === 'auto' || setting === 'auto',
          total: now.rowCount,
          from: now.from,
          to: now.to,
        });
      }
      const key = `${now.page}|${now.pageCount}|${now.pageSize}|${now.rowCount}|${now.firstRow}|${now.lastRow}`;
      if (key === told) return;
      const first = told === '';
      const turned = !first && told.split('|')[0] !== String(now.page);
      told = key;
      const by = source;
      source = 'api';
      if (first) return;
      if (turned && by === 'user') {
        announce(
          h.msg('pagerAnnounce', {
            page: number(now.page),
            pages: number(now.pageCount),
            first: number(now.from),
            last: number(now.to),
            total: number(now.rowCount),
          }),
        );
      }
      h.emit('ae-grid-page-change', { ...now, source: by });
    },
  };
  return layer;
}
