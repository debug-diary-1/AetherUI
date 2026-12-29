/**
 * Context menu, find and notes slice: the cell context menu.
 *
 * The menu is described as data (`grid.contextMenu`), validated here into a small tree, and shown
 * with the same popup and menu helpers as the column menu. Built-in items act through the
 * element's public interface and through `GridHost`; custom items only fire an event.
 * See INTERNALS.md, "Context menu, find and notes".
 */
import type {
  AeGridContextMenuActionEventDetail,
  AeGridContextMenuEventDetail,
  AeGridContextMenuTarget,
  AeGridFilter,
  AeGridFilters,
  AeGridGroupItem,
  AeGridResolvedRange,
  AeGridRowInfo,
  AeGridSortItem,
  AeGridTree,
} from '../types.js';
import { announce } from './announce.js';
import { exportNotice } from './export-notice.js';
import { autoSizeColumns, setColumnPinned, setColumnsHidden } from './column-ops.js';
import { menuItemContent } from './component-parts.js';
import { normalizeRef, refJson } from './components.js';
import type { ComponentRef } from './components.js';
import type { CellRef, Col, GridHost, LaidCol, RenderWindow } from './contracts.js';
import {
  ROW_DATA,
  ROW_GROUP,
  ROW_SERVER_GROUP,
  ROW_SERVER_TOTAL,
  ROW_TOTAL,
  dataRowAt,
} from './contracts.js';
import { chartsOf } from './charts.js';
import { buildMenu } from './menu.js';
import type { MenuEntry, MenuItems } from './menu.js';
import type { MessageKey } from './messages.js';
import { toBooleanKey } from './pipeline.js';
import { PDF_DEFAULT_MAX_PAGES } from './export-limits.js';
import { openPopup } from './popup.js';
import type { Popup } from './popup.js';
import { describe, warn } from './warn.js';

/** Items used from a `contextMenu` description, over all levels. */
export const MAX_MENU_ITEMS = 100;
/** Entries of a description that are looked at before the rest is ignored. */
const MAX_MENU_ENTRIES = 1000;
/** Levels of menus: the menu itself is level 1. */
export const MAX_MENU_DEPTH = 3;
export const MAX_MENU_LABEL = 100;
const MAX_MENU_ID = 64;
/** Up to this many rows and cells of the ranges are asked whether the user may change them. */
const MAX_CHECKED_CELLS = 5000;
/** Longest text value reported in an event. */
const MAX_EVENT_TEXT = 2000;
/** How long a finger rests on a cell before lifting it opens the menu (ms); as in touch.ts. */
const LONG_PRESS = 450;
const SLOP = 10;

const BUILT_IN = [
  'copy',
  'copyWithHeaders',
  'cut',
  'paste',
  'export',
  'exportCsv',
  'exportXlsx',
  'exportPdf', // PDF export slice
  'editCell',
  'clearCells',
  'fillDown',
  'fillRight',
  'commitEdits',
  'discardEdits',
  'selectAll',
  'showNote',
  'editNote',
  'deleteNote',
  'expand',
  'collapse',
  'expandAll',
  'collapseAll',
  'pin',
  'pinLeft',
  'pinRight',
  'unpin',
  'hideColumn',
  'autoSizeColumn',
  'sort',
  'sortAscending',
  'sortDescending',
  'clearSort',
  'filterByValue',
  'clearColumnFilter',
  'groupByColumn',
  // charts slice
  'chart',
  'chartColumn',
  'chartBar',
  'chartLine',
  'chartArea',
  'chartPie',
  'chartDonut',
  'chartScatter',
] as const;
type BuiltIn = (typeof BUILT_IN)[number];
const builtInIds: ReadonlySet<string> = new Set(BUILT_IN);

/** A validated item of the description. */
type Item =
  | { kind: 'separator' }
  | { kind: 'builtin'; id: BuiltIn }
  | {
      kind: 'custom';
      id: string;
      label: string;
      icon: string | undefined;
      disabled: boolean;
      /** Components slice: the registered component that draws the item, or null. */
      content: ComponentRef | null;
    }
  | { kind: 'sub'; label: string; icon: string | undefined; items: Item[] };

const b = (id: BuiltIn): Item => ({ kind: 'builtin', id });
const SEPARATOR: Item = { kind: 'separator' };

/** The menu when `contextMenu` is `true`. */
const DEFAULT_ITEMS: readonly Item[] = [
  b('copy'),
  b('copyWithHeaders'),
  b('cut'),
  b('paste'),
  SEPARATOR,
  b('editCell'),
  b('clearCells'),
  b('fillDown'),
  b('fillRight'),
  b('selectAll'),
  SEPARATOR,
  b('commitEdits'),
  b('discardEdits'),
  SEPARATOR,
  b('showNote'),
  b('editNote'),
  b('deleteNote'),
  SEPARATOR,
  b('expand'),
  b('collapse'),
  b('expandAll'),
  b('collapseAll'),
  SEPARATOR,
  b('sort'),
  b('filterByValue'),
  b('clearColumnFilter'),
  b('groupByColumn'),
  SEPARATOR,
  b('pin'),
  b('hideColumn'),
  b('autoSizeColumn'),
  SEPARATOR,
  b('chart'),
  b('export'),
];

