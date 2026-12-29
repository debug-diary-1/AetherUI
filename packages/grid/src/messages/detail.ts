/**
 * Messages of master/detail rows.
 * Registered by: detail.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const detailMessages = {
  detailShown: 'Details shown',
  detailHidden: 'Details hidden',
  detailLoading: 'Loading details',
  detailLoaded: 'Details loaded',
  detailError: 'The details could not be loaded.',
  detailErrorWith: 'The details could not be loaded: {message}',
  detailRetry: 'Retry',
} as const;
