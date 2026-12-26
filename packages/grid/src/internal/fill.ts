/**
 * Fill slice: the fill handle at the corner of the selected cells, the preview while it is
 * dragged, Ctrl/⌘+D and Ctrl/⌘+R, and the fill itself. A fill is a set of user edits: every cell
 * is held to its editor's rules through `GridHost.checkUserEdit`, the whole set is announced with
 * one cancelable `ae-grid-fill`, and what is left goes through `GridHost.applyUserEdits` as one
 * undo step. See "Fill" in INTERNALS.md.
 */
import type {
  AeGridFillChange,
  AeGridFillEventDetail,
  AeGridFillSkipped,
  AeGridResolvedRange,
} from '../types.js';
import { announce } from './announce.js';
import { Slicer } from './chunked.js';
import type { CellRef, Col, GridHost, LaidCol, RowSource, UserEdit } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import { fillSeries } from './fill-series.js';
import type { FillMode } from './fill-series.js';

/** Cells one fill writes at most; a larger target is cut to whole rows or columns. */
export const MAX_FILL_CELLS = 100_000;
/** Up to this many cells a fill is computed and applied in one task. */
const SYNC_FILL_CELLS = 5_000;
/** Cells handed to the editing layer per slice of a large fill. */
const APPLY_CHUNK = 2_000;
const MAX_SKIPPED_LISTED = 1_000;
/** Rows Ctrl+D looks through above a one-row selection for the row to copy. */
const MAX_ROW_SCAN = 1_000;
const EDGE = 12;
const MARGIN = 256;
const HANDLE = 9;
/** Quick slice: how far the pointer travels before a press on the handle is a drag. */
const DRAG_START = 3;

interface Bounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

type Direction = AeGridFillEventDetail['direction'];

interface Target {
  direction: Direction;
  bounds: Bounds;
}

/** The public properties of the element this module reads. */
interface GridProps {
  ranges: AeGridResolvedRange[];
  cellSelection: string;
}

export interface FillPart {
  enabled: boolean;
  /** Quick slice: a double click on the handle fills down to the end of the adjacent data. */
  doubleClick: boolean;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  pointerdown(event: PointerEvent): void;
  afterPaint(): void;
}

