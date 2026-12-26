import type { AeGridRowId } from '../types.js';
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

abstract class MemorySource implements RowSource {
  abstract readonly rowCount: number;
  readonly idField: string;
  private idIndex: Map<AeGridRowId, number> | null = null;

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
    // Built on first use: selection and focus restoration are the only callers.
    if (!this.idIndex) {
      const index = new Map<AeGridRowId, number>();
      for (let i = 0, n = this.rowCount; i < n; i++) {
        const key = this.rowId(i);
        if (!index.has(key)) index.set(key, i);
      }
      this.idIndex = index;
    }
    return this.idIndex.get(id) ?? -1;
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
