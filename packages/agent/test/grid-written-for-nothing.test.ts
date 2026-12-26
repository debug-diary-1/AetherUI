import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction } from '../src/index';

defineAeGrid();

/**
 * What a document writes and the grid would ignore, or draw as something else, without a
 * word: the validator refuses it, and what it accepts the grid holds as written.
 */
const columns = [
  { id: 'id', header: 'Order' },
  { id: 'region', header: 'Region' },
  { id: 'day', header: 'Day', type: 'date' },
  { id: 'amount', header: 'Amount', type: 'number' },
  { id: 'units', header: 'Units', type: 'number' },
];
const data = [
  { id: 'o-1', region: 'North', day: '2025-01-03', amount: 1200, units: 3 },
  { id: 'o-2', region: 'North', day: '2025-01-17', amount: 560, units: 2 },
  { id: 'o-3', region: 'South', day: '2025-02-02', amount: 2310, units: 7 },
  { id: 'o-4', region: 'South', day: '2025-03-09', amount: 90, units: 1 },
  { id: 'o-5', region: 'West', day: '2025-03-21', amount: 4100, units: 9 },
];
const base = { ariaLabel: 'Orders', rowId: 'id', columns, data };
const pivot = { rows: [{ column: 'region' }], values: [{ column: 'amount', aggregate: 'sum' }] };

const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-grid', props, ...extra },
});
function rejection(input: unknown): string {
  const result = validateAgentUi(input);
  return result.ok ? '' : result.issues.map((issue) => `${issue.code} ${issue.path}`).join('; ');
}
function messages(input: unknown): string {
  const result = validateAgentUi(input);
  return result.ok ? '' : result.issues.map((issue) => issue.message).join(' | ');
}
const at = (path: string) => `$.root.props.${path}`;
const refused = (props: Record<string, unknown>) => rejection(grid({ ...base, ...props }));
const said = (props: Record<string, unknown>) => messages(grid({ ...base, ...props }));
const chart = (extra: Record<string, unknown> = {}) => ({
  id: 'by-region',
  category: 'region',
  series: ['amount'],
  ...extra,
});
const one = (extra: Record<string, unknown>) => refused({ charts: [chart(extra)] });

