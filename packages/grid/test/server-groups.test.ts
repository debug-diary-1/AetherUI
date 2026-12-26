import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExpandEventDetail, AeGridGroupKey } from '../src/index';
import { press, root, row, rows } from './helpers';
import {
  FakeServer,
  announced,
  filtered,
  flatOf,
  groupText,
  groupsOf,
  inside,
  saleColumns,
  sales,
  serverGrid,
  settle,
  sorted,
  wait,
} from './server-fake';
import type { Aggregates, Row } from './server-fake';

const AGGREGATES: Aggregates = [
  { column: 'qty', aggregate: 'sum' },
  { column: 'price', aggregate: 'max' },
];

/** What the grid shows, row by row, through the public interface. */
function shown(grid: AeGrid): string[] {
  const out: string[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const kind = grid.getRowKind(i);
    const info = grid.getRow(i);
    if (kind === 'group' && info && info.kind === 'group') {
      out.push(
        `${'>'.repeat(info.group.level + 1)} ${String(info.group.key)} (${info.group.count})`,
      );
    } else if (kind === 'total') out.push('total');
    else if (kind === 'error') out.push('error');
    else out.push(info && info.rowId !== null && grid.getRow(i)?.data ? String(info.rowId) : '…');
  }
  return out;
}

/** The same list computed from the table: the groups of each level, and the rows of open groups. */
function expectedRows(
  table: Row[],
  levels: string[],
  open: AeGridGroupKey[][],
  sort: Array<{ column: string; direction: 'asc' | 'desc' }> = [],
): string[] {
  const out: string[] = [];
  const isOpen = (path: AeGridGroupKey[]) =>
    open.some((entry) => JSON.stringify(entry) === JSON.stringify(path));
  const visit = (keys: AeGridGroupKey[]): void => {
    if (keys.length === levels.length) {
      for (const entry of sorted(inside(table, levels, keys), sort)) out.push(String(entry.id));
      return;
    }
    for (const node of groupsOf(table, levels, keys, AGGREGATES, sort)) {
      out.push(`${'>'.repeat(keys.length + 1)} ${String(node.key)} (${node.count})`);
      if (isOpen([...keys, node.key])) visit([...keys, node.key]);
    }
  };
  visit([]);
  return out;
}

