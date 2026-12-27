/**
 * A control inside the grid answers every activation of its element: a press with a pointer,
 * `click()` from a script, and a click without coordinates, as assistive technology that works
 * without a pointer sends it (voice control, switch access). Which control a click is on
 * follows from its target, not from where the event says it happened.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExpandEventDetail } from '../src/index';
import { mount, root } from './helpers';
import { mouseClick } from './input';
import { FakeServer, sales, serverGrid, settle, treeColumns, treeTable } from './server-fake';
import type { Row } from './server-fake';

type Way = 'a press with the mouse' | 'click()' | 'a click without coordinates';
const WAYS: Way[] = ['a press with the mouse', 'click()', 'a click without coordinates'];

async function activate(el: HTMLElement, way: Way): Promise<void> {
  if (way === 'a press with the mouse') {
    const box = el.getBoundingClientRect();
    await mouseClick(box.left + box.width / 2, box.top + box.height / 2);
  } else if (way === 'click()') {
    el.click();
  } else {
    // All coordinates are 0, and it is not a press: there was no `pointerdown`.
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  }
}

const records = () =>
  Array.from({ length: 40 }, (_, i) => ({
    id: i,
    name: `n${i % 4}`,
    amount: i,
    parent: i % 5 === 0 ? null : i - (i % 5),
    orders: [{ no: `${i}` }],
  }));
const columns = [
  { id: 'name', width: 160 },
  { id: 'id', type: 'number' as const },
  { id: 'amount', type: 'number' as const },
];
const q = (grid: AeGrid, selector: string) => root(grid).querySelector<HTMLElement>(selector);
const local = async (props: object) => ({
  grid: await mount({ columns, data: records(), rowId: 'id', ...props }),
  server: undefined as FakeServer | undefined,
});

describe('ae-grid: a control answers every activation of its element', function () {
  this.timeout(60_000);

  // ------------------------------------------------- rows that open and close

  const toggles: Array<[string, () => Promise<{ grid: AeGrid; server?: FakeServer }>, string]> = [
    ['the toggle of a group row', () => local({ group: [{ column: 'name' }] }), '.group-toggle'],
    [
      'the toggle of a tree row',
      () => local({ tree: { parentField: 'parent' }, selectionMode: 'single' }),
      '[part~="tree-toggle"]',
    ],
    [
      'the toggle of a row group of a pivot',
      () =>
        local({
          pivot: {
            rows: [{ column: 'name' }, { column: 'id' }],
            values: [{ column: 'amount', aggregate: 'sum' }],
          },
        }),
      '[part~="tree-toggle"]',
    ],
    [
      "the toggle of a server's group row",
      () => serverGrid(sales(200), { group: true }, { group: [{ column: 'region' }] }),
      '.group-toggle',
    ],
    [
      "the toggle of a server's tree row",
      () =>
        serverGrid(
          treeTable(3, 3, 3) as unknown as Row[],
          { tree: true },
          { columns: treeColumns, selectionMode: 'single' },
        ),
      '[part~="tree-toggle"]',
    ],
    [
      "the toggle of a row group of a server's pivot",
      () =>
        serverGrid(
          sales(200),
          { pivot: true },
          {
            pivot: {
              rows: [{ column: 'region' }, { column: 'country' }],
              columns: [],
              values: [{ column: 'qty', aggregate: 'sum' }],
            },
          },
        ),
      '[part~="tree-toggle"]',
    ],
  ];

  for (const [name, make, selector] of toggles) {
    for (const way of WAYS) {
      it(`${name} opens and closes its row on ${way}`, async () => {
        const { grid, server } = await make();
        await grid.whenIdle();
        const changes: boolean[] = [];
        grid.addEventListener('ae-grid-expand', (event) => {
          changes.push((event as CustomEvent<AeGridExpandEventDetail>).detail.expanded);
        });
        const clicks: unknown[] = [];
        grid.addEventListener('ae-grid-cell-click', (event) => clicks.push(event));
        const rowOf = () =>
          (q(grid, selector) as HTMLElement).closest('[role="row"]') as HTMLElement;
        const was = rowOf().getAttribute('aria-expanded');
        expect(was === 'true' || was === 'false', `aria-expanded is ${was}`).to.equal(true);
        const index = rowOf().getAttribute('aria-rowindex');
        const settled = async () => {
          await grid.whenIdle();
          if (server) await settle(grid, server);
        };
        const row = () => q(grid, `[role="row"][aria-rowindex="${index}"]`) as HTMLElement;

        await activate(q(grid, selector) as HTMLElement, way);
        await settled();
        // Once, not once for the press and again for its click.
        expect(changes).to.deep.equal([was !== 'true']);
        expect(row().getAttribute('aria-expanded')).to.equal(was === 'true' ? 'false' : 'true');

        await activate(row().querySelector(selector) as HTMLElement, way);
        await settled();
        expect(changes).to.deep.equal([was !== 'true', was === 'true']);
        expect(row().getAttribute('aria-expanded')).to.equal(was);
        // The toggle is not the row: nothing was selected and no cell was clicked.
        expect(grid.selectedRowIds).to.deep.equal([]);
        expect(clicks.length).to.equal(0);
      });
    }
  }

  it('a click elsewhere in a group or tree row opens nothing', async () => {
    const { grid } = await local({ group: [{ column: 'name' }] });
    const changes: unknown[] = [];
    grid.addEventListener('ae-grid-expand', (event) => changes.push(event));
    const groupRow = (q(grid, '.group-toggle') as HTMLElement).closest(
      '[role="row"]',
    ) as HTMLElement;
    groupRow.click();
    (groupRow.firstElementChild as HTMLElement).click();
    await grid.whenIdle();
    expect(changes.length).to.equal(0);

    const tree = (await local({ tree: { parentField: 'parent' } })).grid;
    tree.addEventListener('ae-grid-expand', (event) => changes.push(event));
    const cell = (q(tree, '[part~="tree-toggle"]') as HTMLElement).parentElement as HTMLElement;
    // A click on the cell that says it happened at the toggle's place, but is not on it.
    const box = (q(tree, '[part~="tree-toggle"]') as HTMLElement).getBoundingClientRect();
    cell.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        composed: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      }),
    );
    cell.click();
    await tree.whenIdle();
    expect(changes.length).to.equal(0);
  });

  it('a press on the strip of a tree toggle, above the toggle itself, still opens the row once', async () => {
    const { grid } = await local({ tree: { parentField: 'parent' } });
    const changes: boolean[] = [];
    grid.addEventListener('ae-grid-expand', (event) => {
      changes.push((event as CustomEvent<AeGridExpandEventDetail>).detail.expanded);
    });
    const toggle = q(grid, '[part~="tree-toggle"]') as HTMLElement;
    const was = (toggle.closest('[role="row"]') as HTMLElement).getAttribute('aria-expanded');
    const box = toggle.getBoundingClientRect();
    const cell = (toggle.parentElement as HTMLElement).getBoundingClientRect();
    // Within the toggle's width, one pixel under the top edge of the cell.
    await mouseClick(box.left + box.width / 2, cell.top + 1);
    await grid.whenIdle();
    expect(changes).to.deep.equal([was !== 'true']);
  });

  // ------------------------------------------------- rows that failed to load

  for (const way of WAYS) {
    it(`the Retry button of rows that failed asks again on ${way}`, async () => {
      const { grid, server } = await serverGrid(
        sales(200),
        { rowCount: 200 },
        {},
        { fails: (_request, attempt) => attempt === 1 },
      );
      const button = q(grid, '[part~="retry-button"]') as HTMLElement;
      expect(button !== null).to.equal(true);
      const before = server.requests.length;
      await activate(button, way);
      await settle(grid, server);
      // One request, and the rows are there.
      expect(server.requests.length - before).to.equal(1);
      expect(q(grid, '[part~="retry-button"]') === null).to.equal(true);
      expect(grid.getRow(0)?.rowId).to.equal(sales(1)[0].id);
    });
  }

  // ------------------------------------------------- the other small controls

  const others: Array<
    [string, () => Promise<AeGrid>, (grid: AeGrid) => HTMLElement | null, (grid: AeGrid) => unknown]
  > = [
    [
      'the toggle of a detail',
      async () =>
        (await local({ detail: { field: 'orders', columns: [{ id: 'no' }], rowId: 'no' } })).grid,
      (grid) => q(grid, '[part~="detail-toggle"]'),
      (grid) => grid.isDetailExpanded(0),
    ],
    [
      'the toggle of a column group',
      async () =>
        (
          await local({
            columnGroups: [
              {
                id: 'g',
                header: 'G',
                children: ['id', 'amount'],
                collapsible: true,
                collapsedShows: ['id'],
              },
            ],
          })
        ).grid,
      (grid) => q(grid, '[part~="header-group-toggle"]'),
      (grid) => JSON.stringify(grid.view.collapsedColumnGroups ?? null),
    ],
    [
      'the menu button of a header',
      async () => (await local({})).grid,
      (grid) => q(grid, '[part~="header-menu-button"]'),
      (grid) => q(grid, '[role="menu"]') !== null,
    ],
    [
      'the check box of a row',
      async () => (await local({ selectionMode: 'multiple', checkboxSelection: true })).grid,
      (grid) => q(grid, '[role="row"]:not([aria-rowindex="1"]) [part~="checkbox"]'),
      (grid) => grid.selectedRowIds.join(),
    ],
    [
      'the check box of the header',
      async () => (await local({ selectionMode: 'multiple', checkboxSelection: true })).grid,
      (grid) => q(grid, '[role="columnheader"] [part~="checkbox"]'),
      (grid) => grid.selectedRowIds.length,
    ],
    [
      'the label of a header (sort)',
      async () => (await local({})).grid,
      (grid) => q(grid, '[role="columnheader"] [part~="header-label"]'),
      (grid) => JSON.stringify(grid.sort),
    ],
    [
      'the filter indicator of a header',
      async () =>
        (await local({ filters: { name: { kind: 'text', op: 'contains', value: 'n1' } } })).grid,
      (grid) => q(grid, '[part~="filter-indicator"]'),
      (grid) => q(grid, '[part~="filter-panel"]') !== null,
    ],
    [
      'a button cell',
      async () => {
        const grid = await mount({
          columns: [{ id: 'name', cell: { kind: 'button', label: 'Go' } }, ...columns.slice(1)],
          data: records(),
          rowId: 'id',
        });
        grid.addEventListener('ae-grid-cell-action', () => grid.setAttribute('data-acted', ''));
        return grid;
      },
      (grid) => q(grid, '[part~="cell-button"]'),
      (grid) => grid.hasAttribute('data-acted'),
    ],
    [
      'an item of a column menu (pin)',
      async () => {
        const { grid } = await local({});
        grid.openColumnMenu('id');
        await grid.whenIdle();
        return grid;
      },
      (grid) =>
        [...root(grid).querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((el) =>
          /pin/i.test(el.textContent ?? ''),
        ) ?? null,
      (grid) => JSON.stringify(grid.view),
    ],
  ];

  for (const [name, make, find, state] of others) {
    for (const way of WAYS) {
      it(`${name} answers ${way}`, async () => {
        const grid = await make();
        await grid.whenIdle();
        const el = find(grid);
        expect(el !== null, 'the control is on display').to.equal(true);
        const before = JSON.stringify(state(grid));
        await activate(el as HTMLElement, way);
        await grid.whenIdle();
        expect(JSON.stringify(state(grid))).to.not.equal(before);
      });
    }
  }
});
