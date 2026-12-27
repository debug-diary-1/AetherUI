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
  // Quick slice: rows between grids
  rowsDragged: '{count} rows',
  'rowsDragged#one': '{count} row',
  rowsDropped: '{count} rows dropped at position {position}',
  'rowsDropped#one': 'One row dropped at position {position}',
  rowsDropRequested: 'Drop of {count} rows requested',
  'rowsDropRequested#one': 'Drop of one row requested',
  rowsDropRefused: 'What was dropped holds no rows',
  rowSendLabel: 'Send rows to',
  rowSendNoTargets: 'There is no place to send rows to',
  rowSendRefused: 'The rows were not taken',
  rowSendUnnamed: 'Place {number}',
  // Pagination. The "Open" texts are for a server that has not said how many rows there are.
  pagerLabel: 'Pagination',
  pagerPageSize: 'Rows per page',
  pagerAuto: 'Fit',
  pagerRows: '{first}–{last} of {total}',
  pagerRowsOpen: '{first}–{last}',
  pagerNoRows: 'No rows to page',
  pagerPage: 'Page',
  pagerOf: 'of {pages}',
  pagerFirst: 'First page',
  pagerPrevious: 'Previous page',
  pagerNext: 'Next page',
  pagerLast: 'Last page',
  pagerAnnounce: 'Page {page} of {pages}, rows {first} to {last} of {total}',
  pagerAnnounceOpen: 'Page {page}',
  // Quick slice: a condition and a value list on one column
  filterModeBoth: 'Condition and values',
  filterClearCondition: 'Clear the condition',
  filterClearValues: 'Clear the values',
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
  /** The dates among the selected cells: how many, and the first and the last in time. */
  statusDates: 'Dates',
  statusEarliest: 'Earliest',
  statusLatest: 'Latest',
  /** Label and value of the note that the numbers cover a part of the selected cells. */
  statusTruncatedLabel: 'Of the first',
  statusTruncatedValue: '{cells} cells',
  statusPartialLabel: 'Of',
  statusPartialValue: 'the loaded rows',
  statusAnnounce:
    'Selected numbers: count {count}, sum {sum}, average {avg}, minimum {min}, maximum {max}',
  statusAnnounceDates: 'Selected dates: count {count}, earliest {earliest}, latest {latest}',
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
  /** An export from the grid's menu that takes a while: what it does, and how to stop it. */
  exportProgressLabel: 'Export',
  exportStarting: 'Exporting to {format}…',
  exportProgress: 'Exporting to {format}: {done} of {total} rows',
  /** When a limit will cut the file short: the rows of the view are not what it will hold. */
  exportProgressRows: 'Exporting to {format}: {done} rows',
  exportProgressAnnounce: 'Exporting to {format}. Press Escape to cancel.',
  exportCancel: 'Cancel',
  exportCancelled: 'Export cancelled',
  exportClose: 'Close',
  // ---- PDF export
  /** The line under every page of a PDF. */
  pdfPage: 'Page {page} of {pages}',
  pdfReplaced: 'Exported to PDF; {count} characters are not in its fonts and were written as ?',
  'pdfReplaced#one': 'Exported to PDF; {count} character is not in its fonts and was written as ?',
  pdfUnshaped:
    'Exported to PDF; {count} characters of scripts that need shaping are not drawn as they are written',
  'pdfUnshaped#one':
    'Exported to PDF; {count} character of a script that needs shaping is not drawn as it is written',
  // ---- notes in copies and exports
  notesColumn: 'Notes',
  noteLine: '{column}: {text}',
  noteLineBy: '{column}: {text} ({author})',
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
  // ---- context menu, find and notes slice
  contextMenuLabel: 'Cell menu',
  contextCopy: 'Copy',
  contextCopyWithHeaders: 'Copy with headers',
  contextCut: 'Cut',
  contextPaste: 'Paste',
  contextPasteBlocked: 'Paste failed: the browser did not allow reading the clipboard',
  contextExport: 'Export',
  contextExportCsv: 'CSV (current view)',
  contextExportCsvRange: 'CSV (selected range)',
  contextExportXlsx: 'Excel (current view)',
  contextExportXlsxRange: 'Excel (selected range)',
  contextExportPdf: 'PDF (current view)',
  contextExportPdfRange: 'PDF (selected range)',
  /** File name of an export started from the menu; the extension is added. */
  contextExportFileName: 'export',
  contextExportFailed: 'Export failed',
  contextEditCell: 'Edit cell',
  contextClearCell: 'Clear cell',
  contextClearCells: 'Clear cells',
  contextSelectAll: 'Select all',
  contextFillDown: 'Fill down',
  contextFillRight: 'Fill right',
  contextCommitEdits: 'Commit pending changes',
  contextDiscardEdits: 'Discard pending changes',
  contextShowNote: 'Show note',
  contextAddNote: 'Add note…',
  contextEditNote: 'Edit note…',
  contextDeleteNote: 'Delete note',
  contextExpand: 'Expand',
  contextCollapse: 'Collapse',
  contextExpandAll: 'Expand all',
  contextCollapseAll: 'Collapse all',
  contextPin: 'Pin column',
  contextHideColumn: 'Hide column',
  contextSort: 'Sort',
  contextFilterByValue: 'Filter by this value',
  contextClearColumnFilter: "Clear this column's filter",
  findLabel: 'Find in grid',
  findInput: 'Find',
  findMatchCase: 'Match case',
  findWholeCell: 'Whole cell',
  findNext: 'Next match',
  findPrevious: 'Previous match',
  findClose: 'Close find',
  /** The count in the find bar, and what is announced. */
  findNone: 'No matches',
  findCount: '{count} matches',
  'findCount#one': '{count} match',
  findCountCapped: '{count}+ matches',
  findPosition: '{current} of {count}',
  findPositionCapped: '{current} of {count}+',
  findSearching: 'Searching…',
  findPartial: '{text}, in the loaded rows',
  /** What assistive technology reads after a cell that has a note. */
  noteDescription: 'Note: {text}',
  noteEditorLabel: 'Note for {column}',
  noteText: 'Note text',
  noteSave: 'Save',
  noteDelete: 'Delete',
  noteCancel: 'Cancel',
  noteBy: '{author}, {time}',
  noteSaved: 'Note saved',
  noteDeleted: 'Note deleted',
  // ---- fill
  filled: 'Filled {cells}',
  filledSkipped:
    'Filled {cells}; {count} skipped because they are read-only or the value is not allowed',
  fillSkipped: '{count} cells cannot be filled',
  'fillSkipped#one': '{count} cell cannot be filled',
  fillLimited: 'Only the first {count} cells were filled',
  // Quick slice: a double click on the fill handle
  fillNothingBelow: 'Nothing to fill: the next row has no value beside the selection',
  // ---- richer editors
  editTime: 'Enter a time',
  calendarOpen: 'Choose a date',
  calendarLabel: 'Choose a date',
  calendarPrevious: 'Previous month',
  calendarNext: 'Next month',
  editorNoMatches: 'No matches',
  editorLoading: 'Loading…',
  editorOptions: '{count} options',
  'editorOptions#one': '{count} option',
  editorChosen: '{label} selected',
  editorRemoved: '{label} removed',
  // ---- cell renderers
  cellRating: '{value} of {max}',
  cellYes: 'Yes',
  cellNo: 'No',
  cellSparkline: 'Trend of {count} values: lowest {min}, highest {max}, latest {last}',
  'cellSparkline#one': 'Trend of {count} value: {last}',
  cellSparklineSpan:
    'Trend of {count} values from {from} to {to}: lowest {min}, highest {max}, latest {last}',
  'cellSparklineSpan#one': 'Trend of {count} value: {last} at {from}',
  // ---- batch editing
  pendingCell: 'Pending change',
  batchFull: 'No more than {max} cells can be pending; commit or discard the pending changes first',
  batchCommitted: '{cells} committed',
  batchCommittedRefused: '{cells} committed; {count} could not be written and are still pending',
  batchDiscarded: 'Pending changes discarded: {cells}',
  batchPivot: 'Pending changes cannot be committed while a pivot is shown',
  batchNotLoaded: 'The row is not loaded',
  // ---- advanced filter
  advTitle: 'Advanced filter',
  advBarLabel: 'Advanced filter',
  advExpressionLabel: 'Advanced filter expression',
  advExpressionHint: '[Column] = value AND ([Other] > 1 OR NOT [Third] blank)',
  advNone: 'No advanced filter',
  advEdit: 'Edit…',
  advApply: 'Apply',
  advCancel: 'Cancel',
  advAnd: 'AND',
  advOr: 'OR',
  advNot: 'NOT',
  advMatchLabel: 'Match',
  advMatchAll: 'All of (AND)',
  advMatchAny: 'Any of (OR)',
  advMatchNone: 'Not all of (NOT)',
  advGroupLabel: 'Group, level {level}',
  advConditionLabel: 'Condition {index}',
  advColumn: 'Column',
  advOperator: 'Operator',
  advAddCondition: 'Add condition',
  advAddGroup: 'Add group',
  advRemoveCondition: 'Remove condition',
  advRemoveGroup: 'Remove group',
  advOpIsTrue: 'Is true',
  advOpIsFalse: 'Is false',
  advIncomplete: 'Fill in or remove the marked conditions',
  advParseError: '{message} (at character {position})',
  advErrColumn: 'Expected a column name, such as [Name]',
  advErrUnknownColumn: 'Unknown column "{name}"',
  advErrOperator: 'Expected =, !=, <, <=, >, >=, contains, startsWith, endsWith or blank',
  advErrOperatorType: 'This operator cannot be used with the column "{name}"',
  advErrValue: 'Expected a value',
  advErrNumber: 'Expected a number',
  advErrDate: 'Expected a date',
  advErrBoolean: 'Expected true or false',
  advErrParen: 'Expected a closing parenthesis',
  advErrEnd: 'Expected AND, OR or the end of the expression',
  advErrUnclosed: 'A quote or bracket is not closed',
  advErrCharacter: 'Unexpected character',
  advErrTooComplex: 'The expression is too long or nested too deep',
  // ---- side bar
  sideBarLabel: 'Tool panels',
  sideColumns: 'Columns',
  sideFilters: 'Filters',
  sideColumnsHint: 'Space shows or hides a column; Alt+Up and Alt+Down move it',
  sideMoveEdge: 'The column cannot move further',
  // Quick slice: the top area of the Columns tool panel
  sideColumnTools: 'Column tools',
  sideAllColumns: 'Show all columns',
  sideExpandAll: 'Expand all groups',
  sideCollapseAll: 'Collapse all groups',
  sideGroupsExpanded: 'All column groups expanded',
  sideGroupsCollapsed: 'All column groups collapsed',
  sidePivotMode: 'Pivot mode',
  sideRowGroups: 'Row groups',
  sideAddRowGroup: 'Group rows by…',
  sideNoGroupsInTree: 'Rows of tree data cannot be grouped',
  sideNoPivotRemote: 'Rows from a server cannot be pivoted',
  sideGroupMoved: 'Moved the group level {column}',
  sideValues: 'Values',
  sideAddValue: 'Aggregate a column…',
  sideAggregateOf: 'Aggregate of {column}',
  sidePivotColumns: 'Pivot columns',
  sideAddPivotColumn: 'Pivot by…',
  sideMoveUp: 'Move {column} up',
  sideMoveDown: 'Move {column} down',
  sideRemoveFrom: 'Remove {column} from {zone}',
  sideSearchFilters: 'Search filters',
  sideClearAll: 'Clear all',
  sideAdvanced: 'Advanced filter…',
  sideNoFilters: 'No column filters',
  sideFilterCount: '{count} columns filtered',
  'sideFilterCount#one': '{count} column filtered',
  sideFilterActive: '{column}, filtered: {filter}',
  sideFiltersCleared: 'All column filters cleared',
  // ---- calculated columns
  formulaSyntax: 'The formula cannot be read',
  formulaUnknownColumn: 'The formula refers to the unknown column "{name}"',
  formulaUnknownFunction: 'The formula uses the unknown function "{name}"',
  formulaArguments: 'Wrong number of arguments for {name}',
  formulaTooLong: 'The formula is longer than 1,000 characters',
  formulaTooComplex: 'The formula has too many parts or is nested too deep',
  formulaCycle: 'The formula refers to itself, directly or through other columns',
  formulaTooDeep: 'Too many calculated columns build on one another',
  formulaTooMany: 'The grid computes at most 64 calculated columns',
  formulaDependsOnError: 'The formula reads the column "{name}", which cannot be computed',
  formulaBigInteger: 'The formula reads a column with integers beyond 2^53',
  formulaTooExpensive:
    'Over these rows the calculated columns would take too much work or hold too much text',
  formulaDivisionByZero: 'Division by zero',
  formulaWrongValue: 'A value of the wrong kind for this formula',
  formulaNotANumber: 'The result is not a number that can be shown',
  formulaReadsError: 'A cell this formula reads holds an error',
  formulaIssuesFound: '{count} calculated columns cannot be computed',
  'formulaIssuesFound#one': '{count} calculated column cannot be computed',
  // ---- server slice
  serverNoGroups: 'The answer held no groups.',
  serverOpenLimit: 'At most {limit} rows can be open at once. Close some first.',
  detailLoading: 'Loading details',
  detailLoaded: 'Details loaded',
  detailError: 'The details could not be loaded.',
  detailErrorWith: 'The details could not be loaded: {message}',
  detailRetry: 'Retry',
  // ---- charts slice
  menuChart: 'Chart',
  chartTypeColumn: 'Columns',
  chartTypeBar: 'Bars',
  chartTypeLine: 'Lines',
  chartTypeArea: 'Areas',
  chartTypePie: 'Pie',
  chartTypeDonut: 'Donut',
  chartTypeScatter: 'Scatter',
  chartType: 'Chart type',
  chartStack: 'Stacking',
  chartStackNone: 'Side by side',
  chartStackStacked: 'Stacked',
  chartStackPercent: 'Stacked to 100%',
  chartPlacement: 'Where the chart is shown',
  chartPlaceBelow: 'Below the rows',
  chartPlaceSide: 'Beside the rows',
  chartPlaceDialog: 'In a dialog',
  chartTools: 'Chart tools',
  chartSettings: 'Settings',
  chartTable: 'Table',
  chartDownloadSvg: 'SVG',
  chartDownloadPng: 'PNG',
  chartRemove: 'Remove',
  chartLegend: 'Series',
  chartLegendAll: 'Show all {count}',
  chartLegendLess: 'Show the chart',
  chartRole: 'chart',
  chartHint:
    'Arrow keys move between points, Up and Down change the series, Home and End go to the first and last point, Escape leaves the points',
  chartFloatHint:
    'A floating panel beside the grid. F6 moves between the grid and floating charts. Escape docks the chart.',
  chartPlotLabel: '{title}. {type}, {categories} categories, {series} series',
  chartPointLabel: '{category}, {series}: {value}',
  chartSliceLabel: '{category}: {value}, {share}',
  chartX: 'x',
  chartTableLabel: 'Data of {title}',
  chartTablePages: 'Rows of the table',
  chartTablePrevious: 'Previous rows',
  chartTableNext: 'Next rows',
  chartTableRows: 'Rows {from} to {to} of {total}',
  chartCategoryColumn: 'Category',
  chartCategoryNone: '(one point per row)',
  chartAggNone: 'none (one point per row)',
  chartOrderData: 'As in the rows',
  chartOrderCategory: 'By category',
  chartOrderValue: 'Largest first',
  chartOrderValueAsc: 'Smallest first',
  chartSettingTitle: 'Title',
  chartSettingCategory: 'Categories from',
  chartSettingSeries: 'Series',
  chartSettingAggregate: 'Aggregate',
  chartSettingOrder: 'Order',
  chartSettingMax: 'Most categories',
  chartSettingLegend: 'Legend',
  chartSettingLabels: 'Value labels',
  chartSettingPatterns: 'Patterns',
  chartSettingLive: 'Follow the data',
  chartSeriesAggregate: '{column} ({aggregate})',
  chartSeriesCount: '{count} series',
  'chartSeriesCount#one': '{count} series',
  chartTitleBy: '{series} by {category}',
  chartTitlePivot: 'Pivot',
  chartFileName: 'chart',
  chartBlank: '(blank)',
  chartOther: 'Other ({count})',
  chartCreated: 'Chart added',
  chartRemoved: 'Chart removed',
  chartSeriesShown: '{series} shown',
  chartSeriesHidden: '{series} hidden',
  chartDownloaded: '{name} downloaded',
  chartDownloadFailed: '{name} could not be made',
  chartTooMany: 'A grid shows at most {count} charts; remove one first',
  chartNoNumbers: 'Select cells of at least one number column to chart them',
  chartNoSeries: 'No number column to chart',
  chartNeedsCategory: 'Choose a column for the categories',
  chartNoPivot: 'This chart shows a pivot; no pivot is on display',
  chartEmpty: 'No rows to chart',
  chartAllHidden: 'Every series is hidden',
  chartNoValues: 'No values to chart',
  chartPieEmpty: 'A pie needs at least one value above zero',
  chartPieSeries: 'A pie shows one series: {series}',
  chartPieSkipped: '{count} categories with a zero or negative value are not in the pie',
  'chartPieSkipped#one': '{count} category with a zero or negative value is not in the pie',
  chartNotFinite: '{count} values are not finite numbers and are not drawn',
  'chartNotFinite#one': '{count} value is not a finite number and is not drawn',
  chartCategoriesCut: 'Showing {shown} of {total} categories',
  chartNoDate: '{count} categories have no date and are left out',
  'chartNoDate#one': '{count} category has no date and is left out',
  chartNoTime: 'A time axis needs a date column; the categories are shown side by side',
  chartSettingFilter: 'Click a value to filter the grid',
  chartFilterHint: 'Enter filters the grid to the category of the point',
  chartFiltered: 'The grid is filtered to {count} of these categories.',
  'chartFiltered#one': 'The grid is filtered to {category}.',
  chartFilteredNone: 'The filter on {column} leaves none of these categories.',
  chartFilterClear: 'Clear filter',
  chartFilterOn: 'Grid filtered to {column}: {category}',
  chartFilterOff: 'Filter on {column} cleared',
  chartFilterSaid: '{change}. {rows}',
  chartFilterOther: 'This slice holds several categories and cannot filter the grid',
  chartMarkFiltered: '{name} (in the filter)',
  chartSettingTime: 'Dates on a time axis',
  chartSeriesCut: 'Showing {shown} of {total} series',
  chartRowsCut: 'Showing the first {shown} of {total} rows',
  chartPointsCut: 'Showing {shown} of {total} rows, evenly spaced',
  chartPartial: 'Only the rows that are loaded are charted',
  chartFrozen: 'The chart does not follow the data',
  // ---- sparkline points
  sparkPoint: '{index} of {count}: {value}',
  sparkPointNoted: '{index} of {count}: {value} ({notes})',
  sparkPointAt: '{x}: {value}',
  sparkPointAtNoted: '{x}: {value} ({notes})',
  sparkFirst: 'first',
  sparkLast: 'last',
  sparkLowest: 'lowest',
  sparkHighest: 'highest',
  sparkNegative: 'negative',
  // ---- components slice
  statusItemsLabel: 'Status bar items',
  editCustomInvalid: 'The editor returned a value this cell cannot hold',
} as const;

