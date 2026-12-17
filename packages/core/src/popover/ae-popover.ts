import { LitElement, html } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';
import { containsOpenPopover } from '../internal/open-popover';
import { popoverStyles } from './styles';

/**
 * A popover component for displaying floating content relative to a trigger element.
 *
 * Keyboard and focus: the slotted trigger is the tab stop and carries the popup state
 * (`aria-expanded`, and `aria-haspopup` unless `trigger="hover"`). A plain trigger that
 * cannot receive focus, such as a `span`, becomes a button that Enter or Space
 * activates; a custom element trigger must be focusable itself. Escape closes an open
 * popover and, when focus is in its content, returns focus to the trigger.
 *
 * @element ae-popover
 *
 * @property {boolean} open - Whether the popover is open
 * @property {string} trigger - How the popover is triggered (click, hover, manual)
 * @property {string} placement - Placement of the popover relative to trigger (top, bottom, left, right, etc.)
 * @property {boolean} arrow - Whether to show an arrow pointing to the trigger
 * @property {number} offset - Distance in pixels from the trigger
 * @property {boolean} closeOnClickOutside - Whether to close when clicking outside
 * @property {string} ariaLabel - Accessible name for the popover content (defaults to the trigger text)
 *
 * @fires {CustomEvent<void>} ae-popover-open - Fired when the popover opens
 * @fires {CustomEvent<void>} ae-popover-close - Fired when the popover closes
 *
 * @slot trigger - The trigger element
 * @slot - The popover content
 *
 * @csspart trigger - The trigger container
 * @csspart popover - The popover container
 * @csspart arrow - The arrow element
 *
 * @example
 * ```html
 * <ae-popover>
 *   <button slot="trigger">Click me</button>
 *   <div>Popover content</div>
 * </ae-popover>
 * ```
 */
@customElement('ae-popover')
export class AePopover extends LitElement {
  static styles = popoverStyles;

  @property({ type: Boolean, reflect: true })
  accessor open = false;

  @property({ type: String })
  accessor trigger: 'click' | 'hover' | 'manual' = 'click';

  @property({ type: String })
  accessor placement:
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'top-start'
    | 'top-end'
    | 'bottom-start'
    | 'bottom-end'
    | 'left-start'
    | 'left-end'
    | 'right-start'
    | 'right-end' = 'bottom';

  @property({ type: Boolean })
  accessor arrow = true;

  @property({ type: Number })
  accessor offset = 8;

  @property({ type: Boolean, attribute: 'close-on-click-outside' })
  accessor closeOnClickOutside = true;

  @property({ type: String, attribute: 'aria-label' })
  accessor ariaLabel = '';

  @query('[part="trigger"]')
  private accessor triggerElement!: HTMLElement;

  @query('[part="popover"]')
  private accessor popoverElement!: HTMLElement;

  @state()
  private accessor popoverStyles = '';

  private _handleDocumentClick = this.handleDocumentClick.bind(this);
  private _hoverTimeout?: number;
  private _slottedTrigger: HTMLElement | null = null;
  private _addedTriggerAttributes: string[] = [];

  connectedCallback() {
    super.connectedCallback();
    // The host sees Escape before containers such as a modal; the document covers focus elsewhere.
    this.addEventListener('keydown', this._handleEscape);
    document.addEventListener('keydown', this._handleEscape);
    if (this.closeOnClickOutside) {
      document.addEventListener('click', this._handleDocumentClick);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('keydown', this._handleEscape);
    document.removeEventListener('click', this._handleDocumentClick);
    if (this._hoverTimeout) {
      clearTimeout(this._hoverTimeout);
    }
  }

  updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);
    this._syncTrigger();

