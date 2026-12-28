/**
 * Messages of cell editing.
 * Registered by: editing.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const editingMessages = {
  editDateIncomplete: 'Enter a complete date',
  editNotStored: 'The value could not be stored',
  editTooManyToClear: 'Too many cells are selected to clear at once; the limit is {max}',
  editReadOnly: 'The cell is read-only',
  editInvalid: '{column}: {message}. Press Escape to discard the change.',
  editNotChanged: '{column}: the value could not be changed',
  editAbandoned: '{column}: editing ended because the cell is no longer shown',
  editUndo: 'Undo: {cells} restored',
  editRedo: 'Redo: {cells} changed',
  editCleared: '{cells} cleared',
  editClearedRefused: '{cells} cleared; {count} must have a value',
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
} as const;
