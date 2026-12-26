/**
 * Localisation slice: every string the grid shows or announces comes from one table.
 *
 * A message is plain text with `{name}` placeholders. `grid.messages = { key: 'text' }` overrides
 * entries; it is data (no functions, no HTML: text is always set as text). A message used with a
 * `count` can have plural variants keyed `key#one`, `key#few`, … (the categories of
 * `Intl.PluralRules` for the grid's locale); the plain key is the fallback. Parameters are written
 * as given: a caller that wants digit grouping formats the number and names the count that picks
 * the plural form separately.
 */
import { warn } from './warn.js';

/** Longest override text that is kept; longer text is cut. */
export const MAX_MESSAGE_LENGTH = 500;

const PLURALS = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** The default (English) texts. The keys are the public names of the messages. */
export const DEFAULT_MESSAGES = {
  // ---- core
  empty: 'No rows to show',
  loading: 'Loading…',
  selectAllRows: 'Select all rows',
  selectRow: 'Select row',
  rowSelection: 'Row selection',
  sortedBy: 'Sorted by {columns}',
  sortAscending: '{column} ascending',
  sortDescending: '{column} descending',
  /** Between the entries of a list of sort or group levels. */
  listJoin: ', then ',
  sortCleared: 'Sorting cleared',
  rowsShown: '{count} of {total} rows shown',
  // Counted things, used inside other messages.
  nRows: '{count} rows',
  'nRows#one': '{count} row',
  nColumns: '{count} columns',
  'nColumns#one': '{count} column',
  nCells: '{count} cells',
  'nCells#one': '{count} cell',
  // ---- busy indicator
  working: 'Working…',
  workingAnnounce: 'Working, please wait',
  // ---- column menu
  menuSortAscending: 'Sort ascending',
  menuSortDescending: 'Sort descending',
  menuClearSort: 'Clear sort',
  menuFilter: 'Filter…',
  menuClearFilter: 'Clear filter',
  menuPinLeft: 'Pin left',
  menuPinRight: 'Pin right',
  menuUnpin: 'Unpin',
  menuGroup: 'Group by this column',
  menuUngroup: 'Ungroup',
  menuAutoSize: 'Auto-size this column',
  menuAutoSizeAll: 'Auto-size all columns',
  menuHide: 'Hide column',
  menuChoose: 'Choose columns…',
  menuReset: 'Reset columns',
  columnMenuLabel: '{column} column menu',
  groupedBy: 'Grouped by {column}',
  ungroupedBy: 'No longer grouped by {column}',
  columnPinnedLeft: '{column} pinned left',
  columnPinnedRight: '{column} pinned right',
  columnUnpinned: '{column} unpinned',
  columnHidden: '{column} hidden',
  columnShown: '{column} shown',
  columnsHidden: '{count} columns hidden',
  columnsShown: '{count} columns shown',
  columnsReset: 'Columns reset',
  lastColumn: 'The last visible column cannot be hidden',
  columnMoved: '{column} moved to position {position} of {count}',
  columnAlreadyFirst: '{column} is already first',
  columnAlreadyLast: '{column} is already last',
  chooserTitle: 'Columns',
  chooserLabel: 'Choose columns',
  chooserSearch: 'Search columns',
  chooserShowAll: 'Show all',
  chooserShowAllResults: 'Show all search results',
  chooserCount: '{count} of {total} columns shown',
  chooserGroup: 'group',
  close: 'Close',
  clear: 'Clear',
  // ---- filter panel and filter row
  filterTitle: 'Filter: {column}',
  filterRowLabel: 'Filter {column}',
  filterRowSummaryLabel: '{label}: {summary}',
  filtered: 'Filtered: {description}',
  filterBy: 'Filter by',
  filterModeCondition: 'Condition',
  filterModeValues: 'Values',
  filterCondition: 'Condition',
  filterValue: 'Value',
  filterFrom: 'From',
  filterTo: 'To',
  filterMatchCase: 'Match case',
  filterSearchValues: 'Search values',
  filterSelectAll: 'Select all',
  filterSelectAllResults: 'Select all search results',
  filterValuesLabel: 'Values',
  filterLoadingValues: 'Loading values…',
  filterValuesGone: 'The values are not available because the data changed.',
  filterTooMany:
    'Too many values: the {listed} most frequent of {distinct} are listed. Only checked values are kept.',
  filterBlanks: '(Blanks)',
  // Two conditions on one column
  filterNoSecond: 'No second condition',
  filterSecondCondition: 'Second condition',
  filterCombine: 'Combine conditions',
  filterAnd: 'And',
  filterOr: 'Or',
  /** Between the descriptions of the two conditions of a filter. */
  filterJoinAnd: ' and ',
  filterJoinOr: ' or ',
  // Searching all values of a column whose list was cut
  filterSearchAll: 'Search all values',
  // ---- pivot
  /** Header of a generated value column: the column's header and the name of the aggregate. */
  pivotValue: '{column} ({aggregate})',
  pivotTruncated: 'Pivot shows the first {shown} of {total} value columns.',
  pivotShown: 'Pivot: {rows} rows, {columns} value columns',
  pivotCleared: 'Pivot cleared',
  // ---- status bar
  statusRows: 'Rows',
  statusLoaded: 'Loaded',
  statusFiltered: 'Filtered',
  statusSelected: 'Selected',
  statusCount: 'Count',
  statusSum: 'Sum',
  statusAvg: 'Average',
  statusMin: 'Min',
  statusMax: 'Max',
  /** Label and value of the note that the numbers cover a part of the selected cells. */
  statusTruncatedLabel: 'Of the first',
  statusTruncatedValue: '{cells} cells',
  statusPartialLabel: 'Of',
  statusPartialValue: 'the loaded rows',
  statusAnnounce:
    'Selected numbers: count {count}, sum {sum}, average {avg}, minimum {min}, maximum {max}',
  statusAnnounceTruncated: '{text}, of the first {cells} cells',
  statusAnnouncePartial: '{text}, of the loaded rows',
  // ---- server-side rows
  remoteLoading: 'Loading rows',
  remoteLoaded: 'Rows loaded',
  remoteFailed: 'Rows {from} to {to} could not be loaded',
  remoteError: 'These rows could not be loaded.',
  remoteErrorWith: 'These rows could not be loaded: {message}',
  remoteRetry: 'Retry',
  remoteTimeout: 'The server did not answer in time',
  remoteNoRows: 'The answer held no rows.',
  // ---- master/detail
  detailLabel: 'Details',
  detailShown: 'Details shown',
  detailHidden: 'Details hidden',
  // ---- cut
  cutTooMany: 'Too many cells are selected to cut at once; the limit is {limit}',
  cutFailed: 'Cut failed: the browser did not allow access to the clipboard; nothing was cleared',
  cutChanged: 'Copied; the selection changed meanwhile, so nothing was cleared',
  cutDone: 'Cut {cells}',
  cutRequested: 'Copied {cells}; {count} changes requested',
  'cutRequested#one': 'Copied {cells}; {count} change requested',
  cutReadOnly: '{text}; {count} cannot be edited and were left',
  'cutReadOnly#one': '{text}; {count} cannot be edited and was left',
  cutRequired: '{text}; {count} must have a value',
  // ---- aggregate chooser of the column menu
  menuAggregate: 'Aggregate',
  menuAggSum: 'Sum',
  menuAggAvg: 'Average',
  menuAggMin: 'Minimum',
  menuAggMax: 'Maximum',
  menuAggCount: 'Count',
  menuAggCountDistinct: 'Distinct count',
  menuAggNone: 'None',
  /** Announced when an aggregate is chosen for a column. */
  aggregateChosen: '{column}: {aggregate}',
  aggregateNone: '{column}: no aggregate',
  filterSearchMorePartial:
    '{listed} matching values are listed and more match. Type more to narrow the search.',
  filterSearchMore:
    '{listed} of {distinct} matching values are listed; {more} more match. Type more to narrow the search.',
  /** Server-side rows: the server sent a part of the values and no total. */
  filterTooManyPartial: 'Too many values: {listed} are listed. Only checked values are kept.',
  filterAll: 'All',
  filterNumberHint: 'A number, or > 5, >= 5, < 5, <= 5, != 5, 1..5',
  // How a filter in effect is described (header description, filter row summary).
  filterIsInvalid: 'not a valid filter, so no rows match',
  filterIsValues: '{count} values selected',
  'filterIsValues#one': 'one value selected',
  filterIsContains: 'contains "{value}"',
  filterIsNotContains: 'does not contain "{value}"',
  filterIsEquals: 'equals "{value}"',
  filterIsNotEquals: 'does not equal "{value}"',
  filterIsStartsWith: 'starts with "{value}"',
  filterIsEndsWith: 'ends with "{value}"',
  filterIsBlank: 'is blank',
  filterIsNotBlank: 'is not blank',
  filterIsNumEquals: '= {value}',
  filterIsNumNotEquals: '≠ {value}',
  filterIsLt: '< {value}',
  filterIsLte: '≤ {value}',
  filterIsGt: '> {value}',
  filterIsGte: '≥ {value}',
  filterIsBetween: 'between {value} and {valueTo}',
  filterIsTop: 'top {value}',
  filterIsBottom: 'bottom {value}',
  filterIsOn: 'on {value}',
  filterIsNotOn: 'not on {value}',
  filterIsBefore: 'before {value}',
  filterIsAfter: 'after {value}',
  opContains: 'Contains',
  opNotContains: 'Does not contain',
  opEquals: 'Equals',
  opNotEquals: 'Does not equal',
  opStartsWith: 'Starts with',
  opEndsWith: 'Ends with',
  opBlank: 'Is blank',
  opNotBlank: 'Is not blank',
  opLt: 'Less than',
  opLte: 'Less than or equal to',
  opGt: 'Greater than',
  opGte: 'Greater than or equal to',
  opBetween: 'Between',
  opTop: 'Top (largest values)',
  opBottom: 'Bottom (smallest values)',
  opOn: 'On',
  opNotOn: 'Not on',
  opBefore: 'Before',
  opAfter: 'After',
  // ---- grouping
  total: 'Total',
  groupEmpty: '(empty)',
  /** `emptyValues: 'sql'`: the group of rows whose text is empty (not missing). */
  groupEmptyText: '(empty text)',
  groupLabel: '{column}: {value}',
  groupCount: '({count})',
  aggregateLabel: '{column} {aggregate}: ',
  aggSum: 'sum',
  aggAvg: 'average',
  aggMin: 'minimum',
  aggMax: 'maximum',
  aggCount: 'count',
  aggCountDistinct: 'distinct count',
  aggFirst: 'first',
  aggLast: 'last',
  groupedByLevels: 'Grouped by {columns}',
  groupingCleared: 'Grouping cleared',
  allGroupsExpanded: 'All groups expanded',
  allGroupsCollapsed: 'All groups collapsed',
  allRowsExpanded: 'All rows expanded',
  allRowsCollapsed: 'All rows collapsed',
  // ---- ranges, clipboard, export
  selectionCleared: 'Selection cleared',
  rangeSelected: '{rows} by {columns} selected',
  copied: 'Copied {rows} and {columns}',
  copyFailed: 'Copy failed: the browser did not allow access to the clipboard',
  copyTruncated: 'Copied the first {count} rows; the selection is too large to copy whole',
  copying: 'Copying {count} rows…',
  pasteLimited: 'Paste was limited to {count} cells',
  pasted: '{cells} pasted',
  pastedSkipped: '{cells} pasted; {count} could not be changed',
  pasteRejected: '{count} pasted values do not fit the column and were skipped',
  'pasteRejected#one': '{count} pasted value does not fit the column and was skipped',
  exported: 'Exported {count} rows to {format}',
  'exported#one': 'Exported {count} row to {format}',
  exportTruncated: 'Exported the first {count} rows to {format}; the rest did not fit',
  // ---- editing
  editDateIncomplete: 'Enter a complete date',
  editRequired: 'A value is required',
  editNotAChoice: 'Not one of the choices',
  editNotStored: 'The value could not be stored',
  editCannotStore: 'This value cannot be stored',
  editNumber: 'Enter a number',
  editInexact: 'This whole number is too large to be stored exactly here',
  editMaxDigits: 'Enter at most {max} digits',
  editWholeNumber: 'Enter a whole number',
  editDate: 'Enter a date',
  editMin: 'Must be at least {min}',
  editMax: 'Must be at most {max}',
  editStep: 'Must be a multiple of {step}',
  editDateMin: 'Must be {min} or later',
  editDateMax: 'Must be {max} or earlier',
  editMaxLength: 'Must be at most {max} characters',
  editPattern: 'Does not match the required format',
  editTooManyToClear: 'Too many cells are selected to clear at once; the limit is {max}',
  editReadOnly: 'The cell is read-only',
  editInvalid: '{column}: {message}. Press Escape to discard the change.',
  editNotChanged: '{column}: the value could not be changed',
  editAbandoned: '{column}: editing ended because the cell is no longer shown',
  editUndo: 'Undo: {cells} restored',
  editRedo: 'Redo: {cells} changed',
  editCleared: '{cells} cleared',
  editClearedRefused: '{cells} cleared; {count} must have a value',
  // ---- column groups
  columnGroupCollapsed: '{group} collapsed, {shown} of {count} columns shown',
  columnGroupExpanded: '{group} expanded',
  // ---- row features
  rowNumberHeader: '#',
  rowNumberLabel: 'Row number',
  rowDragHeader: '↕',
  rowDragLabel: 'Move row',
  rowDragHandle: 'Move row {row}',
  rowMoved: 'Row moved to position {position} of {count}',
  rowMoveRequested: 'Requested to move row to position {position} of {count}',
  rowMoveBlocked: 'Rows cannot be moved while the grid is sorted, filtered or grouped',
  rowMoveBlockedPivot: 'The rows of a pivot cannot be moved',
  rowMoveBlockedRemote: 'Rows cannot be moved while the server decides their order',
  rowMoveFirst: 'The row is already first',
  rowMoveLast: 'The row is already last',
  tonePositive: 'positive',
  toneNegative: 'negative',
  toneWarning: 'warning',
  toneInfo: 'information',
  toneMuted: 'muted',
  // ---- touch
  touchSelectionStarted: 'Selection started; drag to extend',
} as const;

