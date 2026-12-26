// Sample data for the live <ae-grid> examples on the Grid page.
// Deterministic: a fixed seed, no Math.random() and no clock.

import type {
  AeGridColumn,
  AeGridColumnGroup,
  AeGridColumnarData,
  AeGridDetail,
  AeGridPivot,
} from '@aetherui-kit/grid';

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

// ── Pivot, column groups, pinned rows, tones ─────────────────────────────────

export const pivotSetting: AeGridPivot = {
  rows: [{ column: 'country' }, { column: 'city' }],
  columns: [{ column: 'status' }],
  values: [{ column: 'total', aggregate: 'sum' }],
  rowTotals: true,
  grandTotal: true,
};

/** Order columns that fit the page: a tooltip on the customer and tones on the total. */
const FEATURE_WIDTHS: Record<string, number> = {
  id: 90,
  customer: 124,
  country: 108,
  city: 108,
  status: 98,
  quantity: 78,
  total: 110,
};

export const featureColumns: AeGridColumn[] = orderColumns
  .filter((column) => column.id in FEATURE_WIDTHS)
  .map((column) => ({
    ...column,
    width: FEATURE_WIDTHS[column.id],
    ...(column.id === 'customer' ? { tooltip: true } : {}),
    ...(column.id === 'total'
      ? {
          conditional: [
            { when: { op: 'gte', value: 1500 }, tone: 'positive', bold: true },
            { when: { op: 'lt', value: 250 }, tone: 'warning' },
          ],
        }
      : {}),
  }));

export const featureColumnGroups: AeGridColumnGroup[] = [
  { id: 'order', header: 'Order', children: ['id', 'customer'] },
  {
    id: 'place',
    header: 'Place',
    collapsible: true,
    collapsedShows: ['country'],
    children: ['country', 'city'],
  },
  {
    id: 'facts',
    header: 'Facts',
    collapsible: true,
    collapsedShows: ['total'],
    children: ['status', 'quantity', 'total'],
  },
];

