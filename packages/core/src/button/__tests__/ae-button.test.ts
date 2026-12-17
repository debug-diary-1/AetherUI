import { expect, fixture, html, oneEvent } from '@open-wc/testing';
import { type AeButton, defineAeButton } from '../index.js';

defineAeButton();

describe('ae-button', () => {
  it('renders its public variants onto a native button', async () => {
    const element = await fixture<AeButton>(html`
      <ae-button variant="secondary" size="lg">Save</ae-button>
    `);

    expect(element.variant).to.equal('secondary');
    expect(element.size).to.equal('lg');
    expect(element.shadowRoot!.querySelector('button')).to.exist;
  });

  it('emits the standardized action event', async () => {
    const element = await fixture<AeButton>(html`<ae-button>Save</ae-button>`);
    const clicked = oneEvent(element, 'ae-button-click');

    element.shadowRoot!.querySelector<HTMLButtonElement>('button')!.click();
    const event = (await clicked) as CustomEvent<{ sourceEvent: Event }>;

    expect(event.detail.sourceEvent).to.be.instanceOf(Event);
  });

  it('does not emit actions while disabled', async () => {
    const element = await fixture<AeButton>(html`<ae-button disabled>Save</ae-button>`);
    let actions = 0;
    element.addEventListener('ae-button-click', () => actions++);

    element.shadowRoot!.querySelector<HTMLButtonElement>('button')!.click();

    expect(actions).to.equal(0);
  });

  it('names the inner button from the host aria-label', async () => {
    const element = await fixture<AeButton>(html`
      <ae-button aria-label="Settings"><svg slot="icon" aria-hidden="true"></svg></ae-button>
    `);
    const inner = element.shadowRoot!.querySelector('button')!;

    expect(inner.getAttribute('aria-label')).to.equal('Settings');
    await expect(element).to.be.accessible();

    element.setAttribute('aria-label', 'Preferences');
    await element.updateComplete;
    expect(inner.getAttribute('aria-label')).to.equal('Preferences');

    element.removeAttribute('aria-label');
    await element.updateComplete;
    expect(inner.hasAttribute('aria-label')).to.be.false;
  });

  it('reflects an ariaLabel property onto the host', async () => {
    const element = document.createElement('ae-button') as AeButton;
    element.ariaLabel = 'Close';
    await fixture(html`${element}`);
    await element.updateComplete;

    expect(element.getAttribute('aria-label')).to.equal('Close');
  });

  describe('aria-labelledby', () => {
    const labelled = () =>
      fixture<HTMLElement>(html`
        <div>
          <span id="first">Delete</span>
          <span id="second">Report</span>
          <ae-button aria-labelledby="first second">
            <svg slot="icon" aria-hidden="true"></svg>
          </ae-button>
        </div>
      `);
    const parts = (root: HTMLElement) => {
      const host = root.querySelector<AeButton>('ae-button')!;
      return { host, inner: host.shadowRoot!.querySelector('button')! };
    };

    it('names the inner button from the referenced elements', async () => {
      const root = await labelled();
      const { host, inner } = parts(root);

      expect(inner.getAttribute('aria-label')).to.equal('Delete Report');
      expect(inner.ariaLabelledByElements?.map((element) => element.id)).to.deep.equal([
        'first',
        'second',
      ]);
      await expect(host).to.be.accessible();
    });

    it('follows changes to the attribute and falls back to aria-label', async () => {
      const root = await labelled();
      const { host, inner } = parts(root);

      host.setAttribute('aria-labelledby', 'second');
      await host.updateComplete;
      expect(inner.getAttribute('aria-label')).to.equal('Report');
      expect(inner.ariaLabelledByElements?.length).to.equal(1);

      host.setAttribute('aria-label', 'Close');
      host.setAttribute('aria-labelledby', 'missing');
      await host.updateComplete;
      expect(inner.getAttribute('aria-label')).to.equal('Close');
      expect(inner.ariaLabelledByElements ?? []).to.have.length(0);

      host.removeAttribute('aria-label');
      host.removeAttribute('aria-labelledby');
      await host.updateComplete;
      expect(inner.hasAttribute('aria-label')).to.be.false;
    });

    it('resolves labels again when the button is moved', async () => {
      const root = await labelled();
      const { host, inner } = parts(root);
      const target = document.createElement('div');
      const shadow = target.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<span id="first">Archive</span>';
      root.append(target);
      shadow.append(host);
      await host.updateComplete;
      expect(inner.getAttribute('aria-label')).to.equal('Archive');
    });
  });
});
