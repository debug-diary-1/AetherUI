/**
 * Styles of the frame around the rows: bars above, beside and below.
 * Registered by: advanced-filter, pagination, remote, side-bar, status-bar.
 * Each piece keeps its place in the grid's stylesheet: see internal/style-registry.ts.
 */
import { css } from 'lit';
import type { StyleSegment } from '../internal/style-registry.js';

const at730 = css`
  /* ---------------------------------------------------------------- end context menu, find and notes slice */

  /* ---------------------------------------------------------------- advanced filter and side bar slice */

  /* The chrome is a row beside the root wrapper (see internal/chrome.ts and .base above). */

  .chrome {
    position: absolute;
    inset: 0;
    z-index: 6;
    pointer-events: none;
  }

  .chrome[hidden],
  .chrome > [hidden] {
    display: none;
  }

  .chrome-bar,
  .chrome-side {
    position: absolute;
    box-sizing: border-box;
    pointer-events: auto;
    color: var(--ae-grid-chrome-fg, var(--ae-grid-header-fg, var(--_fg)));
    background: var(
      --ae-grid-chrome-bg,
      var(--ae-grid-header-bg, var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas)))
    );
  }

  .chrome-bar {
    inset-block-start: 0;
    inset-inline: 0;
    height: var(--_bar, 0px);
    border-bottom: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }
`;

const at750 = css`
  .chrome-side {
    inset-inline-end: 0;
    width: var(--_side-end, 0px);
    border-inline-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-side.at-start {
    inset-inline: 0 auto;
    width: var(--_side-start, 0px);
    border-inline-start: 0;
    border-inline-end: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-side-ruler {
    position: absolute;
    inset-block-start: 0;
    inset-inline: 0;
    height: 0;
    pointer-events: none;
  }

  .chrome-dialogs {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    width: 0;
    height: 0;
    /* The chrome lets presses through to the grid; a dialog shown from here takes its own. */
    pointer-events: auto;
  }

  .chrome [hidden] {
    display: none;
  }
`;

const at770 = css`
  /*
   * Narrow (the parts do not fit on one line): the field has the first line, and the summary
   * wraps beside the buttons so that it is read whole; only past three lines it is cut, and
   * then its tooltip has all of it. Without container queries the summary stays one cut line.
   */
  .chrome-bar {
    container-type: inline-size;
  }
`;

const at870 = css`
  .side-bar.at-start {
    flex-direction: row;
  }
`;

const at890 = css`
  .side-bar.at-start .side-tab {
    border-inline-start: 0;
    border-inline-end: 3px solid transparent;
  }
`;

const at910 = css`
  .side-bar.at-start .side-panel {
    border-inline-end: 0;
    border-inline-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }
`;

const at1020 = css`
  @media (forced-colors: active) {
    .chrome-bar,
    .chrome-side {
      border-color: CanvasText;
    }

    .adv-group {
      border-color: CanvasText;
    }
  }

  /* ---------------------------------------------------------------- pagination */

  /*
   * The pager is the foot: a cell of a chrome row of its own after the rows (so Tab reaches it
   * after them), across the whole width at the bottom of the grid. From the top: the advanced
   * filter bar, then the rows with the side bar beside them, then the status bar, then the
   * pager, then the charts that are docked below. The wrapper gives up the pager's height like
   * it gives up the bar's (see .base for the whole arrangement).
   */

  .chrome-foot {
    position: absolute;
    box-sizing: border-box;
    inset-block-end: var(--_chart-below, 0px);
    inset-inline: 0;
    height: var(--_foot, 0px);
    pointer-events: auto;
    overflow: hidden;
    container-type: inline-size;
    color: var(--ae-grid-pager-fg, var(--ae-grid-chrome-fg, var(--ae-grid-header-fg, var(--_fg))));
    background: var(
      --ae-grid-pager-bg,
      var(
        --ae-grid-chrome-bg,
        var(--ae-grid-header-bg, var(--ae-bg-secondary, color-mix(in srgb, CanvasText 5%, Canvas)))
      )
    );
    border-top: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }
`;

const at1040 = css`
  @media (forced-colors: active) {
    .chrome-foot {
      border-color: CanvasText;
    }

    .pager-button {
      border-color: ButtonText;
    }

    .pager-button[aria-disabled='true'] {
      opacity: 1;
      color: GrayText;
      border-color: GrayText;
    }

    .pager-size:focus-visible,
    .pager-page:focus-visible,
    .pager-button:focus-visible {
      outline-color: Highlight;
    }
  }
`;

export const chromeStyles: readonly StyleSegment[] = [
  [730, at730],
  [750, at750],
  [770, at770],
  [870, at870],
  [890, at890],
  [910, at910],
  [1020, at1020],
  [1040, at1040],
];
