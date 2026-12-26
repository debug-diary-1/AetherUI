/**
 * Components slice: the places a registered component is shown in that belong to another layer:
 * the editor box (editing), the filter panel (column menu, Filters tool panel), a tool panel
 * (side bar) and an item of the context menu. Each function here is what that layer calls; it
 * returns null when the component may not run, and the layer then shows its own content. See
 * `components.ts` for the rule and INTERNALS.md, "Components".
 */
import type { AeGridContextMenuTarget, AeGridFilter } from '../types.js';
import { focusables, gridComponents, untab } from './components.js';
import type { ComponentRef, Mounted } from './components.js';
import type { GridHost } from './contracts.js';
import { builtInFilter } from './custom-filter.js';
import type { Parsed } from './edit-spec.js';
import type { EditorWidget, WidgetContext } from './editor-widgets.js';
import { buildFilterPanel } from './filter-panel.js';
import type { FilterPanel, FilterPanelOptions } from './filter-panel.js';
import { h } from './popup.js';
import type { ToolPanel } from './side-columns.js';

/** A copy of validated JSON: the page's code may change what it is given. */
const clone = (value: unknown): unknown =>
  value === null || value === undefined ? null : (JSON.parse(JSON.stringify(value)) as unknown);

// ---------------------------------------------------------------- cell editor

/** What tells two values of an editor apart, for "was anything changed". */
function valueKey(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return `date:${value.getTime()}`;
  return `${typeof value}:${String(value)}`;
}

/**
 * The control of `editor: { kind: 'custom', name }`. The editing layer keeps everything it does
 * for any editor (the box inside the active cell, Enter, Tab and Escape, commit when focus
 * leaves, the validation message, the write and its undo step); the component draws the control
 * and says what value it holds. The layer's own input stays in the box, out of sight, as the
 * thing the layer focuses: focus that lands on it is passed on to the component.
 */
export function customEditorWidget(ctx: WidgetContext): EditorWidget | null {
  const ref = ctx.spec.extra ? ctx.spec.extra.custom : null;
  if (!ref) return null;
  const host = ctx.host;
  const col = ctx.col;
  const grid = host.element as HTMLElement & { stopEditing(cancel?: boolean): boolean };
  const components = gridComponents(grid);
  const element = h('div', 'editor-custom', {
    part: 'editor-custom',
    role: 'group',
    'aria-label': col.header || col.id,
    tabindex: '-1',
  });
  const input = ctx.input;
  let closed = false;
  let placed = false;
  let initial: string | null = null;
  let last: unknown;

  const onInputFocus = (event: FocusEvent) => {
    if (!mounted || !mounted.alive) return;
    // The layer took the focus back from the component (after a paint, say): it returns to the
    // control that had it.
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && element.contains(from) && from.isConnected) {
      from.focus({ preventScroll: true });
      return;
    }
    focusIn();
  };
  const restore = () => {
    if (!placed) return;
    placed = false;
    element.remove();
    input.removeEventListener('focus', onInputFocus);
    input.removeAttribute('tabindex');
    input.removeAttribute('aria-hidden');
    ctx.box.classList.remove('custom');
  };
  const mounted: Mounted | null = components.mount(
    'editor',
    ref.name,
    `column "${col.id}".editor`,
    element,
    (action) => ({
      params: clone(ref.params),
      value: ctx.value,
      text: host.text(ctx.source, col),
      rowId: host.source.rowId(ctx.source),
      columnId: col.id,
      header: col.header || col.id,
      typed: ctx.typed ?? null,
      commit: action(() => ctx.commit()),
      cancel: action(() => void grid.stopEditing(true)),
    }),
    () => {
      // The component threw after it was shown: the edit ends without a change, and the next
      // one gets the editor of the column's type.
      restore();
      components.editor = null;
      queueMicrotask(() => {
        if (!closed) grid.stopEditing(true);
      });
    },
  );
  if (!mounted) return null;

  function focusIn(): void {
    const m = mounted as Mounted;
    if (m.has('focus')) {
      m.call('focus');
      return;
    }
    (focusables(element)[0] ?? element).focus({ preventScroll: true });
  }

  placed = true;
  ctx.box.classList.add('custom');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.addEventListener('focus', onInputFocus);
  ctx.box.insertBefore(element, input.nextSibling);

  const data = host.source;
  components.editor = {
    mounted,
    refresh() {
      // The cell's value changed under the open editor (an edit from code, new data for the row).
      if (!mounted.alive || host.source !== data) return;
      const now = host.value(ctx.source, col);
      if (valueKey(now) === valueKey(mounted.context.value)) return;
      mounted.context.value = now;
      mounted.context.text = host.text(ctx.source, col);
      mounted.update();
    },
  };

  const read = (): string => {
    if (!mounted.alive) return initial ?? '';
    const result = mounted.call('value');
    if (!result.ok) return initial ?? '';
    last = result.value;
    return valueKey(last);
  };

  return {
    raw() {
      const key = read();
      if (initial === null) initial = key;
      return key;
    },
    parse(): Parsed {
      const value = last;
      const scalar =
        value === null ||
        value === undefined ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        typeof value === 'bigint' ||
        value instanceof Date;
      if (!scalar) return { ok: false, message: host.msg('editCustomInvalid') };
      // The rules of the column's editor description, as for a pasted value.
      const checked = host.checkUserEdit({
        source: ctx.source,
        col,
        value: value ?? null,
        text:
          value === null || value === undefined
            ? ''
            : value instanceof Date
              ? value.toISOString()
              : String(value),
      });
      return checked.ok
        ? { ok: true, value: checked.value }
        : { ok: false, message: checked.message };
    },
    // What was typed on the cell is in the context (`typed`) when the component is created.
    seed: () => true,
    close() {
      closed = true;
      if (components.editor && components.editor.mounted === mounted) components.editor = null;
      mounted.destroy();
      restore();
    },
  };
}

