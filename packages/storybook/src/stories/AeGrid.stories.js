import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import { renderAgentUi } from '@aetherui-kit/agent';
import '@aetherui-kit/grid/define';
import {
  ORDER_STATUSES,
  columnarColumns,
  createColumnarOrders,
  createOrders,
  orderColumns,
  projectColumns,
  projectTasks,
} from './grid-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: `
\`<ae-grid>\` (package \`@aetherui-kit/grid\`) is a windowed data grid for large tables. Only the visible rows and columns are in the DOM, and columns, formats, filters, sort and the whole view state are plain JSON with no callbacks.

\`\`\`js
import '@aetherui-kit/grid/define';

grid.columns = [{ id: 'id', type: 'number', pin: 'left' }, { id: 'customer' }];
grid.data = rows; // row objects, or { columns: { field: array }, rowCount }
await grid.whenIdle();
\`\`\`

The grid needs a height: give the host one, or it is \`24rem\` tall (\`--ae-grid-height\`). Give it an accessible name with \`aria-label\`.

These stories cover windowed rendering of large data, multi-column sorting, column filters and the quick filter, the column menu, filter row and column chooser, pinned columns, grouping with aggregates and a grand total, tree data, cell editing with validation and undo/redo, cell ranges with copy and CSV/XLSX export, row selection, view state as JSON, the keyboard model, theming through tokens, and a grid described as an agent JSON document.

The grid also has pivot tables, a status bar, server-side rows, master/detail, pinned rows, column groups (multi-row headers), row numbers and row moves, conditional tones, cell tooltips, flex columns, compound and top N filters, cut, a textarea editor, columns generated from the data and replaceable texts (\`messages\`), also right to left. Each has a story under **Components / Grid Features**. The tools for working in a grid are under **Components / Grid Tools**: the cell context menu, find, cell notes, the fill handle, batch editing, richer editors, cell displays, calculated columns, the advanced filter and the side bar. Pages, charts and sparklines, merged cells, PDF export and rows sent between grids are under **Components / Grid More**; a chart on a time axis, filtering the grid from a chart and sparkline points with an x under **Components / Grid Charts**; a PDF with a font of the page, tagged PDF and the limits of an export under **Components / Grid Files**; groups, a tree, a pivot and pages computed by a server under **Components / Grid Server**; and code a page registers for editors, filters, headers and other places under **Components / Grid Components**.

**Not yet supported** includes a cell that spans rows and columns at once, text shaping and bidirectional reordering in PDF files (Arabic joining, Indic and Thai clusters; other scripts need a font handed over by the page), text wrapping with automatic row heights, more than two conditions per column filter (the advanced filter takes any number), and a total row for tree data; the package README has the whole list, and a table of the features that do not work together.

For a small table with cells drawn by a function of the page and a toolbar of its own, use \`<ae-datatable>\` from \`@aetherui-kit/datatable\`.

The full reference is the [package README](${README}).
`,
      },
    },
  },
  argTypes: {
    rowHeight: {
      control: { type: 'number', min: 16, max: 400, step: 1 },
      description: 'Row height in CSS pixels (16–400). This is the density control.',
      table: { category: 'Properties', defaultValue: { summary: '32' } },
    },
    headerHeight: {
      control: { type: 'number', min: 16, max: 400, step: 1 },
      description: 'Header height in CSS pixels (16–400).',
      table: { category: 'Properties', defaultValue: { summary: '36' } },
    },
    loading: {
      control: 'boolean',
      description: 'Shows the loading state and sets `aria-busy="true"`.',
      table: { category: 'Properties', defaultValue: { summary: 'false' } },
    },
    selectionMode: {
      control: { type: 'select' },
      options: ['none', 'single', 'multiple'],
      description: 'Row selection mode.',
      table: { category: 'Properties', defaultValue: { summary: 'none' } },
    },
    checkboxSelection: {
      control: 'boolean',
      description: 'Adds a pinned checkbox column (when `selectionMode` is not `none`).',
      table: { category: 'Properties', defaultValue: { summary: 'false' } },
    },
    filterRow: {
      control: 'boolean',
      description: 'Shows a compact filter under every column header.',
      table: { category: 'Properties', defaultValue: { summary: 'false' } },
    },
    cellSelection: {
      control: { type: 'select' },
      options: ['range', 'none'],
      description: 'Whether the keyboard and the pointer select cell ranges.',
      table: { category: 'Properties', defaultValue: { summary: 'range' } },
    },
    quickFilter: {
      control: 'text',
      description:
        'Every whitespace-separated word must occur (case-insensitive) in some filterable column of the row.',
      table: { category: 'Properties', defaultValue: { summary: "''" } },
    },
    grandTotal: {
      control: 'boolean',
      description: 'Adds a last row with the aggregates of all filtered rows.',
      table: { category: 'Properties', defaultValue: { summary: 'false' } },
    },
    editMode: {
      control: { type: 'select' },
      options: ['request', 'apply'],
      description: 'Who writes a committed edit: you (`request`) or the grid (`apply`).',
      table: { category: 'Properties', defaultValue: { summary: 'request' } },
    },
  },
  args: {
    rowHeight: 32,
    headerHeight: 36,
    loading: false,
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
const setStatus = (grid, text) => {
  const status = storyOf(grid)?.querySelector('[data-grid-status]');
  if (status && status.textContent !== text) status.textContent = text;
};

const headerOf = (columns, id) => columns.find((column) => column.id === id)?.header ?? id;

/** "38 of 200 rows · sorted by Country ↑, Total ↓ · filtered on Status". */
const describeRows = (grid) => {
  const parts = [
    grid.filteredRowCount === grid.totalRowCount
      ? `${integer.format(grid.totalRowCount)} rows`
      : `${integer.format(grid.filteredRowCount)} of ${integer.format(grid.totalRowCount)} rows`,
  ];
  if (grid.sort.length > 0) {
    parts.push(
      'sorted by ' +
        grid.sort
          .map(
            (item) =>
              `${headerOf(grid.columns, item.column)} ${item.direction === 'asc' ? '↑' : '↓'}`,
          )
          .join(', '),
    );
  }
  const filtered = Object.keys(grid.filters);
  if (filtered.length > 0) {
    parts.push('filtered on ' + filtered.map((id) => headerOf(grid.columns, id)).join(', '));
  }
  if (grid.quickFilter) parts.push(`quick filter “${grid.quickFilter}”`);
  return parts.join(' · ');
};

const showRows = (event) => setStatus(event.currentTarget, describeRows(event.currentTarget));

// Helpers for the play functions. Rows and cells live in the grid's open shadow
// root, so they are reached through the grid's own methods and documented parts.
const gridIn = (canvasElement) => canvasElement.querySelector('ae-grid');
const headerCell = (grid, columnId) =>
  grid.shadowRoot.querySelector(`[part~="header-cell"][data-column-id="${columnId}"]`);
const focusedElement = () => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
};

