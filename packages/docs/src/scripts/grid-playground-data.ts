// Rows for the Grid playground: generated sample taxi trips, and a CSV file of the reader's own.
// The trips are made up. They are deterministic: a fixed seed, no Math.random() and no clock in
// the values, and only whole-number arithmetic and exact divisions, so every browser gets the same rows.

import type { AeGridColumn, AeGridColumnarData } from '@aetherui-kit/grid';

export const PAYMENTS = ['Credit card', 'Cash', 'No charge', 'Dispute'] as const;
export const RATES = [
  'Standard rate',
  'JFK',
  'Newark',
  'Nassau or Westchester',
  'Negotiated fare',
  'Group ride',
] as const;

/** The month every generated pickup falls in (UTC). */
export const MONTH_START = Date.UTC(2024, 0, 1);
export const MONTH_DAYS = 31;
export const DAY_MS = 86_400_000;

const SEED = 20_240_101;
/** How long one slice of the work may run before the page gets a turn. */
const SLICE_MS = 12;
/** Rows between two looks at the clock. */
const ROWS_PER_CHECK = 512;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  // Whole numbers from 0 to 2^32 - 1.
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** Running totals of a list of weights, for picking an entry by a number below their sum. */
function steps(weights: readonly number[]): number[] {
  let sum = 0;
  return weights.map((weight) => (sum += weight));
}

function pick(cumulative: readonly number[], below: number): number {
  let at = 0;
  while (at < cumulative.length - 1 && below >= cumulative[at]) at++;
  return at;
}

// Weights, each list out of the sum of its entries.
const PAYMENT_STEPS = steps([7100, 2835, 45, 20]);
const RATE_STEPS = steps([9650, 240, 20, 10, 75, 5]);
const PASSENGER_VALUES = [1, 2, 3, 4, 5, 6, 0];
const PASSENGER_STEPS = steps([7000, 1500, 450, 200, 400, 250, 200]);
const VENDOR_VALUES = [2, 1, 4];
const VENDOR_STEPS = steps([62, 37, 1]);
// 1 January 2024 is a Monday: a weight per day of the week, then per hour of the day.
const WEEKDAY_WEIGHTS = [88, 96, 102, 108, 116, 104, 82];
const DAY_STEPS = steps(Array.from({ length: MONTH_DAYS }, (_, day) => WEEKDAY_WEIGHTS[day % 7]));
const HOUR_STEPS = steps([
  28, 20, 14, 10, 9, 12, 26, 44, 56, 54, 50, 52, 56, 56, 58, 56, 50, 60, 70, 68, 62, 58, 52, 40,
]);
// Trip lengths in hundredths of a mile: [from, to) and a weight. The first entry is a trip of no length.
const DISTANCE_RANGES = [
  [0, 1],
  [1, 100],
  [100, 200],
  [200, 400],
  [400, 800],
  [800, 1500],
  [1500, 3200],
];
const DISTANCE_STEPS = steps([70, 2200, 3000, 2600, 1300, 630, 200]);
// Tips on a card, in percent of the fare; -1 stands for "some other share".
const TIP_VALUES = [0, 20, 25, 30, 15, 18, -1];
const TIP_STEPS = steps([6, 30, 18, 7, 12, 12, 15]);
const ZONES = 263;
// The zones most trips start in.
const BUSY_ZONES = [
  237, 161, 236, 162, 186, 230, 132, 48, 170, 142, 234, 239, 163, 79, 141, 107, 68, 138, 164, 229,
  249, 238, 100, 90,
];

export interface Trips extends AeGridColumnarData {
  rowCount: number;
  columns: {
    trip: Float64Array;
    pickup: Float64Array;
    dropoff: Float64Array;
    passengers: Uint8Array;
    distance: Float64Array;
    rate: string[];
    payment: string[];
    fare: Float64Array;
    tip: Float64Array;
    tolls: Float64Array;
    total: Float64Array;
    pickupZone: Int16Array;
    dropoffZone: Int16Array;
    vendor: Uint8Array;
  };
}

