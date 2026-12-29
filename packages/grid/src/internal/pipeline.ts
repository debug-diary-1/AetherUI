import type { AeGridCompoundFilter, AeGridFilter, AeGridNumberFilter } from '../types.js';
import type {
  AdvancedNode,
  Col,
  DistinctOptions,
  DistinctValues,
  GroupQuery,
  PipelineQuery,
  PivotQuery,
  RowFilterSpec,
  FilterSpec,
  RowSource,
  RowView,
} from './contracts.js';
import { toBigInt, toEpoch, toNumber } from './format.js';
import {
  CELL_TEXT,
  formulaWork,
  GRID_FORMULA_ROW_STEPS,
  GRID_FORMULA_STEPS,
  GRID_FORMULA_TEXT,
  plainText,
  SCALAR_LENGTH,
} from './formula-cost.js';
import { ISSUE_MARKERS, judgeFormulas, ROW_MARKERS } from './formula.js';
import type { CalcColumn, CalcResult, FormulaIssueCode } from './formula.js';
import { PackedText } from './packed-text.js';
import { CALC_TEXT_CAP, pipelineCore, pipelineParts, workerSource } from './pipeline-core.js';
// Charts slice
import type { CoreChart, CoreChartRequest } from './pipeline-core.js';
import type { ChartExcept, ChartRequest, ChartValues } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import type {
  CoreDistinctOptions,
  CoreAdvNode,
  CoreCalc,
  CoreCalcNode,
  CoreCalcResult,
  CorePackedText,
  CoreFilter,
  CoreGroupRequest,
  CorePart,
  CoreGroups,
  CorePivot,
  CorePivotRequest,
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
/** Responsiveness slice: how long a stretch of key slices may keep the main thread (ms). */
const STRETCH_MS = 8;
/** What one slice should cost (ms); the slice size follows the measured cost. */
const SLICE_TARGET_MS = 3;
/** Cell editing: above this many edited cells of one column its keys are extracted again instead of patched. */
const PATCH_LIMIT = 20_000;
const KEY_TYPES = ['text', 'number', 'date', 'boolean'] as const;

// Calculated columns slice: how formulas are kept from blocking the page.
/** How long calculated columns may be computed inside `run()` before the rest moves to the background (ms). */
const CALC_SYNC_MS = 6;
/** How long one stretch of background computation on the main thread may take (ms). */
const CALC_SLICE_MS = 5;
/** What one block of rows should cost (ms); the block size follows the measured cost. */
const CALC_BLOCK_MS = 2;
/**
 * The Worker computes a column a stretch of rows at a time: this many to begin with, then as
 * many as take about `CALC_CHUNK_MS`, so that it is never busy for long with one request. Text
 * comes back in two buffers a stretch (`CorePackedText`), which are transferred and kept as
 * they are (`PackedText`): at most `CALC_CHUNK_TEXT_ROWS` rows and about
 * `CALC_CHUNK_TEXT_BYTES` of text at a time, so that a stretch that is handed back to the
 * Worker later (`uploadPacked`) is a small copy.
 */
/**
 * A write is followed by the calculated columns row by row, at once, for up to this many steps
 * of work by estimate (what one row may take at most: a millisecond or so of ordinary work);
 * beyond that the columns are computed again in the background.
 */
const CALC_FOLLOW_STEPS = GRID_FORMULA_ROW_STEPS;
const CALC_CHUNK_ROWS = 2048;
const CALC_CHUNK_MS = 32;
const CALC_CHUNK_MAX_ROWS = 1 << 18;
const CALC_CHUNK_TEXT_ROWS = 1 << 14;
const CALC_CHUNK_TEXT_BYTES = 1 << 20;
/** Cells computed ahead of their column are kept up to about this many, and this much text. */
const CALC_CACHE_CELLS = 16_384;
const CALC_CACHE_CHARS = 33_554_432;

/**
 * What a text column that formulas read holds: the longest value, all values together, what was
 * written since it was measured, and whether all of it is plain (`plainText`).
 */
interface CalcSize {
  longest: number;
  total: number;
  written: number;
  plain: boolean;
}

/** A calculated column being filled on the main thread, front to back. */
interface CalcFill {
  entry: CalcColumn;
  /** Ids of the key columns the formula reads, in the local core. */
  deps: string[];
  data: Float64Array | Array<string | null>;
  codes: Uint8Array | null;
  /** Rows 0..filled are computed. */
  filled: number;
  /** Rows per block, following what a block costs. */
  size: number;
  /** What the text produced so far takes in memory, as `CoreCalcResult.size` counts it. */
  chars: number;
}

/** A cell computed ahead of its column: the key and the error code of the row, as a result holds them. */
interface CalcCell {
  v: number | string | null;
  c: number;
  /** The paint (or read) that last used it; see `calcEvict`. */
  s: number;
}

const DAY = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Aggregates slice: the delimiter of the path a tree's key column reads (see `buildTree`). */
const pathDelimiters = new WeakMap<Col, string>();
const PATH_KEY = 'path';

function keyId(col: Col): string {
  // Aggregates slice: the path of a tree row is its own key column, apart from the text keys a
  // visible column on the same field has, and apart per delimiter.
  const delimiter = pathDelimiters.get(col);
  return delimiter === undefined
    ? `${col.type}|${col.field}`
    : `${PATH_KEY}${JSON.stringify(delimiter)}|${col.field}`;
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

// ---- advanced filter slice
/** Prefix of the mask columns of exact number conditions inside the advanced filter. */
const ADV_MASK = 'mask|adv|';
/** Prefix of the stored column holding the ids of `grid.rowFilter`. */
const ROW_FILTER = 'rowfilter|';

/**
 * A column that exists only to be reduced to keys (the row id field). Only `field`, `path` and
 * `type` are read from it; the cast keeps this literal independent of what else a `Col` carries.
 */
function keyOnlyCol(field: string, type: 'text' | 'number'): Col {
  return {
    id: `ae-grid:key:${field}`,
    field,
    path: field.includes('.') ? field.split('.') : null,
    header: '',
    type,
    collation: 'binary',
    special: null,
  } as unknown as Col;
}

function isBigArray(value: unknown): boolean {
  return value instanceof BigInt64Array || value instanceof BigUint64Array;
}

export function toBooleanKey(value: unknown): number {
  if (value === true || value === 1 || value === 'true') return 1;
  if (value === false || value === 0 || value === 'false') return 0;
  return NaN;
}

const PATH_SEPARATOR = '\u001f';
const MAX_PATH_SEGMENTS = 64;
const MAX_PATH_SEGMENT_LENGTH = 500;

/**
 * Aggregates slice: the path of a tree row as its segments joined by U+001F, or null when the
 * value is not a path. A path is an array of strings or numbers, or one string with `delimiter`
 * between the segments; empty segments are dropped, long paths and segments are cut.
 */
export function toPathKey(value: unknown, delimiter: string): string | null {
  let parts: unknown[];
  if (typeof value === 'string') parts = value.length > 100_000 ? [] : value.split(delimiter);
  else if (Array.isArray(value)) parts = value;
  else return null;
  const segments: string[] = [];
  for (let i = 0; i < parts.length && segments.length < MAX_PATH_SEGMENTS; i++) {
    const part = parts[i];
    if (typeof part !== 'string' && typeof part !== 'number' && typeof part !== 'bigint') continue;
    const text = String(part).split(PATH_SEPARATOR).join(' ').slice(0, MAX_PATH_SEGMENT_LENGTH);
    if (text !== '') segments.push(text);
  }
  return segments.length > 0 ? segments.join(PATH_SEPARATOR) : null;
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

/** A turn of the timer queue: timers that are due run before the caller goes on. */
function timerPause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A key column being filled, a range of rows at a time. */
interface KeyJob {
  key: KeyColumn;
  /** Rows still have to be filled in (false when the key was complete from the start). */
  pending: boolean;
  fill(from: number, to: number): void;
}

/**
 * The Worker's source as a URL, per set of pipeline parts (see `CorePart`): pipelines created
 * with the same parts share one.
 */
const sharedWorkerUrls: Array<{ parts: readonly CorePart[]; url: string }> = [];

function workerUrl(parts: readonly CorePart[]): string {
  for (const entry of sharedWorkerUrls) {
    if (entry.parts.length === parts.length && entry.parts.every((part, i) => part === parts[i])) {
      return entry.url;
    }
  }
  const url = URL.createObjectURL(new Blob([workerSource(parts)], { type: 'text/javascript' }));
  sharedWorkerUrls.push({ parts, url });
  return url;
}

/**
 * Runs the row pipeline for a source: synchronously for small data, in a Worker for large data,
 * falling back to the main thread if a Worker cannot be created or fails. Only the latest
 * request's result is delivered.
 */
export class Pipeline {
  private source: RowSource | null = null;
  /**
   * The stages the features loaded so far add (grouping, pivot, aggregates): read once, so the
   * main-thread core and the Worker of this pipeline carry the same ones.
   */
  private parts: readonly CorePart[] = pipelineParts();
  private local: PipelineCore = pipelineCore(this.parts);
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
  /** Columns on their way to the Worker. */
  private uploads = new Map<string, Promise<boolean>>();
  /** Responsiveness slice: number columns being reduced to keys a slice at a time, by key id. */
  private scans = new Map<string, Promise<boolean>>();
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
    pivot: PivotQuery | undefined;
  } | null = null;
  // Charts slice: chart requests waiting for the Worker, by their own ids; `local` computes the
  // same answer here when the Worker fails.
  private chartSeq = 0;
  private chartWaiting = new Map<
    number,
    { local: () => ChartValues | null; resolve: (values: ChartValues | null) => void }
  >();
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
  /** Advanced filter slice: key columns given as they are (the ids of `grid.rowFilter`), by id. */
  private provided = new Map<string, KeyColumn>();
  // Calculated columns slice: the plan, the results by column id (read by the row source that
  // shows them), the computation under way, and requests waiting for the Worker.
  private calc: CalcColumn[] = [];
  private calcById = new Map<string, CalcColumn>();
  readonly calcResults = new Map<string, CalcResult>();
  private calcRunning: { epoch: number; plan: CalcColumn[]; done: Promise<void> } | null = null;
  /**
   * Calculated columns that are not on display, by id (the formulas layer says which), and of
   * those the ones that were read since the rows were set. What is neither on display nor read
   * (by a query, by a column that is computed, by anything that reads a cell) is left for when
   * it is: `calcLater`, for large data only. `calcAsks` counts what was taken out of it.
   */
  private calcUnshown: ReadonlySet<string> = new Set<string>();
  private calcAsked = new Set<string>();
  private calcLater: ReadonlySet<string> = new Set<string>();
  private calcAsks = 0;
  /** The column being filled on the main thread, by column id (at most one at a time). */
  private calcFills = new Map<string, CalcFill>();
  /** Cells computed ahead of their columns (the rows on display), by column id and source index. */
  private calcCache = new Map<string, Map<number, CalcCell>>();
  private calcCacheCells = 0;
  private calcCacheChars = 0;
  private calcStamp = 0;
  /** Counts the writes into the source while columns are being computed: what was read is stale. */
  private calcEdits = 0;
  /** While painting: until when cells may be computed ahead (0: no limit), and how many were left out. */
  private calcDeadline = 0;
  private calcSkips = 0;
  /** `run()` used its time for the columns without finishing: the paint that follows adds none. */
  private calcSpent = false;
  /** What the text of the stored results takes in memory (`CoreCalcResult.size`), against `GRID_FORMULA_TEXT`. */
  private calcChars = 0;
  /** Whether the plan was held against the bounds for the rows of this source (`calcJudge`). */
  private calcJudged = false;
  /** The columns `calcJudge` found over a bound, by id, with the bound. */
  private calcRefused = new Map<string, 'row' | 'work' | 'text'>();
  /** The steps one row of a calculated column takes at most, by id, as `calcJudge` found. */
  private calcRowSteps = new Map<string, number>();
  /** Counts the writes that made a measured text column unmeasured. */
  private calcSizeWrites = 0;
  /** Steps left for following writes row by row (`calcFollow`); null outside of a write. */
  private calcFollowLeft: number | null = null;
  /** How long the values of the text columns are that formulas read, by field. */
  private calcSizes = new Map<string, CalcSize>();
  private calcSeq = 0;
  private calcWaiting = new Map<number, (result: CoreCalcResult | 'capped' | null) => void>();
  /** Called when results arrived or changed outside of `run()`'s own answer. */
  onCalcChange: (() => void) | null = null;
  /** Called (in a microtask) when reading a cell started a computation: the grid is busy. */
  onCalcStart: (() => void) | null = null;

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
    // Calculated columns slice: results belong to the rows they were computed from.
    for (const result of this.calcResults.values()) {
      if (result.data instanceof PackedText) result.data.retired = true;
    }
    this.calcResults.clear();
    this.calcAsked.clear();
    this.calcSort();
    this.calcChars = 0;
    this.calcJudged = false;
    this.calcRefused.clear();
    this.calcRowSteps.clear();
    this.calcSizes.clear();
    this.calcRunning = null;
    this.calcFills.clear();
    this.calcForget();
    if (this.worker) this.worker.postMessage({ t: 'reset' });
    this.cancel();
    this.dropDistinct();
    this.dropCharts();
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
    // Calculated columns slice: cells computed ahead of their column may have read these rows,
    // and so may a computation that is under way.
    if (this.calcCacheCells > 0) {
      for (const cells of this.calcCache.values()) {
        for (const index of indices) {
          const cell = cells.get(index);
          if (cell && cells.delete(index)) this.calcUncount(cell);
        }
      }
    }
    if (this.calcRunning) this.calcEdits++;
    // Text that formulas read was written. Text longer than any the column held, or a lot of
    // it: the column is measured again and nothing is computed from it before the plan was
    // held against the bounds again. Otherwise what was written counts on top (what it
    // replaced is not known here).
    const outer = this.calcFollowLeft === null;
    if (outer) this.calcFollowLeft = CALC_FOLLOW_STEPS;
    const size = col.type === 'text' ? this.calcSizes.get(col.field) : undefined;
    if (size) {
      let longest = 0;
      let written = 0;
      let plain = true;
      for (const index of indices) {
        const value = source.value(index, col);
        const length =
          typeof value === 'string' ? value.length : value == null ? 0 : String(value).length;
        written += length;
        if (length > longest) longest = length;
        if (plain && typeof value === 'string' && !plainText(value)) plain = false;
      }
      // Text whose case is slow to change, written into a column that had none.
      if (!plain) size.plain = false;
      if (
        longest > size.longest ||
        size.written + written > (size.total >> 3) + 4096 ||
        // A column is refused: what was written may have made room for it.
        this.calcRefused.size > 0
      ) {
        this.calcSizes.delete(col.field);
        this.calcSizeWrites++;
        this.calcFollowLeft = 0;
      } else {
        size.total += written;
        size.written += written;
      }
      this.calcJudged = false;
    }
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
    // Aggregates slice: so are the paths of a tree read from this field.
    for (const id of this.lastNeeded) {
      if (id.startsWith(PATH_KEY) && id.endsWith(`|${col.field}`) && !derived.includes(id)) {
        derived.push(id);
      }
    }
    // Advanced filter slice: the row filter marks rows by their ids; a changed id marks anew.
    if (source.idField && col.field === source.idField) derived.push(...this.provided.keys());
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
    // Calculated columns slice: the columns computed from this one follow.
    if (this.calcFollow(col, indices)) affects = true;
    if (outer) this.calcFollowLeft = null;
    return affects;
  }

  // ---------------------------------------------------------------- calculated columns slice

  /**
   * The calculated columns, each after the ones it reads. Results whose formula, type and
   * inputs are unchanged are kept, so assigning equal columns again computes nothing.
   */
  setCalc(plan: CalcColumn[]): void {
    this.calc = plan;
    this.calcById.clear();
    const wanted = new Map<string, string>();
    for (const entry of plan) {
      wanted.set(entry.col.id, entry.signature);
      this.calcById.set(entry.col.id, entry);
    }
    for (const [id, result] of this.calcResults) {
      if (wanted.get(id) !== result.signature) this.calcDrop(id, result);
    }
    // What was computed ahead, or half-way, belongs to the plan before; so does the verdict.
    this.calcFills.clear();
    this.calcForget();
    this.calcJudged = false;
    this.calcRefused.clear();
    this.calcRowSteps.clear();
    for (const id of this.calcAsked) if (!wanted.has(id)) this.calcAsked.delete(id);
    this.calcSort();
  }

  /**
   * Which calculated columns are not on display. One that is, from now on, is computed with the
   * rest; one that is no longer and has no result yet is left for when it is read.
   */
  calcShow(unshown: ReadonlySet<string>): void {
    this.calcUnshown = unshown;
    const before = this.calcLater;
    this.calcSort();
    let fewer = false;
    for (const id of before) if (!this.calcLater.has(id)) fewer = true;
    if (fewer) this.calcTake(true);
  }

  /**
   * Settle what is left for later: a column that is not on display, was not read, and is read
   * by no column that is computed. Large data only: small data is complete before anything
   * reads it, as ever. (The plan lists each column after the ones it reads.)
   */
  private calcSort(): void {
    const later = new Set<string>();
    const source = this.source;
    if (source && source.rowCount >= WORKER_ROW_THRESHOLD && this.calcUnshown.size > 0) {
      const read = new Set<string>();
      for (let k = this.calc.length - 1; k >= 0; k--) {
        const entry = this.calc[k];
        const id = entry.col.id;
        if (this.calcUnshown.has(id) && !this.calcAsked.has(id) && !read.has(id)) {
          later.add(id);
          continue;
        }
        for (const dep of entry.deps) if (dep.formula !== undefined) read.add(dep.id);
      }
    }
    this.calcLater = later;
  }

  /**
   * These columns are read now: none of them is left for later any more. Returns whether one
   * was. With `start`, what that leaves to compute is started (a query does that itself).
   */
  private calcAsk(cols: Iterable<Col | null | undefined>, start: boolean): boolean {
    if (this.calcLater.size === 0) return false;
    let asked = false;
    for (const col of cols) {
      if (!col || col.formula === undefined || !this.calcLater.has(col.id)) continue;
      this.calcAsked.add(col.id);
      asked = true;
    }
    if (!asked) return false;
    this.calcSort();
    this.calcTake(start);
    return true;
  }

  /** Columns were taken out of what is left for later: a computation under way goes on to them. */
  private calcTake(start: boolean): void {
    this.calcAsks++;
    if (!start || !this.source || this.calcRunning || this.calcDue().length === 0) return;
    void this.calcStart();
    queueMicrotask(() => this.onCalcStart?.());
  }

  /** Forget the cells computed ahead of their columns. */
  private calcForget(): void {
    this.calcCache.clear();
    this.calcCacheCells = 0;
    this.calcCacheChars = 0;
  }

  private calcUncount(cell: CalcCell): void {
    this.calcCacheCells--;
    if (typeof cell.v === 'string') this.calcCacheChars -= cell.v.length;
  }

  /** Whether calculated columns are still being computed in the background. */
  get calcPending(): boolean {
    return this.calcRunning !== null;
  }

  /** Resolves when the calculated columns that are being computed are complete; null when none is. */
  get calcSettled(): Promise<void> | null {
    return this.calcRunning ? this.calcRunning.done : null;
  }

  /**
   * Painting: from now on a cell that is not computed yet is computed only until `ms`
   * milliseconds have passed; after that such cells read as blank and are counted. `null` ends
   * that and returns how many cells were left blank (the caller paints again).
   */
  calcBudget(ms: number | null): number {
    if (ms === null) {
      this.calcDeadline = 0;
      return this.calcSkips;
    }
    this.calcStamp++;
    this.calcSkips = 0;
    // The task that just spent its time on the columns themselves computes no cell ahead.
    this.calcDeadline = performance.now() + (this.calcSpent ? 0 : ms);
    this.calcSpent = false;
    return 0;
  }

  /** Forget a result and every key derived from it. */
  private calcDrop(id: string, result: CalcResult): void {
    this.calcResults.delete(id);
    if (result.data instanceof PackedText) result.data.retired = true;
    this.calcChars -= result.chars;
    for (const type of KEY_TYPES) {
      const key = `${type}|${result.field}`;
      this.dropKey(key);
      this.scanned.delete(key);
    }
  }

  private calcStore(
    entry: CalcColumn,
    data: CalcResult['data'],
    codes: Uint8Array | null,
    issue: FormulaIssueCode | null,
    runtime: boolean,
    chars = 0,
  ): void {
    const col = entry.col;
    const old = this.calcResults.get(col.id);
    if (old) this.calcDrop(col.id, old);
    this.calcFills.delete(col.id);
    const ahead = this.calcCache.get(col.id);
    if (ahead) {
      for (const cell of ahead.values()) this.calcUncount(cell);
      this.calcCache.delete(col.id);
    }
    this.calcResults.set(col.id, {
      signature: entry.signature,
      field: col.field,
      type: col.type,
      data,
      codes,
      marker: issue ? ISSUE_MARKERS[issue] : null,
      runtime: runtime ? issue : null,
      chars,
    });
    this.calcChars += chars;
    // A computed number column is its own key column and never holds integers beyond 2^53.
    if (col.type === 'number' && data) this.scanned.add(keyId(col));
  }

  /** The planned columns without a result. Columns that cannot be computed get their marker here. */
  private calcStale(): CalcColumn[] {
    const stale: CalcColumn[] = [];
    for (const entry of this.calc) {
      if (this.calcResults.has(entry.col.id)) continue;
      const refused = this.calcRefused.get(entry.col.id);
      if (entry.issue || !entry.ast) {
        this.calcStore(entry, null, null, entry.issue ? entry.issue.code : 'syntax', false);
      } else if (refused) this.calcRefuse(entry, refused);
      else stale.push(entry);
    }
    return stale;
  }

  /** The planned columns without a result whose turn it is: not the ones left for later. */
  private calcDue(): CalcColumn[] {
    const stale = this.calcStale();
    if (this.calcLater.size === 0) return stale;
    const due: CalcColumn[] = [];
    for (const entry of stale) {
      if (!this.calcLater.has(entry.col.id)) due.push(entry);
      // (One that reads a column that cannot be computed is settled now, as its turn would.)
      else this.calcBroken(entry);
    }
    return due;
  }

  /** A column the formula reads cannot be computed: neither can this one. */
  private calcBroken(entry: CalcColumn): boolean {
    if (!entry.deps.some((dep) => this.calcResults.get(dep.id)?.marker)) return false;
    this.calcStore(entry, null, null, 'depends-on-error', true);
    return true;
  }

  /** Issues found while computing, by column id. */
  calcRuntimeIssues(): Map<string, FormulaIssueCode> {
    const issues = new Map<string, FormulaIssueCode>();
    for (const [id, result] of this.calcResults) if (result.runtime) issues.set(id, result.runtime);
    return issues;
  }

  /**
   * A column that is not computed because of what it would cost over these rows: its cells
   * show the marker of `too-expensive`, `formulaIssues` lists it, and the console says why.
   */
  private calcRefuse(entry: CalcColumn, why: 'row' | 'work' | 'text'): void {
    this.calcStore(entry, null, null, 'too-expensive', true);
    // (One warning for all the columns of a verdict; see `calcJudge`.)
    if (this.calcRefused.get(entry.col.id) !== why) this.calcWarn([entry.col.id], why);
  }

  /** Say on the console which columns are not computed, and which bound they are over. */
  private calcWarn(ids: readonly string[], why: 'row' | 'work' | 'text'): void {
    const names = ids.slice(0, 5).map((id) => `"${id}"`);
    const more = ids.length > names.length ? ` and ${ids.length - names.length} more` : '';
    const head = `calculated column${ids.length > 1 ? 's' : ''} ${names.join(', ')}${more} not computed: `;
    warn(
      why === 'row'
        ? `${head}one row would take more than ${GRID_FORMULA_ROW_STEPS} steps of work, the text read for it is that long`
        : why === 'work'
          ? `${head}over these rows the calculated columns would take more than ${GRID_FORMULA_STEPS} steps of work`
          : `${head}over these rows the text of the calculated columns would take more than ${GRID_FORMULA_TEXT} bytes of memory (the characters of the results, and ${CELL_TEXT} bytes a cell)`,
    );
  }

  /** The text columns of the data that formulas read and whose sizes are not known yet. */
  private calcUnsized(): Col[] {
    const cols: Col[] = [];
    for (const entry of this.calc) {
      if (!entry.shape) continue;
      for (const dep of entry.deps) {
        if (dep.formula !== undefined || dep.type !== 'text') continue;
        if (!this.calcSizes.has(dep.field) && !cols.some((col) => col.field === dep.field)) {
          cols.push(dep);
        }
      }
    }
    return cols;
  }

  /**
   * Measure text columns that formulas read: the longest value and all values together. With
   * a `deadline` (a `performance.now()` time) the rows are read in stretches with a pause
   * between, and the answer is whether the source and the plan are still the ones measured.
   */
  private calcMeasure(cols: readonly Col[]): void;
  private calcMeasure(cols: readonly Col[], sliced: true): Promise<boolean>;
  private calcMeasure(cols: readonly Col[], sliced?: true): void | Promise<boolean> {
    const source = this.source as RowSource;
    const n = source.rowCount;
    const measure = (col: Col, size: CalcSize, from: number, to: number) => {
      let longest = size.longest;
      let total = size.total;
      for (let i = from; i < to; i++) {
        const value = source.value(i, col);
        const length =
          typeof value === 'string' ? value.length : value == null ? 0 : String(value).length;
        total += length;
        if (length > longest) longest = length;
        // Every text is asked until one is not plain. (Text stored narrow is answered without
        // being read: some 20 ns a row, measured.)
        if (size.plain && typeof value === 'string') size.plain = plainText(value);
      }
      size.longest = longest;
      size.total = total;
    };
    if (!sliced) {
      for (const col of cols) {
        const size: CalcSize = { longest: 0, total: 0, written: 0, plain: true };
        measure(col, size, 0, n);
        this.calcSizes.set(col.field, size);
      }
      return;
    }
    const epoch = this.epoch;
    const plan = this.calc;
    return (async () => {
      let until = performance.now() + CALC_SLICE_MS;
      let pauses = 0;
      for (const col of cols) {
        const size: CalcSize = { longest: 0, total: 0, written: 0, plain: true };
        for (let at = 0; at < n;) {
          const to = Math.min(n, at + 4096);
          measure(col, size, at, to);
          at = to;
          if (performance.now() >= until) {
            await (++pauses % 2 === 0 ? timerPause() : pause());
            if (this.epoch !== epoch || this.calc !== plan) return false;
            until = performance.now() + CALC_SLICE_MS;
          }
        }
        this.calcSizes.set(col.field, size);
      }
      return true;
    })();
  }

  /**
   * Measure what is not measured and hold the plan against the bounds (`calcJudge`): at once
   * for small data, in slices otherwise. False when the data or the plan changed meanwhile.
   */
  private async calcRenew(): Promise<boolean> {
    const source = this.source as RowSource;
    const plan = this.calc;
    for (;;) {
      const unsized = this.calcUnsized();
      if (unsized.length === 0) break;
      const writes = this.calcSizeWrites;
      if (source.rowCount < WORKER_ROW_THRESHOLD) this.calcMeasure(unsized);
      else if (!(await this.calcMeasure(unsized, true))) return false;
      if (this.source !== source || this.calc !== plan) return false;
      // Text was written while it was measured: once more.
      if (writes !== this.calcSizeWrites)
        for (const col of unsized) this.calcSizes.delete(col.field);
    }
    this.calcJudge();
    return true;
  }

  /**
   * Hold the plan against the grid's bounds for the rows of this source, before anything is
   * computed (internal/formula-cost.ts): the columns are counted in the order they are
   * computed; one that would take the work or the text over a bound is refused, and the
   * columns that read it are settled as `depends-on-error` when their turn comes. The sizes of
   * the text columns formulas read must be known (`calcMeasure`).
   */
  private calcJudge(): void {
    const source = this.source as RowSource;
    const { entries, costs, verdicts } = judgeFormulas(this.calc, source.rowCount, (field) =>
      this.calcSizes.get(field),
    );
    for (const why of ['row', 'work', 'text'] as const) {
      const ids = entries.filter((_, k) => verdicts[k] === why).map((entry) => entry.col.id);
      if (ids.length > 0) this.calcWarn(ids, why);
    }
    this.calcRefused.clear();
    this.calcRowSteps.clear();
    for (let k = 0; k < entries.length; k++) this.calcRowSteps.set(entries[k].col.id, costs[k].row);
    for (let k = 0; k < entries.length; k++) {
      const entry = entries[k];
      const verdict = verdicts[k];
      const result = this.calcResults.get(entry.col.id);
      const refused = result !== undefined && result.runtime === 'too-expensive';
      if (verdict === 'row' || verdict === 'work' || verdict === 'text') {
        // Refused when its turn comes (`calcStale`).
        this.calcRefused.set(entry.col.id, verdict);
        if (result && !refused) this.calcDrop(entry.col.id, result);
      } else if (refused || (verdict === 'reads' && result && result.marker === null)) {
        // Within the bounds again, or computed before a column it reads was refused: its turn
        // comes again (`calcStale`, `calcBroken`).
        this.calcDrop(entry.col.id, result as CalcResult);
      }
    }
    this.calcJudged = true;
  }

  /**
   * Get a column ready to be filled here: the key columns its formula reads are put into the
   * local core. Null when the column was settled at once (it reads integers beyond 2^53).
   */
  private calcPrepare(entry: CalcColumn): CalcFill | null {
    const known = this.calcFills.get(entry.col.id);
    if (known && known.entry === entry) return known;
    const source = this.source as RowSource;
    const deps: string[] = [];
    let big = false;
    for (const dep of entry.deps) {
      if (this.isBig(dep)) big = true;
      const id = keyId(dep);
      if (!this.localCols.has(id)) {
        this.local.setColumn(id, this.keyColumn(dep));
        this.localCols.add(id);
      }
      deps.push(id);
    }
    if (big) {
      this.calcStore(entry, null, null, 'big-integer', true);
      return null;
    }
    const fill: CalcFill = {
      entry,
      deps,
      data: entry.col.type === 'text' ? [] : new Float64Array(source.rowCount),
      codes: null,
      filled: 0,
      size: 1,
      chars: 0,
    };
    // One column at a time is under way; another one's half-filled rows are let go.
    this.calcFills.clear();
    this.calcFills.set(entry.col.id, fill);
    return fill;
  }

  /**
   * Fill a column a block of rows at a time until `deadline` (a `performance.now()` time). The
   * first block is one row; a block grows while it costs little, so the time is looked at often
   * enough whatever a row costs. Returns whether the column is complete (and stored).
   */
  private calcFill(fill: CalcFill, deadline: number, giveUpEarly = false): boolean {
    const entry = fill.entry;
    const n = (this.source as RowSource).rowCount;
    let now = performance.now();
    const started = now;
    const first = fill.filled;
    // (The codes are the columns' own arrays: nothing writes into them while this runs.)
    const codes = this.calcDepCodes(entry);
    while (fill.filled < n) {
      if (now >= deadline) return false;
      // Not worth the wait: at the pace measured so far the rest takes several times what is
      // left. (Measured over a millisecond at least: one row says little on a coarse clock.)
      if (
        giveUpEarly &&
        now - started >= 1 &&
        ((now - started) / (fill.filled - first)) * (n - fill.filled) > 4 * (deadline - now)
      ) {
        return false;
      }
      const from = fill.filled;
      const to = Math.min(n, from + fill.size);
      const part = this.local.calc({
        ast: entry.ast as CoreCalcNode,
        deps: fill.deps,
        type: entry.col.type,
        rowCount: n,
        from,
        to,
        errs: codes ? codes.map((rows) => (rows ? rows.subarray(from, to) : null)) : undefined,
      });
      if (Array.isArray(fill.data)) {
        const rows = part.data as Array<string | null>;
        for (let j = 0; j < rows.length; j++) fill.data.push(rows[j]);
        fill.chars += part.size ?? 0;
        // (The estimate keeps a set below the bound; this holds if it was ever too low.)
        if (this.calcChars + fill.chars > GRID_FORMULA_TEXT) {
          this.calcRefuse(entry, 'text');
          return true;
        }
      } else {
        fill.data.set(part.data as Float64Array, from);
      }
      if (part.codes) {
        if (!fill.codes) fill.codes = new Uint8Array(n);
        fill.codes.set(part.codes, from);
      }
      fill.filled = to;
      const before = now;
      now = performance.now();
      if (now - before < CALC_BLOCK_MS / 2) fill.size = Math.min(fill.size * 2, 1 << 16);
      else if (now - before > CALC_BLOCK_MS) fill.size = Math.max(fill.size >> 1, 1);
    }
    this.calcStore(entry, fill.data, fill.codes, null, false, fill.chars);
    return true;
  }

  /**
   * Compute what is missing here, at once, for as long as it takes no more than `budget`
   * milliseconds: small data with ordinary formulas is complete before anything reads it.
   * Returns whether nothing is left.
   */
  private calcLocal(budget: number): boolean {
    const deadline = performance.now() + budget;
    for (const entry of this.calcDue()) {
      if (this.calcBroken(entry)) continue;
      const fill = this.calcPrepare(entry);
      if (fill && !this.calcFill(fill, deadline, true)) return false;
    }
    return true;
  }

  /**
   * Compute what is missing on the main thread without blocking it: a few milliseconds of rows,
   * a pause, and so on (small data whose formulas are expensive; any data without a Worker).
   * Returns early when the data or the plan changed meanwhile.
   */
  private async calcSliced(plan: CalcColumn[], epoch: number): Promise<void> {
    const current = () => this.epoch === epoch && this.calc === plan;
    // One stretch of work spans columns: many cheap columns do not add up to a long task.
    let until = performance.now() + CALC_SLICE_MS;
    let pauses = 0;
    for (;;) {
      // Text a formula reads was written meanwhile: the bounds first.
      if (!this.calcJudged) {
        if (!(await this.calcRenew()) || !current()) return;
        until = performance.now() + CALC_SLICE_MS;
      }
      const entry = this.calcDue()[0];
      if (!entry) return;
      if (this.calcBroken(entry)) continue;
      // Large data: the columns the formula reads are reduced to keys in slices first.
      const unread = entry.deps.filter((dep) => !this.keys.has(keyId(dep)));
      if (unread.length > 0 && (this.source as RowSource).rowCount >= WORKER_ROW_THRESHOLD) {
        await this.scan(unread);
        if (!current()) return;
        until = performance.now() + CALC_SLICE_MS;
      }
      const seen = this.calcEdits;
      const fill = this.calcPrepare(entry);
      while (fill && !this.calcFill(fill, until)) {
        // Every other pause goes through the timer queue, so the page's timers are not starved.
        await (++pauses % 2 === 0 ? timerPause() : pause());
        if (!current()) return;
        until = performance.now() + CALC_SLICE_MS;
        if (seen !== this.calcEdits) {
          // Cells were written meanwhile: the rows filled so far may have read the old values.
          // The column starts over, after the bounds if the write calls for them.
          this.calcFills.delete(entry.col.id);
          break;
        }
      }
    }
  }

  /**
   * Compute what is missing in the Worker, one column after the other (a column may read the
   * one before it). The columns a formula reads are handed over like any key column, in slices.
   * Returns early when the data or the plan changed meanwhile, or the Worker failed; what is
   * left is then computed here, in slices.
   */
  private async calcRemote(worker: Worker, plan: CalcColumn[]): Promise<void> {
    const epoch = this.epoch;
    const current = () => this.epoch === epoch && this.worker === worker && this.calc === plan;
    for (;;) {
      // Text a formula reads was written meanwhile: the bounds first.
      if (!this.calcJudged && (!(await this.calcRenew()) || !current())) return;
      const entry = this.calcDue()[0];
      if (!entry) return;
      if (this.calcBroken(entry)) continue;
      const source = this.source as RowSource;
      const edits = this.calcEdits;
      const unread = entry.deps.filter(
        (dep) =>
          dep.type === 'number' &&
          !this.scanned.has(keyId(dep)) &&
          !this.keys.has(keyId(dep)) &&
          !ArrayBuffer.isView(source.column?.(dep.field)),
      );
      if (unread.length > 0) {
        await this.scan(unread);
        if (!current()) return;
      }
      if (entry.deps.some((dep) => this.isBig(dep))) {
        this.calcStore(entry, null, null, 'big-integer', true);
        continue;
      }
      const deps: string[] = [];
      for (const dep of entry.deps) {
        const id = keyId(dep);
        const complete = await this.handOver(worker, id, dep);
        if (!current() || !complete) return;
        deps.push(id);
      }
      // A stretch of rows at a time, sized by what it turns out to take: between two of them
      // the Worker answers what else was asked of it (a sort, a filter), and new data or a new
      // plan ends the work here.
      const n = source.rowCount;
      const text = entry.col.type === 'text';
      // Text stays in the buffers it arrives in, a stretch of rows each: as a string a cell,
      // tens of millions of cells are more than the engine collects without pausing the page.
      const data = text ? new PackedText(n) : new Float64Array(n);
      let codes: Uint8Array | null = null;
      // The rows in error of the calculated columns this one reads go with every stretch, as
      // they are then (a stretch is copied on its way). A write meanwhile computes the column
      // once more, below.
      const read = this.calcDepCodes(entry);
      let chars = 0;
      let size = CALC_CHUNK_ROWS;
      let outcome: 'done' | 'again' | 'capped' = 'done';
      for (let at = 0; at < n;) {
        const to = Math.min(n, at + size);
        const asked = performance.now();
        const part = await new Promise<CoreCalcResult | 'capped' | null>((resolve) => {
          const id = ++this.calcSeq;
          this.calcWaiting.set(id, resolve);
          worker.postMessage({
            t: 'calc',
            id,
            pack: true,
            spec: {
              ast: entry.ast as CoreCalcNode,
              deps,
              type: entry.col.type,
              rowCount: n,
              from: at,
              to,
              cap: GRID_FORMULA_TEXT - this.calcChars - chars,
              errs: read ? read.map((rows) => (rows ? rows.slice(at, to) : null)) : undefined,
            } satisfies CoreCalc,
          });
        });
        if (!current() || !part) return;
        // Cells were written while the Worker computed from what it had: once more, from the
        // rows as they are now (the Worker's copies were brought up to date with each write).
        if (edits !== this.calcEdits || !this.calcJudged) {
          outcome = 'again';
          break;
        }
        if (part === 'capped') {
          outcome = 'capped';
          break;
        }
        if (data instanceof PackedText) {
          data.add(at, part.data as unknown as CorePackedText);
          chars += part.size ?? 0;
        } else data.set(part.data as Float64Array, at);
        if (part.codes) {
          if (!codes) codes = new Uint8Array(n);
          codes.set(part.codes, at);
        }
        at = to;
        const took = performance.now() - asked;
        const bytes = part.size ?? 0;
        if (took > CALC_CHUNK_MS || bytes > CALC_CHUNK_TEXT_BYTES) size = Math.max(size >> 1, 16);
        else if (took < CALC_CHUNK_MS / 2 && bytes * 2 <= CALC_CHUNK_TEXT_BYTES) {
          size = Math.min(size * 2, text ? CALC_CHUNK_TEXT_ROWS : CALC_CHUNK_MAX_ROWS);
        }
      }
      if (outcome === 'again') continue;
      // (The estimate keeps a set below the bound; this holds if it was ever too low.)
      if (outcome === 'capped') this.calcRefuse(entry, 'text');
      else this.calcStore(entry, data, codes, null, false, chars);
    }
  }

  /**
   * Start computing what is missing in the background, or join the computation under way:
   * in the Worker when the data is large, here in slices otherwise and for whatever the Worker
   * did not deliver. `onCalcChange` is called when it ends.
   */
  private calcStart(): Promise<void> {
    const plan = this.calc;
    const epoch = this.epoch;
    const source = this.source as RowSource;
    const running = this.calcRunning;
    if (running && running.epoch === epoch && running.plan === plan) return running.done;
    const started = { epoch, plan, done: Promise.resolve() };
    let asks = this.calcAsks;
    const finish = () => {
      if (this.calcRunning !== started) return;
      this.calcRunning = null;
      // A column that was read just as this ended is computed next, before the grid is told.
      if (
        asks !== this.calcAsks &&
        this.source === source &&
        this.calc === plan &&
        this.calcDue().length > 0
      ) {
        void this.calcStart();
        return;
      }
      this.onCalcChange?.();
    };
    const work = async () => {
      // What `run()` is about to answer is painted first, and timers that are due run.
      await timerPause();
      if (this.source !== source || this.calc !== plan) return;
      // Large data: the text columns the formulas read are measured in slices; then the plan
      // is held against the bounds, before anything is computed.
      if (!this.calcJudged && !(await this.calcRenew())) return;
      if (this.source !== source || this.calc !== plan) return;
      const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
      asks = this.calcAsks;
      if (worker) await this.calcRemote(worker, plan);
      if (this.source !== source || this.calc !== plan) return;
      // A Worker that failed started a new epoch: this computation goes on under it, here.
      if (worker && this.workerBroken && this.worker !== worker) started.epoch = this.epoch;
      if (started.epoch === this.epoch) await this.calcSliced(plan, started.epoch);
    };
    this.calcRunning = started;
    started.done = work().then(finish, (error) => {
      finish();
      setTimeout(() => {
        throw error;
      });
    });
    return started.done;
  }

  /** Whether a query reads a calculated column: its sort, filters, groups, aggregates or pivot. */
  private readsCalc(query: PipelineQuery): boolean {
    return this.calcOf(query).length > 0;
  }

  /** The calculated columns a query reads. */
  private calcOf(query: PipelineQuery): Col[] {
    const cols: Col[] = [];
    const add = (col: Col | null) => {
      if (col !== null && col.formula !== undefined) cols.push(col);
    };
    const advanced = (node: AdvancedNode): void => {
      if ('items' in node) node.items.forEach(advanced);
      else add(node.col);
    };
    for (const item of query.sort) add(item.col);
    for (const spec of query.filters) add(spec.col);
    if (query.quickFilter) query.quickFilterCols.forEach(add);
    if (query.advanced) advanced(query.advanced);
    if (query.pivot) {
      query.pivot.rows.forEach(add);
      query.pivot.columns.forEach(add);
      for (const spec of query.pivot.values) add(spec.col);
    }
    if (query.tree) for (const spec of query.tree.aggregates ?? []) add(spec.col);
    if (query.group) {
      for (const level of query.group.levels) add(level.col);
      for (const spec of query.group.aggregates) add(spec.col);
    }
    return cols;
  }

  /**
   * The codes of the rows of the calculated columns a formula reads, by reference index: what
   * the core needs to know which of the rows it reads are in error (`CoreCalc.errs`). Null for
   * a column of the data and for a calculated column no row of which is in error.
   */
  private calcDepCodes(entry: CalcColumn): Array<Uint8Array | null> | null {
    let any = false;
    const codes = entry.deps.map((dep) => {
      const found =
        dep.formula === undefined ? null : (this.calcResults.get(dep.id)?.codes ?? null);
      if (found) any = true;
      return found;
    });
    return any ? codes : null;
  }

  /**
   * The code of the error in a row of a calculated column as the row reads now: 0 when it
   * holds a value, 1 to 4 when the row is in error (`ROW_MARKERS`), and -1 when there is no
   * value for another reason (the column as a whole cannot be computed, or the row was not
   * computed). An error is told by this, never by what the cell shows: text can look like a
   * marker.
   */
  calcCode(col: Col, index: number): number {
    const result = this.calcResults.get(col.id);
    if (result) {
      if (result.marker !== null || result.data === null) return -1;
      return result.codes ? result.codes[index] : 0;
    }
    const fill = this.calcFills.get(col.id);
    if (fill && fill.entry === this.calcById.get(col.id) && index < fill.filled) {
      return fill.codes ? fill.codes[index] : 0;
    }
    const cell = this.calcCache.get(col.id)?.get(index);
    return cell ? cell.c : -1;
  }

  /**
   * The value of a cell of a calculated column whose result is not there yet, computed for this
   * row alone and kept until the column is complete: the rows on display do not wait for the
   * whole column. While painting (`calcBudget`) a cell that would take the paint over its time
   * reads as blank (`undefined`) and is counted.
   */
  calcCell(col: Col, index: number): unknown {
    const entry = this.calcById.get(col.id);
    const source = this.source;
    if (!entry || !source || index < 0 || index >= source.rowCount) return undefined;
    const result = this.calcResults.get(col.id);
    // A column that was left for when it is read: that is now. This cell is computed here, the
    // column in the background, like any other from now on.
    if (!result && this.calcLater.has(col.id)) this.calcAsk([col], true);
    let key: number | string | null;
    let code = 0;
    const fill = this.calcFills.get(col.id);
    if (result) {
      if (result.marker !== null || result.data === null) return result.marker;
      key = result.data instanceof PackedText ? result.data.get(index) : result.data[index];
      code = result.codes ? result.codes[index] : 0;
    } else if (fill && fill.entry === entry && index < fill.filled) {
      key = fill.data[index];
      code = fill.codes ? fill.codes[index] : 0;
    } else {
      if (entry.issue || !entry.ast)
        return ISSUE_MARKERS[entry.issue ? entry.issue.code : 'syntax'];
      if (this.calcRefused.has(col.id)) return ISSUE_MARKERS['too-expensive'];
      let cells = this.calcCache.get(col.id);
      let cell = cells ? cells.get(index) : undefined;
      if (cell) {
        cell.s = this.calcStamp;
      } else {
        // While painting: nothing once the paint has used its time.
        if (this.calcDeadline !== 0 && performance.now() >= this.calcDeadline) {
          this.calcSkips++;
          return undefined;
        }
        // What the formula reads, for this row: one-row key columns, as a write into a row
        // makes them (see `calcFollow`).
        const skips = this.calcSkips;
        // All of them are read before any is handed to the core: reading a calculated column
        // may compute its cell the same way, with the same one-row columns.
        const values: Array<number | string | null> = [];
        const errs: Array<Uint8Array | null> = [];
        for (const dep of entry.deps) {
          if (this.calcResults.get(dep.id)?.marker) return ISSUE_MARKERS['depends-on-error'];
          if (dep.type === 'number' && this.bigFields.has(dep.field)) {
            return ISSUE_MARKERS['big-integer'];
          }
          const value = source.value(index, dep);
          // A column this one reads was left out of this paint: so is this cell. An integer
          // beyond 2^53 is for the whole column to decide.
          if (this.calcSkips !== skips) return undefined;
          if (dep.type === 'number' && toBigInt(value) !== null) return undefined;
          values.push(keyValue(dep.type, value));
          // A calculated column: whether this row of it is in error, which its value does not
          // say. Without a value for another reason the column itself cannot be computed.
          const code = dep.formula === undefined ? 0 : this.calcCode(dep, index);
          if (code < 0) return ISSUE_MARKERS['depends-on-error'];
          errs.push(code === 0 ? null : Uint8Array.of(code));
        }
        // Before the plan was held against the bounds (text is being measured, or was just
        // written), a row is computed only if this row, as it is, is within the bound for one.
        if (!this.calcJudged && entry.shape) {
          const sizeOf = (ref: string) => {
            const value = values[entry.deps.findIndex((dep) => dep.id === ref)];
            const length = typeof value === 'string' ? value.length : SCALAR_LENGTH;
            return { longest: length, total: length };
          };
          if (formulaWork(entry.shape, 1, sizeOf).steps > GRID_FORMULA_ROW_STEPS) {
            return ISSUE_MARKERS['too-expensive'];
          }
        }
        const deps: string[] = [];
        for (let k = 0; k < entry.deps.length; k++) {
          const dep = entry.deps[k];
          const id = `calc|row|${k}`;
          if (dep.type === 'text') {
            this.local.setColumn(id, { kind: 's', type: 'text', data: [values[k]] });
          } else {
            const data = new Float64Array(1);
            data[0] = values[k] as number;
            this.local.setColumn(id, { kind: 'n', type: dep.type, data });
          }
          deps.push(id);
        }
        const part = this.local.calc({
          ast: entry.ast,
          deps,
          type: entry.col.type,
          rowCount: 1,
          errs,
        });
        for (const id of deps) this.local.drop(id);
        cell = { v: part.data[0], c: part.codes ? part.codes[0] : 0, s: this.calcStamp };
        if (!cells) {
          cells = new Map();
          this.calcCache.set(col.id, cells);
        }
        cells.set(index, cell);
        this.calcCacheCells++;
        if (typeof cell.v === 'string') this.calcCacheChars += cell.v.length;
        if (this.calcCacheCells > CALC_CACHE_CELLS || this.calcCacheChars > CALC_CACHE_CHARS) {
          this.calcEvict();
        }
      }
      key = cell.v;
      code = cell.c;
    }
    if (code !== 0) return ROW_MARKERS[code];
    if (entry.col.type === 'text') return key;
    if (key !== key) return null;
    return entry.col.type === 'boolean' ? key === 1 : key;
  }

  /** Let go of the cells computed ahead that the current paint (or read) did not use. */
  private calcEvict(): void {
    for (const [id, cells] of this.calcCache) {
      for (const [index, cell] of cells) {
        if (cell.s === this.calcStamp) continue;
        cells.delete(index);
        this.calcUncount(cell);
      }
      if (cells.size === 0) this.calcCache.delete(id);
    }
    // Outside of a paint nothing tells one read from the next: start a new round, so the cells
    // kept now are let go when the room is needed again.
    if (this.calcDeadline === 0) this.calcStamp++;
  }

  /**
   * Cell editing: cells of `col` changed. Every calculated column that reads it is computed
   * again for those rows (through a few-row copy of its inputs), and then treated as a changed
   * column itself, which brings its keys up to date and reaches the columns that read it.
   */
  private calcFollow(col: Col, indices: readonly number[]): boolean {
    const source = this.source as RowSource;
    let affects = false;
    for (const entry of this.calc) {
      if (!entry.ast || !entry.deps.some((dep) => dep.id === col.id)) continue;
      const result = this.calcResults.get(entry.col.id);
      // Not computed yet: the next run computes it from the new values.
      if (!result) continue;
      const big = entry.deps.some((dep) => dep.type === 'number' && this.bigFields.has(dep.field));
      // Following row by row is work done here and now: only as much as takes no time to
      // speak of, by the steps a row of the column takes at most.
      const steps = (this.calcRowSteps.get(entry.col.id) ?? Infinity) * indices.length;
      const left = this.calcFollowLeft ?? 0;
      const affordable = result.data !== null && steps <= left;
      if (affordable) this.calcFollowLeft = left - steps;
      if (big || !result.data || !affordable || indices.length > PATCH_LIMIT) {
        // An integer beyond 2^53 was typed into a column the formula reads, or too many rows
        // changed to follow one by one, or following them would take too long: this column and
        // the ones that read it are settled by the next run.
        if (big && result.runtime === 'big-integer') continue;
        const dropped = new Set<string>([entry.col.id]);
        for (const later of this.calc) {
          if (later !== entry && !later.deps.some((dep) => dropped.has(dep.id))) continue;
          dropped.add(later.col.id);
          const old = this.calcResults.get(later.col.id);
          if (old) this.calcDrop(later.col.id, old);
        }
        if (big) {
          // Known at once, so that one report names every column that stopped.
          this.calcStore(entry, null, null, 'big-integer', true);
          for (const later of this.calc) {
            if (later !== entry && dropped.has(later.col.id)) this.calcBroken(later);
          }
        }
        affects = true;
        continue;
      }
      const n = indices.length;
      const deps: string[] = [];
      const errs: Array<Uint8Array | null> = [];
      entry.deps.forEach((dep, k) => {
        const id = `calc|rows|${k}`;
        if (dep.type === 'text') {
          const data: Array<string | null> = [];
          for (let j = 0; j < n; j++) data.push(toStringKey(source.value(indices[j], dep)));
          this.local.setColumn(id, { kind: 's', type: 'text', data });
        } else {
          const data = new Float64Array(n);
          for (let j = 0; j < n; j++) {
            data[j] = keyValue(dep.type, source.value(indices[j], dep)) as number;
          }
          this.local.setColumn(id, { kind: 'n', type: dep.type, data });
        }
        // The rows of a calculated column that are in error, as they are now (the column comes
        // first in the plan, so it was brought up to date before this one): what was read
        // above does not say.
        let codes: Uint8Array | null = null;
        if (dep.formula !== undefined) {
          for (let j = 0; j < n; j++) {
            const code = this.calcCode(dep, indices[j]);
            if (code === 0) continue;
            if (!codes) codes = new Uint8Array(n);
            codes[j] = code < 0 ? 4 : code;
          }
        }
        errs.push(codes);
        deps.push(id);
      });
      const part = this.local.calc({
        ast: entry.ast,
        deps,
        type: entry.col.type,
        rowCount: n,
        errs,
      });
      for (const id of deps) this.local.drop(id);
      if (part.codes && !result.codes) result.codes = new Uint8Array(source.rowCount);
      const data = result.data as unknown[] | PackedText;
      for (let j = 0; j < n; j++) {
        if (data instanceof PackedText) data.set(indices[j], part.data[j] as string | null);
        else data[indices[j]] = part.data[j];
        if (result.codes) result.codes[indices[j]] = part.codes ? part.codes[j] : 0;
      }
      if (this.cellsChanged(entry.col, indices)) affects = true;
    }
    return affects;
  }

  // ---------------------------------------------------------------- end calculated columns slice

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
    this.dropCharts();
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
      // Aggregates slice: the path of a tree row, reduced to its segments.
      const delimiter = pathDelimiters.get(col);
      if (delimiter !== undefined) {
        return {
          key: { kind: 's', type: 'text', data },
          pending: n > 0,
          fill: (from, to) => {
            for (let i = from; i < to; i++) data[i] = toPathKey(source.value(i, col), delimiter);
          },
        };
      }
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
    const done = this.keys.get(id) ?? this.provided.get(id);
    if (done) return { key: done, pending: false, fill: () => {} };
    // Advanced filter slice: its exact conditions have masks of their own.
    if (id === maskKeyId(col) || this.masks.has(id)) return this.maskJob(id, col);
    // The exact values of a big-integer column: for sums, and for the core to rank.
    if (id === bigKeyId(col)) return this.bigJob(col);
    return this.keyJob(col);
  }

  private columnFor(id: string, col: Col): KeyColumn {
    // Advanced filter slice: a column given as it is, and the masks of its exact conditions.
    const given = this.provided.get(id);
    if (given) return given;
    if (id === bigKeyId(col)) return this.bigKeyColumn(col);
    if (id !== maskKeyId(col) && !this.masks.has(id)) return this.keyColumn(col);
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

  // ---------------------------------------------------------------- advanced filter slice

  /**
   * Translate the advanced filter. Every condition goes the way a column filter goes: through
   * `coreFilter`, or, when it must compare integers beyond 2^53 exactly, through a mask column of
   * its own (keyed by column and operands, so equal conditions share one). Null when a condition
   * cannot be evaluated: no row passes then.
   */
  private buildAdvanced(
    node: AdvancedNode,
    needed: Map<string, Col>,
    used: Set<string>,
  ): CoreAdvNode | null {
    if ('items' in node) {
      const kids: CoreAdvNode[] = [];
      for (const item of node.items) {
        const kid = this.buildAdvanced(item, needed, used);
        if (!kid) return null;
        kids.push(kid);
      }
      return { op: node.op, kids };
    }
    const { col, filter: input } = node;
    if (!col) return null;
    if (
      input.kind === 'number' &&
      col.type === 'number' &&
      input.op !== 'blank' &&
      input.op !== 'notBlank' &&
      (isBigOperand(input.value) || isBigOperand(input.valueTo) || this.isBig(col))
    ) {
      const id = `${ADV_MASK}${col.id}|${input.op}|${String(input.value)}|${String(input.valueTo)}`;
      if (!this.masks.has(id))
        this.masks.set(id, { filter: input, signature: id, field: col.field });
      used.add(id);
      needed.set(id, col);
      return { f: { col: id, kind: 'number', op: 'equals', a: 1 } };
    }
    const filter = coreFilter(col, input, col.type !== 'text');
    if (!filter) return null;
    needed.set(filter.col, col);
    return { f: filter };
  }

  /** Forget the masks of advanced filter conditions that are no longer part of the filter. */
  private sweepAdvanced(used: Set<string>): void {
    for (const id of this.masks.keys()) {
      if (!id.startsWith(ADV_MASK) || used.has(id)) continue;
      this.masks.delete(id);
      this.dropKey(id);
    }
  }

  /**
   * `grid.rowFilter`: the id list is stored like a key column (handed to the Worker once, text in
   * slices), and the core marks the listed rows from it and from the row id column.
   */
  private buildRowFilter(spec: RowFilterSpec, needed: Map<string, Col>): CoreRequest['rows'] {
    const source = this.source as RowSource;
    const id = `${ROW_FILTER}${spec.version}`;
    if (!this.provided.has(id)) {
      for (const old of this.provided.keys()) {
        if (!old.startsWith(ROW_FILTER)) continue;
        this.provided.delete(old);
        this.dropKey(old);
      }
      this.provided.set(id, spec.key);
    }
    needed.set(id, keyOnlyCol('', 'text'));
    const idField = source.idField ?? '';
    if (!idField) return { ids: id, key: null, exclude: spec.exclude };
    const stored = source.column?.(idField);
    const typed =
      ArrayBuffer.isView(stored) && !isBigArray(stored) && !(stored instanceof DataView);
    const idCol = keyOnlyCol(idField, typed ? 'number' : 'text');
    needed.set(keyId(idCol), idCol);
    return { ids: id, key: keyId(idCol), exclude: spec.exclude };
  }

  /** The number columns the advanced filter compares, for the sliced first look at them. */
  private advancedNumberCols(node: AdvancedNode, add: (col: Col) => void): void {
    if ('items' in node) {
      for (const item of node.items) this.advancedNumberCols(item, add);
    } else if (node.col && node.filter.kind === 'number') {
      add(node.col);
    }
  }

  // ---------------------------------------------------------------- end advanced filter slice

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
        // Quick slice
        limit: level.limit ?? 0,
        limitLevel: level.limitLevel === true,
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
  private buildTree(
    tree: NonNullable<PipelineQuery['tree']>,
    needed: Map<string, Col>,
  ): CoreRequest['tree'] {
    const parentField = tree.pathField ?? tree.parentField;
    // Aggregates slice: roll-ups over the subtree of every row with children.
    const aggs = tree.aggregates?.length
      ? this.buildGroup({ levels: [], aggregates: tree.aggregates, items: [] }, needed).aggs.map(
          (agg) => ({ ...agg, blank: true }),
        )
      : undefined;
    const source = this.source as RowSource;
    const idField = source.idField ?? '';
    const typed = (field: string) => {
      const stored = source.column?.(field);
      return ArrayBuffer.isView(stored) && !isBigArray(stored) && !(stored instanceof DataView);
    };
    // Typed arrays are compared as numbers without copying; anything else by its text.
    const type =
      !tree.pathField && typed(parentField) && (!idField || typed(idField)) ? 'number' : 'text';
    const column = (field: string, id = `ae-grid:tree:${field}`): Col => ({
      id,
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
      conditional: [],
      tooltip: false,
    });
    if (tree.pathField) {
      // Aggregates slice: the key of a row is its path; the delimiter is part of the key
      // column's identity, so another delimiter reads the paths again.
      const delimiter = tree.pathDelimiter ?? '/';
      const path = column(
        parentField,
        `ae-grid:tree-path:${JSON.stringify(delimiter)}:${parentField}`,
      );
      pathDelimiters.set(path, delimiter);
      needed.set(keyId(path), path);
      return { parent: keyId(path), id: null, path: true, aggs };
    }
    const parent = column(parentField);
    needed.set(keyId(parent), parent);
    if (!idField) return { parent: keyId(parent), id: null, aggs };
    const id = column(idField);
    needed.set(keyId(id), id);
    return { parent: keyId(parent), id: keyId(id), aggs };
  }

  // ---------------------------------------------------------------- pivot slice

  /** Translate the pivot part of a query and list the key columns it needs. */
  private buildPivot(pivot: PivotQuery, needed: Map<string, Col>): CorePivotRequest {
    const level = (col: Col) => {
      const id = this.isBig(col) ? exactKeyId(col) : keyId(col);
      needed.set(id, col);
      const item: CorePivotRequest['rows'][number] = {
        col: id,
        dir: 1,
        nullsFirst: false,
        collation: col.collation,
        order: 'key',
        agg: -1,
      };
      return item;
    };
    const rows = pivot.rows.map(level);
    const cols = pivot.columns.map(level);
    // The row keys in descending order when the row-label column is sorted that way.
    const byRows = pivot.sort.find((item) => item.by === 'rows');
    if (byRows) {
      for (const row of rows) {
        row.dir = byRows.direction === 'desc' ? -1 : 1;
        row.nullsFirst = byRows.nulls === 'first';
      }
    }
    const values = this.buildGroup(
      { levels: [], aggregates: pivot.values, items: [] },
      needed,
    ).aggs.map((agg) => ({ ...agg, blank: true }));
    const sort = pivot.sort.map((item) => ({
      by: item.by,
      dir: item.direction === 'desc' ? (-1 as const) : (1 as const),
      nullsFirst: item.nulls === 'first',
      value: item.value,
      // A key as the key column of its pivot column holds it.
      keys: item.keys?.map((key, p) => {
        const col = pivot.columns[p];
        if (!col) return undefined;
        if (key === null) return null;
        if (col.type === 'text') return typeof key === 'string' ? key : String(key);
        // Such a column is held with its exact values (integers beyond 2^53), which the core
        // ranks itself: the key goes there as it is named (digits, or a number) and the core
        // compares it exactly.
        if (col.type === 'number' && this.isBig(col)) {
          return typeof key === 'boolean' ? undefined : key;
        }
        if (typeof key === 'boolean') return key ? 1 : 0;
        const number = Number(key);
        return number === number ? number : undefined;
      }),
    }));
    return {
      rows,
      cols,
      values,
      sort,
      total: pivot.grandTotal || rows.length === 0,
      rowTotals: pivot.rowTotals,
      maxCombos: Math.max(1, Math.floor(pivot.maxColumns / Math.max(1, values.length))),
    };
  }

  // ---------------------------------------------------------------- end pivot slice

  private wrap(
    result: { index?: Uint32Array | null; groups?: CoreGroups; pivot?: CorePivot },
    rowCount: number,
    group: GroupQuery | undefined,
    pivot?: PivotQuery,
    sqlEmpty?: boolean,
  ): RowView {
    const index = result.index ?? null;
    const view = new IndexView(index, rowCount);
    // Pivot slice
    if (result.pivot && pivot && this.source) {
      view.pivot = { ...result.pivot, query: pivot, source: this.source, sqlEmpty: !!sqlEmpty };
    }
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

  private build(
    query: PipelineQuery,
    /** Charts slice: a request beside the view's keeps the masks the view's request uses. */
    beside = false,
  ): {
    request: CoreRequest;
    needed: Map<string, Col>;
    /** A filter cannot be evaluated, so no row passes. */
    none: boolean;
  } {
    const source = this.source as RowSource;
    const needed = new Map<string, Col>();
    const filters: CoreFilter[] = [];
    let none = false;
    // Quick slice: a combined filter is its two parts, each decided like a filter of its own on
    // the same column; a row has to pass both, as it has to pass every entry of the list.
    const parts: FilterSpec[] = [];
    for (const spec of query.filters) {
      const input = spec.filter;
      if (input.kind === 'combined') {
        parts.push(
          { col: spec.col, filter: input.condition },
          { col: spec.col, filter: input.set },
        );
      } else parts.push(spec);
    }
    for (const spec of parts) {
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
      } else if (input.kind === 'number' && (input.op === 'top' || input.op === 'bottom')) {
        // The N largest or smallest values: decided in the core over the rows the other filters
        // leave, on the keys the column is sorted by (exact ranks for integers beyond 2^53).
        filter =
          col.type === 'number'
            ? {
                col: this.isBig(col) ? exactKeyId(col) : keyId(col),
                kind: 'rank',
                op: input.op,
                a: Number(input.value),
              }
            : null;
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
    // Pivot slice: pivoting takes precedence over tree data and grouping.
    if (query.pivot) request.pivot = this.buildPivot(query.pivot, needed);
    // Grouping slice
    else if (query.tree) request.tree = this.buildTree(query.tree, needed);
    else if (query.group) request.group = this.buildGroup(query.group, needed);
    // Advanced filter slice
    const usedMasks = new Set<string>();
    if (query.advanced) {
      const adv = this.buildAdvanced(query.advanced, needed, usedMasks);
      if (adv) request.adv = adv;
      else none = true;
    }
    if (!beside) this.sweepAdvanced(usedMasks);
    if (query.rowFilter) request.rows = this.buildRowFilter(query.rowFilter, needed);
    return { request, needed, none };
  }

  private runLocal(
    request: CoreRequest,
    needed: Map<string, Col>,
    group: GroupQuery | undefined,
    pivot?: PivotQuery,
  ): RowView {
    for (const [id, col] of needed) {
      if (this.localCols.has(id)) continue;
      this.local.setColumn(id, this.columnFor(id, col));
      this.localCols.add(id);
    }
    return this.wrap(this.local.run(request), request.rowCount, group, pivot, request.sqlEmpty);
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerBroken || typeof Worker !== 'function') return null;
    try {
      const worker = new Worker(workerUrl(this.parts));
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
    pivot?: CorePivot;
    error?: string;
    d?: number;
    res?: DistinctValues;
    // Charts slice
    h?: number;
    chart?: CoreChart;
    // Calculated columns slice
    c?: number;
    data?: CoreCalcResult['data'] | CorePackedText;
    codes?: Uint8Array | null;
    size?: number;
  }) {
    if (message.c !== undefined) {
      // Calculated columns slice: a column's result, text in parts.
      const resolve = this.calcWaiting.get(message.c);
      if (!resolve) return;
      this.calcWaiting.delete(message.c);
      if (message.error !== undefined && message.error.includes(CALC_TEXT_CAP)) {
        // The column's text is more than a page should hold: refused, not a failure.
        resolve('capped');
        return;
      }
      resolve(
        message.error !== undefined || !message.data
          ? null
          : {
              // (Text asked for in buffers: `calcRemote` knows what it asked for.)
              data: message.data as CoreCalcResult['data'],
              codes: message.codes ?? null,
              size: message.size,
            },
      );
      return;
    }
    if (message.h !== undefined) {
      // Charts slice: the values of a chart; computed here when the Worker could not.
      const waiting = this.chartWaiting.get(message.h);
      if (!waiting) return;
      this.chartWaiting.delete(message.h);
      waiting.resolve(message.chart ?? waiting.local());
      return;
    }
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
    settle?.(
      this.wrap(
        message,
        flight.request.rowCount,
        flight.group,
        flight.pivot,
        flight.request.sqlEmpty,
      ),
    );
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
    if (flight && settle) {
      settle(this.runLocal(flight.request, flight.needed, flight.group, flight.pivot));
    }
    // Calculated columns slice: what waited for the Worker is computed here by `run()`.
    const calcWaiting = [...this.calcWaiting.values()];
    this.calcWaiting.clear();
    for (const resolve of calcWaiting) resolve(null);
    const waiting = [...this.distinctWaiting.values()];
    this.distinctWaiting.clear();
    for (const entry of waiting) {
      entry.resolve(this.distinctLocal(entry.col, entry.limit, entry.options));
    }
    // Charts slice
    const charts = [...this.chartWaiting.values()];
    this.chartWaiting.clear();
    for (const entry of charts) entry.resolve(entry.local());
  }

  // ---- charts slice: one value per category and series

  /** The data these requests were made for is gone. */
  private dropCharts(): void {
    const waiting = [...this.chartWaiting.values()];
    this.chartWaiting.clear();
    for (const entry of waiting) entry.resolve(null);
  }

  /**
   * The rows of a stretch of a view as source indices in view order. A view of data rows only
   * hands out a copy of its index (or nothing at all for the identity); a view with rows of
   * other kinds in between (groups) is read a few milliseconds at a time.
   */
  private async chartRows(
    view: RowView,
    top: number,
    bottom: number,
    current: () => boolean,
  ): Promise<{ rows: Uint32Array | null; from: number; to: number } | null> {
    const last = Math.min(bottom, view.rowCount - 1);
    const first = Math.max(0, top);
    if (last < first) return { rows: new Uint32Array(0), from: 0, to: 0 };
    if (view instanceof IndexView) {
      if (!view.index) return { rows: null, from: first, to: last + 1 };
      return { rows: view.index.slice(first, last + 1), from: 0, to: 0 };
    }
    const out = new Uint32Array(last - first + 1);
    let count = 0;
    let started = performance.now();
    for (let i = first; i <= last; i++) {
      if (view.kindAt(i) === ROW_DATA) {
        const sourceIndex = view.sourceAt(i);
        if (sourceIndex >= 0) out[count++] = sourceIndex;
      }
      if ((i & 2047) === 2047 && performance.now() - started >= STRETCH_MS) {
        await pause();
        if (!current()) return null;
        started = performance.now();
      }
    }
    return { rows: count === out.length ? out : out.slice(0, count), from: 0, to: 0 };
  }

  /**
   * The values of a chart: the rows `top..bottom` of `view` grouped by the category column, one
   * aggregate per series, computed where sorting runs (the Worker for large data) by the kernels
   * of the group rows. Resolves to null when the source was replaced before the answer arrived.
   *
   * With `except` (cross-filtering) the rows are not those of `view`: they are the rows that
   * pass `except.others`, found where the chart is computed, and the rows that also pass
   * `except.own` are counted per category.
   */
  async chart(
    request: ChartRequest,
    view: RowView,
    top: number,
    bottom: number,
    except?: ChartExcept,
  ): Promise<ChartValues | null> {
    const source = this.source;
    if (!source) return null;
    const epoch = this.epoch;
    const current = () => this.epoch === epoch && this.source === source;
    const large = source.rowCount >= WORKER_ROW_THRESHOLD;
    const cols = [request.category, ...request.series.map((entry) => entry.col)];
    // A column that was left for when it is read is computed from now on.
    if (this.calcLater.size > 0) {
      this.calcAsk(cols, true);
      if (except) this.calcAsk([...this.calcOf(except.others), ...this.calcOf(except.own)], true);
    }
    if (except) {
      // Values of calculated columns the filters read are waited for, as a run would.
      if (this.readsCalc(except.others) || this.readsCalc(except.own)) {
        for (let settled = this.calcSettled; settled; settled = this.calcSettled) {
          await settled;
          if (!current()) return null;
        }
      }
      if (large) {
        const unread = [...this.unscanned(except.others), ...this.unscanned(except.own)];
        if (unread.length > 0 && !(await this.scan(unread))) return null;
        if (!current()) return null;
      }
    }
    if (large) {
      // Number columns are looked through in slices before anything asks whether they hold
      // integers beyond 2^53 (see `run`).
      const pending = new Map<string, Col>();
      for (const col of cols) {
        const id = keyId(col);
        if (col.type !== 'number' || this.scanned.has(id) || this.keys.has(id)) continue;
        if (ArrayBuffer.isView(source.column?.(col.field))) continue;
        pending.set(id, col);
      }
      if (pending.size > 0 && !(await this.scan([...pending.values()]))) return null;
      if (!current()) return null;
    }
    const picked = except
      ? { rows: null, from: 0, to: source.rowCount }
      : await this.chartRows(view, top, bottom, current);
    if (!picked || !current()) return null;
    const build = (rows: Uint32Array | null) => {
      const needed = new Map<string, Col>();
      const category = request.category;
      const cat = this.isBig(category) ? exactKeyId(category) : keyId(category);
      needed.set(cat, category);
      const aggs = request.series.map((entry) => {
        let id = keyId(entry.col);
        if (this.isBig(entry.col)) {
          id =
            entry.fn === 'sum' || entry.fn === 'avg' ? bigKeyId(entry.col) : exactKeyId(entry.col);
        }
        needed.set(id, entry.col);
        return { col: id, fn: entry.fn, collation: entry.col.collation, blank: true };
      });
      const spec: CoreChartRequest = {
        rowCount: source.rowCount,
        cat,
        collation: category.collation,
        locale: request.locale,
        aggs,
        rows,
        from: picked.from,
        to: picked.to,
        limit: request.limit,
        order: request.order,
      };
      if (except) {
        // The same requests a run would make of these filters, with the key columns they read.
        // They are made beside the view's request: the masks of the advanced filter that the
        // view (and the Worker) holds stay as they are.
        const own = this.build(except.own, true);
        if (own.none) own.request.none = true;
        const others = this.build(except.others, true);
        if (others.none) others.request.none = true;
        spec.req = others.request;
        spec.mark = own.request;
        for (const [id, col] of others.needed) needed.set(id, col);
        for (const [id, col] of own.needed) needed.set(id, col);
      }
      return { spec, needed };
    };
    const local = (): ChartValues | null => {
      if (!current()) return null;
      const { spec, needed } = build(picked.rows);
      for (const [key, col] of needed) {
        if (this.localCols.has(key)) continue;
        this.local.setColumn(key, this.columnFor(key, col));
        this.localCols.add(key);
      }
      return this.local.chart(spec);
    };
    const worker = large ? this.ensureWorker() : null;
    if (!worker) return local();
    const id = ++this.chartSeq;
    const result = new Promise<ChartValues | null>((resolve) => {
      this.chartWaiting.set(id, { local, resolve });
    });
    try {
      // The Worker gets a copy of the rows: the fallback above still needs them.
      const { spec, needed } = build(picked.rows ? picked.rows.slice() : null);
      for (const [key, col] of needed) {
        const complete = await this.handOver(worker, key, col);
        if (!this.chartWaiting.has(id)) return result;
        if (!complete || this.worker !== worker) {
          throw new Error('a column could not be handed over');
        }
      }
      worker.postMessage({ t: 'chart', id, spec }, spec.rows ? [spec.rows.buffer] : []);
    } catch (error) {
      if (this.chartWaiting.has(id)) this.onWorkerFailure(String(error));
    }
    return result;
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
    // Calculated columns slice: values that are still being computed are waited for, and
    // those of a column that was left for when it is read are computed now.
    if (this.calcLater.size > 0) {
      this.calcAsk([col, ...(options && options.query ? this.calcOf(options.query) : [])], true);
    }
    const settled = this.calcSettled;
    if (
      settled &&
      (col.formula !== undefined || (options && options.query && this.readsCalc(options.query)))
    ) {
      return settled.then(() =>
        this.source === source ? this.distinct(col, limit, options) : null,
      );
    }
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
        await this.scan(pending);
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
    // Calculated columns slice: text that came from the Worker in buffers goes back in them.
    if (this.packedFor(id, col)) {
      const packed = await this.uploadPacked(worker, id, col, current);
      if (packed !== null) return packed;
      if (!current()) return false;
    }
    let job = this.jobFor(id, col);
    let key = job.key;
    // Text, and big integers kept in a plain array, are posted a slice at a time: their
    // structured clone is the expensive part. (`text` reads "goes over in parts".)
    const text = key.kind === 's' || (key.kind === 'b' && Array.isArray(key.data));
    const part = key.kind === 'b' ? 'b' : undefined;
    // Advanced filter slice: a column given as it is has its own length (a list of row ids).
    const n = this.provided.has(id) ? key.data.length : (this.source as RowSource).rowCount;
    // Cell editing: cells of the column written while it is on its way make the rows already
    // sent stale, so the hand-over starts over with the keys as they are then.
    const version = () => this.edits.get(id) ?? 0;
    let seen = version();
    if (job.pending || text) {
      // Responsiveness slice: slices are sized by what they turn out to cost, towards a few
      // milliseconds each, and a stretch of slices ends after STRETCH_MS. One slice more than
      // planned, or one that costs twice the last, still leaves the task far below 50 ms.
      let size = 1024;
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
        if (now - before < SLICE_TARGET_MS / 2) size = Math.min(size * 2, 1 << 16);
        else if (now - before > SLICE_TARGET_MS) size = Math.max(size >> 1, 256);
        if (now - started >= STRETCH_MS && at < n) {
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

  /** The result of a calculated column whose text keys `id` names, when it is kept in buffers. */
  private packedFor(id: string, col: Col): CalcResult | null {
    if (col.type !== 'text' || col.formula === undefined || keyId(col) !== id) return null;
    if (this.keys.has(id) || this.provided.has(id) || pathDelimiters.has(col)) return null;
    const result = this.calcResults.get(col.id);
    return result && result.marker === null && result.data instanceof PackedText ? result : null;
  }

  /**
   * Calculated columns slice: hand the text keys of a calculated column to the Worker as the
   * buffers its text is kept in (copies of them), a stretch of rows at a time, so that no string
   * is made here for a row. The rows whose key is not their text go beside them: a row in error
   * (its key is the marker it shows) and a row written since. Null when the column is not kept
   * that way, or stopped being while it was on its way: the keys then go over as any text.
   */
  private async uploadPacked(
    worker: Worker,
    id: string,
    col: Col,
    current: () => boolean,
  ): Promise<boolean | null> {
    const held = () => this.packedFor(id, col);
    const result = held();
    if (!result) return null;
    const data = result.data as PackedText;
    const n = data.rowCount;
    const version = () => this.edits.get(id) ?? 0;
    let seen = version();
    let started = performance.now();
    for (let k = 0; k < data.stretches.length; k++) {
      const stretch = data.stretches[k];
      const count = stretch.ends.length;
      // A row and its key, in turns.
      const other: Array<number | string | null> = [];
      const codes = result.codes;
      if (codes) {
        for (let j = 0; j < count; j++) {
          const code = codes[stretch.from + j];
          if (code !== 0) other.push(j, ROW_MARKERS[code]);
        }
      }
      const written = data.written;
      if (written) {
        const add = (index: number, value: string | null) => {
          const code = codes ? codes[index] : 0;
          other.push(index - stretch.from, code !== 0 ? ROW_MARKERS[code] : value);
        };
        if (written.size <= count) {
          for (const [index, value] of written) {
            if (index >= stretch.from && index < stretch.from + count) add(index, value);
          }
        } else {
          // More written cells than the stretch has rows (cells written empty count nothing
          // against what makes a column compute again, so they can be many): ask its rows,
          // or every stretch would go through all of them.
          for (let index = stretch.from; index < stretch.from + count; index++) {
            const value = written.get(index);
            if (value !== undefined) add(index, value);
          }
        }
      }
      const ends = stretch.ends.slice();
      const bytes = stretch.bytes.slice();
      worker.postMessage({ t: 'part', id, n, at: stretch.from, p: { ends, bytes }, w: other }, [
        ends.buffer,
        bytes.buffer,
      ]);
      if (performance.now() - started >= STRETCH_MS && k + 1 < data.stretches.length) {
        await pause();
        if (!current()) return false;
        // Computed again or dropped meanwhile: as any text, from the first row.
        if (held() !== result) return null;
        if (version() !== seen) {
          seen = version();
          k = -1;
        }
        started = performance.now();
      }
    }
    if (n === 0) worker.postMessage({ t: 'part', id, n, at: 0, rows: [] });
    this.workerCols.add(id);
    return true;
  }

  // ---------------------------------------------------------------- responsiveness slice

  /**
   * The number columns of a query whose values have not been looked at yet. Building the request
   * asks each of them whether it holds integers beyond 2^53 (`isBig`), which reads every row.
   */
  private unscanned(query: PipelineQuery): Col[] {
    const source = this.source as RowSource;
    const found = new Map<string, Col>();
    const add = (col: Col) => {
      if (col.type !== 'number') return;
      const id = keyId(col);
      if (this.scanned.has(id) || this.keys.has(id) || found.has(id)) return;
      // A typed array is its own key column: nothing to read.
      if (ArrayBuffer.isView(source.column?.(col.field))) return;
      found.set(id, col);
    };
    for (const item of query.sort) add(item.col);
    for (const spec of query.filters) {
      // Quick slice: of a combined filter it is the condition that may compare numbers.
      const filter = spec.filter.kind === 'combined' ? spec.filter.condition : spec.filter;
      if (
        filter.kind === 'number' ||
        (filter.kind === 'compound' && filter.conditions.some(isNumberCondition))
      ) {
        add(spec.col);
      }
    }
    // Advanced filter slice
    if (query.advanced) this.advancedNumberCols(query.advanced, add);
    if (query.pivot) {
      // Pivot slice: the fields and the values of a pivot are asked the same question. Without
      // this the first pivot over a number column read all of it in one task.
      for (const col of query.pivot.rows) add(col);
      for (const col of query.pivot.columns) add(col);
      for (const spec of query.pivot.values) add(spec.col);
    } else if (query.tree) {
      for (const spec of query.tree.aggregates ?? []) add(spec.col);
    } else if (query.group) {
      for (const level of query.group.levels) add(level.col);
      for (const spec of query.group.aggregates) add(spec.col);
    }
    return [...found.values()];
  }

  /**
   * Reduce number columns to keys without blocking: a few milliseconds of rows at a time, with a
   * pause between. Afterwards `isBig()` and `keyColumn()` answer from what is cached. Resolves to
   * false when the scan was abandoned (new source).
   */
  private scan(cols: readonly Col[]): Promise<boolean> {
    const all = cols.map((col) => {
      const id = keyId(col);
      let running = this.scans.get(id);
      if (!running) {
        const started: Promise<boolean> = this.scanColumn(id, col).finally(() => {
          if (this.scans.get(id) === started) this.scans.delete(id);
        });
        running = started;
        this.scans.set(id, started);
      }
      return running;
    });
    return Promise.all(all).then((done) => done.every(Boolean));
  }

  private async scanColumn(id: string, col: Col): Promise<boolean> {
    const epoch = this.epoch;
    const source = this.source as RowSource;
    const n = source.rowCount;
    const version = () => this.edits.get(id) ?? 0;
    let seen = version();
    let job = this.keyJob(col);
    let size = 1024;
    let started = performance.now();
    for (let at = 0; job.pending && at < n;) {
      const to = Math.min(n, at + size);
      const before = performance.now();
      job.fill(at, to);
      at = to;
      const now = performance.now();
      if (now - before < SLICE_TARGET_MS / 2) size = Math.min(size * 2, 1 << 16);
      else if (now - before > SLICE_TARGET_MS) size = Math.max(size >> 1, 256);
      if (now - started >= STRETCH_MS && at < n) {
        await pause();
        if (this.epoch !== epoch || this.source !== source) return false;
        if (version() !== seen) {
          // Cells of the column were written meanwhile: the rows read so far may be stale.
          seen = version();
          job = this.keyJob(col);
          at = 0;
        }
        started = performance.now();
      }
    }
    if (this.epoch !== epoch || this.source !== source) return false;
    if (!this.keys.has(id)) this.keys.set(id, job.key);
    this.scanned.add(id);
    return true;
  }

  // ---------------------------------------------------------------- end responsiveness slice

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
   * Compute the view for a query. Returns the view directly when it was computed synchronously,
   * otherwise a promise that resolves to the view, or to null if a newer request replaced it.
   */
  run(query: PipelineQuery): RowView | Promise<RowView | null> {
    this.cancel();
    const source = this.source;
    if (!source) return new IndexView(null, 0);
    // Calculated columns slice. Small data with ordinary formulas is computed here, before
    // anything reads it. Whatever takes longer is computed in the background (in the Worker
    // when the data is large, in slices here otherwise): a query that reads a calculated column
    // waits for it; any other is answered now, and the cells on display are computed ahead of
    // their columns (`calcCell`).
    const small = source.rowCount < WORKER_ROW_THRESHOLD;
    if (this.calc.length > 0 && !this.calcJudged && !this.calcRunning) {
      // What the columns would cost over these rows is settled before any is computed. The
      // text columns they read are measured first: here for small data, in slices by the
      // background computation otherwise.
      const unsized = this.calcUnsized();
      if (small) this.calcMeasure(unsized);
      if (small || unsized.length === 0) this.calcJudge();
      else void this.calcStart();
    }
    // A column that was left for when it is read, and that this query reads, is computed now.
    if (this.calcLater.size > 0) this.calcAsk(this.calcOf(query), false);
    if (this.calcDue().length > 0) {
      const settled = small && this.calcJudged && !this.calcRunning && this.calcLocal(CALC_SYNC_MS);
      if (!settled) {
        if (small) this.calcSpent = true;
        const done = this.calcStart();
        if (this.readsCalc(query)) {
          const id = this.seq;
          return new Promise<RowView | null>((resolve) => {
            this.settle = resolve;
            const proceed = () => {
              if (this.seq !== id || this.settle !== resolve) return;
              this.settle = null;
              try {
                resolve(this.run(query));
              } catch (error) {
                resolve(new IndexView(null, source.rowCount));
                setTimeout(() => {
                  throw error;
                });
              }
            };
            done.then(proceed, proceed);
          });
        }
      }
    }
    // Responsiveness slice: with a Worker the request must not be built from a full pass over
    // the rows on the main thread. Number columns are read in slices first.
    if (source.rowCount >= WORKER_ROW_THRESHOLD && !this.workerBroken) {
      const pending = this.unscanned(query);
      if (pending.length > 0) {
        const id = this.seq;
        return new Promise<RowView | null>((resolve) => {
          // A newer request, or a new source, settles this one with null through `cancel()`.
          this.settle = resolve;
          const proceed = () => {
            if (this.seq !== id || this.settle !== resolve) return;
            this.settle = null;
            try {
              resolve(this.compute(query));
            } catch (error) {
              // Never leave the grid busy: show the rows as they are and report the failure.
              resolve(new IndexView(null, source.rowCount));
              setTimeout(() => {
                throw error;
              });
            }
          };
          // An abandoned or failed scan leaves the columns to the request itself, as before.
          this.scan(pending).then(proceed, proceed);
        });
      }
    }
    return this.compute(query);
  }

  /** `run()` once nothing stands in the way of building the request. */
  private compute(query: PipelineQuery): RowView | Promise<RowView | null> {
    const source = this.source as RowSource;
    const { request, needed, none } = this.build(query);
    this.lastNeeded = new Set(needed.keys());
    // Grouping slice: what the result's group structure answers (a tree has no levels).
    const group = query.pivot
      ? undefined
      : query.tree
        ? query.tree.aggregates?.length
          ? { levels: [], aggregates: query.tree.aggregates, items: [] }
          : NO_GROUPS
        : query.group;
    const pivot = query.pivot;
    if (none) {
      // A filter that cannot be evaluated matches nothing. Grouped and tree views still get
      // their (empty) structure from the core, so the layers above see what they always see.
      if (!request.group && !request.tree && !request.pivot) {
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
      !request.pivot &&
      // Advanced filter slice
      !request.adv &&
      !request.rows &&
      !request.none;
    if (trivial) return new IndexView(null, source.rowCount);
    const worker = source.rowCount >= WORKER_ROW_THRESHOLD ? this.ensureWorker() : null;
    if (!worker) return this.runLocal(request, needed, group, pivot);
    const id = this.seq;
    this.inFlight = { id, request, needed, group, pivot };
    const result = new Promise<RowView | null>((resolve) => {
      this.settle = resolve;
    });
    void this.send(worker, id, request, needed);
    return result;
  }
}
