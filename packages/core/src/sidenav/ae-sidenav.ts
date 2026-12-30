import { LitElement, type PropertyValues, adoptStyles, html, nothing, svg } from 'lit';
import { property, query } from 'lit/decorators.js';
import { ifDefined } from 'lit/directives/if-defined.js';
import { customElement } from '../internal/custom-element';
import { type SidenavIcon, renderIcon } from './icon';
import {
  type SidenavFeature,
  type SidenavHost,
  type SidenavPart,
  onSidenavFeature,
  sidenavFeatures,
} from './features';
import {
  type SidenavGroup,
  type SidenavItem,
  type SidenavTree,
  eachItem,
  groupItems,
  readItems,
} from './item';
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
 * An item may hold other items (`children`, three levels in all). They open in place below it:
 * an item without a link opens when it is used, and one with a link has a button of its own
 * for that. The items above `current` open by themselves. With icons only, using an item
 * that holds others shows the names again and opens it.
 *
 * Other ways of showing children are features a page loads by name, so a small menu does not
 * carry them: `import '@aetherui-kit/core/sidenav/flyout'` shows them in a panel beside the
 * item, with icons only, for an item with `display: 'flyout'`, or as `submenu` says.
 *
 * It holds links, not tabs: every item is a tab stop, and Enter follows it. The arrow keys
 * move through what is shown, Home and End go to the first and last item, the arrow toward the
 * end of the line opens an item or steps into it and the other one closes it or steps out, and
 * a letter goes to the next item that begins with it. As a dialog it
 * keeps the focus inside, closes with Escape, with a click beside it or when an item is
 * chosen, and gives the focus back to the button that opened it.
 *
 * Items may come from a content system. They are text and never HTML; a link is followed only
 * for http, https, mailto, tel and the page's own protocol.
 *
 * @element ae-sidenav
 *
 * @property {SidenavItem[]} items - The entries: `{ id, label, href?, target?, icon?, badge?, disabled?, group?, placement?, children?, defaultExpanded? }`
 * @property {string[]} expandedIds - Ids of the items whose children are shown. The menu changes it when one is opened or closed
 * @property {boolean} singleExpand - Opening an item closes the others on its level
 * @property {'inline' | 'flyout' | 'auto'} submenu - Where the children of an item of the first level are shown when names are shown: below it, in a panel beside it, or in a panel when there are more than `flyoutThreshold`. Panels need the flyout feature
 * @property {number} flyoutThreshold - With `submenu="auto"`, the number of children above which a panel is used (default: 8)
 * @property {number} hoverOpenDelay - Milliseconds the pointer rests on an item before its panel opens (default: 150)
 * @property {number} hoverCloseDelay - Milliseconds after the pointer has left before the panel closes (default: 300)
 * @property {'start' | 'end'} side - The edge of the page the menu is at (default: start). The border, the panel over the page, panels and names beside items follow it
 * @property {'comfortable' | 'compact'} density - How tall the items are (default: comfortable)
 * @property {'plain' | 'floating'} variant - `floating` stands free of the edge, with rounding and a shadow (default: plain)
 * @property {boolean} wrapLabels - A name that does not fit goes on to a second line; without it the name is cut on one line
 * @property {'none' | 'exact' | 'prefix'} match - How the menu finds the open item itself from the address of the page (default: none). Needs the routing feature
 * @property {string} storageKey - With a key, `collapsed` and `expandedIds` are kept in `localStorage` under it and read again on the next visit. Needs the storage feature
 * @property {boolean} noHover - Panels open with a click or the keyboard only
 * @property {boolean} expandOnHover - With icons only, the names are shown over the page while the pointer or the focus is in the menu. Needs the hover feature
 * @property {Record<string, SidenavIcon>} icons - Icons by name, for items that say `icon: 'home'`
 * @property {string} current - Id of the item that is open
 * @property {boolean} collapsed - Show icons only (on a wide window)
 * @property {boolean} open - Whether the menu is shown over the page (on a narrow window)
 * @property {string} breakpoint - At this window width or less the menu is shown over the page; empty for never
 * @property {string} label - Accessible name of the navigation
 *
 * @fires {CustomEvent<{id: string, item: SidenavItem}>} ae-sidenav-select - An item was chosen. Cancel it to keep a link from being followed, for example in an app with its own router
 * @fires {CustomEvent<{id: string, item: SidenavItem | undefined, path: string[]}>} ae-sidenav-current-change - The menu found another open item from the address of the page (routing feature). `path` holds the ids above it, for a breadcrumb
 * @fires {CustomEvent<{expanded: boolean, overlay: boolean, peek: boolean}>} ae-sidenav-toggle - The menu was opened, closed, collapsed or expanded, or the window crossed the breakpoint. `peek` says the names are shown only while the pointer or the focus is in the menu, which is not the user's choice to remember
 *
 * @fires {CustomEvent<{id: string, expanded: boolean, expandedIds: string[]}>} ae-sidenav-expand - The user is about to show or hide the children of an item in place. Cancel it to keep them as they are. Not sent for what the menu opens by itself (the items above `current`, `defaultExpanded`), nor for a panel beside the menu, which is not part of `expandedIds`
 *
 * @slot header - Content above the items
 * @slot footer - Content below the items
 * @slot icon-{id} - Any element as the icon of the item with that id, in place of its `icon`
 * @slot flyout-footer-{id} - Content under the columns of the wide panel of that item (mega feature)
 *
 * @csspart base - The navigation
 * @csspart dialog - The dialog that holds it on a narrow window
 * @csspart list - A list of items
 * @csspart group - The heading of a group
 * @csspart item - A link or button
 * @csspart current - The item that is open (in addition to `item`)
 * @csspart within - A closed item that holds the open one (in addition to `item`)
 * @csspart sublist - The list of an item's children (in addition to `list`)
 * @csspart toggle - The button that shows the children of an item that is a link
 * @csspart chevron - The arrow of an item that holds others
 * @csspart tip - The name of an item beside it, with icons only (hover feature)
 * @csspart flyout - The panel beside an item (flyout feature)
 * @csspart flyout-heading - The name of the item at the top of its panel (flyout feature)
 * @csspart mega - A wide panel (in addition to `flyout`; mega feature)
 * @csspart mega-filter - The box that narrows the links of a wide panel (mega feature)
 * @csspart mega-body - The columns of a wide panel (mega feature)
 * @csspart mega-column - One column (mega feature)
 * @csspart mega-heading - The name above a column (mega feature)
 * @csspart mega-empty - What a wide panel says when no link matches (mega feature)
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
 * @cssproperty --ae-sidenav-indent - How far each level below the first is moved in (default: 1.5rem)
 * @cssproperty --ae-sidenav-chevron-size - Width and height of the arrow (default: 1rem)
 * @cssproperty --ae-sidenav-item-height-compact - Height of an item with `density="compact"` (default: 2.25rem)
 * @cssproperty --ae-sidenav-item-padding-compact - Space left and right of an item with `density="compact"` (default: 1rem)
 * @cssproperty --ae-sidenav-floating-inset - Space around a `floating` menu (default: 0.5rem)
 * @cssproperty --ae-sidenav-floating-border-radius - Its rounding (default: 0.75rem)
 * @cssproperty --ae-sidenav-tip-bg - Background of the name beside an item
 * @cssproperty --ae-sidenav-tip-color - Its text color
 * @cssproperty --ae-sidenav-tip-border-radius - Its rounding
 * @cssproperty --ae-sidenav-peek-z-index - Stacking of the menu while its names are shown over the page (default: 10)
 * @cssproperty --ae-sidenav-flyout-width - Width of a panel (default: 15rem)
 * @cssproperty --ae-sidenav-flyout-gap - Space between the menu and a panel (default: 0.25rem)
 * @cssproperty --ae-sidenav-flyout-padding - Space around the items of a panel (default: 0.5rem 0)
 * @cssproperty --ae-sidenav-flyout-bg - Background of a panel
 * @cssproperty --ae-sidenav-flyout-border - Line around a panel
 * @cssproperty --ae-sidenav-flyout-border-radius - Rounding of a panel
 * @cssproperty --ae-sidenav-flyout-shadow - Shadow of a panel
 * @cssproperty --ae-sidenav-mega-column-width - Width of a column of a wide panel (default: 13rem)
 * @cssproperty --ae-sidenav-mega-gap - Space between its columns (default: 1.5rem)
 * @cssproperty --ae-sidenav-mega-padding - Space around its content (default: 1rem)
 * @cssproperty --ae-sidenav-mega-filter-border - Line around its box
 * @cssproperty --ae-sidenav-mega-filter-border-radius - Rounding of its box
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
export class AeSidenav extends LitElement implements SidenavHost {
  static styles = sidenavStyles;

