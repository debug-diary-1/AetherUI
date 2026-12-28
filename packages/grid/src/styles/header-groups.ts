/**
 * Styles of the header rows above the column headers.
 * Registered by: column-groups, pivot.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at220 = css`
  /* ---------------------------------------------------------------- column groups slice */

  .header-group-row {
    position: relative;
    display: flex;
    box-sizing: border-box;
    min-width: 100%;
    height: var(--_ghr);
    font-weight: var(--ae-grid-header-font-weight, 600);
    color: var(--ae-grid-header-group-fg, var(--ae-grid-header-fg, var(--_fg)));
    background: var(
      --ae-grid-header-group-bg,
      var(--ae-grid-header-bg, var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas)))
    );
  }

  /* Zero-width holders stuck to the pinned edges; the pinned group cells are placed inside them. */
  .header-group-pin,
  .header-group-fill {
    position: sticky;
    flex: none;
    width: 0;
    height: 100%;
    background: inherit;
  }

  .header-group-pin {
    z-index: 3;
  }

  .header-group-fill {
    z-index: 2;
  }

  .header-group-pin-start,
  .header-group-fill-start {
    inset-inline-start: 0;
  }

  .header-group-pin-end {
    inset-inline-end: 0;
    margin-inline-start: auto;
  }

  .header-group-fill-end {
    inset-inline-end: 0;
  }

  /* Backdrop of a pinned region over all group rows: unpinned group cells scroll under it. */
  .header-group-fill::before {
    content: '';
    position: absolute;
    top: 0;
    width: var(--_w, 0);
    height: var(--_h, 0);
    background: inherit;
  }

  .header-group-fill-start::before {
    inset-inline-start: 0;
    box-sizing: border-box;
    border-inline-end: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .header-group-fill-end::before {
    inset-inline-end: 0;
    box-sizing: border-box;
    border-inline-start: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .header-group-cell {
    position: absolute;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: clip;
    white-space: nowrap;
    background: inherit;
    border-block-end: 1px solid var(--ae-grid-header-border-color, var(--_border));
    border-inline-end: 1px solid
      var(--ae-grid-header-group-border-color, var(--ae-grid-header-border-color, var(--_border)));
    outline: none;
    user-select: none;
  }

  .header-group-cell:focus {
    z-index: 4;
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }
`;

const at240 = css`
  .header-group-toggle {
    display: none;
    position: relative;
    width: 1rem;
    height: 1rem;
    margin-inline-end: 0.25rem;
    vertical-align: middle;
    cursor: pointer;
  }

  .header-group-cell.collapsible .header-group-toggle {
    display: inline-block;
  }

  .header-group-toggle::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0.375rem;
    height: 0.375rem;
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    /* Expanded: points back towards the start ("collapse"). */
    transform: translate(-30%, -50%) rotate(135deg);
  }

  .header-group-toggle:dir(rtl)::before {
    transform: translate(-70%, -50%) rotate(-135deg);
  }

  .header-group-cell[aria-expanded='false'] .header-group-toggle::before {
    transform: translate(-70%, -50%) rotate(-45deg);
  }

  .header-group-cell[aria-expanded='false'] .header-group-toggle:dir(rtl)::before {
    transform: translate(-30%, -50%) rotate(45deg);
  }
`;

export const headerGroupsStyles: readonly StyleSegment[] = [
  [220, at220],
  [240, at240],
];
