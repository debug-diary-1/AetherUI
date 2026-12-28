/**
 * Styles of the row drag handle.
 * Registered by: row-features.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at260 = css`
  /* The handle fills its cell: a target of at least 36 x row height, also for a finger. */
  .row-drag-handle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: var(--ae-grid-row-drag-handle-color, currentColor);
    opacity: 0.6;
    cursor: grab;
    touch-action: none;
  }

  .row-drag-handle::before {
    content: '';
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: currentColor;
    box-shadow:
      5px 0 0 currentColor,
      0 -5px 0 currentColor,
      5px -5px 0 currentColor,
      0 5px 0 currentColor,
      5px 5px 0 currentColor;
    transform: translateX(-2.5px);
  }

  .row:hover .row-drag-handle,
  .cell:focus .row-drag-handle {
    opacity: 1;
  }

  .row-drag-handle[aria-disabled='true'] {
    opacity: 0.25;
    cursor: not-allowed;
  }
`;

export const rowDragHandleStyles: readonly StyleSegment[] = [[260, at260]];
