/**
 * What an AI-generated UI document may set on `<ae-grid>`.
 *
 * This file is an INPUT of `scripts/generate-agent-artifacts.mjs`. The generator copies the
 * schemas below into the component catalog, `agent-ui.schema.json`, `llms-full.txt` and the
 * validator of `@aetherui-kit/agent`, which checks every model-written grid against them before
 * anything is rendered. Run `pnpm generate:agent-artifacts` after changing it.
 *
 * Adding a column, editor, sort, filter, format, group or view key to `src/types.ts`? Add it here
 * too, with a type and a size limit, or list it under `notExposed` with the reason. A key that is in neither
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
  maxNumberTextLength: 64,
  maxGroupLevels: 8,
  maxToggledGroups: 1000,
  maxGroupKeyLength: 500,
  maxRanges: 64,
  maxRangeRow: 1_000_000,
  maxEditorOptions: 200,
  maxColumnValues: 20_000,
  maxEditorTextLength: 10_000,
  maxPatternLength: 256,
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
/**
 * Prefixes of the ids the grid gives its own columns: `ae-grid:select` is the checkbox column,
 * and the grid silently drops a column that uses its id. Pivot result columns will use `pivot:`.
 */
export const reservedColumnIdPrefixes = ['ae-grid:', 'pivot:'];
/** The id a column declares. Ids are unique within a grid and never start with a reserved prefix. */
const declaredColumnId = {
  ...fieldName,
  'x-defines': 'column',
  'x-reservedPrefixes': reservedColumnIdPrefixes,
};
/** A reference to a column id. When the document has `columns`, it must name one of them. */
const columnId = {
  type: 'string',
  minLength: 1,
  maxLength: limits.maxNameLength,
  'x-ref': 'column',
};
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
    currency: { type: 'string', minLength: 3, maxLength: 3, 'x-intl': 'currency' },
    currencyDisplay: { enum: ['symbol', 'narrowSymbol', 'code', 'name'] },
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }),
  variant('percent', [], {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }),
  variant('date', [], {
    dateStyle,
    timeStyle: dateStyle,
    timeZone: { type: 'string', minLength: 1, maxLength: 64, 'x-intl': 'timeZone' },
  }),
  variant('boolean', [], {
    trueText: text(limits.maxNameLength),
    falseText: text(limits.maxNameLength),
  }),
);

/** A number, or a decimal string for an integer beyond 2^53 (`"1234567890123456789"`). */
const numberOperand = {
  type: ['number', 'string'],
  minLength: 1,
  maxLength: limits.maxNumberTextLength,
  'x-numeric': true,
};
/** An ISO 8601 date or epoch milliseconds. */
const dateValue = { type: ['string', 'number'], maxLength: 64 };

/**
 * How a cell is edited. `pattern` is a regular expression that arrives as data: the validator
 * refuses any pattern the grid's own screen (`src/internal/edit-spec.ts`) would not keep, and
 * more: patterns that only compile without the `u` flag, braces it cannot read as a quantifier,
 * lookarounds and named groups.
 */
const editor = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { enum: ['text', 'number', 'date', 'boolean', 'select'] },
    options: {
      type: 'array',
      maxItems: limits.maxEditorOptions,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['value'],
        properties: {
          value: {
            type: ['string', 'number', 'boolean', 'null'],
            maxLength: limits.maxNameLength,
          },
          label: text(limits.maxNameLength),
        },
      },
    },
    min: dateValue,
    max: dateValue,
    step: { type: 'number', exclusiveMinimum: 0 },
    maxLength: { type: 'integer', minimum: 1, maximum: limits.maxEditorTextLength },
    required: boolean,
    pattern: {
      type: 'string',
      minLength: 1,
      maxLength: limits.maxPatternLength,
      'x-safePattern': true,
    },
    patternMessage: text(limits.maxNameLength),
  },
};

const column = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: declaredColumnId,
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
    aggregate: { enum: ['sum', 'avg', 'min', 'max', 'count', 'countDistinct', 'first', 'last'] },
    editable: boolean,
    editor,
    readOnlyField: fieldName,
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
    value: numberOperand,
    valueTo: numberOperand,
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

