/**
 * Server-side rows: the layer behind `grid.remote`.
 *
 * The grid never holds all rows. A `RemoteStore` is the `RowSource` of one server view (one
 * combination of sort, filters and quick filter): a source index is the row's position in that
 * view, rows live in blocks, and `isLoaded()` is false for a row whose block is not here. The
 * layer asks for the blocks under the rendered window with `ae-grid-rows-request`, the page
 * answers through `provideRows()` / `failRows()`, and a bounded number of blocks is kept.
 *
 * A new server view (the sort or a filter changed, `refreshRows()`) is a new store, so everything
 * that ties state to the identity of the source (an open editor, the undo history) lets go of it.
 */
import { announce } from './announce.js';
import type {
  CellRef,
  Col,
  DistinctOptions,
  DistinctValues,
  GridHost,
  GridLayer,
  PipelineQuery,
  RenderWindow,
  RowSource,
  RowView,
} from './contracts.js';
import { ROW_DATA, ROW_REMOTE_ERROR } from './contracts.js';
import { toEpoch } from './format.js';
import { readPath, writeRowField } from './row-source.js';
import { SelectionModel } from './selection.js';
import { warn } from './warn.js';
import type {
  AeGridAdvancedFilter,
  AeGridFilterValuesRequestEventDetail,
  AeGridFilters,
  AeGridRemote,
  AeGridRowFilter,
  AeGridRowFilterInfo,
  AeGridRowId,
  AeGridRowsRequestEventDetail,
  AeGridSortItem,
} from '../types.js';

/** Largest declared row count. */
export const MAX_REMOTE_ROWS = 0xffffffff;
const DEFAULT_BLOCK_SIZE = 100;
const DEFAULT_MAX_BLOCKS = 50;
const DEFAULT_DEBOUNCE = 60;
/** How long a rows request may stay unanswered before its rows are shown as failed. */
const DEFAULT_TIMEOUT = 30_000;
/**
 * Failures the grid itself reports: a block remembers which, and the text is the message of that
 * key when the row is drawn (so it follows `grid.messages`).
 */
const TIMEOUT_MESSAGE = '\u0000remoteTimeout';
const NO_ROWS_MESSAGE = '\u0000remoteNoRows';
const MAX_MESSAGE = 300;
/** Unanswered requests for filter values are given up after this long (ms). */
const VALUES_TIMEOUT = 30_000;
const MAX_VALUE_REQUESTS = 16;
/**
 * Source indices from here on are not rows: they address the values of the last filter-value
 * answers, so the filter panel can format a label through `host.text()` like any cell.
 */
const LABEL_BASE = 2 ** 40;
const MAX_LABELS = 50_000;

const LOADING = 0;
const LOADED = 1;
const FAILED = 2;

type Row = Record<string, unknown>;

interface Block {
  state: 0 | 1 | 2;
  rows: Array<Row | null>;
  message: string;
  /** The request whose answer this block waits for (while loading). */
  requestId: number;
}

interface Config {
  rowCount: number | null;
  blockSize: number;
  maxBlocks: number;
  debounce: number;
  timeout: number;
}

/** The part of the view the server is responsible for. */
interface QueryState {
  sort: AeGridSortItem[];
  filters: AeGridFilters;
  quickFilter: string;
  /** The advanced filter, when one is set: the server applies it like the column filters. */
  advancedFilter?: AeGridAdvancedFilter;
  /** The row filter, when one is set: its mode and size (the page has the ids). */
  rowFilter?: AeGridRowFilterInfo;
  /** Changes with every assignment of `rowFilter`, so another list is another server view. */
  rowFilterSerial?: number;
}

/** What the layer reads on the element besides `remote`. */
interface RemoteGrid {
  advancedFilter?: AeGridAdvancedFilter | null;
  rowFilter?: AeGridRowFilter | null;
}

/** The filters of a server view, as the two request events carry them. */
function requestFilters(state: QueryState): {
  filters: AeGridFilters;
  quickFilter: string;
  advancedFilter?: AeGridAdvancedFilter;
  rowFilter?: AeGridRowFilterInfo;
} {
  const out: ReturnType<typeof requestFilters> = {
    filters: copy(state.filters),
    quickFilter: state.quickFilter,
  };
  // Left out when unset, as in `ae-grid-filter`.
  if (state.advancedFilter) out.advancedFilter = copy(state.advancedFilter);
  if (state.rowFilter) out.rowFilter = { ...state.rowFilter };
  return out;
}

