import { LitElement, adoptStyles, html, nothing } from 'lit';
import type { CSSResultGroup } from 'lit';
import type { AdvancedFilterLayer } from './internal/advanced-filter.js';
import { announce } from './internal/announce.js';
import type { FormulasLayer } from './internal/formulas.js';
import type { SideBarLayer } from './internal/side-bar.js';
// Quick slice
import type { RowTransferLayer } from './internal/row-transfer.js';
import { PageRowMetrics } from './internal/page-metrics.js';
import type { PaginationLayer } from './internal/pagination.js';
import { columnUi } from './internal/column-ui.js';
import {
  moveColumnTo,
  resetColumnState,
  setColumnPinned,
  setColumnsHidden,
} from './internal/column-ops.js';
import type { ColumnOpsHost } from './internal/column-ops.js';
import type { ColumnGroupsLayer } from './internal/column-groups.js';
import { AUTO_COLUMN_LIMIT, inferColumns } from './internal/auto-columns.js';
import { ColumnModel } from './internal/columns.js';
import type { ChartsLayer } from './internal/charts.js';
import type { ContextFindNotesLayer } from './internal/context-find-notes.js';
import type { ColumnState } from './internal/columns.js';
import type {
  CellDecor,
  CellWidget,
  ChartExcept,
  ChartRequest,
  CellRef,
  CellSelectedTest,
  Col,
  DistinctOptions,
  DistinctValues,
  FilterSpec,
  GridHost,
  GridLayer,
  LaidCol,
  PipelineQuery,
  RenderState,
  RowSource,
  RowView,
  SortSpec,
} from './internal/contracts.js';
import {
  MAX_PIVOT_ID_LENGTH,
  PIVOT_ID_PREFIX,
  REGION_CENTER,
  ROW_GROUP,
  ROW_REMOTE_ERROR,
  ROW_SERVER_GROUP,
  ROW_SERVER_TOTAL,
  ROW_TOTAL,
} from './internal/contracts.js';
import type { DetailLayer } from './internal/detail.js';
import type { SpanApi } from './internal/contracts.js';
import type { SpanRect } from './internal/span-model.js';
import type { PinnedRowsLayer } from './internal/pinned-rows.js';
import type { EditingLayer } from './internal/editing.js';
import { provideOptions } from './internal/editor-options.js';
import { registerRenderer } from './internal/cell-render.js';
import { gridComponents, registerComponent } from './internal/components.js';
import type { ComponentKind } from './internal/components.js';
import type { ComponentsLayer } from './internal/components-layer.js';
import { builtInFilter } from './internal/custom-filter.js';
import { CellFormatter } from './internal/format.js';
import type { GroupingLayer } from './internal/grouping.js';
import type { PivotLayer } from './internal/pivot.js';
import { createLayers } from './internal/layers.js';
import {
  absentAdvancedFilter,
  absentCharts,
  absentColumnGroups,
  absentComponents,
  absentContextFindNotes,
  absentDetail,
  absentFormulas,
  absentGrouping,
  absentPagination,
  absentPinnedRows,
  absentPivot,
  absentRanges,
  absentRemote,
  absentRowTransfer,
  absentSheet,
  absentSideBar,
} from './internal/absent.js';
import { MessageTable, defaultMessages } from './internal/messages.js';
import { Pipeline } from './internal/pipeline.js';
import type { RangesApi } from './internal/ranges.js';
import { IdSelection } from './internal/id-selection.js';
import type { RemoteLayer } from './internal/remote.js';
import type { SheetLayer } from './internal/sheet.js';
import { Renderer } from './internal/renderer.js';
import type { Hit } from './internal/renderer.js';
import { createRowSource, shareIdLookup } from './internal/row-source.js';
import { IndexView } from './internal/row-view.js';
import { SelectionModel } from './internal/selection.js';
import {
  normalizeFilters,
  normalizeQuickFilter,
  resolveSort,
  sameJson,
} from './internal/view-state.js';
import { FixedRowMetrics, ScrollScale } from './internal/viewport.js';
import type { RowMetrics } from './internal/viewport.js';
import { warn } from './internal/warn.js';
import { gridStyles, registerStyles } from './internal/style-registry.js';
import { coreStyles } from './styles/core.js';
import type {
  AeGridAdvancedFilter,
  AeGridChart,
  AeGridChartData,
  AeGridChartExportOptions,
  AeGridApplyEditsResult,
  AeGridCommitResult,
  AeGridCustomCellContext,
  AeGridComponent,
  AeGridEditorComponent,
  AeGridFilterContext,
  AeGridHeaderContext,
  AeGridMenuItemContext,
  AeGridOverlayContext,
  AeGridOverlays,
  AeGridStatusItem,
  AeGridStatusItemContext,
  AeGridToolPanelContext,
  AeGridEditorOption,
  AeGridPendingEdit,
  AeGridCellClickEventDetail,
  AeGridCellFocusEventDetail,
  AeGridCellPosition,
  AeGridChangeSource,
  AeGridColumn,
  AeGridColumnGroup,
  AeGridColumnGroupToggleEventDetail,
  AeGridColumnResizeEventDetail,
  AeGridContextMenu,
  AeGridCopyOptions,
  AeGridCopyResult,
  AeGridCutResult,
  AeGridCsvExportOptions,
  AeGridData,
  AeGridEdit,
  AeGridEmptyValues,
  AeGridFilterEventDetail,
  AeGridFormulaIssue,
  AeGridFilters,
  AeGridFind,
  AeGridNote,
  AeGridPasteEventDetail,
  AeGridAggregate,
  AeGridPasteOptions,
  AeGridAggregateChangeEventDetail,
  AeGridPivot,
  AeGridPivotColumn,
  AeGridRange,
  AeGridDetail,
  AeGridPinnedRows,
  AeGridRemote,
  AeGridRowsResponse,
  AeGridRefreshOptions,
  AeGridRowChanges,
  AeGridRowChangesResult,
  AeGridFilterValuesResponse,
  AeGridGroupItem,
  AeGridGroupKey,
  AeGridRenderEventDetail,
  AeGridResolvedRange,
  AeGridRowFilter,
  AeGridRowId,
  AeGridRowInfo,
  AeGridSideBar,
  // Quick slice
  AeGridPageInfo,
  AeGridPagination,
  AeGridSelectEventDetail,
  AeGridTree,
  AeGridTreeIssues,
  AeGridSortEventDetail,
  AeGridSortItem,
  AeGridView,
  AeGridViewChangeEventDetail,
  AeGridXlsxExportOptions,
  AeGridPdfExportOptions,
  AeGridCellSpan,
} from './types.js';

const DEFAULT_ROW_HEIGHT = 32;
const DEFAULT_HEADER_HEIGHT = 36;
const MIN_ROW_HEIGHT = 16;
const MAX_ROW_HEIGHT = 400;
const REANCHOR_DELAY = 160;
/** How long after a wheel or touch event scrolling counts as that gesture (ms). */
const GESTURE_WINDOW = 400;
const KEYBOARD_RESIZE_STEP = 16;
const HEADER_ROW = -1;
/** Calculated columns slice: how long one paint may compute cells ahead of their columns (ms). */
const CALC_PAINT_MS = 4;
/** How long after a paint that left cells blank the next one follows (ms): a frame. */
const CALC_REPAINT_MS = 16;
/** Keys that move the active cell when pressed without a modifier. */
const PLAIN_NAVIGATION = /^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/;

function hasModifier(event: KeyboardEvent): boolean {
  return event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
}

type SelectionMode = 'none' | 'single' | 'multiple';
type ViewChangeReason = AeGridViewChangeEventDetail['reason'];

/** Whether `columns` holds anything: unset or an empty array means the data may describe them. */
function hasOwnColumns(value: unknown): boolean {
  return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
}

/** Rows an `autoHeight` grid grows to show unless `autoHeightMaxRows` says otherwise. */
const DEFAULT_AUTO_HEIGHT_ROWS = 50;
/** The most rows `autoHeightMaxRows` takes: every row of an `autoHeight` grid is in the DOM. */
const MAX_AUTO_HEIGHT_ROWS = 500;
/** Rows' worth of height an `autoHeight` grid keeps for its "no rows" message. */
const EMPTY_AUTO_HEIGHT_ROWS = 3;

function clampSize(value: unknown, fallback: number, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    if (value !== undefined && value !== null) warn(`${what} must be a number; using ${fallback}`);
    return fallback;
  }
  const size = Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, Math.round(value)));
  if (size !== value) warn(`${what} ${value} was clamped to ${size}`);
  return size;
}

