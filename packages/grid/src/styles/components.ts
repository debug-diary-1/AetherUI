/**
 * Styles of the places a page-registered component fills.
 * Registered by: components.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at1030 = css`
  /* ---- end cell spanning slice ---- */

  /* ---- Components slice: the places a page-registered component fills. Structural only: what
     a component draws is its own; these keep it inside the place. */

  /* Header content instead of the header text (the label stays in the cell for the renderer). */
  .header-custom {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
  }
`;

const at1080 = css`
  /* Custom status items: a row of one cell on each side of the bar's own numbers. */
  .status-custom,
  .status-custom-cell,
  .status-custom-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 1rem;
    min-width: 0;
  }
`;

const at1110 = css`
  /* A custom overlay takes the place of the loading or the empty state. */
  .overlay-custom {
    position: absolute;
    inset: calc(var(--_hh) + var(--_bt, 0px)) 0 var(--_bb, 0px) 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    pointer-events: none;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  .overlay-custom.loading {
    z-index: 4;
    background: var(--ae-grid-loading-bg, color-mix(in srgb, var(--_bg) 70%, transparent));
  }

  .overlay-custom-content {
    pointer-events: auto;
  }
`;

export const componentsStyles: readonly StyleSegment[] = [
  [1030, at1030],
  [1080, at1080],
  [1110, at1110],
];
