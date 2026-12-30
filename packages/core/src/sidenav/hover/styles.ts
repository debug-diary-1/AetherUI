import { css } from 'lit';

export const hoverStyles = css`
  /* The name of an item beside it. A screen reader has the name from the item itself. */
  .tip {
    position: fixed;
    box-sizing: border-box;
    max-width: min(20rem, calc(100vw - 1rem));
    margin: 0 var(--ae-sidenav-flyout-gap, 0.25rem);
    padding: 0.25rem 0.5rem;
    overflow: hidden;
    border: 0;
    border-radius: var(--ae-sidenav-tip-border-radius, 0.25rem);
    background: var(--ae-sidenav-tip-bg, CanvasText);
    color: var(--ae-sidenav-tip-color, Canvas);
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
   * Names over the page: the element keeps the width of the icons, so the page does not move,
   * and the menu lies over what is beside it.
   */
  :host([peek]) {
    position: relative;
    min-inline-size: var(--ae-sidenav-width-collapsed, 4.5rem);
  }

  :host([peek]) .base {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: var(--ae-sidenav-peek-z-index, 10);
    background: var(--ae-sidenav-bg, Canvas);
    box-shadow: var(--ae-sidenav-shadow, none);
  }

  :host([peek][side='end']) .base {
    inset-inline: auto 0;
  }
`;
