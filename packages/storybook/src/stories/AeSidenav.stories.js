import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';
// Panels beside the menu are a feature a page loads by name.
import '@aetherui-kit/core/sidenav/flyout';
import '@aetherui-kit/core/sidenav/hover';
import '@aetherui-kit/core/sidenav/mega';
// The address of a JSON file, as a server or a content system would give it.
import menuUrl from './data/sidenav-menu.json?url';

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

const column = (id, label, names) => ({
  id,
  label,
  children: names.map((name, index) => ({
    id: `${id}-${index}`,
    label: name,
    href: `#${id}-${index}`,
  })),
});

const BIG = [
  { id: 'home', label: 'Home', href: '#home', icon: 'bars' },
  {
    id: 'catalog',
    label: 'Catalog',
    icon: 'bars',
    display: 'mega',
    filter: true,
    children: [
      column('products', 'Products', [
        'All products',
        'Bundles',
        'Gift cards',
        'Collections',
        'Variants',
        'Reviews',
        'Drafts',
        'Archived',
        'Imports',
        'Tags',
        'Vendors',
        'Types',
      ]),
      column('stock', 'Stock', [
        'Levels',
        'Transfers',
        'Locations',
        'Counts',
        'Adjustments',
        'Purchase orders',
        'Suppliers',
        'Receiving',
        'Returns to supplier',
        'Low stock',
        'Reservations',
        'History',
      ]),
      column('prices', 'Prices', [
        'Price lists',
        'Discounts',
        'Taxes',
        'Currencies',
        'Rounding',
        'Customer groups',
        'Volume prices',
        'Schedules',
        'Coupons',
        'Automatic discounts',
        'Duties',
        'Margins',
      ]),
      column('media', 'Media', [
        'Images',
        'Videos',
        '3D models',
        'Documents',
        'Alt texts',
        'Folders',
        'Unused',
        'Uploads',
        'Sources',
        'Rights',
        'Presets',
        'Watermarks',
      ]),
      column('settings', 'Settings', [
        'Attributes',
        'Units',
        'Barcodes',
        'Channels',
        'Markets',
        'Languages',
        'Feeds',
        'Rules',
        'Approvals',
        'Exports',
        'Webhooks',
        'Logs',
      ]),
    ],
  },
  { id: 'orders', label: 'Orders', href: '#orders', icon: 'bars' },
];

/** Sixty links in five columns, with a box that narrows them. */
export const BigMenu = {
  args: { items: BIG, current: 'home' },
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    const catalog = [...nav.shadowRoot.querySelectorAll('nav .item')].find((node) =>
      node.textContent.includes('Catalog'),
    );
    await userEvent.click(catalog);
    await nav.updateComplete;
    const panel = nav.shadowRoot.querySelector('#mega');
    expect(panel.querySelectorAll('.mega-column').length).toBe(5);
    await userEvent.type(panel.querySelector('.mega-filter'), 'tax');
    await nav.updateComplete;
    expect([...panel.querySelectorAll('.item')].map((node) => node.textContent.trim())).toEqual([
      'Taxes',
    ]);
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

/** In a right-to-left page the menu is at the right edge and the arrow keys are mirrored. */
export const RightToLeft = {
  args: { items: SECTIONS, current: 'returns' },
  render: (args) => html`<div dir="rtl">${render(args)}</div>`,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    const row = (label) =>
      [...nav.shadowRoot.querySelectorAll('nav .item')].find((node) =>
        node.textContent.includes(label),
      );
    // Toward the start of the line closes an open section: here that is the right arrow.
    row('Orders').focus();
    await userEvent.keyboard('{ArrowRight}');
    await nav.updateComplete;
    expect(nav.expandedIds).toEqual([]);
    await userEvent.keyboard('{ArrowLeft}');
    await nav.updateComplete;
    expect(nav.expandedIds).toEqual(['orders']);
  },
};

/** The dark theme, whatever the toolbar says. */
export const Dark = {
  args: { items: SECTIONS, current: 'returns' },
  globals: { theme: 'dark' },
  render,
};

const MANY = Array.from({ length: 25 }, (_, section) => ({
  id: `s${section}`,
  label: `Section ${section + 1}`,
  icon: String.fromCharCode(65 + section),
  children: Array.from({ length: 19 }, (_, index) => ({
    id: `s${section}-${index}`,
    label: `Page ${section + 1}.${index + 1}`,
    href: `#s${section}-${index}`,
  })),
}));

/** 500 items. The menu scrolls by itself and brings the open page into view. */
export const FiveHundredItems = {
  args: { items: MANY, current: 's24-18' },
  render,
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    nav.expandedIds = MANY.map((section) => section.id);
    await nav.updateComplete;
    expect(nav.shadowRoot.querySelectorAll('nav .item').length).toBe(500);
  },
};

/** The entries come from a JSON file the page fetches. */
export const FromAJsonFile = {
  loaders: [async () => ({ items: await (await fetch(menuUrl)).json() })],
  render: (args, { loaded }) => render({ ...args, items: loaded.items, current: 'open' }),
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('ae-sidenav');
    await nav.updateComplete;
    expect(nav.items.length).toBe(4);
    expect(nav.expandedIds).toEqual(['orders']);
  },
};
