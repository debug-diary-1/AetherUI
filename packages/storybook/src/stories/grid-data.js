// Sample data for the <ae-grid> stories.
//
// Everything here is deterministic: no Math.random(), no clock. The same rows
// are produced on every build, so interaction tests and visual snapshots are stable.

const DAY = 86_400_000;

/** A small seeded pseudo-random generator (mulberry32). Returns numbers in [0, 1). */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const PLACES = [
  ['Norway', 'Oslo'],
  ['Norway', 'Bergen'],
  ['Sweden', 'Stockholm'],
  ['Sweden', 'Gothenburg'],
  ['Denmark', 'Copenhagen'],
  ['Denmark', 'Aarhus'],
  ['Germany', 'Berlin'],
  ['Germany', 'Hamburg'],
  ['Germany', 'Munich'],
  ['France', 'Paris'],
  ['France', 'Lyon'],
  ['Spain', 'Madrid'],
  ['Spain', 'Barcelona'],
  ['Italy', 'Rome'],
  ['Italy', 'Milan'],
  ['Netherlands', 'Amsterdam'],
  ['Netherlands', 'Rotterdam'],
  ['Poland', 'Warsaw'],
  ['Portugal', 'Lisbon'],
  ['Ireland', 'Dublin'],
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

export const ORDER_STATUSES = ['Open', 'Shipped', 'Delivered', 'Cancelled'];

/**
 * Row objects shaped like an order list.
 *
 * @param {number} count
 * @param {number} [seed]
 */
export function createOrders(count, seed = 1) {
  const random = seededRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const rows = [];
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
      // Every fifth order is closed for editing in the editing story.
      locked: i % 5 === 4,
    });
  }
  return rows;
}

/** Column definitions for the rows of `createOrders()`. */
export const orderColumns = [
  { id: 'id', header: 'Order', type: 'number', width: 90 },
  { id: 'customer', header: 'Customer', width: 180 },
  { id: 'country', header: 'Country', width: 130 },
  { id: 'city', header: 'City', width: 130 },
  { id: 'status', header: 'Status', width: 120 },
  {
    id: 'placed',
    header: 'Placed',
    type: 'date',
    width: 150,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  { id: 'quantity', header: 'Qty', type: 'number', width: 80 },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    format: { kind: 'currency', currency: 'USD' },
  },
  {
    id: 'paid',
    header: 'Paid',
    type: 'boolean',
    width: 90,
    format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
  },
];

const columnarCache = new Map();

/**
 * Columnar data: one array per field and no object per row. Number columns are
 * typed arrays, which the grid uses as sort and filter keys without copying.
 * The result is cached per row count, so a story re-render reuses the arrays.
 *
 * @param {number} rowCount
 */
export function createColumnarOrders(rowCount) {
  const cached = columnarCache.get(rowCount);
  if (cached) return cached;

  const random = seededRandom(rowCount);
  const id = new Uint32Array(rowCount);
  const price = new Float64Array(rowCount);
  const quantity = new Uint16Array(rowCount);
  const placed = new Float64Array(rowCount);
  const country = [];
  const city = [];
  const status = [];
  const start = Date.UTC(2015, 0, 1);
  for (let i = 0; i < rowCount; i++) {
    const place = PLACES[Math.floor(random() * PLACES.length)];
    id[i] = i + 1;
    price[i] = Math.round(random() * 500_000) / 100;
    quantity[i] = 1 + Math.floor(random() * 500);
    placed[i] = start + Math.floor(random() * 3650) * DAY;
    country[i] = place[0];
    city[i] = place[1];
    status[i] = ORDER_STATUSES[Math.floor(random() * ORDER_STATUSES.length)];
  }
  const data = { columns: { id, price, quantity, placed, country, city, status }, rowCount };
  columnarCache.set(rowCount, data);
  return data;
}

