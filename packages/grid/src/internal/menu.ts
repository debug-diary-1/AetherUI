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
  /** Aggregates slice: a checkable item that is one of a set (`menuitemradio`). */
  radio?: boolean;
  /** Aggregates slice: the item opens this submenu instead of acting. */
  submenu?: ReadonlyArray<MenuEntry>;
}

/** `null` is a separator. */
export type MenuItems = ReadonlyArray<MenuEntry | null>;

const TYPE_AHEAD_RESET = 600;

export interface Menu {
  readonly el: HTMLElement;
  focusFirst(): void;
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
  /** The items of the menu, or of one submenu, and the item that opens it. */
  interface Level {
    items: HTMLElement[];
    parent: HTMLElement | null;
  }
  const top: Level = { items: [], parent: null };
  const levelOf = new Map<HTMLElement, Level>();
  const submenuOf = new Map<HTMLElement, { el: HTMLElement; level: Level }>();

  const itemElement = (item: MenuEntry, level: Level): HTMLElement => {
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
    level.items.push(element);
    levelOf.set(element, level);
    return element;
  };

  for (const item of items) {
    if (!item) {
      if (el.lastElementChild && el.lastElementChild.getAttribute('role') !== 'separator') {
        el.appendChild(h('div', 'menu-separator', { role: 'separator', part: 'menu-separator' }));
      }
      continue;
    }
    const element = itemElement(item, top);
    el.appendChild(element);
    if (item.submenu && item.submenu.length > 0) {
      // Aggregates slice: a submenu is a menu of its own, shown under its item while open.
      element.setAttribute('aria-haspopup', 'menu');
      element.setAttribute('aria-expanded', 'false');
      element.append(h('span', 'menu-arrow', { 'aria-hidden': 'true' }));
      const level: Level = { items: [], parent: element };
      const sub = h('div', 'menu-submenu', {
        role: 'menu',
        part: 'menu-submenu',
        'aria-label': item.label,
      });
      sub.hidden = true;
      for (const entry of item.submenu.slice(0, 50)) sub.appendChild(itemElement(entry, level));
      el.appendChild(sub);
      submenuOf.set(element, { el: sub, level });
    }
  }
  if (el.lastElementChild?.getAttribute('role') === 'separator') el.lastElementChild.remove();

  const focused = () => (el.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement;
  const focusIn = (level: Level, index: number) => {
    const count = level.items.length;
    if (count) level.items[((index % count) + count) % count].focus({ preventScroll: false });
  };
  const setOpen = (parent: HTMLElement, open: boolean) => {
    const sub = submenuOf.get(parent);
    if (!sub) return;
    sub.el.hidden = !open;
    parent.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  /** Open the submenu of an item and move into it: to the checked item, else the first. */
  const enter = (parent: HTMLElement) => {
    const sub = submenuOf.get(parent);
    if (!sub || parent.getAttribute('aria-disabled') === 'true') return;
    setOpen(parent, true);
    const checked = sub.level.items.findIndex(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    focusIn(sub.level, Math.max(0, checked));
  };
  /** Close the submenu the focus is in and return to the item that opened it. */
  const leave = (level: Level) => {
    if (!level.parent) return;
    setOpen(level.parent, false);
    level.parent.focus({ preventScroll: false });
  };
  const activate = (element: HTMLElement) => {
    if (element.getAttribute('aria-disabled') === 'true') return;
    if (submenuOf.has(element)) {
      if (element.getAttribute('aria-expanded') === 'true') setOpen(element, false);
      else enter(element);
      return;
    }
    onSelect(element.getAttribute('data-id') as string);
  };

  let typed = '';
  let typedAt = 0;
  el.addEventListener('keydown', (event) => {
    const at = focused();
    const level = levelOf.get(at) ?? top;
    const elements = level.items;
    const index = elements.indexOf(at);
    const rtl = getComputedStyle(el).direction === 'rtl';
    switch (event.key) {
      case 'ArrowDown':
        focusIn(level, index + 1);
        break;
      case 'ArrowUp':
        focusIn(level, index < 0 ? -1 : index - 1);
        break;
      case 'ArrowRight':
      case 'ArrowLeft':
        // Towards the end of the line opens a submenu; towards its start leaves one.
        if ((event.key === 'ArrowRight') !== rtl) {
          if (index >= 0) enter(elements[index]);
        } else {
          leave(level);
        }
        break;
      case 'Escape':
        // In a submenu, Escape closes only the submenu; elsewhere the popup handles it.
        if (!level.parent) return;
        leave(level);
        break;
      case 'Home':
      case 'PageUp':
        focusIn(level, 0);
        break;
      case 'End':
      case 'PageDown':
        focusIn(level, -1);
        break;
      case 'Enter':
      case ' ':
        if (index >= 0) activate(elements[index]);
        break;
      case 'Tab':
        onDismiss();
        break;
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
          const next = (start + step) % elements.length;
          if ((elements[next].textContent ?? '').toLowerCase().startsWith(needle)) {
            focusIn(level, next);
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
  // Roving tabindex: the item that has focus is the one tab stop of the menu, so a menu long
  // enough to scroll is a scrollable region with keyboard access.
  let tabStop: HTMLElement | null = null;
  el.addEventListener('focusin', (event) => {
    const element = event.target as HTMLElement;
    if (!levelOf.has(element) || element === tabStop) return;
    tabStop?.setAttribute('tabindex', '-1');
    element.setAttribute('tabindex', '0');
    tabStop = element;
  });
  el.addEventListener('pointermove', (event) => {
    const element = (event.target as Element).closest<HTMLElement>('.menu-item');
    if (element && focused() !== element) element.focus({ preventScroll: true });
  });

  return { el, focusFirst: () => focusIn(top, 0) };
}
