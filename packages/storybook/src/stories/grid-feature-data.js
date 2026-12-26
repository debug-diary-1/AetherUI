// Data for the "Grid Features" stories. Everything is fixed or comes from the seeded
// generator in grid-data.js, so stories and snapshots show the same rows every time.

import { createOrders } from './grid-data.js';

/** Sum of a field over rows, rounded to cents (the data has two decimals). */
export const sumOf = (rows, field) =>
  Math.round(rows.reduce((sum, row) => sum + (Number(row[field]) || 0), 0) * 100) / 100;

// ── Accounts with their orders (master/detail) ───────────────────────────────

const ACCOUNT_NAMES = [
  ['Alpine Tools', 'Switzerland', 'Mara Keller'],
  ['Atlas Cycles', 'Netherlands', 'Jonas Visser'],
  ['Brightside Cafe', 'Ireland', 'Ines Byrne'],
  ['Cobalt Labs', 'Germany', 'Ravi Brandt'],
  ['Fjord Supply', 'Norway', 'Mara Keller'],
  ['Harbor Foods', 'Denmark', 'Jonas Visser'],
  ['Juniper Health', 'Sweden', 'Ines Byrne'],
  ['Kestrel Air', 'France', 'Ravi Brandt'],
];

export function createAccounts() {
  const orders = createOrders(40, 21);
  return ACCOUNT_NAMES.map(([name, country, manager], index) => {
    const own = orders
      .filter((_, position) => position % ACCOUNT_NAMES.length === index)
      .map((order) => ({
        no: order.id,
        placed: order.placed,
        status: order.status,
        quantity: order.quantity,
        total: order.total,
      }));
    return {
      id: `acc-${index + 1}`,
      name,
      country,
      manager,
      email: `orders@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      vat: `${country.slice(0, 2).toUpperCase()}${String(100200300 + index * 7919)}`,
      since: `20${String(11 + index).padStart(2, '0')}-0${(index % 9) + 1}-15`,
      orderCount: own.length,
      revenue: sumOf(own, 'total'),
      orders: own,
    };
  });
}

export const accountColumns = [
  { id: 'name', header: 'Account', width: 200 },
  { id: 'country', header: 'Country', width: 150 },
  { id: 'manager', header: 'Account manager', width: 180 },
  { id: 'orderCount', header: 'Orders', type: 'number', width: 100 },
  {
    id: 'revenue',
    header: 'Revenue',
    type: 'number',
    width: 140,
    format: { kind: 'currency', currency: 'USD' },
  },
  // Not shown as columns, but named by the key/value detail: labels and formats come from here.
  { id: 'email', header: 'E-mail', hidden: true },
  {
    id: 'since',
    header: 'Customer since',
    type: 'date',
    hidden: true,
    format: { kind: 'date', dateStyle: 'long', timeZone: 'UTC' },
  },
];

export const accountOrderColumns = [
  { id: 'no', header: 'Order', type: 'number', width: 100 },
  {
    id: 'placed',
    header: 'Placed',
    type: 'date',
    width: 150,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  { id: 'status', header: 'Status', width: 130 },
  { id: 'quantity', header: 'Qty', type: 'number', width: 90 },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 130,
    format: { kind: 'currency', currency: 'USD' },
  },
];

// ── Files (tree data by path, with roll-ups) ─────────────────────────────────

export const fileRows = [
  { path: 'docs', name: 'docs', kind: 'Folder', size: null },
  { path: 'docs/guide.md', name: 'guide.md', kind: 'Markdown', size: 18 },
  { path: 'docs/api', name: 'api', kind: 'Folder', size: null },
  { path: 'docs/api/grid.md', name: 'grid.md', kind: 'Markdown', size: 96 },
  { path: 'docs/api/events.md', name: 'events.md', kind: 'Markdown', size: 24 },
  { path: 'src', name: 'src', kind: 'Folder', size: null },
  { path: 'src/index.ts', name: 'index.ts', kind: 'TypeScript', size: 2 },
  { path: 'src/grid', name: 'grid', kind: 'Folder', size: null },
  { path: ['src', 'grid', 'ae-grid.ts'], name: 'ae-grid.ts', kind: 'TypeScript', size: 148 },
  { path: ['src', 'grid', 'styles.ts'], name: 'styles.ts', kind: 'TypeScript', size: 31 },
  { path: ['src', 'grid', 'types.ts'], name: 'types.ts', kind: 'TypeScript', size: 44 },
  { path: 'package.json', name: 'package.json', kind: 'JSON', size: 3 },
  { path: 'README.md', name: 'README.md', kind: 'Markdown', size: 12 },
];

export const fileColumns = [
  { id: 'name', header: 'Name', width: 260 },
  { id: 'kind', header: 'Kind', width: 140 },
  {
    id: 'size',
    header: 'Size (kB)',
    type: 'number',
    width: 130,
    aggregate: 'sum',
    format: { kind: 'number', maximumFractionDigits: 0 },
  },
];

// ── Trips (conditional tones, tooltips, textarea editor) ─────────────────────

export const tripRows = [
  [1, 'Mara', 42.5, 9, 12.4, 'Airport run; the passenger asked for a receipt by e-mail.'],
  [2, 'Jonas', 18, 0, -3.1, 'Short hop.'],
  [
    3,
    'Ines',
    27.25,
    30,
    104.5,
    'Late-night fare with a detour around the closed bridge on the ring road.',
  ],
  [4, 'Ravi', 64, 6.4, null, 'Waited ten minutes at pick-up.'],
  [5, 'Mara', 12.5, 2.5, 0, 'Paid in cash.'],
  [
    6,
    'Jonas',
    33,
    3,
    -18.75,
    'Two stops; the second address was changed during the trip by the passenger.',
  ],
  [7, 'Ines', 51.75, 12, 210, 'Fixed price to the trade fair.'],
  [8, 'Ravi', 22, 1, 4.2, 'No remarks.'],
].map(([id, driver, fare, tip, change, note]) => ({ id, driver, fare, tip, change, note }));

const usd = { kind: 'currency', currency: 'USD' };

export const tripColumns = [
  { id: 'id', header: 'Trip', type: 'number', width: 80, pin: 'left' },
  { id: 'driver', header: 'Driver', width: 120 },
  {
    id: 'fare',
    header: 'Fare',
    type: 'number',
    width: 120,
    format: usd,
    editable: true,
    editor: { required: true, min: 0 },
  },
  {
    id: 'tip',
    header: 'Tip',
    type: 'number',
    width: 120,
    format: usd,
    conditional: [
      // The numbers count in units of the fare of the same row.
      { when: { op: 'gt', value: 1 }, of: 'fare', tone: 'warning' },
      { when: { op: 'gte', value: 0.2 }, of: 'fare', tone: 'positive' },
    ],
  },
  {
    id: 'change',
    header: 'Change vs. last week (%)',
    type: 'number',
    width: 150,
    format: { kind: 'number', maximumFractionDigits: 1 },
    conditional: [
      { when: { op: 'blank' }, tone: 'muted' },
      { when: { op: 'gte', value: 100 }, tone: 'positive', bold: true },
      { when: { op: 'lt', value: 0 }, tone: 'negative' },
      { when: { op: 'equals', value: 0 }, tone: 'info' },
    ],
  },
  {
    id: 'note',
    header: 'Note',
    width: 220,
    tooltip: true,
    editable: true,
    editor: { kind: 'textarea', rows: 4, maxLength: 500 },
  },
];

// ── Segments (empty values: blank or SQL) ────────────────────────────────────

export const segmentRows = [
  ['Alpine Tools', 'Retail', 120],
  ['Atlas Cycles', 'Retail', 80],
  ['Brightside Cafe', '', 40],
  ['Cobalt Labs', null, 300],
  ['Fjord Supply', 'Wholesale', 220],
  ['Harbor Foods', '', 60],
  ['Juniper Health', null, 150],
  ['Kestrel Air', 'Wholesale', 500],
].map(([customer, segment, amount], index) => ({ id: index + 1, customer, segment, amount }));

export const segmentColumns = [
  { id: 'segment', header: 'Segment', width: 300, aggregate: 'count' },
  { id: 'customer', header: 'Customer', width: 200 },
  { id: 'amount', header: 'Amount', type: 'number', width: 140, aggregate: 'sum' },
];

// ── A small in-memory "server" for server-side rows ──────────────────────────

const compare = (a, b) => {
  if (a === b) return 0;
  if (a === null || a === undefined || a === '') return 1;
  if (b === null || b === undefined || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en');
};

const blank = (value) => value === null || value === undefined || value === '';

function passes(value, filter) {
  if (!filter) return true;
  if (filter.kind === 'compound') {
    const results = filter.conditions.map((condition) => passes(value, condition));
    return filter.join === 'or' ? results.some(Boolean) : results.every(Boolean);
  }
  if (filter.kind === 'set') {
    return filter.values.some((entry) => (entry === null ? blank(value) : entry === value));
  }
  if (filter.op === 'blank') return blank(value);
  if (filter.op === 'notBlank') return !blank(value);
  if (filter.kind === 'number') {
    if (blank(value)) return filter.op === 'notEquals';
    const number = Number(value);
    const operand = Number(filter.value);
    switch (filter.op) {
      case 'equals':
        return number === operand;
      case 'notEquals':
        return number !== operand;
      case 'lt':
        return number < operand;
      case 'lte':
        return number <= operand;
      case 'gt':
        return number > operand;
      case 'gte':
        return number >= operand;
      case 'between':
        return number >= operand && number <= Number(filter.valueTo);
      default:
        return false;
    }
  }
  const text = blank(value) ? '' : String(value).toLowerCase();
  const operand = String(filter.value ?? '').toLowerCase();
  switch (filter.op) {
    case 'contains':
      return text.includes(operand);
    case 'notContains':
      return !text.includes(operand);
    case 'equals':
      return text === operand;
    case 'notEquals':
      return text !== operand;
    case 'startsWith':
      return text.startsWith(operand);
    case 'endsWith':
      return text.endsWith(operand);
    default:
      return false;
  }
}

/**
 * Answers the grid's requests from an array, the way a real endpoint would from a database:
 * it filters, sorts and slices, and it is the only place that knows all rows.
 */
export function createRowServer(rows, fields) {
  let cacheKey = '';
  let cached = rows;
  const result = ({ sort = [], filters = {}, quickFilter = '' }) => {
    const key = JSON.stringify([sort, filters, quickFilter]);
    if (key === cacheKey) return cached;
    const words = quickFilter.toLowerCase().split(/\s+/).filter(Boolean);
    let view = rows.filter(
      (row) =>
        Object.entries(filters).every(([field, filter]) => passes(row[field], filter)) &&
        words.every((word) =>
          fields.some((field) => String(row[field]).toLowerCase().includes(word)),
        ),
    );
    if (sort.length > 0) {
      view = view.toSorted((a, b) => {
        for (const { column, direction } of sort) {
          const order = compare(a[column], b[column]);
          if (order !== 0) return direction === 'desc' ? -order : order;
        }
        return 0;
      });
    }
    cacheKey = key;
    cached = view;
    return view;
  };
  return {
    /** The rows of one request and the size of the whole result. */
    page(request) {
      const view = result(request);
      return { rows: view.slice(request.startRow, request.endRow), rowCount: view.length };
    },
    /** The whole result, for assertions. */
    result,
    /** Distinct values of a field with their counts, for a set filter's list. */
    values(request) {
      const counts = new Map();
      // The list of a column is not narrowed by that column's own filter.
      const filters = { ...request.filters };
      delete filters[request.columnId];
      for (const row of result({ ...request, filters, sort: [] })) {
        const value = blank(row[request.field]) ? null : row[request.field];
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      const values = [...counts.keys()].toSorted(compare).slice(0, request.limit);
      return {
        values,
        counts: values.map((value) => counts.get(value)),
        truncated: counts.size > values.length,
      };
    },
  };
}
