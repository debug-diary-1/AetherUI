import { LitElement, html } from 'lit';
import { property } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';
import { radioGroupStyles } from './styles';
import { AeRadio } from './ae-radio';

/**
 * A container component that manages a group of radio buttons and their selection state.
 *
 * Keyboard and focus (WAI-ARIA radio group pattern):
 * - The group is a single tab stop. Tab focuses the checked radio, or the first
 *   enabled radio when none is checked, without selecting it. A disabled group
 *   has no tab stop.
 * - ArrowDown/ArrowRight select and focus the next enabled radio, ArrowUp/ArrowLeft
 *   the previous one, wrapping at the ends. Home and End select the first and last.
 * - Space selects the focused radio.
 * - The group manages the `tabindex` attribute of its `ae-radio` children.
 *
 * @element ae-radio-group
 *
 * @property {string} name - The name attribute for all radio buttons in the group
 * @property {string} value - The value of the currently selected radio button
 * @property {boolean} disabled - Whether all radio buttons in the group are disabled
 *
 * @fires {CustomEvent<{value: string}>} ae-radio-group-change - Fired when the selected radio changes
 *
 * @slot - The radio buttons (ae-radio elements) to be grouped
 *
 * @csspart base - The component's base wrapper
 *
 * @cssproperty --ae-radio-group-gap - The gap between radio buttons
 * @cssproperty --ae-radio-group-direction - The flex direction (column or row)
 *
 * @example
 * ```html
 * <ae-radio-group name="options" value="2">
 *   <ae-radio value="1">Option 1</ae-radio>
 *   <ae-radio value="2">Option 2</ae-radio>
 *   <ae-radio value="3">Option 3</ae-radio>
 * </ae-radio-group>
 * ```
 */
@customElement('ae-radio-group')
export class AeRadioGroup extends LitElement {
  static styles = radioGroupStyles;

  @property({ type: String })
  accessor name = '';

  @property({ type: String })
  accessor value = '';

  @property({ type: Boolean, reflect: true })
  accessor disabled = false;

  private _radios: Set<AeRadio> = new Set();
  private _disabledByGroup: WeakSet<AeRadio> = new WeakSet();
  private _handleRadioChange = this.handleRadioChange.bind(this);
  private _handleKeyDown = this.handleKeyDown.bind(this);
  // A radio disabled or enabled after connect changes which radio is the tab stop.
  private _disabledObserver = new MutationObserver(() => this.updateRadios());

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keydown', this._handleKeyDown);
    this._disabledObserver.observe(this, {
      attributes: true,
      attributeFilter: ['disabled'],
      subtree: true,
    });
    this.updateRadios();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('keydown', this._handleKeyDown);
    this._disabledObserver.disconnect();
    this._radios.forEach((radio) => this._release(radio));
    this._radios.clear();
  }

  updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);
    if (
      changedProperties.has('value') ||
      changedProperties.has('name') ||
      changedProperties.has('disabled')
    ) {
      this.updateRadios();
    }
  }

  /** Hands a radio that left the group back in the state the consumer gave it. */
  private _release(radio: AeRadio) {
    radio.removeEventListener('ae-radio-change', this._handleRadioChange);
    if (this._disabledByGroup.delete(radio)) {
      radio.disabled = false;
    }
    // On its own again, an enabled radio is a tab stop.
    if (radio.disabled) radio.removeAttribute('tabindex');
    else radio.setAttribute('tabindex', '0');
  }

  private _ownRadios() {
    return Array.from(this.querySelectorAll<AeRadio>('ae-radio')).filter(
      (radio) => radio.closest('ae-radio-group') === this,
    );
  }

  private updateRadios() {
    const radios = this._ownRadios();
    const current = new Set(radios);
    this._radios.forEach((radio) => {
      if (!current.has(radio)) this._release(radio);
    });

    radios.forEach((radio) => {
      radio.name = this.name;
      // Only force-disable; a radio disabled on its own stays disabled.
      if (this.disabled && !radio.disabled) {
        radio.disabled = true;
        this._disabledByGroup.add(radio);
      } else if (!this.disabled && this._disabledByGroup.delete(radio)) {
        radio.disabled = false;
      }
      radio.checked = radio.value === this.value;
      if (!this._radios.has(radio)) {
        radio.addEventListener('ae-radio-change', this._handleRadioChange);
      }
    });
    this._radios = current;

    // Roving tabindex: one tab stop, on the checked radio or the first enabled one.
    const enabled = radios.filter((radio) => !radio.disabled);
    const tabStop = enabled.find((radio) => radio.checked) ?? enabled[0];
    radios.forEach((radio) => {
      radio.setAttribute('tabindex', radio === tabStop ? '0' : '-1');
    });
  }

  private handleRadioChange(event: Event) {
    const radio = event.target as AeRadio;
    this.value = radio.value;
    this.updateRadios();

    // Dispatch the standard event
    this.dispatchEvent(
      new CustomEvent('ae-radio-group-change', {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleKeyDown(event: KeyboardEvent) {
    if (this.disabled || event.altKey || event.ctrlKey || event.metaKey) return;

    const current = (event.target as Element).closest?.('ae-radio') as AeRadio | null;
    if (!current || !this._radios.has(current)) return;

    const enabled = this._ownRadios().filter((radio) => !radio.disabled);
    const index = enabled.indexOf(current);
    if (index === -1) return;

    let next: AeRadio;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        next = enabled[(index + 1) % enabled.length];
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        next = enabled[(index - 1 + enabled.length) % enabled.length];
        break;
      case 'Home':
        next = enabled[0];
        break;
      case 'End':
        next = enabled[enabled.length - 1];
        break;
      default:
        return;
    }

    event.preventDefault();
    next.focus();
    // A click makes the radio report ae-radio-change, which this group turns
    // into ae-radio-group-change, exactly as pointer selection does.
    next.click();
  }

  render() {
    return html`
      <div part="base" role="radiogroup">
        <slot @slotchange="${this.updateRadios}"></slot>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-radio-group': AeRadioGroup;
  }
}
