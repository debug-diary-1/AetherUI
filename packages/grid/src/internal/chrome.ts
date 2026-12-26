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
  const foot = base.style.getPropertyValue(FOOT);
  if (foot) row.style.setProperty(FOOT, foot);
  const sync = () => {
    row.hidden = bar.hidden && side.hidden && dialogs.hidden;
  };
  const setVar = (name: string, value: string | null) => {
    for (const el of [row, base]) {
      if (value === null) el.style.removeProperty(name);
      else el.style.setProperty(name, value);
    }
  };
  const chrome: Chrome = {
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
    },
    setDialogs(open) {
      dialogs.hidden = !open;
      sync();
    },
  };
  registry.set(base, chrome);
  return chrome;
}
