import type { AeGridCompoundFilter, AeGridFilter, AeGridNumberFilter } from '../types.js';
import type {
  Col,
  DistinctOptions,
  DistinctValues,
  GroupQuery,
  PipelineQuery,
  RowSource,
  RowView,
} from './contracts.js';
import { toBigInt, toEpoch, toNumber } from './format.js';
import { pipelineCore, workerSource } from './pipeline-core.js';
import type {
  CoreDistinctOptions,
  CoreFilter,
  CoreGroupRequest,
  CoreGroups,
  CoreRequest,
  KeyColumn,
  PipelineCore,
} from './pipeline-core.js';
import { IndexView } from './row-view.js';
import { defaultEditor } from './edit-spec.js';
import { warn } from './warn.js';

/** A distinct-values request: what the panel asks for, plus the filters that decide which rows count. */
export interface DistinctRequest extends DistinctOptions {
  /** Filters and quick filter of the view without the column's own filter; no sort, no groups. */
  query?: PipelineQuery;
}

/** From this many rows on, filtering and sorting run in a Worker instead of on the main thread. */
export const WORKER_ROW_THRESHOLD = 50_000;

/** Longest stretch of main-thread work (ms) while a column is handed to the Worker. */
const SLICE_MS = 16;
/** Cell editing: above this many edited cells of one column its keys are extracted again instead of patched. */
const PATCH_LIMIT = 20_000;
const KEY_TYPES = ['text', 'number', 'date', 'boolean'] as const;

const DAY = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function keyId(col: Col): string {
  return `${col.type}|${col.field}`;
}

/**
 * Id of the key column a number column with integers beyond 2^53 is ordered and compared by: its
 * exact values (the `big|` column, see `bigKeyId`). The core ranks them itself, off the main
 * thread; there is no separate rank column any more.
 */
function exactKeyId(col: Col): string {
  return `big|${col.field}`;
}

function maskKeyId(col: Col): string {
  return `mask|${col.id}`;
}

/** Grouping slice: id of the key column holding a big-integer column's exact values, for sums. */
function bigKeyId(col: Col): string {
  return `big|${col.field}`;
}

const NO_GROUPS: GroupQuery = { levels: [], aggregates: [], items: [] };

function isBigArray(value: unknown): boolean {
  return value instanceof BigInt64Array || value instanceof BigUint64Array;
}

export function toBooleanKey(value: unknown): number {
  if (value === true || value === 1 || value === 'true') return 1;
  if (value === false || value === 0 || value === 'false') return 0;
  return NaN;
}

export function toStringKey(value: unknown): string | null {
  switch (typeof value) {
    case 'string':
      return value === '' ? null : value;
    case 'number':
      return value === value ? String(value) : null;
    case 'boolean':
    case 'bigint':
      return String(value);
    case 'object':
      return value instanceof Date && value.getTime() === value.getTime()
        ? value.toISOString()
        : null;
    default:
      return null;
  }
}

/**
 * Empty values: the text key of a cell. '' stays '' (the core treats it as empty or as a value,
 * as the request says), so switching `emptyValues` needs no new keys.
 */
function textKey(value: unknown): string | null {
  return value === '' ? '' : toStringKey(value);
}

/** The key of one cell value, as `keyColumn` computes it for a whole column. */
function keyValue(type: (typeof KEY_TYPES)[number], value: unknown): number | string | null {
  if (type === 'text') return textKey(value);
  if (type === 'number') return toNumber(value);
  return type === 'date' ? toEpoch(value) : toBooleanKey(value);
}

/** Start and end (inclusive) of what a date filter value denotes: a whole day for `YYYY-MM-DD`, else an instant. */
function dateBounds(value: unknown): [number, number] | null {
  if (typeof value === 'string' && DATE_ONLY.test(value)) {
    const start = Date.parse(value);
    return start === start ? [start, start + DAY - 1] : null;
  }
  const at = toEpoch(value);
  return at === at ? [at, at] : null;
}

/** Translate a validated public filter into the numeric/text form the core evaluates. */
function coreFilter(col: Col, filter: AeGridFilter, numericKeys: boolean): CoreFilter | null {
  const id = keyId(col);
  switch (filter.kind) {
    case 'text':
      return {
        col: id,
        kind: 'text',
        op: filter.op,
        text: filter.value ?? '',
        caseSensitive: filter.caseSensitive,
      };
    case 'number':
      return {
        col: id,
        kind: 'number',
        op: filter.op,
        a: toNumber(filter.value),
        b: toNumber(filter.valueTo),
      };
    case 'date': {
      if (filter.op === 'blank' || filter.op === 'notBlank') {
        return { col: id, kind: 'number', op: filter.op };
      }
      const from = dateBounds(filter.value);
      if (!from) return null;
      switch (filter.op) {
        case 'equals':
          return { col: id, kind: 'number', op: 'between', a: from[0], b: from[1] };
        case 'notEquals':
          return { col: id, kind: 'number', op: 'notBetween', a: from[0], b: from[1] };
        case 'before':
          return { col: id, kind: 'number', op: 'lt', a: from[0] };
        case 'after':
          return { col: id, kind: 'number', op: 'gt', a: from[1] };
        case 'between': {
          const to = dateBounds(filter.valueTo);
          return to ? { col: id, kind: 'number', op: 'between', a: from[0], b: to[1] } : null;
        }
      }
      return null;
    }
    case 'set': {
      const values: Array<string | number> = [];
      let includeNull = false;
      for (const value of filter.values) {
        if (value === null || value === '') {
          includeNull = true;
        } else if (numericKeys) {
          const key =
            col.type === 'boolean'
              ? toBooleanKey(value)
              : col.type === 'date'
                ? toEpoch(value)
                : toNumber(value);
          if (key === key) values.push(key);
        } else {
          values.push(String(value));
        }
      }
      return { col: id, kind: 'set', op: 'in', values, includeNull };
    }
    default:
      return null;
  }
}

