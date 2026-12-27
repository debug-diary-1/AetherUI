/**
 * Row grouping, aggregation and the grand-total row.
 *
 * The heavy part (ordering rows by group, finding the groups, computing the aggregates) is the
 * group stage of the pipeline and runs in the Worker for large data. This layer owns everything
 * that happens afterwards on the main thread: which groups are open, the flattened view that
 * follows from it, painting group rows, and the keyboard and pointer handling of the APG treegrid
 * pattern. Opening or closing a group never runs the pipeline again.
 *
 * Tree data (rows that name their parent row) uses the same machinery: the pipeline's tree stage
 * returns the rows in pre-order with the same node arrays, and here every node is a data row
 * instead of a group row.
 */
import { defaultMsg, type MessageKey, type Msg } from './messages.js';
import type {
  AeGridAggregateValue,
  AeGridChangeSource,
  AeGridExpandEventDetail,
  AeGridGroupEventDetail,
  AeGridGroupInfo,
  AeGridGroupItem,
  AeGridGroupKey,
  AeGridRowInfo,
  AeGridTree,
  AeGridTreeInfo,
  AeGridTreeIssues,
} from '../types.js';
import { announce } from './announce.js';
import type {
  AggregateSpec,
  CellRef,
  Col,
  ColumnLookup,
  GridHost,
  GridLayer,
  GroupData,
  GroupLevelSpec,
  PipelineQuery,
  RenderState,
  RowSource,
  RowView,
} from './contracts.js';
import { ROW_DATA, ROW_GROUP, ROW_TOTAL } from './contracts.js';
import { toBigInt, toEpoch, toNumber } from './format.js';
import { toBooleanKey, toStringKey } from './pipeline.js';
import { fromClass, holdsFocus, pressTracker } from './press.js';
import { markTreeCell, pressedTreeToggle, unmarkTreeCell } from './tree-cell.js';
import { describe, warn } from './warn.js';

export const MAX_GROUP_LEVELS = 8;
/** Quick slice: the largest `limit` of a group level. */
export const MAX_GROUP_LIMIT = 1_000_000;
/** Tree data: most row ids listed per kind of repaired parent link. */
export const TREE_ISSUE_ROWS = 100;
/** Most groups whose state differs from the default that are remembered (and stored in a view). */
export const MAX_TOGGLED = 2000;
/** Longest group key text that is remembered. */
const MAX_KEY_TEXT = 500;
/** Narrowest the label of a group row gets when aggregates follow it. */
const MIN_LEAD_WIDTH = 160;
/** The band the total row is shown in: below the scrolling rows and below the rows pinned there. */
const TOTAL_BAND = 'total';
const TOTAL_BAND_ORDER = 100;
/** Aggregates slice: what a value keeps of a column it shares with the label, and the label's least. */
const SHARED_VALUE_WIDTH = 120;
const MIN_SHARED_LEAD = 40;
const NONE = 0xffffffff;
const FN_LABEL: Record<string, MessageKey> = {
  sum: 'aggSum',
  avg: 'aggAvg',
  min: 'aggMin',
  max: 'aggMax',
  count: 'aggCount',
  countDistinct: 'aggCountDistinct',
  first: 'aggFirst',
  last: 'aggLast',
};

/** How the element formats values for this layer (it may be asked before the layer is connected). */
export interface ValueFormatter {
  format(value: unknown, col: Col): string;
}

/** What the element uses of the grouping layer to implement its public properties and methods. */
export interface GroupingLayer extends GridLayer {
  /** The validated group levels. */
  group(columns: ColumnLookup): AeGridGroupItem[];
  setGroup(input: unknown, source: AeGridChangeSource): void;
  readonly grandTotal: boolean;
  setGrandTotal(on: boolean): void;
  /** Open or close every group. */
  setAll(expanded: boolean, source: AeGridChangeSource): void;
  /** Open or close the group row at a display index. Returns false when there is no group row there. */
  setRowExpanded(rowIndex: number, expanded: boolean, source: AeGridChangeSource): boolean;
  /** Open or close the group with this key path; remembered when the group does not exist (yet). */
  setGroupExpanded(path: unknown, expanded: boolean, source: AeGridChangeSource): void;
  /** Description of a group or total row, or null for any other row. */
  describeRow(rowIndex: number, formatter: ValueFormatter): AeGridRowInfo | null;
  /** Tree data: the validated setting, or null. */
  readonly tree: AeGridTree | null;
  setTree(input: unknown): void;
  /** Tree data: where the data row at a display index is in the tree, or null when rows are not a tree. */
  treeInfo(rowIndex: number): AeGridTreeInfo | null;
  /**
   * Pivot slice: the rows on display are (or stop being) the row groups of a pivot, which this
   * layer shows as a tree. With `forget`, what was remembered about open rows is dropped.
   */
  setPivoting(on: boolean, forget: boolean): void;
  /** Tree data: the parent links that were repaired in the tree on display, or null. */
  readonly treeIssues: AeGridTreeIssues | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The JSON key of a group: the group column's value, reduced the way the pipeline compares it. */
export function groupKey(value: unknown, col: Col, sqlEmpty = false): AeGridGroupKey {
  switch (col.type) {
    case 'number': {
      const big = toBigInt(value);
      if (big !== null) {
        return big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER)
          ? Number(big)
          : big.toString();
      }
      const number = toNumber(value);
      if (number !== number) return null;
      // JSON has no infinities; keep them as text so the key survives a round trip.
      return Number.isFinite(number) ? number + 0 : String(number);
    }
    case 'date': {
      const at = toEpoch(value);
      return at !== at ? null : Number.isFinite(at) ? at : String(at);
    }
    case 'boolean': {
      const flag = toBooleanKey(value);
      return flag !== flag ? null : flag === 1;
    }
    default:
      // Empty values (`emptyValues: 'sql'`): '' is a key of its own, apart from null.
      return sqlEmpty && value === '' ? '' : toStringKey(value);
  }
}

/** A string that identifies a key, including its type. */
export function keyToken(key: AeGridGroupKey): string {
  if (key === null) return '0';
  return (typeof key === 'string' ? 's' : typeof key === 'number' ? 'n' : 'b') + String(key);
}

function pathToken(path: readonly AeGridGroupKey[]): string {
  return path.map(keyToken).join('\u0000');
}

/** A clean copy of a key path, or null when it is not one. */
function normalizePath(input: unknown): AeGridGroupKey[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_GROUP_LEVELS) return null;
  const path: AeGridGroupKey[] = [];
  for (const key of input) {
    if (key === null || typeof key === 'boolean') path.push(key);
    else if (typeof key === 'number' && Number.isFinite(key)) path.push(key);
    else if (typeof key === 'string' && key.length <= MAX_KEY_TEXT) path.push(key);
    else return null;
  }
  return path;
}

interface ResolvedGroup {
  items: AeGridGroupItem[];
  cols: Col[];
}

