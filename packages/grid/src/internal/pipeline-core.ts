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
   * of a big-integer column (bigint, number or null), used only to sum them.
   */
  kind: 'n' | 's' | 'b';
  type: 'text' | 'number' | 'date' | 'boolean';
  data: ArrayLike<unknown>;
}

export interface CoreFilter {
  /** Key column id. */
  col: string;
  kind: 'text' | 'number' | 'set';
  op: string;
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
}

export interface CoreAggregate {
  /** Key column id: values ('n', 's'), exact ranks ('n') or exact values ('b'), as the function needs. */
  col: string;
  /** sum, avg, min, max, count, countDistinct, first or last. */
  fn: string;
  collation: string;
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
}

// ---------------------------------------------------------------- end grouping slice

export interface CoreRequest {
  rowCount: number;
  filters: CoreFilter[];
  quick: string;
  quickCols: string[];
  sort: CoreSort[];
  locale: string | undefined;
  /** Grouping slice. */
  group?: CoreGroupRequest;
  /** Grouping slice: tree data. Takes precedence over `group`. */
  tree?: CoreTreeRequest;
}

export interface CoreResult {
  /** Source indices in view order, or null when the view is every row in source order. */
  index: Uint32Array | null;
  /** Grouping slice: present when the request had `group`. */
  groups?: CoreGroups;
}

export interface PipelineCore {
  setColumn(id: string, column: KeyColumn): void;
  reset(): void;
  run(request: CoreRequest): CoreResult;
}

