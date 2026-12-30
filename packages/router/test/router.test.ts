import { expect } from '@open-wc/testing';
import { html, LitElement } from 'lit';

import { Router, type RouteGuard, type RouteLocation } from '../src/index.js';

/** A view that remembers nothing: a new one is a new element. */
class TestView extends HTMLElement {}
customElements.define('test-view', TestView);

let guard: RouteGuard | undefined;
/** Every location a view was rendered from, in order. */
let rendered: RouteLocation[] = [];

const view = (name: string) => (location: RouteLocation) => {
  rendered.push(location);
  return html`<test-view
    data-name=${name}
    data-params=${JSON.stringify(location.params)}
    data-search=${location.url.search}
  ></test-view>`;
};

class TestApp extends LitElement {
  router = new Router(this, {
    routes: [
      { path: '/', render: view('home') },
      { path: '/users/new', render: view('new-user') },
      { path: '/users/:id', render: view('user') },
      { path: '/files/*', render: view('files') },
      { path: '/sign-in', render: view('sign-in') },
      { path: '/private/:page', render: view('private') },
      { path: '/loop/:step', render: view('loop') },
    ],
    guard: (to, context) => guard?.(to, context),
  });

  render() {
    return html`<a id="user-link" href="/users/42">User 42</a>
      <main>${this.router.outlet()}</main>`;
  }
}
customElements.define('test-app', TestApp);

const startUrl = location.href;
let app: TestApp | undefined;

/** The page under test is the test runner's own page: no navigation may ever unload it. */
const keepPage = (event: NavigateEvent) => {
  if (event.canIntercept && !event.hashChange) event.intercept();
};

async function mount(path: string): Promise<TestApp> {
  history.replaceState(null, '', path);
  app = document.createElement('test-app') as TestApp;
  document.body.append(app);
  await app.updateComplete;
  return app;
}

const go = (path: string) => navigation.navigate(path).finished;
const shown = () => app!.shadowRoot!.querySelector<TestView>('test-view');
const shownName = () => shown()?.dataset.name;
/** Resolves once the navigation that is under way (or the next one) has finished. */
const settled = () =>
  new Promise<void>((resolve) =>
    navigation.addEventListener('navigatesuccess', () => resolve(), { once: true }),
  );

