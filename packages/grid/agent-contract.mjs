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
 * Adding a property to the element? One with an attribute joins the catalog by itself. One
 * without needs a schema under `properties`, or an entry under `hostOnly` with the reason a
 * document may not set it.
 *
 * What a document may set is decided per key, by one question: is it data the grid can show
 * without code in the page, and can the validator bound it? Everything of the second wave is,
 * except: `remote` (the page has to answer row requests), `messages` (the grid's own labels are
 * the application's), and the nested grid of `detail` (it is built by the grid without the copy
 * guard this contract forces on, and its rows would have to be nested in `data`).
 *
 * The third wave (context menu, find, notes, fill, batch editing, richer editors, cell renderers,
 * advanced filter, row filter, side bar, calculated columns) is data as well. Kept out:
 * `allowCustomCells` and `cell.kind: "custom"` (they run code the page registered),
 * `editor.asyncOptions` (the page has to answer the editor's requests), `editor.multiple` (the
 * cell would hold a list, and a cell of a document holds text, a number, a boolean or null),
 * and every image address that is not a `data:image` URL: a remote address written by a model
 * would make the page send a request its reader never chose (`columnRules` below).
 *
 * The fourth wave: paging (`pagination`), charts, merged cells (`rowSpan`, `colSpan`), the
 * combined filter, group limits, sparkline points and rows dropped on the grid are data. Kept
 * out: everything that names a component the page registered (`editor.kind: "custom"`,
 * `headerCell`, `filterPanel`, a `custom` filter, custom side bar panels, `statusItems`,
 * `overlays`, `content` of a menu item) and the switches that let them run (`allowCustom...`).
 * The renderer creates the grid, so no page has turned a switch on for it, and this contract
 * cannot know which names a page registered. Also kept out: what needs the page to answer
 * requests (`detail.remote`, like `remote`).
 *
 * A key or value that is kept out is refused with its reason, not as an unknown key: see
 * `notExposed`, `refusedKeys`, `refusedValues` and `notProperties` below.
 *
 * Schemas use the JSON Schema subset documented in `packages/agent/README.md`.
 */

/**
 * Limits for one model-written grid. Each is at or below what the grid itself accepts; the
 * limits from `maxPivotRows` on are exactly the grid's (`scripts/agent-artifacts.test.mjs`
 * compares them with the constants in `src/`), so a document is refused at the same size at
 * which the grid would start to drop or clamp what it was given.
 */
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
  /** The most rows an `autoHeight` grid grows to show (`MAX_AUTO_HEIGHT_ROWS`). */
  maxAutoHeightRows: 500,
  maxNumberTextLength: 64,
  /** The N of a `top` or `bottom` number filter. */
  maxRankCount: 1_000_000_000,
  maxGroupLevels: 8,
  maxToggledGroups: 1000,
  maxGroupKeyLength: 500,
  maxRanges: 64,
  maxRangeRow: 1_000_000,
  maxEditorOptions: 200,
  maxColumnValues: 20_000,
  maxEditorTextLength: 10_000,
  maxPatternLength: 256,
  maxPivotRows: 8,
  maxPivotColumns: 8,
  maxPivotValues: 20,
  maxPivotGeneratedColumns: 1900,
  /** A generated id holds the keys of its pivot columns as JSON, so it is longer than a name. */
  maxGeneratedIdLength: 20_000,
  maxDetailFields: 100,
  minDetailHeight: 48,
  maxDetailHeight: 2000,
  maxDetailExpanded: 500,
  maxPinnedRows: 50,
  maxColumnGroupDepth: 5,
  maxColumnGroups: 500,
  maxColumnGroupEntries: 6000,
  maxConditionalRules: 20,
  maxFilterConditions: 2,
  maxFlex: 1000,
  maxEditorRows: 20,
  maxPathDelimiterLength: 8,
  // Third wave. Where the grid takes far more than a document should carry (100,000 notes,
  // 1,000,000 row ids, 100,000 choices), the limit is the document's and says so.
  /** Choices of a `richSelect` editor in a document; the grid itself lists 100,000. */
  maxRichOptions: 1000,
  /** Lists of dependent choices (`optionsFrom.map`) in a document; the grid takes 1,000. */
  maxOptionLists: 200,
  maxOptionDescriptionLength: 300,
  maxPrecision: 15,
  maxMenuItems: 100,
  maxMenuDepth: 3,
  maxMenuLabelLength: 100,
  maxMenuIdLength: 64,
  maxFindColumns: 1000,
  /** Notes in a document; the grid itself takes 100,000. */
  maxNotes: 1000,
  maxNoteAuthorLength: 100,
  /** Ids of a row filter in a document; the grid itself takes 1,000,000. */
  maxRowFilterIds: 10_000,
  maxAdvancedDepth: 5,
  maxAdvancedEntries: 200,
  maxFormulaLength: 1000,
  maxFormulaParts: 500,
  maxFormulaNesting: 48,
  maxFormulaArguments: 50,
  maxFormulaColumns: 64,
  maxFormulaDepth: 16,
  /**
   * What the calculated columns of a document may cost over all its rows, in steps of the
   * grid's own estimate (`src/internal/formula-cost.ts`, `DOCUMENT_FORMULA_STEPS`): a formula
   * that joins and re-reads long text costs a thousand times one that adds two numbers. The
   * grid's bound for a grid is twenty times this.
   */
  maxFormulaWork: 500_000_000,
  /** What one row of one calculated column may cost: the grid's bound (`GRID_FORMULA_ROW_STEPS`). */
  maxFormulaRowWork: 2_097_152,
  /** The text length the budget assumes for a column of a document that carries no rows. */
  assumedFormulaTextLength: 64,
  maxToneMapEntries: 200,
  maxLinkLength: 2048,
  maxButtonLabelLength: 100,
  maxCellActionLength: 64,
  maxRating: 10,
  minImageSize: 12,
  maxImageSize: 96,
  maxProgressBound: 1e15,
  // Fourth wave: the grid's own limits (`scripts/agent-artifacts.test.mjs` compares them).
  maxPageSize: 1_000_000,
  /** A page number: the grid shows the last page for a larger one. */
  maxPage: 1_000_000,
  maxPageSizes: 20,
  maxGroupLimit: 1_000_000,
  maxRowSpanKeys: 8,
  maxColSpan: 2000,
  maxColSpanRules: 20,
  maxSparklinePoints: 16,
  maxCharts: 8,
  maxChartSeries: 50,
  maxChartCategories: 2000,
  /** The categories a chart draws when it does not say: `maxCategories` left out. */
  defaultChartCategories: 100,
  /** Bars, points or slices of one chart: series times categories. */
  maxChartMarks: 5000,
  /** Rows one merged cell covers at most (the grid starts a new cell there). */
  maxRowSpanRun: 8192,
  /**
   * The grid's bound on merged cells (`MAX_SPAN_WORK`): the rows of one merged cell times
   * what a row costs, which is the values compared (`maxRowSpanReads` at most, over all
   * merging columns) plus the `colSpan` rules and fields tested (`maxColSpanTests` at most).
   * Beyond a limit the grid shows plain or shorter cells; a document is refused instead.
   */
  maxSpanWork: 262_144,
  maxRowSpanReads: 4096,
  maxColSpanTests: 4096,
  maxChartTitleLength: 200,
  maxChartIdLength: 64,
};

const pageComponent =
  'It names a component that code in the page registered, and a grid runs one only after the page turned that kind on for it. The renderer creates the grid of a document, so no page has, and a document cannot know which names a page registered.';
const pagedBy =
  'Paging is one setting: `pagination: { page, pageSize }`, and in a view `view.pagination: { page, pageSize }`.';

/**
 * Keys of the public JSON types (`src/types.ts`) that are deliberately not settable from an
 * agent document, by type name, each with the reason. Checked by
 * `scripts/agent-artifacts.test.mjs`. The schema of the type carries them as `x-refusedKeys`,
 * so a document that writes one is told the reason.
 */
const notExposed = {
  AeGridDetail: {
    field:
      'The nested grid is created by the grid itself with default copy options, so the formula guard this contract forces on (`clipboardOptions.guardFormulas`) would not cover text copied from it; and its rows would have to be lists inside the cells of `data`, which hold text, numbers, booleans and null only.',
    columns: 'Part of the nested grid: see `field`.',
    rowId: 'Part of the nested grid: see `field`.',
    remote:
      'The content of the detail is then asked of the page (`ae-grid-rows-request`), and only code in the page can answer; a document shows fields of the row itself.',
    remoteCache: 'Part of details loaded by the page: see `remote`.',
  },
  AeGridEditor: {
    asyncOptions:
      'The editor asks the page for its choices (`ae-grid-editor-options-request`) and only code in the page can answer with `provideEditorOptions()`.',
    multiple:
      'The cell would hold a list of values, and a cell of a document holds text, a number, a boolean or null.',
    name: `The name of an editor registered in the page (\`kind: "custom"\`). ${pageComponent}`,
    params: `The parameters of an editor registered in the page (\`kind: "custom"\`). ${pageComponent}`,
  },
  AeGridColumn: {
    headerCell: pageComponent,
    filterPanel: pageComponent,
  },
  AeGridContextMenuCustomItem: {
    content: `${pageComponent} A custom item of a document is its \`label\` and \`icon\`.`,
  },
};

const sparklineX =
  'It reads points with an x from a cell that holds a list of `[x, y]` pairs or of objects. A cell of a document holds text, a number, a boolean or null: write the numbers of a sparkline as text ("3, 5, 4"), which are drawn evenly spaced.';
/** The keys of a sparkline with an x, refused wherever a document may write them. */
const sparklineXKeys = Object.fromEntries(
  ['xKey', 'yKey', 'xAxis', 'timeZone'].map((key) => [key, sparklineX]),
);
/**
 * The same anywhere else in a grid (the column, a chart, the grid itself), where the three
 * names are keys of nothing. A time zone is left out: it is a key of `format`.
 */
const sparklineXElsewhere = Object.fromEntries(
  ['xKey', 'yKey', 'xAxis'].map((key) => [
    key,
    `A key of a sparkline cell (\`cell: { kind: "sparkline" }\`) and of nothing else in a grid. ${sparklineX}`,
  ]),
);
const exportOption = (what) =>
  `An option of \`exportPdf()\`, ${what}; only code in the page calls the export methods. A user can export from the cell menu, with the grid's defaults.`;

const boolean = { type: 'boolean' };
const text = (maxLength) => ({ type: 'string', maxLength });
const oneOfKind = (...variants) => ({ oneOf: variants, discriminator: { propertyName: 'kind' } });
/** When `key` has one of `values`, these property schemas replace the ones of the object. */
const whenOneOf = (key, values, narrower) => ({
  if: { properties: { [key]: { enum: values } }, required: [key] },
  // "then" is the JSON Schema keyword; a schema is data and is never awaited.
  // oxlint-disable-next-line unicorn/no-thenable
  then: narrower,
});
const variant = (kind, required, properties, refusedKeys) => ({
  type: 'object',
  additionalProperties: false,
  required: ['kind', ...required],
  ...(refusedKeys ? { 'x-refusedKeys': refusedKeys } : {}),
  properties: { kind: { const: kind }, ...properties },
});
/** Adds reasons for keys a variant does not have; a key the variant has stays its own. */
const refusing = (schema, reasons) => {
  const missing = Object.fromEntries(
    Object.entries(reasons).filter(([key]) => !Object.hasOwn(schema.properties, key)),
  );
  return { ...schema, 'x-refusedKeys': { ...missing, ...schema['x-refusedKeys'] } };
};

/** A column id or row field. Names that reach into an object's prototype are refused. */
const fieldName = {
  type: 'string',
  minLength: 1,
  maxLength: limits.maxNameLength,
  // The grid keeps the first 200 UTF-16 units of a column id and compares the ids of a view
  // as written, so a longer id would not be the id the grid has (`MAX_TEXT` in `columns.ts`).
  'x-maxUnits': limits.maxNameLength,
  'x-keyPath': true,
};
/**
 * Prefixes of the ids the grid gives its own columns. `ae-grid:select`, `ae-grid:detail`,
 * `ae-grid:rownum` and `ae-grid:rowdrag` are the checkbox, detail toggle, row number and drag
 * handle columns; the grid drops a column of the document that uses such an id. The columns a
 * pivot generates are `pivot:rows`, `pivot:<keys>:<column>:<aggregate>` and
 * `pivot:total:<column>:<aggregate>`.
 */
