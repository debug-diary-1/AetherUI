import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';
// Panels beside the menu are a feature a page loads by name.
import '@aetherui-kit/core/sidenav/flyout';
import '@aetherui-kit/core/sidenav/hover';

const ITEMS = [
  { id: 'home', label: 'Home', href: '#home', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { id: 'inbox', label: 'Inbox', href: '#inbox', icon: '✉', badge: 3 },
  { id: 'reports', label: 'Reports', group: 'Work', icon: 'bars' },
  { id: 'plans', label: 'Plans', group: 'Work', disabled: true },
  { id: 'help', label: 'Help', href: '#help', icon: '?', placement: 'end' },
];
const ICONS = { bars: 'M4 20h16M7 20v-7M12 20V5M17 20V10' };

export default {
  title: 'Components/Sidenav',
  tags: ['autodocs'],
  argTypes: {
    items: { control: 'object', description: 'The entries, as JSON' },
    icons: { control: 'object', description: 'Icons by name' },
    current: { control: 'text', description: 'Id of the open item' },
    collapsed: { control: 'boolean', description: 'Icons only, on a wide window' },
    breakpoint: { control: 'text', description: 'Window width at which it moves over the page' },
    label: { control: 'text', description: 'Accessible name' },
    side: { control: 'inline-radio', options: ['start', 'end'], description: 'Edge of the page' },
    density: { control: 'inline-radio', options: ['comfortable', 'compact'] },
    variant: { control: 'inline-radio', options: ['plain', 'floating'] },
  },
  args: {
    items: ITEMS,
    icons: ICONS,
    current: 'home',
    collapsed: false,
    breakpoint: '',
    label: 'Main',
  },
};

const render = (args) => html`
  <button aria-expanded="true" @click="${(e) => e.target.nextElementSibling.toggle()}">Menu</button>
  <ae-sidenav
    style="height: 26rem"
    .items="${args.items}"
    .icons="${args.icons}"
    current="${args.current}"
    ?collapsed="${args.collapsed}"
    ?expand-on-hover="${args.expandOnHover}"
    side="${args.side ?? 'start'}"
    density="${args.density ?? 'comfortable'}"
    variant="${args.variant ?? 'plain'}"
    breakpoint="${args.breakpoint}"
    label="${args.label}"
    @ae-sidenav-select="${(e) => e.preventDefault()}"
    @ae-sidenav-toggle="${(e) =>
      e.target.previousElementSibling.setAttribute('aria-expanded', e.detail.expanded)}"
  ></ae-sidenav>
`;

export const Default = {
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    await userEvent.click(canvasElement.querySelector('button'));
    await nav.updateComplete;
    expect(nav.expanded).toBe(false);
    await userEvent.click(canvasElement.querySelector('button'));
    await nav.updateComplete;
    expect(nav.expanded).toBe(true);
  },
};

export const IconsOnly = { args: { collapsed: true }, render };

/** The breakpoint is wider than any window, so the menu opens over the page. */
export const OverThePage = { args: { breakpoint: '100000px' }, render };

const SECTIONS = [
  { id: 'home', label: 'Home', href: '#home', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  {
    id: 'orders',
    label: 'Orders',
    icon: 'M6 4h12v16l-3-2-3 2-3-2-3 2zM9 9h6M9 13h6',
    badge: 12,
    children: [
      { id: 'all', label: 'All orders', href: '#all' },
      { id: 'returns', label: 'Returns', href: '#returns' },
      { id: 'invoices', label: 'Invoices', href: '#invoices' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: 'bars',
    children: [
      { id: 'sales', label: 'Sales', href: '#sales' },
      { id: 'traffic', label: 'Traffic', href: '#traffic' },
    ],
  },
  { id: 'help', label: 'Help', href: '#help', icon: '?', placement: 'end' },
];

/** Items inside items open in place; the ones above the current item open by themselves. */
export const Sections = {
  args: { items: SECTIONS, current: 'returns' },
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    expect(nav.expandedIds).toEqual(['orders']);
    const row = (label) =>
      [...nav.shadowRoot.querySelectorAll('nav .item')].find((node) =>
        node.textContent.includes(label),
      );
    await userEvent.click(row('Reports'));
    await nav.updateComplete;
    expect(row('Sales')).toBeTruthy();
  },
};

/** With icons only, an item with children opens a panel beside it: hover, click or arrow key. */
export const IconsOnlyWithPanels = {
  args: { items: SECTIONS, current: 'returns', collapsed: true },
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    const orders = [...nav.shadowRoot.querySelectorAll('nav .item')].find((node) =>
      node.textContent.includes('Orders'),
    );
    await userEvent.click(orders);
    await nav.updateComplete;
    const panel = nav.shadowRoot.querySelector('[part="flyout"]');
    expect(panel.textContent).toContain('Returns');
    expect(nav.collapsed).toBe(true);
  },
};

/** With expand-on-hover the whole menu shows its names over the page while the pointer is in it. */
export const NamesOnHover = {
  args: { items: SECTIONS, current: 'returns', collapsed: true, expandOnHover: true },
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    await userEvent.hover(nav);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await nav.updateComplete;
    expect(nav.hasAttribute('peek')).toBe(true);
    expect(nav.collapsed).toBe(true);
  },
};

/** Lower items, free of the edge. */
export const CompactAndFloating = {
  args: { items: SECTIONS, current: 'returns', density: 'compact', variant: 'floating' },
  render,
};

/** At the other edge of the page, panels open toward the page. */
export const AtTheEnd = {
  args: { items: SECTIONS, current: 'returns', collapsed: true, side: 'end' },
  render: (args) =>
    html`<div style="display: flex; justify-content: flex-end">${render(args)}</div>`,
};
