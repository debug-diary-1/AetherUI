import { html, fixture, expect, aTimeout } from '@open-wc/testing';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import '../flyout/index.js';

defineAeSidenav();

const ITEMS: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '#home' },
  {
    id: 'orders',
    label: 'Orders',
    children: [
      { id: 'all', label: 'All orders', href: '#all' },
      { id: 'returns', label: 'Returns', href: '#returns', badge: 2 },
      { id: 'more', label: 'More', children: [{ id: 'old', label: 'Old orders' }] },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    href: '#reports',
    children: [{ id: 'sales', label: 'Sales', href: '#sales' }],
  },
  { id: 'apps', label: 'Apps', display: 'flyout', children: [{ id: 'store', label: 'Store' }] },
];

const root = (el: AeSidenav) => el.shadowRoot!;
const item = (el: AeSidenav, label: string) =>
  [...root(el).querySelectorAll<HTMLElement>('nav .item')].find(
    (node) => node.querySelector('.label')!.textContent === label,
  )!;
const panel = (el: AeSidenav) => root(el).querySelector<HTMLElement>('[part="flyout"]');
const panelLabels = (el: AeSidenav) =>
  [...(panel(el)?.querySelectorAll('.item .label') ?? [])].map((node) => node.textContent);
const focused = (el: AeSidenav) => root(el).activeElement?.querySelector('.label')?.textContent;
const press = (node: Element, key: string) =>
  node.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
  );
const point = (node: Element, type: 'pointerover' | 'pointerout', to?: Element) =>
  node.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerType: 'mouse',
      relatedTarget: to ?? null,
    }),
  );

const menu = async (more: Partial<AeSidenav> = {}) => {
  const el = await fixture<AeSidenav>(
    html`<ae-sidenav
      .items=${ITEMS}
      breakpoint="1px"
      hover-open-delay="20"
      hover-close-delay="40"
    ></ae-sidenav>`,
  );
  Object.assign(el, more);
  await el.updateComplete;
  return el;
};

