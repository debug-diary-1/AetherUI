import { defaultMsg, type Msg } from './messages.js';
import { centerRange, SELECT_COLUMN_ID } from './columns.js';
import { orderChildren } from './dom-order.js';
import type { ColumnLayout, LaidCol, RenderState, RenderWindow, RowPainter } from './contracts.js';
import { REGION_CENTER, REGION_LEFT, ROW_DATA, SPAN_ROW_REACH } from './contracts.js';

/** Rows rendered above and below the visible range. */
const ROW_OVERSCAN = 4;
/** Columns rendered before and after the visible range. */
const COL_OVERSCAN = 2;
const MAX_FREE_ROWS = 64;
const MAX_FREE_CELLS = 512;
/** `order` of the spacer that reserves the width of the unpinned region; right-pinned cells follow it. */
const SPACER_ORDER = 100000;
const NO_ROWS: readonly number[] = [];

interface CellRec {
  el: HTMLElement;
  /** Text node of a regular cell or header label. */
  text: Text;
  shown: string;
  laid: LaidCol;
  owner: RowRec;
  /** Checkbox element of the selection column. */
  check: HTMLElement | null;
  /** Sort indicator of a header cell. */
  indicator: HTMLElement | null;
  /** Range selection slice: the `aria-selected` value written on the cell, null for none. */
  sel: boolean | null;
  /** Cell editing: whether the element carries `aria-readonly="true"`. */
  readOnly: boolean;
  /** Server-side rows slice: whether the element carries `aria-busy="true"` (its row is not loaded). */
  busy: boolean;
  /** Cell renderers slice: a widget shows the cell's value instead of the text node. */
  widget: boolean;
}

interface RowRec {
  el: HTMLElement;
  spacer: HTMLElement;
  /** View index; -1 for the header row; -2 while pooled. */
  viewIndex: number;
  source: number;
  kind: number;
  y: number;
  layoutVersion: number;
  contentVersion: number;
  c0: number;
  c1: number;
  keepId: string | null;
  /** Cell spanning slice: the column before the window whose cell reaches into it, kept like `keepId`. */
  alsoId: string | null;
  selected: boolean | null;
  cells: Map<string, CellRec>;
  /** The single cell of a non-data row. */
  full: HTMLElement | null;
  /** `aria-rowindex` written on the element. */
  aria: number;
  /** Server-side rows slice: the row is a placeholder for a row that is not loaded. */
  busy: boolean;
  /** Master/detail slice: height written on the element, 0 while it has the height of the style sheet. */
  tall: number;
}

export type HitPart = 'cell' | 'resize' | 'check';

export interface Hit {
  /** View index, or -1 for the header row. */
  row: number;
  col: LaidCol;
  part: HitPart;
  el: HTMLElement;
}

/**
 * Keeps the DOM equal to the visible window: a bounded pool of row elements, each with a bounded
 * set of cell elements, re-bound as the window moves. Elements are positioned with transforms and
 * logical insets, never re-inserted, so the focused cell keeps focus while it stays rendered.
 */
export class Renderer {
  private rows = new Map<number, RowRec>();
  private freeRows: RowRec[] = [];
  private freeCells: CellRec[] = [];
  private header: RowRec;
  private cellOf = new WeakMap<Element, CellRec>();
  private rowOf = new WeakMap<Element, RowRec>();
  private painters = new Map<number, RowPainter>();
  private activeEl: HTMLElement | null = null;
  private headerContent = -1;
  /** Column groups slice: header rows above the column header row (shifts every `aria-rowindex`). */
  /** Called when a header cell is created, so layers can add controls. */
  onHeaderCell: ((cell: HTMLElement, col: LaidCol) => void) | null = null;
  window: RenderWindow = { firstRow: 0, lastRow: -1, firstCol: 0, lastCol: -1 };

  constructor(
    private readonly headerEl: HTMLElement,
    private readonly bodyEl: HTMLElement,
  ) {
    this.header = this.createRow(true);
    this.header.viewIndex = -1;
    this.header.el.setAttribute('aria-rowindex', '1');
    headerEl.appendChild(this.header.el);
  }

  // ---- pivot slice
  /** Number of ARIA header rows. Body rows are numbered from `RenderState.rowIndexBase`. */
  private headerRows = 1;

