import { html, nothing } from 'lit';
import { sidenavFeatures, type SidenavHost, type SidenavPart } from '../features';
import type { SidenavItem } from '../item';
import { timerDelay } from '../../internal/timer-delay';
import { placeBeside, showOnTop } from '../_shared/place';

/** The panel that is open in each menu, so that a second kind of panel closes the first. */
const open = new WeakMap<SidenavHost, SidenavFlyout>();

/**
 * Shows the children of an item of the first level in a panel beside it: always with icons
 * only, and with names when the item or the menu asks for it. Never over the page on a narrow
 * window, where children open in place.
 */
export class SidenavFlyout implements SidenavPart {
  /** The id of the panel element; `aria-controls` of the item names it. */
  protected readonly panelId: string = 'flyout';
  /** Class and part names of the panel. */
  protected readonly names: string = 'flyout';
  protected openId?: string;
  /** Opened by the pointer resting on the item: a click then keeps it, and does not close it. */
  private byHover = false;
  private focusInside = false;
  private timer?: ReturnType<typeof setTimeout>;
  /** Where the pointer was a few pixels ago and where it is, to tell where it is heading. */
  private trail: [number, number][] = [];

  constructor(protected readonly host: SidenavHost) {}

  takes(item: SidenavItem): boolean {
    const { host } = this;
    if (!item.children || item.disabled === true) return false;
    if (host.overlay || host.levelOf(item.id) !== 1) return false;
    return this.wants(item);
  }

  /** Whether an item that could have a panel gets this one. */
  protected wants(item: SidenavItem): boolean {
    const { host } = this;
    // A wide panel is drawn by its own feature, where the page loaded it.
    if (item.display === 'mega' && sidenavFeatures().some(({ name }) => name === 'mega')) {
      return false;
    }
    if (host.compact || item.display === 'flyout' || item.display === 'mega') return true;
    if (item.display === 'inline') return false;
    if (host.submenu === 'flyout') return true;
    return host.submenu === 'auto' && (item.children?.length ?? 0) > Number(host.flyoutThreshold);
  }

  shown(item: SidenavItem): string | undefined {
    return item.id === this.openId ? this.panelId : undefined;
  }

  open(item: SidenavItem, from: 'pointer' | 'keys'): void {
    clearTimeout(this.timer);
    if (from === 'pointer' && this.openId === item.id && !this.byHover) return this.set(undefined);
    this.byHover = false;
    this.focusInside = from === 'keys';
    this.set(item.id);
  }

  protected set(id: string | undefined): void {
    if (id !== undefined) {
      const other = open.get(this.host);
      if (other !== this) other?.set(undefined);
      open.set(this.host, this);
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

  protected get panel(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>(`#${this.panelId}`);
  }

  /** Whether a node is in the panel, counting what the page put into a slot of it. */
  private holds(node: EventTarget | null): boolean {
    const panel = this.panel;
    for (let at = node instanceof Node ? node : null; panel && at;) {
      if (at === panel) return true;
      at = (at as Partial<Element>).assignedSlot ?? at.parentNode;
    }
    return false;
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
    if (this.holds(target)) return clearTimeout(this.timer);
    const item = this.itemAt(target);
    if (item && this.takes(item)) {
      if (item.id === this.openId) clearTimeout(this.timer);
      // On the way to the open panel the pointer crosses other items: those wait longer.
      else
        this.later(
          item.id,
          this.aims(event) ? this.host.hoverCloseDelay : this.host.hoverOpenDelay,
        );
    } else if (item && this.openId !== undefined) {
      this.later(undefined, this.host.hoverCloseDelay);
    }
  };

  private readonly onMove = (event: PointerEvent): void => {
    const last = this.trail[1];
    const now: [number, number] = [event.clientX, event.clientY];
    if (!last) this.trail = [now, now];
    else if (Math.hypot(now[0] - last[0], now[1] - last[1]) > 6) this.trail = [last, now];
  };

  /**
   * Whether the pointer is heading for the open panel: it is inside the triangle between where
   * it was a moment ago and the two corners of the panel on its side.
   */
  private aims(event: PointerEvent): boolean {
    const from = this.trail[0];
    const box = this.openId === undefined ? undefined : this.panel?.getBoundingClientRect();
    if (!from || !box) return false;
    const x = Math.abs(box.left - from[0]) < Math.abs(box.right - from[0]) ? box.left : box.right;
    const corners = [from, [x, box.top - 8], [x, box.bottom + 8]];
    const sides = corners.map(([ax, ay], index) => {
      const [bx, by] = corners[(index + 1) % 3]!;
      return (bx! - ax!) * (event.clientY - ay!) - (by! - ay!) * (event.clientX - ax!);
    });
    return x !== from[0] && (sides.every((side) => side >= 0) || sides.every((side) => side <= 0));
  }

  private readonly onOut = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.host.noHover) return;
    const to = event.relatedTarget;
    if (this.holds(to) || this.itemAt(to)?.id === (this.openId ?? '')) return;
    // Leaving an item before its panel opened takes the opening back.
    if (this.openId === undefined) clearTimeout(this.timer);
    else this.later(undefined, this.host.hoverCloseDelay);
  };

