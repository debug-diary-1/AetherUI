/**
 * Advanced filter and side bar slice: the grid's chrome, the parts around the rows that are
 * neither rows nor popups of a header cell (the advanced filter bar, the side bar, the advanced
 * filter builder).
 *
 * The host is `role="grid"`, which may only own rows, and controls must be inside a cell. So the
 * chrome is one `role="row"` element with a `role="gridcell"` per part. It is a sibling of the
 * root wrapper (`GridHost.overlay`), not a descendant: the grid's key, pointer and focus handling
 * is attached to the wrapper and never sees what happens in the chrome. The wrapper is made
 * smaller by custom properties set here, so everything positioned inside it (the viewport, the
 * empty and loading states, drag indicators, the busy bar) keeps its geometry.
 */
import type { GridHost } from './contracts.js';
import { h } from './popup.js';

export interface Chrome {
  /** Cell above the rows, for the advanced filter bar. */
  readonly bar: HTMLElement;
  /** Cell beside the rows, for the side bar. */
  readonly side: HTMLElement;
  /** Zero-sized cell that owns the chrome's dialogs (they are shown in the top layer). */
  readonly dialogs: HTMLElement;
  /** Show or hide the bar; `height` is a CSS length. */
  setBar(height: string | null): void;
  /** Show or hide the side bar; `width` is a CSS length. */
  setSide(position: 'start' | 'end', width: string | null): void;
  /** Keep the dialogs cell rendered while something is open in it. */
  setDialogs(open: boolean): void;
  // ---- server slice
  /**
   * Cell below the rows, for the pager. It is in a row of its own after the rows, so that Tab
   * reaches it after the grid.
   */
  readonly foot: HTMLElement;
  /** Show or hide the cell below the rows; `height` is a CSS length. */
  setFoot(height: string | null): void;
}

const registry = new WeakMap<HTMLElement, Chrome>();
/** The rows of the chrome, by root wrapper. */
const chromeRows = new WeakMap<HTMLElement, HTMLElement>();

/** Custom property with the height of what lies under the rows and the side bar (the status bar). */
const FOOT = '--_sbh';

/**
 * The height of the status bar, which runs under the rows and under the side bar: the wrapper
 * lays out what is above the bar with it, and the side bar ends where the bar starts. Does not
 * create the chrome; a chrome made later takes the height from the wrapper.
 */
export function setFoot(base: HTMLElement, height: string | null): void {
  for (const el of [base, chromeRows.get(base)]) {
    if (!el) continue;
    if (height === null) el.style.removeProperty(FOOT);
    else el.style.setProperty(FOOT, height);
  }
}

/** The chrome of a grid; created on first use. */
export function chromeOf(host: GridHost): Chrome {
  const base = host.overlay;
  const known = registry.get(base);
  if (known) return known;
  const row = h('div', 'chrome', { role: 'row', part: 'chrome' });
  const bar = h('div', 'chrome-bar', { role: 'gridcell' });
  const side = h('div', 'chrome-side', { role: 'gridcell' });
  const dialogs = h('div', 'chrome-dialogs', { role: 'gridcell' });
  bar.hidden = side.hidden = dialogs.hidden = row.hidden = true;
  row.append(bar, side, dialogs);
  const root = base.parentNode as ParentNode & Node;
  // In front of everything the element's template renders, so a re-render never touches it.
  root.insertBefore(row, root.firstChild);
  chromeRows.set(base, row);
  // The status bar may have been there first: the chrome ends where it starts.
  const under = base.style.getPropertyValue(FOOT);
  if (under) row.style.setProperty(FOOT, under);
  const sync = () => {
    row.hidden = bar.hidden && side.hidden && dialogs.hidden;
  };
  const setVar = (name: string, value: string | null) => {
    for (const el of [row, base]) {
      if (value === null) el.style.removeProperty(name);
      else el.style.setProperty(name, value);
    }
  };
  // The width the side bar really has, in pixels, for what lies inside the wrapper and reaches
  // out under the side bar (the status bar): `width` may be a share of the grid, and a
  // percentage means something else inside the wrapper.
  let sideWidth = '';
  const measureSide = () => {
    const width = side.hidden ? 0 : side.getBoundingClientRect().width;
    const start = side.classList.contains('at-start');
    const next = width > 0 ? `${start ? 's' : 'e'}${width}` : '';
    if (next === sideWidth) return;
    sideWidth = next;
    base.style.removeProperty('--_side-start-w');
    base.style.removeProperty('--_side-end-w');
    if (width > 0)
      base.style.setProperty(start ? '--_side-start-w' : '--_side-end-w', `${width}px`);
  };
  // Watched through a ruler without height: the side bar itself also changes when the status
  // bar under it does, and nothing here depends on that.
  const ruler = h('div', 'chrome-side-ruler', { 'aria-hidden': 'true' });
  side.append(ruler);
  new ResizeObserver(measureSide).observe(ruler);
  // ---- server slice: the row after the rows
  const after = h('div', 'chrome chrome-after', { role: 'row', part: 'chrome' });
  const foot = h('div', 'chrome-foot', { role: 'gridcell' });
  after.hidden = foot.hidden = true;
  after.append(foot);
  // Behind everything the element's template renders: the template is one fixed element, which
  // a re-render updates in place.
  root.appendChild(after);
  const chrome: Chrome = {
    foot,
    setFoot(height) {
      foot.hidden = after.hidden = height === null;
      setVar('--_foot', height);
      if (height === null) after.style.removeProperty('--_foot');
      else after.style.setProperty('--_foot', height);
    },
    bar,
    side,
    dialogs,
    setBar(height) {
      bar.hidden = height === null;
      setVar('--_bar', height);
      sync();
    },
    setSide(position, width) {
      side.hidden = width === null;
      side.classList.toggle('at-start', position === 'start');
      setVar('--_side-start', position === 'start' ? width : null);
      setVar('--_side-end', position === 'end' ? width : null);
      sync();
      measureSide();
    },
    setDialogs(open) {
      dialogs.hidden = !open;
      sync();
    },
  };
  registry.set(base, chrome);
  return chrome;
}
