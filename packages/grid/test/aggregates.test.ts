import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridViewChangeEventDetail } from '../src/index';
import { cell, focused, mount, people, peopleColumns, press, root, row, viewport } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

const data = people(400);
const columns = peopleColumns.map((col) =>
  col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
);

const grouped = (props: Record<string, unknown> = {}) =>
  mount({ columns, data, group: [{ column: 'city' }], grandTotal: true, ...props });

const bottomOf = (el: Element) => el.getBoundingClientRect().bottom;

/** The aggregate value of a column in a group row or the total row. */
const valueOf = (grid: AeGrid, index: number, columnId: string) =>
  (row(grid, index) as HTMLElement).querySelector<HTMLElement>(
    `.group-value[data-column-id="${columnId}"]`,
  );

const headerOf = (grid: AeGrid, columnId: string) =>
  root(grid).querySelector<HTMLElement>(
    `[role="columnheader"][data-column-id="${columnId}"]`,
  ) as HTMLElement;

const menuItems = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[role^="menuitem"]'),
];
const menuItem = (grid: AeGrid, label: string) =>
  menuItems(grid).find(
    (item) => item.querySelector('.menu-label')?.textContent === label,
  ) as HTMLElement;

/** Reference sum of the amounts of a city (quarter steps: exact in a double). */
const sumOf = (city: string | null) =>
  data
    .filter((person) => city === null || person.city === city)
    .reduce((sum, person) => sum + (person.amount ?? 0), 0);

function collect<T>(grid: AeGrid, name: string): T[] {
  const out: T[] = [];
  grid.addEventListener(name, (event) => out.push((event as CustomEvent<T>).detail));
  return out;
}

describe('ae-grid aggregates: the total row stays at the bottom', () => {
  it('keeps the total row in view while scrolling, with its place in the row order', async () => {
    const grid = await grouped();
    grid.expandAll();
    await grid.whenIdle();
    const last = grid.rowCount - 1;
    expect(grid.getRowKind(last)).to.equal('total');
    const edge = () => viewport(grid).getBoundingClientRect().bottom;
    const total = () => row(grid, last) as HTMLElement;
    // At the top, in the middle and at the end: on the bottom edge, one element, right index.
    for (const target of [0, 150, last]) {
      grid.scrollToRow(target);
      await grid.whenIdle();
      expect(Math.abs(bottomOf(total()) - edge()), `scrolled to ${target}`).to.be.below(1.5);
      expect(root(grid).querySelectorAll('[part~="total-row"]').length).to.equal(1);
      expect(total().getAttribute('aria-rowindex')).to.equal(String(last + 2));
      expect(total().textContent).to.contain('Total');
    }
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 1));
    // At the end it is where it belongs: directly under the last data row.
    expect(
      Math.abs(bottomOf(row(grid, last - 1) as HTMLElement) - total().getBoundingClientRect().top),
    ).to.be.below(1.5);
    // Its value is the reference sum, under its column.
    const value = valueOf(grid, last, 'amount') as HTMLElement;
    expect(grid.getRow(last)).to.deep.include({ kind: 'total' });
    expect(
      (grid.getRow(last) as { aggregates: Record<string, number> }).aggregates.amount,
    ).to.equal(sumOf(null));
    const header = headerOf(grid, 'amount').getBoundingClientRect();
    expect(Math.abs(value.getBoundingClientRect().right - header.right)).to.be.below(1.5);
  });

  it('never hides the focused row behind the total row, and can be reached itself', async () => {
    const grid = await grouped();
    grid.expandAll();
    await grid.whenIdle();
    const last = grid.rowCount - 1;
    grid.focusCell(1, 'name');
    const total = () => (row(grid, last) as HTMLElement).getBoundingClientRect();
    for (let i = 0; i < 30; i++) {
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      const at = (root(grid).activeElement as HTMLElement).getBoundingClientRect();
      expect(at.bottom, `step ${i}`).to.be.at.most(total().top + 1);
    }
    press(grid, 'PageDown');
    await grid.whenIdle();
    expect((root(grid).activeElement as HTMLElement).getBoundingClientRect().bottom).to.be.at.most(
      total().top + 1,
    );
    // Ctrl+End goes to the total row; from there ArrowUp to the last data row, which is visible.
    press(grid, 'End', { ctrlKey: true });
    await grid.whenIdle();
    expect(focused(grid)?.[0]).to.equal(last + 2);
    press(grid, 'ArrowUp');
    await grid.whenIdle();
    expect(focused(grid)?.[0]).to.equal(last + 1);
    expect((root(grid).activeElement as HTMLElement).getBoundingClientRect().bottom).to.be.at.most(
      total().top + 1,
    );
    await expect(grid).to.be.accessible();
  });

  it('sits under the last row when the rows do not fill the viewport, and without groups', async () => {
    const grid = await mount({ columns, data: data.slice(0, 5), grandTotal: true });
    expect(grid.rowCount).to.equal(6);
    const total = row(grid, 5) as HTMLElement;
    expect(
      Math.abs(bottomOf(row(grid, 4) as HTMLElement) - total.getBoundingClientRect().top),
    ).to.be.below(1.5);
    expect(bottomOf(total)).to.be.below(viewport(grid).getBoundingClientRect().bottom - 50);
    // More rows: it moves to the bottom edge and the rows scroll behind it.
    grid.data = data;
    await grid.whenIdle();
    const last = grid.rowCount - 1;
    expect(
      Math.abs(
        bottomOf(row(grid, last) as HTMLElement) - viewport(grid).getBoundingClientRect().bottom,
      ),
    ).to.be.below(1.5);
    grid.grandTotal = false;
    await grid.whenIdle();
    expect(root(grid).querySelector('.pinned-total') === null).to.equal(true);
    expect(root(grid).querySelector('.pin-spacer') === null).to.equal(true);
    expect(row(grid, 0)?.getBoundingClientRect().top).to.be.below(100);
  });

  it('is copied and exported only with groupRows', async () => {
    const grid = await grouped({ cellSelection: 'range' });
    const last = grid.rowCount - 1;
    grid.setRowExpanded(0, true);
    await grid.whenIdle();
    const end = grid.rowCount - 1;
    expect(end).to.be.greaterThan(last);
    grid.ranges = [{ startRow: 0, endRow: end, startColumn: 'name', endColumn: 'amount' }];
    await grid.whenIdle();
    const plain = await grid.copy();
    expect(plain.text).to.not.contain('Total');
    const withGroups = await grid.copy({ groupRows: true });
    expect(withGroups.text.split(/\r?\n/).pop()).to.contain('Total');
    expect(withGroups.rowCount).to.be.greaterThan(plain.rowCount);
    const csv = await (await grid.exportCsv({ values: 'formatted' })).text();
    expect(csv).to.not.contain('Total');
    const csvGroups = await (await grid.exportCsv({ groupRows: true })).text();
    expect(csvGroups.trim().split('\r\n').pop()).to.contain('Total');
    expect(csvGroups).to.contain(String(sumOf(null)));
  });
});