  /** The row of column headers is the last of `count` header rows. */
  setHeaderRows(count: number): void {
    if (count === this.headerRows) return;
    this.headerRows = count;
    this.header.el.setAttribute('aria-rowindex', String(count));
  }

  /** Register the painter for a non-data row kind (group rows, detail rows, ...). */
  setRowPainter(kind: number, painter: RowPainter): void {
    this.painters.set(kind, painter);
  }

  private createRow(header = false): RowRec {
    const el = document.createElement('div');
    el.className = header ? 'row header-row' : 'row';
    el.setAttribute('role', 'row');
    el.setAttribute('part', header ? 'header-row' : 'row');
    const spacer = document.createElement('div');
    spacer.className = 'spacer';
    spacer.setAttribute('role', 'presentation');
    spacer.style.order = String(SPACER_ORDER);
    el.appendChild(spacer);
    const row: RowRec = {
      el,
      spacer,
      aria: 0,
      viewIndex: -2,
      source: -1,
      kind: ROW_DATA,
      y: NaN,
      layoutVersion: -1,
      contentVersion: -1,
      c0: 0,
      c1: -1,
      keepId: null,
      alsoId: null,
      selected: null,
      cells: new Map(),
      full: null,
      busy: false,
      tall: 0,
    };
    this.rowOf.set(el, row);
    return row;
  }

  /** Localisation slice: the grid's messages (set by the element). */
  msg: Msg = defaultMsg;

  private createCell(owner: RowRec, laid: LaidCol): CellRec {
    const header = owner === this.header;
    const special = laid.col.special;
    let rec = !header && !special ? this.freeCells.pop() : undefined;
    // (Cells of the grid's own columns are never pooled: layers put controls into them.)
    if (rec) {
      rec.owner = owner;
      rec.laid = laid;
    } else {
      const el = document.createElement('div');
      el.setAttribute('role', header ? 'columnheader' : 'gridcell');
      el.setAttribute('part', header ? 'header-cell' : 'cell');
      el.tabIndex = -1;
      const text = document.createTextNode('');
      rec = {
        el,
        text,
        shown: '',
        laid,
        owner,
        check: null,
        indicator: null,
        sel: null,
        readOnly: false,
        busy: false,
        widget: false,
      };
      if (special === 'select') {
        const check = document.createElement('span');
        check.className = 'check';
        check.setAttribute('part', 'checkbox');
        check.setAttribute('role', 'checkbox');
        check.setAttribute('aria-checked', 'false');
        check.setAttribute('aria-label', this.msg(header ? 'selectAllRows' : 'selectRow'));
        el.appendChild(check);
        rec.check = check;
      } else if (special === 'detail') {
        // Master/detail slice: the detail layer fills these cells; the header has only a name,
        // which is not shown.
        if (header) {
          const name = document.createElement('span');
          name.className = 'visually-hidden';
          name.textContent = this.msg('detailLabel');
          el.appendChild(name);
        }
      } else if (header) {
        const label = document.createElement('span');
        label.className = 'header-label';
        label.setAttribute('part', 'header-label');
        label.appendChild(text);
        const indicator = document.createElement('span');
        indicator.className = 'sort-indicator';
        indicator.setAttribute('part', 'sort-indicator');
        indicator.setAttribute('aria-hidden', 'true');
        el.append(label, indicator);
        rec.indicator = indicator;
        if (laid.col.resizable) {
          const handle = document.createElement('span');
          handle.className = 'resize-handle';
          handle.setAttribute('part', 'resize-handle');
          handle.setAttribute('aria-hidden', 'true');
          el.appendChild(handle);
        }
        if (this.onHeaderCell) this.onHeaderCell(el, laid);
      } else {
        el.appendChild(text);
      }
      this.cellOf.set(el, rec);
    }
    this.place(rec);
    owner.el.appendChild(rec.el);
    owner.cells.set(laid.col.id, rec);
    return rec;
  }

