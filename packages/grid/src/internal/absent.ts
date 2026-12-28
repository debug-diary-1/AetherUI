/**
 * Stand-ins for feature layers that the page did not load.
 *
 * The grid talks to some layers by name: it hands them a property, asks them what to show, or
 * forwards a method call. A page that imports `@aetherui-kit/grid/core` and only some features
 * has no layer behind the other names. Each stand-in here answers as its feature does while it
 * is switched off, so the element's code is the same with and without the feature, and reports
 * once, with the entry point to import, when the page asks for the feature itself (a property set
 * to something other than "off", or a method that only the feature can carry out).
 *
 * Only types are imported from the features, so this module adds none of their code.
 */
import type { AdvancedFilterLayer } from './advanced-filter.js';
import type { ChartsLayer } from './charts.js';
import type { ColumnGroupsLayer } from './column-groups.js';
import type { ComponentsLayer } from './components-layer.js';
import type { ContextFindNotesLayer } from './context-find-notes.js';
import type { DetailLayer } from './detail.js';
import type { FormulasLayer } from './formulas.js';
import type { GroupingLayer } from './grouping.js';
import type { LayerName } from './layers.js';
import type { PageSource, PaginationLayer } from './pagination.js';
import type { PinnedRowsLayer } from './pinned-rows.js';
import type { PivotLayer } from './pivot.js';
import type { RangesApi } from './ranges.js';
import type { RemoteLayer } from './remote.js';
import type { RowTransferLayer } from './row-transfer.js';
import type { SheetLayer } from './sheet.js';
import type { SideBarLayer } from './side-bar.js';
import { warn } from './warn.js';

/** The file under `features/` that registers a layer. */
const entryOf = (name: LayerName) => (name === 'pinnedRows' ? 'pinned-rows' : name);

/** Say once that `what` needs a feature the page did not load. */
export function notLoaded(name: LayerName, what: string): void {
  warn(
    `${what} needs the "${entryOf(name)}" feature, which is not loaded: import "@aetherui-kit/grid/features/${entryOf(name)}" before the grid is created`,
  );
}

/** A rejection for a method that returns a promise and cannot do its work. */
function refused<T>(name: LayerName, what: string): Promise<T> {
  notLoaded(name, what);
  return Promise.reject(
    new Error(`[ae-grid] ${what} needs the "${entryOf(name)}" feature, which is not loaded`),
  );
}

