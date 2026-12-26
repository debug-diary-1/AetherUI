/**
 * Server slice: the rows of one server view, as levels.
 *
 * A level is a list of rows the server pages: the whole result (flat rows), the groups under a
 * group, the children of a tree row, the row groups of a pivot. Each level holds its rows in
 * blocks, like the flat store it replaces, and a row that is open carries the level of its
 * children. The view is the levels flattened: a row, then (when it is open) the rows of its level.
 *
 * Identity. A source index is `slot * LEVEL_SPACE + index`: the slot of the row's level and its
 * position there. The top level has slot 0, so with flat rows a source index is the position in
 * the result, as it always was. Opening and closing rows moves view indices and never a source
 * index, so the active cell, the undo history, an open editor and staged edits keep their rows.
 * Only rows added or removed inside a level change indices; the layer then hands the grid a new
 * source object over the same store (`ServerSource`).
 *
 * Nothing here walks a level: every count the server states is taken as a number, and the work
 * is bounded by the rows that are loaded and the levels that are open.
 */
import type { Col, DistinctOptions, DistinctValues, RowSource, RowView } from './contracts.js';
import { ROW_DATA, ROW_REMOTE_ERROR, ROW_SERVER_GROUP, ROW_SERVER_TOTAL } from './contracts.js';
import { readPath, writeRowField } from './row-source.js';
import type { AeGridGroupKey, AeGridRowId } from '../types.js';

/** Largest declared row count of a level. */
export const MAX_REMOTE_ROWS = 0xffffffff;
/** Source indices of one level: `slot * LEVEL_SPACE .. + LEVEL_SPACE`. */
export const LEVEL_SPACE = 2 ** 32;
/** Most levels one server view can number; opening rows beyond it is refused. */
export const MAX_LEVEL_SLOTS = 2 ** 19;
/**
 * Source indices from here on are not rows: they address the values of the last filter-value
 * answers, so the filter panel can format a label through `host.text()` like any cell.
 */
export const LABEL_BASE = 2 ** 52;
/** Source index of the grand-total row of a server's pivot (a row with cells, not of any level). */
export const TOTAL_SOURCE = LABEL_BASE - 1;
/** Most rows that can be open at once (each open row is a level that is laid out). */
export const MAX_OPEN_LEVELS = 2000;
/** Deepest level of a server tree. */
export const MAX_SERVER_DEPTH = 32;
/** Closed levels whose rows are kept for when they are opened again. */
const MAX_KEPT_LEVELS = 256;
/** Longest text of a key (a group key, a row id in a path). */
export const MAX_KEY_LENGTH = 500;

export const LOADING = 0;
export const LOADED = 1;
export const FAILED = 2;

export type Row = Record<string, unknown>;

/** What the server said about a row that stands for other rows: a group, a row with children. */
export interface RowMeta {
  /** Its key among its siblings: the group's value, or the row's id in a tree. */
  key: AeGridGroupKey;
  /** Rows of the data below it, -1 when the server did not say. */
  count: number;
  /** Direct children: a number, 0 for none, -1 for "some, number unknown". */
  kids: number;
  /** Aggregates by column id (groups), or null. */
  aggregates: Row | null;
}

export interface Block {
  state: 0 | 1 | 2;
  rows: Array<Row | null>;
  /** One entry per row in levels whose rows have children; null otherwise. */
  meta: Array<RowMeta | null> | null;
  message: string;
  /** The request whose answer this block waits for (while loading). */
  requestId: number;
  /**
   * Rows were added or removed around it: `rows` are the first rows of the block, and the rest
   * (up to the end of the block or of the level) is not known. Those rows are placeholders, and
   * the block is read again when one of them is shown.
   */
  partial?: boolean;
  /** A request to read a partial block again is open; its rows stay on display meanwhile. */
  reloading?: boolean;
}

export interface StoreConfig {
  rowCount: number | null;
  blockSize: number;
  maxBlocks: number;
}

/** What the levels of a server view are. */
export interface ServerShape {
  kind: 'flat' | 'group' | 'tree' | 'pivot';
  /** `group`: the number of group levels. `pivot`: the number of row fields. */
  depth: number;
  /** `tree`: the field of a row that says how many children it has. */
  childField: string;
  /** A total row follows the rows once the server delivered it. */
  total: boolean;
}

export const FLAT: ServerShape = { kind: 'flat', depth: 0, childField: '', total: false };

function isId(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && value === value);
}

/** A string that identifies a key, including its type. */
export function keyToken(key: AeGridGroupKey): string {
  if (key === null) return '0';
  return (typeof key === 'string' ? 's' : typeof key === 'number' ? 'n' : 'b') + String(key);
}

export function pathToken(path: readonly AeGridGroupKey[]): string {
  let token = '';
  for (let i = 0; i < path.length; i++) token += (i ? '\u0000' : '') + keyToken(path[i]);
  return token;
}

/** A JSON scalar that can be a key, or undefined. */
export function toKey(value: unknown): AeGridGroupKey | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return value.length <= MAX_KEY_LENGTH ? value : undefined;
  return undefined;
}

