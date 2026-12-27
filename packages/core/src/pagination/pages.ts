/**
 * What `<ae-pagination>` draws for the numbers it is given.
 *
 * The three numbers arrive from attributes and from properties a page sets, so they can be
 * anything: text, `null`, a fraction, a negative number, `NaN`, `Infinity`. They are read here,
 * once, into whole numbers inside fixed ranges, and everything the element draws and every page
 * it reports comes from the result. The list of buttons is built by count, never by counting up
 * to a number that was passed in, so its length depends on `MAX_SIBLING_COUNT` alone.
 */

/**
 * The largest `siblingCount`; a larger one counts as this. It limits the number itself, not the
 * buttons on one side: near an end of the range the row keeps its length, so page 1 can have
 * up to `2 * MAX_SIBLING_COUNT + 2` pages after it. What is drawn is bounded by `MAX_PAGE_ENTRIES`.
 */
export const MAX_SIBLING_COUNT = 10;
/** Most pages; a larger `totalPages` counts as this. Whole numbers are exact up to here. */
export const MAX_TOTAL_PAGES = Number.MAX_SAFE_INTEGER;
/** Most entries of `PageModel.pages`: both ends, the current page and its siblings, two gaps. */
export const MAX_PAGE_ENTRIES = 2 * MAX_SIBLING_COUNT + 5;

export type PageEntry = number | 'ellipsis';

export interface PageModel {
  /** The page shown as current: `currentPage` as a whole number from 1 to `total` (1 without pages). */
  readonly current: number;
  /** `totalPages` as a whole number from 0 to `MAX_TOTAL_PAGES`. */
  readonly total: number;
  /** `siblingCount` as a whole number from 0 to `MAX_SIBLING_COUNT`. */
  readonly siblings: number;
  /** Page numbers and gaps in the order they are drawn, at most `MAX_PAGE_ENTRIES`. */
  readonly pages: readonly PageEntry[];
}

/** A whole number from `least` to `most`; `fallback` for what is not a number. */
function whole(value: unknown, fallback: number, least: number, most: number): number {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (Number.isNaN(number)) return fallback;
  return Math.min(most, Math.max(least, Math.trunc(number)));
}

/** `count` page numbers from `first` on. */
const run = (first: number, count: number): number[] =>
  Array.from({ length: count }, (_, index) => first + index);

export function pageModel(
  currentPage: unknown,
  totalPages: unknown,
  siblingCount: unknown,
): PageModel {
  const total = whole(totalPages, 1, 0, MAX_TOTAL_PAGES);
  const current = whole(currentPage, 1, 1, Math.max(1, total));
  const siblings = whole(siblingCount, 1, 0, MAX_SIBLING_COUNT);

  // Both ends, the current page and its siblings: with two gaps that is the most entries drawn.
  const edge = 2 * siblings + 3;
  if (total <= edge + 2) return { current, total, siblings, pages: run(1, total) };

  const left = Math.max(current - siblings, 1);
  const right = Math.min(current + siblings, total);
  const gapBefore = left > 2;
  const gapAfter = right < total - 1;
  let pages: PageEntry[];
  if (!gapBefore && gapAfter) pages = [...run(1, edge), 'ellipsis', total];
  else if (gapBefore && !gapAfter) pages = [1, 'ellipsis', ...run(total - edge + 1, edge)];
  else pages = [1, 'ellipsis', ...run(left, right - left + 1), 'ellipsis', total];
  return { current, total, siblings, pages };
}