  @property({ type: Array, converter: jsonAttribute(() => []) })
  accessor items: SidenavItem[] = [];

  @property({ type: Object, converter: jsonAttribute(() => ({})) })
  accessor icons: Record<string, SidenavIcon> = {};

  @property({ type: String })
  accessor current = '';

  @property({ type: Array, attribute: 'expanded-ids', converter: jsonAttribute(() => []) })
  accessor expandedIds: string[] = [];

  @property({ type: Boolean, attribute: 'single-expand' })
  accessor singleExpand = false;

  @property({ type: String })
  accessor submenu: 'inline' | 'flyout' | 'auto' = 'inline';

  @property({ type: Number, attribute: 'flyout-threshold' })
  accessor flyoutThreshold = 8;

  @property({ type: Number, attribute: 'hover-open-delay' })
  accessor hoverOpenDelay = 150;

  @property({ type: Number, attribute: 'hover-close-delay' })
  accessor hoverCloseDelay = 300;

  @property({ type: Boolean, attribute: 'no-hover' })
  accessor noHover = false;

  @property({ type: Boolean, attribute: 'expand-on-hover' })
  accessor expandOnHover = false;

  @property({ type: Boolean, reflect: true })
  accessor collapsed = false;

  @property({ type: Boolean, reflect: true })
  accessor open = false;