// ── Basic ────────────────────────────────────────────────────────────────────

const basicRows = createOrders(60, 1);

export const Basic = {
  args: {
    selectionMode: 'none',
    checkboxSelection: false,
    filterRow: false,
    cellSelection: 'range',
    quickFilter: '',
  },
  parameters: {
    docs: {
      description: {
        story:
          'Columns and rows are plain data. `rowId` names the field that identifies a row; `locale` selects `Intl` formatting and text sorting.',
      },
    },
  },
  render: (args) => html`
    <ae-grid
      aria-label="Orders"
      style=${gridHeight}
      locale="en-US"
      row-id="id"
      row-height=${args.rowHeight}
      header-height=${args.headerHeight}
      selection-mode=${args.selectionMode}
      cell-selection=${args.cellSelection}
      quick-filter=${args.quickFilter}
      ?checkbox-selection=${args.checkboxSelection}
      ?filter-row=${args.filterRow}
      ?loading=${args.loading}
      .columns=${orderColumns}
      .data=${basicRows}
    ></ae-grid>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    await expect(grid).toHaveAttribute('role', 'grid');
    await expect(grid).toHaveAttribute('aria-label', 'Orders');
    // The header row counts as a row; the count covers all rows, not the rendered ones.
    await expect(grid).toHaveAttribute('aria-rowcount', '61');
    await expect(grid).toHaveAttribute('aria-colcount', String(orderColumns.length));
    await expect(grid.rowCount).toBe(60);
    await expect(grid.getRow(0).rowId).toBe(1001);
    await expect(grid.getCellElement(0, 'customer')).toHaveTextContent(basicRows[0].customer);
  },
};

// ── Large data ───────────────────────────────────────────────────────────────

const showWindow = (event) => {
  const grid = event.currentTarget;
  const { firstRow, lastRow } = event.detail;
  const shown =
    grid.filteredRowCount === grid.totalRowCount
      ? `${integer.format(grid.totalRowCount)} rows`
      : `${integer.format(grid.filteredRowCount)} of ${integer.format(grid.totalRowCount)} rows`;
  setStatus(
    grid,
    firstRow < 0
      ? `${shown} · no rows rendered`
      : `${shown} · rows ${integer.format(firstRow + 1)} to ${integer.format(lastRow + 1)} are in the DOM`,
  );
};

const renderLargeData = (rowCount) => (args) =>
  html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            gridOf(event).sort = [{ column: 'price', direction: 'desc' }];
          }}
        >
          Sort by price
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            gridOf(event).filters = { city: { kind: 'text', op: 'startsWith', value: 'b' } };
          }}
        >
          Cities starting with “b”
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            grid.scrollToRow(grid.rowCount - 1);
          }}
        >
          Go to last row
        </ae-button>
        <ae-button
          size="sm"
          variant="ghost"
          @click=${(event) => {
            const grid = gridOf(event);
            grid.sort = [];
            grid.filters = {};
            grid.scrollToRow(0);
          }}
        >
          Reset
        </ae-button>
      </div>
      <ae-grid
        aria-label=${`${integer.format(rowCount)} generated orders`}
        style=${gridHeight}
        locale="en-US"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${columnarColumns}
        .data=${createColumnarOrders(rowCount)}
        @ae-grid-render=${showWindow}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `;

const playLargeData =
  (rowCount) =>
  async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    await expect(grid.totalRowCount).toBe(rowCount);
    await expect(grid).toHaveAttribute('aria-rowcount', String(rowCount + 1));

    // Windowing: the DOM holds the visible rows plus a small overscan, whatever the row count.
    const renderedRows = () => grid.shadowRoot.querySelectorAll('[part~="row"]').length;
    await expect(renderedRows()).toBeLessThan(60);

    // The last row is reachable, and reaching it does not grow the DOM.
    grid.scrollToRow(rowCount - 1);
    await grid.whenIdle();
    await expect(grid.getCellElement(rowCount - 1, 'id')).toHaveTextContent(String(rowCount));
    await expect(renderedRows()).toBeLessThan(60);

    grid.scrollToRow(0);
    await grid.whenIdle();
    await expect(grid.getCellElement(0, 'id')).toHaveTextContent('1');
  };

export const HundredThousandRows = {
  name: '100,000 rows',
  parameters: {
    docs: {
      description: {
        story:
          'Columnar data: one array per field, number columns as typed arrays. From 50,000 rows sorting and filtering run in a Worker. The data is generated in the story from a fixed seed.',
      },
    },
  },
  render: renderLargeData(100_000),
  play: playLargeData(100_000),
};

export const OneMillionRows = {
  name: '1,000,000 rows',
  // Kept off the docs page, which renders every story at once.
  tags: ['!autodocs'],
  parameters: {
    docs: {
      description: {
        story:
          'The same columnar shape with one million rows. Number columns given as typed arrays are used as sort and filter keys without copying.',
      },
    },
  },
  render: renderLargeData(1_000_000),
  play: playLargeData(1_000_000),
};

// ── Sorting and filtering ────────────────────────────────────────────────────

const sortFilterRows = createOrders(200, 2);
const initialSort = [
  { column: 'country', direction: 'asc' },
  { column: 'total', direction: 'desc' },
];
const initialFilters = {
  status: { kind: 'set', values: ['Open', 'Shipped'] },
  total: { kind: 'number', op: 'gte', value: 250 },
};

