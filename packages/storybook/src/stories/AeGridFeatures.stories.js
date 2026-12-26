import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import { renderAgentUi } from '@aetherui-kit/agent';
import '@aetherui-kit/grid/define';
import { createOrders, orderColumns } from './grid-data.js';
import {
  accountColumns,
  accountOrderColumns,
  createAccounts,
  createRowServer,
  fileColumns,
  fileRows,
  segmentColumns,
  segmentRows,
  sumOf,
  tripColumns,
  tripRows,
} from './grid-feature-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Features',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
More of \`<ae-grid>\` (package \`@aetherui-kit/grid\`), one feature per story. Everything shown is set as plain data: there are no callbacks and no cell renderers. The basics (large data, sorting, filtering, grouping, editing, ranges, export, view state) are under **Components / Grid**.

- **Analysis:** pivot tables, chosen aggregates with a status bar and a grand-total row that stays in view, tree data by path with roll-ups, empty values counted the way SQL counts them.
- **Rows:** server-side rows in blocks, master/detail (a field list or a nested grid), pinned rows, row numbers and moving rows.
- **Columns:** column groups in a multi-row header, flex columns and "size to fit", columns generated from the data.
- **Cells:** conditional tones, tooltips, the textarea editor, cut.
- **Filters:** two conditions per column and top N / bottom N.
- **Texts and direction:** translated messages and a right-to-left grid.
- **Documents:** a pivot and a master/detail grid written as agent JSON documents.

The full reference is the [package README](${README}).
`,
      },
    },
  },
};

// ── Shared pieces ────────────────────────────────────────────────────────────

const storyStyle = 'display: flex; flex-direction: column; gap: 12px;';
const toolbarStyle = 'display: flex; flex-wrap: wrap; align-items: center; gap: 8px;';
const statusStyle = 'margin: 0; font-size: 0.875rem; color: var(--ae-text-secondary);';
const jsonStyle =
  'box-sizing: border-box; width: 100%; font: 0.8125rem/1.5 ui-monospace, monospace; padding: 8px; ' +
  'color: var(--ae-text-primary); background: var(--ae-bg-secondary); ' +
  'border: 1px solid var(--ae-border-primary); border-radius: 6px;';
const gridHeight = 'height: 420px;';

const integer = new Intl.NumberFormat('en-US');
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const storyOf = (node) => node.closest('[data-grid-story]');
const gridOf = (event) => storyOf(event.currentTarget).querySelector('ae-grid');
const setStatus = (node, text) => {
  const status = storyOf(node)?.querySelector('[data-grid-status]');
  if (status && status.textContent !== text) status.textContent = text;
};
const statusOf = (canvasElement) => canvasElement.querySelector('[data-grid-status]');
const button = (canvasElement, name) =>
  [...canvasElement.querySelectorAll('ae-button')].find(
    (element) => element.textContent.trim() === name,
  );

// Helpers for the play functions. Rows and cells live in the grid's open shadow root,
// so they are reached through the grid's own methods and documented parts.
const gridIn = (canvasElement) => canvasElement.querySelector('ae-grid');
const part = (grid, name) => grid.shadowRoot.querySelector(`[part~="${name}"]`);
const headerCell = (grid, columnId) =>
  [...grid.shadowRoot.querySelectorAll('[part~="header-cell"]')].find(
    (cell) => cell.dataset.columnId === columnId,
  );
/** Brings a column into the viewport: columns outside it are not in the DOM. */
const showColumn = async (grid, columnId) => {
  grid.scrollToColumn(columnId);
  await grid.whenIdle();
};
const groupHeaderCell = (grid, groupId) =>
  [...grid.shadowRoot.querySelectorAll('[part~="header-group-cell"]')].find(
    (cell) => cell.dataset.groupId === groupId,
  );
const focusedElement = () => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
};
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const rowsOnDisplay = (grid) =>
  Array.from({ length: grid.rowCount }, (_, index) => grid.getRow(index));

// ── Pivot ────────────────────────────────────────────────────────────────────

const pivotRows = createOrders(400, 11);
const pivotSetting = {
  rows: [{ column: 'country' }, { column: 'city' }],
  columns: [{ column: 'status' }],
  values: [{ column: 'total', aggregate: 'sum' }],
  rowTotals: true,
  grandTotal: true,
};
const ROW_TOTAL = 'pivot:total:total:sum';
const statusTotal = (status) => `pivot:${JSON.stringify([status])}:total:sum`;

const describePivot = (event) => {
  const { pivot, rowCount, columnCount } = event.detail;
  setStatus(
    event.currentTarget,
    pivot
      ? `Pivot: ${rowCount} rows on display, ${columnCount} generated value columns`
      : `Pivot off: the ${integer.format(event.currentTarget.totalRowCount)} orders are shown as rows`,
  );
};

export const Pivot = {
  parameters: {
    docs: {
      description: {
        story:
          '`pivot` turns the rows into a cross table, as data: `rows` become expandable row groups, the value combinations of `columns` become generated columns, and `values` name what is aggregated. `rowTotals` adds a column per value over all combinations and `grandTotal` a last row that stays at the bottom edge. Generated columns have stable ids (`pivot:rows`, `pivot:["Open"]:total:sum`, `pivot:total:total:sum`) that `sort`, ranges, copies and exports use like any column id. Filters apply before pivoting; editing and row selection are off while a pivot is shown.',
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
            grid.pivot = grid.pivot ? null : pivotSetting;
          }}
        >
          Pivot on / off
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).expandAll()}>
          Expand all
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).collapseAll()}>
          Collapse all
        </ae-button>
      </div>
      <ae-grid
        aria-label="Order totals by place and status"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${orderColumns}
        .data=${pivotRows}
        .pivot=${pivotSetting}
        @ae-grid-pivot=${describePivot}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Computing the pivot…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const countries = [...new Set(pivotRows.map((row) => row.country))].toSorted();
    const of = (filter) => sumOf(pivotRows.filter(filter), 'total');

    // One column for the row groups, one per status, and the row total.
    await expect(grid).toHaveAttribute('role', 'treegrid');
    await expect(grid.getPivotColumns().map((column) => column.kind)).toEqual([
      'rows',
      'value',
      'value',
      'value',
      'value',
      'total',
    ]);
    await expect(grid.getPivotColumns()[1].keys).toEqual(['Cancelled']);
    await expect(grid.rowCount).toBe(countries.length + 1);

    // Row totals and the grand total are computed from the rows themselves.
    const first = grid.getRow(0);
    await expect(first.pivot.path).toEqual([countries[0]]);
    await expect(first.pivot.count).toBe(
      pivotRows.filter((row) => row.country === countries[0]).length,
    );
    await expect(first.data[ROW_TOTAL]).toBeCloseTo(
      of((row) => row.country === countries[0]),
      2,
    );
    const total = grid.getRow(grid.rowCount - 1);
    await expect(total.rowId).toBe('total');
    await expect(total.data[ROW_TOTAL]).toBeCloseTo(
      of(() => true),
      2,
    );
    await expect(total.data[statusTotal('Open')]).toBeCloseTo(
      of((row) => row.status === 'Open'),
      2,
    );
    // The total row is shown under the scrolling rows, outside the body.
    await showColumn(grid, ROW_TOTAL);
    await expect(part(grid, 'total-row')).toHaveTextContent(currency.format(of(() => true)));
    await expect(part(grid, 'total-row').closest('[part~="body"]')).toBeNull();

    // ArrowRight opens a row group, ArrowLeft closes it.
    const cities = new Set(
      pivotRows.filter((row) => row.country === countries[0]).map((row) => row.city),
    );
    grid.focusCell(0, 'pivot:rows');
    await userEvent.keyboard('{ArrowRight}');
    await grid.whenIdle();
    await expect(grid.rowCount).toBe(countries.length + 1 + cities.size);
    await expect(grid.getRow(1).pivot.level).toBe(1);
    await expect(grid.getRow(1).pivot.path[0]).toBe(countries[0]);
    await userEvent.keyboard('{ArrowLeft}');
    await grid.whenIdle();
    await expect(grid.rowCount).toBe(countries.length + 1);

    // A click on a generated header sorts the row groups by that value; the total stays last.
    await userEvent.click(headerCell(grid, ROW_TOTAL));
    await grid.whenIdle();
    await userEvent.click(headerCell(grid, ROW_TOTAL));
    await grid.whenIdle();
    await expect(grid.sort).toEqual([{ column: ROW_TOTAL, direction: 'desc' }]);
    const byTotal = countries
      .map((country) => [country, of((row) => row.country === country)])
      .toSorted((a, b) => b[1] - a[1]);
    await expect(grid.getRow(0).pivot.path).toEqual([byTotal[0][0]]);
    await expect(grid.getRow(grid.rowCount - 1).rowId).toBe('total');

    // Leaving pivot mode shows the rows again; the pivot comes back with its sort.
    await userEvent.click(button(canvasElement, 'Pivot on / off'));
    await grid.whenIdle();
    await expect(grid.pivot).toBeNull();
    await expect(grid).toHaveAttribute('role', 'grid');
    await expect(grid.rowCount).toBe(pivotRows.length);
    await expect(statusOf(canvasElement)).toHaveTextContent('Pivot off');
    await userEvent.click(button(canvasElement, 'Pivot on / off'));
    await grid.whenIdle();
    await expect(grid.getRow(0).pivot.path).toEqual([byTotal[0][0]]);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      `Pivot: ${countries.length + 1} rows on display, 5 generated value columns`,
    );
  },
};

// ── Aggregates, status bar and the grand-total row ───────────────────────────

