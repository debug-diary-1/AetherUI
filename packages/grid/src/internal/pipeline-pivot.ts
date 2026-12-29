/**
 * The pivot stage of the row pipeline. A part of `pipelineCore` (see `CorePart` in
 * `pipeline-core.ts`), registered by the pivot feature after `aggregatePart` and `groupsPart`;
 * the core entry does not import it.
 *
 * Like `pipelineCore` itself, `pivotPart` is ONE self-contained function whose source text is
 * loaded into the Worker: it must reference nothing but its argument (no imports other than
 * types, no module-level helpers) and sticks to plain syntax.
 */
import type {
  CoreAggValues,
  CoreEnv,
  CoreNodes,
  CorePivotRequest,
  CoreRequest,
  CoreResult,
  StoredColumn,
} from './pipeline-core.js';

export function pivotPart(env: CoreEnv): void {
  const littleEndian = env.littleEndian;
  const sortKeys = env.sortKeys;
  const radixPass = env.radixPass;
  const orderBy = env.orderBy;
  const groupKeys = env.groupKeys as NonNullable<CoreEnv['groupKeys']>;
  const distinctCodes = env.distinctCodes as NonNullable<CoreEnv['distinctCodes']>;
  const codeSize = env.codeSize as NonNullable<CoreEnv['codeSize']>;
  const aggregate = env.aggregate as NonNullable<CoreEnv['aggregate']>;
  const deriveTree = env.deriveTree as NonNullable<CoreEnv['deriveTree']>;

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
    const store = env.store;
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
        radix = codeSize() + 1;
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
      const x: CoreNodes = {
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
    const all: CoreNodes = {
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

  env.pivot = pivotStage;
}
