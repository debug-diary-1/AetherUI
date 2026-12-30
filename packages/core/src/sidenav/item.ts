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
  /**
   * Entries below this one, at most three levels in all. `group` and `placement` are read on
   * the first level only.
   */
  children?: SidenavItem[];
  /** Shows the children when the item first appears. */
  defaultExpanded?: boolean;
  /**
   * Where the children of an item of the first level are shown: below it, or in a panel beside
   * it. A panel needs the flyout feature (`@aetherui-kit/core/sidenav/flyout`). `mega` is a wide
   * panel with a column for each child that has children; it needs
   * `@aetherui-kit/core/sidenav/mega`. With the flyout feature alone it is an ordinary panel.
   */
  display?: 'inline' | 'flyout' | 'mega';
  /** Columns of a `mega` panel, 1 to 4. Without it, one for each section, up to four. */
  columns?: 1 | 2 | 3 | 4;
  /** Shows a box in a `mega` panel that narrows its links as the user types. */
  filter?: boolean;
  /**
   * Texts of that box: its name, what is shown when nothing matches, and what a screen reader
   * hears after typing, where `{count}` stands for the number of links left.
   */
  filterTexts?: { label?: string; empty?: string; count?: string };
}

/** Levels of entries: an item, its children, and theirs. */
export const MAX_DEPTH = 3;

/** What a menu holds once it is read: the entries, and where each one is. */
export interface SidenavTree {
  items: SidenavItem[];
  /** For each id, the ids above it, from the first level down. */
  parents: Map<string, string[]>;
  /** For each id, the entry as the page wrote it. */
  source: Map<string, SidenavItem>;
  /** Whether entries below the third level were left out. */
  tooDeep: boolean;
}

/**
 * Items that can be shown. Content from outside may hold anything; the rest is left out. An id
 * is unique in the whole menu, not in one level.
 */
export function readItems(items: unknown): SidenavTree {
  const tree: SidenavTree = {
    items: [],
    parents: new Map(),
    source: new Map(),
    tooDeep: false,
  };
  const read = (list: unknown, above: string[]): SidenavItem[] => {
    if (!Array.isArray(list)) return [];
    const found: SidenavItem[] = [];
    for (const item of list) {
      if (typeof item !== 'object' || item === null) continue;
      const { id, label, children } = item as Record<string, unknown>;
      if (typeof id !== 'string' || id === '' || typeof label !== 'string') continue;
      if (tree.parents.has(id)) continue;
      tree.parents.set(id, above);
      const below = Array.isArray(children) && children.length > 0;
      if (below && above.length + 1 >= MAX_DEPTH) tree.tooDeep = true;
      const kept = below && above.length + 1 < MAX_DEPTH ? read(children, [...above, id]) : [];
      // What is drawn has entries that can be shown as children, or none: never an empty list
      // or something that is not a list. An entry that names no children stays the page's own
      // object.
      found.push(
        'children' in item
          ? { ...(item as SidenavItem), children: kept.length > 0 ? kept : undefined }
          : (item as SidenavItem),
      );
      tree.source.set(id, item as SidenavItem);
    }
    return found;
  };
  tree.items = read(items, []);
  return tree;
}

/** Every entry of the menu, level by level from the top. */
export function eachItem(items: SidenavItem[], visit: (item: SidenavItem) => void): void {
  for (const item of items) {
    visit(item);
    if (item.children) eachItem(item.children, visit);
  }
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
