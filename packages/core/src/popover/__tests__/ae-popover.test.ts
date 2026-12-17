import { html, fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import { AePopover } from '../ae-popover.js';
import '../ae-popover.js';
import '../../button/ae-button.js';
import { type AeDrawer, defineAeDrawer } from '../../drawer/index.js';
import { type AeModal, defineAeModal } from '../../modal/index.js';

defineAeDrawer();
defineAeModal();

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

  describe('Escape', () => {
    const press = (target: EventTarget, key = 'Escape') => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };
    const trigger = (el: AePopover) => el.querySelector<HTMLElement>('[slot="trigger"]')!;

    for (const mode of ['click', 'hover', 'manual'] as const) {
      it(`closes once wherever focus is (${mode})`, async () => {
        const el = await fixture<AePopover>(html`
          <ae-popover trigger=${mode}><button slot="trigger">Details</button>Content</ae-popover>
        `);
        let closed = 0;
        el.addEventListener('ae-popover-close', () => closed++);
        for (const target of [trigger(el), document.body]) {
          el.show();
          await el.updateComplete;
          press(target);
          expect(el.open).to.be.false;
        }
        expect(closed).to.equal(2);
      });
    }

    it('leaves Escape alone while closed, and other keys while open', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover><button slot="trigger">Details</button>Content</ae-popover>
      `);
      expect(press(trigger(el)).defaultPrevented).to.be.false;
      el.show();
      expect(press(trigger(el), 'a').defaultPrevented).to.be.false;
      expect(el.open).to.be.true;
    });

    it('returns focus from the content to the trigger', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover open>
          <button slot="trigger">Details</button>
          <input aria-label="Name" />
        </ae-popover>
      `);
      const input = el.querySelector('input')!;
      input.focus();
      press(input);
      expect(document.activeElement === trigger(el)).to.be.true;
    });

    it('returns focus to the inner button of an ae-button trigger', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover open>
          <ae-button slot="trigger">Details</ae-button>
          <input aria-label="Name" />
        </ae-popover>
      `);
      const input = el.querySelector('input')!;
      input.focus();
      press(input);
      expect(document.activeElement === trigger(el)).to.be.true;
    });

    it('does not move focus that is outside the popover', async () => {
      const root = await fixture(html`
        <div>
          <input aria-label="Outside" />
          <ae-popover open><button slot="trigger">Details</button>Content</ae-popover>
        </div>
      `);
      const input = root.querySelector('input')!;
      input.focus();
      press(input);
      expect(root.querySelector<AePopover>('ae-popover')!.open).to.be.false;
      expect(document.activeElement === input).to.be.true;
    });

    it('closes only the innermost popover', async () => {
      const outer = await fixture<AePopover>(html`
        <ae-popover open>
          <button slot="trigger">Outer</button>
          <ae-popover open id="inner"><button slot="trigger">Inner</button>Content</ae-popover>
        </ae-popover>
      `);
      const inner = outer.querySelector<AePopover>('#inner')!;
      press(trigger(inner));
      expect(inner.open).to.be.false;
      expect(outer.open).to.be.true;
      press(trigger(inner));
      expect(outer.open).to.be.false;
    });

    it('closes before the modal that contains it', async () => {
      const modal = await fixture<AeModal>(html`
        <ae-modal open>
          <div slot="body">
            <ae-popover open><button slot="trigger">Details</button>Content</ae-popover>
          </div>
        </ae-modal>
      `);
      const el = modal.querySelector<AePopover>('ae-popover')!;
      press(trigger(el));
      expect(el.open).to.be.false;
      expect(modal.open).to.be.true;
      press(trigger(el));
      expect(modal.open).to.be.false;
    });

    it('closes the innermost popover when focus is on the outer trigger', async () => {
      const outer = await fixture<AePopover>(html`
        <ae-popover open>
          <button slot="trigger">Outer</button>
          <ae-popover open id="inner"><button slot="trigger">Inner</button>Content</ae-popover>
        </ae-popover>
      `);
      const inner = outer.querySelector<AePopover>('#inner')!;
      press(trigger(outer));
      expect(inner.open).to.be.false;
      expect(outer.open).to.be.true;
      press(trigger(outer));
      expect(outer.open).to.be.false;
    });

    it('closes before a modal or drawer when focus is elsewhere in it', async () => {
      const modal = await fixture<AeModal>(html`
        <ae-modal open>
          <div slot="body">
            <input aria-label="Other" />
            <ae-popover open><button slot="trigger">Details</button>Content</ae-popover>
          </div>
        </ae-modal>
      `);
      const drawer = await fixture<AeDrawer>(html`
        <ae-drawer open>
          <input aria-label="Other" />
          <ae-popover open><button slot="trigger">Details</button>Content</ae-popover>
        </ae-drawer>
      `);
      // Keep the two containers independent: both popovers also listen on the document.
      for (const [container, other] of [
        [modal, drawer],
        [drawer, modal],
      ]) {
        other.querySelector<AePopover>('ae-popover')!.open = false;
        const el = container.querySelector<AePopover>('ae-popover')!;
        el.open = true;
        const input = container.querySelector('input')!;
        press(input);
        expect(el.open).to.be.false;
        expect(container.open).to.be.true;
        press(input);
        expect(container.open).to.be.false;
      }
    });

    it('yields to content that already handled Escape', async () => {
      const el = await fixture<AePopover>(html`
        <ae-popover open>
          <button slot="trigger">Details</button>
          <input aria-label="Name" @keydown=${(event: Event) => event.preventDefault()} />
        </ae-popover>
      `);
      press(el.querySelector('input')!);
      expect(el.open).to.be.true;
    });
  });
});
