import { html, fixture, expect, oneEvent } from '@open-wc/testing';
import { AeInput } from '../ae-input.js';
import '../ae-input.js';
import { type AeButton, defineAeButton } from '../../button/index.js';
import {
  getComponentStyles,
  assertNoHardcodedColors,
  assertCSSVariablesUsed,
} from '../../test-utils/theme-test-helpers.js';

defineAeButton();

describe('ae-input', () => {
  it('has correct default properties', async () => {
    const el = await fixture<AeInput>(html`<ae-input></ae-input>`);

    expect(el.type).to.equal('text');
    expect(el.value).to.equal('');
    expect(el.placeholder).to.equal('');
    expect(el.disabled).to.be.false;
    expect(el.readonly).to.be.false;
    expect(el.required).to.be.false;
  });

  it('sets properties from attributes', async () => {
    const el = await fixture<AeInput>(html`
      <ae-input
        type="email"
        value="test@example.com"
        placeholder="Enter email"
        required
        disabled
      ></ae-input>
    `);

    expect(el.type).to.equal('email');
    expect(el.value).to.equal('test@example.com');
    expect(el.placeholder).to.equal('Enter email');
    expect(el.required).to.be.true;
    expect(el.disabled).to.be.true;
  });

  it('renders label when provided', async () => {
    const el = await fixture<AeInput>(html` <ae-input label="Username"></ae-input> `);

    const label = el.shadowRoot!.querySelector('label');
    expect(label).to.exist;
    expect(label!.textContent).to.include('Username');
  });

  it('shows required indicator when required', async () => {
    const el = await fixture<AeInput>(html` <ae-input label="Email" required></ae-input> `);

    const requiredIndicator = el.shadowRoot!.querySelector('.required-indicator');
    expect(requiredIndicator).to.exist;
  });

  it('renders helper text when provided', async () => {
    const el = await fixture<AeInput>(html`
      <ae-input help-text="Enter your username"></ae-input>
    `);

    const helperText = el.shadowRoot!.querySelector('[part="help-text"]');
    expect(helperText).to.exist;
    expect(helperText!.textContent).to.include('Enter your username');
  });

  it('renders error message when provided', async () => {
    const el = await fixture<AeInput>(html` <ae-input error="This field is required"></ae-input> `);

    await el.updateComplete;

    const errorMessage = el.shadowRoot!.querySelector('[part="error-text"]');
    expect(errorMessage).to.exist;
    expect(errorMessage!.textContent).to.include('This field is required');
  });

  it('emits ae-input-input event on input', async () => {
    const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
    const input = el.shadowRoot!.querySelector('input')!;

    setTimeout(() => {
      input.value = 'test';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const event = await oneEvent(el, 'ae-input-input');
    expect(event).to.exist;
  });

  it('emits ae-input-change event on change', async () => {
    const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
    const input = el.shadowRoot!.querySelector('input')!;

    setTimeout(() => {
      input.value = 'test';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const event = await oneEvent(el, 'ae-input-change');
    expect(event).to.exist;
  });

  it('disables the input when disabled property is true', async () => {
    const el = await fixture<AeInput>(html`<ae-input disabled></ae-input>`);
    const input = el.shadowRoot!.querySelector('input')!;

    expect(input.disabled).to.be.true;
  });

  it('makes input readonly when readonly property is true', async () => {
    const el = await fixture<AeInput>(html`<ae-input readonly></ae-input>`);
    const input = el.shadowRoot!.querySelector('input')!;

    expect(input.readOnly).to.be.true;
  });

  it('applies error class when error is provided', async () => {
    const el = await fixture<AeInput>(html`<ae-input error="Invalid"></ae-input>`);
    const wrapper = el.shadowRoot!.querySelector('.input-wrapper')!;

    expect(wrapper.classList.contains('error')).to.be.true;
  });

  it('renders prefix slot content', async () => {
    const el = await fixture<AeInput>(html`
      <ae-input>
        <span slot="prefix">$</span>
      </ae-input>
    `);

    const prefixSlot = el.shadowRoot!.querySelector('slot[name="prefix"]');
    expect(prefixSlot).to.exist;
  });

  it('renders suffix slot content', async () => {
    const el = await fixture<AeInput>(html`
      <ae-input>
        <span slot="suffix">.com</span>
      </ae-input>
    `);

    const suffixSlot = el.shadowRoot!.querySelector('slot[name="suffix"]');
    expect(suffixSlot).to.exist;
  });

  it('validates required field', async () => {
    const el = await fixture<AeInput>(html`<ae-input required></ae-input>`);
    await el.updateComplete;

    expect(el.checkValidity()).to.be.false;

    el.value = 'test';
    await el.updateComplete;

    expect(el.checkValidity()).to.be.true;
  });

  it('participates in form submission', async () => {
    const form = await fixture<HTMLFormElement>(html`
      <form>
        <ae-input name="username" value="john"></ae-input>
      </form>
    `);

    const el = form.querySelector('ae-input') as AeInput;
    await el.updateComplete;

    const formData = new FormData(form);
    expect(formData.get('username')).to.equal('john');
  });

  describe('Enter in a form', () => {
    const formWith = async (content: unknown) => {
      const form = await fixture<HTMLFormElement>(html`<form>${content}</form>`);
      const submitters: (HTMLElement | null)[] = [];
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        submitters.push(event.submitter);
      });
      const el = form.querySelector('ae-input') as AeInput;
      await el.updateComplete;
      const press = (init: KeyboardEventInit = {}) =>
        el.shadowRoot!.querySelector('input')!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            composed: true,
            cancelable: true,
            ...init,
          }),
        );
      return { form, el, press, submitters };
    };

    it('leaves the form alone with no-submit-on-enter', async () => {
      const alone = await formWith(
        html`<ae-input name="q" value="tea" no-submit-on-enter></ae-input>`,
      );
      alone.press();
      expect(alone.submitters).to.deep.equal([]);

      const withButton = await formWith(
        html`<ae-input name="q" no-submit-on-enter></ae-input><button id="go">Go</button>`,
      );
      let clicks = 0;
      withButton.form.querySelector('#go')!.addEventListener('click', () => clicks++);
      withButton.press();
      expect(clicks).to.equal(0);
      expect(withButton.submitters).to.deep.equal([]);

      withButton.el.noSubmitOnEnter = false;
      withButton.press();
      expect(withButton.submitters).to.have.length(1);
    });

    it('submits the form', async () => {
      const { press, submitters } = await formWith(
        html`<ae-input name="q" value="tea"></ae-input>`,
      );
      press();
      expect(submitters).to.deep.equal([null]);
    });

    it('submits through the first native submit button', async () => {
      const { form, press, submitters } = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><button name="go">Go</button>`,
      );
      press();
      expect(submitters).to.deep.equal([form.querySelector('button')]);
    });

    it('does not submit an invalid form, a disabled submit button, or another key', async () => {
      const invalid = await formWith(html`<ae-input name="q" required></ae-input>`);
      invalid.press();
      expect(invalid.submitters).to.deep.equal([]);

      const disabled = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><button disabled>Go</button>`,
      );
      disabled.press();
      expect(disabled.submitters).to.deep.equal([]);

      const other = await formWith(html`<ae-input name="q" value="tea"></ae-input>`);
      other.press({ key: 'a' });
      other.press({ key: 'Enter', isComposing: true });
      expect(other.submitters).to.deep.equal([]);
    });

    it('does not submit when a capturing listener cancels the key', async () => {
      const { el, press, submitters } = await formWith(
        html`<ae-input name="q" value="tea"></ae-input>`,
      );
      el.addEventListener('keydown', (event) => event.preventDefault(), { capture: true });
      press();
      expect(submitters).to.deep.equal([]);
    });

    it('activates the submit button, so its click listeners run and can cancel', async () => {
      const native = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><button>Go</button>`,
      );
      let clicks = 0;
      native.form.querySelector('button')!.addEventListener('click', (event) => {
        clicks += 1;
        event.preventDefault();
      });
      native.press();
      expect(clicks).to.equal(1);
      expect(native.submitters).to.deep.equal([]);

      const custom = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><ae-button type="submit">Go</ae-button>`,
      );
      const button = custom.form.querySelector('ae-button') as AeButton;
      await button.updateComplete;
      let actions = 0;
      custom.press();
      expect(custom.submitters).to.have.length(1);
      button.addEventListener('ae-button-click', (event) => {
        actions += 1;
        event.preventDefault();
      });
      custom.press();
      expect(actions).to.equal(1);
      expect(custom.submitters).to.have.length(1);
    });

    it('stops at a disabled image button that comes first', async () => {
      const { press, submitters } = await formWith(
        html`<ae-input name="q" value="tea"></ae-input
          ><input type="image" alt="Go" disabled /><button>Save</button>`,
      );
      press();
      expect(submitters).to.deep.equal([]);
    });

    it('without a submit button, submits only a form with one text field', async () => {
      const two = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><input name="a" /><input name="b" />`,
      );
      two.press();
      expect(two.submitters).to.deep.equal([]);

      const pair = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><ae-input name="r"></ae-input>`,
      );
      pair.press();
      expect(pair.submitters).to.deep.equal([]);

      const withCheckbox = await formWith(
        html`<ae-input name="q" value="tea"></ae-input><input type="checkbox" name="c" />`,
      );
      withCheckbox.press();
      expect(withCheckbox.submitters).to.deep.equal([null]);
    });

    it('submits a form whose controls are named requestSubmit and getRootNode', async () => {
      const { press, submitters } = await formWith(
        html`<ae-input name="q" value="tea"></ae-input
          ><input type="hidden" name="requestSubmit" /><input type="hidden" name="getRootNode" />`,
      );
      press();
      expect(submitters).to.deep.equal([null]);
    });

    it('does nothing outside a form', async () => {
      const el = await fixture<AeInput>(html`<ae-input value="tea"></ae-input>`);
      el.shadowRoot!.querySelector('input')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      expect(el.value).to.equal('tea');
    });
  });

  it('updates form validity when type and step change', async () => {
    const form = await fixture<HTMLFormElement>(html`
      <form><ae-input name="value" value="not-an-email"></ae-input></form>
    `);
    const el = form.querySelector('ae-input') as AeInput;
    await el.updateComplete;
    expect(form.checkValidity()).to.be.true;
    el.type = 'email';
    await el.updateComplete;
    expect(el.checkValidity()).to.be.false;
    expect(form.checkValidity()).to.be.false;
    el.type = 'text';
    await el.updateComplete;
    expect(form.checkValidity()).to.be.true;

    el.type = 'number';
    el.value = '3';
    el.min = 0;
    el.step = 1;
    await el.updateComplete;
    expect(form.checkValidity()).to.be.true;
    el.step = 2;
    await el.updateComplete;
    expect(form.checkValidity()).to.be.false;
    el.step = 1;
    await el.updateComplete;
    expect(form.checkValidity()).to.be.true;
  });

  it('submits empty strings and omits disabled inputs', async () => {
    const form = await fixture<HTMLFormElement>(html`
      <form><ae-input name="value"></ae-input></form>
    `);
    const el = form.querySelector('ae-input') as AeInput;
    await el.updateComplete;
    expect([...new FormData(form)]).to.deep.equal([['value', '']]);
    el.value = 'saved';
    await el.updateComplete;
    el.value = '';
    await el.updateComplete;
    expect([...new FormData(form)]).to.deep.equal([['value', '']]);
    el.disabled = true;
    await el.updateComplete;
    expect([...new FormData(form)]).to.deep.equal([]);
  });

  it('uses ifDefined for optional attributes', async () => {
    const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
    const input = el.shadowRoot!.querySelector('input')!;

    // These attributes should not exist when undefined
    expect(input.hasAttribute('minlength')).to.be.false;
    expect(input.hasAttribute('maxlength')).to.be.false;
    expect(input.hasAttribute('pattern')).to.be.false;
  });

  describe('Theme Integration', () => {
    it('uses CSS variables for input styling', async () => {
      const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
      const stylesText = getComponentStyles(el);

      // Check that theme variables are used
      assertCSSVariablesUsed(
        stylesText,
        ['--ae-input-border', '--ae-input-bg', '--ae-input-color', '--ae-input-focus-ring'],
        'Input',
      );
    });

    it('does not have hardcoded color fallbacks', async () => {
      const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
      const stylesText = getComponentStyles(el);

      // Ensure no hardcoded colors in styles
      assertNoHardcodedColors(stylesText, { componentName: 'Input' });
    });

    it('computed styles exist at runtime', async () => {
      const el = await fixture<AeInput>(html`<ae-input></ae-input>`);
      await el.updateComplete;

      const wrapper = el.shadowRoot!.querySelector('.input-wrapper');
      expect(wrapper).to.exist;

      const styles = window.getComputedStyle(wrapper!);
      expect(styles.borderColor).to.exist;
    });
  });
});