/** One list of rows the server pages. */
export class Level {
  readonly blocks = new Map<number, Block>();
  /** Rows shown: the server's count, or what was seen plus one row that asks for more. */
  count: number;
  /** Whether `count` is the server's count. */
  known: boolean;
  /** End (exclusive) of the furthest rows delivered while the count is unknown. */
  seenEnd = 0;
  /** The levels of the rows that are open, by row index. */
  readonly open = new Map<number, Level>();
  /** Loaded rows by key token (levels whose rows have keys). */
  readonly keys = new Map<string, number>();
  // Layout, valid while the store is not dirty: the part of the level on display, the open rows
  // inside it in order, and the rows their levels add before each of them.
  from = 0;
  to = 0;
  marks: number[] = [];
  before: number[] = [0];
  size = 0;
  /** The row of `parent` this level belongs to; meaningful while `parent.open` has it there. */
  parent: Level | null = null;
  at = -1;

  constructor(
    readonly slot: number,
    readonly depth: number,
    /** Keys from the top level down to the row this level belongs to. */
    readonly path: readonly AeGridGroupKey[],
    readonly token: string,
    count: number | null,
  ) {
    this.known = count !== null;
    this.count = count ?? 1;
  }
}

export interface Located {
  level: Level;
  index: number;
}

export class ServerStore {
  readonly root: Level;
  readonly size: number;
  readonly view: RowView;
  /** The total row the server delivered, or null. */
  total: RowMeta | null = null;
  /** Pagination: the rows of the top level on display, `[winStart, winEnd)`. */
  winStart = 0;
  winEnd = Infinity;
  /** Bumps when loaded rows or the layout changed (what `loadedSpans` answers from). */
  version = 0;
  /** Result of the last `locate()`. */
  locLevel: Level;
  locIndex = 0;
  distinct?: (col: Col, limit: number, options?: DistinctOptions) => Promise<DistinctValues | null>;
  /** Pivot: the field of a row group's values each generated column reads, by column id. */
  pivotFields: Map<string, string> | null = null;
  /** Pivot: the text of a row group's key (the cell of the row-label column). */
  labelOf: ((level: Level, meta: RowMeta) => string) | null = null;
  /** Pivot: id of the generated column that shows the row groups. */
  labelColumn = '';
  /** Pivot: what the row-label cell of the grand-total row says. */
  totalLabel: (() => string) | null = null;

  private readonly idIndex = new Map<AeGridRowId, number>();
  private readonly bySlot = new Map<number, Level>();
  private readonly byToken = new Map<string, Level>();
  private readonly slots = new Map<string, number>();
  private nextSlot = 1;
  /** Blocks in the order they were last shown: eviction starts at the front. */
  private readonly lru = new Map<number, { level: Level; b: number }>();
  private dirty = true;
  private attached = 0;
  private spans: Array<[number, number]> | null = null;
  private spansVersion = -1;

  constructor(
    readonly config: StoreConfig,
    readonly idField: string,
    readonly shape: ServerShape,
    private readonly labels: readonly unknown[],
    /** Whether the row with this key path is to be open. */
    private readonly wantsOpen: (path: readonly AeGridGroupKey[]) => boolean,
  ) {
    this.size = config.blockSize;
    // The declared number of rows is that of the flat result; the number of groups is the server's.
    const declared = shape.kind === 'group' || shape.kind === 'pivot' ? null : config.rowCount;
    this.root = new Level(0, 0, [], '', declared);
    this.bySlot.set(0, this.root);
    this.locLevel = this.root;
    // oxlint-disable-next-line typescript/no-this-alias
    const store = this;
    this.view = {
      get rowCount() {
        return store.viewCount;
      },
      get openEnded() {
        return !store.root.known;
      },
      serverLevels: shape.kind !== 'flat',
      kindAt: (i) => this.kindAt(i),
      sourceAt: (i) => this.sourceAt(i),
      viewIndexOf: (source) => this.viewIndexOf(source),
      loadedSpans: (top, bottom) => this.loadedSpans(top, bottom),
    };
  }

  // ---------------------------------------------------------------- shape

  /** Whether the rows of a level are group rows (drawn across the row, never data). */
  groupLevel(level: Level): boolean {
    return this.shape.kind === 'group' && level.depth < this.shape.depth;
  }

  /** Whether the rows of a level come with a key and children (`RowMeta`). */
  keyed(level: Level): boolean {
    const shape = this.shape;
    return shape.kind === 'pivot' || shape.kind === 'tree' || this.groupLevel(level);
  }

  /** Whether rows of a level can have children at all. */
  canHold(level: Level): boolean {
    const shape = this.shape;
    if (shape.kind === 'group') return level.depth < shape.depth;
    if (shape.kind === 'pivot') return level.depth < shape.depth - 1;
    return shape.kind === 'tree' && level.depth < MAX_SERVER_DEPTH - 1;
  }

  // ---------------------------------------------------------------- rows

  block(level: Level, index: number): Block | undefined {
    return level.blocks.get(Math.floor(index / this.size));
  }

  stateAt(level: Level, index: number): number {
    const b = Math.floor(index / this.size);
    const block = level.blocks.get(b);
    if (!block) return LOADING;
    if (block.partial && block.state === LOADED && index - b * this.size >= block.rows.length) {
      return LOADING;
    }
    return block.state;
  }

  /** Whether the row is one a partial block does not have (and no request for it is open). */
  restAt(level: Level, index: number): boolean {
    const b = Math.floor(index / this.size);
    const block = level.blocks.get(b);
    return (
      block !== undefined &&
      block.partial === true &&
      !block.reloading &&
      block.state === LOADED &&
      index - b * this.size >= block.rows.length
    );
  }

