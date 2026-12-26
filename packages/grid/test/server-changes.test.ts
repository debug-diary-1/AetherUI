import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { press, root, row, viewport } from './helpers';
import {
  childrenOf,
  groupsOf,
  inside,
  saleColumns,
  sales,
  serverGrid,
  settle,
  treeColumns,
  treeTable,
} from './server-fake';
import type { Row } from './server-fake';

/** The ids on display in view order ('…' for rows that are not loaded, the kind for other rows). */
function ids(grid: AeGrid, limit = grid.rowCount): unknown[] {
  const out: unknown[] = [];
  for (let i = 0; i < Math.min(limit, grid.rowCount); i++) {
    const kind = grid.getRowKind(i);
    const info = grid.getRow(i);
    if (kind === 'group' && info?.kind === 'group')
      out.push(`> ${String(info.group.key)} (${info.group.count})`);
    else if (kind !== 'data') out.push(kind);
    else out.push(info?.data ? info.rowId : '…');
  }
  return out;
}

const fresh = (id: string, extra: Row = {}): Row => ({
  id,
  n: -1,
  region: 'North',
  country: 'Finland',
  product: 'Fig',
  year: 2024,
  qty: 7,
  price: 1,
  ...extra,
});

const editable: AeGridColumn[] = saleColumns.map((column) =>
  column.id === 'qty' ? { ...column, editable: true } : column,
);

