/**
 * Side bar slice: the Columns tool panel. A searchable, windowed tree of the columns (column
 * groups are its branches) with a check mark per column, reordering by keyboard and by dragging,
 * and zones that drive the row groups (`grid.group`), the aggregates of columns and, when the
 * grid has one, the pivot columns. Every change goes through the same calls as the column menu,
 * so events and `grid.view` stay the single description of the state.
 */
import type { AeGridAggregate, AeGridGroupItem, AeGridPivot } from '../types.js';
import { announce } from './announce.js';
import { moveColumnBeside, setColumnsHidden } from './column-ops.js';
import type { Col, GridHost } from './contracts.js';
import type { MessageKey } from './messages.js';
import { h } from './popup.js';

/** A tool panel of the side bar. */
export interface ToolPanel {
  readonly el: HTMLElement;
  /** Bring the panel up to date with the grid. */
  refresh(): void;
  /** Release what must not outlive the document (a drag under way). */
  release(): void;
}

/** What the panel reads on the element; every change goes through `GridHost`. */
interface PanelGrid extends HTMLElement {
  group: AeGridGroupItem[];
  tree: unknown;
  pivot: AeGridPivot | null;
  remote: unknown;
}

interface TreeNode {
  key: string;
  /** Column id, or column group id. */
  id: string;
  group: boolean;
  label: string;
  level: number;
  parent: TreeNode | null;
  /** A group: the columns under this heading. */
  columns: string[];
  setSize: number;
  position: number;
}

const ROW = 28;
const OVERSCAN = 3;

const AGGREGATES: ReadonlyArray<readonly [AeGridAggregate, MessageKey]> = [
  ['sum', 'aggSum'],
  ['avg', 'aggAvg'],
  ['min', 'aggMin'],
  ['max', 'aggMax'],
  ['count', 'aggCount'],
  ['countDistinct', 'aggCountDistinct'],
  ['first', 'aggFirst'],
  ['last', 'aggLast'],
];

const numeric = (col: Col) => col.type === 'number' || col.type === 'boolean';

/**
 * Quick slice: grids whose pivot mode was turned on with the panel's switch. Such a pivot stays
 * when its last pivot column is removed (the switch is what ends it); a pivot that began with the
 * first pivot column ends with the last one, as before. Kept per grid, not per panel: the panel
 * is built again every time it is opened.
 */
const heldPivot = new WeakSet<HTMLElement>();

