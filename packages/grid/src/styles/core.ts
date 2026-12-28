/**
 * Styles of the grid without its optional features.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at10 = css`
  :host {
    --_bg: var(--ae-grid-bg, var(--ae-bg-primary, Canvas));
    --_fg: var(--ae-grid-fg, var(--ae-text-primary, CanvasText));
    --_border: var(
      --ae-grid-border-color,
      var(--ae-border-primary, color-mix(in srgb, CanvasText 16%, Canvas))
    );
    --_accent: var(--ae-grid-accent-color, var(--ae-color-primary, Highlight));
    /*
     * Text that reports an error. The error color as it is does not reach 4.5:1 on every
     * background the grid has (a dark theme's is 3.9:1 on its second background, and the
     * fallback 3.9:1 on a dark canvas), so it is drawn towards the text color: red on a light
     * background gets darker, on a dark one lighter, with any theme and with none.
     */
    --_error-fg: color-mix(in srgb, var(--ae-color-error, #d92d20) 60%, var(--_fg));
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

  /* As tall as its rows: the element sets --_auto-height to the height that fits them. */
  :host([auto-height]) {
    height: var(--_auto-height, var(--ae-grid-height, 24rem));
  }

  :host([hidden]) {
    display: none;
  }

  /*
   * The root wrapper, defined here and nowhere else (the stylesheet of the charts, which is
   * loaded later, sets no rule for it). The chrome lies around it (see internal/chrome.ts) and
   * the wrapper gives up the space the chrome takes, so everything inside it keeps its
   * geometry. The arrangement, from the top:
   *
   *   advanced filter bar (--_bar)                                    whole width
   *   side bar at the start | rows | charts beside | side bar at the end
   *   status bar (inside the wrapper, at its end)                     whole width
   *   pager (--_foot)                                                 whole width
   *   charts below (--_chart-below)                                   whole width
   *
   * So the wrapper is the rows and the status bar; beside it stand the side bar (--_side-start
   * or --_side-end) and the charts docked beside (--_chart-side); under it lie the pager and the
   * charts docked below. The side bar and the charts beside end where the status bar starts
   * (--_sbh is its height), and the status bar reaches out under them (.status-bar).
   */
  .base {
    position: relative;
    height: calc(100% - var(--_bar, 0px) - var(--_foot, 0px) - var(--_chart-below, 0px));
    margin-block-start: var(--_bar, 0px);
    margin-inline: var(--_side-start, 0px) calc(var(--_side-end, 0px) + var(--_chart-side, 0px));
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
    /* The background of a row is a custom property, which its cells inherit: a pinned cell (and
       every other cell that must cover what scrolls under it) paints var(--_row-bg), not
       'background: inherit'. With an explicit 'inherit' in a child, the browser works out the
       style of every cell again whenever the row's own style changes, and a row's transform
       changes with every frame of a scroll; measured at 1,000,000 rows, that was most of a
       frame. Rules that colour a row set --_row-bg and never 'background'. */
    --_row-bg: var(--ae-grid-row-bg, var(--_bg));
    background: var(--_row-bg);
    border-bottom: 1px solid var(--ae-grid-row-border-color, var(--_border));
  }

  .row.alt {
    --_row-bg: var(--ae-grid-row-alt-bg, var(--ae-grid-row-bg, var(--_bg)));
  }

  .row:hover {
    --_row-bg: var(
      --ae-grid-row-hover-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 4%, Canvas))
    );
  }

  .row.selected {
    --_row-bg: var(--ae-grid-row-selected-bg, color-mix(in srgb, var(--_accent) 14%, var(--_bg)));
  }

  .header-row {
    position: relative;
    /* Header rows above this one (a pivot's, or column groups) take --_hl of the header's height. */
    height: calc(100% - var(--_hl, 0px));
    font-weight: var(--ae-grid-header-font-weight, 600);
    color: var(--ae-grid-header-fg, var(--_fg));
    --_row-bg: var(
      --ae-grid-header-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas))
    );
    border-bottom: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .header-row:hover {
    --_row-bg: var(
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
    background: var(--_row-bg);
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
    /* The order number of a multi-column sort is text: the accent alone is too faint for it on
       the header background (under 4.5:1 with the dark tokens), so it is drawn towards the text
       color, which keeps its hue and reads in the light and in the dark theme. */
    color: var(--ae-grid-sort-indicator-color, color-mix(in srgb, var(--_accent) 55%, var(--_fg)));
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
`;

const at30 = css`
  .range {
    position: absolute;
    z-index: 2;
    box-sizing: border-box;
    pointer-events: none;
    background: var(--ae-grid-range-bg, color-mix(in srgb, var(--_accent) 14%, transparent));
    border: var(--ae-grid-range-border-width, 1px) solid
      var(--ae-grid-range-border-color, var(--_accent));
  }
`;

const at80 = css`
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

const at100 = css`
  /* ---- end grouping slice ---- */

  /* ---- aggregates slice: a tree row with children shows the aggregate of its subtree ---- */

  .cell[data-rollup] {
    font-weight: var(--ae-grid-rollup-font-weight, 600);
  }

  /* ---- the total row stays in view: it is the last row of the view, shown in a band below the
     scrolling rows (and below the rows pinned there) instead of among them. ---- */

  .row.band-hosted {
    position: relative;
    top: auto;
    inset-inline-start: auto;
    box-shadow: 0 -1px 0 var(--ae-grid-row-border-color, var(--_border));
  }
`;

const at120 = css`
  /* One line when there is room. In a narrow grid the items wrap onto more lines, whole, and
     the bar grows (up to half of the grid); the viewport gives up that height too. */
  .status-bar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    justify-content: space-between;
    gap: 0 1.5rem;
    box-sizing: border-box;
    min-height: var(--ae-grid-status-bar-height, 2rem);
    max-height: 50%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    line-height: 1.375rem;
    border-top: 1px solid var(--ae-grid-status-bar-border-color, var(--_border));
    background: var(--ae-grid-status-bar-bg, var(--_bg));
    color: var(--ae-grid-status-bar-fg, var(--_fg));
    font-size: var(--ae-grid-status-bar-font-size, 0.8125rem);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    /* The bar runs under the side bar too, across the whole width of the grid: the rows give
       room to the side bar, the bar does not (see .chrome-side). The width is the measured
       one: a percentage would be of the wrapper here, not of the grid. What stands beside the
       rows at their end is the side bar and the charts docked beside. */
    margin-inline: calc(-1 * var(--_side-start-w, 0px)) calc(-1 * var(--_side-end-w, 0px));
  }
`;

const at140 = css`
  /* An item is never drawn over another one. One that is wider than the bar breaks between its
     label and its value; a part that is still wider is cut (the item then has a tooltip). */
  .status-item {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    column-gap: 0.25em;
    max-width: 100%;
  }
`;

const at160 = css`
  /* ---- end status bar slice ---- */

  /* --- cell editing: one editor element, placed inside the cell being edited */

  .cell:has(> .editor) {
    /* The validation message hangs outside the cell. The cell's own text, which the editor
       covers, is moved out of sight so that a long value cannot spill over its neighbours. */
    overflow: visible;
    text-indent: -200vw;
  }

  .row:has(.editor) {
    z-index: 2;
  }

  .body:has(.editor-message:not([hidden])) {
    /* Room for the message under the last row of a short grid. */
    overflow-clip-margin: 4rem;
  }

  .editor {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    line-height: normal;
    text-indent: 0;
    color: var(--ae-grid-editor-fg, var(--_fg));
    background: var(--ae-grid-editor-bg, var(--_bg));
    outline: 2px solid var(--ae-grid-editor-border-color, var(--_accent));
    outline-offset: -2px;
  }

  .editor.invalid {
    outline-color: var(--ae-grid-editor-invalid-color, var(--ae-color-error, #d92d20));
  }
`;

const at180 = css`
  @media (forced-colors: active) {
    .row.selected {
      outline: 1px solid Highlight;
      outline-offset: -1px;
    }

    .range {
      background: transparent;
      border-color: Highlight;
    }
  }
`;

const at200 = css`
  .header-group-label {
    display: block;
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* A group wider than the viewport keeps its label in sight while its columns scroll. */
  .header-group-cell.center .header-group-label {
    position: sticky;
    inset-inline-start: calc(var(--_lw, 0px) + var(--ae-grid-cell-padding-x, 0.75rem));
  }
`;

const at220 = css`
  /* ---------------------------------------------------------------- row features slice */

  .rownum-cell {
    font-variant-numeric: tabular-nums;
    color: var(
      --ae-grid-row-number-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
    user-select: none;
  }

  .header-cell.rownum-cell {
    justify-content: flex-end;
  }

  .header-cell.rowdrag-cell,
  .header-cell.rownum-cell {
    cursor: default;
  }
`;

const at240 = css`
  .base[data-row-dragging] {
    cursor: grabbing;
    user-select: none;
  }
`;

const at260 = css`
  /*
   * Conditional formatting. The text keeps the cell's own color, so its contrast is the grid's;
   * the tone is a tint laid over the background (an inset shadow, so pinned cells stay opaque)
   * plus a mark in front of the value, which is what is left in forced colors.
   */
  .cell[data-bold] {
    font-weight: var(--ae-grid-tone-bold-weight, 700);
  }

  .cell[data-tone]::before {
    content: var(--_mark);
    display: inline-block;
    margin-inline-end: 0.375em;
    font-size: 0.75em;
    font-weight: 700;
    color: var(--_tone-fg, currentColor);
  }

  .cell[data-tone] {
    box-shadow: inset 0 0 0 100vmax
      color-mix(in srgb, var(--_tone) var(--ae-grid-tone-strength, 14%), transparent);
  }

  .cell[data-tone='positive'] {
    --_tone: var(--ae-grid-tone-positive-color, var(--ae-color-success, #1a7f37));
    --_tone-fg: var(--ae-grid-tone-positive-fg);
    --_mark: '▲';
  }

  .cell[data-tone='negative'] {
    --_tone: var(--ae-grid-tone-negative-color, var(--ae-color-error, #d92d20));
    --_tone-fg: var(--ae-grid-tone-negative-fg);
    --_mark: '▼';
  }

  .cell[data-tone='warning'] {
    --_tone: var(--ae-grid-tone-warning-color, var(--ae-color-warning, #b54708));
    --_tone-fg: var(--ae-grid-tone-warning-fg);
    --_mark: '!';
  }

  .cell[data-tone='info'] {
    --_tone: var(--ae-grid-tone-info-color, var(--ae-color-info, #1570ef));
    --_tone-fg: var(--ae-grid-tone-info-fg);
    --_mark: 'i';
  }

  /* Muted has no tint: less ink and an italic face. */
  .cell[data-tone='muted'] {
    --_tone: transparent;
    --_mark: none;
    font-style: italic;
    color: var(--ae-grid-tone-muted-fg, color-mix(in srgb, var(--_fg) 72%, var(--_bg)));
  }

  .tooltip {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    max-width: min(28rem, calc(100vw - 8px));
    margin: 0;
    padding: 0.375rem 0.5rem;
    overflow: visible;
    font: inherit;
    font-size: 0.8125rem;
    font-style: normal;
    font-weight: 400;
    line-height: 1.35;
    text-align: start;
    text-indent: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--ae-grid-tooltip-fg, var(--ae-text-inverse, Canvas));
    background: var(--ae-grid-tooltip-bg, var(--ae-text-primary, CanvasText));
    border: 1px solid transparent;
    border-radius: 0.25rem;
  }

  /* Under forced colours the pair above may be replaced half: a token that is a plain colour is
     forced and a system colour is kept, which can leave text in the colour of its background.
     The tooltip takes the system's pair, and a border that tells it from the cells. */
  @media (forced-colors: active) {
    .tooltip {
      color: CanvasText;
      background: Canvas;
      border-color: CanvasText;
    }
  }
`;

const at280 = css`
  /* Floating filters: a band at the bottom of every header cell. */
  .base[data-filter-row] .header-cell {
    padding-bottom: var(--_fh);
  }

  .filter-cell {
    position: absolute;
    inset-inline: 0 9px;
    bottom: 0;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: var(--_fh);
    padding-block: 3px 4px;
    padding-inline: 6px 0;
    cursor: default;
  }
`;

const at330 = css`
  .popup {
    position: fixed;
    inset: auto;
    z-index: 10;
    box-sizing: border-box;
    min-width: 11rem;
    margin: 0;
    padding: 0.25rem;
    overflow: auto;
    font-weight: normal;
    line-height: 1.4;
    text-align: start;
    white-space: normal;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: var(--ae-grid-popup-radius, 0.375rem);
    box-shadow: var(--ae-grid-popup-shadow, 0 6px 24px rgb(0 0 0 / 0.22));
    cursor: default;
  }

  /* Without the top layer a popup stacks inside its header cell. */
  .cell.pinned[data-popup-host] {
    z-index: 5;
  }
`;

const at360 = css`
  .popup [hidden] {
    display: none;
  }
`;

const at390 = css`
  .base[data-reordering],
  .base[data-reordering] .header-cell {
    cursor: grabbing;
  }

  /* ---- server-side rows slice: placeholders for rows that are not loaded, and error rows ---- */

  /* The cell keeps its box; a bar stands where its text will be. Only cells of data: the grid's
     own columns (row number, drag handle, checkbox, detail toggle) do not wait for the row. */
  .row.loading-row .cell:not([data-column-id^='ae-grid:'])::after {
    content: '';
    position: absolute;
    inset-block: calc(50% - 0.3125rem);
    inset-inline: var(--ae-grid-cell-padding-x, 0.75rem);
    max-width: 9rem;
    border-radius: 0.25rem;
    background: var(--ae-grid-skeleton-color, color-mix(in srgb, CanvasText 12%, Canvas));
    animation: ae-grid-skeleton 1.4s ease-in-out infinite;
  }

  @keyframes ae-grid-skeleton {
    50% {
      opacity: 0.45;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .row.loading-row .cell::after {
      animation: none;
    }
  }
`;

const at410 = css`
  /* ---- pinned rows slice: bands that stay in view above and below the scrolling rows ---- */

  .bands {
    position: sticky;
    z-index: 2;
    min-width: 100%;
  }

  .bands-top {
    top: var(--_hh);
  }

  .bands-bottom {
    bottom: 0;
  }

  .band {
    position: relative;
    min-width: 100%;
  }

  .pinned-band-top {
    box-shadow: 0 1px 0 var(--ae-grid-pinned-row-border-color, var(--_border));
  }

  .pinned-band-bottom {
    box-shadow: 0 -1px 0 var(--ae-grid-pinned-row-border-color, var(--_border));
  }
`;

const at430 = css`
  /* "No rows" and "Loading" cover the scrolling rows, not the bands. */
  .overlay {
    inset: calc(var(--_hh) + var(--_bt, 0px)) 0 var(--_bb, 0px) 0;
  }

  /* ---- master/detail slice: the toggle column and the detail under a row's cells ---- */

  /* The detail hangs out of the toggle cell, so that cell must not clip. The toggle fills the
     cell: no padding. */
  .cell[data-column-id='ae-grid:detail'] {
    padding: 0;
    overflow: visible;
  }
`;

const at450 = css`
  /* As wide as the viewport and stuck to its start: the toggle cell is pinned, the detail rides on it. */
  .detail {
    position: absolute;
    top: var(--_rh);
    inset-inline-start: calc(-1 * var(--_dx, 0px));
    box-sizing: border-box;
    width: var(--_dw, 100%);
    padding: var(--ae-grid-detail-padding, 0.5rem);
    overflow: auto;
    font-weight: 400;
    line-height: normal;
    text-align: start;
    white-space: normal;
    color: var(--_fg);
    cursor: auto;
    background: var(
      --ae-grid-detail-bg,
      var(--ae-bg-secondary, color-mix(in srgb, CanvasText 3%, Canvas))
    );
    border-top: 1px solid var(--ae-grid-row-border-color, var(--_border));
    outline: none;
  }

  .detail:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }
`;

const at470 = css`
  @media (forced-colors: active) {
    .filter-indicator,
    .header-menu-button::before,
    .drop-indicator {
      forced-color-adjust: none;
      background: CanvasText;
    }

    .header-menu-button::before {
      box-shadow:
        0 -5px 0 CanvasText,
        0 5px 0 CanvasText;
    }

    .menu-item:focus,
    .check-list:focus .check-option.active {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }

    .check-option[aria-selected='true'] .option-check {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
      border-color: Highlight;
    }

    .editor-message {
      border: 1px solid CanvasText;
    }

    .row.loading-row .cell:not([data-column-id^='ae-grid:'])::after {
      forced-color-adjust: none;
      background: GrayText;
    }
  }
`;

const at490 = css`
  /* --------------------------------------------------------------- batch editing slice */

  /* A staged cell: a corner mark and slanted text, so the cue is shape as well as colour.
     The cell of a pinned row that shows the same row is marked the same way. */
  .cell[data-pending],
  .band-cell[data-pending] {
    font-style: italic;
    background-color: color-mix(
      in srgb,
      var(--ae-grid-pending-color, var(--ae-color-warning, #b54708))
        var(--ae-grid-pending-strength, 10%),
      transparent
    );
  }

  .cell[data-pending]::after,
  .band-cell[data-pending]::after {
    content: '';
    position: absolute;
    top: 0;
    inset-inline-end: 0;
    border: 4px solid var(--ae-grid-pending-color, var(--ae-color-warning, #b54708));
    border-block-end-color: transparent;
    border-inline-start-color: transparent;
    pointer-events: none;
  }

  @media (forced-colors: active) {
    .cell[data-pending],
    .band-cell[data-pending] {
      background-color: transparent;
    }

    .cell[data-pending]::after,
    .band-cell[data-pending]::after {
      forced-color-adjust: none;
      border-block-start-color: Highlight;
      border-inline-end-color: Highlight;
    }
  }

  /* ------------------------------------------------------------------------ fill slice */

  /* The fill handle: a small square on the end corner of the selected cells. */
  .fill-handle {
    position: absolute;
    z-index: 4;
    box-sizing: border-box;
    width: 9px;
    height: 9px;
    background: var(--ae-grid-fill-handle-color, var(--ae-grid-range-border-color, var(--_accent)));
    border: 1px solid var(--_bg);
    cursor: crosshair;
    touch-action: none;
  }

  /* An open editor has the cell: the handle would sit on its corner. */
  .body:has(.editor) > .fill-handle {
    display: none !important;
  }

  /* Fingers get a 44px target with the square in its middle. */
  .fill-handle[data-coarse] {
    width: 44px;
    height: 44px;
    background: none;
    border: 0;
  }

  .fill-handle[data-coarse]::before {
    content: '';
    position: absolute;
    inset: 15px;
    box-sizing: border-box;
    background: var(--ae-grid-fill-handle-color, var(--ae-grid-range-border-color, var(--_accent)));
    border: 2px solid var(--_bg);
  }
`;

const at510 = css`
  [data-filling],
  [data-filling] .cell {
    cursor: crosshair;
    user-select: none;
  }

  @media (forced-colors: active) {
    .fill-handle,
    .fill-handle[data-coarse]::before {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Canvas;
    }

    .fill-preview {
      border-color: Highlight;
    }
  }

  /* --- cell renderers slice: widgets inside body cells (cell-render.ts) */

  .cell-widget {
    display: inline-flex;
    box-sizing: border-box;
    align-items: center;
    max-width: 100%;
    line-height: normal;
    vertical-align: middle;
  }

  .cell-link {
    display: inline;
    line-height: inherit;
    color: var(--ae-grid-link-color, var(--ae-color-primary, LinkText));
    text-decoration: underline;
    vertical-align: baseline;
  }

  .cell-link:hover {
    text-decoration-thickness: 2px;
  }

  .cell-badge {
    --_tone: var(--ae-grid-badge-color, color-mix(in srgb, var(--_fg) 55%, var(--_bg)));
    padding: 0.125rem 0.5rem;
    overflow: hidden;
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: color-mix(in srgb, var(--_tone) 16%, transparent);
    border: 1px solid var(--_tone);
    border-radius: 999px;
  }

  .cell-badge[data-tone='positive'] {
    --_tone: var(--ae-grid-tone-positive-color, var(--ae-color-success, #1a7f37));
  }

  .cell-badge[data-tone='negative'] {
    --_tone: var(--ae-grid-tone-negative-color, var(--ae-color-error, #d92d20));
  }

  .cell-badge[data-tone='warning'] {
    --_tone: var(--ae-grid-tone-warning-color, var(--ae-color-warning, #b54708));
  }

  .cell-badge[data-tone='info'] {
    --_tone: var(--ae-grid-tone-info-color, var(--ae-color-info, #1570ef));
  }

  .cell-badge[data-tone='muted'] {
    border-style: dashed;
  }

  .cell-progress {
    gap: 0.5rem;
    width: 100%;
  }

  .cell-progress-track {
    flex: 1 1 auto;
    min-width: 1.5rem;
    height: 0.5rem;
    overflow: hidden;
    background: color-mix(in srgb, var(--_fg) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--_fg) 45%, var(--_bg));
    border-radius: 999px;
  }

  .cell-progress-bar {
    display: block;
    height: 100%;
    background: var(--ae-grid-progress-color, var(--_accent));
  }

  .cell-progress-text {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .cell-rating {
    letter-spacing: 0.05em;
    color: var(--ae-grid-rating-color, currentColor);
  }

  .cell-boolean {
    font-weight: 700;
  }

  .cell-boolean[data-value='false'] {
    color: color-mix(in srgb, var(--_fg) 60%, var(--_bg));
  }

  .cell-image {
    display: inline-block;
    object-fit: cover;
    border-radius: var(--ae-grid-image-radius, 0.25rem);
  }

  .cell-sparkline {
    display: inline-block;
    width: 100%;
    max-width: 8rem;
    height: min(1.5rem, calc(var(--_rh) - 8px));
    overflow: visible;
    color: var(--ae-grid-sparkline-color, var(--_accent));
  }

  .cell-sparkline path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
    stroke-linejoin: round;
  }

  .cell-sparkline-bar path {
    fill: currentColor;
    stroke: none;
  }

  .cell-sparkline-area path {
    fill: color-mix(in srgb, currentColor 22%, transparent);
  }

  /* charts slice: points of interest, column sparklines, axis line and the point under the pointer */

  .cell-sparkline-column path {
    fill: currentColor;
    stroke: none;
  }

  .cell-sparkline .cell-sparkline-axis {
    fill: none;
    stroke: var(--ae-grid-sparkline-axis, color-mix(in srgb, var(--_fg) 45%, transparent));
    stroke-width: 1;
  }

  .cell-sparkline .cell-sparkline-negative {
    color: var(--ae-grid-sparkline-negative, #d64550);
  }

  .cell-sparkline .cell-sparkline-points,
  .cell-sparkline .cell-sparkline-cursor {
    color: var(--ae-grid-sparkline-marker, var(--_fg));
  }

  .cell-sparkline-dots :is(.cell-sparkline-negative, .cell-sparkline-points),
  .cell-sparkline .cell-sparkline-cursor {
    fill: none;
    stroke: currentColor;
    stroke-width: 5;
    stroke-linecap: round;
  }

  .cell-sparkline .cell-sparkline-cursor {
    stroke-width: 7;
    pointer-events: none;
  }

  .cell-sparkline-tip {
    white-space: nowrap;
    pointer-events: none;
  }

  .cell-button {
    height: min(1.75rem, calc(var(--_rh) - 6px));
    margin: 0;
    padding: 0 0.625rem;
    overflow: hidden;
    font: inherit;
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: inherit;
    background: color-mix(in srgb, var(--_accent) 10%, transparent);
    border: 1px solid var(--ae-grid-button-border-color, var(--_accent));
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .cell-button:hover {
    background: color-mix(in srgb, var(--_accent) 20%, transparent);
  }

  @media (forced-colors: active) {
    .cell-badge,
    .cell-progress-track,
    .cell-button {
      border-color: CanvasText;
    }

    .cell-progress-bar {
      forced-color-adjust: none;
      background: Highlight;
    }

    .cell-sparkline {
      color: CanvasText;
    }

    /* charts slice: the sign of a bar is read from the axis line; marked points stand out. */
    .cell-sparkline .cell-sparkline-axis {
      stroke: CanvasText;
    }

    .cell-sparkline .cell-sparkline-negative {
      color: CanvasText;
    }

    .cell-sparkline .cell-sparkline-points,
    .cell-sparkline .cell-sparkline-cursor {
      forced-color-adjust: none;
      color: Highlight;
    }

    .cell-sparkline-tip {
      color: CanvasText;
      background: Canvas;
      border-color: CanvasText;
    }
  }
`;

const at530 = css`
  /* While a finger drags a range, a column or a row, nothing under it is selected or called out. */
  .base[data-touch-select],
  .base[data-reordering],
  .base[data-row-dragging] {
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }

  /*
   * Coarse pointers: every control in the header is at least 24 x 24 CSS pixels (WCAG 2.5.8) and
   * the resize handle has room of its own, so it does not lie over the menu button.
   */
  @media (pointer: coarse) {
    .resize-handle {
      width: 24px;
    }

    .header-cell:has(> .resize-handle) {
      padding-inline-end: 24px;
    }

    .header-menu-button {
      width: 1.75rem;
      height: 1.75rem;
    }

    .filter-indicator {
      width: 1rem;
      height: 1rem;
    }

    /* The chevron keeps its size; the area that takes the press grows around it. */
    .header-group-toggle::after {
      content: '';
      position: absolute;
      inset: -0.375rem;
    }
  }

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
`;

const at550 = css`
  @keyframes ae-grid-busy {
    from {
      inset-inline-start: 0;
    }
    to {
      inset-inline-start: 70%;
    }
  }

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

  /* The grid has no animation that carries meaning; what there is stops for those who ask. */
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }

  /*
   * Forced colors (Windows high contrast): backgrounds and shadows are replaced by the system's,
   * so every state that was a tint is drawn as an outline or border in a system color.
   */
  @media (forced-colors: active) {
    .cell:focus,
    .header-group-cell:focus {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }

    .row.selected {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }

    .range {
      border: 2px solid Highlight;
    }

    .range.cut-start {
      border-inline-start-color: transparent;
    }

    .range.cut-end {
      border-inline-end-color: transparent;
    }

    .editor {
      outline: 2px solid Highlight;
    }

    .editor.invalid {
      outline: 3px double CanvasText;
    }

    .check[aria-checked='true'],
    .check[aria-checked='mixed'] {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
      border-color: Highlight;
    }

    .row-drop-indicator,
    .range-handle::before {
      forced-color-adjust: none;
      background: Highlight;
    }

    .range-handle::before {
      border-color: Canvas;
    }

    .row-drag-handle::before {
      forced-color-adjust: none;
      color: CanvasText;
    }

    .cell[data-tone]::before {
      color: CanvasText;
    }

    .tooltip {
      border-color: CanvasText;
    }
  }
`;

const at580 = css`
  /*
   * A matching cell whose value a widget shows (a link, a badge, a button): the cell carries
   * data-find and the widget as a whole takes the colors of a mark.
   */
  .cell[data-find] > .cell-widget {
    color: var(--ae-grid-find-match-fg, MarkText);
    background: var(--ae-grid-find-match-bg, Mark);
    border-radius: 2px;
  }

  .cell[data-find='current'] > .cell-widget {
    color: var(--ae-grid-find-current-fg, var(--ae-text-inverse, HighlightText));
    background: var(--ae-grid-find-current-bg, var(--_accent));
    outline: 2px solid var(--ae-grid-find-current-bg, var(--_accent));
    outline-offset: 0;
  }
`;

const at600 = css`
  @media (forced-colors: active) {
    .find-match {
      forced-color-adjust: none;
      color: MarkText;
      background: Mark;
    }

    .find-current {
      color: HighlightText;
      background: Highlight;
      outline-color: CanvasText;
    }

    .cell[data-find] > .cell-widget {
      forced-color-adjust: none;
      color: MarkText;
      background: Mark;
    }

    .cell[data-find='current'] > .cell-widget {
      color: HighlightText;
      background: Highlight;
      outline-color: CanvasText;
    }
  }
`;

const at620 = css`
  .note {
    position: fixed;
    inset: auto;
    z-index: 6;
    box-sizing: border-box;
    max-width: min(20rem, calc(100vw - 8px));
    max-height: min(16rem, calc(100vh - 8px));
    margin: 0;
    padding: 0.375rem 0.5rem;
    overflow: auto;
    font: inherit;
    font-weight: normal;
    line-height: 1.35;
    text-align: start;
    white-space: normal;
    overflow-wrap: anywhere;
    cursor: default;
    color: var(--ae-grid-note-fg, var(--ae-grid-popup-fg, var(--_fg)));
    background: var(--ae-grid-note-bg, var(--ae-grid-popup-bg, var(--_bg)));
    border: 1px solid var(--ae-grid-note-border-color, var(--ae-border-secondary, GrayText));
    border-inline-start: 3px solid
      var(--ae-grid-note-marker-color, var(--ae-color-warning, var(--_accent)));
    border-radius: 4px;
    box-shadow: var(--ae-grid-popup-shadow, 0 6px 24px rgb(0 0 0 / 0.22));
  }
`;

const at640 = css`
  @media (forced-colors: active) {
    .note-marker {
      border-color: transparent CanvasText transparent transparent;
    }

    .note-marker:dir(rtl) {
      border-color: transparent transparent transparent CanvasText;
    }

    .note {
      border-color: CanvasText;
    }
  }
`;

const at660 = css`
  .chrome-side,
  .chrome-charts-side {
    /* They end where the status bar starts; under it are the pager and the charts below. */
    inset-block: var(--_bar, 0px)
      calc(var(--_foot, 0px) + var(--_chart-below, 0px) + var(--_sbh, 0px));
  }
`;

const at780 = css`
  /* ---- side bar */

  .side-bar {
    display: flex;
    flex-direction: row-reverse;
    box-sizing: border-box;
    height: 100%;
    font-size: var(--ae-grid-font-size, 0.875rem);
  }
`;

const at920 = css`
  /* ---- calculated columns */

  .cell[data-formula-error] {
    color: var(--ae-grid-formula-error-color, var(--_error-fg));
  }
`;

const at980 = css`
  .base[data-row-drop-target] {
    outline: 2px solid var(--ae-grid-drop-indicator-color, var(--_accent));
    outline-offset: -2px;
  }
`;

const at1000 = css`
  @media (forced-colors: active) {
    .base[data-row-drop-target] {
      outline-color: Highlight;
    }

    .row-drag-ghost {
      border-color: CanvasText;
    }
  }
`;

const at1020 = css`
  /* ---------------------------------------------------------------- end server slice */
  /* ---- cell spanning slice: merged cells (rows) and wide cells (columns) ---- */

  /* A position a spanning cell covers keeps its element (it is recycled like any other) but
     is not shown and not in the accessibility tree. */
  .cell[data-span='covered'] {
    display: none;
  }

  /* A merged cell reaches over the rows below its own. Rows are stacking contexts, so the rows a
     merged cell touches are stacked by position (an inline z-index below zero, upper rows above
     lower ones), inside the body; the cell is opaque, or the borders and stripes of the rows
     under it would show. */
  .body {
    isolation: isolate;
  }

  .row[data-span-row]:has(.editor) {
    z-index: 2 !important;
  }

  .cell[data-span='rows'] {
    background: var(--ae-grid-merged-cell-bg, var(--_row-bg));
    border-bottom: 0;
  }

  /* The editor of a merged cell is one row tall, where the cell's text is. */
  .cell[data-span='rows'] > .editor {
    top: var(--_span-pad, 0px);
    bottom: auto;
    height: calc(var(--_rh) - 1px);
  }

  /* An unpinned merged cell is cut where the pinned columns are (it would paint over the pinned
     cells of the rows it reaches across). */
  .cell[data-span-clip] {
    clip-path: inset(0 var(--_span-ce, 0px) 0 var(--_span-cs, 0px));
  }

  .cell[data-span-clip]:dir(rtl) {
    clip-path: inset(0 var(--_span-cs, 0px) 0 var(--_span-ce, 0px));
  }

  .cell[data-span='columns'] {
    z-index: 0;
  }

  .cell.pinned[data-span='columns'] {
    z-index: 1;
  }
`;

const at1040 = css`
  .header-cell[data-header-custom] > .header-label {
    display: none;
  }
`;

const at1090 = css`
  .status-custom.at-start {
    order: -1;
  }

  .status-custom.at-end {
    order: 1;
    margin-inline-start: auto;
  }
`;

const at1120 = css`
  .base.has-status-bar > .overlay-custom {
    bottom: var(--_sbh, var(--ae-grid-status-bar-height, 2rem));
  }

  .base[data-custom-overlay='loading'] > .overlay.loading,
  .base[data-custom-overlay='empty'] > .overlay.empty {
    display: none;
  }
`;

export const coreStyles: readonly StyleSegment[] = [
  [10, at10],
  [30, at30],
  [80, at80],
  [100, at100],
  [120, at120],
  [140, at140],
  [160, at160],
  [180, at180],
  [200, at200],
  [220, at220],
  [240, at240],
  [260, at260],
  [280, at280],
  [330, at330],
  [360, at360],
  [390, at390],
  [410, at410],
  [430, at430],
  [450, at450],
  [470, at470],
  [490, at490],
  [510, at510],
  [530, at530],
  [550, at550],
  [580, at580],
  [600, at600],
  [620, at620],
  [640, at640],
  [660, at660],
  [780, at780],
  [920, at920],
  [980, at980],
  [1000, at1000],
  [1020, at1020],
  [1040, at1040],
  [1090, at1090],
  [1120, at1120],
];
