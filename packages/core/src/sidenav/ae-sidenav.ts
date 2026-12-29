import { LitElement, type PropertyValues, html, nothing } from 'lit';
import { property, query } from 'lit/decorators.js';
import { ifDefined } from 'lit/directives/if-defined.js';
import { customElement } from '../internal/custom-element';
import { type SidenavIcon, renderIcon } from './icon';
import { type SidenavGroup, type SidenavItem, groupItems, readItems } from './item';
import { sidenavStyles } from './styles';
import { safeLink } from './url';

const jsonAttribute = (fallback: () => unknown) => ({
  fromAttribute: (value: string | null) => {
    if (!value) return fallback();
    try {
      return JSON.parse(value);
    } catch {
      return fallback();
    }
  },
});

/**
 * A side menu from JSON. On a wide window it is a column with icons and names, or with icons
 * only (`collapsed`). On a narrow one (`breakpoint`) it slides in over the page as a dialog.
 *
 * The button that opens it belongs to the page: call `toggle()` from it, and copy `expanded`
 * from `ae-sidenav-toggle` to its `aria-expanded`.
 *
 * It holds links, not tabs: every item is a tab stop, and Enter follows it. As a dialog it
 * keeps the focus inside, closes with Escape, with a click beside it or when an item is
 * chosen, and gives the focus back to the button that opened it.
 *
 * Items may come from a content system. They are text and never HTML; a link is followed only
 * for http, https, mailto, tel and the page's own protocol.
 *
 * @element ae-sidenav
 *
 * @property {SidenavItem[]} items - The entries: `{ id, label, href?, target?, icon?, badge?, disabled?, group?, placement? }`
 * @property {Record<string, SidenavIcon>} icons - Icons by name, for items that say `icon: 'home'`
 * @property {string} current - Id of the item that is open
 * @property {boolean} collapsed - Show icons only (on a wide window)
 * @property {boolean} open - Whether the menu is shown over the page (on a narrow window)
 * @property {string} breakpoint - At this window width or less the menu is shown over the page; empty for never
 * @property {string} label - Accessible name of the navigation
 *
 * @fires {CustomEvent<{id: string, item: SidenavItem}>} ae-sidenav-select - An item was chosen. Cancel it to keep a link from being followed, for example in an app with its own router
 * @fires {CustomEvent<{expanded: boolean, overlay: boolean}>} ae-sidenav-toggle - The menu was opened, closed, collapsed or expanded, or the window crossed the breakpoint
 *
 * @slot header - Content above the items
 * @slot footer - Content below the items
 * @slot icon-{id} - Any element as the icon of the item with that id, in place of its `icon`
 *
 * @csspart base - The navigation
 * @csspart dialog - The dialog that holds it on a narrow window
 * @csspart list - A list of items
 * @csspart group - The heading of a group
 * @csspart item - A link or button
 * @csspart current - The item that is open (in addition to `item`)
 * @csspart icon - The box around an icon
 * @csspart label - The name of an item
 * @csspart badge - The badge of an item
 *
 * @cssproperty --ae-sidenav-width - Width with names (default: 15rem)
 * @cssproperty --ae-sidenav-width-collapsed - Width with icons only (default: 4.5rem)
 * @cssproperty --ae-sidenav-width-overlay - Width over the page (default: 18rem, at most 85% of the window)
 * @cssproperty --ae-sidenav-padding - Space around the items
 * @cssproperty --ae-sidenav-gap - Space between items
 * @cssproperty --ae-sidenav-bg - Background
 * @cssproperty --ae-sidenav-border - Line at the edge
 * @cssproperty --ae-sidenav-shadow - Shadow over the page
 * @cssproperty --ae-sidenav-backdrop-bg - What covers the page behind it
 * @cssproperty --ae-sidenav-transition - Duration of sliding in (default: 160ms)
 * @cssproperty --ae-sidenav-item-height - Smallest height of an item (default: 3rem)
 * @cssproperty --ae-sidenav-item-padding - Space left and right inside an item
 * @cssproperty --ae-sidenav-item-gap - Space between icon and name
 * @cssproperty --ae-sidenav-item-border-radius - Rounding of an item
 * @cssproperty --ae-sidenav-item-font - Font of an item, as the CSS `font` shorthand
 * @cssproperty --ae-sidenav-item-color - Text and icon color
 * @cssproperty --ae-sidenav-item-color-hover - Text and icon color under the pointer
 * @cssproperty --ae-sidenav-item-bg-hover - Background under the pointer
 * @cssproperty --ae-sidenav-item-color-current - Text and icon color of the open item
 * @cssproperty --ae-sidenav-item-bg-current - Background of the open item
 * @cssproperty --ae-sidenav-item-marker-color - Line beside the open item
 * @cssproperty --ae-sidenav-item-marker-width - Width of that line (default: 3px)
 * @cssproperty --ae-sidenav-item-focus-ring - Focus outline color
 * @cssproperty --ae-sidenav-icon-size - Width and height of an icon (default: 1.5rem)
 * @cssproperty --ae-sidenav-icon-color - Icon color, when it is not that of the text
 * @cssproperty --ae-sidenav-icon-stroke-width - Line width of drawn icons (default: 1.5)
 * @cssproperty --ae-sidenav-group-color - Color of a group heading
 * @cssproperty --ae-sidenav-badge-bg - Background of a badge
 * @cssproperty --ae-sidenav-badge-color - Text color of a badge
 *
 * @example
 * ```html
 * <button id="menu" aria-label="Menu">☰</button>
 * <ae-sidenav
 *   label="Main"
 *   current="home"
 *   items='[
 *     { "id": "home", "label": "Home", "href": "#home", "icon": "M4 11l8-7 8 7v9h-5v-6H9v6H4z" },
 *     { "id": "inbox", "label": "Inbox", "href": "#inbox", "icon": "✉", "badge": 3 }
 *   ]'
 * ></ae-sidenav>
 * ```
 */
