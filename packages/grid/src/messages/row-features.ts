/**
 * Messages of row dragging, row numbers and cell tooltips.
 * Registered by: row-features.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const rowFeaturesMessages = {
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
} as const;
