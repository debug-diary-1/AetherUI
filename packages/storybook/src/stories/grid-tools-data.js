// Data for the stories under Components / Grid Tools. Everything is fixed: no randomness
// and no clock, so every run and every snapshot shows the same rows.

// ── A weekly plan (fill handle) ──────────────────────────────────────────────

export const createPlanRows = () =>
  [
    ['Mara', 12, 10],
    ['Jonas', 8, 9],
    ['Ines', 16, 16],
    ['Ravi', 10, 7],
    ['Mara', 14, 12],
    ['Jonas', 6, 8],
    ['Ines', 9, 9],
    ['Ravi', 11, 13],
    ['Mara', 7, 5],
    ['Jonas', 15, 14],
  ].map(([owner, planned, actual], index) => ({
    id: `w-${index + 1}`,
    week: index + 1,
    starts: new Date(Date.UTC(2024, 2, 4 + index * 7)).toISOString().slice(0, 10),
    owner,
    planned,
    actual,
  }));

export const planColumns = [
  { id: 'id', header: 'Id (read-only)', width: 130 },
  { id: 'week', header: 'Week', type: 'number', width: 90, editable: true },
  {
    id: 'starts',
    header: 'Starts',
    type: 'date',
    width: 140,
    editable: true,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  { id: 'owner', header: 'Owner', width: 130, editable: true },
  { id: 'planned', header: 'Planned h', type: 'number', width: 110, editable: true },
  { id: 'actual', header: 'Actual h', type: 'number', width: 110, editable: true },
];

// ── Tasks (richer editors) ───────────────────────────────────────────────────

export const CITIES_BY_COUNTRY = {
  Norway: ['Oslo', 'Bergen'],
  Sweden: ['Stockholm', 'Gothenburg'],
  Denmark: ['Copenhagen', 'Aarhus'],
  Germany: ['Berlin', 'Hamburg'],
  Austria: ['Vienna', 'Graz'],
};

const COUNTRY_OPTIONS = [
  { value: 'Norway', description: 'NOK', group: 'Nordic', tone: 'info' },
  { value: 'Sweden', description: 'SEK', group: 'Nordic', tone: 'info' },
  { value: 'Denmark', description: 'DKK', group: 'Nordic', tone: 'info' },
  { value: 'Germany', description: 'EUR', group: 'Central', tone: 'positive' },
  { value: 'Austria', description: 'EUR', group: 'Central', tone: 'positive' },
];

/** The people the "server" of the editors story knows; the editor asks for them by query. */
export const ASSIGNEES = ['Dana', 'Ines', 'Jonas', 'Mara', 'Rafael', 'Ravi', 'Sara', 'Tomas'];

export const createTaskRows = () =>
  [
    ['Renew the carrier contract', 'Norway', 'Oslo', ['red'], 0.25, false, 'Mara'],
    ['Audit the warehouse', 'Sweden', 'Stockholm', [], 0.5, true, 'Jonas'],
    ['Train the night shift', 'Germany', 'Berlin', ['blue'], 0.1, false, 'Ines'],
    ['Replace the scanners', 'Denmark', 'Aarhus', ['red', 'green'], 0.75, false, 'Ravi'],
    ['Review customs papers', 'Austria', 'Vienna', [], 0.3, true, 'Dana'],
    ['Plan the summer rota', 'Norway', 'Bergen', ['green'], 0.05, false, 'Sara'],
  ].map(([task, country, city, tags, share, done, assignee], index) => ({
    id: `t-${index + 1}`,
    task,
    country,
    city,
    tags,
    due: new Date(Date.UTC(2024, 2, 5 + index * 3)).toISOString().slice(0, 10),
    at: new Date(Date.UTC(2024, 2, 5 + index * 3, 9, 30)).toISOString(),
    start: `${String(8 + index).padStart(2, '0')}:00`,
    share,
    done,
    assignee,
  }));

export const taskColumns = [
  { id: 'task', header: 'Task', width: 220 },
  {
    id: 'country',
    header: 'Country',
    width: 130,
    editable: true,
    editor: { kind: 'richSelect', required: true, options: COUNTRY_OPTIONS },
  },
  {
    id: 'city',
    header: 'City (by country)',
    width: 150,
    editable: true,
    editor: {
      kind: 'richSelect',
      required: true,
      optionsFrom: { field: 'country', map: CITIES_BY_COUNTRY },
    },
  },
  {
    id: 'tags',
    header: 'Tags (several)',
    width: 170,
    editable: true,
    editor: {
      kind: 'richSelect',
      multiple: true,
      allowCustom: true,
      options: ['red', 'green', 'blue'],
    },
  },
  {
    id: 'assignee',
    header: 'Assignee (asked for)',
    width: 170,
    editable: true,
    editor: { kind: 'richSelect', asyncOptions: true },
  },
  {
    id: 'share',
    header: 'Share',
    type: 'number',
    width: 100,
    editable: true,
    format: { kind: 'percent', maximumFractionDigits: 1 },
    editor: { spinner: true, precision: 3, min: 0, max: 1 },
  },
  {
    id: 'due',
    header: 'Due',
    type: 'date',
    width: 140,
    editable: true,
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
    editor: { min: '2024-01-01', max: '2024-12-31' },
  },
  {
    id: 'at',
    header: 'Meeting',
    type: 'date',
    width: 190,
    editable: true,
    format: { kind: 'date', dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' },
    editor: { kind: 'datetime' },
  },
  {
    id: 'start',
    header: 'Starts at',
    width: 110,
    editable: true,
    editor: { kind: 'time', min: '06:00', max: '20:00' },
  },
  {
    id: 'done',
    header: 'Done',
    type: 'boolean',
    width: 90,
    editable: true,
    editor: { kind: 'checkbox' },
    cell: { kind: 'boolean' },
    format: { kind: 'boolean', trueText: 'Done', falseText: 'Open' },
  },
];

// ── Projects (cell displays) ─────────────────────────────────────────────────

// Small pictures carried by the data itself: 8 × 8 px PNGs of one colour.
const SWATCHES = {
  teal: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPgL8vDihiGlgQApWE8wYpLEGkAAAAASUVORK5CYII=',
  amber:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPYEsyJFTEMLQkAvQ5EAfqv23cAAAAASUVORK5CYII=',
  indigo:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mNwtjiFFTEMLQkAndlRQXBAOqwAAAAASUVORK5CYII=',
  slate:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mNwD83EihiGlgQAdr9BQd4tsqcAAAAASUVORK5CYII=',
};

export const projectRows = [
  [
    'Harbour crane',
    'open',
    40,
    3,
    true,
    'teal',
    [3, 5, 4, 8, 6],
    'https://example.com/projects/harbour-crane',
  ],
  [
    'Cold store',
    'blocked',
    15,
    2,
    false,
    'amber',
    [9, 7, 6, 4, 2],
    'https://example.com/projects/cold-store',
  ],
  [
    'Rail spur',
    'closed',
    100,
    5,
    true,
    'indigo',
    [1, 2, 4, 7, 9],
    'https://example.com/projects/rail-spur',
  ],
  ['Fleet tracking', 'open', 65, 4, true, 'slate', [5, 5, 6, 5, 7], 'javascript:alert(1)'],
  ['Dock lighting', 'open', 80, 4, false, 'teal', [2, 6, 3, 7, 4], 'mailto:lighting@example.com'],
  [
    'Customs portal',
    'blocked',
    30,
    1,
    true,
    'amber',
    [8, 6, 7, 3, 3],
    'https://example.com/projects/customs-portal',
  ],
].map(([name, status, progress, rating, funded, swatch, trend, site], index) => ({
  id: `p-${index + 1}`,
  name,
  status,
  progress,
  rating,
  funded,
  logo: SWATCHES[swatch],
  trend,
  site,
}));

export const projectColumns = [
  {
    id: 'logo',
    header: 'Logo',
    width: 70,
    sortable: false,
    cell: { kind: 'image', altField: 'name', size: 20 },
  },
  {
    id: 'name',
    header: 'Project (link)',
    width: 170,
    cell: { kind: 'link', hrefField: 'site', target: '_blank' },
  },
  {
    id: 'status',
    header: 'Status (badge)',
    width: 140,
    cell: { kind: 'badge', toneMap: { open: 'info', closed: 'positive', blocked: 'negative' } },
  },
  {
    id: 'progress',
    header: 'Progress',
    type: 'number',
    width: 150,
    cell: { kind: 'progress', min: 0, max: 100 },
  },
  { id: 'rating', header: 'Rating', type: 'number', width: 120, cell: { kind: 'rating', max: 5 } },
  {
    id: 'funded',
    header: 'Funded',
    type: 'boolean',
    width: 100,
    cell: { kind: 'boolean' },
    format: { kind: 'boolean', trueText: 'Funded', falseText: 'Not funded' },
  },
  {
    id: 'trend',
    header: 'Trend',
    width: 130,
    sortable: false,
    cell: { kind: 'sparkline', variant: 'area' },
  },
  {
    id: 'open',
    header: 'Action',
    width: 110,
    sortable: false,
    cell: { kind: 'button', label: 'Open', action: 'open-project' },
  },
];

// ── Invoice lines (calculated columns) ───────────────────────────────────────

export const createLineRows = () =>
  [
    ['Pallet wrap', 12.5, 40, 0.1],
    ['Corner boards', 3.2, 150, 0],
    ['Strapping', 48, 6, 0.05],
    ['Labels', 0.04, 5000, 0.2],
    ['Stretch hood', 95, 0, 0],
    ['Edge protectors', 1.75, 320, 0.15],
    ['Desiccant bags', 0.6, 900, 0],
    ['Seal tape', 4.9, 75, 0.1],
  ].map(([item, price, qty, discount], index) => ({ id: index + 1, item, price, qty, discount }));

const usd = { kind: 'currency', currency: 'USD' };

export const lineColumns = [
  { id: 'item', header: 'Item', width: 170 },
  {
    id: 'price',
    header: 'Price',
    type: 'number',
    width: 100,
    editable: true,
    format: usd,
    editor: { min: 0 },
  },
  {
    id: 'qty',
    header: 'Qty',
    type: 'number',
    width: 90,
    editable: true,
    editor: { min: 0, step: 1 },
  },
  {
    id: 'discount',
    header: 'Discount',
    type: 'number',
    width: 110,
    editable: true,
    format: { kind: 'percent' },
    editor: { min: 0, max: 1 },
  },
  {
    id: 'net',
    header: 'Net = price × qty × (1 − discount)',
    width: 250,
    formula: '[price] * [qty] * (1 - [discount])',
    aggregate: 'sum',
    format: usd,
  },
  {
    id: 'size',
    header: 'Size',
    type: 'text',
    width: 100,
    formula: 'IF([net] >= 500, "large", "small")',
  },
  {
    id: 'unit',
    header: 'Net per piece',
    width: 140,
    formula: 'ROUND([net] / [qty], 2)',
    format: usd,
  },
];

/** The same columns with a formula that names a column that does not exist. */
export const brokenLineColumns = lineColumns.map((column) =>
  column.id === 'net' ? { ...column, formula: '[price] * [amount]' } : column,
);
