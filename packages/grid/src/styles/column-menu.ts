/**
 * Styles of header menu buttons, filter indicators, filter panels and the column chooser.
 * Registered by: column-menu.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at300 = css`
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
`;

const at330 = css`
  .filter-input {
    height: 100%;
  }
`;

const at350 = css`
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
`;

const at420 = css`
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
`;

export const columnMenuStyles: readonly StyleSegment[] = [
  [300, at300],
  [330, at330],
  [350, at350],
  [420, at420],
];