  rowAt(level: Level, index: number): Row | null {
    if (!(index >= 0) || index >= level.count) return null;
    const b = Math.floor(index / this.size);
    const block = level.blocks.get(b);
    if (!block || block.state !== LOADED) return null;
    return block.rows[index - b * this.size] ?? null;
  }

  metaAt(level: Level, index: number): RowMeta | null {
    if (!(index >= 0) || index >= level.count) return null;
    const b = Math.floor(index / this.size);
    const block = level.blocks.get(b);
    if (!block || block.state !== LOADED || !block.meta) return null;
    return block.meta[index - b * this.size] ?? null;
  }

  sourceOf(level: Level, index: number): number {
    return level.slot * LEVEL_SPACE + index;
  }

  /** The level and position a source index names, or null. */
  decode(source: number): Located | null {
    if (!(source >= 0) || source >= LABEL_BASE) return null;
    const slot = Math.floor(source / LEVEL_SPACE);
    const level = slot === 0 ? this.root : this.bySlot.get(slot);
    if (!level) return null;
    const index = source - slot * LEVEL_SPACE;
    return index < level.count ? { level, index } : null;
  }

  /** The key a row is known by among its siblings: its group key, or its id in a tree. */
  keyOf(level: Level, index: number): AeGridGroupKey | undefined {
    if (this.shape.kind === 'tree') {
      const row = this.rowAt(level, index);
      if (!row) return undefined;
      const id = this.idField ? row[this.idField] : undefined;
      return isId(id) ? id : this.sourceOf(level, index);
    }
    return this.metaAt(level, index)?.key;
  }

  /** Key path of a row: the keys of its ancestors, then its own. */
  pathOf(level: Level, index: number): AeGridGroupKey[] | null {
    const key = this.keyOf(level, index);
    return key === undefined ? null : [...level.path, key];
  }

  // ---------------------------------------------------------------- RowSource

  /** Rows of the top level: the number the server gave for the result. */
  get rowCount(): number {
    return this.root.count;
  }

  get indexSpace(): number {
    return LABEL_BASE;
  }

  get derived(): boolean {
    return this.shape.kind === 'pivot';
  }

  /** Pivot: the cell of a row group (or of the grand total) under a generated column. */
  private pivotCell(row: Row | null, col: Col): unknown {
    const field = this.pivotFields?.get(col.id);
    return field === undefined || !row ? null : (row[field] ?? null);
  }

  private get pivotTotal(): RowMeta | null {
    return this.shape.kind === 'pivot' ? this.total : null;
  }

  value(source: number, col: Col): unknown {
    if (source >= LABEL_BASE) return this.labels[source - LABEL_BASE];
    if (source === TOTAL_SOURCE) {
      const total = this.pivotTotal;
      if (!total) return undefined;
      if (col.id === this.labelColumn) return this.totalLabel ? this.totalLabel() : '';
      return this.pivotCell(total.aggregates, col);
    }
    const at = this.decode(source);
    if (!at) return undefined;
    const row = this.rowAt(at.level, at.index);
    if (!row) return undefined;
    if (this.shape.kind === 'pivot') {
      if (col.id === this.labelColumn) {
        const meta = this.metaAt(at.level, at.index);
        return meta && this.labelOf ? this.labelOf(at.level, meta) : '';
      }
      return this.pivotCell(row, col);
    }
    return col.path ? readPath(row, col.path) : row[col.field];
  }

  rowId(source: number): AeGridRowId {
    if (source === TOTAL_SOURCE && this.pivotTotal) return 'total';
    const at = this.decode(source);
    if (at) {
      if (this.shape.kind === 'pivot') {
        // As in a pivot computed here: a row is named by its key path.
        const path = this.pathOf(at.level, at.index);
        if (path) return JSON.stringify(path);
      } else if (this.idField) {
        const id = this.rowAt(at.level, at.index)?.[this.idField];
        if (isId(id)) return id;
      }
    }
    return source;
  }

  /** Source index of a row id among the loaded rows, or -1: a row that is not here cannot be named. */
  indexOfId(id: AeGridRowId): number {
    if (this.shape.kind === 'pivot') {
      if (id === 'total') return this.total ? TOTAL_SOURCE : -1;
      if (typeof id !== 'string' || id.length > 20_000 || id[0] !== '[') return -1;
      try {
        const path: unknown = JSON.parse(id);
        if (!Array.isArray(path) || path.length > MAX_SERVER_DEPTH) return -1;
        const keys: AeGridGroupKey[] = [];
        for (const entry of path) {
          const key = toKey(entry);
          if (key === undefined) return -1;
          keys.push(key);
        }
        const found = this.find(keys);
        return found ? this.sourceOf(found.level, found.index) : -1;
      } catch {
        return -1;
      }
    }
    if (!this.idField) {
      return typeof id === 'number' && Number.isInteger(id) && this.decode(id) ? id : -1;
    }
    const source = this.idIndex.get(id);
    return source !== undefined && this.decode(source) ? source : -1;
  }

  isLoaded(source: number): boolean {
    if (source === TOTAL_SOURCE) return this.pivotTotal !== null;
    const at = this.decode(source);
    return at !== null && this.stateAt(at.level, at.index) === LOADED;
  }

