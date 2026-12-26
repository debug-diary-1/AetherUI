// Sample data for the live <ae-grid> examples on the Grid page.
// Deterministic: a fixed seed, no Math.random() and no clock.

import type { AeGridColumn, AeGridColumnarData } from '@aetherui-kit/grid';

const DAY = 86_400_000;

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

const PLACES: [country: string, city: string][] = [
  ['Norway', 'Oslo'],
  ['Norway', 'Bergen'],
  ['Sweden', 'Stockholm'],
  ['Sweden', 'Gothenburg'],
  ['Denmark', 'Copenhagen'],
  ['Germany', 'Berlin'],
  ['Germany', 'Hamburg'],
  ['France', 'Paris'],
  ['France', 'Lyon'],
  ['Spain', 'Madrid'],
  ['Italy', 'Milan'],
  ['Netherlands', 'Amsterdam'],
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
];

export const ORDER_STATUSES = ['Open', 'Shipped', 'Delivered', 'Cancelled'];

// A type alias (not an interface), so rows are assignable to the grid's row type.
export type Order = {
  id: number;
  customer: string;
  country: string;
  city: string;
  status: string;
  placed: string;
  quantity: number;
  total: number;
  paid: boolean;
};

export function createOrders(count: number, seed: number): Order[] {
  const random = seededRandom(seed);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const rows: Order[] = [];
  for (let i = 0; i < count; i++) {
    const [country, city] = pick(PLACES);
    rows.push({
      id: 1001 + i,
      customer: pick(CUSTOMERS),
      country,
      city,
      status: pick(ORDER_STATUSES),
      placed: new Date(Date.UTC(2024, 0, 1) + Math.floor(random() * 360) * DAY)
        .toISOString()
        .slice(0, 10),
      quantity: 1 + Math.floor(random() * 20),
      total: Math.round(random() * 200_000) / 100,
      paid: random() < 0.7,
    });
  }
  return rows;
}

const date = { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' } as const;
const usd = { kind: 'currency', currency: 'USD' } as const;

export const orderColumns: AeGridColumn[] = [
  { id: 'id', header: 'Order', type: 'number', width: 90, pin: 'left' },
  { id: 'customer', header: 'Customer', width: 170 },
  { id: 'country', header: 'Country', width: 130 },
  { id: 'city', header: 'City', width: 130 },
  { id: 'status', header: 'Status', width: 120 },
  { id: 'placed', header: 'Placed', type: 'date', width: 150, format: date },
  { id: 'quantity', header: 'Qty', type: 'number', width: 80 },
  { id: 'total', header: 'Total', type: 'number', width: 120, format: usd },
  {
    id: 'paid',
    header: 'Paid',
    type: 'boolean',
    width: 90,
    format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
  },
];

export const groupingColumns: AeGridColumn[] = [
  { id: 'country', header: 'Country', width: 150 },
  { id: 'city', header: 'City', width: 140 },
  { id: 'customer', header: 'Customers', width: 140, aggregate: 'countDistinct' },
  {
    id: 'quantity',
    header: 'Qty',
    type: 'number',
    width: 90,
    aggregate: 'sum',
    format: { kind: 'number', maximumFractionDigits: 0 },
  },
  { id: 'total', header: 'Total', type: 'number', width: 140, aggregate: 'sum', format: usd },
];

export const editingColumns: AeGridColumn[] = [
  { id: 'id', header: 'Order', type: 'number', width: 90 },
  {
    id: 'customer',
    header: 'Customer',
    width: 170,
    editable: true,
    editor: { required: true, maxLength: 80 },
  },
  {
    id: 'status',
    header: 'Status',
    width: 130,
    editable: true,
    editor: {
      kind: 'select',
      required: true,
      options: ORDER_STATUSES.map((value) => ({ value })),
    },
  },
  {
    id: 'quantity',
    header: 'Qty',
    type: 'number',
    width: 80,
    editable: true,
    editor: { required: true, min: 1, max: 999, step: 1 },
  },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    editable: true,
    editor: { min: 0, step: 0.01 },
    format: usd,
  },
  {
    id: 'paid',
    header: 'Paid',
    type: 'boolean',
    width: 90,
    editable: true,
    format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
  },
];

