/**
 * Styles of the outline of selected cells and the marks of cut cells.
 * Registered by: charts, context-find-notes, ranges, sheet, touch.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at30 = css`
  .range {
    position: absolute;
    z-index: 2;
    box-sizing: border-box;
    pointer-events: none;
    background: var(--ae-grid-range-bg, color-mix(in srgb, var(--_accent) 14%, transparent));
    border: var(--ae-grid-range-border-width, 1px) solid
      var(--ae-grid-range-border-color, var(--_accent));
  }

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

export const rangeMarksStyles: readonly StyleSegment[] = [[30, at30]];