/** A number filter operand as an exact value: a bigint for an integer beyond 2^53, else a number. */
function exactOperand(value: unknown): number | bigint {
  const big = toBigInt(value);
  return big !== null ? big : toNumber(value);
}

function isNumberCondition(filter: AeGridFilter): filter is AeGridNumberFilter {
  return filter.kind === 'number';
}

/**
 * The exact test of one number condition on a value that is a bigint, a number, or NaN for an
 * empty cell. Comparing a bigint with a number by `<`, `>`, `==` is exact; `===` is never true.
 */
function exactTest(filter: AeGridNumberFilter): (v: number | bigint) => boolean {
  const op = filter.op;
  const a = exactOperand(filter.value);
  const b = exactOperand(filter.valueTo);
  return (v) => {
    if (v !== v) return op === 'notEquals' || op === 'blank';
    switch (op) {
      case 'equals':
        return v == a;
      case 'notEquals':
        return v != a;
      case 'lt':
        return v < a;
      case 'lte':
        return v <= a;
      case 'gt':
        return v > a;
      case 'gte':
        return v >= a;
      case 'between':
        return v >= a && v <= b;
      case 'blank':
        return false;
      default:
        return true;
    }
  };
}

/** Whether a number filter operand is an integer that a double cannot hold. */
function isBigOperand(value: unknown): boolean {
  return typeof value === 'string' || typeof value === 'bigint';
}

/** The words of a quick filter, exactly as the core splits them. */
function quickTokens(text: string): string[] {
  return text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 16);
}

/** Whether a column's text could contain any of the words; mirrors the core's own shortcuts. */
function quickRelevant(col: Col, tokens: string[]): boolean {
  if (col.type === 'text') return true;
  for (const token of tokens) {
    if (col.type === 'boolean') {
      if ('true'.includes(token) || 'false'.includes(token)) return true;
    } else if (col.type === 'date') {
      if (/^[0-9:.\-+tz]+$/.test(token)) return true;
    } else if (/^[0-9.e+\-infty]+$/.test(token)) return true;
  }
  return false;
}

