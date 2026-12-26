/**
 * Pivot mode.
 *
 * `grid.pivot = { rows, columns, values }` is data. The heavy part (grouping the rows, finding the
 * key combinations of the pivot columns, aggregating every cell) is the pivot stage of the
 * pipeline and runs in the Worker for large data. This layer turns the result into things the
 * rest of the grid already knows how to show:
 *
 * - a `RowSource` whose rows are the row groups (plus the grand-total row), and
 * - a `ColumnModel` of generated columns (the row labels, one column per key combination and
 *   value, the row totals),
 *
 * which the element displays in place of the application's rows and columns. The row groups are
 * handed to the grouping layer as tree data, so expanding, collapsing, the treegrid keyboard and
 * ARIA are its work. Because the cells are ordinary cells of ordinary columns, sorting, resizing,
 * pinning, reordering, ranges, copy and export need nothing special.
 *
 * The layer itself draws only the rows of the multi-row header that show the pivot keys.
 */
import type {
  AeGridAggregate,
  AeGridChangeSource,
  AeGridGroupKey,
  AeGridPivot,
  AeGridPivotColumn,
  AeGridPivotEventDetail,
  AeGridPivotRowInfo,
  AeGridRowId,
} from '../types.js';
import { announce } from './announce.js';
import { defaultMsg } from './messages.js';
import type { MessageKey, Msg } from './messages.js';
import { ColumnModel, MAX_COLUMNS } from './columns.js';
import type {
  AggregateValues,
  Col,
  ColumnGroupRef,
  ColumnLookup,
  GeneratedHeaderGroups,
  GridHost,
  GridLayer,
  GroupData,
  PipelineQuery,
  PivotData,
  PivotSortSpec,
  PivotValueSpec,
  RowSource,
  RowView,
} from './contracts.js';
import { MAX_PIVOT_ID_LENGTH, PIVOT_ID_PREFIX, ROW_DATA } from './contracts.js';
import { defaultEditor } from './edit-spec.js';
import { groupKey, keyToken } from './grouping.js';
import { describe, warn } from './warn.js';

/** Id of the generated column that shows the row groups. */
export const PIVOT_ROWS_ID = 'pivot:rows';
export const MAX_PIVOT_ROWS = 8;
export const MAX_PIVOT_COLUMNS = 8;
export const MAX_PIVOT_VALUES = 20;
/** Default and largest number of generated value columns. */
export const DEFAULT_MAX_COLUMNS = 1000;
export const HARD_MAX_COLUMNS = MAX_COLUMNS - 100;
/** Longest text key that goes into a generated column id in full. */
const MAX_ID_KEY = 500;

const AGGREGATES: readonly AeGridAggregate[] = [
  'sum',
  'avg',
  'min',
  'max',
  'count',
  'countDistinct',
  'first',
  'last',
];
const FN_MESSAGE: Record<string, MessageKey> = {
  sum: 'aggSum',
  avg: 'aggAvg',
  min: 'aggMin',
  max: 'aggMax',
  count: 'aggCount',
  countDistinct: 'aggCountDistinct',
  first: 'aggFirst',
  last: 'aggLast',
};

/** The validated pivot: the public JSON and the columns it names. */
interface Resolved {
  config: AeGridPivot;
  rows: Col[];
  columns: Col[];
  values: PivotValueSpec[];
  rowTotals: boolean;
  grandTotal: boolean;
  maxColumns: number;
}

/** What a generated column shows. */
interface Ref {
  kind: 'rows' | 'value' | 'total';
  /** Keys of a value column, one per pivot column. */
  keys?: AeGridGroupKey[];
  /** Index of the key combination in the result on display. */
  combo?: number;
  /** Index into the values. */
  value?: number;
}

/** How the element formats values for this layer (it may be asked before the layer is connected). */
export interface PivotFormatter {
  (value: unknown, col: Col): string;
}

/** What the element uses of the pivot layer to implement its public properties and methods. */
export interface PivotLayer extends GridLayer {
  /** The validated pivot, or null. */
  pivot(columns: ColumnLookup): AeGridPivot | null;
  setPivot(input: unknown, source: AeGridChangeSource): void;
  /** Whether a pivot is requested (on display or on its way). */
  active(columns: ColumnLookup): boolean;
  /**
   * Server-side rows: a pivot needs every row, so while rows are remote the pivot is kept (it is
   * still reported and comes back with local rows) but not applied.
   */
  setSuspended(suspended: boolean): void;
  /** Header cells above the generated columns; null while the grid shows its own columns. */
  headerGroups(): GeneratedHeaderGroups | null;
  /** The generated columns and the rows of the pivot on display; null while the grid shows its own. */
  readonly shown: { columns: ColumnModel; source: RowSource } | null;
  /** A generated column by id, also before the pivot that creates it has been computed. */
  sortColumn(id: string, columns: ColumnLookup): Col | undefined;
  /**
   * A view was assigned. When it sets a pivot, its column state (order, widths, pins, hidden)
   * describes generated columns that may not exist yet: it is kept and applied when they do.
   * Returns whether the layer took the column state.
   */
  holdColumnState(view: Record<string, unknown>, columns: ColumnLookup): boolean;
  /** How keys become text, and the grid's messages (headers of generated columns, "Total"). */
  formatWith(format: PivotFormatter, msg?: Msg): void;
  /** The generated columns on display, in definition order. */
  describeColumns(): AeGridPivotColumn[];
  /** Where a row of the pivot on display is among the row groups. */
  describeRow(sourceIndex: number): AeGridPivotRowInfo | null;
  // ---- server slice
  /**
   * Show a pivot that was computed elsewhere (by a server): its value columns in display order
   * and the source that holds its rows. Null ends it. Returns the id of each generated value
   * column in the order given (`''` for an entry that made no column).
   */
  setExternal(result: ExternalPivot | null, columns: ColumnLookup): string[];
}