const aggregateRows = createOrders(300, 12);
const aggregateColumns = [
  { id: 'country', header: 'Country', width: 220 },
  { id: 'city', header: 'City', width: 140 },
  { id: 'customer', header: 'Customers', width: 150, aggregate: 'countDistinct' },
  { id: 'quantity', header: 'Qty', type: 'number', width: 100, aggregate: 'sum' },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 150,
    aggregate: 'sum',
    format: { kind: 'currency', currency: 'USD' },
  },
];
const groupByCountry = [{ column: 'country' }];

const describeStatus = (event) => {
  const { rowCount, range } = event.detail;
  setStatus(
    event.currentTarget,
    range
      ? `Selected cells: ${range.count} numbers, sum ${currency.format(range.sum)}, largest ${currency.format(range.max)}`
      : `${integer.format(rowCount)} rows, no cells selected`,
  );
};

export const AggregatesAndStatusBar = {
  name: 'Aggregates and status bar',
  parameters: {
    docs: {
      description: {
        story:
          'A column\'s `aggregate` can be changed without touching `columns`: `grid.aggregates = { total: "avg" }`, or the **Aggregate** submenu of the column menu. The choice is part of `view`. The grand-total row is the last row of the view and stays at the bottom edge while the other rows scroll. `status-bar` adds a bar with the row counts and, while cells are selected, their count, sum, average, minimum and maximum; `ae-grid-status-change` reports the same numbers.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).aggregates = { total: 'avg' })}
        >
          Average of Total
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).aggregates = {})}
        >
          As defined (sum)
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders by country with totals"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        status-bar
        grand-total
        .columns=${aggregateColumns}
        .data=${aggregateRows}
        .group=${groupByCountry}
        @ae-grid-status-change=${describeStatus}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Hold Shift with the arrow keys, or drag, to select cells.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const sum = sumOf(aggregateRows, 'total');
    const totalValue = () =>
      [...part(grid, 'total-row').querySelectorAll('[part~="group-value"]')].find(
        (value) => value.dataset.columnId === 'total',
      );
    const item = (name) =>
      [...grid.shadowRoot.querySelectorAll('[part~="status-item"]')].find(
        (element) => element.dataset.item === name,
      );

    // The total row sums every row and stays in view while the rows scroll.
    await expect(grid.getRowKind(grid.rowCount - 1)).toBe('total');
    await expect(totalValue()).toHaveTextContent(currency.format(sum));
    await userEvent.click(button(canvasElement, 'Average of Total'));
    await grid.whenIdle();
    await expect(grid.view.aggregates).toEqual({ total: 'avg' });
    await expect(totalValue()).toHaveTextContent(currency.format(sum / aggregateRows.length));
    await userEvent.click(button(canvasElement, 'As defined (sum)'));
    await grid.whenIdle();
    await expect(grid.view.aggregates).toBeUndefined();
    await expect(totalValue()).toHaveTextContent(currency.format(sum));

    // The same choice is in the column menu: Alt+ArrowDown on the header, then Aggregate.
    const menuItem = (id) =>
      [...grid.shadowRoot.querySelectorAll('[part~="menu-item"]')].find(
        (element) => element.dataset.id === id,
      );
    grid.focusCell(-1, 'quantity');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => expect(part(grid, 'menu')).toBeTruthy());
    await userEvent.click(
      [...grid.shadowRoot.querySelectorAll('[part~="menu-item"]')].find(
        (element) => element.textContent.trim() === 'Aggregate',
      ),
    );
    await waitFor(() => expect(menuItem('aggregate:max')).toBeTruthy());
    await expect(menuItem('aggregate:sum')).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(menuItem('aggregate:max'));
    await grid.whenIdle();
    await expect(grid.aggregates).toEqual({ quantity: 'max' });
    await userEvent.keyboard('{Escape}{Escape}');
    await waitFor(() => expect(part(grid, 'menu')).toBeNull());
    await userEvent.click(button(canvasElement, 'As defined (sum)'));
    await grid.whenIdle();
    await expect(grid.aggregates).toEqual({});

    grid.expandAll();
    await grid.whenIdle();
    grid.scrollToRow(40);
    await grid.whenIdle();
    const box = grid.getBoundingClientRect();
    const totalBox = part(grid, 'total-row').getBoundingClientRect();
    await expect(totalBox.top).toBeGreaterThan(box.top);
    await expect(totalBox.bottom).toBeLessThanOrEqual(box.bottom);
    grid.scrollToRow(0);
    await grid.whenIdle();

    // The status bar counts the rows and reads the selected cells.
    await expect(item('rows')).toHaveTextContent('300');
    grid.focusCell(1, 'total');
    await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}');
    const selected = [1, 2, 3].map((index) => grid.getRow(index).data.total);
    await waitFor(() =>
      expect(statusOf(canvasElement)).toHaveTextContent(
        `Selected cells: 3 numbers, sum ${currency.format(
          sumOf(
            selected.map((total) => ({ total })),
            'total',
          ),
        )}, largest ${currency.format(Math.max(...selected))}`,
      ),
    );
    await expect(item('count')).toHaveTextContent('3');
    await expect(item('sum')).toBeTruthy();

    // Escape clears the selection, and the bar returns to the row counts.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(statusOf(canvasElement)).toHaveTextContent('no cells selected'));
    await expect(item('sum')).toBeUndefined();
  },
};

// ── Tree data by path ────────────────────────────────────────────────────────

const pathTree = { pathField: 'path' };
const describeTree = (event) => {
  const grid = event.currentTarget;
  setStatus(grid, `${grid.rowCount} of ${grid.totalRowCount} files and folders on display`);
};

export const TreeByPath = {
  name: 'Tree data by path',
  parameters: {
    docs: {
      description: {
        story:
          'Instead of naming its parent, a row can give its own path: `tree = { pathField: "path" }`. A path is one string with a delimiter (`"docs/api/grid.md"`) or an array of segments, and a row is the child of the row whose path is the longest proper prefix of its own. A column with an `aggregate` shows a roll-up on every row that has children: the folders below show the size of everything inside them.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).expandAll()}>
          Expand all
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).collapseAll()}>
          Collapse all
        </ae-button>
      </div>
      <ae-grid
        aria-label="Files"
        style="height: 460px;"
        locale="en-US"
        .columns=${fileColumns}
        .tree=${pathTree}
        .data=${fileRows}
        @ae-grid-render=${describeTree}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // Four top-level rows; nothing had to be repaired.
    await expect(grid).toHaveAttribute('role', 'treegrid');
    await expect(rowsOnDisplay(grid).map((row) => row.data.name)).toEqual([
      'docs',
      'src',
      'package.json',
      'README.md',
    ]);
    await expect(grid.treeIssues).toBeNull();

    // A folder shows the roll-up of everything below it; its own value is untouched.
    await expect(grid.getRow(0).tree.aggregates.size).toBe(138);
    await expect(grid.getRow(0).data.size).toBeNull();
    await expect(grid.getCellElement(0, 'size')).toHaveTextContent('138');
    await expect(grid.getCellElement(0, 'size')).toHaveAttribute('data-rollup');

    // ArrowRight on the tree cell opens the row; the path decides the children.
    grid.focusCell(0, 'name');
    await userEvent.keyboard('{ArrowRight}');
    await grid.whenIdle();
    await expect(rowsOnDisplay(grid).map((row) => row.data.name)).toEqual([
      'docs',
      'guide.md',
      'api',
      'src',
      'package.json',
      'README.md',
    ]);
    await expect(grid.getRow(2).tree).toMatchObject({ level: 1, childCount: 2, expanded: false });
    await expect(grid.getRow(2).tree.aggregates.size).toBe(120);
    await userEvent.keyboard('{ArrowLeft}');
    await grid.whenIdle();
    await expect(grid.rowCount).toBe(4);

    // Rows given as arrays of segments take their place in the same tree.
    await userEvent.click(button(canvasElement, 'Expand all'));
    await grid.whenIdle();
    await expect(grid.rowCount).toBe(fileRows.length);
    const source = rowsOnDisplay(grid).find((row) => row.data.name === 'ae-grid.ts');
    await expect(source.tree.level).toBe(2);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      '13 of 13 files and folders on display',
    );
  },
};

// ── Server-side rows ─────────────────────────────────────────────────────────

const SERVER_DELAY = 120;
const serverFields = ['id', 'customer', 'country', 'city', 'status', 'quantity', 'total'];
const serverColumns = orderColumns
  .filter((column) => serverFields.includes(column.id))
  .map((column) => (column.id === 'id' ? { ...column, pin: 'left' } : column));
let rowServer;
const getRowServer = () => (rowServer ??= createRowServer(createOrders(20_000, 31), serverFields));
const remoteSetting = { rowCount: 20_000, blockSize: 100 };
const failNext = new WeakSet();

const answerRows = (event) => {
  const grid = event.currentTarget;
  const request = event.detail;
  setTimeout(() => {
    if (failNext.delete(grid)) {
      grid.failRows(request.requestId, 'The demo server refused this request');
      setStatus(
        grid,
        `Rows ${integer.format(request.startRow + 1)} to ${integer.format(request.endRow)}: failed`,
      );
      return;
    }
    const page = getRowServer().page(request);
    grid.provideRows(request.requestId, page);
    setStatus(
      grid,
      `Last answer: rows ${integer.format(request.startRow + 1)} to ${integer.format(request.startRow + page.rows.length)} of ${integer.format(page.rowCount)}`,
    );
  }, SERVER_DELAY);
};
const answerFilterValues = (event) => {
  const grid = event.currentTarget;
  const request = event.detail;
  setTimeout(
    () => grid.provideFilterValues(request.requestId, getRowServer().values(request)),
    SERVER_DELAY,
  );
};

