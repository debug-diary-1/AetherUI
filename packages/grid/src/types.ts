/**
 * Public, function-free description of an `<ae-grid>`: columns, formats, filters, sort and view
 * state are plain JSON so they can be stored, diffed, and produced by an AI.
 */

/** Value type of a column. It selects sorting, filtering and default formatting. */
export type AeGridColumnType = 'text' | 'number' | 'date' | 'boolean';

/** Number formatting through `Intl.NumberFormat`. */
export interface AeGridNumberFormat {
  kind: 'number';
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  /** Thousands separators. Default `true`. */
  useGrouping?: boolean;
  notation?: 'standard' | 'compact';
}

/** Currency formatting through `Intl.NumberFormat`. */
export interface AeGridCurrencyFormat {
  kind: 'currency';
  /** ISO 4217 code, for example `"USD"`. */
  currency: string;
  currencyDisplay?: 'symbol' | 'narrowSymbol' | 'code' | 'name';
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

/** Percent formatting: `0.25` renders as `25%`. */
export interface AeGridPercentFormat {
  kind: 'percent';
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

/** Date and time formatting through `Intl.DateTimeFormat`. */
export interface AeGridDateFormat {
  kind: 'date';
  dateStyle?: 'full' | 'long' | 'medium' | 'short';
  timeStyle?: 'full' | 'long' | 'medium' | 'short';
  /** IANA time zone, for example `"UTC"`. */
  timeZone?: string;
}

/** Text shown for boolean values. */
export interface AeGridBooleanFormat {
  kind: 'boolean';
  trueText?: string;
  falseText?: string;
}

/** Cell formatting as data. There are no formatter callbacks. */
export type AeGridFormat =
  | AeGridNumberFormat
  | AeGridCurrencyFormat
  | AeGridPercentFormat
  | AeGridDateFormat
  | AeGridBooleanFormat;

/** Which control edits a cell. */
export type AeGridEditorKind = 'text' | 'number' | 'date' | 'boolean' | 'select';

/** One choice of a `select` editor. */
export interface AeGridEditorOption {
  /** The value written to the cell. */
  value: string | number | boolean | null;
  /** Text shown for the choice. Defaults to the value as text. */
  label?: string;
}

/** How a cell is edited and what it accepts, as data. There are no validator callbacks. */
export interface AeGridEditor {
  /** Default: the column's `type`. */
  kind?: AeGridEditorKind | AeGridRichEditorKind;
  /** Choices of a `select` editor (at most 1,000). */
  options?: AeGridEditorOption[];
  /** Smallest accepted value: a number, or for dates an ISO 8601 string or epoch milliseconds. */
  min?: number | string;
  /** Largest accepted value, as `min`. */
  max?: number | string;
  /** Numbers must be `min` (or 0) plus a whole multiple of `step`. */
  step?: number;
  /** Longest accepted text. Default 10,000; 256 when `pattern` is set. */
  maxLength?: number;
  /** An empty value is rejected. Default `false`. */
  required?: boolean;
  /**
   * Regular expression source the whole text must match (`text` editors). Patterns that could
   * take too long to match (nested repetitions, backreferences, too many optional or repeated
   * parts) are ignored with a warning.
   */
  pattern?: string;
  /** Message shown and announced when `pattern` does not match. */
  patternMessage?: string;
}

/** One column. Every member is JSON; unknown members are ignored. */
export interface AeGridColumn {
  /** Stable identifier. Defaults to `field`. */
  id?: string;
  /** Property of the row object (dot paths such as `"address.city"` work) or key of a columnar data set. Defaults to `id`. */
  field?: string;
  /** Header text. Defaults to `id`. */
  header?: string;
  /** Default `"text"`. */
  type?: AeGridColumnType;
  /** Width in CSS pixels. Default 150. Clamped to `minWidth`–`maxWidth`. */
  width?: number;
  /** Default 48. Never below 24. */
  minWidth?: number;
  /** Default 2000. Never above 4000. */
  maxWidth?: number;
  /** Freeze the column at the inline start (`"left"`) or inline end (`"right"`) edge. */
  pin?: 'left' | 'right';
  /** Text alignment. Number columns default to `"end"`, others to `"start"`. */
  align?: 'left' | 'center' | 'right' | 'start' | 'end';
  /** Default `true`. A column with `false` is never sorted, by the user or by a view. */
  sortable?: boolean;
  /** Default `true`. A column with `false` ignores column filters and the quick filter. */
  filterable?: boolean;
  /** Default `true`. */
  resizable?: boolean;
  /** Default `false`. */
  hidden?: boolean;
  /** How values are turned into text. */
  format?: AeGridFormat;
  /**
   * How text is ordered when sorting. `"natural"` (default): the locale's alphabet with digit runs
   * compared as numbers (`"item 2"` before `"item 10"`). `"locale"`: the locale's alphabet, digits
   * as characters. `"binary"`: UTF-16 code unit order, the fastest.
   */
  collation?: 'natural' | 'locale' | 'binary';
  /**
   * Grouping slice: the value shown for this column on group rows and on the grand-total row.
   * Empty cells are skipped by every function. `sum` and `avg` need a number or boolean column.
   */
  aggregate?: AeGridAggregate;
  // --- row features slice
  /**
   * Conditional formatting as data: the first rule whose `when` a cell's value satisfies gives the
   * cell its `tone` and/or `bold`. At most 20 rules are used.
   */
  conditional?: AeGridConditionalRule[];
  /** Default `false`. `true` shows the full text of a truncated cell in a tooltip on hover and on keyboard focus. */
  tooltip?: boolean;
  // --- cell editing
  /** Default `false`. `true` lets the user edit the column's cells. */
  editable?: boolean;
  /** The editor and its validation rules. Default: an editor for the column's `type`. */
  editor?: AeGridEditor;
  /** Field holding a boolean per row; where it is `true` this column's cell is read-only. */
  readOnlyField?: string;
  // --- calculated columns
  /**
   * Makes this a calculated column: its value in every row is the result of this formula, for
   * example `"[price] * [qty] * (1 - [discount])"`. `[id]` refers to another column of the same
   * row. See the README for the language. The column is never editable and ignores `field`.
   * At most 1,000 characters.
   */
  formula?: string;
}

/** One sort key. Earlier entries take precedence. */
export interface AeGridSortItem {
  /** Column id. */
  column: string;
  direction: 'asc' | 'desc';
  /** Where empty values go, independent of direction. Default `"last"`. */
  nulls?: 'first' | 'last';
}

/** Text filter. Comparison ignores case unless `caseSensitive` is set. */
export interface AeGridTextFilter {
  kind: 'text';
  op:
    | 'contains'
    | 'notContains'
    | 'equals'
    | 'notEquals'
    | 'startsWith'
    | 'endsWith'
    | 'blank'
    | 'notBlank';
  value?: string;
  caseSensitive?: boolean;
}

/** Number filter. `between` is inclusive and uses `value` and `valueTo`. */
export interface AeGridNumberFilter {
  kind: 'number';
  op: 'equals' | 'notEquals' | 'lt' | 'lte' | 'gt' | 'gte' | 'between' | 'blank' | 'notBlank';
  /**
   * The operand: a number, a numeric string (`"12.5"`, `"1234567890123456789"`) or a BigInt.
   * Read back from the grid it is a number, or a decimal string for an integer beyond 2^53,
   * so the filter model stays plain JSON.
   */
  value?: number | string | bigint;
  /** Upper bound of `between`, in the same forms as `value`. */
  valueTo?: number | string | bigint;
}

/** Date filter. Values are ISO 8601 strings or epoch milliseconds. `between` is inclusive. */
export interface AeGridDateFilter {
  kind: 'date';
  op: 'equals' | 'notEquals' | 'before' | 'after' | 'between' | 'blank' | 'notBlank';
  value?: string | number;
  valueTo?: string | number;
}

/** Set filter: keeps rows whose value is one of `values`. `null` matches empty cells. */
export interface AeGridSetFilter {
  kind: 'set';
  values: Array<string | number | boolean | null>;
}

/** A column filter. */
/**
 * What the grid keeps in place of a filter it was given for a column but could not understand
 * (unknown kind or operator, an operand that is not a number or date). It matches no rows, so
 * a mistake shows as an empty grid instead of as unfiltered data.
 */
export interface AeGridInvalidFilter {
  kind: 'invalid';
}

export type AeGridFilter =
  | AeGridTextFilter
  | AeGridNumberFilter
  | AeGridDateFilter
  | AeGridSetFilter
  | AeGridInvalidFilter;

/** Column filters keyed by column id. */
export type AeGridFilters = Record<string, AeGridFilter>;

/** Identity of a row: the value of the `rowId` field, or the row's index in `data`. */
export type AeGridRowId = string | number;

// ---------------------------------------------------------------- grouping slice

/** Aggregate functions. Empty cells (`null`, `undefined`, `''`, `NaN`) are skipped by all of them. */
export type AeGridAggregate =
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'count'
  | 'countDistinct'
  | 'first'
  | 'last';

/** One level of row grouping. Earlier entries are outer levels. */
export interface AeGridGroupItem {
  /** Column id whose values form the groups. */
  column: string;
  /**
   * What orders the groups of this level: their `key` (default), their row `count`, or the
   * `aggregate` of the column named by `orderColumn`.
   */
  orderBy?: 'key' | 'count' | 'aggregate';
  /** Column id whose aggregate orders the groups when `orderBy` is `"aggregate"`. */
  orderColumn?: string;
  /** Default: the direction `sort` gives the grouped column, else `"asc"`. */
  direction?: 'asc' | 'desc';
}

/**
 * The value that identifies a group at its level, as JSON: the text of a text column, the number
 * of a number column (integers beyond 2^53 as a string of digits), epoch milliseconds of a date
 * column, `true`/`false` of a boolean column, and `null` for the group of empty cells.
 */
export type AeGridGroupKey = string | number | boolean | null;

/** Which groups (or tree rows) are open: a default plus the ones that differ from it. */
export interface AeGridExpansion {
  /** State of every group that is not listed in `toggled`. Default `"collapsed"`. */
  default?: 'collapsed' | 'expanded';
  /** Key paths (outermost key first) of groups in the opposite state. At most 2,000 are kept. */
  toggled?: AeGridGroupKey[][];
}

/** An aggregate result. `sum` of a column holding integers beyond 2^53 is a `bigint`. */
export type AeGridAggregateValue = unknown;

/** A group, as reported by `getRow()` for a group row. */
export interface AeGridGroupInfo {
  /** Column id the rows are grouped by at this level. */
  column: string;
  key: AeGridGroupKey;
  /** Keys from the outermost level down to this group. */
  path: AeGridGroupKey[];
  /** The key as displayed (formatted like a cell of the column). */
  text: string;
  /** Zero-based depth: 0 for the outermost groups. */
  level: number;
  /** Data rows in the group after filtering, including those of nested groups. */
  count: number;
  /** Direct children: nested groups, or rows for the innermost level. */
  childCount: number;
  expanded: boolean;
  /** Aggregate value by column id, for every column with `aggregate`. `null` when there is none. */
  aggregates: Record<string, AeGridAggregateValue>;
}

/** Tree data: each row names its parent row. */
export interface AeGridTree {
  /** Field holding the id (`rowId` value, or the index without `rowId`) of the row's parent. */
  parentField: string;
}

/** Where a data row is in the tree, as reported by `getRow()` while `tree` is set. */
export interface AeGridTreeInfo {
  /** Zero-based depth: 0 for rows without a parent. */
  level: number;
  /** Direct children after filtering. */
  childCount: number;
  /** All rows below this one after filtering. */
  descendantCount: number;
  expanded: boolean;
  /** Id of the parent row, or `null` for a root. */
  parentId: AeGridRowId | null;
}

/** What `getRow()` returns for a data row. */
export interface AeGridDataRowInfo {
  kind?: undefined;
  rowId: AeGridRowId;
  data: Record<string, unknown> | null;
  /** Present while `tree` is set. */
  tree?: AeGridTreeInfo;
}

/** What `getRow()` returns for a group row. */
export interface AeGridGroupRowInfo {
  kind: 'group';
  rowId: null;
  data: null;
  group: AeGridGroupInfo;
}

/** What `getRow()` returns for the grand-total row. */
export interface AeGridTotalRowInfo {
  kind: 'total';
  rowId: null;
  data: null;
  /** Data rows after filtering. */
  count: number;
  aggregates: Record<string, AeGridAggregateValue>;
}

export type AeGridRowInfo = AeGridDataRowInfo | AeGridGroupRowInfo | AeGridTotalRowInfo;

export interface AeGridGroupEventDetail {
  group: AeGridGroupItem[];
  /** Rows displayed, including group rows. */
  rowCount: number;
  source: AeGridChangeSource;
}

export interface AeGridExpandEventDetail {
  /** Display index of the group row, or -1 for expand all / collapse all. */
  rowIndex: number;
  /** Key path of the group, or `null` for expand all / collapse all. */
  path: AeGridGroupKey[] | null;
  expanded: boolean;
  /** Rows displayed after the change. */
  rowCount: number;
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end grouping slice

/**
 * The complete, serializable view of a grid. Reading `grid.view` and assigning it back, to the same
 * grid or another with the same columns, restores the view exactly.
 */
export interface AeGridView {
  sort?: AeGridSortItem[];
  filters?: AeGridFilters;
  quickFilter?: string;
  /** Ids of all columns in display order (pinned regions are applied on top of this order). */
  columnOrder?: string[];
  /** Width in CSS pixels by column id. */
  columnWidths?: Record<string, number>;
  pinned?: { left?: string[]; right?: string[] };
  /** Ids of hidden columns. */
  hidden?: string[];
  /** Selected row ids. Only present when requested with `getView({ selection: true })`. */
  selection?: AeGridRowId[];
  /** Cell ranges. Only present when requested with `getView({ ranges: true })`. */
  ranges?: AeGridRange[];
  /** Grouping slice: group levels, outermost first. Present only while rows are grouped. */
  group?: AeGridGroupItem[];
  /** Grouping slice: open and closed groups. Present only when it differs from all collapsed. */
  expansion?: AeGridExpansion;
  /** Grouping slice: show the grand-total row. Present only when `true`. */
  grandTotal?: boolean;
  /** Column groups slice: ids of collapsed column groups. Present only when there are any. */
  collapsedColumnGroups?: string[];
  /** Advanced filter slice: the grid-level filter expression. Present only when there is one. */
  advancedFilter?: AeGridAdvancedFilter;
  /** Side bar slice: the open tool panel. Present only while the side bar is shown and a panel is open. */
  sideBar?: { open: AeGridSideBarPanel };
}

// ---------------------------------------------------------------- column groups slice

/**
 * A group of columns shown as a spanning header cell above them. Groups nest up to 5 levels; at
 * most 500 groups are used. A column belongs to at most one group (the first that names it).
 */
export interface AeGridColumnGroup {
  /** Stable identifier, unique among the groups. */
  id: string;
  /** Header text. Defaults to `id`. */
  header?: string;
  /** Column ids and nested groups, in any mix. */
  children: Array<string | AeGridColumnGroup>;
  /** The user can collapse the group to a subset of its columns. Default `false`. */
  collapsible?: boolean;
  /** Columns that stay while the group is collapsed. Default: its first shown column. */
  collapsedShows?: string[];
}

/** A column group was collapsed or expanded. */
export interface AeGridColumnGroupToggleEventDetail {
  groupId: string;
  collapsed: boolean;
  /** Ids of all collapsed column groups after the change. */
  collapsedColumnGroups: string[];
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end column groups slice

// ---------------------------------------------------------------- row features slice

/** What a conditional formatting rule gives a cell. The colors come from `--ae-grid-tone-*`. */
export type AeGridConditionalTone = 'positive' | 'negative' | 'warning' | 'info' | 'muted';

/**
 * The condition of a rule: a column filter without the need to name its kind, which defaults to
 * the column's type (`{ op: 'gt', value: 100 }` on a number column, `{ op: 'contains', value:
 * 'late' }` on a text column, `{ op: 'before', value: '2024-01-01' }` on a date column,
 * `{ op: 'equals', value: true }` on a boolean column). It is decided like the filter.
 */
export type AeGridConditionalWhen =
  | (Omit<AeGridTextFilter, 'kind'> & { kind?: 'text' })
  | (Omit<AeGridNumberFilter, 'kind' | 'value'> & {
      kind?: 'number';
      value?: number | string | bigint | boolean;
    })
  | (Omit<AeGridDateFilter, 'kind'> & { kind?: 'date' })
  | AeGridSetFilter;

/** One conditional formatting rule of a column. A rule needs a `tone`, `bold`, or both. */
export interface AeGridConditionalRule {
  when: AeGridConditionalWhen;
  tone?: AeGridConditionalTone;
  /** Default `false`. */
  bold?: boolean;
}

/** A row is about to move (drag of the row handle, or Alt+ArrowUp/ArrowDown). Cancelable. */
export interface AeGridRowMoveEventDetail {
  rowId: AeGridRowId;
  /** Index of the row in the view before the move. */
  fromIndex: number;
  /** Index the row has after the move. */
  toIndex: number;
  /** Id of the row it is placed before; `null` when it becomes the last row. */
  beforeRowId: AeGridRowId | null;
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end row features slice

/** Columnar data: one array or typed array per field, all rows at the same index. */
export interface AeGridColumnarData {
  columns: Record<string, ArrayLike<unknown>>;
  /** Defaults to the length of the shortest column. */
  rowCount?: number;
}

/**
 * Row objects, or columnar data. The grid never copies either, and writes to them only when asked:
 * through `applyEdits()`, undo and redo of such writes, or user edits with `editMode: 'apply'`.
 */
export type AeGridData = ReadonlyArray<Record<string, unknown>> | AeGridColumnarData;

/** Position of a cell. `rowIndex` is the index in the sorted and filtered view; `-1` is the header row. */
export interface AeGridCellPosition {
  rowIndex: number;
  rowId: AeGridRowId | null;
  columnId: string;
}

/** Who caused a change: a person using the grid, or code setting properties or calling methods. */
export type AeGridChangeSource = 'user' | 'api';

export interface AeGridSortEventDetail {
  sort: AeGridSortItem[];
  rowCount: number;
  source: AeGridChangeSource;
}

export interface AeGridFilterEventDetail {
  filters: AeGridFilters;
  quickFilter: string;
  /** Rows that pass the filters. */
  rowCount: number;
  /** Rows in `data`. */
  totalRowCount: number;
  source: AeGridChangeSource;
  /** Advanced filter slice: `advancedFilter` as validated. Left out while there is none. */
  advancedFilter?: AeGridAdvancedFilter;
  /** Advanced filter slice: mode and number of ids of `rowFilter` (never the ids). Left out while there is none. */
  rowFilter?: AeGridRowFilterInfo;
}

export interface AeGridSelectEventDetail {
  /** Row that changed, or `null` for a change that affects several rows. */
  rowId: AeGridRowId | null;
  /** New state of `rowId`; for bulk changes, whether rows were added. */
  selected: boolean;
  selectedCount: number;
  source: AeGridChangeSource;
}

export interface AeGridCellFocusEventDetail extends AeGridCellPosition {
  /** One-based position of the column among visible columns. */
  columnIndex: number;
  /** Raw value of the cell; `undefined` for header cells. */
  value: unknown;
}

export interface AeGridColumnResizeEventDetail {
  columnId: string;
  width: number;
  source: AeGridChangeSource;
}

export interface AeGridViewChangeEventDetail {
  view: AeGridView;
  reason:
    | 'sort'
    | 'filter'
    | 'column-resize'
    | 'column-state'
    | 'view'
    | 'group'
    | 'expand'
    | 'column-groups'
    // Side bar slice
    | 'side-bar';
  source: AeGridChangeSource;
}

// ---- column menus slice

/** A column moved to another place in `view.columnOrder`. */
export interface AeGridColumnMoveEventDetail {
  columnId: string;
  /** Previous zero-based index in `view.columnOrder`. */
  fromIndex: number;
  /** New zero-based index in `view.columnOrder`. */
  toIndex: number;
  /** Ids of all columns in the new order. */
  columnOrder: string[];
  source: AeGridChangeSource;
}

/** A column was shown or hidden. */
export interface AeGridColumnVisibilityEventDetail {
  columnId: string;
  visible: boolean;
  /** Ids of all hidden columns after the change. */
  hidden: string[];
  source: AeGridChangeSource;
}

/** A column was pinned to an edge or unpinned. */
export interface AeGridColumnPinEventDetail {
  columnId: string;
  /** `null` when the column is no longer pinned. */
  pin: 'left' | 'right' | null;
  /** All pinned column ids after the change. */
  pinned: { left: string[]; right: string[] };
  source: AeGridChangeSource;
}

export interface AeGridRenderEventDetail {
  /** First and last rendered view row (inclusive); `-1` when there are no rows. */
  firstRow: number;
  lastRow: number;
  rowCount: number;
}

export interface AeGridCellClickEventDetail extends AeGridCellPosition {
  value: unknown;
}

// ---------------------------------------------------------------- range selection, clipboard, export

/**
 * A rectangle of cells: rows by their index in the current view, columns by id. Both ends are
 * inclusive. As reported by the grid, `startRow <= endRow` and `startColumn` is displayed before
 * (or is) `endColumn`.
 */
export interface AeGridRange {
  startRow: number;
  /** Defaults to `startRow`. */
  endRow?: number;
  startColumn: string;
  /** Defaults to `startColumn`. */
  endColumn?: string;
}

/** A range as the grid reports it: every member present and in order. */
export type AeGridResolvedRange = Required<AeGridRange>;

export interface AeGridRangeChangeEventDetail {
  ranges: AeGridResolvedRange[];
  /** Cells in all ranges (cells covered twice count twice). */
  cellCount: number;
  source: AeGridChangeSource;
}

/** How `copy()` and Ctrl/⌘+C write cells. Plain data. */
export interface AeGridCopyOptions {
  /** `"formatted"` (default): the text shown in the cells. `"raw"`: unformatted values (numbers as digits, dates as ISO 8601). */
  values?: 'formatted' | 'raw';
  /** Put the column headers in the first line. Default `false`. */
  headers?: boolean;
  /** Column groups slice: put one line per column group level above the cells (and above the headers). Default `false`. */
  groupHeaders?: boolean;
  /** Also write a `text/html` table for spreadsheets. Default `true`; left out above 200,000 cells. */
  html?: boolean;
  /** Prefix text cells that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`. Default `false`. */
  guardFormulas?: boolean;
  /**
   * Also write the group rows and the total row inside the selection: the group's key and row
   * count in the first column without an aggregate, the aggregates in their columns.
   * Default `false`: only data rows are copied.
   */
  groupRows?: boolean;
}

export interface AeGridCopyResult {
  /** The tab-separated text. */
  text: string;
  rowCount: number;
  columnCount: number;
  cellCount: number;
  /** Whether the text reached the clipboard. `false` when the browser refused; `text` is still complete. */
  written: boolean;
  /** Whether rows were left out because the copy was larger than the limit. */
  truncated: boolean;
}

export interface AeGridCopyEventDetail {
  rowCount: number;
  columnCount: number;
  cellCount: number;
  written: boolean;
  truncated: boolean;
  source: AeGridChangeSource;
}

/** One cell a paste wants to change. Same member names as an edit: `rowId`, `columnId`, `value`. */
export interface AeGridPasteChange {
  rowId: AeGridRowId;
  /** Index of the row in the current view. */
  rowIndex: number;
  columnId: string;
  /** The pasted text parsed for the column's type with the grid's locale; `null` clears the cell. */
  value: unknown;
  /** The pasted text. */
  text: string;
}

/** A pasted cell whose text is not a value of the column's type. */
export interface AeGridPasteRejection {
  rowId: AeGridRowId;
  rowIndex: number;
  columnId: string;
  text: string;
  /**
   * The text is not a value of the column's type (`not-a-…`), or, where the grid applies the
   * paste itself (`editMode="apply"`), the cell may not be edited (`read-only`) or its editor's
   * rules refuse the value (`invalid`).
   */
  reason: 'not-a-number' | 'not-a-date' | 'not-a-boolean' | 'read-only' | 'invalid';
  /** Why the value was refused, for `read-only` and `invalid`. */
  message?: string;
}

export interface AeGridPasteEventDetail {
  changes: AeGridPasteChange[];
  rejected: AeGridPasteRejection[];
  /** The rectangle the paste covers. */
  range: AeGridResolvedRange;
  /** Whether cells were left out because the paste was larger than the limit. */
  truncated: boolean;
  source: AeGridChangeSource;
  /**
   * Cells the grid wrote. Set after the event, and only with `editMode="apply"` when no listener
   * called `preventDefault()`; `paste()` returns the detail with it.
   */
  applied?: number;
}

export interface AeGridPasteOptions {
  /** Field separator. `"auto"` (default): tab, or comma when the text has no tab and uses quoted fields. */
  delimiter?: 'auto' | '\t' | ',' | ';';
}

/** What `exportCsv()` and `exportXlsx()` write. Plain data apart from `signal`. */
export interface AeGridExportOptions {
  /**
   * `"view"` (default): every data row that passes the filters, in the grid's order, including the
   * rows of collapsed groups. `"range"`: the selected cell ranges.
   */
  scope?: 'view' | 'range';
  /**
   * Also write the group rows and the total row: the group's key and row count in the first column
   * without an aggregate, the aggregates in their columns. The file then holds the rows as
   * displayed, so the rows of collapsed groups are not in it. Default `false`.
   */
  groupRows?: boolean;
  /** Ids of the columns to write, in this order. Default: the visible columns in display order. */
  columns?: string[];
  /** Write the column headers first. Default `true`. */
  headers?: boolean;
  /**
   * Column groups slice: write one row per column group level above the column headers, with a
   * group's header in the first column of each run of its columns. Default `false`.
   */
  groupHeaders?: boolean;
  /**
   * Row features slice: write the row numbers as a first column (`scope: "view"` only). The
   * number is the row's position among the rows written. Default `false`: the row number column
   * of the grid is never part of a file or a copy.
   */
  rowNumbers?: boolean;
  /** `"raw"` (default): values (typed cells in XLSX). `"formatted"`: the text shown in the grid. */
  values?: 'raw' | 'formatted';
  /** When set, the browser also saves the file under this name (the extension is added if missing). */
  downloadFileName?: string;
  /** Aborts the export; the returned promise rejects with an `AbortError`. */
  signal?: AbortSignal;
}

export interface AeGridCsvExportOptions extends AeGridExportOptions {
  /** Default `","`. */
  delimiter?: ',' | ';' | '\t';
  /** Start the file with a UTF-8 byte order mark (Excel needs it to read non-ASCII text). Default `false`. */
  bom?: boolean;
  /** Prefix text cells that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`. Default `true`. */
  guardFormulas?: boolean;
}

export interface AeGridXlsxExportOptions extends AeGridExportOptions {
  /** Default `"Sheet1"`. Characters a sheet name cannot contain are removed; at most 31 are used. */
  sheetName?: string;
  /** Deflate the file when the browser has `CompressionStream`. Default `true`. */
  compress?: boolean;
}

export interface AeGridExportEventDetail {
  format: 'csv' | 'xlsx';
  /** Data rows written (the header row is not counted). */
  rowCount: number;
  columnCount: number;
  /** Size of the file in bytes. */
  size: number;
  /** Whether rows were left out because a limit of the format or of the grid was reached. */
  truncated: boolean;
}

export interface AeGridExportProgressEventDetail {
  operation: 'copy' | 'csv' | 'xlsx';
  rowsDone: number;
  rowCount: number;
}

// --- cell editing

/** One requested change of a cell value. */
export interface AeGridCellEditEventDetail {
  rowId: AeGridRowId;
  /** Position of the row in the current view, or -1 when it is filtered out. */
  rowIndex: number;
  columnId: string;
  /** The value the cell holds now. */
  oldValue: unknown;
  /** The validated value in the form it would be written. */
  newValue: unknown;
  /** `user`: an editor was committed. `undo` / `redo`: an earlier write is being reverted or repeated. */
  source: 'user' | 'undo' | 'redo';
  /** Batch editing: `true` when the change will be staged (`grid.editBatch`), not written or left to you. */
  staged?: boolean;
}

/** A change for `applyEdits()`. */
export interface AeGridEdit {
  rowId: AeGridRowId;
  columnId: string;
  /** Written as given; `undefined` is written as `null`. */
  value: unknown;
}

/** An edit `applyEdits()` did not write, and why. */
export interface AeGridRejectedEdit {
  rowId: unknown;
  columnId: unknown;
  /**
   * `unknown-row` / `unknown-column`: no such row id or column id. `not-writable`: the place cannot
   * be written (the `rowId` field, a frozen row, a missing column array). `invalid-value`: the value
   * cannot be stored there (for example text in a typed array).
   */
  reason: 'unknown-row' | 'unknown-column' | 'not-writable' | 'invalid-value';
}

export interface AeGridApplyEditsResult {
  /** Cells whose value changed. Edits equal to the current value are skipped and not counted. */
  applied: number;
  /** Edits that were not written (at most the first 1,000 are listed). */
  rejected: AeGridRejectedEdit[];
}

// ---------------------------------------------------------------- context menu, find and notes slice

/**
 * Ids of the built-in items of the cell context menu. `export`, `pin` and `sort` are submenus
 * (their items can also be named on their own); `separator` is a dividing line. An item whose
 * feature is not in use is left out (the group items without grouping, `cut` and `paste` when the
 * grid or the browser has no such operation); one that does not apply to the cell is disabled.
 */
export type AeGridContextMenuBuiltIn =
  | 'copy'
  | 'copyWithHeaders'
  | 'cut'
  | 'paste'
  | 'export'
  | 'exportCsv'
  | 'exportXlsx'
  | 'editCell'
  | 'clearCells'
  | 'fillDown'
  | 'fillRight'
  | 'commitEdits'
  | 'discardEdits'
  | 'selectAll'
  | 'showNote'
  | 'editNote'
  | 'deleteNote'
  | 'expand'
  | 'collapse'
  | 'expandAll'
  | 'collapseAll'
  | 'pin'
  | 'pinLeft'
  | 'pinRight'
  | 'unpin'
  | 'hideColumn'
  | 'autoSizeColumn'
  | 'sort'
  | 'sortAscending'
  | 'sortDescending'
  | 'clearSort'
  | 'filterByValue'
  | 'clearColumnFilter'
  | 'groupByColumn'
  | 'separator';

/** An item of the application: choosing it fires `ae-grid-context-menu-action` with its `id`. */
export interface AeGridContextMenuCustomItem {
  /** Reported in the event. At most 64 characters. */
  id: string;
  /** Shown as text. At most 100 characters are used. */
  label: string;
  /**
   * A named icon: lower-case letters, digits and hyphens. The item gets an element with the parts
   * `menu-icon` and `menu-icon-<name>` in front of its label, which a theme draws.
   */
  icon?: string;
  /** Show the item but do not let it be chosen. */
  disabled?: boolean;
}

/** A submenu. Menus nest at most 3 levels deep. */
export interface AeGridContextMenuSubmenu {
  label: string;
  icon?: string;
  items: AeGridContextMenuItem[];
}

export type AeGridContextMenuItem =
  | AeGridContextMenuBuiltIn
  | AeGridContextMenuCustomItem
  | AeGridContextMenuSubmenu;

/** The cell context menu as data. At most 100 items in all are used. */
export interface AeGridContextMenu {
  items: AeGridContextMenuItem[];
}

/** The cell a context menu belongs to. Everything is plain JSON. */
export interface AeGridContextMenuTarget {
  /** Index of the row in the current view. */
  rowIndex: number;
  /** Id of a data row; `null` for a group row or the total row. */
  rowId: AeGridRowId | null;
  columnId: string;
  /**
   * Value of the cell: a string (at most 2,000 characters), number, boolean or `null`. Dates are
   * ISO 8601 strings and BigInts strings of digits. `null` for cells without a value.
   */
  value: string | number | boolean | null;
  /** The selected cell ranges at that moment (at most 64). */
  ranges: AeGridResolvedRange[];
}

/** The context menu is about to open. Cancelable: the grid then opens nothing. */
export interface AeGridContextMenuEventDetail extends AeGridContextMenuTarget {
  rowKind: 'data' | 'group' | 'total';
  /** What asked for the menu. */
  trigger: 'pointer' | 'keyboard' | 'touch' | 'api';
}

/** An item of the context menu was chosen. Cancelable: a built-in item then does nothing. */
export interface AeGridContextMenuActionEventDetail extends AeGridContextMenuTarget {
  /** The built-in id, or the `id` of a custom item. */
  id: string;
  /** Whether the item is one of the grid's own. */
  builtIn: boolean;
}

/** What to find. The search is over the displayed text of the cells. */
export interface AeGridFind {
  /** The text to look for, as typed (no wildcards, no regular expressions). At most 1,000 characters. */
  query: string;
  /** Upper and lower case must match. Default `false`. */
  matchCase?: boolean;
  /** The whole text of the cell must equal the query. Default `false`: the cell contains it. */
  wholeCell?: boolean;
  /** Ids of the columns to search. Default: every visible column. Hidden columns are never searched. */
  columns?: string[];
  /**
   * Also search the rows inside collapsed groups (and collapsed tree rows). Going to a match in
   * such a row expands all groups. Default `false`: only displayed rows are searched.
   */
  expandGroups?: boolean;
}

/** The state of a find: fired when a search finishes and when the current match changes. */
export interface AeGridFindEventDetail {
  query: string;
  /** Number of matching cells found, at most 10,000. */
  matchCount: number;
  /** There are more matching cells than `matchCount`. */
  capped: boolean;
  /** The search is still running; `matchCount` is what was found so far. */
  searching: boolean;
  /** The match that is the active cell, or `null`. */
  current: { rowIndex: number; columnId: string } | null;
}

/** A note (comment) on a cell. The application owns the list. */
export interface AeGridNote {
  rowId: AeGridRowId;
  columnId: string;
  /** Plain text, at most 2,000 characters. */
  text: string;
  /** Shown above the text. At most 100 characters. */
  author?: string;
  /** When the note was written: an ISO 8601 string or epoch milliseconds. Shown as a date and time. */
  time?: string | number;
}

/** The user added, changed or deleted a note. Cancelable. */
export interface AeGridNoteChangeEventDetail {
  rowId: AeGridRowId;
  columnId: string;
  /** Index of the row in the current view. */
  rowIndex: number;
  /** The new text, or `null` when the note is deleted. */
  text: string | null;
  /** The text before, or `null` when there was no note. */
  previous: string | null;
}

// ---------------------------------------------------------------- end context menu, find and notes slice

// ---------------------------------------------------------------- richer editors slice

/**
 * Editor kinds beyond the base ones. `richSelect`: a combobox with a filtered, virtualized list.
 * `datetime` / `time`: date with time of day, and time of day alone. `checkbox`: a `boolean`
 * editor whose cell also toggles with Space without opening an editor.
 */
export type AeGridRichEditorKind = 'richSelect' | 'datetime' | 'time' | 'checkbox';

/** Further keys of a choice (`richSelect`). */
export interface AeGridEditorOption {
  /** A second line of text shown next to the label. */
  description?: string;
  /** Heading the choice is listed under; choices of one group should follow each other. */
  group?: string;
  /** A tone mark, in the colors of conditional formatting. */
  tone?: AeGridConditionalTone;
}

/** Further keys of `column.editor`. */
export interface AeGridEditor {
  /** `number`: ArrowUp/ArrowDown and two buttons step the value by `step` (default 1; 0.01 in a percent column). */
  spinner?: boolean;
  /** `number`: fraction digits the stored number is rounded to (0–15). */
  precision?: number;
  /** `richSelect`: accept text that is not one of the choices. */
  allowCustom?: boolean;
  /** `richSelect`: several choices; the cell holds an array of their values (at most 200). */
  multiple?: boolean;
  /**
   * `richSelect`: the choices come from the page: the editor fires
   * `ae-grid-editor-options-request` and shows what `grid.provideEditorOptions()` is given.
   */
  asyncOptions?: boolean;
  /**
   * `select` and `richSelect`: the choices depend on another field of the row. `map` has one
   * list per value of `field` (at most 1,000 values and 100,000 choices in all); rows whose value
   * has no list use `options`.
   */
  optionsFrom?: {
    field: string;
    map: Record<string, Array<AeGridEditorOption | string | number | boolean | null>>;
  };
}

/** Detail of `ae-grid-editor-options-request`. */
export interface AeGridEditorOptionsRequestEventDetail {
  /** Pass it to `grid.provideEditorOptions(requestId, options)`. */
  requestId: string;
  columnId: string;
  rowId: AeGridRowId;
  /** What the user typed (at most 200 characters); `''` when the list was just opened. */
  query: string;
}

// ---------------------------------------------------------------- cell renderers slice

/**
 * How a column shows its values, as data. The value itself is untouched: sorting, filtering,
 * copies and exports work on it as for a text cell.
 */
export type AeGridCell =
  | { kind: 'text' }
  | {
      /**
       * A link whose text is the cell's text. The address is the value of `hrefField` (default:
       * the cell's own value) or `hrefTemplate` with `{field}` placeholders (each value is
       * percent-encoded). Only http, https and mailto addresses become links.
       */
      kind: 'link';
      hrefField?: string;
      hrefTemplate?: string;
      target?: '_blank' | '_self';
    }
  | {
      /** The text in a pill. `toneMap` picks a tone by value (at most 200 entries); `tone` is the default. */
      kind: 'badge';
      toneMap?: Record<string, AeGridConditionalTone>;
      tone?: AeGridConditionalTone;
    }
  | {
      /** A bar from `min` (default 0) to `max` (default 100) with the text beside it. */
      kind: 'progress';
      min?: number;
      max?: number;
    }
  | {
      /** Stars out of `max` (1–10, default 5). */
      kind: 'rating';
      max?: number;
    }
  | {
      /** A check mark or a cross. */
      kind: 'boolean';
    }
  | {
      /**
       * An image of `size` × `size` CSS pixels (12–96, default 24). The address is the value of
       * `srcField` (default: the cell's own value): http, https, or a `data:image/…;base64` URL
       * of PNG, JPEG, GIF, WebP or AVIF up to 32,768 characters. `altField` names its text.
       */
      kind: 'image';
      srcField?: string;
      altField?: string;
      size?: number;
    }
  | {
      /**
       * A small chart of the cell's numbers: an array, or text with `,` `;` `|` or spaces
       * between them (the first 200 are drawn).
       */
      kind: 'sparkline';
      variant?: 'line' | 'bar' | 'area';
    }
  | {
      /**
       * A button; pressing it fires `ae-grid-cell-action` with `action` (default: the column id).
       * `label` defaults to the cell's text.
       */
      kind: 'button';
      label?: string;
      action?: string;
    }
  | {
      /**
       * A renderer registered in code with `AeGrid.registerCellRenderer(name, fn)`. Runs only
       * when `grid.allowCustomCells` is `true`.
       */
      kind: 'custom';
      name: string;
    };

export interface AeGridColumn {
  /** How the column shows its values. Default: text. */
  cell?: AeGridCell;
}

/** Detail of `ae-grid-cell-action`. */
export interface AeGridCellActionEventDetail {
  rowId: AeGridRowId;
  columnId: string;
  /** The `action` of the column's button (the column id when it has none). */
  action: string;
}

/** What a renderer registered with `AeGrid.registerCellRenderer` is called with. */
export interface AeGridCustomCellContext {
  /** An element inside the cell, reused from row to row: set its content; do not keep it. */
  element: HTMLElement;
  value: unknown;
  /** The value as the grid would show it. */
  text: string;
  rowId: AeGridRowId;
  columnId: string;
}

// ---------------------------------------------------------------- batch editing slice

/** One staged cell of `grid.pendingEdits` and of `ae-grid-edits-commit`. */
export interface AeGridPendingEdit {
  rowId: AeGridRowId;
  columnId: string;
  /** The value `data` holds for the cell now. */
  oldValue: unknown;
  /** The staged value, validated and in the form it is stored. */
  value: unknown;
}

/** Detail of `ae-grid-pending-change`. */
export interface AeGridPendingChangeEventDetail {
  /** Number of staged cells afterwards. */
  count: number;
  /**
   * `stage`: the user changed, undid or redid something. `commit` / `discard`: `commitEdits()` or
   * `discardEdits()`. `data`: `data` was replaced and staged cells whose rows are gone were dropped.
   */
  reason: 'stage' | 'commit' | 'discard' | 'data';
}

/** Detail of `ae-grid-edits-commit`. Cancelable: a canceled commit leaves the edits staged. */
export interface AeGridEditsCommitEventDetail {
  /** Every staged cell, at most 100,000. */
  edits: AeGridPendingEdit[];
  count: number;
}

/** A staged cell `commitEdits()` could not write; it stays staged. */
export interface AeGridRejectedPending {
  rowId: AeGridRowId;
  columnId: string;
  value: unknown;
  reason: 'read-only' | 'invalid';
  message: string;
}

export interface AeGridCommitResult {
  /** `editMode="apply"`: cells written into `data`. `"request"`: staged cells handed to the event. */
  committed: number;
  /** Cells that became read-only or invalid after they were staged (`editMode="apply"`). */
  rejected: AeGridRejectedPending[];
  /** The commit did not happen: the event was canceled, or an open editor holds an invalid value. */
  canceled: boolean;
}

// ---------------------------------------------------------------- fill slice

/** One cell a fill changes. */
export interface AeGridFillChange {
  rowId: AeGridRowId;
  /** Position of the row in the view when the fill was made. */
  rowIndex: number;
  columnId: string;
  /** The value, validated and in the form it is stored. */
  value: unknown;
}

/** A cell a fill left alone. */
export interface AeGridFillSkipped {
  rowId: AeGridRowId;
  /** Position of the row in the view, or -1 when the cell was refused while writing. */
  rowIndex: number;
  columnId: string;
  /** `read-only`: the user may not edit the cell. `invalid`: the cell's editor refuses the value. */
  reason: 'read-only' | 'invalid';
}

/** Detail of `ae-grid-fill`. Cancelable; listeners may edit `changes` before the grid applies them. */
export interface AeGridFillEventDetail {
  /** The cells the values come from. */
  source: AeGridResolvedRange;
  /** The cells that are filled (cut to 100,000 cells; see `truncated`). */
  target: AeGridResolvedRange;
  /** `right` and `left` follow the column order (`right` is towards the last column). */
  direction: 'down' | 'up' | 'right' | 'left';
  /** What the source was read as; `mixed` when columns (or rows) differ. */
  mode: 'copy' | 'series' | 'pattern' | 'mixed';
  /** Every cell to change, at most 100,000. */
  changes: AeGridFillChange[];
  /** Cells that are read-only or whose editor refuses the value: the first 1,000. */
  skipped: AeGridFillSkipped[];
  /** Number of skipped cells, also beyond those listed. */
  skippedCount: number;
  /** The target was cut at the limit of 100,000 cells. */
  truncated: boolean;
  /** `drag`: the fill handle. `keyboard`: Ctrl/⌘+D or Ctrl/⌘+R. */
  trigger: 'drag' | 'keyboard';
  /** Cells whose value changed; present when the grid applied or staged the fill. */
  applied?: number;
}

// ---------------------------------------------------------------- advanced filter, side bar and calculated columns

/** One condition of an advanced filter: a column filter plus the id of the column it tests. */
export type AeGridAdvancedCondition = { column: string } & AeGridFilter;

/**
 * A group of an advanced filter. `and`: every entry holds. `or`: at least one holds. `not`: not
 * all of them hold (with one entry: that entry does not hold).
 */
export interface AeGridAdvancedGroup {
  op: 'and' | 'or' | 'not';
  conditions: Array<AeGridAdvancedCondition | AeGridAdvancedGroup>;
}

/**
 * A grid-level filter expression over columns, as data. Groups nest up to 5 levels and a filter
 * has at most 200 conditions and groups; beyond that no rows match.
 */
export interface AeGridAdvancedFilter {
  op: 'and' | 'or';
  conditions: Array<AeGridAdvancedCondition | AeGridAdvancedGroup>;
}

/**
 * Rows chosen by the page, by id: the data-described replacement for a callback filter. At most
 * 1,000,000 ids, as an array or a typed array (which is used as it is, without a copy).
 */
export interface AeGridRowFilter {
  /** Row ids (values of the `rowId` field, or row indices without `rowId`). */
  ids: ArrayLike<AeGridRowId>;
  /** `include` (default): only these rows are shown. `exclude`: these rows are left out. */
  mode?: 'include' | 'exclude';
}

/** `rowFilter` as events report it: never the ids themselves. */
export interface AeGridRowFilterInfo {
  mode: 'include' | 'exclude';
  /** Number of ids in the list. */
  count: number;
}

/** A tool panel of the side bar. */
export type AeGridSideBarPanel = 'columns' | 'filters';

/** The side bar: a collapsible region beside the rows with tool panels. */
export interface AeGridSideBar {
  /** The panels, in tab order. Default `['columns', 'filters']`. */
  panels?: AeGridSideBarPanel[];
  /** The panel that is open when the side bar appears. Default `null`: collapsed to its tabs. */
  open?: AeGridSideBarPanel | null;
  /** Inline edge the side bar is on. Default `'end'`. */
  position?: 'start' | 'end';
}

/** Something that keeps a calculated column from being computed. */
export interface AeGridFormulaIssue {
  columnId: string;
  /**
   * `syntax`: the formula cannot be read. `unknown-column` / `unknown-function`: a name it uses
   * does not exist. `arguments`: a function has the wrong number of arguments. `too-long` /
   * `too-complex`: over 1,000 characters or 500 parts. `cycle`: calculated columns refer to each
   * other in a circle. `too-deep`: more than 16 calculated columns build on one another.
   * `too-many`: the grid has more than 64 calculated columns; the ones after the 64th are not
   * computed.
   * `depends-on-error`: it refers to a calculated column that has an issue. `big-integer`: it
   * refers to a column holding integers beyond 2^53, which formulas do not compute with.
   */
  code:
    | 'syntax'
    | 'unknown-column'
    | 'unknown-function'
    | 'arguments'
    | 'too-long'
    | 'too-complex'
    | 'cycle'
    | 'too-deep'
    | 'too-many'
    | 'depends-on-error'
    | 'big-integer';
  message: string;
  /** The character of the formula the issue is at, counted from 1, when it has one. */
  position?: number;
}

export interface AeGridFormulaIssuesEventDetail {
  issues: AeGridFormulaIssue[];
}

/** The side bar changed a column's aggregate. */
export interface AeGridAggregateChangeEventDetail {
  columnId: string;
  /** The new aggregate, or `null` for none. */
  aggregate: AeGridAggregate | null;
  source: AeGridChangeSource;
}
