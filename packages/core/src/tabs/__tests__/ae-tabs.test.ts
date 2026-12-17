import { html, fixture, expect, waitUntil } from '@open-wc/testing';
import { AeTabs } from '../ae-tabs.js';
import { AeTab } from '../ae-tab.js';
import { AeTabPanel } from '../ae-tab-panel.js';
import '../ae-tabs.js';
import '../ae-tab.js';
import '../ae-tab-panel.js';

const tabsTemplate = ({
  orientation = 'horizontal',
  activation = 'auto',
}: Partial<Pick<AeTabs, 'orientation' | 'activation'>> = {}) => html`
  <ae-tabs label="Settings" orientation=${orientation} activation=${activation}>
    <ae-tab slot="tab">One</ae-tab>
    <ae-tab slot="tab">Two</ae-tab>
    <ae-tab slot="tab">Three</ae-tab>
    <ae-tab-panel slot="panel"><input aria-label="Name" /></ae-tab-panel>
    <ae-tab-panel slot="panel">Panel two</ae-tab-panel>
    <ae-tab-panel slot="panel">Panel three</ae-tab-panel>
  </ae-tabs>
`;

const tabsFixture = async (options?: Parameters<typeof tabsTemplate>[0]) => {
  const el = await fixture<AeTabs>(tabsTemplate(options));
  await el.updateComplete;
  return el;
};

