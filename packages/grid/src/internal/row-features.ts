/**
 * Row features slice: the row drag handle column and row moves, conditional formatting of cells,
 * and the tooltip of truncated cells. The row number column needs no code here: it is a column
 * the column model adds and the renderer fills. See INTERNALS.md, "Row features".
 */
import type { MessageKey } from './messages.js';
import type {
  AeGridChangeSource,
  AeGridConditionalTone,
  AeGridFilters,
  AeGridGroupItem,
  AeGridRowMoveEventDetail,
  AeGridSortItem,
  AeGridTree,
} from '../types.js';
import { announce } from './announce.js';
import { setCellDescribedBy, setCellPart } from './cell-attrs.js';
import { matchConditional } from './conditional.js';
import { describe, warn } from './warn.js';
import type { CellRef, Col, GridHost, GridLayer } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import { chain } from './row-transfer.js';

const DRAG_THRESHOLD = 4;
/** Distance from the top or bottom edge of the body at which a row drag scrolls. */
const SCROLL_ZONE = 28;
/**
 * How long the pointer rests at an edge before the grid scrolls, in milliseconds, and how far
 * it may go on towards the outside meanwhile and still be resting, in pixels: a row that is
 * dragged out of the grid crosses the edge without scrolling the rows it leaves.
 */
const EDGE_DWELL = 150;
const EDGE_REST = 6;
const TOOLTIP_DELAY = 500;
const MAX_TOOLTIP_TEXT = 1000;
const TONE_MESSAGE = {
  positive: 'tonePositive',
  negative: 'toneNegative',
  warning: 'toneWarning',
  info: 'toneInfo',
  muted: 'toneMuted',
} as const;
const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
let instances = 0;

interface GridElement extends HTMLElement {
  rowDrag: boolean;
  editMode: 'request' | 'apply';
  sort: AeGridSortItem[];
  filters: AeGridFilters;
  quickFilter: string;
  group: AeGridGroupItem[];
  tree: AeGridTree | null;
  pivot: unknown;
  remote: unknown;
  advancedFilter?: unknown;
  rowFilter?: unknown;
  readonly scrollElement: HTMLElement | null;
}

interface CellState {
  tone: AeGridConditionalTone | null;
  bold: boolean;
}

interface Drag {
  from: number;
  colId: string;
  startY: number;
  x: number;
  y: number;
  started: boolean;
  slot: number;
  frame: number;
  indicator: HTMLElement | null;
  /** The pointer is over this grid and the rows are not bound for another place. */
  inside: boolean;
  /**
   * The edge the pointer is at (-1 the top, 1 the bottom, 0 none), where and since when it
   * rests there, and whether the rows have begun to scroll.
   */
  edge: number;
  edgeY: number;
  edgeSince: number;
  rolling: boolean;
  /** How far the drag has scrolled the rows, in pixels of the rows. */
  scrolled: number;
}

interface Tip {
  el: HTMLElement;
  cell: HTMLElement;
  /** View row of a body cell; a header cell (a column header, a header group) has none. */
  row: number;
  colId: string;
  top: number;
  x: number;
  header: boolean;
}

/** What a tooltip is asked for: a cell and the text that does not fit into it. */
interface TipTarget {
  cell: HTMLElement;
  row: number;
  col: Col | null;
}

