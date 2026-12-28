/**
 * Styles of the side bar and its Columns and Filters panels.
 * Registered by: side-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at860 = css`
  /* ---- side bar */

  .side-bar {
    display: flex;
    flex-direction: row-reverse;
    box-sizing: border-box;
    height: 100%;
    font-size: var(--ae-grid-font-size, 0.875rem);
  }
`;

const at880 = css`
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
`;

const at900 = css`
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
`;

const at920 = css`
  .tool-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    box-sizing: border-box;
    height: 100%;
    padding: 0.5rem;
    overflow: hidden;
  }
`;

const at940 = css`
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
`;

const at960 = css`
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
`;

const at980 = css`
  .side-section-body {
    padding: 0.375rem;
  }
`;

export const sideBarStyles: readonly StyleSegment[] = [
  [860, at860],
  [880, at880],
  [900, at900],
  [920, at920],
  [940, at940],
  [960, at960],
  [980, at980],
];