/** Lets the page draw and answer input, without the delay a timer would add. */
function turn(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Makes `rowCount` sample trips as one typed array per column, a slice at a time so that the page
 * stays responsive. The rows do not depend on where the slices end, and a smaller set is the start
 * of a larger one. Resolves to null when `signal` is aborted before the last row.
 */
export async function generateTrips(
  rowCount: number,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<Trips | null> {
  const random = seededRandom(SEED);
  const columns: Trips['columns'] = {
    trip: new Float64Array(rowCount),
    pickup: new Float64Array(rowCount),
    dropoff: new Float64Array(rowCount),
    passengers: new Uint8Array(rowCount),
    distance: new Float64Array(rowCount),
    rate: new Array<string>(rowCount),
    payment: new Array<string>(rowCount),
    fare: new Float64Array(rowCount),
    tip: new Float64Array(rowCount),
    tolls: new Float64Array(rowCount),
    total: new Float64Array(rowCount),
    pickupZone: new Int16Array(rowCount),
    dropoffZone: new Int16Array(rowCount),
    vendor: new Uint8Array(rowCount),
  };
  const zone = () =>
    random() % 10 < 6
      ? BUSY_ZONES[Math.min(random() % BUSY_ZONES.length, random() % BUSY_ZONES.length)]
      : 1 + (random() % ZONES);

  let sliceStart = performance.now();
  for (let i = 0; i < rowCount; i++) {
    if (i % ROWS_PER_CHECK === 0 && performance.now() - sliceStart > SLICE_MS) {
      onProgress(i);
      await turn();
      if (signal.aborted) return null;
      sliceStart = performance.now();
    }
    const rate = pick(RATE_STEPS, random() % 10_000);
    const payment = pick(PAYMENT_STEPS, random() % 10_000);

    // Miles, in hundredths. Airport trips are long; a few trips end where they began.
    let miles: number;
    if (rate === 1) miles = 1500 + (random() % 700);
    else if (rate === 2) miles = 1400 + (random() % 700);
    else {
      const [from, to] = DISTANCE_RANGES[pick(DISTANCE_STEPS, random() % 10_000)];
      miles = from + (random() % (to - from));
    }
    // Seconds on the way: a start, the miles at a city pace, and traffic.
    const seconds = miles === 0 ? random() % 90 : 150 + miles * 2 + (random() % (120 + miles));

    // Fare in cents: JFK has a flat fare, the others a start, the miles and the minutes.
    let fare: number;
    if (rate === 1) fare = 7000;
    else if (rate === 4) fare = 1000 + 50 * (random() % 160);
    else if (miles === 0) fare = 250 + 50 * (random() % 40);
    else fare = 300 + 50 * Math.round((miles * 2.5 + seconds * 0.9) / 50);
    // A refund now and then, on trips that were disputed or not charged.
    if (payment >= 2 && random() % 4 === 0) fare = -fare;

    // Tips are on record for cards only.
    let tip = 0;
    if (payment === 0 && fare > 0) {
      const share = TIP_VALUES[pick(TIP_STEPS, random() % 100)];
      tip = Math.round((fare * (share < 0 ? 5 + (random() % 31) : share)) / 100);
      if (random() % 5000 === 0) tip += 2000 + 100 * (random() % 180); // a generous passenger
    }
    let tolls = 0;
    if (rate === 2) tolls = 2000;
    else if (miles >= 800 && random() % 5 < 2) tolls = 694;

    const day = pick(DAY_STEPS, random() % DAY_STEPS[MONTH_DAYS - 1]);
    const hour = pick(HOUR_STEPS, random() % HOUR_STEPS[23]);
    const pickup = MONTH_START + day * DAY_MS + hour * 3_600_000 + (random() % 3600) * 1000;

    columns.trip[i] = i + 1;
    columns.pickup[i] = pickup;
    columns.dropoff[i] = pickup + seconds * 1000;
    columns.passengers[i] = PASSENGER_VALUES[pick(PASSENGER_STEPS, random() % 10_000)];
    columns.distance[i] = miles / 100;
    columns.rate[i] = RATES[rate];
    columns.payment[i] = PAYMENTS[payment];
    columns.fare[i] = fare / 100;
    columns.tip[i] = tip / 100;
    columns.tolls[i] = tolls / 100;
    columns.total[i] = (fare + tip + tolls + (fare > 0 ? 100 : 0)) / 100;
    columns.pickupZone[i] = rate === 1 && random() % 2 ? 132 : zone();
    columns.dropoffZone[i] = zone();
    columns.vendor[i] = VENDOR_VALUES[pick(VENDOR_STEPS, random() % 100)];
  }
  onProgress(rowCount);
  // The last rows and what the caller does with the data are separate turns.
  await turn();
  if (signal.aborted) return null;
  return { rowCount, columns };
}

// --- A CSV file of the reader's own -----------------------------------------------------------

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** A CSV text as columns for the grid: a column is numeric when its first 2,000 values are. */
export function csvToData(text: string): { data: AeGridColumnarData; columns: AeGridColumn[] } {
  const rows = parseCsv(text);
  const head = rows.shift() ?? [];
  const rowCount = rows.length;
  const columns: Record<string, Float64Array | string[]> = {};
  const definitions: AeGridColumn[] = [];
  head.forEach((name, c) => {
    const id = `c${c}`;
    let numeric = rowCount > 0;
    for (let i = 0; i < Math.min(rowCount, 2000); i++) {
      const value = rows[i][c];
      if (value !== '' && value != null && !Number.isFinite(Number(value))) {
        numeric = false;
        break;
      }
    }
    if (numeric) {
      const values = new Float64Array(rowCount);
      for (let i = 0; i < rowCount; i++) {
        const value = rows[i][c];
        values[i] = value === '' || value == null ? Number.NaN : Number(value);
      }
      columns[id] = values;
    } else {
      columns[id] = rows.map((cells) => cells[c] ?? '');
    }
    definitions.push({
      id,
      header: String(name).slice(0, 80) || `Column ${c + 1}`,
      type: numeric ? 'number' : 'text',
      width: 150,
      tooltip: true,
    });
  });
  return { data: { rowCount, columns }, columns: definitions };
}
