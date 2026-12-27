/**
 * Column menus slice: a popup that stays inside the grid's shadow root.
 *
 * The host element is `role="grid"`, which may only own rows, so a popup is a DOM child of the
 * header cell it belongs to. It is shown in the browser's top layer (`popover="manual"`), which
 * takes it out of the cell's clipping and stacking without moving it in the DOM, and is placed
 * from its anchor's rectangle, flipping to the other side when it would leave the window.
 */

/** Create an element with a class, attributes and text. Text is always set as text. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  attributes?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (attributes) {
    for (const name of Object.keys(attributes)) element.setAttribute(name, attributes[name]);
  }
  if (text !== undefined) element.textContent = text;
  return element;
}

const MARGIN = 8;
const GAP = 2;

export interface PopupOptions {
  /** The cell that owns the popup in the accessibility tree. */
  hostCell: HTMLElement;
  /** Where to place the popup; null when the anchor is gone (the popup then closes). */
  anchor(): DOMRect | null;
  role: 'menu' | 'dialog' | 'search';
  label: string;
  /** Space-separated part names in addition to `popup`. */
  part: string;
  content: HTMLElement;
  rtl: boolean;
  /** Called once when the popup closes. `restoreFocus` is true when focus should go back to the grid. */
  onClose(restoreFocus: boolean): void;
  // ---- context menu, find and notes slice
  /** Stay open when focus leaves or something else is pressed (the find bar). Default false. */
  persistent?: boolean;
  /** Align the popup's inline-end edge with the anchor's instead of the start edges. */
  alignEnd?: boolean;
  /** Widest the popup may be, in CSS pixels (the find bar stays inside the grid). */
  maxWidth?(): number;
  /**
   * A box the popup must not leave (the notice of an export stays inside the grid), where the
   * window lets it. The popup is then measured at its own width, not at the width its last
   * place left it, so a text that grows moves the popup and does not push it over the edge.
   */
  bounds?(): DOMRect | null;
}

export interface Popup {
  readonly el: HTMLElement;
  readonly hostCell: HTMLElement;
  readonly isOpen: boolean;
  close(restoreFocus: boolean): void;
  /** Place the popup again (after scrolling or a content change). */
  reposition(): void;
  /** Move the popup to another owning cell, keeping it open and focused. */
  rehome(cell: HTMLElement): void;
}

const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

