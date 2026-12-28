/**
 * Styles of find in grid, cell notes and the export notice.
 * Registered by: context-find-notes.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at650 = css`
  /* Find: matching text inside cells, and the bar. */
  .find-match {
    padding: 0;
    color: var(--ae-grid-find-match-fg, MarkText);
    background: var(--ae-grid-find-match-bg, Mark);
    border-radius: 2px;
  }
`;

const at670 = css`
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
`;

const at690 = css`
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
`;

const at710 = css`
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
`;

export const findNotesStyles: readonly StyleSegment[] = [
  [650, at650],
  [670, at670],
  [690, at690],
  [710, at710],
];
