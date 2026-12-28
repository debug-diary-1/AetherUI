/**
 * Messages of group rows.
 * Registered by: grouping, pivot, remote.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const groupsMessages = {
  groupEmpty: '(empty)',
  /** `emptyValues: 'sql'`: the group of rows whose text is empty (not missing). */
  groupEmptyText: '(empty text)',
  groupLabel: '{column}: {value}',
  groupCount: '({count})',
  aggregateLabel: '{column} {aggregate}: ',
  allGroupsExpanded: 'All groups expanded',
  allGroupsCollapsed: 'All groups collapsed',
  allRowsExpanded: 'All rows expanded',
  allRowsCollapsed: 'All rows collapsed',
} as const;
