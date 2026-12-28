/**
 * Styles of cell ranges: the cursor while selecting.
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

export const rangesStyles: readonly StyleSegment[] = [[20, at20]];
