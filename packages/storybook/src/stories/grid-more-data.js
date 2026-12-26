// Data for the "Grid More", "Grid Charts", "Grid Files", "Grid Server" and "Grid Components" stories.
// Everything is fixed: no Math.random(), no clock, the same rows on every build.

import { orderColumns } from './grid-data.js';

const usd = { kind: 'currency', currency: 'USD', maximumFractionDigits: 0 };
const pickColumns = (ids, widths = {}) =>
  ids.map((id) => {
    const column = orderColumns.find((item) => item.id === id);
    return widths[id] ? { ...column, width: widths[id] } : column;
  });

/** Order columns that fit the canvas without scrolling sideways. */
export const pageColumns = pickColumns(['id', 'customer', 'country', 'city', 'status', 'total'], {
  customer: 170,
});

// ── Charts ───────────────────────────────────────────────────────────────────

const REGIONS = ['North', 'South', 'East', 'West'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];

/** Sales and cost of four regions over six months: 24 rows of round numbers. */
export const createSales = () =>
  REGIONS.flatMap((region, r) =>
    MONTHS.map((month, m) => ({
      id: `${region}-${month}`,
      region,
      month,
      monthIndex: m + 1,
      sales: 400 + r * 150 + m * 60 + ((r * 7 + m * 3) % 5) * 20,
      cost: 250 + r * 90 + m * 35 + ((r + m) % 4) * 15,
    })),
  );

export const salesColumns = [
  { id: 'region', header: 'Region', width: 120 },
  { id: 'month', header: 'Month', width: 100 },
  { id: 'monthIndex', header: 'Month no.', type: 'number', width: 110 },
  { id: 'sales', header: 'Sales', type: 'number', width: 120, format: usd },
  { id: 'cost', header: 'Cost', type: 'number', width: 120, format: usd },
];

export const sumBy = (rows, key, field) => {
  const sums = new Map();
  for (const row of rows) sums.set(row[key], (sums.get(row[key]) ?? 0) + row[field]);
  return sums;
};

// ── Sparklines ───────────────────────────────────────────────────────────────

export const trendRows = [
  {
    id: 't-1',
    product: 'Pallet wrap',
    weekly: [12, 15, 9, 18, 22, 20],
    profit: [4, -2, 6, 8, -5, 3],
  },
  {
    id: 't-2',
    product: 'Corner boards',
    weekly: [30, 28, 25, 27, 21, 19],
    profit: [2, 3, -1, -4, 5, 6],
  },
  { id: 't-3', product: 'Strapping', weekly: [5, 9, 14, 11, 16, 24], profit: [-3, -1, 2, 4, 7, 9] },
  {
    id: 't-4',
    product: 'Stretch hood',
    weekly: [18, 18, 17, 19, 18, 18],
    profit: [1, 1, -1, 2, -2, 1],
  },
];

export const trendColumns = [
  { id: 'product', header: 'Product', width: 150 },
  {
    id: 'weekly',
    header: 'Weekly sales (lowest and highest marked)',
    width: 300,
    cell: { kind: 'sparkline', points: ['min', 'max'], axis: true },
  },
  {
    id: 'profit',
    header: 'Profit (bars from zero)',
    width: 240,
    cell: { kind: 'sparkline', variant: 'column' },
  },
];

// ── Merged cells ─────────────────────────────────────────────────────────────

/** A price list: rows of one region and one country follow each other; two rows are headings. */
export const priceRows = [
  ['Nordic', 'Norway', 'Pallet wrap', 40, 12.5],
  ['Nordic', 'Norway', 'Corner boards', 150, 3.2],
  ['Nordic', 'Norway', 'Strapping', 6, 48],
  ['Nordic', 'Sweden', 'Pallet wrap', 25, 12.9],
  ['Nordic', 'Sweden', 'Stretch hood', 4, 95],
  ['Central', 'Germany', 'Pallet wrap', 80, 11.8],
  ['Central', 'Germany', 'Edge protectors', 320, 1.75],
  ['Central', 'Austria', 'Strapping', 10, 49.5],
  ['Central', 'Austria', 'Desiccant bags', 900, 0.6],
  ['Central', 'Austria', 'Corner boards', 60, 3.4],
].map(([region, country, product, qty, price], index) => ({
  id: `p-${index + 1}`,
  kind: 'item',
  region,
  country,
  product,
  qty,
  price,
}));
// A heading row in front of each region: its product cell covers three columns.
priceRows.splice(5, 0, {
  id: 'h-2',
  kind: 'section',
  region: 'Central',
  country: '',
  product: 'Central: prices valid from 1 March 2024',
  qty: null,
  price: null,
});
priceRows.splice(0, 0, {
  id: 'h-1',
  kind: 'section',
  region: 'Nordic',
  country: '',
  product: 'Nordic: prices valid from 1 March 2024',
  qty: null,
  price: null,
});