/** An object whose keys are column ids. */
const keyedByColumn = (value) => ({
  ...keyed(value),
  propertyNames: { maxLength: limits.maxNameLength, 'x-ref': 'column' },
});

const filters = keyedByColumn(filter);
const quickFilter = text(limits.maxFilterTextLength);

const direction = { enum: ['asc', 'desc'] };
const group = {
  type: 'array',
  maxItems: limits.maxGroupLevels,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['column'],
    properties: {
      column: columnId,
      orderBy: { enum: ['key', 'count', 'aggregate'] },
      orderColumn: columnId,
      direction,
    },
  },
};

/** The value all rows of a group share in the group's column. */
const groupKey = {
  type: ['string', 'number', 'boolean', 'null'],
  maxLength: limits.maxGroupKeyLength,
};
const expansion = {
  type: 'object',
  additionalProperties: false,
  properties: {
    default: { enum: ['collapsed', 'expanded'] },
    toggled: {
      type: 'array',
      maxItems: limits.maxToggledGroups,
      items: { type: 'array', minItems: 1, maxItems: limits.maxGroupLevels, items: groupKey },
    },
  },
};

const rangeRow = { type: 'integer', minimum: 0, maximum: limits.maxRangeRow };
const ranges = {
  type: 'array',
  maxItems: limits.maxRanges,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['startRow', 'startColumn'],
    properties: {
      startRow: rangeRow,
      endRow: rangeRow,
      startColumn: columnId,
      endColumn: columnId,
    },
  },
};

/**
 * How Ctrl/⌘+C writes cells. `guardFormulas` may only be `true`: cell text in an agent document
 * is written by a model, and a spreadsheet would run `=…` text pasted into it as a formula. The
 * renderer turns the guard on (see `defaults` below); only the host application can turn it off.
 */
const clipboardOptions = {
  type: 'object',
  additionalProperties: false,
  properties: {
    values: { enum: ['formatted', 'raw'] },
    headers: boolean,
    html: boolean,
    guardFormulas: { const: true },
    groupRows: boolean,
  },
};

const tree = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['parentField'],
  properties: { parentField: fieldName },
};

const view = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sort,
    filters,
    quickFilter,
    columnOrder: columnIds,
    columnWidths: keyedByColumn(columnWidth),
    pinned: {
      type: 'object',
      additionalProperties: false,
      properties: { left: columnIds, right: columnIds },
    },
    hidden: columnIds,
    selection: rowIds,
    ranges,
    group,
    expansion,
    grandTotal: boolean,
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
  AeGridEditor: editor,
  AeGridEditorOption: editor.properties.options.items,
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
  AeGridGroupItem: group.items,
  AeGridExpansion: expansion,
  AeGridRange: ranges.items,
  AeGridCopyOptions: clipboardOptions,
  AeGridTree: tree,
  AeGridColumnarData: data,
};

/**
 * Interfaces of `src/types.ts` that a document never sets (the grid reports them). Event detail
 * types (`…EventDetail`) need no entry. A new interface belongs here or in `publicTypes`.
 */
export const outputTypes = [
  'AeGridCellPosition',
  // Kept by the grid for a filter it does not understand. A document cannot send it: `invalid`
  // is not one of the filter kinds above.
  'AeGridInvalidFilter',
  'AeGridGroupInfo',
  'AeGridTreeInfo',
  'AeGridDataRowInfo',
  'AeGridGroupRowInfo',
  'AeGridTotalRowInfo',
  'AeGridCopyResult',
  'AeGridPasteChange',
  'AeGridPasteRejection',
  // Arguments of methods (`paste()`, `exportCsv()`, `exportXlsx()`, `applyEdits()`), which only
  // the host application calls.
  'AeGridPasteOptions',
  'AeGridExportOptions',
  'AeGridCsvExportOptions',
  'AeGridXlsxExportOptions',
  'AeGridEdit',
  'AeGridRejectedEdit',
  'AeGridApplyEditsResult',
];

const count = (value) => value.toLocaleString('en-US');

