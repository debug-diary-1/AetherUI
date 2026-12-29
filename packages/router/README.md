# `@aetherui-kit/router`

A small client-side router for Lit apps, built on the browser's [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) and [`URLPattern`](https://developer.mozilla.org/en-US/docs/Web/API/URL_Pattern_API).

- An explicit route table. The first route whose path matches is shown.
- Route parameters are passed to the view. When a parameter changes (`/items/1` to `/items/2`), the view is a new element, not the old one with new properties.
- Guards run before a view is shown and can redirect. They may be asynchronous.
- A newer navigation cancels an older one that has not finished. The older one is never shown.
- The first page load goes through the same steps as every later navigation.
- Link clicks, Back and Forward, `history.pushState()` and `router.navigate()` all work, because all of them reach the router as the browser's `navigate` event.
- A not-found route.

This is an alpha release: the API may change before 0.1.0.

## Installation

```bash
pnpm add @aetherui-kit/router lit
```

`lit` (version 3) is a peer dependency of the `@aetherui-kit/router/lit` entry. The main entry imports nothing.

The router needs the Navigation API and `URLPattern`, which current versions of Chrome, Edge, Firefox and Safari have. There is no History API fallback: `router.start()` throws in a browser without `window.navigation`.

## Usage

```ts
import { LitElement, html } from 'lit';
import { Router } from '@aetherui-kit/router';
import { RouterController } from '@aetherui-kit/router/lit';

const router = new Router({
  routes: [
    { path: '/', view: () => html`<home-page></home-page>` },
    {
      path: '/items/:id',
      load: () => import('./item-page.js'),
      view: ({ params }) => html`<item-page .itemId=${params.id}></item-page>`,
    },
    { path: '/sign-in', view: () => html`<sign-in-page></sign-in-page>` },
    {
      path: '/account',
      guard: () => (isSignedIn() ? undefined : '/sign-in'),
      view: () => html`<account-page></account-page>`,
    },
  ],
  notFound: { view: () => html`<h1>Page not found</h1>` },
});

class AppShell extends LitElement {
  private routes = new RouterController(this, router);

  render() {
    return html`
      <nav><a href="/">Home</a> <a href="/items/1">Item 1</a></nav>
      <main>${this.routes.outlet()}</main>
    `;
  }
}
customElements.define('app-shell', AppShell);

await router.start();
```

Links are plain `<a href>` elements, in any shadow tree. The server must answer every application URL with the same HTML page.

## Routes

| Field | Meaning |
| --- | --- |
| `path` | The pathname part of a `URLPattern`: `/items/:id`, `/files/*`, `/items/:id(\\d+)`. Routes are checked in order, so put `/items/new` before `/items/:id`. |
| `view(location)` | Returns what to show, for Lit a template. `location` has `url` (a `URL`) and `params` (the named groups of the path, decoded). It is called when the host renders. |
| `load(context)` | Optional. Runs before the view is shown; the router waits for a promise it returns. Use it to import the view's module. |
| `guard(context)` | Optional. Runs before `load`. Return nothing to go on, or a string or `URL` to redirect. |

`context` is `location` plus `route` (the matched route, or `null` for the not-found route) and `signal`, an `AbortSignal` that aborts when a newer navigation starts. Pass it to `fetch`.

`RouterOptions` takes `routes`, `notFound` (`{ view, load }`, shown when no route matches) and `guard`, which runs before every navigation and before the route's own guard.

### Redirects

A redirect replaces the history entry of the guarded URL, so Back does not return to it. More than ten redirects in a row end the navigation with an error.

### Fresh views

`outlet()` keys the view by the route and its parameters. A change of a parameter removes the old view's elements and creates new ones, so a view can read its parameters once, in `connectedCallback()` or a field initializer. A change of only the query string or the fragment re-renders the same elements with the new `url`.

## `Router`

| Member | Meaning |
| --- | --- |
| `new Router(options)` | Creates the router. It does nothing until `start()`. |
| `start()` | Listens for navigations and routes the current URL. Resolves when the first view is shown; rejects with what a guard or `load` throws. |
| `stop()` | Stops listening and abandons a navigation that is running. |
| `navigate(to, { replace })` | Goes to a URL. Resolves when the router is idle again, also after a redirect; rejects with what a guard or `load` throws. |
| `current` | The match that is shown: `url`, `params`, `route`, `key` and `render()`. `null` until the first navigation has finished. |
| `settled` | A promise that resolves when no navigation is running. |
| `started` | Whether the router is listening. |
| `change` event | A `RouterChangeEvent` with `match`, dispatched after `current` changes. |

While a guard or `load` is pending, the address bar already shows the new URL and the old view stays on screen. When a guard or `load` throws, the old view stays and the URL is the new one; the browser also reports the failure as a `navigateerror` event on `window.navigation`.

Navigations the router leaves to the browser: other origins, reloads, downloads, form submissions and moves to a fragment of the page that is shown. After such a move, `location.hash` is the fragment to read; `current.url` is the URL the view was shown for.

## Without Lit

The main entry has no dependencies. Listen for `change` and put `router.current.render()` on the page yourself; compare `router.current.key` with the previous one to know whether to build a new view.

```ts
import { Router } from '@aetherui-kit/router';

const router = new Router<HTMLElement>({
  routes: [{ path: '/items/:id', view: ({ params }) => createItemView(params.id) }],
});
router.addEventListener('change', () => {
  document.querySelector('main')!.replaceChildren(router.current?.render() ?? '');
});
await router.start();
```

## Not included

Nested layouts, data loaders, file-based routes, server rendering and a base path option. For an application under a sub-path, write the prefix in each `path`.

## License

MIT
