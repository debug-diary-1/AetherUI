import { expect } from '@open-wc/testing';

import { Router, RouterChangeEvent } from '../src/index.js';
import type { NavigationContext, Route, RouteMatch } from '../src/index.js';

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Lets promise reactions and a task of the event loop run. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const item: Route<string> = { path: '/items/:id', view: ({ params }) => `item ${params.id}` };
const home: Route<string> = { path: '/', view: () => 'home' };

describe('Router', () => {
  const original = location.href;
  let router: Router<string> | undefined;

  function create(options: ConstructorParameters<typeof Router<string>>[0]): Router<string> {
    router = new Router<string>(options);
    return router;
  }

  beforeEach(() => {
    history.replaceState(null, '', '/');
  });

  afterEach(() => {
    router?.stop();
    router = undefined;
    history.replaceState(null, '', original);
  });

  describe('route table', () => {
    it('shows the first route whose path matches and passes its parameters', async () => {
      const r = create({
        routes: [
          home,
          { path: '/items/new', view: () => 'new item' },
          item,
          { path: '/items/:id/parts/:part', view: ({ params }) => `${params.id}/${params.part}` },
        ],
      });
      await r.start();
      expect(r.current?.render()).to.equal('home');

      await r.navigate('/items/new');
      expect(r.current?.render()).to.equal('new item');
      expect(r.current?.params).to.deep.equal({});

      await r.navigate('/items/7');
      expect(r.current?.route).to.equal(item);
      expect(r.current?.params).to.deep.equal({ id: '7' });
      expect(r.current?.render()).to.equal('item 7');

      await r.navigate('/items/7/parts/a%20b?tab=2#top');
      expect(r.current?.params).to.deep.equal({ id: '7', part: 'a b' });
      expect(r.current?.url.searchParams.get('tab')).to.equal('2');
      expect(r.current?.url.hash).to.equal('#top');
      expect(location.pathname).to.equal('/items/7/parts/a%20b');
    });

    it('dispatches change with the match that is shown', async () => {
      const r = create({ routes: [home, item] });
      const seen: RouteMatch<string>[] = [];
      r.addEventListener('change', (event) => {
        expect(event).to.be.instanceOf(RouterChangeEvent);
        seen.push((event as RouterChangeEvent<string>).match);
      });
      await r.start();
      await r.navigate('/items/1');
      expect(seen.map((match) => match.url.pathname)).to.deep.equal(['/', '/items/1']);
      expect(seen[1]).to.equal(r.current);
    });

    it('changes the key with a parameter and keeps it with the query string', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      await r.navigate('/items/1');
      const first = r.current!.key;
      await r.navigate('/items/1?tab=2');
      expect(r.current!.key).to.equal(first);
      expect(r.current!.url.search).to.equal('?tab=2');
      await r.navigate('/items/2');
      expect(r.current!.key).to.not.equal(first);
    });

    it('replaces the history entry on request', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      await r.navigate('/items/1');
      const entries = navigation.entries().length;
      await r.navigate('/items/2', { replace: true });
      expect(navigation.entries().length).to.equal(entries);
      expect(location.pathname).to.equal('/items/2');
    });
  });

  describe('not found', () => {
    it('shows the not-found route when no route matches', async () => {
      const r = create({
        routes: [home, item],
        notFound: { view: ({ url }) => `no ${url.pathname}` },
      });
      await r.start();
      await r.navigate('/nowhere/at/all');
      expect(r.current?.route).to.equal(null);
      expect(r.current?.render()).to.equal('no /nowhere/at/all');
      expect(location.pathname).to.equal('/nowhere/at/all');

      await r.navigate('/items/1');
      expect(r.current?.render()).to.equal('item 1');
    });

    it('renders nothing without a not-found route', async () => {
      const r = create({ routes: [home] });
      await r.start();
      await r.navigate('/nowhere');
      expect(r.current?.route).to.equal(null);
      expect(r.current?.render()).to.equal(undefined);
    });
  });

  describe('guards', () => {
    it('redirects from a route guard that answers at once', async () => {
      const contexts: NavigationContext<string>[] = [];
      const r = create({
        routes: [
          home,
          { path: '/login', view: () => 'login' },
          {
            path: '/account/:id',
            guard: (context) => {
              contexts.push(context);
              return '/login';
            },
            view: () => {
              throw new Error('the guarded view must not be asked for');
            },
          },
        ],
      });
      await r.start();
      const entries = navigation.entries().length;
      await r.navigate('/account/4');
      expect(r.current?.render()).to.equal('login');
      expect(location.pathname).to.equal('/login');
      expect(contexts).to.have.length(1);
      expect(contexts[0].params).to.deep.equal({ id: '4' });
      expect(contexts[0].url.pathname).to.equal('/account/4');
      // The redirect replaces the entry of the guarded URL: Back does not return to it.
      expect(navigation.entries().length).to.equal(entries + 1);
    });

    it('redirects from an asynchronous guard, to a URL', async () => {
      let shown = 0;
      const r = create({
        routes: [
          home,
          { path: '/login', view: () => 'login' },
          {
            path: '/account',
            guard: async ({ url }) => {
              await tick();
              return new URL('/login?from=account', url);
            },
            view: () => 'account',
          },
        ],
      });
      r.addEventListener('change', () => shown++);
      await r.start();
      await r.navigate('/account');
      expect(r.current?.render()).to.equal('login');
      expect(location.pathname + location.search).to.equal('/login?from=account');
      // Home and login: the guarded route was never shown.
      expect(shown).to.equal(2);
    });

    it('runs the router guard before every navigation, then the route guard', async () => {
      const order: string[] = [];
      let signedIn = false;
      const r = create({
        guard: ({ url, route }) => {
          order.push(`router ${url.pathname}`);
          if (route === null) return undefined;
          return signedIn || url.pathname === '/login' ? undefined : '/login';
        },
        routes: [
          {
            path: '/',
            guard: async () => {
              order.push('route /');
            },
            view: () => 'home',
          },
          { path: '/login', view: () => 'login' },
        ],
        notFound: { view: () => 'not found' },
      });
      await r.start();
      expect(r.current?.render()).to.equal('login');
      expect(order).to.deep.equal(['router /', 'router /login']);

      signedIn = true;
      order.length = 0;
      await r.navigate('/');
      expect(r.current?.render()).to.equal('home');
      expect(order).to.deep.equal(['router /', 'route /']);

      order.length = 0;
      await r.navigate('/missing');
      expect(r.current?.render()).to.equal('not found');
      expect(order).to.deep.equal(['router /missing']);
    });

    it('reports what a guard throws and keeps the view that was shown', async () => {
      const failure = new Error('guard failed');
      const r = create({
        routes: [
          home,
          {
            path: '/broken',
            guard: async () => {
              throw failure;
            },
            view: () => 'broken',
          },
          item,
        ],
      });
      await r.start();
      let caught: unknown;
      await r.navigate('/broken').catch((error: unknown) => {
        caught = error;
      });
      expect(caught).to.equal(failure);
      expect(r.current?.render()).to.equal('home');

      await r.navigate('/items/1');
      expect(r.current?.render()).to.equal('item 1');
    });

    it('stops a guard that redirects in a circle', async () => {
      let runs = 0;
      const r = create({
        routes: [
          home,
          {
            path: '/circle',
            guard: () => {
              runs++;
              return '/circle';
            },
            view: () => 'circle',
          },
        ],
      });
      await r.start();
      let caught: unknown;
      await r.navigate('/circle').catch((error: unknown) => {
        caught = error;
      });
      expect(caught).to.be.instanceOf(Error);
      expect((caught as Error).message).to.match(/redirects in a row/);
      expect(runs).to.be.lessThan(20);
      expect(r.current?.render()).to.equal('home');
    });
  });

  describe('lazy views', () => {
    it('waits for load before it shows the view', async () => {
      const loading = deferred();
      let loaded = false;
      const r = create({
        routes: [
          home,
          {
            path: '/lazy/:id',
            load: async ({ params, route }) => {
              expect(params).to.deep.equal({ id: '3' });
              expect(route?.path).to.equal('/lazy/:id');
              await loading.promise;
              loaded = true;
            },
            view: () => (loaded ? 'lazy' : 'shown too early'),
          },
        ],
      });
      await r.start();
      const done = r.navigate('/lazy/3');
      await tick();
      // The URL is the new one while the old view stays until the new one can be shown.
      expect(location.pathname).to.equal('/lazy/3');
      expect(r.current?.render()).to.equal('home');
      loading.resolve();
      await done;
      expect(r.current?.render()).to.equal('lazy');
    });

    it('loads the not-found view too', async () => {
      let loads = 0;
      const r = create({
        routes: [home],
        notFound: {
          load: async () => {
            loads++;
          },
          view: () => 'not found',
        },
      });
      await r.start();
      await r.navigate('/nowhere');
      expect(loads).to.equal(1);
      expect(r.current?.render()).to.equal('not found');
    });
  });

  describe('overlapping navigations', () => {
    it('never shows a navigation whose guard answers after a newer one started', async () => {
      const slow = deferred();
      let slowSignal: AbortSignal | undefined;
      let slowViews = 0;
      const shown: string[] = [];
      const r = create({
        routes: [
          home,
          item,
          {
            path: '/slow',
            guard: async ({ signal }) => {
              slowSignal = signal;
              await slow.promise;
            },
            view: () => {
              slowViews++;
              return 'slow';
            },
          },
        ],
      });
      await r.start();
      r.addEventListener('change', (event) =>
        shown.push((event as RouterChangeEvent<string>).match.url.pathname),
      );

      const first = r.navigate('/slow');
      await tick();
      expect(slowSignal?.aborted).to.equal(false);
      await r.navigate('/items/1');
      expect(slowSignal?.aborted).to.equal(true);
      expect(r.current?.render()).to.equal('item 1');

      slow.resolve();
      await first;
      await tick();
      expect(shown).to.deep.equal(['/items/1']);
      expect(r.current?.render()).to.equal('item 1');
      expect(slowViews).to.equal(0);
      expect(location.pathname).to.equal('/items/1');
    });

    it('never shows a navigation whose load ends after a newer one started', async () => {
      const slow = deferred();
      const shown: string[] = [];
      const r = create({
        routes: [home, item, { path: '/slow', load: () => slow.promise, view: () => 'slow' }],
      });
      await r.start();
      r.addEventListener('change', (event) =>
        shown.push((event as RouterChangeEvent<string>).match.url.pathname),
      );

      const first = r.navigate('/slow');
      await tick();
      const second = r.navigate('/items/2');
      slow.resolve();
      await Promise.all([first, second]);
      await tick();
      expect(shown).to.deep.equal(['/items/2']);
      expect(r.current?.render()).to.equal('item 2');
    });

    it('does not redirect for a guard that answers after a newer navigation started', async () => {
      const slow = deferred();
      const r = create({
        routes: [
          home,
          item,
          { path: '/login', view: () => 'login' },
          {
            path: '/slow',
            guard: async () => {
              await slow.promise;
              return '/login';
            },
            view: () => 'slow',
          },
        ],
      });
      await r.start();
      const first = r.navigate('/slow');
      await tick();
      await r.navigate('/items/1');
      slow.resolve();
      await first;
      await tick();
      await r.settled;
      expect(r.current?.render()).to.equal('item 1');
      expect(location.pathname).to.equal('/items/1');
    });

    it('ignores what a replaced navigation throws', async () => {
      const slow = deferred();
      const r = create({
        routes: [
          home,
          item,
          {
            path: '/slow',
            load: async () => {
              await slow.promise;
              throw new Error('too late to matter');
            },
            view: () => 'slow',
          },
        ],
      });
      await r.start();
      const first = r.navigate('/slow');
      await tick();
      await r.navigate('/items/1');
      slow.resolve();
      await first;
      await tick();
      expect(r.current?.render()).to.equal('item 1');
    });
  });

  describe('first load', () => {
    it('routes the URL the page is at, with its parameters and query string', async () => {
      history.replaceState(null, '', '/items/42?tab=parts');
      const r = create({ routes: [home, item] });
      expect(r.current).to.equal(null);
      await r.start();
      expect(r.current?.params).to.deep.equal({ id: '42' });
      expect(r.current?.url.searchParams.get('tab')).to.equal('parts');
      expect(r.current?.render()).to.equal('item 42');
    });

    it('runs guards and load for the first URL, and follows a redirect', async () => {
      history.replaceState(null, '', '/account');
      const steps: string[] = [];
      const r = create({
        guard: ({ url }) => {
          steps.push(`guard ${url.pathname}`);
        },
        routes: [
          {
            path: '/login',
            load: async () => {
              steps.push('load /login');
            },
            view: () => 'login',
          },
          { path: '/account', guard: async () => '/login', view: () => 'account' },
        ],
      });
      const entries = navigation.entries().length;
      await r.start();
      expect(steps).to.deep.equal(['guard /account', 'guard /login', 'load /login']);
      expect(r.current?.render()).to.equal('login');
      expect(location.pathname).to.equal('/login');
      expect(navigation.entries().length).to.equal(entries);
    });

    it('shows the not-found route for an unknown first URL', async () => {
      history.replaceState(null, '', '/unknown');
      const r = create({ routes: [home], notFound: { view: () => 'not found' } });
      await r.start();
      expect(r.current?.render()).to.equal('not found');
    });

    it('gives way to a navigation that starts before the first one is shown', async () => {
      history.replaceState(null, '', '/slow');
      const slow = deferred();
      const shown: string[] = [];
      const r = create({
        routes: [home, item, { path: '/slow', load: () => slow.promise, view: () => 'slow' }],
      });
      r.addEventListener('change', (event) =>
        shown.push((event as RouterChangeEvent<string>).match.url.pathname),
      );
      const started = r.start();
      await tick();
      await r.navigate('/items/1');
      slow.resolve();
      await started;
      await tick();
      expect(shown).to.deep.equal(['/items/1']);
      expect(r.current?.render()).to.equal('item 1');
    });

    it('rejects start() with what the first navigation throws', async () => {
      const failure = new Error('load failed');
      const r = create({
        routes: [
          {
            path: '/',
            load: async () => {
              throw failure;
            },
            view: () => 'home',
          },
        ],
      });
      let caught: unknown;
      await r.start().catch((error: unknown) => {
        caught = error;
      });
      expect(caught).to.equal(failure);
      expect(r.current).to.equal(null);
    });
  });

  describe('browser navigations', () => {
    it('follows Back and Forward', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      await r.navigate('/items/1');
      await r.navigate('/items/2');

      await navigation.back().finished;
      await r.settled;
      expect(location.pathname).to.equal('/items/1');
      expect(r.current?.render()).to.equal('item 1');

      await navigation.forward().finished;
      await r.settled;
      expect(location.pathname).to.equal('/items/2');
      expect(r.current?.render()).to.equal('item 2');

      history.back();
      await new Promise((resolve) => r.addEventListener('change', resolve, { once: true }));
      expect(r.current?.render()).to.equal('item 1');
    });

    it('routes a click on a link', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      const link = document.createElement('a');
      link.href = '/items/9?from=link';
      link.textContent = 'Item 9';
      document.body.append(link);
      try {
        link.click();
        await r.settled;
        expect(location.pathname + location.search).to.equal('/items/9?from=link');
        expect(r.current?.render()).to.equal('item 9');
      } finally {
        link.remove();
      }
    });

    it('routes history.pushState', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      history.pushState(null, '', '/items/5');
      await r.settled;
      expect(r.current?.render()).to.equal('item 5');
    });

    it('leaves a move to a fragment of the same page to the browser', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      await r.navigate('/items/1');
      const shown = r.current;
      let changes = 0;
      r.addEventListener('change', () => changes++);
      location.hash = 'details';
      await tick();
      await r.settled;
      expect(location.hash).to.equal('#details');
      expect(changes).to.equal(0);
      expect(r.current).to.equal(shown);
    });

    it('still shows a navigation when the fragment changes while it is pending', async () => {
      const slow = deferred();
      const r = create({
        routes: [home, item, { path: '/slow', guard: () => slow.promise, view: () => 'slow' }],
      });
      await r.start();
      const first = r.navigate('/slow');
      await tick();
      location.hash = 'part';
      await tick();
      slow.resolve();
      await first;
      await r.settled;
      expect(location.pathname + location.hash).to.equal('/slow#part');
      expect(r.current?.url.pathname).to.equal('/slow');
      expect(r.current?.url.hash).to.equal('#part');
      expect(r.current?.render()).to.equal('slow');
    });

    it('stops routing after stop()', async () => {
      const r = create({ routes: [home, item] });
      await r.start();
      expect(r.started).to.equal(true);
      r.stop();
      expect(r.started).to.equal(false);
      history.pushState(null, '', '/items/5');
      await tick();
      expect(r.current?.render()).to.equal('home');
      expect(() => r.navigate('/items/6')).to.throw(/before start/);
    });
  });

  describe('without the Navigation API', () => {
    it('fails with a clear error', () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'navigation')!;
      Object.defineProperty(window, 'navigation', { value: undefined, configurable: true });
      try {
        const r = create({ routes: [home] });
        expect(() => r.start()).to.throw(/Navigation API/);
        expect(r.started).to.equal(false);
      } finally {
        Object.defineProperty(window, 'navigation', descriptor);
      }
      // Not `expect(window.navigation)`: the assertion library would walk the whole object.
      expect(typeof window.navigation).to.equal('object');
    });
  });
});
