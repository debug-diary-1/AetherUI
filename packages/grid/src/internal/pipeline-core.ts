/**
 * The row pipeline: source rows -> filter -> sort -> index array.
 *
 * `pipelineCore` is ONE self-contained function. The main thread calls it directly for small data;
 * for large data its source text is loaded into a Worker. It therefore must not reference anything
 * outside its own body (no imports, no module-level helpers) and sticks to plain syntax so that
 * bundlers and minifiers leave it self-contained.
 *
 * Stage contract: a stage receives the current index (ascending source indices after filtering,
 * `null` meaning "all rows in source order") and returns a new index. Stages never see row objects,
 * only key columns, and never modify them.
 *
 * Parts: the stages only a feature needs (aggregation, grouping and tree data, pivot) are not in
 * `pipelineCore`. Each is a function of its own (`CorePart`, in `pipeline-aggregate.ts`,
 * `pipeline-groups.ts`, `pipeline-pivot.ts`) that the feature's entry registers with
 * `registerPipelinePart`. `pipelineCore(parts)` hands every part its `CoreEnv` once, when the core
 * is created, and the part leaves its stages there; a part is as self-contained as the core, since
 * its source text goes into the Worker with the core's. Without the parts, a request's `group`,
 * `tree` and `pivot` are not carried out (no layer asks for them then) and it is filtered and
 * sorted as if they were not set.
 */

/** Values of one column, reduced to what filtering and sorting need. */
export interface KeyColumn {
  /**
   * 'n': numbers, NaN for empty. 's': strings, null for empty. 'b' (grouping slice): exact values
   * of a big-integer column (bigint, number or null). The core sums them as BigInt and ranks
   * them (`exactRanks`) wherever such a column is sorted, grouped or compared.
   */
  kind: 'n' | 's' | 'b';
  type: 'text' | 'number' | 'date' | 'boolean';
  data: ArrayLike<unknown>;
}

export interface CoreFilter {
  /** Key column id. */
  col: string;
  /**
   * 'all' and 'any' join the filters in `parts` (AND / OR) and have no operator of their own.
   * 'rank' keeps the `a` largest ('top') or smallest ('bottom') values of the rows that pass
   * every other filter, ties with the last one included.
   */
  kind: 'text' | 'number' | 'set' | 'all' | 'any' | 'rank';
  op: string;
  parts?: CoreFilter[];
  /** Text needle. */
  text?: string;
  caseSensitive?: boolean;
  /** Numeric bounds. */
  a?: number;
  b?: number;
  /** Set members (strings for 's' columns, numbers for 'n' columns). */
  values?: Array<string | number>;
  includeNull?: boolean;
}

export interface CoreSort {
  col: string;
  dir: 1 | -1;
  nullsFirst: boolean;
  /** Text ordering: 'natural', 'locale' or 'binary'. */
  collation: string;
}

// ---------------------------------------------------------------- grouping slice

export interface CoreGroupLevel {
  /** Key column id. */
  col: string;
  dir: 1 | -1;
  nullsFirst: boolean;
  collation: string;
  /** What orders the groups of the level: 'key', 'count' or 'agg'. */
  order: string;
  /** Index into `aggs` for order 'agg'. */
  agg: number;
  /** Quick slice: keep the first `limit` groups of the level in its order; 0 or absent: all. */
  limit?: number;
  /** Quick slice: `limit` counts over the whole level instead of under each parent. */
  limitLevel?: boolean;
}

export interface CoreAggregate {
  /** Key column id: values ('n', 's'), exact ranks ('n') or exact values ('b'), as the function needs. */
  col: string;
  /** sum, avg, min, max, count, countDistinct, first or last. */
  fn: string;
  collation: string;
  /** Pivot slice: a sum over no values is "none" (NaN, null) instead of 0. */
  blank?: boolean;
}

export interface CoreGroupRequest {
  levels: CoreGroupLevel[];
  aggs: CoreAggregate[];
}

/** Values of one aggregate per group node; the entry at `nodeCount` is the grand total. */
export interface CoreAggValues {
  /** 'num': numbers, NaN for none. 'row': source index of the row with the value, -1 for none. 'big': bigint, number or null. */
  kind: 'num' | 'row' | 'big';
  values: Float64Array | Array<bigint | number | null>;
}

/** Tree data: rows that name their parent row. */
export interface CoreTreeRequest {
  /** Key column with each row's parent id. */
  parent: string;
  /** Key column with each row's id, or null when a row's id is its index. */
  id: string | null;
  /**
   * Aggregates slice: `parent` holds each row's own path (segments joined by U+001F) instead of
   * its parent's id; a row's parent is the row with the longest proper prefix of its path.
   */
  path?: boolean;
  /** Aggregates slice: computed for every row with children over the rows of its subtree. */
  aggs?: CoreAggregate[];
}

/**
 * The group tree in display pre-order. Rows of node g are `index[start[g] .. start[g] + count[g])`.
 * With `tree` set the nodes are the rows themselves: node g is row `index[g]`, and `start` and
 * `count` are empty.
 */
export interface CoreGroups {
  tree?: boolean;
  depth: number;
  nodeCount: number;
  topCount: number;
  level: Uint8Array;
  start: Uint32Array;
  count: Uint32Array;
  parent: Int32Array;
  size: Uint32Array;
  childCount: Uint32Array;
  pos: Uint32Array;
  aggs: CoreAggValues[];
  /** Tree data: what was repaired in the parent links. */
  issues?: CoreTreeIssues;
}

/**
 * Tree data: parent links that could not be followed and were cut, so the row became a root.
 * Counts are complete; the lists hold the source indices of the first rows of each kind.
 */
export interface CoreTreeIssues {
  /** The row names a parent that no row has as its id. */
  missing: number;
  missingRows: number[];
  /** The row names itself. */
  self: number;
  selfRows: number[];
  /** The link closed a loop; one link per loop is cut. */
  cycle: number;
  cycleRows: number[];
}

// ---------------------------------------------------------------- end grouping slice

// ---------------------------------------------------------------- pivot slice

/** One sort key over the rows of a pivot. */
export interface CorePivotSort {
  /** 'rows': the row keys. 'cell': one generated column. 'total': a row-total column. */
  by: string;
  dir: 1 | -1;
  nullsFirst: boolean;
  /**
   * For 'cell': the key of the generated column, one entry per pivot column, in the form the key
   * column holds it (a string, a number, null for empty). `undefined` matches nothing.
   */
  keys?: Array<string | number | null | undefined>;
  /** Index into `values`. */
  value?: number;
}

export interface CorePivotRequest {
  /** Row groups, outermost first (`order` and `agg` are not used). */
  rows: CoreGroupLevel[];
  /** Pivot columns: every combination of their keys becomes generated columns. */
  cols: CoreGroupLevel[];
  values: CoreAggregate[];
  sort: CorePivotSort[];
  /** Add a grand-total node after the row groups. */
  total: boolean;
  /** Compute every node's aggregate over all its rows (the row-total columns). */
  rowTotals: boolean;
  /** Most key combinations that become columns; the first ones in key order are kept. */
  maxCombos: number;
}

/**
 * Result of the pivot stage. Row-group nodes are in display pre-order, like `CoreGroups`; a
 * grand-total node, when asked for, is the last node. Cells are stored sparsely: the cells of node
 * g are the entries `cellStart[g] .. cellStart[g + 1]`, each with the index of its key combination
 * (ascending) and, per value, its aggregate.
 */
export interface CorePivot {
  depth: number;
  nodeCount: number;
  topCount: number;
  /** Index of the grand-total node, or -1. */
  totalNode: number;
  /** Rows that passed the filters. */
  rowCount: number;
  level: Uint8Array;
  /** Rows of each node. */
  count: Uint32Array;
  /** Source index of one row of each node, to read its key from. */
  firstRow: Uint32Array;
  parent: Int32Array;
  size: Uint32Array;
  childCount: Uint32Array;
  pos: Uint32Array;
  /** Key combinations that became columns, and how many the data has. */
  comboCount: number;
  comboTotal: number;
  /** Source index of one row of each kept combination, to read its keys from. */
  comboRow: Uint32Array;
  cellStart: Uint32Array;
  cellCombo: Uint32Array;
  /** One entry per value: its aggregate for every cell entry. */
  cells: CoreAggValues[];
  /** One entry per value: its aggregate over all rows of every node; empty unless asked for. */
  totals: CoreAggValues[];
}

// ---------------------------------------------------------------- end pivot slice
// ---------------------------------------------------------------- advanced filter slice

/** A node of the advanced filter: a group (`op` over `kids`) or one condition (`f`). */
export interface CoreAdvNode {
  /** 'and', 'or' or 'not' (not all of the kids). */
  op?: string;
  kids?: CoreAdvNode[];
  f?: CoreFilter;
}

/** The rows a page selected by id (`grid.rowFilter`). */
export interface CoreRowFilter {
  /** Stored column holding the ids. */
  ids: string;
  /** Key column holding every row's id, or null when a row's id is its index. */
  key: string | null;
  exclude: boolean;
}

// ---------------------------------------------------------------- end advanced filter slice

export interface CoreRequest {
  rowCount: number;
  filters: CoreFilter[];
  quick: string;
  quickCols: string[];
  sort: CoreSort[];
  locale: string | undefined;
  /** No row passes: a filter could not be evaluated. Group and tree results are then empty. */
  none?: boolean;
  /** Grouping slice. */
  group?: CoreGroupRequest;
  /** Grouping slice: tree data. Takes precedence over `group`. */
  tree?: CoreTreeRequest;
  /** Pivot slice. Takes precedence over `tree` and `group`. */
  pivot?: CorePivotRequest;
  /**
   * Empty values: '' in a text column is a value for aggregates, group keys and sorting (only
   * null is empty), and the sum of no values is no value. Filters still call '' blank.
   */
  sqlEmpty?: boolean;
  /** Advanced filter slice: the grid-level expression, and the rows kept or left out by id. */
  adv?: CoreAdvNode;
  rows?: CoreRowFilter;
}

export interface CoreResult {
  /** Source indices in view order, or null when the view is every row in source order. */
  index: Uint32Array | null;
  /** Grouping slice: present when the request had `group`. */
  groups?: CoreGroups;
  /** Pivot slice: present when the request had `pivot`; `index` is then the filtered rows. */
  pivot?: CorePivot;
}

/** Distinct values of one key column with row counts (column menus slice: set filter). */
export interface CoreDistinct {
  values: Array<string | number>;
  counts: number[];
  first: number[];
  blanks: number;
  distinct: number;
  /** Counted (and matching) distinct values that are not in `values` because of the limit. */
  more: number;
}

/** What a distinct-values request may add to "every value of every row". */
export interface CoreDistinctOptions {
  /** Count only the rows that pass these filters (the other columns' filters). */
  req?: CoreRequest;
  /** Lower-cased text; only values containing it are returned. */
  search?: string;
  /**
   * Values to return even when they are not among the most frequent, or when no counted row
   * holds them (count 0), as long as some row of the column does.
   */
  keep?: Array<string | number>;
}

// ---------------------------------------------------------------- charts slice

