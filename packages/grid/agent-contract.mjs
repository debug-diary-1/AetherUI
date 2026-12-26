/**
 * What an AI-generated UI document may set on `<ae-grid>`.
 *
 * This file is an INPUT of `scripts/generate-agent-artifacts.mjs`. The generator copies the
 * schemas below into the component catalog, `agent-ui.schema.json`, `llms-full.txt` and the
 * validator of `@aetherui-kit/agent`, which checks every model-written grid against them before
 * anything is rendered. Run `pnpm generate:agent-artifacts` after changing it.
 *
 * Adding a column, sort, filter, format or view key to `src/types.ts`? Add it here too, with a
 * type and a size limit, or list it under `notExposed` with the reason. A key that is in neither
 * place fails `pnpm check:agent-artifacts`; a key that is missing here is rejected in agent
 * documents as an unknown property.
 *
 * Schemas use the JSON Schema subset documented in `packages/agent/README.md`.
 */

/** Limits for one model-written grid. Each is at or below what the grid itself accepts. */
export const limits = {
  maxColumns: 200,
  maxInlineRows: 5000,
  maxCells: 100_000,
  maxCellTextLength: 2000,
  maxNameLength: 200,
  maxFilterTextLength: 1000,
  maxSetFilterValues: 1000,
  maxSortKeys: 16,
  minColumnWidth: 24,
  maxColumnWidth: 4000,
  minRowHeight: 16,
  maxRowHeight: 400,
};

const boolean = { type: 'boolean' };
const text = (maxLength) => ({ type: 'string', maxLength });
const oneOfKind = (...variants) => ({ oneOf: variants, discriminator: { propertyName: 'kind' } });
const variant = (kind, required, properties) => ({
  type: 'object',
  additionalProperties: false,
  required: ['kind', ...required],
  properties: { kind: { const: kind }, ...properties },
});

/** A column id or row field. Names that reach into an object's prototype are refused. */
const fieldName = {
  type: 'string',
  minLength: 1,
  maxLength: limits.maxNameLength,
  'x-keyPath': true,
};
/** A reference to a column id. The grid ignores ids that no column has. */
const columnId = { type: 'string', minLength: 1, maxLength: limits.maxNameLength };
const columnIds = { type: 'array', maxItems: limits.maxColumns, items: columnId };
const columnWidth = {
  type: 'number',
  minimum: limits.minColumnWidth,
  maximum: limits.maxColumnWidth,
};
const fractionDigits = { type: 'integer', minimum: 0, maximum: 20 };
const dateStyle = { enum: ['full', 'long', 'medium', 'short'] };
const cellValue = {
  type: ['string', 'number', 'boolean', 'null'],
  maxLength: limits.maxCellTextLength,
};
const rowIds = {
  type: 'array',
  maxItems: limits.maxInlineRows,
  items: { type: ['string', 'number'], maxLength: limits.maxNameLength },
};
const size = { type: 'number', minimum: limits.minRowHeight, maximum: limits.maxRowHeight };

const format = oneOfKind(
  variant('number', [], {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    useGrouping: boolean,
    notation: { enum: ['standard', 'compact'] },
  }),
  variant('currency', ['currency'], {
    currency: { type: 'string', minLength: 3, maxLength: 3 },
    currencyDisplay: { enum: ['symbol', 'narrowSymbol', 'code', 'name'] },
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }),
  variant('percent', [], {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }),
  variant('date', [], { dateStyle, timeStyle: dateStyle, timeZone: text(64) }),
  variant('boolean', [], {
    trueText: text(limits.maxNameLength),
    falseText: text(limits.maxNameLength),
  }),
);

const column = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: fieldName,
    field: fieldName,
    header: text(limits.maxNameLength),
    type: { enum: ['text', 'number', 'date', 'boolean'] },
    width: columnWidth,
    minWidth: columnWidth,
    maxWidth: columnWidth,
    pin: { enum: ['left', 'right'] },
    align: { enum: ['left', 'center', 'right', 'start', 'end'] },
    sortable: boolean,
    filterable: boolean,
    resizable: boolean,
    hidden: boolean,
    format,
    collation: { enum: ['natural', 'locale', 'binary'] },
  },
};

const sort = {
  type: 'array',
  maxItems: limits.maxSortKeys,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['column', 'direction'],
    properties: {
      column: columnId,
      direction: { enum: ['asc', 'desc'] },
      nulls: { enum: ['first', 'last'] },
    },
  },
};

