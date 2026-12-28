/**
 * Styles of cell notes: the marker in a cell and the note shown beside it.
 * Registered by: column-menu, context-find-notes, formulas, row-features, sheet, spans.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at700 = css`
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

const at720 = css`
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

export const noteMarksStyles: readonly StyleSegment[] = [
  [700, at700],
  [720, at720],
];
