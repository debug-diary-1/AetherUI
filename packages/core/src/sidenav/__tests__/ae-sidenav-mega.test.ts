import { html, fixture, expect, aTimeout } from '@open-wc/testing';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import '../mega/index.js';

defineAeSidenav();

const section = (id: string, label: string, names: string[], href?: string): SidenavItem => ({
  id,
  label,
  href,
  children: names.map((name) => ({
    id: `${id}-${name.toLowerCase().replaceAll(' ', '-')}`,
    label: name,
    href: `#${id}-${name}`,
  })),
});

const ITEMS: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '#home' },
  {
    id: 'catalog',
    label: 'Catalog',
    display: 'mega',
    filter: true,
    children: [
      { id: 'overview', label: 'Overview', href: '#overview' },
      section('products', 'Products', ['All products', 'Bundles', 'Gift cards']),
      section('stock', 'Stock', ['Levels', 'Transfers'], '#stock'),
      section('prices', 'Prices', ['Price lists', 'Discounts', 'Taxes']),
    ],
  },
  { id: 'orders', label: 'Orders', children: [{ id: 'all', label: 'All orders', href: '#all' }] },
  {
    id: 'tools',
    label: 'Tools',
    display: 'mega',
    columns: 1,
    children: [section('data', 'Data', ['Import', 'Export'])],
  },
];

const root = (el: AeSidenav) => el.shadowRoot!;
const item = (el: AeSidenav, label: string) =>
  [...root(el).querySelectorAll<HTMLElement>('nav .item')].find(
    (node) => node.querySelector('.label')!.textContent === label,
  )!;
const mega = (el: AeSidenav) => root(el).querySelector<HTMLElement>('#mega');
const columns = (el: AeSidenav) =>
  [...mega(el)!.querySelectorAll('.mega-column')].map((column) => ({
    heading: column.querySelector('.mega-heading')?.textContent?.trim(),
    links: [...column.querySelectorAll('.item .label')].map((node) => node.textContent),
  }));
const box = (el: AeSidenav) => mega(el)!.querySelector<HTMLInputElement>('.mega-filter')!;
const focused = (el: AeSidenav) => root(el).activeElement?.querySelector('.label')?.textContent;
const press = (node: Element, key: string) =>
  node.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
  );
const type = async (el: AeSidenav, text: string) => {
  box(el).value = text;
  box(el).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  await el.updateComplete;
};

const menu = async (more: Partial<AeSidenav> = {}) => {
  const el = await fixture<AeSidenav>(
    html`<ae-sidenav .items=${ITEMS} breakpoint="1px" no-hover></ae-sidenav>`,
  );
  Object.assign(el, more);
  await el.updateComplete;
  return el;
};
const opened = async (label = 'Catalog', more: Partial<AeSidenav> = {}) => {
  const el = await menu(more);
  item(el, label).click();
  await el.updateComplete;
  return el;
};