  @property({ type: String })
  accessor breakpoint = '48rem';

  @property({ type: String, reflect: true })
  accessor side: 'start' | 'end' = 'start';

  @property({ type: String, reflect: true })
  accessor density: 'comfortable' | 'compact' = 'comfortable';

  @property({ type: String, reflect: true })
  accessor variant: 'plain' | 'floating' = 'plain';

  @property({ type: Boolean, reflect: true, attribute: 'wrap-labels' })
  accessor wrapLabels = false;

  @property({ type: String })
  accessor label = 'Main';

  @property({ type: String })
  accessor match: 'none' | 'exact' | 'prefix' = 'none';

  @property({ type: String, attribute: 'storage-key' })
  accessor storageKey = '';

  @query('dialog')
  private accessor dialog!: HTMLDialogElement | null;

  /** Names of the optional parts the page has loaded, such as `flyout`. */
  static get features(): string[] {
    return sidenavFeatures().map((feature) => feature.name);
  }

  private media?: MediaQueryList;
  /** What `ae-sidenav-toggle` said last, so it speaks only of changes. */
  private told?: string;
  private readonly onMedia = () => this.requestUpdate();
  private tree: SidenavTree = readItems([]);
  /** Ids that were in the menu before, so `defaultExpanded` opens an item once. */
  private known = new Set<string>();
  private warned = false;
  private warnedOfPanels = false;
  private attached = new Set<string>();
  private parts: SidenavPart[] = [];
  private stopFeatures?: () => void;
  /** The item to give the focus once it is drawn. */
  private focusNext?: string;

  private isPeeking = false;

  /** @internal Set by the hover feature while the pointer or the focus is in the menu. */
  get peeking(): boolean {
    return this.isPeeking;
  }

  set peeking(value: boolean) {
    if (this.isPeeking === value) return;
    this.isPeeking = value;
    this.requestUpdate();
  }

  /** Whether the menu is shown over the page, because the window is narrow. */
  get overlay(): boolean {
    return this.media?.matches ?? false;
  }

  /** Whether the names can be read: open over the page, or not collapsed beside it. */
  get expanded(): boolean {
    return this.overlay ? this.open : !this.collapsed || this.isPeeking;
  }

  /** Looks again at the address of the page, for a router the menu cannot see. Needs `match`. */
  refreshCurrent(): void {
    for (const part of this.parts) part.refresh?.();
  }

