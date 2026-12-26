/**
 * Column menus slice: the one path for moving, hiding, pinning, auto-sizing and resetting columns.
 * The header menu, drag and keyboard reordering, the column chooser and the public methods all
 * call these functions, so the events and their `source` are the same whoever asks.
 */
import type {
  AeGridChangeSource,
  AeGridColumnMoveEventDetail,
  AeGridColumnPinEventDetail,
  AeGridColumnResizeEventDetail,
  AeGridColumnVisibilityEventDetail,
} from '../types.js';
import { MAX_COLUMNS } from './columns.js';
import type { GridHost, LaidCol, RenderWindow } from './contracts.js';
import { describe, warn } from './warn.js';

/** The part of the host these operations need. It exists before the grid has rendered. */
export type ColumnOpsHost = Pick<GridHost, 'layout' | 'columnState' | 'setColumnState' | 'emit'>;

/** Widest a column is made by auto-sizing, whatever its own `maxWidth`. */
export const AUTO_SIZE_MAX_WIDTH = 800;
/** Room in a header for the sort indicator, the filter mark and the menu button. */
const HEADER_CONTROLS_WIDTH = 46;
/** Upper bound of text measurements in one auto-size call. */
const MEASURE_BUDGET = 40_000;
const MEASURE_TEXT_LENGTH = 400;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Move a column to a zero-based index of the column order (all columns, hidden ones included).
 * Returns whether the order changed.
 */
export function moveColumnTo(
  host: ColumnOpsHost,
  columnId: unknown,
  toIndex: unknown,
  source: AeGridChangeSource,
): boolean {
  const order = host.columnState().columnOrder;
  const from = typeof columnId === 'string' ? order.indexOf(columnId) : -1;
  if (from < 0) {
    warn(`moveColumn: unknown column ${describe(columnId)}`);
    return false;
  }
  if (typeof toIndex !== 'number' || toIndex !== toIndex) {
    warn(`moveColumn: the index must be a number, got ${describe(toIndex)}`);
    return false;
  }
  const to = clamp(Math.floor(toIndex), 0, order.length - 1);
  if (to === from) return false;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(to, 0, columnId as string);
  host.setColumnState({ columnOrder: next }, source);
  host.emit('ae-grid-column-move', {
    columnId: columnId as string,
    fromIndex: from,
    toIndex: to,
    columnOrder: next.slice(),
    source,
  } satisfies AeGridColumnMoveEventDetail);
  return true;
}

/** Move a column directly before or after another one. */
export function moveColumnBeside(
  host: ColumnOpsHost,
  columnId: string,
  targetId: string,
  after: boolean,
  source: AeGridChangeSource,
): boolean {
  const rest = host.columnState().columnOrder.filter((id) => id !== columnId);
  const at = rest.indexOf(targetId);
  if (at < 0 || columnId === targetId) return false;
  return moveColumnTo(host, columnId, after ? at + 1 : at, source);
}

/**
 * Hide or show columns. The last visible column is never hidden. Returns the ids whose
 * visibility changed.
 */
export function setColumnsHidden(
  host: ColumnOpsHost,
  columnIds: readonly unknown[],
  hidden: boolean,
  source: AeGridChangeSource,
): string[] {
  const state = host.columnState();
  const known = new Set(state.columnOrder);
  const hiddenIds = new Set(state.hidden);
  let visible = state.columnOrder.length - hiddenIds.size;
  const changed: string[] = [];
  for (const id of columnIds.slice(0, MAX_COLUMNS)) {
    if (typeof id !== 'string' || !known.has(id)) {
      warn(`setColumnVisible: unknown column ${describe(id)}`);
      continue;
    }
    if (hiddenIds.has(id) === hidden) continue;
    if (hidden) {
      if (visible <= 1) {
        warn('the last visible column cannot be hidden');
        continue;
      }
      hiddenIds.add(id);
      visible--;
    } else {
      hiddenIds.delete(id);
      visible++;
    }
    changed.push(id);
  }
  if (changed.length === 0) return changed;
  const list = state.columnOrder.filter((id) => hiddenIds.has(id));
  host.setColumnState({ hidden: list }, source);
  for (const id of changed) {
    host.emit('ae-grid-column-visibility', {
      columnId: id,
      visible: !hidden,
      hidden: list.slice(),
      source,
    } satisfies AeGridColumnVisibilityEventDetail);
  }
  return changed;
}

/** Pin a column to an edge, or unpin it with `null`. Returns whether anything changed. */
export function setColumnPinned(
  host: ColumnOpsHost,
  columnId: unknown,
  pin: unknown,
  source: AeGridChangeSource,
): boolean {
  const state = host.columnState();
  if (typeof columnId !== 'string' || !state.columnOrder.includes(columnId)) {
    warn(`setColumnPin: unknown column ${describe(columnId)}`);
    return false;
  }
  if (pin === undefined) pin = null;
  if (pin !== 'left' && pin !== 'right' && pin !== null) {
    warn(`setColumnPin: pin must be "left", "right" or null, got ${describe(pin)}`);
    return false;
  }
  const current = state.pinned.left.includes(columnId)
    ? 'left'
    : state.pinned.right.includes(columnId)
      ? 'right'
      : null;
  if (current === pin) return false;
  const pinned = {
    left: state.pinned.left.filter((id) => id !== columnId),
    right: state.pinned.right.filter((id) => id !== columnId),
  };
  if (pin) pinned[pin].push(columnId);
  host.setColumnState({ pinned }, source);
  // Report the lists as the view does: in column order.
  const after = host.columnState().pinned;
  host.emit('ae-grid-column-pin', {
    columnId,
    pin,
    pinned: { left: after.left.slice(), right: after.right.slice() },
    source,
  } satisfies AeGridColumnPinEventDetail);
  return true;
}

