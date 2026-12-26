/**
 * Cell spanning slice: the layer. `span-model.ts` answers which cell covers a position; this
 * module makes the grid show it. A spanning cell is the renderer's own cell of its first row and
 * first column, made taller or wider; the cells it covers stay in the DOM, hidden. So focus, the
 * editor, notes, tones and every other thing that works on a cell element works on a spanning
 * cell without knowing about it. See INTERNALS.md, "Cell spanning".
 */
import { setCellPart } from './cell-attrs.js';
import type {
  CellDecor,
  GridHost,
  GridLayer,
  RenderWindow,
  RowSource,
  RowView,
  SpanApi,
  SpanLookup,
} from './contracts.js';
import { REGION_CENTER, SPAN_ROW_REACH } from './contracts.js';
import { SpanResolver } from './span-model.js';
import type { SpanInput, SpanRect } from './span-model.js';

/** How far outside the viewport (CSS pixels) a merged cell is drawn, so its cut edges stay out of sight. */
const MARGIN = 256;
/** Keys after which a request for another active cell is a step, not a jump to a position. */
const STEP_KEYS = /^(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown|Enter|Tab)$/;

/** What the layer wrote on a cell element. */
interface Mark {
  /** `c` covered, `r` merged over rows, `w` wide. */
  kind: 'c' | 'r' | 'w';
  colId: string;
  /** Everything that was written, to skip a paint that changes nothing. */
  sig: string;
}

/**
 * What a resolver reads. Without `view`: the rows on display, where a merged cell ends with the
 * page. With `view`: those rows as a whole (an export, a copy), without pages; `whole` says that
 * they are the rows on display, so their geometry holds (a row with an open detail).
 */
function inputOf(h: GridHost, view?: RowView, source?: RowSource, whole = false): SpanInput {
  return {
    get view() {
      return view ?? h.view;
    },
    get source() {
      return source ?? h.source;
    },
    get layout() {
      return h.layout;
    },
    get metrics() {
      // The rows of another view (an export of every filtered row) have no geometry.
      if (whole) return h.metrics.whole ?? h.metrics;
      return view ? null : h.metrics;
    },
    get page() {
      const page = view ? undefined : h.metrics.page;
      return page && page.last >= page.first ? page : null;
    },
    get rowHeight() {
      return h.rowHeight;
    },
    get contentVersion() {
      return h.contentVersion;
    },
    value: source ? (index, col) => source.value(index, col) : (index, col) => h.value(index, col),
    column: (id) => h.column(id),
  };
}