  /** Apply geometry and column-dependent attributes. */
  private place(rec: CellRec): void {
    const laid = rec.laid;
    const header = rec.owner === this.header;
    const base = header ? 'cell header-cell' : 'cell';
    const align = `width:${laid.width}px;text-align:${laid.col.align};`;
    let style: string;
    let cls = base;
    if (laid.region === REGION_CENTER) {
      style = `inset-inline-start:${this.leftWidth + laid.x}px;${align}`;
    } else if (laid.region === REGION_LEFT) {
      cls += ' pinned pinned-left';
      if (laid.x + laid.width === this.leftWidth) cls += ' pinned-edge';
      style = `inset-inline-start:${laid.x}px;order:${laid.index};${align}`;
    } else {
      cls += ' pinned pinned-right';
      if (laid.x === 0) cls += ' pinned-edge';
      style = `inset-inline-end:${this.rightWidth - laid.x - laid.width}px;order:${SPACER_ORDER + 1 + laid.index};${align}`;
    }
    const special = laid.col.special;
    if (special === 'select' || special === 'rowdrag') cls += ' check-cell';
    // Row features slice: the row number and drag handle columns.
    if (special && special !== 'select') cls += ` ${special}-cell`;
    if (header && laid.col.sortable) cls += ' sortable';
    if (rec.el === this.activeEl) cls += ' active';
    rec.el.className = cls;
    rec.el.style.cssText = style;
    rec.el.setAttribute('aria-colindex', String(laid.index + 1));
    rec.el.setAttribute('data-column-id', laid.col.id);
  }

  private leftWidth = 0;
  private rightWidth = 0;
  /** Pinned rows slice: `aria-rowindex` of view row 0. */
  private rowBase = 2;

  private releaseCell(row: RowRec, id: string, rec: CellRec): void {
    row.cells.delete(id);
    rec.el.remove();
    if (rec.el === this.activeEl) {
      rec.el.tabIndex = -1;
      this.activeEl = null;
    }
    // Cells of the grid's own columns (checkbox, detail toggle) have their own content: not pooled.
    if (
      row !== this.header &&
      !rec.laid.col.special &&
      !rec.check &&
      this.freeCells.length < MAX_FREE_CELLS
    ) {
      this.freeCells.push(rec);
    }
  }

  /** Localisation slice: drop the header cells, so the next paint builds them with new labels. */
  resetHeader(): void {
    for (const [id, rec] of this.header.cells) this.releaseCell(this.header, id, rec);
    this.header.layoutVersion = -1;
    this.headerContent = -1;
  }

  /** Make a row hold exactly the pinned cells, the center cells in range, and `keepId`. Returns whether cells were added. */
  private syncCells(
    row: RowRec,
    layout: ColumnLayout,
    c0: number,
    c1: number,
    keepId: string | null,
    // Cell spanning slice: a second column that stays, whatever the window.
    alsoId: string | null = null,
  ): boolean {
    const relayout = row.layoutVersion !== layout.version;
    if (
      !relayout &&
      row.c0 === c0 &&
      row.c1 === c1 &&
      row.keepId === keepId &&
      row.alsoId === alsoId
    ) {
      return false;
    }
    const header = row === this.header;
    const leftCount = layout.left.length;
    for (const [id, rec] of row.cells) {
      const laid = relayout ? layout.byId.get(id) : rec.laid;
      let keep = !!laid;
      if (laid && laid.region === REGION_CENTER) {
        const ci = laid.index - leftCount;
        keep = (ci >= c0 && ci <= c1) || id === keepId || id === alsoId;
      }
      // A cell whose inner structure depends on the column (header resize handle) is rebuilt.
      if (keep && relayout && laid && header && laid.col !== rec.laid.col) keep = false;
      if (!keep || !laid) {
        this.releaseCell(row, id, rec);
      } else if (relayout) {
        rec.laid = laid;
        this.place(rec);
      }
    }
    if (relayout) {
      row.el.style.width = `${layout.totalWidth}px`;
      row.spacer.style.width = `${layout.centerWidth}px`;
      row.layoutVersion = layout.version;
    }
    let added = false;
    const ensure = (laid: LaidCol) => {
      if (row.cells.has(laid.col.id)) return;
      this.createCell(row, laid);
      added = true;
    };
    for (const laid of layout.left) ensure(laid);
    for (const laid of layout.right) ensure(laid);
    for (let ci = c0; ci <= c1; ci++) ensure(layout.center[ci]);
    if (keepId) {
      const laid = layout.byId.get(keepId);
      if (laid) ensure(laid);
    }
    if (alsoId) {
      const laid = layout.byId.get(alsoId);
      if (laid) ensure(laid);
    }
    // Header cells stand in the document in the order they are shown in, so a column that was
    // hidden and shown again, scrolled out and back or moved is read where it is seen. (Body
    // cells are recycled between columns while scrolling and say where they are with
    // `aria-colindex` only.)
    if (header && (added || relayout)) {
      const shown = [...row.cells.values()].sort((a, b) => a.laid.index - b.laid.index);
      orderChildren(
        row.el,
        shown.map((rec) => rec.el),
      );
    }
    row.c0 = c0;
    row.c1 = c1;
    row.keepId = keepId;
    row.alsoId = alsoId;
    return added;
  }