export type MessageKey = keyof typeof DEFAULT_MESSAGES;
export type MessageParams = Record<string, string | number>;
/**
 * Look a message up and fill its placeholders. `plural` is the number that picks a plural variant;
 * it defaults to `params.count` when that is a number.
 */
export type Msg = (key: MessageKey, params?: MessageParams, plural?: number) => string;

const defaults: Record<string, string> = DEFAULT_MESSAGES;

function fill(text: string, params: MessageParams | undefined): string {
  if (!params || text.indexOf('{') < 0) return text;
  return text.replace(/\{([A-Za-z0-9_]{1,32})\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}

/** The messages of one grid: the defaults plus the validated overrides. */
export class MessageTable {
  private custom = new Map<string, string>();
  private rules: Intl.PluralRules | null = null;
  private localeTag: string | undefined;

  get locale(): string | undefined {
    return this.localeTag;
  }

  set locale(value: string | undefined) {
    if (value === this.localeTag) return;
    this.localeTag = value;
    this.rules = null;
  }

  /** Replace the overrides. Unknown keys, non-strings and over-long text are dropped or cut. */
  set(input: unknown): void {
    this.custom.clear();
    if (input === undefined || input === null) return;
    if (typeof input !== 'object' || Array.isArray(input)) {
      warn('messages must be an object of message texts; using the defaults');
      return;
    }
    const raw = input as Record<string, unknown>;
    const unknown: string[] = [];
    // At most every known key in every plural form: a bound that does not depend on the input.
    const limit = Object.keys(defaults).length * (PLURALS.length + 1);
    let seen = 0;
    for (const key in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      if (++seen > limit) {
        warn('messages has too many entries; the rest were ignored');
        break;
      }
      const hash = key.indexOf('#');
      const base = hash < 0 ? key : key.slice(0, hash);
      const known =
        Object.prototype.hasOwnProperty.call(defaults, base) &&
        (hash < 0 || PLURALS.includes(key.slice(hash + 1)));
      if (!known) {
        if (unknown.length < 5) unknown.push(key.slice(0, 40));
        continue;
      }
      const value = raw[key];
      if (typeof value !== 'string') {
        warn(`messages.${key} must be a string and was ignored`);
        continue;
      }
      if (value.length > MAX_MESSAGE_LENGTH) {
        warn(`messages.${key} is longer than ${MAX_MESSAGE_LENGTH} characters and was cut`);
      }
      this.custom.set(key, value.slice(0, MAX_MESSAGE_LENGTH));
    }
    if (unknown.length) warn(`messages has unknown keys that were ignored: ${unknown.join(', ')}`);
  }

  /** The overrides as plain JSON. */
  get(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of this.custom) out[key] = value;
    return out;
  }

  text: Msg = (key, params, plural) => {
    let text: string | undefined;
    const count = plural ?? (params ? params.count : undefined);
    if (typeof count === 'number') {
      let category = 'other';
      try {
        this.rules ??= new Intl.PluralRules(this.localeTag);
        category = this.rules.select(count);
      } catch {
        // An unusable locale: the plain key is used.
      }
      const plural = `${key}#${category}`;
      // An override of the plain key replaces the default's plural variants too.
      text = this.custom.get(plural) ?? (this.custom.has(key) ? undefined : defaults[plural]);
    }
    text ??= this.custom.get(key) ?? defaults[key] ?? key;
    return fill(text, params);
  };
}

/** The default messages, for code that runs without a grid (tests of pure modules). */
export const defaultMsg: Msg = (key, params, plural) =>
  fill(
    ((plural ?? params?.count) === 1 ? defaults[`${key}#one`] : undefined) ?? defaults[key],
    params,
  );
