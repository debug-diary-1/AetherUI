import { advancedFilterLayer } from './advanced-filter.js';
import { busyLayer } from './busy.js';
import { columnGroupsLayer } from './column-groups.js';
import { columnMenuLayer } from './column-menu.js';
import { contextFindNotesLayer } from './context-find-notes.js';
import type { GridLayer } from './contracts.js';
import { editingLayer } from './editing.js';
import { formulasLayer } from './formulas.js';
import { groupingLayer } from './grouping.js';
import { rangesLayer } from './ranges.js';
import { rowFeaturesLayer } from './row-features.js';
import { sheetLayer } from './sheet.js';
import { sideBarLayer } from './side-bar.js';
import { touchLayer } from './touch.js';

/**
 * The feature layers of `<ae-grid>`. Each feature slice lives in its own module that exports a
 * factory, and adds ONE line here. A factory is called once per grid instance.
 *
 * THE ORDER IS BEHAVIOUR. `keydown` and `pointerdown` are offered to the layers in this order and
 * the first one that returns true owns the event; `afterPaint`, `extendQuery`, `transformView`
 * and the cell decorators (`GridHost.addCellDecor`) run in the same order. The rule: **the
 * narrower a layer's claim, the earlier it goes; the layer that claims keys everywhere goes last
 * among the layers that claim keys; layers whose `afterPaint` places something from another
 * layer's result go after that layer; layers without claims go at the end.** The reason for each
 * line is the comment on it; INTERNALS.md, "The layers together", has the same table with the
 * keys spelled out.
 *
 * What the order decides between the layers, key by key:
 *
 * - **Enter, Space, ArrowLeft, ArrowRight on a group row or a tree cell**: grouping, before
 *   editing would start an edit and before ranges would navigate.
 * - **F2 / Shift+F2**: Shift+F2 opens the note editor (context-find-notes), which is asked before
 *   editing because editing's F2 does not look at Shift. Plain F2 edits the cell.
 * - **Shift+F10 / ContextMenu**: on a body cell the cell context menu (context-find-notes), on a
 *   header cell the column menu; the two never see the same cell.
 * - **Ctrl/⌘+F, F3, Shift+F3**: find (context-find-notes); nothing else uses them.
 * - **Enter on a cell that shows a link or a button** (`column.cell`): editing declines it, also
 *   in an editable column, and the sheet layer performs the widget's action; F2 edits the cell.
 *   **Space** presses a button cell and toggles a `checkbox` editor cell (editing); on every
 *   other cell it is left to the grid, which selects the row.
 * - **Ctrl/⌘+D, Ctrl/⌘+R**: fill (sheet), only while `fillHandle` is on; editing declines every
 *   Ctrl chord but Z and Y, ranges every one but A.
 * - **Escape**, innermost first: a control that has focus handles its own (a submenu, then its
 *   menu; the list of an editor, then the editor; the note editor; the find bar; the builder).
 *   From a cell: the note popover (context-find-notes), then the cell tooltip (row features),
 *   then the cell range (ranges), and only then the find bar, which is asked through
 *   `fallbackKey` after every `keydown` declined.
 *
 * A layer that answers a plain navigation key by moving the active cell (grouping: from a row to
 * its group row or parent row) keeps the key from the layers after it. The grid then calls their
 * `navigated()`, which is how ranges still clears its range on that navigation.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  // Row groups, aggregates, grand total, tree data. First: its claims are tied to a kind of row
  // (Enter, Space and the horizontal arrows on a group row or a tree cell, the backward arrow on
  // the first cell of a grouped row), and Enter there must toggle, not edit.
  groupingLayer,
  // Cell context menu, find in grid, cell notes. Chords nothing else uses on a body row
  // (Shift+F10, ContextMenu, Ctrl/⌘+F, F3), Escape while its note popover shows, and Shift+F2,
  // which is why it is BEFORE editing: editing takes F2 whatever Shift says.
  contextFindNotesLayer,
  // Cell editors, edits, undo and redo. Enter, F2, Delete, Backspace and printable keys on a data
  // cell, Space on a `checkbox` editor cell, Ctrl/⌘+Z/Y. Before ranges, which would take Escape,
  // Ctrl+A and the navigation keys. It leaves Enter on link and button cells to the sheet layer.
  editingLayer,
  // Column groups: header rows above the column headers. Plain ArrowUp on a header under a
  // group. Before the column menu because its `afterPaint` reserves the group rows' height,
  // which the menu's popups and the ranges overlay are placed below.
  columnGroupsLayer,
  // Header menus, filter UI, column reorder/hide/pin, column chooser. Chords on the header row
  // only. Before ranges, so a keyboard column move is not a range extension and the filter
  // row's height is reserved before ranges positions its rectangles.
  columnMenuLayer,
  // Row drag handles and row moves, conditional formatting, cell tooltips. Alt+ArrowUp/Down on
  // a data row, presses on its handle column, Escape only while its tooltip shows: before
  // ranges, so Escape dismisses the tooltip first and a handle press starts no range drag.
  rowFeaturesLayer,
  // Cell ranges, clipboard, CSV/XLSX export. Last of the layers with key claims on any row:
  // Escape while a range exists, Ctrl/⌘+A, Shift+navigation; it clears the range on navigation.
  rangesLayer,
  // Long-press cell ranges and range handles for touch. No key and no press; after ranges
  // because its `afterPaint` places the handles from the ranges resolved in the same paint.
  touchLayer,
  // Fill handle, batch editing marks, cell renderers. After ranges and touch: the fill handle is
  // placed from the ranges of the same paint. Its keys are ones every layer before it declines:
  // Ctrl/⌘+D and Ctrl/⌘+R while `fillHandle` is on, Enter on a link or button cell, Space on a
  // button cell (before the grid's own Space, which selects the row).
  sheetLayer,
  // Advanced filter (builder, bar) and the row filter by id. No key and no press: its controls
  // are in the chrome beside the root wrapper and handle their own. It adds to the query.
  advancedFilterLayer,
  // Side bar with the Columns and Filters tool panels. No key and no press (chrome, as above).
  sideBarLayer,
  // Calculated columns: plans the formulas before each pipeline run, describes error cells
  // after a paint. No key and no press. After the sheet layer, so a staged cell is marked
  // before an error marker is described.
  formulasLayer,
  // The visible busy indicator. It has no hooks besides `connect` and `disconnect` (it watches
  // `aria-busy`), so its place does not matter; it is last.
  busyLayer,
];