  row(source: number): Row | null {
    if (this.shape.kind === 'pivot') {
      // As for a pivot computed here: the cells by generated column id.
      const total = source === TOTAL_SOURCE ? this.pivotTotal : null;
      const at = total ? null : this.decode(source);
      const values = total ? total.aggregates : at ? this.rowAt(at.level, at.index) : null;
      const meta = total ?? (at ? this.metaAt(at.level, at.index) : null);
      if (!values || !meta) return null;
      const out: Row = {};
      out[this.labelColumn] = total
        ? this.totalLabel
          ? this.totalLabel()
          : ''
        : at && this.labelOf
          ? this.labelOf(at.level, meta)
          : '';
      if (this.pivotFields) {
        for (const [id, field] of this.pivotFields) out[id] = values[field] ?? null;
      }
      return out;
    }
    const at = this.decode(source);
    return at ? this.rowAt(at.level, at.index) : null;
  }

  /** Cell editing: write into the row object the page delivered. */
  set(source: number, col: Col, value: unknown): boolean {
    const at = this.decode(source);
    if (!at || this.shape.kind === 'pivot') return false;
    return writeRowField(this.rowAt(at.level, at.index), col, this.idField, value);
  }

  /** Whether the rows of a level are rows of the data (the rows of the others are groups). */
  private holdsData(level: Level): boolean {
    const kind = this.shape.kind;
    if (kind === 'pivot') return false;
    return kind !== 'group' || level.depth >= this.shape.depth;
  }

  /** Number of loaded data rows of the levels on display; group rows are not rows of the data. */
  loadedCount(): number {
    let total = 0;
    const visit = (level: Level): void => {
      if (this.holdsData(level)) {
        for (const [b, block] of level.blocks) {
          if (block.state !== LOADED) continue;
          total += block.partial
            ? block.rows.length
            : Math.max(0, Math.min(this.size, level.count - b * this.size));
        }
      }
      for (const child of level.open.values()) visit(child);
    };
    visit(this.root);
    return total;
  }

  private resultCount = 0;
  private resultVersion = -1;

  /**
   * Data rows of the server's result, as far as the server has said: never groups, never the
   * total row, and not only the rows on display.
   *
   * A flat list: the rows of the list. Groups and a pivot: the count of the total (`total.count`)
   * when the server sent one; else what the loaded top-level groups say they hold (`count`), and
   * for a group that does not say, the rows known under it. A tree: the rows of the levels that
   * are open, since nobody has said what the closed rows hold.
   */
  resultRowCount(): number {
    if (this.resultVersion === this.version) return this.resultCount;
    const kind = this.shape.kind;
    const rowsOf = (level: Level): number => (level.known ? level.count : level.seenEnd);
    /** The rows under a level whose own rows are groups without a count, or tree rows. */
    const below = (level: Level): number => {
      let total = 0;
      if (this.holdsData(level)) {
        total = rowsOf(level);
        // Tree rows are data rows and have rows under them.
        for (const child of level.open.values()) total += below(child);
        return total;
      }
      for (const [b, block] of level.blocks) {
        if (block.state !== LOADED || !block.meta) continue;
        for (let i = 0; i < block.meta.length; i++) {
          const meta = block.meta[i];
          if (!meta) continue;
          if (meta.count >= 0) total += meta.count;
          else {
            const child = level.open.get(b * this.size + i);
            if (child) total += below(child);
          }
        }
      }
      return total;
    };
    let count: number;
    if (kind === 'flat') count = this.root.count;
    else if (kind !== 'tree' && this.total && this.total.count >= 0) count = this.total.count;
    else count = below(this.root);
    this.resultCount = count;
    this.resultVersion = this.version;
    return count;
  }

  // ---------------------------------------------------------------- blocks

  private lruKey(level: Level, b: number): number {
    return level.slot * 2 ** 29 + b;
  }

  /** A block is on screen: it is the last to go. */
  touch(level: Level, b: number): void {
    const key = this.lruKey(level, b);
    const entry = this.lru.get(key);
    if (!entry) return;
    this.lru.delete(key);
    this.lru.set(key, entry);
  }

  /** Start a block that waits for an answer. */
  begin(level: Level, b: number, requestId: number): Block {
    const block: Block = { state: LOADING, rows: [], meta: null, message: '', requestId };
    level.blocks.set(b, block);
    this.lru.set(this.lruKey(level, b), { level, b });
    return block;
  }

  private idOf(row: Row | null): AeGridRowId | undefined {
    const id = row && this.idField ? row[this.idField] : undefined;
    return isId(id) ? id : undefined;
  }

  /** Put delivered rows in a block, index their ids and keys, and open the rows that are to be open. */
  fill(level: Level, b: number, block: Block, rows: Array<Row | null>, meta: Block['meta']): void {
    // A partial block that was read again: its old rows are not rows of the level any more.
    if (block.state === LOADED) this.unindex(level, b, block);
    block.partial = false;
    block.reloading = false;
    block.state = LOADED;
    block.rows = rows;
    block.meta = meta;
    block.message = '';
    const start = b * this.size;
    const keyed = meta !== null && this.shape.kind !== 'tree';
    for (let i = 0; i < rows.length; i++) {
      if (this.idField && this.shape.kind !== 'pivot') {
        const id = this.idOf(rows[i]);
        if (id !== undefined) this.idIndex.set(id, this.sourceOf(level, start + i));
      }
      const entry = meta ? meta[i] : null;
      if (keyed && entry) level.keys.set(keyToken(entry.key), start + i);
    }
    this.version++;
    this.reconcile(level, start, start + rows.length);
  }