export const SortingAndFiltering = {
  parameters: {
    docs: {
      description: {
        story:
          'Click a header to sort; Shift+click adds a further sort key. `sort`, `filters` and `quickFilter` are plain data, and a row must pass every column filter and the quick filter. Filter kinds are `text`, `number`, `date` and `set`.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-input
          type="search"
          aria-label="Quick filter"
          placeholder="Quick filter, e.g. oslo shipped"
          style="width: 280px;"
          @ae-input-input=${(event) => {
            gridOf(event).quickFilter = event.detail.value;
          }}
        ></ae-input>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            grid.sort = [];
            grid.filters = {};
          }}
        >
          Clear sort and filters
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders, sorted and filtered"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${orderColumns}
        .data=${sortFilterRows}
        .sort=${initialSort}
        .filters=${initialFilters}
        @ae-grid-render=${showRows}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // The initial sort and filters are applied.
    await expect(grid.sort).toEqual(initialSort);
    await expect(grid.filteredRowCount).toBeLessThan(grid.totalRowCount);
    await expect(['Open', 'Shipped']).toContain(grid.getRow(0).data.status);
    await expect(headerCell(grid, 'country')).toHaveAttribute('aria-sort', 'ascending');

    // Clicking a header replaces the sort: ascending first, then descending.
    await userEvent.click(headerCell(grid, 'quantity'));
    await grid.whenIdle();
    await expect(grid.sort).toEqual([{ column: 'quantity', direction: 'asc' }]);
    await expect(headerCell(grid, 'quantity')).toHaveAttribute('aria-sort', 'ascending');
    await expect(grid.getRow(0).data.quantity).toBeLessThanOrEqual(grid.getRow(1).data.quantity);

    // Enter on the focused header cycles the same column.
    grid.focusCell(-1, 'quantity');
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.sort).toEqual([{ column: 'quantity', direction: 'desc' }]);
    await expect(headerCell(grid, 'quantity')).toHaveAttribute('aria-sort', 'descending');
    await expect(grid.getRow(0).data.quantity).toBeGreaterThanOrEqual(grid.getRow(1).data.quantity);

    // Shift+Enter adds a second sort key instead of replacing the first.
    grid.focusCell(-1, 'customer');
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await grid.whenIdle();
    await expect(grid.sort).toEqual([
      { column: 'quantity', direction: 'desc' },
      { column: 'customer', direction: 'asc' },
    ]);

    // The quick filter narrows the rows further.
    const before = grid.filteredRowCount;
    const input = canvasElement.querySelector('ae-input').shadowRoot.querySelector('input');
    await userEvent.type(input, 'germany');
    await grid.whenIdle();
    await expect(grid.quickFilter).toBe('germany');
    await expect(grid.filteredRowCount).toBeLessThan(before);
    await expect(grid.getRow(0).data.country).toBe('Germany');
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      'quick filter “germany”',
    );
    // End without a text caret, so the story looks the same in every snapshot.
    input.blur();
  },
};

// ── Column tools ─────────────────────────────────────────────────────────────

const columnToolRows = createOrders(120, 3);
const columnToolColumns = orderColumns.map((column) => {
  if (column.id === 'id') return { ...column, pin: 'left' };
  if (column.id === 'total') return { ...column, pin: 'right' };
  if (column.id === 'quantity') return { ...column, hidden: true };
  return column;
});

const describeColumns = (grid) => {
  const { pinned, hidden } = grid.view;
  const names = (ids) => ids.map((id) => headerOf(grid.columns, id)).join(', ') || 'none';
  return `Pinned left: ${names(pinned.left)} · pinned right: ${names(pinned.right)} · hidden: ${names(hidden)}`;
};

export const ColumnTools = {
  args: { filterRow: true },
  parameters: {
    docs: {
      description: {
        story:
          'Every header has a menu (button, right click, or Alt+ArrowDown on a header cell) with sort, filter, pin, group, auto-size and hide. `filterRow` adds a compact filter under each header, headers can be dragged or moved with Ctrl+Shift+Arrow, and the column chooser shows and hides columns. Here Order is pinned left, Total is pinned right and Qty starts hidden.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).openColumnChooser()}
        >
          Choose columns…
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).openColumnMenu('customer')}
        >
          Open the Customer menu
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).autoSizeColumns()}
        >
          Auto-size columns
        </ae-button>
        <ae-button size="sm" variant="ghost" @click=${(event) => gridOf(event).resetColumns()}>
          Reset columns
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with column tools"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?filter-row=${args.filterRow}
        ?loading=${args.loading}
        .columns=${columnToolColumns}
        .data=${columnToolRows}
        @ae-grid-render=${(event) =>
          setStatus(event.currentTarget, describeColumns(event.currentTarget))}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const popup = (part) => grid.shadowRoot.querySelector(`[part~="${part}"]`);

    await expect(grid.view.pinned).toEqual({ left: ['id'], right: ['total'] });
    await expect(grid.view.hidden).toEqual(['quantity']);
    await expect(headerCell(grid, 'quantity')).toBeNull();

    // The column menu follows the ARIA menu pattern and returns focus to its header.
    grid.focusCell(-1, 'customer');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => expect(popup('menu')).not.toBeNull());
    await expect(grid.shadowRoot.querySelector('[role="menu"]')).not.toBeNull();
    await expect(focusedElement()).toHaveAttribute('role', expect.stringMatching(/^menuitem/));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(popup('menu')).toBeNull());
    await expect(focusedElement()).toBe(headerCell(grid, 'customer'));

    // The column chooser lists every column, hidden ones included.
    grid.openColumnChooser();
    await waitFor(() => expect(popup('chooser-popup')).not.toBeNull());
    await expect(popup('chooser-popup').querySelector('[role="listbox"]')).not.toBeNull();
    grid.closePopups();
    await waitFor(() => expect(popup('chooser-popup')).toBeNull());

    // Showing a column through the public method updates the view.
    grid.setColumnVisible('quantity', true);
    await grid.whenIdle();
    await expect(grid.view.hidden).toEqual([]);
    await expect(headerCell(grid, 'quantity')).not.toBeNull();
    grid.setColumnVisible('quantity', false);
    await grid.whenIdle();

    // F2 on a header moves into its filter-row control; Enter applies at once.
    grid.focusCell(-1, 'city');
    await userEvent.keyboard('{F2}');
    await expect(focusedElement()).toHaveAttribute('part', expect.stringContaining('filter-input'));
    await userEvent.keyboard('ber{Enter}');
    await grid.whenIdle();
    await expect(grid.filters).toEqual({ city: { kind: 'text', op: 'contains', value: 'ber' } });
    await expect(headerCell(grid, 'city')).toHaveAttribute('data-filtered');
    await userEvent.keyboard('{Escape}');
    await expect(focusedElement()).toBe(headerCell(grid, 'city'));
  },
};

// ── Grouping and aggregates ──────────────────────────────────────────────────

const groupingRows = createOrders(400, 4);
const groupingColumns = [
  { id: 'country', header: 'Country', width: 150 },
  { id: 'city', header: 'City', width: 140 },
  { id: 'customer', header: 'Customers', width: 160, aggregate: 'countDistinct' },
  {
    id: 'placed',
    header: 'Latest order',
    type: 'date',
    width: 140,
    aggregate: 'max',
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  { id: 'quantity', header: 'Qty', type: 'number', width: 90, aggregate: 'sum' },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 140,
    aggregate: 'sum',
    format: { kind: 'currency', currency: 'USD' },
  },
];
const groupByCountryAndCity = [{ column: 'country' }, { column: 'city' }];
const groupByTotal = [
  { column: 'country', orderBy: 'aggregate', orderColumn: 'total', direction: 'desc' },
  { column: 'city', orderBy: 'aggregate', orderColumn: 'total', direction: 'desc' },
];

