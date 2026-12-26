/**
 * Responsiveness slice: a visible sign that the grid is working. While a sort, filter or grouping
 * runs in the Worker the host has `aria-busy`, which sighted users cannot see; after a short delay
 * this layer shows a bar over the first rows and says once that the grid is working.
 * See INTERNALS.md, "Busy indicator".
 */
import { announce } from './announce.js';
import type { GridHost, GridLayer } from './contracts.js';

/** Operations that finish sooner than this show nothing (ms). */
export const BUSY_DELAY = 150;

interface GridElement extends HTMLElement {
  loading: boolean;
}

export function busyLayer(): GridLayer {
  let host: GridHost | null = null;
  let timer = 0;
  let indicator: HTMLElement | null = null;

  function hide(): void {
    clearTimeout(timer);
    timer = 0;
    if (indicator) {
      indicator.remove();
      indicator = null;
    }
  }

  function show(): void {
    const h = host;
    timer = 0;
    if (!h || indicator || !h.element.hasAttribute('aria-busy')) return;
    // The `loading` property has its own overlay and its own text.
    if ((h.element as GridElement).loading) return;
    const el = document.createElement('div');
    el.className = 'busy';
    el.setAttribute('part', 'busy');
    // Decoration: the state is `aria-busy` on the grid, and the text goes to the live region.
    el.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'busy-label';
    label.setAttribute('part', 'busy-label');
    label.textContent = h.msg('working');
    el.appendChild(label);
    // Over the grid, outside the flow: nothing moves when it comes and goes.
    h.overlay.appendChild(el);
    indicator = el;
    announce(h.msg('workingAnnounce'));
  }

  function sync(): void {
    const h = host;
    if (!h) return;
    if (!h.element.hasAttribute('aria-busy')) {
      hide();
    } else if (!indicator && timer === 0) {
      timer = window.setTimeout(show, BUSY_DELAY);
    }
  }

  return {
    name: 'busy',

    connect(next) {
      host = next;
      // It watches the grid itself, so it lives exactly as long as the grid and is never released.
      const observer = new MutationObserver(sync);
      observer.observe(next.element, { attributes: true, attributeFilter: ['aria-busy'] });
      sync();
    },

    disconnect() {
      // Only the pending timer and the indicator go: `connect` runs once, so the observer stays.
      hide();
    },

    afterPaint() {
      // A grid that is put back while it is still busy shows the indicator again.
      sync();
    },
  };
}
