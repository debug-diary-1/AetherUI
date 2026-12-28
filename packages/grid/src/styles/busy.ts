/**
 * Styles of the busy indicator.
 * Registered by: busy.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at600 = css`
  /* ---------------------------------------------------------------- responsiveness slice */

  /*
   * Busy indicator: a bar under the header and a small label, both outside the flow and
   * transparent to the pointer, so showing them moves nothing and blocks nothing.
   */
  .busy {
    position: absolute;
    inset-block-start: var(--_hh);
    inset-inline: 0;
    z-index: 4;
    height: 3px;
    pointer-events: none;
    background: color-mix(in srgb, var(--ae-grid-busy-color, var(--_accent)) 25%, transparent);
  }

  .busy::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: 30%;
    background: var(--ae-grid-busy-color, var(--_accent));
    animation: ae-grid-busy 1.2s ease-in-out infinite alternate;
  }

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

const at620 = css`
  @media (forced-colors: active) {
    .busy,
    .busy::before {
      forced-color-adjust: none;
      background: Highlight;
    }

    .busy {
      background: Canvas;
      border-block-end: 1px solid CanvasText;
    }
  }

  /* Without motion the bar is whole: still a sign of work, nothing moves. */
  @media (prefers-reduced-motion: reduce) {
    .busy::before {
      width: 100%;
      animation: none;
    }
  }
`;

export const busyStyles: readonly StyleSegment[] = [
  [600, at600],
  [620, at620],
];
