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
  /**
   * Cell below the rows, for the pager. It is in a row of its own after the rows, so that Tab
   * reaches it after the grid.
   */
  readonly foot: HTMLElement;
  /** Show or hide the cell below the rows; `height` is a CSS length. */
  setFoot(height: string | null): void;
  // ---- charts slice
  /**
   * A further cell of the chrome row with a name of its own (class `chrome-<name>`), created
   * hidden on first use: a layer that puts something else around the rows owns its cell.
   * `beside`: the cell stands beside the rows at their end, next to the side bar; what runs
   * under the side bar (the status bar) runs under it too. `after`: the cell is in the row after
   * the rows, behind the pager, so that Tab reaches what stands under the rows after them.
   */
  cell(name: string, beside?: boolean, after?: boolean): HTMLElement;
  /** Show or hide such a cell. */
  show(name: string, on: boolean): void;
  /** Set (or with null remove) a custom property on the chrome row and the root wrapper. */
  setVar(name: string, value: string | null): void;
}

const registry = new WeakMap<HTMLElement, Chrome>();
/** The rows of the chrome, by root wrapper. */
const chromeRows = new WeakMap<HTMLElement, HTMLElement>();

/** Custom property with the height of what lies under the rows and the side bar (the status bar). */
const STATUS = '--_sbh';

/**
 * The height of the status bar, which runs under the rows and under the side bar: the wrapper
 * lays out what is above the bar with it, and the side bar ends where the bar starts. Does not
 * create the chrome; a chrome made later takes the height from the wrapper.
 */
export function setStatusBarHeight(base: HTMLElement, height: string | null): void {
  for (const el of [base, chromeRows.get(base)]) {
    if (!el) continue;
    if (height === null) el.style.removeProperty(STATUS);
    else el.style.setProperty(STATUS, height);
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
  const under = base.style.getPropertyValue(STATUS);
  if (under) row.style.setProperty(STATUS, under);
  // The row after the rows.
  const after = h('div', 'chrome chrome-after', { role: 'row', part: 'chrome' });
  const foot = h('div', 'chrome-foot', { role: 'gridcell' });
  after.hidden = foot.hidden = true;
  after.append(foot);
  // Behind everything the element's template renders: the template is one fixed element, which
  // a re-render updates in place.
  root.appendChild(after);
  // Charts slice: cells other layers own, by name.
  const extra = new Map<string, HTMLElement>();
  const sync = () => {
    let hidden = bar.hidden && side.hidden && dialogs.hidden;
    let behind = foot.hidden;
    for (const cell of extra.values()) {
      if (cell.parentNode === after) behind = behind && cell.hidden;
      else hidden = hidden && cell.hidden;
    }
    row.hidden = hidden;
    after.hidden = behind;
  };
  const setVar = (name: string, value: string | null) => {
    for (const el of [row, after, base]) {
      if (value === null) el.style.removeProperty(name);
      else el.style.setProperty(name, value);
    }
  };
  // The width the side bar really has, in pixels, for what lies inside the wrapper and reaches
  // out under the side bar (the status bar): `width` may be a share of the grid, and a
  // percentage means something else inside the wrapper.
  let sideWidth = '';
  const beside = new Set<HTMLElement>();
  const measureSide = () => {
    const width = side.hidden ? 0 : side.getBoundingClientRect().width;
    const start = side.classList.contains('at-start');
    // Cells that stand beside the rows at their end (the charts docked beside).
    let more = 0;
    for (const cell of beside) if (!cell.hidden) more += cell.getBoundingClientRect().width;
    const atStart = start ? width : 0;
    const atEnd = (start ? 0 : width) + more;
    const next = `${atStart}|${atEnd}`;
    if (next === sideWidth) return;
    sideWidth = next;
    if (atStart > 0) base.style.setProperty('--_side-start-w', `${atStart}px`);
    else base.style.removeProperty('--_side-start-w');
    if (atEnd > 0) base.style.setProperty('--_side-end-w', `${atEnd}px`);
    else base.style.removeProperty('--_side-end-w');
  };
  // Watched through a ruler without height: the side bar itself also changes when the status
  // bar under it does, and nothing here depends on that.
  const ruler = h('div', 'chrome-side-ruler', { 'aria-hidden': 'true' });
  side.append(ruler);
  const watch = new ResizeObserver(measureSide);
  watch.observe(ruler);
  const chrome: Chrome = {
    foot,
    setFoot(height) {
      foot.hidden = height === null;
      setVar('--_foot', height);
      sync();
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
    cell(name, atEnd = false, behind = false) {
      let cell = extra.get(name);
      if (!cell) {
        cell = h('div', `chrome-${name}`, { role: 'gridcell' });
        cell.hidden = true;
        (behind ? after : row).appendChild(cell);
        extra.set(name, cell);
        if (atEnd) {
          beside.add(cell);
          // Through a ruler without height, like the side bar: the cell's height follows the
          // status bar, whose height may follow what is measured here.
          const mark = h('div', 'chrome-side-ruler', { 'aria-hidden': 'true' });
          cell.append(mark);
          watch.observe(mark);
        }
      }
      return cell;
    },
    show(name, on) {
      const cell = extra.get(name);
      if (!cell || cell.hidden === !on) return;
      cell.hidden = !on;
      sync();
      if (beside.has(cell)) measureSide();
    },
    setVar(name, value) {
      setVar(name, value);
      // A cell beside the rows may have its width from the property: what runs under it is
      // told now, not by the observer a frame later (which would resize what it observes).
      if (beside.size > 0) measureSide();
    },
  };
  registry.set(base, chrome);
  return chrome;
}