@customElement('ae-sidenav')
export class AeSidenav extends LitElement {
  static styles = sidenavStyles;

  @property({ type: Array, converter: jsonAttribute(() => []) })
  accessor items: SidenavItem[] = [];

  @property({ type: Object, converter: jsonAttribute(() => ({})) })
  accessor icons: Record<string, SidenavIcon> = {};

  @property({ type: String })
  accessor current = '';

  @property({ type: Boolean, reflect: true })
  accessor collapsed = false;

  @property({ type: Boolean, reflect: true })
  accessor open = false;

  @property({ type: String })
  accessor breakpoint = '48rem';

  @property({ type: String })
  accessor label = 'Main';

  @query('dialog')
  private accessor dialog!: HTMLDialogElement | null;

  private media?: MediaQueryList;
  /** What `ae-sidenav-toggle` said last, so it speaks only of changes. */
  private told?: string;
  private readonly onMedia = () => this.requestUpdate();

  /** Whether the menu is shown over the page, because the window is narrow. */
  get overlay(): boolean {
    return this.media?.matches ?? false;
  }

  /** Whether the names can be read: open over the page, or not collapsed beside it. */
  get expanded(): boolean {
    return this.overlay ? this.open : !this.collapsed;
  }

  /** What the page's menu button does: opens or closes it, or switches to icons only and back. */
  toggle(): void {
    if (this.overlay) this.open = !this.open;
    else this.collapsed = !this.collapsed;
  }

  connectedCallback() {
    super.connectedCallback();
    this.watch();
    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.media?.removeEventListener('change', this.onMedia);
    this.media = undefined;
  }

