/**
 * Components slice: the layer. It owns the places that no other layer owns: the content of a
 * header cell (`column.headerCell`), the custom items of the status bar (`grid.statusItems`) and
 * the custom loading and empty overlays (`grid.overlays`). It also keeps an open custom editor
 * up to date and destroys every component of the grid when the grid leaves the document.
 *
 * It claims no key and no press. Everything is brought in line in `afterPaint`, from what the
 * other layers left: which header cells exist, whether the status bar is there, which overlay
 * the element shows. See INTERNALS.md, "Components".
 */
import type { AeGridFilters, AeGridSortItem, AeGridStatusEventDetail } from '../types.js';
import { focusables, gridComponents, normalizeRef, refJson, untab } from './components.js';
import type { ComponentRef, GridComponents, Mounted } from './components.js';
import type { GridHost, GridLayer, LaidCol } from './contracts.js';
import { h } from './popup.js';
import { warn } from './warn.js';

/** Most custom items of the status bar. */
export const MAX_STATUS_ITEMS = 20;

interface StatusItem {
  ref: ComponentRef;
  align: 'start' | 'end';
}

interface OverlayConfig {
  loading: ComponentRef | null;
  empty: ComponentRef | null;
}

export interface ComponentsLayer extends GridLayer {
  /** `grid.statusItems`. */
  statusItems: unknown;
  /** `grid.overlays`. */
  overlays: unknown;
}

/** The public properties of the element this layer reads. */
interface GridElement extends HTMLElement {
  sort: AeGridSortItem[];
  filters: AeGridFilters;
  loading: boolean;
  statusBar: boolean;
  readonly totalRowCount: number;
  readonly filteredRowCount: number;
  readonly selectedCount: number;
  readonly remote: object | null;
  readonly quickFilter: string;
  readonly advancedFilter: object | null;
  readonly rowFilter: object | null;
  openColumnMenu(columnId: string): void;
  openColumnFilter(columnId: string): void;
}

interface HeaderRec {
  mounted: Mounted;
  columnId: string;
  element: HTMLElement;
  key: string;
}

const clone = (value: unknown): unknown =>
  value === null || value === undefined ? null : (JSON.parse(JSON.stringify(value)) as unknown);

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeStatusItems(input: unknown): StatusItem[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    warn('statusItems must be an array of { kind: "custom", name } and was ignored');
    return [];
  }
  if (input.length > MAX_STATUS_ITEMS) {
    warn(`statusItems: only the first ${MAX_STATUS_ITEMS} items are used`);
  }
  const out: StatusItem[] = [];
  for (const raw of input.slice(0, MAX_STATUS_ITEMS)) {
    const ref = normalizeRef(raw, 'statusItems entry');
    if (!ref) continue;
    const align = (raw as Record<string, unknown>).align;
    if (align !== undefined && align !== 'start' && align !== 'end') {
      warn('statusItems: align must be "start" or "end"; using "end"');
    }
    out.push({ ref, align: align === 'start' ? 'start' : 'end' });
  }
  return out;
}

function normalizeOverlays(input: unknown): OverlayConfig {
  const out: OverlayConfig = { loading: null, empty: null };
  if (input === undefined || input === null) return out;
  if (!isObject(input)) {
    warn('overlays must be an object { loading, empty } and was ignored');
    return out;
  }
  const own = (key: string): unknown =>
    Object.prototype.hasOwnProperty.call(input, key) ? input[key] : undefined;
  out.loading = normalizeRef(own('loading'), 'overlays.loading');
  out.empty = normalizeRef(own('empty'), 'overlays.empty');
  return out;
}

