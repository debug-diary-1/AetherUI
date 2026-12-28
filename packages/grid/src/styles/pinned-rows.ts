/**
 * Styles of pinned rows above and below the scrolling rows.
 * Registered by: pinned-rows.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at460 = css`
  .band-row {
    position: relative;
    display: flex;
    box-sizing: border-box;
    min-width: 100%;
    height: var(--_rh);
    font-weight: var(--ae-grid-pinned-row-font-weight, 600);
    color: var(--ae-grid-pinned-row-fg, var(--_fg));
    background: var(
      --ae-grid-pinned-row-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
    border-bottom: 1px solid var(--ae-grid-row-border-color, var(--_border));
  }

  /* Not .cell: the grid tells its own cells by that class. The geometry is the same. */
  .band-cell {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    line-height: calc(var(--_rh) - 1px);
    white-space: nowrap;
    text-overflow: ellipsis;
    border-inline-end: 1px solid var(--ae-grid-cell-border-color, transparent);
    outline: none;
  }

  .band-cell.pinned {
    position: sticky;
    flex: none;
    z-index: 1;
    background: inherit;
  }

  .band-cell:focus {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }
`;

export const pinnedRowsStyles: readonly StyleSegment[] = [[460, at460]];
