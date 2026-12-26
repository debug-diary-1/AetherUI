/**
 * Pinned rows: the layer behind `grid.pinnedRows`.
 *
 * Pinned rows are not rows of the view. They live in two bands (`GridHost.band`), row groups that
 * stay in view above and below the scrolling rows, so sorting, filtering, grouping, selection and
 * cell ranges never see them. A band row has the same cell geometry as a body row (pinned columns
 * stick, the unpinned ones are windowed with the body's column window), which keeps it aligned
 * while the grid scrolls sideways.
 *
 * The bands are part of the keyboard grid: ArrowDown on the header leads into the top band,
 * ArrowUp on the first row too, and the same at the lower edge. Their cells are focusable but are
 * never the tab stop: the grid keeps one, its active cell.
 */
import type { Col, GridHost, GridLayer, LaidCol, RenderWindow } from './contracts.js';
import { REGION_CENTER, REGION_LEFT } from './contracts.js';
import { indicesOfIds, readPath } from './row-source.js';
import { describe, warn } from './warn.js';
import type { AeGridPinnedRow, AeGridPinnedRows, AeGridRowId } from '../types.js';

/** Most rows in one band. */
export const MAX_PINNED_ROWS = 50;
/** The band of pinned rows sits right at the scrolling rows; other bands go outside it. */
const BAND_ORDER = 0;
/** `order` of the spacer that reserves the width of the unpinned columns (as in the renderer). */
const SPACER_ORDER = 100000;

type Edge = 'top' | 'bottom';
const EDGES: readonly Edge[] = ['top', 'bottom'];

/** A pinned row as given: the id of a row of the data, or a row object of its own. */
interface Entry {
  id: AeGridRowId | null;
  row: Record<string, unknown> | null;
}

interface CellRec {
  el: HTMLElement;
  text: Text;
  shown: string;
  laid: LaidCol;
}

interface RowRec {
  el: HTMLElement;
  spacer: HTMLElement;
  cells: Map<string, CellRec>;
  entry: Entry;
  /** Index of an id row in the source. */
  index: number;
  layoutVersion: number;
  rowIndex: number;
}

interface Band {
  edge: Edge;
  entries: Entry[];
  el: HTMLElement | null;
  rows: RowRec[];
}

export interface PinnedRowsLayer extends GridLayer {
  /** The validated `pinnedRows` setting. */
  readonly config: AeGridPinnedRows;
  configure(input: unknown): void;
  /** The element of a cell of a pinned row, by the row's position among the rows shown. */
  cell(edge: unknown, index: unknown, columnId: unknown): HTMLElement | null;
}

function isId(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function entriesOf(input: unknown, what: string): Entry[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    warn(`${what} must be an array of row ids or row objects and was ignored`);
    return [];
  }
  const out: Entry[] = [];
  const seen = new Set<AeGridRowId>();
  for (const raw of input as unknown[]) {
    if (out.length >= MAX_PINNED_ROWS) {
      warn(`${what}: only the first ${MAX_PINNED_ROWS} rows are pinned`);
      break;
    }
    if (isId(raw)) {
      if (!seen.has(raw)) out.push({ id: raw, row: null });
      seen.add(raw);
    } else if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      out.push({ id: null, row: raw as Record<string, unknown> });
    } else {
      warn(`${what}: ${describe(raw)} is not a row id or a row object and was ignored`);
    }
  }
  return out;
}

const idsOf = (band: Band): AeGridRowId[] =>
  band.entries.filter((entry) => entry.id !== null).map((entry) => entry.id as AeGridRowId);

