/**
 * Styles of group rows, tree toggles and their pinned parts.
 * Registered by: grouping, pivot, remote.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at40 = css`
  /* ---- grouping slice: group rows, the grand-total row, aggregates ---- */

  .row.group-row,
  .row.total-row {
    font-weight: var(--ae-grid-group-font-weight, 600);
  }

  .row.group-row {
    color: var(--ae-grid-group-row-fg, var(--_fg));
    --_row-bg: var(
      --ae-grid-group-row-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
  }

  .row.total-row {
    --_row-bg: var(
      --ae-grid-total-row-bg,
      var(--ae-bg-tertiary, color-mix(in srgb, CanvasText 9%, Canvas))
    );
  }

  /* The label stays in view while the row scrolls sideways, so the cell must not clip it. */
  .cell.group-cell {
    display: flex;
    overflow: visible;
    padding: 0;
    background: var(--_row-bg);
  }

  /* Holders of the aggregates of pinned columns: no width of their own, stuck to their edge. */
  .group-pin {
    position: sticky;
    z-index: 1;
    flex: none;
    width: 0;
    height: 100%;
    background: var(--_row-bg);
  }

  .group-pin-start {
    inset-inline-start: 0;
  }

  .group-pin-end {
    inset-inline-end: 0;
    margin-inline-start: auto;
  }

  .group-pin .group-value {
    background: var(--_row-bg);
  }
`;

const at60 = css`
  .group-pin-start .group-pin-fill {
    inset-inline-start: 0;
    border-inline-end: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .group-pin-end .group-pin-fill {
    inset-inline-end: 0;
    border-inline-start: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .group-lead {
    position: sticky;
    inset-inline-start: 0;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    box-sizing: border-box;
    max-width: 100%;
    height: 100%;
    padding-inline: calc(
        var(--ae-grid-cell-padding-x, 0.75rem) + var(--_level, 0) *
          var(--ae-grid-group-indent, 1.25rem)
      )
      var(--ae-grid-cell-padding-x, 0.75rem);
    background: var(--_row-bg);
  }

  .group-toggle {
    position: relative;
    flex: none;
    width: 1rem;
    height: 1rem;
    cursor: pointer;
  }

  .group-toggle::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0.375rem;
    height: 0.375rem;
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    transform: translate(-50%, -50%) rotate(-45deg);
  }

  .group-toggle:dir(rtl)::before {
    transform: translate(-50%, -50%) rotate(45deg);
  }

  .row[aria-expanded='true'] .group-toggle::before {
    transform: translate(-50%, -70%) rotate(45deg);
  }

  .row[aria-expanded='true'] .group-toggle:dir(rtl)::before {
    transform: translate(-50%, -70%) rotate(-45deg);
  }

  .group-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-count {
    flex: none;
    font-weight: 400;
    color: var(
      --ae-grid-group-count-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  /* The number of a group row or a total row, in the row number column. */
  .group-row-number {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    text-align: end;
    color: var(
      --ae-grid-row-number-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
    background: var(--_row-bg);
    user-select: none;
  }

  .group-value {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

const at80 = css`
  /* Tree data: the first column's cell is indented (up to 24 levels) and carries the toggle. */
  .cell.tree-cell {
    padding-inline-start: calc(
      var(--ae-grid-cell-padding-x, 0.75rem) + min(var(--_level, 0), 24) *
        var(--ae-grid-group-indent, 1.25rem) + 1.375rem
    );
  }

  /*
   * The toggle: an element in the cell's padding, in front of the text. It is as tall as the cell
   * and 1.625rem wide, which is what a press may hit; the arrow is drawn inside it. A row that
   * cannot be opened has none.
   */
  .tree-toggle {
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(
      var(--ae-grid-cell-padding-x, 0.75rem) + min(var(--_level, 0), 24) *
        var(--ae-grid-group-indent, 1.25rem) - 0.25rem
    );
    width: 1.625rem;
    cursor: pointer;
  }

  .tree-toggle::before {
    content: '';
    position: absolute;
    top: 50%;
    inset-inline-start: 0.5rem;
    width: 0.375rem;
    height: 0.375rem;
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    transform: translateY(-50%) rotate(-45deg);
  }

  .tree-toggle:dir(rtl)::before {
    transform: translateY(-50%) rotate(45deg);
  }

  .cell[data-tree='open'] > .tree-toggle::before {
    transform: translateY(-70%) rotate(45deg);
  }

  .cell[data-tree='open'] > .tree-toggle:dir(rtl)::before {
    transform: translateY(-70%) rotate(-45deg);
  }
`;

export const groupRowsStyles: readonly StyleSegment[] = [
  [40, at40],
  [60, at60],
  [80, at80],
];
