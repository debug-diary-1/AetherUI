/**
 * Messages of the chart entries of the context menu.
 * Registered by: charts, context-find-notes.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const chartMenuMessages = {
  chartTypeColumn: 'Columns',
  chartTypeBar: 'Bars',
  chartTypeLine: 'Lines',
  chartTypeArea: 'Areas',
  chartTypePie: 'Pie',
  chartTypeDonut: 'Donut',
  chartTypeScatter: 'Scatter',
  chartCreated: 'Chart added',
  chartRemoved: 'Chart removed',
  chartTooMany: 'A grid shows at most {count} charts; remove one first',
  chartNoNumbers: 'Select cells of at least one number column to chart them',
} as const;
