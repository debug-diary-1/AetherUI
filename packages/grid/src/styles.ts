import { css } from 'lit';

/**
 * Structural rules plus token-driven defaults. Every color resolves through
 * `--ae-grid-*`, then the shared `@aetherui-kit/tokens` variables, then system colors, so the
 * grid is readable with no theme and follows light and dark themes when one is present.
 */
export const gridStyles = css`
  :host {
    --_bg: var(--ae-grid-bg, var(--ae-bg-primary, Canvas));
    --_fg: var(--ae-grid-fg, var(--ae-text-primary, CanvasText));
    --_border: var(
      --ae-grid-border-color,
      var(--ae-border-primary, color-mix(in srgb, CanvasText 16%, Canvas))
    );
    --_accent: var(--ae-grid-accent-color, var(--ae-color-primary, Highlight));
    display: block;
    position: relative;
    box-sizing: border-box;
    height: var(--ae-grid-height, 24rem);
    min-height: 0;
    overflow: hidden;
    color: var(--_fg);
    background: var(--_bg);
    border: var(--ae-grid-border-width, 1px) solid var(--_border);
    border-radius: var(--ae-grid-radius, 0.375rem);
    font-family: var(--ae-grid-font-family, inherit);
    font-size: var(--ae-grid-font-size, 0.875rem);
  }

  :host([hidden]) {
    display: none;
  }

  .base {
    position: relative;
    height: 100%;
  }

  .viewport {
    position: relative;
    height: 100%;
    overflow: auto;
    overflow-anchor: none;
    outline: none;
  }

  .canvas {
    position: relative;
    min-width: 100%;
  }

  .header {
    position: sticky;
    top: 0;
    z-index: 3;
    height: var(--_hh);
    min-width: 100%;
  }

  .body {
    position: relative;
    min-width: 100%;
    overflow: clip;
  }

  .row {
    position: absolute;
    top: 0;
    inset-inline-start: 0;
    display: flex;
    box-sizing: border-box;
    min-width: 100%;
    height: var(--_rh);
    background: var(--ae-grid-row-bg, var(--_bg));
    border-bottom: 1px solid var(--ae-grid-row-border-color, var(--_border));
  }

  .row.alt {
    background: var(--ae-grid-row-alt-bg, var(--ae-grid-row-bg, var(--_bg)));
  }

  .row:hover {
    background: var(
      --ae-grid-row-hover-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 4%, Canvas))
    );
  }

  .row.selected {
    background: var(--ae-grid-row-selected-bg, color-mix(in srgb, var(--_accent) 14%, var(--_bg)));
  }

  .header-row {
    position: relative;
    height: 100%;
    font-weight: var(--ae-grid-header-font-weight, 600);
    color: var(--ae-grid-header-fg, var(--_fg));
    background: var(
      --ae-grid-header-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
    border-bottom: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .header-row:hover {
    background: var(
      --ae-grid-header-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
  }

  .spacer {
    flex: 1 0 auto;
    height: 1px;
  }

  .cell {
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

  .cell.full-row {
    inset-inline-start: 0;
    width: 100%;
  }

  .cell.pinned {
    position: sticky;
    flex: none;
    z-index: 1;
    background: inherit;
  }

  .pinned-left.pinned-edge {
    border-inline-end: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .pinned-right.pinned-edge {
    border-inline-start: 1px solid var(--ae-grid-pinned-border-color, var(--_border));
  }

  .cell:focus {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }

  .header-cell {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    line-height: normal;
    user-select: none;
  }

  .header-cell.sortable {
    cursor: pointer;
  }

  .header-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sort-indicator {
    flex: none;
    font-size: 0.75em;
    color: var(--ae-grid-sort-indicator-color, var(--_accent));
  }

  .sort-indicator:empty {
    display: none;
  }

  .resize-handle {
    position: absolute;
    top: 0;
    inset-inline-end: 0;
    width: 9px;
    height: 100%;
    cursor: col-resize;
    touch-action: none;
  }

  .resize-handle::after {
    content: '';
    position: absolute;
    top: 25%;
    inset-inline-end: 0;
    width: 1px;
    height: 50%;
    background: var(--ae-grid-resize-handle-color, var(--_border));
  }

  .resize-handle:hover::after,
  .resizing .resize-handle::after {
    top: 0;
    width: 2px;
    height: 100%;
    background: var(--_accent);
  }

  .check-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }

  .check {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 1rem;
    height: 1rem;
    font-size: 0.75rem;
    line-height: 1;
    color: var(--ae-grid-checkbox-fg, var(--ae-text-inverse, Canvas));
    border: 1.5px solid var(--ae-grid-checkbox-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 3px;
    cursor: pointer;
  }

  .check[hidden] {
    display: none;
  }

  .check[aria-checked='true'],
  .check[aria-checked='mixed'] {
    background: var(--_accent);
    border-color: var(--_accent);
  }

  .check[aria-checked='true']::after {
    content: '✓';
  }

  .check[aria-checked='mixed']::after {
    content: '–';
  }

  .overlay {
    position: absolute;
    inset: var(--_hh) 0 0 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
    pointer-events: none;
  }

  .overlay.loading {
    z-index: 4;
    background: var(--ae-grid-loading-bg, color-mix(in srgb, var(--_bg) 70%, transparent));
  }

  /* ---- grouping slice: group rows, the grand-total row, aggregates ---- */

  .row.group-row,
  .row.total-row {
    font-weight: var(--ae-grid-group-font-weight, 600);
  }

  .row.group-row {
    color: var(--ae-grid-group-row-fg, var(--_fg));
    background: var(
      --ae-grid-group-row-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
  }

  .row.total-row {
    background: var(
      --ae-grid-total-row-bg,
      var(--ae-bg-tertiary, color-mix(in srgb, CanvasText 9%, Canvas))
    );
  }

  /* The label stays in view while the row scrolls sideways, so the cell must not clip it. */
  .cell.group-cell {
    overflow: visible;
    padding: 0;
    background: inherit;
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
    background: inherit;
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

  .group-value {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Tree data: the first column's cell is indented (up to 24 levels) and carries the toggle. */
  .cell.tree-cell {
    padding-inline-start: calc(
      var(--ae-grid-cell-padding-x, 0.75rem) + min(var(--_level, 0), 24) *
        var(--ae-grid-group-indent, 1.25rem) + 1.375rem
    );
  }

  .cell.tree-cell::before {
    content: '';
    position: absolute;
    top: 50%;
    inset-inline-start: calc(
      var(--ae-grid-cell-padding-x, 0.75rem) + min(var(--_level, 0), 24) *
        var(--ae-grid-group-indent, 1.25rem) + 0.25rem
    );
    width: 0.375rem;
    height: 0.375rem;
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    transform: translateY(-50%) rotate(-45deg);
    cursor: pointer;
  }

  .cell.tree-cell:dir(rtl)::before {
    transform: translateY(-50%) rotate(45deg);
  }

  .cell.tree-cell[data-tree='open']::before {
    transform: translateY(-70%) rotate(45deg);
  }

  .cell.tree-cell[data-tree='open']:dir(rtl)::before {
    transform: translateY(-70%) rotate(-45deg);
  }

  .cell.tree-cell[data-tree='leaf']::before {
    content: none;
  }

  /* ---- end grouping slice ---- */

  @media (forced-colors: active) {
    .row.selected {
      outline: 1px solid Highlight;
      outline-offset: -1px;
    }
  }
`;
