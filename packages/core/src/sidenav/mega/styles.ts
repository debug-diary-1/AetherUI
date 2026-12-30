import { css } from 'lit';

/**
 * The wide panel. It is a flyout, so its place, border and background are the flyout's; these
 * rules add the columns and the box. `--_room` is the width of the window beside the menu.
 */
export const megaStyles = css`
  .mega {
    --_column: var(--ae-sidenav-mega-column-width, 13rem);
    --_gap: var(--ae-sidenav-mega-gap, 1.5rem);
    --_pad: var(--ae-sidenav-mega-padding, 1rem);
    display: flex;
    flex-direction: column;
    width: var(--ae-sidenav-mega-width, auto);
    max-width: min(calc(100vw - 1rem), calc(var(--_room, 100vw) - 1rem));
    padding: var(--_pad) 0;
    overflow: hidden;
  }

  .mega .flyout-heading {
    flex: none;
    padding-inline: var(--_pad);
  }

  .mega-filter {
    flex: none;
    box-sizing: border-box;
    margin: 0 var(--_pad) 0.5rem;
    padding: 0.375rem 0.5rem;
    border: var(--ae-sidenav-mega-filter-border, 1px solid currentColor);
    border-radius: var(--ae-sidenav-mega-filter-border-radius, 0);
    background: transparent;
    color: inherit;
    font: inherit;
  }

  .mega-filter:focus-visible {
    outline: 2px solid var(--ae-sidenav-item-focus-ring, Highlight);
    outline-offset: 1px;
  }

  /* Heard, not seen. */
  .mega-status {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* As wide as its columns, and as many of them in a row as the window has room for. */
  .mega-body {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(var(--_column), 100%), 1fr));
    gap: 0.5rem var(--_gap);
    align-items: start;
    box-sizing: border-box;
    width: min(
      calc(
        var(--_columns, 1) * var(--_column) + (var(--_columns, 1) - 1) * var(--_gap) + 2 *
          var(--_pad)
      ),
      calc(var(--_room, 100vw) - 1rem)
    );
    max-width: 100%;
    padding: 0 var(--_pad);
    overflow: hidden auto;
  }

  .columns-2 {
    --_columns: 2;
  }

  .columns-3 {
    --_columns: 3;
  }

  .columns-4 {
    --_columns: 4;
  }

  .mega-column {
    min-width: 0;
  }

  .mega-heading {
    margin: 0;
    padding: 0.25rem 0.5rem;
    overflow: hidden;
    color: var(--ae-sidenav-group-color, inherit);
    font-size: 0.75rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mega .item {
    padding-inline: 0.5rem;
  }

  .mega-empty {
    grid-column: 1 / -1;
    margin: 0;
    padding: 0.5rem;
    color: var(--ae-sidenav-group-color, inherit);
  }
`;
