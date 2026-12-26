import type { AeGridRowId } from '../types.js';
import { Slicer } from './chunked.js';
import type { Col, RowSource } from './contracts.js';
import { warn } from './warn.js';

const MAX_PATH_DEPTH = 8;

export function readPath(row: unknown, path: readonly string[]): unknown {
  let value = row;
  for (let i = 0; i < path.length && i < MAX_PATH_DEPTH; i++) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[path[i]];
  }
  return value;
}

/** Keys that reach an object's prototype; a column field is never allowed to write through them. */
function unsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function isIdValue(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && value === value);
}

/**
 * Cell editing: `row[field] = value` on the caller's row object. For a dotted field the value is
 * written at the end of the path; objects missing on the way are created as plain objects. False
 * when the place cannot be written (not an object, the row id field, an unsafe path, a frozen row).
 */
export function writeRowField(row: unknown, col: Col, idField: string, value: unknown): boolean {
  if (row === null || typeof row !== 'object' || col.field === idField) return false;
  const path = col.path ?? [col.field];
  if (path.length > MAX_PATH_DEPTH || path.some(unsafeKey)) return false;
  try {
    let target = row as Record<string, unknown>;
    for (let i = 0; i < path.length - 1; i++) {
      let next = target[path[i]];
      if (next === null || next === undefined) {
        next = {};
        target[path[i]] = next;
      } else if (typeof next !== 'object') {
        return false;
      }
      target = next as Record<string, unknown>;
    }
    target[path[path.length - 1]] = value;
    return true;
  } catch {
    // A frozen or sealed row, or a setter that throws.
    return false;
  }
}

/** Length of one slice of the id index build, in milliseconds. */
const INDEX_SLICE_MS = 4;
/** Rows put into the id index between two looks at the clock. */
const INDEX_STEP = 512;
/**
 * Lookups in one task that are answered by reading the rows the index does not hold yet. A
 * caller that asks for more than these one by one is looking up many ids, and the index is
 * completed for it there and then.
 */
const MAX_ROW_SCANS = 3;
/**
 * Rows from which the id index is built ahead of the first lookup, once the page is idle. Below
 * this a lookup that reads every id takes well under a millisecond, and nothing is prepared.
 */
const PREPARE_ROWS = 20_000;
/**
 * Rows up to which it is built ahead. The table takes 16 to 32 bytes per row, and above this
 * that much memory is not taken before a lookup asks for it.
 */
const PREPARE_MAX_ROWS = 2_000_000;
/** How long the build waits for an idle moment before it starts anyway, in milliseconds. */
const PREPARE_WAIT_MS = 1000;

