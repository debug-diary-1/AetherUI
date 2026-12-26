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
 * The feature layers of `<ae-grid>`. Each feature lives in its own module that exports a factory
 * and has ONE line here. A factory is called once per grid instance.
 *
 * THE ORDER IS BEHAVIOUR. `transformView`, `keydown`, `pointerdown` and `afterPaint` run in this
 * order, and the first layer that returns true from `keydown` or `pointerdown` owns the event.
 * Three rules give the order:
 *
 * A. Views are transformed from the data outwards: a layer that makes rows comes before the layer
 *    that arranges them.
 * B. The narrower a claim on keys, the earlier the layer; the layer that claims keys everywhere
 *    (ranges) comes after every layer that claims keys somewhere.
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
 *  4. `detailLayer`: Enter, Space and F2 on a data row's cell in the detail column. Before
 *     editing, which is asked about Enter and F2 on every data cell.
 *  5. `editingLayer`: Enter, F2, Delete, Backspace and printable keys on data cells, and every
 *     key while an editor is open. Before ranges, which would otherwise take Escape (clearing the
 *     range instead of cancelling the edit), Ctrl+A, Ctrl+X and the navigation keys.
 *  6. `columnGroupsLayer`: plain ArrowUp on a column header that has a header group above it
 *     (a column group, or a pivot key). Focus then goes to the group's cell, which is the layer's
 *     own element, handles its own keys and stops them. Before the column menu by rule C: its
 *     `afterPaint` sets the number of header rows, under which the menu's popups, the filter row
 *     and the ranges overlay are placed.
 *  7. `columnMenuLayer`: chords on the header row only (Alt+ArrowDown, Shift+F10, ContextMenu, F2,
 *     Ctrl+Shift+ArrowLeft/ArrowRight). Before ranges, so a keyboard column move is never read as
 *     a range extension and its `afterPaint` (the filter row's height) has run when ranges places
 *     its rectangles. Its popups and filter inputs stop their own keys.
 *  8. `pinnedRowsLayer`: plain ArrowDown on the header or the last row and plain ArrowUp on the
 *     first row, when a band of pinned rows (or the total row's band) is there to go to. Before
 *     ranges, whose turn it would be on plain navigation. Keys pressed inside a band are stopped
 *     by the band.
 *  9. `rowFeaturesLayer`: Alt+ArrowUp/ArrowDown on a data row while `rowDrag` is on, presses on
 *     its drag handles, and Escape only while its tooltip shows. Before ranges for that Escape:
 *     the first one closes the tooltip, the next one clears a range.
 * 10. `rangesLayer`: the only layer whose claims are not tied to a kind of row (Escape while a
 *     range exists, Ctrl+A, Ctrl+C/X/V, Shift+navigation; it clears the range on plain
 *     navigation). After every layer with keys of its own, by rule B.
 * 11. `touchLayer`: no keys; a touch on a cell is watched for a long press and left to the grid.
 *     After ranges by rule C: its `afterPaint` places the range handles from the rectangles
 *     ranges resolved in the same paint.
 * 12. `statusBarLayer`: no keys, no presses. After ranges by rule C: its `afterPaint` reads the
 *     ranges and the view once every other layer has settled them.
 * 13. `busyLayer`: no keys, no presses, and it draws from nothing another layer makes (it watches
 *     `aria-busy`); its place does not matter, so it is last.
 *
 * Layers 2 to 9 are almost disjoint by where the active cell is (group row, failed row, detail
 * cell, data cell, header cell, first or last row); where two overlap, the reason for their
 * order is given above. A layer that answers a plain navigation key by moving the active cell
 * (grouping: from a row to its group or parent row) keeps the key from the layers after it; the
 * grid then calls their `navigated()`, which is how ranges still clears its range.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  pivotLayer, // pivot mode: generated columns and rows, and the header groups above them
  groupingLayer, // row groups, aggregates, grand total, tree data
  remoteLayer, // server-side rows: block requests, placeholders, error rows with retry
  detailLayer, // master/detail: toggle column, taller rows, nested grid or field list
  editingLayer, // cell editors, edits, undo and redo
  columnGroupsLayer, // every header row above the column headers: column groups, pivot keys
  columnMenuLayer, // header menus, filter UI, column reorder/hide/pin, column chooser
  pinnedRowsLayer, // pinned rows: bands above and below the scrolling rows
  rowFeaturesLayer, // row drag handles and row moves, conditional formatting, cell tooltips
  rangesLayer, // cell ranges, clipboard, CSV/XLSX export
  touchLayer, // long-press cell ranges and range handles for touch
  statusBarLayer, // the status bar: it claims nothing and reads what the others left
  busyLayer, // the visible busy indicator while the pipeline works
];