export const reservedColumnIdPrefixes = ['ae-grid:', 'pivot:'];
/** Prefix of the column ids a pivot generates. A document may refer to them, never declare them. */
export const generatedColumnIdPrefixes = ['pivot:'];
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
  'x-maxUnits': limits.maxNameLength,
  'x-ref': 'column',
};
/**
 * A reference to a column on display: a column of the document or, in pivot mode, one the pivot
 * generated (`pivot:rows`, `pivot:["Norway",2024]:amount:sum`). The generated ids depend on the
 * data, so they are not compared with anything; the grid ignores one that names no column.
 * Used where the grid itself takes generated ids: sort, column order, widths, pins, hidden
 * columns and ranges. Filters, groups, aggregates and the pivot's own fields name columns of
 * the data only.
 */
const shownColumnId = {
  ...columnId,
  'x-generatedPrefixes': generatedColumnIdPrefixes,
  'x-generatedMaxLength': limits.maxGeneratedIdLength,
};
const shownColumnIds = { type: 'array', maxItems: limits.maxColumns, items: shownColumnId };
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
const rowId = { type: ['string', 'number'], maxLength: limits.maxNameLength };
const rowIds = { type: 'array', maxItems: limits.maxInlineRows, items: rowId };
const aggregate = {
  enum: ['sum', 'avg', 'min', 'max', 'count', 'countDistinct', 'first', 'last'],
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
 * named groups, and three open-ended repetitions that can trade characters.
 *
 * `min` and `max` are numbers, or text: an ISO date for a date editor, a string of digits for a
 * whole number beyond 2^53 (`"9007199254740993"`). JSON has no BigInt, so a document writes
 * the digits. `rows` is the height of the `textarea` editor in lines.
 */
const tone = { enum: ['positive', 'negative', 'warning', 'info', 'muted'] };
/** One choice. `description`, `group` and `tone` are shown by a `richSelect` editor. */
const editorOption = {
  type: 'object',
  additionalProperties: false,
  required: ['value'],
  properties: {
    value: {
      type: ['string', 'number', 'boolean', 'null'],
      maxLength: limits.maxNameLength,
    },
    label: text(limits.maxNameLength),
    description: text(limits.maxOptionDescriptionLength),
    group: text(limits.maxNameLength),
    tone,
  },
};
const optionList = (maxItems) => ({ type: 'array', maxItems, items: editorOption });
/**
 * `richSelect` is a combobox over up to `maxRichOptions` choices in a document, `select` a
 * native list of up to `maxEditorOptions`. `optionsFrom` makes the choices depend on another
 * field of the row: `map` has one list per value of `field`, each a list of choices or of
 * plain values. `datetime` and `time` take `min` and `max` as an instant and as `HH:mm`.
 */
const editor = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: {
      enum: [
        'text',
        'textarea',
        'number',
        'date',
        'boolean',
        'select',
        'richSelect',
        'datetime',
        'time',
        'checkbox',
      ],
      'x-refusedValues': { custom: pageComponent },
    },
    options: optionList(limits.maxRichOptions),
    optionsFrom: {
      type: 'object',
      additionalProperties: false,
      required: ['field', 'map'],
      properties: {
        field: fieldName,
        map: {
          type: 'object',
          maxProperties: limits.maxOptionLists,
          propertyNames: { maxLength: limits.maxNameLength },
          additionalProperties: {
            type: 'array',
            maxItems: limits.maxEditorOptions,
            items: {
              ...editorOption,
              type: ['string', 'number', 'boolean', 'null', 'object'],
              maxLength: limits.maxNameLength,
            },
          },
        },
      },
    },
    allowCustom: boolean,
    spinner: boolean,
    precision: { type: 'integer', minimum: 0, maximum: limits.maxPrecision },
    min: dateValue,
    max: dateValue,
    step: { type: 'number', exclusiveMinimum: 0, maximum: limits.maxProgressBound },
    rows: { type: 'integer', minimum: 1, maximum: limits.maxEditorRows },
    maxLength: { type: 'integer', minimum: 1, maximum: limits.maxEditorTextLength },
    required: boolean,
    pattern: {
      type: 'string',
      minLength: 1,
      maxLength: limits.maxPatternLength,
      'x-safePattern': 'grid',
    },
    patternMessage: text(limits.maxNameLength),
  },
  'x-refusedKeys': notExposed.AeGridEditor,
  ...whenOneOf('kind', ['select'], {
    properties: { options: optionList(limits.maxEditorOptions) },
  }),
};

/**
 * One list for the table and the pivot: it may hold entries for columns of the data and for
 * generated `pivot:` columns at the same time. The grid applies the entries of the side on
 * display and keeps the others for when that side is shown, so a `pivot:` id is accepted with
 * or without a pivot. Each side takes at most `maxSortKeys` entries.
 */
const sort = {
  type: 'array',
  maxItems: 2 * limits.maxSortKeys,
  'x-splitBy': {
    property: 'column',
    prefixes: generatedColumnIdPrefixes,
    maxItems: limits.maxSortKeys,
  },
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['column', 'direction'],
    properties: {
      column: shownColumnId,
      direction: { enum: ['asc', 'desc'] },
      nulls: { enum: ['first', 'last'] },
    },
  },
};

const blankOps = ['blank', 'notBlank'];
const textOps = [
  'contains',
  'notContains',
  'equals',
  'notEquals',
  'startsWith',
  'endsWith',
  ...blankOps,
];
const numberOps = ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between', ...blankOps];
const dateOps = ['equals', 'notEquals', 'before', 'after', 'between', ...blankOps];
const textFilter = variant('text', ['op'], {
  op: { enum: textOps },
  value: text(limits.maxFilterTextLength),
  caseSensitive: boolean,
});
/** A number condition on one value: what a compound filter and a formatting rule can hold. */
const numberCondition = variant('number', ['op'], {
  op: { enum: numberOps },
  value: numberOperand,
  valueTo: numberOperand,
});
/**
 * A number filter on a column. `top` and `bottom` keep the rows with the N largest or smallest
 * values of the column, N being `value`. They are a statement about the whole column, so they
 * are not one of the conditions of a compound filter, nor the condition of a formatting rule.
 * The count is a number. The grid alone also reads a count written as text ("10"); a document
 * writes text only for an operand beyond 2^53, which a count of at most 1,000,000,000 never is,
 * so the stricter reading costs nothing and keeps one meaning for text.
 */
const rankOps = ['top', 'bottom'];
const numberFilter = {
  ...numberCondition,
  properties: { ...numberCondition.properties, op: { enum: [...numberOps, ...rankOps] } },
  ...whenOneOf('op', rankOps, {
    properties: { value: { type: 'integer', minimum: 1, maximum: limits.maxRankCount } },
    required: ['value'],
  }),
};
const dateFilter = variant('date', ['op'], {
  op: { enum: dateOps },
  value: dateValue,
  valueTo: dateValue,
});
const setFilter = variant('set', ['values'], {
  values: {
    type: 'array',
    maxItems: limits.maxSetFilterValues,
    items: {
      type: ['string', 'number', 'boolean', 'null'],
      maxLength: limits.maxFilterTextLength,
    },
  },
});
/**
 * Two conditions on one column, joined by AND or OR. The grid uses at most two, of one kind:
 * a third is refused here, and a text condition next to a number condition matches no rows
 * (the schema cannot say "the same kind", so that one is for the model to get right).
 */
const compoundFilter = variant('compound', ['join', 'conditions'], {
  join: { enum: ['and', 'or'] },
  conditions: {
    type: 'array',
    minItems: 1,
    maxItems: limits.maxFilterConditions,
    items: oneOfKind(textFilter, numberCondition, dateFilter),
  },
});
/**
 * A condition and a list of values on one column: a row passes when it passes both. A `top`
 * or `bottom` condition ranks among the rows the list keeps.
 */
const combinedFilter = variant('combined', ['condition', 'set'], {
  condition: oneOfKind(textFilter, numberFilter, dateFilter, compoundFilter),
  set: setFilter,
});
const filter = {
  ...oneOfKind(textFilter, numberFilter, dateFilter, setFilter, compoundFilter, combinedFilter),
  // The built-in filter inside a custom one is no way around it: the whole entry is refused.
  'x-refusedValues': {
    custom: `A custom filter shows a panel that code in the page registered. ${pageComponent} Write the built-in filter itself.`,
  },
};

/**
 * The condition of a conditional formatting rule: a column filter. The grid lets the kind
 * default to the column's type, so a document may leave `kind` out
 * (`{ op: "gt", value: 100 }`). Such a condition is checked without knowing the column, by the
 * last variant below: any operator, and a value that is text, a number or a boolean. With
 * `kind`, the operator and the operands are checked exactly as in a filter. A number condition
 * also takes `true` or `false`, which is how a boolean column is compared.
 */
const when = oneOfKind(
  textFilter,
  {
    ...numberCondition,
    properties: {
      ...numberCondition.properties,
      value: { ...numberOperand, type: ['number', 'string', 'boolean'] },
    },
  },
  dateFilter,
  setFilter,
  compoundFilter,
  {
    type: 'object',
    additionalProperties: false,
    required: ['op'],
    properties: {
      op: { enum: [...new Set([...textOps, ...numberOps, ...dateOps])] },
      value: { type: ['string', 'number', 'boolean'], maxLength: limits.maxFilterTextLength },
      valueTo: { type: ['string', 'number'], maxLength: limits.maxNumberTextLength },
      caseSensitive: boolean,
    },
  },
);

/**
 * The condition of a rule that compares with another column of the row (`of`): one number
 * condition with two sides to compare. The numbers count in units of the other column's value.
 */
const relativeOps = numberOps.filter((op) => !blankOps.includes(op));
const relativeWhen = {
  type: 'object',
  additionalProperties: false,
  required: ['op', 'value'],
  properties: {
    kind: { const: 'number' },
    op: { enum: relativeOps },
    value: numberOperand,
    valueTo: numberOperand,
  },
};

/**
 * Conditional formatting as data: the first rule whose `when` a cell satisfies gives it a tone
 * (shown as a tint plus a mark and a description, never color alone) and/or bold text. A rule
 * has one of the two: the grid ignores a rule that has neither.
 *
 * `of` names another column of the same row (a column of the document, shown or hidden): the
 * numbers of `when` are then multiples of that column's value, so `{ when: { op: "gte",
 * value: 0.2 }, of: "fare" }` on a tip column marks a tip of at least 0.2 times the fare. The
 * grid drops a rule with `of` whose `when` is anything but one number comparison, so such a
 * rule is refused here.
 */
const conditional = {
  type: 'array',
  maxItems: limits.maxConditionalRules,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['when'],
    anyOf: [{ required: ['tone'] }, { required: ['bold'] }],
    properties: {
      when,
      of: columnId,
      tone,
      bold: boolean,
    },
    dependentSchemas: { of: { properties: { when: relativeWhen } } },
  },
};

/**
 * How a column draws its values, as data. The value is untouched: sorting, filters, copies and
 * exports work on it. `custom` (a renderer registered in code) is not one of the kinds.
 *
 * A `link` reads its address from `hrefField` (default: the cell's value) or fills
 * `hrefTemplate`; an `image` reads it from `srcField` (default: the cell's value). What those
 * addresses may be is checked against the rows: see `columnRules`.
 */
const cellOfAnyKind = {
  ...oneOfKind(
    variant('text', [], {}),
    variant('link', [], {
      hrefField: fieldName,
      hrefTemplate: { type: 'string', minLength: 1, maxLength: limits.maxLinkLength },
      target: { enum: ['_blank', '_self'] },
    }),
    variant('badge', [], {
      toneMap: {
        type: 'object',
        maxProperties: limits.maxToneMapEntries,
        propertyNames: { maxLength: limits.maxNameLength },
        additionalProperties: tone,
      },
      tone,
    }),
    variant('progress', [], {
      min: { type: 'number', minimum: -limits.maxProgressBound, maximum: limits.maxProgressBound },
      max: { type: 'number', minimum: -limits.maxProgressBound, maximum: limits.maxProgressBound },
    }),
    variant('rating', [], { max: { type: 'integer', minimum: 1, maximum: limits.maxRating } }),
    variant('boolean', [], {}),
    variant('image', [], {
      srcField: fieldName,
      altField: fieldName,
      size: { type: 'number', minimum: limits.minImageSize, maximum: limits.maxImageSize },
    }),
    variant(
      'sparkline',
      [],
      {
        variant: { enum: ['line', 'bar', 'area', 'column'] },
        // `true`: all five. The grid reads `maxSparklinePoints` entries.
        points: {
          type: ['boolean', 'array'],
          maxItems: limits.maxSparklinePoints,
          items: { enum: ['first', 'last', 'min', 'max', 'negative'] },
        },
        axis: boolean,
        tooltip: boolean,
      },
      // Points with an x are lists of pairs or objects in the cell, which a document's rows
      // cannot hold: its sparkline cells are numbers in text ("3, 5, 4"), drawn evenly spaced.
      sparklineXKeys,
    ),
    variant('button', [], {
      label: text(limits.maxButtonLabelLength),
      // The grid cuts an action at this many UTF-16 units (`MAX_ACTION`).
      action: {
        type: 'string',
        minLength: 1,
        maxLength: limits.maxCellActionLength,
        'x-maxUnits': limits.maxCellActionLength,
      },
    }),
  ),
  'x-refusedValues': {
    custom:
      'A custom cell is drawn by a renderer that code in the page registered, and a grid runs one only after the page set `allowCustomCells` on it. A document is data and has the built-in cell kinds.',
  },
};
/** A sparkline key in a cell of another kind is refused with the reason a sparkline gives. */
const cell = {
  ...cellOfAnyKind,
  oneOf: cellOfAnyKind.oneOf.map((kind) => refusing(kind, sparklineXKeys)),
};

