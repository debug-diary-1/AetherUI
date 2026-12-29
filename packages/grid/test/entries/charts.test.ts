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

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

smoke('charts', [], async (grid) => {
  grid.charting = true;
  await grid.whenIdle();
  expect(grid.charts).to.deep.equal([]);

  // A chart in each place: under the rows, beside them and floating. The panels are cells of
  // the chrome row, so the entry has to bring the rules of that row as well as its own.
  const root = grid.shadowRoot!;
  const base = { category: 'name', series: ['amount'], table: true };
  grid.createChart({ ...base, type: 'column', id: 'below' });
  grid.createChart({ ...base, type: 'pie', id: 'side', placement: 'side' });
  grid.createChart({ ...base, type: 'pie', id: 'dialog', placement: 'dialog' });
  for (let turn = 0; turn < 100 && root.querySelectorAll('.chart-mark').length === 0; turn++) {
    await grid.whenIdle();
    await frame();
  }
  await grid.whenIdle();
  for (const id of ['below', 'side', 'dialog']) {
    const panel = root.querySelector(`.chart[data-chart-id="${id}"]`)!;
    expect(panel.querySelectorAll('.chart-mark').length, `marks of ${id}`).to.be.greaterThan(0);
    panel.querySelector<HTMLElement>('.chart-tools button')?.click();
  }
  await grid.whenIdle();
  for (const name of ['chrome', 'chrome-foot', 'chart-dock', 'chart-dialog', 'chart-legend-item'])
    expect(root.querySelector(`.${name}`), name).to.exist;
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
