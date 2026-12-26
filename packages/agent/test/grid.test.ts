import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { AgentUiValidationError, renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction, AgentUiValidationIssue } from '../src/index';

defineAeGrid();

const columns = [
  { id: 'order', header: 'Order', type: 'number', width: 90 },
  { id: 'region', header: 'Region', width: 140 },
  { id: 'rep', header: 'Sales rep', width: 180 },
  { id: 'amount', header: 'Amount', type: 'number', format: { kind: 'currency', currency: 'USD' } },
  { id: 'won', header: 'Won', type: 'boolean', format: { kind: 'boolean', trueText: 'Yes' } },
];
const data = [
  { order: 1001, region: 'North', rep: 'Ada Lovelace', amount: 18400, won: true },
  { order: 1002, region: 'South', rep: 'Grace Hopper', amount: 9200.5, won: false },
  { order: 1003, region: 'North', rep: 'Alan Turing', amount: 31250, won: true },
  { order: 1004, region: 'West', rep: 'Katherine Johnson', amount: 12780, won: true },
  { order: 1005, region: 'North', rep: 'Edsger Dijkstra', amount: 4300, won: false },
];
const salesDocument = {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'sales',
    props: {
      ariaLabel: 'Sales by region',
      rowId: 'order',
      selectionMode: 'single',
      columns,
      data,
      view: {
        sort: [{ column: 'amount', direction: 'desc' }],
        filters: { won: { kind: 'set', values: [true] } },
        pinned: { left: ['order'], right: ['amount'] },
      },
    },
    actions: {
      'ae-grid-select': 'sale-selected',
      'ae-grid-cell-click': 'sale-cell-clicked',
      'ae-grid-sort': 'sales-sorted',
      'ae-grid-filter': 'sales-filtered',
    },
  },
};

const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-grid', props, ...extra },
});

function issuesOf(input: unknown): AgentUiValidationIssue[] {
  const result = validateAgentUi(input);
  return result.ok ? [] : result.issues;
}

/** The single issue a document is rejected with, as `code path`. */
function rejection(input: unknown): string {
  return issuesOf(input)
    .map((issue) => `${issue.code} ${issue.path}`)
    .join('; ');
}

