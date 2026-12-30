import { css } from 'lit';

/**
 * Side navigation styles.
 *
 * The width changes at once and is not animated: that would lay out the whole page again in
 * every frame. Only the panel over the page slides, with a transform.
 */
export const sidenavStyles = css`
  :host {
    display: block;
    box-sizing: border-box;
  }

  :host([hidden]) {
    display: none;
  }

  .base {
    display: flex;
    flex-direction: column;
    gap: var(--ae-sidenav-gap, 0);
    box-sizing: border-box;
    width: var(--ae-sidenav-width, 15rem);
    height: 100%;
    padding: var(--ae-sidenav-padding, 1rem 0);
    overflow: hidden auto;
    border-inline-end: var(--ae-sidenav-border, 1px solid currentColor);
    background: var(--ae-sidenav-bg, transparent);
  }

  .base.compact {
    width: var(--ae-sidenav-width-collapsed, 4.5rem);
  }

  .end {
    margin-top: auto;
  }

  /* At the other edge of the page: the line and the panel over the page change sides. */
  :host([side='end']) .base {
    border-inline-start: var(--ae-sidenav-border, 1px solid currentColor);
    border-inline-end: 0;
  }

  :host([side='end']) dialog {
    inset-inline: auto 0;
  }

  /* Lower items, through the same properties a page sets. */
  :host([density='compact']) {
    --ae-sidenav-item-height: var(--ae-sidenav-item-height-compact, 2.25rem);
    --ae-sidenav-subitem-height: var(--ae-sidenav-item-height-compact, 2.25rem);
    --ae-sidenav-item-padding: var(--ae-sidenav-item-padding-compact, 1rem);
    --ae-sidenav-item-gap: 0.75rem;
  }

  :host([density='compact']) .item {
    padding-block: 0.25rem;
  }

  /* Free of the edge. Not on a narrow window, where the menu is a panel over the page. */
  :host([variant='floating']:not([overlay])) {
    box-sizing: border-box;
    padding: var(--ae-sidenav-floating-inset, 0.5rem);
  }

  :host([variant='floating']:not([overlay])) .base {
    border: var(--ae-sidenav-border, 1px solid currentColor);
    border-radius: var(--ae-sidenav-floating-border-radius, 0.75rem);
    box-shadow: var(--ae-sidenav-shadow, none);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--ae-sidenav-gap, 0);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .group {
    margin-top: 1rem;
  }

  .heading {
    display: block;
    padding: 0.25rem var(--ae-sidenav-item-padding, 1.5rem);
    overflow: hidden;
    color: var(--ae-sidenav-group-color, inherit);
    font-size: 0.75rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--ae-sidenav-item-gap, 1rem);
    box-sizing: border-box;
    width: 100%;
    min-height: var(--ae-sidenav-item-height, 3rem);
    padding: 0.5rem var(--ae-sidenav-item-padding, 1.5rem);
    border: 0;
    border-radius: var(--ae-sidenav-item-border-radius, 0);
    background: none;
    color: var(--ae-sidenav-item-color, inherit);
    font: var(--ae-sidenav-item-font, inherit);
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }

  .row {
    display: flex;
    align-items: stretch;
  }

  .row .item {
    flex: 1;
    min-width: 0;
  }

  /* Each level below the first moves in by one step. */
  .sub .item {
    min-height: var(--ae-sidenav-subitem-height, 2.5rem);
    padding-inline-start: calc(
      var(--ae-sidenav-item-padding, 1.5rem) + var(--ae-sidenav-icon-size, 1.5rem) +
        var(--ae-sidenav-item-gap, 1rem)
    );
  }

  .sub .sub .item {
    padding-inline-start: calc(
      var(--ae-sidenav-item-padding, 1.5rem) + var(--ae-sidenav-icon-size, 1.5rem) +
        var(--ae-sidenav-item-gap, 1rem) + var(--ae-sidenav-indent, 1.5rem)
    );
  }

  .toggle {
    display: grid;
    flex: none;
    place-items: center;
    min-width: var(--ae-sidenav-item-height, 3rem);
    padding: 0;
    border: 0;
    border-radius: var(--ae-sidenav-item-border-radius, 0);
    background: none;
    color: var(--ae-sidenav-item-color, inherit);
    cursor: pointer;
  }

  .toggle:hover {
    background: var(--ae-sidenav-item-bg-hover, none);
    color: var(--ae-sidenav-item-color-hover, var(--ae-sidenav-item-color, inherit));
  }

  .toggle:focus-visible {
    outline: 2px solid var(--ae-sidenav-item-focus-ring, currentColor);
    outline-offset: -2px;
  }

  .chevron {
    flex: none;
    width: var(--ae-sidenav-chevron-size, 1rem);
    height: var(--ae-sidenav-chevron-size, 1rem);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  :host(:dir(rtl)) .chevron {
    transform: scaleX(-1);
  }

  [aria-expanded='true'] > .chevron {
    transform: rotate(90deg);
  }

  /* A closed item that holds the open one says so with its color, and with a dot. */
  .item.within {
    color: var(--ae-sidenav-item-color-current, inherit);
  }

  .item.within .label::after {
    content: '';
    display: inline-block;
    width: 0.375rem;
    height: 0.375rem;
    margin-inline-start: 0.5rem;
    border-radius: 50%;
    background: var(--ae-sidenav-item-marker-color, currentColor);
    vertical-align: middle;
  }

  .item:hover {
    background: var(--ae-sidenav-item-bg-hover, none);
    color: var(--ae-sidenav-item-color-hover, var(--ae-sidenav-item-color, inherit));
  }

  .item:focus-visible {
    outline: 2px solid var(--ae-sidenav-item-focus-ring, currentColor);
    outline-offset: -2px;
  }

  .item[aria-current] {
    background: var(--ae-sidenav-item-bg-current, none);
    color: var(--ae-sidenav-item-color-current, inherit);
  }

  .item[aria-current]::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--ae-sidenav-item-marker-width, 3px);
    background: var(--ae-sidenav-item-marker-color, currentColor);
  }

  .item:disabled {
    background: none;
    opacity: 0.6;
    cursor: not-allowed;
  }

  .icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--ae-sidenav-icon-size, 1.5rem);
    height: var(--ae-sidenav-icon-size, 1.5rem);
    color: var(--ae-sidenav-icon-color, inherit);
  }

  .icon img,
  .drawing,
  .mask,
  ::slotted([slot^='icon-']) {
    display: block;
    box-sizing: border-box;
    max-width: 100%;
    max-height: 100%;
  }

  .icon img,
  .drawing,
  .mask {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .drawing {
    fill: none;
    stroke: currentColor;
    stroke-width: var(--ae-sidenav-icon-stroke-width, 1.5);
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .drawing.filled {
    fill: currentColor;
    stroke: none;
  }

  .mask {
    background: currentColor;
    -webkit-mask: center / contain no-repeat;
    mask: center / contain no-repeat;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :host([wrap-labels]) .base:not(.compact) .label {
    display: -webkit-box;
    overflow-wrap: anywhere;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .badge {
    flex: none;
    padding: 0 0.375rem;
    border-radius: 999px;
    background: var(--ae-sidenav-badge-bg, none);
    color: var(--ae-sidenav-badge-color, inherit);
    font-size: 0.75rem;
    line-height: 1.25rem;
  }

  /* Icons only: the names leave the screen and stay for a screen reader. */
  .compact .item {
    justify-content: center;
    padding-inline: 0;
  }

  .compact .label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .compact .chevron {
    display: none;
  }

  .compact .badge {
    position: absolute;
    inset-block-start: 0.25rem;
    inset-inline-end: 0.5rem;
  }

  .compact .heading {
    height: 1px;
    margin: 0 0.75rem 0.5rem;
    padding: 0;
    background: var(--ae-sidenav-group-color, currentColor);
    color: transparent;
    opacity: 0.4;
  }

  dialog {
    width: min(var(--ae-sidenav-width-overlay, 18rem), 85vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    inset-inline: 0 auto;
    border: 0;
    background: var(--ae-sidenav-bg, Canvas);
    box-shadow: var(--ae-sidenav-shadow, none);
    color: inherit;
  }

  dialog .base {
    width: 100%;
  }

  dialog::backdrop {
    background: var(--ae-sidenav-backdrop-bg, rgb(0 0 0 / 0.5));
  }

  @media (prefers-reduced-motion: no-preference) {
    /* A section that opens moves into place; one that closes leaves at once. */
    .sub {
      animation: open var(--ae-sidenav-transition, 160ms) ease-out;
    }

    dialog[open] {
      animation: slide-in var(--ae-sidenav-transition, 160ms) ease-out;
    }

    dialog[open]:dir(rtl),
    :host([side='end']) dialog[open]:dir(ltr) {
      animation-name: slide-in-rtl;
    }

    :host([side='end']) dialog[open]:dir(rtl) {
      animation-name: slide-in;
    }
  }

  /* No fade: text that is half shown fails a contrast check while it moves. */
  @keyframes open {
    from {
      transform: translateY(-0.5rem);
    }
  }

  @keyframes slide-in {
    from {
      transform: translateX(-100%);
    }
  }

  @keyframes slide-in-rtl {
    from {
      transform: translateX(100%);
    }
  }
`;
