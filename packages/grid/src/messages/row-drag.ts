/**
 * Messages of rows dragged within a grid or to another.
 * Registered by: row-features, row-transfer.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const rowDragMessages = {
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
} as const;
