/** Space kept between a panel and the edge of the window, in pixels. */
const EDGE = 8;

/**
 * Puts a panel of the top layer beside the menu, on the side away from it, inside the window:
 * at the height of an item, or centered on it. The space between menu and panel is the panel's
 * margin, so the browser resolves the length.
 */
export function placeBeside(
  panel: HTMLElement,
  host: HTMLElement,
  row: HTMLElement,
  centered = false,
): void {
  const menu = (host.shadowRoot ?? host).querySelector('nav');
  if (!menu) return;
  const item = row.getBoundingClientRect();
  const beside = menu.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(panel).marginInlineStart) || 0;
  const { offsetWidth: width, offsetHeight: height } = panel;
  const after = beside.right;
  const before = beside.left - width - 2 * gap;
  const fitsAfter = after + width + gap <= window.innerWidth - EDGE;
  const fitsBefore = before >= EDGE;
  // Away from the edge the menu is at: to the right, unless the page reads from right to left
  // or the menu is at the end of the page, and not both.
  const toLeft = host.matches(':dir(rtl)') !== (host.getAttribute('side') === 'end');
  const useAfter = toLeft ? !fitsBefore && fitsAfter : fitsAfter || !fitsBefore;
  // With room on neither side it lies over the menu rather than outside the window.
  const left = Math.max(
    0,
    Math.min(useAfter ? after : before, window.innerWidth - width - 2 * gap),
  );
  const wanted = centered ? item.top + (item.height - height) / 2 : item.top;
  const top = Math.max(EDGE, Math.min(wanted, window.innerHeight - height - EDGE));
  // Set through the style object, which a strict content security policy allows.
  panel.style.setProperty('inset', `${Math.round(top)}px auto auto ${Math.round(left)}px`);
}

/** Shows a panel in the top layer: above the page, and not cut off by a parent. */
export function showOnTop(panel: HTMLElement): void {
  if (typeof panel.showPopover === 'function' && !panel.matches(':popover-open')) {
    panel.showPopover();
  }
}