/**
 * Cells that cover several rows: `true` merges consecutive rows with equal values, `by` names
 * the field that decides instead, `within` fields that must be equal too.
 */
const rowSpan = {
  type: ['boolean', 'object'],
  additionalProperties: false,
  properties: {
    by: fieldName,
    within: { type: 'array', maxItems: limits.maxRowSpanKeys, items: fieldName },
    blanks: boolean,
  },
};
const spanCount = { type: 'integer', minimum: 1, maximum: limits.maxColSpan };
/**
 * Cells that cover the columns after them: a number for every cell, `field` for a number read
 * from the row, or rules whose `when` is the condition of a conditional formatting rule.
 */
const colSpan = {
  oneOf: [
    spanCount,
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        field: fieldName,
        rules: {
          type: 'array',
          maxItems: limits.maxColSpanRules,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['when', 'span'],
            properties: { when, field: fieldName, span: spanCount },
          },
        },
      },
    },
  ],
  discriminator: { propertyName: 'kind' },
};

const column = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  'x-refusedKeys': notExposed.AeGridColumn,
  // The grid lets `colSpan` win and says so on the console, where no document reads it.
  'x-notTogether': [
    {
      keys: { rowSpan: { not: [false] }, colSpan: { not: [1] } },
      reason:
        'a cell covers several rows or several columns, never both, and the grid would let "colSpan" win. Give the column one of the two.',
    },
  ],
  properties: {
    id: declaredColumnId,
    field: fieldName,
    header: text(limits.maxNameLength),
    type: { enum: ['text', 'number', 'date', 'boolean'] },
    width: columnWidth,
    minWidth: columnWidth,
    maxWidth: columnWidth,
    flex: { type: 'number', exclusiveMinimum: 0, maximum: limits.maxFlex },
    pin: { enum: ['left', 'right'] },
    align: { enum: ['left', 'center', 'right', 'start', 'end'] },
    sortable: boolean,
    filterable: boolean,
    resizable: boolean,
    hidden: boolean,
    format,
    collation: { enum: ['natural', 'locale', 'binary'] },
    aggregate,
    editable: boolean,
    editor,
    readOnlyField: fieldName,
    conditional,
    tooltip: boolean,
    // A formula in the grid's own small language, never code; read by `columnRules.formulas`.
    formula: {
      type: 'string',
      minLength: 1,
      maxLength: limits.maxFormulaLength,
      'x-formula': true,
    },
    cell,
    filterMode: { enum: ['condition', 'values', 'both'] },
    rowSpan,
    colSpan,
  },
};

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
  propertyNames: {
    maxLength: limits.maxNameLength,
    'x-maxUnits': limits.maxNameLength,
    'x-ref': 'column',
  },
});
/** An object whose keys are ids of columns on display (see `shownColumnId`). */
const keyedByShownColumn = (value) => ({
  ...keyed(value),
  propertyNames: {
    maxLength: limits.maxNameLength,
    'x-maxUnits': limits.maxNameLength,
    'x-ref': 'column',
    'x-generatedPrefixes': generatedColumnIdPrefixes,
    'x-generatedMaxLength': limits.maxGeneratedIdLength,
  },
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
      // The first `limit` groups of the level, in the group order: a top ten.
      limit: { type: 'integer', minimum: 1, maximum: limits.maxGroupLimit },
      limitScope: { enum: ['parent', 'level'] },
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
      startColumn: shownColumnId,
      endColumn: shownColumnId,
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
    groupHeaders: boolean,
    notes: boolean,
    spans: boolean,
  },
};

/**
 * Rows as a hierarchy: `parentField` names the field with the parent's row id, or `pathField`
 * the field with the row's own path. One of them is required; `parentField` wins when both are
 * given. A path in a document is one string (`"docs/api/grid.md"`): cell values cannot be
 * lists.
 */
const tree = {
  type: ['object', 'null'],
  additionalProperties: false,
  anyOf: [{ required: ['parentField'] }, { required: ['pathField'] }],
  properties: {
    parentField: fieldName,
    pathField: fieldName,
    pathDelimiter: { type: 'string', minLength: 1, maxLength: limits.maxPathDelimiterLength },
  },
};

/** A column used by a pivot: a column of the data, never a generated one. */
const pivotField = {
  type: 'object',
  additionalProperties: false,
  required: ['column'],
  properties: { column: columnId },
  'x-refusedKeys': {
    limit:
      'A pivot shows every group of its rows and columns: the grid drops a limit written here. `limit` belongs to an entry of `group`.',
    limitScope: 'A pivot shows every group of its rows and columns: see `limit`.',
  },
};
/**
 * Pivot mode as data. The limits are the grid's: 8 row groups, 8 pivot columns, 20 values,
 * and `maxColumns` of 1 to 1,900 generated columns (the grid shows the first combinations
 * and says so when the data has more).
 */
const pivot = {
  type: 'object',
  additionalProperties: false,
  properties: {
    rows: { type: 'array', maxItems: limits.maxPivotRows, items: pivotField },
    columns: { type: 'array', maxItems: limits.maxPivotColumns, items: pivotField },
    values: {
      type: 'array',
      maxItems: limits.maxPivotValues,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['column'],
        properties: { column: columnId, aggregate },
      },
    },
    rowTotals: boolean,
    grandTotal: boolean,
    maxColumns: { type: 'integer', minimum: 1, maximum: limits.maxPivotGeneratedColumns },
  },
};

/** Aggregates chosen on top of the column definitions, by column id; `null` turns one off. */
const aggregates = keyedByColumn({ enum: [...aggregate.enum, null] });

const detailHeight = {
  type: 'number',
  minimum: limits.minDetailHeight,
  maximum: limits.maxDetailHeight,
};
/**
 * Master/detail: what a row shows when it is opened. A document gets the `keyValue` template,
 * a read-only list of the row's own fields, set as text. The nested grid (`field`, `columns`,
 * `rowId`) is not available: see `notExposed.AeGridDetail`.
 */
const detail = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['template', 'fields'],
  properties: {
    template: { const: 'keyValue' },
    fields: {
      type: 'array',
      minItems: 1,
      maxItems: limits.maxDetailFields,
      // A field name, or `{ field, label }`.
      items: {
        ...fieldName,
        type: ['string', 'object'],
        additionalProperties: false,
        required: ['field'],
        properties: { field: fieldName, label: text(limits.maxNameLength) },
      },
    },
    height: detailHeight,
    maxHeight: detailHeight,
  },
  'x-refusedKeys': notExposed.AeGridDetail,
};

const pinnedRowIds = { type: 'array', maxItems: limits.maxPinnedRows, items: rowId };
/**
 * A pinned row: the id of a row of `data`, or a row object of its own (a target, a total). A
 * row object holds cell values like a row of `data`.
 */
const pinnedBand = {
  type: 'array',
  maxItems: limits.maxPinnedRows,
  items: {
    ...keyed(cellValue),
    type: ['string', 'number', 'object'],
    maxLength: limits.maxNameLength,
  },
};
const pinnedRows = {
  type: 'object',
  additionalProperties: false,
  properties: { top: pinnedBand, bottom: pinnedBand },
};

// The grid keeps the first 200 UTF-16 units of a group id (`MAX_TEXT` in `column-groups.ts`) and
// ignores a second group of an id, so two longer ids that differ after that would be one group.
const columnGroupId = {
  type: 'string',
  minLength: 1,
  maxLength: limits.maxNameLength,
  'x-maxUnits': limits.maxNameLength,
};
/**
 * A group of columns under a spanning header cell. Groups nest, and JSON Schema as used here
 * has no recursion, so the schema is written out once per level: a group on the last level
 * the grid reads holds column ids only, and a group below it is refused.
 */
const columnGroupAt = (level) => ({
  type: 'object',
  additionalProperties: false,
  required: ['id', 'children'],
  properties: {
    id: { ...columnGroupId, 'x-defines': 'column-group' },
    header: text(limits.maxNameLength),
    children: {
      type: 'array',
      maxItems: limits.maxColumnGroupEntries,
      items:
        level < limits.maxColumnGroupDepth
          ? { ...columnGroupAt(level + 1), ...columnId, type: ['string', 'object'] }
          : columnId,
    },
    collapsible: boolean,
    collapsedShows: { type: 'array', maxItems: limits.maxColumnGroupEntries, items: columnId },
  },
  // A header drawn by a component of the page, as on a column.
  'x-refusedKeys': { headerCell: notExposed.AeGridColumn.headerCell },
});
/**
 * The totals are the grid's: 500 groups, and 6,000 entries (groups, column ids and
 * `collapsedShows` ids added up) in the whole definition.
 */
const columnGroups = {
  type: 'array',
  maxItems: limits.maxColumnGroups,
  'x-maxObjects': limits.maxColumnGroups,
  'x-maxListItems': limits.maxColumnGroupEntries,
  items: columnGroupAt(1),
};

/** The items the grid's own cell menu can hold, by id. */
const menuBuiltIns = [
  'copy',
  'copyWithHeaders',
  'cut',
  'paste',
  'export',
  'exportCsv',
  'exportXlsx',
  'exportPdf',
  'editCell',
  'clearCells',
  'fillDown',
  'fillRight',
  'commitEdits',
  'discardEdits',
  'selectAll',
  'showNote',
  'editNote',
  'deleteNote',
  'expand',
  'collapse',
  'expandAll',
  'collapseAll',
  'pin',
  'pinLeft',
  'pinRight',
  'unpin',
  'hideColumn',
  'autoSizeColumn',
  'sort',
  'sortAscending',
  'sortDescending',
  'clearSort',
  'filterByValue',
  'clearColumnFilter',
  'groupByColumn',
  // Shown only while `charting` is on.
  'chart',
  'chartColumn',
  'chartBar',
  'chartLine',
  'chartArea',
  'chartPie',
  'chartDonut',
  'chartScatter',
  'separator',
];
/** The glyphs the grid draws itself; any other icon name would be an empty box. */
const menuIcon = { enum: ['open', 'info', 'star', 'flag', 'link', 'delete'] };
const menuLabel = { type: 'string', minLength: 1, maxLength: limits.maxMenuLabelLength };
/** An item of the application: choosing it fires `ae-grid-context-menu-action` with its id. */
const menuCustomItem = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'label'],
  properties: {
    // The grid leaves out an item whose id has more UTF-16 units than this (`MAX_MENU_ID`).
    id: {
      type: 'string',
      minLength: 1,
      maxLength: limits.maxMenuIdLength,
      'x-maxUnits': limits.maxMenuIdLength,
    },
    label: menuLabel,
    icon: menuIcon,
    disabled: boolean,
  },
  'x-refusedKeys': notExposed.AeGridContextMenuCustomItem,
};
/**
 * The items of one menu: a built-in id, a custom item, or a submenu (an object with `items`).
 * Menus nest `maxMenuDepth` levels, so the last level has no submenu.
 */
