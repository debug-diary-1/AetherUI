import { html, fixture, expect, oneEvent, aTimeout } from '@open-wc/testing';
import { css } from 'lit';
import { AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
import { registerSidenavFeature } from '../features.js';
import {
  getComponentStyles,
  assertNoHardcodedColors,
} from '../../test-utils/theme-test-helpers.js';

defineAeSidenav();

const HOUSE = 'M4 11l8-7 8 7v9h-5v-6H9v6H4z';
const ITEMS: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '#home', icon: HOUSE },
  { id: 'inbox', label: 'Inbox', href: '#inbox', icon: '✉', badge: 3 },
  { id: 'reports', label: 'Reports', group: 'Work' },
  { id: 'plans', label: 'Plans', group: 'Work', disabled: true },
  {
    id: 'help',
    label: 'Help',
    href: 'https://example.com/help',
    target: '_blank',
    placement: 'end',
  },
];

const parts = (el: AeSidenav, name: string) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(`[part~="${name}"]`),
];
const item = (el: AeSidenav, label: string) =>
  parts(el, 'item').find((node) => node.querySelector('.label')!.textContent === label)!;
const icon = (el: AeSidenav, label: string) => item(el, label).querySelector('.icon slot')!;
const dialog = (el: AeSidenav) => el.shadowRoot!.querySelector('dialog');
/** Keeps a followed link from leaving the test page. */
const stay = (event: Event) => event.preventDefault();

/** A breakpoint that every window is above, or below. */
const WIDE = '1px';
const NARROW = '100000px';

const menu = async (items: unknown = ITEMS, more: Partial<AeSidenav> = {}) => {
  const el = await fixture<AeSidenav>(
    html`<ae-sidenav .items=${items as SidenavItem[]} breakpoint=${WIDE}></ae-sidenav>`,
  );
  Object.assign(el, more);
  await el.updateComplete;
  return el;
};

