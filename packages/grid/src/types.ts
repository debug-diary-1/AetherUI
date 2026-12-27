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
export type AeGridEditorKind = 'text' | 'textarea' | 'number' | 'date' | 'boolean' | 'select';

/** One choice of a `select` editor. */
export interface AeGridEditorOption {
  /** The value written to the cell. */
  value: string | number | boolean | null;
  /** Text shown for the choice. Defaults to the value as text. */
  label?: string;
  // `richSelect` choices:
  /** A second line of text shown next to the label. */
  description?: string;
  /** Heading the choice is listed under; choices of one group should follow each other. */
  group?: string;
  /** A tone mark, in the colors of conditional formatting. */
  tone?: AeGridConditionalTone;
}

/** How a cell is edited and what it accepts, as data. There are no validator callbacks. */
export interface AeGridEditor {
  /**
   * Default: the column's `type`. `textarea` edits text on several lines: Enter commits,
   * Shift+Enter or Alt+Enter starts a new line.
   */
  kind?: AeGridEditorKind | AeGridRichEditorKind;
  /** Choices of a `select` editor (at most 1,000). */
  options?: AeGridEditorOption[];
  /**
   * Smallest accepted value: a number, or for dates an ISO 8601 string or epoch milliseconds. A
   * number editor also takes a string of digits (`"9007199254740993"`) or a BigInt, which is
   * compared exactly with whole numbers beyond 2^53.
   */
  min?: number | string | bigint;
  /** Largest accepted value, as `min`. */
  max?: number | string | bigint;
  /** Numbers must be `min` (or 0) plus a whole multiple of `step`. */
  step?: number;
  /** Longest accepted text. Default 10,000; 256 when `pattern` is set. */
  maxLength?: number;
  /**
   * Multi-line editor: lines of text the `textarea` editor shows (1 to 20, default 3). The value
   * can have more; the editor scrolls.
   */
  rows?: number;
  /** An empty value is rejected. Default `false`. */
  required?: boolean;
  /**
   * Regular expression source the whole text must match (`text` editors), at most 256
   * characters, compiled with the `u` flag. Patterns that could take too long to match (a
   * repeated group whose passes can share characters, backreferences, lookbehinds, a
   * lookahead anywhere but at the start, too many optional or repeated parts that can trade
   * characters) are ignored with a warning. Text longer than 256 characters is refused without
   * trying the pattern.
   */
  pattern?: string;
  /** Message shown and announced when `pattern` does not match. */
  patternMessage?: string;
  // Richer editors:
  /** `number`: ArrowUp/ArrowDown and two buttons step the value by `step` (default 1; 0.01 in a percent column). */
  spinner?: boolean;
  /** `number`: fraction digits the stored number is rounded to (0–15). */
  precision?: number;
  /** `richSelect`: accept text that is not one of the choices. */
  allowCustom?: boolean;
  /** `richSelect`: several choices; the cell holds an array of their values (at most 200). */
  multiple?: boolean;
  // Components slice:
  /** `custom`: the name of an editor registered with `AeGrid.registerCellEditor`. */
  name?: string;
  /** `custom`: JSON handed to the editor as `context.params` (at most 10,000 characters). */
  params?: unknown;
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
  /**
   * Share of the width the fixed-width columns leave over in the viewport (a positive number, at
   * most 1000): flex columns divide it in proportion, within `minWidth` and `maxWidth`, and follow
   * the size of the grid. `width` is then only used before the grid is measured. A width set for
   * the column (by dragging, `setColumnWidth()`, or `view.columnWidths`) replaces `flex` until a
   * view without that width is applied.
   */
  flex?: number;
  /** Freeze the column at the inline start (`"left"`) or inline end (`"right"`) edge. */
  pin?: 'left' | 'right';
  /** Text alignment. Number columns default to `"end"`, others to `"start"`. */
  align?: 'left' | 'center' | 'right' | 'start' | 'end';
  /** Default `true`. A column with `false` is never sorted, by the user or by a view. */
  sortable?: boolean;
  /** Default `true`. A column with `false` ignores column filters and the quick filter. */
  filterable?: boolean;
  /**
   * Quick slice. What the column's filter panel offers while the column has no filter: a
   * `"condition"` (default), a list of `"values"`, or `"both"` at the same time (the filter is
   * then an `AeGridCombinedFilter` once both parts are used). The user can switch in the panel.
   */
  filterMode?: 'condition' | 'values' | 'both';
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
  /** How the column shows its values. Default: text. */
  cell?: AeGridCell;
  // --- cell spanning
  /**
   * Merge the cells of this column with the cells below them: `true` merges consecutive rows
   * that hold equal values; an object says more (`by`, `within`, `blanks`). A merged cell is the
   * cell of its first row. At most 8,192 rows per merged cell.
   */
  rowSpan?: boolean | AeGridRowSpan;
  /**
   * Let a cell of this column cover the next columns of its row: a number of columns for every
   * row, or `{ field, rules }` to decide per row from the data. A cell never leaves its pinned
   * region; the cells it covers are not shown.
   */
  colSpan?: number | AeGridColSpan;
  // Components slice:
  /**
   * The content of the column's header cell, drawn by a component registered with
   * `AeGrid.registerHeader`. It replaces the header text only (the sort mark, the menu button
   * and the resize handle stay) and runs only while `grid.allowCustomHeaders` is `true`.
   */
  headerCell?: AeGridComponentRef;
  /**
   * The column's filter panel, drawn by a component registered with `AeGrid.registerFilter`. It
   * runs only while `grid.allowCustomFilters` is `true`; otherwise the built-in panel is shown.
   */
  filterPanel?: AeGridComponentRef;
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

/**
 * Number filter. `between` is inclusive and uses `value` and `valueTo`.
 *
 * `top` and `bottom` keep the rows with the N largest or N smallest values of the column, N being
 * `value`: a whole number from 1 to 1,000,000,000. They are decided over the rows that pass
 * every other filter and the quick filter. Rows that tie with the last value that is kept are
 * kept too, so more than N rows can pass; rows without a value never pass. They cannot be one of
 * the conditions of a compound filter.
 */
export interface AeGridNumberFilter {
  kind: 'number';
  op:
    | 'equals'
    | 'notEquals'
    | 'lt'
    | 'lte'
    | 'gt'
    | 'gte'
    | 'between'
    | 'blank'
    | 'notBlank'
    | 'top'
    | 'bottom';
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

/** One condition on a column: a text, number or date filter in its usual shape. */
export type AeGridCondition = AeGridTextFilter | AeGridNumberFilter | AeGridDateFilter;

/**
 * Two conditions on one column, joined by AND or OR:
 * `{ kind: 'compound', join: 'and', conditions: [{ kind: 'number', op: 'gt', value: 5 }, { kind: 'number', op: 'lt', value: 10 }] }`.
 * Both conditions are of the same kind. At most two are used; a compound of one condition is the
 * same as that condition and is read back as it.
 */
export interface AeGridCompoundFilter {
  kind: 'compound';
  /** `'and'`: a row must pass both conditions. `'or'`: either one. */
  join: 'and' | 'or';
  conditions: AeGridCondition[];
}

/**
 * Quick slice. A condition and a value list on one column at the same time: a row passes when it
 * passes both.
 * `{ kind: 'combined', condition: { kind: 'text', op: 'startsWith', value: 'a' }, set: { kind: 'set', values: ['ada', 'bob'] } }`.
 * `condition` is a text, number or date filter (`top` and `bottom` included) or two of them as a
 * compound. A combined filter of one part is the same as that part and is read back as it, so
 * removing one part keeps the other. A compound whose `join` is `'and'` and whose conditions
 * hold a set filter is read as this filter.
 */
export interface AeGridCombinedFilter {
  kind: 'combined';
  condition: AeGridCondition | AeGridCompoundFilter;
  set: AeGridSetFilter;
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

/** A filter the grid evaluates itself: every kind but `custom` (and `invalid`). */
export type AeGridBuiltInFilter =
  | AeGridTextFilter
  | AeGridNumberFilter
  | AeGridDateFilter
  | AeGridSetFilter
  | AeGridCompoundFilter
  | AeGridCombinedFilter;

/**
 * Components slice: the filter of a column whose panel is drawn by a registered component
 * (`column.filterPanel`). It is data: `model` is the state of the component's controls (JSON, at
 * most 10,000 characters as text, 8 levels deep), and `filter` is the built-in filter that state
 * stands for. The grid filters by `filter` alone, in the pipeline, so a saved view gives the same
 * rows whether or not the component is registered or allowed.
 */
export interface AeGridCustomFilter {
  kind: 'custom';
  /** The name the component was registered under. */
  name: string;
  model: unknown;
  filter: AeGridBuiltInFilter;
}

export type AeGridFilter =
  | AeGridTextFilter
  | AeGridNumberFilter
  | AeGridDateFilter
  | AeGridSetFilter
  | AeGridCompoundFilter
  | AeGridCombinedFilter
  | AeGridCustomFilter
  | AeGridInvalidFilter;

/** Column filters keyed by column id. */
export type AeGridFilters = Record<string, AeGridFilter>;

/**
 * What counts as "no value" for aggregates, group keys and sorting. `"blank"` (default): `null`,
 * `undefined`, `''` and `NaN`. `"sql"`: as a SQL database sees a text column, only `null` and
 * `undefined` are empty and `''` is a value; the `sum` of no values is `null` instead of 0.
 */
export type AeGridEmptyValues = 'blank' | 'sql';

/** Identity of a row: the value of the `rowId` field, or the row's index in `data`. */
export type AeGridRowId = string | number;

// ---------------------------------------------------------------- grouping slice

/**
 * Aggregate functions. Empty cells (`null`, `undefined`, `''`, `NaN`) are skipped by all of them;
 * with `emptyValues: 'sql'` an empty string in a text column is a value.
 */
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
  /**
   * Quick slice. Keep only the first `limit` groups of this level, in the order `orderBy` and
   * `direction` give: `{ orderBy: 'aggregate', orderColumn: 'revenue', direction: 'desc', limit: 10 }`
   * is the ten groups with the largest revenue, and `direction: 'asc'` the ten with the smallest.
   * The rows of the other groups leave the view like filtered rows: counts, aggregates of outer
   * groups and totals describe the rows that stay. Groups with equal values are taken in the
   * order of their keys; groups without a value come last. An integer from 1 to 1,000,000.
   */
  limit?: number;
  /**
   * Quick slice. What `limit` counts: the groups under each parent group (`"parent"`, default) or
   * all groups of the level whatever their parent (`"level"`): one ranking over the whole level.
   */
  limitScope?: 'parent' | 'level';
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
  parentField?: string;
  /**
   * Aggregates slice: field holding the row's own path from the top of the tree, as an array of
   * segments (`['docs', 'api', 'grid.md']`) or as one string with `pathDelimiter` between the
   * segments (`'docs/api/grid.md'`). A row is the child of the row whose path is the longest
   * proper prefix of its own. Used when `parentField` is not set.
   */
  pathField?: string;
  /** Delimiter of a path given as a string: 1 to 8 characters, default `"/"`. */
  pathDelimiter?: string;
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
  /**
   * Aggregates slice: for a row with children, the aggregates of the columns that have one,
   * computed over the row and every row below it (after filtering), by column id.
   */
  aggregates?: Record<string, AeGridAggregateValue>;
  /** Id of the parent row, or `null` for a root. */
  parentId: AeGridRowId | null;
}

/** Rows of one kind of repaired parent link. */
export interface AeGridTreeIssueList {
  /** How many rows have the problem. */
  count: number;
  /** Ids of the first of them, in data order; at most 100. */
  rowIds: AeGridRowId[];
}

/**
 * Tree data: parent links the grid could not follow. Each such row is shown as a root. Read from
 * `grid.treeIssues` and from the detail of `ae-grid-tree-issues`.
 */
export interface AeGridTreeIssues {
  /** Rows whose parent field names an id that no row has. */
  missingParent: AeGridTreeIssueList;
  /** Rows that name themselves as their parent. */
  selfParent: AeGridTreeIssueList;
  /** Loops (a row is its own ancestor): one row per loop, the one whose link was cut. */
  cycle: AeGridTreeIssueList;
}

/** What `getRow()` returns for a data row. */
export interface AeGridDataRowInfo {
  kind?: undefined;
  rowId: AeGridRowId;
  data: Record<string, unknown> | null;
  /** Present while `tree` is set, and in pivot mode (the row groups are a tree). */
  tree?: AeGridTreeInfo;
  /** Pivot slice: present in pivot mode. `data` then holds the row's cells by generated column id. */
  pivot?: AeGridPivotRowInfo;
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

// ---------------------------------------------------------------- pivot slice

/** A column used as a pivot dimension. */
export interface AeGridPivotField {
  /** Column id. */
  column: string;
}

/** A value of a pivot: one aggregate of one column, computed for every cell. */
export interface AeGridPivotValue {
  /** Column id. */
  column: string;
  /** Default: the column's `aggregate`, else `"count"`. `sum` and `avg` need a number or boolean column. */
  aggregate?: AeGridAggregate;
}

/**
 * Pivot mode as data. The rows that pass the filters are grouped by `rows` (down the side,
 * expandable when there are several levels); every combination of the values of `columns` becomes
 * one generated column per entry of `values`.
 */
export interface AeGridPivot {
  /** Row groups, outermost first (at most 8). Without any, the pivot has one total row. */
  rows?: AeGridPivotField[];
  /** Pivot columns, outermost first (at most 8). Without any, there is one column per value. */
  columns?: AeGridPivotField[];
  /** What every cell shows (at most 20). */
  values?: AeGridPivotValue[];
  /** Add one column per value with the aggregate over all pivot-column keys. Default `false`. */
  rowTotals?: boolean;
  /** Add a last row with the aggregates over all rows, pinned to the bottom. Default `false`. */
  grandTotal?: boolean;
  /**
   * Most generated value columns (key combinations x values). Default 1000, at most 1900. When the
   * data has more, the first combinations in key order are shown, and the grid says so.
   */
  maxColumns?: number;
}

/** A column the grid generated for a pivot, as reported by `getPivotColumns()`. */
export interface AeGridPivotColumn {
  /**
   * `pivot:rows` for the row labels, `pivot:<JSON array of keys>:<value column>:<aggregate>` for
   * a value column, `pivot:total:<value column>:<aggregate>` for a row-total column.
   */
  id: string;
  kind: 'rows' | 'value' | 'total';
  /** Keys of a value column, one per pivot column; `null` for the other kinds. */
  keys: AeGridGroupKey[] | null;
  /** Id of the aggregated column; `null` for the row labels. */
  column: string | null;
  aggregate: AeGridAggregate | null;
  /** The column's full name: its keys as displayed and the value, joined by " / ". */
  header: string;
}

/** Where a row of a pivot is among the row groups, as reported by `getRow()` in pivot mode. */
export interface AeGridPivotRowInfo {
  /** Keys from the outermost row group down to this one; empty for the grand-total row. */
  path: AeGridGroupKey[];
  /** Zero-based depth. */
  level: number;
  /** Data rows (after filtering) the row summarizes. */
  count: number;
  /** Whether this is the grand-total row. */
  total: boolean;
}

export interface AeGridPivotEventDetail {
  /** The pivot on display, or `null` when pivot mode ended. */
  pivot: AeGridPivot | null;
  /** Rows displayed. */
  rowCount: number;
  /** Generated value and row-total columns. */
  columnCount: number;
  /** Value columns the data would need without `maxColumns`. */
  totalColumnCount: number;
  /** Whether key combinations were left out because of `maxColumns`. */
  truncated: boolean;
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end pivot slice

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
  /**
   * Pivot slice: the pivot. Present only in pivot mode, and then `sort`, `columnOrder`,
   * `columnWidths`, `pinned` and `hidden` name the generated columns.
   */
  pivot?: AeGridPivot;
  /**
   * Aggregates slice: aggregates chosen for columns on top of their definitions, by column id
   * (`null`: no aggregate). Present only when a column differs from its definition.
   */
  aggregates?: Record<string, AeGridAggregate | null>;
  /** Master/detail slice: ids of rows whose detail is open (at most 500). Present only when some are. */
  detailExpanded?: AeGridRowId[];
  /** Pinned rows slice: ids of the rows pinned above and below the scrolling rows. Present only when some are. */
  pinnedRows?: { top?: AeGridRowId[]; bottom?: AeGridRowId[] };
  /** Column groups slice: ids of collapsed column groups. Present only when there are any. */
  collapsedColumnGroups?: string[];
  /** Advanced filter slice: the grid-level filter expression. Present only when there is one. */
  advancedFilter?: AeGridAdvancedFilter;
  /** Side bar slice: the open tool panel. Present only while the side bar is shown and a panel is open. */
  sideBar?: { open: AeGridSideBarPanel | (string & {}) | null };
  /**
   * Quick slice: the page on display (when it is not the first) and a page size chosen in the
   * pager. Present only while `pagination` is on and one of the two differs from its start.
   */
  pagination?: { page?: number; pageSize?: number | 'auto' };
  /** Charts slice: the charts of the grid (at most 8). Present only when there is one. */
  charts?: AeGridChart[];
}

// ---------------------------------------------------------------- quick slice: pagination

/**
 * Rows shown one page at a time, with a pager under the rows: one setting for local rows and
 * for server-side rows. With local rows, sorting, filtering and grouping work on all rows and a
 * page is a part of their result. With `remote` the server sends one page at a time.
 */
export interface AeGridPagination {
  /**
   * Rows of a page: a whole number from 1 to 1,000,000 (default 100), or `"auto"` for as many
   * rows as fit the grid's height, so that a page never scrolls. With server-side rows: at most
   * 1,000, and `"auto"` is refused (pages of 100 rows).
   */
  pageSize?: number | 'auto';
  /** The page to show, counted from 1. Default 1. A page past the last one shows the last one. */
  page?: number;
  /**
   * Page sizes offered in the pager (at most 20; default `[25, 50, 100, 250]`); `false` for no
   * size list. The size in effect is always listed.
   */
  pageSizes?: number[] | false;
  /** Show the pager under the rows. Default `true`. With `false` the pages are turned from code. */
  pager?: boolean;
  /**
   * While rows are grouped or a tree: `true` (default) counts top-level rows, and a page holds
   * `pageSize` of them together with every row open under them, so a group is never cut by a
   * page. `false` counts every displayed row; an open group may go on to the next page. A
   * server's groups are always paged by top-level row.
   */
  keepGroups?: boolean;
}

/** What `getPage()` and `ae-grid-page-change` report, for local rows and server-side rows alike. */
export interface AeGridPageInfo {
  /** The page on display, counted from 1. */
  page: number;
  /**
   * Number of pages; at least 1. `null` with server-side rows while the server has not said how
   * many rows there are.
   */
  pageCount: number | null;
  /** Rows of a page (the resolved number when `pageSize` is `"auto"`). */
  pageSize: number;
  /**
   * Rows that are divided into pages: displayed rows, or top-level rows with `keepGroups` and
   * with a server's groups. `null` with server-side rows while their number is unknown.
   */
  rowCount: number | null;
  /** Numbers of the first and last of them on this page, counted from 1; 0 when there are none. */
  from: number;
  to: number;
  /**
   * View indices of the first and last row of the page; -1 when the page is empty. With
   * server-side rows the view holds the rows of the page only, so `firstRow` is 0.
   */
  firstRow: number;
  lastRow: number;
}

export interface AeGridPageChangeEventDetail extends AeGridPageInfo {
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end quick slice: pagination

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
 * `{ op: 'equals', value: true }` on a boolean column). It is decided like the filter. Two
 * conditions are joined the way a filter joins them: `{ kind: 'compound', join, conditions }`.
 */
export type AeGridConditionalWhen =
  | (Omit<AeGridTextFilter, 'kind'> & { kind?: 'text' })
  | (Omit<AeGridNumberFilter, 'kind' | 'value'> & {
      kind?: 'number';
      value?: number | string | bigint | boolean;
    })
  | (Omit<AeGridDateFilter, 'kind'> & { kind?: 'date' })
  | AeGridSetFilter
  | AeGridCompoundFilter;

/** One conditional formatting rule of a column. A rule needs a `tone`, `bold`, or both. */
export interface AeGridConditionalRule {
  when: AeGridConditionalWhen;
  /**
   * Compare with another column of the same row: the id of a column (it may be hidden). The
   * numbers of `when` then count in units of that column's value, so
   * `{ when: { op: 'gte', value: 0.2 }, of: 'fare' }` on a tip column matches a tip of at least
   * 0.2 times the fare. `when` must be one number condition (`equals`, `notEquals`, `lt`, `lte`,
   * `gt`, `gte`, `between`). A row where either value is not a number matches
   * nothing. At most 200 characters.
   */
  of?: string;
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

// ---------------------------------------------------------------- quick slice: rows between grids

/**
 * A drag of rows by a row drag handle began (pointer or keyboard). Cancelable: the rows then
 * cannot leave the grid (they can still be moved inside it).
 */
export interface AeGridRowDragStartEventDetail {
  /** Ids of the rows that travel: the pressed row, or all selected rows when it is one of them. */
  rowIds: AeGridRowId[];
  /** The rows' data objects, in the order shown. */
  rows: Record<string, unknown>[];
  rowCount: number;
  /** More than 5,000 rows were selected; the rest was left out. */
  truncated: boolean;
  source: AeGridChangeSource;
}

/**
 * Rows were dropped on a grid with `rowDrop`. Cancelable: the grid then takes nothing and the
 * grid they came from keeps them. With `editMode="apply"` and `data` as an array of row objects
 * the grid puts copies of the rows into `data`; otherwise add them yourself.
 */
export interface AeGridRowDropEventDetail {
  rows: Record<string, unknown>[];
  /** The rows' ids where they come from (their positions when the drop did not say). */
  rowIds: AeGridRowId[];
  rowCount: number;
  /** View index the rows are dropped in front of; the number of rows for the end. */
  index: number;
  /** Id of the row they are dropped in front of; `null` at the end or in front of a group row. */
  beforeRowId: AeGridRowId | null;
  /** `"move"`, or `"copy"` while Ctrl/⌘ is held. */
  effect: 'move' | 'copy';
  /** The grid the rows come from; `null` when the drop did not start in a grid of this page. */
  from: HTMLElement | null;
  source: AeGridChangeSource;
}

/**
 * A drag of rows ended. After a drop that moved them (`dropped` and `effect: "move"`) a grid with
 * `editMode="apply"` and `data` as an array takes the rows out of `data`; cancel to keep them.
 */
export interface AeGridRowDragEndEventDetail {
  rowIds: AeGridRowId[];
  rowCount: number;
  /** Whether something took the rows. */
  dropped: boolean;
  /** What the taker did with them; `"none"` when nothing took them. */
  effect: 'move' | 'copy' | 'none';
  /** Another grid, an element of the page, or nothing. */
  target: 'grid' | 'element' | null;
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- end quick slice: rows between grids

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
    | 'pivot'
    | 'aggregate'
    // master/detail and pinned rows slices
    | 'detail'
    | 'pinned-rows'
    // column groups slice
    | 'column-groups'
    // Side bar slice
    | 'side-bar'
    // The page or the page size (`pagination`)
    | 'pagination'
    // Charts slice
    | 'charts';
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
  /**
   * Notes-in-exports slice: add a last column with the notes of each row's copied cells, one line
   * per note (`Column: text`, with the author in brackets when the note has one). Default `false`.
   */
  notes?: boolean;
  /**
   * Cell spanning slice: write spanning cells with `rowspan` and `colspan` in the `text/html`
   * table. The tab-separated text always holds every row's own values. Default `true`.
   */
  spans?: boolean;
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

/** What a cut did to the cells after copying them. */
export interface AeGridCutCounts {
  /** Cells the grid emptied (`editMode="apply"`). */
  cleared: number;
  /** Changes asked for with `ae-grid-cell-edit` that no listener canceled (both edit modes). */
  requested: number;
  /** Cells left alone because they may not be edited (read-only column, row or cell). */
  readOnly: number;
  /** Cells left alone because they cannot be empty (a required value, a checkbox). */
  required: number;
}

/** What `cut()` resolves to: the copy, and what was cleared. */
export interface AeGridCutResult extends AeGridCopyResult, AeGridCutCounts {}

/** Detail of `ae-grid-cut`. */
export interface AeGridCutEventDetail extends AeGridCopyEventDetail, AeGridCutCounts {}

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

/** What `exportCsv()`, `exportXlsx()` and `exportPdf()` write. Plain data apart from `signal`. */
export interface AeGridExportOptions {
  /**
   * `"view"` (default): every data row that passes the filters, in the grid's order, including the
   * rows of collapsed groups. `"range"`: the selected cell ranges. Quick slice, `"page"`: the data
   * rows of the page on display (all rows as displayed while `pagination` is off).
   */
  scope?: 'view' | 'range' | 'page';
  /**
   * Also write the group rows and the total row: the group's key and row count in the first column
   * without an aggregate, the aggregates in their columns. The file then holds the rows as
   * displayed, so the rows of collapsed groups are not in it. In XLSX the rows also carry outline
   * levels (group depth, or tree depth; at most 7). Default `false`.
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
  /**
   * Notes-in-exports slice: write the cell notes (`grid.notes`). In XLSX each note is a comment on
   * its cell, with the note's author; at most 100,000. In CSV (and PDF) the notes of each row's
   * written cells stand in one added last column, one line per note (`Column: text`, with the
   * author in brackets when the note has one). Default `false`.
   */
  notes?: boolean;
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
  /**
   * Cell spanning slice: write the grid's spanning cells as merged cells (at most 100,000). Every
   * cell keeps its own value in the file. Default `true`.
   */
  spans?: boolean;
}

/**
 * PDF export slice: what `exportPdf()` writes. Lengths are points (1/72 inch). Unlike the other
 * exports, `values` defaults to `"formatted"`: a PDF is read, so it holds what the grid shows.
 */
export interface AeGridPdfExportOptions extends AeGridExportOptions {
  /**
   * Paper: `"a4"` (default), `"a3"`, `"a5"`, `"letter"`, `"legal"`, `"tabloid"`, or a size in
   * points (each side between 144 and 14,400).
   */
  pageSize?:
    | 'a3'
    | 'a4'
    | 'a5'
    | 'letter'
    | 'legal'
    | 'tabloid'
    | { width: number; height: number };
  /** Default `"portrait"`. `"landscape"` turns the paper (a custom size is used as given). */
  orientation?: 'portrait' | 'landscape';
  /**
   * Space around the table on every side. Default 36 (half an inch); from 0 to a quarter of the
   * shorter side. Like every number option here, a value outside its range becomes the nearer
   * end of the range (not a number: the default), with one console warning that names the
   * value used.
   */
  margin?: number;
  /** Size of the text. Default 9; between 4 and 24. */
  fontSize?: number;
  /**
   * A heading above the table on the first page; also the document's title. At most 200
   * characters. Without it nothing is drawn and the document is titled, in its properties
   * only, after the grid's `aria-label`.
   */
  title?: string;
  /** Write "Page 1 of 9" under every page (the `pdfPage` message). Default `true`. */
  pageNumbers?: boolean;
  /** Repeat the header rows at the top of every page. Default `true`. */
  repeatHeaders?: boolean;
  /**
   * How the columns meet the page width. `"width"` (default): a table wider than the page is
   * made smaller, text included, down to half its size; if it is still too wide, the columns that
   * do not fit continue on following pages. `"split"`: the table keeps its size and the columns
   * that do not fit continue on following pages. Column widths are those of the grid (1 CSS
   * pixel = 0.75 points).
   */
  fit?: 'width' | 'split';
  /**
   * Pages the file holds at most. Default 2,000; a whole number from 1 to 50,000 (0 is taken
   * as 1, a larger number as 50,000, 2.7 as 2; each with a console warning). Rows that
   * would need more pages are left out: `truncated` is `true` in `ae-grid-export`, and it is
   * announced. The console is told as well when this option is absent; a number here, the
   * default included, says that the caller knows the limit and reads `truncated`.
   * `ae-grid-export-start` says beforehand how many pages the rows take.
   */
  maxPages?: number;
  /** Break long text into lines instead of cutting it with an ellipsis. Default `false`. */
  wrap?: boolean;
  /** With `wrap`: lines a cell has at most. Default 4; a whole number from 1 to 20. */
  maxLines?: number;
  /**
   * `"rtl"`: the first column stands on the right and `start` is the right side. Default
   * `"auto"`: the direction of the grid.
   */
  direction?: 'auto' | 'ltr' | 'rtl';
  /** With `groupRows`: start a new page before every outermost group. Default `false`. */
  groupPageBreaks?: boolean;
  /** Cell spanning slice: draw spanning cells as one box. Default `true`. */
  spans?: boolean;
  /** Deflate the pages when the browser has `CompressionStream`. Default `true`. */
  compress?: boolean;
  /**
   * A font for the text of the file: the bytes of a TrueType font (outlines in `glyf`; `.ttf`,
   * or the first font of a `.ttc`) that the page has loaded itself, at most 32 MiB. The glyphs
   * the file uses are embedded, with a map back to characters, so the text can be searched and
   * copied in any script the font has. Without it the two standard fonts are used, which hold
   * Windows-1252 only. Code of the page only: it is not data, and no document or view can set it.
   */
  font?: ArrayBuffer | Uint8Array;
  /** With `font`: the font of bold text (headers, group rows, the title). Default: `font`, drawn thicker. */
  boldFont?: ArrayBuffer | Uint8Array;
  /**
   * Write the structure of the file (a tagged PDF): a table of rows of header and data cells,
   * the title as a heading, page numbers and repeated headers as artifacts, so that assistive
   * technology and text extraction read the file as a table. The structure is an object per
   * cell (a file about four times as large, written in twice the time). Default: `true` for an
   * export of at most 200,000 cells (rows times columns), `false` beyond; `true` asks for it up
   * to 1,000,000 cells, above which a file is always written without tags.
   */
  tagged?: boolean;
}

export interface AeGridExportEventDetail {
  format: 'csv' | 'xlsx' | 'pdf';
  /** PDF only: pages in the file. */
  pageCount?: number;
  /**
   * PDF only: characters that the fonts of the file do not have and that were written as `?`
   * (see the README for the characters a PDF can show). Announced; logged to the console as
   * well when the fonts are the standard ones, not when a `font` was given.
   */
  replacedCharacters?: number;
  /**
   * PDF only, with `font`: characters of scripts that need a shaping engine or the bidirectional
   * algorithm (Arabic, Hebrew, the Indic scripts, Thai and others). They are in the file and can
   * be searched, but each is drawn as a glyph of its own: letters are not joined, stacked or
   * moved, and only a run from right to left is turned round as a whole. 0 without `font`
   * (such characters are then among `replacedCharacters`).
   */
  unshapedCharacters?: number;
  /** PDF only: whether the file is tagged. */
  tagged?: boolean;
  /** Data rows written (the header row is not counted). */
  rowCount: number;
  columnCount: number;
  /** Size of the file in bytes. */
  size: number;
  /** Whether rows were left out because a limit of the format or of the grid was reached. */
  truncated: boolean;
}

/**
 * Detail of the cancelable `ae-grid-export-start`: a file is about to be built and nothing has
 * been read for it yet. `preventDefault()` stops the export; its promise rejects with an
 * `AbortError`.
 */
export interface AeGridExportStartEventDetail {
  format: 'csv' | 'xlsx' | 'pdf';
  /** Rows the export is about to read (data rows, and group rows with `groupRows`). */
  rowCount: number;
  columnCount: number;
  /**
   * PDF only: how many pages those rows take, whatever `maxPages` is. With `pageCountExact` it
   * is the number of pages the file will have (or would have without `maxPages`); otherwise an
   * estimate that counts every row as one line on one table, which the file can exceed (`wrap`,
   * `groupPageBreaks`), stay under (rows cut by the limit of cells) or either (several ranges).
   */
  pageCount?: number;
  /**
   * PDF only: whether `pageCount` is the count and not an estimate. `false` with `wrap`, with
   * `groupPageBreaks`, for several cell ranges (each starts a page of its own), when the
   * limit of cells will cut the rows short, and for more than 200,000 rows of a view that holds
   * rows the export does not write (group rows without `groupRows`, rows that are not loaded).
   */
  pageCountExact?: boolean;
  /** Whether a limit (cells, rows of a sheet, `maxPages`) will cut the file short. */
  truncated: boolean;
}

export interface AeGridExportProgressEventDetail {
  operation: 'copy' | 'csv' | 'xlsx' | 'pdf';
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

// ---------------------------------------------------------------- status bar slice

/**
 * The numbers and the dates among the selected cells, as the status bar shows them. What a cell
 * is follows from the type of its column: a cell of a `date` column is a date however it is stored
 * (epoch milliseconds too) and is never added up, and a cell of a `boolean` column is neither.
 */
export interface AeGridRangeStats {
  /** Cells in the selected ranges; a cell in several ranges counts once per range here. */
  cellCount: number;
  /**
   * Cells that hold a finite number (each counted once), outside `date` and `boolean` columns.
   * `sum`, `avg`, `min` and `max` are over these cells only.
   */
  count: number;
  /** `null` when `count` is 0. */
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
  /** Whether the selection was larger than 2,000,000 cells and the rest was left out. */
  truncated: boolean;
  /**
   * Server-side rows only, and only when it applies: `true` when some rows of the selection are
   * not loaded, so the numbers are those of the loaded rows.
   */
  partial?: true;
  /**
   * Present when cells of `date` columns hold a date: how many (each counted once), and the
   * earliest and the latest as epoch milliseconds. Dates have no sum and no average.
   */
  dates?: { count: number; earliest: number; latest: number };
}

/** Detail of `ae-grid-status-change`: what the status bar shows. */
export interface AeGridStatusEventDetail {
  /**
   * Rows in `data` (`totalRowCount`), whatever is on display. With server-side rows: the data
   * rows of the server's result as far as the server has said (for groups and a pivot the count
   * of the total or of the top-level groups, never the number of groups).
   */
  rowCount: number;
  /**
   * Data rows that pass the filters (`filteredRowCount`), on display or not. With server-side
   * rows the same as `rowCount`: the server filters.
   */
  filteredRowCount: number;
  /**
   * Server-side rows only: how many data rows are loaded now (group rows are not counted).
   * Absent for a pivot from a server, whose rows are all groups.
   */
  loadedRowCount?: number;
  selectedCount: number;
  /** `null` while no cells are selected. */
  range: AeGridRangeStats | null;
}

// ---------------------------------------------------------------- server-side rows slice

/**
 * Server-side rows: the grid never holds all rows. It asks for blocks with `ae-grid-rows-request`
 * and the page answers with `provideRows()` or `failRows()`. Sorting, filtering and the quick
 * filter are then the server's work: every request carries the current ones.
 */
export interface AeGridRemote {
  /**
   * Number of rows in the server's result, 0 to 4,294,967,295. `null` or absent: unknown. The grid
   * then grows as blocks arrive (infinite scrolling) until a response gives `rowCount` or
   * delivers fewer rows than asked for.
   */
  rowCount?: number | null;
  /** Rows per request, 10 to 1000. Default 100. */
  blockSize?: number;
  /** Blocks kept in memory, 4 to 1000; beyond it the least recently shown are dropped. Default 50. */
  maxBlocks?: number;
  /**
   * Milliseconds to wait before asking for rows after the viewport jumped to rows that do not
   * overlap the ones it showed (a scrollbar drag, a fling), 0 to 2000. Default 60.
   */
  debounce?: number;
  /**
   * Milliseconds a rows request may stay unanswered, 1000 to 600000. After that its rows are
   * shown as failed with a Retry button, as after `failRows()`, and a late answer is ignored.
   * Default 30000.
   */
  timeout?: number;
  // ---- server slice: what else the server does
  /**
   * The server groups: while `group` (or `grandTotal`) is set, the grid asks for the groups of
   * one level at a time (`groupKeys` in the request) and for the rows of a group when it is
   * opened. Group counts and aggregates are the server's. Default `false`: `group` is not applied.
   */
  group?: boolean;
  /**
   * The server pivots: while `pivot` is set, the grid asks for the row groups of one level at a
   * time and the server names the generated columns (`pivotColumns` in the response). Default
   * `false`: `pivot` is not applied.
   */
  pivot?: boolean;
  /**
   * The rows are a tree the server holds: the grid asks for the top rows, and for the children
   * of a row when it is opened (`parentId` in the request). `childCountField` names the field of
   * a row that says whether it has children: a number above 0 (that many), or `true` (some).
   * Default field `"childCount"`. `true` is `{}`. Default `false`.
   */
  tree?: boolean | { childCountField?: string };
}

/** One entry of `pivotSort` in a rows request: what a sort on a generated pivot column means. */
export interface AeGridRowsPivotSort {
  /** `rows`: by the row group's key. `value`: by one pivot cell. `total`: by a row total. */
  by: 'rows' | 'value' | 'total';
  /** `value`: the keys of the pivot column, one per entry of `pivot.columns`. */
  keys?: AeGridGroupKey[];
  /** `value` and `total`: the value column and its aggregate. */
  column?: string;
  aggregate?: AeGridAggregate;
  direction: 'asc' | 'desc';
  nulls: 'first' | 'last';
}

/** Detail of `ae-grid-rows-request`: the grid needs the rows `startRow` (inclusive) to `endRow` (exclusive). */
export interface AeGridRowsRequestEventDetail {
  /** Pass it to `provideRows()` or `failRows()`. An answer to an outdated request is ignored. */
  requestId: number;
  startRow: number;
  endRow: number;
  /** The order the rows must be in. */
  sort: AeGridSortItem[];
  /** The column filters the rows must pass, by column id. */
  filters: AeGridFilters;
  /** The quick filter the rows must pass (`''` for none). */
  quickFilter: string;
  /** The advanced filter the rows must pass too; absent when none is set. */
  advancedFilter?: AeGridAdvancedFilter;
  /**
   * `grid.rowFilter` is set: the rows must be in (`include`) or outside (`exclude`) the list of
   * ids the page assigned. The ids are not repeated here, only the mode and their number. Absent
   * when no row filter is set.
   */
  rowFilter?: AeGridRowFilterInfo;
  // ---- server slice. `startRow` and `endRow` then count inside the level that is asked for.
  /**
   * `remote.group`: the group levels, outermost first, as `grid.group` reads back (`orderBy`,
   * `orderColumn`, `direction`, `limit` and `limitScope` where they are set). Present while the
   * server groups.
   */
  group?: AeGridGroupItem[];
  /**
   * `remote.group` and `remote.pivot`: the keys of the groups this level is inside, outermost
   * first. `[]`: the top level. With `group`, a level `groupKeys.length < group.length` is made
   * of groups (answer with `groups`), the level below the innermost group of rows (`rows`).
   */
  groupKeys?: AeGridGroupKey[];
  /** `remote.group`: the aggregates the group rows show, one per column that has one. */
  aggregates?: Array<{ column: string; aggregate: AeGridAggregate }>;
  /**
   * `remote.group`: the grand-total row is shown; answer with `total`. Only in requests for the
   * top level (`groupKeys` is `[]`).
   */
  grandTotal?: true;
  /** `remote.tree`: id of the row whose children are asked for; `null` for the top rows. */
  parentId?: AeGridRowId | null;
  /** `remote.tree`: ids of that row's ancestors and its own, outermost first. */
  parentIds?: AeGridRowId[];
  /** `remote.pivot`: the pivot. Answer with `groups` and `pivotColumns`. */
  pivot?: AeGridPivot;
  /** `remote.pivot`: the entries of `sort` that name generated columns, read back. */
  pivotSort?: AeGridRowsPivotSort[];
  /**
   * While the grid's `pagination` is on: the page on display (counted from 1) and its size. A
   * request for rows of the top level then asks for exactly that page: `startRow` is
   * `(page - 1) * pageSize`. Requests for the levels inside a group or a row carry them too.
   */
  page?: number;
  pageSize?: number;
  /**
   * `detail.remote`: this request is for the detail of the row with this id, not for a block
   * of rows. Answer with the detail's rows (a nested grid) or one row (`keyValue`).
   */
  detailOf?: AeGridRowId;
}

/** One group in a rows response. */
export interface AeGridRowsGroup {
  /** The group's key: the value its rows share in the level's column. */
  key: AeGridGroupKey;
  /** Data rows in the group; shown after its label. Left out: not shown. */
  count?: number;
  /**
   * Direct children (nested groups, or rows for the innermost level). 0: the group cannot be
   * opened. Left out: the grid learns it when the group is opened.
   */
  childCount?: number;
  /** `remote.group`: aggregate value by column id. */
  aggregates?: Record<string, unknown>;
  /** `remote.pivot`: the row group's cells, by the `field` of a pivot column. */
  values?: Record<string, unknown>;
}

/** One generated column of a server's pivot. */
export interface AeGridRowsPivotColumn {
  /** The key of `values` in each group that holds this column's cell. */
  field: string;
  /** One key per entry of `pivot.columns`, outermost first. Not for a row total. */
  keys?: AeGridGroupKey[];
  /** A row total: the value over all pivot columns. */
  total?: boolean;
  /** The entry of `pivot.values` the column shows: its column id and aggregate. */
  column?: string;
  aggregate?: AeGridAggregate;
}

/** What `provideRows()` takes. */
export interface AeGridRowsResponse {
  /** The rows from `startRow` on, at most as many as were asked for. Not for a level of groups. */
  rows?: ReadonlyArray<Record<string, unknown>>;
  /**
   * Number of rows in the whole result under the request's filters. Give it whenever it may differ
   * from what the grid assumes (after a filter change, or once the end of an unknown result is known).
   * Server slice: for a level, the number of rows (or groups) of that level.
   */
  rowCount?: number;
  // ---- server slice
  /** A level of groups (`remote.group`) or of pivot row groups (`remote.pivot`), from `startRow` on. */
  groups?: readonly AeGridRowsGroup[];
  /**
   * `grandTotal` (of the grid with `remote.group`, of the pivot with `remote.pivot`): the
   * grand-total row, with the answer for the top level. `aggregates` by column id for groups,
   * `values` by pivot column `field` for a pivot.
   */
  total?: {
    count?: number;
    aggregates?: Record<string, unknown>;
    values?: Record<string, unknown>;
  };
  /** `remote.pivot`: the generated columns in display order (at most `pivot.maxColumns`). */
  pivotColumns?: readonly AeGridRowsPivotColumn[];
  /** `remote.pivot`: how many columns the pivot has in all, when `pivotColumns` was cut. */
  pivotColumnCount?: number;
}

/** Detail of `ae-grid-rows-cancel`: the grid no longer waits for these requests. */
export interface AeGridRowsCancelEventDetail {
  /** Ids of rows requests that need no answer; an answer is ignored. */
  requestIds: number[];
  /**
   * `view`: the sort, a filter or what the server computes changed. `refresh`: `refreshRows()`.
   * `evicted`: the rows scrolled away and their block was dropped. `timeout`: `remote.timeout`
   * passed. `removed`: the rows are gone (a count shrank, rows were removed, a detail closed).
   */
  reason: 'view' | 'refresh' | 'evicted' | 'timeout' | 'removed';
}

/** What `refreshRows()` takes to read one level again instead of everything. */
export interface AeGridRefreshOptions {
  /** `remote.group` and `remote.pivot`: the level inside these groups; `[]` is the top level. */
  groupKeys?: AeGridGroupKey[];
  /** `remote.tree`: the children of this row. */
  parentId?: AeGridRowId;
}

/** What `applyRowChanges()` takes: changes the server already made, to show without reading again. */
export interface AeGridRowChanges {
  /** Rows to put in (at most 10,000). They go into one level: the top one, or `groupKeys` / `parentId`. */
  add?: ReadonlyArray<Record<string, unknown>>;
  /** Position in that level of the first added row. Default: after its last row. */
  addIndex?: number;
  /** `remote.group`: the keys of the group the added rows belong to, one per group level. */
  groupKeys?: AeGridGroupKey[];
  /** `remote.tree`: id of the row the added rows are children of. */
  parentId?: AeGridRowId;
  /** Rows that replace the loaded rows with the same id (at most 10,000). */
  update?: ReadonlyArray<Record<string, unknown>>;
  /** Ids of rows to take out (at most 10,000). */
  remove?: readonly AeGridRowId[];
  /** `remote.group`: new counts and aggregates of loaded groups, by key path. */
  groups?: ReadonlyArray<{
    groupKeys: AeGridGroupKey[];
    count?: number;
    aggregates?: Record<string, unknown>;
  }>;
}

/** What `applyRowChanges()` returns. */
export interface AeGridRowChangesResult {
  added: number;
  /** Rows and groups that were replaced. */
  updated: number;
  removed: number;
  /** Entries that named no loaded row, group or level, or were not objects. */
  missed: number;
}

/** Detail of `ae-grid-filter-values-request`: a filter panel needs the distinct values of a column. */
export interface AeGridFilterValuesRequestEventDetail {
  /** Pass it to `provideFilterValues()`. */
  requestId: number;
  columnId: string;
  /** The field the column reads. */
  field: string;
  /** At most this many values are shown. */
  limit: number;
  filters: AeGridFilters;
  quickFilter: string;
  /** As in `ae-grid-rows-request`: present while set. */
  advancedFilter?: AeGridAdvancedFilter;
  rowFilter?: AeGridRowFilterInfo;
  /**
   * Present while the user searches a value list that was cut (`truncated`): answer with the
   * values whose text contains this, case-insensitively, among all values of the column.
   */
  search?: string;
}

/** What `provideFilterValues()` takes. */
export interface AeGridFilterValuesResponse {
  /** Distinct values of the column; `null` stands for empty cells. Dates as ISO strings or epoch milliseconds. */
  values: Array<string | number | boolean | null>;
  /** Number of rows per value, in the order of `values`. Optional; left out, no counts are shown. */
  counts?: number[];
  /** There are more values than were sent: the list then starts unchecked. */
  truncated?: boolean;
}

// ---------------------------------------------------------------- master/detail slice

/** A field shown by the `keyValue` detail template. */
export interface AeGridDetailField {
  field: string;
  /** Default: the header of the column with this id, else the field name. */
  label?: string;
}

/**
 * What a row shows when its detail is opened. Either a nested grid over an array field of the row
 * (`field` and `columns`), or a read-only list of fields (`template: 'keyValue'` and `fields`).
 */
export interface AeGridDetail {
  /** Nested grid: the field of the row that holds an array of row objects. */
  field?: string;
  /** Nested grid: its column definitions. */
  columns?: AeGridColumn[];
  /** Nested grid: the field that identifies its rows. */
  rowId?: string;
  /** `keyValue`: show `fields` of the row as a list of labels and values, as text. */
  template?: 'keyValue';
  /** `keyValue`: the fields to show (at most 100), as field names or `{ field, label }`. */
  fields?: Array<string | AeGridDetailField>;
  /** Fixed height of the detail in CSS pixels, 48 to 2000. Without it the height follows the content up to `maxHeight`. */
  height?: number;
  /** Largest height of a detail whose height follows its content, 48 to 2000. Default 320. */
  maxHeight?: number;
  /**
   * Server slice: the detail is loaded when it is opened. The grid asks with
   * `ae-grid-rows-request` (`detailOf` is the row's id) and the page answers with `provideRows()`
   * (`rows`: the nested grid's rows, or one row whose fields the `keyValue` template shows) or
   * `failRows()`. Needs `rowId`. Default `false`.
   */
  remote?: boolean;
  /** `remote`: details kept after they were loaded, 1 to 500; the least recently shown go. Default 50. */
  remoteCache?: number;
}

export interface AeGridDetailToggleEventDetail {
  rowId: AeGridRowId;
  /** Index of the row in the current view, -1 when it is not displayed. */
  rowIndex: number;
  expanded: boolean;
  source: AeGridChangeSource;
}

// ---------------------------------------------------------------- pinned rows slice

/** A pinned row: the id of a row of `data`, or a row object of its own. */
export type AeGridPinnedRow = AeGridRowId | Record<string, unknown>;

/** Rows shown in fixed bands above (`top`) and below (`bottom`) the scrolling rows; at most 50 each. */
export interface AeGridPinnedRows {
  top?: AeGridPinnedRow[];
  bottom?: AeGridPinnedRow[];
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
  | 'exportPdf'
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
  // Charts slice: the Chart submenu and its items (offered while `charting` is on).
  | 'chart'
  | 'chartColumn'
  | 'chartBar'
  | 'chartLine'
  | 'chartArea'
  | 'chartPie'
  | 'chartDonut'
  | 'chartScatter'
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
  /**
   * Components slice: the item's content, drawn by a component registered with
   * `AeGrid.registerMenuItem` instead of the label (which stays the item's accessible name). It
   * runs only while `grid.allowCustomMenuItems` is `true`; otherwise the label is shown.
   */
  content?: AeGridComponentRef;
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
  /**
   * `data`: a row of the data. `group` and `total`: a group row, the grand-total row. `pivot`: a
   * row of a pivot (its `rowId` is the pivot row's id; its cells are aggregates, so the items
   * that change data are left out). Rows that are loading or failed to load have no menu.
   */
  rowKind: 'data' | 'group' | 'total' | 'pivot';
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
  /**
   * Present (`true`) with server-side rows: only the rows that are loaded were searched, so
   * `matchCount` is theirs. The grid never asks the server for rows in order to search them.
   */
  partial?: boolean;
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
 * editor whose cell also toggles with Space without opening an editor. `custom` (components
 * slice): an editor the page registered under `name`; it runs only while
 * `grid.allowCustomEditors` is `true`, and otherwise the editor of the column's type is used.
 */
export type AeGridRichEditorKind = 'richSelect' | 'datetime' | 'time' | 'checkbox' | 'custom';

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
      /**
       * `'column'` (charts slice) draws bars from the line of zero, those below it in the
       * negative colour, with the axis line unless `axis` is false.
       */
      variant?: 'line' | 'bar' | 'area' | 'column';
      /**
       * Charts slice. Points drawn with a marker of their own (on bars: in the marker's colour):
       * any of `'first'`, `'last'`, `'min'`, `'max'` and `'negative'`, or `true` for all five.
       */
      points?: boolean | AeGridSparklinePoint[];
      /** Charts slice. Draw the line of zero (the base line when the numbers do not cross it). */
      axis?: boolean;
      /**
       * Charts slice. A tooltip for the point under the pointer, and for the point reached with
       * Alt+ArrowLeft / Alt+ArrowRight on the cell. Default true.
       */
      tooltip?: boolean;
      /**
       * Charts slice. Points with an x: the cell holds pairs `[x, y]` or objects, read by these
       * two keys (own properties; default `'x'` and `'y'`; at most 64 characters).
       */
      xKey?: string;
      yKey?: string;
      /**
       * Charts slice. What the x of a point is. `'category'` (default): a name; the points are
       * spread evenly in the order given. `'number'`: a number, and `'time'`: a date (a `Date`,
       * milliseconds, or text `Date.parse` reads); the points stand where their x is, in its
       * order, and a point whose x is neither is dropped.
       */
      xAxis?: 'category' | 'number' | 'time';
      /** Charts slice. The time zone the dates of `xAxis: 'time'` are named in; default: the browser's. */
      timeZone?: string;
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
  /**
   * `read-only` / `invalid`: the cell became read-only or its value invalid after it was staged.
   * `not-loaded`: server-side rows, and the row is not loaded, so the grid has nowhere to write.
   */
  reason: 'read-only' | 'invalid' | 'not-loaded';
  message: string;
}

export interface AeGridCommitResult {
  /** `editMode="apply"`: cells written into `data`. `"request"`: staged cells handed to the event. */
  committed: number;
  /**
   * Cells that were not written and are still pending (`editMode="apply"`): they became
   * read-only or invalid after they were staged, or their rows are not loaded.
   */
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
  /**
   * `drag`: the fill handle. `keyboard`: Ctrl/⌘+D or Ctrl/⌘+R. `double-click`: a double click
   * on the fill handle, which fills down to the end of the adjacent data (`fillDoubleClick`).
   */
  trigger: 'drag' | 'keyboard' | 'double-click';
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
  /**
   * The panels, in tab order. Default `['columns', 'filters']`. Components slice: an entry may
   * also be a panel the page registered (`AeGridSideBarCustomPanel`).
   */
  panels?: Array<AeGridSideBarPanel | AeGridSideBarCustomPanel>;
  /**
   * The panel that is open when the side bar appears: `'columns'`, `'filters'` or the `id` of a
   * custom panel. Default `null`: collapsed to its tabs.
   */
  open?: AeGridSideBarPanel | (string & {}) | null;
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
   * `too-expensive`: over the rows of the data the calculated columns would take more work, or
   * hold more text, than the grid computes; this column is the one that goes over (see
   * "Calculated columns" in the README).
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
    | 'big-integer'
    | 'too-expensive';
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

// ---------------------------------------------------------------- cell spanning

/** `column.rowSpan` as an object: when the cells of consecutive rows merge. */
export interface AeGridRowSpan {
  /**
   * Column id or field whose values decide: rows merge while it holds equal values. Default: the
   * column's own value.
   */
  by?: string;
  /**
   * Column ids or fields that must hold equal values too (at most 8): `within: ['country']` on a
   * city column keeps equal city names of different countries apart.
   */
  within?: string[];
  /** Default `false`: an empty cell is never merged. `true` merges empty cells like any value. */
  blanks?: boolean;
}

/** One rule of `column.colSpan`: the first rule whose `when` is satisfied gives the number of columns. */
export interface AeGridColSpanRule {
  /**
   * A condition as in conditional formatting: a column filter decided for one value, for example
   * `{ op: 'equals', value: 'section' }`. Without `kind` it is read as the column's type, or as
   * text when `field` names another field.
   */
  when: AeGridFilter | Record<string, unknown>;
  /** Column id or field whose value `when` tests. Default: the cell's own value. */
  field?: string;
  /** Columns the cell covers, itself included (1–2,000; cut at the end of its pinned region). */
  span: number;
}

/** `column.colSpan` as an object: how many columns a cell covers, decided per row. */
export interface AeGridColSpan {
  /** Field of the row holding the number of columns (anything below 2 or not a number: 1). */
  field?: string;
  /** Rules tried in order before `field` (at most 20). */
  rules?: AeGridColSpanRule[];
}

/** What `getCellSpan()` answers: the cell that covers a position. */
export interface AeGridCellSpan {
  /** View index of the cell's first row. */
  rowIndex: number;
  /** Id of the cell's first column. */
  columnId: string;
  /** Rows the cell covers (1: not merged). */
  rowSpan: number;
  /** Columns the cell covers (1: not wide). */
  columnSpan: number;
}

// ---------------------------------------------------------------- charts slice

/** A point of a sparkline that can be highlighted (`cell.points`). */
export type AeGridSparklinePoint = 'first' | 'last' | 'min' | 'max' | 'negative';

/** The kinds of chart. `donut` is a pie with a hole; `column` has vertical and `bar` horizontal bars. */
export type AeGridChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter';

/**
 * A chart of the grid's rows, as data. Every key is optional. Unknown keys and values that are
 * not understood are dropped or replaced by the default with one console warning.
 */
export interface AeGridChart {
  /** Names the chart within the grid: 1 to 64 characters. Given by the grid (`chart-1`, ...) when left out. */
  id?: string;
  /**
   * Default `'column'`; read back only when it is another type. A `pie` or `donut` draws one
   * series: the first of `series` that is not in `hiddenSeries`.
   */
  type?: AeGridChartType;
  /**
   * What is charted. `'range'` (default): rows of the view, by `category` and `series`.
   * `'pivot'`: the pivot on display, one category per row group and one series per generated
   * value column (`series` may name generated columns to keep).
   */
  source?: 'range' | 'pivot';
  /**
   * `source: 'range'`: the view rows that are charted, zero-based and inclusive. Leave out (or
   * `null`) for every row that passes the filters.
   */
  rows?: { start: number; end: number } | null;
  /**
   * The column whose values are the categories (for `scatter`: the x values, a number or date
   * column). Without it every row is a category of its own, named by its row number.
   */
  category?: string;
  /** Number columns: one series each, at most 50. */
  series?: string[];
  /**
   * How the rows of a category become one value per series. Default `'sum'`. `'none'`: every
   * row is a point of its own, in view order. A `scatter` chart always draws one point per row.
   */
  aggregate?: 'sum' | 'avg' | 'min' | 'max' | 'count' | 'none';
  /**
   * `column`, `bar` and `area`: `'stacked'` puts the series of a category on top of each other,
   * `'percent'` as shares of their total. Default `'none'` (side by side; areas overlap).
   */
  stack?: 'none' | 'stacked' | 'percent';
  /**
   * Order of the categories. `'data'` (default): as they first appear in the view, so the chart
   * follows the sort. `'category'`: by name. `'value'` / `'valueAsc'`: by the first series,
   * largest or smallest first.
   */
  order?: 'data' | 'category' | 'value' | 'valueAsc';
  /** Most categories drawn: 1 to 2,000, default 100. A chart that has more says so. */
  maxCategories?: number;
  /**
   * `'time'`: the categories of a date column stand on a time scale, where their dates are, in
   * the order of time; the axis is ticked by units of the calendar. For `line`, `area` and
   * `column`; other types and other columns keep their categories. A `scatter` chart over a
   * date column always has a time axis. Default `'category'`.
   */
  axis?: 'category' | 'time';
  /** Heading of the chart and its accessible name; at most 200 characters. */
  title?: string;
  /**
   * Where the chart is shown: under the rows (default), beside them, or floating over the grid
   * in a dialog that is not modal (it takes no focus when it is shown from data; F6 leads into
   * it from a cell and back, Escape inside docks it).
   */
  placement?: 'below' | 'side' | 'dialog';
  /** Show the legend. Default true (a chart with one series has none). */
  legend?: boolean;
  /** Write each value next to its mark. Default false; a pie names its slices either way. */
  labels?: boolean;
  /** Show the values as a table under the chart. Default false. */
  table?: boolean;
  /** Fill the series with patterns as well as colours. Forced colours always do. Default false. */
  patterns?: boolean;
  /** Series (column ids) that are switched off in the legend. */
  hiddenSeries?: string[];
  /**
   * `false` keeps the chart as it was drawn: it no longer follows the data, the filters or the
   * sort. Default true.
   */
  live?: boolean;
  /**
   * Cross-filtering. `true`: a click on a mark, or Enter or Space on the point the keyboard is
   * on, filters the grid to the category of the mark (a column filter on the category column,
   * so it is part of `filters` and of `view`); the same category again, or the chart's "Clear
   * filter" button, removes it. The chart keeps every category and marks the ones the grid is
   * filtered to; other charts follow the filter like any other. For charts that aggregate rows
   * of the data by a category column (not a pivot chart, a `rows` stretch, `aggregate: 'none'`
   * or a scatter chart; there the setting is ignored with one console warning that names the
   * reason). Default false.
   */
  filterByCategory?: boolean;
}

/** Options of `createChart()`: a chart, and how its rows and columns are found when left out. */
export type AeGridCreateChartOptions = AeGridChart;

/** What a chart shows, as `getChartData()` returns it and as its table lists it. */
export interface AeGridChartData {
  chartId: string;
  type: AeGridChartType;
  /** The category names in drawing order (formatted like the column's cells). */
  categories: string[];
  /** Header of the category column, `''` when the categories are row numbers. */
  categoryLabel: string;
  /**
   * A chart whose categories stand on a time axis (`axis: 'time'`): the moment of each category,
   * in milliseconds since 1970, ascending. Left out otherwise.
   */
  times?: number[];
  series: Array<{
    /** Column id. */
    id: string;
    /** The column's header (for an aggregate other than the sum: with its name). */
    label: string;
    /** One value per category; `null` where the category has none. */
    values: Array<number | null>;
    /** `scatter` only: the x value of each point. */
    x?: Array<number | null>;
    /** Not drawn: switched off (`hiddenSeries`), or a series a pie or donut has no room for. */
    hidden: boolean;
  }>;
  /** Data rows the values were computed from. */
  rowCount: number;
  /** Categories (or points) the rows have; more than `categories.length` when the chart is cut. */
  totalCategories: number;
  /** The chart shows fewer categories, points or series than the data has. */
  truncated: boolean;
  /** Server-side rows: only loaded rows were read. */
  partial: boolean;
}

/** `ae-grid-chart-change`: a chart was created, changed or removed, or `charts` was assigned. */
export interface AeGridChartChangeEventDetail {
  /** The chart concerned; `null` when the whole list was assigned. */
  chartId: string | null;
  reason: 'create' | 'update' | 'remove' | 'assign';
  /** The charts after the change. */
  charts: AeGridChart[];
  source: AeGridChangeSource;
}

/**
 * `ae-grid-chart-render`: a chart was drawn. Fired once per drawing, whether the values, the
 * chart's description (type, stacking, title, ...), its size or its colours made the drawing new.
 */
export interface AeGridChartRenderEventDetail {
  chartId: string;
  type: AeGridChartType;
  categories: number;
  /** Series that are drawn: those not switched off; 1 for a pie or donut. */
  series: number;
  /** Marks drawn (bars, points, slices). */
  marks: number;
  rowCount: number;
  totalCategories: number;
  truncated: boolean;
}

/** Options of `exportChart()`. */
export interface AeGridChartExportOptions {
  /** Default `'svg'`. */
  format?: 'svg' | 'png';
  /** Offer the file as a download with this name (the extension is added when missing). */
  downloadFileName?: string;
  /** `png`: pixels per CSS pixel, 1 to 4. Default 2. */
  scale?: number;
}

// ---------------------------------------------------------------- components slice

/**
 * A reference to a component the page registered, as data. Naming a component never runs code:
 * it runs only when the page registered the name with the matching `AeGrid.register…` static and
 * set the matching `grid.allowCustom…` property to `true`. Otherwise the built-in behaviour
 * applies and one console warning says so.
 */
export interface AeGridComponentRef {
  kind: 'custom';
  /** The registered name: 1 to 100 characters. */
  name: string;
  /** JSON handed to the component as `context.params`: at most 10,000 characters, 8 levels. */
  params?: unknown;
}

/** A tool panel of the side bar that a component registered with `AeGrid.registerToolPanel` draws. */
export interface AeGridSideBarCustomPanel extends AeGridComponentRef {
  /** What `sideBar.open` and `view.sideBar.open` call the panel. Default: `name`. */
  id?: string;
  /** Text of the tab. Default: `name`. At most 100 characters. */
  label?: string;
}

/** An item of the status bar that a component registered with `AeGrid.registerStatusItem` draws. */
export interface AeGridStatusItem extends AeGridComponentRef {
  /** Side of the bar: before the row counts (`'start'`) or after the numbers (`'end'`, default). */
  align?: 'start' | 'end';
}

/** `grid.overlays`: components for the loading and the empty state (`AeGrid.registerOverlay`). */
export interface AeGridOverlays {
  loading?: AeGridComponentRef | null;
  empty?: AeGridComponentRef | null;
}

/**
 * What the page registers for a kind of component. `create` fills `context.element` and may
 * return any value: it is handed back as `state`. `update` is called when the context changed;
 * `destroy` when the element is taken away. A step that throws is caught and reported once in
 * the console, and the built-in content takes the component's place.
 */
export interface AeGridComponent<Context extends AeGridComponentContext, State = unknown> {
  create(context: Context): State;
  update?(context: Context, state: State): void;
  destroy?(context: Context, state: State): void;
}

/** What every component is given. The same object for the lifetime of one component. */
export interface AeGridComponentContext {
  /** The element to fill. Reused for nothing else; removed after `destroy`. */
  element: HTMLElement;
  /** The `<ae-grid>` element. */
  grid: HTMLElement;
  /** The `params` of the reference that named the component (a copy), or `null`. */
  params: unknown;
}

export interface AeGridEditorContext extends AeGridComponentContext {
  /** The cell's value when the editor opened (the pending one while a batch stages edits). */
  value: unknown;
  /** The value as the cell shows it. */
  text: string;
  rowId: AeGridRowId;
  columnId: string;
  /** The column's header text: a name for the editor's control. */
  header: string;
  /** The character typed on the cell that opened the editor, `''` for Backspace, else `null`. */
  typed: string | null;
  /** Commit as Enter does (the grid then reads `value()`); focus returns to the cell. */
  commit(): void;
  /** Close without a change, as Escape does. */
  cancel(): void;
}

/** A cell editor: besides the lifecycle, `value` returns what the cell should hold. */
export interface AeGridEditorComponent<State = unknown> extends AeGridComponent<
  AeGridEditorContext,
  State
> {
  /**
   * The value to store: a string, number, boolean, BigInt, `Date` or `null`. It is checked by
   * the rules of the column's editor description like a pasted value.
   */
  value(context: AeGridEditorContext, state: State): unknown;
  /** Move focus into the editor. Default: its first focusable element. */
  focus?(context: AeGridEditorContext, state: State): void;
}

export interface AeGridFilterContext extends AeGridComponentContext {
  columnId: string;
  column: { id: string; header: string; type: AeGridColumnType };
  /** The `model` of the column's custom filter of this name, or `null`. */
  model: unknown;
  /** The built-in filter the column is filtered by now, or `null`. */
  filter: AeGridBuiltInFilter | null;
  /** Set the column's filter: the state of the controls, and the built-in filter it stands for. */
  apply(model: unknown, filter: AeGridBuiltInFilter): void;
  /** Remove the column's filter. */
  clear(): void;
  /** Close the panel; focus returns to where it was opened from. */
  close(): void;
}

export interface AeGridHeaderContext extends AeGridComponentContext {
  columnId: string;
  /** The column's header text. */
  header: string;
  /** How the column is sorted: `order` counts from 1 among `count` sort keys. */
  sort: { direction: 'asc' | 'desc'; order: number; count: number } | null;
  /** Whether the column has a filter. */
  filtered: boolean;
  /** Width of the column in CSS pixels. */
  width: number;
  /** Sort by the column (`null`: not at all); `additive` keeps the other sort keys. */
  setSort(direction: 'asc' | 'desc' | null, additive?: boolean): void;
  openMenu(): void;
  openFilter(): void;
}

export interface AeGridToolPanelContext extends AeGridComponentContext {
  /** The panel's id in `sideBar.open`. */
  id: string;
  /** Close the panel; focus goes to its tab. */
  close(): void;
}

export interface AeGridStatusItemContext extends AeGridComponentContext {
  /** What the status bar shows, as `ae-grid-status-change` reports it. */
  status: AeGridStatusEventDetail;
}

export interface AeGridMenuItemContext extends AeGridComponentContext {
  /** The item's `id`, `label` and `disabled` as the description has them. */
  id: string;
  label: string;
  disabled: boolean;
  /** The cell the menu was opened on. */
  target: AeGridContextMenuTarget;
  /** Choose the item as Enter does: the menu closes and `ae-grid-context-menu-action` fires. */
  choose(): void;
  /** Close the menu without choosing; focus returns to the cell. */
  close(): void;
}

export interface AeGridOverlayContext extends AeGridComponentContext {
  /** Which state the overlay is shown for. */
  state: 'loading' | 'empty';
  /** Rows of the data, and whether a filter is what leaves none to show. */
  totalRowCount: number;
  filtered: boolean;
}
