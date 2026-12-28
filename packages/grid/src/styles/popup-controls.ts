/**
 * Styles of controls inside popups: check lists, buttons, filter conditions.
 * Registered by: advanced-filter, column-menu, context-find-notes, editing, side-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at170 = css`
  .editor.invalid {
    outline-color: var(--ae-grid-editor-invalid-color, var(--ae-color-error, #d92d20));
  }
`;

const at390 = css`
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
`;

const at410 = css`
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
`;

const at790 = css`
  .adv-bar .popup-button {
    flex: none;
    white-space: nowrap;
  }

  .popup-button:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const at950 = css`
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
`;

const at970 = css`
  .side-section.filtered .option-label {
    font-weight: 600;
  }
`;

const at990 = css`
  /* The section heading already names the column. */
  .side-section-body .popup-title {
    display: none;
  }

  .side-section-body .filter-panel {
    width: auto;
    min-width: 0;
  }
`;

const at1010 = css`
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
`;

export const popupControlsStyles: readonly StyleSegment[] = [
  [170, at170],
  [390, at390],
  [410, at410],
  [790, at790],
  [950, at950],
  [970, at970],
  [990, at990],
  [1010, at1010],
];