/** Run `task` when the page has nothing else to do. Returns a function that calls it off. */
function whenPageIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function' && typeof cancelIdleCallback === 'function') {
    const handle = requestIdleCallback(task, { timeout: PREPARE_WAIT_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(task, 200);
  return () => clearTimeout(timer);
}

/** Entries of the filter that rows pass before their id is hashed for `indicesOfIds()` (a power of two). */
const GATE_SIZE = 65536;
/** Ids of one `indicesOfIds()` call up to which that filter is worth its while. */
const GATE_MAX_IDS = 16384;
/** Places of the table looked at for one id before it goes to (or is looked for in) the overflow. */
const MAX_PROBES = 64;
/** Characters of a string id that are hashed from each end when it is longer than twice this. */
const HASH_ENDS = 128;

const FLOAT = new Float64Array(1);
const FLOAT_BITS = new Uint32Array(FLOAT.buffer);

/** 32 bits from an id. Ids that are equal (`===`) have equal hashes; `0` and `-0` are equal. */
function hashId(id: AeGridRowId): number {
  let h: number;
  if (typeof id === 'number') {
    if ((id | 0) === id) {
      h = id | 0;
    } else {
      FLOAT[0] = id;
      h = FLOAT_BITS[0] ^ Math.imul(FLOAT_BITS[1], 0x9e3779b1);
    }
  } else {
    const length = id.length;
    h = length;
    if (length <= 2 * HASH_ENDS) {
      for (let i = 0; i < length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
    } else {
      // Bounded work for an id of any length; ids that differ only in the middle share a hash
      // and are told apart by comparing them.
      for (let i = 0; i < HASH_ENDS; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
      for (let i = length - HASH_ENDS; i < length; i++) {
        h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
      }
    }
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * A number below `GATE_SIZE` from little of an id: its length and last four characters, or the
 * low bits of a number. Equal ids give equal numbers.
 */
function gateKey(id: AeGridRowId): number {
  let h: number;
  if (typeof id === 'number') {
    h = id | 0;
  } else {
    const length = id.length;
    h = length;
    for (let i = length > 4 ? length - 4 : 0; i < length; i++) {
      h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
    }
  }
  return (h ^ (h >>> 16)) & (GATE_SIZE - 1);
}

/**
 * Id -> number, for the entries added so far: an open-addressing table in two typed arrays (the
 * number plus one, and the hash of the id), sized once for the entries it will hold. The ids
 * themselves are not stored: `idAt(number)` reads the id of an entry. The first entry added
 * with an id keeps it.
 *
 * Why not a `Map`: a million string ids cost 0.2 to 0.5 s to put into one (the engine computes
 * and stores a hash in each string), growing rehashes all entries inside one `set` (15 to 35 ms
 * at a million, a task of its own), and a `Map` cannot hold more than 2^24 entries.
 *
 * An id whose places are all taken after `MAX_PROBES` steps (ids crafted to share a hash) goes
 * into a `Map` instead, so no input makes a lookup or an addition walk a long chain.
 */
class IdTable {
  private readonly slots: Uint32Array;
  private readonly tags: Uint32Array;
  private readonly mask: number;
  private overflow: Map<AeGridRowId, number> | null = null;

  /** Throws a `RangeError` when the arrays cannot be allocated. */
  constructor(
    entries: number,
    private readonly idAt: (entry: number) => AeGridRowId,
  ) {
    // A place is found with a 31-bit mask.
    if (entries > 0x40000000) throw new RangeError('too many entries for an id table');
    let capacity = 16;
    while (capacity < entries * 2) capacity *= 2;
    this.slots = new Uint32Array(capacity);
    this.tags = new Uint32Array(capacity);
    this.mask = capacity - 1;
  }

  /** Add an entry under its id. False when an earlier entry has that id. */
  add(entry: number, id: AeGridRowId): boolean {
    const { slots, tags, mask } = this;
    const tag = hashId(id);
    let at = tag & mask;
    for (let step = 0; step < MAX_PROBES; step++) {
      const slot = slots[at];
      if (slot === 0) {
        slots[at] = entry + 1;
        tags[at] = tag;
        return true;
      }
      if (tags[at] === tag && this.idAt(slot - 1) === id) return false;
      at = (at + 1) & mask;
    }
    const overflow = (this.overflow ??= new Map());
    if (overflow.has(id)) return false;
    overflow.set(id, entry);
    return true;
  }

  /** The entry added first with this id, or -1. */
  find(id: AeGridRowId): number {
    const { slots, tags, mask } = this;
    const tag = hashId(id);
    let at = tag & mask;
    for (let step = 0; step < MAX_PROBES; step++) {
      const slot = slots[at];
      // An id in the overflow found all of these places taken, and places are never emptied.
      if (slot === 0) return -1;
      if (tags[at] === tag && this.idAt(slot - 1) === id) return slot - 1;
      at = (at + 1) & mask;
    }
    return this.overflow?.get(id) ?? -1;
  }
}

abstract class MemorySource implements RowSource {
  abstract readonly rowCount: number;
  readonly idField: string;
  /**
   * Row id -> source index for the rows before `indexed`; the first row with an id has it.
   * Reading a million ids into the table takes tens of milliseconds, so it is not done in one
   * go: the first lookup creates the table and starts a build in slices (`build`), and until
   * that is complete a lookup is answered from the part that exists and, failing that, by
   * reading the ids of the rows after it, which stores nothing and is quick. A large source is
   * indexed ahead of the first lookup (`prepare()`), so that lookup usually reads no rows at
   * all. `null` when the table could not be allocated: every lookup then reads rows.
   */
  private table: IdTable | null | undefined = undefined;
  private indexed = 0;
  /** The build under way; aborting it pauses the build where it is. */
  private build: AbortController | null = null;
  /** Calls off the wait for an idle moment in which `prepare()` starts the build. */
  private waiting: (() => void) | null = null;
  /** Lookups answered by reading rows since the build last had a slice (so: within one task). */
  private scans = 0;

  constructor(idField: string) {
    this.idField = idField;
  }

  abstract value(sourceIndex: number, col: Col): unknown;
  abstract row(sourceIndex: number): Record<string, unknown> | null;
  protected abstract rawId(sourceIndex: number): unknown;

  isLoaded(): boolean {
    return true;
  }

  rowId(sourceIndex: number): AeGridRowId {
    if (this.idField) {
      const id = this.rawId(sourceIndex);
      if (isIdValue(id)) return id;
    }
    return sourceIndex;
  }

  indexOfId(id: AeGridRowId): number {
    if (!this.idField) {
      return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < this.rowCount
        ? id
        : -1;
    }
    const table = this.index();
    if (table) {
      const found = table.find(id);
      if (found >= 0 || this.indexed >= this.rowCount) return found;
      if (++this.scans > MAX_ROW_SCANS) {
        // Many lookups in one task that did not come through `indicesOfIds()`.
        this.extend(table, null);
        return table.find(id);
      }
      this.startBuild();
    }
    // The table holds every row before `indexed`, so the first row from there on with this id
    // is the first row with it.
    for (let i = this.indexed, n = this.rowCount; i < n; i++) {
      if (this.rowId(i) === id) return i;
    }
    return -1;
  }

  indicesOfIds(ids: readonly unknown[]): number[] {
    const count = ids.length;
    const out: number[] = [];
    const table = this.idField ? this.index() : null;
    if (!table || this.indexed >= this.rowCount) {
      for (let k = 0; k < count; k++) {
        const id = ids[k];
        out[k] = isIdValue(id) ? this.indexOfId(id) : -1;
      }
      return out;
    }
    // From the part of the index that exists. The ids it does not hold are looked for together,
    // in a table of their own: `wanted` maps an id to its first position in `ids`.
    let wanted: IdTable | null = null;
    let left = 0;
    for (let k = 0; k < count; k++) {
      const id = ids[k];
      const found = isIdValue(id) ? table.find(id) : -1;
      out[k] = found;
      if (found >= 0 || !isIdValue(id)) continue;
      out[k] = -2;
      try {
        wanted ??= new IdTable(count, (position) => ids[position] as AeGridRowId);
      } catch {
        // No memory for the table: one by one.
        out[k] = this.indexOfId(id);
        continue;
      }
      if (wanted.add(k, id)) left++;
    }
    if (!wanted) return out;
    this.startBuild();
    // Row found for the id at a position of `ids` (the first position with that id).
    const rows = new Int32Array(count).fill(-1);
    // One pass over the rows that are not indexed yet, whatever the number of ids. Hashing the
    // id of every row is most of its cost, so for a moderate number of ids a row first has to
    // pass a filter on a few characters of its id, which lets no wanted id through unseen.
    let gate: Uint8Array | null = null;
    if (left <= GATE_MAX_IDS) {
      gate = new Uint8Array(GATE_SIZE);
      for (let k = 0; k < count; k++) {
        if (out[k] === -2) gate[gateKey(ids[k] as AeGridRowId)] = 1;
      }
    }
    for (let i = this.indexed, n = this.rowCount; i < n && left > 0; i++) {
      const id = this.rowId(i);
      if (gate !== null && gate[gateKey(id)] === 0) continue;
      const position = wanted.find(id);
      if (position >= 0 && rows[position] < 0) {
        rows[position] = i;
        left--;
      }
    }
    for (let k = 0; k < count; k++) {
      if (out[k] === -2) out[k] = rows[wanted.find(ids[k] as AeGridRowId)];
    }
    return out;
  }

  prepare(): void {
    if (!this.idField || this.rowCount < PREPARE_ROWS || this.rowCount > PREPARE_MAX_ROWS) return;
    if (this.build || this.waiting || this.indexed >= this.rowCount) return;
    this.waiting = whenPageIdle(() => {
      this.waiting = null;
      if (this.index()) this.startBuild();
    });
  }

  release(): void {
    this.waiting?.();
    this.waiting = null;
    this.build?.abort();
    this.build = null;
  }

  /** The table, created at the first lookup. */
  private index(): IdTable | null {
    if (this.table === undefined) {
      try {
        this.table = new IdTable(this.rowCount, (sourceIndex) => this.rowId(sourceIndex));
      } catch {
        this.table = null;
      }
    }
    return this.table;
  }

  /** Index rows from `indexed` on, until the slice is used up (`null`: to the end). */
  private extend(table: IdTable, slicer: Slicer | null): void {
    const n = this.rowCount;
    let i = this.indexed;
    while (i < n) {
      const stop = Math.min(n, i + INDEX_STEP);
      for (; i < stop; i++) table.add(i, this.rowId(i));
      // Kept current, so that a row that throws when read leaves the index true to its rows.
      this.indexed = i;
      if (slicer && slicer.due) break;
    }
  }

  private startBuild(): void {
    if (this.build || !this.table || this.indexed >= this.rowCount) return;
    this.waiting?.();
    this.waiting = null;
    const build = new AbortController();
    this.build = build;
    void this.runBuild(this.table, build);
  }

  private async runBuild(table: IdTable, build: AbortController): Promise<void> {
    try {
      const slicer = new Slicer(build.signal, INDEX_SLICE_MS);
      while (this.indexed < this.rowCount) {
        // Never in the task of the lookup that started it: that task has done its reading.
        await slicer.pause();
        this.scans = 0;
        this.extend(table, slicer);
      }
    } catch {
      // Released, or a row threw when it was read: the next lookup starts the build again.
    } finally {
      if (this.build === build) this.build = null;
    }
  }
}

/** Rows as an array of objects. The array and its rows are only ever read. */
class ArraySource extends MemorySource {
  readonly rowCount: number;

  constructor(
    private readonly rows: ReadonlyArray<unknown>,
    idField: string,
  ) {
    super(idField);
    this.rowCount = rows.length;
  }

  /** Row features slice: move a row within the caller's array, in place. */
  move(fromIndex: number, toIndex: number): boolean {
    const rows = this.rows as unknown[];
    if (!validMove(fromIndex, toIndex, this.rowCount) || Object.isFrozen(rows)) return false;
    try {
      const [row] = rows.splice(fromIndex, 1);
      rows.splice(toIndex, 0, row);
      return true;
    } catch {
      return false;
    }
  }

  value(sourceIndex: number, col: Col): unknown {
    const row = this.rows[sourceIndex];
    if (row === null || typeof row !== 'object') return undefined;
    return col.path ? readPath(row, col.path) : (row as Record<string, unknown>)[col.field];
  }

  protected rawId(sourceIndex: number): unknown {
    const row = this.rows[sourceIndex];
    return row !== null && typeof row === 'object'
      ? (row as Record<string, unknown>)[this.idField]
      : undefined;
  }

  row(sourceIndex: number): Record<string, unknown> | null {
    const row = this.rows[sourceIndex];
    return row !== null && typeof row === 'object' ? (row as Record<string, unknown>) : null;
  }

  /** Cell editing: see `writeRowField`. */
  set(sourceIndex: number, col: Col, value: unknown): boolean {
    return writeRowField(this.rows[sourceIndex], col, this.idField, value);
  }
}

/** Row features slice: whether two indices describe a move inside `count` rows. */
function validMove(fromIndex: number, toIndex: number, count: number): boolean {
  return (
    Number.isInteger(fromIndex) &&
    Number.isInteger(toIndex) &&
    fromIndex >= 0 &&
    toIndex >= 0 &&
    fromIndex < count &&
    toIndex < count &&
    fromIndex !== toIndex
  );
}

/** Rows as one array (or typed array) per field. */
class ColumnarSource extends MemorySource {
  readonly rowCount: number;
  private readonly columns: Record<string, ArrayLike<unknown>>;

  constructor(columns: Record<string, unknown>, rowCount: unknown, idField: string) {
    super(idField);
    const usable: Record<string, ArrayLike<unknown>> = Object.create(null);
    let shortest = Infinity;
    for (const key of Object.keys(columns)) {
      const column = columns[key];
      if (Array.isArray(column) || ArrayBuffer.isView(column)) {
        const length = (column as unknown as ArrayLike<unknown>).length;
        if (typeof length !== 'number') continue;
        usable[key] = column as unknown as ArrayLike<unknown>;
        shortest = Math.min(shortest, length);
      } else {
        warn(`columnar data: "${key}" is not an array or typed array and was ignored`);
      }
    }
    if (shortest === Infinity) shortest = 0;
    let count = shortest;
    if (rowCount !== undefined) {
      if (typeof rowCount === 'number' && Number.isInteger(rowCount) && rowCount >= 0) {
        if (rowCount > shortest) {
          warn(
            `columnar data: rowCount ${rowCount} exceeds the shortest column (${shortest}); using ${shortest}`,
          );
        }
        count = Math.min(rowCount, shortest);
      } else {
        warn('columnar data: rowCount must be a non-negative integer');
      }
    }
    this.columns = usable;
    this.rowCount = count;
  }

  value(sourceIndex: number, col: Col): unknown {
    const column = this.columns[col.field];
    return column ? column[sourceIndex] : undefined;
  }

  column(field: string): ArrayLike<unknown> | undefined {
    return this.columns[field];
  }

  protected rawId(sourceIndex: number): unknown {
    const column = this.columns[this.idField];
    return column ? column[sourceIndex] : undefined;
  }

  /**
   * Row features slice: move a row in every column, in place. Only the values between the two
   * indices are shifted, so the cost is the distance of the move, not the number of rows.
   */
  move(fromIndex: number, toIndex: number): boolean {
    if (!validMove(fromIndex, toIndex, this.rowCount)) return false;
    const columns = Object.keys(this.columns).map((key) => this.columns[key]);
    // All or nothing: a frozen column would leave the row torn between two positions.
    if (columns.some((column) => Object.isFrozen(column))) return false;
    for (const column of columns) {
      const values = column as unknown as {
        [index: number]: unknown;
        copyWithin(target: number, start: number, end: number): unknown;
      };
      const value = values[fromIndex];
      if (fromIndex < toIndex) values.copyWithin(fromIndex, fromIndex + 1, toIndex + 1);
      else values.copyWithin(toIndex + 1, toIndex, fromIndex);
      values[toIndex] = value;
    }
    return true;
  }

  /** Cell editing: `columns[field][sourceIndex] = value` on the caller's array or typed array. */
  set(sourceIndex: number, col: Col, value: unknown): boolean {
    const column = this.columns[col.field];
    if (!column || col.field === this.idField) return false;
    if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= this.rowCount) {
      return false;
    }
    try {
      (column as unknown[])[sourceIndex] = value;
      return true;
    } catch {
      // A frozen array, or a value the typed array cannot convert (a number in a BigInt array).
      return false;
    }
  }

  row(sourceIndex: number): Record<string, unknown> | null {
    if (sourceIndex < 0 || sourceIndex >= this.rowCount) return null;
    const row: Record<string, unknown> = {};
    for (const key of Object.keys(this.columns)) row[key] = this.columns[key][sourceIndex];
    return row;
  }
}

/** Largest row count the index arrays (Uint32) can address. */
const MAX_ROWS = 0xffffffff;

/** Wrap whatever was assigned to `data`. Anything unusable becomes an empty source. */
export function createRowSource(data: unknown, idField: string): RowSource {
  if (Array.isArray(data)) return new ArraySource(data, idField);
  if (data !== null && typeof data === 'object') {
    const columnar = data as { columns?: unknown; rowCount?: unknown };
    if (columnar.columns !== null && typeof columnar.columns === 'object') {
      const source = new ColumnarSource(
        columnar.columns as Record<string, unknown>,
        columnar.rowCount,
        idField,
      );
      if (source.rowCount <= MAX_ROWS) return source;
      warn(`data has more than ${MAX_ROWS} rows and was ignored`);
      return new ArraySource([], idField);
    }
  }
  if (data !== undefined && data !== null) {
    warn('data must be an array of row objects or { columns, rowCount }; showing no rows');
  }
  return new ArraySource([], idField);
}

/** Source indices of row ids, through the source's own way of finding many at once when it has one. */
export function indicesOfIds(source: RowSource, ids: readonly unknown[]): number[] {
  if (source.indicesOfIds) return source.indicesOfIds(ids);
  return ids.map((id) => (isIdValue(id) ? source.indexOfId(id) : -1));
}

/**
 * Let a source that wraps a memory source (calculated columns) find many ids at once the way the
 * memory source does. Everything else of the wrapper stays as it is.
 */
export function shareIdLookup(inner: RowSource, outer: RowSource): RowSource {
  if (outer !== inner && inner.indicesOfIds && !outer.indicesOfIds) {
    outer.indicesOfIds = (ids) =>
      (inner.indicesOfIds as (ids: readonly unknown[]) => number[])(ids);
  }
  return outer;
}
