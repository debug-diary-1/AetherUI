/**
 * Styles of the pinned parts of a group row.
 * Registered by: grouping, pivot.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at60 = css`
  /* The pane of the pinned columns: what scrolls between the panes passes under it. */
  .group-pin-fill {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    background: var(--_row-bg);
  }
`;

export const groupPinsStyles: readonly StyleSegment[] = [[60, at60]];
