/**
 * Internal seams of `<ae-grid>`. Nothing here is exported from the package.
 * See INTERNALS.md for how the pieces fit and how to extend them.
 */
import type { PackedText } from './packed-text.js';
import type { ColumnState } from './columns.js';
import type { CellSpec } from './cell-spec.js';
import type { ComponentRef } from './components.js';
import type { ConditionalRule } from './conditional.js';
import type { EditorSpec } from './edit-spec.js';
import type { Msg } from './messages.js';
import type { RowMetrics } from './viewport.js';
import type { ColSpanSpec, RowSpanSpec, SpanRect } from './span-model.js';
import type {
  AeGridAggregate,
  AeGridChangeSource,
  AeGridFilters,
  AeGridGroupItem,
  AeGridGroupKey,
  AeGridPivot,
  AeGridRange,
  AeGridViewChangeEventDetail,
  AeGridSortItem,
  AeGridColumnType,
  AeGridFilter,
  AeGridFormat,
  AeGridRowId,
} from '../types.js';

/** A validated column. Created only by the column model. */
export interface Col {
  readonly id: string;
  readonly field: string;
  /** Segments of a dotted field, or null for a plain key. */
  readonly path: readonly string[] | null;
  readonly header: string;
  readonly type: AeGridColumnType;
  readonly width: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  /** Column sizing: share of the leftover viewport width; absent or 0 for a fixed width. */
  readonly flex?: number;
  readonly pin: 'left' | 'right' | null;
  readonly align: string;
  readonly sortable: boolean;
  readonly filterable: boolean;
  readonly resizable: boolean;
  readonly hidden: boolean;
  readonly format: AeGridFormat | null;
  readonly collation: 'natural' | 'locale' | 'binary';
  /**
   * Set for columns the grid adds itself: the selection checkbox column, the column of the detail
   * toggles (master/detail), the row number column and the row drag handle column (row features).
   */
  readonly special: 'select' | 'detail' | 'rownum' | 'rowdrag' | null;
  /** Grouping slice: aggregate shown on group and total rows, or null. */
  readonly aggregate: AeGridAggregate | null;
  // --- cell editing
  /** The user may edit the column's cells. */
  readonly editable: boolean;
  /** The validated editor description; the default for the column's type when none was given. */
  readonly editor: EditorSpec;
  /** Field whose truthy value makes this column's cell read-only in that row. */
  readonly readOnlyField: string | null;
  /**
   * Pivot slice: text shown in the column's header cell when it is shorter than `header` (the
   * leaf of a multi-row header). `header` stays the column's full name: the accessible name of
   * the header cell and the header written by copy and export.
   */
  readonly headerLabel?: string;
  // --- row features slice
  /** Conditional formatting rules, first match wins; empty for none. */
  readonly conditional: readonly ConditionalRule[];
  /** Show the full text of a truncated cell in a tooltip on hover and on focus. */
  readonly tooltip: boolean;
  // --- cell renderers slice
  /**
   * How the cell shows its value (`column.cell`); absent or null for plain text. Optional so that
   * columns made elsewhere (stand-ins, generated columns) need not name it.
   */
  readonly cell?: CellSpec | null;
  // --- calculated columns slice
  /** The text of the column's formula; its values are computed, not read from the data. */
  readonly formula?: string;
  // --- quick slice
  /** What the column's filter panel shows before the column has a filter; absent: a condition. */
  readonly filterMode?: 'condition' | 'values' | 'both';
  // --- cell spanning slice
  /** `column.rowSpan`, validated: the column's cells merge with equal cells below them. */
  readonly rowSpan?: RowSpanSpec | null;
  /** `column.colSpan`, validated: a cell of the column can cover the next columns of its row. */
  readonly colSpan?: ColSpanSpec | null;
  // --- components slice
  /** `column.headerCell`: the registered component that draws the header's content, or null. */
  readonly headerCell?: ComponentRef | null;
  /** `column.filterPanel`: the registered component that draws the column's filter panel. */
  readonly filterPanel?: ComponentRef | null;
}

/** Every id of a generated pivot column starts with this; no column of the data should. */
export const PIVOT_ID_PREFIX = 'pivot:';
/** Longest id of a generated pivot column (its keys are data); a longer one names nothing. */
export const MAX_PIVOT_ID_LENGTH = 20_000;

export const REGION_LEFT = 0;
export const REGION_CENTER = 1;
export const REGION_RIGHT = 2;

/** A visible column with its place in the current layout. */
export interface LaidCol {
  readonly col: Col;
  /** Zero-based position among visible columns in visual order; `aria-colindex` is `index + 1`. */
  readonly index: number;
  readonly width: number;
  readonly region: 0 | 1 | 2;
  /** Inline-start offset inside its region. */
  readonly x: number;
}

export interface ColumnLayout {
  /** Bumps whenever anything about the layout changes. */
  readonly version: number;
  /** All visible columns in visual order: left pinned, center, right pinned. */
  readonly cols: readonly LaidCol[];
  readonly left: readonly LaidCol[];
  readonly center: readonly LaidCol[];
  readonly right: readonly LaidCol[];
  readonly leftWidth: number;
  readonly centerWidth: number;
  readonly rightWidth: number;
  readonly totalWidth: number;
  readonly byId: ReadonlyMap<string, LaidCol>;
}

/**
 * Where rows come from. The pipeline and the renderer read data only through this interface, so a
 * server-side or infinite source can replace the in-memory ones.
 */
/**
 * Calculated columns slice: a text column kept in buffers, as `RowSource.packed` hands it out.
 * The object is the column's result itself: `codes` is read when it is needed (a write can add
 * the array), and `data.retired` says that the result is no longer the column's.
 */
export interface PackedColumn {
  readonly data: PackedText;
  readonly codes: Uint8Array | null;
}

