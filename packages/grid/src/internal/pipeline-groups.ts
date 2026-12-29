/**
 * The grouping and tree stages of the row pipeline. A part of `pipelineCore` (see `CorePart` in
 * `pipeline-core.ts`), registered by the grouping feature after `aggregatePart`; the core entry
 * does not import it.
 *
 * When the request has `group`, `groupStage` replaces `sortStage`. It orders rows by the group
 * keys and then the sort keys, finds the group boundaries, computes the aggregates and returns the
 * group tree as flat typed arrays next to the index. `treeStage` does the same for tree data.
 *
 * Like `pipelineCore` itself, `groupsPart` is ONE self-contained function whose source text is
 * loaded into the Worker: it must reference nothing but its argument (no imports other than
 * types, no module-level helpers) and sticks to plain syntax.
 */
import type {
  CoreAggValues,
  CoreEnv,
  CoreGroupRequest,
  CoreNodes,
  CoreRequest,
  CoreResult,
  CoreTreeIssues,
  CoreTreeRequest,
} from './pipeline-core.js';

export function groupsPart(env: CoreEnv): void {
  const numAt = env.numAt;
  const sortKeys = env.sortKeys;
  const orderBy = env.orderBy;
  const sortStage = env.sortStage;
  const groupKeys = env.groupKeys as NonNullable<CoreEnv['groupKeys']>;
  const aggregate = env.aggregate as NonNullable<CoreEnv['aggregate']>;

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
    const store = env.store;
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
    const store = env.store;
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
    const nodes = function (): CoreNodes {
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
    const store = env.store;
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
    const store = env.store;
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

  env.deriveTree = deriveTree;
  env.group = groupStage;
  env.tree = treeStage;
}