  protected close(returnFocus: boolean): void {
    clearTimeout(this.timer);
    const id = this.openId;
    this.set(undefined);
    if (returnFocus && id !== undefined) this.host.rowOf(id)?.focus();
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    // A key that picks a character from a list of candidates is for the text being written.
    if (this.openId === undefined || event.defaultPrevented || event.isComposing) return;
    const panel = this.panel;
    const from = event.composedPath()[0];
    const inPanel = from instanceof HTMLElement && panel?.contains(from) === true;
    if (event.key === 'Escape') {
      event.preventDefault();
      // The dialog of a narrow window is not open beside a panel, so nothing else wants the
      // key: a drawer the menu is in stays open.
      event.stopPropagation();
      if (this.escape()) return;
      return this.close(true);
    }
    if (!inPanel || event.ctrlKey || event.metaKey || event.altKey) return;
    this.keys(event, from, panel!);
  };

  /** Escape was pressed. Whether something other than closing the panel was done with it. */
  protected escape(): boolean {
    return false;
  }

  /** A key was pressed inside the panel. */
  protected keys(event: KeyboardEvent, from: HTMLElement, panel: HTMLElement): void {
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
    this.host.navigate(event, panel);
  }

  /** The focus left the panel and its item: with the keyboard, that closes it. */
  private readonly onFocusOut = (event: FocusEvent): void => {
    if (this.openId === undefined) return;
    const to = event.relatedTarget;
    if (this.holds(to) || this.itemAt(to)?.id === this.openId) return;
    if (to !== null) this.close(false);
  };

  private readonly onOutside = (event: Event): void => {
    if (this.openId !== undefined && !event.composedPath().includes(this.host)) this.close(false);
  };

  private readonly onChosen = (): void => this.close(false);
  /** The menu or the page moved under the panel, which stays where it was put. */
  private readonly onScroll = (event: Event): void => {
    const from = event.target;
    if (this.openId !== undefined && !this.holds(from)) this.close(false);
  };

  hostConnected(): void {
    const root = this.host.renderRoot;
    root.addEventListener('pointerover', this.onOver as EventListener);
    root.addEventListener('pointerout', this.onOut as EventListener);
    root.addEventListener('pointermove', this.onMove as EventListener);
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
    root.removeEventListener('pointermove', this.onMove as EventListener);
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
    const row = this.host.rowOf(this.openId);
    showOnTop(panel);
    this.fit(panel);
    if (row) placeBeside(panel, this.host, row);
    if (this.focusInside) {
      this.focusInside = false;
      panel.querySelector<HTMLElement>(this.first)?.focus();
    }
  }

  /** What the keyboard lands on when it opens the panel. */
  protected readonly first: string = '.item:not(:disabled)';

  /** Called before the panel is put in its place, for a panel that sizes itself to the room. */
  protected fit(_panel: HTMLElement): void {}

  render(): unknown {
    const item = this.host.itemOf(this.openId);
    if (!item?.children || !this.takes(item)) return nothing;
    return html`
      <div
        id=${this.panelId}
        part=${this.names}
        class=${this.names}
        role="group"
        aria-label=${item.label}
        popover="manual"
      >
        ${this.body(item)}
      </div>
    `;
  }

  /** What the panel holds. */
  protected body(item: SidenavItem): unknown {
    return html`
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
        ${this.host.renderItems(item.children ?? [], 2)}
      </ul>
    `;
  }
}