// charts slice: the items of the Chart submenu and the chart type each one makes.
const CHART_ITEMS = [
  'chartColumn',
  'chartBar',
  'chartLine',
  'chartArea',
  'chartPie',
  'chartDonut',
  'chartScatter',
] as const;
const CHART_LABELS: Record<(typeof CHART_ITEMS)[number], MessageKey> = {
  chartColumn: 'chartTypeColumn',
  chartBar: 'chartTypeBar',
  chartLine: 'chartTypeLine',
  chartArea: 'chartTypeArea',
  chartPie: 'chartTypePie',
  chartDonut: 'chartTypeDonut',
  chartScatter: 'chartTypeScatter',
};

/** The items of the built-in submenus. */
const SUBMENUS: Partial<Record<BuiltIn, readonly BuiltIn[]>> = {
  export: ['exportCsv', 'exportXlsx', 'exportPdf'],
  pin: ['pinLeft', 'pinRight', 'unpin'],
  sort: ['sortAscending', 'sortDescending', 'clearSort'],
  chart: CHART_ITEMS,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const ICON_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * `grid.contextMenu` as given -> `false` (no menu), `null` (the default menu) or the validated
 * items. The work is bounded whatever the input: at most `MAX_MENU_ENTRIES` entries are looked
 * at, `MAX_MENU_ITEMS` kept, and nesting ends at `MAX_MENU_DEPTH` (which also ends a cycle).
 */
export function normalizeContextMenu(input: unknown): false | null | Item[] {
  if (input === false) return false;
  if (input === true || input === undefined || input === null) return null;
  if (!isObject(input) || !Array.isArray(input.items)) {
    warn('contextMenu must be true, false or { items: [...] }; using the default menu');
    return null;
  }
  let seen = 0;
  let kept = 0;
  let over = false;
  const walk = (list: unknown[], depth: number): Item[] => {
    const out: Item[] = [];
    for (let i = 0; i < list.length; i++) {
      if (++seen > MAX_MENU_ENTRIES || kept >= MAX_MENU_ITEMS) {
        over = true;
        break;
      }
      const raw = list[i];
      if (raw === 'separator') {
        out.push(SEPARATOR);
        continue;
      }
      if (typeof raw === 'string') {
        if (builtInIds.has(raw)) {
          out.push(b(raw as BuiltIn));
          kept++;
        } else {
          warn(`contextMenu: unknown item ${describe(raw)} was ignored`);
        }
        continue;
      }
      if (!isObject(raw) || typeof raw.label !== 'string' || raw.label === '') {
        warn(`contextMenu: item ${describe(raw)} needs a label and was ignored`);
        continue;
      }
      const label = raw.label.slice(0, MAX_MENU_LABEL);
      const icon = typeof raw.icon === 'string' && ICON_NAME.test(raw.icon) ? raw.icon : undefined;
      if (raw.icon !== undefined && icon === undefined) {
        warn(`contextMenu: icon ${describe(raw.icon)} is not an icon name and was ignored`);
      }
      if (Array.isArray(raw.items)) {
        if (depth >= MAX_MENU_DEPTH) {
          warn(`contextMenu: menus nest at most ${MAX_MENU_DEPTH} levels; a submenu was ignored`);
          continue;
        }
        kept++;
        const items = walk(raw.items, depth + 1);
        if (items.some((item) => item.kind !== 'separator')) {
          out.push({ kind: 'sub', label, icon, items });
        }
        continue;
      }
      if (typeof raw.id !== 'string' || raw.id === '' || raw.id.length > MAX_MENU_ID) {
        warn(
          `contextMenu: item ${describe(raw.label)} needs an id of 1 to ${MAX_MENU_ID} characters`,
        );
        continue;
      }
      out.push({
        kind: 'custom',
        id: raw.id,
        label,
        icon,
        disabled: raw.disabled === true,
        content: normalizeRef(raw.content, `contextMenu: the content of item ${describe(raw.id)}`),
      });
      kept++;
    }
    return out;
  };
  const items = walk(input.items, 1);
  if (over) warn(`contextMenu: only the first ${MAX_MENU_ITEMS} items are used`);
  return items;
}

/** The description back as JSON, for the `contextMenu` getter. */
function toJson(items: readonly Item[]): unknown[] {
  return items.map((item) =>
    item.kind === 'separator'
      ? 'separator'
      : item.kind === 'builtin'
        ? item.id
        : item.kind === 'custom'
          ? {
              id: item.id,
              label: item.label,
              ...(item.icon ? { icon: item.icon } : {}),
              ...(item.disabled ? { disabled: true } : {}),
              ...(item.content ? { content: refJson(item.content) } : {}),
            }
          : {
              label: item.label,
              ...(item.icon ? { icon: item.icon } : {}),
              items: toJson(item.items),
            },
  );
}

/** A cell value as something an event can carry: bounded and serialisable. */
export function eventValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.slice(0, MAX_EVENT_TEXT);
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString().slice(0, MAX_EVENT_TEXT);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return null;
}

interface GridElement extends HTMLElement {
  sort: AeGridSortItem[];
  filters: AeGridFilters;
  group: AeGridGroupItem[];
  tree: AeGridTree | null;
  ranges: AeGridResolvedRange[];
  cellSelection: 'range' | 'none';
  selectionMode: 'none' | 'single' | 'multiple';
  copy(options?: { headers?: boolean }): Promise<unknown>;
  paste?(text: string): unknown;
  /** Arrives with another branch; used when present. */
  cut(): unknown;
  remote: unknown;
  exportCsv(options?: Record<string, unknown>): Promise<Blob>;
  exportXlsx(options?: Record<string, unknown>): Promise<Blob>;
  exportPdf(options?: Record<string, unknown>): Promise<Blob>;
  startEditing(rowIndex: number, columnId: string): boolean;
  stopEditing(cancel?: boolean): boolean;
  // Fill and batch editing: the menu offers them while they are in use.
  fillHandle: boolean;
  editBatch: boolean;
  readonly pendingCount: number;
  commitEdits(): unknown;
  discardEdits(): unknown;
  getRow(rowIndex: number): AeGridRowInfo | null;
  setRowExpanded(rowIndex: number, expanded: boolean): boolean;
  expandAll(): void;
  collapseAll(): void;
  /** Charts slice. */
  charting?: boolean;
}

