/**
 * Messages of the names of the aggregate functions.
 * Registered by: charts, column-menu, grouping, pivot, remote, side-bar.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const aggregatesMessages = {
  aggSum: 'sum',
  aggAvg: 'average',
  aggMin: 'minimum',
  aggMax: 'maximum',
  aggCount: 'count',
  aggCountDistinct: 'distinct count',
  aggFirst: 'first',
  aggLast: 'last',
} as const;