export const ServerSideRows = {
  name: 'Server-side rows',
  parameters: {
    docs: {
      description: {
        story:
          'With `remote` set the grid never holds all rows. It fires `ae-grid-rows-request` for the block it is about to show, with the sort, the filters and the quick filter, and the page answers with `provideRows(requestId, { rows, rowCount })` or `failRows(requestId, message)`. Here the "server" is a function in the story that filters, sorts and slices an array of 20,000 orders and answers after 120 ms. Rows that are loading are in place with `aria-busy`; a block that failed shows its message and a Retry button. Grouping, pivoting, tree data and aggregates are not applied with `remote`.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-input
          type="search"
          aria-label="Quick filter"
          placeholder="Quick filter, e.g. oslo"
          @ae-input-input=${(event) => (gridOf(event).quickFilter = event.detail.value)}
        ></ae-input>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).scrollToRow(12_000)}
        >
          Go to row 12,001
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).refreshRows()}>
          Reload
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            failNext.add(gridOf(event));
            gridOf(event).refreshRows();
          }}
        >
          Reload and fail
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders loaded in blocks"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        row-numbers
        .columns=${serverColumns}
        .remote=${remoteSetting}
        @ae-grid-rows-request=${answerRows}
        @ae-grid-filter-values-request=${answerFilterValues}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Waiting for the first block…</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const server = getRowServer();
    const loaded = (index) => waitFor(() => expect(grid.getRow(index)?.data).toBeTruthy());
    await grid.whenIdle();

    // The first block arrives after the server's delay.
    await loaded(0);
    await expect(grid.rowCount).toBe(20_000);
    await expect(grid.getRow(0).data.id).toBe(server.result({})[0].id);

    // A jump far down shows rows in place and loading, then the block of that place.
    await userEvent.click(button(canvasElement, 'Go to row 12,001'));
    await grid.whenIdle();
    await expect(grid.getRow(12_000).data).toBeNull();
    await expect(grid.getCellElement(12_000, 'customer').parentElement).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await loaded(12_000);
    await expect(grid.getRow(12_000).data.id).toBe(server.result({})[12_000].id);
    await expect(statusOf(canvasElement)).toHaveTextContent('of 20,000');
    // Blocks that were never shown were never asked for.
    await expect(grid.getRow(6_000).data).toBeNull();

    // Sorting is the server's: the header click travels in the next request.
    grid.scrollToRow(0);
    await showColumn(grid, 'total');
    await userEvent.click(headerCell(grid, 'total'));
    const sort = [{ column: 'total', direction: 'asc' }];
    await expect(grid.sort).toEqual(sort);
    await waitFor(() => expect(grid.getRow(0)?.data?.total).toBe(server.result({ sort })[0].total));

    // So is filtering: the quick filter narrows the result on the server.
    const input = canvasElement.querySelector('ae-input').shadowRoot.querySelector('input');
    await userEvent.type(input, 'oslo');
    const filtered = server.result({ sort, quickFilter: 'oslo' });
    await waitFor(() => expect(grid.rowCount).toBe(filtered.length));
    await loaded(0);
    await expect(grid.getRow(0).data.city).toBe('Oslo');
    input.blur();

    // A failed block says so; Enter on one of its rows asks again.
    await userEvent.click(button(canvasElement, 'Reload and fail'));
    await waitFor(() => expect(grid.getRowKind(0)).toBe('error'));
    await expect(part(grid, 'row-error')).toHaveTextContent('The demo server refused this request');
    await expect(part(grid, 'retry-button')).toBeTruthy();
    grid.focusCell(0, 'customer');
    await userEvent.keyboard('{Enter}');
    await loaded(0);
    await expect(grid.getRowKind(0)).toBe('data');
    await expect(grid.getRow(0).data.id).toBe(filtered[0].id);
  },
};

// ── Master/detail ────────────────────────────────────────────────────────────

const detailFields = {
  template: 'keyValue',
  fields: ['email', { field: 'vat', label: 'VAT number' }, 'since', 'manager'],
};
const detailGrid = { field: 'orders', columns: accountOrderColumns, rowId: 'no', maxHeight: 220 };

const describeDetail = (event) => {
  const { rowId, expanded } = event.detail;
  const grid = event.currentTarget;
  setStatus(
    grid,
    `Detail of ${rowId} ${expanded ? 'opened' : 'closed'}; open: ${grid.view.detailExpanded?.join(', ') ?? 'none'}`,
  );
};

const renderDetail = (detail, label) => html`
  <div data-grid-story style=${storyStyle}>
    <ae-grid
      aria-label=${label}
      style="height: 460px;"
      locale="en-US"
      row-id="id"
      .columns=${accountColumns}
      .data=${createAccounts()}
      .detail=${detail}
      @ae-grid-detail-toggle=${describeDetail}
    ></ae-grid>
    <p data-grid-status style=${statusStyle}>
      Press a row's toggle, or Enter on its toggle cell, to open the detail.
    </p>
  </div>
`;
const detailToggle = (grid, index) =>
  grid.getCellElement(index, 'ae-grid:detail').querySelector('[part~="detail-toggle"]');

export const DetailFields = {
  name: 'Master/detail: field list',
  parameters: {
    docs: {
      description: {
        story:
          '`detail = { template: "keyValue", fields: [...] }` gives every data row a toggle that opens a read-only list of fields under its cells. A label is the `label` given, else the header of the column with that id, and values are formatted like that column\'s cells. The open rows are kept by row id and are part of `view` (`detailExpanded`). Opening a detail does not add a row: the row gets taller.',
      },
    },
  },
  render: () => renderDetail(detailFields, 'Accounts with details'),
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const rowCount = grid.rowCount;

    // A press on the toggle opens the detail of that row.
    await expect(detailToggle(grid, 1)).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(detailToggle(grid, 1));
    await grid.whenIdle();
    await expect(grid.isDetailExpanded('acc-2')).toBe(true);
    await expect(detailToggle(grid, 1)).toHaveAttribute('aria-expanded', 'true');
    const detail = grid.getDetailElement('acc-2');
    await expect(detail).toHaveTextContent('orders@atlascycles.example');
    // The label given, the header of the column, and the column's date format.
    await expect(detail).toHaveTextContent('VAT number');
    await expect(detail).toHaveTextContent('Customer since');
    await expect(detail).toHaveTextContent('February 15, 2012');
    await expect(grid.rowCount).toBe(rowCount);
    await expect(grid.view.detailExpanded).toEqual(['acc-2']);

    // Enter on the toggle cell opens and closes from the keyboard.
    grid.focusCell(0, 'ae-grid:detail');
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.isDetailExpanded('acc-1')).toBe(true);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Detail of acc-1 opened; open: acc-2, acc-1',
    );
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.isDetailExpanded('acc-1')).toBe(false);
    await expect(grid.view.detailExpanded).toEqual(['acc-2']);
  },
};

export const DetailNestedGrid = {
  name: 'Master/detail: nested grid',
  parameters: {
    docs: {
      description: {
        story:
          '`detail = { field: "orders", columns: [...] }` shows an `<ae-grid>` of its own over an array field of the row: windowed, sortable and filterable, with its own keyboard handling. F2 on the toggle cell moves the focus into the detail, and Escape or F6 inside moves it back.',
      },
    },
  },
  render: () => renderDetail(detailGrid, 'Accounts with their orders'),
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const accounts = grid.data;
    await grid.whenIdle();

    await userEvent.click(detailToggle(grid, 0));
    await grid.whenIdle();
    const region = grid.getDetailElement('acc-1');
    const nested = region.matches('ae-grid') ? region : region.querySelector('ae-grid');
    await nested.whenIdle();
    await expect(nested.totalRowCount).toBe(accounts[0].orders.length);
    await expect(nested.getRow(0).rowId).toBe(accounts[0].orders[0].no);

    // F2 on the toggle cell enters the nested grid, which handles its own keys.
    grid.focusCell(0, 'ae-grid:detail');
    await userEvent.keyboard('{F2}');
    await waitFor(() => expect(nested.shadowRoot.contains(focusedElement())).toBe(true));
    nested.focusCell(-1, 'total');
    await userEvent.keyboard('{Enter}');
    await nested.whenIdle();
    await expect(nested.sort).toEqual([{ column: 'total', direction: 'asc' }]);
    await expect(nested.getRow(0).data.total).toBe(
      Math.min(...accounts[0].orders.map((order) => order.total)),
    );
    // The outer grid is not sorted by keys pressed inside a detail.
    await expect(grid.sort).toEqual([]);

    // Escape returns to the toggle cell of the row.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(focusedElement()).toBe(grid.getCellElement(0, 'ae-grid:detail')));
    await expect(grid.isDetailExpanded('acc-1')).toBe(true);
  },
};

// ── Pinned rows ──────────────────────────────────────────────────────────────

const pinnedData = createOrders(60, 13);
const pinnedColumns = orderColumns.filter((column) => column.id !== 'paid');
const pinnedSetting = {
  top: [1003, { customer: 'Target per order', quantity: 10, total: 1000 }],
  bottom: [
    {
      customer: 'All 60 orders',
      quantity: pinnedData.reduce((sum, row) => sum + row.quantity, 0),
      total: sumOf(pinnedData, 'total'),
    },
  ],
};