/** What a chart asks for: the rows of a view reduced to one value per category and series. */
export interface CoreChartRequest {
  /** Number of source rows. */
  rowCount: number;
  /** Key column of the categories. */
  cat: string;
  collation: string;
  locale: string | undefined;
  /** One aggregate per series. */
  aggs: CoreAggregate[];
  /** The rows to read as source indices in view order; null for the source rows `from..to`. */
  rows: Uint32Array | null;
  from: number;
  to: number;
  /** Most categories returned. */
  limit: number;
  /** 'data' (first appearance), 'category' (by key), 'value' or 'valueAsc' (by the first series). */
  order: string;
  /**
   * Cross-filtering: without `rows`, the rows are those that pass these filters (in the order
   * of its sort), and `mark` is a filter whose passing rows are counted per category.
   */
  req?: CoreRequest;
  mark?: CoreRequest;
}

export interface CoreChart {
  /** Per returned category: the source index of its first row, and how many rows it has. */
  first: Uint32Array;
  counts: Uint32Array;
  /** Per aggregate the value of each returned category, NaN for none. */
  values: Float64Array[];
  /** Categories found, before the limit. */
  total: number;
  /** Rows read. */
  rows: number;
  /** Position among the returned categories of the one with the empty key, or -1. */
  blank: number;
  /** With `mark`: per returned category, the rows that pass it. */
  passing?: Uint32Array;
}

// ---------------------------------------------------------------- end charts slice

// ---------------------------------------------------------------- calculated columns slice

/** A formula as a JSON tree: `[tag, ...parts]` (see internal/formula.ts). */
export type CoreCalcNode = unknown[];

export interface CoreCalc {
  ast: CoreCalcNode;
  /** Ids of the stored key columns the tree's references read, by reference index. */
  deps: string[];
  /** The type of the calculated column: what a row's value is converted to. */
  type: 'text' | 'number' | 'date' | 'boolean';
  rowCount: number;
  /**
   * Compute only the rows `from` (inclusive) to `to` (exclusive); the result then holds those
   * rows, the first at index 0. Without them: all rows.
   */
  from?: number;
  to?: number;
  /**
   * For a text column: stop with the error `CALC_TEXT_CAP` when the results add up to more
   * bytes than this (see `CoreCalcResult.size`).
   */
  cap?: number;
  /**
   * By reference index, for a reference to a calculated column whose rows can be in error: the
   * codes of its rows, the first for the row `from` (see `CoreCalcResult.codes`). A row whose
   * code is not 0 cannot be read: the row that reads it is in error itself (code 4). The keys
   * of such a row say nothing of it (a number is NaN, like a blank; text is the marker the
   * cell shows), so the codes come with every request, as they are then. Null or absent: no
   * row of that column is in error.
   */
  errs?: Array<ArrayLike<number> | null>;
}

/** The error a computation ends with when its text results pass `CoreCalc.cap`. */
export const CALC_TEXT_CAP = 'calc-text-cap';

/**
 * A stretch of text rows in two buffers instead of a string a row, as the Worker hands the text
 * of a calculated column to the page (see internal/packed-text.ts): `ends[k]` is where row k
 * ends in `bytes`, with the top bit set for a row stored wide (two bytes a UTF-16 code unit, low
 * byte first, from an even offset); other rows take a byte a code unit. A row without bytes is
 * blank.
 */
export interface CorePackedText {
  ends: Uint32Array;
  bytes: Uint8Array;
}

export interface CoreCalcResult {
  /** Keys of the column: text, or numbers with NaN for a blank or failed row. */
  data: Float64Array | Array<string | null>;
  /**
   * Per row why it failed (1 division by zero, 2 wrong kind of value, 3 not finite, 4 it read
   * a row of a calculated column that is in error); null when no row failed.
   */
  codes: Uint8Array | null;
  /**
   * For a text column, what the results take in memory: a byte for a character of text that
   * is stored narrow, two for text with a character beyond U+00FF, and 16 bytes a cell.
   */
  size?: number;
}

// ---------------------------------------------------------------- end calculated columns slice

export interface PipelineCore {
  /** Calculated columns slice: compute a column from stored key columns. */
  calc(spec: CoreCalc): CoreCalcResult;
  /** Calculated columns slice: text rows as two buffers, and back (`CorePackedText`). */
  packText(rows: ArrayLike<string | null>): CorePackedText;
  unpackText(packed: CorePackedText): Array<string | null>;
  setColumn(id: string, column: KeyColumn): void;
  /**
   * Receive rows `at..` of a column that arrives in parts; `at` 0 starts the column. Text unless
   * `kind` is 'b' (the exact values of a big-integer column).
   */
  appendColumn(
    id: string,
    rowCount: number,
    at: number,
    rows: ArrayLike<unknown>,
    kind?: 'b',
  ): void;
  reset(): void;
  run(request: CoreRequest): CoreResult;
  /** Count the distinct values of a key column and keep the `limit` most frequent. */
  distinct(
    col: string,
    rowCount: number,
    limit: number,
    options?: CoreDistinctOptions,
  ): CoreDistinct;
  /** Charts slice: one value per category and series over the given rows. */
  chart(spec: CoreChartRequest): CoreChart;
  /** Cell editing: overwrite keys of a stored column at these source indices. */
  patch(id: string, indices: ArrayLike<number>, values: ArrayLike<unknown>): void;
  /** Cell editing: forget a stored column; it is sent again before the next run that needs it. */
  drop(id: string): void;
}

/** A key column as the core keeps it, with what was derived from its keys so far. */
export type StoredColumn = KeyColumn & {
  rank?: Float64Array;
  rankLocale?: string;
  /** Distinct values, with index 0 standing for "empty", and per row the index of its value. */
  dict?: unknown[];
  codes?: Uint32Array;
  /** Too many distinct values for a dictionary to pay off when filtering. */
  dense?: boolean;
  /** Lower-cased text of each distinct value. */
  lower?: Array<string | null>;
  /** Lower-cased text of each row, for text columns without a dictionary. */
  lowerRows?: Array<string | null>;
  /** Text of all rows of a number or date column without a dictionary, for the quick filter. */
  blocks?: TextBlocks;
  // Grouping slice: a rank unique per distinct string, and dense codes of distinct numbers
  // (`groupCodes`; `codes` above are the dictionary's).
  urank?: Float64Array;
  urankLocale?: string;
  /** Codes of the distinct strings in the order of a collation (`dictOrder`). */
  order?: Uint32Array;
  orderLocale?: string;
  usize?: number;
  groupCodes?: Float64Array;
  groupCodeSize?: number;
  /** Parent row of every row (tree data), for the id column named in `parentsFor`. */
  parents?: Int32Array;
  parentsFor?: string;
  /** What was repaired when `parents` was derived. */
  treeIssues?: CoreTreeIssues;
  /** Advanced filter slice: on a column of row ids, one byte per row: 1 when its id is listed. */
  rowMask?: Uint8Array;
  rowMaskFor?: string;
};
/** Row texts joined by line feeds in blocks of `size` rows; `ends[b][j]` is where row j's text ends. */
export type TextBlocks = { size: number; texts: string[]; ends: Uint32Array[] };

/** The group nodes an aggregate is computed for: each a run of `rows`. */
export interface CoreNodes {
  nodeCount: number;
  level: Uint8Array;
  start: Uint32Array;
  /** Number of rows of each node. */
  span: Uint32Array;
  /** All filtered rows in display order. */
  rows: Uint32Array;
  rowCount: number;
  sourceCount: number;
  locale: string | undefined;
}

/** Parent, subtree size, child count and sibling position of every node of a tree in pre-order. */
export interface CoreTreeShape {
  parent: Int32Array;
  size: Uint32Array;
  childCount: Uint32Array;
  pos: Uint32Array;
  top: number;
}

/**
 * What `pipelineCore` shares with its parts: the stored columns, the helpers of filtering and
 * sorting that the stages of a part build on, and the stages the parts leave for the core and for
 * one another. A part reads what it needs once, when the core is created, or once per run
 * (`store`, `sql`); nothing here is looked up per row.
 */
