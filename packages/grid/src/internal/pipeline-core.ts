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
  /** Text ordering: 'natural', 'locale' or 'binary'. */
  collation: string;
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

/** Distinct values of one key column with row counts (column menus slice: set filter). */
export interface CoreDistinct {
  values: Array<string | number>;
  counts: number[];
  first: number[];
  blanks: number;
  distinct: number;
}

export interface PipelineCore {
  setColumn(id: string, column: KeyColumn): void;
  /** Receive rows `at..` of a text column that arrives in parts; `at` 0 starts the column. */
  appendColumn(id: string, rowCount: number, at: number, rows: ArrayLike<string | null>): void;
  reset(): void;
  run(request: CoreRequest): CoreResult;
  /** Count the distinct values of a key column and keep the `limit` most frequent. */
  distinct(col: string, rowCount: number, limit: number): CoreDistinct;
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
  };
  /** Row texts joined by line feeds in blocks of `size` rows; `ends[b][j]` is where row j's text ends. */
  type TextBlocks = { size: number; texts: string[]; ends: Uint32Array[] };
  let store: Record<string, StoredColumn> = Object.create(null);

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
      if (text ? v === null || v === undefined || v === '' : v !== v) continue;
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

  /** Stage 1: keep rows that pass every column filter and the quick filter. */
  function filterStage(request: CoreRequest): Uint32Array | null {
    const predicates: Array<(i: number) => boolean> = [];
    for (let k = 0; k < request.filters.length; k++) {
      const f = request.filters[k];
      const col = store[f.col];
      if (!col) continue;
      predicates.push(
        f.kind === 'text'
          ? textPredicate(col, f, request.rowCount)
          : f.kind === 'set'
            ? setPredicate(col, f)
            : numberPredicate(col, f),
      );
    }
    if (request.quick) {
      const cols: StoredColumn[] = [];
      for (let k = 0; k < request.quickCols.length; k++) {
        const col = store[request.quickCols[k]];
        if (col) cols.push(col);
      }
      const quick = quickPredicate(cols, request.quick, request.rowCount);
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
    collation: string,
  ): ArrayLike<number> {
    if (col.kind === 'n') return col.data as ArrayLike<number>;
    const rankKey = collation + '|' + (locale || '');
    if (col.rank && col.rankLocale === rankKey) return col.rank;
    let compare: (a: string, b: string) => number;
    if (collation === 'binary') {
      compare = function (a, b) {
        return a < b ? -1 : a > b ? 1 : 0;
      };
    } else {
      const options = { numeric: collation !== 'locale' };
      let collator: Intl.Collator;
      try {
        collator = new Intl.Collator(locale, options);
      } catch {
        collator = new Intl.Collator(undefined, options);
      }
      compare = collator.compare;
    }
    // Rank the distinct strings, then give every row the rank of its string.
    dictOf(col, rowCount, true);
    const dict = col.dict as string[];
    const codes = col.codes as Uint32Array;
    const sorted = dict.slice(1);
    // Code-unit order first, natively. For 'binary' that is the result; for the collations it
    // is a cheap head start, since the collator then sorts mostly ordered input with far fewer
    // comparisons. The outcome is the same either way: ranks depend only on the collation.
    sorted.sort();
    if (collation !== 'binary') sorted.sort(compare);
    const codeOf = new Map<string, number>();
    for (let d = 1; d < dict.length; d++) codeOf.set(dict[d], d);
    const rankOf = new Float64Array(dict.length);
    rankOf[0] = NaN;
    // Strings the collation treats as equal share a rank, which keeps the sort stable for them.
    let rank = 0;
    for (let j = 0; j < sorted.length; j++) {
      if (j > 0 && (collation === 'binary' || compare(sorted[j - 1], sorted[j]) !== 0)) rank++;
      rankOf[codeOf.get(sorted[j]) as number] = rank;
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
    if (keys.length === 0) return index;
    let out = index;
    if (!out) {
      out = new Uint32Array(request.rowCount);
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
   * frequent first (ties in ascending value order, so the result is deterministic).
   */
  function distinctValues(colId: string, rowCount: number, limit: number): CoreDistinct {
    const col = store[colId];
    const values: Array<string | number> = [];
    const counts: number[] = [];
    const first: number[] = [];
    let blanks = 0;
    if (col) {
      const data = col.data;
      const text = col.kind === 's';
      const n = Math.min(rowCount, data.length);
      const slots = new Map<string | number, number>();
      for (let i = 0; i < n; i++) {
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
    }
    const total = values.length;
    const order: number[] = [];
    for (let j = 0; j < total; j++) order.push(j);
    order.sort(function (a, b) {
      if (counts[a] !== counts[b]) return counts[b] - counts[a];
      return values[a] < values[b] ? -1 : values[a] > values[b] ? 1 : 0;
    });
    const keep = Math.max(0, Math.min(total, limit));
    const out: CoreDistinct = {
      values: [],
      counts: [],
      first: [],
      blanks: blanks,
      distinct: total,
    };
    for (let j = 0; j < keep; j++) {
      out.values.push(values[order[j]]);
      out.counts.push(counts[order[j]]);
      out.first.push(first[order[j]]);
    }
    return out;
  }

  return {
    distinct: distinctValues,
    setColumn: function (id, column) {
      store[id] = column;
    },
    appendColumn: function (id, rowCount, at, rows) {
      let col = store[id];
      if (!col || at === 0) {
        col = { kind: 's', type: 'text', data: [] };
        store[id] = col;
      }
      // Parts arrive in order, so the column grows to `rowCount` without ever having holes.
      const data = col.data as Array<string | null>;
      for (let j = 0; j < rows.length && at + j < rowCount; j++) data[at + j] = rows[j];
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
    'else if(m.t==="part")core.appendColumn(m.id,m.n,m.at,m.rows);' +
    'else if(m.t==="reset")core.reset();' +
    'else if(m.t==="run"){try{var r=core.run(m.req);' +
    'postMessage({id:m.id,index:r.index},r.index?[r.index.buffer]:[])}' +
    'catch(err){postMessage({id:m.id,error:String(err)})}}' +
    // Column menus slice: distinct values for the set filter, answered under their own ids.
    'else if(m.t==="distinct"){try{postMessage({d:m.id,res:core.distinct(m.col,m.n,m.limit)})}' +
    'catch(err){postMessage({d:m.id,error:String(err)})}}};'
  );
}
