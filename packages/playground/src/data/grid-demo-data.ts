// Dataset for the Grid demo: a shipment list shaped like an operations table.
// Deterministic (fixed seed, no Math.random(), no clock), so every visit shows the same rows.

import type {
  AeGridChart,
  AeGridColumn,
  AeGridColumnGroup,
  AeGridDetail,
  AeGridGroupItem,
  AeGridNote,
  AeGridPagination,
  AeGridPivot,
  AeGridSortItem,
} from '@aetherui-kit/grid';

// A type alias (not an interface), so rows are assignable to the grid's row type.
export type Shipment = {
  id: string;
  customer: string;
  region: string;
  country: string;
  carrier: string;
  status: string;
  shipped: string;
  weight: number;
  cost: number;
  insured: boolean;
  // Not columns: the detail row shows these.
  contact: string;
  reference: string;
  instructions: string;
};

const DAY = 86_400_000;

const DESTINATIONS: [region: string, country: string][] = [
  ['EMEA', 'Norway'],
  ['EMEA', 'Germany'],
  ['EMEA', 'France'],
  ['EMEA', 'Spain'],
  ['EMEA', 'South Africa'],
  ['Americas', 'United States'],
  ['Americas', 'Canada'],
  ['Americas', 'Brazil'],
  ['Americas', 'Mexico'],
  ['APAC', 'Japan'],
  ['APAC', 'India'],
  ['APAC', 'Australia'],
  ['APAC', 'Singapore'],
];

const CUSTOMERS = [
  'Alpine Tools',
  'Atlas Cycles',
  'Brightside Cafe',
  'Cobalt Labs',
  'Fjord Supply',
  'Harbor Foods',
  'Juniper Health',
  'Kestrel Air',
  'Linden Books',
  'Lumen Studio',
  'Meridian Freight',
  'Pine & Oak',
  'Quarry Stone',
  'Redwood Energy',
  'Saffron Kitchen',
  'Tidewater Marine',
];

const INSTRUCTIONS = [
  'Deliver to the loading dock',
  'Call before delivery',
  'Signature required',
  'Leave with reception',
  'Weekdays only, 8 to 16',
];

export const CARRIERS = ['Northline', 'Skyfreight', 'Harbor Express', 'Continental Rail'];
export const SHIPMENT_STATUSES = ['Booked', 'In transit', 'Delivered', 'Delayed'];

