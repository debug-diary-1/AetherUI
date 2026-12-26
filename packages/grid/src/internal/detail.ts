/**
 * Master/detail: the layer behind `grid.detail`.
 *
 * A row's detail is not a row of the view. The view, and with it every display index the other
 * layers hold (group rows, ranges, the active cell, `aria-rowindex`), stays exactly as it is. What
 * changes is geometry: a row with an open detail is taller (`SparseRowMetrics`), and the detail is
 * drawn in the extra space, inside the cell of the detail column. That cell holds a disclosure:
 * a button with `aria-expanded` and the region it controls, which contains a nested `<ae-grid>` or
 * a list of fields.
 */
import { inheritComponents } from './components.js';
import { announce } from './announce.js';
import { DETAIL_COLUMN_ID } from './columns.js';
import { DEFAULT_DETAIL_CACHE, DetailLoader, MAX_DETAIL_CACHE } from './detail-remote.js';
import type { DetailRequester, DetailState } from './detail-remote.js';
import type { CellRef, GridHost, GridLayer, RowSource, RowView } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import { SparseRowMetrics } from './viewport.js';
import type { RowMetrics } from './viewport.js';
import { describe, warn } from './warn.js';
import type {
  AeGridChangeSource,
  AeGridDetail,
  AeGridDetailToggleEventDetail,
  AeGridRowId,
} from '../types.js';

/** Most rows whose detail can be open at once; the oldest closes beyond it. */
export const MAX_DETAIL_EXPANDED = 500;
const MAX_FIELDS = 100;
const MAX_TEXT = 200;
const MAX_VALUE_TEXT = 2000;
const MIN_HEIGHT = 48;
const MAX_HEIGHT = 2000;
const DEFAULT_MAX_HEIGHT = 320;
// What a detail needs, in CSS pixels, when its height follows its content. The numbers mirror the
// style sheet's defaults; a theme that changes them gets a detail that scrolls a little or leaves
// a little room.
const PADDING = 8;
const NESTED_HEADER = 36;
const NESTED_ROW = 32;
const NESTED_EMPTY = 64;
const FIELD_ROW = 26;
/** Server slice: height of a detail that is on its way from the server or could not be loaded. */
const REMOTE_PENDING = 64;
/** Up to this many open details their rows are looked up one by one; beyond, in one pass over the view. */
const LOOKUP_EACH = 32;

/** Events of a nested grid, and input events, that must not reach the outer grid or the page through it. */
const CONTAINED = [
  // Quick slice
  'ae-grid-page-change',
  'ae-grid-row-drag-start',
  'ae-grid-row-drag-end',
  'ae-grid-row-drop',
  'ae-grid-column-group-toggle',
  'ae-grid-row-move',
  'ae-grid-tree-issues',
  'ae-grid-cut',
  'pointerdown',
  'mousedown',
  'click',
  'dblclick',
  'contextmenu',
  'copy',
  'cut',
  'paste',
  'ae-grid-sort',
  'ae-grid-filter',
  'ae-grid-select',
  'ae-grid-cell-focus',
  'ae-grid-cell-click',
  'ae-grid-column-resize',
  'ae-grid-view-change',
  'ae-grid-render',
  'ae-grid-column-move',
  'ae-grid-column-visibility',
  'ae-grid-column-pin',
  'ae-grid-range-change',
  'ae-grid-copy',
  'ae-grid-paste',
  'ae-grid-export',
  'ae-grid-export-start',
  'ae-grid-export-progress',
  'ae-grid-group',
  'ae-grid-expand',
  'ae-grid-cell-edit',
  'ae-grid-detail-toggle',
  'ae-grid-rows-request',
  'ae-grid-filter-values-request',
  'ae-grid-pivot',
  'ae-grid-status-change',
  'ae-grid-context-menu',
  'ae-grid-context-menu-action',
  'ae-grid-find',
  'ae-grid-note-change',
  'ae-grid-editor-options-request',
  'ae-grid-pending-change',
  'ae-grid-edits-commit',
  'ae-grid-cell-action',
  'ae-grid-fill',
  'ae-grid-aggregate-change',
  'ae-grid-formula-issues',
  // Server slice
  'ae-grid-rows-cancel',
  'ae-grid-page-change',
  // charts slice
  'ae-grid-chart-change',
  'ae-grid-chart-render',
];

interface Config {
  kind: 'grid' | 'fields';
  field: string;
  columns: unknown[];
  rowId: string;
  fields: Array<{ field: string; label: string | null }>;
  height: number | null;
  maxHeight: number;
  /** Server slice: the content is asked for when the detail is opened; details kept. */
  remote: boolean;
  cache: number;
}

interface Entry {
  /** Where the row is: its index in `source`, valid while the grid's source is that one. */
  source: RowSource | null;
  index: number;
  /** View of the nested grid, saved when its element was let go. */
  view: unknown;
}

