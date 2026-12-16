import { LitElement, html } from 'lit';
import { property, state } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';
import { switchStyles } from './styles';

/**
 * A toggle switch component for boolean on/off states.
 * Participates in native form submission via ElementInternals API.
 *
 * Keyboard and focus: the host carries the switch role and receives focus itself.
 * An enabled switch sets `tabindex="0"` unless one is provided and has none while
 * disabled. Space or Enter toggles it.
 *
 * @element ae-switch
 *
 * @property {boolean} checked - Whether the switch is checked
 * @property {boolean} defaultChecked - Initial checked state for uncontrolled usage
 * @property {boolean} disabled - Whether the switch is disabled
 * @property {boolean} required - Whether the switch is required
 * @property {string} name - The name attribute for form submission
 * @property {string} value - The value attribute for form submission
 * @property {string} size - The size of the switch (sm, md, lg)
 * @property {string} ariaLabel - Accessible label for the switch (used when no visible label)
 *
 * @fires {CustomEvent<{checked: boolean}>} ae-switch-change - Fired when the switch state changes
 *
 * @slot - The switch label content
 *
 * @csspart base - The component's base wrapper
 * @csspart input - The hidden native checkbox input (inert; mirrors state for styling)
 * @csspart control - The switch control container
 * @csspart thumb - The switch thumb element
 * @csspart label - The label text container
 *
 * @example
 * ```html
 * <ae-switch name="notifications">Enable notifications</ae-switch>
 * <ae-switch checked name="darkmode" value="enabled">Dark mode</ae-switch>
 * <ae-switch size="lg" disabled>Large disabled switch</ae-switch>
 * ```
 */
@customElement('ae-switch')
export class AeSwitch extends LitElement {
  static styles = switchStyles;
  static formAssociated = true;

  @property({ type: Boolean, reflect: true })
  accessor checked = false;

  @property({ type: Boolean, attribute: 'default-checked' })
  accessor defaultChecked = false;

  @property({ type: Boolean, reflect: true })
  accessor disabled = false;

  @property({ type: Boolean, reflect: true })
  accessor required = false;

  @property({ type: String })
  accessor name = '';

  @property({ type: String })
  accessor value = 'on';

  @property({ type: String, reflect: true })
  accessor size: 'sm' | 'md' | 'lg' = 'md';

  @property({ type: String, attribute: 'aria-label' })
  accessor ariaLabel = '';

  @state()
  private accessor pristine = true;

  private _internals: ElementInternals;
  private _defaultChecked = false;

  constructor() {
    super();
    this._internals = this.attachInternals();
    this.addEventListener('click', this._handleClick);
    this.addEventListener('keydown', this._handleKeyDown);
  }

  connectedCallback() {
    super.connectedCallback();

    // Store the initial checked state for form reset
    this._defaultChecked = this.checked || this.defaultChecked || this.hasAttribute('checked');
    if (this._defaultChecked && !this.checked) {
      this.checked = true;
    }

    // Set initial form value
    this._updateFormValue();

    // Set ARIA role
    this._internals.role = 'switch';
    this._internals.ariaChecked = String(this.checked);
    if (this.ariaLabel) {
      this._internals.ariaLabel = this.ariaLabel;
    }
    this._syncTabStop();
  }

  updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);

    if (changedProperties.has('checked')) {
      this._updateFormValue();
      this._updateValidity();
      this._internals.ariaChecked = String(this.checked);
    }

    if (changedProperties.has('disabled')) {
      this._internals.ariaDisabled = String(this.disabled);
      this._syncTabStop();
    }

    if (changedProperties.has('required')) {
      this._internals.ariaRequired = String(this.required);
      this._updateValidity();
    }

    if (changedProperties.has('ariaLabel')) {
      this._internals.ariaLabel = this.ariaLabel || null;
    }
  }

  // The host is the tab stop unless the consumer set a tabindex or it is disabled.
  private _ownsTabStop = false;

  private _syncTabStop() {
    if (this.disabled) {
      if (this._ownsTabStop) this.removeAttribute('tabindex');
      this._ownsTabStop = false;
    } else if (!this.hasAttribute('tabindex')) {
      this.setAttribute('tabindex', '0');
      this._ownsTabStop = true;
    }
  }

  private _updateFormValue() {
    if (this.checked) {
      this._internals.setFormValue(this.value);
    } else {
      this._internals.setFormValue(null);
    }
  }

  private _updateValidity() {
    // Reset validity first
    this._internals.setValidity({});

    // Check required validation
    if (this.required && !this.checked) {
      const anchor = this.shadowRoot?.querySelector<HTMLElement>('[part="control"]');
      this._internals.setValidity(
        { valueMissing: true },
        'Please toggle this switch if you want to proceed.',
        anchor || undefined,
      );
    }
  }

  private _toggle() {
    if (this.disabled) return;

    // Mark as no longer pristine
    this.pristine = false;

    // Toggle checked state
    this.checked = !this.checked;

    // Dispatch change event
    this.dispatchEvent(
      new CustomEvent('ae-switch-change', {
        detail: { checked: this.checked },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _handleClick = () => this._toggle();

  private _handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this._toggle();
    }
  };

  // Form-associated callbacks
  formDisabledCallback(disabled: boolean) {
    this.disabled = disabled;
  }

  formResetCallback() {
    this.checked = this._defaultChecked;
    this.pristine = true;
    this._updateFormValue();
    this._updateValidity();
  }

  formStateRestoreCallback(state: string | null, _mode: 'restore' | 'autocomplete') {
    this.checked = state === this.value;
    this._updateFormValue();
    this._updateValidity();
  }

  // Public methods
  public checkValidity(): boolean {
    return this._internals.checkValidity();
  }

  public reportValidity(): boolean {
    return this._internals.reportValidity();
  }

  render() {
    return html`
      <div part="base" class="switch-label">
        <input
          part="input"
          type="checkbox"
          class="switch-input"
          .checked="${this.checked}"
          ?disabled="${this.disabled}"
          ?required="${this.required}"
          tabindex="-1"
          aria-hidden="true"
          inert
        />

        <span part="control" class="switch-control" aria-hidden="true">
          <span part="thumb" class="switch-thumb"></span>
        </span>

        <span part="label" class="switch-label-text">
          <slot></slot>
        </span>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-switch': AeSwitch;
  }
}
