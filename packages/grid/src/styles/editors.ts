/**
 * Styles of cell editors: inputs, lists, chips, the calendar and the spinner.
 * Registered by: editing.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at170 = css`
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
`;

const at520 = css`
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
`;

const at1060 = css`
  .editor.custom > .editor-input {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    opacity: 0;
    pointer-events: none;
  }
`;

export const editorsStyles: readonly StyleSegment[] = [
  [170, at170],
  [520, at520],
  [1060, at1060],
];