  /**
   * Bring the open rows of a stretch of a level in line with what its rows now are: a row that
   * is to be open and has children gets its level, a level whose row is no longer that row goes.
   */
  reconcile(level: Level, from: number, to: number): void {
    if (!this.keyed(level)) return;
    for (let index = from; index < to; index++) {
      const meta = this.metaAt(level, index);
      const child = level.open.get(index);
      const path =
        meta && meta.kids !== 0 && this.canHold(level) ? this.pathOf(level, index) : null;
      if (child && (!path || pathToken(path) !== child.token || !this.wantsOpen(path))) {
        this.detach(level, index);
      }
      if (path && !level.open.has(index) && this.wantsOpen(path)) this.attach(level, index);
    }
  }

  /** Forget the ids and keys of the rows of a loaded block. */
  private unindex(level: Level, b: number, block: Block): void {
    const start = b * this.size;
    for (let i = 0; i < block.rows.length; i++) {
      const id = this.idOf(block.rows[i]);
      if (id !== undefined && this.idIndex.get(id) === this.sourceOf(level, start + i)) {
        this.idIndex.delete(id);
      }
      const entry = block.meta ? block.meta[i] : null;
      if (entry && level.keys.get(keyToken(entry.key)) === start + i) {
        level.keys.delete(keyToken(entry.key));
      }
    }
    this.version++;
  }

  /** Forget a block and the ids and keys of its rows. Returns it. */
  drop(level: Level, b: number): Block | undefined {
    const block = level.blocks.get(b);
    if (!block) return undefined;
    level.blocks.delete(b);
    this.lru.delete(this.lruKey(level, b));
    if (block.state === LOADED) this.unindex(level, b, block);
    return block;
  }

  /** A block could not be read: its rows are error rows. */
  fail(level: Level, b: number, block: Block, message: string): void {
    if (block.state === LOADED) this.unindex(level, b, block);
    block.state = FAILED;
    block.rows = [];
    block.meta = null;
    block.partial = false;
    block.reloading = false;
    block.message = message;
    this.dirty = true;
  }

  /** Whether a request for a block is open: one that loads it, or one that reads it again. */
  waiting(block: Block): boolean {
    return block.state === LOADING || block.reloading === true;
  }

  /** Whether a block holds a row that is open: its level hangs on that row, so it stays. */
  private holdsOpen(level: Level, b: number): boolean {
    if (level.open.size === 0) return false;
    const start = b * this.size;
    if (level.open.size < this.size) {
      for (const index of level.open.keys()) {
        if (index >= start && index < start + this.size) return true;
      }
      return false;
    }
    for (let i = 0; i < this.size; i++) if (level.open.has(start + i)) return true;
    return false;
  }

  /**
   * Keep at most `maxBlocks` blocks: the least recently shown go first, never one that is needed
   * or holds an open row. Returns the requests of the blocks that were still loading.
   */
  evict(needed: (level: Level, b: number) => boolean): number[] {
    const max = this.config.maxBlocks;
    const dropped: number[] = [];
    if (this.lru.size <= max) return dropped;
    for (const [, entry] of this.lru) {
      if (this.lru.size <= max) break;
      if (needed(entry.level, entry.b) || this.holdsOpen(entry.level, entry.b)) continue;
      const block = this.drop(entry.level, entry.b);
      if (block && this.waiting(block)) dropped.push(block.requestId);
    }
    return dropped;
  }

  /** Blocks that start beyond the end of their level are not rows any more. */
  trim(level: Level): number[] {
    const dropped: number[] = [];
    for (const b of level.blocks.keys()) {
      if (b * this.size < level.count) continue;
      const block = this.drop(level, b);
      if (block && this.waiting(block)) dropped.push(block.requestId);
    }
    for (const index of level.open.keys()) {
      if (index >= level.count) this.detach(level, index);
    }
    return dropped;
  }

  /**
   * Forget the rows of a level (and of the levels below it) so that they are asked for again.
   * Its count and what is open stay, so nothing moves. Returns the requests that were open.
   */
  purge(level: Level): number[] {
    const dropped: number[] = [];
    const visit = (target: Level): void => {
      for (const b of target.blocks.keys()) {
        const block = this.drop(target, b);
        if (block && this.waiting(block)) dropped.push(block.requestId);
      }
      for (const child of target.open.values()) visit(child);
    };
    visit(level);
    return dropped;
  }

  /**
   * A level that is kept but not on display holds rows that are out of date: forget them and its
   * count, so that it is read afresh when its row is opened again. Returns the open requests.
   */
  reset(level: Level): number[] {
    const dropped = this.purge(level);
    level.known = false;
    level.count = 1;
    level.seenEnd = 0;
    this.dirty = true;
    return dropped;
  }

  /** Whether a level is on display: the top level, or the level of an open row of one that is. */
  shown(level: Level): boolean {
    return this.isAttached(level);
  }

  // ---------------------------------------------------------------- open rows

  get openCount(): number {
    this.measure();
    return this.attached;
  }

  childOf(level: Level, index: number): Level | undefined {
    return level.open.get(index);
  }