describe('ae-sidenav wide panel', () => {
  it('registers itself and brings the flyout', () => {
    expect(AeSidenav.features).to.include.members(['flyout', 'mega']);
  });

  it('shows a column for each child that has children, with the plain ones first', async () => {
    const el = await opened();
    const panel = mega(el)!;
    expect(panel.matches(':popover-open')).to.equal(true);
    expect(panel.getAttribute('aria-label')).to.equal('Catalog');
    expect(item(el, 'Catalog').getAttribute('aria-expanded')).to.equal('true');
    expect(item(el, 'Catalog').getAttribute('aria-controls')).to.equal('mega');
    expect(columns(el)).to.deep.equal([
      { heading: undefined, links: ['Overview'] },
      { heading: 'Products', links: ['All products', 'Bundles', 'Gift cards'] },
      // A section that is a link is the first entry under its name.
      { heading: 'Stock', links: ['Stock', 'Levels', 'Transfers'] },
      { heading: 'Prices', links: ['Price lists', 'Discounts', 'Taxes'] },
    ]);
    expect(root(el).querySelector('#mega-body')!.classList.contains('columns-4')).to.equal(true);
    await expect(el).shadowDom.to.be.accessible();
  });

  it('names each list by its heading', async () => {
    const el = await opened();
    const lists = [...mega(el)!.querySelectorAll('ul')];
    expect(lists[0]!.getAttribute('aria-label')).to.equal('Catalog');
    const heading = root(el).getElementById(lists[1]!.getAttribute('aria-labelledby')!);
    expect(heading!.textContent!.trim()).to.equal('Products');
    expect(heading!.localName).to.equal('h3');
  });

  it('takes the number of columns the item asks for', async () => {
    const el = await opened('Tools');
    expect(root(el).querySelector('#mega-body')!.classList.contains('columns-1')).to.equal(true);
    expect(mega(el)!.querySelector('.mega-filter')).to.equal(null);
  });

  it('is no wider than the window beside the menu', async () => {
    const el = await opened();
    const panel = mega(el)!.getBoundingClientRect();
    const nav = root(el).querySelector('nav')!.getBoundingClientRect();
    expect(panel.left).to.be.at.least(nav.right - 1);
    expect(panel.right).to.be.at.most(window.innerWidth);
    expect(panel.bottom).to.be.at.most(window.innerHeight);
  });

  it('narrows the links as the user types, by link and by section', async () => {
    const el = await opened();
    await type(el, 'tax');
    expect(columns(el)).to.deep.equal([{ heading: 'Prices', links: ['Taxes'] }]);
    expect(mega(el)!.querySelector('[role="status"]')!.textContent!.trim()).to.equal('1 found');
    // The name of a section keeps all of it.
    await type(el, 'PROD');
    expect(columns(el)).to.deep.equal([
      { heading: 'Products', links: ['All products', 'Bundles', 'Gift cards'] },
    ]);
    await type(el, 'zzz');
    expect(columns(el)).to.deep.equal([]);
    expect(mega(el)!.querySelector('.mega-empty')!.textContent).to.equal('No matches');
    expect(mega(el)!.querySelector('[role="status"]')!.textContent!.trim()).to.equal('0 found');
    await type(el, '');
    expect(columns(el)).to.have.length(4);
  });

  it('uses the texts of the item for the box', async () => {
    const items = structuredClone(ITEMS);
    items[1]!.filterTexts = { label: 'Suchen', empty: 'Nichts', count: '{count} Treffer' };
    const el = await opened('Catalog', { items });
    expect(box(el).getAttribute('aria-label')).to.equal('Suchen');
    await type(el, 'zzz');
    expect(mega(el)!.querySelector('.mega-empty')!.textContent).to.equal('Nichts');
    expect(mega(el)!.querySelector('[role="status"]')!.textContent!.trim()).to.equal('0 Treffer');
  });

  it('opens with the keyboard on the box, and steps from it to the links and back', async () => {
    const el = await menu();
    item(el, 'Catalog').focus();
    press(item(el, 'Catalog'), 'ArrowRight');
    await el.updateComplete;
    await aTimeout(0);
    expect(root(el).activeElement).to.equal(box(el));
    press(box(el), 'ArrowDown');
    expect(focused(el)).to.equal('Overview');
    press(root(el).activeElement!, 'ArrowUp');
    expect(root(el).activeElement).to.equal(box(el));
    // Typing is for the text: a letter does not jump to a link.
    press(box(el), 'p');
    expect(root(el).activeElement).to.equal(box(el));
  });

  it('moves sideways from column to column at the same height, and out at the start', async () => {
    const el = await opened();
    const link = (label: string) =>
      [...mega(el)!.querySelectorAll<HTMLElement>('.item')].find(
        (node) => node.querySelector('.label')!.textContent === label,
      )!;
    link('Bundles').focus();
    press(link('Bundles'), 'ArrowRight');
    expect(focused(el)).to.equal('Levels');
    press(root(el).activeElement!, 'ArrowRight');
    expect(focused(el)).to.equal('Discounts');
    press(root(el).activeElement!, 'ArrowRight');
    expect(focused(el)).to.equal('Discounts');
    link('Gift cards').focus();
    press(link('Gift cards'), 'ArrowLeft');
    // The first column has one link; the last of it is the nearest.
    expect(focused(el)).to.equal('Overview');
    press(root(el).activeElement!, 'ArrowDown');
    expect(focused(el)).to.equal('All products');
    link('Overview').focus();
    press(link('Overview'), 'ArrowLeft');
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
    expect(focused(el)).to.equal('Catalog');
  });

  it('empties the box with Escape first, and closes with the next', async () => {
    const el = await opened();
    await type(el, 'tax');
    box(el).focus();
    press(box(el), 'Escape');
    await el.updateComplete;
    expect(box(el).value).to.equal('');
    expect(columns(el)).to.have.length(4);
    press(box(el), 'Escape');
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
    expect(focused(el)).to.equal('Catalog');
  });

  it('opens with an empty box each time', async () => {
    const el = await opened();
    await type(el, 'tax');
    item(el, 'Catalog').click();
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
    item(el, 'Catalog').click();
    await el.updateComplete;
    expect(box(el).value).to.equal('');
    expect(columns(el)).to.have.length(4);
  });

  it('closes when a link is chosen, and tells the page which', async () => {
    const el = await opened();
    let chosen: string | undefined;
    el.addEventListener('ae-sidenav-select', (event) => {
      chosen = (event as CustomEvent).detail.id;
      event.preventDefault();
    });
    const link = [...mega(el)!.querySelectorAll<HTMLElement>('.item')].find(
      (node) => node.querySelector('.label')!.textContent === 'Discounts',
    )!;
    link.click();
    await el.updateComplete;
    expect(chosen).to.equal('prices-discounts');
    expect(mega(el)).to.equal(null);
  });

  it('has one panel open at a time, whichever kind', async () => {
    const el = await opened('Catalog', { collapsed: true });
    expect(mega(el)).to.not.equal(null);
    // With icons only an item has no name to find it by: Orders is the third, Catalog the second.
    const rows = () => [...root(el).querySelectorAll<HTMLElement>('nav .item')];
    rows()[2]!.click();
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
    expect(root(el).querySelector('#flyout')).to.not.equal(null);
    rows()[1]!.click();
    await el.updateComplete;
    expect(root(el).querySelector('#flyout')).to.equal(null);
    expect(mega(el)).to.not.equal(null);
  });

  it('shows what the page puts under the columns', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${ITEMS} breakpoint="1px" no-hover>
        <a slot="flyout-footer-catalog" href="#all">Everything in the catalog</a>
      </ae-sidenav>`,
    );
    item(el, 'Catalog').click();
    await el.updateComplete;
    const slot = mega(el)!.querySelector<HTMLSlotElement>('slot[name="flyout-footer-catalog"]')!;
    expect(slot.assignedElements()[0]!.textContent).to.equal('Everything in the catalog');
  });

  it('stays open while the focus or the pointer is in what the page put under the columns', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${ITEMS} breakpoint="1px" hover-close-delay="20">
        <p slot="flyout-footer-catalog"><a href="#all">Everything in the catalog</a></p>
      </ae-sidenav>`,
    );
    item(el, 'Catalog').click();
    await el.updateComplete;
    const link = mega(el)!.querySelector<HTMLElement>('.item')!;
    const footer = el.querySelector('a')!;
    link.focus();
    footer.focus();
    await el.updateComplete;
    expect(mega(el)).to.not.equal(null);
    const move = (node: Element, type: string, to: Element | null) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerType: 'mouse',
          relatedTarget: to,
        }),
      );
    move(link, 'pointerout', footer);
    move(footer, 'pointerover', link);
    await aTimeout(60);
    expect(mega(el)).to.not.equal(null);
    // Outside both, it closes as before.
    move(footer, 'pointerout', document.body);
    await aTimeout(60);
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
  });

  it('keeps Escape to itself, also when it only empties the box', async () => {
    const el = await opened();
    let heard = 0;
    const count = () => heard++;
    document.addEventListener('keydown', count);
    await type(el, 'tax');
    press(box(el), 'Escape');
    await el.updateComplete;
    expect(box(el).value).to.equal('');
    press(box(el), 'Escape');
    document.removeEventListener('keydown', count);
    expect(heard).to.equal(0);
  });

  it('leaves the keys of a text being composed to the box', async () => {
    const el = await opened();
    await type(el, 'tax');
    box(el).focus();
    for (const key of ['ArrowDown', 'Escape']) {
      box(el).dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          composed: true,
          cancelable: true,
          isComposing: true,
        }),
      );
    }
    await el.updateComplete;
    expect(root(el).activeElement).to.equal(box(el));
    expect(box(el).value).to.equal('tax');
  });

  it('is no wider than the wider side of the window when the menu is not at its edge', async () => {
    const wrap = await fixture<HTMLElement>(
      html`<div style="padding-left: 45vw">
        <ae-sidenav .items=${ITEMS} breakpoint="1px" no-hover></ae-sidenav>
      </div>`,
    );
    const el = wrap.querySelector<AeSidenav>('ae-sidenav')!;
    await el.updateComplete;
    item(el, 'Catalog').click();
    await el.updateComplete;
    const nav = root(el).querySelector('nav')!.getBoundingClientRect();
    const panel = mega(el)!.getBoundingClientRect();
    expect(panel.width).to.be.at.most(Math.max(nav.left, window.innerWidth - nav.right));
    // Beside the menu, not over it.
    expect(panel.left >= nav.right - 1 || panel.right <= nav.left + 1).to.equal(true);
  });

  it('opens the children in place on a narrow window', async () => {
    const el = await menu({ breakpoint: '100000px', open: true });
    await el.updateComplete;
    item(el, 'Catalog').click();
    await el.updateComplete;
    expect(mega(el)).to.equal(null);
    expect(item(el, 'Catalog').getAttribute('aria-expanded')).to.equal('true');
    expect(item(el, 'Products')).to.not.equal(undefined);
  });
});