const NO_ROWS: Array<Row | null> = [];

function isId(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && value === value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A JSON copy; big integers (operands of exact number filters) travel as digits. */
function copy<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, entry: unknown) =>
      typeof entry === 'bigint' ? String(entry) : entry,
    ),
  ) as T;
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
  what: string,
): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    warn(`${what} must be a number; using ${fallback}`);
    return fallback;
  }
  const next = Math.min(max, Math.max(min, Math.round(value)));
  if (next !== value) warn(`${what} ${value} was clamped to ${next}`);
  return next;
}

/** A row count as a server or the page may state it, or null when it is not one. */
function countOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(MAX_REMOTE_ROWS, Math.floor(value));
}

function normalize(input: unknown): Config | null {
  if (input === null || input === undefined || input === false) return null;
  if (!isObject(input)) {
    warn('remote must be an object such as { rowCount: 1000 } and was ignored');
    return null;
  }
  let rowCount: number | null = null;
  if (input.rowCount !== undefined && input.rowCount !== null) {
    rowCount = countOf(input.rowCount);
    if (rowCount === null) {
      warn('remote.rowCount must be a non-negative number; the number of rows is taken as unknown');
    } else if (rowCount !== input.rowCount) {
      warn(`remote.rowCount ${String(input.rowCount)} was clamped to ${rowCount}`);
    }
  }
  return {
    rowCount,
    blockSize: clampInt(input.blockSize, 10, 1000, DEFAULT_BLOCK_SIZE, 'remote.blockSize'),
    maxBlocks: clampInt(input.maxBlocks, 4, 1000, DEFAULT_MAX_BLOCKS, 'remote.maxBlocks'),
    debounce: clampInt(input.debounce, 0, 2000, DEFAULT_DEBOUNCE, 'remote.debounce'),
    timeout: clampInt(input.timeout, 1000, 600_000, DEFAULT_TIMEOUT, 'remote.timeout'),
  };
}

function queryState(query: PipelineQuery | null): QueryState {
  if (!query) return { sort: [], filters: {}, quickFilter: '' };
  const filters: AeGridFilters = {};
  for (const spec of query.filters) filters[spec.col.id] = spec.filter;
  return copy({
    sort: query.sort.map((spec) => ({
      column: spec.col.id,
      direction: spec.direction,
      nulls: spec.nulls,
    })),
    filters,
    quickFilter: query.quickFilter,
  });
}

/**
 * The rows of one server view. As a `RowSource`, a source index is a position in that view.
 */
class RemoteStore implements RowSource {
  readonly blocks = new Map<number, Block>();
  private readonly idIndex = new Map<AeGridRowId, number>();
  /** Rows shown: the server's count, or what was seen plus one row that asks for more. */
  count: number;
  /** Whether `count` is the server's count. */
  known: boolean;
  /** End (exclusive) of the furthest rows delivered while the count is unknown. */
  seenEnd = 0;
  readonly size: number;
  readonly view: RowView;
  distinct?: (col: Col, limit: number, options?: DistinctOptions) => Promise<DistinctValues | null>;

  constructor(
    readonly config: Config,
    readonly idField: string,
    readonly state: QueryState,
    readonly stateJson: string,
    private readonly labels: readonly unknown[],
  ) {
    this.size = config.blockSize;
    this.known = config.rowCount !== null;
    this.count = config.rowCount ?? 1;
    // oxlint-disable-next-line typescript/no-this-alias
    const store = this;
    this.view = {
      get rowCount() {
        return store.count;
      },
      get openEnded() {
        return !store.known;
      },
      kindAt: (i) => (this.stateAt(i) === FAILED ? ROW_REMOTE_ERROR : ROW_DATA),
      sourceAt: (i) => (i >= 0 && i < this.count && this.stateAt(i) !== FAILED ? i : -1),
      viewIndexOf: (source) => (source >= 0 && source < this.count ? source : -1),
      loadedSpans: (top, bottom) => this.loadedSpans(top, bottom),
    };
  }

  get rowCount(): number {
    return this.count;
  }

  private stateAt(index: number): number {
    const block = this.blocks.get(Math.floor(index / this.size));
    return block ? block.state : LOADING;
  }

  private rowAt(index: number): Row | null {
    if (!(index >= 0) || index >= this.count) return null;
    const b = Math.floor(index / this.size);
    const block = this.blocks.get(b);
    if (!block || block.state !== LOADED) return null;
    return block.rows[index - b * this.size] ?? null;
  }

