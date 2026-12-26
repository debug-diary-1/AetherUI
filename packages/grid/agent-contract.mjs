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
};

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
 * lookarounds and named groups.
 *
 * `min` and `max` are numbers, or text: an ISO date for a date editor, a string of digits for a
 * whole number beyond 2^53 (`"9007199254740993"`). JSON has no BigInt, so a document writes
 * the digits. `rows` is the height of the `textarea` editor in lines.
 */
const editor = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { enum: ['text', 'textarea', 'number', 'date', 'boolean', 'select'] },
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
 * Like `of` below, the two operators are described from the grid's documentation: they were
 * added on a branch that is merged after this one.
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
const filter = oneOfKind(textFilter, numberFilter, dateFilter, setFilter, compoundFilter);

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
      tone: { enum: ['positive', 'negative', 'warning', 'info', 'muted'] },
      bold: boolean,
    },
    dependentSchemas: { of: { properties: { when: relativeWhen } } },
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
  propertyNames: { maxLength: limits.maxNameLength, 'x-ref': 'column' },
});
/** An object whose keys are ids of columns on display (see `shownColumnId`). */
const keyedByShownColumn = (value) => ({
  ...keyed(value),
  propertyNames: {
    maxLength: limits.maxNameLength,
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

const columnGroupId = { type: 'string', minLength: 1, maxLength: limits.maxNameLength };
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

const view = {
  type: 'object',
  additionalProperties: false,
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
};

/**
 * Keys described here before the type in `src/types.ts` of this checkout has them, with the
 * reason. The comparison of keys skips them. An entry is removed once the type has the key.
 */
export const aheadOfTypes = {
  AeGridConditionalRule: {
    of: 'Added to the grid on a branch that is merged after this one; described from its documentation.',
  },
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
];

const count = (value) => value.toLocaleString('en-US');

export default {
  tagName: 'ae-grid',
  limits,

  /** Guidance for models, copied into the catalog and `llms-full.txt`. */
  notes: [
    'Register the element in the host page with `import "@aetherui-kit/grid/define"`; `@aetherui-kit/agent` does not load it.',
    'Always set `ariaLabel`: a grid needs an accessible name.',
    "Every column needs a unique `id` (a repeated id is rejected as `duplicate-id`). Ids that start with `ae-grid:` or `pivot:` belong to the grid and are rejected (`reserved-id`). `field` (default: the id) names the key read from each row. When the document has `columns`, every column id used in `sort`, `filters`, `group`, `ranges`, `aggregates`, `pivot`, `columnGroups` and `view` (`sort`, `filters`, `columnOrder`, `columnWidths`, `pinned`, `hidden`, `group`, `ranges`, `aggregates`, `pivot`) must be one of them (`unknown-reference`). The one exception: `sort`, `ranges` and the view's `columnOrder`, `columnWidths`, `pinned` and `hidden` may also name a column a pivot generates (an id that starts with `pivot:`).",
    `Inline at most ${count(limits.maxColumns)} columns, ${count(limits.maxInlineRows)} rows and ${count(limits.maxCells)} cell values. For more rows, the host application assigns \`data\` itself.`,
    `Cell values are strings (at most ${count(limits.maxCellTextLength)} characters), numbers, booleans or null: no nested objects, arrays, HTML or functions. Text is always rendered as text.`,
    `Column widths are ${limits.minColumnWidth}–${limits.maxColumnWidth} CSS pixels; \`rowHeight\` and \`headerHeight\` are ${limits.minRowHeight}–${limits.maxRowHeight}.`,
    `At most ${limits.maxSortKeys} sort keys for the columns of the data and ${limits.maxSortKeys} for the generated columns of a pivot (\`sort\` is one list for both; the entries of the side that is not shown wait until it is), one filter per column, and ${count(limits.maxSetFilterValues)} values in a set filter. Filter text is at most ${count(limits.maxFilterTextLength)} characters. Filter kinds are \`text\`, \`number\`, \`date\`, \`set\` and \`compound\`; \`{ kind: "invalid" }\` is what the grid reports for a filter it could not read and is rejected in a document.`,
    `Two conditions on one column: \`{ kind: "compound", join: "and" | "or", conditions: [c1, c2] }\`, where each condition is a \`text\`, \`number\` or \`date\` filter with its \`kind\`. At most ${limits.maxFilterConditions} conditions; both must be of the same kind, or no rows match.`,
    `A number filter's \`value\` and \`valueTo\` are numbers, or decimal strings of at most ${limits.maxNumberTextLength} characters for integers beyond 2^53 (\`"1234567890123456789"\`). Every operator except \`blank\` and \`notBlank\` needs \`value\`, and \`between\` needs \`valueTo\` too: a filter without its operand shows no rows. \`{ kind: "number", op: "top", value: 10 }\` keeps the rows with the 10 largest values of the column and \`"bottom"\` the 10 smallest, among the rows that pass every other filter and the quick filter; rows that tie with the last value kept are kept too, and rows without a value never are. There \`value\` is a whole number from 1 to ${limits.maxRankCount.toLocaleString('en-US')}. \`top\` and \`bottom\` are not available inside a \`compound\` filter or in \`conditional[].when\`.`,
    'Unknown keys are rejected, as are the keys `__proto__`, `constructor` and `prototype` and field names (`field`, `rowId`, `readOnlyField`, `tree.parentField`, `tree.pathField`, `detail.fields`) that contain them.',
    'Formatting is data: `format: { kind: "currency", currency: "USD" }`, `{ kind: "number" }`, `{ kind: "percent" }`, `{ kind: "date" }` or `{ kind: "boolean" }`. `locale` must be a valid language tag (`en-US`, not `en_US`), `currency` a valid currency code and `timeZone` a time zone the runtime knows; anything else is rejected instead of falling back.',
    `Grouping: \`group: [{ column }]\` (at most ${limits.maxGroupLevels} levels) groups rows by the column's values; a column's \`aggregate\` (\`sum\`, \`avg\`, \`min\`, \`max\`, \`count\`, \`countDistinct\`, \`first\`, \`last\`) is shown in its cell of every group row, and \`grandTotal: true\` adds a total row. \`sum\` and \`avg\` need a number or boolean column. Groups start collapsed; \`view.expansion: { default: "expanded" }\` opens them, and \`toggled\` lists at most ${count(limits.maxToggledGroups)} key paths that differ from the default.`,
    `Tree data: \`tree: { parentField }\` names the field that holds the \`rowId\` value of each row's parent (it needs \`rowId\`). Or \`tree: { pathField, pathDelimiter? }\` names a field that holds each row's own path as one string (\`"docs/api/grid.md"\`; the delimiter is \`"/"\` or 1–${limits.maxPathDelimiterLength} characters of your choice). While \`tree\` is set, \`group\` and \`grandTotal\` are not applied, and a column's \`aggregate\` is rolled up into every row that has children.`,
    `Pivot: \`pivot: { rows: [{ column }], columns: [{ column }], values: [{ column, aggregate }], rowTotals, grandTotal, maxColumns }\` turns the rows into a cross table: at most ${limits.maxPivotRows} row groups, ${limits.maxPivotColumns} pivot columns and ${limits.maxPivotValues} values, and \`maxColumns\` from 1 to ${count(limits.maxPivotGeneratedColumns)} (default 1,000) generated columns. All of them name columns of the document. The generated columns have the ids \`pivot:rows\`, \`pivot:<JSON array of keys>:<column>:<aggregate>\` (\`pivot:["Norway",2024]:amount:sum\`) and \`pivot:total:<column>:<aggregate>\`; \`sort\` may name them (\`sort: [{ column: "pivot:total:amount:sum", direction: "desc" }]\`), with or without a pivot set, and so may column order, widths, pins, hidden columns and ranges; filters may not. A generated id is at most ${count(limits.maxGeneratedIdLength)} characters long. \`pivot\` (or \`view.pivot\`) cannot be combined with \`group\`, \`tree\` or \`columnGroups\` (\`conflicting-properties\`).`,
    '`aggregates: { columnId: "avg", other: null }` chooses aggregates on top of the column definitions (`null`: none). It applies to group rows, the total row and tree roll-ups; a pivot takes its aggregates from `pivot.values`.',
    `Column groups: \`columnGroups: [{ id, header, children: ["columnId", { id, children: [...] }], collapsible, collapsedShows }]\` puts spanning header cells above the columns. Group ids are unique (\`duplicate-id\`); children name columns of the document or nested groups, at most ${limits.maxColumnGroupDepth} levels deep, ${limits.maxColumnGroups} groups and ${count(limits.maxColumnGroupEntries)} entries (groups, column ids and \`collapsedShows\` ids) in all. \`view.collapsedColumnGroups\` lists the ids of the groups that start collapsed.`,
    `Conditional formatting: \`conditional: [{ when, tone, bold }]\` on a column (at most ${limits.maxConditionalRules} rules; the first that matches applies). \`when\` is a filter on the cell's value; \`kind\` may be left out and is then the column's type: \`{ op: "gt", value: 100 }\`, \`{ op: "contains", value: "late" }\`, \`{ op: "equals", value: true }\`, \`{ op: "blank" }\`. \`tone\` is \`positive\`, \`negative\`, \`warning\`, \`info\` or \`muted\`; a rule needs a \`tone\`, \`bold: true\`, or both. With \`of: "otherColumnId"\` the numbers of \`when\` count in units of that column's value in the same row: \`{ when: { op: "gte", value: 0.2 }, of: "fare", tone: "positive" }\` on a tip column marks a tip of at least 0.2 times the fare; \`when\` must then be one number comparison (\`equals\`, \`notEquals\`, \`lt\`, \`lte\`, \`gt\`, \`gte\`, \`between\`) with a \`value\`. \`tooltip: true\` shows the full text of a truncated cell; \`flex\` (above 0, at most ${count(limits.maxFlex)}) lets a column share the width that is left over.`,
    `Master/detail: \`detail: { template: "keyValue", fields: ["email", { field: "vat", label: "VAT number" }] }\` gives every row a toggle that opens a read-only list of at most ${limits.maxDetailFields} of the row's fields, shown as text. \`height\` and \`maxHeight\` are ${limits.minDetailHeight}–${count(limits.maxDetailHeight)} CSS pixels. \`view.detailExpanded\` lists at most ${limits.maxDetailExpanded} row ids that start open. The nested grid form (\`field\`, \`columns\`, \`rowId\`) is not available in a document, and \`detail\` cannot be combined with \`tree\`.`,
    `Pinned rows: \`pinnedRows: { top: [...], bottom: [...] }\` keeps at most ${limits.maxPinnedRows} rows per band in view. An entry is the id of a row of \`data\` (needs \`rowId\`) or a row object of its own, such as a target or a total: \`{ region: "Total", amount: 69650 }\`. \`view.pinnedRows\` takes ids only.`,
    '`rowNumbers: true` adds a column with each row\'s position, `statusBar: true` a bar with row counts and the sum, average, minimum and maximum of the selected cells, `emptyValues: "sql"` counts an empty string as a value in aggregates, and `autoColumns` (default `true`) generates the columns from the data while `columns` is empty. `rowDrag: true` adds drag handles: map `ae-grid-row-move` to an action to learn where a row was moved (`{ rowId, fromIndex, toIndex, beforeRowId }`); with `editMode: "request"` the grid does not move it itself.',
    "Only the host application can set `remote` (server-side rows need code in the page that answers the grid's row requests) and `messages` (the texts of the grid's own controls). A document that sets one is rejected (`unknown-property`).",
    `Cell ranges: \`cellSelection: "range"\` lets the user select rectangles of cells and copy them. \`ranges\` (at most ${limits.maxRanges}) preselects \`{ startRow, endRow?, startColumn, endColumn? }\` by view row index and column id. Copied text that a spreadsheet would read as a formula is always prefixed with an apostrophe: \`clipboardOptions.guardFormulas\` is on for agent documents and cannot be set to false.`,
    `Editing: \`editable: true\` on a column lets the user edit its cells; \`editor\` describes the control (\`kind\`: \`text\`, \`textarea\` with \`rows\` from 1 to ${limits.maxEditorRows}, \`number\`, \`date\`, \`boolean\`, \`select\` with at most ${limits.maxEditorOptions} \`options\`; \`min\`, \`max\`, \`step\`, \`maxLength\` up to ${count(limits.maxEditorTextLength)}, \`required\`, \`pattern\`, \`patternMessage\`). \`min\` and \`max\` are numbers, ISO dates for a date editor, or strings of digits for whole numbers beyond 2^53 (\`"9007199254740993"\`). \`readOnlyField\` names a boolean field that locks a row.`,
    'With `editMode: "request"` (the default) the grid writes nothing: map `ae-grid-cell-edit` and `ae-grid-paste` to actions and let the application decide. `editMode: "apply"` is allowed: the grid then writes accepted edits into its own copy of the document\'s inline `data`, never anywhere else, and still fires the events. The objects passed to the renderer and the validated document stay as they were; the application reads the current rows from the element\'s `data`.',
    `\`editor.pattern\` is a regular expression of at most ${limits.maxPatternLength} characters, used for text editors only. It is rejected (\`unsafe-pattern\`) when it is not valid in unicode mode (the \`u\` flag: escape only syntax characters, write every \`{\` and \`}\` that is not a quantifier as \`\\{\` and \`\\}\`) or could take long to match: no backreferences, lookarounds or named groups, no repeated group that contains a repetition or an alternation (\`(a+)+\`, \`(a|ab)*\`), and no more than two open-ended repetitions (\`+\`, \`*\`, \`{2,}\`) that could trade characters with what follows them. A repetition that ends at a character it cannot match does not count, so \`\\w+@\\w+\\.\\w+\` and \`a*b*c*\` pass and \`a*a*a*b\` and \`.+@.+\\..+\` do not; four open-ended repetitions never pass. Example: \`[A-Z]{2}-[0-9]{4}\`.`,
    '`view` replaces the whole view (sort, filters, quickFilter, columnOrder, columnWidths, pinned, hidden, group, expansion, grandTotal, pivot, aggregates, detailExpanded, pinnedRows, collapsedColumnGroups, and selection and ranges when present). A separate `sort`, `filters`, `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates`, `pinnedRows`, `selectedRowIds` or `ranges` next to a `view` is applied after it and changes that one aspect. Only the same thing in both places is rejected (`conflicting-properties`): `view.sort` with `sort`, `view.filters` with `filters`, and so on for `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates`, `pinnedRows`, `view.selection` with `selectedRowIds` and `view.ranges` with `ranges`. A conflict is decided by the keys that are present, whatever their values.',
    'Event details delivered to actions are size-limited JSON copies (at most 5,000 values, 10,000 characters per string); an action whose detail was cut carries `detailTruncated: true`. A paste action lists each changed cell (`changes`) and each refused one (`rejected`); a paste of more than about 1,000 cells is cut at whole entries.',
    '`ae-grid-render` (fires while scrolling), `ae-grid-export-progress` (several times a second), `ae-grid-range-change` (once per cell a drag crosses) and `ae-grid-status-change` (on every change of the selection) cannot be mapped to actions, nor can `ae-grid-rows-request` and `ae-grid-filter-values-request`, which only the page can answer.',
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
    aggregates,
    cellSelection: { enum: ['range', 'none'] },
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
    pinnedRows,
    pivot: { ...pivot, type: ['object', 'null'] },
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
    'grandTotal',
    'group',
    'pivot',
    'quickFilter',
    'sort',
    'pinnedRows',
    'selectedRowIds',
    'ranges',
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
   * Properties only the host application may set, with the reason the validator gives when a
   * document tries. They need code in the page, or belong to the application.
   */
  hostOnly: {
    remote:
      "Server-side rows need code in the page that answers the grid's row requests; a document is data and inlines its rows in `data`.",
    messages:
      "The texts of the grid's own controls and announcements belong to the application, not to a model.",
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
  ],

  /**
   * Keys of the public JSON types (`src/types.ts`) that are deliberately not settable from an
   * agent document, by type name, each with the reason. Checked by
   * `scripts/agent-artifacts.test.mjs`.
   */
  notExposed: {
    AeGridDetail: {
      field:
        'The nested grid is created by the grid itself with default copy options, so the formula guard this contract forces on (`clipboardOptions.guardFormulas`) would not cover text copied from it; and its rows would have to be lists inside the cells of `data`, which hold text, numbers, booleans and null only.',
      columns: 'Part of the nested grid: see `field`.',
      rowId: 'Part of the nested grid: see `field`.',
    },
  },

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