export type MessageKey = keyof typeof DEFAULT_MESSAGES;
/**
 * What fills the placeholders. A **number** is a quantity or a position (rows, cells, a page, a
 * place in a list): the grid writes it with the digits and the grouping of its locale, the same
 * in every text it shows or announces. Whatever is not one (a cell's value, a year, an id, a
 * bound that is compared with what the user typed) is passed as the text it is to be read as.
 */
export type MessageParams = Record<string, string | number>;
/**
 * Look a message up and fill its placeholders. `plural` is the number that picks a plural variant;
 * it defaults to `params.count` when that is a number.
 */
export type Msg = (key: MessageKey, params?: MessageParams, plural?: number) => string;

const defaults: Record<string, string> = DEFAULT_MESSAGES;

function fill(
  text: string,
  params: MessageParams | undefined,
  written: (value: number) => string = String,
): string {
  if (!params || text.indexOf('{') < 0) return text;
  return text.replace(/\{([A-Za-z0-9_]{1,32})\}/g, (whole, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return whole;
    const value = params[name];
    return typeof value === 'number' ? written(value) : String(value);
  });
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
    this.numbers = null;
  }

  private numbers: Intl.NumberFormat | null = null;

  /** A quantity in a message: as the locale writes numbers, with its grouping. */
  private written = (value: number): string => {
    if (value !== value || value === Infinity || value === -Infinity) return String(value);
    try {
      this.numbers ??= new Intl.NumberFormat(this.localeTag);
      return this.numbers.format(value);
    } catch {
      // An unusable locale: the plain number.
      return String(value);
    }
  };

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
    return fill(text, params, this.written);
  };
}

/** The default messages, for code that runs without a grid (tests of pure modules). */
export const defaultMsg: Msg = (key, params, plural) =>
  fill(
    ((plural ?? params?.count) === 1 ? defaults[`${key}#one`] : undefined) ?? defaults[key],
    params,
  );
