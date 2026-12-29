/**
 * Cell range selection, clipboard and export.
 *
 * One layer owns the ranges (state, keyboard, pointer, overlay, `aria-selected`) and, because
 * copy, paste and export all read "the selected cells or the view", the operations on them. The
 * formats themselves live in clipboard.ts, export-csv.ts and xlsx.ts.
 */
import type { AeGrid } from '../ae-grid.js';
import type {
  AeGridChangeSource,
  AeGridCopyEventDetail,
  AeGridCopyOptions,
  AeGridCopyResult,
  AeGridCsvExportOptions,
  AeGridCutEventDetail,
  AeGridCutResult,
  AeGridExportEventDetail,
  AeGridExportProgressEventDetail,
  AeGridExportStartEventDetail,
  AeGridPasteChange,
  AeGridPasteEventDetail,
  AeGridPasteOptions,
  AeGridPasteRejection,
  AeGridPdfExportOptions,
  AeGridRangeChangeEventDetail,
  AeGridResolvedRange,
  AeGridXlsxExportOptions,
} from '../types.js';
import { announce } from './announce.js';
import { rowNumberColumn } from './columns.js';
import { distinctCells, distinctParts } from './range-parts.js';
import type { Block, CellSnapshot } from './cell-io.js';
import {
  groupHeaderLines,
  groupHeaderRuns,
  rowTotal,
  SummaryText,
  walkChunked,
  walkSync,
} from './cell-io.js';
import { Slicer, abortError, abortable, fileOf } from './chunked.js';
import { ClipboardWriter, ValueParser, parseDelimited } from './clipboard.js';
import type {
  CellNote,
  CellRef,
  Col,
  ColumnLayout,
  GridHost,
  GridLayer,
  LaidCol,
  RowView,
  UserEdit,
} from './contracts.js';
import { MAX_CLEAR_CELLS, ROW_GROUP, ROW_TOTAL } from './contracts.js';
import { indicesOfIds } from './row-source.js';
import { CsvWriter } from './export-csv.js';
import { withNotesColumn } from './export-extras.js';
import { PDF_DEFAULT_MAX_PAGES, XLSX_MAX_OUTLINE } from './export-limits.js';
import { pdfWriter, xlsxWriter } from './export-writers.js';
import type { PdfFont } from './pdf-font.js';
import { describe as shownValue, warn } from './warn.js';

const MAX_RANGES = 64;
/** Up to this many cells a copy is built at once, inside the `copy` event. */
const SYNC_COPY_CELLS = 50_000;
/** A copy stops here; larger selections are cut to whole rows and the cut is announced. */
const MAX_COPY_CELLS = 20_000_000;
const MAX_HTML_CELLS = 200_000;
const MAX_PASTE_CELLS = 200_000;
const MAX_PASTE_CHARS = 16_000_000;
const MAX_EXPORT_CELLS = 50_000_000;
/** View rows that are counted one by one to know how many an export writes. */
const MAX_COUNTED_ROWS = 200_000;
/** Column ids an export's `columns` option is read for. */
const MAX_EXPORT_COLUMN_IDS = 2000;
/** Characters of the `title` of a PDF. */
const PDF_MAX_TITLE = 200;
/** Distance from an edge of the body, in CSS pixels, at which a drag starts to scroll. */
const EDGE = 12;
/** How far outside the viewport an overlay is drawn, so its clipped edges are never visible. */
const OVERLAY_MARGIN = 256;
const PROGRESS_INTERVAL = 100;

const NAVIGATION_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/** A range as kept: the corner it was started from and the corner that moves. Columns by id. */
interface StoredRange {
  anchorRow: number;
  anchorCol: string;
  focusRow: number;
  focusCol: string;
}

/** A range against the current layout: inclusive view rows and layout column indices. */
interface Bounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type CellSelectionMode = 'none' | 'range';

/** What the element's public members for this slice delegate to. */
export interface RangesApi {
  mode: CellSelectionMode;
  clipboardOptions: AeGridCopyOptions;
  getRanges(): AeGridResolvedRange[];
  setRanges(value: unknown, source: AeGridChangeSource): void;
  copy(options?: AeGridCopyOptions): Promise<AeGridCopyResult>;
  cut(options?: AeGridCopyOptions): Promise<AeGridCutResult>;
  paste(text: unknown, options?: AeGridPasteOptions): AeGridPasteEventDetail | null;
  exportCsv(options?: AeGridCsvExportOptions): Promise<Blob>;
  exportXlsx(options?: AeGridXlsxExportOptions): Promise<Blob>;
  exportPdf(options?: AeGridPdfExportOptions): Promise<Blob>;
}

function isEditable(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

function plainObject(value: unknown, what: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    warn(`${what} must be an object and was ignored`);
    return {};
  }
  return value as Record<string, unknown>;
}

function pick<T extends string>(
  raw: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: T,
  what: string,
): T {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value))
    return value as T;
  warn(`${what}.${key} must be one of ${allowed.map((entry) => JSON.stringify(entry)).join(', ')}`);
  return fallback;
}

function flag(raw: Record<string, unknown>, key: string, fallback: boolean, what: string): boolean {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  warn(`${what}.${key} must be a boolean; using ${fallback}`);
  return fallback;
}

/** Every option with its value; `groupHeaders` (column groups slice) is present only when on. */
type CopyOptions = Required<Omit<AeGridCopyOptions, 'groupHeaders' | 'notes' | 'spans'>> & {
  groupHeaders?: true;
  /** Notes-in-exports slice: present only when on. */
  notes?: true;
  /** Cell spanning slice: present only when off. */
  spans?: false;
};

function copyOptions(input: unknown, base?: AeGridCopyOptions): CopyOptions {
  const raw = plainObject(input, 'copy options');
  const options: CopyOptions = {
    values: pick(
      raw,
      'values',
      ['formatted', 'raw'] as const,
      base?.values ?? 'formatted',
      'copy options',
    ),
    headers: flag(raw, 'headers', base?.headers ?? false, 'copy options'),
    html: flag(raw, 'html', base?.html ?? true, 'copy options'),
    guardFormulas: flag(raw, 'guardFormulas', base?.guardFormulas ?? false, 'copy options'),
    groupRows: flag(raw, 'groupRows', base?.groupRows ?? false, 'copy options'),
  };
  // Column groups slice. Left out while off, so the options read back as they always did.
  if (flag(raw, 'groupHeaders', base?.groupHeaders ?? false, 'copy options')) {
    options.groupHeaders = true;
  }
  // Notes-in-exports and cell spanning slices: left out while they have their defaults.
  if (flag(raw, 'notes', base?.notes ?? false, 'copy options')) options.notes = true;
  if (!flag(raw, 'spans', base?.spans ?? true, 'copy options')) options.spans = false;
  return options;
}

