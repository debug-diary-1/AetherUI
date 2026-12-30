import { nothing, type ReactiveController, type ReactiveControllerHost } from 'lit';
import { keyed } from 'lit/directives/keyed.js';

/** One entry of the route table. */
export interface Route {
  /**
   * The pathname to match, in `URLPattern` syntax: `/users/:id`, `/files/*`, `/posts/:slug?`.
   * Search and hash are not matched; read them from `location.url`.
   */
  readonly path: string;
  /** Returns what the outlet shows for this route, usually a Lit template. */
  readonly render: (location: RouteLocation) => unknown;
}

/** A matched URL: what a view is rendered from and what a guard decides on. */
export interface RouteLocation {
  readonly url: URL;
  /**
   * The groups of the pathname pattern. A named group (`:id`) is under its name and a wildcard
   * (`*`) under its position (`'0'`). An optional group that matched nothing is `undefined`.
   */
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly route: Route;
}

export interface RouteGuardContext {
  /** The location shown now; `undefined` on the first page load. */
  readonly from: RouteLocation | undefined;
  /** Aborted when a newer navigation replaces this one. Pass it to `fetch` and the like. */
  readonly signal: AbortSignal;
}

/**
 * Runs before a matched view is shown. Return (or resolve to) a URL to go there instead, as a
 * string relative to the destination or a `URL`; return nothing to show the view. When it throws
 * or rejects, the navigation fails and the current view stays.
 */
export type RouteGuard = (
  to: RouteLocation,
  context: RouteGuardContext,
) => string | URL | void | Promise<string | URL | void>;

export interface RouterOptions {
  /** Tried in order; the first route whose `path` matches wins. */
  readonly routes: readonly Route[];
  readonly guard?: RouteGuard;
}

/** Consecutive guard redirects without a view being shown before the router gives up. */
const MAX_REDIRECTS = 20;

/**
 * A client-side router for a Lit element. It is a reactive controller: create it in the host's
 * constructor or a field initializer and put `router.outlet()` in the host's template.
 *
 * It routes while the host is connected: the URL of the page when the host connects, and from
 * then on every same-document navigation the Navigation API reports (links, `navigation.navigate()`,
 * `history.pushState()`, Back and Forward). A navigation that matches no route is left to the
 * browser, as are hash-only changes, downloads and form submissions.
 */
export class Router implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #routes: readonly { route: Route; pattern: URLPattern }[];
  readonly #guard: RouteGuard | undefined;
  #location: RouteLocation | undefined;
  #viewKey = '';
  #pending: AbortController | undefined;
  #redirects = 0;

  constructor(host: ReactiveControllerHost, options: RouterOptions) {
    if (!('navigation' in globalThis) || !('URLPattern' in globalThis)) {
      throw new Error('@aetherui-kit/router needs the Navigation API and URLPattern');
    }
    this.#host = host;
    this.#routes = options.routes.map((route) => ({
      route,
      pattern: new URLPattern({ pathname: route.path }),
    }));
    this.#guard = options.guard;
    host.addController(this);
  }

  /** The location of the view the outlet shows; `undefined` until a route has matched. */
  get location(): RouteLocation | undefined {
    return this.#location;
  }

  /**
   * The current view, for the host's template. A change of route or of a parameter replaces the
   * view's DOM with a new one; a change of search only renders the same view again.
   */
  outlet(): unknown {
    const location = this.#location;
    return location ? keyed(this.#viewKey, location.route.render(location)) : nothing;
  }

  hostConnected(): void {
    navigation.addEventListener('navigate', this.#onNavigate);
    // The Navigation API reports no event for the load of the page itself.
    const match = this.#match(new URL(location.href));
    if (!match) return;
    const { signal } = this.#supersede();
    this.#resolve(match, signal).catch((error: unknown) => {
      if (!signal.aborted) reportError(error);
    });
  }

  hostDisconnected(): void {
    navigation.removeEventListener('navigate', this.#onNavigate);
    this.#pending?.abort();
    this.#pending = undefined;
  }

  readonly #onNavigate = (event: NavigateEvent): void => {
    if (!event.canIntercept || event.hashChange || event.downloadRequest !== null || event.formData)
      return;
    const match = this.#match(new URL(event.destination.url));
    if (!match) return;
    const signal = AbortSignal.any([event.signal, this.#supersede().signal]);
    event.intercept({ handler: () => this.#resolve(match, signal) });
  };

  /** Cancels the unfinished navigation, if any, and starts the next one. */
  #supersede(): AbortController {
    this.#pending?.abort();
    return (this.#pending = new AbortController());
  }

  #match(url: URL): { location: RouteLocation; viewKey: string } | undefined {
    for (const [index, { route, pattern }] of this.#routes.entries()) {
      const groups = pattern.exec(url.href)?.pathname.groups;
      if (groups) {
        const params = Object.freeze({ ...groups });
        return {
          location: { url, params, route },
          viewKey: `${index} ${JSON.stringify(params)}`,
        };
      }
    }
    return undefined;
  }

  async #resolve(
    match: { location: RouteLocation; viewKey: string },
    signal: AbortSignal,
  ): Promise<void> {
    const to = match.location;
    const redirect = await this.#guard?.(to, { from: this.#location, signal });
    signal.throwIfAborted();
    if (redirect !== undefined) {
      if (++this.#redirects > MAX_REDIRECTS) {
        this.#redirects = 0;
        throw new Error(`Too many redirects on the way to ${to.url.pathname}`);
      }
      // A new navigation, routed like any other; it aborts this one and takes its history entry.
      navigation.navigate(new URL(redirect, to.url).href, { history: 'replace' });
      return;
    }
    this.#redirects = 0;
    this.#location = to;
    this.#viewKey = match.viewKey;
    this.#host.requestUpdate();
    await this.#host.updateComplete;
  }
}
