import { html, fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import { AePopover } from '../ae-popover.js';
import '../ae-popover.js';
import '../../button/ae-button.js';

describe('ae-popover', () => {
  it('has correct default properties', async () => {
    const el = await fixture<AePopover>(html`<ae-popover></ae-popover>`);

    expect(el.open).to.be.false;
    expect(el.trigger).to.equal('click');
    expect(el.placement).to.equal('bottom');
    expect(el.arrow).to.be.true;
    expect(el.offset).to.equal(8);
    expect(el.closeOnClickOutside).to.be.true;
  });

  it('sets properties from attributes', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover open trigger="hover" placement="top" offset="12"></ae-popover>
    `);

    expect(el.open).to.be.true;
    expect(el.trigger).to.equal('hover');
    expect(el.placement).to.equal('top');
    expect(el.offset).to.equal(12);
  });

  it('renders trigger slot', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    const triggerSlot = el.shadowRoot!.querySelector('slot[name="trigger"]');
    expect(triggerSlot).to.exist;
  });

  it('renders content when open', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover open>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    const content = el.shadowRoot!.querySelector('[part="popover"]');
    expect(content).to.exist;
  });

  it('does not render content when closed', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    const content = el.shadowRoot!.querySelector('[part="popover"]');
    expect(content).to.not.exist;
  });

  it('opens on click when trigger is "click"', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover trigger="click">
        <button slot="trigger">Click me</button>
        <div>Content</div>
      </ae-popover>
    `);

    const trigger = el.shadowRoot!.querySelector('[part="trigger"]') as HTMLElement;

    setTimeout(() => trigger.click());

    const event = await oneEvent(el, 'ae-popover-open');
    expect(event).to.exist;
    expect(el.open).to.be.true;
  });

  it('does not open on click when trigger is "manual"', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover trigger="manual">
        <button slot="trigger">Click me</button>
        <div>Content</div>
      </ae-popover>
    `);

    const trigger = el.shadowRoot!.querySelector('[part="trigger"]') as HTMLElement;
    trigger.click();
    await el.updateComplete;

    expect(el.open).to.be.false;
  });

  it('can be controlled programmatically in manual mode', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover trigger="manual">
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    expect(el.open).to.be.false;

    el.show();
    await el.updateComplete;

    expect(el.open).to.be.true;

    el.hide();
    await el.updateComplete;

    expect(el.open).to.be.false;
  });

  it('toggles with toggle() method', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover trigger="manual">
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    expect(el.open).to.be.false;

    el.toggle();
    await el.updateComplete;

    expect(el.open).to.be.true;

    el.toggle();
    await el.updateComplete;

    expect(el.open).to.be.false;
  });

  it('shows arrow when arrow is true', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover open arrow>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    const arrow = el.shadowRoot!.querySelector('[part="arrow"]');
    expect(arrow).to.exist;
  });

  it('hides arrow when arrow is false', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover open>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    el.arrow = false;
    await el.updateComplete;

    const arrow = el.shadowRoot!.querySelector('[part="arrow"]');
    expect(arrow).to.not.exist;
  });

  it('updates position using requestAnimationFrame', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover>
        <button slot="trigger">Trigger</button>
        <div>Content</div>
      </ae-popover>
    `);

    el.open = true;
    await el.updateComplete;

    // Position should be updated via requestAnimationFrame
    const content = el.shadowRoot!.querySelector('[part="popover"]') as HTMLElement;
    expect(content).to.exist;
  });

  it('supports all placement types', async () => {
    const placements = [
      'top',
      'bottom',
      'left',
      'right',
      'top-start',
      'top-end',
      'bottom-start',
      'bottom-end',
      'left-start',
      'left-end',
      'right-start',
      'right-end',
    ];

    for (const placement of placements) {
      const el = await fixture<AePopover>(html`
        <ae-popover open placement="${placement}">
          <button slot="trigger">Trigger</button>
          <div>Content</div>
        </ae-popover>
      `);

      expect(el.placement).to.equal(placement);
    }
  });

  it('supports all trigger types', async () => {
    const triggers = ['click', 'hover', 'manual'];

    for (const trigger of triggers) {
      const el = await fixture<AePopover>(html`
        <ae-popover trigger="${trigger}">
          <button slot="trigger">Trigger</button>
          <div>Content</div>
        </ae-popover>
      `);

      expect(el.trigger).to.equal(trigger);
    }
  });

  describe('accessibility', () => {
    const trigger = (el: AePopover) => el.querySelector<HTMLElement>('[slot="trigger"]')!;

    for (const mode of ['click', 'hover', 'manual'] as const) {
      it(`passes axe closed and open (${mode})`, async () => {
        const el = await fixture<AePopover>(html`
          <ae-popover trigger=${mode}>
            <button slot="trigger">Details</button>
            <div>Content</div>
          </ae-popover>
        `);
        await expect(el).to.be.accessible();
        el.show();
        await el.updateComplete;
        await expect(el).to.be.accessible();
      });
    }

    it('puts popup state on the slotted trigger, which is the only tab stop', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover>
          <button slot="trigger">Details</button>
          <div>Content</div>
        </ae-popover>
      `);
      const wrapper = el.shadowRoot!.querySelector('[part="trigger"]')!;
      expect(wrapper.hasAttribute('tabindex')).to.be.false;
      expect(wrapper.hasAttribute('aria-expanded')).to.be.false;
      expect(trigger(el).getAttribute('aria-haspopup')).to.equal('dialog');
      expect(trigger(el).getAttribute('aria-expanded')).to.equal('false');
      expect(trigger(el).hasAttribute('tabindex')).to.be.false;

      trigger(el).click();
      await el.updateComplete;
      expect(trigger(el).getAttribute('aria-expanded')).to.equal('true');
    });

    it('names the dialog from its trigger, or from aria-label', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover open><button slot="trigger">Details</button>Content</ae-popover>
      `);
      const dialog = () => el.shadowRoot!.querySelector('[role="dialog"]')!;
      expect(dialog().getAttribute('aria-label')).to.equal('Details');
      el.setAttribute('aria-label', 'Order details');
      await el.updateComplete;
      expect(dialog().getAttribute('aria-label')).to.equal('Order details');
    });

    it('makes a non-focusable trigger operable from the keyboard', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover><span slot="trigger">Details</span>Content</ae-popover>
      `);
      expect(trigger(el).getAttribute('role')).to.equal('button');
      trigger(el).focus();
      expect(document.activeElement).to.equal(trigger(el));
      for (const [key, open] of [
        ['Enter', true],
        [' ', false],
      ] as const) {
        trigger(el).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        expect(el.open).to.equal(open);
      }
      await expect(el).to.be.accessible();
    });

    it('exposes popup state on the inner button of an ae-button trigger', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover><ae-button slot="trigger">Details</ae-button>Content</ae-popover>
      `);
      el.show();
      await el.updateComplete;
      const button = trigger(el) as HTMLElement & { updateComplete: Promise<unknown> };
      await button.updateComplete;
      const inner = button.shadowRoot!.querySelector('button')!;
      expect(inner.getAttribute('aria-expanded')).to.equal('true');
      expect(inner.getAttribute('aria-haspopup')).to.equal('dialog');
      expect(button.hasAttribute('tabindex')).to.be.false;
    });

    it('moves the state when the trigger is replaced', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover><button slot="trigger">Old</button>Content</ae-popover>
      `);
      const old = trigger(el);
      const next = document.createElement('button');
      next.slot = 'trigger';
      next.textContent = 'New';
      old.replaceWith(next);
      await waitUntil(() => next.hasAttribute('aria-expanded'));
      expect(old.hasAttribute('aria-expanded')).to.be.false;
      expect(old.hasAttribute('aria-haspopup')).to.be.false;
    });
  });
});
