import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction } from '../src/index';

defineAeGrid();

const columns = [
  { id: 'id', header: 'Order' },
  { id: 'region', header: 'Region' },
  { id: 'status', header: 'Status' },
  { id: 'amount', header: 'Amount', type: 'number' },
  { id: 'units', header: 'Units', type: 'number' },
];
const data = [
  { id: 'o-1', region: 'North', status: 'open', amount: 1200, units: 3 },
  { id: 'o-2', region: 'North', status: 'blocked', amount: 560, units: 2 },
  { id: 'o-3', region: 'South', status: 'closed', amount: 2310, units: 7 },
  { id: 'o-4', region: 'South', status: 'open', amount: 90, units: 1 },
  { id: 'o-5', region: 'West', status: 'open', amount: 4100, units: 9 },
];
const base = { ariaLabel: 'Orders', rowId: 'id', columns, data };

const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-grid', props, ...extra },
});

/** What a document is rejected with, as `code path`; empty when it is valid. */
function rejection(input: unknown): string {
  const result = validateAgentUi(input);
  return result.ok ? '' : result.issues.map((issue) => `${issue.code} ${issue.path}`).join('; ');
}
/** The messages a document is rejected with. */
function messages(input: unknown): string {
  const result = validateAgentUi(input);
  return result.ok ? '' : result.issues.map((issue) => issue.message).join(' | ');
}

const list = <T>(length: number, item: (index: number) => T): T[] =>
  Array.from({ length }, (_, i) => item(i));
const at = (path: string) => `$.root.props.${path}`;
const withColumn = (column: Record<string, unknown>) => ({
  columns: [...columns, { id: 'extra', ...column }],
});