const describeGroups = (grid) => {
  const last = grid.rowCount - 1;
  const total = grid.getRowKind(last) === 'total' ? grid.getRow(last) : null;
  return (
    `${integer.format(grid.rowCount)} rows on display for ${integer.format(grid.filteredRowCount)} orders` +
    (total ? ` · grand total ${currency.format(total.aggregates.total)}` : '')
  );
};

export const GroupingAndAggregates = {
  args: { grandTotal: true },
  parameters: {
    docs: {
      description: {
        story:
          '`group` lists the group levels, outermost first. A column with `aggregate` shows one value per group under its header, and `grandTotal` adds a last row over all filtered rows. Groups start collapsed; ArrowRight and ArrowLeft, Enter, Space or the chevron open and close them.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).expandAll()}>
          Expand all
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).collapseAll()}>
          Collapse all
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            gridOf(event).group = groupByTotal;
          }}
        >
          Largest total first
        </ae-button>
        <ae-button
          size="sm"
          variant="ghost"
          @click=${(event) => {
            gridOf(event).group = groupByCountryAndCity;
          }}
        >
          Order groups by name
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders grouped by country and city"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?grand-total=${args.grandTotal}
        ?loading=${args.loading}
        .columns=${groupingColumns}
        .data=${groupingRows}
        .group=${groupByCountryAndCity}
        @ae-grid-render=${(event) =>
          setStatus(event.currentTarget, describeGroups(event.currentTarget))}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const rowElement = (index) =>
      grid.shadowRoot.querySelector(`[part~="row"][aria-rowindex="${index + 2}"]`);

    // Grouped rows are a tree grid; groups start collapsed and the total row is last.
    await expect(grid).toHaveAttribute('role', 'treegrid');
    await expect(grid.getRowKind(0)).toBe('group');
    await expect(grid.getRowKind(grid.rowCount - 1)).toBe('total');
    const collapsedCount = grid.rowCount;
    const first = grid.getRow(0).group;
    await expect(first).toMatchObject({ column: 'country', level: 0, expanded: false });
    await expect(rowElement(0)).toHaveAttribute('aria-expanded', 'false');

    // The sum of the group totals is the grand total.
    let sum = 0;
    for (let index = 0; index < grid.rowCount - 1; index++) {
      sum += grid.getRow(index).group.aggregates.total;
    }
    await expect(grid.getRow(grid.rowCount - 1).aggregates.total).toBeCloseTo(sum, 2);

    // Enter on a group row opens it, ArrowLeft closes it, ArrowRight opens it again.
    grid.focusCell(0, 'country');
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    await expect(grid.getRow(0).group.expanded).toBe(true);
    await expect(rowElement(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(grid.rowCount).toBe(collapsedCount + first.childCount);
    await expect(grid.getRow(1).group).toMatchObject({ column: 'city', level: 1 });

    await userEvent.keyboard('{ArrowLeft}');
    await grid.whenIdle();
    await expect(grid.getRow(0).group.expanded).toBe(false);
    await expect(grid.rowCount).toBe(collapsedCount);

    await userEvent.keyboard('{ArrowRight}');
    await grid.whenIdle();
    await expect(grid.getRow(0).group.expanded).toBe(true);
    await expect(grid.view.expansion).toEqual({ default: 'collapsed', toggled: [[first.key]] });
  },
};

// ── Tree data ────────────────────────────────────────────────────────────────

const treeRows = projectTasks.map((row) => ({ ...row }));
const treeSetting = { parentField: 'parentId' };
const treeView = { expansion: { default: 'collapsed', toggled: [['web'], ['web-design']] } };

