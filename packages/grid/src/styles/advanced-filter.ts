/**
 * Styles of the advanced filter bar and builder.
 * Registered by: advanced-filter.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at760 = css`
  /*
   * One line where there is room for the field (14rem), the summary (10rem) and the buttons.
   * In a narrower grid the parts wrap: the field takes the first line, the summary and the
   * buttons the next. The height is the bar's own, never the cell's: the cell follows it
   * (fitBar in internal/advanced-filter.ts), and one line is 2.5rem with the cell's border.
   */
  .adv-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    box-sizing: border-box;
    min-height: calc(2.5rem - 1px);
    padding: 0.25rem 0.5rem;
  }

  .adv-expression {
    flex: 1 1 14rem;
    /* Never wider than the bar, whatever the basis. */
    max-width: 100%;
    font-family: var(--ae-grid-expression-font-family, ui-monospace, monospace);
  }

  .adv-summary {
    flex: 1 1 10rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(
      --ae-grid-overlay-fg,
      var(--ae-text-secondary, color-mix(in srgb, CanvasText 70%, Canvas))
    );
  }
`;

const at780 = css`
  @container (max-width: 34rem) {
    .adv-expression {
      flex-basis: 100%;
    }

    .adv-summary {
      display: -webkit-box;
      flex-basis: 6rem;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      white-space: normal;
      overflow-wrap: anywhere;
      line-height: 1.25;
    }
  }

  .adv-summary.adv-bar-error,
  .adv-error {
    color: var(--ae-grid-editor-invalid-color, var(--_error-fg));
  }
`;

const at810 = css`
  .adv-builder {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    box-sizing: border-box;
    width: 40rem;
    max-width: 100%;
    padding: 0.375rem;
  }

  .adv-group {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.375rem;
    border: 1px solid var(--ae-grid-popup-border-color, var(--_border));
    border-inline-start: 3px solid var(--_accent);
    border-radius: 4px;
  }

  .adv-group-head,
  .adv-group-actions,
  .adv-condition {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }
`;

const at830 = css`
  .adv-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
`;

const at850 = css`
  .adv-custom {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .adv-remove {
    flex: none;
    width: 1.875rem;
    height: 1.875rem;
    padding: 0;
  }

  .adv-remove::before {
    content: '×';
  }

  .adv-error:empty {
    display: none;
  }
`;

export const advancedFilterStyles: readonly StyleSegment[] = [
  [760, at760],
  [780, at780],
  [810, at810],
  [830, at830],
  [850, at850],
];
