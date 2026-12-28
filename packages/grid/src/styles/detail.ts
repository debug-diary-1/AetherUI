/**
 * Styles of master/detail: the toggle and the detail under a row.
 * Registered by: detail.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at440 = css`
  /* A row with an open detail is taller than its cells. */
  .row.detail-open > .cell {
    height: var(--_rh);
  }

  /* The hit area is the whole cell of the row (the column's width by the row height, 40 by 32
     pixels by default), whatever the pointer; the arrow is drawn in its middle. A box of its
     own: the toggle is a span, and an inline box has no width or height. */
  .detail-toggle {
    position: relative;
    display: block;
    box-sizing: border-box;
    width: 100%;
    height: var(--_rh);
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .detail-toggle[hidden] {
    display: none;
  }

  .detail-toggle:hover {
    background: color-mix(in srgb, currentColor 12%, transparent);
  }

  .detail-toggle::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0.375rem;
    height: 0.375rem;
    /* The corner between the block-end and the inline-end border: bottom right, or bottom
       left in a right-to-left grid. It is turned to the inline end, or down. */
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    transform: translate(-65%, -50%) rotate(-45deg);
  }

  .detail-toggle:dir(rtl)::before {
    transform: translate(-35%, -50%) rotate(45deg);
  }

  .detail-toggle[aria-expanded='true']::before {
    transform: translate(-50%, -70%) rotate(45deg);
  }

  .detail-toggle[aria-expanded='true']:dir(rtl)::before {
    transform: translate(-50%, -70%) rotate(-45deg);
  }
`;

const at460 = css`
  .detail-grid {
    display: block;
    height: 100%;
  }

  .detail-fields {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: 1rem;
    margin: 0;
    line-height: 1.625rem;
  }

  .detail-fields dt {
    color: var(
      --ae-grid-detail-label-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  .detail-fields dd {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const at1010 = css`
  /* ---------------------------------------------------------------- end quick slice: rows between grids */

  /* ---------------------------------------------------------------- server slice */

  .detail-error {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    box-sizing: border-box;
    min-height: 3rem;
    padding: 0.5rem var(--ae-grid-cell-padding-x, 0.75rem);
  }

  .detail-loading {
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  .detail-error {
    color: var(--ae-grid-row-error-fg, var(--ae-text-danger, var(--_fg)));
  }

  .detail-retry {
    flex: none;
    margin: 0;
    padding: 0 0.5rem;
    font: inherit;
    line-height: 1.5;
    color: var(--_fg);
    background: none;
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .detail-retry:hover {
    background: color-mix(in srgb, currentColor 12%, transparent);
  }

  .detail-retry:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: 1px;
  }

  @media (forced-colors: active) {
    .detail-retry {
      border-color: ButtonText;
    }

    .detail-retry:focus-visible {
      outline-color: Highlight;
    }
  }
`;

export const detailStyles: readonly StyleSegment[] = [
  [440, at440],
  [460, at460],
  [1010, at1010],
];
