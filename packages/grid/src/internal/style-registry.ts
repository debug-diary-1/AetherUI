/**
 * The grid's stylesheet, in pieces.
 *
 * The rules of a feature travel with the feature: its entry point registers them, so a page that
 * does not import the feature does not download its styles. The pieces are not independent,
 * though. Rules of equal specificity are decided by their order, and the stylesheet was written
 * as one file. Every piece therefore carries the place it had in that file, and the sheet a grid
 * adopts is the registered pieces in that order: with every feature loaded it is the one file
 * again, rule for rule, and with fewer it is that file with rules left out, never reordered.
 *
 * Adding rules: put them in the module of the feature that renders the elements, as a new piece
 * or inside an existing one. A new piece takes a number between its neighbours'; numbers are
 * unique across `src/styles`, and registering a second piece under a number throws.
 */
import { unsafeCSS, type CSSResult } from 'lit';

/** One run of rules and its place in the stylesheet. */
export type StyleSegment = readonly [order: number, css: CSSResult];

const segments = new Map<number, CSSResult>();
let sheet: CSSResult | null = null;

/** Add pieces to the stylesheet of grids created from now on. A piece registers once. */
export function registerStyles(pieces: readonly StyleSegment[]): void {
  for (const [order, css] of pieces) {
    const known = segments.get(order);
    if (known === css) continue;
    // Two pieces with one number: the second would be dropped without a trace.
    if (known !== undefined) throw new Error(`ae-grid: two style pieces share the place ${order}`);
    segments.set(order, css);
    sheet = null;
  }
}

/** The registered pieces as one sheet, shared by every grid until another piece arrives. */
export function gridStyles(): CSSResult {
  sheet ??= unsafeCSS(
    [...segments]
      .sort((a, b) => a[0] - b[0])
      .map(([, css]) => css.cssText)
      .join(''),
  );
  return sheet;
}

/** The places of the registered pieces, in order. For tests. */
export function registeredStyleOrders(): number[] {
  return [...segments.keys()].sort((a, b) => a - b);
}
