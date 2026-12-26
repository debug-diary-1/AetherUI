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
 * only key columns, and never modify them. A grouping stage slots in after `sortStage`.
 */

/** Values of one column, reduced to what filtering and sorting need. */
export interface KeyColumn {
  /** 'n': numbers, NaN for empty. 's': strings, null for empty. */
  kind: 'n' | 's';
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
}

export interface CoreRequest {
  rowCount: number;
  filters: CoreFilter[];
  quick: string;
  quickCols: string[];
  sort: CoreSort[];
  locale: string | undefined;
}

export interface CoreResult {
  /** Source indices in view order, or null when the view is every row in source order. */
  index: Uint32Array | null;
}

export interface PipelineCore {
  setColumn(id: string, column: KeyColumn): void;
  reset(): void;
  run(request: CoreRequest): CoreResult;
}

export function pipelineCore(): PipelineCore {
  type StoredColumn = KeyColumn & { rank?: Float64Array; rankLocale?: string };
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

  /** Numeric sort keys for a column: the values themselves, or collation ranks for strings. */
  function sortKeys(
    col: StoredColumn,
    rowCount: number,
    locale: string | undefined,
  ): ArrayLike<number> {
    if (col.kind === 'n') return col.data as ArrayLike<number>;
    const localeKey = locale || '';
    if (col.rank && col.rankLocale === localeKey) return col.rank;
    let collator: Intl.Collator;
    try {
      collator = new Intl.Collator(locale, { numeric: true });
    } catch {
      collator = new Intl.Collator(undefined, { numeric: true });
    }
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
    distinct.sort(collator.compare);
    // Strings the collator treats as equal share a rank, which keeps the sort stable for them.
    let rank = 0;
    for (let j = 0; j < distinct.length; j++) {
      if (j > 0 && collator.compare(distinct[j - 1], distinct[j]) !== 0) rank++;
      ranks.set(distinct[j], rank);
    }
    const keys = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      const s = data[i];
      keys[i] = s === null || s === undefined || s === '' ? NaN : (ranks.get(s) as number);
    }
    col.rank = keys;
    col.rankLocale = localeKey;
    return keys;
  }

  /**
   * Stage 2: order rows by the sort keys. Stable: rows that compare equal keep source order,
   * because the incoming index is ascending and the final tie-break is the source index.
   */
  function sortStage(request: CoreRequest, index: Uint32Array | null): Uint32Array | null {
    const keys: Array<ArrayLike<number>> = [];
    const dirs: number[] = [];
    const nullRank: number[] = [];
    for (let k = 0; k < request.sort.length; k++) {
      const item = request.sort[k];
      const col = store[item.col];
      if (!col) continue;
      keys.push(sortKeys(col, request.rowCount, request.locale));
      dirs.push(item.dir);
      nullRank.push(item.nullsFirst ? -1 : 1);
    }
    if (keys.length === 0) return index;
    let out = index;
    if (!out) {
      out = new Uint32Array(request.rowCount);
      for (let i = 0; i < out.length; i++) out[i] = i;
    }
    const levels = keys.length;
    if (levels === 1) {
      const key = keys[0];
      const dir = dirs[0];
      const nulls = nullRank[0];
      out.sort(function (a, b) {
        const x = key[a];
        const y = key[b];
        if (x === y) return a - b;
        const xEmpty = x !== x;
        const yEmpty = y !== y;
        if (xEmpty || yEmpty) return xEmpty && yEmpty ? a - b : xEmpty ? nulls : -nulls;
        return x < y ? -dir : dir;
      });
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

  return {
    setColumn: function (id, column) {
      store[id] = column;
    },
    reset: function () {
      store = Object.create(null);
    },
    run: function (request) {
      let index = filterStage(request);
      index = sortStage(request, index);
      return { index: index };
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
    'else if(m.t==="run"){try{var r=core.run(m.req);' +
    'postMessage({id:m.id,index:r.index},r.index?[r.index.buffer]:[])}' +
    'catch(err){postMessage({id:m.id,error:String(err)})}}};'
  );
}
