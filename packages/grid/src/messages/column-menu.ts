/**
 * Messages of the column menu.
 * Registered by: column-menu.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const columnMenuMessages = {
  menuFilter: 'Filter…',
  menuClearFilter: 'Clear filter',
  menuAutoSizeAll: 'Auto-size all columns',
  menuHide: 'Hide column',
  menuChoose: 'Choose columns…',
  menuReset: 'Reset columns',
  columnMenuLabel: '{column} column menu',
  columnsReset: 'Columns reset',
  columnAlreadyFirst: '{column} is already first',
  columnAlreadyLast: '{column} is already last',
  chooserTitle: 'Columns',
  chooserLabel: 'Choose columns',
  chooserShowAll: 'Show all',
  chooserShowAllResults: 'Show all search results',
  chooserCount: '{count} of {total} columns shown',
  chooserGroup: 'group',
  filterRowLabel: 'Filter {column}',
  filterRowSummaryLabel: '{label}: {summary}',
  menuAggregate: 'Aggregate',
  menuAggSum: 'Sum',
  menuAggAvg: 'Average',
  menuAggMin: 'Minimum',
  menuAggMax: 'Maximum',
  menuAggCount: 'Count',
  menuAggCountDistinct: 'Distinct count',
  menuAggNone: 'None',
  filterAll: 'All',
  filterNumberHint: 'A number, or > 5, >= 5, < 5, <= 5, != 5, 1..5',
} as const;
