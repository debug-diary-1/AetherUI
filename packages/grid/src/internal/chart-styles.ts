/**
 * Charts slice: the rules of the chart panels. They are adopted by a grid's shadow root when
 * its first chart is shown (`chart-view.ts`), so a grid without charts does not carry them.
 * Structure plus token-driven defaults, like `styles.ts`: every colour resolves through
 * `--ae-grid-chart-*`, then the grid's own colours. The series colours are one set for light and
 * dark: each has a contrast of at least 3.7:1 against white and against a dark surface.
 */
export const chartCss = `
  /* Where the docks are, and what the rows give up for them, is in styles.ts (.base): the
     arrangement of everything around the rows is in one place. */

  .chrome {
    --_chart-bg: var(--ae-grid-chart-bg, var(--_bg));
    --_chart-fg: var(--ae-grid-chart-fg, var(--_fg));
    --_chart-axis: var(
      --ae-grid-chart-axis-color,
      color-mix(in srgb, var(--_chart-fg) 72%, var(--_chart-bg))
    );
    --_chart-grid: var(
      --ae-grid-chart-grid-color,
      color-mix(in srgb, var(--_chart-fg) 14%, var(--_chart-bg))
    );
    --_cc1: var(--ae-grid-chart-color-1, #2a78d6);
    --_cc2: var(--ae-grid-chart-color-2, #2f8f2f);
    --_cc3: var(--ae-grid-chart-color-3, #7d5fe0);
    --_cc4: var(--ae-grid-chart-color-4, #d95f0e);
    --_cc5: var(--ae-grid-chart-color-5, #c0489a);
    --_cc6: var(--ae-grid-chart-color-6, #9a7b00);
    --_cc7: var(--ae-grid-chart-color-7, #0a8f7f);
    --_cc8: var(--ae-grid-chart-color-8, #d64550);
  }

  .chrome-charts-below,
  .chrome-charts-side {
    position: absolute;
    box-sizing: border-box;
    pointer-events: auto;
    color: var(--_chart-fg);
    background: var(--_chart-bg);
  }

  .chrome-charts-below {
    inset-block-end: 0;
    inset-inline: 0;
    height: var(--_chart-below, 0px);
    border-block-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-charts-side {
    inset-inline-end: var(--_side-end, 0px);
    width: var(--_chart-side, 0px);
    border-inline-start: 1px solid var(--ae-grid-header-border-color, var(--_border));
  }

  .chrome-charts-float {
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    width: 0;
    height: 0;
    pointer-events: auto;
  }

  /* Charts stand side by side where each has its smallest width and under one another where
     they do not: the dock wraps and scrolls down, and has nothing to scroll across, however
     narrow the grid and however many charts. */
  .chart-dock {
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .chart-dock[data-placement='side'] {
    flex-direction: column;
    flex-wrap: nowrap;
  }

  .chart {
    container: ae-grid-chart / inline-size;
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    box-sizing: border-box;
    min-width: min(16rem, 100%);
    min-height: 12rem;
    padding: 0.375rem 0.5rem;
    overflow: hidden;
    font-size: var(--ae-grid-chart-font-size, 0.8125rem);
    color: var(--_chart-fg);
    background: var(--_chart-bg);
  }

  /* A line between neighbours, across and down, whichever way the charts wrapped: every chart
     has one at its start and at its top, and those at the edge of the dock lie outside it. */
  .chart-dock > .chart {
    margin-block-start: -1px;
    margin-inline-start: -1px;
    border-block-start: 1px solid var(--_border);
    border-inline-start: 1px solid var(--_border);
  }

  /* Under the rows a chart is as high as the dock, also when it stands in a second row. */
  .chart-dock[data-placement='below'] > .chart {
    height: calc(100% + 1px);
  }

  .chart-dialog {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    width: min(44rem, 92vw);
    height: min(30rem, 86vh);
    min-width: 18rem;
    min-height: 14rem;
    margin: 0;
    padding: 0;
    /* A panel made too small for what stands around its plot scrolls down to the rest. */
    overflow-x: hidden;
    overflow-y: auto;
    color: var(--_chart-fg);
    background: var(--_chart-bg);
    border: 1px solid var(--_border);
    border-radius: 0.5rem;
    box-shadow: 0 0.5rem 2rem color-mix(in srgb, CanvasText 28%, transparent);
    resize: both;
  }

  .chart-dialog:not(:popover-open):not(.no-popover) {
    display: none;
  }

  .chart-dialog > .chart {
    width: 100%;
    height: 100%;
  }

  .chart-dialog .chart-header {
    cursor: move;
  }

  .chart-header {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
  }

  .chart-title {
    flex: 1 1 8rem;
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chart-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    align-items: center;
  }

  .chart-tools button,
  .chart-tools select,
  .chart-settings input,
  .chart-settings select,
  .chart-filter button,
  .chart-legend button,
  .chart-legend-toggle {
    box-sizing: border-box;
    min-height: 1.625rem;
    margin: 0;
    padding: 0.125rem 0.375rem;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
  }

  .chart-tools button,
  .chart-filter button,
  .chart-legend button,
  .chart-legend-toggle {
    cursor: pointer;
  }

  /* Cross-filtering: what the grid is filtered to through the chart, and the way back. */
  .chart-filter {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
    padding-block-start: 0.25rem;
    font-size: 0.75rem;
  }

  .chart-filter[hidden] {
    display: none;
  }

  .chart-crossing .chart-mark,
  .chart-crossing .chart-series {
    cursor: pointer;
  }

  .chart-selection {
    pointer-events: none;
  }

  .chart-tools button[aria-pressed='true'],
  .chart-tools button[aria-expanded='true'] {
    background: color-mix(in srgb, var(--_accent) 16%, transparent);
    border-color: var(--_accent);
  }

  .chart :is(button, select, input, [tabindex]):focus-visible {
    outline: 2px solid var(--ae-grid-focus-ring-color, var(--_accent));
    outline-offset: 1px;
  }

  .chart-settings {
    display: grid;
    flex: none;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.375rem 0.75rem;
    max-height: 45%;
    padding: 0.375rem 0;
    overflow: auto;
    border-block-end: 1px solid var(--_border);
  }

  .chart-settings label {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .chart-settings label.chart-check {
    flex-direction: row;
    align-items: center;
    gap: 0.375rem;
  }

  .chart-settings fieldset {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    min-width: 0;
    max-height: 5.5rem;
    margin: 0;
    padding: 0.25rem 0.5rem;
    overflow: auto;
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
  }

  .chart-settings input[type='checkbox'] {
    min-height: 0;
    margin: 0;
  }

  .chart-plot {
    position: relative;
    flex: 1 1 0;
    min-height: 6rem;
    overflow: hidden;
    border-radius: 0.25rem;
  }

  .chart-plot:focus-visible {
    outline-offset: -2px;
  }

  .chart-svg {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
    font-family: inherit;
    forced-color-adjust: none;
  }

  .chart-svg text {
    font-variant-numeric: tabular-nums;
  }

  .chart-cursor {
    fill: none;
    stroke: var(--_chart-fg);
    stroke-width: 2;
    pointer-events: none;
  }

  .chart-tooltip {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    max-width: 16rem;
    padding: 0.25rem 0.5rem;
    overflow: hidden;
    line-height: 1.35;
    white-space: pre-line;
    pointer-events: none;
    color: var(--_chart-bg);
    background: var(--_chart-fg);
    border-radius: 0.25rem;
  }

  .chart-tooltip[hidden],
  .chart [hidden] {
    display: none;
  }

  /* The legend gives way before the plot does: it keeps two rows and scrolls the rest. */
  .chart-legend {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-content: flex-start;
    justify-content: center;
    min-height: 1.75rem;
    max-height: max(4.5rem, 34%);
    padding-block-start: 0.25rem;
    overflow: auto;
  }

  /* Every entry is in sight where the plot can spare the room (decided where it is drawn). */
  .chart-legend-all {
    max-height: none;
  }

  /* All of the legend in the room of the plot, on request. */
  .chart-legend-open > .chart-plot {
    display: none;
  }

  .chart-legend-open > .chart-legend {
    flex: 1 1 auto;
    max-height: none;
  }

  .chart-legend-toggle {
    flex: none;
    align-self: center;
    min-height: 1.5rem;
    margin-block-start: 0.125rem;
    padding-block: 0;
    font-size: 0.75rem;
  }

  .chart-legend-toggle[hidden] {
    display: none;
  }

  .chart-legend[data-more] {
    mask-image: linear-gradient(to bottom, #000 calc(100% - 0.875rem), transparent);
  }

  .chart-legend-item {
    display: inline-flex;
    gap: 0.25rem;
    align-items: center;
    max-width: 14rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chart-legend button[aria-pressed='false'] {
    text-decoration: line-through;
    opacity: 0.6;
  }

  .chart-legend svg {
    flex: none;
    forced-color-adjust: none;
  }

  .chart-note {
    flex: none;
    padding-block-start: 0.25rem;
    font-size: 0.75rem;
    color: var(--_chart-axis);
  }

  .chart-hint {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .chart-table-wrap {
    flex: 0 1 auto;
    max-height: 45%;
    margin-block-start: 0.25rem;
    overflow: auto;
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
  }

  .chart-table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  .chart-table caption {
    padding: 0.125rem 0.375rem;
    font-weight: 600;
    text-align: start;
  }

  .chart-table th,
  .chart-table td {
    padding: 0.125rem 0.375rem;
    text-align: end;
    white-space: nowrap;
    border-block-end: 1px solid var(--_chart-grid);
  }

  .chart-table th:first-child {
    text-align: start;
  }

  .chart-table thead th {
    position: sticky;
    inset-block-start: 0;
    background: var(--_chart-bg);
  }

  /* A table of more rows than are shown at once: which rows these are, and the way to the others. */
  .chart-table-pages {
    position: sticky;
    inset-block-end: 0;
    inset-inline-start: 0;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.1875rem 0.375rem;
    background: var(--_chart-bg);
    border-block-start: 1px solid var(--_border);
  }

  .chart-table-pages button {
    box-sizing: border-box;
    min-height: 1.625rem;
    margin: 0;
    padding: 0.125rem 0.5rem;
    font: inherit;
    color: inherit;
    cursor: pointer;
    background: transparent;
    border: 1px solid var(--_border);
    border-radius: 0.25rem;
  }

  .chart-table-pages button[aria-disabled='true'] {
    cursor: default;
    opacity: 0.55;
  }

  @media (pointer: coarse) {
    .chart-tools button,
    .chart-tools select,
    .chart-table-pages button,
    .chart-filter button,
    .chart-legend button,
    .chart-legend-toggle {
      min-height: 2.25rem;
      padding-inline: 0.625rem;
    }
  }

  /* A narrow panel (a phone, a chart beside the rows): entries as small as a pointer target may
     be, packed from the start, so that ten series are in sight without scrolling. */
  @container ae-grid-chart (max-width: 30rem) {
    .chart-legend {
      gap: 0.1875rem 0.25rem;
      justify-content: flex-start;
      font-size: 0.75rem;
    }

    .chart-legend button {
      min-height: 1.5rem;
      padding: 0 0.3125rem;
    }

    .chart-legend-item {
      max-width: 100%;
    }
  }

  @media (forced-colors: active) {
    .chrome {
      --_chart-bg: Canvas;
      --_chart-fg: CanvasText;
      --_chart-axis: CanvasText;
      --_chart-grid: GrayText;
    }

    .chart-dialog,
    .chart-tools button,
    .chart-tools select,
    .chart-legend button,
    .chart-legend-toggle {
      border-color: CanvasText;
    }

    .chart-tools button[aria-pressed='true'],
    .chart-tools button[aria-expanded='true'] {
      forced-color-adjust: none;
      color: HighlightText;
      background: Highlight;
      border-color: Highlight;
    }

    .chart-tooltip {
      color: CanvasText;
      background: Canvas;
      border: 1px solid CanvasText;
    }
  }
`;

const adopted = new WeakSet<ShadowRoot>();
let sheet: CSSStyleSheet | null = null;

/** Add the chart rules to a grid's shadow root, once. */
export function adoptChartStyles(root: ShadowRoot): void {
  if (adopted.has(root)) return;
  adopted.add(root);
  try {
    sheet ??= new CSSStyleSheet();
    if (sheet.cssRules.length === 0) sheet.replaceSync(chartCss);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  } catch {
    // No constructable style sheets: a style element in the shadow root does the same.
    const style = document.createElement('style');
    style.textContent = chartCss;
    root.appendChild(style);
  }
}