export const TreeData = {
  parameters: {
    docs: {
      description: {
        story:
          'Each row names its parent row: `tree = { parentField: "parentId" }` with `rowId = "id"`. The first visible column shows the hierarchy. Sorting orders siblings, and a filter keeps every matching row together with its ancestors.',
      },
    },
  },
  render: (args) => html`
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
        aria-label="Project plan"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${projectColumns}
        .data=${treeRows}
        .tree=${treeSetting}
        .view=${treeView}
        @ae-grid-render=${(event) =>
          setStatus(
            event.currentTarget,
            `${event.currentTarget.rowCount} of ${event.currentTarget.totalRowCount} tasks on display`,
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    await expect(grid).toHaveAttribute('role', 'treegrid');
    // Two roots, the four children of "Website relaunch" and the three of "Design".
    await expect(grid.rowCount).toBe(9);
    await expect(grid.getRow(0)).toMatchObject({
      rowId: 'web',
      tree: { level: 0, childCount: 4, expanded: true, parentId: null },
    });

    // ArrowRight on the tree cell of a closed row opens it; ArrowLeft closes it.
    const research = grid.indexOfRow('web-research');
    grid.focusCell(research, 'task');
    await userEvent.keyboard('{ArrowRight}');
    await grid.whenIdle();
    await expect(grid.getRow(research).tree.expanded).toBe(true);
    await expect(grid.getRow(research + 1).tree).toMatchObject({
      level: 2,
      parentId: 'web-research',
    });
    await expect(grid.rowCount).toBe(11);

    await userEvent.keyboard('{ArrowLeft}');
    await grid.whenIdle();
    await expect(grid.getRow(research).tree.expanded).toBe(false);
    await expect(grid.rowCount).toBe(9);
  },
};

// ── Editing ──────────────────────────────────────────────────────────────────

const editingRows = createOrders(60, 5);
const editingColumns = [
  { id: 'id', header: 'Order', type: 'number', width: 90 },
  {
    id: 'customer',
    header: 'Customer',
    width: 180,
    editable: true,
    editor: { required: true, maxLength: 80 },
  },
  {
    id: 'status',
    header: 'Status',
    width: 130,
    editable: true,
    editor: {
      kind: 'select',
      required: true,
      options: ORDER_STATUSES.map((value) => ({ value })),
    },
  },
  {
    id: 'placed',
    header: 'Placed',
    type: 'date',
    width: 140,
    editable: true,
    editor: { max: '2030-12-31' },
    format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
  },
  {
    id: 'quantity',
    header: 'Qty',
    type: 'number',
    width: 80,
    editable: true,
    editor: { required: true, min: 1, max: 999, step: 1 },
  },
  {
    id: 'total',
    header: 'Total',
    type: 'number',
    width: 120,
    editable: true,
    editor: { min: 0, step: 0.01 },
    format: { kind: 'currency', currency: 'USD' },
  },
  { id: 'paid', header: 'Paid', type: 'boolean', width: 90, editable: true },
  {
    id: 'locked',
    header: 'Locked',
    type: 'boolean',
    width: 100,
    format: { kind: 'boolean', trueText: 'Locked', falseText: '' },
  },
];

const describeEdit = (event) => {
  const { rowId, columnId, oldValue, newValue, source } = event.detail;
  const mode = event.currentTarget.editMode;
  setStatus(
    event.currentTarget,
    `Order ${rowId}, ${headerOf(editingColumns, columnId)}: ${JSON.stringify(oldValue)} → ${JSON.stringify(newValue)} (${source}` +
      (mode === 'apply' ? ', written by the grid)' : ', not written: editMode is "request")'),
  );
};

export const Editing = {
  args: { editMode: 'apply' },
  parameters: {
    docs: {
      description: {
        story:
          'Editors and their rules are column JSON: `editable: true` plus an `editor` with `required`, `min`, `max`, `step`, `maxLength`, `pattern` or select `options`. Enter, F2, typing or a double click opens the editor; Enter or Tab commits; Escape discards. With `editMode="apply"` the grid writes committed edits into `data` and Ctrl/⌘+Z undoes them; with `"request"` it only fires `ae-grid-cell-edit`. Rows where `locked` is true are read-only through `readOnlyField`.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).undo()}>
          Undo
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).redo()}>
          Redo
        </ae-button>
      </div>
      <ae-grid
        aria-label="Editable orders"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        read-only-field="locked"
        edit-mode=${args.editMode}
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${editingColumns}
        .data=${editingRows}
        @ae-grid-cell-edit=${describeEdit}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Press Enter or F2 on a cell, or double-click it, to edit.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const editor = () => grid.shadowRoot.querySelector('[part~="editor-input"]');
    const original = grid.getRow(0).data.total;

    // Editable cells carry no aria-readonly; cells of other columns and of locked rows do.
    await expect(grid.getCellElement(0, 'total')).not.toHaveAttribute('aria-readonly');
    await expect(grid.getCellElement(0, 'id')).toHaveAttribute('aria-readonly', 'true');
    await expect(grid.getRow(4).data.locked).toBe(true);
    await expect(grid.getCellElement(4, 'total')).toHaveAttribute('aria-readonly', 'true');

    // Enter opens the editor with the value selected, so typing replaces it.
    grid.focusCell(0, 'total');
    await userEvent.keyboard('{Enter}');
    await expect(editor()).not.toBeNull();
    await expect(focusedElement()).toBe(editor());

    // A value that breaks a rule is not committed: the editor stays open and says why.
    await userEvent.keyboard('-5{Enter}');
    await expect(editor()).toHaveAttribute('aria-invalid', 'true');
    await expect(grid.shadowRoot.querySelector('[part~="editor-message"]')).toBeVisible();
    await expect(grid.getRow(0).data.total).toBe(original);

    // A valid value is written into the data, and Enter moves one row down.
    await userEvent.keyboard('{Control>}a{/Control}250.5{Enter}');
    await grid.whenIdle();
    await expect(editor()).toBeNull();
    await expect(grid.getRow(0).data.total).toBe(250.5);
    await expect(grid.getCellElement(0, 'total')).toHaveTextContent('$250.50');
    await expect(grid.activeCell).toMatchObject({ rowIndex: 1, columnId: 'total' });
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      'written by the grid',
    );

    // Escape discards a change.
    await userEvent.keyboard('{F2}');
    await userEvent.keyboard('1{Escape}');
    await expect(editor()).toBeNull();

    // Ctrl+Z on a cell undoes the write; redo repeats it.
    await userEvent.keyboard('{Control>}z{/Control}');
    await grid.whenIdle();
    await expect(grid.getRow(0).data.total).toBe(original);
    await expect(grid.redo()).toBe(true);
    await grid.whenIdle();
    await expect(grid.getRow(0).data.total).toBe(250.5);
    await expect(grid.undo()).toBe(true);
    await grid.whenIdle();
    await expect(grid.getRow(0).data.total).toBe(original);

    // A locked row does not open an editor.
    await expect(grid.startEditing(4, 'total')).toBe(false);
  },
};

// ── Ranges, clipboard and export ─────────────────────────────────────────────

const rangeRows = createOrders(80, 6);
const initialRanges = [{ startRow: 1, endRow: 4, startColumn: 'customer', endColumn: 'status' }];
const kilobytes = (size) => `${(size / 1024).toFixed(1)} kB`;

export const RangesCopyAndExport = {
  name: 'Ranges, copy and export',
  parameters: {
    docs: {
      description: {
        story:
          'Drag, or hold Shift with the arrow keys, to select a rectangle of cells; Ctrl/⌘+C copies it as tab-separated text. `copy()` needs a user gesture and resolves with `written: false` and the complete text when the browser refuses the clipboard. `exportCsv()` and `exportXlsx()` write the current view, or the selected ranges with `scope: "range"`.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${async (event) => {
            const grid = gridOf(event);
            const { written, cellCount, text } = await grid.copy({ headers: true });
            storyOf(grid).querySelector('textarea').value = text;
            setStatus(
              grid,
              written
                ? `Copied ${integer.format(cellCount)} cells with headers.`
                : `The browser refused the clipboard; the text of ${integer.format(cellCount)} cells is shown below.`,
            );
          }}
        >
          Copy selection
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).exportCsv({ downloadFileName: 'orders.csv' })}
        >
          Export CSV
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            gridOf(event).exportXlsx({ sheetName: 'Orders', downloadFileName: 'orders.xlsx' })}
        >
          Export XLSX
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            gridOf(event).exportCsv({ scope: 'range', downloadFileName: 'selection.csv' })}
        >
          Export selection as CSV
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a selected cell range"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${orderColumns}
        .data=${rangeRows}
        .ranges=${initialRanges}
        @ae-grid-range-change=${(event) =>
          setStatus(
            event.currentTarget,
            event.detail.cellCount === 0
              ? 'No cells selected.'
              : `${integer.format(event.detail.cellCount)} cells selected in ${event.detail.ranges.length} range(s).`,
          )}
        @ae-grid-export=${(event) =>
          setStatus(
            event.currentTarget,
            `Exported ${event.detail.format.toUpperCase()}: ${integer.format(event.detail.rowCount)} rows × ${event.detail.columnCount} columns, ${kilobytes(event.detail.size)}.`,
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
      <textarea
        readonly
        rows="5"
        aria-label="Text of the last copy"
        placeholder="The text of the last copy appears here."
        style=${jsonStyle}
      ></textarea>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // Reading ranges gives complete, ordered rectangles.
    await expect(grid.ranges).toEqual(initialRanges);
    await expect(grid).toHaveAttribute('aria-multiselectable', 'true');
    await expect(grid.getCellElement(1, 'customer')).toHaveAttribute('aria-selected', 'true');
    await expect(grid.getCellElement(0, 'customer')).toHaveAttribute('aria-selected', 'false');
    await expect(grid.shadowRoot.querySelectorAll('[part~="range"]')).toHaveLength(1);

    // Escape clears the ranges; Shift+Arrow then grows a new one from the active
    // cell, which keeps focus.
    grid.focusCell(1, 'customer');
    await userEvent.keyboard('{Escape}');
    await expect(grid.ranges).toEqual([]);
    await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{ArrowRight}{/Shift}');
    await expect(grid.ranges).toEqual([
      { startRow: 1, endRow: 3, startColumn: 'customer', endColumn: 'country' },
    ]);
    await expect(grid.activeCell).toMatchObject({ rowIndex: 1, columnId: 'customer' });
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      '6 cells selected',
    );

    // Exporting the selection gives a CSV with a header row and one record per row.
    const csv = await (await grid.exportCsv({ scope: 'range' })).text();
    const records = csv.trimEnd().split('\r\n');
    await expect(records[0]).toBe('Customer,Country');
    await expect(records).toHaveLength(4);
    await expect(records[1]).toBe(`${rangeRows[1].customer},${rangeRows[1].country}`);

    // The whole view as XLSX is a ZIP container.
    const xlsx = await grid.exportXlsx({ sheetName: 'Orders' });
    const signature = new Uint8Array(await xlsx.slice(0, 2).arrayBuffer());
    await expect(Array.from(signature)).toEqual([0x50, 0x4b]);
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      'Exported XLSX: 80 rows × 9 columns',
    );

    // Restore the documented starting selection.
    grid.ranges = initialRanges;
    await grid.whenIdle();
  },
};

// ── Row selection ────────────────────────────────────────────────────────────

const selectionRows = createOrders(60, 7);
const initialSelection = [1002, 1004];

const describeSelection = (grid) =>
  `${grid.selectedCount} of ${grid.totalRowCount} rows selected` +
  (grid.selectedCount > 0 && grid.selectedCount <= 8 ? `: ${grid.selectedRowIds.join(', ')}` : '');

export const RowSelection = {
  args: { selectionMode: 'multiple', checkboxSelection: true },
  parameters: {
    docs: {
      description: {
        story:
          '`selectionMode` is `single` or `multiple`; `checkboxSelection` adds a pinned checkbox column. Space toggles the focused row, Shift+Space selects a range and Ctrl/⌘+A selects all rows. The selection belongs to rows, so it survives sorting and filtering.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).selectAll()}>
          Select all
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).clearSelection()}
        >
          Clear selection
        </ae-button>
      </div>
      <ae-grid
        aria-label="Selectable orders"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        selection-mode=${args.selectionMode}
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?checkbox-selection=${args.checkboxSelection}
        ?loading=${args.loading}
        .columns=${orderColumns}
        .data=${selectionRows}
        .selectedRowIds=${initialSelection}
        @ae-grid-select=${(event) =>
          setStatus(event.currentTarget, describeSelection(event.currentTarget))}
        @ae-grid-render=${(event) =>
          setStatus(event.currentTarget, describeSelection(event.currentTarget))}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}></p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const rowElement = (index) =>
      grid.shadowRoot.querySelector(`[part~="row"][aria-rowindex="${index + 2}"]`);

    await expect(grid).toHaveAttribute('aria-multiselectable', 'true');
    await expect(grid.selectedRowIds).toEqual(initialSelection);
    await expect(rowElement(1)).toHaveAttribute('aria-selected', 'true');

    // Space toggles the row of the focused cell.
    grid.focusCell(5, 'customer');
    await userEvent.keyboard(' ');
    await expect(grid.selectedRowIds).toEqual([1002, 1004, 1006]);
    await expect(rowElement(5)).toHaveAttribute('aria-selected', 'true');

    // The selection follows the rows through a sort.
    grid.sort = [{ column: 'id', direction: 'desc' }];
    await grid.whenIdle();
    await expect(grid.selectedRowIds).toEqual([1002, 1004, 1006]);
    await expect(rowElement(grid.indexOfRow(1006))).toHaveAttribute('aria-selected', 'true');
    grid.sort = [];
    await grid.whenIdle();

    await userEvent.keyboard(' ');
    await expect(grid.selectedRowIds).toEqual(initialSelection);
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      '2 of 60 rows selected: 1002, 1004',
    );
  },
};

// ── View state ───────────────────────────────────────────────────────────────

const viewRows = createOrders(120, 8);
const startingView = {
  sort: [{ column: 'total', direction: 'desc' }],
  filters: { paid: { kind: 'set', values: [true] } },
  pinned: { left: ['id'], right: [] },
  hidden: ['quantity'],
};

export const ViewState = {
  parameters: {
    docs: {
      description: {
        story:
          '`grid.view` is the complete view as JSON: sort, filters, quick filter, column order, widths, pins and hidden columns (and grouping while rows are grouped). Save it with `JSON.stringify(grid.view)` and restore it by assigning the parsed value. Change the view through the headers, save it, change it again, and restore.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            storyOf(grid).querySelector('textarea').value = JSON.stringify(grid.view, null, 2);
            setStatus(grid, 'View saved as JSON below.');
          }}
        >
          Save view
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            const text = storyOf(grid).querySelector('textarea').value;
            try {
              grid.view = JSON.parse(text);
              setStatus(grid, 'View restored from the JSON below.');
            } catch {
              setStatus(grid, 'The text below is not JSON. Save a view first.');
            }
          }}
        >
          Restore view
        </ae-button>
        <ae-button
          size="sm"
          variant="ghost"
          @click=${(event) => {
            const grid = gridOf(event);
            grid.view = {};
            setStatus(grid, 'View reset to the column definitions.');
          }}
        >
          Reset view
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a saved view"
        style="height: 300px;"
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${orderColumns}
        .data=${viewRows}
        .view=${startingView}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Sorted by Total, filtered to paid orders, Order pinned, Qty hidden.
      </p>
      <textarea
        rows="10"
        spellcheck="false"
        aria-label="Saved view (JSON)"
        placeholder="Save the view to see its JSON here. You can edit it before restoring."
        style=${jsonStyle}
      ></textarea>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const button = (label) =>
      Array.from(canvasElement.querySelectorAll('ae-button')).find(
        (candidate) => candidate.textContent.trim() === label,
      );
    const textarea = canvasElement.querySelector('textarea');

    // The assigned view is completed with the column order and widths.
    await expect(grid.view).toMatchObject(startingView);
    await expect(grid.view.columnOrder).toEqual(orderColumns.map((column) => column.id));
    await expect(grid.getRow(0).data.paid).toBe(true);

    // Save, change everything, restore: the view reads back equal.
    await userEvent.click(button('Save view'));
    const saved = JSON.parse(textarea.value);
    await expect(saved).toEqual(grid.view);

    await userEvent.click(button('Reset view'));
    await grid.whenIdle();
    await expect(grid.view.sort).toEqual([]);
    await expect(grid.view.hidden).toEqual([]);
    await expect(grid.filteredRowCount).toBe(grid.totalRowCount);

    await userEvent.click(button('Restore view'));
    await grid.whenIdle();
    await expect(grid.view).toEqual(saved);
    await expect(grid.filteredRowCount).toBeLessThan(grid.totalRowCount);
  },
};

// ── Keyboard and ARIA ────────────────────────────────────────────────────────

const keyboardRows = createOrders(60, 9);

export const KeyboardAndAria = {
  name: 'Keyboard and ARIA',
  parameters: {
    docs: {
      description: {
        story:
          'The grid is one tab stop: the active cell has `tabindex="0"` and DOM focus is on the cell itself. Arrow keys, Home/End, Ctrl+Home/End and PageUp/PageDown move the active cell, including into the header row. The host carries `role="grid"`, `aria-rowcount` and `aria-colcount`; rows and cells carry `aria-rowindex` and `aria-colindex`.',
      },
    },
  },
  render: (args) => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" data-testid="before">Before the grid</ae-button>
      </div>
      <ae-grid
        aria-label="Orders, keyboard navigation"
        style="height: 320px;"
        locale="en-US"
        row-id="id"
        row-height=${args.rowHeight}
        header-height=${args.headerHeight}
        ?loading=${args.loading}
        .columns=${orderColumns}
        .data=${keyboardRows}
        @ae-grid-cell-focus=${(event) => {
          const { rowIndex, columnId, columnIndex } = event.detail;
          setStatus(
            event.currentTarget,
            rowIndex < 0
              ? `Active cell: header “${headerOf(orderColumns, columnId)}”, column ${columnIndex}`
              : `Active cell: row ${rowIndex + 1}, column ${columnIndex} (${headerOf(orderColumns, columnId)})`,
          );
        }}
      ></ae-grid>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" data-testid="after">After the grid</ae-button>
      </div>
      <p data-grid-status style=${statusStyle}>Tab into the grid, then use the arrow keys.</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const lastColumn = orderColumns.at(-1).id;
    const active = () => grid.activeCell;

    // One tab stop: exactly one cell is tabbable, and focusing the grid lands on it.
    // (Tabbing in and out with a real keyboard is covered by tests/e2e/grid.spec.ts.)
    await expect(grid.shadowRoot.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    grid.focus();
    await expect(focusedElement()).toHaveAttribute('tabindex', '0');
    await expect(focusedElement()).toBe(headerCell(grid, 'id'));
    await expect(focusedElement()).toHaveAttribute('role', 'columnheader');

    // ArrowDown from a header enters the first row.
    await userEvent.keyboard('{ArrowDown}');
    await expect(focusedElement()).toHaveAttribute('role', 'gridcell');
    await expect(focusedElement()).toBe(grid.getCellElement(0, 'id'));
    await expect(active()).toMatchObject({ rowIndex: 0, columnId: 'id' });

    // Arrow keys move one cell; the focused element is always the active cell.
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}');
    await expect(active()).toMatchObject({ rowIndex: 2, rowId: 1003, columnId: 'customer' });
    await expect(focusedElement()).toBe(grid.getCellElement(2, 'customer'));
    await expect(focusedElement()).toHaveAttribute('aria-colindex', '2');
    await expect(focusedElement().closest('[part~="row"]')).toHaveAttribute('aria-rowindex', '4');
    await expect(grid.shadowRoot.querySelectorAll('[tabindex="0"]')).toHaveLength(1);

    // Home and End stay in the row; Ctrl+End and Ctrl+Home go to the corners.
    await userEvent.keyboard('{End}');
    await expect(active()).toMatchObject({ rowIndex: 2, columnId: lastColumn });
    await userEvent.keyboard('{Home}');
    await expect(active()).toMatchObject({ rowIndex: 2, columnId: 'id' });
    await userEvent.keyboard('{Control>}{End}{/Control}');
    await grid.whenIdle();
    await expect(active()).toMatchObject({ rowIndex: 59, columnId: lastColumn });
    await expect(focusedElement()).toBe(grid.getCellElement(59, lastColumn));
    await userEvent.keyboard('{Control>}{Home}{/Control}');
    await grid.whenIdle();
    await expect(active()).toMatchObject({ rowIndex: 0, columnId: 'id' });

    // ArrowUp from the first row enters the header row; ArrowDown leaves it.
    await userEvent.keyboard('{ArrowUp}');
    await expect(active()).toMatchObject({ rowIndex: -1, columnId: 'id' });
    await expect(focusedElement()).toHaveAttribute('role', 'columnheader');
    await userEvent.keyboard('{ArrowDown}');
    await expect(active()).toMatchObject({ rowIndex: 0, columnId: 'id' });

    // PageDown moves by one page of rows and keeps the column.
    await userEvent.keyboard('{PageDown}');
    await grid.whenIdle();
    await expect(active().rowIndex).toBeGreaterThan(1);
    await expect(active().columnId).toBe('id');
    await expect(focusedElement()).toBe(grid.getCellElement(active().rowIndex, 'id'));
    await userEvent.keyboard('{Control>}{Home}{/Control}');
    await grid.whenIdle();
    await expect(active()).toMatchObject({ rowIndex: 0, columnId: 'id' });
  },
};

// ── Dark theme ───────────────────────────────────────────────────────────────

const darkRows = createOrders(60, 10);
const darkColumns = orderColumns.map((column) =>
  column.id === 'id' ? { ...column, pin: 'left' } : column,
);
const darkSort = [{ column: 'total', direction: 'desc' }];
const darkRanges = [{ startRow: 2, endRow: 5, startColumn: 'customer', endColumn: 'city' }];
const darkSelection = [1011, 1013];

export const DarkTheme = {
  // The preview applies one theme to the whole document, so this story is kept
  // off the docs page, where it would restyle its neighbours.
  tags: ['!autodocs'],
  globals: { theme: 'dark' },
  args: { selectionMode: 'multiple', checkboxSelection: true },
  parameters: {
    docs: {
      description: {
        story:
          'Colors fall back to the shared `@aetherui-kit/tokens` variables and then to system colors, so the grid follows the light and dark themes when they are loaded. Every color is also a `--ae-grid-*` custom property.',
      },
    },
  },
  render: (args) => html`
    <ae-grid
      aria-label="Orders in the dark theme"
      style=${gridHeight}
      locale="en-US"
      row-id="id"
      selection-mode=${args.selectionMode}
      row-height=${args.rowHeight}
      header-height=${args.headerHeight}
      ?checkbox-selection=${args.checkboxSelection}
      ?loading=${args.loading}
      .columns=${darkColumns}
      .data=${darkRows}
      .sort=${darkSort}
      .ranges=${darkRanges}
      .selectedRowIds=${darkSelection}
    ></ae-grid>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    // The dark tokens: --ae-bg-primary and --ae-text-primary.
    await expect(getComputedStyle(grid).backgroundColor).toBe('rgb(17, 24, 39)');
    await expect(getComputedStyle(grid).color).toBe('rgb(249, 250, 251)');
  },
};