export function buildColumnsPanel(host: GridHost, prefix: string): ToolPanel {
  const grid = host.element as PanelGrid;
  const msg = host.msg;
  const el = h('div', 'tool-panel columns-panel', { part: 'side-panel-content' });
  const search = h('input', 'popup-input', {
    part: 'popup-input',
    type: 'search',
    placeholder: msg('chooserSearch'),
    'aria-label': msg('chooserSearch'),
  });
  const tree = h('div', 'side-tree', {
    part: 'side-tree',
    role: 'tree',
    tabindex: '0',
    'aria-label': msg('sideColumns'),
  });
  const sizer = h('div', 'side-tree-sizer', { role: 'none' });
  const indicator = h('div', 'side-drop', { 'aria-hidden': 'true' });
  indicator.hidden = true;
  tree.append(sizer, indicator);
  const hint = h('div', 'popup-note', { part: 'popup-note' }, msg('sideColumnsHint'));
  const zones = h('div', 'side-zones');
  // Quick slice: the top area. Pivot mode, every column at once, every group at once.
  const tools = h('div', 'side-tools', {
    part: 'side-tools',
    role: 'group',
    'aria-label': msg('sideColumnTools'),
  });
  const pivotSwitch = h('button', 'side-switch', {
    part: 'side-switch',
    type: 'button',
    role: 'switch',
    'aria-checked': 'false',
  });
  pivotSwitch.append(
    h('span', 'side-switch-track', { 'aria-hidden': 'true' }),
    h('span', 'side-switch-label', undefined, msg('sidePivotMode')),
  );
  const allBox = h('input', '', { type: 'checkbox' });
  const allField = h('label', 'popup-check side-all');
  allField.append(allBox, h('span', '', undefined, msg('sideAllColumns')));
  const foldAll = h('button', 'popup-button side-fold', { part: 'popup-button', type: 'button' });
  const toolRow = h('div', 'side-tools-row');
  // The button that expands or collapses all groups joins the row while there are groups.
  toolRow.append(allField);
  tools.append(pivotSwitch, toolRow);
  el.append(tools, search, tree, hint, zones);

  let all: TreeNode[] = [];
  let shown: TreeNode[] = [];
  const collapsed = new Set<string>();
  let activeKey = '';
  let hidden = new Set<string>();
  let drag: { id: string; target: string; after: boolean } | null = null;

  /** A column of the data by id, also while the generated columns of a pivot are on display. */
  const dataColumn = (id: string) => host.dataColumns().find((col) => col.id === id);
  const name = (id: string) => {
    const col = host.column(id) ?? dataColumn(id);
    return col ? col.header || col.id : id;
  };
  const dataColumns = () => {
    const out: Col[] = [];
    for (const id of host.columnState().columnOrder) {
      const col = host.column(id);
      if (col && !col.special) out.push(col);
    }
    return out;
  };

  // ------------------------------------------------------------ tree model

  /** The columns in display order, with a heading wherever a column group starts. */
  const rebuild = () => {
    const state = host.columnState();
    hidden = new Set(state.hidden);
    all = [];
    const open: TreeNode[] = [];
    let previous: readonly { id: string }[] = [];
    const runs = new Map<string, number>();
    for (const col of dataColumns()) {
      const path = host.columnGroupPath(col.id);
      let same = 0;
      while (same < path.length && same < previous.length && path[same].id === previous[same].id) {
        same++;
      }
      open.length = same;
      for (let level = same; level < path.length; level++) {
        const run = runs.get(path[level].id) ?? 0;
        runs.set(path[level].id, run + 1);
        const heading: TreeNode = {
          key: `g:${path[level].id}:${run}`,
          id: path[level].id,
          group: true,
          label: path[level].header || path[level].id,
          level: level + 1,
          parent: open[level - 1] ?? null,
          columns: [],
          setSize: 0,
          position: 0,
        };
        open.push(heading);
        all.push(heading);
      }
      previous = path;
      for (const heading of open) heading.columns.push(col.id);
      all.push({
        key: `c:${col.id}`,
        id: col.id,
        group: false,
        label: col.header || col.id,
        level: path.length + 1,
        parent: open[path.length - 1] ?? null,
        columns: [],
        setSize: 0,
        position: 0,
      });
    }
    filter();
  };

  /** The nodes on display: those the search keeps, outside collapsed branches. */
  const filter = () => {
    const text = search.value.trim().toLowerCase();
    let keep: Set<TreeNode> | null = null;
    if (text) {
      keep = new Set();
      for (const node of all) {
        if (node.group || !node.label.toLowerCase().includes(text)) continue;
        for (let at: TreeNode | null = node; at; at = at.parent) keep.add(at);
      }
    }
    shown = [];
    const counts = new Map<TreeNode | null, number>();
    for (const node of all) {
      if (keep && !keep.has(node)) continue;
      let folded = false;
      // A search shows what it found, whatever is collapsed.
      if (!keep) {
        for (let at = node.parent; at && !folded; at = at.parent) folded = collapsed.has(at.key);
      }
      const position = (counts.get(node.parent) ?? 0) + 1;
      counts.set(node.parent, position);
      node.position = position;
      if (!folded) shown.push(node);
    }
    for (const node of shown) node.setSize = counts.get(node.parent) ?? 1;
    if (!shown.some((node) => node.key === activeKey)) activeKey = shown[0]?.key ?? '';
    sizer.style.height = `${shown.length * ROW}px`;
    paint();
    syncTools();
  };

  // ------------------------------------------------------------ quick slice: the top area

  /** The columns "all" stands for: every column, or the ones a search found. */
  const reach = (): string[] => {
    const searching = search.value.trim() !== '';
    const out: string[] = [];
    for (const node of searching ? shown : all) if (!node.group) out.push(node.id);
    return out;
  };

  const headings = () => all.filter((node) => node.group);

  function syncTools(): void {
    const ids = reach();
    let visible = 0;
    for (const id of ids) if (!hidden.has(id)) visible++;
    allBox.checked = ids.length > 0 && visible === ids.length;
    allBox.indeterminate = visible > 0 && visible < ids.length;
    allBox.disabled = ids.length === 0;
    const groups = headings();
    const anyOpen = groups.some((node) => !collapsed.has(node.key));
    if (groups.length === 0) {
      // No column groups: there is no such button, shown or hidden, for anything to find.
      if (foldAll.isConnected) {
        const held = (el.getRootNode() as ShadowRoot).activeElement === foldAll;
        foldAll.remove();
        if (held) allBox.focus();
      }
    } else {
      foldAll.textContent = msg(anyOpen ? 'sideCollapseAll' : 'sideExpandAll');
      foldAll.setAttribute('aria-expanded', String(anyOpen));
      if (!foldAll.isConnected) toolRow.appendChild(foldAll);
    }
    const on = !!grid.pivot;
    if (!on) heldPivot.delete(grid);
    pivotSwitch.setAttribute('aria-checked', String(on));
    // A pivot is computed from all rows, which the grid does not have with server-side rows.
    const blocked = !!grid.remote;
    pivotSwitch.disabled = blocked;
    if (blocked) pivotSwitch.title = msg('sideNoPivotRemote');
    else pivotSwitch.removeAttribute('title');
  }

  allBox.addEventListener('change', () => {
    const show = allBox.checked;
    let ids = reach();
    if (!show) {
      // The grid keeps one column. When these are all it shows, the first of them stays.
      const mine = new Set(ids);
      const others = all.some((node) => !node.group && !mine.has(node.id) && !hidden.has(node.id));
      const keep = others ? undefined : ids.find((id) => !hidden.has(id));
      ids = ids.filter((id) => id !== keep);
    }
    const changed = setColumnsHidden(host, ids, !show, 'user');
    // One column always stays: the grid does not hide its last one.
    announce(
      changed.length === 0 && !show
        ? msg('lastColumn')
        : msg(show ? 'columnsShown' : 'columnsHidden', { count: changed.length }),
    );
    refresh();
  });

  foldAll.addEventListener('click', () => {
    const groups = headings();
    const anyOpen = groups.some((node) => !collapsed.has(node.key));
    for (const node of groups) {
      if (anyOpen) collapsed.add(node.key);
      else collapsed.delete(node.key);
    }
    announce(msg(anyOpen ? 'sideGroupsCollapsed' : 'sideGroupsExpanded'));
    filter();
  });

  pivotSwitch.addEventListener('click', () => {
    if (grid.pivot) {
      heldPivot.delete(grid);
      host.setPivot(null, 'user');
    } else {
      // Into pivot mode with what the rows are grouped and aggregated by; pivot columns follow.
      heldPivot.add(grid);
      host.setPivot(
        {
          rows: groups().map((item) => ({ column: item.column })),
          columns: [],
          values: values(),
        },
        'user',
      );
    }
    // The pivot layer announces what the grid shows now.
    refresh();
  });

  const checkedOf = (node: TreeNode): 'true' | 'false' | 'mixed' => {
    if (!node.group) return hidden.has(node.id) ? 'false' : 'true';
    let visible = 0;
    for (const id of node.columns) if (!hidden.has(id)) visible++;
    return visible === 0 ? 'false' : visible === node.columns.length ? 'true' : 'mixed';
  };

  const domId = (node: TreeNode) => `${prefix}-${node.key.replace(/[^\w-]/g, '_')}`;

  const paint = () => {
    const height = tree.clientHeight || 280;
    const first = Math.max(0, Math.floor(tree.scrollTop / ROW) - OVERSCAN);
    const last = Math.min(shown.length, Math.ceil((tree.scrollTop + height) / ROW) + OVERSCAN);
    const active = shown.findIndex((node) => node.key === activeKey);
    const items: HTMLElement[] = [];
    const add = (index: number) => {
      const node = shown[index];
      const attributes: Record<string, string> = {
        role: 'treeitem',
        id: domId(node),
        'aria-level': String(node.level),
        'aria-setsize': String(node.setSize),
        'aria-posinset': String(node.position),
        'aria-checked': checkedOf(node),
        'data-index': String(index),
      };
      if (node.group) attributes['aria-expanded'] = String(!collapsed.has(node.key));
      const item = h('div', `side-item${index === active ? ' active' : ''}`, attributes);
      item.style.top = `${index * ROW}px`;
      item.style.paddingInlineStart = `${0.375 + (node.level - 1) * 1}rem`;
      item.append(
        h('span', `side-twisty${node.group ? '' : ' leaf'}`, { 'aria-hidden': 'true' }),
        h('span', 'option-check', { 'aria-hidden': 'true' }),
        h('span', 'option-label', undefined, node.label),
      );
      if (!node.group) item.appendChild(h('span', 'side-grip', { 'aria-hidden': 'true' }));
      items.push(item);
    };
    for (let index = first; index < last; index++) add(index);
    // The active item is always in the DOM: `aria-activedescendant` points at it.
    if (active >= 0 && (active < first || active >= last)) add(active);
    sizer.replaceChildren(...items);
    if (active >= 0) tree.setAttribute('aria-activedescendant', domId(shown[active]));
    else tree.removeAttribute('aria-activedescendant');
  };

  const setActive = (index: number) => {
    if (shown.length === 0) return;
    const at = Math.min(shown.length - 1, Math.max(0, index));
    activeKey = shown[at].key;
    const top = at * ROW;
    if (top < tree.scrollTop) tree.scrollTop = top;
    else if (top + ROW > tree.scrollTop + tree.clientHeight) {
      tree.scrollTop = top + ROW - tree.clientHeight;
    }
    paint();
  };

  // ------------------------------------------------------------ actions

  const toggleChecked = (node: TreeNode) => {
    const ids = node.group ? node.columns : [node.id];
    const show = checkedOf(node) !== 'true';
    const changed = setColumnsHidden(host, ids, !show, 'user');
    if (changed.length === 1) {
      announce(msg(show ? 'columnShown' : 'columnHidden', { column: name(changed[0]) }));
    } else if (changed.length > 1) {
      announce(msg(show ? 'columnsShown' : 'columnsHidden', { count: changed.length }));
    } else if (!show) {
      announce(msg('lastColumn'));
    }
    refresh();
  };

  const toggleExpanded = (node: TreeNode, expand?: boolean) => {
    const open = expand ?? collapsed.has(node.key);
    if (open) collapsed.delete(node.key);
    else collapsed.add(node.key);
    filter();
  };

  /** Move a column in front of or behind another one, and say where it is now. */
  const move = (id: string, target: string, after: boolean): boolean => {
    if (!moveColumnBeside(host, id, target, after, 'user')) return false;
    const order = host.columnState().columnOrder;
    announce(
      msg('columnMoved', {
        column: name(id),
        position: order.indexOf(id) + 1,
        count: order.length,
      }),
    );
    activeKey = `c:${id}`;
    refresh();
    setActive(shown.findIndex((node) => node.key === activeKey));
    return true;
  };

  const step = (node: TreeNode, delta: 1 | -1) => {
    const columns = dataColumns();
    const at = columns.findIndex((col) => col.id === node.id);
    const target = columns[at + delta];
    if (at < 0 || !target || !move(node.id, target.id, delta > 0)) announce(msg('sideMoveEdge'));
  };

  tree.addEventListener('keydown', (event) => {
    const index = shown.findIndex((node) => node.key === activeKey);
    const node = shown[index];
    if (!node || event.ctrlKey || event.metaKey) return;
    let handled = true;
    if (event.altKey) {
      if (node.group || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
      step(node, event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'ArrowDown') setActive(index + 1);
    else if (event.key === 'ArrowUp') setActive(index - 1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(shown.length - 1);
    else if (event.key === 'PageDown') setActive(index + 10);
    else if (event.key === 'PageUp') setActive(index - 10);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      // Towards the leaves is the inline end: the right arrow, or the left one right to left.
      const rtl = getComputedStyle(tree).direction === 'rtl';
      const inward = (event.key === 'ArrowRight') !== rtl;
      if (inward) {
        if (node.group && collapsed.has(node.key)) toggleExpanded(node, true);
        else if (node.group) setActive(index + 1);
      } else if (node.group && !collapsed.has(node.key)) toggleExpanded(node, false);
      else if (node.parent) setActive(shown.indexOf(node.parent));
    } else if (event.key === ' ' || event.key === 'Enter') toggleChecked(node);
    else handled = false;
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  tree.addEventListener('scroll', paint);

  const nodeAt = (target: EventTarget | null): TreeNode | undefined => {
    const item = (target as Element | null)?.closest?.('.side-item');
    return item ? shown[Number(item.getAttribute('data-index'))] : undefined;
  };

  tree.addEventListener('click', (event) => {
    const node = nodeAt(event.target);
    if (!node) return;
    activeKey = node.key;
    const on = event.target as Element;
    if (on.classList.contains('side-grip')) paint();
    else if (node.group && on.classList.contains('side-twisty')) toggleExpanded(node);
    else toggleChecked(node);
  });

  // ------------------------------------------------------------ dragging

  const endDrag = () => {
    drag = null;
    indicator.hidden = true;
    tree.classList.remove('dragging');
  };

  /** The zone under a point, if the drag left the tree. */
  const zoneAt = (x: number, y: number): string | null => {
    const under = (el.getRootNode() as ShadowRoot).elementFromPoint(x, y);
    return under?.closest('[data-zone]')?.getAttribute('data-zone') ?? null;
  };

  tree.addEventListener('pointerdown', (event) => {
    const node = nodeAt(event.target);
    if (!node || node.group || !(event.target as Element).classList.contains('side-grip')) return;
    event.preventDefault();
    tree.focus();
    activeKey = node.key;
    drag = { id: node.id, target: '', after: false };
    tree.classList.add('dragging');
    try {
      tree.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that cannot be captured still drags inside the tree.
    }
    paint();
  });

  tree.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const box = tree.getBoundingClientRect();
    if (event.clientY < box.top + ROW) tree.scrollTop -= ROW / 2;
    else if (event.clientY > box.bottom - ROW) tree.scrollTop += ROW / 2;
    const y = event.clientY - box.top + tree.scrollTop;
    const index = Math.min(shown.length - 1, Math.max(0, Math.floor(y / ROW)));
    const over = shown[index];
    const inside = event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside || !over) {
      drag.target = '';
      indicator.hidden = true;
      return;
    }
    const after = y - index * ROW > ROW / 2;
    // A heading stands for its first or last column.
    drag.target = over.group ? over.columns[after ? over.columns.length - 1 : 0] : over.id;
    drag.after = after;
    indicator.hidden = false;
    indicator.style.top = `${(index + (after ? 1 : 0)) * ROW - 1}px`;
  });

  tree.addEventListener('pointerup', (event) => {
    if (!drag) return;
    const { id, target, after } = drag;
    endDrag();
    if (target) {
      if (target !== id) move(id, target, after);
      return;
    }
    const zone = zoneAt(event.clientX, event.clientY);
    if (zone === 'groups') addGroup(id);
    else if (zone === 'values') addValue(id);
    else if (zone === 'pivot') addPivot(id);
  });

  tree.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------ zones
  //
  // The zones edit what the grid computes: `group` and `aggregates` while it shows rows, and
  // the `rows`, `values` and `columns` of `pivot` while that is set. Adding the first pivot
  // column turns pivot mode on with the row groups and aggregates there are; removing the last
  // one turns it off, and the groups and aggregates are as they were.

  const pivot = () => grid.pivot;
  const aggregateName = (aggregate: AeGridAggregate) =>
    msg(AGGREGATES.find((entry) => entry[0] === aggregate)?.[1] ?? 'aggCount');

  const groups = () => grid.group ?? [];

  const setGroups = (next: AeGridGroupItem[], said: string) => {
    host.setGroup(next, 'user');
    announce(said);
  };

  const setPivot = (change: Partial<AeGridPivot>, said?: string) => {
    host.setPivot({ ...pivot(), ...change }, 'user');
    if (said) announce(said);
    refresh();
  };

  /** The row groups in effect: the pivot's rows, or the group levels. */
  const rowFields = () => {
    const p = pivot();
    return p ? (p.rows ?? []).map((item) => item.column) : groups().map((item) => item.column);
  };

  function addGroup(id: string): void {
    if (rowFields().includes(id) || !dataColumn(id)) return;
    const said = msg('groupedBy', { column: name(id) });
    const p = pivot();
    if (p) setPivot({ rows: [...(p.rows ?? []), { column: id }] }, said);
    else if (!grid.tree) setGroups([...groups(), { column: id }], said);
  }

  function removeGroup(id: string): void {
    const said = msg('ungroupedBy', { column: name(id) });
    const p = pivot();
    if (p) setPivot({ rows: (p.rows ?? []).filter((item) => item.column !== id) }, said);
    else
      setGroups(
        groups().filter((item) => item.column !== id),
        said,
      );
  }

  function moveGroup(id: string, delta: 1 | -1): void {
    const said = msg('sideGroupMoved', { column: name(id) });
    const p = pivot();
    if (p) setPivot({ rows: reorder(p.rows ?? [], id, delta) }, said);
    else setGroups(reorder(groups(), id, delta), said);
  }

  /** The aggregated columns in effect: the pivot's values, or the columns with an aggregate. */
  const values = (): Array<{ column: string; aggregate: AeGridAggregate }> => {
    const p = pivot();
    if (!p) {
      const out: Array<{ column: string; aggregate: AeGridAggregate }> = [];
      for (const col of host.dataColumns()) {
        if (col.aggregate) out.push({ column: col.id, aggregate: col.aggregate });
      }
      return out;
    }
    const seen = new Set<string>();
    const out: Array<{ column: string; aggregate: AeGridAggregate }> = [];
    for (const item of p.values ?? []) {
      // One entry per column here; a pivot given more than one value of a column keeps them.
      if (seen.has(item.column)) continue;
      seen.add(item.column);
      out.push({
        column: item.column,
        aggregate: item.aggregate ?? dataColumn(item.column)?.aggregate ?? 'count',
      });
    }
    return out;
  };

  /** Set or remove (null) the aggregate of a column. */
  const setAggregate = (id: string, aggregate: AeGridAggregate | null) => {
    const said = aggregate
      ? msg('aggregateChosen', { column: name(id), aggregate: aggregateName(aggregate) })
      : msg('aggregateNone', { column: name(id) });
    const p = pivot();
    if (p) {
      const list = p.values ?? [];
      const at = list.findIndex((item) => item.column === id);
      let next = list.filter((item) => item.column !== id);
      if (aggregate) {
        next = list.slice();
        if (at < 0) next.push({ column: id, aggregate });
        else next[at] = { column: id, aggregate };
      }
      setPivot({ values: next }, said);
      return;
    }
    // The same path as the column menu's Aggregate submenu: `grid.aggregates`, view state.
    host.setAggregate(id, aggregate, 'user');
    announce(said);
    refresh();
  };

  function addValue(id: string): void {
    const col = dataColumn(id);
    if (col && !values().some((item) => item.column === id)) {
      setAggregate(id, numeric(col) ? 'sum' : 'count');
    }
  }

  const pivotColumns = () => pivot()?.columns ?? [];

  function addPivot(id: string): void {
    if (!dataColumn(id) || pivotColumns().some((item) => item.column === id)) return;
    const p = pivot();
    if (p) {
      setPivot({ columns: [...pivotColumns(), { column: id }] });
      return;
    }
    // Into pivot mode, with what the rows were grouped and aggregated by.
    host.setPivot(
      {
        rows: groups().map((item) => ({ column: item.column })),
        columns: [{ column: id }],
        values: values(),
      },
      'user',
    );
    refresh();
  }

  function removePivot(id: string): void {
    const next = pivotColumns().filter((item) => item.column !== id);
    // Quick slice: pivot mode that the switch turned on stays until the switch turns it off.
    if (next.length > 0 || heldPivot.has(grid)) setPivot({ columns: next });
    else {
      // The last pivot column: back to the rows.
      host.setPivot(null, 'user');
      refresh();
    }
  }

  const iconButton = (className: string, label: string, run: () => void, key: string) => {
    const control = h('button', `popup-button side-icon ${className}`, {
      part: 'popup-button',
      type: 'button',
      'aria-label': label,
      title: label,
      'data-k': key,
    });
    control.addEventListener('click', run);
    return control;
  };

  const focusKey = (key: string) => {
    // A move button at the end of its list is disabled: its counterpart takes the focus.
    const other = key.includes(':up:')
      ? key.replace(':up:', ':down:')
      : key.replace(':down:', ':up:');
    for (const wanted of [key, other]) {
      for (const control of zones.querySelectorAll<HTMLElement>('[data-k]')) {
        if (control.getAttribute('data-k') === wanted && !(control as HTMLButtonElement).disabled) {
          control.focus();
          return;
        }
      }
    }
    zones.querySelector<HTMLElement>(`[data-k="${key.split(':')[0]}:add"]`)?.focus();
  };

  interface Zone {
    id: string;
    title: string;
    addLabel: string;
    items: string[];
    candidates: Col[];
    add(id: string): void;
    remove(id: string): void;
    /** Reorder: absent for a zone without an order. */
    move?(id: string, delta: 1 | -1): void;
    extra?(id: string): HTMLElement | null;
    note?: string;
  }

  const renderZone = (zone: Zone): HTMLElement => {
    const box = h('div', 'side-zone', {
      part: 'side-zone',
      role: 'group',
      'aria-label': zone.title,
      'data-zone': zone.id,
    });
    box.appendChild(h('div', 'side-zone-title', undefined, zone.title));
    if (zone.note) {
      box.appendChild(h('div', 'popup-note', { part: 'popup-note' }, zone.note));
      return box;
    }
    const list = h('ul', 'side-zone-list', { role: 'list' });
    zone.items.forEach((id, index) => {
      const entry = h('li', 'side-chip', { part: 'side-chip' });
      entry.appendChild(h('span', 'option-label', undefined, name(id)));
      const extra = zone.extra?.(id);
      if (extra) entry.appendChild(extra);
      const mover = zone.move;
      if (mover) {
        const up = iconButton(
          'side-up',
          msg('sideMoveUp', { column: name(id) }),
          () => {
            mover(id, -1);
            focusKey(`${zone.id}:up:${id}`);
          },
          `${zone.id}:up:${id}`,
        );
        const down = iconButton(
          'side-down',
          msg('sideMoveDown', { column: name(id) }),
          () => {
            mover(id, 1);
            focusKey(`${zone.id}:down:${id}`);
          },
          `${zone.id}:down:${id}`,
        );
        up.disabled = index === 0;
        down.disabled = index === zone.items.length - 1;
        entry.append(up, down);
      }
      entry.appendChild(
        iconButton(
          'side-remove',
          msg('sideRemoveFrom', { column: name(id), zone: zone.title }),
          () => {
            zone.remove(id);
            focusKey(`${zone.id}:add`);
          },
          `${zone.id}:remove:${id}`,
        ),
      );
      list.appendChild(entry);
    });
    if (zone.items.length) box.appendChild(list);
    const add = h('select', 'popup-input', {
      part: 'popup-input',
      'aria-label': zone.addLabel,
      'data-k': `${zone.id}:add`,
    });
    add.appendChild(h('option', '', { value: '' }, zone.addLabel));
    for (const col of zone.candidates) {
      add.appendChild(h('option', '', { value: col.id }, col.header || col.id));
    }
    add.disabled = zone.candidates.length === 0;
    add.addEventListener('change', () => {
      const id = add.value;
      if (!id) return;
      zone.add(id);
      focusKey(`${zone.id}:add`);
    });
    box.appendChild(add);
    return box;
  };

  const reorder = <T extends { column: string }>(list: T[], id: string, delta: 1 | -1): T[] => {
    const at = list.findIndex((item) => item.column === id);
    const to = at + delta;
    if (at < 0 || to < 0 || to >= list.length) return list;
    const next = list.slice();
    [next[at], next[to]] = [next[to], next[at]];
    return next;
  };

  const renderZones = () => {
    const focused = (el.getRootNode() as ShadowRoot).activeElement;
    const key = focused && zones.contains(focused) ? focused.getAttribute('data-k') : null;
    const columns = host.dataColumns();
    const grouped = rowFields();
    const valued = values();
    const pivoted = pivotColumns().map((item) => item.column);
    const without = (ids: readonly string[]) => columns.filter((col) => !ids.includes(col.id));
    const list: Zone[] = [
      {
        id: 'groups',
        title: msg('sideRowGroups'),
        addLabel: msg('sideAddRowGroup'),
        items: grouped,
        // A column is a row group or a pivot column, not both.
        candidates: without([...grouped, ...pivoted]),
        add: addGroup,
        remove: removeGroup,
        move: moveGroup,
        // Tree data has its own hierarchy (a pivot ignores it).
        note: grid.tree && !pivot() ? msg('sideNoGroupsInTree') : undefined,
      },
      {
        id: 'values',
        title: msg('sideValues'),
        addLabel: msg('sideAddValue'),
        items: valued.map((item) => item.column),
        candidates: without(valued.map((item) => item.column)),
        add: addValue,
        remove: (id) => setAggregate(id, null),
        extra: (id) => {
          const col = dataColumn(id);
          if (!col) return null;
          const select = h('select', 'popup-input side-aggregate', {
            part: 'popup-input',
            'aria-label': msg('sideAggregateOf', { column: name(id) }),
            'data-k': `values:agg:${id}`,
          });
          for (const [value, label] of AGGREGATES) {
            if ((value === 'sum' || value === 'avg') && !numeric(col)) continue;
            select.appendChild(h('option', '', { value }, msg(label)));
          }
          select.value = valued.find((item) => item.column === id)?.aggregate ?? '';
          select.addEventListener('change', () => {
            setAggregate(id, select.value as AeGridAggregate);
            focusKey(`values:agg:${id}`);
          });
          return select;
        },
      },
      {
        id: 'pivot',
        title: msg('sidePivotColumns'),
        addLabel: msg('sideAddPivotColumn'),
        items: pivoted,
        candidates: without([...grouped, ...pivoted]),
        add: addPivot,
        remove: removePivot,
        move: (id, delta) => setPivot({ columns: reorder(pivotColumns(), id, delta) }),
        // A pivot is computed from all rows, which the grid does not have with server-side rows.
        // Server slice: unless the server pivots (`remote.pivot`).
        note:
          grid.remote && !(grid.remote as { pivot?: boolean }).pivot
            ? msg('sideNoPivotRemote')
            : undefined,
      },
    ];
    zones.replaceChildren(...list.map(renderZone));
    if (key) focusKey(key);
  };

  search.addEventListener('input', () => {
    tree.scrollTop = 0;
    filter();
  });

  function refresh(): void {
    rebuild();
    renderZones();
    syncTools();
  }

  refresh();
  return { el, refresh, release: endDrag };
}