export const priceColumns = [
  { id: 'region', header: 'Region', width: 110, rowSpan: true },
  { id: 'country', header: 'Country', width: 120, rowSpan: { within: ['region'] } },
  {
    id: 'product',
    header: 'Product',
    width: 170,
    colSpan: {
      rules: [{ when: { kind: 'text', op: 'equals', value: 'section' }, field: 'kind', span: 3 }],
    },
  },
  { id: 'qty', header: 'Qty', type: 'number', width: 80 },
  {
    id: 'price',
    header: 'Price',
    type: 'number',
    width: 100,
    format: { kind: 'currency', currency: 'USD' },
  },
];

// ── Rows from one grid to another ────────────────────────────────────────────

export const createStock = () =>
  [
    ['PW-40', 'Pallet wrap', 120],
    ['CB-15', 'Corner boards', 800],
    ['ST-06', 'Strapping', 45],
    ['SH-04', 'Stretch hood', 30],
    ['EP-32', 'Edge protectors', 2400],
    ['DB-90', 'Desiccant bags', 5000],
  ].map(([sku, item, stock]) => ({ sku, item, stock }));

export const stockColumns = [
  { id: 'sku', header: 'SKU', width: 100 },
  { id: 'item', header: 'Item', width: 170 },
  { id: 'stock', header: 'In stock', type: 'number', width: 110 },
];

// ── A tree held by the server ────────────────────────────────────────────────

/** Places as a tree: regions, their countries, their cities. `parent` is the id of the parent. */
export const placeRows = [
  ['eu', null, 'Europe', 447],
  ['no', 'eu', 'Norway', 5.5],
  ['osl', 'no', 'Oslo', 0.7],
  ['brg', 'no', 'Bergen', 0.29],
  ['trd', 'no', 'Trondheim', 0.21],
  ['se', 'eu', 'Sweden', 10.5],
  ['sto', 'se', 'Stockholm', 0.98],
  ['got', 'se', 'Gothenburg', 0.6],
  ['dk', 'eu', 'Denmark', 5.9],
  ['cph', 'dk', 'Copenhagen', 0.65],
  ['am', null, 'Americas', 1030],
  ['ca', 'am', 'Canada', 39],
  ['tor', 'ca', 'Toronto', 2.8],
  ['van', 'ca', 'Vancouver', 0.68],
  ['br', 'am', 'Brazil', 216],
  ['sao', 'br', 'São Paulo', 11.5],
  ['ap', null, 'Asia-Pacific', 4300],
  ['jp', 'ap', 'Japan', 124],
  ['tyo', 'jp', 'Tokyo', 14],
].map(([id, parent, name, population]) => ({ id, parent, name, population }));

export const placeColumns = [
  { id: 'name', header: 'Place', width: 240 },
  {
    id: 'population',
    header: 'Population (millions)',
    type: 'number',
    width: 190,
    format: { kind: 'number', maximumFractionDigits: 2 },
  },
];

// ── Accounts whose orders the server sends ───────────────────────────────────

export const customerRows = [
  ['c-1', 'Atlas Cycles', 'Norway', 3],
  ['c-2', 'Cobalt Labs', 'Sweden', 2],
  ['c-3', 'Harbor Foods', 'Denmark', 4],
  ['c-4', 'Linden Books', 'Germany', 0],
].map(([id, name, country, orders]) => ({ id, name, country, orders }));

export const customerColumns = [
  { id: 'name', header: 'Customer', width: 180 },
  { id: 'country', header: 'Country', width: 140 },
  { id: 'orders', header: 'Orders', type: 'number', width: 100 },
];

export const customerOrderColumns = [
  { id: 'no', header: 'Order', width: 110 },
  { id: 'item', header: 'Item', width: 170 },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number',
    width: 110,
    format: { kind: 'currency', currency: 'USD' },
  },
];

const ORDER_ITEMS = ['Pallet wrap', 'Corner boards', 'Strapping', 'Stretch hood'];