  value(sourceIndex: number, col: Col): unknown {
    if (sourceIndex >= LABEL_BASE) return this.labels[sourceIndex - LABEL_BASE];
    const row = this.rowAt(sourceIndex);
    if (!row) return undefined;
    return col.path ? readPath(row, col.path) : row[col.field];
  }

  rowId(sourceIndex: number): AeGridRowId {
    if (this.idField) {
      const id = this.rowAt(sourceIndex)?.[this.idField];
      if (isId(id)) return id;
    }
    return sourceIndex;
  }

  /** Position of a row id among the loaded rows, or -1: a row that is not here cannot be named. */
  indexOfId(id: AeGridRowId): number {
    if (!this.idField) {
      return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < this.count ? id : -1;
    }
    const index = this.idIndex.get(id);
    return index !== undefined && index < this.count ? index : -1;
  }

  isLoaded(sourceIndex: number): boolean {
    return sourceIndex >= 0 && sourceIndex < this.count && this.stateAt(sourceIndex) === LOADED;
  }

  row(sourceIndex: number): Row | null {
    return this.rowAt(sourceIndex);
  }

  /** Cell editing: write into the row object the page delivered. */
  set(sourceIndex: number, col: Col, value: unknown): boolean {
    return writeRowField(this.rowAt(sourceIndex), col, this.idField, value);
  }

  /** Put delivered rows in a block and index their ids. */
  fill(b: number, block: Block, rows: Array<Row | null>): void {
    block.state = LOADED;
    block.rows = rows;
    if (!this.idField) return;
    const start = b * this.size;
    for (let i = 0; i < rows.length; i++) {
      const id = rows[i]?.[this.idField];
      if (isId(id)) this.idIndex.set(id, start + i);
    }
  }

  /** Forget a block and the ids of its rows. */
  drop(b: number): Block | undefined {
    const block = this.blocks.get(b);
    if (!block) return undefined;
    this.blocks.delete(b);
    if (this.idField && block.state === LOADED) {
      const start = b * this.size;
      for (let i = 0; i < block.rows.length; i++) {
        const id = block.rows[i]?.[this.idField];
        if (isId(id) && this.idIndex.get(id) === start + i) this.idIndex.delete(id);
      }
    }
    return block;
  }

  /** Number of loaded rows (within the row count). */
  loadedCount(): number {
    let total = 0;
    for (const [b, block] of this.blocks) {
      if (block.state !== LOADED) continue;
      total += Math.max(0, Math.min(this.size, this.count - b * this.size));
    }
    return total;
  }

  loadedSpans(top: number, bottom: number): Array<[number, number]> {
    const spans: Array<[number, number]> = [];
    const last = Math.min(bottom, this.count - 1);
    if (!(top <= last)) return spans;
    const loaded: number[] = [];
    for (const [b, block] of this.blocks) if (block.state === LOADED) loaded.push(b);
    loaded.sort((a, b) => a - b);
    for (const b of loaded) {
      const from = Math.max(top, b * this.size);
      const to = Math.min(last, (b + 1) * this.size - 1);
      if (from > to) continue;
      const previous = spans[spans.length - 1];
      if (previous && previous[1] === from - 1) previous[1] = to;
      else spans.push([from, to]);
    }
    return spans;
  }
}

/**
 * Row selection for server-side rows: by row id, because a row's position changes with every
 * server view and most rows are not here to carry a bit. Rows are addressed by source index like
 * in `SelectionModel`; an index only resolves to an id while its row is loaded.
 */
export class IdSelection extends SelectionModel {
  private selected = new Set<AeGridRowId>();

  constructor(private readonly current: () => RowSource) {
    super();
  }

  override resize(): void {
    // Ids do not depend on the number of rows.
  }

  override has(index: number): boolean {
    if (this.count === 0) return false;
    const source = this.current();
    return source.isLoaded(index) && this.selected.has(source.rowId(index));
  }

  override set(index: number, on: boolean): boolean {
    const source = this.current();
    if (!source.isLoaded(index)) return false;
    const id = source.rowId(index);
    if (this.selected.has(id) === on) return false;
    if (on) this.selected.add(id);
    else this.selected.delete(id);
    this.count = this.selected.size;
    return true;
  }

  override clear(): boolean {
    if (this.selected.size === 0) return false;
    this.selected.clear();
    this.count = 0;
    return true;
  }

