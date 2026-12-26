import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExpandEventDetail, AeGridTreeInfo } from '../src/index';
import { focused, mount, nextEvent, press, root, row, rows } from './helpers';

interface Item {
  id: string;
  parentId: string | null;
  name: string;
  amount: number;
}

/** A deterministic forest in shuffled order: children can come before their parents. */
function forest(count: number, roots = 4): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    out.push({
      id: `n${i}`,
      parentId: i < roots ? null : `n${h % Math.min(i, 40)}`,
      name: `Item ${i}`,
      // Unique, so that the order of siblings is fully determined by a sort on it.
      amount: ((h >>> 4) % 997) * 1000 + i,
    });
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = (Math.imul(i + 7, 40503) >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Expected extends AeGridTreeInfo {
  id: string | number;
}

/**
 * Reference: the displayed rows of a tree, computed with plain objects. `order` sorts siblings
 * (stable), `keep` filters (kept rows bring their ancestors), `open` says which rows are expanded.
 */
function reference<T>(
  list: readonly T[],
  idOf: (item: T, index: number) => string | number,
  parentOf: (item: T) => string | number | null,
  options: {
    order?: (a: T, b: T) => number;
    keep?: (item: T) => boolean;
    open?: (id: string | number) => boolean;
  } = {},
): Expected[] {
  const byId = new Map<string | number, T>();
  const ids = new Map<T, string | number>();
  list.forEach((item, index) => {
    const id = idOf(item, index);
    ids.set(item, id);
    if (!byId.has(id)) byId.set(id, item);
  });
  const parent = (item: T): T | null => {
    const id = parentOf(item);
    const found = id === null ? undefined : byId.get(id);
    return found === undefined || found === item ? null : found;
  };
  let kept = new Set<T>(list);
  if (options.keep) {
    kept = new Set<T>();
    for (const item of list) {
      if (!options.keep(item)) continue;
      for (let at: T | null = item; at && !kept.has(at); at = parent(at)) kept.add(at);
    }
  }
  const sorted = list.filter((item) => kept.has(item));
  if (options.order) sorted.sort(options.order);
  const children = new Map<T | null, T[]>();
  for (const item of sorted) {
    const p = parent(item);
    const bucket = children.get(p);
    if (bucket) bucket.push(item);
    else children.set(p, [item]);
  }
  const size = (item: T): number =>
    (children.get(item) ?? []).reduce((total, child) => total + 1 + size(child), 0);
  const out: Expected[] = [];
  const walk = (item: T, level: number): void => {
    const id = ids.get(item) as string | number;
    const own = children.get(item) ?? [];
    const expanded = own.length > 0 && (options.open ? options.open(id) : false);
    const p = parent(item);
    out.push({
      id,
      level,
      childCount: own.length,
      descendantCount: size(item),
      expanded,
      parentId: p ? (ids.get(p) as string | number) : null,
    });
    if (expanded) for (const child of own) walk(child, level + 1);
  };
  for (const item of children.get(null) ?? []) walk(item, 0);
  return out;
}

function shown(grid: AeGrid): Expected[] {
  const out: Expected[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (!info || info.kind !== undefined || !info.tree)
      throw new Error(`row ${i} is not a tree row`);
    out.push({ id: info.rowId, ...info.tree });
  }
  return out;
}

const items = forest(300);
const idOf = (item: Item) => item.id;
const parentOf = (item: Item) => item.parentId;
const columns = [
  { id: 'name', width: 260 },
  { id: 'amount', type: 'number' as const, width: 120 },
  { id: 'id', width: 100 },
];
const tree = { parentField: 'parentId' };
const all = () => true;

describe('ae-grid tree data', () => {
  it('shows the roots, then a row and its children in order as rows are expanded', async () => {
    const grid = await mount({ columns, data: items, rowId: 'id', tree });
    expect(grid.tree).to.deep.equal(tree);
    expect(shown(grid)).to.deep.equal(reference(items, idOf, parentOf));
    expect(grid.rowCount).to.equal(4);
    expect(grid.filteredRowCount).to.equal(300);

    grid.expandAll();
    await grid.whenIdle();
    const expanded = reference(items, idOf, parentOf, { open: all });
    expect(expanded).to.have.length(300);
    expect(expanded.some((entry) => entry.level >= 3)).to.equal(true);
    expect(shown(grid)).to.deep.equal(expanded);
    // Every row is a data row with its own cells.
    expect(grid.getRowKind(0)).to.equal('data');
    expect(grid.getRow(0)?.data).to.deep.equal(items.find((item) => item.id === expanded[0].id));

    grid.collapseAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);

    grid.tree = null;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(300);
    expect(grid.getRow(0)).to.not.have.property('tree');
    expect(grid.getRow(0)?.rowId).to.equal(items[0].id);
  });

  it('orders siblings by the sort and keeps the ancestors of rows that pass the filters', async () => {
    const grid = await mount({
      columns,
      data: items,
      rowId: 'id',
      tree,
      // A view is the whole state, so the sort is part of it.
      view: {
        sort: [{ column: 'amount', direction: 'desc' }],
        expansion: { default: 'expanded' },
      },
    });
    const descending = (a: Item, b: Item) => b.amount - a.amount;
    expect(shown(grid)).to.deep.equal(
      reference(items, idOf, parentOf, { order: descending, open: all }),
    );

    const keep = (item: Item) => item.amount >= 900_000;
    grid.filters = { amount: { kind: 'number', op: 'gte', value: 900_000 } };
    await grid.whenIdle();
    const filtered = reference(items, idOf, parentOf, { order: descending, keep, open: all });
    expect(filtered.length).to.be.greaterThan(items.filter(keep).length);
    expect(filtered.length).to.be.lessThan(300);
    expect(shown(grid)).to.deep.equal(filtered);
    expect(grid.filteredRowCount).to.equal(filtered.length);

    grid.sort = [{ column: 'name', direction: 'asc' }];
    grid.filters = {};
    await grid.whenIdle();
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const expected = reference(items, idOf, parentOf, {
      order: (a, b) => collator.compare(a.name, b.name),
      open: all,
    });
    expect(shown(grid).map((entry) => entry.id)).to.deep.equal(expected.map((entry) => entry.id));
  });

  it('expands and collapses by method, reports it, and keeps the state in the view', async () => {
    const grid = await mount({ columns, data: items, rowId: 'id', tree });
    const first = shown(grid)[0];
    expect(first.childCount).to.be.greaterThan(0);
    const open = new Set<string | number>();
    const expected = () => reference(items, idOf, parentOf, { open: (id) => open.has(id) });

    const event = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    expect(grid.setRowExpanded(0, true)).to.equal(true);
    open.add(first.id);
    expect((await event).detail).to.deep.equal({
      rowIndex: 0,
      path: [first.id],
      expanded: true,
      rowCount: 4 + first.childCount,
      source: 'api',
    });
    await grid.whenIdle();
    expect(shown(grid)).to.deep.equal(expected());

    // A row deeper down, by id; rows without children cannot be expanded.
    const child = expected().find((entry) => entry.level === 1 && entry.childCount > 0) as Expected;
    const leaf = reference(items, idOf, parentOf, { open: all }).find(
      (entry) => entry.childCount === 0,
    ) as Expected;
    grid.setGroupExpanded([child.id], true);
    open.add(child.id);
    grid.setGroupExpanded([leaf.id], true);
    // A tree row is named by its id alone: longer paths mean nothing here.
    grid.setGroupExpanded([first.id, child.id], false);
    await grid.whenIdle();
    expect(shown(grid)).to.deep.equal(expected());

    const view = grid.view;
    expect(view.expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [[first.id], [child.id]],
    });
    expect(JSON.parse(JSON.stringify(view))).to.deep.equal(view);

    // The same rows are open after a sort, a filter that keeps them, and in a second grid.
    grid.sort = [{ column: 'amount', direction: 'asc' }];
    await grid.whenIdle();
    expect(shown(grid)).to.deep.equal(
      reference(items, idOf, parentOf, {
        order: (a, b) => a.amount - b.amount,
        open: (id) => open.has(id),
      }),
    );
    const other = await mount({ columns, data: items, rowId: 'id', tree, view });
    expect(shown(other)).to.deep.equal(expected());

    grid.setGroupExpanded([first.id], false);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    // The child is still remembered as open and shows again with its parent.
    grid.setGroupExpanded([first.id], true);
    grid.sort = [];
    await grid.whenIdle();
    expect(shown(grid)).to.deep.equal(expected());
  });

  it('restores a saved view whatever the order of assignment', async () => {
    const source = await mount({ columns, data: items, rowId: 'id', tree });
    source.setRowExpanded(0, true);
    await source.whenIdle();
    const saved = JSON.parse(JSON.stringify(source.view));
    const expected = shown(source);
    expect(expected.length).to.be.greaterThan(4);

    // The view first, then the tree, then the rows.
    const late = await mount({ view: saved, tree, rowId: 'id', columns, data: items });
    expect(shown(late)).to.deep.equal(expected);
    expect(late.view.expansion).to.deep.equal(saved.expansion);

    // Assigned after the grid has rendered without a tree.
    const flat = await mount({ columns, data: items, rowId: 'id' });
    expect(flat.rowCount).to.equal(300);
    flat.view = saved;
    flat.tree = tree;
    await flat.whenIdle();
    expect(shown(flat)).to.deep.equal(expected);

    // Reconnecting keeps the tree and its state, and listeners are not doubled.
    const parent = flat.parentElement as HTMLElement;
    flat.remove();
    parent.append(flat);
    await flat.whenIdle();
    expect(shown(flat)).to.deep.equal(expected);
    const events: unknown[] = [];
    flat.addEventListener('ae-grid-expand', (event) => events.push(event));
    flat.focusCell(0, 'name');
    await flat.whenIdle();
    press(flat, 'ArrowLeft');
    await flat.whenIdle();
    expect(events).to.have.length(1);
    expect(flat.rowCount).to.equal(4);
  });

  it('follows the treegrid keyboard model on the tree column', async () => {
    const grid = await mount({ columns, data: items, rowId: 'id', tree });
    const first = shown(grid)[0];
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([2, 1]);

    // ArrowRight opens a closed row and stays; on an open row it moves on to the next cell.
    expect(press(grid, 'ArrowRight')).to.equal(false);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4 + first.childCount);
    expect(focused(grid)).to.deep.equal([2, 1]);
    expect(grid.getRow(0)?.tree?.expanded).to.equal(true);
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([2, 2]);
    // Other cells only navigate.
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([2, 1]);
    expect(grid.rowCount).to.equal(4 + first.childCount);

    // From a child, ArrowLeft on the first cell goes to the parent; there it closes the row.
    press(grid, 'ArrowDown');
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([4, 1]);
    const child = grid.getRow(2)?.tree as AeGridTreeInfo;
    expect(child.parentId).to.equal(first.id);
    // The child is closed (or has no children), so there is nothing to close first.
    expect(child.expanded).to.equal(false);
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(focused(grid)).to.deep.equal([2, 1]);
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    expect(focused(grid)).to.deep.equal([2, 1]);

    // Enter toggles a row that has children.
    const event = nextEvent<AeGridExpandEventDetail>(grid, 'ae-grid-expand');
    expect(press(grid, 'Enter')).to.equal(false);
    expect((await event).detail).to.include({ expanded: true, source: 'user', rowIndex: 0 });
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4 + first.childCount);
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
    // Keys with modifiers are left alone.
    press(grid, 'ArrowRight', { ctrlKey: true });
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4);
  });

  it('keeps focus on a visible row when the focused row is hidden, also right to left', async () => {
    const grid = await mount({ columns, data: items, rowId: 'id', tree });
    grid.expandAll();
    await grid.whenIdle();
    const list = shown(grid);
    const deep = list.findIndex((entry) => entry.level === 2);
    const top = list.slice(0, deep).findLastIndex((entry) => entry.level === 0);
    grid.focusCell(deep, 'amount');
    await grid.whenIdle();
    grid.setRowExpanded(top, false);
    await grid.whenIdle();
    expect(grid.activeCell?.rowId).to.equal(list[top].id);
    expect(grid.activeCell?.columnId).to.equal('amount');
    expect(root(grid).activeElement).to.equal(
      row(grid, top)?.querySelector('[data-column-id="amount"]'),
    );

    grid.dir = 'rtl';
    grid.collapseAll();
    await grid.whenIdle();
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.getRow(0)?.tree?.expanded).to.equal(true);
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(grid.getRow(0)?.tree?.expanded).to.equal(false);
  });

  it('toggles a row with a press on its toggle, without selecting it', async () => {
    const grid = await mount({
      columns,
      data: items,
      rowId: 'id',
      tree,
      selectionMode: 'multiple',
    });
    const first = shown(grid)[0];
    const cell = row(grid, 0)?.querySelector('[data-column-id="name"]') as HTMLElement;
    expect(cell.getAttribute('data-tree')).to.equal('closed');
    const box = cell.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(cell).paddingInlineStart);
    const at = { clientX: box.left + padding - 10, clientY: box.top + box.height / 2 };
    const init = { bubbles: true, composed: true, button: 0, ...at };
    cell.dispatchEvent(new PointerEvent('pointerdown', init));
    window.dispatchEvent(new PointerEvent('pointerup', init));
    cell.dispatchEvent(new MouseEvent('click', init));
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4 + first.childCount);
    expect(grid.selectedRowIds).to.deep.equal([]);
    expect(grid.activeCell?.rowIndex).to.equal(0);
    expect(
      row(grid, 0)?.querySelector('[data-column-id="name"]')?.getAttribute('data-tree'),
    ).to.equal('open');

    // A press on the text selects the row and leaves the tree alone.
    const text = { ...init, clientX: box.left + padding + 20 };
    const again = row(grid, 0)?.querySelector('[data-column-id="name"]') as HTMLElement;
    again.dispatchEvent(new PointerEvent('pointerdown', text));
    window.dispatchEvent(new PointerEvent('pointerup', text));
    again.dispatchEvent(new MouseEvent('click', text));
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(4 + first.childCount);
    expect(grid.selectedRowIds).to.deep.equal([first.id]);
  });

  it('exposes treegrid semantics and is accessible', async () => {
    const grid = await mount({ columns, data: items, rowId: 'id', tree });
    expect(grid.getAttribute('role')).to.equal('treegrid');
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const list = shown(grid);
    const roots = list.filter((entry) => entry.level === 0).length;
    rows(grid).forEach((element) => {
      const index = Number(element.getAttribute('aria-rowindex')) - 2;
      const entry = list[index];
      expect(element.getAttribute('aria-level')).to.equal(String(entry.level + 1));
      expect(element.getAttribute('aria-setsize')).to.equal(
        String(entry.level === 0 ? roots : list[0].childCount),
      );
      expect(element.getAttribute('aria-expanded')).to.equal(
        entry.childCount === 0 ? null : String(entry.expanded),
      );
      const cell = element.querySelector('[data-column-id="name"]') as HTMLElement;
      expect(cell.classList.contains('tree-cell')).to.equal(true);
      expect(cell.getAttribute('data-tree')).to.equal(
        entry.childCount === 0 ? 'leaf' : entry.expanded ? 'open' : 'closed',
      );
      expect(cell.textContent).to.equal(`Item ${String(entry.id).slice(1)}`);
      expect(
        element.querySelector('[data-column-id="amount"]')?.hasAttribute('data-tree'),
      ).to.equal(false);
    });
    expect(row(grid, 1)?.getAttribute('aria-posinset')).to.equal('1');
    expect(row(grid, list[0].childCount)?.getAttribute('aria-posinset')).to.equal(
      String(list[0].childCount),
    );
    // Deeper rows are indented further.
    const indent = (index: number) =>
      parseFloat(
        getComputedStyle(row(grid, index)?.querySelector('[data-column-id="name"]') as Element)
          .paddingInlineStart,
      );
    expect(indent(1)).to.be.greaterThan(indent(0));
    await expect(grid).to.be.accessible();

    grid.expandAll();
    await grid.whenIdle();
    await expect(grid).to.be.accessible();

    // Without the tree, nothing of it is left on the recycled rows and cells.
    grid.tree = null;
    await grid.whenIdle();
    expect(grid.getAttribute('role')).to.equal('grid');
    // (Among the rows: a header's menu button has `aria-expanded` of its own.)
    expect(
      root(grid).querySelectorAll(
        '[part="body"] :is(.tree-cell,[data-tree],[aria-level],[aria-expanded])',
      ).length,
    ).to.equal(0);
  });

  it('survives hostile input: cycles, unknown parents and wrong settings', async () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (message: string) => warnings.push(String(message));
    try {
      const hostile = [
        { id: 'a', parentId: 'b', name: 'A' },
        { id: 'b', parentId: 'c', name: 'B' },
        { id: 'c', parentId: 'a', name: 'C' },
        { id: 'self', parentId: 'self', name: 'Self' },
        { id: 'lost', parentId: 'nowhere', name: 'Lost' },
        { id: 'obj', parentId: { toString: () => 'a' }, name: 'Object parent' },
        { id: 'kid', parentId: 'self', name: '<img src=x onerror=alert(1)>' },
        { id: 'a', parentId: 'lost', name: 'Duplicate id' },
        null,
        { id: null, parentId: 'a', name: 'No id' },
      ];
      const grid = await mount({
        columns: [{ id: 'name' }],
        data: hostile,
        rowId: 'id',
        tree,
        view: { expansion: { default: 'expanded' } },
      });
      // Every row is shown exactly once, whatever the links say.
      expect(grid.rowCount).to.equal(hostile.length);
      const levels = new Map<unknown, number>();
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i);
        if (info && info.kind === undefined && info.data) {
          levels.set(info.data.name, info.tree?.level as number);
        }
      }
      // The cycle a -> b -> c -> a is cut at one link and stays one chain.
      expect([levels.get('A'), levels.get('B'), levels.get('C')].sort()).to.deep.equal([0, 1, 2]);
      expect(levels.get('Self')).to.equal(0);
      expect(levels.get('Lost')).to.equal(0);
      expect(levels.get('Object parent')).to.equal(0);
      expect(levels.get('<img src=x onerror=alert(1)>')).to.equal(1);
      expect(levels.get('Duplicate id')).to.equal(1);
      expect(root(grid).querySelector('img')).to.equal(null);

      for (const bad of ['parentId', 7, [], {}, { parentField: 5 }, { parentField: '' }, true]) {
        (grid as unknown as { tree: unknown }).tree = bad;
        await grid.whenIdle();
        expect(grid.tree, JSON.stringify(bad)).to.equal(null);
        expect(grid.rowCount).to.equal(hostile.length);
        expect(grid.getAttribute('role')).to.equal('grid');
      }
      expect(warnings.some((message) => message.includes('tree must be'))).to.equal(true);

      // A field no row has: every row is a root.
      grid.tree = { parentField: 'missing.deeply.nested' };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(hostile.length);
      expect(grid.setRowExpanded(0, true)).to.equal(false);
      expect(grid.setRowExpanded(-1, true)).to.equal(false);
      expect(grid.setRowExpanded(1e9, true)).to.equal(false);
    } finally {
      console.warn = original;
    }
  });

  it('lays out a chain and a cycle as deep as the data without recursion', async function () {
    this.timeout(60_000);
    const n = 150_000;
    // Every row is the child of the next one: one chain, the last row is the root.
    const chain = new Int32Array(n);
    for (let i = 0; i < n; i++) chain[i] = i + 1;
    const grid = await mount({
      columns: [{ id: 'parent', type: 'number' }],
      data: { columns: { parent: chain }, rowCount: n },
      tree: { parentField: 'parent' },
    });
    expect(grid.rowCount).to.equal(1);
    expect(grid.getRow(0)?.rowId).to.equal(n - 1);
    expect(grid.getRow(0)?.tree).to.deep.include({
      level: 0,
      childCount: 1,
      descendantCount: n - 1,
    });
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(n);
    expect(grid.getRow(10)?.tree).to.deep.include({ level: 10, parentId: n - 10 });
    // Levels are reported up to 255.
    expect(grid.getRow(n - 1)?.tree).to.deep.include({ level: 255, parentId: 1, childCount: 0 });
    expect(grid.getRow(n - 1)?.rowId).to.equal(0);
    grid.focusCell(n - 1, 'parent');
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(60);
    grid.setRowExpanded(0, false);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(1);
    expect(grid.activeCell?.rowIndex).to.equal(0);

    // One cycle through every row: it is cut once and stays one chain.
    const ring = new Int32Array(n);
    for (let i = 0; i < n; i++) ring[i] = (i + 1) % n;
    grid.data = { columns: { parent: ring }, rowCount: n };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(1);
    expect(grid.getRow(0)?.tree).to.deep.include({ level: 0, descendantCount: n - 1 });
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(n);
  });

  it('uses row indices as ids without rowId, and ignores group and grandTotal', async () => {
    const plain = [
      { name: 'root', parent: null },
      { name: 'child of 0', parent: 0 },
      { name: 'child of 1', parent: '1' },
      { name: 'second root', parent: -1 },
      { name: 'child of 3', parent: 3 },
      { name: 'out of range', parent: 99 },
      { name: 'fraction', parent: 1.5 },
    ];
    const grid = await mount({
      columns: [{ id: 'name', aggregate: 'count' }],
      data: plain,
      tree: { parentField: 'parent' },
      group: [{ column: 'name' }],
      grandTotal: true,
      view: { expansion: { default: 'expanded' } },
    });
    expect(
      shown(grid).map((entry) => [plain[entry.id as number].name, entry.level, entry.parentId]),
    ).to.deep.equal([
      ['root', 0, null],
      ['child of 0', 1, 0],
      ['child of 1', 2, 1],
      ['second root', 0, null],
      ['child of 3', 1, 3],
      ['out of range', 0, null],
      ['fraction', 0, null],
    ]);
    grid.setGroupExpanded([3], false);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(6);
    expect(grid.view.expansion).to.deep.equal({ default: 'expanded', toggled: [[3]] });
  });
});