describe('@aetherui-kit/agent with <ae-grid>', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:900px;height:400px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;
  const headers = (element: HTMLElement) =>
    [...shadow(element).querySelectorAll<HTMLElement>('[role="columnheader"]')].sort(
      (a, b) => Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
    );
  const headerText = (header: HTMLElement) =>
    header.querySelector('[part="header-label"]')?.textContent?.trim();
  const bodyRows = (element: HTMLElement) =>
    [...shadow(element).querySelectorAll<HTMLElement>('[part="body"] [role="row"]')].sort(
      (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
    );
  const cellTexts = (row: HTMLElement) =>
    [...row.querySelectorAll<HTMLElement>('[role="gridcell"]')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
      )
      .map((cell) => cell.textContent);

  const sourceOf = (action: AgentUiAction) => (action.detail as { source?: string }).source;

  async function render(input: unknown, actions: AgentUiAction[] = []) {
    const rendered = renderAgentUi(surface, input, {
      allowedComponents: ['ae-grid'],
      onAction: (action) => actions.push(action),
    });
    const element = rendered.element as AeGrid;
    await element.whenIdle();
    return { rendered, element };
  }

  describe('rendering', () => {
    it('renders a validated document as a named grid with headers and rows', async () => {
      const { element } = await render(salesDocument);

      expect(element.getAttribute('role')).to.equal('grid');
      expect(element.getAttribute('aria-label')).to.equal('Sales by region');
      // Three of five rows pass the filter; the header row counts as one.
      expect(element.getAttribute('aria-rowcount')).to.equal('4');
      expect(headers(element).map(headerText)).to.deep.equal([
        'Order',
        'Region',
        'Sales rep',
        'Won',
        'Amount',
      ]);
      expect(bodyRows(element).map(cellTexts)).to.deep.equal([
        ['1003', 'North', 'Alan Turing', 'Yes', '$31,250.00'],
        ['1001', 'North', 'Ada Lovelace', 'Yes', '$18,400.00'],
        ['1004', 'West', 'Katherine Johnson', 'Yes', '$12,780.00'],
      ]);
      expect(
        headers(element)
          .find((header) => header.dataset.columnId === 'amount')
          ?.getAttribute('aria-sort'),
      ).to.equal('descending');
      await expect(element).to.be.accessible();
    });

    it('assigns structured props as properties, never as attributes', async () => {
      const { element } = await render(salesDocument);

      expect(element.columns).to.deep.equal(columns);
      expect(element.data).to.equal(data);
      expect(element.rowId).to.equal('order');
      expect(element.view.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
      expect(element.view.pinned).to.deep.equal({ left: ['order'], right: ['amount'] });
      for (const name of ['columns', 'data', 'view', 'sort', 'filters']) {
        expect(element.hasAttribute(name), name).to.equal(false);
      }
    });

    it('renders columnar data and separate sort and filter properties', async () => {
      const { element } = await render(
        grid({
          ariaLabel: 'Scores',
          columns: [{ id: 'name' }, { id: 'score', type: 'number' }],
          data: { columns: { name: ['Ada', 'Grace', 'Alan'], score: [3, 9, 6] }, rowCount: 3 },
          sort: [{ column: 'score', direction: 'asc' }],
          filters: { score: { kind: 'number', op: 'gt', value: 3 } },
        }),
      );

      expect(bodyRows(element).map(cellTexts)).to.deep.equal([
        ['Alan', '6'],
        ['Grace', '9'],
      ]);
    });

    it('shows markup in cells and headers as text', async () => {
      const { element } = await render(
        grid({
          ariaLabel: 'Hostile text',
          columns: [{ id: 'a', header: '<img src=x onerror=alert(1)>' }],
          data: [{ a: '<script>window.pwned = true</script>' }],
        }),
      );

      expect(headerText(headers(element)[0])).to.equal('<img src=x onerror=alert(1)>');
      expect(cellTexts(bodyRows(element)[0])).to.deep.equal([
        '<script>window.pwned = true</script>',
      ]);
      expect(shadow(element).querySelector('img, script')).to.equal(null);
      expect((window as unknown as { pwned?: boolean }).pwned).to.equal(undefined);
    });

    it('renders with a locale the browser does not know', async () => {
      // Models often write en_US for en-US; the grid falls back instead of failing.
      for (const locale of ['en_US', 'not a locale', 'x'.repeat(35)]) {
        const { element, rendered } = await render(
          grid({
            ariaLabel: 'Amounts',
            locale,
            columns: [
              { id: 'amount', type: 'number', format: { kind: 'currency', currency: 'USD' } },
              { id: 'day', type: 'date', format: { kind: 'date', dateStyle: 'short' } },
              { id: 'name' },
            ],
            data: [
              { amount: 2, day: '2025-01-02', name: 'b' },
              { amount: 1, day: '2025-01-01', name: 'a' },
            ],
            sort: [{ column: 'name', direction: 'asc' }],
          }),
        );
        expect(element.getAttribute('aria-rowcount'), locale).to.equal('3');
        expect(cellTexts(bodyRows(element)[0])[2], locale).to.equal('a');
        rendered.dispose();
      }
    });

    it('accepts a grid at the documented limits', () => {
      const wide = Array.from({ length: 200 }, (_, index) => ({ id: `c${index}` }));
      const row = Object.fromEntries(wide.map((column, index) => [column.id, index]));
      const result = validateAgentUi(
        grid({ columns: wide, data: Array.from({ length: 500 }, () => ({ ...row })) }),
      );
      expect(result.ok).to.equal(true);

      expect(
        validateAgentUi(
          grid({
            columns: [{ id: 'n' }],
            data: Array.from({ length: 5000 }, (_, n) => ({ n })),
            rowHeight: 16,
            headerHeight: 400,
          }),
        ).ok,
      ).to.equal(true);
    });
  });

  describe('actions', () => {
    it('reports a cell click with a serializable copy of the detail', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(salesDocument, actions);
      const raw: unknown[] = [];
      element.addEventListener('ae-grid-cell-click', (event) =>
        raw.push((event as CustomEvent).detail),
      );

      const cell = bodyRows(element)[0].querySelector<HTMLElement>('[data-column-id="rep"]')!;
      cell.click();

      const click = actions.find((action) => action.eventName === 'ae-grid-cell-click')!;
      expect(click).to.deep.equal({
        actionId: 'sale-cell-clicked',
        componentId: 'sales',
        component: 'ae-grid',
        eventName: 'ae-grid-cell-click',
        detail: { rowIndex: 0, rowId: 1003, columnId: 'rep', value: 'Alan Turing' },
      });
      expect(click.detail).to.not.equal(raw[0]);
      expect(JSON.parse(JSON.stringify(click.detail))).to.deep.equal(click.detail);
    });

    it('reports row selection, sort and filter changes as actions', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(salesDocument, actions);
      // Applying the document's view is reported too, with source "api".
      expect(actions.map((action) => [action.actionId, sourceOf(action)])).to.deep.equal([
        ['sales-sorted', 'api'],
        ['sales-filtered', 'api'],
      ]);
      actions.length = 0;

      bodyRows(element)[1].querySelector<HTMLElement>('[role="gridcell"]')!.click();
      const select = actions.find((action) => action.actionId === 'sale-selected')!;
      expect(select.detail).to.deep.equal({
        rowId: 1001,
        selected: true,
        selectedCount: 1,
        source: 'user',
      });

      headers(element)
        .find((header) => header.dataset.columnId === 'region')!
        .click();
      await element.whenIdle();
      const sorted = actions.find((action) => action.actionId === 'sales-sorted')!;
      expect(sorted.detail).to.deep.equal({
        sort: [{ column: 'region', direction: 'asc' }],
        rowCount: 3,
        source: 'user',
      });

      element.filters = {};
      await element.whenIdle();
      const filtered = actions.find((action) => action.actionId === 'sales-filtered')!;
      expect(filtered.detail).to.deep.equal({
        filters: {},
        quickFilter: '',
        rowCount: 5,
        totalRowCount: 5,
        source: 'api',
      });
    });

    it('bounds what an event detail can carry', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(salesDocument, actions);
      actions.length = 0;

      element.dispatchEvent(
        new CustomEvent('ae-grid-cell-click', {
          detail: {
            columnId: 'x'.repeat(5000),
            node: document.body,
            run: () => 1,
            when: new Date(0),
            list: Array.from({ length: 20_000 }, (_, index) => index),
            deep: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } },
          },
        }),
      );

      const detail = actions[0].detail as Record<string, unknown>;
      expect(detail.columnId).to.equal('x'.repeat(2000));
      expect(detail).to.not.have.any.keys('node', 'run', 'when');
      expect((detail.list as number[]).length).to.be.lessThan(5000);
      expect(JSON.stringify(detail)).to.not.contain('"i"');
      expect(JSON.stringify(detail).length).to.be.lessThan(50_000);
    });

    it('does not offer the scroll-time render event as an action', () => {
      expect(rejection(grid({}, { actions: { 'ae-grid-render': 'rendered' } }))).to.equal(
        'unknown-event $.root.actions.ae-grid-render',
      );
    });

    it('removes its listeners on dispose', async () => {
      const actions: AgentUiAction[] = [];
      const { rendered, element } = await render(salesDocument, actions);
      actions.length = 0;
      rendered.dispose();
      element.dispatchEvent(new CustomEvent('ae-grid-cell-click', { detail: {} }));
      expect(actions).to.have.length(0);
      expect(surface.children).to.have.length(0);
    });
  });

  describe('rejection', () => {
    const row = { a: 1 };
    const cases: Array<[string, unknown, string]> = [
      [
        'more than 5,000 inline rows',
        grid({ columns: [{ id: 'a' }], data: Array.from({ length: 5001 }, () => row) }),
        'limit-exceeded $.root.props.data',
      ],
      [
        'more than 100,000 cell values',
        grid({
          data: Array.from({ length: 5000 }, () =>
            Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`c${index}`, index])),
          ),
        }),
        'limit-exceeded $.root.props.data',
      ],
      [
        'more than 200 columns',
        grid({ columns: Array.from({ length: 201 }, (_, index) => ({ id: `c${index}` })) }),
        'limit-exceeded $.root.props.columns',
      ],
      [
        'a row with more than 200 keys',
        grid({
          data: [Object.fromEntries(Array.from({ length: 201 }, (_, index) => [`c${index}`, 1]))],
        }),
        'limit-exceeded $.root.props.data[0]',
      ],
      [
        'an oversized columnar column',
        grid({ data: { columns: { a: Array.from({ length: 5001 }, () => 1) } } }),
        'limit-exceeded $.root.props.data.columns.a',
      ],
      [
        'an unknown column key',
        grid({ columns: [{ id: 'a', cellRenderer: 'params => params.value' }] }),
        'unknown-property $.root.props.columns[0].cellRenderer',
      ],
      [
        'a column without an id',
        grid({ columns: [{ header: 'A' }] }),
        'invalid-property $.root.props.columns[0].id',
      ],
      [
        'columns given as a JSON string',
        grid({ columns: '[{"id":"a"}]' }),
        'invalid-property $.root.props.columns',
      ],
      [
        'an absurd column width',
        grid({ columns: [{ id: 'a', width: 1_000_000 }] }),
        'limit-exceeded $.root.props.columns[0].width',
      ],
      [
        'a negative column width',
        grid({ columns: [{ id: 'a', minWidth: -5 }] }),
        'limit-exceeded $.root.props.columns[0].minWidth',
      ],
      [
        'an absurd row height',
        grid({ rowHeight: 100_000 }),
        'limit-exceeded $.root.props.rowHeight',
      ],
      [
        'a non-finite number',
        grid({ headerHeight: Number.POSITIVE_INFINITY }),
        'invalid-property $.root.props.headerHeight',
      ],
      [
        'an unknown column type',
        grid({ columns: [{ id: 'a', type: 'html' }] }),
        'invalid-property $.root.props.columns[0].type',
      ],
      [
        'an unknown format kind',
        grid({ columns: [{ id: 'a', format: { kind: 'template', template: '<b>{value}</b>' } }] }),
        'invalid-property $.root.props.columns[0].format.kind',
      ],
      [
        'an unknown format option',
        grid({ columns: [{ id: 'a', format: { kind: 'number', formatter: 'v => v' } }] }),
        'unknown-property $.root.props.columns[0].format.formatter',
      ],
      [
        'a bad filter operator',
        grid({ filters: { a: { kind: 'text', op: 'matchesRegex', value: '(a+)+$' } } }),
        'invalid-property $.root.props.filters.a.op',
      ],
      [
        'an unknown filter kind',
        grid({ filters: { a: { kind: 'function', body: 'return true' } } }),
        'invalid-property $.root.props.filters.a.kind',
      ],
      [
        'a filter without an operator',
        grid({ filters: { a: { kind: 'number', value: 3 } } }),
        'invalid-property $.root.props.filters.a.op',
      ],
      [
        'too many set filter values',
        grid({ filters: { a: { kind: 'set', values: Array.from({ length: 1001 }, () => 'x') } } }),
        'limit-exceeded $.root.props.filters.a.values',
      ],
      [
        'a bad sort direction',
        grid({ sort: [{ column: 'a', direction: 'up' }] }),
        'invalid-property $.root.props.sort[0].direction',
      ],
      [
        'too many sort keys',
        grid({ sort: Array.from({ length: 17 }, () => ({ column: 'a', direction: 'asc' })) }),
        'limit-exceeded $.root.props.sort',
      ],
      [
        'an unknown view key',
        grid({ view: { onRestore: 'location.reload()' } }),
        'unknown-property $.root.props.view.onRestore',
      ],
      [
        'a bad filter inside a view',
        grid({ view: { filters: { a: { kind: 'date', op: 'matches' } } } }),
        'invalid-property $.root.props.view.filters.a.op',
      ],
      [
        'an absurd width inside a view',
        grid({ view: { columnWidths: { a: 99_999 } } }),
        'limit-exceeded $.root.props.view.columnWidths.a',
      ],
      [
        'a nested object as a cell value',
        grid({ data: [{ a: { html: '<b>x</b>' } }] }),
        'invalid-property $.root.props.data[0].a',
      ],
      [
        'a list as a cell value',
        grid({ data: [{ a: [1, 2] }] }),
        'invalid-property $.root.props.data[0].a',
      ],
      [
        'an oversized cell text',
        grid({ data: [{ a: 'x'.repeat(2001) }] }),
        'limit-exceeded $.root.props.data[0].a',
      ],
      [
        'an oversized header',
        grid({ columns: [{ id: 'a', header: 'x'.repeat(201) }] }),
        'limit-exceeded $.root.props.columns[0].header',
      ],
      [
        'a function',
        grid({ columns: [{ id: 'a', sortable: () => true }] }),
        'invalid-property $.root.props.columns[0].sortable',
      ],
      [
        'a DOM node',
        grid({ data: [{ a: document.createElement('img') }] }),
        'invalid-property $.root.props.data[0].a',
      ],
      [
        'a DOM node in place of a row',
        grid({ data: [document.createElement('div')] }),
        'invalid-property $.root.props.data[0]',
      ],
      [
        'a class instance in place of the data',
        grid({ data: new Map([['a', 1]]) }),
        'invalid-property $.root.props.data',
      ],
      [
        'a __proto__ key in a row',
        JSON.parse(
          '{"version":"1","root":{"component":"ae-grid","props":{"data":[{"__proto__":{"polluted":true}}]}}}',
        ),
        'unsafe-key $.root.props.data[0].__proto__',
      ],
      [
        'a constructor key in the filters',
        grid({ filters: { constructor: { kind: 'set', values: [] } } }),
        'unsafe-key $.root.props.filters.constructor',
      ],
      [
        'a prototype key in columnar data',
        grid({ data: { columns: { prototype: [1] } } }),
        'unsafe-key $.root.props.data.columns.prototype',
      ],
      [
        'a field path through the prototype',
        grid({ columns: [{ id: 'a', field: 'constructor.prototype.polluted' }] }),
        'unsafe-key $.root.props.columns[0].field',
      ],
      [
        'a prototype name as the row id field',
        grid({ rowId: '__proto__' }),
        'unsafe-key $.root.props.rowId',
      ],
      [
        'an empty accessible name',
        grid({ ariaLabel: '' }),
        'invalid-property $.root.props.ariaLabel',
      ],
      [
        'a property the grid does not expose',
        grid({ innerHTML: '<img src=x onerror=alert(1)>' }),
        'unknown-property $.root.props.innerHTML',
      ],
    ];

    for (const [name, input, expected] of cases) {
      it(`rejects ${name} and renders nothing`, () => {
        expect(rejection(input)).to.equal(expected);

        surface.textContent = 'preserve me';
        expect(() => renderAgentUi(surface, input)).to.throw(AgentUiValidationError);
        expect(surface.textContent).to.equal('preserve me');
        expect(surface.querySelector('ae-grid')).to.equal(null);
      });
    }

    it('does not pollute Object.prototype while rejecting prototype keys', () => {
      validateAgentUi(
        JSON.parse(
          '{"version":"1","root":{"component":"ae-grid","props":{"view":{"__proto__":{"polluted":true}}}}}',
        ),
      );
      expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
    });

    it('reports at most 20 issues for one property', () => {
      const issues = issuesOf(grid({ data: Array.from({ length: 5000 }, () => ({ a: {} })) }));
      expect(issues).to.have.length(20);
      expect(issues[19].path).to.equal('$.root.props.data[19].a');
    });

    it('keeps issue paths and messages short for hostile keys', () => {
      const [issue] = issuesOf(grid({ view: { ['k'.repeat(100_000)]: 1 } }));
      expect(issue.code).to.equal('unknown-property');
      expect(issue.path.length).to.be.lessThan(100);
      expect(issue.message.length).to.be.lessThan(100);
    });

    it('rejects oversized and cyclic input without walking it', () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      const shared: Record<string, unknown> = {};
      for (let index = 0; index < 200; index += 1) shared[`c${index}`] = index;

      const started = performance.now();
      expect(rejection(grid({ data: Array.from({ length: 2_000_000 }, () => shared) }))).to.equal(
        'limit-exceeded $.root.props.data',
      );
      expect(rejection(grid({ data: Array.from({ length: 5000 }, () => shared) }))).to.equal(
        'limit-exceeded $.root.props.data',
      );
      expect(rejection(grid({ data: [cyclic] }))).to.equal(
        'invalid-property $.root.props.data[0].self',
      );
      expect(rejection(grid({ view: cyclic }))).to.equal('unknown-property $.root.props.view.self');
      expect(performance.now() - started).to.be.lessThan(1000);
    });
  });
});