export function rowFeaturesLayer(): GridLayer {
  let host: GridHost | null = null;
  const instance = ++instances;
  const states = new WeakMap<HTMLElement, CellState>();
  let toneHost: HTMLElement | null = null;
  const toneSpans = new Map<AeGridConditionalTone, HTMLElement>();
  /** Whether rows can be moved; decided once per paint. */
  let blocked: MessageKey | '' | null = null;
  let drag: Drag | null = null;
  let tip: Tip | null = null;
  /** The Escape key press that closed a tooltip from the listener on the document. */
  let dismissedBy: KeyboardEvent | null = null;
  let tipTimer = 0;
  let tipCount = 0;

  const grid = () => (host as GridHost).element as GridElement;

  // ---------------------------------------------------------------- conditional formatting

  /** Hidden text a toned cell is described by, so the tone is not conveyed by color alone. */
  function toneDescription(tone: AeGridConditionalTone): string {
    const h = host as GridHost;
    if (!toneHost) {
      toneHost = document.createElement('div');
      toneHost.className = 'tone-descriptions';
      toneHost.hidden = true;
      h.overlay.appendChild(toneHost);
    }
    let span = toneSpans.get(tone);
    if (!span) {
      span = document.createElement('span');
      span.id = `ae-grid-tone-${instance}-${tone}`;
      toneHost.appendChild(span);
      toneSpans.set(tone, span);
    }
    const text = h.msg(TONE_MESSAGE[tone]);
    if (span.textContent !== text) span.textContent = text;
    return span.id;
  }

  /** The layer's pieces of `aria-describedby`; other layers keep theirs (cell-attrs.ts). */
  function describedBy(cell: HTMLElement, tone: AeGridConditionalTone | null): void {
    setCellDescribedBy(cell, 'tone', tone ? toneDescription(tone) : null);
    setCellDescribedBy(cell, 'tooltip', tip && tip.cell === cell ? tip.el.id : null);
  }

  function decorate(cell: HTMLElement, viewIndex: number, sourceIndex: number, col: Col): void {
    const h = host as GridHost;
    if (col.special) {
      if (col.special === 'rowdrag') decorateHandle(cell, viewIndex);
      return;
    }
    const before = states.get(cell);
    // Most cells have no rules and never had a tone: nothing to do.
    if (col.conditional.length === 0 && !before) return;
    const rule =
      col.conditional.length > 0 && sourceIndex >= 0
        ? matchConditional(col.conditional, h.value(sourceIndex, col), (id) => {
            // Another column of the same row, shown or hidden.
            const other = h.column(id);
            if (other) return h.value(sourceIndex, other);
            warn(`column "${col.id}".conditional.of refers to unknown column ${describe(id)}`);
            return undefined;
          })
        : null;
    const tone = rule ? rule.tone : null;
    const bold = rule ? rule.bold : false;
    if (before && before.tone === tone && before.bold === bold) {
      if (tone) toneDescription(tone);
      return;
    }
    if (tone) cell.setAttribute('data-tone', tone);
    else cell.removeAttribute('data-tone');
    if (bold) cell.setAttribute('data-bold', '');
    else cell.removeAttribute('data-bold');
    setCellPart(cell, 'tone', tone ? `tone-${tone}` : null);
    describedBy(cell, tone);
    if (!tone && !bold) states.delete(cell);
    else states.set(cell, { tone, bold });
  }

  // ---------------------------------------------------------------- row moves

  /** Rows have a position of their own only while nothing sorts, filters or groups them. */
  /**
   * Why rows cannot be moved, as a message key, or '' when they can. A row has a position of its
   * own only in the order of `data`: not among the rows of a pivot, not among rows whose order
   * the server decides, and not while the grid sorts, filters or groups.
   */
  function moveBlock(): MessageKey | '' {
    if (blocked !== null) return blocked;
    const g = grid();
    const h = host as GridHost;
    // The answer is shared by the cells of one paint and no longer: a key press that asked
    // before a sort was assigned must not decide what the paint after it shows.
    queueMicrotask(() => {
      blocked = null;
    });
    blocked = g.pivot
      ? 'rowMoveBlockedPivot'
      : g.remote
        ? 'rowMoveBlockedRemote'
        : // A sort entry that waits for a pivot orders nothing here.
          g.sort.some((item) => h.column(item.column) !== undefined) ||
            g.quickFilter !== '' ||
            g.group.length > 0 ||
            g.tree !== null ||
            Object.keys(g.filters).length > 0 ||
            // The advanced filter and the row filter remove rows like any other filter.
            (g.advancedFilter ?? null) !== null ||
            (g.rowFilter ?? null) !== null
          ? 'rowMoveBlocked'
          : '';
    return blocked;
  }

  const movesBlocked = (): boolean => moveBlock() !== '';

  function decorateHandle(cell: HTMLElement, viewIndex: number): void {
    const h = host as GridHost;
    let handle = cell.firstElementChild as HTMLElement | null;
    if (!handle || !handle.classList.contains('row-drag-handle')) {
      handle = document.createElement('span');
      handle.className = 'row-drag-handle';
      handle.setAttribute('part', 'row-drag-handle');
      handle.setAttribute('role', 'button');
      // Quick slice: Alt+ArrowRight sends the row to another grid or drop place (row-transfer.ts).
      handle.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowRight');
      cell.appendChild(handle);
    }
    const label = h.msg('rowDragHandle', { row: viewIndex + 1 });
    if (handle.getAttribute('aria-label') !== label) handle.setAttribute('aria-label', label);
    const disabled = movesBlocked() ? 'true' : 'false';
    if (handle.getAttribute('aria-disabled') !== disabled) {
      handle.setAttribute('aria-disabled', disabled);
    }
  }

  /**
   * Ask for a row to be moved. Fires the cancelable event; with `editMode="apply"` the grid then
   * moves the row in the data. Returns whether the data changed.
   */
  function requestMove(from: number, to: number, source: AeGridChangeSource): boolean {
    const h = host as GridHost;
    const view = h.view;
    const count = view.rowCount;
    if (from === to || from < 0 || to < 0 || from >= count || to >= count) return false;
    const sourceAt = (index: number) => view.sourceAt(index);
    const fromSource = sourceAt(from);
    if (fromSource < 0) return false;
    // The row it ends up in front of, among the rows as they are now.
    const next = to > from ? to + 1 : to;
    const nextSource = next < count ? sourceAt(next) : -1;
    const detail: AeGridRowMoveEventDetail = {
      rowId: h.source.rowId(fromSource),
      fromIndex: from,
      toIndex: to,
      beforeRowId: nextSource >= 0 ? h.source.rowId(nextSource) : null,
      source,
    };
    if (!h.emit('ae-grid-row-move', detail, true)) return false;
    const position = { position: to + 1, count };
    if (h.moveSourceRow(fromSource, sourceAt(to))) {
      announce(h.msg('rowMoved', position));
      return true;
    }
    // The application owns the data: it moves the row (or not) in answer to the event.
    announce(h.msg('rowMoveRequested', position));
    return false;
  }

  /**
   * End the drag. `landed`: the row was dropped inside the grid. Otherwise (Escape, a cancelled
   * pointer, a release outside the grid, rows that went to another place) the rows are put back
   * where they were when the drag began, as far as the drag itself scrolled them; a position
   * the drag did not change is not written.
   */
  function endDrag(landed = false): void {
    if (!drag) return;
    const h = host as GridHost;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragCancel);
    window.removeEventListener('keydown', onDragKey, true);
    cancelAnimationFrame(drag.frame);
    drag.indicator?.remove();
    h.overlay.removeAttribute('data-row-dragging');
    const scrolled = drag.scrolled;
    drag = null;
    if (!landed && scrolled !== 0) h.scrollBy(0, -scrolled);
  }

  function onDragCancel(): void {
    endDrag();
  }

  /**
   * Whether the row can land here: the pointer is over this grid (its rows, header, status bar
   * or pager; not something of the page that lies over it) and the rows are not bound for
   * another grid or element (the row transfer layer says so on the overlay).
   */
  function pointerInside(): boolean {
    const h = host as GridHost;
    if (!drag || h.overlay.hasAttribute('data-row-transfer')) return false;
    for (const node of chain(drag.x, drag.y)) if (node === h.element) return true;
    return false;
  }

  /** Where the pointer says the row should go: a slot between rows, from the row metrics. */
  function updateDrag(): void {
    const h = host as GridHost;
    const viewport = grid().scrollElement;
    if (!drag || !viewport || !drag.indicator) return;
    drag.inside = pointerInside();
    if (!drag.inside) {
      // Outside the grid nothing shows where the row would go, because it goes nowhere, and
      // the rows do not scroll: scrolling at an edge serves a move inside the grid.
      drag.indicator.hidden = true;
      drag.slot = drag.from;
      drag.edge = 0;
      drag.rolling = false;
      cancelAnimationFrame(drag.frame);
      drag.frame = 0;
      return;
    }
    const rect = viewport.getBoundingClientRect();
    const bodyTop = rect.top + viewport.clientHeight - h.bodyHeight;
    const y = h.virtualTop + (drag.y - bodyTop);
    const count = h.view.rowCount;
    const metrics = h.metrics;
    const index = metrics.indexAt(y);
    let slot = y > metrics.top(index) + metrics.height(index) / 2 ? index + 1 : index;
    slot = Math.max(0, Math.min(count, slot));
    drag.slot = slot;
    const top =
      slot < count
        ? metrics.top(slot)
        : count > 0
          ? metrics.top(count - 1) + metrics.height(count - 1)
          : 0;
    drag.indicator.style.transform = `translateY(${top - h.scrollOffset - 1}px)`;
    // Dropping a row where it already is moves nothing.
    drag.indicator.hidden = slot === drag.from || slot === drag.from + 1;
    const local = drag.y - bodyTop;
    const direction = local < SCROLL_ZONE ? -1 : local > h.bodyHeight - SCROLL_ZONE ? 1 : 0;
    if (direction !== drag.edge) {
      drag.edge = direction;
      drag.edgeY = drag.y;
      drag.edgeSince = performance.now();
      drag.rolling = false;
    } else if (direction !== 0 && !drag.rolling && (drag.y - drag.edgeY) * direction > EDGE_REST) {
      // Still on its way towards the outside: it is crossing the edge, not resting at it.
      drag.edgeY = drag.y;
      drag.edgeSince = performance.now();
    }
    if (direction !== 0 && drag.frame === 0) {
      drag.frame = requestAnimationFrame(() => {
        if (!drag) return;
        drag.frame = 0;
        if (drag.edge === 0) return;
        // Not yet: the pointer may only be crossing the edge on its way out.
        if (!drag.rolling && performance.now() - drag.edgeSince < EDGE_DWELL) {
          updateDrag();
          return;
        }
        drag.rolling = true;
        const before = h.virtualTop;
        // Less than a viewport per frame, exact also where scrolling is scaled.
        if (h.scrollBy(0, drag.edge * Math.max(8, Math.round(h.bodyHeight / 12)))) {
          drag.scrolled += h.virtualTop - before;
          updateDrag();
        }
      });
    }
  }

  function onDragMove(event: PointerEvent): void {
    const h = host as GridHost;
    if (!drag) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.started) {
      if (Math.abs(drag.y - drag.startY) < DRAG_THRESHOLD) return;
      drag.started = true;
      const indicator = document.createElement('div');
      indicator.className = 'row-drop-indicator';
      indicator.setAttribute('part', 'row-drop-indicator');
      indicator.setAttribute('aria-hidden', 'true');
      h.body.appendChild(indicator);
      drag.indicator = indicator;
      h.overlay.setAttribute('data-row-dragging', '');
    }
    event.preventDefault();
    updateDrag();
  }

  function onDragEnd(event: PointerEvent): void {
    if (!drag) return;
    // Where the button was released decides, not where the pointer last moved.
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.started) updateDrag();
    const { from, slot, started, colId, inside } = drag;
    // A release outside the grid, over nothing that takes rows, does nothing: the row stays.
    endDrag(started && inside && slot !== from && slot !== from + 1);
    if (!started) return;
    // The click that ends a drag must not select a row.
    const swallow = (event: Event) => event.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    const to = slot > from ? slot - 1 : slot;
    if (to === from) return;
    if (requestMove(from, to, 'user')) (host as GridHost).setActive(to, colId, true);
  }

  function onDragKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
  }

  // ---------------------------------------------------------------- tooltip

  function hideTip(): void {
    clearTimeout(tipTimer);
    tipTimer = 0;
    if (!tip) return;
    const { el, cell } = tip;
    tip = null;
    document.removeEventListener('keydown', onDocumentKey, true);
    el.remove();
    describedBy(cell, states.get(cell)?.tone ?? null);
  }

  /**
   * Escape takes a tooltip away wherever the focus is: a tooltip that came with the pointer
   * must be dismissable without moving the pointer. The key is not taken from the page; inside
   * the grid, `keydown` below keeps it from the layers after this one.
   */
  function onDocumentKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.ctrlKey || event.metaKey || event.altKey || !tip) return;
    hideTip();
    dismissedBy = event;
    queueMicrotask(() => {
      dismissedBy = null;
    });
  }

  /** The header cell an event came from, when it is one whose text can be cut off. */
  function headerTarget(event: Event): TipTarget | null {
    const h = host as GridHost;
    const start = event.target;
    if (!(start instanceof Element)) return null;
    // Not from a control inside the header cell: a filter input or an open popup.
    if (start.closest('.filter-cell, [part~="popup"]')) return null;
    const cell = start.closest<HTMLElement>('[role="columnheader"]');
    if (!cell || !h.header.contains(cell)) return null;
    return { cell, row: -1, col: null };
  }

  /** The body cell an event came from, when its column has tooltips. */
  function tipTarget(event: Event): TipTarget | null {
    const h = host as GridHost;
    const start = event.target;
    if (!(start instanceof Element)) return null;
    const cell = start.closest<HTMLElement>('[role="gridcell"]');
    if (!cell || !h.body.contains(cell)) return null;
    const id = cell.getAttribute('data-column-id');
    const col = id === null ? undefined : h.column(id);
    if (!col || !col.tooltip) return null;
    const row = cell.parentElement ? h.viewIndexOf(cell.parentElement) : -1;
    if (!(row >= 0) || h.cellElement(row, col.id) !== cell) return null;
    return { cell, row, col };
  }

  /** The text of a cell that does not fit into it, or '' when it fits (or there is none). */
  function cutText(cell: HTMLElement, row: number, col: Col | null): string {
    const h = host as GridHost;
    if (!cell.isConnected) return '';
    if (col === null) {
      // A column header or the header of a column group: its label is what is cut.
      const label = cell.querySelector<HTMLElement>('.header-label, .header-group-label');
      if (!label || label.scrollWidth <= label.clientWidth + 1) return '';
      return (label.textContent ?? '').slice(0, MAX_TOOLTIP_TEXT);
    }
    if (h.cellElement(row, col.id) !== cell) return '';
    const source = h.view.sourceAt(row);
    if (source < 0) return '';
    // Only text that does not fit has a tooltip: it would repeat what is on screen otherwise.
    if (cell.scrollWidth <= cell.clientWidth + 1) return '';
    return h.text(source, col).slice(0, MAX_TOOLTIP_TEXT);
  }

  function showTip(cell: HTMLElement, row: number, col: Col | null): void {
    const h = host as GridHost;
    hideTip();
    const text = cutText(cell, row, col);
    if (!text) return;
    if (!topLayer) {
      // Without the top layer a tooltip inside the cell would be clipped by it.
      cell.title = text;
      return;
    }
    const el = document.createElement('div');
    el.className = 'tooltip';
    el.id = `ae-grid-tip-${instance}-${++tipCount}`;
    el.setAttribute('part', 'tooltip');
    el.setAttribute('role', 'tooltip');
    el.setAttribute('popover', 'manual');
    el.textContent = text;
    // Inside the cell it describes: `role="grid"` may only own rows, and a pointer moving from
    // the cell onto the tooltip stays inside the cell.
    cell.appendChild(el);
    tip = {
      el,
      cell,
      row,
      colId: col ? col.id : '',
      top: h.virtualTop,
      x: h.scrollX,
      header: col === null,
    };
    document.addEventListener('keydown', onDocumentKey, true);
    (el as HTMLElement & { showPopover(): void }).showPopover();
    const rect = cell.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const below = rect.bottom + 4 + box.height <= window.innerHeight;
    const top = below ? rect.bottom + 4 : Math.max(4, rect.top - 4 - box.height);
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - box.width - 4));
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    // What shows the tooltip refers to it, a header like a cell: the tooltip is found from
    // there, and it is not part of the header's name (headers are named by `aria-label`).
    describedBy(cell, states.get(cell)?.tone ?? null);
  }

  function scheduleTip(target: TipTarget): void {
    if (tip && tip.cell === target.cell) return;
    hideTip();
    tipTimer = window.setTimeout(() => {
      tipTimer = 0;
      showTip(target.cell, target.row, target.col);
    }, TOOLTIP_DELAY);
  }

  function onPointerOver(event: PointerEvent): void {
    // A finger has no hover; a long press belongs to range selection.
    if (event.pointerType === 'touch') return;
    const target = tipTarget(event) ?? headerTarget(event);
    if (target) scheduleTip(target);
  }

  function onPointerOut(event: PointerEvent): void {
    const cell = tip
      ? tip.cell
      : (event.target as Element | null)?.closest?.('[role="gridcell"], [role="columnheader"]');
    const next = event.relatedTarget;
    if (cell && next instanceof Node && cell.contains(next)) return;
    // Focus keeps a tooltip open when the pointer leaves.
    if (tip && tip.cell.matches(':focus')) return;
    hideTip();
  }

  function onFocusIn(event: FocusEvent): void {
    const target = tipTarget(event) ?? headerTarget(event);
    if (target && event.target === target.cell) scheduleTip(target);
    else hideTip();
  }

  function onFocusOut(): void {
    hideTip();
  }

  /**
   * A press closes the tooltip. On the tooltip itself that is all it does: the tooltip is inside
   * the cell it belongs to, and a press on it must not sort the column, start a drag of it or
   * make its cell the active one.
   */
  function onPress(event: PointerEvent): void {
    if (!tip) return;
    const onTip = event.composedPath().includes(tip.el);
    hideTip();
    if (!onTip) return;
    event.stopPropagation();
    const swallow = (click: Event): void => {
      click.stopPropagation();
      click.preventDefault();
    };
    const forget = (): void => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', forget, true);
      window.removeEventListener('pointerdown', forget, true);
    };
    const release = (): void => {
      forget();
      // The click of this press, when there is one, comes right after the release.
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', forget, true);
    // A release that never arrived must not take the click of a later press.
    window.addEventListener('pointerdown', forget, true);
  }

  // ---------------------------------------------------------------- the layer

  return {
    name: 'row-features',

    connect(next) {
      host = next;
      next.addCellDecor(decorate);
      next.body.addEventListener('pointerover', onPointerOver);
      next.body.addEventListener('pointerout', onPointerOut);
      next.body.addEventListener('focusin', onFocusIn);
      next.body.addEventListener('focusout', onFocusOut);
      // Headers: the text of a column header or a header group that is cut off.
      next.header.addEventListener('pointerover', onPointerOver);
      next.header.addEventListener('pointerout', onPointerOut);
      next.header.addEventListener('focusin', onFocusIn);
      next.header.addEventListener('focusout', onFocusOut);
      // Before every other listener: the layers before this one may take the press.
      next.body.addEventListener('pointerdown', onPress, true);
      next.header.addEventListener('pointerdown', onPress, true);
    },

    disconnect() {
      endDrag();
      hideTip();
    },

    headerCell(cell, laid) {
      const h = host;
      if (!h || !laid.col.special || laid.col.special === 'select') return;
      // The header text of these columns is a symbol (or empty); the name says what they are.
      cell.setAttribute(
        'aria-label',
        h.msg(laid.col.special === 'rownum' ? 'rowNumberLabel' : 'rowDragLabel'),
      );
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      const h = host;
      if (!h || !active) return false;
      // Escape dismisses the tooltip and nothing else. The listener on the document has
      // closed it already when the key comes from inside the grid: the key is still this one's.
      if (event === dismissedBy) return true;
      if (event.key === 'Escape' && tip && !event.ctrlKey && !event.metaKey && !event.altKey) {
        hideTip();
        return true;
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (!grid().rowDrag || active.row < 0 || h.view.kindAt(active.row) !== ROW_DATA) return false;
      const why = moveBlock();
      if (why) {
        announce(h.msg(why));
        return true;
      }
      const to = active.row + (event.key === 'ArrowDown' ? 1 : -1);
      if (to < 0 || to >= h.view.rowCount) {
        announce(h.msg(to < 0 ? 'rowMoveFirst' : 'rowMoveLast'));
        return true;
      }
      // Focus follows the row when the grid moved it; otherwise it stays where the row still is.
      if (requestMove(active.row, to, 'user')) h.setActive(to, active.col.col.id, true);
      return true;
    },

    pointerdown(event: PointerEvent, hit: CellRef | null) {
      const h = host;
      hideTip();
      if (!h || !hit || hit.row < 0 || hit.col.col.special !== 'rowdrag') return false;
      if (event.button !== 0) return false;
      h.setActive(hit.row, hit.col.col.id, true, false);
      const why = moveBlock();
      if (why) {
        announce(h.msg(why));
        return true;
      }
      endDrag();
      // No text selection and, on touch screens, no scrolling while the handle is dragged.
      event.preventDefault();
      drag = {
        from: hit.row,
        colId: hit.col.col.id,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        started: false,
        slot: hit.row,
        frame: 0,
        indicator: null,
        inside: true,
        edge: 0,
        edgeY: 0,
        edgeSince: 0,
        rolling: false,
        scrolled: 0,
      };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragEnd);
      window.addEventListener('pointercancel', onDragCancel);
      window.addEventListener('keydown', onDragKey, true);
      return true;
    },

    afterPaint() {
      const h = host;
      if (!h) return;
      // Decided again at the next paint: sort, filters and grouping may have changed.
      blocked = null;
      if (drag && drag.started) updateDrag();
      if (tip) {
        const cell = tip.header ? tip.cell : h.cellElement(tip.row, tip.colId);
        if (
          cell !== tip.cell ||
          !cell.isConnected ||
          tip.el.parentNode !== cell ||
          (!tip.header && tip.top !== h.virtualTop) ||
          tip.x !== h.scrollX
        ) {
          hideTip();
        }
      }
    },
  };
}