/**
 * A virtualized data grid. Only the visible rows and columns exist in the DOM, so data sets of
 * millions of rows and hundreds of columns scroll smoothly, while the full ARIA grid keyboard
 * model keeps working. Columns, formats, filters, sort and the whole view are plain JSON.
 *
 * Keyboard and focus: the grid is one tab stop (roving tabindex on the active cell). Arrow keys,
 * Home/End, Ctrl+Home/Ctrl+End and PageUp/PageDown move the active cell, including into the header
 * row; Enter or Space on a header sorts (Shift adds a sort key); Alt+ArrowLeft/ArrowRight on a
 * header resizes; Space toggles row selection; Ctrl+A selects all rows. The active row stays in
 * the DOM while scrolled out of view, so focus is never lost to the document. Shift with the
 * navigation keys extends a cell range from the active cell, which keeps focus; plain navigation
 * clears it; Ctrl/⌘+C copies the range and Ctrl/⌘+V pastes into it (as an `ae-grid-paste` event).
 *
 * Column menus: Alt+ArrowDown, Shift+F10 or the ContextMenu key on a header opens the column menu
 * (sort, pin, hide, auto-size, filter, choose columns); F2 on a header moves into its filter;
 * Ctrl+Shift+ArrowLeft/ArrowRight on a header moves the column. Escape closes a popup and returns
 * focus to the header cell.
 *
 * Editing (columns with `editable: true`): Enter, F2, a printable key, Backspace or a double
 * click opens one editor inside the active cell; Enter commits and moves down, Tab / Shift+Tab
 * commit and edit the next / previous editable cell, Escape cancels, leaving the editor commits.
 * Ctrl+Z and Ctrl+Y undo and redo writes the grid made.
 *
 * @element ae-grid
 *
 * @property {AeGridColumn[]} columns - Column definitions as JSON (also accepted as a JSON attribute)
 * @property {AeGridData} data - Row objects, or `{ columns, rowCount }` with one array per field
 * @property {boolean} autoColumns - Generate columns from the data while `columns` is empty (default true; attribute `auto-columns="false"` turns it off)
 * @property {string} rowId - Field that identifies a row; default is the row's index in `data`
 * @property {number} rowHeight - Row height in CSS pixels, 16–400 (default 32)
 * @property {number} headerHeight - Header height in CSS pixels, 16–400 (default 36)
 * @property {boolean} autoHeight - Make the grid as tall as its rows instead of a fixed height, for short lists: no empty space under the last row and no vertical scrolling, up to `autoHeightMaxRows` rows; beyond that the grid keeps that height and scrolls. Without rows it is three rows tall. A `max-height` on the element also caps it. Ignored while a page is fitted to the height (`pagination` with `pageSize: "auto"`)
 * @property {number} autoHeightMaxRows - With `autoHeight`: the most rows the grid grows to show, 1–500 (default 50)
 * @property {string} locale - BCP 47 tag for formatting and text sorting
 * @property {AeGridSortItem[]} sort - Sort keys in order of precedence
 * @property {AeGridFilters} filters - Column filters keyed by column id
 * @property {string} quickFilter - Words that every row must contain in some column
 * @property {AeGridView} view - The complete serializable view; assign to restore
 * @property {'none'|'single'|'multiple'} selectionMode - Row selection (default `none`)
 * @property {boolean} checkboxSelection - Show a checkbox column; rows are then selected only through it
 * @property {AeGridRowId[]} selectedRowIds - Ids of selected rows
 * @property {boolean} loading - Show the loading state and set `aria-busy`
 * @property {boolean} filterRow - Show a compact filter input under every column header
 * @property {'range'|'none'} cellSelection - Cell range selection with Shift+arrows, Shift+click and dragging (default `range`)
 * @property {AeGridRange[]} ranges - Selected cell ranges as JSON: view row indices and column ids
 * @property {AeGridCopyOptions} clipboardOptions - How Ctrl/⌘+C and `copy()` write cells (raw values, headers, HTML, formula guard)
 * @property {AeGridGroupItem[]} group - Group levels, outermost first; rows are shown under expandable group rows
 * @property {boolean} grandTotal - Show a last row with the aggregates of all rows
 * @property {AeGridTree} tree - Tree data: `{ parentField }` names the field with each row's parent id
 * @property {AeGridPivot} pivot - Pivot mode: `{ rows, columns, values }`; `null` (default) shows the data as rows
 * @property {Record<string, AeGridAggregate|null>} aggregates - Aggregates chosen for columns on top of their definitions (`null`: none)
 * @property {boolean} statusBar - Show a bar under the rows with the row counts and the count, sum, average, minimum and maximum of the selected cells
 * @property {'request'|'apply'} editMode - `request` (default): a committed edit only fires `ae-grid-cell-edit`; `apply`: the grid also writes it into `data`
 * @property {string} readOnlyField - Field holding a boolean per row; rows where it is `true` cannot be edited
 * @property {AeGridPinnedRows} pinnedRows - Rows that stay in view above and below the scrolling rows: `{ top, bottom }`, each a list of row ids or row objects (at most 50 each)
 * @property {AeGridDetail} detail - Master/detail: what a row shows when its detail is opened, a nested grid over an array field (`{ field, columns }`) or a list of fields (`{ template: 'keyValue', fields }`)
 * @property {AeGridRemote} remote - Server-side rows: `{ rowCount, blockSize, maxBlocks, debounce, timeout }`; the grid asks for blocks of rows with `ae-grid-rows-request` and `data` is not used
 * @property {AeGridColumnGroup[]} columnGroups - Column groups as JSON: spanning header cells above the columns, nested up to 5 levels
 * @property {boolean} rowNumbers - Show a pinned column with each row's position in the view
 * @property {boolean} rowDrag - Show a pinned column of drag handles; moving a row fires `ae-grid-row-move`
 * @property {Record<string, string>} messages - Overrides for the texts the grid shows and announces, by message key
 * @property {'blank'|'sql'} emptyValues - What counts as no value in aggregates, group keys and sorting: `blank` (default) also `''`; `sql` only `null`/`undefined`, and the sum of no values is `null`
 * @property {boolean|AeGridContextMenu} contextMenu - The cell context menu: `true` (default) for the built-in menu, `false` for none, or `{ items }` as JSON
 * @property {AeGridFind|null} find - What to find in the displayed text of the cells: `{ query, matchCase, wholeCell, columns, expandGroups }`, or `null`
 * @property {AeGridNote[]} notes - Notes on cells as JSON: `{ rowId, columnId, text, author, time }`
 * @property {boolean} fillHandle - Show a fill handle at the corner of the selected cells and enable Ctrl/⌘+D and Ctrl/⌘+R (default `false`)
 * @property {boolean} fillDoubleClick - With `fillHandle`: a double click on the handle fills down to the end of the adjacent data (default `true`)
 * @property {boolean} allowCustomCells - Let columns with `cell: { kind: 'custom', name }` run renderers registered with `AeGrid.registerCellRenderer` (default `false`; a property only, there is no attribute)
 * @property {boolean} allowCustomEditors - Let columns with `editor: { kind: 'custom', name }` open editors registered with `AeGrid.registerCellEditor` (default `false`; a property only)
 * @property {boolean} allowCustomFilters - Let columns with `filterPanel: { kind: 'custom', name }` show filter panels registered with `AeGrid.registerFilter` (default `false`; a property only)
 * @property {boolean} allowCustomHeaders - Let columns with `headerCell: { kind: 'custom', name }` show header content registered with `AeGrid.registerHeader` (default `false`; a property only)
 * @property {boolean} allowCustomToolPanels - Let the side bar show tool panels registered with `AeGrid.registerToolPanel` (default `false`; a property only)
 * @property {boolean} allowCustomStatusItems - Let the status bar show items registered with `AeGrid.registerStatusItem` (default `false`; a property only)
 * @property {boolean} allowCustomMenuItems - Let context menu items show content registered with `AeGrid.registerMenuItem` (default `false`; a property only)
 * @property {boolean} allowCustomOverlays - Let overlays registered with `AeGrid.registerOverlay` replace the loading and empty states (default `false`; a property only)
 * @property {AeGridStatusItem[]} statusItems - Custom items of the status bar as data: `{ kind: 'custom', name, params?, align? }` (at most 20)
 * @property {AeGridOverlays} overlays - Custom loading and empty overlays as data: `{ loading?, empty? }`, each `{ kind: 'custom', name, params? }`
 * @property {boolean} editBatch - Stage what the user edits, pastes, fills and deletes instead of writing it, until `commitEdits()` or `discardEdits()` (default `false`)
 * @property {AeGridAdvancedFilter} advancedFilter - A grid-level filter expression as JSON: nested AND/OR/NOT groups of column conditions
 * @property {boolean} advancedFilterBar - Show a bar above the header with the advanced filter in words, a typed expression and an Edit button
 * @property {AeGridRowFilter} rowFilter - Rows kept or left out by id: `{ ids, mode }`, the data form of a callback filter
 * @property {boolean | AeGridSideBar} sideBar - A collapsible side bar with the Columns and Filters tool panels: `true` or `{ panels, open, position }`
 * @property {boolean} rowDrop - Take rows that are dragged here from another grid (`rowDrag` there) or dropped with rows as JSON; fires `ae-grid-row-drop`. Default `false`
 * @property {boolean | AeGridPagination} pagination - Show the rows one page at a time with a pager under them: `true` or `{ pageSize, page, pageSizes, pager, keepGroups }`. Default `false`
 * @property {AeGridChart[]} charts - The charts of the grid as data: `[{ type, category, series, ... }]` (at most 8); part of `view`
 * @property {boolean} charting - Offer "Chart" in the cell context menu, for the selected cells or the pivot (default `false`)
 *
 * @fires {CustomEvent<AeGridSortEventDetail>} ae-grid-sort - The sort changed and was applied
 * @fires {CustomEvent<AeGridFilterEventDetail>} ae-grid-filter - Filters or the quick filter changed and were applied
 * @fires {CustomEvent<AeGridSelectEventDetail>} ae-grid-select - The row selection changed
 * @fires {CustomEvent<AeGridCellFocusEventDetail>} ae-grid-cell-focus - The active cell changed
 * @fires {CustomEvent<AeGridCellClickEventDetail>} ae-grid-cell-click - A body cell was clicked
 * @fires {CustomEvent<AeGridColumnResizeEventDetail>} ae-grid-column-resize - A column was resized
 * @fires {CustomEvent<AeGridViewChangeEventDetail>} ae-grid-view-change - Any part of `view` changed
 * @fires {CustomEvent<AeGridRenderEventDetail>} ae-grid-render - The rendered window or its content changed
 * @fires {CustomEvent<AeGridColumnMoveEventDetail>} ae-grid-column-move - A column moved in the column order
 * @fires {CustomEvent<AeGridColumnVisibilityEventDetail>} ae-grid-column-visibility - A column was shown or hidden
 * @fires {CustomEvent<AeGridColumnPinEventDetail>} ae-grid-column-pin - A column was pinned or unpinned
 * @fires {CustomEvent<AeGridRangeChangeEventDetail>} ae-grid-range-change - The cell ranges, or the number of cells in them, changed
 * @fires {CustomEvent<AeGridCopyEventDetail>} ae-grid-copy - Cells were copied, or the browser refused the clipboard
 * @fires {CustomEvent<AeGridPasteEventDetail>} ae-grid-paste - Text was pasted; `detail.changes` lists the cells to change. Cancelable. With `editMode="apply"` the grid then writes them as one undo step; otherwise it does not change data
 * @fires {CustomEvent<AeGridExportEventDetail>} ae-grid-export - An export finished
 * @fires {CustomEvent<AeGridExportStartEventDetail>} ae-grid-export-start - Cancelable: a CSV, XLSX or PDF file is about to be built (`rowCount`, `columnCount`, for a PDF `pageCount` with `pageCountExact`, and whether a limit will cut it); `preventDefault()` stops the export
 * @fires {CustomEvent<AeGridExportProgressEventDetail>} ae-grid-export-progress - Progress of a long export or copy
 * @fires {CustomEvent<AeGridGroupEventDetail>} ae-grid-group - The group levels changed and were applied
 * @fires {CustomEvent<AeGridCutEventDetail>} ae-grid-cut - Cells were cut: copied, and the editable ones emptied or asked to be
 * @fires {CustomEvent<AeGridExpandEventDetail>} ae-grid-expand - A group, or all groups, were expanded or collapsed
 * @fires {CustomEvent<AeGridPivotEventDetail>} ae-grid-pivot - A pivot was computed and is on display, or pivot mode ended
 * @fires {CustomEvent<AeGridStatusEventDetail>} ae-grid-status-change - With `statusBar`: the row counts or the numbers of the selected cells changed
 * @fires {CustomEvent<AeGridTreeIssues>} ae-grid-tree-issues - Tree data: parent links were repaired (missing parent, own parent, loop), or the repairs changed
 * @fires {CustomEvent<AeGridCellEditEventDetail>} ae-grid-cell-edit - A cell value is about to change (editor commit, Delete, undo, redo); cancelable
 * @fires {CustomEvent<AeGridDetailToggleEventDetail>} ae-grid-detail-toggle - The detail of a row was opened or closed
 * @fires {CustomEvent<AeGridRowsRequestEventDetail>} ae-grid-rows-request - Server-side rows: the grid needs rows `startRow` to `endRow` under the given sort and filters; answer with `provideRows()` or `failRows()`
 * @fires {CustomEvent<AeGridFilterValuesRequestEventDetail>} ae-grid-filter-values-request - Server-side rows: a filter panel needs the distinct values of a column; answer with `provideFilterValues()`
 * @fires {CustomEvent<AeGridRowsCancelEventDetail>} ae-grid-rows-cancel - Server-side rows: the grid no longer waits for these rows requests (`requestIds`), so the page can stop working on them
 * @fires {CustomEvent<AeGridColumnGroupToggleEventDetail>} ae-grid-column-group-toggle - A column group was collapsed or expanded
 * @fires {CustomEvent<AeGridChartChangeEventDetail>} ae-grid-chart-change - A chart was created, changed or removed, or `charts` was assigned
 * @fires {CustomEvent<AeGridChartRenderEventDetail>} ae-grid-chart-render - A chart was drawn: once per drawing, with new values or with the same values drawn another way
 * @fires {CustomEvent<AeGridRowMoveEventDetail>} ae-grid-row-move - A row is about to move (drag of its handle, Alt+ArrowUp/ArrowDown); cancelable. With `editMode="apply"` the grid then moves it in `data`
 * @fires {CustomEvent<AeGridContextMenuEventDetail>} ae-grid-context-menu - The cell context menu is about to open; cancelable (the grid then opens nothing and leaves the browser's menu alone)
 * @fires {CustomEvent<AeGridContextMenuActionEventDetail>} ae-grid-context-menu-action - An item of the context menu was chosen; cancelable (a built-in item then does nothing)
 * @fires {CustomEvent<AeGridFindEventDetail>} ae-grid-find - A find finished, or its current match changed
 * @fires {CustomEvent<AeGridNoteChangeEventDetail>} ae-grid-note-change - The user added, changed or deleted a note; cancelable. With `editMode="apply"` the grid then updates `notes`
 * @fires {CustomEvent<AeGridEditorOptionsRequestEventDetail>} ae-grid-editor-options-request - A `richSelect` editor with `asyncOptions` asks for its choices; answer with `provideEditorOptions(detail.requestId, options)`
 * @fires {CustomEvent<AeGridPendingChangeEventDetail>} ae-grid-pending-change - The staged edits of batch editing changed; `detail.count` is how many cells are staged
 * @fires {CustomEvent<AeGridEditsCommitEventDetail>} ae-grid-edits-commit - `commitEdits()` is about to commit the staged edits in `detail.edits`; cancelable. With `editMode="apply"` the grid then writes them as one undo step; otherwise persist them yourself
 * @fires {CustomEvent<AeGridCellActionEventDetail>} ae-grid-cell-action - The button of a `cell: { kind: 'button' }` column was pressed (click, or Enter or Space on its cell)
 * @fires {CustomEvent<AeGridFillEventDetail>} ae-grid-fill - Cells are about to be filled from the selected cells (fill handle, Ctrl/⌘+D, Ctrl/⌘+R); `detail.changes` lists them. Cancelable. With `editMode="apply"` the grid then writes them as one undo step
 * @fires {CustomEvent<AeGridAggregateChangeEventDetail>} ae-grid-aggregate-change - The user set or removed the aggregate of a column (the column menu's Aggregate submenu, the Values zone of the Columns tool panel)
 * @fires {CustomEvent<AeGridFormulaIssuesEventDetail>} ae-grid-formula-issues - The list of calculated columns that cannot be computed changed (see `formulaIssues`)
 * @fires {CustomEvent<AeGridRowDragStartEventDetail>} ae-grid-row-drag-start - Rows are about to be dragged by a row drag handle, or sent with the keyboard; `detail.rows` are the pressed row or the selected rows. Cancelable: the rows then stay in this grid
 * @fires {CustomEvent<AeGridRowDropEventDetail>} ae-grid-row-drop - Rows were dropped on this grid (`rowDrop`); cancelable. With `editMode="apply"` the grid then puts copies of them into `data`
 * @fires {CustomEvent<AeGridRowDragEndEventDetail>} ae-grid-row-drag-end - A drag of rows ended; `detail.dropped` and `detail.effect` say what became of them. Cancelable: with `editMode="apply"` the grid otherwise takes moved rows out of `data`
 * @fires {CustomEvent<AeGridPageChangeEventDetail>} ae-grid-page-change - While `pagination` is on: another page is on display, or the number of pages, the page size or the paged rows changed. `detail` is `getPage()` plus `source`
 *
 * @slot empty - Content shown when there are no rows (default: "No rows to show")
 * @slot loading - Content shown while `loading` is set (default: "Loading…")
 *
 * @csspart base - Root wrapper
 * @csspart viewport - The scroll container
 * @csspart header - Sticky header row group
 * @csspart header-row - The header row
 * @csspart header-cell - A column header
 * @csspart header-label - Text of a column header
 * @csspart sort-indicator - Sort arrow and, for multi-sort, the key's position
 * @csspart resize-handle - Drag handle at the inline end of a header
 * @csspart body - Body row group
 * @csspart row - A data row
 * @csspart cell - A data cell
 * @csspart checkbox - Row and select-all checkboxes
 * @csspart empty - Empty-state overlay
 * @csspart loading - Loading overlay
 * @csspart header-menu-button - Button in a header that opens the column menu
 * @csspart filter-indicator - Mark in the header of a filtered column
 * @csspart filter-cell - Area under a header label that holds the floating filter (`filterRow`)
 * @csspart filter-input - Input or select of a floating filter
 * @csspart filter-summary - Button shown in place of a floating filter input for filters it cannot edit
 * @csspart popup - Any popup: column menu, filter panel, column chooser
 * @csspart menu - The column menu popup
 * @csspart filter-popup - The filter panel popup
 * @csspart chooser-popup - The column chooser popup
 * @csspart menu-item - An item of the column menu
 * @csspart menu-separator - Separator between groups of menu items
 * @csspart filter-panel - Content of the filter popup
 * @csspart column-chooser - Content of the column chooser popup
 * @csspart popup-title - Title of the filter panel and the column chooser
 * @csspart popup-input - Inputs and selects inside popups
 * @csspart popup-button - Buttons inside popups
 * @csspart popup-note - Explanatory text inside popups
 * @csspart list - Scrolling list of checkable options (set filter values, columns)
 * @csspart list-option - One option of such a list
 * @csspart drag-ghost - Label that follows the pointer while a header is dragged
 * @csspart drop-indicator - Line that shows where a dragged column will be placed
 * @csspart range - Rectangle drawn over a selected cell range
 * @csspart group-row - A group row (also has `row`)
 * @csspart total-row - The grand-total row (also has `row`)
 * @csspart group-lead - Toggle, label and count of a group or total row
 * @csspart group-toggle - Expand/collapse chevron of a group row
 * @csspart group-label - Column header and key of a group, or "Total"
 * @csspart group-count - Number of rows of a group or of the total
 * @csspart group-value - An aggregate on a group or total row, under its column
 * @csspart status-bar - The status bar under the rows (with `statusBar`)
 * @csspart status-counts - Its row counts
 * @csspart status-range - Its numbers about the selected cells
 * @csspart status-item - One labelled value of the status bar; `data-item` names it
 * @csspart editor - The cell editor, inside the cell being edited
 * @csspart editor-input - The control of the editor (`input` or `select`)
 * @csspart editor-message - Validation message of the editor
 * @csspart pinned-top - The band of rows pinned above the scrolling rows
 * @csspart pinned-bottom - The band of rows pinned below the scrolling rows
 * @csspart pinned-row - A pinned row
 * @csspart pinned-cell - A cell of a pinned row
 * @csspart detail-toggle - Button in the detail column that opens and closes a row's detail
 * @csspart detail - The detail of a row, under its cells
 * @csspart detail-grid - The nested grid of a detail
 * @csspart detail-fields - The list of fields of a `keyValue` detail
 * @csspart detail-label - Label of a field in a `keyValue` detail
 * @csspart detail-value - Value of a field in a `keyValue` detail
 * @csspart row-error - Message on a row whose block the server failed to deliver
 * @csspart retry-button - Button on such a row that asks for the rows again
 * @csspart detail-loading - Server slice: shown in a detail while its content is on the way
 * @csspart detail-error - Server slice: message in a detail whose content could not be loaded
 * @csspart detail-retry - Server slice: button in such a detail that asks again
 * @csspart chart-dock - The region that holds the charts under (`data-placement="below"`) or beside (`"side"`) the rows
 * @csspart chart-dialog - A chart that floats over the grid: a dialog that is not modal (`aria-modal="false"`)
 * @csspart chart - One chart: header, plot, legend, notes and table
 * @csspart chart-header - Title and tools of a chart
 * @csspart chart-title - Title of a chart
 * @csspart chart-tools - The controls of a chart (type, stacking, settings, table, downloads, placement, remove)
 * @csspart chart-settings - The settings form of a chart
 * @csspart chart-plot - The focusable plot area of a chart
 * @csspart chart-svg - The drawing of a chart
 * @csspart chart-mark - A bar, point or slice of a chart; `data-series`, `data-category` and `data-value` name it. In a chart of more than 250 values: the one value the pointer or the keyboard is on
 * @csspart chart-series - The path that draws a whole series in a chart of more than 250 values
 * @csspart chart-legend - The legend of a chart
 * @csspart chart-legend-item - One entry of the legend (a toggle for a series)
 * @csspart chart-legend-toggle - The button under a legend with more entries than room: it shows all of the legend in the room of the plot
 * @csspart chart-tooltip - The tooltip of the point under the pointer or reached with the keyboard
 * @csspart chart-note - What a chart leaves out (cut lists, values that cannot be drawn)
 * @csspart chart-table-wrap - The scrollable region around the table of a chart's values
 * @csspart chart-table - The table of a chart's values
 * @csspart chart-table-pages - The bar under a table of more rows than are shown at once: the range and two buttons
 * @csspart chart-table-page - A button of that bar (previous rows, next rows)
 * @csspart chart-filter - The line under a chart that says which of its categories the grid is filtered to (`filterByCategory`)
 * @csspart chart-filter-clear - The button of that line: removes the filter of the chart's category column
 * @csspart chart-selection - The dashed outline around the categories of a chart that the grid is filtered to
 * @csspart sparkline-tooltip - The tooltip of a sparkline point
 * @csspart header-group-row - A header row above the column header row: column groups, or the keys of a pivot
 * @csspart header-group-cell - The header cell of a column group or of a pivot key, spanning its columns
 * @csspart header-group-label - Text of such a header cell
 * @csspart header-group-toggle - Collapse/expand chevron of a collapsible column group
 * @csspart row-drag-handle - Handle in the row drag column that moves its row
 * @csspart row-drop-indicator - Line that shows where a dragged row will be placed
 * @csspart tooltip - Tooltip with the full text of a truncated cell
 * @csspart busy - Bar shown under the header while a sort, filter or grouping takes longer than a moment
 * @csspart busy-label - Text of the busy indicator
 * @csspart range-handle - Handle at a corner of a cell range on touch screens
 * @csspart context-menu - The cell context menu popup (also has `popup` and `menu`)
 * @csspart submenu - A submenu popup (also has `popup` and `menu`)
 * @csspart menu-icon - Icon of a menu item; also has `menu-icon-<name>` for the item's icon name
 * @csspart find-bar - The find bar (also has `popup`)
 * @csspart find-input - Text field of the find bar
 * @csspart find-option - A toggle of the find bar (match case, whole cell)
 * @csspart find-count - The "n of m" text of the find bar
 * @csspart find-button - Previous, next and close buttons of the find bar
 * @csspart find-match - Text of a cell that matches the find
 * @csspart find-current - Matching text in the cell that is the current match (also has `find-match`)
 * @csspart note-marker - Corner mark of a cell that has a note
 * @csspart note - The popover that shows a note
 * @csspart note-meta - Author and time of a note
 * @csspart note-text - Text of a note
 * @csspart note-editor - The note editor popup (also has `popup`)
 * @csspart note-input - Text area of the note editor
 * @csspart merged-cell - A body cell that covers several rows or columns (`rowSpan`, `colSpan`), in addition to `cell`
 * @csspart editor-popup - Popup of an editor: the list of a `richSelect` (`editor-listbox-popup`) or the calendar (`editor-calendar`)
 * @csspart editor-listbox - The listbox of a `richSelect` editor
 * @csspart editor-option - A choice in that listbox; `editor-option-group` is a group heading
 * @csspart editor-list-status - "No matches" or "Loading…" in that popup
 * @csspart editor-chips - The chosen values of a `multiple` editor; each is an `editor-chip`
 * @csspart editor-calendar-button - Button of a date editor that opens the calendar
 * @csspart calendar-title - Month and year of the calendar; `calendar-nav` are its previous and next buttons
 * @csspart calendar-day - A day of the calendar
 * @csspart editor-spin - The two step buttons of a number editor with `spinner`; each is an `editor-spin-button`
 * @csspart cell-link - Link of a `link` cell
 * @csspart cell-badge - Pill of a `badge` cell
 * @csspart cell-progress - Progress bar of a `progress` cell (`cell-progress-track`, `cell-progress-bar` inside)
 * @csspart cell-rating - Stars of a `rating` cell
 * @csspart cell-boolean - Mark of a `boolean` cell
 * @csspart cell-image - Image of an `image` cell
 * @csspart cell-sparkline - Chart of a `sparkline` cell
 * @csspart cell-button - Button of a `button` cell
 * @csspart cell-custom - Element a registered renderer fills
 * @csspart editor-custom - Element a registered cell editor fills, inside the editor
 * @csspart filter-custom - Element a registered filter fills, inside the filter panel
 * @csspart header-custom - Element a registered header fills, in place of the header text
 * @csspart side-custom - Element a registered tool panel fills, inside the side panel
 * @csspart status-items - Row holding the custom items of one side of the status bar
 * @csspart status-custom - Element a registered status item fills (also `status-item`)
 * @csspart menu-custom - Element a registered menu item fills, inside the item
 * @csspart overlay-custom - Element a registered overlay fills
 * @csspart cell-pending - A body cell with a staged change (batch editing), in addition to `cell`
 * @csspart fill-handle - Handle at the end corner of the selected cells; dragging it fills cells (`fillHandle`)
 * @csspart fill-preview - Outline of the cells a drag of the fill handle would fill
 * @csspart chrome - The row that holds the advanced filter bar, the side bar and their dialogs
 * @csspart advanced-filter-bar - The bar above the header that shows the advanced filter
 * @csspart advanced-filter-input - The typed expression in the advanced filter bar (also has `popup-input`)
 * @csspart advanced-filter-summary - The advanced filter in words, or the error of a typed expression
 * @csspart advanced-filter-popup - The advanced filter builder dialog (also has `popup`)
 * @csspart advanced-filter-builder - Content of the advanced filter builder
 * @csspart side-bar - The side bar: its tabs and the open tool panel
 * @csspart side-tabs - The tab list of the side bar
 * @csspart side-tab - A tab of the side bar
 * @csspart side-panel - The open tool panel of the side bar
 * @csspart side-panel-content - Content of a tool panel
 * @csspart side-tools - The top area of the Columns tool panel: pivot mode, all columns, all groups
 * @csspart side-switch - The pivot-mode switch of the Columns tool panel
 * @csspart row-drag-ghost - The label that follows the pointer while rows are dragged out of the grid
 * @csspart row-send-menu - The menu that lists where rows can be sent (Alt+ArrowRight)
 * @csspart pager - The bar under the rows that turns the pages (`pagination`)
 * @csspart pager-size - The page-size list of the pager
 * @csspart pager-status - The "1–100 of 1,000" text of the pager
 * @csspart pager-button - The first, previous, next and last buttons of the pager
 * @csspart pager-page - The page number field of the pager
 * @csspart side-tree - The tree of columns in the Columns tool panel
 * @csspart side-zone - A zone of the Columns tool panel (row groups, values, pivot columns)
 * @csspart side-chip - A column listed in a zone
 * @csspart side-sections - The list of sections of the Filters tool panel
 * @csspart side-section - One column's section of the Filters tool panel
 * @csspart side-section-head - The button that opens or closes a section
 *
 * @cssproperty --ae-grid-height - Height of the grid when the host has none (default 24rem)
 * @cssproperty --ae-grid-bg - Background
 * @cssproperty --ae-grid-fg - Text color
 * @cssproperty --ae-grid-border-color - Outer and row border color
 * @cssproperty --ae-grid-border-width - Outer border width
 * @cssproperty --ae-grid-radius - Outer corner radius
 * @cssproperty --ae-grid-font-family - Font family
 * @cssproperty --ae-grid-font-size - Font size
 * @cssproperty --ae-grid-accent-color - Focus ring, sort indicator, selection tint and checkboxes
 * @cssproperty --ae-grid-header-bg - Header background
 * @cssproperty --ae-grid-header-fg - Header text color
 * @cssproperty --ae-grid-header-font-weight - Header font weight
 * @cssproperty --ae-grid-header-border-color - Border under the header
 * @cssproperty --ae-grid-row-bg - Row background
 * @cssproperty --ae-grid-row-alt-bg - Background of every second row
 * @cssproperty --ae-grid-row-hover-bg - Hovered row background
 * @cssproperty --ae-grid-row-selected-bg - Selected row background
 * @cssproperty --ae-grid-row-border-color - Border between rows
 * @cssproperty --ae-grid-cell-padding-x - Inline padding of cells
 * @cssproperty --ae-grid-cell-border-color - Border between columns (default transparent)
 * @cssproperty --ae-grid-pinned-border-color - Border at the edge of pinned columns
 * @cssproperty --ae-grid-focus-ring-color - Outline of the active cell
 * @cssproperty --ae-grid-sort-indicator-color - Sort indicator color
 * @cssproperty --ae-grid-resize-handle-color - Resize handle color
 * @cssproperty --ae-grid-checkbox-border-color - Checkbox border
 * @cssproperty --ae-grid-checkbox-fg - Checkbox mark color
 * @cssproperty --ae-grid-overlay-fg - Text color of the empty and loading states
 * @cssproperty --ae-grid-loading-bg - Backdrop of the loading state
 * @cssproperty --ae-grid-popup-bg - Background of menus and panels
 * @cssproperty --ae-grid-popup-fg - Text color of menus and panels
 * @cssproperty --ae-grid-popup-border-color - Border of menus and panels
 * @cssproperty --ae-grid-popup-radius - Corner radius of menus and panels
 * @cssproperty --ae-grid-popup-shadow - Shadow of menus and panels
 * @cssproperty --ae-grid-menu-item-active-bg - Background of the focused menu item or list option
 * @cssproperty --ae-grid-input-bg - Background of filter inputs
 * @cssproperty --ae-grid-input-border-color - Border of filter inputs
 * @cssproperty --ae-grid-filter-indicator-color - Color of the filter mark in a header
 * @cssproperty --ae-grid-header-menu-button-color - Color of the header menu button
 * @cssproperty --ae-grid-drop-indicator-color - Color of the column drop indicator
 * @cssproperty --ae-grid-range-bg - Fill of a selected cell range
 * @cssproperty --ae-grid-range-border-color - Border of a selected cell range
 * @cssproperty --ae-grid-range-border-width - Border width of a selected cell range (default 1px)
 * @cssproperty --ae-grid-group-row-bg - Background of group rows
 * @cssproperty --ae-grid-group-row-fg - Text color of group rows
 * @cssproperty --ae-grid-group-font-weight - Font weight of group and total rows
 * @cssproperty --ae-grid-group-indent - Indentation per group level
 * @cssproperty --ae-grid-group-count-fg - Color of the row count on group rows
 * @cssproperty --ae-grid-total-row-bg - Background of the grand-total row
 * @cssproperty --ae-grid-editor-bg - Editor background
 * @cssproperty --ae-grid-editor-fg - Editor text color
 * @cssproperty --ae-grid-editor-border-color - Editor outline
 * @cssproperty --ae-grid-editor-invalid-color - Editor outline and message color for an invalid value
 * @cssproperty --ae-grid-editor-message-bg - Background of the validation message
 * @cssproperty --ae-grid-editor-message-fg - Text color of the validation message
 * @cssproperty --ae-grid-pinned-row-bg - Background of pinned rows
 * @cssproperty --ae-grid-pinned-row-fg - Text color of pinned rows
 * @cssproperty --ae-grid-pinned-row-font-weight - Font weight of pinned rows (default 600)
 * @cssproperty --ae-grid-pinned-row-border-color - Line between pinned rows and the scrolling rows
 * @cssproperty --ae-grid-detail-bg - Background of a row's detail
 * @cssproperty --ae-grid-detail-padding - Padding around the content of a detail (default 0.5rem)
 * @cssproperty --ae-grid-detail-label-fg - Color of the labels in a `keyValue` detail
 * @cssproperty --ae-grid-skeleton-color - Color of the placeholder bars in rows that are not loaded yet
 * @cssproperty --ae-grid-row-error-fg - Text color of a row that could not be loaded
 * @cssproperty --ae-grid-header-group-bg - Background of column group header rows
 * @cssproperty --ae-grid-header-group-fg - Text color of column group header rows
 * @cssproperty --ae-grid-header-group-border-color - Border between column group header cells
 * @cssproperty --ae-grid-row-number-fg - Text color of the row number column
 * @cssproperty --ae-grid-row-drag-handle-color - Color of the row drag handles
 * @cssproperty --ae-grid-tone-positive-color - Tint of cells with the conditional tone `positive`
 * @cssproperty --ae-grid-tone-negative-color - Tint of cells with the conditional tone `negative`
 * @cssproperty --ae-grid-tone-warning-color - Tint of cells with the conditional tone `warning`
 * @cssproperty --ae-grid-tone-info-color - Tint of cells with the conditional tone `info`
 * @cssproperty --ae-grid-tone-muted-fg - Text color of cells with the conditional tone `muted`
 * @cssproperty --ae-grid-tone-strength - Share of the tone color mixed over the row background (default 14%)
 * @cssproperty --ae-grid-tooltip-bg - Background of the cell tooltip
 * @cssproperty --ae-grid-tooltip-fg - Text color of the cell tooltip
 * @cssproperty --ae-grid-range-handle-color - Knob color of the range handles shown after touch input
 * @cssproperty --ae-grid-busy-color - Color of the busy indicator
 * @cssproperty --ae-grid-find-match-bg - Background of matching text
 * @cssproperty --ae-grid-find-match-fg - Color of matching text
 * @cssproperty --ae-grid-find-current-bg - Background of matching text in the current match
 * @cssproperty --ae-grid-find-current-fg - Color of matching text in the current match
 * @cssproperty --ae-grid-note-marker-color - Color of the note marker
 * @cssproperty --ae-grid-note-marker-size - Size of the note marker (default 7px)
 * @cssproperty --ae-grid-note-bg - Background of the note popover
 * @cssproperty --ae-grid-note-fg - Text color of the note popover
 * @cssproperty --ae-grid-note-border-color - Border of the note popover
 * @cssproperty --ae-grid-merged-cell-bg - Background of a cell merged over rows (default: that of its row)
 * @cssproperty --ae-grid-chrome-bg - Background of the advanced filter bar and the side bar
 * @cssproperty --ae-grid-chrome-fg - Text color of the advanced filter bar and the side bar
 * @cssproperty --ae-grid-pager-height - Server slice: height of the pager (default 2.5rem)
 * @cssproperty --ae-grid-pager-bg - Background of the pager
 * @cssproperty --ae-grid-pager-fg - Text color of the pager
 * @cssproperty --ae-grid-pager-font-size - Font size of the pager
 * @cssproperty --ae-grid-expression-font-family - Font of the typed expression in the advanced filter bar
 * @cssproperty --ae-grid-side-bar-width - Width of the side bar while a tool panel is open
 * @cssproperty --ae-grid-formula-error-color - Text color of a calculated cell that shows an error marker
 * @cssproperty --ae-grid-chart-color-1 - Colour of the first series of a chart; `-2` to `-8` for the next seven (later series repeat them with a pattern)
 * @cssproperty --ae-grid-chart-bg - Background of a chart
 * @cssproperty --ae-grid-chart-fg - Text color of a chart
 * @cssproperty --ae-grid-chart-axis-color - Color of axis lines and tick labels
 * @cssproperty --ae-grid-chart-grid-color - Color of the grid lines of a chart
 * @cssproperty --ae-grid-chart-height - Height of the charts under the rows (default 18rem, at most 60% of the grid)
 * @cssproperty --ae-grid-chart-width - Width of the charts beside the rows (default 24rem, at most half of the grid)
 * @cssproperty --ae-grid-chart-font-size - Text size of a chart (default 0.8125rem)
 * @cssproperty --ae-grid-sparkline-negative - Colour of negative bars and of the marker of negative points of a sparkline
 * @cssproperty --ae-grid-sparkline-marker - Colour of highlighted points of a sparkline
 * @cssproperty --ae-grid-sparkline-axis - Colour of the axis line of a sparkline
 *
 * @example
 * ```html
 * <ae-grid id="grid" aria-label="Orders" style="height: 480px"></ae-grid>
 * <script type="module">
 *   import '@aetherui-kit/grid/define';
 *   const grid = document.querySelector('#grid');
 *   grid.columns = [
 *     { id: 'id', header: 'Order', type: 'number', width: 90, pin: 'left' },
 *     { id: 'customer', header: 'Customer' },
 *     { id: 'total', header: 'Total', type: 'number', format: { kind: 'currency', currency: 'USD' } },
 *   ];
 *   grid.data = [{ id: 1, customer: 'Ada', total: 120.5 }];
 *   grid.view = { sort: [{ column: 'total', direction: 'desc' }] };
 * </script>
 * ```
 */
export class AeGrid extends LitElement {
  /**
   * Empty: the grid's own rules are not known when the class is defined. A subclass may still
   * declare `static styles = [super.styles, more]`; its sheets follow the grid's.
   */
  static styles: CSSResultGroup = [];

  /**
   * The stylesheet is the pieces registered so far (the core's, and those of the features the
   * page imported), read when the grid is created: see internal/style-registry.ts. The styles
   * of a subclass come after it, so that they win over the grid's as they did.
   */
  protected createRenderRoot(): HTMLElement | DocumentFragment {
    // The rules every grid needs; a feature's entry point registers its own. Registered here
    // and not at the top of the module, which bundlers may treat as free of side effects.
    registerStyles(coreStyles);
    const ctor = this.constructor as typeof AeGrid;
    const root = this.shadowRoot ?? this.attachShadow(ctor.shadowRootOptions);
    adoptStyles(root, [gridStyles(), ...ctor.elementStyles]);
    // As LitElement does: content renders before whatever is in the root already.
    this.renderOptions.renderBefore ??= root.firstChild;
    return root;
  }

  /** Version of `@aetherui-kit/grid` this class comes from. */
  static readonly version: string = '0.1.0';

  /**
   * Localisation slice: every message key with its default (English) text, as a frozen object.
   * The keys are what `messages` accepts; start a translation from a copy of it. It holds the
   * texts of the features that are loaded: with `@aetherui-kit/grid` that is all of them.
   */
  static get defaultMessages(): Readonly<Record<string, string>> {
    return defaultMessages();
  }

  static properties = {
    columns: { type: Array, noAccessor: true },
    data: { attribute: false, noAccessor: true },
    rowId: { type: String, attribute: 'row-id', noAccessor: true },
    rowHeight: { type: Number, attribute: 'row-height', noAccessor: true },
    headerHeight: { type: Number, attribute: 'header-height', noAccessor: true },
    locale: { type: String, noAccessor: true },
    sort: { attribute: false, noAccessor: true },
    filters: { attribute: false, noAccessor: true },
    quickFilter: { type: String, attribute: 'quick-filter', noAccessor: true },
    view: { attribute: false, noAccessor: true },
    selectionMode: { type: String, attribute: 'selection-mode', noAccessor: true },
    checkboxSelection: { type: Boolean, attribute: 'checkbox-selection', noAccessor: true },
    selectedRowIds: { attribute: false, noAccessor: true },
    loading: { type: Boolean, reflect: true },
    // Column menus slice
    filterRow: { type: Boolean, attribute: 'filter-row' },
    // Status bar slice
    statusBar: { type: Boolean, attribute: 'status-bar' },
    autoHeight: { type: Boolean, attribute: 'auto-height', reflect: true },
    autoHeightMaxRows: { type: Number, attribute: 'auto-height-max-rows', noAccessor: true },
    // range selection, clipboard and export slice
    cellSelection: { type: String, attribute: 'cell-selection', noAccessor: true },
    ranges: { attribute: false, noAccessor: true },
    clipboardOptions: { attribute: false, noAccessor: true },
    // Grouping slice
    group: { attribute: false, noAccessor: true },
    grandTotal: { type: Boolean, attribute: 'grand-total', noAccessor: true },
    tree: { attribute: false, noAccessor: true },
    // Pivot slice
    pivot: { attribute: false, noAccessor: true },
    // Aggregates slice
    aggregates: { attribute: false, noAccessor: true },
    // --- cell editing
    editMode: { type: String, attribute: 'edit-mode', noAccessor: true },
    readOnlyField: { type: String, attribute: 'read-only-field', noAccessor: true },
    // server-side rows slice
    remote: { attribute: false, noAccessor: true },
    // master/detail slice
    detail: { attribute: false, noAccessor: true },
    // pinned rows slice
    pinnedRows: { attribute: false, noAccessor: true },
    // Column groups slice
    columnGroups: { attribute: false, noAccessor: true },
    // Row features slice
    rowNumbers: { type: Boolean, attribute: 'row-numbers', noAccessor: true },
    rowDrag: { type: Boolean, attribute: 'row-drag', noAccessor: true },
    // Fill, batch editing, richer editors and cell renderers slice
    fillHandle: { type: Boolean, attribute: 'fill-handle', noAccessor: true },
    // Quick slice: on unless the attribute says otherwise.
    fillDoubleClick: {
      attribute: 'fill-double-click',
      noAccessor: true,
      converter: (value: string | null) => value === null || !/^(false|off|0|no)$/i.test(value),
    },
    editBatch: { type: Boolean, attribute: 'edit-batch', noAccessor: true },
    allowCustomCells: { attribute: false, noAccessor: true },
    // Components slice: switches without an attribute, and two data properties.
    allowCustomEditors: { attribute: false, noAccessor: true },
    allowCustomFilters: { attribute: false, noAccessor: true },
    allowCustomHeaders: { attribute: false, noAccessor: true },
    allowCustomToolPanels: { attribute: false, noAccessor: true },
    allowCustomStatusItems: { attribute: false, noAccessor: true },
    allowCustomMenuItems: { attribute: false, noAccessor: true },
    allowCustomOverlays: { attribute: false, noAccessor: true },
    statusItems: { attribute: false, noAccessor: true },
    overlays: { attribute: false, noAccessor: true },
    // Localisation slice
    messages: { attribute: false, noAccessor: true },
    // --- fixes: empty values
    emptyValues: { type: String, attribute: 'empty-values', reflect: true, noAccessor: true },
    // --- fixes: columns generated from the data
    autoColumns: {
      attribute: 'auto-columns',
      noAccessor: true,
      // On unless the attribute says otherwise, so that it can be turned off in markup.
      converter: (value: string | null) => value === null || !/^(false|off|0|no)$/i.test(value),
    },
    // Context menu, find and notes slice
    contextMenu: { attribute: false, noAccessor: true },
    find: { attribute: false, noAccessor: true },
    notes: { attribute: false, noAccessor: true },
    // Advanced filter slice
    advancedFilter: { attribute: false, noAccessor: true },
    advancedFilterBar: { type: Boolean, attribute: 'advanced-filter-bar', noAccessor: true },
    rowFilter: { attribute: false, noAccessor: true },
    // Side bar slice
    sideBar: { type: Boolean, attribute: 'side-bar', noAccessor: true },
    // Quick slice
    pagination: { type: Boolean, attribute: 'pagination', noAccessor: true },
    rowDrop: { type: Boolean, attribute: 'row-drop', noAccessor: true },
    // Charts slice
    charts: { attribute: false, noAccessor: true },
    charting: { type: Boolean },
  };

  declare loading: boolean;
  /** Show a compact filter input under every column header. Default `false`. */
  declare filterRow: boolean;
  /**
   * Status bar slice: show a bar under the rows with the number of rows (and of filtered and
   * selected rows) and, while cells are selected, the count, sum, average, minimum and maximum of
   * the numbers among them.
   */
  declare statusBar: boolean;
  declare autoHeight: boolean;
  /**
   * Charts slice: offer "Chart" in the cell context menu: a chart of the selected cells, or of
   * the pivot while one is on display. Default `false`. `charts` and `createChart()` work either way.
   */
  declare charting: boolean;

