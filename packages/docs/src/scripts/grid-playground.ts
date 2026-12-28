// The Grid playground: wires the controls of GridPlayground.astro to its three grids.
// Every feature is switched on by setting a property of the grid to plain data; the page's own
// code is the wiring, the sample rows and the answers of the pretend server.

import type {
  AeGrid,
  AeGridCellActionEventDetail,
  AeGridCellEditEventDetail,
  AeGridChart,
  AeGridColumn,
  AeGridColumnarData,
  AeGridContextMenuActionEventDetail,
  AeGridContextMenuEventDetail,
  AeGridCopyEventDetail,
  AeGridCutEventDetail,
  AeGridExportEventDetail,
  AeGridExportProgressEventDetail,
  AeGridExportStartEventDetail,
  AeGridFillEventDetail,
  AeGridFindEventDetail,
  AeGridNoteChangeEventDetail,
  AeGridRowDragEndEventDetail,
  AeGridRowDropEventDetail,
  AeGridRowId,
  AeGridRowMoveEventDetail,
  AeGridRowsRequestEventDetail,
  AeGridSortItem,
  AeGridView,
} from '@aetherui-kit/grid';
import { defineAeGrid } from '@aetherui-kit/grid';
import {
  CHARTS,
  CHART_SETS,
  COLUMN_GROUPS,
  DERIVED,
  FILTERS,
  GERMAN,
  GROUPS,
  LOW_TIP,
  MERGED,
  MERGE_SORT,
  PIVOTS,
  cellMenu,
  miles,
  money,
  sampleNotes,
  tripColumns,
  when,
  whole,
} from './grid-playground-config';
import { csvToData, generateTrips, type Trips } from './grid-playground-data';
import { createTripServer, type TripServer } from './grid-playground-server';

// Registers <ae-grid>; doing so again is harmless.
defineAeGrid();

type ExportKind = 'csv' | 'xlsx' | 'pdf';

const fmt = new Intl.NumberFormat('en-US');
const plural = (n: number, one: string, many = `${one}s`) =>
  `${fmt.format(n)} ${n === 1 ? one : many}`;
const megabytes = (bytes: number) =>
  bytes < 1e5 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

/** Listens for one of the grid's events and hands its detail to `handler`. */
function on<Detail>(
  target: HTMLElement,
  name: string,
  handler: (detail: Detail, event: CustomEvent<Detail>) => void,
) {
  target.addEventListener(name, (event) => {
    const custom = event as CustomEvent<Detail>;
    handler(custom.detail, custom);
  });
}