const dateValue = { type: ['string', 'number'], maxLength: 64 };
const blankOps = ['blank', 'notBlank'];
const filter = oneOfKind(
  variant('text', ['op'], {
    op: {
      enum: [
        'contains',
        'notContains',
        'equals',
        'notEquals',
        'startsWith',
        'endsWith',
        ...blankOps,
      ],
    },
    value: text(limits.maxFilterTextLength),
    caseSensitive: boolean,
  }),
  variant('number', ['op'], {
    op: { enum: ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between', ...blankOps] },
    value: { type: 'number' },
    valueTo: { type: 'number' },
  }),
  variant('date', ['op'], {
    op: { enum: ['equals', 'notEquals', 'before', 'after', 'between', ...blankOps] },
    value: dateValue,
    valueTo: dateValue,
  }),
  variant('set', ['values'], {
    values: {
      type: 'array',
      maxItems: limits.maxSetFilterValues,
      items: {
        type: ['string', 'number', 'boolean', 'null'],
        maxLength: limits.maxFilterTextLength,
      },
    },
  }),
);

/** An object keyed by column id or row field. */
const keyed = (value) => ({
  type: 'object',
  maxProperties: limits.maxColumns,
  propertyNames: { maxLength: limits.maxNameLength },
  additionalProperties: value,
});

const filters = keyed(filter);
const quickFilter = text(limits.maxFilterTextLength);

const view = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sort,
    filters,
    quickFilter,
    columnOrder: columnIds,
    columnWidths: keyed(columnWidth),
    pinned: {
      type: 'object',
      additionalProperties: false,
      properties: { left: columnIds, right: columnIds },
    },
    hidden: columnIds,
    selection: rowIds,
  },
};

/** Row objects (`[{ field: value }]`) or columnar data (`{ columns: { field: [values] } }`). */
const data = {
  type: ['array', 'object'],
  'x-maxValues': limits.maxCells,
  maxItems: limits.maxInlineRows,
  items: keyed(cellValue),
  additionalProperties: false,
  required: ['columns'],
  properties: {
    columns: keyed({ type: 'array', maxItems: limits.maxInlineRows, items: cellValue }),
    rowCount: { type: 'integer', minimum: 0, maximum: limits.maxInlineRows },
  },
};

/**
 * Which schema describes which public type of `src/types.ts`. `scripts/agent-artifacts.test.mjs`
 * compares the keys of both, so a key added to a type cannot be forgotten here.
 */
export const publicTypes = {
  AeGridColumn: column,
  AeGridNumberFormat: format.oneOf[0],
  AeGridCurrencyFormat: format.oneOf[1],
  AeGridPercentFormat: format.oneOf[2],
  AeGridDateFormat: format.oneOf[3],
  AeGridBooleanFormat: format.oneOf[4],
  AeGridSortItem: sort.items,
  AeGridTextFilter: filter.oneOf[0],
  AeGridNumberFilter: filter.oneOf[1],
  AeGridDateFilter: filter.oneOf[2],
  AeGridSetFilter: filter.oneOf[3],
  AeGridView: view,
  AeGridColumnarData: data,
};

/**
 * Interfaces of `src/types.ts` that a document never sets (the grid reports them). Event detail
 * types (`…EventDetail`) need no entry. A new interface belongs here or in `publicTypes`.
 */
export const outputTypes = ['AeGridCellPosition'];

const count = (value) => value.toLocaleString('en-US');

