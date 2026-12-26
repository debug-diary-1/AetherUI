/**
 * A grid that leaves the document is held by nothing, whenever it leaves: before its first
 * render, right after it, or after its features were used. Over rounds of creating and removing
 * a grid, the nodes and listeners that are alive after a collection do not grow. A grid that is
 * taken out and put back, before or after its first render, works as before.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { defineAeGrid } from '../src/index';
import { root, rows } from './helpers';
import { heap, keyPress } from './input';

defineAeGrid();

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const columns = [
  { id: 'id', type: 'number' as const },
  { id: 'name', editable: true },
  { id: 'amount', type: 'number' as const },
  { id: 'when', type: 'date' as const },
];
const data = () =>
  Array.from({ length: 200 }, (_, i) => ({
    id: i,
    name: `n${i % 9}`,
    amount: i * 3,
    when: `2024-01-${String(1 + (i % 28)).padStart(2, '0')}`,
    orders: [{ no: `${i}-a`, sum: i }],
  }));

function make(props: object = {}): AeGrid {
  const grid = document.createElement('ae-grid') as AeGrid;
  grid.setAttribute('aria-label', 'Test grid');
  grid.style.cssText = 'display:block;width:780px;height:400px';
  Object.assign(grid, { columns, data: data(), rowId: 'id', ...props });
  return grid;
}

/** Growth of what is alive over `rounds` rounds, after two rounds of warming up. */
async function growth(
  round: () => Promise<void>,
  rounds: number,
): Promise<{ nodes: number; listeners: number }> {
  await round();
  await round();
  const start = await heap();
  for (let i = 0; i < rounds; i++) await round();
  await wait(30);
  const end = await heap();
  return { nodes: end.nodes - start.nodes, listeners: end.listeners - start.listeners };
}

// A grid is some hundreds of nodes and about seventy listeners. A round that left one behind
// would add that every time; the bounds are a fraction of one grid over all rounds.
const ROUNDS = 5;
const NODES = 40;
const LISTENERS = 12;

function expectReleased(grown: { nodes: number; listeners: number }): void {
  expect(grown.nodes < NODES, `nodes grew by ${grown.nodes}`).to.equal(true);
  expect(grown.listeners < LISTENERS, `listeners grew by ${grown.listeners}`).to.equal(true);
}

/** Every feature that is a property, switched on at once. */
const everything = {
  statusBar: true,
  filterRow: true,
  pagination: true,
  sideBar: { open: 'columns' },
  rowNumbers: true,
  rowDrag: true,
  checkboxSelection: true,
  selectionMode: 'multiple',
  cellSelection: 'range',
  editMode: 'apply',
  find: { query: 'n1' },
  notes: [{ rowId: 1, columnId: 'name', text: 'a note' }],
  detail: { field: 'orders', columns: [{ id: 'no' }, { id: 'sum', type: 'number' }], rowId: 'no' },
  totalRow: true,
};