export const PinnedRows = {
  name: 'Pinned rows',
  parameters: {
    docs: {
      description: {
        story:
          "`pinnedRows = { top, bottom }` keeps rows in view above and below the scrolling rows. An entry is the id of a row of `data` (it is shown in the band and stays in its place among the rows) or a row object of its own, read with the columns' fields. Pinned rows line up with the columns and take no part in sorting, filtering, selection, ranges or exports. The arrow keys cross from the header and from the first and last row into the bands.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Orders with pinned rows"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pinnedColumns}
        .data=${pinnedData}
        .pinnedRows=${pinnedSetting}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const pinnedOrder = pinnedData.find((row) => row.id === 1003);
    const top = (index, column) => grid.getPinnedCellElement('top', index, column);

    // The row pinned by id shows its own cells; the row objects show theirs, formatted.
    await expect(top(0, 'customer')).toHaveTextContent(pinnedOrder.customer);
    await expect(top(1, 'customer')).toHaveTextContent('Target per order');
    await showColumn(grid, 'total');
    await expect(top(0, 'total')).toHaveTextContent(currency.format(pinnedOrder.total));
    await expect(grid.getPinnedCellElement('bottom', 0, 'total')).toHaveTextContent(
      currency.format(sumOf(pinnedData, 'total')),
    );
    // Only ids are view state; the row pinned by id is still among the rows.
    await expect(grid.view.pinnedRows).toEqual({ top: [1003], bottom: [] });
    await expect(grid.rowCount).toBe(60);
    await expect(grid.indexOfRow(1003)).toBe(2);

    // Sorting moves the rows, not the bands.
    await userEvent.click(headerCell(grid, 'total'));
    await grid.whenIdle();
    await expect(grid.getRow(0).data.total).toBe(Math.min(...pinnedData.map((row) => row.total)));
    await showColumn(grid, 'customer');
    await expect(top(0, 'customer')).toHaveTextContent(pinnedOrder.customer);
    await expect(top(1, 'customer')).toHaveTextContent('Target per order');

    // ArrowUp from the first row walks through the top band to the header, and back.
    grid.focusCell(0, 'customer');
    await userEvent.keyboard('{ArrowUp}');
    await expect(focusedElement()).toBe(top(1, 'customer'));
    await userEvent.keyboard('{ArrowUp}');
    await expect(focusedElement()).toBe(top(0, 'customer'));
    await userEvent.keyboard('{ArrowUp}');
    await expect(focusedElement()).toBe(headerCell(grid, 'customer'));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 0, columnId: 'customer' });
    await expect(focusedElement()).toBe(grid.getCellElement(0, 'customer'));
  },
};

// ── Column groups ────────────────────────────────────────────────────────────

const columnGroupRows = createOrders(60, 14);
const columnGroupSetting = [
  { id: 'order', header: 'Order', children: ['id', 'customer'] },
  {
    id: 'place',
    header: 'Place',
    collapsible: true,
    collapsedShows: ['country'],
    children: ['country', 'city'],
  },
  {
    id: 'facts',
    header: 'Facts',
    collapsible: true,
    collapsedShows: ['total'],
    children: [
      'status',
      'placed',
      { id: 'amounts', header: 'Amounts', children: ['quantity', 'total'] },
    ],
  },
];

const describeColumnGroups = (event) => {
  const { groupId, collapsed, collapsedColumnGroups } = event.detail;
  setStatus(
    event.currentTarget,
    `Group “${groupId}” ${collapsed ? 'collapsed' : 'expanded'}; collapsed groups: ${collapsedColumnGroups.join(', ') || 'none'}`,
  );
};

export const ColumnGroups = {
  name: 'Column groups',
  parameters: {
    docs: {
      description: {
        story:
          '`columnGroups` puts spanning header cells above the columns, nested up to five levels. A `collapsible` group can be collapsed to the columns named in `collapsedShows`; collapsing is not hiding, and the collapsed groups are part of `view` (`collapsedColumnGroups`). ArrowUp on a column header moves to the group cell above it, and Enter or Space there collapses or expands the group.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Orders with grouped headers"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pinnedColumns}
        .data=${columnGroupRows}
        .columnGroups=${columnGroupSetting}
        @ae-grid-column-group-toggle=${describeColumnGroups}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Press the arrow of “Place” or “Facts” to collapse the group.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // Two header rows above the column headers: "Facts" holds the nested group "Amounts".
    await expect(grid.shadowRoot.querySelectorAll('[part~="header-group-row"]')).toHaveLength(2);
    await expect(groupHeaderCell(grid, 'place')).toHaveAttribute('aria-colspan', '2');
    await expect(groupHeaderCell(grid, 'facts')).toHaveAttribute('aria-colspan', '4');
    await expect(groupHeaderCell(grid, 'amounts')).toHaveAttribute('aria-colspan', '2');
    await expect(groupHeaderCell(grid, 'place')).toHaveAttribute('aria-expanded', 'true');

    // A press on the arrow of a collapsible group leaves only `collapsedShows`.
    await userEvent.click(
      groupHeaderCell(grid, 'place').querySelector('[part~="header-group-toggle"]'),
    );
    await grid.whenIdle();
    await expect(grid.view.collapsedColumnGroups).toEqual(['place']);
    await expect(headerCell(grid, 'city')).toBeUndefined();
    await expect(headerCell(grid, 'country')).toBeTruthy();
    await expect(groupHeaderCell(grid, 'place')).toHaveAttribute('aria-expanded', 'false');
    // Collapsing is not hiding.
    await expect(grid.view.hidden).toEqual([]);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Group “place” collapsed; collapsed groups: place',
    );

    // Keyboard: ArrowUp from a column header reaches its groups; Enter toggles.
    grid.focusCell(-1, 'quantity');
    await userEvent.keyboard('{ArrowUp}');
    await expect(focusedElement()).toBe(groupHeaderCell(grid, 'amounts'));
    await userEvent.keyboard('{ArrowUp}');
    await expect(focusedElement()).toBe(groupHeaderCell(grid, 'facts'));
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.view.collapsedColumnGroups).toEqual(['place', 'facts']);
    await expect(headerCell(grid, 'status')).toBeUndefined();
    await expect(headerCell(grid, 'total')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.view.collapsedColumnGroups).toEqual(['place']);
    await expect(headerCell(grid, 'status')).toBeTruthy();

    // ArrowLeft moves along the header row to the neighbouring group; Enter expands it again.
    await userEvent.keyboard('{ArrowLeft}');
    await expect(focusedElement()).toBe(groupHeaderCell(grid, 'place'));
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.view.collapsedColumnGroups).toBeUndefined();
    await expect(headerCell(grid, 'city')).toBeTruthy();
    await userEvent.keyboard('{ArrowDown}');
    await expect(focusedElement().getAttribute('part')).toContain('header-cell');
  },
};

// ── Row numbers and moving rows ──────────────────────────────────────────────

const moveColumns = orderColumns.filter((column) =>
  ['id', 'customer', 'city', 'status', 'total'].includes(column.id),
);

const describeMove = (event) => {
  const { rowId, fromIndex, toIndex, source } = event.detail;
  setStatus(
    event.currentTarget,
    `Order ${rowId} moved from position ${fromIndex + 1} to ${toIndex + 1} (${source})`,
  );
};

