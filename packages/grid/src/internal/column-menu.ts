/**
 * Column menus slice: the header menu, the filter panel and filter row, column reordering by
 * pointer and keyboard, and the column chooser. Everything here changes the grid only through
 * `GridHost.setSort`, `setFilters`, `setGroup` and `setColumnState`, so events and `grid.view` stay the single
 * record of what happened. See INTERNALS.md, "Column menus".
 */
import type { MessageKey } from './messages.js';
import type {
  AeGridAggregate,
  AeGridChangeSource,
  AeGridFilter,
  AeGridFilters,
  AeGridGroupItem,
  AeGridSortItem,
  AeGridTree,
} from '../types.js';
import { announce } from './announce.js';
import { setCellDescribedBy } from './cell-attrs.js';
import { createCheckList } from './check-list.js';
import type { CheckItem } from './check-list.js';
import {
  autoSizeColumns,
  moveColumnBeside,
  resetColumnState,
  setColumnPinned,
  setColumnsHidden,
} from './column-ops.js';
import type { CellRef, Col, GridHost, GridLayer, LaidCol, RenderWindow } from './contracts.js';
import { REGION_CENTER, REGION_LEFT } from './contracts.js';
import { customFilterPanel } from './component-parts.js';
import { buildFilterPanel, describeFilter, MAX_SET_FILTER_VALUES } from './filter-panel.js';
import type { FilterPanel } from './filter-panel.js';
import { createFilterCell } from './filter-row.js';
import type { FilterCell, FilterCellHandover } from './filter-row.js';
import { buildMenu } from './menu.js';
import type { MenuItems } from './menu.js';
import { h, openPopup } from './popup.js';
import type { Popup } from './popup.js';

/** What the element's public methods reach of this layer. */
export interface ColumnUi {
  openMenu(columnId: string): void;
  openFilter(columnId: string): void;
  openChooser(): void;
  close(): void;
  autoSize(columnIds: string[] | undefined, source: AeGridChangeSource): void;
}

const registry = new WeakMap<HTMLElement, ColumnUi>();

/** The column UI of a grid element, once the grid has rendered. */
export function columnUi(element: HTMLElement): ColumnUi | undefined {
  return registry.get(element);
}

/** Aggregates slice: what the "Aggregate" submenu of a column menu offers. */
const AGGREGATE_CHOICES: ReadonlyArray<{ fn: AeGridAggregate | null; label: MessageKey }> = [
  { fn: 'sum', label: 'menuAggSum' },
  { fn: 'avg', label: 'menuAggAvg' },
  { fn: 'min', label: 'menuAggMin' },
  { fn: 'max', label: 'menuAggMax' },
  { fn: 'count', label: 'menuAggCount' },
  { fn: 'countDistinct', label: 'menuAggCountDistinct' },
  { fn: null, label: 'menuAggNone' },
];

/** The public properties of the element this layer reads. */
interface GridElement extends HTMLElement {
  filterRow: boolean;
  headerHeight: number;
  locale: string;
  sort: AeGridSortItem[];
  filters: AeGridFilters;
  group: AeGridGroupItem[];
  tree: AeGridTree | null;
  /** Pivot slice */
  pivot: object | null;
  /** Aggregates slice */
  grandTotal: boolean;
  readonly scrollElement: HTMLElement | null;
}

interface HeaderParts {
  cell: HTMLElement;
  col: Col;
  button: HTMLElement;
  indicator: HTMLElement;
  filter: FilterCell | null;
  /** JSON of the filter the header currently shows. */
  filterKey: string | null;
  /** Focus and typing to carry on from the filter control of the cell this one replaced. */
  resume: FilterCellHandover | null;
}

interface OpenPopup {
  kind: 'menu' | 'filter' | 'chooser';
  columnId: string | null;
  popup: Popup;
  panel: FilterPanel | null;
}

interface Drag {
  id: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  started: boolean;
  ghost: HTMLElement | null;
  indicator: HTMLElement | null;
  target: { id: string; after: boolean } | null;
  scroll: number;
  frame: number;
  /** Touch and pointer slice: a finger drags only after a long press; its timer, 0 for a mouse. */
  hold: number;
  touch: boolean;
  /** The pointer moved after the drag started. */
  moved: boolean;
}

interface ChooserItem extends CheckItem {
  id: string;
  /** Column groups slice: for a group heading, the columns under it (in this run of the group). */
  columns?: string[];
}

const DRAG_THRESHOLD = 6;
/** Touch and pointer slice: how long a finger rests on a header before it drags the column (ms). */
const TOUCH_HOLD = 450;
/** Movement that makes a touch a pan instead (px). */
const TOUCH_SLOP = 10;
const SCROLL_ZONE = 40;
const SCROLL_STEP = 16;
const MIN_FILTER_ROW_HEIGHT = 28;
const MAX_FILTER_ROW_HEIGHT = 40;
let instances = 0;