/** A small seeded pseudo-random generator (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function createShipments(count = 2000, seed = 21): Shipment[] {
  const random = seededRandom(seed);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const rows: Shipment[] = [];
  for (let i = 0; i < count; i++) {
    const [region, country] = pick(DESTINATIONS);
    const weight = Math.round((5 + random() * 995) * 10) / 10;
    const customer = pick(CUSTOMERS);
    rows.push({
      id: `SHP-${10001 + i}`,
      customer,
      region,
      country,
      carrier: pick(CARRIERS),
      status: pick(SHIPMENT_STATUSES),
      shipped: new Date(Date.UTC(2024, 0, 1) + Math.floor(random() * 365) * DAY)
        .toISOString()
        .slice(0, 10),
      weight,
      cost: Math.round(weight * (1.5 + random() * 3) * 100) / 100,
      insured: random() < 0.6,
      contact: `logistics@${customer.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      reference: `PO-${48000 + ((i * 7919) % 9000)}`,
      instructions: INSTRUCTIONS[i % INSTRUCTIONS.length],
    });
  }
  return rows;
}

const options = (values: string[]) => values.map((value) => ({ value }));

/** Columns of the demo. Editors and aggregates are plain data on the column. */
export const shipmentColumns: AeGridColumn[] = [
  { id: 'id', header: 'Shipment', width: 120, pin: 'left' },
  {
    id: 'customer',
    header: 'Customer',
    width: 170,
    editable: true,
    editor: { required: true, maxLength: 80 },
  },
  { id: 'region', header: 'Region', width: 110 },
  { id: 'country', header: 'Country', width: 140 },
  {
    id: 'carrier',
    header: 'Carrier',
    width: 150,
    editable: true,
    editor: { kind: 'select', required: true, options: options(CARRIERS) },
  },
  {
    id: 'status',
    header: 'Status',
    width: 120,
    editable: true,
    editor: { kind: 'select', required: true, options: options(SHIPMENT_STATUSES) },
  },
  {
    id: 'shipped',
    header: 'Shipped',
    type: 'date',
    width: 150,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  {
    id: 'weight',
    header: 'Weight (kg)',
    type: 'number',
    width: 130,
    aggregate: 'sum',
    editable: true,
    editor: { required: true, min: 0.1, max: 30000 },
    format: { kind: 'number', maximumFractionDigits: 1 },
  },
  {
    id: 'cost',
    header: 'Cost',
    type: 'number',
    width: 130,
    aggregate: 'sum',
    editable: true,
    editor: { required: true, min: 0, step: 0.01 },
    format: { kind: 'currency', currency: 'USD' },
  },
  {
    id: 'insured',
    header: 'Insured',
    type: 'boolean',
    width: 100,
    editable: true,
    format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
  },
];

/** Header cells above the columns. A collapsed group keeps the columns named in `collapsedShows`. */
export const shipmentColumnGroups: AeGridColumnGroup[] = [
  { id: 'shipment', header: 'Shipment', children: ['id', 'customer'] },
  {
    id: 'destination',
    header: 'Destination',
    collapsible: true,
    collapsedShows: ['country'],
    children: ['region', 'country'],
  },
  {
    id: 'handling',
    header: 'Handling',
    collapsible: true,
    collapsedShows: ['status'],
    children: ['carrier', 'status', 'shipped'],
  },
  {
    id: 'load',
    header: 'Load',
    collapsible: true,
    collapsedShows: ['cost'],
    // `rate` is the calculated column; the id takes effect when that column is shown.
    children: ['weight', 'cost', 'rate', 'insured'],
  },
];

/** How two columns draw their values when "Cell displays" is on. The values stay as they are. */
export const shipmentDisplays: Record<string, Partial<AeGridColumn>> = {
  status: {
    cell: {
      kind: 'badge',
      toneMap: { Booked: 'info', 'In transit': 'muted', Delivered: 'positive', Delayed: 'warning' },
    },
  },
  insured: { cell: { kind: 'boolean' } },
};

/** The editors of "Richer editors": searchable dropdowns, a calendar, a spin button, a checkbox. */
export const shipmentEditors: Record<string, Partial<AeGridColumn>> = {
  carrier: { editor: { kind: 'richSelect', required: true, options: options(CARRIERS) } },
  status: { editor: { kind: 'richSelect', required: true, options: options(SHIPMENT_STATUSES) } },
  shipped: { editable: true, editor: { required: true, min: '2024-01-01', max: '2024-12-31' } },
  cost: { editor: { required: true, min: 0, step: 0.01, spinner: true } },
  insured: { editor: { kind: 'checkbox' } },
};

/** The calculated column: a formula over other columns of the row, as text. */
export const shipmentRateColumn: AeGridColumn = {
  id: 'rate',
  header: 'Cost per kg',
  width: 130,
  formula: 'ROUND([cost] / [weight], 2)',
  format: { kind: 'currency', currency: 'USD' },
};

/** Notes on two cells of the first rows. */
export const shipmentNotes: AeGridNote[] = [
  { rowId: 'SHP-10002', columnId: 'cost', text: 'Rate agreed by phone', author: 'Dana' },
  { rowId: 'SHP-10004', columnId: 'status', text: 'The customer asked for a later date' },
];

/**
 * "Merged cells": equal values under each other become one tall cell. The customers merge
 * inside their country and the carriers inside their customer, so the runs are a few rows long.
 */
export const shipmentSpans: Record<string, Partial<AeGridColumn>> = {
  customer: { rowSpan: { within: ['country'] } },
  carrier: { rowSpan: { within: ['country', 'customer'] } },
};

/** Merged cells need equal values next to each other, so the switch sorts by these. */
export const shipmentSpanSort: AeGridSortItem[] = [
  { column: 'country', direction: 'asc' },
  { column: 'customer', direction: 'asc' },
  { column: 'carrier', direction: 'asc' },
];

/** Pages of 50 rows, with a pager under the rows. */
export const shipmentPagination: AeGridPagination = { pageSize: 50, pageSizes: [25, 50, 100] };

/**
 * One chart as data: the cost of the rows in the view, summed per region. A click on a
 * column filters the grid to that region (`filterByCategory`).
 */
export const shipmentChart: AeGridChart[] = [
  {
    id: 'cost',
    type: 'column',
    category: 'region',
    series: ['cost'],
    title: 'Cost by region',
    filterByCategory: true,
  },
];

/** The cost per day of shipping, on a time axis: every day stands where its date is. */
export const shipmentTimeChart: AeGridChart[] = [
  {
    id: 'days',
    type: 'line',
    category: 'shipped',
    series: ['cost'],
    axis: 'time',
    maxCategories: 400,
    title: 'Cost by day',
  },
];

/** The five countries with the largest cost, largest first. */
export const shipmentTopGroups: AeGridGroupItem[] = [
  { column: 'country', orderBy: 'aggregate', orderColumn: 'cost', direction: 'desc', limit: 5 },
];

/** The columns for the column switches that are on. */
export function shipmentColumnsWith(chosen: {
  displays: boolean;
  editors: boolean;
  formula: boolean;
  merged: boolean;
}): AeGridColumn[] {
  const columns = shipmentColumns.map((column) => ({
    ...column,
    ...(chosen.displays ? shipmentDisplays[column.id ?? ''] : {}),
    ...(chosen.editors ? shipmentEditors[column.id ?? ''] : {}),
    ...(chosen.merged ? shipmentSpans[column.id ?? ''] : {}),
  }));
  if (chosen.formula) {
    columns.splice(columns.findIndex((column) => column.id === 'cost') + 1, 0, shipmentRateColumn);
  }
  return columns;
}

/** Cost by destination and status: row groups open like a tree, statuses become columns. */
export const shipmentPivot: AeGridPivot = {
  rows: [{ column: 'region' }, { column: 'country' }],
  columns: [{ column: 'status' }],
  values: [{ column: 'cost', aggregate: 'sum' }],
  rowTotals: true,
  grandTotal: true,
};

/** The detail under a row: fields of the row that are not columns, as text. */
export const shipmentDetail: AeGridDetail = {
  template: 'keyValue',
  fields: [
    { field: 'contact', label: 'Contact' },
    { field: 'reference', label: 'Customer reference' },
    { field: 'instructions', label: 'Delivery instructions' },
  ],
};

/** The switches of the demo, by id. */
export type GridDemoOption =
  | 'pivot'
  | 'column-groups'
  | 'status-bar'
  | 'row-numbers'
  | 'detail'
  | 'rtl'
  | 'side-bar'
  | 'filter-bar'
  | 'fill-handle'
  | 'batch'
  | 'notes'
  | 'displays'
  | 'editors'
  | 'formula'
  | 'pagination'
  | 'chart'
  | 'time-chart'
  | 'merged'
  | 'top-groups';

const OPTIONS: [id: GridDemoOption, label: string][] = [
  ['pivot', 'Pivot'],
  ['column-groups', 'Column groups'],
  ['status-bar', 'Status bar'],
  ['row-numbers', 'Row numbers'],
  ['detail', 'Detail rows'],
  ['rtl', 'Right to left'],
];

const TOOL_OPTIONS: [id: GridDemoOption, label: string][] = [
  ['side-bar', 'Side bar'],
  ['filter-bar', 'Advanced filter bar'],
  ['fill-handle', 'Fill handle'],
  ['batch', 'Batch edits'],
  ['notes', 'Notes'],
  ['displays', 'Cell displays'],
  ['editors', 'Richer editors'],
  ['formula', 'Calculated column'],
];

const MORE_OPTIONS: [id: GridDemoOption, label: string][] = [
  ['pagination', 'Pages'],
  ['chart', 'Chart'],
  ['time-chart', 'Chart over time'],
  ['merged', 'Merged cells'],
  ['top-groups', '5 largest countries'],
];

const switches = (list: [id: GridDemoOption, label: string][], checked: GridDemoOption[]) =>
  list
    .map(
      ([id, label]) =>
        `  <ae-switch id="grid-${id}" size="sm"${checked.includes(id) ? ' checked' : ''}>${label}</ae-switch>`,
    )
    .join('\n');

/**
 * Markup of the demo. `gridAttributes` and the switches that start checked
 * (`options`) vary between the variants.
 */
export const gridDemoHtml = (gridAttributes = '', options: GridDemoOption[] = []) =>
  `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px;">
  <ae-input id="grid-quick-filter" type="search" aria-label="Quick filter" placeholder="Quick filter"></ae-input>
  <ae-button id="grid-group" variant="secondary" size="sm">Group by region</ae-button>
  <ae-button id="grid-undo" variant="secondary" size="sm">Undo</ae-button>
  <ae-button id="grid-redo" variant="secondary" size="sm">Redo</ae-button>
  <ae-button id="grid-export-csv" variant="secondary" size="sm">Export CSV</ae-button>
  <ae-button id="grid-export-xlsx" variant="secondary" size="sm">Export XLSX</ae-button>
  <ae-button id="grid-export-pdf" variant="secondary" size="sm">Export PDF</ae-button>
  <ae-button id="grid-find" variant="secondary" size="sm">Find…</ae-button>
</div>
<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; margin-bottom: 12px;">
${switches(OPTIONS, options)}
</div>
<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; margin-bottom: 12px;">
${switches(TOOL_OPTIONS, options)}
  <ae-button id="grid-save" variant="secondary" size="sm" disabled>Save changes</ae-button>
  <ae-button id="grid-discard" variant="secondary" size="sm" disabled>Discard changes</ae-button>
</div>
<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; margin-bottom: 12px;">
${switches(MORE_OPTIONS, options)}
</div>
<ae-grid id="shipments" aria-label="Shipments" locale="en-US" row-id="id" edit-mode="apply" filter-row style="--ae-grid-chart-height: 10rem"${
    gridAttributes ? ` ${gridAttributes}` : ''
  }></ae-grid>
<p id="grid-status" role="status" style="margin-top: 8px; font-size: 0.8125rem;"></p>`;

/** A property name as it is typed: bare when it is an identifier, quoted otherwise. */
const keySource = (key: string) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : toSource(key));

