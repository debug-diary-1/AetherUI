/**
 * Messages of server-side rows.
 * Registered by: remote.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const remoteMessages = {
  remoteLoading: 'Loading rows',
  remoteLoaded: 'Rows loaded',
  remoteFailed: 'Rows {from} to {to} could not be loaded',
  remoteError: 'These rows could not be loaded.',
  remoteErrorWith: 'These rows could not be loaded: {message}',
  remoteRetry: 'Retry',
  remoteTimeout: 'The server did not answer in time',
  serverNoGroups: 'The answer held no groups.',
  serverOpenLimit: 'At most {limit} rows can be open at once. Close some first.',
} as const;