describe('@aetherui-kit/agent with <ae-grid>: a document gets what it wrote', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:600px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;

  async function direct(props: Record<string, unknown>): Promise<AeGrid> {
    const element = document.createElement('ae-grid') as AeGrid;
    Object.assign(element, { ...base, ...props });
    surface.append(element);
    await element.whenIdle();
    return element;
  }

  async function render(input: unknown, actions: AgentUiAction[] = []) {
    const rendered = renderAgentUi(surface, input, {
      allowedComponents: ['ae-grid'],
      onAction: (action) => actions.push(action),
    });
    const element = rendered.element as AeGrid;
    await element.whenIdle();
    return { rendered, element };
  }

  describe('pages', () => {
    it('refuses the page of a view in a grid that shows no pages', async () => {
      const page = { pagination: { page: 2 } };
      expect(refused({ view: page })).to.equal(`invalid-property ${at('view.pagination')}`);
      expect(said({ view: page })).to.contain('"view.pagination" needs "pagination" to be set');
      expect(refused({ pagination: false, view: page })).to.equal(
        `invalid-property ${at('view.pagination')}`,
      );
      expect(refused({ pagination: true, view: page })).to.equal('');
      expect(refused({ pagination: { pageSize: 2 }, view: page })).to.equal('');
      expect(refused({ view: { sort: [{ column: 'amount', direction: 'asc' }] } })).to.equal('');
      // What the grid does with it: nothing, without paging; the page, with it.
      expect((await direct({ view: page })).getPage()).to.equal(null);
      const paged = await direct({ pagination: { pageSize: 2 }, view: page });
      expect(paged.getPage()?.page).to.equal(2);
    });

    it('shows the page of the view of a document', async () => {
      const { element } = await render(
        grid({ ...base, pagination: { pageSize: 2 }, view: { pagination: { page: 3 } } }),
      );
      expect(element.getPage()?.page).to.equal(3);
      const pager = shadow(element).querySelector('[part~="pager"]');
      expect(pager?.getAttribute('role')).to.equal('group');
    });
  });

  describe('charts', () => {
    it('refuses a chart of the pivot in a grid without a pivot', async () => {
      const ofPivot = { id: 'totals', source: 'pivot' };
      expect(refused({ charts: [ofPivot] })).to.equal(`invalid-property ${at('charts[0].source')}`);
      expect(said({ charts: [ofPivot] })).to.contain(
        'source: "pivot" in "charts" needs "pivot.rows" and "pivot.values", or "view.pivot.rows" and "view.pivot.values" to be set',
      );
      expect(refused({ charts: [chart(), ofPivot] })).to.equal(
        `invalid-property ${at('charts[1].source')}`,
      );
      expect(refused({ view: { charts: [ofPivot] } })).to.equal(
        `invalid-property ${at('view.charts[0].source')}`,
      );
      expect(refused({ pivot: null, charts: [ofPivot] })).to.equal(
        `invalid-property ${at('charts[0].source')}`,
      );
      // A pivot without row groups has no categories, one without values no series.
      const missing = `invalid-property ${at('charts[0].source')}`;
      expect(refused({ pivot: {}, charts: [ofPivot] })).to.equal(missing);
      expect(refused({ pivot: { rows: pivot.rows }, charts: [ofPivot] })).to.equal(missing);
      expect(refused({ pivot: { values: pivot.values }, charts: [ofPivot] })).to.equal(missing);
      expect(refused({ pivot: { ...pivot, rows: [] }, charts: [ofPivot] })).to.equal(missing);
      expect(refused({ pivot, charts: [ofPivot] })).to.equal('');
      expect(refused({ view: { pivot, charts: [ofPivot] } })).to.equal('');
      expect(refused({ pivot, view: { charts: [ofPivot] } })).to.equal('');
      // A pivot that is refused itself is not reported a second time as missing.
      expect(refused({ pivot: 'by region', charts: [ofPivot] })).to.equal(
        `invalid-property ${at('pivot')}`,
      );
      // The grid: an empty chart without the pivot or one of its halves, the totals with both.
      for (const props of [{}, { pivot: {} }, { pivot: { rows: pivot.rows } }]) {
        const empty = await (await direct({ ...props, charts: [ofPivot] })).getChartData('totals');
        expect(
          (empty?.categories.length ?? 0) * (empty?.series.length ?? 0),
          JSON.stringify(props),
        ).to.equal(0);
      }
      const noRows = await (
        await direct({ pivot: { values: pivot.values }, charts: [ofPivot] })
      ).getChartData('totals');
      expect(noRows?.categories ?? []).to.deep.equal([]);
      const { element } = await render(grid({ ...base, pivot, charts: [ofPivot] }));
      const drawn = await element.getChartData('totals');
      expect(drawn?.categories).to.deep.equal(['North', 'South', 'West']);
      expect(drawn?.series[0].values).to.deep.equal([1760, 2400, 4100]);
    });

    it('takes a time axis for dates and refuses it where the grid would not draw one', async () => {
      const timed = (extra: Record<string, unknown> = {}) =>
        chart({ category: 'day', axis: 'time', type: 'line', ...extra });
      expect(one(timed())).to.equal('');
      expect(one(timed({ type: 'area' }))).to.equal('');
      expect(one(timed({ type: 'column' }))).to.equal('');
      // A column chart when the type is left out.
      expect(
        refused({ charts: [{ id: 'c', category: 'day', series: ['amount'], axis: 'time' }] }),
      ).to.equal('');
      expect(one(timed({ axis: 'category' }))).to.equal('');
      expect(one(timed({ axis: 'hours' }))).to.equal(`invalid-property ${at('charts[0].axis')}`);
      for (const type of ['bar', 'pie', 'donut', 'scatter']) {
        expect(one(timed({ type })), type).to.equal(
          `conflicting-properties ${at('charts[0].axis')}`,
        );
      }
      expect(said({ charts: [chart(timed({ type: 'bar' }))] })).to.contain(
        '"axis" cannot be set together with "type" here: a time axis is for the chart types',
      );
      // Not a date column, or no category at all.
      expect(one(timed({ category: 'region' }))).to.equal(
        `invalid-property ${at('charts[0].axis')}`,
      );
      expect(said({ charts: [timed({ category: 'region' })] })).to.contain(
        '"category" must name a column with type: "date"',
      );
      expect(refused({ charts: [{ id: 'c', series: ['amount'], axis: 'time' }] })).to.equal(
        `invalid-property ${at('charts[0].axis')}`,
      );
      // A chart of the pivot has names for categories.
      expect(refused({ pivot, charts: [{ id: 'p', source: 'pivot', axis: 'time' }] })).to.equal(
        `conflicting-properties ${at('charts[0].axis')}`,
      );
      // Columns the application supplies: only what does not depend on them is checked.
      expect(
        rejection(grid({ ariaLabel: 'Orders', charts: [timed({ category: 'anything' })] })),
      ).to.equal('');

      // The grid: dates stand at their moments, and anything else is shown side by side.
      const { element } = await render(grid({ ...base, charts: [timed()] }));
      expect(element.charts).to.deep.equal([
        { id: 'by-region', type: 'line', category: 'day', series: ['amount'], axis: 'time' },
      ]);
      const model = await element.getChartData('by-region');
      expect(model?.times).to.have.length(5);
      expect(model?.times?.[0]).to.equal(Date.parse('2025-01-03T00:00:00'));
      const names = await (
        await direct({ charts: [timed({ category: 'region' })] })
      ).getChartData('by-region');
      expect(names?.times).to.equal(undefined);
      const bars = await (
        await direct({ charts: [timed({ type: 'bar' })] })
      ).getChartData('by-region');
      expect(bars?.times).to.equal(undefined);
    });

    it('reads a chart back as it was written, without the keys at their defaults', async () => {
      const written = chart({ type: 'column', axis: 'category', filterByCategory: false });
      expect(refused({ charts: [written] })).to.equal('');
      const { element } = await render(grid({ ...base, charts: [written] }));
      expect(element.charts).to.deep.equal([
        { id: 'by-region', category: 'region', series: ['amount'] },
      ]);
      expect(element.view.charts).to.deep.equal(element.charts);
    });

    it('lets a click on a value filter the grid where a chart groups all rows', async () => {
      expect(one({ filterByCategory: true })).to.equal('');
      expect(one({ filterByCategory: 'yes' })).to.equal(
        `invalid-property ${at('charts[0].filterByCategory')}`,
      );
      const conflict = `conflicting-properties ${at('charts[0].filterByCategory')}`;
      expect(one({ filterByCategory: true, type: 'scatter', category: 'units' })).to.equal(
        conflict,
      );
      expect(one({ filterByCategory: true, aggregate: 'none' })).to.equal(conflict);
      expect(one({ filterByCategory: true, rows: { start: 0, end: 2 } })).to.equal(conflict);
      expect(one({ filterByCategory: true, rows: null })).to.equal('');
      expect(one({ filterByCategory: false, aggregate: 'none' })).to.equal('');
      expect(
        refused({ pivot, charts: [{ id: 'p', source: 'pivot', filterByCategory: true }] }),
      ).to.equal(conflict);
      expect(said({ charts: [chart({ filterByCategory: true, aggregate: 'none' })] })).to.contain(
        '"filterByCategory" cannot be set together with "aggregate" here',
      );
      // Without a category there is nothing to filter by.
      expect(
        refused({ charts: [{ id: 'c', series: ['amount'], filterByCategory: true }] }),
      ).to.equal(`invalid-property ${at('charts[0].filterByCategory')}`);

      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          { ...base, charts: [chart({ filterByCategory: true })] },
          { actions: { 'ae-grid-filter': 'orders-filtered' } },
        ),
        actions,
      );
      expect(element.charts[0].filterByCategory).to.equal(true);
      const marks = [
        ...shadow(element).querySelectorAll<SVGElement>(
          '[data-chart-id="by-region"] [part~="chart-mark"]',
        ),
      ];
      expect(marks.map((mark) => mark.getAttribute('aria-label'))).to.deep.equal([
        'North, Amount: 1760',
        'South, Amount: 2400',
        'West, Amount: 4100',
      ]);
      marks[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      await element.whenIdle();
      expect(element.rowCount).to.equal(2);
      expect(element.view.filters).to.have.property('region');
      expect(actions.map((action) => action.actionId)).to.deep.equal(['orders-filtered']);
      // The chart keeps the categories there are to choose from.
      expect((await element.getChartData('by-region'))?.categories).to.deep.equal([
        'North',
        'South',
        'West',
      ]);
    });

    it('refuses a pie of several series, of which the grid draws the first', async () => {
      const pie = (extra: Record<string, unknown> = {}) =>
        chart({ type: 'pie', series: ['amount', 'units'], ...extra });
      expect(one(pie())).to.equal(`invalid-property ${at('charts[0].series[1]')}`);
      expect(said({ charts: [pie({ type: 'donut' })] })).to.contain(
        'A donut chart draws one series, the first of "series" that "hiddenSeries" does not list: "amount" would be drawn and 1 more left out',
      );
      expect(one(pie({ series: ['amount'] }))).to.equal('');
      // A series the document hides is not one it asked to see.
      expect(one(pie({ hiddenSeries: ['amount'] }))).to.equal('');
      expect(one(pie({ series: ['amount', 'units', 'id'], aggregate: 'count' }))).to.equal(
        `invalid-property ${at('charts[0].series[1]')}`,
      );
      expect(one(pie({ type: 'column' }))).to.equal('');
      // A pie of the pivot that names no series gets the pivot's: one, or it is refused.
      const several = { rows: pivot.rows, values: [...pivot.values, { column: 'units' }] };
      const pivotPie = { id: 'totals', source: 'pivot', type: 'pie' };
      expect(refused({ pivot, charts: [pivotPie] })).to.equal('');
      expect(refused({ pivot: several, charts: [pivotPie] })).to.equal(
        `invalid-property ${at('charts[0].type')}`,
      );
      expect(
        refused({
          view: { pivot: { ...pivot, columns: [{ column: 'day' }] }, charts: [pivotPie] },
        }),
      ).to.equal(`invalid-property ${at('view.charts[0].type')}`);
      expect(refused({ pivot: several, charts: [{ ...pivotPie, type: 'bar' }] })).to.equal('');
      const ofSeveral = await (
        await direct({ pivot: several, charts: [pivotPie] })
      ).getChartData('totals');
      expect(ofSeveral?.series.map((series) => series.hidden)).to.deep.equal([false, true]);
      // The grid: the second series is there and not drawn.
      const model = await (await direct({ charts: [pie()] })).getChartData('by-region');
      expect(model?.series.map((series) => [series.id, series.hidden])).to.deep.equal([
        ['amount', false],
        ['units', true],
      ]);
      const hidden = await (
        await direct({ charts: [pie({ hiddenSeries: ['amount'] })] })
      ).getChartData('by-region');
      expect(hidden?.series.map((series) => [series.id, series.hidden])).to.deep.equal([
        ['amount', true],
        ['units', false],
      ]);
    });
  });

  describe('what only the page can pass', () => {
    it('refuses the keys of sparkline points with an x, which a row of a document cannot hold', () => {
      const cell = (extra: Record<string, unknown>) =>
        refused({
          columns: [...columns, { id: 'trend', cell: { kind: 'sparkline', ...extra } }],
          data: [{ id: 'o-1', trend: '3, 5, 4' }],
        });
      expect(cell({ variant: 'column', points: ['max'], axis: true, tooltip: false })).to.equal('');
      for (const [key, value] of [
        ['xKey', 'at'],
        ['yKey', 'value'],
        ['xAxis', 'time'],
        ['timeZone', 'Europe/Oslo'],
      ]) {
        expect(cell({ [key]: value }), key).to.equal(
          `unknown-property ${at(`columns[5].cell.${key}`)}`,
        );
      }
      expect(
        said({
          columns: [...columns, { id: 'trend', cell: { kind: 'sparkline', xAxis: 'time' } }],
        }),
      ).to.contain('The key "xAxis" cannot be set by a document. It reads points with an x');
      // A list in a cell is not a value of a document.
      expect(
        refused({
          columns: [...columns, { id: 'trend', cell: { kind: 'sparkline' } }],
          data: [
            {
              id: 'o-1',
              trend: [
                [1, 2],
                [2, 3],
              ],
            },
          ],
        }),
      ).to.equal(`invalid-property ${at('data[0].trend')}`);
    });

    it('keeps the options of an export and its cancelable event with the page', () => {
      for (const name of ['font', 'boldFont', 'maxPages', 'tagged']) {
        expect(refused({ [name]: 1 }), name).to.equal(`unknown-property ${at(name)}`);
        expect(said({ [name]: 1 }), name).to.contain('An option of `exportPdf()`');
      }
      expect(
        refused({ contextMenu: { items: [{ id: 'pdf', label: 'PDF', maxPages: 9 }] } }),
      ).to.equal(`unknown-property ${at('contextMenu.items[0].maxPages')}`);
      expect(refused({ clipboardOptions: { font: 'x' } })).to.equal(
        `unknown-property ${at('clipboardOptions.font')}`,
      );
      const mapped = (event: string) =>
        rejection(grid({ ...base }, { actions: { [event]: 'exported' } }));
      expect(mapped('ae-grid-export-start')).to.equal(
        'unknown-event $.root.actions.ae-grid-export-start',
      );
      expect(mapped('ae-grid-export')).to.equal('');
    });
  });

  describe('rules between properties', () => {
    it('reads what a document holds once and decides on its own copy', () => {
      // A chart whose source answers "pivot" the first time and nothing after: the rule that
      // a chart of the pivot needs a pivot must see what the schema check saw.
      let reads = 0;
      const shifting = {
        id: 'totals',
        get source() {
          reads += 1;
          return reads === 1 ? 'pivot' : undefined;
        },
      };
      expect(rejection(grid({ ...base, charts: [shifting] }))).to.equal(
        `invalid-property ${at('charts[0].source')}`,
      );
      expect(reads).to.equal(1);

      const calls: string[] = [];
      const watched = new Proxy(
        { id: 'totals', source: 'pivot' },
        {
          get(target, key, receiver) {
            calls.push(String(key));
            return Reflect.get(target, key, receiver) as unknown;
          },
        },
      );
      expect(rejection(grid({ ...base, charts: [watched] }))).to.equal(
        `invalid-property ${at('charts[0].source')}`,
      );
      expect(calls.filter((key) => key === 'source')).to.have.length(1);

      // A view that throws when its page is read twice.
      let pages = 0;
      const view = {
        get pagination() {
          pages += 1;
          if (pages > 1) throw new Error('read twice');
          return { page: 2 };
        },
      };
      expect(rejection(grid({ ...base, view }))).to.equal(
        `invalid-property ${at('view.pagination')}`,
      );
      expect(pages).to.equal(1);
    });

    it('does not walk a list that is refused for its length', () => {
      const many = Array.from({ length: 100_000 }, (_, index) => ({
        id: `c${index}`,
        source: 'pivot',
      }));
      const result = validateAgentUi(grid({ ...base, charts: many }));
      expect(result.ok).to.equal(false);
      expect(
        result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`),
      ).to.deep.equal([`limit-exceeded ${at('charts')}`]);
    });
  });

  describe('the example of the catalog', () => {
    it('renders with pages and a chart', async () => {
      const catalog = (await (
        await fetch(new URL('../component-catalog.json', import.meta.url))
      ).json()) as {
        components: { tagName: string; agent?: { example?: unknown } }[];
      };
      const example = catalog.components.find((entry) => entry.tagName === 'ae-grid')?.agent
        ?.example as { root: { props: Record<string, unknown> } };
      expect(Object.keys(example.root.props)).to.include.members(['pagination', 'charts', 'view']);
      expect(rejection(example)).to.equal('');
      const { element } = await render(example);
      expect(element.getPage()?.pageSize).to.equal(25);
      expect(shadow(element).querySelector('[part~="pager"]')).to.not.equal(null);
      const model = await element.getChartData('amount-by-region');
      // The rows the view's filters leave: won, and at least 10,000.
      expect(model?.categories).to.deep.equal(['North', 'West']);
      expect(model?.series[0].values).to.deep.equal([49650, 12780]);
      const figure = shadow(element).querySelector('[data-chart-id="amount-by-region"]');
      expect(figure?.getAttribute('role')).to.equal('group');
      expect(element.getAttribute('aria-label')).to.equal('Sales by region, first quarter');
    });
  });
});