describe('ae-grid tree data at one million rows', () => {
  const n = 1_000_000;
  const roots = 1000;
  const parent = new Int32Array(n);
  const value = new Float64Array(n);
  const childCount = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    // 1,000 roots, 99,000 rows below them, and the rest below those.
    parent[i] = i < roots ? -1 : i < 100_000 ? i % roots : roots + (h % 99_000);
    value[i] = (h >>> 8) % 1000;
    if (parent[i] >= 0) childCount[parent[i]]++;
  }
  const bigColumns = [
    { id: 'value', type: 'number' as const, width: 160 },
    { id: 'parent', type: 'number' as const, width: 120 },
  ];

  async function workerRuns(action: () => Promise<void>): Promise<number> {
    const original = Worker.prototype.postMessage;
    let runs = 0;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      if ((args[0] as { t?: string })?.t === 'run') runs++;
      return (original as (...rest: unknown[]) => void).apply(this, args);
    } as typeof original;
    try {
      await action();
    } finally {
      Worker.prototype.postMessage = original;
    }
    return runs;
  }

  it('builds the tree in the Worker and expands without running it again', async function () {
    this.timeout(120_000);
    let grid!: AeGrid;
    const initial = await workerRuns(async () => {
      grid = await mount({
        columns: bigColumns,
        data: { columns: { parent, value }, rowCount: n },
        tree: { parentField: 'parent' },
      });
    });
    expect(initial).to.be.greaterThan(0);
    expect(grid.rowCount).to.equal(roots);
    expect(grid.filteredRowCount).to.equal(n);
    expect(grid.getRow(0)).to.deep.include({ rowId: 0 });
    expect(grid.getRow(0)?.tree).to.deep.include({ level: 0, childCount: 99, parentId: null });

    const later = await workerRuns(async () => {
      grid.setRowExpanded(0, true);
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(roots + 99);
      // Children keep their source order: rows 1000, 2000, ...
      expect(grid.getRow(1)?.rowId).to.equal(1000);
      expect(grid.getRow(99)?.rowId).to.equal(99_000);
      expect(grid.getRow(100)?.rowId).to.equal(1);
      expect(grid.getRow(1)?.tree).to.deep.include({
        level: 1,
        parentId: 0,
        childCount: childCount[1000],
      });
      grid.setRowExpanded(1, true);
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(roots + 99 + childCount[1000]);
      expect(grid.getRow(2)?.tree).to.deep.include({ level: 2, parentId: 1000, childCount: 0 });
      expect(parent[grid.getRow(2)?.rowId as number]).to.equal(1000);

      grid.expandAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(n);
      // Spot checks across the whole view: a row's parent is the nearest row above with a lower level.
      for (const at of [0, 1, 2, 12_345, 500_000, 999_998, n - 1]) {
        const info = grid.getRow(at);
        const id = info?.rowId as number;
        expect(info?.tree?.parentId).to.equal(parent[id] < 0 ? null : parent[id]);
        expect(info?.tree?.childCount).to.equal(childCount[id]);
        expect(info?.tree?.level).to.equal(id < roots ? 0 : id < 100_000 ? 1 : 2);
      }
      grid.focusCell(n - 1, 'value');
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(60);
      expect(row(grid, n - 1)?.getAttribute('aria-level')).to.equal(
        String((grid.getRow(n - 1)?.tree?.level as number) + 1),
      );
      grid.collapseAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(roots);
      expect(grid.activeCell?.rowIndex).to.be.lessThan(roots);
    });
    expect(later).to.equal(0);

    // Filter: rows that pass, plus their ancestors.
    grid.filters = { value: { kind: 'number', op: 'gte', value: 999 } };
    grid.view = { ...grid.view, expansion: { default: 'expanded' } };
    await grid.whenIdle();
    const keep = new Uint8Array(n);
    let expected = 0;
    for (let i = 0; i < n; i++) {
      if (value[i] < 999) continue;
      for (let at = i; at >= 0 && !keep[at]; at = parent[at]) {
        keep[at] = 1;
        expected++;
      }
    }
    expect(expected).to.be.greaterThan(1000).and.lessThan(10_000);
    expect(grid.rowCount).to.equal(expected);
  });

  it('resolves parents by row id at this size', async function () {
    this.timeout(120_000);
    const id = new Float64Array(n);
    const parentId = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      id[i] = i * 2 + 10;
      parentId[i] = parent[i] < 0 ? NaN : parent[i] * 2 + 10;
    }
    const grid = await mount({
      columns: bigColumns,
      data: { columns: { id, parentId, value, parent }, rowCount: n },
      rowId: 'id',
      tree: { parentField: 'parentId' },
    });
    expect(grid.rowCount).to.equal(roots);
    grid.setGroupExpanded([10], true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(roots + 99);
    expect(grid.getRow(1)?.rowId).to.equal(2010);
    expect(grid.getRow(1)?.tree).to.deep.include({ level: 1, parentId: 10 });
    expect(grid.view.expansion).to.deep.equal({ default: 'collapsed', toggled: [[10]] });
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(60);
  });
});
