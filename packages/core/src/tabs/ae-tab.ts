import { LitElement, html, css } from 'lit';
import { property } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';

/**
 * Individual tab for use with ae-tabs. The host carries the tab role and receives
 * focus itself; ae-tabs manages its `tabindex`, `aria-selected`, and `aria-controls`.
 *
 * @element ae-tab
 * @summary Individual tab component for use with ae-tabs
 *
 * @slot - The tab label
 *
 * @csspart tab - The tab label container
 * @csspart indicator - The selected-tab indicator
 */
@customElement('ae-tab')
export class AeTab extends LitElement {
  static styles = css`
    :host {
      display: inline-flex;
      box-sizing: border-box;
      position: relative;
      padding-bottom: 2px; /* Space for the indicator */
      cursor: pointer;
      user-select: none;
    }

    :host(:focus-visible) {
      outline: none;
    }

    .tab {
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      width: 100%;
      padding: var(--ae-tabs-padding, 0.75rem 1rem);
      color: var(--ae-tabs-inactive-color, inherit);
      text-align: center;
      transition:
        color 0.2s ease,
        background-color 0.2s ease;
    }

    .tab:hover {
      background-color: var(--ae-tabs-hover-bg, transparent);
    }

    :host([aria-selected='true']) .tab {
      color: var(--ae-tabs-active-color);
      font-weight: var(--ae-tabs-selected-weight, 500);
      background-color: transparent;
    }

    /* Remove hover background from selected tabs */
    :host([aria-selected='true']) .tab:hover {
      background-color: transparent;
    }

    /* The indicator for selected tab - horizontal (default) */
    .indicator {
      position: absolute;
      left: 0;
      bottom: 0;
      width: 100%;
      height: 2px;
      background-color: transparent;
      transition: background-color 0.2s ease;
    }

    /* Special indicator for vertical tabs - applied via custom attribute */
    :host([data-vertical-tab]) .indicator {
      left: auto;
      right: 0;
      top: 0;
      bottom: auto;
      width: 2px;
      height: 100%;
    }

    /* Indicator color when selected */
    :host([aria-selected='true']) .indicator {
      background-color: var(--ae-tabs-active-color);
    }

    :host(:focus-visible) .tab {
      outline: 2px solid var(--ae-tabs-active-color);
      outline-offset: -2px;
    }
  `;

  /**
   * ID of the tab
   */
  @property({ type: String, reflect: true })
  accessor id: string = '';

  /**
   * Whether tab is selected
   */
  @property({ type: String, reflect: true, attribute: 'aria-selected' })
  accessor ariaSelected: string = 'false';

  /**
   * ID of the panel this tab controls
   */
  @property({ type: String, reflect: true, attribute: 'aria-controls' })
  accessor ariaControls: string = '';

  connectedCallback() {
    super.connectedCallback();
    if (!this.hasAttribute('role')) this.setAttribute('role', 'tab');
    // ae-tabs gives the selected tab tabindex="0".
    if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '-1');
  }

  render() {
    return html`
      <div class="tab" part="tab"><slot></slot></div>
      <div class="indicator" part="indicator"></div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-tab': AeTab;
  }
}

export type AeTabElement = AeTab;