describe('ae-sidenav', () => {
  it('registers once and takes its content as JSON in attributes', async () => {
    defineAeSidenav();
    const el = await fixture<AeSidenav>(html`
      <ae-sidenav
        label="Pages"
        current="b"
        icons='{"house": "${HOUSE}"}'
        items='[{"id":"a","label":"A page","icon":"house","href":"#a"},{"id":"b","label":"B page"}]'
      ></ae-sidenav>
    `);
    expect(customElements.get('ae-sidenav')).to.equal(el.constructor);
    expect(parts(el, 'base')[0].getAttribute('aria-label')).to.equal('Pages');
    expect(parts(el, 'item').map((node) => node.tagName)).to.deep.equal(['A', 'BUTTON']);
    expect(icon(el, 'A page').querySelector('path')!.getAttribute('d')).to.equal(HOUSE);
    expect(parts(el, 'current')).to.deep.equal([item(el, 'B page')]);
    expect(item(el, 'B page').getAttribute('aria-current')).to.equal('page');

    el.setAttribute('items', 'not json');
    await el.updateComplete;
    expect(parts(el, 'item')).to.have.length(0);
  });

  it('is accessible with names, with icons only and over the page', async () => {
    const el = await menu(ITEMS, { current: 'home' });
    await expect(el).to.be.accessible();
    el.collapsed = true;
    await el.updateComplete;
    await expect(el).to.be.accessible();
    el.breakpoint = NARROW;
    el.open = true;
    await el.updateComplete;
    await aTimeout(200);
    await expect(el).to.be.accessible();
  });

  it('shows groups, badges, disabled items and items at the end', async () => {
    const el = await menu();
    const work = el.shadowRoot!.querySelector('ul[aria-label="Work"]')!;
    expect([...work.querySelectorAll('.label')].map((node) => node.textContent)).to.deep.equal([
      'Reports',
      'Plans',
    ]);
    expect(parts(el, 'badge').map((node) => node.textContent)).to.deep.equal(['3']);
    expect((item(el, 'Plans') as HTMLButtonElement).disabled).to.equal(true);
    const help = item(el, 'Help');
    expect(help.closest('.end')).to.not.equal(null);
    expect(help.getAttribute('rel')).to.equal('noopener noreferrer');
    expect(help.getAttribute('target')).to.equal('_blank');
  });

  it('draws every kind of icon', async () => {
    const image = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E';
    const el = await menu(
      [
        { id: 'a', label: 'Lines', icon: { path: ['M0 0h1', 'M1 1h1'], viewBox: '0 0 16 16' } },
        { id: 'b', label: 'Solid', icon: { path: HOUSE, fill: true } },
        { id: 'c', label: 'Picture', icon: { src: image } },
        { id: 'd', label: 'Shape', icon: { src: image, mask: true } },
        { id: 'e', label: 'Emoji', icon: '👩‍💻' },
        { id: 'f', label: 'Named', icon: 'solid' },
        { id: 'g', label: 'unknown', icon: 'no-such-name' },
        { id: 'h', label: 'Without' },
      ],
      { icons: { solid: { path: HOUSE, fill: true }, loop: 'loop' } },
    );
    const lines = icon(el, 'Lines').querySelector('svg')!;
    expect(lines.getAttribute('viewBox')).to.equal('0 0 16 16');
    expect(lines.querySelectorAll('path')).to.have.length(2);
    expect(getComputedStyle(lines).fill).to.equal('none');
    expect(icon(el, 'Solid').querySelector('.filled')).to.not.equal(null);
    expect(icon(el, 'Picture').querySelector('img')!.alt).to.equal('');
    const mask = icon(el, 'Shape').querySelector<HTMLElement>('.mask')!;
    expect(getComputedStyle(mask).maskImage).to.contain('data:image/svg+xml');
    expect(icon(el, 'Emoji').textContent!.trim()).to.equal('👩‍💻');
    expect(icon(el, 'Named').querySelector('.filled')).to.not.equal(null);
    expect(icon(el, 'unknown').textContent!.trim()).to.equal('U');
    expect(icon(el, 'Without').textContent!.trim()).to.equal('W');
  });

  it('takes any element as an icon through a slot', async () => {
    const el = await fixture<AeSidenav>(html`
      <ae-sidenav .items=${ITEMS}><i slot="icon-home" class="fa fa-home"></i></ae-sidenav>
    `);
    const slot = icon(el, 'Home') as HTMLSlotElement;
    expect(slot.assignedElements()).to.deep.equal([el.querySelector('i')]);
  });

  it('does not trust its content', async () => {
    const el = await menu([
      { id: 'a', label: '<img src=x onerror=alert(1)>', href: 'javascript:alert(1)' },
      { id: 'b', label: 'Tabs', href: ' java\tscript:alert(1)' },
      { id: 'c', label: 'Data', href: 'data:text/html,x' },
      { id: 'd', label: 'Image', icon: { src: 'javascript:alert(1)' } },
      {
        id: 'e',
        label: 'Style',
        icon: { src: 'https://example.com/a.svg"); color: red; x: url("', mask: true },
      },
      { id: 'a', label: 'Same id' },
      { id: 7, label: 'Number' },
      { label: 'No id' },
      null,
      'text',
    ]);
    expect(parts(el, 'label').map((node) => node.textContent)).to.deep.equal([
      '<img src=x onerror=alert(1)>',
      'Tabs',
      'Data',
      'Image',
      'Style',
    ]);
    expect(el.shadowRoot!.querySelectorAll('a, img')).to.have.length(0);
    expect((item(el, 'Data') as HTMLButtonElement).disabled).to.equal(true);
    const mask = icon(el, 'Style').querySelector<HTMLElement>('.mask')!;
    expect(mask.style.color).to.equal('');
  });

  it('shows the names or icons only, with the sizes the page sets', async () => {
    const el = await menu();
    el.style.setProperty('--ae-sidenav-width', '300px');
    el.style.setProperty('--ae-sidenav-width-collapsed', '50px');
    el.style.setProperty('--ae-sidenav-icon-size', '30px');
    expect(el.expanded).to.equal(true);
    expect(parts(el, 'base')[0].offsetWidth).to.equal(300);
    expect(parts(el, 'icon')[0].offsetWidth).to.equal(30);
    expect(item(el, 'Home').hasAttribute('title')).to.equal(false);

    setTimeout(() => el.toggle());
    const event = await oneEvent(el, 'ae-sidenav-toggle');
    expect(event.detail).to.deep.equal({ expanded: false, overlay: false, peek: false });
    expect(event.bubbles && event.composed).to.equal(true);
    expect(el.hasAttribute('collapsed')).to.equal(true);
    expect(parts(el, 'base')[0].offsetWidth).to.equal(50);
    // The name leaves the screen, and stays as the accessible name and as a tooltip.
    expect(item(el, 'Home').querySelector<HTMLElement>('.label')!.offsetWidth).to.equal(1);
    expect(item(el, 'Home').title).to.equal('Home');
  });

  it('reports a chosen item, and a canceled event does not follow the link', async () => {
    const el = await menu();
    const seen: unknown[] = [];
    el.addEventListener('ae-sidenav-select', (event) => {
      seen.push((event as CustomEvent).detail);
      event.preventDefault();
    });
    const before = window.location.href;
    item(el, 'Home').click();
    item(el, 'Reports').click();
    item(el, 'Plans').click(); // disabled
    expect(seen).to.deep.equal([
      { id: 'home', item: ITEMS[0] },
      { id: 'reports', item: ITEMS[2] },
    ]);
    expect(window.location.href).to.equal(before);
    // With a modifier key the browser opens another tab: nothing is chosen here.
    el.addEventListener('click', stay);
    item(el, 'Home').dispatchEvent(
      new MouseEvent('click', { ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
    );
    expect(seen).to.have.length(2);
  });

  it('is a dialog on a narrow window, which returns the focus', async () => {
    const page = await fixture<HTMLElement>(html`
      <div>
        <button>Menu</button>
        <ae-sidenav .items=${ITEMS} breakpoint=${NARROW}></ae-sidenav>
      </div>
    `);
    const button = page.querySelector('button')!;
    const el = page.querySelector<AeSidenav>('ae-sidenav')!;
    await el.updateComplete;
    expect(el.overlay && el.hasAttribute('overlay')).to.equal(true);
    expect(dialog(el)!.open).to.equal(false);
    expect(el.expanded).to.equal(false);

    const states: boolean[] = [];
    el.addEventListener('ae-sidenav-toggle', (event) =>
      states.push((event as CustomEvent).detail.expanded),
    );
    button.addEventListener('click', () => el.toggle());
    button.focus();
    button.click();
    await el.updateComplete;
    expect(dialog(el)!.open).to.equal(true);
    expect(el.shadowRoot!.activeElement).to.equal(item(el, 'Home'));
    // What the browser does on Escape. Keeping the focus inside is the browser's part too.
    dialog(el)!.close();
    await oneEvent(dialog(el)!, 'close');
    await el.updateComplete;
    expect(el.open).to.equal(false);
    expect(document.activeElement).to.equal(button);

    // A click beside the panel, and a chosen item, close it as well.
    button.click();
    await el.updateComplete;
    dialog(el)!.click();
    await el.updateComplete;
    expect(dialog(el)!.open).to.equal(false);
    button.click();
    await el.updateComplete;
    item(el, 'Reports').click();
    await el.updateComplete;
    expect(dialog(el)!.open).to.equal(false);
    expect(states).to.deep.equal([true, false, true, false, true, false]);
  });

  it('follows the breakpoint', async () => {
    const el = await menu();
    expect(dialog(el)).to.equal(null);
    setTimeout(() => (el.breakpoint = NARROW));
    const event = await oneEvent(el, 'ae-sidenav-toggle');
    expect(event.detail).to.deep.equal({ expanded: false, overlay: true, peek: false });
    expect(dialog(el)).to.not.equal(null);
    el.breakpoint = WIDE;
    await el.updateComplete;
    expect(dialog(el)).to.equal(null);
    el.breakpoint = '';
    await el.updateComplete;
    expect(el.overlay).to.equal(false);
  });

  it('keeps no listener after it is removed and works again when it is put back', async () => {
    const el = await menu();
    const parent = el.parentElement!;
    el.remove();
    el.breakpoint = NARROW;
    expect(el.overlay).to.equal(false);
    parent.append(el);
    await el.updateComplete;
    expect(dialog(el)).to.not.equal(null);
  });

  it('has no fixed colors', async () => {
    assertNoHardcodedColors(getComponentStyles(await menu()), { componentName: 'ae-sidenav' });
  });
});

const TREE: SidenavItem[] = [
  { id: 'home', label: 'Home', href: '#home' },
  {
    id: 'orders',
    label: 'Orders',
    children: [
      { id: 'all', label: 'All orders', href: '#all' },
      {
        id: 'returns',
        label: 'Returns',
        href: '#returns',
        children: [
          { id: 'open', label: 'Open returns', href: '#open' },
          {
            id: 'closed',
            label: 'Closed returns',
            children: [{ id: 'deep', label: 'Too deep' }],
          },
        ],
      },
    ],
  },
  { id: 'reports', label: 'Reports', children: [{ id: 'sales', label: 'Sales', href: '#sales' }] },
  { id: 'apps', label: 'Apps', defaultExpanded: true, children: [{ id: 'store', label: 'Store' }] },
];

const labels = (el: AeSidenav) =>
  parts(el, 'item').map((node) => node.querySelector('.label')!.textContent);
const press = (node: Element, key: string) =>
  node.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
  );
const focused = (el: AeSidenav) =>
  el.shadowRoot!.activeElement?.querySelector('.label')?.textContent;

describe('ae-sidenav with items inside items', () => {
  it('opens and closes an item in place and says so', async () => {
    const el = await menu(TREE);
    expect(labels(el)).to.deep.equal(['Home', 'Orders', 'Reports', 'Apps', 'Store']);
    const orders = item(el, 'Orders');
    expect(orders.tagName).to.equal('BUTTON');
    expect(orders.getAttribute('aria-expanded')).to.equal('false');
    setTimeout(() => orders.click());
    const event = await oneEvent(el, 'ae-sidenav-expand');
    expect(event.detail).to.deep.equal({
      id: 'orders',
      expanded: true,
      expandedIds: ['apps', 'orders'],
    });
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['apps', 'orders']);
    expect(labels(el)).to.include.members(['All orders', 'Returns']);
    const list = el.shadowRoot!.getElementById(item(el, 'Orders').getAttribute('aria-controls')!);
    expect(list!.getAttribute('aria-label')).to.equal('Orders');
    await expect(el).to.be.accessible();
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(labels(el)).not.to.include('All orders');
    // Opening and closing is not choosing: nothing is selected.
    let chosen = 0;
    el.addEventListener('ae-sidenav-select', () => chosen++);
    item(el, 'Orders').click();
    expect(chosen).to.equal(0);
  });

  it('gives an item that is a link a button of its own for its children', async () => {
    const el = await menu(TREE, { expandedIds: ['orders'] });
    const returns = item(el, 'Returns');
    expect(returns.tagName).to.equal('A');
    const toggle = returns.parentElement!.querySelector<HTMLElement>('[part="toggle"]')!;
    expect(toggle.getAttribute('aria-label')).to.equal('Returns');
    expect(toggle.getAttribute('aria-expanded')).to.equal('false');
    toggle.click();
    await el.updateComplete;
    expect(labels(el)).to.include('Open returns');
    await expect(el).to.be.accessible();
  });

  it('leaves out what is below the third level, and an id used twice', async () => {
    const warnings: unknown[] = [];
    const warn = console.warn;
    console.warn = (...told: unknown[]) => warnings.push(told);
    try {
      const el = await menu(
        [...TREE, { id: 'more', label: 'More', children: [{ id: 'home', label: 'Again' }] }],
        { expandedIds: ['orders', 'returns', 'closed', 'more'] },
      );
      expect(labels(el)).to.include('Closed returns');
      expect(labels(el)).not.to.include('Too deep');
      expect(labels(el)).not.to.include('Again');
      expect(item(el, 'Closed returns').hasAttribute('aria-expanded')).to.equal(false);
      expect(warnings).to.have.length(1);
    } finally {
      console.warn = warn;
    }
  });

  it('opens what is above the current item, and marks a closed item that holds it', async () => {
    const el = await menu(TREE, { current: 'open' });
    expect(el.expandedIds).to.include.members(['orders', 'returns']);
    expect(item(el, 'Open returns').getAttribute('aria-current')).to.equal('page');
    el.expandedIds = [];
    await el.updateComplete;
    expect(item(el, 'Orders').getAttribute('part')).to.equal('item within');
    expect(item(el, 'Orders').hasAttribute('aria-current')).to.equal(false);
  });

  it('opens one item of a level at a time with single-expand, and can be refused', async () => {
    const el = await menu(TREE, { singleExpand: true });
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['orders']);
    item(el, 'Reports').click();
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['reports']);
    el.addEventListener('ae-sidenav-expand', (event) => event.preventDefault());
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['reports']);
  });

  it('shows the names again when an item with children is used with icons only', async () => {
    const el = await menu(TREE, { collapsed: true });
    expect(labels(el)).to.deep.equal(['Home', 'Orders', 'Reports', 'Apps']);
    item(el, 'Orders').click();
    await el.updateComplete;
    expect(el.collapsed).to.equal(false);
    expect(labels(el)).to.include('All orders');
    expect(focused(el)).to.equal('Orders');
  });

  it('moves with the arrow keys, Home, End and letters', async () => {
    const el = await menu(TREE, { expandedIds: [] });
    item(el, 'Home').focus();
    press(item(el, 'Home'), 'ArrowDown');
    expect(focused(el)).to.equal('Orders');
    press(item(el, 'Orders'), 'ArrowRight');
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['orders']);
    press(item(el, 'Orders'), 'ArrowRight');
    expect(focused(el)).to.equal('All orders');
    press(item(el, 'All orders'), 'ArrowLeft');
    expect(focused(el)).to.equal('Orders');
    press(item(el, 'Orders'), 'ArrowLeft');
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal([]);
    press(item(el, 'Orders'), 'End');
    expect(focused(el)).to.equal('Apps');
    press(item(el, 'Apps'), 'Home');
    expect(focused(el)).to.equal('Home');
    press(item(el, 'Home'), 'r');
    expect(focused(el)).to.equal('Reports');
    press(item(el, 'Reports'), 'ArrowUp');
    expect(focused(el)).to.equal('Orders');
    // A key with a modifier is the browser's.
    item(el, 'Orders').dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        ctrlKey: true,
        bubbles: true,
        composed: true,
      }),
    );
    expect(focused(el)).to.equal('Orders');
  });

  it('turns the arrow keys around from right to left', async () => {
    const el = await menu(TREE, { expandedIds: [] });
    el.dir = 'rtl';
    await el.updateComplete;
    item(el, 'Orders').focus();
    press(item(el, 'Orders'), 'ArrowLeft');
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['orders']);
    press(item(el, 'Orders'), 'ArrowRight');
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal([]);
  });

  it('opens an item once that asks for it, and takes the list as an attribute', async () => {
    const el = await menu(TREE);
    expect(el.expandedIds).to.deep.equal(['apps']);
    el.expandedIds = [];
    el.items = [...TREE];
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal([]);
    el.setAttribute('expanded-ids', '["reports"]');
    await el.updateComplete;
    expect(labels(el)).to.include('Sales');
  });
});