  /** Only loaded rows can be selected: the others have no id yet. */
  override setRange(view: RowView, from: number, to: number, on: boolean): boolean {
    let changed = false;
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(view.rowCount - 1, Math.max(from, to));
    const spans = view.loadedSpans ? view.loadedSpans(start, end) : [[start, end]];
    for (const [first, last] of spans) {
      for (let i = first; i <= last; i++) {
        const source = view.sourceAt(i);
        if (source >= 0 && this.set(source, on)) changed = true;
      }
    }
    return changed;
  }

  override countIn(view: RowView): number {
    if (this.count === 0) return 0;
    let count = 0;
    const spans = view.loadedSpans ? view.loadedSpans(0, view.rowCount - 1) : [];
    for (const [first, last] of spans) {
      for (let i = first; i <= last; i++) if (this.has(view.sourceAt(i))) count++;
    }
    return count;
  }

  /** Positions of the selected rows that are loaded, ascending. */
  override indices(): number[] {
    const source = this.current();
    const out: number[] = [];
    for (const id of this.selected) {
      const index = source.indexOfId(id);
      if (index >= 0 && source.isLoaded(index)) out.push(index);
    }
    return out.sort((a, b) => a - b);
  }

  /** The selected ids in the order they were selected, loaded or not. */
  override ids(): AeGridRowId[] {
    return [...this.selected];
  }

  override setIds(_source: RowSource, ids: readonly unknown[]): void {
    this.selected = new Set(ids.filter(isId));
    this.count = this.selected.size;
  }

  /** What the selection is, for telling whether an assignment changed it. */
  signature(): string {
    return JSON.stringify([...this.selected]);
  }

  /**
   * State of the select-all checkbox. Checked only when every row of the result is loaded and
   * selected; anything selected short of that is mixed.
   */
  headerCheck(view: RowView): 'true' | 'false' | 'mixed' {
    if (this.count === 0) return 'false';
    if (view.openEnded || !view.loadedSpans) return 'mixed';
    let loaded = 0;
    for (const [first, last] of view.loadedSpans(0, view.rowCount - 1)) {
      for (let i = first; i <= last; i++) {
        if (!this.has(view.sourceAt(i))) return 'mixed';
      }
      loaded += last - first + 1;
    }
    return loaded === view.rowCount && loaded > 0 ? 'true' : 'mixed';
  }
}

export interface RemoteLayer extends GridLayer {
  /** The validated `remote` settings, or null when rows are local. */
  readonly config: AeGridRemote | null;
  /** Take `grid.remote`. The next `source()` is a new store. */
  configure(input: unknown): void;
  /** The store rows are read from, or null when rows are local. */
  source(idField: string): RowSource | null;
  /**
   * Answer the query the pipeline would run: the store of the server view it describes (a new one
   * when the sort or a filter changed) and the view over it. Null when rows are local.
   */
  run(query: PipelineQuery, idField: string): { source: RowSource; view: RowView } | null;
  provide(requestId: unknown, response: unknown): boolean;
  fail(requestId: unknown, message: unknown): boolean;
  /** Drop every block; the next `run()` starts a new store. */
  purge(): void;
  provideValues(requestId: unknown, response: unknown): boolean;
}

interface ValueRequest {
  resolve(result: DistinctValues | null): void;
  col: Col;
  limit: number;
  store: RemoteStore;
  timer: number;
}