export default {
  tagName: 'ae-grid',
  limits,

  /** Guidance for models, copied into the catalog and `llms-full.txt`. */
  notes: [
    'Register the element in the host page with `import "@aetherui-kit/grid/define"`; `@aetherui-kit/agent` does not load it.',
    'Always set `ariaLabel`: a grid needs an accessible name.',
    'Every column needs a unique `id`. `field` (default: the id) names the key read from each row. Sort, filters and view refer to columns by id; ids that no column has are ignored.',
    `Inline at most ${count(limits.maxColumns)} columns, ${count(limits.maxInlineRows)} rows and ${count(limits.maxCells)} cell values. For more rows, the host application assigns \`data\` itself.`,
    `Cell values are strings (at most ${count(limits.maxCellTextLength)} characters), numbers, booleans or null: no nested objects, arrays, HTML or functions. Text is always rendered as text.`,
    `Column widths are ${limits.minColumnWidth}–${limits.maxColumnWidth} CSS pixels; \`rowHeight\` and \`headerHeight\` are ${limits.minRowHeight}–${limits.maxRowHeight}.`,
    `At most ${limits.maxSortKeys} sort keys, one filter per column, and ${count(limits.maxSetFilterValues)} values in a set filter. Filter text is at most ${count(limits.maxFilterTextLength)} characters; there are no regular expressions.`,
    'Unknown keys are rejected, as are the keys `__proto__`, `constructor` and `prototype`.',
    'Formatting is data: `format: { kind: "currency", currency: "USD" }`, `{ kind: "number" }`, `{ kind: "percent" }`, `{ kind: "date" }` or `{ kind: "boolean" }`.',
    '`view` replaces the whole view (sort, filters, quickFilter, columnOrder, columnWidths, pinned, hidden). Set either `view` or the separate `sort`, `filters` and `quickFilter` properties.',
    'Event details delivered to actions are reduced to bounded JSON. `ae-grid-render` fires while scrolling and cannot be mapped to an action.',
  ],

  /** Standard element properties a document may set although the class does not declare them. */
  hostProperties: [
    {
      name: 'ariaLabel',
      attribute: 'aria-label',
      type: 'string',
      description: 'Accessible name of the grid. Required for assistive technology.',
      schema: { type: 'string', minLength: 1, maxLength: limits.maxNameLength },
    },
  ],

  /**
   * Property schemas. A property listed here is settable from an agent document even when it has
   * no attribute; a property-only field that is not listed stays out of the agent contract.
   */
  properties: {
    columns: { type: 'array', maxItems: limits.maxColumns, items: column },
    data,
    filters,
    headerHeight: size,
    locale: text(35),
    quickFilter,
    rowHeight: size,
    rowId: { ...fieldName, minLength: 0 },
    selectedRowIds: rowIds,
    sort,
    view,
  },

  /** Details of this component's events are reduced to bounded JSON before they reach an action. */
  eventDetail: 'bounded-json',

  /** Events that are not offered as actions. */
  nonActionEvents: ['ae-grid-render'],

  /**
   * Keys of the public JSON types (`src/types.ts`) that are deliberately not settable from an
   * agent document, by type name. Checked by `scripts/agent-artifacts.test.mjs`.
   */
  notExposed: {},

  /** A complete, valid document. Validated by the generator tests and the agent evals. */
  example: {
    version: '1',
    root: {
      component: 'ae-grid',
      id: 'sales',
      props: {
        ariaLabel: 'Sales by region, first quarter',
        rowId: 'order',
        selectionMode: 'single',
        columns: [
          { id: 'order', header: 'Order', type: 'number', width: 90 },
          { id: 'region', header: 'Region', width: 140 },
          { id: 'rep', header: 'Sales rep', width: 180 },
          {
            id: 'closed',
            header: 'Closed',
            type: 'date',
            format: { kind: 'date', dateStyle: 'medium' },
          },
          {
            id: 'amount',
            header: 'Amount',
            type: 'number',
            format: { kind: 'currency', currency: 'USD' },
          },
          {
            id: 'won',
            header: 'Won',
            type: 'boolean',
            format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
          },
        ],
        data: [
          {
            order: 1001,
            region: 'North',
            rep: 'Ada Lovelace',
            closed: '2025-01-14',
            amount: 18400,
            won: true,
          },
          {
            order: 1002,
            region: 'South',
            rep: 'Grace Hopper',
            closed: '2025-01-22',
            amount: 9200.5,
            won: false,
          },
          {
            order: 1003,
            region: 'North',
            rep: 'Alan Turing',
            closed: '2025-02-03',
            amount: 31250,
            won: true,
          },
          {
            order: 1004,
            region: 'West',
            rep: 'Katherine Johnson',
            closed: '2025-02-19',
            amount: 12780,
            won: true,
          },
          {
            order: 1005,
            region: 'North',
            rep: 'Edsger Dijkstra',
            closed: '2025-03-08',
            amount: 4300,
            won: false,
          },
        ],
        view: {
          sort: [{ column: 'amount', direction: 'desc' }],
          filters: {
            won: { kind: 'set', values: [true] },
            amount: { kind: 'number', op: 'gte', value: 10000 },
          },
          pinned: { left: ['order'], right: ['amount'] },
        },
      },
      actions: {
        'ae-grid-select': 'sale-selected',
        'ae-grid-cell-click': 'sale-cell-clicked',
        'ae-grid-sort': 'sales-sorted',
        'ae-grid-filter': 'sales-filtered',
      },
    },
  },
};
