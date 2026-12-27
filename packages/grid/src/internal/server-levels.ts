/**
 * Server slice: how the levels of a server view look and answer input.
 *
 * The rows of a server's groups are group rows drawn across the row, with the classes and parts
 * of the group rows the grid lays out itself, so one theme covers both. The rows of a server's
 * tree, and the row groups of its pivot, are ordinary rows whose first cell carries the
 * indentation and the toggle. Both follow the APG treegrid pattern: `aria-level`,
 * `aria-posinset`, `aria-setsize`, `aria-expanded`, and Enter, Space and the horizontal arrows.
 *
 * This module only draws and reads; opening a row is the remote layer's (`toggle`).
 */
import type { AeGridAggregate, AeGridGroupKey, AeGridRowInfo } from '../types.js';
import type { CellRef, Col, GridHost, RenderState } from './contracts.js';
import { ROW_DATA, ROW_SERVER_GROUP, ROW_SERVER_TOTAL } from './contracts.js';
import type { MessageKey } from './messages.js';
import { LOADED } from './server-store.js';
import type { Level, RowMeta, ServerStore } from './server-store.js';
import { fromClass, holdsFocus, pressTracker } from './press.js';
import { markTreeCell, pressedTreeToggle, unmarkTreeCell } from './tree-cell.js';

/** Narrowest the label of a group row gets when aggregates follow it. */
const MIN_LEAD_WIDTH = 160;
const SHARED_VALUE_WIDTH = 120;
const MIN_SHARED_LEAD = 40;
/** The band the total row is shown in: the one the grouping layer uses for its total row. */
const TOTAL_BAND = 'total';
const TOTAL_BAND_ORDER = 100;
const ROW_ATTRIBUTES = ['aria-level', 'aria-posinset', 'aria-setsize', 'aria-expanded'];
const FN_LABEL: Record<string, MessageKey> = {
  sum: 'aggSum',
  avg: 'aggAvg',
  min: 'aggMin',
  max: 'aggMax',
  count: 'aggCount',
  countDistinct: 'aggCountDistinct',
  first: 'aggFirst',
  last: 'aggLast',
};

export interface LevelsContext {
  host: GridHost;
  /** The store on display, or null while rows are local. */
  store(): ServerStore | null;
  /** The column of each group level (or of each row field of a pivot). */
  levelCols(): readonly Col[];
  aggregates(): ReadonlyArray<{ col: Col; fn: AeGridAggregate }>;
  keyText(col: Col | undefined, key: AeGridGroupKey): string;
  /** Open or close a row for the user. False when it could not be done. */
  toggle(level: Level, index: number, expanded: boolean): boolean;
}

export interface LevelsUi {
  paintGroup(cell: HTMLElement, viewIndex: number, state: RenderState): void;
  paintTotal(cell: HTMLElement, viewIndex: number, state: RenderState): void;
  /** Give the rendered rows their treegrid attributes; runs after every paint. */
  decorate(): void;
  keydown(event: KeyboardEvent, active: CellRef): boolean;
  /** `rowIndex`: the view row the press was on, for rows the grid does not hit-test. */
  pointerdown(event: PointerEvent, hit: CellRef | null, rowIndex: number): boolean;
  describeRow(rowIndex: number, format: (value: unknown, col: Col) => string): AeGridRowInfo | null;
  /** Take back everything `decorate` wrote: the rows are plain rows from now on. */
  clear(): void;
}

