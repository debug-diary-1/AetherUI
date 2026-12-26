/**
 * Quick slice: rows dragged out of a grid, to another grid on the page or to any element that
 * takes a drop.
 *
 * The drag itself is the one the row features layer starts on a row drag handle; this layer
 * watches the same press and takes over when the pointer is over something that is not the
 * grid the rows come from. One path delivers the rows, with three ways into it:
 *
 * - the pointer (mouse, pen and touch alike): over another grid with `rowDrop` the rows are handed
 *   over directly; over any other element the layer sends the HTML drag events (`dragenter`,
 *   `dragover`, `dragleave`, `drop`, and `dragstart`/`dragend` on the source) with a
 *   `DataTransfer` that holds the rows as JSON and as text, so an element written for native
 *   drag and drop takes them without knowing the grid;
 * - the keyboard: Alt+ArrowRight on a row lists the places that take rows and sends them there;
 * - a drag that did not start here (another page, a script): a grid with `rowDrop` reads the rows
 *   from the `DataTransfer` of the `drop` it receives, as hostile text.
 *
 * See INTERNALS.md, "Rows between grids".
 */
import type {
  AeGridRowDragEndEventDetail,
  AeGridRowDragStartEventDetail,
  AeGridRowDropEventDetail,
  AeGridRowId,
} from '../types.js';
import { announce } from './announce.js';
import { guardFormula } from './cell-io.js';
import { ROW_DRAG_COLUMN_ID } from './columns.js';
import { ROW_DATA } from './contracts.js';
import type { CellRef, GridHost, GridLayer } from './contracts.js';
import { buildMenu } from './menu.js';
import { openPopup } from './popup.js';
import type { Popup } from './popup.js';

/** The most rows one drag carries; more selected rows are left out and `truncated` says so. */
export const MAX_DRAG_ROWS = 5000;
/** The longest JSON text a grid reads from a drop it did not start. */
export const MAX_DROP_TEXT = 8_000_000;
/** The most columns of the text form of the rows. */
const MAX_TEXT_COLUMNS = 200;
/** The most drop places the keyboard menu lists. */
const MAX_TARGETS = 30;
/** The type under which the rows travel, beside `application/json` and `text/plain`. */
export const ROWS_TYPE = 'application/x-ae-grid-rows+json';
const DRAG_THRESHOLD = 4;

interface GridElement extends HTMLElement {
  rowDrag: boolean;
  whenIdle(): Promise<void>;
  clearSelection(): void;
  data: unknown;
  editMode: string;
  selectedRowIds: AeGridRowId[];
  selectedCount: number;
  scrollElement: HTMLElement | null;
}

type Row = Record<string, unknown>;

/** What a grid that takes rows offers to the grid they come from. */
interface DropSite {
  readonly el: HTMLElement;
  accepts(): boolean;
  /** The slot (a view index, or the row count for the end) under a point; marks it. Null unmarks. */
  mark(clientY: number | null): number;
  /** The slot after the last row shown. */
  end(): number;
  drop(
    rows: Row[],
    ids: AeGridRowId[],
    slot: number,
    effect: 'move' | 'copy',
    from: HTMLElement | null,
  ): boolean;
  label(): string;
}

/** The grids of the page that may take rows, by their element. */
const sites = new Map<HTMLElement, DropSite>();

interface Carried {
  rows: Row[];
  ids: AeGridRowId[];
  /** Source indices of the rows. */
  indices: number[];
  /** The rows are the selected rows. */
  selected: boolean;
  truncated: boolean;
  /** Made when an element is first offered the rows. */
  transfer: DataTransfer | null;
}

interface Watch {
  row: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  started: boolean;
  refused: boolean;
  carried: Carried | null;
  site: DropSite | null;
  slot: number;
  /** The element last offered the rows, and whether its `dragover` took them. */
  over: Element | null;
  taken: boolean;
  ghost: HTMLElement | null;
  copy: boolean;
}

export interface RowTransferLayer extends GridLayer {
  get(): boolean;
  set(value: unknown): void;
}