describe('ae-grid server-side grouping', () => {
  it('asks for the groups of the top level and shows what the server says about them', async () => {
    const table = sales(600);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    expect(server.requests.length).to.equal(1);
    const request = server.requests[0];
    expect(request.groupKeys).to.deep.equal([]);
    expect(request.group).to.deep.equal([{ column: 'region' }]);
    expect(request.aggregates).to.deep.equal(AGGREGATES);
    expect(request.startRow).to.equal(0);
    const groups = groupsOf(table, ['region'], [], AGGREGATES);
    expect(grid.rowCount).to.equal(groups.length);
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['region'], []));
    for (let i = 0; i < groups.length; i++) {
      const info = grid.getRow(i);
      expect(info?.kind).to.equal('group');
      if (info?.kind !== 'group') continue;
      expect(info.group.column).to.equal('region');
      expect(info.group.path).to.deep.equal([groups[i].key]);
      expect(info.group.count).to.equal(groups[i].count);
      expect(info.group.childCount).to.equal(groups[i].count);
      expect(info.group.expanded).to.equal(false);
      expect(info.group.aggregates).to.deep.equal(groups[i].aggregates);
      expect(groupText(grid, i)?.label).to.equal(`Region: ${String(groups[i].key)}`);
      expect(groupText(grid, i)?.count).to.equal(`(${groups[i].count})`);
    }
  });

  it('loads the rows of a group when it is opened, and only then', async () => {
    const table = sales(600);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    const groups = groupsOf(table, ['region'], []);
    const events: AeGridExpandEventDetail[] = [];
    grid.addEventListener('ae-grid-expand', (event) => {
      events.push((event as CustomEvent<AeGridExpandEventDetail>).detail);
    });
    expect(grid.setRowExpanded(1, true)).to.equal(true);
    await settle(grid, server);
    expect(server.requests.length).to.equal(2);
    expect(server.requests[1].groupKeys).to.deep.equal([groups[1].key]);
    expect(server.requests[1].startRow).to.equal(0);
    expect(events.length).to.equal(1);
    expect(events[0].expanded).to.equal(true);
    expect(events[0].path).to.deep.equal([groups[1].key]);
    expect(grid.rowCount).to.equal(groups.length + groups[1].count);
    const first = inside(table, ['region'], [groups[1].key])[0];
    expect(grid.getRow(2)?.rowId).to.equal(first.id);
    expect(grid.getCellElement(2, 'country')?.textContent).to.equal(first.country);
  });
  it('nests levels: groups inside groups, rows inside the innermost', async () => {
    const table = sales(900);
    const levels = ['region', 'country'];
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }, { column: 'country' }] },
    );
    const regions = groupsOf(table, levels, []);
    expect(grid.getRow(0)?.kind === 'group' && grid.getRow(0)).to.have.nested.property(
      'group.childCount',
      regions[0].childCount,
    );
    grid.setGroupExpanded([regions[0].key], true);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(expectedRows(table, levels, [[regions[0].key]]));
    const countries = groupsOf(table, levels, [regions[0].key]);
    grid.setGroupExpanded([regions[0].key, countries[1].key], true);
    await settle(grid, server);
    const open = [[regions[0].key], [regions[0].key, countries[1].key]];
    expect(shown(grid)).to.deep.equal(expectedRows(table, levels, open));
    // The request for the rows names both groups.
    const last = server.requests[server.requests.length - 1];
    expect(last.groupKeys).to.deep.equal([regions[0].key, countries[1].key]);
    // A nested group row says where it is.
    const nested = grid.getRow(2);
    expect(nested?.kind).to.equal('group');
    if (nested?.kind === 'group') {
      expect(nested.group.level).to.equal(1);
      expect(nested.group.column).to.equal('country');
      expect(nested.group.path).to.deep.equal([regions[0].key, countries[1].key]);
      expect(nested.group.expanded).to.equal(true);
    }
  });

  it('gives group rows and their rows treegrid semantics', async () => {
    const table = sales(300);
    const levels = ['region', 'country'];
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }, { column: 'country' }] },
    );
    expect(grid.getAttribute('role')).to.equal('treegrid');
    const regions = groupsOf(table, levels, []);
    const top = row(grid, 0) as HTMLElement;
    expect(top.getAttribute('aria-level')).to.equal('1');
    expect(top.getAttribute('aria-posinset')).to.equal('1');
    expect(top.getAttribute('aria-setsize')).to.equal(String(regions.length));
    expect(top.getAttribute('aria-expanded')).to.equal('false');
    expect(top.getAttribute('part')).to.equal('row group-row');
    grid.setGroupExpanded([regions[0].key], true);
    await settle(grid, server);
    const countries = groupsOf(table, levels, [regions[0].key]);
    grid.setGroupExpanded([regions[0].key, countries[0].key], true);
    await settle(grid, server);
    expect((row(grid, 0) as HTMLElement).getAttribute('aria-expanded')).to.equal('true');
    const inner = row(grid, 1) as HTMLElement;
    expect(inner.getAttribute('aria-level')).to.equal('2');
    expect(inner.getAttribute('aria-setsize')).to.equal(String(countries.length));
    expect(inner.getAttribute('aria-expanded')).to.equal('true');
    const leaf = row(grid, 2) as HTMLElement;
    expect(leaf.getAttribute('aria-level')).to.equal('3');
    expect(leaf.getAttribute('aria-posinset')).to.equal('1');
    expect(leaf.getAttribute('aria-setsize')).to.equal(String(countries[0].count));
    expect(leaf.hasAttribute('aria-expanded')).to.equal(false);
    await expect(grid).to.be.accessible();
    // Without groups the grid is a grid again.
    grid.group = [];
    await settle(grid, server);
    expect(grid.getAttribute('role')).to.equal('grid');
    expect((row(grid, 0) as HTMLElement).hasAttribute('aria-level')).to.equal(false);
    expect((row(grid, 0) as HTMLElement).getAttribute('part')).to.equal('row');
  });

  it('opens and closes groups from the keyboard and with the pointer', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.focusCell(0, 'id');
    await grid.whenIdle();
    press(grid, 'ArrowRight');
    await settle(grid, server);
    expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
    expect(grid.rowCount).to.equal(regions.length + regions[0].count);
    expect(announced()).to.equal('Rows loaded');
    // Right again steps into the group.
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(1);
    // From the first cell of a row, Left goes to its group.
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(0);
    press(grid, 'ArrowLeft');
    await settle(grid, server);
    expect(grid.getRow(0)).to.have.nested.property('group.expanded', false);
    expect(grid.rowCount).to.equal(regions.length);
    press(grid, 'Enter');
    await settle(grid, server);
    expect(grid.rowCount).to.equal(regions.length + regions[0].count);
    press(grid, ' ');
    await settle(grid, server);
    expect(grid.rowCount).to.equal(regions.length);
    // The rows were kept: opening again asked for nothing.
    expect(server.requests.length).to.equal(2);
    // The toggle takes a press.
    const toggle = (row(grid, 1) as HTMLElement).querySelector('.group-toggle') as HTMLElement;
    toggle.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0 }),
    );
    await settle(grid, server);
    expect(grid.getRow(1)).to.have.nested.property('group.expanded', true);
    expect(grid.activeCell?.rowIndex).to.equal(1);
    expect(grid.rowCount).to.equal(regions.length + regions[1].count);
  });

  it('mirrors the arrow keys in right-to-left', async () => {
    const table = sales(200);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    grid.setAttribute('dir', 'rtl');
    grid.focusCell(0, 'id');
    await grid.whenIdle();
    press(grid, 'ArrowLeft');
    await settle(grid, server);
    expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
    press(grid, 'ArrowRight');
    await settle(grid, server);
    expect(grid.getRow(0)).to.have.nested.property('group.expanded', false);
  });

  it('keeps the active cell on its row when a group above it opens and closes', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setRowExpanded(2, true);
    await settle(grid, server);
    const target = inside(table, ['region'], [regions[2].key])[3];
    grid.focusCell(3 + 3, 'country');
    await grid.whenIdle();
    expect(grid.getRow(grid.activeCell?.rowIndex ?? -1)?.rowId).to.equal(target.id);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.activeCell?.rowIndex).to.equal(6 + regions[0].count);
    expect(grid.getRow(grid.activeCell?.rowIndex ?? -1)?.rowId).to.equal(target.id);
    grid.setRowExpanded(0, false);
    await settle(grid, server);
    expect(grid.activeCell?.rowIndex).to.equal(6);
    // Closing its own group puts the active cell on the group row.
    grid.setGroupExpanded([regions[2].key], false);
    await settle(grid, server);
    expect(grid.activeCell?.rowIndex).to.equal(2);
    expect(grid.getRowKind(2)).to.equal('group');
  });

  it('asks again under a new sort and keeps the open groups open', async () => {
    const table = sales(360);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setGroupExpanded([regions[1].key], true);
    await settle(grid, server);
    const before = server.requests.length;
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    const sort = [{ column: 'qty', direction: 'desc' as const }];
    expect(shown(grid)).to.deep.equal(expectedRows(table, ['region'], [[regions[1].key]], sort));
    const asked = server.since(before);
    expect(asked.length).to.equal(2);
    expect(asked[0].sort).to.deep.equal([{ column: 'qty', direction: 'desc', nulls: 'last' }]);
    expect(asked[0].groupKeys).to.deep.equal([]);
    // Sorted by an aggregated column, the groups come in the order of their sums.
    const sums = groupsOf(table, ['region'], [], AGGREGATES, sort).map((node) => node.key);
    const keys: unknown[] = [];
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i);
      if (info?.kind === 'group') keys.push(info.group.key);
    }
    expect(keys).to.deep.equal(sums);
  });

  it('shows the counts and aggregates of the filtered result', async () => {
    const table = sales(500);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
    );
    grid.filters = { product: { kind: 'set', values: ['Fig', 'Kiwi'] } };
    await settle(grid, server);
    const list = filtered(table, {
      filters: { product: { kind: 'set', values: ['Fig', 'Kiwi'] } },
    });
    expect(list.length).to.be.greaterThan(0).and.lessThan(500);
    expect(shown(grid)).to.deep.equal(expectedRows(list, ['region'], []));
    const groups = groupsOf(list, ['region'], [], AGGREGATES);
    const info = grid.getRow(0);
    expect(info?.kind === 'group' && info.group.aggregates).to.deep.equal(groups[0].aggregates);
    // The aggregate is drawn under its column.
    const value = (row(grid, 0) as HTMLElement).querySelector('[data-column-id="qty"]');
    expect(value?.textContent).to.equal(`Qty sum: ${String(groups[0].aggregates.qty)}`);
  });

  it('shows the grand-total row the server computed, also without groups', async () => {
    const table = sales(400);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }], grandTotal: true },
    );
    const regions = groupsOf(table, ['region'], []);
    expect(server.requests[0].grandTotal).to.equal(true);
    expect(grid.rowCount).to.equal(regions.length + 1);
    expect(grid.getRowKind(regions.length)).to.equal('total');
    const info = grid.getRow(regions.length);
    expect(info?.kind).to.equal('total');
    if (info?.kind === 'total') {
      expect(info.count).to.equal(400);
      expect(info.aggregates).to.deep.equal({
        qty: table.reduce((sum, entry) => sum + (entry.qty as number), 0),
        price: Math.max(...table.map((entry) => entry.price as number)),
      });
    }
    const band = root(grid).querySelector('[data-band="total"] [role="row"]') as HTMLElement;
    expect(band.getAttribute('part')).to.equal('row total-row');
    expect(band.querySelector('.group-label')?.textContent).to.equal('Total');
    // No group levels: rows, and the total under them.
    grid.group = [];
    await settle(grid, server);
    expect(grid.rowCount).to.equal(401);
    expect(grid.getRowKind(400)).to.equal('total');
    expect(grid.getRowKind(0)).to.equal('data');
    expect(grid.getRow(0)?.rowId).to.equal('s0');
    expect(grid.getAttribute('role')).to.equal('grid');
  });

  it('expands all groups, also those that load later, and stores it in the view', async () => {
    const table = sales(240);
    const levels = ['region', 'country'];
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }, { column: 'country' }] },
    );
    grid.expandAll();
    await settle(grid, server);
    const open: AeGridGroupKey[][] = [];
    for (const region of groupsOf(table, levels, [])) {
      open.push([region.key]);
      for (const country of groupsOf(table, levels, [region.key])) {
        open.push([region.key, country.key]);
      }
    }
    expect(grid.rowCount).to.equal(open.length + 240);
    expect(grid.getView().expansion).to.deep.equal({ default: 'expanded', toggled: [] });
    grid.setGroupExpanded(open[0], false);
    await settle(grid, server);
    const view = grid.getView();
    expect(view.expansion).to.deep.equal({ default: 'expanded', toggled: [open[0]] });
    // Another grid given the view opens the same groups.
    const other = await serverGrid(table, { group: true }, { view });
    await settle(other.grid, other.server);
    expect(shown(other.grid)).to.deep.equal(shown(grid));
    expect(other.grid.getView().expansion).to.deep.equal(view.expansion);
    grid.collapseAll();
    await settle(grid, server);
    expect(grid.rowCount).to.equal(groupsOf(table, levels, []).length);
    expect(grid.getView().expansion).to.equal(undefined);
    expect('expansion' in grid.getView()).to.equal(false);
  });

  it('shows a failed level as an error row and loads it on Retry', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
      { fails: (request, attempt) => (request.groupKeys ?? []).length === 1 && attempt === 1 },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.getRowKind(1)).to.equal('error');
    expect((row(grid, 1) as HTMLElement).textContent).to.contain('server said no');
    expect(announced()).to.contain('could not be loaded');
    // The other groups are still there, under the failed rows.
    expect(grid.getRowKind(regions[0].count + 1)).to.equal('group');
    grid.focusCell(1, 'id');
    await grid.whenIdle();
    press(grid, 'Enter');
    await settle(grid, server);
    expect(grid.getRowKind(1)).to.equal('data');
    expect(grid.getRow(1)?.rowId).to.equal(inside(table, ['region'], [regions[0].key])[0].id);
  });

  it('takes answers in any order', async () => {
    // Small groups: both fit on the screen, so both are asked for at once.
    const table = sales(16);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
      { holds: (request) => (request.groupKeys ?? []).length === 1 },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setGroupExpanded([regions[0].key], true);
    grid.setGroupExpanded([regions[2].key], true);
    await settle(grid, server);
    expect(server.held.length).to.equal(2);
    // The rows of both groups are placeholders.
    expect((row(grid, 1) as HTMLElement).getAttribute('aria-busy')).to.equal('true');
    server.release([server.held[1], server.held[0]]);
    await settle(grid, server);
    expect([...server.accepted.values()].every(Boolean)).to.equal(true);
    expect(shown(grid)).to.deep.equal(
      expectedRows(table, ['region'], [[regions[0].key], [regions[2].key]]),
    );
  });

  it('tells the page which requests it no longer waits for, and ignores their answers', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }] },
      { holds: (request) => (request.groupKeys ?? []).length === 1 },
    );
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const waiting = server.held[0];
    grid.sort = [{ column: 'qty', direction: 'asc' }];
    await settle(grid, server);
    expect(server.cancelled.has(waiting.requestId)).to.equal(true);
    expect(server.cancels[0].reason).to.equal('view');
    const before = shown(grid);
    server.release([waiting]);
    expect(server.accepted.get(waiting.requestId)).to.equal(false);
    await settle(grid, server);
    // The answer to the new request is still held: nothing changed.
    expect(shown(grid)).to.deep.equal(before);
    server.release();
    await settle(grid, server);
    const sort = [{ column: 'qty', direction: 'asc' as const }];
    const open = groupsOf(table, ['region'], [])[0].key;
    const at = groupsOf(table, ['region'], [], AGGREGATES, sort).findIndex(
      (node) => node.key === open,
    );
    expect(grid.getRow(at)).to.have.nested.property('group.expanded', true);
    expect(grid.getRow(at + 1)?.rowId).to.equal(
      flatOf(inside(table, ['region'], [open]), { sort })[0].id,
    );
  });

  it('pages inside a large group and keeps the blocks of open rows', async () => {
    const table = sales(3000);
    const { grid, server } = await serverGrid(
      table,
      { group: true, blockSize: 50, maxBlocks: 4 },
      { group: [{ column: 'region' }] },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const members = inside(table, ['region'], [regions[0].key]);
    expect(members.length).to.be.greaterThan(500);
    grid.scrollToRow(400);
    await settle(grid, server);
    const last = server.requests[server.requests.length - 1];
    expect(last.groupKeys).to.deep.equal([regions[0].key]);
    expect(last.startRow % 50).to.equal(0);
    expect(last.endRow - last.startRow).to.equal(50);
    const visible = rows(grid).map((el) => Number(el.getAttribute('aria-rowindex')) - 2);
    for (const index of visible) {
      expect(grid.getRow(index)?.rowId, `row ${index}`).to.equal(members[index - 1].id);
    }
    for (const index of [600, 100, 500, 250]) {
      grid.scrollToRow(index);
      await settle(grid, server);
    }
    // The block with the open group row was never dropped.
    expect(grid.getRowKind(0)).to.equal('group');
    expect(grid.getRow(0)).to.have.nested.property('group.expanded', true);
    grid.scrollToRow(0);
    await settle(grid, server);
    expect(grid.getRow(1)?.rowId).to.equal(members[0].id);
    expect(server.cancels.every((entry) => entry.reason === 'evicted')).to.equal(true);
  });

  it('selects rows inside groups by id and keeps them through closing, sorting and reloading', async () => {
    const table = sales(300);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'region' }], selectionMode: 'multiple' },
    );
    const regions = groupsOf(table, ['region'], []);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const members = inside(table, ['region'], [regions[0].key]);
    grid.focusCell(2, 'id');
    await grid.whenIdle();
    press(grid, ' ');
    await grid.whenIdle();
    expect(grid.selectedRowIds).to.deep.equal([members[1].id]);
    expect((row(grid, 2) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    grid.setRowExpanded(0, false);
    await settle(grid, server);
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    grid.setGroupExpanded([regions[0].key], true);
    await settle(grid, server);
    expect(grid.selectedRowIds).to.deep.equal([members[1].id]);
    const at = grid.indexOfRow(members[1].id);
    expect(at).to.be.greaterThan(0);
    grid.scrollToRow(at);
    await settle(grid, server);
    expect((row(grid, at) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    // A group row is not a row of data: Space toggles it, it is never selected.
    grid.focusCell(0, 'id');
    await grid.whenIdle();
    press(grid, ' ');
    await settle(grid, server);
    expect(grid.selectedRowIds).to.deep.equal([members[1].id]);
  });

  it('leaves group unapplied and says so when the server does not group', async () => {
    const table = sales(100);
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
    try {
      const { grid, server } = await serverGrid(table, {}, { group: [{ column: 'region' }] });
      expect(server.requests[0].group).to.equal(undefined);
      expect(server.requests[0].groupKeys).to.equal(undefined);
      expect(grid.rowCount).to.equal(100);
      expect(grid.getRowKind(0)).to.equal('data');
      expect(grid.remote).to.deep.equal({
        rowCount: null,
        blockSize: 100,
        maxBlocks: 50,
        debounce: 0,
        timeout: 30000,
      });
    } finally {
      console.warn = original;
    }
    expect(
      warnings.filter((text) => text.includes('not applied while rows are remote')).length,
    ).to.equal(1);
  });

  describe('answers that are not what was asked for', () => {
    /** What the grid shows for each answer: the rows, and whether the level failed. */
    const hostile: Array<[string, unknown, number, string]> = [
      ['rows instead of groups', { rows: [{ id: 'x' }] }, 1, 'error'],
      ['groups that are not a list', { groups: 'none' }, 1, 'error'],
      ['null', null, 1, 'error'],
      ['a number', 7, 1, 'error'],
      // Entries that are no groups keep their place and are shown empty.
      [
        'groups without keys',
        { groups: [{}, { key: {} }, null, 5, { key: [1] }], rowCount: 5 },
        5,
        '',
      ],
      [
        'absurd counts',
        {
          groups: [
            { key: 'a', count: 1e30, childCount: -5 },
            { key: 'b', count: Number.NaN, childCount: 1e30 },
          ],
          rowCount: 1e30,
        },
        4_294_967_295,
        'a',
      ],
      [
        'repeated keys',
        { groups: [{ key: 'a' }, { key: 'a' }, { key: 'a' }], rowCount: 3 },
        3,
        'a',
      ],
      [
        'aggregates of the wrong shape',
        {
          groups: [
            { key: 'a', aggregates: [1, 2] },
            { key: 'b', aggregates: 'x' },
          ],
          rowCount: 2,
          total: 'none',
        },
        2,
        'a',
      ],
      [
        'very long keys',
        { groups: [{ key: 'fine' }, { key: 'k'.repeat(100_000) }], rowCount: 2 },
        2,
        'fine',
      ],
    ];
    for (const [name, response, count, first] of hostile) {
      it(`neither throws nor hangs on ${name}`, async () => {
        const table = sales(200);
        const { grid, server } = await serverGrid(
          table,
          { group: true },
          { group: [{ column: 'region' }], grandTotal: true },
          { respond: (request) => ((request.groupKeys ?? []).length === 0 ? response : undefined) },
        );
        expect(grid.rowCount).to.equal(count);
        if (first === 'error') {
          expect(grid.getRowKind(0)).to.equal('error');
          expect(root(grid).querySelector('[part="row-error"]')?.textContent).to.contain(
            'The answer held no groups.',
          );
          expect(server.requests.length).to.equal(1);
          // Retry asks once more, and the level fails the same way.
          grid.focusCell(0, 'id');
          await grid.whenIdle();
          press(grid, 'Enter');
          await settle(grid, server);
          expect(server.requests.length).to.equal(2);
          expect(grid.getRowKind(0)).to.equal('error');
        } else {
          expect(grid.getRowKind(0)).to.equal('group');
          const info = grid.getRow(0);
          expect(info?.kind === 'group' ? info.group.key : undefined).to.equal(
            first === '' ? null : first,
          );
        }
        for (let i = 0; i < Math.min(grid.rowCount, 6); i++) {
          grid.getRow(i);
          grid.setRowExpanded(i, true);
        }
        await settle(grid, server);
        grid.expandAll();
        await settle(grid, server);
        grid.scrollToRow(grid.rowCount - 1);
        await settle(grid, server);
        // Never more rows than the level said, and a bounded number of requests.
        expect(grid.rowCount).to.be.at.most(count + 2);
        expect(server.requests.length).to.be.lessThan(40);
        await grid.whenIdle();
        expect(grid.isConnected).to.equal(true);
      });
    }

    it('cuts a level that holds more groups than a block', async () => {
      const table = sales(200);
      const many = Array.from({ length: 500 }, (_, i) => ({
        key: `g${i}`,
        count: 1,
        childCount: 1,
      }));
      const { grid } = await serverGrid(
        table,
        { group: true, blockSize: 20 },
        { group: [{ column: 'region' }] },
        { respond: () => ({ groups: many, rowCount: 20 }) },
      );
      expect(grid.rowCount).to.equal(20);
      expect(grid.getRow(19)).to.have.nested.property('group.key', 'g19');
    });

    it('opens a group whose child count was wrong and corrects it', async () => {
      const table = sales(200);
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }] },
        {
          respond: (request, honest) =>
            (request.groupKeys ?? []).length === 0
              ? {
                  groups: (honest.groups ?? []).map((group) => ({ ...group, childCount: 100_000 })),
                  rowCount: honest.rowCount,
                }
              : undefined,
        },
      );
      const regions = groupsOf(table, ['region'], []);
      grid.setRowExpanded(0, true);
      await settle(grid, server);
      expect(grid.rowCount).to.equal(regions.length + regions[0].count);
      expect(grid.getRowKind(regions[0].count + 1)).to.equal('group');
    });
  });
});