export function pinnedRowsLayer(): PinnedRowsLayer {
  let host: GridHost | null = null;
  const bands: Record<Edge, Band> = {
    top: { edge: 'top', entries: [], el: null, rows: [] },
    bottom: { edge: 'bottom', entries: [], el: null, rows: [] },
  };
  /** Bumps when the setting changes. */
  let version = 0;
  /** What the bands were last built from. */
  let builtKey = '';
  let builtSource: unknown = null;
  /** Column that is kept rendered in a band row because its cell has focus. */
  let keep: { row: RowRec; colId: string } | null = null;

  const bandName = (edge: Edge) => `pinned-${edge}`;

  // ---------------------------------------------------------------- rendering

  function createRow(entry: Entry): RowRec {
    const el = document.createElement('div');
    el.className = 'band-row';
    el.setAttribute('role', 'row');
    el.setAttribute('part', 'pinned-row');
    const spacer = document.createElement('div');
    spacer.className = 'spacer';
    spacer.setAttribute('role', 'presentation');
    spacer.style.order = String(SPACER_ORDER);
    el.appendChild(spacer);
    return { el, spacer, cells: new Map(), entry, index: -1, layoutVersion: -1, rowIndex: -1 };
  }

  /** The same geometry as a cell of a body row (Renderer.place). */
  function place(h: GridHost, rec: CellRec): void {
    const laid = rec.laid;
    const layout = h.layout;
    const align = `width:${laid.width}px;text-align:${laid.col.align};`;
    let cls = 'band-cell';
    let style: string;
    if (laid.region === REGION_CENTER) {
      style = `inset-inline-start:${layout.leftWidth + laid.x}px;${align}`;
    } else if (laid.region === REGION_LEFT) {
      cls += ' pinned pinned-left';
      if (laid.x + laid.width === layout.leftWidth) cls += ' pinned-edge';
      style = `inset-inline-start:${laid.x}px;order:${laid.index};${align}`;
    } else {
      cls += ' pinned pinned-right';
      if (laid.x === 0) cls += ' pinned-edge';
      style = `inset-inline-end:${layout.rightWidth - laid.x - laid.width}px;order:${SPACER_ORDER + 1 + laid.index};${align}`;
    }
    rec.el.className = cls;
    rec.el.style.cssText = style;
    rec.el.setAttribute('aria-colindex', String(laid.index + 1));
    rec.el.setAttribute('data-column-id', laid.col.id);
  }

  function createCell(h: GridHost, row: RowRec, laid: LaidCol): CellRec {
    const el = document.createElement('div');
    el.setAttribute('role', 'gridcell');
    el.setAttribute('part', 'pinned-cell');
    // Focusable with the arrow keys and the pointer; the grid's tab stop is its active cell.
    el.tabIndex = -1;
    const text = document.createTextNode('');
    el.appendChild(text);
    const rec: CellRec = { el, text, shown: '', laid };
    place(h, rec);
    row.cells.set(laid.col.id, rec);
    row.el.appendChild(el);
    return rec;
  }

  function textOf(h: GridHost, row: RowRec, col: Col): string {
    // The grid's own columns (checkbox, detail toggle) have nothing to show in a pinned row.
    if (col.special) return '';
    // A row of the data shows what its cell among the scrolling rows shows, as text: the label
    // of a renderer cell, a calculated value, a value that is pending (batch editing).
    if (row.entry.row === null) return row.index >= 0 ? h.displayText(row.index, col) : '';
    // A row object is not a row of the data, so nothing is calculated for it: a calculated
    // column, which has no field, shows the value the object carries under the column's id.
    const value =
      col.formula !== undefined
        ? row.entry.row[col.id]
        : col.path
          ? readPath(row.entry.row, col.path)
          : row.entry.row[col.field];
    return value === null || value === undefined ? '' : h.format(value, col);
  }

  /** Make a band row hold the pinned cells, the unpinned cells of the column window, and the focused one. */
  function syncRow(h: GridHost, row: RowRec, c0: number, c1: number): void {
    const layout = h.layout;
    const relayout = row.layoutVersion !== layout.version;
    const leftCount = layout.left.length;
    const keepId = keep && keep.row === row ? keep.colId : null;
    for (const [id, rec] of row.cells) {
      const laid = layout.byId.get(id);
      let wanted = !!laid;
      if (laid && laid.region === REGION_CENTER) {
        const ci = laid.index - leftCount;
        wanted = (ci >= c0 && ci <= c1) || id === keepId;
      }
      if (!laid || !wanted) {
        rec.el.remove();
        row.cells.delete(id);
      } else if (relayout) {
        rec.laid = laid;
        place(h, rec);
      }
    }
    if (relayout) {
      row.el.style.width = `${layout.totalWidth}px`;
      row.spacer.style.width = `${layout.centerWidth}px`;
      row.layoutVersion = layout.version;
    }
    const ensure = (laid: LaidCol | undefined): void => {
      if (laid && !row.cells.has(laid.col.id)) createCell(h, row, laid);
    };
    for (const laid of layout.left) ensure(laid);
    for (const laid of layout.right) ensure(laid);
    for (let ci = c0; ci <= c1; ci++) ensure(layout.center[ci]);
    if (keepId) ensure(layout.byId.get(keepId));
    for (const rec of row.cells.values()) {
      const text = textOf(h, row, rec.laid.col);
      if (text !== rec.shown) {
        rec.text.data = text;
        rec.shown = text;
      }
      markPending(h, row, rec);
    }
  }

  /**
   * Batch editing: a cell of a row of the data that holds a pending value is marked like its
   * cell among the scrolling rows (`cell-pending` beside `pinned-cell`, `data-pending`).
   */
  function markPending(h: GridHost, row: RowRec, rec: CellRec): void {
    const col = rec.laid.col;
    const pending =
      h.staging &&
      row.entry.row === null &&
      row.index >= 0 &&
      !col.special &&
      h.source === h.dataSource &&
      !Object.is(h.value(row.index, col), h.dataSource.value(row.index, col));
    if (pending === rec.el.hasAttribute('data-pending')) return;
    rec.el.toggleAttribute('data-pending', pending);
    rec.el.setAttribute('part', pending ? 'pinned-cell cell-pending' : 'pinned-cell');
  }

  function focusedCell(h: GridHost): HTMLElement | null {
    const el = (h.element.shadowRoot as ShadowRoot | null)?.activeElement ?? null;
    return el instanceof HTMLElement && el.classList.contains('band-cell') ? el : null;
  }

  /** The band row and band of a cell element. */
  function locate(cell: Element): { band: Band; at: number; row: RowRec } | null {
    for (const edge of EDGES) {
      const band = bands[edge];
      const at = band.rows.findIndex((row) => row.el === cell.parentElement);
      if (at >= 0) return { band, at, row: band.rows[at] };
    }
    return null;
  }

  /** Bring the bands in line with the setting, the data, the columns and the column window. */
  function sync(h: GridHost, window: RenderWindow): void {
    const focused = focusedCell(h);
    let lostFocus = false;
    for (const edge of EDGES) {
      const band = bands[edge];
      if (band.entries.length === 0 && band.el === null) continue;
      if (band.el === null) {
        const el = h.band(edge, bandName(edge), BAND_ORDER);
        el.setAttribute('part', bandName(edge));
        el.classList.add('pinned-band', `pinned-band-${edge}`);
        el.addEventListener('keydown', (event) => onBandKeyDown(event as KeyboardEvent));
        // Presses and clicks on a pinned row are not presses on the row under the active cell.
        for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu']) {
          el.addEventListener(type, (event) => event.stopPropagation());
        }
        for (const type of ['copy', 'cut', 'paste']) {
          el.addEventListener(type, (event) => event.stopPropagation());
        }
        // The cell that has focus stays rendered when its column scrolls out of the window.
        el.addEventListener('focusin', (event) => {
          const cell = event.target instanceof HTMLElement ? event.target : null;
          const where = cell ? locate(cell) : null;
          const colId = cell?.getAttribute('data-column-id');
          keep = where && colId ? { row: where.row, colId } : null;
        });
        el.addEventListener('focusout', () => {
          keep = null;
        });
        band.el = el;
      }
      // The rows to show: every row object, and every id that is a loaded row of the data.
      const source = h.source;
      const shown: Array<{ entry: Entry; index: number }> = [];
      // The ids of a band are looked up together (see `indicesOfIds` in row-source.ts).
      const found = indicesOfIds(
        source,
        band.entries.map((entry) => (entry.row !== null ? undefined : entry.id)),
      );
      for (let k = 0; k < band.entries.length; k++) {
        const entry = band.entries[k];
        if (entry.row !== null) {
          shown.push({ entry, index: -1 });
          continue;
        }
        const index = found[k];
        if (index >= 0 && source.isLoaded(index)) shown.push({ entry, index });
      }
      const before = new Map(band.rows.map((row) => [row.entry, row]));
      const rows: RowRec[] = [];
      for (const { entry, index } of shown) {
        const row = before.get(entry) ?? createRow(entry);
        before.delete(entry);
        row.index = index;
        row.el.setAttribute('data-row-id', entry.id === null ? '' : String(entry.id));
        rows.push(row);
      }
      for (const row of before.values()) {
        if (focused && focused.parentElement === row.el) lostFocus = true;
        if (keep && keep.row === row) keep = null;
        row.el.remove();
      }
      // Elements are moved only when the order changed, so a focused cell keeps focus.
      let ordered = rows.length === band.el.children.length;
      for (let i = 0; ordered && i < rows.length; i++) {
        ordered = band.el.children[i] === rows[i].el;
      }
      if (!ordered) {
        for (const row of rows) band.el.appendChild(row.el);
        if (focused && focused.isConnected) focused.focus({ preventScroll: true });
      }
      band.rows = rows;
      const first = h.bandRowIndex(bandName(edge));
      rows.forEach((row, i) => {
        if (row.rowIndex !== first + i) {
          row.rowIndex = first + i;
          row.el.setAttribute('aria-rowindex', String(first + i));
        }
        syncRow(h, row, window.firstCol, window.lastCol);
      });
      h.setBand(bandName(edge), rows.length * h.rowHeight, rows.length);
    }
    if (lostFocus) {
      // The focused pinned row is gone: focus goes back to the active cell.
      const active = h.active;
      if (active) h.setActive(active.row, active.col.col.id, true, false);
    }
  }

  // ---------------------------------------------------------------- keyboard

  function rtl(h: GridHost): boolean {
    return getComputedStyle(h.element).direction === 'rtl';
  }

  /** Focus the cell of a column in a band row, creating it and scrolling it into view if need be. */
  function focusBandCell(h: GridHost, row: RowRec, colId: string): boolean {
    const laid = h.layout.byId.get(colId) ?? h.layout.cols[0];
    if (!laid) return false;
    keep = { row, colId: laid.col.id };
    const rec = row.cells.get(laid.col.id) ?? createCell(h, row, laid);
    const text = textOf(h, row, laid.col);
    if (text !== rec.shown) {
      rec.text.data = text;
      rec.shown = text;
    }
    rec.el.focus({ preventScroll: true });
    if (laid.region === REGION_CENTER) {
      const visible = h.viewportWidth - h.layout.leftWidth - h.layout.rightWidth;
      let dx = 0;
      if (laid.x < h.scrollX || laid.width >= visible) dx = laid.x - h.scrollX;
      else if (laid.x + laid.width > h.scrollX + visible) {
        dx = laid.x + laid.width - visible - h.scrollX;
      }
      if (dx !== 0) h.scrollBy(dx, 0);
    }
    return true;
  }

  /** Move from a place in the row order (header, top band, body, bottom band) one row up or down. */
  function step(
    h: GridHost,
    from: { band: Band; at: number } | 'header' | 'body' | 'tail',
    down: boolean,
    colId: string,
  ): boolean {
    // The order of the rows on screen: header, top band, the scrolling rows, bottom band, and
    // last the view row that is shown in a band of its own (the total), when there is one.
    const tail = h.bandRow;
    const count = h.view.rowCount - (tail >= 0 ? 1 : 0);
    const top = bands.top.rows;
    const bottom = bands.bottom.rows;
    const toBody = (row: number): boolean => {
      h.setActive(row, colId, true);
      return true;
    };
    if (from === 'header') {
      if (!down) return false;
      if (top.length > 0) return focusBandCell(h, top[0], colId);
      if (count === 0 && bottom.length > 0) return focusBandCell(h, bottom[0], colId);
      return false;
    }
    if (from === 'body') {
      if (!down && top.length > 0) return focusBandCell(h, top[top.length - 1], colId);
      if (down && bottom.length > 0) return focusBandCell(h, bottom[0], colId);
      return false;
    }
    if (from === 'tail') {
      if (down || bottom.length === 0) return false;
      return focusBandCell(h, bottom[bottom.length - 1], colId);
    }
    const rows = from.band.rows;
    const next = from.at + (down ? 1 : -1);
    if (next >= 0 && next < rows.length) return focusBandCell(h, rows[next], colId);
    if (from.band.edge === 'top') {
      if (!down) return toBody(-1);
      if (count > 0) return toBody(0);
      if (bottom.length > 0) return focusBandCell(h, bottom[0], colId);
      return tail >= 0 ? toBody(tail) : true;
    }
    if (down) return tail >= 0 ? toBody(tail) : true;
    if (count > 0) return toBody(count - 1);
    return top.length > 0 ? focusBandCell(h, top[top.length - 1], colId) : toBody(-1);
  }

  /** A key on a cell of a pinned row. The grid's own key handling never sees it. */
  function onBandKeyDown(event: KeyboardEvent): void {
    const h = host;
    event.stopPropagation();
    const cell = h ? focusedCell(h) : null;
    const where = cell ? locate(cell) : null;
    if (!h || !cell || !where || event.defaultPrevented) return;
    if (event.key === 'Tab') {
      // Tab leaves the grid: its tab stop is behind us (or ahead), and must not catch the focus.
      const stops = (h.element.shadowRoot as ShadowRoot).querySelectorAll<HTMLElement>(
        '.cell[tabindex="0"]',
      );
      for (const stop of stops) stop.tabIndex = -1;
      setTimeout(() => {
        for (const stop of stops) if (stop.classList.contains('active')) stop.tabIndex = 0;
      }, 0);
      return;
    }
    if (event.altKey || event.shiftKey) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const cols = h.layout.cols;
    const colId = cell.getAttribute('data-column-id') ?? '';
    const index = h.layout.byId.get(colId)?.index ?? 0;
    const forward = rtl(h) ? -1 : 1;
    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        if (ctrl) return;
        step(h, where, event.key === 'ArrowDown', colId);
        break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (ctrl) return;
        const next = index + (event.key === 'ArrowRight' ? forward : -forward);
        if (next >= 0 && next < cols.length) focusBandCell(h, where.row, cols[next].col.id);
        break;
      }
      case 'Home':
      case 'End': {
        const edge = cols[event.key === 'Home' ? 0 : cols.length - 1];
        const count = h.view.rowCount;
        // With Ctrl: the first or last cell of the scrolling rows, as everywhere in the grid.
        if (ctrl && count > 0) h.setActive(event.key === 'Home' ? 0 : count - 1, edge.col.id, true);
        else if (!ctrl) focusBandCell(h, where.row, edge.col.id);
        break;
      }
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  return {
    name: 'pinnedRows',

    connect(h) {
      host = h;
    },

    disconnect() {
      keep = null;
    },

    get config() {
      const out: AeGridPinnedRows = { top: [], bottom: [] };
      for (const edge of EDGES) {
        out[edge] = bands[edge].entries.map((entry) => (entry.row ?? entry.id) as AeGridPinnedRow);
      }
      return out;
    },

    configure(input) {
      const before = JSON.stringify([idsOf(bands.top), idsOf(bands.bottom)]);
      let value: Record<string, unknown> = {};
      if (input !== null && input !== undefined) {
        if (typeof input === 'object' && !Array.isArray(input)) {
          value = input as Record<string, unknown>;
        } else {
          warn('pinnedRows must be an object such as { top: [], bottom: [] } and was ignored');
        }
      }
      for (const edge of EDGES) bands[edge].entries = entriesOf(value[edge], `pinnedRows.${edge}`);
      version++;
      if (host && before !== JSON.stringify([idsOf(bands.top), idsOf(bands.bottom)])) {
        host.viewChanged('pinned-rows', 'api');
      }
    },

    cell(edge, index, columnId) {
      if ((edge !== 'top' && edge !== 'bottom') || typeof columnId !== 'string') return null;
      const row = bands[edge].rows[index as number];
      return row?.cells.get(columnId)?.el ?? null;
    },

    viewState() {
      const top = idsOf(bands.top);
      const bottom = idsOf(bands.bottom);
      if (top.length === 0 && bottom.length === 0) return {};
      return { pinnedRows: { top, bottom } };
    },

    applyView(view) {
      const raw = view.pinnedRows as unknown;
      let value: Record<string, unknown> = {};
      if (raw !== undefined && raw !== null) {
        if (typeof raw === 'object' && !Array.isArray(raw)) value = raw as Record<string, unknown>;
        else
          warn('view.pinnedRows must be an object such as { top: [], bottom: [] } and was ignored');
      }
      for (const edge of EDGES) {
        // A view holds ids. Row objects are data: they stay where they are. The ids of the view
        // take the places of the ids there were, in order, and the rest follow at the end, so
        // assigning the view a grid reports changes nothing.
        const ids = entriesOf(value[edge], `view.pinnedRows.${edge}`).filter((entry) => {
          if (entry.id !== null) return true;
          warn(`view.pinnedRows.${edge}: a view pins rows by id; a row object was ignored`);
          return false;
        });
        const next: typeof ids = [];
        let used = 0;
        for (const entry of bands[edge].entries) {
          if (entry.row !== null) next.push(entry);
          else if (used < ids.length) next.push(ids[used++]);
        }
        while (used < ids.length) next.push(ids[used++]);
        bands[edge].entries = next.slice(0, MAX_PINNED_ROWS);
      }
      version++;
      return false;
    },

    keydown(event, active) {
      const h = host;
      if (!h || !active || focusedCell(h)) return false;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      const down = event.key === 'ArrowDown';
      const colId = active.col.col.id;
      if (active.row < 0) return active.row === -1 ? step(h, 'header', down, colId) : false;
      // The total row sits below the bottom band, so the band is between it and the other rows.
      const tail = h.bandRow;
      if (active.row === tail) return step(h, 'tail', down, colId);
      const last = h.view.rowCount - 1 - (tail >= 0 ? 1 : 0);
      const edge = down ? active.row === last : active.row === 0;
      return edge ? step(h, 'body', down, colId) : false;
    },

    afterPaint(window) {
      const h = host;
      if (!h) return;
      const idle = bands.top.el === null && bands.bottom.el === null;
      if (idle && bands.top.entries.length === 0 && bands.bottom.entries.length === 0) return;
      const key = `${version}|${h.contentVersion}|${h.layout.version}|${window.firstCol}|${window.lastCol}|${h.view.rowCount}|${keep ? keep.colId : ''}|${h.rowHeight}|${h.bandRowIndex(bandName('top'))}|${h.bandRowIndex(bandName('bottom'))}`;
      if (key === builtKey && h.source === builtSource) return;
      builtKey = key;
      builtSource = h.source;
      sync(h, window);
    },
  };
}
