/**
 * Styles of page-registered editors, filters, panels and menu items.
 * Registered by: column-menu, context-find-notes, editing, side-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at160 = css`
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
`;

const at190 = css`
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
`;

const at570 = css`
  /* The grid's own calendar replaces the browser's. */
  .editor:has(.editor-picker-button) .editor-input::-webkit-calendar-picker-indicator {
    display: none;
  }
`;

const at1110 = css`
  /* The editor of a merged cell is one row tall, where the cell's text is. */
  .cell[data-span='rows'] > .editor {
    top: var(--_span-pad, 0px);
    bottom: auto;
    height: calc(var(--_rh) - 1px);
  }
`;

const at1150 = css`
  /* An editor of the page: it fills the editor box; the layer's own input stays as the thing
     the layer focuses and is out of sight. */
  .editor-custom {
    flex: 1 1 auto;
    min-width: 0;
    align-self: stretch;
    display: flex;
    align-items: center;
    outline: none;
  }

  .editor.custom > .editor-input {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .filter-custom-body {
    outline: none;
  }

  .side-custom {
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
    padding: 0.5rem;
    outline: none;
  }
`;

const at1180 = css`
  .menu-custom {
    flex: 1 1 auto;
    min-width: 0;
  }
`;

export const customSlotsStyles: readonly StyleSegment[] = [
  [160, at160],
  [190, at190],
  [570, at570],
  [1110, at1110],
  [1150, at1150],
  [1180, at1180],
];