export default {
  tagName: 'ae-grid',
  limits,

  /** Guidance for models, copied into the catalog and `llms-full.txt`. */
  notes: [
    'Register the element in the host page with `import "@aetherui-kit/grid/define"`; `@aetherui-kit/agent` does not load it.',
    'Always set `ariaLabel`: a grid needs an accessible name.',
    'Every column needs a unique `id` (a repeated id is rejected as `duplicate-id`). Ids that start with `ae-grid:` or `pivot:` belong to the grid and are rejected (`reserved-id`). `field` (default: the id) names the key read from each row. When the document has `columns`, every column id used in `sort`, `filters`, `group`, `ranges` and `view` (`sort`, `filters`, `columnOrder`, `columnWidths`, `pinned`, `hidden`, `group`, `ranges`) must be one of them (`unknown-reference`).',
    `Inline at most ${count(limits.maxColumns)} columns, ${count(limits.maxInlineRows)} rows and ${count(limits.maxCells)} cell values. For more rows, the host application assigns \`data\` itself.`,
    `Cell values are strings (at most ${count(limits.maxCellTextLength)} characters), numbers, booleans or null: no nested objects, arrays, HTML or functions. Text is always rendered as text.`,
    `Column widths are ${limits.minColumnWidth}–${limits.maxColumnWidth} CSS pixels; \`rowHeight\` and \`headerHeight\` are ${limits.minRowHeight}–${limits.maxRowHeight}.`,
    `At most ${limits.maxSortKeys} sort keys, one filter per column, and ${count(limits.maxSetFilterValues)} values in a set filter. Filter text is at most ${count(limits.maxFilterTextLength)} characters. Filter kinds are \`text\`, \`number\`, \`date\` and \`set\`; \`{ kind: "invalid" }\` is what the grid reports for a filter it could not read and is rejected in a document.`,
    `A number filter's \`value\` and \`valueTo\` are numbers, or decimal strings of at most ${limits.maxNumberTextLength} characters for integers beyond 2^53 (\`"1234567890123456789"\`). Every operator except \`blank\` and \`notBlank\` needs \`value\`, and \`between\` needs \`valueTo\` too: a filter without its operand shows no rows.`,
    'Unknown keys are rejected, as are the keys `__proto__`, `constructor` and `prototype` and field names (`field`, `rowId`, `readOnlyField`, `tree.parentField`) that contain them.',
    'Formatting is data: `format: { kind: "currency", currency: "USD" }`, `{ kind: "number" }`, `{ kind: "percent" }`, `{ kind: "date" }` or `{ kind: "boolean" }`. `locale` must be a valid language tag (`en-US`, not `en_US`), `currency` a valid currency code and `timeZone` a time zone the runtime knows; anything else is rejected instead of falling back.',
    `Grouping: \`group: [{ column }]\` (at most ${limits.maxGroupLevels} levels) groups rows by the column's values; a column's \`aggregate\` (\`sum\`, \`avg\`, \`min\`, \`max\`, \`count\`, \`countDistinct\`, \`first\`, \`last\`) is shown in its cell of every group row, and \`grandTotal: true\` adds a total row. \`sum\` and \`avg\` need a number or boolean column. Groups start collapsed; \`view.expansion: { default: "expanded" }\` opens them, and \`toggled\` lists at most ${count(limits.maxToggledGroups)} key paths that differ from the default.`,
    "Tree data: `tree: { parentField }` names the field that holds the `rowId` value of each row's parent. It needs `rowId`; while it is set, `group`, aggregates and `grandTotal` are not applied.",
    `Cell ranges: \`cellSelection: "range"\` lets the user select rectangles of cells and copy them. \`ranges\` (at most ${limits.maxRanges}) preselects \`{ startRow, endRow?, startColumn, endColumn? }\` by view row index and column id. Copied text that a spreadsheet would read as a formula is always prefixed with an apostrophe: \`clipboardOptions.guardFormulas\` is on for agent documents and cannot be set to false.`,
    `Editing: \`editable: true\` on a column lets the user edit its cells; \`editor\` describes the control (\`kind\`: \`text\`, \`number\`, \`date\`, \`boolean\`, \`select\` with at most ${limits.maxEditorOptions} \`options\`; \`min\`, \`max\`, \`step\`, \`maxLength\` up to ${count(limits.maxEditorTextLength)}, \`required\`, \`pattern\`, \`patternMessage\`). \`readOnlyField\` names a boolean field that locks a row.`,
    'With `editMode: "request"` (the default) the grid writes nothing: map `ae-grid-cell-edit` and `ae-grid-paste` to actions and let the application decide. `editMode: "apply"` is allowed: the grid then writes accepted edits into the document\'s own inline `data` (the objects passed to the renderer), never anywhere else, and still fires the events.',
    `\`editor.pattern\` is a regular expression of at most ${limits.maxPatternLength} characters, used for text editors only. It is rejected (\`unsafe-pattern\`) when it is not valid in unicode mode (the \`u\` flag: escape only syntax characters, write every \`{\` and \`}\` that is not a quantifier as \`\\{\` and \`\\}\`) or could take long to match: no backreferences, lookarounds or named groups, no repeated group that contains a repetition or an alternation (\`(a+)+\`, \`(a|ab)*\`), and no more than two open-ended repetitions (\`+\`, \`*\`, \`{2,}\`) that could trade characters with what follows them. A repetition of one character class followed by a required literal it cannot match does not count, so \`\\w+@\\w+\\.\\w+\` passes and \`a*a*a*b\` does not; four open-ended repetitions never pass. Example: \`[A-Z]{2}-[0-9]{4}\`.`,
    '`view` replaces the whole view (sort, filters, quickFilter, columnOrder, columnWidths, pinned, hidden, group, expansion, grandTotal, and selection and ranges when present). Set either `view` or the separate `sort`, `filters`, `quickFilter`, `group` and `grandTotal` properties, never both: a document with `view` and one of them is rejected (`conflicting-properties`), as is `view.selection` with `selectedRowIds` and `view.ranges` with `ranges`.',
    'Event details delivered to actions are size-limited JSON copies (at most 5,000 values, 10,000 characters per string); an action whose detail was cut carries `detailTruncated: true`. A paste action lists each changed cell (`changes`) and each refused one (`rejected`); a paste of more than about 1,000 cells is cut at whole entries.',
    '`ae-grid-render` (fires while scrolling), `ae-grid-export-progress` (several times a second) and `ae-grid-range-change` (once per cell a drag crosses) cannot be mapped to actions.',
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
    cellSelection: { enum: ['range', 'none'] },
    clipboardOptions,
    columns: {
      type: 'array',
      maxItems: limits.maxColumns,
      'x-maxValues': limits.maxColumnValues,
      items: column,
    },
    data,
    editMode: { enum: ['request', 'apply'] },
    filters,
    grandTotal: boolean,
    group,
    headerHeight: size,
    locale: { type: 'string', maxLength: 35, 'x-intl': 'locale' },
    quickFilter,
    ranges,
    readOnlyField: { ...fieldName, minLength: 0 },
    rowHeight: size,
    rowId: { ...fieldName, minLength: 0 },
    selectedRowIds: rowIds,
    sort,
    tree,
    view,
  },

  /**
   * The renderer assigns properties in catalog order and these last. A view needs the columns
   * and the data it refers to, a selection needs `rowId`, `selectionMode` and the rows, and
   * ranges need both columns and rows; set earlier, the grid would drop or defer them.
   */
  assignLast: ['view', 'selectedRowIds', 'ranges'],

  /**
   * `view` replaces the whole view, so a separate property it also carries would win or lose
   * depending on which is assigned first. A document sets one or the other.
   */
  conflicts: [
    { property: 'view', with: ['sort', 'filters', 'quickFilter', 'group', 'grandTotal'] },
    { property: 'view', key: 'selection', with: ['selectedRowIds'] },
    { property: 'view', key: 'ranges', with: ['ranges'] },
  ],

  /**
   * Values the renderer assigns when a document is silent (an object is merged under the
   * document's keys). Copying guards against spreadsheet formulas in model-written cell text.
   */
  defaults: { clipboardOptions: { guardFormulas: true } },

  /** Details of this component's events are reduced to bounded JSON before they reach an action. */
  eventDetail: 'bounded-json',

  /**
   * Events that are not offered as actions: they fire many times for one user gesture, and an
   * action usually costs a model call. A host that needs them listens on the element.
   */
  nonActionEvents: ['ae-grid-render', 'ae-grid-export-progress', 'ae-grid-range-change'],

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