/** Validate group levels against the columns: known columns, one level per column, known options. */
function normalizeGroup(input: unknown, columns: ColumnLookup): ResolvedGroup {
  const out: ResolvedGroup = { items: [], cols: [] };
  if (input === undefined || input === null) return out;
  if (!Array.isArray(input)) {
    warn('group must be an array of { column } and was ignored');
    return out;
  }
  const seen = new Set<string>();
  for (const raw of input.slice(0, 200)) {
    const entry = typeof raw === 'string' ? { column: raw } : raw;
    if (!isObject(entry) || typeof entry.column !== 'string') {
      warn(`group entry ${describe(raw)} was ignored`);
      continue;
    }
    const col = columns.get(entry.column);
    if (!col || col.special) {
      warn(`group refers to unknown column ${describe(entry.column)}`);
      continue;
    }
    if (seen.has(col.id)) continue;
    if (out.items.length >= MAX_GROUP_LEVELS) {
      warn(`only the first ${MAX_GROUP_LEVELS} group levels are used`);
      break;
    }
    seen.add(col.id);
    const item: AeGridGroupItem = { column: col.id };
    if (entry.orderBy === 'key' || entry.orderBy === 'count') {
      item.orderBy = entry.orderBy;
    } else if (entry.orderBy === 'aggregate') {
      const by = typeof entry.orderColumn === 'string' ? columns.get(entry.orderColumn) : undefined;
      if (by && by.aggregate) {
        item.orderBy = 'aggregate';
        item.orderColumn = by.id;
      } else {
        warn(
          `group "${col.id}": orderColumn ${describe(entry.orderColumn)} is not a column with an aggregate; groups are ordered by key`,
        );
      }
    } else if (entry.orderBy !== undefined) {
      warn(`group "${col.id}": orderBy must be "key", "count" or "aggregate"`);
    }
    if (entry.direction === 'asc' || entry.direction === 'desc') item.direction = entry.direction;
    else if (entry.direction !== undefined) {
      warn(`group "${col.id}": direction must be "asc" or "desc"`);
    }
    // Quick slice: the first N groups of the level.
    if (entry.limit !== undefined && entry.limit !== null) {
      const limit = entry.limit;
      if (typeof limit === 'number' && Number.isInteger(limit) && limit >= 1) {
        if (limit > MAX_GROUP_LIMIT) {
          warn(`group "${col.id}": limit is at most ${MAX_GROUP_LIMIT}`);
        }
        item.limit = Math.min(limit, MAX_GROUP_LIMIT);
        if (entry.limitScope === 'level') item.limitScope = 'level';
        else if (entry.limitScope !== undefined && entry.limitScope !== 'parent') {
          warn(`group "${col.id}": limitScope must be "parent" or "level"`);
        }
      } else warn(`group "${col.id}": limit must be a whole number of 1 or more and was ignored`);
    }
    out.items.push(item);
    out.cols.push(col);
  }
  return out;
}

interface Trie {
  hit: boolean;
  next: Map<string, Trie>;
}