/** Server slice: a pivot the grid did not compute. */
export interface ExternalPivot {
  /** One per value column: its keys (null for a row total) and the index of its value. */
  columns: ReadonlyArray<{ keys: AeGridGroupKey[] | null; value: number }>;
  /** Value columns the whole pivot has; more than `columns.length` when it was cut. */
  total: number;
  source: RowSource;
  /** False while the columns are not known yet (nothing is reported about the pivot then). */
  ready: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isKey(value: unknown): value is AeGridGroupKey {
  return (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function valueSuffix(value: PivotValueSpec): string {
  return `${value.col.id}:${value.fn}`;
}

function valueLabel(value: PivotValueSpec, msg: Msg): string {
  return msg('pivotValue', { column: value.col.header, aggregate: msg(FN_MESSAGE[value.fn]) });
}

/** Validate one list of `{ column }` entries (or column ids) against the columns. */
function fields(
  input: unknown,
  what: string,
  limit: number,
  columns: ColumnLookup,
  taken: Set<string>,
): Col[] {
  const out: Col[] = [];
  if (input === undefined || input === null) return out;
  if (!Array.isArray(input)) {
    warn(`pivot.${what} must be an array of { column } and was ignored`);
    return out;
  }
  for (const raw of input.slice(0, 200)) {
    const entry = typeof raw === 'string' ? { column: raw } : raw;
    if (!isObject(entry) || typeof entry.column !== 'string') {
      warn(`pivot.${what} entry ${describe(raw)} was ignored`);
      continue;
    }
    const col = columns.get(entry.column);
    if (!col || col.special) {
      warn(`pivot.${what} refers to unknown column ${describe(entry.column)}`);
      continue;
    }
    if (taken.has(col.id)) {
      warn(`pivot.${what}: column "${col.id}" is already used by the pivot and was ignored`);
      continue;
    }
    if (out.length >= limit) {
      warn(`pivot.${what}: only the first ${limit} entries are used`);
      break;
    }
    // A limit is a key of `grid.group`: a pivot shows every group of its rows and columns.
    if (entry.limit !== undefined || entry.limitScope !== undefined) {
      warn(`pivot.${what}: "limit" belongs to grid.group and is not applied to a pivot`);
    }
    taken.add(col.id);
    out.push(col);
  }
  return out;
}

/** Validate a pivot against the columns. Null when it is not a pivot at all. */
function normalizePivot(input: unknown, columns: ColumnLookup): Resolved | null {
  if (input === undefined || input === null) return null;
  if (!isObject(input)) {
    warn('pivot must be an object { rows, columns, values } and was ignored');
    return null;
  }
  const taken = new Set<string>();
  const rows = fields(input.rows, 'rows', MAX_PIVOT_ROWS, columns, taken);
  const cols = fields(input.columns, 'columns', MAX_PIVOT_COLUMNS, columns, taken);
  const values: PivotValueSpec[] = [];
  if (Array.isArray(input.values)) {
    const seen = new Set<string>();
    for (const raw of input.values.slice(0, 200)) {
      if (!isObject(raw) || typeof raw.column !== 'string') {
        warn(`pivot.values entry ${describe(raw)} was ignored`);
        continue;
      }
      const col = columns.get(raw.column);
      if (!col || col.special) {
        warn(`pivot.values refers to unknown column ${describe(raw.column)}`);
        continue;
      }
      const fn = raw.aggregate === undefined ? (col.aggregate ?? 'count') : raw.aggregate;
      if (!AGGREGATES.includes(fn as AeGridAggregate)) {
        warn(`pivot.values "${col.id}": unknown aggregate ${describe(raw.aggregate)}`);
        continue;
      }
      if ((fn === 'sum' || fn === 'avg') && col.type !== 'number' && col.type !== 'boolean') {
        warn(`pivot.values "${col.id}": aggregate "${fn}" needs a number or boolean column`);
        continue;
      }
      const key = `${col.id}:${fn as string}`;
      if (seen.has(key)) continue;
      if (values.length >= MAX_PIVOT_VALUES) {
        warn(`pivot.values: only the first ${MAX_PIVOT_VALUES} entries are used`);
        break;
      }
      seen.add(key);
      values.push({ col, fn: fn as AeGridAggregate });
    }
  } else if (input.values !== undefined && input.values !== null) {
    warn('pivot.values must be an array of { column, aggregate } and was ignored');
  }
  const flag = (name: string): boolean => {
    const value = input[name];
    if (value !== undefined && typeof value !== 'boolean') {
      warn(`pivot.${name} must be a boolean and was ignored`);
    }
    return value === true;
  };
  const rowTotals = flag('rowTotals');
  const grandTotal = flag('grandTotal');
  let maxColumns = DEFAULT_MAX_COLUMNS;
  const max = input.maxColumns;
  if (max !== undefined && max !== null) {
    if (typeof max === 'number' && Number.isFinite(max)) {
      maxColumns = Math.min(HARD_MAX_COLUMNS, Math.max(1, Math.floor(max)));
      if (maxColumns !== max) warn(`pivot.maxColumns ${max} was clamped to ${maxColumns}`);
    } else {
      warn(`pivot.maxColumns must be a number; using ${DEFAULT_MAX_COLUMNS}`);
    }
  }
  const config: AeGridPivot = {
    rows: rows.map((col) => ({ column: col.id })),
    columns: cols.map((col) => ({ column: col.id })),
    values: values.map((value) => ({ column: value.col.id, aggregate: value.fn })),
  };
  if (rowTotals) config.rowTotals = true;
  if (grandTotal) config.grandTotal = true;
  if (maxColumns !== DEFAULT_MAX_COLUMNS) config.maxColumns = maxColumns;
  return { config, rows, columns: cols, values, rowTotals, grandTotal, maxColumns };
}

/** What a generated column id means under a pivot, or null when it is not one of its ids. */
function parseId(id: string, pivot: Resolved): Ref | null {
  if (id === PIVOT_ROWS_ID) return { kind: 'rows' };
  if (!id.startsWith(PIVOT_ID_PREFIX) || id.length > MAX_PIVOT_ID_LENGTH) return null;
  const rest = id.slice(6);
  if (rest.startsWith('total:')) {
    const value = pivot.values.findIndex((entry) => valueSuffix(entry) === rest.slice(6));
    return value < 0 ? null : { kind: 'total', value };
  }
  if (rest[0] !== '[') return null;
  for (let value = 0; value < pivot.values.length; value++) {
    const suffix = `:${valueSuffix(pivot.values[value])}`;
    if (!rest.endsWith(suffix)) continue;
    let keys: unknown;
    try {
      keys = JSON.parse(rest.slice(0, rest.length - suffix.length));
    } catch {
      continue;
    }
    if (Array.isArray(keys) && keys.length === pivot.columns.length && keys.every(isKey)) {
      return { kind: 'value', keys: keys as AeGridGroupKey[], value };
    }
  }
  return null;
}

/** A column the grid generates. Never editable or filterable; sortable, resizable, movable. */
function generated(
  id: string,
  header: string,
  headerLabel: string,
  of: Col | null,
  fn: AeGridAggregate | null,
): Col {
  // Sums, averages and counts are numbers whatever the column holds; the others are its values.
  const numeric = fn === 'sum' || fn === 'avg' || fn === 'count' || fn === 'countDistinct';
  const type = !of ? 'text' : numeric ? 'number' : of.type;
  const counts = fn === 'count' || fn === 'countDistinct';
  const ownFormat = of && !counts && (!numeric || of.type === 'number') ? of.format : null;
  return {
    id,
    field: id,
    path: null,
    header,
    headerLabel,
    conditional: [],
    tooltip: false,
    type,
    width: of ? 130 : 220,
    minWidth: 48,
    maxWidth: 2000,
    pin: of ? null : 'left',
    align: type === 'number' ? 'end' : of ? of.align : 'start',
    sortable: true,
    filterable: false,
    resizable: true,
    hidden: false,
    format: counts ? { kind: 'number', maximumFractionDigits: 0 } : ownFormat,
    collation: of ? of.collation : 'natural',
    special: null,
    aggregate: null,
    editable: false,
    editor: defaultEditor(type),
    readOnlyField: null,
  };
}

/** The key of a combination's column as it appears in a generated id. */
function idKey(key: AeGridGroupKey): AeGridGroupKey {
  return typeof key === 'string' && key.length > MAX_ID_KEY ? key.slice(0, MAX_ID_KEY) : key;
}

const NO_GROUPS = { levels: [], aggregates: [], items: [] };

/**
 * The pivot on display: its rows (one per row group, then the grand total) as a `RowSource`, its
 * generated columns, and the header cells above them.
 */
class PivotTable implements RowSource {
  readonly rowCount: number;
  readonly derived = true;
  readonly cols: Col[] = [];
  readonly refs = new Map<string, Ref>();
  /**
   * The header groups of each generated column, outermost first: one group per pivot column key
   * for a value column (columns that share a key prefix share the group objects, hence the header
   * cell), one group for the total columns, and for the column of row groups one group per pivot
   * column that carries that column's header.
   */
  readonly headers = new Map<string, readonly ColumnGroupRef[]>();
  private headerGroups = new Map<string, ColumnGroupRef>();
  readonly groups: GroupData;
  /** Children of a node (or of the root, -1) by key token, built when first asked for. */
  private childMaps = new Map<number, Map<string, number>>();
  private ids: Array<string | undefined> = [];

  constructor(
    readonly data: PivotData,
    private readonly format: PivotFormatter,
    private readonly msg: Msg,
  ) {
    const query = data.query;
    this.rowCount = data.nodeCount;
    const P = query.columns.length;
    const total = msg('total');
    const rowsHeader = query.rows.map((col) => col.header).join(' / ') || total;
    this.add(
      generated(PIVOT_ROWS_ID, rowsHeader, rowsHeader, null, null),
      { kind: 'rows' },
      query.columns.map((col, p) =>
        this.headerGroup(`rows\u0000${p}`, `pivot:rows:${p}`, col.header),
      ),
    );
    const taken = new Set<string>();
    for (let c = 0; c < data.comboCount; c++) {
      const row = data.comboRow[c];
      const keys: AeGridGroupKey[] = [];
      const texts: string[] = [];
      for (const col of query.columns) {
        const raw = data.source.value(row, col);
        const key = groupKey(raw, col, data.sqlEmpty);
        keys.push(key);
        texts.push(this.keyText(key, raw, col));
      }
      let prefix = `pivot:${JSON.stringify(keys.map(idKey))}`;
      // Keys that only differ beyond the part an id holds: tell them apart by their order.
      for (let n = 2; taken.has(prefix); n++) {
        prefix = `pivot:${JSON.stringify([...keys.map(idKey), n])}`;
      }
      taken.add(prefix);
      const path: ColumnGroupRef[] = [];
      let run = '';
      for (let p = 0; p < P; p++) {
        run += `\u0000${keyToken(keys[p])}`;
        path.push(
          this.headerGroup(
            run,
            `pivot:${JSON.stringify(keys.slice(0, p + 1).map(idKey))}`,
            texts[p],
          ),
        );
      }
      query.values.forEach((value, v) => {
        const label = valueLabel(value, msg);
        this.add(
          generated(
            `${prefix}:${valueSuffix(value)}`,
            [...texts, label].join(' / '),
            label,
            value.col,
            value.fn,
          ),
          { kind: 'value', keys, combo: c, value: v },
          path,
        );
      });
    }
    if (query.rowTotals && P > 0 && data.totals.length > 0) {
      query.values.forEach((value, v) => {
        const label = valueLabel(value, msg);
        this.add(
          generated(
            `pivot:total:${valueSuffix(value)}`,
            `${total} / ${label}`,
            label,
            value.col,
            value.fn,
          ),
          { kind: 'total', value: v },
          // One cell over every header level.
          [this.headerGroup('total', 'pivot:total', total)],
        );
      });
    }
    const empty = new Uint32Array(0);
    this.groups = {
      tree: true,
      query: NO_GROUPS,
      source: this,
      index: null,
      rowCount: data.nodeCount,
      depth: data.nodeCount === 0 ? 0 : Math.max(1, data.depth),
      nodeCount: data.nodeCount,
      topCount: data.topCount,
      level: data.level,
      start: empty,
      count: empty,
      parent: data.parent,
      size: data.size,
      childCount: data.childCount,
      pos: data.pos,
      aggs: [],
      paths: { pathOf: (node) => this.pathOf(node), find: (path) => this.find(path) },
      totalNode: data.totalNode,
    };
  }

  /** The group of a run of columns: one object per run, which is what joins their header cells. */
  private headerGroup(run: string, id: string, header: string): ColumnGroupRef {
    let group = this.headerGroups.get(run);
    if (!group) {
      // Keys that only differ beyond the part an id holds: tell them apart by their order.
      group = {
        id: this.headerGroups.has(`id\u0000${id}`) ? `${id}#${this.headerGroups.size}` : id,
        header,
      };
      this.headerGroups.set(run, group);
      this.headerGroups.set(`id\u0000${id}`, group);
    }
    return group;
  }

  private add(col: Col, ref: Ref, header: readonly ColumnGroupRef[]): void {
    if (this.refs.has(col.id)) return;
    this.cols.push(col);
    this.refs.set(col.id, ref);
    this.headers.set(col.id, header);
  }

  private keyOf(node: number): AeGridGroupKey {
    const data = this.data;
    const col = data.query.rows[data.level[node]];
    return col ? groupKey(data.source.value(data.firstRow[node], col), col, data.sqlEmpty) : null;
  }

  /** Keys from the outermost row group down to this one; empty for the grand total. */
  pathOf(node: number): AeGridGroupKey[] {
    const data = this.data;
    const path: AeGridGroupKey[] = [];
    if (node === data.totalNode || !(node >= 0) || node >= data.nodeCount) return path;
    for (let g = node; g >= 0; g = data.parent[g]) path.unshift(this.keyOf(g));
    return path;
  }

  /** The row group with this key path, or -1. */
  find(path: readonly AeGridGroupKey[]): number {
    const data = this.data;
    if (path.length === 0 || path.length > data.depth) return -1;
    let node = -1;
    for (const key of path) {
      let children = this.childMaps.get(node);
      if (!children) {
        children = new Map();
        const from = node < 0 ? 0 : node + 1;
        const to =
          node < 0
            ? data.totalNode >= 0
              ? data.totalNode
              : data.nodeCount
            : node + data.size[node];
        for (let c = from; c < to; c += data.size[c]) children.set(keyToken(this.keyOf(c)), c);
        this.childMaps.set(node, children);
      }
      const next = children.get(keyToken(key));
      if (next === undefined) return -1;
      node = next;
    }
    return node;
  }

  private label(node: number): string {
    const data = this.data;
    if (node === data.totalNode) return this.msg('total');
    const col = data.query.rows[data.level[node]];
    if (!col) return '';
    const raw = data.source.value(data.firstRow[node], col);
    return this.keyText(groupKey(raw, col, data.sqlEmpty), raw, col);
  }

  /** What a key is shown as: its formatted value, or the grid's words for no value. */
  private keyText(key: AeGridGroupKey, raw: unknown, col: Col): string {
    if (key === null) return this.msg('groupEmpty');
    // Empty values: with `emptyValues: 'sql'` empty text is a key of its own.
    if (key === '') return this.msg('groupEmptyText');
    return this.format(raw, col);
  }

  private read(result: AggregateValues | undefined, slot: number, value: number): unknown {
    if (!result) return null;
    const stored = result.values[slot];
    if (result.kind === 'row') {
      return (stored as number) >= 0
        ? (this.data.source.value(stored as number, this.data.query.values[value].col) ?? null)
        : null;
    }
    if (result.kind === 'big') return stored ?? null;
    return stored !== stored ? null : stored;
  }

  value(node: number, col: Col): unknown {
    const ref = this.refs.get(col.id);
    const data = this.data;
    if (!ref || !(node >= 0) || node >= data.nodeCount) return undefined;
    if (ref.kind === 'rows') return this.label(node);
    const value = ref.value as number;
    if (ref.kind === 'total') return this.read(data.totals[value], node, value);
    const combo = ref.combo as number;
    let lo = data.cellStart[node];
    let hi = data.cellStart[node + 1] - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const here = data.cellCombo[mid];
      if (here === combo) return this.read(data.cells[value], mid, value);
      if (here < combo) lo = mid + 1;
      else hi = mid - 1;
    }
    // No row has this combination of keys: nothing to show, except that a count of nothing is 0.
    const fn = data.query.values[value].fn;
    return fn === 'count' || fn === 'countDistinct' ? 0 : null;
  }

  rowId(node: number): AeGridRowId {
    if (node === this.data.totalNode) return 'total';
    let id = this.ids[node];
    if (id === undefined) {
      id = JSON.stringify(this.pathOf(node));
      // A few thousand are kept: the rows on screen ask again on every paint.
      if (this.ids.length > 20_000) this.ids = [];
      this.ids[node] = id;
    }
    return id;
  }

  indexOfId(id: AeGridRowId): number {
    if (typeof id !== 'string') return -1;
    if (id === 'total') return this.data.totalNode;
    if (id.length > 20_000 || id[0] !== '[') return -1;
    try {
      const path: unknown = JSON.parse(id);
      return Array.isArray(path) && path.every(isKey) ? this.find(path as AeGridGroupKey[]) : -1;
    } catch {
      return -1;
    }
  }

  isLoaded(): boolean {
    return true;
  }

  row(node: number): Record<string, unknown> | null {
    if (!(node >= 0) || node >= this.data.nodeCount) return null;
    const row: Record<string, unknown> = {};
    for (const col of this.cols) row[col.id] = this.value(node, col);
    return row;
  }
}

const NO_HEADER: readonly ColumnGroupRef[] = [];

export function pivotLayer(): PivotLayer {
  let host: GridHost | null = null;
  let format: PivotFormatter = (value) =>
    value === null || value === undefined ? '' : String(value);
  let msg: Msg = defaultMsg;

  // Requested state
  let input: unknown = undefined;
  let suspended = false;
  let inputSource: AeGridChangeSource = 'api';
  let resolvedFor: unknown;
  let resolvedDefs: readonly Col[] | null = null;
  let resolved: Resolved | null = null;
  /** Column state of a view, waiting for the generated columns it describes. */
  let held: Record<string, unknown> | null = null;
  /** Columns made up for sort entries on generated columns that are not on display. */
  const placeholders = new Map<string, Col>();

  // What is on display
  const model = new ColumnModel();
  let table: PivotTable | null = null;
  let presentation: { columns: ColumnModel; source: RowSource } | null = null;
  // Server slice: the columns of a pivot computed elsewhere, while one is on display.
  let external: {
    cols: Col[];
    refs: Map<string, Ref>;
    headers: Map<string, readonly ColumnGroupRef[]>;
    total: number;
    ready: boolean;
  } | null = null;
  let reportedExternal = '';

  // Reporting
  let reportedTable: PivotTable | null | undefined;
  let reportedJson = 'null';
  let reportedShape = '0|0';

  function resolve(columns: ColumnLookup): Resolved | null {
    if (resolvedFor !== input || resolvedDefs !== columns.all) {
      // Columns may be assigned after the pivot: nothing can be checked (or warned about) yet.
      resolved =
        columns.all.length === 0 && isObject(input)
          ? {
              config: {},
              rows: [],
              columns: [],
              values: [],
              rowTotals: false,
              grandTotal: false,
              maxColumns: DEFAULT_MAX_COLUMNS,
            }
          : normalizePivot(input, columns);
      resolvedFor = input;
      resolvedDefs = columns.all;
      placeholders.clear();
    }
    return resolved;
  }

  /** The pivot to apply: none while it is suspended. */
  function applied(columns: ColumnLookup): Resolved | null {
    return suspended ? null : resolve(columns);
  }

  // ---------------------------------------------------------------- reporting

  /** Report a pivot once it is on screen: the event, the announcement and the column cap. */
  function report(): void {
    const h = host;
    // Server slice: a pivot computed elsewhere is reported when its columns change.
    if (h && external) {
      if (!external.ready) return;
      const config = resolved?.config ?? null;
      const columnCount = external.cols.length - 1;
      const key = `${JSON.stringify(config)}|${columnCount}|${external.total}`;
      if (key === reportedExternal) return;
      const configChanged = JSON.stringify(config) !== reportedJson;
      reportedExternal = key;
      reportedJson = JSON.stringify(config);
      reportedShape = `${columnCount}|${external.total}`;
      // The pivot computed here, when one follows, is reported whatever it is.
      reportedTable = undefined;
      const truncated = external.total > columnCount;
      h.emit('ae-grid-pivot', {
        pivot: config ? (JSON.parse(reportedJson) as AeGridPivot) : null,
        rowCount: h.view.rowCount,
        columnCount,
        totalColumnCount: external.total,
        truncated,
        source: inputSource,
      } satisfies AeGridPivotEventDetail);
      if (truncated) {
        announce(h.msg('pivotTruncated', { shown: columnCount, total: external.total }));
      } else if (configChanged) {
        announce(h.msg('pivotShown', { rows: h.view.rowCount, columns: columnCount }));
      }
      return;
    }
    reportedExternal = '';
    if (!h || table === reportedTable) return;
    reportedTable = table;
    const json = JSON.stringify(table ? (resolved?.config ?? null) : null);
    const data = table?.data;
    const columnCount = table ? table.cols.length - 1 : 0;
    const perCombo = Math.max(1, data ? data.query.values.length : 1);
    const totalColumnCount = data ? data.comboTotal * perCombo : 0;
    const truncated = !!data && data.comboCount < data.comboTotal;
    const shape = `${columnCount}|${totalColumnCount}`;
    if (json === reportedJson && shape === reportedShape) return;
    const configChanged = json !== reportedJson;
    reportedJson = json;
    reportedShape = shape;
    h.emit('ae-grid-pivot', {
      pivot: table && resolved ? (JSON.parse(json) as AeGridPivot) : null,
      rowCount: h.view.rowCount,
      columnCount,
      totalColumnCount,
      truncated,
      source: inputSource,
    } satisfies AeGridPivotEventDetail);
    if (truncated && data) {
      const shown = data.comboCount * perCombo;
      warn(
        `pivot shows the first ${shown} of ${totalColumnCount} value columns (pivot.maxColumns is ${data.query.maxColumns}); filter the data or raise pivot.maxColumns`,
      );
      announce(h.msg('pivotTruncated', { shown, total: totalColumnCount }));
    } else if (configChanged) {
      announce(
        table && data
          ? h.msg('pivotShown', { rows: data.nodeCount, columns: columnCount })
          : h.msg('pivotCleared'),
      );
    }
  }

  // ---------------------------------------------------------------- state from a view

  /** The parts of a column state that name generated columns that exist. */
  function applyHeld(): void {
    if (!held) return;
    const state = held;
    held = null;
    const known = (id: unknown): id is string => typeof id === 'string' && !!model.get(id);
    const list = (value: unknown) => (Array.isArray(value) ? value.filter(known) : undefined);
    const widths: Record<string, unknown> = {};
    if (isObject(state.columnWidths)) {
      for (const id of Object.keys(state.columnWidths).slice(0, MAX_COLUMNS)) {
        if (known(id)) widths[id] = state.columnWidths[id];
      }
    }
    const pinned = isObject(state.pinned)
      ? { left: list(state.pinned.left), right: list(state.pinned.right) }
      : undefined;
    model.setState({
      columnOrder: list(state.columnOrder),
      columnWidths: widths,
      pinned,
      hidden: list(state.hidden),
    });
  }

  return {
    name: 'pivot',

    connect(h) {
      host = h;
    },

    /**
     * The header cells above the generated columns, as data for the layer that draws header
     * rows (see `GeneratedHeaderGroups`); null while the grid shows its own columns.
     */
    headerGroups() {
      // Server slice
      const outside = external;
      if (outside && presentation) {
        return { token: outside, pathOf: (columnId) => outside.headers.get(columnId) ?? NO_HEADER };
      }
      const shown = table;
      if (!shown || !presentation) return null;
      return { token: shown, pathOf: (columnId) => shown.headers.get(columnId) ?? NO_HEADER };
    },

    extendQuery(query: PipelineQuery, columns: ColumnLookup) {
      const pivot = applied(columns);
      if (!pivot) return;
      // Sort entries name generated columns: they order the row groups, not the data rows.
      const sort: PivotSortSpec[] = [];
      for (const entry of query.sort) {
        const ref = parseId(entry.col.id, pivot);
        if (!ref) continue;
        const shownRef = table?.refs.get(entry.col.id);
        sort.push({
          by: ref.kind === 'value' ? 'cell' : ref.kind,
          direction: entry.direction,
          nulls: entry.nulls,
          keys: shownRef?.keys ?? ref.keys,
          value: ref.value,
        });
      }
      query.sort = [];
      query.pivot = {
        rows: pivot.rows,
        columns: pivot.columns,
        values: pivot.values,
        sort,
        rowTotals: pivot.rowTotals,
        grandTotal: pivot.grandTotal,
        maxColumns: pivot.maxColumns,
      };
    },

    shapesRows(columns) {
      return applied(columns) !== null;
    },

    transformView(view: RowView): RowView {
      const data = view.pivot;
      // Server slice: the rows of a pivot computed elsewhere are shown as they are.
      if (!data && external) return view;
      external = null;
      if (!data) {
        table = null;
        presentation = null;
        return view;
      }
      if (!table || table.data !== data) {
        table = new PivotTable(data, format, msg);
        model.setGenerated(table.cols);
        applyHeld();
        presentation = { columns: model, source: table };
        placeholders.clear();
      }
      const groups = table.groups;
      const count = data.nodeCount;
      // The grouping layer flattens this according to which row groups are open.
      return {
        rowCount: count,
        groups,
        kindAt: () => ROW_DATA,
        sourceAt: (i) => (i >= 0 && i < count ? i : -1),
        viewIndexOf: (source) => (source >= 0 && source < count ? source : -1),
      };
    },

    viewState(columns) {
      const pivot = resolve(columns);
      return pivot ? { pivot: JSON.parse(JSON.stringify(pivot.config)) as AeGridPivot } : {};
    },

    applyView(view) {
      const was = input !== undefined;
      input = view.pivot === null ? undefined : view.pivot;
      inputSource = 'api';
      return was || input !== undefined;
    },

    afterPaint() {
      report();
    },

    pivot(columns) {
      const pivot = resolve(columns);
      return pivot ? (JSON.parse(JSON.stringify(pivot.config)) as AeGridPivot) : null;
    },

    setPivot(next, source) {
      input = next === null ? undefined : next;
      inputSource = source;
    },

    active(columns) {
      return applied(columns) !== null;
    },

    setSuspended(next) {
      suspended = next;
    },

    get shown() {
      return presentation;
    },

    sortColumn(id, columns) {
      const pivot = applied(columns);
      if (!pivot) return undefined;
      const shown = presentation ? model.get(id) : undefined;
      if (shown) return shown;
      let col = placeholders.get(id);
      if (col) return col;
      const ref = parseId(id, pivot);
      if (!ref) return undefined;
      if (placeholders.size > 64) placeholders.clear();
      const value = ref.value === undefined ? null : pivot.values[ref.value];
      col = generated(id, id, id, value ? value.col : null, value ? value.fn : null);
      placeholders.set(id, col);
      return col;
    },

    holdColumnState(view, columns) {
      if (suspended || normalizePivot(view.pivot, columns) === null) return false;
      held = {
        columnOrder: view.columnOrder,
        columnWidths: view.columnWidths,
        pinned: view.pinned,
        hidden: view.hidden,
      };
      // The same pivot is already on display: its columns exist, so the state applies now.
      const next = normalizePivot(view.pivot, columns);
      const now = table || external ? resolve(columns) : null;
      if (next && now && JSON.stringify(next.config) === JSON.stringify(now.config)) applyHeld();
      return true;
    },

    formatWith(next, messages) {
      format = next;
      if (messages) msg = messages;
    },

    describeColumns() {
      // Server slice
      if (external && presentation) {
        const outside = external;
        const values = resolved ? resolved.values : [];
        return outside.cols.map((col) => {
          const ref = outside.refs.get(col.id) as Ref;
          const value = ref.value === undefined ? null : (values[ref.value] ?? null);
          return {
            id: col.id,
            kind: ref.kind,
            keys: ref.keys ? ref.keys.slice() : null,
            column: value ? value.col.id : null,
            aggregate: value ? value.fn : null,
            header: col.header,
          };
        });
      }
      if (!table) return [];
      const values = table.data.query.values;
      return table.cols.map((col) => {
        const ref = table?.refs.get(col.id) as Ref;
        const value = ref.value === undefined ? null : values[ref.value];
        return {
          id: col.id,
          kind: ref.kind,
          keys: ref.keys ? ref.keys.slice() : null,
          column: value ? value.col.id : null,
          aggregate: value ? value.fn : null,
          header: col.header,
        };
      });
    },

    setExternal(result, columns) {
      const pivot = result ? applied(columns) : null;
      if (!result || !pivot) {
        if (external) {
          external = null;
          presentation = null;
        }
        return [];
      }
      const cols: Col[] = [];
      const refs = new Map<string, Ref>();
      const headers = new Map<string, readonly ColumnGroupRef[]>();
      const groups = new Map<string, ColumnGroupRef>();
      const headerGroup = (run: string, id: string, header: string): ColumnGroupRef => {
        let group = groups.get(run);
        if (!group) {
          group = { id: groups.has(`id\u0000${id}`) ? `${id}#${groups.size}` : id, header };
          groups.set(run, group);
          groups.set(`id\u0000${id}`, group);
        }
        return group;
      };
      const add = (col: Col, ref: Ref, header: readonly ColumnGroupRef[]): boolean => {
        if (refs.has(col.id)) return false;
        cols.push(col);
        refs.set(col.id, ref);
        headers.set(col.id, header);
        return true;
      };
      const text = (key: AeGridGroupKey, col: Col): string =>
        key === null ? msg('groupEmpty') : key === '' ? msg('groupEmptyText') : format(key, col);
      const total = msg('total');
      const P = pivot.columns.length;
      const rowsHeader = pivot.rows.map((col) => col.header).join(' / ') || total;
      add(
        generated(PIVOT_ROWS_ID, rowsHeader, rowsHeader, null, null),
        { kind: 'rows' },
        pivot.columns.map((col, p) => headerGroup(`rows\u0000${p}`, `pivot:rows:${p}`, col.header)),
      );
      const ids: string[] = [];
      for (const entry of result.columns) {
        const value = pivot.values[entry.value];
        if (!value || cols.length > HARD_MAX_COLUMNS) {
          ids.push('');
          continue;
        }
        const label = valueLabel(value, msg);
        if (entry.keys === null) {
          const id = `pivot:total:${valueSuffix(value)}`;
          const made = add(
            generated(id, `${total} / ${label}`, label, value.col, value.fn),
            { kind: 'total', value: entry.value },
            [headerGroup('total', 'pivot:total', total)],
          );
          ids.push(made ? id : '');
          continue;
        }
        const keys = entry.keys.slice(0, P);
        while (keys.length < P) keys.push(null);
        const texts = keys.map((key, p) => text(key, pivot.columns[p]));
        const id = `pivot:${JSON.stringify(keys.map(idKey))}:${valueSuffix(value)}`;
        const path: ColumnGroupRef[] = [];
        let run = '';
        for (let p = 0; p < P; p++) {
          run += `\u0000${keyToken(keys[p])}`;
          path.push(
            headerGroup(run, `pivot:${JSON.stringify(keys.slice(0, p + 1).map(idKey))}`, texts[p]),
          );
        }
        const made = add(
          generated(id, [...texts, label].join(' / '), label, value.col, value.fn),
          { kind: 'value', keys, value: entry.value },
          path,
        );
        ids.push(made ? id : '');
      }
      table = null;
      external = {
        cols,
        refs,
        headers,
        total: Math.max(result.total, cols.length - 1),
        ready: result.ready,
      };
      model.setGenerated(cols);
      applyHeld();
      presentation = { columns: model, source: result.source };
      placeholders.clear();
      return ids;
    },

    describeRow(sourceIndex) {
      const data = table?.data;
      if (!table || !data || !(sourceIndex >= 0) || sourceIndex >= data.nodeCount) return null;
      const total = sourceIndex === data.totalNode;
      return {
        path: table.pathOf(sourceIndex),
        level: data.level[sourceIndex],
        count: data.count[sourceIndex],
        total,
      };
    },
  };
}