const menuItemsAt = (level) => ({
  type: 'array',
  maxItems: limits.maxMenuItems,
  items: {
    oneOf: [
      { type: 'string', enum: menuBuiltIns },
      menuCustomItem,
      ...(level < limits.maxMenuDepth
        ? [
            {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'items'],
              properties: { label: menuLabel, icon: menuIcon, items: menuItemsAt(level + 1) },
            },
          ]
        : []),
    ],
    discriminator: { propertyName: 'items' },
  },
});
/** `true`: the grid's own menu. `false`: none. `{ items }`: this menu, 100 entries in all. */
const contextMenu = {
  type: ['boolean', 'object'],
  additionalProperties: false,
  required: ['items'],
  properties: { items: { ...menuItemsAt(1), 'x-maxListItems': limits.maxMenuItems } },
};

/** What to find in the text the cells display. With a pivot, `columns` names generated columns. */
const find = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['query'],
  properties: {
    query: text(limits.maxFilterTextLength),
    matchCase: boolean,
    wholeCell: boolean,
    columns: { type: 'array', maxItems: limits.maxFindColumns, items: shownColumnId },
    expandGroups: boolean,
  },
};

/** Notes on cells. `rowId` is a value of the `rowId` field, or the row's index without one. */
const notes = {
  type: 'array',
  maxItems: limits.maxNotes,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['rowId', 'columnId', 'text'],
    properties: {
      // The grid leaves out a note whose row id has more UTF-16 units than this (`MAX_NOTE_ID`).
      rowId: { ...rowId, 'x-maxUnits': limits.maxNameLength },
      columnId,
      text: text(limits.maxCellTextLength),
      author: text(limits.maxNoteAuthorLength),
      time: dateValue,
    },
  },
};

/** Rows kept (`include`, the default) or left out (`exclude`) by id. */
const rowFilter = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['ids'],
  properties: {
    ids: { type: 'array', maxItems: limits.maxRowFilterIds, items: rowId },
    mode: { enum: ['include', 'exclude'] },
  },
};

const sideBarPanel = {
  oneOf: [{ type: 'string', enum: ['columns', 'filters'] }],
  discriminator: { propertyName: 'kind' },
  'x-refusedValues': {
    custom: `A custom panel is a component of the page. ${pageComponent} The panels of a document are "columns" and "filters".`,
  },
};
const sideBar = {
  type: ['boolean', 'object'],
  additionalProperties: false,
  properties: {
    panels: { type: 'array', minItems: 1, maxItems: 2, items: sideBarPanel },
    open: { enum: ['columns', 'filters', null] },
    position: { enum: ['start', 'end'] },
  },
};

/**
 * One condition of an advanced filter: a column filter plus the column it tests. `kind` may be
 * left out and is then the column's type. `top` and `bottom` are statements about all rows and
 * a `compound` filter is written as a group, so neither is a condition.
 */
const withColumn = (filterVariant) => ({
  ...filterVariant,
  required: ['column', ...filterVariant.required],
  properties: { column: columnId, ...filterVariant.properties },
});
const advancedCondition = oneOfKind(
  withColumn(textFilter),
  withColumn(numberCondition),
  withColumn(dateFilter),
  withColumn(setFilter),
  {
    type: 'object',
    additionalProperties: false,
    required: ['column'],
    properties: {
      column: columnId,
      op: { enum: [...new Set([...textOps, ...numberOps, ...dateOps])] },
      value: { type: ['string', 'number', 'boolean'], maxLength: limits.maxFilterTextLength },
      valueTo: { type: ['string', 'number'], maxLength: limits.maxNumberTextLength },
      caseSensitive: boolean,
      values: setFilter.properties.values,
    },
  },
);
/**
 * A group of an advanced filter: `and`, `or` or, below the outermost group, `not`. An entry
 * with `conditions` is a group, any other a condition. Groups nest `maxAdvancedDepth` levels,
 * written out once per level; the innermost holds conditions only.
 */
const advancedGroupAt = (level) => ({
  type: 'object',
  additionalProperties: false,
  required: ['op', 'conditions'],
  properties: {
    op: { enum: level === 1 ? ['and', 'or'] : ['and', 'or', 'not'] },
    conditions: {
      type: 'array',
      maxItems: limits.maxAdvancedEntries,
      items:
        level < limits.maxAdvancedDepth
          ? {
              oneOf: [advancedGroupAt(level + 1), advancedCondition],
              discriminator: { propertyName: 'conditions' },
            }
          : // A group here would be a sixth level: it gets one clear issue.
            { oneOf: [advancedCondition], discriminator: { propertyName: 'conditions' } },
    },
  },
});
/** The grid counts the outermost group as one of its 200 entries. */
const advancedFilter = {
  ...advancedGroupAt(1),
  'x-maxObjects': limits.maxAdvancedEntries - 1,
};

const pageSize = {
  oneOf: [
    { type: 'integer', minimum: 1, maximum: limits.maxPageSize },
    // As many rows as fit the height of the grid.
    { type: 'string', enum: ['auto'] },
  ],
  discriminator: { propertyName: 'kind' },
};
const pageNumber = { type: 'integer', minimum: 1, maximum: limits.maxPage };
/**
 * Rows a page at a time: `true` (100 rows a page) or the settings. Pages count from 1. The
 * grid pages the rows of the document itself; pages asked of a server belong to `remote`,
 * which is the application's.
 */
const pagination = {
  type: ['boolean', 'object'],
  additionalProperties: false,
  properties: {
    pageSize,
    page: pageNumber,
    pageSizes: {
      oneOf: [
        {
          type: 'array',
          maxItems: limits.maxPageSizes,
          items: { type: 'integer', minimum: 1, maximum: limits.maxPageSize },
        },
        // No list of sizes in the pager.
        { type: 'boolean', const: false },
      ],
      discriminator: { propertyName: 'kind' },
    },
    pager: boolean,
    keepGroups: boolean,
  },
};

const chartSeries = { type: 'array', maxItems: limits.maxChartSeries, items: shownColumnId };
const chartKeys = {
  // The grid names a chart that has no id (`chart-1`, ...) and renames one whose id is taken;
  // a document says the id, so that what it wrote is what the grid holds.
  id: {
    type: 'string',
    minLength: 1,
    maxLength: limits.maxChartIdLength,
    // The grid gives a chart a name of its own when the id has more UTF-16 units than this.
    'x-maxUnits': limits.maxChartIdLength,
    'x-defines': 'chart',
  },
  type: { enum: ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'] },
  rows: {
    type: ['object', 'null'],
    additionalProperties: false,
    required: ['start', 'end'],
    properties: { start: rangeRow, end: rangeRow },
  },
  category: columnId,
  series: chartSeries,
  aggregate: { enum: ['sum', 'avg', 'min', 'max', 'count', 'none'] },
  stack: { enum: ['none', 'stacked', 'percent'] },
  order: { enum: ['data', 'category', 'value', 'valueAsc'] },
  maxCategories: { type: 'integer', minimum: 1, maximum: limits.maxChartCategories },
  title: text(limits.maxChartTitleLength),
  placement: { enum: ['below', 'side', 'dialog'] },
  legend: boolean,
  labels: boolean,
  table: boolean,
  patterns: boolean,
  hiddenSeries: chartSeries,
  live: boolean,
  // Dates on a time scale; and a click on a value that filters the grid to its category.
  axis: { enum: ['category', 'time'] },
  filterByCategory: boolean,
};
/**
 * Settings of a chart that do nothing next to another of its settings: the grid draws the
 * chart without them and says so in a note or on the console, so a document would not get
 * what it wrote.
 */
const timeAxisTypes =
  'a time axis is for the chart types "column", "line" and "area". A scatter chart over a date column has calendar ticks without it.';
const filtersByCategory =
  'a click on a value filters the grid to its category only in a chart that groups all rows of the data by "category"';
const rowsChartNotTogether = [
  {
    keys: { type: { in: ['bar', 'pie', 'donut', 'scatter'] }, axis: { in: ['time'] } },
    reason: timeAxisTypes,
  },
  {
    keys: { type: { in: ['scatter'] }, filterByCategory: { in: [true] } },
    reason: `${filtersByCategory}; a scatter chart draws one point per row.`,
  },
  {
    keys: { aggregate: { in: ['none'] }, filterByCategory: { in: [true] } },
    reason: `${filtersByCategory}; with aggregate "none" it draws one value per row.`,
  },
  {
    keys: { rows: { not: [null] }, filterByCategory: { in: [true] } },
    reason: `${filtersByCategory}; with "rows" it draws a part of them.`,
  },
];
/** A chart of the rows draws the columns it names: without `series` it would draw nothing. */
const rowsChart = (source) => ({
  type: 'object',
  additionalProperties: false,
  required: ['id', ...(source ? ['source'] : []), 'series'],
  'x-notTogether': rowsChartNotTogether,
  properties: {
    ...chartKeys,
    ...(source ? { source: { const: source } } : {}),
    series: { ...chartSeries, minItems: 1 },
  },
});
/** A chart of the pivot on display; without `series` it draws the pivot's totals. */
const pivotChart = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'source'],
  'x-notTogether': [
    {
      keys: { source: { in: ['pivot'] }, axis: { in: ['time'] } },
      reason:
        'the categories of a chart of the pivot are its row groups, which are names; a time axis is for a chart of the rows whose "category" is a date column.',
    },
    {
      keys: { source: { in: ['pivot'] }, filterByCategory: { in: [true] } },
      reason: `${filtersByCategory}, and a chart of the pivot draws the pivot's groups.`,
    },
  ],
  properties: { ...chartKeys, source: { const: 'pivot' } },
};
/**
 * A chart, drawn by the grid: of the rows (`source` left out, or `"range"`), where `category`
 * names a column of the data and `series` number columns; or of the pivot on display
 * (`source: "pivot"`), where `series` names generated columns of the pivot. What the charts
 * may draw in all, and which columns a chart can draw, are rules between their keys and the
 * columns: see `columnRules.charts`.
 */
const chart = {
  oneOf: [rowsChart(), rowsChart('range'), pivotChart],
  discriminator: { propertyName: 'source' },
};
const charts = { type: 'array', maxItems: limits.maxCharts, items: chart };