  /** Give an open row its level. Null when it has no children or a limit is reached. */
  attach(level: Level, index: number): Level | null {
    const known = level.open.get(index);
    if (known) return known;
    const meta = this.metaAt(level, index);
    const path = this.pathOf(level, index);
    if (!meta || !path || meta.kids === 0 || !this.canHold(level)) return null;
    if (this.countAttached() >= MAX_OPEN_LEVELS) return null;
    const token = pathToken(path);
    let child = this.byToken.get(token);
    if (!child) {
      let slot = this.slots.get(token);
      if (slot === undefined) {
        if (this.nextSlot >= MAX_LEVEL_SLOTS) return null;
        slot = this.nextSlot++;
        this.slots.set(token, slot);
      }
      child = new Level(slot, level.depth + 1, path, token, meta.kids > 0 ? meta.kids : null);
      this.byToken.set(token, child);
      this.bySlot.set(slot, child);
    } else {
      // Kept from when it was open before: most recently used last.
      this.byToken.delete(token);
      this.byToken.set(token, child);
    }
    child.parent = level;
    child.at = index;
    level.open.set(index, child);
    this.dirty = true;
    return child;
  }

  /** Close a row. Its level is kept for a while, with what was open below it. */
  detach(level: Level, index: number): void {
    const child = level.open.get(index);
    if (!child) return;
    level.open.delete(index);
    child.parent = null;
    child.at = -1;
    this.dirty = true;
    this.prune();
  }

  private countAttached(): number {
    let count = 0;
    const visit = (level: Level): void => {
      count += level.open.size;
      for (const child of level.open.values()) visit(child);
    };
    visit(this.root);
    return count;
  }

  private isAttached(level: Level): boolean {
    let at: Level | null = level;
    for (let guard = 0; at && guard <= MAX_SERVER_DEPTH; guard++) {
      if (at === this.root) return true;
      if (!at.parent || at.parent.open.get(at.at) !== at) return false;
      at = at.parent;
    }
    return false;
  }

  /** Let go of closed levels beyond what is kept, oldest first, with their rows. */
  private prune(): void {
    if (this.byToken.size <= MAX_KEPT_LEVELS + MAX_OPEN_LEVELS) return;
    for (const [token, level] of this.byToken) {
      if (this.byToken.size <= MAX_KEPT_LEVELS + MAX_OPEN_LEVELS) break;
      if (this.isAttached(level)) continue;
      this.forget(token, level);
    }
  }

  private forget(token: string, level: Level): void {
    for (const b of level.blocks.keys()) this.drop(level, b);
    for (const [index, child] of level.open) {
      level.open.delete(index);
      this.forget(child.token, child);
    }
    this.byToken.delete(token);
    this.bySlot.delete(level.slot);
  }

  /** The level of the rows under this key path, open or kept; the top level for `[]`. */
  levelOf(path: readonly AeGridGroupKey[]): Level | null {
    if (path.length === 0) return this.root;
    return this.byToken.get(pathToken(path)) ?? null;
  }

  /** The loaded row with this key path, or null. */
  find(path: readonly AeGridGroupKey[]): Located | null {
    if (path.length === 0 || path.length > MAX_SERVER_DEPTH) return null;
    const level = this.levelOf(path.slice(0, -1));
    if (!level) return null;
    const key = path[path.length - 1];
    if (this.shape.kind === 'tree') {
      if (typeof key !== 'string' && typeof key !== 'number') return null;
      const at = this.decode(this.indexOfId(key));
      return at && at.level === level ? at : null;
    }
    const index = level.keys.get(keyToken(key));
    return index === undefined || index >= level.count ? null : { level, index };
  }

  // ---------------------------------------------------------------- layout

  /** Something that decides the layout changed (a count, the window, what is open). */
  invalidate(): void {
    this.dirty = true;
  }

  private measure(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.attached = 0;
    this.measureLevel(this.root);
    this.version++;
  }

  private measureLevel(level: Level): number {
    const top = level === this.root;
    const from = top ? Math.min(this.winStart, level.count) : 0;
    const to = top ? Math.max(from, Math.min(this.winEnd, level.count)) : level.count;
    level.from = from;
    level.to = to;
    const marks: number[] = [];
    for (const index of level.open.keys()) if (index >= from && index < to) marks.push(index);
    marks.sort((a, b) => a - b);
    const before = [0];
    for (let k = 0; k < marks.length; k++) {
      this.attached++;
      before.push(before[k] + this.measureLevel(level.open.get(marks[k]) as Level));
    }
    level.marks = marks;
    level.before = before;
    level.size = to - from + before[marks.length];
    return level.size;
  }

  /** Rows on display, the total row included. */
  get viewCount(): number {
    this.measure();
    return this.root.size + (this.total ? 1 : 0);
  }

  /** View index of the total row, or -1. */
  get totalIndex(): number {
    this.measure();
    return this.total ? this.root.size : -1;
  }

