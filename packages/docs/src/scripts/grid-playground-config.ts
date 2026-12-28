// What the Grid playground hands to its <ae-grid>: columns, headings, pivots, charts, filters and
// texts. Everything here is plain data; none of it is code the grid runs.

import type {
  AeGridAdvancedFilter,
  AeGridChart,
  AeGridColumn,
  AeGridColumnGroup,
  AeGridContextMenu,
  AeGridFilters,
  AeGridFormat,
  AeGridGroupItem,
  AeGridNote,
  AeGridPivot,
  AeGridRowSpan,
  AeGridSortItem,
} from '@aetherui-kit/grid';
import { DAY_MS, PAYMENTS, RATES } from './grid-playground-data';

export const money: AeGridFormat = { kind: 'currency', currency: 'USD' };
export const when: AeGridFormat = {
  kind: 'date',
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
};
export const miles: AeGridFormat = {
  kind: 'number',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
};
export const whole: AeGridFormat = { kind: 'number', maximumFractionDigits: 0 };
const share: AeGridFormat = { kind: 'percent', maximumFractionDigits: 1 };

// What the choices of the payment editor say beside their names.
const PAYMENT_HINT: Record<string, string> = {
  'Credit card': 'the tip is on record',
  Cash: 'cash tips are not recorded',
};

// Calculated columns are formulas in the grid's own small language. A trip without a fare or
// without miles has no share and no price per mile: its cell stays empty.
const TIP_SHARE = 'IF([fare] > 0, [tip] / [fare], "")';
const PER_MILE = 'IF([distance] > 0, [fare] / [distance], "")';
// The day of a pickup, for the chart over time: midnight in UTC, as the Pickup column shows its dates.
const DAY = `FLOOR([pickup] / ${DAY_MS}) * ${DAY_MS}`;

/**
 * The columns of the trips. On a narrow screen the pinned columns would leave too little room
 * for the rest, so there Trip and the Details button scroll with the other columns.
 */
