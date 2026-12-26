/**
 * A server for the tests of the server slice: a function over an in-memory table that filters,
 * sorts, groups, pivots, serves a tree and pages, the way a page's backend would. The same
 * functions are the reference the tests compare the grid against (`groupsOf`, `pivotOf`, ...), so
 * a test never trusts what went over the wire: it computes the expected rows from the table.
 */
import type {
  AeGrid,
  AeGridAggregate,
  AeGridColumn,
  AeGridFilter,
  AeGridFilters,
  AeGridGroupKey,
  AeGridPivot,
  AeGridRowsCancelEventDetail,
  AeGridRowsGroup,
  AeGridRowsPivotColumn,
  AeGridRowsPivotSort,
  AeGridRowsRequestEventDetail,
  AeGridRowsResponse,
  AeGridSortItem,
} from '../src/index';
import { mount } from './helpers';

export type Row = Record<string, unknown>;

export interface Sale extends Row {
  id: string;
  n: number;
  region: string;
  country: string;
  product: string;
  year: number;
  qty: number;
  price: number;
}

const REGIONS = ['North', 'South', 'East', 'West'];
const COUNTRIES: Record<string, string[]> = {
  North: ['Norway', 'Sweden', 'Finland'],
  South: ['Chile', 'Peru', 'Kenya'],
  East: ['Japan', 'Korea', 'Nepal'],
  West: ['Spain', 'Ghana', 'Cuba'],
};
const PRODUCTS = ['Apple', 'Pear', 'Plum', 'Fig', 'Kiwi'];

/** Row `i` of the sales table: a pure function, so a table of any size costs nothing to describe. */
export function sale(i: number): Sale {
  const h = Math.imul(i + 1, 2654435761) >>> 0;
  const region = REGIONS[h % 4];
  return {
    id: `s${i}`,
    n: i,
    region,
    country: COUNTRIES[region][(h >>> 3) % 3],
    product: PRODUCTS[(h >>> 7) % 5],
    year: 2021 + ((h >>> 11) % 3),
    qty: ((h >>> 13) % 50) + 1,
    price: ((h >>> 5) % 2000) / 10 + 1,
  };
}

export function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) out.push(sale(i));
  return out;
}

export const saleColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 110 },
  { id: 'region', header: 'Region', width: 120 },
  { id: 'country', header: 'Country', width: 120 },
  { id: 'product', header: 'Product', width: 110 },
  {
    id: 'year',
    header: 'Year',
    type: 'number',
    width: 90,
    format: { kind: 'number', useGrouping: false },
  },
  { id: 'qty', header: 'Qty', type: 'number', width: 90, aggregate: 'sum' },
  { id: 'price', header: 'Price', type: 'number', width: 100, aggregate: 'max' },
];

/** A node of the file tree the tree tests use. */
export interface TreeNode extends Row {
  id: string;
  parent: string | null;
  name: string;
  size: number;
  childCount: number;
}

/**
 * A tree: `roots` top rows, each with `fan` children, each of those with `fan` children, down
 * `depth` levels. Ids spell the path (`n3`, `n3.1`, `n3.1.0`).
 */
export function treeTable(roots: number, fan: number, depth: number): TreeNode[] {
  const out: TreeNode[] = [];
  const add = (id: string, parent: string | null, level: number, order: number): void => {
    const kids = level + 1 < depth ? fan : 0;
    out.push({
      id,
      parent,
      name: `Node ${id}`,
      size: ((Math.imul(out.length + 7, 2654435761) >>> 0) % 900) + order,
      childCount: kids,
    });
    for (let k = 0; k < kids; k++) add(`${id}.${k}`, id, level + 1, k);
  };
  for (let r = 0; r < roots; r++) add(`n${r}`, null, 0, r);
  return out;
}

export const treeColumns: AeGridColumn[] = [
  { id: 'name', header: 'Name', width: 260 },
  { id: 'id', header: 'ID', width: 140 },
  { id: 'size', header: 'Size', type: 'number', width: 100 },
];

// ---------------------------------------------------------------- the reference computations

export interface Query {
  sort?: AeGridSortItem[];
  filters?: AeGridFilters;
  quickFilter?: string;
}