  /**
   * Find the row at a view index: sets `locLevel` and `locIndex`. False beyond the rows (the
   * total row is not a row of a level).
   */
  locate(viewIndex: number): boolean {
    this.measure();
    let level = this.root;
    if (!(viewIndex >= 0) || viewIndex >= level.size) return false;
    let offset = viewIndex;
    for (let guard = 0; guard <= MAX_SERVER_DEPTH; guard++) {
      const marks = level.marks;
      const before = level.before;
      // The last open row that is above `offset`: its row sits at `marks[k] - from + before[k]`.
      let lo = 0;
      let hi = marks.length - 1;
      let k = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (marks[mid] - level.from + before[mid] < offset) {
          k = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (k < 0) {
        this.locLevel = level;
        this.locIndex = level.from + offset;
        return true;
      }
      const row = marks[k] - level.from + before[k];
      const child = level.open.get(marks[k]) as Level;
      if (offset <= row + child.size) {
        level = child;
        offset -= row + 1;
        continue;
      }
      this.locLevel = level;
      this.locIndex = level.from + offset - before[k + 1];
      return true;
    }
    return false;
  }

  at(viewIndex: number): Located | null {
    return this.locate(viewIndex) ? { level: this.locLevel, index: this.locIndex } : null;
  }

  /** View index of the first row of a level, or -1 while it is not on display. */
  private topOf(level: Level): number {
    if (level === this.root) return 0;
    const parent = level.parent;
    if (!parent || parent.open.get(level.at) !== level) return -1;
    const row = this.viewIndexAt(parent, level.at);
    return row < 0 ? -1 : row + 1;
  }

  /** View index of a row of a level, or -1 while it is not on display. */
  viewIndexAt(level: Level, index: number): number {
    this.measure();
    if (!(index >= level.from) || index >= level.to) return -1;
    const top = this.topOf(level);
    if (top < 0) return -1;
    // Open rows above this one.
    const marks = level.marks;
    let lo = 0;
    let hi = marks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (marks[mid] < index) lo = mid + 1;
      else hi = mid;
    }
    return top + index - level.from + level.before[lo];
  }

  private kindAt(viewIndex: number): number {
    if (!this.locate(viewIndex)) {
      // The total row of a pivot has cells like its other rows.
      return this.total && viewIndex === this.root.size && this.shape.kind !== 'pivot'
        ? ROW_SERVER_TOTAL
        : ROW_DATA;
    }
    const state = this.stateAt(this.locLevel, this.locIndex);
    if (state === FAILED) return ROW_REMOTE_ERROR;
    return state === LOADED && this.groupLevel(this.locLevel) ? ROW_SERVER_GROUP : ROW_DATA;
  }

  private sourceAt(viewIndex: number): number {
    if (!this.locate(viewIndex)) {
      return this.pivotTotal && viewIndex === this.root.size ? TOTAL_SOURCE : -1;
    }
    const level = this.locLevel;
    const state = this.stateAt(level, this.locIndex);
    if (state === FAILED || (state === LOADED && this.groupLevel(level))) return -1;
    return this.sourceOf(level, this.locIndex);
  }

  private viewIndexOf(source: number): number {
    if (source === TOTAL_SOURCE) return this.pivotTotal ? this.totalIndex : -1;
    const at = this.decode(source);
    return at ? this.viewIndexAt(at.level, at.index) : -1;
  }

