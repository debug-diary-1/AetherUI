import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFindEventDetail } from '../src/index';
import { press, root, row } from './helpers';
import {
  announced,
  groupsOf,
  inside,
  sales,
  serverGrid,
  settle,
  treeColumns,
  treeTable,
  wait,
} from './server-fake';
import type { Row } from './server-fake';

const orderColumns: AeGridColumn[] = [
  { id: 'order', header: 'Order', width: 120 },
  { id: 'amount', header: 'Amount', type: 'number', width: 100 },
];
const orders = (id: string | number): Row[] => [{ order: `${String(id)}-o`, amount: 7 }];

/** Kind and id (or group key) of every row on display. */
function shown(grid: AeGrid): string[] {
  const out: string[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (info && info.kind === 'group') out.push(`> ${String(info.group.key)}`);
    else out.push(info && info.data ? String(info.rowId) : grid.getRowKind(i));
  }
  return out;
}

describe('ae-grid server features together', () => {
  it('pages groups, and keeps open groups, open details and the selection from page to page', async () => {
    const table = sales(120);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      {
        pagination: { pageSize: 2 },
        group: [{ column: 'country' }],
        selectionMode: 'multiple',
        detail: { remote: true, columns: orderColumns },
      },
      { detail: orders },
    );
    const groups = groupsOf(table, ['country'], []);
    const first = inside(table, ['country'], [groups[0].key]).map((entry) => String(entry.id));
    expect(shown(grid)).to.deep.equal([`> ${String(groups[0].key)}`, `> ${String(groups[1].key)}`]);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal([
      `> ${String(groups[0].key)}`,
      ...first,
      `> ${String(groups[1].key)}`,
    ]);
    grid.setDetailExpanded(first[1], true);
    grid.selectedRowIds = [first[1], first[2]];
    await settle(grid, server);
    const details = () => server.requests.filter((request) => request.detailOf !== undefined);
    expect(details().map((request) => request.detailOf)).to.deep.equal([first[1]]);
    grid.goToPage(2);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal([`> ${String(groups[2].key)}`, `> ${String(groups[3].key)}`]);
    expect(grid.getDetailElement(first[1])).to.equal(null);
    grid.goToPage(1);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal([
      `> ${String(groups[0].key)}`,
      ...first,
      `> ${String(groups[1].key)}`,
    ]);
    expect(grid.isDetailExpanded(first[1])).to.equal(true);
    expect((grid.getDetailElement(first[1]) as AeGrid).tagName).to.equal('AE-GRID');
    expect(details().length).to.equal(1);
    expect(grid.selectedRowIds).to.deep.equal([first[1], first[2]]);
    expect(grid.view.pagination).to.equal(undefined);
    expect(grid.view.detailExpanded).to.deep.equal([first[1]]);
    expect(grid.view.expansion).to.deep.equal({
      default: 'collapsed',
      toggled: [[groups[0].key]],
    });
    await expect(grid).to.be.accessible();
  });

  it('opens details of tree rows and keeps them when the parent closes and opens', async () => {
    const table = treeTable(3, 3, 2);
    const { grid, server } = await serverGrid(
      table,
      { tree: true },
      { columns: treeColumns, detail: { remote: true, template: 'keyValue', fields: ['note'] } },
      { detail: (id) => [{ note: `About ${String(id)}` }] },
    );
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const child = String(grid.getRow(1)?.rowId);
    expect(grid.getRow(1)?.tree?.level).to.equal(1);
    grid.setDetailExpanded(child, true);
    await settle(grid, server);
    expect(grid.getDetailElement(child)?.textContent).to.contain(`About ${child}`);
    grid.setRowExpanded(0, false);
    await settle(grid, server);
    expect(grid.indexOfRow(child)).to.equal(-1);
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    expect(grid.getDetailElement(child)?.textContent).to.contain(`About ${child}`);
    expect(server.requests.filter((request) => request.detailOf !== undefined).length).to.equal(1);
  });

  it('marks the rows of a level as busy while they load, and says when they are here', async () => {
    const table = sales(120);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }] },
      { holds: (request) => (request.groupKeys ?? []).length === 1 },
    );
    expect(root(grid).querySelectorAll('[role="row"][aria-busy="true"]').length).to.equal(0);
    grid.focusCell(0, 'id');
    await grid.whenIdle();
    press(grid, 'ArrowRight');
    await settle(grid, server);
    const count = groupsOf(table, ['country'], [])[0].count;
    expect(grid.rowCount).to.equal(groupsOf(table, ['country'], []).length + count);
    const busy = (index: number) => (row(grid, index) as HTMLElement).getAttribute('aria-busy');
    expect(busy(0)).to.equal(null);
    expect(busy(1)).to.equal('true');
    expect(busy(count)).to.equal('true');
    expect(busy(count + 1)).to.equal(null);
    expect(grid.getRow(1)?.data).to.equal(null);
    expect(announced()).to.equal('Loading rows');
    server.release();
    await settle(grid, server);
    expect(root(grid).querySelectorAll('[role="row"][aria-busy="true"]').length).to.equal(0);
    expect(announced()).to.equal('Rows loaded');
  });

  it('edits a row inside a group in place and leaves the groups as they are', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      {
        group: [{ column: 'country' }],
        editMode: 'apply',
        columns: [
          { id: 'id', header: 'ID' },
          { id: 'country', header: 'Country' },
          { id: 'qty', header: 'Qty', type: 'number', editable: true },
        ],
      },
    );
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const id = String(grid.getRow(1)?.rowId);
    const before = shown(grid);
    const edits: unknown[] = [];
    grid.addEventListener('ae-grid-cell-edit', (event) =>
      edits.push((event as CustomEvent).detail),
    );
    grid.focusCell(1, 'qty');
    await grid.whenIdle();
    expect(grid.startEditing(1, 'qty')).to.equal(true);
    const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
    input.value = '4321';
    press(grid, 'Enter');
    await settle(grid, server);
    expect(edits.length).to.equal(1);
    expect(grid.getRow(1)?.data?.qty).to.equal(4321);
    expect(grid.getRow(1)?.rowId).to.equal(id);
    expect(grid.getCellElement(1, 'qty')?.textContent).to.equal('4321');
    expect(shown(grid)).to.deep.equal(before);
  });

  it('copies, exports and finds in the loaded rows of open groups', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }] },
    );
    grid.setRowExpanded(0, true);
    await settle(grid, server);
    const key = groupsOf(table, ['country'], [])[0].key;
    const rowsOf = inside(table, ['country'], [key]);
    grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'id', endColumn: 'id' }];
    await grid.whenIdle();
    const copied = await grid.copy();
    expect(copied.text).to.equal(`${String(rowsOf[0].id)}\n${String(rowsOf[1].id)}`);
    const csv = await (await grid.exportCsv({ columns: ['id'] })).text();
    const lines = csv.trim().split(/\r?\n/);
    for (const entry of rowsOf) expect(lines.includes(String(entry.id))).to.equal(true);
    let found: AeGridFindEventDetail | null = null;
    grid.addEventListener('ae-grid-find', (event) => {
      found = (event as CustomEvent<AeGridFindEventDetail>).detail;
    });
    grid.find = { query: String(rowsOf[1].id), wholeCell: true };
    for (let i = 0; i < 40 && (!found || (found as AeGridFindEventDetail).searching); i++) {
      await wait(25);
    }
    const result = found as unknown as AeGridFindEventDetail;
    expect(result.matchCount).to.equal(1);
    expect(result.partial).to.equal(true);
  });

  it('offers expand and collapse in the context menu of a group row', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }], contextMenu: true },
    );
    grid.focusCell(0, 'id');
    await grid.whenIdle();
    press(grid, 'F10', { shiftKey: true });
    await grid.whenIdle();
    const items = [
      ...root(grid).querySelectorAll<HTMLElement>('[part~="context-menu"] [role="menuitem"]'),
    ];
    const expand = items.find((item) => item.textContent?.trim() === 'Expand');
    expect(expand !== undefined).to.equal(true);
    (expand as HTMLElement).click();
    await settle(grid, server);
    const info = grid.getRow(0);
    expect(info?.kind === 'group' && info.group.expanded).to.equal(true);
    expect(grid.rowCount).to.equal(
      groupsOf(table, ['country'], []).length + groupsOf(table, ['country'], [])[0].count,
    );
  });

  it('goes on after the grid left the document and came back', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }], pagination: { pageSize: 3 } },
    );
    grid.setRowExpanded(1, true);
    await settle(grid, server);
    const before = shown(grid);
    const parent = grid.parentElement as HTMLElement;
    grid.remove();
    await wait(30);
    parent.append(grid);
    await settle(grid, server);
    expect(shown(grid)).to.deep.equal(before);
    expect(root(grid).querySelector('[part="pager"]') !== null).to.equal(true);
    grid.goToPage(2);
    await settle(grid, server);
    expect(grid.getPage()?.page).to.equal(2);
    expect(grid.rowCount).to.equal(3);
  });

  it('moves between what the server does and local rows without leaving anything behind', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }], pagination: { pageSize: 5 } },
    );
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect(root(grid).querySelector('[part="pager"]') !== null).to.equal(true);
    grid.remote = { debounce: 0 };
    grid.pagination = false;
    await settle(grid, server);
    // The server does not group and rows are not paged: plain rows, no pager.
    expect(grid.getAttribute('role')).to.equal('grid');
    expect(grid.getRow(0)?.rowId).to.equal('s0');
    expect(root(grid).querySelector('[part="pager"]')).to.equal(null);
    expect(grid.getPage()).to.equal(null);
    expect(root(grid).querySelectorAll('[aria-level]').length).to.equal(0);
    grid.remote = null;
    grid.data = table.slice(0, 6);
    await grid.whenIdle();
    // Local rows are grouped by the grid.
    expect(grid.getAttribute('role')).to.equal('treegrid');
    expect(grid.getRowKind(0)).to.equal('group');
    expect(grid.rowCount).to.equal(groupsOf(table.slice(0, 6), ['country'], []).length);
    const requests = server.requests.length;
    grid.expandAll();
    await grid.whenIdle();
    await wait(30);
    expect(server.requests.length).to.equal(requests);
  });

  it('lays the pager and the group rows out in right-to-left', async () => {
    const table = sales(60);
    const { grid, server } = await serverGrid(
      table,
      { group: true },
      { group: [{ column: 'country' }], dir: 'rtl', pagination: { pageSize: 3 } },
    );
    grid.setAttribute('dir', 'rtl');
    await settle(grid, server);
    const left = (selector: string) =>
      (root(grid).querySelector(selector) as HTMLElement).getBoundingClientRect().left;
    const buttons = [...root(grid).querySelectorAll<HTMLElement>('[part~="pager-button"]')];
    expect(buttons.length).to.equal(4);
    // First, Previous, Next, Last run from the right.
    const lefts = buttons.map((button) => button.getBoundingClientRect().left);
    expect(lefts[0] > lefts[1] && lefts[1] > lefts[2] && lefts[2] > lefts[3]).to.equal(true);
    expect(left('[part~="pager-status"]') > lefts[0]).to.equal(true);
    const toggle = root(grid).querySelector('.group-toggle') as HTMLElement;
    const label = root(grid).querySelector('.group-label') as HTMLElement;
    expect(toggle.getBoundingClientRect().left > label.getBoundingClientRect().left).to.equal(true);
    await expect(grid).to.be.accessible();
  });

  it('takes the texts of the new states from the message table', async () => {
    const { grid, server } = await serverGrid(
      sales(60),
      { group: true },
      {
        group: [{ column: 'country' }],
        detail: { remote: true, columns: orderColumns },
        messages: {
          serverNoGroups: 'Keine Gruppen',
          detailLoading: 'Details laden',
          detailError: 'Details fehlen',
          detailRetry: 'Nochmal',
        },
      },
      {
        respond: (request) =>
          request.group !== undefined && (request.groupKeys ?? []).length === 0
            ? { rows: [] }
            : undefined,
        holds: (request) => request.detailOf !== undefined,
      },
    );
    expect(grid.getRowKind(0)).to.equal('error');
    expect(root(grid).querySelector('[part="row-error"]')?.textContent).to.contain('Keine Gruppen');
    grid.remote = { debounce: 0 };
    await settle(grid, server);
    grid.setDetailExpanded('s0', true);
    await settle(grid, server);
    expect(root(grid).querySelector('[part="detail-loading"]')?.textContent).to.equal(
      'Details laden',
    );
    expect(announced()).to.equal('Details laden');
    grid.failRows(server.held[0].requestId);
    await grid.whenIdle();
    expect(root(grid).querySelector('[part="detail-error"] span')?.textContent).to.equal(
      'Details fehlen',
    );
    expect(root(grid).querySelector('[part="detail-retry"]')?.textContent).to.equal('Nochmal');
  });
});
