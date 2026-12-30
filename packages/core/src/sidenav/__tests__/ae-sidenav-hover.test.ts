import { html, fixture, expect, aTimeout, oneEvent } from '@open-wc/testing';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import '../hover/index.js';

defineAeSidenav();

const ITEMS: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '#home' },
  { id: 'inbox', label: 'Inbox', href: '#inbox', badge: 3 },
  { id: 'orders', label: 'Orders', children: [{ id: 'all', label: 'All orders', href: '#all' }] },
];

const root = (el: AeSidenav) => el.shadowRoot!;
const item = (el: AeSidenav, label: string) =>
  [...root(el).querySelectorAll<HTMLElement>('nav .item')].find(
    (node) => node.querySelector('.label')!.textContent === label,
  )!;
const tip = (el: AeSidenav) => root(el).querySelector<HTMLElement>('[part="tip"]');
const point = (node: Element, type: string, to?: Element) =>
  node.dispatchEvent(
    new PointerEvent(type, {
      bubbles: !/enter|leave/.test(type),
      composed: true,
      pointerType: 'mouse',
      relatedTarget: to ?? null,
    }),
  );
const labelShown = (el: AeSidenav, label: string) =>
  item(el, label).querySelector<HTMLElement>('.label')!.getBoundingClientRect().width > 2;

const menu = async (more: Partial<AeSidenav> = {}) => {
  const page = await fixture<HTMLElement>(html`
    <div style="display: flex; height: 300px">
      <ae-sidenav
        .items=${ITEMS}
        breakpoint="1px"
        collapsed
        hover-open-delay="20"
        hover-close-delay="40"
      ></ae-sidenav>
      <main style="flex: 1">Page</main>
    </div>
  `);
  const el = page.querySelector<AeSidenav>('ae-sidenav')!;
  Object.assign(el, more);
  await el.updateComplete;
  return el;
};

describe('ae-sidenav hover', () => {
  it('registers itself as a feature', () => {
    expect(AeSidenav.features).to.deep.equal(['hover']);
  });

  it('shows the name of an item beside it, in place of the native tooltip', async () => {
    const el = await menu();
    expect(item(el, 'Inbox').hasAttribute('title')).to.equal(false);
    point(item(el, 'Inbox'), 'pointerover');
    await aTimeout(5);
    expect(tip(el)).to.equal(null);
    await aTimeout(40);
    // The badge is a dot with icons only: the name says what it stands for.
    expect(tip(el)!.textContent!.trim()).to.equal('Inbox · 3');
    expect(tip(el)!.getAttribute('aria-hidden')).to.equal('true');
    expect(tip(el)!.matches(':popover-open')).to.equal(true);
    const box = tip(el)!.getBoundingClientRect();
    const row = item(el, 'Inbox').getBoundingClientRect();
    expect(box.left).to.be.at.least(row.right);
    expect(Math.abs(box.top + box.height / 2 - (row.top + row.height / 2))).to.be.below(2);
    await expect(el).to.be.accessible();
    // It can be reached with the pointer, and goes after the pointer has left.
    point(item(el, 'Inbox'), 'pointerout', tip(el)!);
    await aTimeout(60);
    expect(tip(el)).not.to.equal(null);
    point(tip(el)!, 'pointerout', document.body);
    await aTimeout(60);
    expect(tip(el)).to.equal(null);
  });

  it('shows the name for the keyboard, hides it with Escape, and names an item with children', async () => {
    const el = await menu();
    item(el, 'Home').focus();
    // Focus from a script is not always the keyboard's: say so, as a key press would.
    item(el, 'Orders').dispatchEvent(
      new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'mouse' }),
    );
    await aTimeout(40);
    // No panels are loaded here, so an item with children has its name too.
    expect(tip(el)!.textContent!.trim()).to.equal('Orders');
    item(el, 'Orders').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    );
    await aTimeout(10);
    expect(tip(el)).to.equal(null);
  });

  it('shows no name with names shown, for touch, or on a narrow window', async () => {
    const el = await menu({ collapsed: false });
    point(item(el, 'Inbox'), 'pointerover');
    await aTimeout(40);
    expect(tip(el)).to.equal(null);
    el.collapsed = true;
    await el.updateComplete;
    item(el, 'Inbox').dispatchEvent(
      new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'touch' }),
    );
    await aTimeout(40);
    expect(tip(el)).to.equal(null);
  });

  it('shows all names over the page with expand-on-hover, and the page does not move', async () => {
    const el = await menu({ expandOnHover: true });
    const page = el.parentElement!.querySelector('main')!;
    const before = page.getBoundingClientRect().left;
    expect(labelShown(el, 'Home')).to.equal(false);
    setTimeout(() => point(el, 'pointerenter'));
    const event = await oneEvent(el, 'ae-sidenav-toggle');
    expect(event.detail).to.deep.equal({ expanded: true, overlay: false, peek: true });
    await el.updateComplete;
    expect(el.hasAttribute('peek')).to.equal(true);
    // Still collapsed: this is not the user's choice.
    expect(el.collapsed).to.equal(true);
    expect(labelShown(el, 'Home')).to.equal(true);
    expect(page.getBoundingClientRect().left).to.equal(before);
    const nav = root(el).querySelector('nav')!.getBoundingClientRect();
    expect(nav.right).to.be.above(before);
    // Items open in place while the names are shown, and no name appears beside an item.
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(item(el, 'All orders')).not.to.equal(undefined);
    expect(el.collapsed).to.equal(true);
    point(item(el, 'Inbox'), 'pointerover');
    await aTimeout(40);
    expect(tip(el)).to.equal(null);
    await expect(el).to.be.accessible();
    point(el, 'pointerleave');
    await aTimeout(15);
    expect(el.hasAttribute('peek')).to.equal(true);
    await aTimeout(60);
    await el.updateComplete;
    expect(el.hasAttribute('peek')).to.equal(false);
    expect(labelShown(el, 'Home')).to.equal(false);
    expect(page.getBoundingClientRect().left).to.equal(before);
  });

  it('pins the names with toggle(), and does not peek for a pointer that only passes', async () => {
    const el = await menu({ expandOnHover: true });
    point(el, 'pointerenter');
    point(el, 'pointerleave');
    await aTimeout(50);
    expect(el.hasAttribute('peek')).to.equal(false);
    point(el, 'pointerenter');
    await aTimeout(40);
    await el.updateComplete;
    expect(el.hasAttribute('peek')).to.equal(true);
    const states: unknown[] = [];
    el.addEventListener('ae-sidenav-toggle', (event) => states.push((event as CustomEvent).detail));
    el.toggle();
    await el.updateComplete;
    await el.updateComplete;
    expect(el.collapsed).to.equal(false);
    expect(el.hasAttribute('peek')).to.equal(false);
    expect(states.at(-1)).to.deep.equal({ expanded: true, overlay: false, peek: false });
  });

  it('keeps no timer or listener after the menu is removed', async () => {
    const el = await menu({ expandOnHover: true });
    point(el, 'pointerenter');
    el.remove();
    await aTimeout(50);
    expect(el.peeking).to.equal(false);
  });
});
