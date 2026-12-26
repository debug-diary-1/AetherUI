/**
 * Advanced filter slice: the layer. It holds `grid.advancedFilter` (a boolean expression over
 * columns, as data) and `grid.rowFilter` (rows by id), adds both to the pipeline query, reports
 * them with `ae-grid-filter` and in `grid.view`, and owns the two pieces of UI: the builder
 * dialog and the bar above the header. See INTERNALS.md, "Advanced filter".
 */
import type {
  AeGridAdvancedFilter,
  AeGridChangeSource,
  AeGridRowFilter,
  AeGridRowId,
} from '../types.js';
import { buildAdvancedBuilder } from './adv-builder.js';
import { normalizeAdvanced, parseExpression, summarize, toExpression } from './adv-model.js';
import type { ResolvedAdvanced } from './adv-model.js';
import { announce } from './announce.js';
import { chromeOf } from './chrome.js';
import type {
  Col,
  ColumnLookup,
  GridHost,
  GridLayer,
  LayerFilterState,
  RowFilterSpec,
} from './contracts.js';
import { h, openPopup } from './popup.js';
import type { Popup } from './popup.js';
import { warn } from './warn.js';

/** Most ids of a row filter. */
export const MAX_ROW_FILTER_IDS = 1_000_000;

/** What the element's public members reach of this layer. */
export interface AdvancedFilterLayer extends GridLayer {
  /** Called when the filter state changed and the pipeline has to run again. */
  onChange: ((source: AeGridChangeSource) => void) | null;
  get(columns: ColumnLookup): AeGridAdvancedFilter | null;
  set(value: unknown, source: AeGridChangeSource): void;
  getBar(): boolean;
  setBar(on: boolean): void;
  getRowFilter(): AeGridRowFilter | null;
  setRowFilter(value: unknown): void;
  /** Open the builder dialog. Needs a rendered grid. */
  open(): void;
  close(): void;
}

interface RowFilterState {
  public: AeGridRowFilter;
  spec: RowFilterSpec;
  count: number;
  mode: 'include' | 'exclude';
}

let rowFilterVersions = 0;
let instances = 0;

function normalizeRowFilter(input: unknown): RowFilterState | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    warn('rowFilter must be an object { ids, mode } or null and was ignored');
    return null;
  }
  const raw = input as { ids?: unknown; mode?: unknown };
  let mode: 'include' | 'exclude' = 'include';
  if (raw.mode === 'exclude') mode = 'exclude';
  else if (raw.mode !== undefined && raw.mode !== 'include') {
    warn('rowFilter.mode must be "include" or "exclude"; using "include"');
  }
  let ids = raw.ids as ArrayLike<AeGridRowId>;
  const typed =
    ArrayBuffer.isView(ids) &&
    !(ids instanceof DataView) &&
    !(ids instanceof BigInt64Array) &&
    !(ids instanceof BigUint64Array);
  if (!typed && !Array.isArray(ids)) {
    warn('rowFilter.ids must be an array or a typed array of row ids; the filter was ignored');
    return null;
  }
  if (ids.length > MAX_ROW_FILTER_IDS) {
    warn(`rowFilter.ids has ${ids.length} entries; only the first ${MAX_ROW_FILTER_IDS} are used`);
    ids = typed
      ? (ids as unknown as Uint32Array).subarray(0, MAX_ROW_FILTER_IDS)
      : (ids as AeGridRowId[]).slice(0, MAX_ROW_FILTER_IDS);
  }
  let key: RowFilterSpec['key'];
  if (typed) {
    // A typed array is used as it is: the pipeline copies it for the Worker and never keeps it.
    key = { kind: 'n', type: 'number', data: ids };
  } else {
    const list = ids as unknown[];
    let numeric = true;
    for (let i = 0; i < list.length && numeric; i++) numeric = typeof list[i] === 'number';
    if (numeric) {
      key = { kind: 'n', type: 'number', data: Float64Array.from(list as number[]) };
    } else {
      const text: Array<string | null> = [];
      for (let i = 0; i < list.length; i++) {
        const id = list[i];
        text.push(typeof id === 'string' ? id : typeof id === 'number' ? String(id) : null);
      }
      key = { kind: 's', type: 'text', data: text };
    }
  }
  return {
    public: { ids, mode },
    spec: { key, version: ++rowFilterVersions, exclude: mode === 'exclude' },
    count: ids.length,
    mode,
  };
}

/** Height of the bar's cell while the bar is one line: its lines and the cell's bottom border. */
const BAR_HEIGHT = '2.5rem';

