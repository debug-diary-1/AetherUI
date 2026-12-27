/**
 * Server-side rows: the layer behind `grid.remote`.
 *
 * The grid never holds all rows. A `ServerStore` (server-store.ts) is one server view (one
 * combination of sort, filters, quick filter and, when the server groups, pivots or serves a
 * tree, of those settings): its rows live in levels, each paged in blocks, and `isLoaded()` is
 * false for a row whose block is not here. The layer asks for the blocks under the rendered
 * window with `ae-grid-rows-request`, the page answers through `provideRows()` / `failRows()`, and
 * a bounded number of blocks is kept. Every request of the grid for rows goes out here, also the
 * one for a row's detail (`askRows`), so the page has one place to fetch from.
 *
 * A new server view (the sort or a filter changed, `refreshRows()`) is a new store, so everything
 * that ties state to the identity of the source (an open editor, the undo history) lets go of it.
 */
import { announce } from './announce.js';
import type {
  CellRef,
  Col,
  ColumnLookup,
  DistinctOptions,
  DistinctValues,
  GridHost,
  GridLayer,
  PipelineQuery,
  RenderWindow,
  RowSource,
  RowView,
} from './contracts.js';
import { ROW_REMOTE_ERROR, ROW_SERVER_GROUP, ROW_SERVER_TOTAL } from './contracts.js';
import { toEpoch } from './format.js';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE as MAX_LOCAL_PAGE_SIZE,
  MAX_SERVER_PAGE_SIZE as MAX_PAGE_SIZE,
} from './pagination.js';
import type { PageSource, ServerPaging } from './pagination.js';
import { SelectionModel } from './selection.js';
import { fromClass, holdsFocus, pressTracker } from './press.js';
import { createLevelsUi } from './server-levels.js';
import type { LevelsUi } from './server-levels.js';
import {
  FAILED,
  FLAT,
  LABEL_BASE,
  LOADED,
  LOADING,
  MAX_KEY_LENGTH,
  MAX_OPEN_LEVELS,
  MAX_REMOTE_ROWS,
  MAX_SERVER_DEPTH,
  ServerSource,
  ServerStore,
  pathToken,
  toKey,
} from './server-store.js';
import type { Block, Level, Located, Row, RowMeta, ServerShape } from './server-store.js';
import { describe, warn } from './warn.js';
import type {
  AeGridAdvancedFilter,
  AeGridAggregate,
  AeGridChangeSource,
  AeGridExpandEventDetail,
  AeGridFilterValuesRequestEventDetail,
  AeGridFilters,
  AeGridGroupItem,
  AeGridGroupKey,
  AeGridPivot,
  AeGridPivotRowInfo,
  AeGridRemote,
  AeGridRowChangesResult,
  AeGridRowFilter,
  AeGridRowFilterInfo,
  AeGridRowId,
  AeGridRowInfo,
  AeGridRowsCancelEventDetail,
  AeGridRowsPivotSort,
  AeGridRowsRequestEventDetail,
  AeGridSortItem,
  AeGridTreeInfo,
} from '../types.js';

export { MAX_REMOTE_ROWS } from './server-store.js';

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
const NO_GROUPS_MESSAGE = '\u0000serverNoGroups';
const MAX_MESSAGE = 300;
/** Unanswered requests for filter values are given up after this long (ms). */
const VALUES_TIMEOUT = 30_000;
const MAX_VALUE_REQUESTS = 16;
const MAX_LABELS = 50_000;
/** Most open rows whose state differs from the default that are remembered (and stored in a view). */
export const MAX_SERVER_TOGGLED = 2000;
/** Most generated columns a server's pivot may describe (the cap of a pivot computed here). */
export const MAX_SERVER_PIVOT_COLUMNS = 1900;
/** Most rows one `applyRowChanges()` call takes of each kind. */
export const MAX_ROW_CHANGES = 10_000;
/** Longest field name read from a setting or a response. */
const MAX_FIELD = 200;
/** Most rows looked at for the blocks a paint needs. */
const MAX_WINDOW_ROWS = 512;
/** Open requests that are not for a block of rows (details). */
const MAX_SIDE_REQUESTS = 64;

interface Config {
  rowCount: number | null;
  blockSize: number;
  maxBlocks: number;
  debounce: number;
  timeout: number;
  group: boolean;
  pivot: boolean;
  tree: { childCountField: string } | null;
  /** The grid's `pagination` as the pagination layer hands it over; not a key of `remote`. */
  pagination: ServerPaging | null;
}

interface AggregateRef {
  col: Col;
  fn: AeGridAggregate;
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
  // Server slice: what the server computes besides.
  group?: AeGridGroupItem[];
  aggregates?: Array<{ column: string; aggregate: AeGridAggregate }>;
  grandTotal?: true;
  pivot?: AeGridPivot;
  tree?: true;
}

/** What the levels of a server view are made of: the columns behind the shape. */
interface Plan {
  shape: ServerShape;
  /** `group`: the column of each level. `pivot`: the column of each row field. */
  levelCols: Col[];
  aggregates: AggregateRef[];
  pivot: { columns: Col[]; values: AggregateRef[]; config: AeGridPivot } | null;
  /** What the remembered open rows belong to: they are forgotten when it changes. */
  signature: string;
}

const NO_PLAN: Plan = { shape: FLAT, levelCols: [], aggregates: [], pivot: null, signature: '' };

/** One server view: its store, the source object the grid holds for it, and what made it. */
interface ServerView {
  store: ServerStore;
  source: ServerSource;
  state: QueryState;
  json: string;
  plan: Plan;
  /** The configuration it was created under. */
  config: Config;
}

/** What the element tells the layer about the settings other layers own. */
export interface ServerExtras {
  columns: ColumnLookup;
  group: readonly AeGridGroupItem[];
  grandTotal: boolean;
  pivot: AeGridPivot | null;
}

/** A pivot a server computed, for the pivot layer to make columns of. */
export interface ServerPivotResult {
  /** One per generated value column: its keys (null for a row total) and its value's index. */
  columns: Array<{ keys: AeGridGroupKey[] | null; value: number }>;
  /** Columns the server's pivot has before any cap; at least `columns.length`. */
  total: number;
  source: RowSource;
  /** False while the server has not named the columns yet. */
  ready: boolean;
}

