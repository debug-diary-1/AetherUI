import { customElement } from '../internal/custom-element';
import { LitElement, html, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { buttonStyles } from './styles';
// Icons are available for use if needed
// import { plusIcon, arrowRightIcon, editIcon, deleteIcon } from './icons';

/**
 * Primary action trigger with variants (primary, secondary, ghost, icon‑only) and sizes (sm, md, lg).
 *
 * With `type="submit"` a click validates and submits the owning form, as `form.requestSubmit()` does; with
 * `type="reset"` it resets the form. The owning form is the nearest `<form>` ancestor, or the one named by the
 * `form` attribute. A disabled button does neither, and nor does one whose `ae-button-click` event was cancelled.
 *
 * @element ae-button
 *
 * @property {'primary' | 'secondary' | 'ghost'} variant - Visual style of the button (defaults to 'primary')
 * @property {'sm' | 'md' | 'lg'} size - Size of the button affecting padding and font-size (defaults to 'md')
 * @property {boolean} disabled - Whether the button is disabled and cannot be interacted with
 * @property {'start' | 'end'} iconPosition - Position of the icon relative to the label (defaults to 'start')
 * @property {boolean} iconOnly - Whether the button contains only an icon (auto-detected, but can be set manually)
 * @property {'button' | 'submit' | 'reset'} type - What a click does to the form the button belongs to (defaults to 'button', which does nothing)
 *
 * @fires {CustomEvent<{sourceEvent: Event}>} ae-button-click - Fired when the button is clicked and not disabled. Cancelable: `preventDefault()` stops a submit or reset.
 *
 * @slot - Button label text (default slot)
 * @slot icon - Icon content (SVG or other icon element)
 *
 * @csspart base - The button element itself
 * @csspart label - Text wrapper element for the default slot content
 * @csspart icon - The icon wrapper element
 *
 * @cssproperty --ae-button-bg-primary - Primary button background color (default: #5e7ce2)
 * @cssproperty --ae-button-fg-primary - Primary button text color (default: white)
 * @cssproperty --ae-button-bg-primary-hover - Primary button hover background color (default: #4b69c8)
 * @cssproperty --ae-button-bg-secondary - Secondary button background color (default: #f3f4f6)
 * @cssproperty --ae-button-fg-secondary - Secondary button text color (default: #333333)
 * @cssproperty --ae-button-bg-secondary-hover - Secondary button hover background color (default: #e5e7eb)
 * @cssproperty --ae-button-bg-ghost - Ghost button background color (default: transparent)
 * @cssproperty --ae-button-fg-ghost - Ghost button text color (default: #5e7ce2)
 * @cssproperty --ae-button-bg-ghost-hover - Ghost button hover background color (default: rgba(94, 124, 226, 0.08))
 * @cssproperty --ae-button-radius - Button border radius (default: 0.375rem)
 * @cssproperty --ae-button-padding-x - Horizontal padding (default: 1rem)
 * @cssproperty --ae-button-padding-y - Vertical padding (default: 0.5rem)
 * @cssproperty --ae-button-gap - Space between icon and label (default: 0.5rem)
 * @cssproperty --ae-button-transition-duration - Transition duration for hover effects (default: 200ms)
 * @cssproperty --ae-button-transition-timing - Transition timing function (default: ease)
 *
 * @example
 * ```html
 * <ae-button variant="primary">Click me</ae-button>
 * ```
 *
 * @example
 * ```html
 * <ae-button variant="secondary" size="lg">
 *   <svg slot="icon" width="20" height="20">...</svg>
 *   Save Document
 * </ae-button>
 * ```
 *
 * @example
 * ```html
 * <ae-button icon-only aria-label="Settings">
 *   <svg slot="icon" width="20" height="20">...</svg>
 * </ae-button>
 * ```
 */
@customElement('ae-button')
export class AeButton extends LitElement {
  static styles = buttonStyles;

  /** @internal */
  static formAssociated = true;

  private _internals = this.attachInternals();

  /**
   * The visual style of the button
   * @type {'primary' | 'secondary' | 'ghost'}
   */
  @property({ type: String, reflect: true })
  accessor variant: 'primary' | 'secondary' | 'ghost' = 'primary';

  /**
   * The size of the button
   * @type {'sm' | 'md' | 'lg'}
   */
  @property({ type: String, reflect: true })
  accessor size: 'sm' | 'md' | 'lg' = 'md';

  /**
   * Whether the button is disabled
   */
  @property({ type: Boolean, reflect: true })
  accessor disabled = false;

  /**
   * The position of the icon relative to the label
   * @type {'start' | 'end'}
   */
  @property({ type: String, reflect: true, attribute: 'icon-position' })
  accessor iconPosition: 'start' | 'end' = 'start';

  /**
   * What a click does to the owning form
   * @type {'button' | 'submit' | 'reset'}
   */
  @property({ type: String, reflect: true })
  accessor type: 'button' | 'submit' | 'reset' = 'button';

  /**
   * Whether the button contains only an icon
   */
  @property({ type: Boolean, reflect: true, attribute: 'icon-only' })
  accessor iconOnly = false;

  /**
   * Whether to use unstyled/headless mode (no default styles)
   */
  @property({ type: Boolean, reflect: true })
  accessor unstyled = false;

  /**
   * Expanded state of the popup this button controls, exposed on the inner button
   */
  @property({ type: String, attribute: 'aria-expanded' })
  accessor ariaExpanded: string | null = null;

  /**
   * Type of popup this button opens, exposed on the inner button
   */
  @property({ type: String, attribute: 'aria-haspopup' })
  accessor ariaHasPopup: string | null = null;

  /**
   * Accessible name of the button, exposed on the inner button. Required when it has only an icon
   */
  @property({ type: String, reflect: true, attribute: 'aria-label' })
  accessor ariaLabel: string | null = null;

  /**
   * Ids of elements that name the button, resolved next to the host. Takes precedence over aria-label
   */
  @property({ type: String, attribute: 'aria-labelledby' })
  accessor ariaLabelledBy: string | null = null;

  /** Referenced elements, looked up here because ids do not resolve inside the shadow root. */
  private get _labels(): Element[] {
    const root = this.getRootNode() as Document | ShadowRoot;
    return (this.ariaLabelledBy ?? '')
      .split(/\s+/)
      .map((id) => (id ? root.getElementById?.(id) : null))
      .filter((label): label is HTMLElement => !!label);
  }

  updated() {
    // The live reference follows later label changes; aria-label covers browsers without it.
    const labels = this._labels;
    const button = this.shadowRoot!.querySelector('button')!;
    if ('ariaLabelledByElements' in button) {
      button.ariaLabelledByElements = labels.length ? labels : null;
    }
  }

  render() {
    const labelText = this._labels
      .map((label) => label.getAttribute('aria-label') ?? label.textContent?.trim())
      .filter(Boolean)
      .join(' ');
    return html`
      <button
        part="base"
        ?disabled=${this.disabled}
        aria-label=${labelText || (this.ariaLabel ?? nothing)}
        aria-expanded=${this.ariaExpanded ?? nothing}
        aria-haspopup=${this.ariaHasPopup ?? nothing}
        @click=${this._handleClick}
      >
        <slot name="icon" part="icon"></slot>
        <span part="label"><slot></slot></span>
      </button>
    `;
  }

  private _handleClick(e: Event) {
    if (this.disabled) {
      e.preventDefault();
      return;
    }

    // Dispatch standardized event
    const proceed = this.dispatchEvent(
      new CustomEvent('ae-button-click', {
        bubbles: true,
        composed: true,
        cancelable: true,
        detail: {
          sourceEvent: e,
        },
      }),
    );

    const form = this._internals.form;
    // A listener may have disabled the button just now, before the attribute follows the property.
    // `:disabled` also covers a disabled fieldset around the button.
    if (!proceed || e.defaultPrevented || !form || this.disabled || this.matches(':disabled')) {
      return;
    }
    // Through the prototype: a control named `requestSubmit` or `reset` (this button with
    // `id="reset"`, for one) hides the form's own method of that name.
    if (this.type === 'submit') HTMLFormElement.prototype.requestSubmit.call(form);
    else if (this.type === 'reset') HTMLFormElement.prototype.reset.call(form);
  }

  /** @internal */
  connectedCallback() {
    super.connectedCallback();
    // Ids may resolve differently in a new position.
    if (this.hasUpdated && this.ariaLabelledBy) this.requestUpdate();
    // Check if we have an icon slot but no default slot
    this.updateComplete.then(() => {
      const hasIcon = this.querySelector('[slot="icon"]') !== null;
      const hasLabel = Array.from(this.childNodes).some((node) => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent?.trim() !== '';
        if (node.nodeType === Node.ELEMENT_NODE) {
          const element = node as Element;
          return !element.hasAttribute('slot');
        }
        return false;
      });

      if (hasIcon && !hasLabel) {
        this.iconOnly = true;
        if (!this.hasAttribute('aria-label') && !this.hasAttribute('aria-labelledby')) {
          if (
            typeof window !== 'undefined' &&
            (window as unknown as Record<string, unknown>).__DEV__
          ) {
            console.warn(
              'ae-button: icon-only button should have an aria-label or aria-labelledby attribute for accessibility.',
            );
          }
        }
      }
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-button': AeButton;
  }
}
