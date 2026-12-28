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

  /* Range selection slice: one rectangle per range, drawn over the rows. */
  .body.range-select,
  .body.range-select ~ .bands-bottom .row.band-hosted {
    -webkit-user-select: none;
    user-select: none;
  }

  .range {
    position: absolute;
    z-index: 2;
    box-sizing: border-box;
    pointer-events: none;
    background: var(--ae-grid-range-bg, color-mix(in srgb, var(--_accent) 14%, transparent));
    border: var(--ae-grid-range-border-width, 1px) solid
      var(--ae-grid-range-border-color, var(--_accent));
  }

  /* The range goes on under a pinned column: that side is not an edge. */
  .range.cut-start {
    border-inline-start-color: transparent;
  }

  .range.cut-end {
    border-inline-end-color: transparent;
  }

  /* The range goes on over the total row, which is shown in its band below the rows. */
  .range.cut-bottom {
    border-bottom-color: transparent;
  }

  .range.cut-top {
    border-top-color: transparent;
  }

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

  /* The pane of the pinned columns: what scrolls between the panes passes under it. */
  .group-pin-fill {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    height: 100%;
    background: var(--_row-bg);
  }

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

  /* ---- status bar slice: a bar under the viewport; the viewport gives up the height ---- */

  .base.has-status-bar {
    display: flex;
    flex-direction: column;
  }

  .base.has-status-bar > .viewport {
    flex: 1 1 0;
    height: auto;
    min-height: 0;
  }

  /* The bar's height, measured: it has more than one line in a narrow grid. */
  .base.has-status-bar > .overlay {
    bottom: var(--_sbh, var(--ae-grid-status-bar-height, 2rem));
  }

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

  .status-counts,
  .status-range {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1rem;
    min-width: 0;
    max-width: 100%;
  }

  /* An item is never drawn over another one. One that is wider than the bar breaks between its
     label and its value; a part that is still wider is cut (the item then has a tooltip). */
  .status-item {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    column-gap: 0.25em;
    max-width: 100%;
  }

  .status-label,
  .status-value {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .status-label {
    opacity: 0.75;
  }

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

  .editor-input {
    box-sizing: border-box;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    margin: 0;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    font: inherit;
    color: inherit;
    text-align: inherit;
    background: transparent;
    border: 0;
    border-radius: 0;
    outline: none;
    color-scheme: inherit;
  }

  /* Multi-line editor: taller than its cell, below it or (.up) standing on its bottom edge. */
  .editor.multiline {
    bottom: auto;
    min-height: 100%;
    align-items: stretch;
  }

  .editor.multiline.up {
    top: auto;
    bottom: 0;
  }

  textarea.editor-input {
    display: block;
    height: auto;
    padding-block: 0.25rem;
    line-height: 1.4;
    white-space: pre-wrap;
    resize: none;
    overflow: auto;
  }

  select.editor-input {
    padding-inline: calc(var(--ae-grid-cell-padding-x, 0.75rem) - 4px);
    background: var(--ae-grid-editor-bg, var(--_bg));
  }

  .editor-input[type='checkbox'] {
    flex: none;
    width: 1rem;
    height: 1rem;
    margin: 0 auto;
    padding: 0;
    accent-color: var(--_accent);
  }

  .editor-input[type='checkbox']:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: 2px;
  }

  .editor-message {
    position: absolute;
    top: 100%;
    inset-inline-start: 0;
    z-index: 1;
    box-sizing: border-box;
    width: max-content;
    min-width: 100%;
    max-width: 20rem;
    padding: 0.25rem 0.5rem;
    font-size: 0.8125rem;
    line-height: 1.3;
    text-align: start;
    white-space: normal;
    /* White when there is no theme: the fallback background is the same red in light and dark. */
    color: var(--ae-grid-editor-message-fg, var(--ae-text-inverse, #fff));
    background: var(
      --ae-grid-editor-message-bg,
      var(--ae-grid-editor-invalid-color, var(--ae-color-error, #d92d20))
    );
    border-radius: 0 0 0.25rem 0.25rem;
  }

  .editor-message.above {
    top: auto;
    bottom: 100%;
    border-radius: 0.25rem 0.25rem 0 0;
  }

  .editor-message[hidden] {
    display: none;
  }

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

  .base[data-row-dragging] {
    cursor: grabbing;
    user-select: none;
  }

  .row-drop-indicator {
    position: absolute;
    top: 0;
    inset-inline: 0;
    z-index: 3;
    height: 2px;
    background: var(--ae-grid-drop-indicator-color, var(--_accent));
    pointer-events: none;
  }

  .row-drop-indicator[hidden] {
    display: none;
  }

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

  /* ---------------------------------------------------------------- column menus slice */

  .header-menu-button {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.125rem;
    height: 1.375rem;
    border-radius: 3px;
    color: var(--ae-grid-header-menu-button-color, currentColor);
    opacity: 0.6;
    cursor: pointer;
  }

  .header-menu-button::before {
    content: '';
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: currentColor;
    box-shadow:
      0 -5px 0 currentColor,
      0 5px 0 currentColor;
  }

  .header-menu-button:hover,
  .header-menu-button[aria-expanded='true'],
  .header-cell:focus .header-menu-button {
    opacity: 1;
  }

  .header-menu-button:hover,
  .header-menu-button[aria-expanded='true'] {
    background: color-mix(in srgb, currentColor 14%, transparent);
  }

  .filter-indicator {
    flex: none;
    width: 0.75rem;
    height: 0.75rem;
    background: var(--ae-grid-filter-indicator-color, var(--_accent));
    clip-path: polygon(0 8%, 100% 8%, 62% 50%, 62% 100%, 38% 84%, 38% 50%);
    cursor: pointer;
  }

  .filter-indicator[hidden] {
    display: none;
  }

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

  .filter-input,
  .popup-input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: 0 0.375rem;
    font: inherit;
    font-weight: normal;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-input-bg, var(--_bg));
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 3px;
  }

  .filter-input {
    height: 100%;
  }

  .popup-input {
    height: 1.875rem;
  }

  .filter-input:focus,
  .popup-input:focus,
  .popup-button:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -1px;
  }

  .filter-input[aria-invalid='true'] {
    border-color: var(--_error-fg);
    border-style: dashed;
  }

  .filter-summary {
    overflow: hidden;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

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

  .menu-item {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.75rem 0.375rem 0.375rem;
    border-radius: 4px;
    white-space: nowrap;
    outline: none;
    cursor: pointer;
  }

  .menu-item:focus {
    background: var(
      --ae-grid-menu-item-active-bg,
      color-mix(in srgb, var(--_accent) 18%, transparent)
    );
  }

  .menu-item[aria-disabled='true'] {
    opacity: 0.5;
    cursor: default;
  }

  .menu-check {
    flex: none;
    width: 1rem;
    text-align: center;
  }

  .menu-item[aria-checked='true'] .menu-check::before {
    content: '✓';
  }

  .menu-separator {
    height: 1px;
    margin: 0.25rem 0;
    background: var(--ae-grid-popup-border-color, var(--_border));
  }

  .filter-panel,
  .column-chooser {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    box-sizing: border-box;
    width: 17rem;
    max-width: 100%;
    padding: 0.375rem;
  }

  .filter-condition,
  .filter-condition-row,
  .filter-values {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  /* AND / OR between the two conditions of a column filter. */
  .filter-join {
    display: flex;
    gap: 0.75rem;
  }

  .popup [hidden] {
    display: none;
  }

  /* Quick slice: the heading of a part of the filter panel when it shows both parts. */
  .filter-part-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-weight: 600;
  }

  .filter-part-clear {
    font-weight: 400;
  }

  .popup-title {
    font-weight: 600;
  }

  .popup-field {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .popup-field-label,
  .popup-note,
  .option-detail {
    font-size: 0.875em;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  .popup-check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .popup-check input {
    margin: 0;
    accent-color: var(--_accent);
  }

  .popup-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .popup-button {
    padding: 0.25rem 0.75rem;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 4px;
    cursor: pointer;
  }

  .popup-button:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }

  .check-list {
    position: relative;
    flex: none;
    overflow-x: hidden;
    overflow-y: auto;
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 4px;
    outline: none;
  }

  .check-list:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: 1px;
  }

  .check-list-sizer {
    position: relative;
  }

  .check-option {
    position: absolute;
    top: 0;
    inset-inline: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    box-sizing: border-box;
    height: 28px;
    padding: 0 0.5rem;
    white-space: nowrap;
    cursor: pointer;
  }

  .check-option:hover,
  .check-list:focus .check-option.active {
    background: var(
      --ae-grid-menu-item-active-bg,
      color-mix(in srgb, var(--_accent) 18%, transparent)
    );
  }

  .option-check {
    display: inline-flex;
    flex: none;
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
  }

  .check-option[aria-selected='true'] .option-check {
    background: var(--_accent);
    border-color: var(--_accent);
  }

  .check-option[aria-selected='true'] .option-check::after {
    content: '✓';
  }

  /* Column groups slice: a group heading of the column chooser with some columns hidden. */
  .check-option[data-mixed] .option-check {
    background: var(--_accent);
    border-color: var(--_accent);
  }

  .check-option[data-mixed] .option-check::after {
    content: '–';
  }

  .option-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .option-detail {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .drop-indicator {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 5;
    width: 2px;
    background: var(--ae-grid-drop-indicator-color, var(--_accent));
    pointer-events: none;
  }

  .drop-indicator[hidden] {
    display: none;
  }

  .drag-ghost {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 6;
    max-width: 14rem;
    padding: 0.25rem 0.625rem;
    overflow: hidden;
    font-weight: var(--ae-grid-header-font-weight, 600);
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: var(--ae-grid-popup-radius, 0.375rem);
    box-shadow: var(--ae-grid-popup-shadow, 0 6px 24px rgb(0 0 0 / 0.22));
    pointer-events: none;
  }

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

  .cell.remote-error-cell {
    display: flex;
    overflow: visible;
    padding: 0;
    background: var(--_row-bg);
  }

  /* The message stays in view while the row scrolls sideways. */
  .remote-error {
    position: sticky;
    inset-inline-start: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    box-sizing: border-box;
    max-width: 100%;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    color: var(--ae-grid-row-error-fg, var(--_error-fg));
  }

  .remote-error-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .retry-button {
    flex: none;
    padding: 0 0.5rem;
    line-height: 1.5;
    color: var(--_fg);
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .retry-button:hover {
    border-color: var(--_accent);
  }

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

  /* ---------------------------------------------------------------- touch and pointer slice */

  /* Handles at two corners of the last cell range, shown after touch input. */
  .range-handle {
    position: absolute;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    touch-action: none;
    cursor: nwse-resize;
  }

  .range-handle[hidden] {
    display: none;
  }

  .range-handle::before {
    content: '';
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(
      --ae-grid-range-handle-color,
      var(--ae-grid-range-border-color, var(--_accent))
    );
    border: 2px solid var(--_bg);
  }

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

  /* The cells a drag would fill: a dashed outline, so it differs from a range by more than colour. */
  .fill-preview {
    position: absolute;
    z-index: 2;
    box-sizing: border-box;
    pointer-events: none;
    border: 2px dashed
      var(--ae-grid-fill-preview-color, var(--ae-grid-range-border-color, var(--_accent)));
  }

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

  /* --- richer editors slice: combobox list, chips, calendar, spinner (editor-widgets.ts) */

  .editor-popup {
    position: fixed;
    inset: auto;
    z-index: 10;
    box-sizing: border-box;
    margin: 0;
    padding: 0.25rem;
    overflow: visible;
    font-weight: normal;
    line-height: 1.4;
    text-align: start;
    text-indent: 0;
    white-space: normal;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: var(--ae-grid-popup-radius, 0.375rem);
    box-shadow: var(--ae-grid-popup-shadow, 0 6px 24px rgb(0 0 0 / 0.22));
    cursor: default;
  }

  .editor-popup[hidden],
  .editor-popup [hidden] {
    display: none;
  }

  .editor-list {
    position: relative;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    max-width: min(28rem, 90vw);
  }

  .editor-list-size {
    position: relative;
  }

  .editor-option,
  .editor-group {
    position: absolute;
    inset-inline: 0;
    box-sizing: border-box;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    height: 28px;
    padding: 0 0.5rem;
    overflow: hidden;
    white-space: nowrap;
  }

  .editor-option {
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .editor-group {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--ae-grid-editor-group-fg, color-mix(in srgb, var(--_fg) 72%, var(--_bg)));
  }

  .editor-option-label {
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .editor-option-description {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    color: color-mix(in srgb, currentColor 72%, transparent);
  }

  /* A check mark, not colour alone, says which choices are taken. */
  .editor-option::before {
    content: '';
    flex: none;
    width: 0.75rem;
  }

  /*
   * The mark is drawn, not read: an option is named by its texts, and whether it is taken is
   * the option's state. (The first declaration is for browsers without alternative text for
   * generated content.)
   */
  .editor-option[data-chosen]::before {
    content: '✓';
    content: '✓' / '';
  }

  .editor-option:hover {
    background: color-mix(in srgb, var(--_accent) 10%, transparent);
  }

  .editor-option.active {
    background: color-mix(in srgb, var(--_accent) 20%, transparent);
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }

  .editor-option[data-tone]::after {
    content: '';
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    margin-inline-start: auto;
    border-radius: 50%;
    background: var(--_tone, currentColor);
  }

  .editor-option[data-tone='positive'] {
    --_tone: var(--ae-grid-tone-positive-color, var(--ae-color-success, #1a7f37));
  }

  .editor-option[data-tone='negative'] {
    --_tone: var(--ae-grid-tone-negative-color, var(--ae-color-error, #d92d20));
  }

  .editor-option[data-tone='warning'] {
    --_tone: var(--ae-grid-tone-warning-color, var(--ae-color-warning, #b54708));
  }

  .editor-option[data-tone='info'] {
    --_tone: var(--ae-grid-tone-info-color, var(--ae-color-info, #1570ef));
  }

  .editor-option[data-tone='muted'] {
    --_tone: color-mix(in srgb, var(--_fg) 45%, var(--_bg));
  }

  .editor-list-status {
    padding: 0.25rem 0.5rem;
    font-size: 0.8125rem;
    color: color-mix(in srgb, var(--_fg) 72%, var(--_bg));
  }

  .editor-chips {
    display: flex;
    flex: 0 1 auto;
    gap: 0.25rem;
    align-items: center;
    max-width: 70%;
    padding-inline-start: 0.25rem;
    overflow: hidden;
  }

  .editor-chips:empty {
    display: none;
  }

  .editor-chip {
    flex: none;
    max-width: 8rem;
    padding: 0 0.375rem;
    overflow: hidden;
    font-size: 0.8125rem;
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: nowrap;
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: 999px;
  }

  .editor-chips + .editor-input {
    min-width: 3rem;
    padding-inline-start: 0.25rem;
  }

  .editor-picker-button,
  .editor-spin-button {
    flex: none;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 0;
    cursor: pointer;
  }

  .editor-picker-button {
    align-self: stretch;
    width: 1.75rem;
  }

  /* A calendar drawn with borders, so it survives forced colours. */
  .editor-picker-button::before {
    content: '';
    display: block;
    box-sizing: border-box;
    width: 0.875rem;
    height: 0.8125rem;
    margin: 0 auto;
    border: 1.5px solid currentColor;
    border-top-width: 4px;
    border-radius: 2px;
  }

  /* The grid's own calendar replaces the browser's. */
  .editor:has(.editor-picker-button) .editor-input::-webkit-calendar-picker-indicator {
    display: none;
  }

  .editor-spin {
    display: flex;
    flex: none;
    flex-direction: column;
    align-self: stretch;
    width: 1.25rem;
  }

  .editor-spin-button {
    flex: 1 1 0;
    font-size: 0.5rem;
    line-height: 1;
  }

  .editor-picker-button:hover,
  .editor-spin-button:hover {
    background: color-mix(in srgb, var(--_accent) 14%, transparent);
  }

  .calendar-head {
    display: flex;
    gap: 0.25rem;
    align-items: center;
    padding-bottom: 0.25rem;
  }

  .calendar-title {
    flex: 1 1 auto;
    order: 1;
    font-weight: 600;
    text-align: center;
  }

  .calendar-nav {
    order: 0;
    box-sizing: border-box;
    width: 1.75rem;
    height: 1.75rem;
    margin: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .calendar-nav:last-of-type {
    order: 2;
  }

  :host(:dir(rtl)) .calendar-nav {
    transform: scaleX(-1);
  }

  .calendar-grid {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  .calendar-grid th {
    padding: 0.125rem;
    font-size: 0.75rem;
    font-weight: 600;
    text-align: center;
  }

  .calendar-day {
    box-sizing: border-box;
    width: 2rem;
    height: 2rem;
    padding: 0;
    text-align: center;
    border: 1px solid transparent;
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .calendar-day.outside {
    color: color-mix(in srgb, var(--_fg) 60%, var(--_bg));
  }

  .calendar-day[aria-current='date'] {
    font-weight: 700;
    text-decoration: underline;
  }

  .calendar-day[aria-selected='true'] {
    color: var(--ae-grid-calendar-selected-fg, var(--_bg));
    background: var(--ae-grid-calendar-selected-bg, var(--_accent));
  }

  .calendar-day[aria-disabled='true'] {
    text-decoration: line-through;
    color: color-mix(in srgb, var(--_fg) 45%, var(--_bg));
    cursor: default;
  }

  .calendar-day:hover:not([aria-disabled='true']),
  .calendar-nav:hover {
    border-color: var(--ae-grid-popup-border-color, var(--_border));
  }

  .calendar-day:focus-visible,
  .calendar-nav:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }

  @media (forced-colors: active) {
    .editor-popup {
      border-color: CanvasText;
    }

    .editor-option.active {
      outline-color: Highlight;
    }

    .editor-option[data-tone]::after {
      forced-color-adjust: none;
      background: CanvasText;
    }

    .calendar-day[aria-selected='true'] {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
    }

    .calendar-day[aria-disabled='true'] {
      color: GrayText;
    }
  }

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
  /* ---------------------------------------------------------------- context menu, find and notes slice */

  /* Submenus: an arrow at the inline end of the item that opens one. */
  .menu-arrow {
    flex: none;
    margin-inline-start: auto;
    padding-inline-start: 0.75rem;
  }

  .menu-arrow::before {
    content: '▸';
  }

  :dir(rtl) .menu-arrow::before,
  [dir='rtl'] .menu-arrow::before {
    content: '◂';
  }

  .menu-item[aria-expanded='true'] {
    background: var(
      --ae-grid-menu-item-active-bg,
      color-mix(in srgb, var(--_accent) 18%, transparent)
    );
  }

  .submenu {
    min-width: 9rem;
  }

  /* A named icon: a theme draws it on the part menu-icon-NAME; a few names have a glyph here. */
  .menu-icon {
    flex: none;
    width: 1rem;
    text-align: center;
  }

  .menu-icon[data-icon='open']::before {
    content: '↗';
  }

  .menu-icon[data-icon='info']::before {
    content: 'ⓘ';
  }

  .menu-icon[data-icon='star']::before {
    content: '★';
  }

  .menu-icon[data-icon='flag']::before {
    content: '⚑';
  }

  .menu-icon[data-icon='link']::before {
    content: '⛓';
  }

  .menu-icon[data-icon='delete']::before {
    content: '✕';
  }

  /* Find: matching text inside cells, and the bar. */
  .find-match {
    padding: 0;
    color: var(--ae-grid-find-match-fg, MarkText);
    background: var(--ae-grid-find-match-bg, Mark);
    border-radius: 2px;
  }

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

  /* The current match differs by more than its color: it is outlined. */
  .find-current {
    color: var(--ae-grid-find-current-fg, var(--ae-text-inverse, HighlightText));
    background: var(--ae-grid-find-current-bg, var(--_accent));
    outline: 2px solid var(--ae-grid-find-current-bg, var(--_accent));
    outline-offset: 0;
  }

  /* An export from the menu: what it does, a bar and Cancel, over the last rows. */
  .export-notice {
    min-width: 0;
    padding: 0.375rem 0.5rem;
  }

  .export-notice-content {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.75rem;
  }

  .export-notice-text {
    flex: 1 1 12rem;
    min-width: 0;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .export-notice-bar {
    flex: 1 1 6rem;
    min-width: 4rem;
    max-width: 12rem;
    height: 0.5rem;
    accent-color: var(--_accent);
  }

  .export-notice-bar[hidden] {
    display: none;
  }

  .export-notice-button {
    flex: none;
  }

  .find-bar {
    min-width: 0;
    padding: 0.25rem 0.375rem;
  }

  .find-bar-content {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
  }

  .find-input {
    flex: 1 1 9rem;
    width: 11rem;
    height: 1.75rem;
  }

  .find-count {
    flex: none;
    min-width: 5rem;
    font-size: 0.8125rem;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .find-option {
    flex: none;
    font-size: 0.8125rem;
    white-space: nowrap;
  }

  .find-button {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
  }

  .find-previous::before {
    content: '↑';
  }

  .find-next::before {
    content: '↓';
  }

  .find-close::before {
    content: '✕';
  }

  @media (pointer: coarse) {
    .find-button {
      width: 2.75rem;
      height: 2.75rem;
    }

    .find-input {
      height: 2.75rem;
    }
  }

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

  /* Notes: a corner marker on the cell (a shape, so not only a colour), the popover, the editor. */
  .note-marker {
    position: absolute;
    top: 0;
    inset-inline-end: 0;
    width: 0;
    height: 0;
    pointer-events: none;
    border-style: solid;
    border-width: 0 var(--ae-grid-note-marker-size, 7px) var(--ae-grid-note-marker-size, 7px) 0;
    border-color: transparent
      var(--ae-grid-note-marker-color, var(--ae-color-warning, var(--_accent))) transparent
      transparent;
  }

  .note-marker:dir(rtl) {
    border-width: 0 0 var(--ae-grid-note-marker-size, 7px) var(--ae-grid-note-marker-size, 7px);
    border-color: transparent transparent transparent
      var(--ae-grid-note-marker-color, var(--ae-color-warning, var(--_accent)));
  }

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

  .note-meta {
    margin-bottom: 0.125rem;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .note-text {
    white-space: pre-wrap;
  }

  .note-editor {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: min(18rem, calc(100vw - 2rem));
  }

  .note-input {
    height: auto;
    min-height: 5rem;
    padding: 0.25rem 0.375rem;
    line-height: 1.35;
    white-space: pre-wrap;
    resize: vertical;
  }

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

  /* ---------------------------------------------------------------- end context menu, find and notes slice */

  /* ---------------------------------------------------------------- advanced filter and side bar slice */

  /* The chrome is a row beside the root wrapper (see internal/chrome.ts and .base above). */

  .chrome {
    position: absolute;
    inset: 0;
    z-index: 6;
    pointer-events: none;
  }

  .chrome[hidden],
  .chrome > [hidden] {
    display: none;
  }

  .chrome-bar,
  .chrome-side {
    position: absolute;
    box-sizing: border-box;
    pointer-events: auto;
    color: var(--ae-grid-chrome-fg, var(--ae-grid-header-fg, var(--_fg)));
    background: var(
      --ae-grid-chrome-bg,
      var(--ae-grid-header-bg, var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas)))
    );
  }

  .chrome-bar {
    inset-block-start: 0;
    inset-inline: 0;
    height: var(--_bar, 0px);
    border-bottom: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-side,
  .chrome-charts-side {
    /* They end where the status bar starts; under it are the pager and the charts below. */
    inset-block: var(--_bar, 0px)
      calc(var(--_foot, 0px) + var(--_chart-below, 0px) + var(--_sbh, 0px));
  }

  .chrome-side {
    inset-inline-end: 0;
    width: var(--_side-end, 0px);
    border-inline-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-side.at-start {
    inset-inline: 0 auto;
    width: var(--_side-start, 0px);
    border-inline-start: 0;
    border-inline-end: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-side-ruler {
    position: absolute;
    inset-block-start: 0;
    inset-inline: 0;
    height: 0;
    pointer-events: none;
  }

  .chrome-dialogs {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    width: 0;
    height: 0;
    /* The chrome lets presses through to the grid; a dialog shown from here takes its own. */
    pointer-events: auto;
  }

  .chrome [hidden] {
    display: none;
  }

  /*
   * One line where there is room for the field (14rem), the summary (10rem) and the buttons.
   * In a narrower grid the parts wrap: the field takes the first line, the summary and the
   * buttons the next. The height is the bar's own, never the cell's: the cell follows it
   * (fitBar in internal/advanced-filter.ts), and one line is 2.5rem with the cell's border.
   */
  .adv-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    box-sizing: border-box;
    min-height: calc(2.5rem - 1px);
    padding: 0.25rem 0.5rem;
  }

  .adv-expression {
    flex: 1 1 14rem;
    /* Never wider than the bar, whatever the basis. */
    max-width: 100%;
    font-family: var(--ae-grid-expression-font-family, ui-monospace, monospace);
  }

  .adv-summary {
    flex: 1 1 10rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  /*
   * Narrow (the parts do not fit on one line): the field has the first line, and the summary
   * wraps beside the buttons so that it is read whole; only past three lines it is cut, and
   * then its tooltip has all of it. Without container queries the summary stays one cut line.
   */
  .chrome-bar {
    container-type: inline-size;
  }

  @container (max-width: 34rem) {
    .adv-expression {
      flex-basis: 100%;
    }

    .adv-summary {
      display: -webkit-box;
      flex-basis: 6rem;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      white-space: normal;
      overflow-wrap: anywhere;
      line-height: 1.25;
    }
  }

  .adv-summary.adv-bar-error,
  .adv-error {
    color: var(--ae-grid-editor-invalid-color, var(--_error-fg));
  }

  .adv-bar .popup-button {
    flex: none;
    white-space: nowrap;
  }

  .popup-button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .popup-input[aria-invalid='true'] {
    border-color: var(--ae-grid-editor-invalid-color, var(--_error-fg));
    border-style: dashed;
  }

  .adv-builder {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    box-sizing: border-box;
    width: 40rem;
    max-width: 100%;
    padding: 0.375rem;
  }

  .adv-group {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.375rem;
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-inline-start: 3px solid var(--_accent);
    border-radius: 4px;
  }

  .adv-group-head,
  .adv-group-actions,
  .adv-condition {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .adv-group-head .popup-input {
    width: auto;
    min-width: 10rem;
  }

  .adv-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .adv-condition .popup-input {
    flex: 1 1 6rem;
  }

  .adv-custom {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .adv-remove {
    flex: none;
    width: 1.875rem;
    height: 1.875rem;
    padding: 0;
  }

  .adv-remove::before {
    content: '×';
  }

  .adv-error:empty {
    display: none;
  }

  /* ---- side bar */

  .side-bar {
    display: flex;
    flex-direction: row-reverse;
    box-sizing: border-box;
    height: 100%;
    font-size: var(--ae-grid-font-size, 0.875rem);
  }

  .side-bar.at-start {
    flex-direction: row;
  }

  .side-tabs {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    box-sizing: border-box;
    width: 2.25rem;
    padding-block: 0.25rem;
  }

  .side-tab {
    padding: 0.625rem 0.25rem;
    font: inherit;
    color: inherit;
    writing-mode: vertical-rl;
    white-space: nowrap;
    background: transparent;
    border: 0;
    border-inline-start: 3px solid transparent;
    cursor: pointer;
  }

  .side-bar.at-start .side-tab {
    border-inline-start: 0;
    border-inline-end: 3px solid transparent;
  }

  .side-tab:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }

  .side-tab[aria-selected='true'] {
    font-weight: 600;
    border-color: var(--_accent);
  }

  .side-tab:focus-visible,
  .side-section-head:focus-visible,
  .side-tree:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -2px;
  }

  .side-panel {
    flex: 1 1 auto;
    box-sizing: border-box;
    min-width: 0;
    height: 100%;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border-inline-end: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .side-bar.at-start .side-panel {
    border-inline-end: 0;
    border-inline-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .tool-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    box-sizing: border-box;
    height: 100%;
    padding: 0.5rem;
    overflow: hidden;
  }

  .tool-panel > .popup-input,
  .side-actions,
  .tool-panel > .popup-note {
    flex: none;
  }

  /* Quick slice: the top area of the Columns tool panel. */
  .side-tools {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 0.375rem;
  }

  .side-tools-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.375rem;
  }

  .side-switch {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.125rem;
    font: inherit;
    color: inherit;
    text-align: start;
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: 4px;
  }

  .side-switch:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .side-switch-track {
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 2rem;
    height: 1.125rem;
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 999px;
  }

  .side-switch-track::after {
    position: absolute;
    top: 2px;
    inset-inline-start: 2px;
    width: calc(1.125rem - 6px);
    height: calc(1.125rem - 6px);
    content: '';
    background: currentColor;
    border-radius: 50%;
    transition: inset-inline-start 120ms;
  }

  .side-switch[aria-checked='true'] .side-switch-track {
    background: var(--_accent);
    border-color: var(--_accent);
  }

  .side-switch[aria-checked='true'] .side-switch-track::after {
    inset-inline-start: calc(100% - 1.125rem + 4px);
    background: var(--ae-grid-switch-thumb-color, Canvas);
  }

  .side-switch:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: 1px;
  }

  @media (forced-colors: active) {
    .side-switch[aria-checked='true'] .side-switch-track {
      background: Highlight;
      border-color: Highlight;
    }

    .side-switch[aria-checked='true'] .side-switch-track::after {
      background: HighlightText;
    }
  }

  .side-tree {
    position: relative;
    flex: 1 1 8rem;
    min-height: 4.5rem;
    overflow-x: hidden;
    overflow-y: auto;
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 4px;
    outline: none;
  }

  .side-tree-sizer {
    position: relative;
  }

  .side-item {
    position: absolute;
    top: 0;
    inset-inline: 0;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    box-sizing: border-box;
    height: 28px;
    padding-inline-end: 0.25rem;
    white-space: nowrap;
    cursor: pointer;
  }

  .side-item:hover,
  .side-tree:focus .side-item.active {
    background: var(
      --ae-grid-menu-item-active-bg,
      color-mix(in srgb, var(--_accent) 18%, transparent)
    );
  }

  .side-item[aria-checked='true'] .option-check,
  .side-item[aria-checked='mixed'] .option-check {
    background: var(--_accent);
    border-color: var(--_accent);
  }

  .side-item[aria-checked='true'] .option-check::after {
    content: '✓';
  }

  .side-item[aria-checked='mixed'] .option-check::after {
    content: '–';
  }

  .side-twisty {
    display: inline-block;
    flex: none;
    width: 0.875rem;
    text-align: center;
  }

  [aria-expanded='false'] > .side-twisty::before {
    content: '▸';
  }

  [aria-expanded='true'] > .side-twisty::before {
    content: '▾';
  }

  :host(:dir(rtl)) [aria-expanded='false'] > .side-twisty::before {
    content: '◂';
  }

  .side-grip {
    flex: none;
    width: 1.25rem;
    text-align: center;
    cursor: grab;
    touch-action: none;
    opacity: 0.6;
  }

  .side-grip::before {
    content: '⠿';
  }

  .side-tree.dragging,
  .side-tree.dragging .side-item,
  .side-tree.dragging .side-grip {
    cursor: grabbing;
  }

  .side-drop {
    position: absolute;
    inset-inline: 0;
    z-index: 1;
    height: 2px;
    background: var(--ae-grid-drop-indicator-color, var(--_accent));
    pointer-events: none;
  }

  .side-zones {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
    max-height: 55%;
    overflow-y: auto;
  }

  .side-zone {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.375rem;
    border: 1px dashed var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 4px;
  }

  .side-zone-title {
    font-weight: 600;
  }

  .side-zone-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .side-chip {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    min-width: 0;
  }

  .side-chip .side-aggregate {
    flex: 0 1 7rem;
    width: auto;
  }

  .side-icon {
    flex: none;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
  }

  .side-up::before {
    content: '↑';
  }

  .side-down::before {
    content: '↓';
  }

  .side-remove::before {
    content: '×';
  }

  .side-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .side-sections {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    border: 1px solid var(--ae-grid-input-border-color, var(--ae-border-secondary, GrayText));
    border-radius: 4px;
  }

  .side-section[hidden] {
    display: none;
  }

  .side-section + .side-section {
    border-top: 1px solid var(--ae-grid-row-border-color, var(--_border));
  }

  .side-section-head {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    box-sizing: border-box;
    width: 100%;
    height: 28px;
    padding: 0 0.375rem;
    font: inherit;
    color: inherit;
    text-align: start;
    background: transparent;
    border: 0;
    cursor: pointer;
  }

  .side-section-head:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }

  .side-filter-mark {
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
  }

  .side-section.filtered .side-filter-mark {
    background: var(--ae-grid-filter-indicator-color, var(--_accent));
  }

  .side-section.filtered .option-label {
    font-weight: 600;
  }

  .side-section-body {
    padding: 0.375rem;
  }

  /* The section heading already names the column. */
  .side-section-body .popup-title {
    display: none;
  }

  .side-section-body .filter-panel {
    width: auto;
    min-width: 0;
  }

  /* ---- calculated columns */

  .cell[data-formula-error] {
    color: var(--ae-grid-formula-error-color, var(--_error-fg));
  }

  @media (forced-colors: active) {
    .side-tab[aria-selected='true'] {
      border-color: Highlight;
    }

    .side-item[aria-checked='true'] .option-check,
    .side-item[aria-checked='mixed'] .option-check {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
      border-color: Highlight;
    }

    .side-tree:focus .side-item.active {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
    }

    .side-drop,
    .side-section.filtered .side-filter-mark {
      forced-color-adjust: none;
      background: Highlight;
    }

    .side-zone {
      border-color: CanvasText;
    }
  }

  @media (forced-colors: active) {
    .chrome-bar,
    .chrome-side {
      border-color: CanvasText;
    }

    .adv-group {
      border-color: CanvasText;
    }
  }

  /* ---------------------------------------------------------------- pagination */

  /*
   * The pager is the foot: a cell of a chrome row of its own after the rows (so Tab reaches it
   * after them), across the whole width at the bottom of the grid. From the top: the advanced
   * filter bar, then the rows with the side bar beside them, then the status bar, then the
   * pager, then the charts that are docked below. The wrapper gives up the pager's height like
   * it gives up the bar's (see .base for the whole arrangement).
   */

  .chrome-foot {
    position: absolute;
    box-sizing: border-box;
    inset-block-end: var(--_chart-below, 0px);
    inset-inline: 0;
    height: var(--_foot, 0px);
    pointer-events: auto;
    overflow: hidden;
    container-type: inline-size;
    color: var(--ae-grid-pager-fg, var(--ae-grid-chrome-fg, var(--ae-grid-header-fg, var(--_fg))));
    background: var(
      --ae-grid-pager-bg,
      var(
        --ae-grid-chrome-bg,
        var(--ae-grid-header-bg, var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas)))
      )
    );
    border-top: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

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

  @media (forced-colors: active) {
    .chrome-foot {
      border-color: CanvasText;
    }

    .pager-button {
      border-color: ButtonText;
    }

    .pager-button[aria-disabled='true'] {
      opacity: 1;
      color: GrayText;
      border-color: GrayText;
    }

    .pager-size:focus-visible,
    .pager-page:focus-visible,
    .pager-button:focus-visible {
      outline-color: Highlight;
    }
  }

  /* ---------------------------------------------------------------- end pagination */

  /* ---------------------------------------------------------------- quick slice: rows between grids */

  /* While the rows are bound for another place, the grid's own drop line is not shown. */
  .base[data-row-transfer] > .viewport .row-drop-indicator {
    display: none;
  }

  .base[data-row-drop-target] {
    outline: 2px solid var(--ae-grid-drop-indicator-color, var(--_accent));
    outline-offset: -2px;
  }

  .base[data-row-drop-target] > .viewport .row-drop-indicator {
    display: block;
  }

  .row-drag-ghost {
    position: fixed;
    inset: auto;
    z-index: 10;
    margin: 0;
    padding: 0.125rem 0.5rem;
    font: inherit;
    font-size: 0.875em;
    white-space: nowrap;
    color: var(--ae-grid-popup-fg, var(--_fg));
    background: var(--ae-grid-popup-bg, var(--_bg));
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-radius: 4px;
    opacity: 0.6;
    pointer-events: none;
  }

  .row-drag-ghost[data-accepted] {
    opacity: 1;
    border-color: var(--ae-grid-drop-indicator-color, var(--_accent));
  }

  @media (forced-colors: active) {
    .base[data-row-drop-target] {
      outline-color: Highlight;
    }

    .row-drag-ghost {
      border-color: CanvasText;
    }
  }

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

  /* ---- end cell spanning slice ---- */

  /* ---- Components slice: the places a page-registered component fills. Structural only: what
     a component draws is its own; these keep it inside the place. */

  /* Header content instead of the header text (the label stays in the cell for the renderer). */
  .header-custom {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
  }

  .header-cell[data-header-custom] > .header-label {
    display: none;
  }

  /* An editor of the page: it fills the editor box; the layer's own input stays as the thing
     the layer focuses and is out of sight. */
  .editor-custom {
    flex: 1 1 auto;
    min-width: 0;
    align-self: stretch;
    display: flex;
    align-items: center;
    outline: none;
  }

  .editor.custom > .editor-input {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .filter-custom-body {
    outline: none;
  }

  .side-custom {
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
    padding: 0.5rem;
    outline: none;
  }

  /* Custom status items: a row of one cell on each side of the bar's own numbers. */
  .status-custom,
  .status-custom-cell,
  .status-custom-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 1rem;
    min-width: 0;
  }

  .status-custom.at-start {
    order: -1;
  }

  .status-custom.at-end {
    order: 1;
    margin-inline-start: auto;
  }

  .menu-custom {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* A custom overlay takes the place of the loading or the empty state. */
  .overlay-custom {
    position: absolute;
    inset: calc(var(--_hh) + var(--_bt, 0px)) 0 var(--_bb, 0px) 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    pointer-events: none;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }

  .overlay-custom.loading {
    z-index: 4;
    background: var(--ae-grid-loading-bg, color-mix(in srgb, var(--_bg) 70%, transparent));
  }

  .overlay-custom-content {
    pointer-events: auto;
  }

  .base.has-status-bar > .overlay-custom {
    bottom: var(--_sbh, var(--ae-grid-status-bar-height, 2rem));
  }

  .base[data-custom-overlay='loading'] > .overlay.loading,
  .base[data-custom-overlay='empty'] > .overlay.empty {
    display: none;
  }
`;
