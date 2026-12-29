/**
 * Messages of the fill handle and batch editing.
 * Registered by: sheet.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const sheetMessages = {
  filledSkipped:
    'Filled {cells}; {count} skipped because they are read-only or the value is not allowed',
  fillSkipped: '{count} cells cannot be filled',
  'fillSkipped#one': '{count} cell cannot be filled',
  fillLimited: 'Only the first {count} cells were filled',
  // Quick slice: a double click on the fill handle
  fillNothingBelow: 'Nothing to fill: the next row has no value beside the selection',
  pendingCell: 'Pending change',
  batchFull: 'No more than {max} cells can be pending; commit or discard the pending changes first',
  batchCommitted: '{cells} committed',
  batchCommittedRefused: '{cells} committed; {count} could not be written and are still pending',
  batchDiscarded: 'Pending changes discarded: {cells}',
  batchPivot: 'Pending changes cannot be committed while a pivot is shown',
  batchNotLoaded: 'The row is not loaded',
} as const;