// ---------------------------------------------------------------- filter panel

interface FilterGrid extends HTMLElement {
  filters: Record<string, AeGridFilter>;
}

/**
 * The filter panel of a column with `filterPanel: { kind: 'custom', name }`. The component draws
 * the controls and calls `apply(model, filter)`; what filters the rows is `filter`, a built-in
 * filter. When the component fails later, the built-in panel takes its place where it stands.
 */
export function customFilterPanel(host: GridHost, options: FilterPanelOptions): FilterPanel | null {
  const col = options.col;
  const ref: ComponentRef | null = col.filterPanel ?? null;
  if (!ref) return null;
  const grid = host.element as FilterGrid;
  const components = gridComponents(grid);
  const el = h('div', 'filter-panel filter-custom', { part: 'filter-panel' });
  const title = h(
    'div',
    'popup-title',
    { part: 'popup-title' },
    options.msg('filterTitle', { column: col.header || col.id }),
  );
  const element = h('div', 'filter-custom-body', { part: 'filter-custom', tabindex: '-1' });
  let fallback: FilterPanel | null = null;

  const state = (current: AeGridFilter | undefined) => ({
    model:
      current && current.kind === 'custom' && current.name === ref.name
        ? clone(current.model)
        : null,
    filter: current && current.kind !== 'invalid' ? clone(builtInFilter(current)) : null,
  });

  const onFilter = () => {
    if (!mounted || !mounted.alive) return;
    const next = state(grid.filters[col.id]);
    if (JSON.stringify(next) === JSON.stringify(shown)) return;
    shown = next;
    Object.assign(mounted.context, next);
    mounted.update();
  };
  let shown = state(options.current);
  const mounted: Mounted | null = components.mount(
    'filter',
    ref.name,
    `column "${col.id}".filterPanel`,
    element,
    (action) => ({
      params: clone(ref.params),
      columnId: col.id,
      column: { id: col.id, header: col.header || col.id, type: col.type },
      ...shown,
      apply: action((model: unknown, filter: unknown) => {
        options.apply({ kind: 'custom', name: ref.name, model, filter } as AeGridFilter);
      }),
      clear: action(() => options.apply(null)),
      close: action(() => options.close()),
    }),
    () => {
      // It threw after it was shown: the built-in panel, in the same place.
      grid.removeEventListener('ae-grid-filter', onFilter);
      fallback = buildFilterPanel({
        ...options,
        current: grid.filters[col.id],
        custom: undefined,
      });
      el.replaceChildren(fallback.el);
      el.className = 'filter-custom-host';
      el.removeAttribute('part');
      options.resized();
    },
  );
  if (!mounted) return null;
  el.append(title, element);
  // The filter changed elsewhere (another panel, `grid.filters`, a view) while this one is open.
  grid.addEventListener('ae-grid-filter', onFilter);
  return {
    el,
    focus() {
      if (fallback) fallback.focus();
      else (focusables(element)[0] ?? element).focus({ preventScroll: true });
    },
    flush() {
      fallback?.flush();
    },
    release() {
      grid.removeEventListener('ae-grid-filter', onFilter);
      mounted.destroy();
      fallback?.release?.();
    },
    live: () => mounted.alive,
  };
}

