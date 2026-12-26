/**
 * Column menus slice: the items of a menu, following the WAI-ARIA menu pattern. The container
 * with `role="menu"` is the popup itself (see popup.ts); this module fills it and handles keys.
 */
import { h } from './popup.js';

export interface MenuEntry {
  id: string;
  label: string;
  /** A checkable item (`menuitemcheckbox`) with this state. */
  checked?: boolean;
  disabled?: boolean;
  /** The item opens a dialog instead of acting at once. */
  opensDialog?: boolean;
  /** A checkable item that is one of a set (`menuitemradio`), as in the Aggregate submenu. */
  radio?: boolean;
  /**
   * The item opens a submenu with these items instead of acting (ArrowRight, Enter, hover). The
   * one way to nest menus: the column menu's Aggregate chooser and the cell context menu use it.
   */
  items?: MenuItems;
  /** A named icon: the item gets a `menu-icon menu-icon-<name>` part in front of its label. */
  icon?: string;
  /**
   * Components slice: called with the item's element once it is built, to put content of the
   * page next to the label. Returns what to call when the menu is taken away, or null.
   */
  fill?(item: HTMLElement): (() => void) | null;
}

/** `null` is a separator. */
export type MenuItems = ReadonlyArray<MenuEntry | null>;

const TYPE_AHEAD_RESET = 600;

export interface Menu {
  readonly el: HTMLElement;
  focusFirst(): void;
  /** Components slice: the menu is taken away; what `MenuEntry.fill` returned is called. */
  release(): void;
}

// ---- context menu slice: submenus

const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

/** Place an open submenu beside its item: at the inline end, or the start when that does not fit. */
function placeSubmenu(sub: HTMLElement, item: HTMLElement): void {
  const rtl = getComputedStyle(item).direction === 'rtl';
  const anchor = item.getBoundingClientRect();
  const view = document.documentElement;
  const margin = 8;
  sub.style.maxHeight = `${Math.max(120, view.clientHeight - 2 * margin)}px`;
  const width = sub.offsetWidth;
  const height = sub.offsetHeight;
  const after = anchor.right - 2;
  const before = anchor.left + 2 - width;
  let left = rtl ? before : after;
  if (!rtl && left + width > view.clientWidth - margin && before >= margin) left = before;
  if (rtl && left < margin && after + width <= view.clientWidth - margin) left = after;
  left = Math.max(margin, Math.min(left, view.clientWidth - margin - width));
  const top = Math.max(margin, Math.min(anchor.top - 4, view.clientHeight - margin - height));
  sub.style.left = `${Math.round(left)}px`;
  sub.style.top = `${Math.round(top)}px`;
}

/**
 * Build the items of a menu. `onSelect` receives the id of an activated item; `onDismiss` is
 * called for Tab, which leaves a menu.
 */
