import type { SidenavIcon } from './icon';

/** One entry of the menu. Plain JSON, so it can come from a file, an API or a content system. */
export interface SidenavItem {
  /** Unique in the menu. `current` names the open item by it, and `slot="icon-{id}"` its icon. */
  id: string;
  label: string;
  /** Where it leads. Without one it is a button, and `ae-sidenav-select` says when it is used. */
  href?: string;
  /** `_blank` opens the link in a new tab. */
  target?: '_blank';
  icon?: SidenavIcon;
  /** Short text after the label, such as a count. */
  badge?: string | number;
  disabled?: boolean;
  /** Neighbors with the same text stand together under it as a heading. */
  group?: string;
  /** `end` puts the item at the bottom of the menu. */
  placement?: 'start' | 'end';
}

/** Items that can be shown. Content from outside may hold anything; the rest is left out. */
export function readItems(items: unknown): SidenavItem[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.filter((item): item is SidenavItem => {
    if (typeof item !== 'object' || item === null) return false;
    const { id, label } = item as Record<string, unknown>;
    if (typeof id !== 'string' || id === '' || typeof label !== 'string' || seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
}

export interface SidenavGroup {
  heading: string;
  items: SidenavItem[];
}

/** Neighbors with the same `group`, in the order of the list. */
export function groupItems(items: SidenavItem[]): SidenavGroup[] {
  const groups: SidenavGroup[] = [];
  for (const item of items) {
    const heading = typeof item.group === 'string' ? item.group : '';
    const last = groups.at(-1);
    if (last && last.heading === heading) last.items.push(item);
    else groups.push({ heading, items: [item] });
  }
  return groups;
}
