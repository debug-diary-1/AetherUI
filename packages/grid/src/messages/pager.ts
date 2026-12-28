/**
 * Messages of the pager.
 * Registered by: pagination, remote.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const pagerMessages = {
  // Pagination. The "Open" texts are for a server that has not said how many rows there are.
  pagerLabel: 'Pagination',
  pagerPageSize: 'Rows per page',
  pagerAuto: 'Fit',
  pagerRows: '{first}–{last} of {total}',
  pagerRowsOpen: '{first}–{last}',
  pagerNoRows: 'No rows to page',
  pagerPage: 'Page',
  pagerOf: 'of {pages}',
  pagerFirst: 'First page',
  pagerPrevious: 'Previous page',
  pagerNext: 'Next page',
  pagerLast: 'Last page',
  pagerAnnounce: 'Page {page} of {pages}, rows {first} to {last} of {total}',
  pagerAnnounceOpen: 'Page {page}',
} as const;
