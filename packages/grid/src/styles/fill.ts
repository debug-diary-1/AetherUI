/**
 * Styles of the fill handle preview.
 * Registered by: sheet.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at520 = css`
  /* ------------------------------------------------------------------------ fill slice */

  /* The fill handle: a small square on the end corner of the selected cells. */
  .fill-handle {
    position: absolute;
    z-index: 4;
    box-sizing: border-box;
    width: 9px;
    height: 9px;
    background: var(--ae-grid-fill-handle-color, var(--ae-grid-range-border-color, var(--_accent)));
    border: 1px solid var(--_bg);
    cursor: crosshair;
    touch-action: none;
  }

  /* An open editor has the cell: the handle would sit on its corner. */
  .body:has(.editor) > .fill-handle {
    display: none !important;
  }

  /* Fingers get a 44px target with the square in its middle. */
  .fill-handle[data-coarse] {
    width: 44px;
    height: 44px;
    background: none;
    border: 0;
  }

  .fill-handle[data-coarse]::before {
    content: '';
    position: absolute;
    inset: 15px;
    box-sizing: border-box;
    background: var(--ae-grid-fill-handle-color, var(--ae-grid-range-border-color, var(--_accent)));
    border: 2px solid var(--_bg);
  }

  /* The cells a drag would fill: a dashed outline, so it differs from a range by more than colour. */
  .fill-preview {
    position: absolute;
    z-index: 2;
    box-sizing: border-box;
    pointer-events: none;
    border: 2px dashed
      var(--ae-grid-fill-preview-color, var(--ae-grid-range-border-color, var(--_accent)));
  }
`;

const at540 = css`
  @media (forced-colors: active) {
    .fill-handle,
    .fill-handle[data-coarse]::before {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Canvas;
    }

    .fill-preview {
      border-color: Highlight;
    }
  }
`;

export const fillStyles: readonly StyleSegment[] = [
  [520, at520],
  [540, at540],
];
