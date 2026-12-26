/**
 * Column groups slice: `grid.columnGroups` as a multi-row header.
 *
 * The model (validated groups, the ancestry of every column, which groups are collapsed) works
 * without a rendered grid; the element reaches it through `ColumnGroupsLayer`. Once connected the
 * layer renders one `role="row"` per group level above the column header row, with one
 * `columnheader` per maximal run of adjacent columns of the same group inside one pinned region.
 * See INTERNALS.md, "Column groups".
 */
import type {
  AeGridChangeSource,
  AeGridColumnGroup,
  AeGridColumnGroupToggleEventDetail,
} from '../types.js';
import { announce } from './announce.js';
import { MAX_COLUMNS } from './columns.js';
import type {
  CellRef,
  Col,
  ColumnGroupRef,
  ColumnLayout,
  GeneratedHeaderGroups,
  GridHost,
  GridLayer,
  LaidCol,
} from './contracts.js';
import { REGION_CENTER, REGION_LEFT } from './contracts.js';
import { orderChildren } from './dom-order.js';
import { describe, warn } from './warn.js';

/** Deepest nesting of column groups; deeper groups are ignored. */
export const MAX_GROUP_DEPTH = 5;
/** Most groups kept from one `columnGroups` assignment. */
export const MAX_COLUMN_GROUPS = 500;
const MAX_TEXT = 200;
/** Entries of `children` and `collapsedShows` looked at in one assignment, over all groups. */
const MAX_ENTRIES = 3 * MAX_COLUMNS;
/** Pixels of the unpinned region rendered beyond the visible part. */
const OVERSCAN = 300;

interface GroupNode extends ColumnGroupRef {
  readonly level: number;
  readonly parent: GroupNode | null;
  readonly collapsible: boolean;
  /** Columns that stay while the group is collapsed (ids as given, restricted to its columns). */
  readonly shows: ReadonlySet<string>;
  /** Ids of every column below the group, in definition order. */
  readonly columns: string[];
  readonly json: AeGridColumnGroup;
}

/** A header cell: adjacent columns of one group in one region. */
interface Run {
  key: string;
  node: GroupNode;
  level: number;
  region: 0 | 1 | 2;
  first: LaidCol;
  last: LaidCol;
  /** Inline-start offset inside the region, and width. */
  x: number;
  width: number;
  /** Header rows the cell covers: down to the column header row when nothing deeper is below it. */
  rowSpan: number;
}

interface CellParts {
  el: HTMLElement;
  label: HTMLElement;
  text: Text;
  run: Run;
}

interface RowParts {
  el: HTMLElement;
  pinStart: HTMLElement;
  pinEnd: HTMLElement;
  fillStart: HTMLElement | null;
  fillEnd: HTMLElement | null;
}

/** What the element reaches of this layer; everything works before the grid has rendered. */
export interface ColumnGroupsLayer extends GridLayer {
  /** Called with the detail of every effective collapse or expand. */
  onToggle: ((detail: AeGridColumnGroupToggleEventDetail) => void) | null;
  setGroups(input: unknown): void;
  /**
   * The header groups of generated columns (pivot mode). While the source answers, its groups
   * are what the header rows show and what `pathOf` reports, and `columnGroups` (which names the
   * application's columns, none of which is on display then) waits; it is back as soon as the
   * source answers null. Generated groups cannot be collapsed and are not part of the view.
   */
  setGenerated(source: (() => GeneratedHeaderGroups | null) | null): void;
  /** The validated groups as JSON. */
  groups(): AeGridColumnGroup[];
  pathOf(columnId: string): readonly ColumnGroupRef[];
  /** Columns hidden by collapsed groups, given the columns that are not hidden, in display order. */
  suppressed(shown: readonly Col[]): ReadonlySet<string>;
  setCollapsed(groupId: unknown, collapsed: boolean, source: AeGridChangeSource): boolean;
  collapsedIds(): string[];
}