export function advancedFilterLayer(): AdvancedFilterLayer {
  let host: GridHost | null = null;
  const instance = ++instances;
  let input: unknown = null;
  let lookup: ColumnLookup | null = null;
  let resolved: ResolvedAdvanced = { tree: null, spec: null };
  let resolvedFor: readonly Col[] | null = null;
  let resolvedInput: unknown = undefined;
  let rowFilter: RowFilterState | null = null;
  let barOn = false;
  let popup: Popup | null = null;

  // The bar (built on first use).
  let bar: HTMLElement | null = null;
  /** Height the bar's cell was given; follows the lines of the bar (`fitBar`). */
  let barHeight = '';
  let barObserver: ResizeObserver | null = null;
  let barFrame = 0;
  let expression!: HTMLInputElement;
  let summary!: HTMLElement;
  let editButton!: HTMLButtonElement;
  let clearButton!: HTMLButtonElement;
  let shownTree: AeGridAdvancedFilter | null | undefined;
  let shownCols: readonly Col[] | null = null;
  let shownMsg = '';

  const resolve = (columns: ColumnLookup): ResolvedAdvanced => {
    lookup = columns;
    if (resolvedFor !== columns.all || resolvedInput !== input) {
      resolved = normalizeAdvanced(input, columns);
      resolvedFor = columns.all;
      resolvedInput = input;
    }
    return resolved;
  };

  const isRtl = () => !!host && getComputedStyle(host.element).direction === 'rtl';

  const change = (value: unknown, source: AeGridChangeSource) => {
    input = value === undefined ? null : value;
    layer.onChange?.(source);
    syncBar();
  };

  // ------------------------------------------------------------ bar

  const showError = (text: string) => {
    expression.setAttribute('aria-invalid', 'true');
    summary.textContent = text;
    // The message is cut like the summary when it is longer than its line: the tooltip has all of it.
    summary.title = text;
    summary.classList.add('adv-bar-error');
    announce(text);
  };

  const applyExpression = () => {
    if (!host || !lookup) return;
    const result = parseExpression(expression.value, lookup);
    if (!result.ok) {
      const { key, pos, name } = result.error;
      showError(
        host.msg('advParseError', {
          message: host.msg(key, { name: name ?? '' }),
          position: pos + 1,
        }),
      );
      return;
    }
    // The text as shown stands for the filter in effect: applying it again changes nothing.
    if (expression.value === toExpression(resolve(lookup).tree, lookup)) {
      syncBar(true);
      return;
    }
    change(result.filter, 'user');
  };

  const buildBar = (next: GridHost) => {
    const msg = next.msg;
    const summaryId = `ae-grid-adv-${instance}`;
    // The bar is a named group inside its cell. The cell itself has no name of its own: a
    // cell is named by what it shows, and a label on it would stand in for all of that.
    bar = h('div', 'adv-bar', {
      part: 'advanced-filter-bar',
      role: 'group',
      'aria-label': msg('advBarLabel'),
    });
    expression = h('input', 'popup-input adv-expression', {
      part: 'popup-input advanced-filter-input',
      type: 'text',
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': msg('advExpressionLabel'),
      'aria-describedby': summaryId,
      placeholder: msg('advExpressionHint'),
    });
    summary = h('span', 'adv-summary', { part: 'advanced-filter-summary', id: summaryId });
    editButton = h(
      'button',
      'popup-button',
      { part: 'popup-button', type: 'button', 'aria-haspopup': 'dialog' },
      msg('advEdit'),
    );
    clearButton = h(
      'button',
      'popup-button',
      { part: 'popup-button', type: 'button' },
      msg('clear'),
    );
    expression.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyExpression();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        syncBar(true);
      }
    });
    expression.addEventListener('blur', () => {
      // Text that was typed but not applied is not kept: the bar shows the filter in effect.
      if (expression.getAttribute('aria-invalid') !== 'true') syncBar(true);
    });
    editButton.addEventListener('click', () => layer.open());
    clearButton.addEventListener('click', () => {
      change(null, 'user');
      expression.focus();
    });
    bar.append(expression, summary, editButton, clearButton);
    const chrome = chromeOf(next);
    chrome.bar.appendChild(bar);
    // The parts wrap onto more lines in a narrow grid: the rows give up the height the bar has.
    barObserver?.disconnect();
    // The cell is resized in the next frame, not inside the observer: resizing it resizes the
    // rows, whose own observer would otherwise be left with an undelivered notification.
    barObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            cancelAnimationFrame(barFrame);
            barFrame = requestAnimationFrame(fitBar);
          });
    barObserver?.observe(bar);
  };

  /** Give the bar's cell the height of the bar's lines (and of its bottom border). */
  function fitBar(): void {
    if (!host || !barOn || !bar) return;
    const lines = bar.getBoundingClientRect().height;
    // Not rendered (the grid is hidden): the height it had stays.
    if (lines <= 0) return;
    const height = `${Math.ceil(lines) + 1}px`;
    if (height === barHeight) return;
    barHeight = height;
    chromeOf(host).setBar(height);
  }

  /** Bring the bar up to date with the filter; `force` also replaces text being typed. */
  function syncBar(force = false): void {
    if (!host || !lookup || !barOn) return;
    const msg = host.msg;
    const marker = msg('advNone');
    if (bar && marker !== shownMsg) {
      // The messages changed: the bar is built again in the new language.
      bar.remove();
      bar = null;
    }
    if (!bar) buildBar(host);
    shownMsg = marker;
    const tree = resolve(lookup).tree;
    shownTree = tree;
    shownCols = lookup.all;
    const root = host.overlay.getRootNode() as ShadowRoot;
    if (force || root.activeElement !== expression) {
      expression.value = toExpression(tree, lookup) ?? '';
      expression.removeAttribute('aria-invalid');
    }
    // A field narrower than its text scrolls it: the tooltip has the expression, or the hint.
    expression.title = expression.value || msg('advExpressionHint');
    if (expression.getAttribute('aria-invalid') !== 'true') {
      const text = tree ? summarize(tree, lookup, msg) : marker;
      summary.textContent = text;
      summary.title = text;
      summary.classList.remove('adv-bar-error');
    }
    clearButton.disabled = tree === null;
  }

  const showBar = () => {
    if (!host || (!barOn && !bar)) return;
    const chrome = chromeOf(host);
    if (barOn) {
      syncBar(true);
      // One line until the bar is measured (`fitBar`).
      barHeight = BAR_HEIGHT;
      chrome.setBar(BAR_HEIGHT);
      fitBar();
    } else if (bar) {
      barHeight = '';
      chrome.setBar(null);
    }
  };

  // ------------------------------------------------------------ builder

  const focusBack = () => {
    if (!host) return;
    if (barOn && bar) {
      editButton.focus();
      return;
    }
    const active = host.active;
    if (active) host.setActive(active.row, active.col.col.id, true);
  };

  const layer: AdvancedFilterLayer = {
    name: 'advanced-filter',
    onChange: null,

    connect(next) {
      host = next;
      showBar();
    },

    disconnect() {
      popup?.close(false);
      cancelAnimationFrame(barFrame);
    },

    get(columns) {
      const tree = resolve(columns).tree;
      return tree ? (JSON.parse(JSON.stringify(tree)) as AeGridAdvancedFilter) : null;
    },

    set(value, source) {
      change(value, source);
    },

    getBar: () => barOn,

    setBar(on) {
      if (on === barOn) return;
      barOn = on;
      showBar();
    },

    getRowFilter: () => (rowFilter ? { ...rowFilter.public } : null),

    setRowFilter(value) {
      const next = normalizeRowFilter(value);
      if (!next && !rowFilter) return;
      rowFilter = next;
      layer.onChange?.('api');
    },

    open() {
      if (!host || !lookup) return;
      const grid = host;
      const columns = lookup;
      popup?.close(false);
      const chrome = chromeOf(grid);
      chrome.setDialogs(true);
      // The columns of the data: a pivot is filtered before it is computed.
      const order = grid
        .dataColumns()
        .filter((col) => col.filterable)
        .map((col) => col.id);
      const builder = buildAdvancedBuilder({
        columns,
        order,
        current: resolve(columns).tree,
        msg: grid.msg,
        apply: (filter) => change(filter, 'user'),
        close: () => popup?.close(true),
        resized: () => popup?.reposition(),
      });
      const opened = openPopup({
        hostCell: chrome.dialogs,
        anchor: () => {
          if (barOn && bar) return editButton.getBoundingClientRect();
          const rect = grid.overlay.getBoundingClientRect();
          return new DOMRect(isRtl() ? rect.left + 8 : rect.right - 8, rect.top + 8, 0, 0);
        },
        role: 'dialog',
        label: grid.msg('advTitle'),
        part: 'advanced-filter-popup',
        content: builder.el,
        rtl: isRtl(),
        onClose: (restoreFocus) => {
          if (popup === opened) popup = null;
          chrome.setDialogs(popup !== null);
          if (restoreFocus) focusBack();
        },
      });
      popup = opened;
      builder.focus();
    },

    close() {
      if (!popup || !host) return;
      const root = host.overlay.getRootNode() as ShadowRoot;
      popup.close(popup.el.contains(root.activeElement));
    },

    extendQuery(query, columns) {
      const spec = resolve(columns).spec;
      if (spec) query.advanced = spec;
      if (rowFilter) query.rowFilter = rowFilter.spec;
    },

    shapesRows(columns) {
      return rowFilter !== null || resolve(columns).spec !== null;
    },

    viewState(columns) {
      const tree = resolve(columns).tree;
      return tree ? { advancedFilter: JSON.parse(JSON.stringify(tree)) } : {};
    },

    applyView(view) {
      const before = input;
      const next = view.advancedFilter;
      input = next === undefined ? null : next;
      return before !== null || input !== null;
    },

    filterState(columns): LayerFilterState {
      const tree = resolve(columns).tree;
      return {
        key:
          (tree ? JSON.stringify(tree) : '') + (rowFilter ? `|rows:${rowFilter.spec.version}` : ''),
        // Like the view, the event names only what is set.
        detail: {
          ...(tree ? { advancedFilter: JSON.parse(JSON.stringify(tree)) } : {}),
          ...(rowFilter ? { rowFilter: { mode: rowFilter.mode, count: rowFilter.count } } : {}),
        },
      };
    },

    afterPaint() {
      if (popup) popup.reposition();
      if (!barOn || !host || !lookup) return;
      // A new filter (from a view, the builder, a property) or new columns: say it in the bar.
      if (
        shownTree !== resolve(lookup).tree ||
        shownCols !== lookup.all ||
        shownMsg !== host.msg('advNone')
      ) {
        syncBar();
      }
    },
  };
  return layer;
}