const view = {
  type: 'object',
  additionalProperties: false,
  // Names of an earlier draft of paging that the grid does not read.
  'x-refusedKeys': { page: pagedBy, pageSize: pagedBy },
  properties: {
    sort,
    filters,
    quickFilter,
    columnOrder: shownColumnIds,
    columnWidths: keyedByShownColumn(columnWidth),
    pinned: {
      type: 'object',
      additionalProperties: false,
      properties: { left: shownColumnIds, right: shownColumnIds },
    },
    hidden: shownColumnIds,
    selection: rowIds,
    ranges,
    group,
    expansion,
    grandTotal: boolean,
    pivot,
    aggregates,
    detailExpanded: { type: 'array', maxItems: limits.maxDetailExpanded, items: rowId },
    // A view pins rows of `data` by id; row objects are set with the `pinnedRows` property.
    pinnedRows: {
      type: 'object',
      additionalProperties: false,
      properties: { top: pinnedRowIds, bottom: pinnedRowIds },
    },
    collapsedColumnGroups: {
      type: 'array',
      maxItems: limits.maxColumnGroups,
      items: { ...columnGroupId, 'x-ref': 'column-group' },
    },
    advancedFilter,
    // Only the open panel is view state; the panels and the side are set with `sideBar`.
    sideBar: {
      type: 'object',
      additionalProperties: false,
      properties: { open: sideBar.properties.open },
    },
    // The page on display and a size chosen in the pager, while `pagination` is on.
    pagination: {
      type: 'object',
      additionalProperties: false,
      properties: { page: pageNumber, pageSize },
    },
    charts,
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
  AeGridEditorOption: editorOption,
  AeGridNumberFormat: format.oneOf[0],
  AeGridCurrencyFormat: format.oneOf[1],
  AeGridPercentFormat: format.oneOf[2],
  AeGridDateFormat: format.oneOf[3],
  AeGridBooleanFormat: format.oneOf[4],
  AeGridSortItem: sort.items,
  AeGridTextFilter: textFilter,
  AeGridNumberFilter: numberFilter,
  AeGridDateFilter: dateFilter,
  AeGridSetFilter: setFilter,
  AeGridCompoundFilter: compoundFilter,
  AeGridConditionalRule: conditional.items,
  AeGridView: view,
  AeGridGroupItem: group.items,
  AeGridExpansion: expansion,
  AeGridRange: ranges.items,
  AeGridCopyOptions: clipboardOptions,
  AeGridTree: tree,
  AeGridColumnarData: data,
  AeGridPivot: pivot,
  AeGridPivotField: pivotField,
  AeGridPivotValue: pivot.properties.values.items,
  AeGridDetail: detail,
  AeGridDetailField: detail.properties.fields.items,
  AeGridPinnedRows: pinnedRows,
  AeGridColumnGroup: columnGroups.items,
  AeGridContextMenu: contextMenu,
  AeGridContextMenuCustomItem: menuCustomItem,
  AeGridContextMenuSubmenu: contextMenu.properties.items.items.oneOf[2],
  AeGridFind: find,
  AeGridNote: notes.items,
  AeGridAdvancedFilter: advancedFilter,
  AeGridAdvancedGroup: advancedFilter.properties.conditions.items.oneOf[0],
  AeGridRowFilter: rowFilter,
  AeGridSideBar: sideBar,
  AeGridCombinedFilter: combinedFilter,
  AeGridPagination: pagination,
  AeGridRowSpan: rowSpan,
  AeGridColSpan: colSpan.oneOf[1],
  AeGridColSpanRule: colSpan.oneOf[1].properties.rules.items,
  AeGridChart: pivotChart,
};

/**
 * Keys described here before the type in `src/types.ts` of this checkout has them, with the
 * reason. The comparison of keys skips them. An entry is removed once the type has the key.
 */
export const aheadOfTypes = {};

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
  'AeGridCutCounts',
  'AeGridCutResult',
  // What the grid reports about a tree, a pivot and the selected cells.
  'AeGridTreeIssueList',
  'AeGridTreeIssues',
  'AeGridPivotColumn',
  'AeGridPivotRowInfo',
  'AeGridRangeStats',
  // Server-side rows: the `remote` property is host-only (see `hostOnly`), and the responses
  // are arguments of `provideRows()` and `provideFilterValues()`.
  'AeGridRemote',
  'AeGridRowsResponse',
  'AeGridFilterValuesResponse',
  // What the grid reports about a menu, staged edits, a fill, a row filter and formulas.
  'AeGridContextMenuTarget',
  'AeGridPendingEdit',
  'AeGridRejectedPending',
  'AeGridCommitResult',
  'AeGridFillChange',
  'AeGridFillSkipped',
  'AeGridRowFilterInfo',
  'AeGridFormulaIssue',
  // The argument of a renderer registered in code, which a document cannot name.
  'AeGridCustomCellContext',
  // Fourth wave. What the grid reports: the page on display, the cell that covers a position,
  // the numbers of a chart.
  'AeGridPageInfo',
  'AeGridCellSpan',
  'AeGridChartData',
  // Arguments of methods only the host application calls (`exportPdf()`, `exportChart()`,
  // `refreshRows()`, `applyRowChanges()`), and what they return.
  'AeGridPdfExportOptions',
  'AeGridChartExportOptions',
  'AeGridRefreshOptions',
  'AeGridRowChanges',
  'AeGridRowChangesResult',
  // Parts of a request for server-side rows, which the page answers (`remote` is host-only).
  'AeGridRowsPivotSort',
  'AeGridRowsGroup',
  'AeGridRowsPivotColumn',
  // References to components registered in the page, and the components and their arguments
  // themselves. A document names none of them: see `refusedValues` of the filters, the
  // editor and the side bar, `notExposed` and `hostOnly`.
  'AeGridComponentRef',
  'AeGridCustomFilter',
  'AeGridSideBarCustomPanel',
  'AeGridStatusItem',
  'AeGridOverlays',
  'AeGridComponent',
  'AeGridComponentContext',
  'AeGridEditorComponent',
  'AeGridEditorContext',
  'AeGridFilterContext',
  'AeGridHeaderContext',
  'AeGridToolPanelContext',
  'AeGridStatusItemContext',
  'AeGridMenuItemContext',
  'AeGridOverlayContext',
];

const count = (value) => value.toLocaleString('en-US');