/** What the menu needs of the notes part (same slice). */
export interface MenuNotes {
  has(sourceIndex: number, columnId: string): boolean;
  show(rowIndex: number, columnId: string): boolean;
  edit(rowIndex: number, columnId: string): boolean;
  remove(rowIndex: number, columnId: string): boolean;
}

type Trigger = AeGridContextMenuEventDetail['trigger'];

/** Everything the items of one opening are decided from. */
interface Target {
  row: number;
  laid: LaidCol;
  col: Col;
  rowKind: AeGridContextMenuEventDetail['rowKind'];
  /** Source index of the row of data, or -1 (group, total and pivot rows). */
  source: number;
  cell: HTMLElement;
  detail: AeGridContextMenuTarget;
  info: AeGridRowInfo | null;
}

interface Open {
  popup: Popup;
  target: Target;
  /** What a chosen entry id stands for. */
  actions: Map<string, { builtIn: BuiltIn } | { custom: string }>;
  view: unknown;
  top: number;
  x: number;
}

export interface ContextMenuPart {
  /** The `contextMenu` property. */
  config: unknown;
  open(rowIndex: unknown, columnId: unknown, trigger?: Trigger): boolean;
  close(): void;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  /** Escape for an export from the menu, asked after every layer declined the key. */
  fallbackKey(event: KeyboardEvent): boolean;
  afterPaint(window: RenderWindow): void;
}