/** What the layer reads on the element besides `remote`. */
interface RemoteGrid {
  advancedFilter?: AeGridAdvancedFilter | null;
  rowFilter?: AeGridRowFilter | null;
  selectionMode?: string;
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

function flag(value: unknown, what: string): boolean {
  if (value !== undefined && value !== null && typeof value !== 'boolean') {
    warn(`${what} must be a boolean and was ignored`);
  }
  return value === true;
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
  let tree: Config['tree'] = null;
  if (input.tree === true) tree = { childCountField: 'childCount' };
  else if (isObject(input.tree)) {
    const field = input.tree.childCountField;
    if (field !== undefined && (typeof field !== 'string' || field === '')) {
      warn('remote.tree.childCountField must be a field name; using "childCount"');
    }
    tree = {
      childCountField:
        typeof field === 'string' && field !== '' ? field.slice(0, MAX_FIELD) : 'childCount',
    };
  } else if (input.tree !== undefined && input.tree !== null && input.tree !== false) {
    warn('remote.tree must be true or { childCountField } and was ignored');
  }
  return {
    rowCount,
    blockSize: clampInt(input.blockSize, 10, 1000, DEFAULT_BLOCK_SIZE, 'remote.blockSize'),
    maxBlocks: clampInt(input.maxBlocks, 4, 1000, DEFAULT_MAX_BLOCKS, 'remote.maxBlocks'),
    debounce: clampInt(input.debounce, 0, 2000, DEFAULT_DEBOUNCE, 'remote.debounce'),
    timeout: clampInt(input.timeout, 1000, 600_000, DEFAULT_TIMEOUT, 'remote.timeout'),
    group: flag(input.group, 'remote.group'),
    pivot: flag(input.pivot, 'remote.pivot'),
    tree,
    pagination: null,
  };
}

/** `remote.pagination` is not a setting: pages are the grid's `pagination`, for any rows. */
function refusePagination(input: unknown): void {
  if (isObject(input) && input.pagination !== undefined) {
    warn('remote.pagination is not a setting; set the pagination property of the grid instead');
  }
}

/** The settings as the property reports them: what the server does is listed only when it does. */
function publicConfig(config: Config): AeGridRemote {
  const out: AeGridRemote = {
    rowCount: config.rowCount,
    blockSize: config.blockSize,
    maxBlocks: config.maxBlocks,
    debounce: config.debounce,
    timeout: config.timeout,
  };
  if (config.group) out.group = true;
  if (config.pivot) out.pivot = true;
  if (config.tree) out.tree = { ...config.tree };
  return out;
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

/** A clean copy of a key path, or null when it is not one. */
function normalizePath(input: unknown): AeGridGroupKey[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_SERVER_DEPTH) return null;
  const path: AeGridGroupKey[] = [];
  for (const entry of input as unknown[]) {
    const key = toKey(entry);
    if (key === undefined || entry === undefined) return null;
    path.push(key);
  }
  return path;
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
  /** The view over the store `source()` returned last, or null. */
  readonly view: RowView | null;
  /**
   * Answer the query the pipeline would run: the store of the server view it describes (a new one
   * when the sort or a filter changed) and the view over it. Null when rows are local.
   */
  run(
    query: PipelineQuery,
    idField: string,
    extras?: ServerExtras,
  ): { source: RowSource; view: RowView } | null;
  provide(requestId: unknown, response: unknown): boolean;
  fail(requestId: unknown, message: unknown): boolean;
  /** Drop every block; the next `run()` starts a new store. */
  purge(): void;
  provideValues(requestId: unknown, response: unknown): boolean;
  // ---- server slice
  /** What the server does with the current settings: groups, a tree, a pivot. */
  serves(extras: ServerExtras): { group: boolean; tree: boolean; pivot: boolean };
  /** The rows on display are levels of a server (its groups, a tree, its pivot's row groups). */
  readonly levels: boolean;
  /** Ask again for the rows of one level; false when it is not on display or kept. */
  refreshLevel(target: unknown): boolean;
  /** Open or close every row that has children, also those that load later. */
  setAll(expanded: boolean, source: AeGridChangeSource): void;
  setRowExpanded(rowIndex: number, expanded: boolean, source: AeGridChangeSource): boolean;
  setPathExpanded(path: unknown, expanded: boolean, source: AeGridChangeSource): void;
  /** `getRow()` for a group row or the total row of a server; null for any other row. */
  describeRow(rowIndex: number, format: (value: unknown, col: Col) => string): AeGridRowInfo | null;
  treeInfo(rowIndex: number): AeGridTreeInfo | null;
  pivotInfo(rowIndex: number): AeGridPivotRowInfo | null;
  /** Add, replace and remove rows in the loaded blocks without asking the server. */
  applyChanges(changes: unknown): AeGridRowChangesResult;
  /**
   * Pages: the grid's `pagination` as it applies to a server (null: rows are not paged). With
   * it a block is a page and the view holds the rows of one page. `restart` goes to the page the
   * setting names, or the first. Returns whether the rows have to be asked for again.
   */
  setPaging(paging: ServerPaging | null, restart: boolean): boolean;
  /** Where the pages are, for the pagination layer, which owns the pager and the event. */
  readonly paging: PageSource;
  /** Called when the page, its size or the number of pages may have changed. */
  onPage: ((source: AeGridChangeSource) => void) | null;
  /** The pivot layer's door: called with a server's pivot columns; returns their ids in order. */
  bindPivot(apply: (result: ServerPivotResult | null) => string[]): void;
  /**
   * Ask the page for rows that are not a block of a level (a row's detail): one more
   * `ae-grid-rows-request`, answered through `provideRows()` / `failRows()` like every other.
   * Returns the request id, or 0 when too many are open.
   */
  askRows(extra: Record<string, unknown>, handler: SideHandler): number;
  /** Stop waiting for such a request; the page is told that it need not answer. */
  cancelAsk(requestId: number): void;
}

/** Who waits for the answer to a request made with `askRows`. */
export interface SideHandler {
  done(response: unknown): boolean;
  failed(message: string): void;
}

interface ValueRequest {
  resolve(result: DistinctValues | null): void;
  col: Col;
  limit: number;
  store: ServerStore;
  timer: number;
}

interface PendingBlock {
  store: ServerStore;
  level: Level;
  block: number;
  /** When the event went out (0 while it is still queued). */
  at: number;
}

type CancelReason = AeGridRowsCancelEventDetail['reason'];

export function remoteLayer(): RemoteLayer {
  let host: GridHost | null = null;
  let config: Config | null = null;
  let current: ServerView | null = null;
  /** A new store is due although the query did not change (`refreshRows()`, new settings). */
  let stale = false;
  /** The `rowFilter` last seen, to tell a new list from the same one. */
  let rowFilterSeen: AeGridRowFilter | null = null;
  let rowFilterSerial = 0;
  let lastExtras: ServerExtras | null = null;

  // Open rows: a default plus the key paths that differ from it, oldest first.
  let defaultOpen = false;
  const toggled = new Map<string, AeGridGroupKey[]>();
  /** What the remembered paths belong to; undefined right after a view was assigned. */
  let signature: string | undefined;
  const wantsOpen = (path: readonly AeGridGroupKey[]): boolean =>
    toggled.has(pathToken(path)) !== defaultOpen;

  // Pagination
  let page = 0;
  let pageSize = DEFAULT_PAGE_SIZE;
  let paging: ServerPaging | null = null;
  let pageSource: AeGridChangeSource = 'api';
  /** A view was assigned: its page is not reset by the query it also sets. */
  let pageFromView = false;
  /** The page of a view that was assigned while rows were not paged. */
  let heldPage: { page?: number; pageSize?: number } | null = null;

  // Pivot
  let applyPivot: ((result: ServerPivotResult | null) => string[]) | null = null;
  let pivotJson = '';
  let pivotFor: ServerStore | null = null;
  /** The pivot the kept columns belong to. */
  let pivotConfig = '';

  /**
   * The server view a query stands for: sort, column filters and quick filter, and the
   * grid-level filters (the advanced filter and the row filter), which the server applies too
   * because the grid does not have the rows.
   */
  function serverState(query: PipelineQuery, plan: Plan): QueryState {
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
    const kind = plan.shape.kind;
    if (kind === 'group') {
      state.group = copy(lastExtras ? [...lastExtras.group] : []);
      state.aggregates = plan.aggregates.map((entry) => ({
        column: entry.col.id,
        aggregate: entry.fn,
      }));
      if (plan.shape.total) state.grandTotal = true;
    } else if (kind === 'pivot' && plan.pivot) {
      state.pivot = copy(plan.pivot.config);
    } else if (kind === 'tree') {
      state.tree = true;
    }
    return state;
  }

  /** What the server is to compute under the current settings. */
  function planOf(extras: ServerExtras | null | undefined): Plan {
    const c = config;
    if (!c || !extras) {
      return c && c.tree
        ? {
            shape: { kind: 'tree', depth: 0, childField: c.tree.childCountField, total: false },
            levelCols: [],
            aggregates: [],
            pivot: null,
            signature: 'tree',
          }
        : NO_PLAN;
    }
    const columns = extras.columns;
    if (c.pivot && extras.pivot) {
      const cols = (list: unknown): Col[] => {
        const out: Col[] = [];
        for (const entry of Array.isArray(list) ? (list as Array<{ column?: unknown }>) : []) {
          const col = typeof entry.column === 'string' ? columns.get(entry.column) : undefined;
          if (col) out.push(col);
        }
        return out;
      };
      const values: AggregateRef[] = [];
      for (const entry of extras.pivot.values ?? []) {
        const col = columns.get(entry.column);
        if (col) values.push({ col, fn: entry.aggregate ?? col.aggregate ?? 'count' });
      }
      const rows = cols(extras.pivot.rows);
      return {
        shape: {
          kind: 'pivot',
          depth: rows.length,
          childField: '',
          total: extras.pivot.grandTotal === true,
        },
        levelCols: rows,
        aggregates: [],
        pivot: { columns: cols(extras.pivot.columns), values, config: extras.pivot },
        signature: `pivot\u0000${rows.map((col) => col.id).join('\u0000')}`,
      };
    }
    if (c.tree) {
      return {
        shape: { kind: 'tree', depth: 0, childField: c.tree.childCountField, total: false },
        levelCols: [],
        aggregates: [],
        pivot: null,
        signature: 'tree',
      };
    }
    if (c.group && (extras.group.length > 0 || extras.grandTotal)) {
      const levelCols: Col[] = [];
      for (const item of extras.group) {
        const col = columns.get(item.column);
        if (col) levelCols.push(col);
      }
      const aggregates: AggregateRef[] = [];
      for (const col of columns.all) {
        if (col.aggregate && !col.special) aggregates.push({ col, fn: col.aggregate });
      }
      return {
        shape: {
          kind: 'group',
          depth: levelCols.length,
          childField: '',
          total: extras.grandTotal,
        },
        levelCols,
        aggregates,
        pivot: null,
        signature: `group\u0000${levelCols.map((col) => col.id).join('\u0000')}`,
      };
    }
    return NO_PLAN;
  }

  let nextId = 1;
  /** Open requests for blocks. */
  const pending = new Map<number, PendingBlock>();
  /** Open requests for other rows (details). */
  const side = new Map<
    number,
    { handler: SideHandler; extra: Record<string, unknown>; at: number }
  >();
  /** One timer for all open requests: it fires when the oldest is due to expire. */
  let expiry = 0;
  let outbox: number[] = [];
  /** Requests the page may stop working on, by reason; told in the next microtask. */
  let cancels = new Map<CancelReason, number[]>();
  let emitting = false;
  // Which blocks the screen needs, and when the viewport last jumped
  let needed: Array<{ level: Level; b: number; rest: boolean }> = [];
  let previous: { first: number; last: number } | null = null;
  let lastJump = -Infinity;
  let timer = 0;
  // Filter values
  const labels: unknown[] = [];
  const valueRequests = new Map<number, ValueRequest>();
  const painted = new WeakMap<HTMLElement, string>();
  let ui: LevelsUi | null = null;
  /** Presses on a Retry button that were acted on when the pointer went down. */
  const retryPress = pressTracker();

  /** Tell the page, soon, that it need not answer a request. Only requests it has heard of. */
  function cancel(id: number, at: number, reason: CancelReason): void {
    if (at === 0) return;
    const list = cancels.get(reason);
    if (list) list.push(id);
    else cancels.set(reason, [id]);
    flushSoon();
  }

  function cancelBlocks(ids: readonly number[], reason: CancelReason): void {
    for (const id of ids) {
      const entry = pending.get(id);
      if (!entry) continue;
      pending.delete(id);
      cancel(id, entry.at, reason);
    }
  }

  /** Another server view (or none) is what the grid shows from now on. */
  function setCurrent(next: ServerView | null): void {
    // Rows this layer marked as rows of levels are plain rows again, before the next paint.
    if (current && current.store.view.serverLevels && !(next && next.store.view.serverLevels)) {
      ui?.clear();
    }
    current = next;
  }

  function createView(idField: string, state: QueryState, json: string, plan: Plan): ServerView {
    const c = config as Config;
    // Pages are what is asked for: with pagination a block is a page.
    const store = new ServerStore(
      c.pagination ? { ...c, blockSize: pageSize } : c,
      idField,
      plan.shape,
      labels,
      wantsOpen,
    );
    store.distinct = requestValues;
    for (const [id, entry] of pending) cancel(id, entry.at, stale ? 'refresh' : 'view');
    pending.clear();
    outbox = outbox.filter((id) => side.has(id));
    previous = null;
    lastJump = -Infinity;
    needed = [];
    for (const id of valueRequests.keys()) settleValues(id, null);
    if (c.pagination) {
      store.winStart = page * pageSize;
      store.winEnd = store.winStart + pageSize;
    }
    if (plan.shape.kind === 'pivot') {
      store.labelColumn = 'pivot:rows';
      store.labelOf = (level, meta) => keyText(plan.levelCols[level.depth], meta.key);
      store.totalLabel = () => (host ? host.msg('total') : '');
    }
    return { store, source: new ServerSource(store), state, json, plan, config: c };
  }

  /** The text of a group key: formatted like a cell of its column, or the words for no value. */
  function keyText(col: Col | undefined, key: AeGridGroupKey): string {
    const h = host;
    if (key === null) return h ? h.msg('groupEmpty') : '';
    if (key === '') return h ? h.msg('groupEmptyText') : '';
    return h && col ? h.format(key, col) : String(key);
  }

  /** The server view, while it is what the grid shows. */
  function live(): ServerView | null {
    return current && host && host.dataSource === current.source ? current : null;
  }

  // ---------------------------------------------------------------- requests

  function flushSoon(): void {
    // Not from inside a paint: a listener may answer at once, which paints.
    if (emitting) return;
    emitting = true;
    queueMicrotask(emitQueued);
  }

  function blockDetail(view: ServerView, id: number, entry: PendingBlock): unknown {
    const s = view.store;
    const level = entry.level;
    const start = entry.block * s.size;
    const state = view.state;
    const plan = view.plan;
    const detail: AeGridRowsRequestEventDetail = {
      requestId: id,
      startRow: start,
      endRow: level.known ? Math.min(start + s.size, level.count) : start + s.size,
      sort: copy(state.sort),
      ...requestFilters(state),
    };
    const kind = plan.shape.kind;
    if (kind === 'group') {
      detail.group = copy(state.group ?? []);
      detail.groupKeys = level.path.slice();
      detail.aggregates = copy(state.aggregates ?? []);
      if (plan.shape.total && level === s.root) detail.grandTotal = true;
    } else if (kind === 'pivot' && plan.pivot) {
      detail.pivot = copy(plan.pivot.config);
      detail.groupKeys = level.path.slice();
      detail.pivotSort = pivotSort(state.sort, plan);
    } else if (kind === 'tree') {
      const path = level.path;
      detail.parentId = path.length ? (path[path.length - 1] as AeGridRowId) : null;
      detail.parentIds = path.slice() as AeGridRowId[];
    }
    if (view.config.pagination) {
      // Counted from 1, like every page the grid's interface names.
      detail.page = page + 1;
      detail.pageSize = pageSize;
    }
    return detail;
  }

  /** Sort entries on generated pivot columns, read back into what they name. */
  function pivotSort(sort: readonly AeGridSortItem[], plan: Plan): AeGridRowsPivotSort[] {
    const out: AeGridRowsPivotSort[] = [];
    const values = plan.pivot ? plan.pivot.values : [];
    for (const item of sort) {
      const id = item.column;
      const base = { direction: item.direction, nulls: item.nulls ?? 'last' } as const;
      if (id === 'pivot:rows') {
        out.push({ by: 'rows', ...base });
        continue;
      }
      if (!id.startsWith('pivot:')) continue;
      const rest = id.slice(6);
      for (const value of values) {
        const suffix = `:${value.col.id}:${value.fn}`;
        if (rest === `total${suffix}`) {
          out.push({ by: 'total', column: value.col.id, aggregate: value.fn, ...base });
          break;
        }
        if (!rest.endsWith(suffix) || rest[0] !== '[') continue;
        try {
          const keys = normalizePath(JSON.parse(rest.slice(0, rest.length - suffix.length)));
          if (keys) {
            out.push({ by: 'value', keys, column: value.col.id, aggregate: value.fn, ...base });
            break;
          }
        } catch {
          // Not an id of this pivot.
        }
      }
    }
    return out;
  }

  function emitQueued(): void {
    emitting = false;
    const h = host;
    const told = cancels;
    cancels = new Map();
    if (h) {
      for (const [reason, requestIds] of told) {
        h.emit('ae-grid-rows-cancel', { requestIds, reason } satisfies AeGridRowsCancelEventDetail);
      }
    }
    const ids = outbox;
    outbox = [];
    if (!h) return;
    for (const id of ids) {
      const asked = side.get(id);
      if (asked) {
        asked.at = performance.now();
        h.emit('ae-grid-rows-request', {
          requestId: id,
          startRow: 0,
          endRow: MAX_REMOTE_ROWS,
          sort: [],
          filters: {},
          quickFilter: '',
          ...asked.extra,
        });
        continue;
      }
      const entry = pending.get(id);
      // Purged or evicted since it was queued: nobody waits for these rows any more.
      if (!entry || !current || entry.store !== current.store) continue;
      entry.at = performance.now();
      h.emit('ae-grid-rows-request', blockDetail(current, id, entry));
    }
    armExpiry();
  }

  const answerLimit = (): number => (config ? config.timeout : DEFAULT_TIMEOUT);

  function armExpiry(): void {
    if (!expiry && pending.size + side.size > 0) {
      expiry = window.setTimeout(onExpiry, answerLimit());
    }
  }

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
      cancel(id, entry.at, 'timeout');
      if (taken) failBlock(taken.view, taken.level, taken.b, taken.block, TIMEOUT_MESSAGE);
    }
    for (const [id, asked] of side) {
      if (asked.at === 0) continue;
      const due = asked.at + limit;
      if (due > now + 1) {
        next = Math.min(next, due);
        continue;
      }
      side.delete(id);
      cancel(id, asked.at, 'timeout');
      asked.handler.failed(host ? host.msg('remoteTimeout') : '');
    }
    if (next < Infinity) expiry = window.setTimeout(onExpiry, next - now);
  }

  function request(view: ServerView, level: Level, b: number): void {
    const id = nextId++;
    view.store.begin(level, b, id);
    pending.set(id, { store: view.store, level, block: b, at: 0 });
    outbox.push(id);
    flushSoon();
  }

  const isNeeded = (level: Level, b: number): boolean =>
    needed.some((entry) => entry.level === level && entry.b === b);

  function requestNeeded(): void {
    const view = live();
    if (!view) return;
    const s = view.store;
    let asked = false;
    for (const { level, b, rest } of needed) {
      const block = level.blocks.get(b);
      if (b * s.size >= level.count) continue;
      if (!block) request(view, level, b);
      // Rows a partial block does not have are on display: read the block again. The rows it
      // has stay until the answer is here.
      else if (rest && block.partial && !block.reloading && block.state === LOADED) {
        const id = nextId++;
        block.requestId = id;
        block.reloading = true;
        pending.set(id, { store: s, level, block: b, at: 0 });
        outbox.push(id);
        flushSoon();
      } else continue;
      asked = true;
    }
    if (asked) cancelBlocks(s.evict(isNeeded), 'evicted');
  }

  const onTimer = (): void => {
    timer = 0;
    const view = live();
    if (!view) return;
    const wait = lastJump + view.config.debounce - performance.now();
    if (wait > 0) timer = window.setTimeout(onTimer, wait);
    else requestNeeded();
  };

  // ---------------------------------------------------------------- showing changes

  /** A row and its ancestors, innermost first: where to look for it after rows moved. */
  function chainOf(s: ServerStore, viewIndex: number): Located[] {
    const chain: Located[] = [];
    const at = s.at(viewIndex);
    if (!at) return chain;
    chain.push(at);
    let level = at.level;
    for (let guard = 0; level.parent && guard <= MAX_SERVER_DEPTH; guard++) {
      chain.push({ level: level.parent, index: level.at });
      level = level.parent;
    }
    return chain;
  }

  /** View index of the first row of a chain that is on display, or -1. */
  function resolveChain(s: ServerStore, chain: readonly Located[]): number {
    for (const entry of chain) {
      const index = s.viewIndexAt(entry.level, entry.index);
      if (index >= 0) return index;
    }
    return -1;
  }

  /**
   * Change what is laid out (`change`) and show it: the view is adopted again, the active cell
   * stays on its row (or goes to the row that now hides it), and the row at the top of the
   * viewport stays where it is when rows above it came or went. `relocate` finds a row again
   * when its position inside its level changed (rows added or removed).
   */
  function reshape(
    view: ServerView,
    change: () => boolean | void,
    relocate?: (at: Located, id: AeGridRowId | null) => Located | null,
    swap = false,
  ): void {
    const h = host;
    const s = view.store;
    if (!h || h.dataSource !== view.source) {
      change();
      s.invalidate();
      if (swap) view.source = new ServerSource(s);
      return;
    }
    const active = h.active;
    const activeRow = active ? active.row : -1;
    const wasTotal = activeRow >= 0 && activeRow === s.totalIndex;
    const idOf = (chain: Located[]): AeGridRowId | null => {
      const first = chain[0];
      if (!first || !s.idField || s.stateAt(first.level, first.index) !== LOADED) return null;
      const id = s.rowAt(first.level, first.index)?.[s.idField];
      return isId(id) ? id : null;
    };
    const activeChain = activeRow >= 0 ? chainOf(s, activeRow) : [];
    const activeId = idOf(activeChain);
    const topRow = h.view.rowCount > 0 ? h.metrics.indexAt(h.virtualTop) : -1;
    const into = topRow >= 0 ? h.virtualTop - h.metrics.top(topRow) : 0;
    const topChain = topRow >= 0 ? chainOf(s, topRow) : [];
    const topId = idOf(topChain);
    if (change() === false) {
      // The content changed, nothing moved.
      h.repaint(true);
      return;
    }
    s.invalidate();
    const find = (chain: Located[], id: AeGridRowId | null): number => {
      if (relocate && chain.length > 0) {
        const moved = relocate(chain[0], id);
        if (moved) {
          const index = s.viewIndexAt(moved.level, moved.index);
          if (index >= 0) return index;
        }
        return resolveChain(s, chain.slice(1));
      }
      return resolveChain(s, chain);
    };
    if (swap) {
      view.source = new ServerSource(s);
      h.replaceSource(view.source, s.view);
    } else {
      h.refreshView();
    }
    if (active && activeRow >= 0) {
      const target = wasTotal ? s.totalIndex : find(activeChain, activeId);
      const now = h.active;
      if (target >= 0 && now && now.row !== target) {
        h.setActive(target, active.col.col.id, false, false);
      }
    }
    h.repaint(true);
    if (topRow > 0) {
      const target = find(topChain, topId);
      if (target >= 0 && target !== topRow) {
        h.scrollBy(0, h.metrics.top(target) + into - h.virtualTop);
      }
    }
  }

  /** The content changed, nothing moved: show it. */
  function show(view: ServerView): void {
    const h = host;
    if (!h || h.dataSource !== view.source) return;
    h.repaint(true);
  }

  function take(
    requestId: unknown,
  ): { view: ServerView; level: Level; b: number; block: Block } | null {
    if (typeof requestId !== 'number') return null;
    const entry = pending.get(requestId);
    if (!entry) return null;
    pending.delete(requestId);
    const block = entry.level.blocks.get(entry.block);
    // An answer to a view that is gone, or to a block that was dropped and asked for again.
    if (!current || entry.store !== current.store || !block || block.requestId !== requestId) {
      return null;
    }
    return { view: current, level: entry.level, b: entry.block, block };
  }

  function failBlock(
    view: ServerView,
    level: Level,
    b: number,
    block: Block,
    message: unknown,
  ): void {
    const s = view.store;
    s.fail(level, b, block, typeof message === 'string' ? message.slice(0, MAX_MESSAGE) : '');
    const start = b * s.size;
    if (host) {
      announce(
        host.msg('remoteFailed', { from: start + 1, to: Math.min(start + s.size, level.count) }),
      );
    }
    show(view);
  }

  function retry(view: ServerView, level: Level, b: number): void {
    const block = level.blocks.get(b);
    if (!block || block.state !== FAILED) return;
    view.store.drop(level, b);
    request(view, level, b);
    if (host) announce(host.msg('remoteLoading'));
    show(view);
  }

  // ---------------------------------------------------------------- answers

  /** What a server says about one group (or one row group of a pivot). */
  function groupMeta(view: ServerView, level: Level, entry: unknown): RowMeta | null {
    if (!isObject(entry)) return null;
    const key = toKey(entry.key);
    if (key === undefined) return null;
    const shape = view.plan.shape;
    const count = countOf(entry.count);
    const stated = countOf(entry.childCount);
    const holds = view.store.canHold(level);
    let kids = 0;
    if (holds) {
      if (stated !== null) kids = stated;
      // The rows of an innermost group are its children.
      else if (shape.kind === 'group' && level.depth === shape.depth - 1 && count !== null) {
        kids = count;
      } else kids = -1;
    }
    return {
      key,
      count: count ?? -1,
      kids,
      aggregates: isObject(entry.aggregates) ? entry.aggregates : null,
    };
  }

  /** What a row of a tree says about its children. */
  function treeMeta(view: ServerView, level: Level, row: Row | null): RowMeta | null {
    if (!row) return null;
    const stated = row[view.plan.shape.childField];
    let kids = 0;
    if (view.store.canHold(level)) {
      if (stated === true) kids = -1;
      else if (typeof stated === 'number' && stated > 0) kids = countOf(stated) ?? 0;
    }
    return { key: null, count: -1, kids, aggregates: null };
  }

  function totalMeta(input: unknown): RowMeta | null {
    if (!isObject(input)) return null;
    return {
      key: null,
      count: countOf(input.count) ?? -1,
      kids: 0,
      // The total row of a pivot has `values`, like its row groups.
      aggregates: isObject(input.aggregates)
        ? input.aggregates
        : isObject(input.values)
          ? input.values
          : null,
    };
  }

  /** The generated columns of a server's pivot, validated and capped. */
  function takePivotColumns(view: ServerView, response: Record<string, unknown>): boolean {
    const plan = view.plan.pivot;
    const given = response.pivotColumns;
    if (!plan || !applyPivot || !Array.isArray(given)) return false;
    const s = view.store;
    const cap = Math.min(
      MAX_SERVER_PIVOT_COLUMNS,
      typeof plan.config.maxColumns === 'number' ? plan.config.maxColumns : 1000,
    );
    const columns: ServerPivotResult['columns'] = [];
    const fields: string[] = [];
    const seen = new Set<string>();
    let dropped = 0;
    for (const raw of (given as unknown[]).slice(0, cap * 2 + 100)) {
      if (!isObject(raw) || typeof raw.field !== 'string' || raw.field === '') {
        dropped++;
        continue;
      }
      let value = plan.values.findIndex(
        (entry) => entry.col.id === raw.column && entry.fn === raw.aggregate,
      );
      if (value < 0 && raw.column === undefined && plan.values.length === 1) value = 0;
      if (value < 0) value = plan.values.findIndex((entry) => entry.col.id === raw.column);
      let keys: AeGridGroupKey[] | null = null;
      if (raw.total !== true) {
        const list = Array.isArray(raw.keys) ? (raw.keys as unknown[]) : [];
        keys = [];
        for (const entry of list.slice(0, plan.columns.length)) {
          const key = toKey(entry);
          keys.push(key === undefined ? null : key);
        }
        while (keys.length < plan.columns.length) keys.push(null);
      }
      const token = `${keys ? pathToken(keys) : 'total'}\u0001${value}`;
      if (value < 0 || seen.has(token) || columns.length >= cap) {
        dropped++;
        continue;
      }
      seen.add(token);
      columns.push({ keys, value });
      fields.push(raw.field.slice(0, MAX_FIELD));
    }
    if (dropped > 0) {
      warn(
        `provideRows(): ${dropped} pivot columns were ignored (not { field, keys, column, aggregate } of the pivot, repeated, or beyond pivot.maxColumns)`,
      );
    }
    const total = Math.max(columns.length, countOf(response.pivotColumnCount) ?? 0);
    const json = JSON.stringify([columns, fields, total]);
    if (pivotFor === s && json === pivotJson) return false;
    pivotFor = s;
    pivotJson = json;
    const ids = applyPivot({ columns, total, source: view.source, ready: true });
    const map = new Map<string, string>();
    for (let i = 0; i < ids.length && i < fields.length; i++) {
      if (ids[i]) map.set(ids[i], fields[i]);
    }
    s.pivotFields = map;
    return true;
  }

  /** Show a pivot's row-label column before the server has said which columns there are. */
  function syncPivot(view: ServerView | null): void {
    if (!applyPivot) return;
    if (!view || view.plan.shape.kind !== 'pivot') {
      if (pivotFor) applyPivot(null);
      pivotFor = null;
      pivotJson = '';
      return;
    }
    if (pivotFor === view.store) return;
    // The columns of the view before this one stay until the server names the new ones, when
    // the pivot is the same: sorting a pivot must not blank its columns.
    const kept =
      pivotFor && pivotJson && pivotConfig === JSON.stringify(view.plan.pivot?.config ?? null)
        ? (JSON.parse(pivotJson) as unknown[])
        : null;
    pivotFor = view.store;
    pivotConfig = JSON.stringify(view.plan.pivot?.config ?? null);
    if (kept && Array.isArray(kept[0]) && Array.isArray(kept[1])) {
      const columns = kept[0] as ServerPivotResult['columns'];
      const fields = kept[1] as string[];
      const total = typeof kept[2] === 'number' ? kept[2] : columns.length;
      const ids = applyPivot({ columns, total, source: view.source, ready: true });
      const map = new Map<string, string>();
      for (let i = 0; i < ids.length && i < fields.length; i++) {
        if (ids[i]) map.set(ids[i], fields[i]);
      }
      view.store.pivotFields = map;
      return;
    }
    pivotJson = '';
    applyPivot({ columns: [], total: 0, source: view.source, ready: false });
  }

  function provideBlock(
    taken: { view: ServerView; level: Level; b: number; block: Block },
    response: unknown,
  ): boolean {
    const { view, level, b, block } = taken;
    const s = view.store;
    const grouped = s.shape.kind === 'pivot' || s.groupLevel(level);
    const list = isObject(response) ? (grouped ? response.groups : response.rows) : undefined;
    if (!isObject(response) || !Array.isArray(list)) {
      warn(
        grouped
          ? 'provideRows() needs { groups: [...] } for the groups of a level; the block is shown as failed'
          : 'provideRows() needs { rows: [...] }; the block is shown as failed',
      );
      failBlock(view, level, b, block, grouped ? NO_GROUPS_MESSAGE : NO_ROWS_MESSAGE);
      return false;
    }
    const start = b * s.size;
    let odd = false;
    const rows: Array<Row | null> = [];
    let meta: Array<RowMeta | null> | null = s.keyed(level) ? [] : null;
    for (const entry of (list as unknown[]).slice(0, s.size)) {
      if (grouped) {
        const info = groupMeta(view, level, entry);
        if (!info) odd = true;
        const values = isObject(entry) && isObject(entry.values) ? entry.values : null;
        rows.push(info ? (values ?? info.aggregates ?? {}) : null);
        (meta as Array<RowMeta | null>).push(info);
      } else if (isObject(entry)) {
        rows.push(entry);
        if (meta) meta.push(treeMeta(view, level, entry));
      } else {
        rows.push(null);
        if (meta) meta.push(null);
        odd = true;
      }
    }
    if (meta && meta.length === 0) meta = [];
    if (odd) {
      warn(
        grouped
          ? 'provideRows(): groups that are not { key, ... } with a text, number, boolean or null key are shown empty'
          : 'provideRows(): rows that are not objects are shown empty',
      );
    }
    if (list.length > s.size) {
      warn(`provideRows(): more than ${s.size} rows were given; the extra rows were ignored`);
    }
    const before = level.count;
    const wasKnown = level.known;
    const stated = response.rowCount === undefined ? null : countOf(response.rowCount);
    if (response.rowCount !== undefined && stated === null) {
      warn('provideRows(): rowCount must be a non-negative number and was ignored');
    }
    const total = level === s.root && s.shape.total ? totalMeta(response.total) : null;
    const hadTotal = s.total !== null;
    const openBefore = s.openCount;
    const apply = (): void => {
      if (stated !== null) {
        level.count = stated;
        level.known = true;
      } else if (!level.known) {
        level.seenEnd = Math.max(level.seenEnd, start + rows.length);
        if (rows.length < s.size) {
          // Fewer rows than asked for: this is the end.
          level.count = level.seenEnd;
          level.known = true;
        } else {
          level.count = Math.min(MAX_REMOTE_ROWS, level.seenEnd + 1);
        }
      }
      // A short answer where the count is known leaves the missing rows empty; it is not asked again.
      s.fill(level, b, block, rows, meta);
      cancelBlocks(s.trim(level), 'removed');
      if (total) s.total = total;
      if (level === s.root) clampPage(view);
      // A row that was opened and has no children after all is a leaf.
      if (level.parent && level.known && level.count === 0) {
        const above = s.metaAt(level.parent, level.at);
        if (above) above.kids = 0;
        s.detach(level.parent, level.at);
      }
    };
    const columnsChanged = takePivotColumns(view, response);
    const h = host;
    const activeBefore = h && h.dataSource === view.source ? (h.active?.row ?? -1) : -1;
    const activeAt = activeBefore >= 0 ? s.at(activeBefore) : null;
    const mine =
      activeAt !== null &&
      ((activeAt.level === level && activeAt.index >= start && activeAt.index < start + s.size) ||
        // The row whose children these are.
        (level.parent === activeAt.level && level.at === activeAt.index));
    // Rows come and go only when a count changed, the total row arrived or rows opened.
    reshape(view, () => {
      apply();
      return (
        columnsChanged ||
        before !== level.count ||
        wasKnown !== level.known ||
        hadTotal !== (s.total !== null) ||
        openBefore !== s.openCount
      );
    });
    if (mine && h) announce(h.msg('remoteLoaded'));
    syncPage();
    return true;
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
    const view = current;
    if (!h || !view) return Promise.resolve(null);
    const id = nextId++;
    return new Promise((resolve) => {
      if (valueRequests.size >= MAX_VALUE_REQUESTS) {
        settleValues(valueRequests.keys().next().value as number, null);
      }
      const expire = window.setTimeout(() => settleValues(id, null), VALUES_TIMEOUT);
      valueRequests.set(id, { resolve, col, limit, store: view.store, timer: expire });
      const detail: AeGridFilterValuesRequestEventDetail = {
        requestId: id,
        columnId: col.id,
        field: col.field,
        limit,
        ...requestFilters(view.state),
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
    const view = live();
    if (!view) return;
    const s = view.store;
    const at = s.at(viewIndex);
    if (!at) return;
    const msg = (host as GridHost).msg;
    const stored = s.block(at.level, at.index)?.message ?? '';
    const message =
      stored === TIMEOUT_MESSAGE
        ? msg('remoteTimeout')
        : stored === NO_ROWS_MESSAGE
          ? msg('remoteNoRows')
          : stored === NO_GROUPS_MESSAGE
            ? msg('serverNoGroups')
            : stored;
    const key = `${at.level.slot}\u0000${Math.floor(at.index / s.size)}\u0000${message}`;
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

  // ---------------------------------------------------------------- open rows

  function remember(path: AeGridGroupKey[], expanded: boolean): void {
    const token = pathToken(path);
    toggled.delete(token);
    if (expanded === defaultOpen) return;
    toggled.set(token, path);
    if (toggled.size > MAX_SERVER_TOGGLED) {
      toggled.delete(toggled.keys().next().value as string);
      warn(
        `more than ${MAX_SERVER_TOGGLED} rows differ from the default expansion; the oldest are not remembered`,
      );
    }
  }

  /** Open or close one row. Returns whether its state is now `expanded`. */
  function setOpen(
    view: ServerView,
    level: Level,
    index: number,
    expanded: boolean,
    source: AeGridChangeSource,
  ): boolean {
    const s = view.store;
    const h = host;
    const meta = s.metaAt(level, index);
    const path = s.pathOf(level, index);
    if (!meta || !path || meta.kids === 0 || !s.canHold(level)) return false;
    if (level.open.has(index) === expanded) return true;
    if (expanded && s.openCount >= MAX_OPEN_LEVELS) {
      warn(`at most ${MAX_OPEN_LEVELS} rows can be open at once; close some first`);
      if (h) announce(h.msg('serverOpenLimit', { limit: MAX_OPEN_LEVELS }));
      return false;
    }
    remember(path, expanded);
    let done = true;
    reshape(view, () => {
      if (expanded) done = s.attach(level, index) !== null;
      else s.detach(level, index);
    });
    if (!done) {
      remember(path, false);
      return false;
    }
    if (h) {
      // What was opened is not here yet: say that it is on its way ("Rows loaded" follows).
      const child = expanded ? s.childOf(level, index) : undefined;
      const head = child?.blocks.get(0);
      if (child && (!head || head.state === LOADING)) announce(h.msg('remoteLoading'));
      h.viewChanged('expand', source);
      h.emit('ae-grid-expand', {
        rowIndex: s.viewIndexAt(level, index),
        path,
        expanded,
        rowCount: h.view.rowCount,
        source,
      } satisfies AeGridExpandEventDetail);
    }
    return true;
  }

  // ---------------------------------------------------------------- pagination

  function pageCount(view: ServerView): number | null {
    const root = view.store.root;
    return root.known ? Math.max(1, Math.ceil(root.count / pageSize)) : null;
  }

  /** Keep the page inside the result once its size is known, and the window on the page. */
  function clampPage(view: ServerView): void {
    if (!view.config.pagination) return;
    const count = pageCount(view);
    if (count !== null && page >= count) page = count - 1;
    const s = view.store;
    s.winStart = page * pageSize;
    s.winEnd = s.winStart + pageSize;
    // A result of unknown length reaches at least to the page that is asked for.
    if (!s.root.known) s.root.count = Math.max(s.root.count, s.winStart + 1);
    s.invalidate();
  }

  function pageInfoOf(view: ServerView): NonNullable<ReturnType<PageSource['info']>> {
    const root = view.store.root;
    const first = page * pageSize;
    const shown = Math.max(0, Math.min(pageSize, root.count - first));
    return {
      page,
      pageSize,
      pageCount: pageCount(view),
      rowCount: root.known ? root.count : null,
      from: shown > 0 ? first + 1 : 0,
      to: shown > 0 ? first + shown : 0,
    };
  }

  /** The pagination layer shows the page and tells the page of the document about it. */
  function syncPage(): void {
    const by = pageSource;
    pageSource = 'api';
    if (current && current.config.pagination) layer.onPage?.(by);
  }

  /** `pagination` was set, or `remote` was: where the pages start. */
  function adoptPaging(was: ServerPaging | null, restart: boolean): void {
    const now = config ? config.pagination : null;
    if (!now) {
      page = 0;
      return;
    }
    if (restart || !was || was.pageSize !== now.pageSize) pageSize = now.pageSize;
    if (restart || !was) {
      page = now.page ?? 0;
      // A view that was assigned before rows were paged said where to be.
      if (!was && heldPage) {
        if (heldPage.pageSize !== undefined) pageSize = heldPage.pageSize;
        if (heldPage.page !== undefined) page = heldPage.page;
        pageFromView = true;
      }
    }
    heldPage = null;
  }

  /** Show another page of the same server view. */
  function turnPage(view: ServerView, source: AeGridChangeSource, was?: ServerSource): void {
    const h = host;
    pageSource = source;
    clampPage(view);
    previous = null;
    if (!h || h.dataSource !== (was ?? view.source)) return;
    const active = h.active;
    // Another page size is another store: its blocks are the pages.
    if (was) h.replaceSource(view.source, view.store.view);
    else h.refreshView();
    // A page starts at its top: the rows are others.
    h.scrollBy(0, -h.virtualTop);
    if (active && active.row >= 0 && h.view.rowCount > 0) {
      h.setActive(0, active.col.col.id, false, true);
    }
    h.repaint(true);
    h.viewChanged('pagination', source);
    syncPage();
  }

  function setPage(input: number, source: AeGridChangeSource): boolean {
    const view = current;
    if (!view || !view.config.pagination) return false;
    if (typeof input !== 'number' || !Number.isFinite(input)) {
      warn(`page ${describe(input)} is not a page number and was ignored`);
      return false;
    }
    const count = pageCount(view);
    const max = count === null ? Math.floor((MAX_REMOTE_ROWS - 1) / pageSize) : count - 1;
    const next = Math.max(0, Math.min(max, Math.floor(input)));
    if (next === page) return false;
    page = next;
    turnPage(view, source);
    return true;
  }

  function setPageSize(input: number, source: AeGridChangeSource): boolean {
    const view = current;
    if (!view || !view.config.pagination) return false;
    if (typeof input !== 'number' || !Number.isFinite(input)) {
      warn(`pageSize ${describe(input)} is not a number and was ignored`);
      return false;
    }
    const next = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.round(input)));
    if (next === pageSize) return false;
    // The page that holds the row that was first on display.
    const first = page * pageSize;
    pageSize = next;
    page = Math.floor(first / next);
    const old = view.store.root;
    const fresh = createView(view.store.idField, view.state, view.json, view.plan);
    fresh.store.root.count = old.count;
    fresh.store.root.known = old.known;
    fresh.store.root.seenEnd = old.seenEnd;
    setCurrent(fresh);
    syncPivot(fresh);
    turnPage(fresh, source, view.source);
    return true;
  }

  // ---------------------------------------------------------------- rows added and removed

  function applyChanges(input: unknown): AeGridRowChangesResult {
    const result: AeGridRowChangesResult = { added: 0, updated: 0, removed: 0, missed: 0 };
    const view = current;
    if (!view || !isObject(input)) {
      if (view && input !== undefined && input !== null) {
        warn('applyRowChanges() needs { add, update, remove } and did nothing');
      }
      return result;
    }
    const s = view.store;
    const shape = s.shape;
    if (shape.kind === 'pivot') {
      warn('applyRowChanges(): the rows of a pivot are computed by the server; refresh instead');
      return result;
    }
    const list = (value: unknown, what: string): unknown[] => {
      if (value === undefined || value === null) return [];
      if (!Array.isArray(value)) {
        warn(`applyRowChanges(): ${what} must be an array and was ignored`);
        return [];
      }
      if (value.length > MAX_ROW_CHANGES) {
        warn(`applyRowChanges(): only the first ${MAX_ROW_CHANGES} entries of ${what} are used`);
      }
      return value.slice(0, MAX_ROW_CHANGES) as unknown[];
    };
    const metaOf = (level: Level, row: Row): RowMeta | null =>
      s.keyed(level) ? treeMeta(view, level, row) : null;
    const dataLevel = (level: Level): boolean => !s.groupLevel(level);

    // Updates: a loaded row with the same id is replaced. Nothing moves.
    let content = false;
    for (const raw of list(input.update, 'update')) {
      const id = isObject(raw) && s.idField ? raw[s.idField] : undefined;
      const at = isId(id) ? s.decode(s.indexOfId(id)) : null;
      if (!isObject(raw) || !at || s.stateAt(at.level, at.index) !== LOADED) {
        result.missed++;
        continue;
      }
      s.replace(at.level, at.index, raw, metaOf(at.level, raw));
      result.updated++;
      content = true;
    }

    // What the server says about groups: counts and aggregates of loaded group rows.
    for (const raw of list(input.groups, 'groups')) {
      const path = isObject(raw) ? normalizePath(raw.groupKeys) : null;
      const at = path && shape.kind === 'group' ? s.find(path) : null;
      // No keys: the grand-total row.
      const all = isObject(raw) && Array.isArray(raw.groupKeys) && raw.groupKeys.length === 0;
      const meta =
        all && shape.kind === 'group' ? s.total : at ? s.metaAt(at.level, at.index) : null;
      if (!isObject(raw) || !meta) {
        result.missed++;
        continue;
      }
      const count = countOf(raw.count);
      if (count !== null) meta.count = count;
      if (isObject(raw.aggregates)) meta.aggregates = raw.aggregates;
      result.updated++;
      content = true;
    }

    // Removals, by level.
    const removals = new Map<Level, Set<number>>();
    const removedIds: AeGridRowId[] = [];
    for (const id of list(input.remove, 'remove')) {
      const at = isId(id) ? s.decode(s.indexOfId(id)) : null;
      const indices = at ? removals.get(at.level) : undefined;
      if (
        !at ||
        !isId(id) ||
        s.stateAt(at.level, at.index) !== LOADED ||
        (indices && indices.has(at.index))
      ) {
        result.missed++;
        continue;
      }
      if (indices) indices.add(at.index);
      else removals.set(at.level, new Set([at.index]));
      removedIds.push(id);
    }
    /** A level that is kept but closed is out of date after a change inside it. */
    const outdated = (level: Level | null): void => {
      if (level && !s.shown(level)) cancelBlocks(s.reset(level), 'removed');
    };

    // Additions go into one level, at one place.
    const adds: Array<{ row: Row; meta: RowMeta | null }> = [];
    let target: Level | null = null;
    const given = list(input.add, 'add');
    if (given.length > 0) {
      if (shape.kind === 'tree') {
        const parent = input.parentId;
        if (parent === undefined || parent === null) target = s.root;
        else if (isId(parent)) {
          const at = s.decode(s.indexOfId(parent));
          target = at ? (s.childOf(at.level, at.index) ?? null) : null;
          if (target && !s.shown(target)) target = null;
          // A parent that is closed takes the rows as a number: it has more children now.
          if (at && !target) {
            const meta = s.metaAt(at.level, at.index);
            const path = s.pathOf(at.level, at.index);
            outdated(path ? s.levelOf(path) : null);
            if (meta) {
              meta.kids =
                meta.kids > 0 ? meta.kids + given.length : meta.kids === 0 ? given.length : -1;
              result.added += given.length;
              content = true;
            }
          }
        }
      } else if (shape.kind === 'group' && shape.depth > 0) {
        const path = normalizePath(input.groupKeys);
        target = path && path.length === shape.depth ? s.levelOf(path) : null;
        if (target && !s.shown(target)) {
          outdated(target);
          target = null;
        }
        // A group that is closed counts the rows: its number is what is shown of it.
        if (!target && path && path.length === shape.depth) {
          const at = s.find(path);
          const meta = at ? s.metaAt(at.level, at.index) : null;
          if (meta) {
            if (meta.count >= 0) meta.count += given.length;
            if (meta.kids > 0) meta.kids += given.length;
            // The groups above it stand for more rows too.
            for (let depth = path.length - 1; depth > 0; depth--) {
              const above = s.find(path.slice(0, depth));
              const outer = above ? s.metaAt(above.level, above.index) : null;
              if (outer && outer.count >= 0) outer.count += given.length;
            }
            if (s.total && s.total.count >= 0) s.total.count += given.length;
            result.added += given.length;
            content = true;
          }
        }
      } else {
        target = s.root;
      }
      if (target && dataLevel(target)) {
        for (const raw of given) {
          if (isObject(raw)) adds.push({ row: raw, meta: metaOf(target, raw) });
          else result.missed++;
        }
      } else if (result.added === 0) {
        result.missed += given.length;
      }
    }
    const moves = removals.size > 0 || adds.length > 0;
    if (!moves) {
      if (content) show(view);
      return result;
    }
    const levelsOf = new Set<Level>(removals.keys());
    if (target && adds.length > 0) levelsOf.add(target);
    // Where each row of a level goes: by id, which is all that is stable across the move.
    reshape(
      view,
      () => {
        for (const level of levelsOf) {
          const gone = [...(removals.get(level) ?? [])].sort((a, b) => a - b);
          const mine = level === target ? adds : [];
          const end = level.known ? level.count - gone.length : level.seenEnd - gone.length;
          const stated =
            typeof input.addIndex === 'number' && Number.isFinite(input.addIndex)
              ? Math.max(0, Math.floor(input.addIndex))
              : end;
          const position = Math.max(0, Math.min(stated, end));
          cancelBlocks(s.splice(level, gone, position, mine), 'removed');
          const delta = mine.length - gone.length;
          result.removed += gone.length;
          result.added += mine.length;
          // The rows above know how many they stand for. They are found by key: a level that
          // is kept but closed does not know where its row is.
          const path = level.path;
          for (let depth = path.length; depth > 0; depth--) {
            const above = s.find(path.slice(0, depth));
            const meta = above ? s.metaAt(above.level, above.index) : null;
            if (!above || !meta) continue;
            if (meta.count >= 0) meta.count = Math.max(0, meta.count + delta);
            if (depth < path.length) continue;
            if (meta.kids > 0) meta.kids = Math.max(0, meta.kids + delta);
            // A row that lost its last child is a leaf.
            if (meta.kids === 0 && level.count === 0) s.detach(above.level, above.index);
          }
          if (s.total && s.total.count >= 0 && shape.kind === 'group') {
            s.total.count = Math.max(0, s.total.count + delta);
          }
        }
        if (view.config.pagination) clampPage(view);
      },
      (at, id) => {
        if (id !== null) return s.decode(s.indexOfId(id));
        return levelsOf.has(at.level) ? null : at;
      },
      true,
    );
    if (removedIds.length > 0 && host) {
      // A row that is gone is not selected any more.
      const element = host.element as HTMLElement & { selectedRowIds?: AeGridRowId[] };
      const selected = element.selectedRowIds;
      if (Array.isArray(selected) && selected.length > 0) {
        const gone = new Set(removedIds);
        const kept = selected.filter((id) => !gone.has(id));
        if (kept.length !== selected.length) element.selectedRowIds = kept;
      }
    }
    syncPage();
    return result;
  }

  const layer: RemoteLayer = {
    name: 'remote',

    connect(h) {
      host = h;
      h.setRowPainter(ROW_REMOTE_ERROR, { paint: paintError });
      ui = createLevelsUi({
        host: h,
        store: () => live()?.store ?? null,
        levelCols: () => live()?.plan.levelCols ?? [],
        aggregates: () => live()?.plan.aggregates ?? [],
        keyText,
        toggle: (level, index, expanded) => {
          const view = live();
          return view ? setOpen(view, level, index, expanded, 'user') : false;
        },
      });
      h.setRowPainter(ROW_SERVER_GROUP, { paint: ui.paintGroup });
      h.setRowPainter(ROW_SERVER_TOTAL, { paint: ui.paintTotal });
      // The Retry button of rows that failed asks again when the pointer goes down on it, and
      // on a click that no press came before (`click()`, assistive technology).
      h.body.addEventListener('click', (event) => {
        if (retryPress.ends() || event.button !== 0 || !fromClass(event, 'retry-button')) return;
        const view = live();
        const i = rowIndexOf(event, h);
        if (!view || i < 0 || i >= view.store.viewCount) return;
        if (view.store.view.kindAt(i) !== ROW_REMOTE_ERROR) return;
        const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
        if (colId !== undefined) h.setActive(i, colId, holdsFocus(h.body), false);
        const at = view.store.at(i);
        if (at) retry(view, at.level, Math.floor(at.index / view.store.size));
      });
    },

    disconnect() {
      clearTimeout(timer);
      timer = 0;
      clearTimeout(expiry);
      expiry = 0;
    },

    get config() {
      return config ? publicConfig(config) : null;
    },

    configure(input) {
      const was = config;
      config = normalize(input);
      refusePagination(input);
      stale = true;
      if (config) config.pagination = paging;
      adoptPaging(was ? was.pagination : null, false);
      if (!config) {
        for (const [id, entry] of pending) cancel(id, entry.at, 'view');
        setCurrent(null);
        pending.clear();
        outbox = outbox.filter((id) => side.has(id));
        syncPivot(null);
      }
    },

    source(idField) {
      if (!config) return null;
      if (!current || stale || current.store.idField !== idField) {
        const plan = current && !stale ? current.plan : planOf(lastExtras);
        const state = current ? current.state : queryState(null);
        const next = createView(idField, state, JSON.stringify(state), plan);
        // The same rows, read again or paged another way: their number is the best guess.
        if (current && current.config === config) {
          next.store.root.count = current.store.root.count;
          next.store.root.known = current.store.root.known;
          next.store.root.seenEnd = current.store.root.seenEnd;
        }
        stale = false;
        setCurrent(next);
        // A page that is not the first is asked for also while nobody knows how many there are.
        clampPage(next);
        syncPivot(next);
      }
      return (current as ServerView).source;
    },

    get view() {
      return current ? current.store.view : null;
    },

    serves(extras) {
      const plan = planOf(extras);
      const kind = plan.shape.kind;
      return { group: kind === 'group', tree: kind === 'tree', pivot: kind === 'pivot' };
    },

    get levels() {
      return current !== null && current.plan.shape.kind !== 'flat';
    },

    run(query, idField, extras) {
      if (!config) return null;
      if (extras) lastExtras = extras;
      const plan = planOf(lastExtras);
      // Other levels have other rows: what was remembered about open rows no longer applies. A
      // view that was just assigned brought its own, for the levels it sets.
      if (signature !== undefined && signature !== plan.signature) toggled.clear();
      signature = plan.signature;
      const state = serverState(query, plan);
      const json = JSON.stringify(state);
      const old = current;
      if (!old || stale || old.store.idField !== idField || old.json !== json) {
        // Another result starts at its first page; the same one read again stays where it is,
        // and a view that was just assigned says where it is.
        if (old && !stale && old.json !== json && !pageFromView) page = 0;
        pageFromView = false;
        const next = createView(idField, state, json, plan);
        // The same rows in another order, or read again: their number is the best guess there
        // is. Other filters: back to what was declared, until the server says.
        const sameRows =
          !!old &&
          old.config === config &&
          old.plan.shape.kind === plan.shape.kind &&
          JSON.stringify([
            state.filters,
            state.quickFilter,
            state.advancedFilter,
            state.rowFilterSerial,
            state.group,
            state.pivot,
          ]) ===
            JSON.stringify([
              old.state.filters,
              old.state.quickFilter,
              old.state.advancedFilter,
              old.state.rowFilterSerial,
              old.state.group,
              old.state.pivot,
            ]);
        if (old && sameRows) {
          next.store.root.count = old.store.root.count;
          next.store.root.known = old.store.root.known;
          next.store.root.seenEnd = old.store.root.seenEnd;
        }
        stale = false;
        setCurrent(next);
        clampPage(next);
        syncPivot(next);
      }
      const now = current as ServerView;
      return { source: now.source, view: now.store.view };
    },

    purge() {
      if (config) stale = true;
    },

    provide(requestId, response) {
      if (typeof requestId === 'number') {
        const asked = side.get(requestId);
        if (asked) {
          side.delete(requestId);
          return asked.handler.done(response);
        }
      }
      const taken = take(requestId);
      if (!taken) return false;
      return provideBlock(taken, response);
    },

    fail(requestId, message) {
      if (typeof requestId === 'number') {
        const asked = side.get(requestId);
        if (asked) {
          side.delete(requestId);
          asked.handler.failed(typeof message === 'string' ? message.slice(0, MAX_MESSAGE) : '');
          return true;
        }
      }
      const taken = take(requestId);
      if (!taken) return false;
      failBlock(taken.view, taken.level, taken.b, taken.block, message);
      return true;
    },

    provideValues(requestId, response) {
      if (typeof requestId !== 'number') return false;
      const entry = valueRequests.get(requestId);
      if (!entry) return false;
      const store = current ? current.store : null;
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

    // ---------------------------------------------------------------- server slice

    refreshLevel(input) {
      const view = current;
      if (!view || !isObject(input)) return false;
      const s = view.store;
      let level: Level | null = null;
      if (input.parentId !== undefined && input.parentId !== null) {
        const at = isId(input.parentId) ? s.decode(s.indexOfId(input.parentId)) : null;
        level = at ? (s.childOf(at.level, at.index) ?? null) : null;
      } else {
        const keys = Array.isArray(input.groupKeys) ? input.groupKeys : [];
        const path = keys.length === 0 ? [] : normalizePath(keys);
        level = path ? s.levelOf(path) : null;
      }
      if (!level) return false;
      cancelBlocks(s.purge(level), 'refresh');
      if (host) announce(host.msg('remoteLoading'));
      show(view);
      return true;
    },

    setAll(expanded, source) {
      if (defaultOpen === expanded && toggled.size === 0) return;
      defaultOpen = expanded;
      toggled.clear();
      const view = live();
      const h = host;
      if (!view || !h) {
        current?.store.invalidate();
        return;
      }
      const s = view.store;
      reshape(view, () => {
        const visit = (level: Level, depth: number): void => {
          for (const [b, block] of level.blocks) {
            if (block.state !== LOADED) continue;
            s.reconcile(level, b * s.size, b * s.size + block.rows.length);
          }
          if (depth >= MAX_SERVER_DEPTH) return;
          for (const child of level.open.values()) visit(child, depth + 1);
        };
        visit(s.root, 0);
      });
      h.viewChanged('expand', source);
      h.emit('ae-grid-expand', {
        rowIndex: -1,
        path: null,
        expanded,
        rowCount: h.view.rowCount,
        source,
      } satisfies AeGridExpandEventDetail);
      const groups = s.shape.kind === 'group';
      announce(
        h.msg(
          groups
            ? expanded
              ? 'allGroupsExpanded'
              : 'allGroupsCollapsed'
            : expanded
              ? 'allRowsExpanded'
              : 'allRowsCollapsed',
        ),
      );
    },

    setRowExpanded(rowIndex, expanded, source) {
      const view = live();
      const at = view ? view.store.at(rowIndex) : null;
      return view && at ? setOpen(view, at.level, at.index, expanded, source) : false;
    },

    setPathExpanded(input, expanded, source) {
      const path = normalizePath(input);
      if (!path) {
        warn(`key path ${describe(input)} was ignored`);
        return;
      }
      const view = live();
      const at = view ? view.store.find(path) : null;
      if (view && at) {
        const on = view.store.viewIndexAt(at.level, at.index) >= 0;
        if (on && setOpen(view, at.level, at.index, expanded, source)) return;
      }
      // Not loaded (yet): remembered for when its row arrives.
      remember(path, expanded);
      host?.viewChanged('expand', source);
    },

    describeRow(rowIndex, format) {
      const view = live();
      return view && ui ? ui.describeRow(rowIndex, format) : null;
    },

    treeInfo(rowIndex) {
      const view = live();
      const kind = view ? view.plan.shape.kind : 'flat';
      // The row groups of a pivot are a tree too.
      if (!view || (kind !== 'tree' && kind !== 'pivot')) return null;
      const s = view.store;
      const at = s.at(rowIndex);
      const meta = at ? s.metaAt(at.level, at.index) : null;
      if (!at || !meta) return null;
      const parent = at.level.path;
      return {
        level: at.level.depth,
        // -1: the row has children, and the server has not said how many.
        childCount: meta.kids,
        descendantCount: -1,
        expanded: at.level.open.has(at.index),
        parentId:
          parent.length === 0
            ? null
            : kind === 'pivot'
              ? JSON.stringify(parent)
              : (parent[parent.length - 1] as AeGridRowId),
      };
    },

    pivotInfo(rowIndex) {
      const view = live();
      if (!view || view.plan.shape.kind !== 'pivot') return null;
      const s = view.store;
      if (s.total && rowIndex === s.totalIndex) {
        return { path: [], level: 0, count: Math.max(0, s.total.count), total: true };
      }
      const at = s.at(rowIndex);
      const meta = at ? s.metaAt(at.level, at.index) : null;
      if (!at || !meta) return null;
      return {
        path: [...at.level.path, meta.key],
        level: at.level.depth,
        count: meta.count,
        total: false,
      };
    },

    applyChanges,

    onPage: null,

    setPaging(next, restart) {
      const was = config ? config.pagination : null;
      paging = next;
      if (!config) return false;
      config.pagination = next;
      adoptPaging(was, restart);
      stale = true;
      return true;
    },

    paging: {
      info: () => (current && current.config.pagination ? pageInfoOf(current) : null),
      goTo: (to, source) => setPage(to, source),
      setSize: (size, source) => setPageSize(size, source),
    },

    bindPivot(apply) {
      applyPivot = apply;
    },

    askRows(extra, handler) {
      if (side.size >= MAX_SIDE_REQUESTS) return 0;
      const id = nextId++;
      side.set(id, { handler, extra, at: 0 });
      outbox.push(id);
      flushSoon();
      return id;
    },

    cancelAsk(requestId) {
      const asked = side.get(requestId);
      if (!asked) return;
      side.delete(requestId);
      cancel(requestId, asked.at, 'removed');
    },

    viewState() {
      const state: Record<string, unknown> = {};
      if (!current) return state;
      if (current.plan.shape.kind !== 'flat') {
        // The open rows of a server's levels are this layer's; the grouping layer's are not shown.
        state.expansion =
          defaultOpen || toggled.size > 0
            ? {
                default: defaultOpen ? 'expanded' : 'collapsed',
                toggled: [...toggled.values()].map((path) => path.slice()),
              }
            : undefined;
      }
      return state;
    },

    applyView(view) {
      const c = config;
      defaultOpen = false;
      toggled.clear();
      signature = undefined;
      const expansion = view.expansion;
      if (isObject(expansion)) {
        if (expansion.default === 'expanded') defaultOpen = true;
        if (Array.isArray(expansion.toggled)) {
          for (const raw of expansion.toggled.slice(0, MAX_SERVER_TOGGLED) as unknown[]) {
            const path = normalizePath(raw);
            if (
              path &&
              path.every((key) => typeof key !== 'string' || key.length <= MAX_KEY_LENGTH)
            ) {
              toggled.set(pathToken(path), path);
            }
          }
        }
      }
      const sizeOf = (value: unknown): number | undefined =>
        typeof value === 'number' && Number.isFinite(value)
          ? Math.max(1, Math.min(MAX_PAGE_SIZE, Math.round(value)))
          : undefined;
      const pageOf = (value: unknown): number | undefined =>
        typeof value === 'number' && Number.isFinite(value)
          ? Math.min(MAX_REMOTE_ROWS, Math.max(0, Math.floor(value)))
          : undefined;
      // `view.pagination` is `{ page, pageSize }` with the page counted from 1; the pagination
      // layer says what is wrong with one that is not.
      const saved = isObject(view.pagination) ? view.pagination : {};
      const wholeIn = (value: unknown, max: number): number | undefined =>
        typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max
          ? value
          : undefined;
      const namedPage = wholeIn(saved.page, Number.MAX_SAFE_INTEGER);
      const savedPage = namedPage === undefined ? undefined : pageOf(namedPage - 1);
      const savedSize = sizeOf(wholeIn(saved.pageSize, MAX_LOCAL_PAGE_SIZE));
      if (!c || !c.pagination) {
        // Kept for when rows are paged: `view` may be assigned before `remote`.
        const held = { page: savedPage, pageSize: savedSize };
        heldPage = held.page === undefined && held.pageSize === undefined ? null : held;
      }
      if (!c) return false;
      let moved = false;
      if (c.pagination) {
        const size = savedSize ?? c.pagination.pageSize;
        const to = savedPage ?? 0;
        moved = size !== pageSize || to !== page;
        // Another page size is another store: its blocks are the pages.
        if (size !== pageSize) stale = true;
        pageSize = size;
        page = Math.min(to, Math.floor((MAX_REMOTE_ROWS - 1) / size));
        pageFromView = true;
      }
      // The open rows of the levels on display follow the view at once.
      if (current) {
        const s = current.store;
        if (moved) clampPage(current);
        const visit = (level: Level, depth: number): void => {
          for (const [b, block] of level.blocks) {
            if (block.state !== LOADED) continue;
            s.reconcile(level, b * s.size, b * s.size + block.rows.length);
          }
          if (depth >= MAX_SERVER_DEPTH) return;
          for (const child of level.open.values()) visit(child, depth + 1);
        };
        visit(s.root, 0);
        s.invalidate();
      }
      // The view over the store is live: adopting it again is all a pipeline run would do.
      return current !== null;
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      const view = live();
      if (!view || !active || active.row < 0) return false;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      const s = view.store;
      if (s.view.kindAt(active.row) === ROW_REMOTE_ERROR) {
        if (event.key !== 'Enter' && event.key !== ' ') return false;
        const at = s.at(active.row);
        if (at) retry(view, at.level, Math.floor(at.index / s.size));
        return true;
      }
      return ui ? ui.keydown(event, active) : false;
    },

    pointerdown(event, hit) {
      const view = live();
      const h = host;
      retryPress.begin();
      if (!view || !h || event.button !== 0) return false;
      const s = view.store;
      if (!hit) {
        const i = rowIndexOf(event, h);
        if (i >= 0 && i < s.viewCount && s.view.kindAt(i) === ROW_REMOTE_ERROR) {
          const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
          if (colId === undefined) return false;
          h.setActive(i, colId, true, false);
          const onRetry = event
            .composedPath()
            .some(
              (target) =>
                target instanceof HTMLElement && target.classList.contains('retry-button'),
            );
          const at = onRetry ? s.at(i) : null;
          if (at) {
            retryPress.acted();
            retry(view, at.level, Math.floor(at.index / s.size));
          }
          return true;
        }
      }
      return ui ? ui.pointerdown(event, hit, rowIndexOf(event, h)) : false;
    },

    afterPaint(rendered: RenderWindow) {
      const view = live();
      ui?.decorate();
      syncPage();
      if (!view) return;
      const s = view.store;
      // `disconnect` stopped the timer; requests that were open then still expire.
      armExpiry();
      const first = rendered.firstRow;
      const last = rendered.lastRow;
      const blocks: Array<{ level: Level; b: number; rest: boolean }> = [];
      const add = (i: number): void => {
        if (!s.locate(i)) return;
        const level = s.locLevel;
        const b = Math.floor(s.locIndex / s.size);
        const rest = s.restAt(level, s.locIndex);
        const tail = blocks[blocks.length - 1];
        const known =
          tail && tail.level === level && tail.b === b
            ? tail
            : blocks.find((entry) => entry.level === level && entry.b === b);
        if (known) known.rest ||= rest;
        else blocks.push({ level, b, rest });
      };
      if (first >= 0 && last >= first) {
        // A window is a screenful of rows; the bound only guards against absurd row heights.
        for (let i = first; i <= last && i - first < MAX_WINDOW_ROWS; i++) add(i);
      }
      const active = activeRow();
      if (active >= 0) add(active);
      needed = blocks;
      let missing = false;
      for (const { level, b, rest } of blocks) {
        if (rest) missing = true;
        if (!level.blocks.has(b)) {
          if (b * s.size < level.count) missing = true;
          continue;
        }
        // Most recently shown last: eviction starts at the other end.
        s.touch(level, b);
      }
      const now = performance.now();
      if (first >= 0) {
        if (previous && (first > previous.last || last < previous.first)) lastJump = now;
        previous = { first, last };
      }
      if (!missing) return;
      if (lastJump + view.config.debounce - now > 0) {
        // The viewport is jumping about (a scrollbar drag): ask when it has come to rest.
        if (!timer) timer = window.setTimeout(onTimer, lastJump + view.config.debounce - now);
        return;
      }
      requestNeeded();
    },
  };
  return layer;

  /** View index of the active row, -1 for the header or none. */
  function activeRow(): number {
    return host?.active?.row ?? -1;
  }
}

/** For the levels' drawing code: the block states. */
export { LOADED as BLOCK_LOADED, LOADING as BLOCK_LOADING };