/** Let the browser handle input and paint before the next slice of work. */
function pause(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

/** A key column being filled, a range of rows at a time. */
interface KeyJob {
  key: KeyColumn;
  /** Rows still have to be filled in (false when the key was complete from the start). */
  pending: boolean;
  fill(from: number, to: number): void;
}

let sharedWorkerUrl: string | null = null;

/**
 * Runs the row pipeline for a source: synchronously for small data, in a Worker for large data,
 * falling back to the main thread if a Worker cannot be created or fails. Only the latest
 * request's result is delivered.
 */
export class Pipeline {
  private source: RowSource | null = null;
  private local: PipelineCore = pipelineCore();
  private localCols = new Set<string>();
  private keys = new Map<string, KeyColumn>();
  /** Number columns holding integers beyond 2^53, which sort by exact rank instead of by double. */
  private bigFields = new Set<string>();
  private scanned = new Set<string>();
  /** Exact number filters in effect, by mask key: the filter, a signature of its operands, and the field read. */
  private masks = new Map<
    string,
    { filter: AeGridNumberFilter | AeGridCompoundFilter; signature: string; field: string }
  >();
  /** Cell editing: how often the keys behind an id were changed by edits; a hand-over under way starts over. */
  private edits = new Map<string, number>();
  /** Bumped whenever everything handed to the Worker so far is void (new source, Worker gone). */
  private epoch = 0;
  /** Number columns being looked through for big integers, a slice at a time (see `scan`). */
  private scans = new Map<string, Promise<boolean>>();
  /** Columns on their way to the Worker. */
  private uploads = new Map<string, Promise<boolean>>();
  private worker: Worker | null = null;
  private workerCols = new Set<string>();
  private workerBroken = false;
  private seq = 0;
  private settle: ((view: RowView | null) => void) | null = null;
  private inFlight: {
    id: number;
    request: CoreRequest;
    needed: Map<string, Col>;
    group: GroupQuery | undefined;
  } | null = null;
  // Column menus slice: distinct-value requests waiting for the Worker, by their own ids.
  private distinctSeq = 0;
  private distinctWaiting = new Map<
    number,
    {
      col: Col;
      limit: number;
      options: DistinctRequest | undefined;
      resolve: (result: DistinctValues | null) => void;
    }
  >();
  /** Key columns the last query read. */
  private lastNeeded = new Set<string>();

  setSource(source: RowSource): void {
    this.source = source;
    this.keys.clear();
    this.bigFields.clear();
    this.scanned.clear();
    this.masks.clear();
    this.edits.clear();
    this.epoch++;
    this.uploads.clear();
    this.scans.clear();
    this.local.reset();
    this.localCols.clear();
    this.workerCols.clear();
    this.lastNeeded.clear();
    if (this.worker) this.worker.postMessage({ t: 'reset' });
    this.cancel();
    this.dropDistinct();
  }

  /** Cell editing: forget every copy of a key column; it is extracted again when next needed. */
  private dropKey(id: string): void {
    this.keys.delete(id);
    if (this.localCols.delete(id)) this.local.drop(id);
    if (this.workerCols.delete(id)) this.worker?.postMessage({ t: 'drop', id });
    this.edited(id);
  }

  /** Cell editing: the keys behind an id changed; a hand-over that is under way starts over. */
  private edited(id: string): void {
    if (this.uploads.has(id) || this.scans.has(id)) {
      this.edits.set(id, (this.edits.get(id) ?? 0) + 1);
    }
  }

  /**
   * Cell editing: cells of `col` were written into the source at these source indices. Brings
   * every cached key of the column's field up to date, here and in the Worker, in time
   * proportional to the number of cells, and returns whether the last query read the column, in
   * which case the caller runs the query again.
   *
   * This is the one place that decides whether an edit changes the view. Every stage reads rows
   * through key columns listed in the query's `needed` set (filters and their exact masks, the
   * quick filter, sort keys, group levels, aggregates, tree parents), so "the last query read a
   * key of this field" covers all of them: an edit to a grouped or aggregated column runs the
   * query again, which moves the row between groups and recomputes the aggregates and the total.
   */
  cellsChanged(col: Col, indices: readonly number[]): boolean {
    const source = this.source;
    if (!source || indices.length === 0) return false;
    let affects = false;
    if (col.type === 'number' && !this.bigFields.has(col.field)) {
      // An integer beyond 2^53 typed into the column: from now on it sorts and filters exactly.
      for (const index of indices) {
        if (toBigInt(source.value(index, col)) !== null) {
          this.bigFields.add(col.field);
          break;
        }
      }
    }
    // Exact ranks depend on every value of the column, exact values and exact filter masks are
    // read from the rows on the main thread: all three are rebuilt on demand.
    const derived = [bigKeyId(col)];
    for (const [id, mask] of this.masks) if (mask.field === col.field) derived.push(id);
    for (const id of derived) {
      if (this.lastNeeded.has(id)) affects = true;
      this.dropKey(id);
    }
    for (const type of KEY_TYPES) {
      const id = `${type}|${col.field}`;
      if (this.lastNeeded.has(id)) affects = true;
      // A hand-over under way reads the rows itself and has sent some already: it starts over.
      this.edited(id);
      const cached = this.keys.get(id);
      const inWorker = this.workerCols.has(id);
      if (!cached && !inWorker) continue;
      if (indices.length > PATCH_LIMIT) {
        this.dropKey(id);
        continue;
      }
      const values: Array<number | string | null> = [];
      for (const index of indices) values.push(keyValue(type, source.value(index, col)));
      if (this.localCols.has(id)) {
        // The local core shares the cached array; this also drops the ranks derived from it.
        this.local.patch(id, indices, values);
      } else if (cached && cached.data !== source.column?.(col.field)) {
        // (A typed number column is its own key and already holds the new values.)
        const data = cached.data as unknown[];
        for (let k = 0; k < indices.length; k++) data[indices[k]] = values[k];
      }
      if (inWorker && this.worker) {
        try {
          this.worker.postMessage({ t: 'patch', id, i: indices, v: values });
        } catch {
          this.dropKey(id);
        }
      }
    }
    return affects;
  }

  /** Drop any result still on its way. */
  private cancel(): void {
    this.seq++;
    this.inFlight = null;
    if (this.settle) {
      const settle = this.settle;
      this.settle = null;
      settle(null);
    }
  }

  /** Release the Worker. It is recreated on demand. */
  dispose(): void {
    this.cancel();
    this.dropDistinct();
    this.epoch++;
    this.uploads.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.workerCols.clear();
    }
  }

  /**
   * Start reducing a column to filter/sort keys. The caller's data is read, never changed.
   * Filling is separate from allocation so that large columns can be produced in slices.
   */
  private keyJob(col: Col): KeyJob {
    const source = this.source as RowSource;
    const n = source.rowCount;
    if (col.type === 'text') {
      // Filled front to back, so the array never has holes.
      const data: Array<string | null> = [];
      return {
        key: { kind: 's', type: 'text', data },
        pending: n > 0,
        fill: (from, to) => {
          for (let i = from; i < to; i++) data[i] = textKey(source.value(i, col));
        },
      };
    }
    const stored = source.column?.(col.field);
    const typed =
      col.type === 'number' &&
      ArrayBuffer.isView(stored) &&
      !(stored instanceof BigInt64Array) &&
      !(stored instanceof BigUint64Array) &&
      !(stored instanceof DataView);
    if (typed) {
      // Numbers in a typed array are already keys: no copy at all on the main thread.
      return {
        key: { kind: 'n', type: 'number', data: stored as ArrayLike<number> },
        pending: false,
        fill: () => {},
      };
    }
    const data = new Float64Array(n);
    if (col.type === 'number') {
      let big = isBigArray(stored);
      if (big) this.bigFields.add(col.field);
      return {
        key: { kind: 'n', type: 'number', data },
        pending: true,
        fill: (from, to) => {
          for (let i = from; i < to; i++) {
            const value = source.value(i, col);
            data[i] = toNumber(value);
            if (!big && (typeof value === 'bigint' || typeof value === 'string')) {
              big = toBigInt(value) !== null;
              if (big) this.bigFields.add(col.field);
            }
          }
        },
      };
    }
    const convert = col.type === 'date' ? toEpoch : toBooleanKey;
    return {
      key: { kind: 'n', type: col.type, data },
      pending: true,
      fill: (from, to) => {
        for (let i = from; i < to; i++) data[i] = convert(source.value(i, col));
      },
    };
  }

  /** The filter/sort keys of a column, computed in one go and kept. */
  private keyColumn(col: Col): KeyColumn {
    const id = keyId(col);
    let key = this.keys.get(id);
    if (key) return key;
    const job = this.keyJob(col);
    if (job.pending) job.fill(0, (this.source as RowSource).rowCount);
    key = job.key;
    this.keys.set(id, key);
    if (col.type === 'number') this.scanned.add(id);
    return key;
  }

  /** Whether a number column holds integers beyond 2^53. The first question looks at the column. */
  private isBig(col: Col): boolean {
    if (col.type !== 'number') return false;
    const id = keyId(col);
    if (!this.scanned.has(id)) {
      if (isBigArray((this.source as RowSource).column?.(col.field))) {
        this.bigFields.add(col.field);
        this.scanned.add(id);
      } else {
        this.keyColumn(col);
      }
    }
    return this.bigFields.has(col.field);
  }

  /**
   * A number filter that must compare exactly (the column holds integers beyond 2^53, or the
   * operand is one): which rows pass is decided here, with bigint arithmetic, into a 0/1 column
   * that the core then filters on.
   */
  private maskJob(id: string, col: Col): KeyJob {
    const source = this.source as RowSource;
    const filter = (this.masks.get(id) as { filter: AeGridNumberFilter | AeGridCompoundFilter })
      .filter;
    const tests =
      filter.kind === 'compound'
        ? filter.conditions.map((part) => exactTest(part as AeGridNumberFilter))
        : [exactTest(filter)];
    const all = filter.kind !== 'compound' || filter.join === 'and';
    const data = new Uint8Array(source.rowCount);
    return {
      key: { kind: 'n', type: 'number', data },
      pending: true,
      fill: (from, to) => {
        for (let i = from; i < to; i++) {
          const raw = source.value(i, col);
          const big = toBigInt(raw);
          const v = big !== null ? big : toNumber(raw);
          let pass = all;
          for (let k = 0; k < tests.length; k++) {
            if (tests[k](v) !== all) {
              pass = !all;
              break;
            }
          }
          data[i] = pass ? 1 : 0;
        }
      },
    };
  }

  /** Start producing the key column behind an id. */
  private jobFor(id: string, col: Col): KeyJob {
    const done = this.keys.get(id);
    if (done) return { key: done, pending: false, fill: () => {} };
    if (id === maskKeyId(col)) return this.maskJob(id, col);
    // The exact values of a big-integer column: for sums, and for the core to rank.
    if (id === bigKeyId(col)) return this.bigJob(col);
    return this.keyJob(col);
  }

  private columnFor(id: string, col: Col): KeyColumn {
    if (id === bigKeyId(col)) return this.bigKeyColumn(col);
    if (id !== maskKeyId(col)) return this.keyColumn(col);
    let key = this.keys.get(id);
    if (!key) {
      const job = this.maskJob(id, col);
      job.fill(0, (this.source as RowSource).rowCount);
      key = job.key;
      this.keys.set(id, key);
    }
    return key;
  }

  /** Route a number filter that needs exact comparison through a mask column. */
  private exactFilter(col: Col, filter: AeGridNumberFilter | AeGridCompoundFilter): CoreFilter {
    const id = maskKeyId(col);
    const one = (part: AeGridNumberFilter) =>
      `${part.op}|${String(part.value)}|${String(part.valueTo)}`;
    const signature =
      filter.kind === 'compound'
        ? `${filter.join}:${filter.conditions.map((part) => one(part as AeGridNumberFilter)).join(':')}`
        : one(filter);
    if (this.masks.get(id)?.signature !== signature) {
      // Other operands: whatever was computed or handed over for this column is void.
      this.masks.set(id, { filter, signature, field: col.field });
      this.keys.delete(id);
      this.localCols.delete(id);
      this.workerCols.delete(id);
      this.uploads.delete(id);
    }
    return { col: id, kind: 'number', op: 'equals', a: 1 };
  }

  // ---------------------------------------------------------------- grouping slice

  /**
   * The exact values of a number column that holds big integers (bigint, number or null per
   * row), so the core can sum them as BigInt and rank them for sorting, grouping, min, max and
   * distinct counts. A BigInt array is used as it is; anything else is read a range of rows at
   * a time, so a large column never blocks the main thread on its way to the Worker.
   */
  private bigJob(col: Col): KeyJob {
    const source = this.source as RowSource;
    const stored = source.column?.(col.field);
    if (isBigArray(stored)) {
      return {
        key: { kind: 'b', type: 'number', data: stored as ArrayLike<unknown> },
        pending: false,
        fill: () => {},
      };
    }
    // Filled front to back, so the array never has holes.
    const data: Array<bigint | number | null> = [];
    return {
      key: { kind: 'b', type: 'number', data },
      pending: source.rowCount > 0,
      fill: (from, to) => {
        for (let i = from; i < to; i++) {
          const raw = source.value(i, col);
          const big = toBigInt(raw);
          const number = big === null ? toNumber(raw) : NaN;
          data[i] = big !== null ? big : number === number ? number : null;
        }
      },
    };
  }

  /** The exact values of a big-integer column, computed in one go and kept (small data). */
  private bigKeyColumn(col: Col): KeyColumn {
    const id = bigKeyId(col);
    let key = this.keys.get(id);
    if (key) return key;
    const job = this.bigJob(col);
    if (job.pending) job.fill(0, (this.source as RowSource).rowCount);
    key = job.key;
    this.keys.set(id, key);
    return key;
  }

  /** Translate the group part of a query and list the key columns it needs. */
  private buildGroup(group: GroupQuery, needed: Map<string, Col>): CoreGroupRequest {
    const levels = group.levels.map((level) => {
      const id = this.isBig(level.col) ? exactKeyId(level.col) : keyId(level.col);
      needed.set(id, level.col);
      return {
        col: id,
        dir: level.direction === 'desc' ? (-1 as const) : (1 as const),
        nullsFirst: level.nulls === 'first',
        collation: level.col.collation,
        order: level.order === 'aggregate' ? 'agg' : level.order,
        agg: level.orderAggregate,
      };
    });
    const aggs = group.aggregates.map((spec) => {
      let id = keyId(spec.col);
      if (this.isBig(spec.col)) {
        // Sums need the exact values; comparisons and distinct counts need the exact ranks.
        if (spec.fn === 'sum' || spec.fn === 'avg') id = bigKeyId(spec.col);
        else if (spec.fn === 'min' || spec.fn === 'max' || spec.fn === 'countDistinct') {
          id = exactKeyId(spec.col);
        }
        // (`exactKeyId` and `bigKeyId` name the same column: the core ranks the exact values.)
      }
      needed.set(id, spec.col);
      return { col: id, fn: spec.fn, collation: spec.col.collation };
    });
    return { levels, aggs };
  }

  /** Translate a tree-data query: the parent ids (and the row ids they refer to) become key columns. */
  private buildTree(parentField: string, needed: Map<string, Col>): CoreRequest['tree'] {
    const source = this.source as RowSource;
    const idField = source.idField ?? '';
    const typed = (field: string) => {
      const stored = source.column?.(field);
      return ArrayBuffer.isView(stored) && !isBigArray(stored) && !(stored instanceof DataView);
    };
    // Typed arrays are compared as numbers without copying; anything else by its text.
    const type = typed(parentField) && (!idField || typed(idField)) ? 'number' : 'text';
    const column = (field: string): Col => ({
      id: `ae-grid:tree:${field}`,
      field,
      path: field.includes('.') ? field.split('.') : null,
      header: '',
      type,
      width: 0,
      minWidth: 0,
      maxWidth: 0,
      pin: null,
      align: 'start',
      sortable: false,
      filterable: false,
      resizable: false,
      hidden: true,
      format: null,
      collation: 'binary',
      special: null,
      aggregate: null,
      editable: false,
      editor: defaultEditor(type),
      readOnlyField: null,
    });
    const parent = column(parentField);
    needed.set(keyId(parent), parent);
    if (!idField) return { parent: keyId(parent), id: null };
    const id = column(idField);
    needed.set(keyId(id), id);
    return { parent: keyId(parent), id: keyId(id) };
  }

  private wrap(
    result: { index?: Uint32Array | null; groups?: CoreGroups },
    rowCount: number,
    group: GroupQuery | undefined,
    sqlEmpty?: boolean,
  ): RowView {
    const index = result.index ?? null;
    const view = new IndexView(index, rowCount);
    if (result.groups && group && this.source) {
      view.groups = {
        ...result.groups,
        query: group,
        source: this.source,
        index,
        rowCount: view.rowCount,
        sqlEmpty: !!sqlEmpty,
      };
    }
    return view;
  }

  // ---------------------------------------------------------------- end grouping slice

  private build(query: PipelineQuery): {
    request: CoreRequest;
    needed: Map<string, Col>;
    /** A filter cannot be evaluated, so no row passes. */
    none: boolean;
  } {
    const source = this.source as RowSource;
    const needed = new Map<string, Col>();
    const filters: CoreFilter[] = [];
    let none = false;
    for (const spec of query.filters) {
      const { col, filter: input } = spec;
      let filter: CoreFilter | null;
      if (input.kind === 'compound') {
        const numbers = col.type === 'number' && input.conditions.every(isNumberCondition);
        const exact =
          numbers &&
          (input.conditions as AeGridNumberFilter[]).some(
            (part) =>
              part.op !== 'blank' &&
              part.op !== 'notBlank' &&
              (isBigOperand(part.value) || isBigOperand(part.valueTo) || this.isBig(col)),
          );
        if (exact) {
          // One mask for the whole compound: both conditions are compared exactly, row by row.
          filter = this.exactFilter(col, input);
        } else {
          const parts: CoreFilter[] = [];
          for (const part of input.conditions) {
            const core = coreFilter(col, part, col.type !== 'text');
            if (core) parts.push(core);
          }
          filter =
            parts.length === input.conditions.length
              ? { col: keyId(col), kind: input.join === 'and' ? 'all' : 'any', op: '', parts }
              : null;
        }
      } else if (
        input.kind === 'number' &&
        col.type === 'number' &&
        input.op !== 'blank' &&
        input.op !== 'notBlank' &&
        (isBigOperand(input.value) || isBigOperand(input.valueTo) || this.isBig(col))
      ) {
        filter = this.exactFilter(col, input);
      } else {
        filter = coreFilter(col, input, col.type !== 'text');
      }
      if (!filter) {
        none = true;
        continue;
      }
      filters.push(filter);
      needed.set(filter.col, col);
    }
    const quick = query.quickFilter.trim();
    const quickCols: string[] = [];
    if (quick) {
      const tokens = quickTokens(quick);
      for (const col of query.quickFilterCols) {
        // Columns whose text cannot contain any of the words are not even handed over.
        if (!quickRelevant(col, tokens)) continue;
        quickCols.push(keyId(col));
        needed.set(keyId(col), col);
      }
    }
    const sort = [];
    for (const item of query.sort) {
      let id = keyId(item.col);
      // A number column holding integers beyond 2^53 sorts by exact rank instead of by double.
      if (item.col.type === 'number' && this.isBig(item.col)) id = exactKeyId(item.col);
      sort.push({
        col: id,
        dir: item.direction === 'desc' ? (-1 as const) : (1 as const),
        nullsFirst: item.nulls === 'first',
        collation: item.col.collation,
      });
      needed.set(id, item.col);
    }
    const request: CoreRequest = {
      rowCount: source.rowCount,
      filters,
      quick,
      quickCols,
      sort,
      locale: query.locale,
    };
    // Empty values: '' is a value (see `PipelineQuery.sqlEmpty`).
    if (query.sqlEmpty) request.sqlEmpty = true;
    // Grouping slice
    if (query.tree) request.tree = this.buildTree(query.tree.parentField, needed);
    else if (query.group) request.group = this.buildGroup(query.group, needed);
    return { request, needed, none };
  }

  private runLocal(
    request: CoreRequest,
    needed: Map<string, Col>,
    group: GroupQuery | undefined,
  ): RowView {
    for (const [id, col] of needed) {
      if (this.localCols.has(id)) continue;
      this.local.setColumn(id, this.columnFor(id, col));
      this.localCols.add(id);
    }
    return this.wrap(this.local.run(request), request.rowCount, group, request.sqlEmpty);
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerBroken || typeof Worker !== 'function') return null;
    try {
      if (!sharedWorkerUrl) {
        sharedWorkerUrl = URL.createObjectURL(
          new Blob([workerSource()], { type: 'text/javascript' }),
        );
      }
      const worker = new Worker(sharedWorkerUrl);
      worker.onmessage = (event: MessageEvent) => this.onWorkerMessage(event.data);
      worker.onerror = (event) => {
        event.preventDefault?.();
        this.onWorkerFailure('the worker could not run');
      };
      worker.onmessageerror = () => this.onWorkerFailure('a worker message could not be read');
      this.worker = worker;
      return worker;
    } catch (error) {
      warn(`sorting and filtering stay on the main thread: ${String(error)}`);
      this.workerBroken = true;
      return null;
    }
  }

  private onWorkerMessage(message: {
    id: number;
    index?: Uint32Array | null;
    groups?: CoreGroups;
    error?: string;
    d?: number;
    res?: DistinctValues;
  }) {
    if (message.d !== undefined) {
      // Column menus slice: answer to a distinct-values request.
      const waiting = this.distinctWaiting.get(message.d);
      if (!waiting) return;
      this.distinctWaiting.delete(message.d);
      waiting.resolve(
        message.res ?? this.distinctLocal(waiting.col, waiting.limit, waiting.options),
      );
      return;
    }
    const flight = this.inFlight;
    if (!flight || message.id !== flight.id) return;
    if (message.error !== undefined) {
      this.onWorkerFailure(message.error);
      return;
    }
    this.inFlight = null;
    const settle = this.settle;
    this.settle = null;
    settle?.(this.wrap(message, flight.request.rowCount, flight.group, flight.request.sqlEmpty));
  }

  /** The Worker is unusable (blocked by CSP, crashed, ...): finish the pending request here. */
  private onWorkerFailure(reason: string): void {
    warn(`sorting and filtering moved to the main thread: ${reason}`);
    this.workerBroken = true;
    this.worker?.terminate();
    this.worker = null;
    this.workerCols.clear();
    this.epoch++;
    this.uploads.clear();
    const flight = this.inFlight;
    this.inFlight = null;
    const settle = this.settle;
    this.settle = null;
    if (flight && settle) settle(this.runLocal(flight.request, flight.needed, flight.group));
    const waiting = [...this.distinctWaiting.values()];
    this.distinctWaiting.clear();
    for (const entry of waiting) {
      entry.resolve(this.distinctLocal(entry.col, entry.limit, entry.options));
    }
  }

  // ---- column menus slice: distinct values for the set filter

  /** The data these requests were made for is gone. */
  private dropDistinct(): void {
    const waiting = [...this.distinctWaiting.values()];
    this.distinctWaiting.clear();
    for (const entry of waiting) entry.resolve(null);
  }

  /**
   * What the core is told for a distinct-values request: the search text, the values to keep,
   * and the other filters as a request of their own (with the key columns it reads).
   */
  private distinctOptions(options: DistinctRequest | undefined): {
    core: CoreDistinctOptions | undefined;
    needed: Map<string, Col>;
  } {
    const needed = new Map<string, Col>();
    if (!options) return { core: undefined, needed };
    const core: CoreDistinctOptions = {};
    if (options.search) core.search = options.search.toLowerCase();
    if (options.keep && options.keep.length > 0) core.keep = options.keep;
    const query = options.query;
    if (query && (query.filters.length > 0 || query.quickFilter.trim())) {
      // The same filters the view runs with, so nothing that is handed over for them changes.
      const built = this.build(query);
      if (built.none) built.request.none = true;
      core.req = built.request;
      for (const [id, col] of built.needed) needed.set(id, col);
    }
    return { core, needed };
  }

  private distinctLocal(col: Col, limit: number, options?: DistinctRequest): DistinctValues | null {
    const source = this.source;
    if (!source) return null;
    const id = keyId(col);
    const { core, needed } = this.distinctOptions(options);
    needed.set(id, col);
    for (const [key, keyCol] of needed) {
      if (this.localCols.has(key)) continue;
      this.local.setColumn(key, this.columnFor(key, keyCol));
      this.localCols.add(key);
    }
    return this.local.distinct(id, source.rowCount, limit, core);
  }

  /**
   * Distinct values of a column with their row counts, the `limit` most frequent first. With
   * `options.query` only rows passing its filters and quick filter are counted (the caller
   * leaves the column's own filter out); `options.search` and `options.keep` are described on
   * `DistinctOptions`. Counted in the Worker for large data, like filtering and sorting. Resolves
   * to null when the source was replaced before the answer arrived.
   */
  distinct(col: Col, limit: number, options?: DistinctRequest): Promise<DistinctValues | null> {
    const source = this.source;
    if (!source) return Promise.resolve(null);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return Promise.resolve(this.distinctLocal(col, limit, options));
    const id = ++this.distinctSeq;
    const result = new Promise<DistinctValues | null>((resolve) => {
      this.distinctWaiting.set(id, { col, limit, options, resolve });
    });
    void this.sendDistinct(worker, id, col, source.rowCount, limit, options);
    return result;
  }

  /**
   * Hand the columns over like a filter or sort would (in slices, sharing a hand-over that is
   * already under way), then ask the Worker to count. A request that was answered meanwhile
   * (the source was replaced, or the Worker failed and the count was done here) is left alone.
   */
  private async sendDistinct(
    worker: Worker,
    id: number,
    col: Col,
    rowCount: number,
    limit: number,
    options: DistinctRequest | undefined,
  ): Promise<void> {
    const key = keyId(col);
    try {
      // Number columns the other filters read are looked through in slices first (see `run`).
      const pending = options && options.query ? this.unscanned(options.query) : [];
      if (pending.length > 0) {
        await Promise.all(pending.map((entry) => this.scan(entry)));
        if (!this.distinctWaiting.has(id)) return;
      }
      const { core, needed } = this.distinctOptions(options);
      needed.set(key, col);
      for (const [neededKey, neededCol] of needed) {
        const complete = await this.handOver(worker, neededKey, neededCol);
        if (!this.distinctWaiting.has(id)) return;
        if (!complete || this.worker !== worker) {
          throw new Error('a column could not be handed over');
        }
      }
      worker.postMessage({ t: 'distinct', id, col: key, n: rowCount, limit, o: core });
    } catch (error) {
      if (this.distinctWaiting.has(id)) this.onWorkerFailure(String(error));
    }
  }

  /** Make sure a key column is in the Worker, joining a hand-over that has already started. */
  private handOver(worker: Worker, key: string, col: Col): Promise<boolean> {
    if (this.workerCols.has(key)) return Promise.resolve(true);
    let upload = this.uploads.get(key);
    if (!upload) {
      const started: Promise<boolean> = this.upload(worker, key, col).finally(() => {
        if (this.uploads.get(key) === started) this.uploads.delete(key);
      });
      upload = started;
      this.uploads.set(key, started);
    }
    return upload;
  }

  /**
   * Hand one key column to the Worker without ever blocking the main thread for long: rows are
   * reduced to keys a slice at a time, and text, whose copy into the Worker is the expensive
   * part, is posted slice by slice and assembled there. Resolves to false when the hand-over
   * was abandoned (new source, Worker gone, other filter operands).
   */
  private async upload(worker: Worker, id: string, col: Col): Promise<boolean> {
    const epoch = this.epoch;
    const mask = this.masks.get(id);
    const current = () =>
      this.epoch === epoch && this.worker === worker && this.masks.get(id) === mask;
    let job = this.jobFor(id, col);
    let key = job.key;
    // Text, and big integers kept in a plain array, are posted a slice at a time: their
    // structured clone is the expensive part. (`text` reads "goes over in parts".)
    const text = key.kind === 's' || (key.kind === 'b' && Array.isArray(key.data));
    const part = key.kind === 'b' ? 'b' : undefined;
    const n = (this.source as RowSource).rowCount;
    // Cell editing: cells of the column written while it is on its way make the rows already
    // sent stale, so the hand-over starts over with the keys as they are then.
    const version = () => this.edits.get(id) ?? 0;
    let seen = version();
    if (job.pending || text) {
      let size = 4096;
      let started = performance.now();
      for (let at = 0; at < n;) {
        const to = Math.min(n, at + size);
        const before = performance.now();
        if (job.pending) job.fill(at, to);
        if (text) {
          const rows = (key.data as Array<unknown>).slice(at, to);
          worker.postMessage({ t: 'part', id, n, at, rows, k: part });
        }
        at = to;
        const now = performance.now();
        // Aim for a few slices per stretch, whatever the rows cost.
        if (now - before < SLICE_MS / 4) size = Math.min(size * 2, 1 << 17);
        else if (now - before > SLICE_MS / 2) size = Math.max(size >> 1, 256);
        if (now - started >= SLICE_MS && at < n) {
          await pause();
          if (!current()) return false;
          if (version() !== seen) {
            seen = version();
            job = this.jobFor(id, col);
            key = job.key;
            at = 0;
          }
          started = performance.now();
        }
      }
      if (keyId(col) === id && col.type === 'number') this.scanned.add(id);
    }
    if (n === 0 && text) worker.postMessage({ t: 'part', id, n, at: 0, rows: [], k: part });
    // Structured clone copies the keys; the caller's buffers are never transferred away.
    if (!text) worker.postMessage({ t: 'col', id, col: key });
    this.workerCols.add(id);
    // The keys now live in the worker; do not hold a second copy here.
    if (!this.localCols.has(id)) this.keys.delete(id);
    return true;
  }

  /** Hand over the columns a request needs, then start it in the Worker. */
  private async send(
    worker: Worker,
    id: number,
    request: CoreRequest,
    needed: Map<string, Col>,
  ): Promise<void> {
    try {
      for (const [key, col] of needed) {
        if (this.workerCols.has(key)) continue;
        const complete = await this.handOver(worker, key, col);
        // A newer request took over; the column it shares with this one is already on its way.
        if (this.seq !== id || this.worker !== worker) return;
        if (!complete) throw new Error('a column could not be handed over');
      }
      worker.postMessage({ t: 'run', id, req: request });
    } catch (error) {
      if (this.inFlight?.id === id) this.onWorkerFailure(String(error));
    }
  }

  /**
   * The number columns a query reads whose values have not been looked at yet. `build()` asks
   * each whether it holds integers beyond 2^53 (`isBig`), which reads every row of the column.
   */
  private unscanned(query: PipelineQuery): Col[] {
    const source = this.source as RowSource;
    const out = new Map<string, Col>();
    const add = (col: Col) => {
      if (col.type !== 'number' || this.scanned.has(keyId(col))) return;
      // A typed array answers at once.
      if (ArrayBuffer.isView(source.column?.(col.field))) return;
      out.set(keyId(col), col);
    };
    for (const spec of query.filters) {
      const filter = spec.filter;
      if (
        filter.kind === 'number' ||
        (filter.kind === 'compound' && filter.conditions.some(isNumberCondition))
      ) {
        add(spec.col);
      }
    }
    for (const item of query.sort) add(item.col);
    if (query.group && !query.tree) {
      for (const level of query.group.levels) add(level.col);
      for (const spec of query.group.aggregates) add(spec.col);
    }
    return [...out.values()];
  }

  /**
   * Reduce a number column to its keys a slice of rows at a time, noting on the way whether it
   * holds integers beyond 2^53, so that `isBig()` never has to read a large column in one task.
   * Resolves to false when the source was replaced meanwhile.
   */
  private scan(col: Col): Promise<boolean> {
    const id = keyId(col);
    let running = this.scans.get(id);
    if (running) return running;
    const source = this.source as RowSource;
    const n = source.rowCount;
    const work = async (): Promise<boolean> => {
      const version = () => this.edits.get(id) ?? 0;
      let seen = version();
      let job = this.keyJob(col);
      let size = 4096;
      let started = performance.now();
      for (let at = 0; at < n && job.pending;) {
        const to = Math.min(n, at + size);
        const before = performance.now();
        job.fill(at, to);
        at = to;
        const now = performance.now();
        if (now - before < SLICE_MS / 4) size = Math.min(size * 2, 1 << 17);
        else if (now - before > SLICE_MS / 2) size = Math.max(size >> 1, 256);
        if (now - started >= SLICE_MS && at < n) {
          await pause();
          if (this.source !== source) return false;
          if (version() !== seen) {
            // Cells of the column were edited: the keys read so far may be stale.
            seen = version();
            job = this.keyJob(col);
            at = 0;
          }
          started = performance.now();
        }
      }
      if (this.source !== source) return false;
      if (!this.keys.has(id)) this.keys.set(id, job.key);
      this.scanned.add(id);
      return true;
    };
    running = work().finally(() => {
      if (this.scans.get(id) === running) this.scans.delete(id);
    });
    this.scans.set(id, running);
    return running;
  }

  /**
   * Compute the view for a query. Returns the view directly when it was computed synchronously,
   * otherwise a promise that resolves to the view, or to null if a newer request replaced it.
   */
  run(query: PipelineQuery): RowView | Promise<RowView | null> {
    this.cancel();
    const source = this.source;
    if (!source) return new IndexView(null, 0);
    // Large data: columns that have to be read before the request can even be put together are
    // read in slices first. (Without a Worker everything runs here anyway.)
    const large = source.rowCount >= WORKER_ROW_THRESHOLD && this.ensureWorker() !== null;
    const pending = large ? this.unscanned(query) : [];
    if (pending.length === 0) return this.start(query);
    const id = this.seq;
    return Promise.all(pending.map((col) => this.scan(col))).then((done) => {
      // A newer request, or new data, took over.
      if (this.seq !== id || this.source !== source || done.includes(false)) return null;
      return this.start(query);
    });
  }

  /** Put the request together and run it, here or in the Worker. */
  private start(query: PipelineQuery): RowView | Promise<RowView | null> {
    const source = this.source as RowSource;
    const { request, needed, none } = this.build(query);
    this.lastNeeded = new Set(needed.keys());
    // Grouping slice: what the result's group structure answers (a tree has no levels).
    const group = query.tree ? NO_GROUPS : query.group;
    if (none) {
      // A filter that cannot be evaluated matches nothing. Grouped and tree views still get
      // their (empty) structure from the core, so the layers above see what they always see.
      if (!request.group && !request.tree) {
        return new IndexView(new Uint32Array(0), source.rowCount);
      }
      request.none = true;
    }
    const trivial =
      request.filters.length === 0 &&
      !request.quick &&
      request.sort.length === 0 &&
      !request.group &&
      !request.tree &&
      !request.none;
    if (trivial) return new IndexView(null, source.rowCount);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return this.runLocal(request, needed, group);
    const id = this.seq;
    this.inFlight = { id, request, needed, group };
    const result = new Promise<RowView | null>((resolve) => {
      this.settle = resolve;
    });
    void this.send(worker, id, request, needed);
    return result;
  }
}
