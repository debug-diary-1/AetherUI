import { expect } from '@open-wc/testing';
import { defineAll } from '@aetherui-kit/core';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { AgentUiValidationError, renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiPolicy, AgentUiValidationIssue } from '../src/index';

defineAll();
defineAeGrid();

const node = (component: string, extra: Record<string, unknown> = {}) => ({ component, ...extra });
const doc = (root: unknown) => ({ version: '1', root });
const issuesOf = (input: unknown, policy?: AgentUiPolicy): AgentUiValidationIssue[] => {
  const result = validateAgentUi(input, policy);
  return result.ok ? [] : result.issues;
};
const rejection = (input: unknown, policy?: AgentUiPolicy): string =>
  issuesOf(input, policy)
    .map((issue) => `${issue.code} ${issue.path}`)
    .join('; ');

/** A character outside the basic plane: one character, two UTF-16 units. */
const EMOJI = '\u{1F600}';

describe('@aetherui-kit/agent document limits', () => {
  let surface: HTMLElement;
  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:900px;height:400px';
    document.body.append(surface);
  });
  afterEach(() => surface.remove());

  describe('values in a whole document', () => {
    const columns = Array.from({ length: 20 }, (_, index) => ({ id: `c${index}` }));
    const row = Object.fromEntries(columns.map(({ id }, index) => [id, index]));
    /** A grid at the limits of one grid: 5,000 rows of 20 cells. */
    const fullGrid = () =>
      node('ae-grid', {
        props: { ariaLabel: 'Rows', columns, data: Array.from({ length: 5000 }, () => row) },
      });
    const lists = (count: number, extra: number) =>
      doc(
        node('ae-alert', {
          children: [
            ...Array.from({ length: count }, () =>
              node('ae-accordion', { props: { value: Array.from({ length: 10_000 }, () => '') } }),
            ),
            node('ae-accordion', { props: { value: Array.from({ length: extra }, () => '') } }),
          ],
        }),
      );

    it('accepts 250,000 values in all and refuses one more', () => {
      expect(issuesOf(lists(25, 0))).to.deep.equal([]);
      const issues = issuesOf(lists(25, 1));
      expect(issues.map((issue) => `${issue.code} ${issue.path}`)).to.deep.equal([
        'limit-exceeded $.root.children[25].props.value',
      ]);
      expect(issues[0].message).to.equal(
        'The properties of a document must hold at most 250000 values in all.',
      );
    });

    it('refuses many full grids in one document before anything is drawn', () => {
      // Each grid is within the limits of a grid; 99 of them are 9.9 million cells.
      const one = fullGrid();
      const many = doc(node('ae-alert', { children: Array.from({ length: 99 }, () => one) }));
      // Two grids fit (200,000 cells and their column ids); the third does not.
      expect(rejection(many)).to.equal('limit-exceeded $.root.children[2].props.data');
      expect(() => renderAgentUi(surface, many)).to.throw(AgentUiValidationError);
      expect(surface.children).to.have.length(0);
    });

    it('stops reading at the limit instead of walking the rest of the document', () => {
      let reads = 0;
      const counted = new Proxy(row, {
        get(target, key, receiver) {
          reads += 1;
          return Reflect.get(target, key, receiver);
        },
      });
      const grid = node('ae-grid', {
        props: { ariaLabel: 'Rows', columns, data: Array.from({ length: 5000 }, () => counted) },
      });
      const many = doc(node('ae-alert', { children: Array.from({ length: 99 }, () => grid) }));
      expect(rejection(many)).to.equal('limit-exceeded $.root.children[2].props.data');
      // About 250,000 cells were read (the labels and column ids count too), and the row in
      // which the count ran out: not 9.9 million.
      expect(reads).to.be.within(249_900, 250_040);
    });

    it('renders a document at the limit: two full grids', async () => {
      const rendered = renderAgentUi(
        surface,
        doc(node('ae-alert', { children: [fullGrid(), fullGrid()] })),
      );
      const grids = [...surface.querySelectorAll('ae-grid')] as AeGrid[];
      expect(grids).to.have.length(2);
      for (const grid of grids) {
        await grid.whenIdle();
        expect(grid.rowCount).to.equal(5000);
      }
      rendered.dispose();
    });

    it('takes the limit from the policy, within a ceiling', () => {
      const list = (count: number) =>
        doc(node('ae-accordion', { props: { value: Array.from({ length: count }, () => 'a') } }));
      expect(issuesOf(list(100), { maxValues: 100 })).to.deep.equal([]);
      expect(rejection(list(101), { maxValues: 100 })).to.equal(
        'limit-exceeded $.root.props.value',
      );
      // Not a whole number of at least 1: the default applies.
      for (const maxValues of [0, -1, 1.5, Number.NaN, '100' as never, null as never]) {
        expect(issuesOf(list(101), { maxValues }), String(maxValues)).to.deep.equal([]);
      }
      // A host may raise it for documents it trusts, up to 5,000,000.
      const three = doc(node('ae-alert', { children: [fullGrid(), fullGrid(), fullGrid()] }));
      expect(rejection(three)).to.equal('limit-exceeded $.root.children[2].props.data');
      expect(issuesOf(three, { maxValues: 400_000 })).to.deep.equal([]);
      expect(issuesOf(three, { maxValues: Number.MAX_SAFE_INTEGER })).to.deep.equal([]);
    });

    it('counts text, numbers, booleans and nulls, in properties with and without a schema', () => {
      const policy = { maxValues: 6 };
      const grid = (data: unknown) => doc(node('ae-grid', { props: { ariaLabel: 'Rows', data } }));
      // The label is one value; five cells fit, a sixth does not.
      expect(issuesOf(grid([{ a: 'x', b: 1, c: true, d: null, e: '' }]), policy)).to.deep.equal([]);
      expect(rejection(grid([{ a: 'x', b: 1, c: true, d: null, e: '', f: 0 }]), policy)).to.equal(
        'limit-exceeded $.root.props.data',
      );
      // Lists and objects are not values: what they hold is.
      expect(issuesOf(grid([{}, {}, {}, {}, {}, {}, {}, {}]), policy)).to.deep.equal([]);
      // Text children and the fields of a node are not property values.
      expect(
        issuesOf(
          doc(node('ae-alert', { id: 'a', children: ['1', '2', '3', '4', '5', '6', '7'] })),
          policy,
        ),
      ).to.deep.equal([]);
    });
  });

  describe('lists in a property that has only a catalog type', () => {
    const accordion = (value: unknown) => doc(node('ae-accordion', { props: { value } }));

    it('accepts a list of 10,000 strings, the documented maximum, and refuses 10,001', () => {
      expect(issuesOf(accordion(Array.from({ length: 10_000 }, () => 'a')))).to.deep.equal([]);
      expect(rejection(accordion(Array.from({ length: 10_001 }, () => 'a')))).to.equal(
        'limit-exceeded $.root.props.value',
      );
    });

    it('checks the items a list of text may hold', () => {
      expect(issuesOf(accordion([]))).to.deep.equal([]);
      expect(issuesOf(accordion(['a', '']))).to.deep.equal([]);
      for (const value of [[1], [null], [true], [{}], [['a']], ['a', { toString: 'x' }]]) {
        expect(rejection(accordion(value)), JSON.stringify(value)).to.equal(
          'invalid-property $.root.props.value',
        );
      }
      expect(rejection(doc(node('ae-select', { props: { values: ['a', 1] } })))).to.equal(
        'invalid-property $.root.props.values',
      );
    });

    it('counts what a value holds, not the value itself: 100,000 values inside', () => {
      const nested = (length: number) =>
        Array.from({ length: 10 }, () => Array.from({ length }, () => 1));
      // Ten lists of 9,990 numbers are 99,910 values inside the property: within the count,
      // and then refused for what they are.
      expect(rejection(accordion(nested(9990)))).to.equal('invalid-property $.root.props.value');
      // Ten lists of 9,999 numbers are 100,000 values exactly.
      expect(rejection(accordion(nested(9999)))).to.equal('invalid-property $.root.props.value');
      // One more value is over the count, whatever it is.
      const over = nested(9999);
      over[9].push(1);
      const issues = issuesOf(accordion(over));
      expect(issues.map((issue) => `${issue.code} ${issue.path}`)).to.deep.equal([
        'limit-exceeded $.root.props.value',
      ]);
      expect(issues[0].message).to.equal('Property value must contain at most 100000 values.');
    });
  });

  describe('option lists', () => {
    const select = (options: unknown) =>
      doc(node('ae-select', { props: { label: 'Country', options } }));
    const option = { value: 'a', label: 'A' };

    it('accepts 10,000 options and 3,334 two-field options, and refuses 10,001', () => {
      expect(issuesOf(select(Array.from({ length: 10_000 }, () => option)))).to.deep.equal([]);
      expect(issuesOf(select(Array.from({ length: 3334 }, () => option)))).to.deep.equal([]);
      expect(rejection(select(Array.from({ length: 10_001 }, () => option)))).to.equal(
        'limit-exceeded $.root.props.options',
      );
      const combo = (items: unknown) =>
        doc(node('ae-combo', { props: { ariaLabel: 'Fruit', items } }));
      expect(issuesOf(combo(Array.from({ length: 10_000 }, () => 'Apple')))).to.deep.equal([]);
      expect(rejection(combo(Array.from({ length: 10_001 }, () => 'Apple')))).to.equal(
        'limit-exceeded $.root.props.items',
      );
    });

    it('bounds a tree by its nodes in all and by its levels', () => {
      const tree = (data: unknown) => doc(node('ae-treeview', { props: { label: 'Files', data } }));
      const leaf = { id: 'leaf', label: 'Leaf' };
      const wide = (count: number) => [
        { id: 'a', label: 'A', children: Array.from({ length: count }, () => leaf) },
      ];
      // 10,000 nodes in all: a parent and 9,999 children.
      expect(issuesOf(tree(wide(9999)))).to.deep.equal([]);
      expect(rejection(tree(wide(10_000)))).to.equal('limit-exceeded $.root.props.data');
      const deep = (levels: number) => {
        let current: Record<string, unknown> = { ...leaf };
        for (let level = 1; level < levels; level += 1) {
          current = { id: `n${level}`, label: 'Node', children: [current] };
        }
        return [current];
      };
      expect(issuesOf(tree(deep(16)))).to.deep.equal([]);
      expect(rejection(tree(deep(17)))).to.match(
        /^invalid-property \$\.root\.props\.data\[0\](\.children\[0\]){15}\.children$/,
      );
    });

    const shapes: Array<[string, unknown, string]> = [
      ['ae-select', { options: [null] }, 'invalid-property $.root.props.options[0]'],
      ['ae-select', { options: ['a'] }, 'invalid-property $.root.props.options[0]'],
      [
        'ae-select',
        { options: [{ value: 'a' }] },
        'invalid-property $.root.props.options[0].label',
      ],
      [
        'ae-select',
        { options: [{ value: 'a', label: { text: 'A' } }] },
        'invalid-property $.root.props.options[0].label',
      ],
      [
        'ae-select',
        { options: [{ value: 1, label: 'A' }] },
        'invalid-property $.root.props.options[0].value',
      ],
      [
        'ae-select',
        { options: [{ value: 'a', label: 'A', disabled: 'yes' }] },
        'invalid-property $.root.props.options[0].disabled',
      ],
      [
        'ae-select',
        { options: [{ value: 'a', label: 'A', extra: { nested: 1 } }] },
        'invalid-property $.root.props.options[0].extra',
      ],
      [
        'ae-select',
        { options: [JSON.parse('{"value":"a","label":"A","__proto__":{"x":1}}')] },
        'unsafe-key $.root.props.options[0].__proto__',
      ],
      ['ae-combo', { items: [null] }, 'invalid-property $.root.props.items[0]'],
      ['ae-combo', { items: [1] }, 'invalid-property $.root.props.items[0]'],
      [
        'ae-combo',
        { items: [{ id: 'a', label: ['A'] }] },
        'invalid-property $.root.props.items[0].label',
      ],
      ['ae-combo', { items: 'Apple' }, 'invalid-property $.root.props.items'],
      [
        'ae-autocomplete',
        { options: [{ id: 'a', text: 5 }] },
        'invalid-property $.root.props.options[0].text',
      ],
      [
        'ae-autocomplete',
        { options: [{ id: {}, text: 'A' }] },
        'invalid-property $.root.props.options[0].id',
      ],
      [
        'ae-autocomplete',
        { options: [{ id: 'a', text: 'A', data: { nested: {} } }] },
        'invalid-property $.root.props.options[0].data.nested',
      ],
      ['ae-treeview', { data: [null] }, 'invalid-property $.root.props.data[0]'],
      [
        'ae-treeview',
        { data: [{ id: 'a', label: 'A', icon: { _$litType$: 1, strings: ['<b>'], values: [] } }] },
        'invalid-property $.root.props.data[0].icon',
      ],
      [
        'ae-treeview',
        { data: [{ id: 'a', label: 'A', children: [{ id: 'b', label: null }] }] },
        'invalid-property $.root.props.data[0].children[0].label',
      ],
      [
        'ae-treeview',
        { data: [{ id: 'a', label: 'A', children: 'none' }] },
        'invalid-property $.root.props.data[0].children',
      ],
    ];
    for (const [component, props, expected] of shapes) {
      it(`rejects ${component} ${JSON.stringify(props).slice(0, 70)} and renders nothing`, () => {
        const input = doc(node(component, { props }));
        expect(rejection(input)).to.equal(expected);
        expect(() => renderAgentUi(surface, input)).to.throw(AgentUiValidationError);
        expect(surface.children).to.have.length(0);
      });
    }

    it('accepts the entries the components document, with plain extra fields', () => {
      const accepted: Array<[string, Record<string, unknown>]> = [
        ['ae-select', { options: [{ value: 'us', label: 'United States', selected: true }] }],
        ['ae-select', { options: [{ value: '', label: '', disabled: false, note: 'x', rank: 1 }] }],
        ['ae-combo', { items: ['Apple', { id: 'pear', label: 'Pear', disabled: true }] }],
        [
          'ae-autocomplete',
          {
            options: [
              'Plain',
              {
                id: 7,
                text: 'Seven',
                group: 'Numbers',
                data: { code: 'x', n: 1, ok: true, no: null },
              },
            ],
          },
        ],
        [
          'ae-treeview',
          {
            data: [
              { id: 'src', label: 'src', icon: 'folder', children: [{ id: 'a', label: 'a.ts' }] },
              { id: 'docs', label: 'docs', disabled: true, children: [] },
            ],
          },
        ],
      ];
      for (const [component, props] of accepted) {
        expect(issuesOf(doc(node(component, { props }))), component).to.deep.equal([]);
      }
    });
  });

  describe('a pattern on a text input', () => {
    const input = (props: Record<string, unknown>) =>
      doc(node('ae-input', { props: { label: 'Code', ...props } }));

    it('screens the pattern before a browser runs it', () => {
      expect(issuesOf(input({ pattern: '[A-Z]{2}\\d{4}' }))).to.deep.equal([]);
      expect(issuesOf(input({ pattern: '\\w+@\\w+\\.\\w+' }))).to.deep.equal([]);
      expect(issuesOf(input({ pattern: '[a-z0-9]+([.\\-][a-z0-9]+)*' }))).to.deep.equal([]);
      // A browser ignores a pattern that is not valid with the "v" flag, so it never runs.
      expect(issuesOf(input({ pattern: '[\\w.-]+' }))).to.deep.equal([]);
      for (const pattern of ['(a+)+$', '(a|aa)+$', 'a(?=b)', '(\\w+)\\1', '(', '[a&&b]+']) {
        expect(rejection(input({ pattern })), pattern).to.equal(
          'unsafe-pattern $.root.props.pattern',
        );
      }
      expect(rejection(input({ pattern: 'a'.repeat(257) }))).to.equal(
        'limit-exceeded $.root.props.pattern',
      );
      expect(rejection(input({ pattern: 5 }))).to.equal('invalid-property $.root.props.pattern');
    });

    it('keeps the text a document supplies next to a pattern short', () => {
      const pattern = '\\d+';
      expect(issuesOf(input({ pattern, value: '1'.repeat(256) }))).to.deep.equal([]);
      expect(rejection(input({ pattern, value: '1'.repeat(257) }))).to.equal(
        'limit-exceeded $.root.props.value',
      );
      expect(rejection(input({ value: '1'.repeat(257), pattern }))).to.equal(
        'limit-exceeded $.root.props.value',
      );
      // The input shows its default value when it has no value, and checks it the same way.
      expect(issuesOf(input({ pattern, defaultValue: '1'.repeat(256) }))).to.deep.equal([]);
      expect(rejection(input({ pattern, defaultValue: '1'.repeat(257) }))).to.equal(
        'limit-exceeded $.root.props.defaultValue',
      );
      // Without a pattern the text has the limit of any text.
      expect(issuesOf(input({ value: '1'.repeat(20_000) }))).to.deep.equal([]);
      expect(issuesOf(input({ defaultValue: '1'.repeat(20_000) }))).to.deep.equal([]);
    });
  });

  describe('lengths are counted in characters, as JSON Schema counts them', () => {
    const button = (extra: Record<string, unknown>) =>
      doc(node('ae-button', { children: ['Save'], ...extra }));

    it('counts a character outside the basic plane once, in every length limit', () => {
      const cases: Array<[string, (text: string) => unknown, number, string]> = [
        ['slot', (slot) => button({ slot }), 200, 'limit-exceeded $.root.slot'],
        [
          'action identifier',
          (action) => button({ actions: { 'ae-button-click': action } }),
          200,
          'limit-exceeded $.root.actions.ae-button-click',
        ],
        [
          'id reference',
          (ariaLabelledBy) => button({ props: { ariaLabelledBy } }),
          200,
          'limit-exceeded $.root.props.ariaLabelledBy',
        ],
        [
          'text child',
          (text) => button({ children: [text] }),
          20_000,
          'limit-exceeded $.root.children[0]',
        ],
        [
          'text property',
          (ariaLabel) => button({ props: { ariaLabel } }),
          20_000,
          'limit-exceeded $.root.props.ariaLabel',
        ],
        [
          'item of a list of text',
          (item) => doc(node('ae-accordion', { props: { value: [item] } })),
          20_000,
          'limit-exceeded $.root.props.value[0]',
        ],
        [
          'grid header',
          (header) => doc(node('ae-grid', { props: { columns: [{ id: 'a', header }] } })),
          200,
          'limit-exceeded $.root.props.columns[0].header',
        ],
        [
          'grid cell',
          (cell) => doc(node('ae-grid', { props: { data: [{ a: cell }] } })),
          2000,
          'limit-exceeded $.root.props.data[0].a',
        ],
        [
          'option label',
          (label) => doc(node('ae-select', { props: { options: [{ value: 'a', label }] } })),
          2000,
          'limit-exceeded $.root.props.options[0].label',
        ],
        [
          'tree path delimiter',
          (pathDelimiter) =>
            doc(node('ae-grid', { props: { tree: { pathField: 'path', pathDelimiter } } })),
          8,
          'limit-exceeded $.root.props.tree.pathDelimiter',
        ],
      ];
      for (const [name, build, max, expected] of cases) {
        for (const unit of ['x', EMOJI, 'é']) {
          expect(issuesOf(build(unit.repeat(max))), `${name}: ${max} of ${unit}`).to.deep.equal([]);
          expect(rejection(build(unit.repeat(max + 1))), `${name}: ${max + 1} of ${unit}`).to.equal(
            expected,
          );
        }
        // Mixed: the last character is the one over the limit.
        expect(issuesOf(build(`${'x'.repeat(max - 1)}${EMOJI}`)), name).to.deep.equal([]);
        expect(rejection(build(`${'x'.repeat(max)}${EMOJI}`)), name).to.equal(expected);
      }
    });

    it('counts the keys of a row and of an option the same way', () => {
      const row = (key: string) => doc(node('ae-grid', { props: { data: [{ [key]: 1 }] } }));
      expect(issuesOf(row(EMOJI.repeat(200)))).to.deep.equal([]);
      expect(rejection(row(EMOJI.repeat(201)))).to.match(
        /^limit-exceeded \$\.root\.props\.data\[0\]/,
      );
      const option = (key: string) =>
        doc(node('ae-select', { props: { options: [{ value: 'a', label: 'A', [key]: 1 }] } }));
      expect(issuesOf(option(EMOJI.repeat(200)))).to.deep.equal([]);
      expect(rejection(option(EMOJI.repeat(201)))).to.match(
        /^limit-exceeded \$\.root\.props\.options\[0\]/,
      );
    });

    it('counts the text of a whole document in characters', () => {
      const children = (text: string) => Array.from({ length: 10 }, () => text.repeat(20_000));
      expect(issuesOf(doc(node('ae-alert', { children: children(EMOJI) })))).to.deep.equal([]);
      expect(rejection(doc(node('ae-alert', { children: [...children(EMOJI), EMOJI] })))).to.equal(
        'limit-exceeded $.root.children[10]',
      );
    });

    it('needs one character where text must not be empty', () => {
      const column = (id: string) => doc(node('ae-grid', { props: { columns: [{ id }] } }));
      expect(issuesOf(column(EMOJI))).to.deep.equal([]);
      expect(rejection(column(''))).to.equal('invalid-property $.root.props.columns[0].id');
    });
  });
});
