import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import '@aetherui-kit/grid/define';
import { createOrders } from './grid-data.js';
import { createRowServer } from './grid-feature-data.js';
import {
  button,
  cellOf,
  centreOf,
  createFakeServer,
  gridIn,
  gridOf,
  part,
  parts,
  rowsOnDisplay,
  setStatus,
  statusOf,
  statusStyle,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import {
  customerColumns,
  customerOrderColumns,
  customerRows,
  ordersOfCustomer,
  pageColumns,
  placeColumns,
  placeRows,
} from './grid-more-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Server',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
What a server can do for \`<ae-grid>\` beyond flat blocks of rows. With \`remote\` set the grid asks the page for what it is about to show (\`ae-grid-rows-request\`) and the page answers (\`provideRows()\`); the keys \`remote.group\`, \`remote.tree\` and \`remote.pivot\` hand grouping, a tree and a pivot to the server, \`pagination\` asks for one page at a time, \`detail.remote\` asks for the content of a detail when it is opened, and \`applyRowChanges()\` shows a change in the loaded rows without asking again.

**These stories have no server.** A small stand-in in the page (\`createFakeServer\` in the story helpers) holds all rows and answers the requests from them, in a later task, as an endpoint would. In an application the listener posts \`event.detail\` to its server; see [Server-side rows](${README}#server-side-rows). Flat blocks with scrolling are under **Components / Grid Features**.
`,
      },
    },
  },
};

const gridHeight = '--ae-grid-height: 420px;';
const serverFields = ['id', 'customer', 'country', 'city', 'status', 'total'];
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** One stand-in server per grid element, made when the grid first asks or the play first reads it. */
function serverPerGrid(make) {
  const servers = new WeakMap();
  const of = (grid) => {
    if (!servers.has(grid)) servers.set(grid, make());
    return servers.get(grid);
  };
  return { of, answer: (event) => of(event.currentTarget).answer(event) };
}

const orderServer = (count, seed) =>
  serverPerGrid(() => {
    const rows = createOrders(count, seed);
    const sorted = createRowServer(rows, serverFields);
    return createFakeServer({ rows, view: (_, request) => sorted.result(request) });
  });

/**
 * Do something that makes the grid ask the server, and wait until the answer is shown.
 * The wait is for the request itself and for the grid's loading state, never for a time.
 */
const asks = async (server, grid, action) => {
  const asked = server.nextRequest();
  await action();
  await asked;
  await server.settled(grid);
};
/** The first answer of a story: the grid asks when it is connected. */
const firstAnswer = async (server, grid) => {
  await server.requested(1);
  await server.settled(grid);
};

const sayRequest = (event) => {
  const { startRow, endRow, groupKeys, parentId, page, detailOf } = event.detail;
  const about =
    detailOf !== undefined
      ? `the detail of ${detailOf}`
      : `rows ${startRow} to ${endRow}` +
        (groupKeys ? ` of ${groupKeys.length > 0 ? groupKeys.join(' / ') : 'the top level'}` : '') +
        (parentId !== undefined ? ` under ${parentId ?? 'the top'}` : '') +
        (page ? ` (page ${page})` : '');
  setStatus(event.currentTarget, `Last request: ${about}`);
};

// ── Groups ───────────────────────────────────────────────────────────────────

const groupServer = orderServer(600, 41);
const groupColumns = pageColumns.map((column) =>
  column.id === 'total' ? { ...column, aggregate: 'sum' } : column,
);
const groupRemote = { group: true, debounce: 0 };
const groupLevels = [{ column: 'country' }, { column: 'city' }];