const isRow = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Whether a point of the page is over an element: what is under the point, as the tree the
 * element is in sees it, is the element or inside it. Asked in the element's own tree, so it
 * holds for an element in a shadow tree, open or closed, and for a grid inside the detail of
 * another grid; something of the page that lies over the element is not the element.
 */
export function isOver(el: HTMLElement, x: number, y: number): boolean {
  const root = el.getRootNode() as Partial<DocumentOrShadowRoot>;
  const hit = typeof root.elementFromPoint === 'function' ? root.elementFromPoint(x, y) : null;
  return !!hit && (hit === el || el.contains(hit));
}

/** The element under a point and its ancestors, through shadow roots. */
function* chain(x: number, y: number): Generator<Element> {
  let node: Node | null = document.elementFromPoint(x, y);
  while (node) {
    if (node instanceof Element) yield node;
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
}

export function rowTransferLayer(): RowTransferLayer {
  let host: GridHost | null = null;
  let takes = false;
  let watch: Watch | null = null;
  let indicator: HTMLElement | null = null;
  let menu: Popup | null = null;

  const grid = () => (host as GridHost).element as GridElement;

  /**
   * Assign new `data` in apply mode. The grid finds its active cell again by row id, which for
   * a million row objects means indexing them all in one task. A drop knows where every row of
   * the old data is in the new one (`moved`: old source index to new, -1 for a row that left),
   * so the active cell is parked on the header for the assignment and put back on its row
   * afterwards; when its row left, on the row that took its place.
   */
  function replaceData(next: unknown[], moved: (sourceIndex: number) => number): void {
    const h = host as GridHost;
    const g = grid();
    const active = h.active;
    if (!active || active.row < 0) {
      g.data = next;
      h.rowsMoved(moved);
      return;
    }
    const was = active.row;
    const colId = active.col.col.id;
    const source = h.view.sourceAt(was);
    const cell = h.cellElement(was, colId);
    const focused = cell !== null && (h.overlay.getRootNode() as ShadowRoot).activeElement === cell;
    h.setActive(-1, colId, false, false);
    g.data = next;
    h.rowsMoved(moved);
    const to = source >= 0 ? moved(source) : -1;
    void g.whenIdle().then(() => {
      if (host !== h || h.view.rowCount === 0) return;
      // Only if nothing else became the active cell meanwhile.
      if (h.active && h.active.row >= 0) return;
      const found = to >= 0 ? h.view.viewIndexOf(to) : -1;
      const row = found >= 0 ? found : Math.min(was, h.view.rowCount - 1);
      h.setActive(row, colId, focused, focused);
    });
  }

  // ---------------------------------------------------------------- the rows that travel

  /** The rows a drag of view row `row` carries: the selected rows when it is one of several. */
  function collect(row: number): Carried | null {
    const h = host as GridHost;
    const g = grid();
    const source = h.view.sourceAt(row);
    if (source < 0 || !h.source.isLoaded(source)) return null;
    let indices = [source];
    let truncated = false;
    let selected = false;
    if (g.selectedCount > 1 && h.isRowSelected(source)) {
      // In the order the grid shows them; rows a filter hides do not travel.
      indices = [];
      selected = true;
      if (g.selectedCount <= MAX_DRAG_ROWS) {
        // Few rows: each is looked up, whatever the number of rows of the grid.
        const shown: number[] = [];
        for (const id of g.selectedRowIds) {
          const at = h.view.viewIndexOf(h.source.indexOfId(id));
          if (at >= 0) shown.push(at);
        }
        shown.sort((a, b) => a - b);
        for (const at of shown) indices.push(h.view.sourceAt(at));
      } else {
        // Many rows: the first of them as the grid shows them, without a list of all.
        const view = h.view;
        let left = g.selectedCount;
        for (let at = 0; at < view.rowCount && left > 0; at++) {
          const index = view.sourceAt(at);
          if (index < 0 || !h.isRowSelected(index)) continue;
          left--;
          if (indices.length < MAX_DRAG_ROWS) indices.push(index);
          else {
            truncated = true;
            break;
          }
        }
      }
    }
    const rows: Row[] = [];
    const ids: AeGridRowId[] = [];
    const kept: number[] = [];
    for (const index of indices) {
      const data = h.source.row(index);
      if (!data) continue;
      rows.push(data);
      ids.push(h.source.rowId(index));
      kept.push(index);
    }
    return rows.length > 0
      ? { rows, ids, indices: kept, truncated, selected: selected && !truncated, transfer: null }
      : null;
  }

  /** The rows as a `DataTransfer`: JSON under two types, and the shown columns as text. */
  function transferOf(carried: Carried): DataTransfer {
    if (carried.transfer) return carried.transfer;
    const h = host as GridHost;
    const cols = h
      .dataColumns()
      .filter((col) => !col.hidden)
      .slice(0, MAX_TEXT_COLUMNS);
    const json = JSON.stringify({
      type: 'ae-grid-rows',
      columns: cols.map((col) => col.id),
      rowIds: carried.ids,
      rows: carried.rows,
    });
    const lines: string[] = [];
    for (const index of carried.indices) {
      lines.push(
        cols
          // One line per row, one field per column: what a spreadsheet takes. A text that a
          // spreadsheet would run as a formula is marked as text.
          .map((col) => guardFormula(h.displayText(index, col)).replace(/[\t\r\n]+/g, ' '))
          .join('\t'),
      );
    }
    const transfer = new DataTransfer();
    transfer.setData(ROWS_TYPE, json);
    transfer.setData('application/json', json);
    transfer.setData('text/plain', lines.join('\n'));
    transfer.effectAllowed = 'copyMove';
    carried.transfer = transfer;
    return transfer;
  }

  function send(
    type: string,
    target: EventTarget,
    carried: Carried,
    x: number,
    y: number,
  ): boolean {
    return target.dispatchEvent(
      new DragEvent(type, {
        bubbles: true,
        cancelable: type !== 'dragleave' && type !== 'dragend',
        composed: true,
        clientX: x,
        clientY: y,
        dataTransfer: transferOf(carried),
      }),
    );
  }

  /**
   * What an element did with the rows it took. It has a copy unless it says that it moved them:
   * with `data-ae-grid-drop-effect="move"` on itself or an ancestor, or with the drop effect of
   * the transfer where the browser keeps it.
   */
  function effectOf(el: Element, transfer: DataTransfer): 'move' | 'copy' {
    const said = el.closest('[data-ae-grid-drop-effect]')?.getAttribute('data-ae-grid-drop-effect');
    return said === 'move' || (said !== 'copy' && transfer.dropEffect === 'move') ? 'move' : 'copy';
  }

  // ---------------------------------------------------------------- this grid takes rows

  function unmark(): void {
    indicator?.remove();
    indicator = null;
    host?.overlay.removeAttribute('data-row-drop-target');
  }

  /** The slot between rows under a point, from the row metrics; draws the line there. */
  function mark(clientY: number | null): number {
    const h = host as GridHost;
    const count = h.view.rowCount;
    const metrics = h.metrics;
    const page = metrics.page;
    const first = page ? page.first : 0;
    const last = page ? page.last : count - 1;
    let slot = last + 1;
    if (clientY !== null && last >= first) {
      const viewport = grid().scrollElement;
      if (viewport) {
        const rect = viewport.getBoundingClientRect();
        const bodyTop = rect.top + viewport.clientHeight - h.bodyHeight;
        const y = h.virtualTop + (clientY - bodyTop);
        const index = metrics.indexAt(y);
        slot = y > metrics.top(index) + metrics.height(index) / 2 ? index + 1 : index;
        slot = Math.max(first, Math.min(last + 1, slot));
      }
    }
    if (clientY === null) return slot;
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.className = 'row-drop-indicator';
      indicator.setAttribute('part', 'row-drop-indicator');
      indicator.setAttribute('aria-hidden', 'true');
      h.body.appendChild(indicator);
      h.overlay.setAttribute('data-row-drop-target', '');
    }
    const top =
      slot <= last
        ? metrics.top(slot)
        : last >= first
          ? metrics.top(last) + metrics.height(last)
          : 0;
    indicator.style.transform = `translateY(${top - h.scrollOffset - 1}px)`;
    return slot;
  }

  /**
   * Rows arrive at `slot`. Fires the cancelable event; with `editMode="apply"` and rows kept as
   * an array of objects the grid then puts copies of them into `data`. Returns whether the drop
   * was taken (not whether the data changed).
   */
  function drop(
    rows: Row[],
    ids: AeGridRowId[],
    slot: number,
    effect: 'move' | 'copy',
    from: HTMLElement | null,
  ): boolean {
    const h = host as GridHost;
    const g = grid();
    unmark();
    if (!takes || rows.length === 0) return false;
    const view = h.view;
    const count = view.rowCount;
    const index = Math.max(0, Math.min(count, slot));
    const beforeSource = index < count ? view.sourceAt(index) : -1;
    const detail: AeGridRowDropEventDetail = {
      rows,
      rowIds: ids,
      rowCount: rows.length,
      index,
      beforeRowId: beforeSource >= 0 ? h.source.rowId(beforeSource) : null,
      effect,
      from,
      source: 'user',
    };
    if (!h.emit('ae-grid-row-drop', detail, true)) return false;
    const data = g.data;
    if (g.editMode === 'apply' && Array.isArray(data) && data.every(isRow)) {
      // Where the slot is in `data`: only when the rows around it are neighbours there too.
      // Under a sort, a filter or groups a row has no place of its own, and the rows go last.
      const prior = index > 0 ? view.sourceAt(index - 1) : -1;
      let at = data.length;
      if (beforeSource >= 0 && (index === 0 ? beforeSource === 0 : prior === beforeSource - 1)) {
        at = beforeSource;
      }
      const added = rows.length;
      replaceData(
        [...data.slice(0, at), ...rows.map((row) => ({ ...row })), ...data.slice(at)],
        (index) => (index >= at ? index + added : index),
      );
      announce(h.msg('rowsDropped', { count: rows.length, position: at + 1 }));
    } else {
      // The application owns the data: it adds the rows (or not) in answer to the event.
      announce(h.msg('rowsDropRequested', { count: rows.length }));
    }
    return true;
  }

  const site: DropSite = {
    get el() {
      return (host as GridHost).element;
    },
    accepts: () => takes && host !== null,
    mark: (clientY) => (clientY === null ? (unmark(), -1) : mark(clientY)),
    end: () => mark(null),
    drop,
    label: () => grid().getAttribute('aria-label') ?? grid().id ?? '',
  };

  /** Rows of a drop that did not start in a grid of this page: text from somewhere. */
  function read(transfer: DataTransfer | null): { rows: Row[]; ids: AeGridRowId[] } | null {
    if (!transfer) return null;
    let text = '';
    try {
      text = transfer.getData(ROWS_TYPE) || transfer.getData('application/json');
    } catch {
      return null;
    }
    if (text === '' || text.length > MAX_DROP_TEXT) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    const list = Array.isArray(parsed) ? parsed : isRow(parsed) ? parsed.rows : null;
    if (!Array.isArray(list)) return null;
    const rows: Row[] = [];
    for (const entry of list.slice(0, MAX_DRAG_ROWS)) {
      // A copy with own properties only: nothing of the text reaches a prototype.
      if (isRow(entry)) rows.push({ ...entry });
    }
    if (rows.length === 0) return null;
    const given = isRow(parsed) && Array.isArray(parsed.rowIds) ? parsed.rowIds : [];
    const ids: AeGridRowId[] = [];
    for (let i = 0; i < rows.length; i++) {
      const id: unknown = given[i];
      ids.push(typeof id === 'string' || typeof id === 'number' ? id : i);
    }
    return { rows, ids };
  }

  const offersRows = (event: DragEvent): boolean => {
    const types = event.dataTransfer?.types;
    return !!types && (types.includes(ROWS_TYPE) || types.includes('application/json'));
  };

  const onDragOver = (event: DragEvent) => {
    if (!site.accepts() || !offersRows(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
    mark(event.clientY);
  };

  const onDragLeave = (event: DragEvent) => {
    const to = event.relatedTarget;
    if (!(to instanceof Node) || !grid().contains(to)) unmark();
  };

  const onDrop = (event: DragEvent) => {
    if (!site.accepts() || !offersRows(event)) return;
    event.preventDefault();
    const slot = mark(event.clientY);
    const got = read(event.dataTransfer);
    if (!got) {
      unmark();
      announce((host as GridHost).msg('rowsDropRefused'));
      return;
    }
    drop(got.rows, got.ids, slot, event.ctrlKey ? 'copy' : 'move', null);
  };

  // ---------------------------------------------------------------- rows leave this grid

  /** After a drop was taken: tell the page, and take moved rows out of `data` in apply mode. */
  function finish(
    carried: Carried,
    dropped: boolean,
    effect: 'move' | 'copy' | 'none',
    target: 'grid' | 'element' | null,
  ): void {
    const h = host as GridHost;
    const g = grid();
    const detail: AeGridRowDragEndEventDetail = {
      rowIds: carried.ids,
      rowCount: carried.rows.length,
      dropped,
      effect,
      target,
      source: 'user',
    };
    const go = h.emit('ae-grid-row-drag-end', detail, true);
    if (!go || !dropped || effect !== 'move') return;
    const data = g.data;
    if (g.editMode !== 'apply' || !Array.isArray(data)) return;
    const gone = new Set<unknown>(carried.rows);
    // The rows that left were the selection, or were not selected: nothing to find again.
    if (carried.selected) g.clearSelection();
    // Where a row that stays is afterwards: before it, the rows that left are missing.
    const left = carried.indices.slice().sort((x, y) => x - y);
    replaceData(
      data.filter((row) => !gone.has(row)),
      (index) => {
        let low = 0;
        let high = left.length;
        while (low < high) {
          const mid = (low + high) >> 1;
          if (left[mid] < index) low = mid + 1;
          else high = mid;
        }
        return left[low] === index ? -1 : index - low;
      },
    );
  }

  function begin(row: number): Carried | null {
    const h = host as GridHost;
    const carried = collect(row);
    if (!carried) return null;
    const detail: AeGridRowDragStartEventDetail = {
      rowIds: carried.ids,
      rows: carried.rows,
      rowCount: carried.rows.length,
      truncated: carried.truncated,
      source: 'user',
    };
    return h.emit('ae-grid-row-drag-start', detail, true) ? carried : null;
  }

  function endWatch(): void {
    if (!watch) return;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('keydown', onKey, true);
    watch.site?.mark(null);
    if (watch.over && watch.carried) send('dragleave', watch.over, watch.carried, watch.x, watch.y);
    watch.ghost?.remove();
    host?.overlay.removeAttribute('data-row-transfer');
    watch = null;
  }

  function onCancel(): void {
    const carried = watch?.carried;
    endWatch();
    if (carried) finish(carried, false, 'none', null);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') onCancel();
  }

  /** What is under the pointer: another grid that takes rows, or an element that is offered them. */
  function aim(): void {
    const h = host as GridHost;
    const w = watch;
    if (!w || !w.carried) return;
    let next: DropSite | null = null;
    let element: Element | null = null;
    // Over the grid the rows come from they are offered to nothing else, wherever that grid is
    // (inside the detail of another grid, the walk from the document would find the outer one).
    const own = isOver(h.element, w.x, w.y);
    if (!own) {
      for (const node of chain(w.x, w.y)) {
        if (node === h.element) {
          element = null;
          break;
        }
        const found = sites.get(node as HTMLElement);
        if (found) {
          if (found.accepts()) next = found;
          // A grid that takes no rows is not offered them as an element either.
          break;
        }
        element ??= node;
      }
    }
    if (next) element = null;
    if (w.site && w.site !== next) w.site.mark(null);
    w.site = next;
    if (next) w.slot = next.mark(w.y);
    if (w.over !== element) {
      if (w.over) send('dragleave', w.over, w.carried, w.x, w.y);
      w.over = element;
      w.taken = false;
      if (element) send('dragenter', element, w.carried, w.x, w.y);
    }
    // An element takes a drop by cancelling `dragover`, as in native drag and drop.
    if (element) w.taken = !send('dragover', element, w.carried, w.x, w.y);
    const away = next !== null || w.taken;
    // The line of the grid's own row move is not shown while the rows are bound elsewhere.
    h.overlay.toggleAttribute('data-row-transfer', away);
    if (w.ghost) {
      w.ghost.style.left = `${w.x + 12}px`;
      w.ghost.style.top = `${w.y + 12}px`;
      w.ghost.toggleAttribute('data-accepted', away);
    }
  }

  function onMove(event: PointerEvent): void {
    const h = host as GridHost;
    const w = watch;
    if (!w || w.refused) return;
    w.x = event.clientX;
    w.y = event.clientY;
    w.copy = event.ctrlKey || event.metaKey;
    if (!w.started) {
      if (Math.hypot(w.x - w.startX, w.y - w.startY) < DRAG_THRESHOLD) return;
      w.started = true;
      w.carried = begin(w.row);
      if (!w.carried) {
        // Cancelled, or nothing to carry: the rows stay in this grid.
        w.refused = true;
        return;
      }
      const handle = h.cellElement(w.row, ROW_DRAG_COLUMN_ID) ?? h.element;
      send('dragstart', handle, w.carried, w.x, w.y);
      const ghost = document.createElement('div');
      ghost.className = 'row-drag-ghost';
      ghost.setAttribute('part', 'row-drag-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.textContent = h.msg('rowsDragged', { count: w.carried.rows.length });
      h.overlay.appendChild(ghost);
      if ('showPopover' in ghost) {
        ghost.setAttribute('popover', 'manual');
        ghost.showPopover();
      }
      w.ghost = ghost;
    }
    aim();
  }

  function onUp(event: PointerEvent): void {
    const h = host as GridHost;
    const w = watch;
    if (!w) return;
    if (!w.started || !w.carried) {
      endWatch();
      return;
    }
    w.x = event.clientX;
    w.y = event.clientY;
    w.copy = event.ctrlKey || event.metaKey;
    aim();
    const { carried, site: to, slot, over, taken, x, y } = w;
    const from = h.element;
    let dropped = false;
    let effect: 'move' | 'copy' | 'none' = 'none';
    let target: 'grid' | 'element' | null = null;
    // The element is told below what became of the rows, not that they left.
    w.over = null;
    endWatch();
    if (to || (over && taken)) {
      // The rows go elsewhere: the grid's own row move for this press is called off.
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: event.pointerId }));
      const swallow = (click: Event) => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    }
    if (to) {
      effect = w.copy ? 'copy' : 'move';
      dropped = to.drop(carried.rows, carried.ids, slot, effect, from);
      target = 'grid';
    } else if (over && taken) {
      const transfer = transferOf(carried);
      send('drop', over, carried, x, y);
      dropped = true;
      effect = effectOf(over, transfer);
      target = 'element';
    } else if (over) {
      send('dragleave', over, carried, x, y);
    }
    send('dragend', h.cellElement(w.row, ROW_DRAG_COLUMN_ID) ?? h.element, carried, x, y);
    finish(carried, dropped, dropped ? effect : 'none', dropped ? target : null);
  }

  // ---------------------------------------------------------------- the keyboard

  /** The places that take rows: other grids with `rowDrop`, and elements the page marked. */
  function targets(): Array<{ label: string; site: DropSite | null; el: Element }> {
    const h = host as GridHost;
    const out: Array<{ label: string; site: DropSite | null; el: Element }> = [];
    for (const other of sites.values()) {
      if (out.length >= MAX_TARGETS) break;
      if (other.el === h.element || !other.el.isConnected || !other.accepts()) continue;
      out.push({ label: other.label().slice(0, 200), site: other, el: other.el });
    }
    for (const el of document.querySelectorAll('[data-ae-grid-drop]')) {
      if (out.length >= MAX_TARGETS) break;
      const label = (el.getAttribute('data-ae-grid-drop') || el.getAttribute('aria-label') || '')
        .trim()
        .slice(0, 200);
      out.push({ label, site: null, el });
    }
    return out.map((entry, i) => ({
      ...entry,
      label: entry.label || h.msg('rowSendUnnamed', { number: i + 1 }),
    }));
  }

  function sendTo(row: number, to: { site: DropSite | null; el: Element }): void {
    const carried = begin(row);
    if (!carried) return;
    let dropped = false;
    let effect: 'move' | 'copy' = 'move';
    if (to.site) {
      // At the end of the rows the other grid shows.
      dropped = to.site.drop(carried.rows, carried.ids, to.site.end(), 'move', grid());
    } else {
      const rect = to.el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const transfer = transferOf(carried);
      send('dragenter', to.el, carried, x, y);
      if (!send('dragover', to.el, carried, x, y)) {
        send('drop', to.el, carried, x, y);
        dropped = true;
        effect = effectOf(to.el, transfer);
      } else send('dragleave', to.el, carried, x, y);
    }
    if (!dropped) announce((host as GridHost).msg('rowSendRefused'));
    finish(
      carried,
      dropped,
      dropped ? effect : 'none',
      dropped ? (to.site ? 'grid' : 'element') : null,
    );
  }

  function openMenu(active: CellRef): void {
    const h = host as GridHost;
    const cell = h.cellElement(active.row, active.col.col.id);
    const list = targets();
    if (!cell || list.length === 0) {
      announce(h.msg('rowSendNoTargets'));
      return;
    }
    menu?.close(false);
    const row = active.row;
    const colId = active.col.col.id;
    const built = buildMenu(
      list.map((entry, i) => ({ id: String(i), label: entry.label })),
      (id) => {
        popup.close(true);
        sendTo(row, list[Number(id)]);
      },
      () => popup.close(true),
    );
    const popup = openPopup({
      hostCell: cell,
      anchor: () => (cell.isConnected ? cell.getBoundingClientRect() : null),
      role: 'menu',
      label: h.msg('rowSendLabel'),
      part: 'menu row-send-menu',
      content: built.el,
      rtl: getComputedStyle(h.element).direction === 'rtl',
      onClose: (restoreFocus) => {
        if (menu === popup) menu = null;
        if (restoreFocus && host === h && row < h.view.rowCount)
          h.setActive(row, colId, true, false);
      },
    });
    menu = popup;
    built.focusFirst();
  }

  return {
    name: 'row-transfer',

    connect(next) {
      host = next;
      sites.set(next.element, site);
      next.element.addEventListener('dragover', onDragOver);
      next.element.addEventListener('dragleave', onDragLeave);
      next.element.addEventListener('drop', onDrop);
    },

    disconnect() {
      endWatch();
      unmark();
      menu?.close(false);
      if (host) sites.delete(host.element);
    },

    get: () => takes,

    set(value) {
      takes = value === true;
      if (!takes) unmark();
    },

    afterPaint() {
      // A grid that left the document and came back is a place for rows again.
      if (host && !sites.has(host.element)) sites.set(host.element, site);
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      const h = host;
      if (!h || !active || event.key !== 'ArrowRight' || !event.altKey) return false;
      if (event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (!grid().rowDrag || active.row < 0 || h.view.kindAt(active.row) !== ROW_DATA) return false;
      // On a sparkline whose points can be read, Alt with a horizontal arrow walks the points
      // (the sheet layer, later in the order): rows are sent from any other cell of the row.
      const spec = active.col.col.cell;
      if (spec && spec.kind === 'sparkline' && spec.tip) return false;
      event.preventDefault();
      openMenu(active);
      return true;
    },

    pointerdown(event: PointerEvent, hit: CellRef | null) {
      const h = host;
      if (!h || !hit || hit.row < 0 || hit.col.col.special !== 'rowdrag') return false;
      if (event.button !== 0 || h.view.kindAt(hit.row) !== ROW_DATA) return false;
      endWatch();
      // No text selection and, on touch screens, no scrolling while the handle is dragged, also
      // where the grid's own row move is not available (sorted or filtered rows can still leave).
      event.preventDefault();
      watch = {
        row: hit.row,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        started: false,
        refused: false,
        carried: null,
        site: null,
        slot: -1,
        over: null,
        taken: false,
        ghost: null,
        copy: false,
      };
      // Capturing, on the window: before the row move's own listeners, which this layer calls
      // off when the rows are dropped elsewhere.
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onCancel, true);
      window.addEventListener('keydown', onKey, true);
      // The press is still the row features layer's: it selects the cell and moves rows inside.
      return false;
    },
  };
}
