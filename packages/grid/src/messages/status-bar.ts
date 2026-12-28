/**
 * Messages of the status bar.
 * Registered by: status-bar.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const statusBarMessages = {
  statusRows: 'Rows',
  statusLoaded: 'Loaded',
  statusFiltered: 'Filtered',
  statusSelected: 'Selected',
  statusCount: 'Count',
  statusSum: 'Sum',
  statusAvg: 'Average',
  statusMin: 'Min',
  statusMax: 'Max',
  /** The dates among the selected cells: how many, and the first and the last in time. */
  statusDates: 'Dates',
  statusEarliest: 'Earliest',
  statusLatest: 'Latest',
  /** Label and value of the note that the numbers cover a part of the selected cells. */
  statusTruncatedLabel: 'Of the first',
  statusTruncatedValue: '{cells} cells',
  statusPartialLabel: 'Of',
  statusPartialValue: 'the loaded rows',
  statusAnnounce:
    'Selected numbers: count {count}, sum {sum}, average {avg}, minimum {min}, maximum {max}',
  statusAnnounceDates: 'Selected dates: count {count}, earliest {earliest}, latest {latest}',
  statusAnnounceTruncated: '{text}, of the first {cells} cells',
  statusAnnouncePartial: '{text}, of the loaded rows',
} as const;
