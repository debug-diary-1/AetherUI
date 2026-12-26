import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import {
  AgentUiValidationError,
  renderAgentUi,
  validateAgentUi,
  validateAgentUiJson,
} from '../src/index';
import type { AgentUiAction, AgentUiPolicy, AgentUiValidationIssue } from '../src/index';

defineAeGrid();

const node = (component: string, extra: Record<string, unknown> = {}) => ({ component, ...extra });
const doc = (root: unknown) => ({ version: '1', root });
const button = (extra: Record<string, unknown> = {}) =>
  doc(node('ae-button', { children: ['Save'], ...extra }));
const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  doc(node('ae-grid', { props, ...extra }));

function issuesOf(input: unknown, policy?: AgentUiPolicy): AgentUiValidationIssue[] {
  const result = validateAgentUi(input, policy);
  return result.ok ? [] : result.issues;
}
const rejection = (input: unknown, policy?: AgentUiPolicy): string =>
  issuesOf(input, policy)
    .map((issue) => `${issue.code} ${issue.path}`)
    .join('; ');

/** Milliseconds a call takes. Limits here are generous: they catch seconds, not milliseconds. */
function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe('@aetherui-kit/agent hardening', () => {
  let surface: HTMLElement;
  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:900px;height:400px';
    document.body.append(surface);
  });
  afterEach(() => surface.remove());

  describe('text on a node', () => {
    const long = 'x'.repeat(3_000_000);

    it('accepts names of 200 characters and text of 20,000', () => {
      const name = 'n'.repeat(200);
      expect(
        issuesOf(
          button({
            id: name,
            slot: name,
            actions: { 'ae-button-click': name },
            props: { ariaLabel: 'y'.repeat(20_000) },
            children: ['z'.repeat(20_000)],
          }),
        ),
      ).to.deep.equal([]);
    });

    const cases: Array<[string, unknown, string]> = [
      ['a node id', button({ id: 'n'.repeat(201) }), 'limit-exceeded $.root.id'],
      ['a slot name', button({ slot: 'n'.repeat(201) }), 'limit-exceeded $.root.slot'],
      [
        'an action identifier',
        button({ actions: { 'ae-button-click': 'n'.repeat(201) } }),
        'limit-exceeded $.root.actions.ae-button-click',
      ],
      [
        'a text child',
        button({ children: ['z'.repeat(20_001)] }),
        'limit-exceeded $.root.children[0]',
      ],
      [
        'a string property without a schema',
        button({ props: { ariaLabel: 'y'.repeat(20_001) } }),
        'limit-exceeded $.root.props.ariaLabel',
      ],
      [
        'a string inside a JSON property without a schema',
        doc(node('ae-treeview', { props: { data: [{ label: 'y'.repeat(20_001) }] } })),
        'limit-exceeded $.root.props.data[0].label',
      ],
      ['a node id of millions of characters', button({ id: long }), 'limit-exceeded $.root.id'],
      [
        'a text child of millions of characters',
        button({ children: [long] }),
        'limit-exceeded $.root.children[0]',
      ],
    ];
    for (const [name, input, expected] of cases) {
      it(`rejects ${name} over its limit and renders nothing`, () => {
        expect(rejection(input)).to.equal(expected);
        expect(() => renderAgentUi(surface, input)).to.throw(AgentUiValidationError);
        expect(surface.children).to.have.length(0);
      });
    }

    it('limits the text of a whole document to 200,000 characters', () => {
      const children = (count: number) => Array.from({ length: count }, () => 'z'.repeat(20_000));
      expect(issuesOf(doc(node('ae-alert', { children: children(10) })))).to.deep.equal([]);
      expect(rejection(doc(node('ae-alert', { children: [...children(10), 'z'] })))).to.equal(
        'limit-exceeded $.root.children[10]',
      );
    });

    it('keeps issues short when names are hostile', () => {
      const issues = [
        ...issuesOf(doc(node(long))),
        ...issuesOf(doc({ ...node('ae-button'), [long]: 1 })),
        ...issuesOf(button({ props: { [long]: 1 } })),
        ...issuesOf(button({ actions: { [long]: 'x' } })),
        ...issuesOf({ version: '1', root: node('ae-button'), [long]: 1 }),
      ];
      expect(issues.map((issue) => issue.code)).to.deep.equal([
        'unknown-component',
        'invalid-node',
        'unknown-property',
        'unknown-event',
        'invalid-document',
      ]);
      for (const issue of issues) {
        expect(issue.path.length, issue.code).to.be.lessThan(100);
        expect(issue.message.length, issue.code).to.be.lessThan(200);
      }
    });
  });

  describe('bounded work', () => {
    const many = (count: number) => {
      const object: Record<string, number> = {};
      for (let index = 0; index < count; index += 1) object[`k${index}`] = index;
      return object;
    };

    it('reports an object with more than 1,000 keys once, wherever it is', () => {
      const keys = many(1001);
      expect(rejection(button({ props: keys }))).to.equal('limit-exceeded $.root.props');
      expect(rejection(button({ actions: keys }))).to.equal('limit-exceeded $.root.actions');
      expect(rejection(doc({ component: 'ae-button', ...keys }))).to.equal('limit-exceeded $.root');
      expect(rejection(doc(node('ae-treeview', { props: { data: [keys] } })))).to.equal(
        'limit-exceeded $.root.props.data[0]',
      );
      expect(rejection(grid({ data: [keys] }))).to.equal('limit-exceeded $.root.props.data[0]');
      expect(rejection(grid({ data: { columns: keys } }))).to.equal(
        'limit-exceeded $.root.props.data.columns',
      );
    });

    it('lists the keys of a huge object once and does nothing else with them', () => {
      const keys = many(1_000_000);
      // Listing a million keys is the floor for a live object; the old validator took over a second
      // here and reported a million issues.
      const listing = timed(() => Object.keys(keys));
      let issues: AgentUiValidationIssue[] = [];
      const validation = timed(() => {
        issues = issuesOf(button({ props: keys }));
      });
      expect(issues).to.have.length(1);
      expect(validation).to.be.lessThan(listing * 3 + 50);
    });

    it('refuses the same object as JSON text without parsing it', () => {
      const text = JSON.stringify(button({ props: many(200_000) }));
      let result = validateAgentUiJson('{}');
      const elapsed = timed(() => {
        result = validateAgentUiJson(text);
      });
      expect(result.ok).to.equal(false);
      if (!result.ok) {
        expect(result.issues).to.have.length(1);
        expect(result.issues[0]).to.include({ code: 'limit-exceeded', path: '$' });
        expect(result.issues[0].message).to.match(/more than 1000 keys/);
      }
      expect(elapsed).to.be.lessThan(20);
    });

    it('validates JSON text like the object it describes', () => {
      const valid = button({ id: 'save', props: { variant: 'primary' } });
      expect(validateAgentUiJson(JSON.stringify(valid))).to.deep.equal(validateAgentUi(valid));
      expect(validateAgentUiJson('{"version":"1","root":').ok).to.equal(false);
      expect(validateAgentUiJson(valid).ok).to.equal(false);
      const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
      const nested = validateAgentUiJson(
        `{"version":"1","root":{"component":"ae-button","props":{"x":${deep}}}}`,
      );
      expect(nested.ok).to.equal(false);
      if (!nested.ok) expect(nested.issues[0].message).to.match(/nested deeper than 200/);
      // Braces, brackets and commas inside strings are text.
      expect(
        validateAgentUiJson(
          JSON.stringify(button({ children: [`{"a":1,${',"k":1'.repeat(2000)}} \\" [[[[`] })),
        ).ok,
      ).to.equal(true);
    });

    it('reports at most 100 issues for a document and then stops', () => {
      const children = Array.from({ length: 5000 }, () => node('ae-nothing'));
      let issues: AgentUiValidationIssue[] = [];
      const elapsed = timed(() => {
        issues = issuesOf(doc(node('ae-alert', { children })), { maxNodes: 10_000 });
      });
      expect(issues).to.have.length(100);
      expect(elapsed).to.be.lessThan(50);

      const unknown = Object.fromEntries(
        Array.from({ length: 900 }, (_, index) => [`p${index}`, 1]),
      );
      expect(issuesOf(button({ props: unknown }))).to.have.length(100);
    });

    it('refuses long lists in properties without a schema by their length', () => {
      const data = Array.from({ length: 10_001 }, () => 1);
      expect(rejection(doc(node('ae-treeview', { props: { data } })))).to.equal(
        'limit-exceeded $.root.props.data',
      );
    });
  });

  describe('grid view and separate properties', () => {
    const columns = [
      { id: 'region', header: 'Region' },
      { id: 'amount', header: 'Amount', type: 'number', aggregate: 'sum' },
    ];
    const data = [
      { region: 'North', amount: 3 },
      { region: 'South', amount: 1 },
      { region: 'West', amount: 2 },
    ];
    const separate: Record<string, unknown> = {
      sort: [{ column: 'amount', direction: 'asc' }],
      filters: { amount: { kind: 'number', op: 'gt', value: 1 } },
      quickFilter: 'north',
      group: [{ column: 'region' }],
      grandTotal: true,
    };

    for (const [name, value] of Object.entries(separate)) {
      it(`rejects ${name} next to a view, whichever comes first`, () => {
        const view = { columnWidths: { amount: 120 } };
        const expected = `conflicting-properties $.root.props.${name}`;
        expect(rejection(grid({ columns, data, [name]: value, view }))).to.equal(expected);
        expect(rejection(grid({ view, [name]: value, columns, data }))).to.equal(expected);
        expect(issuesOf(grid({ columns, [name]: value, view }))[0].message).to.contain('"view"');
        expect(() => renderAgentUi(surface, grid({ columns, data, [name]: value, view }))).to.throw(
          AgentUiValidationError,
        );
        expect(surface.querySelector('ae-grid')).to.equal(null);
      });
    }

    it('rejects a selection or ranges given both in the view and beside it', () => {
      expect(
        rejection(
          grid({
            columns,
            rowId: 'region',
            selectedRowIds: ['North'],
            view: { selection: ['West'] },
          }),
        ),
      ).to.equal('conflicting-properties $.root.props.selectedRowIds');
      expect(
        rejection(
          grid({
            columns,
            ranges: [{ startRow: 0, startColumn: 'amount' }],
            view: { ranges: [{ startRow: 1, startColumn: 'amount' }] },
          }),
        ),
      ).to.equal('conflicting-properties $.root.props.ranges');
      // A view that does not carry them leaves them alone.
      expect(
        issuesOf(
          grid({
            columns,
            rowId: 'region',
            selectedRowIds: ['North'],
            ranges: [{ startRow: 0, startColumn: 'amount' }],
            view: { sort: [{ column: 'amount', direction: 'asc' }] },
          }),
        ),
      ).to.deep.equal([]);
    });

    it('renders the same grid whatever the order of the keys', async () => {
      const props: Record<string, unknown> = {
        ariaLabel: 'Sales',
        rowId: 'region',
        columns,
        data,
        view: { sort: [{ column: 'amount', direction: 'desc' }], columnWidths: { amount: 120 } },
      };
      const names = Object.keys(props);
      const orders = [
        names,
        [...names].reverse(),
        ['view', 'data', 'ariaLabel', 'columns', 'rowId'],
      ];
      const seen: string[] = [];
      for (const order of orders) {
        const ordered = Object.fromEntries(order.map((name) => [name, props[name]]));
        const rendered = renderAgentUi(surface, grid(ordered));
        const element = rendered.element as AeGrid;
        await element.whenIdle();
        const rows = [
          ...(element.shadowRoot as ShadowRoot).querySelectorAll('[part="body"] [role="row"]'),
        ]
          .sort(
            (a, b) =>
              Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
          )
          .map((row) => row.textContent);
        seen.push(JSON.stringify([rows, element.view.sort, element.view.columnWidths]));
        rendered.dispose();
      }
      expect(new Set(seen).size).to.equal(1);
      expect(seen[0]).to.contain('North');
      expect(JSON.parse(seen[0])[1]).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
    });
  });

  describe('reserved column ids', () => {
    for (const id of [
      'ae-grid:select',
      'ae-grid:detail',
      'ae-grid:anything',
      'pivot:2024:amount',
    ]) {
      it(`rejects the column id ${id}`, () => {
        const input = grid({ columns: [{ id: 'name' }, { id }] });
        expect(rejection(input)).to.equal('reserved-id $.root.props.columns[1].id');
        expect(issuesOf(input)[0].message).to.contain('"ae-grid:"');
      });
    }

    it('accepts ids that only resemble a reserved one', () => {
      expect(
        issuesOf(
          grid({ columns: [{ id: 'ae-grid' }, { id: 'pivot' }, { id: 'my:ae-grid:select' }] }),
        ),
      ).to.deep.equal([]);
    });

    it('matches the id the grid really uses for its checkbox column', async () => {
      const element = document.createElement('ae-grid') as AeGrid;
      Object.assign(element, {
        checkboxSelection: true,
        selectionMode: 'multiple',
        columns: [{ id: 'name' }],
        data: [{ name: 'Ada' }],
      });
      surface.append(element);
      await element.whenIdle();
      const special = [...(element.shadowRoot as ShadowRoot).querySelectorAll('[data-column-id]')]
        .map((cell) => (cell as HTMLElement).dataset.columnId as string)
        .filter((id) => id !== 'name');
      expect(special.length).to.be.greaterThan(0);
      for (const id of special) {
        expect(rejection(grid({ columns: [{ id }] })), id).to.equal(
          'reserved-id $.root.props.columns[0].id',
        );
      }
    });
  });

  describe('element ids', () => {
    const tabs = doc(
      node('ae-tabs', {
        id: 'settings',
        props: { label: 'Settings', value: 'profile' },
        actions: { 'ae-tab-change': 'tab-changed' },
        children: [
          node('ae-tab', { props: { id: 'profile' }, children: ['Profile'] }),
          node('ae-tab', {
            props: { id: 'billing', ariaControls: 'billing-panel' },
            children: ['Billing'],
          }),
          node('ae-tab-panel', {
            props: { id: 'profile-panel', ariaLabelledby: 'profile' },
            children: ['Profile settings'],
          }),
          node('ae-tab-panel', {
            props: { id: 'billing-panel', ariaLabelledby: 'billing host-heading' },
            children: ['Billing settings'],
          }),
        ],
      }),
    );

    it('requires ids that are unique in the document and made of safe characters', () => {
      const pair = (first: unknown, second: unknown) =>
        doc(node('ae-alert', { id: first, children: [node('ae-button', { id: second })] }));
      expect(rejection(pair('a', 'a'))).to.equal('duplicate-id $.root.children[0].id');
      for (const id of ['my id', '1st', 'a.b', 'a:b', '<img>', 'a"b', '']) {
        expect(rejection(button({ id })), id).to.equal('invalid-node $.root.id');
      }
      expect(issuesOf(pair('save_1', 'Save-2'))).to.deep.equal([]);
      // An id set through a property counts like a node id.
      expect(
        rejection(
          doc(
            node('ae-tabs', {
              id: 'profile',
              children: [node('ae-tab', { props: { id: 'profile' } })],
            }),
          ),
        ),
      ).to.equal('duplicate-id $.root.children[0].props.id');
      expect(rejection(doc(node('ae-tab', { props: { id: 'my tab' } })))).to.equal(
        'invalid-property $.root.props.id',
      );
      expect(rejection(doc(node('ae-tab', { id: 'a', props: { id: 'b' } })))).to.equal(
        'conflicting-properties $.root.props.id',
      );
    });

    it('prefixes DOM ids so they cannot collide with the page or become globals', () => {
      const taken = document.createElement('div');
      taken.id = 'settings';
      document.body.append(taken);
      try {
        const rendered = renderAgentUi(surface, tabs);
        expect(rendered.idPrefix).to.match(/^aeui-\d+-$/);
        expect(rendered.element.id).to.equal(`${rendered.idPrefix}settings`);
        expect(document.getElementById('settings')).to.equal(taken);
        expect(document.querySelectorAll('#settings')).to.have.length(1);
        for (const id of ['settings', 'profile', 'billing', 'profile-panel']) {
          // Named access on window finds the page's own element or nothing, never the document's.
          const global = (window as unknown as Record<string, unknown>)[id];
          expect(global === (id === 'settings' ? taken : undefined), id).to.equal(true);
          expect(surface.querySelector(`#${rendered.idPrefix}${id}`), id).to.not.equal(null);
        }
      } finally {
        taken.remove();
      }
    });

    it('rewrites id references between elements of the document, and only those', () => {
      const { element, idPrefix } = renderAgentUi(surface, tabs);
      const [profile, billing, profilePanel, billingPanel] = [...element.children] as Array<
        HTMLElement & Record<string, string>
      >;
      expect((element as HTMLElement & { value: string }).value).to.equal(`${idPrefix}profile`);
      expect(profile.id).to.equal(`${idPrefix}profile`);
      expect(billing.ariaControls).to.equal(`${idPrefix}billing-panel`);
      expect(profilePanel.ariaLabelledby).to.equal(`${idPrefix}profile`);
      // An id the document does not declare refers to the page and is left as written.
      expect(billingPanel.ariaLabelledby).to.equal(`${idPrefix}billing host-heading`);
    });

    it('gives two renders of one document different ids, and reports the document ids', () => {
      const second = document.createElement('div');
      document.body.append(second);
      const actions: AgentUiAction[] = [];
      try {
        const one = renderAgentUi(surface, tabs, { onAction: (action) => actions.push(action) });
        const two = renderAgentUi(second, tabs);
        expect(one.idPrefix).to.not.equal(two.idPrefix);
        expect(document.querySelectorAll(`[id$="-profile"]`)).to.have.length(2);

        one.element.dispatchEvent(
          new CustomEvent('ae-tab-change', { detail: { tab: `${one.idPrefix}billing` } }),
        );
        expect(actions).to.have.length(1);
        expect(actions[0]).to.include({ actionId: 'tab-changed', componentId: 'settings' });
        expect(actions[0].detail).to.deep.equal({ tab: 'billing' });
      } finally {
        second.remove();
      }
    });

    it('lets the host choose the prefix or turn it off', () => {
      expect(
        renderAgentUi(surface, button({ id: 'save' }), { idPrefix: 'checkout-' }).element.id,
      ).to.equal('checkout-save');
      expect(renderAgentUi(surface, button({ id: 'save' }), { idPrefix: '' }).element.id).to.equal(
        'save',
      );
      for (const idPrefix of ['1x', 'a b', '<x>', 'p'.repeat(65), 7 as unknown as string]) {
        expect(renderAgentUi(surface, button({ id: 'save' }), { idPrefix }).element.id).to.match(
          /^aeui-\d+-save$/,
        );
      }
    });
  });

  describe('live objects from the host', () => {
    const nested = (levels: number) => {
      let root: Record<string, unknown> = node('ae-alert');
      for (let index = 0; index < levels; index += 1) root = node('ae-alert', { children: [root] });
      return doc(root);
    };

    it('falls back to the default when a limit is not a whole number of at least 1', () => {
      const wide = doc(node('ae-alert', { children: Array.from({ length: 200 }, () => 'x') }));
      for (const value of [Number.NaN, Infinity, -1, 0, 1.5, '500', null, {}]) {
        const policy = {
          maxNodes: value,
          maxDepth: value,
          maxPropertyDepth: value,
        } as AgentUiPolicy;
        expect(rejection(wide, policy), String(value)).to.equal(
          'limit-exceeded $.root.children[99]',
        );
        expect(rejection(nested(12), policy), String(value)).to.match(
          /^limit-exceeded \$\.root(\.children\[0\]){12}$/,
        );
      }
      expect(issuesOf(wide, { maxNodes: 300 })).to.deep.equal([]);
    });

    it('never overflows the stack, whatever the limits', () => {
      const policy = { maxDepth: 1e9, maxNodes: 1e9, maxPropertyDepth: 1e9 };
      const deep = nested(50_000);
      expect(() => validateAgentUi(deep, policy)).to.not.throw();
      expect(issuesOf(deep, policy)[0].code).to.equal('limit-exceeded');
      // The ceilings: 64 levels and 10,000 nodes.
      expect(issuesOf(nested(63), policy)).to.deep.equal([]);
      expect(issuesOf(nested(64), policy)).to.have.length(1);

      let value: unknown = 1;
      for (let index = 0; index < 50_000; index += 1) value = [value];
      const deepValue = doc(node('ae-treeview', { props: { data: value } }));
      expect(rejection(deepValue, policy)).to.equal('limit-exceeded $.root.props.data');
      expect(() => renderAgentUi(surface, deep, policy)).to.throw(AgentUiValidationError);
    });

    it('turns a property that throws into an issue', () => {
      const boom = () => {
        throw new Error('boom');
      };
      const throwing = (target: Record<string, unknown>, key: string) =>
        Object.defineProperty(target, key, { enumerable: true, get: boom });
      const cases: Array<[unknown, string]> = [
        [button({ props: throwing({}, 'variant') }), 'invalid-property $.root.props.variant'],
        [
          grid({ columns: [throwing({ id: 'a' }, 'width')] }),
          'invalid-property $.root.props.columns',
        ],
        [grid({ data: [throwing({}, 'a')] }), 'invalid-property $.root.props.data'],
        [doc(throwing(node('ae-button'), 'props')), 'invalid-document $'],
        [throwing({ version: '1' }, 'root'), 'invalid-document $'],
        [new Proxy({}, { ownKeys: boom, get: boom, getPrototypeOf: boom }), 'invalid-document $'],
        [doc(new Proxy(node('ae-button'), { ownKeys: boom })), 'invalid-document $'],
      ];
      for (const [input, expected] of cases) {
        expect(() => validateAgentUi(input)).to.not.throw();
        expect(rejection(input)).to.equal(expected);
        expect(() => renderAgentUi(surface, input)).to.throw(AgentUiValidationError);
      }
      expect(() => validateAgentUi(button(), new Proxy({}, { get: boom }))).to.not.throw();
    });

    it('reads every property once and renders what it validated', () => {
      let reads = 0;
      const props = Object.defineProperty({}, 'variant', {
        enumerable: true,
        get: () => (reads++ === 0 ? 'primary' : 'not-a-variant'),
      });
      const input = button({ id: 'save', props });
      const rendered = renderAgentUi(surface, input);
      expect((rendered.element as HTMLElement & { variant: string }).variant).to.equal('primary');
      expect(reads).to.equal(1);

      let kindReads = 0;
      const filter = Object.defineProperties(
        {},
        {
          kind: { enumerable: true, get: () => (kindReads++ === 0 ? 'set' : 'invalid') },
          values: { enumerable: true, value: [1] },
        },
      );
      const result = validateAgentUi(grid({ columns: [{ id: 'a' }], filters: { a: filter } }));
      expect(result.ok).to.equal(true);
      expect(kindReads).to.equal(1);
    });

    it('returns a frozen plain copy and never keeps or changes the input', () => {
      const data = [{ a: 1 }, { a: 2 }];
      const input = grid({ ariaLabel: 'Numbers', columns: [{ id: 'a', type: 'number' }], data });
      const before = JSON.stringify(input);
      const result = validateAgentUi(input);
      expect(result.ok).to.equal(true);
      if (!result.ok) return;
      const copy = result.document.root.props as Record<string, unknown>;
      expect(result.document).to.deep.equal(input);
      expect(result.document).to.not.equal(input);
      expect(copy.data).to.not.equal(data);
      for (const value of [
        result.document,
        result.document.root,
        copy,
        copy.data,
        (copy.data as unknown[])[0],
        copy.columns,
        (copy.columns as unknown[])[0],
      ]) {
        expect(Object.isFrozen(value)).to.equal(true);
      }
      expect(Object.isFrozen(input)).to.equal(false);
      expect(Object.isFrozen(data[0])).to.equal(false);

      // Changing the input after validation changes neither the copy nor a render of the copy.
      data[0].a = 99;
      (input.root as { props: Record<string, unknown> }).props.ariaLabel = 'Changed';
      expect((copy.data as Array<{ a: number }>)[0].a).to.equal(1);
      const rendered = renderAgentUi(surface, result.document);
      expect((rendered.element as AeGrid).data).to.deep.equal([{ a: 1 }, { a: 2 }]);
      expect(rendered.document).to.deep.equal(result.document);
      data[0].a = 1;
      (input.root as { props: Record<string, unknown> }).props.ariaLabel = 'Numbers';
      expect(JSON.stringify(input)).to.equal(before);
    });

    it('accepts only plain objects, lists and primitives as a document', () => {
      class Node {
        component = 'ae-button';
      }
      expect(rejection(doc(new Node()))).to.equal('invalid-document $');
      expect(rejection(button({ props: new Map([['variant', 'primary']]) }))).to.equal(
        'invalid-node $.root.props',
      );
      expect(rejection(button({ props: { variant: new String('primary') } }))).to.equal(
        'invalid-node $.root.props.variant',
      );
      expect(
        issuesOf(button({ props: Object.assign(Object.create(null), { variant: 'primary' }) })),
      ).to.deep.equal([]);
      expect(
        rejection(button({ allowedComponents: 'ae-button' } as never), {
          allowedComponents: 'ae-button',
        } as never),
      ).to.contain('unknown-component');
    });
  });
});