describe('ae-grid aggregates: values follow their columns', () => {
  it('keeps group aggregates under pinned, moved, resized and hidden columns', async () => {
    const wide = [
      ...columns.map((col) =>
        col.id === 'name' ? { ...col, aggregate: 'countDistinct' as const } : col,
      ),
      ...Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, header: `X${i}`, width: 120 })),
    ];
    const grid = await mount({
      columns: wide,
      data,
      group: [{ column: 'city' }],
      grandTotal: true,
    });
    const aligned = (columnId: string) => {
      const header = headerOf(grid, columnId).getBoundingClientRect();
      for (const index of [0, grid.rowCount - 1]) {
        const value = (valueOf(grid, index, columnId) as HTMLElement).getBoundingClientRect();
        expect(Math.abs(value.left - header.left), `${columnId} left, row ${index}`).to.be.below(
          1.5,
        );
        expect(Math.abs(value.right - header.right), `${columnId} right, row ${index}`).to.be.below(
          1.5,
        );
      }
    };
    aligned('amount');
    aligned('name');
    // Pinned to the end: stays at the edge while the grid scrolls sideways.
    grid.setColumnPin('amount', 'right');
    await grid.whenIdle();
    aligned('amount');
    viewport(grid).scrollLeft = 500;
    viewport(grid).dispatchEvent(new Event('scroll'));
    await grid.whenIdle();
    aligned('amount');
    expect(
      Math.abs(
        (valueOf(grid, 0, 'amount') as HTMLElement).getBoundingClientRect().right -
          viewport(grid).getBoundingClientRect().right,
      ),
    ).to.be.below(20);
    // Pinned to the start, resized, then moved.
    grid.setColumnPin('amount', 'left');
    grid.setColumnWidth('amount', 180);
    await grid.whenIdle();
    aligned('amount');
    viewport(grid).scrollLeft = 0;
    viewport(grid).dispatchEvent(new Event('scroll'));
    grid.setColumnPin('amount', null);
    grid.moveColumn('amount', 5);
    await grid.whenIdle();
    aligned('amount');
    aligned('name');
    // Hidden: no value; shown again: back under its header.
    grid.setColumnVisible('amount', false);
    await grid.whenIdle();
    expect(valueOf(grid, 0, 'amount') === null).to.equal(true);
    expect(valueOf(grid, 0, 'name')?.textContent).to.match(/\d/);
    grid.setColumnVisible('amount', true);
    await grid.whenIdle();
    aligned('amount');
    expect(valueOf(grid, 0, 'amount')?.textContent).to.match(/\d/);
  });

  it('never lets the group label cover an aggregate of the first column', async () => {
    const first = [
      {
        id: 'amount',
        header: 'Amount',
        type: 'number' as const,
        width: 260,
        aggregate: 'sum' as const,
      },
      { id: 'name', header: 'Name', width: 140, aggregate: 'count' as const },
      { id: 'city', header: 'City', width: 110 },
    ];
    const grid = await mount({
      columns: first,
      data: data.map((person) => ({ ...person, city: `${person.city} with a long name` })),
      group: [{ column: 'city' }, { column: 'name' }],
      grandTotal: true,
    });
    grid.expandAll();
    await grid.whenIdle();
    const check = (index: number) => {
      const el = row(grid, index) as HTMLElement;
      const lead = (el.querySelector('.group-lead') as HTMLElement).getBoundingClientRect();
      const value = valueOf(grid, index, 'amount') as HTMLElement;
      const text = document.createRange();
      text.selectNodeContents(value.lastChild as Node);
      const digits = text.getBoundingClientRect();
      expect(digits.width, `row ${index} shows its value`).to.be.greaterThan(4);
      expect(digits.left, `row ${index}: value after the label`).to.be.at.least(lead.right - 0.5);
      const column = headerOf(grid, 'amount').getBoundingClientRect();
      expect(digits.right).to.be.at.most(column.right + 0.5);
      expect(lead.width).to.be.at.least(40);
    };
    // A top-level group, a nested (indented) group and the total row.
    check(0);
    check(1);
    grid.scrollToRow(grid.rowCount - 1);
    await grid.whenIdle();
    check(grid.rowCount - 1);
    // A narrow first column: the label gives way.
    grid.setColumnWidth('amount', 110);
    grid.scrollToRow(0);
    await grid.whenIdle();
    check(0);
    check(1);
    // Right to left: mirrored, same guarantee.
    grid.setAttribute('dir', 'rtl');
    grid.setColumnWidth('amount', 240);
    await grid.whenIdle();
    const el = row(grid, 0) as HTMLElement;
    const lead = (el.querySelector('.group-lead') as HTMLElement).getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents((valueOf(grid, 0, 'amount') as HTMLElement).lastChild as Node);
    expect(range.getBoundingClientRect().right).to.be.at.most(lead.left + 0.5);
  });
});