function passes(value: unknown, filter: AeGridFilter): boolean {
  if (filter.kind === 'text') {
    const text = String(value ?? '').toLowerCase();
    const needle = String(filter.value ?? '').toLowerCase();
    return filter.op === 'equals' ? text === needle : text.includes(needle);
  }
  if (filter.kind === 'number') {
    const number = Number(value);
    const operand = Number(filter.value);
    switch (filter.op) {
      case 'gt':
        return number > operand;
      case 'gte':
        return number >= operand;
      case 'lt':
        return number < operand;
      case 'lte':
        return number <= operand;
      default:
        return number === operand;
    }
  }
  if (filter.kind === 'set') return filter.values.includes(value as string);
  return true;
}

const compare = (a: unknown, b: unknown): number =>
  a === b
    ? 0
    : a === null || a === undefined
      ? 1
      : b === null || b === undefined
        ? -1
        : a < b
          ? -1
          : 1;

/** The rows of a table that pass a query's filters. */
export function filtered<T extends Row>(table: readonly T[], query: Query): T[] {
  let list = table.slice();
  const filters = query.filters ?? {};
  for (const id of Object.keys(filters)) {
    list = list.filter((entry) => passes(entry[id], filters[id]));
  }
  for (const word of (query.quickFilter ?? '').toLowerCase().split(/\s+/).filter(Boolean)) {
    list = list.filter((entry) =>
      Object.values(entry).some((value) => String(value).toLowerCase().includes(word)),
    );
  }
  return list;
}

/** A list in the order a sort asks for (stable: equal rows keep the table's order). */
export function sorted<T extends Row>(list: readonly T[], sort: readonly AeGridSortItem[]): T[] {
  const out = list.slice();
  for (const key of [...sort].reverse()) {
    const sign = key.direction === 'asc' ? 1 : -1;
    out.sort((a, b) => sign * compare(a[key.column], b[key.column]));
  }
  return out;
}

/** The flat result of a query. */
export function flatOf<T extends Row>(table: readonly T[], query: Query): T[] {
  return sorted(filtered(table, query), query.sort ?? []);
}

export function aggregate(rows: readonly Row[], field: string, fn: AeGridAggregate): unknown {
  const values = rows
    .map((row) => row[field])
    .filter((value) => value !== null && value !== undefined);
  const numbers = values.map(Number);
  switch (fn) {
    case 'sum':
      return numbers.reduce((a, b) => a + b, 0);
    case 'avg':
      return numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
    case 'min':
      return values.length ? values.reduce((a, b) => (compare(a, b) <= 0 ? a : b)) : null;
    case 'max':
      return values.length ? values.reduce((a, b) => (compare(a, b) >= 0 ? a : b)) : null;
    case 'count':
      return values.length;
    case 'countDistinct':
      return new Set(values).size;
    case 'first':
      return values.length ? values[0] : null;
    default:
      return values.length ? values[values.length - 1] : null;
  }
}

export interface GroupNode {
  key: AeGridGroupKey;
  rows: Row[];
  count: number;
  childCount: number;
  aggregates: Record<string, unknown>;
}

export type Aggregates = ReadonlyArray<{ column: string; aggregate: AeGridAggregate }>;

function aggregatesOf(rows: readonly Row[], aggregates: Aggregates): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of aggregates)
    out[entry.column] = aggregate(rows, entry.column, entry.aggregate);
  return out;
}

/** The rows of a table inside the groups named by `keys` (one key per level, outermost first). */
export function inside<T extends Row>(
  list: readonly T[],
  levels: readonly string[],
  keys: readonly AeGridGroupKey[],
): T[] {
  return list.filter((row) => keys.every((key, level) => (row[levels[level]] ?? null) === key));
}

/**
 * The groups of one level: the distinct values of `levels[keys.length]` among the rows inside
 * `keys`, in ascending order of the key (descending when the sort says so for that column, and by
 * an aggregate when the sort names an aggregated column).
 */
export function groupsOf(
  list: readonly Row[],
  levels: readonly string[],
  keys: readonly AeGridGroupKey[],
  aggregates: Aggregates = [],
  sort: readonly AeGridSortItem[] = [],
): GroupNode[] {
  const field = levels[keys.length];
  const byKey = new Map<AeGridGroupKey, Row[]>();
  for (const row of inside(list, levels, keys)) {
    const key = (row[field] ?? null) as AeGridGroupKey;
    const rows = byKey.get(key);
    if (rows) rows.push(row);
    else byKey.set(key, [row]);
  }
  const last = keys.length === levels.length - 1;
  const out: GroupNode[] = [...byKey].map(([key, rows]) => ({
    key,
    rows,
    count: rows.length,
    childCount: last
      ? rows.length
      : new Set(rows.map((row) => row[levels[keys.length + 1]] ?? null)).size,
    aggregates: aggregatesOf(rows, aggregates),
  }));
  out.sort((a, b) => compare(a.key, b.key));
  for (const key of [...sort].reverse()) {
    const sign = key.direction === 'asc' ? 1 : -1;
    if (key.column === field) out.sort((a, b) => sign * compare(a.key, b.key));
    else if (aggregates.some((entry) => entry.column === key.column)) {
      out.sort((a, b) => sign * compare(a.aggregates[key.column], b.aggregates[key.column]));
    }
  }
  return out;
}