export const RowNumbersAndMoves = {
  name: 'Row numbers and moving rows',
  parameters: {
    docs: {
      description: {
        story:
          '`row-numbers` adds a pinned column with each row\'s position in the view. `row-drag` adds a column of drag handles: drag a handle, or press Alt+ArrowUp / Alt+ArrowDown on any cell of a row. Both fire a cancelable `ae-grid-row-move`; with `edit-mode="apply"` the grid then moves the row inside `data`, otherwise the page does. Rows cannot be moved while the grid is sorted, filtered or grouped, because a row has a position of its own only in the order of `data`.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Delivery order"
        style="height: 380px;"
        locale="en-US"
        row-id="id"
        row-numbers
        row-drag
        edit-mode="apply"
        .columns=${moveColumns}
        .data=${createOrders(10, 15)}
        @ae-grid-row-move=${describeMove}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Drag a handle, or press Alt+ArrowUp / Alt+ArrowDown on a row.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const ids = () => rowsOnDisplay(grid).map((row) => row.rowId);
    const number = (index) => grid.getCellElement(index, 'ae-grid:rownum');
    const handle = (index) =>
      grid.getCellElement(index, 'ae-grid:rowdrag').querySelector('[part~="row-drag-handle"]');

    await expect(ids().slice(0, 4)).toEqual([1001, 1002, 1003, 1004]);
    await expect(number(0)).toHaveTextContent('1');
    await expect(number(9)).toHaveTextContent('10');

    // Alt+ArrowDown moves the row of the active cell one place down, in `data` too.
    grid.focusCell(1, 'customer');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await grid.whenIdle();
    await expect(ids().slice(0, 4)).toEqual([1001, 1003, 1002, 1004]);
    await expect(grid.data.slice(0, 4).map((row) => row.id)).toEqual([1001, 1003, 1002, 1004]);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Order 1002 moved from position 2 to 3 (user)',
    );
    // The active cell went with its row, and the numbers still count the view.
    await expect(grid.activeCell).toMatchObject({ rowIndex: 2, rowId: 1002 });
    await expect(number(2)).toHaveTextContent('3');
    await userEvent.keyboard('{Alt>}{ArrowUp}{ArrowUp}{/Alt}');
    await grid.whenIdle();
    await expect(ids().slice(0, 4)).toEqual([1002, 1001, 1003, 1004]);

    // While the grid is sorted a row has no position of its own: nothing moves.
    await expect(handle(0)).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(headerCell(grid, 'customer'));
    await grid.whenIdle();
    await expect(handle(0)).toHaveAttribute('aria-disabled', 'true');
    const sorted = ids();
    grid.focusCell(1, 'customer');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await grid.whenIdle();
    await expect(ids()).toEqual(sorted);
    // Two more clicks cycle the sort off again.
    await userEvent.click(headerCell(grid, 'customer'));
    await userEvent.click(headerCell(grid, 'customer'));
    await grid.whenIdle();
    await expect(grid.sort).toEqual([]);
    await expect(ids().slice(0, 4)).toEqual([1002, 1001, 1003, 1004]);
  },
};

// ── Conditional tones ────────────────────────────────────────────────────────

const tone = (grid, index, column) => grid.getCellElement(index, column).dataset.tone;

export const ConditionalTones = {
  name: 'Conditional tones',
  parameters: {
    docs: {
      description: {
        story:
          "`column.conditional` marks cells by their value, as data: each rule has a `when` (a column filter) and a `tone` (`positive`, `negative`, `warning`, `info`, `muted`), `bold`, or both, and the first rule a value satisfies applies. With `of`, the numbers of `when` count in units of another column of the same row: the Tip column below is marked when the tip is at least a fifth of the fare, and warned about when it is more than the fare. A tone is never color alone: a mark stands in front of the value and the cell is described by the tone's name. Edit a fare to see the tip's tone follow.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Trips with marked values"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${tripColumns}
        .data=${tripRows.map((row) => ({ ...row }))}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // Rules that read their own column: the first rule that matches applies.
    await expect(rowsOnDisplay(grid).map((_, index) => tone(grid, index, 'change'))).toEqual([
      undefined,
      'negative',
      'positive',
      'muted',
      'info',
      'negative',
      'positive',
      undefined,
    ]);
    await expect(grid.getCellElement(2, 'change')).toHaveAttribute('data-bold');
    await expect(grid.getCellElement(1, 'change')).not.toHaveAttribute('data-bold');
    await expect(grid.getCellElement(1, 'change').getAttribute('part')).toContain('tone-negative');
    // The tone is named for assistive technology, not only tinted.
    await expect(grid.getCellElement(1, 'change')).toHaveAttribute('aria-describedby');

    // Rules with `of` compare with the fare of the same row.
    await expect(rowsOnDisplay(grid).map((_, index) => tone(grid, index, 'tip'))).toEqual([
      'positive',
      undefined,
      'warning',
      undefined,
      'positive',
      undefined,
      'positive',
      undefined,
    ]);

    // Editing the other column repaints the tone: 6.40 is a fifth of 30, not of 64.
    grid.focusCell(3, 'fare');
    await userEvent.keyboard('30{Enter}');
    await grid.whenIdle();
    await expect(grid.getRow(3).data.fare).toBe(30);
    await waitFor(() => expect(tone(grid, 3, 'tip')).toBe('positive'));
    // Enter moved one row down; undo restores the fare and the tone.
    await userEvent.keyboard('{Control>}z{/Control}');
    await grid.whenIdle();
    await expect(grid.getRow(3).data.fare).toBe(64);
    await waitFor(() => expect(tone(grid, 3, 'tip')).toBeUndefined());
  },
};

// ── Tooltips ─────────────────────────────────────────────────────────────────

const tooltipOf = (grid) => {
  const tooltip = part(grid, 'tooltip');
  return tooltip && tooltip.getClientRects().length > 0 ? tooltip : null;
};

export const Tooltips = {
  name: 'Cell and header tooltips',
  parameters: {
    docs: {
      description: {
        story:
          'With `tooltip: true` on a column, a cell whose text is cut off shows all of it in a tooltip half a second after the pointer rests on it or the cell gets keyboard focus; Escape closes it. Cells whose text fits have no tooltip. A header whose text is cut off does the same without any setting: move to the "Change vs. last week (%)" header.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Trips with notes"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        .columns=${tripColumns}
        .data=${tripRows}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    await expect(tooltipOf(grid)).toBeNull();

    // Keyboard focus on a cell with cut-off text shows the whole text.
    grid.focusCell(2, 'note');
    await waitFor(() => expect(tooltipOf(grid)).toHaveTextContent(tripRows[2].note));
    await expect(tooltipOf(grid)).toHaveAttribute('role', 'tooltip');
    await expect(grid.getCellElement(2, 'note')).toHaveAttribute('aria-describedby');
    // Escape closes the tooltip and nothing else.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tooltipOf(grid)).toBeNull());
    await expect(grid.activeCell).toMatchObject({ rowIndex: 2, columnId: 'note' });

    // Text that fits has no tooltip.
    grid.focusCell(1, 'note');
    await pause(800);
    await expect(tooltipOf(grid)).toBeNull();

    // The pointer resting on a cell shows it too.
    await userEvent.hover(grid.getCellElement(5, 'note'));
    await waitFor(() => expect(tooltipOf(grid)).toHaveTextContent(tripRows[5].note));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tooltipOf(grid)).toBeNull());
    await userEvent.unhover(grid.getCellElement(5, 'note'));

    // A header that is cut off shows its text the same way, without a setting.
    grid.focusCell(-1, 'change');
    await waitFor(() => expect(tooltipOf(grid)).toHaveTextContent('Change vs. last week (%)'));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(tooltipOf(grid)).toBeNull());
  },
};

// ── Flex columns and size to fit ─────────────────────────────────────────────

const flexColumns = [
  { id: 'id', header: 'Trip', type: 'number', width: 80 },
  { id: 'note', header: 'Note (flex 3)', flex: 3 },
  { id: 'driver', header: 'Driver (flex 1)', flex: 1, minWidth: 120 },
];
const fitColumns = orderColumns
  .filter((column) => ['id', 'customer', 'city', 'status', 'total'].includes(column.id))
  .map((column) => (column.id === 'id' ? { ...column, pin: 'left' } : column));
const fitRows = createOrders(8, 19);
const headingStyle = 'margin: 0; font-size: 0.875rem; font-weight: 600;';

const toggleWidth = (event) => {
  const box = storyOf(event.currentTarget).querySelector('[data-grid-box]');
  box.style.width = box.style.width ? '' : '560px';
};
const headerWidths = (grid) =>
  Object.fromEntries(
    [...grid.shadowRoot.querySelectorAll('[part~="header-cell"]')].map((cell) => [
      cell.dataset.columnId,
      Math.round(cell.getBoundingClientRect().width),
    ]),
  );
const totalWidth = (grid) =>
  Object.values(headerWidths(grid)).reduce((sum, width) => sum + width, 0);

export const FlexAndFit = {
  name: 'Flex columns and size to fit',
  parameters: {
    docs: {
      description: {
        story:
          'Two ways to make columns follow the width of the grid. `flex` on a column shares out the width that the fixed-width columns leave over, in proportion and within `minWidth` and `maxWidth`, and follows the grid when it is resized. `grid.sizeColumnsToFit()` fits the unpinned columns to the viewport once and keeps them fitted until a width is set some other way; the fitted widths are ordinary widths in `view.columnWidths`.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${toggleWidth}>
          Narrow / full width
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            storyOf(event.currentTarget).querySelector('[data-fit]').sizeColumnsToFit()}
        >
          Size columns to fit
        </ae-button>
      </div>
      <div data-grid-box style="display: flex; flex-direction: column; gap: 12px; max-width: 100%;">
        <p style=${headingStyle}>Flex columns</p>
        <ae-grid
          aria-label="Trips with flexible columns"
          style="height: 200px;"
          locale="en-US"
          .columns=${flexColumns}
          .data=${tripRows.slice(0, 4)}
        ></ae-grid>
        <p style=${headingStyle}>Fixed widths, fitted on request</p>
        <ae-grid
          data-fit
          aria-label="Orders with columns fitted on request"
          style="height: 200px;"
          locale="en-US"
          .columns=${fitColumns}
          .data=${fitRows}
        ></ae-grid>
      </div>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const [flex, fit] = canvasElement.querySelectorAll('ae-grid');
    await flex.whenIdle();
    await fit.whenIdle();
    const fills = (grid) =>
      waitFor(() => expect(totalWidth(grid)).toBe(grid.scrollElement.clientWidth));

    // Flex columns share the width the fixed column leaves over, three to one.
    await fills(flex);
    const wide = headerWidths(flex);
    await expect(wide.id).toBe(80);
    await expect(Math.abs(wide.note - 3 * wide.driver)).toBeLessThanOrEqual(3);
    // A flexing column has no width of its own in the view.
    await expect(Object.keys(flex.view.columnWidths)).toEqual(['id']);

    // The fixed widths leave room; "size to fit" shares it out and keeps the pinned column.
    await expect(totalWidth(fit)).toBeLessThan(fit.scrollElement.clientWidth);
    await userEvent.click(button(canvasElement, 'Size columns to fit'));
    await fills(fit);
    await expect(headerWidths(fit).id).toBe(90);
    await expect(fit.view.columnWidths.customer).toBeGreaterThan(180);

    // Both follow the grid when its width changes.
    await userEvent.click(button(canvasElement, 'Narrow / full width'));
    await waitFor(() => expect(flex.scrollElement.clientWidth).toBeLessThan(600));
    await fills(flex);
    await fills(fit);
    const narrow = headerWidths(flex);
    await expect(narrow.note).toBeLessThan(wide.note);
    await expect(narrow.driver).toBeGreaterThanOrEqual(120);
    await userEvent.click(button(canvasElement, 'Narrow / full width'));
    await waitFor(() => expect(headerWidths(flex).note).toBe(wide.note));
    await fills(fit);
  },
};

// ── Two conditions per column, top N and bottom N ────────────────────────────

const filterRows = createOrders(200, 16);
const totalBand = {
  total: {
    kind: 'compound',
    join: 'and',
    conditions: [
      { kind: 'number', op: 'gt', value: 500 },
      { kind: 'number', op: 'lte', value: 1500 },
    ],
  },
};
const customerEither = {
  customer: {
    kind: 'compound',
    join: 'or',
    conditions: [
      { kind: 'text', op: 'startsWith', value: 'A' },
      { kind: 'text', op: 'endsWith', value: 's' },
    ],
  },
};
const topFive = { total: { kind: 'number', op: 'top', value: 5 } };
const topInNorway = {
  country: { kind: 'set', values: ['Norway'] },
  quantity: { kind: 'number', op: 'top', value: 3 },
};
const filterChoices = [
  ['Total over 500 up to 1,500', totalBand],
  ['Customer starts with A or ends with s', customerEither],
  ['Top 5 totals', topFive],
  ['Top 3 quantities in Norway', topInNorway],
  ['Clear filters', {}],
];
const describeFilter = (event) => {
  const grid = event.currentTarget;
  setStatus(
    grid,
    `${grid.filteredRowCount} of ${grid.totalRowCount} rows · filters: ${JSON.stringify(grid.filters)}`,
  );
};

export const CompoundAndTopFilters = {
  name: 'Two conditions and top N filters',
  parameters: {
    docs: {
      description: {
        story:
          'A column filter can hold two conditions joined by AND or OR: `{ kind: "compound", join, conditions: [a, b] }`. The filter row shows it as a summary button that opens the filter panel, where it is the second condition row. `{ kind: "number", op: "top", value: 5 }` keeps the rows with the five largest values (`bottom`: the smallest) among the rows that pass every other filter; rows that tie with the last value kept are kept too, so more than N rows can pass.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${filterChoices.map(
          ([label, filters]) => html`
            <ae-button
              size="sm"
              variant="secondary"
              @click=${(event) => (gridOf(event).filters = filters)}
            >
              ${label}
            </ae-button>
          `,
        )}
      </div>
      <ae-grid
        aria-label="Orders with compound and top N filters"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        filter-row
        .columns=${orderColumns}
        .data=${filterRows}
        @ae-grid-filter=${describeFilter}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>200 of 200 rows · filters: {}</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const choose = async (label) => {
      await userEvent.click(button(canvasElement, label));
      await grid.whenIdle();
      return rowsOnDisplay(grid).map((row) => row.data);
    };
    const summary = (columnId) =>
      headerCell(grid, columnId).querySelector('[part~="filter-summary"]');

    // Two conditions joined by AND.
    let shown = await choose('Total over 500 up to 1,500');
    await expect(shown).toHaveLength(
      filterRows.filter((row) => row.total > 500 && row.total <= 1500).length,
    );
    await expect(shown.every((row) => row.total > 500 && row.total <= 1500)).toBe(true);
    await expect(grid.view.filters).toEqual(totalBand);
    // The filter row names it, and its button opens the panel with both conditions.
    await showColumn(grid, 'total');
    await expect(summary('total')).toHaveTextContent('> 500 and ≤ 1500');
    await expect(summary('total')).toHaveAttribute('aria-label', 'Filter Total: > 500 and ≤ 1500');
    await userEvent.click(summary('total'));
    await waitFor(() => expect(part(grid, 'filter-panel')).toBeTruthy());
    const panel = part(grid, 'filter-panel');
    await expect([...panel.querySelectorAll('select')].map((select) => select.value)).toEqual(
      expect.arrayContaining(['gt', 'lte']),
    );
    await expect(panel.querySelector('input[type="radio"][value="and"]').checked).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'filter-panel')).toBeNull());

    // Two conditions joined by OR.
    const either = (row) => row.customer.startsWith('A') || row.customer.endsWith('s');
    shown = await choose('Customer starts with A or ends with s');
    await expect(shown).toHaveLength(filterRows.filter(either).length);
    await expect(shown.every(either)).toBe(true);

    // Top 5: the five largest totals.
    shown = await choose('Top 5 totals');
    const cut = filterRows.map((row) => row.total).toSorted((a, b) => b - a)[4];
    await expect(shown).toHaveLength(filterRows.filter((row) => row.total >= cut).length);
    await expect(shown.every((row) => row.total >= cut)).toBe(true);
    await showColumn(grid, 'total');
    await expect(summary('total')).toHaveTextContent('top 5');

    // Top 3 among the rows the other filter leaves, with ties kept.
    shown = await choose('Top 3 quantities in Norway');
    const norway = filterRows.filter((row) => row.country === 'Norway');
    const third = norway.map((row) => row.quantity).toSorted((a, b) => b - a)[2];
    await expect(shown).toHaveLength(norway.filter((row) => row.quantity >= third).length);
    await expect(shown.every((row) => row.country === 'Norway' && row.quantity >= third)).toBe(
      true,
    );

    shown = await choose('Clear filters');
    await expect(shown).toHaveLength(200);
    await expect(statusOf(canvasElement)).toHaveTextContent('200 of 200 rows · filters: {}');
  },
};

