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
    /* Pivot slice: header rows above this one take --_hl of the header's height. */
    height: calc(100% - var(--_hl, 0px));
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
    display: flex;
    overflow: visible;
    padding: 0;
    background: inherit;
  }

  /* Holders of the aggregates of pinned columns: no width of their own, stuck to their edge. */
  .group-pin {
    position: sticky;
    z-index: 1;
    flex: none;
    width: 0;
    height: 100%;
    background: inherit;
  }

  .group-pin-start {
    inset-inline-start: 0;
  }

  .group-pin-end {
    inset-inline-end: 0;
    margin-inline-start: auto;
  }

  .group-pin .group-value {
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

  /* ---- pivot slice: header rows above the column headers, one per pivot column ---- */

  .cell.header-group-cell {
    display: flex;
    align-items: center;
    line-height: normal;
    user-select: none;
    /* Not a scroll container, so the label can stick to the viewport's edge inside the cell. */
    overflow: clip;
    border-inline-end: 1px solid
      var(--ae-grid-header-group-border-color, var(--ae-grid-header-border-color, var(--_border)));
  }

  .header-group-label {
    position: sticky;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* ---- end pivot slice ---- */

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

  .base.has-status-bar > .overlay {
    bottom: var(--ae-grid-status-bar-height, 2rem);
  }

  .status-bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    box-sizing: border-box;
    height: var(--ae-grid-status-bar-height, 2rem);
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    overflow: hidden;
    border-top: 1px solid var(--ae-grid-status-bar-border-color, var(--_border));
    background: var(--ae-grid-status-bar-bg, var(--_bg));
    color: var(--ae-grid-status-bar-fg, var(--_fg));
    font-size: var(--ae-grid-status-bar-font-size, 0.8125rem);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .status-counts,
  .status-range {
    display: flex;
    gap: 1rem;
    min-width: 0;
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
    color: var(--ae-grid-editor-message-fg, var(--ae-text-inverse, Canvas));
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
    border-color: var(--ae-color-danger, #c62828);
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

  /* Aggregates slice: a submenu opens under its item, indented. */
  .menu-arrow {
    margin-inline-start: auto;
    padding-inline-start: 0.75rem;
  }

  .menu-arrow::before {
    content: '▸';
  }

  .menu-item[aria-expanded='true'] .menu-arrow::before {
    content: '▾';
  }

  .menu-submenu {
    margin-inline-start: 1rem;
    border-inline-start: 1px solid var(--ae-grid-popup-border-color, var(--_border));
  }

  .menu-submenu[hidden] {
    display: none;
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
  .filter-values {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .popup [hidden] {
    display: none;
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

  /* The cell keeps its box; a bar stands where its text will be. */
  .row.loading-row .cell:not(.check-cell)::after {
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
    background: inherit;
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
    color: var(--ae-grid-row-error-fg, var(--ae-text-danger, var(--_fg)));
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

  /* The detail hangs out of the toggle cell, so that cell must not clip. */
  .cell[data-column-id='ae-grid:detail'] {
    overflow: visible;
  }

  /* A row with an open detail is taller than its cells. */
  .row.detail-open > .cell {
    height: var(--_rh);
  }

  .detail-toggle {
    position: relative;
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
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
    border-block-end: 2px solid currentColor;
    border-inline-end: 2px solid currentColor;
    transform: translate(-65%, -50%) rotate(-45deg);
  }

  .detail-toggle:dir(rtl)::before {
    transform: translate(-35%, -50%) rotate(135deg);
  }

  .detail-toggle[aria-expanded='true']::before,
  .detail-toggle[aria-expanded='true']:dir(rtl)::before {
    transform: translate(-50%, -70%) rotate(45deg);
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

    .row.loading-row .cell:not(.check-cell)::after {
      forced-color-adjust: none;
      background: GrayText;
    }
  }
`;