export interface PivotResult {
  /** The generated value columns in display order. */
  columns: Array<AeGridRowsPivotColumn & { field: string }>;
  /** The cells of the grand-total row, by column field. */
  total: Record<string, unknown>;
  /** The row groups of one level. */
  groups(
    keys: readonly AeGridGroupKey[],
    sort?: readonly AeGridRowsPivotSort[],
  ): Array<GroupNode & { values: Record<string, unknown> }>;
}

/** A pivot of a list: its columns, and its row groups level by level. */
export function pivotOf(list: readonly Row[], pivot: AeGridPivot): PivotResult {
  const rowFields = (pivot.rows ?? []).map((entry) => entry.column);
  const colFields = (pivot.columns ?? []).map((entry) => entry.column);
  const values = (pivot.values ?? []).map((entry) => ({
    column: entry.column,
    aggregate: (entry.aggregate ?? 'count') as AeGridAggregate,
  }));
  const combos: AeGridGroupKey[][] = [];
  const seen = new Set<string>();
  for (const row of list) {
    const keys = colFields.map((field) => (row[field] ?? null) as AeGridGroupKey);
    const token = JSON.stringify(keys);
    if (!seen.has(token)) {
      seen.add(token);
      combos.push(keys);
    }
  }
  combos.sort((a, b) => {
    for (let i = 0; i < a.length; i++) {
      const c = compare(a[i], b[i]);
      if (c) return c;
    }
    return 0;
  });
  const columns: PivotResult['columns'] = [];
  combos.forEach((keys, c) => {
    values.forEach((value, v) => {
      columns.push({ field: `c${c}_${v}`, keys, column: value.column, aggregate: value.aggregate });
    });
  });
  if (pivot.rowTotals && colFields.length > 0) {
    values.forEach((value, v) => {
      columns.push({
        field: `t_${v}`,
        total: true,
        column: value.column,
        aggregate: value.aggregate,
      });
    });
  }
  const cells = (rows: readonly Row[]): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    combos.forEach((keys, c) => {
      const mine = rows.filter((row) =>
        keys.every((key, i) => (row[colFields[i]] ?? null) === key),
      );
      values.forEach((value, v) => {
        out[`c${c}_${v}`] =
          mine.length === 0 && value.aggregate !== 'count' && value.aggregate !== 'countDistinct'
            ? null
            : aggregate(mine, value.column, value.aggregate);
      });
    });
    values.forEach((value, v) => {
      out[`t_${v}`] = aggregate(rows, value.column, value.aggregate);
    });
    return out;
  };
  return {
    columns,
    total: cells(list),
    groups(keys, sort = []) {
      const levels = rowFields.length ? rowFields : ['\u0000all'];
      const nodes = groupsOf(list, levels, keys).map((node) => ({
        ...node,
        childCount: keys.length >= rowFields.length - 1 ? 0 : node.childCount,
        values: cells(node.rows),
      }));
      for (const key of [...sort].reverse()) {
        const sign = key.direction === 'asc' ? 1 : -1;
        if (key.by === 'rows') nodes.sort((a, b) => sign * compare(a.key, b.key));
        else {
          const column = columns.find(
            (entry) =>
              entry.column === key.column &&
              entry.aggregate === key.aggregate &&
              (key.by === 'total'
                ? entry.total === true
                : JSON.stringify(entry.keys) === JSON.stringify(key.keys)),
          );
          if (column) {
            nodes.sort((a, b) => sign * compare(a.values[column.field], b.values[column.field]));
          }
        }
      }
      return nodes;
    },
  };
}

/** The children of a tree row (the top rows for `null`), in the order a sort asks for. */
export function childrenOf<T extends Row>(
  table: readonly T[],
  parent: string | number | null,
  sort: readonly AeGridSortItem[] = [],
): T[] {
  return sorted(
    table.filter((row) => (row.parent ?? null) === parent),
    sort,
  );
}