    if (changedProperties.has('open') && this.open) {
      // Defer positioning to ensure DOM is fully rendered
      requestAnimationFrame(() => {
        this.updatePosition();
      });
    }
  }

  /** Mirror popup state onto the slotted trigger, which is what users focus. */
  private _syncTrigger = () => {
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="trigger"]');
    const trigger = (slot?.assignedElements({ flatten: true })[0] as HTMLElement) ?? null;

    if (trigger !== this._slottedTrigger) {
      for (const name of this._addedTriggerAttributes) this._slottedTrigger?.removeAttribute(name);
      this._addedTriggerAttributes = ['aria-expanded', 'aria-haspopup'];
      this._slottedTrigger = trigger;

      // Custom elements manage their own focus, so only plain elements are adapted.
      if (trigger && !trigger.localName.includes('-') && !this._isFocusable(trigger)) {
        for (const [name, value] of [
          ['tabindex', '0'],
          ['role', 'button'],
        ]) {
          if (trigger.hasAttribute(name)) continue;
          trigger.setAttribute(name, value);
          this._addedTriggerAttributes.push(name);
        }
      }
    }

    if (!trigger) return;
    trigger.setAttribute('aria-expanded', String(this.open));
    if (this.trigger === 'hover') {
      trigger.removeAttribute('aria-haspopup');
    } else {
      trigger.setAttribute('aria-haspopup', 'dialog');
    }
  };

  private get _triggerText() {
    return this.querySelector(':scope > [slot="trigger"]')?.textContent?.trim();
  }

  private _isFocusable(element: HTMLElement) {
    return (
      element.tabIndex >= 0 ||
      element.querySelector('a[href], button, input, select, textarea, [tabindex]') !== null
    );
  }

  private handleTriggerKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return;

    // Native buttons and custom elements already turn these keys into clicks.
    const trigger = this._slottedTrigger;
    if (trigger && event.target === trigger && this._addedTriggerAttributes.includes('role')) {
      event.preventDefault();
      trigger.click();
    }
  }

  private _handleEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.open || event.defaultPrevented || event.isComposing) return;
    if (containsOpenPopover(this)) return;

    event.preventDefault();
    event.stopPropagation();
    const focusWithin = this.popoverElement?.matches(':focus-within');
    this.hide();
    if (focusWithin) this._focusTrigger();
  };

  /** Focus the trigger, or the first control inside a trigger that is only a wrapper. */
  private _focusTrigger() {
    const trigger = this._slottedTrigger;
    if (!trigger) return;
    const controls = 'a[href], button, input, select, textarea, [tabindex]';
    for (const target of [
      trigger,
      ...trigger.querySelectorAll<HTMLElement>(controls),
      ...(trigger.shadowRoot?.querySelectorAll<HTMLElement>(controls) ?? []),
    ]) {
      target.focus();
      if (trigger.matches(':focus-within')) return;
    }
  }

  private updatePosition() {
    if (!this.triggerElement || !this.popoverElement) return;

    const triggerRect = this.triggerElement.getBoundingClientRect();
    const popoverRect = this.popoverElement.getBoundingClientRect();

    let top = 0;
    let left = 0;

    switch (this.placement) {
      case 'top':
        top = triggerRect.top - popoverRect.height - this.offset;
        left = triggerRect.left + (triggerRect.width - popoverRect.width) / 2;
        break;
      case 'top-start':
        top = triggerRect.top - popoverRect.height - this.offset;
        left = triggerRect.left;
        break;
      case 'top-end':
        top = triggerRect.top - popoverRect.height - this.offset;
        left = triggerRect.right - popoverRect.width;
        break;
      case 'bottom':
        top = triggerRect.bottom + this.offset;
        left = triggerRect.left + (triggerRect.width - popoverRect.width) / 2;
        break;
      case 'bottom-start':
        top = triggerRect.bottom + this.offset;
        left = triggerRect.left;
        break;
      case 'bottom-end':
        top = triggerRect.bottom + this.offset;
        left = triggerRect.right - popoverRect.width;
        break;
      case 'left':
        top = triggerRect.top + (triggerRect.height - popoverRect.height) / 2;
        left = triggerRect.left - popoverRect.width - this.offset;
        break;
      case 'left-start':
        top = triggerRect.top;
        left = triggerRect.left - popoverRect.width - this.offset;
        break;
      case 'left-end':
        top = triggerRect.bottom - popoverRect.height;
        left = triggerRect.left - popoverRect.width - this.offset;
        break;
      case 'right':
        top = triggerRect.top + (triggerRect.height - popoverRect.height) / 2;
        left = triggerRect.right + this.offset;
        break;
      case 'right-start':
        top = triggerRect.top;
        left = triggerRect.right + this.offset;
        break;
      case 'right-end':
        top = triggerRect.bottom - popoverRect.height;
        left = triggerRect.right + this.offset;
        break;
    }

    this.popoverStyles = `top: ${top}px; left: ${left}px;`;
  }

  private handleTriggerClick(event: Event) {
    event.stopPropagation();
    if (this.trigger === 'click') {
      this.toggle();
    }
  }

  private handleTriggerMouseEnter() {
    if (this.trigger === 'hover') {
      if (this._hoverTimeout) {
        clearTimeout(this._hoverTimeout);
      }
      this.show();
    }
  }

  private handleTriggerMouseLeave() {
    if (this.trigger === 'hover') {
      this._hoverTimeout = window.setTimeout(() => {
        this.hide();
      }, 200);
    }
  }

  private handlePopoverMouseEnter() {
    if (this.trigger === 'hover' && this._hoverTimeout) {
      clearTimeout(this._hoverTimeout);
    }
  }

  private handlePopoverMouseLeave() {
    if (this.trigger === 'hover') {
      this._hoverTimeout = window.setTimeout(() => {
        this.hide();
      }, 200);
    }
  }

  private handleDocumentClick(event: Event) {
    if (!this.open || !this.closeOnClickOutside) return;

    const path = event.composedPath();
    if (!path.includes(this)) {
      this.hide();
    }
  }

  public toggle() {
    if (this.open) {
      this.hide();
    } else {
      this.show();
    }
  }

  public show() {
    if (!this.open) {
      this.open = true;
      this.dispatchEvent(new CustomEvent('ae-popover-open', { bubbles: true, composed: true }));
    }
  }

  public hide() {
    if (this.open) {
      this.open = false;
      this.dispatchEvent(new CustomEvent('ae-popover-close', { bubbles: true, composed: true }));
    }
  }

  render() {
    return html`
      <div
        part="trigger"
        class="popover-trigger"
        @click="${this.handleTriggerClick}"
        @keydown="${this.handleTriggerKeyDown}"
        @mouseenter="${this.handleTriggerMouseEnter}"
        @mouseleave="${this.handleTriggerMouseLeave}"
      >
        <slot name="trigger" @slotchange="${this._syncTrigger}"></slot>
      </div>

      ${
        this.open
          ? html`
              <div
                part="popover"
                class="popover-content"
                role="${this.trigger === 'hover' ? 'tooltip' : 'dialog'}"
                aria-label="${this.ariaLabel || this._triggerText || 'Popover'}"
                style="${this.popoverStyles}"
                @mouseenter="${this.handlePopoverMouseEnter}"
                @mouseleave="${this.handlePopoverMouseLeave}"
              >
                ${this.arrow ? html` <div part="arrow" class="popover-arrow"></div> ` : ''}
                <slot></slot>
              </div>
            `
          : ''
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-popover': AePopover;
  }
}