/** Columnar data: one array per field, number columns as typed arrays. */
export function createColumnarOrders(rowCount: number): AeGridColumnarData {
  const random = seededRandom(rowCount);
  const id = new Uint32Array(rowCount);
  const price = new Float64Array(rowCount);
  const quantity = new Uint16Array(rowCount);
  const placed = new Float64Array(rowCount);
  const city: string[] = [];
  const status: string[] = [];
  const start = Date.UTC(2015, 0, 1);
  for (let i = 0; i < rowCount; i++) {
    id[i] = i + 1;
    price[i] = Math.round(random() * 500_000) / 100;
    quantity[i] = 1 + Math.floor(random() * 500);
    placed[i] = start + Math.floor(random() * 3650) * DAY;
    city[i] = PLACES[Math.floor(random() * PLACES.length)][1];
    status[i] = ORDER_STATUSES[Math.floor(random() * ORDER_STATUSES.length)];
  }
  return { columns: { id, price, quantity, placed, city, status }, rowCount };
}

export const columnarColumns: AeGridColumn[] = [
  { id: 'id', header: 'Row', type: 'number', width: 110, pin: 'left' },
  { id: 'price', header: 'Price', type: 'number', width: 130, format: usd },
  { id: 'quantity', header: 'Qty', type: 'number', width: 90 },
  { id: 'placed', header: 'Placed', type: 'date', width: 140, format: date },
  { id: 'city', header: 'City', width: 150 },
  { id: 'status', header: 'Status', width: 130 },
];

// A type alias (not an interface), so rows are assignable to the grid's row type.
export type Task = {
  id: string;
  parentId: string | null;
  task: string;
  owner: string;
  status: string;
  hours: number;
};

/** A project plan as tree data: every row names its parent row in `parentId`. */
export const projectTasks: Task[] = [
  {
    id: 'web',
    parentId: null,
    task: 'Website relaunch',
    owner: 'Mara',
    status: 'In progress',
    hours: 420,
  },
  { id: 'research', parentId: 'web', task: 'Research', owner: 'Ines', status: 'Done', hours: 60 },
  {
    id: 'interviews',
    parentId: 'research',
    task: 'Customer interviews',
    owner: 'Ines',
    status: 'Done',
    hours: 36,
  },
  {
    id: 'analytics',
    parentId: 'research',
    task: 'Analytics review',
    owner: 'Tomas',
    status: 'Done',
    hours: 24,
  },
  {
    id: 'design',
    parentId: 'web',
    task: 'Design',
    owner: 'Ravi',
    status: 'In progress',
    hours: 120,
  },
  {
    id: 'wireframes',
    parentId: 'design',
    task: 'Wireframes',
    owner: 'Ravi',
    status: 'Done',
    hours: 40,
  },
  {
    id: 'visual',
    parentId: 'design',
    task: 'Visual design',
    owner: 'Ravi',
    status: 'In progress',
    hours: 64,
  },
  {
    id: 'review',
    parentId: 'design',
    task: 'Design review',
    owner: 'Mara',
    status: 'Planned',
    hours: 16,
  },
  { id: 'build', parentId: 'web', task: 'Build', owner: 'Mara', status: 'Planned', hours: 200 },
  {
    id: 'templates',
    parentId: 'build',
    task: 'Page templates',
    owner: 'Tomas',
    status: 'Planned',
    hours: 80,
  },
  {
    id: 'checkout',
    parentId: 'build',
    task: 'Checkout',
    owner: 'Lena',
    status: 'Planned',
    hours: 72,
  },
  { id: 'app', parentId: null, task: 'Mobile app', owner: 'Jonas', status: 'Planned', hours: 610 },
  { id: 'ios', parentId: 'app', task: 'iOS client', owner: 'Lena', status: 'Planned', hours: 240 },
  {
    id: 'android',
    parentId: 'app',
    task: 'Android client',
    owner: 'Ravi',
    status: 'Planned',
    hours: 240,
  },
];

export const projectColumns: AeGridColumn[] = [
  { id: 'task', header: 'Task', width: 280 },
  { id: 'owner', header: 'Owner', width: 110 },
  { id: 'status', header: 'Status', width: 130 },
  { id: 'hours', header: 'Hours', type: 'number', width: 90 },
];