  /** @internal */
  get menu(): SidenavItem[] {
    return this.tree.items;
  }

  /** @internal */
  pathOf(id: string): string[] {
    return this.tree.parents.get(id) ?? [];
  }

  /** What the page's menu button does: opens or closes it, or switches to icons only and back. */
  toggle(): void {
    if (this.overlay) this.open = !this.open;
    else this.collapsed = !this.collapsed;
  }

  constructor() {
    super();
    for (const feature of sidenavFeatures()) this.attach(feature);
  }

  private attach(feature: SidenavFeature): void {
    if (this.attached.has(feature.name)) return;
    this.attached.add(feature.name);
    if (!feature.controller) return;
    const part = feature.controller(this);
    this.parts.push(part);
    this.addController(part);
  }

  /** The base rules, then those of each loaded feature. */
  private adopt(): void {
    if (!(this.renderRoot instanceof ShadowRoot)) return;
    const more = sidenavFeatures().flatMap((feature) => (feature.styles ? [feature.styles] : []));
    adoptStyles(this.renderRoot, [sidenavStyles, ...more]);
  }

  connectedCallback() {
    super.connectedCallback();
    this.watch();
    // A feature may have been loaded while the element was not in a page.
    for (const feature of sidenavFeatures()) this.attach(feature);
    this.adopt();
    // A feature the page loads later joins the menus that are already there.
    this.stopFeatures = onSidenavFeature((feature) => {
      this.attach(feature);
      this.adopt();
      this.requestUpdate();
    });
    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.media?.removeEventListener('change', this.onMedia);
    this.media = undefined;
    this.stopFeatures?.();
    this.stopFeatures = undefined;
  }

  private watch(): void {
    this.media?.removeEventListener('change', this.onMedia);
    this.media = this.breakpoint ? window.matchMedia(`(max-width: ${this.breakpoint})`) : undefined;
    this.media?.addEventListener('change', this.onMedia);
  }

