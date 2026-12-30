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

  it('opens the panel of an item that is a link, which is its first entry, and opens children in the panel in place', async () => {
    const el = await menu({ collapsed: true });
    const reports = item(el, 'Reports');
    expect(reports.tagName).to.equal('A');
    // No second button beside an icon: no tab stop that cannot be seen.
    expect(reports.parentElement!.querySelector('[part="toggle"]')).to.equal(null);
    expect(reports.getAttribute('aria-expanded')).to.equal('false');
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    reports.dispatchEvent(click);
    // The link is not followed: it opens its panel, and is followed from there.
    expect(click.defaultPrevented).to.equal(true);
    await el.updateComplete;
    expect(panelLabels(el)).to.deep.equal(['Reports', 'Sales']);
    expect(panel(el)!.querySelector('a.item')!.getAttribute('href')).to.equal('#reports');
    expect(item(el, 'Reports').getAttribute('aria-expanded')).to.equal('true');
    await expect(el).to.be.accessible();
    item(el, 'Reports').click();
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
    // With names shown, an item that is a link has a button for its children beside it.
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

  it('works with the keyboard inside the panel as the menu does', async () => {
    const el = await menu({ collapsed: true });
    item(el, 'Orders').focus();
    press(item(el, 'Orders'), 'ArrowRight');
    await el.updateComplete;
    const at = () => root(el).activeElement!;
    // A letter goes to the next item that begins with it.
    press(at(), 'm');
    expect(focused(el)).to.equal('More');
    press(at(), 'ArrowRight');
    await el.updateComplete;
    expect(panelLabels(el)).to.include('Old orders');
    press(at(), 'ArrowRight');
    expect(focused(el)).to.equal('Old orders');
    // Back to the item above, then its children close, and only then the panel.
    press(at(), 'ArrowLeft');
    expect(focused(el)).to.equal('More');
    press(at(), 'ArrowLeft');
    await el.updateComplete;
    expect(panelLabels(el)).not.to.include('Old orders');
    expect(panel(el)).not.to.equal(null);
    press(at(), 'ArrowLeft');
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
    expect(focused(el)).to.equal('Orders');
  });

  it('shows an item that asks for a wide panel in an ordinary one, without that feature', async () => {
    const el = await menu({
      items: [
        { id: 'catalog', label: 'Catalog', display: 'mega', children: [{ id: 'a', label: 'A' }] },
      ],
    });
    item(el, 'Catalog').click();
    await el.updateComplete;
    expect(panel(el)!.matches(':popover-open')).to.equal(true);
    expect(panelLabels(el)).to.deep.equal(['A']);
  });

  it('does not open for an item that is disabled, or when hover was turned off meanwhile', async () => {
    const items = ITEMS.map((entry) =>
      entry.id === 'orders' ? { ...entry, disabled: true } : entry,
    );
    const el = await menu({ collapsed: true, items });
    point(item(el, 'Orders'), 'pointerover');
    await aTimeout(50);
    expect(panel(el)).to.equal(null);
    point(item(el, 'Apps'), 'pointerover');
    el.noHover = true;
    await aTimeout(50);
    expect(panel(el)).to.equal(null);
  });

  it('closes when the page scrolls under it', async () => {
    const el = await menu({ collapsed: true });
    item(el, 'Orders').click();
    await el.updateComplete;
    document.dispatchEvent(new Event('scroll'));
    await el.updateComplete;
    expect(panel(el)).to.equal(null);
  });

  it('stays inside the window with room on neither side', async () => {
    const page = await fixture<HTMLElement>(html`
      <div style="display: flex; justify-content: center">
        <ae-sidenav
          .items=${ITEMS}
          breakpoint="1px"
          collapsed
          style="--ae-sidenav-flyout-width: ${Math.round(window.innerWidth * 0.6)}px"
        ></ae-sidenav>
      </div>
    `);
    const el = page.querySelector<AeSidenav>('ae-sidenav')!;
    await el.updateComplete;
    item(el, 'Orders').click();
    await el.updateComplete;
    const box = panel(el)!.getBoundingClientRect();
    expect(box.left).to.be.at.least(0);
    expect(box.right).to.be.at.most(window.innerWidth);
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

  describe('on the way to the open panel', () => {
    const moveTo = (el: AeSidenav, node: Element, x: number, y: number, type = 'pointermove') =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerType: 'mouse',
          clientX: x,
          clientY: y,
        }),
      );
    const opened = async () => {
      const el = await menu({ collapsed: true });
      point(item(el, 'Orders'), 'pointerover');
      await aTimeout(40);
      await el.updateComplete;
      expect(panelLabels(el)).to.include('All orders');
      return el;
    };

    it('an item the pointer crosses does not take the panel at once', async () => {
      const el = await opened();
      const from = item(el, 'Orders').getBoundingClientRect();
      const to = panel(el)!.getBoundingClientRect();
      const over = item(el, 'Reports');
      const target = over.getBoundingClientRect();
      // From the middle of the item toward the lower part of its panel, across the next item.
      const start: [number, number] = [from.left + from.width / 2, from.top + from.height / 2];
      const end: [number, number] = [to.left + 4, to.bottom - 2];
      const at = (part: number): [number, number] => [
        start[0] + (end[0] - start[0]) * part,
        start[1] + (end[1] - start[1]) * part,
      ];
      moveTo(el, item(el, 'Orders'), ...start);
      moveTo(el, item(el, 'Orders'), ...at(0.3));
      const [x, y] = at(0.6);
      moveTo(el, over, x, Math.max(y, target.top + 1), 'pointerover');
      await aTimeout(30);
      await el.updateComplete;
      expect(panelLabels(el), 'after the opening delay').to.include('All orders');
      // The pointer stayed on the item, so after the longer delay it gets its panel.
      await aTimeout(40);
      await el.updateComplete;
      expect(panelLabels(el), 'after the closing delay').to.deep.equal(['Reports', 'Sales']);
    });

    it('an item the pointer moves to along the menu takes the panel after the opening delay', async () => {
      const el = await opened();
      const from = item(el, 'Orders').getBoundingClientRect();
      const over = item(el, 'Reports');
      const target = over.getBoundingClientRect();
      const x = from.left + from.width / 2;
      moveTo(el, item(el, 'Orders'), x, from.top + 2);
      moveTo(el, item(el, 'Orders'), x, from.bottom - 2);
      moveTo(el, over, x, target.top + target.height / 2, 'pointerover');
      await aTimeout(30);
      await el.updateComplete;
      expect(panelLabels(el)).to.deep.equal(['Reports', 'Sales']);
    });
  });

  it('a section that opens moves into place unless motion is reduced', async () => {
    const el = await menu({ expandedIds: ['orders'] });
    const list = root(el).querySelector('.sub')!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    expect(getComputedStyle(list).animationName).to.equal(reduced ? 'none' : 'open');
  });
});