export interface RowSource {
  readonly rowCount: number;
  /** Raw value of a cell. */
  value(sourceIndex: number, col: Col): unknown;
  /**
   * Calculated columns slice: the text of a calculated column where it is kept in buffers
   * (packed-text.ts), with the codes of its rows in error, for a reader that works on many rows
   * at once. What `value` returns for a row is its text there, unless the row has a code or was
   * written since.
   */
  packed?(col: Col): PackedColumn | undefined;
  rowId(sourceIndex: number): AeGridRowId;
  /** Source index of a row id, or -1. */
  indexOfId(id: AeGridRowId): number;
  /**
   * Source indices of several row ids at once: -1 for an id that no row has, or that is not a
   * string or a number. Memory sources have it, because their id index is built in slices after
   * the first lookup: until it is complete, the ids of one call are found in one pass over the
   * rows instead of one pass per id. Call it through `indicesOfIds()` in `row-source.ts`.
   */
  indicesOfIds?(ids: readonly unknown[]): number[];
  /**
   * The grid is going to read this source: work that can be done ahead of the first lookup by id
   * may start when the page is idle.
   */
  prepare?(): void;
  /**
   * The grid no longer reads this source (new data, or the element left the document): work the
   * source does in the background stops. A later lookup starts it again.
   */
  release?(): void;
  /** False while a row is not available yet (remote sources). */
  isLoaded(sourceIndex: number): boolean;
  /**
   * Remote sources only: how many data rows are loaded now (group rows are not data rows).
   * Cheap (counts blocks, not rows).
   */
  loadedCount?(): number;
  /**
   * Remote sources only: the data rows of the server's result as far as the server has said,
   * whatever the result is shaped like (a list, groups, a tree, a pivot) and whichever of them
   * are on display. `rowCount` is the number of rows of the top level.
   */
  resultRowCount?(): number;
  /** The row as an object, for callers of the public API. */
  row(sourceIndex: number): Record<string, unknown> | null;
  /** Whole column as stored by the caller, when the source is columnar. */
  column?(field: string): ArrayLike<unknown> | undefined;
  /** Grouping slice (tree data): the field holding row ids, `''` when a row's id is its index. */
  readonly idField?: string;
  /**
   * Cell editing: store a cell value in the caller's data, in place. False when the place cannot
   * be written (no such row, the row id field, a frozen row, an unsafe path). The only caller is
   * the editing layer, and only for writes the application asked for.
   */
  set?(sourceIndex: number, col: Col, value: unknown): boolean;
  /** Pivot slice: the rows are computed from other rows; nothing can be written or pasted. */
  readonly derived?: boolean;
  /**
   * Server slice: source indices are not all below `rowCount` (the rows of a level a server
   * delivers on demand have indices of their own). One past the largest index there can be; code
   * that bounds a remembered source index uses it instead of `rowCount`.
   */
  readonly indexSpace?: number;
  // ---- server-side rows slice
  /**
   * Distinct values of a column when the rows are not all here: the source asks whoever has them.
   * When present, `GridHost.distinct` goes here instead of to the pipeline.
   */
  distinct?(col: Col, limit: number, options?: DistinctOptions): Promise<DistinctValues | null>;
  /**
   * Row features slice: move a row to another index in the caller's data, in place. False when
   * the data cannot be reordered (a frozen array). The source must be replaced afterwards: source
   * indices are identities, and they changed.
   */
  move?(fromIndex: number, toIndex: number): boolean;
}

/** Row kinds in a view. Data rows are kind 0; later stages add their own kinds (group rows, detail rows). */
export const ROW_DATA = 0;
/** Grouping slice: a group row and the grand-total row. */
export const ROW_GROUP = 1;
export const ROW_TOTAL = 2;
/** Server-side rows slice: a row of a block the server failed to deliver (message and retry). */
export const ROW_REMOTE_ERROR = 10;
/**
 * Server slice: a group row and the total row of groups the server computed. Kinds of their own,
 * because a kind has one painter and the grouping layer's reads the pipeline's group data.
 */
export const ROW_SERVER_GROUP = 11;
export const ROW_SERVER_TOTAL = 12;

/**
 * The flattened list of rows the grid shows, after filter, sort and (later) grouping.
 * It indexes source rows; it never holds copies of them.
 */
export interface RowView {
  readonly rowCount: number;
  /** Kind of the row at a view index. */
  kindAt(viewIndex: number): number;
  /** Source index for a data row; -1 for rows of another kind. */
  sourceAt(viewIndex: number): number;
  /** View index of a source row, or -1 when it is not in the view. */
  viewIndexOf(sourceIndex: number): number;
  /** Extra data of non-data rows (for example a group descriptor). */
  payloadAt?(viewIndex: number): unknown;
  /** Grouping slice: the group structure the pipeline computed for this view, if it grouped. */
  readonly groups?: GroupData;
  /** Pivot slice: the pivot the pipeline computed for this view, if it pivoted. */
  readonly pivot?: PivotData;
  /**
   * Quick slice: the rows without a parent of a grouped view or a tree, in display order:
   * how many there are and the view index of the `ordinal`-th (from 0). Absent on a flat view,
   * where every row is one. Pagination counts these to keep a group on one page.
   */
  readonly topRows?: { readonly count: number; at(ordinal: number): number };
  /**
   * Server-side rows slice: the stretches of view rows `top..bottom` (inclusive pairs, ascending)
   * whose rows are loaded. Absent: every row is. Code that reads many rows (select all, copy,
   * export, `getRowIds`) walks these instead of every index, so its work is bounded by what is
   * loaded and not by the declared row count.
   */
  loadedSpans?(top: number, bottom: number): Array<[number, number]>;
  /**
   * Server-side rows slice: the number of rows is not known yet (infinite scrolling), so
   * `aria-rowcount` is -1 as ARIA prescribes.
   */
  readonly openEnded?: boolean;
  /**
   * Server slice: the rows are levels a server delivers on demand (its groups, a tree, the row
   * groups of its pivot). The remote layer then gives the rows their treegrid attributes and
   * shows the total row; the grouping layer, which does both for rows it laid out, stands back.
   */
  readonly serverLevels?: boolean;
}

/** One applied column filter, resolved against the column model. */
export interface FilterSpec {
  col: Col;
  filter: AeGridFilter;
}

/** The serializable request the pipeline runs: the part of the view that changes row order or membership. */
export interface SortSpec {
  col: Col;
  direction: 'asc' | 'desc';
  nulls: 'first' | 'last';
}

export interface PipelineQuery {
  sort: readonly SortSpec[];
  filters: readonly FilterSpec[];
  quickFilter: string;
  quickFilterCols: readonly Col[];
  locale: string | undefined;
  /** Grouping slice: set by the grouping layer in `extendQuery`. */
  group?: GroupQuery;
  /** Grouping slice: tree data, the field holding each row's parent id. Takes precedence over `group`. */
  tree?: {
    parentField: string;
    /** Aggregates slice: the row's path instead of its parent (`parentField` is then `''`). */
    pathField?: string;
    pathDelimiter?: string;
    /** Aggregates slice: computed for every row with children over the rows of its subtree. */
    aggregates?: AggregateSpec[];
  };
  /** Pivot slice: set by the pivot layer in `extendQuery`. Takes precedence over `tree` and `group`. */
  pivot?: PivotQuery;
  /**
   * Empty values (`emptyValues: 'sql'`): only null and undefined are empty in text columns; ''
   * is a value for aggregates, group keys and sorting, and the sum of no values is no value.
   */
  sqlEmpty?: boolean;
  /** Advanced filter slice: the grid-level filter expression, set by its layer in `extendQuery`. */
  advanced?: AdvancedNode;
  /** Advanced filter slice: rows kept or left out by id (`grid.rowFilter`). */
  rowFilter?: RowFilterSpec;
}

// ---------------------------------------------------------------- advanced filter slice

/**
 * A node of the advanced filter, resolved against the columns: a group, or one condition. A
 * condition whose column is null cannot be evaluated; no row passes then.
 */
