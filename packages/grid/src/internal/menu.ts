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
  const elements: HTMLElement[] = [];
  for (const item of items) {
    if (!item) {
      if (el.lastElementChild && el.lastElementChild.getAttribute('role') !== 'separator') {
        el.appendChild(h('div', 'menu-separator', { role: 'separator', part: 'menu-separator' }));
      }
      continue;
    }
    const checkable = item.checked !== undefined;
    const element = h('div', 'menu-item', {
      role: checkable ? 'menuitemcheckbox' : 'menuitem',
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
    el.appendChild(element);
    elements.push(element);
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
    onSelect(element.getAttribute('data-id') as string);
  };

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
          if ((elements[at].textContent ?? '').toLowerCase().startsWith(needle)) {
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
  });

  return { el, focusFirst: () => focusAt(0) };
}
