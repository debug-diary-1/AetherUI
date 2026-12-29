import { css } from 'lit';

/** The panel beside an item. Its place is set from the item's, as `inset`, when it opens. */
export const flyoutStyles = css`
  .flyout {
    position: fixed;
    box-sizing: border-box;
    width: var(--ae-sidenav-flyout-width, 15rem);
    max-width: calc(100vw - 1rem);
    max-height: calc(100dvh - 1rem);
    margin: 0 var(--ae-sidenav-flyout-gap, 0.25rem);
    padding: var(--ae-sidenav-flyout-padding, 0.5rem 0);
    overflow: hidden auto;
    border: var(--ae-sidenav-flyout-border, 1px solid currentColor);
    border-radius: var(--ae-sidenav-flyout-border-radius, 0);
    background: var(--ae-sidenav-flyout-bg, var(--ae-sidenav-bg, Canvas));
    box-shadow: var(--ae-sidenav-flyout-shadow, none);
    color: inherit;
  }

  .flyout-heading {
    padding: 0.25rem var(--ae-sidenav-item-padding, 1.5rem) 0.5rem;
    overflow: hidden;
    color: var(--ae-sidenav-group-color, inherit);
    font-size: 0.75rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* With icons only the button that opens a panel has no room beside the icon. */
  .compact .toggle {
    position: absolute;
    width: 1px;
    height: 1px;
    min-width: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
`;