export type AdvancedNode =
  | { op: 'and' | 'or' | 'not'; items: AdvancedNode[] }
  | { col: Col | null; filter: AeGridFilter };

/** `grid.rowFilter`, ready for the pipeline. */
export interface RowFilterSpec {
  /** The ids: numbers (`kind: 'n'`) or text (`kind: 's'`), stored like a key column. */
  key: { kind: 'n' | 's'; type: 'text' | 'number'; data: ArrayLike<unknown> };
  /** Changes whenever the list does. */
  version: number;
  exclude: boolean;
}

/** What a layer adds to `ae-grid-filter`: a key that changes with its state, and detail members. */
export interface LayerFilterState {
  key: string;
  detail: Record<string, unknown>;
}

// ---------------------------------------------------------------- end advanced filter slice

// ---------------------------------------------------------------- grouping slice

/** One group level, resolved against the columns and the sort. */
export interface GroupLevelSpec {
  col: Col;
  direction: 'asc' | 'desc';
  nulls: 'first' | 'last';
  order: 'key' | 'count' | 'aggregate';
  /** Index into `GroupQuery.aggregates` when `order` is `aggregate`. */
  orderAggregate: number;
  // --- quick slice
  /** Keep the first `limit` groups of the level; absent or 0: all. */
  limit?: number;
  /** `limit` counts over the whole level instead of under each parent. */
  limitLevel?: boolean;
}

export interface AggregateSpec {
  col: Col;
  fn: AeGridAggregate;
}

/** What the pipeline's group stage is asked to do. */
export interface GroupQuery {
  levels: readonly GroupLevelSpec[];
  aggregates: readonly AggregateSpec[];
  /** The validated public group items the levels came from. */
  items: readonly AeGridGroupItem[];
}

/** Values of one aggregate for every group node; the entry at `nodeCount` is the grand total. */
export interface AggregateValues {
  /**
   * `num`: numbers, NaN for none. `row`: source index of the row holding the value, -1 for none.
   * `big`: exact sums of a big-integer column (bigint, number, or null).
   */
  kind: 'num' | 'row' | 'big';
  values: ArrayLike<unknown>;
}

/**
 * Result of the group stage. Group nodes are in display pre-order (a group, then its subgroups);
 * the rows of a group are the contiguous range `start .. start + count` of `index`.
 */
export interface GroupData {
  /**
   * Tree data: the nodes are the rows themselves. Node g is row `index[g]`, shown when all its
   * ancestors are open; `start` and `count` are empty and there are no levels or aggregates.
   */
  readonly tree?: boolean;
  readonly query: GroupQuery;
  readonly source: RowSource;
  /** Source indices of all filtered rows in grouped display order; null = every row in source order. */
  readonly index: Uint32Array | null;
  /** Number of data rows (filtered). */
  readonly rowCount: number;
  /** Number of group levels. */
  readonly depth: number;
  readonly nodeCount: number;
  /** Number of outermost groups. */
  readonly topCount: number;
  readonly level: Uint8Array;
  readonly start: Uint32Array;
  readonly count: Uint32Array;
  /** Parent node, -1 for the outermost groups. */
  readonly parent: Int32Array;
  /** Nodes in the subtree, including the node itself: the next sibling is `node + size[node]`. */
  readonly size: Uint32Array;
  /** Direct subgroups (0 for the innermost level). */
  readonly childCount: Uint32Array;
  /** One-based position among siblings. */
  readonly pos: Uint32Array;
  /** One entry per `query.aggregates`. */
  readonly aggs: readonly AggregateValues[];
  /**
   * Pivot slice: tree nodes that are named by a key path instead of a row id (the row groups of a
   * pivot). The grouping layer then remembers and finds open nodes through these.
   */
  readonly paths?: {
    pathOf(node: number): AeGridGroupKey[];
    /** The node with this key path, or -1. */
    find(path: readonly AeGridGroupKey[]): number;
  };
  /** Pivot slice: a tree node that is a total row (marked `total-row`, pinned to the bottom), or -1. */
  readonly totalNode?: number;
  /** Empty values: the result was computed with '' as a value (`PipelineQuery.sqlEmpty`). */
  readonly sqlEmpty?: boolean;
  /**
   * Tree data: parent links that were cut (see `CoreTreeIssues`): complete counts, and the
   * source indices of the first rows of each kind.
   */
  readonly issues?: {
    missing: number;
    missingRows: number[];
    self: number;
    selfRows: number[];
    cycle: number;
    cycleRows: number[];
  };
}

/**
 * The source index of the row of data shown at a view row, or -1. THE test for "a cell that the
 * features working on data may act on" (notes, fill, staged edits, cell widgets, the cell items
 * of the context menu): not a group or total row, not a row of a pivot (its cells are aggregates
 * and its row ids are key paths), not a row that failed to load, and not a row that is not
 * loaded (its id is not known: `rowId()` answers with the index there).
 */
export function dataRowAt(h: { view: RowView; source: RowSource }, viewIndex: number): number {
  const view = h.view;
  if (h.source.derived || !(viewIndex >= 0) || viewIndex >= view.rowCount) return -1;
  if (view.kindAt(viewIndex) !== ROW_DATA) return -1;
  const source = view.sourceAt(viewIndex);
  return source >= 0 && h.source.isLoaded(source) ? source : -1;
}

// ---------------------------------------------------------------- pivot slice

export interface PivotValueSpec {
  col: Col;
  fn: AeGridAggregate;
}

/** One sort key over the rows of a pivot, resolved from a sort entry on a generated column. */
export interface PivotSortSpec {
  /** `rows`: the row-label column. `cell`: a generated value column. `total`: a row-total column. */
  by: 'rows' | 'cell' | 'total';
  direction: 'asc' | 'desc';
  nulls: 'first' | 'last';
  /** For `cell`: the column's keys, one per pivot column. */
  keys?: readonly AeGridGroupKey[];
  /** Index into `PivotQuery.values`. */
  value?: number;
}

/** What the pipeline's pivot stage is asked to do. */
export interface PivotQuery {
  rows: readonly Col[];
  columns: readonly Col[];
  values: readonly PivotValueSpec[];
  sort: readonly PivotSortSpec[];
  rowTotals: boolean;
  grandTotal: boolean;
  /** Most generated value columns (key combinations x values). */
  maxColumns: number;
}

/**
 * Result of the pivot stage (see `CorePivot` for the layout of the arrays), with the query it
 * answers and the source its row indices refer to.
 */