  /** Every stretch of view rows whose rows are loaded, ascending. Work: the loaded rows on display. */
  private allSpans(): Array<[number, number]> {
    this.measure();
    if (this.spans && this.spansVersion === this.version) return this.spans;
    const raw: Array<[number, number]> = [];
    const visit = (level: Level, top: number): void => {
      const marks = level.marks;
      for (const [b, block] of level.blocks) {
        if (block.state !== LOADED) continue;
        let from = Math.max(level.from, b * this.size);
        const to =
          Math.min(
            level.to,
            block.partial ? b * this.size + block.rows.length : (b + 1) * this.size,
          ) - 1;
        if (from > to) continue;
        // Open rows split the block: the rows of their levels lie in between.
        let lo = 0;
        let hi = marks.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (marks[mid] < from) lo = mid + 1;
          else hi = mid;
        }
        let k = lo;
        while (from <= to) {
          const end = k < marks.length && marks[k] <= to ? marks[k] : to;
          const base = top - level.from + level.before[k];
          raw.push([base + from, base + end]);
          from = end + 1;
          k++;
        }
      }
      for (let k = 0; k < marks.length; k++) {
        const child = level.open.get(marks[k]) as Level;
        visit(child, top + marks[k] - level.from + level.before[k] + 1);
      }
    };
    visit(this.root, 0);
    if (this.pivotTotal) raw.push([this.root.size, this.root.size]);
    raw.sort((a, b) => a[0] - b[0]);
    const spans: Array<[number, number]> = [];
    for (const span of raw) {
      const previous = spans[spans.length - 1];
      if (previous && previous[1] >= span[0] - 1) previous[1] = Math.max(previous[1], span[1]);
      else spans.push(span);
    }
    this.spans = spans;
    this.spansVersion = this.version;
    return spans;
  }

  private loadedSpans(top: number, bottom: number): Array<[number, number]> {
    const all = this.allSpans();
    const out: Array<[number, number]> = [];
    if (!(top <= bottom)) return out;
    // The first stretch that ends at or after `top`.
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (all[mid][1] < top) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < all.length && all[i][0] <= bottom; i++) {
      out.push([Math.max(top, all[i][0]), Math.min(bottom, all[i][1])]);
    }
    return out;
  }

  // ---------------------------------------------------------------- rows added and removed

  /**
   * Remove the rows at `removed` (ascending positions) from a level and put `added` in at
   * `position` (counted after the removal). The loaded rows after the first change move to their
   * new positions. A block the move leaves without its last rows (the rows after it were not
   * loaded) keeps the rows it has and is partial: the rest is read when it is shown. Open rows
   * keep their levels. Returns the requests of blocks that were loading.
   */
  splice(
    level: Level,
    removed: readonly number[],
    position: number,
    added: ReadonlyArray<{ row: Row; meta: RowMeta | null }>,
  ): number[] {
    const size = this.size;
    const dropped: number[] = [];
    const count = level.count;
    const gone = new Set(removed);
    const at = Math.max(0, Math.min(position, count - gone.size));
    const first = Math.min(removed.length ? removed[0] : Infinity, at);
    if (first === Infinity || (gone.size === 0 && added.length === 0)) return dropped;
    const b0 = Math.floor(first / size);
    // The loaded rows from the first changed block on, in order.
    const entries: Array<{ index: number; row: Row | null; meta: RowMeta | null }> = [];
    const blocks = [...level.blocks.keys()].filter((b) => b >= b0).sort((a, b) => a - b);
    const hasMeta = this.keyed(level);
    for (const b of blocks) {
      const block = this.drop(level, b) as Block;
      if (this.waiting(block)) dropped.push(block.requestId);
      if (block.state !== LOADED) continue;
      for (let i = 0; i < block.rows.length; i++) {
        const index = b * size + i;
        if (index < count && !gone.has(index)) {
          entries.push({ index, row: block.rows[i], meta: block.meta ? block.meta[i] : null });
        }
      }
    }
    // New position of an old one: the removed rows below it are gone, the added ones are in.
    const below = (index: number): number => {
      let lo = 0;
      let hi = removed.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (removed[mid] < index) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const moved = (index: number): number => {
      const after = index - below(index);
      return after >= at ? after + added.length : after;
    };
    const next = new Map<number, { row: Row | null; meta: RowMeta | null }>();
    for (const entry of entries) next.set(moved(entry.index), entry);
    for (let i = 0; i < added.length; i++) next.set(at + i, added[i]);
    const total = count - gone.size + added.length;
    level.count = total;
    if (!level.known) level.seenEnd = Math.max(0, level.seenEnd - gone.size + added.length);
    // Open rows: follow their rows; the levels of removed rows go.
    const open = [...level.open];
    level.open.clear();
    for (const [index, child] of open) {
      if (gone.has(index)) {
        child.parent = null;
        child.at = -1;
        continue;
      }
      const to = index < first ? index : moved(index);
      child.at = to;
      level.open.set(to, child);
    }
    // A block is what is asked for, so it holds its rows from its start on: the rows it has up to
    // the first one that is not known.
    const starts = new Set<number>();
    for (const index of next.keys()) starts.add(Math.floor(index / size));
    for (const b of [...starts].sort((a, c) => a - c)) {
      if (b < b0) continue;
      const length = Math.min(size, total - b * size);
      const rows: Array<Row | null> = [];
      const meta: Array<RowMeta | null> = [];
      for (let i = 0; i < length; i++) {
        const entry = next.get(b * size + i);
        if (!entry) break;
        rows.push(entry.row);
        meta.push(entry.meta);
      }
      if (rows.length === 0) continue;
      const block = this.begin(level, b, 0);
      this.fill(level, b, block, rows, hasMeta ? meta : null);
      block.partial = rows.length < length;
    }
    // A level that lost its last block's rows may now be empty stretches: its open rows whose
    // row is not loaded any more keep their place until the block is here again.
    this.dirty = true;
    this.version++;
    return dropped;
  }

  /** Replace a loaded row (and what the server says about it). */
  replace(level: Level, index: number, row: Row, meta: RowMeta | null): void {
    const b = Math.floor(index / this.size);
    const block = level.blocks.get(b);
    if (!block || block.state !== LOADED) return;
    const i = index - b * this.size;
    const old = this.idOf(block.rows[i]);
    if (old !== undefined && this.idIndex.get(old) === this.sourceOf(level, index)) {
      this.idIndex.delete(old);
    }
    block.rows[i] = row;
    if (block.meta) {
      const before = block.meta[i];
      if (before && this.shape.kind !== 'tree') level.keys.delete(keyToken(before.key));
      block.meta[i] = meta;
      if (meta && this.shape.kind !== 'tree') level.keys.set(keyToken(meta.key), index);
    }
    const id = this.idOf(row);
    if (id !== undefined && this.shape.kind !== 'pivot') {
      this.idIndex.set(id, this.sourceOf(level, index));
    }
    this.version++;
    this.reconcile(level, index, index + 1);
  }
}

/**
 * The store as the grid's `RowSource`. A new one over the same store is how the grid is told
 * that source indices moved (rows were added or removed in a level): to everything that keys on
 * the identity of the source it is new data, and the rows are found again by id.
 */
export class ServerSource implements RowSource {
  distinct?: (col: Col, limit: number, options?: DistinctOptions) => Promise<DistinctValues | null>;

  constructor(readonly store: ServerStore) {
    this.distinct = store.distinct;
  }

  get rowCount(): number {
    return this.store.rowCount;
  }

  get indexSpace(): number {
    return this.store.indexSpace;
  }

  get idField(): string {
    return this.store.idField;
  }

  get derived(): boolean {
    return this.store.derived;
  }

  value(source: number, col: Col): unknown {
    return this.store.value(source, col);
  }

  rowId(source: number): AeGridRowId {
    return this.store.rowId(source);
  }

  indexOfId(id: AeGridRowId): number {
    return this.store.indexOfId(id);
  }

  isLoaded(source: number): boolean {
    return this.store.isLoaded(source);
  }

  loadedCount(): number {
    return this.store.loadedCount();
  }

  resultRowCount(): number {
    return this.store.resultRowCount();
  }

  row(source: number): Row | null {
    return this.store.row(source);
  }

  set(source: number, col: Col, value: unknown): boolean {
    return this.store.set(source, col, value);
  }
}
