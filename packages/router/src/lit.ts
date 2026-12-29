import { nothing } from 'lit';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { keyed } from 'lit/directives/keyed.js';

import type { RouteMatch, Router } from './router.js';

/**
 * The view of a match, for a Lit template. The view is keyed by the match, so a navigation that
 * changes a route parameter (`/items/1` to `/items/2`) removes the old view's elements and
 * creates new ones; a change of only the query string or the fragment updates the view in place.
 */
export function outlet<View>(match: RouteMatch<View> | null | undefined): unknown {
  if (!match) return nothing;
  return keyed(match.key, match.render() ?? nothing);
}

/**
 * Renders a router's current view in a Lit host and updates the host when the route changes.
 *
 * ```ts
 * class AppShell extends LitElement {
 *   private routes = new RouterController(this, router);
 *   render() {
 *     return html`<main>${this.routes.outlet()}</main>`;
 *   }
 * }
 * ```
 *
 * The controller does not start the router: call `router.start()` once in the application.
 */
export class RouterController<View = unknown> implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly router: Router<View>;

  constructor(host: ReactiveControllerHost, router: Router<View>) {
    this.#host = host;
    this.router = router;
    host.addController(this);
  }

  /** The match that is shown, or `null` before the first navigation has finished. */
  get match(): RouteMatch<View> | null {
    return this.router.current;
  }

  /** The current view, for the host's template. */
  outlet(): unknown {
    return outlet(this.router.current);
  }

  hostConnected(): void {
    this.router.addEventListener('change', this.#onChange);
    // The route may have changed while the host was not connected.
    this.#host.requestUpdate();
  }

  hostDisconnected(): void {
    this.router.removeEventListener('change', this.#onChange);
  }

  readonly #onChange = (): void => {
    this.#host.requestUpdate();
  };
}
