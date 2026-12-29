/**
 * Messages of showing and hiding columns.
 * Registered by: column-menu, side-bar.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const columnVisibilityMessages = {
  columnShown: '{column} shown',
  columnsHidden: '{count} columns hidden',
  columnsShown: '{count} columns shown',
  lastColumn: 'The last visible column cannot be hidden',
  columnMoved: '{column} moved to position {position} of {count}',
  chooserSearch: 'Search columns',
  /** Announced when an aggregate is chosen for a column. */
  aggregateChosen: '{column}: {aggregate}',
  aggregateNone: '{column}: no aggregate',
} as const;
