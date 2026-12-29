import { expect } from '@open-wc/testing';
import '../../src/features/charts';
import {
  columns,
  data,
  expectRulesForRenderedClasses,
  mount,
  part,
  rowCount,
  smoke,
} from './smoke';

void [columns, part, rowCount];

smoke('charts', [], async (grid) => {
  grid.charting = true;
  await grid.whenIdle();
  expect(grid.charts).to.deep.equal([]);
});

describe('ae-grid core + charts: chart values', () => {
  it('aggregates the series per category without the grouping feature', async () => {
    // A chart's numbers come from the pipeline's aggregation kernels, a pipeline part that this
    // entry registers itself.
    const grid = await mount();
    const id = grid.createChart({ type: 'column', category: 'name', series: ['amount'] }) as string;
    const chart = (await grid.getChartData(id))!;
    await grid.whenIdle();
    expect(chart.categories).to.have.length(7);
    const sums = chart.categories.map((category) =>
      data.filter((row) => row.name === category).reduce((sum, row) => sum + row.amount, 0),
    );
    expect(chart.series[0].values).to.deep.equal(sums);
    // The chart sits in the chrome row, whose rules this entry brings too.
    expectRulesForRenderedClasses(grid);
  });
});
