import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction, AgentUiValidationIssue } from '../src/index';

defineAeGrid();

const columns = [
  { id: 'order', header: 'Order', type: 'number', width: 90 },
  { id: 'region', header: 'Region', width: 140 },
  { id: 'quarter', header: 'Quarter', width: 100 },
  { id: 'rep', header: 'Sales rep', width: 160 },
  { id: 'amount', header: 'Amount', type: 'number', aggregate: 'sum' },
  { id: 'won', header: 'Won', type: 'boolean' },
];
const data = [
  { order: 1001, region: 'North', quarter: 'Q1', rep: 'Ada Lovelace', amount: 100, won: true },
  { order: 1002, region: 'South', quarter: 'Q1', rep: 'Grace Hopper', amount: 900, won: false },
  { order: 1003, region: 'North', quarter: 'Q2', rep: 'Alan Turing', amount: 250, won: true },
  { order: 1004, region: 'West', quarter: 'Q2', rep: 'Katherine Johnson', amount: 500, won: true },
  { order: 1005, region: 'North', quarter: 'Q2', rep: 'Edsger Dijkstra', amount: -40, won: false },
];
const base = { ariaLabel: 'Sales', rowId: 'order', columns, data };

const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-grid', props, ...extra },
});

function issuesOf(input: unknown): AgentUiValidationIssue[] {
  const result = validateAgentUi(input);
  return result.ok ? [] : result.issues;
}

/** What a document is rejected with, as `code path`; empty when it is valid. */
function rejection(input: unknown): string {
  return issuesOf(input)
    .map((issue) => `${issue.code} ${issue.path}`)
    .join('; ');
}

const list = <T>(length: number, item: (index: number) => T): T[] =>
  Array.from({ length }, (_, i) => item(i));
const names = (length: number) => list(length, (index) => `c${index}`);