describe('@aetherui-kit/agent with <ae-grid>: fourth wave', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:500px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;
  const rowIdsOf = (element: AeGrid) =>
    list(element.rowCount, (index) => element.getRow(index)?.rowId);

  /** A grid the page made itself, given `props` as they are: what the grid holds is read back. */
  async function direct(props: Record<string, unknown>): Promise<AeGrid> {
    const element = document.createElement('ae-grid') as AeGrid;
    Object.assign(element, { ...base, ...props });
    surface.append(element);
    await element.whenIdle();
    return element;
  }
  const refused = (props: Record<string, unknown>) => rejection(grid({ ...base, ...props }));
  const said = (props: Record<string, unknown>) => messages(grid({ ...base, ...props }));

  async function render(input: unknown, actions: AgentUiAction[] = []) {
    const rendered = renderAgentUi(surface, input, {
      allowedComponents: ['ae-grid'],
      onAction: (action) => actions.push(action),
    });
    const element = rendered.element as AeGrid;
    await element.whenIdle();
    return { rendered, element };
  }

  describe('assignment order', () => {
    it('shows the page of the view, the charts and the sort of one document', async () => {
      const { element } = await render(
        grid({
          ...base,
          pagination: { pageSize: 2 },
          charting: true,
          charts: [{ id: 'by-region', type: 'column', category: 'region', series: ['amount'] }],
          view: { sort: [{ column: 'amount', direction: 'desc' }], pagination: { page: 2 } },
        }),
      );
      const page = element.getPage();
      expect(page?.page).to.equal(2);
      expect(page?.pageCount).to.equal(3);
      expect(element.charts.map((chart) => chart.id)).to.deep.equal(['by-region']);
      const chart = await element.getChartData('by-region');
      // In the order of the rows on display: the largest amount first.
      expect(chart?.categories).to.deep.equal(['West', 'South', 'North']);
      expect(chart?.series[0].values).to.deep.equal([4100, 2400, 1760]);
      expect(element.view.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
      // The second page of the rows by amount, largest first.
      expect(page?.from).to.equal(3);
      expect(element.getRow(page?.firstRow ?? -1)?.rowId).to.equal('o-1');
    });

    it('keeps the page of the setting when the document has no view', async () => {
      const { element } = await render(
        grid({
          ...base,
          pagination: { pageSize: 2, page: 3 },
          sort: [{ column: 'amount', direction: 'asc' }],
          filters: { status: { kind: 'set', values: ['open', 'closed', 'blocked'] } },
        }),
      );
      expect(element.getPage()?.page).to.equal(3);
      expect(element.getRow(element.getPage()?.firstRow ?? -1)?.rowId).to.equal('o-5');
    });

    it('refuses a page in the setting next to a view, which would put the grid on page 1', () => {
      const document = grid({
        ...base,
        pagination: { pageSize: 2, page: 2 },
        view: { sort: [{ column: 'amount', direction: 'desc' }] },
      });
      expect(rejection(document)).to.equal(`conflicting-properties ${at('view')}`);
      expect(messages(document)).to.contain('view.pagination.page');
    });

    it('takes charts from the view or from the property, never both', async () => {
      const chart = { id: 'c1', type: 'pie', category: 'region', series: ['amount'] };
      const { element } = await render(grid({ ...base, view: { charts: [chart] } }));
      expect(element.charts.map((entry) => entry.id)).to.deep.equal(['c1']);
      expect(rejection(grid({ ...base, charts: [chart], view: { charts: [chart] } }))).to.equal(
        `conflicting-properties ${at('charts')}`,
      );
    });
  });

  describe('paging', () => {
    it('shows rows a page at a time with a pager a user can turn', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          { ...base, pagination: { pageSize: 2, pageSizes: [2, 4] } },
          { actions: { 'ae-grid-view-change': 'orders-view' } },
        ),
        actions,
      );
      expect(element.getPage()).to.include({ page: 1, pageCount: 3, pageSize: 2, from: 1, to: 2 });
      const pager = shadow(element).querySelector<HTMLElement>('[aria-label="Pagination"]');
      expect(pager, 'the pager is a labelled landmark').to.not.equal(null);
      const next = shadow(element).querySelector<HTMLButtonElement>('[data-go="next"]');
      expect(next?.getAttribute('aria-label') || next?.textContent).to.match(/next/i);
      next?.click();
      await element.whenIdle();
      expect(element.getPage()?.page).to.equal(2);
      // The page is part of the view, and the view change is what an application hears.
      const changes = actions.filter((action) => action.actionId === 'orders-view');
      const last = changes[changes.length - 1].detail as { view: { pagination: unknown } };
      expect(last.view.pagination).to.deep.equal({ page: 2 });
    });

    it('accepts every key of the setting and of the view', () => {
      expect(refused({ pagination: true })).to.equal('');
      expect(
        refused({
          pagination: {
            pageSize: 'auto',
            page: 1,
            pageSizes: false,
            pager: false,
            keepGroups: true,
          },
        }),
      ).to.equal('');
      expect(
        refused({
          pagination: { pageSize: 50 },
          view: { pagination: { page: 2, pageSize: 'auto' } },
        }),
      ).to.equal('');
      expect(refused({ pagination: { pageSize: 0 } })).to.equal(
        `limit-exceeded ${at('pagination.pageSize')}`,
      );
      expect(refused({ pagination: { pageSize: 'all' } })).to.equal(
        `invalid-property ${at('pagination.pageSize')}`,
      );
      expect(refused({ pagination: { pageSizes: true } })).to.equal(
        `invalid-property ${at('pagination.pageSizes')}`,
      );
      expect(refused({ pagination: { page: 0 } })).to.equal(
        `limit-exceeded ${at('pagination.page')}`,
      );
      expect(refused({ pagination: { rows: 5 } })).to.equal(
        `unknown-property ${at('pagination.rows')}`,
      );
    });

    it('refuses the names of the earlier draft and points to pagination', () => {
      for (const name of ['page', 'pageSize', 'pageInfo']) {
        expect(refused({ [name]: 2 }), name).to.equal(`unknown-property ${at(name)}`);
        expect(said({ [name]: 2 }), name).to.contain('`pagination: { page, pageSize }`');
      }
      for (const name of ['page', 'pageSize']) {
        expect(refused({ view: { [name]: 2 } }), name).to.equal(
          `unknown-property ${at(`view.${name}`)}`,
        );
        expect(said({ view: { [name]: 2 } }), name).to.contain(
          '`view.pagination: { page, pageSize }`',
        );
      }
      expect(refused({ remote: { pagination: { pageSize: 50 } } })).to.equal(
        `unknown-property ${at('remote')}`,
      );
      expect(said({ remote: { pagination: { pageSize: 50 } } })).to.contain('set `pagination`');
    });

    it("holds a page size and a list of sizes to the grid's limits", async () => {
      const big = 1_000_000;
      expect(refused({ pagination: { pageSize: big } })).to.equal('');
      expect(refused({ pagination: { pageSize: big + 1 } })).to.equal(
        `limit-exceeded ${at('pagination.pageSize')}`,
      );
      const kept = await direct({ pagination: { pageSize: big } });
      expect((kept.pagination as { pageSize: number }).pageSize).to.equal(big);
      const over = await direct({ pagination: { pageSize: big + 1 } });
      expect((over.pagination as { pageSize: number }).pageSize).to.not.equal(big + 1);

      const sizes = (count: number) => list(count, (index) => index + 1);
      expect(refused({ pagination: { pageSizes: sizes(20) } })).to.equal('');
      expect(refused({ pagination: { pageSizes: sizes(21) } })).to.equal(
        `limit-exceeded ${at('pagination.pageSizes')}`,
      );
      const twenty = await direct({ pagination: { pageSize: 1, pageSizes: sizes(20) } });
      expect((twenty.pagination as { pageSizes: number[] }).pageSizes).to.have.length(20);
      const more = await direct({ pagination: { pageSize: 1, pageSizes: sizes(21) } });
      expect((more.pagination as { pageSizes: number[] }).pageSizes).to.have.length(20);
    });
  });

  describe('filters and groups', () => {
    it('filters a column by a condition and a list of values at once', async () => {
      const { element } = await render(
        grid({
          ...base,
          columns: columns.map((column) =>
            column.id === 'amount' ? { ...column, filterMode: 'both' } : column,
          ),
          filters: {
            amount: {
              kind: 'combined',
              condition: { kind: 'number', op: 'gt', value: 100 },
              set: { kind: 'set', values: [1200, 90, 4100] },
            },
          },
        }),
      );
      expect(rowIdsOf(element)).to.deep.equal(['o-1', 'o-5']);
      expect(element.view.filters?.amount).to.deep.include({ kind: 'combined' });
    });

    it('keeps a combined filter to the column filters', () => {
      const combined = {
        kind: 'combined',
        condition: { kind: 'text', op: 'contains', value: 'o' },
        set: { kind: 'set', values: ['open'] },
      };
      expect(refused({ view: { filters: { status: combined } } })).to.equal('');
      expect(
        refused({ filters: { status: { ...combined, set: { kind: 'text', op: 'blank' } } } }),
      ).to.contain(`invalid-property ${at('filters.status.set.kind')}`);
      expect(refused({ filters: { status: { ...combined, condition: combined } } })).to.equal(
        `invalid-property ${at('filters.status.condition.kind')}`,
      );
      expect(refused({ filters: { status: { kind: 'combined', set: combined.set } } })).to.equal(
        `invalid-property ${at('filters.status.condition')}`,
      );
      expect(
        refused({ advancedFilter: { op: 'and', conditions: [{ column: 'status', ...combined }] } }),
      ).to.contain(`invalid-property ${at('advancedFilter.conditions[0].kind')}`);
      expect(refused(withColumn({ conditional: [{ when: combined, tone: 'danger' }] }))).to.contain(
        `invalid-property ${at('columns[5].conditional[0].when.kind')}`,
      );
      expect(refused(withColumn({ filterMode: 'list' }))).to.equal(
        `invalid-property ${at('columns[5].filterMode')}`,
      );
    });

    it('keeps the first groups of a level and holds the limit to the grid', async () => {
      const group = (limit: number) => [
        { column: 'region', orderBy: 'aggregate', orderColumn: 'amount', direction: 'desc', limit },
      ];
      const withSum = columns.map((column) =>
        column.id === 'amount' ? { ...column, aggregate: 'sum' } : column,
      );
      const { element } = await render(grid({ ...base, columns: withSum, group: group(2) }));
      const groups = list(element.rowCount, (index) => element.getRow(index)).filter(
        (row) => row?.kind === 'group',
      );
      expect(groups.map((row) => (row as { group?: { key: unknown } }).group?.key)).to.deep.equal([
        'West',
        'South',
      ]);

      const most = 1_000_000;
      expect(refused({ group: group(most) })).to.equal('');
      expect(refused({ group: group(most + 1) })).to.equal(
        `limit-exceeded ${at('group[0].limit')}`,
      );
      expect(refused({ group: group(0) })).to.equal(`limit-exceeded ${at('group[0].limit')}`);
      expect(refused({ group: [{ column: 'region', limit: 2, limitScope: 'level' }] })).to.equal(
        '',
      );
      expect(refused({ group: [{ column: 'region', limit: 2, limitScope: 'all' }] })).to.equal(
        `invalid-property ${at('group[0].limitScope')}`,
      );
      const kept = await direct({ columns: withSum, group: group(most) });
      expect(kept.group[0].limit).to.equal(most);
      const over = await direct({ columns: withSum, group: group(most + 1) });
      expect(over.group[0].limit).to.not.equal(most + 1);
    });

    it('refuses a limit in a pivot, which shows every group', () => {
      const pivot = (extra: Record<string, unknown>) => ({
        pivot: {
          rows: [{ column: 'region', ...extra }],
          values: [{ column: 'amount', aggregate: 'sum' }],
        },
      });
      expect(refused(pivot({}))).to.equal('');
      expect(refused(pivot({ limit: 3 }))).to.equal(
        `unknown-property ${at('pivot.rows[0].limit')}`,
      );
      expect(said(pivot({ limit: 3 }))).to.contain('A pivot shows every group');
    });
  });

  describe('merged cells', () => {
    const merging = (rowSpan: unknown, extra: Record<string, unknown> = {}) => ({
      columns: columns.map((column) => (column.id === 'region' ? { ...column, rowSpan } : column)),
      ...extra,
    });

    it('merges equal values over rows and lets a cell cover columns', async () => {
      const { element } = await render(
        grid({
          ...base,
          columns: columns.map((column) => {
            if (column.id === 'region') return { ...column, rowSpan: true };
            if (column.id === 'status') {
              return {
                ...column,
                colSpan: {
                  rules: [{ when: { kind: 'text', op: 'equals', value: 'blocked' }, span: 2 }],
                },
              };
            }
            return column;
          }),
        }),
      );
      expect(element.getCellSpan(1, 'region')).to.deep.equal({
        rowIndex: 0,
        columnId: 'region',
        rowSpan: 2,
        columnSpan: 1,
      });
      expect(element.getCellSpan(1, 'amount')).to.deep.include({
        columnId: 'status',
        columnSpan: 2,
      });
      expect(element.getCellSpan(0, 'amount')).to.deep.include({
        columnId: 'amount',
        columnSpan: 1,
      });
      // The merged cell says how many rows it covers to assistive technology.
      const cell = element.getCellElement(0, 'region') as HTMLElement;
      expect(cell.getAttribute('aria-rowspan')).to.equal('2');
    });

    it('accepts the settings of a merge and refuses what the grid would not read', () => {
      expect(refused(merging({ by: 'status', within: ['id'], blanks: true }))).to.equal('');
      expect(refused(merging(false))).to.equal('');
      expect(refused(merging('all'))).to.equal(`invalid-property ${at('columns[1].rowSpan')}`);
      expect(refused(merging({ by: 'a.__proto__.b' }))).to.equal(
        `unsafe-key ${at('columns[1].rowSpan.by')}`,
      );
      expect(refused(merging({ rows: 3 }))).to.equal(
        `unknown-property ${at('columns[1].rowSpan.rows')}`,
      );
      expect(refused(withColumn({ colSpan: 2 }))).to.equal('');
      expect(refused(withColumn({ colSpan: { field: 'units' } }))).to.equal('');
      expect(refused(withColumn({ colSpan: 0 }))).to.equal(
        `limit-exceeded ${at('columns[5].colSpan')}`,
      );
      expect(refused(withColumn({ colSpan: 1.5 }))).to.equal(
        `invalid-property ${at('columns[5].colSpan')}`,
      );
      expect(refused(withColumn({ colSpan: 2001 }))).to.equal(
        `limit-exceeded ${at('columns[5].colSpan')}`,
      );
      expect(said(withColumn({ colSpan: '2' }))).to.equal(
        'Value must be of type integer or object.',
      );
      expect(said({ pagination: { pageSize: {} } })).to.equal(
        'Value must be of type integer or string.',
      );
      expect(refused(withColumn({ colSpan: '2' }))).to.equal(
        `invalid-property ${at('columns[5].colSpan')}`,
      );
      expect(refused(withColumn({ colSpan: { rules: [{ span: 2 }] } }))).to.equal(
        `invalid-property ${at('columns[5].colSpan.rules[0].when')}`,
      );
      expect(
        refused(
          withColumn({
            colSpan: {
              rules: [{ when: { kind: 'text', op: 'matches', value: '(a+)+$' }, span: 2 }],
            },
          }),
        ),
      ).to.not.equal('');
    });

    it("reads as many 'within' fields and rules as the grid does", async () => {
      // Nine fields: the grid drops the ninth, so rows that differ only there would still merge.
      const keys = list(9, (index) => `k${index}`);
      const rows = [0, 1].map((row) => ({
        id: `r${row}`,
        region: 'North',
        ...Object.fromEntries(keys.map((key, index) => [key, index === 8 ? row : 'same'])),
      }));
      const spanned = (within: string[]) => ({
        data: rows,
        columns: [{ id: 'id' }, { id: 'region', rowSpan: { within } }],
      });
      expect(refused(spanned(keys.slice(0, 8)))).to.equal('');
      expect(refused(spanned(keys))).to.equal(`limit-exceeded ${at('columns[1].rowSpan.within')}`);
      const eight = await direct(spanned(keys.slice(0, 8)));
      expect(eight.getCellSpan(1, 'region')?.rowSpan).to.equal(2);
      const nine = await direct(spanned(keys));
      // As written the rows differ in k8 and would not merge; the grid merged them.
      expect(nine.getCellSpan(1, 'region')?.rowSpan).to.equal(2);

      // Twenty-one rules: the grid drops the last one, the only one that matches.
      const rules = (count: number) =>
        list(count, (index) => ({
          when: { kind: 'text', op: 'equals', value: index === count - 1 ? 'open' : `no-${index}` },
          span: 2,
        }));
      const ruled = (count: number) => ({
        columns: columns.map((column) =>
          column.id === 'status' ? { ...column, colSpan: { rules: rules(count) } } : column,
        ),
      });
      expect(refused(ruled(20))).to.equal('');
      expect(refused(ruled(21))).to.equal(`limit-exceeded ${at('columns[2].colSpan.rules')}`);
      expect((await direct(ruled(20))).getCellSpan(0, 'status')?.columnSpan).to.equal(2);
      expect((await direct(ruled(21))).getCellSpan(0, 'status')?.columnSpan).to.equal(1);
    });

    it('refuses merging columns and column span rules where the grid would cut a merged cell', () => {
      const rule = { when: { kind: 'text', op: 'equals', value: 'x' }, span: 2 };
      const sheet = (mergingColumns: number, rules: number, rowCount: number) => ({
        columns: [
          { id: 'id' },
          ...list(mergingColumns, (index) => ({ id: `m${index}`, rowSpan: { blanks: true } })),
          ...list(rules / 20, (index) => ({
            id: `s${index}`,
            colSpan: { rules: list(20, () => rule) },
          })),
        ],
        ...(rowCount === 0 ? {} : { data: list(rowCount, (index) => ({ id: `r${index}` })) }),
      });
      // The grid spends at most 262,144 checks on the rows of one merged cell: with 50 for
      // every row a cell covers 4,096 rows, with 70 it covers 2,048.
      expect(refused(sheet(10, 40, 4096))).to.equal('');
      expect(refused(sheet(10, 60, 2048))).to.equal('');
      expect(refused(sheet(10, 60, 2049))).to.equal(`limit-exceeded ${at('columns[1].rowSpan')}`);
      expect(said(sheet(10, 60, 2049))).to.contain(
        '70 checks for every row here: 10 to compare values',
      );
      expect(said(sheet(10, 60, 2049))).to.contain('covers at most 2,048 rows');
      expect(said(sheet(10, 60, 2049))).to.contain('use at most 64 checks for every row');
      // Columns that merge alone: 150 of them leave a merged cell 1,024 rows.
      expect(refused(sheet(150, 0, 1024))).to.equal('');
      expect(refused(sheet(150, 0, 1025))).to.equal(`limit-exceeded ${at('columns[1].rowSpan')}`);
      // Column spans alone cut no merged cell.
      expect(refused(sheet(0, 2000, 5000))).to.equal('');
      // Rows the application assigns: one merged cell may have to cover 8,192 of them.
      const unfilled = (mergingColumns: number, rules: number) =>
        grid({
          ariaLabel: 'Orders',
          rowId: 'id',
          columns: sheet(mergingColumns, rules, 0).columns,
        });
      expect(rejection(unfilled(12, 20))).to.equal('');
      expect(rejection(unfilled(13, 20))).to.equal(`limit-exceeded ${at('columns[1].rowSpan')}`);
      expect(messages(unfilled(13, 20))).to.contain(
        'The application assigns the rows, and a cell covers up to 8,192: use at most 32 checks',
      );
      // A field under `within` is one more value to compare, a `field` of a span one more test.
      const keyed = (within: number, withField: boolean) => ({
        columns: [
          { id: 'id', rowSpan: { within: list(within, () => 'region') } },
          { id: 'region' },
          {
            id: 'wide',
            colSpan: { ...(withField ? { field: 'n' } : {}), rules: list(20, () => rule) },
          },
        ],
        data: list(5000, (index) => ({ id: `r${index}` })),
      });
      expect(refused(keyed(8, false))).to.equal('');
      expect(refused(keyed(8, true))).to.equal('');
      expect(
        refused({
          ...keyed(8, true),
          columns: [
            ...keyed(8, true).columns,
            { id: 'more', rowSpan: true },
            { id: 'last', rowSpan: true },
            { id: 'over', rowSpan: true },
          ],
        }),
      ).to.equal(`limit-exceeded ${at('columns[0].rowSpan')}`);
    });

    it('agrees with the grid on the rows a merged cell covers', async function () {
      this.timeout(30000);
      // 5,000 rows with one value: the grid merges them into one cell while a row costs it at
      // most 32 checks, and cuts the cell at 4,096 rows from 33 on. The validator accepts the
      // first and refuses the second.
      const sheet = (spans: number) => ({
        columns: [
          { id: 'id' },
          { id: 'region', rowSpan: true },
          ...list(spans, (index) => ({ id: `w${index}`, colSpan: 2 })),
          { id: 'end' },
        ],
        data: list(5000, (index) => ({ id: `r${index}`, region: 'North' })),
      });
      expect(refused(sheet(31))).to.equal('');
      expect(refused(sheet(32))).to.equal(`limit-exceeded ${at('columns[1].rowSpan')}`);
      const whole = await direct(sheet(31));
      expect(whole.getCellSpan(4999, 'region')).to.deep.include({ rowIndex: 0, rowSpan: 5000 });
      whole.remove();
      const cut = await direct(sheet(32));
      expect(cut.getCellSpan(0, 'region')).to.deep.include({ rowIndex: 0, rowSpan: 4096 });
      expect(cut.getCellSpan(4999, 'region')).to.deep.include({ rowIndex: 4096, rowSpan: 904 });
    });

    it('agrees with the grid on the column span rules it reads', async function () {
      this.timeout(30000);
      const rule = { when: { kind: 'text', op: 'equals', value: 'wide' }, span: 2 };
      // 4,096 rules and fields in all: 204 columns would hold them, a document has 200 at
      // most, so the last columns carry a `field` as well.
      const sheet = (total: number) => {
        const wide = list(198, (index) => ({
          id: `w${index}`,
          colSpan: {
            rules: list(20, () => rule),
            ...(index < total - 20 * 198 - 20 ? { field: 'n' } : {}),
          },
        }));
        return {
          columns: [
            ...wide,
            { id: 'last', colSpan: { rules: list(20, () => rule) } },
            { id: 'end' },
          ],
          data: [{ id: 'r1', last: 'wide' }],
        };
      };
      expect(refused(sheet(4096))).to.equal('');
      expect(refused(sheet(4097))).to.equal(`limit-exceeded ${at('columns[198].colSpan')}`);
      expect(said(sheet(4097))).to.contain('at most 4,096 "colSpan" rules and fields in all');
      const read = await direct(sheet(4096));
      expect(read.getCellSpan(0, 'end')).to.deep.include({ columnId: 'last', columnSpan: 2 });
      read.remove();
      const ignored = await direct(sheet(4097));
      expect(ignored.getCellSpan(0, 'end')).to.deep.include({ columnId: 'end', columnSpan: 1 });
    });

    it('refuses a column that merges rows and spans columns at once', () => {
      const both = (rowSpan: unknown, colSpan: unknown) =>
        refused({ columns: [{ id: 'id' }, { id: 'region', rowSpan, colSpan }, { id: 'status' }] });
      const conflict = `conflicting-properties ${at('columns[1].colSpan')}`;
      expect(both(true, 2)).to.equal(conflict);
      expect(both({ blanks: true }, { field: 'n' })).to.equal(conflict);
      expect(both(true, { rules: [{ when: { op: 'blank' }, span: 2 }] })).to.equal(conflict);
      expect(
        said({ columns: [{ id: 'id' }, { id: 'region', rowSpan: true, colSpan: 2 }, { id: 'x' }] }),
      ).to.contain('"colSpan" cannot be set together with "rowSpan" here');
      // The off values merge and span nothing, so they are no conflict.
      expect(both(false, 2)).to.equal('');
      expect(both(true, 1)).to.equal('');
      // Two columns, one of each, are what the grid is for.
      expect(
        refused({
          columns: [{ id: 'id', rowSpan: true }, { id: 'region', colSpan: 2 }, { id: 'x' }],
        }),
      ).to.equal('');
    });
  });

  describe('charts', () => {
    const chart = (extra: Record<string, unknown> = {}) => ({
      id: 'by-region',
      type: 'column',
      category: 'region',
      series: ['amount'],
      ...extra,
    });

    it('draws a chart of the rows with a name and a table of its numbers', async () => {
      const { element } = await render(
        grid({
          ...base,
          charts: [chart({ series: ['amount', 'units'], title: 'Amount by region', table: true })],
        }),
      );
      const data = await element.getChartData('by-region');
      expect(data?.categories).to.deep.equal(['North', 'South', 'West']);
      expect(data?.series.map((series) => [series.id, ...series.values])).to.deep.equal([
        ['amount', 1760, 2400, 4100],
        ['units', 5, 8, 9],
      ]);
      await element.whenIdle();
      const figure = shadow(element).querySelector<HTMLElement>('[data-chart-id="by-region"]');
      expect(figure?.getAttribute('role')).to.equal('group');
      const heading = shadow(element).getElementById(figure?.getAttribute('aria-labelledby') ?? '');
      expect(heading?.textContent).to.contain('Amount by region');
      const table = figure?.querySelector('table');
      expect(table, 'the numbers are there as a table').to.not.equal(null);
      expect(
        [...(table?.querySelectorAll('th') ?? [])].map((cell) => cell.textContent?.trim()),
      ).to.include('North');
    });

    it('accepts every key of a chart and the charts of a view', () => {
      expect(
        refused({
          charting: true,
          charts: [
            chart({
              aggregate: 'avg',
              stack: 'stacked',
              order: 'value',
              maxCategories: 10,
              title: 'Average',
              placement: 'side',
              legend: false,
              labels: true,
              table: true,
              patterns: true,
              series: ['amount', 'units'],
              hiddenSeries: ['units'],
              rows: { start: 0, end: 3 },
              live: false,
            }),
            { id: 'count', type: 'pie', category: 'status', series: ['id'], aggregate: 'count' },
            { id: 'points', type: 'scatter', category: 'units', series: ['amount'] },
            { id: 'rows', type: 'line', series: ['amount'], aggregate: 'none', rows: null },
          ],
        }),
      ).to.equal('');
      expect(refused({ view: { charts: [chart()] } })).to.equal('');
      expect(
        refused({
          pivot: {
            rows: [{ column: 'region' }],
            columns: [{ column: 'status' }],
            values: [{ column: 'amount', aggregate: 'sum' }],
          },
          charts: [
            { id: 'totals', source: 'pivot' },
            { id: 'open', source: 'pivot', series: ['pivot:["open"]:amount:sum'] },
          ],
        }),
      ).to.equal('');
    });

    it('refuses a chart that would draw nothing or not what it names', () => {
      const one = (extra: Record<string, unknown>) => refused({ charts: [chart(extra)] });
      expect(
        refused({ charts: [{ type: 'column', category: 'region', series: ['amount'] }] }),
      ).to.equal(`invalid-property ${at('charts[0].id')}`);
      expect(refused({ charts: [chart(), chart()] })).to.equal(
        `duplicate-id ${at('charts[1].id')}`,
      );
      expect(one({ type: 'radar' })).to.equal(`invalid-property ${at('charts[0].type')}`);
      expect(one({ category: 'nowhere' })).to.equal(
        `unknown-reference ${at('charts[0].category')}`,
      );
      expect(one({ series: ['nowhere'] })).to.equal(
        `unknown-reference ${at('charts[0].series[0]')}`,
      );
      expect(one({ series: [] })).to.equal(`invalid-property ${at('charts[0].series')}`);
      expect(refused({ charts: [{ id: 'bare', type: 'column', category: 'region' }] })).to.equal(
        `invalid-property ${at('charts[0].series')}`,
      );
      expect(one({ series: ['amount', 'amount'] })).to.equal(
        `invalid-property ${at('charts[0].series[1]')}`,
      );
      expect(one({ series: ['status'] })).to.equal(`invalid-property ${at('charts[0].series[0]')}`);
      expect(one({ series: ['status'], aggregate: 'count' })).to.equal('');
      expect(one({ type: 'scatter' })).to.equal(`invalid-property ${at('charts[0].category')}`);
      expect(one({ series: ['pivot:total:amount:sum'] })).to.equal(
        `invalid-property ${at('charts[0].series[0]')}`,
      );
      // A chart of the pivot in a grid without one: nothing to draw.
      expect(one({ source: 'pivot' })).to.equal(`invalid-property ${at('charts[0].source')}`);
      expect(
        refused({
          pivot: { rows: [{ column: 'region' }], values: [{ column: 'amount' }] },
          charts: [chart({ source: 'pivot' })],
        }),
      ).to.equal(`invalid-property ${at('charts[0].series[0]')}`);
      expect(one({ rows: { start: 0 } })).to.equal(`invalid-property ${at('charts[0].rows.end')}`);
      expect(one({ rows: { start: -1, end: 2 } })).to.equal(
        `limit-exceeded ${at('charts[0].rows.start')}`,
      );
      expect(one({ onRender: 'alert(1)' })).to.equal(
        `unknown-property ${at('charts[0].onRender')}`,
      );
      // The same rules for the charts of a view, and without columns in the document.
      expect(refused({ view: { charts: [chart({ series: [] })] } })).to.equal(
        `invalid-property ${at('view.charts[0].series')}`,
      );
      expect(
        rejection(grid({ ariaLabel: 'Orders', charts: [chart({ series: ['status'] })] })),
      ).to.equal('');
      expect(rejection(grid({ ariaLabel: 'Orders', charts: [chart({ series: [] })] }))).to.equal(
        `invalid-property ${at('charts[0].series')}`,
      );
    });

    it("holds a list of charts and a chart's lists and texts to the grid's limits", async () => {
      const many = (count: number) => ({
        charts: list(count, (index) => chart({ id: `chart-${index}` })),
      });
      expect(refused(many(8))).to.equal('');
      expect(refused(many(9))).to.equal(`limit-exceeded ${at('charts')}`);
      expect((await direct(many(8))).charts).to.have.length(8);
      expect((await direct(many(9))).charts).to.have.length(8);

      const wide = (count: number) => ({
        columns: [...columns, ...list(count, (index) => ({ id: `n${index}`, type: 'number' }))],
        charts: [chart({ series: list(count, (index) => `n${index}`) })],
      });
      expect(refused(wide(50))).to.equal('');
      expect(refused(wide(51))).to.equal(`limit-exceeded ${at('charts[0].series')}`);
      expect((await direct(wide(50))).charts[0].series).to.have.length(50);
      expect((await direct(wide(51))).charts[0].series).to.have.length(50);

      const cut = (maxCategories: number) => ({ charts: [chart({ maxCategories })] });
      expect(refused(cut(2000))).to.equal('');
      expect(refused(cut(2001))).to.equal(`limit-exceeded ${at('charts[0].maxCategories')}`);
      expect(refused(cut(0))).to.equal(`limit-exceeded ${at('charts[0].maxCategories')}`);
      expect((await direct(cut(2000))).charts[0].maxCategories).to.equal(2000);
      expect((await direct(cut(2001))).charts[0].maxCategories).to.equal(2000);

      const titled = (length: number) => ({ charts: [chart({ title: 't'.repeat(length) })] });
      expect(refused(titled(200))).to.equal('');
      expect(refused(titled(201))).to.equal(`limit-exceeded ${at('charts[0].title')}`);
      expect((await direct(titled(200))).charts[0].title).to.have.length(200);
      expect((await direct(titled(201))).charts[0].title).to.have.length(200);

      const named = (length: number) => ({ charts: [chart({ id: 'i'.repeat(length) })] });
      expect(refused(named(64))).to.equal('');
      expect(refused(named(65))).to.equal(`limit-exceeded ${at('charts[0].id')}`);
      expect((await direct(named(64))).charts[0].id).to.have.length(64);
      expect((await direct(named(65))).charts[0].id).to.equal('chart-1');
      // A chart without an id is named by the grid, and a repeated id is replaced.
      expect(
        (await direct({ charts: [{ type: 'column', series: ['amount'] }] })).charts[0].id,
      ).to.equal('chart-1');
      expect(
        (await direct({ charts: [chart(), chart()] })).charts.map((entry) => entry.id),
      ).to.deep.equal(['by-region', 'chart-1']);
    });

    it('refuses a chart whose categories the grid would cut', async function () {
      this.timeout(20000);
      // 2,000 categories of two series are 4,000 values; of three, 6,000.
      const rows = list(2000, (index) => ({
        id: `r${index}`,
        name: `n${index}`,
        a: 1,
        b: 2,
        c: 3,
      }));
      const sheet = (series: string[]) => ({
        columns: [
          { id: 'id' },
          { id: 'name' },
          ...['a', 'b', 'c'].map((id) => ({ id, type: 'number' })),
        ],
        data: rows,
        charts: [{ id: 'all', type: 'line', category: 'name', series, maxCategories: 2000 }],
      });
      expect(refused(sheet(['a', 'b']))).to.equal('');
      expect(refused(sheet(['a', 'b', 'c']))).to.equal(`limit-exceeded ${at('charts[0]')}`);
      expect(said(sheet(['a', 'b', 'c']))).to.contain('asks for 6,000');
      const two = await (await direct(sheet(['a', 'b']))).getChartData('all');
      expect([two?.categories.length, two?.truncated]).to.deep.equal([2000, false]);
      const three = await (await direct(sheet(['a', 'b', 'c']))).getChartData('all');
      expect([three?.categories.length, three?.truncated]).to.deep.equal([1666, true]);
    });

    it('holds the charts of a document to the limits of the grid and no others', () => {
      const numbers = list(50, (index) => ({ id: `n${index}`, type: 'number' }));
      const full = (count: number, extra: Record<string, unknown> = {}) => ({
        columns: [...columns, ...numbers],
        charts: list(count, (index) =>
          chart({ id: `c${index}`, series: numbers.map((column) => column.id), ...extra }),
        ),
      });
      // Eight charts of 5,000 values each: the grid draws a chart of more than 250 values as
      // one path per series, so the document has no lower limit of its own.
      expect(refused(full(8))).to.equal('');
      expect(refused({ columns: full(8).columns, view: { charts: full(8).charts } })).to.equal('');
      expect(refused(full(9))).to.equal(`limit-exceeded ${at('charts')}`);
      expect(refused(full(8, { maxCategories: 101 }))).to.contain(
        `limit-exceeded ${at('charts[0]')}`,
      );
    });

    it('marks the points of a sparkline', async () => {
      const spark = (cell: Record<string, unknown>) => ({
        columns: [...columns, { id: 'trend', cell: { kind: 'sparkline', ...cell } }],
        data: data.map((row) => ({ ...row, trend: '3,5,-4,8' })),
      });
      const { element } = await render(
        grid({
          ...base,
          ...spark({ variant: 'column', points: ['min', 'max'], axis: true, tooltip: true }),
        }),
      );
      expect((element.getCellElement(0, 'trend') as HTMLElement).querySelector('svg')).to.not.equal(
        null,
      );
      expect(refused(spark({ points: true }))).to.equal('');
      expect(refused(spark({ points: ['first', 'last', 'min', 'max', 'negative'] }))).to.equal('');
      expect(refused(spark({ points: ['median'] }))).to.equal(
        `invalid-property ${at('columns[5].cell.points[0]')}`,
      );
      expect(refused(spark({ variant: 'pie' }))).to.equal(
        `invalid-property ${at('columns[5].cell.variant')}`,
      );
      expect(refused(spark({ points: list(16, () => 'min') }))).to.equal('');
      expect(refused(spark({ points: list(17, () => 'min') }))).to.equal(
        `limit-exceeded ${at('columns[5].cell.points')}`,
      );
    });

    it('offers the chart and PDF items of the cell menu', () => {
      expect(
        refused({
          charting: true,
          contextMenu: { items: ['exportPdf', 'chart', 'chartColumn', 'chartPie', 'chartScatter'] },
        }),
      ).to.equal('');
      expect(refused({ contextMenu: { items: ['chartRadar'] } })).to.not.equal('');
    });

    it('sets the switches of the fourth wave and the copy options', async () => {
      const { element } = await render(
        grid({
          ...base,
          rowDrop: true,
          fillHandle: true,
          fillDoubleClick: false,
          charting: true,
          clipboardOptions: { notes: true, spans: false },
        }),
      );
      expect([element.rowDrop, element.fillDoubleClick, element.charting]).to.deep.equal([
        true,
        false,
        true,
      ]);
      expect(element.clipboardOptions).to.deep.include({
        notes: true,
        spans: false,
        guardFormulas: true,
      });
      expect(refused({ rowDrop: 'yes' })).to.equal(`invalid-property ${at('rowDrop')}`);
    });

    it('refuses an image column in a grid that takes dropped rows', () => {
      const pictures = (extra: Record<string, unknown>) => ({
        columns: [...columns, { id: 'picture', cell: { kind: 'image' } }],
        ...extra,
      });
      expect(refused(pictures({}))).to.equal('');
      expect(refused(pictures({ rowDrop: false }))).to.equal('');
      expect(refused(pictures({ rowDrop: true }))).to.equal(`unsafe-url ${at('columns[5].cell')}`);
      expect(said(pictures({ rowDrop: true }))).to.contain('dropped row');
      expect(refused(pictures({ rowDrop: true, editMode: 'apply' }))).to.equal(
        `unsafe-url ${at('columns[5].cell')}`,
      );
      // A link is checked by the grid when it is drawn, whoever wrote the row.
      expect(
        refused({ columns: [...columns, { id: 'site', cell: { kind: 'link' } }], rowDrop: true }),
      ).to.equal('');
    });
  });

  describe('what only the page can do', () => {
    it('refuses every reference to a component of the page, with the reason', () => {
      const registered = 'code in the page registered';
      const cases: [Record<string, unknown>, string][] = [
        [
          withColumn({ editor: { kind: 'custom' } }),
          `invalid-property ${at('columns[5].editor.kind')}`,
        ],
        [
          withColumn({ editor: { kind: 'text', name: 'stars' } }),
          `unknown-property ${at('columns[5].editor.name')}`,
        ],
        [
          withColumn({ editor: { kind: 'text', params: { max: 5 } } }),
          `unknown-property ${at('columns[5].editor.params')}`,
        ],
        [
          withColumn({ headerCell: { kind: 'custom', name: 'unit' } }),
          `unknown-property ${at('columns[5].headerCell')}`,
        ],
        [
          withColumn({ filterPanel: { kind: 'custom', name: 'slider' } }),
          `unknown-property ${at('columns[5].filterPanel')}`,
        ],
        [
          withColumn({ cell: { kind: 'custom', name: 'stars' } }),
          `invalid-property ${at('columns[5].cell.kind')}`,
        ],
        [
          {
            filters: {
              amount: {
                kind: 'custom',
                name: 'slider',
                model: { min: 1 },
                filter: { kind: 'number', op: 'gt', value: 1 },
              },
            },
          },
          `invalid-property ${at('filters.amount.kind')}`,
        ],
        [
          {
            view: {
              filters: {
                amount: {
                  kind: 'custom',
                  name: 'slider',
                  model: null,
                  filter: { kind: 'number', op: 'gt', value: 1 },
                },
              },
            },
          },
          `invalid-property ${at('view.filters.amount.kind')}`,
        ],
        [
          {
            sideBar: {
              panels: ['columns', { kind: 'custom', name: 'notes', id: 'notes', label: 'Notes' }],
            },
          },
          `invalid-property ${at('sideBar.panels[1].kind')}`,
        ],
        [
          {
            contextMenu: {
              items: [
                { id: 'approve', label: 'Approve', content: { kind: 'custom', name: 'swatch' } },
              ],
            },
          },
          `unknown-property ${at('contextMenu.items[0].content')}`,
        ],
      ];
      for (const [props, expected] of cases) {
        expect(refused(props), expected).to.equal(expected);
        expect(said(props), expected).to.contain(registered);
      }
      for (const name of ['statusItems', 'overlays']) {
        const props = {
          [name]:
            name === 'overlays'
              ? { empty: { kind: 'custom', name: 'x' } }
              : [{ kind: 'custom', name: 'x' }],
        };
        expect(refused(props), name).to.equal(`unknown-property ${at(name)}`);
        expect(said(props), name).to.contain('can only be set by the host application');
      }
      for (const name of [
        'allowCustomCells',
        'allowCustomEditors',
        'allowCustomFilters',
        'allowCustomHeaders',
        'allowCustomToolPanels',
        'allowCustomStatusItems',
        'allowCustomMenuItems',
        'allowCustomOverlays',
      ]) {
        expect(refused({ [name]: true }), name).to.equal(`unknown-property ${at(name)}`);
        expect(said({ [name]: true }), name).to.contain('can only be set by the host application');
      }
    });

    it('never hands a document to a component the page registered', async () => {
      // The page registered an editor and a filter; the grid of a document has no switch on.
      const element = document.createElement('ae-grid') as AeGrid;
      expect(element.allowCustomEditors).to.equal(false);
      const { element: rendered } = await render(grid({ ...base }));
      for (const name of [
        'allowCustomCells',
        'allowCustomEditors',
        'allowCustomFilters',
        'allowCustomHeaders',
        'allowCustomToolPanels',
        'allowCustomStatusItems',
        'allowCustomMenuItems',
        'allowCustomOverlays',
      ] as const) {
        expect(rendered[name], name).to.equal(false);
      }
    });

    it('refuses what only code in the page can call or answer', () => {
      for (const name of [
        'registerCellRenderer',
        'registerCellEditor',
        'registerFilter',
        'registerHeader',
        'registerToolPanel',
        'registerStatusItem',
        'registerMenuItem',
        'registerOverlay',
      ]) {
        expect(refused({ [name]: { name: 'x' } }), name).to.equal(`unknown-property ${at(name)}`);
        expect(said({ [name]: { name: 'x' } }), name).to.contain('registered by code in the page');
      }
      expect(said({ signal: {} })).to.contain('AbortSignal');
      expect(said({ downloadFileName: 'orders.csv' })).to.contain('only code in the page');
      const detail = (extra: Record<string, unknown>) => ({
        detail: { template: 'keyValue', fields: ['status'], ...extra },
      });
      expect(refused(detail({}))).to.equal('');
      expect(refused(detail({ remote: true }))).to.equal(`unknown-property ${at('detail.remote')}`);
      expect(said(detail({ remote: true }))).to.contain('only code in the page can answer');
      expect(refused(detail({ remoteCache: 10 }))).to.equal(
        `unknown-property ${at('detail.remoteCache')}`,
      );
    });

    it('does not offer the events that fire many times or carry what is not data', () => {
      for (const name of [
        'ae-grid-page-change',
        'ae-grid-row-drag-start',
        'ae-grid-row-drop',
        'ae-grid-row-drag-end',
        'ae-grid-rows-cancel',
        'ae-grid-chart-change',
        'ae-grid-chart-render',
      ]) {
        expect(rejection(grid(base, { actions: { [name]: 'x' } })), name).to.equal(
          `unknown-event $.root.actions.${name}`,
        );
      }
    });
  });
});