export interface CoreEnv {
  /** The stored key columns by id. Replaced by `reset()`, so a stage reads it when it starts. */
  store: Record<string, StoredColumn>;
  /** Empty values: whether '' counts as a value in the current run. */
  sql: boolean;
  littleEndian: boolean;
  numAt(col: KeyColumn, i: number): number;
  exactRanks(col: StoredColumn, rowCount: number): Float64Array;
  dictOrder(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): Uint32Array;
  sortKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number>;
  radixPass(
    index: Uint32Array,
    key: ArrayLike<number>,
    descending: boolean,
    nullsFirst: boolean,
  ): Uint32Array;
  orderBy(
    index: Uint32Array | null,
    rowCount: number,
    keys: Array<ArrayLike<number>>,
    dirs: number[],
    nullRank: number[],
  ): Uint32Array | null;
  sortStage(request: CoreRequest, index: Uint32Array | null): Uint32Array | null;
  // Left by the aggregate part (`pipeline-aggregate.ts`).
  groupKeys?(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number>;
  distinctCodes?(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number>;
  /** Number of distinct codes of the column `distinctCodes` was last called for. */
  codeSize?(): number;
  aggregate?(agg: CoreAggregate, only: number, x: CoreNodes): CoreAggValues;
  // Left by the groups part (`pipeline-groups.ts`).
  deriveTree?(level: Uint8Array, G: number): CoreTreeShape;
  group?(request: CoreRequest, filtered: Uint32Array | null): CoreResult;
  tree?(request: CoreRequest, filtered: Uint32Array | null): CoreResult;
  // Left by the pivot part (`pipeline-pivot.ts`).
  pivot?(request: CoreRequest, filtered: Uint32Array | null): CoreResult;
}

/**
 * Stages of the pipeline that only a feature needs, as one self-contained function: it takes
 * what it builds on from `env` and leaves its stages there. See the note at the top of the file.
 */
export type CorePart = (env: CoreEnv) => void;

/** The parts in the order they are handed their `CoreEnv`: a part may build on the ones before. */
const PART_ORDER = ['aggregate', 'groups', 'pivot'] as const;
export type PipelinePartName = (typeof PART_ORDER)[number];

const registeredParts = new Map<PipelinePartName, CorePart>();

/**
 * Add stages to the pipelines created from now on (a grid creates its pipeline when it is
 * constructed, as it reads the layer registry then). Registering a name twice keeps the first.
 */
export function registerPipelinePart(name: PipelinePartName, part: CorePart): void {
  if (!registeredParts.has(name)) registeredParts.set(name, part);
}

/** The registered parts, in `PART_ORDER`. */
export function pipelineParts(): CorePart[] {
  const parts: CorePart[] = [];
  for (const name of PART_ORDER) {
    const part = registeredParts.get(name);
    if (part) parts.push(part);
  }
  return parts;
}

export function pipelineCore(parts?: readonly CorePart[]): PipelineCore {
  let store: Record<string, StoredColumn> = Object.create(null);
  /** Empty values: whether '' counts as a value (`CoreRequest.sqlEmpty` of the current run). */
  let sql = false;

  /** Text of a numeric key, as the quick filter and text filters see it. */
  function numText(col: KeyColumn, n: number): string | null {
    if (n !== n) return null;
    if (col.type === 'boolean') return n ? 'true' : 'false';
    if (col.type === 'date') {
      return Math.abs(n) <= 8.64e15 ? new Date(n).toISOString() : null;
    }
    return String(n);
  }

  function strAt(col: KeyColumn, i: number): string | null {
    const v = col.data[i] as unknown;
    if (col.kind === 's') return v === null || v === undefined || v === '' ? null : (v as string);
    return numText(col, v as number);
  }

  /**
   * Dictionary-encode a column once: its distinct values and one code per row. Filters then test
   * each distinct value once instead of every row. Returns false, without a dictionary, when the
   * column turns out to have too many distinct values for that to pay off (unless `force`).
   */
  function dictOf(col: StoredColumn, n: number, force: boolean): boolean {
    if (col.codes) return true;
    if (col.dense && !force) return false;
    const data = col.data;
    const text = col.kind === 's';
    const seen = new Map<unknown, number>();
    const dict: unknown[] = [null];
    const codes = new Uint32Array(n);
    let check = 16384;
    for (let i = 0; i < n; i++) {
      const v = data[i];
      if (text ? v === null || v === undefined || (!sql && v === '') : v !== v) continue;
      let code = seen.get(v);
      if (code === undefined) {
        code = dict.length;
        dict.push(v);
        seen.set(v, code);
      }
      codes[i] = code;
      if (i === check) {
        if (!force && dict.length > i / 2) {
          col.dense = true;
          return false;
        }
        check *= 4;
      }
    }
    col.dict = dict;
    col.codes = codes;
    return true;
  }

  /** Lower-cased text per distinct value of a dictionary-encoded column. */
  function lowerOf(col: StoredColumn): Array<string | null> {
    if (col.lower) return col.lower;
    const dict = col.dict as unknown[];
    const out: Array<string | null> = [null];
    for (let d = 1; d < dict.length; d++) {
      const s = col.kind === 's' ? (dict[d] as string) : numText(col, dict[d] as number);
      out.push(s === null ? null : s.toLowerCase());
    }
    col.lower = out;
    return out;
  }

  /** Lower-cased text per row of a text column. */
  function lowerRowsOf(col: StoredColumn, n: number): Array<string | null> {
    if (col.lowerRows) return col.lowerRows;
    const data = col.data as ArrayLike<string | null>;
    const out: Array<string | null> = [];
    for (let i = 0; i < n; i++) {
      const s = data[i];
      out.push(s === null || s === undefined || s === '' ? null : s.toLowerCase());
    }
    col.lowerRows = out;
    return out;
  }

  function numAt(col: KeyColumn, i: number): number {
    const v = col.data[i] as unknown;
    if (col.kind === 'n') return v as number;
    if (v === null || v === undefined || v === '') return NaN;
    return Number(v);
  }

  function textPredicate(col: StoredColumn, f: CoreFilter, n: number): (i: number) => boolean {
    const op = f.op;
    const cs = !!f.caseSensitive;
    const needle = cs ? f.text || '' : (f.text || '').toLowerCase();
    // `s` is the cell text, already lower-cased unless the filter is case-sensitive.
    function test(s: string | null): boolean {
      // Empty text is blank for a filter in either mode of `sqlEmpty`.
      if (s === '') s = null;
      if (op === 'blank') return s === null;
      if (op === 'notBlank') return s !== null;
      if (s === null) return op === 'notContains' || op === 'notEquals';
      switch (op) {
        case 'contains':
          return s.indexOf(needle) !== -1;
        case 'notContains':
          return s.indexOf(needle) === -1;
        case 'equals':
          return s === needle;
        case 'notEquals':
          return s !== needle;
        case 'startsWith':
          return s.lastIndexOf(needle, 0) === 0;
        case 'endsWith':
          return s.length >= needle.length && s.indexOf(needle, s.length - needle.length) !== -1;
        default:
          return true;
      }
    }
    if (dictOf(col, n, false)) {
      // Decide once per distinct value, then look rows up by code.
      const dict = col.dict as unknown[];
      const codes = col.codes as Uint32Array;
      const lower = cs ? null : lowerOf(col);
      const hit = new Uint8Array(dict.length);
      for (let d = 0; d < dict.length; d++) {
        const s = lower
          ? lower[d]
          : d === 0
            ? null
            : col.kind === 's'
              ? (dict[d] as string)
              : numText(col, dict[d] as number);
        hit[d] = test(s) ? 1 : 0;
      }
      return function (i) {
        return hit[codes[i]] === 1;
      };
    }
    if (!cs && col.kind === 's') {
      const rowsLower = lowerRowsOf(col, n);
      return function (i) {
        return test(rowsLower[i]);
      };
    }
    return function (i) {
      let s = strAt(col, i);
      if (s !== null && !cs) s = s.toLowerCase();
      return test(s);
    };
  }

  function numberPredicate(col: KeyColumn, f: CoreFilter): (i: number) => boolean {
    const op = f.op;
    const a = f.a as number;
    const b = f.b as number;
    return function (i) {
      const v = numAt(col, i);
      const empty = v !== v;
      switch (op) {
        case 'blank':
          return empty;
        case 'notBlank':
          return !empty;
        case 'equals':
          return v === a;
        case 'notEquals':
          return empty || v !== a;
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
        case 'notBetween':
          return empty || v < a || v > b;
        default:
          return true;
      }
    };
  }

  function setPredicate(col: KeyColumn, f: CoreFilter): (i: number) => boolean {
    const members = new Set<string | number>(f.values || []);
    const includeNull = !!f.includeNull;
    if (col.kind === 's') {
      return function (i) {
        const s = strAt(col, i);
        return s === null ? includeNull : members.has(s);
      };
    }
    return function (i) {
      const v = numAt(col, i);
      return v !== v ? includeNull : members.has(v);
    };
  }

  /**
   * The quick filter: every word must occur (case-insensitively) in the text of some column.
   * Per word, dictionary columns are answered by a table over their distinct values, columns
   * whose text cannot contain the word at all (a letter in a number, say) are left out, number
   * and date columns without a dictionary are searched as one long text, and only the remaining
   * columns are scanned row by row, stopping at the first hit.
   */
  function quickPredicate(
    cols: StoredColumn[],
    text: string,
    n: number,
  ): ((i: number) => boolean) | null {
    const tokens = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 16);
    if (tokens.length === 0) return null;
    const count = tokens.length;
    const tableCodes: Uint32Array[][] = [];
    const tableHits: Uint8Array[][] = [];
    const rowMarks: Uint8Array[][] = [];
    const scans: Array<Array<(i: number) => boolean>> = [];
    for (let t = 0; t < count; t++) {
      const token = tokens[t];
      // The characters a number or an ISO date can consist of, lower-cased.
      const numeric = /^[0-9.e+\-infty]+$/.test(token);
      const dateLike = /^[0-9:.\-+tz]+$/.test(token);
      const codes: Uint32Array[] = [];
      const hits: Uint8Array[] = [];
      const marks: Uint8Array[] = [];
      const scan: Array<(i: number) => boolean> = [];
      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        if (col.kind === 'n') {
          if (col.type === 'boolean') {
            const yes = 'true'.indexOf(token) !== -1;
            const no = 'false'.indexOf(token) !== -1;
            if (yes || no) scan.push(booleanScan(col, yes, no));
            continue;
          }
          if (col.type === 'date' ? !dateLike : !numeric) continue;
        }
        if (dictOf(col, n, false)) {
          const lower = lowerOf(col);
          const hit = new Uint8Array(lower.length);
          let any = false;
          for (let d = 1; d < lower.length; d++) {
            const s = lower[d];
            if (s !== null && s.indexOf(token) !== -1) {
              hit[d] = 1;
              any = true;
            }
          }
          if (any) {
            codes.push(col.codes as Uint32Array);
            hits.push(hit);
          }
        } else if (col.kind === 's') {
          scan.push(textScan(lowerRowsOf(col, n), token));
        } else {
          const blocks = blocksOf(col, n);
          if (blocks) {
            const hit = blockHits(blocks, token, n);
            if (hit) marks.push(hit);
          } else {
            scan.push(col.type === 'date' ? dateScan(col, token) : numberScan(col, token));
          }
        }
      }
      tableCodes.push(codes);
      tableHits.push(hits);
      rowMarks.push(marks);
      scans.push(scan);
    }
    return function (i) {
      for (let t = 0; t < count; t++) {
        let found = false;
        const codes = tableCodes[t];
        const hits = tableHits[t];
        for (let k = 0; k < codes.length && !found; k++) found = hits[k][codes[k][i]] === 1;
        const marks = rowMarks[t];
        for (let k = 0; k < marks.length && !found; k++) found = marks[k][i] === 1;
        const scan = scans[t];
        for (let k = 0; k < scan.length && !found; k++) found = scan[k](i);
        if (!found) return false;
      }
      return true;
    };
  }

  /**
   * The text of every row of a number or date column, joined by line feeds, built once. One
   * search through such a block replaces a text conversion and a search per row; a word never
   * contains white space, so it cannot match across two rows. Null for very large columns,
   * which are scanned row by row instead of holding all their text.
   */
  function blocksOf(col: StoredColumn, n: number): TextBlocks | null {
    if (col.blocks) return col.blocks;
    if (n > 4000000) return null;
    const data = col.data as ArrayLike<number>;
    const date = col.type === 'date';
    const iso = new Uint8Array(24);
    const size = 32768;
    const texts: string[] = [];
    const ends: Uint32Array[] = [];
    for (let start = 0; start < n; start += size) {
      const stop = Math.min(n, start + size);
      const parts: string[] = [];
      const end = new Uint32Array(stop - start);
      let length = 0;
      for (let i = start; i < stop; i++) {
        const v = data[i];
        let s = '';
        if (v === v) {
          if (!date) {
            s = v === Infinity ? 'infinity' : v === -Infinity ? '-infinity' : String(v);
          } else if (isoCodes(v, iso)) {
            s = String.fromCharCode.apply(null, iso as unknown as number[]);
          } else {
            s = (numText(col, v) || '').toLowerCase();
          }
        }
        parts.push(s);
        length += s.length;
        end[i - start] = length;
        // One more for the line feed that follows this row.
        length++;
      }
      texts.push(parts.join('\n'));
      ends.push(end);
    }
    col.blocks = { size: size, texts: texts, ends: ends };
    return col.blocks;
  }

  /** Mark the rows whose text contains `token`; null when none does. */
  function blockHits(blocks: TextBlocks, token: string, n: number): Uint8Array | null {
    const hit = new Uint8Array(n);
    let any = false;
    for (let b = 0; b < blocks.texts.length; b++) {
      const text = blocks.texts[b];
      const end = blocks.ends[b];
      const base = b * blocks.size;
      let row = 0;
      let at = text.indexOf(token);
      while (at !== -1) {
        // The row whose text contains position `at`.
        while (end[row] <= at) row++;
        hit[base + row] = 1;
        any = true;
        // Go on with the next row.
        at = text.indexOf(token, end[row] + 1);
      }
    }
    return any ? hit : null;
  }

  function booleanScan(col: KeyColumn, yes: boolean, no: boolean): (i: number) => boolean {
    const data = col.data as ArrayLike<number>;
    return function (i) {
      const v = data[i];
      return v !== v ? false : v ? yes : no;
    };
  }

  function textScan(rowsLower: Array<string | null>, token: string): (i: number) => boolean {
    return function (i) {
      const s = rowsLower[i];
      return s !== null && s.indexOf(token) !== -1;
    };
  }

  function numberScan(col: KeyColumn, token: string): (i: number) => boolean {
    const data = col.data as ArrayLike<number>;
    return function (i) {
      const v = data[i];
      if (v !== v) return false;
      // The text of a number is lower case already, except for the infinities.
      const s = v === Infinity ? 'infinity' : v === -Infinity ? '-infinity' : String(v);
      return s.indexOf(token) !== -1;
    };
  }