export interface PivotData {
  readonly query: PivotQuery;
  readonly source: RowSource;
  /** Empty values: the result was computed with '' as a value (`PipelineQuery.sqlEmpty`). */
  readonly sqlEmpty?: boolean;
  readonly depth: number;
  readonly nodeCount: number;
  readonly topCount: number;
  readonly totalNode: number;
  readonly rowCount: number;
  readonly level: Uint8Array;
  readonly count: Uint32Array;
  readonly firstRow: Uint32Array;
  readonly parent: Int32Array;
  readonly size: Uint32Array;
  readonly childCount: Uint32Array;
  readonly pos: Uint32Array;
  readonly comboCount: number;
  readonly comboTotal: number;
  readonly comboRow: Uint32Array;
  readonly cellStart: Uint32Array;
  readonly cellCombo: Uint32Array;
  readonly cells: readonly AggregateValues[];
  readonly totals: readonly AggregateValues[];
}

// ---------------------------------------------------------------- end pivot slice

// ---------------------------------------------------------------- charts slice

/** What a chart asks the pipeline for: a stretch of a view reduced to categories and series. */
export interface ChartRequest {
  /** Rows with the same value in this column are one category. */
  category: Col;
  /** One value per category for each of these: an aggregate of a column over the category's rows. */
  series: ReadonlyArray<{ col: Col; fn: AeGridAggregate }>;
  /**
   * The rows of the view on display that are read (inclusive; rows that are not data rows are
   * skipped), or null for every row that passes the filters, displayed or not.
   */
  rows: { top: number; bottom: number } | null;
  /** Most categories returned; every category is computed and counted first. */
  limit: number;
  /** `data`: the order of first appearance in the view. `value`, `valueAsc`: by the first series. */
  order: 'data' | 'category' | 'value' | 'valueAsc';
  locale: string | undefined;
  /**
   * Cross-filtering (with `rows: null`): read every row that passes the filters other than the
   * category column's own, and count per category the rows that pass that one too
   * (`ChartValues.passing`). A chart that filters the grid by its categories keeps them all so.
   */
  except?: boolean;
}

/** Charts slice: the two parts of the grid's filters a cross-filtering chart is computed from. */
export interface ChartExcept {
  /** Everything that filters rows but the category column's filter (and the sort, if it orders the categories). */
  others: PipelineQuery;
  /** The category column's filter alone. */
  own: PipelineQuery;
}

/** The answer: `values[s][c]` is series s of category c, NaN where there is none. */
export interface ChartValues {
  /** Source index of the first row of each category (for its label). */
  first: Uint32Array;
  /** Number of rows of each category. */
  counts: Uint32Array;
  values: Float64Array[];
  /** Categories found, before `limit`. */
  total: number;
  /** Data rows read. */
  rows: number;
  /** Position of the category of rows with an empty key, or -1. */
  blank: number;
  /** With `except`: per category, how many of its rows pass the category column's own filter. */
  passing?: Uint32Array;
}

// ---------------------------------------------------------------- end charts slice

/** Read access to all column definitions (visible or not), for layers that validate against them. */
export interface ColumnLookup {
  get(id: string): Col | undefined;
  readonly all: readonly Col[];
}

// ---------------------------------------------------------------- end grouping slice

/** Cell under a pointer or the active cell. `row` is a view index, or -1 for the header row. */
export interface CellRef {
  row: number;
  col: LaidCol;
}

/** What the renderer needs to know to paint. Implemented by the element. */
export interface RenderState {
  readonly layout: ColumnLayout;
  readonly view: RowView;
  readonly source: RowSource;
  readonly metrics: RowMetrics;
  /** Top of the body viewport in virtual (unscaled) pixels. */
  readonly virtualTop: number;
  /** Virtual pixels subtracted from row positions to get physical positions (scroll scaling). */
  readonly scrollOffset: number;
  /** Inline scroll distance from the start edge, always >= 0. */
  readonly scrollX: number;
  readonly bodyHeight: number;
  readonly viewportWidth: number;
  /** View index of the active row, -1 for the header row, -2 when there is none. */
  readonly activeRow: number;
  readonly activeColId: string | null;
  /** Bumps when cell text may have changed (data, formats, view). */
  readonly contentVersion: number;
  /** Pinned rows slice: `aria-rowindex` of view row 0; 2 when absent. */
  readonly rowIndexBase?: number;
  text(sourceIndex: number, col: Col): string;
  isSelected(sourceIndex: number): boolean;
  readonly selectable: boolean;
  sortStateOf(colId: string): { direction: 'asc' | 'desc'; order: number; count: number } | null;
  /** State of the select-all checkbox, or null when there is none (single selection). */
  readonly headerCheck: 'true' | 'false' | 'mixed' | null;
  // ---- range selection slice
  /**
   * Whether a cell (view row, zero-based layout column index) is inside a cell range. Present only
   * while a layer has registered a test with `GridHost.setCellSelected`; the renderer then writes
   * `aria-selected` on every rendered data cell, and removes it again when the test is gone.
   */
  readonly cellSelected?: CellSelectedTest | undefined;
  /** Cell editing: whether a data cell carries `aria-readonly="true"`; null when no layer set it. */
  readonly cellReadOnly: ((sourceIndex: number, col: Col) => boolean) | null;
  /**
   * View index of the row that is shown in a band instead of among the scrolling rows (the total
   * row, see `GridHost.setBandRow`), or -1. It stays rendered wherever the window is.
   */
  readonly bandRow?: number;
  /** The band element `bandRow` is shown in. */
  readonly bandRowHost?: HTMLElement | null;
  /** `aria-rowindex` of `bandRow`: it follows the rows of the bands above it. */
  readonly bandRowIndex?: number;
  // ---- row features slice
  /** Text of a body cell of a column the grid adds itself (the row number). */
  specialText(viewIndex: number, col: Col): string;
  /** Called for a data cell whenever it is (re)filled, after its text was written; null for none. */
  readonly cellDecor: CellDecor | null;
  // ---- cell renderers slice
  /** Shows a data cell's value as a widget; true when it does (the cell's text node stays empty). */
  readonly cellWidget: CellWidget | null;
  // ---- cell spanning slice
  /** Cells that reach into the window from outside it, or null while no column spans. */
  readonly spanKeep?: SpanKeep | null;
}

// ---------------------------------------------------------------- cell spanning slice

/**
 * What the renderer asks so that a cell whose own row or column is outside the window is drawn:
 * a merged cell is the cell of its first row, a wide cell the cell of its first column.
 */
export interface SpanKeep {
  /**
   * View rows above `first` whose cells reach into the rows `first..last`, for the columns on
   * display (the pinned ones and the unpinned `c0..c1`). They are rendered like the active row,
   * but no further than `SPAN_ROW_REACH` above the viewport.
   */
  rows(first: number, last: number, c0: number, c1: number): readonly number[];
  /** Id of the unpinned column before `c0` whose cell in this row reaches into the window, or null. */
  column(viewIndex: number, c0: number): string | null;
}

/**
 * How far above the viewport (CSS pixels) a row is placed at most when it is rendered only
 * because one of its cells reaches into the window. Its true place can be millions of pixels
 * away, where a transform no longer has whole-pixel precision.
 */