describe('ae-grid aggregates: the Aggregate submenu and view.aggregates', () => {
  it('chooses the aggregate of a column from the keyboard, following the menu pattern', async () => {
    const grid = await grouped();
    const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    expect(grid.aggregates).to.deep.equal({});
    grid.focusCell(0, 'amount');
    grid.openColumnMenu('amount');
    const item = menuItem(grid, 'Aggregate');
    expect(item.getAttribute('role')).to.equal('menuitem');
    expect(item.getAttribute('aria-haspopup')).to.equal('menu');
    expect(item.getAttribute('aria-expanded')).to.equal('false');
    // One submenu mechanism for the whole grid: a submenu is a popup beside its item that
    // exists only while it is open (the cell context menu's submenus are the same).
    const submenu = () => root(grid).querySelector<HTMLElement>('[part~="submenu"]');
    expect(submenu()).to.equal(null);
    const choices = () => [
      ...(submenu() as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ];
    // ArrowDown goes to the next item of the menu; ArrowRight opens the submenu on the checked item.
    item.focus();
    press(grid, 'ArrowDown');
    expect(root(grid).activeElement?.getAttribute('role')).to.equal('menuitem');
    expect(root(grid).activeElement === item).to.equal(false);
    press(grid, 'ArrowUp');
    expect(root(grid).activeElement === item).to.equal(true);
    press(grid, 'ArrowRight');
    expect(item.getAttribute('aria-expanded')).to.equal('true');
    expect(submenu()?.getAttribute('role')).to.equal('menu');
    expect(submenu()?.getAttribute('aria-label')).to.equal('Aggregate');
    expect(choices().map((choice) => choice.textContent)).to.deep.equal([
      'Sum',
      'Average',
      'Minimum',
      'Maximum',
      'Count',
      'Distinct count',
      'None',
    ]);
    expect(
      choices()
        .map((choice) => choice.getAttribute('aria-checked'))
        .join(),
    ).to.equal('true,false,false,false,false,false,false');
    expect(root(grid).activeElement?.textContent).to.equal('Sum');
    await expect(grid).to.be.accessible();
    // Arrows stay inside the submenu and wrap.
    press(grid, 'ArrowUp');
    expect(root(grid).activeElement?.textContent).to.equal('None');
    press(grid, 'ArrowDown');
    press(grid, 'ArrowDown');
    expect(root(grid).activeElement?.textContent).to.equal('Average');
    // Escape and ArrowLeft close only the submenu and return to its item.
    press(grid, 'Escape');
    expect(submenu()).to.equal(null);
    expect(item.getAttribute('aria-expanded')).to.equal('false');
    expect(root(grid).activeElement === item).to.equal(true);
    expect(root(grid).querySelector('[role="menu"]') !== null).to.equal(true);
    press(grid, 'Enter');
    expect(submenu() !== null).to.equal(true);
    press(grid, 'ArrowLeft');
    expect(submenu()).to.equal(null);
    expect(root(grid).activeElement === item).to.equal(true);
    press(grid, ' ');
    press(grid, 'ArrowDown');
    expect(root(grid).activeElement?.textContent).to.equal('Average');
    press(grid, 'Enter');
    await grid.whenIdle();
    // Chosen: the menu is closed, focus is back on the header, the group rows show averages.
    expect(root(grid).querySelector('[role="menu"]') === null).to.equal(true);
    expect(focused(grid)).to.deep.equal([1, 3]);
    expect(grid.aggregates).to.deep.equal({ amount: 'avg' });
    expect(grid.view.aggregates).to.deep.equal({ amount: 'avg' });
    expect(views[views.length - 1]).to.deep.include({ reason: 'aggregate', source: 'user' });
    expect(live()).to.contain('Amount: average');
    const info = grid.getRow(0) as { group: { key: string; aggregates: Record<string, number> } };
    const amounts = data
      .filter((person) => person.city === info.group.key && person.amount !== null)
      .map((person) => person.amount as number);
    expect(info.group.aggregates.amount).to.equal(
      amounts.reduce((a, b) => a + b, 0) / amounts.length,
    );
    expect(valueOf(grid, 0, 'amount')?.textContent).to.contain('average');

    // The second Escape closes the whole menu.
    grid.openColumnMenu('amount');
    menuItem(grid, 'Aggregate').focus();
    press(grid, 'ArrowRight');
    expect(
      [...root(grid).querySelectorAll('[role="menuitemradio"][aria-checked="true"]')].map(
        (choice) => choice.textContent,
      ),
    ).to.deep.equal(['Average']);
    expect(root(grid).activeElement?.textContent).to.equal('Average');
    press(grid, 'Escape');
    press(grid, 'Escape');
    expect(root(grid).querySelector('[role="menu"]') === null).to.equal(true);
    expect(focused(grid)).to.deep.equal([1, 3]);
  });

  it('offers what fits the column, with the pointer too, and removes an aggregate', async () => {
    const grid = await grouped();
    grid.openColumnMenu('name');
    menuItem(grid, 'Aggregate').click();
    const labels = () =>
      [...root(grid).querySelectorAll('[role="menuitemradio"]')].map((item) => item.textContent);
    // A text column cannot be summed or averaged.
    expect(labels()).to.deep.equal(['Minimum', 'Maximum', 'Count', 'Distinct count', 'None']);
    expect(
      root(grid).querySelector('[role="menuitemradio"][aria-checked="true"]')?.textContent,
    ).to.equal('None');
    menuItem(grid, 'Distinct count').click();
    await grid.whenIdle();
    expect(grid.aggregates).to.deep.equal({ name: 'countDistinct' });
    const info = grid.getRow(0) as { group: { key: string; aggregates: Record<string, number> } };
    expect(info.group.aggregates.name).to.equal(
      new Set(
        data
          .filter((person) => person.city === info.group.key && person.name !== null)
          .map((person) => person.name),
      ).size,
    );
    // None on a column whose definition has an aggregate: stored as null, no value shown.
    grid.openColumnMenu('amount');
    menuItem(grid, 'Aggregate').click();
    menuItem(grid, 'None').click();
    await grid.whenIdle();
    expect(grid.aggregates).to.deep.equal({ name: 'countDistinct', amount: null });
    expect(valueOf(grid, 0, 'amount') === null).to.equal(true);
    expect(valueOf(grid, 0, 'name')?.textContent).to.match(/\d/);
    // Back to what the definition says: not a choice any more.
    grid.openColumnMenu('amount');
    menuItem(grid, 'Aggregate').click();
    menuItem(grid, 'Sum').click();
    await grid.whenIdle();
    expect(grid.aggregates).to.deep.equal({ name: 'countDistinct' });

    // Right to left: ArrowLeft opens, ArrowRight leaves.
    grid.setAttribute('dir', 'rtl');
    await grid.whenIdle();
    grid.openColumnMenu('amount');
    const item = menuItem(grid, 'Aggregate');
    item.focus();
    press(grid, 'ArrowRight');
    expect(item.getAttribute('aria-expanded')).to.equal('false');
    press(grid, 'ArrowLeft');
    expect(item.getAttribute('aria-expanded')).to.equal('true');
    press(grid, 'ArrowRight');
    expect(item.getAttribute('aria-expanded')).to.equal('false');
    grid.closePopups();
    grid.removeAttribute('dir');

    // Without groups, total row or tree there is nothing an aggregate would show in.
    grid.group = [];
    grid.grandTotal = false;
    await grid.whenIdle();
    grid.openColumnMenu('amount');
    expect(menuItems(grid).some((entry) => entry.textContent === 'Aggregate')).to.equal(false);
    grid.closePopups();
  });

  it('round-trips through the view and validates what it is given', async () => {
    const grid = await grouped();
    grid.aggregates = { amount: 'max', name: 'count', id: null };
    await grid.whenIdle();
    // `id` has no aggregate in its definition: null is not a difference.
    expect(grid.aggregates).to.deep.equal({ amount: 'max', name: 'count' });
    const view = JSON.parse(JSON.stringify(grid.view));
    expect(view.aggregates).to.deep.equal({ amount: 'max', name: 'count' });
    const other = await mount({ columns, data, view });
    expect(other.aggregates).to.deep.equal({ amount: 'max', name: 'count' });
    expect(JSON.parse(JSON.stringify(other.view))).to.deep.equal(view);
    expect((other.getRow(0) as { group: { aggregates: unknown } }).group.aggregates).to.deep.equal(
      (grid.getRow(0) as { group: { aggregates: unknown } }).group.aggregates,
    );
    // A view without the key returns the columns to their definitions.
    other.view = { ...view, aggregates: undefined };
    await other.whenIdle();
    expect(other.aggregates).to.deep.equal({});
    expect(other.view.aggregates).to.equal(undefined);
    expect(
      Object.keys((other.getRow(0) as { group: { aggregates: object } }).group.aggregates),
    ).to.deep.equal(['amount']);
    // Assigned before the columns: applied when they arrive.
    const late = await mount({ aggregates: { amount: 'min' }, data, group: [{ column: 'city' }] });
    late.columns = columns;
    await late.whenIdle();
    expect(late.aggregates).to.deep.equal({ amount: 'min' });

    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (message: string) => warnings.push(String(message));
    try {
      const hostile: unknown[] = [
        5,
        'sum',
        ['amount'],
        { nope: 'sum' },
        { name: 'sum' },
        { amount: 'explode' },
        { amount: { toString: () => 'sum' } },
        { amount: ['sum'] },
        Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`c${i}`, 'sum'])),
        JSON.parse('{"__proto__": {"amount": "max"}}'),
      ];
      for (const value of hostile) {
        grid.aggregates = value as never;
        await grid.whenIdle();
        expect(grid.aggregates, JSON.stringify(value)?.slice(0, 40)).to.deep.equal({});
        expect(grid.rowCount).to.equal(5);
      }
      expect(warnings.length).to.be.within(8, 20);
    } finally {
      console.warn = original;
    }
    // Still working after all that.
    grid.aggregates = { amount: 'none' as never };
    await grid.whenIdle();
    expect(grid.aggregates).to.deep.equal({ amount: null });
    expect(cell(grid, 0, 1)).to.not.equal(undefined);
  });
});

