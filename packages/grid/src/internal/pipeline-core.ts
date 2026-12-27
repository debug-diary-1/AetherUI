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
 * Grouping slice: when the request has `group`, `groupStage` replaces `sortStage`. It orders rows by
 * the group keys and then the sort keys, finds the group boundaries, computes the aggregates and
 * returns the group tree as flat typed arrays next to the index.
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

export function pipelineCore(): PipelineCore {
  type StoredColumn = KeyColumn & {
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
  type TextBlocks = { size: number; texts: string[]; ends: Uint32Array[] };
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

  // ---------------------------------------------------------------- grouping slice

  /**
   * Numeric group keys: two rows are in the same group exactly when their keys are equal (or both
   * empty). Numbers are their own keys. Strings get a rank that is unique per distinct string, in
   * collation order with ties broken by code units, because strings a collation calls equal
   * ("01" and "1" under numeric ordering) are still different groups.
   */
  function groupKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 'b') return exactRanks(col, rowCount);
    if (col.kind !== 's') return col.data as ArrayLike<number>;
    const rankKey = collation + '|' + (locale || '');
    if (col.urank && col.urankLocale === rankKey) return col.urank;
    // The position of each distinct string in the collation's order, ties in code-unit order:
    // the same order the sort keys are made from, so the collator has run already when the
    // column was sorted before.
    const order = dictOrder(col, rowCount, locale, collation);
    const codes = col.codes as Uint32Array;
    const rankOf = new Float64Array(order.length + 1);
    rankOf[0] = NaN;
    for (let j = 0; j < order.length; j++) rankOf[order[j]] = j;
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) keys[i] = rankOf[codes[i]];
    col.urank = keys;
    col.urankLocale = rankKey;
    col.usize = order.length;
    return keys;
  }

  /** Number of distinct codes of the column `distinctCodes` was last called for. */
  let codeSize = 0;

  /** Dense codes 0..codeSize-1 of a column's distinct values, NaN for empty. */
  function distinctCodes(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 's') {
      const ranks = groupKeys(col, rowCount, locale, collation);
      codeSize = col.usize || 0;
      return ranks;
    }
    if (col.kind === 'b') {
      // Exact ranks are dense codes of the distinct values already.
      const ranks = exactRanks(col, rowCount);
      codeSize = col.usize || 0;
      return ranks;
    }
    if (col.groupCodes) {
      codeSize = col.groupCodeSize || 0;
      return col.groupCodes;
    }
    const data = col.data as ArrayLike<number>;
    const ids = new Map<number, number>();
    const codes = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      const v = data[i];
      if (v !== v) {
        codes[i] = NaN;
        continue;
      }
      let id = ids.get(v);
      if (id === undefined) {
        id = ids.size;
        ids.set(v, id);
      }
      codes[i] = id;
    }
    col.groupCodes = codes;
    col.groupCodeSize = ids.size;
    codeSize = ids.size;
    return codes;
  }

  /** Non-overlapping partial sums of the exact summation, smallest magnitude first. */
  const partials = new Float64Array(128);
  /** Number of non-empty values the last summation saw. */
  let seen = 0;
  /**
   * The last sum is beyond the range of a double although no value is infinite; `beyondMean`
   * is then the exact mean of the values, which may well be in range.
   */
  let beyond = false;
  let beyondMean = NaN;

  // Sums near the largest double. Two partial sums of 2^1023 or more add up to Infinity, and
  // from then on the partials hold Infinity and NaN, never cancel, and grow by one with every
  // value: a sum of n such values took n * n steps. From the first value or partial sum of 2^1022
  // or more, the summation therefore goes on in a form that cannot overflow: every double is a
  // whole number of 2^-1074, so the values are added as integers, in one slot per exponent, and
  // the slots are folded into one BigInt at the end. That is exact for any values and any number
  // of them, and it is linear.
  const WIDE = 4.49423283715579e307; // 2^1022
  const wideFloat = new Float64Array(1);
  const wideWords = new Uint32Array(wideFloat.buffer);
  wideFloat[0] = 1;
  /** Which of the two words holds sign and exponent (it depends on the byte order). */
  const wideTop = wideWords[1] === 0x3ff00000 ? 1 : 0;
  const wideLow = 1 - wideTop;
  /** Per exponent: the sum of the upper 21 and of the lower 32 bits of the significands. */
  let wideHi: Float64Array | null = null;
  let wideLo: Float64Array | null = null;
  let wideMark: Uint8Array | null = null;
  /** The exponents that hold something, in the order they were first used. */
  let wideUsed: Int32Array | null = null;
  let wideCount = 0;
  /** Values added since the slots were folded: a slot stays exact for 2^20 of them. */
  let wideHeld = 0;
  /** The folded slots, in units of 2^-1074. */
  let wideTotal = BigInt(0);
  const wideWord = BigInt(4294967296);

  function wideAdd(x: number): void {
    const hi = wideHi as Float64Array;
    const lo = wideLo as Float64Array;
    wideFloat[0] = x;
    const word = wideWords[wideTop];
    let e = (word >>> 20) & 0x7ff;
    let top = word & 0xfffff;
    // A subnormal has the exponent of the smallest normal number and no leading one.
    if (e === 0) e = 1;
    else top += 0x100000;
    if ((wideMark as Uint8Array)[e] === 0) {
      (wideMark as Uint8Array)[e] = 1;
      (wideUsed as Int32Array)[wideCount++] = e;
    }
    if (word >>> 31 !== 0) {
      hi[e] -= top;
      lo[e] -= wideWords[wideLow];
    } else {
      hi[e] += top;
      lo[e] += wideWords[wideLow];
    }
    if (++wideHeld === 1048576) wideFold();
  }

  function wideFold(): void {
    const hi = wideHi as Float64Array;
    const lo = wideLo as Float64Array;
    const used = wideUsed as Int32Array;
    const none = BigInt(0);
    for (let i = 0; i < wideCount; i++) {
      const e = used[i];
      const part = BigInt(hi[e]) * wideWord + BigInt(lo[e]);
      if (part !== none) wideTotal += part << BigInt(e - 1);
      hi[e] = 0;
      lo[e] = 0;
      (wideMark as Uint8Array)[e] = 0;
    }
    wideCount = 0;
    wideHeld = 0;
  }

  /** 2^k as a double, written bit by bit so that it is exact down to the smallest one. */
  function widePower(k: number): number {
    if (k > 1023) return Infinity;
    if (k >= -1022) {
      wideWords[wideTop] = (k + 1023) << 20;
      wideWords[wideLow] = 0;
    } else {
      const bit = k + 1074;
      wideWords[wideTop] = bit >= 32 ? 1 << (bit - 32) : 0;
      wideWords[wideLow] = bit >= 32 ? 0 : (1 << bit) >>> 0;
    }
    return wideFloat[0];
  }

  /**
   * `magnitude * 2^scale` (and a little more when `sticky`), rounded once to the nearest double,
   * ties to even: Infinity from 2^1024 - 2^970 on, as IEEE 754 rounds.
   */
  function wideRound(magnitude: bigint, scale: number, sticky: boolean): number {
    if (magnitude === BigInt(0)) return 0;
    // 53 bits are kept, fewer where the result is subnormal.
    let shift = magnitude.toString(2).length - 53;
    if (shift < -1074 - scale) shift = -1074 - scale;
    if (shift <= 0) return Number(magnitude) * widePower(scale);
    const one = BigInt(1);
    const by = BigInt(shift);
    let top = magnitude >> by;
    const rest = magnitude - (top << by);
    const half = one << BigInt(shift - 1);
    if (rest > half || (rest === half && (sticky || (top & one) === one))) top += one;
    return Number(top) * widePower(scale + shift);
  }

  /**
   * The summation of `exactSum`, continued without overflow: the `np` partial sums so far and
   * the values of `rows[at..to)`.
   */
  function wideSum(
    data: ArrayLike<number>,
    rows: Uint32Array,
    at: number,
    to: number,
    np: number,
    infinite: number,
    count: number,
  ): number {
    if (!wideHi) {
      wideHi = new Float64Array(2048);
      wideLo = new Float64Array(2048);
      wideMark = new Uint8Array(2048);
      wideUsed = new Int32Array(2048);
    }
    wideTotal = BigInt(0);
    for (let j = 0; j < np; j++) wideAdd(partials[j]);
    for (let i = at; i < to; i++) {
      const x = data[rows[i]];
      if (x !== x) continue;
      count++;
      if (x === Infinity || x === -Infinity) infinite += x;
      else wideAdd(x);
    }
    wideFold();
    const total = wideTotal;
    wideTotal = BigInt(0);
    seen = count;
    // Infinity, -Infinity, or NaN when both occur.
    if (infinite !== 0) return infinite;
    const negative = total < BigInt(0);
    const magnitude = negative ? -total : total;
    const sum = wideRound(magnitude, -1074, false);
    if (sum === Infinity) {
      // The sum has no double; the mean of the same values has one.
      const scaled = magnitude << BigInt(64);
      const n = BigInt(count);
      const quotient = scaled / n;
      const mean = wideRound(quotient, -1138, quotient * n !== scaled);
      beyond = true;
      beyondMean = negative ? -mean : mean;
    }
    return negative ? -sum : sum;
  }

  /**
   * The exact sum of the non-empty values of `rows[from..to)`, rounded once to a double
   * (Shewchuk's algorithm, as in Python's `math.fsum`). The result does not depend on row order.
   * A sum beyond the range of a double is Infinity or -Infinity, as that rounding gives; partial
   * sums beyond the range do not matter (`wideSum`).
   */
  function exactSum(data: ArrayLike<number>, rows: Uint32Array, from: number, to: number): number {
    let np = 0;
    let infinite = 0;
    let count = 0;
    beyond = false;
    for (let i = from; i < to; i++) {
      let x = data[rows[i]];
      if (x !== x) continue;
      if (x === Infinity || x === -Infinity) {
        count++;
        infinite += x;
        continue;
      }
      // Below 2^1022 neither this addition nor the rounding at the end can overflow.
      if (x >= WIDE || x <= -WIDE) return wideSum(data, rows, i, to, np, infinite, count);
      count++;
      let k = 0;
      for (let j = 0; j < np; j++) {
        let y = partials[j];
        if (Math.abs(x) < Math.abs(y)) {
          const t = x;
          x = y;
          y = t;
        }
        const hi = x + y;
        const lo = y - (hi - x);
        if (lo !== 0) partials[k++] = lo;
        x = hi;
      }
      partials[k] = x;
      np = k + 1;
      // The largest partial sum is the last one.
      if (x >= WIDE || x <= -WIDE) return wideSum(data, rows, i + 1, to, np, infinite, count);
    }
    seen = count;
    // Infinity, -Infinity, or NaN when both occur.
    if (infinite !== 0) return infinite;
    if (np === 0) return 0;
    let p = np - 1;
    let hi = partials[p];
    let lo = 0;
    while (p > 0) {
      const x = hi;
      const y = partials[--p];
      hi = x + y;
      lo = y - (hi - x);
      if (lo !== 0) break;
    }
    // Round half to even across the remaining partials.
    if (p > 0 && ((lo < 0 && partials[p - 1] < 0) || (lo > 0 && partials[p - 1] > 0))) {
      const y = lo * 2;
      const x = hi + y;
      if (y === x - hi) hi = x;
    }
    return hi;
  }

  /** Exact sum of a big-integer column's values: a bigint while every value is an integer. */
  function bigSum(
    data: ArrayLike<bigint | number | null>,
    rows: Uint32Array,
    from: number,
    to: number,
  ): bigint | number {
    let whole = BigInt(0);
    let rest = 0;
    let inexact = false;
    let count = 0;
    for (let i = from; i < to; i++) {
      const v = data[rows[i]];
      if (v === null || v === undefined) continue;
      if (typeof v === 'bigint') {
        whole += v;
        count++;
      } else if (v === v) {
        count++;
        if (Number.isInteger(v)) {
          whole += BigInt(v);
        } else {
          rest += v;
          inexact = true;
        }
      }
    }
    seen = count;
    return inexact ? Number(whole) + rest : whole;
  }

  interface Nodes {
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

  /**
   * One aggregate for every group node of level `only` (or of every level plus the grand total
   * when `only` is -1). Each node's value is computed from its own rows, so nothing is rolled up
   * from rounded intermediate results.
   */
  function aggregate(agg: CoreAggregate, only: number, x: Nodes): CoreAggValues {
    const G = x.nodeCount;
    const rows = x.rows;
    const col = store[agg.col];
    const fn = agg.fn;
    if (col && col.kind === 'b' && (fn === 'sum' || fn === 'avg')) {
      const data = col.data as ArrayLike<bigint | number | null>;
      const big: Array<bigint | number | null> = [];
      for (let g = 0; g <= G; g++) big.push(null);
      const one = function (from: number, to: number): bigint | number | null {
        const sum = bigSum(data, rows, from, to);
        if (fn === 'sum') return (agg.blank || sql) && seen === 0 ? null : sum;
        return seen === 0 ? null : Number(sum) / seen;
      };
      for (let g = 0; g < G; g++) {
        if (only < 0 || x.level[g] === only) big[g] = one(x.start[g], x.start[g] + x.span[g]);
      }
      if (only < 0) big[G] = one(0, x.rowCount);
      return { kind: 'big', values: big };
    }
    const byRow = fn === 'min' || fn === 'max' || fn === 'first' || fn === 'last';
    const out = new Float64Array(G + 1);
    out.fill(byRow ? -1 : NaN);
    const result: CoreAggValues = { kind: byRow ? 'row' : 'num', values: out };
    if (!col) return result;
    const text = col.kind === 's';
    const data = col.data as ArrayLike<unknown>;
    const filled = function (row: number): boolean {
      const v = data[row];
      return text ? v !== null && v !== undefined && (sql || v !== '') : v === v && v !== null;
    };
    let kernel: (from: number, to: number) => number;
    if (fn === 'sum' || fn === 'avg') {
      if (text) return result;
      const numbers = data as ArrayLike<number>;
      kernel =
        fn === 'sum'
          ? function (from, to) {
              const sum = exactSum(numbers, rows, from, to);
              // Empty values: SQL's SUM over no values is NULL, not 0 (and so in a pivot cell).
              return (agg.blank || sql) && seen === 0 ? NaN : sum;
            }
          : function (from, to) {
              const sum = exactSum(numbers, rows, from, to);
              if (seen === 0) return NaN;
              // A sum that overflowed although every value is finite still has a mean.
              return beyond ? beyondMean : sum / seen;
            };
    } else if (fn === 'count') {
      kernel = function (from, to) {
        let count = 0;
        for (let i = from; i < to; i++) if (filled(rows[i])) count++;
        return count;
      };
    } else if (fn === 'countDistinct') {
      const codes = distinctCodes(col, x.sourceCount, x.locale, agg.collation);
      const stamp = new Int32Array(codeSize);
      let tick = 0;
      kernel = function (from, to) {
        tick++;
        let count = 0;
        for (let i = from; i < to; i++) {
          const code = codes[rows[i]];
          if (code === code && stamp[code] !== tick) {
            stamp[code] = tick;
            count++;
          }
        }
        return count;
      };
    } else if (fn === 'min' || fn === 'max') {
      const keys = sortKeys(col, x.sourceCount, x.locale, agg.collation);
      const sign = fn === 'min' ? 1 : -1;
      kernel = function (from, to) {
        let best = -1;
        let bestKey = 0;
        for (let i = from; i < to; i++) {
          const row = rows[i];
          const key = keys[row] * sign;
          if (key !== key) continue;
          // Ties keep the first row in display order.
          if (best < 0 || key < bestKey) {
            best = row;
            bestKey = key;
          }
        }
        return best;
      };
    } else if (fn === 'first') {
      kernel = function (from, to) {
        for (let i = from; i < to; i++) if (filled(rows[i])) return rows[i];
        return -1;
      };
    } else if (fn === 'last') {
      kernel = function (from, to) {
        for (let i = to - 1; i >= from; i--) if (filled(rows[i])) return rows[i];
        return -1;
      };
    } else {
      return result;
    }
    for (let g = 0; g < G; g++) {
      if (only < 0 || x.level[g] === only) out[g] = kernel(x.start[g], x.start[g] + x.span[g]);
    }
    if (only < 0) out[G] = kernel(0, x.rowCount);
    return result;
  }

  /** Parent, subtree size, child count and sibling position of every node, from the levels in pre-order. */
  function deriveTree(level: Uint8Array, G: number) {
    const parent = new Int32Array(G);
    const size = new Uint32Array(G);
    const childCount = new Uint32Array(G);
    const pos = new Uint32Array(G);
    const open: number[] = [];
    let top = 0;
    for (let g = 0; g < G; g++) {
      const k = level[g];
      const p = k === 0 ? -1 : open[k - 1];
      parent[g] = p;
      open[k] = g;
      pos[g] = p < 0 ? ++top : ++childCount[p];
    }
    for (let g = G - 1; g >= 0; g--) {
      size[g]++;
      if (parent[g] >= 0) size[parent[g]] += size[g];
    }
    return { parent: parent, size: size, childCount: childCount, pos: pos, top: top };
  }

  /**
   * Quick slice: the rows that stay when levels keep only their first `limit` groups. `rows` is
   * in group order (by key); the answer keeps that order. Levels are limited from the outermost
   * in, each over the rows the levels before it left. A level's groups are ranked by what orders
   * the level (key, count or aggregate, in its direction); equal values keep key order and
   * groups without a value come last. With `limitLevel` there is one ranking for all groups of
   * the level, otherwise one under each parent.
   */
  function limitGroups(
    request: CoreRequest,
    input: Uint32Array,
    keys: Array<ArrayLike<number>>,
  ): Uint32Array {
    const spec = request.group as CoreGroupRequest;
    const n = request.rowCount;
    const L = spec.levels.length;
    let rows = input;
    for (let k = 0; k < L; k++) {
      const item = spec.levels[k];
      const limit = item.limit || 0;
      const m = rows.length;
      if (limit < 1 || m === 0) continue;
      // The groups of levels 0..k over the rows that are left, in order.
      let G = 0;
      const first = new Uint8Array(m);
      for (let i = 0; i < m; i++) {
        let d = k + 1;
        if (i === 0) {
          d = 0;
        } else {
          const a = rows[i - 1];
          const b = rows[i];
          for (let j = 0; j <= k; j++) {
            const x = keys[j][a];
            const y = keys[j][b];
            if (x !== y && (x === x || y === y)) {
              d = j;
              break;
            }
          }
        }
        first[i] = d;
        G += k + 1 - d;
      }
      const level = new Uint8Array(G);
      const start = new Uint32Array(G);
      const count = new Uint32Array(G);
      const open: number[] = [];
      let g = 0;
      for (let i = 0; i < m; i++) {
        for (let j = first[i]; j <= k; j++) {
          if (i > 0) count[open[j]] = i - start[open[j]];
          level[g] = j;
          start[g] = i;
          open[j] = g;
          g++;
        }
      }
      for (let j = 0; j <= k; j++) count[open[j]] = m - start[open[j]];
      // The nodes of level k, and what ranks them.
      const mine: number[] = [];
      for (let c = 0; c < G; c++) if (level[c] === k) mine.push(c);
      const scoped = !item.limitLevel && k > 0;
      if (mine.length <= limit && !scoped) continue;
      const value = new Float64Array(G);
      let ranked = false;
      if (item.order === 'count') {
        for (let c = 0; c < G; c++) value[c] = count[c];
        ranked = true;
      } else if (item.order === 'agg' && spec.aggs[item.agg]) {
        const agg = spec.aggs[item.agg];
        const result = aggregate(agg, k, {
          nodeCount: G,
          level: level,
          start: start,
          span: count,
          rows: rows,
          rowCount: m,
          sourceCount: n,
          locale: request.locale,
        });
        const values = result.values;
        const col = store[agg.col];
        const rank =
          result.kind === 'row' && col ? sortKeys(col, n, request.locale, agg.collation) : null;
        for (let c = 0; c < G; c++) {
          if (level[c] !== k) continue;
          const v = values[c];
          if (result.kind === 'row')
            value[c] = rank && (v as number) >= 0 ? rank[v as number] : NaN;
          else value[c] = v === null ? NaN : Number(v);
        }
        ranked = true;
      }
      const dir = item.dir;
      const compare = function (a: number, b: number): number {
        const x = value[a];
        const y = value[b];
        if (x !== x || y !== y) return x !== x && y !== y ? a - b : x !== x ? 1 : -1;
        return x === y ? a - b : x < y ? -dir : dir;
      };
      const keep = new Uint8Array(G);
      let kept = 0;
      const take = function (from: number, to: number): void {
        let list = mine;
        let at = from;
        if (ranked && to - from > limit) {
          // In key order the nodes are in rank order already; otherwise a copy is ranked.
          list = mine.slice(from, to).sort(compare);
          at = 0;
        }
        for (let j = 0; j < to - from && j < limit; j++) {
          keep[list[at + j]] = 1;
          kept += count[list[at + j]];
        }
      };
      if (!scoped) take(0, mine.length);
      else {
        // One ranking under each parent: the nodes of level k between two nodes of a level above.
        let from = 0;
        for (let j = 1; j <= mine.length; j++) {
          if (j === mine.length || mine[j] !== mine[j - 1] + 1) {
            take(from, j);
            from = j;
          }
        }
      }
      if (kept === m) continue;
      const next = new Uint32Array(kept);
      let cursor = 0;
      for (let j = 0; j < mine.length; j++) {
        const c = mine[j];
        if (!keep[c]) continue;
        next.set(rows.subarray(start[c], start[c] + count[c]), cursor);
        cursor += count[c];
      }
      rows = next;
    }
    return rows;
  }

  /**
   * Stage 2 when grouping: order rows by the group keys and then the sort keys, find the groups,
   * order sibling groups by count or by an aggregate where asked, and compute the aggregates.
   */
  function groupStage(request: CoreRequest, filtered: Uint32Array | null): CoreResult {
    const spec = request.group as CoreGroupRequest;
    const n = request.rowCount;
    const L = spec.levels.length;
    const keys: Array<ArrayLike<number>> = [];
    const dirs: number[] = [];
    const nullRank: number[] = [];
    const levelCols: Record<string, boolean> = Object.create(null);
    let reorder = false;
    for (let k = 0; k < L; k++) {
      const item = spec.levels[k];
      const col = store[item.col];
      let key: ArrayLike<number>;
      if (col) {
        key = groupKeys(col, n, request.locale, item.collation);
      } else {
        const none = new Float64Array(n);
        none.fill(NaN);
        key = none;
      }
      levelCols[item.col] = true;
      keys.push(key);
      // A level ordered by count or aggregate is first laid out by key, which also breaks ties.
      const byKey = item.order === 'key';
      if (!byKey) reorder = true;
      dirs.push(byKey ? item.dir : 1);
      nullRank.push(byKey && item.nullsFirst ? -1 : 1);
    }
    for (let k = 0; k < request.sort.length; k++) {
      const item = request.sort[k];
      const col = store[item.col];
      // Sorting by a grouped column only orders the groups, which the level already does.
      if (!col || levelCols[item.col]) continue;
      keys.push(sortKeys(col, n, request.locale, item.collation));
      dirs.push(item.dir);
      nullRank.push(item.nullsFirst ? -1 : 1);
    }
    const ordered = orderBy(filtered, n, keys, dirs, nullRank);
    let m = ordered ? ordered.length : n;
    let rows: Uint32Array;
    if (ordered) {
      rows = ordered;
    } else {
      // No grouping, sorting or filtering: the aggregates still walk every row.
      rows = new Uint32Array(m);
      for (let i = 0; i < m; i++) rows[i] = i;
    }
    // Quick slice: levels that keep only their first groups drop the rows of the others here.
    for (let k = 0; k < L; k++) {
      if ((spec.levels[k].limit || 0) > 0) {
        rows = limitGroups(request, rows, keys);
        m = rows.length;
        break;
      }
    }

    // Group boundaries: `first[i]` is the outermost level at which row i starts a new group.
    let G = 0;
    let level = new Uint8Array(0);
    let start = new Uint32Array(0);
    let count = new Uint32Array(0);
    if (L > 0) {
      const first = new Uint8Array(m);
      for (let i = 0; i < m; i++) {
        let d = L;
        if (i === 0) {
          d = 0;
        } else {
          const a = rows[i - 1];
          const b = rows[i];
          for (let k = 0; k < L; k++) {
            const x = keys[k][a];
            const y = keys[k][b];
            if (x !== y && (x === x || y === y)) {
              d = k;
              break;
            }
          }
        }
        first[i] = d;
        G += L - d;
      }
      level = new Uint8Array(G);
      start = new Uint32Array(G);
      count = new Uint32Array(G);
      const open: number[] = [];
      let g = 0;
      for (let i = 0; i < m; i++) {
        const d = first[i];
        for (let k = d; k < L; k++) {
          if (i > 0) count[open[k]] = i - start[open[k]];
          level[g] = k;
          start[g] = i;
          open[k] = g;
          g++;
        }
      }
      if (m > 0) for (let k = 0; k < L; k++) count[open[k]] = m - start[open[k]];
    }
    let tree = deriveTree(level, G);
    const nodes = function (): Nodes {
      return {
        nodeCount: G,
        level: level,
        start: start,
        span: count,
        rows: rows,
        rowCount: m,
        sourceCount: n,
        locale: request.locale,
      };
    };

    if (reorder && G > 1) {
      // The value that orders each node among its siblings.
      const value = new Float64Array(G);
      const sorted: boolean[] = [];
      for (let k = 0; k < L; k++) {
        const item = spec.levels[k];
        sorted.push(false);
        if (item.order === 'key') continue;
        if (item.order === 'count') {
          for (let g = 0; g < G; g++) if (level[g] === k) value[g] = count[g];
          sorted[k] = true;
          continue;
        }
        const agg = spec.aggs[item.agg];
        if (!agg) continue;
        const result = aggregate(agg, k, nodes());
        const values = result.values;
        const col = store[agg.col];
        const rank =
          result.kind === 'row' && col ? sortKeys(col, n, request.locale, agg.collation) : null;
        for (let g = 0; g < G; g++) {
          if (level[g] !== k) continue;
          const v = values[g];
          if (result.kind === 'row')
            value[g] = rank && (v as number) >= 0 ? rank[v as number] : NaN;
          else value[g] = v === null ? NaN : Number(v);
        }
        sorted[k] = true;
      }
      const size = tree.size;
      const sequence = new Uint32Array(G);
      let next = 0;
      const emit = function (from: number, to: number, k: number): void {
        const kids: number[] = [];
        for (let c = from; c < to; c += size[c]) kids.push(c);
        if (sorted[k]) {
          const dir = spec.levels[k].dir;
          kids.sort(function (a, b) {
            const x = value[a];
            const y = value[b];
            // Groups without a value go last in both directions; ties keep key order.
            if (x !== x || y !== y) return x !== x && y !== y ? a - b : x !== x ? 1 : -1;
            return x === y ? a - b : x < y ? -dir : dir;
          });
        }
        for (let j = 0; j < kids.length; j++) {
          const c = kids[j];
          sequence[next++] = c;
          if (k < L - 1) emit(c + 1, c + size[c], k + 1);
        }
      };
      emit(0, G, 0);
      const newLevel = new Uint8Array(G);
      const newStart = new Uint32Array(G);
      const newCount = new Uint32Array(G);
      const newRows = new Uint32Array(m);
      let cursor = 0;
      for (let j = 0; j < G; j++) {
        const g = sequence[j];
        newLevel[j] = level[g];
        newCount[j] = count[g];
        newStart[j] = cursor;
        if (level[g] === L - 1) {
          newRows.set(rows.subarray(start[g], start[g] + count[g]), cursor);
          cursor += count[g];
        }
      }
      level = newLevel;
      start = newStart;
      count = newCount;
      rows = newRows;
      tree = deriveTree(level, G);
    }

    const aggs: CoreAggValues[] = [];
    const all = nodes();
    for (let a = 0; a < spec.aggs.length; a++) aggs.push(aggregate(spec.aggs[a], -1, all));
    return {
      index: ordered || L > 0 ? rows : null,
      groups: {
        depth: L,
        nodeCount: G,
        topCount: tree.top,
        level: level,
        start: start,
        count: count,
        parent: tree.parent,
        size: tree.size,
        childCount: tree.childCount,
        pos: tree.pos,
        aggs: aggs,
      },
    };
  }

  /**
   * Tree data: the source index of every row's parent row, -1 for rows without one. A parent id
   * that names no row, or the row itself, makes the row a root, and so does the link that would
   * close a cycle.
   */
  function treeParents(request: CoreRequest): Int32Array {
    const spec = request.tree as CoreTreeRequest;
    const n = request.rowCount;
    const col = store[spec.parent];
    const cacheKey = spec.path ? '\u001fpath' : spec.id === null ? '' : spec.id;
    if (col && col.parents && col.parentsFor === cacheKey && col.parents.length === n) {
      return col.parents;
    }
    const parents = new Int32Array(n);
    parents.fill(-1);
    if (!col) return parents;
    // Links that cannot be followed are cut (the row becomes a root) and counted.
    const issues: CoreTreeIssues = {
      missing: 0,
      missingRows: [],
      self: 0,
      selfRows: [],
      cycle: 0,
      cycleRows: [],
    };
    const LISTED = 100;
    const ids = spec.id === null ? null : store[spec.id];
    if (spec.path) {
      // Aggregates slice: rows name their own path. The first row with a path owns it.
      const paths = col.data as ArrayLike<string | null>;
      const rowOf = new Map<string, number>();
      for (let i = 0; i < n; i++) {
        const path = paths[i];
        if (typeof path === 'string' && path !== '' && !rowOf.has(path)) rowOf.set(path, i);
      }
      for (let i = 0; i < n; i++) {
        const path = paths[i];
        if (typeof path !== 'string') continue;
        for (
          let cut = path.lastIndexOf('\u001f');
          cut > 0;
          cut = path.lastIndexOf('\u001f', cut - 1)
        ) {
          const p = rowOf.get(path.slice(0, cut));
          if (p !== undefined && p !== i) {
            parents[i] = p;
            break;
          }
        }
      }
    } else if (!ids) {
      // A row's id is its index.
      for (let i = 0; i < n; i++) {
        const p = numAt(col, i);
        if (p !== p) continue;
        if (p === i) {
          if (issues.self++ < LISTED) issues.selfRows.push(i);
        } else if (p >= 0 && p < n && Math.floor(p) === p) {
          parents[i] = p;
        } else if (issues.missing++ < LISTED) {
          issues.missingRows.push(i);
        }
      }
    } else {
      const rowOf = new Map<unknown, number>();
      const idData = ids.data;
      const idText = ids.kind === 's';
      for (let i = 0; i < n; i++) {
        const id = idData[i];
        if (idText ? id === null || id === undefined || id === '' : id !== id) continue;
        if (!rowOf.has(id)) rowOf.set(id, i);
      }
      const data = col.data;
      const text = col.kind === 's';
      for (let i = 0; i < n; i++) {
        const id = data[i];
        if (text ? id === null || id === undefined || id === '' : id !== id) continue;
        const p = rowOf.get(id);
        if (p === undefined) {
          if (issues.missing++ < LISTED) issues.missingRows.push(i);
        } else if (p === i) {
          if (issues.self++ < LISTED) issues.selfRows.push(i);
        } else {
          parents[i] = p;
        }
      }
    }
    // Break cycles: walk up from every row; a link back into the path being walked is cut.
    const state = new Uint8Array(n);
    const path = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      if (state[i]) continue;
      let length = 0;
      let r = i;
      while (r >= 0 && state[r] === 0) {
        state[r] = 1;
        path[length++] = r;
        r = parents[r];
      }
      if (r >= 0 && state[r] === 1) {
        parents[path[length - 1]] = -1;
        if (issues.cycle++ < LISTED) issues.cycleRows.push(path[length - 1]);
      }
      for (let j = 0; j < length; j++) state[path[j]] = 2;
    }
    col.treeIssues = issues;
    col.parents = parents;
    col.parentsFor = cacheKey;
    return parents;
  }

  /**
   * Stage 2 for tree data: keep the rows that pass the filters and their ancestors, order siblings
   * by the sort, and lay the rows out in pre-order (a row, then its children).
   */
  function treeStage(request: CoreRequest, filtered: Uint32Array | null): CoreResult {
    const n = request.rowCount;
    const parents = treeParents(request);
    let kept: Uint32Array | null = null;
    let m = n;
    if (filtered) {
      const keep = new Uint8Array(n);
      m = 0;
      for (let j = 0; j < filtered.length; j++) {
        let r = filtered[j];
        while (r >= 0 && !keep[r]) {
          keep[r] = 1;
          m++;
          r = parents[r];
        }
      }
      kept = new Uint32Array(m);
      let k = 0;
      for (let i = 0; i < n; i++) if (keep[i]) kept[k++] = i;
    }
    const sorted = sortStage(request, kept);
    // Children of every row, in sorted order. Slot n holds the roots.
    const offset = new Uint32Array(n + 2);
    for (let j = 0; j < m; j++) {
      const p = parents[sorted ? sorted[j] : j];
      offset[(p < 0 ? n : p) + 1]++;
    }
    for (let i = 0; i <= n; i++) offset[i + 1] += offset[i];
    const fill = offset.slice(0, n + 1);
    const list = new Uint32Array(m);
    for (let j = 0; j < m; j++) {
      const r = sorted ? sorted[j] : j;
      const p = parents[r];
      list[fill[p < 0 ? n : p]++] = r;
    }
    const index = new Uint32Array(m);
    const level = new Uint8Array(m);
    const parent = new Int32Array(m);
    const size = new Uint32Array(m);
    const childCount = new Uint32Array(m);
    const pos = new Uint32Array(m);
    // Depth-first with an explicit stack of positions in `list`, and the node that pushed them.
    const stack = new Uint32Array(m);
    const stackParent = new Int32Array(m);
    let top = 0;
    for (let k = offset[n + 1]; k > offset[n]; k--) {
      stack[top] = k - 1;
      stackParent[top++] = -1;
    }
    let q = 0;
    let depth = 0;
    while (top > 0) {
      const k = stack[--top];
      const from = stackParent[top];
      const r = list[k];
      index[q] = r;
      parent[q] = from;
      level[q] = from < 0 ? 0 : level[from] < 255 ? level[from] + 1 : 255;
      if (level[q] >= depth) depth = level[q] + 1;
      pos[q] = k - offset[from < 0 ? n : index[from]] + 1;
      childCount[q] = offset[r + 1] - offset[r];
      for (let c = offset[r + 1]; c > offset[r]; c--) {
        stack[top] = c - 1;
        stackParent[top++] = q;
      }
      q++;
    }
    for (let g = m - 1; g >= 0; g--) {
      size[g]++;
      if (parent[g] >= 0) size[parent[g]] += size[g];
    }
    // Aggregates slice: roll-ups. In pre-order the subtree of node g is the rows g .. g+size[g],
    // so every row with children is aggregated from its own rows by the exact kernels (nothing is
    // merged from rounded parts). The work is the sum of the subtree sizes: rows x depth. A tree
    // deep enough to make that excessive gets no roll-ups rather than a long wait.
    const treeSpec = request.tree as CoreTreeRequest;
    let aggs: CoreAggValues[] = [];
    if (treeSpec.aggs && treeSpec.aggs.length > 0 && m > 0) {
      const span = new Uint32Array(m);
      const starts = new Uint32Array(m);
      let work = 0;
      for (let g = 0; g < m; g++) {
        starts[g] = g;
        if (childCount[g] > 0) {
          span[g] = size[g];
          work += size[g];
        }
      }
      if (work <= 64 * m + 1000000) {
        const nodes = {
          nodeCount: m,
          level: level,
          start: starts,
          span: span,
          rows: index,
          rowCount: m,
          sourceCount: n,
          locale: request.locale,
        };
        aggs = treeSpec.aggs.map(function (agg) {
          return aggregate(agg, -1, nodes);
        });
      }
    }
    return {
      index: index,
      groups: {
        tree: true,
        depth: depth,
        nodeCount: m,
        topCount: offset[n + 1] - offset[n],
        level: level,
        start: new Uint32Array(0),
        count: new Uint32Array(0),
        parent: parent,
        size: size,
        childCount: childCount,
        pos: pos,
        aggs: aggs,
        issues: store[(request.tree as CoreTreeRequest).parent]
          ? store[(request.tree as CoreTreeRequest).parent].treeIssues
          : undefined,
      },
    };
  }

  // ---------------------------------------------------------------- end grouping slice

  // ---------------------------------------------------------------- pivot slice

  /** Whether the key a key column holds for `row` is the wanted one (null = empty). */
  function sameKey(
    col: StoredColumn | undefined,
    row: number,
    want: string | number | null | undefined,
  ): boolean {
    if (want === undefined) return false;
    if (!col) return want === null;
    const v = col.data[row] as unknown;
    if (col.kind === 'b') {
      // Exact values (integers beyond 2^53 among them): 1, 1n and "1" name the same key.
      if (v === null || v === undefined || v !== v) return want === null;
      if (want === null) return false;
      const whole = (x: unknown): bigint | null => {
        if (typeof x === 'bigint') return x;
        if (typeof x === 'number') return Number.isInteger(x) ? BigInt(x) : null;
        if (typeof x === 'string' && /^-?\d+$/.test(x)) return BigInt(x);
        return null;
      };
      const a = whole(v);
      const b = whole(want);
      return a !== null && b !== null ? a === b : Number(v) === Number(want);
    }
    if (col.kind === 's') {
      return v === null || v === undefined || v === '' ? want === null : v === want;
    }
    if (v !== v) return want === null;
    return v === want;
  }

  /**
   * Stage 2 when pivoting: group the filtered rows by the row keys (as the group stage does), find
   * the combinations of pivot-column keys, and compute every value for every (row group,
   * combination) that has rows. For each level the rows are ordered by (group, combination), so a
   * cell is a contiguous range and goes through the same exact kernels as a group aggregate;
   * nothing is rolled up, and the row totals and the grand total are computed from their own rows.
   */
  function pivotStage(request: CoreRequest, filtered: Uint32Array | null): CoreResult {
    const spec = request.pivot as CorePivotRequest;
    const n = request.rowCount;
    const L = spec.rows.length;
    const P = spec.cols.length;
    const V = spec.values.length;
    const NONE = 0xffffffff;
    const keys: Array<ArrayLike<number>> = [];
    const dirs: number[] = [];
    const nullRank: number[] = [];
    for (let k = 0; k < L; k++) {
      const item = spec.rows[k];
      const col = store[item.col];
      let key: ArrayLike<number>;
      if (col) {
        key = groupKeys(col, n, request.locale, item.collation);
      } else {
        const none = new Float64Array(n);
        none.fill(NaN);
        key = none;
      }
      keys.push(key);
      dirs.push(item.dir);
      nullRank.push(item.nullsFirst ? -1 : 1);
    }
    const ordered = orderBy(filtered, n, keys, dirs, nullRank);
    const m = ordered ? ordered.length : n;
    let rows: Uint32Array;
    if (ordered && ordered !== filtered) {
      rows = ordered;
    } else if (filtered) {
      rows = filtered;
    } else {
      rows = new Uint32Array(m);
      for (let i = 0; i < m; i++) rows[i] = i;
    }

    // Row groups in pre-order, laid out by key.
    let G = 0;
    let level = new Uint8Array(0);
    let start = new Uint32Array(0);
    let count = new Uint32Array(0);
    if (L > 0) {
      const first = new Uint8Array(m);
      for (let i = 0; i < m; i++) {
        let d = L;
        if (i === 0) {
          d = 0;
        } else {
          const a = rows[i - 1];
          const b = rows[i];
          for (let k = 0; k < L; k++) {
            const x = keys[k][a];
            const y = keys[k][b];
            if (x !== y && (x === x || y === y)) {
              d = k;
              break;
            }
          }
        }
        first[i] = d;
        G += L - d;
      }
      level = new Uint8Array(G);
      start = new Uint32Array(G);
      count = new Uint32Array(G);
      const open: number[] = [];
      let g = 0;
      for (let i = 0; i < m; i++) {
        const d = first[i];
        for (let k = d; k < L; k++) {
          if (i > 0) count[open[k]] = i - start[open[k]];
          level[g] = k;
          start[g] = i;
          open[k] = g;
          g++;
        }
      }
      if (m > 0) for (let k = 0; k < L; k++) count[open[k]] = m - start[open[k]];
    }

    // Combinations of pivot-column keys: a dense code per row, built one column at a time so the
    // codes never leave the range of exact integers.
    const cc = new Uint32Array(n);
    let comboTotal = m > 0 ? 1 : 0;
    const comboKeys: Array<ArrayLike<number> | null> = [];
    for (let p = 0; p < P; p++) {
      const item = spec.cols[p];
      const col = store[item.col];
      let codes: ArrayLike<number> | null = null;
      let radix = 1;
      if (col) {
        codes = distinctCodes(col, n, request.locale, item.collation);
        radix = codeSize + 1;
      }
      comboKeys.push(col ? groupKeys(col, n, request.locale, item.collation) : null);
      const ids = new Map<number, number>();
      for (let i = 0; i < m; i++) {
        const r = rows[i];
        const c = codes ? codes[r] : NaN;
        const combined = cc[r] * radix + (c === c ? c : radix - 1);
        let id = ids.get(combined);
        if (id === undefined) {
          id = ids.size;
          ids.set(combined, id);
        }
        cc[r] = id;
      }
      comboTotal = ids.size;
    }
    // One row of every combination, to compare and (on the main thread) read its keys.
    const rep = new Uint32Array(comboTotal);
    const known = new Uint8Array(comboTotal);
    for (let i = 0; i < m; i++) {
      const id = cc[rows[i]];
      if (!known[id]) {
        known[id] = 1;
        rep[id] = rows[i];
      }
    }
    const comboOrder: number[] = [];
    for (let id = 0; id < comboTotal; id++) comboOrder.push(id);
    if (P > 0) {
      comboOrder.sort(function (a, b) {
        const ra = rep[a];
        const rb = rep[b];
        for (let p = 0; p < P; p++) {
          const key = comboKeys[p];
          if (!key) continue;
          const x = key[ra];
          const y = key[rb];
          if (x === y) continue;
          const xEmpty = x !== x;
          const yEmpty = y !== y;
          if (xEmpty && yEmpty) continue;
          // Empty keys last.
          if (xEmpty || yEmpty) return xEmpty ? 1 : -1;
          return x < y ? -1 : 1;
        }
        return a - b;
      });
    }
    const K = Math.min(comboTotal, Math.max(1, spec.maxCombos));
    const comboIndex = new Uint32Array(comboTotal);
    comboIndex.fill(NONE);
    const comboRow = new Uint32Array(K);
    for (let c = 0; c < K; c++) {
      comboIndex[comboOrder[c]] = c;
      comboRow[c] = rep[comboOrder[c]];
    }

    // Cells, level by level. Node G stands for all rows (the grand total).
    // No rows, no total row: an empty pivot is empty.
    const T = spec.total && m > 0 ? 1 : 0;
    const eStart = new Uint32Array(G + 1);
    const eCount = new Uint32Array(G + 1);
    const chunkCombo: Uint32Array[] = [];
    const chunkValues: CoreAggValues[][] = [];
    let E = 0;
    const pkey = new Float64Array(m);
    const included = new Uint32Array(m);
    for (let k = T ? -1 : 0; k < L && K > 0; k++) {
      let inc = 0;
      if (k < 0) {
        for (let i = 0; i < m; i++) {
          const ci = comboIndex[cc[rows[i]]];
          if (ci === NONE) continue;
          pkey[i] = G * K + ci;
          included[inc++] = i;
        }
      } else {
        for (let g = 0; g < G; g++) {
          if (level[g] !== k) continue;
          const to = start[g] + count[g];
          for (let i = start[g]; i < to; i++) {
            const ci = comboIndex[cc[rows[i]]];
            if (ci === NONE) continue;
            pkey[i] = g * K + ci;
            included[inc++] = i;
          }
        }
      }
      let sorted: Uint32Array = included.subarray(0, inc);
      if (K > 1) {
        if (littleEndian) {
          sorted = radixPass(sorted, pkey, false, false);
        } else {
          sorted = sorted.slice();
          sorted.sort(function (a, b) {
            return pkey[a] - pkey[b] || a - b;
          });
        }
      }
      const cellRows = new Uint32Array(inc);
      let cells = 0;
      for (let j = 0; j < inc; j++) {
        if (j === 0 || pkey[sorted[j]] !== pkey[sorted[j - 1]]) cells++;
        cellRows[j] = rows[sorted[j]];
      }
      const cCombo = new Uint32Array(cells);
      const cFrom = new Uint32Array(cells);
      const cSpan = new Uint32Array(cells);
      let c = -1;
      for (let j = 0; j < inc; j++) {
        const key = pkey[sorted[j]];
        if (j === 0 || key !== pkey[sorted[j - 1]]) {
          c++;
          const node = Math.floor(key / K);
          cCombo[c] = key - node * K;
          cFrom[c] = j;
          if (eCount[node] === 0) eStart[node] = E + c;
          eCount[node]++;
        }
        cSpan[c]++;
      }
      const x: Nodes = {
        nodeCount: cells,
        level: new Uint8Array(cells),
        start: cFrom,
        span: cSpan,
        rows: cellRows,
        rowCount: inc,
        sourceCount: n,
        locale: request.locale,
      };
      const values: CoreAggValues[] = [];
      for (let v = 0; v < V; v++) values.push(aggregate(spec.values[v], 0, x));
      chunkCombo.push(cCombo);
      chunkValues.push(values);
      E += cells;
    }
    // All entries in one piece, still in the order they were made.
    const flatCombo = new Uint32Array(E);
    const flat: Array<Float64Array | Array<bigint | number | null>> = [];
    const kinds: Array<'num' | 'row' | 'big'> = [];
    for (let v = 0; v < V; v++) {
      const kind = chunkValues.length ? chunkValues[0][v].kind : 'num';
      kinds.push(kind);
      flat.push(kind === 'big' ? [] : new Float64Array(E));
    }
    let at = 0;
    for (let q = 0; q < chunkCombo.length; q++) {
      const size = chunkCombo[q].length;
      flatCombo.set(chunkCombo[q], at);
      for (let v = 0; v < V; v++) {
        const from = chunkValues[q][v].values;
        const into = flat[v];
        for (let j = 0; j < size; j++) into[at + j] = from[j] as number;
      }
      at += size;
    }

    // Aggregates of every node over all its rows: the row-total columns and sorting by them.
    let wantTotals = spec.rowTotals;
    for (let s = 0; s < spec.sort.length; s++) if (spec.sort[s].by === 'total') wantTotals = true;
    const all: Nodes = {
      nodeCount: G,
      level: level,
      start: start,
      span: count,
      rows: rows,
      rowCount: m,
      sourceCount: n,
      locale: request.locale,
    };
    const totals: CoreAggValues[] = [];
    if (wantTotals) for (let v = 0; v < V; v++) totals.push(aggregate(spec.values[v], -1, all));

    // Order sibling groups by the sort keys. Groups are laid out by key, which also breaks ties.
    interface NodeSort {
      rows: boolean;
      dir: number;
      nullRank: number;
      val: ArrayLike<unknown>;
    }
    const sorts: NodeSort[] = [];
    const comparable = function (
      kind: string,
      value: unknown,
      rank: ArrayLike<number> | null,
    ): unknown {
      if (kind === 'row') return rank && (value as number) >= 0 ? rank[value as number] : NaN;
      return value;
    };
    for (let s = 0; s < spec.sort.length && G > 1; s++) {
      const item = spec.sort[s];
      if (item.by === 'rows') {
        // Keys are unique among siblings: nothing after this entry can matter.
        sorts.push({ rows: true, dir: 1, nullRank: 1, val: [] });
        break;
      }
      const v = item.value as number;
      if (!(v >= 0 && v < V)) continue;
      const valueCol = store[spec.values[v].col];
      const val: unknown[] = [];
      if (item.by === 'total') {
        const result = totals[v];
        const rank =
          result.kind === 'row' && valueCol
            ? sortKeys(valueCol, n, request.locale, spec.values[v].collation)
            : null;
        for (let g = 0; g < G; g++) val.push(comparable(result.kind, result.values[g], rank));
      } else {
        const want = item.keys || [];
        let combo = -1;
        for (let c = 0; c < K && combo < 0; c++) {
          let same = true;
          for (let p = 0; p < P && same; p++) {
            same = sameKey(store[spec.cols[p].col], comboRow[c], want[p]);
          }
          if (same) combo = c;
        }
        // The column is not in the data on display: the entry orders nothing.
        if (combo < 0) continue;
        const rank =
          kinds[v] === 'row' && valueCol
            ? sortKeys(valueCol, n, request.locale, spec.values[v].collation)
            : null;
        for (let g = 0; g < G; g++) {
          let lo = eStart[g];
          let hi = lo + eCount[g] - 1;
          let found = -1;
          while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const here = flatCombo[mid];
            if (here === combo) {
              found = mid;
              break;
            }
            if (here < combo) lo = mid + 1;
            else hi = mid - 1;
          }
          val.push(found < 0 ? NaN : comparable(kinds[v], flat[v][found], rank));
        }
      }
      sorts.push({
        rows: false,
        dir: item.dir,
        nullRank: item.nullsFirst ? -1 : 1,
        val: val,
      });
    }
    const sequence = new Uint32Array(G);
    if (sorts.length > 0 && !sorts[0].rows) {
      const size = deriveTree(level, G).size;
      const compare = function (a: number, b: number): number {
        for (let s = 0; s < sorts.length; s++) {
          const by = sorts[s];
          if (by.rows) return a - b;
          const x = by.val[a] as number;
          const y = by.val[b] as number;
          const xNone = x === null || x === undefined || x !== x;
          const yNone = y === null || y === undefined || y !== y;
          if (xNone || yNone) {
            if (xNone && yNone) continue;
            return xNone ? by.nullRank : -by.nullRank;
          }
          // Loose equality: a sum can be a bigint in one group and a number in another.
          // oxlint-disable-next-line eqeqeq
          if (x == y) continue;
          return x < y ? -by.dir : by.dir;
        }
        return a - b;
      };
      let next = 0;
      const emit = function (from: number, to: number, k: number): void {
        const kids: number[] = [];
        for (let c = from; c < to; c += size[c]) kids.push(c);
        kids.sort(compare);
        for (let j = 0; j < kids.length; j++) {
          const c = kids[j];
          sequence[next++] = c;
          if (k < L - 1) emit(c + 1, c + size[c], k + 1);
        }
      };
      emit(0, G, 0);
    } else {
      for (let g = 0; g < G; g++) sequence[g] = g;
    }

    // The result, in display order, with the grand-total node last.
    const N = G + T;
    const outLevel = new Uint8Array(N);
    const outCount = new Uint32Array(N);
    const outFirst = new Uint32Array(N);
    const cellStart = new Uint32Array(N + 1);
    const cellCombo = new Uint32Array(E);
    const cells: CoreAggValues[] = [];
    const outTotals: CoreAggValues[] = [];
    for (let v = 0; v < V; v++) {
      cells.push({ kind: kinds[v], values: kinds[v] === 'big' ? [] : new Float64Array(E) });
      if (wantTotals) {
        const kind = totals[v].kind;
        outTotals.push({ kind: kind, values: kind === 'big' ? [] : new Float64Array(N) });
      }
    }
    let w = 0;
    for (let j = 0; j < N; j++) {
      const g = j < G ? sequence[j] : G;
      if (j < G) {
        outLevel[j] = level[g];
        outCount[j] = count[g];
        outFirst[j] = rows[start[g]];
      } else {
        outCount[j] = m;
      }
      cellStart[j] = w;
      const from = eStart[g];
      const size = eCount[g];
      for (let e = 0; e < size; e++) {
        cellCombo[w + e] = flatCombo[from + e];
        for (let v = 0; v < V; v++) {
          (cells[v].values as number[])[w + e] = flat[v][from + e] as number;
        }
      }
      w += size;
      for (let v = 0; v < outTotals.length; v++) {
        (outTotals[v].values as number[])[j] = totals[v].values[g] as number;
      }
    }
    cellStart[N] = w;
    const tree = deriveTree(outLevel, N);
    return {
      index: filtered,
      pivot: {
        depth: L,
        nodeCount: N,
        topCount: tree.top,
        totalNode: T ? G : -1,
        rowCount: m,
        level: outLevel,
        count: outCount,
        firstRow: outFirst,
        parent: tree.parent,
        size: tree.size,
        childCount: tree.childCount,
        pos: tree.pos,
        comboCount: K,
        comboTotal: comboTotal,
        comboRow: comboRow,
        cellStart: cellStart,
        cellCombo: cellCombo,
        cells: cells,
        totals: outTotals,
      },
    };
  }

  // ---------------------------------------------------------------- end pivot slice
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
    const nodes: Nodes = {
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
    },
    run: function (request) {
      if (sql !== !!request.sqlEmpty) {
        // Empty values: what was derived from the keys under the other rule (dictionaries,
        // ranks, group codes) is void; the keys themselves are the same.
        sql = !!request.sqlEmpty;
        for (const id in store) {
          const col = store[id];
          store[id] = { kind: col.kind, type: col.type, data: col.data };
        }
      }
      const index = filterStage(request);
      // Pivot slice: pivoting takes precedence over tree data and grouping.
      if (request.pivot) return pivotStage(request, index);
      if (request.tree) return treeStage(request, index);
      if (request.group) return groupStage(request, index);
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

/** Source of the Worker that hosts `pipelineCore`. */
export function workerSource(): string {
  return (
    'var core=(' +
    pipelineCore.toString() +
    ')();onmessage=function(e){var m=e.data;' +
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