export const SPAN_ROW_REACH = 100_000;

/** Which cell covers a position (see span-model.ts). Rows are view rows, columns layout indices. */
export interface SpanLookup {
  /** False while no shown column spans: every position is then its own cell. */
  readonly active: boolean;
  /** Changes whenever an answer may have (new view, layout, cell values). */
  readonly stamp: number;
  /** Layout indices of the columns whose cells can merge down, ascending. */
  readonly rowSpanColumns: readonly number[];
  /** Whether any shown column has `colSpan`. */
  readonly hasColumnSpans: boolean;
  cellAt(viewIndex: number, columnIndex: number, out?: SpanRect): SpanRect;
  /** The smallest rectangle of whole cells that contains `rect`. */
  expand(rect: SpanRect): SpanRect;
  /** Where a range's lower edge can stop at or above `from` without cutting a merged cell of the columns. */
  cutAbove(from: number, left: number, right: number): number;
  /** Where a range's upper edge can stop at or below `from` without cutting a merged cell of the columns. */
  cutBelow(from: number, left: number, right: number): number;
  /** The same questions for another view of the same data (an export of every filtered row). */
  over(view: RowView, source: RowSource): SpanLookup;
}

/** What the spanning layer gives the element (`GridHost.setSpans`). */
export interface SpanApi extends SpanLookup {
  readonly keep: SpanKeep;
  /**
   * Where a request to make `(row, columnId)` the active cell leads: the cell that covers the
   * position. A step by key out of the cell the active cell is in goes past the whole cell.
   */
  target(
    row: number,
    columnId: string,
    fromRow: number,
    fromColumnId: string | null,
  ): { row: number; columnId: string };
}

// ---------------------------------------------------------------- end cell spanning slice

/**
 * Row features slice: decorate a data cell (tone, tooltip target, drag handle). It is called every
 * time a cell is bound to a row or its content may have changed, also for recycled elements, so
 * it must set and remove what it owns.
 */
export type CellDecor = (
  cell: HTMLElement,
  viewIndex: number,
  sourceIndex: number,
  col: Col,
  text: string,
) => void;

/** Range selection slice: membership test for `aria-selected` on cells. */
export type CellSelectedTest = (viewIndex: number, columnIndex: number) => boolean;

/** Rendered range, reported after each paint. */
export interface RenderWindow {
  firstRow: number;
  lastRow: number;
  firstCol: number;
  lastCol: number;
}

/**
 * Paints rows of one kind. Data rows use the built-in painter; a layer registers a painter for
 * its own kind (group rows, detail rows) with `GridHost.setRowPainter(kind, painter)`.
 */
export interface RowPainter {
  /**
   * Fill `cell` for the view row. A non-data row has exactly one grid cell, spanning the row; the
   * renderer creates it, keeps it focusable as the row's active cell, and the painter owns its
   * content.
   */
  paint(cell: HTMLElement, viewIndex: number, state: RenderState): void;
}

/**
 * What a layer may use of the grid. Layers never reach into the element's private fields; if a
 * layer needs something that is not here, add it here.
 */
export interface GridHost {
  /** The `<ae-grid>` element, for reading public properties. */
  readonly element: HTMLElement;
  /** The body row group: parent for overlays that scroll with the rows. */
  readonly body: HTMLElement;
  readonly layout: ColumnLayout;
  readonly view: RowView;
  /**
   * Every filtered data row in the grid's order, whether or not it is displayed (rows of collapsed
   * groups are not). The same object as `view` while no layer shapes the rows.
   */
  readonly dataView: RowView;
  readonly source: RowSource;
  readonly metrics: RowMetrics;
  /** Subtract from a row's virtual top (`metrics.top`) to get its offset inside `body`. */
  readonly scrollOffset: number;
  /** The active cell, or null when the grid has no columns. */
  readonly active: CellRef | null;
  /**
   * True while a new view is on its way (the pipeline has to run or is running): `view` and
   * `layout` are still the previous ones. State that names rows or columns of the coming view
   * (the cell ranges of an assigned view) must not be checked against them yet.
   */
  readonly pending: boolean;
  /** Formatted text of a cell, as rendered. */
  text(sourceIndex: number, col: Col): string;
  /**
   * Value of a cell as it is shown: short for `shownSource.value()`. It is the stored value, or
   * (batch editing) the staged one while a change of the cell is pending, and the computed value
   * of a calculated column. `source.value` never returns a staged value.
   */
  value(sourceIndex: number, col: Col): unknown;
  /**
   * The text a cell displays. For a plain cell that is `text()`; for a cell whose column has a
   * renderer (`column.cell`) it is the label the widget shows or names itself with (the text of
   * a link, badge or button, "Yes"/"No" of a boolean mark, "4 of 5" of a rating, the alternative
   * text of an image). Find searches this text.
   */
  displayText(sourceIndex: number, col: Col): string;
  /** Rendered element of a cell (row -1 is the header), or null outside the rendered window. */
  cellElement(row: number, colId: string): HTMLElement | null;
  /**
   * Move the active cell, scroll it into view, render, and optionally focus it. Pass `reveal`
   * false to leave the scroll position alone (range selection slice).
   */
  setActive(row: number, colId: string, focus: boolean, reveal?: boolean): void;
  /** Render now. Pass true when cell text may have changed. */
  repaint(contentChanged?: boolean): void;
  /** Run the layers' `transformView` again over the pipeline's last result (expand/collapse). */
  refreshView(): void;
  /**
   * Dispatch a bubbling, composed event from the element. With `cancelable`, the result is false
   * when a listener called `preventDefault()`.
   */
  emit(name: string, detail: unknown, cancelable?: boolean): boolean;
  /** Register the painter for a non-data row kind. */
  setRowPainter(kind: number, painter: RowPainter): void;
  /** Change the sort through the same path as the header, so events and view state follow. */
  setSort(sort: AeGridSortItem[], source: AeGridChangeSource): void;
  /** Change the column filters; events and view state follow. */
  setFilters(filters: AeGridFilters, source: AeGridChangeSource): void;
  /** Change the group levels (`group` of the element); events and view state follow. */
  setGroup(group: AeGridGroupItem[], source: AeGridChangeSource): void;
  /**
   * Changes whenever what cells show may have changed (data, edits, formats, loaded rows, locale,
   * `repaint(true)`). The status bar, find and the cell renderers compare it to skip work.
   */
  readonly contentVersion: number;
  /**
   * Choose the aggregate of a column (`null`: none), as `grid.aggregates` does. A choice of the
   * user that changes something fires `ae-grid-aggregate-change`; the caller announces it.
   */
  setAggregate(columnId: string, fn: AeGridAggregate | null, source: AeGridChangeSource): void;
  /**
   * The rows of the data (`data`, or the rows a server supplies), also while a pivot is on
   * display; `source` is then the pivot's rows. State that belongs to rows of the data (staged
   * edits) is kept against this.
   */
  readonly dataSource: RowSource;
  /** Set or leave (`null`) pivot mode, as `grid.pivot` does, with the source of the change. */
  setPivot(pivot: AeGridPivot | null, source: AeGridChangeSource): void;
  /**
   * The columns of the data in their order, hidden ones included, without the grid's own
   * columns: what a pivot is made from, also while its generated columns are on display.
   */
  dataColumns(): readonly Col[];
  /** Column order, widths, pins and hidden columns. */
  columnState(): ColumnState;
  /** Replace column order, widths, pins and hidden columns; a view-change event follows. */
  setColumnState(state: Partial<ColumnState>, source: AeGridChangeSource): void;