describe('ae-grid aggregates: tree data', () => {
  interface Node {
    id: number;
    parent: number | null;
    name: string;
    cost: number | null;
  }
  /** A deterministic forest: three roots, up to three children per row, some empty costs. */
  function forest(count: number): Node[] {
    const out: Node[] = [];
    for (let i = 0; i < count; i++) {
      const h = (Math.imul(i + 1, 2654435761) >>> 0) % 1000;
      out.push({
        id: i,
        parent: i < 3 ? null : Math.floor((i - 3) / 3),
        name: `node ${i}`,
        cost: h % 6 === 0 ? null : (h % 81) / 4 - 5,
      });
    }
    return out;
  }
  const treeColumns = [
    { id: 'name', header: 'Name', width: 220 },
    { id: 'cost', header: 'Cost', type: 'number' as const, aggregate: 'sum' as const },
    {
      id: 'filled',
      header: 'Filled',
      field: 'cost',
      type: 'number' as const,
      aggregate: 'count' as const,
    },
    { id: 'id', header: 'ID', type: 'number' as const },
  ];
  /** Reference: the costs of a row and of every row below it. */
  function subtree(
    nodes: Node[],
    id: number,
    keep: (node: Node) => boolean = () => true,
  ): number[] {
    const children = new Map<number, Node[]>();
    for (const node of nodes) {
      if (node.parent === null) continue;
      const list = children.get(node.parent) ?? [];
      list.push(node);
      children.set(node.parent, list);
    }
    const out: number[] = [];
    const walk = (node: Node) => {
      if (keep(node) && node.cost !== null) out.push(node.cost);
      for (const child of children.get(node.id) ?? []) walk(child);
    };
    walk(nodes[id]);
    return out;
  }
  const digits = (text: string | null | undefined) => (text ?? '').replace(/[^\d.-]/g, '');

  it('shows roll-up aggregates in rows with children, exactly, and own values in leaves', async () => {
    const nodes = forest(200);
    const grid = await mount({
      columns: treeColumns,
      data: nodes,
      rowId: 'id',
      tree: { parentField: 'parent' },
    });
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(200);
    let parents = 0;
    for (let i = 0; i < 200; i++) {
      const info = grid.getRow(i);
      const node = nodes[info?.rowId as number];
      if (!info?.tree) throw new Error('expected a tree row');
      if (info.tree.childCount === 0) {
        expect(info.tree.aggregates).to.equal(undefined);
        continue;
      }
      parents++;
      const costs = subtree(nodes, node.id);
      expect(info.tree.aggregates, `row ${node.id}`).to.deep.equal({
        cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
        filled: costs.length,
      });
      // The row's own value is still its data.
      expect((info.data as unknown as Node).cost).to.equal(node.cost);
    }
    expect(parents).to.be.greaterThan(50);
    // On screen: parents show the roll-up (marked), leaves their own value.
    for (const index of [0, 1, 5]) {
      const info = grid.getRow(index);
      const node = nodes[info?.rowId as number];
      const shown = grid.getCellElement(index, 'cost') as HTMLElement;
      if (info?.tree?.childCount) {
        expect(shown.hasAttribute('data-rollup')).to.equal(true);
        expect(digits(shown.textContent)).to.equal(digits(String(info.tree.aggregates?.cost)));
        expect(grid.getCellElement(index, 'filled')?.textContent).to.equal(
          String(info.tree.aggregates?.filled),
        );
      } else {
        expect(shown.hasAttribute('data-rollup')).to.equal(false);
        expect(digits(shown.textContent)).to.equal(
          node.cost === null ? '' : digits(String(node.cost)),
        );
      }
    }
    // Scrolling recycles the cells: leaves at the end show their own values again.
    grid.scrollToRow(199);
    await grid.whenIdle();
    const leaf = grid.getRow(198);
    expect(leaf?.tree?.childCount).to.equal(0);
    const leafCell = grid.getCellElement(198, 'cost') as HTMLElement;
    expect(leafCell.hasAttribute('data-rollup')).to.equal(false);
    const own = nodes[leaf?.rowId as number].cost;
    expect(digits(leafCell.textContent)).to.equal(own === null ? '' : digits(String(own)));
    await expect(grid).to.be.accessible();

    // A filter: the roll-up covers the rows on display (matches and the ancestors kept for them).
    grid.filters = { id: { kind: 'number', op: 'gte', value: 150 } };
    await grid.whenIdle();
    const shownIds = new Set<number>();
    for (let i = 0; i < grid.rowCount; i++) shownIds.add(grid.getRow(i)?.rowId as number);
    expect(shownIds.has(0)).to.equal(true);
    const first = grid.getRow(0);
    const kept = subtree(nodes, first?.rowId as number, (node) => shownIds.has(node.id));
    expect(first?.tree?.aggregates?.cost).to.equal(kept.reduce((a, b) => a + b, 0));

    // Another aggregate from the view: the roll-ups follow; without one, cells show own values.
    grid.filters = {};
    grid.aggregates = { cost: 'max', filled: null };
    await grid.whenIdle();
    grid.scrollToRow(0);
    await grid.whenIdle();
    expect(grid.getRow(0)?.tree?.aggregates).to.deep.equal({
      cost: Math.max(...subtree(nodes, grid.getRow(0)?.rowId as number)),
    });
    const filled = grid.getCellElement(0, 'filled') as HTMLElement;
    expect(filled.hasAttribute('data-rollup')).to.equal(false);
    expect(digits(filled.textContent)).to.equal(digits(String(nodes[0].cost ?? '')));
    // Leaving tree mode: no roll-ups left behind.
    grid.tree = null;
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[data-rollup]').length).to.equal(0);
    expect(digits(grid.getCellElement(0, 'cost')?.textContent)).to.equal(
      digits(String(nodes[0].cost ?? '')),
    );
  });

  it('builds the tree from a path field: arrays, delimited strings, missing ancestors', async () => {
    const files = [
      { path: 'docs', name: 'docs', size: null },
      { path: 'docs/api', name: 'api', size: null },
      { path: 'docs/api/grid.md', name: 'grid.md', size: 12 },
      { path: 'docs/api/tree.md', name: 'tree.md', size: 30 },
      { path: 'docs/readme.md', name: 'readme.md', size: 5 },
      // No row for "src" or "src/deep": a top-level row, and the parent of what is below it.
      { path: 'src/deep/er', name: 'er', size: 1 },
      { path: 'src/deep/er/x/y/file.ts', name: 'file.ts', size: 7 },
      // Arrays: a segment may contain the delimiter. Empty segments and slashes at the ends are dropped.
      { path: ['lib'], name: 'lib', size: null },
      { path: ['lib', 'a/b'], name: 'a/b', size: 2 },
      { path: '/docs//api/extra.md/', name: 'extra.md', size: 100 },
      // Not paths: top-level rows.
      { path: null, name: 'none', size: 3 },
      { path: 42, name: 'number', size: 4 },
      { path: '', name: 'empty', size: 6 },
      { path: { a: 1 }, name: 'object', size: 8 },
    ];
    const grid = await mount({
      columns: [
        { id: 'name', header: 'Name', width: 240 },
        { id: 'size', header: 'Size', type: 'number', aggregate: 'sum' },
      ],
      data: files,
      tree: { pathField: 'path' },
    });
    expect(grid.tree).to.deep.equal({ pathField: 'path' });
    expect(grid.getAttribute('role')).to.equal('treegrid');
    grid.expandAll();
    await grid.whenIdle();
    const shape = Array.from({ length: grid.rowCount }, (_, i) => {
      const info = grid.getRow(i);
      return [
        (info as { data: { name: string } }).data.name,
        info?.tree?.level,
        info?.tree?.parentId,
        info?.tree?.aggregates?.size,
      ];
    });
    expect(shape).to.deep.equal([
      ['docs', 0, null, 147],
      ['api', 1, 0, 142],
      ['grid.md', 2, 1, undefined],
      ['tree.md', 2, 1, undefined],
      ['extra.md', 2, 1, undefined],
      ['readme.md', 1, 0, undefined],
      ['er', 0, null, 8],
      ['file.ts', 1, 5, undefined],
      ['lib', 0, null, 2],
      ['a/b', 1, 7, undefined],
      ['none', 0, null, undefined],
      ['number', 0, null, undefined],
      ['empty', 0, null, undefined],
      ['object', 0, null, undefined],
    ]);
    expect(row(grid, 1)?.getAttribute('aria-level')).to.equal('2');
    expect(grid.getCellElement(0, 'size')?.textContent).to.equal('147');
    // Keyboard: ArrowLeft on the tree cell closes the row.
    grid.focusCell(0, 'name');
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(9);
    expect(grid.getCellElement(0, 'size')?.textContent).to.equal('147');

    // Another delimiter, and the view round trip.
    grid.data = [
      { path: 'a', name: 'a', size: 1 },
      { path: 'a::b', name: 'b', size: 2 },
      { path: 'a::b::c/d', name: 'c/d', size: 3 },
    ];
    grid.tree = { pathField: 'path', pathDelimiter: '::' };
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(Array.from({ length: 3 }, (_, i) => grid.getRow(i)?.tree?.level)).to.deep.equal([
      0, 1, 2,
    ]);
    // Like `rowId`, `tree` says how the data is structured: a property, not part of the view.
    // What is open is in the view.
    const view = JSON.parse(JSON.stringify(grid.view));
    expect(view.expansion.default).to.equal('expanded');
    const other = await mount({ columns: grid.columns, data: grid.data, tree: grid.tree, view });
    expect(other.tree).to.deep.equal({ pathField: 'path', pathDelimiter: '::' });
    expect(other.rowCount).to.equal(3);
    expect(other.getRow(0)?.tree?.aggregates).to.deep.equal({ size: 6 });

    // Hostile values: ignored or defaulted, never a crash.
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (message: string) => warnings.push(String(message));
    try {
      for (const value of [
        { pathField: 5 },
        { pathField: '' },
        { pathField: 'path', pathDelimiter: '' },
        { pathField: 'path', pathDelimiter: 'x'.repeat(100) },
        { pathField: 'path', pathDelimiter: 7 },
        { pathField: 'nope' },
      ]) {
        grid.tree = value as never;
        await grid.whenIdle();
        expect(grid.rowCount).to.be.within(1, 3);
      }
      grid.tree = { pathField: 'path' };
      grid.data = [
        { path: Array.from({ length: 100_000 }, (_, i) => `s${i}`), name: 'long', size: 1 },
        { path: 'x'.repeat(200_000), name: 'huge', size: 2 },
        { path: ['a', { b: 1 }, null, ['c']], name: 'mixed', size: 3 },
        { path: 'a', name: 'a', size: 4 },
      ];
      await grid.whenIdle();
      expect(grid.rowCount).to.be.within(2, 4);
      expect(warnings.length).to.be.within(1, 12);
    } finally {
      console.warn = original;
    }
  });

  it('keeps a path tree when the path is a column too: filter, sort, another delimiter', async () => {
    const files = [
      { path: 'a', size: 1 },
      { path: 'a/b', size: 2 },
      { path: 'a/b/c.d', size: 4 },
      { path: 'a.b', size: 8 },
      { path: 'a/z', size: 16 },
    ];
    const grid = await mount({
      columns: [
        { id: 'path', header: 'Path', width: 240, aggregate: 'count' },
        { id: 'size', header: 'Size', type: 'number', aggregate: 'sum' },
      ],
      data: files,
      tree: { pathField: 'path' },
    });
    grid.expandAll();
    await grid.whenIdle();
    const shape = () =>
      Array.from({ length: grid.rowCount }, (_, i) => {
        const info = grid.getRow(i) as { data: { path: string }; tree: { level: number } };
        return `${info.data.path}@${info.tree.level}`;
      });
    expect(shape()).to.deep.equal(['a@0', 'a/b@1', 'a/b/c.d@2', 'a/z@1', 'a.b@0']);
    // The column that shows the hierarchy keeps the row's own text; its roll-up is in getRow().
    expect(grid.getCellElement(0, 'path')?.textContent).to.equal('a');
    expect(grid.getCellElement(0, 'path')?.hasAttribute('data-rollup')).to.equal(false);
    expect(grid.getRow(0)?.tree?.aggregates).to.deep.equal({ path: 4, size: 23 });
    expect(grid.getCellElement(0, 'size')?.textContent).to.equal('23');
    // A filter on the path column sees the text as it is in the data; ancestors stay.
    grid.filters = { path: { kind: 'text', op: 'contains', value: 'b/c.d' } };
    await grid.whenIdle();
    expect(shape()).to.deep.equal(['a@0', 'a/b@1', 'a/b/c.d@2']);
    expect(grid.getRow(0)?.tree?.aggregates?.size).to.equal(7);
    // A sort on it orders siblings.
    grid.filters = {};
    grid.sort = [{ column: 'path', direction: 'desc' }];
    await grid.whenIdle();
    expect(shape()).to.deep.equal(['a.b@0', 'a@0', 'a/z@1', 'a/b@1', 'a/b/c.d@2']);
    // Another delimiter over the same data reads the paths again.
    grid.sort = [];
    grid.tree = { pathField: 'path', pathDelimiter: '.' };
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(shape()).to.deep.equal(['a@0', 'a.b@1', 'a/b@0', 'a/b/c.d@0', 'a/z@0']);
    grid.tree = { pathField: 'path' };
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(shape()).to.deep.equal(['a@0', 'a/b@1', 'a/b/c.d@2', 'a/z@1', 'a.b@0']);
  });

  it('pins the total row over one million rows, at any scroll position', async function () {
    this.timeout(120_000);
    const n = 1_000_000;
    const value = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      value[i] = (((Math.imul(i + 1, 2654435761) >>> 0) >>> 8) % 4001) / 4 - 500;
      sum += value[i];
    }
    const grid = await mount({
      columns: [{ id: 'value', type: 'number', aggregate: 'sum', width: 200 }],
      data: { columns: { value }, rowCount: n },
      grandTotal: true,
    });
    expect(grid.rowCount).to.equal(n + 1);
    const edge = viewport(grid).getBoundingClientRect().bottom;
    for (const target of [0, 500_000, n - 1, n]) {
      grid.scrollToRow(target);
      await grid.whenIdle();
      const total = row(grid, n) as HTMLElement;
      expect(Math.abs(bottomOf(total) - edge), `scrolled to ${target}`).to.be.below(1.5);
      expect(total.getAttribute('aria-rowindex')).to.equal(String(n + 2));
    }
    expect(
      Math.abs(
        bottomOf(row(grid, n - 1) as HTMLElement) -
          (row(grid, n) as HTMLElement).getBoundingClientRect().top,
      ),
    ).to.be.below(1.5);
    expect((grid.getRow(n) as { aggregates: Record<string, number> }).aggregates.value).to.equal(
      sum,
    );
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.below(60);
  });

  it('rolls up a tree of one million rows in the Worker', async function () {
    this.timeout(120_000);
    const n = 1_000_000;
    const parent = new Int32Array(n);
    const value = new Float64Array(n);
    const id = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      id[i] = i;
      parent[i] = i < 4 ? -1 : Math.floor((i - 4) / 10);
      value[i] = (((Math.imul(i + 1, 2654435761) >>> 0) >>> 8) % 4001) / 4 - 500;
    }
    // Reference: children come after their parents, so one backwards pass sums the subtrees.
    const sums = Float64Array.from(value);
    for (let i = n - 1; i >= 4; i--) sums[parent[i]] += sums[i];
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number', width: 200 },
        { id: 'value', type: 'number', aggregate: 'sum' },
      ],
      data: { columns: { id, parent, value }, rowCount: n },
      tree: { parentField: 'parent' },
    });
    expect(grid.rowCount).to.equal(4);
    for (let i = 0; i < 4; i++) {
      expect(grid.getRow(i)?.tree?.aggregates?.value, `root ${i}`).to.equal(sums[i]);
    }
    grid.setRowExpanded(1, true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(14);
    const child = grid.getRow(2);
    expect(child?.tree?.aggregates?.value).to.equal(sums[child?.rowId as number]);
    expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.below(200);
    expect(root(grid).querySelectorAll('[data-rollup]').length).to.equal(14);
  });
});