/** Whether a property value asks for the feature: anything but null, false, '' or an empty list or object. */
function asksFor(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/** A property setter of a missing feature: silent for "off", a report otherwise. */
const setter = (name: LayerName, property: string) => (value: unknown) => {
  if (asksFor(value)) notLoaded(name, `\`${property}\``);
};

const connect = () => {};

export const absentPivot: PivotLayer = {
  name: 'pivot',
  connect,
  pivot: () => null,
  setPivot: setter('pivot', 'pivot'),
  active: () => false,
  setSuspended: () => {},
  headerGroups: () => null,
  shown: null,
  sortColumn: () => undefined,
  holdColumnState: () => false,
  formatWith: () => {},
  describeColumns: () => [],
  describeRow: () => null,
  setExternal: () => [],
};

export const absentGrouping: GroupingLayer = {
  name: 'grouping',
  connect,
  group: () => [],
  setGroup: setter('grouping', 'group'),
  grandTotal: false,
  setGrandTotal: (on) => {
    if (on) notLoaded('grouping', '`grandTotal`');
  },
  setAll: () => {},
  setRowExpanded: () => false,
  setGroupExpanded: () => {},
  describeRow: () => null,
  tree: null,
  setTree: setter('grouping', 'tree'),
  treeInfo: () => null,
  setPivoting: () => {},
  treeIssues: null,
};

const noPages: PageSource = {
  info: () => null,
  goTo: () => false,
  setSize: () => false,
};

export const absentRemote: RemoteLayer = {
  name: 'remote',
  connect,
  config: null,
  configure: setter('remote', 'remote'),
  source: () => null,
  view: null,
  run: () => null,
  provide: () => false,
  fail: () => false,
  purge: () => {},
  provideValues: () => false,
  serves: () => ({ group: false, tree: false, pivot: false }),
  levels: false,
  refreshLevel: () => false,
  setAll: () => {},
  setRowExpanded: () => false,
  setPathExpanded: () => {},
  describeRow: () => null,
  treeInfo: () => null,
  pivotInfo: () => null,
  applyChanges: () => ({ added: 0, updated: 0, removed: 0, missed: 0 }),
  setPaging: () => false,
  paging: noPages,
  onPage: null,
  bindPivot: () => {},
  askRows: () => -1,
  cancelAsk: () => {},
};

export const absentRanges: RangesApi = {
  mode: 'none',
  clipboardOptions: {},
  getRanges: () => [],
  setRanges: setter('ranges', 'ranges'),
  copy: () => refused('ranges', '`copy()`'),
  cut: () => refused('ranges', '`cut()`'),
  paste: () => {
    notLoaded('ranges', '`paste()`');
    return null;
  },
  exportCsv: () => refused('ranges', '`exportCsv()`'),
  exportXlsx: () => refused('ranges', '`exportXlsx()`'),
  exportPdf: () => refused('ranges', '`exportPdf()`'),
};

export const absentCharts: ChartsLayer = {
  name: 'charts',
  connect,
  get: () => [],
  set: setter('charts', 'charts'),
  create: () => {
    notLoaded('charts', '`createChart()`');
    return null;
  },
  update: () => false,
  remove: () => false,
  data: () => Promise.resolve(null),
  export: () => Promise.resolve(null),
  focus: () => false,
  settled: () => null,
};

export const absentFormulas: FormulasLayer = {
  name: 'formulas',
  connect,
  attach: () => {},
  wrap: (source) => source,
  issues: () => [],
};

export const absentPagination: PaginationLayer = {
  name: 'pagination',
  connect,
  get: () => false,
  set: (value) => {
    if (asksFor(value)) notLoaded('pagination', '`pagination`');
    return false;
  },
  setSource: () => {},
  forServer: () => null,
  sourceChanged: () => {},
  info: () => null,
  goTo: () => false,
  window: () => null,
  fitted: false,
  follow: () => {},
  place: (_view, row) => row,
  clampKey: (_from, to) => to,
};

export const absentDetail: DetailLayer = {
  name: 'detail',
  connect,
  config: null,
  configure: setter('detail', 'detail'),
  setExpanded: () => false,
  isExpanded: () => false,
  element: () => null,
  retext: () => {},
  bindRequester: () => {},
  refresh: () => {},
  rowsMoved: () => {},
};

export const absentSideBar: SideBarLayer = {
  name: 'side-bar',
  connect,
  get: () => false,
  set: setter('side-bar', 'sideBar'),
};

export const absentRowTransfer: RowTransferLayer = {
  name: 'row-transfer',
  connect,
  get: () => false,
  set: setter('row-transfer', 'rowDrop'),
};

export const absentPinnedRows: PinnedRowsLayer = {
  name: 'pinnedRows',
  connect,
  config: { top: [], bottom: [] },
  configure: (input) => {
    const rows = input as { top?: unknown; bottom?: unknown } | null;
    if (rows && (asksFor(rows.top) || asksFor(rows.bottom)))
      notLoaded('pinnedRows', '`pinnedRows`');
  },
  cell: () => null,
};

export const absentComponents: ComponentsLayer = {
  name: 'components',
  connect,
  get statusItems(): unknown {
    return [];
  },
  set statusItems(value: unknown) {
    setter('components', 'statusItems')(value);
  },
  get overlays(): unknown {
    return {};
  },
  set overlays(value: unknown) {
    setter('components', 'overlays')(value);
  },
};

export const absentAdvancedFilter: AdvancedFilterLayer = {
  name: 'advanced-filter',
  connect,
  onChange: null,
  get: () => null,
  set: setter('advanced-filter', 'advancedFilter'),
  getBar: () => false,
  setBar: (on) => {
    if (on) notLoaded('advanced-filter', '`advancedFilterBar`');
  },
  getRowFilter: () => null,
  setRowFilter: setter('advanced-filter', 'rowFilter'),
  open: () => notLoaded('advanced-filter', '`openAdvancedFilter()`'),
  close: () => {},
};

export const absentColumnGroups: ColumnGroupsLayer = {
  name: 'column-groups',
  connect,
  onToggle: null,
  setGroups: setter('column-groups', 'columnGroups'),
  setGenerated: () => {},
  groups: () => [],
  pathOf: () => [],
  suppressed: () => new Set<string>(),
  setCollapsed: () => false,
  collapsedIds: () => [],
};

/** A part of a missing layer: its hooks do nothing. */
const idlePart = {
  connect,
  disconnect: () => {},
  keydown: () => false,
  fallbackKey: () => false,
  afterPaint: () => {},
};

export const absentContextFindNotes: ContextFindNotesLayer = {
  name: 'context-find-notes',
  connect,
  menu: {
    ...idlePart,
    // No menu of the grid's: the browser's own stays, as with `contextMenu = false`.
    get config(): unknown {
      return false;
    },
    set config(value: unknown) {
      // `true` is the default of the property, so only a menu given as data is a request.
      if (value !== true) setter('context-find-notes', 'contextMenu')(value);
    },
    open: () => {
      notLoaded('context-find-notes', '`openContextMenu()`');
      return false;
    },
    close: () => {},
  },
  finder: {
    ...idlePart,
    get find() {
      return null;
    },
    set find(value) {
      setter('context-find-notes', 'find')(value);
    },
    step: () => {},
    open: () => notLoaded('context-find-notes', '`openFind()`'),
    close: () => {},
    decorate: () => {},
  },
  notes: {
    ...idlePart,
    get list() {
      return [];
    },
    set list(value) {
      setter('context-find-notes', 'notes')(value);
    },
    has: () => false,
    show: () => false,
    edit: () => false,
    remove: () => false,
    close: () => {},
    decorate: () => {},
    rowNotes: () => null,
  },
};

export const absentSheet: SheetLayer = {
  name: 'sheet',
  connect,
  fill: {
    ...idlePart,
    get enabled() {
      return false;
    },
    set enabled(value) {
      if (value) notLoaded('sheet', '`fillHandle`');
    },
    // The property's default is on; it only matters with a fill handle.
    doubleClick: true,
    pointerdown: () => {},
  },
  batch: {
    ...idlePart,
    get on() {
      return false;
    },
    set on(value) {
      if (value) notLoaded('sheet', '`batchEdit`');
    },
    count: 0,
    value: (sourceIndex, col, data) => data.value(sourceIndex, col),
    stage: () => null,
    pending: () => [],
    commit: () => ({ committed: 0, rejected: [], canceled: false }),
    discard: () => 0,
  },
  cells: {
    ...idlePart,
    get custom() {
      return false;
    },
    set custom(value) {
      if (value) notLoaded('sheet', '`allowCustomRenderers`');
    },
    label: (_sourceIndex, _col, text) => text,
  },
};
