/**
 * Column menus slice: a virtualized list of checkable options, used for the values of a set
 * filter and for the column chooser. Only the options in view exist in the DOM, so it stays
 * usable with thousands of entries. It follows the WAI-ARIA listbox pattern for multiple
 * selection: the list is one tab stop and `aria-activedescendant` names the active option.
 */
import { h } from './popup.js';

export interface CheckItem {
  label: string;
  /** Secondary text at the end of the option (for example a row count). */
  detail?: string;
  checked: boolean;
  /** Column groups slice: nesting depth, shown as indentation. */
  level?: number;
  /** Column groups slice: a heading whose members are partly checked. */
  mixed?: boolean;
}

export interface CheckList<T extends CheckItem> {
  readonly el: HTMLElement;
  /** Show these items. The list reads `checked` from them and never copies them. */
  setItems(items: readonly T[]): void;
  /** Draw again after `checked` changed. */
  refresh(): void;
}

const ROW_HEIGHT = 28;
const VISIBLE_ROWS = 8;
const OVERSCAN = 3;
let listCount = 0;

/**
 * Create the list. `onToggle` is called with the items to change and their new state; the caller
 * changes them (or refuses) and the list draws the result.
 */
export function createCheckList<T extends CheckItem>(
  label: string,
  onToggle: (items: readonly T[], checked: boolean) => void,
): CheckList<T> {
  const prefix = `ae-grid-list-${++listCount}`;
  const el = h('div', 'check-list', {
    part: 'list',
    role: 'listbox',
    'aria-multiselectable': 'true',
    'aria-label': label,
    tabindex: '0',
  });
  const sizer = h('div', 'check-list-sizer', { role: 'presentation' });
  el.appendChild(sizer);
  let items: readonly T[] = [];
  let active = 0;
  /** Rendered options by item index. */
  const rendered = new Map<number, HTMLElement>();
  const free: HTMLElement[] = [];

  const createOption = () => {
    const option = h('div', 'check-option', { part: 'list-option', role: 'option' });
    option.append(
      h('span', 'option-check', { 'aria-hidden': 'true' }),
      h('span', 'option-label'),
      h('span', 'option-detail'),
    );
    return option;
  };

  const fill = (option: HTMLElement, index: number) => {
    const item = items[index];
    option.id = `${prefix}-${index}`;
    option.style.transform = `translateY(${index * ROW_HEIGHT}px)`;
    option.setAttribute('aria-selected', item.checked ? 'true' : 'false');
    option.setAttribute('aria-posinset', String(index + 1));
    option.setAttribute('aria-setsize', String(items.length));
    option.setAttribute('data-index', String(index));
    option.classList.toggle('active', index === active);
    // Column groups slice: the column chooser shows groups as indented headings.
    const indent = item.level ? `calc(0.5rem + ${Math.min(8, item.level)}rem)` : '';
    if (option.style.paddingInlineStart !== indent) option.style.paddingInlineStart = indent;
    if (item.mixed) option.setAttribute('data-mixed', '');
    else if (option.hasAttribute('data-mixed')) option.removeAttribute('data-mixed');
    const text = option.children[1];
    const detail = option.children[2];
    if (text.textContent !== item.label) text.textContent = item.label;
    const extra = item.detail ?? '';
    if (detail.textContent !== extra) detail.textContent = extra;
  };

  const render = () => {
    const count = items.length;
    const top = el.scrollTop;
    const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(
      count - 1,
      Math.floor((top + VISIBLE_ROWS * ROW_HEIGHT) / ROW_HEIGHT) + OVERSCAN,
    );
    for (const [index, option] of rendered) {
      if (index < first || index > last) {
        rendered.delete(index);
        option.remove();
        free.push(option);
      }
    }
    for (let index = first; index <= last; index++) {
      let option = rendered.get(index);
      if (!option) {
        option = free.pop() ?? createOption();
        rendered.set(index, option);
        sizer.appendChild(option);
      }
      fill(option, index);
    }
    if (rendered.has(active)) el.setAttribute('aria-activedescendant', `${prefix}-${active}`);
    else el.removeAttribute('aria-activedescendant');
  };

  const setActive = (index: number) => {
    if (items.length === 0) return;
    active = Math.min(items.length - 1, Math.max(0, index));
    const top = active * ROW_HEIGHT;
    const height = el.clientHeight || VISIBLE_ROWS * ROW_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + height) el.scrollTop = top + ROW_HEIGHT - height;
    render();
  };

  const toggle = (list: readonly T[], checked: boolean) => {
    if (list.length === 0) return;
    onToggle(list, checked);
    render();
  };

  el.addEventListener('scroll', render, { passive: true });
  el.addEventListener('keydown', (event) => {
    const count = items.length;
    if (count === 0) return;
    switch (event.key) {
      case 'ArrowDown':
        setActive(active + 1);
        break;
      case 'ArrowUp':
        setActive(active - 1);
        break;
      case 'Home':
        setActive(0);
        break;
      case 'End':
        setActive(count - 1);
        break;
      case 'PageDown':
        setActive(active + VISIBLE_ROWS - 1);
        break;
      case 'PageUp':
        setActive(active - VISIBLE_ROWS + 1);
        break;
      case ' ':
      case 'Enter':
        setActive(active);
        toggle([items[active]], !items[active].checked);
        break;
      case 'a':
      case 'A':
        if (!event.ctrlKey && !event.metaKey) return;
        toggle(items, !items.every((item) => item.checked));
        break;
      default:
        return;
    }
    event.preventDefault();
  });
  el.addEventListener('click', (event) => {
    const option = (event.target as Element).closest<HTMLElement>('.check-option');
    if (!option) return;
    const index = Number(option.getAttribute('data-index'));
    if (!(index >= 0 && index < items.length)) return;
    active = index;
    toggle([items[index]], !items[index].checked);
  });

  return {
    el,
    setItems(next) {
      items = next;
      active = 0;
      const count = items.length;
      sizer.style.height = `${count * ROW_HEIGHT}px`;
      el.style.height = `${Math.max(1, Math.min(count, VISIBLE_ROWS)) * ROW_HEIGHT}px`;
      el.scrollTop = 0;
      render();
    },
    refresh: render,
  };
}
