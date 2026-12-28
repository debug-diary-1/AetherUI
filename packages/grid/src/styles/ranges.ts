/**
 * Styles of cell ranges: the marks of cut cells and the cursor while selecting.
 * Registered by: ranges.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at20 = css`
  /* Range selection slice: one rectangle per range, drawn over the rows. */
  .body.range-select,
  .body.range-select ~ .bands-bottom .row.band-hosted {
    -webkit-user-select: none;
    user-select: none;
  }
`;

const at40 = css`
  /* The range goes on under a pinned column: that side is not an edge. */
  .range.cut-start {
    border-inline-start-color: transparent;
  }

  .range.cut-end {
    border-inline-end-color: transparent;
  }

  /* The range goes on over the total row, which is shown in its band below the rows. */
  .range.cut-bottom {
    border-bottom-color: transparent;
  }

  .range.cut-top {
    border-top-color: transparent;
  }
`;

export const rangesStyles: readonly StyleSegment[] = [
  [20, at20],
  [40, at40],
];