export function componentsLayer(): ComponentsLayer {
  let host: GridHost | null = null;
  let components: GridComponents | null = null;
  let connected = false;

  // ---- header content
  const headers = new Map<HTMLElement, HeaderRec>();
  let headerCols: LaidCol[] = [];
  let headerLayout: unknown = null;
  let headerVersion = -1;
  let headerDirty = true;

  // ---- status items
  let statusConfig: StatusItem[] = [];
  let statusVersion = 0;
  let statusKey = '';
  /** An item was taken away outside a sync: the holders and the tab stop are looked at again. */
  let statusLoose = false;
  let statusBar: HTMLElement | null = null;
  const holders: Record<'start' | 'end', HTMLElement | null> = { start: null, end: null };
  let statusMounted: Mounted[] = [];
  let status: AeGridStatusEventDetail | null = null;

  // ---- overlays
  let overlayConfig: OverlayConfig = { loading: null, empty: null };
  let overlayVersion = 0;
  let overlayKey = '';
  let overlayRow: HTMLElement | null = null;
  let overlayMounted: Mounted | null = null;
  let overlayState = '';

  const grid = () => (host as GridHost).element as GridElement;
  const repaint = () => {
    if (connected && host) host.repaint();
  };

  // ---------------------------------------------------------------- header content

  function headerState(col: LaidCol, sort: AeGridSortItem[], filters: AeGridFilters) {
    const at = sort.findIndex((item) => item.column === col.col.id);
    return {
      header: col.col.header || col.col.id,
      sort: at < 0 ? null : { direction: sort[at].direction, order: at + 1, count: sort.length },
      filtered: Object.prototype.hasOwnProperty.call(filters, col.col.id),
      width: col.width,
    };
  }

  function dropHeader(cell: HTMLElement, rec: HeaderRec): void {
    headers.delete(cell);
    rec.mounted.destroy();
    rec.element.remove();
    cell.removeAttribute('data-header-custom');
  }

  function setSort(columnId: string, direction: unknown, additive: unknown): void {
    const h = host as GridHost;
    const sort = grid().sort;
    const rest = sort.filter((item) => item.column !== columnId);
    let next: AeGridSortItem[];
    if (direction !== 'asc' && direction !== 'desc') next = rest;
    else if (additive === true) {
      const at = sort.findIndex((item) => item.column === columnId);
      next =
        at < 0
          ? [...sort, { column: columnId, direction }]
          : sort.map((item) => (item.column === columnId ? { ...item, direction } : item));
    } else next = [{ column: columnId, direction }];
    h.setSort(next, 'user');
  }

  function mountHeader(
    cell: HTMLElement,
    laid: LaidCol,
    sort: AeGridSortItem[],
    filters: AeGridFilters,
  ): void {
    const col = laid.col;
    const ref = col.headerCell as ComponentRef;
    const element = h('span', 'header-custom', { part: 'header-custom' });
    const state = headerState(laid, sort, filters);
    const mounted = (components as GridComponents).mount(
      'header',
      ref.name,
      `column "${col.id}".headerCell`,
      element,
      (action) => ({
        params: clone(ref.params),
        columnId: col.id,
        ...state,
        setSort: action((direction: unknown, additive?: unknown) =>
          setSort(col.id, direction, additive),
        ),
        openMenu: action(() => grid().openColumnMenu(col.id)),
        openFilter: action(() => grid().openColumnFilter(col.id)),
      }),
      () => {
        // It threw, or the grid took it away: the header text is back.
        const rec = headers.get(cell);
        if (rec && rec.element === element) {
          headers.delete(cell);
          element.remove();
          cell.removeAttribute('data-header-custom');
        }
        headerDirty = true;
      },
    );
    if (!mounted) return;
    // The label stays in the cell (the renderer writes it); CSS hides it behind the attribute,
    // which survives the renderer's rewriting of the cell's classes.
    cell.setAttribute('data-header-custom', '');
    cell.insertBefore(element, cell.firstChild);
    untab(element);
    headers.set(cell, { mounted, columnId: col.id, element, key: JSON.stringify(state) });
  }

  function syncHeaders(): void {
    const hst = host as GridHost;
    const layout = hst.layout;
    if (headerLayout !== layout) {
      headerLayout = layout;
      headerCols = layout.cols.filter((laid) => !!laid.col.headerCell && !laid.col.special);
      headerDirty = true;
    }
    // Cells the renderer released (a column scrolled out, new columns) take their content along,
    // and so does a name that was registered again or removed.
    const version = (components as GridComponents).versionOf('header');
    const registryMoved = version !== headerVersion;
    headerVersion = version;
    for (const [cell, rec] of headers) {
      if (
        !cell.isConnected ||
        hst.cellElement(-1, rec.columnId) !== cell ||
        (registryMoved && !rec.mounted.current)
      )
        dropHeader(cell, rec);
    }
    if (headerCols.length === 0) return;
    let sort: AeGridSortItem[] | null = null;
    let filters: AeGridFilters | null = null;
    const read = () => {
      sort ??= grid().sort;
      filters ??= grid().filters;
    };
    for (const laid of headerCols) {
      const cell = hst.cellElement(-1, laid.col.id);
      if (!cell) continue;
      const rec = headers.get(cell);
      if (!rec) {
        read();
        mountHeader(
          cell,
          laid,
          sort as unknown as AeGridSortItem[],
          filters as unknown as AeGridFilters,
        );
        continue;
      }
      if (!headerDirty) continue;
      read();
      const state = headerState(
        laid,
        sort as unknown as AeGridSortItem[],
        filters as unknown as AeGridFilters,
      );
      const key = JSON.stringify(state);
      if (key === rec.key) continue;
      rec.key = key;
      Object.assign(rec.mounted.context, state);
      if (rec.mounted.update()) untab(rec.element);
    }
    headerDirty = false;
  }

  // ---------------------------------------------------------------- status items

  function snapshot(): AeGridStatusEventDetail {
    if (status) return clone(status) as AeGridStatusEventDetail;
    const el = grid();
    return {
      rowCount: el.totalRowCount,
      filteredRowCount: el.filteredRowCount,
      selectedCount: el.selectedCount,
      range: null,
    };
  }

  function dropStatus(): void {
    for (const mounted of statusMounted) mounted.destroy();
    statusMounted = [];
    for (const side of ['start', 'end'] as const) {
      holders[side]?.remove();
      holders[side] = null;
    }
    if (statusBar) {
      // As the status bar layer made it: hidden from assistive technology as a whole.
      if (statusBar.isConnected) statusBar.setAttribute('aria-hidden', 'true');
      for (const child of statusBar.children) child.removeAttribute('aria-hidden');
    }
    statusBar = null;
    statusKey = '';
  }

  /** One stop in the Tab order per group of items; the arrows move inside it. */
  function tabStops(holder: HTMLElement): void {
    const list = focusables(holder);
    const stop = list.find((el) => el.tabIndex === 0) ?? list[0];
    for (const el of list) el.tabIndex = el === stop ? 0 : -1;
  }

  function onHolderKey(event: KeyboardEvent): void {
    const holder = event.currentTarget as HTMLElement;
    const target = event.target as HTMLElement;
    if (event.key === 'Escape' && !event.defaultPrevented) {
      // Back to the rows.
      const active = host?.active;
      if (!host || !active) return;
      event.preventDefault();
      host.setActive(active.row, active.col.col.id, true, false);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // A text field, a select and anything editable use the arrows themselves.
    if (target.matches('input, textarea, select, [contenteditable]')) return;
    const rtl = getComputedStyle(holder).direction === 'rtl';
    const list = focusables(holder);
    const at = list.indexOf(target);
    if (at < 0) return;
    let to = -1;
    if (event.key === 'ArrowRight') to = at + (rtl ? -1 : 1);
    else if (event.key === 'ArrowLeft') to = at + (rtl ? 1 : -1);
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = list.length - 1;
    else return;
    event.preventDefault();
    to = Math.max(0, Math.min(list.length - 1, to));
    for (const el of list) el.tabIndex = el === list[to] ? 0 : -1;
    list[to].focus({ preventScroll: true });
  }

  function onHolderFocus(event: FocusEvent): void {
    const holder = event.currentTarget as HTMLElement;
    const target = event.target as HTMLElement;
    for (const el of focusables(holder)) el.tabIndex = el === target ? 0 : -1;
  }

  /** The labelled group of items inside a holder row's cell. */
  const groupOf = (row: HTMLElement): HTMLElement =>
    (row.firstElementChild as HTMLElement).firstElementChild as HTMLElement;

  function holderFor(side: 'start' | 'end'): HTMLElement {
    let row = holders[side];
    if (row) return groupOf(row);
    // The grid role owns rows only, and controls belong in a cell: a row of one cell. The cell
    // has no name of its own, because a name on a cell replaces what the cell shows; the items
    // are a labelled group inside it, which is announced with its content.
    row = h('div', `status-custom at-${side}`, { role: 'row', part: 'status-items' });
    const cell = h('div', 'status-custom-cell', { role: 'gridcell' });
    const group = h('div', 'status-custom-group', {
      role: 'group',
      'aria-label': (host as GridHost).msg('statusItemsLabel'),
    });
    cell.appendChild(group);
    row.appendChild(cell);
    row.addEventListener('keydown', onHolderKey);
    row.addEventListener('focusin', onHolderFocus);
    holders[side] = row;
    return group;
  }

  const statusKeyNow = (): string =>
    `${(components as GridComponents).versionOf('statusItem')}|${statusVersion}|${(host as GridHost).msg('statusItemsLabel')}`;

  function syncStatus(): void {
    const hst = host as GridHost;
    const gc = components as GridComponents;
    const bar =
      statusConfig.length > 0 && grid().statusBar === true
        ? hst.overlay.querySelector<HTMLElement>(':scope > .status-bar')
        : null;
    if (!bar) {
      if (statusBar || statusMounted.length) dropStatus();
      return;
    }
    const key = statusKeyNow();
    if (
      bar === statusBar &&
      key === statusKey &&
      !statusLoose &&
      bar.getAttribute('aria-hidden') === null
    )
      return;
    statusLoose = false;
    if (bar !== statusBar || key !== statusKey) {
      dropStatus();
      statusBar = bar;
      statusKey = key;
      for (const item of statusConfig) {
        const element = h('div', 'status-item status-custom-item', {
          part: 'status-item status-custom',
          'data-item': item.ref.name,
        });
        const mounted = gc.mount(
          'statusItem',
          item.ref.name,
          'statusItems',
          element,
          () => ({ params: clone(item.ref.params), status: snapshot() }),
          () => {
            element.remove();
            statusMounted = statusMounted.filter((entry) => entry !== mounted);
            // The other items stay as they are: only this one is gone.
            if (statusKey !== '') statusKey = statusKeyNow();
            statusLoose = true;
            repaint();
          },
        );
        if (!mounted) continue;
        holderFor(item.align).appendChild(element);
        statusMounted.push(mounted);
      }
    }
    const used = (['start', 'end'] as const).filter(
      (side) => holders[side] && groupOf(holders[side] as HTMLElement).childElementCount,
    );
    if (used.length === 0) {
      // Nothing may run: the bar is as the status bar layer made it.
      const keep = statusKey;
      const same = statusBar;
      dropStatus();
      statusBar = same;
      statusKey = keep;
      if (bar.getAttribute('aria-hidden') === null) bar.setAttribute('aria-hidden', 'true');
      return;
    }
    // The bar's own numbers stay hidden from assistive technology (they are announced); the
    // custom items are in the accessibility tree, as a row of one cell each side.
    bar.removeAttribute('aria-hidden');
    for (const child of bar.children) {
      if (child !== holders.start && child !== holders.end)
        child.setAttribute('aria-hidden', 'true');
    }
    for (const side of used) {
      const row = holders[side] as HTMLElement;
      if (row.parentElement !== bar) {
        if (side === 'start') bar.insertBefore(row, bar.firstChild);
        else bar.appendChild(row);
      }
      tabStops(row);
    }
  }

  const onStatus = (event: Event) => {
    const detail = (event as CustomEvent<AeGridStatusEventDetail>).detail;
    if (!detail || event.target !== host?.element) return;
    status = clone(detail) as AeGridStatusEventDetail;
    for (const mounted of statusMounted) {
      mounted.context.status = clone(detail);
      mounted.update();
    }
    for (const side of ['start', 'end'] as const)
      if (holders[side]) tabStops(holders[side] as HTMLElement);
  };

  // ---------------------------------------------------------------- overlays

  function dropOverlay(): void {
    overlayMounted?.destroy();
    overlayMounted = null;
    overlayRow?.remove();
    overlayRow = null;
    host?.overlay.removeAttribute('data-custom-overlay');
    overlayKey = '';
    overlayState = '';
  }

  function syncOverlay(): void {
    const hst = host as GridHost;
    const gc = components as GridComponents;
    const el = grid();
    const base = hst.overlay;
    // Which state the element shows: its own overlay elements say so.
    const emptyShown = base.querySelector(':scope > .overlay.empty') !== null;
    const kind: 'loading' | 'empty' | null =
      overlayConfig.loading === null && overlayConfig.empty === null
        ? null
        : el.loading === true
          ? 'loading'
          : // While the rows are worked out the element's own empty state comes and goes (it
            // shows before the first rows are there, and not while a filter is applied to no
            // rows): a component is created when the rows are settled and stays until then.
            (hst.pending ? overlayMounted !== null && overlayKey.startsWith('empty|') : emptyShown)
            ? 'empty'
            : null;
    const ref = kind ? overlayConfig[kind] : null;
    if (!kind || !ref) {
      if (overlayRow || overlayKey) dropOverlay();
      return;
    }
    const state = {
      state: kind,
      totalRowCount: el.totalRowCount,
      // A server filters before it answers, so the rows it left out are not counted here:
      // with `remote`, a filter is why there are no rows whenever one is set.
      filtered: el.remote
        ? Object.keys(el.filters).length > 0 ||
          el.quickFilter !== '' ||
          el.advancedFilter !== null ||
          el.rowFilter !== null
        : el.filteredRowCount < el.totalRowCount,
    };
    const key = `${kind}|${gc.versionOf('overlay')}|${overlayVersion}`;
    if (key !== overlayKey) {
      dropOverlay();
      overlayKey = key;
      const element = h('div', 'overlay-custom-content', { part: 'overlay-custom' });
      const row = h('div', `overlay-custom ${kind}`, { role: 'row', 'data-state': kind });
      const cell = h('div', 'overlay-custom-cell', { role: 'gridcell' });
      cell.appendChild(element);
      row.appendChild(cell);
      const mounted = gc.mount(
        'overlay',
        ref.name,
        `overlays.${kind}`,
        element,
        () => ({ params: clone(ref.params), ...state }),
        () => {
          // The built-in overlay shows again.
          if (overlayRow === row) {
            row.remove();
            overlayRow = null;
            overlayMounted = null;
            base.removeAttribute('data-custom-overlay');
          }
        },
      );
      if (!mounted) return;
      overlayMounted = mounted;
      overlayRow = row;
      overlayState = JSON.stringify(state);
      base.appendChild(row);
      base.setAttribute('data-custom-overlay', kind);
      return;
    }
    if (!overlayMounted) return;
    const next = JSON.stringify(state);
    if (next !== overlayState) {
      overlayState = next;
      Object.assign(overlayMounted.context, state);
      overlayMounted.update();
    }
    // The element renders its template again on every update; the row stays the last child.
    if (overlayRow && overlayRow.parentElement !== base) base.appendChild(overlayRow);
  }

  // ---------------------------------------------------------------- the layer

  /**
   * A filter that names a component the grid may not run filters by its data all the same; the
   * console says once that the built-in panel stands in.
   */
  let filtersChecked = false;
  const checkFilters = () => {
    const gc = components;
    if (!gc || !host) return;
    filtersChecked = true;
    const filters = grid().filters;
    for (const id of Object.keys(filters)) {
      const filter = filters[id];
      if (filter.kind === 'custom') gc.available('filter', filter.name, `filters["${id}"]`);
    }
  };

  /** The sort, the filters or a width changed: the events come after the paint that showed it. */
  let headerQueued = false;
  const markHeaders = () => {
    headerDirty = true;
    if (headerQueued || headers.size === 0) return;
    headerQueued = true;
    queueMicrotask(() => {
      headerQueued = false;
      if (connected && host && headerDirty) syncHeaders();
    });
  };

  return {
    name: 'components',

    get statusItems(): unknown {
      return statusConfig.map((item) => ({
        ...refJson(item.ref),
        ...(item.align === 'start' ? { align: 'start' } : {}),
      }));
    },
    set statusItems(value: unknown) {
      statusConfig = normalizeStatusItems(value);
      statusVersion++;
      repaint();
    },

    get overlays(): unknown {
      const out: Record<string, unknown> = {};
      if (overlayConfig.loading) out.loading = refJson(overlayConfig.loading);
      if (overlayConfig.empty) out.empty = refJson(overlayConfig.empty);
      return out;
    },
    set overlays(value: unknown) {
      overlayConfig = normalizeOverlays(value);
      overlayVersion++;
      repaint();
    },

    connect(next) {
      host = next;
      connected = true;
      components = gridComponents(next.element);
      components.onChange = repaint;
      // On the grid's own element: they stay when it leaves the document and comes back.
      next.element.addEventListener('ae-grid-status-change', onStatus);
      for (const name of ['ae-grid-sort', 'ae-grid-filter', 'ae-grid-view-change']) {
        next.element.addEventListener(name, markHeaders);
      }
      next.element.addEventListener('ae-grid-filter', checkFilters);
    },

    disconnect() {
      // Out of the document: every component of the grid is destroyed (a component may hold
      // timers or listeners of its own), and the first paint after the grid is back creates
      // them again.
      connected = false;
      const gc = components;
      if (!gc) return;
      const had = gc.liveCount > 0;
      for (const [cell, rec] of headers) dropHeader(cell, rec);
      dropStatus();
      dropOverlay();
      gc.destroyAll();
      if (had) gc.bump();
    },

    afterPaint() {
      if (!host || !components) return;
      connected = true;
      components.editor?.refresh();
      if (!filtersChecked) checkFilters();
      syncHeaders();
      syncStatus();
      syncOverlay();
    },
  };
}