// ── Cut ──────────────────────────────────────────────────────────────────────

const cutColumns = [
  { id: 'id', header: 'Order', type: 'number', width: 90 },
  { id: 'customer', header: 'Customer', width: 180, editable: true },
  { id: 'city', header: 'City (required)', width: 150, editable: true, editor: { required: true } },
  { id: 'quantity', header: 'Qty', type: 'number', width: 90, editable: true },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    format: { kind: 'currency', currency: 'USD' },
  },
];
const cutRanges = [{ startRow: 1, endRow: 2, startColumn: 'id', endColumn: 'quantity' }];

const describeCut = (event) => {
  const { cellCount, readOnly, required } = event.detail;
  setStatus(
    event.currentTarget,
    `Cut of ${cellCount} cells: ${readOnly} cannot be edited and ${required} need a value, so they were left.`,
  );
};

/**
 * Replace `navigator.clipboard` for the length of a play and record what is written.
 * Returns the function that puts the browser's own clipboard back.
 */
function replaceClipboard(written) {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const stand = {
    async write(items) {
      written.push(items);
    },
    async writeText(text) {
      written.push(text);
    },
  };
  Object.defineProperty(Navigator.prototype, 'clipboard', {
    configurable: true,
    get: () => stand,
  });
  return () => {
    if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    else delete Navigator.prototype.clipboard;
  };
}

export const Cut = {
  parameters: {
    docs: {
      description: {
        story:
          'Ctrl/⌘+X, or `grid.cut()`, is a copy followed by a Delete of the same cells. Cells the user may not empty are left and counted: the Order column is not editable (`readOnly`) and City requires a value (`required`). With `edit-mode="apply"` the emptied cells are one undo step. Nothing is emptied when the browser refuses the clipboard, so a cut never loses values that are not on the clipboard.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).cut()}>
          Cut the selection
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            gridOf(event).undo();
            setStatus(event.currentTarget, 'Undone: the cells have their values again.');
          }}
        >
          Undo
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders to cut cells from"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${cutColumns}
        .data=${createOrders(8, 17)}
        .ranges=${cutRanges}
        @ae-grid-cut=${describeCut}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Two rows are selected, from Order to Qty. Cut them with the button or Ctrl/⌘+X.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const before = [1, 2].map((index) => ({ ...grid.getRow(index).data }));

    // The play stands in for the system clipboard, so it does not depend on the clipboard
    // permission of the browser it runs in (a test browser may refuse it, or never answer).
    const written = [];
    const restoreClipboard = replaceClipboard(written);
    try {
      let detail;
      grid.addEventListener('ae-grid-cut', (event) => (detail = event.detail), { once: true });
      await userEvent.click(button(canvasElement, 'Cut the selection'));
      await waitFor(() => expect(detail).toBeTruthy());
      await grid.whenIdle();

      // Eight cells were copied; the order numbers and the required cities are never emptied.
      await expect(detail.cellCount).toBe(8);
      await expect(detail.written).toBe(true);
      await expect(written).toHaveLength(1);
      await expect(grid.getRow(1).data.id).toBe(before[0].id);
      await expect(grid.getRow(1).data.city).toBe(before[0].city);
      await expect(grid.getRow(2).data.city).toBe(before[1].city);
      // The other four reached the clipboard and are emptied.
      await expect(detail.cleared).toBe(4);
      await expect(Boolean(grid.getRow(1).data.customer)).toBe(false);
      await expect(grid.getRow(2).data.quantity === before[1].quantity).toBe(false);

      // The cut is one undo step.
      await userEvent.click(button(canvasElement, 'Undo'));
      await grid.whenIdle();
      await expect(grid.getRow(1).data).toEqual(before[0]);
      await expect(grid.getRow(2).data).toEqual(before[1]);
      await expect(statusOf(canvasElement)).toHaveTextContent('Undone');
    } finally {
      restoreClipboard();
    }
  },
};

// ── Textarea editor ──────────────────────────────────────────────────────────

const noteColumns = [
  { id: 'id', header: 'Trip', type: 'number', width: 80 },
  { id: 'driver', header: 'Driver', width: 120 },
  {
    id: 'note',
    header: 'Note',
    flex: 1,
    minWidth: 240,
    editable: true,
    editor: { kind: 'textarea', rows: 4, maxLength: 500 },
  },
];

const describeNote = (event) => {
  const { rowId, newValue } = event.detail;
  setStatus(event.currentTarget, `Trip ${rowId}: note is now ${JSON.stringify(newValue)}`);
};

export const TextareaEditor = {
  name: 'Textarea editor',
  parameters: {
    docs: {
      description: {
        story:
          '`editor: { kind: "textarea", rows: 4 }` edits text on several lines. Enter commits and moves one row down, Shift+Enter or Alt+Enter starts a new line, and Escape discards. The editor is `rows` lines tall and as wide as the column; the cell itself shows the text on one line.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Trips with editable notes"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${noteColumns}
        .data=${tripRows.map((row) => ({ ...row }))}
        @ae-grid-cell-edit=${describeNote}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Press Enter on a note, type, use Shift+Enter for a new line, and Enter to commit.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const editor = () => part(grid, 'editor-input');

    // Enter opens a textarea with the value selected.
    grid.focusCell(1, 'note');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(editor()).toBeTruthy());
    await expect(editor().tagName).toBe('TEXTAREA');
    await expect(editor().rows).toBe(4);
    await expect(editor().value).toBe('Short hop.');

    // Shift+Enter is a new line; Enter alone commits and moves one row down.
    await userEvent.keyboard('Short hop.{Shift>}{Enter}{/Shift}Paid by card.{Enter}');
    await grid.whenIdle();
    await expect(grid.getRow(1).data.note).toBe('Short hop.\nPaid by card.');
    await expect(editor()).toBeNull();
    await expect(grid.activeCell).toMatchObject({ rowIndex: 2, columnId: 'note' });
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Trip 2: note is now "Short hop.\\nPaid by card."',
    );

    // Escape discards what was typed.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(editor()).toBeTruthy());
    await userEvent.keyboard('Not kept{Escape}');
    await grid.whenIdle();
    await expect(editor()).toBeNull();
    await expect(grid.getRow(2).data.note).toBe(tripRows[2].note);
  },
};

