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
      // The element gets data of its own: a copy of what was validated, not the caller's rows.
      expect(element.data).to.deep.equal(data);
      expect(element.data).to.not.equal(data);
      expect(Object.isFrozen(element.data)).to.equal(false);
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

    it('rejects locale, currency and time-zone text that Intl does not accept', () => {
      // The grid would fall back to its defaults without a word; a document is told instead.
      for (const locale of ['en_US', 'not a locale', 'x'.repeat(35)]) {
        expect(rejection(grid({ locale })), locale).to.equal(
          'invalid-property $.root.props.locale',
        );
      }
      const format = (value: Record<string, unknown>) =>
        grid({ columns: [{ id: 'a', format: value }] });
      expect(rejection(format({ kind: 'currency', currency: 'U$D' }))).to.equal(
        'invalid-property $.root.props.columns[0].format.currency',
      );
      expect(rejection(format({ kind: 'date', timeZone: 'Mars/Olympus_Mons' }))).to.equal(
        'invalid-property $.root.props.columns[0].format.timeZone',
      );
      expect(
        issuesOf(
          grid({
            locale: 'de-CH',
            columns: [
              { id: 'a', format: { kind: 'currency', currency: 'chf' } },
              { id: 'b', format: { kind: 'date', timeZone: 'Europe/Zurich' } },
              { id: 'c', format: { kind: 'date', timeZone: 'UTC' } },
            ],
          }),
        ),
      ).to.deep.equal([]);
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
            columnId: 'x'.repeat(20_000),
            node: document.body,
            run: () => 1,
            when: new Date(0),
            list: Array.from({ length: 20_000 }, (_, index) => index),
            deep: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } },
          },
        }),
      );

      const detail = actions[0].detail as Record<string, unknown>;
      expect(detail.columnId).to.equal('x'.repeat(10_000));
      expect(actions[0].detailTruncated).to.equal(true);
      expect(detail).to.not.have.any.keys('node', 'run', 'when');
      expect((detail.list as number[]).length).to.be.lessThan(5000);
      expect(JSON.stringify(detail)).to.not.contain('"i"');
      expect(JSON.stringify(detail).length).to.be.lessThan(50_000);
    });

    it('does not offer events that fire many times per gesture as actions', () => {
      for (const name of ['ae-grid-render', 'ae-grid-export-progress', 'ae-grid-range-change']) {
        expect(rejection(grid({}, { actions: { [name]: 'noisy' } }))).to.equal(
          `unknown-event $.root.actions.${name}`,
        );
      }
    });

    it('offers every other grid event as an action', () => {
      const names = [
        'ae-grid-sort',
        'ae-grid-filter',
        'ae-grid-select',
        'ae-grid-cell-focus',
        'ae-grid-cell-click',
        'ae-grid-column-resize',
        'ae-grid-column-move',
        'ae-grid-column-visibility',
        'ae-grid-column-pin',
        'ae-grid-view-change',
        'ae-grid-group',
        'ae-grid-expand',
        'ae-grid-copy',
        'ae-grid-paste',
        'ae-grid-export',
        'ae-grid-cell-edit',
      ];
      const actions = Object.fromEntries(names.map((name) => [name, `on-${name}`]));
      expect(issuesOf(grid({ ariaLabel: 'Sales' }, { actions }))).to.deep.equal([]);
    });

    it('keeps the facts of a paste when its change list is cut', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid({ ariaLabel: 'Sales', columns, data }, { actions: { 'ae-grid-paste': 'pasted' } }),
        actions,
      );
      const change = (index: number) => ({
        rowId: index,
        rowIndex: index,
        columnId: 'region',
        value: `v${index}`,
        text: `v${index}`,
      });
      const range = { startRow: 0, endRow: 2999, startColumn: 'region', endColumn: 'region' };
      // The grid's own key order: the long lists come first.
      element.dispatchEvent(
        new CustomEvent('ae-grid-paste', {
          detail: {
            changes: Array.from({ length: 3000 }, (_, index) => change(index)),
            rejected: [{ rowIndex: 3, columnId: 'amount', text: 'n/a' }],
            range,
            truncated: false,
            source: 'user',
          },
        }),
      );

      const [action] = actions;
      const detail = action.detail as {
        changes: unknown[];
        rejected: unknown[];
        range: unknown;
        truncated: boolean;
        source: string;
      };
      expect(action.detailTruncated).to.equal(true);
      expect(detail.source).to.equal('user');
      expect(detail.truncated).to.equal(false);
      expect(detail.range).to.deep.equal(range);
      // 5,000 values less the seven above: whole entries of five values each.
      expect(detail.changes).to.have.length(998);
      expect(detail.changes[997]).to.deep.equal(change(997));
      expect(detail.rejected).to.deep.equal([]);
    });

    it('does not mark a small detail as truncated', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid({ ariaLabel: 'Sales', columns, data }, { actions: { 'ae-grid-paste': 'pasted' } }),
        actions,
      );
      const detail = {
        changes: [{ rowId: 1001, rowIndex: 0, columnId: 'region', value: 'East', text: 'East' }],
        rejected: [],
        range: { startRow: 0, endRow: 0, startColumn: 'region', endColumn: 'region' },
        truncated: false,
        source: 'user',
      };
      element.dispatchEvent(new CustomEvent('ae-grid-paste', { detail }));

      expect(actions[0]).to.not.have.property('detailTruncated');
      expect(actions[0].detail).to.deep.equal(detail);
      expect(actions[0].detail).to.not.equal(detail);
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

  describe('grouping, ranges and tree data', () => {
    const groupedColumns = [
      { id: 'order', header: 'Order', type: 'number' },
      { id: 'region', header: 'Region' },
      { id: 'rep', header: 'Sales rep', aggregate: 'countDistinct' },
      {
        id: 'amount',
        header: 'Amount',
        type: 'number',
        aggregate: 'sum',
        format: { kind: 'currency', currency: 'USD' },
      },
    ];
    const groupRows = (element: HTMLElement) =>
      bodyRows(element).filter((row) => row.part.contains('group-row'));
    const label = (row: HTMLElement) =>
      row.querySelector('[part="group-label"]')?.textContent?.trim();
    const aggregate = (row: HTMLElement, columnId: string) =>
      row.querySelector(`[part="group-value"][data-column-id="${columnId}"]`)?.textContent;

    it('renders group rows with aggregates and a grand total', async () => {
      const input = grid({
        ariaLabel: 'Sales by region',
        rowId: 'order',
        columns: groupedColumns,
        data,
        group: [
          { column: 'region', orderBy: 'aggregate', orderColumn: 'amount', direction: 'desc' },
        ],
        grandTotal: true,
      });
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input);

      expect(element.getAttribute('role')).to.equal('treegrid');
      const groups = groupRows(element);
      expect(groups.map(label)).to.deep.equal(['Region: North', 'Region: West', 'Region: South']);
      expect(groups.map((row) => row.getAttribute('aria-expanded'))).to.deep.equal([
        'false',
        'false',
        'false',
      ]);
      expect(aggregate(groups[0], 'amount')).to.contain('$53,950.00');
      expect(aggregate(groups[0], 'rep')).to.contain('3');
      // The grand-total row is shown in a band of its own under the scrolling rows.
      const total = shadow(element).querySelector<HTMLElement>(
        '[role="row"][part~="total-row"]',
      ) as HTMLElement;
      expect(total.closest('[part="body"]')).to.equal(null);
      expect(aggregate(total, 'amount')).to.contain('$75,930.50');
      // Three groups and the total; collapsed groups show no data rows.
      expect(element.rowCount).to.equal(4);
      await expect(element).to.be.accessible();
    });

    it('applies a view with groups, expansion and a preselected range', async () => {
      const actions: AgentUiAction[] = [];
      const input = grid(
        {
          ariaLabel: 'Sales by region',
          rowId: 'order',
          cellSelection: 'range',
          columns: groupedColumns,
          data,
          view: {
            group: [{ column: 'region' }],
            expansion: { default: 'expanded', toggled: [['South']] },
            grandTotal: true,
            ranges: [{ startRow: 1, endRow: 2, startColumn: 'rep', endColumn: 'amount' }],
          },
        },
        { actions: { 'ae-grid-expand': 'group-toggled', 'ae-grid-group': 'grouped' } },
      );
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input, actions);

      const groups = groupRows(element);
      expect(groups.map(label)).to.deep.equal(['Region: North', 'Region: South', 'Region: West']);
      expect(groups.map((row) => row.getAttribute('aria-expanded'))).to.deep.equal([
        'true',
        'false',
        'true',
      ]);
      expect(element.view.grandTotal).to.equal(true);
      expect(element.ranges).to.deep.equal([
        { startRow: 1, endRow: 2, startColumn: 'rep', endColumn: 'amount' },
      ]);

      actions.length = 0;
      shadow(element)
        .querySelector('[part="group-toggle"]')
        ?.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
        );
      await element.whenIdle();
      const [expand] = actions.filter((action) => action.actionId === 'group-toggled');
      const detail = expand.detail as { path: unknown };
      expect(detail).to.include({ expanded: false, source: 'user' });
      expect(detail.path).to.deep.equal(['North']);
    });

    it('renders tree data from a parent field', async () => {
      const input = grid({
        ariaLabel: 'Teams',
        rowId: 'id',
        tree: { parentField: 'parent' },
        columns: [{ id: 'name', header: 'Name' }],
        data: [
          { id: 1, parent: null, name: 'Sales' },
          { id: 2, parent: 1, name: 'North' },
          { id: 3, parent: 1, name: 'South' },
        ],
        view: { expansion: { default: 'expanded' } },
      });
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input);

      expect(element.getAttribute('role')).to.equal('treegrid');
      expect(bodyRows(element).map((row) => row.getAttribute('aria-level'))).to.deep.equal([
        '1',
        '2',
        '2',
      ]);
    });

    it('guards copied text against spreadsheet formulas unless the host says otherwise', async () => {
      const { element } = await render(grid({ ariaLabel: 'Sales', columns, data }));
      expect(element.clipboardOptions).to.include({ guardFormulas: true, headers: false });

      const second = await render(
        grid({ ariaLabel: 'Sales', columns, data, clipboardOptions: { headers: true } }),
      );
      expect(second.element.clipboardOptions).to.include({ guardFormulas: true, headers: true });

      expect(rejection(grid({ clipboardOptions: { guardFormulas: false } }))).to.equal(
        'invalid-property $.root.props.clipboardOptions.guardFormulas',
      );
    });
  });

  describe('editing', () => {
    const editableColumns = [
      { id: 'order', header: 'Order', type: 'number' },
      {
        id: 'region',
        header: 'Region',
        editable: true,
        editor: {
          kind: 'select',
          options: [{ value: 'North' }, { value: 'South' }, { value: 'West', label: 'West coast' }],
        },
      },
      {
        id: 'rep',
        header: 'Sales rep',
        editable: true,
        editor: {
          required: true,
          maxLength: 40,
          pattern: "[A-Za-z .'-]+",
          patternMessage: 'Letters only',
        },
      },
      {
        id: 'amount',
        header: 'Amount',
        type: 'number',
        editable: true,
        editor: { kind: 'number', min: 0, max: 1_000_000, step: 0.5 },
      },
    ];
    const rows = () => data.map((row) => ({ ...row, locked: row.order === 1005 }));
    const editable = (props: Record<string, unknown> = {}) =>
      grid(
        {
          ariaLabel: 'Sales',
          rowId: 'order',
          readOnlyField: 'locked',
          columns: editableColumns,
          data: rows(),
          ...props,
        },
        { actions: { 'ae-grid-cell-edit': 'cell-edited', 'ae-grid-paste': 'cells-pasted' } },
      );

    async function commit(element: AeGrid, rowIndex: number, columnId: string, text: string) {
      expect(element.startEditing(rowIndex, columnId)).to.equal(true);
      await element.whenIdle();
      const input = shadow(element).querySelector<HTMLInputElement | HTMLSelectElement>(
        '[part="editor-input"]',
      ) as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const committed = element.stopEditing();
      await element.whenIdle();
      return committed;
    }

    it('reports a committed edit as an action and writes nothing by default', async () => {
      const input = editable();
      expect(issuesOf(input)).to.deep.equal([]);
      const actions: AgentUiAction[] = [];
      const { element } = await render(input, actions);
      const before = JSON.stringify(input.root.props.data);

      expect(await commit(element, 0, 'rep', 'Mary Jackson')).to.equal(true);

      const edits = actions.filter((action) => action.actionId === 'cell-edited');
      expect(edits).to.have.length(1);
      expect(edits[0].detail).to.deep.equal({
        rowId: 1001,
        rowIndex: 0,
        columnId: 'rep',
        oldValue: 'Ada Lovelace',
        newValue: 'Mary Jackson',
        source: 'user',
      });
      expect(edits[0]).to.not.have.property('detailTruncated');
      expect(() => structuredClone(edits[0])).to.not.throw();
      expect(JSON.stringify(input.root.props.data)).to.equal(before);
      expect(cellTexts(bodyRows(element)[0])[2]).to.equal('Ada Lovelace');
    });

    it('enforces the editor rules of the document before an edit is reported', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(editable(), actions);

      expect(await commit(element, 0, 'rep', 'R2-D2')).to.equal(false);
      expect(shadow(element).querySelector('[part="editor-message"]')?.textContent).to.contain(
        'Letters only',
      );
      element.stopEditing(true);
      // The row whose read-only field is true cannot be edited.
      expect(element.startEditing(4, 'rep')).to.equal(false);
      expect(actions.filter((action) => action.actionId === 'cell-edited')).to.have.length(0);
    });

    it('writes into the document data with editMode "apply"', async () => {
      const input = editable({ editMode: 'apply' });
      expect(issuesOf(input)).to.deep.equal([]);
      const actions: AgentUiAction[] = [];
      const { element } = await render(input, actions);

      expect(await commit(element, 0, 'amount', '250.5')).to.equal(true);

      const [edit] = actions.filter((action) => action.actionId === 'cell-edited');
      expect(edit.detail).to.include({ rowId: 1001, columnId: 'amount', newValue: 250.5 });
      // The grid wrote into its own copy; the document the host passed in is untouched.
      expect((element.data as Array<{ amount: number }>)[0].amount).to.equal(250.5);
      expect((input.root.props.data as Array<{ amount: number }>)[0].amount).to.equal(18400);
      expect(Object.keys(Object.prototype)).to.deep.equal([]);
    });

    it('reports a paste as a bounded change list', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(editable({ cellSelection: 'range' }), actions);
      element.ranges = [{ startRow: 0, startColumn: 'rep' }];
      await element.whenIdle();

      element.paste('Mary Jackson\t100\nDorothy Vaughan\tnot a number');
      await element.whenIdle();

      const [paste] = actions.filter((action) => action.actionId === 'cells-pasted');
      const detail = paste.detail as {
        changes: Array<Record<string, unknown>>;
        rejected: Array<Record<string, unknown>>;
        source: string;
      };
      expect(
        detail.changes.map(({ rowId, columnId, value }) => [rowId, columnId, value]),
      ).to.deep.equal([
        [1001, 'rep', 'Mary Jackson'],
        [1001, 'amount', 100],
        [1002, 'rep', 'Dorothy Vaughan'],
      ]);
      expect(detail.rejected).to.have.length(1);
      expect(detail.rejected[0]).to.include({ columnId: 'amount', text: 'not a number' });
      expect(paste).to.not.have.property('detailTruncated');
      // Nothing was written: the default edit mode only asks.
      expect(cellTexts(bodyRows(element)[0])[2]).to.equal('Ada Lovelace');
    });
  });

  describe('editor patterns', () => {
    const withPattern = (pattern: string) =>
      grid({ columns: [{ id: 'a', editable: true, editor: { pattern } }] });
    const accepted = [
      '[A-Z]{2}-[0-9]{4}',
      '\\d{3}-\\d{4}',
      '[A-Za-z]+',
      '(?:ab|cd)e?',
      '\\w+@\\w+\\.\\w+',
      '\\p{L}{1,20}',
      'a{2,5}?',
      '[^\\]]*',
      '(?:[a-z]\\d){3}',
      'colou?r',
      '\\u{1F600}',
      '\\u0041{2}',
      'a{2,}b{0,3}',
      '\\{[a-z]+\\}',
      '[{}]+',
      '(?:a{2}){1,5}',
    ];
    const refused = [
      '(a+)+',
      '(a+)+$',
      '(a|ab)*',
      '(a?){20}',
      '(?:a*)*b',
      '([a-z]+)*',
      '(.*a){12}',
      'a*a*a*a*',
      '\\w+\\w+\\w+\\w+',
      '(a)\\1',
      '(?<n>a)\\k<n>',
      '(?<year>\\d{4})',
      // A lookahead is read at the start only.
      'a(?=a)a',
      'b(?!a)b',
      '(?<=a)b',
      '(?<!a)b',
      '[a-',
      '(a',
      'a)',
      '*a',
      'a**',
      '\\',
      // Braces that only mean a repetition without the unicode flag, or that the scanner cannot
      // read: each of these hides a nested repetition from a scanner that skips them.
      '(\\u{1,})+$',
      '(\\p{1,})+$',
      '(?:\\u{2,})*x',
      '(a{0,1234567})+$',
      'a{0,1234567}',
      '(a{,5})+',
      'a{',
      'x{,5}',
      'a}',
      // Identity escapes are not valid in unicode mode.
      '\\d{3}\\-\\d{4}',
      '(?i:a)',
      'a?'.repeat(21),
      'a'.repeat(257),
      '('.repeat(17) + 'a' + ')'.repeat(17),
    ];

    it('accepts ordinary patterns', () => {
      for (const pattern of accepted) {
        expect(rejection(withPattern(pattern)), pattern).to.equal('');
      }
    });

    it('rejects patterns that do not compile or could take long to match', () => {
      for (const pattern of refused) {
        expect(rejection(withPattern(pattern)), pattern.slice(0, 40)).to.equal(
          pattern.length > 256
            ? 'limit-exceeded $.root.props.columns[0].editor.pattern'
            : 'unsafe-pattern $.root.props.columns[0].editor.pattern',
        );
      }
      expect(rejection(withPattern(''))).to.equal(
        'invalid-property $.root.props.columns[0].editor.pattern',
      );
    });

    it('allows two repetitions that can trade characters, and any number whose end is forced', () => {
      // Three such repetitions took 20 to 120 ms to fail on 256 characters.
      const slow = [
        'a*a*a*b',
        'a*a*a*a?a?b',
        '.*.*.*.?.?x',
        '[\\s\\S]*[\\s\\S]*[\\s\\S]*(?:a|b)(?:a|b)x',
        'a+a+a+a?b',
        '\\w{0,}\\w+\\w{1,}x',
        '.*a.*b.*c',
        'a*a*a?a?a?a?b',
        // A literal the repetition can match itself forces nothing.
        '\\w+a\\w+b\\w+c',
        '.+@.+\\..+',
        '\u{1F600}+\u{1F600}\u{1F600}+\u{1F600}\u{1F600}+\u{1F600}',
        // Nor does an optional literal, or one inside a group.
        '\\d+-?\\d+-?\\d+',
        '(?:\\d+-)\\d+\\d+\\d+',
      ];
      for (const pattern of slow) {
        expect(rejection(withPattern(pattern)), pattern).to.equal(
          'unsafe-pattern $.root.props.columns[0].editor.pattern',
        );
      }
      const fine = [
        // Four repetitions, each ended by a character it cannot match: the grid keeps it too.
        '\\d+\\.\\d+\\.\\d+\\.\\d+',
        '(?=a)a',
        '(?!a)b',
        '\\w+@\\w+\\.\\w+',
        '[^@\\s]+@[^@\\s]+\\.[^@\\s]+',
        '\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}',
        '[A-Z]+-\\d+-[a-z]+',
        '\\d+\\.?\\d*',
        'a*a*b',
        // Three repetitions, none of which can take a character of the next.
        'a*b*c*',
        '.*foo.*',
        '[A-Z]{2}-[0-9]{4}',
        'a?b?c?d?e?f?',
        '\\+?\\d[\\d -]{7,}\\d',
        'https?://\\S+',
      ];
      const texts = ['a', 'ab', '1', '1.', 'a@', 'a.', 'A-1-', ' '].map(
        (unit) => `${unit.repeat(256).slice(0, 255)}!`,
      );
      for (const pattern of fine) {
        expect(rejection(withPattern(pattern)), pattern).to.equal('');
        const compiled = new RegExp(`^(?:${pattern})$`, 'u');
        const started = performance.now();
        for (const text of texts) compiled.test(text);
        expect(performance.now() - started, pattern).to.be.lessThan(250);
      }
    });

    it('accepts no pattern that the grid itself would ignore', async () => {
      // The validator's screen is a copy of the grid's with more refusals. Every pattern here
      // that the validator accepts must be one the grid keeps: it must not warn about it.
      const corpus = [...accepted, ...refused.filter((pattern) => pattern.length <= 256)];
      const parts = [
        'a',
        'a+',
        'a*',
        'a?',
        '\\d{1,3}',
        '(?:a|b)',
        '(?:a+)',
        '(a)',
        '[ab]',
        'b{2,}',
        '.',
      ];
      const suffixes = ['', '+', '*', '?', '{2}', '{1,70}'];
      for (const first of parts) {
        for (const second of parts) {
          for (const suffix of suffixes) corpus.push(`(?:${first}${second})${suffix}`);
          corpus.push(`${first}${second}${first}${second}`);
        }
      }
      // Runs of three repetitions: accepted when the next character ends each of them, which
      // the grid's own count does not look at.
      const runs = ['a*', 'b+', 'c*', '-', '\\d+', '[ab]*', 'a?', '(?:a|b)', '(?:-a)?'];
      for (const first of runs) {
        for (const second of runs) {
          for (const third of runs)
            corpus.push(`${first}${second}${third}`, `${first}${second}${third}x+`);
        }
      }
      const kept = corpus.filter((pattern) => issuesOf(withPattern(pattern)).length === 0);
      expect(kept.length).to.be.greaterThan(1000);
      expect(kept.length).to.be.lessThan(corpus.length);

      const warnings: string[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
      try {
        const element = document.createElement('ae-grid') as AeGrid;
        surface.append(element);
        for (let start = 0; start < kept.length; start += 150) {
          element.columns = kept.slice(start, start + 150).map((pattern, index) => ({
            id: `c${start + index}`,
            editable: true,
            editor: { pattern },
          }));
          element.data = [{}];
          await element.whenIdle();
        }
        // The grid does warn about a pattern it refuses.
        element.columns = [{ id: 'bad', editable: true, editor: { pattern: '(a+)+' } }];
        await element.whenIdle();
      } finally {
        console.warn = original;
      }
      const ignored = warnings.filter((text) => text.includes('pattern'));
      expect(ignored).to.have.length(1);
      expect(ignored[0]).to.contain('(a+)+');
    });

    it('rejects a catastrophic pattern quickly and renders nothing', () => {
      for (const pattern of ['(a+)+$', '(\\u{1,})+$', '(a{0,1234567})+$']) {
        const input = withPattern(pattern);
        const started = performance.now();
        expect(() => renderAgentUi(surface, input), pattern).to.throw(AgentUiValidationError);
        expect(performance.now() - started).to.be.lessThan(100);
        expect(surface.querySelector('ae-grid')).to.equal(null);
      }
    });

    it('matches every accepted pattern against hostile text in bounded time', () => {
      // What the grid does with a kept pattern: test it, anchored, against at most 256 characters.
      const texts = ['a', 'ab', 'u', '1', ' ', 'a1', 'A-'].map(
        (unit) => `${unit.repeat(256).slice(0, 255)}!`,
      );
      const started = performance.now();
      for (const pattern of accepted) {
        const compiled = new RegExp(`^(?:${pattern})$`, 'u');
        for (const text of texts) compiled.test(text);
      }
      expect(performance.now() - started).to.be.lessThan(1000);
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
      [
        'the filter the grid keeps for one it could not read',
        grid({ filters: { a: { kind: 'invalid' } } }),
        'invalid-property $.root.props.filters.a.kind',
      ],
      [
        'a number filter operand that is not a number',
        grid({ filters: { a: { kind: 'number', op: 'gt', value: '12abc' } } }),
        'invalid-property $.root.props.filters.a.value',
      ],
      [
        'a number filter operand longer than 64 characters',
        grid({ filters: { a: { kind: 'number', op: 'gt', value: '9'.repeat(65) } } }),
        'limit-exceeded $.root.props.filters.a.value',
      ],
      [
        'more than 8 group levels',
        grid({ group: Array.from({ length: 9 }, (_, index) => ({ column: `c${index}` })) }),
        'limit-exceeded $.root.props.group',
      ],
      [
        'an unknown group order',
        grid({ group: [{ column: 'a', orderBy: 'random' }] }),
        'invalid-property $.root.props.group[0].orderBy',
      ],
      [
        'a group level without a column',
        grid({ group: [{ direction: 'asc' }] }),
        'invalid-property $.root.props.group[0].column',
      ],
      [
        'a bare column id as a group level',
        grid({ group: ['a'] }),
        'invalid-property $.root.props.group[0]',
      ],
      [
        'more than 1,000 toggled groups',
        grid({ view: { expansion: { toggled: Array.from({ length: 1001 }, (_, i) => [i]) } } }),
        'limit-exceeded $.root.props.view.expansion.toggled',
      ],
      [
        'a group key path deeper than the group levels',
        grid({ view: { expansion: { toggled: [[1, 2, 3, 4, 5, 6, 7, 8, 9]] } } }),
        'limit-exceeded $.root.props.view.expansion.toggled[0]',
      ],
      [
        'an object as a group key',
        grid({ view: { expansion: { toggled: [[{ key: 'North' }]] } } }),
        'invalid-property $.root.props.view.expansion.toggled[0][0]',
      ],
      [
        'an unknown expansion default',
        grid({ view: { expansion: { default: 'open' } } }),
        'invalid-property $.root.props.view.expansion.default',
      ],
      [
        'more than 64 ranges',
        grid({ ranges: Array.from({ length: 65 }, () => ({ startRow: 0, startColumn: 'a' })) }),
        'limit-exceeded $.root.props.ranges',
      ],
      [
        'a negative range row',
        grid({ ranges: [{ startRow: -1, startColumn: 'a' }] }),
        'limit-exceeded $.root.props.ranges[0].startRow',
      ],
      [
        'a fractional range row',
        grid({ view: { ranges: [{ startRow: 1.5, startColumn: 'a' }] } }),
        'invalid-property $.root.props.view.ranges[0].startRow',
      ],
      [
        'an unknown cell selection mode',
        grid({ cellSelection: 'all' }),
        'invalid-property $.root.props.cellSelection',
      ],
      [
        'an unknown edit mode',
        grid({ editMode: 'write' }),
        'invalid-property $.root.props.editMode',
      ],
      [
        'an unknown clipboard option',
        grid({ clipboardOptions: { transform: 'x => x' } }),
        'unknown-property $.root.props.clipboardOptions.transform',
      ],
      [
        'a tree parent field through the prototype',
        grid({ tree: { parentField: '__proto__' } }),
        'unsafe-key $.root.props.tree.parentField',
      ],
      ['a tree without a parent field', grid({ tree: {} }), 'invalid-property $.root.props.tree'],
      [
        'a read-only field through the prototype',
        grid({ readOnlyField: 'constructor.prototype' }),
        'unsafe-key $.root.props.readOnlyField',
      ],
      [
        'a column read-only field through the prototype',
        grid({ columns: [{ id: 'a', readOnlyField: 'a.__proto__.b' }] }),
        'unsafe-key $.root.props.columns[0].readOnlyField',
      ],
      [
        'an unknown aggregate',
        grid({ columns: [{ id: 'a', aggregate: 'median' }] }),
        'invalid-property $.root.props.columns[0].aggregate',
      ],
      [
        'an unknown editor kind',
        grid({ columns: [{ id: 'a', editor: { kind: 'richtext' } }] }),
        'invalid-property $.root.props.columns[0].editor.kind',
      ],
      [
        'an unknown editor key',
        grid({ columns: [{ id: 'a', editor: { validate: 'value => true' } }] }),
        'unknown-property $.root.props.columns[0].editor.validate',
      ],
      [
        'more than 200 editor options',
        grid({
          columns: [
            {
              id: 'a',
              editor: {
                kind: 'select',
                options: Array.from({ length: 201 }, (_, value) => ({ value })),
              },
            },
          ],
        }),
        'limit-exceeded $.root.props.columns[0].editor.options',
      ],
      [
        'an editor option label longer than 200 characters',
        grid({
          columns: [{ id: 'a', editor: { options: [{ value: 1, label: 'x'.repeat(201) }] } }],
        }),
        'limit-exceeded $.root.props.columns[0].editor.options[0].label',
      ],
      [
        'a bare value as an editor option',
        grid({ columns: [{ id: 'a', editor: { options: ['North'] } }] }),
        'invalid-property $.root.props.columns[0].editor.options[0]',
      ],
      [
        'an editor text limit above 10,000',
        grid({ columns: [{ id: 'a', editor: { maxLength: 10_001 } }] }),
        'limit-exceeded $.root.props.columns[0].editor.maxLength',
      ],
      [
        'an editor step of zero',
        grid({ columns: [{ id: 'a', editor: { step: 0 } }] }),
        'limit-exceeded $.root.props.columns[0].editor.step',
      ],
      [
        'more than 20,000 values in columns',
        grid({
          columns: Array.from({ length: 200 }, (_, column) => ({
            id: `c${column}`,
            editor: {
              kind: 'select',
              options: Array.from({ length: 200 }, (_, value) => ({ value })),
            },
          })),
        }),
        'limit-exceeded $.root.props.columns',
      ],
      [
        'two columns with the same id',
        grid({ columns: [{ id: 'a' }, { id: 'b' }, { id: 'a' }] }),
        'duplicate-id $.root.props.columns[2].id',
      ],
      [
        'a sort on a column that is not declared',
        grid({ columns: [{ id: 'a' }], sort: [{ column: 'b', direction: 'asc' }] }),
        'unknown-reference $.root.props.sort[0].column',
      ],
      [
        'a filter on a column that is not declared',
        grid({ columns: [{ id: 'a' }], filters: { b: { kind: 'set', values: [1] } } }),
        'unknown-reference $.root.props.filters.b',
      ],
      [
        'a group on a column that is not declared',
        grid({ columns: [{ id: 'a' }], group: [{ column: 'a', orderColumn: 'b' }] }),
        'unknown-reference $.root.props.group[0].orderColumn',
      ],
      [
        'a range over a column that is not declared',
        grid({
          columns: [{ id: 'a' }],
          ranges: [{ startRow: 0, startColumn: 'a', endColumn: 'z' }],
        }),
        'unknown-reference $.root.props.ranges[0].endColumn',
      ],
      [
        'view state for columns that are not declared',
        grid({
          columns: [{ id: 'a' }],
          view: {
            columnOrder: ['a', 'b'],
            columnWidths: { c: 100 },
            pinned: { left: ['d'] },
            hidden: ['e'],
            group: [{ column: 'f' }],
            sort: [{ column: 'g', direction: 'asc' }],
          },
        }),
        [
          'unknown-reference $.root.props.view.columnOrder[1]',
          'unknown-reference $.root.props.view.columnWidths.c',
          'unknown-reference $.root.props.view.pinned.left[0]',
          'unknown-reference $.root.props.view.hidden[0]',
          'unknown-reference $.root.props.view.group[0].column',
          'unknown-reference $.root.props.view.sort[0].column',
        ].join('; '),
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

    it('checks column references only when the document declares the columns', () => {
      // The host may assign `columns` itself; the grid ignores ids that no column has.
      expect(
        issuesOf(
          grid({
            ariaLabel: 'Sales',
            sort: [{ column: 'amount', direction: 'desc' }],
            ranges: [{ startRow: 0, startColumn: 'rep' }],
          }),
        ),
      ).to.deep.equal([]);
    });

    it('reports shape problems before references', () => {
      expect(
        rejection(
          grid({
            columns: [{ id: 'a', width: 1 }],
            sort: [{ column: 'missing', direction: 'asc' }],
          }),
        ),
      ).to.equal('limit-exceeded $.root.props.columns[0].width');
    });

    it('accepts number filter operands as numbers or decimal strings', () => {
      for (const value of [12.5, '12.5', '1e3', '-0.5', '1234567890123456789']) {
        expect(
          rejection(
            grid({ filters: { a: { kind: 'number', op: 'between', value, valueTo: 99 } } }),
          ),
          String(value),
        ).to.equal('');
      }
    });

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
