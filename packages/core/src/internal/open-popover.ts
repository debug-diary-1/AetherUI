/**
 * Whether an open popover sits inside `host`. Containers skip Escape while one does, so the
 * key reaches the popover's document listener and closes the innermost layer first.
 * Reads the property because the reflected attribute lags until the popover updates.
 */
export const containsOpenPopover = (host: Element): boolean =>
  Array.from(host.querySelectorAll('ae-popover')).some((popover) => popover.open);
