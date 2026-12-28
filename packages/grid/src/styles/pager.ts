/**
 * Styles of the pager under the rows.
 * Registered by: pagination, remote.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at1030 = css`
  /*
   * The parts stand side by side in a grid that has the room, and wrap onto more lines in one
   * that has not: nothing is pushed out past an edge, and the cell follows the height of the
   * lines (pagination.ts). One line is as tall as the cell: its height less the border above.
   */
  .pager {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    justify-content: flex-end;
    gap: 0.25rem 1rem;
    box-sizing: border-box;
    min-height: calc(var(--ae-grid-pager-height, 2.5rem) - 1px);
    padding: 0.25rem 0.5rem;
    white-space: nowrap;
    font-size: var(--ae-grid-pager-font-size, inherit);
    font-variant-numeric: tabular-nums;
  }

  /* A group that is wider than the pager wraps too; one that fits stays whole. */
  .pager-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.375rem;
    min-width: 0;
    max-width: 100%;
  }

  .pager-group[hidden] {
    display: none;
  }

  /* Words break only when they alone are wider than the pager (a long translation). */
  .pager-size-label,
  .pager-status,
  .pager-page-label,
  .pager-of {
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .pager-size,
  .pager-page,
  .pager-button {
    flex: none;
  }

  .pager-size {
    width: auto;
  }

  .pager-page {
    width: 4.5rem;
  }

  .pager-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 1.875rem;
    height: 1.875rem;
    padding: 0;
    font: inherit;
    font-size: 1.125em;
    color: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 4px;
    cursor: pointer;
  }

  .pager-button:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }

  .pager-button[aria-disabled='true'] {
    opacity: 0.4;
    cursor: default;
  }

  .pager-button[aria-disabled='true']:hover {
    background: transparent;
  }

  .pager-button:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -1px;
  }

  /* First and last, previous and next point the other way where text runs the other way. */
  .pager:dir(rtl) .pager-glyph {
    display: inline-block;
    transform: scaleX(-1);
  }

  /*
   * A narrow grid keeps the controls; the words go first. The labels of the two fields stay
   * what the fields are called, out of sight.
   */
  @container (max-width: 34rem) {
    .pager-status {
      display: none;
    }

    .pager {
      position: relative;
    }

    .pager-size-label,
    .pager-page-label {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
`;

export const pagerStyles: readonly StyleSegment[] = [[1030, at1030]];
