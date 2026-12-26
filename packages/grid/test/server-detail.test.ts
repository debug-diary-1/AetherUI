import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { mount, press, root, row } from './helpers';
import { FakeServer, announced, sales, serverGrid, settle, wait } from './server-fake';
import type { Row, ServerOptions } from './server-fake';

const orderColumns: AeGridColumn[] = [
  { id: 'order', header: 'Order', width: 120 },
  { id: 'amount', header: 'Amount', type: 'number', width: 100 },
];

/** The orders of a sale: what the server holds as that row's detail. */
function orders(id: string | number): Row[] {
  const n = Number(String(id).slice(1));
  return Array.from({ length: (n % 3) + 1 }, (_, i) => ({
    order: `${String(id)}-o${i}`,
    amount: (n + 1) * (i + 2),
  }));
}

const DETAIL = { remote: true, columns: orderColumns, rowId: 'order' };

async function detailGrid(
  options: ServerOptions = {},
  detail: Record<string, unknown> = DETAIL,
  remote: Record<string, unknown> = {},
) {
  return serverGrid(sales(60), remote, { detail }, { detail: orders, ...options });
}

const region = (grid: AeGrid) => root(grid).querySelector('[part="detail"]') as HTMLElement | null;
const part = (grid: AeGrid, name: string) =>
  root(grid).querySelector(`[part="${name}"]`) as HTMLElement | null;
const details = (server: FakeServer) =>
  server.requests.filter((request) => request.detailOf !== undefined);

/** The rows a nested grid shows, read through its public interface. */
async function nestedRows(grid: AeGrid, id: string): Promise<unknown[]> {
  const nested = grid.getDetailElement(id) as AeGrid;
  await nested.whenIdle();
  const out: unknown[] = [];
  for (let i = 0; i < nested.rowCount; i++) out.push(nested.getRow(i)?.data);
  return out;
}