export function buildMenu(
  items: MenuItems,
  onSelect: (id: string) => void,
  onDismiss: () => void,
): Menu {
  const el = h('div', 'menu-items', { role: 'presentation' });
  const elements: HTMLElement[] = [];
  // Context menu slice: the open submenu, if any, and how to open the one of an item.
  let openSub: { item: HTMLElement; el: HTMLElement; menu: Menu } | null = null;
  const subs = new Map<HTMLElement, MenuItems>();
  /** Components slice: what the filled items of this menu want called when it goes. */
  const releases: Array<() => void> = [];
  const closeSub = (focusItem: boolean) => {
    const sub = openSub;
    if (!sub) return;
    openSub = null;
    sub.menu.release();
    sub.el.remove();
    sub.item.setAttribute('aria-expanded', 'false');
    if (focusItem) sub.item.focus({ preventScroll: true });
  };
  const openSubmenu = (item: HTMLElement, focusFirst: boolean) => {
    const entries = subs.get(item);
    if (!entries || item.getAttribute('aria-disabled') === 'true') return;
    if (openSub && openSub.item === item) {
      if (focusFirst) openSub.menu.focusFirst();
      return;
    }
    closeSub(false);
    const inner = buildMenu(entries, onSelect, onDismiss);
    const sub = h('div', 'popup submenu', {
      part: 'popup menu submenu',
      role: 'menu',
      'aria-label': item.querySelector('.menu-label')?.textContent ?? '',
    });
    if (topLayer) sub.setAttribute('popover', 'manual');
    sub.appendChild(inner.el);
    // Keys of the submenu are its own: the menu above must not move its focus because of them.
    sub.addEventListener('keydown', (event) => {
      event.stopPropagation();
      const back = getComputedStyle(sub).direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
      if (event.key === 'Escape' || event.key === back) {
        event.preventDefault();
        closeSub(true);
      }
    });
    for (const type of ['click', 'pointermove']) {
      sub.addEventListener(type, (event) => event.stopPropagation());
    }
    // A sibling of its item, so it stays inside the popup (focus and presses there are inside).
    item.after(sub);
    if (topLayer) {
      try {
        sub.showPopover();
      } catch {
        // Not connected: the fixed position still applies.
      }
    }
    item.setAttribute('aria-expanded', 'true');
    openSub = { item, el: sub, menu: inner };
    placeSubmenu(sub, item);
    if (focusFirst) inner.focusFirst();
  };
  for (const item of items) {
    if (!item) {
      if (el.lastElementChild && el.lastElementChild.getAttribute('role') !== 'separator') {
        el.appendChild(h('div', 'menu-separator', { role: 'separator', part: 'menu-separator' }));
      }
      continue;
    }
    const checkable = item.checked !== undefined;
    const element = h('div', 'menu-item', {
      role: checkable ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem',
      part: 'menu-item',
      tabindex: '-1',
      'data-id': item.id,
    });
    if (checkable) element.setAttribute('aria-checked', item.checked ? 'true' : 'false');
    if (item.disabled) element.setAttribute('aria-disabled', 'true');
    if (item.opensDialog) element.setAttribute('aria-haspopup', 'dialog');
    element.append(
      h('span', 'menu-check', { 'aria-hidden': 'true' }),
      h('span', 'menu-label', undefined, item.label),
    );
    // Context menu slice: icon, submenu arrow.
    if (item.icon && /^[a-z][a-z0-9-]{0,31}$/.test(item.icon)) {
      element.insertBefore(
        h('span', 'menu-icon', {
          part: `menu-icon menu-icon-${item.icon}`,
          'data-icon': item.icon,
          'aria-hidden': 'true',
        }),
        element.lastElementChild,
      );
    }
    if (item.items) {
      element.setAttribute('aria-haspopup', 'menu');
      element.setAttribute('aria-expanded', 'false');
      element.appendChild(h('span', 'menu-arrow', { 'aria-hidden': 'true' }));
      subs.set(element, item.items);
    }
    el.appendChild(element);
    elements.push(element);
    // Components slice.
    const release = item.fill?.(element);
    if (release) releases.push(release);
  }
  if (el.lastElementChild?.getAttribute('role') === 'separator') el.lastElementChild.remove();

  const focusAt = (index: number) => {
    const count = elements.length;
    if (count) elements[((index % count) + count) % count].focus({ preventScroll: false });
  };
  const current = () =>
    elements.indexOf((el.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement);
  const activate = (element: HTMLElement) => {
    if (element.getAttribute('aria-disabled') === 'true') return;
    if (subs.has(element)) {
      openSubmenu(element, true);
      return;
    }
    onSelect(element.getAttribute('data-id') as string);
  };
  // Focus on another item of this menu closes the submenu that was open. The focused item is the
  // one tab stop of the menu (a menu taller than the window scrolls, and is then reachable).
  let tabStop: HTMLElement | null = null;
  el.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement;
    if (!elements.includes(target)) return;
    if (openSub && target !== openSub.item) closeSub(false);
    if (tabStop !== target) {
      if (tabStop) tabStop.tabIndex = -1;
      target.tabIndex = 0;
      tabStop = target;
    }
  });

  let typed = '';
  let typedAt = 0;
  el.addEventListener('keydown', (event) => {
    const index = current();
    switch (event.key) {
      case 'ArrowDown':
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        focusAt(index < 0 ? -1 : index - 1);
        break;
      case 'Home':
      case 'PageUp':
        focusAt(0);
        break;
      case 'End':
      case 'PageDown':
        focusAt(-1);
        break;
      case 'Enter':
      case ' ':
        if (index >= 0) activate(elements[index]);
        break;
      case 'Tab':
        onDismiss();
        break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        // Context menu slice: the arrow towards the inline end opens a submenu.
        const forward = getComputedStyle(el).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
        if (event.key !== forward || index < 0 || !subs.has(elements[index])) return;
        openSubmenu(elements[index], true);
        break;
      }
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        // Type-ahead: a repeated letter cycles through the items starting with it; several
        // letters typed quickly match a longer prefix.
        const now = event.timeStamp;
        const key = event.key.toLowerCase();
        typed = now - typedAt > TYPE_AHEAD_RESET ? key : typed + key;
        typedAt = now;
        const single = typed.split('').every((char) => char === typed[0]);
        const needle = single ? typed[0] : typed;
        const start = single ? index + 1 : Math.max(index, 0);
        for (let step = 0; step < elements.length; step++) {
          const at = (start + step) % elements.length;
          const label = elements[at].querySelector('.menu-label')?.textContent ?? '';
          if (label.toLowerCase().startsWith(needle)) {
            focusAt(at);
            break;
          }
        }
      }
    }
    event.preventDefault();
  });
  el.addEventListener('click', (event) => {
    const element = (event.target as Element).closest<HTMLElement>('.menu-item');
    if (element) activate(element);
  });
  el.addEventListener('pointermove', (event) => {
    const element = (event.target as Element).closest<HTMLElement>('.menu-item');
    if (element && elements[current()] !== element) element.focus({ preventScroll: true });
    // Context menu slice: resting on an item with a submenu opens it.
    if (element && subs.has(element)) openSubmenu(element, false);
  });

  // A set of choices is entered on the one in effect; any other menu on its first item.
  const start = () =>
    Math.max(
      0,
      elements.findIndex(
        (element) =>
          element.getAttribute('role') === 'menuitemradio' &&
          element.getAttribute('aria-checked') === 'true',
      ),
    );
  return {
    el,
    focusFirst: () => focusAt(start()),
    release() {
      closeSub(false);
      for (const release of releases.splice(0)) release();
    },
  };
}
