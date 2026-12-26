import type { AeGridFilter } from '../types.js';
import type { Col, DistinctValues, PipelineQuery, RowSource, RowView } from './contracts.js';
import { toBigInt, toEpoch, toNumber } from './format.js';
import { pipelineCore, workerSource } from './pipeline-core.js';
import type { CoreFilter, CoreRequest, KeyColumn, PipelineCore } from './pipeline-core.js';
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

function isBigArray(value: unknown): boolean {
  return value instanceof BigInt64Array || value instanceof BigUint64Array;
}

function toBooleanKey(value: unknown): number {
  if (value === true || value === 1 || value === 'true') return 1;
  if (value === false || value === 0 || value === 'false') return 0;
  return NaN;
}

function toStringKey(value: unknown): string | null {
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
  private inFlight: { id: number; request: CoreRequest; needed: Map<string, Col> } | null = null;
  // Column menus slice: distinct-value requests waiting for the Worker, by their own ids.
  private distinctSeq = 0;
  private distinctWaiting = new Map<
    number,
    { col: Col; limit: number; resolve: (result: DistinctValues | null) => void }
  >();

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
    this.dropDistinct();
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
    return id === exactKeyId(col) ? this.exactKeyColumn(col) : this.keyColumn(col);
  }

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
    return {
      request: {
        rowCount: source.rowCount,
        filters,
        quick,
        quickCols,
        sort,
        locale: query.locale,
      },
      needed,
    };
  }

  private runLocal(request: CoreRequest, needed: Map<string, Col>): RowView {
    for (const [id, col] of needed) {
      if (this.localCols.has(id)) continue;
      this.local.setColumn(id, this.columnFor(id, col));
      this.localCols.add(id);
    }
    return new IndexView(this.local.run(request).index, request.rowCount);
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
    error?: string;
    d?: number;
    res?: DistinctValues;
  }) {
    if (message.d !== undefined) {
      // Column menus slice: answer to a distinct-values request.
      const waiting = this.distinctWaiting.get(message.d);
      if (!waiting) return;
      this.distinctWaiting.delete(message.d);
      waiting.resolve(message.res ?? this.distinctLocal(waiting.col, waiting.limit));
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
    settle?.(new IndexView(message.index ?? null, flight.request.rowCount));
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
    if (flight && settle) settle(this.runLocal(flight.request, flight.needed));
    const waiting = [...this.distinctWaiting.values()];
    this.distinctWaiting.clear();
    for (const entry of waiting) entry.resolve(this.distinctLocal(entry.col, entry.limit));
  }

  // ---- column menus slice: distinct values for the set filter

  /** The data these requests were made for is gone. */
  private dropDistinct(): void {
    const waiting = [...this.distinctWaiting.values()];
    this.distinctWaiting.clear();
    for (const entry of waiting) entry.resolve(null);
  }

  private distinctLocal(col: Col, limit: number): DistinctValues | null {
    const source = this.source;
    if (!source) return null;
    const id = keyId(col);
    if (!this.localCols.has(id)) {
      this.local.setColumn(id, this.keyColumn(col));
      this.localCols.add(id);
    }
    return this.local.distinct(id, source.rowCount, limit);
  }

  /**
   * Distinct values of a column over all source rows with their row counts, the `limit` most
   * frequent first. Counted in the Worker for large data, like filtering and sorting. Resolves to
   * null when the source was replaced before the answer arrived.
   */
  distinct(col: Col, limit: number): Promise<DistinctValues | null> {
    const source = this.source;
    if (!source) return Promise.resolve(null);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return Promise.resolve(this.distinctLocal(col, limit));
    const key = keyId(col);
    const id = ++this.distinctSeq;
    try {
      if (!this.workerCols.has(key)) {
        worker.postMessage({ t: 'col', id: key, col: this.keyColumn(col) });
        this.workerCols.add(key);
        if (!this.localCols.has(key)) this.keys.delete(key);
      }
      worker.postMessage({ t: 'distinct', id, col: key, n: source.rowCount, limit });
    } catch (error) {
      this.onWorkerFailure(String(error));
      return Promise.resolve(this.distinctLocal(col, limit));
    }
    return new Promise((resolve) => {
      this.distinctWaiting.set(id, { col, limit, resolve });
    });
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
    const trivial = request.filters.length === 0 && !request.quick && request.sort.length === 0;
    if (trivial) return new IndexView(null, source.rowCount);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return this.runLocal(request, needed);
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
      return this.runLocal(request, needed);
    }
    this.inFlight = { id, request, needed };
    return new Promise<RowView | null>((resolve) => {
      this.settle = resolve;
    });
  }
}