export function contextMenuPart(notes: MenuNotes): ContextMenuPart {
  let host: GridHost | null = null;
  const exporting = exportNotice(() => host);
  let config: false | null | Item[] = null;
  let current: Open | null = null;
  let lastWindow: RenderWindow = { firstRow: -1, lastRow: -1, firstCol: 0, lastCol: -1 };
  /** A finger resting on a cell. */
  let press: {
    pointerId: number;
    x: number;
    y: number;
    row: number;
    colId: string;
    timer: number;
    held: boolean;
  } | null = null;

  const grid = () => (host as GridHost).element as GridElement;
  const isRtl = () => getComputedStyle((host as GridHost).element).direction === 'rtl';

  // ---------------------------------------------------------------- the target

  /** The body cell an event came from; `native` when the browser's own menu belongs there. */
  function cellOf(event: Event): { row: number; colId: string } | 'native' | null {
    const h = host as GridHost;
    for (const target of event.composedPath()) {
      if (target === h.overlay) break;
      if (!(target instanceof HTMLElement)) continue;
      // Text fields (the cell editor, the note editor, filter inputs) keep the browser's menu.
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable
      ) {
        return 'native';
      }
      // A popup handles its own; a header has the column menu.
      if (target.classList.contains('popup')) return null;
      const role = target.getAttribute('role');
      if (role === 'columnheader') return null;
      // A cell of a row of the view: among the scrolling rows, or the total row in its band.
      // Cells of pinned rows are not cells of the view (their band stops the event anyway).
      if (role !== 'gridcell' || !target.classList.contains('cell') || !target.parentElement) {
        continue;
      }
      const row = h.viewIndexOf(target.parentElement);
      if (!(row >= 0) || row >= h.view.rowCount) return null;
      let colId = target.getAttribute('data-column-id');
      if (colId === null || !h.layout.byId.has(colId)) {
        // The one cell of a group or total row: the column the active cell is in, else the first.
        const active = h.active;
        colId = active ? active.col.col.id : (h.layout.cols[0]?.col.id ?? null);
      }
      if (colId === null || h.cellElement(row, colId) !== target) return null;
      return { row, colId };
    }
    return null;
  }

  function inRanges(ranges: readonly AeGridResolvedRange[], row: number, colId: string): boolean {
    const h = host as GridHost;
    const index = h.layout.byId.get(colId)?.index ?? -1;
    for (const range of ranges) {
      const start = h.layout.byId.get(range.startColumn)?.index ?? -1;
      const end = h.layout.byId.get(range.endColumn)?.index ?? -1;
      if (
        row >= range.startRow &&
        row <= range.endRow &&
        index >= Math.min(start, end) &&
        index <= Math.max(start, end) &&
        start >= 0 &&
        end >= 0
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * What a menu at this cell is about; null where there is nothing to act on: a row that is
   * still loading or failed to load (server-side rows) has no values and no id.
   */
  function describeTarget(row: number, laid: LaidCol, cell: HTMLElement): Target | null {
    const h = host as GridHost;
    const kind = h.view.kindAt(row);
    // The rows of a pivot are aggregates: they can be copied, sorted and expanded, not changed.
    const pivot = h.source.derived === true;
    const source = dataRowAt(h, row);
    let rowKind: Target['rowKind'];
    // Server slice: the groups and the total row of a server are groups and a total row here too.
    if (kind === ROW_GROUP || kind === ROW_SERVER_GROUP) rowKind = 'group';
    else if (kind === ROW_TOTAL || kind === ROW_SERVER_TOTAL) rowKind = 'total';
    else if (kind !== ROW_DATA) return null;
    else if (pivot) rowKind = 'pivot';
    else if (source < 0) return null;
    else rowKind = 'data';
    const col = laid.col;
    const info = grid().getRow(row);
    const shown = rowKind === 'pivot' ? h.view.sourceAt(row) : source;
    return {
      row,
      laid,
      col,
      rowKind,
      source,
      cell,
      info,
      detail: {
        rowIndex: row,
        rowId:
          source >= 0 ? h.source.rowId(source) : rowKind === 'pivot' ? (info?.rowId ?? null) : null,
        columnId: col.id,
        value: shown >= 0 && !col.special ? eventValue(h.value(shown, col)) : null,
        ranges: grid().ranges,
      },
    };
  }

  // ---------------------------------------------------------------- items

  /** Label and state of a built-in item for this target; null when the item is left out. */
  function builtIn(id: BuiltIn, t: Target): Omit<MenuEntry, 'id'> | null {
    const h = host as GridHost;
    const g = grid();
    const msg = h.msg;
    const data = t.rowKind === 'data' && t.source >= 0;
    const pivot = t.rowKind === 'pivot';
    /** A cell of a row of data: what editing, notes, fill and filtering by value act on. */
    const cell = data && !t.col.special;
    const ranged = t.detail.ranges.length > 0;
    /** A cell that shows a value of a column (a pivot cell too): what is copied; its column. */
    const column = (data || pivot) && !t.col.special;
    /**
     * Whether Cut, Clear and Fill could change anything: in a range, when one of its cells can
     * be edited; on one cell, when that cell can (not a calculated or read-only one).
     */
    const changeable = ranged
      ? !pivot && rangesChangeable(t.detail.ranges)
      : cell && t.col.editable && t.cell.getAttribute('aria-readonly') !== 'true';
    switch (id) {
      // charts slice: offered while the grid's `charting` is on.
      case 'chart':
        return g.charting === true && column ? { label: msg('menuChart') } : null;
      case 'chartColumn':
      case 'chartBar':
      case 'chartLine':
      case 'chartArea':
      case 'chartPie':
      case 'chartDonut':
      case 'chartScatter':
        return g.charting === true && column ? { label: msg(CHART_LABELS[id]) } : null;
      case 'copy':
        return { label: msg('contextCopy'), disabled: !column && !ranged };
      case 'copyWithHeaders':
        return { label: msg('contextCopyWithHeaders'), disabled: !column && !ranged };
      case 'cut':
        if (pivot || (!data && !ranged)) return null;
        return { label: msg('contextCut'), disabled: !changeable };
      case 'paste':
        if (!data || typeof g.paste !== 'function' || !canReadClipboard()) return null;
        return { label: msg('contextPaste'), disabled: !cell };
      case 'export':
        return { label: msg('contextExport') };
      case 'exportCsv':
        return { label: msg(exportsRange(t) ? 'contextExportCsvRange' : 'contextExportCsv') };
      case 'exportXlsx':
        return { label: msg(exportsRange(t) ? 'contextExportXlsxRange' : 'contextExportXlsx') };
      case 'exportPdf':
        return { label: msg(exportsRange(t) ? 'contextExportPdfRange' : 'contextExportPdf') };
      case 'editCell':
        if (!data) return null;
        return {
          label: msg('contextEditCell'),
          disabled: !cell || !t.col.editable || t.cell.getAttribute('aria-readonly') === 'true',
        };
      case 'clearCells':
        if (pivot || (!data && !ranged)) return null;
        return {
          label: msg(ranged ? 'contextClearCells' : 'contextClearCell'),
          disabled: !changeable,
        };
      case 'fillDown':
      case 'fillRight':
        // The keyboard fill (Ctrl/⌘+D, Ctrl/⌘+R), offered while the fill handle is.
        if (!data || !g.fillHandle) return null;
        return {
          label: msg(id === 'fillDown' ? 'contextFillDown' : 'contextFillRight'),
          disabled: !cell || !changeable,
        };
      case 'commitEdits':
      case 'discardEdits':
        // Batch editing: both end the batch, so both are offered on every row while it is on.
        if (!g.editBatch) return null;
        return {
          label: msg(id === 'commitEdits' ? 'contextCommitEdits' : 'contextDiscardEdits'),
          // Edits are written into rows of the data, which a pivot does not show: discard works
          // there, commit waits until the rows are back.
          disabled: g.pendingCount === 0 || (pivot && id === 'commitEdits'),
        };
      case 'selectAll':
        return {
          label: msg('contextSelectAll'),
          disabled: g.cellSelection !== 'range' && g.selectionMode !== 'multiple',
        };
      case 'showNote':
        if (!data) return null;
        return { label: msg('contextShowNote'), disabled: !cell || !hasNote(t) };
      case 'editNote':
        if (!data) return null;
        return {
          label: msg(hasNote(t) ? 'contextEditNote' : 'contextAddNote'),
          disabled: !cell,
          opensDialog: true,
        };
      case 'deleteNote':
        if (!data) return null;
        return { label: msg('contextDeleteNote'), disabled: !cell || !hasNote(t) };
      case 'expand':
      case 'collapse': {
        if (!grouped()) return null;
        const state = expansion(t);
        const want = id === 'expand';
        return {
          label: msg(want ? 'contextExpand' : 'contextCollapse'),
          disabled: state === null || state === want,
        };
      }
      case 'expandAll':
        return grouped() ? { label: msg('contextExpandAll') } : null;
      case 'collapseAll':
        return grouped() ? { label: msg('contextCollapseAll') } : null;
      case 'pin':
        return column ? { label: msg('contextPin') } : null;
      case 'pinLeft':
      case 'pinRight':
      case 'unpin': {
        if (!column) return null;
        const pin = pinOf(t.col.id);
        if (id === 'unpin') return { label: msg('menuUnpin'), disabled: !pin };
        const side = id === 'pinLeft' ? 'left' : 'right';
        return {
          label: msg(side === 'left' ? 'menuPinLeft' : 'menuPinRight'),
          checked: pin === side,
        };
      }
      case 'hideColumn': {
        if (!column) return null;
        const state = h.columnState();
        return {
          label: msg('contextHideColumn'),
          disabled: state.columnOrder.length - state.hidden.length <= 1,
        };
      }
      case 'autoSizeColumn':
        return column ? { label: msg('menuAutoSize'), disabled: !t.col.resizable } : null;
      case 'sort':
        return column ? { label: msg('contextSort'), disabled: !t.col.sortable } : null;
      case 'sortAscending':
      case 'sortDescending': {
        if (!column) return null;
        const direction = id === 'sortAscending' ? 'asc' : 'desc';
        return {
          label: msg(direction === 'asc' ? 'menuSortAscending' : 'menuSortDescending'),
          checked: g.sort.find((item) => item.column === t.col.id)?.direction === direction,
          disabled: !t.col.sortable,
        };
      }
      case 'clearSort':
        if (!column) return null;
        return {
          label: msg('menuClearSort'),
          disabled: !g.sort.some((item) => item.column === t.col.id),
        };
      case 'filterByValue':
        // The generated columns of a pivot cannot be filtered or grouped.
        return cell ? { label: msg('contextFilterByValue'), disabled: !t.col.filterable } : null;
      case 'clearColumnFilter':
        return cell
          ? { label: msg('contextClearColumnFilter'), disabled: !g.filters[t.col.id] }
          : null;
      case 'groupByColumn': {
        // Rows from a server are not grouped by the grid.
        if (!cell || g.tree || g.remote) return null;
        const on = g.group.some((item) => item.column === t.col.id);
        return { label: msg(on ? 'menuUngroup' : 'menuGroup') };
      }
    }
  }

  const grouped = () =>
    grid().group.length > 0 || grid().tree !== null || (host as GridHost).source.derived === true;
  const hasNote = (t: Target) => t.source >= 0 && notes.has(t.source, t.col.id);
  /**
   * Whether the user may change any cell of the ranges, asked the way the edit itself is checked
   * (`GridHost.checkUserEdit`): a read-only column, a calculated column, a read-only row and the
   * row id say no. Ranges of more cells than are looked at here answer by their columns.
   */
  const rangesChangeable = (ranges: readonly AeGridResolvedRange[]): boolean => {
    const h = host as GridHost;
    let left = MAX_CHECKED_CELLS;
    for (const range of ranges) {
      const from = h.layout.byId.get(range.startColumn);
      const to = h.layout.byId.get(range.endColumn);
      if (!from || !to) continue;
      const cols: Col[] = [];
      for (let c = Math.min(from.index, to.index); c <= Math.max(from.index, to.index); c++) {
        const col = h.layout.cols[c].col;
        if (col.editable && !col.special) cols.push(col);
      }
      if (cols.length === 0) continue;
      const bottom = Math.min(range.endRow, h.view.rowCount - 1);
      for (let row = Math.max(0, range.startRow); row <= bottom; row++) {
        if (left <= 0) return true;
        left--;
        const source = h.view.kindAt(row) === ROW_DATA ? h.view.sourceAt(row) : -1;
        if (source < 0 || !h.source.isLoaded(source)) continue;
        for (const col of cols) {
          left--;
          const check = h.checkUserEdit({ source, col, value: null, text: '' });
          // A value the editor's rules refuse is still a cell the user may change.
          if (check.ok || check.reason !== 'read-only') return true;
        }
      }
    }
    return false;
  };
  const canReadClipboard = () =>
    typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';
  /** A range of more than one cell is what the export items write; otherwise the whole view. */
  const exportsRange = (t: Target) =>
    t.detail.ranges.some(
      (range) => range.startRow !== range.endRow || range.startColumn !== range.endColumn,
    );

  function pinOf(columnId: string): 'left' | 'right' | null {
    const pinned = (host as GridHost).columnState().pinned;
    return pinned.left.includes(columnId)
      ? 'left'
      : pinned.right.includes(columnId)
        ? 'right'
        : null;
  }

  /** Whether the row is open; null when it cannot be opened or closed. */
  function expansion(t: Target): boolean | null {
    const info = t.info;
    if (!info) return null;
    if (info.kind === 'group') return info.group.expanded;
    if (info.kind === undefined && info.tree && info.tree.childCount > 0) return info.tree.expanded;
    return null;
  }

  /** The description as menu entries for this target, with what each entry id stands for. */
  function entriesFor(t: Target): { items: MenuItems; actions: Open['actions'] } {
    const actions: Open['actions'] = new Map();
    let serial = 0;
    const build = (items: readonly Item[], depth: number): Array<MenuEntry | null> => {
      const out: Array<MenuEntry | null> = [];
      for (const item of items) {
        if (item.kind === 'separator') {
          out.push(null);
          continue;
        }
        const id = `i${++serial}`;
        if (item.kind === 'custom') {
          actions.set(id, { custom: item.id });
          const entry: MenuEntry = {
            id,
            label: item.label,
            icon: item.icon,
            disabled: item.disabled,
          };
          // Components slice: the page's content in the item, while the page allows it.
          if (item.content) {
            entry.fill = menuItemContent(host as GridHost, item.content, {
              id: item.id,
              label: item.label,
              disabled: item.disabled,
              target: t.detail,
              choose: () => choose(id),
              close: () => close(true),
            });
          }
          out.push(entry);
          continue;
        }
        if (item.kind === 'sub') {
          const children = build(item.items, depth + 1);
          if (children.some((child) => child !== null)) {
            out.push({ id, label: item.label, icon: item.icon, items: children });
          }
          continue;
        }
        const entry = builtIn(item.id, t);
        if (!entry) continue;
        const sub = SUBMENUS[item.id];
        if (sub) {
          if (depth >= MAX_MENU_DEPTH) continue;
          const children = build(sub.map(b), depth + 1);
          if (!children.some((child) => child !== null)) continue;
          out.push({ ...entry, id, items: entry.disabled ? undefined : children });
          continue;
        }
        actions.set(id, { builtIn: item.id });
        out.push({ ...entry, id });
      }
      return out;
    };
    return { items: build(config || DEFAULT_ITEMS, 1), actions };
  }

  // ---------------------------------------------------------------- actions

  function setSortOf(col: Col, direction: 'asc' | 'desc' | null): void {
    const sort = grid().sort;
    const at = sort.findIndex((item) => item.column === col.id);
    let next: AeGridSortItem[];
    if (direction === null || (at >= 0 && sort[at].direction === direction)) {
      next = sort.filter((item) => item.column !== col.id);
    } else if (at >= 0) {
      next = sort.map((item) => (item.column === col.id ? { ...item, direction } : item));
    } else {
      next = [{ column: col.id, direction }];
    }
    (host as GridHost).setSort(next, 'user');
  }

  /** The filter that keeps the rows whose cell in this column equals this one's. */
  function filterFor(t: Target): AeGridFilter {
    // The stored value, not a staged one: filters run over what `data` holds until a commit, so
    // filtering by a pending value would hide the very row the menu was opened on.
    const value = (host as GridHost).source.value(t.source, t.col);
    const blank =
      value === null ||
      value === undefined ||
      value === '' ||
      (typeof value === 'number' && value !== value);
    switch (t.col.type) {
      case 'number':
        if (blank) return { kind: 'number', op: 'blank' };
        return {
          kind: 'number',
          op: 'equals',
          value: typeof value === 'bigint' ? value.toString() : (value as number | string),
        };
      case 'date':
        if (blank) return { kind: 'date', op: 'blank' };
        return {
          kind: 'date',
          op: 'equals',
          value: value instanceof Date ? value.getTime() : (value as string | number),
        };
      case 'boolean': {
        // As the pipeline reads the column: true, 1 and 'true' are yes, false, 0 and 'false'
        // are no, and everything else is an empty cell to a filter.
        const key = toBooleanKey(value);
        return { kind: 'set', values: [key === 1 ? true : key === 0 ? false : null] };
      }
      default:
        if (blank) return { kind: 'text', op: 'blank' };
        return { kind: 'text', op: 'equals', value: String(value), caseSensitive: true };
    }
  }

  /** A key press on the active cell, for operations that only the keyboard path offers. */
  function pressKey(key: string, init: KeyboardEventInit = {}): void {
    const h = host as GridHost;
    const active = h.active;
    const cell = active ? h.cellElement(active.row, active.col.col.id) : null;
    cell?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      }),
    );
  }

  function exportWith(format: 'csv' | 'xlsx' | 'pdf', t: Target): void {
    const h = host as GridHost;
    const g = grid();
    const scope = exportsRange(t) ? 'range' : 'view';
    const downloadFileName = h.msg('contextExportFileName');
    // The person at the grid sees what the export does and can stop it (export-notice.ts).
    exporting.run(format, (signal) => {
      const options = { scope, downloadFileName, signal };
      return format === 'csv'
        ? g.exportCsv(options)
        : format === 'pdf'
          ? // The page limit is named: the notice tells the person at the grid when it cut
            // the file, and the console is not told what the menu itself asked for.
            g.exportPdf({ ...options, maxPages: PDF_DEFAULT_MAX_PAGES })
          : g.exportXlsx(options);
    });
  }

  function run(id: BuiltIn, t: Target): void {
    const h = host as GridHost;
    const g = grid();
    const col = t.col;
    const name = col.header || col.id;
    switch (id) {
      // charts slice
      case 'chartColumn':
      case 'chartBar':
      case 'chartLine':
      case 'chartArea':
      case 'chartPie':
      case 'chartDonut':
      case 'chartScatter':
        chartsOf(h)?.create({ type: id.slice(5).toLowerCase() }, 'user');
        break;
      case 'copy':
        void g.copy();
        break;
      case 'copyWithHeaders':
        void g.copy({ headers: true });
        break;
      case 'cut':
        void g.cut();
        break;
      case 'paste': {
        const source = h.source;
        navigator.clipboard.readText().then(
          (text) => {
            // The data may have been replaced while the browser asked for permission.
            if (host === h && h.source === source && text) g.paste?.(text);
          },
          () => announce(h.msg('contextPasteBlocked')),
        );
        break;
      }
      case 'exportCsv':
        exportWith('csv', t);
        break;
      case 'exportXlsx':
        exportWith('xlsx', t);
        break;
      case 'exportPdf':
        exportWith('pdf', t);
        break;
      case 'editCell':
        g.startEditing(t.row, col.id);
        break;
      case 'clearCells':
        // The Delete key is the one path that clears cells (with its events and undo step).
        pressKey('Delete');
        break;
      case 'fillDown':
        // The key is the one path that fills without the handle (its event and undo step).
        pressKey('d', { ctrlKey: true });
        break;
      case 'fillRight':
        pressKey('r', { ctrlKey: true });
        break;
      case 'commitEdits':
        g.commitEdits();
        break;
      case 'discardEdits':
        g.discardEdits();
        break;
      case 'selectAll':
        pressKey('a', { ctrlKey: true });
        break;
      case 'showNote':
        notes.show(t.row, col.id);
        break;
      case 'editNote':
        notes.edit(t.row, col.id);
        break;
      case 'deleteNote':
        notes.remove(t.row, col.id);
        break;
      case 'expand':
        g.setRowExpanded(t.row, true);
        break;
      case 'collapse':
        g.setRowExpanded(t.row, false);
        break;
      case 'expandAll':
        g.expandAll();
        break;
      case 'collapseAll':
        g.collapseAll();
        break;
      case 'pinLeft':
      case 'pinRight': {
        const side = id === 'pinLeft' ? 'left' : 'right';
        const pinned = pinOf(col.id) === side;
        if (setColumnPinned(h, col.id, pinned ? null : side, 'user')) {
          announce(
            h.msg(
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
        if (setColumnPinned(h, col.id, null, 'user')) {
          announce(h.msg('columnUnpinned', { column: name }));
        }
        break;
      case 'hideColumn':
        if (setColumnsHidden(h, [col.id], true, 'user').length) {
          announce(h.msg('columnHidden', { column: name }));
        }
        break;
      case 'autoSizeColumn':
        autoSizeColumns(h, [col.id], lastWindow, 'user');
        break;
      case 'sortAscending':
        setSortOf(col, 'asc');
        break;
      case 'sortDescending':
        setSortOf(col, 'desc');
        break;
      case 'clearSort':
        setSortOf(col, null);
        break;
      case 'filterByValue':
        h.setFilters({ ...g.filters, [col.id]: filterFor(t) }, 'user');
        break;
      case 'clearColumnFilter': {
        const next = g.filters;
        delete next[col.id];
        h.setFilters(next, 'user');
        break;
      }
      case 'groupByColumn': {
        const group = g.group;
        const on = group.some((item) => item.column === col.id);
        h.setGroup(
          on ? group.filter((item) => item.column !== col.id) : [...group, { column: col.id }],
          'user',
        );
        announce(h.msg(on ? 'ungroupedBy' : 'groupedBy', { column: name }));
        break;
      }
      default:
        // `export`, `pin` and `sort` are submenus: they open, they do not act.
        break;
    }
  }

  function choose(entryId: string): void {
    const h = host;
    const opened = current;
    if (!h || !opened) return;
    const action = opened.actions.get(entryId);
    const t = opened.target;
    opened.popup.close(false);
    if (!action) return;
    // The menu may have been open while the rows changed under it: its row is then another.
    const stale = h.view !== opened.view || h.cellElement(t.row, t.col.id) !== t.cell;
    if (!stale) h.setActive(t.row, t.col.id, true, false);
    const custom = 'custom' in action;
    const detail: AeGridContextMenuActionEventDetail = {
      ...t.detail,
      id: custom ? action.custom : action.builtIn,
      builtIn: !custom,
    };
    if (!h.emit('ae-grid-context-menu-action', detail, true)) return;
    if (!custom && !stale) run(action.builtIn, t);
  }

  // ---------------------------------------------------------------- opening and closing

  function close(restoreFocus: boolean): void {
    current?.popup.close(restoreFocus);
  }

  function open(
    rowIndex: unknown,
    columnId: unknown,
    trigger: Trigger = 'api',
    point?: { x: number; y: number },
  ): boolean {
    const h = host;
    if (!h || config === false) return false;
    if (
      typeof rowIndex !== 'number' ||
      !Number.isInteger(rowIndex) ||
      typeof columnId !== 'string'
    ) {
      return false;
    }
    const row = rowIndex;
    if (row < 0 || row >= h.view.rowCount) return false;
    // An open editor commits first; one that holds an invalid value stays, and no menu opens.
    if (!grid().stopEditing()) return false;
    if (row >= h.view.rowCount) return false;
    const laid = h.layout.byId.get(columnId);
    if (!laid) return false;
    close(false);
    // Outside the selected ranges the menu is about this cell alone.
    const ranges = grid().ranges;
    if (ranges.length > 0 && !inRanges(ranges, row, columnId)) h.setCellRanges([], 'user');
    // Active, so the cell stays rendered while the menu is open; a pointer does not scroll it.
    h.setActive(row, columnId, false, trigger === 'keyboard' || trigger === 'api');
    const cell = h.cellElement(row, columnId);
    if (!cell) return false;
    const target = describeTarget(row, laid, cell);
    if (!target) return false;
    const request: AeGridContextMenuEventDetail = {
      ...target.detail,
      rowKind: target.rowKind,
      trigger,
    };
    if (!h.emit('ae-grid-context-menu', request, true)) return false;
    // A listener may have changed the grid: read the cell again.
    if (h.cellElement(row, columnId) !== cell || !cell.isConnected) return false;
    const { items, actions } = entriesFor(target);
    if (!items.some((item) => item !== null)) return false;
    const menu = buildMenu(items, choose, () => close(true));
    const opened: Open = {
      target,
      actions,
      view: h.view,
      top: h.virtualTop,
      x: h.scrollX,
      popup: openPopup({
        hostCell: cell,
        anchor: () => {
          if (!cell.isConnected) return null;
          if (point) return new DOMRect(point.x, point.y, 0, 0);
          // Under the cell, a little in from its start edge.
          const rect = cell.getBoundingClientRect();
          const inset = Math.min(12, rect.width / 2);
          return new DOMRect(rect.left + inset, rect.top, rect.width - 2 * inset, rect.height);
        },
        role: 'menu',
        label: h.msg('contextMenuLabel'),
        part: 'menu context-menu',
        content: menu.el,
        rtl: isRtl(),
        onClose: (restoreFocus) => {
          menu.release();
          if (current === opened) current = null;
          if (!restoreFocus || host !== h) return;
          const active = h.active;
          if (active) h.setActive(active.row, active.col.col.id, true, false);
        },
      }),
    };
    current = opened;
    menu.focusFirst();
    return true;
  }

  // ---------------------------------------------------------------- input

  const onContextMenu = (event: MouseEvent): void => {
    const h = host;
    if (!h || config === false || event.defaultPrevented) return;
    // Shift, or Ctrl with the secondary button, asks for the browser's own menu.
    if (event.shiftKey || (event.ctrlKey && event.button === 2)) return;
    const at = cellOf(event);
    if (at === null || at === 'native') return;
    if ((event as PointerEvent).pointerType === 'touch') {
      // A finger: the menu opens when it is lifted (see `pointerdown`), never the browser's.
      event.preventDefault();
      if (press) press.held = true;
      return;
    }
    // An event made by the keyboard has no pointer position; the menu opens at the cell.
    const pointer = event.button >= 0 && (event.clientX !== 0 || event.clientY !== 0);
    const opened = open(
      at.row,
      at.colId,
      pointer ? 'pointer' : 'keyboard',
      pointer ? { x: event.clientX, y: event.clientY } : undefined,
    );
    // Not opened (a listener declined, or there is nothing to show): the browser's menu is left alone.
    if (opened) event.preventDefault();
  };

  function endPress(): void {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    window.removeEventListener('pointermove', onPressMove);
    window.removeEventListener('pointerup', onPressUp);
    window.removeEventListener('pointercancel', endPress);
  }

  function onPressMove(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return;
    // A finger that travels pans, or drags a range: no menu.
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP) endPress();
  }

  function onPressUp(event: PointerEvent): void {
    const held = press;
    if (!held || event.pointerId !== held.pointerId) return;
    endPress();
    if (!held.held) return;
    // After the compatibility mouse events and the click of this touch, which would close it.
    setTimeout(() => {
      if (host) open(held.row, held.colId, 'touch', { x: held.x, y: held.y });
    }, 0);
  }

  /**
   * A finger pressed a cell. The grid's layers are not asked for presses on rows that are not data
   * rows, so this listens itself; it claims nothing.
   */
  const onPointerDown = (event: PointerEvent): void => {
    endPress();
    if (!host || config === false || event.pointerType !== 'touch' || !event.isPrimary) return;
    const at = cellOf(event);
    if (at === null || at === 'native') return;
    const started = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      row: at.row,
      colId: at.colId,
      held: false,
      timer: window.setTimeout(() => {
        started.held = true;
      }, LONG_PRESS),
    };
    press = started;
    window.addEventListener('pointermove', onPressMove);
    window.addEventListener('pointerup', onPressUp);
    window.addEventListener('pointercancel', endPress);
  };

  return {
    get config() {
      return config === false ? false : config === null ? true : { items: toJson(config) };
    },
    set config(value: unknown) {
      config = normalizeContextMenu(value);
      if (config === false) close(false);
    },

    open: (rowIndex, columnId, trigger) => open(rowIndex, columnId, trigger),

    close() {
      const h = host;
      if (!h || !current) return;
      const root = h.overlay.getRootNode() as ShadowRoot;
      close(current.popup.el.contains(root.activeElement));
    },

    connect(next) {
      host = next;
      next.overlay.addEventListener('contextmenu', onContextMenu);
      next.overlay.addEventListener('pointerdown', onPointerDown);
    },

    disconnect() {
      endPress();
      close(false);
      exporting.disconnect();
    },

    fallbackKey(event) {
      // Escape from a cell stops an export from the menu whose notice shows.
      return (
        event.key === 'Escape' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        exporting.escape()
      );
    },

    keydown(event, active) {
      if (!active || active.row < 0 || config === false) return false;
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      if (!((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu')) return false;
      return open(active.row, active.col.col.id, 'keyboard');
    },

    afterPaint(window) {
      lastWindow = window;
      const h = host;
      const opened = current;
      if (!h || !opened) return;
      const t = opened.target;
      // The menu belongs to a cell at a place: scrolling, or new rows, end it.
      if (
        !opened.popup.el.isConnected ||
        h.view !== opened.view ||
        h.virtualTop !== opened.top ||
        h.scrollX !== opened.x ||
        h.cellElement(t.row, t.col.id) !== t.cell
      ) {
        const root = h.overlay.getRootNode() as ShadowRoot;
        close(opened.popup.el.isConnected && opened.popup.el.contains(root.activeElement));
      }
    },
  };
}
