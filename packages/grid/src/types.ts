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
  value?: number;
  valueTo?: number;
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
export type AeGridFilter =
  | AeGridTextFilter
  | AeGridNumberFilter
  | AeGridDateFilter
  | AeGridSetFilter;

/** Column filters keyed by column id. */
export type AeGridFilters = Record<string, AeGridFilter>;

/** Identity of a row: the value of the `rowId` field, or the row's index in `data`. */
export type AeGridRowId = string | number;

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
}

/** Columnar data: one array or typed array per field, all rows at the same index. */
export interface AeGridColumnarData {
  columns: Record<string, ArrayLike<unknown>>;
  /** Defaults to the length of the shortest column. */
  rowCount?: number;
}

/** Row objects, or columnar data. The grid never copies or mutates either. */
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
  reason: 'sort' | 'filter' | 'column-resize' | 'column-state' | 'view';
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
