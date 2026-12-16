import { html, fixture, expect } from '@open-wc/testing';
import { AeCheckbox } from '../ae-checkbox.js';
import '../ae-checkbox.js';

describe('ae-checkbox', () => {
  it('renders with default properties', async () => {
    const el = await fixture<AeCheckbox>(html`<ae-checkbox></ae-checkbox>`);
    expect(el.checked).to.be.false;
    expect(el.indeterminate).to.be.false;
    expect(el.disabled).to.be.false;
  });

  it('reflects ARIA state via ElementInternals', async () => {
    const el = await fixture<AeCheckbox>(html`<ae-checkbox checked></ae-checkbox>`);
    expect((el as unknown as { _internals: ElementInternals })._internals.role).to.equal(
      'checkbox',
    );
    expect((el as unknown as { _internals: ElementInternals })._internals.ariaChecked).to.equal(
      'true',
    );
  });

  describe('keyboard accessibility', () => {
    const press = (el: Element, key: string) => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      el.dispatchEvent(event);
      return event;
    };

    it('is registered', () => {
      expect(customElements.get('ae-checkbox')).to.exist;
    });

    it('is accessible in each state', async () => {
      for (const template of [
        html`<ae-checkbox>Accept</ae-checkbox>`,
        html`<ae-checkbox checked>Accept</ae-checkbox>`,
        html`<ae-checkbox indeterminate>Accept</ae-checkbox>`,
        html`<ae-checkbox disabled>Accept</ae-checkbox>`,
      ]) {
        const el = await fixture<AeCheckbox>(template);
        await expect(el).to.be.accessible();
      }
    });

    it('is a tab stop and takes focus on the host, which carries the role', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox>Accept</ae-checkbox>`);

      expect(el.getAttribute('tabindex')).to.equal('0');
      el.focus();
      expect(document.activeElement).to.equal(el);
      expect(el.shadowRoot!.activeElement).to.equal(null);
    });

    it('keeps a provided tabindex', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox tabindex="-1">Accept</ae-checkbox>`);
      expect(el.getAttribute('tabindex')).to.equal('-1');
    });

    it('is not a tab stop while disabled', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox disabled>Accept</ae-checkbox>`);
      expect(el.hasAttribute('tabindex')).to.be.false;

      el.disabled = false;
      await el.updateComplete;
      expect(el.getAttribute('tabindex')).to.equal('0');

      el.disabled = true;
      await el.updateComplete;
      expect(el.hasAttribute('tabindex')).to.be.false;
    });

    it('keeps the native input out of focus order and the accessibility tree', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox></ae-checkbox>`);
      const inner = el.shadowRoot!.querySelector('input[type="checkbox"]') as HTMLInputElement;

      expect(inner.inert).to.be.true;
      expect(inner.getAttribute('aria-hidden')).to.equal('true');
    });

    it('toggles with Space and reports the change once', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox>Accept</ae-checkbox>`);
      const details: unknown[] = [];
      el.addEventListener('ae-checkbox-change', (e) => details.push((e as CustomEvent).detail));

      const event = press(el, ' ');
      await el.updateComplete;

      expect(event.defaultPrevented).to.be.true;
      expect(el.checked).to.be.true;
      expect(details).to.deep.equal([{ checked: true, indeterminate: false }]);

      press(el, ' ');
      await el.updateComplete;
      expect(el.checked).to.be.false;
    });

    it('toggles on click and clears indeterminate', async () => {
      const el = await fixture<AeCheckbox>(html`<ae-checkbox indeterminate>All</ae-checkbox>`);
      const details: unknown[] = [];
      el.addEventListener('ae-checkbox-change', (e) => details.push((e as CustomEvent).detail));

      el.click();
      await el.updateComplete;

      expect(el.checked).to.be.true;
      expect(el.indeterminate).to.be.false;
      expect(details).to.have.lengthOf(1);
      const inner = el.shadowRoot!.querySelector('input')!;
      expect(inner.checked).to.be.true;
    });

    it('ignores click and keys while disabled, and leaves other keys alone', async () => {
      const disabled = await fixture<AeCheckbox>(html`<ae-checkbox disabled>A</ae-checkbox>`);
      disabled.click();
      press(disabled, ' ');
      expect(disabled.checked).to.be.false;

      const el = await fixture<AeCheckbox>(html`<ae-checkbox>A</ae-checkbox>`);
      expect(press(el, 'Tab').defaultPrevented).to.be.false;
      expect(el.checked).to.be.false;
    });
  });
});
