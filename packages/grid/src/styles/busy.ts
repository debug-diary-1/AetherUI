/**
 * Styles of the busy indicator.
 * Registered by: busy.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at540 = css`
  .busy-label {
    position: absolute;
    inset-block-start: 0.5rem;
    inset-inline-end: 0.75rem;
    padding: 0.125rem 0.5rem;
    font-size: 0.75rem;
    line-height: 1.4;
    white-space: nowrap;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: 999px;
  }
`;

export const busyStyles: readonly StyleSegment[] = [[540, at540]];