/** A file name that is safe to hand to the browser, ending in the format's extension. */
function fileName(input: string, extension: string): string {
  let name = input
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120);
  if (!name) name = 'grid';
  return name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`;
}

/** How long the address of a saved file is kept when nothing asks for it to go sooner. */
const SAVE_ADDRESS_KEPT = 30_000;
/** How long the address of a saved file is kept at least: the browser reads it after the click. */
const SAVE_ADDRESS_NEEDED = 2000;
/** The addresses of files that were handed to the browser to save, oldest first. */
const saving: Array<{ url: string; since: number; timer: number }> = [];

function forget(entry: (typeof saving)[number]): void {
  const at = saving.indexOf(entry);
  if (at < 0) return;
  saving.splice(at, 1);
  clearTimeout(entry.timer);
  URL.revokeObjectURL(entry.url);
}

function download(blob: Blob, name: string): void {
  // An address holds its file in the browser's store whether or not the page still has the
  // `Blob`, so a page that saves one large file after another would hold them all for as long
  // as their addresses live. A save that has begun does not need its address any more: the
  // earlier ones go when the next file is saved.
  const now = performance.now();
  const begun = saving.filter((earlier) => now - earlier.since >= SAVE_ADDRESS_NEEDED);
  for (const earlier of begun) forget(earlier);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The browser reads the URL after the click returns.
  const entry = { url, since: now, timer: 0 };
  entry.timer = window.setTimeout(() => forget(entry), SAVE_ADDRESS_KEPT);
  saving.push(entry);
}

export function rangesLayer(): GridLayer & RangesApi {
  let host: GridHost | null = null;
  let mode: CellSelectionMode = 'range';
  let clipboardDefaults: AeGridCopyOptions = {};
  let stored: StoredRange[] = [];
  /** Bumps whenever `stored` changes. */
  let version = 0;
  let resolved: Bounds[] = [];
  let resolvedKey = '';
  /** What was last reported: the ranges as JSON and their cell count. */
  let emitted = '[]|0';
  let testOn = false;
  const overlays: Array<{ el: HTMLElement; style: string; cls: string }> = [];
  /**
   * The part of a range over the row that is shown in a band (the total row): that row is not
   * among the scrolling rows, so its part of the rectangle is drawn in its band. By range.
   */
  const tails: Array<{ el: HTMLElement; style: string; cls: string } | undefined> = [];
  let copyAbort: AbortController | null = null;
  let drag: {
    range: StoredRange | null;
    anchorRow: number;
    anchorCol: string;
    x: number;
    y: number;
    frame: number;
  } | null = null;

  const grid = (): AeGrid => (host as GridHost).element as AeGrid;
  const count = (value: number): string => value.toLocaleString((host as GridHost).locale);
  /** Localisation slice: "3 rows", "1 column": the number grouped, the noun by its plural form. */
  const counted = (key: 'nRows' | 'nColumns' | 'nCells', value: number): string =>
    (host as GridHost).msg(key, { count: count(value) }, value);
  const rtl = (): boolean => getComputedStyle((host as GridHost).element).direction === 'rtl';

  /** Layout indices of the first and last column that holds data (the checkbox column does not). */
  function dataColumns(layout: ColumnLayout): [number, number] {
    const cols = layout.cols;
    let first = 0;
    while (first < cols.length && cols[first].col.special) first++;
    let last = cols.length - 1;
    while (last >= first && cols[last].col.special) last--;
    return [first, last];
  }

  // ---------------------------------------------------------------- model

  /**
   * The ranges against the current view and layout. A range is a rectangle of positions: it stays
   * where it is when rows are sorted or filtered, is cut when the view gets shorter, and is
   * dropped when one of its corner columns is hidden or removed. While the view is empty nothing
   * is dropped, so ranges assigned before the data arrive are kept.
   */
  function resolve(): Bounds[] {
    if (!host) return resolved;
    const layout = host.layout;
    const rows = host.view.rowCount;
    // The view on display is the previous one while a new one is computed: nothing is cut or
    // dropped against it, only what fits is drawn.
    const pending = host.pending;
    // Cell spanning slice: a range holds whole cells, so it grows over the cells it touches.
    const spans = host.spans && host.spans.active ? host.spans : null;
    const key = `${layout.version}|${rows}|${version}|${pending}|${spans ? spans.stamp : ''}`;
    if (key === resolvedKey) return resolved;
    resolvedKey = key;
    resolved = [];
    if (rows === 0 || layout.cols.length === 0) return resolved;
    const kept: StoredRange[] = [];
    for (const range of stored) {
      const a = layout.byId.get(range.anchorCol);
      const f = layout.byId.get(range.focusCol);
      const top = Math.min(range.anchorRow, range.focusRow);
      if (!a || !f || a.col.special || f.col.special || top >= rows) {
        if (pending) kept.push(range);
        continue;
      }
      if (!pending) {
        range.anchorRow = Math.min(range.anchorRow, rows - 1);
        range.focusRow = Math.min(range.focusRow, rows - 1);
      }
      kept.push(range);
      const bounds = {
        top,
        bottom: Math.min(rows - 1, Math.max(range.anchorRow, range.focusRow)),
        left: Math.min(a.index, f.index),
        right: Math.max(a.index, f.index),
      };
      resolved.push(spans ? spans.expand(bounds) : bounds);
    }
    if (kept.length !== stored.length) stored = kept;
    return resolved;
  }

  const isSelected = (viewIndex: number, columnIndex: number): boolean => {
    for (const bounds of resolved) {
      if (
        viewIndex >= bounds.top &&
        viewIndex <= bounds.bottom &&
        columnIndex >= bounds.left &&
        columnIndex <= bounds.right
      ) {
        return true;
      }
    }
    return false;
  };

  function publicRanges(): AeGridResolvedRange[] {
    if (!host) return [];
    const cols = host.layout.cols;
    return resolve().map((bounds) => ({
      startRow: bounds.top,
      endRow: bounds.bottom,
      startColumn: cols[bounds.left].col.id,
      endColumn: cols[bounds.right].col.id,
    }));
  }

  /** The cells of the ranges together: a cell that is in several ranges counts once. */
  function cellCount(): number {
    return distinctCells(resolved);
  }

  /**
   * Bring everything derived from the ranges up to date: the `aria-selected` test and the change
   * event. Returns whether the resolved ranges differ from what was last reported.
   */
  function commit(source: AeGridChangeSource): boolean {
    if (!host) return false;
    const ranges = publicRanges();
    const on = ranges.length > 0;
    if (on !== testOn) {
      testOn = on;
      host.setCellSelected(on ? isSelected : null);
    }
    // The cell count is part of what is reported: moving, hiding or pinning a column between the
    // corners of a range leaves its corners alone and still changes which cells are in it.
    const cells = cellCount();
    const json = `${JSON.stringify(ranges)}|${cells}`;
    if (json === emitted) return false;
    emitted = json;
    const detail: AeGridRangeChangeEventDetail = { ranges, cellCount: cells, source };
    host.emit('ae-grid-range-change', detail);
    return true;
  }

  /** The ranges were changed by this layer: report and redraw. */
  function changed(source: AeGridChangeSource): void {
    version++;
    if (!host) return;
    commit(source);
    host.repaint();
  }

  function clear(source: AeGridChangeSource): void {
    if (stored.length === 0) return;
    stored = [];
    changed(source);
  }

  /** Validate assigned ranges. Rows and columns are checked against the grid when it has both. */
  function setRanges(value: unknown, source: AeGridChangeSource): void {
    const next: StoredRange[] = [];
    if (Array.isArray(value)) {
      if (value.length > MAX_RANGES) {
        warn(`ranges has ${value.length} entries; only the first ${MAX_RANGES} are used`);
      }
      // While a new view is on its way, its columns (those of a pivot, say) are not known yet.
      const known = host && host.layout.cols.length > 0 && !host.pending ? host.layout.byId : null;
      const size = Math.min(value.length, MAX_RANGES);
      for (let i = 0; i < size; i++) {
        const raw = value[i] as Record<string, unknown> | null;
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
          warn(`ranges[${i}] is not an object and was ignored`);
          continue;
        }
        const startRow = raw.startRow;
        const endRow = raw.endRow === undefined ? startRow : raw.endRow;
        const startColumn = raw.startColumn;
        const endColumn = raw.endColumn === undefined ? startColumn : raw.endColumn;
        if (
          typeof startRow !== 'number' ||
          typeof endRow !== 'number' ||
          !Number.isFinite(startRow) ||
          !Number.isFinite(endRow) ||
          typeof startColumn !== 'string' ||
          typeof endColumn !== 'string'
        ) {
          warn(`ranges[${i}] needs numeric startRow/endRow and column ids; it was ignored`);
          continue;
        }
        if (known) {
          const a = known.get(startColumn);
          const f = known.get(endColumn);
          if (!a || !f || a.col.special || f.col.special) {
            warn(`ranges[${i}] names a column that is not shown; it was ignored`);
            continue;
          }
        }
        const clampRow = (row: number) =>
          Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(row)));
        next.push({
          anchorRow: clampRow(startRow),
          anchorCol: startColumn,
          focusRow: clampRow(endRow),
          focusCol: endColumn,
        });
      }
    } else if (value !== undefined && value !== null) {
      warn('ranges must be an array; the ranges were cleared');
    }
    endDrag();
    stored = next;
    changed(source);
  }

  // ---------------------------------------------------------------- overlay

  function layoutOverlays(): void {
    const h = host as GridHost;
    const bounds = resolved;
    while (tails.length > bounds.length) tails.pop()?.el.remove();
    if (bounds.length === 0) {
      while (overlays.length > 0) (overlays.pop() as { el: HTMLElement }).el.remove();
      return;
    }
    // The rectangles drawn so far in this pass: one per range, more where open details
    // interrupt a range.
    let used = 0;
    const cellHeight = h.rowHeight;
    const tailRow = h.bandRow;
    const tailHost = tailRow >= 0 ? h.bandRowHost : null;
    const layout = h.layout;
    const cols = layout.cols;
    const metrics = h.metrics;
    const leftCount = layout.left.length;
    const centerEnd = leftCount + layout.center.length - 1;
    const scrollX = h.scrollX;
    // The band of the body that unpinned columns show through.
    const bandStart = scrollX + layout.leftWidth;
    const bandEnd = scrollX + h.viewportWidth - layout.rightWidth;
    const viewTop = h.virtualTop - OVERLAY_MARGIN;
    const viewBottom = h.virtualTop + h.bodyHeight + OVERLAY_MARGIN;
    const draw = (style: string, cls: string): void => {
      let overlay = overlays[used];
      if (!overlay) {
        const el = document.createElement('div');
        el.setAttribute('part', 'range');
        el.setAttribute('role', 'presentation');
        el.setAttribute('aria-hidden', 'true');
        h.body.appendChild(el);
        overlay = overlays[used] = { el, style: '', cls: '' };
      }
      used++;
      if (style !== overlay.style) overlay.el.style.cssText = overlay.style = style;
      if (cls !== overlay.cls) overlay.el.className = overlay.cls = cls;
    };
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i];
      // Rows: only the part near the viewport is drawn. A range of a million rows is far taller
      // than any element can be.
      // The row shown in a band is the last one: the rectangle among the rows ends before it.
      const split = tailHost !== null && b.bottom === tailRow;
      const last = split ? b.bottom - 1 : b.bottom;
      const top = metrics.top(b.top);
      // A range covers cells. A row with an open detail is taller than its cells, and the
      // detail is not part of the range: the rectangle ends with the cells of such a row and
      // goes on with the next row. Only the rows near the viewport are looked at.
      const spans: number[] = [];
      let above = false;
      let below = false;
      if (last >= b.top) {
        if (metrics.variable) {
          const first = Math.max(b.top, metrics.indexAt(viewTop));
          const end = Math.min(last, Math.max(first, metrics.indexAt(viewBottom)));
          // The range goes on beyond the rows looked at: its border is open there, also when
          // a tall detail makes that edge fall inside the viewport.
          above = first > b.top;
          below = end < last;
          let start = first === b.top ? top : metrics.top(first);
          for (let r = first; r <= end; r++) {
            const rowTop = metrics.top(r);
            // The last row looked at ends the rectangle: the range ends there, or goes on
            // out of sight.
            if (r === end) spans.push(start, rowTop + cellHeight);
            else if (metrics.height(r) > cellHeight) {
              spans.push(start, rowTop + cellHeight);
              start = rowTop + metrics.height(r);
            }
          }
        } else {
          spans.push(top, metrics.top(last) + cellHeight);
        }
      }
      // Columns: pinned parts follow the scroll position, the unpinned part is cut at the pinned edges.
      let x0 = Infinity;
      let x1 = -Infinity;
      let cutStart = false;
      let cutEnd = false;
      if (b.left < leftCount) {
        const first = cols[b.left];
        const last = cols[Math.min(b.right, leftCount - 1)];
        x0 = scrollX + first.x;
        x1 = scrollX + last.x + last.width;
      }
      if (b.right > centerEnd) {
        const first = cols[Math.max(b.left, centerEnd + 1)];
        const last = cols[b.right];
        x0 = Math.min(x0, bandEnd + first.x);
        x1 = Math.max(x1, bandEnd + last.x + last.width);
      }
      if (b.left <= centerEnd && b.right >= leftCount) {
        const first = cols[Math.max(b.left, leftCount)];
        const last = cols[Math.min(b.right, centerEnd)];
        const start = layout.leftWidth + first.x;
        const end = layout.leftWidth + last.x + last.width;
        const s = Math.max(start, bandStart);
        const e = Math.min(end, bandEnd);
        if (e > s) {
          // An edge under a pinned column is not an edge of the range.
          if (s > start && b.left >= leftCount) cutStart = true;
          if (e < end && b.right <= centerEnd) cutEnd = true;
          x0 = Math.min(x0, s);
          x1 = Math.max(x1, e);
        }
      }
      let drawn = 0;
      for (let k = 0; k < spans.length && x1 > x0; k += 2) {
        const y0 = Math.max(spans[k], viewTop);
        const y1 = Math.min(spans[k + 1], viewBottom);
        if (!(y1 > y0)) continue;
        let cls = 'range';
        if (cutStart) cls += ' cut-start';
        if (cutEnd) cls += ' cut-end';
        // Where a detail interrupts the range, its border is open: it goes on below.
        if (k > 0 || above) cls += ' cut-top';
        if (k + 2 < spans.length || below || split) cls += ' cut-bottom';
        draw(
          `top:${y0 - h.scrollOffset}px;inset-inline-start:${x0}px;width:${x1 - x0}px;height:${y1 - y0}px`,
          cls,
        );
        drawn++;
      }
      // A range that is out of view keeps one (hidden) element.
      if (drawn === 0) draw('display:none', 'range');
      let tail = tails[i];
      if (!split || !(x1 > x0)) {
        if (tail) {
          tail.el.remove();
          tails[i] = undefined;
        }
        continue;
      }
      if (!tail) {
        const el = document.createElement('div');
        el.setAttribute('part', 'range');
        el.setAttribute('role', 'presentation');
        el.setAttribute('aria-hidden', 'true');
        tail = tails[i] = { el, style: '', cls: '' };
      }
      if (tail.el.parentNode !== tailHost) (tailHost as HTMLElement).appendChild(tail.el);
      const tailStyle = `top:0;inset-inline-start:${x0}px;width:${x1 - x0}px;height:${metrics.height(tailRow)}px`;
      let tailCls = 'range';
      if (cutStart) tailCls += ' cut-start';
      if (cutEnd) tailCls += ' cut-end';
      if (b.top < tailRow) tailCls += ' cut-top';
      if (tailStyle !== tail.style) tail.el.style.cssText = tail.style = tailStyle;
      if (tailCls !== tail.cls) tail.el.className = tail.cls = tailCls;
    }
    while (overlays.length > used) (overlays.pop() as { el: HTMLElement }).el.remove();
  }

  // ---------------------------------------------------------------- extending

  /** The range that grows from the active cell: the last one if it starts there, else a new one. */
  function liveRange(active: CellRef): StoredRange {
    const id = active.col.col.id;
    const last = stored[stored.length - 1];
    if (last && last.anchorRow === active.row && last.anchorCol === id) return last;
    const range = { anchorRow: active.row, anchorCol: id, focusRow: active.row, focusCol: id };
    stored = [range];
    return range;
  }

  function describe(): string {
    const b = resolved[resolved.length - 1];
    const msg = (host as GridHost).msg;
    if (!b) return msg('selectionCleared');
    return msg('rangeSelected', {
      rows: counted('nRows', b.bottom - b.top + 1),
      columns: counted('nColumns', b.right - b.left + 1),
    });
  }

  /** Move the far corner of a range, bring it into view and say what is selected. */
  function moveFocus(range: StoredRange, row: number, col: LaidCol): void {
    range.focusRow = row;
    range.focusCol = col.col.id;
    changed('user');
    // The active cell (and DOM focus) stays on the anchor; only the scroll position follows.
    grid().scrollToRow(row);
    grid().scrollToColumn(col.col.id);
    announce(describe());
  }

  function selectAll(): boolean {
    const h = host as GridHost;
    const rows = h.view.rowCount;
    const [first, last] = dataColumns(h.layout);
    if (rows === 0 || last < first) return false;
    stored = [
      {
        anchorRow: 0,
        anchorCol: h.layout.cols[first].col.id,
        focusRow: rows - 1,
        focusCol: h.layout.cols[last].col.id,
      },
    ];
    changed('user');
    announce(describe());
    return true;
  }

  /**
   * Cell spanning slice: where the far corner of a range goes for one Shift+arrow step while
   * cells span. The edge moves by whole cells: it grows past the cells the range touches, and
   * shrinks to the nearest place where no merged cell is cut. Null while no cell spans.
   */
  function spanStep(
    range: StoredRange,
    dRow: number,
    dCol: number,
    first: number,
    last: number,
  ): { row: number; col: number } | null {
    const h = host as GridHost;
    const spans = h.spans;
    if (!spans || !spans.active) return null;
    const layout = h.layout;
    const rows = h.view.rowCount;
    const a = layout.byId.get(range.anchorCol);
    const f = layout.byId.get(range.focusCol);
    if (!a || !f) return null;
    const anchorRow = Math.min(range.anchorRow, rows - 1);
    const focusRow = Math.min(range.focusRow, rows - 1);
    const b = spans.expand({
      top: Math.min(anchorRow, focusRow),
      bottom: Math.max(anchorRow, focusRow),
      left: Math.min(a.index, f.index),
      right: Math.max(a.index, f.index),
    });
    const own = spans.cellAt(anchorRow, a.index);
    let row = focusRow;
    let col = f.index;
    /** The nearest column towards the anchor at which the range gets narrower. */
    const narrower = (step: number): number => {
      let c = f.index;
      for (let n = 0; n < 64; n++) {
        c += step;
        if (step > 0 ? c >= own.left : c <= own.right) return a.index;
        const next = spans.expand({
          top: b.top,
          bottom: b.bottom,
          left: Math.min(a.index, c),
          right: Math.max(a.index, c),
        });
        if (next.left !== b.left || next.right !== b.right) return c;
      }
      return c;
    };
    if (dRow > 0) {
      if (focusRow < own.top) {
        row = spans.cutBelow(b.top + 1, b.left, b.right);
        if (row > own.top) row = anchorRow;
      } else {
        row = Math.min(rows - 1, b.bottom + 1);
      }
    } else if (dRow < 0) {
      if (focusRow > own.bottom) {
        row = spans.cutAbove(b.bottom - 1, b.left, b.right);
        if (row < own.bottom) row = anchorRow;
      } else {
        row = Math.max(0, b.top - 1);
      }
    } else if (dCol > 0) {
      col = f.index < own.left ? narrower(1) : Math.min(last, b.right + 1);
    } else {
      col = f.index > own.right ? narrower(-1) : Math.max(first, b.left - 1);
    }
    return { row, col };
  }

  function keydown(event: KeyboardEvent, active: CellRef | null): boolean {
    if (mode !== 'range' || !host || event.altKey || isEditable(event.composedPath()[0])) {
      return false;
    }
    const key = event.key;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && !event.shiftKey && (key === 'a' || key === 'A')) {
      if (!selectAll()) return false;
      // With multiple row selection the same key also selects every row: let the grid go on.
      if (grid().selectionMode === 'multiple') return false;
      return true;
    }
    if (key === 'Escape' && !ctrl && !event.shiftKey) {
      if (stored.length === 0) return false;
      clear('user');
      announce(host.msg('selectionCleared'));
      return true;
    }
    if (!NAVIGATION_KEYS.has(key)) return false;
    if (!event.shiftKey) {
      // Plain navigation moves the active cell and leaves no range behind.
      clear('user');
      return false;
    }
    if (!active || active.row < 0 || active.col.col.special) return false;
    const layout = host.layout;
    const rows = host.view.rowCount;
    const [first, last] = dataColumns(layout);
    if (rows === 0 || last < first) return false;
    const range = liveRange(active);
    let row = Math.min(range.focusRow, rows - 1);
    let col = (layout.byId.get(range.focusCol) ?? active.col).index;
    const forward = rtl() ? -1 : 1;
    // Cell spanning slice: a plain step moves the edge by whole cells.
    const step =
      ctrl || !key.startsWith('Arrow')
        ? null
        : spanStep(
            range,
            key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0,
            key === 'ArrowRight' ? forward : key === 'ArrowLeft' ? -forward : 0,
            first,
            last,
          );
    if (step) {
      moveFocus(range, step.row, layout.cols[step.col]);
      return true;
    }
    switch (key) {
      case 'ArrowDown':
        row = ctrl ? rows - 1 : Math.min(rows - 1, row + 1);
        break;
      case 'ArrowUp':
        row = ctrl ? 0 : Math.max(0, row - 1);
        break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        const step = key === 'ArrowRight' ? forward : -forward;
        col = ctrl ? (step > 0 ? last : first) : Math.min(last, Math.max(first, col + step));
        break;
      }
      case 'Home':
        col = first;
        if (ctrl) row = 0;
        break;
      case 'End':
        col = last;
        if (ctrl) row = rows - 1;
        break;
      default: {
        const page = Math.max(1, Math.floor(host.bodyHeight / host.metrics.height(row)) - 1);
        row = key === 'PageDown' ? Math.min(rows - 1, row + page) : Math.max(0, row - page);
      }
    }
    moveFocus(range, row, layout.cols[col]);
    return true;
  }

  // ---------------------------------------------------------------- pointer

  /** The data cell under a point of the screen, from geometry alone; clamped to the grid. */
  function cellAt(x: number, y: number): { row: number; col: LaidCol } | null {
    const h = host as GridHost;
    const layout = h.layout;
    const rows = h.view.rowCount;
    const [first, last] = dataColumns(layout);
    if (rows === 0 || last < first) return null;
    const rect = h.body.getBoundingClientRect();
    let row = h.metrics.indexAt(y - rect.top + h.scrollOffset);
    // The row shown in a band (the total row) is where its band is, not after the last row.
    const tailRow = h.bandRow;
    const tailHost = tailRow >= 0 ? h.bandRowHost : null;
    if (tailHost) {
      row = y >= tailHost.getBoundingClientRect().top ? tailRow : Math.min(row, tailRow - 1);
      if (row < 0) row = tailRow;
    }
    // Distance from the inline start of the body, then from the inline start of the viewport.
    const inline = rtl() ? rect.right - x : x - rect.left;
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
    // Binary search for the last column that starts at or before the point.
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid].x <= local) lo = mid;
      else hi = mid - 1;
    }
    const index = Math.min(last, Math.max(first, list[lo].index));
    return { row, col: layout.cols[index] };
  }

  function addRange(range: StoredRange): void {
    stored.push(range);
    if (stored.length > MAX_RANGES) stored.shift();
  }

  function endDrag(): void {
    if (!drag) return;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    drag = null;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
  }

  function startDrag(event: PointerEvent, range: StoredRange | null, hit: CellRef): void {
    endDrag();
    drag = {
      range,
      anchorRow: range ? range.anchorRow : hit.row,
      anchorCol: range ? range.anchorCol : hit.col.col.id,
      x: event.clientX,
      y: event.clientY,
      frame: 0,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  function onDragMove(event: PointerEvent): void {
    if (!drag) return;
    // The release was missed (it happened outside the window): this is not a drag any more.
    if (event.buttons === 0) {
      endDrag();
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    track();
  }

  /** Extend the dragged range to the cell under the pointer, and scroll when it is at an edge. */
  function track(): void {
    if (!drag || !host) return;
    if (drag.range && !stored.includes(drag.range)) {
      endDrag();
      return;
    }
    const cell = cellAt(drag.x, drag.y);
    if (!cell) return;
    const id = cell.col.col.id;
    if (!drag.range) {
      // Cell spanning slice: every part of a spanning cell is the cell that was pressed.
      let overRow = cell.row;
      let overCol = id;
      if (host.spans && host.spans.active) {
        const over = host.spans.cellAt(cell.row, cell.col.index);
        overRow = over.top;
        overCol = host.layout.cols[over.left].col.id;
      }
      // A press becomes a range only when the pointer reaches another cell.
      if (overRow !== drag.anchorRow || overCol !== drag.anchorCol) {
        drag.range = {
          anchorRow: drag.anchorRow,
          anchorCol: drag.anchorCol,
          focusRow: cell.row,
          focusCol: id,
        };
        addRange(drag.range);
        changed('user');
      }
    } else if (drag.range.focusRow !== cell.row || drag.range.focusCol !== id) {
      drag.range.focusRow = cell.row;
      drag.range.focusCol = id;
      changed('user');
    }
    autoScroll();
  }

  function autoScroll(): void {
    if (!drag || !host || drag.frame) return;
    const h = host;
    const layout = h.layout;
    const rect = h.body.getBoundingClientRect();
    const top = rect.top + h.virtualTop - h.scrollOffset;
    const bottom = top + h.bodyHeight;
    const inView = (rtl() ? rect.right - drag.x : drag.x - rect.left) - h.scrollX;
    const start = layout.leftWidth;
    const end = h.viewportWidth - layout.rightWidth;
    // Inside the edge zone the grid scrolls only once a range exists, so a press near an edge
    // does not move the rows away from under the pointer.
    const zone = drag.range ? EDGE : 0;
    const speed = (depth: number, max: number) => Math.min(max, 4 + depth * 0.5);
    const maxY = Math.max(8, h.bodyHeight * 0.8);
    let dy = 0;
    if (drag.y < top + zone) dy = -speed(top + zone - drag.y, maxY);
    else if (drag.y > bottom - zone) dy = speed(drag.y - (bottom - zone), maxY);
    let dx = 0;
    if (inView < start + zone) dx = -speed(start + zone - inView, 80);
    else if (inView > end - zone) dx = speed(inView - (end - zone), 80);
    if (dx === 0 && dy === 0) return;
    drag.frame = requestAnimationFrame(() => {
      if (!drag || !host) return;
      drag.frame = 0;
      // By exact pixels, through the grid: a `scrollTop` assigned from here would be read as a
      // proportional position under scroll scaling and jump thousands of rows per frame.
      if (!host.scrollBy(dx, dy)) return;
      track();
    });
  }

  function pointerdown(event: PointerEvent, hit: CellRef | null): boolean {
    if (mode !== 'range' || !host || event.button !== 0 || event.pointerType === 'touch') {
      return false;
    }
    if (!hit || hit.row < 0 || hit.col.col.special) return false;
    const id = hit.col.col.id;
    const active = host.active;
    if (event.shiftKey && active && active.row >= 0 && !active.col.col.special) {
      // Extend from the active cell, which stays where it is.
      const range = liveRange(active);
      range.focusRow = hit.row;
      range.focusCol = id;
      changed('user');
      // Focus without scrolling: the anchor may be far from what the user is looking at.
      host.setActive(active.row, active.col.col.id, true, false);
      announce(describe());
      startDrag(event, range, hit);
      return true;
    }
    if (event.ctrlKey || event.metaKey) {
      // A further range; the pressed cell becomes the active cell through the grid's own handling.
      // With row selection on, Ctrl+click toggles a row, so only a drag adds a range there.
      let range: StoredRange | null = null;
      if (grid().selectionMode === 'none') {
        range = { anchorRow: hit.row, anchorCol: id, focusRow: hit.row, focusCol: id };
        addRange(range);
        changed('user');
      }
      startDrag(event, range, hit);
      return false;
    }
    clear('user');
    startDrag(event, null, hit);
    return false;
  }

  /** Shift+press must not move DOM focus off the active cell or start a text selection. */
  const onMouseDown = (event: MouseEvent): void => {
    if (mode !== 'range' || !event.shiftKey || event.button !== 0) return;
    if (isEditable(event.composedPath()[0])) return;
    event.preventDefault();
  };

  // ---------------------------------------------------------------- reading cells

  /**
   * What a copy or an export reads. `view` is the rows the blocks count in. With `groupRows`, group
   * rows and the total row are written too: their label (key and row count) stands in the first
   * column of the block that has no aggregate, and every column with an aggregate holds it.
   * The rows describe themselves through the element's `getRow()`, so this layer knows nothing
   * about how groups are stored.
   */
  function snapshot(
    blocks: Block[],
    view: RowView,
    raw: boolean,
    groupRows: boolean,
    groupHeaders = false,
    extras: { spans?: boolean; notes?: 'column' | 'comments' } = {},
  ): CellSnapshot {
    const shot = plainSnapshot(blocks, view, raw, groupRows, groupHeaders);
    const h = host as GridHost;
    // Cell spanning slice: the cells of these rows that span, for the outputs that can show it.
    if (extras.spans && h.spans && h.spans.active) {
      shot.spans = h.spans.over(view, h.shownSource);
      shot.layoutIndex = (col) => h.layout.byId.get(col.id)?.index ?? -1;
    }
    // Notes-in-exports slice: as comments on the cells, or as the text of one more column.
    // The notes of the row last asked about: a writer asks cell by cell.
    let notedRow = -2;
    let rowNotes: ReadonlyMap<string, CellNote> | null = null;
    const noteOf = (sourceIndex: number, columnId: string): CellNote | null => {
      if (sourceIndex !== notedRow) {
        notedRow = sourceIndex;
        rowNotes = h.rowNotes(sourceIndex);
      }
      return rowNotes ? (rowNotes.get(columnId) ?? null) : null;
    };
    if (extras.notes === 'comments') {
      shot.note = (sourceIndex, col) => (col.special ? null : noteOf(sourceIndex, col.id));
    } else if (extras.notes === 'column') {
      withNotesColumn(shot, h.msg('notesColumn'), noteOf, (col, note) =>
        note.author
          ? h.msg('noteLineBy', { column: col.header, text: note.text, author: note.author })
          : h.msg('noteLine', { column: col.header, text: note.text }),
      );
    }
    return shot;
  }

  function plainSnapshot(
    blocks: Block[],
    view: RowView,
    raw: boolean,
    groupRows: boolean,
    groupHeaders: boolean,
  ): CellSnapshot {
    const h = host as GridHost;
    const format = (value: unknown, col: Col): string =>
      value instanceof SummaryText ? value.text : h.format(value, col);
    // Column groups slice: lines of group headers above the column headers.
    const groupLines = groupHeaders
      ? (block: Block) => groupHeaderLines(block.cols, h.columnGroupPath)
      : undefined;
    const groupRuns = groupHeaders
      ? (block: Block) => groupHeaderRuns(block.cols, h.columnGroupPath)
      : undefined;
    // Batch editing slice: a copy or export holds what the cells show, staged values included.
    if (!groupRows) {
      return { blocks, view, source: h.shownSource, format, groupLines, groupRuns };
    }
    let label = '';
    let labelCol: Col | undefined;
    let aggregates: Record<string, unknown> = {};
    let level = 0;
    const groups = view.groups;
    const tree = !!groups && !!groups.tree;
    const depth = groups && !tree ? groups.depth : 0;
    return {
      blocks,
      view,
      source: h.shownSource,
      format,
      groupLines,
      groupRuns,
      outline(viewIndex, sourceIndex) {
        if (sourceIndex < 0) return level;
        if (!tree) return depth;
        const info = grid().getRow(viewIndex);
        return info && !info.kind && info.tree ? info.tree.level : 0;
      },
      summary(viewIndex, block) {
        const info = grid().getRow(viewIndex);
        if (!info || (info.kind !== 'group' && info.kind !== 'total')) return false;
        level = info.kind === 'group' ? info.group.level : 0;
        const rows = info.kind === 'group' ? info.group.count : info.count;
        label = `${info.kind === 'group' ? info.group.text : (host as GridHost).msg('total')} (${raw ? rows : count(rows)})`;
        aggregates = info.kind === 'group' ? info.group.aggregates : info.aggregates;
        labelCol = block.cols.find((col) => !col.aggregate);
        return true;
      },
      summaryValue(col) {
        if (col === labelCol) return new SummaryText(label);
        if (!col.aggregate) return undefined;
        const value = aggregates[col.id];
        if (value === null || value === undefined) return undefined;
        // A count is a count whatever the column holds: it is not formatted like the column.
        return !raw && (col.aggregate === 'count' || col.aggregate === 'countDistinct')
          ? new SummaryText(count(value as number))
          : value;
      },
    };
  }

  /**
   * The selected cells as blocks: every range in the order it was made, else the active cell.
   * A cell is in one block only: a range that overlaps ranges made before it comes without their
   * cells, as bands of rows from top to bottom.
   */
  function selectionBlocks(): Block[] {
    const h = host as GridHost;
    const cols = h.layout.cols;
    const bounds = resolve();
    if (bounds.length > 0) {
      const blocks: Block[] = [];
      for (const parts of distinctParts(bounds)) {
        for (const part of parts) {
          const own: Col[] = [];
          for (const [left, right] of part.spans) {
            for (let c = left; c <= right; c++) own.push(cols[c].col);
          }
          blocks.push({ top: part.top, bottom: part.bottom, cols: own });
        }
      }
      return blocks;
    }
    const active = h.active;
    if (!active || active.row < 0 || active.col.col.special) return [];
    return [{ top: active.row, bottom: active.row, cols: [active.col.col] }];
  }

  function widest(blocks: readonly Block[]): number {
    let width = 0;
    for (const block of blocks) width = Math.max(width, block.cols.length);
    return width;
  }

  function progressReporter(operation: AeGridExportProgressEventDetail['operation'], rows: number) {
    let last = 0;
    return (rowsDone: number): void => {
      const now = performance.now();
      if (now - last < PROGRESS_INTERVAL) return;
      last = now;
      const detail: AeGridExportProgressEventDetail = { operation, rowsDone, rowCount: rows };
      (host as GridHost).emit('ae-grid-export-progress', detail);
    };
  }

  // ---------------------------------------------------------------- copy

  interface Built {
    text: string;
    html: string;
    rows: number;
    cells: number;
    truncated: boolean;
  }

  /**
   * Hand text (and a table) to the clipboard. The call to `navigator.clipboard` happens now,
   * inside the user's gesture, with content that may still be in the making.
   */
  function writeDeferred(built: Promise<Built>, withHtml: boolean): Promise<boolean> {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    const never = () => false;
    if (!clipboard) return built.then(never, never);
    const plain = () =>
      built.then((result) => clipboard.writeText(result.text)).then(() => true, never);
    if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
      try {
        const items: Record<string, Promise<Blob>> = {
          'text/plain': built.then((result) => new Blob([result.text], { type: 'text/plain' })),
        };
        if (withHtml) {
          items['text/html'] = built.then(
            (result) => new Blob([result.html], { type: 'text/html' }),
          );
        }
        return clipboard.write([new ClipboardItem(items)]).then(() => true, plain);
      } catch {
        // No promise-valued items here: write the text once it exists.
      }
    }
    return plain();
  }

  function reportCopy(result: AeGridCopyResult, source: AeGridChangeSource, quiet = false): void {
    const h = host as GridHost;
    const detail: AeGridCopyEventDetail = {
      rowCount: result.rowCount,
      columnCount: result.columnCount,
      cellCount: result.cellCount,
      written: result.written,
      truncated: result.truncated,
      source,
    };
    h.emit('ae-grid-copy', detail);
    if (quiet) return;
    if (!result.written) {
      announce(h.msg('copyFailed'));
    } else if (result.truncated) {
      announce(h.msg('copyTruncated', { count: count(result.rowCount) }));
    } else {
      announce(
        h.msg('copied', {
          rows: counted('nRows', result.rowCount),
          columns: counted('nColumns', result.columnCount),
        }),
      );
    }
  }

  /**
   * Copy the selected cells. `event` is the `copy` (or `cut`) event when the user pressed
   * Ctrl/⌘+C (or X). `quiet`: the caller announces the outcome itself.
   */
  function copyCells(
    input: unknown,
    source: AeGridChangeSource,
    event?: ClipboardEvent,
    quiet = false,
  ): Promise<AeGridCopyResult> | null {
    if (!host) return null;
    const options = copyOptions(input, copyOptions(clipboardDefaults));
    const blocks = selectionBlocks();
    const rows = rowTotal(blocks);
    if (rows === 0 || widest(blocks) === 0) {
      return event
        ? null
        : Promise.resolve({
            text: '',
            rowCount: 0,
            columnCount: 0,
            cellCount: 0,
            written: false,
            truncated: false,
          });
    }
    const shot = snapshot(
      blocks,
      host.view,
      options.values === 'raw',
      options.groupRows,
      options.groupHeaders === true,
      // Notes-in-exports and cell spanning slices.
      {
        spans: options.html && options.spans !== false,
        notes: options.notes ? 'column' : undefined,
      },
    );
    // With notes the blocks have one more column.
    const columns = widest(shot.blocks);
    const cells = rows * columns;
    const withHtml = options.html && cells <= MAX_HTML_CELLS;
    const writer = new ClipboardWriter(shot, {
      raw: options.values === 'raw',
      headers: options.headers,
      html: withHtml,
      guard: options.guardFormulas,
    });
    const finish = (walked: { rows: number; stopped: boolean }): Built => ({
      text: writer.finishText(),
      html: writer.finishHtml(),
      rows: walked.rows,
      cells: writer.cells,
      truncated: walked.stopped,
    });
    const result = (built: Built, written: boolean): AeGridCopyResult => {
      const done = {
        text: built.text,
        rowCount: built.rows,
        columnCount: columns,
        cellCount: built.cells,
        written,
        truncated: built.truncated,
      };
      reportCopy(done, source, quiet);
      return done;
    };
    copyAbort?.abort();
    copyAbort = null;

    if (cells <= SYNC_COPY_CELLS) {
      const built = finish(walkSync(shot, writer));
      if (event && event.clipboardData) {
        // The most dependable way: needs no permission and works outside secure contexts.
        event.clipboardData.setData('text/plain', built.text);
        if (withHtml) event.clipboardData.setData('text/html', built.html);
        event.preventDefault();
        return Promise.resolve(result(built, true));
      }
      return writeDeferred(Promise.resolve(built), withHtml).then((written) =>
        result(built, written),
      );
    }

    // Too large to build inside the event: build in slices and give the clipboard a promise.
    if (event) event.preventDefault();
    const abort = (copyAbort = new AbortController());
    announce((host as GridHost).msg('copying', { count: count(rows) }));
    const maxRows = Math.max(1, Math.floor(MAX_COPY_CELLS / columns));
    const built = walkChunked(
      shot,
      writer,
      new Slicer(abort.signal),
      maxRows,
      progressReporter('copy', rows),
    ).then(finish);
    const written = writeDeferred(built, withHtml);
    return built.then(async (done) => {
      if (copyAbort === abort) copyAbort = null;
      return result(done, await written);
    });
  }

  /**
   * Whether a clipboard event is about the grid's cells: it comes from a body cell, or from a
   * header cell while a range exists (focus is there after a column menu closes, and the range is
   * still what the user sees selected). Never from a text field or from inside a popup, whose
   * own text is what the user copies or pastes there.
   */
  function forCells(event: Event): boolean {
    if (!host) return false;
    const path = event.composedPath();
    if (isEditable(path[0])) return false;
    if (path.includes(host.body)) return true;
    if (stored.length === 0 || !path.includes(host.overlay)) return false;
    for (const target of path) {
      if (target === host.overlay) break;
      if (target instanceof Element && target.classList.contains('popup')) return false;
    }
    return true;
  }

  const onCopy = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || !forCells(event)) return;
    // A rejected large copy has been announced; there is nobody to hand the error to.
    copyCells(undefined, 'user', event)?.catch(() => undefined);
  };

  // ---------------------------------------------------------------- cut

  /** What is selected, to tell whether it is still the same when a large copy has finished. */
  function selectionKey(): string {
    const active = host ? host.active : null;
    return JSON.stringify([stored, active ? [active.row, active.col.col.id] : null]);
  }

  /**
   * Cut = copy, then empty the editable cells through the editing layer, the way Delete does.
   * Nothing is cleared unless the copy reached the clipboard and the selection is still the one
   * that was copied.
   */
  function cutCells(
    input: unknown,
    source: AeGridChangeSource,
    event?: ClipboardEvent,
  ): Promise<AeGridCutResult> | null {
    if (!host) return null;
    const h = host;
    const none = { cleared: 0, requested: 0, readOnly: 0, required: 0 };
    let cells = 0;
    for (const block of selectionBlocks()) {
      cells += Math.max(0, block.bottom - block.top + 1) * block.cols.length;
    }
    if (cells > MAX_CLEAR_CELLS) {
      // Half a cut (copied, not cleared) would be worse than none.
      if (event) event.preventDefault();
      announce(h.msg('cutTooMany', { limit: count(MAX_CLEAR_CELLS) }));
      return Promise.resolve({
        text: '',
        rowCount: 0,
        columnCount: 0,
        cellCount: 0,
        written: false,
        truncated: false,
        ...none,
      });
    }
    const key = selectionKey();
    const copied = copyCells(input, source, event, true);
    if (!copied) return null;
    return copied.then((result) => {
      if (result.cellCount === 0) return { ...result, ...none };
      let counts = none;
      let text: string;
      if (!result.written) {
        text = h.msg('cutFailed');
      } else if (host !== h || selectionKey() !== key) {
        text = h.msg('cutChanged');
      } else {
        counts = h.clearUserCells() ?? none;
        const cell = (n: number) => h.msg('nCells', { count: count(n) }, n);
        text =
          grid().editMode === 'apply'
            ? h.msg('cutDone', { cells: cell(counts.cleared) })
            : h.msg(
                'cutRequested',
                { cells: cell(result.cellCount), count: count(counts.requested) },
                counts.requested,
              );
        if (counts.readOnly > 0) {
          text = h.msg('cutReadOnly', { text, count: count(counts.readOnly) }, counts.readOnly);
        }
        if (counts.required > 0) {
          text = h.msg('cutRequired', { text, count: count(counts.required) });
        }
      }
      const detail: AeGridCutEventDetail = {
        rowCount: result.rowCount,
        columnCount: result.columnCount,
        cellCount: result.cellCount,
        written: result.written,
        truncated: result.truncated,
        ...counts,
        source,
      };
      h.emit('ae-grid-cut', detail);
      announce(text);
      return { ...result, ...counts };
    });
  }

  const onCut = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || !forCells(event)) return;
    cutCells(undefined, 'user', event)?.catch(() => undefined);
  };

  // ---------------------------------------------------------------- paste

  function pasteText(
    input: unknown,
    rawOptions: unknown,
    source: AeGridChangeSource,
  ): AeGridPasteEventDetail | null {
    if (!host) return null;
    if (typeof input !== 'string') {
      if (input !== undefined && input !== null) warn('paste() needs the text to paste');
      return null;
    }
    const h = host;
    const options = plainObject(rawOptions, 'paste options');
    const delimiter = pick(
      options,
      'delimiter',
      ['auto', '\t', ',', ';'] as const,
      'auto',
      'paste options',
    );
    let truncated = false;
    let text = input;
    if (text.length > MAX_PASTE_CHARS) {
      text = text.slice(0, MAX_PASTE_CHARS);
      truncated = true;
    }
    if (text === '') return null;
    const layout = h.layout;
    const rows = h.view.rowCount;
    const [first, last] = dataColumns(layout);
    if (rows === 0 || last < first) return null;
    // Pivot slice: the rows of a pivot are aggregates, not data that could take a value.
    if (h.source.derived) return null;
    // Where the paste starts: the top left of the current range, else the active cell.
    const bounds = resolve();
    const target = bounds[bounds.length - 1];
    let top: number;
    let left: number;
    let height = 1;
    let width = 1;
    if (target) {
      top = target.top;
      left = target.left;
      height = target.bottom - target.top + 1;
      width = target.right - target.left + 1;
    } else {
      const active = h.active;
      if (!active || active.row < 0 || active.col.col.special) return null;
      top = active.row;
      left = active.col.index;
    }
    const block = parseDelimited(text, delimiter, MAX_PASTE_CELLS);
    if (block.truncated) truncated = true;
    const blockRows = block.rows.length;
    const blockCols = block.width;
    if (blockRows === 0 || blockCols === 0) return null;
    // Like a spreadsheet: a selection that is a whole multiple of the block is filled with
    // repeats of it; any other selection receives the block once, from its top left cell.
    let outRows = height % blockRows === 0 ? height : blockRows;
    let outCols = width % blockCols === 0 ? width : blockCols;
    outRows = Math.min(outRows, rows - top);
    outCols = Math.min(outCols, last - left + 1);
    if (outRows * outCols > MAX_PASTE_CELLS) {
      outRows = Math.max(1, Math.floor(MAX_PASTE_CELLS / outCols));
      truncated = true;
    }
    const parser = new ValueParser(h.locale);
    const changes: AeGridPasteChange[] = [];
    const rejected: AeGridPasteRejection[] = [];
    const cols = layout.cols;
    for (let r = 0; r < outRows; r++) {
      const rowIndex = top + r;
      const sourceIndex = h.view.sourceAt(rowIndex);
      // Rows that are not data rows (group headers) take no values.
      if (sourceIndex < 0) continue;
      const line = block.rows[r % blockRows];
      const rowId = h.source.rowId(sourceIndex);
      for (let c = 0; c < outCols; c++) {
        const cellText = line[c % blockCols];
        // A short line leaves the cells beyond its end untouched.
        if (cellText === undefined) continue;
        const col = cols[left + c].col;
        const parsed = parser.parse(cellText, col, h.source.value(sourceIndex, col));
        if (parsed.ok) {
          changes.push({ rowId, rowIndex, columnId: col.id, value: parsed.value, text: cellText });
        } else {
          rejected.push({
            rowId,
            rowIndex,
            columnId: col.id,
            text: cellText,
            reason: parsed.reason,
          });
        }
      }
    }
    const detail: AeGridPasteEventDetail = {
      changes,
      rejected,
      range: {
        startRow: top,
        endRow: top + outRows - 1,
        startColumn: cols[left].col.id,
        endColumn: cols[left + outCols - 1].col.id,
      },
      truncated,
      source,
    };
    const event = new CustomEvent<AeGridPasteEventDetail>('ae-grid-paste', {
      detail,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    // In `editMode="request"` the grid never writes data: whoever listens applies
    // `detail.changes`. In `editMode="apply"` an unprevented paste is written here.
    if (!h.element.dispatchEvent(event)) return detail;
    const written = applyPaste(detail);
    if (mode === 'range' && (outRows > 1 || outCols > 1 || target)) {
      stored = [
        {
          anchorRow: detail.range.startRow,
          anchorCol: detail.range.startColumn,
          focusRow: detail.range.endRow,
          focusCol: detail.range.endColumn,
        },
      ];
      changed('user');
    }
    if (truncated) {
      announce(h.msg('pasteLimited', { count: count(MAX_PASTE_CELLS) }));
    } else if (written) {
      const skipped = detail.rejected.length;
      const cells = counted('nCells', detail.applied ?? 0);
      announce(
        skipped > 0
          ? h.msg('pastedSkipped', { cells, count: count(skipped) })
          : h.msg('pasted', { cells }),
      );
    } else if (rejected.length > 0) {
      announce(h.msg('pasteRejected', { count: count(rejected.length) }, rejected.length));
    }
    return detail;
  }

  /**
   * The default of an unprevented paste where the grid applies edits (`editMode="apply"`): the
   * changes, as the listeners left them, go through the editing layer, which holds every cell to
   * its editor's rules and writes them as one undo step. Cells it refuses join `detail.rejected`.
   * Returns false, and writes nothing, where the application applies edits itself.
   */
  function applyPaste(detail: AeGridPasteEventDetail): boolean {
    const h = host as GridHost;
    const edits: UserEdit[] = [];
    const origin = new Map<UserEdit, AeGridPasteChange>();
    const list = Array.isArray(detail.changes) ? detail.changes.slice(0, MAX_PASTE_CELLS) : [];
    // The rows of all changes are found together (see `indicesOfIds` in row-source.ts).
    const sources = indicesOfIds(
      h.source,
      list.map((change) =>
        change === null || typeof change !== 'object' ? undefined : change.rowId,
      ),
    );
    for (let k = 0; k < list.length; k++) {
      const change = list[k];
      if (change === null || typeof change !== 'object') continue;
      const source = sources[k];
      const col = typeof change.columnId === 'string' ? h.column(change.columnId) : undefined;
      if (source < 0 || !col || col.special) continue;
      const text = typeof change.text === 'string' ? change.text : String(change.value ?? '');
      const edit = { source, col, value: change.value, text };
      edits.push(edit);
      origin.set(edit, change);
    }
    const result = h.applyUserEdits(edits);
    if (!result) return false;
    detail.applied = result.applied;
    for (const refusal of result.rejected) {
      const change = origin.get(refusal.edit) as AeGridPasteChange;
      detail.rejected.push({
        rowId: change.rowId,
        rowIndex: change.rowIndex,
        columnId: change.columnId,
        text: refusal.edit.text,
        reason: refusal.reason,
        message: refusal.message,
      });
    }
    return true;
  }

  const onPaste = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || !forCells(event) || !event.clipboardData) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    pasteText(text, undefined, 'user');
  };

  // ---------------------------------------------------------------- export

  interface ExportPlan {
    shot: CellSnapshot;
    headers: boolean;
    raw: boolean;
    signal: AbortSignal | undefined;
    downloadFileName: string | null;
    columns: number;
    rows: number;
    /**
     * Rows the walk will write: `rows` less the rows of the view that have no cells for this
     * export (group rows and the total row without `groupRows`, rows that are not loaded).
     * `null` when that was not counted: more than `MAX_COUNTED_ROWS` rows of such a view, or
     * a format that does not use the count (only the page count of a PDF does).
     */
    written: number | null;
    /** Deepest outline level of the rows when group rows are written; 0 otherwise. */
    outline: number;
    options: Record<string, unknown>;
  }

  /** Deepest level of the rows of a view under their group rows or tree rows; 0 when flat. */
  function outlineDepth(view: RowView): number {
    const groups = view.groups;
    if (!groups) return 0;
    if (!groups.tree) return groups.depth;
    let deepest = 0;
    const levels = groups.level;
    for (let i = 0; i < groups.nodeCount && deepest < XLSX_MAX_OUTLINE; i++) {
      if (levels[i] > deepest) deepest = levels[i];
    }
    return deepest;
  }

  /**
   * How many rows of a snapshot the walkers write. A view of data rows only (the current view
   * without group rows, all of it loaded) needs no count; any other is counted row by row up
   * to `MAX_COUNTED_ROWS`, and not at all beyond.
   *
   * This runs before `ae-grid-export-start`, so it decides from what the view knows of a row
   * and reads nothing of it: a data row is written, a group row and the total row are written
   * when the snapshot describes such rows (`summary`, which accepts exactly these two kinds),
   * a row that is not loaded is not. `summary()` itself is not asked: it reads the row (the
   * group's key and text, its aggregates), and a listener that refuses the export must be
   * able to prevent every read.
   */
  function writtenRows(shot: CellSnapshot, total: number, dataOnly: boolean): number | null {
    const view = shot.view;
    if (dataOnly && !view.loadedSpans) return total;
    if (total > MAX_COUNTED_ROWS) return null;
    const summaries = !!shot.summary;
    let rows = 0;
    for (const block of shot.blocks) {
      const spans = view.loadedSpans
        ? view.loadedSpans(block.top, block.bottom)
        : [[block.top, block.bottom]];
      for (const [top, bottom] of spans) {
        for (let v = top; v <= bottom; v++) {
          if (view.sourceAt(v) >= 0) rows++;
          else if (summaries) {
            const kind = view.kindAt(v);
            if (kind === ROW_GROUP || kind === ROW_TOTAL) rows++;
          }
        }
      }
    }
    return rows;
  }

  function planExport(
    input: unknown,
    what: string,
    format: 'csv' | 'xlsx' | 'pdf' = 'csv',
  ): ExportPlan {
    const h = host as GridHost;
    const raw = plainObject(input, what);
    const scope = pick(raw, 'scope', ['view', 'range', 'page'] as const, 'view', what);
    const groupRows = flag(raw, 'groupRows', false, what);
    // The whole view without group rows is every filtered data row in the grid's order, also the
    // rows of collapsed groups: what a file holds does not depend on which groups are open.
    // With group rows, and for ranges, it is the rows as displayed.
    const view = scope === 'view' && !groupRows ? h.dataView : h.view;
    // Quick slice: the rows of the page on display (every displayed row without pagination).
    const page = scope === 'page' ? h.metrics.page : undefined;
    let blocks: Block[];
    if (scope === 'range') {
      blocks = selectionBlocks();
    } else {
      let cols = h.layout.cols.filter((laid) => !laid.col.special).map((laid) => laid.col);
      if (Array.isArray(raw.columns)) {
        const wanted: typeof cols = [];
        if (raw.columns.length > MAX_EXPORT_COLUMN_IDS) {
          warn(
            `${what}.columns holds ${raw.columns.length} ids; the first ${MAX_EXPORT_COLUMN_IDS} are used`,
          );
        }
        for (const id of raw.columns.slice(0, MAX_EXPORT_COLUMN_IDS)) {
          const laid = typeof id === 'string' ? h.layout.byId.get(id) : undefined;
          if (!laid || laid.col.special) {
            warn(
              `${what}.columns: ${JSON.stringify(id)?.slice(0, 60)} is not a shown column and was ignored`,
            );
          } else if (!wanted.includes(laid.col)) {
            wanted.push(laid.col);
          }
        }
        cols = wanted;
      } else if (raw.columns !== undefined) {
        warn(`${what}.columns must be an array of column ids and was ignored`);
      }
      // Row features slice: the row numbers as a first column, when asked for.
      if (cols.length > 0 && flag(raw, 'rowNumbers', false, what)) {
        cols = [rowNumberColumn(h.msg('rowNumberHeader')), ...cols];
      }
      blocks =
        cols.length === 0
          ? []
          : page
            ? [{ top: page.first, bottom: page.last, cols }]
            : [{ top: 0, bottom: view.rowCount - 1, cols }];
    }
    // Aborting is listened for, so what stops an export must be a signal, not something with
    // an `aborted` of its own; anything else is refused aloud, because the caller counts on it.
    let signal: AbortSignal | undefined;
    const stops = raw.signal;
    if (
      stops !== null &&
      typeof stops === 'object' &&
      'aborted' in stops &&
      typeof (stops as AbortSignal).addEventListener === 'function' &&
      typeof (stops as AbortSignal).removeEventListener === 'function'
    ) {
      signal = stops as AbortSignal;
    } else if (stops !== undefined && stops !== null) {
      warn(
        `${what}.signal must be an AbortSignal, got ${given(stops)}; the export cannot be stopped`,
      );
    }
    let name: string | null = null;
    if (typeof raw.downloadFileName === 'string') name = raw.downloadFileName;
    else if (raw.downloadFileName !== undefined) warn(`${what}.downloadFileName must be a string`);
    // A PDF is for reading: it holds what the grid shows unless raw values are asked for.
    const values = pick(
      raw,
      'values',
      ['raw', 'formatted'] as const,
      format === 'pdf' ? 'formatted' : 'raw',
      what,
    );
    // Notes-in-exports and cell spanning slices: a workbook has comments and merged cells, a PDF
    // merged boxes; CSV (and a PDF) can only add the notes as one more column.
    const notes = flag(raw, 'notes', false, what);
    const shot = snapshot(
      blocks,
      view,
      values === 'raw',
      groupRows,
      flag(raw, 'groupHeaders', false, what),
      {
        spans: format !== 'csv' && flag(raw, 'spans', true, what),
        notes: !notes ? undefined : format === 'xlsx' ? 'comments' : 'column',
      },
    );
    blocks = shot.blocks as Block[];
    const rows = rowTotal(blocks);
    return {
      shot,
      outline: groupRows ? outlineDepth(view) : 0,
      headers: flag(raw, 'headers', true, what),
      raw: values === 'raw',
      signal,
      downloadFileName: name,
      columns: widest(blocks),
      rows,
      // Only the page count of a PDF needs it.
      written:
        format === 'pdf' ? writtenRows(shot, rows, view === h.dataView && scope === 'view') : null,
      options: raw,
    };
  }

  function finishExport(
    format: 'csv' | 'xlsx' | 'pdf',
    blob: Blob,
    plan: ExportPlan,
    rows: number,
    truncated: boolean,
    extra?: Partial<AeGridExportEventDetail>,
    /**
     * What the console is told about a file that was cut short. `null`: nothing, because the
     * limit that cut it is one the caller set in the call (`maxPages`). The console is for
     * input the grid changed or refused and for a loss the caller did not choose; what the
     * call asked for is in `ae-grid-export` and announced, and that is enough.
     */
    cut: string | null = 'the limit was reached',
  ): Blob {
    const h = host as GridHost;
    // Stopped while the last parts of the file were written (after the last pause of the walk):
    // an export that was cancelled never reports a file and never saves one.
    if (plan.signal?.aborted) throw abortError();
    const detail: AeGridExportEventDetail = {
      format,
      rowCount: rows,
      columnCount: plan.columns,
      size: blob.size,
      truncated,
      ...extra,
    };
    h.emit('ae-grid-export', detail);
    const label = format.toUpperCase();
    announce(
      truncated
        ? h.msg('exportTruncated', { count: count(rows), format: label })
        : h.msg('exported', { count: count(rows), format: label }, rows),
    );
    if (truncated && cut !== null) warn(`export to ${label} stopped after ${rows} rows: ${cut}`);
    if (plan.downloadFileName !== null) download(blob, fileName(plan.downloadFileName, format));
    return blob;
  }

  /**
   * Say that a file is about to be built, before any row is read for it: how many rows and
   * columns, for a PDF about how many pages, and whether a limit will cut it. A listener that
   * calls `preventDefault()` stops the export, which then rejects like an aborted one.
   */
  function startExport(
    format: 'csv' | 'xlsx' | 'pdf',
    plan: ExportPlan,
    maxRows: number,
    pages?: { count: number; exact: boolean; max: number },
  ): void {
    const detail: AeGridExportStartEventDetail = {
      format,
      rowCount: plan.rows,
      columnCount: plan.columns,
      truncated: plan.rows > maxRows || (!!pages && pages.count > pages.max),
      ...(pages ? { pageCount: pages.count, pageCountExact: pages.exact } : {}),
    };
    if (!(host as GridHost).emit('ae-grid-export-start', detail, true)) throw abortError();
  }

  async function exportCsv(input?: AeGridCsvExportOptions): Promise<Blob> {
    if (!host) throw new Error('[ae-grid] the grid has not rendered yet');
    const what = 'exportCsv options';
    const plan = planExport(input, what);
    return abortable(writeCsv(plan, what), plan.signal);
  }

  /**
   * The three writers below do the work of an export whose plan is made. The promise a caller
   * holds is the work or the signal, whichever is first (`abortable`): an export that is
   * stopped rejects at once, wherever its work is waiting.
   */
  async function writeCsv(plan: ExportPlan, what: string): Promise<Blob> {
    const writer = new CsvWriter(plan.shot, {
      delimiter: pick(plan.options, 'delimiter', [',', ';', '\t'] as const, ',', what),
      bom: flag(plan.options, 'bom', false, what),
      guard: flag(plan.options, 'guardFormulas', true, what),
      raw: plan.raw,
      headers: plan.headers,
    });
    const slicer = new Slicer(plan.signal);
    const maxRows = Math.max(1, Math.floor(MAX_EXPORT_CELLS / Math.max(1, plan.columns)));
    startExport('csv', plan, maxRows);
    if (plan.shot.blocks.length > 0) writer.header(plan.shot.blocks[0]);
    const walked = await walkChunked(
      plan.shot,
      writer,
      slicer,
      maxRows,
      progressReporter('csv', plan.rows),
    );
    const blob = await fileOf(writer.finish(), 'text/csv;charset=utf-8');
    return finishExport('csv', blob, plan, walked.rows, walked.stopped);
  }

  async function exportXlsx(input?: AeGridXlsxExportOptions): Promise<Blob> {
    if (!host) throw new Error('[ae-grid] the grid has not rendered yet');
    const what = 'exportXlsx options';
    const plan = planExport(input, what, 'xlsx');
    return abortable(writeXlsx(plan, what), plan.signal);
  }

  async function writeXlsx(plan: ExportPlan, what: string): Promise<Blob> {
    // The writer is loaded for the first file; from then on nothing is waited for here. An
    // export that was stopped while it loaded starts nothing.
    const { XLSX_MAX_ROWS, XlsxWriter, sheetName } =
      xlsxWriter.ready() ?? (await xlsxWriter.load());
    if (plan.signal?.aborted) throw abortError();
    const writer = new XlsxWriter(plan.shot, {
      sheetName: sheetName(plan.options.sheetName),
      headers: plan.headers,
      raw: plan.raw,
      compress: flag(plan.options, 'compress', true, what),
      locale: (host as GridHost).locale,
      outline: plan.outline,
    });
    // A sheet that is being compressed is dropped when the export is stopped.
    const stop = (): void => writer.cancel();
    plan.signal?.addEventListener('abort', stop);
    try {
      // A slice of rows is followed by the compression of what it wrote, in the same task and
      // on this thread: slices are shorter than elsewhere so that the two stay well under
      // 50 ms together.
      const slicer = new Slicer(plan.signal, 6);
      const maxRows = Math.min(
        XLSX_MAX_ROWS,
        Math.max(1, Math.floor(MAX_EXPORT_CELLS / Math.max(1, plan.columns))),
      );
      startExport('xlsx', plan, maxRows);
      await writer.prepare(slicer, maxRows);
      if (plan.shot.blocks.length > 0) writer.header(plan.shot.blocks[0]);
      const walked = await walkChunked(
        plan.shot,
        writer,
        slicer,
        maxRows,
        progressReporter('xlsx', plan.rows),
      );
      const blob = await fileOf(
        await writer.finish(),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      return finishExport('xlsx', blob, plan, walked.rows, walked.stopped);
    } finally {
      plan.signal?.removeEventListener('abort', stop);
    }
  }

  // ---------------------------------------------------------------- PDF export slice

  /** A value of an option as a warning shows it: a number as written, text in quotes. */
  function given(value: unknown): string {
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' ? JSON.stringify(shownValue(value)) : shownValue(value);
  }

  /**
   * A number option of an export. Nothing is taken silently: a value that is not a number (text,
   * `null`, `NaN`) gives the default, a number outside the limits the nearer limit (an infinite
   * one too), a fraction where a count is wanted (`whole`) the whole number below it; each with
   * one warning that names the option, the value given and the value used.
   */
  function measureOption(
    raw: Record<string, unknown>,
    key: string,
    fallback: number,
    min: number,
    max: number,
    what: string,
    whole = false,
  ): number {
    const value = raw[key];
    if (value === undefined) return fallback;
    const name = `${what}.${key}`;
    if (typeof value !== 'number' || Number.isNaN(value)) {
      warn(`${name} must be a number, got ${given(value)}; using ${fallback}`);
      return fallback;
    }
    // A limit that is computed (a quarter of a side) is shown to the hundredth.
    const shown = (limit: number): number => Math.round(limit * 100) / 100;
    if (value < min || value > max) {
      const used = value < min ? min : max;
      warn(
        `${name} must be between ${shown(min)} and ${shown(max)}, got ${value}; using ${shown(used)}`,
      );
      return used;
    }
    if (whole && !Number.isInteger(value)) {
      const used = Math.max(min, Math.floor(value));
      warn(`${name} must be a whole number, got ${value}; using ${used}`);
      return used;
    }
    return value;
  }

  async function exportPdf(input?: AeGridPdfExportOptions): Promise<Blob> {
    if (!host) throw new Error('[ae-grid] the grid has not rendered yet');
    const what = 'exportPdf options';
    const plan = planExport(input, what, 'pdf');
    return abortable(writePdf(plan, what), plan.signal);
  }

  async function writePdf(plan: ExportPlan, what: string): Promise<Blob> {
    // As for a workbook: the writer and the font reader are loaded for the first file.
    const {
      PDF_MAX_PAGES,
      PDF_MAX_SIDE,
      PDF_AUTO_TAGGED_CELLS,
      PDF_MAX_TAGGED_CELLS,
      PDF_MIN_SIDE,
      PDF_PAGE_SIZES,
      PdfFont,
      PdfWriter,
    } = pdfWriter.ready() ?? (await pdfWriter.load());
    if (plan.signal?.aborted) throw abortError();
    const h = host as GridHost;
    const raw = plan.options;
    let width = PDF_PAGE_SIZES.a4[0];
    let height = PDF_PAGE_SIZES.a4[1];
    const size = raw.pageSize;
    // An own key only: "constructor" is not a paper size.
    const paper = typeof size === 'string' ? size.toLowerCase() : '';
    const named = Object.prototype.hasOwnProperty.call(PDF_PAGE_SIZES, paper)
      ? PDF_PAGE_SIZES[paper]
      : undefined;
    const landscape =
      pick(raw, 'orientation', ['portrait', 'landscape'] as const, 'portrait', what) ===
      'landscape';
    if (named) {
      [width, height] = landscape ? [named[1], named[0]] : named;
    } else if (size !== null && typeof size === 'object' && !Array.isArray(size)) {
      const custom = size as Record<string, unknown>;
      width = measureOption(custom, 'width', width, PDF_MIN_SIDE, PDF_MAX_SIDE, `${what}.pageSize`);
      height = measureOption(
        custom,
        'height',
        height,
        PDF_MIN_SIDE,
        PDF_MAX_SIDE,
        `${what}.pageSize`,
      );
    } else {
      if (size !== undefined) {
        warn(`${what}.pageSize must be a paper name or { width, height }; using "a4"`);
      }
      if (landscape) [width, height] = [height, width];
    }
    const direction = pick(raw, 'direction', ['auto', 'ltr', 'rtl'] as const, 'auto', what);
    let title = '';
    if (typeof raw.title === 'string') {
      title = raw.title.slice(0, PDF_MAX_TITLE);
      if (raw.title.length > PDF_MAX_TITLE) {
        warn(
          `${what}.title is longer than ${PDF_MAX_TITLE} characters; the first ${PDF_MAX_TITLE} are used`,
        );
      }
    } else if (raw.title !== undefined) warn(`${what}.title must be a string`);
    const groupBreaks = flag(raw, 'groupPageBreaks', false, what);
    // A file holds 2,000 pages unless more are asked for; the format's own limit is 50,000.
    const maxPages = measureOption(
      raw,
      'maxPages',
      PDF_DEFAULT_MAX_PAGES,
      1,
      PDF_MAX_PAGES,
      what,
      true,
    );
    // Fonts of the page: read as hostile input; one that cannot be used is left out with a
    // warning, and the text is then written in the standard fonts.
    const font = raw.font === undefined ? null : PdfFont.read(raw.font, `${what}.font`);
    let boldFont: PdfFont | null = null;
    if (raw.boldFont !== undefined) {
      if (font) boldFont = PdfFont.read(raw.boldFont, `${what}.boldFont`);
      else warn(`${what}.boldFont needs a font; it is ignored`);
    }
    // The structure of a file is an object per cell: a large export has it only when asked,
    // and beyond a size not at all.
    const cells = plan.rows * Math.max(1, plan.columns);
    let tagged = flag(raw, 'tagged', cells <= PDF_AUTO_TAGGED_CELLS, what);
    if (tagged && cells > PDF_MAX_TAGGED_CELLS) {
      tagged = false;
      warn(
        `export to PDF: more than ${PDF_MAX_TAGGED_CELLS} cells, so the file is written without tags`,
      );
    }
    const writer = new PdfWriter(plan.shot, {
      signal: plan.signal,
      maxPages,
      width,
      height,
      margin: measureOption(raw, 'margin', 36, 0, Math.min(width, height) / 4, what),
      fontSize: measureOption(raw, 'fontSize', 9, 4, 24, what),
      title,
      headers: plan.headers,
      repeatHeaders: flag(raw, 'repeatHeaders', true, what),
      pageNumbers: flag(raw, 'pageNumbers', true, what),
      fit: pick(raw, 'fit', ['width', 'split'] as const, 'width', what),
      wrap: flag(raw, 'wrap', false, what),
      maxLines: measureOption(raw, 'maxLines', 4, 1, 20, what, true),
      rtl: direction === 'auto' ? rtl() : direction === 'rtl',
      raw: plan.raw,
      compress: flag(raw, 'compress', true, what),
      // The language of the text: the grid's locale, else what the page says around the grid,
      // else the browser's.
      language:
        h.locale ||
        h.element.closest('[lang]')?.getAttribute('lang') ||
        (typeof navigator === 'undefined' ? '' : navigator.language),
      // Without a title the file is named in its properties after the grid's accessible name.
      name: (h.element.getAttribute('aria-label') ?? '').trim().slice(0, 200),
      font,
      boldFont,
      tagged,
      pageLabel: (page, pages) => h.msg('pdfPage', { page: count(page), pages: count(pages) }),
      breakBefore: groupBreaks
        ? (viewIndex) => {
            const info = grid().getRow(viewIndex);
            return !!info && info.kind === 'group' && info.group.level === 0;
          }
        : undefined,
    });
    const slicer = new Slicer(plan.signal);
    if (plan.shot.blocks.length > 0) writer.header(plan.shot.blocks[0]);
    const maxRows = Math.max(1, Math.floor(MAX_EXPORT_CELLS / Math.max(1, plan.columns)));
    // The size is known before the first row is written: the page is laid out, the rows counted.
    // The count is the one the writer arrives at when every row is one line on a table of its
    // own; otherwise it is an estimate, and the event says so.
    // Rows of the view that this export does not write (a group row without `groupRows`) take
    // no room: the pages are those of the rows the walk writes, where that is known.
    const wrap = flag(raw, 'wrap', false, what);
    const written = plan.written ?? plan.rows;
    startExport('pdf', plan, maxRows, {
      count: writer.estimatePages(written),
      exact:
        !wrap &&
        !groupBreaks &&
        plan.shot.blocks.length <= 1 &&
        plan.written !== null &&
        written <= maxRows,
      max: maxPages,
    });
    const walked = await walkChunked(
      plan.shot,
      writer,
      slicer,
      maxRows,
      progressReporter('pdf', plan.rows),
    );
    const parts = await writer.finish(() => (slicer.due ? slicer.pause() : null));
    const blob = await fileOf(parts as BlobPart[], 'application/pdf');
    const replaced = writer.replaced;
    const unshaped = writer.unshaped;
    // A file that stopped at its page limit: the console says so only when nobody set that
    // limit (the default, or a `maxPages` that was not a number and gave the default). A
    // number in the call, the default itself or one that was clamped (which has its own
    // warning), is the caller's limit: `truncated` reports what was asked for. The limit of
    // cells is nobody's choice and is always said.
    const pages = raw.maxPages;
    const chosen = typeof pages === 'number' && !Number.isNaN(pages);
    const done = finishExport(
      'pdf',
      blob,
      plan,
      walked.rows,
      walked.stopped,
      {
        pageCount: writer.pageCount,
        replacedCharacters: replaced,
        unshapedCharacters: unshaped,
        tagged,
      },
      !writer.full
        ? undefined
        : chosen
          ? null
          : `the file holds ${maxPages} pages unless maxPages says otherwise`,
    );
    // Never silently: the reader of the file sees `?`, or letters that are not joined; the
    // person who exports is told how many (in place of the plain "exported" announcement), and
    // `ae-grid-export` reports both counts.
    const told: string[] = [];
    if (replaced > 0) {
      told.push(h.msg('pdfReplaced', { count: count(replaced) }, replaced));
      // The console too, when the fonts are the standard ones nobody chose (no `font`, or one
      // that could not be used): the remedy is a font. With a font of the caller's the loss
      // is what the call asked for.
      if (!font) {
        warn(
          `export to PDF: ${replaced} characters are not in the standard fonts of the file and were written as "?"; give exportPdf() a font that has them`,
        );
      }
    }
    if (unshaped > 0) {
      // The text is in the file and can be searched, but it does not look as it is written.
      // Only a font of the caller's writes such characters at all, so the console is silent.
      told.push(h.msg('pdfUnshaped', { count: count(unshaped) }, unshaped));
    }
    if (told.length > 0) announce(told.join('\n'));
    return done;
  }

  // ---------------------------------------------------------------- layer

  return {
    name: 'ranges',

    connect(h: GridHost): void {
      host = h;
      h.body.classList.toggle('range-select', mode === 'range');
      h.body.addEventListener('mousedown', onMouseDown);
      // On the element, so that they survive the element being moved in the document.
      h.element.addEventListener('copy', onCopy as EventListener);
      h.element.addEventListener('cut', onCut as EventListener);
      h.element.addEventListener('paste', onPaste as EventListener);
      if (stored.length > 0) changed('api');
    },

    keydown,
    pointerdown,

    /** Plain navigation leaves no range behind, also when a layer before this one took the key. */
    navigated(): void {
      if (host && mode === 'range' && stored.length > 0) clear('user');
    },

    afterPaint(): void {
      if (!host) return;
      const key = resolvedKey;
      const before = resolved;
      resolve();
      // The view or the layout changed under the ranges: report, and mark the cells once more.
      if (key !== resolvedKey && (before.length > 0 || resolved.length > 0)) {
        commit('api');
        const h = host;
        queueMicrotask(() => h.repaint());
      }
      layoutOverlays();
    },

    disconnect(): void {
      endDrag();
      copyAbort?.abort();
      copyAbort = null;
    },

    get mode(): CellSelectionMode {
      return mode;
    },

    set mode(value: CellSelectionMode) {
      let next: CellSelectionMode = 'range';
      if (value === 'none' || value === 'range') next = value;
      else if (value !== undefined && value !== null)
        warn('cellSelection must be "range" or "none"');
      if (next === mode) return;
      mode = next;
      if (host) host.body.classList.toggle('range-select', mode === 'range');
      if (mode === 'none') {
        endDrag();
        clear('api');
      }
    },

    get clipboardOptions(): AeGridCopyOptions {
      return { ...copyOptions(clipboardDefaults) };
    },

    set clipboardOptions(value: AeGridCopyOptions) {
      clipboardDefaults = copyOptions(value);
    },

    getRanges: publicRanges,
    setRanges,

    copy(options?: AeGridCopyOptions): Promise<AeGridCopyResult> {
      const result = copyCells(options, 'api');
      if (!result) return Promise.reject(new Error('[ae-grid] the grid has not rendered yet'));
      return result;
    },

    cut(options?: AeGridCopyOptions): Promise<AeGridCutResult> {
      const result = cutCells(options, 'api');
      if (!result) return Promise.reject(new Error('[ae-grid] the grid has not rendered yet'));
      return result;
    },

    paste(text: unknown, options?: AeGridPasteOptions): AeGridPasteEventDetail | null {
      return pasteText(text, options, 'api');
    },

    exportCsv,
    exportXlsx,
    exportPdf,
  };
}
