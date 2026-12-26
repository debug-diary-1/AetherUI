/**
 * Side bar slice: the layer. `grid.sideBar` adds a region beside the rows with a tab per tool
 * panel (Columns, Filters). The region lives in the chrome row (internal/chrome.ts), so the root
 * wrapper, and with it the viewport, gets narrower and nothing else has to know. Which panel is
 * open is view state. See INTERNALS.md, "Side bar".
 */
import type {
  AeGridChangeSource,
  AeGridSideBar,
  AeGridSideBarCustomPanel,
  AeGridSideBarPanel as BuiltInPanel,
} from '../types.js';
import { chromeOf } from './chrome.js';
import { componentsVersion, customToolPanel, toolPanelAvailable } from './component-parts.js';
import { normalizeRef, refJson } from './components.js';
import type { ComponentRef } from './components.js';
import type { GridHost, GridLayer } from './contracts.js';
import { h } from './popup.js';
import { buildColumnsPanel } from './side-columns.js';
import type { ToolPanel } from './side-columns.js';
import { buildFiltersPanel } from './side-filters.js';
import { warn } from './warn.js';

/** What the element's public members reach of this layer. */
export interface SideBarLayer extends GridLayer {
  get(): AeGridSideBar | false;
  set(value: unknown): void;
}

/**
 * A panel: `'columns'`, `'filters'`, or (components slice) the id of a panel the page registered.
 */
type AeGridSideBarPanel = string;

/** Components slice: a panel drawn by a registered component. */
interface CustomPanel {
  id: string;
  label: string;
  ref: ComponentRef;
}

const MAX_CUSTOM_LABEL = 100;

interface Config {
  /** Components slice: the custom panels among `panels`, by id. */
  custom: Map<string, CustomPanel>;
  panels: AeGridSideBarPanel[];
  position: 'start' | 'end';
  /** The panel the `sideBar` property opens: what a view without the key returns to. */
  open: AeGridSideBarPanel | null;
}

const PANELS: readonly BuiltInPanel[] = ['columns', 'filters'];
const TAB_STRIP = '2.25rem';
const OPEN_WIDTH = 'min(var(--ae-grid-side-bar-width, 19rem), 80%)';

let instances = 0;

function normalize(input: unknown): Config | null {
  if (input === false || input === null || input === undefined) return null;
  if (input === true) {
    return { custom: new Map(), panels: [...PANELS], position: 'end', open: null };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    warn('sideBar must be false, true or an object { panels, open, position }; it is off');
    return null;
  }
  const own = (key: string): unknown =>
    Object.prototype.hasOwnProperty.call(input, key)
      ? (input as Record<string, unknown>)[key]
      : undefined;
  let panels: AeGridSideBarPanel[] = [];
  const custom = new Map<string, CustomPanel>();
  const rawPanels = own('panels');
  if (Array.isArray(rawPanels)) {
    for (const entry of rawPanels.slice(0, 16)) {
      if (PANELS.includes(entry) && !panels.includes(entry)) panels.push(entry);
      else if (entry !== null && typeof entry === 'object') {
        // Components slice: `{ kind: 'custom', name, id?, label?, params? }`.
        const ref = normalizeRef(entry, 'sideBar.panels entry');
        if (!ref) continue;
        const raw = entry as Record<string, unknown>;
        const id = typeof raw.id === 'string' && raw.id !== '' ? raw.id.slice(0, 100) : ref.name;
        if (PANELS.includes(id as BuiltInPanel) || panels.includes(id)) {
          warn(
            `sideBar.panels: the id ${JSON.stringify(id).slice(0, 40)} is taken; the panel was ignored`,
          );
          continue;
        }
        const label =
          typeof raw.label === 'string' && raw.label !== ''
            ? raw.label.slice(0, MAX_CUSTOM_LABEL)
            : ref.name;
        custom.set(id, { id, label, ref });
        panels.push(id);
      } else warn(`sideBar.panels: ${JSON.stringify(String(entry)).slice(0, 40)} was ignored`);
    }
  } else if (rawPanels !== undefined) warn('sideBar.panels must be an array');
  if (panels.length === 0) panels = [...PANELS];
  const rawPosition = own('position');
  if (rawPosition !== undefined && rawPosition !== 'start' && rawPosition !== 'end') {
    warn('sideBar.position must be "start" or "end"; using "end"');
  }
  const rawOpen = own('open');
  let open: AeGridSideBarPanel | null = null;
  if (panels.includes(rawOpen as AeGridSideBarPanel)) open = rawOpen as AeGridSideBarPanel;
  else if (rawOpen !== undefined && rawOpen !== null) {
    warn('sideBar.open must name one of the panels or be null');
  }
  return { custom, panels, position: rawPosition === 'start' ? 'start' : 'end', open };
}