interface Live {
  region: HTMLElement;
  content: HTMLElement;
  /**
   * A list of fields: write the values of the row (by its source index now) again. Absent for
   * content that keeps itself up to date (a nested grid) or has no values of the row.
   */
  update?: (index: number) => void;
  /** `contentVersion` the values were written for. */
  version: number;
  /** What the detail was built from: the row's data object, and the source that gave it. */
  row: Record<string, unknown> | null;
  source: RowSource;
}

interface Resolved {
  view: RowView;
  source: RowSource;
  version: number;
  rowHeight: number;
  count: number;
  at: number[];
  extra: number[];
  /** View index and detail height by row id. */
  byId: Map<AeGridRowId, { at: number; extra: number }>;
  metrics: RowMetrics | null;
}

export interface DetailLayer extends GridLayer {
  /** The validated `detail` setting, or null. */
  readonly config: AeGridDetail | null;
  configure(input: unknown): void;
  /** Open or close the detail of a row. Returns whether anything changed. */
  setExpanded(rowId: unknown, expanded: boolean, source: AeGridChangeSource): boolean;
  isExpanded(rowId: unknown): boolean;
  /** The content of an open, rendered detail. */
  element(rowId: unknown): HTMLElement | null;
  /** The grid's messages changed: the open details are built again with the new texts. */
  retext(): void;
  // ---- server slice
  /** How a detail that a server delivers is asked for (the remote layer's side requests). */
  bindRequester(requester: DetailRequester): void;
  /** Read details of the server again: one row's, or all that are kept. */
  refresh(rowId?: unknown): void;
  /**
   * The grid has a new source in which rows of the old one are at other indices (`moved`: source
   * index before to source index after, -1 for a row that left): it moved a row, or rows came or
   * went by a drop. Rows with ids of their own are found by them; where a row's id is its index,
   * the open details go with their rows to the new indices, and the detail of a row that left
   * is closed.
   */
  rowsMoved(moved: (sourceIndex: number) => number): void;
}

function isId(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pixels(value: unknown, fallback: number | null, what: string): number | null {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    warn(`${what} must be a number and was ignored`);
    return fallback;
  }
  const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(value)));
  if (next !== value) warn(`${what} ${value} was clamped to ${next}`);
  return next;
}

function normalize(input: unknown): Config | null {
  if (input === null || input === undefined || input === false) return null;
  if (!isObject(input)) {
    warn('detail must be an object such as { field, columns } and was ignored');
    return null;
  }
  const config: Config = {
    kind: 'grid',
    field: '',
    columns: [],
    rowId: typeof input.rowId === 'string' ? input.rowId.slice(0, MAX_TEXT) : '',
    fields: [],
    height: pixels(input.height, null, 'detail.height'),
    maxHeight: pixels(input.maxHeight, DEFAULT_MAX_HEIGHT, 'detail.maxHeight') as number,
    remote: input.remote === true,
    cache: DEFAULT_DETAIL_CACHE,
  };
  if (input.remote !== undefined && input.remote !== null && typeof input.remote !== 'boolean') {
    warn('detail.remote must be a boolean and was ignored');
  }
  const cache = input.remoteCache;
  if (cache !== undefined && cache !== null) {
    if (typeof cache === 'number' && Number.isFinite(cache)) {
      config.cache = Math.min(MAX_DETAIL_CACHE, Math.max(1, Math.round(cache)));
      if (config.cache !== cache) {
        warn(`detail.remoteCache ${cache} was clamped to ${config.cache}`);
      }
    } else warn(`detail.remoteCache must be a number; using ${DEFAULT_DETAIL_CACHE}`);
  }
  if (input.template !== undefined) {
    if (input.template !== 'keyValue') {
      warn(`detail.template ${describe(input.template)} is not known; "keyValue" is`);
      return null;
    }
    config.kind = 'fields';
    const list = Array.isArray(input.fields) ? (input.fields as unknown[]) : [];
    if (list.length > MAX_FIELDS) warn(`detail.fields: only the first ${MAX_FIELDS} are shown`);
    for (const raw of list.slice(0, MAX_FIELDS)) {
      const field = typeof raw === 'string' ? raw : isObject(raw) ? raw.field : undefined;
      if (typeof field !== 'string' || field === '') {
        warn(`detail.fields: ${describe(raw)} is not a field and was ignored`);
        continue;
      }
      const label = isObject(raw) && typeof raw.label === 'string' ? raw.label : null;
      config.fields.push({
        field: field.slice(0, MAX_TEXT),
        label: label === null ? null : label.slice(0, MAX_TEXT),
      });
    }
    if (config.fields.length === 0) {
      warn('detail with template "keyValue" needs fields and was ignored');
      return null;
    }
    return config;
  }
  // Server slice: the rows of a detail the server delivers are not a field of the row.
  const fieldless = config.remote && (input.field === undefined || input.field === null);
  if (
    (!fieldless && (typeof input.field !== 'string' || input.field === '')) ||
    !Array.isArray(input.columns)
  ) {
    warn('detail needs { field, columns } or { template: "keyValue", fields } and was ignored');
    return null;
  }
  config.field = fieldless ? '' : (input.field as string).slice(0, MAX_TEXT);
  config.columns = input.columns as unknown[];
  return config;
}

