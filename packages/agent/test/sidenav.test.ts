import { expect } from '@open-wc/testing';
import { defineAll } from '@aetherui-kit/core';
import { renderAgentUi, validateAgentUi, type AgentUiAction } from '../src/index';

defineAll();

const menu = (items: unknown, more: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-sidenav', props: { label: 'Main', items, ...more } },
});
const issuesOf = (input: unknown): string[] => {
  const result = validateAgentUi(input);
  return result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`);
};
const many = (count: number, prefix = 'i') =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    label: `Item ${index}`,
  }));

describe('a side menu in a document', () => {
  it('takes groups, a nested section and a badge', () => {
    expect(
      issuesOf(
        menu(
          [
            { id: 'home', label: 'Home', icon: '⌂', group: 'Work' },
            {
              id: 'orders',
              label: 'Orders',
              badge: 3,
              group: 'Work',
              defaultExpanded: true,
              children: [
                { id: 'open', label: 'Open', children: [{ id: 'late', label: 'Late' }] },
                { id: 'done', label: 'Done', disabled: true },
              ],
            },
            { id: 'help', label: 'Help', placement: 'end' },
          ],
          { current: 'late', collapsed: false, density: 'compact' },
        ),
      ),
    ).to.deep.equal([]);
  });

  it('refuses a fourth level', () => {
    const deep = [
      {
        id: 'a',
        label: 'A',
        children: [
          {
            id: 'b',
            label: 'B',
            children: [{ id: 'c', label: 'C', children: [{ id: 'd', label: 'D' }] }],
          },
        ],
      },
    ];
    expect(issuesOf(menu(deep))).to.deep.equal([
      'unknown-property $.root.props.items[0].children[0].children[0].children',
    ]);
  });

  it('refuses more items than a menu holds, on one level or on all together', () => {
    expect(issuesOf(menu(many(200)))).to.deep.equal([]);
    expect(issuesOf(menu(many(201)))).to.deep.equal(['limit-exceeded $.root.props.items']);
    expect(issuesOf(menu([{ id: 'p', label: 'P', children: many(51) }]))).to.deep.equal([
      'limit-exceeded $.root.props.items[0].children',
    ]);
    // Five parents with fifty children each are 255 items, though no list is too long.
    const spread = many(5, 'p').map((parent) => ({
      ...parent,
      children: many(50, `${parent.id}-`),
    }));
    expect(issuesOf(menu(spread))).to.deep.equal(['limit-exceeded $.root.props.items']);
  });

  it('refuses links, panels, image icons and keys it does not know', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ href: 'https://example.com' }, 'unknown-property $.root.props.items[0].href'],
      [{ href: 'javascript:alert(1)' }, 'unknown-property $.root.props.items[0].href'],
      [{ target: '_blank' }, 'unknown-property $.root.props.items[0].target'],
      [{ display: 'mega' }, 'unknown-property $.root.props.items[0].display'],
      [{ columns: 2 }, 'unknown-property $.root.props.items[0].columns'],
      [{ filter: true }, 'unknown-property $.root.props.items[0].filter'],
      // An image icon would make the page fetch an address a model wrote.
      [
        { icon: { src: 'https://example.com/a.png' } },
        'invalid-property $.root.props.items[0].icon',
      ],
      [{ onclick: 'alert(1)' }, 'unknown-property $.root.props.items[0].onclick'],
      [{ id: 5 }, 'invalid-property $.root.props.items[0].id'],
    ];
    for (const [more, issue] of cases) {
      expect(
        issuesOf(menu([{ id: 'a', label: 'A', ...more }])),
        JSON.stringify(more),
      ).to.deep.equal([issue]);
    }
    expect(
      issuesOf(menu([{ id: 'p', label: 'P', children: [{ id: 'a', label: 'A', group: 'x' }] }])),
    ).to.deep.equal(['unknown-property $.root.props.items[0].children[0].group']);
    expect(
      issuesOf(
        menu([
          { id: 'a', label: 'A' },
          { id: 'a', label: 'B' },
        ]),
      ),
    ).to.deep.equal(['duplicate-id $.root.props.items[1].id']);
    const result = validateAgentUi(menu([{ id: 'a', label: 'A', href: '/a' }]));
    expect(result.ok).to.equal(false);
    if (!result.ok) expect(result.issues[0]!.message).to.include('ae-sidenav-select');
  });

  it('refuses what belongs to the page', () => {
    for (const [name, value] of Object.entries({
      storageKey: 'menu',
      match: 'prefix',
      icons: { home: 'M0 0' },
      breakpoint: '1px',
      side: 'end',
      submenu: 'flyout',
      flyoutThreshold: 2,
      noHover: true,
      expandOnHover: true,
    })) {
      expect(issuesOf(menu([{ id: 'a', label: 'A' }], { [name]: value })), name).to.deep.equal([
        `unknown-property $.root.props.${name}`,
      ]);
    }
  });

  it('reports a chosen item as an action with its id, and leads nowhere', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const actions: AgentUiAction[] = [];
    const before = location.href;
    renderAgentUi(
      container,
      {
        version: '1',
        root: {
          component: 'ae-sidenav',
          id: 'main',
          props: {
            label: 'Main',
            items: [
              { id: 'home', label: 'Home' },
              { id: 'orders', label: 'Orders' },
            ],
          },
          actions: { 'ae-sidenav-select': 'open-page' },
        },
      },
      { onAction: (action) => actions.push(action) },
    );
    const el = container.querySelector('ae-sidenav')!;
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(el.shadowRoot!.querySelector('a')).to.equal(null);
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('nav .item')];
    rows[1]!.click();
    expect(actions).to.deep.equal([
      {
        actionId: 'open-page',
        componentId: 'main',
        component: 'ae-sidenav',
        eventName: 'ae-sidenav-select',
        detail: { id: 'orders', item: { id: 'orders', label: 'Orders' } },
      },
    ]);
    expect(location.href).to.equal(before);
    container.remove();
  });
});
