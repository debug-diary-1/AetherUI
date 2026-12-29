/**
 * Messages of pivot mode.
 * Registered by: pivot.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const pivotMessages = {
  /** Header of a generated value column: the column's header and the name of the aggregate. */
  pivotValue: '{column} ({aggregate})',
  pivotTruncated: 'Pivot shows the first {shown} of {total} value columns.',
  pivotShown: 'Pivot: {rows} rows, {columns} value columns',
  pivotCleared: 'Pivot cleared',
} as const;
