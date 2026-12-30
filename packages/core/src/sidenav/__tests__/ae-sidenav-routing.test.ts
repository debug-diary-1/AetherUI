import { html, fixture, expect, aTimeout, oneEvent } from '@open-wc/testing';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import { fit } from '../routing/routing.js';
import '../routing/index.js';

defineAeSidenav();

const ITEMS: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '/' },
  {
    id: 'orders',
    label: 'Orders',
    href: '/orders',
    children: [
      { id: 'returns', label: 'Returns', href: '/orders/returns' },
      { id: 'open', label: 'Open', href: '/orders?state=open' },
    ],
  },
  { id: 'archive', label: 'Archive', href: '/orders-archive' },
  { id: 'top', label: 'Top', href: '#top' },
  { id: 'out', label: 'Elsewhere', href: 'https://example.com/orders' },
  { id: 'off', label: 'Off', href: '/off', disabled: true },
  { id: 'act', label: 'Sign out' },
];

const start = window.location.href;
const go = (address: string) => window.history.replaceState(null, '', address);
const menu = async (match: string) => {
  const el = await fixture<AeSidenav>(
    html`<ae-sidenav .items=${ITEMS} match=${match} breakpoint="1px"></ae-sidenav>`,
  );
  await aTimeout(0);
  await el.updateComplete;
  return el;
};

describe('ae-sidenav routing', () => {
  afterEach(() => go(start));

  it('registers itself as a feature', () => {
    expect(AeSidenav.features).to.deep.equal(['routing']);
  });

  it('compares whole steps of a path, and a query or hash only when the link has one', () => {
    const page = new URL('https://shop.test/orders/returns/7?x=1#a');
    expect(fit('/orders', page, 'exact')).to.equal(undefined);
    expect(fit('/orders', page, 'prefix')).to.be.a('number');
    expect(fit('/orders/', page, 'prefix')).to.equal(fit('/orders', page, 'prefix'));
    expect(fit('/orders/returns', page, 'prefix')).to.be.above(fit('/orders', page, 'prefix')!);
    expect(fit('/orders-archive', new URL('https://shop.test/orders'), 'prefix')).to.equal(
      undefined,
    );
    expect(fit('/orders', new URL('https://shop.test/orders-archive'), 'prefix')).to.equal(
      undefined,
    );
    expect(fit('/orders/returns/7', page, 'exact')).to.be.a('number');
    expect(fit('/orders/returns/7?x=2', page, 'exact')).to.equal(undefined);
    expect(fit('/orders/returns/7?x=1', page, 'exact')).to.be.above(
      fit('/orders/returns/7', page, 'exact')!,
    );
    expect(fit('/orders/returns/7#b', page, 'exact')).to.equal(undefined);
    expect(fit('https://other.test/orders', page, 'prefix')).to.equal(undefined);
    expect(fit('http://[', page, 'prefix')).to.equal(undefined);
    expect(fit('/', page, 'prefix')).to.be.a('number');
  });

  it('finds the open item from the address and opens what is above it', async () => {
    go('/orders/returns');
    const el = await menu('exact');
    expect(el.current).to.equal('returns');
    expect(el.expandedIds).to.deep.equal(['orders']);
    const link = el.shadowRoot!.querySelector('nav .item[data-id="returns"]')!;
    expect(link.getAttribute('aria-current')).to.equal('page');
  });

  it('takes the longest path that is above the page with prefix, and none that only begins alike', async () => {
    go('/orders/returns/7');
    const el = await menu('prefix');
    expect(el.current).to.equal('returns');
    go('/orders-archive/2019');
    el.refreshCurrent();
    expect(el.current).to.equal('archive');
    go('/orders/7');
    el.refreshCurrent();
    expect(el.current).to.equal('orders');
    go('/nowhere');
    el.refreshCurrent();
    // The start page is above every page.
    expect(el.current).to.equal('home');
  });

  it("prefers a link whose query is the page's, and does nothing without match", async () => {
    go('/orders?state=open');
    const el = await menu('exact');
    expect(el.current).to.equal('open');
    const plain = await menu('none');
    expect(plain.current).to.equal('');
    plain.refreshCurrent();
    expect(plain.current).to.equal('');
  });

  it('follows back, forward and the hash, and says which item and what is above it', async () => {
    go('/orders');
    const el = await menu('exact');
    expect(el.current).to.equal('orders');
    setTimeout(() => {
      go('/orders/returns');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const event = await oneEvent(el, 'ae-sidenav-current-change');
    expect(event.detail.id).to.equal('returns');
    expect(event.detail.item.label).to.equal('Returns');
    expect(event.detail.path).to.deep.equal(['orders']);
    go('/orders/returns#top');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await aTimeout(0);
    expect(el.current).to.equal('top');
  });

  it('leaves what the page set until the address changes', async () => {
    go('/orders');
    const el = await menu('exact');
    el.current = 'act';
    await el.updateComplete;
    el.refreshCurrent();
    expect(el.current).to.equal('act');
    go('/');
    el.refreshCurrent();
    expect(el.current).to.equal('home');
  });

  it('looks again when the items or the way to compare change, and stops when removed', async () => {
    go('/orders/returns/7');
    const el = await menu('exact');
    expect(el.current).to.equal('');
    el.match = 'prefix';
    await el.updateComplete;
    await aTimeout(0);
    expect(el.current).to.equal('returns');
    el.items = [{ id: 'seven', label: 'Seven', href: '/orders/returns/7' }];
    await el.updateComplete;
    await aTimeout(0);
    expect(el.current).to.equal('seven');
    el.remove();
    go('/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await aTimeout(0);
    expect(el.current).to.equal('seven');
  });
});