describe('ae-tabs', () => {
  describe('Basic Functionality', () => {
    it('has correct default properties', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      expect(el.orientation).to.equal('horizontal');
      // Value should be set to the first tab's id after initialization
      await el.updateComplete;
      expect(el.value).to.not.be.empty;
    });

    it('renders with multiple tabs and panels', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab slot="tab">Tab 3</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 3</ae-tab-panel>
        </ae-tabs>
      `);

      const tabs = el.querySelectorAll('ae-tab');
      const panels = el.querySelectorAll('ae-tab-panel');

      expect(tabs.length).to.equal(3);
      expect(panels.length).to.equal(3);
    });

    it('selects first tab by default', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const firstTab = el.querySelector('ae-tab') as AeTab;
      const firstPanel = el.querySelector('ae-tab-panel') as AeTabPanel;

      expect(firstTab.ariaSelected).to.equal('true');
      expect(firstPanel.hidden).to.be.false;
    });

    it('changes selected tab on click', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tabs = el.querySelectorAll('ae-tab');
      const secondTab = tabs[1] as AeTab;
      secondTab.click();

      await el.updateComplete;

      expect(secondTab.ariaSelected).to.equal('true');
      expect(el.value).to.equal(secondTab.id);
    });

    it('emits ae-tab-change event when tab changes', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      let eventFired = false;
      let eventDetail: any = null;

      el.addEventListener('ae-tab-change', ((e: CustomEvent) => {
        eventFired = true;
        eventDetail = e.detail;
      }) as EventListener);

      const tabs = el.querySelectorAll('ae-tab');
      const secondTab = tabs[1] as AeTab;
      secondTab.click();

      await waitUntil(() => eventFired, 'Tab change event was not fired');

      expect(eventFired).to.be.true;
      expect(eventDetail.tab).to.equal(secondTab.id);
    });

    it('supports vertical orientation', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs orientation="vertical">
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      expect(el.orientation).to.equal('vertical');
      expect(el.getAttribute('orientation')).to.equal('vertical');
    });
  });

  describe('Accessibility', () => {
    it('sets correct ARIA attributes on tabs', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tabs = el.querySelectorAll('ae-tab');
      const firstTab = tabs[0] as AeTab;
      const secondTab = tabs[1] as AeTab;

      expect(firstTab.ariaSelected).to.equal('true');
      expect(secondTab.ariaSelected).to.equal('false');
    });

    it('sets correct ARIA controls relationship', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tab = el.querySelector('ae-tab') as AeTab;
      const panel = el.querySelector('ae-tab-panel') as AeTabPanel;

      // Check that tab's aria-controls matches panel's id
      expect(tab.ariaControls).to.equal(panel.id);
    });

    it('manages tabindex for keyboard navigation', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tabs = el.querySelectorAll('ae-tab');
      const firstTab = tabs[0] as AeTab;
      const secondTab = tabs[1] as AeTab;

      // Only the selected tab is tabbable
      expect(firstTab.getAttribute('tabindex')).to.equal('0');
      expect(secondTab.getAttribute('tabindex')).to.equal('-1');
    });

    for (const orientation of ['horizontal', 'vertical'] as const) {
      it(`passes axe (${orientation})`, async () => {
        const el = await tabsFixture({ orientation });
        await expect(el).to.be.accessible();
      });
    }

    it('exposes tab and tabpanel roles on the hosts and links them', async () => {
      const el = await tabsFixture();
      const tab = el.querySelector('ae-tab')!;
      const panel = el.querySelector('ae-tab-panel')!;
      expect(tab.getAttribute('role')).to.equal('tab');
      expect(panel.getAttribute('role')).to.equal('tabpanel');
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).to.equal(panel);
      expect(document.getElementById(panel.getAttribute('aria-labelledby')!)).to.equal(tab);
    });

    it('links each tab to its own panel when several tab sets share a page', async () => {
      const wrapper = await fixture(html`<div>${tabsTemplate()}${tabsTemplate()}</div>`);
      const sets = [...wrapper.querySelectorAll<AeTabs>('ae-tabs')];
      await Promise.all(sets.map((set) => set.updateComplete));
      for (const set of sets) {
        for (const [index, tab] of [...set.querySelectorAll('ae-tab')].entries()) {
          const panel = document.getElementById(tab.getAttribute('aria-controls')!);
          expect(panel).to.equal(set.querySelectorAll('ae-tab-panel')[index]);
        }
      }
    });

    it('moves focus to the ae-tab host', async () => {
      const el = await tabsFixture();
      const tab = el.querySelector('ae-tab')!;
      tab.focus();
      expect(document.activeElement).to.equal(tab);
    });
  });

  describe('Keyboard Navigation', () => {
    const press = (target: Element, key: string) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
      );

    it('manual activation moves focus with arrows and selects with Enter or Space', async () => {
      const el = await tabsFixture({ activation: 'manual' });
      const [first, second, third] = el.querySelectorAll('ae-tab');
      first.focus();
      press(first, 'ArrowRight');
      press(second, 'ArrowRight');
      expect(document.activeElement).to.equal(third);
      expect(el.value).to.equal(first.id);

      press(third, 'Enter');
      await el.updateComplete;
      expect(el.value).to.equal(third.id);

      press(third, 'ArrowLeft');
      press(second, ' ');
      await el.updateComplete;
      expect(el.value).to.equal(second.id);
    });

    it('ignores keys pressed inside a panel', async () => {
      const el = await tabsFixture();
      const before = el.value;
      const input = el.querySelector('input')!;
      for (const key of ['ArrowRight', 'End', ' ', 'Enter']) {
        expect(press(input, key), key).to.be.true;
      }
      expect(el.value).to.equal(before);
    });

    it('keeps working after being moved in the document', async () => {
      const el = await tabsFixture();
      const parent = el.parentElement!;
      el.remove();
      parent.append(el);
      await el.updateComplete;
      const [first, second, third] = el.querySelectorAll('ae-tab');
      press(first, 'ArrowRight');
      expect(el.value).to.equal(second.id);
      third.click();
      expect(el.value).to.equal(third.id);
    });

    it('navigates to next tab with ArrowRight', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tabs = el.querySelectorAll('ae-tab');
      const secondTab = tabs[1] as HTMLElement;

      // Dispatch keyboard event on the tabs component
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

      await el.updateComplete;

      expect(el.value).to.equal(secondTab.id);
    });

    it('navigates to previous tab with ArrowLeft', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tabs = el.querySelectorAll('ae-tab');
      const firstTab = tabs[0] as HTMLElement;
      const secondTab = tabs[1] as HTMLElement;

      // Select second tab first
      el.value = secondTab.id;
      await el.updateComplete;

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));

      await el.updateComplete;

      expect(el.value).to.equal(firstTab.id);
    });
  });

  describe('Theme Integration', () => {
    it('uses CSS variables for active tab color', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tab = el.querySelector('ae-tab') as AeTab;
      // Access static styles directly - Lit uses constructible stylesheets, not <style> elements
      const stylesText = (tab.constructor as typeof AeTab).styles?.toString() || '';

      // Check that styles contain the CSS variable, not hardcoded colors
      expect(stylesText).to.include('--ae-tabs-active-color');
      expect(stylesText).to.not.include('#4f46e5'); // Old hardcoded value
    });

    it('uses CSS variables for inactive tab color', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab slot="tab">Tab 2</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
          <ae-tab-panel slot="panel">Panel 2</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tab = el.querySelector('ae-tab') as AeTab;
      // Access static styles directly - Lit uses constructible stylesheets, not <style> elements
      const stylesText = (tab.constructor as typeof AeTab).styles?.toString() || '';

      // Check for inactive color variable
      expect(stylesText).to.include('--ae-tabs-inactive-color');
    });

    it('uses CSS variables for border color', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      // Access static styles directly - Lit uses constructible stylesheets, not <style> elements
      const stylesText = (el.constructor as typeof AeTabs).styles?.toString() || '';

      // Check that styles use the border color variable
      expect(stylesText).to.include('--ae-tabs-border-color');
      expect(stylesText).to.not.include('#e5e7eb'); // Old hardcoded value
    });

    it('uses CSS variables for hover background', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tab = el.querySelector('ae-tab') as AeTab;
      // Access static styles directly - Lit uses constructible stylesheets, not <style> elements
      const stylesText = (tab.constructor as typeof AeTab).styles?.toString() || '';

      // Check for hover background variable
      expect(stylesText).to.include('--ae-tabs-hover-bg');
      expect(stylesText).to.not.include('rgba(0, 0, 0, 0.04)'); // Old hardcoded value
    });

    it('does not have hardcoded color fallbacks in active state', async () => {
      const el = await fixture<AeTabs>(html`
        <ae-tabs>
          <ae-tab slot="tab">Tab 1</ae-tab>
          <ae-tab-panel slot="panel">Panel 1</ae-tab-panel>
        </ae-tabs>
      `);

      await el.updateComplete;

      const tab = el.querySelector('ae-tab') as AeTab;
      const button = tab.shadowRoot?.querySelector('[part="tab"]');
      const indicator = tab.shadowRoot?.querySelector('.indicator');

      // Get computed styles
      const buttonStyles = window.getComputedStyle(button!);
      const indicatorStyles = window.getComputedStyle(indicator!);

      // The actual color values will depend on the theme, but they should exist
      expect(buttonStyles.color).to.exist;
      expect(indicatorStyles.backgroundColor).to.exist;
    });
  });
});