export function groupingLayer(): GroupingLayer {
  let host: GridHost | null = null;
  /** Localisation slice: the grid's messages; the defaults before the layer is connected. */
  const msg: Msg = (key, params) => (host ? host.msg : defaultMsg)(key, params);

  // Requested state
  let groupInput: unknown = undefined;
  let groupSource: AeGridChangeSource = 'api';
  let groupChanged = false;
  /** Column ids of the levels the remembered groups belong to. */
  let signature: string | undefined;
  let grandTotal = false;
  let tree: AeGridTree | null = null;
  /** Pivot slice: the pivot layer supplies the rows as a tree. */
  let pivoting = false;
  let defaultExpanded = false;
  /** Groups whose state is the opposite of the default, by path token, oldest first. */
  const toggled = new Map<string, AeGridGroupKey[]>();
  /** Pivot slice: the expansion of the rows that are not on display (the groups while pivoting). */
  let aside: { toggled: Array<[string, AeGridGroupKey[]]>; defaultExpanded: boolean } | null = null;
  let resolvedFor: unknown;
  let resolvedDefs: readonly Col[] | null = null;
  let resolved: ResolvedGroup = { items: [], cols: [] };

  // The pipeline's current result and what is shown of it
  let data: GroupData | null = null;
  /** Tree data: the repaired parent links of the tree on display, and what was last reported. */
  let issues: NonNullable<GroupData['issues']> | null = null;
  let issuesKey = '';
  let issuesSource: RowSource | null = null;
  let open = new Uint8Array(0);
  /** Visible group rows in display order: node and display index. */
  let segNode = new Int32Array(0);
  let segTop = new Uint32Array(0);
  let segCount = 0;
  /** Display index of every node's row, -1 while an ancestor is closed. */
  let viewTop = new Int32Array(0);
  /** Rows before the total row. */
  let dataEnd = 0;
  let showTotal = false;
  let cursor = 0;
  let locNode = 0;
  let locOffset = 0;
  /** Position in `data.index` of every source row (built on first use). */
  let positions: Uint32Array | null = null;
  /** Innermost nodes in display order (built on first use). */
  let leaves: Uint32Array | null = null;

  // Reporting and painting
  let reportedData: GroupData | null = null;
  let reportedJson = '[]';
  const painted = new WeakMap<HTMLElement, string>();
  const applied = new WeakMap<Element, string>();
  const decorated = new Set<HTMLElement>();
  /** Cells that carry the indentation and toggle of a tree row. */
  const treeCells = new Set<HTMLElement>();
  let swallowClick = false;
  /** The band below the scrolling rows that shows the total row; made when a total is first shown. */
  let totalBand: HTMLElement | null = null;
  /** The element that carries this layer's listeners while connected. */
  /** Presses on a toggle that were acted on when the pointer went down. */
  const press = pressTracker();
  const onClickCapture = (event: Event): void => {
    const ended = press.ends();
    if (swallowClick) {
      // The click that ends a press on a tree toggle must not select the row.
      swallowClick = false;
      event.stopPropagation();
      return;
    }
    // A click that no press came before (`click()`, assistive technology) opens or closes the
    // row like a press does; which control it is on follows from its target.
    if (!ended) clickToggle(event as MouseEvent);
  };
  let integers: Intl.NumberFormat | null = null;
  let integersLocale = '\u0000';

  function resolve(columns: ColumnLookup): ResolvedGroup {
    if (resolvedFor !== groupInput || resolvedDefs !== columns.all) {
      resolved = normalizeGroup(groupInput, columns);
      resolvedFor = groupInput;
      resolvedDefs = columns.all;
    }
    return resolved;
  }

  function integer(value: number): string {
    const locale = String((host?.element as { locale?: string } | undefined)?.locale ?? '');
    if (!integers || locale !== integersLocale) {
      integersLocale = locale;
      try {
        integers = new Intl.NumberFormat(locale || undefined);
      } catch {
        integers = new Intl.NumberFormat();
      }
    }
    return integers.format(value);
  }

  // ---------------------------------------------------------------- tree issues

  /** The public, plain-data form of the repaired links: counts, and row ids instead of indices. */
  function copyIssues(found: NonNullable<GroupData['issues']> | null): AeGridTreeIssues {
    const source = issuesSource;
    const list = (count: number, rows: readonly number[]) => ({
      count,
      rowIds: source ? rows.slice(0, TREE_ISSUE_ROWS).map((index) => source.rowId(index)) : [],
    });
    return {
      missingParent: list(found ? found.missing : 0, found ? found.missingRows : []),
      selfParent: list(found ? found.self : 0, found ? found.selfRows : []),
      cycle: list(found ? found.cycle : 0, found ? found.cycleRows : []),
    };
  }

  /**
   * A new result arrived. The pipeline repairs parent links it cannot follow; say so once per
   * data and tree: one warning with the counts, and an event with the rows. Sorting, filtering
   * and expanding give new results with the same repairs, which are not reported again.
   */
  function reportTreeIssues(groups: GroupData): void {
    const found = groups.tree && groups.issues ? groups.issues : null;
    const total = found ? found.missing + found.self + found.cycle : 0;
    const key = found && total > 0 ? JSON.stringify(found) : '';
    const sameSource = issuesSource === groups.source;
    const had = issues !== null;
    issuesSource = groups.source;
    issues = total > 0 ? found : null;
    if (key === issuesKey && (sameSource || key === '')) return;
    issuesKey = key;
    if (found && total > 0) {
      const parts: string[] = [];
      const rows = (count: number) => `${count} ${count === 1 ? 'row' : 'rows'}`;
      if (found.missing > 0) {
        parts.push(
          `${rows(found.missing)} ${found.missing === 1 ? 'names' : 'name'} a parent that was not found`,
        );
      }
      if (found.self > 0) {
        parts.push(`${rows(found.self)} ${found.self === 1 ? 'names itself' : 'name themselves'}`);
      }
      if (found.cycle > 0) {
        parts.push(`${found.cycle} ${found.cycle === 1 ? 'loop was' : 'loops were'} cut`);
      }
      // Not through `warn()`, which logs a message once per page: every grid reports its own
      // data, once per distinct set of repairs.
      console.warn(
        `[ae-grid] tree: ${parts.join(', ')}. Those rows are shown as roots; grid.treeIssues lists them.`,
      );
    }
    if (total === 0 && !had) return;
    const detail = copyIssues(issues);
    // After the update that adopted the result (and, the first time, connected this layer).
    queueMicrotask(() => host?.emit('ae-grid-tree-issues', detail));
  }

  // ---------------------------------------------------------------- group tree

  /**
   * The group data of the rows on screen. Null when rows are not grouped, and also between an
   * assignment of new `data` and the pipeline's result for it, when the old groups are stale.
   */
  function live(): GroupData | null {
    return data && (!host || host.source === data.source) ? data : null;
  }

  function rowAt(d: GroupData, position: number): number {
    return d.index ? d.index[position] : position;
  }

  function levelCol(d: GroupData, node: number): Col {
    return d.query.levels[d.level[node]].col;
  }

  function keyOf(d: GroupData, node: number): AeGridGroupKey {
    // A tree row is identified by its row id.
    if (d.tree) return d.source.rowId(rowAt(d, node));
    const col = levelCol(d, node);
    return groupKey(d.source.value(rowAt(d, d.start[node]), col), col, d.sqlEmpty);
  }

  function pathOf(d: GroupData, node: number): AeGridGroupKey[] {
    // Pivot slice: the row groups of a pivot are named by their keys, like groups.
    if (d.paths) return d.paths.pathOf(node);
    if (d.tree) return [keyOf(d, node)];
    const path: AeGridGroupKey[] = [];
    for (let g = node; g >= 0; g = d.parent[g]) path.unshift(keyOf(d, g));
    return path;
  }

  /** The node with this key path, or -1. Walks the siblings of each level once. */
  function findNode(d: GroupData, path: readonly AeGridGroupKey[]): number {
    if (d.paths) return d.paths.find(path);
    if (d.tree) {
      const id = path[0];
      if (path.length !== 1 || (typeof id !== 'string' && typeof id !== 'number')) return -1;
      return positionOf(d, d.source.indexOfId(id));
    }
    if (path.length > d.depth) return -1;
    let from = 0;
    let to = d.nodeCount;
    let node = -1;
    for (const key of path) {
      const want = keyToken(key);
      let found = -1;
      for (let c = from; c < to; c += d.size[c]) {
        if (keyToken(keyOf(d, c)) === want) {
          found = c;
          break;
        }
      }
      if (found < 0) return -1;
      node = found;
      from = found + 1;
      to = found + d.size[found];
    }
    return node;
  }

  /** Set every node to the default state, then flip the remembered ones that exist in this result. */
  function applyExpansion(d: GroupData): void {
    open = new Uint8Array(d.nodeCount);
    if (defaultExpanded) open.fill(1);
    if (toggled.size === 0 || d.nodeCount === 0) return;
    if (d.tree) {
      for (const path of toggled.values()) {
        const node = findNode(d, path);
        if (node >= 0) open[node] = defaultExpanded ? 0 : 1;
      }
      return;
    }
    const root: Trie = { hit: false, next: new Map() };
    for (const path of toggled.values()) {
      if (path.length > d.depth) continue;
      let at = root;
      for (const key of path) {
        const token = keyToken(key);
        let next = at.next.get(token);
        if (!next) {
          next = { hit: false, next: new Map() };
          at.next.set(token, next);
        }
        at = next;
      }
      at.hit = true;
    }
    const flipped = defaultExpanded ? 0 : 1;
    const walk = (trie: Trie, from: number, to: number): void => {
      for (let c = from; c < to; c += d.size[c]) {
        const next = trie.next.get(keyToken(keyOf(d, c)));
        if (!next) continue;
        if (next.hit) open[c] = flipped;
        if (next.next.size > 0) walk(next, c + 1, c + d.size[c]);
      }
    };
    walk(root, 0, d.nodeCount);
  }

  /** Lay out the visible group rows. Cost: one step per visible group, none per data row. */
  function rebuild(d: GroupData): void {
    const G = d.nodeCount;
    if (segNode.length < G) {
      segNode = new Int32Array(G);
      segTop = new Uint32Array(G);
    }
    if (viewTop.length !== G) viewTop = new Int32Array(G);
    viewTop.fill(-1);
    // In a tree every node is one row and none has rows of its own.
    const innermost = d.tree ? -1 : d.depth - 1;
    let rows = 0;
    let segments = 0;
    for (let g = 0; g < G;) {
      segNode[segments] = g;
      segTop[segments++] = rows;
      viewTop[g] = rows++;
      if (open[g]) {
        if (d.level[g] === innermost) rows += d.count[g];
        g++;
      } else {
        g += d.size[g];
      }
    }
    segCount = segments;
    dataEnd = d.depth === 0 ? d.rowCount : rows;
    // A tree has no aggregates to total.
    showTotal = grandTotal && !d.tree;
    cursor = 0;
  }

  /**
   * Find the visible group row at or above display index `i`. Sets `locNode` and `locOffset`
   * (0 for the group row itself, otherwise the one-based position of a data row in the group).
   */
  function locate(i: number): boolean {
    if (!(i >= 0) || i >= dataEnd || segCount === 0) return false;
    let s = cursor;
    if (s >= segCount || segTop[s] > i || (s + 1 < segCount && segTop[s + 1] <= i)) {
      if (s + 1 < segCount && segTop[s + 1] <= i && (s + 2 >= segCount || segTop[s + 2] > i)) {
        // The next group: the common case when rows are read in order.
        s++;
      } else {
        let lo = 0;
        let hi = segCount - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >>> 1;
          if (segTop[mid] <= i) lo = mid;
          else hi = mid - 1;
        }
        s = lo;
      }
    }
    cursor = s;
    locNode = segNode[s];
    locOffset = i - segTop[s];
    return true;
  }

  /** The innermost group containing position `p` of `data.index`. */
  function leafAt(d: GroupData, p: number): number {
    if (!leaves) {
      const innermost = d.depth - 1;
      let count = 0;
      for (let g = 0; g < d.nodeCount; g++) if (d.level[g] === innermost) count++;
      leaves = new Uint32Array(count);
      count = 0;
      for (let g = 0; g < d.nodeCount; g++) if (d.level[g] === innermost) leaves[count++] = g;
    }
    let lo = 0;
    let hi = leaves.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (d.start[leaves[mid]] <= p) lo = mid;
      else hi = mid - 1;
    }
    return leaves[lo];
  }

  function positionOf(d: GroupData, source: number): number {
    if (!(source >= 0)) return -1;
    if (!d.index) return source < d.rowCount ? source : -1;
    if (!positions) {
      positions = new Uint32Array(d.source.rowCount).fill(NONE);
      for (let p = 0; p < d.index.length; p++) positions[d.index[p]] = p;
    }
    const p = source < positions.length ? positions[source] : NONE;
    return p === NONE ? -1 : p;
  }

  /** Quick slice: the nodes without a parent, for pagination that keeps groups whole. */
  let topNodes: Uint32Array | null = null;
  let topNodesOf: GroupData | null = null;
  function topRows(d: GroupData): RowView['topRows'] {
    if (d.depth === 0 && !d.tree) return undefined;
    return {
      get count() {
        return d.topCount;
      },
      at(ordinal) {
        if (topNodesOf !== d || !topNodes) {
          topNodes = new Uint32Array(d.topCount);
          let k = 0;
          for (let g = 0; g < d.nodeCount && k < topNodes.length; g += d.size[g]) topNodes[k++] = g;
          topNodesOf = d;
        }
        return ordinal >= 0 && ordinal < topNodes.length ? viewTop[topNodes[ordinal]] : dataEnd;
      },
    };
  }

  function createView(d: GroupData): RowView {
    return {
      rowCount: dataEnd + (showTotal ? 1 : 0),
      groups: d,
      // Quick slice
      topRows: topRows(d),
      kindAt(i) {
        if (showTotal && i === dataEnd) return ROW_TOTAL;
        if (d.depth === 0 || d.tree) return ROW_DATA;
        return locate(i) && locOffset === 0 ? ROW_GROUP : ROW_DATA;
      },
      sourceAt(i) {
        if (!(i >= 0) || i >= dataEnd) return -1;
        if (d.depth === 0) return rowAt(d, i);
        if (d.tree) return locate(i) ? rowAt(d, locNode) : -1;
        if (!locate(i) || locOffset === 0) return -1;
        return rowAt(d, d.start[locNode] + locOffset - 1);
      },
      viewIndexOf(source) {
        if (!(source >= 0)) return -1;
        const p = positionOf(d, source);
        if (p < 0 || d.depth === 0) return p;
        if (d.tree) return viewTop[p];
        const leaf = leafAt(d, p);
        const top = viewTop[leaf];
        return top < 0 || !open[leaf] ? -1 : top + 1 + p - d.start[leaf];
      },
      payloadAt(i) {
        if (showTotal && i === dataEnd) return { type: 'total', count: d.rowCount };
        if (d.depth === 0 || d.tree || !locate(i) || locOffset !== 0) return undefined;
        return {
          type: 'group',
          node: locNode,
          level: d.level[locNode],
          count: d.count[locNode],
          expanded: open[locNode] === 1,
        };
      },
    };
  }

  // ---------------------------------------------------------------- values

  function aggregateValue(d: GroupData, a: number, node: number): AeGridAggregateValue {
    const result = d.aggs[a];
    const value = result.values[node];
    if (result.kind === 'row') {
      return (value as number) < 0
        ? null
        : (d.source.value(value as number, d.query.aggregates[a].col) ?? null);
    }
    if (result.kind === 'big') return value ?? null;
    return value !== value ? null : value;
  }

  function aggregateText(d: GroupData, a: number, node: number, formatter: ValueFormatter): string {
    const spec = d.query.aggregates[a];
    const value = aggregateValue(d, a, node);
    if (value === null) return '';
    if (spec.fn === 'count' || spec.fn === 'countDistinct') return integer(value as number);
    return formatter.format(value, spec.col);
  }

  function aggregatesOf(d: GroupData, node: number): Record<string, AeGridAggregateValue> {
    const out: Record<string, AeGridAggregateValue> = {};
    for (let a = 0; a < d.query.aggregates.length; a++) {
      out[d.query.aggregates[a].col.id] = aggregateValue(d, a, node);
    }
    return out;
  }

  function keyText(d: GroupData, node: number, formatter: ValueFormatter): string {
    const col = levelCol(d, node);
    const value = d.source.value(rowAt(d, d.start[node]), col);
    const key = groupKey(value, col, d.sqlEmpty);
    return key === null
      ? msg('groupEmpty')
      : key === ''
        ? msg('groupEmptyText')
        : formatter.format(value, col);
  }

  function groupInfo(d: GroupData, node: number, formatter: ValueFormatter): AeGridGroupInfo {
    const path = pathOf(d, node);
    return {
      column: levelCol(d, node).id,
      key: path[path.length - 1],
      path,
      text: keyText(d, node, formatter),
      level: d.level[node],
      count: d.count[node],
      childCount: d.level[node] === d.depth - 1 ? d.count[node] : d.childCount[node],
      expanded: open[node] === 1,
      aggregates: aggregatesOf(d, node),
    };
  }

  // ---------------------------------------------------------------- expansion

  function remember(path: AeGridGroupKey[], expanded: boolean): void {
    if (path.some((key) => typeof key === 'string' && key.length > MAX_KEY_TEXT)) return;
    const token = pathToken(path);
    toggled.delete(token);
    if (expanded === defaultExpanded) return;
    toggled.set(token, path);
    if (toggled.size > MAX_TOGGLED) {
      toggled.delete(toggled.keys().next().value as string);
      warn(
        `more than ${MAX_TOGGLED} groups differ from the default expansion; the oldest are not remembered`,
      );
    }
  }

  /** The group the active cell belongs to: its own node for a group row, else the innermost group. */
  function activeNode(): number {
    const d = live();
    const active = host?.active;
    if (!d || !active || d.depth === 0 || !locate(active.row)) return -1;
    return locNode;
  }

  /** After the layout changed, put the active cell back on its row, or on the closed group hiding it. */
  function restoreActive(node: number, wasGroupRow: boolean): void {
    const d = live();
    const h = host;
    const active = h?.active;
    if (!d || !h || !active || node < 0 || node >= d.nodeCount) return;
    let target = -1;
    if (!wasGroupRow && viewTop[node] >= 0 && open[node]) return;
    let g = node;
    while (g >= 0 && viewTop[g] < 0) g = d.parent[g];
    if (g >= 0) target = viewTop[g];
    if (target >= 0 && target !== active.row) h.setActive(target, active.col.col.id, false);
  }

  /** Show the new expansion state and report it. */
  function changed(node: number, expanded: boolean, source: AeGridChangeSource): void {
    const h = host;
    const d = data;
    if (!h) return;
    const anchor = activeNode();
    const wasGroupRow = anchor >= 0 && locOffset === 0;
    h.refreshView();
    restoreActive(anchor, wasGroupRow);
    h.repaint();
    h.viewChanged('expand', source);
    h.emit('ae-grid-expand', {
      rowIndex: d && node >= 0 ? viewTop[node] : -1,
      path: d && node >= 0 ? pathOf(d, node) : null,
      expanded,
      rowCount: h.view.rowCount,
      source,
    } satisfies AeGridExpandEventDetail);
  }

  function setNode(node: number, expanded: boolean, source: AeGridChangeSource): void {
    const d = live();
    if (!d || node < 0 || node >= d.nodeCount || (open[node] === 1) === expanded) return;
    if (d.tree && d.childCount[node] === 0) return;
    open[node] = expanded ? 1 : 0;
    remember(pathOf(d, node), expanded);
    changed(node, expanded, source);
  }

  // ---------------------------------------------------------------- painting

  function element(tag: string, name: string, text?: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = name;
    el.setAttribute('part', name);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  /** The backdrop of a pane of pinned columns in a group row or the total row. */
  function paneFill(width: number): HTMLElement {
    const fill = document.createElement('span');
    fill.className = 'group-pin-fill';
    fill.setAttribute('aria-hidden', 'true');
    fill.style.width = `${width}px`;
    return fill;
  }

  /** Fill the full-width cell of a group row or of the total row. */
  function paint(cell: HTMLElement, viewIndex: number, state: RenderState): void {
    const d = live();
    const h = host;
    if (!d || !h) return;
    const total = showTotal && viewIndex === dataEnd;
    if (!total && (!locate(viewIndex) || locOffset !== 0)) return;
    const node = total ? d.nodeCount : locNode;
    const key = `${viewIndex}|${node}|${state.contentVersion}|${state.layout.version}`;
    if (painted.get(cell) === key) return;
    painted.set(cell, key);
    cell.classList.add('group-cell');

    const lead = element('span', 'group-lead');
    if (total) {
      lead.append(element('span', 'group-label', msg('total')));
      lead.append(
        element('span', 'group-count', msg('groupCount', { count: integer(d.rowCount) })),
      );
    } else {
      const toggle = element('span', 'group-toggle');
      toggle.setAttribute('aria-hidden', 'true');
      const col = levelCol(d, node);
      lead.append(
        toggle,
        element(
          'span',
          'group-label',
          msg('groupLabel', { column: col.header, value: keyText(d, node, h) }),
        ),
        element('span', 'group-count', msg('groupCount', { count: integer(d.count[node]) })),
      );
    }
    const children: HTMLElement[] = [lead];
    // Aggregates of pinned columns sit in a holder that sticks to its edge like a pinned cell.
    const pinStart = document.createElement('span');
    pinStart.className = 'group-pin group-pin-start';
    const pinEnd = document.createElement('span');
    pinEnd.className = 'group-pin group-pin-end';
    const layout = state.layout;
    // The panes of the pinned columns are opaque in these rows too: the aggregates of the
    // columns between them scroll under a backdrop, as the cells of a data row scroll under its
    // pinned cells. The backdrop comes first in its holder, under what the holder shows.
    if (layout.leftWidth > 0) pinStart.append(paneFill(layout.leftWidth));
    if (layout.rightWidth > 0) pinEnd.append(paneFill(layout.rightWidth));
    // Row features slice: a group row and the total row are rows of the view and show their
    // number in the row number column, like data rows; the label starts after that column.
    const numbers = layout.cols.find((laid) => laid.col.special === 'rownum');
    const own = numbers ? numbers.x + numbers.width : 0;
    if (numbers) {
      const number = document.createElement('span');
      number.className = 'group-row-number';
      number.style.cssText = `inset-inline-start:${numbers.x}px;width:${numbers.width}px`;
      // Read like the cell of a data row: the name of the column, then the number.
      const name = document.createElement('span');
      name.className = 'visually-hidden';
      name.textContent = msg('rowNumberLabel');
      number.append(name, state.specialText(viewIndex, numbers.col));
      pinStart.append(number);
    }
    lead.style.marginInlineStart = own ? `${own}px` : '';
    lead.style.insetInlineStart = own ? `${own}px` : '';
    let firstX = Infinity;
    let firstValue: HTMLElement | null = null;
    let firstEnd = 0;
    for (const laid of layout.cols) {
      const fn = laid.col.aggregate;
      if (!fn) continue;
      const a = d.query.aggregates.findIndex(
        (spec: AggregateSpec) => spec.col.id === laid.col.id && spec.fn === fn,
      );
      if (a < 0) continue;
      const x =
        laid.region === 0
          ? laid.x
          : laid.region === 1
            ? layout.leftWidth + laid.x
            : layout.leftWidth + layout.centerWidth + laid.x;
      const value = element('span', 'group-value');
      if (x < firstX) {
        firstX = x;
        firstValue = value;
        firstEnd = x + laid.width;
      }
      value.setAttribute('data-column-id', laid.col.id);
      value.style.cssText =
        laid.region === 2
          ? `inset-inline-end:${layout.rightWidth - laid.x - laid.width}px;width:${laid.width}px;text-align:${laid.col.align}`
          : `inset-inline-start:${x}px;width:${laid.width}px;text-align:${laid.col.align}`;
      // Screen readers hear which column and function a number belongs to.
      const name = document.createElement('span');
      name.className = 'visually-hidden';
      name.textContent = msg('aggregateLabel', {
        column: laid.col.header,
        aggregate: msg(FN_LABEL[fn]),
      });
      value.append(name, aggregateText(d, a, node, h));
      if (laid.region === 0) pinStart.append(value);
      else if (laid.region === 2) pinEnd.append(value);
      else children.push(value);
    }
    if (pinStart.firstChild) children.unshift(pinStart);
    if (pinEnd.firstChild) children.push(pinEnd);
    // Aggregates slice: the label never covers a value. Up to the first value's column the label
    // has the row to itself; when that column starts under the label (it is the first column, or
    // close to it), the two share it: the value keeps the end of the column, to the size of a
    // number, and the label is cut short in front of it.
    // `leadWidth` is where the label ends, measured like the columns: from the start of the row.
    let leadWidth = firstX === Infinity ? Infinity : Math.max(MIN_LEAD_WIDTH + own, firstX);
    if (firstValue && firstX < leadWidth) {
      const room = Math.min(SHARED_VALUE_WIDTH, Math.max(0, (firstEnd - firstX) * 0.6));
      leadWidth = Math.max(MIN_SHARED_LEAD + own, firstEnd - room);
      const style = (firstValue as HTMLElement).style;
      style.paddingInlineStart = `${Math.max(0, leadWidth - firstX)}px`;
      style.textAlign = 'end';
    }
    lead.style.maxWidth =
      leadWidth === Infinity ? (own ? `calc(100% - ${own}px)` : '') : `${leadWidth - own}px`;
    cell.replaceChildren(...children);
  }

  const ROW_ATTRIBUTES = ['aria-level', 'aria-posinset', 'aria-setsize', 'aria-expanded'];

  /**
   * Aggregates slice: display index of the total row, which is pinned to the bottom of the
   * viewport, or -1. It is the last row of the view: the grand-total row of a grouped grid, or
   * the total row of a pivot.
   */
  function pinnedIndex(d: GroupData | null): number {
    if (!d) return -1;
    if (showTotal) return dataEnd;
    const node = d.tree && d.totalNode !== undefined ? d.totalNode : -1;
    return node >= 0 && node < viewTop.length ? viewTop[node] : -1;
  }

  /**
   * Show the total row in its band below the scrolling rows (and below the rows pinned there),
   * so it stays in view. The band holds the place; the row stays a row of the view.
   */
  function syncPinned(d: GroupData | null): number {
    const h = host;
    const pin = pinnedIndex(d);
    if (!h) return pin;
    if (pin >= 0 && !totalBand) totalBand = h.band('bottom', TOTAL_BAND, TOTAL_BAND_ORDER);
    if (totalBand) {
      // An empty row group would be an ARIA error.
      totalBand.hidden = pin < 0;
      // With pages the total row is outside the page and has no height among its rows; the
      // band needs the height the row has.
      h.setBand(TOTAL_BAND, pin < 0 ? 0 : (h.metrics.whole ?? h.metrics).height(pin), 0);
    }
    h.setBandRow(TOTAL_BAND, pin);
    return pin;
  }

  function undecorate(row: HTMLElement): void {
    for (const name of ROW_ATTRIBUTES) row.removeAttribute(name);
    row.classList.remove('group-row', 'total-row');
    row.setAttribute('part', 'row');
    row.style.removeProperty('--_level');
    applied.delete(row);
  }

  /**
   * Give the rendered rows their treegrid attributes. Row elements are recycled between kinds, so
   * this runs after every paint over the (bounded) rendered rows and writes only what changed.
   */
  /** The column whose cells show a tree row's indentation and toggle: the first data column. */
  function treeColumnId(): string | undefined {
    return host?.layout.cols.find((laid) => !laid.col.special)?.col.id;
  }

  function decorate(): void {
    const h = host;
    if (!h) return;
    // Server slice: the levels of a server are drawn and described by the remote layer.
    if (h.view.serverLevels) {
      for (const row of decorated) undecorate(row);
      decorated.clear();
      return;
    }
    const d = live();
    const role = h.element.getAttribute('role');
    const wanted = d && d.depth > 0 ? 'treegrid' : 'grid';
    if ((role === 'grid' || role === 'treegrid') && role !== wanted) {
      h.element.setAttribute('role', wanted);
    }
    const treeColumn = d && d.tree ? treeColumnId() : undefined;
    const treeSeen = new Set<HTMLElement>();
    syncPinned(d);
    const rollSeen = new Set<HTMLElement>();
    if (!d) {
      for (const row of decorated) undecorate(row);
      decorated.clear();
    } else {
      const view = h.view;
      // The scrolling rows, and the total row in its band.
      const rendered = totalBand ? [...h.body.children, ...totalBand.children] : h.body.children;
      for (const child of rendered) {
        if (child.getAttribute('role') !== 'row') continue;
        const row = child as HTMLElement;
        const i = h.viewIndexOf(row);
        if (i < 0) continue;
        let signature = 'data';
        let kind = ROW_DATA;
        if (showTotal && i === dataEnd) {
          kind = ROW_TOTAL;
          signature = 'total';
        } else if (d.depth > 0 && i < view.rowCount && locate(i)) {
          const g = locNode;
          const set = d.parent[g] < 0 ? d.topCount : d.childCount[d.parent[g]];
          if (d.tree) {
            const state = d.childCount[g] === 0 ? 'leaf' : open[g] ? '1' : '0';
            signature = `tree|${d.level[g]}|${d.pos[g]}|${set}|${state}`;
            // Pivot slice: the total row of a pivot is a row of the tree.
            if (g === d.totalNode) kind = ROW_TOTAL;
            // The renderer resets a cell's classes whenever it lays it out, so the tree cell is
            // checked on every paint rather than remembered.
            const cell = treeColumn === undefined ? null : h.cellElement(i, treeColumn);
            if (cell) {
              markTreeCell(cell, state === 'leaf' ? 'leaf' : state === '1' ? 'open' : 'closed');
              treeSeen.add(cell);
            }
            // Aggregates slice: a row with children shows the aggregates of its subtree in the
            // columns that have one. Like the tree cell, checked on every paint.
            if (state !== 'leaf' && d.aggs.length > 0 && !d.paths) {
              for (let a = 0; a < d.query.aggregates.length; a++) {
                // The column that shows the hierarchy keeps the row's own text: it names the row.
                if (d.query.aggregates[a].col.id === treeColumn) continue;
                const rolled = h.cellElement(i, d.query.aggregates[a].col.id);
                // A cell that is being edited holds its editor, not text.
                if (!rolled || rolled.firstElementChild) continue;
                const text = aggregateText(d, a, g, h);
                if (rolled.textContent !== text) rolled.textContent = text;
                if (!rolled.hasAttribute('data-rollup')) rolled.setAttribute('data-rollup', '');
                rollSeen.add(rolled);
              }
            }
          } else if (locOffset === 0) {
            kind = ROW_GROUP;
            signature = `group|${d.level[g]}|${d.pos[g]}|${set}|${open[g]}`;
          } else {
            signature = `data|${d.depth}|${locOffset}|${d.count[g]}`;
          }
        }
        if (kind === ROW_TOTAL) signature += '|total';
        if (applied.get(row) === signature) continue;
        applied.set(row, signature);
        decorated.add(row);
        const parts = signature.split('|');
        row.classList.toggle('group-row', kind === ROW_GROUP);
        row.classList.toggle('total-row', kind === ROW_TOTAL);
        row.setAttribute(
          'part',
          kind === ROW_GROUP ? 'row group-row' : kind === ROW_TOTAL ? 'row total-row' : 'row',
        );
        if (parts.length < 4) {
          for (const name of ROW_ATTRIBUTES) row.removeAttribute(name);
          row.style.removeProperty('--_level');
          continue;
        }
        row.setAttribute('aria-level', String(Number(parts[1]) + 1));
        row.setAttribute('aria-posinset', parts[2]);
        row.setAttribute('aria-setsize', parts[3]);
        if (parts[4] === '1' || parts[4] === '0') {
          row.setAttribute('aria-expanded', parts[4] === '1' ? 'true' : 'false');
        } else {
          row.removeAttribute('aria-expanded');
        }
        if (parts[0] === 'data') row.style.removeProperty('--_level');
        else row.style.setProperty('--_level', parts[1]);
      }
    }
    // Aggregates slice: cells that showed a roll-up and now belong to a row without one get
    // their own text back.
    for (const cell of h.body.querySelectorAll<HTMLElement>('[data-rollup]')) {
      if (rollSeen.has(cell)) continue;
      cell.removeAttribute('data-rollup');
      const rowEl = cell.parentElement as HTMLElement;
      const at = h.viewIndexOf(rowEl);
      const laid = h.layout.byId.get(cell.getAttribute('data-column-id') ?? '');
      const source = h.view.sourceAt(at);
      if (laid && source >= 0 && !cell.firstElementChild) {
        cell.textContent = h.text(source, laid.col);
      }
    }
    // Cells that are no longer the tree cell of a rendered tree row lose their marks.
    for (const cell of treeCells) {
      if (treeSeen.has(cell)) continue;
      unmarkTreeCell(cell);
      treeCells.delete(cell);
    }
    for (const cell of treeSeen) treeCells.add(cell);
  }

  /** Report a change of the applied grouping once it is on screen. */
  function report(): void {
    const h = host;
    if (!h || data === reportedData) return;
    reportedData = data;
    const items = data ? data.query.items : [];
    const json = JSON.stringify(items);
    if (json === reportedJson) return;
    reportedJson = json;
    h.emit('ae-grid-group', {
      group: items.map((item) => ({ ...item })),
      rowCount: h.view.rowCount,
      source: groupSource,
    } satisfies AeGridGroupEventDetail);
    announce(
      data && data.depth > 0
        ? h.msg('groupedByLevels', {
            columns: data.query.levels
              .map((level: GroupLevelSpec) => level.col.header)
              .join(h.msg('listJoin')),
          })
        : h.msg('groupingCleared'),
    );
  }

  // ---------------------------------------------------------------- input

  function rowIndexOf(event: Event): number {
    const body = host?.body;
    for (const target of event.composedPath()) {
      if (target === body) break;
      if (target instanceof HTMLElement && target.getAttribute('role') === 'row') {
        return host ? host.viewIndexOf(target) : -1;
      }
    }
    return -1;
  }

  function onToggle(event: Event): boolean {
    return fromClass(event, 'group-toggle');
  }

  /** A click on the toggle of a group row or a tree row, without a press before it. */
  function clickToggle(event: MouseEvent): void {
    const d = live();
    const h = host;
    if (!d || !h || event.button !== 0) return;
    const i = rowIndexOf(event);
    if (i < 0 || i >= h.view.rowCount) return;
    if (d.tree) {
      if (!fromClass(event, 'tree-toggle')) return;
      const colId = treeColumnId();
      if (colId === undefined || !locate(i) || d.childCount[locNode] === 0) return;
      const node = locNode;
      // Like the click of a press on the toggle: it selects no row and edits no cell.
      event.stopPropagation();
      h.setActive(i, colId, holdsFocus(h.body));
      setNode(node, open[node] === 0, 'user');
      return;
    }
    if (h.view.kindAt(i) === ROW_DATA || !onToggle(event)) return;
    if (!locate(i) || locOffset !== 0) return;
    const node = locNode;
    const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
    if (colId !== undefined) h.setActive(i, colId, holdsFocus(h.body));
    setNode(node, open[node] === 0, 'user');
  }

  const onDoubleClick = (event: MouseEvent): void => {
    const i = rowIndexOf(event);
    const d = live();
    if (!d || d.depth === 0 || d.tree || onToggle(event) || !locate(i) || locOffset !== 0) return;
    setNode(locNode, open[locNode] === 0, 'user');
  };

  return {
    name: 'grouping',

    connect(h) {
      host = h;
      h.setRowPainter(ROW_GROUP, { paint });
      h.setRowPainter(ROW_TOTAL, { paint });
      h.body.addEventListener('dblclick', onDoubleClick);
      h.body.addEventListener('click', onClickCapture, true);
    },

    extendQuery(query: PipelineQuery, columns: ColumnLookup) {
      const { items, cols } = resolve(columns);
      const next = cols.map((col) => col.id).join('\u0000');
      if (groupChanged) {
        // Other columns form other groups: what was remembered no longer applies.
        groupChanged = false;
        if (signature !== undefined && signature !== next) toggled.clear();
      }
      signature = next;
      const aggregates: AggregateSpec[] = [];
      for (const col of columns.all) {
        if (col.aggregate && !col.special) aggregates.push({ col, fn: col.aggregate });
      }
      if (tree) {
        if (cols.length > 0) warn('group is ignored while tree is set');
        // Aggregates slice: rows with children show the aggregates of their subtree.
        query.tree = {
          parentField: tree.parentField ?? '',
          pathField: tree.pathField,
          pathDelimiter: tree.pathDelimiter,
          aggregates,
        };
        return;
      }
      if (cols.length === 0 && !grandTotal) return;
      const levels: GroupLevelSpec[] = cols.map((col, k) => {
        const item = items[k];
        const sorted = query.sort.find((entry) => entry.col.id === col.id);
        return {
          col,
          direction: item.direction ?? sorted?.direction ?? 'asc',
          nulls: sorted?.nulls ?? 'last',
          order: item.orderBy ?? 'key',
          orderAggregate:
            item.orderBy === 'aggregate'
              ? aggregates.findIndex((spec) => spec.col.id === item.orderColumn)
              : -1,
          // Quick slice
          limit: item.limit,
          limitLevel: item.limitScope === 'level',
        };
      });
      query.group = { levels, aggregates, items: items.map((item) => ({ ...item })) };
    },

    shapesRows(columns) {
      return tree !== null || grandTotal || resolve(columns).cols.length > 0;
    },

    transformView(view) {
      const groups = view.groups;
      if (!groups) {
        data = null;
        positions = leaves = null;
        // Server slice: the total row of a server's groups is the remote layer's.
        if (!view.serverLevels) syncPinned(null);
        issues = null;
        issuesKey = '';
        return view;
      }
      if (groups !== data) {
        data = groups;
        positions = leaves = null;
        applyExpansion(groups);
        reportTreeIssues(groups);
      }
      rebuild(groups);
      syncPinned(groups);
      return createView(groups);
    },

    viewState(columns) {
      const { items } = resolve(columns);
      const state: Record<string, unknown> = {};
      if (items.length > 0) state.group = items.map((item) => ({ ...item }));
      if ((items.length > 0 || tree || pivoting) && (defaultExpanded || toggled.size > 0)) {
        state.expansion = {
          default: defaultExpanded ? 'expanded' : 'collapsed',
          toggled: [...toggled.values()].map((path) => path.slice()),
        };
      }
      if (grandTotal) state.grandTotal = true;
      return state;
    },

    applyView(view) {
      const was = groupInput !== undefined || grandTotal;
      groupInput = view.group === null ? undefined : view.group;
      groupSource = 'api';
      // The remembered groups come with the view; they are not cleared for the new levels.
      groupChanged = false;
      signature = undefined;
      if (view.grandTotal !== undefined && typeof view.grandTotal !== 'boolean') {
        warn('view.grandTotal must be a boolean and was ignored');
      }
      grandTotal = view.grandTotal === true;
      defaultExpanded = false;
      toggled.clear();
      const expansion = view.expansion;
      if (isObject(expansion)) {
        if (expansion.default === 'expanded') defaultExpanded = true;
        else if (expansion.default !== undefined && expansion.default !== 'collapsed') {
          warn('view.expansion.default must be "collapsed" or "expanded"');
        }
        if (Array.isArray(expansion.toggled)) {
          if (expansion.toggled.length > MAX_TOGGLED) {
            warn(`view.expansion.toggled: only the first ${MAX_TOGGLED} groups are used`);
          }
          for (const raw of expansion.toggled.slice(0, MAX_TOGGLED)) {
            const path = normalizePath(raw);
            if (path) toggled.set(pathToken(path), path);
            else warn(`view.expansion.toggled: ${describe(raw)} is not a key path and was ignored`);
          }
        } else if (expansion.toggled !== undefined) {
          warn('view.expansion.toggled must be an array of key paths and was ignored');
        }
      } else if (expansion !== undefined && expansion !== null) {
        warn('view.expansion must be an object and was ignored');
      }
      return was || groupInput !== undefined || grandTotal || tree !== null;
    },

    keydown(event, active: CellRef | null) {
      const d = live();
      const h = host;
      if (!d || !h || d.depth === 0 || !active || active.row < 0) return false;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (!locate(active.row)) return false;
      const node = locNode;
      const colId = active.col.col.id;
      const rtl = getComputedStyle(h.element).direction === 'rtl';
      const forward = event.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
      const backward = event.key === (rtl ? 'ArrowRight' : 'ArrowLeft');
      if (d.tree) {
        // A tree row has cells: its toggle lives in the tree cell, the other cells navigate.
        if (colId !== treeColumnId()) return false;
        const parentNode = d.childCount[node] > 0;
        if (event.key === 'Enter' || event.key === ' ') {
          const selects = (h.element as { selectionMode?: string }).selectionMode !== 'none';
          if (!parentNode || (event.key === ' ' && selects)) return false;
          setNode(node, open[node] === 0, 'user');
          return true;
        }
        if (forward && parentNode && !open[node]) {
          setNode(node, true, 'user');
          return true;
        }
        if (backward && parentNode && open[node]) {
          setNode(node, false, 'user');
          return true;
        }
        if (backward && active.col.index === 0 && d.parent[node] >= 0) {
          h.setActive(viewTop[d.parent[node]], colId, true);
          return true;
        }
        return false;
      }
      if (locOffset > 0) {
        // A data row: from its first cell, the backward arrow goes up to the row's group.
        if (!backward || active.col.index !== 0) return false;
        h.setActive(viewTop[node], colId, true);
        return true;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        setNode(node, open[node] === 0, 'user');
        return true;
      }
      if (forward) {
        if (!open[node]) setNode(node, true, 'user');
        else h.setActive(active.row + 1, colId, true);
        return true;
      }
      if (backward) {
        if (open[node]) setNode(node, false, 'user');
        else if (d.parent[node] >= 0) h.setActive(viewTop[d.parent[node]], colId, true);
        return true;
      }
      return false;
    },

    pointerdown(event, hit) {
      const d = live();
      const h = host;
      swallowClick = false;
      press.begin();
      if (d && h && d.tree) {
        // A press on the toggle in front of a tree cell's text.
        if (!hit || hit.row < 0 || event.button !== 0 || hit.col.col.id !== treeColumnId()) {
          return false;
        }
        const cell = h.cellElement(hit.row, hit.col.col.id);
        if (!cell || !locate(hit.row) || d.childCount[locNode] === 0) return false;
        const node = locNode;
        if (!pressedTreeToggle(cell, event)) return false;
        h.setActive(hit.row, hit.col.col.id, true);
        swallowClick = true;
        window.addEventListener('pointerup', () => setTimeout(() => (swallowClick = false), 0), {
          once: true,
        });
        press.acted();
        setNode(node, open[node] === 0, 'user');
        return true;
      }
      if (!d || !h || hit || event.button !== 0) return false;
      const i = rowIndexOf(event);
      if (i < 0 || i >= h.view.rowCount || h.view.kindAt(i) === ROW_DATA) return false;
      const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
      if (colId === undefined) return false;
      h.setActive(i, colId, true);
      if (onToggle(event) && locate(i) && locOffset === 0) {
        press.acted();
        setNode(locNode, open[locNode] === 0, 'user');
      }
      return true;
    },

    afterPaint() {
      decorate();
      report();
    },

    group(columns) {
      return resolve(columns).items.map((item) => ({ ...item }));
    },

    setGroup(input, source) {
      groupInput = input === null ? undefined : input;
      groupSource = source;
      groupChanged = true;
    },

    get grandTotal() {
      return grandTotal;
    },

    setGrandTotal(on) {
      grandTotal = on;
    },

    setAll(expanded, source) {
      if (defaultExpanded === expanded && toggled.size === 0) return;
      defaultExpanded = expanded;
      toggled.clear();
      open.fill(expanded ? 1 : 0);
      changed(-1, expanded, source);
      if (host && data && data.depth > 0) {
        announce(
          host.msg(
            data.tree
              ? expanded
                ? 'allRowsExpanded'
                : 'allRowsCollapsed'
              : expanded
                ? 'allGroupsExpanded'
                : 'allGroupsCollapsed',
          ),
        );
      }
    },

    setRowExpanded(rowIndex, expanded, source) {
      const d = live();
      if (!d || d.depth === 0 || !locate(rowIndex) || locOffset !== 0) return false;
      if (d.tree && d.childCount[locNode] === 0) return false;
      setNode(locNode, expanded, source);
      return true;
    },

    setGroupExpanded(input, expanded, source) {
      const path = normalizePath(input);
      if (!path) {
        warn(`group key path ${describe(input)} was ignored`);
        return;
      }
      if (tree && path.length !== 1) {
        warn('with tree data a row is named by one id: [rowId]');
        return;
      }
      const d = live();
      const node = d ? findNode(d, path) : -1;
      if (node >= 0) {
        setNode(node, expanded, source);
        return;
      }
      // Not in the current rows (filtered out, or not grouped yet): remember it for when it is.
      remember(path, expanded);
      host?.viewChanged('expand', source);
    },

    describeRow(rowIndex, formatter) {
      const d = live();
      if (!d) return null;
      if (showTotal && rowIndex === dataEnd) {
        return {
          kind: 'total',
          rowId: null,
          data: null,
          count: d.rowCount,
          aggregates: aggregatesOf(d, d.nodeCount),
        };
      }
      if (d.depth === 0 || d.tree || !locate(rowIndex) || locOffset !== 0) return null;
      return { kind: 'group', rowId: null, data: null, group: groupInfo(d, locNode, formatter) };
    },

    get tree() {
      return tree ? { ...tree } : null;
    },

    setTree(input) {
      let next: AeGridTree | null = null;
      if (isObject(input) && typeof input.parentField === 'string' && input.parentField !== '') {
        next = { parentField: input.parentField.slice(0, 200) };
      } else if (isObject(input) && typeof input.pathField === 'string' && input.pathField !== '') {
        // Aggregates slice: rows that give their own path.
        next = { pathField: input.pathField.slice(0, 200) };
        const delimiter = input.pathDelimiter;
        if (typeof delimiter === 'string' && delimiter.length >= 1 && delimiter.length <= 8) {
          if (delimiter !== '/') next.pathDelimiter = delimiter;
        } else if (delimiter !== undefined && delimiter !== null) {
          warn('tree.pathDelimiter must be a string of 1 to 8 characters; using "/"');
        }
      } else if (input !== null && input !== undefined) {
        warn('tree must be { parentField: "<field>" } or { pathField: "<field>" } and was ignored');
      }
      // Rows are identified differently in a tree: what was remembered for the groups or the
      // tree on display no longer applies. Before anything is on display (a saved view assigned
      // ahead of `tree`), what is remembered is meant for the rows to come and is kept.
      if ((next === null) !== (tree === null) && data && data.depth > 0) toggled.clear();
      tree = next;
    },

    get treeIssues() {
      return live() && issues ? copyIssues(issues) : null;
    },

    setPivoting(on, forget) {
      if (on === pivoting) return;
      pivoting = on;
      // The rows are named differently in a pivot: what was remembered for one kind of rows does
      // not apply to the other. It is set aside and comes back when the grid returns to them, so
      // leaving pivot mode shows the groups (or the tree) as they were.
      const mine = aside;
      aside = forget ? { toggled: [...toggled], defaultExpanded } : null;
      if (forget) {
        toggled.clear();
        defaultExpanded = false;
        if (mine) {
          for (const [key, path] of mine.toggled) toggled.set(key, path);
          defaultExpanded = mine.defaultExpanded;
        }
      }
    },

    treeInfo(rowIndex) {
      const d = live();
      if (!d || !d.tree || !locate(rowIndex)) return null;
      const node = locNode;
      const parent = d.parent[node];
      return {
        level: d.level[node],
        childCount: d.childCount[node],
        descendantCount: d.size[node] - 1,
        expanded: d.childCount[node] > 0 && open[node] === 1,
        parentId: parent < 0 ? null : d.source.rowId(rowAt(d, parent)),
        // Aggregates slice
        ...(d.childCount[node] > 0 && d.aggs.length > 0 && !d.paths
          ? { aggregates: aggregatesOf(d, node) }
          : null),
      };
    },
  };
}
