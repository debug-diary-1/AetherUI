// Dataset for the Grid demo: a shipment list shaped like an operations table.
// Deterministic (fixed seed, no Math.random(), no clock), so every visit shows the same rows.

import type { AeGridColumn } from '@aetherui-kit/grid';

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
    rows.push({
      id: `SHP-${10001 + i}`,
      customer: pick(CUSTOMERS),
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

/** Markup of the demo; `gridAttributes` varies between the variants. */
export const gridDemoHtml = (gridAttributes = '') =>
  `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px;">
  <ae-input id="grid-quick-filter" type="search" aria-label="Quick filter" placeholder="Quick filter"></ae-input>
  <ae-button id="grid-group" variant="secondary" size="sm">Group by region</ae-button>
  <ae-button id="grid-undo" variant="secondary" size="sm">Undo</ae-button>
  <ae-button id="grid-redo" variant="secondary" size="sm">Redo</ae-button>
  <ae-button id="grid-export-csv" variant="secondary" size="sm">Export CSV</ae-button>
  <ae-button id="grid-export-xlsx" variant="secondary" size="sm">Export XLSX</ae-button>
</div>
<ae-grid id="shipments" aria-label="Shipments" locale="en-US" row-id="id" edit-mode="apply" filter-row${
    gridAttributes ? ` ${gridAttributes}` : ''
  }></ae-grid>
<p id="grid-status" role="status" style="margin-top: 8px; font-size: 0.8125rem;"></p>`;

/** Prints plain data as a JavaScript literal, the way it would be typed by hand. */
function toSource(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toSource).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, item]) => `${key}: ${toSource(item)}`);
    return `{ ${entries.join(', ')} }`;
  }
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return String(value);
}

const listSource = (items: unknown[]) =>
  `[\n${items.map((item) => `  ${toSource(item)},`).join('\n')}\n]`;

/**
 * The script shown in the code panel. It is generated from the real column
 * definitions, so the code people copy matches the demo they see.
 */
export const gridDemoScript = `const grid = document.querySelector('#shipments');
const status = document.querySelector('#grid-status');

grid.columns = ${listSource(shipmentColumns)};

// Three of the demo's 2,000 rows. Assign your own array of row objects.
grid.data = ${listSource(createShipments(3))};

// Sort from the headers, filter from the filter row or the column menus, and
// double-click a cell to edit it: with edit-mode="apply" the grid writes the edit.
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
grid.addEventListener('ae-grid-render', () => {
  status.textContent = grid.filteredRowCount + ' of ' + grid.totalRowCount + ' shipments';
});`;