// ── Columns from the data ────────────────────────────────────────────────────

const plainRows = createOrders(30, 18).map(({ id, customer, placed, total, paid }) => ({
  id,
  customer,
  placed,
  total,
  paid,
}));
const describeColumnTypes = (grid) =>
  grid.columns.map((column) => `${column.header} (${column.type})`).join(', ');
const ownHeaders = {
  id: 'Order',
  customer: 'Customer',
  placed: 'Placed',
  total: 'Total',
  paid: 'Paid',
};
const ownFormats = {
  placed: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  total: { kind: 'currency', currency: 'USD' },
  paid: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
};

export const ColumnsFromData = {
  name: 'Columns from the data',
  parameters: {
    docs: {
      description: {
        story:
          'A grid that is only given `data` makes its columns itself: one per field, with the type read from the first 100 rows (number, boolean, date or text) and the field name as header. `grid.columns` returns the generated definitions as plain JSON, so they can be taken over and adjusted. Generated columns have no formats, are not editable and carry no aggregates.',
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
            grid.columns = grid.columns.map((column) => ({
              ...column,
              header: ownHeaders[column.id],
              format: ownFormats[column.id],
            }));
            setStatus(grid, `Columns assigned: ${describeColumnTypes(grid)}`);
          }}
        >
          Take the columns over and format them
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with generated columns"
        style="height: 320px;"
        locale="en-US"
        .data=${plainRows}
        @ae-grid-render=${(event) => {
          const grid = event.currentTarget;
          if (grid.columns[0]?.header === 'id') {
            setStatus(grid, `Columns generated: ${describeColumnTypes(grid)}`);
          }
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // One column per field, typed from the values.
    await expect(grid.columns.map((column) => [column.id, column.type])).toEqual([
      ['id', 'number'],
      ['customer', 'text'],
      ['placed', 'date'],
      ['total', 'number'],
      ['paid', 'boolean'],
    ]);
    await expect(
      headerCell(grid, 'placed').querySelector('[part~="header-label"]'),
    ).toHaveTextContent('placed');
    await expect(grid.getCellElement(0, 'paid')).toHaveTextContent(String(plainRows[0].paid));
    // They behave like assigned columns: a header click sorts.
    await userEvent.click(headerCell(grid, 'total'));
    await grid.whenIdle();
    await expect(grid.getRow(0).data.total).toBe(Math.min(...plainRows.map((row) => row.total)));

    // Taking them over keeps ids and types and adds headers and formats.
    await userEvent.click(button(canvasElement, 'Take the columns over and format them'));
    await grid.whenIdle();
    await expect(
      headerCell(grid, 'placed').querySelector('[part~="header-label"]'),
    ).toHaveTextContent('Placed');
    await expect(grid.getCellElement(0, 'total')).toHaveTextContent(
      currency.format(grid.getRow(0).data.total),
    );
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Columns assigned: Order (number), Customer (text), Placed (date), Total (number), Paid (boolean)',
    );
  },
};

// ── Empty values: blank or SQL ───────────────────────────────────────────────

const groupBySegment = [{ column: 'segment' }];
const groupsOf = (grid) =>
  rowsOnDisplay(grid)
    .filter((row) => row.kind === 'group')
    .map((row) => `${row.group.text}: ${row.group.count}`);

export const EmptyValues = {
  name: 'Empty values: blank or SQL',
  parameters: {
    docs: {
      description: {
        story:
          'By default an empty string is "no value", like `null`. A SQL database sees `""` as a value and skips only `NULL`. `empty-values="sql"` makes the grid agree with such a source: `""` gets its own group, `count` counts it, and it sorts as the smallest text. The Segment column below holds two empty strings and two `null`s.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${['blank', 'sql'].map(
          (mode) => html`
            <ae-button
              size="sm"
              variant="secondary"
              @click=${(event) => {
                gridOf(event).emptyValues = mode;
                setStatus(event.currentTarget, `emptyValues: "${mode}"`);
              }}
            >
              ${mode === 'blank' ? 'blank (default)' : 'sql'}
            </ae-button>
          `,
        )}
      </div>
      <ae-grid
        aria-label="Customers by segment"
        style="height: 300px;"
        locale="en-US"
        row-id="id"
        grand-total
        .columns=${segmentColumns}
        .data=${segmentRows}
        .group=${groupBySegment}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>emptyValues: "blank"</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const segmentCount = () =>
      [...part(grid, 'total-row').querySelectorAll('[part~="group-value"]')].find(
        (value) => value.dataset.columnId === 'segment',
      );

    // blank: "" and null share one group, and neither is counted.
    await expect(grid.emptyValues).toBe('blank');
    await expect(groupsOf(grid)).toEqual(['Retail: 2', 'Wholesale: 2', '(empty): 4']);
    await expect(segmentCount()).toHaveTextContent(/4$/);

    // sql: "" is a value with its own group, and count counts it.
    await userEvent.click(button(canvasElement, 'sql'));
    await grid.whenIdle();
    await expect(grid).toHaveAttribute('empty-values', 'sql');
    await expect(groupsOf(grid)).toEqual([
      '(empty text): 2',
      'Retail: 2',
      'Wholesale: 2',
      '(empty): 2',
    ]);
    await expect(segmentCount()).toHaveTextContent(/6$/);

    await userEvent.click(button(canvasElement, 'blank (default)'));
    await grid.whenIdle();
    await expect(groupsOf(grid)).toHaveLength(3);
    await expect(statusOf(canvasElement)).toHaveTextContent('emptyValues: "blank"');
  },
};

// ── Translations and right to left ───────────────────────────────────────────

const germanMessages = {
  empty: 'Keine Zeilen',
  menuSortAscending: 'Aufsteigend sortieren',
  menuSortDescending: 'Absteigend sortieren',
  menuHide: 'Spalte ausblenden',
  statusRows: 'Zeilen',
  statusFiltered: 'Gefiltert',
};
const germanHeaders = {
  id: 'Bestellung',
  customer: 'Kunde',
  country: 'Land',
  city: 'Stadt',
  status: 'Status',
  placed: 'Datum',
  quantity: 'Menge',
  total: 'Summe',
};
const germanColumns = pinnedColumns.map((column) => ({
  ...column,
  header: germanHeaders[column.id],
  width: Math.max(column.width, 120),
  format: column.id === 'total' ? { kind: 'currency', currency: 'EUR' } : column.format,
}));
const translationRows = createOrders(60, 20);

export const Translations = {
  parameters: {
    docs: {
      description: {
        story:
          'Every text the grid shows or announces comes from one table, and `grid.messages` overrides entries of it: an object of strings by message key, with `{placeholders}` and plural variants (`key#one`). The keys and their English texts are in `AeGrid.defaultMessages`. Here a few are German, with `locale="de-DE"` for numbers and dates; column headers and cell values are your data. Open a column menu, or type a quick filter that matches nothing.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle} lang="de">
      <div style=${toolbarStyle}>
        <ae-input
          type="search"
          aria-label="Schnellfilter"
          placeholder="Schnellfilter"
          @ae-input-input=${(event) => (gridOf(event).quickFilter = event.detail.value)}
        ></ae-input>
      </div>
      <ae-grid
        aria-label="Bestellungen"
        style=${gridHeight}
        locale="de-DE"
        row-id="id"
        status-bar
        .columns=${germanColumns}
        .data=${translationRows}
        .messages=${germanMessages}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const defaults = customElements.get('ae-grid').defaultMessages;
    const statusItem = (name) =>
      [...grid.shadowRoot.querySelectorAll('[part~="status-item"]')].find(
        (element) => element.dataset.item === name,
      );

    // Every override names a key of the default table, and is read back.
    await expect(Object.keys(germanMessages).every((key) => key in defaults)).toBe(true);
    await expect(defaults.empty).toBe('No rows to show');
    await expect(grid.messages).toEqual(germanMessages);
    await expect(statusItem('rows')).toHaveTextContent('Zeilen: 60');

    // The column menu shows the translated items; the others keep the default text.
    grid.focusCell(-1, 'customer');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => expect(part(grid, 'menu')).toBeTruthy());
    const items = [...part(grid, 'menu').querySelectorAll('[part~="menu-item"]')].map((element) =>
      element.textContent.trim(),
    );
    await expect(items.slice(0, 2)).toEqual(['Aufsteigend sortieren', 'Absteigend sortieren']);
    await expect(items).toContain('Spalte ausblenden');
    await expect(items).toContain(defaults.menuPinLeft);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'menu')).toBeNull());

    // A filter without matches shows the translated empty state.
    const input = canvasElement.querySelector('ae-input').shadowRoot.querySelector('input');
    await userEvent.type(input, 'zzz');
    await grid.whenIdle();
    await expect(grid.filteredRowCount).toBe(0);
    await expect(part(grid, 'empty')).toHaveTextContent('Keine Zeilen');
    await expect(statusItem('filtered')).toHaveTextContent('Gefiltert: 0');
    await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
    await grid.whenIdle();
    await expect(grid.filteredRowCount).toBe(60);
    input.blur();
  },
};

