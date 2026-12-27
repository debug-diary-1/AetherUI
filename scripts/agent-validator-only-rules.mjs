/**
 * Rules of `validateAgentUi` that the published JSON Schema cannot express.
 *
 * A document the schema file accepts can still be refused by the validator, and only for one of
 * these reasons. The generator publishes the list in the schema file (`x-validatorOnly`) and in
 * `llms-full.txt`; `scripts/agent-schema-parity.test.mjs` generates documents from the schema and
 * fails when the validator refuses a schema-valid document for any other reason, or accepts one
 * the schema refuses.
 *
 * `matches` recognises the issues a rule produces, by code and message.
 */
export const validatorOnlyRules = [
  {
    id: 'unique-ids',
    rule: 'An element id (a node `id` or an id property) is used once in a document, and so is every id a property declares with "x-defines", such as a grid column id.',
    matches: (issue) => issue.code === 'duplicate-id',
  },
  {
    id: 'references',
    rule: 'Text marked "x-ref" (and a key under a `propertyNames` with "x-ref") names an id that the same node declares with "x-defines" of that kind, unless it starts with one of the "x-generatedPrefixes". Checked only when the node declares ids of that kind.',
    matches: (issue) => issue.code === 'unknown-reference' && !/\.formula$/.test(issue.path),
  },
  {
    id: 'safe-patterns',
    rule: 'Text marked "x-safePattern" is a regular expression that compiles in unicode mode and passes the pattern screen: no backreferences, lookbehind or named groups, and a bounded number of ways to match. With "grid" it is also a pattern `<ae-grid>` keeps for an editor, which runs the same analysis; with "input" no class holds `&&` or `--`, which a browser reads as set operations in the pattern of an input.',
    matches: (issue) => issue.code === 'unsafe-pattern',
  },
  {
    id: 'formulas',
    rule: 'Text marked "x-formula" is a formula of the grid\'s formula language (numbers, text in quotes, column ids in brackets, + - * / and comparisons, AND, OR, NOT and its listed functions): at most 500 values, operators and calls, nested at most 48 deep, 50 arguments to a function. Its column ids are columns of the same grid; calculated columns do not refer to each other in a circle, build on one another at most 16 deep, and number at most 64. By the estimate the grid makes of what a formula costs, all of them take at most 500,000,000 steps over the rows of the document, one row of one column at most 2,097,152, and the calculated text columns hold at most 134,217,728 bytes of text together (one for a character, two in text with characters beyond U+00FF, sixteen for a cell).',
    matches: (issue) =>
      /\.formula$/.test(issue.path) &&
      ['invalid-property', 'limit-exceeded', 'unknown-reference'].includes(issue.code) &&
      /^(?:No column has the id |The formula |A formula has at most |[A-Z]+ has too few or too many arguments|A function has too few|Calculated columns refer |At most \d+ calculated columns |A document has at most \d+ calculated columns|The calculated columns of a document |One row of a calculated column )/.test(
        issue.message,
      ),
  },
  {
    id: 'cell-addresses',
    rule: 'A grid column drawn as links (`cell.kind: "link"`) resolves to http, https or mailto: its `hrefTemplate` starts with one of those schemes or as a relative address, written out before the first placeholder, and without a template every address in the rows does. A column drawn as images (`cell.kind: "image"`) reads only `data:image` URLs (PNG, JPEG, GIF, WebP or AVIF in base64) carried in the rows; it has no `formula` of its own, its address field belongs to no editable column, and the grid does not take dropped rows (`rowDrop`).',
    matches: (issue) =>
      issue.code === 'unsafe-url' &&
      /^(?:A link |An image |The field .* holds the address of an image|The template |The placeholder |A placeholder )/.test(
        issue.message,
      ),
  },
  {
    id: 'charts',
    rule: 'A grid chart draws one value per series and category: its `series` (for a chart with `source: "pivot"` that names none, 20) times its `maxCategories` (100 when left out) is at most 5,000. A chart of the rows names columns of the data: number columns as `series` (any column with `aggregate: "count"`), and a number or date column as the `category` of a scatter chart; a chart with `source: "pivot"` names generated `pivot:` columns only. No column is listed twice in `series` or `hiddenSeries`. A `pie` or `donut` chart has one series that `hiddenSeries` does not list; one with `source: "pivot"` that names none needs a pivot with one value and no `columns`. `axis: "time"` needs a `category` that names a date column, and `filterByCategory: true` a `category`.',
    matches: (issue) =>
      /\.charts(?:\[\d+\])?(?:\.[A-Za-z]+(?:\[\d+\])?)?$/.test(issue.path) &&
      ['invalid-property', 'limit-exceeded'].includes(issue.code) &&
      /^(?:A chart (?:draws at most|of the rows names|with source "pivot" draws|names a column once|filters the grid by)|A (?:pie|donut) chart draws one series|A time axis places|The column .* does not hold numbers|The category of a scatter chart )/.test(
        issue.message,
      ),
  },
  {
    id: 'merged-cells',
    rule: "Merged cells of a grid are bounded as the grid bounds them. For every row the grid compares one value for each column with `rowSpan` and one for each of its `within` fields, and tests the `colSpan` rules and fields of all columns (a rule counts 1, `field` 1, a number above 1 counts 1): at most 4,096 rules and fields. Only the columns the grid shows count. A list in `view.hidden` says which columns are hidden and replaces the columns' own `hidden`: a column the list names does not count, and a column with `hidden: true` that the list leaves out is shown and counts (an empty list hides nothing). Without that list a column with `hidden: true` does not count. A column that a folded column group leaves out does not count either; with a pivot every column counts. One merged cell covers at most 8,192 rows, halved until that many rows times the values and tests of a row is at most 262,144; a document with columns that merge is refused when it has more rows than that (8,192 when it carries no rows), because the grid would cut the cell.",
    matches: (issue) =>
      issue.code === 'limit-exceeded' &&
      /\.(?:rowSpan|colSpan)$/.test(issue.path) &&
      /^(?:Columns that merge rows |The columns a grid shows have at most )/.test(issue.message),
  },
  {
    id: 'text-units',
    rule: 'Text and keys marked "x-maxUnits" have at most that many UTF-16 code units, next to "maxLength", which counts characters: a character outside the Basic Multilingual Plane (an emoji, for one) is one character and two units. A grid keeps the first 200 units of a column id or column group id, so a longer id would not be the id a view, a column group or a filter refers to. Text that starts with one of the "x-generatedPrefixes" of its schema is not counted: an id the grid generates itself (a `pivot:` column in a sort, the column order, widths, pins or hidden columns) has the limit of "x-generatedMaxLength" only.',
    matches: (issue) =>
      issue.code === 'limit-exceeded' &&
      /^(?:Text|Keys) must be at most \d+ UTF-16 code units long: /.test(issue.message),
  },
  {
    id: 'intl',
    rule: 'Text marked "x-intl" is a language tag, currency code or time zone that `Intl` accepts.',
    matches: (issue) =>
      issue.code === 'invalid-property' &&
      /^Text must be a valid (?:language tag|currency code|time zone)\.$/.test(issue.message),
  },
  {
    id: 'value-budgets',
    rule: '"x-maxValues", "x-maxObjects" and "x-maxListItems" cap what one property value holds in all: strings, numbers, booleans and nulls; objects; and the items of all its lists together.',
    matches: (issue) =>
      issue.code === 'limit-exceeded' && /^Value must contain at most \d+ /.test(issue.message),
  },
  {
    id: 'document-values',
    rule: 'All property values of a document together hold at most 250,000 strings, numbers, booleans and nulls (the `maxValues` policy option).',
    matches: (issue) =>
      issue.code === 'limit-exceeded' &&
      /^The properties of a document must hold at most \d+ values in all\.$/.test(issue.message),
  },
  {
    id: 'untyped-values',
    rule: 'A property that has only a catalog type and no schema holds at most 100,000 values in all (list items, object fields and what those hold), nested at most 32 levels (the `maxPropertyDepth` policy option).',
    matches: (issue) =>
      issue.code === 'limit-exceeded' &&
      /^Property value (?:must contain at most \d+ values|exceeds depth \d+)\.$/.test(
        issue.message,
      ),
  },
  {
    id: 'document-text',
    rule: 'The text children of a document and the strings of properties that have only a catalog type hold at most 200,000 characters in all.',
    matches: (issue) =>
      issue.code === 'limit-exceeded' &&
      /^The text of a document must be at most \d+ characters in all\.$/.test(issue.message),
  },
  {
    id: 'document-size',
    rule: 'A document has at most 100 nodes and 12 levels of components (the `maxNodes` and `maxDepth` policy options).',
    matches: (issue) =>
      issue.code === 'limit-exceeded' && /^Document exceeds (?:depth )?\d+/.test(issue.message),
  },
  {
    id: 'safe-urls',
    rule: 'A URL property (`href`, `src`, `action`, `formAction`) is a relative URL or uses an allowed protocol: https, http, mailto or tel by default (the `allowedUrlProtocols` policy option).',
    matches: (issue) => issue.code === 'unsafe-url',
  },
  {
    id: 'allowed-components',
    rule: 'With the `allowedComponents` policy option, only the listed components are accepted.',
    matches: () => false,
  },
];

/** The rule that explains an issue, or undefined when the schema should have refused it too. */
export const validatorOnlyRuleOf = (issue) =>
  validatorOnlyRules.find((rule) => rule.matches(issue))?.id;
