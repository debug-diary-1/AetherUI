import { advancedFilterLayer } from './advanced-filter.js';
import { busyLayer } from './busy.js';
import { chartsLayer } from './charts.js';
import { columnGroupsLayer } from './column-groups.js';
import { columnMenuLayer } from './column-menu.js';
import { componentsLayer } from './components-layer.js';
import { contextFindNotesLayer } from './context-find-notes.js';
import { detailLayer } from './detail.js';
import type { GridLayer } from './contracts.js';
import { editingLayer } from './editing.js';
import { formulasLayer } from './formulas.js';
import { groupingLayer } from './grouping.js';
import { pivotLayer } from './pivot.js';
import { statusBarLayer } from './status-bar.js';
import { pinnedRowsLayer } from './pinned-rows.js';
import { paginationLayer } from './pagination.js';
import { rangesLayer } from './ranges.js';
import { remoteLayer } from './remote.js';
import { rowFeaturesLayer } from './row-features.js';
import { rowTransferLayer } from './row-transfer.js';
import { sheetLayer } from './sheet.js';
import { sideBarLayer } from './side-bar.js';
import { spansLayer } from './spans.js';
import { touchLayer } from './touch.js';

/**
 * The feature layers of `<ae-grid>`. Each feature lives in its own module that exports a factory
 * and has ONE line here. A factory is called once per grid instance.
 *
 * THE ORDER IS BEHAVIOUR. `transformView`, `extendQuery`, `keydown`, `pointerdown`, `afterPaint`
 * and the cell decorators (`GridHost.addCellDecor`) run in this order, and the first layer that
 * returns true from `keydown` or `pointerdown` owns the event. After every `keydown` declined, the
 * layers are asked once more, in the same order, through `fallbackKey`. Three rules give the
 * order:
 *
 * A. Views are transformed from the data outwards: a layer that makes rows comes before the layer
 *    that arranges them.
 * B. The narrower a claim on keys, the earlier the layer; the layer that claims keys everywhere
 *    (ranges) comes after every layer that claims keys somewhere, and a layer whose keys every
 *    other layer declines may come after it.
 * C. A layer whose `afterPaint` reserves height, or decides what another layer measures or draws
 *    from, comes before that layer.
 *
 * In order:
 *
 *  1. `pivotLayer`: no keys, no presses. First by rule A: it turns a pivot result into rows that
 *     it hands to grouping as tree data, and it supplies the header groups of its generated
 *     columns to the column groups layer.
 *  2. `groupingLayer`: Enter, Space, ArrowLeft and ArrowRight without modifiers on a group row,
 *     the backward arrow on the first cell of a row inside a group, and the same keys on the tree
 *     cell of a tree row. Before editing (Enter toggles the group instead of starting an edit;
 *     F2 and typing still edit a tree cell) and before ranges (the arrows collapse and expand).
 *     Its `afterPaint` hands the total row to its band, which ranges and touch then draw over.
 *  3. `remoteLayer`: Enter and Space on a row that failed to load, a row kind of its own. After
 *     grouping by rule A (grouping, like pivot, is a no-op while rows are remote, so the two never
 *     meet on a key).
 *  4. `contextFindNotesLayer`: chords nothing else uses on a body row (Shift+F10 and ContextMenu
 *     for the cell context menu, Ctrl/⌘+F, F3 and Shift+F3 for find), Escape while its note
 *     popover shows, and Shift+F2 for a note. Before detail and editing by rule B: both take F2
 *     whatever Shift says. Through `fallbackKey` it closes the find bar on an Escape that no
 *     popover, tooltip or range took.
 *  5. `detailLayer`: Enter, Space and F2 on a data row's cell in the detail column. Before
 *     editing, which is asked about Enter and F2 on every data cell.
 *  6. `editingLayer`: Enter, F2, Delete, Backspace and printable keys on data cells, Space on a
 *     `checkbox` editor cell, and every key while an editor is open. It leaves Enter on a link or
 *     button cell to the sheet layer. Before ranges, which would otherwise take Escape (clearing
 *     the range instead of cancelling the edit), Ctrl+A, Ctrl+X and the navigation keys.
 *  7. `columnGroupsLayer`: plain ArrowUp on a column header that has a header group above it
 *     (a column group, or a pivot key). Focus then goes to the group's cell, which is the layer's
 *     own element, handles its own keys and stops them. Before the column menu by rule C: its
 *     `afterPaint` sets the number of header rows, under which the menu's popups, the filter row
 *     and the ranges overlay are placed.
 *  8. `columnMenuLayer`: chords on the header row only (Alt+ArrowDown, Shift+F10, ContextMenu, F2,
 *     Ctrl+Shift+ArrowLeft/ArrowRight). Before ranges, so a keyboard column move is never read as
 *     a range extension and its `afterPaint` (the filter row's height) has run when ranges places
 *     its rectangles. Its popups and filter inputs stop their own keys.
 *  9. `pinnedRowsLayer`: plain ArrowDown on the header or the last row and plain ArrowUp on the
 *     first row, when a band of pinned rows (or the total row's band) is there to go to. Before
 *     ranges, whose turn it would be on plain navigation. Keys pressed inside a band are stopped
 *     by the band.
 * 10. `rowFeaturesLayer`: Alt+ArrowUp/ArrowDown on a data row while `rowDrag` is on, presses on
 *     its drag handles, and Escape only while its tooltip shows. Before ranges for that Escape:
 *     the first one closes the tooltip, the next one clears a range.
 * 11. `rangesLayer`: the only layer whose claims are not tied to a kind of row (Escape while a
 *     range exists, Ctrl+A, Ctrl+C/X/V, Shift+navigation; it clears the range on plain
 *     navigation). After every layer with keys of its own, by rule B.
 * 12. `touchLayer`: no keys; a touch on a cell is watched for a long press and left to the grid.
 *     After ranges by rule C: its `afterPaint` places the range handles from the rectangles
 *     ranges resolved in the same paint.
 * 13. `sheetLayer` (fill handle, batch editing, richer editors, cell renderers): Ctrl/⌘+D and
 *     Ctrl/⌘+R while `fillHandle` is on, Enter on a link or button cell, Space on a button cell.
 *     Every layer before it declines those keys (editing every Ctrl chord but Z and Y, ranges
 *     every one but A, C, X and V), so by rule B it may come late; it comes after ranges and
 *     touch by rule C: the fill handle is placed from the ranges resolved in the same paint.
 * 14. `advancedFilterLayer`: no keys, no presses on cells (its bar and builder are in the chrome
 *     row and handle their own). Its `extendQuery` adds the advanced filter and the row filter.
 * 15. `sideBarLayer`: no keys, no presses on cells (chrome, as above). After the advanced filter:
 *     both draw into the chrome row, and the bar is laid out first.
 * 15a. `chartsLayer`: no keys, no presses on cells (its panels are chrome and handle their own
 *     keys). After the side bar: both draw into the chrome row and the charts take the room
 *     next to it. Before the status bar by rule C: a chart under the rows takes height off the
 *     wrapper the status bar is measured in. Its `afterPaint` only compares what the paint
 *     left (view, content version, layout) to decide whether a chart is computed again.
 * 16. `formulasLayer`: no keys, no presses. It wraps the row source with the calculated columns
 *     and plans them before each pipeline run. Its decorator comes after the others on purpose:
 *     a pending mark and a note are on the cell before a formula error is described.
 * 17. `statusBarLayer`: no keys, no presses. After ranges, sheet and the chrome layers by rule C:
 *     its `afterPaint` reads the ranges and the view once every other layer has settled them.
 * 18. `componentsLayer` (page-registered components): no keys, no presses on cells. After the
 *     status bar by rule C: its `afterPaint` puts the custom status items into the bar that layer
 *     made in the same paint, fills the header cells the column menu already labelled, and
 *     decides the custom overlay from what the element rendered. Its `disconnect` runs after
 *     every other layer's, so editors, menus and popups are closed before the components that
 *     are left are destroyed.
 * 19. `busyLayer`: no keys, no presses, and it draws from nothing another layer makes (it watches
 *     `aria-busy`); its place does not matter, so it is last.
 *
 * Quick slice, two layers that are in the array but not numbered above:
 *
 * - `rowTransferLayer`, right before `rowFeaturesLayer`: Alt+ArrowRight on a data row while
 *   `rowDrag` is on (nothing else uses Alt with a horizontal arrow on a body cell, rule B). Its
 *   `pointerdown` only starts watching a press on a drag handle and returns false, so row
 *   features still owns the press and the move inside the grid; it has to see the press first,
 *   which is why it is in front.
 * - `paginationLayer`, right before `rangesLayer`: Alt+PageDown and Alt+PageUp on any cell, a
 *   claim that is not tied to a kind of row, so by rule B it goes after the layers with narrower
 *   claims and before ranges, which would read a page key as navigation. It transforms no view:
 *   a page is a window over the view (`RowMetrics.page`), so rule A does not place it.
 *
 * What the order decides, key by key:
 *
 * - **Enter**: a group row or tree cell (grouping), a failed row (remote), the detail cell
 *   (detail), then editing, except on a link or button cell, where the sheet layer performs the
 *   widget and F2 edits.
 * - **Space**: a group row, a failed row, the detail cell, a `checkbox` editor cell (editing), a
 *   button cell (sheet); on every other cell it is left to the grid, which selects the row.
 * - **F2 / Shift+F2**: Shift+F2 on a data cell opens the note editor; plain F2 toggles the detail
 *   on the detail cell and edits everywhere else.
 * - **Shift+F10 / ContextMenu**: on a body cell the cell context menu, on a header cell the
 *   column menu; the two never see the same cell.
 * - **Ctrl/⌘+D, Ctrl/⌘+R**: fill (sheet), only while `fillHandle` is on.
 * - **Escape**, innermost first: a control that has focus handles its own (a submenu, then its
 *   menu; the list of an editor, then the editor; the note editor; the find bar; the builder).
 *   From a cell: the note popover, then the cell tooltip (row features), then the cell range
 *   (ranges), and only then the find bar (`fallbackKey`).
 *
 * Layers 2 to 10 are almost disjoint by where the active cell is (group row, failed row, detail
 * cell, data cell, header cell, first or last row); where two overlap, the reason for their
 * order is given above. A layer that answers a plain navigation key by moving the active cell
 * (grouping: from a row to its group or parent row) keeps the key from the layers after it; the
 * grid then calls their `navigated()`, which is how ranges still clears its range.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  pivotLayer, // pivot mode: generated columns and rows, and the header groups above them
  groupingLayer, // row groups, aggregates, grand total, tree data
  remoteLayer, // server-side rows: block requests, placeholders, error rows with retry
  spansLayer, // cell spanning: merged and wide cells; no keys, its paint hook settles the cells first
  contextFindNotesLayer, // cell context menu, find in grid, cell notes: before F2 is anyone's
  detailLayer, // master/detail: toggle column, taller rows, nested grid or field list
  editingLayer, // cell editors, edits, undo and redo
  columnGroupsLayer, // every header row above the column headers: column groups, pivot keys
  columnMenuLayer, // header menus, filter UI, column reorder/hide/pin, column chooser
  pinnedRowsLayer, // pinned rows: bands above and below the scrolling rows
  rowTransferLayer, // quick slice: rows dragged to another grid or element; see INTERNALS "Rows between grids"
  rowFeaturesLayer, // row drag handles and row moves, conditional formatting, cell tooltips
  paginationLayer, // quick slice: pages of rows and the pager (Alt+PageDown/PageUp); see INTERNALS "Pagination"
  rangesLayer, // cell ranges, clipboard, CSV/XLSX export
  touchLayer, // long-press cell ranges and range handles for touch
  sheetLayer, // fill handle, batch editing marks, richer editors, cell renderers
  advancedFilterLayer, // advanced filter (builder, bar) and the row filter by id
  sideBarLayer, // side bar with the Columns and Filters tool panels
  chartsLayer, // charts of the rows or the pivot, beside or under the rows; drawn by a module loaded on demand
  formulasLayer, // calculated columns: the source wrapper, the plan, error descriptions
  statusBarLayer, // the status bar: it claims nothing and reads what the others left
  componentsLayer, // page-registered components: header content, status items, overlays
  busyLayer, // the visible busy indicator while the pipeline works
];