const arabicHeaders = {
  id: 'الطلب',
  customer: 'العميل',
  country: 'البلد',
  city: 'المدينة',
  quantity: 'الكمية',
  total: 'الإجمالي',
};
const arabicColumns = orderColumns
  .filter((column) => column.id in arabicHeaders)
  .map((column) => ({
    ...column,
    header: arabicHeaders[column.id],
    width: Math.max(column.width, 120),
    pin: column.id === 'id' ? 'left' : undefined,
  }));
const arabicMessages = {
  empty: 'لا توجد صفوف',
  menuPinLeft: 'تثبيت في البداية',
  menuPinRight: 'تثبيت في النهاية',
};
const rtlRows = createOrders(60, 22);

export const RightToLeft = {
  name: 'Right to left',
  parameters: {
    docs: {
      description: {
        story:
          'Set `dir="rtl"` on the grid or an ancestor. Everything is laid out with logical properties: `pin: "left"` is the inline start, which is the right edge here, and the menu items "Pin left" / "Pin right" can be renamed through `messages` (here to "pin at the start" and "pin at the end"). ArrowLeft moves to the next column and ArrowRight to the previous one, as the ARIA grid pattern prescribes; Home and End stay first and last column.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle} dir="rtl" lang="ar">
      <ae-grid
        aria-label="الطلبات"
        style=${gridHeight}
        locale="ar"
        row-id="id"
        row-numbers
        .columns=${arabicColumns}
        .data=${rtlRows}
        .messages=${arabicMessages}
      ></ae-grid>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const box = (index, column) => grid.getCellElement(index, column).getBoundingClientRect();

    await expect(getComputedStyle(grid).direction).toBe('rtl');
    // The row numbers and the pinned column are at the inline start: the right edge.
    const viewport = grid.scrollElement.getBoundingClientRect();
    await expect(Math.abs(box(0, 'ae-grid:rownum').right - viewport.right)).toBeLessThanOrEqual(2);
    await expect(box(0, 'id').right).toBeLessThanOrEqual(box(0, 'ae-grid:rownum').left + 1);
    // Columns run from right to left.
    await expect(box(0, 'customer').right).toBeLessThanOrEqual(box(0, 'id').left + 1);
    await expect(box(0, 'country').right).toBeLessThanOrEqual(box(0, 'customer').left + 1);

    // ArrowLeft goes to the next column, ArrowRight back; Home and End keep their meaning.
    grid.focusCell(0, 'id');
    await userEvent.keyboard('{ArrowLeft}');
    await expect(grid.activeCell.columnId).toBe('customer');
    await userEvent.keyboard('{ArrowLeft}');
    await expect(grid.activeCell.columnId).toBe('country');
    await userEvent.keyboard('{ArrowRight}');
    await expect(grid.activeCell.columnId).toBe('customer');
    await userEvent.keyboard('{End}');
    await expect(grid.activeCell.columnId).toBe('total');
    await userEvent.keyboard('{Home}');
    await expect(focusedElement()).toBe(grid.getCellElement(0, 'ae-grid:rownum'));

    // The renamed menu items.
    grid.focusCell(-1, 'customer');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => expect(part(grid, 'menu')).toBeTruthy());
    await expect(part(grid, 'menu')).toHaveTextContent('تثبيت في البداية');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'menu')).toBeNull());
  },
};

// ── Agent documents ──────────────────────────────────────────────────────────

const REGIONS = ['North', 'South', 'East', 'West'];
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const deals = Array.from({ length: 24 }, (_, index) => ({
  deal: 501 + index,
  region: REGIONS[index % 4],
  quarter: QUARTERS[Math.floor(index / 4) % 4],
  amount: 1000 + ((index * 37) % 11) * 250,
}));

const agentPivotDocument = {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'revenue',
    props: {
      ariaLabel: 'Revenue by region and quarter',
      locale: 'en-US',
      rowId: 'deal',
      columns: [
        { id: 'deal', header: 'Deal', type: 'number' },
        { id: 'region', header: 'Region' },
        { id: 'quarter', header: 'Quarter' },
        {
          id: 'amount',
          header: 'Amount',
          type: 'number',
          format: { kind: 'currency', currency: 'USD', maximumFractionDigits: 0 },
        },
      ],
      data: deals,
      pivot: {
        rows: [{ column: 'region' }],
        columns: [{ column: 'quarter' }],
        values: [{ column: 'amount', aggregate: 'sum' }],
        rowTotals: true,
        grandTotal: true,
      },
      sort: [{ column: 'pivot:total:amount:sum', direction: 'desc' }],
    },
    actions: { 'ae-grid-sort': 'revenue-sorted' },
  },
};

const renderDocument = (documentJson, label, hint, onAction) => {
  const surface = document.createElement('div');
  surface.dataset.agentSurface = '';
  surface.style.setProperty('--ae-grid-height', '260px');
  // The renderer assigns `data` by reference, so each render gets its own copy.
  renderAgentUi(surface, structuredClone(documentJson), {
    allowedComponents: ['ae-grid'],
    onAction: (action) => setStatus(surface, onAction(action)),
  });
  return html`
    <div data-grid-story style=${storyStyle}>
      ${surface}
      <p data-grid-status style=${statusStyle}>${hint}</p>
      <textarea
        readonly
        rows="12"
        spellcheck="false"
        aria-label=${label}
        style=${jsonStyle}
        .value=${JSON.stringify(documentJson, null, 2)}
      ></textarea>
    </div>
  `;
};

export const AgentPivotDocument = {
  name: 'Agent document: pivot',
  parameters: {
    docs: {
      description: {
        story:
          'A pivot is plain data, so a model can write one. The document below sets `pivot` and sorts by a generated column (`pivot:total:amount:sum`); `renderAgentUi()` from `@aetherui-kit/agent` validates it against the grid contract before anything is rendered. A document may not combine `pivot` with `group`, `tree` or `columnGroups`.',
      },
    },
  },
  render: () =>
    renderDocument(
      agentPivotDocument,
      'Agent UI document with a pivot (JSON)',
      'Click a header: the document maps ae-grid-sort to the action revenue-sorted.',
      (action) =>
        `Action “${action.actionId}”: sorted by ${action.detail.sort.map((item) => `${item.column} ${item.direction}`).join(', ') || 'nothing'}.`,
    ),
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const regionTotal = (region) =>
      sumOf(
        deals.filter((row) => row.region === region),
        'amount',
      );
    const ranked = REGIONS.toSorted((a, b) => regionTotal(b) - regionTotal(a));

    await expect(grid.id).toMatch(/^aeui-\d+-revenue$/);
    await expect(grid.getPivotColumns().map((column) => column.kind)).toEqual([
      'rows',
      'value',
      'value',
      'value',
      'value',
      'total',
    ]);
    // Four regions, largest revenue first, and the grand total last.
    await expect(grid.rowCount).toBe(5);
    await expect(grid.getRow(0).pivot.path).toEqual([ranked[0]]);
    await expect(grid.getRow(0).data['pivot:total:amount:sum']).toBe(regionTotal(ranked[0]));
    await expect(grid.getRow(4).data['pivot:total:amount:sum']).toBe(sumOf(deals, 'amount'));
    await expect(grid.clipboardOptions.guardFormulas).toBe(true);

    // A header click reaches the application as an action with JSON detail.
    await userEvent.click(headerCell(grid, 'pivot:rows'));
    await grid.whenIdle();
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Action “revenue-sorted”: sorted by pivot:rows asc.',
    );
    await expect(grid.getRow(0).pivot.path).toEqual(['East']);
    await expect(grid.getRow(4).rowId).toBe('total');
  },
};

const agentDetailDocument = {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'accounts',
    props: {
      ariaLabel: 'Accounts',
      locale: 'en-US',
      rowId: 'id',
      rowNumbers: true,
      columns: accountColumns,
      data: createAccounts().map(({ orders, ...account }) => account),
      detail: {
        template: 'keyValue',
        fields: ['email', { field: 'vat', label: 'VAT number' }, 'since'],
      },
      view: { detailExpanded: ['acc-1'] },
    },
    actions: { 'ae-grid-detail-toggle': 'account-detail' },
  },
};

export const AgentDetailDocument = {
  name: 'Agent document: master/detail',
  parameters: {
    docs: {
      description: {
        story:
          'A document can give every row a detail with `detail: { template: "keyValue", fields }`: a read-only list of fields, set as text. The nested grid form of `detail` is not available in a document; a host that wants one assigns `element.detail` after rendering. The open rows are in `view.detailExpanded`, and `ae-grid-detail-toggle` can be mapped to an action.',
      },
    },
  },
  render: () =>
    renderDocument(
      agentDetailDocument,
      'Agent UI document with details (JSON)',
      'Open a row: the document maps ae-grid-detail-toggle to the action account-detail.',
      (action) =>
        `Action “${action.actionId}”: ${action.detail.rowId} ${action.detail.expanded ? 'opened' : 'closed'}.`,
    ),
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // The view of the document opened the first account.
    await expect(grid.detail).toMatchObject({ template: 'keyValue' });
    await expect(grid.isDetailExpanded('acc-1')).toBe(true);
    await expect(grid.getDetailElement('acc-1')).toHaveTextContent('orders@alpinetools.example');
    await expect(grid.getDetailElement('acc-1')).toHaveTextContent('VAT number');

    // Closing it from the keyboard reaches the application as an action.
    grid.focusCell(0, 'ae-grid:detail');
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.isDetailExpanded('acc-1')).toBe(false);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Action “account-detail”: acc-1 closed.',
    );
  },
};