  // ---- column menus slice
  /** A column by id, whether it is visible or hidden. */
  column(id: string): Col | undefined;
  /**
   * The non-scrolling root wrapper. Parent for role-less overlays that must not scroll (drag
   * ghost, drop indicator). Anything with a role or focus belongs inside a cell instead: the host
   * is `role="grid"` and may only own rows.
   */
  readonly overlay: HTMLElement;
  /**
   * Reserve extra height at the bottom of every header cell (floating filters). The header and
   * the body geometry follow; header cells stay one ARIA row.
   */
  setHeaderExtra(height: number): void;
  /**
   * Distinct values of a column with row counts, over the rows that pass the other columns'
   * filters and the quick filter. Runs where the pipeline runs (a Worker for large data).
   * Resolves to null when the data was replaced meanwhile.
   */
  distinct(col: Col, limit: number, options?: DistinctOptions): Promise<DistinctValues | null>;

  // ---- range selection, clipboard and export slice
  /** Top of the body viewport in virtual (unscaled) pixels; `virtualTop - scrollOffset` is its offset inside `body`. */
  readonly virtualTop: number;
  /** Inline scroll distance from the start edge, always >= 0. */
  readonly scrollX: number;
  /** Width of the scroll container without its scrollbar. */
  readonly viewportWidth: number;
  /** Visible height of the body (the viewport without the header). */
  readonly bodyHeight: number;
  /**
   * Scroll by exact amounts: `dy` in virtual (unscaled) pixels, `dx` in CSS pixels towards the
   * inline end, and render. Under scroll scaling an assigned `scrollTop` is a proportional
   * position, so a layer that scrolls by a distance (drag auto-scroll) uses this instead.
   * Returns whether anything moved.
   */
  scrollBy(dx: number, dy: number): boolean;
  /** Text of an arbitrary value as the column would show it (the grid's formatter and locale). */
  format(value: unknown, col: Col): string;
  /** BCP 47 tag the grid formats with, or undefined for the runtime default. */
  readonly locale: string | undefined;
  /**
   * Mark cells as selected for assistive technology. While a test is set, every rendered data cell
   * carries `aria-selected` and the host `aria-multiselectable`; pass null to remove both. Call
   * `repaint()` afterwards (and whenever the answer of the test changes).
   */
  setCellSelected(test: CellSelectedTest | null): void;

  // ---- pivot slice
  /** The header row group: parent of header rows a layer adds above the column headers. */
  readonly header: HTMLElement;
  /**
   * Number of ARIA header rows: 1, or more while a layer shows header rows above the column
   * headers. The view row with index i has `aria-rowindex` i + headerRows + 1.
   */
  readonly headerRows: number;
  /**
   * Make room for `count - 1` header rows (each as tall as the header) above the column headers
   * and shift the row indices of everything below. One layer draws those rows (the column
   * groups layer, for `columnGroups` and for the header groups of generated columns): it creates
   * them as children of `header`, before the row of column headers.
   */
  setHeaderRows(count: number): void;

  // ---- aggregates slice
  /**
   * Show the last row of the view in a bottom band instead of among the scrolling rows, so that
   * it stays in view (the grand total). It remains a row of the view in every other respect: the
   * renderer draws it, it can be the active cell, and ranges, copies and exports include it. The
   * band (see `band()`; give it the row's height with `setBand(name, height, 0)`) decides where
   * it sits among the other bands, and with that its `aria-rowindex`. `viewIndex` must be the
   * last index of the view; pass -1 to stop.
   */
  setBandRow(name: string, viewIndex: number): void;
  /** The view row shown in a band (`setBandRow`), or -1. */
  readonly bandRow: number;
  /** The band element that row is shown in, or null. Positioned, so layers can draw over the row. */
  readonly bandRowHost: HTMLElement | null;
  /**
   * The view index of a rendered row element, or -1. THE way from a row in the DOM to its place
   * in the view: `aria-rowindex` minus `rowIndexBase` is right for the scrolling rows only.
   */
  viewIndexOf(row: Element): number;

  // ---- grouping slice
  /** A layer's part of the view changed; `ae-grid-view-change` follows. */
  viewChanged(reason: AeGridViewChangeEventDetail['reason'], source: AeGridChangeSource): void;

  // --- cell editing
  /**
   * While suspended, the grid and every layer ignore key presses without preventing their
   * default: a control inside the grid (an open cell editor) has the keyboard.
   */
  suspendKeys(suspended: boolean): void;
  /**
   * Say which data cells are read-only; the renderer sets `aria-readonly="true"` on them. Pass
   * null to stop. Call `repaint(true)` when what the function returns may have changed.
   */
  setCellReadOnly(readOnly: ((sourceIndex: number, col: Col) => boolean) | null): void;
  /**
   * Cells of `col` were written into the data at these source indices. Brings sort and filter
   * keys up to date, re-runs the pipeline when the current view depends on the column, and
   * repaints.
   */
  cellsChanged(col: Col, sourceIndices: readonly number[]): void;
  /**
   * Write values the user gave cells without an editor (a paste) under the rules of each cell's
   * editor, as one undo step. Null, and nothing is written, unless the grid is the one that
   * applies edits (`editMode="apply"`).
   */
  applyUserEdits(
    edits: readonly UserEdit[],
    // Fill and batch slice: join the previous call's undo step, or bypass staging.
    options?: UserEditOptions,
  ): { applied: number; rejected: UserEditRejection[] } | null;

