/**
 * Messages of sorting, pinning and sizing a column from a menu.
 * Registered by: column-menu, context-find-notes.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const columnActionsMessages = {
  menuSortAscending: 'Sort ascending',
  menuSortDescending: 'Sort descending',
  menuClearSort: 'Clear sort',
  menuPinLeft: 'Pin left',
  menuPinRight: 'Pin right',
  menuUnpin: 'Unpin',
  menuGroup: 'Group by this column',
  menuUngroup: 'Ungroup',
  menuAutoSize: 'Auto-size this column',
  columnPinnedLeft: '{column} pinned left',
  columnPinnedRight: '{column} pinned right',
  columnUnpinned: '{column} unpinned',
} as const;