// ── Agent document ───────────────────────────────────────────────────────────

const agentDocument = {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'sales',
    props: {
      ariaLabel: 'Sales by region',
      locale: 'en-US',
      rowId: 'order',
      selectionMode: 'single',
      columns: [
        { id: 'order', header: 'Order', type: 'number', width: 90 },
        { id: 'region', header: 'Region', width: 120 },
        { id: 'rep', header: 'Sales rep', width: 150 },
        {
          id: 'closed',
          header: 'Closed',
          type: 'date',
          width: 130,
          format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' },
        },
        {
          id: 'amount',
          header: 'Amount',
          type: 'number',
          width: 130,
          aggregate: 'sum',
          format: { kind: 'currency', currency: 'USD' },
        },
        {
          id: 'won',
          header: 'Won',
          type: 'boolean',
          width: 110,
          format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' },
        },
      ],
      data: [
        {
          order: 1001,
          region: 'North',
          rep: 'Mara',
          closed: '2024-03-05',
          amount: 18400,
          won: true,
        },
        {
          order: 1002,
          region: 'South',
          rep: 'Jonas',
          closed: '2024-03-07',
          amount: 9200.5,
          won: false,
        },
        {
          order: 1003,
          region: 'North',
          rep: 'Ines',
          closed: '2024-03-11',
          amount: 31250,
          won: true,
        },
        {
          order: 1004,
          region: 'West',
          rep: 'Ravi',
          closed: '2024-03-12',
          amount: 12780,
          won: true,
        },
        {
          order: 1005,
          region: 'South',
          rep: 'Lena',
          closed: '2024-03-18',
          amount: 4300,
          won: true,
        },
        {
          order: 1006,
          region: 'West',
          rep: 'Tomas',
          closed: '2024-03-21',
          amount: 22990,
          won: false,
        },
        {
          order: 1007,
          region: 'North',
          rep: 'Mara',
          closed: '2024-03-25',
          amount: 7600,
          won: true,
        },
      ],
      view: {
        sort: [{ column: 'amount', direction: 'desc' }],
        filters: { won: { kind: 'set', values: [true] } },
        pinned: { left: ['order'], right: [] },
        grandTotal: true,
      },
    },
    actions: { 'ae-grid-select': 'sale-selected' },
  },
};

