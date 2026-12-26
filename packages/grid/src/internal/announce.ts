let region: HTMLElement | null = null;

/**
 * Say something to screen readers without moving focus. A live region is not a valid child of
 * `role="grid"`, so all grids share one visually hidden polite region at the end of the document.
 */
export function announce(message: string): void {
  if (!region || !region.isConnected) {
    region = document.createElement('div');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('data-ae-grid-announcer', '');
    region.style.cssText =
      'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    document.body.appendChild(region);
  }
  region.textContent = message;
}
