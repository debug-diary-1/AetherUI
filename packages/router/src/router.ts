/** Where a view is shown: the URL and the parameters its route took from the path. */
export interface RouteLocation {
  /** The URL of the navigation, with its query string and fragment. */
  readonly url: URL;
  /** Named groups of the route's path, decoded: `/items/:id` at `/items/7` gives `{ id: '7' }`. */
  readonly params: Readonly<Record<string, string>>;
}

/** What a guard and `load` receive: a navigation that is not yet shown. */
export interface NavigationContext<View = unknown> extends RouteLocation {
  /** The matched route, or `null` when no route matches and the not-found route is used. */
  readonly route: Route<View> | null;
  /** Aborted when a newer navigation starts or the router stops. Pass it to `fetch`. */
  readonly signal: AbortSignal;
}

/** Nothing lets the navigation go on. A string or URL redirects to it and replaces the entry. */
export type GuardResult = void | undefined | null | string | URL;

/** Runs before a view is shown. It may be asynchronous. */
export type Guard<View = unknown> = (
  context: NavigationContext<View>,
) => GuardResult | Promise<GuardResult>;

/** One entry of the route table. */
export interface Route<View = unknown> {
  /** The pathname part of a `URLPattern`, such as `/items/:id`. */
  path: string;
  /** Runs after the router's own guard, before `load`. */
  guard?: Guard<View>;
  /** Runs before the view is shown, for instance `() => import('./item-view.js')`. */
  load?: (context: NavigationContext<View>) => unknown;
  /** What to show. Called when the host renders, not while the navigation runs. */
  view: (location: RouteLocation) => View;
}

/** Shown when no route matches. It has no path and no guard of its own. */
export type NotFoundRoute<View = unknown> = Pick<Route<View>, 'load' | 'view'>;

export interface RouterOptions<View = unknown> {
  /** Checked in order; the first route whose path matches wins. */
  routes: readonly Route<View>[];
  /** Shown when no route matches. Without it, such a URL renders nothing. */
  notFound?: NotFoundRoute<View>;
  /** Runs before every navigation, the not-found route included. */
  guard?: Guard<View>;
}

export interface NavigateOptions {
  /** Replace the current history entry and add none. */
  replace?: boolean;
}

/** The navigation that is shown. */
export interface RouteMatch<View = unknown> extends RouteLocation {
  /** The matched route, or `null` when the not-found route is shown. */
  readonly route: Route<View> | null;
  /**
   * Equal for two matches that show the same view instance: the same route with the same
   * parameters. A change of only the query string or the fragment keeps the key.
   */
  readonly key: string;
  /** Calls the route's `view`. `undefined` when nothing matches and there is no not-found route. */
  render(): View | undefined;
}

/** Dispatched as `change` on the router after a navigation is shown. */
export class RouterChangeEvent<View = unknown> extends Event {
  readonly match: RouteMatch<View>;

  constructor(match: RouteMatch<View>) {
    super('change');
    this.match = match;
  }
}

const MAX_REDIRECTS = 10;

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function browserNavigation(): Navigation {
  const api = (globalThis as { navigation?: Navigation }).navigation;
  if (!api) {
    throw new Error(
      '@aetherui-kit/router needs the Navigation API (window.navigation), which this browser does not provide.',
    );
  }
  return api;
}

/**
 * A client-side router on the Navigation API. It keeps the match that is shown in `current` and
 * dispatches `change` when that match changes. Link clicks, Back and Forward and
 * `router.navigate()` all arrive as the browser's `navigate` event; the first page load goes
 * through the same steps: match, guards, `load`, show.
 */
export class Router<View = unknown> extends EventTarget {
  readonly #routes: readonly { route: Route<View>; pattern: URLPattern }[];
  readonly #notFound: NotFoundRoute<View> | undefined;
  readonly #guard: Guard<View> | undefined;
  #current: RouteMatch<View> | null = null;
  #navigation: Navigation | null = null;
  /** Aborts the navigation that is running. */
  #running: AbortController | null = null;
  /** The latest navigation; it never rejects. */
  #latest: Promise<void> = Promise.resolve();
  #latestError: unknown;
  #redirecting = false;
  #redirects = 0;