// ---------------------------------------------------------------- tool panel

/** A custom panel of the side bar, as the side bar holds its panels. Null: no such panel now. */
export function customToolPanel(
  host: GridHost,
  ref: ComponentRef,
  id: string,
  close: () => void,
): ToolPanel | null {
  const components = gridComponents(host.element);
  const el = h('div', 'side-custom', { part: 'side-custom', tabindex: '-1' });
  let gone = false;
  const mounted = components.mount(
    'toolPanel',
    ref.name,
    'sideBar.panels',
    el,
    (action) => ({ params: clone(ref.params), id, close: action(close) }),
    () => {
      // No built-in panel stands in for it: the side bar closes it and drops its tab.
      gone = true;
      queueMicrotask(() => components.onChange?.());
    },
  );
  if (!mounted) return null;
  return {
    el,
    refresh() {
      if (!gone) mounted.update();
    },
    release() {
      mounted.destroy();
    },
  };
}

/** Whether the custom panels of a side bar can be shown now (their tabs exist only then). */
export function toolPanelAvailable(host: GridHost, ref: ComponentRef): boolean {
  return gridComponents(host.element).available('toolPanel', ref.name, 'sideBar.panels');
}

/** What the side bar compares to know that its custom panels must be looked at again. */
export function componentsVersion(host: GridHost): number {
  return gridComponents(host.element).versionOf('toolPanel', 'filter');
}

// ---------------------------------------------------------------- context menu item

export interface MenuContentInfo {
  id: string;
  label: string;
  disabled: boolean;
  target: AeGridContextMenuTarget;
  /** Choose the item as Enter does. */
  choose(): void;
  /** Close the menu; focus returns to the cell. */
  close(): void;
}

/**
 * The content of a menu item with `content: { kind: 'custom', name }`: what `MenuEntry.fill`
 * calls with the item's element. The label stays the item's name (and what type-ahead reads); it
 * is only hidden while the component shows. Returns the function that releases the component.
 */
export function menuItemContent(
  host: GridHost,
  ref: ComponentRef,
  info: MenuContentInfo,
): (item: HTMLElement) => (() => void) | null {
  return (item) => {
    const label = item.querySelector<HTMLElement>('.menu-label');
    const element = h('span', 'menu-custom', { part: 'menu-custom' });
    const restore = () => {
      element.remove();
      if (label) label.hidden = false;
      item.removeAttribute('aria-label');
    };
    const mounted = gridComponents(host.element).mount(
      'menuItem',
      ref.name,
      `contextMenu item "${info.id}"`,
      element,
      (action) => ({
        params: clone(ref.params),
        id: info.id,
        label: info.label,
        disabled: info.disabled,
        target: clone(info.target),
        choose: action(() => {
          if (!info.disabled) info.choose();
        }),
        close: action(() => info.close()),
      }),
      restore,
    );
    if (!mounted) return null;
    // The item is the one stop of the menu's keyboard order; its name is the label.
    item.setAttribute('aria-label', info.label);
    if (label) label.hidden = true;
    item.insertBefore(element, label ? label.nextSibling : null);
    untab(element);
    return () => {
      mounted.destroy();
      restore();
    };
  };
}