/** A row of its own for the bottom band: the totals of the rows given. */
export function summaryRow(rows: Order[]): Record<string, unknown> {
  return {
    customer: `${rows.length} orders`,
    quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    total: Math.round(rows.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
  };
}

// ── Accounts with their orders (master/detail) ───────────────────────────────

export type Account = {
  id: string;
  name: string;
  country: string;
  email: string;
  vat: string;
  orderCount: number;
  revenue: number;
  orders: Record<string, unknown>[];
};

const ACCOUNTS: [name: string, country: string, code: string][] = [
  ['Alpine Tools', 'Switzerland', 'CH'],
  ['Atlas Cycles', 'Netherlands', 'NL'],
  ['Brightside Cafe', 'Ireland', 'IE'],
  ['Cobalt Labs', 'Germany', 'DE'],
  ['Fjord Supply', 'Norway', 'NO'],
  ['Harbor Foods', 'Denmark', 'DK'],
];

export function createAccounts(): Account[] {
  const orders = createOrders(36, 21);
  return ACCOUNTS.map(([name, country, code], index) => {
    const own = orders.filter((_, position) => position % ACCOUNTS.length === index);
    return {
      id: `acc-${index + 1}`,
      name,
      country,
      email: `orders@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      vat: `${code}${100200300 + index * 7919}`,
      orderCount: own.length,
      revenue: Math.round(own.reduce((sum, order) => sum + order.total, 0) * 100) / 100,
      orders: own.map(({ id, placed, status, total }) => ({ no: id, placed, status, total })),
    };
  });
}

export const accountColumns: AeGridColumn[] = [
  { id: 'name', header: 'Account', width: 190 },
  { id: 'country', header: 'Country', width: 140 },
  { id: 'orderCount', header: 'Orders', type: 'number', width: 100 },
  {
    id: 'revenue',
    header: 'Revenue',
    type: 'number',
    width: 140,
    format: { kind: 'currency', currency: 'USD' },
  },
  { id: 'email', header: 'E-mail', hidden: true },
];

export const detailAsGrid: AeGridDetail = {
  field: 'orders',
  rowId: 'no',
  maxHeight: 200,
  columns: [
    { id: 'no', header: 'Order', type: 'number', width: 90 },
    {
      id: 'placed',
      header: 'Placed',
      type: 'date',
      width: 140,
      format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
    },
    { id: 'status', header: 'Status', width: 120 },
    {
      id: 'total',
      header: 'Total',
      type: 'number',
      width: 120,
      format: { kind: 'currency', currency: 'USD' },
    },
  ],
};

export const detailAsFields: AeGridDetail = {
  template: 'keyValue',
  fields: ['email', { field: 'vat', label: 'VAT number' }, 'country'],
};

// ── Server-side rows ─────────────────────────────────────────────────────────

/** The columns of the server-side example. The example's "server" sorts and searches; it has no column filters. */
export const remoteColumns: AeGridColumn[] = orderColumns
  .filter((column) => column.id !== 'placed' && column.id !== 'paid')
  .map((column) => ({
    ...column,
    filterable: false,
    pin: column.id === 'id' ? 'left' : undefined,
  }));

type RowsRequest = {
  startRow: number;
  endRow: number;
  sort: { column: string; direction: 'asc' | 'desc' }[];
  quickFilter: string;
};

/** Answers one request for rows from an array, as an endpoint would from a database. */
export function answerRowsRequest(rows: Order[], request: RowsRequest) {
  const words = request.quickFilter.toLowerCase().split(/\s+/).filter(Boolean);
  let result = rows.filter((row) => {
    const text = `${row.id} ${row.customer} ${row.country} ${row.city} ${row.status}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  if (request.sort.length > 0) {
    result = result.toSorted((a, b) => {
      for (const { column, direction } of request.sort) {
        const [x, y] = [a[column as keyof Order], b[column as keyof Order]];
        const order =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), 'en');
        if (order !== 0) return direction === 'desc' ? -order : order;
      }
      return 0;
    });
  }
  return { rows: result.slice(request.startRow, request.endRow), rowCount: result.length };
}

// ── Cell menu, find, notes, fill handle, batch editing ───────────────────────

const TOOL_WIDTHS: Record<string, number> = {
  id: 90,
  customer: 160,
  city: 120,
  status: 110,
  quantity: 80,
  total: 110,
};

/** Order columns that fit the page; customer and quantity can be edited. */
export const toolColumns: AeGridColumn[] = orderColumns
  .filter((column) => column.id in TOOL_WIDTHS)
  .map((column) => ({
    ...column,
    width: TOOL_WIDTHS[column.id],
    ...(column.id === 'customer' ? { editable: true, editor: { required: true } } : {}),
    ...(column.id === 'quantity' ? { editable: true, editor: { min: 1, max: 99, step: 1 } } : {}),
  }));

/** The cell menu as data: built-in ids, separators and one item of the page's own. */
export const toolMenu = {
  items: [
    'copy',
    'editCell',
    'fillDown',
    'separator',
    'editNote',
    'deleteNote',
    'separator',
    'filterByValue',
    'clearColumnFilter',
    'separator',
    { id: 'open-order', label: 'Open order', icon: 'open' },
  ],
};

export const createToolNotes = (rows: Order[]) => [
  { rowId: rows[1].id, columnId: 'total', text: 'Checked against the invoice', author: 'Dana' },
  { rowId: rows[3].id, columnId: 'customer', text: 'Prefers delivery before noon' },
];

// ── Richer editors and cell displays ─────────────────────────────────────────

const CITIES: Record<string, string[]> = {
  Norway: ['Oslo', 'Bergen'],
  Sweden: ['Stockholm', 'Gothenburg'],
  Denmark: ['Copenhagen', 'Aarhus'],
  Germany: ['Berlin', 'Hamburg'],
};

export const createTasks = () =>
  (
    [
      ['Renew the carrier contract', 'Norway', 'Oslo', ['urgent'], 0.25, 'open', false],
      ['Audit the warehouse', 'Sweden', 'Stockholm', [], 0.5, 'open', true],
      ['Train the night shift', 'Germany', 'Berlin', ['training'], 0.1, 'blocked', false],
      ['Replace the scanners', 'Denmark', 'Aarhus', ['urgent', 'hardware'], 0.75, 'open', false],
      ['Review customs papers', 'Germany', 'Hamburg', [], 1, 'closed', true],
      ['Plan the summer rota', 'Norway', 'Bergen', ['training'], 0.05, 'open', false],
    ] as const
  ).map(([task, country, city, tags, progress, state, done], index) => ({
    id: `t-${index + 1}`,
    task,
    country,
    city,
    tags: [...tags],
    progress,
    state,
    done,
    due: new Date(Date.UTC(2024, 2, 5 + index * 3)).toISOString().slice(0, 10),
  }));

export const taskColumns: AeGridColumn[] = [
  { id: 'task', header: 'Task', width: 200 },
  {
    id: 'country',
    header: 'Country',
    width: 120,
    editable: true,
    editor: {
      kind: 'richSelect',
      required: true,
      options: [
        { value: 'Norway', description: 'NOK', group: 'Nordic' },
        { value: 'Sweden', description: 'SEK', group: 'Nordic' },
        { value: 'Denmark', description: 'DKK', group: 'Nordic' },
        { value: 'Germany', description: 'EUR', group: 'Central' },
      ],
    },
  },
  {
    id: 'city',
    header: 'City',
    width: 120,
    editable: true,
    editor: { kind: 'richSelect', required: true, optionsFrom: { field: 'country', map: CITIES } },
  },
  {
    id: 'tags',
    header: 'Tags',
    width: 150,
    editable: true,
    editor: {
      kind: 'richSelect',
      multiple: true,
      allowCustom: true,
      options: ['urgent', 'training', 'hardware'],
    },
  },
  {
    id: 'due',
    header: 'Due',
    type: 'date',
    width: 130,
    editable: true,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
    editor: { min: '2024-01-01' },
  },
  {
    id: 'progress',
    header: 'Progress',
    type: 'number',
    width: 140,
    editable: true,
    format: { kind: 'percent' },
    editor: { spinner: true, min: 0, max: 1 },
    cell: { kind: 'progress', min: 0, max: 1 },
  },
  {
    id: 'state',
    header: 'State',
    width: 110,
    cell: { kind: 'badge', toneMap: { open: 'info', closed: 'positive', blocked: 'negative' } },
  },
  {
    id: 'done',
    header: 'Done',
    type: 'boolean',
    width: 80,
    editable: true,
    editor: { kind: 'checkbox' },
    cell: { kind: 'boolean' },
  },
  {
    id: 'open',
    header: 'Action',
    width: 100,
    cell: { kind: 'button', label: 'Open', action: 'open-task' },
  },
];

// ── Calculated columns ───────────────────────────────────────────────────────

export const createLines = () =>
  (
    [
      ['Pallet wrap', 12.5, 40, 0.1],
      ['Corner boards', 3.2, 150, 0],
      ['Strapping', 48, 6, 0.05],
      ['Stretch hood', 95, 0, 0],
      ['Edge protectors', 1.75, 320, 0.15],
      ['Desiccant bags', 0.6, 900, 0],
    ] as const
  ).map(([item, price, qty, discount], index) => ({ id: index + 1, item, price, qty, discount }));

export const lineColumns: AeGridColumn[] = [
  { id: 'item', header: 'Item', width: 150 },
  {
    id: 'price',
    header: 'Price',
    type: 'number',
    width: 90,
    editable: true,
    format: usd,
    editor: { min: 0 },
  },
  {
    id: 'qty',
    header: 'Qty',
    type: 'number',
    width: 80,
    editable: true,
    editor: { min: 0, step: 1 },
  },
  {
    id: 'discount',
    header: 'Discount',
    type: 'number',
    width: 120,
    editable: true,
    format: { kind: 'percent' },
    editor: { min: 0, max: 1 },
  },
  {
    id: 'net',
    header: 'Net',
    width: 110,
    formula: '[price] * [qty] * (1 - [discount])',
    aggregate: 'sum',
    format: usd,
  },
  {
    id: 'size',
    header: 'Size',
    type: 'text',
    width: 90,
    formula: 'IF([net] >= 500, "large", "small")',
  },
  { id: 'unit', header: 'Per piece', width: 110, formula: 'ROUND([net] / [qty], 2)', format: usd },
];

// ── Advanced filter and side bar ─────────────────────────────────────────────

/** Norway, and either a large total or an open order. */
export const exampleAdvancedFilter = {
  op: 'and' as const,
  conditions: [
    { column: 'country', kind: 'text' as const, op: 'equals' as const, value: 'Norway' },
    {
      op: 'or' as const,
      conditions: [
        { column: 'total', kind: 'number' as const, op: 'gt' as const, value: 1000 },
        { column: 'status', kind: 'text' as const, op: 'equals' as const, value: 'Open' },
      ],
    },
  ],
};
