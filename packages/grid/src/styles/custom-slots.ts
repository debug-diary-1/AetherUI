/**
 * Styles of page-registered editors, filters, panels and menu items.
 * Registered by: column-menu, context-find-notes, editing, side-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at1050 = css`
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
`;

const at1070 = css`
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

const at1100 = css`
  .menu-custom {
    flex: 1 1 auto;
    min-width: 0;
  }
`;

export const customSlotsStyles: readonly StyleSegment[] = [
  [1050, at1050],
  [1070, at1070],
  [1100, at1100],
];