export function pipelineCore(): PipelineCore {
  type StoredColumn = KeyColumn & {
    rank?: Float64Array;
    rankLocale?: string;
    // Grouping slice: a rank unique per distinct string, and dense codes of distinct numbers.
    urank?: Float64Array;
    urankLocale?: string;
    usize?: number;
    codes?: Float64Array;
    codeSize?: number;
    /** Parent row of every row (tree data), for the id column named in `parentsFor`. */
    parents?: Int32Array;
    parentsFor?: string;
  };
  let store: Record<string, StoredColumn> = Object.create(null);

  function strAt(col: KeyColumn, i: number): string | null {
    const v = col.data[i] as unknown;
    if (col.kind === 's') return v === null || v === undefined || v === '' ? null : (v as string);
    const n = v as number;
    if (n !== n) return null;
    if (col.type === 'boolean') return n ? 'true' : 'false';
    if (col.type === 'date') {
      return Math.abs(n) <= 8.64e15 ? new Date(n).toISOString() : null;
    }
    return String(n);
  }

  function numAt(col: KeyColumn, i: number): number {
    const v = col.data[i] as unknown;
    if (col.kind === 'n') return v as number;
    if (v === null || v === undefined || v === '') return NaN;
    return Number(v);
  }

  function textPredicate(col: KeyColumn, f: CoreFilter): (i: number) => boolean {
    const op = f.op;
    const cs = !!f.caseSensitive;
    const needle = cs ? f.text || '' : (f.text || '').toLowerCase();
    return function (i) {
      let s = strAt(col, i);
      if (op === 'blank') return s === null;
      if (op === 'notBlank') return s !== null;
      if (s === null) return op === 'notContains' || op === 'notEquals';
      if (!cs) s = s.toLowerCase();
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

  function quickPredicate(cols: KeyColumn[], text: string): ((i: number) => boolean) | null {
    const tokens = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 16);
    if (tokens.length === 0) return null;
    // A number can only contain these characters, so most words skip number columns entirely.
    const numeric: boolean[] = [];
    for (let t = 0; t < tokens.length; t++) numeric.push(/^[0-9.e+\-infty]+$/.test(tokens[t]));
    const count = tokens.length;
    const found: boolean[] = [];
    return function (i) {
      let missing = count;
      for (let t = 0; t < count; t++) found[t] = false;
      for (let c = 0; c < cols.length && missing > 0; c++) {
        const col = cols[c];
        const plainNumber = col.kind === 'n' && col.type === 'number';
        if (plainNumber) {
          let relevant = false;
          for (let t = 0; t < count; t++) if (!found[t] && numeric[t]) relevant = true;
          if (!relevant) continue;
        }
        const s = strAt(col, i);
        if (s === null) continue;
        const lower = s.toLowerCase();
        for (let t = 0; t < count; t++) {
          if (!found[t] && lower.indexOf(tokens[t]) !== -1) {
            found[t] = true;
            missing--;
          }
        }
      }
      return missing === 0;
    };
  }

  /** Stage 1: keep rows that pass every column filter and the quick filter. */
  function filterStage(request: CoreRequest): Uint32Array | null {
    const predicates: Array<(i: number) => boolean> = [];
    for (let k = 0; k < request.filters.length; k++) {
      const f = request.filters[k];
      const col = store[f.col];
      if (!col) continue;
      predicates.push(
        f.kind === 'text'
          ? textPredicate(col, f)
          : f.kind === 'set'
            ? setPredicate(col, f)
            : numberPredicate(col, f),
      );
    }
    if (request.quick) {
      const cols: KeyColumn[] = [];
      for (let k = 0; k < request.quickCols.length; k++) {
        const col = store[request.quickCols[k]];
        if (col) cols.push(col);
      }
      const quick = quickPredicate(cols, request.quick);
      if (quick) predicates.push(quick);
    }
    if (predicates.length === 0) return null;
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

  /** Numeric sort keys for a column: the values themselves, or collation ranks for strings. */
  function sortKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 'n') return col.data as ArrayLike<number>;
    const rankKey = collation + '|' + (locale || '');
    if (col.rank && col.rankLocale === rankKey) return col.rank;
    const compare = textCompare(collation, locale);
    const data = col.data as ArrayLike<string | null>;
    const ranks = new Map<string, number>();
    const distinct: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      const s = data[i];
      if (s === null || s === undefined || s === '') continue;
      if (!ranks.has(s)) {
        ranks.set(s, 0);
        distinct.push(s);
      }
    }
    distinct.sort(compare);
    // Strings the collation treats as equal share a rank, which keeps the sort stable for them.
    let rank = 0;
    for (let j = 0; j < distinct.length; j++) {
      if (j > 0 && compare(distinct[j - 1], distinct[j]) !== 0) rank++;
      ranks.set(distinct[j], rank);
    }
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      const s = data[i];
      keys[i] = s === null || s === undefined || s === '' ? NaN : (ranks.get(s) as number);
    }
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
    if (col.kind !== 's') return col.data as ArrayLike<number>;
    const rankKey = collation + '|' + (locale || '');
    if (col.urank && col.urankLocale === rankKey) return col.urank;
    const compare = textCompare(collation, locale);
    const data = col.data as ArrayLike<string | null>;
    const ranks = new Map<string, number>();
    const distinct: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      const s = data[i];
      if (s === null || s === undefined || s === '') continue;
      if (!ranks.has(s)) {
        ranks.set(s, 0);
        distinct.push(s);
      }
    }
    distinct.sort(function (a, b) {
      return compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
    });
    for (let j = 0; j < distinct.length; j++) ranks.set(distinct[j], j);
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      const s = data[i];
      keys[i] = s === null || s === undefined || s === '' ? NaN : (ranks.get(s) as number);
    }
    col.urank = keys;
    col.urankLocale = rankKey;
    col.usize = distinct.length;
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
    if (col.codes) {
      codeSize = col.codeSize || 0;
      return col.codes;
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
    col.codes = codes;
    col.codeSize = ids.size;
    codeSize = ids.size;
    return codes;
  }

  /** Non-overlapping partial sums of the exact summation, smallest magnitude first. */
  const partials = new Float64Array(128);
  /** Number of non-empty values the last summation saw. */
  let seen = 0;

  /**
   * The exact sum of the non-empty values of `rows[from..to)`, rounded once to a double
   * (Shewchuk's algorithm, as in Python's `math.fsum`). The result does not depend on row order.
   */
  function exactSum(data: ArrayLike<number>, rows: Uint32Array, from: number, to: number): number {
    let np = 0;
    let infinite = 0;
    let count = 0;
    for (let i = from; i < to; i++) {
      let x = data[rows[i]];
      if (x !== x) continue;
      count++;
      if (x === Infinity || x === -Infinity) {
        infinite += x;
        continue;
      }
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
    if (hi !== hi || hi === Infinity || hi === -Infinity) {
      // The exact sum is beyond the range of a double: report what plain addition gives.
      let plain = 0;
      for (let i = from; i < to; i++) {
        const x = data[rows[i]];
        if (x === x) plain += x;
      }
      return plain;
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
    if (col && col.kind === 'b') {
      const data = col.data as ArrayLike<bigint | number | null>;
      const big: Array<bigint | number | null> = [];
      for (let g = 0; g <= G; g++) big.push(null);
      const one = function (from: number, to: number): bigint | number | null {
        const sum = bigSum(data, rows, from, to);
        if (fn === 'sum') return sum;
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
      return text ? v !== null && v !== undefined && v !== '' : v === v;
    };
    let kernel: (from: number, to: number) => number;
    if (fn === 'sum' || fn === 'avg') {
      if (text) return result;
      const numbers = data as ArrayLike<number>;
      kernel =
        fn === 'sum'
          ? function (from, to) {
              return exactSum(numbers, rows, from, to);
            }
          : function (from, to) {
              const sum = exactSum(numbers, rows, from, to);
              return seen === 0 ? NaN : sum / seen;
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
    const m = ordered ? ordered.length : n;
    let rows: Uint32Array;
    if (ordered) {
      rows = ordered;
    } else {
      // No grouping, sorting or filtering: the aggregates still walk every row.
      rows = new Uint32Array(m);
      for (let i = 0; i < m; i++) rows[i] = i;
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
    const cacheKey = spec.id === null ? '' : spec.id;
    if (col && col.parents && col.parentsFor === cacheKey && col.parents.length === n) {
      return col.parents;
    }
    const parents = new Int32Array(n);
    parents.fill(-1);
    if (!col) return parents;
    const ids = spec.id === null ? null : store[spec.id];
    if (!ids) {
      // A row's id is its index.
      for (let i = 0; i < n; i++) {
        const p = numAt(col, i);
        if (p >= 0 && p < n && p !== i && Math.floor(p) === p) parents[i] = p;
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
        if (p !== undefined && p !== i) parents[i] = p;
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
      if (r >= 0 && state[r] === 1) parents[path[length - 1]] = -1;
      for (let j = 0; j < length; j++) state[path[j]] = 2;
    }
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
        aggs: [],
      },
    };
  }

  // ---------------------------------------------------------------- end grouping slice

  return {
    setColumn: function (id, column) {
      store[id] = column;
    },
    reset: function () {
      store = Object.create(null);
    },
    run: function (request) {
      const index = filterStage(request);
      if (request.tree) return treeStage(request, index);
      if (request.group) return groupStage(request, index);
      return { index: sortStage(request, index) };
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
    'else if(m.t==="reset")core.reset();' +
    'else if(m.t==="run"){try{var r=core.run(m.req),g=r.groups,t=r.index?[r.index.buffer]:[];' +
    // Grouping slice: the group tree travels as transferred typed arrays.
    'if(g){t.push(g.level.buffer,g.start.buffer,g.count.buffer,g.parent.buffer,g.size.buffer,' +
    'g.childCount.buffer,g.pos.buffer);for(var i=0;i<g.aggs.length;i++){' +
    'var v=g.aggs[i].values;if(v.buffer)t.push(v.buffer)}}' +
    'postMessage({id:m.id,index:r.index,groups:g},t)}' +
    'catch(err){postMessage({id:m.id,error:String(err)})}}};'
  );
}
