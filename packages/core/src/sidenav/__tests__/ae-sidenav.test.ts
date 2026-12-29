import { html, fixture, expect, oneEvent, aTimeout } from '@open-wc/testing';
import { type AeSidenav, type SidenavItem, defineAeSidenav } from '../index.js';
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
    expect(event.detail).to.deep.equal({ expanded: false, overlay: false });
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
    expect(event.detail).to.deep.equal({ expanded: false, overlay: true });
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