  private get shown(): string[] {
    return Array.isArray(this.expandedIds)
      ? this.expandedIds.filter((id) => typeof id === 'string')
      : [];
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('breakpoint') && this.isConnected) this.watch();
    if (!this.overlay && this.open) {
      // Closed while it is still there, so the browser hands the focus back to the page.
      this.dialog?.close();
      this.open = false;
    }
    if (changed.has('items')) this.readTree();
    if (changed.has('items') || changed.has('submenu')) this.warnOfPanels();
    if (changed.has('items') || changed.has('current')) this.reveal(this.current);
  }

  private readTree(): void {
    this.tree = readItems(this.items);
    if (this.tree.tooDeep && !this.warned) {
      this.warned = true;
      console.warn('ae-sidenav: items below the third level are not shown.');
    }
    const opened: string[] = [];
    eachItem(this.tree.items, (item) => {
      if (item.defaultExpanded === true && item.children && !this.known.has(item.id)) {
        opened.push(item.id);
      }
    });
    this.known = new Set(this.tree.parents.keys());
    this.show(opened);
  }

  /** A panel that was asked for and cannot be shown would otherwise fail without a word. */
  private warnOfPanels(): void {
    if (this.warnedOfPanels || this.attached.has('flyout')) return;
    const asked =
      this.submenu === 'flyout' ||
      this.submenu === 'auto' ||
      this.tree.items.some((item) => item.display === 'flyout');
    if (!asked) return;
    this.warnedOfPanels = true;
    console.warn(
      "ae-sidenav: panels need `import '@aetherui-kit/core/sidenav/flyout'`. Items open in place.",
    );
  }

  /** Opens what is above an item, so it can be seen. */
  private reveal(id: string): void {
    this.show(this.tree.parents.get(id) ?? []);
  }

  private show(ids: string[]): void {
    let shown = this.shown;
    const added = ids.filter((id) => !shown.includes(id));
    if (added.length === 0) return;
    if (this.singleExpand) {
      // One open item per level here too: what is newly open closes its neighbors.
      const level = (id: string) => (this.tree.parents.get(id) ?? []).join('\n');
      const levels = new Set(added.map(level));
      shown = shown.filter((id) => !levels.has(level(id)));
    }
    this.expandedIds = [...shown, ...added];
  }

  protected updated(changed: PropertyValues<this>): void {
    this.toggleAttribute('overlay', this.overlay);
    if (changed.has('current') || changed.has('items')) this.showCurrent();
    this.toggleAttribute('peek', this.isPeeking);
    // The browser's dialog keeps the focus inside, handles Escape and returns the focus.
    if (this.dialog && this.isConnected && this.dialog.open !== this.open) {
      if (this.open) this.dialog.showModal();
      else this.dialog.close();
    }
    const detail = { expanded: this.expanded, overlay: this.overlay, peek: this.isPeeking };
    const state = JSON.stringify(detail);
    if (this.told !== undefined && this.told !== state) {
      this.dispatchEvent(
        new CustomEvent('ae-sidenav-toggle', { detail, bubbles: true, composed: true }),
      );
    }
    this.told = state;
    if (this.focusNext !== undefined) {
      this.row(this.focusNext)?.focus();
      this.focusNext = undefined;
    }
  }

  /** Scrolls the menu, and nothing else, so far that the open item is seen. */
  private showCurrent(): void {
    const row = this.current ? this.row(this.current) : undefined;
    const menu = this.renderRoot.querySelector('nav');
    if (!row || !menu) return;
    const item = row.getBoundingClientRect();
    const view = menu.getBoundingClientRect();
    if (item.top < view.top) menu.scrollTop -= view.top - item.top;
    else if (item.bottom > view.bottom) menu.scrollTop += item.bottom - view.bottom;
  }

  /** @internal Icons only, beside the page. */
  get compact(): boolean {
    return !this.overlay && this.collapsed && !this.isPeeking;
  }

  /** The feature that shows the children of this item itself, if one does. */
  private taker(item: SidenavItem): SidenavPart | undefined {
    // With names on hover, the names take the place of panels while icons only are shown.
    if (!item.children || (this.compact && this.expandOnHover && this.attached.has('hover'))) {
      return undefined;
    }
    return this.parts.find((part) => part.takes?.(item));
  }

  /** @internal */
  itemOf(id: string | undefined): SidenavItem | undefined {
    return this.find(id);
  }

  /** @internal */
  levelOf(id: string): number {
    return (this.tree.parents.get(id)?.length ?? 0) + 1;
  }

  /** @internal */
  rowOf(id: string): HTMLElement | undefined {
    return this.row(id);
  }

  /** @internal Arrow keys, Home, End and letters among the items inside an element. */
  navigate(event: KeyboardEvent, within: Element): boolean {
    return this.move(event, within);
  }

  /** @internal */
  renderItems(items: SidenavItem[], level: number): unknown {
    let lists = 0;
    return items.map((item) => this.renderItem(item, level, () => `panel-sub-${++lists}`));
  }

  /** Shows or hides the children of an item, unless the page cancels it. */
  private setExpanded(item: SidenavItem, expanded: boolean): boolean {
    let ids = this.shown.filter((id) => id !== item.id);
    if (expanded) {
      if (this.singleExpand) {
        const above = this.tree.parents.get(item.id) ?? [];
        const level = (id: string) => (this.tree.parents.get(id) ?? []).join('\n');
        ids = ids.filter((id) => level(id) !== above.join('\n'));
      }
      ids = [...ids, item.id];
    }
    const event = new CustomEvent('ae-sidenav-expand', {
      detail: { id: item.id, expanded, expandedIds: ids },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    if (!this.dispatchEvent(event)) return false;
    this.expandedIds = ids;
    return true;
  }

  private flip(item: SidenavItem, from: 'pointer' | 'keys' = 'pointer'): void {
    const taker = this.taker(item);
    if (taker) {
      taker.open?.(item, from);
      return;
    }
    // With icons only there is no room for children: the names come back first.
    if (this.compact && this.levelOf(item.id) === 1) {
      this.collapsed = false;
      this.focusNext = item.id;
      if (!this.shown.includes(item.id)) this.setExpanded(item, true);
      return;
    }
    this.setExpanded(item, !this.shown.includes(item.id));
  }

  /** A link that stands for its children while icons only are shown opens them. */
  private follow(item: SidenavItem, event: MouseEvent, opensFirst: boolean): void {
    const inNewTab = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (!opensFirst || inNewTab) return this.choose(item, event);
    event.preventDefault();
    this.flip(item);
  }

  private choose(item: SidenavItem, event: MouseEvent): void {
    // Opening a link in a new tab or window leaves this page as it is.
    if (item.href && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    const selected = new CustomEvent('ae-sidenav-select', {
      detail: { id: item.id, item: this.tree.source.get(item.id) ?? item },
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

  private row(id: string): HTMLElement | undefined {
    return this.rows().find((node) => node.dataset.id === id);
  }

  /** The items that are shown and can be used, from top to bottom. */
  private rows(): HTMLElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('nav .item:not(:disabled)')];
  }

  private find(id: string | undefined): SidenavItem | undefined {
    let found: SidenavItem | undefined;
    eachItem(this.tree.items, (item) => {
      if (item.id === id) found = item;
    });
    return found;
  }

  private onKeydown(event: KeyboardEvent): void {
    this.move(event, event.currentTarget as Element);
  }

  /** Whether the key moved the focus or opened or closed an item. */
  private move(event: KeyboardEvent, within: Element): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return false;
    const from = event.composedPath()[0];
    if (!(from instanceof HTMLElement) || !from.classList.contains('item')) return false;
    const rows = [...within.querySelectorAll<HTMLElement>('.item:not(:disabled)')];
    const at = rows.indexOf(from);
    const item = this.find(from.dataset.id);
    const taker = item && this.taker(item);
    const hasRoom = !this.compact || (item !== undefined && this.levelOf(item.id) > 1);
    const isOpen = item !== undefined && !taker && this.shown.includes(item.id) && hasRoom;
    const towardEnd = this.matches(':dir(rtl)') ? 'ArrowLeft' : 'ArrowRight';
    const towardStart = towardEnd === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
    let to: HTMLElement | undefined;
    if (event.key === 'ArrowDown') to = rows[at + 1];
    else if (event.key === 'ArrowUp') to = rows[at - 1];
    else if (event.key === 'Home') to = rows[0];
    else if (event.key === 'End') to = rows.at(-1);
    else if (event.key === towardEnd && item?.children) {
      if (isOpen) to = rows[at + 1];
      else this.flip(item, 'keys');
    } else if (event.key === towardStart && item) {
      if (isOpen && item.children) this.setExpanded(item, false);
      else {
        const above = this.tree.parents.get(item.id)?.at(-1);
        to = rows.find((node) => node.dataset.id === above);
        if (!to) return false;
      }
    } else if ([...event.key].length === 1 && event.key !== ' ') {
      const letter = event.key.toLowerCase();
      const begins = (node: HTMLElement) =>
        (node.querySelector('.label')?.textContent ?? '').trim().toLowerCase().startsWith(letter);
      to = [...rows.slice(at + 1), ...rows.slice(0, at)].find(begins);
      if (!to) return false;
    } else return false;
    event.preventDefault();
    to?.focus();
    return true;
  }

  private renderItem(item: SidenavItem, level: number, subId: () => string): unknown {
    const { id, label, badge, children } = item;
    const isCurrent = id === this.current;
    const taker = this.taker(item);
    const panel = taker?.shown?.(item);
    // Below the first level an item is in a panel when the menu shows icons only.
    const hasRoom = !this.compact || level > 1;
    const isOpen = children !== undefined && !taker && this.shown.includes(id) && hasRoom;
    const isShown = isOpen || panel !== undefined;
    const holdsCurrent =
      children !== undefined && !isOpen && (this.tree.parents.get(this.current) ?? []).includes(id);
    const hasBadge = (typeof badge === 'string' && badge !== '') || typeof badge === 'number';
    const href = item.disabled === true ? undefined : safeLink(item.href);
    const list = panel ?? (children ? subId() : undefined);
    // Below the first level an item has an icon only when it names one.
    const drawing =
      level === 1 || item.icon !== undefined
        ? html`<span part="icon" class="icon" aria-hidden="true">
            <slot name="icon-${id}">${renderIcon(item.icon, this.icons ?? {}, label)}</slot>
          </span>`
        : nothing;
    const chevron = html`<svg part="chevron" class="chevron" viewBox="0 0 24 24" aria-hidden="true">
      ${svg`<path d="M9 6l6 6-6 6"></path>`}
    </svg>`;
    const opens = children !== undefined && href === undefined && item.disabled !== true;
    const content = html`
      ${drawing}
      <span part="label" class="label">${label}</span>
      ${
        hasBadge
          ? html`<span part="badge" class="badge"
              >${typeof badge === 'number' && badge > 99 ? '99+' : badge}</span
            >`
          : nothing
      }
      ${opens ? chevron : nothing}
    `;
    const part = `item${isCurrent ? ' current' : ''}${holdsCurrent ? ' within' : ''}`;
    const classes = `item${holdsCurrent ? ' within' : ''}`;
    const title = this.compact && level === 1 && !this.attached.has('hover') ? label : nothing;
    const isNewTab = item.target === '_blank';
    // With icons only there is no room for a second button: the item opens its children, and
    // the link is followed from the panel, or once the names are back.
    const opensFirst = children !== undefined && !hasRoom;
    let row: unknown;
    if (href === undefined) {
      // A link that may not be followed is shown and does nothing.
      const isDisabled = item.disabled === true || Boolean(item.href);
      row = html`
        <button
          type="button"
          part=${part}
          class=${classes}
          data-id=${id}
          title=${title}
          aria-current=${isCurrent ? 'page' : nothing}
          aria-expanded=${opens ? String(isShown) : nothing}
          aria-controls=${opens && isShown ? list! : nothing}
          ?disabled=${isDisabled}
          @click=${(event: MouseEvent) => (opens ? this.flip(item) : this.choose(item, event))}
        >
          ${content}
        </button>
      `;
    } else {
      row = html`
        <a
          part=${part}
          class=${classes}
          data-id=${id}
          href=${href}
          title=${title}
          target=${ifDefined(isNewTab ? '_blank' : undefined)}
          rel=${ifDefined(isNewTab ? 'noopener noreferrer' : undefined)}
          aria-current=${isCurrent ? 'page' : nothing}
          aria-expanded=${opensFirst ? String(isShown) : nothing}
          aria-controls=${opensFirst && isShown ? list! : nothing}
          @click=${(event: MouseEvent) => this.follow(item, event, opensFirst)}
        >
          ${content}
        </a>
        ${
          children && hasRoom
            ? html`<button
                type="button"
                part="toggle"
                class="toggle"
                aria-label=${label}
                aria-expanded=${String(isShown)}
                aria-controls=${isShown ? list! : nothing}
                @click=${() => this.flip(item)}
              >
                ${chevron}
              </button>`
            : nothing
        }
      `;
    }
    return html`<li>
      <div class="row">${row}</div>
      ${
        isOpen
          ? html`<ul part="list sublist" class="sub" role="list" id=${list!} aria-label=${label}>
              ${children!.map((child) => this.renderItem(child, level + 1, subId))}
            </ul>`
          : nothing
      }
    </li>`;
  }

  private renderGroup = ({ heading, items }: SidenavGroup, subId: () => string) => {
    const entries = items.map((item) => this.renderItem(item, 1, subId));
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
    const items = this.tree.items;
    const isAtEnd = (item: SidenavItem) => item.placement === 'end';
    let lists = 0;
    const subId = () => `sub-${++lists}`;
    const groups = (part: SidenavItem[]) =>
      groupItems(part).map((group) => this.renderGroup(group, subId));
    return html`
      <nav
        part="base"
        class="base ${this.compact ? 'compact' : ''}"
        aria-label=${this.label || 'Main'}
        @keydown=${this.onKeydown}
      >
        <slot name="header"></slot>
        ${groups(items.filter((item) => !isAtEnd(item)))}
        <div class="end">
          ${groups(items.filter(isAtEnd))}
          <slot name="footer"></slot>
        </div>
      </nav>
    `;
  }

  render() {
    if (!this.overlay) return [this.renderMenu(), this.parts.map((part) => part.render?.())];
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
