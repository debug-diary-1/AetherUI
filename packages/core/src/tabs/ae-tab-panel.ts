import { LitElement, html, css } from 'lit';
import { property } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';

/**
 * Content panel for use with ae-tabs. The host carries the tabpanel role and is
 * focusable; ae-tabs labels it with its tab.
 *
 * @element ae-tab-panel
 * @summary Panel component for tab content
 *
 * @slot - The panel content
 *
 * @csspart panel - The panel content container
 */
@customElement('ae-tab-panel')
export class AeTabPanel extends LitElement {
  static styles = css`
    :host {
      display: block;
    }

    :host([hidden]) {
      display: none;
    }

    .panel {
      padding: var(--ae-tabs-panel-padding, 1rem);
    }
  `;

  /**
   * ID for the panel
   */
  @property({ type: String, reflect: true })
  accessor id: string = '';

  /**
   * ID of the tab that controls this panel
   */
  @property({ type: String, reflect: true, attribute: 'aria-labelledby' })
  accessor ariaLabelledby: string = '';

  /**
   * Whether the panel is hidden
   */
  @property({ type: Boolean, reflect: true })
  accessor hidden: boolean = false;

  connectedCallback() {
    super.connectedCallback();
    if (!this.hasAttribute('role')) this.setAttribute('role', 'tabpanel');
    if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0');
  }

  render() {
    return html`<div class="panel" part="panel"><slot></slot></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-tab-panel': AeTabPanel;
  }
}

export type AeTabPanelElement = AeTabPanel;