  /**
   * Write the lower-cased ISO text of epoch milliseconds (`2021-03-05t14:07:09.123z`) into `out`
   * as 24 character codes, without creating a Date or a string. Returns false for dates outside
   * the years 0000-9999 (and the first two months of year 0), whose text has another shape.
   */
  function isoCodes(value: number, out: Uint8Array): boolean {
    const n = value < 0 ? Math.ceil(value) : Math.floor(value);
    const days = Math.floor(n / 86400000);
    // Days since 0000-03-01, which makes leap days the last day of a year.
    const z = days + 719468;
    if (!(z >= 0 && z < 3652365)) return false;
    let rest = (n - days * 86400000) | 0;
    const era = (z / 146097) | 0;
    const doe = z - era * 146097;
    const yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
    const doy = doe - (365 * yoe + ((yoe / 4) | 0) - ((yoe / 100) | 0));
    const mp = ((5 * doy + 2) / 153) | 0;
    const day = doy - (((153 * mp + 2) / 5) | 0) + 1;
    const month = mp < 10 ? mp + 3 : mp - 9;
    const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
    if (year > 9999) return false;
    const ms = rest % 1000;
    rest = (rest / 1000) | 0;
    const second = rest % 60;
    rest = (rest / 60) | 0;
    const minute = rest % 60;
    const hour = (rest / 60) | 0;
    out[0] = 48 + ((year / 1000) | 0);
    out[1] = 48 + (((year / 100) | 0) % 10);
    out[2] = 48 + (((year / 10) | 0) % 10);
    out[3] = 48 + (year % 10);
    out[4] = 45;
    out[5] = 48 + ((month / 10) | 0);
    out[6] = 48 + (month % 10);
    out[7] = 45;
    out[8] = 48 + ((day / 10) | 0);
    out[9] = 48 + (day % 10);
    out[10] = 116;
    out[11] = 48 + ((hour / 10) | 0);
    out[12] = 48 + (hour % 10);
    out[13] = 58;
    out[14] = 48 + ((minute / 10) | 0);
    out[15] = 48 + (minute % 10);
    out[16] = 58;
    out[17] = 48 + ((second / 10) | 0);
    out[18] = 48 + (second % 10);
    out[19] = 46;
    out[20] = 48 + ((ms / 100) | 0);
    out[21] = 48 + (((ms / 10) | 0) % 10);
    out[22] = 48 + (ms % 10);
    out[23] = 122;
    return true;
  }

  function dateScan(col: KeyColumn, token: string): (i: number) => boolean {
    const data = col.data as ArrayLike<number>;
    const length = token.length;
    const needle: number[] = [];
    for (let k = 0; k < length; k++) needle.push(token.charCodeAt(k));
    const first = needle[0];
    const text = new Uint8Array(24);
    return function (i) {
      const v = data[i];
      if (v !== v) return false;
      if (!isoCodes(v, text)) {
        const s = numText(col, v);
        return s !== null && s.toLowerCase().indexOf(token) !== -1;
      }
      for (let at = 0; at + length <= 24; at++) {
        if (text[at] !== first) continue;
        let k = 1;
        while (k < length && text[at + k] === needle[k]) k++;
        if (k === length) return true;
      }
      return false;
    };
  }

  // ---------------------------------------------------------------- advanced filter slice

  /**
   * The advanced filter as one predicate: every condition becomes the same predicate a column
   * filter would be, and groups combine them with loops that stop at the first decisive answer.
   * Nothing is allocated per row.
   */
  function advPredicate(node: CoreAdvNode, n: number): (i: number) => boolean {
    if (node.f) {
      const f = node.f;
      const col = store[f.col];
      if (!col) {
        return function () {
          return false;
        };
      }
      return f.kind === 'text'
        ? textPredicate(col, f, n)
        : f.kind === 'set'
          ? setPredicate(col, f)
          : numberPredicate(col, f);
    }
    const kids: Array<(i: number) => boolean> = [];
    const list = node.kids || [];
    for (let k = 0; k < list.length; k++) kids.push(advPredicate(list[k], n));
    const count = kids.length;
    if (node.op === 'or') {
      return function (i) {
        for (let k = 0; k < count; k++) if (kids[k](i)) return true;
        return false;
      };
    }
    if (node.op === 'not') {
      return function (i) {
        for (let k = 0; k < count; k++) if (!kids[k](i)) return true;
        return false;
      };
    }
    return function (i) {
      for (let k = 0; k < count; k++) if (!kids[k](i)) return false;
      return true;
    };
  }

  /**
   * One byte per row: 1 when the row's id is in the list. Built once per list and id column. Ids
   * are compared as numbers when the id column is numeric and as text otherwise; without an id
   * column a row's id is its index.
   */
  function rowMask(spec: CoreRowFilter, n: number): Uint8Array {
    const ids = store[spec.ids];
    const mask = new Uint8Array(n);
    if (!ids) return mask;
    const cacheKey = (spec.key === null ? '' : spec.key) + '|' + n;
    if (ids.rowMask && ids.rowMaskFor === cacheKey) return ids.rowMask;
    const list = ids.data;
    const idCol = spec.key === null ? undefined : store[spec.key];
    if (spec.key === null) {
      for (let j = 0; j < list.length; j++) {
        const v = list[j];
        const r = typeof v === 'number' ? v : v === null || v === '' ? NaN : Number(v);
        if (r >= 0 && r < n && Math.floor(r) === r) mask[r] = 1;
      }
    } else if (idCol) {
      const text = idCol.kind === 's';
      const wanted = new Set<unknown>();
      for (let j = 0; j < list.length; j++) {
        const v = list[j];
        if (v === null || v === undefined) continue;
        wanted.add(text ? String(v) : typeof v === 'number' ? v : Number(v));
      }
      const data = idCol.data;
      for (let i = 0; i < n; i++) if (wanted.has(data[i])) mask[i] = 1;
    }
    ids.rowMask = mask;
    ids.rowMaskFor = cacheKey;
    return mask;
  }

  // ---------------------------------------------------------------- end advanced filter slice

  /** Stage 1: keep rows that pass every column filter and the quick filter. */
  /** The test of one filter, or of the filters a compound joins; null when its column is missing. */
  function filterPredicate(f: CoreFilter, rowCount: number): ((i: number) => boolean) | null {
    if (f.kind === 'all' || f.kind === 'any') {
      const parts: Array<(i: number) => boolean> = [];
      const list = f.parts || [];
      for (let k = 0; k < list.length; k++) {
        const part = filterPredicate(list[k], rowCount);
        if (part) parts.push(part);
      }
      if (parts.length === 0) return null;
      if (parts.length === 1) return parts[0];
      const first = parts[0];
      const second = parts[1];
      if (parts.length === 2) {
        return f.kind === 'all'
          ? function (i) {
              return first(i) && second(i);
            }
          : function (i) {
              return first(i) || second(i);
            };
      }
      const all = f.kind === 'all';
      return function (i) {
        for (let k = 0; k < parts.length; k++) if (parts[k](i) !== all) return !all;
        return all;
      };
    }
    const col = store[f.col];
    if (!col) return null;
    return f.kind === 'text'
      ? textPredicate(col, f, rowCount)
      : f.kind === 'set'
        ? setPredicate(col, f)
        : numberPredicate(col, f);
  }

  function filterStage(request: CoreRequest): Uint32Array | null {
    if (request.none) return new Uint32Array(0);
    const predicates: Array<(i: number) => boolean> = [];
    const ranked: CoreFilter[] = [];
    // Advanced filter slice: the row id list is one array lookup, so it is asked first.
    if (request.rows) {
      const mask = rowMask(request.rows, request.rowCount);
      const want = request.rows.exclude ? 0 : 1;
      predicates.push(function (i) {
        return mask[i] === want;
      });
    }
    for (let k = 0; k < request.filters.length; k++) {
      if (request.filters[k].kind === 'rank') {
        ranked.push(request.filters[k]);
        continue;
      }
      const predicate = filterPredicate(request.filters[k], request.rowCount);
      if (predicate) predicates.push(predicate);
    }
    // Advanced filter slice: after the column filters, before the quick filter (the dearest).
    if (request.adv) predicates.push(advPredicate(request.adv, request.rowCount));
    if (request.quick) {
      const cols: StoredColumn[] = [];
      for (let k = 0; k < request.quickCols.length; k++) {
        const col = store[request.quickCols[k]];
        if (col) cols.push(col);
      }
      const quick = quickPredicate(cols, request.quick, request.rowCount);
      if (quick) predicates.push(quick);
    }
    if (predicates.length === 0) return ranked.length ? rankStage(request, ranked, null) : null;
    const n = request.rowCount;
    const out = new Uint32Array(n);
    let kept = 0;
    const count = predicates.length;
    for (let i = 0; i < n; i++) {
      let pass = true;
      for (let p = 0; p < count; p++) {
        if (!predicates[p](i)) {
          pass = false;
          break;
        }
      }
      if (pass) out[kept++] = i;
    }
    const passed = out.slice(0, kept);
    return ranked.length ? rankStage(request, ranked, passed) : passed;
  }

  /**
   * The 'rank' filters (top N, bottom N), after every other filter: each finds, among `rows`
   * (null: every row), the value of the N-th largest or smallest row of its column and keeps the
   * rows on the right side of it, the ones that tie with it included. Each is decided over the
   * same rows, and a row has to pass all of them. Rows without a value never pass.
   */
  function rankStage(
    request: CoreRequest,
    ranked: CoreFilter[],
    rows: Uint32Array | null,
  ): Uint32Array {
    const n = request.rowCount;
    const count = rows ? rows.length : n;
    const tests: Array<{ keys: ArrayLike<number>; top: boolean; cut: number }> = [];
    for (let k = 0; k < ranked.length; k++) {
      const f = ranked[k];
      const col = store[f.col];
      if (!col) continue;
      // The values themselves, or exact ranks for a column of integers beyond 2^53.
      const keys = sortKeys(col, n, request.locale, 'binary');
      const values = new Float64Array(count);
      let m = 0;
      for (let j = 0; j < count; j++) {
        const v = keys[rows ? rows[j] : j];
        if (v === v) values[m++] = v;
      }
      const sorted = values.subarray(0, m).sort();
      const top = f.op === 'top';
      const wanted = Math.max(1, Math.floor(f.a as number));
      // No row has a value: NaN, which no key is on either side of.
      const cut =
        m === 0 ? NaN : top ? sorted[Math.max(0, m - wanted)] : sorted[Math.min(m, wanted) - 1];
      tests.push({ keys, top, cut });
    }
    const out = new Uint32Array(count);
    let kept = 0;
    for (let j = 0; j < count; j++) {
      const i = rows ? rows[j] : j;
      let pass = true;
      for (let t = 0; t < tests.length && pass; t++) {
        const v = tests[t].keys[i];
        pass = tests[t].top ? v >= tests[t].cut : v <= tests[t].cut;
      }
      if (pass) out[kept++] = i;
    }
    return out.slice(0, kept);
  }

  /** The comparator of a text collation. */
  function textCompare(
    collation: string,
    locale: string | undefined,
  ): (a: string, b: string) => number {
    if (collation === 'binary') {
      return function (a, b) {
        return a < b ? -1 : a > b ? 1 : 0;
      };
    }
    const options = { numeric: collation !== 'locale' };
    let collator: Intl.Collator;
    try {
      collator = new Intl.Collator(locale, options);
    } catch {
      collator = new Intl.Collator(undefined, options);
    }
    return collator.compare;
  }