describe('@aetherui-kit/router', () => {
  before(() => navigation.addEventListener('navigate', keepPage));
  after(() => navigation.removeEventListener('navigate', keepPage));

  beforeEach(() => {
    guard = undefined;
    rendered = [];
  });

  afterEach(async () => {
    app?.remove();
    app = undefined;
    await navigation.navigate(startUrl, { history: 'replace' }).finished;
  });

  describe('route table', () => {
    it('shows the view of the route that matches', async () => {
      await mount('/');
      await go('/sign-in');
      expect(shownName()).to.equal('sign-in');
      expect(app!.router.location!.url.pathname).to.equal('/sign-in');
      expect(location.pathname).to.equal('/sign-in');
    });

    it('takes the first route that matches', async () => {
      await mount('/');
      await go('/users/new');
      expect(shownName()).to.equal('new-user');
    });

    it('leaves a navigation that matches no route alone', async () => {
      await mount('/users/1');
      const before = shown();
      await go('/nowhere');
      expect(shown()).to.equal(before);
      expect(app!.router.location!.url.pathname).to.equal('/users/1');
    });

    it('routes a click on a link without loading a page', async () => {
      await mount('/');
      const done = settled();
      app!.shadowRoot!.querySelector<HTMLAnchorElement>('#user-link')!.click();
      await done;
      expect(shownName()).to.equal('user');
      expect(app!.isConnected).to.be.true;
    });

    it('routes history.pushState()', async () => {
      await mount('/');
      const done = settled();
      history.pushState(null, '', '/sign-in');
      await done;
      expect(shownName()).to.equal('sign-in');
    });

    it('stops routing when the host is disconnected', async () => {
      await mount('/');
      app!.remove();
      rendered = [];
      await go('/sign-in');
      expect(rendered).to.be.empty;
      expect(app!.router.location!.url.pathname).to.equal('/');
    });
  });

  describe('parameters', () => {
    it('passes named and wildcard groups to the view', async () => {
      await mount('/');
      await go('/users/42?tab=posts');
      expect(rendered.at(-1)!.params).to.deep.equal({ id: '42' });
      expect(rendered.at(-1)!.url.searchParams.get('tab')).to.equal('posts');
      await go('/files/a/b.txt');
      expect(rendered.at(-1)!.params).to.deep.equal({ 0: 'a/b.txt' });
    });

    it('decodes nothing and invents nothing: a parameter is the text of the path', async () => {
      await mount('/');
      await go('/users/a%20b');
      expect(rendered.at(-1)!.params.id).to.equal('a%20b');
    });

    it('shows a fresh view when only a parameter changes', async () => {
      await mount('/users/1');
      const first = shown()!;
      await go('/users/2');
      const second = shown()!;
      expect(second).to.not.equal(first);
      expect(first.isConnected).to.be.false;
      expect(second.dataset.params).to.equal('{"id":"2"}');
    });

    it('keeps the view when only the search changes, and renders it again', async () => {
      await mount('/users/1');
      const first = shown()!;
      await go('/users/1?tab=posts');
      expect(shown()).to.equal(first);
      expect(first.dataset.search).to.equal('?tab=posts');
    });
  });

  describe('guard', () => {
    const signedOut: RouteGuard = (to) =>
      to.url.pathname.startsWith('/private/') ? '/sign-in?from=private' : undefined;

    it('redirects before the view is shown', async () => {
      await mount('/');
      guard = signedOut;
      const entries = navigation.entries().length;
      const done = settled();
      const first = navigation.navigate('/private/billing');
      await done;
      expect(shownName()).to.equal('sign-in');
      expect(location.pathname + location.search).to.equal('/sign-in?from=private');
      expect(rendered.map((entry) => entry.route.path)).to.not.include('/private/:page');
      // The redirect takes the place of the refused entry: Back does not return to it.
      expect(navigation.entries().length).to.equal(entries + 1);
      const error = await first.finished.catch((reason: unknown) => reason);
      expect((error as DOMException).name).to.equal('AbortError');
    });

    it('gets the destination and the location it leaves', async () => {
      await mount('/users/1');
      const calls: [RouteLocation, RouteLocation | undefined][] = [];
      guard = (to, { from }) => void calls.push([to, from]);
      await go('/private/billing');
      expect(calls).to.have.length(1);
      expect(calls[0][0].params).to.deep.equal({ page: 'billing' });
      expect(calls[0][0].route.path).to.equal('/private/:page');
      expect(calls[0][1]!.url.pathname).to.equal('/users/1');
      expect(shownName()).to.equal('private');
    });

    it('waits for an asynchronous guard', async () => {
      await mount('/');
      let release!: () => void;
      guard = () => new Promise<void>((resolve) => (release = resolve));
      const finished = go('/users/1');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(shownName()).to.equal('home');
      release();
      await finished;
      expect(shownName()).to.equal('user');
    });

    it('keeps the current view and fails the navigation when the guard throws', async () => {
      await mount('/');
      guard = () => {
        throw new Error('no session');
      };
      const error = await go('/users/1').catch((reason: unknown) => reason);
      expect((error as Error).message).to.equal('no session');
      expect(shownName()).to.equal('home');
    });

    it('gives up on redirects that never arrive', async () => {
      await mount('/');
      guard = (to) =>
        to.route.path === '/loop/:step' ? `/loop/${Number(to.params.step) + 1}` : undefined;
      const failed = new Promise<ErrorEvent>((resolve) =>
        navigation.addEventListener('navigateerror', function listener(event) {
          if (event.error?.name === 'AbortError') return;
          navigation.removeEventListener('navigateerror', listener);
          resolve(event);
        }),
      );
      void navigation.navigate('/loop/0').finished.catch(() => {});
      expect((await failed).message).to.match(/Too many redirects/);
      expect(shownName()).to.equal('home');
    });
  });

  describe('cancellation', () => {
    it('drops an unfinished navigation when a newer one starts', async () => {
      await mount('/');
      let release!: () => void;
      let slowSignal: AbortSignal | undefined;
      guard = (to, { signal }) => {
        if (to.url.pathname !== '/users/slow') return undefined;
        slowSignal = signal;
        return new Promise<void>((resolve) => (release = resolve));
      };
      const slow = navigation.navigate('/users/slow').finished.catch((reason: unknown) => reason);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(slowSignal!.aborted).to.be.false;

      await go('/sign-in');
      expect(slowSignal!.aborted).to.be.true;
      expect(((await slow) as DOMException).name).to.equal('AbortError');

      // The older guard answers late: its view must not replace the newer one.
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(shownName()).to.equal('sign-in');
      expect(rendered.map((entry) => entry.url.pathname)).to.not.include('/users/slow');
    });

    it('drops an unfinished redirect as well', async () => {
      await mount('/');
      let release!: (target: string) => void;
      guard = (to) =>
        to.url.pathname === '/private/a'
          ? new Promise<string>((resolve) => (release = resolve))
          : undefined;
      void navigation.navigate('/private/a').finished.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 20));
      await go('/users/9');
      release('/sign-in');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(shownName()).to.equal('user');
      expect(location.pathname).to.equal('/users/9');
    });
  });

  describe('first page load', () => {
    it('shows the view of the URL the page was loaded with', async () => {
      await mount('/users/7?tab=posts');
      expect(shownName()).to.equal('user');
      expect(rendered.at(-1)!.params).to.deep.equal({ id: '7' });
      expect(rendered.at(-1)!.url.search).to.equal('?tab=posts');
    });

    it('runs the guard, with nothing to come from', async () => {
      const calls: (RouteLocation | undefined)[] = [];
      guard = (_to, { from }) => void calls.push(from);
      await mount('/users/7');
      expect(calls).to.deep.equal([undefined]);
    });

    it('redirects', async () => {
      guard = (to) => (to.route.path === '/private/:page' ? '/sign-in' : undefined);
      const done = settled();
      await mount('/private/billing');
      await done;
      expect(shownName()).to.equal('sign-in');
      expect(location.pathname).to.equal('/sign-in');
      expect(rendered.map((entry) => entry.route.path)).to.deep.equal(['/sign-in']);
    });

    it('a navigation cancels an unfinished first load', async () => {
      let release!: () => void;
      guard = (to) =>
        to.url.pathname === '/users/slow'
          ? new Promise<void>((resolve) => (release = resolve))
          : undefined;
      await mount('/users/slow');
      expect(shown()).to.equal(null);
      await go('/sign-in');
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(shownName()).to.equal('sign-in');
    });

    it('shows nothing when no route matches', async () => {
      await mount('/nowhere');
      expect(shown()).to.equal(null);
      expect(app!.router.location).to.equal(undefined);
    });

    it('reports a guard that throws', async () => {
      guard = () => {
        throw new Error('no session');
      };
      const reported = new Promise<ErrorEvent>((resolve) => {
        const previous = window.onerror;
        window.onerror = () => true;
        window.addEventListener(
          'error',
          (event) => {
            event.preventDefault();
            window.onerror = previous;
            resolve(event);
          },
          { once: true },
        );
      });
      await mount('/users/7');
      expect((await reported).message).to.contain('no session');
      expect(shown()).to.equal(null);
    });
  });

  describe('history', () => {
    it('Back and Forward show the view of the entry they arrive at', async () => {
      await mount('/');
      await go('/users/1');
      await go('/users/2');
      await navigation.back().finished;
      expect(shown()!.dataset.params).to.equal('{"id":"1"}');
      expect(location.pathname).to.equal('/users/1');
      await navigation.back().finished;
      expect(shownName()).to.equal('home');
      await navigation.forward().finished;
      expect(shown()!.dataset.params).to.equal('{"id":"1"}');
    });

    it('runs the guard on Back as well', async () => {
      await mount('/');
      await go('/private/billing');
      await go('/users/1');
      guard = (to) => (to.route.path === '/private/:page' ? '/sign-in' : undefined);
      const done = settled();
      void navigation.back().finished.catch(() => {});
      await done;
      expect(shownName()).to.equal('sign-in');
      expect(location.pathname).to.equal('/sign-in');
    });
  });

  describe('accessibility', () => {
    it('resets focus after a navigation, as the browser does for a page load', async () => {
      await mount('/');
      const link = app!.shadowRoot!.querySelector<HTMLAnchorElement>('#user-link')!;
      link.focus();
      const done = settled();
      link.click();
      await done;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(app!.shadowRoot!.activeElement).to.equal(null);
    });
  });
});
