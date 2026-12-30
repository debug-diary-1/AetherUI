import type { SidenavHost, SidenavPart } from '../features';
import type { SidenavItem } from '../item';

/** A path without the slash at its end, so `/orders/` and `/orders` are one page. */
const trimmed = (path: string) =>
  path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

/**
 * How well an item's link fits the address of the page: nothing when it does not, and more for
 * a longer path, so `/orders/returns` wins over `/orders`. A link fits when its path is the
 * page's (`exact`) or is above it by whole steps (`prefix`: `/orders` is not above
 * `/orders-archive`). A query or a hash in the link must be the page's too.
 */
export function fit(href: string, page: URL, match: 'exact' | 'prefix'): number | undefined {
  let link: URL;
  try {
    link = new URL(href, page);
  } catch {
    return undefined;
  }
  if (link.origin !== page.origin) return undefined;
  const linkPath = trimmed(link.pathname);
  const pagePath = trimmed(page.pathname);
  const isSame = linkPath === pagePath;
  const isAbove = pagePath.startsWith(linkPath === '/' ? '/' : `${linkPath}/`);
  if (!isSame && !(match === 'prefix' && isAbove)) return undefined;
  const written = href.trim();
  const hasQuery = written.includes('?');
  const hasHash = written.includes('#');
  if (hasQuery && link.search !== page.search) return undefined;
  if (hasHash && link.hash !== page.hash) return undefined;
  // A link that is only a hash is a place in this page: without it, no item is the open one.
  if (written.startsWith('#') && link.hash === '') return undefined;
  return linkPath.length * 4 + (hasQuery ? 2 : 0) + (hasHash ? 1 : 0);
}

type Navigation = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Finds the open item from the address of the page, for a menu with `match`, and follows the
 * address: back and forward, a change of the hash, and where the browser says so, every
 * navigation of a router.
 */
export class SidenavRouting implements SidenavPart {
  private matched?: string;

  constructor(private readonly host: SidenavHost) {}

  private get navigation(): Navigation | undefined {
    return (window as unknown as { navigation?: Navigation }).navigation;
  }

  readonly refresh = (): void => {
    const { host } = this;
    const match = host.match;
    if (match !== 'exact' && match !== 'prefix') return;
    const page = new URL(window.location.href);
    let best: SidenavItem | undefined;
    let most = -1;
    const look = (items: SidenavItem[]): void => {
      for (const item of items) {
        const score = item.href && item.disabled !== true ? fit(item.href, page, match) : undefined;
        if (score !== undefined && score > most) {
          most = score;
          best = item;
        }
        if (item.children) look(item.children);
      }
    };
    look(host.menu);
    const id = (best as SidenavItem | undefined)?.id ?? '';
    // What the page set itself stays until the address says something new.
    if (id === this.matched) return;
    this.matched = id;
    if (id === host.current) return;
    host.current = id;
    host.dispatchEvent(
      new CustomEvent('ae-sidenav-current-change', {
        detail: { id, item: best, path: id ? host.pathOf(id) : [] },
        bubbles: true,
        composed: true,
      }),
    );
  };

  /** A router changes the address after the event; the menu looks once it has. */
  private readonly later = (): void => void Promise.resolve().then(this.refresh);

  hostConnected(): void {
    window.addEventListener('popstate', this.later);
    window.addEventListener('hashchange', this.later);
    this.navigation?.addEventListener('navigatesuccess', this.later);
    this.navigation?.addEventListener('currententrychange', this.later);
  }

  hostDisconnected(): void {
    window.removeEventListener('popstate', this.later);
    window.removeEventListener('hashchange', this.later);
    this.navigation?.removeEventListener('navigatesuccess', this.later);
    this.navigation?.removeEventListener('currententrychange', this.later);
  }

  private seen?: unknown;
  private way?: string;

  hostUpdate(): void {
    // Other items, or another way to compare: what was found before says nothing now.
    const { menu, match } = this.host;
    if (menu === this.seen && match === this.way) return;
    this.seen = menu;
    this.way = match;
    this.matched = undefined;
    // After this update: the menu opens what is above the open item when `current` changes.
    this.later();
  }
}
