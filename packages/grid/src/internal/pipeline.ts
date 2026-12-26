import type { AeGridFilter } from '../types.js';
import type { Col, GroupQuery, PipelineQuery, RowSource, RowView } from './contracts.js';
import { toBigInt, toEpoch, toNumber } from './format.js';
import { pipelineCore, workerSource } from './pipeline-core.js';
import type {
  CoreFilter,
  CoreGroupRequest,
  CoreGroups,
  CoreRequest,
  KeyColumn,
  PipelineCore,
} from './pipeline-core.js';
import { IndexView } from './row-view.js';
import { warn } from './warn.js';

/** From this many rows on, filtering and sorting run in a Worker instead of on the main thread. */
export const WORKER_ROW_THRESHOLD = 50_000;

const DAY = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function keyId(col: Col): string {
  return `${col.type}|${col.field}`;
}

function exactKeyId(col: Col): string {
  return `exact|${col.field}`;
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
      return { col: id, kind: 'number', op: filter.op, a: filter.value, b: filter.valueTo };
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
  }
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

  setSource(source: RowSource): void {
    this.source = source;
    this.keys.clear();
    this.bigFields.clear();
    this.scanned.clear();
    this.local.reset();
    this.localCols.clear();
    this.workerCols.clear();
    if (this.worker) this.worker.postMessage({ t: 'reset' });
    this.cancel();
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
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.workerCols.clear();
    }
  }

  /** Reduce a column to filter/sort keys. The caller's data is read, never changed. */
  private keyColumn(col: Col): KeyColumn {
    const id = keyId(col);
    let key = this.keys.get(id);
    if (key) return key;
    const source = this.source as RowSource;
    const n = source.rowCount;
    if (col.type === 'text') {
      const data: Array<string | null> = Array.from({ length: n });
      for (let i = 0; i < n; i++) data[i] = toStringKey(source.value(i, col));
      key = { kind: 's', type: 'text', data };
    } else {
      const stored = source.column?.(col.field);
      const typed =
        col.type === 'number' &&
        ArrayBuffer.isView(stored) &&
        !(stored instanceof BigInt64Array) &&
        !(stored instanceof BigUint64Array) &&
        !(stored instanceof DataView);
      if (typed) {
        // Numbers in a typed array are already keys: no copy at all on the main thread.
        key = { kind: 'n', type: 'number', data: stored as ArrayLike<number> };
      } else {
        const data = new Float64Array(n);
        if (col.type === 'number') {
          let big = isBigArray(stored);
          for (let i = 0; i < n; i++) {
            const value = source.value(i, col);
            data[i] = toNumber(value);
            if (!big && (typeof value === 'bigint' || typeof value === 'string')) {
              big = toBigInt(value) !== null;
            }
          }
          if (big) this.bigFields.add(col.field);
        } else {
          const convert = col.type === 'date' ? toEpoch : toBooleanKey;
          for (let i = 0; i < n; i++) data[i] = convert(source.value(i, col));
        }
        key = { kind: 'n', type: col.type, data };
      }
    }
    this.keys.set(id, key);
    return key;
  }

  /**
   * Exact sort keys for a number column that holds integers beyond 2^53: the rank of each value
   * among the column's distinct values, compared as bigint and number without rounding.
   */
  private exactKeyColumn(col: Col): KeyColumn {
    const id = exactKeyId(col);
    let key = this.keys.get(id);
    if (key) return key;
    const source = this.source as RowSource;
    const n = source.rowCount;
    const values: Array<number | bigint | null> = Array.from({ length: n });
    const ranks = new Map<number | bigint, number>();
    const distinct: Array<number | bigint> = [];
    for (let i = 0; i < n; i++) {
      const raw = source.value(i, col);
      const big = toBigInt(raw);
      const number = big === null ? toNumber(raw) : NaN;
      const value = big !== null ? big : number === number ? number : null;
      values[i] = value;
      if (value !== null && !ranks.has(value)) {
        ranks.set(value, 0);
        distinct.push(value);
      }
    }
    distinct.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let rank = 0;
    for (let j = 0; j < distinct.length; j++) {
      // 1 and 1n are different map keys but the same number: they share a rank.
      if (j > 0 && distinct[j - 1] < distinct[j]) rank++;
      ranks.set(distinct[j], rank);
    }
    const data = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const value = values[i];
      data[i] = value === null ? NaN : (ranks.get(value) as number);
    }
    key = { kind: 'n', type: 'number', data };
    this.keys.set(id, key);
    return key;
  }

  private columnFor(id: string, col: Col): KeyColumn {
    if (id === bigKeyId(col)) return this.bigKeyColumn(col);
    return id === exactKeyId(col) ? this.exactKeyColumn(col) : this.keyColumn(col);
  }

  // ---------------------------------------------------------------- grouping slice

  /** The exact values of a number column that holds big integers, so the core can sum them as BigInt. */
  private bigKeyColumn(col: Col): KeyColumn {
    const id = bigKeyId(col);
    let key = this.keys.get(id);
    if (key) return key;
    const source = this.source as RowSource;
    const stored = source.column?.(col.field);
    if (isBigArray(stored)) {
      key = { kind: 'b', type: 'number', data: stored as ArrayLike<unknown> };
    } else {
      const n = source.rowCount;
      const data: Array<bigint | number | null> = Array.from({ length: n });
      for (let i = 0; i < n; i++) {
        const raw = source.value(i, col);
        const big = toBigInt(raw);
        const number = big === null ? toNumber(raw) : NaN;
        data[i] = big !== null ? big : number === number ? number : null;
      }
      key = { kind: 'b', type: 'number', data };
    }
    this.keys.set(id, key);
    return key;
  }

  /** Whether a number column holds integers beyond 2^53 (found on the first look at the column). */
  private isBig(col: Col): boolean {
    if (col.type !== 'number') return false;
    const id = keyId(col);
    if (!this.scanned.has(id)) {
      this.keyColumn(col);
      this.scanned.add(id);
    }
    return this.bigFields.has(col.field);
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
      };
    }
    return view;
  }

  // ---------------------------------------------------------------- end grouping slice

  private build(query: PipelineQuery): { request: CoreRequest; needed: Map<string, Col> } {
    const source = this.source as RowSource;
    const needed = new Map<string, Col>();
    const filters: CoreFilter[] = [];
    for (const spec of query.filters) {
      const filter = coreFilter(spec.col, spec.filter, spec.col.type !== 'text');
      if (!filter) continue;
      filters.push(filter);
      needed.set(filter.col, spec.col);
    }
    const quick = query.quickFilter.trim();
    const quickCols: string[] = [];
    if (quick) {
      for (const col of query.quickFilterCols) {
        quickCols.push(keyId(col));
        needed.set(keyId(col), col);
      }
    }
    const sort = [];
    for (const item of query.sort) {
      let id = keyId(item.col);
      if (item.col.type === 'number') {
        // The first look at a number column finds out whether it needs exact (bigint) ordering.
        if (!this.scanned.has(id)) {
          this.keyColumn(item.col);
          this.scanned.add(id);
        }
        if (this.bigFields.has(item.col.field)) id = exactKeyId(item.col);
      }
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
    // Grouping slice
    if (query.tree) request.tree = this.buildTree(query.tree.parentField, needed);
    else if (query.group) request.group = this.buildGroup(query.group, needed);
    return { request, needed };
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
    return this.wrap(this.local.run(request), request.rowCount, group);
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
  }) {
    const flight = this.inFlight;
    if (!flight || message.id !== flight.id) return;
    if (message.error !== undefined) {
      this.onWorkerFailure(message.error);
      return;
    }
    this.inFlight = null;
    const settle = this.settle;
    this.settle = null;
    settle?.(this.wrap(message, flight.request.rowCount, flight.group));
  }

  /** The Worker is unusable (blocked by CSP, crashed, ...): finish the pending request here. */
  private onWorkerFailure(reason: string): void {
    warn(`sorting and filtering moved to the main thread: ${reason}`);
    this.workerBroken = true;
    this.worker?.terminate();
    this.worker = null;
    this.workerCols.clear();
    const flight = this.inFlight;
    this.inFlight = null;
    const settle = this.settle;
    this.settle = null;
    if (flight && settle) settle(this.runLocal(flight.request, flight.needed, flight.group));
  }

  /**
   * Compute the view for a query. Returns the view directly when it was computed synchronously,
   * otherwise a promise that resolves to the view, or to null if a newer request replaced it.
   */
  run(query: PipelineQuery): RowView | Promise<RowView | null> {
    this.cancel();
    const source = this.source;
    if (!source) return new IndexView(null, 0);
    const { request, needed } = this.build(query);
    const trivial =
      request.filters.length === 0 &&
      !request.quick &&
      request.sort.length === 0 &&
      !request.group &&
      !request.tree;
    // Grouping slice: what the result's group structure answers (a tree has no levels).
    const group = query.tree ? NO_GROUPS : query.group;
    if (trivial) return new IndexView(null, source.rowCount);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return this.runLocal(request, needed, group);
    const id = this.seq;
    try {
      for (const [key, col] of needed) {
        if (this.workerCols.has(key)) continue;
        // Structured clone copies the keys; the caller's buffers are never transferred away.
        worker.postMessage({ t: 'col', id: key, col: this.columnFor(key, col) });
        this.workerCols.add(key);
        // The keys now live in the worker; do not hold a second copy here.
        if (!this.localCols.has(key)) this.keys.delete(key);
      }
      worker.postMessage({ t: 'run', id, req: request });
    } catch (error) {
      this.onWorkerFailure(String(error));
      return this.runLocal(request, needed, group);
    }
    this.inFlight = { id, request, needed, group };
    return new Promise<RowView | null>((resolve) => {
      this.settle = resolve;
    });
  }
}
