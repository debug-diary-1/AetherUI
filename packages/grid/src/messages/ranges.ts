/**
 * Messages of cell ranges, the clipboard and exports.
 * Registered by: ranges.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const rangesMessages = {
  // Counted things, used inside other messages.
  nRows: '{count} rows',
  'nRows#one': '{count} row',
  nColumns: '{count} columns',
  'nColumns#one': '{count} column',
  cutTooMany: 'Too many cells are selected to cut at once; the limit is {limit}',
  cutFailed: 'Cut failed: the browser did not allow access to the clipboard; nothing was cleared',
  cutChanged: 'Copied; the selection changed meanwhile, so nothing was cleared',
  cutDone: 'Cut {cells}',
  cutRequested: 'Copied {cells}; {count} changes requested',
  'cutRequested#one': 'Copied {cells}; {count} change requested',
  cutReadOnly: '{text}; {count} cannot be edited and were left',
  'cutReadOnly#one': '{text}; {count} cannot be edited and was left',
  cutRequired: '{text}; {count} must have a value',
  selectionCleared: 'Selection cleared',
  rangeSelected: '{rows} by {columns} selected',
  copied: 'Copied {rows} and {columns}',
  copyFailed: 'Copy failed: the browser did not allow access to the clipboard',
  copyTruncated: 'Copied the first {count} rows; the selection is too large to copy whole',
  pasteLimited: 'Paste was limited to {count} cells',
  pasted: '{cells} pasted',
  pastedSkipped: '{cells} pasted; {count} could not be changed',
  pasteRejected: '{count} pasted values do not fit the column and were skipped',
  'pasteRejected#one': '{count} pasted value does not fit the column and was skipped',
  /** The line under every page of a PDF. */
  pdfPage: 'Page {page} of {pages}',
  pdfReplaced: 'Exported to PDF; {count} characters are not in its fonts and were written as ?',
  'pdfReplaced#one': 'Exported to PDF; {count} character is not in its fonts and was written as ?',
  pdfUnshaped:
    'Exported to PDF; {count} characters of scripts that need shaping are not drawn as they are written',
  'pdfUnshaped#one':
    'Exported to PDF; {count} character of a script that needs shaping is not drawn as it is written',
  notesColumn: 'Notes',
  noteLine: '{column}: {text}',
  noteLineBy: '{column}: {text} ({author})',
} as const;
