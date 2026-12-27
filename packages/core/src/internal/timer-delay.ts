/**
 * Longest delay a browser timer keeps, in milliseconds (about 24.8 days). `setTimeout` reads its
 * delay as a 32-bit number, so a longer delay, `Infinity` included, would run at once.
 */
export const MAX_TIMER_DELAY = 2_147_483_647;

/** A delay for `setTimeout`: from 0 to `MAX_TIMER_DELAY`, and 0 for what is not a number. */
export function timerDelay(value: unknown): number {
  const delay = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(delay)) return 0;
  return Math.min(MAX_TIMER_DELAY, Math.max(0, delay));
}