  // ---- server-side rows, master/detail and pinned rows slices
  /**
   * `aria-rowindex` of the view row 0: one more than the number of header rows (`headerRows`)
   * plus the rows of the bands above the scrolling rows. The view index of a rendered row is its
   * `aria-rowindex` minus this; nothing else may compute it.
   */
  readonly rowIndexBase: number;
  /** Height of an ordinary row in CSS pixels (`rowHeight`). */
  readonly rowHeight: number;
  /**
   * A band: a row group that stays in view above (`top`) or below (`bottom`) the scrolling rows,
   * as wide as the columns and scrolling sideways with them. The bands of an edge stack in
   * ascending `order` (top: downwards from the header; bottom: downwards to the grid's edge, so
   * the highest order is the last thing in the grid). Asking again for a name returns the same
   * element. The caller owns its content: rows with `role="row"`, whose cells must not have the
   * class `cell` (that is how the grid knows its own).
   */
  band(edge: 'top' | 'bottom', name: string, order: number): HTMLElement;
  /**
   * Say how tall a band is and how many rows of its own it holds (a view row shown in it with
   * `setBandRow` is not one of them). The grid takes the height off the scrolling area, counts
   * the rows in `aria-rowcount`, and moves `rowIndexBase` by the rows of top bands. This is the
   * one place the space above and below the scrolling rows is accounted for. May be called from `afterPaint`; the grid paints again when something changed.
   */
  setBand(name: string, height: number, rows: number): void;
  /** `aria-rowindex` of the first row of a band. */
  bandRowIndex(name: string): number;
  // ---- column groups, row features, touch, localisation and busy slice
  /** Height in CSS pixels of the header rows above the column header row. */
  readonly headerOffset: number;
  /** Group ancestry of a column, outermost first; empty for a column outside every group. */
  columnGroupPath(columnId: string): readonly ColumnGroupRef[];
  /** A message of the grid's message table (`grid.messages` over the defaults), placeholders filled. */
  readonly msg: Msg;
  /**
   * Register a decorator of data cells (tones and drag handles, find marks, note markers). Every
   * registered decorator runs on every fill of a cell, in the order the layers registered them
   * (the order of `layerFactories`), and must set and remove what it owns. Repaint afterwards.
   */
  addCellDecor(decor: CellDecor): void;
  /**
   * Row features slice: move a row of the data in place (source indices; they equal view indices
   * while nothing sorts, filters or groups). Selection and the active cell follow the row. False,
   * and nothing changes, unless the grid applies edits (`editMode="apply"`) and the data allows it.
   */
  moveSourceRow(fromIndex: number, toIndex: number): boolean;
  /**
   * Touch and pointer slice: replace the cell ranges, validated like an assignment of
   * `grid.ranges`, and report the change with `source`.
   */
  setCellRanges(ranges: AeGridRange[], source: AeGridChangeSource): void;
  /**
   * Cut: empty the cells of the selected ranges (else the active cell) that the user may edit,
   * the way Delete does: each change is asked for with `ae-grid-cell-edit`, and with
   * `editMode="apply"` the cells that were not refused are written as one undo step. Nothing is
   * announced. Null when there is no cell to act on or more than `MAX_CLEAR_CELLS` are selected.
   */
  clearUserCells(): UserClearResult | null;

  // ---- context menu, find and notes slice
  /**
   * Say that a layer is computing in slices on the main thread: the grid carries `aria-busy`, so
   * the busy indicator shows, until it is called with false.
   */
  setWorking(working: boolean): void;
  // ---- fill, batch editing, richer editors and cell renderers slice
  /**
   * Make `whenIdle()` wait for work that finishes in a later task and changes what the grid
   * shows (the filter pass of a dropdown editor over a very large list).
   */
  idleAfter(work: Promise<unknown>): void;
  /**
   * What `applyUserEdits` would do with one value, without writing: the value as it would be
   * stored, or why the cell refuses it (read-only, the editor's rules).
   */
  /**
   * Calculated columns are still being computed in the background. Their cells can be read
   * (each is then computed for its row alone), but whoever reads many rows waits: the grid
   * paints again, with a new content version, when the columns are complete.
   */
  readonly calcPending: boolean;
  checkUserEdit(edit: UserEdit): UserEditCheck;
  /** Batch editing is on: user edits are staged instead of written (`grid.editBatch`). */
  readonly staging: boolean;
  /**
   * Stage writes instead of making them. Null when batch editing is off (the caller then writes);
   * otherwise what changed, in the shape of the edit history, with staged values read back.
   */
  stageEdits(items: readonly StageItem[]): StagedChange[] | null;
  /** Batch editing: forget the undo and redo steps (they described staged values that are gone). */
  resetEditHistory(): void;
  /**
   * The rows as the cells show them: `source`, with staged values over stored ones while batch
   * editing has any. For reading what the user sees (copy, export); never for writing.
   */
  readonly shownSource: RowSource;
  /** Cell renderers: register the function that shows a cell's value as a widget; null removes it. */
  setCellWidget(widget: CellWidget | null): void;
  // --- quick slice
  /** Whether a data row is selected, by source index. */
  isRowSelected(sourceIndex: number): boolean;
  /**
   * The data the grid was just given holds the rows of the data before at other indices
   * (`moved`: source index before to source index after, -1 for a row that left). What names a
   * row by an id that is its index (a grid without `rowId`) goes with its row: the open details.
   * With `rowId` nothing is done, the rows are found by their ids.
   */
  rowsMoved(moved: (sourceIndex: number) => number): void;
  // ---- server slice
  /**
   * The rows of the source changed places (rows were added or removed inside a server's result):
   * `source` stands for the same rows under their new indices and replaces the grid's source, and
   * `view` is adopted. Everything that keys state on the identity of the source (the undo
   * history, an open editor, staged edits) lets go or finds its rows again by id, as for any new
   * source. The caller moves the active cell.
   */
  replaceSource(source: RowSource, view: RowView): void;
  // ---- cell spanning, PDF and notes-in-exports slice
  /** Which cell covers a position, or null before the spanning layer is connected. */
  readonly spans: SpanLookup | null;
  /** The spanning layer registers itself; the element then asks it before it paints and moves the active cell. */
  setSpans(api: SpanApi | null): void;
  /**
   * The element at a position itself, also when a spanning cell covers it (the element is then
   * hidden). `cellElement()` answers with the covering cell's element instead.
   */
  renderedCell(row: number, colId: string): HTMLElement | null;
  /** Notes-in-exports slice: the notes of a data row by column id, or null when it has none. */
  rowNotes(sourceIndex: number): ReadonlyMap<string, CellNote> | null;
  // ---- charts slice
  /**
   * The values of a chart over rows of the data, computed where sorting runs (a Worker for large
   * data) with the aggregates of the group rows. The promise resolves to null when the data was
   * replaced meanwhile. Null instead of a promise while the rows asked for are not the
   * pipeline's: server-side rows, and positions among the rows of a pivot.
   */
  chartData(request: ChartRequest): Promise<ChartValues | null> | null;
}

/** A cell's note as the notes part keeps it. */
export interface CellNote {
  readonly text: string;
  readonly author: string;
  /** Epoch milliseconds, or NaN. */
  readonly time: number;
}

// ---- fill, batch editing, richer editors and cell renderers slice

export type UserEditCheck =
  | { ok: true; value: unknown }
  | { ok: false; reason: 'read-only' | 'invalid'; message: string };

/** How `applyUserEdits` treats one call. */
export interface UserEditOptions {
  /** The call continues the previous one: its changes join that undo step (a write made in slices). */
  join?: boolean;
  /** Write into the data even while batch editing stages edits (committing the batch). */
  direct?: boolean;
}