describe('ae-grid server-side row changes', () => {
  describe('in a flat result', () => {
    it('replaces loaded rows without asking the server', async () => {
      const table = sales(500);
      const { grid, server } = await serverGrid(table, { blockSize: 50 });
      const before = server.requests.length;
      const result = grid.applyRowChanges({
        update: [
          { ...table[3], product: 'Quince', qty: 999 },
          { ...table[400], product: 'far away' },
          { product: 'no id' },
        ],
      });
      await settle(grid, server);
      expect(result).to.deep.equal({ added: 0, updated: 1, removed: 0, missed: 2 });
      expect(grid.getCellElement(3, 'product')?.textContent).to.equal('Quince');
      expect(grid.getCellElement(3, 'qty')?.textContent).to.equal('999');
      expect(grid.getRow(3)?.data?.qty).to.equal(999);
      expect(server.requests.length).to.equal(before);
      expect(grid.rowCount).to.equal(500);
    });

    it('takes rows out and puts rows in: the rows that are here move, none is read again', async () => {
      const table = sales(500);
      const { grid, server } = await serverGrid(table, { blockSize: 50 });
      const before = server.requests.length;
      server.table = table.filter((entry) => entry.id !== 's2' && entry.id !== 's5');
      expect(grid.applyRowChanges({ remove: ['s2', 's5', 's2', 's499', 77] })).to.deep.equal({
        added: 0,
        updated: 0,
        removed: 2,
        missed: 3,
      });
      await settle(grid, server);
      expect(grid.rowCount).to.equal(498);
      expect(ids(grid, 8)).to.deep.equal(['s0', 's1', 's3', 's4', 's6', 's7', 's8', 's9']);
      expect(grid.indexOfRow('s2')).to.equal(-1);
      server.table = [fresh('a'), fresh('b'), ...server.table];
      expect(grid.applyRowChanges({ add: [fresh('a'), fresh('b')], addIndex: 0 })).to.deep.equal({
        added: 2,
        updated: 0,
        removed: 0,
        missed: 0,
      });
      await settle(grid, server);
      expect(grid.rowCount).to.equal(500);
      expect(ids(grid, 6)).to.deep.equal(['a', 'b', 's0', 's1', 's3', 's4']);
      expect(grid.getCellElement(0, 'product')?.textContent).to.equal('Fig');
      expect(server.requests.length).to.equal(before);
      // As many came as went: the block is whole again, and the next one is read when it is shown.
      grid.scrollToRow(49);
      await settle(grid, server);
      expect(server.since(before).map((request) => request.startRow)).to.deep.equal([50]);
      expect(ids(grid, 52).slice(44)).to.deep.equal(
        server.table.slice(44, 52).map((entry) => entry.id),
      );
    });

    it('reads the rows a block lost at its end when they are shown, and keeps the others meanwhile', async () => {
      const table = sales(500);
      let hold = false;
      const { grid, server } = await serverGrid(
        table,
        { blockSize: 50 },
        {},
        { holds: (request) => hold && request.startRow === 0 },
      );
      hold = true;
      const before = server.requests.length;
      server.table = table.filter((entry) => entry.id !== 's2' && entry.id !== 's5');
      grid.applyRowChanges({ remove: ['s2', 's5'] });
      await settle(grid, server);
      expect(server.requests.length).to.equal(before);
      grid.scrollToRow(49);
      await settle(grid, server);
      // The last two rows of the first block are not known: the block is asked for again.
      expect(server.since(before).map((request) => request.startRow)).to.deep.equal([0, 50]);
      expect(server.held.length).to.equal(1);
      // Until the answer is here, the rows the block has stay, and the two are placeholders.
      expect(grid.getRow(47)?.rowId).to.equal('s49');
      expect(grid.getRow(48)?.data).to.equal(null);
      expect((row(grid, 48) as HTMLElement).getAttribute('aria-busy')).to.equal('true');
      expect((row(grid, 47) as HTMLElement).hasAttribute('aria-busy')).to.equal(false);
      server.release();
      await settle(grid, server);
      expect(ids(grid, 52).slice(44)).to.deep.equal(
        server.table.slice(44, 52).map((entry) => entry.id),
      );
    });

    it('changes the page on display, and reads only that page again when a row moved onto it', async () => {
      const table = sales(60);
      const { grid, server } = await serverGrid(table, {}, { pagination: { pageSize: 5 } });
      expect(ids(grid)).to.deep.equal(['s0', 's1', 's2', 's3', 's4']);
      const before = server.requests.length;
      // Added at the top: the page shows the new row and loses its last one. Nothing is asked for.
      server.table = [fresh('a'), ...table];
      expect(grid.applyRowChanges({ add: [fresh('a')], addIndex: 0 }).added).to.equal(1);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(['a', 's0', 's1', 's2', 's3']);
      expect(grid.getPage()?.rowCount).to.equal(61);
      expect(grid.getPage()?.pageCount).to.equal(13);
      expect(server.requests.length).to.equal(before);
      // Removed from the page: the first row of the next page moves up. It was pushed there by
      // the row that was added, so it is here already.
      server.table = server.table.filter((entry) => entry.id !== 's1');
      expect(grid.applyRowChanges({ remove: ['s1'] }).removed).to.equal(1);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(['a', 's0', 's2', 's3', 's4']);
      expect(server.requests.length).to.equal(before);
      // Another one goes: the row that moves up was never loaded, so the page is read again, once.
      server.table = server.table.filter((entry) => entry.id !== 's0');
      expect(grid.applyRowChanges({ remove: ['s0'] }).removed).to.equal(1);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(['a', 's2', 's3', 's4', 's5']);
      expect(grid.getPage()?.rowCount).to.equal(59);
      expect(grid.getPage()?.pageCount).to.equal(12);
      expect(server.since(before).map((request) => [request.page, request.startRow])).to.deep.equal(
        [[1, 0]],
      );
      // The other pages are as the server has them.
      grid.goToPage(2);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(server.table.slice(5, 10).map((entry) => entry.id));
    });

    it('adds at the end by default, where the rows are read when they are shown', async () => {
      const table = sales(30);
      const { grid, server } = await serverGrid(table, { blockSize: 50 });
      server.table = [...table, fresh('z')];
      expect(grid.applyRowChanges({ add: [fresh('z')] }).added).to.equal(1);
      await settle(grid, server);
      expect(grid.rowCount).to.equal(31);
      expect(grid.getRow(30)?.rowId).to.equal('z');
      expect(server.requests.length).to.equal(1);
    });

    it('keeps the active cell, the focus and the scroll position on their rows', async () => {
      const table = sales(500);
      const { grid, server } = await serverGrid(
        table,
        { blockSize: 50 },
        { selectionMode: 'multiple' },
      );
      grid.scrollToRow(30);
      await settle(grid, server);
      grid.focusCell(24, 'country');
      await grid.whenIdle();
      press(grid, ' ');
      await grid.whenIdle();
      expect(grid.selectedRowIds).to.deep.equal(['s24']);
      const top = () => {
        const box = viewport(grid).getBoundingClientRect();
        const header = (
          root(grid).querySelector('[part="header"]') as HTMLElement
        ).getBoundingClientRect();
        const el = root(grid).elementFromPoint(box.left + 200, header.bottom + 4) as HTMLElement;
        const index = Number(el.closest('[role="row"]')?.getAttribute('aria-rowindex')) - 2;
        return {
          id: grid.getRow(index)?.rowId,
          offset: Math.round(
            (el.closest('[role="row"]') as HTMLElement).getBoundingClientRect().top,
          ),
        };
      };
      const before = top();
      server.table = [
        fresh('a'),
        fresh('b'),
        fresh('c'),
        ...table.filter((entry) => entry.id !== 's4'),
      ];
      grid.applyRowChanges({
        add: [fresh('a'), fresh('b'), fresh('c')],
        addIndex: 0,
        remove: ['s4'],
      });
      await settle(grid, server);
      // Three rows came above, one went: everything is two rows further down.
      expect(grid.activeCell?.rowIndex).to.equal(26);
      expect(grid.activeCell?.columnId).to.equal('country');
      expect(grid.getRow(26)?.rowId).to.equal('s24');
      const active = root(grid).activeElement as HTMLElement;
      expect(
        active.getAttribute('data-column-id') ?? active.getAttribute('aria-colindex'),
      ).to.not.equal(null);
      expect(active.closest('[role="row"]')?.getAttribute('aria-rowindex')).to.equal('28');
      expect(top()).to.deep.equal(before);
      expect(grid.selectedRowIds).to.deep.equal(['s24']);
      expect((row(grid, 26) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    });

    it('drops removed rows from the selection and leaves the active cell where it was', async () => {
      const table = sales(100);
      const { grid, server } = await serverGrid(table, {}, { selectionMode: 'multiple' });
      grid.selectedRowIds = ['s3', 's5', 's7'];
      grid.focusCell(5, 'id');
      await grid.whenIdle();
      server.table = table.filter((entry) => entry.id !== 's5');
      grid.applyRowChanges({ remove: ['s5'] });
      await settle(grid, server);
      expect(grid.selectedRowIds).to.deep.equal(['s3', 's7']);
      expect(grid.activeCell?.rowIndex).to.equal(5);
      expect(grid.getRow(5)?.rowId).to.equal('s6');
      expect(grid.selectedCount).to.equal(2);
    });

    it('changes a result whose length the server never told', async () => {
      const table = sales(120);
      const { grid, server } = await serverGrid(
        table,
        { blockSize: 50 },
        {},
        { silentCount: true },
      );
      expect(grid.rowCount).to.equal(51);
      server.table = [fresh('a'), ...table.filter((entry) => entry.id !== 's1')];
      grid.applyRowChanges({ add: [fresh('a')], addIndex: 0, remove: ['s1'] });
      await settle(grid, server);
      expect(ids(grid, 4)).to.deep.equal(['a', 's0', 's2', 's3']);
      // Walk to the end: every row of the server is there once, in its order.
      for (let round = 0; round < 6; round++) {
        grid.scrollToRow(grid.rowCount - 1);
        await settle(grid, server);
      }
      expect(grid.rowCount).to.equal(120);
      expect(grid.getRow(119)?.rowId).to.equal('s119');
    });

    it('keeps staged edits with their rows, and forgets the undo history of rows that moved', async () => {
      const table = sales(100);
      const { grid, server } = await serverGrid(
        table,
        {},
        { columns: editable, editMode: 'apply', editBatch: true },
      );
      grid.focusCell(4, 'qty');
      await grid.whenIdle();
      grid.startEditing(4, 'qty');
      await grid.whenIdle();
      const input = root(grid).querySelector('.editor-input') as HTMLInputElement;
      input.value = '4321';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(
        grid.pendingEdits.map((edit) => [edit.rowId, edit.columnId, edit.value]),
      ).to.deep.equal([['s4', 'qty', 4321]]);
      server.table = [fresh('a'), ...table];
      grid.applyRowChanges({ add: [fresh('a')], addIndex: 0 });
      await settle(grid, server);
      expect(
        grid.pendingEdits.map((edit) => [edit.rowId, edit.columnId, edit.value]),
      ).to.deep.equal([['s4', 'qty', 4321]]);
      expect(grid.getCellElement(5, 'qty')?.textContent).to.equal('4321');
      expect(grid.getRow(5)?.rowId).to.equal('s4');
    });
  });

  describe('in groups', () => {
    const levels = ['region', 'country'];
    const group = [{ column: 'region' }, { column: 'country' }];

    it('puts a row into an open group and counts it in the groups above', async () => {
      const table = sales(120);
      const { grid, server } = await serverGrid(table, { group: true }, { group });
      const regions = groupsOf(table, levels, []);
      const north = regions.findIndex((node) => node.key === 'North');
      grid.setGroupExpanded(['North'], true);
      await settle(grid, server);
      grid.setGroupExpanded(['North', 'Finland'], true);
      await settle(grid, server);
      const countries = groupsOf(table, levels, ['North']);
      const finland = countries.findIndex((node) => node.key === 'Finland');
      const members = inside(table, levels, ['North', 'Finland']);
      const before = server.requests.length;
      const result = grid.applyRowChanges({
        add: [fresh('new')],
        addIndex: 1,
        groupKeys: ['North', 'Finland'],
      });
      await settle(grid, server);
      expect(result).to.deep.equal({ added: 1, updated: 0, removed: 0, missed: 0 });
      const at = north + 1 + finland;
      expect(grid.getRow(at)).to.have.nested.property('group.count', members.length + 1);
      expect(grid.getRow(north)).to.have.nested.property('group.count', regions[north].count + 1);
      expect(ids(grid).slice(at + 1, at + 4)).to.deep.equal([members[0].id, 'new', members[1].id]);
      expect((row(grid, at) as HTMLElement).querySelector('.group-count')?.textContent).to.equal(
        `(${members.length + 1})`,
      );
      expect((row(grid, at + 2) as HTMLElement).getAttribute('aria-setsize')).to.equal(
        String(members.length + 1),
      );
      expect(server.requests.length).to.equal(before);
      // Out again.
      expect(grid.applyRowChanges({ remove: ['new', members[0].id] }).removed).to.equal(2);
      await settle(grid, server);
      expect(grid.getRow(at)).to.have.nested.property('group.count', members.length - 1);
      expect(grid.getRow(north)).to.have.nested.property('group.count', regions[north].count - 1);
      expect(grid.getRow(at + 1)?.rowId).to.equal(members[1].id);
    });

    it('counts a row for a closed group and reads the group afresh when it is opened', async () => {
      const table = sales(120);
      const { grid, server } = await serverGrid(table, { group: true }, { group });
      grid.setGroupExpanded(['North'], true);
      await settle(grid, server);
      grid.setGroupExpanded(['North', 'Finland'], true);
      await settle(grid, server);
      grid.setGroupExpanded(['North', 'Finland'], false);
      await settle(grid, server);
      const members = inside(table, levels, ['North', 'Finland']);
      const at = grid.indexOfRow(members[0].id);
      expect(at).to.equal(-1);
      server.table = [fresh('new'), ...table];
      const before = server.requests.length;
      expect(
        grid.applyRowChanges({ add: [fresh('new')], groupKeys: ['North', 'Finland'] }).added,
      ).to.equal(1);
      await settle(grid, server);
      expect(server.requests.length).to.equal(before);
      let finland = -1;
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i);
        if (info?.kind === 'group' && info.group.key === 'Finland') finland = i;
      }
      expect(grid.getRow(finland)).to.have.nested.property('group.count', members.length + 1);
      grid.setRowExpanded(finland, true);
      await settle(grid, server);
      // The rows it had were out of date: they were asked for again.
      expect(server.requests.length).to.equal(before + 1);
      expect(grid.getRow(finland + 1)?.rowId).to.equal('new');
      expect(grid.getRow(finland + 2)?.rowId).to.equal(members[0].id);
    });

    it('takes new counts and aggregates for groups and for the total row', async () => {
      const table = sales(120);
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], grandTotal: true },
      );
      const before = server.requests.length;
      const result = grid.applyRowChanges({
        groups: [
          { groupKeys: ['East'], count: 77, aggregates: { qty: 1234, price: 9 } },
          { groupKeys: [], count: 5000, aggregates: { qty: 99999, price: 10 } },
          { groupKeys: ['Atlantis'], count: 1 },
        ],
      });
      await settle(grid, server);
      expect(result).to.deep.equal({ added: 0, updated: 2, removed: 0, missed: 1 });
      const info = grid.getRow(0);
      expect(
        info?.kind === 'group' && [info.group.key, info.group.count, info.group.aggregates],
      ).to.deep.equal(['East', 77, { qty: 1234, price: 9 }]);
      expect(
        (row(grid, 0) as HTMLElement).querySelector('[data-column-id="qty"]')?.textContent,
      ).to.equal('Qty sum: 1234');
      const total = grid.getRow(grid.rowCount - 1);
      expect(total?.kind === 'total' && [total.count, total.aggregates.qty]).to.deep.equal([
        5000, 99999,
      ]);
      expect(server.requests.length).to.equal(before);
    });

    it('reads one group again and leaves everything else alone', async () => {
      const table = sales(160);
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], selectionMode: 'multiple' },
      );
      grid.setGroupExpanded(['East'], true);
      grid.setGroupExpanded(['North'], true);
      await settle(grid, server);
      const east = inside(table, ['region'], ['East']);
      grid.focusCell(3, 'product');
      await grid.whenIdle();
      press(grid, ' ');
      await grid.whenIdle();
      expect(grid.selectedRowIds).to.deep.equal([east[2].id]);
      // The server's data changed inside East.
      server.table = table.map((entry) =>
        entry.id === east[0].id ? { ...entry, product: 'Changed' } : entry,
      );
      const before = server.requests.length;
      grid.refreshRows({ groupKeys: ['East'] });
      await settle(grid, server);
      const asked = server.since(before);
      expect(asked.map((request) => request.groupKeys)).to.deep.equal([['East']]);
      expect(grid.getCellElement(1, 'product')?.textContent).to.equal('Changed');
      expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
      expect(grid.activeCell?.rowIndex).to.equal(3);
      expect(grid.selectedRowIds).to.deep.equal([east[2].id]);
      expect(ids(grid).length).to.equal(
        4 + east.length + inside(table, ['region'], ['North']).length,
      );
      // The top level again: its groups, and the rows of the open groups under it.
      const again = server.requests.length;
      grid.refreshRows({ groupKeys: [] });
      await settle(grid, server);
      expect(server.since(again).map((request) => request.groupKeys)).to.deep.equal([[], ['East']]);
      expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
      // A level that is not there.
      const none = server.requests.length;
      grid.refreshRows({ groupKeys: ['Atlantis'] });
      await settle(grid, server);
      expect(server.requests.length).to.equal(none);
    });
  });

  describe('in a tree', () => {
    it('adds and removes children of an open row, and counts them for a closed one', async () => {
      const table = treeTable(4, 2, 2);
      const { grid, server } = await serverGrid(table, { tree: true }, { columns: treeColumns });
      grid.setRowExpanded(0, true);
      await settle(grid, server);
      const before = server.requests.length;
      const child = { id: 'n0.x', parent: 'n0', name: 'New', size: 1, childCount: 0 };
      expect(grid.applyRowChanges({ add: [child], addIndex: 0, parentId: 'n0' }).added).to.equal(1);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(['n0', 'n0.x', 'n0.0', 'n0.1', 'n1', 'n2', 'n3']);
      expect(grid.getRow(0)?.tree?.childCount).to.equal(3);
      expect((row(grid, 1) as HTMLElement).getAttribute('aria-level')).to.equal('2');
      expect((row(grid, 1) as HTMLElement).getAttribute('aria-setsize')).to.equal('3');
      // A closed row: it has one more child, which is read when it is opened.
      const leafChild = { id: 'n3.x', parent: 'n3', name: 'Late', size: 2, childCount: 0 };
      server.table = [...table, leafChild];
      expect(grid.applyRowChanges({ add: [leafChild], parentId: 'n3' }).added).to.equal(1);
      await settle(grid, server);
      expect(grid.getRow(6)?.tree?.childCount).to.equal(3);
      expect(server.requests.length).to.equal(before);
      grid.setRowExpanded(6, true);
      await settle(grid, server);
      expect(ids(grid).slice(7)).to.deep.equal(
        childrenOf(server.table, 'n3').map((node) => node.id),
      );
      // Removing every child of a row makes it a leaf; removing a row takes its children along.
      grid.applyRowChanges({ remove: ['n0.x', 'n0.0', 'n0.1'] });
      await settle(grid, server);
      expect(grid.getRow(0)?.tree?.childCount).to.equal(0);
      expect(grid.getCellElement(0, 'name')?.getAttribute('data-tree')).to.equal('leaf');
      expect(grid.applyRowChanges({ remove: ['n3'] }).removed).to.equal(1);
      await settle(grid, server);
      expect(ids(grid)).to.deep.equal(['n0', 'n1', 'n2']);
    });

    it('reads the children of one row again', async () => {
      const table = treeTable(3, 2, 3);
      const { grid, server } = await serverGrid(table, { tree: true }, { columns: treeColumns });
      grid.setRowExpanded(1, true);
      await settle(grid, server);
      grid.setRowExpanded(2, true);
      await settle(grid, server);
      server.table = table.map((node) =>
        node.id === 'n1.0.1' ? { ...node, name: 'Renamed' } : node,
      );
      const before = server.requests.length;
      grid.refreshRows({ parentId: 'n1' });
      await settle(grid, server);
      expect(server.since(before).map((request) => request.parentId)).to.deep.equal(['n1', 'n1.0']);
      expect(grid.getCellElement(4, 'name')?.textContent).to.equal('Renamed');
      expect(grid.rowCount).to.equal(3 + 2 + 2);
    });
  });

  describe('changes that are not changes', () => {
    it('ignores what it cannot use and never throws', async () => {
      const table = sales(60);
      const { grid, server } = await serverGrid(table, {});
      const apply = (changes: unknown) => grid.applyRowChanges(changes as never);
      const nothing = { added: 0, updated: 0, removed: 0, missed: 0 };
      expect(apply(null)).to.deep.equal(nothing);
      expect(apply('rows')).to.deep.equal(nothing);
      expect(apply([])).to.deep.equal(nothing);
      expect(apply({ add: 'x', update: 5, remove: {}, groups: 'g' })).to.deep.equal(nothing);
      expect(apply({ add: [null, 5, 'row', []] })).to.deep.equal({ ...nothing, missed: 4 });
      expect(
        apply({ update: [null, {}, { id: {} }], remove: [null, {}, [], Number.NaN] }),
      ).to.deep.equal({
        ...nothing,
        missed: 7,
      });
      expect(apply({ add: [fresh('x')], addIndex: -50 }).added).to.equal(1);
      expect(apply({ add: [fresh('y')], addIndex: 1e30 }).added).to.equal(1);
      expect(apply({ add: [fresh('w')], addIndex: Number.NaN }).added).to.equal(1);
      await settle(grid, server);
      expect(grid.rowCount).to.equal(63);
      expect(grid.getRow(0)?.rowId).to.equal('x');
      expect(grid.getRow(62)?.rowId).to.equal('w');
      // More than a call takes: the first 10,000 are used.
      const many = Array.from({ length: 10_050 }, (_, i) => `nobody${i}`);
      expect(apply({ remove: many }).missed).to.equal(10_000);
    });

    it('does nothing while rows are local, and says so', async () => {
      const table = sales(10);
      const { grid } = await serverGrid(table, {});
      grid.remote = null;
      grid.data = table;
      await grid.whenIdle();
      expect(grid.applyRowChanges({ remove: ['s1'] })).to.deep.equal({
        added: 0,
        updated: 0,
        removed: 0,
        missed: 0,
      });
      expect(grid.rowCount).to.equal(10);
    });
  });
});
