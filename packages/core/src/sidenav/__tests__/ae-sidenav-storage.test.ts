import { html, fixture, expect } from '@open-wc/testing';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import '../storage/index.js';

defineAeSidenav();

const ITEMS: SidenavItem[] = [
  { id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1' }] },
  { id: 'b', label: 'B', children: [{ id: 'b1', label: 'B1' }] },
];
const KEY = 'ae-sidenav-test';
const kept = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

describe('ae-sidenav storage', () => {
  beforeEach(() => localStorage.clear());
  after(() => localStorage.clear());

  it('registers itself as a feature', () => {
    expect(AeSidenav.features).to.deep.equal(['storage']);
  });

  it('keeps nothing without a key', async () => {
    const el = await fixture<AeSidenav>(html`<ae-sidenav .items=${ITEMS}></ae-sidenav>`);
    el.collapsed = true;
    await el.updateComplete;
    expect(localStorage.length).to.equal(0);
  });

  it('reads what was kept before the menu is first drawn', async () => {
    localStorage.setItem(KEY, JSON.stringify({ collapsed: true, expandedIds: ['b'] }));
    const el = document.createElement('ae-sidenav') as AeSidenav;
    el.setAttribute('storage-key', KEY);
    el.setAttribute('breakpoint', '1px');
    el.items = ITEMS;
    document.body.append(el);
    // Before any update: no frame with the names shown.
    expect(el.collapsed).to.equal(true);
    expect(el.expandedIds).to.deep.equal(['b']);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('nav')!.classList.contains('compact')).to.equal(true);
    el.remove();
  });

  it('writes what the user changes', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${ITEMS} storage-key=${KEY} breakpoint="1px"></ae-sidenav>`,
    );
    expect(kept()).to.deep.equal({ collapsed: false, expandedIds: [] });
    el.toggle();
    await el.updateComplete;
    expect(kept().collapsed).to.equal(true);
    el.toggle();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('nav .item[data-id="a"]')!.click();
    await el.updateComplete;
    expect(kept()).to.deep.equal({ collapsed: false, expandedIds: ['a'] });
  });

  it('lets go of items that are gone, once the menu has its items', async () => {
    localStorage.setItem(KEY, JSON.stringify({ collapsed: false, expandedIds: ['gone', 'a', 7] }));
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav storage-key=${KEY} breakpoint="1px"></ae-sidenav>`,
    );
    // No items yet: what was kept is not thrown away.
    expect(kept().expandedIds).to.deep.equal(['gone', 'a']);
    el.items = ITEMS;
    await el.updateComplete;
    expect(kept().expandedIds).to.deep.equal(['a']);
    expect(el.shadowRoot!.querySelector('nav .item[data-id="a1"]')).not.to.equal(null);
  });

  it('works when what was kept is not what it wrote, and reads again for another key', async () => {
    localStorage.setItem(KEY, '{not json');
    localStorage.setItem(`${KEY}-2`, JSON.stringify({ collapsed: true }));
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${ITEMS} storage-key=${KEY} breakpoint="1px"></ae-sidenav>`,
    );
    expect(el.collapsed).to.equal(false);
    el.storageKey = `${KEY}-2`;
    await el.updateComplete;
    expect(el.collapsed).to.equal(true);
  });
});