/** The orders of one customer: what the "server" answers a detail request with. */
export const ordersOfCustomer = (customerId) => {
  const customer = customerRows.find((row) => row.id === customerId);
  return Array.from({ length: customer?.orders ?? 0 }, (_, index) => ({
    no: `${customerId.toUpperCase()}-${index + 1}`,
    item: ORDER_ITEMS[(index + customerId.charCodeAt(2)) % ORDER_ITEMS.length],
    amount: 120 + index * 85 + customerId.charCodeAt(2),
  }));
};

// ── Dates ────────────────────────────────────────────────────────────────────

/** Midnight UTC of a day written as `2024-03-01`, in milliseconds since 1970. */
export const utcDay = (text) => Date.parse(`${text}T00:00:00Z`);
const utcDate = { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' };

/**
 * Orders taken on seven days with gaps between them: three days in a row, a week later two
 * more, three weeks later the last two. The first day has two rows, and one row has no day.
 */
export const dayRows = [
  ['2024-03-01', 12],
  ['2024-03-01', 6],
  ['2024-03-02', 15],
  ['2024-03-03', 9],
  ['2024-03-11', 20],
  ['2024-03-12', 14],
  ['2024-04-02', 8],
  ['2024-04-03', 11],
  [null, 5],
].map(([day, orders], index) => ({ id: index + 1, day: day ? utcDay(day) : null, orders }));

export const dayColumns = [
  { id: 'id', header: 'No.', type: 'number', width: 80 },
  { id: 'day', header: 'Day', type: 'date', width: 150, format: utcDate },
  { id: 'orders', header: 'Orders', type: 'number', width: 110 },
];

/** The days of `dayRows` that have a date, in the order of time. */
export const dayTimes = [...new Set(dayRows.map((row) => row.day).filter((day) => day !== null))];

// ── Sparkline points with an x ───────────────────────────────────────────────

export const serviceRows = [
  {
    id: 's-1',
    service: 'Search',
    week: [
      ['Mon', 3],
      ['Tue', 8],
      ['Wed', 5],
      ['Thu', 6],
      ['Fri', 4],
    ],
    load: [
      { at: '2024-01-01', ms: 120 },
      { at: '2024-01-02', ms: 95 },
      { at: '2024-01-09', ms: 140 },
      { at: '2024-01-21', ms: 110 },
    ],
    depth: [
      { x: 0.5, y: 1 },
      { x: 1, y: 4 },
      { x: 4, y: 3 },
      { x: 10, y: 5 },
    ],
  },
  {
    id: 's-2',
    service: 'Checkout',
    week: [
      ['Mon', 9],
      ['Tue', 7],
      ['Wed', 7],
      ['Thu', 2],
      ['Fri', 6],
    ],
    // One entry has no date and is dropped.
    load: [
      { at: '2024-01-01', ms: 300 },
      { at: '2024-01-15', ms: 280 },
      { at: 'not a date', ms: 1 },
      { at: '2024-01-16', ms: 310 },
    ],
    // Given out of order: the points stand in the order of x.
    depth: [
      { x: 10, y: 2 },
      { x: 0, y: 6 },
      { x: 2, y: 3 },
    ],
  },
];

export const serviceColumns = [
  { id: 'service', header: 'Service', width: 130 },
  {
    id: 'week',
    header: 'Errors by weekday',
    width: 180,
    cell: { kind: 'sparkline', variant: 'column', points: ['max'] },
  },
  {
    id: 'load',
    header: 'Response time',
    width: 200,
    cell: {
      kind: 'sparkline',
      xKey: 'at',
      yKey: 'ms',
      xAxis: 'time',
      timeZone: 'UTC',
      points: ['min', 'max'],
    },
  },
  {
    id: 'depth',
    header: 'Hits by page depth',
    width: 200,
    cell: { kind: 'sparkline', variant: 'area', xAxis: 'number' },
  },
];

// ── PDF with a font ──────────────────────────────────────────────────────────

/** Customers whose names are written in five scripts, and one symbol. */
export const scriptRows = [
  { id: 1, name: 'Nordlys Handel', city: 'Tromsø', total: 1280.5 },
  { id: 2, name: 'Ελιά και Θάλασσα', city: 'Αθήνα', total: 940 },
  { id: 3, name: 'Северный берег', city: 'Мурманск', total: 2310 },
  { id: 4, name: 'דפוס הנמל', city: 'חיפה', total: 615.25 },
  { id: 5, name: 'مكتبة النهر', city: 'بغداد', total: 480 },
  { id: 6, name: 'Zielony Młyn ✓', city: 'Łódź', total: 77 },
];

export const scriptColumns = [
  { id: 'id', header: 'No.', type: 'number', width: 70 },
  { id: 'name', header: 'Customer', width: 200 },
  { id: 'city', header: 'City', width: 160 },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    format: { kind: 'currency', currency: 'EUR' },
  },
];