function publicConfig(config: Config): AeGridDetail {
  const out: AeGridDetail = { maxHeight: config.maxHeight };
  if (config.height !== null) out.height = config.height;
  if (config.remote) {
    out.remote = true;
    out.remoteCache = config.cache;
  }
  if (config.kind === 'fields') {
    out.template = 'keyValue';
    out.fields = config.fields.map((entry) =>
      entry.label === null ? entry.field : { field: entry.field, label: entry.label },
    );
  } else {
    if (config.field) out.field = config.field;
    out.columns = config.columns as AeGridDetail['columns'];
    if (config.rowId) out.rowId = config.rowId;
  }
  return out;
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function detailLayer(): DetailLayer {
  let host: GridHost | null = null;
  let config: Config | null = null;
  /** Bumps when `config` is replaced: details built for the old one are rebuilt. */
  let configTick = 0;
  let builtTick = 0;
  /** Rows whose detail is open, oldest first. */
  const expanded = new Map<AeGridRowId, Entry>();
  let version = 0;
  let resolved: Resolved | null = null;
  /** Details that are in the DOM, by row id. */
  const live = new Map<AeGridRowId, Live>();
  let serial = 0;
  let listening: HTMLElement | null = null;
  // Server slice: details a server delivers (see internal/detail-remote.ts).
  let requester: DetailRequester | null = null;
  /** The detail that gets the focus when it is built again (its state changed while it had it). */
  let focusNext: AeGridRowId | null = null;
  /** Details that were closed because their rows left the data; told after the paint. */
  const closed: AeGridRowId[] = [];
  const drawn = (id: AeGridRowId): boolean => live.has(id);
  const loader = new DetailLoader(
    () => requester,
    (id, state) => remoteChanged(id, state),
    () => (host ? host.msg('remoteNoRows') : ''),
  );

  /** A detail arrived or failed: it is built again, with its new height. */
  function remoteChanged(id: AeGridRowId, state: DetailState): void {
    const h = host;
    if (!h || !expanded.has(id)) return;
    remoteRedraw(id);
    announce(
      state.state === 'loaded'
        ? h.msg('detailLoaded')
        : state.state === 'error' && state.message
          ? h.msg('detailErrorWith', { message: state.message })
          : h.msg('detailError'),
    );
  }

  /** The rows of a detail a server delivers; null while they are not here. */
  function remoteRows(id: AeGridRowId): Array<Record<string, unknown>> | null {
    const state = loader.peek(id);
    return state && state.state === 'loaded' ? state.rows : null;
  }

  // ---------------------------------------------------------------- geometry

  /** Height of a row's detail, from the setting and the row's data. Never measured. */
  function detailHeight(c: Config, source: RowSource, index: number): number {
    if (c.height !== null) return c.height;
    let content: number;
    // Server slice: until its content is here a detail is as tall as its message.
    const served = c.remote ? remoteRows(source.rowId(index)) : null;
    if (c.remote && !served) return REMOTE_PENDING;
    if (c.kind === 'grid') {
      const rows = served ?? source.row(index)?.[c.field];
      const count = Array.isArray(rows) ? rows.length : 0;
      content = NESTED_HEADER + (count > 0 ? count * NESTED_ROW : NESTED_EMPTY) + 2;
    } else {
      content = c.fields.length * FIELD_ROW;
    }
    return Math.min(c.maxHeight, Math.max(MIN_HEIGHT, content + 2 * PADDING + 1));
  }

  /** Where the rows with an open detail are in the view, and how tall their details are. */
  function resolve(c: Config, view: RowView, source: RowSource): Resolved['byId'] {
    const wanted: Array<{ id: AeGridRowId; index: number }> = [];
    let gone: AeGridRowId[] | null = null;
    for (const [id, entry] of expanded) {
      let index = entry.source === source ? entry.index : -1;
      // Server-side rows can come back in another order: the row at the index must still be it.
      if (index >= 0 && source.isLoaded(index) && source.rowId(index) !== id) index = -1;
      if (index < 0) {
        index = source.indexOfId(id);
        if (index < 0) {
          // The row was in the data and is not any more: its detail is closed. A row that has
          // not been seen yet (a view applied before the data) waits for its row, and so does
          // a row of a server, which may only not be loaded.
          if (entry.source !== null && source.loadedCount === undefined) (gone ??= []).push(id);
          continue;
        }
        entry.source = source;
        entry.index = index;
      }
      if (source.isLoaded(index)) wanted.push({ id, index });
    }
    if (gone) {
      for (const id of gone) {
        expanded.delete(id);
        if (c.remote) loader.release(id);
        closed.push(id);
      }
    }
    const byId: Resolved['byId'] = new Map();
    const place = (id: AeGridRowId, index: number, at: number): void => {
      if (at >= 0) byId.set(id, { at, extra: detailHeight(c, source, index) });
    };
    // Server-side views find a row's place at once; there, and for a few rows, ask row by row.
    if (wanted.length <= LOOKUP_EACH || view.loadedSpans !== undefined) {
      for (const { id, index } of wanted) place(id, index, view.viewIndexOf(index));
      return byId;
    }
    // Many open details: one pass over the view instead of one search per row.
    const bySource = new Map<number, AeGridRowId>();
    for (const { id, index } of wanted) bySource.set(index, id);
    const count = view.rowCount;
    for (let i = 0, left = bySource.size; i < count && left > 0; i++) {
      const index = view.sourceAt(i);
      const id = index >= 0 ? bySource.get(index) : undefined;
      if (id === undefined) continue;
      place(id, index, i);
      left--;
    }
    return byId;
  }

  function rowMetrics(view: RowView, source: RowSource, rowHeight: number): RowMetrics | null {
    const c = config;
    if (!c || expanded.size === 0) {
      resolved = null;
      return null;
    }
    const count = view.rowCount;
    const old = resolved;
    // With server-side rows the same view gains and loses rows; looking them up there is cheap.
    const fresh =
      old !== null &&
      old.view === view &&
      old.source === source &&
      old.version === version &&
      old.rowHeight === rowHeight &&
      old.count === count &&
      view.loadedSpans === undefined;
    if (old && fresh) return old.metrics;
    const byId = resolve(c, view, source);
    const rows = [...byId.values()].sort((a, b) => a.at - b.at);
    const at = rows.map((entry) => entry.at);
    const extra = rows.map((entry) => entry.extra);
    const same =
      old !== null &&
      old.rowHeight === rowHeight &&
      old.count === count &&
      sameNumbers(old.at, at) &&
      sameNumbers(old.extra, extra);
    resolved = {
      view,
      source,
      version,
      rowHeight,
      count,
      at,
      extra,
      byId,
      // The same object while nothing moved: a new one is a geometry change.
      metrics:
        old && same
          ? old.metrics
          : at.length > 0
            ? new SparseRowMetrics(count, rowHeight, at, extra)
            : null,
    };
    return resolved.metrics;
  }

  // ---------------------------------------------------------------- rows

  /** The row at a view index, when it can have a detail: a loaded data row. */
  function masterAt(h: GridHost, row: number): { id: AeGridRowId; index: number } | null {
    const view = h.view;
    if (!(row >= 0) || row >= view.rowCount || view.kindAt(row) !== ROW_DATA) return null;
    const index = view.sourceAt(row);
    if (index < 0 || !h.source.isLoaded(index)) return null;
    return { id: h.source.rowId(index), index };
  }

  function rowIndexOfElement(h: GridHost, el: Element | null): number {
    const rowEl = el?.closest('[role="row"]');
    if (!rowEl || rowEl.parentElement !== h.body) return -1;
    return h.viewIndexOf(rowEl);
  }

  /** View index of a row by id, -1 when it is not displayed. */
  function rowIndexOfId(h: GridHost, id: AeGridRowId): number {
    const known = resolved?.byId.get(id);
    if (known) return known.at;
    const entry = expanded.get(id);
    const index = entry && entry.source === h.source ? entry.index : h.source.indexOfId(id);
    return index >= 0 ? h.view.viewIndexOf(index) : -1;
  }

  function setExpanded(
    id: unknown,
    on: boolean,
    source: AeGridChangeSource,
    at?: { index: number; row: number },
  ): boolean {
    if (!config || !isId(id) || expanded.has(id) === on) return false;
    const h = host;
    let rowIndex = at ? at.row : -1;
    if (!on && h && !at) rowIndex = rowIndexOfId(h, id);
    if (on) {
      if (expanded.size >= MAX_DETAIL_EXPANDED) {
        expanded.delete(expanded.keys().next().value as AeGridRowId);
        warn(`more than ${MAX_DETAIL_EXPANDED} details are open; the oldest was closed`);
      }
      expanded.set(id, {
        source: at && h ? h.source : null,
        index: at ? at.index : -1,
        view: null,
      });
    } else {
      expanded.delete(id);
      // Server slice: nobody waits for a detail that was closed.
      if (config.remote) loader.release(id);
    }
    version++;
    if (!h) return true;
    h.repaint();
    if (on && !at) rowIndex = rowIndexOfId(h, id);
    if (on && source === 'user' && rowIndex >= 0) {
      // Bring the detail into view, as far as the row itself can stay in view.
      const top = h.metrics.top(rowIndex);
      const over = top + h.metrics.height(rowIndex) - (h.virtualTop + h.bodyHeight);
      if (over > 0) h.scrollBy(0, Math.min(over, top - h.virtualTop));
    }
    h.viewChanged('detail', source);
    const detail: AeGridDetailToggleEventDetail = { rowId: id, rowIndex, expanded: on, source };
    h.emit('ae-grid-detail-toggle', detail);
    // Server slice: a detail that is still on its way says so.
    const waits = on && config.remote && remoteRows(id) === null;
    announce(h.msg(waits ? 'detailLoading' : on ? 'detailShown' : 'detailHidden'));
    return true;
  }

  // ---------------------------------------------------------------- the detail elements

  /**
   * The text of one line of a field list. A field that names a column shows what the cell of that
   * column shows as text (`index` is the row in the grid's own rows): the column may read another
   * field, be calculated from other columns, or have a staged value. `index` is -1 for a row
   * that a server delivered for the detail alone; its fields are read as they are.
   */
  function valueText(
    h: GridHost,
    row: Record<string, unknown> | null,
    field: string,
    index: number,
  ): string {
    const col = h.column(field);
    let text: string;
    if (col && index >= 0) text = h.text(index, col);
    else {
      const value = row?.[field];
      if (value === null || value === undefined) return '';
      if (col) text = h.format(value, col);
      else text = plainText(value);
    }
    return text.length > MAX_VALUE_TEXT ? `${text.slice(0, MAX_VALUE_TEXT)}…` : text;
  }

  function plainText(value: unknown): string {
    let text: string;
    if (typeof value === 'object') {
      try {
        text = JSON.stringify(value) ?? '';
      } catch {
        text = '';
      }
    } else text = String(value);
    return text;
  }

  /** Focus went into a detail: its row becomes the active row, which keeps it rendered. */
  function entered(region: HTMLElement): void {
    const h = host;
    if (!h) return;
    const row = rowIndexOfElement(h, region);
    const active = h.active;
    if (row < 0 || (active && active.row === row && active.col.col.id === DETAIL_COLUMN_ID)) return;
    h.setActive(row, DETAIL_COLUMN_ID, false, false);
  }

  /** Escape or F6 inside a detail: back to the toggle cell of its row. */
  function leave(region: HTMLElement): void {
    const h = host;
    if (!h) return;
    const row = rowIndexOfElement(h, region);
    if (row >= 0) h.setActive(row, DETAIL_COLUMN_ID, true);
  }

  function create(h: GridHost, c: Config, id: AeGridRowId, index: number): Live {
    const region = document.createElement('div');
    region.className = 'detail';
    region.setAttribute('part', 'detail');
    region.setAttribute('role', 'group');
    region.setAttribute('aria-label', h.msg('detailLabel'));
    region.id = `ae-grid-detail-${++serial}`;
    let row = h.source.row(index);
    let content: HTMLElement;
    let update: Live['update'];
    // Server slice: the content comes from the server; until it is here the detail says so.
    const state = c.remote ? loader.get(id, drawn) : null;
    const served = state && state.state === 'loaded' ? state.rows : null;
    if (served && c.kind === 'fields') row = served[0] ?? {};
    if (state && state.state !== 'loaded') {
      content = document.createElement('div');
      if (state.state === 'loading') {
        region.setAttribute('aria-busy', 'true');
        content.className = 'detail-loading';
        content.setAttribute('part', 'detail-loading');
        content.textContent = h.msg('detailLoading');
      } else {
        content.className = 'detail-error';
        content.setAttribute('part', 'detail-error');
        const text = document.createElement('span');
        text.textContent = state.message
          ? h.msg('detailErrorWith', { message: state.message })
          : h.msg('detailError');
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'detail-retry';
        retry.setAttribute('part', 'detail-retry');
        retry.textContent = h.msg('detailRetry');
        retry.addEventListener('click', () => {
          if (!expanded.has(id)) return;
          loader.reload(id, drawn);
          announce(h.msg('detailLoading'));
          remoteRedraw(id);
        });
        content.append(text, retry);
      }
    } else if (c.kind === 'grid') {
      // The same element as the grid itself, so a detail is a full grid: windowed, sortable,
      // with its own keyboard handling.
      const nested = document.createElement(h.element.localName) as HTMLElement &
        Record<string, unknown>;
      nested.className = 'detail-grid';
      nested.setAttribute('part', 'detail-grid');
      nested.setAttribute('aria-label', h.msg('detailLabel'));
      const rows = served ?? row?.[c.field];
      const outer = h.element as HTMLElement & Record<string, unknown>;
      const locale = outer.locale;
      if (typeof locale === 'string' && locale) nested.locale = locale;
      // The nested grid speaks with the same messages.
      const messages = outer.messages;
      if (messages && typeof messages === 'object') nested.messages = messages;
      // It also follows the outer grid in what leaves it and in who writes: the clipboard options
      // (the formula guard among them), what counts as empty, the edit mode, and whether custom
      // cell renderers may run. Taken when the detail is built; the element is the page's to
      // change afterwards (`getDetailElement()`).
      const options = outer.clipboardOptions;
      if (options && typeof options === 'object') nested.clipboardOptions = options;
      if (outer.emptyValues === 'sql') nested.emptyValues = 'sql';
      if (outer.editMode === 'apply') nested.editMode = 'apply';
      if (outer.allowCustomCells === true) nested.allowCustomCells = true;
      // Components slice: the page's other switches for registered components, likewise.
      inheritComponents(h.element, nested);
      nested.columns = c.columns;
      if (c.rowId) nested.rowId = c.rowId;
      nested.data = Array.isArray(rows) ? rows : [];
      const saved = expanded.get(id)?.view;
      if (saved) nested.view = saved;
      content = nested;
    } else {
      const list = document.createElement('dl');
      list.className = 'detail-fields';
      list.setAttribute('part', 'detail-fields');
      const values: HTMLElement[] = [];
      for (const entry of c.fields) {
        const label = document.createElement('dt');
        label.setAttribute('part', 'detail-label');
        label.textContent = entry.label ?? h.column(entry.field)?.header ?? entry.field;
        const value = document.createElement('dd');
        value.setAttribute('part', 'detail-value');
        values.push(value);
        list.append(label, value);
      }
      // The values are those of the row as the grid shows it now: an edit, a calculated column
      // that is computed later, a new format or locale write them again, in the same elements.
      const own = !served;
      const fixed = row;
      update = (at) => {
        const now = own ? h.source.row(at) : fixed;
        for (let i = 0; i < values.length; i++) {
          const text = valueText(h, now, c.fields[i].field, own ? at : -1);
          if (values[i].textContent !== text) values[i].textContent = text;
        }
      };
      update(index);
      // Text only: the region itself takes focus so that it can be read and scrolled.
      region.tabIndex = 0;
      content = list;
    }
    region.appendChild(content);
    const stop = (event: Event): void => event.stopPropagation();
    for (const type of CONTAINED) region.addEventListener(type, stop);
    region.addEventListener('keydown', (event) => {
      const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (!event.defaultPrevented && plain && (event.key === 'Escape' || event.key === 'F6')) {
        event.preventDefault();
        leave(region);
      }
      // The outer grid would move its own active cell.
      event.stopPropagation();
    });
    region.addEventListener('focusin', () => entered(region));
    return {
      region,
      content,
      update,
      version: h.contentVersion,
      row: h.source.row(index),
      source: h.source,
    };
  }

  /** Whether focus is inside a detail. */
  function holdsFocus(h: GridHost, region: HTMLElement): boolean {
    const focused = (h.element.shadowRoot as ShadowRoot | null)?.activeElement ?? null;
    return focused !== null && region.contains(focused);
  }

  /** Let go of a detail's elements; the nested grid's view is kept for when it is shown again. */
  function destroy(id: AeGridRowId, entry: Live): void {
    live.delete(id);
    const saved = expanded.get(id);
    if (saved && config && config.kind === 'grid') {
      try {
        saved.view = (entry.content as HTMLElement & { view?: unknown }).view ?? null;
      } catch {
        saved.view = null;
      }
    }
    entry.region.remove();
  }

  function focusInto(id: AeGridRowId): void {
    const entry = live.get(id);
    if (!entry) return;
    // Server slice: a detail that is on its way or failed has its message, or Retry, to focus.
    const retry = entry.content.querySelector<HTMLElement>('.detail-retry');
    if (retry) {
      retry.focus({ preventScroll: true });
      return;
    }
    if (entry.content.classList.contains('detail-loading')) {
      entry.region.tabIndex = -1;
      entry.region.focus({ preventScroll: true });
      return;
    }
    const content = entry.content as HTMLElement & { whenIdle?: () => Promise<void> };
    if (config && config.kind === 'grid' && typeof content.whenIdle === 'function') {
      // The nested grid may not have rendered yet.
      void content.whenIdle().then(() => {
        if (live.get(id) === entry) content.focus();
      });
    } else {
      entry.region.focus({ preventScroll: true });
    }
  }

  function createButton(): HTMLElement {
    const button = document.createElement('span');
    button.className = 'detail-toggle';
    button.setAttribute('part', 'detail-toggle');
    button.setAttribute('role', 'button');
    button.setAttribute('aria-label', (host as GridHost).msg('detailLabel'));
    button.setAttribute('aria-expanded', 'false');
    return button;
  }

  /**
   * Bring the detail column's cells in line with the rows that are rendered. Row elements are
   * recycled, so this runs after every paint over the (bounded) rendered rows and writes only
   * what differs.
   */
  function sync(): void {
    const h = host;
    if (!h) return;
    const c = config;
    // A grid that was taken out of the document and put back has lost its listener.
    if (listening !== h.body) {
      h.body.addEventListener('click', onClick);
      listening = h.body;
    }
    if (builtTick !== configTick) {
      builtTick = configTick;
      for (const [id, entry] of live) destroy(id, entry);
    }
    const laid = h.layout.byId.get(DETAIL_COLUMN_ID);
    if (!c || !laid) {
      for (const [id, entry] of live) destroy(id, entry);
      return;
    }
    const width = `${h.viewportWidth}px`;
    if (h.body.style.getPropertyValue('--_dw') !== width) {
      h.body.style.setProperty('--_dw', width);
    }
    const offset = `${laid.x}px`;
    if (h.body.style.getPropertyValue('--_dx') !== offset) {
      h.body.style.setProperty('--_dx', offset);
    }
    const seen = new Set<AeGridRowId>();
    let refocus: AeGridRowId | null = null;
    for (const child of h.body.children) {
      if (child.getAttribute('role') !== 'row') continue;
      const rowEl = child as HTMLElement;
      const row = h.viewIndexOf(rowEl);
      const master = masterAt(h, row);
      const cell = master ? h.cellElement(row, DETAIL_COLUMN_ID) : null;
      const info = master && cell ? resolved?.byId.get(master.id) : undefined;
      const open = !!master && !!cell && expanded.has(master.id) && info !== undefined;
      if (rowEl.classList.contains('detail-open') !== open) {
        rowEl.classList.toggle('detail-open', open);
      }
      if (!cell || cell.parentElement !== rowEl) continue;
      let button = cell.firstElementChild as HTMLElement | null;
      if (!button || !button.classList.contains('detail-toggle')) {
        button = createButton();
        cell.prepend(button);
      }
      // A row that is not loaded, or is not a data row, has nothing to open.
      if (button.hidden !== !master) button.hidden = !master;
      const state = open ? 'true' : 'false';
      if (button.getAttribute('aria-expanded') !== state) {
        button.setAttribute('aria-expanded', state);
      }
      let entry = open && master ? live.get(master.id) : undefined;
      if (entry && master && entry.region.parentElement !== cell) {
        // The row is drawn by another element now. A nested grid that left the document has
        // shut down, so it is built again (with its saved view) instead of being moved.
        if (holdsFocus(h, entry.region)) refocus = master.id;
        destroy(master.id, entry);
        entry = undefined;
      }
      if (entry && master && entry.source !== h.source) {
        // New data. The detail stays when its row is the same object as before (an array of
        // rows that was assigned again); it is built again from what the row holds now when
        // the object is another one: new data under the same id, or, where a row's id is its
        // index, another row at that index. Rows a source makes on demand are always new.
        const now = h.source.row(master.index);
        if (now === entry.row) entry.source = h.source;
        else {
          if (holdsFocus(h, entry.region)) refocus = master.id;
          destroy(master.id, entry);
          entry = undefined;
        }
      }
      // Whatever else is in the cell is the detail of the row this element drew before.
      for (let el = button.nextElementSibling; el;) {
        const next = el.nextElementSibling;
        if (el.classList.contains('detail') && (!entry || el !== entry.region)) el.remove();
        el = next;
      }
      if (!open || !master || !info) {
        button.removeAttribute('aria-controls');
        continue;
      }
      seen.add(master.id);
      if (!entry) {
        entry = create(h, c, master.id, master.index);
        live.set(master.id, entry);
        cell.appendChild(entry.region);
      }
      if (entry.update && entry.version !== h.contentVersion) {
        entry.version = h.contentVersion;
        entry.update(master.index);
      }
      const height = `${info.extra}px`;
      if (entry.region.style.height !== height) entry.region.style.height = height;
      if (button.getAttribute('aria-controls') !== entry.region.id) {
        button.setAttribute('aria-controls', entry.region.id);
      }
    }
    for (const [id, entry] of live) if (!seen.has(id)) destroy(id, entry);
    if (refocus !== null) focusInto(refocus);
    if (closed.length > 0) {
      const ids = closed.splice(0);
      h.viewChanged('detail', 'api');
      for (const id of ids) {
        const detail: AeGridDetailToggleEventDetail = {
          rowId: id,
          rowIndex: -1,
          expanded: false,
          source: 'api',
        };
        h.emit('ae-grid-detail-toggle', detail);
      }
    }
    // Server slice: a detail that had the focus when its content arrived keeps it.
    if (focusNext !== null) {
      const id = focusNext;
      focusNext = null;
      if (live.has(id)) focusInto(id);
    }
  }

  /** Server slice: the state of a detail changed: it is built again, with its new height. */
  function remoteRedraw(id: AeGridRowId): void {
    const h = host;
    const entry = live.get(id);
    if (!h) return;
    if (entry) {
      if (holdsFocus(h, entry.region)) focusNext = id;
      destroy(id, entry);
    }
    version++;
    h.repaint();
  }

  /** A click on a toggle. The press before it made the cell active; the click itself is not a click on the row. */
  const onClick = (event: MouseEvent): void => {
    const h = host;
    const target = event.composedPath()[0];
    if (!h || !(target instanceof HTMLElement) || !target.classList.contains('detail-toggle')) {
      return;
    }
    event.stopPropagation();
    const row = rowIndexOfElement(h, target);
    const master = masterAt(h, row);
    if (!master) return;
    setExpanded(master.id, !expanded.has(master.id), 'user', { index: master.index, row });
  };

  return {
    name: 'detail',

    connect(h) {
      host = h;
      h.body.addEventListener('click', onClick);
      listening = h.body;
    },

    disconnect() {
      listening?.removeEventListener('click', onClick);
      listening = null;
      // Nested grids shut down with the grid; they are built again when it comes back.
      for (const [id, entry] of live) destroy(id, entry);
    },

    get config() {
      return config ? publicConfig(config) : null;
    },

    retext() {
      configTick++;
    },

    configure(input) {
      config = normalize(input);
      configTick++;
      version++;
      for (const entry of expanded.values()) entry.view = null;
      // Server slice: what was loaded belongs to the old setting.
      loader.clear();
      loader.limit = config ? config.cache : DEFAULT_DETAIL_CACHE;
    },

    bindRequester(next) {
      requester = next;
    },

    refresh(rowId) {
      if (!config || !config.remote) return;
      const ids = rowId === undefined ? loader.ids() : isId(rowId) ? [rowId] : [];
      for (const id of ids) {
        // A detail that is drawn is read again now; the others when they are shown.
        if (live.has(id) && expanded.has(id)) {
          loader.reload(id, drawn);
          remoteRedraw(id);
        } else loader.release(id, true);
      }
    },

    setExpanded(id, on, source) {
      return setExpanded(id, on, source);
    },

    rowsMoved(moved) {
      const h = host;
      if (!h || expanded.size === 0 || h.source.idField !== '') return;
      const next = new Map<AeGridRowId, Entry>();
      for (const [id, entry] of expanded) {
        const to = typeof id === 'number' ? moved(id) : id;
        if (to !== id) {
          // The detail goes with its row; what is drawn for the old index is let go first, so
          // that a nested grid's view is kept with the row.
          const drawnNow = live.get(id);
          if (drawnNow) destroy(id, drawnNow);
          if (config && config.remote) loader.release(id);
        }
        if (typeof to === 'number' && to < 0) {
          // Its row left the data.
          closed.push(id);
          continue;
        }
        entry.source = null;
        entry.index = -1;
        next.set(to, entry);
      }
      expanded.clear();
      for (const [id, entry] of next) expanded.set(id, entry);
      version++;
    },

    isExpanded(id) {
      return config !== null && isId(id) && expanded.has(id);
    },

    element(id) {
      return isId(id) ? (live.get(id)?.content ?? null) : null;
    },

    rowMetrics,

    viewState() {
      return config && expanded.size > 0 ? { detailExpanded: [...expanded.keys()] } : {};
    },

    applyView(view) {
      const raw = view.detailExpanded;
      const ids: AeGridRowId[] = [];
      if (Array.isArray(raw)) {
        if (raw.length > MAX_DETAIL_EXPANDED) {
          warn(`view.detailExpanded: only the first ${MAX_DETAIL_EXPANDED} rows are opened`);
        }
        for (const id of raw.slice(0, MAX_DETAIL_EXPANDED) as unknown[]) {
          if (isId(id)) ids.push(id);
          else warn(`view.detailExpanded: ${describe(id)} is not a row id and was ignored`);
        }
      } else if (raw !== undefined && raw !== null) {
        warn('view.detailExpanded must be an array of row ids and was ignored');
      }
      const before = new Map(expanded);
      expanded.clear();
      for (const id of ids) {
        if (!expanded.has(id))
          expanded.set(id, before.get(id) ?? { source: null, index: -1, view: null });
      }
      version++;
      return false;
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      const h = host;
      if (!h || !config || !active || active.col.col.special !== 'detail') return false;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      const key = event.key;
      if (key !== 'Enter' && key !== ' ' && key !== 'F2') return false;
      const master = masterAt(h, active.row);
      if (!master) return false;
      const at = { index: master.index, row: active.row };
      const open = expanded.has(master.id);
      if (key === 'F2') {
        // Into the detail, opening it first if need be. Escape or F6 leads back here.
        if (!open) setExpanded(master.id, true, 'user', at);
        focusInto(master.id);
        return true;
      }
      setExpanded(master.id, !open, 'user', at);
      return true;
    },

    afterPaint() {
      sync();
    },
  };
}