  /** Server-side rows slice: mark a row as a placeholder for a row that is not loaded, or not. */
  private setBusy(row: RowRec, busy: boolean): void {
    if (busy === row.busy) return;
    row.busy = busy;
    row.el.classList.toggle('loading-row', busy);
    if (busy) row.el.setAttribute('aria-busy', 'true');
    else row.el.removeAttribute('aria-busy');
  }

  private fillRow(row: RowRec, state: RenderState): void {
    const source = row.source;
    // Server-side rows slice: a row that is not here yet keeps its cells (no layout shift); they
    // are empty, say so with `aria-busy`, and show a skeleton.
    const busy = source >= 0 && !state.source.isLoaded(source);
    this.setBusy(row, busy);
    for (const rec of row.cells.values()) {
      if (busy !== rec.busy) {
        rec.busy = busy;
        if (busy) rec.el.setAttribute('aria-busy', 'true');
        else rec.el.removeAttribute('aria-busy');
      }
      if (rec.check) {
        rec.check.setAttribute('aria-checked', row.selected ? 'true' : 'false');
        // Localisation slice: the name follows the messages (cells are reused).
        const label = this.msg('selectRow');
        if (rec.shown !== label) {
          rec.check.setAttribute('aria-label', label);
          rec.shown = label;
        }
        continue;
      }
      const col = rec.laid.col;
      const text =
        source < 0
          ? ''
          : col.special
            ? state.specialText(row.viewIndex, col)
            : state.text(source, col);
      // Cell renderers slice: while a widget shows the value, the cell's own text node is empty.
      // The renderer writes that itself so the `shown` cache stays true for recycled cells.
      const own =
        state.cellWidget !== null &&
        (col.cell || rec.widget) &&
        (rec.widget = state.cellWidget(rec.el, row.viewIndex, source, col, text))
          ? ''
          : text;
      if (own !== rec.shown) {
        rec.text.data = own;
        rec.shown = own;
      }
      // Row features slice: tone, tooltip target and drag handle of the cell.
      if (state.cellDecor) state.cellDecor(rec.el, row.viewIndex, source, col, text);
      // Cell editing: non-editable cells of an editable grid say so.
      const readOnly =
        state.cellReadOnly !== null && source >= 0 && state.cellReadOnly(source, rec.laid.col);
      if (readOnly !== rec.readOnly) {
        rec.readOnly = readOnly;
        if (readOnly) rec.el.setAttribute('aria-readonly', 'true');
        else rec.el.removeAttribute('aria-readonly');
      }
    }
  }