/** Every character the PDF of `scriptRows` writes: the cells, the headers, the page number. */
export const scriptText = `No.CustomerCityTotalPage of 0123456789€,. ${scriptRows
  .map((row) => row.name + row.city)
  .join('')}`;

// ── Export of many rows ──────────────────────────────────────────────────────

const READING_SITES = ['Harbour', 'Mill', 'Quay', 'Depot', 'Tower', 'Yard'];

/** `count` meter readings as columns: typed arrays for the numbers, round values. */
export function createReadings(count) {
  const id = new Int32Array(count);
  const value = new Float64Array(count);
  const site = Array.from({ length: count });
  for (let index = 0; index < count; index++) {
    id[index] = index + 1;
    value[index] = 100 + ((index * 37) % 900) / 4;
    site[index] = READING_SITES[index % READING_SITES.length];
  }
  return { columns: { id, site, value }, rowCount: count };
}

export const readingColumns = [
  { id: 'id', header: 'Reading', type: 'number', width: 110 },
  { id: 'site', header: 'Site', width: 140 },
  {
    id: 'value',
    header: 'Value',
    type: 'number',
    width: 120,
    format: { kind: 'number', maximumFractionDigits: 2 },
  },
];

// ── Row span and column span on one column ───────────────────────────────────

/**
 * A programme of two days. Sessions that go on for two slots merge, and the row of a break
 * (`kind: 'break'`) is one wide cell over Session and Room, also when its title is the same
 * as the row before or after it.
 */
export const programmeRows = [
  ['Monday', '09:00', 'Workshop: large tables', 'Hall A', 'talk', 120],
  ['Monday', '10:00', 'Workshop: large tables', 'Hall A', 'talk', 120],
  ['Monday', '11:00', 'Lunch', 'Hall A', 'break', 0],
  ['Monday', '12:00', 'Lunch', 'Hall A', 'break', 0],
  ['Monday', '13:00', 'Lunch', 'Hall A', 'talk', 80],
  ['Monday', '14:00', 'Lunch', 'Hall A', 'talk', 80],
  ['Tuesday', '09:00', 'Keynote', 'Hall A', 'talk', 300],
  ['Tuesday', '10:00', 'Keynote', 'Hall B', 'talk', 300],
].map(([day, time, title, room, kind, seats], index) => ({
  id: index + 1,
  day,
  time,
  title,
  room,
  kind,
  seats,
}));

export const programmeColumns = [
  { id: 'day', header: 'Day', width: 110, rowSpan: true },
  { id: 'time', header: 'Time', width: 90 },
  {
    id: 'title',
    header: 'Session',
    width: 220,
    rowSpan: { within: ['day'] },
    colSpan: {
      rules: [{ when: { kind: 'text', op: 'equals', value: 'break' }, field: 'kind', span: 2 }],
    },
  },
  { id: 'room', header: 'Room', width: 120, rowSpan: { within: ['day'] } },
  { id: 'seats', header: 'Seats', type: 'number', width: 90 },
];

// ── The status bar over dates ────────────────────────────────────────────────

export const deliveryRows = [
  { id: 1, placed: utcDay('2024-03-04'), shipped: utcDay('2024-03-06'), paid: true, total: 120 },
  { id: 2, placed: utcDay('2024-02-27'), shipped: utcDay('2024-03-01'), paid: false, total: 80.5 },
  { id: 3, placed: utcDay('2024-03-11'), shipped: null, paid: true, total: 240 },
  { id: 4, placed: utcDay('2024-03-08'), shipped: utcDay('2024-03-15'), paid: true, total: 60 },
];

export const deliveryColumns = [
  { id: 'id', header: 'Order', type: 'number', width: 90 },
  { id: 'placed', header: 'Placed', type: 'date', width: 140, format: utcDate },
  { id: 'shipped', header: 'Shipped', type: 'date', width: 140, format: utcDate },
  { id: 'paid', header: 'Paid', type: 'boolean', width: 90 },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    format: { kind: 'currency', currency: 'USD' },
  },
];