export function remoteLayer(): RemoteLayer {
  let host: GridHost | null = null;
  let config: Config | null = null;
  let store: RemoteStore | null = null;
  /** A new store is due although the query did not change (`refreshRows()`, new settings). */
  let stale = false;
  /** The `rowFilter` last seen, to tell a new list from the same one. */
  let rowFilterSeen: AeGridRowFilter | null = null;
  let rowFilterSerial = 0;

  /**
   * The server view a query stands for: sort, column filters and quick filter, and the
   * grid-level filters (the advanced filter and the row filter), which the server applies too
   * because the grid does not have the rows.
   */
  function serverState(query: PipelineQuery): QueryState {
    const state = queryState(query);
    const element = host ? (host.element as unknown as RemoteGrid) : null;
    const advanced = element?.advancedFilter;
    if (advanced) state.advancedFilter = copy(advanced);
    const rows = element?.rowFilter ?? null;
    if (rows !== rowFilterSeen) {
      rowFilterSeen = rows;
      rowFilterSerial++;
    }
    if (rows) {
      state.rowFilter = {
        mode: rows.mode === 'exclude' ? 'exclude' : 'include',
        count: rows.ids.length,
      };
      state.rowFilterSerial = rowFilterSerial;
    }
    return state;
  }
  let nextId = 1;
  /** Open requests. `at` is when the event went out (0 while it is still queued). */
  const pending = new Map<number, { store: RemoteStore; block: number; at: number }>();
  /** One timer for all open requests: it fires when the oldest is due to expire. */
  let expiry = 0;
  let outbox: number[] = [];
  let emitting = false;
  // Which blocks the screen needs, and when the viewport last jumped
  let needed: number[] = [];
  let previous: { first: number; last: number } | null = null;
  let lastJump = -Infinity;
  let timer = 0;
  // Filter values
  const labels: unknown[] = [];
  const valueRequests = new Map<number, ValueRequest>();
  const painted = new WeakMap<HTMLElement, string>();

  function createStore(idField: string, state: QueryState, json: string): RemoteStore {
    const next = new RemoteStore(config as Config, idField, state, json, labels);
    next.distinct = requestValues;
    pending.clear();
    outbox = [];
    previous = null;
    lastJump = -Infinity;
    needed = [];
    for (const id of valueRequests.keys()) settleValues(id, null);
    return next;
  }

  /** The store, while it is what the grid shows. */
  function live(): RemoteStore | null {
    return store && host && host.source === store ? store : null;
  }

  // ---------------------------------------------------------------- requests

  function emitQueued(): void {
    emitting = false;
    const ids = outbox;
    outbox = [];
    const h = host;
    if (!h) return;
    for (const id of ids) {
      const entry = pending.get(id);
      // Purged or evicted since it was queued: nobody waits for these rows any more.
      if (!entry || entry.store !== store) continue;
      const s = entry.store;
      const start = entry.block * s.size;
      const detail: AeGridRowsRequestEventDetail = {
        requestId: id,
        startRow: start,
        endRow: s.known ? Math.min(start + s.size, s.count) : start + s.size,
        sort: copy(s.state.sort),
        ...requestFilters(s.state),
      };
      entry.at = performance.now();
      h.emit('ae-grid-rows-request', detail);
    }
    if (!expiry && pending.size > 0) expiry = window.setTimeout(onExpiry, answerLimit());
  }

  const answerLimit = (): number => (config ? config.timeout : DEFAULT_TIMEOUT);

  /**
   * A request nobody answered: its rows are shown as failed, with the Retry button, so that a
   * lost answer never leaves rows loading for ever. An answer that arrives after this is
   * outdated like any other (the request is no longer open).
   */
  function onExpiry(): void {
    expiry = 0;
    const limit = answerLimit();
    const now = performance.now();
    let next = Infinity;
    // Deleting from a Map while iterating it is safe.
    for (const [id, entry] of pending) {
      if (entry.at === 0) continue;
      const due = entry.at + limit;
      if (due > now + 1) {
        next = Math.min(next, due);
        continue;
      }
      const taken = take(id);
      if (taken) failBlock(taken.s, taken.b, taken.block, TIMEOUT_MESSAGE);
    }
    if (next < Infinity) expiry = window.setTimeout(onExpiry, next - now);
  }

  function request(s: RemoteStore, b: number): void {
    const id = nextId++;
    s.blocks.set(b, { state: LOADING, rows: NO_ROWS, message: '', requestId: id });
    pending.set(id, { store: s, block: b, at: 0 });
    outbox.push(id);
    // Not from inside a paint: a listener may answer at once, which paints.
    if (!emitting) {
      emitting = true;
      queueMicrotask(emitQueued);
    }
  }

  /** Keep at most `maxBlocks` blocks: the least recently shown go first, never one on screen. */
  function evict(s: RemoteStore): void {
    const max = s.config.maxBlocks;
    if (s.blocks.size <= max) return;
    for (const b of s.blocks.keys()) {
      if (s.blocks.size <= max) break;
      if (needed.includes(b)) continue;
      const block = s.drop(b);
      if (block && block.state === LOADING) pending.delete(block.requestId);
    }
  }

  function requestNeeded(): void {
    const s = live();
    if (!s) return;
    let asked = false;
    for (const b of needed) {
      if (s.blocks.has(b) || b * s.size >= s.count) continue;
      request(s, b);
      asked = true;
    }
    if (asked) evict(s);
  }

  const onTimer = (): void => {
    timer = 0;
    const s = live();
    if (!s) return;
    const wait = lastJump + s.config.debounce - performance.now();
    if (wait > 0) timer = window.setTimeout(onTimer, wait);
    else requestNeeded();
  };

  /** The count or the content changed: show it. */
  function show(s: RemoteStore, countChanged: boolean): void {
    const h = host;
    if (!h || h.source !== s) return;
    // The view object is live; adopting it again re-validates the active cell and the empty state.
    if (countChanged) h.refreshView();
    h.repaint(true);
  }

  /** Blocks that start beyond the end are not rows any more. */
  function trim(s: RemoteStore): void {
    for (const b of s.blocks.keys()) {
      if (b * s.size < s.count) continue;
      const block = s.drop(b);
      if (block && block.state === LOADING) pending.delete(block.requestId);
    }
  }

  function take(requestId: unknown): { s: RemoteStore; b: number; block: Block } | null {
    if (typeof requestId !== 'number') return null;
    const entry = pending.get(requestId);
    if (!entry) return null;
    pending.delete(requestId);
    const block = entry.store.blocks.get(entry.block);
    // An answer to a view that is gone, or to a block that was dropped and asked for again.
    if (entry.store !== store || !block || block.requestId !== requestId) return null;
    return { s: entry.store, b: entry.block, block };
  }

  function failBlock(s: RemoteStore, b: number, block: Block, message: unknown): void {
    block.state = FAILED;
    block.rows = NO_ROWS;
    block.message = typeof message === 'string' ? message.slice(0, MAX_MESSAGE) : '';
    const start = b * s.size;
    if (host) {
      announce(
        host.msg('remoteFailed', { from: start + 1, to: Math.min(start + s.size, s.count) }),
      );
    }
    show(s, false);
  }

  function retry(s: RemoteStore, b: number): void {
    const block = s.blocks.get(b);
    if (!block || block.state !== FAILED) return;
    s.blocks.delete(b);
    request(s, b);
    if (host) announce(host.msg('remoteLoading'));
    show(s, false);
  }

  // ---------------------------------------------------------------- filter values

  function settleValues(id: number, result: DistinctValues | null): void {
    const entry = valueRequests.get(id);
    if (!entry) return;
    valueRequests.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(result);
  }

  function requestValues(
    col: Col,
    limit: number,
    options?: DistinctOptions,
  ): Promise<DistinctValues | null> {
    const h = host;
    const s = store;
    if (!h || !s) return Promise.resolve(null);
    const id = nextId++;
    return new Promise((resolve) => {
      if (valueRequests.size >= MAX_VALUE_REQUESTS) {
        settleValues(valueRequests.keys().next().value as number, null);
      }
      const expire = window.setTimeout(() => settleValues(id, null), VALUES_TIMEOUT);
      valueRequests.set(id, { resolve, col, limit, store: s, timer: expire });
      const detail: AeGridFilterValuesRequestEventDetail = {
        requestId: id,
        columnId: col.id,
        field: col.field,
        limit,
        ...requestFilters(s.state),
      };
      // A search over all values of a list that was cut: the server has them, the grid does not.
      const search = options?.search;
      if (typeof search === 'string' && search !== '') detail.search = search.slice(0, 200);
      h.emit('ae-grid-filter-values-request', detail);
    });
  }

  /** A value as the filter keys of its column type: text, number, epoch milliseconds, 0 or 1. */
  function filterKey(col: Col, value: unknown): string | number | null {
    if (value === null || value === undefined || value === '') return null;
    switch (col.type) {
      case 'number': {
        const number = typeof value === 'bigint' ? Number(value) : value;
        return typeof number === 'number' && Number.isFinite(number) ? number : null;
      }
      case 'date': {
        const epoch = toEpoch(value);
        return Number.isFinite(epoch) ? epoch : null;
      }
      case 'boolean':
        return value === true || value === 1 ? 1 : value === false || value === 0 ? 0 : null;
      default:
        return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          ? String(value).slice(0, 1000)
          : null;
    }
  }

  // ---------------------------------------------------------------- error rows

  function paintError(cell: HTMLElement, viewIndex: number): void {
    const s = live();
    if (!s) return;
    const b = Math.floor(viewIndex / s.size);
    const msg = (host as GridHost).msg;
    const stored = s.blocks.get(b)?.message ?? '';
    const message =
      stored === TIMEOUT_MESSAGE
        ? msg('remoteTimeout')
        : stored === NO_ROWS_MESSAGE
          ? msg('remoteNoRows')
          : stored;
    const key = `${b}\u0000${message}`;
    if (painted.get(cell) === key && cell.firstChild) return;
    painted.set(cell, key);
    cell.classList.add('remote-error-cell');
    const box = document.createElement('span');
    box.className = 'remote-error';
    box.setAttribute('part', 'row-error');
    const text = document.createElement('span');
    text.className = 'remote-error-text';
    text.textContent = message ? msg('remoteErrorWith', { message }) : msg('remoteError');
    const button = document.createElement('span');
    button.className = 'retry-button';
    button.setAttribute('part', 'retry-button');
    button.setAttribute('role', 'button');
    button.textContent = msg('remoteRetry');
    box.append(text, button);
    cell.replaceChildren(box);
  }

  /** View index of the row an event came from, or -1. */
  function rowIndexOf(event: Event, h: GridHost): number {
    for (const target of event.composedPath()) {
      if (target === h.body) break;
      if (target instanceof HTMLElement && target.getAttribute('role') === 'row') {
        return h.viewIndexOf(target);
      }
    }
    return -1;
  }

  return {
    name: 'remote',

    connect(h) {
      host = h;
      h.setRowPainter(ROW_REMOTE_ERROR, { paint: paintError });
    },

    disconnect() {
      clearTimeout(timer);
      timer = 0;
      clearTimeout(expiry);
      expiry = 0;
    },

    get config() {
      return config ? { ...config } : null;
    },

    configure(input) {
      config = normalize(input);
      stale = true;
      if (!config) {
        store = null;
        pending.clear();
        outbox = [];
      }
    },

    source(idField) {
      if (!config) return null;
      if (!store || stale || store.idField !== idField) {
        stale = false;
        const state = store ? store.state : queryState(null);
        store = createStore(idField, state, JSON.stringify(state));
      }
      return store;
    },

    run(query, idField) {
      if (!config) return null;
      const state = serverState(query);
      const json = JSON.stringify(state);
      const old = store;
      if (!old || stale || old.idField !== idField || old.stateJson !== json) {
        const next = createStore(idField, state, json);
        // The same rows in another order, or read again: their number is the best guess there
        // is. Other filters: back to what was declared, until the server says.
        const sameRows =
          !!old &&
          old.config === config &&
          JSON.stringify([
            state.filters,
            state.quickFilter,
            state.advancedFilter,
            state.rowFilterSerial,
          ]) ===
            JSON.stringify([
              old.state.filters,
              old.state.quickFilter,
              old.state.advancedFilter,
              old.state.rowFilterSerial,
            ]);
        if (old && sameRows) {
          next.count = old.count;
          next.known = old.known;
          next.seenEnd = old.seenEnd;
        }
        stale = false;
        store = next;
      }
      return { source: store as RemoteStore, view: (store as RemoteStore).view };
    },

    purge() {
      if (config) stale = true;
    },

    provide(requestId, response) {
      const taken = take(requestId);
      if (!taken) return false;
      const { s, b, block } = taken;
      if (!isObject(response) || !Array.isArray(response.rows)) {
        warn('provideRows() needs { rows: [...] }; the block is shown as failed');
        failBlock(s, b, block, NO_ROWS_MESSAGE);
        return false;
      }
      const start = b * s.size;
      let odd = false;
      const rows: Array<Row | null> = [];
      for (const row of response.rows.slice(0, s.size) as unknown[]) {
        if (isObject(row)) rows.push(row);
        else {
          rows.push(null);
          odd = true;
        }
      }
      if (odd) warn('provideRows(): rows that are not objects are shown empty');
      if (response.rows.length > s.size) {
        warn(`provideRows(): more than ${s.size} rows were given; the extra rows were ignored`);
      }
      const before = s.count;
      const wasKnown = s.known;
      const stated = response.rowCount === undefined ? null : countOf(response.rowCount);
      if (response.rowCount !== undefined && stated === null) {
        warn('provideRows(): rowCount must be a non-negative number and was ignored');
      }
      if (stated !== null) {
        s.count = stated;
        s.known = true;
      } else if (!s.known) {
        s.seenEnd = Math.max(s.seenEnd, start + rows.length);
        if (rows.length < s.size) {
          // Fewer rows than asked for: this is the end.
          s.count = s.seenEnd;
          s.known = true;
        } else {
          s.count = Math.min(MAX_REMOTE_ROWS, s.seenEnd + 1);
        }
      }
      // A short answer where the count is known leaves the missing rows empty; it is not asked again.
      s.fill(b, block, rows);
      trim(s);
      const active = activeRow();
      if (active >= start && active < start + s.size)
        announce((host as GridHost).msg('remoteLoaded'));
      show(s, before !== s.count || wasKnown !== s.known);
      return true;
    },

    fail(requestId, message) {
      const taken = take(requestId);
      if (!taken) return false;
      failBlock(taken.s, taken.b, taken.block, message);
      return true;
    },

    provideValues(requestId, response) {
      if (typeof requestId !== 'number') return false;
      const entry = valueRequests.get(requestId);
      if (!entry) return false;
      if (entry.store !== store || !isObject(response) || !Array.isArray(response.values)) {
        if (entry.store === store) warn('provideFilterValues() needs { values: [...] }');
        settleValues(requestId, null);
        return false;
      }
      const { col, limit } = entry;
      const given = response.values as unknown[];
      const counts = Array.isArray(response.counts) ? (response.counts as unknown[]) : [];
      const result: DistinctValues = {
        values: [],
        counts: [],
        first: [],
        blanks: 0,
        distinct: 0,
        more: 0,
      };
      const seen = new Set<string | number>();
      if (labels.length > MAX_LABELS) labels.length = 0;
      const extra = given.length > limit || response.truncated === true;
      for (let i = 0; i < given.length && i < limit; i++) {
        const count = countOf(counts[i]);
        const key = filterKey(col, given[i]);
        if (key === null) {
          const empty = given[i] === null || given[i] === undefined || given[i] === '';
          // A count of -1 says "some, number unknown".
          if (empty) result.blanks = count === null ? -1 : Math.max(0, result.blanks) + count;
          continue;
        }
        if (seen.has(key)) continue;
        seen.add(key);
        result.values.push(key);
        result.counts.push(count === null ? -1 : count);
        result.first.push(LABEL_BASE + labels.length);
        labels.push(col.type === 'boolean' ? key === 1 : key);
      }
      // More values than were listed, and how many is not known.
      result.distinct = extra ? Infinity : result.values.length;
      result.more = extra ? Infinity : 0;
      settleValues(requestId, result);
      return true;
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      const s = live();
      if (!s || !active || active.row < 0) return false;
      if (event.key !== 'Enter' && event.key !== ' ') return false;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (s.view.kindAt(active.row) !== ROW_REMOTE_ERROR) return false;
      retry(s, Math.floor(active.row / s.size));
      return true;
    },

    pointerdown(event, hit) {
      const s = live();
      const h = host;
      if (!s || !h || hit || event.button !== 0) return false;
      const i = rowIndexOf(event, h);
      if (!(i >= 0) || i >= s.count || s.view.kindAt(i) !== ROW_REMOTE_ERROR) return false;
      const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
      if (colId === undefined) return false;
      h.setActive(i, colId, true, false);
      const onRetry = event
        .composedPath()
        .some(
          (target) => target instanceof HTMLElement && target.classList.contains('retry-button'),
        );
      if (onRetry) retry(s, Math.floor(i / s.size));
      return true;
    },

    afterPaint(rendered: RenderWindow) {
      const s = live();
      if (!s) return;
      // `disconnect` stopped the timer; requests that were open then still expire.
      if (!expiry && pending.size > 0) expiry = window.setTimeout(onExpiry, answerLimit());
      const first = rendered.firstRow;
      const last = rendered.lastRow;
      const blocks: number[] = [];
      if (first >= 0 && last >= first) {
        const from = Math.floor(first / s.size);
        const to = Math.floor(last / s.size);
        // A window is a screenful of rows; the bound only guards against absurd row heights.
        for (let b = from; b <= to && blocks.length < 64; b++) blocks.push(b);
      }
      const active = activeRow();
      if (active >= 0 && active < s.count) {
        const b = Math.floor(active / s.size);
        if (!blocks.includes(b)) blocks.push(b);
      }
      needed = blocks;
      let missing = false;
      for (const b of blocks) {
        const block = s.blocks.get(b);
        if (!block) {
          if (b * s.size < s.count) missing = true;
          continue;
        }
        // Most recently shown last: eviction starts at the other end.
        s.blocks.delete(b);
        s.blocks.set(b, block);
      }
      const now = performance.now();
      if (first >= 0) {
        if (previous && (first > previous.last || last < previous.first)) lastJump = now;
        previous = { first, last };
      }
      if (!missing) return;
      if (lastJump + s.config.debounce - now > 0) {
        // The viewport is jumping about (a scrollbar drag): ask when it has come to rest.
        if (!timer) timer = window.setTimeout(onTimer, lastJump + s.config.debounce - now);
        return;
      }
      requestNeeded();
    },
  };

  /** View index of the active row, -1 for the header or none. */
  function activeRow(): number {
    return host?.active?.row ?? -1;
  }
}
