/**
 * Styles of the status bar.
 * Registered by: status-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at100 = css`
  /* ---- status bar slice: a bar under the viewport; the viewport gives up the height ---- */

  .base.has-status-bar {
    display: flex;
    flex-direction: column;
  }

  .base.has-status-bar > .viewport {
    flex: 1 1 0;
    height: auto;
    min-height: 0;
  }

  /* The bar's height, measured: it has more than one line in a narrow grid. */
  .base.has-status-bar > .overlay {
    bottom: var(--_sbh, var(--ae-grid-status-bar-height, 2rem));
  }
`;

const at120 = css`
  .status-counts,
  .status-range {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1rem;
    min-width: 0;
    max-width: 100%;
  }
`;

const at140 = css`
  .status-label,
  .status-value {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .status-label {
    opacity: 0.75;
  }
`;

export const statusBarStyles: readonly StyleSegment[] = [
  [100, at100],
  [120, at120],
  [140, at140],
];