describe('@aetherui-kit/agent with <ae-grid>: second wave', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:900px;height:400px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;
  const all = (element: HTMLElement, selector: string) => [
    ...shadow(element).querySelectorAll<HTMLElement>(selector),
  ];
  const texts = (element: HTMLElement, selector: string) =>
    all(element, selector).map((found) => (found.textContent ?? '').trim());
  const rowIdsOf = (element: AeGrid) =>
    list(element.rowCount, (index) => element.getRow(index)?.rowId);
  const press = (element: AeGrid, key: string, init: KeyboardEventInit = {}) =>
    (shadow(element).activeElement ?? element).dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      }),
    );

  async function render(input: unknown, actions: AgentUiAction[] = []) {
    const rendered = renderAgentUi(surface, input, {
      allowedComponents: ['ae-grid'],
      onAction: (action) => actions.push(action),
    });
    const element = rendered.element as AeGrid;
    await element.whenIdle();
    return { rendered, element };
  }

  /** A grid outside any document, to ask the grid itself where it stops. */
  async function bare(props: Record<string, unknown>) {
    const element = document.createElement('ae-grid') as AeGrid;
    element.setAttribute('aria-label', 'Bare');
    Object.assign(element, props);
    surface.append(element);
    await element.whenIdle();
    return element;
  }

  describe('limits: N is accepted, N + 1 is rejected', () => {
    const wide = { columns: names(40).map((id) => ({ id })) };
    const fields = (length: number) => names(length).map((column) => ({ column }));
    const nest = (depth: number): unknown =>
      depth === 1
        ? { id: 'g1', children: ['c0'] }
        : { id: `g${depth}`, children: [nest(depth - 1)] };
    const compound = (length: number) => ({
      kind: 'compound',
      join: 'and',
      conditions: list(length, (index) => ({ kind: 'number', op: 'gt', value: index })),
    });
    const rule = { when: { op: 'gt', value: 1 }, tone: 'info' };
    const keyValue = (extra: Record<string, unknown>) => ({
      detail: { template: 'keyValue', fields: ['a'], ...extra },
    });

    const cases: Array<[string, (n: number) => Record<string, unknown>, number, string]> = [
      ['pivot row groups', (n) => ({ ...wide, pivot: { rows: fields(n) } }), 8, 'pivot.rows'],
      ['pivot columns', (n) => ({ ...wide, pivot: { columns: fields(n) } }), 8, 'pivot.columns'],
      ['pivot values', (n) => ({ ...wide, pivot: { values: fields(n) } }), 20, 'pivot.values'],
      ['generated pivot columns', (n) => ({ pivot: { maxColumns: n } }), 1900, 'pivot.maxColumns'],
      [
        'pivot row groups in a view',
        (n) => ({ ...wide, view: { pivot: { rows: fields(n) } } }),
        8,
        'view.pivot.rows',
      ],
      [
        'fields of a detail',
        (n) => ({ detail: { template: 'keyValue', fields: names(n) } }),
        100,
        'detail.fields',
      ],
      ['height of a detail', (n) => keyValue({ height: n }), 2000, 'detail.height'],
      ['largest height of a detail', (n) => keyValue({ maxHeight: n }), 2000, 'detail.maxHeight'],
      [
        'open details in a view',
        (n) => ({ view: { detailExpanded: list(n, (index) => index) } }),
        500,
        'view.detailExpanded',
      ],
      [
        'rows pinned to the top',
        (n) => ({ pinnedRows: { top: list(n, (index) => ({ a: index })) } }),
        50,
        'pinnedRows.top',
      ],
      [
        'rows pinned to the bottom',
        (n) => ({ pinnedRows: { bottom: list(n, (index) => index) } }),
        50,
        'pinnedRows.bottom',
      ],
      [
        'row ids pinned by a view',
        (n) => ({ view: { pinnedRows: { top: list(n, (index) => index) } } }),
        50,
        'view.pinnedRows.top',
      ],
      [
        'column groups',
        (n) => ({ columnGroups: list(n, (index) => ({ id: `g${index}`, children: [] })) }),
        500,
        'columnGroups',
      ],
      [
        'column groups, counting nested ones',
        // 499 groups side by side, and a chain of n - 499 inside the first.
        (n) => ({
          columnGroups: [
            ...list(498, (index) => ({ id: `s${index}`, children: [] })),
            { id: 'top', children: n > 499 ? [nest(n - 499)] : [] },
          ],
        }),
        500,
        'columnGroups',
      ],
      [
        'entries of the column groups',
        // One group is one entry; its children and what it shows collapsed are the others.
        (n) => ({
          columnGroups: [
            { id: 'g', children: list(n - 1001, () => 'a'), collapsedShows: list(1000, () => 'a') },
          ],
        }),
        6000,
        'columnGroups',
      ],
      [
        'collapsed column groups in a view',
        (n) => ({ view: { collapsedColumnGroups: names(n) } }),
        500,
        'view.collapsedColumnGroups',
      ],
      [
        'conditional rules of a column',
        (n) => ({ columns: [{ id: 'a', conditional: list(n, () => rule) }] }),
        20,
        'columns[0].conditional',
      ],
      ['flex of a column', (n) => ({ columns: [{ id: 'a', flex: n }] }), 1000, 'columns[0].flex'],
      [
        'lines of a textarea editor',
        (n) => ({ columns: [{ id: 'a', editor: { kind: 'textarea', rows: n } }] }),
        20,
        'columns[0].editor.rows',
      ],
      [
        'conditions of a compound filter',
        (n) => ({ filters: { a: compound(n) } }),
        2,
        'filters.a.conditions',
      ],
      [
        'conditions of a compound condition',
        (n) => ({ columns: [{ id: 'a', conditional: [{ when: compound(n), bold: true }] }] }),
        2,
        'columns[0].conditional[0].when.conditions',
      ],
      [
        'characters of a path delimiter',
        (n) => ({ tree: { pathField: 'path', pathDelimiter: ':'.repeat(n) } }),
        8,
        'tree.pathDelimiter',
      ],
      [
        'characters of a column group id',
        (n) => ({ columnGroups: [{ id: 'g'.repeat(n), children: [] }] }),
        200,
        'columnGroups[0].id',
      ],
      [
        'characters of a column group header',
        (n) => ({ columnGroups: [{ id: 'g', header: 'h'.repeat(n), children: [] }] }),
        200,
        'columnGroups[0].header',
      ],
      [
        'characters of a detail label',
        (n) => ({
          detail: { template: 'keyValue', fields: [{ field: 'a', label: 'l'.repeat(n) }] },
        }),
        200,
        'detail.fields[0].label',
      ],
    ];
    for (const [title, props, max, path] of cases) {
      it(`${max.toLocaleString('en-US')} ${title}`, () => {
        expect(rejection(grid(props(max)))).to.equal('');
        expect(rejection(grid(props(max + 1)))).to.equal(`limit-exceeded $.root.props.${path}`);
      });
    }

    it('5 levels of column groups', () => {
      expect(rejection(grid({ columnGroups: [nest(5)] }))).to.equal('');
      // The sixth level may only hold column ids.
      expect(rejection(grid({ columnGroups: [nest(6)] }))).to.equal(
        'invalid-property $.root.props.columnGroups[0].children[0].children[0].children[0].children[0].children[0]',
      );
    });

    it('the lower ends of the ranges', () => {
      const lower: Array<[Record<string, unknown>, Record<string, unknown>, string]> = [
        [{ pivot: { maxColumns: 1 } }, { pivot: { maxColumns: 0 } }, 'pivot.maxColumns'],
        [keyValue({ height: 48 }), keyValue({ height: 47 }), 'detail.height'],
        [keyValue({ maxHeight: 48 }), keyValue({ maxHeight: 47 }), 'detail.maxHeight'],
        [
          { columns: [{ id: 'a', flex: 0.001 }] },
          { columns: [{ id: 'a', flex: 0 }] },
          'columns[0].flex',
        ],
        [
          { columns: [{ id: 'a', editor: { kind: 'textarea', rows: 1 } }] },
          { columns: [{ id: 'a', editor: { kind: 'textarea', rows: 0 } }] },
          'columns[0].editor.rows',
        ],
      ];
      for (const [accepted, refused, path] of lower) {
        expect(rejection(grid(accepted)), path).to.equal('');
        expect(rejection(grid(refused)), path).to.equal(`limit-exceeded $.root.props.${path}`);
      }
      // Whole numbers only where the grid would round.
      expect(rejection(grid({ pivot: { maxColumns: 10.5 } }))).to.equal(
        'invalid-property $.root.props.pivot.maxColumns',
      );
      expect(
        rejection(grid({ columns: [{ id: 'a', editor: { kind: 'textarea', rows: 2.5 } }] })),
      ).to.equal('invalid-property $.root.props.columns[0].editor.rows');
      // Lists that may not be empty.
      expect(rejection(grid({ detail: { template: 'keyValue', fields: [] } }))).to.equal(
        'invalid-property $.root.props.detail.fields',
      );
      expect(rejection(grid({ filters: { a: compound(0) } }))).to.equal(
        'invalid-property $.root.props.filters.a.conditions',
      );
      expect(rejection(grid({ tree: { pathField: 'path', pathDelimiter: '' } }))).to.equal(
        'invalid-property $.root.props.tree.pathDelimiter',
      );
    });

    it('does not walk a list that is over its limit', () => {
      let read = 0;
      const counted = new Proxy(
        { id: 'g', children: [] },
        {
          get(target, key, receiver) {
            read += 1;
            return Reflect.get(target, key, receiver);
          },
          ownKeys(target) {
            read += 1;
            return Reflect.ownKeys(target);
          },
        },
      );
      expect(rejection(grid({ columnGroups: list(501, () => counted) }))).to.equal(
        'limit-exceeded $.root.props.columnGroups',
      );
      expect(read).to.equal(0);
      // The total stops the walk too: the 3,000 ids of the second group are counted, not read.
      const children = () =>
        new Proxy(
          list(3000, () => 'a'),
          {
            get(target, key, receiver) {
              if (key !== 'length') read += 1;
              return Reflect.get(target, key, receiver);
            },
          },
        );
      expect(
        rejection(
          grid({
            columnGroups: [
              { id: 'g', children: list(3000, () => 'a') },
              { id: 'h', children: children() },
            ],
          }),
        ),
      ).to.equal('limit-exceeded $.root.props.columnGroups');
      expect(read).to.be.lessThan(10);
    });

    it('the grid itself stops at the same numbers', async () => {
      const warn = console.warn;
      console.warn = () => {};
      try {
        const element = await bare({ columns: names(40).map((id) => ({ id })), data: [] });
        const fieldsOf = (length: number) => names(length).map((column) => ({ column }));

        element.pivot = { rows: fieldsOf(9) };
        expect(element.pivot?.rows?.length).to.equal(8);
        element.pivot = { columns: fieldsOf(9) };
        expect(element.pivot?.columns?.length).to.equal(8);
        element.pivot = { values: fieldsOf(21) };
        expect(element.pivot?.values?.length).to.equal(20);
        element.pivot = { maxColumns: 1900 };
        expect(element.pivot?.maxColumns).to.equal(1900);
        element.pivot = { maxColumns: 1901 };
        expect(element.pivot?.maxColumns).to.equal(1900);
        element.pivot = null;

        element.detail = { template: 'keyValue', fields: names(101) };
        expect(element.detail?.fields?.length).to.equal(100);
        element.detail = { template: 'keyValue', fields: ['a'], height: 2001, maxHeight: 47 };
        expect(element.detail).to.include({ height: 2000, maxHeight: 48 });
        element.detail = null;

        element.pinnedRows = {
          top: list(51, (index) => ({ c0: index })),
          bottom: list(51, (index) => ({ c0: index })),
        };
        expect(element.pinnedRows.top?.length).to.equal(50);
        expect(element.pinnedRows.bottom?.length).to.equal(50);
        element.pinnedRows = {};

        const countGroups = (groups: unknown): number =>
          (Array.isArray(groups) ? groups : []).reduce(
            (sum: number, entry) =>
              typeof entry === 'object' && entry !== null
                ? sum + 1 + countGroups((entry as { children: unknown }).children)
                : sum,
            0,
          );
        element.columnGroups = [nest(6)] as AeGrid['columnGroups'];
        expect(countGroups(element.columnGroups)).to.equal(5);
        element.columnGroups = list(501, (index) => ({ id: `g${index}`, children: [] }));
        expect(element.columnGroups.length).to.equal(500);
        element.columnGroups = [];

        element.filters = { c0: compound(3) } as AeGrid['filters'];
        expect((element.filters.c0 as { conditions: unknown[] }).conditions.length).to.equal(2);
        element.filters = {};

        element.detail = { template: 'keyValue', fields: ['c0'] };
        element.view = { detailExpanded: list(501, (index) => index) };
        await element.whenIdle();
        expect(element.view.detailExpanded?.length).to.equal(500);
        element.view = { collapsedColumnGroups: names(501) };
        element.tree = { pathField: 'c0', pathDelimiter: ':'.repeat(8) };
        expect(element.tree).to.deep.equal({ pathField: 'c0', pathDelimiter: '::::::::' });
        element.tree = { pathField: 'c0', pathDelimiter: ':'.repeat(9) };
        expect(element.tree).to.deep.equal({ pathField: 'c0' });
      } finally {
        console.warn = warn;
      }
    });
  });

  describe('what a document may not set', () => {
    it('leaves server-side rows and the message texts to the host application', () => {
      const remote = issuesOf(grid({ ariaLabel: 'Sales', remote: { rowCount: 100 } }));
      expect(remote.map((issue) => `${issue.code} ${issue.path}`)).to.deep.equal([
        'unknown-property $.root.props.remote',
      ]);
      expect(remote[0].message).to.contain('can only be set by the host application');
      expect(remote[0].message).to.contain('row requests');

      const messages = issuesOf(grid({ ariaLabel: 'Sales', messages: { menuSortAsc: 'Pwned' } }));
      expect(messages.map((issue) => `${issue.code} ${issue.path}`)).to.deep.equal([
        'unknown-property $.root.props.messages',
      ]);
      expect(messages[0].message).to.contain('can only be set by the host application');

      // Neither is rendered, not even as null.
      for (const props of [{ remote: null }, { messages: {} }, { treeIssues: null }]) {
        expect(() => renderAgentUi(surface, grid(props))).to.throw();
        expect(surface.childElementCount).to.equal(0);
      }
    });

    it('offers no action for the requests of server-side rows or the status bar', () => {
      for (const name of [
        'ae-grid-rows-request',
        'ae-grid-filter-values-request',
        'ae-grid-status-change',
      ]) {
        expect(rejection(grid({}, { actions: { [name]: 'x' } }))).to.equal(
          `unknown-event $.root.actions.${name}`,
        );
      }
      const offered = [
        'ae-grid-pivot',
        'ae-grid-detail-toggle',
        'ae-grid-column-group-toggle',
        'ae-grid-row-move',
        'ae-grid-tree-issues',
        'ae-grid-cut',
      ];
      const actions = Object.fromEntries(offered.map((name) => [name, `on-${name}`]));
      expect(issuesOf(grid({ ariaLabel: 'Sales' }, { actions }))).to.deep.equal([]);
    });

    it('takes the field list of a detail, not the nested grid', () => {
      const nested = { field: 'orders', columns: [{ id: 'no' }], rowId: 'no' };
      expect(rejection(grid({ detail: nested }))).to.equal(
        'invalid-property $.root.props.detail.template; invalid-property $.root.props.detail.fields; unknown-property $.root.props.detail.field; unknown-property $.root.props.detail.columns; unknown-property $.root.props.detail.rowId',
      );
      expect(
        rejection(grid({ detail: { template: 'keyValue', fields: ['a'], columns: [] } })),
      ).to.equal('unknown-property $.root.props.detail.columns');
      expect(rejection(grid({ detail: { template: 'html', fields: ['a'] } }))).to.equal(
        'invalid-property $.root.props.detail.template',
      );
      // Rows of a nested grid would have to be lists inside cells, which are refused as before.
      expect(rejection(grid({ data: [{ orders: [{ no: 1 }] }] }))).to.equal(
        'invalid-property $.root.props.data[0].orders',
      );
      expect(() => renderAgentUi(surface, grid({ ariaLabel: 'Sales', detail: nested }))).to.throw();
      expect(surface.childElementCount).to.equal(0);
    });

    it('rejects properties that cannot be combined', () => {
      const pivot = { rows: [{ column: 'region' }] };
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ pivot, group: [{ column: 'region' }] }, 'group'],
        [{ pivot, tree: { parentField: 'parent' } }, 'tree'],
        [{ pivot, tree: null }, 'tree'],
        [{ pivot: null, columnGroups: [] }, 'columnGroups'],
        [{ view: { pivot }, tree: { parentField: 'parent' } }, 'tree'],
        [{ view: { pivot }, columnGroups: [{ id: 'g', children: ['region'] }] }, 'columnGroups'],
        [{ view: { pivot }, pivot }, 'pivot'],
        [{ view: { pivot }, group: [{ column: 'region' }] }, 'group'],
        [{ view: { group: [{ column: 'region' }] }, pivot }, 'pivot'],
        [{ view: { aggregates: {} }, aggregates: { amount: 'avg' } }, 'aggregates'],
        [{ view: { pinnedRows: { top: [1001] } }, pinnedRows: { top: [1002] } }, 'pinnedRows'],
        [
          { detail: { template: 'keyValue', fields: ['rep'] }, tree: { parentField: 'parent' } },
          'tree',
        ],
      ];
      for (const [props, name] of cases) {
        expect(rejection(grid({ ...base, ...props })), JSON.stringify(props)).to.equal(
          `conflicting-properties $.root.props.${name}`,
        );
      }
      const [issue] = issuesOf(grid({ ...base, pivot, group: [{ column: 'region' }] }));
      expect(issue.message).to.equal(
        '"group" cannot be set together with "pivot": a pivot is shown instead of groups, a tree or column groups. Set one of them.',
      );
      // A view that does not carry the key is no conflict: the separate property follows it.
      expect(rejection(grid({ ...base, view: {}, pivot }))).to.equal('');
      expect(
        rejection(grid({ ...base, view: { sort: [] }, aggregates: { amount: 'avg' } })),
      ).to.equal('');
      // Pinned rows next to a view that does not pin any are fine, and so is a view on its own.
      expect(
        rejection(
          grid({ ...base, view: { sort: [] }, pinnedRows: { bottom: [{ rep: 'Total' }] } }),
        ),
      ).to.equal('');
      expect(rejection(grid({ ...base, view: { pivot, aggregates: { amount: 'avg' } } }))).to.equal(
        '',
      );
    });

    it("keeps the ids of the grid's own columns for the grid", () => {
      for (const id of [
        'ae-grid:select',
        'ae-grid:detail',
        'ae-grid:rownum',
        'ae-grid:rowdrag',
        'pivot:rows',
        'pivot:total:amount:sum',
        'pivot:["North"]:amount:sum',
      ]) {
        expect(rejection(grid({ columns: [{ id }] })), id).to.equal(
          'reserved-id $.root.props.columns[0].id',
        );
      }
    });

    it('lets a pivot be sorted and arranged by its generated columns, and nothing else', () => {
      const generated = 'pivot:total:amount:sum';
      expect(
        rejection(
          grid({
            ...base,
            sort: [{ column: generated, direction: 'desc' }],
            ranges: [{ startRow: 0, startColumn: 'pivot:rows', endColumn: generated }],
          }),
        ),
      ).to.equal('');
      expect(
        rejection(
          grid({
            ...base,
            view: {
              sort: [{ column: 'pivot:rows', direction: 'asc' }],
              columnOrder: ['pivot:rows', generated],
              columnWidths: { [generated]: 120 },
              pinned: { right: [generated] },
              hidden: ['pivot:["Q1"]:amount:sum'],
            },
          }),
        ),
      ).to.equal('');
      // The grid's own columns are not generated by a pivot.
      expect(
        rejection(grid({ ...base, sort: [{ column: 'ae-grid:select', direction: 'asc' }] })),
      ).to.equal('unknown-reference $.root.props.sort[0].column');
      // Filters, groups, aggregates, column groups and the pivot itself name columns of the data.
      const refused: Array<[Record<string, unknown>, string]> = [
        [
          { filters: { [generated]: { kind: 'number', op: 'gt', value: 1 } } },
          `filters["${generated}"]`,
        ],
        [{ group: [{ column: 'pivot:rows' }] }, 'group[0].column'],
        [{ aggregates: { [generated]: 'sum' } }, `aggregates["${generated}"]`],
        [{ pivot: { rows: [{ column: 'pivot:rows' }] } }, 'pivot.rows[0].column'],
        [{ pivot: { values: [{ column: generated }] } }, 'pivot.values[0].column'],
        [{ columnGroups: [{ id: 'g', children: [generated] }] }, 'columnGroups[0].children[0]'],
        [
          { view: { filters: { 'pivot:rows': { kind: 'set', values: [] } } } },
          'view.filters["pivot:rows"]',
        ],
      ];
      for (const [props, path] of refused) {
        expect(rejection(grid({ ...base, ...props })), path).to.equal(
          `unknown-reference $.root.props.${path}`,
        );
      }
    });

    it('takes a generated id of 20,000 characters wherever a shown column is named', () => {
      // A generated id holds the keys of its pivot columns, so it is longer than a name.
      const id = (length: number) => `pivot:${'x'.repeat(length - 6)}`;
      const places: Array<[(column: string) => Record<string, unknown>, string]> = [
        [(column) => ({ sort: [{ column, direction: 'asc' }] }), 'sort[0].column'],
        [(column) => ({ view: { sort: [{ column, direction: 'asc' }] } }), 'view.sort[0].column'],
        [(column) => ({ view: { columnOrder: [column] } }), 'view.columnOrder[0]'],
        [(column) => ({ view: { hidden: [column] } }), 'view.hidden[0]'],
        [(column) => ({ view: { pinned: { left: [column] } } }), 'view.pinned.left[0]'],
        [(column) => ({ ranges: [{ startRow: 0, startColumn: column }] }), 'ranges[0].startColumn'],
      ];
      for (const [props, path] of places) {
        expect(rejection(grid({ ...base, ...props(id(20_000)) })), path).to.equal('');
        expect(rejection(grid({ ...base, ...props(id(20_001)) })), path).to.equal(
          `limit-exceeded $.root.props.${path}`,
        );
        // The id of a column of the document stays a name.
        expect(rejection(grid({ ...base, ...props('x'.repeat(201)) })), path).to.equal(
          `limit-exceeded $.root.props.${path}`,
        );
      }
      expect(rejection(grid({ ...base, view: { columnWidths: { [id(20_000)]: 120 } } }))).to.equal(
        '',
      );
      expect(rejection(grid({ ...base, view: { columnWidths: { [id(20_001)]: 120 } } }))).to.match(
        /^limit-exceeded \$\.root\.props\.view\.columnWidths/,
      );
      expect(
        rejection(grid({ ...base, view: { columnWidths: { ['x'.repeat(201)]: 120 } } })),
      ).to.match(/^limit-exceeded \$\.root\.props\.view\.columnWidths/);
    });

    it('keeps one sort list for the table and the pivot, with or without a pivot', () => {
      const table = (count: number) =>
        names(count).map((column) => ({ column, direction: 'asc' as const }));
      const pivoted = (count: number) =>
        list(count, (index) => ({
          column: `pivot:["k${index}"]:amount:sum`,
          direction: 'desc' as const,
        }));
      const wide = { columns: names(40).map((id) => ({ id })) };
      const pivot = {
        rows: [{ column: 'region' }],
        values: [{ column: 'amount', aggregate: 'sum' }],
      };

      // Entries of both sides, no pivot set: the generated ids wait until a pivot is shown.
      const mixed = [
        { column: 'region', direction: 'asc' },
        { column: 'pivot:total:amount:sum', direction: 'desc' },
        { column: 'pivot:rows', direction: 'asc', nulls: 'last' },
        { column: 'amount', direction: 'desc' },
      ];
      expect(rejection(grid({ ...base, sort: mixed }))).to.equal('');
      expect(rejection(grid({ ...base, view: { sort: mixed } }))).to.equal('');
      // And with a pivot set: the columns of the data wait.
      expect(rejection(grid({ ...base, pivot, sort: mixed }))).to.equal('');
      // Only a column that is neither is refused.
      expect(
        rejection(grid({ ...base, sort: [...mixed, { column: 'missing', direction: 'asc' }] })),
      ).to.equal('unknown-reference $.root.props.sort[4].column');
      expect(
        rejection(grid({ ...base, sort: [{ column: 'ae-grid:rownum', direction: 'asc' }] })),
      ).to.equal('unknown-reference $.root.props.sort[0].column');

      // 16 sort keys for each side.
      for (const where of ['sort', 'view.sort']) {
        const at = (sort: unknown) => (where === 'sort' ? { sort } : { view: { sort } });
        const refused = `limit-exceeded $.root.props.${where}`;
        expect(rejection(grid({ ...wide, ...at([...table(16), ...pivoted(16)]) })), where).to.equal(
          '',
        );
        expect(rejection(grid({ ...wide, ...at([...table(17), ...pivoted(2)]) })), where).to.equal(
          refused,
        );
        expect(rejection(grid({ ...wide, ...at([...table(2), ...pivoted(17)]) })), where).to.equal(
          refused,
        );
        expect(rejection(grid({ ...wide, ...at(pivoted(17)) })), where).to.equal(refused);
        expect(rejection(grid({ ...wide, ...at([...table(17), ...pivoted(16)]) })), where).to.equal(
          refused,
        );
      }
    });

    it('compares a cell with another column of its row through "of"', () => {
      const rule = (extra: Record<string, unknown>) => ({
        columns: [
          { id: 'fare', type: 'number' },
          { id: 'note' },
          { id: 'tip', type: 'number', conditional: [{ tone: 'positive', ...extra }] },
        ],
      });
      const accepted = [
        { when: { op: 'gte', value: 0.2 }, of: 'fare' },
        { when: { kind: 'number', op: 'lt', value: '0.05' }, of: 'fare', bold: true },
        { when: { op: 'between', value: 0.1, valueTo: 0.3 }, of: 'fare' },
        { when: { op: 'equals', value: 1 }, of: 'tip' },
        { when: { op: 'notEquals', value: 1 }, of: 'note' },
        { when: { op: 'gt', value: 0 }, of: 'x'.repeat(200) },
      ];
      for (const extra of accepted) {
        const input = rule(extra);
        if (extra.of === 'x'.repeat(200)) input.columns.push({ id: extra.of });
        expect(rejection(grid(input)), JSON.stringify(extra).slice(0, 80)).to.equal('');
      }
      const at = '$.root.props.columns[2].conditional[0]';
      const refused: Array<[Record<string, unknown>, string]> = [
        // The other column is one of the document.
        [{ when: { op: 'gte', value: 0.2 }, of: 'missing' }, 'unknown-reference of'],
        [{ when: { op: 'gte', value: 0.2 }, of: 'pivot:rows' }, 'unknown-reference of'],
        [{ when: { op: 'gte', value: 0.2 }, of: 'x'.repeat(201) }, 'limit-exceeded of'],
        [{ when: { op: 'gte', value: 0.2 }, of: '' }, 'invalid-property of'],
        [{ when: { op: 'gte', value: 0.2 }, of: 5 }, 'invalid-property of'],
        [{ when: { op: 'gte', value: 0.2 }, of: null }, 'invalid-property of'],
        [{ when: { op: 'gte', value: 0.2 }, of: ['fare'] }, 'invalid-property of'],
        // The condition is one number comparison with a value.
        [{ when: { op: 'contains', value: '1' }, of: 'fare' }, 'invalid-property when.op'],
        [{ when: { op: 'before', value: '2024' }, of: 'fare' }, 'invalid-property when.op'],
        [{ when: { op: 'blank' }, of: 'fare' }, 'invalid-property when.op'],
        [
          { when: { op: 'notBetween', value: 1, valueTo: 2 }, of: 'fare' },
          'invalid-property when.op',
        ],
        [{ when: { op: 'gte' }, of: 'fare' }, 'invalid-property when.value'],
        [{ when: { op: 'gte', value: true }, of: 'fare' }, 'invalid-property when.value'],
        [{ when: { op: 'gte', value: 'abc' }, of: 'fare' }, 'invalid-property when.value'],
        [
          { when: { kind: 'text', op: 'equals', value: '1' }, of: 'fare' },
          'invalid-property when.kind',
        ],
        [{ when: { kind: 'set', values: [1] }, of: 'fare' }, 'unknown-property when.values'],
        [
          {
            when: {
              kind: 'compound',
              join: 'and',
              conditions: [{ kind: 'number', op: 'gt', value: 1 }],
            },
            of: 'fare',
          },
          'unknown-property when.conditions',
        ],
        [
          { when: { op: 'gte', value: 0.2, caseSensitive: true }, of: 'fare' },
          'unknown-property when.caseSensitive',
        ],
      ];
      for (const [extra, expected] of refused) {
        const [code, key] = expected.split(' ');
        const found = issuesOf(grid(rule(extra))).map((issue) => `${issue.code} ${issue.path}`);
        const label = JSON.stringify(extra).slice(0, 80);
        expect(found, label).to.include(`${code} ${at}.${key}`);
        // Nothing else in the document is at fault.
        for (const issue of found) expect(issue, label).to.contain(` ${at}.`);
      }
      // Without "of" the same conditions are what they were.
      expect(rejection(grid(rule({ when: { op: 'blank' } })))).to.equal('');
      expect(rejection(grid(rule({ when: { op: 'gte', value: true } })))).to.equal('');
    });

    it('keeps the rows with the N largest or smallest values through "top" and "bottom"', () => {
      const filtered = (filter: unknown) => grid({ ...base, filters: { amount: filter } });
      const at = '$.root.props.filters.amount';
      for (const filter of [
        { kind: 'number', op: 'top', value: 3 },
        { kind: 'number', op: 'bottom', value: 1 },
        { kind: 'number', op: 'top', value: 1_000_000_000 },
      ]) {
        expect(rejection(filtered(filter)), JSON.stringify(filter)).to.equal('');
        expect(rejection(grid({ ...base, view: { filters: { amount: filter } } }))).to.equal('');
      }
      for (const [filter, expected] of [
        [{ kind: 'number', op: 'top', value: 1_000_000_001 }, `limit-exceeded ${at}.value`],
        [{ kind: 'number', op: 'bottom', value: 0 }, `limit-exceeded ${at}.value`],
        [{ kind: 'number', op: 'top', value: -3 }, `limit-exceeded ${at}.value`],
        [{ kind: 'number', op: 'top', value: 2.5 }, `invalid-property ${at}.value`],
        // A count is a number, not the text an operand beyond 2^53 may be.
        [{ kind: 'number', op: 'top', value: '10' }, `invalid-property ${at}.value`],
        [{ kind: 'number', op: 'top', value: null }, `invalid-property ${at}.value`],
        [{ kind: 'number', op: 'top' }, `invalid-property ${at}.value`],
        [{ kind: 'number', op: 'highest', value: 3 }, `invalid-property ${at}.op`],
        [{ kind: 'text', op: 'top', value: '3' }, `invalid-property ${at}.op`],
        [{ kind: 'date', op: 'top', value: 3 }, `invalid-property ${at}.op`],
        // A statement about the whole column: not half of two conditions.
        [
          {
            kind: 'compound',
            join: 'and',
            conditions: [
              { kind: 'number', op: 'top', value: 3 },
              { kind: 'number', op: 'gt', value: 0 },
            ],
          },
          `invalid-property ${at}.conditions[0].op`,
        ],
      ] as Array<[unknown, string]>) {
        expect(rejection(filtered(filter)), JSON.stringify(filter)).to.equal(expected);
      }
      // The other operators keep their operands: a fraction, or text for a large whole number.
      expect(rejection(filtered({ kind: 'number', op: 'gte', value: 2.5 }))).to.equal('');
      expect(
        rejection(filtered({ kind: 'number', op: 'lt', value: '12345678901234567890' })),
      ).to.equal('');

      // Nor the condition of a formatting rule, which looks at one cell.
      const rule = (when: unknown, extra: Record<string, unknown> = {}) =>
        grid({
          ...base,
          columns: [
            ...columns.slice(0, 4),
            { ...columns[4], conditional: [{ when, tone: 'positive', ...extra }] },
            columns[5],
          ],
        });
      const whenAt = '$.root.props.columns[4].conditional[0].when';
      expect(rejection(rule({ op: 'top', value: 3 }))).to.equal(`invalid-property ${whenAt}.op`);
      expect(rejection(rule({ kind: 'number', op: 'bottom', value: 3 }))).to.equal(
        `invalid-property ${whenAt}.op`,
      );
      expect(rejection(rule({ op: 'top', value: 3 }, { of: 'order' }))).to.equal(
        `invalid-property ${whenAt}.op`,
      );
    });

    it('checks the references of the new keys against the columns and groups of the document', () => {
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ aggregates: { missing: 'sum' } }, 'unknown-reference $.root.props.aggregates.missing'],
        [
          { pivot: { rows: [{ column: 'missing' }] } },
          'unknown-reference $.root.props.pivot.rows[0].column',
        ],
        [
          { columnGroups: [{ id: 'g', children: ['region', 'missing'] }] },
          'unknown-reference $.root.props.columnGroups[0].children[1]',
        ],
        [
          { columnGroups: [{ id: 'g', children: ['region'], collapsedShows: ['missing'] }] },
          'unknown-reference $.root.props.columnGroups[0].collapsedShows[0]',
        ],
        [
          {
            columnGroups: [
              { id: 'g', children: ['region'] },
              { id: 'h', children: [{ id: 'g', children: ['rep'] }] },
            ],
          },
          'duplicate-id $.root.props.columnGroups[1].children[0].id',
        ],
        [
          {
            columnGroups: [{ id: 'g', children: ['region'] }],
            view: { collapsedColumnGroups: ['missing'] },
          },
          'unknown-reference $.root.props.view.collapsedColumnGroups[0]',
        ],
        [
          { view: { aggregates: { missing: null } } },
          'unknown-reference $.root.props.view.aggregates.missing',
        ],
      ];
      for (const [props, expected] of cases) {
        expect(rejection(grid({ ...base, ...props })), expected).to.equal(expected);
      }
      // A group id may equal a column id: they are different kinds of id.
      expect(
        rejection(grid({ ...base, columnGroups: [{ id: 'region', children: ['region'] }] })),
      ).to.equal('');
    });

    it('rejects hostile shapes in every new place', () => {
      const proto = (extra: Record<string, unknown> = {}) =>
        JSON.parse(
          `{"__proto__":{"polluted":true}${Object.keys(extra).length ? ',' : ''}${JSON.stringify(extra).slice(1, -1)}}`,
        );
      const cases: Array<[string, Record<string, unknown>, string]> = [
        ['a pivot as a list', { pivot: [] }, 'invalid-property $.root.props.pivot'],
        [
          'an unknown pivot key',
          { pivot: { script: 'x' } },
          'unknown-property $.root.props.pivot.script',
        ],
        [
          'a prototype key in a pivot',
          { pivot: proto() },
          'unsafe-key $.root.props.pivot.__proto__',
        ],
        [
          'a pivot field that is not an object',
          { pivot: { rows: ['region'] } },
          'invalid-property $.root.props.pivot.rows[0]',
        ],
        [
          'an unknown aggregate in a pivot value',
          { pivot: { values: [{ column: 'amount', aggregate: 'eval' }] } },
          'invalid-property $.root.props.pivot.values[0].aggregate',
        ],
        [
          'the text "none" as an aggregate',
          { aggregates: { amount: 'none' } },
          'invalid-property $.root.props.aggregates.amount',
        ],
        [
          'a prototype key among the aggregates',
          { aggregates: proto() },
          'unsafe-key $.root.props.aggregates.__proto__',
        ],
        [
          'more aggregates than columns allowed',
          { aggregates: Object.fromEntries(names(201).map((name) => [name, 'sum'])) },
          'limit-exceeded $.root.props.aggregates',
        ],
        [
          'a detail field through the prototype',
          { detail: { template: 'keyValue', fields: ['constructor.prototype'] } },
          'unsafe-key $.root.props.detail.fields[0]',
        ],
        [
          'a labelled detail field through the prototype',
          { detail: { template: 'keyValue', fields: [{ field: '__proto__' }] } },
          'unsafe-key $.root.props.detail.fields[0].field',
        ],
        [
          'a detail field with markup for a renderer',
          { detail: { template: 'keyValue', fields: [{ field: 'a', render: '<img onerror=x>' }] } },
          'unknown-property $.root.props.detail.fields[0].render',
        ],
        [
          'a nested object in a pinned row',
          { pinnedRows: { top: [{ a: { b: 1 } }] } },
          'invalid-property $.root.props.pinnedRows.top[0].a',
        ],
        [
          'a prototype key in a pinned row',
          { pinnedRows: { bottom: [proto({ a: 1 })] } },
          'unsafe-key $.root.props.pinnedRows.bottom[0].__proto__',
        ],
        [
          'an oversized cell in a pinned row',
          { pinnedRows: { top: [{ a: 'x'.repeat(2001) }] } },
          'limit-exceeded $.root.props.pinnedRows.top[0].a',
        ],
        [
          'a pinned row with too many keys',
          { pinnedRows: { top: [Object.fromEntries(names(201).map((name) => [name, 1]))] } },
          'limit-exceeded $.root.props.pinnedRows.top[0]',
        ],
        [
          'an unknown band of pinned rows',
          { pinnedRows: { left: [] } },
          'unknown-property $.root.props.pinnedRows.left',
        ],
        [
          'a row object pinned by a view',
          { view: { pinnedRows: { top: [{ a: 1 }] } } },
          'invalid-property $.root.props.view.pinnedRows.top[0]',
        ],
        [
          'a column group without an id',
          { columnGroups: [{ children: [] }] },
          'invalid-property $.root.props.columnGroups[0].id',
        ],
        [
          'a column group without children',
          { columnGroups: [{ id: 'g' }] },
          'invalid-property $.root.props.columnGroups[0].children',
        ],
        [
          'a column id where a group is expected',
          { columnGroups: ['region'] },
          'invalid-property $.root.props.columnGroups[0]',
        ],
        [
          'a header that is not text',
          { columnGroups: [{ id: 'g', header: { html: '<b>x</b>' }, children: [] }] },
          'invalid-property $.root.props.columnGroups[0].header',
        ],
        [
          'a prototype key in a nested column group',
          { columnGroups: [{ id: 'g', children: [proto({ id: 'h', children: [] })] }] },
          'unsafe-key $.root.props.columnGroups[0].children[0].__proto__',
        ],
        [
          'an unknown tone',
          { columns: [{ id: 'a', conditional: [{ when: { op: 'blank' }, tone: 'red' }] }] },
          'invalid-property $.root.props.columns[0].conditional[0].tone',
        ],
        [
          'a rule with neither a tone nor bold',
          { columns: [{ id: 'a', conditional: [{ when: { op: 'blank' } }] }] },
          'invalid-property $.root.props.columns[0].conditional[0]',
        ],
        [
          'a rule without a condition',
          { columns: [{ id: 'a', conditional: [{ tone: 'info' }] }] },
          'invalid-property $.root.props.columns[0].conditional[0].when',
        ],
        [
          'a condition written as code',
          { columns: [{ id: 'a', conditional: [{ when: 'value > 100', tone: 'info' }] }] },
          'invalid-property $.root.props.columns[0].conditional[0].when',
        ],
        [
          'an unknown operator in a condition',
          {
            columns: [
              { id: 'a', conditional: [{ when: { op: 'matches', value: '.*' }, tone: 'info' }] },
            ],
          },
          'invalid-property $.root.props.columns[0].conditional[0].when.op',
        ],
        [
          'a style in a rule',
          {
            columns: [
              {
                id: 'a',
                conditional: [{ when: { op: 'blank' }, tone: 'info', style: 'color:red' }],
              },
            ],
          },
          'unknown-property $.root.props.columns[0].conditional[0].style',
        ],
        [
          'a condition with a kind the grid does not have',
          {
            columns: [
              { id: 'a', conditional: [{ when: { kind: 'regex', op: 'blank' }, bold: true }] },
            ],
          },
          'invalid-property $.root.props.columns[0].conditional[0].when.kind',
        ],
        [
          'a set filter inside a compound filter',
          {
            filters: {
              a: { kind: 'compound', join: 'or', conditions: [{ kind: 'set', values: [] }] },
            },
          },
          'invalid-property $.root.props.filters.a.conditions[0].kind',
        ],
        [
          'a compound filter inside a compound filter',
          {
            filters: {
              a: {
                kind: 'compound',
                join: 'or',
                conditions: [{ kind: 'compound', join: 'or', conditions: [] }],
              },
            },
          },
          'invalid-property $.root.props.filters.a.conditions[0].kind',
        ],
        [
          'a compound filter with a condition that has no kind',
          {
            filters: { a: { kind: 'compound', join: 'and', conditions: [{ op: 'gt', value: 1 }] } },
          },
          'invalid-property $.root.props.filters.a.conditions[0].kind',
        ],
        [
          'an unknown way to join conditions',
          {
            filters: {
              a: { kind: 'compound', join: 'xor', conditions: [{ kind: 'text', op: 'blank' }] },
            },
          },
          'invalid-property $.root.props.filters.a.join',
        ],
        ['a tree without a field', { tree: {} }, 'invalid-property $.root.props.tree'],
        [
          'a tree with a delimiter only',
          { tree: { pathDelimiter: '/' } },
          'invalid-property $.root.props.tree',
        ],
        [
          'a tree path field through the prototype',
          { tree: { pathField: 'a.__proto__' } },
          'unsafe-key $.root.props.tree.pathField',
        ],
        [
          'an unknown way to count empty values',
          { emptyValues: 'null' },
          'invalid-property $.root.props.emptyValues',
        ],
        [
          'a status bar that is not a boolean',
          { statusBar: 'yes' },
          'invalid-property $.root.props.statusBar',
        ],
        [
          'row numbers as a column definition',
          { rowNumbers: { width: 9999 } },
          'invalid-property $.root.props.rowNumbers',
        ],
        [
          'a row drag handler',
          { rowDrag: 'event => fetch("/x")' },
          'invalid-property $.root.props.rowDrag',
        ],
        [
          'an editor of an unknown kind',
          { columns: [{ id: 'a', editor: { kind: 'richtext' } }] },
          'invalid-property $.root.props.columns[0].editor.kind',
        ],
        [
          'a tooltip with content',
          { columns: [{ id: 'a', tooltip: '<b>hi</b>' }] },
          'invalid-property $.root.props.columns[0].tooltip',
        ],
        [
          'a copy option that is not a boolean',
          { clipboardOptions: { groupHeaders: 'all' } },
          'invalid-property $.root.props.clipboardOptions.groupHeaders',
        ],
      ];
      for (const [title, props, expected] of cases) {
        expect(rejection(grid(props)), title).to.equal(expected);
      }
      expect(({} as { polluted?: boolean }).polluted).to.equal(undefined);

      // Things that are not JSON are refused wherever they sit.
      const live: Array<[Record<string, unknown>, string]> = [
        [{ pinnedRows: { top: [{ a: () => 1 }] } }, 'pinnedRows.top[0].a'],
        [{ pinnedRows: { top: [document.createElement('div')] } }, 'pinnedRows.top[0]'],
        [{ columnGroups: [{ id: 'g', children: [new Map()] }] }, 'columnGroups[0].children[0]'],
        [{ pivot: { rows: [{ column: Symbol('x') }] } }, 'pivot.rows[0].column'],
        [{ aggregates: { a: () => 'sum' } }, 'aggregates.a'],
        [
          { columns: [{ id: 'a', conditional: [{ when: { op: 'gt', value: 10n }, bold: true }] }] },
          'columns[0].conditional[0].when.value',
        ],
        [{ columns: [{ id: 'a', editor: { kind: 'number', min: 10n } }] }, 'columns[0].editor.min'],
        [{ detail: { template: 'keyValue', fields: [NaN] } }, 'detail.fields[0]'],
      ];
      for (const [props, path] of live) {
        expect(rejection(grid(props)), path).to.equal(`invalid-property $.root.props.${path}`);
      }
    });

    it('accepts the conditions and bounds the grid documents', () => {
      const whens = [
        { op: 'gt', value: 100 },
        { op: 'contains', value: 'late' },
        { op: 'before', value: '2024-01-01' },
        { op: 'equals', value: true },
        { op: 'blank' },
        { op: 'between', value: 1, valueTo: 10 },
        { kind: 'text', op: 'startsWith', value: 'A', caseSensitive: true },
        { kind: 'number', op: 'equals', value: true },
        { kind: 'number', op: 'gte', value: '9007199254740993' },
        { kind: 'date', op: 'after', value: '2025-01-01' },
        { kind: 'set', values: ['North', null] },
        {
          kind: 'compound',
          join: 'and',
          conditions: [
            { kind: 'number', op: 'gt', value: 5 },
            { kind: 'number', op: 'lt', value: 10 },
          ],
        },
      ];
      for (const when of whens) {
        expect(
          rejection(grid({ columns: [{ id: 'a', conditional: [{ when, tone: 'info' }] }] })),
          JSON.stringify(when),
        ).to.equal('');
      }
      // With a kind, the operator and operands are those of that kind.
      expect(
        rejection(
          grid({
            columns: [
              {
                id: 'a',
                conditional: [{ when: { kind: 'text', op: 'gt', value: 'x' }, bold: true }],
              },
            ],
          }),
        ),
      ).to.equal('invalid-property $.root.props.columns[0].conditional[0].when.op');
      expect(
        rejection(
          grid({
            columns: [
              {
                id: 'a',
                conditional: [{ when: { kind: 'number', op: 'gt', value: 'ten' }, bold: true }],
              },
            ],
          }),
        ),
      ).to.equal('invalid-property $.root.props.columns[0].conditional[0].when.value');
      // A whole number beyond 2^53 is written as digits: JSON has no BigInt.
      expect(
        rejection(
          grid({
            columns: [
              {
                id: 'a',
                type: 'number',
                editable: true,
                editor: { kind: 'number', min: '-9007199254740993', max: '18446744073709551615' },
              },
              { id: 'b', editable: true, editor: { kind: 'textarea', rows: 6, maxLength: 500 } },
            ],
          }),
        ),
      ).to.equal('');
      expect(
        rejection(
          grid({ columns: [{ id: 'a', editor: { kind: 'number', max: '9'.repeat(65) } }] }),
        ),
      ).to.equal('limit-exceeded $.root.props.columns[0].editor.max');
      // Both ways to describe a tree, and both at once.
      for (const tree of [
        { parentField: 'parent' },
        { pathField: 'path' },
        { pathField: 'path', pathDelimiter: '::' },
        { parentField: 'parent', pathField: 'path' },
        null,
      ]) {
        expect(rejection(grid({ tree })), JSON.stringify(tree)).to.equal('');
      }
    });
  });

  describe('rendering', () => {
    it('renders a pivot, sorted by a generated column, and reports it as an action', async () => {
      const actions: AgentUiAction[] = [];
      const input = grid(
        {
          ...base,
          pivot: {
            rows: [{ column: 'region' }],
            columns: [{ column: 'quarter' }],
            values: [{ column: 'amount', aggregate: 'sum' }],
            rowTotals: true,
            grandTotal: true,
          },
          sort: [{ column: 'pivot:total:amount:sum', direction: 'desc' }],
        },
        { actions: { 'ae-grid-pivot': 'pivoted' } },
      );
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input, actions);

      expect(element.getPivotColumns().map((column) => column.id)).to.deep.equal([
        'pivot:rows',
        'pivot:["Q1"]:amount:sum',
        'pivot:["Q2"]:amount:sum',
        'pivot:total:amount:sum',
      ]);
      // South 900, West 500, North 310: by total, not by name.
      expect(rowIdsOf(element)).to.deep.equal(['["South"]', '["West"]', '["North"]', 'total']);
      expect(texts(element, '[part~="header-group-cell"]')).to.include.members(['Q1', 'Q2']);
      const north = element.getRow(2)?.data as Record<string, unknown>;
      expect(north['pivot:["Q1"]:amount:sum']).to.equal(100);
      expect(north['pivot:["Q2"]:amount:sum']).to.equal(210);
      expect(north['pivot:total:amount:sum']).to.equal(310);

      const pivoted = actions.filter((action) => action.actionId === 'pivoted');
      expect(pivoted.length).to.be.greaterThan(0);
      const detail = pivoted[pivoted.length - 1].detail as Record<string, unknown>;
      expect(detail).to.include({ rowCount: 4, columnCount: 3, truncated: false });
      expect(JSON.parse(JSON.stringify(detail))).to.deep.equal(detail);
      await expect(element).to.be.accessible();
    });

    it('applies a pivot from a view, with the column state of its generated columns', async () => {
      const { element } = await render(
        grid({
          ...base,
          view: {
            pivot: {
              rows: [{ column: 'region' }],
              values: [{ column: 'amount', aggregate: 'max' }],
            },
            sort: [{ column: 'pivot:[]:amount:max', direction: 'asc' }],
            columnWidths: { 'pivot:[]:amount:max': 222 },
          },
        }),
      );
      expect(rowIdsOf(element)).to.deep.equal(['["North"]', '["West"]', '["South"]']);
      expect(element.view.columnWidths?.['pivot:[]:amount:max']).to.equal(222);
    });

    it('opens the field list of a row and reports the toggle', async () => {
      const actions: AgentUiAction[] = [];
      const input = grid(
        {
          ...base,
          detail: {
            template: 'keyValue',
            fields: ['rep', { field: 'amount', label: 'Deal size' }, { field: 'note' }],
            maxHeight: 200,
          },
          view: { detailExpanded: [1003] },
        },
        { id: 'deals', actions: { 'ae-grid-detail-toggle': 'detail-toggled' } },
      );
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input, actions);

      expect(element.isDetailExpanded(1003)).to.equal(true);
      const open = element.getDetailElement(1003) as HTMLElement;
      expect([...open.querySelectorAll('dt')].map((term) => term.textContent)).to.deep.equal([
        'Sales rep',
        'Deal size',
        'note',
      ]);
      expect(open.querySelector('dd')?.textContent).to.equal('Alan Turing');
      // The detail is a list of text: no nested grid can come out of a document.
      expect(open.querySelector('ae-grid')).to.equal(null);

      const toggle = all(element, '[part~="detail-toggle"]')[0];
      toggle.click();
      await element.whenIdle();
      const toggled = actions.filter((action) => action.actionId === 'detail-toggled').pop();
      expect(toggled).to.deep.include({ componentId: 'deals', eventName: 'ae-grid-detail-toggle' });
      expect(toggled?.detail).to.deep.equal({
        rowId: 1001,
        rowIndex: 0,
        expanded: true,
        source: 'user',
      });
      await expect(element).to.be.accessible();
    });

    it('shows markup in a detail, a column group and a pinned row as text', async () => {
      const markup = '<img src=x onerror="window.pwned = true">';
      const { element } = await render(
        grid({
          ariaLabel: 'Sales',
          rowId: 'order',
          columns: [
            { id: 'order', type: 'number' },
            { id: 'rep', header: markup, tooltip: true },
          ],
          data: [{ order: 1, rep: markup }],
          detail: { template: 'keyValue', fields: [{ field: 'rep', label: markup }] },
          columnGroups: [{ id: 'people', header: markup, children: ['rep'] }],
          pinnedRows: { top: [{ rep: markup }] },
          view: { detailExpanded: [1] },
        }),
      );
      expect(shadow(element).querySelector('img')).to.equal(null);
      expect((window as { pwned?: boolean }).pwned).to.equal(undefined);
      expect(texts(element, '[part~="header-group-label"]')).to.deep.equal([markup]);
      expect(texts(element, '[part~="pinned-top"] [role="gridcell"]')).to.include(markup);
      expect(element.getDetailElement(1)?.querySelector('dt')?.textContent).to.equal(markup);
    });

    it('renders grouped headers above a pinned total row and reports a collapsed group', async () => {
      const actions: AgentUiAction[] = [];
      const input = grid(
        {
          ...base,
          columnGroups: [
            { id: 'deal', header: 'Deal', children: ['order', 'amount'] },
            {
              id: 'who',
              header: 'Who and where',
              collapsible: true,
              collapsedShows: ['rep'],
              children: ['rep', { id: 'place', header: 'Place', children: ['region', 'quarter'] }],
            },
          ],
          pinnedRows: { bottom: [{ rep: 'Total', amount: 1710 }] },
          view: { sort: [{ column: 'amount', direction: 'desc' }] },
        },
        { actions: { 'ae-grid-column-group-toggle': 'group-toggled' } },
      );
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input, actions);

      expect(texts(element, '[part~="header-group-label"]')).to.include.members([
        'Deal',
        'Who and where',
        'Place',
      ]);
      // The pinned row survives the view, and the view is applied.
      expect(element.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
      const pinned = texts(element, '[part~="pinned-bottom"] [role="gridcell"]');
      expect(pinned).to.include('Total');
      expect(pinned).to.include('1710');

      element.setColumnGroupCollapsed('who', true);
      await element.whenIdle();
      const toggled = actions.filter((action) => action.actionId === 'group-toggled').pop();
      expect(toggled?.detail).to.deep.equal({
        groupId: 'who',
        collapsed: true,
        collapsedColumnGroups: ['who'],
        source: 'api',
      });
      await expect(element).to.be.accessible();
    });

    it('keeps rows pinned by id when the document also has a view', async () => {
      const { element } = await render(
        grid({
          ...base,
          // Written before `rowId` and `view` on purpose: the order of keys does not matter.
          pinnedRows: { top: [1004, { rep: 'Target', amount: 2000 }] },
          view: { filters: { won: { kind: 'set', values: [true] } } },
        }),
      );
      expect(element.pinnedRows.top).to.deep.equal([1004, { rep: 'Target', amount: 2000 }]);
      expect(element.view.pinnedRows).to.deep.equal({ top: [1004], bottom: [] });
      expect(all(element, '[part~="pinned-top"] [role="row"]').length).to.equal(2);

      const fromView = await render(grid({ ...base, view: { pinnedRows: { bottom: [1002] } } }));
      expect(fromView.element.pinnedRows.bottom).to.deep.equal([1002]);
    });

    it('marks cells by conditional rules with a tone that is not color alone', async () => {
      const input = grid({
        ariaLabel: 'Sales',
        rowId: 'order',
        columns: [
          { id: 'order', type: 'number' },
          {
            id: 'amount',
            type: 'number',
            flex: 2,
            tooltip: true,
            conditional: [
              { when: { op: 'lt', value: 0 }, tone: 'negative', bold: true },
              { when: { kind: 'number', op: 'gte', value: 500 }, tone: 'positive' },
              {
                when: {
                  kind: 'compound',
                  join: 'and',
                  conditions: [
                    { kind: 'number', op: 'gt', value: 200 },
                    { kind: 'number', op: 'lt', value: 300 },
                  ],
                },
                tone: 'warning',
              },
            ],
          },
          {
            id: 'won',
            type: 'boolean',
            conditional: [{ when: { op: 'equals', value: false }, tone: 'muted' }],
          },
        ],
        data,
      });
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input);
      const tone = (rowIndex: number, columnId: string) =>
        (element.getCellElement(rowIndex, columnId) as HTMLElement).dataset.tone;

      expect(list(5, (index) => tone(index, 'amount'))).to.deep.equal([
        undefined,
        'positive',
        'warning',
        'positive',
        'negative',
      ]);
      expect(list(5, (index) => tone(index, 'won'))).to.deep.equal([
        undefined,
        'muted',
        undefined,
        undefined,
        'muted',
      ]);
      const negative = element.getCellElement(4, 'amount') as HTMLElement;
      expect(negative.hasAttribute('data-bold')).to.equal(true);
      expect(negative.getAttribute('aria-describedby')).to.be.a('string');
      await expect(element).to.be.accessible();
    });

    it('filters by two conditions on one column', async () => {
      const { element } = await render(
        grid({
          ...base,
          filters: {
            amount: {
              kind: 'compound',
              join: 'or',
              conditions: [
                { kind: 'number', op: 'lt', value: 0 },
                { kind: 'number', op: 'gte', value: 500 },
              ],
            },
          },
        }),
      );
      expect(rowIdsOf(element)).to.deep.equal([1002, 1004, 1005]);
    });

    it('builds a tree from path strings, rolls aggregates up and reports repaired links', async () => {
      const paths = await render(
        grid({
          ariaLabel: 'Files',
          columns: [{ id: 'name' }, { id: 'size', type: 'number', aggregate: 'sum' }],
          data: [
            { path: 'docs', name: 'docs' },
            { path: 'docs>api', name: 'api', size: 1 },
            { path: 'docs>api>grid.md', name: 'grid.md', size: 12 },
          ],
          tree: { pathField: 'path', pathDelimiter: '>' },
          view: { expansion: { default: 'expanded' }, aggregates: { size: 'max' } },
        }),
      );
      expect(paths.element.getAttribute('role')).to.equal('treegrid');
      expect(paths.element.rowCount).to.equal(3);
      expect(paths.element.getRow(0)?.tree).to.deep.include({ level: 0, descendantCount: 2 });
      expect(paths.element.getRow(0)?.tree?.aggregates).to.deep.equal({ size: 12 });
      paths.rendered.dispose();
      paths.element.remove();

      const actions: AgentUiAction[] = [];
      await render(
        grid(
          {
            ariaLabel: 'Places',
            rowId: 'id',
            columns: [{ id: 'id' }],
            data: [
              { id: 'eu', parent: null },
              { id: 'no', parent: 'eu' },
              { id: 'lost', parent: 'atlantis' },
            ],
            tree: { parentField: 'parent' },
          },
          { actions: { 'ae-grid-tree-issues': 'tree-repaired' } },
        ),
        actions,
      );
      expect(actions.map((action) => action.detail)).to.deep.equal([
        {
          missingParent: { count: 1, rowIds: ['lost'] },
          selfParent: { count: 0, rowIds: [] },
          cycle: { count: 0, rowIds: [] },
        },
      ]);
    });

    it('reports a row move as an action and leaves the data alone', async () => {
      const actions: AgentUiAction[] = [];
      const rows = data.map((row) => ({ ...row }));
      const input = grid(
        { ...base, data: rows, rowDrag: true, rowNumbers: true, statusBar: true },
        { actions: { 'ae-grid-row-move': 'row-moved' } },
      );
      expect(issuesOf(input)).to.deep.equal([]);
      const { element } = await render(input, actions);

      const headerIds = all(element, '[part~="header-cell"]').map(
        (header) => header.dataset.columnId,
      );
      expect(headerIds.slice(0, 2)).to.deep.equal(['ae-grid:rowdrag', 'ae-grid:rownum']);
      expect(all(element, '[part~="status-bar"]').length).to.equal(1);
      expect(texts(element, '[part~="status-item"][data-item="rows"]').join()).to.contain('5');

      element.focusCell(1, 'rep');
      expect(press(element, 'ArrowDown', { altKey: true })).to.equal(false);
      await element.whenIdle();
      expect(actions.map((action) => [action.actionId, action.detail])).to.deep.equal([
        ['row-moved', { rowId: 1002, fromIndex: 1, toIndex: 2, beforeRowId: 1004, source: 'user' }],
      ]);
      // `editMode` is "request": the application decides, and neither copy of the rows moved.
      expect(rowIdsOf(element)).to.deep.equal([1001, 1002, 1003, 1004, 1005]);
      expect(rows.map((row) => row.order)).to.deep.equal([1001, 1002, 1003, 1004, 1005]);
      await expect(element).to.be.accessible();
    });

    it('moves the row in the rendered copy of the data with editMode "apply"', async () => {
      const rows = data.map((row) => ({ ...row }));
      const { element } = await render(
        grid({ ...base, data: rows, rowDrag: true, editMode: 'apply' }),
      );
      element.focusCell(0, 'rep');
      press(element, 'ArrowDown', { altKey: true });
      await element.whenIdle();
      expect(rowIdsOf(element)).to.deep.equal([1002, 1001, 1003, 1004, 1005]);
      // The objects the caller passed in are not the ones the grid reorders.
      expect(rows.map((row) => row.order)).to.deep.equal([1001, 1002, 1003, 1004, 1005]);
    });

    it('guards a cut against spreadsheet formulas like a copy', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ariaLabel: 'Notes',
            rowId: 'id',
            cellSelection: 'range',
            editMode: 'apply',
            clipboardOptions: { groupHeaders: true },
            columns: [
              { id: 'id', type: 'number' },
              { id: 'note', editable: true },
            ],
            data: [
              { id: 1, note: '=1+1' },
              { id: 2, note: 'plain' },
            ],
          },
          { actions: { 'ae-grid-cut': 'cells-cut' } },
        ),
        actions,
      );
      expect(element.clipboardOptions).to.include({ guardFormulas: true, groupHeaders: true });
      element.focusCell(0, 'note');
      element.ranges = [{ startRow: 0, endRow: 1, startColumn: 'note', endColumn: 'note' }];
      await element.whenIdle();
      const event = new ClipboardEvent('cut', {
        clipboardData: new DataTransfer(),
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      (shadow(element).activeElement as HTMLElement).dispatchEvent(event);
      expect(event.clipboardData?.getData('text/plain')).to.equal("'=1+1\nplain");
      await new Promise((resolve) => setTimeout(resolve, 0));
      await element.whenIdle();
      const cut = actions.find((action) => action.actionId === 'cells-cut');
      expect(cut?.detail).to.include({ cellCount: 2, cleared: 2, source: 'user' });
    });

    it('takes the remaining flags as properties', async () => {
      const { element } = await render(
        grid({
          ariaLabel: 'Sales',
          autoColumns: false,
          emptyValues: 'sql',
          data,
        }),
      );
      expect(element.autoColumns).to.equal(false);
      expect(element.emptyValues).to.equal('sql');
      expect(all(element, '[part~="header-cell"]').length).to.equal(0);

      const generated = await render(grid({ ariaLabel: 'Sales', data }));
      expect(all(generated.element, '[part~="header-cell"]').length).to.equal(6);
    });
  });
});
