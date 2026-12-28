/**
 * Styles of server-side rows: error rows and retry.
 * Registered by: remote.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at400 = css`
  .cell.remote-error-cell {
    display: flex;
    overflow: visible;
    padding: 0;
    background: var(--_row-bg);
  }

  /* The message stays in view while the row scrolls sideways. */
  .remote-error {
    position: sticky;
    inset-inline-start: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    box-sizing: border-box;
    max-width: 100%;
    height: 100%;
    padding: 0 var(--ae-grid-cell-padding-x, 0.75rem);
    color: var(--ae-grid-row-error-fg, var(--_error-fg));
  }

  .remote-error-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .retry-button {
    flex: none;
    padding: 0 0.5rem;
    line-height: 1.5;
    color: var(--_fg);
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
    cursor: pointer;
  }

  .retry-button:hover {
    border-color: var(--_accent);
  }
`;

export const remoteStyles: readonly StyleSegment[] = [[400, at400]];