  private _columnsInput: AeGridColumn[] = [];
  // --- fixes: columns generated from the data
  private _autoColumns = true;
  /** The generated definitions in use, or null while `columns` holds the application's. */
  private _autoDefs: AeGridColumn[] | null = null;
  private _autoKey = '';
  /** Whether data, `columns` or `autoColumns` changed since the generated columns were checked. */
  private _autoDirty = false;
  /** A view that was applied to generated columns; applied again when `columns` is assigned. */
  private _autoView: unknown = undefined;
  private _autoWarned = false;
  private _dataInput: AeGridData = [];
  private _rowId = '';
  private _rowHeight = DEFAULT_ROW_HEIGHT;
  private _headerHeight = DEFAULT_HEADER_HEIGHT;
  private _autoHeightMaxRows = DEFAULT_AUTO_HEIGHT_ROWS;
  /** The height `autoHeight` last asked for, in CSS pixels; -1 while it asks for none. */
  private _autoHeightPx = -1;
  private _locale = '';
  private _selectionMode: SelectionMode = 'none';
  private _checkboxSelection = false;

  // Models
  /** The application's columns. `_columns` (below) is what is displayed. */
  private _userColumns = new ColumnModel();
  private _formatter = new CellFormatter();
  private _source: RowSource = createRowSource([], '');
  /** The source made from `data` itself, under whatever wraps it in `_source`; null with remote rows. */
  private _memory: RowSource | null = null;
  private _view: RowView = new IndexView(null, 0);
  private _pipeline = new Pipeline();
  private _selection = new SelectionModel();
  private _metrics: RowMetrics = new FixedRowMetrics(0, DEFAULT_ROW_HEIGHT);
  private _scale = new ScrollScale();
  private _layers: GridLayer[] = createLayers();
  // Pivot slice (the behavior lives in internal/pivot.ts)
  private _pivoting = (this._layers.find((layer) => layer.name === 'pivot') ??
    absentPivot) as PivotLayer;
  /** Number of ARIA header rows: more than 1 while a layer shows rows above the column headers. */
  private _headerRows = 1;
  // Aggregates slice: the row pinned to the bottom of the viewport and the height it covers.
  private _bandRow = -1;
  private _bandRowName: string | null = null;

  /** The columns on display: the application's, or the generated columns of a pivot. */
  private get _columns(): ColumnModel {
    return this._pivoting.shown?.columns ?? this._userColumns;
  }

  /** The rows on display: `data`, or the rows of a pivot. `_source` is always `data`. */
  private get _shown(): RowSource {
    return this._pivoting.shown?.source ?? this._source;
  }

  /** The column a sort entry names; in pivot mode a generated column, which may not exist yet. */
  private _sortColumn(id: string): Col | undefined {
    return this._pivoting.active(this._userColumns)
      ? this._pivoting.sortColumn(id, this._userColumns)
      : this._userColumns.get(id);
  }

  /** The pipeline's last result, before layers transformed it. */
  private _pipelineView: RowView | null = null;
  private _revealOnFocus = true;

  // Requested (raw) and resolved (validated against the columns) sort and filters
  private _sortInput: unknown = [];
  private _filtersInput: unknown = {};
  /** The sort entries that order the rows on display. */
  private _sort: AeGridSortItem[] = [];
  /**
   * The whole sort list: `_sort` and the entries that wait for the other set of columns (a sort
   * of the table while a pivot is shown, a sort of the pivot while it is not).
   */
  private _sortAll: AeGridSortItem[] = [];
  private _filters: AeGridFilters = {};
  private _quickFilter = '';
  private _sortIndex = new Map<string, number>();
  private _modelsDirty = false;
  private _pipelineDirty = false;
  private _pendingView: unknown = undefined;
  private _pendingSelection: readonly unknown[] | null = null;

  // Change reporting
  private _sortBaseline = '[]';
  /** The applied sort at the last flush: what an announcement of the sort is about. */
  private _sortAppliedBaseline = '[]';
  private _filterBaseline = '[{},""]';
  private _viewBaseline: string | null = null;
  private _sortFlag: AeGridChangeSource | null = null;
  private _filterFlag: AeGridChangeSource | null = null;
  private _viewFlag: { reason: ViewChangeReason; source: AeGridChangeSource } | null = null;

  // Active cell
  private _activeRow = HEADER_ROW;
  /** The view is an empty stand-in for rows the pipeline has not produced yet. */
  private _placeholder = false;
  /** Where the active cell was when the stand-in view took its row away: view row and source index. */
  private _heldActive: { row: number; source: number } | null = null;
  private _activeColId: string | null = null;
  /** Source index of the active data row, so it can be followed through sort and filter. */
  private _activeSource = -1;

  // Rendering
  private _renderer: Renderer | null = null;
  private _viewport!: HTMLElement;
  private _canvas!: HTMLElement;
  private _body!: HTMLElement;
  private _base!: HTMLElement;
  private _resizeObserver: ResizeObserver | null = null;
  private _viewportWidth = 0;
  private _viewportHeight = 0;
  private _scrollX = 0;
  private _contentVersion = 0;
  private _geometryKey = '';
  private _reanchorTimer = 0;
  /** Until when (performance.now) scroll movements belong to a wheel or touch gesture. */
  private _gestureUntil = 0;
  /** The gesture is a touch, whose momentum keeps scrolling without further input events. */
  private _momentum = false;
  /** Touch and pointer slice: pixels the events of the gesture under way asked for, not yet scrolled. */
  private _gestureReach = 0;
  private _touchY: number | null = null;
  private _scrollFrame = 0;
  private _seenTop = 0;
  private _seenLeft = 0;
  private _lastRenderKey = '';
  private _pending: Promise<void> | null = null;
  /** Calculated columns slice: the timer of a paint that fills cells the last one left blank. */
  private _calcRepaint: ReturnType<typeof setTimeout> | 0 = 0;
  private _headerCheck: 'true' | 'false' | 'mixed' = 'false';
  private _headerCheckKey = '';
  private _selectionVersion = 0;
  private _suppressClick = false;
  private _followActive = false;

  // Range selection slice: the test behind `aria-selected` on cells, set by the ranges layer.
  private _cellSelected: CellSelectedTest | null = null;
  // Cell editing (the behavior lives in internal/editing.ts)
  private _editing = this._layers.find((layer) => layer.name === 'editing') as
    | EditingLayer
    | undefined;
  private _editMode: 'request' | 'apply' = 'request';
  private _readOnlyField = '';
  private _keysSuspended = false;
  private _cellReadOnly: ((sourceIndex: number, col: Col) => boolean) | null = null;

  // Column groups slice (the behavior lives in internal/column-groups.ts)
  private _colGroups = (this._layers.find((layer) => layer.name === 'column-groups') ??
    absentColumnGroups) as ColumnGroupsLayer;
  // Localisation slice: the grid's messages.
  private _messages = new MessageTable();
  // Row features slice (the behavior lives in internal/row-features.ts)
  private _rowNumbers = false;
  private _rowDrag = false;
  /** Decorators of data cells, in the order the layers registered them (`GridHost.addCellDecor`). */
  private _cellDecors: CellDecor[] = [];
  private _decorAll: CellDecor = (cell, viewIndex, sourceIndex, col, text) => {
    for (const decor of this._cellDecors) decor(cell, viewIndex, sourceIndex, col, text);
  };
  // Context menu, find and notes slice
  private _cfn = (this._layers.find((layer) => layer.name === 'context-find-notes') ??
    absentContextFindNotes) as unknown as ContextFindNotesLayer;
  /** A layer computes in slices on the main thread (`GridHost.setWorking`). */
  private _working = false;
  /** Work of a layer that `whenIdle()` waits for (`GridHost.idleAfter`). */
  private _passes = new Set<Promise<unknown>>();
  // Fill, batch editing, richer editors and cell renderers slice (internal/sheet.ts)
  private _sheet = (this._layers.find((layer) => layer.name === 'sheet') ??
    absentSheet) as SheetLayer;
  private _cellWidget: CellWidget | null = null;
  /** Cell spanning slice: the spanning layer's answers, once it is connected. */
  private _spans: SpanApi | null = null;
  private _spanRect: SpanRect = { top: 0, bottom: 0, left: 0, right: 0 };
  // Advanced filter slice (the behavior lives in internal/advanced-filter.ts)
  private _advanced = (this._layers.find((layer) => layer.name === 'advanced-filter') ??
    absentAdvancedFilter) as AdvancedFilterLayer;

  constructor() {
    super();
    this.loading = false;
    this.filterRow = false;
    this.statusBar = false;
    this.autoHeight = false;
    this.charting = false;
    // Pivot slice: row and column keys are formatted like cells of their columns.
    this._pivoting.formatWith(
      (value, col) => this._formatter.text(value, col),
      this._messages.text,
    );
    // One header above the columns: while a pivot is on display, the header rows show the pivot
    // keys of its generated columns; the application's column groups return with its columns.
    this._colGroups.setGenerated(() => this._pivoting.headerGroups());
    // Server slice: a detail the server delivers is asked for like rows are.
    this._detail.bindRequester({
      ask: (extra, handler) => this._remote.askRows(extra, handler),
      cancel: (requestId) => this._remote.cancelAsk(requestId),
    });
    // Server slice: a pivot the server computed is shown through the pivot layer's columns.
    this._remote.bindPivot((result) => {
      const ids = this._pivoting.setExternal(result, this._userColumns);
      this._modelsDirty = true;
      return ids;
    });
    // Calculated columns slice: results are computed by the pipeline; when they arrive, cells
    // that were painted without them are painted again.
    this._formulas.attach(this._pipeline, this._messages.text);
    this._pipeline.onCalcChange = () => {
      // Columns that were computed in the background are complete: the cells show them.
      this._contentVersion++;
      this.requestUpdate();
    };
    // A column that was left for when it is read is being computed: the grid is busy.
    this._pipeline.onCalcStart = () => this.requestUpdate();
    // Advanced filter slice: a change of the advanced filter or the row filter is a filter change.
    this._advanced.onChange = (source) => {
      this._pipelineDirty = true;
      this._filterFlag = source;
      this.requestUpdate();
    };
    // Column groups slice: a collapsed group leaves columns out of the layout.
    this._userColumns.suppressor = (shown) => this._colGroups.suppressed(shown);
    this._colGroups.onToggle = (detail) => {
      this._userColumns.refresh();
      this._viewFlag = { reason: 'column-groups', source: detail.source };
      this.requestUpdate();
      this._emit<AeGridColumnGroupToggleEventDetail>('ae-grid-column-group-toggle', detail);
    };
  }

  // ---------------------------------------------------------------- properties

  /**
   * Column definitions as JSON. Invalid entries are ignored with a console warning. While none
   * are assigned and `autoColumns` is on, reading gives the definitions generated from the data.
   */
  get columns(): AeGridColumn[] {
    this._syncAutoColumns();
    return this._autoDefs ?? this._columnsInput;
  }

  set columns(value: AeGridColumn[]) {
    const old = this._columnsInput;
    this._columnsInput = value;
    const own = hasOwnColumns(value);
    // Generated columns stay on display until it is known that the data cannot replace them.
    this._autoDirty = !own;
    if (own || !this._autoDefs) {
      this._autoDefs = null;
      this._autoKey = '';
      this._applyColumns(value);
      if (own && this._autoView !== undefined) {
        const view = this._autoView;
        this._autoView = undefined;
        this._applyViewInput(view);
      }
    }
    this.requestUpdate('columns', old);
  }

  private _applyColumns(value: unknown): void {
    this._userColumns.setDefs(value);
    this._formatter.reset();
    this._contentVersion++;
    this._modelsDirty = true;
    this._pipelineDirty = true;
    this._viewBaseline = null;
    if (this._pendingView !== undefined && this._userColumns.all.length > 0) {
      const view = this._pendingView;
      this._pendingView = undefined;
      this._applyViewInput(view);
    }
  }

  /**
   * Generate columns from the data while `columns` is empty. Default `true`. The fields are the
   * keys of the first 100 rows (or the field names of columnar data), in the order they first
   * appear, at most 500; each column's type comes from the sampled values and its header is the
   * field name. Generation stops as soon as `columns` is assigned.
   */
  get autoColumns(): boolean {
    return this._autoColumns;
  }

  set autoColumns(value: boolean) {
    const old = this._autoColumns;
    this._autoColumns = value !== false;
    if (value !== true && value !== false && value !== undefined && value !== null) {
      warn('autoColumns must be a boolean; using true');
    }
    if (old === this._autoColumns) return;
    this._autoDirty = true;
    this.requestUpdate('autoColumns', old);
  }

  /** Bring the generated columns in line with the data, when there are no assigned columns. */
  private _syncAutoColumns(): void {
    if (!this._autoDirty) return;
    this._autoDirty = false;
    const own = hasOwnColumns(this._columnsInput);
    // Server-side rows: `data` is not what is shown, so nothing is read from it; the page names
    // the columns (the fields a block will carry are not known before it arrives).
    if (own || !this._autoColumns || this._remote.config !== null) {
      if (this._autoDefs) {
        this._autoDefs = null;
        this._autoKey = '';
        this._autoView = undefined;
        this._applyColumns(this._columnsInput);
      }
      if (!own && this._source.rowCount > 0 && !this._autoWarned) {
        this._autoWarned = true;
        warn(
          this._remote.config !== null
            ? 'server-side rows are not drawn without columns: assign `columns` (`autoColumns` reads `data`, which `remote` does not use)'
            : 'data has rows but there are no columns, so nothing is drawn: assign `columns`, or leave `autoColumns` on',
        );
      }
      return;
    }
    const found = inferColumns(this._dataInput);
    // Data without usable fields (no rows yet) teaches nothing: what is on display stays.
    if (!found || found.key === this._autoKey) return;
    this._autoKey = found.key;
    this._autoDefs = found.defs;
    const pending = this._pendingView;
    this._applyColumns(found.defs);
    if (pending !== undefined) this._autoView = pending;
    if (found.more) {
      warn(
        `autoColumns: the data has more than ${AUTO_COLUMN_LIMIT} fields; columns were generated for the first ${AUTO_COLUMN_LIMIT}`,
      );
    }
  }

  /** Rows: an array of objects, or `{ columns, rowCount }` with one array or typed array per field. */
  get data(): AeGridData {
    return this._dataInput;
  }

  set data(value: AeGridData) {
    const old = this._dataInput;
    this._dataInput = value;
    this._setSource();
    this._autoDirty = true;
    this.requestUpdate('data', old);
  }

  /** Field that identifies a row. Without it, a row is identified by its index in `data`. */
  get rowId(): string {
    return this._rowId;
  }

  set rowId(value: string) {
    const old = this._rowId;
    this._rowId = typeof value === 'string' ? value : '';
    if (old !== this._rowId) this._setSource();
    this.requestUpdate('rowId', old);
  }

  /** Height of a row in CSS pixels (16–400). Default 32. */
  get rowHeight(): number {
    return this._rowHeight;
  }

  set rowHeight(value: number) {
    const old = this._rowHeight;
    this._rowHeight = clampSize(value, DEFAULT_ROW_HEIGHT, 'rowHeight');
    this.requestUpdate('rowHeight', old);
  }

  /** Height of the header row in CSS pixels (16–400). Default 36. */
  get headerHeight(): number {
    return this._headerHeight;
  }

  get autoHeightMaxRows(): number {
    return this._autoHeightMaxRows;
  }

  set autoHeightMaxRows(value: number) {
    const old = this._autoHeightMaxRows;
    const rows =
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(MAX_AUTO_HEIGHT_ROWS, Math.max(1, Math.floor(value)))
        : DEFAULT_AUTO_HEIGHT_ROWS;
    if (value !== undefined && value !== null && rows !== value) {
      warn(`autoHeightMaxRows ${String(value)} was read as ${rows}`);
    }
    this._autoHeightMaxRows = rows;
    this.requestUpdate('autoHeightMaxRows', old);
  }

  set headerHeight(value: number) {
    const old = this._headerHeight;
    this._headerHeight = clampSize(value, DEFAULT_HEADER_HEIGHT, 'headerHeight');
    this.requestUpdate('headerHeight', old);
  }

  /** BCP 47 language tag for number and date formatting and text sorting. Default: the browser's locale. */
  get locale(): string {
    return this._locale;
  }

  set locale(value: string) {
    const old = this._locale;
    this._locale = typeof value === 'string' ? value : '';
    this._formatter.setLocale(this._locale);
    this._messages.locale = this._formatter.resolvedLocale;
    this._contentVersion++;
    if (this._sort.length) this._pipelineDirty = true;
    this.requestUpdate('locale', old);
  }

  /** Sort keys in order of precedence. Assigning validates against the columns. */
  get sort(): AeGridSortItem[] {
    this._resolveModels();
    return this._sortAll.map((item) => ({ ...item }));
  }

  set sort(value: AeGridSortItem[]) {
    this._sortInput = value;
    this._modelsDirty = true;
    this._sortFlag = 'api';
    this.requestUpdate();
  }

  /** Column filters keyed by column id. Assigning validates against the columns. */
  get filters(): AeGridFilters {
    this._resolveModels();
    return JSON.parse(JSON.stringify(this._filters)) as AeGridFilters;
  }

  set filters(value: AeGridFilters) {
    this._filtersInput = value;
    this._modelsDirty = true;
    this._filterFlag = 'api';
    this.requestUpdate();
  }

  /** Words that every row must contain (case-insensitive) in at least one filterable column. */
  get quickFilter(): string {
    return this._quickFilter;
  }

  set quickFilter(value: string) {
    const next = normalizeQuickFilter(value);
    if (next === this._quickFilter) return;
    this._quickFilter = next;
    this._pipelineDirty = true;
    this._filterFlag = 'api';
    this.requestUpdate();
  }

  /** The complete view as JSON. Assigning a view restores it; parts left out return to their defaults. */
  get view(): AeGridView {
    return this.getView();
  }

  set view(value: AeGridView) {
    this._syncAutoColumns();
    this._autoView = undefined;
    if (this._userColumns.all.length === 0 && value !== null && value !== undefined) {
      // Columns may be assigned after the view; apply it once they are known.
      this._pendingView = value;
      return;
    }
    this._applyViewInput(value);
  }

  /** `none` (default), `single` or `multiple`. */
  get selectionMode(): SelectionMode {
    return this._selectionMode;
  }

  set selectionMode(value: SelectionMode) {
    const old = this._selectionMode;
    let next: SelectionMode = 'none';
    if (value === 'single' || value === 'multiple' || value === 'none') next = value;
    else if (value !== undefined && value !== null) {
      warn('selectionMode must be "none", "single" or "multiple"');
    }
    if (next === old) return;
    this._selectionMode = next;
    if (next === 'none') {
      this._selection.clear();
      this._pendingSelection = null;
    } else if (next === 'single' && this._selection.count > 1) {
      const first = this._selection.indices()[0];
      this._selection.clear();
      this._selection.set(first, true);
    }
    this._selectionVersion++;
    this._syncSelectColumn();
    this._contentVersion++;
    this.requestUpdate('selectionMode', old);
  }

  /** Adds a pinned checkbox column. Rows are then selected through the checkbox or Space, not by clicking a row. */
  get checkboxSelection(): boolean {
    return this._checkboxSelection;
  }

  set checkboxSelection(value: boolean) {
    const old = this._checkboxSelection;
    this._checkboxSelection = !!value;
    this._syncSelectColumn();
    this.requestUpdate('checkboxSelection', old);
  }

  /** Ids of the selected rows, in `data` order. Assigning replaces the selection. */
  get selectedRowIds(): AeGridRowId[] {
    return this._selection.ids(this._source);
  }

  set selectedRowIds(value: AeGridRowId[]) {
    if (!Array.isArray(value)) {
      if (value !== null && value !== undefined) warn('selectedRowIds must be an array');
      value = [];
    }
    // Server-side rows are selected by id, loaded or not: nothing to wait for there.
    const byId = this._selection instanceof IdSelection;
    if (!byId && this._source.rowCount === 0 && value.length > 0) {
      // Data may be assigned after the selection.
      this._pendingSelection = value;
      return;
    }
    // A later assignment replaces one that was still waiting for data.
    this._pendingSelection = null;
    this._setSelectedIds(value);
  }

  // --- cell editing

  /**
   * Who writes a committed edit. `request` (default): the grid only fires `ae-grid-cell-edit` and
   * leaves `data` alone. `apply`: unless the event is canceled, the grid writes the value into
   * `data` in place.
   */
  get editMode(): 'request' | 'apply' {
    return this._editMode;
  }

  set editMode(value: 'request' | 'apply') {
    const old = this._editMode;
    if (value !== 'request' && value !== 'apply') {
      if (value !== undefined && value !== null) warn('editMode must be "request" or "apply"');
      value = 'request';
    }
    this._editMode = value;
    this.requestUpdate('editMode', old);
  }

  /** Field holding a boolean per row. Rows where it is `true` (or 1) cannot be edited by the user. */
  get readOnlyField(): string {
    return this._readOnlyField;
  }

  set readOnlyField(value: string) {
    const old = this._readOnlyField;
    this._readOnlyField = typeof value === 'string' ? value.slice(0, 200) : '';
    this._contentVersion++;
    this.requestUpdate('readOnlyField', old);
  }

  // --- fixes: empty values

  private _emptyValues: AeGridEmptyValues = 'blank';

  /**
   * What counts as "no value" in aggregates, group keys and sorting. `blank` (default): `null`,
   * `undefined`, `''` and `NaN`. `sql`: like a SQL database, only `null` and `undefined` are
   * empty in a text column, so `''` is counted by `count` and `countDistinct`, can be the `min`,
   * `max`, `first` or `last`, forms its own group and sorts as the smallest text; and the `sum`
   * of no values is `null` instead of 0. Filters call `''` blank in both modes. It describes
   * the data, so it is not part of `view`.
   */
  get emptyValues(): AeGridEmptyValues {
    return this._emptyValues;
  }

  set emptyValues(value: AeGridEmptyValues) {
    const old = this._emptyValues;
    let next: AeGridEmptyValues = 'blank';
    if (value === 'sql' || value === 'blank') next = value;
    else if (value !== undefined && value !== null) warn('emptyValues must be "blank" or "sql"');
    this._emptyValues = next;
    if (next !== old) this._pipelineDirty = true;
    this.requestUpdate('emptyValues', old);
  }

  /** Number of selected rows. */
  get selectedCount(): number {
    return this._selection.count;
  }

  /** Number of rows displayed: data rows after filtering, plus group rows and the total row when grouping. */
  get rowCount(): number {
    return this._view.rowCount;
  }

  // ---------------------------------------------------------------- grouping slice: properties and methods

  private get _grouping(): GroupingLayer {
    return (this._layers.find((layer) => layer.name === 'grouping') ??
      absentGrouping) as GroupingLayer;
  }

  /** All filtered data rows, whether or not they are displayed (rows of collapsed groups are not). */
  private get _dataView(): RowView {
    return this._pipelineView ?? this._view;
  }

  /**
   * Number of data rows that pass the filters (and a group `limit`), whether or not they are on
   * display: rows inside collapsed groups and on other pages count, group rows and the total row
   * do not. With `remote` the server filters and the grid cannot count what it left out: this is
   * then the same number as `totalRowCount`.
   */
  get filteredRowCount(): number {
    return this._source.resultRowCount?.() ?? this._dataView.rowCount;
  }

  /**
   * Group levels, outermost first: `[{ column: 'country' }, { column: 'city' }]`. Rows are shown
   * under group rows that expand and collapse. Assigning validates against the columns.
   */
  get group(): AeGridGroupItem[] {
    return this._grouping.group(this._userColumns);
  }

  set group(value: AeGridGroupItem[]) {
    this._setGroup(value, 'api');
  }

  private _setGroup(value: AeGridGroupItem[], source: AeGridChangeSource): void {
    this._grouping.setGroup(value, source);
    this._pipelineDirty = true;
    this._viewFlag = { reason: 'group', source };
    this.requestUpdate();
  }

  /** Show a last row with the aggregates of all filtered rows. */
  get grandTotal(): boolean {
    return this._grouping.grandTotal;
  }

  set grandTotal(value: boolean) {
    const next = !!value;
    if (next === this._grouping.grandTotal) return;
    this._grouping.setGrandTotal(next);
    this._pipelineDirty = true;
    this._viewFlag = { reason: 'group', source: 'api' };
    this.requestUpdate();
  }

  /**
   * Tree data: `{ parentField: 'parentId' }` shows rows as a hierarchy in which each row's
   * `parentField` holds the id of its parent row. `null` (default) shows a flat list.
   */
  get tree(): AeGridTree | null {
    return this._grouping.tree;
  }

  set tree(value: AeGridTree | null) {
    this._grouping.setTree(value);
    this._pipelineDirty = true;
    this._viewFlag = { reason: 'group', source: 'api' };
    this.requestUpdate();
  }

  /**
   * Tree data: the parent links the grid could not follow in the tree on display, or `null` when
   * there are none (or the rows are not a tree). Such rows are shown as roots. Plain data:
   * `{ missingParent, selfParent, cycle }`, each `{ count, rowIds }` with at most 100 row ids.
   * `ae-grid-tree-issues` fires with the same object when it changes.
   */
  get treeIssues(): AeGridTreeIssues | null {
    return this._grouping.treeIssues;
  }

  /** Expand every group. */
  expandAll(): void {
    // Server slice: the levels of a server are opened by the layer that loads them.
    if (this._remote.levels) this._remote.setAll(true, 'api');
    else this._grouping.setAll(true, 'api');
    this.requestUpdate();
  }

  /** Collapse every group. */
  collapseAll(): void {
    if (this._remote.levels) this._remote.setAll(false, 'api');
    else this._grouping.setAll(false, 'api');
    this.requestUpdate();
  }

  /**
   * Expand or collapse the group row at a display index. Returns false when the row there is not
   * a group row.
   */
  setRowExpanded(rowIndex: number, expanded: boolean): boolean {
    if (!Number.isInteger(rowIndex)) return false;
    if (this._remote.levels) return this._remote.setRowExpanded(rowIndex, !!expanded, 'api');
    return this._grouping.setRowExpanded(rowIndex, !!expanded, 'api');
  }

  /**
   * Expand or collapse the group with this key path (outermost key first), for example
   * `['Norway', 'Oslo']`. A path that matches no current group is remembered and applied when
   * the group appears.
   */
  setGroupExpanded(path: AeGridGroupKey[], expanded: boolean): void {
    if (this._remote.levels) this._remote.setPathExpanded(path, !!expanded, 'api');
    else this._grouping.setGroupExpanded(path, !!expanded, 'api');
    this.requestUpdate();
  }