  constructor(options: RouterOptions<View>) {
    super();
    this.#routes = options.routes.map((route) => ({
      route,
      pattern: new URLPattern({ pathname: route.path }),
    }));
    this.#notFound = options.notFound;
    this.#guard = options.guard;
  }

  /** The match that is shown, or `null` before the first navigation has finished. */
  get current(): RouteMatch<View> | null {
    return this.#current;
  }

  /** Whether `start()` was called and `stop()` was not. */
  get started(): boolean {
    return this.#navigation !== null;
  }

  /** Resolves when no navigation is running. It never rejects. */
  get settled(): Promise<void> {
    return this.#idle();
  }

  /**
   * Listens for navigations and routes the URL the page is at. The promise resolves when that
   * first navigation, with any redirect, is shown, and rejects when a guard or `load` throws.
   * Throws when the browser has no Navigation API.
   */
  start(): Promise<void> {
    if (!this.#navigation) {
      this.#navigation = browserNavigation();
      this.#navigation.addEventListener('navigate', this.#onNavigate);
      // The browser reports no `navigate` event for the load that brought the page.
      void this.#run(new URL(location.href), null, 0).catch(() => {});
    }
    return this.#outcome();
  }

  /** Stops listening and abandons a navigation that is running. `current` stays as it is. */
  stop(): void {
    this.#navigation?.removeEventListener('navigate', this.#onNavigate);
    this.#navigation = null;
    this.#running?.abort();
    this.#running = null;
  }

  /**
   * Goes to a URL, relative to the current one. The promise resolves when the router is idle
   * again, also after a redirect or when a newer navigation took over, and rejects when a guard
   * or `load` of the navigation that ran last throws.
   */
  navigate(to: string | URL, options: NavigateOptions = {}): Promise<void> {
    if (!this.#navigation) throw new Error('Router.navigate() was called before start().');
    this.#go(this.#navigation, new URL(to, location.href), options.replace ? 'replace' : 'auto');
    return this.#outcome();
  }

  #go(api: Navigation, url: URL, history: NavigationHistoryBehavior): void {
    const result = api.navigate(url.href, { history });
    // A navigation that is replaced or redirected rejects with an AbortError; errors of a guard
    // or of `load` are reported by `navigate()` and `start()`.
    result.committed?.catch(() => {});
    result.finished?.catch(() => {});
  }

  async #idle(): Promise<void> {
    let seen: Promise<void> | undefined;
    while (seen !== this.#latest) {
      seen = this.#latest;
      await seen;
    }
  }

  async #outcome(): Promise<void> {
    await this.#idle();
    if (this.#latestError !== undefined) throw this.#latestError;
  }

  readonly #onNavigate = (event: NavigateEvent): void => {
    // Other documents, reloads, downloads and form posts are the browser's.
    if (!event.canIntercept || event.navigationType === 'reload') return;
    if (event.downloadRequest !== null || event.formData) return;
    const url = new URL(event.destination.url);
    // So is a move to a fragment of the page that is shown. A fragment change while another
    // navigation is pending ends that navigation, so it is routed, to the URL with the fragment.
    const shown = this.#current?.url;
    if (event.hashChange && shown?.pathname === url.pathname && shown.search === url.search) return;
    const redirects = this.#redirecting ? this.#redirects + 1 : 0;
    event.intercept({ handler: () => this.#run(url, event.signal, redirects) });
  };

  /** One navigation from start to end. Rejects with what a guard or `load` throws. */
  #run(url: URL, browserSignal: AbortSignal | null, redirects: number): Promise<void> {
    this.#running?.abort();
    const running = new AbortController();
    this.#running = running;
    this.#redirects = redirects;
    this.#latestError = undefined;
    const signal = browserSignal
      ? AbortSignal.any([browserSignal, running.signal])
      : running.signal;
    const done = this.#resolve(url, signal).catch((error: unknown) => {
      // What a navigation throws after it was replaced is of no interest to anybody.
      if (signal.aborted || isAbort(error)) return;
      if (this.#running === running) this.#latestError = error;
      throw error;
    });
    this.#latest = done.catch(() => {});
    return done;
  }

  async #resolve(url: URL, signal: AbortSignal): Promise<void> {
    const index = this.#routes.findIndex(({ pattern }) => pattern.test({ pathname: url.pathname }));
    const entry = index < 0 ? undefined : this.#routes[index];
    const params: Record<string, string> = {};
    const groups = entry?.pattern.exec({ pathname: url.pathname })?.pathname.groups ?? {};
    for (const [name, value] of Object.entries(groups)) {
      if (value !== undefined) params[name] = decode(value);
    }
    const route = entry?.route ?? null;
    const target = route ?? this.#notFound;
    const context: NavigationContext<View> = { url, params, route, signal };

    for (const guard of [this.#guard, route?.guard]) {
      if (!guard) continue;
      const result = await guard(context);
      if (signal.aborted) return;
      if (result !== undefined && result !== null) {
        this.#redirect(new URL(result, url));
        return;
      }
    }

    await target?.load?.(context);
    if (signal.aborted) return;

    const location: RouteLocation = { url, params };
    const match: RouteMatch<View> = {
      url,
      params,
      route,
      key: `${index}:${JSON.stringify(Object.entries(params).sort())}`,
      render: () => target?.view(location),
    };
    this.#current = match;
    this.dispatchEvent(new RouterChangeEvent(match));
  }

  #redirect(to: URL): void {
    const api = this.#navigation;
    if (!api) return;
    if (this.#redirects >= MAX_REDIRECTS) {
      throw new Error(
        `Router: more than ${MAX_REDIRECTS} redirects in a row, the last to ${to.href}.`,
      );
    }
    // The new navigation aborts this one and goes through `#onNavigate` like any other.
    this.#redirecting = true;
    try {
      this.#go(api, to, 'replace');
    } finally {
      this.#redirecting = false;
    }
  }
}
