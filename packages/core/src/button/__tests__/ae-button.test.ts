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
});