  private bindRow(
    viewIndex: number,
    state: RenderState,
    c0: number,
    c1: number,
    // Cell spanning slice: the row is rendered for a cell of it that reaches into the window.
    reaching = false,
  ): void {
    let row = this.rows.get(viewIndex);
    if (!row) {
      row = this.freeRows.pop() ?? this.createRow();
      this.rows.set(viewIndex, row);
    }
    // The one view row that is shown in a band (the total) lives there; every other row in the body.
    const hosted = viewIndex === state.bandRow && !!state.bandRowHost;
    const parent = hosted ? (state.bandRowHost as HTMLElement) : this.bodyEl;
    if (row.el.parentNode !== parent) {
      parent.appendChild(row.el);
      row.el.classList.toggle('band-hosted', hosted);
    }
    if (hosted) {
      // In the flow of its band: no offset of its own.
      if (row.y === row.y) {
        row.el.style.transform = '';
        row.y = NaN;
      }
    } else {
      let y = state.metrics.top(viewIndex) - state.scrollOffset;
      // A row before the page (the first row of a merged cell that reaches into the page) lies
      // above it, out of sight.
      if (state.metrics.above) y -= state.metrics.above(viewIndex);
      // Cell spanning slice: such a row stays near the viewport (see `SPAN_ROW_REACH`).
      if (reaching) y = Math.max(y, state.virtualTop - state.scrollOffset - SPAN_ROW_REACH);
      if (row.y !== y) {
        row.el.style.transform = `translateY(${y}px)`;
        row.y = y;
      }
    }
    // Master/detail slice: with rows of different heights each row gets its own.
    const tall = state.metrics.variable ? state.metrics.height(viewIndex) : 0;
    if (row.tall !== tall) {
      row.el.style.height = tall ? `${tall}px` : '';
      row.tall = tall;
    }
    const kind = state.view.kindAt(viewIndex);
    const moved = row.viewIndex !== viewIndex;
    const aria = hosted && state.bandRowIndex ? state.bandRowIndex : viewIndex + this.rowBase;
    if (row.aria !== aria) {
      row.el.setAttribute('aria-rowindex', String(aria));
      row.aria = aria;
    }
    if (moved) row.el.classList.toggle('alt', (viewIndex & 1) === 1);
    if (kind !== ROW_DATA) {
      // Rows of other kinds are owned by their painter.
      const painter = this.painters.get(kind);
      if (row.kind === ROW_DATA) {
        for (const [id, rec] of row.cells) this.releaseCell(row, id, rec);
        row.layoutVersion = -1;
      }
      if (!row.full) {
        // One cell spanning the row: it is what the active cell and focus land on.
        const full = document.createElement('div');
        full.className = 'cell full-row';
        full.setAttribute('role', 'gridcell');
        full.setAttribute('part', 'cell');
        full.setAttribute('aria-colindex', '1');
        full.tabIndex = -1;
        row.el.appendChild(full);
        row.full = full;
      }
      row.full.setAttribute('aria-colspan', String(Math.max(1, state.layout.cols.length)));
      row.el.style.width = `${state.layout.totalWidth}px`;
      // The spacer still has the width it had when this element last showed a row of cells,
      // under another layout perhaps: a wider one would make the row, and the grid, scroll.
      row.spacer.style.width = `${state.layout.centerWidth}px`;
      row.el.removeAttribute('aria-selected');
      row.el.classList.remove('selected');
      row.selected = null;
      // The id of the data row this element showed before is not this row's.
      row.el.removeAttribute('data-row-id');
      this.setBusy(row, false);
      row.kind = kind;
      row.viewIndex = viewIndex;
      row.source = -1;
      row.contentVersion = state.contentVersion;
      if (painter) painter.paint(row.full, viewIndex, state);
      return;
    }
    if (row.kind !== ROW_DATA) {
      if (row.full === this.activeEl) this.activeEl = null;
      row.el.replaceChildren(row.spacer);
      row.full = null;
      row.kind = ROW_DATA;
      row.layoutVersion = -1;
    }
    const dirty = moved || row.contentVersion !== state.contentVersion;
    const source = dirty ? state.view.sourceAt(viewIndex) : row.source;
    const keepId = viewIndex === state.activeRow ? state.activeColId : null;
    // Cell spanning slice: the first column of a wide cell that starts before the window.
    const alsoId = state.spanKeep ? state.spanKeep.column(viewIndex, c0) : null;
    const added = this.syncCells(row, state.layout, c0, c1, keepId, alsoId);
    if (dirty) {
      row.viewIndex = viewIndex;
      row.source = source;
      row.contentVersion = state.contentVersion;
      row.el.setAttribute('data-row-id', source < 0 ? '' : String(state.source.rowId(source)));
      const selected = state.selectable ? source >= 0 && state.isSelected(source) : null;
      if (selected !== row.selected) {
        row.selected = selected;
        if (selected === null) row.el.removeAttribute('aria-selected');
        else row.el.setAttribute('aria-selected', selected ? 'true' : 'false');
        row.el.classList.toggle('selected', selected === true);
      }
      this.fillRow(row, state);
    } else if (added) {
      this.fillRow(row, state);
    }
  }

