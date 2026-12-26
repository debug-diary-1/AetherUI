/**
 * Internal seams of `<ae-grid>`. Nothing here is exported from the package.
 * See INTERNALS.md for how the pieces fit and how to extend them.
 */
import type { ColumnState } from './columns.js';
import type { EditorSpec } from './edit-spec.js';
import type { RowMetrics } from './viewport.js';
import type {
  AeGridChangeSource,
  AeGridFilters,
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
  readonly pin: 'left' | 'right' | null;
  readonly align: string;
  readonly sortable: boolean;
  readonly filterable: boolean;
  readonly resizable: boolean;
  readonly hidden: boolean;
  readonly format: AeGridFormat | null;
  readonly collation: 'natural' | 'locale' | 'binary';
  /** Set for columns the grid adds itself (for example the selection checkbox column). */
  readonly special: 'select' | null;
  // --- cell editing
  /** The user may edit the column's cells. */
  readonly editable: boolean;
  /** The validated editor description; the default for the column's type when none was given. */
  readonly editor: EditorSpec;
  /** Field whose truthy value makes this column's cell read-only in that row. */
  readonly readOnlyField: string | null;
}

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
export interface RowSource {
  readonly rowCount: number;
  /** Raw value of a cell. */
  value(sourceIndex: number, col: Col): unknown;
  rowId(sourceIndex: number): AeGridRowId;
  /** Source index of a row id, or -1. */
  indexOfId(id: AeGridRowId): number;
  /** False while a row is not available yet (remote sources). */
  isLoaded(sourceIndex: number): boolean;
  /** The row as an object, for callers of the public API. */
  row(sourceIndex: number): Record<string, unknown> | null;
  /** Whole column as stored by the caller, when the source is columnar. */
  column?(field: string): ArrayLike<unknown> | undefined;
  /**
   * Cell editing: store a cell value in the caller's data, in place. False when the place cannot
   * be written (no such row, the row id field, a frozen row, an unsafe path). The only caller is
   * the editing layer, and only for writes the application asked for.
   */
  set?(sourceIndex: number, col: Col, value: unknown): boolean;
}

/** Row kinds in a view. Data rows are kind 0; later stages add their own kinds (group rows, detail rows). */
export const ROW_DATA = 0;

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
}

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
  text(sourceIndex: number, col: Col): string;
  isSelected(sourceIndex: number): boolean;
  readonly selectable: boolean;
  sortStateOf(colId: string): { direction: 'asc' | 'desc'; order: number; count: number } | null;
  /** State of the select-all checkbox, or null when there is none (single selection). */
  readonly headerCheck: 'true' | 'false' | 'mixed' | null;
  /** Cell editing: whether a data cell carries `aria-readonly="true"`; null when no layer set it. */
  readonly cellReadOnly: ((sourceIndex: number, col: Col) => boolean) | null;
}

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
  readonly source: RowSource;
  readonly metrics: RowMetrics;
  /** Subtract from a row's virtual top (`metrics.top`) to get its offset inside `body`. */
  readonly scrollOffset: number;
  /** The active cell, or null when the grid has no columns. */
  readonly active: CellRef | null;
  /** Formatted text of a cell, as rendered. */
  text(sourceIndex: number, col: Col): string;
  /** Raw value of a cell. */
  value(sourceIndex: number, col: Col): unknown;
  /** Rendered element of a cell (row -1 is the header), or null outside the rendered window. */
  cellElement(row: number, colId: string): HTMLElement | null;
  /** Move the active cell, scroll it into view, render, and optionally focus it. */
  setActive(row: number, colId: string, focus: boolean): void;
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
  /** Column order, widths, pins and hidden columns. */
  columnState(): ColumnState;
  /** Replace column order, widths, pins and hidden columns; a view-change event follows. */
  setColumnState(state: Partial<ColumnState>, source: AeGridChangeSource): void;
  // --- cell editing
  /** A column by id, visible or hidden. */
  column(id: string): Col | undefined;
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
  /** Return true when the pointer event was handled. */
  pointerdown?(event: PointerEvent, hit: CellRef | null): boolean;
  /** Called after every paint with the rendered range. */
  afterPaint?(window: RenderWindow): void;
  /** Called when a header cell is created, to add controls such as a menu button. */
  headerCell?(cell: HTMLElement, col: LaidCol): void;
  disconnect?(): void;
}