export interface StageItem {
  source: number;
  col: Col;
  value: unknown;
}

export interface StagedChange {
  source: number;
  colId: string;
  field: string;
  before: unknown;
  after: unknown;
}

/**
 * Cell renderers: show the value of a data cell as a widget inside the cell. Called whenever a
 * cell is (re)filled, also for recycled elements. Returns true while a widget shows the value;
 * the renderer then leaves the cell's own text node empty.
 */
export type CellWidget = (
  cell: HTMLElement,
  viewIndex: number,
  sourceIndex: number,
  col: Col,
  text: string,
) => boolean;

/** Column groups slice: one ancestor group of a column. */
export interface ColumnGroupRef {
  readonly id: string;
  readonly header: string;
}

/**
 * Header groups of generated columns. A layer that replaces the columns on display (pivot mode)
 * describes the header cells above them as data; the column groups layer, which draws every
 * header row above the column headers, shows them instead of `columnGroups` for as long as the
 * generated columns are on display.
 */
export interface GeneratedHeaderGroups {
  /** Changes whenever `pathOf` may answer differently. */
  readonly token: unknown;
  /**
   * Group ancestry of a column, outermost first. Columns whose paths start with the same object
   * share a header cell, so the same group must be the same object for all of its columns.
   */
  pathOf(columnId: string): readonly ColumnGroupRef[];
}

/** Most cells one Delete or one cut clears. */
export const MAX_CLEAR_CELLS = 100_000;

/** What became of the cells a Delete or a cut was asked to empty. */
export interface UserClearResult {
  /** Cells the grid emptied (`editMode="apply"`). */
  cleared: number;
  /** Changes asked for with `ae-grid-cell-edit` that no listener canceled. */
  requested: number;
  /** Cells that may not be edited: the column, the row or the cell is read-only. */
  readOnly: number;
  /** Cells that cannot be empty: the editor requires a value, or it is a checkbox. */
  required: number;
}

// ---- column menus slice
/** Distinct values of one column (set filter). Values are filter keys, not display text. */
export interface DistinctValues {
  /**
   * At most `limit` values, the most frequent first, ties in ascending value order. Strings for
   * text columns; numbers otherwise (epoch milliseconds for dates, 0 and 1 for booleans).
   */
  values: Array<string | number>;
  /** Number of rows holding each value. */
  counts: number[];
  /** Source index of the first row holding each value, for formatting a label. */
  first: number[];
  /** Number of rows whose value is empty. */
  blanks: number;
  /** Number of distinct non-empty values counted (matching the search, when there is one). */
  distinct: number;
  /** How many of them are not in `values` because of the limit. */
  more: number;
}

/** What a set filter's value list asks for beyond the most frequent values. */
export interface DistinctOptions {
  /** Only values whose text contains this (case-insensitive), searched over all of them. */
  search?: string;
  /** Filter keys that are listed whatever their rank, when the column holds them. */
  keep?: Array<string | number>;
  /**
   * Quick slice: a condition on the column itself that narrows the list (the condition part of
   * a panel that shows a condition and the values at once). Local data only.
   */
  own?: AeGridFilter;
}

/**
 * An internal feature layer (cell editing, range selection, header menus, ...). Layers receive
 * input before the built-in behavior and are told about paints so overlays can follow.
 */
export interface GridLayer {
  readonly name: string;
  /** Called once, after the grid's first render. Keep the host for later use. */
  connect(host: GridHost): void;
  /**
   * Turn the pipeline's view into the view to show (for example flatten groups according to
   * their expansion state). Runs whenever the pipeline delivers a result, possibly before
   * `connect`, and again on `GridHost.refreshView()`.
   */
  transformView?(view: RowView): RowView;
  /** Return true when the key was handled; the grid then stops and prevents the default. */
  keydown?(event: KeyboardEvent, active: CellRef | null): boolean;
  /**
   * Asked, in `layerFactories` order, only after every layer's `keydown` declined the key and
   * before the grid's own handling: for a claim that must yield to every other one. The find bar
   * closes on Escape this way, after a note, a tooltip and a cell range had their turn.
   */
  fallbackKey?(event: KeyboardEvent, active: CellRef | null): boolean;
  /**
   * A layer asked before this one answered a plain navigation key (an arrow, Home, End or a page
   * key without modifiers) by moving the active cell. This layer was not offered the key.
   */
  navigated?(): void;
  /** Return true when the pointer event was handled. */
  pointerdown?(event: PointerEvent, hit: CellRef | null): boolean;
  /** Called after every paint with the rendered range. */
  afterPaint?(window: RenderWindow): void;
  /** Called when a header cell is created, to add controls such as a menu button. */
  headerCell?(cell: HTMLElement, col: LaidCol): void;
  /**
   * Called every time the element leaves the document; `connect` runs once only. Release what must
   * not outlive the document (timers, open popups, drags, listeners on `document` or `window`) and
   * keep listeners on the grid's own elements, or they are gone when the element is inserted again.
   */
  disconnect?(): void;
  // Grouping slice: hooks for layers whose state is part of the pipeline query and of the view.
  /** Add to the query before the pipeline runs (possibly before `connect`). */
  extendQuery?(query: PipelineQuery, columns: ColumnLookup): void;
  /** True when the layer changes which rows are shown, so there is nothing valid to show before the pipeline ran. */
  shapesRows?(columns: ColumnLookup): boolean;
  /** The layer's keys of `AeGridView`; return only keys that differ from the default view. */
  viewState?(columns: ColumnLookup): Record<string, unknown>;
  /** A view was assigned: take the layer's keys (absent keys mean the default). Return true when the pipeline must run again. */
  applyView?(view: Record<string, unknown>): boolean;
  // Master/detail slice
  /**
   * Row geometry when rows are not all `rowHeight` tall, or null for uniform rows. Asked before
   * every paint (possibly before `connect`), so it must be cheap and return the same object
   * while nothing changed: a new object is a geometry change.
   */
  rowMetrics?(view: RowView, source: RowSource, rowHeight: number): RowMetrics | null;
  /**
   * Advanced filter slice: the layer's part of what `ae-grid-filter` reports. The event fires
   * when `key` changed since the last report; `detail` is merged into the event's detail.
   */
  filterState?(columns: ColumnLookup): LayerFilterState | null;
}

// ---- cell editing

/** A value the user gave a cell without an editor: a pasted cell. */
export interface UserEdit {
  /** Source index of the row. */
  source: number;
  col: Col;
  /** The value, already of the column's type (`null` for empty). */
  value: unknown;
  /** The text it was read from. */
  text: string;
}

export interface UserEditRejection {
  edit: UserEdit;
  /** `read-only`: the user may not edit the cell. `invalid`: the editor's rules refuse the value. */
  reason: 'read-only' | 'invalid';
  message: string;
}