const NONE: ReadonlySet<string> = new Set();
const NO_PATH: readonly GroupNode[] = [];

function element(tag: string, className: string, attributes?: Record<string, string>): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (attributes)
    for (const name of Object.keys(attributes)) el.setAttribute(name, attributes[name]);
  return el;
}

export function columnGroupsLayer(): ColumnGroupsLayer {
  let host: GridHost | null = null;
  let roots: AeGridColumnGroup[] = [];
  let nodes = new Map<string, GroupNode>();
  let paths = new Map<string, GroupNode[]>();
  /** Ids of collapsed groups as requested; ids that match no collapsible group have no effect. */
  let collapsed = new Set<string>();
  /** Bumps when the groups or the collapsed set change. */
  let version = 0;
  /** Header groups of generated columns: see `ColumnGroupsLayer.setGenerated`. */
  let generated: (() => GeneratedHeaderGroups | null) | null = null;
  let generatedToken: unknown = null;
  let generatedPaths = new Map<string, readonly GroupNode[]>();
  let generatedNodes = new WeakMap<ColumnGroupRef, GroupNode>();

  /** The generated groups in force, with the caches of an earlier answer dropped. */
  function generatedNow(): GeneratedHeaderGroups | null {
    const now = generated ? generated() : null;
    const token = now ? now.token : null;
    if (token !== generatedToken) {
      generatedToken = token;
      generatedPaths = new Map();
      generatedNodes = new WeakMap();
      version++;
    }
    return now;
  }

  /** The groups above a column, outermost first: generated ones while there are such. */
  function pathFor(columnId: string): readonly GroupNode[] {
    const now = generatedNow();
    if (!now) return paths.get(columnId) ?? NO_PATH;
    let path = generatedPaths.get(columnId);
    if (!path) {
      path = now.pathOf(columnId).map((ref, level) => {
        let node = generatedNodes.get(ref);
        if (!node) {
          node = {
            id: ref.id,
            header: ref.header,
            level,
            parent: null,
            collapsible: false,
            shows: NONE,
            columns: [],
            json: { id: ref.id, children: [] },
          };
          generatedNodes.set(ref, node);
        }
        return node;
      });
      generatedPaths.set(columnId, path);
    }
    return path;
  }

  // ---------------------------------------------------------------- model

  function setGroups(input: unknown): void {
    roots = [];
    nodes = new Map();
    paths = new Map();
    version++;
    if (input === undefined || input === null) return;
    if (!Array.isArray(input)) {
      warn('columnGroups must be an array of groups and was ignored');
      return;
    }
    let budget = MAX_ENTRIES;
    let tooDeep = false;
    let tooMany = false;
    const text = (value: unknown): string =>
      typeof value === 'string'
        ? value.slice(0, MAX_TEXT)
        : typeof value === 'number' && Number.isFinite(value)
          ? String(value)
          : '';
    // Depth is capped, so the recursion is bounded however the input is nested (or cyclic).
    const read = (raw: unknown, parent: GroupNode | null, level: number): GroupNode | null => {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`columnGroups: ${describe(raw)} is not a group and was ignored`);
        return null;
      }
      if (level >= MAX_GROUP_DEPTH) {
        tooDeep = true;
        return null;
      }
      if (nodes.size >= MAX_COLUMN_GROUPS) {
        tooMany = true;
        return null;
      }
      const source = raw as Record<string, unknown>;
      const id = text(source.id);
      if (!id) {
        warn('columnGroups: a group without an id was ignored');
        return null;
      }
      if (nodes.has(id)) {
        warn(`columnGroups: the group id "${id}" is used twice; the second group was ignored`);
        return null;
      }
      const json: AeGridColumnGroup = { id, header: text(source.header) || id, children: [] };
      if (source.collapsible !== undefined) {
        if (source.collapsible === true) json.collapsible = true;
        else if (source.collapsible !== false) {
          warn(`columnGroups: "${id}".collapsible must be a boolean`);
        }
      }
      const shows = new Set<string>();
      const node: GroupNode = {
        id,
        header: json.header as string,
        level,
        parent,
        collapsible: json.collapsible === true,
        shows,
        columns: [],
        json,
      };
      nodes.set(id, node);
      const children = Array.isArray(source.children) ? source.children : [];
      if (!Array.isArray(source.children) && source.children !== undefined) {
        warn(`columnGroups: "${id}".children must be an array`);
      }
      for (const child of children) {
        if (--budget < 0) break;
        if (child !== null && typeof child === 'object') {
          const sub = read(child, node, level + 1);
          if (sub) json.children.push(sub.json);
          continue;
        }
        const columnId = text(child);
        if (!columnId) {
          warn(`columnGroups: "${id}" has a child that is neither a column id nor a group`);
        } else if (paths.has(columnId)) {
          warn(`columnGroups: column "${columnId}" is in two groups; the first one is used`);
        } else {
          const path: GroupNode[] = [];
          for (let up: GroupNode | null = node; up; up = up.parent) {
            path.unshift(up);
            up.columns.push(columnId);
          }
          paths.set(columnId, path);
          json.children.push(columnId);
        }
      }
      if (Array.isArray(source.collapsedShows)) {
        const own = new Set(node.columns);
        const list: string[] = [];
        for (const entry of source.collapsedShows) {
          if (--budget < 0) break;
          const columnId = text(entry);
          if (own.has(columnId) && !shows.has(columnId)) {
            shows.add(columnId);
            list.push(columnId);
          } else if (!own.has(columnId)) {
            warn(
              `columnGroups: "${id}".collapsedShows names ${describe(entry)}, not one of its columns`,
            );
          }
        }
        if (list.length) json.collapsedShows = list;
      } else if (source.collapsedShows !== undefined) {
        warn(`columnGroups: "${id}".collapsedShows must be an array of column ids`);
      }
      return node;
    };
    for (const raw of input) {
      if (--budget < 0) break;
      const node = read(raw, null, 0);
      if (node) roots.push(node.json);
    }
    if (tooDeep)
      warn(`columnGroups nest deeper than ${MAX_GROUP_DEPTH} levels; deeper groups were ignored`);
    if (tooMany)
      warn(`columnGroups has more than ${MAX_COLUMN_GROUPS} groups; the rest were ignored`);
    if (budget < 0) warn('columnGroups has too many entries; the rest were ignored');
  }

  const isCollapsed = (node: GroupNode) => node.collapsible && collapsed.has(node.id);

  function suppressed(shown: readonly Col[]): ReadonlySet<string> {
    if (collapsed.size === 0 || nodes.size === 0) return NONE;
    let any = false;
    for (const id of collapsed) {
      const node = nodes.get(id);
      if (node && node.collapsible) {
        any = true;
        break;
      }
    }
    if (!any) return NONE;
    // Per collapsed group: its first shown column, and whether one of `collapsedShows` is shown.
    const first = new Map<GroupNode, string>();
    const named = new Set<GroupNode>();
    for (const col of shown) {
      const path = paths.get(col.id);
      if (!path) continue;
      for (const node of path) {
        if (!isCollapsed(node)) continue;
        if (!first.has(node)) first.set(node, col.id);
        if (node.shows.has(col.id)) named.add(node);
      }
    }
    if (first.size === 0) return NONE;
    const out = new Set<string>();
    const kept = new Set<GroupNode>();
    for (const col of shown) {
      const path = paths.get(col.id);
      if (!path) continue;
      let keep = true;
      for (const node of path) {
        if (!isCollapsed(node)) continue;
        if (named.has(node) ? !node.shows.has(col.id) : first.get(node) !== col.id) keep = false;
      }
      if (keep) for (const node of path) kept.add(node);
      else out.add(col.id);
    }
    // A group collapsed inside a collapsed group can take the outer group's column away; a group
    // with columns never disappears altogether.
    for (const [node, columnId] of first) {
      if (!kept.has(node)) out.delete(columnId);
    }
    return out;
  }

  function collapsedIds(): string[] {
    const out: string[] = [];
    for (const id of collapsed) {
      const node = nodes.get(id);
      if (node && node.collapsible) out.push(id);
    }
    return out;
  }

  function setCollapsed(groupId: unknown, next: boolean, source: AeGridChangeSource): boolean {
    const node = typeof groupId === 'string' ? nodes.get(groupId) : undefined;
    if (!node) {
      warn(`setColumnGroupCollapsed: unknown column group ${describe(groupId)}`);
      return false;
    }
    if (!node.collapsible) {
      warn(`setColumnGroupCollapsed: the column group "${node.id}" is not collapsible`);
      return false;
    }
    if (collapsed.has(node.id) === next) return false;
    if (next) collapsed.add(node.id);
    else collapsed.delete(node.id);
    version++;
    api.onToggle?.({
      groupId: node.id,
      collapsed: next,
      collapsedColumnGroups: collapsedIds(),
      source,
    });
    return true;
  }

  // ---------------------------------------------------------------- rendering

  let header: HTMLElement | null = null;
  let rowHeight = 0;
  const rowParts: RowParts[] = [];
  const cells = new Map<string, CellParts>();
  /** Runs per level, in visual order (which is `LaidCol.index` order). */
  let runs: Run[][] = [];
  let runsKey = '';
  let renderKey = '';
  /** The run whose cell has focus stays rendered. */
  let focusKey: string | null = null;
  /** The column vertical movement returns to. */
  let navColumn: string | null = null;
  /** Focus is being moved to another group cell. */
  let moving = false;

  const grid = () =>
    (host as GridHost).element as HTMLElement & {
      headerHeight: number;
      scrollToColumn(columnId: string): void;
    };
  const isRtl = () => getComputedStyle((host as GridHost).element).direction === 'rtl';

  /** Group cells of the current layout. */
  function computeRuns(layout: ColumnLayout): void {
    // Before the key: a change of the generated groups bumps `version`.
    generatedNow();
    const key = `${layout.version}|${version}`;
    if (key === runsKey) return;
    runsKey = key;
    runs = [];
    if (nodes.size === 0 && !generatedNow()) return;
    const counts = new Map<string, number>();
    const regions = [layout.left, layout.center, layout.right];
    for (let region = 0; region < 3; region++) {
      const cols = regions[region];
      const open: Array<Run | null> = [];
      for (const laid of cols) {
        const path = pathFor(laid.col.id);
        for (let level = 0; level < Math.max(path.length, open.length); level++) {
          const node = path[level];
          const current = open[level] ?? null;
          if (current && current.node === node) {
            current.last = laid;
            current.width = laid.x + laid.width - current.x;
            // Something deeper lies under the cell: it keeps to its own row.
            if (path.length > level + 1) current.rowSpan = 1;
            continue;
          }
          open[level] = null;
          if (!node) continue;
          const tag = `${level}|${node.id}|${region}`;
          const ordinal = counts.get(tag) ?? 0;
          counts.set(tag, ordinal + 1);
          const run: Run = {
            key: `${tag}|${ordinal}`,
            node,
            level,
            region: region as 0 | 1 | 2,
            first: laid,
            last: laid,
            x: laid.x,
            width: laid.width,
            rowSpan: path.length > level + 1 ? 1 : 0,
          };
          open[level] = run;
          (runs[level] ??= []).push(run);
        }
      }
    }
    const depth = runs.length;
    for (let level = 0; level < depth; level++) {
      runs[level] ??= [];
      // 0 marked "nothing deeper": such a cell reaches down to the column header row.
      for (const run of runs[level]) if (run.rowSpan === 0) run.rowSpan = depth - level;
    }
  }

  /** The run that covers a column at a level, or null. */
  function runAt(level: number, columnIndex: number): Run | null {
    const list = runs[level];
    if (!list) return null;
    let lo = 0;
    let hi = list.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const run = list[mid];
      if (columnIndex < run.first.index) hi = mid - 1;
      else if (columnIndex > run.last.index) lo = mid + 1;
      else return run;
    }
    return null;
  }

  function createRow(level: number): RowParts {
    const el = element('div', 'header-group-row', { role: 'row', part: 'header-group-row' });
    const pinStart = element('div', 'header-group-pin header-group-pin-start', {
      role: 'presentation',
    });
    const pinEnd = element('div', 'header-group-pin header-group-pin-end', {
      role: 'presentation',
    });
    let fillStart: HTMLElement | null = null;
    let fillEnd: HTMLElement | null = null;
    if (level === 0) {
      // One backdrop per pinned region for all group rows, so unpinned cells pass under it.
      fillStart = element('div', 'header-group-fill header-group-fill-start', {
        role: 'presentation',
      });
      fillEnd = element('div', 'header-group-fill header-group-fill-end', { role: 'presentation' });
      el.append(fillStart, pinStart, pinEnd, fillEnd);
    } else {
      el.append(pinStart, pinEnd);
    }
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('click', onClick);
    el.addEventListener('pointerdown', stop);
    el.addEventListener('dblclick', stop);
    el.addEventListener('focusin', onFocusIn);
    el.addEventListener('focusout', onFocusOut);
    return { el, pinStart, pinEnd, fillStart, fillEnd };
  }

  function createCell(run: Run): CellParts {
    const el = element('div', 'header-group-cell', {
      role: 'columnheader',
      part: 'header-group-cell',
      tabindex: '-1',
    });
    const label = element('span', 'header-group-label', { part: 'header-group-label' });
    const toggle = element('span', 'header-group-toggle', {
      part: 'header-group-toggle',
      'aria-hidden': 'true',
    });
    const text = document.createTextNode('');
    label.append(toggle, text);
    el.appendChild(label);
    return { el, label, text, run };
  }

  function placeCell(parts: CellParts, run: Run, layout: ColumnLayout): void {
    const { el } = parts;
    parts.run = run;
    const node = run.node;
    const height = run.rowSpan * rowHeight;
    let style = `width:${run.width}px;height:${height}px;`;
    if (run.region === REGION_CENTER) style += `inset-inline-start:${layout.leftWidth + run.x}px;`;
    else if (run.region === REGION_LEFT) style += `inset-inline-start:${run.x}px;`;
    else style += `inset-inline-end:${layout.rightWidth - run.x - run.width}px;`;
    if (el.style.cssText !== style) el.style.cssText = style;
    const set = (name: string, value: string | null) => {
      if (value === null) {
        if (el.hasAttribute(name)) el.removeAttribute(name);
      } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    };
    set('aria-colindex', String(run.first.index + 1));
    set('aria-colspan', String(run.last.index - run.first.index + 1));
    set('aria-rowspan', run.rowSpan > 1 ? String(run.rowSpan) : null);
    set('data-group-id', node.id);
    set('aria-expanded', node.collapsible ? String(!isCollapsed(node)) : null);
    el.classList.toggle('collapsible', node.collapsible);
    el.classList.toggle('center', run.region === REGION_CENTER);
    if (parts.text.data !== node.header) parts.text.data = node.header;
    // Named by its text alone, like a column header: a tooltip shown inside the cell is its
    // description (row-features.ts) and must not be read as part of the name.
    set('aria-label', node.header || null);
  }

  function removeRows(): void {
    for (const parts of rowParts) parts.el.remove();
    rowParts.length = 0;
    cells.clear();
    renderKey = '';
  }

  function render(): void {
    const h = host as GridHost;
    if (!header) return;
    const layout = h.layout;
    computeRuns(layout);
    const depth = runs.length;
    const height = grid().headerHeight;
    // The column header row is the last of the header rows.
    h.setHeaderRows(depth + 1);
    if (depth === 0) {
      if (rowParts.length) removeRows();
      return;
    }
    // Which unpinned cells are in sight.
    const from = h.scrollX - OVERSCAN;
    const to = h.scrollX + h.viewportWidth - layout.leftWidth - layout.rightWidth + OVERSCAN;
    let key = `${runsKey}|${height}|${focusKey}`;
    const windows: Array<[number, number]> = [];
    for (let level = 0; level < depth; level++) {
      const list = runs[level];
      let first = list.length;
      let last = -1;
      for (let i = 0; i < list.length; i++) {
        const run = list[i];
        if (run.region !== REGION_CENTER) continue;
        if (run.x + run.width < from) continue;
        if (run.x > to) break;
        if (i < first) first = i;
        last = i;
      }
      if (last < first && list.length > 0 && list.every((run) => run.region === REGION_CENTER)) {
        // No cell of this level is near the viewport. A row must own a cell (ARIA), so the one
        // nearest to the viewport stays rendered.
        let nearest = list.length - 1;
        for (let i = 0; i < list.length; i++) {
          if (list[i].x > to) {
            nearest = i;
            break;
          }
        }
        first = last = nearest;
      }
      windows.push([first, last]);
      key += `|${first}-${last}`;
    }
    if (key === renderKey) return;
    renderKey = key;
    rowHeight = height;

    while (rowParts.length > depth) (rowParts.pop() as RowParts).el.remove();
    const columnHeaderRow = header.querySelector(':scope > .header-row');
    while (rowParts.length < depth) {
      const parts = createRow(rowParts.length);
      rowParts.push(parts);
      header.insertBefore(parts.el, columnHeaderRow);
    }
    h.overlay.style.setProperty('--_ghr', `${height}px`);
    h.overlay.style.setProperty('--_lw', `${layout.leftWidth}px`);
    const wanted = new Set<string>();
    for (let level = 0; level < depth; level++) {
      const parts = rowParts[level];
      parts.el.setAttribute('aria-rowindex', String(level + 1));
      parts.el.style.width = `${layout.totalWidth}px`;
      if (parts.fillStart && parts.fillEnd) {
        parts.fillStart.style.cssText = `--_w:${layout.leftWidth}px;--_h:${depth * height}px`;
        parts.fillEnd.style.cssText = `--_w:${layout.rightWidth}px;--_h:${depth * height}px`;
      }
      const [first, last] = windows[level];
      const list = runs[level];
      // The cells of the row per region, in the order they are shown in.
      const start: HTMLElement[] = [];
      const middle: HTMLElement[] = [];
      const end: HTMLElement[] = [];
      for (let i = 0; i < list.length; i++) {
        const run = list[i];
        const inSight = run.region !== REGION_CENTER || (i >= first && i <= last);
        if (!inSight && run.key !== focusKey) continue;
        wanted.add(run.key);
        let cell = cells.get(run.key);
        if (!cell) {
          cell = createCell(run);
          cells.set(run.key, cell);
        }
        placeCell(cell, run, layout);
        (run.region === REGION_CENTER ? middle : run.region === REGION_LEFT ? start : end).push(
          cell.el,
        );
      }
      // Runs are listed region by region from the inline start, and that is the order the cells
      // have in the document, also after columns were moved, hidden or scrolled back in: a
      // cell is inserted where it belongs, and one that holds the focus is never re-inserted.
      orderChildren(parts.pinStart, start);
      orderChildren(parts.el, middle, parts.pinEnd);
      orderChildren(parts.pinEnd, end);
    }
    let lostFocus = false;
    for (const [cellKey, cell] of cells) {
      if (wanted.has(cellKey)) continue;
      if (cell.el.matches(':focus')) lostFocus = true;
      cell.el.remove();
      cells.delete(cellKey);
    }
    if (lostFocus && !moving) {
      // The group cell that had focus is gone (its columns were hidden or regrouped): focus goes
      // to the active cell, where it is, rather than to the document.
      focusKey = null;
      swapTabStop(null);
      const active = h.active;
      if (active) h.setActive(active.row, active.col.col.id, true, false);
    }
  }

  // ---------------------------------------------------------------- focus and keys

  /** The grid is one tab stop: while a group cell has focus it is that stop. */
  function swapTabStop(cell: HTMLElement | null): void {
    const h = host as GridHost;
    const active = h.active;
    const activeEl = active ? h.cellElement(active.row, active.col.col.id) : null;
    for (const parts of cells.values()) {
      const tab = parts.el === cell ? 0 : -1;
      if (parts.el.tabIndex !== tab) parts.el.tabIndex = tab;
    }
    if (activeEl) activeEl.tabIndex = cell ? -1 : 0;
  }

  function onFocusIn(event: FocusEvent): void {
    const target = event.target as HTMLElement;
    const parts = partsOf(target);
    if (!parts) return;
    focusKey = parts.run.key;
    if (navColumn === null || !covers(parts.run, navColumn)) navColumn = parts.run.first.col.id;
    swapTabStop(parts.el);
  }

  function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof HTMLElement && partsOf(next)) return;
    focusKey = null;
    swapTabStop(null);
  }

  function partsOf(el: HTMLElement): CellParts | null {
    const id = el.getAttribute('data-group-id');
    if (id === null) return null;
    for (const parts of cells.values()) if (parts.el === el) return parts;
    return null;
  }

  function covers(run: Run, columnId: string): boolean {
    const laid = (host as GridHost).layout.byId.get(columnId);
    return !!laid && laid.index >= run.first.index && laid.index <= run.last.index;
  }

  function focusRun(run: Run, columnId: string): void {
    navColumn = columnId;
    focusKey = run.key;
    // The cell focus comes from may scroll out of the rendered columns on the way.
    moving = true;
    if (run.region === REGION_CENTER) grid().scrollToColumn(columnId);
    renderKey = '';
    render();
    moving = false;
    cells.get(run.key)?.el.focus({ preventScroll: true });
  }

  /** Focus the header cell that covers a column at `level`, or the nearest one below it. */
  function focusAt(level: number, laid: LaidCol): void {
    const h = host as GridHost;
    const path = pathFor(laid.col.id);
    // A group that ends above `level` still covers it (its cell spans the rows below it).
    const at = Math.min(level, path.length - 1);
    const run = at >= 0 ? runAt(at, laid.index) : null;
    if (run) focusRun(run, laid.col.id);
    else h.setActive(-1, laid.col.id, true);
  }

  function toggle(node: GroupNode): void {
    const h = host as GridHost;
    if (!node.collapsible) return;
    const next = !isCollapsed(node);
    if (!setCollapsed(node.id, next, 'user')) return;
    const all = node.columns.length;
    if (next) {
      // What is shown is known once the layout is derived again.
      const shown = node.columns.filter((id) => h.layout.byId.has(id)).length;
      announce(h.msg('columnGroupCollapsed', { group: node.header, shown, count: all }));
    } else {
      announce(h.msg('columnGroupExpanded', { group: node.header }));
    }
  }

  function stop(event: Event): void {
    event.stopPropagation();
  }

  function onClick(event: MouseEvent): void {
    event.stopPropagation();
    const target = event.target as HTMLElement;
    if (!target.classList.contains('header-group-toggle')) return;
    const cell = target.closest('.header-group-cell') as HTMLElement | null;
    const parts = cell && partsOf(cell);
    if (!parts) return;
    cell?.focus({ preventScroll: true });
    toggle(parts.run.node);
  }

  function onKeyDown(event: KeyboardEvent): void {
    const h = host as GridHost;
    const parts = partsOf(event.target as HTMLElement);
    if (!parts) return;
    // Keys on a group cell are its own: the grid must not read them as the active cell's.
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const run = parts.run;
    const layout = h.layout;
    const nav = navColumn !== null && covers(run, navColumn) ? navColumn : run.first.col.id;
    const laid = layout.byId.get(nav) as LaidCol;
    const forward = isRtl() ? 'ArrowLeft' : 'ArrowRight';
    const backward = isRtl() ? 'ArrowRight' : 'ArrowLeft';
    switch (event.key) {
      case 'ArrowDown': {
        // To what lies under the cell above this column: a deeper group, or the column header.
        const below = pathFor(laid.col.id).length > run.level + 1;
        const next = below ? runAt(run.level + 1, laid.index) : null;
        if (next) focusRun(next, laid.col.id);
        else h.setActive(-1, laid.col.id, true);
        break;
      }
      case 'ArrowUp':
        if (run.level > 0) focusAt(run.level - 1, laid);
        break;
      case forward:
        if (run.last.index + 1 < layout.cols.length) {
          focusAt(run.level, layout.cols[run.last.index + 1]);
        }
        break;
      case backward:
        if (run.first.index > 0) focusAt(run.level, layout.cols[run.first.index - 1]);
        break;
      case 'Home':
        focusAt(run.level, layout.cols[0]);
        break;
      case 'End':
        focusAt(run.level, layout.cols[layout.cols.length - 1]);
        break;
      case 'Enter':
      case ' ':
        toggle(run.node);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const api: ColumnGroupsLayer = {
    name: 'column-groups',
    onToggle: null,
    setGroups,
    groups: () => JSON.parse(JSON.stringify(roots)) as AeGridColumnGroup[],
    pathOf: pathFor,
    setGenerated(source) {
      generated = source;
    },
    suppressed,
    setCollapsed,
    collapsedIds,

    connect(next) {
      host = next;
      header = next.overlay.querySelector('.header');
    },

    disconnect() {
      focusKey = null;
    },

    keydown(event: KeyboardEvent, active: CellRef | null) {
      // ArrowUp on a column header goes to the group above it.
      if (!host || !active || active.row !== -1 || event.key !== 'ArrowUp') return false;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
      const target = event.target as HTMLElement;
      if (target.getAttribute('role') !== 'columnheader') return false;
      const path = pathFor(active.col.col.id);
      if (path.length === 0) return false;
      computeRuns(host.layout);
      const run = runAt(path.length - 1, active.col.index);
      if (!run) return false;
      focusRun(run, active.col.col.id);
      return true;
    },

    afterPaint() {
      if (!host) return;
      if (nodes.size === 0 && rowParts.length === 0 && !generatedNow()) return;
      render();
      if (focusKey !== null) {
        // The renderer gave the active cell its tab stop back; a group cell still has focus.
        const cell = cells.get(focusKey);
        if (cell && cell.el.matches(':focus')) swapTabStop(cell.el);
      }
    },

    viewState() {
      const ids = collapsedIds();
      return ids.length ? { collapsedColumnGroups: ids } : {};
    },

    applyView(view) {
      const raw = view.collapsedColumnGroups;
      const next = new Set<string>();
      if (Array.isArray(raw)) {
        for (const id of raw.slice(0, MAX_COLUMN_GROUPS)) {
          if (typeof id === 'string') next.add(id.slice(0, MAX_TEXT));
        }
      } else if (raw !== undefined && raw !== null) {
        warn('view.collapsedColumnGroups must be an array of group ids and was ignored');
      }
      const same = next.size === collapsed.size && [...next].every((id) => collapsed.has(id));
      collapsed = next;
      if (!same) version++;
      return false;
    },
  };
  return api;
}
