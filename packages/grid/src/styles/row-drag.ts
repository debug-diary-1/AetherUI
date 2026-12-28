/**
 * Styles of the drop indicator and the ghost of dragged rows.
 * Registered by: row-features, row-transfer.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at280 = css`
  .row-drop-indicator {
    position: absolute;
    top: 0;
    inset-inline: 0;
    z-index: 3;
    height: 2px;
    background: var(--ae-grid-drop-indicator-color, var(--_accent));
    pointer-events: none;
  }

  .row-drop-indicator[hidden] {
    display: none;
  }
`;

const at1050 = css`
  /* ---------------------------------------------------------------- end pagination */

  /* ---------------------------------------------------------------- quick slice: rows between grids */

  /* While the rows are bound for another place, the grid's own drop line is not shown. */
  .base[data-row-transfer] > .viewport .row-drop-indicator {
    display: none;
  }
`;

const at1070 = css`
  .base[data-row-drop-target] > .viewport .row-drop-indicator {
    display: block;
  }

  .row-drag-ghost {
    position: fixed;
    inset: auto;
    z-index: 10;
    margin: 0;
    padding: 0.125rem 0.5rem;
    font: inherit;
    font-size: 0.875em;
    white-space: nowrap;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: 4px;
    opacity: 0.6;
    pointer-events: none;
  }

  .row-drag-ghost[data-accepted] {
    opacity: 1;
    border-color: var(--ae-grid-drop-indicator-color, var(--_accent));
  }
`;

export const rowDragStyles: readonly StyleSegment[] = [
  [280, at280],
  [1050, at1050],
  [1070, at1070],
];