export function spansLayer(): GridLayer {
  let host: GridHost | null = null;
  let resolver: SpanResolver | null = null;
  /** Elements that carry something of this layer, and what. */
  const marks = new Map<HTMLElement, Mark>();
  /**
   * Row elements that hold a merged cell or a position one covers, with the paint that last
   * confirmed them. They are stacked by view index, upper rows above lower ones, so that a merged
   * cell always paints over the rows it reaches across (rows are stacking contexts).
   */
  const raised = new Map<HTMLElement, number>();
  let paintCount = 0;
  /** The rows last given to the renderer as reaching into the window. */
  const reaching: number[] = [];
  const rect: SpanRect = { top: 0, bottom: 0, left: 0, right: 0 };
  const from: SpanRect = { top: 0, bottom: 0, left: 0, right: 0 };
  let sweptLayout = -1;
  /** A navigation key is being handled: the next request for an active cell is a step. */
  let stepping = false;
  let steppingTimer = 0;
  /**
   * Where a walk by keys really is while a spanning cell holds the active cell: the row a walk
   * along a row entered a merged cell on, the column a walk along a column entered a wide cell on.
   */
  let walk: { row: number; col: number; cellRow: number; cellCol: number } | null = null;

  function lookup(h: GridHost, r: SpanResolver, main: boolean): SpanLookup {
    return {
      get active() {
        return r.active;
      },
      get stamp() {
        // Reading `active` brings the stamp up to date.
        return r.active ? r.stamp : 0;
      },
      get rowSpanColumns() {
        return r.rowSpanColumns;
      },
      get hasColumnSpans() {
        return r.hasColumnSpans;
      },
      cellAt: (row, col, out) => r.cellAt(row, col, out),
      expand: (bounds) => r.expand(bounds),
      cutAbove: (row, left, right) => r.cutAbove(row, left, right),
      cutBelow: (row, left, right) => r.cutBelow(row, left, right),
      over(view, source) {
        if (view !== h.view) return lookup(h, new SpanResolver(inputOf(h, view, source)), false);
        // The rows on display. With pages, what is written (an export, a copy) holds the merged
        // cells of all rows: the page a cell is cut at is a matter of the display.
        if (main && !h.metrics.page) return this;
        return lookup(h, new SpanResolver(inputOf(h, view, source, true)), false);
      },
    };
  }

  // ---------------------------------------------------------------- what the renderer asks

  function keepRows(first: number, last: number, c0: number, c1: number): readonly number[] {
    reaching.length = 0;
    const h = host;
    const r = resolver;
    if (!h || !r || last < first) return reaching;
    const layout = h.layout;
    const leftCount = layout.left.length;
    const centerEnd = leftCount + layout.center.length - 1;
    for (const c of r.rowSpanColumns) {
      // Only columns on display: the pinned ones and the unpinned ones in the window.
      if (c >= leftCount && c <= centerEnd && (c - leftCount < c0 || c - leftCount > c1)) continue;
      const top = r.cellAt(first, c, rect).top;
      if (top < first && !reaching.includes(top)) reaching.push(top);
    }
    return reaching;
  }

  function keepColumn(viewIndex: number, c0: number): string | null {
    const h = host;
    const r = resolver;
    if (!h || !r || !r.hasColumnSpans) return null;
    const layout = h.layout;
    const c = layout.left.length + c0;
    if (c0 < 0 || c0 >= layout.center.length) return null;
    const left = r.cellAt(viewIndex, c, rect).left;
    return left < c ? layout.cols[left].col.id : null;
  }

  // ---------------------------------------------------------------- the active cell

  function target(
    row: number,
    columnId: string,
    fromRow: number,
    fromColumnId: string | null,
  ): { row: number; columnId: string } {
    const h = host;
    const r = resolver;
    const step = stepping;
    stepping = false;
    if (!h || !r) return { row, columnId };
    const layout = h.layout;
    const laid = layout.byId.get(columnId);
    const rows = h.view.rowCount;
    if (!laid || row < 0 || row >= rows) {
      walk = null;
      return { row, columnId };
    }
    let wantRow = row;
    let wantCol = laid.index;
    const start = fromColumnId === null ? undefined : layout.byId.get(fromColumnId);
    if (step && start && fromRow >= 0 && fromRow < rows) {
      const dr = row - fromRow;
      const dc = laid.index - start.index;
      // The walk goes on from where it entered the spanning cell, not from the cell's corner.
      if (walk && walk.cellRow === fromRow && walk.cellCol === start.index) {
        if (dr === 0 && dc !== 0 && walk.row < rows) wantRow = walk.row;
        else if (dc === 0 && dr !== 0 && walk.col < layout.cols.length) wantCol = walk.col;
      }
      const here = r.cellAt(fromRow, start.index, from);
      if (
        wantRow >= here.top &&
        wantRow <= here.bottom &&
        wantCol >= here.left &&
        wantCol <= here.right
      ) {
        // A step that would stay inside the cell goes past it instead.
        if (dr > 0) wantRow = Math.min(rows - 1, here.bottom + 1);
        else if (dr < 0) wantRow = Math.max(0, here.top - 1);
        else if (dc > 0) wantCol = Math.min(layout.cols.length - 1, here.right + 1);
        else if (dc < 0) wantCol = Math.max(0, here.left - 1);
      }
    }
    const cell = r.cellAt(wantRow, wantCol, rect);
    walk =
      step && (cell.top !== wantRow || cell.left !== wantCol)
        ? { row: wantRow, col: wantCol, cellRow: cell.top, cellCol: cell.left }
        : null;
    return { row: cell.top, columnId: layout.cols[cell.left].col.id };
  }

  const onKeyCapture = (event: KeyboardEvent): void => {
    if (!resolver || !STEP_KEYS.test(event.key)) return;
    stepping = true;
    // Normally the listener below ends the step; a listener that stops the event leaves this.
    clearTimeout(steppingTimer);
    steppingTimer = window.setTimeout(() => (stepping = false), 0);
  };

  const onKeyDone = (): void => {
    stepping = false;
  };

  // ---------------------------------------------------------------- cells

  function reset(el: HTMLElement, mark: Mark): void {
    marks.delete(el);
    el.removeAttribute('data-span');
    if (mark.kind === 'c') return;
    el.removeAttribute('aria-rowspan');
    el.removeAttribute('aria-colspan');
    setCellPart(el, 'span', null);
    const style = el.style;
    if (mark.kind === 'r') {
      style.removeProperty('height');
      style.removeProperty('top');
      style.removeProperty('margin-top');
      style.removeProperty('padding-top');
      style.removeProperty('--_span-cs');
      style.removeProperty('--_span-ce');
      el.removeAttribute('data-span-clip');
      style.removeProperty('--_span-pad');
    } else {
      // The width of the column the element shows now (it may have been given to another one).
      const laid = host?.layout.byId.get(el.getAttribute('data-column-id') ?? '');
      if (laid) style.width = `${laid.width}px`;
    }
  }

  function clearAll(): void {
    for (const [el, mark] of marks) reset(el, mark);
    for (const row of raised.keys()) unstack(row);
    raised.clear();
  }

  function unstack(row: HTMLElement): void {
    row.removeAttribute('data-span-row');
    row.style.removeProperty('z-index');
  }

  /**
   * The rendered rows of the paint under way, for the stacking order: the window, and the rows
   * above it that are rendered for another reason (a merged cell that reaches in, the active row).
   */
  let stackFirst = 0;
  let stackLast = -1;
  let stackSlots = 1;
  const stackAbove: number[] = [];

  /**
   * How deep a rendered row lies in the stack: upper rows above lower ones. It is the row's
   * place among the rendered rows, not its view index: an inline `z-index` that no row had
   * before is a style the browser has to work out afresh (measured in Chromium: every value it
   * has not seen makes the next unseen one slower), and a view index is a new value for every
   * row that scrolls in. A place in the window is one of a few dozen values.
   */
  function depth(viewIndex: number): number {
    if (viewIndex >= stackFirst) {
      return stackSlots + Math.min(viewIndex - stackFirst, stackLast - stackFirst + 1);
    }
    const at = stackAbove.indexOf(viewIndex);
    return at < 0 ? stackSlots - 1 : Math.min(at, stackSlots - 1);
  }

  /** Put a row into the stack of rows that merged cells cross. */
  function stack(row: HTMLElement | null, viewIndex: number, paint: number): void {
    if (!row) return;
    if (raised.get(row) === paint) return;
    raised.set(row, paint);
    const z = String(-1 - depth(viewIndex));
    if (row.style.zIndex !== z) row.style.zIndex = z;
    if (!row.hasAttribute('data-span-row')) row.setAttribute('data-span-row', '');
  }

  /**
   * A cell element was bound to a row: what was written on it for another column does not
   * belong there, and an element that was hidden as covered is shown again when it is a cell of
   * its own now. This runs inside the renderer's paint, before the grid gives the focus back to
   * the active cell: a hidden element could not take it. The sweep after the paint does the rest.
   */
  const decor: CellDecor = (cell, viewIndex, _sourceIndex, col) => {
    const mark = marks.get(cell);
    if (!mark) return;
    if (mark.colId !== col.id) {
      reset(cell, mark);
      return;
    }
    if (mark.kind !== 'c') return;
    const laid = host ? host.layout.byId.get(col.id) : undefined;
    const r = resolver;
    if (!laid || !r || !r.active) {
      reset(cell, mark);
      return;
    }
    const at = r.cellAt(viewIndex, laid.index, rect);
    if (at.top === viewIndex && at.left === laid.index) reset(cell, mark);
  };

  function sweep(h: GridHost, r: SpanResolver, win: RenderWindow): void {
    const layout = h.layout;
    if (layout.version !== sweptLayout) {
      // Other columns may span now: start from clean elements.
      clearAll();
      sweptLayout = layout.version;
    }
    const cols = layout.cols;
    const leftCount = layout.left.length;
    const centerEnd = leftCount + layout.center.length - 1;
    const wide = r.hasColumnSpans;
    const planned = r.rowSpanColumns;
    const first = win.firstRow;
    const last = win.lastRow;
    // The rows of this paint, for the stacking order (see `depth`).
    stackFirst = Math.max(0, first);
    stackLast = Math.max(stackFirst - 1, last);
    stackSlots = cols.length + 1;
    stackAbove.length = 0;
    for (const v of reaching) if (v < stackFirst) stackAbove.push(v);
    stackAbove.sort((a, b) => a - b);
    // The columns to look at: with wide cells any shown column can be covered; without, only the
    // merging columns matter.
    const shown: number[] = [];
    const add = (c: number): void => {
      if (c >= 0 && c < cols.length && (wide || planned.includes(c))) shown.push(c);
    };
    for (let c = 0; c < leftCount; c++) add(c);
    if (win.lastCol >= win.firstCol) {
      for (let ci = win.firstCol; ci <= win.lastCol; ci++) add(leftCount + ci);
    }
    for (let c = centerEnd + 1; c < cols.length; c++) add(c);
    const active = h.active;
    const activeCol = active ? active.col.index : -1;
    if (activeCol >= 0 && !shown.includes(activeCol)) add(activeCol);

    const metrics = h.metrics;
    const rowHeight = h.rowHeight;
    const viewTop = h.virtualTop;
    const viewBottom = viewTop + h.bodyHeight;
    const scrollX = h.scrollX;
    const bandStart = scrollX + layout.leftWidth;
    const bandEnd = scrollX + h.viewportWidth - layout.rightWidth;
    const clips = layout.leftWidth > 0 || layout.rightWidth > 0;
    const paint = ++paintCount;

    const visit = (v: number, c: number): void => {
      const laid = cols[c];
      const el = h.renderedCell(v, laid.col.id);
      if (!el) return;
      const mark = marks.get(el);
      const cell = r.cellAt(v, c, rect);
      if (cell.top === cell.bottom && cell.left === cell.right) {
        if (mark) reset(el, mark);
        return;
      }
      if (cell.top !== v || cell.left !== c) {
        if (cell.bottom > cell.top) stack(el.parentElement, v, paint);
        if (mark && mark.kind === 'c') return;
        if (mark) reset(el, mark);
        el.setAttribute('data-span', 'covered');
        marks.set(el, { kind: 'c', colId: laid.col.id, sig: '' });
        return;
      }
      if (cell.right > c) {
        const end = cols[cell.right];
        const width = end.x + end.width - laid.x;
        const count = cell.right - c + 1;
        const sig = `${width}|${count}`;
        if (mark && mark.kind === 'w' && mark.sig === sig && el.style.width === `${width}px`) {
          return;
        }
        if (mark && mark.kind !== 'w') reset(el, mark);
        el.style.width = `${width}px`;
        el.setAttribute('data-span', 'columns');
        el.setAttribute('aria-colspan', String(count));
        setCellPart(el, 'span', 'merged-cell');
        marks.set(el, { kind: 'w', colId: laid.col.id, sig });
        return;
      }
      // Merged over rows: only the part near the viewport is drawn (a cell of thousands of rows
      // is taller than an element can be), with the text held at the top of what is in view.
      const spanTop = metrics.top(cell.top);
      const spanBottom = metrics.top(cell.bottom) + rowHeight;
      let drawTop = Math.max(spanTop, viewTop - MARGIN);
      let drawBottom = Math.min(spanBottom, viewBottom + MARGIN);
      if (drawBottom < drawTop + rowHeight) {
        // Out of sight (its row is rendered for another reason): the piece in its own row.
        drawTop = spanTop;
        drawBottom = spanTop + rowHeight;
      }
      // Where the renderer put the row: its own place, or near the viewport when it reaches in.
      const rowTop =
        v < first && reaching.includes(v) ? Math.max(spanTop, viewTop - SPAN_ROW_REACH) : spanTop;
      const dy = drawTop - rowTop;
      const height = drawBottom - drawTop - 1;
      const pad = Math.max(0, Math.min(viewTop - drawTop, height - rowHeight + 1));
      let clipStart = 0;
      let clipEnd = 0;
      if (clips && laid.region === REGION_CENTER) {
        // Rows are stacking contexts, so this cell would paint over the pinned cells of the rows
        // it reaches over: it is cut where the pinned regions are, like a range rectangle. The
        // style sheet turns the two lengths into a clip path for the direction of the text.
        const start = layout.leftWidth + laid.x;
        clipStart = Math.max(0, Math.ceil(bandStart - start));
        clipEnd = Math.max(0, Math.ceil(start + laid.width - bandEnd));
      }
      const clip = clipStart > 0 || clipEnd > 0 ? `${clipStart}|${clipEnd}` : '';
      const count = cell.bottom - cell.top + 1;
      stack(el.parentElement, v, paint);
      const sig = `${dy}|${height}|${pad}|${clip}|${count}`;
      if (mark && mark.kind === 'r' && mark.sig === sig && el.style.height !== '') return;
      if (mark && mark.kind !== 'r') reset(el, mark);
      const style = el.style;
      style.height = `${height}px`;
      if (laid.region === REGION_CENTER) {
        style.top = `${dy}px`;
      } else {
        // A pinned cell is a sticky flex item: `top` would be a sticky offset there.
        style.top = 'auto';
        style.marginTop = `${dy}px`;
      }
      style.paddingTop = pad > 0 ? `${pad}px` : '';
      style.setProperty('--_span-pad', `${pad}px`);
      if (clip) {
        style.setProperty('--_span-cs', `${clipStart}px`);
        style.setProperty('--_span-ce', `${clipEnd}px`);
        el.setAttribute('data-span-clip', '');
      } else if (el.hasAttribute('data-span-clip')) {
        el.removeAttribute('data-span-clip');
      }
      el.setAttribute('data-span', 'rows');
      el.setAttribute('aria-rowspan', String(count));
      setCellPart(el, 'span', 'merged-cell');
      marks.set(el, { kind: 'r', colId: laid.col.id, sig });
    };

    const visitRow = (v: number): void => {
      for (const c of shown) visit(v, c);
      if (wide && win.lastCol >= win.firstCol) {
        // The first column of a wide cell that starts before the window is rendered too.
        const c = leftCount + win.firstCol;
        const left = r.cellAt(v, c, rect).left;
        if (left < c) visit(v, left);
      }
    };
    if (shown.length > 0 || wide) {
      if (last >= first && first >= 0) for (let v = first; v <= last; v++) visitRow(v);
      for (const v of reaching) if (v < first) visitRow(v);
      if (active && active.row >= 0 && (active.row < first || active.row > last)) {
        visitRow(active.row);
      }
    }
    // Elements that were marked and are not rendered any more are cleaned when they are reused
    // (the decorator, and the visit above); rows that no longer hold a tall cell come down now.
    for (const [row, at] of raised) {
      if (at === paint) continue;
      raised.delete(row);
      unstack(row);
    }
    if (marks.size > 4096) {
      for (const [el, mark] of marks) if (!el.isConnected) reset(el, mark);
    }
  }

  return {
    name: 'spans',

    connect(h: GridHost): void {
      host = h;
      const r = (resolver = new SpanResolver(inputOf(h)));
      const main = lookup(h, r, true);
      const api: SpanApi = {
        get active() {
          return main.active;
        },
        get stamp() {
          return main.stamp;
        },
        get rowSpanColumns() {
          return main.rowSpanColumns;
        },
        get hasColumnSpans() {
          return main.hasColumnSpans;
        },
        cellAt: main.cellAt,
        expand: main.expand,
        cutAbove: main.cutAbove,
        cutBelow: main.cutBelow,
        over: (view, source) => main.over(view, source),
        keep: { rows: keepRows, column: keepColumn },
        target,
      };
      h.setSpans(api);
      h.addCellDecor(decor);
      // Before the cell (or an open editor) handles the key, and after everything has.
      h.body.addEventListener('keydown', onKeyCapture, true);
      h.element.addEventListener('keydown', onKeyDone);
    },

    disconnect(): void {
      clearTimeout(steppingTimer);
      stepping = false;
      walk = null;
    },

    afterPaint(win: RenderWindow): void {
      const h = host;
      const r = resolver;
      if (!h || !r) return;
      if (!r.active) {
        if (marks.size > 0 || raised.size > 0) clearAll();
        return;
      }
      // A view can put the active cell on a covered position (its row moved under a merged cell
      // when the rows were sorted): the covering cell takes over, with the focus.
      const active = h.active;
      if (active && active.row >= 0) {
        const cell = r.cellAt(active.row, active.col.index, rect);
        if (cell.top !== active.row || cell.left !== active.col.index) {
          // The focus is still where it was before this paint: the grid could not give it to the
          // hidden element of the covered position.
          const focused = (h.overlay.getRootNode() as ShadowRoot).activeElement;
          const had =
            focused !== null && focused.classList.contains('cell') && h.body.contains(focused);
          stepping = false;
          // That paints, and this hook runs again inside it.
          h.setActive(cell.top, h.layout.cols[cell.left].col.id, had, false);
          return;
        }
      }
      sweep(h, r, win);
    },
  };
}
