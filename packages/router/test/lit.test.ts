import { expect, fixture } from '@open-wc/testing';
import { LitElement, html } from 'lit';

import { Router } from '../src/index.js';
import { RouterController, outlet } from '../src/lit.js';

let created = 0;

class TestItemView extends LitElement {
  static properties = { itemId: {}, tab: {} };
  declare itemId: string;
  declare tab: string;
  readonly serial = ++created;

  render() {
    return html`<p>Item ${this.itemId} ${this.tab}</p>
      <a href="/items/next">Next</a>`;
  }
}
customElements.define('test-item-view', TestItemView);

function routes() {
  return new Router({
    routes: [
      { path: '/', view: () => html`<h1>Home</h1>` },
      {
        path: '/items/:id',
        view: ({ params, url }) =>
          html`<test-item-view
            .itemId=${params.id}
            .tab=${url.searchParams.get('tab') ?? ''}
          ></test-item-view>`,
      },
    ],
    notFound: { view: ({ url }) => html`<h1>Nothing at ${url.pathname}</h1>` },
  });
}

let router = routes();

class TestShell extends LitElement {
  readonly routes = new RouterController(this, router);

  render() {
    return html`<main>${this.routes.outlet()}</main>`;
  }
}
customElements.define('test-shell', TestShell);

describe('Lit integration', () => {
  const original = location.href;
  let shell: TestShell;

  const view = () => shell.shadowRoot!.querySelector<TestItemView>('test-item-view');
  const text = () => shell.shadowRoot!.querySelector('main')!.textContent!.trim();
  async function go(to: string): Promise<void> {
    await router.navigate(to);
    await shell.updateComplete;
  }

  beforeEach(async () => {
    history.replaceState(null, '', '/');
    router = routes();
    shell = await fixture<TestShell>(html`<test-shell></test-shell>`);
  });

  afterEach(() => {
    router.stop();
    history.replaceState(null, '', original);
  });

  it('renders nothing before the first navigation and the first view after it', async () => {
    expect(shell.routes.match).to.equal(null);
    expect(text()).to.equal('');
    await router.start();
    await shell.updateComplete;
    expect(text()).to.equal('Home');
    expect(shell.routes.match).to.equal(router.current);
  });

  it('passes route parameters to the view', async () => {
    await router.start();
    await go('/items/7');
    expect(view()!.itemId).to.equal('7');
    await view()!.updateComplete;
    expect(view()!.shadowRoot!.querySelector('p')!.textContent).to.contain('Item 7');
  });

  it('creates a new view element when only a parameter changes', async () => {
    await router.start();
    await go('/items/1');
    const first = view()!;
    expect(first.itemId).to.equal('1');

    await go('/items/2');
    const second = view()!;
    expect(second).to.not.equal(first);
    expect(second.serial).to.be.greaterThan(first.serial);
    expect(second.itemId).to.equal('2');
    expect(first.isConnected).to.equal(false);
    // The old element was not given the new parameter on its way out.
    expect(first.itemId).to.equal('1');
    expect(shell.shadowRoot!.querySelectorAll('test-item-view')).to.have.length(1);
  });

  it('keeps the view element when only the query string changes', async () => {
    await router.start();
    await go('/items/1');
    const first = view()!;
    await go('/items/1?tab=parts');
    expect(view()).to.equal(first);
    expect(first.tab).to.equal('parts');
  });

  it('routes a click on a link inside a shadow tree', async () => {
    await router.start();
    await go('/items/1');
    const first = view()!;
    await first.updateComplete;
    first.shadowRoot!.querySelector('a')!.click();
    await router.settled;
    await shell.updateComplete;
    expect(location.pathname).to.equal('/items/next');
    expect(view()!.itemId).to.equal('next');
    expect(view()).to.not.equal(first);
  });

  it('renders the not-found view', async () => {
    await router.start();
    await go('/nowhere');
    expect(text()).to.equal('Nothing at /nowhere');
  });

  it('follows Back to the earlier view', async () => {
    await router.start();
    await go('/items/1');
    await go('/items/2');
    await navigation.back().finished;
    await router.settled;
    await shell.updateComplete;
    expect(view()!.itemId).to.equal('1');
  });

  it('shows the current route when the host connects after a navigation', async () => {
    await router.start();
    shell.remove();
    await router.navigate('/items/3');
    document.body.append(shell);
    await shell.updateComplete;
    expect(view()!.itemId).to.equal('3');
    shell.remove();
  });

  it('renders a match without a controller', async () => {
    await router.start();
    await router.navigate('/items/4');
    const host = await fixture(html`<div>${outlet(router.current)}</div>`);
    expect(host.querySelector<TestItemView>('test-item-view')!.itemId).to.equal('4');
    const empty = await fixture(html`<div>${outlet(null)}</div>`);
    expect(empty.childElementCount).to.equal(0);
  });
});
