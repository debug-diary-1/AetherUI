/**
 * Styles of menus: items, icons, separators, submenus.
 * Registered by: column-menu, context-find-notes, row-features, row-transfer.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at340 = css`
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
`;

const at560 = css`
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
`;

export const menuStyles: readonly StyleSegment[] = [
  [340, at340],
  [560, at560],
];