export function tripColumns(wide: boolean): AeGridColumn[] {
  const pinLeft = wide ? ({ pin: 'left' } as const) : {};
  const pinRight = wide ? ({ pin: 'right' } as const) : {};
  return [
    { id: 'trip', header: 'Trip', type: 'number', width: 96, ...pinLeft, format: whole },
    {
      id: 'pickup',
      header: 'Pickup',
      type: 'date',
      width: 184,
      format: when,
      tooltip: true,
      editable: true,
      editor: { kind: 'datetime' },
    },
    { id: 'dropoff', header: 'Dropoff', type: 'date', width: 184, format: when, tooltip: true },
    {
      id: 'passengers',
      header: 'Passengers',
      type: 'number',
      width: 110,
      filterMode: 'both',
      editable: true,
      editor: { min: 0, max: 9, step: 1, spinner: true },
    },
    {
      id: 'distance',
      header: 'Miles',
      type: 'number',
      width: 96,
      minWidth: 72,
      aggregate: 'avg',
      format: miles,
      conditional: [{ when: { op: 'equals', value: 0 }, tone: 'warning' }],
    },
    {
      id: 'rate',
      header: 'Rate',
      type: 'text',
      width: 130,
      tooltip: true,
      editable: true,
      editor: { kind: 'select', required: true, options: RATES.map((value) => ({ value })) },
    },
    {
      id: 'payment',
      header: 'Payment',
      type: 'text',
      width: 140,
      tooltip: true,
      editable: true,
      cell: { kind: 'badge', toneMap: { Dispute: 'warning', 'No charge': 'muted' } },
      editor: {
        kind: 'richSelect',
        options: PAYMENTS.map((value) => ({
          value,
          ...(PAYMENT_HINT[value] ? { description: PAYMENT_HINT[value] } : {}),
        })),
      },
    },
    {
      id: 'fare',
      header: 'Fare',
      type: 'number',
      width: 100,
      minWidth: 84,
      format: money,
      aggregate: 'avg',
      editable: true,
      editor: { min: -1000, max: 100000, step: 0.01 },
      conditional: [{ when: { op: 'lt', value: 0 }, tone: 'negative' }],
    },
    {
      id: 'tip',
      header: 'Tip',
      type: 'number',
      width: 112,
      minWidth: 84,
      format: money,
      aggregate: 'avg',
      editable: true,
      editor: { min: 0, max: 100000, step: 0.01 },
      // The second rule compares the tip with another column of the same row: at least a fifth of the fare.
      conditional: [
        { when: { op: 'equals', value: 0 }, tone: 'muted' },
        { when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' },
      ],
    },
    {
      id: 'tipShare',
      header: 'Tip %',
      formula: TIP_SHARE,
      width: 120,
      minWidth: 96,
      format: share,
      aggregate: 'avg',
      cell: { kind: 'progress', min: 0, max: 0.4 },
    },
    {
      id: 'perMile',
      header: '$ per mile',
      formula: PER_MILE,
      width: 128,
      minWidth: 88,
      format: money,
      aggregate: 'avg',
    },
    {
      id: 'tolls',
      header: 'Tolls',
      type: 'number',
      width: 120,
      minWidth: 72,
      format: money,
      aggregate: 'sum',
    },
    {
      id: 'total',
      header: 'Total',
      type: 'number',
      width: 140,
      minWidth: 88,
      format: money,
      aggregate: 'sum',
    },
    { id: 'pickupZone', header: 'Pickup zone ID', type: 'number', width: 130 },
    { id: 'dropoffZone', header: 'Dropoff zone ID', type: 'number', width: 140 },
    { id: 'vendor', header: 'Vendor ID', type: 'number', width: 100 },
    // Not shown: the chart over time reads it. It joins the columns when that chart is first asked for.
    {
      id: 'day',
      header: 'Pickup day',
      type: 'date',
      formula: DAY,
      width: 132,
      hidden: true,
      format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
    },
    // A button per row; the page opens the trip's details when it is pressed. The column holds no data.
    {
      id: 'open',
      header: 'Details',
      width: 108,
      ...pinRight,
      sortable: false,
      filterable: false,
      resizable: false,
      cell: { kind: 'button', label: 'Details', action: 'details' },
    },
  ];
}

// "Merge repeated cells": Payment and Rate draw a run of equal values as one tall cell. A Rate cell
// never reaches over a change of Payment.
export const MERGED: Record<string, AeGridRowSpan | true> = {
  payment: true,
  rate: { within: ['payment'] },
};
export const MERGE_SORT: AeGridSortItem[] = [
  { column: 'payment', direction: 'asc' },
  { column: 'rate', direction: 'asc' },
];

// What the formulas give, for the copies of rows that the page pins to the top: a pinned copy is not
// a row of the data, so the grid calculates nothing for it.
export const DERIVED: Record<string, (row: Record<string, number>) => number | null> = {
  tipShare: (row) => (row.fare > 0 ? row.tip / row.fare : null),
  perMile: (row) => (row.distance > 0 ? row.fare / row.distance : null),
  day: (row) => Math.floor(row.pickup / DAY_MS) * DAY_MS,
};

// Headings above the column headers; each folds down to one column.
export const COLUMN_GROUPS: AeGridColumnGroup[] = [
  {
    id: 'ride',
    header: 'Ride',
    collapsible: true,
    collapsedShows: ['pickup'],
    children: ['pickup', 'dropoff', 'passengers', 'distance', 'rate'],
  },
  {
    id: 'money',
    header: 'Money',
    collapsible: true,
    collapsedShows: ['total'],
    children: ['payment', 'fare', 'tip', 'tipShare', 'perMile', 'tolls', 'total'],
  },
  {
    id: 'places',
    header: 'Places',
    collapsible: true,
    collapsedShows: ['pickupZone'],
    children: ['pickupZone', 'dropoffZone'],
  },
];

const pivotOf = (column: string): AeGridPivot => ({
  rows: [{ column: 'payment' }],
  columns: [{ column }],
  values: [
    { column: 'trip', aggregate: 'count' },
    { column: 'fare', aggregate: 'avg' },
    { column: 'tip', aggregate: 'sum' },
    { column: 'tipShare', aggregate: 'avg' },
  ],
  rowTotals: true,
  grandTotal: true,
});
export const PIVOTS: Record<string, AeGridPivot> = {
  rate: pivotOf('rate'),
  passengers: pivotOf('passengers'),
};

export const GROUPS: Record<string, AeGridGroupItem[]> = {
  '': [],
  payment: [{ column: 'payment' }],
  rate: [{ column: 'rate' }],
  passengers: [{ column: 'passengers' }],
  zone: [{ column: 'pickupZone', orderBy: 'count', direction: 'desc' }],
  top5: [{ column: 'pickupZone', orderBy: 'count', direction: 'desc', limit: 5 }],
  both: [{ column: 'payment' }, { column: 'rate' }],
};

// Charts are a few lines of data too; the grid draws them itself and they follow the rows.
export const CHARTS: Record<string, AeGridChart> = {
  // filterByCategory: a click on a bar filters the grid to that payment type
  'pay-trips': {
    id: 'pay-trips',
    type: 'bar',
    category: 'payment',
    series: ['trip'],
    aggregate: 'count',
    order: 'value',
    title: 'Trips by payment type',
    labels: true,
    filterByCategory: true,
  },
  'pay-avg': {
    id: 'pay-avg',
    type: 'column',
    category: 'payment',
    series: ['fare', 'tip'],
    aggregate: 'avg',
    title: 'Average fare and tip by payment type',
    labels: true,
  },
  // axis: 'time' puts every day where its date is
  days: {
    id: 'days',
    type: 'line',
    category: 'day',
    series: ['trip'],
    aggregate: 'count',
    axis: 'time',
    title: 'Trips per day',
  },
};
// What the Chart list offers: one chart, or the two that show how one follows the other.
export const CHART_SETS: Record<string, string[]> = {
  'pay-trips': ['pay-trips'],
  'pay-avg': ['pay-avg'],
  days: ['days'],
  'pay-days': ['pay-trips', 'days'],
};

// "Card trips over $50 that tipped under 10 %": three conditions, one of them on a calculated column.
export const LOW_TIP: AeGridAdvancedFilter = {
  op: 'and',
  conditions: [
    { column: 'payment', kind: 'text', op: 'equals', value: 'Credit card' },
    { column: 'fare', kind: 'number', op: 'gt', value: 50 },
    { column: 'tipShare', kind: 'number', op: 'lt', value: 0.1 },
  ],
};

export const FILTERS: Record<string, AeGridFilters> = {
  tip: { tip: { kind: 'number', op: 'gt', value: 20 } },
  jfk: {
    rate: { kind: 'text', op: 'equals', value: 'JFK' },
    payment: { kind: 'text', op: 'equals', value: 'Cash' },
  },
  top: { tip: { kind: 'number', op: 'top', value: 10 } },
  // a condition and a list of values on one column
  passengers: {
    passengers: {
      kind: 'combined',
      condition: { kind: 'number', op: 'gte', value: 2 },
      set: { kind: 'set', values: [2, 3, 4, 7, 8, 9] },
    },
  },
};

// The menu of a cell (right-click, long press, Shift+F10) is a list: the grid's own items by name,
// and one item of this page. The grid leaves out what does not apply to the cell under the pointer.
export const cellMenu = (german: boolean, trips: boolean): AeGridContextMenu => ({
  items: [
    {
      id: 'trip-details',
      label: german
        ? trips
          ? 'Details dieser Fahrt anzeigen'
          : 'Details dieser Zeile anzeigen'
        : `Show this ${trips ? 'trip' : 'row'}'s details`,
      icon: 'info',
    },
    'separator',
    'copy',
    'copyWithHeaders',
    'cut',
    'paste',
    'separator',
    'editCell',
    'clearCells',
    'fillDown',
    'fillRight',
    'commitEdits',
    'discardEdits',
    'separator',
    'showNote',
    'editNote',
    'deleteNote',
    'separator',
    'filterByValue',
    'clearColumnFilter',
    'sort',
    'groupByColumn',
    'separator',
    'expand',
    'collapse',
    'expandAll',
    'collapseAll',
    'separator',
    'pin',
    'hideColumn',
    'autoSizeColumn',
    'selectAll',
    'chart',
    'export',
  ],
});

// Two notes to start with. Without a row id field, a note names its row by its place in the data.
export const sampleNotes = (): AeGridNote[] => [
  {
    rowId: 0,
    columnId: 'tip',
    text: 'A sample note. Right-click or long-press any cell to add one of your own.',
  },
  { rowId: 4, columnId: 'fare', text: 'Notes stay with their cell while you sort and filter.' },
];

// German for the texts a reader meets first (menus, status bar, totals, pager). The rest stays English.
export const GERMAN: Record<string, string> = {
  menuSortAscending: 'Aufsteigend sortieren',
  menuSortDescending: 'Absteigend sortieren',
  menuClearSort: 'Sortierung aufheben',
  menuFilter: 'Filtern…',
  menuClearFilter: 'Filter entfernen',
  menuPinLeft: 'Links anheften',
  menuPinRight: 'Rechts anheften',
  menuUnpin: 'Lösen',
  menuGroup: 'Nach dieser Spalte gruppieren',
  menuUngroup: 'Gruppierung aufheben',
  menuAggregate: 'Aggregation',
  menuAggSum: 'Summe',
  menuAggAvg: 'Durchschnitt',
  menuAggMin: 'Minimum',
  menuAggMax: 'Maximum',
  menuAggCount: 'Anzahl',
  menuAggNone: 'Keine',
  menuAutoSize: 'Spaltenbreite anpassen',
  menuAutoSizeAll: 'Alle Spaltenbreiten anpassen',
  menuHide: 'Spalte ausblenden',
  menuChoose: 'Spalten auswählen…',
  menuReset: 'Spalten zurücksetzen',
  chooserTitle: 'Spalten',
  chooserSearch: 'Spalten suchen',
  chooserShowAll: 'Alle anzeigen',
  close: 'Schließen',
  statusRows: 'Zeilen',
  statusLoaded: 'Geladen',
  statusFiltered: 'Gefiltert',
  statusSelected: 'Ausgewählt',
  statusCount: 'Anzahl',
  statusSum: 'Summe',
  statusAvg: 'Durchschnitt',
  statusMin: 'Min',
  statusMax: 'Max',
  total: 'Gesamt',
  aggSum: 'Summe',
  aggAvg: 'Durchschnitt',
  aggCount: 'Anzahl',
  aggMin: 'Minimum',
  aggMax: 'Maximum',
  empty: 'Keine Zeilen',
  loading: 'Wird geladen…',
  working: 'Wird berechnet…',
  selectAllRows: 'Alle Zeilen auswählen',
  selectRow: 'Zeile auswählen',
  rowNumberLabel: 'Zeilennummer',
  remoteLoading: 'Zeilen werden geladen',
  remoteRetry: 'Erneut versuchen',
  contextCopy: 'Kopieren',
  contextCopyWithHeaders: 'Mit Überschriften kopieren',
  contextCut: 'Ausschneiden',
  contextPaste: 'Einfügen',
  contextEditCell: 'Zelle bearbeiten',
  contextClearCell: 'Zelle leeren',
  contextClearCells: 'Zellen leeren',
  contextFillDown: 'Nach unten ausfüllen',
  contextFillRight: 'Nach rechts ausfüllen',
  contextSelectAll: 'Alles auswählen',
  contextShowNote: 'Notiz anzeigen',
  contextAddNote: 'Notiz hinzufügen…',
  contextEditNote: 'Notiz bearbeiten…',
  contextDeleteNote: 'Notiz löschen',
  contextSort: 'Sortieren',
  contextFilterByValue: 'Nach diesem Wert filtern',
  contextClearColumnFilter: 'Filter dieser Spalte entfernen',
  contextPin: 'Spalte anheften',
  contextHideColumn: 'Spalte ausblenden',
  contextExport: 'Exportieren',
  contextExpand: 'Aufklappen',
  contextCollapse: 'Zuklappen',
  contextExpandAll: 'Alle aufklappen',
  contextCollapseAll: 'Alle zuklappen',
  noteSave: 'Speichern',
  noteDelete: 'Löschen',
  noteCancel: 'Abbrechen',
  findInput: 'Suchen',
  findNext: 'Nächster Treffer',
  findPrevious: 'Vorheriger Treffer',
  findNone: 'Keine Treffer',
  sideColumns: 'Spalten',
  sideFilters: 'Filter',
  pagerPageSize: 'Zeilen pro Seite',
  pagerRows: '{first}–{last} von {total}',
  pagerPage: 'Seite',
  pagerOf: 'von {pages}',
  pagerFirst: 'Erste Seite',
  pagerPrevious: 'Vorherige Seite',
  pagerNext: 'Nächste Seite',
  pagerLast: 'Letzte Seite',
  menuChart: 'Diagramm',
  chartRemove: 'Entfernen',
  statusDates: 'Datumswerte',
  statusEarliest: 'Frühestes',
  statusLatest: 'Spätestes',
  contextExportCsv: 'CSV (aktuelle Ansicht)',
  contextExportXlsx: 'XLSX (aktuelle Ansicht)',
  contextExportPdf: 'PDF (aktuelle Ansicht)',
  exportProgressLabel: 'Export',
  exportStarting: 'Export nach {format}…',
  exportProgress: 'Export nach {format}: {done} von {total} Zeilen',
  exportProgressRows: 'Export nach {format}: {done} Zeilen',
  exportCancel: 'Abbrechen',
  exportCancelled: 'Export abgebrochen',
  exportClose: 'Schließen',
  exportTruncated:
    'Die ersten {count} Zeilen wurden nach {format} exportiert; der Rest passte nicht hinein',
  chartFilterClear: 'Filter entfernen',
  'chartFiltered#one': 'Die Tabelle ist auf {category} gefiltert.',
  chartMarkFiltered: '{name} (im Filter)',
  chartSettingFilter: 'Klick auf einen Wert filtert die Tabelle',
  chartSettingTime: 'Datumswerte auf einer Zeitachse',
};