/** Prints plain data as a JavaScript literal, the way it would be typed by hand. */
function toSource(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toSource).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(
      ([key, item]) => `${keySource(key)}: ${toSource(item)}`,
    );
    return `{ ${entries.join(', ')} }`;
  }
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return String(value);
}

const listSource = (items: unknown[]) =>
  `[\n${items.map((item) => `  ${toSource(item)},`).join('\n')}\n]`;

const objectSource = (value: object) =>
  `{\n${Object.entries(value)
    .map(([key, item]) => `  ${keySource(key)}: ${toSource(item)},`)
    .join('\n')}\n}`;

/**
 * The script shown in the code panel. It is generated from the real column
 * definitions, so the code people copy matches the demo they see.
 */
export const gridDemoScript = `const grid = document.querySelector('#shipments');
const status = document.querySelector('#grid-status');

const columns = ${listSource(shipmentColumns)};
grid.columns = columns;

// Three of the demo's 2,000 rows. Assign your own array of row objects.
grid.data = ${listSource(createShipments(3))};

// Sort from the headers, filter from the filter row or the column menus, and
// double-click a cell to edit it: with edit-mode="apply" the grid writes the edit.
// A right click on a cell opens the cell menu, and Ctrl+F in the grid finds text.
document.querySelector('#grid-quick-filter').addEventListener('ae-input-input', (event) => {
  grid.quickFilter = event.detail.value;
});
document.querySelector('#grid-group').addEventListener('click', () => {
  grid.group = grid.group.length > 0 ? [] : [{ column: 'region' }];
  grid.grandTotal = grid.group.length > 0;
});
document.querySelector('#grid-undo').addEventListener('click', () => grid.undo());
document.querySelector('#grid-redo').addEventListener('click', () => grid.redo());
document.querySelector('#grid-export-csv').addEventListener('click', () => {
  grid.exportCsv({ downloadFileName: 'shipments.csv' });
});
document.querySelector('#grid-export-xlsx').addEventListener('click', () => {
  grid.exportXlsx({ sheetName: 'Shipments', downloadFileName: 'shipments.xlsx' });
});
// The PDF is written by the grid. Without a font it holds Latin text (Windows-1252)
// and any other character is written as "?"; for other scripts hand over a font you
// loaded: exportPdf({ font }). A PDF holds at most 2,000 pages unless maxPages says more.
document.querySelector('#grid-export-pdf').addEventListener('click', () => {
  grid.exportPdf({ title: 'Shipments', orientation: 'landscape', downloadFileName: 'shipments.pdf' });
});
document.querySelector('#grid-find').addEventListener('click', () => grid.openFind());
grid.addEventListener('ae-grid-render', () => {
  status.textContent = grid.filteredRowCount + ' of ' + grid.totalRowCount + ' shipments';
});

// The switches. Each setting is plain data on the grid; a switch that starts
// checked is applied at once.
const columnGroups = ${listSource(shipmentColumnGroups)};
const pivot = ${objectSource(shipmentPivot)};
const detail = ${objectSource(shipmentDetail)};

const option = (id, apply) => {
  const control = document.querySelector('#' + id);
  apply(control.hasAttribute('checked'));
  control.addEventListener('ae-switch-change', (event) => apply(event.detail.checked));
};
// A pivot shows aggregates: editing, row selection and detail rows are off while it is on.
option('grid-pivot', (on) => (grid.pivot = on ? pivot : null));
// The side bar can build and remove a pivot too, so the switch follows the grid.
grid.addEventListener('ae-grid-pivot', () => {
  document.querySelector('#grid-pivot').checked = grid.pivot !== null;
});
option('grid-column-groups', (on) => (grid.columnGroups = on ? columnGroups : []));
option('grid-status-bar', (on) => (grid.statusBar = on));
option('grid-row-numbers', (on) => (grid.rowNumbers = on));
option('grid-detail', (on) => (grid.detail = on ? detail : null));
option('grid-rtl', (on) => (grid.dir = on ? 'rtl' : 'ltr'));

// The tools: a side bar with the Columns and Filters panels, a bar for typing a
// filter over several columns, a fill handle (also Ctrl+D and Ctrl+R) and notes.
const notes = ${listSource(shipmentNotes)};
option('grid-side-bar', (on) => (grid.sideBar = on));
option('grid-filter-bar', (on) => (grid.advancedFilterBar = on));
option('grid-fill-handle', (on) => (grid.fillHandle = on));
option('grid-notes', (on) => (grid.notes = on ? notes : []));

// Batch edits: what the user changes is held until it is saved or discarded.
// A commit is refused while a pivot is shown, so Save is disabled then.
const save = document.querySelector('#grid-save');
const discard = document.querySelector('#grid-discard');
const showPending = () => {
  save.disabled = grid.pendingCount === 0 || grid.pivot !== null;
  discard.disabled = grid.pendingCount === 0;
};
option('grid-batch', (on) => {
  if (!on) grid.discardEdits();
  grid.editBatch = on;
  showPending();
});
grid.addEventListener('ae-grid-pending-change', showPending);
grid.addEventListener('ae-grid-pivot', showPending);
save.addEventListener('click', () => grid.commitEdits());
discard.addEventListener('click', () => grid.discardEdits());

// Cell displays, richer editors and a calculated column are keys of a column.
const displays = ${objectSource(shipmentDisplays)};
const editors = ${objectSource(shipmentEditors)};
const rate = ${toSource(shipmentRateColumn)};
// Merged cells are keys of a column too: equal values under each other become one cell.
const spans = ${objectSource(shipmentSpans)};
const chosen = { displays: false, editors: false, formula: false, merged: false };
const applyColumns = () => {
  const list = columns.map((column) => ({
    ...column,
    ...(chosen.displays ? displays[column.id] : {}),
    ...(chosen.editors ? editors[column.id] : {}),
    ...(chosen.merged ? spans[column.id] : {}),
  }));
  if (chosen.formula) list.splice(list.findIndex((column) => column.id === 'cost') + 1, 0, rate);
  grid.columns = list;
};
for (const key of ['displays', 'editors', 'formula', 'merged']) {
  option('grid-' + key, (on) => {
    chosen[key] = on;
    applyColumns();
    // Equal values have to be next to each other to merge.
    if (key === 'merged' && on) grid.sort = ${toSource(shipmentSpanSort)};
  });
}

// Pages, charts and the largest groups are plain data as well. A click on a column of
// the first chart filters the grid to that region; the second chart places the days
// where their dates are. With "charting" the cell menu has a Chart submenu.
const pagination = ${toSource(shipmentPagination)};
const byRegion = ${toSource(shipmentChart[0])};
const byDay = ${toSource(shipmentTimeChart[0])};
const topGroups = ${toSource(shipmentTopGroups)};
option('grid-pagination', (on) => (grid.pagination = on ? pagination : false));
const shown = { region: false, day: false };
const applyCharts = () => {
  const both = shown.region && shown.day;
  // Two charts stand side by side under the rows: give them and the rows more room.
  grid.style.height = both ? '40rem' : '';
  grid.style.setProperty('--ae-grid-chart-height', both ? '18rem' : '10rem');
  grid.charting = shown.region || shown.day;
  grid.charts = [...(shown.region ? [byRegion] : []), ...(shown.day ? [byDay] : [])];
};
option('grid-chart', (on) => {
  shown.region = on;
  applyCharts();
});
option('grid-time-chart', (on) => {
  shown.day = on;
  applyCharts();
});
option('grid-top-groups', (on) => {
  if (!on && !grid.group.some((item) => item.limit)) return; // leave other groups alone
  grid.group = on ? topGroups : [];
  grid.grandTotal = on;
});`;