export function sideBarLayer(): SideBarLayer {
  let host: GridHost | null = null;
  const prefix = `ae-grid-side-${++instances}`;
  let config: Config | null = null;
  let open: AeGridSideBarPanel | null = null;

  let el: HTMLElement | null = null;
  let tabs: HTMLButtonElement[] = [];
  let panelEl!: HTMLElement;
  let panel: ToolPanel | null = null;
  let panelKind: AeGridSideBarPanel | null = null;
  let builtFor = '';
  let layout: unknown = null;
  let queued = false;
  let listening = false;

  const label = (kind: AeGridSideBarPanel) =>
    (config as Config).custom.get(kind)?.label ??
    (host as GridHost).msg(kind === 'columns' ? 'sideColumns' : 'sideFilters');

  /** (Components slice: the id of a custom panel is any text, so its tab is numbered.) */
  const tabId = (kind: AeGridSideBarPanel) =>
    config && config.custom.has(kind)
      ? `${prefix}-tab-x${config.panels.indexOf(kind)}`
      : `${prefix}-tab-${kind}`;

  /** Components slice: the panels that have a tab now (a custom one only while it may run). */
  const shownPanels = (): AeGridSideBarPanel[] => {
    const c = config as Config;
    if (c.custom.size === 0) return c.panels;
    return c.panels.filter((id) => {
      const entry = c.custom.get(id);
      return !entry || toolPanelAvailable(host as GridHost, entry.ref);
    });
  };

  /** Whether a custom panel, or the filter panel of a column, is drawn by a component. */
  let usesFor: unknown = null;
  let uses = false;
  const usesComponents = (): boolean => {
    const grid = host as GridHost;
    if (!config) return false;
    if (config.custom.size > 0) return true;
    if (usesFor !== grid.layout) {
      usesFor = grid.layout;
      uses = grid.dataColumns().some((col) => !!col.filterPanel);
    }
    return uses;
  };

  const marker = () => {
    const msg = (host as GridHost).msg;
    // (Components slice: with custom panels, the switches and the registry are part of it.)
    const extra = usesComponents() ? `|${componentsVersion(host as GridHost)}` : '';
    return `${msg('sideBarLabel')}|${msg('sideColumns')}|${msg('sideFilters')}|${msg('clear')}${extra}`;
  };

  const setOpen = (next: AeGridSideBarPanel | null, source: AeGridChangeSource | null) => {
    if (next === open) return;
    open = next;
    render();
    if (source && host) host.viewChanged('side-bar', source);
  };

  /** The grid changed something the open panel shows: bring it up to date once, after the event. */
  const refreshSoon = () => {
    if (queued || !panel) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      panel?.refresh();
    });
  };

  const build = (grid: GridHost) => {
    const msg = grid.msg;
    el = h('div', 'side-bar', { part: 'side-bar' });
    const tablist = h('div', 'side-tabs', {
      part: 'side-tabs',
      role: 'tablist',
      'aria-orientation': 'vertical',
      'aria-label': msg('sideBarLabel'),
    });
    panelEl = h('div', 'side-panel', {
      part: 'side-panel',
      role: 'tabpanel',
      id: `${prefix}-panel`,
    });
    tabs = shownPanels().map((kind) => {
      const tab = h(
        'button',
        'side-tab',
        {
          part: 'side-tab',
          type: 'button',
          role: 'tab',
          id: tabId(kind),
          'data-panel': kind,
          'aria-controls': `${prefix}-panel`,
        },
        label(kind),
      );
      tab.addEventListener('click', () => {
        setOpen(open === kind ? null : kind, 'user');
        tab.focus();
      });
      return tab;
    });
    // Arrow keys move between the tabs (a vertical tab list); Enter and Space open and close.
    tablist.addEventListener('keydown', (event) => {
      const at = tabs.indexOf(event.target as HTMLButtonElement);
      if (at < 0) return;
      let to = -1;
      if (event.key === 'ArrowDown') to = (at + 1) % tabs.length;
      else if (event.key === 'ArrowUp') to = (at + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') to = 0;
      else if (event.key === 'End') to = tabs.length - 1;
      else return;
      event.preventDefault();
      for (const tab of tabs) tab.tabIndex = tab === tabs[to] ? 0 : -1;
      tabs[to].focus();
    });
    // Escape in a panel goes back to its tab.
    panelEl.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      tabs.find((tab) => tab.getAttribute('data-panel') === open)?.focus();
    });
    tablist.append(...tabs);
    el.append(tablist, panelEl);
    const chrome = chromeOf(grid);
    // No name on the cell: the tab list inside carries the side bar's, and a cell is named by
    // what it shows. (The chrome keeps a ruler of its own in the cell.)
    for (const child of Array.from(chrome.side.children)) {
      if (!child.classList.contains('chrome-side-ruler')) child.remove();
    }
    chrome.side.append(el);
    builtFor = marker();
    if (!listening) {
      // On the grid's own element: they stay when it leaves the document and comes back.
      listening = true;
      for (const name of ['ae-grid-view-change', 'ae-grid-filter', 'ae-grid-aggregate-change']) {
        grid.element.addEventListener(name, refreshSoon);
      }
    }
  };

  function render(): void {
    if (!host) return;
    if (!config) {
      if (el) {
        panel?.release();
        panel = null;
        panelKind = null;
        el.remove();
        el = null;
        chromeOf(host).setSide('end', null);
      }
      return;
    }
    if (!el || builtFor !== marker()) {
      panel?.release();
      panel = null;
      panelKind = null;
      build(host);
    }
    const root = host.overlay.getRootNode() as ShadowRoot;
    const selected = tabs.find((tab) => tab.getAttribute('data-panel') === open);
    const focusable = selected ?? tabs.find((tab) => tab === root.activeElement) ?? tabs[0];
    for (const tab of tabs) {
      const on = tab === selected;
      tab.setAttribute('aria-selected', String(on));
      tab.setAttribute('aria-expanded', String(on));
      tab.tabIndex = tab === focusable ? 0 : -1;
    }
    if (panelKind !== open) {
      panel?.release();
      panel = null;
      panelKind = open;
      const entry = open ? config.custom.get(open) : undefined;
      if (entry) {
        // Components slice: a panel of the page; null when it may not run (it has no tab then).
        const grid = host;
        panel = customToolPanel(grid, entry.ref, entry.id, () => {
          setOpen(null, 'user');
          tabs.find((tab) => tab.getAttribute('data-panel') === entry.id)?.focus();
        });
      } else if (open) {
        panel =
          open === 'columns'
            ? buildColumnsPanel(host, `${prefix}-c`)
            : buildFiltersPanel(host, `${prefix}-f`);
      }
      if (open && panel) {
        panelEl.replaceChildren(panel.el);
        panelEl.setAttribute('aria-labelledby', tabId(open));
      } else panelEl.replaceChildren();
    }
    panelEl.hidden = open === null || panel === null;
    (el as HTMLElement).classList.toggle('at-start', config.position === 'start');
    layout = host.layout;
    chromeOf(host).setSide(config.position, open && panel ? OPEN_WIDTH : TAB_STRIP);
    // The tree sizes its window from its height, which it has only now.
    panel?.refresh();
  }

  return {
    name: 'side-bar',

    connect(next) {
      host = next;
      render();
    },

    disconnect() {
      // A drag in the columns panel and typing that waits to be applied end here; the side bar
      // itself, its listeners and the open panel stay for when the grid is back.
      panel?.release();
    },

    get() {
      if (!config) return false;
      const c = config;
      return {
        // (Components slice: a custom panel reads back as the description it was given.)
        panels: c.panels.map((id) => {
          const entry = c.custom.get(id);
          if (!entry) return id as BuiltInPanel;
          const out: AeGridSideBarCustomPanel = { ...refJson(entry.ref) };
          if (entry.id !== entry.ref.name) out.id = entry.id;
          if (entry.label !== entry.ref.name) out.label = entry.label;
          return out;
        }),
        open,
        position: c.position,
      };
    },

    set(value) {
      const next = normalize(value);
      const same =
        next !== null &&
        config !== null &&
        next.position === config.position &&
        next.custom.size === 0 &&
        config.custom.size === 0 &&
        next.panels.join() === config.panels.join();
      config = next;
      if (!same && el) {
        // Other panels or another side: the bar is built again.
        builtFor = '';
      }
      open = next ? next.open : null;
      render();
    },

    viewState() {
      return config && open !== config.open ? { sideBar: { open } } : {};
    },

    applyView(view) {
      if (!config) return false;
      const raw = view.sideBar;
      let next = config.open;
      if (raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'open')) {
        const wanted = (raw as { open: unknown }).open;
        if (wanted === null) next = null;
        else if (config.panels.includes(wanted as AeGridSideBarPanel)) {
          next = wanted as AeGridSideBarPanel;
        }
      }
      setOpen(next, null);
      return false;
    },

    afterPaint() {
      if (!host || !config) return;
      if (builtFor !== marker()) render();
      else if (panel && layout !== host.layout) {
        layout = host.layout;
        panel.refresh();
      }
    },
  };
}
