/**
 * A grid that leaves the document is held by nothing, whenever it leaves: before its first
 * render, right after it, or after its features were used. Over rounds of creating and removing
 * a grid, the nodes and listeners that are alive after a collection do not grow. A grid that is
 * taken out and put back, before or after its first render, works as before.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { AeGrid as AeGridClass, defineAeGrid } from '../src/index';
import { root, rows } from './helpers';
import { heap, keyPress } from './input';
import { FakeServer, saleColumns, sales } from './server-fake';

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
  grandTotal: true,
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

  it('holds nothing when it was never in a document', async () => {
    const grown = await growth(async () => {
      // Created and filled, and dropped: the constructor and the setters attach nothing.
      const grid = make(everything);
      grid.sort = [{ column: 'name', direction: 'desc' }];
      await frame();
    }, ROUNDS);
    expectReleased(grown);
  });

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

  /**
   * What a grid showed before it left: the name of the case, the properties, what was done, and
   * a selector of what must then be on display in the grid (so that each case used its feature).
   */
  const uses: Array<[string, object, (grid: AeGrid) => void | Promise<unknown>, string]> = [
    ['the column menu', {}, (grid) => grid.openColumnMenu('name'), '[role="menu"]'],
    ['a filter panel', {}, (grid) => grid.openColumnFilter('name'), '[part~="filter-panel"]'],
    [
      'the cell context menu',
      {},
      (grid) => void grid.openContextMenu(1, 'name'),
      '[part~="context-menu"]',
    ],
    [
      'the find bar and a count',
      {},
      (grid) => {
        grid.openFind();
        grid.find = { query: 'n1' };
      },
      '[part~="find-bar"]',
    ],
    [
      'a cell editor',
      { editMode: 'apply' },
      (grid) => void grid.startEditing(1, 'name'),
      '[part~="editor"]',
    ],
    [
      'a note editor',
      { notes: [{ rowId: 1, columnId: 'name', text: 'x' }] },
      (grid) => void grid.editNote(2, 'name'),
      '[part~="note-editor"]',
    ],
    [
      'a cell range and the status bar',
      { cellSelection: 'range', statusBar: true },
      (grid) => {
        grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'id', endColumn: 'when' }] as never;
      },
      '[part~="status-item"][data-item="sum"]',
    ],
    [
      'the filter row',
      { filterRow: true },
      (grid) => {
        grid.filters = { name: { kind: 'text', op: 'contains', value: 'n1' } };
      },
      '[part~="filter-cell"]',
    ],
    ['the side bar', { sideBar: { open: 'columns' } }, () => {}, '[part~="side-panel"]'],
    ['pages', { pagination: { pageSize: 20 } }, (grid) => void grid.goToPage(2), '[part~="pager"]'],
    [
      'groups and a total row',
      { group: [{ column: 'name' }], grandTotal: true },
      (grid) => grid.expandAll(),
      '[part~="row"][aria-level="2"]',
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
      '[part~="detail-grid"]',
    ],
    [
      'a pivot',
      { pivot: { rows: [{ column: 'name' }], values: [{ column: 'amount', aggregate: 'sum' }] } },
      () => {},
      '[part~="header-group-row"], [part~="row"]',
    ],
    [
      'an export that is running',
      {},
      (grid) => void grid.exportCsv().catch(() => {}),
      '[part~="row"]',
    ],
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
      '[part~="pinned-row"]',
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
      '[part~="tree-toggle"]',
    ],
  ];

  AeGridClass.registerStatusItem('release-test-item', {
    create: (context) => {
      context.element.textContent = 'item';
    },
  });
  AeGridClass.registerOverlay('release-test-empty', {
    create: (context) => {
      context.element.textContent = 'nothing';
    },
  });
  uses.push(
    [
      'merged cells and column groups',
      {
        columns: [
          { id: 'id', type: 'number' as const },
          { id: 'name', rowSpan: true },
          { id: 'amount', type: 'number' as const },
        ],
        data: data().map((record) => ({ ...record, name: `n${Math.floor(record.id / 4)}` })),
        columnGroups: [{ id: 'both', header: 'Both', children: ['name', 'amount'] }],
      },
      () => {},
      '[part~="header-group-cell"]',
    ],
    [
      'rows that can be dragged out and dropped in, and tooltips',
      {
        rowDrag: true,
        rowDrop: true,
        columns: columns.map((column) => ({ ...column, tooltip: true })),
      },
      () => {},
      '[part~="row-drag-handle"]',
    ],
    [
      'the fill handle and batch editing',
      { cellSelection: 'range', fillHandle: true, editBatch: true, editMode: 'apply' },
      (grid) => {
        grid.ranges = [
          { startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'amount' },
        ] as never;
      },
      '[part~="fill-handle"]',
    ],
    [
      'the advanced filter bar and a row filter',
      {
        advancedFilterBar: true,
        advancedFilter: {
          op: 'or',
          conditions: [
            { column: 'name', kind: 'set', values: ['n1', 'n2'] },
            { column: 'amount', kind: 'number', op: 'between', value: 1, valueTo: 50 },
          ],
        },
      },
      (grid) => {
        grid.rowFilter = { ids: [1, 2, 3, 10], mode: 'include' };
      },
      '[part~="advanced-filter-bar"]',
    ],
    [
      'calculated columns',
      { columns: [...columns, { id: 'twice', type: 'number' as const, formula: '[amount] * 2' }] },
      () => {},
      '[part~="cell"][data-col="twice"], [part~="cell"]',
    ],
    [
      'components of the page in the status bar and as an overlay',
      {
        statusBar: true,
        allowCustomStatusItems: true,
        statusItems: [{ kind: 'custom', name: 'release-test-item' }],
        allowCustomOverlays: true,
        overlays: { empty: { kind: 'custom', name: 'release-test-empty' } },
      },
      (grid) => {
        grid.data = [];
      },
      '[part~="overlay-custom"]',
    ],
  );

  for (const [name, props, use, shown] of uses) {
    it(`is released after it showed ${name}`, async () => {
      const grown = await growth(async () => {
        const grid = make(props);
        document.body.appendChild(grid);
        await grid.whenIdle();
        await frame();
        await use(grid);
        await grid.whenIdle();
        await frame();
        expect(root(grid).querySelector(shown) !== null, `${shown} on display`).to.equal(true);
        // Whatever is open stays open: the grid leaves as it is.
        grid.remove();
        await frame();
        await wait(20);
      }, 3);
      expectReleased(grown);
    });
  }

  for (const [name, remote, props] of [
    ['a flat list', { rowCount: 600 }, {}],
    ['groups', { group: true }, { group: [{ column: 'region' }], grandTotal: true }],
  ] as const) {
    it(`is released when an answer of the server arrives after it left (${name})`, async () => {
      let answered = 0;
      const grown = await growth(async () => {
        const grid = document.createElement('ae-grid') as AeGrid;
        grid.setAttribute('aria-label', 'Test grid');
        grid.style.cssText = 'display:block;width:780px;height:400px';
        Object.assign(grid, { columns: saleColumns, rowId: 'id', statusBar: true, ...props });
        document.body.appendChild(grid);
        // The first answer comes while the grid is shown, the later ones after it left.
        let asked = 0;
        const server = new FakeServer(grid, sales(600), { latency: () => (asked++ ? 40 : 2) });
        grid.remote = { debounce: 0, ...remote };
        await grid.whenIdle();
        await wait(25);
        await grid.whenIdle();
        const before = server.requests.length;
        if (grid.group.length) grid.expandAll();
        else grid.scrollToRow(400);
        await grid.whenIdle();
        await frame();
        expect(server.requests.length).to.be.greaterThan(before);
        grid.remove();
        await server.quiet();
        answered += server.requests.length - before;
        await wait(20);
      }, 3);
      expect(answered).to.be.greaterThan(4);
      expectReleased(grown);
    });
  }

  it('is released when it leaves while its rows are being sorted in the background', async () => {
    const many = Array.from({ length: 60_000 }, (_, i) => ({
      id: i,
      name: `n${(i * 7919) % 60_000}`,
    }));
    const grown = await growth(async () => {
      const grid = make({ columns: [{ id: 'id', type: 'number' }, { id: 'name' }], data: many });
      document.body.appendChild(grid);
      await grid.whenIdle();
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.updateComplete;
      grid.remove();
      await grid.whenIdle();
      await frame();
    }, 3);
    expectReleased(grown);
  });

  for (const count of [200, 60_000]) {
    it(`takes a change while it is outside the document and shows it when it is put back (${count} rows)`, async () => {
      const records = Array.from({ length: count }, (_, i) => ({ id: i, name: `n${i % 9}` }));
      const grid = make({ columns: [{ id: 'id', type: 'number' }, { id: 'name' }], data: records });
      document.body.appendChild(grid);
      try {
        await grid.whenIdle();
        grid.remove();
        grid.sort = [{ column: 'id', direction: 'desc' }];
        // It answers, whether or not it computed while it was away.
        const answered = await Promise.race([grid.whenIdle().then(() => 'idle'), wait(5000)]);
        expect(answered).to.equal('idle');
        grid.data = records.slice(0, count - 50);
        expect(await Promise.race([grid.whenIdle().then(() => 'idle'), wait(5000)])).to.equal(
          'idle',
        );
        document.body.appendChild(grid);
        await grid.whenIdle();
        await frame();
        expect(grid.filteredRowCount).to.equal(count - 50);
        expect(grid.getCellElement(0, 'id')?.textContent).to.equal(String(count - 51));
        // And it goes on working.
        grid.sort = [{ column: 'id', direction: 'asc' }];
        await grid.whenIdle();
        expect(grid.getCellElement(0, 'id')?.textContent).to.equal('0');
      } finally {
        grid.remove();
      }
    });
  }

  /** Methods called on a grid that was removed: the name, the properties, the call, its answer. */
  const calls: Array<[string, object, (grid: AeGrid) => unknown, unknown]> = [
    ['openColumnMenu()', {}, (grid) => grid.openColumnMenu('name'), undefined],
    ['openColumnFilter()', {}, (grid) => grid.openColumnFilter('name'), undefined],
    ['openColumnChooser()', {}, (grid) => grid.openColumnChooser(), undefined],
    ['openContextMenu()', {}, (grid) => grid.openContextMenu(1, 'name'), false],
    ['openFind()', {}, (grid) => grid.openFind(), undefined],
    ['openAdvancedFilter()', {}, (grid) => grid.openAdvancedFilter(), undefined],
    [
      'showNote()',
      { notes: [{ rowId: 1, columnId: 'name', text: 'x' }] },
      (grid) => grid.showNote(1, 'name'),
      false,
    ],
    ['editNote()', {}, (grid) => grid.editNote(1, 'name'), false],
    ['startEditing()', { editMode: 'apply' }, (grid) => grid.startEditing(1, 'name'), true],
    [
      'setDetailExpanded()',
      { detail: { field: 'orders', columns: [{ id: 'no' }], rowId: 'no' } },
      (grid) => grid.setDetailExpanded(2, true),
      true,
    ],
    [
      'scrollToRow() and focusCell()',
      {},
      (grid) => {
        grid.scrollToRow(150);
        grid.focusCell(3, 'name');
      },
      undefined,
    ],
    [
      'a cell range',
      { cellSelection: 'range', statusBar: true },
      (grid) => {
        grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'id', endColumn: 'when' }] as never;
      },
      undefined,
    ],
    ['expandAll()', { group: [{ column: 'name' }] }, (grid) => grid.expandAll(), undefined],
    ['goToPage()', { pagination: { pageSize: 20 } }, (grid) => grid.goToPage(3), true],
    [
      'find',
      {},
      (grid) => {
        grid.find = { query: 'n1' };
      },
      undefined,
    ],
  ];

  for (const [name, props, call, answer] of calls) {
    it(`is released after ${name} on a grid that was removed`, async () => {
      const answers: unknown[] = [];
      const grown = await growth(async () => {
        const grid = make(props);
        document.body.appendChild(grid);
        await grid.whenIdle();
        await frame();
        grid.remove();
        await frame();
        // It does not throw, whatever it can do without a document.
        answers.push(call(grid));
        await grid.whenIdle();
        await wait(30);
      }, 3);
      expect(answers).to.deep.equal(Array.from({ length: 5 }, () => answer));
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
