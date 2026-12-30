import type { SidenavHost, SidenavPart } from '../features';

interface Kept {
  collapsed?: unknown;
  expandedIds?: unknown;
}

/**
 * Keeps what the user chose, for a menu with `storage-key`: icons only or names, and the open
 * items. Read once per key, before the menu is first drawn; written when either changes. A
 * browser that refuses storage is a browser where nothing is kept.
 */
export class SidenavStorage implements SidenavPart {
  private key = '';
  private written?: string;

  constructor(private readonly host: SidenavHost) {}

  private read(): void {
    const { host } = this;
    this.key = host.storageKey;
    this.written = undefined;
    if (!this.key) return;
    let kept: Kept | null = null;
    try {
      kept = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Kept | null;
    } catch {
      return;
    }
    if (typeof kept !== 'object' || kept === null) return;
    if (typeof kept.collapsed === 'boolean') host.collapsed = kept.collapsed;
    if (Array.isArray(kept.expandedIds)) {
      const ids = kept.expandedIds.filter((id): id is string => typeof id === 'string');
      // With what the page opened itself, not in place of it.
      host.expandedIds = [...new Set([...ids, ...host.expandedIds])];
    }
  }

  hostConnected(): void {
    this.read();
  }

  hostUpdate(): void {
    if (this.host.storageKey !== this.key) this.read();
  }

  hostUpdated(): void {
    const { host } = this;
    // Names shown only while the pointer is in the menu are not the user's choice.
    if (!this.key || host.peeking) return;
    // Ids of items that are gone are let go, once the menu has its items.
    const hasItems = host.menu.length > 0;
    const expandedIds = host.expandedIds.filter((id) => !hasItems || host.itemOf(id));
    const state = JSON.stringify({ collapsed: host.collapsed, expandedIds });
    if (state === this.written) return;
    this.written = state;
    try {
      localStorage.setItem(this.key, state);
    } catch {
      // Storage is full or refused: the menu works without it.
    }
  }
}