  /** What is displayed at an index: a data row, a group row or the grand-total row. */
  getRowKind(rowIndex: number): 'data' | 'group' | 'total' | 'error' | null {
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this._view.rowCount) return null;
    const kind = this._view.kindAt(rowIndex);
    // Server-side rows slice: a row of a block the server failed to deliver.
    if (kind === ROW_REMOTE_ERROR) return 'error';
    // Server slice: the groups and the total row a server delivered.
    if (kind === ROW_SERVER_GROUP) return 'group';
    if (kind === ROW_SERVER_TOTAL) return 'total';
    return kind === ROW_GROUP ? 'group' : kind === ROW_TOTAL ? 'total' : 'data';
  }

  // ---------------------------------------------------------------- end grouping slice

  // ---------------------------------------------------------------- pivot slice

  /**
   * Pivot mode as data: `{ rows: [{ column }], columns: [{ column }], values: [{ column,
   * aggregate }], rowTotals, grandTotal, maxColumns }`. The rows that pass the filters are grouped
   * by `rows`, and every combination of the values of `columns` becomes one generated column per
   * value. `null` (default) leaves pivot mode. While pivoting, `sort`, column widths, order, pins
   * and hidden columns refer to the generated columns (see `getPivotColumns()`), `group`, `tree`
   * and `grandTotal` are not applied, and rows cannot be selected or edited.
   */
  get pivot(): AeGridPivot | null {
    return this._pivoting.pivot(this._userColumns);
  }

  set pivot(value: AeGridPivot | null) {
    this._setPivot(value, 'api');
  }

  private _setPivot(value: AeGridPivot | null, source: AeGridChangeSource): void {
    const was = this._pivoting.active(this._userColumns);
    this._pivoting.setPivot(value, source);
    const now = this._pivoting.active(this._userColumns);
    // Open row groups are remembered by key: they stay while only the pivot's details change.
    if (was !== now) this._grouping.setPivoting(now, true);
    // Sort entries name generated columns in pivot mode and the grid's own columns outside it.
    this._modelsDirty = true;
    this._pipelineDirty = true;
    this._viewFlag = { reason: 'pivot', source };
    this.requestUpdate();
  }

  /**
   * The columns generated for the pivot on display, in definition order: the row labels
   * (`pivot:rows`), one column per key combination and value
   * (`pivot:<JSON array of keys>:<value column>:<aggregate>`), then the row totals
   * (`pivot:total:<value column>:<aggregate>`). Empty outside pivot mode.
   */
  getPivotColumns(): AeGridPivotColumn[] {
    return this._pivoting.describeColumns();
  }

  // ---------------------------------------------------------------- end pivot slice

  // ---------------------------------------------------------------- aggregates slice

  /**
   * Aggregates chosen for columns on top of their definitions: `{ [columnId]: 'sum' | 'avg' |
   * 'min' | 'max' | 'count' | 'countDistinct' | 'first' | 'last' | null }` (`null`: no aggregate).
   * Reading it returns only the columns that differ from their definition. The "Aggregate" submenu
   * of a column menu changes it, and it is the `aggregates` key of the view.
   */
  get aggregates(): Record<string, AeGridAggregate | null> {
    return this._userColumns.getAggregates();
  }

  set aggregates(value: Record<string, AeGridAggregate | null>) {
    this._setAggregates(value, 'api');
  }

  private _setAggregates(value: unknown, source: AeGridChangeSource): void {
    if (!this._userColumns.setAggregates(value)) return;
    this._pipelineDirty = true;
    this._viewFlag = { reason: 'aggregate', source };
    this.requestUpdate();
  }

  // ---------------------------------------------------------------- end aggregates slice

  // ---------------------------------------------------------------- server-side rows slice

  /** The remote layer (internal/remote.ts) implements everything in this section. */
  private _remote = (this._layers.find((layer) => layer.name === 'remote') ??
    absentRemote) as RemoteLayer;

  /**
   * Server-side rows. `{ rowCount: 10_000_000 }` (or `{ rowCount: null }` when the number of rows
   * is unknown) makes the grid ask for rows in blocks with `ae-grid-rows-request` instead of
   * reading `data`; sorting and filtering become the server's work. `null` (default): rows are
   * local.
   */
  get remote(): AeGridRemote | null {
    return this._remote.config;
  }

  set remote(value: AeGridRemote | null) {
    const old = this._remote.config;
    // With `pagination` on, a server sends pages: the remote layer is told the setting.
    if (value) this._remote.setPaging(this._paging.forServer(), false);
    this._remote.configure(value);
    // Columns are generated from `data` only while `data` is what is shown.
    this._autoDirty = true;
    // A pivot is computed from all rows: it waits until rows are local again.
    const was = this._pivoting.active(this._userColumns);
    // Server slice: unless the server pivots (`remote.pivot`).
    const config = this._remote.config;
    this._pivoting.setSuspended(config !== null && !config.pivot);
    const now = this._pivoting.active(this._userColumns);
    if (was !== now) {
      this._grouping.setPivoting(now, true);
      // Sort entries name generated columns in pivot mode and the grid's own columns outside it.
      this._modelsDirty = true;
    }
    this._setSource();
    this.requestUpdate('remote', old);
  }

  /**
   * Server-side rows: answer an `ae-grid-rows-request`. `rows` are the rows from the request's
   * `startRow` on; `rowCount`, when given, is the number of rows in the whole result. Returns
   * false, and changes nothing, when the request is outdated (the sort or a filter changed, the
   * rows were refreshed, the block was dropped) or was answered already.
   */
  provideRows(requestId: number, response: AeGridRowsResponse): boolean {
    return this._remote.provide(requestId, response);
  }

  /**
   * Server-side rows: say that an `ae-grid-rows-request` failed. Its rows show the message and a
   * Retry button. Returns false when the request is outdated.
   */
  failRows(requestId: number, message?: string): boolean {
    return this._remote.fail(requestId, message);
  }

  /**
   * Server-side rows: forget every loaded row and ask again for the rows on screen. Server
   * slice: with `{ groupKeys }` (the groups a level is inside; `[]` is the top level) or
   * `{ parentId }` (tree rows), only the rows of that level and of the levels below it are read
   * again; what is open stays open.
   */
  refreshRows(options?: AeGridRefreshOptions): void {
    if (!this._remote.config) return;
    if (options !== undefined && options !== null) {
      if (!this._remote.refreshLevel(options)) {
        warn('refreshRows(): no loaded level matches the options; nothing was refreshed');
      }
      return;
    }
    this._remote.purge();
    // The details a server delivered are as old as the rows.
    this._detail.refresh();
    this._pipelineDirty = true;
    this.requestUpdate();
  }

  /**
   * Server slice: with `detail.remote`, read the detail of a row again (or, without an id, every
   * detail that was loaded). A detail on display is asked for at once, the others when they are
   * shown next.
   */
  refreshDetail(rowId?: AeGridRowId): void {
    this._detail.refresh(rowId);
  }

  /**
   * Server slice: show changes the server already made without reading rows again.
   * `{ add, addIndex, groupKeys | parentId, update, remove, groups }`: `remove` takes row ids,
   * `update` rows that replace the loaded rows with the same id, `add` rows that go into one
   * level (the top one, the innermost group named by `groupKeys`, or the children of `parentId`)
   * at `addIndex` (default: its end), and `groups` new counts and aggregates of group rows. The
   * selection, the active cell and the scroll position stay with their rows. Returns
   * `{ added, updated, removed, missed }`; rows that are not loaded are counted as `missed`.
   */
  applyRowChanges(changes: AeGridRowChanges): AeGridRowChangesResult {
    if (!this._remote.config) {
      warn('applyRowChanges() needs server-side rows (remote); assign data instead');
      return { added: 0, updated: 0, removed: 0, missed: 0 };
    }
    return this._remote.applyChanges(changes);
  }

  /**
   * Server-side rows: answer an `ae-grid-filter-values-request` with the distinct values of the
   * column. Returns false when the request is outdated.
   */
  provideFilterValues(requestId: number, response: AeGridFilterValuesResponse): boolean {
    return this._remote.provideValues(requestId, response);
  }

  // ---------------------------------------------------------------- end server-side rows slice

  // ---------------------------------------------------------------- master/detail slice

  /** The detail layer (internal/detail.ts) implements everything in this section. */
  private _detail = (this._layers.find((layer) => layer.name === 'detail') ??
    absentDetail) as DetailLayer;

  /**
   * Master/detail. `{ field: 'orders', columns: [...] }` gives every row a toggle that opens a
   * nested grid over the array in that field; `{ template: 'keyValue', fields: [...] }` opens a
   * read-only list of fields. `height` fixes the height of a detail; without it the height
   * follows the content up to `maxHeight`. `null` (default): rows have no detail.
   */
  get detail(): AeGridDetail | null {
    return this._detail.config;
  }

  set detail(value: AeGridDetail | null) {
    const old = this._detail.config;
    this._detail.configure(value);
    this._userColumns.setDetailColumn(this._detail.config !== null);
    this._viewBaseline = null;
    this.requestUpdate('detail', old);
  }

  /**
   * Open or close the detail of the row with this id. Returns false when nothing changed (no
   * `detail`, or the row is already in that state). A row that is not in the data yet is
   * remembered and opens when it appears.
   */
  setDetailExpanded(rowId: AeGridRowId, expanded: boolean): boolean {
    const changed = this._detail.setExpanded(rowId, expanded !== false, 'api');
    if (changed) this.requestUpdate();
    return changed;
  }

  /** Whether the detail of the row with this id is open. */
  isDetailExpanded(rowId: AeGridRowId): boolean {
    return this._detail.isExpanded(rowId);
  }

  /**
   * The content of an open detail: the nested `<ae-grid>`, or the element holding the list of
   * fields. Null when the detail is closed or its row is not rendered.
   */
  getDetailElement(rowId: AeGridRowId): HTMLElement | null {
    return this._detail.element(rowId);
  }

  // ---------------------------------------------------------------- end master/detail slice

  // ---------------------------------------------------------------- pinned rows slice

  /** The pinned rows layer (internal/pinned-rows.ts) renders the rows; the bands are below. */
  private _pinned = (this._layers.find((layer) => layer.name === 'pinnedRows') ??
    absentPinnedRows) as PinnedRowsLayer;

  /**
   * Rows that stay in view: `top` under the header, `bottom` at the lower edge. An entry is the
   * id of a row of `data` (the row is shown in the band as well as in its place among the rows)
   * or a row object of its own. Pinned rows take no part in sorting, filtering, selection, cell
   * ranges, copying or exports. At most 50 rows each.
   */
  get pinnedRows(): AeGridPinnedRows {
    return this._pinned.config;
  }

  set pinnedRows(value: AeGridPinnedRows | null) {
    const old = this._pinned.config;
    this._pinned.configure(value);
    this.requestUpdate('pinnedRows', old);
  }

  /** The element of a cell of a pinned row: `index` counts the rows shown in that band. */
  getPinnedCellElement(
    edge: 'top' | 'bottom',
    index: number,
    columnId: string,
  ): HTMLElement | null {
    return this._pinned.cell(edge, index, columnId);
  }

  // Bands: row groups that stay in view above and below the scrolling rows (GridHost.band).
  private _bands: Array<{
    name: string;
    edge: 'top' | 'bottom';
    order: number;
    el: HTMLElement;
    height: number;
    rows: number;
  }> = [];
  private _bandTop = 0;
  private _bandBottom = 0;
  private _bandTopRows = 0;
  private _bandRows = 0;

  private _band(edge: 'top' | 'bottom', name: string, order: number): HTMLElement {
    const known = this._bands.find((band) => band.name === name);
    if (known) return known.el;
    const el = document.createElement('div');
    el.className = 'band';
    el.setAttribute('role', 'rowgroup');
    el.setAttribute('data-band', name);
    this._bands.push({ name, edge, order, el, height: 0, rows: 0 });
    this._bands.sort((a, b) => a.order - b.order);
    const holder = (this.renderRoot as ShadowRoot).querySelector(`.bands-${edge}`) as HTMLElement;
    const after = this._bands.find((band) => band.edge === edge && band.order > order);
    holder.insertBefore(el, after ? after.el : null);
    return el;
  }

  private _setBand(name: string, height: number, rows: number): void {
    const band = this._bands.find((entry) => entry.name === name);
    if (!band) return;
    const nextHeight = Number.isFinite(height) ? Math.max(0, height) : 0;
    const nextRows = Number.isFinite(rows) ? Math.max(0, Math.floor(rows)) : 0;
    if (band.height === nextHeight && band.rows === nextRows) return;
    band.height = nextHeight;
    band.rows = nextRows;
    this._bandTop = this._bandBottom = this._bandTopRows = this._bandRows = 0;
    for (const entry of this._bands) {
      if (entry.edge === 'top') {
        this._bandTop += entry.height;
        this._bandTopRows += entry.rows;
      } else {
        this._bandBottom += entry.height;
      }
      this._bandRows += entry.rows;
    }
    // Layers call this from afterPaint, inside an update; the next one starts right after it.
    queueMicrotask(() => this.requestUpdate());
  }

  private _bandRowIndex(name: string): number {
    let index = 1 + this._headerRows;
    for (const band of this._bands) {
      if (band.edge !== 'top') continue;
      if (band.name === name) return index;
      index += band.rows;
    }
    // The scrolling rows; a view row shown in a band is numbered where its band is.
    const hosted = this._hostedRow;
    index += this._view.rowCount - (hosted >= 0 ? 1 : 0);
    for (const band of this._bands) {
      if (band.edge !== 'bottom') continue;
      if (band.name === name) return index;
      index += band.rows + (hosted >= 0 && band.name === this._bandRowName ? 1 : 0);
    }
    return index;
  }

  /**
   * The view row that is shown in a band instead of among the scrolling rows (`GridHost.
   * setBandRow`): only ever the last row of the view. -1 when there is none.
   */
  private get _hostedRow(): number {
    const row = this._bandRow;
    return row >= 0 && row === this._view.rowCount - 1 && this._bandRowName !== null ? row : -1;
  }

  /** The band element the hosted row is shown in. */
  private get _hostedBand(): HTMLElement | null {
    const name = this._bandRowName;
    return this._hostedRow >= 0 ? (this._bands.find((b) => b.name === name)?.el ?? null) : null;
  }

  // ---------------------------------------------------------------- end pinned rows slice
  // ---------------------------------------------------------------- column groups slice

  /**
   * Column groups: `[{ id, header, children: [columnId | group], collapsible?, collapsedShows? }]`.
   * Each group is a header cell spanning its columns in a header row above the column headers;
   * groups nest up to 5 levels. Reading returns the validated groups.
   */
  get columnGroups(): AeGridColumnGroup[] {
    return this._colGroups.groups();
  }

  set columnGroups(value: AeGridColumnGroup[]) {
    this._colGroups.setGroups(value);
    this._userColumns.refresh();
    this._viewBaseline = null;
    this.requestUpdate();
  }

  /**
   * Collapse a collapsible column group to the columns of its `collapsedShows` (default: its first
   * shown column), or expand it again. Returns false for an unknown or not collapsible group and
   * when nothing changed.
   */
  setColumnGroupCollapsed(groupId: string, collapsed: boolean): boolean {
    return this._colGroups.setCollapsed(groupId, collapsed !== false, 'api');
  }

  // ---------------------------------------------------------------- end column groups slice

  // ------------------------------------------- fill, batch editing, editors and renderers slice

  /**
   * Show a fill handle at the end corner of the selected cells (the last cell range, else the
   * active cell) and enable Ctrl/⌘+D (fill down) and Ctrl/⌘+R (fill right). Dragging the handle
   * along rows or columns fills the cells it passes from the selected ones; every filled cell is
   * a user edit. Fires a cancelable `ae-grid-fill`. Default `false`.
   */
  get fillHandle(): boolean {
    return this._sheet.fill.enabled;
  }

  set fillHandle(value: boolean) {
    const old = this._sheet.fill.enabled;
    this._sheet.fill.enabled = !!value;
    this.requestUpdate('fillHandle', old);
  }

  /**
   * Quick slice. With `fillHandle`, a double click (or double tap) on the handle fills down from
   * the selected cells to the end of the adjacent data: the last row of the unbroken run of rows
   * below the selection in which the column before the selection (else the one after it) holds a
   * value. It is one `ae-grid-fill` (`trigger: 'double-click'`), one undo step, and skips
   * read-only cells like a drag does. Default `true`; `fill-double-click="false"` turns it off.
   */
  get fillDoubleClick(): boolean {
    return this._sheet.fill.doubleClick;
  }

  set fillDoubleClick(value: boolean) {
    const old = this._sheet.fill.doubleClick;
    this._sheet.fill.doubleClick = value !== false;
    this.requestUpdate('fillDoubleClick', old);
  }

  /**
   * Batch editing. While `true`, what the user changes (editor commits, pastes, fills, Delete,
   * and undo and redo of those) is staged instead of written or left to the application: staged
   * cells show the pending value and a mark, sorting, filtering and grouping keep using the
   * committed values, and `commitEdits()` or `discardEdits()` ends the batch. Turning it off
   * discards staged edits. Default `false`.
   */
  get editBatch(): boolean {
    return this._sheet.batch.on;
  }

  set editBatch(value: boolean) {
    const old = this._sheet.batch.on;
    this._sheet.batch.on = !!value;
    this.requestUpdate('editBatch', old);
  }

  /**
   * Register a cell renderer under a name, for columns with `cell: { kind: 'custom', name }`.
   * This is code, not data: the function is given `{ element, value, text, rowId, columnId }`
   * each time a cell is filled and sets the content of `element`, which is reused as rows
   * scroll. It only runs in grids whose `allowCustomCells` is `true`. `null` removes the name.
   */
  static registerCellRenderer(
    name: string,
    render: ((context: AeGridCustomCellContext) => void) | null,
  ): boolean {
    return registerRenderer(name, render);
  }

  /**
   * Whether `cell: { kind: 'custom' }` columns run their registered renderer. Off by default,
   * and a property only: column JSON alone (an agent document, a saved view) cannot run code.
   */
  get allowCustomCells(): boolean {
    return this._sheet.cells.custom;
  }

  set allowCustomCells(value: boolean) {
    const old = this._sheet.cells.custom;
    this._sheet.cells.custom = value === true;
    this.requestUpdate('allowCustomCells', old);
  }

  /** The staged cells of batch editing as `{ rowId, columnId, oldValue, value }`, at most 100,000. */
  get pendingEdits(): AeGridPendingEdit[] {
    return this._sheet.batch.pending();
  }

  /** Number of staged cells (batch editing). */
  get pendingCount(): number {
    return this._sheet.batch.count;
  }

  /**
   * Commit the staged edits of batch editing. Fires one cancelable `ae-grid-edits-commit` with
   * all of them. Unless it is canceled: with `editMode="apply"` they are written into `data` as
   * one undo step; with `"request"` they are handed over to the listener and no longer staged.
   * Returns `{ committed, rejected, canceled }`.
   */
  commitEdits(): AeGridCommitResult {
    return this._sheet.batch.commit();
  }

  /** Drop the staged edits of batch editing; the cells show the data again. Returns how many were dropped. */
  discardEdits(): number {
    return this._sheet.batch.discard();
  }

  /**
   * Answer an `ae-grid-editor-options-request` of a `richSelect` editor with `asyncOptions`:
   * `options` are choices as in `editor.options` (at most 10,000 are used), already filtered by
   * the request's `query`. False when the request is no longer the latest one or the editor closed.
   */
  provideEditorOptions(requestId: string, options: AeGridEditorOption[]): boolean {
    return provideOptions(this, requestId, options);
  }

  // ---------------------------------------------------------------- row features slice

  /**
   * Show a column, pinned to the inline start, with each row's position in the view (1 for the
   * first row shown). It is not part of copies and exports unless an export asks for it.
   */
  get rowNumbers(): boolean {
    return this._rowNumbers;
  }

  set rowNumbers(value: boolean) {
    const old = this._rowNumbers;
    this._rowNumbers = !!value;
    this._syncRowColumns();
    this.requestUpdate('rowNumbers', old);
  }

  /**
   * Show a column of drag handles, pinned to the inline start. Dragging a handle, or
   * Alt+ArrowUp/ArrowDown on a row, fires a cancelable `ae-grid-row-move`; with `editMode="apply"`
   * the grid then moves the row in `data`. Rows cannot be moved while sorted, filtered or grouped.
   */
  get rowDrag(): boolean {
    return this._rowDrag;
  }

  set rowDrag(value: boolean) {
    const old = this._rowDrag;
    this._rowDrag = !!value;
    this._syncRowColumns();
    this.requestUpdate('rowDrag', old);
  }

  /** The grid's own columns in front of the others, wide enough for the largest row number. */
  private _syncRowColumns(): void {
    // As the numbers are written: with the separators of the locale, which take room too.
    const digits = this._formatter.count(Math.max(1, this._view.rowCount)).length;
    this._userColumns.setRowColumns(
      this._rowDrag ? this._messages.text('rowDragHeader') : null,
      this._rowNumbers ? this._messages.text('rowNumberHeader') : null,
      Math.max(44, 26 + digits * 9),
    );
  }

  // ---------------------------------------------------------------- end row features slice

  // ---------------------------------------------------------------- localisation slice

  /**
   * Overrides for the texts the grid shows and announces: `{ empty: 'Keine Zeilen', … }`. Keys are
   * the message keys listed in the README; a text may contain the `{placeholders}` of its
   * default. Plural variants are keyed `key#one`, `key#few`, …. Unknown keys and values that are
   * not strings are ignored; text longer than 500 characters is cut. Reading returns the
   * overrides in effect.
   */
  get messages(): Record<string, string> {
    return this._messages.get();
  }

  set messages(value: Record<string, string>) {
    this._messages.set(value);
    this._syncRowColumns();
    // A pivot's generated headers are made of messages: it is computed again.
    if (this._pivoting.active(this._userColumns)) this._pipelineDirty = true;
    this._detail.retext();
    this._contentVersion++;
    this.requestUpdate();
    const renderer = this._renderer;
    if (!renderer) return;
    // Header cells are built once per column, with their labels: build them again, and keep the
    // focus on the active cell when its element is one of those replaced.
    const focused = (this.renderRoot as ShadowRoot).activeElement;
    const cellHadFocus = !!focused && focused.classList.contains('cell');
    renderer.resetHeader();
    this._paint();
    if (cellHadFocus) renderer.activeElement?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- end localisation slice

  // ---------------------------------------------------------------- context menu, find and notes slice

  /**
   * The cell context menu, as data. `true` (default): the built-in menu. `false`: none, the
   * browser's own menu stays. `{ items: [...] }`: built-in item ids as strings, `"separator"`,
   * custom items `{ id, label, icon?, disabled? }` and submenus `{ label, items }`. Unknown
   * entries are ignored; at most 100 items and 3 levels are used.
   */
  get contextMenu(): boolean | AeGridContextMenu {
    return this._cfn.menu.config as boolean | AeGridContextMenu;
  }

  set contextMenu(value: boolean | AeGridContextMenu) {
    const old = this.contextMenu;
    this._cfn.menu.config = value;
    this.requestUpdate('contextMenu', old);
  }

  /**
   * Open the context menu of a cell of the current view, as Shift+F10 does. False when it did not
   * open: no such cell, `contextMenu` is `false`, a listener cancelled `ae-grid-context-menu`, or
   * an open editor holds an invalid value, or the grid is not in a document. Needs a rendered
   * grid.
   */
  openContextMenu(rowIndex: number, columnId: string): boolean {
    if (!this.isConnected) return false;
    return this._cfn.menu.open(rowIndex, columnId, 'api');
  }

  /** Close the open context menu, if any. */
  closeContextMenu(): void {
    this._cfn.menu.close();
  }

  /**
   * What is being searched for: `{ query, matchCase?, wholeCell?, columns?, expandGroups? }`, or
   * `null` for nothing. Assigning starts a search over the displayed text of the visible columns
   * of the current view and highlights the matches; it does not move the active cell. The find is
   * not part of `view`.
   */
  get find(): AeGridFind | null {
    return this._cfn.finder.find;
  }

  set find(value: AeGridFind | null) {
    const old = this.find;
    this._cfn.finder.find = value;
    this.requestUpdate('find', old);
  }

  /** Make the next matching cell the active cell and scroll to it (wraps around). */
  findNext(): void {
    this._cfn.finder.step(1);
  }

  /** Make the previous matching cell the active cell and scroll to it (wraps around). */
  findPrevious(): void {
    this._cfn.finder.step(-1);
  }

  /**
   * Open the find bar, as Ctrl/⌘+F does, and move focus into it. Needs a rendered grid in a
   * document: like the other methods that open something, it does nothing on a grid that was
   * removed.
   */
  openFind(): void {
    if (!this.isConnected) return;
    this._cfn.finder.open();
  }

  /** Close the find bar and end the find; focus returns to the active cell if it was in the bar. */
  closeFind(): void {
    this._cfn.finder.close();
  }

  /**
   * Notes on cells: `[{ rowId, columnId, text, author?, time? }, …]` (default `[]`). The
   * application owns the list; with `editMode="apply"` the grid changes the array in place when
   * the user adds, edits or deletes a note. At most 100,000 notes of at most 2,000 characters
   * are used.
   */
  get notes(): AeGridNote[] {
    return this._cfn.notes.list;
  }

  set notes(value: AeGridNote[]) {
    const old = this.notes;
    this._cfn.notes.list = value;
    this.requestUpdate('notes', old);
  }

  /**
   * Show the note of a cell of the current view in its popover. False when the cell has none,
   * or the grid is not in a document.
   */
  showNote(rowIndex: number, columnId: string): boolean {
    if (!this.isConnected) return false;
    return this._cfn.notes.show(rowIndex, columnId);
  }

  /**
   * Open the note editor on a cell of the current view, as Shift+F2 does. False when it did not
   * open, as on a grid that is not in a document.
   */
  editNote(rowIndex: number, columnId: string): boolean {
    if (!this.isConnected) return false;
    return this._cfn.notes.edit(rowIndex, columnId);
  }

  /** Close the note popover or the note editor (without saving), if one is open. */
  closeNote(): void {
    this._cfn.notes.close();
  }

  // ---------------------------------------------------------------- end context menu, find and notes slice
  // ---------------------------------------------------------------- advanced filter slice

  /**
   * A filter expression over columns, as data: `{ op: 'and' | 'or', conditions: [...] }`, where an
   * entry is a condition (`{ column, kind, op, value }`, a column filter plus the column's id) or
   * a nested group (`{ op: 'and' | 'or' | 'not', conditions }`). It is combined with the column
   * filters and the quick filter by AND. Groups nest up to 5 levels and a filter has at most 200
   * entries; `null` (default) removes it. Reading returns the validated filter.
   */
  get advancedFilter(): AeGridAdvancedFilter | null {
    return this._advanced.get(this._userColumns);
  }

  set advancedFilter(value: AeGridAdvancedFilter | null) {
    this._advanced.set(value, 'api');
  }

  /**
   * Show a bar above the header with the advanced filter in words, a field for typing it as an
   * expression (`[Country] = "Norway" AND ([Total] > 100 OR NOT [Status] blank)`), an Edit button
   * that opens the builder, and a Clear button. Default `false`.
   */
  get advancedFilterBar(): boolean {
    return this._advanced.getBar();
  }

  set advancedFilterBar(value: boolean) {
    const old = this._advanced.getBar();
    this._advanced.setBar(!!value);
    this.requestUpdate('advancedFilterBar', old);
  }

  /**
   * Keep (`mode: 'include'`, default) or leave out (`mode: 'exclude'`) the rows with these ids:
   * `{ ids: [...], mode }`. The ids are `rowId` values (row indices without `rowId`), at most
   * 1,000,000, as an array or a typed array. This is the data-described form of a callback
   * filter: the page decides which rows it wants (a map selection, a search result) and names
   * them. It is combined with the other filters by AND and is not part of `view`.
   */
  get rowFilter(): AeGridRowFilter | null {
    return this._advanced.getRowFilter();
  }

  set rowFilter(value: AeGridRowFilter | null) {
    this._advanced.setRowFilter(value);
  }

  /** Open the advanced filter builder. Needs a rendered grid in a document. */
  openAdvancedFilter(): void {
    if (!this.isConnected) return;
    this._advanced.open();
  }

  /** Close the advanced filter builder without applying what it shows. */
  closeAdvancedFilter(): void {
    this._advanced.close();
  }

  // ---------------------------------------------------------------- end advanced filter slice

  // ---------------------------------------------------------------- side bar slice

  /** The side bar layer (internal/side-bar.ts). */
  private get _sideBar(): SideBarLayer {
    return (this._layers.find((layer) => layer.name === 'side-bar') ??
      absentSideBar) as SideBarLayer;
  }

  /**
   * A collapsible side bar beside the rows with tool panels: `true` (both panels, at the inline
   * end, closed), or `{ panels: ['columns', 'filters'], open: 'columns' | 'filters' | null,
   * position: 'start' | 'end' }`. `false` (default) removes it. Reading gives `false` or the
   * settings with the panel that is open now. Which panel is open is part of `view`.
   */
  get sideBar(): AeGridSideBar | boolean {
    return this._sideBar.get();
  }

  set sideBar(value: AeGridSideBar | boolean) {
    const old = this._sideBar.get();
    this._sideBar.set(value);
    this.requestUpdate('sideBar', old);
  }

  // ---------------------------------------------------------------- end side bar slice

  // ---------------------------------------------------------------- quick slice: pagination

  private _pagingLayer: PaginationLayer | null = null;
  /** The page the scroll position was last set for; 0 without pagination. */
  private _pageShown = 0;
  /**
   * A page that fits the height (`pageSize: 'auto'`) is fitted again, inside the same paint,
   * when sizing the rows changed the height it was fitted to: how deep that is, and the
   * smallest size it gave.
   */
  private _fitPass = 0;
  private _fitLeast = Infinity;
  private _refits = 0;

  /** The pagination layer (internal/pagination.ts). */
  private get _paging(): PaginationLayer {
    if (!this._pagingLayer) {
      const paging = (this._layers.find((layer) => layer.name === 'pagination') ??
        absentPagination) as PaginationLayer;
      this._pagingLayer = paging;
      // Pages of server-side rows are the server's: the remote layer keeps them, and this layer
      // shows them and speaks for both.
      paging.setSource(this._remote.paging);
      this._remote.onPage = (source) => paging.sourceChanged(source);
    }
    return this._pagingLayer;
  }

  /**
   * Show the rows one page at a time, with a pager under them: `true` (100 rows a page), or
   * `{ pageSize: 50 | 'auto', page: 1, pageSizes: [25, 50, 100] | false, pager: true,
   * keepGroups: true }`. `false` (default) shows all rows. With local rows, sorting, filtering,
   * grouping, selection and cell ranges work on all rows and the page is a part of their result.
   * With server-side rows (`remote`) the server sends one page (`page` and `pageSize` in
   * `ae-grid-rows-request`; a size of at most 1000) and the view holds the rows of that page.
   * Reading gives `false` or the settings with the page on display. The page, and a size chosen
   * in the pager, are part of `view`. Assigning an equal setting again changes nothing.
   */
  get pagination(): AeGridPagination | boolean {
    return this._paging.get();
  }

  set pagination(value: AeGridPagination | boolean) {
    const old = this._paging.get();
    if (!this._paging.set(value)) return;
    // Server-side rows come in pages then, and are asked for again.
    if (this._remote.config && this._remote.setPaging(this._paging.forServer(), true)) {
      this._setSource();
    }
    this.requestUpdate('pagination', old);
  }

  /**
   * What is on display while `pagination` is on: `{ page, pageCount, pageSize, rowCount, from,
   * to, firstRow, lastRow }`; `null` while it is off. `pageCount` and `rowCount` are `null`
   * while a server has not said how many rows there are.
   */
  getPage(): AeGridPageInfo | null {
    this._resolveModels();
    return this._paging.info();
  }

  /**
   * Turn to a page: its number (counted from 1; clamped to the pages there are), or `"first"`,
   * `"previous"`, `"next"`, `"last"`. Returns whether another page is on display now.
   */
  goToPage(page: number | 'first' | 'previous' | 'next' | 'last'): boolean {
    this._resolveModels();
    return this._paging.goTo(page, 'api');
  }

  /** With pages, the active row is on the page shown; see `PaginationLayer.place`. */
  private _pageActive(follow: boolean): void {
    const at = this._paging.place(this._view, this._activeRow, follow);
    if (at === this._activeRow) return;
    this._activeRow = at;
    this._activeSource = at >= 0 ? this._view.sourceAt(at) : -1;
  }

  // ---------------------------------------------------------------- end quick slice: pagination

  // ---------------------------------------------------------------- quick slice: rows between grids

  /**
   * Take rows that are dragged here: from the row drag handles of another grid of the page
   * (pointer, touch, or Alt+ArrowRight there), or from any drop that carries rows as JSON. A
   * drop fires a cancelable `ae-grid-row-drop`; with `editMode="apply"` and `data` as an array of
   * row objects the grid then puts copies of the rows into `data`. Default `false`.
   */
  get rowDrop(): boolean {
    return (
      (this._layers.find((layer) => layer.name === 'row-transfer') ??
        absentRowTransfer) as RowTransferLayer
    ).get();
  }

  set rowDrop(value: boolean) {
    const layer = (this._layers.find((entry) => entry.name === 'row-transfer') ??
      absentRowTransfer) as RowTransferLayer;
    const old = layer.get();
    layer.set(!!value);
    this.requestUpdate('rowDrop', old);
  }

  // ---------------------------------------------------------------- end quick slice: rows between grids

  // ---------------------------------------------------------------- charts slice

  /** The charts layer (internal/charts.ts). */
  private get _charts(): ChartsLayer {
    return (this._layers.find((layer) => layer.name === 'charts') ?? absentCharts) as ChartsLayer;
  }

  /**
   * The charts of the grid, as data: `[{ id, type, category, series, aggregate, stack, rows,
   * placement, ... }]`, at most 8. Assigning replaces them all; `[]` removes them. Part of `view`.
   * Read back, a chart has its `id` and the keys that differ from their defaults, and no others
   * (a column chart has no `type`).
   */
  get charts(): AeGridChart[] {
    return this._charts.get();
  }

  set charts(value: AeGridChart[]) {
    const old = this._charts.get();
    this._charts.set(value, 'api');
    this.requestUpdate('charts', old);
  }

  /**
   * Add a chart and return its id, or null when there is nothing to chart. What `chart` leaves
   * out comes from the selected cell ranges: their rows, the first column that is not a number
   * column as the category, and their number columns as the series; without a range, from every
   * row and the visible columns. While a pivot is on display the chart is of the pivot.
   */
  createChart(chart?: AeGridChart): string | null {
    return this._charts.create(chart, 'api');
  }

  /** Change keys of a chart (`null` returns a key to its default). False when nothing changed. */
  updateChart(id: string, changes: AeGridChart): boolean {
    return this._charts.update(id, changes, 'api');
  }

  /** Remove a chart. False when there is none with that id. */
  removeChart(id: string): boolean {
    return this._charts.remove(id, 'api');
  }

  /**
   * What a chart shows: its categories and, per series, one value per category, with the counts
   * that say whether the chart was cut. Resolves when the chart has been computed for the
   * current rows; null for an unknown id.
   */
  getChartData(id: string): Promise<AeGridChartData | null> {
    return this._charts.data(id);
  }

  /**
   * A chart as a file: `{ format: 'svg' | 'png', downloadFileName?, scale? }`. The SVG stands on
   * its own (title, legend, resolved colours, no scripts). Resolves to the Blob, or null for an
   * unknown id.
   */
  exportChart(id: string, options?: AeGridChartExportOptions): Promise<Blob | null> {
    return this._charts.export(id, options);
  }

  /** Move focus to a chart's plot. False when the chart is not on display yet. */
  focusChart(id: string): boolean {
    return this._charts.focus(id);
  }

  // ---------------------------------------------------------------- end charts slice

  // ---------------------------------------------------------------- components slice

  /** The components layer (internal/components-layer.ts). */
  private get _componentsLayer(): ComponentsLayer {
    return (this._layers.find((layer) => layer.name === 'components') ??
      absentComponents) as ComponentsLayer;
  }

  private _allowed(kind: ComponentKind): boolean {
    return gridComponents(this).allowed(kind);
  }

  private _allow(kind: ComponentKind, property: string, value: unknown): void {
    const components = gridComponents(this);
    const old = components.allowed(kind);
    // Strictly `true`, as `allowCustomCells`: a string or a number from a description is not it.
    components.allow(kind, value === true);
    this.requestUpdate(property, old);
  }

  /**
   * Register a cell editor under a name, for columns with `editor: { kind: 'custom', name }`.
   * This is code, not data: `{ create(context), value(context, state), update?, destroy?,
   * focus? }`. It only runs in grids whose `allowCustomEditors` is `true`. `null` removes the
   * name. The rules of `registerCellRenderer`: 1 to 100 characters, at most 200 names.
   */
  static registerCellEditor(name: string, editor: AeGridEditorComponent | null): boolean {
    return registerComponent('editor', name, editor);
  }

  /** Register the filter panel of columns with `filterPanel: { kind: 'custom', name }`. */
  static registerFilter(
    name: string,
    filter: AeGridComponent<AeGridFilterContext> | null,
  ): boolean {
    return registerComponent('filter', name, filter);
  }

  /** Register the header content of columns with `headerCell: { kind: 'custom', name }`. */
  static registerHeader(
    name: string,
    header: AeGridComponent<AeGridHeaderContext> | null,
  ): boolean {
    return registerComponent('header', name, header);
  }

  /** Register a tool panel for `sideBar.panels` entries `{ kind: 'custom', name }`. */
  static registerToolPanel(
    name: string,
    panel: AeGridComponent<AeGridToolPanelContext> | null,
  ): boolean {
    return registerComponent('toolPanel', name, panel);
  }

  /** Register an item of the status bar for `statusItems` entries `{ kind: 'custom', name }`. */
  static registerStatusItem(
    name: string,
    item: AeGridComponent<AeGridStatusItemContext> | null,
  ): boolean {
    return registerComponent('statusItem', name, item);
  }

  /** Register the content of context menu items with `content: { kind: 'custom', name }`. */
  static registerMenuItem(
    name: string,
    item: AeGridComponent<AeGridMenuItemContext> | null,
  ): boolean {
    return registerComponent('menuItem', name, item);
  }

  /** Register an overlay for `overlays: { loading, empty }` entries `{ kind: 'custom', name }`. */
  static registerOverlay(
    name: string,
    overlay: AeGridComponent<AeGridOverlayContext> | null,
  ): boolean {
    return registerComponent('overlay', name, overlay);
  }

  /**
   * Whether columns with `editor: { kind: 'custom', name }` open their registered editor. Off by
   * default, and a property only (like the six that follow): a description alone (columns, a
   * saved view, a generated document) names a component and can never run its code.
   */
  get allowCustomEditors(): boolean {
    return this._allowed('editor');
  }

  set allowCustomEditors(value: boolean) {
    this._allow('editor', 'allowCustomEditors', value);
  }

  /** Whether columns with `filterPanel: { kind: 'custom', name }` show their registered filter panel. */
  get allowCustomFilters(): boolean {
    return this._allowed('filter');
  }

  set allowCustomFilters(value: boolean) {
    this._allow('filter', 'allowCustomFilters', value);
  }

  /** Whether columns with `headerCell: { kind: 'custom', name }` show their registered header content. */
  get allowCustomHeaders(): boolean {
    return this._allowed('header');
  }

  set allowCustomHeaders(value: boolean) {
    this._allow('header', 'allowCustomHeaders', value);
  }

  /** Whether the side bar shows the registered tool panels its `panels` name. */
  get allowCustomToolPanels(): boolean {
    return this._allowed('toolPanel');
  }

  set allowCustomToolPanels(value: boolean) {
    this._allow('toolPanel', 'allowCustomToolPanels', value);
  }

  /** Whether the status bar shows the registered items `statusItems` names. */
  get allowCustomStatusItems(): boolean {
    return this._allowed('statusItem');
  }

  set allowCustomStatusItems(value: boolean) {
    this._allow('statusItem', 'allowCustomStatusItems', value);
  }

  /** Whether context menu items with `content: { kind: 'custom', name }` show their registered content. */
  get allowCustomMenuItems(): boolean {
    return this._allowed('menuItem');
  }

  set allowCustomMenuItems(value: boolean) {
    this._allow('menuItem', 'allowCustomMenuItems', value);
  }

  /** Whether the registered overlays `overlays` names replace the loading and the empty state. */
  get allowCustomOverlays(): boolean {
    return this._allowed('overlay');
  }

  set allowCustomOverlays(value: boolean) {
    this._allow('overlay', 'allowCustomOverlays', value);
  }

  /**
   * Custom items of the status bar (shown while `statusBar` is on), as data: up to 20 entries
   * `{ kind: 'custom', name, params?, align? }` naming items registered with
   * `AeGrid.registerStatusItem`. `align` is `'start'` (before the row counts) or `'end'`.
   */
  get statusItems(): AeGridStatusItem[] {
    return this._componentsLayer.statusItems as AeGridStatusItem[];
  }

  set statusItems(value: AeGridStatusItem[]) {
    const old = this._componentsLayer.statusItems;
    this._componentsLayer.statusItems = value;
    this.requestUpdate('statusItems', old);
  }

  /**
   * Components for the loading and the empty state, as data: `{ loading?, empty? }`, each
   * `{ kind: 'custom', name, params? }` naming an overlay registered with
   * `AeGrid.registerOverlay`. Without one (or while it may not run) the `loading` and `empty`
   * slots and their default texts show.
   */
  get overlays(): AeGridOverlays {
    return this._componentsLayer.overlays as AeGridOverlays;
  }

  set overlays(value: AeGridOverlays) {
    const old = this._componentsLayer.overlays;
    this._componentsLayer.overlays = value;
    this.requestUpdate('overlays', old);
  }

  // ---------------------------------------------------------------- end components slice

  // ---------------------------------------------------------------- calculated columns slice

  /** The calculated columns layer (internal/formulas.ts). */
  private get _formulas(): FormulasLayer {
    return (this._layers.find((layer) => layer.name === 'formulas') ??
      absentFormulas) as FormulasLayer;
  }

  /**
   * The calculated columns (`column.formula`) that cannot be computed, one entry per column:
   * `{ columnId, code, message, position? }`. Empty when every formula is fine. The
   * `ae-grid-formula-issues` event fires when the list changes.
   */
  get formulaIssues(): AeGridFormulaIssue[] {
    return this._formulas.issues(this._columns);
  }

  // ---------------------------------------------------------------- end calculated columns slice

  /**
   * Number of rows in `data`, whatever is shown of them (filters, groups, a tree, a pivot and
   * pages do not change it). With `remote`: the data rows of the server's result as far as the
   * server has said, under the filters that are set; never group rows or rows on display only.
   */
  get totalRowCount(): number {
    return this._source.resultRowCount?.() ?? this._source.rowCount;
  }

  /** The cell that has (or will receive) focus. `rowIndex` -1 is the header row. */
  get activeCell(): AeGridCellPosition | null {
    this._validateActive();
    if (this._activeColId === null) return null;
    return {
      rowIndex: this._activeRow,
      rowId: this._activeRow >= 0 ? this._rowIdAt(this._activeRow) : null,
      columnId: this._activeColId,
    };
  }

  // ---------------------------------------------------------------- public methods

  /**
   * The complete view as JSON. With `{ selection: true }` it also contains the selected row ids.
   */
  getView(options?: { selection?: boolean; ranges?: boolean }): AeGridView {
    this._resolveModels();
    const view: AeGridView = {
      sort: this._sortAll.map((item) => ({ ...item })),
      filters: JSON.parse(JSON.stringify(this._filters)) as AeGridFilters,
      quickFilter: this._quickFilter,
      ...this._columns.getState(),
    };
    if (options && options.selection) view.selection = this.selectedRowIds;
    if (options && options.ranges) view.ranges = this.ranges;
    // Aggregates slice
    const aggregates = this._userColumns.getAggregates();
    if (Object.keys(aggregates).length > 0) view.aggregates = aggregates;
    // Grouping slice: layers add their own keys (only when they differ from the default view).
    for (const layer of this._layers) Object.assign(view, layer.viewState?.(this._userColumns));
    // Server slice: a later layer takes a key back by setting it to undefined.
    if (view.expansion === undefined) delete view.expansion;
    return view;
  }

  /**
   * Resolves when pending sorting, filtering and rendering have finished and the DOM shows the
   * current state. That includes the choices of an open dropdown editor whose list is still
   * being filtered, and the size the grid has now: the rows and the page size that fit a height
   * that was changed just before the call.
   */
  async whenIdle(): Promise<void> {
    // The browser reports a new size before it draws the next frame; until then the grid shows
    // the rows of the old one. A few times at most: a scrollbar that comes and goes with the
    // last row must not keep this going.
    let sized = 0;
    let resized = false;
    do {
      await this.updateComplete;
      if (this._pending) await this._pending;
      // Calculated columns that are computed in the background are part of being idle.
      const calculating = this._pipeline.calcSettled;
      if (calculating) await calculating;
      if (this._passes.size > 0) await Promise.all(this._passes);
      // Charts slice: a chart that is being loaded, computed or drawn.
      const charts = this._charts.settled();
      if (charts) await charts;
      resized = sized < 3 && this._takeSize();
      if (resized) sized++;
    } while (
      resized ||
      this._pending ||
      this.isUpdatePending ||
      this._pipeline.calcPending ||
      this._passes.size > 0 ||
      this._charts.settled()
    );
    // A scroll position set from outside is rendered now rather than at the next scroll event.
    if (this._renderer) this._onScroll();
  }

  /** The element that scrolls in both directions (also reachable as `::part(viewport)`). */
  get scrollElement(): HTMLElement | null {
    return this._viewport ?? null;
  }

  /**
   * The rendered element of a cell, or null when it is outside the rendered window.
   * `rowIndex` is an index in the current view; -1 addresses the header row.
   */
  getCellElement(rowIndex: number, columnId: string): HTMLElement | null {
    // Cell spanning slice: a position a spanning cell covers is that cell.
    return this._cellAt(rowIndex, columnId);
  }

  // ---------------------------------------------------------------- cell spanning slice

  /** The element of the cell that covers a position: the position's own unless a spanning cell covers it. */
  private _cellAt(row: number, colId: string): HTMLElement | null {
    const renderer = this._renderer;
    if (!renderer) return null;
    const spans = this._spans;
    if (spans && row >= 0 && spans.active) {
      const layout = this._columns.layout;
      const laid = layout.byId.get(colId);
      if (laid) {
        const rect = spans.cellAt(row, laid.index, this._spanRect);
        if (rect.top !== row || rect.left !== laid.index) {
          return renderer.cellElement(rect.top, layout.cols[rect.left].col.id);
        }
      }
    }
    return renderer.cellElement(row, colId);
  }

  /**
   * The cell that covers a position of the view: `{ rowIndex, columnId, rowSpan, columnSpan }`,
   * where `rowIndex` and `columnId` name the cell's first row and first column. A cell that is
   * not merged answers with itself and spans of 1. Null for a row or column that is not shown.
   * See `column.rowSpan` and `column.colSpan`.
   */
  getCellSpan(rowIndex: number, columnId: string): AeGridCellSpan | null {
    const layout = this._columns.layout;
    const laid = typeof columnId === 'string' ? layout.byId.get(columnId) : undefined;
    if (!laid || !Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this._view.rowCount) {
      return null;
    }
    const spans = this._spans;
    if (!spans || !spans.active) return { rowIndex, columnId, rowSpan: 1, columnSpan: 1 };
    const rect = spans.cellAt(rowIndex, laid.index);
    return {
      rowIndex: rect.top,
      columnId: layout.cols[rect.left].col.id,
      rowSpan: rect.bottom - rect.top + 1,
      columnSpan: rect.right - rect.left + 1,
    };
  }

  // ---------------------------------------------------------------- end cell spanning slice

  /** Index in the current view of the row with this id, or -1 when it is filtered out or unknown. */
  indexOfRow(rowId: AeGridRowId): number {
    if (typeof rowId !== 'string' && typeof rowId !== 'number') return -1;
    return this._view.viewIndexOf(this._shown.indexOfId(rowId));
  }

  /** Scroll so that the row at `rowIndex` (index in the current view) is visible. */
  scrollToRow(rowIndex: number): void {
    if (!this._renderer || !Number.isFinite(rowIndex) || this._view.rowCount === 0) return;
    // Quick slice: a row on another page brings its page.
    this._paging.follow(this._view, Math.floor(rowIndex));
    this._syncGeometry();
    this._revealRow(Math.min(this._view.rowCount - 1, Math.max(0, Math.floor(rowIndex))));
    this._paint();
  }

  /** Scroll so that the column is visible. */
  scrollToColumn(columnId: string): void {
    const laid = this._columns.layout.byId.get(columnId);
    if (!this._renderer || !laid) return;
    this._revealColumn(laid);
    this._paint();
  }

  /**
   * Make a cell the active cell, scroll it into view and move focus to it.
   * `rowIndex` is an index in the current view; -1 (or anything below 0) addresses the row of
   * column headers. Header group cells above it are reached from there with ArrowUp.
   */
  focusCell(rowIndex: number, columnId: string): void {
    const laid = this._columns.layout.byId.get(columnId);
    if (!laid || !Number.isFinite(rowIndex)) return;
    const count = this._view.rowCount;
    const row =
      rowIndex < 0 || count === 0 ? HEADER_ROW : Math.min(count - 1, Math.floor(rowIndex));
    this._setActive(row, laid.col.id, true);
  }

  /** Move focus to the active cell. */
  focus(options?: FocusOptions): void {
    if (!this._renderer) {
      super.focus(options);
      return;
    }
    // Reveal with the grid's own scrolling; the browser's would not know about scroll scaling.
    this._revealActive();
    this._paint();
    const el = this._renderer.activeElement;
    this._revealOnFocus = false;
    if (el) el.focus({ ...options, preventScroll: true });
    else super.focus(options);
    this._revealOnFocus = true;
  }

  /** Select every row of the current view (`selectionMode="multiple"`). */
  selectAll(): void {
    if (this._selectionMode !== 'multiple') return;
    const all = this._dataView;
    if (this._selection.setRange(all, 0, all.rowCount - 1, true)) {
      this._selectionChanged(null, true, 'api');
    }
  }

  /** Deselect every row. */
  clearSelection(): void {
    this._pendingSelection = null;
    if (this._selection.clear()) this._selectionChanged(null, false, 'api');
  }

  /** Row ids of the current view from `start` (inclusive) to `end` (exclusive), in view order. */
  getRowIds(start = 0, end = this._view.rowCount): AeGridRowId[] {
    const out: AeGridRowId[] = [];
    const last = Math.min(this._view.rowCount, Math.floor(end));
    const first = Math.max(0, Math.floor(start));
    // Server-side rows slice: only loaded rows have ids, and only they are walked.
    const spans = this._view.loadedSpans?.(first, last - 1) ?? [[first, last - 1]];
    for (const [from, to] of spans) {
      for (let i = from; i <= to; i++) {
        // Grouping slice: group and total rows have no id and are left out.
        const id = this._rowIdAt(i);
        if (id !== null) out.push(id);
      }
    }
    return out;
  }

  /**
   * The row at a display index. A data row: its id and its data (the original object for row
   * data). A group row: `{ kind: 'group', group: { column, key, path, text, level, count,
   * childCount, expanded, aggregates } }`. The grand-total row: `{ kind: 'total', count, aggregates }`.
   */
  getRow(rowIndex: number): AeGridRowInfo | null {
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this._view.rowCount) return null;
    const source = this._view.sourceAt(rowIndex);
    if (source < 0) {
      // Server slice: so do the groups and the total row a server delivered.
      const served = this._remote.describeRow(rowIndex, (value, col) =>
        this._formatter.text(value, col),
      );
      if (served) return served;
      // Grouping slice: group rows and the total row describe themselves.
      return this._grouping.describeRow(rowIndex, {
        format: (value, col) => this._formatter.text(value, col),
      });
    }
    const info: AeGridRowInfo = {
      rowId: this._shown.rowId(source),
      data: this._shown.row(source),
    };
    // Grouping slice: with tree data, a row also reports where it is in the tree.
    const tree = this._remote.treeInfo(rowIndex) ?? this._grouping.treeInfo(rowIndex);
    if (tree) info.tree = tree;
    // Pivot slice: a row of a pivot reports its row group.
    const pivot = this._pivoting.shown
      ? (this._remote.pivotInfo(rowIndex) ?? this._pivoting.describeRow(source))
      : null;
    if (pivot) info.pivot = pivot;
    return info;
  }

  /** Set a column's width in CSS pixels (clamped to the column's limits). */
  setColumnWidth(columnId: string, width: number): void {
    this._resizeColumn(columnId, width, 'api');
  }

  // ---------------------------------------------------------------- column menus slice

  /** Extra header height reserved by a layer (floating filters), in CSS pixels. */
  private _headerExtra = 0;
  private _columnOpsHost: ColumnOpsHost | null = null;

  /** What the column operations need of the grid; usable before the first render. */
  private get _columnOps(): ColumnOpsHost {
    // oxlint-disable-next-line typescript/no-this-alias
    const grid = this;
    this._columnOpsHost ??= {
      get layout() {
        return grid._columns.layout;
      },
      columnState: () => grid._columns.getState(),
      setColumnState: (state, source) => grid._setColumnState(state, source),
      emit: (name, detail) => grid._emit(name, detail),
    };
    return this._columnOpsHost;
  }

  private _setColumnState(state: Partial<ColumnState>, source: AeGridChangeSource): void {
    // Order, pins and visibility change here, never widths: a fit in force stays in force
    // (and is repeated for the columns that are shown now).
    this._columns.setState({ ...this._columns.getState(), ...state }, !('columnWidths' in state));
    this._viewFlag = { reason: 'column-state', source };
    this.requestUpdate();
  }

  /**
   * Move a column to `toIndex`, a zero-based position in `view.columnOrder` (the order of all
   * columns, hidden ones included; pinned regions are applied on top of it). Out-of-range indices
   * are clamped; unknown ids are ignored.
   */
  moveColumn(columnId: string, toIndex: number): void {
    moveColumnTo(this._columnOps, columnId, toIndex, 'api');
  }

  /** Show or hide a column. The last visible column cannot be hidden. */
  setColumnVisible(columnId: string, visible: boolean): void {
    setColumnsHidden(this._columnOps, [columnId], visible === false, 'api');
  }

  /** Pin a column to the inline-start (`"left"`) or inline-end (`"right"`) edge; `null` unpins. */
  setColumnPin(columnId: string, pin: 'left' | 'right' | null): void {
    setColumnPinned(this._columnOps, columnId, pin, 'api');
  }

  /**
   * Fit column widths to the header text and the currently rendered rows, within each column's
   * `minWidth` and `maxWidth` and at most 800 px. Without ids, all visible columns are sized.
   * Needs a rendered grid.
   */
  autoSizeColumns(columnIds?: string[]): void {
    columnUi(this)?.autoSize(columnIds, 'api');
  }

  /**
   * Fit the visible unpinned columns to the width of the viewport: each keeps its share of their
   * combined width, within its `minWidth` and `maxWidth`. The fitted widths are ordinary widths
   * (`ae-grid-column-resize` fires for each column that changed, and they are in
   * `view.columnWidths`). The grid keeps fitting when its size changes, until a width is set some
   * other way (dragging, `setColumnWidth()`, `autoSizeColumns()`, a view, new columns). Needs a
   * rendered grid.
   */
  sizeColumnsToFit(): void {
    if (this._renderer) this._measure();
    if (!this._canFit()) {
      // Nothing to fit yet (no render, no columns, no width): the request is kept for the
      // first paint that has all three.
      this._fitPending = true;
      this.requestUpdate();
      return;
    }
    this._fitPending = false;
    const changed = this._columns.fit();
    if (changed.length === 0) return;
    this._paint();
    this._reportFit(changed);
  }

  /** A `sizeColumnsToFit()` that could not be done when it was asked for. */
  private _fitPending = false;

  private _canFit(): boolean {
    return (
      this._renderer !== null &&
      this._viewportWidth > 0 &&
      this._columns.layout.center.some((laid) => !laid.col.special)
    );
  }

  private _reportFit(changed: Array<{ id: string; width: number }>): void {
    for (const { id, width } of changed) {
      this._emit<AeGridColumnResizeEventDetail>('ae-grid-column-resize', {
        columnId: id,
        width,
        source: 'api',
      });
    }
    this._viewFlag = { reason: 'column-resize', source: 'api' };
    this.requestUpdate();
  }

  /**
   * Before a paint: do a fit that was asked for early, and repeat a fit in force when the room
   * for the fitted columns changed (the grid's own columns, pins, hidden columns).
   */
  private _syncFit(): void {
    if (this._fitPending) {
      if (!this._canFit()) return;
      this._fitPending = false;
      const changed = this._columns.fit();
      // After the paint that is under way: a listener may call back into the grid.
      if (changed.length > 0) queueMicrotask(() => this._reportFit(changed));
    } else if (this._columns.refit()) {
      // Reported after the paint that is under way.
      queueMicrotask(() => {
        this._viewFlag = { reason: 'column-resize', source: 'api' };
        this.requestUpdate();
      });
    }
  }

  /** Return column order, widths, pins and visibility to what the column definitions say. */
  resetColumns(): void {
    resetColumnState(this._columnOps, 'api');
  }

  /** Open the menu of a column, anchored to its header. Needs a rendered grid in a document. */
  openColumnMenu(columnId: string): void {
    if (!this.isConnected) return;
    columnUi(this)?.openMenu(columnId);
  }

  /**
   * Open the filter panel of a column, anchored to its header. Needs a rendered grid in a
   * document.
   */
  openColumnFilter(columnId: string): void {
    if (!this.isConnected) return;
    columnUi(this)?.openFilter(columnId);
  }

  /**
   * Open the column chooser: a searchable list of all columns with a checkbox each. Needs a
   * rendered grid in a document.
   */
  openColumnChooser(): void {
    if (!this.isConnected) return;
    columnUi(this)?.openChooser();
  }

  /** Close the open column menu, filter panel or column chooser, if any. */
  closePopups(): void {
    columnUi(this)?.close();
  }

  // ---------------------------------------------------------------- range selection, clipboard, export

  /** The ranges layer (internal/ranges.ts) implements everything in this section. */
  private get _ranges(): RangesApi {
    return (this._layers.find((layer) => layer.name === 'ranges') ??
      absentRanges) as unknown as RangesApi;
  }

  /** The ranges layer once the grid is rendered and idle. */
  private async _rangesReady(): Promise<RangesApi> {
    if (!this._renderer && !this.isConnected) {
      throw new Error('[ae-grid] connect the grid to a document before copying or exporting');
    }
    await this.whenIdle();
    return this._ranges;
  }

  /**
   * `range` (default): Shift with the navigation keys, Shift+click, dragging and Ctrl/⌘+A select
   * rectangles of cells. `none`: no ranges from the keyboard or the pointer.
   */
  get cellSelection(): 'range' | 'none' {
    return this._ranges.mode;
  }

  set cellSelection(value: 'range' | 'none') {
    const old = this._ranges.mode;
    this._ranges.mode = value;
    this.requestUpdate('cellSelection', old);
  }

  /**
   * The selected cell ranges: `{ startRow, endRow, startColumn, endColumn }` with view row indices
   * and column ids, both ends inclusive. Assigning replaces them; `[]` clears.
   */
  get ranges(): AeGridResolvedRange[] {
    return this._ranges.getRanges();
  }

  set ranges(value: AeGridRange[]) {
    this._ranges.setRanges(value, 'api');
  }

  /** Defaults for Ctrl/⌘+C and `copy()`: `{ values, headers, html, guardFormulas }`. */
  get clipboardOptions(): AeGridCopyOptions {
    return this._ranges.clipboardOptions;
  }

  set clipboardOptions(value: AeGridCopyOptions) {
    this._ranges.clipboardOptions = value;
  }

  /**
   * Copy the selected ranges (or the active cell) to the clipboard as tab-separated text and an
   * HTML table. Call it from a user gesture such as a click. The result always has the text;
   * `written` is false when the browser refused access to the clipboard.
   */
  copy(options?: AeGridCopyOptions): Promise<AeGridCopyResult> {
    // When nothing is pending, start at once: clipboard access must begin inside the gesture.
    if (this._renderer && !this._pending && !this.isUpdatePending) {
      return this._ranges.copy(options);
    }
    return this._rangesReady().then((ranges) => ranges.copy(options));
  }

  /**
   * Cut the selected ranges (or the active cell), as Ctrl/⌘+X does: copy them like `copy()`, then
   * empty the cells the user may edit the way Delete does (each change is asked for with
   * `ae-grid-cell-edit`; with `editMode="apply"` the grid writes them as one undo step). Cells
   * that are read-only or must have a value are left and counted in the result. Nothing is
   * cleared when the clipboard refused the copy. Fires `ae-grid-copy` and `ae-grid-cut`.
   */
  cut(options?: AeGridCopyOptions): Promise<AeGridCutResult> {
    if (this._renderer && !this._pending && !this.isUpdatePending) {
      return this._ranges.cut(options);
    }
    return this._rangesReady().then((ranges) => ranges.cut(options));
  }

  /**
   * Paste tab-separated (or quoted comma-separated) text at the current range or the active cell,
   * as Ctrl/⌘+V does. Fires `ae-grid-paste` and returns its detail. With `editMode="apply"` the
   * grid then writes the changes as one undo step (`detail.applied`); otherwise it changes no data.
   * Returns null when there is nothing to paste or nowhere to paste it.
   */
  paste(text: string, options?: AeGridPasteOptions): AeGridPasteEventDetail | null {
    return this._ranges.paste(text, options);
  }

  /**
   * Write the current view (filtered and sorted rows, visible columns in order) or the selected
   * ranges as CSV (RFC 4180). Runs in slices, so a million rows do not freeze the page.
   */
  async exportCsv(options?: AeGridCsvExportOptions): Promise<Blob> {
    return (await this._rangesReady()).exportCsv(options);
  }

  /**
   * Write the current view or the selected ranges as an XLSX workbook with typed cells. Runs in
   * slices; at most 1,048,575 data rows fit in a sheet.
   */
  async exportXlsx(options?: AeGridXlsxExportOptions): Promise<Blob> {
    return (await this._rangesReady()).exportXlsx(options);
  }

  /**
   * PDF export slice: write the current view or the selected ranges as a PDF with real,
   * searchable text: the header row on every page, page numbers, columns fitted to the paper.
   * Runs in slices like the other exports; at most 2,000 pages unless
   * `maxPages` asks for more (up to 50,000). Without `options.font` the file
   * uses the standard Helvetica fonts, which hold the characters of Windows-1252 (Western
   * European Latin); any other character is written as `?` and counted in `ae-grid-export`
   * (`replacedCharacters`). With `options.font` (the bytes of a TrueType font the page loaded;
   * code of the page only) the glyphs in use are embedded and Cyrillic, Greek, CJK and extended
   * Latin text is written and can be searched; scripts that need shaping are written one glyph
   * each and counted (`unshapedCharacters`). The file is tagged (a table of header and data
   * cells) for exports of up to 200,000 cells, or with `options.tagged`.
   */
  async exportPdf(options?: AeGridPdfExportOptions): Promise<Blob> {
    return (await this._rangesReady()).exportPdf(options);
  }

  // --- cell editing

  /**
   * Write values into `data` in place: `[{ rowId, columnId, value }, …]`. Values are written as
   * given, whatever the column's `editable` and editor rules say; nothing is dispatched. The call
   * is one undo step. Returns how many cells changed and which edits were refused. Before the
   * first render the call is queued and returns `{ applied: 0, rejected: [] }`.
   */
  applyEdits(edits: AeGridEdit[]): AeGridApplyEditsResult {
    return this._editing ? this._editing.apply(edits) : { applied: 0, rejected: [] };
  }

  /** Revert the latest write the grid made (an applied edit or an `applyEdits()` call). */
  undo(): boolean {
    return this._editing ? this._editing.undo(false) : false;
  }

  /** Repeat the write that `undo()` reverted last. */
  redo(): boolean {
    return this._editing ? this._editing.redo(false) : false;
  }

  /**
   * Open the editor on a cell of the current view, as Enter does. False when the cell cannot be
   * edited or an open editor holds an invalid value.
   */
  startEditing(rowIndex: number, columnId: string): boolean {
    if (!this._editing) return false;
    // Cell spanning slice: the editor opens on the cell that covers the position.
    const cell = this._spans && this._spans.active ? this.getCellSpan(rowIndex, columnId) : null;
    return cell
      ? this._editing.start(cell.rowIndex, cell.columnId)
      : this._editing.start(rowIndex, columnId);
  }

  /**
   * Close the open editor: commit its value, or discard it with `cancel`. False when the value is
   * invalid and the editor stays open.
   */
  stopEditing(cancel = false): boolean {
    return this._editing ? this._editing.stop(cancel === true) : true;
  }

  // ---------------------------------------------------------------- models

  /** Id of the data row at a display index; null for rows that are not data rows (grouping slice). */
  private _rowIdAt(viewIndex: number): AeGridRowId | null {
    const source = this._view.sourceAt(viewIndex);
    return source >= 0 ? this._shown.rowId(source) : null;
  }

  private _syncSelectColumn(): void {
    this._userColumns.setSelectColumn(this._checkboxSelection && this._selectionMode !== 'none');
  }

  private _setSource(): void {
    const previous = this._source;
    // Pivot slice: while a pivot is on display the active row is one of its rows, not one of
    // `data`; it is found again when the pivot of the new data arrives (`_adoptView`).
    const pivoted = this._pivoting.shown !== null;
    const activeId =
      !pivoted && this._activeSource >= 0 ? previous.rowId(this._activeSource) : null;
    const held = pivoted ? null : this._heldActive;
    const heldId = held && held.source >= 0 ? previous.rowId(held.source) : null;
    const selectedIds =
      this._rowId && this._selection.count > 0 ? this._selection.ids(previous) : null;
    // Server-side rows slice: the remote layer is the source, the pipeline gets nothing to work
    // on, and rows are selected by id because most of them are not here.
    const remote = this._remote.source(this._rowId);
    // The id index of the data that is replaced stops being built; the one of the new data is
    // built in slices, from its first lookup or when the page is idle (`MemorySource` in
    // row-source.ts).
    this._memory?.release?.();
    this._memory = remote ? null : createRowSource(this._dataInput, this._rowId);
    this._memory?.prepare?.();
    // Calculated columns slice: the source also answers for columns that have a formula. Rows
    // that a server supplies are not computed here (see "Not supported together" in the README).
    this._source =
      remote ??
      shareIdLookup(this._memory as RowSource, this._formulas.wrap(this._memory as RowSource));
    this._pipeline.setSource(remote ? createRowSource([], '') : this._source);
    if (!!remote !== this._selection instanceof IdSelection) {
      this._selection = remote ? new IdSelection(() => this._source) : new SelectionModel();
    }
    this._selection.resize(this._source.rowCount);
    if (selectedIds) this._selection.setIds(this._source, selectedIds);
    if (this._pendingSelection && (this._source.rowCount > 0 || remote)) {
      // The mode may have been assigned after the selection: it decides what is kept. With
      // server-side rows the ids are kept as they are, whether their rows are loaded or not.
      const pending = this._pendingSelection;
      this._pendingSelection = null;
      if (this._selectionMode === 'none') {
        warn('selectedRowIds needs selectionMode "single" or "multiple"');
      } else {
        this._selection.setIds(
          this._source,
          this._selectionMode === 'single' ? pending.slice(0, 1) : pending,
        );
      }
    }
    this._selectionVersion++;
    if (activeId !== null) this._activeSource = this._source.indexOfId(activeId);
    if (held) held.source = heldId !== null ? this._source.indexOfId(heldId) : -1;
    const plain =
      // Server-side rows slice: the server sorts and filters; its rows are shown as they come.
      remote !== null ||
      (!this._modelsDirty &&
        this._sort.length === 0 &&
        !this._quickFilter &&
        Object.keys(this._filters).length === 0 &&
        // Grouping slice: a layer that shapes the rows has nothing to show before the pipeline ran.
        !this._layers.some((layer) => layer.shapesRows?.(this._userColumns)));
    this._pipelineView = null;
    // With sorting or filtering active there is nothing valid to show until the pipeline has run.
    this._view = plain
      ? // Server slice: the rows of a server are laid out by its store (levels, a page).
        ((remote ? this._remote.view : null) ?? new IndexView(null, this._source.rowCount))
      : new IndexView(new Uint32Array(0), 0);
    this._placeholder = !plain;
    this._contentVersion++;
    this._pipelineDirty = true;
  }

  /** Validate the requested sort and filters against the current columns. */
  private _resolveModels(): void {
    this._syncAutoColumns();
    if (!this._modelsDirty) return;
    this._modelsDirty = false;
    // Pivot slice: a sort names displayed columns (generated ones in pivot mode); filters always
    // name the application's columns and apply before pivoting.
    // The list is one for both: an entry of the side that is not on display waits, unapplied.
    const pivoting = this._pivoting.active(this._userColumns);
    const resolved = resolveSort(this._sortInput, { get: (id) => this._sortColumn(id) }, (id) =>
      pivoting
        ? this._userColumns.get(id)
        : id.startsWith(PIVOT_ID_PREFIX) && id.length <= MAX_PIVOT_ID_LENGTH
          ? { id, sortable: true }
          : undefined,
    );
    const sort = resolved.applied;
    this._sortAll = resolved.all;
    const filters = normalizeFilters(this._filtersInput, this._userColumns);
    if (!sameJson(sort, this._sort)) {
      this._sort = sort;
      this._sortIndex = new Map(sort.map((item, index) => [item.column, index]));
      this._pipelineDirty = true;
      this._contentVersion++;
    }
    if (!sameJson(filters, this._filters)) {
      this._filters = filters;
      this._pipelineDirty = true;
    }
  }

  private _applyViewInput(value: unknown): void {
    let view: Record<string, unknown> = {};
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      view = value as Record<string, unknown>;
    } else if (value !== null && value !== undefined) {
      warn('view must be an object; the default view was applied');
    }
    // Pivot slice: with a pivot in the view, its column state names generated columns that may
    // not exist yet; the pivot layer keeps it for them.
    if (!this._pivoting.holdColumnState(view, this._userColumns)) this._userColumns.setState(view);
    // Aggregates slice
    if (this._userColumns.setAggregates(view.aggregates)) this._pipelineDirty = true;
    this._sortInput = view.sort;
    this._filtersInput = view.filters;
    this._modelsDirty = true;
    const quick = normalizeQuickFilter(view.quickFilter);
    if (quick !== this._quickFilter) {
      this._quickFilter = quick;
      this._pipelineDirty = true;
    }
    if (Array.isArray(view.selection)) this.selectedRowIds = view.selection as AeGridRowId[];
    // Grouping slice: layers take their own keys of the view.
    for (const layer of this._layers) {
      if (layer.applyView?.(view)) this._pipelineDirty = true;
    }
    // Column groups slice: collapsed groups decide which columns are laid out.
    this._userColumns.refresh();
    // After the layers: the ranges of a view may name rows and columns that only exist once the
    // rest of the view (a pivot, a grouping) has been computed, and `pending` now says so.
    if (Array.isArray(view.ranges)) this.ranges = view.ranges as AeGridRange[];
    this._grouping.setPivoting(this._pivoting.active(this._userColumns), false);
    this._sortFlag = this._filterFlag = 'api';
    this._viewFlag = { reason: 'view', source: 'api' };
    this.requestUpdate();
  }

  /** A sort chosen in the grid (a header, a column menu): it replaces the applied entries. */
  private _setSort(sort: AeGridSortItem[], source: AeGridChangeSource): void {
    this._resolveModels();
    // The entries that wait for the other set of columns were not the user's to change here.
    const applied = new Set(this._sort.map((item) => item.column));
    const waiting = this._sortAll.filter((item) => !applied.has(item.column));
    const held = new Set(waiting.map((item) => item.column));
    this._sortInput = [...sort.filter((item) => !held.has(item.column)), ...waiting];
    this._modelsDirty = true;
    this._sortFlag = source;
    this.requestUpdate();
  }

  /** Header activation: none -> ascending -> descending -> none. `multi` keeps the other keys. */
  private _toggleSort(col: Col, multi: boolean): void {
    if (!col.sortable) return;
    this._resolveModels();
    const current = this._sort.find((item) => item.column === col.id);
    const next: AeGridSortItem | null = !current
      ? { column: col.id, direction: 'asc' }
      : current.direction === 'asc'
        ? { ...current, direction: 'desc' }
        : null;
    let sort: AeGridSortItem[];
    if (multi) {
      sort = current
        ? this._sort.flatMap((item) => (item === current ? (next ? [next] : []) : [item]))
        : [...this._sort, next as AeGridSortItem];
    } else {
      sort = next ? [next] : [];
    }
    this._setSort(sort, 'user');
  }

  /**
   * Column menus slice: distinct values of a column over the rows that pass every filter but the
   * column's own (and the quick filter), for the value list of its set filter.
   */
  private _distinct(
    col: Col,
    limit: number,
    options?: DistinctOptions,
  ): Promise<DistinctValues | null> {
    this._resolveModels();
    const filters: FilterSpec[] = [];
    for (const id of Object.keys(this._filters)) {
      const other = id === col.id ? undefined : this._userColumns.get(id);
      // (Components slice: a custom filter filters by the built-in filter it stands for.)
      if (other) filters.push({ col: other, filter: builtInFilter(this._filters[id]) });
    }
    // Quick slice: beside a condition on the same column, the list holds what the condition keeps.
    if (options?.own) filters.push({ col, filter: options.own });
    const query: PipelineQuery = {
      sort: [],
      filters,
      quickFilter: this._quickFilter,
      quickFilterCols: this._quickFilter ? this._userColumns.all.filter((c) => c.filterable) : [],
      locale: this._formatter.resolvedLocale,
    };
    return this._pipeline.distinct(col, limit, { ...options, query });
  }

  /**
   * Charts slice (cross-filtering): the grid's filters in two parts, for a chart that filters
   * the grid by its category column and still shows every category. `others` is what a run
   * asks for without that column's filter and without grouping; `own` is that filter alone.
   */
  private _chartExcept(request: ChartRequest): ChartExcept {
    this._resolveModels();
    const own: FilterSpec[] = [];
    const filters: FilterSpec[] = [];
    for (const id of Object.keys(this._filters)) {
      const col = this._userColumns.get(id);
      if (!col) continue;
      const spec = { col, filter: builtInFilter(this._filters[id]) };
      if (id === request.category.id) own.push(spec);
      else filters.push(spec);
    }
    // The order of first appearance is the order of the sorted view (a pivot's sort names its
    // own columns, not rows of the data).
    const sort: SortSpec[] = [];
    if (request.order === 'data' && !this._pivoting.shown) {
      for (const item of this._sort) {
        const col = this._sortColumn(item.column);
        if (col) sort.push({ col, direction: item.direction, nulls: item.nulls ?? 'last' });
      }
    }
    const locale = this._formatter.resolvedLocale;
    const others: PipelineQuery = {
      sort,
      filters,
      quickFilter: this._quickFilter,
      quickFilterCols: this._quickFilter
        ? this._userColumns.all.filter((col) => col.filterable)
        : [],
      locale,
    };
    if (this._emptyValues === 'sql') others.sqlEmpty = true;
    // Of the layers only the advanced filter decides which rows pass (it adds the advanced
    // filter and the row filter); a chart reads rows of the data, not groups of them.
    this._advanced.extendQuery?.(others, this._userColumns);
    const alone: PipelineQuery = {
      sort: [],
      filters: own,
      quickFilter: '',
      quickFilterCols: [],
      locale,
    };
    if (this._emptyValues === 'sql') alone.sqlEmpty = true;
    return { others, own: alone };
  }

  private _runPipeline(): void {
    const sort: SortSpec[] = [];
    for (const item of this._sort) {
      const col = this._sortColumn(item.column);
      if (col) sort.push({ col, direction: item.direction, nulls: item.nulls ?? 'last' });
    }
    const filters: FilterSpec[] = [];
    for (const id of Object.keys(this._filters)) {
      const col = this._userColumns.get(id);
      // (Components slice: a custom filter filters by the built-in filter it stands for.)
      if (col) filters.push({ col, filter: builtInFilter(this._filters[id]) });
    }
    const query: PipelineQuery = {
      sort,
      filters,
      quickFilter: this._quickFilter,
      quickFilterCols: this._quickFilter
        ? this._userColumns.all.filter((col) => col.filterable)
        : [],
      locale: this._formatter.resolvedLocale,
    };
    if (this._emptyValues === 'sql') query.sqlEmpty = true;
    // Grouping slice: layers add their part of the query.
    // Server-side rows slice: the server answers the query, so it must get the sort and the
    // filters as they were asked for. Layers that reshape the query for a local computation (a
    // pivot moves the sort into its own request) are not asked while rows are remote.
    // Server slice: the server may group, pivot or serve a tree (`remote.group`, `.pivot`, `.tree`).
    const extras = {
      columns: this._userColumns,
      group: this._grouping.group(this._userColumns),
      grandTotal: this._grouping.grandTotal,
      pivot: this._pivoting.pivot(this._userColumns),
    };
    const remote = this._remote.run(query, this._rowId, extras);
    if (remote) {
      const serves = this._remote.serves(extras);
      if (
        (extras.pivot !== null && !serves.pivot) ||
        ((extras.group.length > 0 || extras.grandTotal) && !serves.group && !serves.pivot) ||
        this._grouping.tree !== null ||
        (Object.keys(this._userColumns.getAggregates()).length > 0 && !serves.group)
      ) {
        warn(
          'pivot, group, tree, grandTotal and aggregates are computed from all rows; they are not applied while rows are remote',
        );
      }
      if (this._userColumns.all.some((col) => col.formula !== undefined)) {
        warn(
          'calculated columns (column.formula) are computed from the rows of data; while rows are remote their cells are empty (send the values with the rows instead)',
        );
      }
      this._source = remote.source;
      this._pending = null;
      this._adoptView(remote.view);
      return;
    }
    for (const layer of this._layers) layer.extendQuery?.(query, this._userColumns);
    const result = this._pipeline.run(query);
    if (!(result instanceof Promise)) {
      this._pending = null;
      this._adoptView(result);
      return;
    }
    this.setAttribute('aria-busy', 'true');
    const pending: Promise<void> = result.then((view) => {
      if (this._pending !== pending) return;
      this._pending = null;
      if (view) {
        this._adoptView(view);
        this.requestUpdate();
      }
    });
    this._pending = pending;
  }

  /** A new view arrived from the pipeline: keep the active cell on its row. */
  private _adoptView(pipelineView: RowView): void {
    let previousRow = this._activeRow;
    // The active cell was parked on the header while there was nothing to show (see
    // `_validateActive`): it goes back to its row, unless it was moved meanwhile.
    const held = this._heldActive;
    this._heldActive = null;
    this._placeholder = false;
    if (held && previousRow === HEADER_ROW) {
      previousRow = held.row;
      this._activeSource = held.source;
    }
    // Pivot slice: the rows on display can come from another source after this (entering or
    // leaving pivot mode, the pivot of new data); the active row is then found by its id.
    const shownBefore = this._shown;
    const activeId = this._activeSource >= 0 ? shownBefore.rowId(this._activeSource) : null;
    this._pipelineView = pipelineView;
    let view = pipelineView;
    for (const layer of this._layers) {
      if (layer.transformView) view = layer.transformView(view);
    }
    this._view = view;
    this._contentVersion++;
    if (this._shown !== shownBefore) {
      this._activeSource = activeId === null ? -1 : this._shown.indexOfId(activeId);
      this._selectionVersion++;
    }
    if (previousRow >= 0) {
      let row = this._activeSource >= 0 ? view.viewIndexOf(this._activeSource) : -1;
      if (row < 0) {
        // The row is gone (filtered out or removed): stay at the same position.
        row = Math.min(previousRow, view.rowCount - 1);
        this._activeSource = row >= 0 ? view.sourceAt(row) : -1;
      }
      this._activeRow = row;
      this._followActive = row !== previousRow;
    }
  }

  // ---------------------------------------------------------------- change reporting

  private _emit<T>(name: string, detail: T, cancelable = false): boolean {
    return this.dispatchEvent(
      new CustomEvent<T>(name, { detail, bubbles: true, composed: true, cancelable }),
    );
  }

  /** Report effective changes of sort, filters and view once they are applied and rendered. */
  private _flushChanges(): void {
    if (this._pending) return;
    let reason: ViewChangeReason | null = null;
    let source: AeGridChangeSource = 'api';
    // The list, not what is applied of it: switching between the table and a pivot changes
    // which entries apply, not the sort.
    const sortJson = JSON.stringify(this._sortAll);
    const appliedJson = JSON.stringify(this._sort);
    const appliedChanged = appliedJson !== this._sortAppliedBaseline;
    this._sortAppliedBaseline = appliedJson;
    if (sortJson !== this._sortBaseline) {
      this._sortBaseline = sortJson;
      reason = 'sort';
      source = this._sortFlag ?? 'api';
      this._emit<AeGridSortEventDetail>('ae-grid-sort', {
        sort: this.sort,
        rowCount: this._dataView.rowCount,
        source,
      });
      const msg = this._messages.text;
      // Announced when the order of the rows on display changed, not for an entry that waits.
      if (appliedChanged)
        announce(
          this._sort.length
            ? msg('sortedBy', {
                columns: this._sort
                  .map((item) =>
                    msg(item.direction === 'asc' ? 'sortAscending' : 'sortDescending', {
                      column: this._columns.get(item.column)?.header ?? item.column,
                    }),
                  )
                  .join(msg('listJoin')),
              })
            : msg('sortCleared'),
        );
    }
    // Advanced filter slice: the layers' filter state is part of what the event reports.
    const layerDetail: Pick<AeGridFilterEventDetail, 'advancedFilter' | 'rowFilter'> = {};
    let layerKey = '';
    for (const layer of this._layers) {
      // The filters are about the columns of the data, also while a pivot is on display.
      const state = layer.filterState?.(this._userColumns);
      if (!state) continue;
      layerKey += state.key;
      Object.assign(layerDetail, state.detail);
    }
    const filterJson = JSON.stringify([this._filters, this._quickFilter]) + layerKey;
    if (filterJson !== this._filterBaseline) {
      this._filterBaseline = filterJson;
      reason = 'filter';
      source = this._filterFlag ?? 'api';
      this._emit<AeGridFilterEventDetail>('ae-grid-filter', {
        filters: this.filters,
        quickFilter: this._quickFilter,
        rowCount: this._dataView.rowCount,
        totalRowCount: this._source.rowCount,
        source,
        ...layerDetail,
      });
      announce(
        this._messages.text('rowsShown', {
          count: this._dataView.rowCount,
          total: this._source.rowCount,
        }),
      );
    }
    if (this._viewFlag) {
      reason = this._viewFlag.reason;
      source = this._viewFlag.source;
    }
    this._sortFlag = this._filterFlag = this._viewFlag = null;
    if (reason === null && this._viewBaseline !== null) return;
    const viewJson = JSON.stringify(this.getView());
    const changed = this._viewBaseline !== null && viewJson !== this._viewBaseline;
    this._viewBaseline = viewJson;
    if (changed && reason !== null) {
      this._emit<AeGridViewChangeEventDetail>('ae-grid-view-change', {
        view: JSON.parse(viewJson) as AeGridView,
        reason,
        source,
      });
    }
  }

  // ---------------------------------------------------------------- selection

  private _setSelectedIds(ids: readonly unknown[]): void {
    const before = this._selectionSignature();
    const list = this._selectionMode === 'single' ? ids.slice(0, 1) : ids;
    if (this._selectionMode === 'none' && ids.length) {
      warn('selectedRowIds needs selectionMode "single" or "multiple"');
      return;
    }
    this._selection.setIds(this._source, list);
    const after = this._selectionSignature();
    if (before !== after) this._selectionChanged(null, this._selection.count > 0, 'api');
  }

  /** What is selected, as text: source indices, or row ids for server-side rows. */
  private _selectionSignature(): string {
    const selection = this._selection;
    if (selection instanceof IdSelection) return selection.signature();
    return selection.count ? JSON.stringify(selection.indices()) : '[]';
  }

  private _selectionChanged(
    rowId: AeGridRowId | null,
    selected: boolean,
    source: AeGridChangeSource,
  ): void {
    this._selectionVersion++;
    if (this._renderer) this._renderer.refreshSelection(this._state());
    this._emit<AeGridSelectEventDetail>('ae-grid-select', {
      rowId,
      selected,
      selectedCount: this._selection.count,
      source,
    });
  }

  /** Toggle one row, as the checkbox, Ctrl+click and Space do. */
  private _toggleRow(viewIndex: number): void {
    const source = this._view.sourceAt(viewIndex);
    if (source < 0 || this._selectionMode === 'none' || this._pivoting.shown) return;
    const select = !this._selection.has(source);
    if (select && this._selectionMode === 'single') this._selection.clear();
    this._selection.set(source, select);
    this._selection.anchor = source;
    this._selectionChanged(this._source.rowId(source), select, 'user');
  }

  /** Select from the anchor row to `viewIndex` (Shift+click, Shift+Space). */
  private _selectRangeTo(viewIndex: number, keepOthers: boolean): void {
    const anchor =
      this._selection.anchor >= 0 ? this._view.viewIndexOf(this._selection.anchor) : -1;
    if (this._selectionMode !== 'multiple' || anchor < 0 || this._pivoting.shown) {
      this._toggleRow(viewIndex);
      return;
    }
    let changed = !keepOthers && this._selection.clear();
    if (this._selection.setRange(this._view, anchor, viewIndex, true)) changed = true;
    if (changed) this._selectionChanged(null, true, 'user');
  }

  /** Select only this row (plain click when there is no checkbox column). */
  private _selectOnly(viewIndex: number): void {
    const source = this._view.sourceAt(viewIndex);
    if (source < 0 || this._pivoting.shown) return;
    this._selection.anchor = source;
    if (this._selection.count === 1 && this._selection.has(source)) return;
    this._selection.clear();
    this._selection.set(source, true);
    this._selectionChanged(this._source.rowId(source), true, 'user');
  }

  private _toggleAll(source: AeGridChangeSource): void {
    if (this._selectionMode !== 'multiple' || this._pivoting.shown) return;
    // Server-side rows slice: "all" can only be all loaded rows, so the checkbox is rarely
    // checked; activating it while anything is selected clears the selection.
    const all =
      this._selection instanceof IdSelection
        ? this._selection.count > 0
        : this._computeHeaderCheck() === 'true';
    const rows = this._dataView;
    if (all && this._selection instanceof IdSelection) {
      if (this._selection.clear()) this._selectionChanged(null, false, source);
      return;
    }
    if (this._selection.setRange(rows, 0, rows.rowCount - 1, !all)) {
      this._selectionChanged(null, !all, source);
    }
  }

  private _computeHeaderCheck(): 'true' | 'false' | 'mixed' {
    const key = `${this._selectionVersion}|${this._contentVersion}`;
    if (key === this._headerCheckKey) return this._headerCheck;
    this._headerCheckKey = key;
    // Grouping slice: "all" means all filtered rows, displayed or inside collapsed groups.
    const rows = this._dataView;
    const total = rows.rowCount;
    let state: 'true' | 'false' | 'mixed' = 'false';
    if (this._selection instanceof IdSelection) {
      // Server-side rows slice: checked only when every row is loaded and selected.
      state = this._selection.headerCheck(rows);
    } else if (this._selection.count > 0 && total > 0) {
      const selected =
        total === this._source.rowCount ? this._selection.count : this._selection.countIn(rows);
      state = selected === 0 ? 'false' : selected >= total ? 'true' : 'mixed';
    }
    this._headerCheck = state;
    return state;
  }

  // ---------------------------------------------------------------- active cell and scrolling

  /** Keep the active cell on an existing column and row. */
  private _validateActive(): void {
    const layout = this._columns.layout;
    if (this._activeColId === null || !layout.byId.has(this._activeColId)) {
      this._activeColId = layout.cols.length ? layout.cols[0].col.id : null;
    }
    const count = this._view.rowCount;
    if (this._activeRow >= count) {
      // New data with a sort, filter or grouping in effect shows no rows until the pipeline has
      // run (in a Worker for large data, so for several frames). The active cell has to be
      // somewhere meanwhile, but where it was is remembered and restored with the new view.
      if (this._placeholder && this._activeRow >= 0 && !this._heldActive) {
        this._heldActive = { row: this._activeRow, source: this._activeSource };
      }
      this._activeRow = count - 1;
      this._activeSource = this._activeRow >= 0 ? this._view.sourceAt(this._activeRow) : -1;
    }
  }

  private get _bodyHeight(): number {
    // Pinned rows slice: the bands above and below the scrolling rows take their share.
    return Math.max(
      0,
      this._viewportHeight -
        this._headerHeight -
        this._headerExtra -
        this._headerLead -
        this._bandTop -
        this._bandBottom,
    );
  }

  /** Pivot slice: height of the header rows above the column headers. */
  private get _headerLead(): number {
    return (this._headerRows - 1) * this._headerHeight;
  }

  private get _rtl(): boolean {
    return getComputedStyle(this).direction === 'rtl';
  }

  private _applyScrollTop(physical: number): void {
    if (Math.abs(this._viewport.scrollTop - physical) >= 1) this._viewport.scrollTop = physical;
    this._seenTop = this._viewport.scrollTop;
    this._scale.settle(this._seenTop);
  }

  private _revealRow(viewIndex: number): void {
    const top = this._metrics.top(viewIndex);
    // Master/detail slice: of a row with an open detail, it is the cells that must be in view.
    const bottom = top + Math.min(this._metrics.height(viewIndex), this._rowHeight);
    const viewTop = this._scale.virtualTop;
    // A row shown in a band is always in view; going to it means going to the end of the rows.
    // The bands' heights are off `_bodyHeight` already.
    if (viewIndex === this._hostedRow) {
      if (viewIndex > 0) this._revealRow(viewIndex - 1);
      return;
    }
    const height = Math.max(this._metrics.height(viewIndex), this._bodyHeight);
    if (top < viewTop) this._applyScrollTop(this._scale.moveTo(top));
    else if (bottom > viewTop + height) this._applyScrollTop(this._scale.moveTo(bottom - height));
  }

  private _revealColumn(laid: LaidCol): void {
    if (laid.region !== REGION_CENTER) return;
    const layout = this._columns.layout;
    const visible = this._viewportWidth - layout.leftWidth - layout.rightWidth;
    let x = this._scrollX;
    if (laid.x < x || laid.width >= visible) x = laid.x;
    else if (laid.x + laid.width > x + visible) x = laid.x + laid.width - visible;
    if (x === this._scrollX) return;
    this._viewport.scrollLeft = this._rtl ? -x : x;
    this._scrollX = Math.abs(this._viewport.scrollLeft);
  }

  /** Change the active cell, bring it into view, render it and optionally focus it. */
  private _setActive(row: number, colId: string, focus: boolean, reveal = true): void {
    if (row < HEADER_ROW) row = HEADER_ROW;
    // Cell spanning slice: a position a spanning cell covers is not a cell; that cell is.
    if (this._spans && row >= 0 && this._spans.active) {
      const target = this._spans.target(row, colId, this._activeRow, this._activeColId);
      row = target.row;
      colId = target.columnId;
    }
    const changed = row !== this._activeRow || colId !== this._activeColId;
    this._heldActive = null;
    this._activeRow = row;
    this._activeColId = colId;
    this._activeSource = row >= 0 ? this._view.sourceAt(row) : -1;
    if (!this._renderer) return;
    // Quick slice: the active cell takes its page with it.
    this._paging.follow(this._view, row);
    this._syncGeometry();
    if (reveal) {
      if (row >= 0) this._revealRow(row);
      const laid = this._columns.layout.byId.get(colId);
      if (laid) this._revealColumn(laid);
    }
    this._paint();
    if (focus) {
      this._revealOnFocus = false;
      this._renderer.activeElement?.focus({ preventScroll: true });
      this._revealOnFocus = true;
    }
    if (changed) this._emitCellFocus();
  }

  /** Scroll the active cell into view, below the header and between the pinned columns. */
  private _revealActive(): void {
    this._validateActive();
    this._syncGeometry();
    if (this._activeRow >= 0) this._revealRow(this._activeRow);
    const laid = this._activeColId ? this._columns.layout.byId.get(this._activeColId) : undefined;
    if (laid) this._revealColumn(laid);
  }

  /** Focus arrived from outside (Tab): bring the active cell into view ourselves. */
  private _onFocusIn = (event: FocusEvent): void => {
    if (!this._revealOnFocus) return;
    const from = event.relatedTarget;
    if (from instanceof Node && this._base.contains(from)) return;
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('cell')) return;
    const top = this._scale.virtualTop;
    const x = this._scrollX;
    this._revealActive();
    // Undo whatever the browser scrolled on its own, then show the true position.
    this._applyScrollTop(this._scale.physicalTop);
    if (top !== this._scale.virtualTop || x !== this._scrollX) this._paint();
  };

  private _emitCellFocus(): void {
    const laid = this._activeColId ? this._columns.layout.byId.get(this._activeColId) : undefined;
    if (!laid) return;
    this._emit<AeGridCellFocusEventDetail>('ae-grid-cell-focus', {
      rowIndex: this._activeRow,
      rowId: this._activeRow >= 0 ? this._rowIdAt(this._activeRow) : null,
      columnId: laid.col.id,
      columnIndex: laid.index + 1,
      value:
        this._activeRow >= 0 && this._activeSource >= 0 && !laid.col.special
          ? this._shown.value(this._activeSource, laid.col)
          : undefined,
    });
  }

  private _resizeColumn(columnId: string, width: number, source: AeGridChangeSource): boolean {
    const applied = this._columns.setWidth(columnId, width);
    if (applied === null) return false;
    this._paint();
    this._emit<AeGridColumnResizeEventDetail>('ae-grid-column-resize', {
      columnId,
      width: applied,
      source,
    });
    this._viewFlag = { reason: 'column-resize', source };
    this.requestUpdate();
    return true;
  }

  // ---------------------------------------------------------------- input

  private _activeRef(): CellRef | null {
    const laid = this._activeColId ? this._columns.layout.byId.get(this._activeColId) : undefined;
    return laid ? { row: this._activeRow, col: laid } : null;
  }

  private _onKeyDown = (event: KeyboardEvent): void => {
    // Suspended: an open cell editor has the keyboard.
    if (event.defaultPrevented || this._keysSuspended) return;
    this._validateActive();
    const active = this._activeRef();
    const layers = this._layers;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!layer.keydown || !layer.keydown(event, active)) continue;
      event.preventDefault();
      // A layer that answers a plain navigation key by moving the active cell (from a row to its
      // group row, say) has navigated; the layers after it did not see the key, so tell them.
      const moved =
        active !== null &&
        (this._activeRow !== active.row || this._activeColId !== active.col.col.id);
      if (moved && PLAIN_NAVIGATION.test(event.key) && !hasModifier(event)) {
        for (let j = i + 1; j < layers.length; j++) layers[j].navigated?.();
      }
      return;
    }
    // Claims that yield to every other layer (the find bar's Escape).
    for (const layer of layers) {
      if (!layer.fallbackKey || !layer.fallbackKey(event, active)) continue;
      event.preventDefault();
      return;
    }
    if (!active) return;
    const layout = this._columns.layout;
    const count = this._view.rowCount;
    const lastCol = layout.cols.length - 1;
    const ctrl = event.ctrlKey || event.metaKey;
    const forward = this._rtl ? -1 : 1;
    let row = active.row;
    let col = active.col.index;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        const step = event.key === 'ArrowRight' ? forward : -forward;
        if (event.altKey) {
          if (row !== HEADER_ROW || !active.col.col.resizable) return;
          this._resizeColumn(
            active.col.col.id,
            active.col.width + step * KEYBOARD_RESIZE_STEP,
            'user',
          );
          event.preventDefault();
          return;
        }
        // Shift+Arrow is reserved for range selection.
        if (event.shiftKey) return;
        col = Math.min(lastCol, Math.max(0, col + step));
        break;
      }
      case 'ArrowDown':
        if (event.shiftKey || event.altKey) return;
        row = Math.min(count - 1, row + 1);
        break;
      case 'ArrowUp':
        if (event.shiftKey || event.altKey) return;
        // Above the column headers are the header group cells: the column groups layer takes
        // ArrowUp there before this runs.
        row = Math.max(HEADER_ROW, row - 1);
        break;
      case 'Home':
        col = 0;
        if (ctrl && count > 0) row = 0;
        break;
      case 'End':
        col = lastCol;
        if (ctrl && count > 0) row = count - 1;
        break;
      case 'PageDown':
      case 'PageUp': {
        if (count === 0) return;
        const page = Math.max(1, Math.floor(this._bodyHeight / this._rowHeight) - 1);
        row =
          event.key === 'PageDown'
            ? Math.min(count - 1, Math.max(0, row) + page)
            : Math.max(0, row - page);
        break;
      }
      case 'Enter':
      case ' ': {
        if (row === HEADER_ROW) {
          if (active.col.col.special === 'select') this._toggleAll('user');
          else if (active.col.col.sortable)
            this._toggleSort(active.col.col, event.shiftKey || ctrl);
          else return;
        } else if (event.key === ' ' && this._selectionMode !== 'none') {
          if (event.shiftKey) this._selectRangeTo(row, true);
          else this._toggleRow(row);
        } else {
          return;
        }
        event.preventDefault();
        return;
      }
      case 'a':
      case 'A':
        if (!ctrl || this._selectionMode !== 'multiple' || this._pivoting.shown) return;
        if (this._selection.setRange(this._dataView, 0, this._dataView.rowCount - 1, true)) {
          this._selectionChanged(null, true, 'user');
        }
        event.preventDefault();
        return;
      default:
        return;
    }
    event.preventDefault();
    // Quick slice: with pages the navigation keys stay on the page.
    row = this._paging.clampKey(active.row, row, event.key);
    this._setActive(row, layout.cols[col].col.id, true);
  };

  private _onPointerDown = (event: PointerEvent): void => {
    const hit = this._renderer?.hit(event.composedPath()) ?? null;
    for (const layer of this._layers) {
      if (layer.pointerdown && layer.pointerdown(event, hit && { row: hit.row, col: hit.col })) {
        return;
      }
    }
    if (!hit) return;
    if (event.button !== 0) return;
    if (hit.part === 'resize') {
      this._startResize(event, hit);
      return;
    }
    this._setActive(hit.row, hit.col.col.id, true, false);
  };

  private _startResize(event: PointerEvent, hit: Hit): void {
    event.preventDefault();
    const id = hit.col.col.id;
    const startX = event.clientX;
    const startWidth = hit.col.width;
    const direction = this._rtl ? -1 : 1;
    let width = startWidth;
    this._base.classList.add('resizing');
    const move = (moveEvent: PointerEvent) => {
      const applied = this._columns.setWidth(
        id,
        startWidth + (moveEvent.clientX - startX) * direction,
      );
      if (applied !== null) {
        width = applied;
        this._paint();
      }
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      this._base.classList.remove('resizing');
      // The click that ends a drag on the header must not sort.
      this._suppressClick = true;
      setTimeout(() => (this._suppressClick = false), 0);
      if (width === startWidth) return;
      this._emit<AeGridColumnResizeEventDetail>('ae-grid-column-resize', {
        columnId: id,
        width,
        source: 'user',
      });
      this._viewFlag = { reason: 'column-resize', source: 'user' };
      this.requestUpdate();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  private _onClick = (event: MouseEvent): void => {
    if (this._suppressClick) {
      this._suppressClick = false;
      return;
    }
    const hit = this._renderer?.hit(event.composedPath());
    if (!hit || hit.part === 'resize') return;
    const col = hit.col.col;
    if (hit.row === HEADER_ROW) {
      if (col.special === 'select') {
        if (hit.part === 'check') this._toggleAll('user');
      } else {
        this._toggleSort(col, event.shiftKey || event.ctrlKey || event.metaKey);
      }
      return;
    }
    const source = this._view.sourceAt(hit.row);
    if (this._selectionMode !== 'none') {
      const onCheck = col.special === 'select';
      if (event.shiftKey && this._selectionMode === 'multiple') {
        this._selectRangeTo(hit.row, onCheck || event.ctrlKey || event.metaKey);
      } else if (onCheck || event.ctrlKey || event.metaKey) {
        this._toggleRow(hit.row);
      } else if (!this._checkboxSelection) {
        this._selectOnly(hit.row);
      }
    }
    this._emit<AeGridCellClickEventDetail>('ae-grid-cell-click', {
      rowIndex: hit.row,
      rowId: this._rowIdAt(hit.row),
      columnId: col.id,
      value: source >= 0 && !col.special ? this._shown.value(source, col) : undefined,
    });
  };

  /** A wheel or touch event: the scroll movements that follow are a gesture, not an assignment. */
  private _onScrollGesture = (event: Event): void => {
    const now = performance.now();
    // Touch and pointer slice: how far this gesture's own events can move the container. A
    // movement within it is the gesture's, however many viewports long (see ScrollScale).
    if (now >= this._gestureUntil) this._gestureReach = 0;
    if (event.type === 'wheel') {
      const wheel = event as WheelEvent;
      // Ctrl+wheel zooms; lines and pages are converted generously, the reach is an upper bound.
      const unit = wheel.deltaMode === 1 ? 120 : wheel.deltaMode === 2 ? this._bodyHeight + 120 : 1;
      if (!wheel.ctrlKey) this._gestureReach += Math.abs(wheel.deltaY) * unit;
    } else {
      const touch = (event as TouchEvent).touches?.[0];
      if (event.type === 'touchmove' && touch && this._touchY !== null) {
        this._gestureReach += Math.abs(touch.clientY - this._touchY);
      }
      this._touchY = touch ? touch.clientY : null;
    }
    this._gestureUntil = now + GESTURE_WINDOW;
    this._momentum = event.type !== 'wheel';
  };

  /**
   * Render the scroll position the container has now. Runs on scroll events and, while scrolling
   * goes on, once more in each frame after the page's own frame callbacks, so a position assigned
   * in an animation frame is painted in that same frame.
   */
  private _onScroll = (): void => {
    const viewport = this._viewport;
    const top = viewport.scrollTop;
    const left = viewport.scrollLeft;
    if (top === this._seenTop && left === this._seenLeft) return;
    this._seenTop = top;
    this._seenLeft = left;
    const now = performance.now();
    const precise = now < this._gestureUntil;
    if (precise && this._momentum) this._gestureUntil = now + GESTURE_WINDOW;
    const atEnd = top >= viewport.scrollHeight - viewport.clientHeight - 1;
    // The reach has a little slack: browsers round scroll positions to device pixels.
    // A fling has no events of its own: it is given three viewports per step.
    const fling = this._momentum ? this._bodyHeight * 3 : 0;
    const reach = precise ? Math.max(fling, this._gestureReach * 1.05 + 4) : 0;
    const moved = Math.abs(top - this._scale.physicalTop);
    const again = this._scale.scrolled(top, precise, atEnd, reach);
    if (precise) this._gestureReach = Math.max(0, this._gestureReach - moved);
    if (again !== null) {
      this._applyScrollTop(again);
    }
    this._scrollX = Math.abs(left);
    this._paint();
    if (precise && this._scale.scaled) {
      clearTimeout(this._reanchorTimer);
      this._reanchorTimer = window.setTimeout(this._reanchor, REANCHOR_DELAY);
    }
  };

  /** A gesture has stopped: make `scrollTop` the proportional position again. The rows stay put. */
  private _reanchor = (): void => {
    const wait = this._gestureUntil - performance.now();
    if (wait > 0) {
      // Still inside the gesture: more movement may follow, so look again when it is over.
      this._reanchorTimer = window.setTimeout(this._reanchor, wait);
      return;
    }
    // Null unless a gesture moved the content: a position assigned from outside is left alone.
    const physical = this._scale.reanchor();
    if (physical !== null) {
      this._applyScrollTop(physical);
      this._paint();
    }
  };

  private _onScrollEvent = (): void => {
    this._onScroll();
    // Registered now, this callback runs after the frame callbacks the page registered earlier.
    cancelAnimationFrame(this._scrollFrame);
    this._scrollFrame = requestAnimationFrame(this._onScroll);
  };

  // ---------------------------------------------------------------- lifecycle and rendering

  connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute('role')) this.setAttribute('role', 'grid');
    if (this._viewport && !this._resizeObserver) this._observe();
    this._memory?.prepare?.();
    // Master/detail slice: back in the document, paint again; the details were let go on the way
    // out and are built again by the paint.
    if (this._pipelineDirty || this._viewport) this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._release();
  }

  /**
   * Let go of everything that would keep a grid outside the document alive or at work: the
   * observers, timers, the pipeline's worker, the index being built, and what the layers hold
   * (listeners on the document and the window, popups, requests). Called when the grid leaves
   * the document, and again after an update that ran while it was outside: an element that is
   * removed before its first render still renders once, and a property set on a removed grid
   * updates it, and either connects and paints as if the grid were shown. Safe to call twice.
   */
  private _release(): void {
    this._releasing = true;
    try {
      this._resizeObserver?.disconnect();
      this._resizeObserver = null;
      clearTimeout(this._reanchorTimer);
      cancelAnimationFrame(this._scrollFrame);
      if (this._pending || this._pipeline.calcPending) {
        // The worker is released with its result; compute again when reconnected.
        this._pending = null;
        this._pipelineDirty = true;
      }
      this._pipeline.dispose();
      this._memory?.release?.();
      for (const layer of this._layers) layer.disconnect?.();
    } finally {
      this._releasing = false;
    }
  }

  /** A release is queued (`_releaseOutside`), or under way. */
  private _releaseQueued = false;
  private _releasing = false;

  /**
   * After work that ran while the grid is outside the document, let go again: an update, or a
   * paint that was asked for directly (an answer of the server that arrives late, a method
   * called on a removed grid). Paints attach what the layers need (timers, listeners on the
   * document), and nothing would take that away again. The release waits until the caller is
   * through, and a paint that a layer does while it lets go asks for no further one.
   */
  private _releaseOutside(): void {
    if (this.isConnected || this._releaseQueued || this._releasing) return;
    this._releaseQueued = true;
    queueMicrotask(() => {
      this._releaseQueued = false;
      if (!this.isConnected) this._release();
    });
  }

  protected willUpdate(): void {
    this._resolveModels();
    if (this._pipelineDirty) {
      this._pipelineDirty = false;
      this._runPipeline();
    }
  }

  protected firstUpdated(): void {
    const root = this.renderRoot as ShadowRoot;
    this._base = root.querySelector('.base') as HTMLElement;
    this._viewport = root.querySelector('.viewport') as HTMLElement;
    this._canvas = root.querySelector('.canvas') as HTMLElement;
    this._body = root.querySelector('.body') as HTMLElement;
    this._renderer = new Renderer(root.querySelector('.header') as HTMLElement, this._body);
    this._renderer.msg = this._messages.text;
    this._renderer.onHeaderCell = (cell, col) => {
      for (const layer of this._layers) layer.headerCell?.(cell, col);
    };
    this._viewport.addEventListener('scroll', this._onScrollEvent, { passive: true });
    // Touch and pointer slice: a press on the scroll container itself is a press on its scrollbar;
    // what it scrolls is a position, not the wheel or touch gesture that may just have ended.
    this._viewport.addEventListener('pointerdown', (event) => {
      if (event.target === this._viewport) this._gestureUntil = 0;
    });
    for (const type of ['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      this._viewport.addEventListener(type, this._onScrollGesture, { passive: true });
    }
    this._base.addEventListener('keydown', this._onKeyDown);
    this._base.addEventListener('pointerdown', this._onPointerDown);
    this._base.addEventListener('click', this._onClick);
    this._base.addEventListener('focusin', this._onFocusIn);
    this._observe();
    const host = this._host();
    for (const layer of this._layers) layer.connect(host);
  }

  protected updated(): void {
    // (`_working`: context menu, find and notes slice, a find that runs in slices.)
    const busy =
      this.loading || this._pending !== null || this._working || this._pipeline.calcPending;
    if (busy) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
    this._syncMultiselectable();
    this._paint();
    this._flushChanges();
    // Rendered outside the document (removed before this update): nothing may stay attached.
    this._releaseOutside();
  }

  /** Several rows, or several cells (a cell range), can be selected. */
  private _syncMultiselectable(): void {
    if (this._selectionMode === 'multiple' || this._cellSelected) {
      this.setAttribute('aria-multiselectable', 'true');
    } else {
      this.removeAttribute('aria-multiselectable');
    }
  }

  private _observe(): void {
    this._resizeObserver = new ResizeObserver(() => {
      if (this._measure()) this._paint();
    });
    this._resizeObserver.observe(this._viewport);
    this._measure();
  }

  /**
   * Take in the size the grid has now, without waiting for the resize observer, and paint for
   * it. True when the size had changed. The observer then finds nothing new.
   */
  private _takeSize(): boolean {
    if (!this._renderer || !this.isConnected || !this._measure()) return false;
    this._paint();
    return true;
  }

  private _measure(): boolean {
    const width = this._viewport.clientWidth;
    const height = this._viewport.clientHeight;
    const changed = width !== this._viewportWidth || height !== this._viewportHeight;
    this._viewportWidth = width;
    this._viewportHeight = height;
    // Column sizing: flex columns and a fit in force follow the viewport.
    // Both models know it: the application's columns, and the generated ones of a pivot (a
    // model made since the last measure learns the width here; the call is free otherwise).
    const shown = this._columns;
    if (shown !== this._userColumns) this._userColumns.setAvailableWidth(width);
    const sized = shown.setAvailableWidth(width);
    if (sized.widths) {
      this._viewFlag = { reason: 'column-resize', source: 'api' };
      this.requestUpdate();
    }
    return changed || sized.layout;
  }

  /** Size the scrollable area. Runs before every paint; does nothing when sizes are unchanged. */
  private _syncGeometry(): void {
    // Row features slice: the row number column is as wide as the largest number needs.
    if (this._rowNumbers) this._syncRowColumns();
    this._syncFit();
    const layout = this._columns.layout;
    const count = this._view.rowCount;
    // Server-side rows slice: while the number of rows is unknown, `aria-rowcount` is -1.
    const openEnded = this._view.openEnded === true;
    // Master/detail slice: a layer may say that some rows are taller. It returns the same object
    // until that changes.
    let shaped: RowMetrics | null = null;
    // Not in pivot mode: its rows are not rows of the data and have no detail.
    if (!this._pivoting.shown) {
      for (const layer of this._layers) {
        shaped = layer.rowMetrics?.(this._view, this._source, this._rowHeight) ?? shaped;
      }
    }
    if (shaped !== this._shapedMetrics) {
      this._shapedMetrics = shaped;
      this._metricsTick++;
    }
    // Quick slice: with pagination only the rows of one page have a place.
    // A page that fits the height: fitted to the height the rows have at this moment. In a
    // third pass it may not grow again, so a scrollbar that comes and goes with the last row
    // cannot keep the passes going.
    const fitHeight = this._bodyHeight;
    const page = this._paging.window(
      this._view,
      fitHeight,
      this._rowHeight,
      this._fitPass >= 2 ? this._fitLeast : undefined,
    );
    const key = `${count}|${this._rowHeight}|${this._headerHeight}|${this._headerExtra}|${this._headerRows}|${this._bodyHeight}|${layout.totalWidth}|${layout.cols.length}|${openEnded}|${this._metricsTick}|${this._bandTop}|${this._bandBottom}|${this._bandRows}|${this._hostedRow}|${page ? `${page.first}:${page.last}` : ''}|${this.autoHeight ? `${this._autoHeightMaxRows}${this._paging.fitted ? 'f' : ''}` : ''}`;
    if (key === this._geometryKey) return;
    this._geometryKey = key;
    const before = this._metrics;
    const topBefore = this._scale.virtualTop;
    if (shaped) {
      this._metrics = shaped;
    } else if (before.variable || before.count !== count || before.height(0) !== this._rowHeight) {
      this._metrics = new FixedRowMetrics(count, this._rowHeight);
    }
    // Quick slice: a page is a window over the metrics of all rows.
    const allRows = this._metrics instanceof PageRowMetrics ? this._metrics.whole : this._metrics;
    this._metrics = page ? new PageRowMetrics(allRows, page.first, page.last) : allRows;
    const pageTurned = page !== null && this._pageShown !== 0 && this._pageShown !== page.page;
    this._pageShown = page ? page.page : 0;
    // A row shown in a band has no place among the scrolling rows: it is the last one, so the
    // scrolling area simply ends before it.
    const hosted = this._hostedRow;
    const scrolled = this._metrics.total - (hosted >= 0 ? this._metrics.height(hosted) : 0);
    let physical = this._scale.resize(scrolled, this._bodyHeight);
    // Rows above the viewport changed height (a detail opened or closed), or rows were added at
    // the end of a server-side result: the row at the top of the viewport stays where it is. The
    // scale alone would keep a position that was assigned from outside proportional instead.
    const anchored =
      this._metrics !== before &&
      before.count > 0 &&
      ((before.count === count && (before.variable || this._metrics.variable)) ||
        (this._view.loadedSpans !== undefined && count > before.count));
    if (anchored) {
      const anchor = before.indexAt(topBefore);
      const into = Math.min(topBefore - before.top(anchor), this._metrics.height(anchor));
      const wanted = this._metrics.top(anchor) + Math.max(0, into);
      if (wanted !== this._scale.virtualTop || this._scale.scaled) {
        physical = this._scale.moveTo(wanted);
      }
    }
    // Quick slice: another page starts at its top.
    if (pageTurned) physical = this._scale.moveTo(0);
    this._base.style.setProperty('--_rh', `${this._rowHeight}px`);
    this._base.style.setProperty(
      '--_hh',
      `${this._headerHeight + this._headerExtra + this._headerLead}px`,
    );
    this._base.style.setProperty('--_hl', `${this._headerLead}px`);
    // The column groups' styles know the same height as --_gh.
    this._base.style.setProperty('--_gh', `${this._headerLead}px`);
    this._canvas.style.width = `${layout.totalWidth}px`;
    this._body.style.height = `${this._scale.bodyHeight}px`;
    // Pinned rows slice: a band below the rows stays at the lower edge when the rows are few, and
    // the overlays (no rows, loading) cover the scrolling area only.
    // The total row alone follows the last row instead, as the last row of the view that it is.
    const held = this._bands.some(
      (band) => band.edge === 'bottom' && band.height > 0 && band.name !== this._bandRowName,
    );
    this._body.style.minHeight = held ? `${this._bodyHeight}px` : '';
    this._base.style.setProperty('--_bt', `${this._bandTop}px`);
    this._base.style.setProperty('--_bb', `${this._bandBottom}px`);
    this.setAttribute(
      'aria-rowcount',
      openEnded ? '-1' : String(count + this._headerRows + this._bandRows),
    );
    this.setAttribute('aria-colcount', String(layout.cols.length));
    this._applyScrollTop(physical);
    this._syncAutoHeight(scrolled, page !== null && this._paging.fitted);
    // Sizes changed, so scrollbars may have appeared or gone.
    this._measure();
    // Quick slice: so the height the page was fitted to may be another now (a horizontal
    // scrollbar takes its height from the rows). The measure above has taken the new height in,
    // and the resize observer will find nothing changed, so the page is fitted again here.
    if (page && this._paging.fitted && this._bodyHeight !== fitHeight && this._fitPass < 2) {
      const size = this._paging.info()?.pageSize ?? Infinity;
      this._fitLeast = this._fitPass === 0 ? size : Math.min(this._fitLeast, size);
      this._fitPass++;
      try {
        this._syncGeometry();
      } finally {
        this._fitPass--;
      }
    }
  }

  /**
   * `autoHeight`: give the element the height at which the scrolling area is exactly as tall as
   * its rows. Everything else in the element (headers, pinned rows, bars, a horizontal scrollbar,
   * borders) keeps its height, so the element has to grow by what the rows lack, or shrink by
   * what they leave empty. The height is a private custom property that the host's own rule
   * reads, so a height or `max-height` the page sets is not overwritten.
   */
  private _syncAutoHeight(rowsHeight: number, fitted: boolean): void {
    if (!this.autoHeight || fitted) {
      if (this._autoHeightPx >= 0) {
        this._autoHeightPx = -1;
        this.style.removeProperty('--_auto-height');
      }
      return;
    }
    const most = this._autoHeightMaxRows * this._rowHeight;
    const wanted =
      this._view.rowCount === 0
        ? EMPTY_AUTO_HEIGHT_ROWS * this._rowHeight
        : Math.min(rowsHeight, most);
    // The element's height is read now, so the rows' room has to be as of now too: the measured
    // one is older when the height changed since (this runs again before the resize observer).
    // Not `_bodyHeight`, which stops at 0: when the header alone is taller than the element, the
    // rows lack that much more.
    const room =
      this._viewport.clientHeight -
      this._headerHeight -
      this._headerExtra -
      this._headerLead -
      this._bandTop -
      this._bandBottom;
    const lacking = wanted - room;
    // Nothing is laid out yet (not connected, or hidden): there is no height to correct.
    const current = this.getBoundingClientRect().height;
    if (current === 0 && this._viewportHeight === 0) return;
    // The element is shorter than the last height it was given: something outside caps it
    // (a `max-height`). Taller is no cap: a `min-height` holds it there and it can still grow.
    const capped = this._autoHeightPx >= 0 && current < this._autoHeightPx - 1;
    if (Math.abs(lacking) < 0.5 || (capped && lacking > 0)) return;
    const height = Math.max(0, Math.round(current + lacking));
    if (height === this._autoHeightPx) return;
    this._autoHeightPx = height;
    this.style.setProperty('--_auto-height', `${height}px`);
  }

  /** The interface layers work against (see GridHost in internal/contracts.ts). */
  private _host(): GridHost {
    // Getters below must read the element's current state, so they need a stable reference.
    // oxlint-disable-next-line typescript/no-this-alias
    const grid = this;
    const renderer = this._renderer as Renderer;
    return {
      element: grid,
      body: grid._body,
      get layout() {
        return grid._columns.layout;
      },
      get view() {
        return grid._view;
      },
      get dataView() {
        // Pivot slice: the rows of a pivot are what is displayed; there are no hidden data rows.
        return grid._pivoting.shown ? grid._view : grid._dataView;
      },
      get source() {
        return grid._shown;
      },
      get metrics() {
        return grid._metrics;
      },
      get scrollOffset() {
        return grid._scale.offset;
      },
      get active() {
        grid._validateActive();
        return grid._activeRef();
      },
      text: grid._text,
      // What the cell shows: a staged value while one is pending (batch editing).
      value: (sourceIndex, col) => grid._shownSource().value(sourceIndex, col),
      displayText: (sourceIndex, col) =>
        grid._sheet.cells.label(sourceIndex, col, grid._text(sourceIndex, col)),
      // Cell spanning slice: a covered position answers with the cell that covers it.
      cellElement: (row, colId) => grid._cellAt(row, colId),
      setActive: (row, colId, focus, reveal) => grid._setActive(row, colId, focus, reveal),
      repaint: (contentChanged) => {
        if (contentChanged) grid._contentVersion++;
        grid._paint();
      },
      refreshView: () => {
        if (!grid._pipelineView) return;
        grid._adoptView(grid._pipelineView);
        grid.requestUpdate();
      },
      emit: (name, detail, cancelable) => grid._emit(name, detail, cancelable),
      setRowPainter: (kind, painter) => renderer.setRowPainter(kind, painter),
      setSort: (sort, source) => grid._setSort(sort, source),
      setGroup: (group, source) => grid._setGroup(group, source),
      get contentVersion() {
        return grid._contentVersion;
      },
      setAggregate: (columnId, fn, source) => {
        const before = grid._userColumns.get(columnId)?.aggregate ?? null;
        grid._setAggregates({ ...grid._userColumns.getAggregates(), [columnId]: fn }, source);
        const after = grid._userColumns.get(columnId)?.aggregate ?? null;
        // One event for a choice the user made, wherever it was made (column menu, side bar).
        if (source === 'user' && before !== after) {
          grid._emit<AeGridAggregateChangeEventDetail>('ae-grid-aggregate-change', {
            columnId,
            aggregate: after,
            source,
          });
        }
      },
      get dataSource() {
        return grid._source;
      },
      setPivot: (pivot, source) => grid._setPivot(pivot, source),
      dataColumns: () => {
        const out: Col[] = [];
        for (const id of grid._userColumns.getState().columnOrder) {
          const col = grid._userColumns.get(id);
          if (col && !col.special) out.push(col);
        }
        return out;
      },
      setFilters: (filters, source) => {
        grid._filtersInput = filters;
        grid._modelsDirty = true;
        grid._filterFlag = source;
        grid.requestUpdate();
      },
      columnState: () => grid._columns.getState(),
      setColumnState: (state, source) => grid._setColumnState(state, source),
      // Column menus slice
      column: (id) => grid._columns.get(id),
      overlay: grid._base,
      setHeaderExtra: (height) => {
        const extra = Number.isFinite(height) ? Math.min(MAX_ROW_HEIGHT, Math.max(0, height)) : 0;
        if (extra === grid._headerExtra) return;
        grid._headerExtra = extra;
        // Layers call this from afterPaint, inside an update; the next one starts right after it.
        queueMicrotask(() => grid.requestUpdate());
      },
      // Charts slice: the pipeline aggregates rows of the data; not rows a server supplies, and
      // positions among a pivot's rows name no rows of the data.
      chartData: (request) => {
        if (grid._remote.config !== null) return null;
        if (!request.rows) {
          const all = grid._dataView;
          return grid._pipeline.chart(
            request,
            all,
            0,
            all.rowCount - 1,
            request.except ? grid._chartExcept(request) : undefined,
          );
        }
        if (grid._pivoting.shown) return null;
        return grid._pipeline.chart(request, grid._view, request.rows.top, request.rows.bottom);
      },
      // Server-side rows slice: a source that does not hold all rows asks for the values itself.
      distinct: (col, limit, options) =>
        grid._source.distinct
          ? grid._source.distinct(col, limit, options)
          : grid._distinct(col, limit, options),
      // range selection, clipboard and export slice
      get virtualTop() {
        return grid._scale.virtualTop;
      },
      get scrollX() {
        return grid._scrollX;
      },
      get viewportWidth() {
        return grid._viewportWidth;
      },
      get bodyHeight() {
        return grid._bodyHeight;
      },
      get locale() {
        return grid._formatter.resolvedLocale;
      },
      scrollBy: (dx, dy) => {
        const viewport = grid._viewport;
        const top = grid._scale.virtualTop;
        const left = viewport.scrollLeft;
        // An exact move, like `scrollToRow`: the scale projects it and remembers that the grid
        // put the container there.
        if (dy) grid._applyScrollTop(grid._scale.moveTo(top + dy));
        if (dx) {
          viewport.scrollLeft = left + (grid._rtl ? -dx : dx);
          grid._seenLeft = viewport.scrollLeft;
          grid._scrollX = Math.abs(grid._seenLeft);
        }
        if (grid._scale.virtualTop === top && viewport.scrollLeft === left) return false;
        grid._paint();
        return true;
      },
      format: (value, col) => grid._formatter.text(value, col),
      setCellSelected: (test) => {
        grid._cellSelected = test;
        grid._syncMultiselectable();
      },
      // Pivot slice
      header: grid._canvas.querySelector('.header') as HTMLElement,
      get pending() {
        return grid._pipelineDirty || grid._modelsDirty || grid._pending !== null;
      },
      get calcPending() {
        return grid._pipeline.calcPending;
      },
      get headerRows() {
        return grid._headerRows;
      },
      setHeaderRows: (count) => {
        const rows = Number.isFinite(count) ? Math.min(17, Math.max(1, Math.floor(count))) : 1;
        if (rows === grid._headerRows) return;
        grid._headerRows = rows;
        renderer.setHeaderRows(rows);
        // Also called from afterPaint, inside an update; the next one starts right after it.
        queueMicrotask(() => grid.requestUpdate());
      },
      // Aggregates slice
      setBandRow: (name, viewIndex) => {
        const row = Number.isInteger(viewIndex) && viewIndex >= 0 ? viewIndex : -1;
        const band = row >= 0 ? name : null;
        if (row === grid._bandRow && band === grid._bandRowName) return;
        grid._bandRow = row;
        grid._bandRowName = band;
        queueMicrotask(() => grid.requestUpdate());
      },
      get bandRow() {
        return grid._hostedRow;
      },
      get bandRowHost() {
        return grid._hostedBand;
      },
      viewIndexOf: (row) => renderer.viewIndexOf(row),
      // Grouping slice (it also uses `format` above)
      viewChanged: (reason, source) => {
        grid._viewFlag = { reason, source };
        grid.requestUpdate();
      },
      // --- cell editing (it also uses `column` above)
      applyUserEdits: (edits, options) =>
        // Batch editing slice: staged edits are taken in either edit mode.
        grid._editing && (grid._editMode === 'apply' || grid._sheet.batch.on)
          ? grid._editing.applyUser(edits, options)
          : null,
      clearUserCells: () => (grid._editing ? grid._editing.clearForCut() : null),
      suspendKeys: (suspended) => {
        grid._keysSuspended = suspended;
      },
      setCellReadOnly: (readOnly) => {
        grid._cellReadOnly = readOnly;
      },
      cellsChanged: (col, sourceIndices) => {
        if (grid._pipeline.cellsChanged(col, sourceIndices)) {
          grid._pipelineDirty = true;
          grid.requestUpdate();
        }
        grid._contentVersion++;
        grid._paint();
      },
      // server-side rows, master/detail and pinned rows slices
      get rowIndexBase() {
        return grid._rowIndexBase;
      },
      get rowHeight() {
        return grid._rowHeight;
      },
      band: (edge, name, order) => grid._band(edge, name, order),
      setBand: (name, height, rows) => grid._setBand(name, height, rows),
      bandRowIndex: (name) => grid._bandRowIndex(name),
      // Column groups, row features, touch, localisation and busy slice
      get headerOffset() {
        return grid._headerLead;
      },
      columnGroupPath: (columnId) => grid._colGroups.pathOf(columnId),
      msg: grid._messages.text,
      addCellDecor: (decor) => {
        grid._cellDecors.push(decor);
      },
      moveSourceRow: (from, to) => grid._moveSourceRow(from, to),
      setCellRanges: (ranges, source) => grid._ranges.setRanges(ranges, source),
      // Context menu, find and notes slice
      setWorking: (working) => {
        if (working === grid._working) return;
        grid._working = working;
        grid.requestUpdate();
      },
      // Fill, batch editing, richer editors and cell renderers slice
      idleAfter: (work) => {
        const done = (): void => {
          grid._passes.delete(pass);
        };
        const pass: Promise<void> = work.then(done, done);
        grid._passes.add(pass);
      },
      checkUserEdit: (edit) =>
        grid._editing ? grid._editing.check(edit) : { ok: false, reason: 'read-only', message: '' },
      get staging() {
        return grid._sheet.batch.on;
      },
      stageEdits: (items) => grid._sheet.batch.stage(items),
      resetEditHistory: () => grid._editing?.forget(),
      get shownSource() {
        return grid._shownSource();
      },
      // Server slice
      replaceSource: (source, view) => {
        grid._source = source;
        grid._selectionVersion++;
        grid._adoptView(view);
        grid.requestUpdate();
      },
      setCellWidget: (widget) => {
        grid._cellWidget = widget;
      },
      // Quick slice
      isRowSelected: (sourceIndex) => grid._isSelected(sourceIndex),
      rowsMoved: (moved) => {
        if (!grid._rowId) grid._detail.rowsMoved(moved);
      },
      // Cell spanning, PDF and notes-in-exports slice
      get spans() {
        return grid._spans;
      },
      setSpans: (api) => {
        grid._spans = api;
      },
      renderedCell: (row, colId) => renderer.cellElement(row, colId),
      rowNotes: (sourceIndex) => grid._cfn.notes.rowNotes(sourceIndex),
    };
  }

  // Master/detail slice: the row geometry a layer supplied, and a counter that makes it part of
  // the geometry key.
  private _shapedMetrics: RowMetrics | null = null;
  private _metricsTick = 0;

  /** Batch editing slice: the rows with staged values over stored ones, for copy and export. */
  private _stagedView: { base: RowSource; view: RowSource } | null = null;

  /**
   * The rows on display with what is pending laid over them: the staged value of a cell while
   * one is pending, else the stored one. The rows of a pivot are never staged.
   */
  private _shownSource(): RowSource {
    const base = this._shown;
    if (this._sheet.batch.count === 0 || base !== this._source) return base;
    if (!this._stagedView || this._stagedView.base !== base) {
      const batch = this._sheet.batch;
      const view = Object.create(base) as RowSource;
      Object.defineProperty(view, 'value', {
        value: (sourceIndex: number, col: Col) => batch.value(sourceIndex, col, base),
      });
      // What a staged view shows is asked of it cell by cell, never read from the buffers below.
      Object.defineProperty(view, 'packed', { value: undefined });
      this._stagedView = { base, view };
    }
    return this._stagedView.view;
  }

  /**
   * `aria-rowindex` of view row 0: after the header rows (the column headers and the rows a layer
   * shows above them) and the rows of the bands above the scrolling rows. THE one place that
   * says where the body rows start; `GridHost.rowIndexBase` and the renderer read it.
   */
  private get _rowIndexBase(): number {
    return 1 + this._headerRows + this._bandTopRows;
  }

  private _text = (sourceIndex: number, col: Col): string =>
    // Batch editing slice: a staged value is what the cell shows.
    this._formatter.text(this._shownSource().value(sourceIndex, col), col);

  // Pivot slice: the rows of a pivot are not rows of `data` and cannot be selected.
  private _isSelected = (sourceIndex: number): boolean =>
    !this._pivoting.shown && this._selection.has(sourceIndex);

  /** Row features slice: text of a cell of one of the grid's own columns. */
  private _specialText = (viewIndex: number, col: Col): string =>
    col.special === 'rownum' ? this._formatter.count(viewIndex + 1) : '';

  /**
   * Row features slice: move a row inside `data` (apply mode). Source indices are the identity of
   * rows for the selection and the active cell, so both are carried over by hand, and the source
   * is replaced like for a new `data` (which also drops sort keys and the edit history).
   */
  private _moveSourceRow(from: number, to: number): boolean {
    if (this._editMode !== 'apply' || !this._source.move) return false;
    const moved = (index: number): number =>
      index === from
        ? to
        : from < to
          ? index > from && index <= to
            ? index - 1
            : index
          : index >= to && index < from
            ? index + 1
            : index;
    const selected = this._selection.count > 0 ? this._selection.indices() : [];
    const anchor = this._selection.anchor;
    const active = this._activeSource;
    if (!this._source.move(from, to)) return false;
    // Nothing is carried over by id: the old source would read ids at positions that moved.
    this._selection.clear();
    this._activeSource = -1;
    this._heldActive = null;
    this._setSource();
    for (const index of selected) this._selection.set(moved(index), true);
    this._selection.anchor = anchor >= 0 ? moved(anchor) : anchor;
    // Master/detail: where a row's id is its index, an open detail goes with its row.
    if (!this._rowId) this._detail.rowsMoved(moved);
    this._selectionVersion++;
    if (active >= 0) {
      this._activeSource = moved(active);
      if (this._activeRow >= 0) this._activeRow = this._view.viewIndexOf(this._activeSource);
    }
    this.requestUpdate();
    this._paint();
    return true;
  }

  private _sortStateOf = (colId: string) => {
    const index = this._sortIndex.get(colId);
    if (index === undefined) return null;
    return {
      direction: this._sort[index].direction,
      order: index + 1,
      count: this._sort.length,
    };
  };

  private _state(): RenderState {
    return {
      layout: this._columns.layout,
      view: this._view,
      source: this._shown,
      metrics: this._metrics,
      virtualTop: this._scale.virtualTop,
      scrollOffset: this._scale.offset,
      scrollX: this._scrollX,
      bodyHeight: this._bodyHeight,
      viewportWidth: this._viewportWidth,
      activeRow: this._activeRow,
      activeColId: this._activeColId,
      contentVersion: this._contentVersion,
      rowIndexBase: this._rowIndexBase,
      text: this._text,
      isSelected: this._isSelected,
      selectable: this._selectionMode !== 'none' && !this._pivoting.shown,
      sortStateOf: this._sortStateOf,
      headerCheck:
        this._selectionMode === 'multiple' && !this._pivoting.shown
          ? this._computeHeaderCheck()
          : null,
      bandRow: this._hostedRow,
      bandRowHost: this._hostedBand,
      bandRowIndex:
        this._hostedRow >= 0
          ? this._bandRowIndex(this._bandRowName as string) +
            (this._bands.find((b) => b.name === this._bandRowName)?.rows ?? 0)
          : 0,
      cellSelected: this._cellSelected ?? undefined,
      cellReadOnly: this._cellReadOnly,
      specialText: this._specialText,
      cellDecor:
        this._cellDecors.length === 0
          ? null
          : this._cellDecors.length === 1
            ? this._cellDecors[0]
            : this._decorAll,
      cellWidget: this._cellWidget,
      spanKeep: this._spans && this._spans.active ? this._spans.keep : null,
    };
  }

  /** Bring the DOM up to date now. When it returns, the active cell is rendered. */
  private _paint(): void {
    const renderer = this._renderer;
    if (!renderer) return;
    const root = this.renderRoot as ShadowRoot;
    const focused = root.activeElement;
    const cellHadFocus = !!focused && focused.classList.contains('cell');
    this._validateActive();
    // Quick slice: a focused cell that a sort or filter moved takes its page with it.
    this._pageActive(this._followActive && cellHadFocus);
    this._syncGeometry();
    if (this._followActive) {
      // The active row moved (sort, filter, new data); keep a focused cell in sight.
      this._followActive = false;
      if (cellHadFocus && this._activeRow >= 0) this._revealRow(this._activeRow);
    }
    const state = this._state();
    // Calculated columns slice: cells whose column is still being computed are computed for
    // the paint, up to a few milliseconds; the rest stay blank and are painted next.
    this._pipeline.calcBudget(CALC_PAINT_MS);
    const window = renderer.paint(state);
    // Focus stays on the active cell even when its element was replaced by this paint.
    const target = renderer.activeElement;
    if (cellHadFocus && target && root.activeElement !== target) {
      target.focus({ preventScroll: true });
    }
    const key = `${window.firstRow}|${window.lastRow}|${window.firstCol}|${window.lastCol}|${this._contentVersion}|${state.layout.version}`;
    if (key !== this._lastRenderKey) {
      this._lastRenderKey = key;
      this._emit<AeGridRenderEventDetail>('ae-grid-render', {
        firstRow: window.firstRow,
        lastRow: window.lastRow,
        rowCount: this._view.rowCount,
      });
    }
    for (const layer of this._layers) layer.afterPaint?.(window);
    // Quick slice: a layer may have taken height from the rows in `afterPaint` (a status bar
    // that appears). A page that fits the height is fitted to what is left before the paint is
    // over, not when the resize observer gets its turn.
    if (this._paging.fitted && this._refits < 2 && this._measure()) {
      this._refits++;
      try {
        this._paint();
      } finally {
        this._refits--;
      }
      return;
    }
    if (this._pipeline.calcBudget(null) > 0 && !this._calcRepaint) {
      this._calcRepaint = setTimeout(() => {
        this._calcRepaint = 0;
        if (!this.isConnected) return;
        this._contentVersion++;
        this.requestUpdate();
      }, CALC_REPAINT_MS);
    }
    // Painted outside the document: what the paint attached is let go again.
    this._releaseOutside();
  }

  protected render() {
    const empty = !this.loading && this._pending === null && this._view.rowCount === 0;
    return html`
      <div class="base" part="base">
        <div class="viewport" part="viewport">
          <div class="canvas">
            <div class="header" part="header" role="rowgroup"></div>
            <div class="bands bands-top"></div>
            <div class="body" part="body" role="rowgroup"></div>
            <div class="bands bands-bottom"></div>
          </div>
        </div>
        ${
          empty
            ? html`<div class="overlay empty" part="empty">
                <slot name="empty">${this._messages.text('empty')}</slot>
              </div>`
            : nothing
        }
        ${
          this.loading
            ? html`<div class="overlay loading" part="loading">
                <slot name="loading">${this._messages.text('loading')}</slot>
              </div>`
            : nothing
        }
      </div>
    `;
  }
}

/** Register `<ae-grid>`. Safe to call more than once and from several bundles. */
export function defineAeGrid(): void {
  if (!customElements.get('ae-grid')) customElements.define('ae-grid', AeGrid);
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-grid': AeGrid;
  }
}