  private watch(): void {
    this.media?.removeEventListener('change', this.onMedia);
    this.media = this.breakpoint ? window.matchMedia(`(max-width: ${this.breakpoint})`) : undefined;
    this.media?.addEventListener('change', this.onMedia);
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('breakpoint') && this.isConnected) this.watch();
    if (!this.overlay) this.open = false;
  }

  protected updated(): void {
    this.toggleAttribute('overlay', this.overlay);
    // The browser's dialog keeps the focus inside, handles Escape and returns the focus.
    if (this.dialog && this.isConnected && this.dialog.open !== this.open) {
      if (this.open) this.dialog.showModal();
      else this.dialog.close();
    }
    const detail = { expanded: this.expanded, overlay: this.overlay };
    const state = JSON.stringify(detail);
    if (this.told !== undefined && this.told !== state) {
      this.dispatchEvent(
        new CustomEvent('ae-sidenav-toggle', { detail, bubbles: true, composed: true }),
      );
    }
    this.told = state;
  }

  private choose(item: SidenavItem, event: MouseEvent): void {
    // Opening a link in a new tab or window leaves this page as it is.
    if (item.href && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    const selected = new CustomEvent('ae-sidenav-select', {
      detail: { id: item.id, item },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    if (!this.dispatchEvent(selected)) event.preventDefault();
    this.open = false;
  }

  /** A click beside the panel lands on the dialog itself. */
  private onDialogClick(event: Event): void {
    if (event.target === this.dialog) this.open = false;
  }

  private onDialogClose(): void {
    this.open = false;
  }

  private renderItem(item: SidenavItem) {
    const { id, label, badge } = item;
    const isCurrent = id === this.current;
    const hasBadge = (typeof badge === 'string' && badge !== '') || typeof badge === 'number';
    const content = html`
      <span part="icon" class="icon" aria-hidden="true">
        <slot name="icon-${id}">${renderIcon(item.icon, this.icons ?? {}, label)}</slot>
      </span>
      <span part="label" class="label">${label}</span>
      ${hasBadge ? html`<span part="badge" class="badge">${badge}</span>` : nothing}
    `;
    const part = isCurrent ? 'item current' : 'item';
    const title = this.collapsed && !this.overlay ? label : nothing;
    const href = safeLink(item.href);
    const isNewTab = item.target === '_blank';
    if (href === undefined || item.disabled === true) {
      // A link that may not be followed is shown and does nothing.
      const isDisabled = item.disabled === true || Boolean(item.href);
      return html`
        <button
          type="button"
          part=${part}
          class="item"
          title=${title}
          aria-current=${isCurrent ? 'page' : nothing}
          ?disabled=${isDisabled}
          @click=${(event: MouseEvent) => this.choose(item, event)}
        >
          ${content}
        </button>
      `;
    }
    return html`
      <a
        part=${part}
        class="item"
        href=${href}
        title=${title}
        target=${ifDefined(isNewTab ? '_blank' : undefined)}
        rel=${ifDefined(isNewTab ? 'noopener noreferrer' : undefined)}
        aria-current=${isCurrent ? 'page' : nothing}
        @click=${(event: MouseEvent) => this.choose(item, event)}
      >
        ${content}
      </a>
    `;
  }

  private renderGroup = ({ heading, items }: SidenavGroup) => {
    const entries = items.map((item) => html`<li>${this.renderItem(item)}</li>`);
    if (!heading)
      return html`<ul part="list" role="list">
        ${entries}
      </ul>`;
    return html`
      <div class="group">
        <span part="group" class="heading" aria-hidden="true">${heading}</span>
        <ul part="list" role="list" aria-label=${heading}>
          ${entries}
        </ul>
      </div>
    `;
  };

  private renderMenu() {
    const items = readItems(this.items);
    const isAtEnd = (item: SidenavItem) => item.placement === 'end';
    const compact = !this.overlay && this.collapsed;
    return html`
      <nav part="base" class="base ${compact ? 'compact' : ''}" aria-label=${this.label || 'Main'}>
        <slot name="header"></slot>
        ${groupItems(items.filter((item) => !isAtEnd(item))).map(this.renderGroup)}
        <div class="end">
          ${groupItems(items.filter(isAtEnd)).map(this.renderGroup)}
          <slot name="footer"></slot>
        </div>
      </nav>
    `;
  }

  render() {
    if (!this.overlay) return this.renderMenu();
    return html`
      <dialog
        part="dialog"
        aria-label=${this.label || 'Main'}
        @click=${this.onDialogClick}
        @close=${this.onDialogClose}
      >
        ${this.renderMenu()}
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-sidenav': AeSidenav;
  }
}