// ---------------------------------------------------------------- the server

export interface ServerOptions {
  /** Milliseconds before an answer; a function gives each request its own. */
  latency?: number | ((request: AeGridRowsRequestEventDetail) => number);
  /** Requests that fail (decided when the request arrives). */
  fails?: (request: AeGridRowsRequestEventDetail, attempt: number) => boolean;
  /** Requests that are kept unanswered until `release()`. */
  holds?: (request: AeGridRowsRequestEventDetail) => boolean;
  /** Leave `rowCount` out of the answers for rows. */
  silentCount?: boolean;
  /** Leave `count` and `childCount` out of the groups. */
  silentGroups?: boolean;
  /** Never answer. */
  mute?: boolean;
  /** Answer inside the request event. */
  sync?: boolean;
  /** Replace the answer (hostile responses). `undefined`: the honest answer. */
  respond?: (request: AeGridRowsRequestEventDetail, honest: AeGridRowsResponse) => unknown;
  /** The detail of a row (`detailOf` requests). */
  detail?: (id: string | number, request: AeGridRowsRequestEventDetail) => Row[];
  /** At most this many pivot columns are sent. */
  maxPivotColumns?: number;
}

export class FakeServer {
  requests: AeGridRowsRequestEventDetail[] = [];
  cancels: AeGridRowsCancelEventDetail[] = [];
  /** What `provideRows` / `failRows` returned, by request id. */
  accepted = new Map<number, boolean>();
  /** Requests waiting for `release()`. */
  held: AeGridRowsRequestEventDetail[] = [];
  /** Ids the grid said it no longer waits for. */
  cancelled = new Set<number>();
  private open = 0;
  private waiters: Array<() => void> = [];
  private attempts = new Map<string, number>();

  constructor(
    readonly grid: AeGrid,
    /** The table. Tests change it to play a server whose data changed. */
    public table: Row[],
    readonly options: ServerOptions = {},
  ) {
    grid.addEventListener('ae-grid-rows-request', (event) => {
      this.handle((event as CustomEvent<AeGridRowsRequestEventDetail>).detail);
    });
    grid.addEventListener('ae-grid-rows-cancel', (event) => {
      const detail = (event as CustomEvent<AeGridRowsCancelEventDetail>).detail;
      this.cancels.push(detail);
      for (const id of detail.requestIds) this.cancelled.add(id);
    });
  }

  /** What an honest server answers. */
  answer(request: AeGridRowsRequestEventDetail): AeGridRowsResponse {
    const { startRow, endRow } = request;
    if (request.detailOf !== undefined) {
      return { rows: this.options.detail ? this.options.detail(request.detailOf, request) : [] };
    }
    const list = filtered(this.table, request);
    if (request.pivot) {
      const result = pivotOf(list, request.pivot);
      const nodes = result.groups(request.groupKeys ?? [], request.pivotSort);
      const max = this.options.maxPivotColumns ?? Infinity;
      const groups: AeGridRowsGroup[] = nodes.slice(startRow, endRow).map((node) => ({
        key: node.key,
        count: node.count,
        childCount: node.childCount,
        values: node.values,
      }));
      const out: AeGridRowsResponse = {
        groups,
        rowCount: nodes.length,
        pivotColumns: result.columns.slice(0, max),
      };
      if (result.columns.length > max) out.pivotColumnCount = result.columns.length;
      if (request.pivot.grandTotal && (request.groupKeys ?? []).length === 0) {
        out.total = { count: list.length, values: result.total };
      }
      return out;
    }
    if (request.group && (request.group.length > 0 || request.grandTotal)) {
      const levels = request.group.map((entry) => entry.column);
      const keys = request.groupKeys ?? [];
      const out: AeGridRowsResponse = {};
      if (keys.length < levels.length) {
        const nodes = groupsOf(list, levels, keys, request.aggregates ?? [], request.sort);
        out.groups = nodes.slice(startRow, endRow).map((node) =>
          this.options.silentGroups
            ? { key: node.key, aggregates: node.aggregates }
            : {
                key: node.key,
                count: node.count,
                childCount: node.childCount,
                aggregates: node.aggregates,
              },
        );
        out.rowCount = nodes.length;
      } else {
        const rows = sorted(inside(list, levels, keys), request.sort);
        out.rows = rows.slice(startRow, endRow).map((row) => ({ ...row }));
        if (!this.options.silentCount) out.rowCount = rows.length;
      }
      if (request.grandTotal) {
        out.total = {
          count: list.length,
          aggregates: aggregatesOf(list, request.aggregates ?? []),
        };
      }
      return out;
    }
    if (request.parentId !== undefined) {
      const rows = childrenOf(list, request.parentId, request.sort);
      const out: AeGridRowsResponse = {
        rows: rows.slice(startRow, endRow).map((row) => ({ ...row })),
      };
      if (!this.options.silentCount) out.rowCount = rows.length;
      return out;
    }
    const rows = sorted(list, request.sort);
    const out: AeGridRowsResponse = {
      rows: rows.slice(startRow, endRow).map((row) => ({ ...row })),
    };
    if (!this.options.silentCount) out.rowCount = rows.length;
    return out;
  }

