import { html, nothing } from 'lit';
import { type SidenavHost, type SidenavPart, sidenavFeatures } from '../features';
import { timerDelay } from '../../internal/timer-delay';
import { placeBeside, showOnTop } from '../_shared/place';

/**
 * What the menu does under the pointer while it shows icons only. An item shows its name beside
 * it; or, with `expand-on-hover`, the whole menu shows its names over the page for as long as
 * the pointer or the focus is in it.
 */
export class SidenavHover implements SidenavPart {
  /** The item whose name is shown beside it. */
  private tipId?: string;
  private tipTimer?: ReturnType<typeof setTimeout>;
  private peekTimer?: ReturnType<typeof setTimeout>;
  private pointerInside = false;

  constructor(private readonly host: SidenavHost) {}

  private get tip(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>('#tip');
  }

  private get peeks(): boolean {
    const { host } = this;
    return host.expandOnHover && host.collapsed && !host.overlay;
  }

  /** The item of the first level a node of the menu belongs to, when it gets a name beside it. */
  private namedAt(node: EventTarget | null): string | undefined {
    if (!this.host.compact || this.peeks || !(node instanceof Element)) return undefined;
    const row = node.closest('nav .row')?.querySelector<HTMLElement>('.item');
    const item = this.host.itemOf(row?.dataset.id);
    if (!item || this.host.levelOf(item.id) !== 1) return undefined;
    // An item with children has a panel for them when the page loaded panels.
    const hasPanel = item.children && sidenavFeatures().some(({ name }) => name === 'flyout');
    return hasPanel ? undefined : item.id;
  }

  private showTip(id: string | undefined, delay: number): void {
    clearTimeout(this.tipTimer);
    if (id === this.tipId) return;
    this.tipTimer = setTimeout(() => {
      this.tipId = id;
      this.host.requestUpdate();
    }, timerDelay(delay));
  }

  private setPeek(on: boolean, delay: number): void {
    clearTimeout(this.peekTimer);
    if (this.host.peeking === on) return;
    this.peekTimer = setTimeout(() => {
      this.host.peeking = on;
    }, timerDelay(delay));
  }

  private get focusInside(): boolean {
    const root = this.host.renderRoot;
    return (
      this.host.matches(':focus-within') &&
      (!(root instanceof ShadowRoot) || root.activeElement?.matches(':focus-visible') !== false)
    );
  }

  private readonly onOver = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const target = event.composedPath()[0];
    if (target instanceof Node && this.tip?.contains(target)) return clearTimeout(this.tipTimer);
    this.showTip(this.namedAt(target), this.host.hoverOpenDelay);
  };

  private readonly onOut = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.tipId === undefined) return;
    const to = event.relatedTarget;
    if (to instanceof Node && this.tip?.contains(to)) return;
    if (this.namedAt(to) === undefined) this.showTip(undefined, this.host.hoverCloseDelay);
  };

  private readonly onEnter = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    this.pointerInside = true;
    if (this.peeks) this.setPeek(true, this.host.hoverOpenDelay);
  };

  private readonly onLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    this.pointerInside = false;
    clearTimeout(this.tipTimer);
    if (this.tipId !== undefined) this.showTip(undefined, 0);
    if (!this.focusInside) this.setPeek(false, this.host.hoverCloseDelay);
  };

  private readonly onFocusIn = (event: FocusEvent): void => {
    const target = event.composedPath()[0];
    if (!(target instanceof Element) || !target.matches(':focus-visible')) return;
    if (this.peeks) this.setPeek(true, 0);
    else this.showTip(this.namedAt(target), 0);
  };

  private readonly onFocusOut = (event: FocusEvent): void => {
    this.showTip(undefined, 0);
    const to = event.relatedTarget;
    const stays = to instanceof Node && this.host.contains(to);
    if (!stays && !this.pointerInside) this.setPeek(false, this.host.hoverCloseDelay);
  };

  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.tipId !== undefined) this.showTip(undefined, 0);
  };

  hostConnected(): void {
    const { host } = this;
    const root = host.renderRoot;
    root.addEventListener('pointerover', this.onOver as EventListener);
    root.addEventListener('pointerout', this.onOut as EventListener);
    root.addEventListener('focusin', this.onFocusIn as EventListener);
    root.addEventListener('focusout', this.onFocusOut as EventListener);
    root.addEventListener('keydown', this.onKeydown as EventListener);
    host.addEventListener('pointerenter', this.onEnter);
    host.addEventListener('pointerleave', this.onLeave);
  }

  hostDisconnected(): void {
    const { host } = this;
    const root = host.renderRoot;
    root.removeEventListener('pointerover', this.onOver as EventListener);
    root.removeEventListener('pointerout', this.onOut as EventListener);
    root.removeEventListener('focusin', this.onFocusIn as EventListener);
    root.removeEventListener('focusout', this.onFocusOut as EventListener);
    root.removeEventListener('keydown', this.onKeydown as EventListener);
    host.removeEventListener('pointerenter', this.onEnter);
    host.removeEventListener('pointerleave', this.onLeave);
    clearTimeout(this.tipTimer);
    clearTimeout(this.peekTimer);
    this.tipId = undefined;
    this.pointerInside = false;
    host.peeking = false;
  }

  hostUpdate(): void {
    // Shown in full, moved over the page, or no longer asked for: nothing is left to peek at.
    if (this.host.peeking && !this.peeks) {
      clearTimeout(this.peekTimer);
      this.host.peeking = false;
    }
    if (this.tipId !== undefined && (!this.host.compact || !this.host.itemOf(this.tipId))) {
      this.tipId = undefined;
    }
  }

  hostUpdated(): void {
    const tip = this.tip;
    const row = this.tipId === undefined ? undefined : this.host.rowOf(this.tipId);
    if (!tip || !row) return;
    showOnTop(tip);
    placeBeside(tip, this.host, row, true);
  }

  render(): unknown {
    const item = this.host.itemOf(this.tipId);
    if (!item || !this.host.compact) return nothing;
    const { badge } = item;
    const hasBadge = (typeof badge === 'string' && badge !== '') || typeof badge === 'number';
    // A collapsed badge is a dot: the name beside the item says what it stands for.
    return html`<div id="tip" part="tip" class="tip" aria-hidden="true" popover="manual">
      ${item.label}${hasBadge ? ` · ${badge}` : nothing}
    </div>`;
  }
}
