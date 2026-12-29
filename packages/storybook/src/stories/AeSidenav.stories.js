import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';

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
  <button @click="${(e) => e.target.nextElementSibling.toggle()}">Menu</button>
  <ae-sidenav
    style="height: 26rem"
    .items="${args.items}"
    .icons="${args.icons}"
    current="${args.current}"
    ?collapsed="${args.collapsed}"
    breakpoint="${args.breakpoint}"
    label="${args.label}"
    @ae-sidenav-select="${(e) => e.preventDefault()}"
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