  /**
   * Exact ranks of a big-integer column ('b'): per row the position of its value among the
   * column's distinct values, compared as bigint and number without rounding; NaN for empty.
   * Equal values share a rank (1 and 1n too), so the ranks serve as sort keys, as group keys and
   * as dense codes of the distinct values (`usize` of them).
   */
  function exactRanks(col: StoredColumn, rowCount: number): Float64Array {
    if (col.rank && col.rankLocale === 'exact' && col.rank.length === rowCount) return col.rank;
    const data = col.data as ArrayLike<bigint | number | null | undefined>;
    const n = Math.min(rowCount, data.length);
    const keys = new Float64Array(rowCount);
    keys.fill(NaN);
    const top = BigInt('9223372036854775808');
    // Whether every value fits a signed 64-bit integer, which a typed array sorts natively.
    let narrow = true;
    let filled = 0;
    for (let i = 0; i < n; i++) {
      const v = data[i];
      if (v === null || v === undefined || v !== v) continue;
      filled++;
      if (narrow && (typeof v !== 'bigint' || v >= top || v < -top)) narrow = false;
    }
    let distinct: ArrayLike<bigint | number>;
    let size = 0;
    if (narrow) {
      const sorted = new BigInt64Array(filled);
      let m = 0;
      for (let i = 0; i < n; i++) {
        const v = data[i];
        if (v !== null && v !== undefined) sorted[m++] = v as bigint;
      }
      sorted.sort();
      for (let j = 0; j < filled; j++) {
        if (j === 0 || sorted[j] !== sorted[j - 1]) sorted[size++] = sorted[j];
      }
      distinct = sorted;
    } else {
      const sorted: Array<bigint | number> = [];
      for (let i = 0; i < n; i++) {
        const v = data[i];
        if (v !== null && v !== undefined && v === v) sorted.push(v);
      }
      // A bigint and a number compare exactly with < and >.
      sorted.sort(function (a, b) {
        return a < b ? -1 : a > b ? 1 : 0;
      });
      for (let j = 0; j < sorted.length; j++) {
        if (j === 0 || sorted[j - 1] < sorted[j]) sorted[size++] = sorted[j];
      }
      distinct = sorted;
    }
    for (let i = 0; i < n; i++) {
      const v = data[i];
      if (v === null || v === undefined || v !== v) continue;
      let lo = 0;
      let hi = size - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (distinct[mid] < v) lo = mid + 1;
        else hi = mid;
      }
      keys[i] = lo;
    }
    col.rank = keys;
    col.rankLocale = 'exact';
    col.usize = size;
    return keys;
  }

  /**
   * The distinct strings of a text column in the order of a collation, as dictionary codes;
   * strings the collation calls equal are in code-unit order. Kept per collation: the sort keys
   * and the group keys of the column are both read off it, so sorting a column and then grouping
   * by it (or the reverse) runs the collator once.
   */
  function dictOrder(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): Uint32Array {
    const key = collation + '|' + (locale || '');
    if (col.order && col.orderLocale === key) return col.order;
    dictOf(col, rowCount, true);
    const dict = col.dict as string[];
    const sorted = dict.slice(1);
    // Code-unit order first, natively. For 'binary' that is the result; for the collations it
    // is a cheap head start, since the collator then sorts mostly ordered input with far fewer
    // comparisons, and the sort is stable, so equal strings stay in code-unit order.
    sorted.sort();
    if (collation !== 'binary') sorted.sort(textCompare(collation, locale));
    const codeOf = new Map<string, number>();
    for (let d = 1; d < dict.length; d++) codeOf.set(dict[d], d);
    const order = new Uint32Array(sorted.length);
    for (let j = 0; j < sorted.length; j++) order[j] = codeOf.get(sorted[j]) as number;
    col.order = order;
    col.orderLocale = key;
    return order;
  }

  /** Numeric sort keys for a column: the values themselves, or collation ranks for strings. */
  function sortKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 'n') return col.data as ArrayLike<number>;
    if (col.kind === 'b') return exactRanks(col, rowCount);
    const rankKey = collation + '|' + (locale || '');
    if (col.rank && col.rankLocale === rankKey) return col.rank;
    const compare = textCompare(collation, locale);
    // Rank the distinct strings, then give every row the rank of its string.
    const order = dictOrder(col, rowCount, locale, collation);
    const dict = col.dict as string[];
    const codes = col.codes as Uint32Array;
    const rankOf = new Float64Array(dict.length);
    rankOf[0] = NaN;
    // Strings the collation treats as equal share a rank, which keeps the sort stable for them.
    let rank = 0;
    for (let j = 0; j < order.length; j++) {
      if (j > 0 && (collation === 'binary' || compare(dict[order[j - 1]], dict[order[j]]) !== 0)) {
        rank++;
      }
      rankOf[order[j]] = rank;
    }
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) keys[i] = rankOf[codes[i]];
    col.rank = keys;
    col.rankLocale = rankKey;
    return keys;
  }

  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

  /**
   * Reorder `index` by one numeric key with a stable radix sort (no comparator calls): four
   * 16-bit passes over the IEEE-754 bit patterns, skipping passes in which every key agrees.
   * Empty keys (NaN) go to one end regardless of direction.
   */
  function radixPass(
    index: Uint32Array,
    key: ArrayLike<number>,
    descending: boolean,
    nullsFirst: boolean,
  ): Uint32Array {
    const n = index.length;
    const values = new Float64Array(n);
    const rows = new Uint32Array(n);
    const empties = new Uint32Array(n);
    let m = 0;
    let e = 0;
    for (let i = 0; i < n; i++) {
      const s = index[i];
      const v = key[s];
      if (v !== v) {
        empties[e++] = s;
      } else {
        // Adding zero turns -0 into +0 so both sort as the same number.
        values[m] = v + 0;
        rows[m++] = s;
      }
    }
    const bits = new Uint32Array(values.buffer);
    // Make unsigned bit patterns order like the numbers; invert them all for descending.
    for (let j = 0; j < m; j++) {
      let lo = bits[2 * j];
      let hi = bits[2 * j + 1];
      if (hi & 0x80000000) {
        hi = ~hi;
        lo = ~lo;
      } else {
        hi ^= 0x80000000;
      }
      if (descending) {
        hi = ~hi;
        lo = ~lo;
      }
      bits[2 * j] = lo;
      bits[2 * j + 1] = hi;
    }
    let order = new Uint32Array(m);
    for (let j = 0; j < m; j++) order[j] = j;
    let next = new Uint32Array(m);
    const counts = new Uint32Array(65536);
    for (let pass = 0; pass < 4 && m > 1; pass++) {
      const word = pass >> 1;
      const shift = (pass & 1) * 16;
      counts.fill(0);
      for (let j = 0; j < m; j++) counts[(bits[2 * j + word] >>> shift) & 0xffff]++;
      if (counts[(bits[word] >>> shift) & 0xffff] === m) continue;
      let sum = 0;
      for (let d = 0; d < 65536; d++) {
        const c = counts[d];
        counts[d] = sum;
        sum += c;
      }
      for (let j = 0; j < m; j++) {
        const slot = order[j];
        next[counts[(bits[2 * slot + word] >>> shift) & 0xffff]++] = slot;
      }
      const swap = order;
      order = next;
      next = swap;
    }
    const out = new Uint32Array(n);
    let o = 0;
    if (nullsFirst) for (let i = 0; i < e; i++) out[o++] = empties[i];
    for (let j = 0; j < m; j++) out[o++] = rows[order[j]];
    if (!nullsFirst) for (let i = 0; i < e; i++) out[o++] = empties[i];
    return out;
  }

  /**
   * Stage 2: order rows by the sort keys. Stable: rows that compare equal keep source order,
   * because the incoming index is ascending and every pass is stable. Several keys are applied
   * from the least to the most significant.
   */
  function sortStage(request: CoreRequest, index: Uint32Array | null): Uint32Array | null {
    const keys: Array<ArrayLike<number>> = [];
    const dirs: number[] = [];
    const nullRank: number[] = [];
    for (let k = 0; k < request.sort.length; k++) {
      const item = request.sort[k];
      const col = store[item.col];
      if (!col) continue;
      keys.push(sortKeys(col, request.rowCount, request.locale, item.collation));
      dirs.push(item.dir);
      nullRank.push(item.nullsFirst ? -1 : 1);
    }
    return orderBy(index, request.rowCount, keys, dirs, nullRank);
  }

  /** Order rows by numeric keys, the first key being the most significant. Stable. */
  function orderBy(
    index: Uint32Array | null,
    rowCount: number,
    keys: Array<ArrayLike<number>>,
    dirs: number[],
    nullRank: number[],
  ): Uint32Array | null {
    if (keys.length === 0) return index;
    let out = index;
    if (!out) {
      out = new Uint32Array(rowCount);
      for (let i = 0; i < out.length; i++) out[i] = i;
    }
    const levels = keys.length;
    if (littleEndian) {
      for (let k = levels - 1; k >= 0; k--) {
        out = radixPass(out, keys[k], dirs[k] < 0, nullRank[k] < 0);
      }
      return out;
    }
    out.sort(function (a, b) {
      for (let k = 0; k < levels; k++) {
        const x = keys[k][a];
        const y = keys[k][b];
        if (x === y) continue;
        const xEmpty = x !== x;
        const yEmpty = y !== y;
        if (xEmpty && yEmpty) continue;
        if (xEmpty || yEmpty) return xEmpty ? nullRank[k] : -nullRank[k];
        return x < y ? -dirs[k] : dirs[k];
      }
      return a - b;
    });
    return out;
  }

  /**
   * Column menus slice: distinct values of one key column with their row counts, the `limit` most
   * frequent first (ties in ascending value order, so the result is deterministic). With
   * `options.req` only rows passing those filters are counted; with `options.search` only values
   * whose text contains it are returned; `options.keep` names values that are returned whatever
   * their rank (see `CoreDistinctOptions`).
   */
  function distinctValues(
    colId: string,
    rowCount: number,
    limit: number,
    options?: CoreDistinctOptions,
  ): CoreDistinct {
    const col = store[colId];
    const values: Array<string | number> = [];
    const counts: number[] = [];
    const first: number[] = [];
    let blanks = 0;
    const slots = new Map<string | number, number>();
    const text = !!col && col.kind === 's';
    const n = col ? Math.min(rowCount, col.data.length) : 0;
    if (col) {
      const data = col.data;
      const rows = options && options.req ? filterStage(options.req) : null;
      const total = rows ? rows.length : n;
      for (let k = 0; k < total; k++) {
        const i = rows ? rows[k] : k;
        if (i >= n) continue;
        let v = data[i] as string | number | null | undefined;
        if (text) {
          if (v === null || v === undefined || v === '') {
            blanks++;
            continue;
          }
        } else {
          if (v !== v) {
            blanks++;
            continue;
          }
          // Adding zero turns -0 into +0 so both count as the same number.
          v = (v as number) + 0;
        }
        const slot = slots.get(v as string | number);
        if (slot === undefined) {
          slots.set(v as string | number, values.length);
          values.push(v as string | number);
          counts.push(1);
          first.push(i);
        } else {
          counts[slot]++;
        }
      }
      // Values to keep that no counted row holds: listed with a count of 0 when some other row
      // of the column holds them (found in one pass that stops at the last one).
      if (rows && options && options.keep && options.keep.length > 0) {
        const missing = new Set<string | number>();
        for (let k = 0; k < options.keep.length; k++) {
          const key = options.keep[k];
          if (!slots.has(key)) missing.add(key);
        }
        for (let i = 0; i < n && missing.size > 0; i++) {
          let v = data[i] as string | number | null | undefined;
          if (v === null || v === undefined || v !== v) continue;
          if (!text) v = (v as number) + 0;
          if (!missing.has(v as string | number)) continue;
          missing.delete(v as string | number);
          slots.set(v as string | number, values.length);
          values.push(v as string | number);
          counts.push(0);
          first.push(i);
        }
      }
    }
    const order: number[] = [];
    const needle = options && options.search ? options.search : '';
    const date = !!col && col.type === 'date';
    for (let j = 0; j < values.length; j++) {
      if (needle) {
        const v = values[j];
        // Text as it is; a number by its digits; a date by its ISO 8601 text.
        let shown: string;
        if (text) shown = (v as string).toLowerCase();
        else if (date && Math.abs(v as number) <= 8.64e15) {
          shown = new Date(v as number).toISOString().toLowerCase();
          if (shown.slice(10) === 't00:00:00.000z') shown = shown.slice(0, 10);
        } else shown = String(v).toLowerCase();
        if (shown.indexOf(needle) < 0) continue;
      } else if (counts[j] === 0) {
        // Kept values without a counted row are added after the ranking.
        continue;
      }
      order.push(j);
    }
    order.sort(function (a, b) {
      if (counts[a] !== counts[b]) return counts[b] - counts[a];
      return values[a] < values[b] ? -1 : values[a] > values[b] ? 1 : 0;
    });
    const total = order.length;
    const keep = Math.max(0, Math.min(total, limit));
    const out: CoreDistinct = {
      values: [],
      counts: [],
      first: [],
      blanks: blanks,
      distinct: total,
      more: total - keep,
    };
    const taken = new Set<number>();
    for (let j = 0; j < keep; j++) {
      taken.add(order[j]);
      out.values.push(values[order[j]]);
      out.counts.push(counts[order[j]]);
      out.first.push(first[order[j]]);
    }
    if (!needle && options && options.keep) {
      for (let k = 0; k < options.keep.length; k++) {
        const slot = slots.get(options.keep[k]);
        if (slot === undefined || taken.has(slot)) continue;
        taken.add(slot);
        out.values.push(values[slot]);
        out.counts.push(counts[slot]);
        out.first.push(first[slot]);
        // A kept value that was counted is no longer one of the values left out.
        if (counts[slot] > 0) out.more--;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- calculated columns slice
  //
  // A formula arrives as a JSON tree (see internal/formula.ts) and is turned into nested closures
  // once per column; the closures read key columns and are called once per row. Values are
  // numbers, strings, booleans and null (blank). A row that cannot be computed sets `calcError`
  // (1 division by zero, 2 a value of the wrong kind, 3 a number that is not finite) instead of
  // throwing or allocating. A reference to a row of a calculated column that is in error sets
  // `calcCarried` as well: that is the error of the row then (4), whatever else goes wrong in
  // it, so that a row shows the same marker wherever the cell in error is read.

  let calcError = 0;
  let calcCarried = 0;
  /** While a tree is compiled: the codes of the columns it reads, and the row of the first. */
  let calcErrs: Array<ArrayLike<number> | null> | undefined;
  let calcFrom = 0;
  // Written so that a long run of digits is read once: `\d+\.?\d*` can split one in every
  // place, which takes time with the square of its length when the text is not a number.
  const CALC_NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
  const CALC_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
  const CALC_DAY = 86400000;
  const CALC_MAX_TEXT = 32767;
  /** What a cell of text takes besides its characters (`CELL_TEXT` of formula-cost.ts). */
  const CALC_CELL_TEXT = 16;
  /**
   * Text that takes two bytes a character in memory (`plainText` of formula-cost.ts says the
   * opposite). For text stored narrow the engine answers without reading it.
   */
  const CALC_WIDE = /[\u0100-\uffff]/;
  /** A piece of at least this many characters is cut from text without being copied. */
  const CALC_SHARED = 13;

  function calcNumber(v: unknown): number {
    if (typeof v === 'number') return v;
    if (v === null) return 0;
    if (v === true) return 1;
    if (v === false) return 0;
    const text = (v as string).trim();
    if (CALC_NUMERIC.test(text)) return Number(text);
    calcError = 2;
    return 0;
  }

  function calcText(v: unknown): string {
    if (typeof v === 'string') return v;
    return v === null ? '' : String(v);
  }

  function calcBool(v: unknown): boolean {
    if (v === true || v === false) return v;
    if (v === null) return false;
    if (typeof v === 'number') return v !== 0;
    // (Only short text can say yes or no, and no text gets shorter in small letters: long
    // text is not read.)
    const trimmed = (v as string).trim();
    const text = trimmed.length > 5 ? '' : trimmed.toLowerCase();
    if (text === 'true') return true;
    if (text === 'false') return false;
    calcError = 2;
    return false;
  }

  /** Epoch milliseconds of a date value: a number is one already, text must be ISO 8601. */
  function calcDate(v: unknown): number {
    let t = NaN;
    if (typeof v === 'number') t = v;
    else if (typeof v === 'string' && CALC_DATE.test(v)) t = Date.parse(v);
    if (t !== t || t > 8.64e15 || t < -8.64e15) {
      calcError = 2;
      return 0;
    }
    return t;
  }

  /**
   * A piece of text as text of its own. A piece that is cut from a longer text shares that
   * text's characters and keeps all of them alive: a short piece of long text made in passing
   * would hold the long text for as long as the piece is kept. Joined to one more character and
   * cut again, the characters of the piece are copied, and the copy is all that is kept.
   */
  function calcOwn(piece: string): string {
    return piece.length < CALC_SHARED ? piece : (piece + '\u0000').slice(0, -1);
  }

  function calcCapped(text: string): string {
    if (text.length > CALC_MAX_TEXT) {
      calcError = 2;
      return '';
    }
    return text;
  }

  /** Whole number towards zero. */
  function calcTrunc(x: number): number {
    return x < 0 ? Math.ceil(x) : Math.floor(x);
  }

  /** Half away from zero, on the value as 15 significant digits show it. */
  function calcRound(x: number, d: number): number {
    const digits = d < -15 ? -15 : d > 15 ? 15 : calcTrunc(d);
    const scale = Math.pow(10, digits);
    const a = Math.abs(x) * scale;
    const r = (a < 1e14 ? Math.round(a + a * 1e-15) : Math.round(a)) / scale;
    return x < 0 && r !== 0 ? -r : r;
  }

  /** Year (part 0), month (1) or day of the month (2) of an instant, in UTC. */
  function calcCivil(ms: number, part: number): number {
    const z = Math.floor(ms / CALC_DAY) + 719468;
    const era = Math.floor(z / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor(
      (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
    );
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    if (part === 2) return doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp < 10 ? mp + 3 : mp - 9;
    return part === 1 ? m : yoe + era * 400 + (m <= 2 ? 1 : 0);
  }

  /** -1, 0 or 1. A blank compares as the empty value of the other side; kinds order number, text, boolean. */
  function calcCompare(a: unknown, b: unknown): number {
    if (a === null) {
      if (b === null) return 0;
      a = typeof b === 'number' ? 0 : typeof b === 'string' ? '' : false;
    } else if (b === null) {
      b = typeof a === 'number' ? 0 : typeof a === 'string' ? '' : false;
    }
    const ka = typeof a === 'number' ? 0 : typeof a === 'string' ? 1 : 2;
    const kb = typeof b === 'number' ? 0 : typeof b === 'string' ? 1 : 2;
    if (ka !== kb) return ka < kb ? -1 : 1;
    if (ka === 1) {
      const x = (a as string).toLowerCase();
      const y = (b as string).toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    }
    const x = Number(a);
    const y = Number(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  type CalcFn = (i: number) => unknown;

  function calcFunction(name: string, args: CalcFn[]): CalcFn {
    const a = args[0];
    const b = args[1];
    const c = args[2];
    const count = args.length;
    switch (name) {
      case 'ROUND':
        return function (i) {
          const x = calcNumber(a(i));
          return calcRound(x, b ? calcNumber(b(i)) : 0);
        };
      case 'FLOOR':
        return function (i) {
          return Math.floor(calcNumber(a(i)));
        };
      case 'CEIL':
        return function (i) {
          const r = Math.ceil(calcNumber(a(i)));
          return r === 0 ? 0 : r;
        };
      case 'ABS':
        return function (i) {
          return Math.abs(calcNumber(a(i)));
        };
      case 'MIN':
      case 'MAX': {
        const max = name === 'MAX';
        return function (i) {
          let best = 0;
          let any = false;
          for (let k = 0; k < count; k++) {
            const v = args[k](i);
            if (v === null) continue;
            const x = calcNumber(v);
            if (!any || (max ? x > best : x < best)) best = x;
            any = true;
          }
          return best;
        };
      }
      case 'IF':
        return function (i) {
          return calcBool(a(i)) ? (calcError ? null : b(i)) : calcError || !c ? null : c(i);
        };
      case 'COALESCE':
        return function (i) {
          for (let k = 0; k < count; k++) {
            const v = args[k](i);
            if (v !== null && v !== '') return v;
          }
          return null;
        };
      case 'LEN':
        return function (i) {
          return calcText(a(i)).length;
        };
      case 'LOWER':
        return function (i) {
          return calcText(a(i)).toLowerCase();
        };
      case 'UPPER':
        return function (i) {
          return calcText(a(i)).toUpperCase();
        };
      case 'TRIM':
        return function (i) {
          return calcText(a(i)).trim().replace(/ {2,}/g, ' ');
        };
      case 'CONCAT':
        return function (i) {
          const parts: string[] = [];
          let length = 0;
          for (let k = 0; k < count; k++) {
            const part = calcText(args[k](i));
            length += part.length;
            if (length > CALC_MAX_TEXT) {
              calcError = 2;
              return '';
            }
            parts.push(part);
          }
          return parts.join('');
        };
      case 'LEFT':
      case 'RIGHT': {
        const left = name === 'LEFT';
        return function (i) {
          const text = calcText(a(i));
          const n = b ? calcTrunc(calcNumber(b(i))) : 1;
          if (n < 0 || n !== n) {
            calcError = 2;
            return null;
          }
          if (n >= text.length) return text;
          return calcOwn(left ? text.slice(0, n) : n === 0 ? '' : text.slice(-n));
        };
      }
      case 'MID':
        return function (i) {
          const text = calcText(a(i));
          const start = calcTrunc(calcNumber(b(i)));
          const n = calcTrunc(calcNumber(c(i)));
          if (start < 1 || n < 0 || start !== start || n !== n) {
            calcError = 2;
            return null;
          }
          if (start === 1 && n >= text.length) return text;
          return calcOwn(text.slice(start - 1, start - 1 + n));
        };
      case 'YEAR':
      case 'MONTH':
      case 'DAY': {
        const part = name === 'YEAR' ? 0 : name === 'MONTH' ? 1 : 2;
        return function (i) {
          const v = a(i);
          if (v === null || v === '') return null;
          const t = calcDate(v);
          return calcError ? null : calcCivil(t, part);
        };
      }
      case 'DATEDIFF':
        return function (i) {
          const from = a(i);
          const to = b(i);
          if (from === null || to === null || from === '' || to === '') return null;
          const t1 = calcDate(from);
          const t2 = calcDate(to);
          const unit = c ? calcText(c(i)).trim().toLowerCase() : 'day';
          if (calcError) return null;
          let size = 0;
          switch (unit) {
            case 'second':
              size = 1000;
              break;
            case 'minute':
              size = 60000;
              break;
            case 'hour':
              size = 3600000;
              break;
            case 'day':
              size = CALC_DAY;
              break;
            case 'week':
              size = 7 * CALC_DAY;
              break;
            case 'month':
            case 'year':
              break;
            default:
              calcError = 2;
              return null;
          }
          if (size) {
            const whole = calcTrunc((t2 - t1) / size);
            return whole === 0 ? 0 : whole;
          }
          // Whole calendar months, in UTC: a month is complete once the day and time of the
          // month are reached again.
          let months =
            (calcCivil(t2, 0) - calcCivil(t1, 0)) * 12 + (calcCivil(t2, 1) - calcCivil(t1, 1));
          const r1 =
            (calcCivil(t1, 2) - 1) * CALC_DAY + (t1 - Math.floor(t1 / CALC_DAY) * CALC_DAY);
          const r2 =
            (calcCivil(t2, 2) - 1) * CALC_DAY + (t2 - Math.floor(t2 / CALC_DAY) * CALC_DAY);
          if (months > 0 && r2 < r1) months--;
          else if (months < 0 && r2 > r1) months++;
          const whole = unit === 'year' ? calcTrunc(months / 12) : months;
          return whole === 0 ? 0 : whole;
        };
      case 'ISBLANK':
        return function (i) {
          const v = a(i);
          return v === null || v === '';
        };
      default:
        return function () {
          calcError = 2;
          return null;
        };
    }
  }

  function calcCompile(node: CoreCalcNode, cols: Array<StoredColumn | undefined>): CalcFn {
    const invalid: CalcFn = function () {
      calcError = 2;
      return null;
    };
    if (!Array.isArray(node)) return invalid;
    const tag = node[0];
    if (tag === 'n' || tag === 's' || tag === 'b') {
      const value = node[1];
      return function () {
        return value;
      };
    }
    if (tag === 'r') {
      const col = cols[node[1] as number];
      if (!col) return invalid;
      const data = col.data as ArrayLike<unknown>;
      const read: CalcFn =
        col.kind === 's'
          ? function (i) {
              const v = data[i];
              return v === undefined || v === '' ? null : v;
            }
          : col.type === 'boolean'
            ? function (i) {
                const v = data[i] as number;
                return v !== v ? null : v === 1;
              }
            : function (i) {
                const v = data[i] as number;
                return v !== v ? null : v;
              };
      // A calculated column with rows in error: such a row has no value to read.
      const errs = calcErrs ? calcErrs[node[1] as number] : null;
      if (!errs) return read;
      const from = calcFrom;
      return function (i) {
        if (errs[i - from]) {
          calcError = 4;
          calcCarried = 1;
          return null;
        }
        return read(i);
      };
    }
    if (tag === 'f') {
      const list = node[2] as CoreCalcNode[];
      const args: CalcFn[] = [];
      for (let k = 0; k < list.length; k++) args.push(calcCompile(list[k], cols));
      return calcFunction(node[1] as string, args);
    }
    if (tag === 'u' || tag === 'p' || tag === '!') {
      const a = calcCompile(node[1] as CoreCalcNode, cols);
      if (tag === '!') {
        return function (i) {
          return !calcBool(a(i));
        };
      }
      const negate = tag === 'u';
      return function (i) {
        const x = calcNumber(a(i));
        return negate && x !== 0 ? -x : x;
      };
    }
    if (tag === '&' || tag === '|') {
      const a = calcCompile(node[1] as CoreCalcNode, cols);
      const b = calcCompile(node[2] as CoreCalcNode, cols);
      // The right side is not evaluated when the left side decides.
      return tag === '&'
        ? function (i) {
            return calcBool(a(i)) && calcBool(b(i));
          }
        : function (i) {
            return calcBool(a(i)) || (calcError === 0 && calcBool(b(i)));
          };
    }
    if (tag !== 'o') return invalid;
    const a = calcCompile(node[2] as CoreCalcNode, cols);
    const b = calcCompile(node[3] as CoreCalcNode, cols);
    const finite = function (r: number): number | null {
      // NaN and the infinities are the only numbers for which r - r is not 0.
      if (r - r !== 0) {
        if (calcError === 0) calcError = 3;
        return null;
      }
      return r === 0 ? 0 : r;
    };
    switch (node[1]) {
      case '+':
        return function (i) {
          return finite(calcNumber(a(i)) + calcNumber(b(i)));
        };
      case '-':
        return function (i) {
          return finite(calcNumber(a(i)) - calcNumber(b(i)));
        };
      case '*':
        return function (i) {
          return finite(calcNumber(a(i)) * calcNumber(b(i)));
        };
      case '/':
        return function (i) {
          const x = calcNumber(a(i));
          const y = calcNumber(b(i));
          if (y === 0) {
            if (calcError === 0) calcError = 1;
            return null;
          }
          return finite(x / y);
        };
      case '%':
        return function (i) {
          const x = calcNumber(a(i));
          const y = calcNumber(b(i));
          if (y === 0) {
            if (calcError === 0) calcError = 1;
            return null;
          }
          // The sign of the divisor, as in spreadsheets.
          return finite(x - y * Math.floor(x / y));
        };
      case '^':
        return function (i) {
          return finite(Math.pow(calcNumber(a(i)), calcNumber(b(i))));
        };
      case '=':
        return function (i) {
          return calcCompare(a(i), b(i)) === 0;
        };
      case '<>':
        return function (i) {
          return calcCompare(a(i), b(i)) !== 0;
        };
      case '<':
        return function (i) {
          return calcCompare(a(i), b(i)) < 0;
        };
      case '<=':
        return function (i) {
          return calcCompare(a(i), b(i)) <= 0;
        };
      case '>':
        return function (i) {
          return calcCompare(a(i), b(i)) > 0;
        };
      case '>=':
        return function (i) {
          return calcCompare(a(i), b(i)) >= 0;
        };
      default:
        return invalid;
    }
  }

  /**
   * Compute a calculated column from the stored key columns it reads: for rows 0..rowCount, or
   * for the rows `from`..`to` of them (the result then starts at `from`).
   */
  function calc(spec: CoreCalc): CoreCalcResult {
    const from = spec.from === undefined ? 0 : spec.from;
    const to = spec.to === undefined ? spec.rowCount : spec.to;
    const n = to - from;
    const cols: Array<StoredColumn | undefined> = [];
    for (let k = 0; k < spec.deps.length; k++) cols.push(store[spec.deps[k]]);
    calcErrs = spec.errs;
    calcFrom = from;
    const run = calcCompile(spec.ast, cols);
    calcErrs = undefined;
    const type = spec.type;
    const result: CoreCalcResult = { data: [], codes: null };
    const fail = function (i: number) {
      if (!result.codes) result.codes = new Uint8Array(n);
      result.codes[i - from] = calcError;
    };
    if (type === 'text') {
      const out: Array<string | null> = [];
      const cap = spec.cap === undefined ? Infinity : spec.cap;
      let size = 0;
      for (let i = from; i < to; i++) {
        calcError = 0;
        calcCarried = 0;
        const v = run(i);
        let text: string | null = null;
        if (calcError === 0 && v !== null) {
          text = calcCapped(calcText(v));
          if (text === '') text = null;
        }
        if (calcCarried) calcError = 4;
        if (calcError) fail(i);
        else if (text !== null) {
          size += (CALC_WIDE.test(text) ? 2 * text.length : text.length) + CALC_CELL_TEXT;
          // More text than a page should hold: the caller refuses the column.
          if (size > cap) throw new Error('calc-text-cap');
        }
        out.push(calcError ? null : text);
      }
      result.data = out;
      result.size = size;
      return result;
    }
    const out = new Float64Array(n);
    for (let i = from; i < to; i++) {
      calcError = 0;
      calcCarried = 0;
      const v = run(i);
      let r = NaN;
      if (calcError === 0 && v !== null && v !== '') {
        r =
          type === 'boolean'
            ? calcBool(v)
              ? 1
              : 0
            : type === 'date'
              ? calcDate(v)
              : calcNumber(v);
        if (calcError === 0 && r - r !== 0) calcError = 3;
      }
      if (calcCarried) calcError = 4;
      if (calcError) {
        r = NaN;
        fail(i);
      }
      out[i - from] = r;
    }
    result.data = out;
    return result;
  }

  /** Text rows as two buffers (`CorePackedText`): nothing for the page's engine to collect. */
  function packText(rows: ArrayLike<string | null>): CorePackedText {
    const n = rows.length;
    const ends = new Uint32Array(n);
    let size = 0;
    for (let k = 0; k < n; k++) {
      const text = rows[k];
      if (text) {
        if (CALC_WIDE.test(text)) {
          size += (size & 1) + 2 * text.length;
          ends[k] = size + 0x80000000;
        } else {
          size += text.length;
          ends[k] = size;
        }
      } else ends[k] = size;
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (let k = 0; k < n; k++) {
      const text = rows[k];
      if (!text) continue;
      const length = text.length;
      if (ends[k] >= 0x80000000) {
        at += at & 1;
        for (let j = 0; j < length; j++) {
          const unit = text.charCodeAt(j);
          bytes[at++] = unit & 255;
          bytes[at++] = unit >> 8;
        }
      } else {
        for (let j = 0; j < length; j++) bytes[at++] = text.charCodeAt(j);
      }
    }
    return { ends: ends, bytes: bytes };
  }

  /** The rows of a `CorePackedText`, as text again. */
  function unpackText(packed: CorePackedText): Array<string | null> {
    const ends = packed.ends;
    const bytes = packed.bytes;
    const out: Array<string | null> = [];
    const units: number[] = [];
    let at = 0;
    for (let k = 0; k < ends.length; k++) {
      const end = ends[k] & 0x7fffffff;
      if (end === at) {
        out.push(null);
        continue;
      }
      const wide = ends[k] >= 0x80000000;
      let text = '';
      let p = wide ? at + (at & 1) : at;
      while (p < end) {
        units.length = 0;
        if (wide) {
          for (; units.length < 4096 && p < end; p += 2) units.push(bytes[p] | (bytes[p + 1] << 8));
        } else {
          for (; units.length < 4096 && p < end; p++) units.push(bytes[p]);
        }
        text += String.fromCharCode.apply(null, units);
      }
      out.push(text);
      at = end;
    }
    return out;
  }

  // ---------------------------------------------------------------- end calculated columns slice

  // ---------------------------------------------------------------- charts slice

  /**
   * The rows of a chart reduced to categories: rows with the same key in the category column are
   * one category, in the order asked for, and each series is one aggregate over a category's
   * rows, computed by the kernels the group rows use (`aggregate`), so a chart shows the numbers
   * a grouping by the same column would. Every category is computed before the list is cut to
   * `limit`; `total` says how many there were.
   */
  function chartValues(spec: CoreChartRequest): CoreChart {
    // The aggregation kernels are a part (`pipeline-aggregate.ts`), which the charts feature
    // registers.
    const aggregate = env.aggregate;
    if (!aggregate) throw new Error('ae-grid: the aggregate part of the pipeline is not loaded');
    const col = store[spec.cat];
    const n = col ? Math.min(spec.rowCount, col.data.length) : 0;
    let rows = spec.rows;
    if (!rows && spec.req) {
      rows = filterStage(spec.req);
      if (spec.req.sort.length > 0) rows = sortStage(spec.req, rows);
    }
    // Cross-filtering: the rows that pass the category column's own filter.
    let marked: Uint8Array | null = null;
    if (spec.mark) {
      const own = filterStage(spec.mark);
      if (own) {
        marked = new Uint8Array(n);
        for (let k = 0; k < own.length; k++) if (own[k] < n) marked[own[k]] = 1;
      }
    }
    const passed: number[] = [];
    if (!rows) {
      const from = Math.max(0, Math.min(n, spec.from));
      const to = Math.max(from, Math.min(n, spec.to));
      rows = new Uint32Array(to - from);
      for (let i = 0; i < rows.length; i++) rows[i] = from + i;
    }
    const R = col ? rows.length : 0;
    // Dense codes of the keys: 0 (or NaN) is the empty key.
    let codes: ArrayLike<number> | null = null;
    let size = 0;
    if (col && col.kind === 'b') {
      codes = exactRanks(col, n);
      size = (col.usize || 0) + 1;
    } else if (col) {
      dictOf(col, n, true);
      codes = col.codes as Uint32Array;
      size = (col.dict as unknown[]).length;
    }
    const big = !!col && col.kind === 'b';
    const slotOf = new Int32Array(size + 1).fill(-1);
    const slots = new Uint32Array(R);
    const firstRow: number[] = [];
    const count: number[] = [];
    let blankSlot = -1;
    let valid = 0;
    const SKIP = 0xffffffff;
    for (let k = 0; k < R; k++) {
      const i = rows[k];
      if (i >= n) {
        slots[k] = SKIP;
        continue;
      }
      let c = (codes as ArrayLike<number>)[i];
      // Exact ranks start at 0 and are NaN for empty; dictionary codes are 0 for empty.
      if (big) c = c !== c ? 0 : c + 1;
      let s = slotOf[c];
      if (s < 0) {
        s = firstRow.length;
        slotOf[c] = s;
        firstRow.push(i);
        count.push(0);
        passed.push(0);
        if (c === 0) blankSlot = s;
      }
      count[s]++;
      if (!marked || marked[i] === 1) passed[s]++;
      slots[k] = s;
      valid++;
    }
    const K = firstRow.length;
    const start = new Uint32Array(K);
    const span = new Uint32Array(K);
    let at = 0;
    for (let s = 0; s < K; s++) {
      start[s] = at;
      span[s] = count[s];
      at += count[s];
    }
    const next = start.slice();
    const ordered = new Uint32Array(valid);
    for (let k = 0; k < R; k++) if (slots[k] !== SKIP) ordered[next[slots[k]]++] = rows[k];
    const nodes: CoreNodes = {
      nodeCount: K,
      level: new Uint8Array(K),
      start: start,
      span: span,
      rows: ordered,
      rowCount: valid,
      sourceCount: n,
      locale: spec.locale,
    };
    const all: Float64Array[] = [];
    for (let a = 0; a < spec.aggs.length; a++) {
      const result = aggregate(spec.aggs[a], 0, nodes);
      const raw = result.values;
      const out = new Float64Array(K);
      const from = store[spec.aggs[a].col];
      for (let s = 0; s < K; s++) {
        const v = raw[s];
        if (result.kind === 'num') out[s] = v as number;
        else if (result.kind === 'big') out[s] = v === null || v === undefined ? NaN : Number(v);
        else {
          // min, max, first and last name the row that holds the value.
          const held = (v as number) >= 0 && from ? (from.data[v as number] as unknown) : null;
          out[s] = typeof held === 'number' || typeof held === 'bigint' ? Number(held) : NaN;
        }
      }
      all.push(out);
    }
    const order: number[] = [];
    for (let s = 0; s < K; s++) order.push(s);
    if (spec.order === 'category' && col) {
      const data = col.data as ArrayLike<unknown>;
      const compare = textCompare(spec.collation, spec.locale);
      const text = col.kind === 's';
      order.sort(function (a, b) {
        // The empty key last.
        if (a === blankSlot || b === blankSlot) return a === b ? 0 : a === blankSlot ? 1 : -1;
        const x = data[firstRow[a]];
        const y = data[firstRow[b]];
        if (text) return compare(x as string, y as string) || a - b;
        return (x as number) < (y as number) ? -1 : (x as number) > (y as number) ? 1 : a - b;
      });
    } else if ((spec.order === 'value' || spec.order === 'valueAsc') && all.length > 0) {
      const by = all[0];
      const sign = spec.order === 'value' ? -1 : 1;
      order.sort(function (a, b) {
        const x = by[a];
        const y = by[b];
        // Categories without a value last, whatever the direction.
        if (x !== x || y !== y) return x !== x && y !== y ? a - b : x !== x ? 1 : -1;
        return x < y ? -sign : x > y ? sign : a - b;
      });
    }
    const keep = Math.max(0, Math.min(K, spec.limit));
    const result: CoreChart = {
      first: new Uint32Array(keep),
      counts: new Uint32Array(keep),
      values: [],
      total: K,
      rows: valid,
      blank: -1,
    };
    for (let a = 0; a < all.length; a++) result.values.push(new Float64Array(keep));
    const passing = spec.mark ? new Uint32Array(keep) : null;
    if (passing) result.passing = passing;
    for (let j = 0; j < keep; j++) {
      const s = order[j];
      result.first[j] = firstRow[s];
      result.counts[j] = count[s];
      if (passing) passing[j] = passed[s];
      if (s === blankSlot) result.blank = j;
      for (let a = 0; a < all.length; a++) result.values[a][j] = all[a][s];
    }
    return result;
  }

  // ---------------------------------------------------------------- end charts slice

  const env: CoreEnv = {
    store: store,
    sql: sql,
    littleEndian: littleEndian,
    numAt: numAt,
    exactRanks: exactRanks,
    dictOrder: dictOrder,
    sortKeys: sortKeys,
    radixPass: radixPass,
    orderBy: orderBy,
    sortStage: sortStage,
  };
  if (parts) for (let p = 0; p < parts.length; p++) parts[p](env);

  return {
    calc: calc,
    packText: packText,
    unpackText: unpackText,
    chart: chartValues,
    distinct: distinctValues,
    setColumn: function (id, column) {
      store[id] = column;
    },
    appendColumn: function (id, rowCount, at, rows, kind) {
      let col = store[id];
      if (!col || at === 0) {
        col =
          kind === 'b'
            ? { kind: 'b', type: 'number', data: [] }
            : { kind: 's', type: 'text', data: [] };
        store[id] = col;
      }
      // Parts arrive in order, so the column grows to `rowCount` without ever having holes.
      const data = col.data as unknown[];
      for (let j = 0; j < rows.length && at + j < rowCount; j++) data[at + j] = rows[j];
    },
    reset: function () {
      store = Object.create(null);
      env.store = store;
    },
    run: function (request) {
      if (sql !== !!request.sqlEmpty) {
        // Empty values: what was derived from the keys under the other rule (dictionaries,
        // ranks, group codes) is void; the keys themselves are the same.
        sql = !!request.sqlEmpty;
        env.sql = sql;
        for (const id in store) {
          const col = store[id];
          store[id] = { kind: col.kind, type: col.type, data: col.data };
        }
      }
      const index = filterStage(request);
      // Pivot slice: pivoting takes precedence over tree data and grouping.
      // (These stages are parts; see `CorePart`. Looked up once per run.)
      if (request.pivot && env.pivot) return env.pivot(request, index);
      if (request.tree && env.tree) return env.tree(request, index);
      if (request.group && env.group) return env.group(request, index);
      return { index: sortStage(request, index) };
    },
    // Cell editing: edited cells change keys in place. Everything derived from the keys (ranks,
    // the dictionary, lower-cased text, quick-filter text, group codes, tree parents) is dropped
    // with the old entry and rebuilt by the next run that needs it.
    patch: function (id, indices, values) {
      const col = store[id];
      if (!col) return;
      const data = col.data as unknown[];
      for (let k = 0; k < indices.length; k++) data[indices[k]] = values[k];
      store[id] = { kind: col.kind, type: col.type, data: col.data };
    },
    drop: function (id) {
      delete store[id];
    },
  };
}

/** Source of the Worker that hosts `pipelineCore` with these parts. */
export function workerSource(parts: readonly CorePart[] = []): string {
  return (
    'var core=(' +
    pipelineCore.toString() +
    ')([' +
    parts.map((part) => '(' + part.toString() + ')').join(',') +
    ']);onmessage=function(e){var m=e.data;' +
    'if(m.t==="col")core.setColumn(m.id,m.col);' +
    // Calculated columns slice: text of a calculated column comes back as it went, in buffers
    // (`p`), with the rows that read otherwise (`w`: a row and its text, in turns).
    'else if(m.t==="part"){var o=m.rows;if(m.p){o=core.unpackText(m.p);' +
    'for(var e=0;e<m.w.length;e+=2)o[m.w[e]]=m.w[e+1]}core.appendColumn(m.id,m.n,m.at,o,m.k)}' +
    'else if(m.t==="reset")core.reset();' +
    'else if(m.t==="patch")core.patch(m.id,m.i,m.v);' +
    'else if(m.t==="drop")core.drop(m.id);' +
    'else if(m.t==="run"){try{var r=core.run(m.req),g=r.groups,t=r.index?[r.index.buffer]:[];' +
    // Grouping slice: the group tree travels as transferred typed arrays.
    'if(g){t.push(g.level.buffer,g.start.buffer,g.count.buffer,g.parent.buffer,g.size.buffer,' +
    'g.childCount.buffer,g.pos.buffer);for(var i=0;i<g.aggs.length;i++){' +
    'var v=g.aggs[i].values;if(v.buffer)t.push(v.buffer)}}' +
    // Pivot slice: the pivot result travels the same way.
    'var p=r.pivot;if(p){t.push(p.level.buffer,p.count.buffer,p.firstRow.buffer,p.parent.buffer,' +
    'p.size.buffer,p.childCount.buffer,p.pos.buffer,p.comboRow.buffer,p.cellStart.buffer,' +
    'p.cellCombo.buffer);for(var j=0;j<p.cells.length;j++){var c=p.cells[j].values;' +
    'if(c.buffer)t.push(c.buffer)}for(var k=0;k<p.totals.length;k++){var u=p.totals[k].values;' +
    'if(u.buffer)t.push(u.buffer)}}' +
    'postMessage({id:m.id,index:r.index,groups:g,pivot:p},t)}' +
    'catch(err){postMessage({id:m.id,error:String(err)})}}' +
    // Calculated columns slice: the rows asked for of a column (`from`..`to`) go back under the
    // id of the request; numbers are transferred. The page asks for a stretch of rows at a
    // time, so a sort or filter asked for meanwhile is answered between two stretches.
    // Text goes back in two buffers (`pack`), not as a string a row.
    'else if(m.t==="calc"){try{var q=core.calc(m.spec),u=q.data,k=q.codes,x=[];' +
    'if(u.buffer)x.push(u.buffer);else if(m.pack){u=core.packText(u);x.push(u.ends.buffer,u.bytes.buffer)}' +
    'if(k)x.push(k.buffer);postMessage({c:m.id,data:u,codes:k,size:q.size},x)}' +
    'catch(err){postMessage({c:m.id,error:String(err)})}}' +
    // Column menus slice: distinct values for the set filter, answered under their own ids.
    'else if(m.t==="distinct"){try{postMessage({d:m.id,res:core.distinct(m.col,m.n,m.limit,m.o)})}' +
    'catch(err){postMessage({d:m.id,error:String(err)})}}' +
    // Charts slice: the values of a chart, answered under their own ids and transferred.
    'else if(m.t==="chart"){try{var x=core.chart(m.spec),b=[x.first.buffer,x.counts.buffer];' +
    'for(var z=0;z<x.values.length;z++)b.push(x.values[z].buffer);postMessage({h:m.id,chart:x},b)}' +
    'catch(err){postMessage({h:m.id,error:String(err)})}}};'
  );
}
