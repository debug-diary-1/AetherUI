/**
 * Styles of the box every menu, panel and editor list opens in.
 * Registered by: advanced-filter, column-menu, components, context-find-notes, editing, pagination, ranges, remote, row-features, row-transfer, side-bar, status-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at360 = css`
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
`;

const at400 = css`
  .popup [hidden] {
    display: none;
  }
`;

export const popupStyles: readonly StyleSegment[] = [
  [360, at360],
  [400, at400],
];