  private paintHeader(state: RenderState, c0: number, c1: number): void {
    const row = this.header;
    const layout = state.layout;
    const relayout = row.layoutVersion !== layout.version;
    const keepId = state.activeRow === -1 ? state.activeColId : null;
    const added = this.syncCells(row, layout, c0, c1, keepId);
    if (!added && !relayout && this.headerContent === state.contentVersion) return;
    this.headerContent = state.contentVersion;
    for (const rec of row.cells.values()) {
      const col = rec.laid.col;
      if (rec.check) {
        rec.check.setAttribute('aria-checked', state.headerCheck ?? 'false');
        rec.check.hidden = state.headerCheck === null;
        rec.el.setAttribute('aria-label', this.msg('rowSelection'));
        rec.check.setAttribute('aria-label', this.msg('selectAllRows'));
        continue;
      }
      // Pivot slice: the leaf of a multi-row header shows a shorter text than the column's name.
      const label = col.headerLabel ?? col.header;
      if (rec.shown !== label) {
        rec.text.data = label;
        rec.shown = label;
      }
      const sort = state.sortStateOf(col.id);
      if (col.sortable) {
        rec.el.setAttribute(
          'aria-sort',
          sort && sort.order === 1
            ? sort.direction === 'asc'
              ? 'ascending'
              : 'descending'
            : 'none',
        );
      } else {
        rec.el.removeAttribute('aria-sort');
      }
      if (rec.indicator) {
        const mark = sort
          ? (sort.direction === 'asc' ? '▲' : '▼') + (sort.count > 1 ? String(sort.order) : '')
          : '';
        if (rec.indicator.textContent !== mark) rec.indicator.textContent = mark;
        rec.el.classList.toggle('sorted', !!sort);
      }
    }
  }

  /** Bring the DOM in line with `state`. Synchronous: when it returns, the active cell exists. */
  paint(state: RenderState): RenderWindow {
    const layout = state.layout;
    this.leftWidth = layout.leftWidth;
    this.rightWidth = layout.rightWidth;
    // Pinned rows slice: rows pinned above the body come first in the row numbering.
    const rowBase = state.rowIndexBase ?? 2;
    // Rows are numbered when they are bound (`bindRow`), which every rendered row is below.
    this.rowBase = rowBase;
    const [c0, c1] = centerRange(
      layout,
      state.scrollX,
      state.viewportWidth - layout.leftWidth - layout.rightWidth,
      COL_OVERSCAN,
    );
    this.paintHeader(state, c0, c1);

    const count = state.view.rowCount;
    let first = 0;
    let last = -1;
    if (count > 0 && state.bodyHeight > 0) {
      first = Math.max(0, state.metrics.indexAt(state.virtualTop) - ROW_OVERSCAN);
      last = Math.min(
        count - 1,
        state.metrics.indexAt(state.virtualTop + state.bodyHeight) + ROW_OVERSCAN,
      );
      // Quick slice: with pagination no row outside the page is rendered.
      const page = state.metrics.page;
      if (page) {
        first = Math.max(first, page.first);
        last = Math.min(last, page.last);
      }
    }
    const active = state.activeRow;
    // A row shown in a band (the total) is rendered wherever the window is.
    const pinned = state.bandRow ?? -1;
    // Cell spanning slice: rows above the window whose merged cells reach into it.
    const reaching =
      state.spanKeep && last >= first ? state.spanKeep.rows(first, last, c0, c1) : NO_ROWS;
    for (const [viewIndex, row] of this.rows) {
      const inWindow = viewIndex >= first && viewIndex <= last;
      if (
        viewIndex >= count ||
        (!inWindow && viewIndex !== active && viewIndex !== pinned && !reaching.includes(viewIndex))
      ) {
        this.rows.delete(viewIndex);
        row.viewIndex = -2;
        this.freeRows.push(row);
      }
    }
    for (let viewIndex = first; viewIndex <= last; viewIndex++) {
      this.bindRow(viewIndex, state, c0, c1);
    }
    // The active row stays rendered outside the window so DOM focus survives scrolling.
    if (active >= 0 && active < count && (active < first || active > last)) {
      this.bindRow(active, state, c0, c1, reaching.includes(active));
    }
    for (const viewIndex of reaching) {
      if (viewIndex >= 0 && viewIndex < first && viewIndex !== active && viewIndex !== pinned) {
        this.bindRow(viewIndex, state, c0, c1, true);
      }
    }
    if (pinned >= 0 && pinned < count && pinned !== active && (pinned < first || pinned > last)) {
      this.bindRow(pinned, state, c0, c1);
    }
    for (const row of this.freeRows) {
      if (row.el.parentNode) row.el.remove();
    }
    if (this.freeRows.length > MAX_FREE_ROWS) this.freeRows.length = MAX_FREE_ROWS;

    this.syncActive(state);
    this.syncCellSelected(state);
    this.window = {
      firstRow: last < first ? -1 : first,
      lastRow: last < first ? -1 : last,
      firstCol: c0,
      lastCol: c1,
    };
    return this.window;
  }

