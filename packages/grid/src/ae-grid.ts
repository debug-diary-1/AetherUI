import { LitElement, html, nothing } from 'lit';
import type { AdvancedFilterLayer } from './internal/advanced-filter.js';
import { announce } from './internal/announce.js';
import type { FormulasLayer } from './internal/formulas.js';
import type { SideBarLayer } from './internal/side-bar.js';
import { columnUi } from './internal/column-menu.js';
import {
  moveColumnTo,
  resetColumnState,
  setColumnPinned,
  setColumnsHidden,
} from './internal/column-ops.js';
import type { ColumnOpsHost } from './internal/column-ops.js';
import type { ColumnGroupsLayer } from './internal/column-groups.js';
import { ColumnModel } from './internal/columns.js';
import type { ContextFindNotesLayer } from './internal/context-find-notes.js';
import type { ColumnState } from './internal/columns.js';
import type {
  CellDecor,
  CellWidget,
  CellRef,
  CellSelectedTest,
  Col,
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
import { REGION_CENTER, ROW_GROUP, ROW_TOTAL } from './internal/contracts.js';
import type { EditingLayer } from './internal/editing.js';
import { provideOptions } from './internal/editor-widgets.js';
import { registerRenderer } from './internal/cell-render.js';
import { CellFormatter } from './internal/format.js';
import type { GroupingLayer } from './internal/grouping.js';
import { layerFactories } from './internal/layers.js';
import { DEFAULT_MESSAGES, MessageTable } from './internal/messages.js';
import { Pipeline } from './internal/pipeline.js';
import type { RangesApi } from './internal/ranges.js';
import type { SheetLayer } from './internal/sheet.js';
import { Renderer } from './internal/renderer.js';
import type { Hit } from './internal/renderer.js';
import { createRowSource } from './internal/row-source.js';
import { IndexView } from './internal/row-view.js';
import { SelectionModel } from './internal/selection.js';
import {
  normalizeFilters,
  normalizeQuickFilter,
  normalizeSort,
  sameJson,
} from './internal/view-state.js';
import { FixedRowMetrics, ScrollScale } from './internal/viewport.js';
import type { RowMetrics } from './internal/viewport.js';
import { warn } from './internal/warn.js';
import { gridStyles } from './styles.js';
import type {
  AeGridAdvancedFilter,
  AeGridApplyEditsResult,
  AeGridCommitResult,
  AeGridCustomCellContext,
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
  AeGridCsvExportOptions,
  AeGridData,
  AeGridEdit,
  AeGridFilterEventDetail,
  AeGridFormulaIssue,
  AeGridFilters,
  AeGridFind,
  AeGridNote,
  AeGridPasteEventDetail,
  AeGridPasteOptions,
  AeGridRange,
  AeGridGroupItem,
  AeGridGroupKey,
  AeGridRenderEventDetail,
  AeGridResolvedRange,
  AeGridRowFilter,
  AeGridRowId,
  AeGridRowInfo,
  AeGridSideBar,
  AeGridSelectEventDetail,
  AeGridTree,
  AeGridSortEventDetail,
  AeGridSortItem,
  AeGridView,
  AeGridViewChangeEventDetail,
  AeGridXlsxExportOptions,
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
/** Keys that move the active cell when pressed without a modifier. */
const PLAIN_NAVIGATION = /^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/;

function hasModifier(event: KeyboardEvent): boolean {
  return event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
}

type SelectionMode = 'none' | 'single' | 'multiple';
type ViewChangeReason = AeGridViewChangeEventDetail['reason'];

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
 * @property {string} rowId - Field that identifies a row; default is the row's index in `data`
 * @property {number} rowHeight - Row height in CSS pixels, 16–400 (default 32)
 * @property {number} headerHeight - Header height in CSS pixels, 16–400 (default 36)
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
 * @property {'request'|'apply'} editMode - `request` (default): a committed edit only fires `ae-grid-cell-edit`; `apply`: the grid also writes it into `data`
 * @property {string} readOnlyField - Field holding a boolean per row; rows where it is `true` cannot be edited
 * @property {AeGridColumnGroup[]} columnGroups - Column groups as JSON: spanning header cells above the columns, nested up to 5 levels
 * @property {boolean} rowNumbers - Show a pinned column with each row's position in the view
 * @property {boolean} rowDrag - Show a pinned column of drag handles; moving a row fires `ae-grid-row-move`
 * @property {Record<string, string>} messages - Overrides for the texts the grid shows and announces, by message key
 * @property {boolean|AeGridContextMenu} contextMenu - The cell context menu: `true` (default) for the built-in menu, `false` for none, or `{ items }` as JSON
 * @property {AeGridFind|null} find - What to find in the displayed text of the cells: `{ query, matchCase, wholeCell, columns, expandGroups }`, or `null`
 * @property {AeGridNote[]} notes - Notes on cells as JSON: `{ rowId, columnId, text, author, time }`
 * @property {boolean} fillHandle - Show a fill handle at the corner of the selected cells and enable Ctrl/⌘+D and Ctrl/⌘+R (default `false`)
 * @property {boolean} allowCustomCells - Let columns with `cell: { kind: 'custom', name }` run renderers registered with `AeGrid.registerCellRenderer` (default `false`; a property only, there is no attribute)
 * @property {boolean} editBatch - Stage what the user edits, pastes, fills and deletes instead of writing it, until `commitEdits()` or `discardEdits()` (default `false`)
 * @property {AeGridAdvancedFilter} advancedFilter - A grid-level filter expression as JSON: nested AND/OR/NOT groups of column conditions
 * @property {boolean} advancedFilterBar - Show a bar above the header with the advanced filter in words, a typed expression and an Edit button
 * @property {AeGridRowFilter} rowFilter - Rows kept or left out by id: `{ ids, mode }`, the data form of a callback filter
 * @property {boolean | AeGridSideBar} sideBar - A collapsible side bar with the Columns and Filters tool panels: `true` or `{ panels, open, position }`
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
 * @fires {CustomEvent<AeGridExportProgressEventDetail>} ae-grid-export-progress - Progress of a long export or copy
 * @fires {CustomEvent<AeGridGroupEventDetail>} ae-grid-group - The group levels changed and were applied
 * @fires {CustomEvent<AeGridExpandEventDetail>} ae-grid-expand - A group, or all groups, were expanded or collapsed
 * @fires {CustomEvent<AeGridCellEditEventDetail>} ae-grid-cell-edit - A cell value is about to change (editor commit, Delete, undo, redo); cancelable
 * @fires {CustomEvent<AeGridColumnGroupToggleEventDetail>} ae-grid-column-group-toggle - A column group was collapsed or expanded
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
 * @fires {CustomEvent<AeGridAggregateChangeEventDetail>} ae-grid-aggregate-change - The Values zone of the Columns tool panel set or removed the aggregate of a column
 * @fires {CustomEvent<AeGridFormulaIssuesEventDetail>} ae-grid-formula-issues - The list of calculated columns that cannot be computed changed (see `formulaIssues`)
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
 * @csspart editor - The cell editor, inside the cell being edited
 * @csspart editor-input - The control of the editor (`input` or `select`)
 * @csspart editor-message - Validation message of the editor
 * @csspart header-group-row - A header row of column groups, above the column header row
 * @csspart header-group-cell - The header cell of a column group, spanning its columns
 * @csspart header-group-label - Text of a column group header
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
 * @cssproperty --ae-grid-chrome-bg - Background of the advanced filter bar and the side bar
 * @cssproperty --ae-grid-chrome-fg - Text color of the advanced filter bar and the side bar
 * @cssproperty --ae-grid-expression-font-family - Font of the typed expression in the advanced filter bar
 * @cssproperty --ae-grid-side-bar-width - Width of the side bar while a tool panel is open
 * @cssproperty --ae-grid-formula-error-color - Text color of a calculated cell that shows an error marker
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
  static styles = gridStyles;

  /** Version of `@aetherui-kit/grid` this class comes from. */
  static readonly version: string = '0.1.0';

  /**
   * Localisation slice: every message key with its default (English) text, as a frozen object.
   * The keys are what `messages` accepts; start a translation from a copy of it.
   */
  static readonly defaultMessages: Readonly<Record<string, string>> = Object.freeze({
    ...DEFAULT_MESSAGES,
  });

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
    // range selection, clipboard and export slice
    cellSelection: { type: String, attribute: 'cell-selection', noAccessor: true },
    ranges: { attribute: false, noAccessor: true },
    clipboardOptions: { attribute: false, noAccessor: true },
    // Grouping slice
    group: { attribute: false, noAccessor: true },
    grandTotal: { type: Boolean, attribute: 'grand-total', noAccessor: true },
    tree: { attribute: false, noAccessor: true },
    // --- cell editing
    editMode: { type: String, attribute: 'edit-mode', noAccessor: true },
    readOnlyField: { type: String, attribute: 'read-only-field', noAccessor: true },
    // Column groups slice
    columnGroups: { attribute: false, noAccessor: true },
    // Row features slice
    rowNumbers: { type: Boolean, attribute: 'row-numbers', noAccessor: true },
    rowDrag: { type: Boolean, attribute: 'row-drag', noAccessor: true },
    // Fill, batch editing, richer editors and cell renderers slice
    fillHandle: { type: Boolean, attribute: 'fill-handle', noAccessor: true },
    editBatch: { type: Boolean, attribute: 'edit-batch', noAccessor: true },
    allowCustomCells: { attribute: false, noAccessor: true },
    // Localisation slice
    messages: { attribute: false, noAccessor: true },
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
  };

  declare loading: boolean;
  /** Show a compact filter input under every column header. Default `false`. */
  declare filterRow: boolean;

  private _columnsInput: AeGridColumn[] = [];
  private _dataInput: AeGridData = [];
  private _rowId = '';
  private _rowHeight = DEFAULT_ROW_HEIGHT;
  private _headerHeight = DEFAULT_HEADER_HEIGHT;
  private _locale = '';
  private _selectionMode: SelectionMode = 'none';
  private _checkboxSelection = false;

  // Models
  private _columns = new ColumnModel();
  private _formatter = new CellFormatter();
  private _source: RowSource = createRowSource([], '');
  private _view: RowView = new IndexView(null, 0);
  private _pipeline = new Pipeline();
  private _selection = new SelectionModel();
  private _metrics: RowMetrics = new FixedRowMetrics(0, DEFAULT_ROW_HEIGHT);
  private _scale = new ScrollScale();
  private _layers: GridLayer[] = layerFactories.map((create) => create());
  /** The pipeline's last result, before layers transformed it. */
  private _pipelineView: RowView | null = null;
  private _revealOnFocus = true;

  // Requested (raw) and resolved (validated against the columns) sort and filters
  private _sortInput: unknown = [];
  private _filtersInput: unknown = {};
  private _sort: AeGridSortItem[] = [];
  private _filters: AeGridFilters = {};
  private _quickFilter = '';
  private _sortIndex = new Map<string, number>();
  private _modelsDirty = false;
  private _pipelineDirty = false;
  private _pendingView: unknown = undefined;
  private _pendingSelection: readonly unknown[] | null = null;

  // Change reporting
  private _sortBaseline = '[]';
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
  private _colGroups = this._layers.find(
    (layer) => layer.name === 'column-groups',
  ) as ColumnGroupsLayer;
  /** Header rows above the column header row, and their height in CSS pixels. */
  private _headerRows = 0;
  private _headerOffset = 0;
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
  private _cfn = this._layers.find(
    (layer) => layer.name === 'context-find-notes',
  ) as unknown as ContextFindNotesLayer;
  /** A layer computes in slices on the main thread (`GridHost.setWorking`). */
  private _working = false;
  // Fill, batch editing, richer editors and cell renderers slice (internal/sheet.ts)
  private _sheet = this._layers.find((layer) => layer.name === 'sheet') as SheetLayer;
  private _cellWidget: CellWidget | null = null;
  // Advanced filter slice (the behavior lives in internal/advanced-filter.ts)
  private _advanced = this._layers.find(
    (layer) => layer.name === 'advanced-filter',
  ) as AdvancedFilterLayer;

  constructor() {
    super();
    this.loading = false;
    this.filterRow = false;
    // Calculated columns slice: results are computed by the pipeline; when they arrive, cells
    // that were painted without them are painted again.
    this._formulas.attach(this._pipeline, this._messages.text);
    this._pipeline.onCalcChange = () => {
      this._contentVersion++;
    };
    // Advanced filter slice: a change of the advanced filter or the row filter is a filter change.
    this._advanced.onChange = (source) => {
      this._pipelineDirty = true;
      this._filterFlag = source;
      this.requestUpdate();
    };
    // Column groups slice: a collapsed group leaves columns out of the layout.
    this._columns.suppressor = (shown) => this._colGroups.suppressed(shown);
    this._colGroups.onToggle = (detail) => {
      this._columns.refresh();
      this._viewFlag = { reason: 'column-groups', source: detail.source };
      this.requestUpdate();
      this._emit<AeGridColumnGroupToggleEventDetail>('ae-grid-column-group-toggle', detail);
    };
  }

  // ---------------------------------------------------------------- properties

  /** Column definitions as JSON. Invalid entries are ignored with a console warning. */
  get columns(): AeGridColumn[] {
    return this._columnsInput;
  }

  set columns(value: AeGridColumn[]) {
    const old = this._columnsInput;
    this._columnsInput = value;
    this._columns.setDefs(value);
    this._formatter.reset();
    this._contentVersion++;
    this._modelsDirty = true;
    this._pipelineDirty = true;
    this._viewBaseline = null;
    if (this._pendingView !== undefined && this._columns.all.length > 0) {
      const view = this._pendingView;
      this._pendingView = undefined;
      this._applyViewInput(view);
    }
    this.requestUpdate('columns', old);
  }

  /** Rows: an array of objects, or `{ columns, rowCount }` with one array or typed array per field. */
  get data(): AeGridData {
    return this._dataInput;
  }

  set data(value: AeGridData) {
    const old = this._dataInput;
    this._dataInput = value;
    this._setSource();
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
    return this._sort.map((item) => ({ ...item }));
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
    if (this._columns.all.length === 0 && value !== null && value !== undefined) {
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
    if (next === 'none') this._selection.clear();
    else if (next === 'single' && this._selection.count > 1) {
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
    if (this._source.rowCount === 0 && value.length > 0) {
      // Data may be assigned after the selection.
      this._pendingSelection = value;
      return;
    }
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
    return this._layers.find((layer) => layer.name === 'grouping') as GroupingLayer;
  }

  /** All filtered data rows, whether or not they are displayed (rows of collapsed groups are not). */
  private get _dataView(): RowView {
    return this._pipelineView ?? this._view;
  }

  /** Number of data rows that pass the filters, whether or not they are inside collapsed groups. */
  get filteredRowCount(): number {
    return this._dataView.rowCount;
  }

  /**
   * Group levels, outermost first: `[{ column: 'country' }, { column: 'city' }]`. Rows are shown
   * under group rows that expand and collapse. Assigning validates against the columns.
   */
  get group(): AeGridGroupItem[] {
    return this._grouping.group(this._columns);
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

  /** Expand every group. */
  expandAll(): void {
    this._grouping.setAll(true, 'api');
    this.requestUpdate();
  }

  /** Collapse every group. */
  collapseAll(): void {
    this._grouping.setAll(false, 'api');
    this.requestUpdate();
  }

  /**
   * Expand or collapse the group row at a display index. Returns false when the row there is not
   * a group row.
   */
  setRowExpanded(rowIndex: number, expanded: boolean): boolean {
    if (!Number.isInteger(rowIndex)) return false;
    return this._grouping.setRowExpanded(rowIndex, !!expanded, 'api');
  }

  /**
   * Expand or collapse the group with this key path (outermost key first), for example
   * `['Norway', 'Oslo']`. A path that matches no current group is remembered and applied when
   * the group appears.
   */
  setGroupExpanded(path: AeGridGroupKey[], expanded: boolean): void {
    this._grouping.setGroupExpanded(path, !!expanded, 'api');
    this.requestUpdate();
  }

  /** What is displayed at an index: a data row, a group row or the grand-total row. */
  getRowKind(rowIndex: number): 'data' | 'group' | 'total' | null {
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this._view.rowCount) return null;
    const kind = this._view.kindAt(rowIndex);
    return kind === ROW_GROUP ? 'group' : kind === ROW_TOTAL ? 'total' : 'data';
  }

  // ---------------------------------------------------------------- end grouping slice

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
    this._columns.refresh();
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
    const digits = String(Math.max(1, this._view.rowCount)).length;
    this._columns.setRowColumns(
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
   * an open editor holds an invalid value. Needs a rendered grid.
   */
  openContextMenu(rowIndex: number, columnId: string): boolean {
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

  /** Open the find bar, as Ctrl/⌘+F does, and move focus into it. Needs a rendered grid. */
  openFind(): void {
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

  /** Show the note of a cell of the current view in its popover. False when the cell has none. */
  showNote(rowIndex: number, columnId: string): boolean {
    return this._cfn.notes.show(rowIndex, columnId);
  }

  /** Open the note editor on a cell of the current view, as Shift+F2 does. */
  editNote(rowIndex: number, columnId: string): boolean {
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
    return this._advanced.get(this._columns);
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

  /** Open the advanced filter builder. Needs a rendered grid. */
  openAdvancedFilter(): void {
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
    return this._layers.find((layer) => layer.name === 'side-bar') as SideBarLayer;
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

  // ---------------------------------------------------------------- calculated columns slice

  /** The calculated columns layer (internal/formulas.ts). */
  private get _formulas(): FormulasLayer {
    return this._layers.find((layer) => layer.name === 'formulas') as FormulasLayer;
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

  /** Number of rows in `data`. */
  get totalRowCount(): number {
    return this._source.rowCount;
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
      sort: this._sort.map((item) => ({ ...item })),
      filters: JSON.parse(JSON.stringify(this._filters)) as AeGridFilters,
      quickFilter: this._quickFilter,
      ...this._columns.getState(),
    };
    if (options && options.selection) view.selection = this.selectedRowIds;
    if (options && options.ranges) view.ranges = this.ranges;
    // Grouping slice: layers add their own keys (only when they differ from the default view).
    for (const layer of this._layers) Object.assign(view, layer.viewState?.(this._columns));
    return view;
  }

  /**
   * Resolves when pending sorting, filtering and rendering have finished and the DOM shows the
   * current state.
   */
  async whenIdle(): Promise<void> {
    do {
      await this.updateComplete;
      if (this._pending) await this._pending;
    } while (this._pending || this.isUpdatePending);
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
    return this._renderer?.cellElement(rowIndex, columnId) ?? null;
  }

  /** Index in the current view of the row with this id, or -1 when it is filtered out or unknown. */
  indexOfRow(rowId: AeGridRowId): number {
    if (typeof rowId !== 'string' && typeof rowId !== 'number') return -1;
    return this._view.viewIndexOf(this._source.indexOfId(rowId));
  }

  /** Scroll so that the row at `rowIndex` (index in the current view) is visible. */
  scrollToRow(rowIndex: number): void {
    if (!this._renderer || !Number.isFinite(rowIndex) || this._view.rowCount === 0) return;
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
   * `rowIndex` is an index in the current view; -1 addresses the header row.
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
    if (this._selection.clear()) this._selectionChanged(null, false, 'api');
  }

  /** Row ids of the current view from `start` (inclusive) to `end` (exclusive), in view order. */
  getRowIds(start = 0, end = this._view.rowCount): AeGridRowId[] {
    const out: AeGridRowId[] = [];
    const last = Math.min(this._view.rowCount, Math.floor(end));
    for (let i = Math.max(0, Math.floor(start)); i < last; i++) {
      // Grouping slice: group and total rows have no id and are left out.
      const id = this._rowIdAt(i);
      if (id !== null) out.push(id);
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
      // Grouping slice: group rows and the total row describe themselves.
      return this._grouping.describeRow(rowIndex, {
        format: (value, col) => this._formatter.text(value, col),
      });
    }
    const info = { rowId: this._source.rowId(source), data: this._source.row(source) };
    // Grouping slice: with tree data, a row also reports where it is in the tree.
    const tree = this._grouping.treeInfo(rowIndex);
    return tree ? { ...info, tree } : info;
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
    this._columns.setState({ ...this._columns.getState(), ...state });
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

  /** Return column order, widths, pins and visibility to what the column definitions say. */
  resetColumns(): void {
    resetColumnState(this._columnOps, 'api');
  }

  /** Open the menu of a column, anchored to its header. Needs a rendered grid. */
  openColumnMenu(columnId: string): void {
    columnUi(this)?.openMenu(columnId);
  }

  /** Open the filter panel of a column, anchored to its header. Needs a rendered grid. */
  openColumnFilter(columnId: string): void {
    columnUi(this)?.openFilter(columnId);
  }

  /** Open the column chooser: a searchable list of all columns with a checkbox each. */
  openColumnChooser(): void {
    columnUi(this)?.openChooser();
  }

  /** Close the open column menu, filter panel or column chooser, if any. */
  closePopups(): void {
    columnUi(this)?.close();
  }

  // ---------------------------------------------------------------- range selection, clipboard, export

  /** The ranges layer (internal/ranges.ts) implements everything in this section. */
  private get _ranges(): RangesApi {
    return this._layers.find((layer) => layer.name === 'ranges') as unknown as RangesApi;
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
    return this._editing ? this._editing.start(rowIndex, columnId) : false;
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
    return source >= 0 ? this._source.rowId(source) : null;
  }

  private _syncSelectColumn(): void {
    this._columns.setSelectColumn(this._checkboxSelection && this._selectionMode !== 'none');
  }

  private _setSource(): void {
    const previous = this._source;
    const activeId = this._activeSource >= 0 ? previous.rowId(this._activeSource) : null;
    const held = this._heldActive;
    const heldId = held && held.source >= 0 ? previous.rowId(held.source) : null;
    const selectedIds =
      this._rowId && this._selection.count > 0 ? this._selection.ids(previous) : null;
    // Calculated columns slice: the source also answers for columns that have a formula.
    this._source = this._formulas.wrap(createRowSource(this._dataInput, this._rowId));
    this._pipeline.setSource(this._source);
    this._selection.resize(this._source.rowCount);
    if (selectedIds) this._selection.setIds(this._source, selectedIds);
    if (this._pendingSelection && this._source.rowCount > 0) {
      this._selection.setIds(this._source, this._pendingSelection);
      this._pendingSelection = null;
    }
    this._selectionVersion++;
    if (activeId !== null) this._activeSource = this._source.indexOfId(activeId);
    if (held) held.source = heldId !== null ? this._source.indexOfId(heldId) : -1;
    const plain =
      !this._modelsDirty &&
      this._sort.length === 0 &&
      !this._quickFilter &&
      Object.keys(this._filters).length === 0 &&
      // Grouping slice: a layer that shapes the rows has nothing to show before the pipeline ran.
      !this._layers.some((layer) => layer.shapesRows?.(this._columns));
    this._pipelineView = null;
    // With sorting or filtering active there is nothing valid to show until the pipeline has run.
    this._view = plain
      ? new IndexView(null, this._source.rowCount)
      : new IndexView(new Uint32Array(0), 0);
    this._placeholder = !plain;
    this._contentVersion++;
    this._pipelineDirty = true;
  }

  /** Validate the requested sort and filters against the current columns. */
  private _resolveModels(): void {
    if (!this._modelsDirty) return;
    this._modelsDirty = false;
    const sort = normalizeSort(this._sortInput, this._columns);
    const filters = normalizeFilters(this._filtersInput, this._columns);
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
    this._columns.setState(view);
    this._sortInput = view.sort;
    this._filtersInput = view.filters;
    this._modelsDirty = true;
    const quick = normalizeQuickFilter(view.quickFilter);
    if (quick !== this._quickFilter) {
      this._quickFilter = quick;
      this._pipelineDirty = true;
    }
    if (Array.isArray(view.selection)) this.selectedRowIds = view.selection as AeGridRowId[];
    if (Array.isArray(view.ranges)) this.ranges = view.ranges as AeGridRange[];
    // Grouping slice: layers take their own keys of the view.
    for (const layer of this._layers) {
      if (layer.applyView?.(view)) this._pipelineDirty = true;
    }
    // Column groups slice: collapsed groups decide which columns are laid out.
    this._columns.refresh();
    this._sortFlag = this._filterFlag = 'api';
    this._viewFlag = { reason: 'view', source: 'api' };
    this.requestUpdate();
  }

  private _setSort(sort: AeGridSortItem[], source: AeGridChangeSource): void {
    this._sortInput = sort;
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

  private _runPipeline(): void {
    const sort: SortSpec[] = [];
    for (const item of this._sort) {
      const col = this._columns.get(item.column);
      if (col) sort.push({ col, direction: item.direction, nulls: item.nulls ?? 'last' });
    }
    const filters: FilterSpec[] = [];
    for (const id of Object.keys(this._filters)) {
      const col = this._columns.get(id);
      if (col) filters.push({ col, filter: this._filters[id] });
    }
    const query: PipelineQuery = {
      sort,
      filters,
      quickFilter: this._quickFilter,
      quickFilterCols: this._quickFilter ? this._columns.all.filter((col) => col.filterable) : [],
      locale: this._formatter.resolvedLocale,
    };
    // Grouping slice: layers add their part of the query.
    for (const layer of this._layers) layer.extendQuery?.(query, this._columns);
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
    this._pipelineView = pipelineView;
    let view = pipelineView;
    for (const layer of this._layers) {
      if (layer.transformView) view = layer.transformView(view);
    }
    this._view = view;
    this._contentVersion++;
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
    const sortJson = JSON.stringify(this._sort);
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
      const state = layer.filterState?.(this._columns);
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
    const before = this._selection.count ? JSON.stringify(this._selection.indices()) : '[]';
    const list = this._selectionMode === 'single' ? ids.slice(0, 1) : ids;
    if (this._selectionMode === 'none' && ids.length) {
      warn('selectedRowIds needs selectionMode "single" or "multiple"');
      return;
    }
    this._selection.setIds(this._source, list);
    const after = this._selection.count ? JSON.stringify(this._selection.indices()) : '[]';
    if (before !== after) this._selectionChanged(null, this._selection.count > 0, 'api');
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
    if (source < 0 || this._selectionMode === 'none') return;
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
    if (this._selectionMode !== 'multiple' || anchor < 0) {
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
    if (source < 0) return;
    this._selection.anchor = source;
    if (this._selection.count === 1 && this._selection.has(source)) return;
    this._selection.clear();
    this._selection.set(source, true);
    this._selectionChanged(this._source.rowId(source), true, 'user');
  }

  private _toggleAll(source: AeGridChangeSource): void {
    if (this._selectionMode !== 'multiple') return;
    const all = this._computeHeaderCheck() === 'true';
    const rows = this._dataView;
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
    if (this._selection.count > 0 && total > 0) {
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
    if (this._activeRow < HEADER_ROW) this._activeRow = HEADER_ROW;
  }

  private get _bodyHeight(): number {
    return Math.max(
      0,
      this._viewportHeight - this._headerHeight - this._headerExtra - this._headerOffset,
    );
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
    const bottom = top + this._metrics.height(viewIndex);
    const viewTop = this._scale.virtualTop;
    const height = this._bodyHeight;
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
    const changed = row !== this._activeRow || colId !== this._activeColId;
    this._heldActive = null;
    this._activeRow = row;
    this._activeColId = colId;
    this._activeSource = row >= 0 ? this._view.sourceAt(row) : -1;
    if (!this._renderer) return;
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
          ? this._source.value(this._activeSource, laid.col)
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
        if (!ctrl || this._selectionMode !== 'multiple') return;
        if (this._selection.setRange(this._dataView, 0, this._dataView.rowCount - 1, true)) {
          this._selectionChanged(null, true, 'user');
        }
        event.preventDefault();
        return;
      default:
        return;
    }
    event.preventDefault();
    this._setActive(row, layout.cols[col].col.id, true);
  };

  private _onPointerDown = (event: PointerEvent): void => {
    const hit = this._renderer?.hit(event.composedPath()) ?? null;
    for (const layer of this._layers) {
      if (layer.pointerdown && layer.pointerdown(event, hit && { row: hit.row, col: hit.col })) {
        return;
      }
    }
    if (!hit || event.button !== 0) return;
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
      value: source >= 0 && !col.special ? this._source.value(source, col) : undefined,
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
    if (this._pipelineDirty) this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    clearTimeout(this._reanchorTimer);
    cancelAnimationFrame(this._scrollFrame);
    if (this._pending) {
      // The worker is released with its result; compute again when reconnected.
      this._pending = null;
      this._pipelineDirty = true;
    }
    this._pipeline.dispose();
    for (const layer of this._layers) layer.disconnect?.();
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
    const busy = this.loading || this._pending !== null || this._working;
    if (busy) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
    this._syncMultiselectable();
    this._paint();
    this._flushChanges();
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

  private _measure(): boolean {
    const width = this._viewport.clientWidth;
    const height = this._viewport.clientHeight;
    if (width === this._viewportWidth && height === this._viewportHeight) return false;
    this._viewportWidth = width;
    this._viewportHeight = height;
    return true;
  }

  /** Size the scrollable area. Runs before every paint; does nothing when sizes are unchanged. */
  private _syncGeometry(): void {
    // Row features slice: the row number column is as wide as the largest number needs.
    if (this._rowNumbers) this._syncRowColumns();
    const layout = this._columns.layout;
    const count = this._view.rowCount;
    const key = `${count}|${this._rowHeight}|${this._headerHeight}|${this._headerExtra}|${this._headerRows}|${this._headerOffset}|${this._bodyHeight}|${layout.totalWidth}|${layout.cols.length}`;
    if (key === this._geometryKey) return;
    this._geometryKey = key;
    if (this._metrics.count !== count || this._metrics.height(0) !== this._rowHeight) {
      this._metrics = new FixedRowMetrics(count, this._rowHeight);
    }
    const physical = this._scale.resize(this._metrics.total, this._bodyHeight);
    this._base.style.setProperty('--_rh', `${this._rowHeight}px`);
    this._base.style.setProperty(
      '--_hh',
      `${this._headerHeight + this._headerExtra + this._headerOffset}px`,
    );
    // Column groups slice: the part of the header above the column header row.
    this._base.style.setProperty('--_gh', `${this._headerOffset}px`);
    this._canvas.style.width = `${layout.totalWidth}px`;
    this._body.style.height = `${this._scale.bodyHeight}px`;
    this.setAttribute('aria-rowcount', String(count + 1 + this._headerRows));
    this.setAttribute('aria-colcount', String(layout.cols.length));
    this._applyScrollTop(physical);
    // Sizes changed, so scrollbars may have appeared or gone.
    this._measure();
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
        return grid._dataView;
      },
      get source() {
        return grid._source;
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
      cellElement: (row, colId) => renderer.cellElement(row, colId),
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
      distinct: (col, limit) => grid._pipeline.distinct(col, limit),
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
      // Column groups, row features, touch, localisation and busy slice
      get headerRows() {
        return grid._headerRows;
      },
      get headerOffset() {
        return grid._headerOffset;
      },
      setHeaderRows: (rows, height) => {
        const count = Number.isFinite(rows) ? Math.min(16, Math.max(0, Math.floor(rows))) : 0;
        const offset = Number.isFinite(height) ? Math.min(4000, Math.max(0, height)) : 0;
        if (count === grid._headerRows && offset === grid._headerOffset) return;
        grid._headerRows = count;
        grid._headerOffset = offset;
        // Called from afterPaint, inside an update; the next one starts right after it.
        queueMicrotask(() => grid.requestUpdate());
      },
      columnGroupPath: (columnId) => grid._colGroups.pathOf(columnId),
      msg: grid._messages.text,
      addCellDecor: (decor) => {
        grid._cellDecors.push(decor);
      },
      moveSourceRow: (from, to) => grid._moveSourceRow(from, to),
      setCellRanges: (ranges, source) => grid._ranges.setRanges(ranges, source),
      // Context menu, find and notes slice
      get contentVersion() {
        return grid._contentVersion;
      },
      setWorking: (working) => {
        if (working === grid._working) return;
        grid._working = working;
        grid.requestUpdate();
      },
      // Fill, batch editing, richer editors and cell renderers slice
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
      setCellWidget: (widget) => {
        grid._cellWidget = widget;
      },
    };
  }

  private _text = (sourceIndex: number, col: Col): string =>
    // Batch editing slice: a staged value is what the cell shows.
    this._formatter.text(this._shownSource().value(sourceIndex, col), col);

  /** Batch editing slice: the rows with staged values over stored ones, for copy and export. */
  private _shown: { base: RowSource; view: RowSource } | null = null;

  private _shownSource(): RowSource {
    const base = this._source;
    if (this._sheet.batch.count === 0) return base;
    if (!this._shown || this._shown.base !== base) {
      const batch = this._sheet.batch;
      const view = Object.create(base) as RowSource;
      Object.defineProperty(view, 'value', {
        value: (sourceIndex: number, col: Col) => batch.value(sourceIndex, col, base),
      });
      this._shown = { base, view };
    }
    return this._shown.view;
  }

  private _isSelected = (sourceIndex: number): boolean => this._selection.has(sourceIndex);

  /** Row features slice: text of a cell of one of the grid's own columns. */
  private _specialText = (viewIndex: number, col: Col): string =>
    col.special === 'rownum' ? String(viewIndex + 1) : '';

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
      source: this._source,
      metrics: this._metrics,
      virtualTop: this._scale.virtualTop,
      scrollOffset: this._scale.offset,
      scrollX: this._scrollX,
      bodyHeight: this._bodyHeight,
      viewportWidth: this._viewportWidth,
      activeRow: this._activeRow,
      activeColId: this._activeColId,
      contentVersion: this._contentVersion,
      text: this._text,
      isSelected: this._isSelected,
      selectable: this._selectionMode !== 'none',
      sortStateOf: this._sortStateOf,
      headerCheck: this._selectionMode === 'multiple' ? this._computeHeaderCheck() : null,
      cellSelected: this._cellSelected ?? undefined,
      cellReadOnly: this._cellReadOnly,
      headerRows: this._headerRows,
      specialText: this._specialText,
      cellDecor:
        this._cellDecors.length === 0
          ? null
          : this._cellDecors.length === 1
            ? this._cellDecors[0]
            : this._decorAll,
      cellWidget: this._cellWidget,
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
    this._syncGeometry();
    if (this._followActive) {
      // The active row moved (sort, filter, new data); keep a focused cell in sight.
      this._followActive = false;
      if (cellHadFocus && this._activeRow >= 0) this._revealRow(this._activeRow);
    }
    const state = this._state();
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
  }

  protected render() {
    const empty = !this.loading && this._pending === null && this._view.rowCount === 0;
    return html`
      <div class="base" part="base">
        <div class="viewport" part="viewport">
          <div class="canvas">
            <div class="header" part="header" role="rowgroup"></div>
            <div class="body" part="body" role="rowgroup"></div>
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
