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

  describe('in a form', () => {
    const formWith = async (button: unknown) => {
      const form = await fixture<HTMLFormElement>(
        html`<form><input name="city" required value="Oslo" />${button}</form>`,
      );
      let submits = 0;
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        submits += 1;
      });
      const el = form.querySelector('ae-button')!;
      const click = () => el.shadowRoot!.querySelector('button')!.click();
      return { form, el, click, submits: () => submits };
    };

    it('does not submit when a listener disables the button', async () => {
      const { el, click, submits } = await formWith(
        html`<ae-button type="submit">Save</ae-button>`,
      );
      await el.updateComplete;
      el.addEventListener('ae-button-click', () => (el.disabled = true));
      click();
      expect(submits()).to.equal(0);
    });

    it('submits and resets a form whose controls hide those methods by name', async () => {
      const { form, el, click, submits } = await formWith(
        html`<input type="hidden" name="requestSubmit" /><ae-button type="submit">Save</ae-button
          ><ae-button id="reset" type="reset">Reset</ae-button>`,
      );
      await el.updateComplete;
      click();
      expect(submits()).to.equal(1);

      const city = form.querySelector<HTMLInputElement>('input[name="city"]')!;
      city.value = 'Bergen';
      const reset = form.querySelector<HTMLElement>('#reset')!;
      await (reset as unknown as { updateComplete: Promise<unknown> }).updateComplete;
      reset.shadowRoot!.querySelector('button')!.click();
      expect(city.value).to.equal('Oslo');
    });

    it('does nothing to the form by default', async () => {
      const { el, click, submits } = await formWith(html`<ae-button>Save</ae-button>`);
      expect(el.type).to.equal('button');
      click();
      expect(submits()).to.equal(0);
    });

    it('submits the form with type="submit"', async () => {
      const { click, submits } = await formWith(html`<ae-button type="submit">Save</ae-button>`);
      click();
      expect(submits()).to.equal(1);
    });

    it('does not submit an invalid form', async () => {
      const { form, click, submits } = await formWith(
        html`<ae-button type="submit">Save</ae-button>`,
      );
      form.querySelector('input')!.value = '';
      click();
      expect(submits()).to.equal(0);
    });

    it('resets the form with type="reset"', async () => {
      const { form, click } = await formWith(html`<ae-button type="reset">Reset</ae-button>`);
      const input = form.querySelector('input')!;
      input.value = 'Bergen';
      click();
      expect(input.value).to.equal('Oslo');
    });

    it('does not submit while disabled, or inside a disabled fieldset', async () => {
      const disabled = await formWith(html`<ae-button type="submit" disabled>Save</ae-button>`);
      disabled.click();
      expect(disabled.submits()).to.equal(0);

      const inFieldset = await formWith(
        html`<fieldset disabled><ae-button type="submit">Save</ae-button></fieldset>`,
      );
      inFieldset.click();
      expect(inFieldset.submits()).to.equal(0);
    });

    it('does not submit when ae-button-click is cancelled', async () => {
      const { el, click, submits } = await formWith(
        html`<ae-button type="submit">Save</ae-button>`,
      );
      el.addEventListener('ae-button-click', (event) => event.preventDefault());
      click();
      expect(submits()).to.equal(0);
    });

    it('submits the form named by the form attribute', async () => {
      const wrapper = await fixture<HTMLDivElement>(
        html`<div>
          <form id="outside-form"></form>
          <ae-button type="submit" form="outside-form">Save</ae-button>
        </div>`,
      );
      let submits = 0;
      wrapper.querySelector('form')!.addEventListener('submit', (event) => {
        event.preventDefault();
        submits += 1;
      });
      wrapper.querySelector('ae-button')!.shadowRoot!.querySelector('button')!.click();
      expect(submits).to.equal(1);
    });
  });
});