function setUp(root: HTMLElement) {
  // Set up once, also when the page is revisited.
  if (root.dataset.ready) return;
  root.dataset.ready = 'true';

  const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const found = root.querySelector<T>(`#pg-${id}`);
    if (!found) throw new Error(`Grid playground: #pg-${id} is missing`);
    return found;
  };
  const input = (id: string) => el<HTMLInputElement>(id);
  const select = (id: string) => el<HTMLSelectElement>(id);
  const button = (id: string) => el<HTMLButtonElement>(id);

  const grid = el<AeGrid>('grid');
  const remoteGrid = el<AeGrid>('rgrid');
  const short = el<AeGrid>('short');
  // On a narrow screen pinned columns would leave too little room for the rest, and the control
  // groups start closed.
  const wide = window.matchMedia('(min-width: 700px)').matches;
  const TRIP_COLUMNS = tripColumns(wide);

  // Two message lines: one above the grid, and one under it for what the controls below it do.
  const say = (text: string) => {
    el('said').textContent = text;
  };
  const note = (text: string) => {
    el('note').textContent = text;
  };
  const showCount = () => {
    const shown = grid.filteredRowCount ?? grid.rowCount;
    el('count').textContent =
      `${fmt.format(shown)} of ${fmt.format(grid.totalRowCount)} rows shown`;
  };
  /** Changes the grid, waits until it has drawn the result, then says what was done. */
  async function act(label: string, change: () => void) {
    change();
    await grid.whenIdle();
    say(label);
    showCount();
  }

  // --- What the page keeps next to the grid's own view -----------------------------------------
  let trips: Trips | null = null; // the sample trips on display; null while a CSV file is shown
  let withDay = false; // the hidden day column is among the columns
  let pinned: Record<string, unknown>[] = []; // copies of the rows pinned to the top
  let widthsBeforeFit: Record<string, number> | null = null;
  let hiddenForFit: string[] = []; // the columns that step aside while the main ones are fitted
  const FIT_HIDES = ['dropoff', 'perMile', 'tolls', 'pickupZone', 'dropoffZone', 'vendor', 'open'];
  const PIN_LIMIT = 5;
  const columnar = () => grid.data as AeGridColumnarData;
  const idOf = (column: AeGridColumn) => column.id ?? column.field ?? '';

  const columnsFor = (merge: boolean): AeGridColumn[] =>
    TRIP_COLUMNS.filter((column) => withDay || column.id !== 'day').map((column) =>
      merge && idOf(column) in MERGED ? { ...column, rowSpan: MERGED[idOf(column)] } : column,
    );
  // Before a chart of days is drawn: the column it reads.
  function needDay(charts: AeGridChart[] | undefined) {
    if (withDay || !trips || !(charts ?? []).some((chart) => chart.category === 'day')) return;
    withDay = true;
    grid.columns = columnsFor(input('merge').checked);
  }

  function showPinned() {
    grid.pinnedRows = grid.pivot || !pinned.length ? {} : { top: pinned };
    button('unpin').hidden = !pinned.length;
  }
  function rowObject(index: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [field, values] of Object.entries(columnar().columns)) out[field] = values[index];
    if (trips) {
      for (const [id, of] of Object.entries(DERIVED)) out[id] = of(out as Record<string, number>);
    }
    return out;
  }
  // Ends "Fit main columns to width": the hidden columns come back and every column gets the width it had.
  function endFit() {
    input('fit').checked = false;
    if (grid.pivot && hiddenForFit.length) return; // a pivot has other columns: the table's are put back when it ends
    for (const id of hiddenForFit) grid.setColumnVisible(id, true);
    hiddenForFit = [];
    const now = grid.view.columnWidths ?? {};
    for (const [id, width] of Object.entries(widthsBeforeFit ?? {})) {
      if (id in now) grid.setColumnWidth(id, width);
    }
    widthsBeforeFit = null;
  }
  // After a whole new view there is nothing left to put back.
  function forgetFit() {
    hiddenForFit = [];
    widthsBeforeFit = null;
    input('fit').checked = false;
  }

  // Group, total, filter row, fitting and pinned rows belong to the plain table; while a pivot is shown they wait.
  function pivotKey(): string {
    const pivot = grid.pivot;
    if (!pivot) return '';
    const by = pivot.columns?.length === 1 ? pivot.columns[0].column : '';
    return pivot.rows?.length === 1 && pivot.rows[0].column === 'payment' && by in PIVOTS
      ? by
      : 'custom';
  }
  const RANGE_CHART = 'selection';
  const PIVOT_CHART = 'pivot-trips';
  function pivotControls() {
    const key = pivotKey();
    for (const id of ['group', 'total', 'pin', 'unpin', 'filter-row', 'fit', 'merge']) {
      el<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>(id).disabled = key !== '';
    }
    button('chart-range').textContent = key ? 'Chart this pivot' : 'Chart the selected cells';
    // a pivot's chart ends with the pivot
    if (!key && grid.charts.some((chart) => chart.id === PIVOT_CHART)) {
      grid.removeChart(PIVOT_CHART);
    }
    grid.filterRow = key === '' && input('filter-row').checked; // a pivot's columns have no filters of their own
    select('show').value = key;
    batchControls();
  }
  function setPivot(key: string) {
    endFit();
    grid.pivot = PIVOTS[key] ?? null;
    showPinned();
    pivotControls();
  }
  // The grid's side bar and menus can group the rows too: the list follows what the grid shows.
  function groupControl() {
    const key = (levels: { column: string; limit?: number }[]) =>
      levels.map((level) => level.column + (level.limit ? ` first ${level.limit}` : '')).join();
    const now = key(grid.group);
    select('group').value =
      Object.keys(GROUPS).find((name) => key(GROUPS[name]) === now) ?? 'custom';
  }
  // Charts can be removed in their own panel, made from the cell menu, and come back with a saved
  // view: the list follows what the grid shows, and the grid is taller while a chart sits under the rows.
  function chartControl() {
    const ids = grid.charts.map((chart) => chart.id ?? '');
    const ours = ids
      .filter((id) => id in CHARTS)
      .sort()
      .join();
    select('chart').value =
      Object.keys(CHART_SETS).find((name) => [...CHART_SETS[name]].sort().join() === ours) ??
      (ids.length ? 'custom' : '');
    grid.classList.toggle(
      'pg-charted',
      grid.charts.some((chart) => (chart.placement ?? 'below') === 'below'),
    );
  }
  function chartSelection() {
    if (grid.pivot) {
      // one bar per payment type, split by the pivot's columns: the trip counts of the cells
      const counts = grid
        .getPivotColumns()
        .filter((column) => /:trip:count$/.test(column.id) && !column.id.startsWith('pivot:total'))
        .map((column) => column.id);
      grid.removeChart(PIVOT_CHART);
      const made = grid.createChart({
        id: PIVOT_CHART,
        type: 'bar',
        stack: 'percent',
        series: counts,
        title: 'Trips by payment type, split as in the pivot',
      });
      return note(
        made
          ? 'Charted the pivot: how the trips of each payment type are spread over its columns.'
          : 'This pivot has no trip counts to chart.',
      );
    }
    if (!grid.ranges.length) {
      return note('Drag across some cells first, then this button charts them.');
    }
    grid.removeChart(RANGE_CHART);
    const made = grid.createChart({ id: RANGE_CHART });
    note(
      made
        ? 'Charted the selected cells. The chart follows the rows: sort, filter or edit and it is drawn again.'
        : 'Nothing to chart there: the selection needs at least one column of numbers.',
    );
  }

  // --- "Drag rows": handles on the trips, and a second small grid that takes copies of them ------
  // A trip dropped on the Shortlist is copied there. The big grid keeps its rows: it holds columns,
  // not row objects, and the page also declines the removal that a move between two grids would ask for.
  const SHORT_NOTE =
    'Trips put on the Shortlist are copies: the rows of the big grid stay as they are. Tick several rows and drag one of them to take them all. Drag inside the Shortlist to change its order. With the keyboard: Alt+Up and Alt+Down move a row, Alt+Right opens "Send rows to" with the Shortlist.';
  function dragHint() {
    if (!input('drag').checked) return;
    const narrowed =
      Object.keys(grid.filters ?? {}).length > 0 ||
      !!grid.quickFilter ||
      !!grid.advancedFilter ||
      !!grid.rowFilter;
    const states = [
      grid.sort.length ? 'sorted' : '',
      narrowed ? 'filtered' : '',
      grid.group.length ? 'grouped' : '',
    ].filter(Boolean);
    const why = grid.pivot
      ? 'A pivot shows sums, not trips, so its rows have no handle to drag: choose "All trips, one per row" to drag trips again.'
      : states.length
        ? `The trips are ${states.join(' and ')} now, so a trip has no place of its own to move to: its handle (greyed) still carries it to the Shortlist, but not up or down. "Clear" puts the trips back in their own order.`
        : 'Drag a trip by the handle at the start of its row: up or down to move it, or onto the Shortlist to copy it there.';
    el('drag-hint').textContent = `${why} ${SHORT_NOTE}`;
  }
  const shortRows = () => (Array.isArray(short.data) ? short.data : []);
  const shortCount = () => {
    el('short-count').textContent = plural(shortRows().length, 'trip');
  };
  let shortReady = false;
  function shortMessages() {
    const german = select('lang').value === 'de';
    short.messages = {
      ...(german ? GERMAN : {}),
      empty: german ? 'Fahrten hierher ziehen' : 'Drag trips here',
    };
  }
  function shortSetup() {
    if (shortReady) return;
    shortReady = true;
    const flexible = (column: AeGridColumn, flex: number, minWidth: number): AeGridColumn => ({
      ...column,
      flex,
      minWidth,
      sortable: false,
      filterable: false,
    });
    short.columns = [
      {
        id: 'trip',
        header: 'Trip',
        type: 'number',
        width: 104,
        format: whole,
        sortable: false,
        filterable: false,
      },
      flexible(
        { id: 'pickup', header: 'Pickup', type: 'date', format: when, tooltip: true },
        2,
        160,
      ),
      flexible({ id: 'payment', header: 'Payment', tooltip: true }, 1.2, 128),
      flexible({ id: 'fare', header: 'Fare', type: 'number', format: money }, 1, 84),
      flexible({ id: 'tip', header: 'Tip', type: 'number', format: money }, 1, 76),
    ];
    short.rowId = 'trip';
    short.editMode = 'apply'; // the Shortlist is this page's own list: the grid puts dropped rows into it and reorders it
    short.rowDrag = true;
    short.rowDrop = true;
    short.contextMenu = { items: ['copy', 'copyWithHeaders'] };
    short.data = [];
    shortMessages();
    // A trip is on the list once: a drop of trips that are all there already is declined, and doubles are taken out again.
    on<AeGridRowDropEventDetail>(short, 'ae-grid-row-drop', (detail, event) => {
      const have = new Set(shortRows().map((row) => row.trip));
      const fresh = detail.rows.filter((row) => !have.has(row.trip)).length;
      const twice = detail.rowCount - fresh;
      if (!fresh) {
        event.preventDefault();
        return note(
          `${twice === 1 ? 'That trip is' : `Those ${fmt.format(twice)} trips are`} on the Shortlist already.`,
        );
      }
      setTimeout(() => {
        if (twice) {
          const seen = new Set<unknown>();
          short.data = shortRows().filter((row) => !seen.has(row.trip) && seen.add(row.trip));
        }
        shortCount();
        note(
          `Copied ${plural(fresh, 'trip')} to the Shortlist${twice ? ` (${fmt.format(twice)} already there)` : ''}; the big grid still has ${plural(grid.totalRowCount, 'row')}.`,
        );
      });
    });
    on<AeGridRowMoveEventDetail>(short, 'ae-grid-row-move', (detail) => {
      note(
        `Moved a trip from place ${detail.fromIndex + 1} to place ${detail.toIndex + 1} of the Shortlist.`,
      );
    });
    button('short-clear').addEventListener('click', () => {
      short.data = [];
      shortCount();
      note('Shortlist cleared.');
    });
  }
  // Without a row id field a note names its row by its place in the data: when a row moves, the
  // notes of the rows it passes move with their rows.
  function notesFollow(from: number, to: number) {
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const step = from < to ? -1 : 1;
    grid.notes = grid.notes.map((item) => {
      const at = Number(item.rowId);
      if (at === from) return { ...item, rowId: to };
      return at >= low && at <= high ? { ...item, rowId: at + step } : item;
    });
  }

  // Held edits: the buttons say how many cells wait. A pivot shows sums, so nothing can be saved under it.
  function batchControls() {
    const held = grid.pendingCount;
    input('batch').checked = grid.editBatch;
    button('commit').disabled = !grid.editBatch || !held || !!grid.pivot;
    button('discard').disabled = !grid.editBatch || !held;
    button('commit').textContent = held ? `Save ${plural(held, 'edit')}` : 'Save edits';
    button('discard').textContent = held ? `Discard ${plural(held, 'edit')}` : 'Discard edits';
  }
  function openDetails(rowId: AeGridRowId, toggle: boolean) {
    const open = toggle && grid.isDetailExpanded(rowId);
    grid.setDetailExpanded(rowId, !open);
    const at = grid.indexOfRow(rowId);
    if (!open && at >= 0) grid.scrollToRow(at);
    say(
      `${open ? 'Closed' : 'Opened'} the details of ${trips ? 'trip' : 'row'} ${fmt.format(Number(rowId) + 1)}`,
    );
  }
  // Everything the controls can set, back to the start. Notes and held edits are not part of the view: they stay.
  function resetView() {
    pinned = [];
    grid.closeFind();
    grid.view = {}; // sort, filters, groups, total, pivot, column layout, open details
    forgetFit();
    grid.advancedFilterBar = false;
    grid.sideBar = false;
    grid.ranges = [];
    grid.clearSelection();
    showPinned();
    pivotControls();
    chartControl();
    input('quick').value = '';
    select('group').value = '';
    input('total').checked = false;
    input('side').checked = false;
  }

  // --- The second grid: rows loaded on demand ------------------------------------------------
  // The page plays the server: it answers each request from the sample trips after a short pause.
  const ANSWER_AFTER = 150;
  const REMOTE_GROUPS: Record<string, { column: string }[]> = {
    '': [],
    payment: [{ column: 'payment' }],
    both: [{ column: 'payment' }, { column: 'rate' }],
  };
  let server: TripServer | null = null;
  let remoteReady = false;
  let answered = 0;
  let late = 0; // the view changed before the answer came, so the grid no longer wanted it
  let showNext: number | null = null;
  // While the rows are grouped the top level is as long as the server says: a few groups, not every row.
  function serve() {
    if (!trips) return;
    const levels = REMOTE_GROUPS[select('r-group').value] ?? [];
    remoteGrid.remote = {
      blockSize: 100,
      group: true,
      ...(levels.length ? {} : { rowCount: trips.rowCount }),
    };
    remoteGrid.group = levels;
    remoteGrid.grandTotal = levels.length > 0;
    button('r-jump').disabled = levels.length > 0;
  }
  function remoteSetup() {
    if (!trips) return;
    server = createTripServer(trips);
    const middle = Math.floor(trips.rowCount / 2);
    button('r-jump').textContent = `Jump to row ${fmt.format(middle)}`;
    answered = late = 0;
    el('r-last').textContent = el('r-count').textContent = '';
    if (remoteReady) return serve();
    remoteReady = true;
    const flexible = (column: AeGridColumn, flex: number, minWidth: number): AeGridColumn => ({
      ...column,
      flex,
      minWidth,
      filterable: false,
    });
    remoteGrid.columns = [
      { id: 'trip', header: 'Trip', type: 'number', width: 96, format: whole, filterable: false },
      flexible(
        { id: 'pickup', header: 'Pickup', type: 'date', format: when, tooltip: true },
        2,
        170,
      ),
      flexible({ id: 'payment', header: 'Payment', tooltip: true }, 1.5, 110),
      flexible({ id: 'rate', header: 'Rate', tooltip: true }, 1.5, 110),
      flexible({ id: 'distance', header: 'Miles', type: 'number', format: miles }, 1, 96),
      flexible(
        { id: 'fare', header: 'Fare', type: 'number', format: money, aggregate: 'avg' },
        1,
        104,
      ),
      flexible(
        { id: 'tip', header: 'Tip', type: 'number', format: money, aggregate: 'avg' },
        1,
        96,
      ),
      flexible(
        { id: 'total', header: 'Total', type: 'number', format: money, aggregate: 'sum' },
        1.4,
        140,
      ),
    ];
    remoteGrid.rowId = 'trip';
    // Nothing is edited or annotated here, so the cell menu is the short one.
    remoteGrid.contextMenu = {
      items: [
        'copy',
        'copyWithHeaders',
        'separator',
        'sort',
        'expand',
        'collapse',
        'pin',
        'hideColumn',
        'autoSizeColumn',
      ],
    };
    remoteGrid.statusBar = true;
    remoteGrid.rowNumbers = true;
    on<AeGridRowsRequestEventDetail>(remoteGrid, 'ae-grid-rows-request', (detail) => {
      const { requestId, startRow, endRow, group = [], groupKeys = [], page } = detail;
      const asked = server;
      const inside = groupKeys.length ? ` of ${groupKeys.join(', ')}` : '';
      const kind = groupKeys.length < group.length ? 'groups' : 'rows';
      el('r-last').textContent =
        `Asked for ${kind} ${fmt.format(startRow + 1)} to ${fmt.format(endRow)}${inside}${page ? ` (page ${fmt.format(page)})` : ''}…`;
      setTimeout(() => {
        if (!asked || asked !== server) return; // other rows are on display by now
        const result = asked.answer(detail);
        if (remoteGrid.provideRows(requestId, result)) {
          answered++;
          const got = result.groups ?? result.rows ?? [];
          el('r-last').textContent =
            `${got.length} ${result.groups ? 'groups' : 'rows'} arrived${inside}${page ? ` for page ${fmt.format(page)}` : ''}`;
          if (showNext != null && result.rows) {
            const at = showNext;
            showNext = null;
            void remoteGrid.whenIdle().then(() => remoteGrid.scrollToRow(at));
          }
        } else late++;
        el('r-count').textContent =
          `${plural(answered, 'request')} answered${late ? `, ${fmt.format(late)} no longer needed when the answer came` : ''}`;
      }, ANSWER_AFTER);
    });
    // The middle row of the list: scrolled to, or on its page when the rows come in pages.
    button('r-jump').addEventListener('click', () => {
      if (!trips) return;
      const target = Math.floor(trips.rowCount / 2) - 1;
      const page = remoteGrid.getPage();
      if (!page) return remoteGrid.scrollToRow(target);
      showNext = target % page.pageSize; // its place on that page, shown when the page has arrived
      if (!remoteGrid.goToPage(Math.floor(target / page.pageSize) + 1)) {
        remoteGrid.scrollToRow(showNext);
        showNext = null;
      }
    });
    select('r-group').addEventListener('change', serve);
    input('r-pages').addEventListener('change', (event) => {
      remoteGrid.pagination = (event.target as HTMLInputElement).checked
        ? { pageSize: 100 }
        : false;
    });
    serve();
  }
  // After a row of the data has moved, what the "server" worked out is stale.
  function remoteForget() {
    server?.forget();
    remoteGrid.refreshRows();
  }

  // --- Wiring ----------------------------------------------------------------------------------
  const sortPreset = (sort: AeGridSortItem[]) => () => {
    if (grid.pivot) setPivot('');
    grid.sort = sort;
  };
  const PRESETS: Record<string, [label: string, change: () => void]> = {
    'p-fare': [
      'Sorted by fare, highest first',
      sortPreset([{ column: 'fare', direction: 'desc' }]),
    ],
    'p-pay': [
      'Sorted by payment, then tip',
      sortPreset([
        { column: 'payment', direction: 'asc' },
        { column: 'tip', direction: 'desc' },
      ]),
    ],
    'p-tip': [
      'Filtered: tips over $20',
      () => {
        grid.filters = { ...grid.filters, ...FILTERS.tip };
      },
    ],
    'p-jfk': [
      'Filtered: JFK rate, paid in cash',
      () => {
        grid.filters = FILTERS.jfk;
      },
    ],
    'p-low': [
      'Filtered: card trips over $50 that tipped under 10 %',
      () => {
        grid.advancedFilterBar = true;
        grid.advancedFilter = LOW_TIP;
      },
    ],
    'p-top': [
      'Filtered: the 10 largest tips',
      () => {
        grid.filters = FILTERS.top;
        if (!grid.pivot) grid.sort = [{ column: 'tip', direction: 'desc' }];
      },
    ],
    'p-pass': [
      'Filtered: 2 or more passengers, but not 5 or 6',
      () => {
        grid.filters = FILTERS.passengers;
      },
    ],
    clear: [
      'Cleared',
      () => {
        resetView();
        note('');
      },
    ],
  };

  const KIND: Record<ExportKind, string> = { csv: 'CSV', xlsx: 'XLSX', pdf: 'PDF' };
  const EXPORT_BUTTONS = ['x-csv', 'x-xlsx', 'x-pdf'];
  // The export a button of the page started.
  let run: {
    kind: ExportKind;
    stop: AbortController;
    start: AeGridExportStartEventDetail | null;
  } | null = null;
  let pdfFont: { name: string; bytes: Uint8Array } | null = null; // a font file the reader chose for PDF
  let exported: AeGridExportEventDetail | null = null; // what the grid says about the file it just wrote

  // The columns a file gets: the ones on display, in their order. Not the Details buttons, which are
  // not data, not a hidden column, and not a column folded away under its heading.
  function fileColumns(): string[] {
    const view = grid.view;
    const away = new Set(['open', ...(view.hidden ?? [])]);
    for (const id of view.collapsedColumnGroups ?? []) {
      const group = (grid.columnGroups ?? []).find((item) => item.id === id);
      const children = (group?.children ?? []).filter(
        (child): child is string => typeof child === 'string',
      );
      const stays = group?.collapsedShows ?? children.slice(0, 1);
      for (const child of children) if (!stays.includes(child)) away.add(child);
    }
    return (view.columnOrder ?? grid.columns.map(idOf)).filter((id) => !away.has(id));
  }

  // The grid shows a notice with Cancel for exports started from its own cell menu; for the ones
  // these buttons start it shows nothing, so the page does: a line with the rows written so far and Cancel.
  async function exportAs(kind: ExportKind, more: { maxPages?: number } = {}) {
    if (run) return;
    const stop = new AbortController();
    run = { kind, stop, start: null };
    exported = null;
    for (const id of EXPORT_BUTTONS) button(id).disabled = true;
    button('x-all').hidden = true;
    el('x-text').textContent = `Exporting to ${KIND[kind]}…`;
    el('x-bar').removeAttribute('value');
    // a short export needs no line
    const showLine = setTimeout(() => {
      el('x-run').hidden = false;
    }, 400);
    note('');
    try {
      const options = {
        downloadFileName: `${trips ? 'sample-trips' : 'rows'}.${kind}`,
        signal: stop.signal,
        ...(grid.pivot ? {} : { columns: fileColumns() }),
      };
      if (kind !== 'pdf') {
        const blob = await (kind === 'csv' ? grid.exportCsv(options) : grid.exportXlsx(options));
        const rows = grid.pivot ? grid.rowCount : (grid.filteredRowCount ?? grid.rowCount);
        return note(`${KIND[kind]} file of ${plural(rows, 'row')}: ${megabytes(blob.size)}`);
      }
      // A PDF is for reading: with pages on it holds the page on display, otherwise the rows of the view.
      const page = grid.getPage();
      const blob = await grid.exportPdf({
        ...options,
        ...more,
        orientation: 'landscape',
        ...(page ? { scope: 'page' as const } : {}),
        ...(trips ? { title: 'Sample taxi trips (generated data)' } : {}),
        ...(pdfFont ? { font: pdfFont.bytes } : {}),
      });
      const done: Partial<AeGridExportEventDetail> = exported ?? {};
      const asked: Partial<AeGridExportStartEventDetail> = run.start ?? {};
      const size = megabytes(blob.size);
      const lost =
        (done.replacedCharacters
          ? `; ${plural(done.replacedCharacters, 'character')} outside the PDF's fonts written as ?`
          : '') +
        (done.unshapedCharacters
          ? `; ${plural(done.unshapedCharacters, 'character')} of a script that needs joining drawn one by one`
          : '');
      if (done.replacedCharacters) el('x-font-box').hidden = false; // only then a font of the reader's own can help
      const help =
        done.replacedCharacters && !pdfFont
          ? '. A font file of yours can hold them: choose one beside the export buttons and export again'
          : '';
      const sheets = plural(done.pageCount ?? 0, 'sheet');
      if (page) {
        return note(
          `PDF of page ${fmt.format(page.page)} (rows ${fmt.format(page.from)} to ${fmt.format(page.to)}): ${sheets}, ${size}${lost}${help}`,
        );
      }
      if (!done.truncated) {
        return note(
          `PDF of all ${plural(done.rowCount ?? 0, 'row')} of the view: ${sheets}, ${size}${lost}${help}`,
        );
      }
      // cut short at the limit: say so, and offer the rest when the grid can write it
      const all = asked.pageCount ?? 0;
      const most = 50_000;
      note(
        `PDF of the first ${fmt.format(done.rowCount ?? 0)} of ${plural(asked.rowCount ?? 0, 'row')}: ${sheets}, ${size}. A PDF stops at ${fmt.format(more.maxPages ?? 2000)} sheets; the grid counts about ${fmt.format(all)} for these rows${lost}.`,
      );
      if (!more.maxPages) {
        // as large as this file, sheet for sheet
        const mb = Math.max(
          1,
          Math.round(((blob.size / (done.pageCount || 1)) * Math.min(all, most)) / 1e6),
        );
        button('x-all').textContent =
          all > most
            ? `Export the first ${fmt.format(most)} sheets (about ${fmt.format(mb)} MB)`
            : `Export all of them (about ${fmt.format(all)} sheets, ${fmt.format(mb)} MB)`;
        button('x-all').dataset.pages = String(Math.min(all, most));
        button('x-all').hidden = false;
      }
    } catch (error) {
      const failure = error as Error;
      note(
        failure.name === 'AbortError'
          ? 'Export cancelled: no file was saved.'
          : `Export did not finish: ${failure.message}`,
      );
      if (more.maxPages) button('x-all').hidden = false; // the offer stands
    } finally {
      clearTimeout(showLine);
      el('x-run').hidden = true;
      for (const id of EXPORT_BUTTONS) button(id).disabled = false;
      run = null;
    }
  }

  function wire() {
    for (const [id, [label, change]] of Object.entries(PRESETS)) {
      button(id).addEventListener('click', () => void act(label, change));
    }
    let typing = 0;
    input('quick').addEventListener('input', (event) => {
      const text = (event.target as HTMLInputElement).value;
      clearTimeout(typing);
      typing = window.setTimeout(
        () =>
          void act(text ? `Quick filter: ${text}` : 'Quick filter cleared', () => {
            grid.quickFilter = text;
          }),
        200,
      );
    });
    button('save-view').addEventListener('click', () => {
      el<HTMLTextAreaElement>('view-json').value = JSON.stringify(grid.view, null, 1);
      el('view-box').hidden = false;
    });
    button('apply-view').addEventListener('click', () => {
      let view: AeGridView;
      try {
        view = JSON.parse(el<HTMLTextAreaElement>('view-json').value) as AeGridView;
      } catch (error) {
        el('view-msg').textContent = `That is not valid JSON: ${(error as Error).message}`;
        return;
      }
      el('view-msg').textContent = '';
      void act('View applied', () => {
        needDay(view?.charts);
        grid.view = view;
        forgetFit();
      }).then(() => {
        showPinned();
        pivotControls();
        chartControl();
        input('total').checked = grid.grandTotal;
      });
    });
    select('show').addEventListener('change', (event) => {
      const key = (event.target as HTMLSelectElement).value;
      void act(key ? `Pivot of ${plural(grid.totalRowCount, 'trip')}` : 'Back to all trips', () =>
        setPivot(key),
      ).then(() => {
        if (!wide && grid.pivot) grid.setColumnWidth('pivot:rows', 130);
      });
    });
    select('group').addEventListener('change', (event) => {
      const chosen = event.target as HTMLSelectElement;
      void act(
        chosen.value
          ? `Grouped by ${chosen.selectedOptions[0].textContent?.toLowerCase()}`
          : 'Groups removed',
        () => {
          grid.group = GROUPS[chosen.value] ?? [];
        },
      );
    });
    select('chart').addEventListener('change', (event) => {
      const key = (event.target as HTMLSelectElement).value;
      const set = CHART_SETS[key];
      void act(set ? 'Chart drawn from all the rows of the view' : 'Charts removed', () => {
        needDay((set ?? []).map((id) => CHARTS[id]));
        grid.charts = set
          ? [
              ...grid.charts.filter((chart) => !((chart.id ?? '') in CHARTS)),
              ...set.map((id) => CHARTS[id]),
            ]
          : [];
      }).then(() => {
        if (!set?.includes('pay-trips')) return note('');
        const together = set.includes('days')
          ? ` The chart of days follows the grid${wide ? '' : ' (the two charts stand side by side: swipe them sideways)'}.`
          : '';
        note(
          `Click a bar of "Trips by payment type" and the grid shows only the trips paid that way; click it again, or "Clear filter" under the chart, for all of them.${together}`,
        );
      });
    });
    button('chart-range').addEventListener('click', chartSelection);
    grid.addEventListener('ae-grid-chart-change', chartControl);
    input('pages').addEventListener('change', (event) => {
      const paged = (event.target as HTMLInputElement).checked;
      grid.pagination = paged ? { pageSize: 100 } : false;
      button('x-pdf').textContent = paged ? 'Export PDF of this page' : 'Export PDF';
      el('x-pdf-note').hidden = paged;
      note(
        paged
          ? 'The rows are in pages now: turn them with the buttons under the rows, or Alt+Page Down and Alt+Page Up.'
          : 'All rows scroll as one list again.',
      );
    });
    input('merge').addEventListener('change', (event) => {
      const merged = (event.target as HTMLInputElement).checked;
      grid.columns = columnsFor(merged);
      if (!merged) return note('Every row has its own Payment and Rate cell again.');
      const sorted = grid.sort[0]?.column === 'payment';
      if (!sorted) grid.sort = MERGE_SORT;
      // on a narrow screen the merged columns may be out of sight
      void grid.whenIdle().then(() => grid.scrollToColumn('payment'));
      note(
        `${sorted ? 'Equal' : 'Sorted by payment, then rate: equal'} Payment and Rate cells that follow each other are now one tall cell.`,
      );
    });
    input('drag').addEventListener('change', (event) => {
      const dragging = (event.target as HTMLInputElement).checked;
      if (dragging) shortSetup();
      grid.rowDrag = dragging;
      el('shortlist').hidden = !dragging;
      dragHint();
      note(
        dragging
          ? 'Every trip has a handle at the start of its row now, and the Shortlist under the grid takes what you drag there.'
          : 'The handles and the Shortlist are put away.',
      );
    });
    grid.addEventListener('ae-grid-view-change', dragHint);
    grid.addEventListener('ae-grid-pivot', dragHint);
    // A trip dragged to the Shortlist is copied: the big grid is asked to keep its row.
    on<AeGridRowDragEndEventDetail>(grid, 'ae-grid-row-drag-end', (detail, event) => {
      if (detail.target === 'grid') event.preventDefault();
    });
    on<AeGridRowMoveEventDetail>(grid, 'ae-grid-row-move', (detail, event) => {
      const { fromIndex, toIndex } = detail;
      const held = grid.pendingCount;
      if (held) {
        // without a row id field held edits name their rows by place, and a move would drop them
        event.preventDefault();
        return note(
          `Save or discard your ${plural(held, 'held edit')} first: moving a row would throw ${held === 1 ? 'it' : 'them'} away.`,
        );
      }
      // after the grid has moved the row in this page's copy of the data
      setTimeout(() => {
        notesFollow(fromIndex, toIndex);
        remoteForget();
        say(
          `Moved trip ${fmt.format(Number(columnar().columns.trip[toIndex]))} from row ${fmt.format(fromIndex + 1)} to row ${fmt.format(toIndex + 1)}, in this page's copy only. Moving a row empties the undo steps.`,
        );
      });
    });
    input('total').addEventListener('change', (event) => {
      const total = (event.target as HTMLInputElement).checked;
      void act(total ? 'Grand total shown' : 'Grand total removed', () => {
        grid.grandTotal = total;
      });
    });
    input('filter-row').addEventListener('change', (event) => {
      grid.filterRow = (event.target as HTMLInputElement).checked;
    });
    button('find').addEventListener('click', () => grid.openFind());
    button('build').addEventListener('click', () => {
      grid.advancedFilterBar = true;
      grid.openAdvancedFilter();
    });
    input('side').addEventListener('change', (event) => {
      grid.sideBar = (event.target as HTMLInputElement).checked ? { open: 'columns' } : false;
    });
    input('batch').addEventListener('change', (event) => {
      const box = event.target as HTMLInputElement;
      const held = grid.pendingCount;
      if (!box.checked && held) {
        // switching off would throw the held edits away
        box.checked = true;
        return note(`Save or discard your ${plural(held, 'held edit')} first.`);
      }
      grid.editBatch = box.checked;
      batchControls();
      note(
        box.checked
          ? 'From now on edits wait, marked with a corner, until you save them.'
          : 'Edits are applied as you make them again.',
      );
    });
    button('commit').addEventListener('click', () => {
      const done = grid.commitEdits();
      note(
        done.canceled
          ? 'Nothing was saved.'
          : `Saved ${plural(done.committed, 'edit')} into this page's copy.${done.rejected.length ? ` ${plural(done.rejected.length, 'cell')} could not be written and still wait.` : ''}`,
      );
    });
    button('discard').addEventListener('click', () =>
      note(`Discarded ${plural(grid.discardEdits(), 'held edit')}.`),
    );
    input('fit').addEventListener('change', (event) => {
      if ((event.target as HTMLInputElement).checked) {
        widthsBeforeFit = { ...grid.view.columnWidths };
        const hidden = new Set(grid.view.hidden ?? []);
        hiddenForFit = trips && !grid.pivot ? FIT_HIDES.filter((id) => !hidden.has(id)) : [];
        for (const id of hiddenForFit) grid.setColumnVisible(id, false);
        grid.sizeColumnsToFit();
        note(
          hiddenForFit.length
            ? 'The main columns are fitted to the width of the grid; the others are hidden meanwhile.'
            : 'Columns fitted to the width of the grid.',
        );
      } else if (widthsBeforeFit) {
        endFit();
        note('Column widths restored.');
      }
    });
    button('pin').addEventListener('click', () => {
      const ids = grid.selectedRowIds;
      if (!ids.length) return note('Tick the box at the start of a row first, then pin it.');
      pinned = ids.slice(0, PIN_LIMIT).map((id) => rowObject(Number(id)));
      showPinned();
      note(
        ids.length > PIN_LIMIT
          ? `Pinned the first ${PIN_LIMIT} of ${fmt.format(ids.length)} selected rows to the top.`
          : `Pinned ${plural(ids.length, 'row')} to the top.`,
      );
    });
    button('unpin').addEventListener('click', () => {
      pinned = [];
      showPinned();
      note('Rows unpinned.');
    });
    input('rtl').addEventListener('change', (event) => {
      const rtl = (event.target as HTMLInputElement).checked;
      for (const each of [grid, remoteGrid, short]) {
        if (rtl) each.dir = 'rtl';
        else each.removeAttribute('dir');
      }
    });
    select('lang').addEventListener('change', (event) => {
      const german = (event.target as HTMLSelectElement).value === 'de';
      grid.messages = remoteGrid.messages = german ? GERMAN : {};
      if (shortReady) shortMessages();
      grid.contextMenu = cellMenu(german, !!trips);
    });

    button('x-csv').addEventListener('click', () => void exportAs('csv'));
    button('x-xlsx').addEventListener('click', () => void exportAs('xlsx'));
    button('x-pdf').addEventListener('click', () => void exportAs('pdf'));
    button('x-all').addEventListener('click', (event) => {
      void exportAs('pdf', { maxPages: Number((event.target as HTMLElement).dataset.pages) });
    });
    button('x-cancel').addEventListener('click', () => run?.stop.abort());
    // A font for PDF is a file the reader has: nothing is fetched. The grid embeds TrueType outlines only.
    input('x-font').addEventListener('change', async (event) => {
      const chosen = event.target as HTMLInputElement;
      const file = chosen.files?.[0];
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const tag = String.fromCharCode(...bytes.subarray(0, 4));
      const fits = tag === '\x00\x01\x00\x00' || tag === 'true' || tag === 'ttcf';
      pdfFont = fits ? { name: file.name, bytes } : null;
      if (!fits) chosen.value = '';
      const other =
        tag === 'OTTO'
          ? '; this one has the other kind of outlines (.otf)'
          : tag.startsWith('wOF')
            ? '; this one is a web font (WOFF)'
            : '';
      note(
        fits
          ? `"${file.name}" will be used for PDF from now on: export the PDF again.`
          : `"${file.name}" is not a TrueType font file (.ttf), which is the kind a PDF from the grid can hold${other}.`,
      );
    });
    on<AeGridExportEventDetail>(grid, 'ae-grid-export', (detail) => {
      exported = detail;
    });
    on<AeGridExportStartEventDetail>(grid, 'ae-grid-export-start', (detail) => {
      if (run) run.start = detail;
      else note(''); // an export from the cell menu: the grid's notice speaks
    });
    on<AeGridExportProgressEventDetail>(grid, 'ae-grid-export-progress', (detail) => {
      const { operation, rowsDone, rowCount } = detail;
      if (operation === 'copy') {
        return say(`Copying… ${fmt.format(rowsDone)} of ${fmt.format(rowCount)} rows`);
      }
      if (!run) return; // started from the cell menu: the grid shows its own notice
      const cut = run.start?.truncated; // the file will stop at a limit: how far along it is, the grid does not say
      el('x-text').textContent =
        `Exporting to ${KIND[run.kind]}: ${fmt.format(rowsDone)}${cut ? '' : ` of ${fmt.format(rowCount)}`} rows`;
      const bar = el<HTMLProgressElement>('x-bar');
      if (cut) bar.removeAttribute('value');
      else {
        bar.max = rowCount;
        bar.value = rowsDone;
      }
    });
    // the offer was for the rows of that view
    grid.addEventListener('ae-grid-view-change', () => {
      button('x-all').hidden = true;
    });
    on<AeGridCopyEventDetail>(grid, 'ae-grid-copy', (detail) => {
      say(`Copied${detail?.cellCount ? ` ${plural(detail.cellCount, 'cell')}` : ''}`);
    });
    on<AeGridCutEventDetail>(grid, 'ae-grid-cut', (detail) => {
      const cleared = detail.cleared;
      say(
        cleared
          ? `Cut ${plural(cleared, 'cell')}. Ctrl+Z brings ${cleared === 1 ? 'it' : 'them'} back.`
          : 'Copied. These cells cannot be edited, so nothing was cut.',
      );
    });
    on<AeGridCellEditEventDetail>(grid, 'ae-grid-cell-edit', (detail) => {
      const where = `${detail.columnId} on ${trips ? 'trip' : 'row'} ${fmt.format(Number(detail.rowId) + 1)}`;
      say(
        detail.staged
          ? `Holding an edit of ${where} until you save. Ctrl+Z takes it back.`
          : `Edited ${where}, in this page's copy only. Ctrl+Z undoes it.`,
      );
    });
    on<AeGridFillEventDetail>(grid, 'ae-grid-fill', (detail) => {
      say(
        `Filled ${plural(detail.changes.length, 'cell')}${detail.truncated ? ', the most one fill changes' : ''}${detail.skippedCount ? `, skipped ${fmt.format(detail.skippedCount)} that cannot be edited` : ''}. Ctrl+Z undoes it.`,
      );
    });
    grid.addEventListener('ae-grid-pending-change', batchControls);
    on<AeGridNoteChangeEventDetail>(grid, 'ae-grid-note-change', (detail) => {
      say(
        detail.text == null
          ? 'Note deleted'
          : detail.previous == null
            ? 'Note added: rest the pointer on the marked corner to read it'
            : 'Note changed',
      );
    });
    // The grid's menus name what was chosen; the page does its own item.
    let menuOn: string | null = 'data';
    on<AeGridContextMenuEventDetail>(grid, 'ae-grid-context-menu', (detail) => {
      menuOn = detail.rowKind;
    });
    on<AeGridContextMenuActionEventDetail>(grid, 'ae-grid-context-menu-action', (detail) => {
      if (detail.id !== 'trip-details') return;
      if (menuOn !== 'data' || detail.rowId == null) {
        return say(
          `Details belong to single ${trips ? 'trips' : 'rows'}, not to a group, a total or a pivot.`,
        );
      }
      openDetails(detail.rowId, false);
    });
    on<AeGridCellActionEventDetail>(grid, 'ae-grid-cell-action', (detail) => {
      if (detail.action === 'details' && detail.rowId != null) openDetails(detail.rowId, true);
    });
    on<AeGridFindEventDetail>(grid, 'ae-grid-find', (detail) => {
      if (!detail.query) return;
      if (detail.searching) return say(`Looking for "${detail.query}"…`);
      say(
        `"${detail.query}": ${detail.capped ? 'more than ' : ''}${plural(detail.matchCount, 'matching cell')}`,
      );
    });
    // When a pivot has ended the table's columns are back: only then can Fit's hidden ones be shown again.
    // The grid tells this while it is drawing: what the page sets in answer waits until it is done.
    grid.addEventListener('ae-grid-pivot', () => {
      queueMicrotask(() => {
        if (input('fit').checked) note('');
        endFit();
        showPinned();
        pivotControls();
      });
    });
    grid.addEventListener('ae-grid-group', groupControl);
    for (const name of ['ae-grid-group', 'ae-grid-sort', 'ae-grid-filter']) {
      grid.addEventListener(name, showCount);
    }
  }

  // --- Rows on display -------------------------------------------------------------------------
  let shown = false;
  async function show(data: AeGridColumnarData, columns: AeGridColumn[], sample: Trips | null) {
    trips = sample;
    withDay = columns.some((column) => column.id === 'day');
    pinned = [];
    if (shown) {
      // other rows: nothing of the old view, its notes or its held edits applies
      grid.discardEdits();
      resetView();
    }
    grid.editMode = 'apply'; // edits change this page's copy of the rows
    grid.editBatch = false;
    grid.fillHandle = true;
    grid.charting = true; // "Chart" in the cell menu
    grid.charts = [];
    grid.pagination = false;
    grid.statusBar = true;
    grid.rowNumbers = wide;
    grid.selectionMode = 'multiple';
    grid.checkboxSelection = true;
    grid.pivot = null;
    grid.pinnedRows = {};
    grid.group = [];
    grid.grandTotal = false;
    grid.columnGroups = sample ? COLUMN_GROUPS : [];
    grid.detail = {
      template: 'keyValue',
      fields: columns
        .map(idOf)
        .filter((id) => id !== 'open' && id !== 'day')
        .slice(0, 100),
    };
    grid.contextMenu = cellMenu(select('lang').value === 'de', !!sample);
    grid.notes = sample ? sampleNotes() : [];
    grid.columns = columns;
    grid.data = data;
    await grid.whenIdle();
    el('loading').hidden = true;
    el('tools').hidden = false;
    showCount();
    if (!shown) wire();
    shown = true;
    for (const part of root.querySelectorAll<HTMLElement>('[data-trips]')) part.hidden = !sample;
    grid.rowDrag = false; // the Shortlist is made for trips
    el('shortlist').hidden = true;
    for (const id of ['group', 'show', 'chart']) select(id).value = '';
    for (const id of ['total', 'fit', 'side', 'pages', 'merge', 'drag', 'filter-row']) {
      input(id).checked = false;
    }
    button('x-pdf').textContent = 'Export PDF';
    el('x-pdf-note').hidden = false;
    button('x-all').hidden = true;
    grid.classList.remove('pg-charted');
    pivotControls();
    note('');
    el('remote').hidden = !sample;
    button('sample').hidden = !!sample;
    if (sample) remoteSetup();
    else server = null;
  }

  // One job at a time fills the grid: generating trips, or reading a file. A newer one ends the older.
  let job: AbortController | null = null;
  function loading(text: string, done: number, of: number) {
    el('load-text').textContent = text;
    const bar = el<HTMLProgressElement>('load-bar');
    bar.max = of;
    bar.value = done;
    el('loading').hidden = false;
  }
  async function loadTrips(rowCount: number) {
    job?.abort();
    const mine = (job = new AbortController());
    const label = `${fmt.format(rowCount)} sample trips`;
    const progress = (done: number) =>
      loading(
        `Generating ${label}… ${fmt.format(done)} of ${fmt.format(rowCount)}`,
        done,
        rowCount,
      );
    progress(0);
    const data = await generateTrips(rowCount, progress, mine.signal);
    if (!data || mine.signal.aborted) return;
    await show(data, columnsFor(false), data);
    if (job === mine) say(`${label}, generated in this page`);
  }
  async function openCsv(file: File | undefined) {
    if (!file) return;
    job?.abort();
    const mine = (job = new AbortController());
    loading(`Reading ${file.name}…`, 0, 1);
    const { data, columns } = csvToData(await file.text());
    if (mine.signal.aborted) return;
    await show(data, columns, null);
    say(`${file.name}: ${plural(data.rowCount ?? 0, 'row')}`);
  }

  for (const group of root.querySelectorAll<HTMLDetailsElement>('details.pg-group')) {
    group.open = wide && !group.classList.contains('pg-tips');
  }
  select('size').addEventListener('change', (event) => {
    void loadTrips(Number((event.target as HTMLSelectElement).value));
  });
  button('sample').addEventListener('click', () => void loadTrips(Number(select('size').value)));
  button('open').addEventListener('click', () => input('file').click());
  input('file').addEventListener('change', (event) => {
    const chosen = event.target as HTMLInputElement;
    void openCsv(chosen.files?.[0]);
    chosen.value = '';
  });
  // A file dropped on the grid is opened too. Only a file is taken: a row dragged out of the grid
  // also arrives as drag events, and is not for the page.
  const stage = el('stage');
  const carriesFiles = (event: DragEvent) =>
    [...(event.dataTransfer?.types ?? [])].includes('Files');
  stage.addEventListener('dragover', (event) => {
    if (carriesFiles(event)) event.preventDefault();
  });
  stage.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    void openCsv(event.dataTransfer?.files[0]);
  });

  void loadTrips(Number(select('size').value));
}

function setUpAll() {
  document.querySelectorAll<HTMLElement>('[data-grid-playground]').forEach(setUp);
}

setUpAll();
document.addEventListener('astro:page-load', setUpAll);
