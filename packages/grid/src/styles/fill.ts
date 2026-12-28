/**
 * Styles of the fill handle preview.
 * Registered by: sheet.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at500 = css`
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

export const fillStyles: readonly StyleSegment[] = [[500, at500]];
