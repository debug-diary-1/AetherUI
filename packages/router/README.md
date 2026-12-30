# @aetherui-kit/router

A small client-side router for [Lit](https://lit.dev) apps, built on the [Navigation API](https://developer.mozilla.org/docs/Web/API/Navigation_API) and [`URLPattern`](https://developer.mozilla.org/docs/Web/API/URL_Pattern_API). It does not depend on the AetherUI components.

```bash
npm install @aetherui-kit/router lit
```

```ts
import { html, LitElement } from 'lit';
import { Router } from '@aetherui-kit/router';

class AppShell extends LitElement {
  router = new Router(this, {
    routes: [
      { path: '/', render: () => html`<h1>Home</h1>` },
      { path: '/users/:id', render: ({ params }) => html`<h1>User ${params.id}</h1>` },
      { path: '*', render: () => html`<h1>Not found</h1>` },
    ],
  });

  render() {
    return html`
      <nav><a href="/">Home</a> <a href="/users/42">User 42</a></nav>
      <main>${this.router.outlet()}</main>
    `;
  }
}
customElements.define('app-shell', AppShell);
```

Links are plain `<a href>`. There is no link element and no `navigate()` method: the router listens to the browser's own navigations, so `navigation.navigate('/users/42')`, `history.pushState()`, Back and Forward are routed like a click on a link. The server has to answer every routed path with the page of the app.

## Interface

`new Router(host, options)` is a [reactive controller](https://lit.dev/docs/composition/controllers/). Create it in a field initializer or the constructor of a Lit element.

| Member | What it is |
| --- | --- |
| `options.routes` | The route table: `{ path, render }[]`, tried in order. The first route whose `path` matches wins. |
| `options.guard` | Optional. Runs before every matched view is shown; see [Guard](#guard). |
| `router.outlet()` | The current view, for the host's template. Nothing until a route has matched. |
| `router.location` | `{ url, params, route }` of the view the outlet shows, or `undefined`. |

The types `Route`, `RouteLocation`, `RouteGuard`, `RouteGuardContext` and `RouterOptions` are exported.

### Routes and parameters

`path` is the pathname in `URLPattern` syntax: `/users/:id`, `/posts/:slug?`, `/files/*`. Search and hash are not matched. `render` receives the location:

- `params`: the groups of the pattern. `:id` is `params.id`; a `*` is under its position, `params[0]`. An optional group that matched nothing is `undefined`. Values are the text of the path, not decoded.
- `url`: the full `URL`, for `url.searchParams` and `url.hash`.
- `route`: the entry of the table that matched.

When the route or one of its parameters changes, the outlet removes the old view's DOM and creates a new one, so `/users/1` → `/users/2` gives a fresh element with fresh state. When only the search changes, the same view is rendered again with the new `url`.

A navigation that matches no route is not intercepted: the browser loads that URL from the server. End the table with `{ path: '*', … }` to keep every same-origin path in the app.

### Guard

```ts
new Router(this, {
  routes,
  guard: async (to, { from, signal }) => {
    if (!to.url.pathname.startsWith('/account/')) return;
    const session = await fetch('/api/session', { signal });
    if (!session.ok) return `/sign-in?next=${encodeURIComponent(to.url.pathname)}`;
  },
});
```

The guard is called with the destination and `{ from, signal }` before a matched view is shown, on the first load and on Back and Forward too. `from` is the location shown now (`undefined` on the first load).

- Return nothing to show the view.
- Return a URL (a string, relative to the destination, or a `URL`) to go there instead. The refused view is never rendered, and the redirect replaces its history entry, so Back does not return to it. The redirect is a navigation like any other and passes the guard again; after 20 redirects in a row without a view the navigation fails.
- Throw (or reject) to fail the navigation. The current view stays.

### Cancellation

A navigation is unfinished while its guard is pending. When a newer navigation starts, the older one is dropped: its `signal` aborts and its view is not shown, whenever its guard answers. This also holds for a first load that a navigation overtakes.

### Order and errors

- The router routes while its host is connected. On connect it routes the URL of the page, through the same steps as a later navigation; on disconnect it stops and drops an unfinished navigation.
- The address bar shows the destination while the guard runs, as the Navigation API commits the URL first. After a redirect it shows the redirect's target.
- A navigation is finished (`navigation.navigate(url).finished`, `navigatesuccess`) once the host has rendered the view. The browser then resets focus and restores scroll as it does for a page load.
- A navigation a guard redirects, or a newer one overtakes, rejects `finished` with an `AbortError`. One whose guard throws rejects with that error and fires `navigateerror`; on the first load the error is reported to `window` (`error` event).
- Hash-only changes, downloads, form submissions and cross-origin navigations are left to the browser.
- The constructor throws where the Navigation API or `URLPattern` is missing, and for a `path` that is not a valid pattern.

## Browser support

The Navigation API and `URLPattern` are in Chrome and Edge 102+, Safari 26.2+ and Firefox 147+. There is no fallback to the History API.

## Not in 0.1

Nested layouts, data loaders, file-based routes and server rendering.