describe('ae-sidenav flyout', () => {
  it('registers itself as a feature', () => {
    expect(AeSidenav.features).to.deep.equal(['flyout']);
  });

  it('shows the children of an item beside it with icons only', async () => {
    const el = await menu({ collapsed: true });
    expect(panel(el)).to.equal(null);
    const orders = item(el, 'Orders');
    expect(orders.getAttribute('aria-expanded')).to.equal('false');
    orders.click();
    await el.updateComplete;
    // The names do not come back: the panel shows them.
    expect(el.collapsed).to.equal(true);
    expect(panelLabels(el)).to.deep.equal(['All orders', 'Returns', 'More']);
    expect(panel(el)!.getAttribute('aria-label')).to.equal('Orders');
    expect(item(el, 'Orders').getAttribute('aria-expanded')).to.equal('true');
    expect(item(el, 'Orders').getAttribute('aria-controls')).to.equal(panel(el)!.id);
    await expect(el).to.be.accessible();
    // In the top layer, beside the menu and at the height of its item.
    expect(panel(el)!.matches(':popover-open')).to.equal(true);
    const box = panel(el)!.getBoundingClientRect();
    const nav = root(el).querySelector('nav')!.getBoundingClientRect();
    expect(box.left).to.be.at.least(nav.right);
    expect(box.left - nav.right).to.be.below(12);
    expect(Math.abs(box.top - item(el, 'Orders').getBoundingClientRect().top)).to.be.below(2);
    // A second click closes it.
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
  });

  it('opens after the pointer rests on an item and closes after it has left', async () => {
    const el = await menu({ collapsed: true });
    point(item(el, 'Orders'), 'pointerover');
    await aTimeout(5);
    expect(panel(el)).to.equal(null);
    await aTimeout(40);
    expect(panelLabels(el)).to.include('All orders');
    // A click on an item the pointer opened keeps the panel.
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panel(el)).not.to.equal(null);
    // Moving into the panel keeps it open.
    point(item(el, 'Orders'), 'pointerout', panel(el)!);
    point(panel(el)!, 'pointerover');
    await aTimeout(70);
    expect(panel(el)).not.to.equal(null);
    point(panel(el)!, 'pointerout', document.body);
    await aTimeout(15);
    expect(panel(el)).not.to.equal(null);
    await aTimeout(60);
    expect(panel(el)).to.equal(null);
  });

  it('does not open for a pointer that only passes, for touch, or with no-hover', async () => {
    const el = await menu({ collapsed: true });
    point(item(el, 'Orders'), 'pointerover');
    point(item(el, 'Orders'), 'pointerout', document.body);
    await aTimeout(50);
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').dispatchEvent(
      new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'touch' }),
    );
    await aTimeout(50);
    expect(panel(el)).to.equal(null);
    el.noHover = true;
    point(item(el, 'Orders'), 'pointerover');
    await aTimeout(50);
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panel(el)).not.to.equal(null);
  });

  it('opens with the keyboard, moves inside, and gives the focus back', async () => {
    const el = await menu({ collapsed: true });
    item(el, 'Orders').focus();
    press(item(el, 'Orders'), 'ArrowRight');
    await el.updateComplete;
    expect(focused(el)).to.equal('All orders');
    const inside = () => root(el).activeElement!;
    press(inside(), 'ArrowDown');
    expect(focused(el)).to.equal('Returns');
    press(inside(), 'End');
    expect(focused(el)).to.equal('More');
    press(inside(), 'Home');
    expect(focused(el)).to.equal('All orders');
    press(inside(), 'Escape');
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    expect(focused(el)).to.equal('Orders');
    press(item(el, 'Orders'), 'ArrowRight');
    await el.updateComplete;
    press(root(el).activeElement!, 'ArrowLeft');
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    expect(focused(el)).to.equal('Orders');
  });

  it('closes when an item is chosen, with a press beside it, and when the menu changes', async () => {
    const el = await menu({ collapsed: true });
    el.addEventListener('ae-sidenav-select', (event) => event.preventDefault());
    item(el, 'Orders').click();
    await el.updateComplete;
    panel(el)!.querySelector<HTMLElement>('.item')!.click();
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').click();
    await el.updateComplete;
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').click();
    await el.updateComplete;
    el.collapsed = false;
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
  });

  it('gives an item that is a link a button for its panel, and opens children in the panel in place', async () => {
    const el = await menu({ collapsed: true });
    const reports = item(el, 'Reports');
    expect(reports.tagName).to.equal('A');
    const toggle = reports.parentElement!.querySelector<HTMLElement>('[part="toggle"]')!;
    toggle.click();
    await el.updateComplete;
    expect(panelLabels(el)).to.deep.equal(['Sales']);
    toggle.click();
    await el.updateComplete;
    item(el, 'Orders').click();
    await el.updateComplete;
    const more = [...panel(el)!.querySelectorAll<HTMLElement>('.item')].find((node) =>
      node.textContent!.includes('More'),
    )!;
    more.click();
    await el.updateComplete;
    expect(panelLabels(el)).to.include('Old orders');
  });

  it('shows names with a panel when the item or the menu asks, and never on a narrow window', async () => {
    const el = await menu();
    item(el, 'Orders').click();
    await el.updateComplete;
    // In place by default.
    expect(panel(el)).to.equal(null);
    expect(el.expandedIds).to.deep.equal(['orders']);
    item(el, 'Apps').click();
    await el.updateComplete;
    expect(panelLabels(el)).to.deep.equal(['Store']);
    item(el, 'Apps').click();
    el.expandedIds = [];
    el.submenu = 'flyout';
    await el.updateComplete;
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panelLabels(el)).to.include('All orders');
    item(el, 'Orders').click();
    el.submenu = 'auto';
    el.flyoutThreshold = 2;
    await el.updateComplete;
    item(el, 'Reports').parentElement!.querySelector<HTMLElement>('[part="toggle"]')!.click();
    await el.updateComplete;
    // One child is not above the threshold, three are.
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panelLabels(el)).to.include('All orders');
    el.breakpoint = '100000px';
    await el.updateComplete;
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
  });

  it('stays inside the window and opens toward the other side from right to left', async () => {
    const el = await menu({ collapsed: true });
    el.dir = 'rtl';
    await el.updateComplete;
    item(el, 'Orders').click();
    await el.updateComplete;
    const box = panel(el)!.getBoundingClientRect();
    expect(box.left).to.be.at.least(0);
    expect(box.right).to.be.at.most(window.innerWidth);
    expect(box.bottom).to.be.at.most(window.innerHeight);
  });

  it('opens toward the page when the menu is at the end of it', async () => {
    const page = await fixture<HTMLElement>(html`
      <div style="display: flex; justify-content: flex-end">
        <ae-sidenav .items=${ITEMS} breakpoint="1px" side="end" collapsed></ae-sidenav>
      </div>
    `);
    const el = page.querySelector<AeSidenav>('ae-sidenav')!;
    await el.updateComplete;
    item(el, 'Orders').click();
    await el.updateComplete;
    const box = panel(el)!.getBoundingClientRect();
    const nav = root(el).querySelector('nav')!.getBoundingClientRect();
    expect(box.right).to.be.at.most(nav.left);
    expect(nav.left - box.right).to.be.below(12);
  });

  it('keeps no listener after the menu is removed', async () => {
    const el = await menu({ collapsed: true });
    item(el, 'Orders').click();
    await el.updateComplete;
    const parent = el.parentElement!;
    el.remove();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    parent.append(el);
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(panel(el)).not.to.equal(null);
  });
});
