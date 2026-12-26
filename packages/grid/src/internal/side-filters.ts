/**
 * Side bar slice: the Filters tool panel. One collapsible section per filterable column; an open
 * section holds the same filter panel as the column menu's "Filter…" (`buildFilterPanel`), so
 * there is one filter UI. Filters are read from and written to the grid like the column menu does.
 */
import type { AeGridFilter, AeGridFilters } from '../types.js';
import { announce } from './announce.js';
import type { Col, GridHost } from './contracts.js';
import { customFilterPanel } from './component-parts.js';
import { buildFilterPanel, describeFilter, MAX_SET_FILTER_VALUES } from './filter-panel.js';
import type { FilterPanel } from './filter-panel.js';
import { h } from './popup.js';
import type { ToolPanel } from './side-columns.js';

interface PanelGrid extends HTMLElement {
  filters: AeGridFilters;
  advancedFilter?: unknown;
  openAdvancedFilter?(): void;
}

interface Section {
  col: Col;
  el: HTMLElement;
  head: HTMLButtonElement;
  label: HTMLElement;
  body: HTMLElement;
  panel: FilterPanel | null;
  /** The filter the open panel was built for, as JSON. */
  built: string;
}

export function buildFiltersPanel(host: GridHost, prefix: string): ToolPanel {
  const grid = host.element as PanelGrid;
  const msg = host.msg;
  const el = h('div', 'tool-panel filters-panel', { part: 'side-panel-content' });
  const search = h('input', 'popup-input', {
    part: 'popup-input',
    type: 'search',
    placeholder: msg('sideSearchFilters'),
    'aria-label': msg('sideSearchFilters'),
  });
  const button = (text: string) =>
    h('button', 'popup-button', { part: 'popup-button', type: 'button' }, text);
  const clearAll = button(msg('sideClearAll'));
  const advanced = button(msg('sideAdvanced'));
  advanced.setAttribute('aria-haspopup', 'dialog');
  const actions = h('div', 'side-actions');
  actions.append(clearAll, advanced);
  const note = h('div', 'popup-note', { part: 'popup-note', role: 'status' });
  const list = h('div', 'side-sections', { part: 'side-sections' });
  el.append(search, actions, note, list);

  let sections: Section[] = [];
  const open = new Set<string>();
  let layout: unknown = null;
  let listed = '';
  let roving = '';

  /** The filterable columns in display order. */
  const filterable = () => {
    // The columns of the data, also while a pivot is on display: it is filtered before it is
    // computed, and its generated columns cannot be filtered.
    return host.dataColumns().filter((col) => col.filterable);
  };
  const signature = (columns: readonly Col[]) =>
    columns.map((col) => `${col.id}\u0001${col.header}\u0001${col.type}`).join('\u0002');

  const root = () => el.getRootNode() as ShadowRoot;
  const name = (col: Col) => col.header || col.id;

  const setFilter = (col: Col, filter: AeGridFilter | null) => {
    const next = grid.filters;
    if (filter) next[col.id] = filter;
    else delete next[col.id];
    host.setFilters(next, 'user');
  };

  const openPanel = (section: Section, filters: AeGridFilters) => {
    const col = section.col;
    section.panel?.flush();
    section.panel?.release?.();
    section.built = JSON.stringify(filters[col.id] ?? null);
    section.panel = buildFilterPanel({
      col,
      current: filters[col.id],
      apply: (filter) => {
        // The panel's own change: it already shows it.
        section.built = JSON.stringify(filter);
        setFilter(col, filter);
      },
      distinct: () => host.distinct(col, MAX_SET_FILTER_VALUES),
      labelOf: (sourceIndex) => host.text(sourceIndex, col),
      locale: host.locale,
      msg,
      close: () => {
        toggle(section, false);
        section.head.focus();
      },
      resized: () => {},
      custom: (options) => customFilterPanel(host, options),
    });
    section.body.replaceChildren(section.panel.el);
  };

  function toggle(section: Section, expand: boolean): void {
    const id = section.col.id;
    if (expand) open.add(id);
    else open.delete(id);
    section.head.setAttribute('aria-expanded', String(expand));
    section.body.hidden = !expand;
    if (expand) openPanel(section, grid.filters);
    else {
      section.panel?.flush();
      section.panel?.release?.();
      section.panel = null;
      section.body.replaceChildren();
    }
  }

  const visible = () => sections.filter((section) => !section.el.hidden);

  const setRoving = (section: Section | undefined, focus: boolean) => {
    if (!section) return;
    roving = section.col.id;
    for (const other of sections) other.head.tabIndex = other === section ? 0 : -1;
    if (focus) section.head.focus();
  };

  const build = () => {
    layout = host.layout;
    const columns = filterable();
    listed = signature(columns);
    const focused = root().activeElement;
    const hadFocus = sections.find((section) => section.head === focused)?.col.id;
    for (const section of sections) {
      section.panel?.flush();
      section.panel?.release?.();
    }
    sections = [];
    for (const col of columns) {
      const bodyId = `${prefix}-f-${sections.length}`;
      const head = h('button', 'side-section-head', {
        part: 'side-section-head',
        type: 'button',
        id: `${bodyId}-h`,
        'aria-expanded': 'false',
        'aria-controls': bodyId,
      });
      const label = h('span', 'option-label', undefined, name(col));
      head.append(
        h('span', 'side-twisty', { 'aria-hidden': 'true' }),
        label,
        h('span', 'side-filter-mark', { 'aria-hidden': 'true' }),
      );
      const body = h('div', 'side-section-body', {
        id: bodyId,
        role: 'group',
        'aria-labelledby': `${bodyId}-h`,
      });
      body.hidden = true;
      const box = h('div', 'side-section', { part: 'side-section' });
      box.append(head, body);
      const section: Section = { col, el: box, head, label, body, panel: null, built: '' };
      head.addEventListener('click', () => {
        setRoving(section, false);
        toggle(section, !open.has(section.col.id));
      });
      sections.push(section);
    }
    for (const id of open) if (!sections.some((section) => section.col.id === id)) open.delete(id);
    list.replaceChildren(...sections.map((section) => section.el));
    const filters = grid.filters;
    for (const section of sections) {
      if (!open.has(section.col.id)) continue;
      section.head.setAttribute('aria-expanded', 'true');
      section.body.hidden = false;
      openPanel(section, filters);
    }
    applySearch();
    sync(filters);
    if (hadFocus) sections.find((section) => section.col.id === hadFocus)?.head.focus();
  };

  /** Marks, counts and the open panels, from the grid's filters. */
  const sync = (filters: AeGridFilters) => {
    let active = 0;
    const focused = root().activeElement;
    for (const section of sections) {
      const filter = filters[section.col.id];
      if (filter) active++;
      section.el.classList.toggle('filtered', !!filter);
      // The name says what the mark shows.
      if (filter) {
        section.head.setAttribute(
          'aria-label',
          msg('sideFilterActive', {
            column: name(section.col),
            filter: describeFilter(filter, msg),
          }),
        );
      } else section.head.removeAttribute('aria-label');
      // A filter changed elsewhere (header menu, filter row, a view): show it, unless the
      // panel is being used right now.
      if (
        section.panel &&
        // Components slice: a component's panel follows the filters by its update().
        !section.panel.live?.() &&
        section.built !== JSON.stringify(filter ?? null) &&
        !(focused && section.body.contains(focused))
      ) {
        openPanel(section, filters);
      }
    }
    clearAll.disabled = active === 0;
    note.textContent =
      active === 0 ? msg('sideNoFilters') : msg('sideFilterCount', { count: active });
  };

  function applySearch(): void {
    const text = search.value.trim().toLowerCase();
    for (const section of sections) {
      section.el.hidden = text !== '' && !name(section.col).toLowerCase().includes(text);
    }
    const shown = visible();
    setRoving(shown.find((section) => section.col.id === roving) ?? shown[0], false);
  }

  search.addEventListener('input', applySearch);

  // Arrow keys move between the section headings; only one of them is a tab stop.
  list.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (!target.classList.contains('side-section-head')) return;
    const shown = visible();
    const at = shown.findIndex((section) => section.head === target);
    let to = -1;
    if (event.key === 'ArrowDown') to = Math.min(shown.length - 1, at + 1);
    else if (event.key === 'ArrowUp') to = Math.max(0, at - 1);
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = shown.length - 1;
    else return;
    event.preventDefault();
    setRoving(shown[to], true);
  });

  clearAll.addEventListener('click', () => {
    host.setFilters({}, 'user');
    announce(msg('sideFiltersCleared'));
    search.focus();
  });

  advanced.addEventListener('click', () => grid.openAdvancedFilter?.());

  build();
  return {
    el,
    refresh() {
      // A new layout is often only a new width: the sections are built again for new columns.
      if (layout !== host.layout && listed !== signature(filterable())) build();
      else sync(grid.filters);
      layout = host.layout;
    },
    release() {
      for (const section of sections) section.panel?.flush();
    },
  };
}