/**
 * Return order, widths, pins and visibility to the column definitions. Visibility and pin events
 * are emitted for the columns they changed for. Returns whether anything changed.
 */
export function resetColumnState(host: ColumnOpsHost, source: AeGridChangeSource): boolean {
  const before = host.columnState();
  host.setColumnState(
    { columnOrder: undefined, columnWidths: undefined, pinned: undefined, hidden: undefined },
    source,
  );
  const after = host.columnState();
  if (JSON.stringify(before) === JSON.stringify(after)) return false;
  const wasHidden = new Set(before.hidden);
  const isHidden = new Set(after.hidden);
  const pinOf = (state: typeof after, id: string) =>
    state.pinned.left.includes(id) ? 'left' : state.pinned.right.includes(id) ? 'right' : null;
  for (const id of after.columnOrder) {
    if (wasHidden.has(id) !== isHidden.has(id)) {
      host.emit('ae-grid-column-visibility', {
        columnId: id,
        visible: !isHidden.has(id),
        hidden: after.hidden.slice(),
        source,
      } satisfies AeGridColumnVisibilityEventDetail);
    }
    const pin = pinOf(after, id);
    if (pin !== pinOf(before, id)) {
      host.emit('ae-grid-column-pin', {
        columnId: id,
        pin,
        pinned: { left: after.pinned.left.slice(), right: after.pinned.right.slice() },
        source,
      } satisfies AeGridColumnPinEventDetail);
    }
  }
  return true;
}

let measureContext: CanvasRenderingContext2D | null | undefined;

function fontOf(element: Element | null, fallback: Element): { font: string; padding: number } {
  const style = getComputedStyle(element ?? fallback);
  return {
    font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
    padding: element
      ? (parseFloat(style.paddingInlineStart) || 0) + (parseFloat(style.paddingInlineEnd) || 0)
      : 24,
  };
}

/**
 * Fit columns to their header text and to the rows of the rendered window. Text is measured on a
 * canvas with the cells' font, so no cell has to exist for a column and nothing is laid out.
 * `columnIds` undefined means every visible, resizable column. Returns the ids that changed.
 */
export function autoSizeColumns(
  host: GridHost,
  columnIds: unknown,
  window: RenderWindow,
  source: AeGridChangeSource,
): string[] {
  const layout = host.layout;
  const targets: LaidCol[] = [];
  if (columnIds === undefined || columnIds === null) {
    for (const laid of layout.cols) {
      if (!laid.col.special && laid.col.resizable) targets.push(laid);
    }
  } else if (Array.isArray(columnIds)) {
    const seen = new Set<string>();
    for (const id of columnIds.slice(0, MAX_COLUMNS)) {
      const laid = typeof id === 'string' ? layout.byId.get(id) : undefined;
      if (!laid || laid.col.special) {
        warn(`autoSizeColumns: ${describe(id)} is not a visible column`);
      } else if (!seen.has(laid.col.id)) {
        seen.add(laid.col.id);
        targets.push(laid);
      }
    }
  } else {
    warn('autoSizeColumns: the column ids must be an array');
  }
  if (targets.length === 0) return [];
  if (measureContext === undefined) {
    measureContext = document.createElement('canvas').getContext('2d');
  }
  const context = measureContext;
  if (!context) return [];

  const header = fontOf(host.overlay.querySelector('.header-cell'), host.element);
  const body = fontOf(host.body.querySelector('.cell'), host.element);
  const widths = new Float64Array(targets.length);
  context.font = header.font;
  for (let t = 0; t < targets.length; t++) {
    const text = targets[t].col.header.slice(0, MEASURE_TEXT_LENGTH);
    widths[t] = context.measureText(text).width + HEADER_CONTROLS_WIDTH + header.padding;
  }
  if (window.firstRow >= 0) {
    const rowCap = clamp(Math.floor(MEASURE_BUDGET / targets.length), 10, 200);
    const last = Math.min(window.lastRow, window.firstRow + rowCap - 1, host.view.rowCount - 1);
    context.font = body.font;
    for (let row = window.firstRow; row <= last; row++) {
      const sourceIndex = host.view.sourceAt(row);
      if (sourceIndex < 0) continue;
      for (let t = 0; t < targets.length; t++) {
        const text = host.text(sourceIndex, targets[t].col);
        if (!text) continue;
        const width = context.measureText(text.slice(0, MEASURE_TEXT_LENGTH)).width + body.padding;
        if (width > widths[t]) widths[t] = width;
      }
    }
  }

  const state = host.columnState();
  const columnWidths = { ...state.columnWidths };
  const changed: string[] = [];
  for (let t = 0; t < targets.length; t++) {
    const col = targets[t].col;
    const width = clamp(
      Math.ceil(widths[t]) + 2,
      col.minWidth,
      Math.max(col.minWidth, Math.min(col.maxWidth, AUTO_SIZE_MAX_WIDTH)),
    );
    if (width !== columnWidths[col.id]) {
      columnWidths[col.id] = width;
      changed.push(col.id);
    }
  }
  if (changed.length === 0) return changed;
  host.setColumnState({ columnWidths }, source);
  for (const id of changed) {
    host.emit('ae-grid-column-resize', {
      columnId: id,
      width: columnWidths[id],
      source,
    } satisfies AeGridColumnResizeEventDetail);
  }
  return changed;
}