  private reply(request: AeGridRowsRequestEventDetail, attempt: number): void {
    if (this.options.fails?.(request, attempt)) {
      this.accepted.set(request.requestId, this.grid.failRows(request.requestId, 'server said no'));
      return;
    }
    const honest = this.answer(request);
    const custom = this.options.respond ? this.options.respond(request, honest) : undefined;
    this.accepted.set(
      request.requestId,
      this.grid.provideRows(
        request.requestId,
        (custom === undefined ? honest : custom) as AeGridRowsResponse,
      ),
    );
  }

  private handle(request: AeGridRowsRequestEventDetail): void {
    this.requests.push(request);
    if (this.options.mute) return;
    const key = JSON.stringify({ ...request, requestId: 0 });
    const attempt = (this.attempts.get(key) ?? 0) + 1;
    this.attempts.set(key, attempt);
    if (this.options.holds?.(request)) {
      this.held.push(request);
      return;
    }
    if (this.options.sync) {
      this.reply(request, attempt);
      return;
    }
    const latency = this.options.latency ?? 5;
    this.open++;
    setTimeout(
      () => {
        this.reply(request, attempt);
        this.open--;
        if (this.open === 0) for (const done of this.waiters.splice(0)) done();
      },
      typeof latency === 'function' ? latency(request) : latency,
    );
  }

  /** Answer held requests now, in the order given (default: all, oldest first). */
  release(requests: AeGridRowsRequestEventDetail[] = this.held.slice()): void {
    for (const request of requests) {
      const at = this.held.indexOf(request);
      if (at >= 0) this.held.splice(at, 1);
      this.reply(request, 1);
    }
  }

  /** Resolves when no answer is on its way. */
  quiet(): Promise<void> {
    if (this.open === 0) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** The requests for blocks of rows since `from` (details left out). */
  since(from: number): AeGridRowsRequestEventDetail[] {
    return this.requests.slice(from).filter((request) => request.detailOf === undefined);
  }
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait until the grid has asked for what it shows, the server has answered, and the grid has painted. */
export async function settle(grid: AeGrid, server: FakeServer): Promise<void> {
  for (let round = 0; round < 80; round++) {
    const seen = server.requests.length;
    await grid.whenIdle();
    await wait(grid.remote ? (grid.remote.debounce ?? 0) + 15 : 15);
    await server.quiet();
    await grid.whenIdle();
    if (server.requests.length === seen) return;
  }
  throw new Error('the grid kept asking for rows');
}

/** A grid over a fake server. `remote` is merged into `{ rowCount: null, debounce: 0 }`. */
export async function serverGrid(
  table: Row[],
  remote: Record<string, unknown>,
  props: Record<string, unknown> = {},
  options: ServerOptions = {},
  size = { width: 900, height: 400 },
): Promise<{ grid: AeGrid; server: FakeServer }> {
  const grid = await mount({ columns: saleColumns, rowId: 'id' }, size);
  const server = new FakeServer(grid, table, options);
  Object.assign(grid, { ...props, remote: { debounce: 0, ...remote } });
  await settle(grid, server);
  return { grid, server };
}

/** What the live region last said. */
export function announced(): string {
  return document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
}

/** The text of a rendered group row: label, count and aggregates as the user reads them. */
export function groupText(grid: AeGrid, index: number): { label: string; count: string } | null {
  const row = grid.shadowRoot?.querySelector(`[role="row"][aria-rowindex="${index + 2}"]`);
  if (!row) return null;
  return {
    label: row.querySelector('.group-label')?.textContent ?? '',
    count: row.querySelector('.group-count')?.textContent ?? '',
  };
}
