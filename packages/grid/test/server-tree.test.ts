import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExpandEventDetail } from '../src/index';
import { press, row } from './helpers';
import { announced, childrenOf, serverGrid, settle, treeColumns, treeTable } from './server-fake';
import type { Row, ServerOptions, TreeNode } from './server-fake';

async function treeGrid(
  table: Row[],
  remote: Record<string, unknown> = {},
  props: Record<string, unknown> = {},
  options: ServerOptions = {},
) {
  return serverGrid(table, { tree: true, ...remote }, { columns: treeColumns, ...props }, options);
}

/** The ids on display, indented by depth, read through the public interface. */
function shown(grid: AeGrid): string[] {
  const out: string[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (grid.getRowKind(i) === 'error') out.push('error');
    else if (!info || !info.data) out.push('…');
    else out.push(`${'  '.repeat(info.tree?.level ?? 0)}${String(info.rowId)}`);
  }
  return out;
}

/** The same from the table: every row whose ancestors are all open. */
function expectedRows(
  table: TreeNode[],
  open: string[],
  sort: Array<{ column: string; direction: 'asc' | 'desc' }> = [],
): string[] {
  const out: string[] = [];
  const visit = (parent: string | null, depth: number): void => {
    for (const node of childrenOf(table, parent, sort)) {
      out.push(`${'  '.repeat(depth)}${node.id}`);
      if (open.includes(node.id)) visit(node.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

const toggleCell = (grid: AeGrid, index: number) =>
  grid.getCellElement(index, 'name') as HTMLElement;

describe('ae-grid server-side tree', () => {
  it('asks for the top rows, then for the children of a row when it is opened', async () => {
    const table = treeTable(6, 3, 3);
    const { grid, server } = await treeGrid(table);
    expect(server.requests.length).to.equal(1);
    expect(server.requests[0].parentId).to.equal(null);
    expect(server.requests[0].parentIds).to.deep.equal([]);
    expect(grid.rowCount).to.equal(6);
    expect(shown(grid)).to.deep.equal(expectedRows(table, []));
    const events: AeGridExpandEventDetail[] = [];
    grid.addEventListener('ae-grid-expand', (event) => {
      events.push((event as CustomEvent<AeGridExpandEventDetail>).detail);
    });
    expect(grid.setRowExpanded(1, true)).to.equal(true);
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    expect(server.requests[1].parentId).to.equal('n1');
    expect(server.requests[1].parentIds).to.deep.equal(['n1']);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n1']));
    expect(events.map((detail) => [detail.path, detail.expanded])).to.deep.equal([[['n1'], true]]);
    grid.setRowExpanded(3, true);
    await settle(grid, server);
    expect(server.requests[2].parentId).to.equal('n1.1');
    expect(server.requests[2].parentIds).to.deep.equal(['n1', 'n1.1']);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n1', 'n1.1']));
    // A leaf cannot be opened.
    expect(grid.setRowExpanded(4, true)).to.equal(false);
    expect(server.requests.length).to.equal(3);
  });

  it('reports where a row is in the tree', async () => {
    const table = treeTable(4, 2, 3);
    const { grid, server } = await treeGrid(table);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.getRow(0)?.tree).to.deep.equal({
      level: 0,
      childCount: 2,
      descendantCount: -1,
      expanded: true,
      parentId: null,
    });
    expect(grid.getRow(1)?.tree).to.deep.equal({
      level: 1,
      childCount: 2,
      descendantCount: -1,
      expanded: false,
      parentId: 'n0',
    });
    expect(grid.getRow(1)?.data).to.deep.equal(table.find((node) => node.id === 'n0.0'));
    expect(grid.getRowKind(1)).to.equal('data');
  });

  it('gives the rows treegrid semantics and marks the toggle cell', async () => {
    const table = treeTable(5, 2, 3);
    const { grid, server } = await treeGrid(table);
    expect(grid.getAttribute('role')).to.equal('treegrid');
    const top = row(grid, 2) as HTMLElement;
    expect(top.getAttribute('aria-level')).to.equal('1');
    expect(top.getAttribute('aria-posinset')).to.equal('3');
    expect(top.getAttribute('aria-setsize')).to.equal('5');
    expect(top.getAttribute('aria-expanded')).to.equal('false');
    expect(toggleCell(grid, 2).getAttribute('data-tree')).to.equal('closed');
    grid.setRowExpanded(2, true);
    await settle(grid, server);
    expect((row(grid, 2) as HTMLElement).getAttribute('aria-expanded')).to.equal('true');
    expect(toggleCell(grid, 2).getAttribute('data-tree')).to.equal('open');
    const child = row(grid, 3) as HTMLElement;
    expect(child.getAttribute('aria-level')).to.equal('2');
    expect(child.getAttribute('aria-setsize')).to.equal('2');
    expect(child.style.getPropertyValue('--_level')).to.equal('1');
    grid.setRowExpanded(3, true);
    await settle(grid, server);
    const leaf = row(grid, 4) as HTMLElement;
    expect(leaf.getAttribute('aria-level')).to.equal('3');
    expect(leaf.hasAttribute('aria-expanded')).to.equal(false);
    expect(toggleCell(grid, 4).getAttribute('data-tree')).to.equal('leaf');
    await expect(grid).to.be.accessible();
  });

  it('opens and closes rows from the keyboard in the first cell, and with the pointer', async () => {
    const table = treeTable(4, 3, 2);
    const { grid, server } = await treeGrid(table);
    grid.focusCell(1, 'name');
    await grid.whenIdle();
    press(grid, 'ArrowRight');
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n1']));
    expect(announced()).to.equal('Rows loaded');
    // Open already: Right moves on to the next cell.
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(grid.activeCell?.columnId).to.equal('id');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowDown');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(2);
    // In a child's first cell, Left goes to the parent; there it closes.
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(1);
    press(grid, 'ArrowLeft');
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, []));
    press(grid, 'Enter');
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n1']));
    // Kept: nothing was asked again.
    expect(server.requests.length).to.equal(2);
    // A press in front of the text toggles.
    const cell = toggleCell(grid, 0);
    const box = cell.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(cell).paddingInlineStart);
    const init = {
      bubbles: true,
      composed: true,
      button: 0,
      clientX: box.left + padding - 8,
      clientY: box.top + 5,
    };
    cell.dispatchEvent(new PointerEvent('pointerdown', init));
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n0', 'n1']));
    expect(grid.activeCell?.rowIndex).to.equal(0);
    // A press on the text does not.
    toggleCell(grid, 0).dispatchEvent(
      new PointerEvent('pointerdown', { ...init, clientX: box.left + padding + 30 }),
    );
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n0', 'n1']));
  });

  it('keeps the open rows open under a new sort and sorts every level', async () => {
    const table = treeTable(5, 4, 3);
    const { grid, server } = await treeGrid(table);
    grid.setGroupExpanded(['n2'], true);
    await settle(grid, server);
    grid.setGroupExpanded(['n2', 'n2.3'], true);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n2', 'n2.3']));
    const before = server.requests.length;
    grid.sort = [{ column: 'size', direction: 'desc' }];
    await settle(grid, server);
    const sort = [{ column: 'size', direction: 'desc' as const }];
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n2', 'n2.3'], sort));
    expect(server.since(before).map((request) => request.parentId)).to.deep.equal([
      null,
      'n2',
      'n2.3',
    ]);
    expect(grid.getView().expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [['n2'], ['n2', 'n2.3']],
    });
  });

  it('reads the child count from the field the page names, and takes "some" for true', async () => {
    const table = treeTable(3, 2, 2).map((node) => ({
      id: node.id,
      parent: node.parent,
      name: node.name,
      size: node.size,
      kids: node.childCount > 0 ? true : 0,
    }));
    const { grid, server } = await treeGrid(table, { tree: { childCountField: 'kids' } });
    expect(grid.remote?.tree).to.deep.equal({ childCountField: 'kids' });
    expect(toggleCell(grid, 0).getAttribute('data-tree')).to.equal('closed');
    expect(grid.getRow(0)?.tree?.childCount).to.equal(-1);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.rowCount).to.equal(5);
    expect(grid.getRow(1)?.rowId).to.equal('n0.0');
    expect(toggleCell(grid, 1).getAttribute('data-tree')).to.equal('leaf');
  });

  it('turns a row whose children turn out to be none into a leaf', async () => {
    const table = treeTable(3, 2, 1).map((node) => ({ ...node, childCount: 4 }));
    const { grid, server } = await treeGrid(table);
    expect(toggleCell(grid, 0).getAttribute('data-tree')).to.equal('closed');
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.rowCount).to.equal(3);
    expect(toggleCell(grid, 0).getAttribute('data-tree')).to.equal('leaf');
    expect((row(grid, 0) as HTMLElement).hasAttribute('aria-expanded')).to.equal(false);
    expect(grid.getRow(0)?.tree?.childCount).to.equal(0);
  });

  it('shows failed children as an error row and loads them on Retry', async () => {
    const table = treeTable(4, 3, 2);
    const { grid, server } = await treeGrid(
      table,
      {},
      {},
      { fails: (request, attempt) => request.parentId === 'n0' && attempt === 1 },
    );
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.getRowKind(1)).to.equal('error');
    expect(grid.rowCount).to.equal(4 + 3);
    const retry = (row(grid, 1) as HTMLElement).querySelector(
      '[part="retry-button"]',
    ) as HTMLElement;
    retry.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
    );
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['n0']));
  });

  it('expands every row that has children as the levels arrive', async () => {
    const table = treeTable(2, 2, 3);
    const { grid, server } = await treeGrid(table);
    grid.expandAll();
    await settle(grid, server);
    const all = table.filter((node) => node.childCount > 0).map((node) => node.id);
    expect(shown(grid)).to.deep.equal(expectedRows(table, all));
    expect(grid.rowCount).to.equal(table.length);
    expect(announced()).to.equal('All rows expanded');
    grid.collapseAll();
    await settle(grid, server);
    expect(grid.rowCount).to.equal(2);
  });

  it('selects tree rows by id; Space selects and Enter toggles', async () => {
    const table = treeTable(3, 2, 2);
    const { grid, server } = await treeGrid(table, {}, { selectionMode: 'multiple' });
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    grid.focusCell(1, 'name');
    await grid.whenIdle();
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal(['n0.0']);
    grid.focusCell(0, 'name');
    await grid.whenIdle();
    press(grid, ' ');
    await settle(grid, server);
    expect(grid.selectedRowIds).to.deep.equal(['n0.0', 'n0']);
    expect(grid.rowCount).to.equal(5);
    press(grid, 'Enter');
    await settle(grid, server);
    expect(grid.rowCount).to.equal(3);
    expect(grid.selectedRowIds).to.deep.equal(['n0.0', 'n0']);
  });

  it('refuses to open more rows than it can hold open, and says so', async () => {
    // 2,100 rows with one child each; a block holds 1,000 of them.
    const table = treeTable(2100, 1, 2);
    const { grid, server } = await treeGrid(table, { blockSize: 1000, maxBlocks: 100 });
    grid.expandAll();
    await settle(grid, server);
    // Every block of top rows is brought in: its rows open as they arrive, until 2,000 are open.
    // The first 1,000 rows are open with their child under them; the next block starts after them.
    expect(grid.rowCount).to.equal(3100);
    grid.scrollToRow(2500);
    await settle(grid, server);
    grid.scrollToRow(grid.rowCount - 1);
    await settle(grid, server);
    let open = 0;
    let closed = -1;
    for (let i = 0; i < grid.rowCount; i++) {
      const tree = grid.getRow(i)?.tree;
      if (!tree || tree.level !== 0) continue;
      if (tree.expanded) open++;
      else if (tree.childCount !== 0) closed = i;
    }
    expect(open).to.equal(2000);
    expect(closed).to.be.greaterThan(-1);
    const rows = grid.rowCount;
    expect(grid.setRowExpanded(closed, true)).to.equal(false);
    await settle(grid, server);
    expect(announced()).to.equal('At most 2,000 rows can be open at once. Close some first.');
    expect(grid.getRow(closed)?.tree?.expanded).to.equal(false);
    expect(grid.rowCount).to.equal(rows);
    // Room is made by closing one.
    expect(grid.setRowExpanded(0, false)).to.equal(true);
    await settle(grid, server);
    expect(grid.setRowExpanded(closed - 1, true)).to.equal(true);
  });

  describe('answers that are not what was asked for', () => {
    it('does not loop on a row that names itself as its child', async () => {
      const table = treeTable(2, 2, 2);
      const { grid, server } = await treeGrid(
        table,
        {},
        {},
        {
          respond: (request) =>
            request.parentId === null
              ? undefined
              : { rows: [{ id: request.parentId, name: 'again', childCount: 1 }], rowCount: 1 },
        },
      );
      grid.expandAll();
      await settle(grid, server);
      // Rows open as they come into view: walk down until nothing more arrives.
      for (let round = 0; round < 12; round++) {
        grid.scrollToRow(grid.rowCount - 1);
        await settle(grid, server);
      }
      // One row per level until the depth limit: 2 top rows, and 31 levels below each.
      expect(grid.rowCount).to.equal(2 + 2 * 31);
      expect(server.requests.length).to.equal(1 + 2 * 31);
    });

    it('takes absurd child counts, rows that are not objects and a wrong shape', async () => {
      const table = treeTable(3, 2, 2);
      const { grid, server } = await treeGrid(
        table,
        {},
        {},
        {
          respond: (request) => {
            if (request.parentId === null) {
              return {
                rows: [
                  { id: 'a', name: 'A', childCount: 1e300 },
                  { id: 'b', name: 'B', childCount: -3 },
                  { id: 'c', name: 'C', childCount: 'many' },
                  null,
                  'row',
                  { id: 'd', name: 'D', childCount: Number.POSITIVE_INFINITY },
                ],
                rowCount: 6,
              };
            }
            return request.parentId === 'a' ? { groups: [] } : { rows: 'none' };
          },
        },
      );
      expect(grid.rowCount).to.equal(6);
      expect(toggleCell(grid, 0).getAttribute('data-tree')).to.equal('closed');
      expect(toggleCell(grid, 1).getAttribute('data-tree')).to.equal('leaf');
      expect(toggleCell(grid, 2).getAttribute('data-tree')).to.equal('leaf');
      expect(toggleCell(grid, 5).getAttribute('data-tree')).to.equal('leaf');
      expect(grid.setRowExpanded(0, true)).to.equal(true);
      await settle(grid, server);
      // The children could not be read: one block of error rows, the other rows after it.
      expect(grid.getRowKind(1)).to.equal('error');
      expect(grid.getRow(grid.rowCount - 1)?.rowId).to.equal('d');
      expect(server.requests.length).to.equal(2);
    });
  });
});