export function createFill(): FillPart {
  let host: GridHost | null = null;
  let enabled = false;
  let doubleClick = true;
  let handle: HTMLElement | null = null;
  let handleStyle = '';
  let preview: HTMLElement | null = null;
  let previewStyle = '';
  /** The last press came from a finger: the handle is larger and sits clear of the range handles. */
  let coarse = false;
  let running = false;
  let editableVersion = -1;
  let editableLayout: unknown = null;
  let editable = false;
  let drag: {
    source: Bounds;
    x: number;
    y: number;
    frame: number;
    target: Target | null;
    /** Quick slice: where the press was, and whether the pointer has left that spot. */
    startX: number;
    startY: number;
    moved: boolean;
  } | null = null;

  const props = (h: GridHost) => h.element as unknown as GridProps;
  const rtl = (h: GridHost) => getComputedStyle(h.element).direction === 'rtl';
  const count = (h: GridHost, value: number) => value.toLocaleString(h.locale);
  const cells = (h: GridHost, value: number) => h.msg('nCells', { count: count(h, value) }, value);

  function anyEditable(h: GridHost): boolean {
    // The columns on display can be another set altogether (the generated columns of a pivot),
    // whose layout counts its versions on its own.
    if (h.layout !== editableLayout || h.layout.version !== editableVersion) {
      editableLayout = h.layout;
      editableVersion = h.layout.version;
      editable = h.layout.cols.some((laid) => laid.col.editable && !laid.col.special);
    }
    // The rows of a pivot are aggregates: there is nothing to fill.
    return editable && !h.source.derived;
  }

  // ---------------------------------------------------------------- geometry

  /** The cells a fill starts from: the last cell range, else the active cell. */
  function sourceBounds(h: GridHost): Bounds | null {
    const rows = h.view.rowCount;
    if (rows === 0) return null;
    const ranges = props(h).cellSelection === 'range' ? props(h).ranges : [];
    const last = Array.isArray(ranges) ? ranges[ranges.length - 1] : undefined;
    if (last) {
      const a = h.layout.byId.get(last.startColumn);
      const b = h.layout.byId.get(last.endColumn);
      if (a && b && last.startRow < rows) {
        return {
          top: last.startRow,
          bottom: Math.min(last.endRow, rows - 1),
          left: Math.min(a.index, b.index),
          right: Math.max(a.index, b.index),
        };
      }
    }
    const active = h.active;
    if (!active || active.row < 0 || active.row >= rows || active.col.col.special) return null;
    // Cell spanning: the active cell is a whole cell, so the handle stands at the corner of the
    // merged cell and a fill continues after its last row (or column).
    const spans = h.spans;
    if (spans && spans.active) {
      const cell = spans.cellAt(active.row, active.col.index);
      return { top: cell.top, bottom: cell.bottom, left: cell.left, right: cell.right };
    }
    return {
      top: active.row,
      bottom: active.row,
      left: active.col.index,
      right: active.col.index,
    };
  }

  /** First and last layout index of the columns that hold data. */
  function dataColumns(h: GridHost): [number, number] {
    const cols = h.layout.cols;
    let first = 0;
    while (first < cols.length && cols[first].col.special) first++;
    let last = cols.length - 1;
    while (last >= first && cols[last].col.special) last--;
    return [first, last];
  }

  /** Inline offset inside the body of a column's start or end edge; null when it is out of sight. */
  function columnEdge(h: GridHost, laid: LaidCol, end: boolean): number | null {
    const layout = h.layout;
    const offset = laid.x + (end ? laid.width : 0);
    const leftCount = layout.left.length;
    if (laid.index < leftCount) return h.scrollX + offset;
    const bandEnd = h.scrollX + h.viewportWidth - layout.rightWidth;
    if (laid.index >= leftCount + layout.center.length) return bandEnd + offset;
    const at = layout.leftWidth + offset;
    return at < h.scrollX + layout.leftWidth || at > bandEnd ? null : at;
  }

  /**
   * Where a rectangle of cells is drawn inside the body, from metrics alone: the part near the
   * viewport, with the unpinned columns cut at the pinned regions. Null when nothing shows.
   */
  function boxStyle(h: GridHost, b: Bounds): string | null {
    const layout = h.layout;
    const cols = layout.cols;
    const leftCount = layout.left.length;
    const centerEnd = leftCount + layout.center.length - 1;
    const bandStart = h.scrollX + layout.leftWidth;
    const bandEnd = h.scrollX + h.viewportWidth - layout.rightWidth;
    const y0 = Math.max(h.metrics.top(b.top), h.virtualTop - MARGIN);
    const y1 = Math.min(
      h.metrics.top(b.bottom) + h.metrics.height(b.bottom),
      h.virtualTop + h.bodyHeight + MARGIN,
    );
    let x0 = Infinity;
    let x1 = -Infinity;
    if (b.left < leftCount) {
      const last = cols[Math.min(b.right, leftCount - 1)];
      x0 = h.scrollX + cols[b.left].x;
      x1 = h.scrollX + last.x + last.width;
    }
    if (b.right > centerEnd) {
      const first = cols[Math.max(b.left, centerEnd + 1)];
      x0 = Math.min(x0, bandEnd + first.x);
      x1 = Math.max(x1, bandEnd + cols[b.right].x + cols[b.right].width);
    }
    if (b.left <= centerEnd && b.right >= leftCount) {
      const first = cols[Math.max(b.left, leftCount)];
      const last = cols[Math.min(b.right, centerEnd)];
      const s = Math.max(layout.leftWidth + first.x, bandStart);
      const e = Math.min(layout.leftWidth + last.x + last.width, bandEnd);
      if (e > s) {
        x0 = Math.min(x0, s);
        x1 = Math.max(x1, e);
      }
    }
    if (!(y1 > y0) || !(x1 > x0)) return null;
    return `top:${y0 - h.scrollOffset}px;inset-inline-start:${x0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
  }

  /** The data cell under a point of the screen, from geometry alone; clamped to the grid. */
  function cellAt(h: GridHost, x: number, y: number): { row: number; index: number } | null {
    const layout = h.layout;
    const rows = h.view.rowCount;
    const [first, last] = dataColumns(h);
    if (rows === 0 || last < first) return null;
    const rect = h.body.getBoundingClientRect();
    const row = Math.max(0, Math.min(rows - 1, h.metrics.indexAt(y - rect.top + h.scrollOffset)));
    const inline = rtl(h) ? rect.right - x : x - rect.left;
    const inView = inline - h.scrollX;
    let list: readonly LaidCol[];
    let local: number;
    if (layout.left.length > 0 && inView < layout.leftWidth) {
      list = layout.left;
      local = inView;
    } else if (layout.right.length > 0 && inView >= h.viewportWidth - layout.rightWidth) {
      list = layout.right;
      local = inView - (h.viewportWidth - layout.rightWidth);
    } else if (layout.center.length > 0) {
      list = layout.center;
      local = inline - layout.leftWidth;
    } else {
      list = layout.left.length > 0 ? layout.left : layout.right;
      local = inView < layout.leftWidth ? inView : Infinity;
    }
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid].x <= local) lo = mid;
      else hi = mid - 1;
    }
    return { row, index: Math.min(last, Math.max(first, list[lo].index)) };
  }

  /** What dragging the handle to a cell fills: the rows or the columns beyond the source. */
  function targetFor(h: GridHost, source: Bounds, cell: { row: number; index: number }) {
    const dv =
      cell.row > source.bottom
        ? cell.row - source.bottom
        : cell.row < source.top
          ? cell.row - source.top
          : 0;
    const dh =
      cell.index > source.right
        ? cell.index - source.right
        : cell.index < source.left
          ? cell.index - source.left
          : 0;
    if (dv === 0 && dh === 0) return null;
    let vertical = dh === 0;
    if (dv !== 0 && dh !== 0) {
      // The longer way in pixels decides: one row down and three columns across is a fill across.
      const cols = h.layout.cols;
      let across = 0;
      const from = dh > 0 ? source.right + 1 : cell.index;
      const to = dh > 0 ? cell.index : source.left - 1;
      for (let i = from; i <= to; i++) across += cols[i].width;
      vertical = Math.abs(dv) * h.metrics.height(cell.row) >= across;
    }
    let target: Target;
    if (vertical) {
      target =
        dv > 0
          ? { direction: 'down', bounds: { ...source, top: source.bottom + 1, bottom: cell.row } }
          : { direction: 'up', bounds: { ...source, top: cell.row, bottom: source.top - 1 } };
    } else {
      target =
        dh > 0
          ? { direction: 'right', bounds: { ...source, left: source.right + 1, right: cell.index } }
          : { direction: 'left', bounds: { ...source, left: cell.index, right: source.left - 1 } };
    }
    return target;
  }

  // ---------------------------------------------------------------- handle and preview

  function hideHandle(): void {
    if (handle && handleStyle !== 'display:none') {
      handle.style.cssText = handleStyle = 'display:none';
    }
  }

  function layoutHandle(): void {
    const h = host as GridHost;
    if (!enabled || running || !anyEditable(h)) {
      hideHandle();
      return;
    }
    const b = drag ? drag.source : sourceBounds(h);
    if (!b) {
      hideHandle();
      return;
    }
    if (!handle) {
      handle = document.createElement('div');
      handle.className = 'fill-handle';
      handle.setAttribute('part', 'fill-handle');
      // Not in the accessibility tree: the keyboard fills with Ctrl+D and Ctrl+R.
      handle.setAttribute('aria-hidden', 'true');
      handle.addEventListener('pointerdown', onHandleDown);
      handle.addEventListener('click', (event) => event.stopPropagation());
      handle.addEventListener('dblclick', (event) => {
        // Not a double click on the cell under the handle (that would open its editor).
        event.stopPropagation();
        event.preventDefault();
        void fillToEnd();
      });
      h.body.appendChild(handle);
      handleStyle = '';
    }
    const cols = h.layout.cols;
    const end = columnEdge(h, cols[b.right], true);
    const y = h.metrics.top(b.bottom) + h.metrics.height(b.bottom);
    let x = end;
    if (coarse && end !== null) {
      // Fingers: below the middle of the range, clear of the range handles at its corners.
      const start = columnEdge(h, cols[b.left], false);
      if (start !== null) x = (start + end) / 2;
    }
    const shown = x !== null && y >= h.virtualTop - 1 && y <= h.virtualTop + h.bodyHeight + 1;
    const size = coarse ? 44 : HANDLE;
    const style = shown
      ? `top:${y - h.scrollOffset - size / 2}px;inset-inline-start:${(x as number) - size / 2}px`
      : 'display:none';
    if (style !== handleStyle) handle.style.cssText = handleStyle = style;
    handle.toggleAttribute('data-coarse', coarse);
  }

  function layoutPreview(): void {
    const h = host as GridHost;
    const target = drag ? drag.target : null;
    if (!target) {
      if (preview) {
        preview.remove();
        preview = null;
        previewStyle = '';
      }
      return;
    }
    if (!preview) {
      preview = document.createElement('div');
      preview.className = 'fill-preview';
      preview.setAttribute('part', 'fill-preview');
      preview.setAttribute('role', 'presentation');
      preview.setAttribute('aria-hidden', 'true');
      h.body.appendChild(preview);
      previewStyle = '';
    }
    const style = boxStyle(h, target.bounds) ?? 'display:none';
    if (style !== previewStyle) preview.style.cssText = previewStyle = style;
  }

  // ---------------------------------------------------------------- dragging

  function endDrag(): void {
    if (!drag) return;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    drag = null;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragCancel);
    window.removeEventListener('keydown', onDragKey, true);
    if (host) {
      host.overlay.removeAttribute('data-filling');
      layoutPreview();
      layoutHandle();
    }
  }

  function onHandleDown(event: PointerEvent): void {
    const h = host;
    if (!h || event.button !== 0 || running) return;
    const source = sourceBounds(h);
    if (!source) return;
    // A press on the handle is not a press on the cell under it.
    event.preventDefault();
    event.stopPropagation();
    endDrag();
    coarse = event.pointerType === 'touch';
    drag = {
      source,
      x: event.clientX,
      y: event.clientY,
      frame: 0,
      target: null,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    h.overlay.setAttribute('data-filling', '');
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragCancel);
    window.addEventListener('keydown', onDragKey, true);
  }

  function onDragMove(event: PointerEvent): void {
    if (!drag) return;
    if (event.buttons === 0 && event.pointerType === 'mouse') {
      // The release was missed (it happened outside the window).
      endDrag();
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    track();
  }

  function track(): void {
    const h = host;
    if (!drag || !h) return;
    // Quick slice: a press that stays where it is fills nothing (it may be half of a double
    // click, and the handle straddles the edge of the row below).
    if (!drag.moved) {
      drag.moved =
        Math.abs(drag.x - drag.startX) >= DRAG_START ||
        Math.abs(drag.y - drag.startY) >= DRAG_START;
    }
    const cell = drag.moved ? cellAt(h, drag.x, drag.y) : null;
    drag.target = cell ? targetFor(h, drag.source, cell) : null;
    layoutPreview();
    autoScroll();
  }

  function autoScroll(): void {
    const h = host;
    if (!drag || !h || drag.frame) return;
    const rect = h.body.getBoundingClientRect();
    const top = rect.top + h.virtualTop - h.scrollOffset;
    const bottom = top + h.bodyHeight;
    const inView = (rtl(h) ? rect.right - drag.x : drag.x - rect.left) - h.scrollX;
    const start = h.layout.leftWidth;
    const end = h.viewportWidth - h.layout.rightWidth;
    const speed = (depth: number, max: number) => Math.min(max, 4 + depth * 0.5);
    const maxY = Math.max(8, h.bodyHeight * 0.8);
    let dy = 0;
    if (drag.y < top + EDGE) dy = -speed(top + EDGE - drag.y, maxY);
    else if (drag.y > bottom - EDGE) dy = speed(drag.y - (bottom - EDGE), maxY);
    let dx = 0;
    if (inView < start + EDGE) dx = -speed(start + EDGE - inView, 80);
    else if (inView > end - EDGE) dx = speed(inView - (end - EDGE), 80);
    if (dx === 0 && dy === 0) return;
    drag.frame = requestAnimationFrame(() => {
      if (!drag || !host) return;
      drag.frame = 0;
      // By exact pixels through the grid: an assigned `scrollTop` is a proportional position
      // under scroll scaling.
      if (!host.scrollBy(dx, dy)) return;
      track();
    });
  }

  function onDragEnd(event: PointerEvent): void {
    const state = drag;
    if (!state) return;
    state.x = event.clientX;
    state.y = event.clientY;
    track();
    const target = state.target;
    endDrag();
    if (target) {
      void run(state.source, target, event.ctrlKey || event.metaKey || event.altKey, 'drag');
    }
  }

  function onDragCancel(): void {
    endDrag();
  }

  function onDragKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
  }

  // ---------------------------------------------------------------- the fill

  function rangeOf(h: GridHost, b: Bounds): AeGridResolvedRange {
    const cols = h.layout.cols;
    return {
      startRow: b.top,
      endRow: b.bottom,
      startColumn: cols[b.left].col.id,
      endColumn: cols[b.right].col.id,
    };
  }

  function textOf(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) {
      return value.getTime() === value.getTime() ? value.toISOString() : '';
    }
    return typeof value === 'object' ? '' : String(value);
  }

  /**
   * Fill `target` from `source`. Small fills finish before this returns; large ones are computed
   * and applied in slices. `copy` repeats the source whatever it holds (Ctrl+D, Ctrl+R).
   */
  async function run(
    source: Bounds,
    target: Target,
    toggle: boolean,
    trigger: AeGridFillEventDetail['trigger'],
    copy = false,
  ): Promise<void> {
    const h = host;
    if (!h || running) return;
    const data: RowSource = h.source;
    const view = h.view;
    const cols = h.layout.cols;
    const layoutVersion = h.layout.version;
    const vertical = target.direction === 'down' || target.direction === 'up';
    const backward = target.direction === 'up' || target.direction === 'left';
    const b = { ...target.bounds };
    let truncated = false;
    {
      const width = b.right - b.left + 1;
      const height = b.bottom - b.top + 1;
      if (width * height > MAX_FILL_CELLS) {
        truncated = true;
        if (vertical) {
          const keep = Math.max(1, Math.floor(MAX_FILL_CELLS / width));
          if (backward) b.top = b.bottom - keep + 1;
          else b.bottom = b.top + keep - 1;
        } else {
          const keep = Math.max(1, Math.floor(MAX_FILL_CELLS / height));
          if (backward) b.left = b.right - keep + 1;
          else b.right = b.left + keep - 1;
        }
      }
    }
    const total = (b.right - b.left + 1) * (b.bottom - b.top + 1);
    const slicer = total > SYNC_FILL_CELLS ? new Slicer(undefined, 8) : null;
    const stale = () => host !== h || h.source !== data || h.view !== view;
    running = true;
    hideHandle();
    try {
      const changes: AeGridFillChange[] = [];
      const origin = new Map<AeGridFillChange, UserEdit>();
      const skipped: AeGridFillSkipped[] = [];
      let skippedCount = 0;
      const modes = new Set<FillMode>();
      let seen = 0;
      const dataRow = (row: number): number => {
        if (view.kindAt(row) !== ROW_DATA) return -1;
        const index = view.sourceAt(row);
        return index >= 0 && data.isLoaded(index) ? index : -1;
      };
      const put = (row: number, index: number, col: Col, value: unknown): void => {
        const edit: UserEdit = { source: index, col, value, text: textOf(value) };
        const checked = h.checkUserEdit(edit);
        const rowId = data.rowId(index);
        if (checked.ok) {
          const change = { rowId, rowIndex: row, columnId: col.id, value: checked.value };
          changes.push(change);
          origin.set(change, edit);
        } else {
          skippedCount++;
          if (skipped.length < MAX_SKIPPED_LISTED) {
            skipped.push({ rowId, rowIndex: row, columnId: col.id, reason: checked.reason });
          }
        }
      };
      const seriesOf = (values: unknown[], type: Col['type']) => {
        const series = fillSeries(values, copy ? 'text' : type, toggle, backward);
        modes.add(series.mode);
        return series;
      };
      if (vertical) {
        for (let c = b.left; c <= b.right; c++) {
          const col = cols[c].col;
          if (col.special) continue;
          const values: unknown[] = [];
          for (let row = source.top; row <= source.bottom; row++) {
            const index = dataRow(row);
            if (index >= 0) values.push(h.value(index, col));
          }
          if (values.length === 0) continue;
          const series = seriesOf(values, col.type);
          let k = 0;
          for (
            let row = backward ? b.bottom : b.top;
            backward ? row >= b.top : row <= b.bottom;
            row += backward ? -1 : 1
          ) {
            const index = dataRow(row);
            // Group rows, the total row and rows that are not loaded take no value and no step.
            if (index < 0) continue;
            put(row, index, col, series.at(++k));
            if (slicer && (++seen & 255) === 0 && slicer.due) {
              await slicer.pause();
              if (stale()) return;
            }
          }
        }
      } else {
        const from = cols.slice(source.left, source.right + 1).map((laid) => laid.col);
        const type = from.every((col) => col.type === from[0].type) ? from[0].type : 'text';
        for (let row = b.top; row <= b.bottom; row++) {
          const index = dataRow(row);
          if (index < 0) continue;
          const series = seriesOf(
            from.map((col) => h.value(index, col)),
            type,
          );
          let k = 0;
          for (
            let c = backward ? b.right : b.left;
            backward ? c >= b.left : c <= b.right;
            c += backward ? -1 : 1
          ) {
            const col = cols[c].col;
            if (col.special) continue;
            put(row, index, col, series.at(++k));
          }
          if (slicer && (++seen & 63) === 0 && slicer.due) {
            await slicer.pause();
            if (stale()) return;
          }
        }
      }
      const mode: AeGridFillEventDetail['mode'] =
        modes.size === 1 ? ([...modes][0] as FillMode) : modes.size === 0 ? 'copy' : 'mixed';
      const detail: AeGridFillEventDetail = {
        source: rangeOf(h, source),
        target: rangeOf(h, b),
        direction: target.direction,
        mode,
        changes,
        skipped,
        skippedCount,
        truncated,
        trigger,
      };
      if (!h.emit('ae-grid-fill', detail, true) || stale()) return;

      // The changes as the listeners left them, by row id and column id, to source indices.
      const list = Array.isArray(detail.changes) ? detail.changes.slice(0, MAX_FILL_CELLS) : [];
      const edits: UserEdit[] = [];
      for (const change of list) {
        if (change === null || typeof change !== 'object') continue;
        const known = origin.get(change);
        if (known && known.col.id === change.columnId) {
          edits.push({ ...known, value: change.value, text: textOf(change.value) });
          continue;
        }
        const id = change.rowId;
        const index = typeof id === 'string' || typeof id === 'number' ? data.indexOfId(id) : -1;
        const col = typeof change.columnId === 'string' ? h.column(change.columnId) : undefined;
        if (index < 0 || !col || col.special) continue;
        edits.push({ source: index, col, value: change.value, text: textOf(change.value) });
      }
      let applied = 0;
      let wrote = false;
      for (let at = 0; at < edits.length; at += APPLY_CHUNK) {
        const result = h.applyUserEdits(edits.slice(at, at + APPLY_CHUNK), { join: at > 0 });
        // Null: the application applies edits itself (`editMode="request"` without a batch).
        if (!result) break;
        wrote = true;
        applied += result.applied;
        for (const refusal of result.rejected) {
          detail.skippedCount++;
          if (detail.skipped.length < MAX_SKIPPED_LISTED) {
            detail.skipped.push({
              rowId: data.rowId(refusal.edit.source),
              rowIndex: -1,
              columnId: refusal.edit.col.id,
              reason: refusal.reason,
            });
          }
        }
        if (slicer && at + APPLY_CHUNK < edits.length) {
          await slicer.pause();
          if (host !== h || h.source !== data) return;
        }
      }
      if (wrote) detail.applied = applied;
      // Like a spreadsheet, the source and what was filled are selected afterwards.
      if (
        trigger !== 'keyboard' &&
        props(h).cellSelection === 'range' &&
        h.layout.version === layoutVersion &&
        h.view === view
      ) {
        h.setCellRanges(
          [
            rangeOf(h, {
              top: Math.min(source.top, b.top),
              bottom: Math.max(source.bottom, b.bottom),
              left: Math.min(source.left, b.left),
              right: Math.max(source.right, b.right),
            }),
          ],
          'user',
        );
      }
      const skippedText = count(h, detail.skippedCount);
      if (truncated) {
        announce(h.msg('fillLimited', { count: count(h, MAX_FILL_CELLS) }));
      } else if (wrote) {
        announce(
          detail.skippedCount > 0
            ? h.msg('filledSkipped', { cells: cells(h, applied), count: skippedText })
            : h.msg('filled', { cells: cells(h, applied) }),
        );
      } else if (detail.skippedCount > 0) {
        announce(h.msg('fillSkipped', { count: skippedText }, detail.skippedCount));
      }
    } finally {
      running = false;
      if (host === h) layoutHandle();
    }
  }

  // ---------------------------------------------------------------- quick slice: double click

  /** Whether a cell holds something, as a spreadsheet user sees it. */
  function filledCell(value: unknown): boolean {
    return value !== null && value !== undefined && value !== '' && value === value;
  }

  /**
   * A double click on the handle: fill down from the selected cells to the end of the adjacent
   * data. "Adjacent" is the column before the selection (else the one after it): the fill ends
   * with the last row of the unbroken run of data rows below the selection in which that column
   * holds a value. With no data column beside the selection, it ends with the unbroken run of
   * data rows. At most `MAX_FILL_CELLS` cells: one row more is asked for than fit, so that the
   * fill says that it was cut.
   */
  async function fillToEnd(): Promise<void> {
    const h = host;
    if (!h || !enabled || !doubleClick || running || !anyEditable(h)) return;
    endDrag();
    const b = sourceBounds(h);
    if (!b) return;
    const view = h.view;
    const data = h.source;
    const cols = h.layout.cols;
    const [first, last] = dataColumns(h);
    const beside =
      b.left - 1 >= first
        ? cols[b.left - 1].col
        : b.right + 1 <= last
          ? cols[b.right + 1].col
          : null;
    const width = b.right - b.left + 1;
    const limit = Math.min(view.rowCount - 1, b.bottom + Math.floor(MAX_FILL_CELLS / width) + 1);
    const slicer = limit - b.bottom > SYNC_FILL_CELLS ? new Slicer(undefined, 8) : null;
    let end = b.bottom;
    for (let row = b.bottom + 1; row <= limit; row++) {
      if (view.kindAt(row) !== ROW_DATA) break;
      const index = view.sourceAt(row);
      if (index < 0 || !data.isLoaded(index)) break;
      if (beside && !filledCell(h.value(index, beside))) break;
      end = row;
      if (slicer && (row & 1023) === 0 && slicer.due) {
        await slicer.pause();
        if (host !== h || h.source !== data || h.view !== view || running) return;
      }
    }
    if (end === b.bottom) {
      announce(h.msg('fillNothingBelow'));
      return;
    }
    await run(
      b,
      { direction: 'down', bounds: { ...b, top: b.bottom + 1, bottom: end } },
      false,
      'double-click',
    );
  }

  /** Ctrl+D and Ctrl+R: copy the first row (column) of the selection into the rest of it. */
  function keyFill(h: GridHost, down: boolean): void {
    const b = sourceBounds(h);
    if (!b || !anyEditable(h)) return;
    let source: Bounds;
    let bounds: Bounds;
    if (down) {
      if (b.bottom > b.top) {
        source = { ...b, bottom: b.top };
        bounds = { ...b, top: b.top + 1 };
      } else {
        // One row: it takes the values of the data row above, as a spreadsheet does.
        let above = b.top - 1;
        const stop = Math.max(0, b.top - MAX_ROW_SCAN);
        while (above >= stop && h.view.kindAt(above) !== ROW_DATA) above--;
        if (above < stop || above < 0) return;
        source = { ...b, top: above, bottom: above };
        bounds = b;
      }
    } else if (b.right > b.left) {
      source = { ...b, right: b.left };
      bounds = { ...b, left: b.left + 1 };
    } else {
      const [first] = dataColumns(h);
      if (b.left - 1 < first) return;
      source = { ...b, left: b.left - 1, right: b.left - 1 };
      bounds = b;
    }
    void run(source, { direction: down ? 'down' : 'right', bounds }, false, 'keyboard', true);
  }

  return {
    get enabled(): boolean {
      return enabled;
    },

    set enabled(value: boolean) {
      if (value === enabled) return;
      enabled = value;
      if (!host) return;
      if (!enabled) endDrag();
      layoutHandle();
    },

    get doubleClick(): boolean {
      return doubleClick;
    },

    set doubleClick(value: boolean) {
      doubleClick = value;
    },

    connect(h: GridHost): void {
      host = h;
    },

    disconnect(): void {
      // Only what must not outlive the document: the drag and its listeners on `window`. The
      // handle is the grid's own element and stays (`connect` runs once).
      endDrag();
    },

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      const h = host;
      if (!h || !enabled || event.altKey || event.shiftKey) return false;
      if (!(event.ctrlKey || event.metaKey) || !active || active.row < 0) return false;
      const key = event.key.toLowerCase();
      if (key !== 'd' && key !== 'r') return false;
      // Claimed even when there is nothing to fill: the browser's own shortcut must not run.
      if (!running) keyFill(h, key === 'd');
      return true;
    },

    pointerdown(event: PointerEvent): void {
      // The handle follows the kind of pointer: large and centred for fingers.
      const touch = event.pointerType === 'touch';
      if (touch !== coarse && !drag) {
        coarse = touch;
        handleStyle = '';
      }
    },

    afterPaint(): void {
      if (!host) return;
      if (!enabled && !handle) return;
      layoutHandle();
      if (drag) layoutPreview();
    },
  };
}