describe('ae-grid details loaded from the server', () => {
  it('asks for a detail when it is opened and shows a loading state until it arrives', async () => {
    const { grid, server } = await detailGrid({
      holds: (request) => request.detailOf !== undefined,
    });
    expect(grid.detail).to.deep.equal({
      maxHeight: 320,
      remote: true,
      remoteCache: 50,
      columns: orderColumns,
      rowId: 'order',
    });
    expect(details(server).length).to.equal(0);
    expect(grid.setDetailExpanded('s2', true)).to.equal(true);
    await settle(grid, server);
    const asked = details(server);
    expect(asked.length).to.equal(1);
    expect(asked[0].detailOf).to.equal('s2');
    expect(asked[0].startRow).to.equal(0);
    expect(region(grid)?.getAttribute('aria-busy')).to.equal('true');
    expect(part(grid, 'detail-loading')?.textContent).to.equal('Loading details');
    expect(announced()).to.equal('Loading details');
    expect(grid.getDetailElement('s2')?.getAttribute('part')).to.equal('detail-loading');
    const loadingHeight = (row(grid, 2) as HTMLElement).getBoundingClientRect().height;
    await expect(grid).to.be.accessible();
    server.release();
    await settle(grid, server);
    expect(region(grid)?.hasAttribute('aria-busy')).to.equal(false);
    expect(part(grid, 'detail-loading')).to.equal(null);
    expect(await nestedRows(grid, 's2')).to.deep.equal(orders('s2'));
    expect(announced()).to.equal('Details loaded');
    // Three orders: the detail is as tall as they need, the row grew.
    const loadedHeight = (row(grid, 2) as HTMLElement).getBoundingClientRect().height;
    expect(loadedHeight).to.be.greaterThan(loadingHeight);
    expect(grid.getRow(3)?.rowId).to.equal('s3');
    await expect(grid).to.be.accessible();
  });

  it('shows the fields of the row the server sends with the keyValue template', async () => {
    const { grid, server } = await detailGrid(
      { detail: (id) => [{ note: `Note for ${String(id)}`, owner: 'Ada' }] },
      { remote: true, template: 'keyValue', fields: ['note', { field: 'owner', label: 'Owner' }] },
    );
    grid.setDetailExpanded('s4', true);
    await settle(grid, server);
    const values = [...root(grid).querySelectorAll('[part="detail-value"]')].map(
      (el) => el.textContent,
    );
    expect(values).to.deep.equal(['Note for s4', 'Ada']);
    const labels = [...root(grid).querySelectorAll('[part="detail-label"]')].map(
      (el) => el.textContent,
    );
    expect(labels).to.deep.equal(['note', 'Owner']);
  });

  it('shows an error with a Retry button, and loads on Retry', async () => {
    const { grid, server } = await detailGrid({
      fails: (request, attempt) => request.detailOf !== undefined && attempt === 1,
    });
    grid.focusCell(1, 'id');
    await grid.whenIdle();
    grid.setDetailExpanded('s1', true);
    await settle(grid, server);
    expect(part(grid, 'detail-error')?.textContent).to.contain(
      'The details could not be loaded: server said no',
    );
    expect(announced()).to.equal('The details could not be loaded: server said no');
    const retry = part(grid, 'detail-retry') as HTMLButtonElement;
    expect(retry.textContent).to.equal('Retry');
    expect(retry.tagName).to.equal('BUTTON');
    await expect(grid).to.be.accessible();
    // F2 on the toggle cell goes into the detail: to the button.
    const toggle = root(grid).querySelector(
      '[part="detail-toggle"][aria-expanded="true"]',
    ) as HTMLElement;
    const cell = toggle.closest('[role="gridcell"]') as HTMLElement;
    grid.focusCell(1, cell.getAttribute('data-column-id') ?? '');
    await grid.whenIdle();
    press(grid, 'F2');
    await grid.whenIdle();
    expect(root(grid).activeElement).to.equal(part(grid, 'detail-retry'));
    (root(grid).activeElement as HTMLElement).click();
    await grid.whenIdle();
    expect(announced()).to.equal('Loading details');
    expect(part(grid, 'detail-loading')?.textContent).to.equal('Loading details');
    // The focus stayed in the detail while it loads, and goes into its grid when it is here.
    expect((region(grid) as HTMLElement).contains(root(grid).activeElement)).to.equal(true);
    await settle(grid, server);
    expect(details(server).length).to.equal(2);
    expect(await nestedRows(grid, 's1')).to.deep.equal(orders('s1'));
    expect(part(grid, 'detail-error')).to.equal(null);
    await wait(20);
    expect(root(grid).activeElement).to.equal(grid.getDetailElement('s1'));
    // Escape leads back to the toggle cell.
    press(grid, 'Escape');
    await grid.whenIdle();
    expect(grid.activeCell?.rowIndex).to.equal(1);
  });

  it('keeps what was loaded: a detail that is opened again is not asked for again', async () => {
    const { grid, server } = await detailGrid({}, { ...DETAIL, remoteCache: 2 });
    for (const id of ['s0', 's1']) {
      grid.setDetailExpanded(id, true);
      await settle(grid, server);
      grid.setDetailExpanded(id, false);
      await settle(grid, server);
    }
    expect(details(server).length).to.equal(2);
    grid.setDetailExpanded('s0', true);
    await settle(grid, server);
    expect(details(server).length).to.equal(2);
    expect(await nestedRows(grid, 's0')).to.deep.equal(orders('s0'));
    expect(announced()).to.equal('Details shown');
    grid.setDetailExpanded('s0', false);
    // A third detail: the one shown longest ago goes.
    grid.setDetailExpanded('s2', true);
    await settle(grid, server);
    grid.setDetailExpanded('s2', false);
    grid.setDetailExpanded('s1', true);
    await settle(grid, server);
    expect(details(server).map((request) => request.detailOf)).to.deep.equal([
      's0',
      's1',
      's2',
      's1',
    ]);
    expect(grid.detail?.remoteCache).to.equal(2);
  });

  it('loads every detail on display, also more of them than are kept', async () => {
    const { grid, server } = await detailGrid({}, { ...DETAIL, remoteCache: 1 });
    grid.setDetailExpanded('s0', true);
    grid.setDetailExpanded('s1', true);
    grid.setDetailExpanded('s2', true);
    await settle(grid, server);
    expect(details(server).map((request) => request.detailOf)).to.deep.equal(['s0', 's1', 's2']);
    expect(server.cancels.length).to.equal(0);
    for (const id of ['s0', 's1', 's2']) {
      expect(await nestedRows(grid, id)).to.deep.equal(orders(id));
    }
    expect(root(grid).querySelectorAll('[part="detail-loading"]').length).to.equal(0);
    // Closed, only the last one shown is kept.
    for (const id of ['s0', 's1', 's2']) grid.setDetailExpanded(id, false);
    await settle(grid, server);
    grid.setDetailExpanded('s2', true);
    await settle(grid, server);
    expect(details(server).length).to.equal(3);
    grid.setDetailExpanded('s0', true);
    await settle(grid, server);
    expect(details(server).length).to.equal(4);
  });

  it('gives up the request of a detail that is closed before it arrived', async () => {
    const { grid, server } = await detailGrid({
      holds: (request) => request.detailOf !== undefined,
    });
    grid.setDetailExpanded('s3', true);
    await settle(grid, server);
    const request = details(server)[0];
    grid.setDetailExpanded('s3', false);
    await settle(grid, server);
    expect(server.cancels).to.deep.equal([{ requestIds: [request.requestId], reason: 'removed' }]);
    server.release();
    expect(server.accepted.get(request.requestId)).to.equal(false);
    expect(region(grid)).to.equal(null);
    // Opened again, it is asked for again.
    grid.setDetailExpanded('s3', true);
    await settle(grid, server);
    expect(details(server).length).to.equal(2);
  });

  it('takes the answers for several details in any order', async () => {
    const { grid, server } = await detailGrid({
      holds: (request) => request.detailOf !== undefined,
    });
    grid.setDetailExpanded('s0', true);
    grid.setDetailExpanded('s1', true);
    await settle(grid, server);
    expect(server.held.map((request) => request.detailOf)).to.deep.equal(['s0', 's1']);
    server.release([server.held[1]]);
    await settle(grid, server);
    expect(await nestedRows(grid, 's1')).to.deep.equal(orders('s1'));
    expect(grid.getDetailElement('s0')?.getAttribute('part')).to.equal('detail-loading');
    server.release();
    await settle(grid, server);
    expect(await nestedRows(grid, 's0')).to.deep.equal(orders('s0'));
  });

  it('reads a detail again on refreshDetail() and with refreshRows()', async () => {
    let version = 1;
    const { grid, server } = await detailGrid({
      detail: (id) => [{ order: `${String(id)}-v${version}`, amount: version }],
    });
    grid.setDetailExpanded('s0', true);
    grid.setDetailExpanded('s1', true);
    await settle(grid, server);
    expect(await nestedRows(grid, 's0')).to.deep.equal([{ order: 's0-v1', amount: 1 }]);
    version = 2;
    grid.refreshDetail('s0');
    await settle(grid, server);
    expect(await nestedRows(grid, 's0')).to.deep.equal([{ order: 's0-v2', amount: 2 }]);
    expect(await nestedRows(grid, 's1')).to.deep.equal([{ order: 's1-v1', amount: 1 }]);
    version = 3;
    grid.refreshRows();
    await settle(grid, server);
    expect(await nestedRows(grid, 's0')).to.deep.equal([{ order: 's0-v3', amount: 3 }]);
    expect(await nestedRows(grid, 's1')).to.deep.equal([{ order: 's1-v3', amount: 3 }]);
    expect(grid.isDetailExpanded('s1')).to.equal(true);
  });

  it('shows a detail that is not answered in time as failed', async () => {
    const { grid, server } = await detailGrid(
      { holds: (request) => request.detailOf !== undefined },
      DETAIL,
      { timeout: 1000 },
    );
    grid.setDetailExpanded('s0', true);
    await settle(grid, server);
    await wait(1150);
    await grid.whenIdle();
    expect(part(grid, 'detail-error')?.textContent).to.contain('The server did not answer in time');
    expect(server.cancels[0].reason).to.equal('timeout');
    server.release();
    expect([...server.accepted.values()]).to.deep.equal([true, false]);
  });

  it('loads details for rows that are local', async () => {
    const table = sales(20);
    const grid = await mount({
      columns: [{ id: 'id', header: 'ID' }],
      rowId: 'id',
      data: table,
      detail: DETAIL,
    });
    const server = new FakeServer(grid, table, { detail: orders });
    grid.setDetailExpanded('s5', true);
    await settle(grid, server);
    expect(server.requests.map((request) => request.detailOf)).to.deep.equal(['s5']);
    expect(await nestedRows(grid, 's5')).to.deep.equal(orders('s5'));
  });

  it('survives a master row that is read again or moves', async () => {
    const { grid, server } = await detailGrid();
    grid.setDetailExpanded('s7', true);
    await settle(grid, server);
    grid.sort = [{ column: 'qty', direction: 'desc' }];
    await settle(grid, server);
    expect(grid.isDetailExpanded('s7')).to.equal(true);
    const at = grid.indexOfRow('s7');
    expect(at).to.be.at.least(0);
    grid.scrollToRow(at);
    await settle(grid, server);
    expect(await nestedRows(grid, 's7')).to.deep.equal(orders('s7'));
    // Still the one request: what was loaded is kept by row id.
    expect(details(server).length).to.equal(1);
  });

  describe('answers that are not details', () => {
    const cases: Array<[string, unknown, string]> = [
      ['rows that are not a list', { rows: 'none' }, 'error'],
      ['null', null, 'error'],
      ['groups instead of rows', { groups: [] }, 'error'],
      [
        'rows that are not objects',
        { rows: [null, 3, 'x', [], { order: 'ok', amount: 1 }] },
        'one',
      ],
      ['no rows', { rows: [] }, 'none'],
    ];
    for (const [name, response, outcome] of cases) {
      it(`shows ${outcome === 'error' ? 'an error' : 'what can be shown'} for ${name}`, async () => {
        const { grid, server } = await detailGrid({
          respond: (request) => (request.detailOf === undefined ? undefined : response),
        });
        grid.setDetailExpanded('s0', true);
        await settle(grid, server);
        if (outcome === 'error') {
          expect(part(grid, 'detail-error')?.textContent).to.contain('The answer held no rows.');
          expect(grid.getDetailElement('s0')?.getAttribute('part')).to.equal('detail-error');
        } else {
          expect(await nestedRows(grid, 's0')).to.deep.equal(
            outcome === 'one' ? [{ order: 'ok', amount: 1 }] : [],
          );
        }
      });
    }

    it('cuts a detail with more rows than a detail takes', async () => {
      const many = Array.from({ length: 10_500 }, (_, i) => ({ order: `o${i}`, amount: i }));
      const { grid, server } = await detailGrid({ detail: () => many });
      grid.setDetailExpanded('s0', true);
      await settle(grid, server);
      const nested = grid.getDetailElement('s0') as AeGrid;
      await nested.whenIdle();
      expect(nested.rowCount).to.equal(10_000);
    });

    it('takes a hostile setting', async () => {
      const { grid } = await detailGrid(
        {},
        { remote: 'yes', remoteCache: 1e9, columns: orderColumns, field: 'orders' },
      );
      expect(grid.detail?.remote).to.equal(undefined);
      grid.detail = { remote: true, remoteCache: -4, columns: orderColumns };
      expect(grid.detail?.remoteCache).to.equal(1);
      grid.detail = { remote: true, remoteCache: 'many' as never, columns: orderColumns };
      expect(grid.detail?.remoteCache).to.equal(50);
      grid.refreshDetail({} as never);
      grid.refreshDetail('nobody');
      await grid.whenIdle();
      expect(grid.isDetailExpanded('s0')).to.equal(false);
    });
  });
});
