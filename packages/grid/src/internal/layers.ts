import { busyLayer } from './busy.js';
import { columnGroupsLayer } from './column-groups.js';
import { columnMenuLayer } from './column-menu.js';
import { detailLayer } from './detail.js';
import type { GridLayer } from './contracts.js';
import { editingLayer } from './editing.js';
import { groupingLayer } from './grouping.js';
import { pivotLayer } from './pivot.js';
import { statusBarLayer } from './status-bar.js';
import { pinnedRowsLayer } from './pinned-rows.js';
import { rangesLayer } from './ranges.js';
import { remoteLayer } from './remote.js';
import { rowFeaturesLayer } from './row-features.js';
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
 * The three layers of the server-side rows, master/detail and pinned rows slices have claims as
 * narrow as rows 1 to 3 and sit between them:
 * - `remoteLayer` (after grouping): Enter and Space on a row that failed to load, a row kind of
 *   its own. Grouping is off while rows are remote, so the two never meet.
 * - `detailLayer` (before editing): Enter, Space and F2 on a data row's cell in the detail column.
 *   Editing would otherwise be asked first about Enter and F2 on a data cell.
 * - `pinnedRowsLayer` (after the column menu, before ranges): plain ArrowDown on the header or the
 *   last row and plain ArrowUp on the first row, when a band of pinned rows is there to go to.
 *   Before ranges, whose turn it would be on plain navigation. Keys pressed inside a band are
 *   stopped by the band and reach no layer.
 *
 * Rows 1 to 3 are almost disjoint by where the active cell is (group row, data cell, header). The
 * overlap is the tree cell of a tree row, a data cell on which grouping takes Enter and Space (on
 * a row with children) and the plain arrows that open, close or lead to the parent, before editing
 * sees them (F2 and typing still edit). Apart from that their order among each other documents
 * intent; all of them must precede ranges.
 *
 * 0. `pivotLayer` claims no keys and no presses. It is first because of `transformView`, which runs
 *    in this order too: it turns a pivot result into rows that it hands to `groupingLayer` as tree
 *    data, so it must run before the grouping layer flattens them. Its `afterPaint` (the header
 *    rows above the column headers, and with them the number of header rows) also runs before the
 *    layers that read row indices from the DOM.
 *
 * 5. `statusBarLayer` claims no keys and no presses and transforms nothing. It is last so that its
 *    `afterPaint` reads the ranges and the view after every other layer has settled them.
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
 * A layer that answers a plain navigation key by moving the active cell (grouping: from a row to
 * its group row or parent row) keeps the key from the layers after it. The grid then calls their
 * `navigated()`, which is how ranges still clears its range on that navigation.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  pivotLayer, // pivot mode: generated columns and rows, the header rows above the column headers
  groupingLayer, // row groups, aggregates, grand total, tree data
  remoteLayer, // server-side rows: block requests, placeholders, error rows with retry
  detailLayer, // master/detail: toggle column, taller rows, nested grid or field list
  editingLayer, // cell editors, edits, undo and redo
  columnGroupsLayer, // column groups: header rows above the column headers
  columnMenuLayer, // header menus, filter UI, column reorder/hide/pin, column chooser
  pinnedRowsLayer, // pinned rows: bands above and below the scrolling rows
  rowFeaturesLayer, // row drag handles and row moves, conditional formatting, cell tooltips
  rangesLayer, // cell ranges, clipboard, CSV/XLSX export
  touchLayer, // long-press cell ranges and range handles for touch
  statusBarLayer, // the status bar: it claims nothing and reads what the others left
  busyLayer, // the visible busy indicator while the pipeline works
];