export function createLevelsUi(ctx: LevelsContext): LevelsUi {
  const h = ctx.host;
  const painted = new WeakMap<HTMLElement, string>();
  const applied = new WeakMap<Element, string>();
  const decorated = new Set<HTMLElement>();
  const treeCells = new Set<HTMLElement>();
  let totalBand: HTMLElement | null = null;
  let bandShown = false;
  let swallowClick = false;
  /** Presses on a toggle that were acted on when the pointer went down. */
  const press = pressTracker();
  let integers: Intl.NumberFormat | null = null;
  let integersLocale = '\u0000';

  function integer(value: number): string {
    const locale = String((h.element as { locale?: string }).locale ?? '');
    if (!integers || locale !== integersLocale) {
      integersLocale = locale;
      try {
        integers = new Intl.NumberFormat(locale || undefined);
      } catch {
        integers = new Intl.NumberFormat();
      }
    }
    return integers.format(value);
  }

  /** Rows whose first cell shows the hierarchy: a server's tree, the row groups of its pivot. */
  function treeRows(s: ServerStore): boolean {
    return s.shape.kind === 'tree' || s.shape.kind === 'pivot';
  }

  /** The column whose cells show the indentation and toggle of such rows: the first data column. */
  function treeColumnId(): string | undefined {
    return h.layout.cols.find((laid) => !laid.col.special)?.col.id;
  }

  function element(tag: string, name: string, text?: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = name;
    el.setAttribute('part', name);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function aggregateText(
    meta: RowMeta,
    col: Col,
    fn: AeGridAggregate,
    format: (value: unknown, col: Col) => string,
  ): string {
    const value = meta.aggregates ? meta.aggregates[col.id] : undefined;
    if (value === null || value === undefined) return '';
    if (fn === 'count' || fn === 'countDistinct') {
      return typeof value === 'number' && Number.isFinite(value) ? integer(value) : '';
    }
    return format(value, col);
  }

  /** Fill the full-width cell of a group row or of the total row. */
  function paintRow(
    cell: HTMLElement,
    viewIndex: number,
    state: RenderState,
    meta: RowMeta,
    label: string,
    token: string,
    toggle: boolean,
  ): void {
    const key = `${viewIndex}|${token}|${state.contentVersion}|${state.layout.version}`;
    if (painted.get(cell) === key && cell.firstChild) return;
    painted.set(cell, key);
    cell.classList.add('group-cell');
    const lead = element('span', 'group-lead');
    if (toggle) {
      const mark = element('span', 'group-toggle');
      mark.setAttribute('aria-hidden', 'true');
      lead.append(mark);
    }
    lead.append(element('span', 'group-label', label));
    if (meta.count >= 0) {
      lead.append(
        element('span', 'group-count', h.msg('groupCount', { count: integer(meta.count) })),
      );
    }
    const children: HTMLElement[] = [lead];
    // Aggregates of pinned columns sit in a holder that sticks to its edge like a pinned cell.
    const pinStart = document.createElement('span');
    pinStart.className = 'group-pin group-pin-start';
    const pinEnd = document.createElement('span');
    pinEnd.className = 'group-pin group-pin-end';
    const layout = state.layout;
    const numbers = layout.cols.find((laid) => laid.col.special === 'rownum');
    const own = numbers ? numbers.x + numbers.width : 0;
    if (numbers) {
      const number = document.createElement('span');
      number.className = 'group-row-number';
      number.style.cssText = `inset-inline-start:${numbers.x}px;width:${numbers.width}px`;
      const name = document.createElement('span');
      name.className = 'visually-hidden';
      name.textContent = h.msg('rowNumberLabel');
      number.append(name, state.specialText(viewIndex, numbers.col));
      pinStart.append(number);
    }
    lead.style.marginInlineStart = own ? `${own}px` : '';
    lead.style.insetInlineStart = own ? `${own}px` : '';
    let firstX = Infinity;
    let firstValue: HTMLElement | null = null;
    let firstEnd = 0;
    const aggregates = ctx.aggregates();
    for (const laid of layout.cols) {
      const spec = aggregates.find((entry) => entry.col.id === laid.col.id);
      if (!spec) continue;
      const x =
        laid.region === 0
          ? laid.x
          : laid.region === 1
            ? layout.leftWidth + laid.x
            : layout.leftWidth + layout.centerWidth + laid.x;
      const value = element('span', 'group-value');
      if (x < firstX) {
        firstX = x;
        firstValue = value;
        firstEnd = x + laid.width;
      }
      value.setAttribute('data-column-id', laid.col.id);
      value.style.cssText =
        laid.region === 2
          ? `inset-inline-end:${layout.rightWidth - laid.x - laid.width}px;width:${laid.width}px;text-align:${laid.col.align}`
          : `inset-inline-start:${x}px;width:${laid.width}px;text-align:${laid.col.align}`;
      // Screen readers hear which column and function a number belongs to.
      const name = document.createElement('span');
      name.className = 'visually-hidden';
      name.textContent = h.msg('aggregateLabel', {
        column: laid.col.header,
        aggregate: h.msg(FN_LABEL[spec.fn]),
      });
      value.append(name, aggregateText(meta, laid.col, spec.fn, h.format));
      if (laid.region === 0) pinStart.append(value);
      else if (laid.region === 2) pinEnd.append(value);
      else children.push(value);
    }
    if (pinStart.firstChild) children.unshift(pinStart);
    if (pinEnd.firstChild) children.push(pinEnd);
    // The label never covers a value: where the first value's column starts under the label,
    // the value keeps the end of the column and the label is cut short in front of it.
    let leadWidth = firstX === Infinity ? Infinity : Math.max(MIN_LEAD_WIDTH + own, firstX);
    if (firstValue && firstX < leadWidth) {
      const room = Math.min(SHARED_VALUE_WIDTH, Math.max(0, (firstEnd - firstX) * 0.6));
      leadWidth = Math.max(MIN_SHARED_LEAD + own, firstEnd - room);
      const style = (firstValue as HTMLElement).style;
      style.paddingInlineStart = `${Math.max(0, leadWidth - firstX)}px`;
      style.textAlign = 'end';
    }
    lead.style.maxWidth =
      leadWidth === Infinity ? (own ? `calc(100% - ${own}px)` : '') : `${leadWidth - own}px`;
    cell.replaceChildren(...children);
  }

  function groupLabel(level: Level, meta: RowMeta): string {
    const col = ctx.levelCols()[level.depth];
    return h.msg('groupLabel', {
      column: col ? col.header : '',
      value: ctx.keyText(col, meta.key),
    });
  }

  function paintGroup(cell: HTMLElement, viewIndex: number, state: RenderState): void {
    const s = ctx.store();
    if (!s || !s.locate(viewIndex)) return;
    const level = s.locLevel;
    const index = s.locIndex;
    const meta = s.metaAt(level, index);
    if (!meta) return;
    paintRow(cell, viewIndex, state, meta, groupLabel(level, meta), `${level.slot}|${index}`, true);
  }

  function paintTotal(cell: HTMLElement, viewIndex: number, state: RenderState): void {
    const s = ctx.store();
    if (!s || !s.total || viewIndex !== s.totalIndex) return;
    paintRow(cell, viewIndex, state, s.total, h.msg('total'), 'total', false);
  }

  function undecorate(row: HTMLElement): void {
    for (const name of ROW_ATTRIBUTES) row.removeAttribute(name);
    row.classList.remove('group-row', 'total-row');
    row.setAttribute('part', 'row');
    row.style.removeProperty('--_level');
    applied.delete(row);
  }

  function clearTreeCells(keep: Set<HTMLElement> | null): void {
    for (const cell of treeCells) {
      if (keep && keep.has(cell)) continue;
      unmarkTreeCell(cell);
      treeCells.delete(cell);
    }
  }

  /** Show the total row in its band below the scrolling rows, or stop doing so. */
  function syncBand(pin: number): void {
    if (pin >= 0 && !totalBand) totalBand = h.band('bottom', TOTAL_BAND, TOTAL_BAND_ORDER);
    if (pin < 0 && !bandShown) return;
    bandShown = pin >= 0;
    if (totalBand) {
      // An empty row group would be an ARIA error.
      totalBand.hidden = pin < 0;
      h.setBand(TOTAL_BAND, pin < 0 ? 0 : (h.metrics.whole ?? h.metrics).height(pin), 0);
    }
    h.setBandRow(TOTAL_BAND, pin);
  }

  function decorate(): void {
    const s = ctx.store();
    if (!s || !s.view.serverLevels) {
      // The rows are local, or a flat result. What this module marked was cleared when that
      // began (`clear`), before the layer that marks local groups painted.
      syncBand(-1);
      return;
    }
    const shape = s.shape;
    const tree = treeRows(s);
    const hierarchical = tree || shape.depth > 0;
    const role = h.element.getAttribute('role');
    const wanted = hierarchical ? 'treegrid' : 'grid';
    if ((role === 'grid' || role === 'treegrid') && role !== wanted) {
      h.element.setAttribute('role', wanted);
    }
    const pin = s.totalIndex;
    syncBand(pin);
    const treeColumn = tree ? treeColumnId() : undefined;
    const seen = new Set<HTMLElement>();
    const rendered = totalBand ? [...h.body.children, ...totalBand.children] : h.body.children;
    for (const child of rendered) {
      if (child.getAttribute('role') !== 'row') continue;
      const row = child as HTMLElement;
      const i = h.viewIndexOf(row);
      if (i < 0) continue;
      let signature = 'plain';
      let kind = ROW_DATA;
      if (i === pin) {
        kind = ROW_SERVER_TOTAL;
        signature = 'total';
      } else if (hierarchical && s.locate(i)) {
        const level = s.locLevel;
        const index = s.locIndex;
        const loaded = s.stateAt(level, index) === LOADED;
        const meta = loaded ? s.metaAt(level, index) : null;
        const set = level.known ? level.count : -1;
        const opens = meta !== null && meta.kids !== 0 && s.canHold(level);
        const state = !opens ? 'leaf' : level.open.has(index) ? '1' : '0';
        if (loaded && s.groupLevel(level)) {
          kind = ROW_SERVER_GROUP;
          signature = `group|${level.depth}|${index + 1}|${set}|${state}`;
        } else if (tree) {
          signature = `tree|${level.depth}|${index + 1}|${set}|${state}`;
          const cell = treeColumn === undefined ? null : h.cellElement(i, treeColumn);
          if (cell) {
            // The renderer resets a cell's classes whenever it lays it out: checked every paint.
            markTreeCell(cell, state === 'leaf' ? 'leaf' : state === '1' ? 'open' : 'closed');
            seen.add(cell);
          }
        } else {
          signature = `data|${level.depth}|${index + 1}|${set}`;
        }
      }
      if (applied.get(row) === signature) continue;
      applied.set(row, signature);
      decorated.add(row);
      const parts = signature.split('|');
      row.classList.toggle('group-row', kind === ROW_SERVER_GROUP);
      row.classList.toggle('total-row', kind === ROW_SERVER_TOTAL);
      row.setAttribute(
        'part',
        kind === ROW_SERVER_GROUP
          ? 'row group-row'
          : kind === ROW_SERVER_TOTAL
            ? 'row total-row'
            : 'row',
      );
      if (parts.length < 4) {
        for (const name of ROW_ATTRIBUTES) row.removeAttribute(name);
        row.style.removeProperty('--_level');
        continue;
      }
      row.setAttribute('aria-level', String(Number(parts[1]) + 1));
      row.setAttribute('aria-posinset', parts[2]);
      row.setAttribute('aria-setsize', parts[3]);
      if (parts[4] === '1' || parts[4] === '0') {
        row.setAttribute('aria-expanded', parts[4] === '1' ? 'true' : 'false');
      } else {
        row.removeAttribute('aria-expanded');
      }
      if (parts[0] === 'data') row.style.removeProperty('--_level');
      else row.style.setProperty('--_level', parts[1]);
    }
    clearTreeCells(seen);
    for (const cell of seen) treeCells.add(cell);
  }

  /** The view index of the row a level hangs on, or -1. */
  function parentRow(s: ServerStore, level: Level): number {
    return level.parent ? s.viewIndexAt(level.parent, level.at) : -1;
  }

  function keydown(event: KeyboardEvent, active: CellRef): boolean {
    const s = ctx.store();
    if (!s || !s.view.serverLevels || !s.locate(active.row)) return false;
    const level = s.locLevel;
    const index = s.locIndex;
    const colId = active.col.col.id;
    const rtl = getComputedStyle(h.element).direction === 'rtl';
    const forward = event.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
    const backward = event.key === (rtl ? 'ArrowRight' : 'ArrowLeft');
    const loaded = s.stateAt(level, index) === LOADED;
    const meta = loaded ? s.metaAt(level, index) : null;
    const opens = meta !== null && meta.kids !== 0 && s.canHold(level);
    const open = level.open.has(index);
    const up = parentRow(s, level);
    if (treeRows(s)) {
      // Such a row has cells: its toggle lives in the first one, the other cells navigate.
      if (colId !== treeColumnId()) return false;
      if (event.key === 'Enter' || event.key === ' ') {
        const selects =
          s.shape.kind === 'tree' &&
          (h.element as { selectionMode?: string }).selectionMode !== 'none';
        if (!opens || (event.key === ' ' && selects)) return false;
        ctx.toggle(level, index, !open);
        return true;
      }
      if (forward && opens && !open) {
        ctx.toggle(level, index, true);
        return true;
      }
      if (backward && opens && open) {
        ctx.toggle(level, index, false);
        return true;
      }
      if (backward && active.col.index === 0 && up >= 0) {
        h.setActive(up, colId, true);
        return true;
      }
      return false;
    }
    if (!(loaded && s.groupLevel(level))) {
      // A row inside a group: from its first cell, the backward arrow goes up to the group.
      if (!backward || active.col.index !== 0 || up < 0) return false;
      h.setActive(up, colId, true);
      return true;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (opens) ctx.toggle(level, index, !open);
      return true;
    }
    if (forward) {
      if (!open) {
        if (opens) ctx.toggle(level, index, true);
      } else if (active.row + 1 < h.view.rowCount) h.setActive(active.row + 1, colId, true);
      return true;
    }
    if (backward) {
      if (open) ctx.toggle(level, index, false);
      else if (up >= 0) h.setActive(up, colId, true);
      return true;
    }
    return false;
  }

  function onToggle(event: Event): boolean {
    return fromClass(event, 'group-toggle');
  }

  function pointerdown(event: PointerEvent, hit: CellRef | null, rowIndex: number): boolean {
    const s = ctx.store();
    swallowClick = false;
    press.begin();
    if (!s || !s.view.serverLevels) return false;
    if (treeRows(s)) {
      // A press on the toggle in front of the text of the first cell.
      if (!hit || hit.row < 0 || hit.col.col.id !== treeColumnId()) return false;
      const cell = h.cellElement(hit.row, hit.col.col.id);
      if (!cell || !s.locate(hit.row)) return false;
      const level = s.locLevel;
      const index = s.locIndex;
      const meta = s.metaAt(level, index);
      if (!meta || meta.kids === 0 || !s.canHold(level)) return false;
      if (!pressedTreeToggle(cell, event)) return false;
      h.setActive(hit.row, hit.col.col.id, true);
      swallowClick = true;
      window.addEventListener('pointerup', () => setTimeout(() => (swallowClick = false), 0), {
        once: true,
      });
      press.acted();
      ctx.toggle(level, index, !level.open.has(index));
      return true;
    }
    if (hit || rowIndex < 0 || rowIndex >= h.view.rowCount) return false;
    const kind = h.view.kindAt(rowIndex);
    if (kind !== ROW_SERVER_GROUP && kind !== ROW_SERVER_TOTAL) return false;
    const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
    if (colId === undefined) return false;
    h.setActive(rowIndex, colId, true);
    if (kind === ROW_SERVER_GROUP && onToggle(event) && s.locate(rowIndex)) {
      const level = s.locLevel;
      const index = s.locIndex;
      press.acted();
      ctx.toggle(level, index, !level.open.has(index));
    }
    return true;
  }

  /** A click on the toggle of a tree row or a group row, without a press before it. */
  function clickToggle(event: MouseEvent): void {
    const s = ctx.store();
    if (!s || !s.view.serverLevels || event.button !== 0) return;
    const i = rowIndexOf(event);
    if (i < 0 || i >= h.view.rowCount) return;
    if (treeRows(s)) {
      if (!fromClass(event, 'tree-toggle')) return;
      const colId = treeColumnId();
      if (colId === undefined || !s.locate(i)) return;
      const level = s.locLevel;
      const index = s.locIndex;
      const meta = s.metaAt(level, index);
      if (!meta || meta.kids === 0 || !s.canHold(level)) return;
      // Like the click of a press on the toggle: it selects no row and edits no cell.
      event.stopPropagation();
      h.setActive(i, colId, holdsFocus(h.body));
      ctx.toggle(level, index, !level.open.has(index));
      return;
    }
    if (h.view.kindAt(i) !== ROW_SERVER_GROUP || !onToggle(event) || !s.locate(i)) return;
    const level = s.locLevel;
    const index = s.locIndex;
    const colId = h.active?.col.col.id ?? h.layout.cols[0]?.col.id;
    if (colId !== undefined) h.setActive(i, colId, holdsFocus(h.body));
    ctx.toggle(level, index, !level.open.has(index));
  }

  function rowIndexOf(event: Event): number {
    for (const target of event.composedPath()) {
      if (target === h.body) break;
      if (target instanceof HTMLElement && target.getAttribute('role') === 'row') {
        return h.viewIndexOf(target);
      }
    }
    return -1;
  }

  // A double click anywhere on a group row opens or closes it, like on the grid's own groups.
  h.body.addEventListener('dblclick', (event) => {
    const s = ctx.store();
    if (!s || !s.view.serverLevels || onToggle(event)) return;
    const i = rowIndexOf(event);
    if (i < 0 || h.view.kindAt(i) !== ROW_SERVER_GROUP || !s.locate(i)) return;
    const level = s.locLevel;
    const index = s.locIndex;
    ctx.toggle(level, index, !level.open.has(index));
  });
  h.body.addEventListener(
    'click',
    (event) => {
      const ended = press.ends();
      if (swallowClick) {
        // The click that ends a press on a tree toggle must not select the row.
        swallowClick = false;
        event.stopPropagation();
        return;
      }
      // A click that no press came before (`click()`, assistive technology) opens or closes
      // the row like a press does; which control it is on follows from its target.
      if (!ended) clickToggle(event);
    },
    true,
  );

  function describeRow(
    rowIndex: number,
    format: (value: unknown, col: Col) => string,
  ): AeGridRowInfo | null {
    const s = ctx.store();
    if (!s || !s.view.serverLevels) return null;
    const aggregatesOf = (meta: RowMeta): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const spec of ctx.aggregates()) {
        out[spec.col.id] = meta.aggregates ? (meta.aggregates[spec.col.id] ?? null) : null;
      }
      return out;
    };
    if (s.total && rowIndex === s.totalIndex) {
      return {
        kind: 'total',
        rowId: null,
        data: null,
        count: Math.max(0, s.total.count),
        aggregates: aggregatesOf(s.total),
      };
    }
    if (!s.locate(rowIndex)) return null;
    const level = s.locLevel;
    const index = s.locIndex;
    const meta = s.metaAt(level, index);
    if (!meta || !s.groupLevel(level)) return null;
    const col = ctx.levelCols()[level.depth];
    const key = meta.key;
    return {
      kind: 'group',
      rowId: null,
      data: null,
      group: {
        column: col ? col.id : '',
        key,
        path: [...level.path, key],
        text:
          key === null
            ? h.msg('groupEmpty')
            : key === ''
              ? h.msg('groupEmptyText')
              : col
                ? format(key, col)
                : String(key),
        level: level.depth,
        count: meta.count,
        childCount: meta.kids,
        expanded: level.open.has(index),
        aggregates: aggregatesOf(meta),
      },
    };
  }

  function clear(): void {
    for (const row of decorated) undecorate(row);
    decorated.clear();
    clearTreeCells(null);
    const role = h.element.getAttribute('role');
    if (role === 'treegrid') h.element.setAttribute('role', 'grid');
  }

  return { paintGroup, paintTotal, decorate, keydown, pointerdown, describeRow, clear };
}