export default {
  tagName: 'ae-grid',
  limits,

  /** Guidance for models, copied into the catalog and `llms-full.txt`. */
  notes: [
    'Register the element in the host page with `import "@aetherui-kit/grid/define"`; `@aetherui-kit/agent` does not load it.',
    'A host page that imports `@aetherui-kit/grid/core` has only the features it also imported from `@aetherui-kit/grid/features/<name>`. A document may still set any property: one of a feature that is not loaded is ignored, the grid shows its rows without it and warns once in the console.',
    'Always set `ariaLabel`: a grid needs an accessible name.',
    "Every column needs a unique `id` (a repeated id is rejected as `duplicate-id`). Ids that start with `ae-grid:` or `pivot:` belong to the grid and are rejected (`reserved-id`). `field` (default: the id) names the key read from each row. When the document has `columns`, every column id used in `sort`, `filters`, `group`, `ranges`, `aggregates`, `pivot`, `columnGroups` and `view` (`sort`, `filters`, `columnOrder`, `columnWidths`, `pinned`, `hidden`, `group`, `ranges`, `aggregates`, `pivot`) must be one of them (`unknown-reference`). The one exception: `sort`, `ranges` and the view's `columnOrder`, `columnWidths`, `pinned` and `hidden` may also name a column a pivot generates (an id that starts with `pivot:`).",
    `Inline at most ${count(limits.maxColumns)} columns, ${count(limits.maxInlineRows)} rows and ${count(limits.maxCells)} cell values. For more rows, the host application assigns \`data\` itself.`,
    `Cell values are strings (at most ${count(limits.maxCellTextLength)} characters), numbers, booleans or null: no nested objects, arrays, HTML or functions. Text is always rendered as text.`,
    `Column widths are ${limits.minColumnWidth}–${limits.maxColumnWidth} CSS pixels; \`rowHeight\` and \`headerHeight\` are ${limits.minRowHeight}–${limits.maxRowHeight}.`,
    `\`autoHeight: true\` makes the grid as tall as its rows, for a short list: use it for up to a few dozen rows and leave it out for long data. It grows to \`autoHeightMaxRows\` rows (a whole number from 1 to ${limits.maxAutoHeightRows}, default 50) and scrolls beyond that.`,
    `At most ${limits.maxSortKeys} sort keys for the columns of the data and ${limits.maxSortKeys} for the generated columns of a pivot (\`sort\` is one list for both; the entries of the side that is not shown wait until it is), one filter per column, and ${count(limits.maxSetFilterValues)} values in a set filter. Filter text is at most ${count(limits.maxFilterTextLength)} characters. Filter kinds are \`text\`, \`number\`, \`date\`, \`set\`, \`compound\` and \`combined\`; \`{ kind: "invalid" }\` is what the grid reports for a filter it could not read and is rejected in a document.`,
    'A condition and a list of values on one column: `{ kind: "combined", condition, set }`, where `condition` is a `text`, `number`, `date` or `compound` filter and `set` a `set` filter; a row passes both. `filterMode: "condition" | "values" | "both"` on a column chooses what its filter menu offers. `combined` belongs to `filters` and `view.filters` only, not to `advancedFilter` or `conditional`.',
    `Two conditions on one column: \`{ kind: "compound", join: "and" | "or", conditions: [c1, c2] }\`, where each condition is a \`text\`, \`number\` or \`date\` filter with its \`kind\`. At most ${limits.maxFilterConditions} conditions; both must be of the same kind, or no rows match.`,
    `A number filter's \`value\` and \`valueTo\` are numbers, or decimal strings of at most ${limits.maxNumberTextLength} characters for integers beyond 2^53 (\`"1234567890123456789"\`). Every operator except \`blank\` and \`notBlank\` needs \`value\`, and \`between\` needs \`valueTo\` too: a filter without its operand shows no rows. \`{ kind: "number", op: "top", value: 10 }\` keeps the rows with the 10 largest values of the column and \`"bottom"\` the 10 smallest, among the rows that pass every other filter and the quick filter; rows that tie with the last value kept are kept too, and rows without a value never are. There \`value\` is a whole number from 1 to ${limits.maxRankCount.toLocaleString('en-US')}. \`top\` and \`bottom\` are not available inside a \`compound\` filter or in \`conditional[].when\`.`,
    'Unknown keys are rejected, as are the keys `__proto__`, `constructor` and `prototype` and field names (`field`, `rowId`, `readOnlyField`, `tree.parentField`, `tree.pathField`, `detail.fields`) that contain them.',
    'Formatting is data: `format: { kind: "currency", currency: "USD" }`, `{ kind: "number" }`, `{ kind: "percent" }`, `{ kind: "date" }` or `{ kind: "boolean" }`. `locale` must be a valid language tag (`en-US`, not `en_US`), `currency` a valid currency code and `timeZone` a time zone the runtime knows; anything else is rejected instead of falling back.',
    `Grouping: \`group: [{ column }]\` (at most ${limits.maxGroupLevels} levels) groups rows by the column's values; a column's \`aggregate\` (\`sum\`, \`avg\`, \`min\`, \`max\`, \`count\`, \`countDistinct\`, \`first\`, \`last\`) is shown in its cell of every group row, and \`grandTotal: true\` adds a total row. \`sum\` and \`avg\` need a number or boolean column. Groups start collapsed; \`view.expansion: { default: "expanded" }\` opens them, and \`toggled\` lists at most ${count(limits.maxToggledGroups)} key paths that differ from the default. \`group: [{ column, orderBy: "aggregate", orderColumn, direction: "desc", limit: 10 }]\` keeps the first \`limit\` groups of a level in their order, a top ten (\`limit\` from 1 to ${count(limits.maxGroupLimit)}; \`limitScope: "parent"\` counts within each parent group, \`"level"\` over the whole level). A pivot shows all its groups: \`limit\` on a row or column of \`pivot\` is rejected.`,
    `Tree data: \`tree: { parentField }\` names the field that holds the \`rowId\` value of each row's parent (it needs \`rowId\`). Or \`tree: { pathField, pathDelimiter? }\` names a field that holds each row's own path as one string (\`"docs/api/grid.md"\`; the delimiter is \`"/"\` or 1–${limits.maxPathDelimiterLength} characters of your choice). While \`tree\` is set, \`group\` and \`grandTotal\` are not applied, and a column's \`aggregate\` is rolled up into every row that has children.`,
    `Pivot: \`pivot: { rows: [{ column }], columns: [{ column }], values: [{ column, aggregate }], rowTotals, grandTotal, maxColumns }\` turns the rows into a cross table: at most ${limits.maxPivotRows} row groups, ${limits.maxPivotColumns} pivot columns and ${limits.maxPivotValues} values, and \`maxColumns\` from 1 to ${count(limits.maxPivotGeneratedColumns)} (default 1,000) generated columns. All of them name columns of the document. The generated columns have the ids \`pivot:rows\`, \`pivot:<JSON array of keys>:<column>:<aggregate>\` (\`pivot:["Norway",2024]:amount:sum\`) and \`pivot:total:<column>:<aggregate>\`; \`sort\` may name them (\`sort: [{ column: "pivot:total:amount:sum", direction: "desc" }]\`), with or without a pivot set, and so may column order, widths, pins, hidden columns and ranges; filters may not. A generated id is at most ${count(limits.maxGeneratedIdLength)} characters long. \`pivot\` (or \`view.pivot\`) cannot be combined with \`group\`, \`tree\` or \`columnGroups\` (\`conflicting-properties\`).`,
    '`aggregates: { columnId: "avg", other: null }` chooses aggregates on top of the column definitions (`null`: none). It applies to group rows, the total row and tree roll-ups; a pivot takes its aggregates from `pivot.values`.',
    `Column groups: \`columnGroups: [{ id, header, children: ["columnId", { id, children: [...] }], collapsible, collapsedShows }]\` puts spanning header cells above the columns. Group ids are unique (\`duplicate-id\`); children name columns of the document or nested groups, at most ${limits.maxColumnGroupDepth} levels deep, ${limits.maxColumnGroups} groups and ${count(limits.maxColumnGroupEntries)} entries (groups, column ids and \`collapsedShows\` ids) in all. \`view.collapsedColumnGroups\` lists the ids of the groups that start collapsed.`,
    `Conditional formatting: \`conditional: [{ when, tone, bold }]\` on a column (at most ${limits.maxConditionalRules} rules; the first that matches applies). \`when\` is a filter on the cell's value; \`kind\` may be left out and is then the column's type: \`{ op: "gt", value: 100 }\`, \`{ op: "contains", value: "late" }\`, \`{ op: "equals", value: true }\`, \`{ op: "blank" }\`. \`tone\` is \`positive\`, \`negative\`, \`warning\`, \`info\` or \`muted\`; a rule needs a \`tone\`, \`bold: true\`, or both. With \`of: "otherColumnId"\` the numbers of \`when\` count in units of that column's value in the same row: \`{ when: { op: "gte", value: 0.2 }, of: "fare", tone: "positive" }\` on a tip column marks a tip of at least 0.2 times the fare; \`when\` must then be one number comparison (\`equals\`, \`notEquals\`, \`lt\`, \`lte\`, \`gt\`, \`gte\`, \`between\`) with a \`value\`. \`tooltip: true\` shows the full text of a truncated cell; \`flex\` (above 0, at most ${count(limits.maxFlex)}) lets a column share the width that is left over.`,
    `Master/detail: \`detail: { template: "keyValue", fields: ["email", { field: "vat", label: "VAT number" }] }\` gives every row a toggle that opens a read-only list of at most ${limits.maxDetailFields} of the row's fields, shown as text. \`height\` and \`maxHeight\` are ${limits.minDetailHeight}–${count(limits.maxDetailHeight)} CSS pixels. \`view.detailExpanded\` lists at most ${limits.maxDetailExpanded} row ids that start open. The nested grid form (\`field\`, \`columns\`, \`rowId\`) is not available in a document, and \`detail\` cannot be combined with \`tree\`.`,
    `Pinned rows: \`pinnedRows: { top: [...], bottom: [...] }\` keeps at most ${limits.maxPinnedRows} rows per band in view. An entry is the id of a row of \`data\` (needs \`rowId\`) or a row object of its own, such as a target or a total: \`{ region: "Total", amount: 69650 }\`. \`view.pinnedRows\` takes ids only.`,
    '`rowNumbers: true` adds a column with each row\'s position, `statusBar: true` a bar with row counts and the sum, average, minimum and maximum of the selected number cells (for selected date cells their count and the earliest and latest date), `emptyValues: "sql"` counts an empty string as a value in aggregates, and `autoColumns` (default `true`) generates the columns from the data while `columns` is empty. `rowDrag: true` adds drag handles: map `ae-grid-row-move` to an action to learn where a row was moved (`{ rowId, fromIndex, toIndex, beforeRowId }`); with `editMode: "request"` the grid does not move it itself.',
    "Only the host application can set `remote` (server-side rows need code in the page that answers the grid's row requests; that includes `detail.remote` and `detail.remoteCache`) and `messages` (the texts of the grid's own controls). A document that sets one is rejected (`unknown-property`), and the issue says why.",
    'Components of the page are not available to a document. A page can register its own cell editors, filter panels, header content, side bar panels, status bar items, menu item content and overlays and turn each kind on for a grid it created (`allowCustomEditors`, `allowCustomFilters` and the other `allowCustom...` properties). The renderer creates the grid of a document, so no page has turned them on for it, and a document cannot know which names a page registered. Rejected with that reason: `editor: { kind: "custom" }` (and `editor.name`, `editor.params`), `headerCell`, `filterPanel`, a filter `{ kind: "custom" }` (the built-in filter inside it is no way around: write that filter itself), a side bar panel `{ kind: "custom" }`, `content` on a menu item, and the properties `statusItems`, `overlays` and every `allowCustom...`.',
    `Cell ranges: \`cellSelection: "range"\` lets the user select rectangles of cells and copy them. \`ranges\` (at most ${limits.maxRanges}) preselects \`{ startRow, endRow?, startColumn, endColumn? }\` by view row index and column id. Copied text that a spreadsheet would read as a formula is always prefixed with an apostrophe: \`clipboardOptions.guardFormulas\` is on for agent documents and cannot be set to false.`,
    `Editing: \`editable: true\` on a column lets the user edit its cells; \`editor\` describes the control (\`kind\`: \`text\`, \`textarea\` with \`rows\` from 1 to ${limits.maxEditorRows}, \`number\`, \`date\`, \`boolean\`, \`select\` with at most ${limits.maxEditorOptions} \`options\`; \`min\`, \`max\`, \`step\`, \`maxLength\` up to ${count(limits.maxEditorTextLength)}, \`required\`, \`pattern\`, \`patternMessage\`). \`min\` and \`max\` are numbers, ISO dates for a date editor, or strings of digits for whole numbers beyond 2^53 (\`"9007199254740993"\`). \`readOnlyField\` names a boolean field that locks a row.`,
    'With `editMode: "request"` (the default) the grid writes nothing: map `ae-grid-cell-edit` and `ae-grid-paste` to actions and let the application decide. `editMode: "apply"` is allowed: the grid then writes accepted edits into its own copy of the document\'s inline `data`, never anywhere else, and still fires the events. The objects passed to the renderer and the validated document stay as they were; the application reads the current rows from the element\'s `data`.',
    `\`editor.pattern\` is a regular expression of at most ${limits.maxPatternLength} characters, used for text editors only. It is rejected (\`unsafe-pattern\`) when it is not valid in unicode mode (the \`u\` flag: escape only syntax characters, write every \`{\` and \`}\` that is not a quantifier as \`\\{\` and \`\\}\`) or could take long to match: no backreferences, lookbehinds or named groups, a lookahead only at the start, no repeated group whose passes can share characters (\`(a+)+\`, \`(a|ab)*\`; \`[a-z0-9]+(-[a-z0-9]+)*\` is fine), and no more than two open-ended repetitions (\`+\`, \`*\`, \`{2,}\`) that could trade characters with what follows them. A repetition that ends at a character it cannot match does not count, so \`\\w+@\\w+\\.\\w+\` and \`a*b*c*\` pass and \`a*a*a*b\` and \`.+@.+\\..+\` do not. Example: \`[A-Z]{2}-[0-9]{4}\`.`,
    '`view` replaces the whole view (sort, filters, quickFilter, columnOrder, columnWidths, pinned, hidden, group, expansion, grandTotal, pivot, aggregates, detailExpanded, pinnedRows, collapsedColumnGroups, pagination, charts, and selection and ranges when present). A separate `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates`, `pinnedRows`, `selectedRowIds` or `ranges` next to a `view` is applied after it and changes that one aspect. Only the same thing in both places is rejected (`conflicting-properties`): `view.sort` with `sort`, `view.filters` with `filters`, and so on for `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates`, `pinnedRows`, `view.selection` with `selectedRowIds`, `view.ranges` with `ranges` and `view.charts` with `charts`. A conflict is decided by the keys that are present, whatever their values.',
    'Event details delivered to actions are size-limited JSON copies (at most 5,000 values, 10,000 characters per string); an action whose detail was cut carries `detailTruncated: true`. A paste action lists each changed cell (`changes`) and each refused one (`rejected`); a paste of more than about 1,000 cells is cut at whole entries.',
    '`ae-grid-render` (fires while scrolling), `ae-grid-export-progress` (several times a second), `ae-grid-range-change` (once per cell a drag crosses) and `ae-grid-status-change` (on every change of the selection) cannot be mapped to actions, nor can `ae-grid-rows-request`, `ae-grid-filter-values-request` and `ae-grid-editor-options-request`, which only the page can answer, and `ae-grid-context-menu`, which fires before the menu opens (map `ae-grid-context-menu-action` instead). Nor can `ae-grid-page-change` (fires on every page turn and whenever a sort, filter or edit changes the page; the page is part of the view, so map `ae-grid-view-change`), the row drag events `ae-grid-row-drag-start`, `ae-grid-row-drop` and `ae-grid-row-drag-end` (they carry whole rows and are answered by code in the page), `ae-grid-rows-cancel`, the chart events `ae-grid-chart-change` and `ae-grid-chart-render` (a chart is computed again whenever the rows change), and `ae-grid-export-start`, which fires before an export so that page code can cancel it (map `ae-grid-export`, which reports the export that was made).',
    `More editors: \`richSelect\` is a searchable list of at most ${count(limits.maxRichOptions)} \`options\` (\`{ value, label, description, group, tone }\`), with \`allowCustom: true\` for free text; \`datetime\`, \`time\` (\`min\` and \`max\` as \`"HH:mm"\`) and \`checkbox\`; a number editor takes \`spinner: true\` and \`precision\` (0 to ${limits.maxPrecision} decimals). \`optionsFrom: { field, map }\` makes the choices of a \`select\` or \`richSelect\` depend on another field of the row: \`map\` has at most ${limits.maxOptionLists} lists of at most ${limits.maxEditorOptions} choices, keyed by the value of \`field\`. \`asyncOptions\` and \`multiple\` are not available: choices loaded on demand need code in the page, and a cell of a document holds one value.`,
    `Cell renderers: \`cell: { kind }\` on a column draws its values as \`text\`, \`link\`, \`badge\` (\`toneMap: { value: tone }\`, \`tone\`), \`progress\` (\`min\`, \`max\`), \`rating\` (\`max\` up to ${limits.maxRating}), \`boolean\`, \`image\`, \`sparkline\` (the cell holds numbers as text, \`"3,5,4,8"\`, of which the first 200 are drawn, evenly spaced; \`xKey\`, \`yKey\`, \`xAxis\` and \`timeZone\` are not available, because points with an x are lists in the cell and a cell of a document holds text; \`variant\`: \`line\`, \`bar\`, \`area\`, \`column\`; \`points: true\` or a list of \`first\`, \`last\`, \`min\`, \`max\`, \`negative\` marks those values; \`axis\` and \`tooltip\` are booleans) or \`button\` (\`label\`, \`action\`; a press fires \`ae-grid-cell-action\` with \`{ rowId, columnId, action }\`). \`kind: "custom"\` and \`allowCustomCells\` are not available: they run code registered in the page.`,
    `Links: a \`link\` cell points to the address in \`hrefField\` (default: the cell's own value) or to \`hrefTemplate\`, such as \`"https://shop.example/orders/{id}"\`, with row fields in braces. Addresses must be http, https or mailto (\`unsafe-url\` otherwise): a template starts with one of those schemes or as a relative address, written out before the first placeholder, and without a template every address in the rows is checked.`,
    `Images: an \`image\` cell shows only pictures carried by the document itself: every value of \`srcField\` (default: the cell's own value) is a \`data:image/png|jpeg|gif|webp|avif;base64,...\` URL of at most ${count(limits.maxCellTextLength)} characters, or empty. An address the page would have to fetch is rejected (\`unsafe-url\`), and so are an image column with a \`formula\`, an image address in an editable column, and an image column in a grid with \`rowDrop: true\` (a dropped row is not written by the document).`,
    `Calculated columns: \`formula\` on a column computes its values from other columns, such as \`"[price] * [qty]"\` or \`"IF([net] >= 1000, \\"large\\", \\"small\\")"\`. The language has numbers, text in double quotes, column ids in brackets, \`+ - * / % ^\`, comparisons, \`AND\`, \`OR\`, \`NOT\`, \`TRUE\`, \`FALSE\` and the functions ROUND, FLOOR, CEIL, ABS, MIN, MAX, IF, COALESCE, LEN, LOWER, UPPER, TRIM, CONCAT, LEFT, RIGHT, MID, YEAR, MONTH, DAY, DATEDIFF and ISBLANK; it is not a spreadsheet (no \`=\`, no \`A1\`, no SUM over rows: use \`aggregate\`). At most ${count(limits.maxFormulaLength)} characters, ${limits.maxFormulaParts} values, operators and calls, ${limits.maxFormulaColumns} calculated columns, ${limits.maxFormulaDepth} building on one another, no circles. Set \`type\` for a result that is not a number.`,
    `Calculated columns have a budget of work, counted in steps by the grid's own estimate: each value, column, operator and call of a formula is one step a row, plus one for every character it reads, joins or keeps (four for a character that \`UPPER\` or \`LOWER\` changes or a comparison reads, in text with characters beyond U+00FF; a hundred for a date function; sixteen for a cell of a text column). \`LEN\`, \`ISBLANK\` and \`COALESCE\` do not read the text they are given, \`IF\` reads its condition only, and \`LEFT\`, \`RIGHT\` and \`MID\` read the piece they take: with a count written as a number, as many characters as that count. All formulas of a document together take at most ${count(limits.maxFormulaWork)} steps over its rows, and one row of one column at most ${count(limits.maxFormulaRowWork)} (\`limit-exceeded\` otherwise). Arithmetic on 5,000 rows fits many times over; joining and re-reading long text does not. A document without \`data\` is measured for ${count(limits.maxInlineRows)} rows of text ${limits.assumedFormulaTextLength} characters long, so give number columns \`type: "number"\`.`,
    'A calculated column the grid cannot compute shows an error marker in its cells and is listed by `ae-grid-formula-issues` (`{ issues: [{ columnId, code, message }] }`). A validated document can still meet the code `too-expensive` (marker `#ERROR`): the grid holds its own, larger bounds against the rows it really has, so rows the application assigns, or long text a user types into a column a formula reads, can take a column over them. The column is then not computed; the others are.',
    `Advanced filter: \`advancedFilter: { op: "and" | "or", conditions: [...] }\`, where an entry is a condition \`{ column, kind, op, value, ... }\` (a column filter plus its column; no \`top\`, \`bottom\` or \`compound\`) or a group \`{ op: "and" | "or" | "not", conditions }\`. Groups nest ${limits.maxAdvancedDepth} levels and hold ${limits.maxAdvancedEntries - 1} entries in all. It applies together with the column filters; \`advancedFilterBar: true\` shows it as text above the grid. Set it as a property or in \`view\`, not both.`,
    `\`rowFilter: { ids, mode: "include" | "exclude" }\` keeps or leaves out rows by \`rowId\` value (at most ${count(limits.maxRowFilterIds)} ids). \`sideBar: true\` or \`{ panels: ["columns", "filters"], open, position }\` adds a tool panel; \`view.sideBar: { open }\` is its open panel. \`find: { query, matchCase, wholeCell, columns }\` highlights matches in the displayed text and reports them through \`ae-grid-find\`.`,
    `Cell menu: \`contextMenu: { items }\` replaces the grid's own right-click menu (\`false\` turns it off). An item is a built-in id (\`copy\`, \`copyWithHeaders\`, \`cut\`, \`paste\`, \`export\`, \`exportCsv\`, \`exportXlsx\`, \`exportPdf\`, \`editCell\`, \`clearCells\`, \`fillDown\`, \`fillRight\`, \`commitEdits\`, \`discardEdits\`, \`selectAll\`, the note, expand, pin, sort, filter and group items, with \`charting\` on \`chart\` and \`chartColumn\`, \`chartBar\`, \`chartLine\`, \`chartArea\`, \`chartPie\`, \`chartDonut\`, \`chartScatter\`, and \`separator\`), a custom item \`{ id, label, icon, disabled }\` or a submenu \`{ label, items }\`; at most ${limits.maxMenuItems} entries over ${limits.maxMenuDepth} levels. A custom item does nothing by itself: map \`ae-grid-context-menu-action\`, whose detail has the item's \`id\`, the row and the column.`,
    `Notes: \`notes: [{ rowId, columnId, text, author, time }]\` (at most ${count(limits.maxNotes)}, text up to ${count(limits.maxCellTextLength)} characters) marks cells; \`ae-grid-note-change\` reports a note the user wrote, changed or deleted. With \`editMode: "apply"\` the grid updates its notes itself; in request mode the application does.`,
    `Batch editing: \`editBatch: true\` stages edits instead of writing them; the built-in menu items \`commitEdits\` and \`discardEdits\` (or the application) end the batch, and \`ae-grid-edits-commit\` carries the staged cells. Use it with \`editMode: "apply"\`: an action detail holds about 1,250 edits, and with \`editMode: "request"\` the grid lets go of the batch when it is committed, so a larger batch would be lost. \`fillHandle: true\` lets the user drag a value over neighbouring cells (\`ae-grid-fill\`).`,
    `Pages: \`pagination: true\` shows the rows a page at a time (100 a page), or \`pagination: { pageSize, page, pageSizes, pager, keepGroups }\`: \`pageSize\` from 1 to ${count(limits.maxPageSize)} or \`"auto"\` (as many rows as fit), \`page\` counted from 1, \`pageSizes\` at most ${limits.maxPageSizes} sizes for the pager's list or \`false\` for none, \`pager: false\` hides the grid's own pager, \`keepGroups: true\` keeps a group and its rows on one page. The page on display is part of the view: \`view.pagination: { page, pageSize }\`. The grid reads it only while \`pagination\` is on, so a view with \`pagination\` in a document without \`pagination\` (or with \`pagination: false\`) is rejected (\`invalid-property\`). A view puts the grid on its own page, so next to \`view\` the page is written there and \`pagination.page\` is rejected (\`conflicting-properties\`). There are no \`page\`, \`pageSize\` or \`pageInfo\` properties and no \`view.page\`: they are rejected with a pointer to \`pagination\`.`,
    `Merged cells: \`rowSpan: true\` on a column merges consecutive rows with equal values into one cell; \`rowSpan: { by, within, blanks }\` reads another field (\`by\`), requires at most ${limits.maxRowSpanKeys} more fields to be equal (\`within\`) and merges empty cells too (\`blanks\`). \`colSpan: 2\` lets every cell of the column cover the next column as well (1 to ${count(limits.maxColSpan)}); \`colSpan: { field }\` reads the number from the row, and \`colSpan: { rules: [{ when, span, field }] }\` (at most ${limits.maxColSpanRules} rules) applies the first rule whose \`when\`, a condition like the one of \`conditional\`, matches. A cell covers rows or columns, never both: a column has \`rowSpan\` or \`colSpan\`, and one with both is rejected (\`conflicting-properties\`; \`rowSpan: false\` and \`colSpan: 1\` are off and do not count).`,
    `What merged cells cost: for every row the grid compares one value per column with \`rowSpan\` and one per \`within\` field, and tests every \`colSpan\` rule and \`field\` of all columns (a number above 1 counts as one). It spends at most ${count(limits.maxSpanWork)} such checks on the rows of one merged cell: up to ${limits.maxSpanWork / limits.maxRowSpanRun} checks a row a merged cell covers ${count(limits.maxRowSpanRun)} rows, up to ${limits.maxSpanWork / (limits.maxRowSpanRun / 2)} it covers ${count(limits.maxRowSpanRun / 2)}, and so on by halves; a longer run of equal values would be cut into several cells. A document is therefore rejected (\`limit-exceeded\`) when it has more rows than one merged cell would cover; when the application assigns the rows, when a row costs more than ${limits.maxSpanWork / limits.maxRowSpanRun} checks. The columns have at most ${count(limits.maxColSpanTests)} \`colSpan\` rules and fields in all (\`limit-exceeded\`), beyond which the grid would ignore the \`colSpan\` of the remaining columns. Only the columns the grid shows count: not a hidden column, nor one that a folded column group (\`view.collapsedColumnGroups\`) leaves out; with a \`pivot\` every column counts. A list in \`view.hidden\` replaces the columns' own \`hidden\`: the columns it names are hidden, and a column with \`hidden: true\` that it leaves out is shown and counts; without the list, \`hidden: true\` hides a column.`,
    `Charts: \`charts: [{ id, type, category, series, aggregate, stack, order, maxCategories, title, placement, legend, labels, table, patterns, hiddenSeries, rows, live, axis, filterByCategory }]\` (at most ${limits.maxCharts}) draws charts of the rows next to the grid; \`charting: true\` also lets the user create and change charts. Every chart needs an \`id\` (1 to ${limits.maxChartIdLength} characters, unique). \`type\` is \`column\`, \`bar\`, \`line\`, \`area\`, \`pie\`, \`donut\` or \`scatter\`; \`category\` names the column whose values are the categories; \`series\` names at most ${limits.maxChartSeries} number columns (any column with \`aggregate: "count"\`), each once. \`aggregate\` (\`sum\`, \`avg\`, \`min\`, \`max\`, \`count\`, \`none\`) combines the rows of a category, \`stack\` is \`none\`, \`stacked\` or \`percent\`, \`order\` is \`data\`, \`category\`, \`value\` or \`valueAsc\`, \`placement\` is \`below\`, \`side\` or \`dialog\`, \`rows: { start, end }\` charts a part of the view rows. A scatter chart reads x from a number or date \`category\`, or from its first series. \`source: "pivot"\` charts the pivot on display: its \`series\` are generated \`pivot:\` column ids, or left out for the totals; it needs a pivot with \`rows\` and \`values\` in the document (\`pivot\` or \`view.pivot\`), without which there is nothing to chart, and is rejected otherwise (\`invalid-property\`).`,
    'A chart is rejected when the grid would draw something else than it says. A `pie` or `donut` draws one series: name one (more than one that `hiddenSeries` does not list is `invalid-property`; so is a pie of the pivot that names none while the pivot has several values or any `columns`). `axis: "time"` puts the dates of a date column on a time scale: it needs `type` `column`, `line` or `area` and a `category` that names a column with `type: "date"`; a `scatter` chart over a date column has calendar ticks without it. `filterByCategory: true` lets a click on a value (or Enter on it) filter the grid to that category, reported by `ae-grid-filter` with `source: "user"`; it needs a `category` and is not for `scatter`, `aggregate: "none"`, `rows` or `source: "pivot"`. Keys that do not go together are `conflicting-properties`.',
    `A chart draws one value per series and category: \`series\` times \`maxCategories\` (1 to ${count(limits.maxChartCategories)}, ${limits.defaultChartCategories} when left out) is at most ${count(limits.maxChartMarks)} for one chart, where the grid would otherwise cut the categories (\`limit-exceeded\`). A chart of more than 250 values is drawn as one line or shape per series without value labels, and its table (\`table: true\`) is shown a page at a time. The charts are part of the view (\`view.charts\`); a chart the user creates or changes is reported by \`ae-grid-view-change\`.`,
    '`rowDrop: true` lets the user drop rows on the grid that are dragged from another grid of the page (with `rowDrag: true` there); with `editMode: "apply"` the grid adds copies of them to its own copy of `data`. With `fillHandle`, a double click on the handle fills down to the end of the data beside the selection; `fillDoubleClick: false` turns that off. `clipboardOptions.notes` and `clipboardOptions.spans` choose whether copied cells carry their notes and merged cells.',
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
    advancedFilter: { ...advancedFilter, type: ['object', 'null'] },
    aggregates,
    cellSelection: { enum: ['range', 'none'] },
    charts,
    contextMenu,
    find,
    notes,
    rowFilter,
    sideBar,
    clipboardOptions,
    columnGroups,
    columns: {
      type: 'array',
      maxItems: limits.maxColumns,
      'x-maxValues': limits.maxColumnValues,
      items: column,
    },
    data,
    detail,
    editMode: { enum: ['request', 'apply'] },
    filters,
    grandTotal: boolean,
    group,
    headerHeight: size,
    locale: { type: 'string', maxLength: 35, 'x-intl': 'locale' },
    pagination,
    pinnedRows,
    // A switch; listed so that `columnRules.outsideRows` can name it.
    rowDrop: boolean,
    pivot: { ...pivot, type: ['object', 'null'] },
    quickFilter,
    ranges,
    readOnlyField: { ...fieldName, minLength: 0 },
    rowHeight: size,
    autoHeightMaxRows: { type: 'integer', minimum: 1, maximum: limits.maxAutoHeightRows },
    rowId: { ...fieldName, minLength: 0 },
    selectedRowIds: rowIds,
    sort,
    tree,
    view,
  },

  /**
   * The renderer assigns properties in catalog order and these last, in this order. A view
   * needs the columns and the data it refers to, and it replaces the whole view, so it comes
   * first and every separate property that changes one aspect of the view follows it: a
   * document with `view: { filters }` and `sort` gets both, whatever the order of its keys.
   * A pivot precedes the sort that may name its generated columns. Pinned rows follow the
   * view because a view without `pinnedRows` unpins the rows that were pinned by id; a
   * selection needs `rowId`, `selectionMode` and the rows, and ranges need columns and rows.
   */
  assignLast: [
    'view',
    'aggregates',
    'filters',
    'advancedFilter',
    'rowFilter',
    'grandTotal',
    'group',
    'pivot',
    'quickFilter',
    'sort',
    'pinnedRows',
    'selectedRowIds',
    'ranges',
    // Notes name rows and columns; a find runs over the view the properties above describe.
    'notes',
    'find',
    // A view without `charts` removes the charts, and a pivot chart needs the pivot.
    'charts',
  ],

  /**
   * The same thing set in two places: a key of `view` and the separate property for it. One
   * would silently win, so a document sets one or the other. A `view` that does not carry the
   * key is no conflict: the separate property is assigned after it.
   */
  conflicts: [
    { property: 'view', key: 'sort', with: ['sort'] },
    { property: 'view', key: 'filters', with: ['filters'] },
    { property: 'view', key: 'quickFilter', with: ['quickFilter'] },
    { property: 'view', key: 'group', with: ['group'] },
    { property: 'view', key: 'grandTotal', with: ['grandTotal'] },
    { property: 'view', key: 'pivot', with: ['pivot'] },
    { property: 'view', key: 'aggregates', with: ['aggregates'] },
    { property: 'view', key: 'selection', with: ['selectedRowIds'] },
    { property: 'view', key: 'ranges', with: ['ranges'] },
    { property: 'view', key: 'pinnedRows', with: ['pinnedRows'] },
    { property: 'view', key: 'advancedFilter', with: ['advancedFilter'] },
    { property: 'view', key: 'charts', with: ['charts'] },
    // `pagination` is the setting and `view.pagination` the page on display: both may be set.
    // A view is assigned after the setting and puts the grid on its own page (the first one
    // when it names none), so a page written in the setting would be lost next to a view.
    {
      property: 'pagination',
      key: 'page',
      with: ['view'],
      reason:
        'a view sets the page on display: next to `view`, write the page as `view.pagination.page`',
    },
    // A pivot is shown instead of groups, a tree or column groups: the grid keeps those and
    // does not apply them, so a document that sets both asks for something it will not get.
    {
      property: 'pivot',
      with: ['group', 'tree', 'columnGroups'],
      reason: 'a pivot is shown instead of groups, a tree or column groups',
    },
    {
      property: 'view',
      key: 'pivot',
      with: ['group', 'tree', 'columnGroups'],
      reason: 'a pivot is shown instead of groups, a tree or column groups',
    },
    {
      property: 'view',
      key: 'group',
      with: ['pivot'],
      reason: 'a pivot is shown instead of groups',
    },
    // The grid can show a detail on tree rows; documents are kept to one way of opening a row.
    {
      property: 'detail',
      with: ['tree'],
      reason: 'a row opens either its children or its detail in a document',
    },
  ],

  /**
   * What the grid ignores, or draws as nothing, unless something else is set: it would do so
   * without a word, so a document that writes one without the other is refused.
   */
  requires: [
    {
      property: 'view',
      key: 'pagination',
      needs: [[['pagination']]],
      reason:
        'the page of a view is read only while the grid shows pages. Add `pagination: true` (or its settings), or leave "pagination" out of the view.',
    },
    // A chart of the pivot has one category per row group and one series per value: the grid
    // shows "No rows to chart" or "No number column to chart" for a pivot without either.
    ...[{ property: 'charts' }, { property: 'view', key: 'charts' }].map((place) => ({
      ...place,
      where: { source: 'pivot' },
      needs: [['pivot'], ['view', 'pivot']].map((pivot) => [
        [...pivot, 'rows'],
        [...pivot, 'values'],
      ]),
      reason:
        'a chart with this source draws the pivot on display, one category for each of its row groups and one series for each of its values, and stays empty without them. Set `pivot: { rows, values }` (or `view.pivot`), or chart the rows by leaving "source" out.',
    })),
  ],

  /**
   * Properties only the host application may set, with the reason the validator gives when a
   * document tries. They need code in the page, or belong to the application.
   */
  hostOnly: {
    remote:
      "Server-side rows need code in the page that answers the grid's row requests; a document is data and inlines its rows in `data`. To show rows a page at a time, set `pagination` (it is not a key of `remote`).",
    messages:
      "The texts of the grid's own controls and announcements belong to the application, not to a model.",
    allowCustomCells:
      'It lets columns run cell renderers registered in code; a document is data and has the built-in cell kinds.',
    // The switches of the page's own components: only the page turns them on, for a grid it
    // made itself, so that a document can never have its `params` handed to page code.
    allowCustomEditors:
      'It lets columns run cell editors registered in code; a document is data and has the built-in editors.',
    allowCustomFilters:
      'It lets columns show filter panels registered in code; a document is data and has the built-in filters.',
    allowCustomHeaders:
      'It lets columns show header content registered in code; a document is data and has the header text.',
    allowCustomToolPanels:
      'It lets the side bar show panels registered in code; a document is data and has the columns and filters panels.',
    allowCustomStatusItems:
      'It lets the status bar show items registered in code; a document is data and has the status bar itself (`statusBar`).',
    allowCustomMenuItems:
      'It lets menu items show content registered in code; a document is data and gives its items a label and an icon.',
    allowCustomOverlays:
      "It lets overlays registered in code replace the grid's loading and empty states; a document is data.",
    statusItems: `Every entry names a status bar item registered in code. ${pageComponent}`,
    overlays: `Each names an overlay registered in code. ${pageComponent}`,
  },

  /**
   * Names a document may try as properties that are not properties of the element, with what
   * to say: names of an earlier draft, and what only code in the page can call or pass.
   */
  notProperties: {
    page: pagedBy,
    pageSize: pagedBy,
    pageInfo: `The grid reports the page on display; a document cannot set it. ${pagedBy}`,
    ...Object.fromEntries(
      [
        'registerCellRenderer',
        'registerCellEditor',
        'registerFilter',
        'registerHeader',
        'registerToolPanel',
        'registerStatusItem',
        'registerMenuItem',
        'registerOverlay',
      ].map((name) => [
        name,
        'Components are registered by code in the page (a static method of the element class); a document is data and uses the built-in cells, editors, filters, headers, panels and menu items.',
      ]),
    ),
    signal:
      'An option of the export methods that holds an `AbortSignal`, which is not data; only code in the page calls those methods.',
    downloadFileName:
      'An option of the export methods that makes the browser save a file; only code in the page calls those methods. A user can export from the cell menu.',
    // Options of `exportPdf()`. No property, view key, menu item or clipboard option carries
    // them (`scripts/agent-artifacts.test.mjs` walks the schemas for these names).
    font: exportOption('the bytes of a font file, which are not data a document can carry'),
    boldFont: exportOption('the bytes of a font file, which are not data a document can carry'),
    maxPages: exportOption('the most pages a PDF may have (2,000 unless the page says otherwise)'),
    tagged: exportOption('whether the PDF is tagged for assistive technology'),
    // Keys of one object of a grid that are keys of nothing else in it. The object itself
    // gives the reason (`x-refusedKeys`); these say it where a document wrote the key instead.
    headerCell: `A key of a column and of a column group. ${notExposed.AeGridColumn.headerCell}`,
    filterPanel: `A key of a column. ${notExposed.AeGridColumn.filterPanel}`,
    asyncOptions: `A key of the editor of a column. ${notExposed.AeGridEditor.asyncOptions}`,
    remoteCache: `A key of \`detail\`, for details loaded by the page. ${notExposed.AeGridDetail.remote}`,
    ...sparklineXElsewhere,
  },

  /**
   * What holds between the columns and the rows (`packages/agent/src/column-rules.ts`).
   * Formulas: readable, naming columns of the document, without a circle, within the grid's
   * limits. Addresses: a link resolves to http, https or mailto, and an image is a `data:image`
   * URL carried by the document, in `data` and in pinned row objects alike; an image column is
   * not calculated and its address is not editable, so nothing a document says can make the
   * page fetch an address.
   */
  columnRules: {
    columns: 'columns',
    rows: ['data'],
    // `view.pinnedRows` holds row ids only, so the property is the one place with row objects.
    rowObjects: { pinnedRows: ['top', 'bottom'] },
    formulas: {
      key: 'formula',
      maxColumns: limits.maxFormulaColumns,
      maxDepth: limits.maxFormulaDepth,
      maxWork: limits.maxFormulaWork,
      maxRowWork: limits.maxFormulaRowWork,
      // Without inline rows the application assigns them: as many as a document may carry.
      assumedRows: limits.maxInlineRows,
      assumedTextLength: limits.assumedFormulaTextLength,
    },
    addresses: [
      {
        property: 'cell',
        kind: 'link',
        field: 'hrefField',
        template: 'hrefTemplate',
        accepts: 'link',
      },
      { property: 'cell', kind: 'image', field: 'srcField', accepts: 'inline-image' },
    ],
    // Rows a user drops on the grid are written by nobody the document knows: a script or
    // another window can supply them. With `editMode: "apply"` the grid copies them into its
    // data whole, so the source field of an image column could then hold a remote address.
    outsideRows: ['rowDrop'],
    // To find the end of a merged cell the grid compares the rows around it and tests the
    // `colSpan` rules of each. It bounds that work itself by letting a merged cell cover fewer
    // rows (`MAX_SPAN_WORK`) and by ignoring `colSpan` beyond `MAX_COL_SPAN_TESTS`: either
    // way a document would not get the cells it wrote, so the validator refuses it where the
    // grid would cut. `MAX_ROW_SPAN_READS` cannot be reached within the column limit.
    spans: {
      rowKey: 'rowSpan',
      columnKey: 'colSpan',
      rulesKey: 'rules',
      fieldKey: 'field',
      withinKey: 'within',
      maxRun: limits.maxRowSpanRun,
      maxWork: limits.maxSpanWork,
      maxTests: limits.maxColSpanTests,
      // The grid reads the columns of its layout: not the hidden ones, nor those a folded
      // column group leaves out. In pivot mode it lays out generated columns and `view.hidden`
      // names those, so there every column of the document counts.
      shown: {
        hiddenKey: 'hidden',
        viewKey: 'view',
        viewHiddenKey: 'hidden',
        orderKey: 'columnOrder',
        groupsKey: 'columnGroups',
        childrenKey: 'children',
        foldableKey: 'collapsible',
        showsKey: 'collapsedShows',
        foldedKey: 'collapsedColumnGroups',
        everyColumnWhen: [['pivot'], ['view', 'pivot']],
      },
    },
    charts: {
      lists: [['charts'], ['view', 'charts']],
      maxMarks: limits.maxChartMarks,
      defaultCategories: limits.defaultChartCategories,
      assumedPivotSeries: limits.maxPivotValues,
      generatedPrefix: generatedColumnIdPrefixes[0],
    },
  },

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
  nonActionEvents: [
    'ae-grid-render',
    'ae-grid-export-progress',
    'ae-grid-range-change',
    // Fires on every change of the row or cell selection.
    'ae-grid-status-change',
    // Requests of server-side rows (`remote`, host-only): only code in the page can answer them.
    'ae-grid-rows-request',
    'ae-grid-filter-values-request',
    // The third-wave events that can be actions, each because a document can cause it and an
    // application has something to do with it:
    // - ae-grid-context-menu-action: the only way a custom menu item does anything;
    // - ae-grid-cell-action: the only way a `button` cell does anything;
    // - ae-grid-note-change: in request mode the application stores the note;
    // - ae-grid-edits-commit: the staged cells of a batch, for the application to save;
    // - ae-grid-pending-change: once per staged or discarded edit (a user gesture), so that
    //   the application can show that there is something to save;
    // - ae-grid-fill: in request mode the application writes the filled cells;
    // - ae-grid-find: once per search, with the number of matches;
    // - ae-grid-aggregate-change: a choice the user made in the side bar, like a sort;
    // - ae-grid-formula-issues: once per change of the formulas, so that a model can be told
    //   which of its formulas the grid could not compute (a column over big integers, or one
    //   that rows assigned by the application take over the grid's bounds: `too-expensive`).
    // Asks the page for the choices of an editor (`editor.asyncOptions`, not in documents).
    'ae-grid-editor-options-request',
    // Fires before the menu opens, to be canceled, which an action cannot do. What the user
    // chose in the menu is `ae-grid-context-menu-action`.
    'ae-grid-context-menu',
    // Fourth wave.
    // While `pagination` is on: fires on every page turn and whenever a sort, a filter or an
    // edit changes what the page holds. The page a user left the grid on is in the view
    // (`ae-grid-view-change`, which is offered).
    'ae-grid-page-change',
    // Rows dragged out of the grid or dropped on it. They are canceled or answered by code in
    // the page, their details carry whole rows (up to 5,000), and `ae-grid-row-drop` holds
    // the element the rows came from, which is not JSON.
    'ae-grid-row-drag-start',
    'ae-grid-row-drop',
    'ae-grid-row-drag-end',
    // The grid stopped waiting for server-side rows (`remote`, host-only).
    'ae-grid-rows-cancel',
    // A chart is computed again whenever the rows change: once per edit, sort or filter.
    // `ae-grid-chart-change` carries the whole list of charts on every change of a setting,
    // which the view already reports (`ae-grid-view-change` with reason "charts").
    'ae-grid-chart-change',
    'ae-grid-chart-render',
    // Fires before an export reads its rows, to be canceled, which an action cannot do. The
    // export that was made is `ae-grid-export` (offered), with its format and row count.
    'ae-grid-export-start',
  ],

  /** Keys of the public JSON types a document may not write, with reasons: defined above. */
  notExposed,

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
        pagination: { pageSize: 25, pageSizes: [25, 50, 100] },
        charts: [
          {
            id: 'amount-by-region',
            type: 'bar',
            category: 'region',
            series: ['amount'],
            title: 'Amount by region',
            order: 'value',
          },
        ],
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
