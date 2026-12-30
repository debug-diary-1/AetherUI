import { html, nothing } from 'lit';
import type { SidenavHost, SidenavPart } from '../features';
import type { SidenavItem } from '../item';
import { timerDelay } from '../../internal/timer-delay';

const PANEL = 'flyout';
/** Space kept between a panel and the edge of the window, in pixels. */
const EDGE = 8;

/**
 * Shows the children of an item of the first level in a panel beside it: always with icons
 * only, and with names when the item or the menu asks for it. Never over the page on a narrow
 * window, where children open in place.
 */
export class SidenavFlyout implements SidenavPart {
  private openId?: string;
  /** Opened by the pointer resting on the item: a click then keeps it, and does not close it. */
  private byHover = false;
  private focusInside = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly host: SidenavHost) {}

  takes(item: SidenavItem): boolean {
    const { host } = this;
    if (!item.children || item.disabled === true) return false;
    if (host.overlay || host.levelOf(item.id) !== 1) return false;
    if (host.compact || item.display === 'flyout') return true;
    if (item.display === 'inline') return false;
    if (host.submenu === 'flyout') return true;
    return host.submenu === 'auto' && item.children.length > Number(host.flyoutThreshold);
  }

  shown(item: SidenavItem): string | undefined {
    return item.id === this.openId ? PANEL : undefined;
  }

  open(item: SidenavItem, from: 'pointer' | 'keys'): void {
    clearTimeout(this.timer);
    if (from === 'pointer' && this.openId === item.id && !this.byHover) return this.set(undefined);
    this.byHover = false;
    this.focusInside = from === 'keys';
    this.set(item.id);
  }

  private set(id: string | undefined): void {
    if (this.openId === id) {
      this.host.requestUpdate();
      return;
    }
    this.openId = id;
    this.host.requestUpdate();
  }

  private later(id: string | undefined, delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // What was true when the pointer arrived may have changed since.
      const item = this.host.itemOf(id);
      if (id !== undefined && (this.host.noHover || !item || !this.takes(item))) return;
      this.byHover = id !== undefined;
      this.set(id);
    }, timerDelay(delay));
  }

  private get panel(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>(`#${PANEL}`);
  }

  /** The item of the menu a node belongs to, for the item itself and the button beside it. */
  private itemAt(node: EventTarget | null): SidenavItem | undefined {
    if (!(node instanceof Element) || !node.closest('nav')) return undefined;
    const row = node.closest('.row')?.querySelector<HTMLElement>('.item');
    return this.host.itemOf(row?.dataset.id);
  }

  private readonly onOver = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.host.noHover) return;
    const target = event.composedPath()[0];
    if (target instanceof Node && this.panel?.contains(target)) return clearTimeout(this.timer);
    const item = this.itemAt(target);
    if (item && this.takes(item)) {
      if (item.id === this.openId) clearTimeout(this.timer);
      else this.later(item.id, this.host.hoverOpenDelay);
    } else if (item && this.openId !== undefined) {
      this.later(undefined, this.host.hoverCloseDelay);
    }
  };

  private readonly onOut = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.host.noHover) return;
    const to = event.relatedTarget;
    const inside =
      to instanceof Node &&
      (this.panel?.contains(to) || this.itemAt(to)?.id === (this.openId ?? ''));
    if (inside) return;
    // Leaving an item before its panel opened takes the opening back.
    if (this.openId === undefined) clearTimeout(this.timer);
    else this.later(undefined, this.host.hoverCloseDelay);
  };

  private close(returnFocus: boolean): void {
    clearTimeout(this.timer);
    const id = this.openId;
    this.set(undefined);
    if (returnFocus && id !== undefined) this.host.rowOf(id)?.focus();
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (this.openId === undefined || event.defaultPrevented) return;
    const panel = this.panel;
    const from = event.composedPath()[0];
    const inPanel = from instanceof HTMLElement && panel?.contains(from) === true;
    if (event.key === 'Escape') {
      event.preventDefault();
      // The dialog of a narrow window is not open beside a panel, so nothing else wants the key.
      event.stopPropagation();
      return this.close(true);
    }
    if (!inPanel || event.ctrlKey || event.metaKey || event.altKey) return;
    // Stepping out of the first level of the panel closes it; below that, and for every other
    // key, the panel works as the menu does.
    const item = this.host.itemOf(from.closest<HTMLElement>('.item')?.dataset.id);
    const towardStart = this.host.matches(':dir(rtl)') ? 'ArrowRight' : 'ArrowLeft';
    const isOpenBelow =
      item?.children !== undefined &&
      item.id !== this.openId &&
      this.host.expandedIds.includes(item.id);
    if (event.key === towardStart && item && this.host.levelOf(item.id) <= 2 && !isOpenBelow) {
      event.preventDefault();
      return this.close(true);
    }
    this.host.navigate(event, panel!);
  };

  /** The focus left the panel and its item: with the keyboard, that closes it. */
  private readonly onFocusOut = (event: FocusEvent): void => {
    if (this.openId === undefined) return;
    const to = event.relatedTarget;
    if (to instanceof Node && (this.panel?.contains(to) || this.itemAt(to)?.id === this.openId)) {
      return;
    }
    if (to !== null) this.close(false);
  };

  private readonly onOutside = (event: Event): void => {
    if (this.openId !== undefined && !event.composedPath().includes(this.host)) this.close(false);
  };

  private readonly onChosen = (): void => this.close(false);
  /** The menu or the page moved under the panel, which stays where it was put. */
  private readonly onScroll = (event: Event): void => {
    const from = event.target;
    if (this.openId !== undefined && !(from instanceof Node && this.panel?.contains(from))) {
      this.close(false);
    }
  };

  hostConnected(): void {
    const root = this.host.renderRoot;
    root.addEventListener('pointerover', this.onOver as EventListener);
    root.addEventListener('pointerout', this.onOut as EventListener);
    root.addEventListener('keydown', this.onKeydown as EventListener);
    root.addEventListener('focusout', this.onFocusOut as EventListener);
    root.addEventListener('scroll', this.onScroll, true);
    this.host.addEventListener('ae-sidenav-select', this.onChosen);
    document.addEventListener('pointerdown', this.onOutside);
    // A scroll does not leave a shadow tree, so the page is listened to as well.
    window.addEventListener('scroll', this.onScroll, true);
  }

  hostDisconnected(): void {
    const root = this.host.renderRoot;
    root.removeEventListener('pointerover', this.onOver as EventListener);
    root.removeEventListener('pointerout', this.onOut as EventListener);
    root.removeEventListener('keydown', this.onKeydown as EventListener);
    root.removeEventListener('focusout', this.onFocusOut as EventListener);
    root.removeEventListener('scroll', this.onScroll, true);
    this.host.removeEventListener('ae-sidenav-select', this.onChosen);
    document.removeEventListener('pointerdown', this.onOutside);
    window.removeEventListener('scroll', this.onScroll, true);
    clearTimeout(this.timer);
    this.openId = undefined;
  }

  hostUpdate(): void {
    // The menu changed under an open panel: other items, names shown again, a narrow window.
    const item = this.host.itemOf(this.openId);
    if (this.openId !== undefined && !(item && this.takes(item))) this.openId = undefined;
  }

  hostUpdated(): void {
    const panel = this.panel;
    if (!panel || this.openId === undefined) return;
    // The top layer: above the page and not cut off by a parent that hides what overflows.
    if (typeof panel.showPopover === 'function' && !panel.matches(':popover-open')) {
      panel.showPopover();
    }
    this.place(panel);
    if (this.focusInside) {
      this.focusInside = false;
      panel.querySelector<HTMLElement>('.item:not(:disabled)')?.focus();
    }
  }

  /** Beside the menu on the side away from it, at the height of the item, inside the window. */
  private place(panel: HTMLElement): void {
    const row = this.host.rowOf(this.openId!);
    const menu = this.host.renderRoot.querySelector('nav');
    if (!row || !menu) return;
    const item = row.getBoundingClientRect();
    const beside = menu.getBoundingClientRect();
    // The space beside the panel is its margin, so the browser resolves the length.
    const gap = parseFloat(getComputedStyle(panel).marginInlineStart) || 0;
    const { offsetWidth: width, offsetHeight: height } = panel;
    const after = beside.right;
    const before = beside.left - width - 2 * gap;
    const fitsAfter = after + width + gap <= window.innerWidth - EDGE;
    const fitsBefore = before >= EDGE;
    const preferAfter = !this.host.matches(':dir(rtl)');
    const side = preferAfter
      ? fitsAfter || !fitsBefore
        ? after
        : before
      : fitsBefore || !fitsAfter
        ? before
        : after;
    // With room on neither side it lies over the menu rather than outside the window.
    const left = Math.max(0, Math.min(side, window.innerWidth - width - 2 * gap));
    const top = Math.max(EDGE, Math.min(item.top, window.innerHeight - height - EDGE));
    // Set through the style object, which a strict content security policy allows.
    panel.style.setProperty('inset', `${Math.round(top)}px auto auto ${Math.round(left)}px`);
  }

  render(): unknown {
    const item = this.host.itemOf(this.openId);
    if (!item?.children || !this.takes(item)) return nothing;
    return html`
      <div
        id=${PANEL}
        part="flyout"
        class="flyout"
        role="group"
        aria-label=${item.label}
        popover="manual"
      >
        ${
          item.href
            ? nothing
            : html`<div part="flyout-heading" class="flyout-heading" aria-hidden="true">
                ${item.label}
              </div>`
        }
        <ul part="list" role="list">
          ${
            // An item that is a link itself is the first entry of its panel.
            item.href ? this.host.renderItems([{ ...item, children: undefined }], 2) : nothing
          }
          ${this.host.renderItems(item.children, 2)}
        </ul>
      </div>
    `;
  }
}