export const AgentDocument = {
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        story:
          'A model can write a whole grid as data. `renderAgentUi()` from `@aetherui-kit/agent` validates the JSON document below against the grid contract before anything is rendered, and turns the mapped `ae-grid-select` event into an action for the application; the document carries no code. The host registers the grid itself with `import "@aetherui-kit/grid/define"` and allows it with `allowedComponents: ["ae-grid"]`.',
      },
    },
  },
  render: () => {
    const surface = document.createElement('div');
    surface.dataset.agentSurface = '';
    surface.style.setProperty('--ae-grid-height', '260px');
    // The renderer assigns `data` by reference, so each render gets its own copy.
    renderAgentUi(surface, structuredClone(agentDocument), {
      allowedComponents: ['ae-grid'],
      onAction(action) {
        const { rowId, selected } = action.detail;
        setStatus(
          surface,
          `Action “${action.actionId}”: order ${rowId} ${selected ? 'selected' : 'deselected'}.`,
        );
      },
    });
    return html`
      <div data-grid-story style=${storyStyle}>
        ${surface}
        <p data-grid-status style=${statusStyle}>
          Click a row: the document maps <code>ae-grid-select</code> to the action
          <code>sale-selected</code>.
        </p>
        <textarea
          readonly
          rows="12"
          spellcheck="false"
          aria-label="Agent UI document (JSON)"
          style=${jsonStyle}
          .value=${JSON.stringify(agentDocument, null, 2)}
        ></textarea>
      </div>
    `;
  },
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // The document's props were assigned as properties after validation. The renderer puts a
    // per-render prefix in front of every document id, so it cannot collide with the page's ids.
    await expect(grid.id).toMatch(/^aeui-\d+-sales$/);
    await expect(grid).toHaveAttribute('aria-label', 'Sales by region');
    await expect(grid.columns).toHaveLength(6);
    await expect(grid.totalRowCount).toBe(7);
    // Five won deals, largest first, plus the grand-total row.
    await expect(grid.filteredRowCount).toBe(5);
    await expect(grid.getRow(0).rowId).toBe(1003);
    await expect(grid.getRowKind(grid.rowCount - 1)).toBe('total');
    // Grids rendered from a document always copy with the formula guard on.
    await expect(grid.clipboardOptions.guardFormulas).toBe(true);

    // Selecting a row reaches the application as an action identifier with JSON detail.
    await userEvent.click(grid.getCellElement(0, 'region'));
    await expect(grid.selectedRowIds).toEqual([1003]);
    await expect(canvasElement.querySelector('[data-grid-status]')).toHaveTextContent(
      'Action “sale-selected”: order 1003 selected.',
    );
  },
};
