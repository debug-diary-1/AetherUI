/**
 * Messages of the side bar.
 * Registered by: side-bar.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const sideBarMessages = {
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
} as const;