describe('ae-sidenav features', () => {
  it('has none of its own, and takes one that is loaded later', async () => {
    expect(AeSidenav.features).to.deep.equal([]);
    const el = await menu();
    const connected: string[] = [];
    registerSidenavFeature({
      name: 'test-feature',
      styles: css`
        .item {
          outline-offset: 7px;
        }
      `,
      controller: (host) => ({
        hostConnected: () => connected.push(`connected ${host.localName}`),
        hostUpdated: () => connected.push('updated'),
      }),
    });
    // Registering a name again keeps the first.
    registerSidenavFeature({ name: 'test-feature' });
    expect(AeSidenav.features).to.deep.equal(['test-feature']);
    await el.updateComplete;
    expect(connected).to.include('connected ae-sidenav');
    expect(connected).to.include('updated');
    expect(getComputedStyle(item(el, 'Home')).outlineOffset).to.equal('7px');
    // A menu made afterwards has it from the start, and the base rules still come first.
    const later = await menu();
    expect(getComputedStyle(item(later, 'Home')).outlineOffset).to.equal('7px');
    expect(getComputedStyle(item(later, 'Home')).display).to.equal('flex');
  });
});

describe('ae-sidenav, what a review found', () => {
  const rowOf = (el: AeSidenav, id: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`nav .item[data-id="${id}"]`)!;

  it('draws entries whose children are not a list of entries, and uses them as entries', async () => {
    const items = [
      { id: 'a', label: 'A', children: 5 },
      { id: 'b', label: 'B', children: null },
      { id: 'c', label: 'C', children: [] },
      { id: 'd', label: 'D', children: [{ nothing: true }] },
    ] as unknown as SidenavItem[];
    const el = await fixture<AeSidenav>(html`<ae-sidenav .items=${items}></ae-sidenav>`);
    expect(el.shadowRoot!.querySelectorAll('nav .item').length).to.equal(4);
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(rowOf(el, id).hasAttribute('aria-expanded')).to.equal(false);
    }
    setTimeout(() => rowOf(el, 'c').click());
    const event = await oneEvent(el, 'ae-sidenav-select');
    // The page gets its own entry back.
    expect(event.detail.item).to.equal(items[2]);
  });

  it('keeps one item open per level when the open page is in another one', async () => {
    const items: SidenavItem[] = [
      { id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1' }] },
      { id: 'b', label: 'B', children: [{ id: 'b1', label: 'B1' }] },
    ];
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${items} single-expand .expandedIds=${['a']}></ae-sidenav>`,
    );
    el.current = 'b1';
    await el.updateComplete;
    expect(el.expandedIds).to.deep.equal(['b']);
  });

  it('takes a feature that was loaded while the menu was not in a page', async () => {
    const el = document.createElement('ae-sidenav') as AeSidenav;
    let made = 0;
    registerSidenavFeature({ name: 'late-feature', controller: () => (made++, {}) });
    expect(made).to.equal(0);
    document.body.append(el);
    await el.updateComplete;
    expect(made).to.equal(1);
    // Once: taking it again does nothing.
    el.remove();
    document.body.append(el);
    expect(made).to.equal(1);
    el.remove();
  });

  it('opens the children of a link with icons only, and follows it once the names are back', async () => {
    const items: SidenavItem[] = [
      { id: 'r', label: 'Reports', href: '#r', children: [{ id: 's', label: 'Sales' }] },
    ];
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${items} breakpoint="1px" collapsed></ae-sidenav>`,
    );
    expect(rowOf(el, 'r').getAttribute('aria-expanded')).to.equal('false');
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    rowOf(el, 'r').dispatchEvent(click);
    expect(click.defaultPrevented).to.equal(true);
    await el.updateComplete;
    expect(el.collapsed).to.equal(false);
    expect(el.expandedIds).to.deep.equal(['r']);
    expect(rowOf(el, 's')).not.to.equal(null);
    // With names it is a link again, with a button for its children beside it.
    expect(rowOf(el, 'r').hasAttribute('aria-expanded')).to.equal(false);
    expect(rowOf(el, 'r').parentElement!.querySelector('[part="toggle"]')).not.to.equal(null);
    await expect(el).to.be.accessible();
  });

  it('closes the panel over the page when the window becomes wide', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${ITEMS} breakpoint="100000px"></ae-sidenav>`,
    );
    el.open = true;
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector('dialog')!;
    expect(dialog.open).to.equal(true);
    // The browser sends `close` in a task of its own, which a busy machine may run late.
    const closed = new Promise((done) => dialog.addEventListener('close', done, { once: true }));
    el.breakpoint = '1px';
    await el.updateComplete;
    await closed;
    expect(el.open).to.equal(false);
    expect(el.shadowRoot!.querySelector('dialog')).to.equal(null);
  });
});

describe('ae-sidenav layout', () => {
  const many = Array.from({ length: 40 }, (_, index) => ({
    id: `i${index}`,
    label: `Item ${index}`,
  }));
  const nav = (el: AeSidenav) => el.shadowRoot!.querySelector<HTMLElement>('nav')!;
  const rowOf = (el: AeSidenav, id: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`.item[data-id="${id}"]`)!;

  it('draws its line toward the page at either edge', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav
        .items=${many}
        breakpoint="1px"
        style="--ae-sidenav-border: 2px solid"
      ></ae-sidenav>`,
    );
    expect(el.getAttribute('side')).to.equal('start');
    expect(getComputedStyle(nav(el)).borderRightWidth).to.equal('2px');
    expect(getComputedStyle(nav(el)).borderLeftWidth).to.equal('0px');
    el.side = 'end';
    await el.updateComplete;
    expect(getComputedStyle(nav(el)).borderRightWidth).to.equal('0px');
    expect(getComputedStyle(nav(el)).borderLeftWidth).to.equal('2px');
    el.dir = 'rtl';
    await el.updateComplete;
    expect(getComputedStyle(nav(el)).borderRightWidth).to.equal('2px');
  });

  it('opens over the page from the edge it is at', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${many} breakpoint="100000px" side="end"></ae-sidenav>`,
    );
    el.open = true;
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector('dialog')!;
    // It slides in from that edge: measured once it has arrived.
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
    const box = dialog.getBoundingClientRect();
    expect(Math.round(box.right)).to.equal(document.documentElement.clientWidth);
    expect(box.left).to.be.above(0);
    el.open = false;
    await el.updateComplete;
  });

  it('has lower items with density compact, and a page can still set the height', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${many} breakpoint="1px"></ae-sidenav>`,
    );
    const comfortable = rowOf(el, 'i0').getBoundingClientRect().height;
    el.density = 'compact';
    await el.updateComplete;
    const compact = rowOf(el, 'i0').getBoundingClientRect().height;
    expect(compact).to.be.below(comfortable);
    el.style.setProperty('--ae-sidenav-item-height-compact', '20px');
    expect(rowOf(el, 'i0').getBoundingClientRect().height).to.be.below(compact);
  });

  it('stands free of the edge as floating, but not as a panel over the page', async () => {
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav
        .items=${many}
        breakpoint="1px"
        variant="floating"
        style="height: 300px"
      ></ae-sidenav>`,
    );
    const outer = el.getBoundingClientRect();
    const inner = nav(el).getBoundingClientRect();
    expect(inner.left - outer.left).to.be.above(4);
    expect(inner.top - outer.top).to.be.above(4);
    expect(getComputedStyle(nav(el)).borderTopLeftRadius).not.to.equal('0px');
    el.breakpoint = '100000px';
    await el.updateComplete;
    await el.updateComplete;
    expect(getComputedStyle(el).paddingLeft).to.equal('0px');
  });

  it('cuts a long name on one line, or lets it take two with wrap-labels', async () => {
    const long = [
      { id: 'a', label: 'A name that is much too long for the width of the menu, by far' },
    ];
    const el = await fixture<AeSidenav>(
      html`<ae-sidenav .items=${long} breakpoint="1px"></ae-sidenav>`,
    );
    const label = rowOf(el, 'a').querySelector<HTMLElement>('.label')!;
    const one = label.getBoundingClientRect().height;
    expect(label.scrollWidth).to.be.above(label.clientWidth);
    el.wrapLabels = true;
    await el.updateComplete;
    const two = label.getBoundingClientRect().height;
    expect(two).to.be.above(one * 1.5);
    expect(two).to.be.below(one * 2.5);
  });

  it('shows a count above 99 as 99+, and a text as it is', async () => {
    const items = [
      { id: 'a', label: 'A', badge: 120 },
      { id: 'b', label: 'B', badge: 99 },
      { id: 'c', label: 'C', badge: '120' },
    ];
    const el = await fixture<AeSidenav>(html`<ae-sidenav .items=${items}></ae-sidenav>`);
    const badges = [...el.shadowRoot!.querySelectorAll('.badge')].map((node) => node.textContent);
    expect(badges).to.deep.equal(['99+', '99', '120']);
  });

  it('scrolls the menu, and not the page, to the open item', async () => {
    const page = await fixture<HTMLElement>(html`
      <div style="height: 3000px">
        <ae-sidenav
          .items=${many}
          breakpoint="1px"
          current="i35"
          style="height: 200px"
        ></ae-sidenav>
      </div>
    `);
    const el = page.querySelector<AeSidenav>('ae-sidenav')!;
    await el.updateComplete;
    const inView = (id: string) => {
      const row = rowOf(el, id).getBoundingClientRect();
      const view = nav(el).getBoundingClientRect();
      return row.top >= view.top - 1 && row.bottom <= view.bottom + 1;
    };
    expect(inView('i35')).to.equal(true);
    expect(window.scrollY).to.equal(0);
    el.current = 'i2';
    await el.updateComplete;
    expect(inView('i2')).to.equal(true);
    expect(window.scrollY).to.equal(0);
  });

  describe('with 500 items', () => {
    // 25 sections of 19 items each, all open: 500 rows on the page.
    const sections: SidenavItem[] = Array.from({ length: 25 }, (_, section) => ({
      id: `s${section}`,
      label: `Section ${section}`,
      children: Array.from({ length: 19 }, (_, index) => ({
        id: `s${section}-${index}`,
        label: `Page ${section}.${index}`,
        href: `#s${section}-${index}`,
      })),
    }));

    it('shows them all, in one frame of work', async () => {
      const el = document.createElement('ae-sidenav') as AeSidenav;
      el.breakpoint = '1px';
      el.items = sections;
      el.expandedIds = sections.map((section) => section.id);
      // The best of five runs: one slow run on a busy machine says nothing about the element.
      let best = Infinity;
      for (let run = 0; run < 5; run += 1) {
        const started = performance.now();
        document.body.append(el);
        await el.updateComplete;
        void el.offsetHeight;
        best = Math.min(best, performance.now() - started);
        if (run < 4) el.remove();
      }
      expect(el.shadowRoot!.querySelectorAll('nav .item').length).to.equal(500);
      console.log(`[sidenav perf] first render of 500 items: ${best.toFixed(1)} ms`);
      expect(best).to.be.below(50);
      el.remove();
    });

    it('moves through them with the keyboard and marks the open page', async () => {
      const el = await fixture<AeSidenav>(
        html`<ae-sidenav
          .items=${sections}
          .expandedIds=${['s24']}
          current="s24-18"
          breakpoint="1px"
        ></ae-sidenav>`,
      );
      const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>('nav .item')];
      expect(rows().length).to.equal(25 + 19);
      rows()[0]!.focus();
      rows()[0]!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'End',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await el.updateComplete;
      const last = el.shadowRoot!.activeElement as HTMLElement;
      expect(last.dataset.id).to.equal('s24-18');
      expect(last.getAttribute('aria-current')).to.equal('page');
    });
  });
});