describe('ae-grid: a grid that leaves the document', function () {
  this.timeout(120_000);

  for (const [name, props] of [
    ['a plain grid', {}],
    ['a grid with every feature switched on', everything],
  ] as const) {
    it(`is released when it is removed before its first render (${name})`, async () => {
      const grown = await growth(async () => {
        const grid = make(props);
        document.body.appendChild(grid);
        // Removed in the same task: the element still renders once, outside the document.
        grid.remove();
        await grid.updateComplete;
        await frame();
        await frame();
      }, ROUNDS);
      expectReleased(grown);
    });

    it(`is released when it is removed right after its first render (${name})`, async () => {
      const grown = await growth(async () => {
        const grid = make(props);
        document.body.appendChild(grid);
        await grid.updateComplete;
        grid.remove();
        await frame();
        await frame();
      }, ROUNDS);
      expectReleased(grown);
    });
  }

  it('is released when its properties change while it is outside the document', async () => {
    const grown = await growth(async () => {
      const grid = make(everything);
      document.body.appendChild(grid);
      await grid.whenIdle();
      grid.remove();
      Object.assign(grid, { sort: [{ column: 'name', direction: 'desc' }], filterRow: false });
      await grid.updateComplete;
      grid.data = data().slice(0, 30);
      await grid.updateComplete;
      await frame();
    }, ROUNDS);
    expectReleased(grown);
  });

  const uses: Array<[string, object, (grid: AeGrid) => void | Promise<unknown>]> = [
    ['the column menu', {}, (grid) => grid.openColumnMenu('name')],
    ['a filter panel', {}, (grid) => grid.openColumnFilter('name')],
    ['the cell context menu', {}, (grid) => void grid.openContextMenu(1, 'name')],
    [
      'the find bar and a count',
      {},
      (grid) => {
        grid.openFind();
        grid.find = { query: 'n1' };
      },
    ],
    ['a cell editor', { editMode: 'apply' }, (grid) => void grid.startEditing(1, 'name')],
    [
      'a note editor',
      { notes: [{ rowId: 1, columnId: 'name', text: 'x' }], editableNotes: true },
      (grid) => void grid.editNote(2, 'name'),
    ],
    [
      'a cell range and the status bar',
      { cellSelection: 'range', statusBar: true },
      (grid) => {
        grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'id', endColumn: 'when' }] as never;
      },
    ],
    [
      'the filter row',
      { filterRow: true },
      (grid) => {
        grid.filters = { name: { kind: 'text', op: 'contains', value: 'n1' } };
      },
    ],
    ['the side bar', { sideBar: { open: 'columns' } }, () => {}],
    ['pages', { pagination: true, pageSize: 20 }, (grid) => void grid.goToPage(2)],
    [
      'groups and a total row',
      { groupBy: [{ column: 'name' }], totalRow: true },
      (grid) => grid.expandAll(),
    ],
    [
      'an open detail',
      {
        detail: {
          field: 'orders',
          columns: [{ id: 'no' }, { id: 'sum', type: 'number' }],
          rowId: 'no',
        },
      },
      (grid) => void grid.setDetailExpanded(2, true),
    ],
    [
      'a pivot',
      { pivot: { rows: [{ column: 'name' }], values: [{ column: 'amount', aggregate: 'sum' }] } },
      () => {},
    ],
    ['an export that is running', {}, (grid) => void grid.exportCsv().catch(() => {})],
    [
      'row numbers, drag handles, checkboxes and a pinned row',
      {
        rowNumbers: true,
        rowDrag: true,
        checkboxSelection: true,
        selectionMode: 'multiple',
        pinnedRows: { top: [{ id: -1, name: 'top' }] },
      },
      (grid) => {
        grid.selectedRowIds = [1, 2];
      },
    ],
    [
      'tree rows',
      {
        tree: { parentField: 'parent' },
        data: Array.from({ length: 50 }, (_, i) => ({
          id: i,
          name: `n${i}`,
          parent: i % 5 === 0 ? null : i - (i % 5),
        })),
      },
      (grid) => grid.expandAll(),
    ],
  ];

  for (const [name, props, use] of uses) {
    it(`is released after it showed ${name}`, async () => {
      const grown = await growth(async () => {
        const grid = make(props);
        document.body.appendChild(grid);
        await grid.whenIdle();
        await frame();
        await use(grid);
        await grid.whenIdle();
        await frame();
        // Whatever is open stays open: the grid leaves as it is.
        grid.remove();
        await frame();
        await wait(20);
      }, 3);
      expectReleased(grown);
    });
  }

  /** The grid works: it paints rows, follows its size, opens a menu and closes it on Escape. */
  async function expectWorking(grid: AeGrid): Promise<void> {
    await grid.whenIdle();
    await frame();
    const shown = rows(grid).length;
    expect(shown).to.be.greaterThan(8);
    // Its size is observed: a lower grid paints fewer rows.
    grid.style.height = '160px';
    await frame();
    await frame();
    await grid.whenIdle();
    expect(rows(grid).length).to.be.lessThan(shown);
    // Sorting through the public interface paints the new order.
    grid.sort = [{ column: 'id', direction: 'desc' }];
    await grid.whenIdle();
    expect(grid.getCellElement(0, 'id')?.textContent).to.equal('199');
    // A layer's popup opens, and the keyboard reaches it.
    grid.openColumnMenu('name');
    await grid.whenIdle();
    expect(root(grid).querySelector('[role="menu"]') !== null).to.equal(true);
    await keyPress('Escape');
    await grid.whenIdle();
    expect(root(grid).querySelector('[role="menu"]') === null).to.equal(true);
    // The find layer counts.
    const counted = new Promise<number>((resolve) => {
      const listener = (event: Event) => {
        const detail = (event as CustomEvent<{ searching: boolean; matchCount: number }>).detail;
        if (detail.searching) return;
        grid.removeEventListener('ae-grid-find', listener);
        resolve(detail.matchCount);
      };
      grid.addEventListener('ae-grid-find', listener);
    });
    grid.find = { query: 'n1', columns: ['name'] };
    expect(await counted).to.equal(data().filter((record) => record.name === 'n1').length);
    grid.find = null;
  }

  it('works when it is taken out and put back before its first render, and is released after', async () => {
    const grid = make();
    document.body.appendChild(grid);
    grid.remove();
    document.body.appendChild(grid);
    try {
      await expectWorking(grid);
    } finally {
      grid.remove();
    }
    const grown = await growth(async () => {
      const each = make();
      document.body.appendChild(each);
      each.remove();
      document.body.appendChild(each);
      await each.whenIdle();
      await frame();
      each.remove();
      await frame();
    }, ROUNDS);
    expectReleased(grown);
  });

  it('works when it is put back after it rendered outside the document, and is released after', async () => {
    const grid = make();
    document.body.appendChild(grid);
    grid.remove();
    // The first render happens outside the document.
    await grid.updateComplete;
    await frame();
    document.body.appendChild(grid);
    try {
      await expectWorking(grid);
    } finally {
      grid.remove();
    }
    const grown = await growth(async () => {
      const each = make(everything);
      document.body.appendChild(each);
      each.remove();
      await each.updateComplete;
      document.body.appendChild(each);
      await each.whenIdle();
      await frame();
      each.remove();
      await frame();
    }, ROUNDS);
    expectReleased(grown);
  });

  it('works when it is taken out and put back after its first render, and is released after', async () => {
    const grid = make();
    document.body.appendChild(grid);
    await grid.whenIdle();
    grid.remove();
    await frame();
    const other = document.createElement('div');
    document.body.appendChild(other);
    other.appendChild(grid);
    try {
      await expectWorking(grid);
    } finally {
      other.remove();
    }
    const grown = await growth(async () => {
      const each = make(everything);
      document.body.appendChild(each);
      await each.whenIdle();
      each.remove();
      await frame();
      document.body.appendChild(each);
      await each.whenIdle();
      await frame();
      each.remove();
      await frame();
    }, ROUNDS);
    expectReleased(grown);
  });
});