export function columnMenuLayer(): GridLayer {
  let host: GridHost;
  let grid: GridElement;
  const instance = ++instances;
  const headers = new Map<string, HeaderParts>();
  const descriptions = new Map<string, HTMLElement>();
  let descriptionHost: HTMLElement | null = null;
  let descriptionCount = 0;
  let current: OpenPopup | null = null;
  let closed: { kind: string; columnId: string | null; at: number } | null = null;
  let lastWindow: RenderWindow = { firstRow: -1, lastRow: -1, firstCol: 0, lastCol: -1 };
  let filterRow = false;
  let headerExtra = 0;
  let dirty = true;
  let drag: Drag | null = null;

  const isRtl = () => getComputedStyle(grid).direction === 'rtl';
  const nameOf = (col: Col) => col.header || col.id;

  // ------------------------------------------------------------ popups

  const closeCurrent = (restoreFocus: boolean) => {
    if (current) current.popup.close(restoreFocus);
  };

  /** Focus a header cell: this column's, or the nearest one left when it is gone. */
  const focusHeader = (columnId: string | null, fallbackIndex = 0) => {
    const layout = host.layout;
    let laid = columnId === null ? undefined : layout.byId.get(columnId);
    if (!laid && columnId === null) {
      const active = host.active;
      if (active) {
        host.setActive(active.row, active.col.col.id, true);
        return;
      }
    }
    if (!laid) laid = layout.cols[Math.min(fallbackIndex, layout.cols.length - 1)];
    if (laid) host.setActive(-1, laid.col.id, true);
  };

  /** Make a column's header the active cell, so it stays rendered, and return its element. */
  const headerCellFor = (columnId: string): HTMLElement | null => {
    const active = host.active;
    if (!active || active.row !== -1 || active.col.col.id !== columnId) {
      host.setActive(-1, columnId, false);
    }
    return host.cellElement(-1, columnId);
  };

  const show = (
    kind: OpenPopup['kind'],
    columnId: string | null,
    hostCell: HTMLElement,
    label: string,
    content: HTMLElement,
    anchor: () => DOMRect | null,
    panel: FilterPanel | null,
  ): OpenPopup => {
    const button = () => (columnId === null ? undefined : headers.get(columnId)?.button);
    const opened: OpenPopup = {
      kind,
      columnId,
      panel,
      popup: openPopup({
        hostCell,
        anchor,
        role: kind === 'menu' ? 'menu' : 'dialog',
        label,
        part: kind === 'menu' ? 'menu' : kind === 'filter' ? 'filter-popup' : 'chooser-popup',
        content,
        rtl: isRtl(),
        onClose: (restoreFocus) => {
          panel?.flush();
          panel?.release?.();
          if (current === opened) current = null;
          closed = { kind, columnId, at: performance.now() };
          if (kind === 'menu') button()?.setAttribute('aria-expanded', 'false');
          if (restoreFocus) focusHeader(columnId);
        },
      }),
    };
    current = opened;
    if (kind === 'menu') button()?.setAttribute('aria-expanded', 'true');
    return opened;
  };

  /** Rectangle of a header's menu button, or of the header cell, while it is rendered. */
  const anchorOf = (columnId: string, whole: boolean) => (): DOMRect | null => {
    const parts = headers.get(columnId);
    if (!parts || !parts.cell.isConnected) return null;
    return (whole ? parts.cell : parts.button).getBoundingClientRect();
  };

  // ------------------------------------------------------------ menu

  const menuItems = (col: Col): MenuItems => {
    const state = host.columnState();
    const sort = grid.sort.find((item) => item.column === col.id);
    const pin = state.pinned.left.includes(col.id)
      ? 'left'
      : state.pinned.right.includes(col.id)
        ? 'right'
        : null;
    const items: Array<MenuItems[number]> = [];
    if (col.sortable) {
      items.push(
        {
          id: 'sort-asc',
          label: host.msg('menuSortAscending'),
          checked: sort?.direction === 'asc',
        },
        {
          id: 'sort-desc',
          label: host.msg('menuSortDescending'),
          checked: sort?.direction === 'desc',
        },
        { id: 'sort-clear', label: host.msg('menuClearSort'), disabled: !sort },
        null,
      );
    }
    if (col.filterable) {
      items.push(
        { id: 'filter', label: host.msg('menuFilter'), opensDialog: true },
        { id: 'filter-clear', label: host.msg('menuClearFilter'), disabled: !grid.filters[col.id] },
        null,
      );
    }
    items.push(
      { id: 'pin-left', label: host.msg('menuPinLeft'), checked: pin === 'left' },
      { id: 'pin-right', label: host.msg('menuPinRight'), checked: pin === 'right' },
      { id: 'unpin', label: host.msg('menuUnpin'), disabled: !pin },
      null,
    );
    // Grouping: tree data has its own hierarchy, so the item is left out there. Pivot slice: so
    // do the rows of a pivot.
    if (!grid.tree && !grid.pivot) {
      const grouped = grid.group.some((item) => item.column === col.id);
      items.push({ id: 'group', label: host.msg(grouped ? 'menuUngroup' : 'menuGroup') }, null);
    }
    // Aggregates slice: what the column shows in group rows, the total row and tree parents.
    if (!grid.pivot && (grid.tree || grid.grandTotal || grid.group.length > 0)) {
      const numeric = col.type === 'number' || col.type === 'boolean';
      items.push(
        {
          id: 'aggregate',
          label: host.msg('menuAggregate'),
          items: AGGREGATE_CHOICES.filter(
            (choice) => numeric || (choice.fn !== 'sum' && choice.fn !== 'avg'),
          ).map((choice) => ({
            id: `aggregate:${choice.fn ?? 'none'}`,
            label: host.msg(choice.label),
            checked: col.aggregate === choice.fn,
            radio: true,
          })),
        },
        null,
      );
    }
    items.push(
      { id: 'autosize', label: host.msg('menuAutoSize'), disabled: !col.resizable },
      { id: 'autosize-all', label: host.msg('menuAutoSizeAll') },
      null,
      {
        id: 'hide',
        label: host.msg('menuHide'),
        disabled: state.columnOrder.length - state.hidden.length <= 1,
      },
      { id: 'choose', label: host.msg('menuChoose'), opensDialog: true },
      { id: 'reset', label: host.msg('menuReset') },
    );
    return items;
  };

  const setSortOf = (col: Col, direction: 'asc' | 'desc' | null) => {
    const sort = grid.sort;
    const at = sort.findIndex((item) => item.column === col.id);
    let next: AeGridSortItem[];
    if (direction === null || (at >= 0 && sort[at].direction === direction)) {
      // Clear, or the checked direction chosen again.
      next = sort.filter((item) => item.column !== col.id);
    } else if (at >= 0) {
      // Part of a multi-column sort: change this key in place.
      next = sort.map((item) => (item.column === col.id ? { ...item, direction } : item));
    } else {
      next = [{ column: col.id, direction }];
    }
    host.setSort(next, 'user');
  };

  const setFilter = (columnId: string, filter: AeGridFilter | null) => {
    const next = grid.filters;
    if (filter) next[columnId] = filter;
    else delete next[columnId];
    host.setFilters(next, 'user');
    dirty = true;
  };

  const runMenuItem = (col: Col, id: string) => {
    if (id === 'filter') {
      openFilter(col.id);
      return;
    }
    if (id === 'choose') {
      openChooser(col.id);
      return;
    }
    const index = host.layout.byId.get(col.id)?.index ?? 0;
    closeCurrent(false);
    const name = nameOf(col);
    // Aggregates slice
    const choice = AGGREGATE_CHOICES.find((item) => id === `aggregate:${item.fn ?? 'none'}`);
    if (choice) {
      host.setAggregate(col.id, choice.fn, 'user');
      announce(
        choice.fn
          ? host.msg('aggregateChosen', {
              column: name,
              aggregate: host.msg(
                `agg${choice.fn[0].toUpperCase()}${choice.fn.slice(1)}` as MessageKey,
              ),
            })
          : host.msg('aggregateNone', { column: name }),
      );
    }
    switch (id) {
      case 'sort-asc':
        setSortOf(col, 'asc');
        break;
      case 'sort-desc':
        setSortOf(col, 'desc');
        break;
      case 'sort-clear':
        setSortOf(col, null);
        break;
      case 'filter-clear':
        setFilter(col.id, null);
        break;
      case 'group': {
        // Added as the innermost level; the other levels keep their settings.
        const group = grid.group;
        const grouped = group.some((item) => item.column === col.id);
        host.setGroup(
          grouped ? group.filter((item) => item.column !== col.id) : [...group, { column: col.id }],
          'user',
        );
        announce(host.msg(grouped ? 'ungroupedBy' : 'groupedBy', { column: name }));
        break;
      }
      case 'pin-left':
      case 'pin-right': {
        const side = id === 'pin-left' ? 'left' : 'right';
        const pinned = host.columnState().pinned[side].includes(col.id);
        if (setColumnPinned(host, col.id, pinned ? null : side, 'user')) {
          announce(
            host.msg(
              pinned
                ? 'columnUnpinned'
                : side === 'left'
                  ? 'columnPinnedLeft'
                  : 'columnPinnedRight',
              { column: name },
            ),
          );
        }
        break;
      }
      case 'unpin':
        if (setColumnPinned(host, col.id, null, 'user')) {
          announce(host.msg('columnUnpinned', { column: name }));
        }
        break;
      case 'autosize':
        autoSizeColumns(host, [col.id], lastWindow, 'user');
        break;
      case 'autosize-all':
        autoSizeColumns(host, undefined, lastWindow, 'user');
        break;
      case 'hide':
        if (setColumnsHidden(host, [col.id], true, 'user').length) {
          announce(host.msg('columnHidden', { column: name }));
        }
        break;
      case 'reset':
        if (resetColumnState(host, 'user')) announce(host.msg('columnsReset'));
        break;
    }
    focusHeader(col.id, index);
  };

  const openMenu = (columnId: unknown, point?: { x: number; y: number }) => {
    const col = typeof columnId === 'string' ? host.layout.byId.get(columnId)?.col : undefined;
    if (!col || col.special) return;
    closeCurrent(false);
    const cell = headerCellFor(col.id);
    if (!cell) return;
    const menu = buildMenu(
      menuItems(col),
      (id) => runMenuItem(col, id),
      () => closeCurrent(true),
    );
    show(
      'menu',
      col.id,
      cell,
      host.msg('columnMenuLabel', { column: nameOf(col) }),
      menu.el,
      point ? () => new DOMRect(point.x, point.y, 0, 0) : anchorOf(col.id, false),
      null,
    );
    menu.focusFirst();
  };

  // ------------------------------------------------------------ filter panel

  function openFilter(columnId: unknown): void {
    const col = typeof columnId === 'string' ? host.layout.byId.get(columnId)?.col : undefined;
    if (!col || col.special || !col.filterable) return;
    closeCurrent(false);
    const cell = headerCellFor(col.id);
    if (!cell) return;
    const panel = buildFilterPanel({
      col,
      current: grid.filters[col.id],
      apply: (filter) => setFilter(col.id, filter),
      distinct: (request) => host.distinct(col, MAX_SET_FILTER_VALUES, request),
      labelOf: (sourceIndex) => host.text(sourceIndex, col),
      locale: grid.locale || undefined,
      msg: host.msg,
      close: () => closeCurrent(true),
      resized: () => current?.popup.reposition(),
      custom: (options) => customFilterPanel(host, options),
    });
    show(
      'filter',
      col.id,
      cell,
      host.msg('filterTitle', { column: nameOf(col) }),
      panel.el,
      anchorOf(col.id, true),
      panel,
    );
    panel.focus();
  }

  // ------------------------------------------------------------ column chooser

  function openChooser(fromColumnId?: string): void {
    closeCurrent(false);
    let cell: HTMLElement | null = null;
    if (fromColumnId !== undefined) cell = headerCellFor(fromColumnId);
    if (!cell) {
      const active = host.active;
      if (active && active.row === -1) cell = host.cellElement(-1, active.col.col.id);
    }
    if (!cell) cell = anyHeaderCell(null);
    if (!cell) return;

    const el = h('div', 'column-chooser', { part: 'column-chooser' });
    const search = h('input', 'popup-input', {
      part: 'popup-input',
      type: 'search',
      placeholder: host.msg('chooserSearch'),
      'aria-label': host.msg('chooserSearch'),
    });
    const showAll = h('input', '', { type: 'checkbox' });
    const showAllLabel = h('span', '', undefined, host.msg('chooserShowAll'));
    const showAllField = h('label', 'popup-check');
    showAllField.append(showAll, showAllLabel);
    const note = h('div', 'popup-note', { part: 'popup-note' });
    const close = h(
      'button',
      'popup-button',
      { part: 'popup-button', type: 'button' },
      host.msg('close'),
    );
    const actions = h('div', 'popup-actions');
    actions.appendChild(close);

    const all: ChooserItem[] = [];
    // Column groups slice: the list shows the hierarchy. Columns are listed in column order;
    // where a group starts (or starts again after other columns), a heading for it comes first.
    const tree: ChooserItem[] = [];
    const open: ChooserItem[] = [];
    let previous: readonly { id: string }[] = [];
    let headings = 0;
    for (const id of host.columnState().columnOrder) {
      const col = host.column(id);
      if (!col) continue;
      const path = host.columnGroupPath(id);
      let same = 0;
      while (same < path.length && same < previous.length && path[same].id === previous[same].id) {
        same++;
      }
      open.length = same;
      for (let level = same; level < path.length; level++) {
        const heading: ChooserItem = {
          id: `ae-grid:group:${++headings}`,
          label: path[level].header,
          detail: host.msg('chooserGroup'),
          checked: true,
          level,
          columns: [],
        };
        open.push(heading);
        tree.push(heading);
      }
      for (const heading of open) heading.columns?.push(id);
      previous = path;
      const item: ChooserItem = { id, label: nameOf(col), checked: true, level: path.length };
      all.push(item);
      tree.push(item);
    }
    let visible: ChooserItem[] = all;
    const syncState = () => {
      const hidden = new Set(host.columnState().hidden);
      for (const item of all) item.checked = !hidden.has(item.id);
      for (const heading of tree) {
        if (!heading.columns) continue;
        const shown = heading.columns.filter((id) => !hidden.has(id)).length;
        heading.checked = shown === heading.columns.length;
        heading.mixed = shown > 0 && !heading.checked;
      }
      const checked = visible.filter((item) => item.checked).length;
      showAll.checked = visible.length > 0 && checked === visible.length;
      showAll.indeterminate = checked > 0 && checked < visible.length;
      showAll.disabled = visible.length === 0;
      note.textContent = host.msg('chooserCount', {
        count: all.length - hidden.size,
        total: all.length,
      });
    };
    const change = (items: readonly ChooserItem[], checked: boolean) => {
      const ids = new Set<string>();
      for (const item of items) for (const id of item.columns ?? [item.id]) ids.add(id);
      const changed = setColumnsHidden(host, [...ids], !checked, 'user');
      syncState();
      if (changed.length === 1) {
        const item = all.find((entry) => entry.id === changed[0]);
        announce(
          host.msg(checked ? 'columnShown' : 'columnHidden', {
            column: item ? item.label : changed[0],
          }),
        );
      } else if (changed.length > 1) {
        announce(host.msg(checked ? 'columnsShown' : 'columnsHidden', { count: changed.length }));
      } else if (!checked) {
        announce(host.msg('lastColumn'));
      }
    };
    const list = createCheckList<ChooserItem>(host.msg('chooserTitle'), change);
    const showVisible = () => {
      const needle = search.value.trim().toLowerCase();
      visible = needle ? all.filter((item) => item.label.toLowerCase().includes(needle)) : all;
      showAllLabel.textContent = host.msg(needle ? 'chooserShowAllResults' : 'chooserShowAll');
      syncState();
      // A search lists the matching columns flat; otherwise groups are headings above them.
      list.setItems(needle || headings === 0 ? visible : tree);
      current?.popup.reposition();
    };
    search.addEventListener('input', showVisible);
    showAll.addEventListener('change', () => {
      change(visible, showAll.checked);
      list.refresh();
    });
    close.addEventListener('click', () => closeCurrent(true));
    el.append(
      h('div', 'popup-title', { part: 'popup-title' }, host.msg('chooserTitle')),
      search,
      showAllField,
      list.el,
      note,
      actions,
    );
    showVisible();

    const anchor =
      fromColumnId !== undefined
        ? anchorOf(fromColumnId, false)
        : () => {
            const rect = host.overlay.getBoundingClientRect();
            const y = rect.top + grid.headerHeight + headerExtra + host.headerOffset;
            return new DOMRect(isRtl() ? rect.left + 8 : rect.right - 8, y, 0, 0);
          };
    // The chooser does not belong to one column: when its owning header cell goes away (that
    // column was hidden), it moves to another one and stays open.
    const stable = () => anchor() ?? host.overlay.getBoundingClientRect();
    show('chooser', fromColumnId ?? null, cell, host.msg('chooserLabel'), el, stable, null);
    search.focus({ preventScroll: true });
  }

  /** A rendered header cell other than `exceptId`'s, to own a popup. */
  function anyHeaderCell(exceptId: string | null): HTMLElement | null {
    for (const [id, parts] of headers) {
      if (id !== exceptId && parts.cell.isConnected) return parts.cell;
    }
    return null;
  }

  // ------------------------------------------------------------ header cells

  const describe = (columnId: string, filter: AeGridFilter | undefined, cell: HTMLElement) => {
    let description = descriptions.get(columnId);
    if (!filter) {
      if (description) {
        description.remove();
        descriptions.delete(columnId);
      }
      setCellDescribedBy(cell, 'filter', null);
      return;
    }
    if (!descriptionHost) {
      // Hidden, so it is neither read on its own nor part of the grid's rows; it is only the
      // target of aria-describedby.
      descriptionHost = h('div', 'filter-descriptions');
      descriptionHost.hidden = true;
      host.overlay.appendChild(descriptionHost);
    }
    if (!description) {
      description = h('span', '', { id: `ae-grid-filter-${instance}-${++descriptionCount}` });
      descriptionHost.appendChild(description);
      descriptions.set(columnId, description);
    }
    description.textContent = host.msg('filtered', {
      description: describeFilter(filter, host.msg),
    });
    // One piece of the attribute: a header's tooltip is another (cell-attrs.ts).
    setCellDescribedBy(cell, 'filter', description.id);
  };

  const syncFilterCell = (parts: HeaderParts) => {
    if (!filterRow) {
      if (parts.filter) {
        parts.filter.el.remove();
        parts.filter = null;
      }
      return;
    }
    if (parts.filter) return;
    const col = parts.col;
    parts.filter = createFilterCell(
      col,
      {
        apply: (filter) => setFilter(col.id, filter),
        openPanel: () => openFilter(col.id),
        leave: () => host.setActive(-1, col.id, true),
      },
      host.msg,
    );
    parts.cell.appendChild(parts.filter.el);
    parts.filterKey = null;
  };

  /** Bring the filter marks, descriptions and floating filters of the rendered headers up to date. */
  const syncHeaders = () => {
    dirty = false;
    const filters = grid.filters;
    for (const [id, parts] of headers) {
      if (!parts.cell.isConnected) {
        headers.delete(id);
        continue;
      }
      syncFilterCell(parts);
      const filter = filters[id];
      const key = filter ? JSON.stringify(filter) : '';
      if (key === parts.filterKey) continue;
      parts.filterKey = key;
      parts.indicator.hidden = !filter;
      if (filter) parts.cell.setAttribute('data-filtered', '');
      else parts.cell.removeAttribute('data-filtered');
      describe(id, filter, parts.cell);
      parts.filter?.sync(filter);
      if (parts.resume) {
        parts.filter?.resume(parts.resume);
        parts.resume = null;
      }
    }
    for (const [id, description] of descriptions) {
      if (headers.has(id)) continue;
      description.remove();
      descriptions.delete(id);
    }
  };

  const onFilterEvent = () => {
    dirty = true;
    syncHeaders();
  };

  const onContextMenu = (event: MouseEvent) => {
    let columnId: string | null = null;
    for (const target of event.composedPath()) {
      if (target === host.overlay) break;
      if (!(target instanceof HTMLElement)) continue;
      // Text fields keep the browser's menu (paste, spelling).
      if (target.classList.contains('filter-cell')) return;
      if (target.getAttribute('role') === 'columnheader') {
        columnId = target.getAttribute('data-column-id');
        break;
      }
    }
    if (columnId === null || !headers.has(columnId)) return;
    event.preventDefault();
    // Touch and pointer slice: a long press with a finger starts a column drag; the menu opens
    // when the finger is lifted without having moved (see onDragEnd).
    if (drag && drag.touch) {
      if (!drag.started) beginDrag();
      return;
    }
    if (current && current.kind === 'menu' && current.columnId === columnId) return;
    // A keyboard-made event has no pointer position; the menu then opens at the button.
    const pointer = event.button >= 0 && (event.clientX !== 0 || event.clientY !== 0);
    openMenu(columnId, pointer ? { x: event.clientX, y: event.clientY } : undefined);
  };

  // ------------------------------------------------------------ reordering

  const regionOf = (laid: LaidCol) => {
    const layout = host.layout;
    return laid.region === REGION_LEFT
      ? layout.left
      : laid.region === REGION_CENTER
        ? layout.center
        : layout.right;
  };

  const announceMove = (col: Col) => {
    const laid = host.layout.byId.get(col.id);
    if (laid) {
      announce(
        host.msg('columnMoved', {
          column: nameOf(col),
          position: laid.index + 1,
          count: host.layout.cols.length,
        }),
      );
    }
  };

  /** Move a column one place within its pinned region or the unpinned columns. */
  const moveByKey = (laid: LaidCol, step: number) => {
    const cols = regionOf(laid).filter((entry) => !entry.col.special);
    const at = cols.indexOf(laid);
    const target = cols[at + step];
    if (!target) {
      announce(
        host.msg(step < 0 ? 'columnAlreadyFirst' : 'columnAlreadyLast', {
          column: nameOf(laid.col),
        }),
      );
      return;
    }
    if (moveColumnBeside(host, laid.col.id, target.col.id, step > 0, 'user')) {
      host.setActive(-1, laid.col.id, true);
      announceMove(laid.col);
    }
  };

  const endDrag = () => {
    if (!drag) return;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragCancel);
    window.removeEventListener('keydown', onDragKey, true);
    cancelAnimationFrame(drag.frame);
    clearTimeout(drag.hold);
    drag.ghost?.remove();
    drag.indicator?.remove();
    host.overlay.removeAttribute('data-reordering');
    drag = null;
  };

  /** Find the drop place for the pointer from the column layout, and show it. */
  const updateDrag = () => {
    const viewport = grid.scrollElement;
    const laid = drag ? host.layout.byId.get(drag.id) : undefined;
    if (!drag || !viewport || !laid || !drag.indicator || !drag.ghost) {
      endDrag();
      return;
    }
    const layout = host.layout;
    const rtl = isRtl();
    const rect = viewport.getBoundingClientRect();
    const width = viewport.clientWidth;
    // Distance of the pointer from the inline-start edge of the viewport.
    const pointer = rtl ? rect.right - drag.x : drag.x - rect.left;
    const scrollX = Math.abs(viewport.scrollLeft);
    const center = laid.region === REGION_CENTER;
    const offset =
      laid.region === REGION_LEFT
        ? 0
        : center
          ? layout.leftWidth - scrollX
          : width - layout.rightWidth;
    // A column is dropped only among the columns of its own region.
    const cols = regionOf(laid).filter((entry) => !entry.col.special);
    const local = pointer - offset;
    let slot = cols.length;
    for (let k = 0; k < cols.length; k++) {
      if (local < cols[k].x + cols[k].width / 2) {
        slot = k;
        break;
      }
    }
    const own = cols.indexOf(laid);
    const last = cols[cols.length - 1];
    const edge = slot < cols.length ? cols[slot].x : last.x + last.width;
    let at = offset + edge;
    if (center) at = Math.max(layout.leftWidth, Math.min(at, width - layout.rightWidth));
    drag.target =
      slot === own || slot === own + 1
        ? null
        : slot < cols.length
          ? { id: cols[slot].col.id, after: false }
          : { id: last.col.id, after: true };
    drag.indicator.hidden = drag.target === null;
    drag.indicator.style.insetInlineStart = `${Math.max(0, at - 1)}px`;
    const base = host.overlay.getBoundingClientRect();
    drag.ghost.style.transform = `translate(${drag.x - base.left + 12}px, ${drag.y - base.top + 12}px)`;

    drag.scroll = 0;
    if (center) {
      if (pointer < layout.leftWidth + SCROLL_ZONE) drag.scroll = -1;
      else if (pointer > width - layout.rightWidth - SCROLL_ZONE) drag.scroll = 1;
    }
    if (drag.scroll !== 0 && drag.frame === 0) {
      drag.frame = requestAnimationFrame(autoScroll);
    }
  };

  /** While the pointer rests near an edge of the unpinned columns, scroll them. */
  function autoScroll(): void {
    if (!drag) return;
    drag.frame = 0;
    const viewport = grid.scrollElement;
    if (!drag.started || drag.scroll === 0 || !viewport) return;
    const before = viewport.scrollLeft;
    viewport.scrollLeft += (isRtl() ? -1 : 1) * drag.scroll * SCROLL_STEP;
    if (viewport.scrollLeft !== before) updateDrag();
    if (drag && drag.scroll !== 0 && drag.frame === 0) {
      drag.frame = requestAnimationFrame(autoScroll);
    }
  }

  /** The press became a drag: show what is dragged and where it would go. */
  function beginDrag(): void {
    if (!drag || drag.started) return;
    const col = host.layout.byId.get(drag.id)?.col;
    if (!col) {
      endDrag();
      return;
    }
    clearTimeout(drag.hold);
    drag.hold = 0;
    drag.started = true;
    closeCurrent(false);
    drag.ghost = h('div', 'drag-ghost', { part: 'drag-ghost' }, nameOf(col));
    drag.indicator = h('div', 'drop-indicator', { part: 'drop-indicator' });
    host.overlay.append(drag.indicator, drag.ghost);
    // While this is set the touch layer keeps the browser from panning under a finger.
    host.overlay.setAttribute('data-reordering', '');
    updateDrag();
  }

  function onDragMove(event: PointerEvent): void {
    if (!drag) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const moved = Math.abs(drag.x - drag.startX) + Math.abs(drag.y - drag.startY);
    if (!drag.started) {
      if (drag.touch) {
        // A finger that moves before the long press is panning the grid.
        if (moved > TOUCH_SLOP) endDrag();
        return;
      }
      if (moved < DRAG_THRESHOLD) return;
      beginDrag();
      if (!drag) return;
    }
    if (moved >= DRAG_THRESHOLD) drag.moved = true;
    event.preventDefault();
    updateDrag();
  }

  function onDragEnd(): void {
    if (!drag) return;
    const { id, target, started, touch, moved, x, y } = drag;
    endDrag();
    if (!started) return;
    // The click that ends a drag on the header must not sort.
    const swallow = (event: Event) => event.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (touch && !moved) {
      // A long press that went nowhere is what a right click is with a mouse. The menu opens
      // once the browser is done with the touch: the mouse events it may still send for it
      // would take the focus, and with it the menu, away again.
      setTimeout(() => {
        if (!drag && !current && headers.has(id)) openMenu(id, { x, y });
      }, 0);
      return;
    }
    const col = host.layout.byId.get(id)?.col;
    if (!target || !col) return;
    if (moveColumnBeside(host, id, target.id, target.after, 'user')) {
      host.setActive(-1, id, true);
      announceMove(col);
    }
  }

  function onDragCancel(): void {
    endDrag();
  }

  function onDragKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag || !drag.started) return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
  }

  // ------------------------------------------------------------ the layer

  const api: ColumnUi = {
    openMenu: (columnId) => openMenu(columnId),
    openFilter: (columnId) => openFilter(columnId),
    openChooser: () => openChooser(),
    close: () => {
      if (!current) return;
      const root = host.overlay.getRootNode() as ShadowRoot;
      // Focus inside the popup would be lost with it; it goes back to the grid instead.
      closeCurrent(current.popup.el.contains(root.activeElement));
    },
    autoSize: (columnIds, source) => {
      autoSizeColumns(host, columnIds, lastWindow, source);
    },
  };

  return {
    name: 'column-menu',

    connect(next) {
      host = next;
      grid = next.element as GridElement;
      registry.set(grid, api);
      grid.addEventListener('ae-grid-filter', onFilterEvent);
      host.overlay.addEventListener('contextmenu', onContextMenu);
    },

    disconnect() {
      endDrag();
      closeCurrent(false);
    },

    headerCell(cell, laid) {
      const col = laid.col;
      // The grid's own columns (row numbers, drag handles) have no menu, filter or move.
      if (col.special) return;
      const name = nameOf(col);
      // The header is named by its text alone; the controls inside it have their own names.
      if (col.header) cell.setAttribute('aria-label', col.header);
      cell.setAttribute('aria-haspopup', 'menu');
      const indicator = h('span', 'filter-indicator', {
        part: 'filter-indicator',
        'aria-hidden': 'true',
      });
      indicator.hidden = true;
      const button = h('span', 'header-menu-button', {
        part: 'header-menu-button',
        role: 'button',
        'aria-label': host.msg('columnMenuLabel', { column: name }),
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      });
      // Clicks on these controls are not clicks on the header (which sorts).
      indicator.addEventListener('click', (event) => {
        event.stopPropagation();
        openFilter(col.id);
      });
      // A press on the button of an open menu closes it (as any press outside the menu does);
      // the click that follows is then not a request to open it again.
      let closing = false;
      button.addEventListener('pointerdown', () => {
        closing =
          !!closed &&
          closed.kind === 'menu' &&
          closed.columnId === col.id &&
          performance.now() - closed.at < 50;
      });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!closing) openMenu(col.id);
        closing = false;
      });
      cell.append(indicator, button);
      // A header cell is rebuilt when the column definitions are assigned again. Someone typing
      // in its filter control carries on in the new one.
      const resume = headers.get(col.id)?.filter?.interrupted() ?? null;
      headers.set(col.id, { cell, col, button, indicator, filter: null, filterKey: null, resume });
      dirty = true;
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      if (!active || active.row !== -1 || active.col.col.special) return false;
      const col = active.col.col;
      const command = event.ctrlKey || event.metaKey;
      if (
        (event.key === 'ArrowDown' && event.altKey && !command) ||
        (event.key === 'F10' && event.shiftKey) ||
        event.key === 'ContextMenu'
      ) {
        openMenu(col.id);
        return true;
      }
      if (event.key === 'F2' && !command && !event.altKey) {
        if (!col.filterable) return false;
        const parts = headers.get(col.id);
        if (!filterRow || !parts?.filter?.focus()) openFilter(col.id);
        return true;
      }
      if (
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        command &&
        event.shiftKey &&
        !event.altKey
      ) {
        const forward = isRtl() ? -1 : 1;
        moveByKey(active.col, event.key === 'ArrowRight' ? forward : -forward);
        return true;
      }
      return false;
    },

    pointerdown(event: PointerEvent, hit: CellRef | null) {
      if (!hit || hit.row !== -1 || hit.col.col.special) return false;
      if (event.button !== 0) return false;
      const touch = event.pointerType === 'touch';
      if (touch && !event.isPrimary) return false;
      for (const target of event.composedPath()) {
        if (target === host.overlay) break;
        if (!(target instanceof HTMLElement)) continue;
        const classes = target.classList;
        if (
          classes.contains('resize-handle') ||
          classes.contains('header-menu-button') ||
          classes.contains('filter-indicator') ||
          classes.contains('filter-cell') ||
          classes.contains('popup')
        ) {
          return false;
        }
      }
      endDrag();
      drag = {
        id: hit.col.col.id,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        started: false,
        ghost: null,
        indicator: null,
        target: null,
        scroll: 0,
        frame: 0,
        hold: touch ? window.setTimeout(beginDrag, TOUCH_HOLD) : 0,
        touch,
        moved: false,
      };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragEnd);
      window.addEventListener('pointercancel', onDragCancel);
      window.addEventListener('keydown', onDragKey, true);
      // The grid still makes the header the active cell.
      return false;
    },

    afterPaint(window: RenderWindow) {
      lastWindow = window;
      // The generated columns of a pivot cannot be filtered: while one is on display there is no
      // filter row (an empty band otherwise); it returns with the columns of the data.
      const on = grid.filterRow === true && host.source.derived !== true;
      const extra = on
        ? Math.min(MAX_FILTER_ROW_HEIGHT, Math.max(MIN_FILTER_ROW_HEIGHT, grid.headerHeight))
        : 0;
      if (extra !== headerExtra || on !== filterRow) {
        headerExtra = extra;
        filterRow = on;
        host.setHeaderExtra(extra);
        host.overlay.style.setProperty('--_fh', `${extra}px`);
        if (on) host.overlay.setAttribute('data-filter-row', '');
        else host.overlay.removeAttribute('data-filter-row');
        for (const parts of headers.values()) parts.filterKey = null;
        dirty = true;
      }
      if (dirty) syncHeaders();
      if (current) {
        if (current.popup.el.isConnected) {
          current.popup.reposition();
        } else {
          // The owning header cell was taken out of the DOM. When it was only rebuilt (the
          // column definitions were assigned again), the popup moves to the new cell; the
          // chooser, which belongs to no column, moves to any header cell.
          const id = current.columnId;
          let cell = id !== null && host.layout.byId.has(id) ? host.cellElement(-1, id) : null;
          if (!cell && current.kind === 'chooser') cell = anyHeaderCell(null);
          if (cell) {
            current.popup.rehome(cell);
            if (current.kind === 'menu' && id !== null) {
              headers.get(id)?.button.setAttribute('aria-expanded', 'true');
            }
          } else {
            closeCurrent(false);
          }
        }
      }
      if (drag && drag.started) updateDrag();
    },
  };
}
