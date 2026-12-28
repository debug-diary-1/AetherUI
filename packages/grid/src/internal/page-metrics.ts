/**
 * Row metrics of one page. Its own module: the element swaps its metrics for these when a page
 * is shown, while the pager and the rest of `pagination.ts` are a feature of their own.
 */
import type { RowMetrics } from './viewport.js';

/** Row metrics of one page: rows `first..last` of `whole` and nothing else. */
export class PageRowMetrics implements RowMetrics {
  readonly count: number;
  readonly total: number;
  readonly variable?: boolean;
  readonly page: { readonly first: number; readonly last: number };
  private readonly offset: number;

  constructor(
    readonly whole: RowMetrics,
    first: number,
    last: number,
  ) {
    this.count = whole.count;
    if (whole.variable) this.variable = true;
    this.page = { first, last };
    this.offset = last < first ? 0 : whole.top(first);
    this.total = last < first ? 0 : whole.top(last) + whole.height(last) - this.offset;
  }

  top(index: number): number {
    const { first, last } = this.page;
    if (last < first || index <= first) return 0;
    return index > last ? this.total : this.whole.top(index) - this.offset;
  }

  height(index: number): number {
    return index < this.page.first || index > this.page.last ? 0 : this.whole.height(index);
  }

  indexAt(y: number): number {
    const { first, last } = this.page;
    if (last < first) return first;
    const index = this.whole.indexAt(y + this.offset);
    return index < first ? first : index > last ? last : index;
  }
}
