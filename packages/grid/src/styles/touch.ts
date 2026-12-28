/**
 * Styles of range handles for touch.
 * Registered by: touch.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at480 = css`
  /* ---------------------------------------------------------------- touch and pointer slice */

  /* Handles at two corners of the last cell range, shown after touch input. */
  .range-handle {
    position: absolute;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    touch-action: none;
    cursor: nwse-resize;
  }

  .range-handle[hidden] {
    display: none;
  }

  .range-handle::before {
    content: '';
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(
      --ae-grid-range-handle-color,
      var(--ae-grid-range-border-color, var(--_accent))
    );
    border: 2px solid var(--_bg);
  }
`;

export const touchStyles: readonly StyleSegment[] = [[480, at480]];