/** Column definitions for the data of `createColumnarOrders()`. */
export const columnarColumns = [
  { id: 'id', header: 'Row', type: 'number', width: 110, pin: 'left' },
  {
    id: 'price',
    header: 'Price',
    type: 'number',
    width: 130,
    format: { kind: 'currency', currency: 'USD' },
  },
  { id: 'quantity', header: 'Qty', type: 'number', width: 90 },
  {
    id: 'placed',
    header: 'Placed',
    type: 'date',
    width: 140,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  { id: 'country', header: 'Country', width: 150 },
  { id: 'city', header: 'City', width: 150 },
  { id: 'status', header: 'Status', width: 130 },
];

/**
 * A project plan as tree data: every row names its parent row in `parentId`.
 * Rows are deliberately not in tree order; the grid resolves the hierarchy.
 */
export const projectTasks = [
  {
    id: 'web',
    parentId: null,
    task: 'Website relaunch',
    owner: 'Mara',
    status: 'In progress',
    hours: 420,
    due: '2024-09-30',
  },
  {
    id: 'app',
    parentId: null,
    task: 'Mobile app',
    owner: 'Jonas',
    status: 'Planned',
    hours: 610,
    due: '2024-12-13',
  },
  {
    id: 'web-research',
    parentId: 'web',
    task: 'Research',
    owner: 'Ines',
    status: 'Done',
    hours: 60,
    due: '2024-05-17',
  },
  {
    id: 'web-design',
    parentId: 'web',
    task: 'Design',
    owner: 'Ravi',
    status: 'In progress',
    hours: 120,
    due: '2024-06-28',
  },
  {
    id: 'web-build',
    parentId: 'web',
    task: 'Build',
    owner: 'Mara',
    status: 'Planned',
    hours: 200,
    due: '2024-09-06',
  },
  {
    id: 'web-launch',
    parentId: 'web',
    task: 'Launch',
    owner: 'Mara',
    status: 'Planned',
    hours: 40,
    due: '2024-09-30',
  },
  {
    id: 'web-research-interviews',
    parentId: 'web-research',
    task: 'Customer interviews',
    owner: 'Ines',
    status: 'Done',
    hours: 36,
    due: '2024-05-03',
  },
  {
    id: 'web-research-analytics',
    parentId: 'web-research',
    task: 'Analytics review',
    owner: 'Tomas',
    status: 'Done',
    hours: 24,
    due: '2024-05-17',
  },
  {
    id: 'web-design-wireframes',
    parentId: 'web-design',
    task: 'Wireframes',
    owner: 'Ravi',
    status: 'Done',
    hours: 40,
    due: '2024-05-31',
  },
  {
    id: 'web-design-visual',
    parentId: 'web-design',
    task: 'Visual design',
    owner: 'Ravi',
    status: 'In progress',
    hours: 64,
    due: '2024-06-21',
  },
  {
    id: 'web-design-review',
    parentId: 'web-design',
    task: 'Design review',
    owner: 'Mara',
    status: 'Planned',
    hours: 16,
    due: '2024-06-28',
  },
  {
    id: 'web-build-templates',
    parentId: 'web-build',
    task: 'Page templates',
    owner: 'Tomas',
    status: 'Planned',
    hours: 80,
    due: '2024-07-26',
  },
  {
    id: 'web-build-checkout',
    parentId: 'web-build',
    task: 'Checkout',
    owner: 'Lena',
    status: 'Planned',
    hours: 72,
    due: '2024-08-16',
  },
  {
    id: 'web-build-search',
    parentId: 'web-build',
    task: 'Search',
    owner: 'Tomas',
    status: 'Planned',
    hours: 32,
    due: '2024-08-30',
  },
  {
    id: 'web-build-a11y',
    parentId: 'web-build',
    task: 'Accessibility pass',
    owner: 'Lena',
    status: 'Planned',
    hours: 16,
    due: '2024-09-06',
  },
  {
    id: 'web-launch-freeze',
    parentId: 'web-launch',
    task: 'Content freeze',
    owner: 'Ines',
    status: 'Planned',
    hours: 8,
    due: '2024-09-20',
  },
  {
    id: 'web-launch-dns',
    parentId: 'web-launch',
    task: 'DNS switch',
    owner: 'Tomas',
    status: 'Planned',
    hours: 4,
    due: '2024-09-30',
  },
  {
    id: 'app-discovery',
    parentId: 'app',
    task: 'Discovery',
    owner: 'Jonas',
    status: 'In progress',
    hours: 90,
    due: '2024-07-12',
  },
  {
    id: 'app-ios',
    parentId: 'app',
    task: 'iOS client',
    owner: 'Lena',
    status: 'Planned',
    hours: 240,
    due: '2024-11-15',
  },
  {
    id: 'app-android',
    parentId: 'app',
    task: 'Android client',
    owner: 'Ravi',
    status: 'Planned',
    hours: 240,
    due: '2024-11-29',
  },
  {
    id: 'app-release',
    parentId: 'app',
    task: 'Store release',
    owner: 'Jonas',
    status: 'Planned',
    hours: 40,
    due: '2024-12-13',
  },
  {
    id: 'app-ios-auth',
    parentId: 'app-ios',
    task: 'Sign-in',
    owner: 'Lena',
    status: 'Planned',
    hours: 60,
    due: '2024-09-27',
  },
  {
    id: 'app-ios-sync',
    parentId: 'app-ios',
    task: 'Offline sync',
    owner: 'Lena',
    status: 'Planned',
    hours: 110,
    due: '2024-10-25',
  },
  {
    id: 'app-android-auth',
    parentId: 'app-android',
    task: 'Sign-in',
    owner: 'Ravi',
    status: 'Planned',
    hours: 60,
    due: '2024-10-11',
  },
  {
    id: 'app-android-sync',
    parentId: 'app-android',
    task: 'Offline sync',
    owner: 'Ravi',
    status: 'Planned',
    hours: 110,
    due: '2024-11-08',
  },
];

/** Column definitions for `projectTasks`. The first column shows the hierarchy. */
export const projectColumns = [
  { id: 'task', header: 'Task', width: 280 },
  { id: 'owner', header: 'Owner', width: 110 },
  { id: 'status', header: 'Status', width: 130 },
  { id: 'hours', header: 'Hours', type: 'number', width: 90 },
  {
    id: 'due',
    header: 'Due',
    type: 'date',
    width: 130,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
];
