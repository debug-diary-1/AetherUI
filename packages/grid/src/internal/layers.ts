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
 * The feature layers of `<ae-grid>`. Each feature slice (cell editing, range selection, grouping,
 * header menus, ...) lives in its own module that exports a factory, and adds ONE line here. A
 * factory is called once per grid instance.
 *
 * THE ORDER IS BEHAVIOUR. `keydown` and `pointerdown` are offered to the layers in this order and
 * the first one that returns true owns the event; `afterPaint` runs in the same order. The rule:
 * **the narrower a layer's claim, the earlier it goes; the layer that claims keys everywhere goes
 * last.**
 *
 * 1. `groupingLayer` claims Enter, Space, ArrowLeft and ArrowRight without modifiers on a group
 *    row, and the backward arrow on the first cell of a row inside a group (it leads to the group
 *    row). It must be asked before editing (Enter must toggle the group, not start an edit) and
 *    before ranges (ArrowLeft/ArrowRight must collapse/expand, and Shift+Arrow on a group row has
 *    no cell to extend to).
 * 2. `editingLayer` claims Enter, F2, Delete, Backspace and printable keys, but only on data cells, and
 *    every key while an editor is open. It must be asked before ranges, which would otherwise
 *    take Escape (clear the range instead of cancelling the edit), Ctrl+A and the navigation keys.
 * 3. `columnMenuLayer` claims only chords on the header row: Alt+ArrowDown, Shift+F10,
 *    ContextMenu, F2 and Ctrl+Shift+ArrowLeft/ArrowRight. Before ranges, so a keyboard column move
 *    is never read as a range extension, and so its `afterPaint` (which reserves the filter row's
 *    height) has run when ranges positions its rectangles. Its popups and filter inputs stop their
 *    own key events, so no layer after it sees a key typed into them.
 * 4. `rangesLayer` goes last: it is the only layer with claims that are not tied to a kind of row
 *    (Escape while a range exists, Ctrl+A, Shift+navigation, and it clears the range on plain
 *    navigation), so everything more specific has had its turn before it.
 *
 * Rows 1 to 3 are almost disjoint by where the active cell is (group row, data cell, header). The
 * overlap is the tree cell of a tree row, a data cell on which grouping takes Enter and Space (on
 * a row with children) and the plain arrows that open, close or lead to the parent, before editing
 * sees them (F2 and typing still edit). Apart from that their order among each other documents
 * intent; all of them must precede ranges.
 *
 * `columnGroupsLayer` sits between editing and the column menu. Its only claim through `keydown`
 * is plain ArrowUp on a column header that has a group above it (focus then goes to the group's
 * header cell, which is the layer's own element and handles its own keys), so it is as narrow as
 * the column menu's and disjoint from it. It goes BEFORE the column menu because its `afterPaint`
 * reserves the group rows' height, which the column menu's popups and the ranges overlay are
 * placed under.
 *
 * `rowFeaturesLayer` claims Alt+ArrowUp/ArrowDown on a data row while `rowDrag` is on (no other
 * layer and not the grid use Alt with the vertical arrows on a body row), presses on its own drag
 * handle column, and Escape only while its tooltip shows. That last claim is why it must come
 * before ranges: Escape first dismisses the tooltip, and only the next one clears a range.
 *
 * `touchLayer` claims no key and no press (a touch on a cell is watched for a long press and
 * left to the grid). It is last because its `afterPaint` places the range handles from the ranges
 * that `rangesLayer` resolved in the same paint.
 *
 * `busyLayer` has no hooks besides `connect` and `disconnect` (it watches `aria-busy`), so its
 * place does not matter; it is last.
 *
 * `contextFindNotesLayer` (cell context menu, find in grid, cell notes) sits between grouping and
 * editing. Its claims are chords nothing else uses on a body row (Shift+F10 and ContextMenu, which
 * the column menu takes on the header only; Ctrl/⌘+F, F3 and Shift+F3 anywhere), Escape while one
 * of its own popovers shows, and Shift+F2 on a data cell. That last one is why it must come BEFORE
 * editing, whose F2 does not look at Shift. It takes Escape for the find bar only when there is no
 * cell range, so ranges still clears its range first. It goes after grouping, which has nothing in
 * common with it.
 * `sheetLayer` (fill handle, batch editing marks, cell renderers) is after `rangesLayer` and
 * `touchLayer`: the fill handle is placed from the ranges resolved in the same paint, and its key
 * claims are ones no layer before it answers: Ctrl/⌘+D and Ctrl/⌘+R on a data cell while
 * `fillHandle` is on (editing returns false for every Ctrl chord but Z and Y, ranges for every one
 * but A), and Enter or Space on a cell whose column shows a link or a button and that editing did
 * not take (the column is not editable). The handle takes its own presses.
 *
 * A layer that answers a plain navigation key by moving the active cell (grouping: from a row to
 * its group row or parent row) keeps the key from the layers after it. The grid then calls their
 * `navigated()`, which is how ranges still clears its range on that navigation.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  groupingLayer, // row groups, aggregates, grand total, tree data
  contextFindNotesLayer, // cell context menu, find in grid, cell notes
  editingLayer, // cell editors, edits, undo and redo
  columnGroupsLayer, // column groups: header rows above the column headers
  columnMenuLayer, // header menus, filter UI, column reorder/hide/pin, column chooser
  rowFeaturesLayer, // row drag handles and row moves, conditional formatting, cell tooltips
  rangesLayer, // cell ranges, clipboard, CSV/XLSX export
  touchLayer, // long-press cell ranges and range handles for touch
  busyLayer, // the visible busy indicator while the pipeline works
  sheetLayer, // fill handle, batch editing marks, cell renderers
  advancedFilterLayer, // advanced filter (builder, bar), row filter by id; claims no key or press
  sideBarLayer, // side bar with the Columns and Filters tool panels; claims no key or press
  formulasLayer, // calculated columns: plans formulas, describes error cells; claims no key or press
];
