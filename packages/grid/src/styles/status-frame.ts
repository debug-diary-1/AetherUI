/**
 * Styles of the status bar and its items.
 * Registered by: components, status-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at110 = css`
  /* One line when there is room. In a narrow grid the items wrap onto more lines, whole, and
     the bar grows (up to half of the grid); the viewport gives up that height too. */
  .status-bar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    justify-content: space-between;
    gap: 0 1.5rem;
    box-sizing: border-box;
    min-height: var(--ae-grid-status-bar-height, 2rem);
    max-height: 50%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    line-height: 1.375rem;
    border-top: 1px solid var(--ae-grid-status-bar-border-color, var(--_border));
    background: var(--ae-grid-status-bar-bg, var(--_bg));
    color: var(--ae-grid-status-bar-fg, var(--_fg));
    font-size: var(--ae-grid-status-bar-font-size, 0.8125rem);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    /* The bar runs under the side bar too, across the whole width of the grid: the rows give
       room to the side bar, the bar does not (see .chrome-side). The width is the measured
       one: a percentage would be of the wrapper here, not of the grid. What stands beside the
       rows at their end is the side bar and the charts docked beside. */
    margin-inline: calc(-1 * var(--_side-start-w, 0px)) calc(-1 * var(--_side-end-w, 0px));
  }
`;

const at130 = css`
  /* An item is never drawn over another one. One that is wider than the bar breaks between its
     label and its value; a part that is still wider is cut (the item then has a tooltip). */
  .status-item {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    column-gap: 0.25em;
    max-width: 100%;
  }
`;

const at1200 = css`
  .base.has-status-bar > .overlay-custom {
    bottom: var(--_sbh, var(--ae-grid-status-bar-height, 2rem));
  }
`;

export const statusFrameStyles: readonly StyleSegment[] = [
  [110, at110],
  [130, at130],
  [1200, at1200],
];