export const ServerGroups = {
  name: 'Groups from the server',
  parameters: {
    docs: {
      description: {
        story:
          "With `remote.group` the server groups. The grid sends its `group` with every request and asks for one level at a time: the top level with `groupKeys: []`, the cities of a country with `groupKeys: ['Denmark']` when that group is opened, and the rows of a city under both keys. The answer for a level of groups is `{ groups: [{ key, count, childCount, aggregates }], rowCount }`, and `total` on the top level fills the grand-total row. Group rows look and behave like the grid's own; counts, sums and the order are the server's. `refreshRows({ groupKeys })` reads one level again and keeps what is open.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).refreshRows({ groupKeys: ['Denmark'] })}
        >
          Read Denmark again
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders grouped by the server"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        grand-total
        .columns=${groupColumns}
        .remote=${groupRemote}
        .group=${groupLevels}
        @ae-grid-rows-request=${(event) => {
          sayRequest(event);
          groupServer.answer(event);
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Waiting for the first level…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = groupServer.of(grid);
    const orders = server.rows;
    const groups = () =>
      rowsOnDisplay(grid)
        .filter((row) => row?.group)
        .map((row) => row.group.key);
    await firstAnswer(server, grid);

    // The first request asked for the top level, with the levels and the aggregates.
    await expect(server.requests[0]).toMatchObject({
      startRow: 0,
      groupKeys: [],
      group: [{ column: 'country' }, { column: 'city' }],
      aggregates: [{ column: 'total', aggregate: 'sum' }],
      grandTotal: true,
    });
    const countries = [...new Set(orders.map((row) => row.country))].toSorted();
    await expect(groups()).toEqual(countries);
    await expect(grid).toHaveAttribute('role', 'treegrid');
    await expect(grid.getRow(0).group).toMatchObject({ key: 'Denmark', level: 0 });

    // The count and the sum of a group row are the server's.
    const denmark = orders.filter((row) => row.country === 'Denmark');
    const sum = (rows) => Math.round(rows.reduce((total, row) => total + row.total, 0) * 100) / 100;
    await expect(parts(grid, 'group-count')[0]).toHaveTextContent(`(${denmark.length})`);
    await expect(parts(grid, 'group-value')[0]).toHaveTextContent(usd.format(sum(denmark)));
    await expect(part(grid, 'total-row')).toHaveTextContent(usd.format(sum(orders)));

    // Opening a group asks for its level.
    await asks(server, grid, () => userEvent.click(parts(grid, 'group-toggle')[0]));
    await expect(server.requests.at(-1)).toMatchObject({ groupKeys: ['Denmark'], startRow: 0 });
    await expect(groups().slice(0, 3)).toEqual(['Denmark', 'Aarhus', 'Copenhagen']);
    await expect(statusOf(canvasElement)).toHaveTextContent('Last request: rows 0 to 2 of Denmark');

    // The innermost level is made of rows.
    await asks(server, grid, () => grid.setGroupExpanded(['Denmark', 'Aarhus'], true));
    await expect(server.requests.at(-1)).toMatchObject({ groupKeys: ['Denmark', 'Aarhus'] });
    const aarhus = denmark.filter((row) => row.city === 'Aarhus');
    await expect(grid.getRow(2).data.id).toBe(aarhus[0].id);
    // 11 countries, 2 cities, the orders of Aarhus and the grand-total row.
    await expect(grid.rowCount).toBe(countries.length + 2 + aarhus.length + 1);

    // One level is read again; what is open stays open.
    const before = server.requests.length;
    await asks(server, grid, () => userEvent.click(button(canvasElement, 'Read Denmark again')));
    await expect(server.requests.length).toBeGreaterThan(before);
    await expect(
      server.requests.slice(before).every((request) => request.groupKeys[0] === 'Denmark'),
    ).toBe(true);
    await expect(grid.getRow(2).data.id).toBe(aarhus[0].id);

    grid.collapseAll();
    await server.settled(grid);
    await expect(groups()).toEqual(countries);
  },
};

// ── Tree ─────────────────────────────────────────────────────────────────────

const treeServer = serverPerGrid(() =>
  createFakeServer({ rows: placeRows.map((row) => ({ ...row })), parentField: 'parent' }),
);
const treeRemote = { tree: true, debounce: 0 };

export const ServerTree = {
  name: 'A tree from the server',
  parameters: {
    docs: {
      description: {
        story:
          'With `remote.tree` the rows are a tree the server holds. The grid asks for the top rows with `parentId: null` and for the children of a row when it is opened, with `parentId` and the ids of its ancestors in `parentIds`. A row whose `childCount` field holds a number above 0 has that many children and gets a toggle (the `tree-toggle` part). Tree rows are data rows: they can be selected and edited, and `getRow(index).tree` reports the level and the parent.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Places as a tree held by the server"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${placeColumns}
        .remote=${treeRemote}
        @ae-grid-rows-request=${(event) => {
          sayRequest(event);
          treeServer.answer(event);
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Waiting for the top rows…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = treeServer.of(grid);
    const names = () => rowsOnDisplay(grid).map((row) => row.data.name);
    await firstAnswer(server, grid);

    // Three top rows, each with children to ask for.
    await expect(server.requests[0]).toMatchObject({ parentId: null, parentIds: [], startRow: 0 });
    await expect(names()).toEqual(['Europe', 'Americas', 'Asia-Pacific']);
    await expect(grid.getRow(0).tree).toMatchObject({
      level: 0,
      childCount: 3,
      expanded: false,
      parentId: null,
    });

    // The toggle is an element of its own at the start of the cell (`tree-toggle`).
    // Opening Europe asks for its children; opening Norway for Norway's.
    const toggle = (await cellOf(grid, 0, 'name')).querySelector('[part~="tree-toggle"]');
    await expect(toggle).toBeInstanceOf(HTMLElement);
    // The press counts anywhere over the width of the toggle, so it carries its place.
    const [clientX, clientY] = centreOf(toggle);
    await asks(server, grid, () =>
      userEvent.pointer({ keys: '[MouseLeft]', target: toggle, coords: { clientX, clientY } }),
    );
    await expect(server.requests.at(-1)).toMatchObject({ parentId: 'eu', parentIds: ['eu'] });
    await expect(names()).toEqual([
      'Europe',
      'Norway',
      'Sweden',
      'Denmark',
      'Americas',
      'Asia-Pacific',
    ]);
    grid.focusCell(1, 'name');
    await asks(server, grid, () => userEvent.keyboard('{ArrowRight}'));
    await expect(server.requests.at(-1)).toMatchObject({ parentId: 'no', parentIds: ['eu', 'no'] });
    await expect(names().slice(1, 5)).toEqual(['Norway', 'Oslo', 'Bergen', 'Trondheim']);
    await expect(grid.getRow(2).tree).toMatchObject({ level: 2, childCount: 0, parentId: 'no' });
    await expect(statusOf(canvasElement)).toHaveTextContent('Last request: rows 0 to 3 under no');

    // What is open is part of the view; closing a row asks for nothing.
    await expect(grid.view.expansion).toBeTruthy();
    const asked = server.requests.length;
    await userEvent.keyboard('{ArrowLeft}');
    await server.settled(grid);
    await expect(names()).toEqual([
      'Europe',
      'Norway',
      'Sweden',
      'Denmark',
      'Americas',
      'Asia-Pacific',
    ]);
    await expect(server.requests).toHaveLength(asked);
    grid.collapseAll();
    await server.settled(grid);
    await expect(names()).toEqual(['Europe', 'Americas', 'Asia-Pacific']);
    grid.focusCell(0, 'name');
  },
};

// ── Pivot ────────────────────────────────────────────────────────────────────

const pivotServer = orderServer(600, 42);
const pivotRemote = { pivot: true, debounce: 0 };
const serverPivot = {
  rows: [{ column: 'country' }],
  columns: [{ column: 'status' }],
  values: [{ column: 'total', aggregate: 'sum' }],
  rowTotals: true,
  grandTotal: true,
};
const pivotColumns = pageColumns.map((column) =>
  column.id === 'total' ? { ...column, aggregate: 'sum' } : column,
);

export const ServerPivot = {
  name: 'A pivot from the server',
  parameters: {
    docs: {
      description: {
        story:
          "With `remote.pivot` the server pivots. The request carries the grid's `pivot`; the answer names the generated columns in `pivotColumns` (`field`, the `keys` of the pivot columns, the value `column` and its `aggregate`, `total: true` for a row total) and gives every row group its cells in `values`, by `field`. The grid builds the header groups from the keys and formats the cells like the value column. A sort on a generated column is sent in `pivotSort`.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Order totals pivoted by the server"
        style=${gridHeight}
        locale="en-US"
        .columns=${pivotColumns}
        .remote=${pivotRemote}
        .pivot=${serverPivot}
        @ae-grid-rows-request=${(event) => {
          sayRequest(event);
          pivotServer.answer(event);
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Waiting for the pivot…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = pivotServer.of(grid);
    const orders = server.rows;
    await firstAnswer(server, grid);

    // The request carries the pivot; the answer names four status columns and a row total.
    await expect(server.requests[0]).toMatchObject({
      groupKeys: [],
      pivot: serverPivot,
      pivotSort: [],
    });
    const generated = grid.getPivotColumns();
    await expect(generated.map((column) => column.id)).toEqual([
      'pivot:rows',
      'pivot:["Cancelled"]:total:sum',
      'pivot:["Delivered"]:total:sum',
      'pivot:["Open"]:total:sum',
      'pivot:["Shipped"]:total:sum',
      'pivot:total:total:sum',
    ]);

    const openColumn = 'pivot:["Open"]:total:sum';

    // One row per country and the grand total; a cell is the sum the server sent.
    const countries = [...new Set(orders.map((row) => row.country))].toSorted();
    await expect(grid.rowCount).toBe(countries.length + 1);
    const open = orders.filter((row) => row.country === countries[0] && row.status === 'Open');
    const sum = (rows) => Math.round(rows.reduce((total, row) => total + row.total, 0) * 100) / 100;
    await expect(await cellOf(grid, 0, openColumn)).toHaveTextContent(usd.format(sum(open)));
    await expect(await cellOf(grid, 0, 'pivot:total:total:sum')).toHaveTextContent(
      usd.format(sum(orders.filter((row) => row.country === countries[0]))),
    );
    await expect(part(grid, 'total-row')).toHaveTextContent(usd.format(sum(orders)));

    // Sorting by a generated column is the server's: the request says which cell.
    await asks(server, grid, () => {
      grid.sort = [{ column: openColumn, direction: 'desc' }];
    });
    await expect(server.requests.at(-1).pivotSort).toEqual([
      expect.objectContaining({ by: 'value', keys: ['Open'], column: 'total', direction: 'desc' }),
    ]);
    const openBy = new Map(
      countries.map((country) => [
        country,
        sum(orders.filter((row) => row.country === country && row.status === 'Open')),
      ]),
    );
    const largest = countries.toSorted((a, b) => openBy.get(b) - openBy.get(a))[0];
    await expect(grid.getRow(0).data['pivot:rows']).toBe(largest);
    await expect(await cellOf(grid, 0, openColumn)).toHaveTextContent(
      usd.format(openBy.get(largest)),
    );
    await asks(server, grid, () => {
      grid.sort = [];
    });
    await expect(grid.getRow(0).data['pivot:rows']).toBe(countries[0]);
    await expect(grid.rowCount).toBe(countries.length + 1);
  },
};

// ── Pages ────────────────────────────────────────────────────────────────────

const pagedServer = orderServer(600, 43);
const pagedRemote = { rowCount: 600, debounce: 0 };
const pagedPagination = { pageSize: 20, pageSizes: [20, 50] };

export const ServerPages = {
  name: 'Pages from the server',
  parameters: {
    docs: {
      description: {
        story:
          'The same `pagination` setting pages a server: the grid asks for exactly the page it shows, one request per page, with `startRow`, `endRow`, and `page` (counted from 1) and `pageSize` for servers that count that way. The view then holds the rows of the page only, so `rowCount` is 20 here while the pager says "21–40 of 600". A page that was shown is kept, and a change of the sort goes back to the first page.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Orders, one page at a time from the server"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pageColumns}
        .remote=${pagedRemote}
        .pagination=${pagedPagination}
        @ae-grid-rows-request=${(event) => {
          sayRequest(event);
          pagedServer.answer(event);
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Waiting for the first page…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = pagedServer.of(grid);
    const orders = server.rows;
    const go = (where) => parts(grid, 'pager-button').find((item) => item.dataset.go === where);
    await firstAnswer(server, grid);

    // One request for the first page.
    await expect(server.requests).toHaveLength(1);
    await expect(server.requests[0]).toMatchObject({
      startRow: 0,
      endRow: 20,
      page: 1,
      pageSize: 20,
    });
    await expect(grid.rowCount).toBe(20);
    await expect(grid.getPage()).toEqual({
      page: 1,
      pageCount: 30,
      pageSize: 20,
      rowCount: 600,
      from: 1,
      to: 20,
      firstRow: 0,
      lastRow: 19,
    });

    // Next asks for the second page; the view holds its rows.
    await asks(server, grid, () => userEvent.click(go('next')));
    await expect(server.requests).toHaveLength(2);
    await expect(server.requests[1]).toMatchObject({ startRow: 20, endRow: 40, page: 2 });
    await expect(part(grid, 'pager-status')).toHaveTextContent('21–40 of 600');
    await expect(grid.getRow(0).data.id).toBe(orders[20].id);
    await expect(statusOf(canvasElement)).toHaveTextContent('Last request: rows 20 to 40 (page 2)');

    // Going back shows the page that was kept.
    await userEvent.click(go('previous'));
    await server.settled(grid);
    await expect(server.requests).toHaveLength(2);
    await expect(grid.getRow(0).data.id).toBe(orders[0].id);

    // A sort is the server's and starts at the first page again.
    await asks(server, grid, () => grid.goToPage(3));
    await asks(server, grid, () => {
      grid.sort = [{ column: 'total', direction: 'desc' }];
    });
    await expect(grid.getPage().page).toBe(1);
    await expect(server.requests.at(-1)).toMatchObject({
      page: 1,
      sort: [{ column: 'total', direction: 'desc' }],
    });
    await expect(grid.getRow(0).data.total).toBe(Math.max(...orders.map((row) => row.total)));
    await asks(server, grid, () => {
      grid.sort = [];
    });
    await expect(grid.getRow(0).data.id).toBe(orders[0].id);
  },
};

// ── Changes without reading again ────────────────────────────────────────────

const changeServer = serverPerGrid(() => createFakeServer({ rows: createOrders(40, 44) }));
const changeRemote = { debounce: 0 };
const say = (event, result) =>
  setStatus(
    event.currentTarget,
    `added ${result.added}, updated ${result.updated}, removed ${result.removed}, missed ${result.missed}`,
  );
const newOrder = {
  id: 9001,
  customer: 'Northwind Traders',
  country: 'Norway',
  city: 'Oslo',
  status: 'Open',
  total: 512.5,
};

export const RowChanges = {
  name: 'Changes without reading again',
  parameters: {
    docs: {
      description: {
        story:
          "When the page knows what changed on the server, `applyRowChanges({ add, addIndex, update, remove })` shows it in the loaded rows without a request: added rows go into their level and the rows after them move down, updated rows are replaced in place by `rowId`, removed rows go and the count shrinks. It returns how many entries were added, updated, removed and missed. `refreshRows()` reads everything again. The buttons change the stand-in server's rows first, as an application would save first.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            changeServer.of(grid).rows.unshift({ ...newOrder });
            say(event, grid.applyRowChanges({ add: [{ ...newOrder }], addIndex: 0 }));
          }}
        >
          Add an order at the top
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            const rows = changeServer.of(grid).rows;
            const row = rows.find((item) => item.id === 1002);
            Object.assign(row, { status: 'Delivered', total: 99 });
            say(event, grid.applyRowChanges({ update: [{ ...row }] }));
          }}
        >
          Update order 1002
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            const rows = changeServer.of(grid).rows;
            rows.splice(
              rows.findIndex((item) => item.id === 1003),
              1,
            );
            say(event, grid.applyRowChanges({ remove: [1003, 7777] }));
          }}
        >
          Remove order 1003
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).refreshRows()}>
          Read everything again
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders from the server, changed in place"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pageColumns}
        .remote=${changeRemote}
        @ae-grid-rows-request=${changeServer.answer}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Nothing changed yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = changeServer.of(grid);
    const ids = () => rowsOnDisplay(grid).map((row) => row.data.id);
    await firstAnswer(server, grid);
    await expect(grid.rowCount).toBe(40);
    const asked = server.requests.length;

    // Add: the new row is first, the others moved down, and nothing was asked for.
    await userEvent.click(button(canvasElement, 'Add an order at the top'));
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'added 1, updated 0, removed 0, missed 0',
    );
    await expect(grid.rowCount).toBe(41);
    await expect(ids().slice(0, 3)).toEqual([9001, 1001, 1002]);

    // Update: the row is replaced in place.
    await userEvent.click(button(canvasElement, 'Update order 1002'));
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'added 0, updated 1, removed 0, missed 0',
    );
    await expect(grid.getRow(2).data).toMatchObject({ id: 1002, status: 'Delivered', total: 99 });
    await expect(grid.getCellElement(2, 'status')).toHaveTextContent('Delivered');

    // Remove: one row goes; an id that names no loaded row is counted as missed.
    await userEvent.click(button(canvasElement, 'Remove order 1003'));
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'added 0, updated 0, removed 1, missed 1',
    );
    await expect(grid.rowCount).toBe(40);
    await expect(ids().slice(0, 4)).toEqual([9001, 1001, 1002, 1004]);
    await expect(server.requests).toHaveLength(asked);

    // Reading again asks the server, which has the same rows.
    await asks(server, grid, () => userEvent.click(button(canvasElement, 'Read everything again')));
    await expect(server.requests.length).toBeGreaterThan(asked);
    await expect(ids()).toEqual(server.rows.map((row) => row.id));
  },
};

// ── A detail from the server ─────────────────────────────────────────────────

const detailServer = serverPerGrid(() =>
  createFakeServer({ rows: customerRows, detailRows: ordersOfCustomer }),
);
const remoteDetail = { remote: true, columns: customerOrderColumns, rowId: 'no', height: 150 };

export const RemoteDetail = {
  name: 'A detail from the server',
  parameters: {
    docs: {
      description: {
        story:
          'With `detail.remote` the content of a detail is not a field of the row: it is asked for when the detail is first shown, through `ae-grid-rows-request` with `detailOf` (the id of the row). Until the answer comes the detail says "Loading details". A loaded detail is kept by row id, so closing and opening it again asks for nothing; `refreshDetail(rowId)` reads one again. The master rows here are local `data`; the buttons hold the answer back so the loading state can be seen.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => detailServer.of(gridOf(event)).hold()}
        >
          Hold the answers
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => detailServer.of(gridOf(event)).release()}
        >
          Release the answers
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).refreshDetail('c-1')}
        >
          Read the orders of Atlas Cycles again
        </ae-button>
      </div>
      <ae-grid
        aria-label="Customers with their orders from the server"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${customerColumns}
        .data=${customerRows}
        .detail=${remoteDetail}
        @ae-grid-rows-request=${(event) => {
          sayRequest(event);
          detailServer.answer(event);
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>No detail was asked for yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = detailServer.of(grid);
    await grid.whenIdle();
    await expect(server.requests).toHaveLength(0);

    // Opening a detail asks for it; while the answer is held back it says that it is loading.
    await userEvent.click(button(canvasElement, 'Hold the answers'));
    grid.setDetailExpanded('c-1', true);
    await server.requested(1);
    await grid.whenIdle();
    await expect(server.requests).toHaveLength(1);
    await expect(server.requests[0]).toMatchObject({ detailOf: 'c-1' });
    await expect(part(grid, 'detail-loading')).toHaveTextContent('Loading details');
    await expect(statusOf(canvasElement)).toHaveTextContent('Last request: the detail of c-1');

    // The answer fills a nested grid with the customer's orders.
    await userEvent.click(button(canvasElement, 'Release the answers'));
    await server.settled(grid);
    await waitFor(() => expect(grid.getDetailElement('c-1')?.rowCount).toBe(3));
    const nested = grid.getDetailElement('c-1');
    await nested.whenIdle();
    await expect(nested.getRow(0).data).toEqual(ordersOfCustomer('c-1')[0]);
    await expect(part(grid, 'detail-loading')).toBeNull();

    // Closing and opening again asks for nothing: the detail is kept by row id.
    grid.setDetailExpanded('c-1', false);
    await grid.whenIdle();
    grid.setDetailExpanded('c-1', true);
    await server.settled(grid);
    await expect(server.requests).toHaveLength(1);

    // refreshDetail() reads it again.
    await asks(server, grid, () =>
      userEvent.click(button(canvasElement, 'Read the orders of Atlas Cycles again')),
    );
    await expect(server.requests).toHaveLength(2);
    await expect(server.requests[1]).toMatchObject({ detailOf: 'c-1' });
    await waitFor(() => expect(grid.getDetailElement('c-1')?.rowCount).toBe(3));
    grid.focusCell(0, 'name');
  },
};