  /** Exactly one cell is in the tab order: the active one. */
  syncActive(state: RenderState): void {
    const next =
      state.activeColId === null ? null : this.cellElement(state.activeRow, state.activeColId);
    if (next === this.activeEl) return;
    if (this.activeEl) {
      this.activeEl.tabIndex = -1;
      this.activeEl.classList.remove('active');
    }
    if (next) {
      next.tabIndex = 0;
      next.classList.add('active');
    }
    this.activeEl = next;
  }

  get activeElement(): HTMLElement | null {
    return this.activeEl;
  }

  // ---- range selection slice
  private cellSelectedOn = false;

  /**
   * Mirror `state.cellSelected` on the rendered data cells as `aria-selected`. Runs after every
   * paint, so recycled cells never keep a stale value; it writes only what changed, and does
   * nothing at all while no test is registered.
   */
  private syncCellSelected(state: RenderState): void {
    const test = state.cellSelected;
    if (!test && !this.cellSelectedOn) return;
    this.cellSelectedOn = !!test;
    const apply = (rec: CellRec, next: boolean | null) => {
      if (next === rec.sel) return;
      rec.sel = next;
      if (next === null) rec.el.removeAttribute('aria-selected');
      else rec.el.setAttribute('aria-selected', next ? 'true' : 'false');
    };
    for (const row of this.rows.values()) {
      const data = row.kind === ROW_DATA;
      for (const rec of row.cells.values()) {
        apply(rec, test && data && !rec.check ? test(row.viewIndex, rec.laid.index) : null);
      }
    }
    if (test) return;
    // The test is gone: pooled elements must not bring an old value back when they are reused.
    for (const row of this.freeRows) for (const rec of row.cells.values()) apply(rec, null);
    for (const rec of this.freeCells) apply(rec, null);
  }

  /** Element of a rendered cell; `row` is a view index or -1 for the header. */
  /** The view index of a rendered body row element, or -1. */
  viewIndexOf(el: Element): number {
    const row = this.rowOf.get(el);
    return row && row.viewIndex >= 0 && this.rows.get(row.viewIndex) === row ? row.viewIndex : -1;
  }

  cellElement(row: number, colId: string): HTMLElement | null {
    const rec = row === -1 ? this.header : this.rows.get(row);
    if (!rec) return null;
    // A non-data row has one cell, whatever the column.
    if (rec.kind !== ROW_DATA) return rec.full;
    return rec.cells.get(colId)?.el ?? null;
  }

  /** Update selection state of rendered rows without touching cell text. */
  refreshSelection(state: RenderState): void {
    for (const row of this.rows.values()) {
      if (row.kind !== ROW_DATA) continue;
      const selected = state.selectable ? row.source >= 0 && state.isSelected(row.source) : null;
      if (selected === row.selected) continue;
      row.selected = selected;
      if (selected === null) row.el.removeAttribute('aria-selected');
      else row.el.setAttribute('aria-selected', selected ? 'true' : 'false');
      row.el.classList.toggle('selected', selected === true);
      row.cells.get(SELECT_COLUMN_ID)?.check?.setAttribute('aria-checked', String(!!selected));
    }
    const all = this.header.cells.get(SELECT_COLUMN_ID)?.check;
    if (all) {
      all.setAttribute('aria-checked', state.headerCheck ?? 'false');
      all.hidden = state.headerCheck === null;
    }
  }

  /** Resolve an event target inside the grid to a cell. */
  hit(path: EventTarget[]): Hit | null {
    let part: HitPart = 'cell';
    for (const target of path) {
      if (!(target instanceof HTMLElement)) continue;
      if (target === this.bodyEl || target === this.headerEl) return null;
      if (target.classList.contains('resize-handle')) part = 'resize';
      else if (target.classList.contains('check')) part = 'check';
      const rec = this.cellOf.get(target);
      if (rec && rec.owner.viewIndex >= -1) {
        return { row: rec.owner.viewIndex, col: rec.laid, part, el: rec.el };
      }
    }
    return null;
  }

  /** Number of rendered body rows (for diagnostics). */
  get renderedRowCount(): number {
    return this.rows.size;
  }
}
