/**
 * Styles of inputs and selects inside popups and bars.
 * Registered by: advanced-filter, column-menu, context-find-notes, editing, pagination, remote, side-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at320 = css`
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
`;

const at340 = css`
  .popup-input {
    height: 1.875rem;
  }

  .filter-input:focus,
  .popup-input:focus,
  .popup-button:focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--ae-border-focus, var(--_accent)));
    outline-offset: -1px;
  }
`;

const at800 = css`
  .popup-input[aria-invalid='true'] {
    border-color: var(--ae-grid-editor-invalid-color, var(--_error-fg));
    border-style: dashed;
  }
`;

const at820 = css`
  .adv-group-head .popup-input {
    width: auto;
    min-width: 10rem;
  }
`;

const at840 = css`
  .adv-condition .popup-input {
    flex: 1 1 6rem;
  }
`;

const at930 = css`
  .tool-panel > .popup-input,
  .side-actions,
  .tool-panel > .popup-note {
    flex: none;
  }
`;

export const popupInputStyles: readonly StyleSegment[] = [
  [320, at320],
  [340, at340],
  [800, at800],
  [820, at820],
  [840, at840],
  [930, at930],
];