export function openPopup(options: PopupOptions): Popup {
  const el = h('div', 'popup', {
    part: `popup ${options.part}`,
    role: options.role,
    'aria-label': options.label,
  });
  if (options.rtl) el.dir = 'rtl';
  if (topLayer) el.setAttribute('popover', 'manual');
  el.appendChild(options.content);
  let hostCell = options.hostCell;
  let open = true;
  /** The element inside the popup that last had focus, to restore it after a move. */
  let lastFocus: HTMLElement | null = null;

  const show = () => {
    hostCell.appendChild(el);
    hostCell.setAttribute('data-popup-host', '');
    if (topLayer) {
      try {
        el.showPopover();
      } catch {
        // Already showing, or not connected: the fixed position still applies.
      }
    }
  };

  const reposition = () => {
    if (!open) return;
    // A fixed box is as wide as its content only up to the edge of the window, counted from
    // where it is: measured where it was placed last, it is narrower (and taller) than it
    // will be. A popup with bounds is measured from the start of the window.
    if (options.bounds) el.style.left = '0px';
    const anchor = options.anchor();
    if (!anchor) {
      close(false);
      return;
    }
    const view = document.documentElement;
    const viewWidth = view.clientWidth;
    const viewHeight = view.clientHeight;
    el.style.maxHeight = `${Math.max(120, viewHeight - 2 * MARGIN)}px`;
    const widest = options.maxWidth ? options.maxWidth() : viewWidth;
    el.style.maxWidth = `${Math.max(160, Math.min(widest, viewWidth) - 2 * MARGIN)}px`;
    let width = el.offsetWidth;
    let height = el.offsetHeight;
    if (options.bounds) {
      // The whole of a size that is not a whole number of pixels.
      const box = el.getBoundingClientRect();
      width = Math.ceil(box.width);
      height = Math.ceil(box.height);
    }
    // Below the anchor; above it when it does not fit below and there is more room above.
    let top = anchor.bottom + GAP;
    if (top + height > viewHeight - MARGIN && anchor.top - GAP - height >= MARGIN) {
      top = anchor.top - GAP - height;
    }
    top = Math.max(MARGIN, Math.min(top, viewHeight - MARGIN - height));
    // Aligned with the anchor's inline-start edge; with its end edge when that does not fit.
    let left = options.rtl ? anchor.right - width : anchor.left;
    if (!options.rtl && left + width > viewWidth - MARGIN) left = anchor.right - width;
    if (options.rtl && left < MARGIN) left = anchor.left;
    if (options.alignEnd) left = options.rtl ? anchor.left : anchor.right - width;
    left = Math.max(MARGIN, Math.min(left, viewWidth - MARGIN - width));
    const bounds = options.bounds ? options.bounds() : null;
    if (bounds) {
      // Inside the box and the window; where the two leave less room than the popup needs,
      // its inline start stays in.
      const first = Math.max(bounds.left, MARGIN);
      const last = Math.min(bounds.right, viewWidth - MARGIN) - width;
      left = options.rtl
        ? Math.min(Math.max(left, first), last)
        : Math.max(first, Math.min(left, last));
      const highest = Math.max(bounds.top, MARGIN);
      const lowest = Math.min(bounds.bottom, viewHeight - MARGIN) - height;
      top = Math.max(highest, Math.min(top, lowest));
      // Whole pixels that do not reach over an edge the measured width stops short of.
      el.style.left = `${options.rtl ? Math.ceil(left) : Math.floor(left)}px`;
      el.style.top = `${Math.floor(top)}px`;
      return;
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };

  const onOutsidePointer = (event: Event) => {
    if (options.persistent) return;
    if (!event.composedPath().includes(el)) close(false);
  };
  const onWindowChange = () => reposition();

  function close(restoreFocus: boolean): void {
    if (!open) return;
    open = false;
    window.removeEventListener('pointerdown', onOutsidePointer, true);
    window.removeEventListener('resize', onWindowChange);
    window.removeEventListener('scroll', onWindowChange, true);
    hostCell.removeAttribute('data-popup-host');
    el.remove();
    options.onClose(restoreFocus);
  }

  // Keys, presses and clicks inside the popup are its own: the grid's handlers on the header cell
  // and the root must not sort, move the active cell or take focus because of them.
  el.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      close(true);
    }
  });
  for (const type of ['pointerdown', 'click', 'dblclick']) {
    el.addEventListener(type, (event) => event.stopPropagation());
  }
  el.addEventListener('mousedown', (event) => {
    event.stopPropagation();
    // A press on text, padding or a separator would move focus to the nearest focusable
    // ancestor, which is the header cell outside the popup, and so close it. Such a press
    // leaves focus where it is; a label still toggles its checkbox on the click.
    const control =
      event.target instanceof Element
        ? event.target.closest('input, select, textarea, button, [tabindex]')
        : null;
    if (!control || control === el || !el.contains(control)) event.preventDefault();
  });
  el.addEventListener('contextmenu', (event) => {
    event.stopPropagation();
    // Text fields keep the browser's menu (paste, spelling); nothing else here has one.
    // (Context menu, find and notes slice: the note editor is a textarea.)
    const field =
      event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (!field) event.preventDefault();
  });
  el.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement) lastFocus = event.target;
  });
  el.addEventListener('focusout', (event) => {
    const next = event.relatedTarget;
    // Focus went elsewhere (Tab, or a press outside): the popup is done and does not take focus
    // back. A null target is the window losing focus or the popup being moved; it stays open.
    if (options.persistent) return;
    if (next instanceof Node && !el.contains(next)) close(false);
  });
  window.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('resize', onWindowChange);
  window.addEventListener('scroll', onWindowChange, true);

  show();
  reposition();

  return {
    el,
    get hostCell() {
      return hostCell;
    },
    get isOpen() {
      return open;
    },
    close,
    reposition,
    rehome(cell) {
      if (!open) return;
      const focus = lastFocus;
      hostCell.removeAttribute('data-popup-host');
      hostCell = cell;
      show();
      reposition();
      if (focus && el.contains(focus)) focus.focus({ preventScroll: true });
    },
  };
}
