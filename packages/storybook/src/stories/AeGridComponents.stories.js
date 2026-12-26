import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import { AeGrid } from '@aetherui-kit/grid';
import '@aetherui-kit/grid/define';
import { createOrders } from './grid-data.js';
import {
  button,
  focusedElement,
  gridIn,
  gridOf,
  headerCell,
  menuItems,
  nextEvent,
  part,
  parts,
  rowsOnDisplay,
  setStatus,
  showColumn,
  statusOf,
  statusStyle,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import { pageColumns } from './grid-more-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Components',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
A page can register code of its own for seven places of \`<ae-grid>\`: a cell editor, a filter panel, the content of a header, a tool panel of the side bar, an item of the status bar, the content of a menu item, and the loading and empty overlays. A component is an object of functions (\`create\`, and optionally \`update\` and \`destroy\`), registered once by name with a static method such as \`AeGrid.registerCellEditor(name, component)\`. The grid's settings then only **name** it, as data.

**Naming a component never runs code.** A component runs only when the page registered the name **and** set that kind's switch on that grid: \`allowCustomEditors\`, \`allowCustomFilters\`, \`allowCustomHeaders\`, \`allowCustomToolPanels\`, \`allowCustomStatusItems\`, \`allowCustomMenuItems\`, \`allowCustomOverlays\`. The switches are properties without attributes, only the boolean \`true\` turns one on, and they are not part of \`view\`. With the switch off, the same description gives the built-in behaviour. Every story has the two buttons to show both.

The grid keeps its roles, names and keyboard in every place; a component draws inside. See [Components](${README}#components).
`,
      },
    },
  },
};

const gridHeight = '--ae-grid-height: 380px;';
const orders = (seed) => createOrders(200, seed);

/** The two buttons of every story: they set one switch of the grid to `true` or `false`. */
const switches = (property) => html`
  <ae-button
    size="sm"
    variant="secondary"
    @click=${(event) => {
      gridOf(event)[property] = true;
      setStatus(event.currentTarget, `${property} is on: the registered component is used`);
    }}
  >
    Switch on
  </ae-button>
  <ae-button
    size="sm"
    variant="secondary"
    @click=${(event) => {
      gridOf(event)[property] = false;
      setStatus(event.currentTarget, `${property} is off: the built-in one is used`);
    }}
  >
    Switch off
  </ae-button>
`;
const setSwitch = async (canvasElement, on) => {
  await userEvent.click(button(canvasElement, on ? 'Switch on' : 'Switch off'));
  await gridIn(canvasElement).whenIdle();
};

// ── Cell editor ──────────────────────────────────────────────────────────────

const PRIORITIES = ['Low', 'Normal', 'High'];

AeGrid.registerCellEditor('story-priority', {
  create(context) {
    const state = { value: context.value, buttons: [] };
    for (const name of PRIORITIES) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.textContent = name;
      choice.setAttribute('aria-pressed', String(name === context.value));
      choice.style.cssText = 'font: inherit; padding: 0 8px; margin-inline-end: 4px;';
      // A press takes the choice and commits, as Enter would.
      choice.addEventListener('click', () => {
        state.value = name;
        context.commit();
      });
      state.buttons.push(choice);
      context.element.append(choice);
    }
    return state;
  },
  value: (context, state) => state.value,
  focus(context, state) {
    (state.buttons.find((item) => item.textContent === state.value) ?? state.buttons[0]).focus();
  },
});

const priorityRows = () =>
  orders(101)
    .slice(0, 12)
    .map((row, index) => ({ ...row, priority: PRIORITIES[index % 3] }));
const priorityColumns = [
  ...pageColumns.filter((column) => ['id', 'customer', 'status'].includes(column.id)),
  {
    id: 'priority',
    header: 'Priority',
    width: 240,
    editable: true,
    editor: {
      kind: 'custom',
      name: 'story-priority',
      // The rules are the grid's, with or without the component.
      required: true,
      pattern: '^(Low|Normal|High)$',
    },
  },
];

export const CellEditor = {
  name: 'Cell editor',
  parameters: {
    docs: {
      description: {
        story:
          "`editor: { kind: 'custom', name }` replaces the control of an editor. Everything else about editing stays the grid's: Enter, F2 or a double click opens it, Enter commits, Escape cancels, the value goes through the column's rules, and there is one undo step per edit. The component here shows three buttons and commits on a press (`context.commit()`). With the switch off the column is edited with the text field of its type, under the same rules.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>${switches('allowCustomEditors')}</div>
      <ae-grid
        aria-label="Orders with a priority editor"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .allowCustomEditors=${true}
        .columns=${priorityColumns}
        .data=${priorityRows()}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomEditors is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const open = async (rowIndex) => {
      grid.focusCell(rowIndex, 'priority');
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(part(grid, 'editor')).toBeTruthy());
    };

    // The component is the editor: a group named by the header, focus on the current choice.
    await expect(grid.getRow(0).data.priority).toBe('Low');
    await open(0);
    const custom = part(grid, 'editor-custom');
    await expect(custom).toHaveAttribute('role', 'group');
    await expect(custom).toHaveAccessibleName('Priority');
    await waitFor(() => expect(focusedElement()).toHaveTextContent('Low'));
    // A press on a choice commits it through the grid.
    const edited = nextEvent(grid, 'ae-grid-cell-edit');
    await userEvent.click(
      [...custom.querySelectorAll('button')].find((item) => item.textContent === 'High'),
    );
    await expect(await edited).toMatchObject({
      columnId: 'priority',
      oldValue: 'Low',
      newValue: 'High',
    });
    await waitFor(() => expect(part(grid, 'editor')).toBeNull());
    await expect(grid.getRow(0).data.priority).toBe('High');
    // Escape cancels; one undo step takes the edit back.
    await open(1);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'editor')).toBeNull());
    await expect(grid.getRow(1).data.priority).toBe('Normal');
    grid.undo();
    await grid.whenIdle();
    await expect(grid.getRow(0).data.priority).toBe('Low');

    // Switch off: the same column description opens the built-in text field, with the same rules.
    await setSwitch(canvasElement, false);
    await open(0);
    await expect(part(grid, 'editor-custom')).toBeNull();
    const input = part(grid, 'editor-input');
    await waitFor(() => expect(focusedElement()).toBe(input));
    await userEvent.keyboard('{Control>}a{/Control}{Backspace}Urgent{Enter}');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await userEvent.keyboard('{Control>}a{/Control}{Backspace}Normal{Enter}');
    await waitFor(() => expect(part(grid, 'editor')).toBeNull());
    await expect(grid.getRow(0).data.priority).toBe('Normal');

    await setSwitch(canvasElement, true);
    await open(0);
    await expect(part(grid, 'editor-custom')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'editor')).toBeNull());
  },
};

// ── Filter ───────────────────────────────────────────────────────────────────

const BANDS = [
  ['Under 500', 0, 500],
  ['500 to 1,500', 500, 1500],
  ['From 1,500', 1500, 1_000_000],
];
const bandFilter = (min, max) => ({
  kind: 'compound',
  join: 'and',
  conditions: [
    { kind: 'number', op: 'gte', value: min },
    { kind: 'number', op: 'lt', value: max },
  ],
});

const showBand = (context, buttons) => {
  for (const band of buttons) {
    band.setAttribute('aria-pressed', String(context.model?.band === band.textContent));
  }
};
AeGrid.registerFilter('story-band', {
  create(context) {
    const buttons = BANDS.map(([label, min, max]) => {
      const band = document.createElement('button');
      band.type = 'button';
      band.textContent = label;
      band.style.cssText = 'display: block; font: inherit; margin-block-end: 4px;';
      // The component does not filter rows: it names the built-in filter that stands for it.
      band.addEventListener('click', () => context.apply({ band: label }, bandFilter(min, max)));
      return band;
    });
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Any total';
    clear.style.font = 'inherit';
    clear.addEventListener('click', () => context.clear());
    context.element.append(...buttons, clear);
    showBand(context, buttons);
    return buttons;
  },
  // Called when the column's filter changes while the panel is open.
  update: showBand,
});

const bandColumns = pageColumns.map((column) =>
  column.id === 'total'
    ? { ...column, filterPanel: { kind: 'custom', name: 'story-band' } }
    : column,
);

export const Filter = {
  parameters: {
    docs: {
      description: {
        story:
          "`filterPanel: { kind: 'custom', name }` lets a component draw a column's filter panel. **The component does not filter rows.** It calls `apply(model, filter)` with a built-in filter that stands for its controls; the grid filters with that, in its pipeline, and keeps `model` (the state of the controls) as JSON next to it. The whole entry is data in `grid.filters` and in `view`, so a grid without the component shows the same rows, with the built-in panel showing the filter.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${switches('allowCustomFilters')}
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).openColumnFilter('total')}
        >
          Open the filter of Total
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a filter by price band"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .allowCustomFilters=${true}
        .columns=${bandColumns}
        .data=${orders(102)}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomFilters is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const data = orders(102);
    await grid.whenIdle();
    const openPanel = async () => {
      await userEvent.click(button(canvasElement, 'Open the filter of Total'));
      await waitFor(() => expect(part(grid, 'filter-popup')).toBeTruthy());
    };
    const close = async () => {
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(part(grid, 'filter-popup')).toBeNull());
    };

    // The component draws the panel; a press applies a built-in filter and keeps the model.
    await openPanel();
    const custom = part(grid, 'filter-custom');
    await expect(custom).toBeTruthy();
    await userEvent.click(
      [...custom.querySelectorAll('button')].find((item) => item.textContent === '500 to 1,500'),
    );
    await grid.whenIdle();
    const kept = data.filter((row) => row.total >= 500 && row.total < 1500);
    await expect(grid.filteredRowCount).toBe(kept.length);
    await expect(grid.filters.total).toEqual({
      kind: 'custom',
      name: 'story-band',
      model: { band: '500 to 1,500' },
      filter: bandFilter(500, 1500),
    });
    await expect(grid.view.filters.total.model).toEqual({ band: '500 to 1,500' });
    // `update` drew the panel again with the model.
    await waitFor(() =>
      expect(
        [...part(grid, 'filter-custom').querySelectorAll('button')].find(
          (item) => item.getAttribute('aria-pressed') === 'true',
        ),
      ).toHaveTextContent('500 to 1,500'),
    );
    await close();
    await expect(focusedElement()).toBe(headerCell(grid, 'total'));

    // Switch off: the same rows, and the built-in panel shows the filter.
    await setSwitch(canvasElement, false);
    await expect(grid.filteredRowCount).toBe(kept.length);
    await expect(grid.filters.total.kind).toBe('custom');
    await openPanel();
    await expect(part(grid, 'filter-custom')).toBeNull();
    await expect(part(grid, 'filter-panel')).toBeTruthy();
    await close();

    // Switch on again and clear from the component.
    await setSwitch(canvasElement, true);
    await openPanel();
    await userEvent.click(
      [...part(grid, 'filter-custom').querySelectorAll('button')].find(
        (item) => item.textContent === 'Any total',
      ),
    );
    await grid.whenIdle();
    await expect(grid.filters).toEqual({});
    await expect(grid.filteredRowCount).toBe(200);
    await close();
  },
};

// ── Header ───────────────────────────────────────────────────────────────────

const unitHeader = (context) => {
  const arrow = context.sort ? (context.sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  context.element.textContent = `${context.header} (${context.params.unit})${arrow}`;
};
AeGrid.registerHeader('story-unit', { create: unitHeader, update: unitHeader });

const unitColumns = pageColumns.map((column) =>
  column.id === 'total'
    ? {
        ...column,
        width: 160,
        headerCell: { kind: 'custom', name: 'story-unit', params: { unit: 'USD' } },
      }
    : column,
);

export const Header = {
  name: 'Header content',
  parameters: {
    docs: {
      description: {
        story:
          "`headerCell: { kind: 'custom', name, params }` draws in place of the header text. The header cell stays the grid's: its `columnheader` role and name, `aria-sort`, a click or Enter to sort, the menu button, resizing and reordering. The component here writes the unit from its `params` after the header and an arrow for the sort it is told about. With the switch off the header shows its text.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>${switches('allowCustomHeaders')}</div>
      <ae-grid
        aria-label="Orders with a unit in a header"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .allowCustomHeaders=${true}
        .columns=${unitColumns}
        .data=${orders(103)}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomHeaders is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const header = () => headerCell(grid, 'total');
    // On a narrow screen the last column is drawn only once it is scrolled to.
    await showColumn(grid, 'total');

    await expect(part(grid, 'header-custom')).toHaveTextContent('Total (USD)');
    // The cell keeps the grid's name and its sorting.
    await expect(header()).toHaveAttribute('role', 'columnheader');
    await expect(header()).toHaveAccessibleName(expect.stringContaining('Total'));
    grid.focusCell(0, 'total');
    await userEvent.keyboard('{ArrowUp}{Enter}');
    await grid.whenIdle();
    await expect(grid.sort).toEqual([{ column: 'total', direction: 'asc' }]);
    await expect(header()).toHaveAttribute('aria-sort', 'ascending');
    await waitFor(() => expect(part(grid, 'header-custom')).toHaveTextContent('Total (USD) ↑'));

    // Switch off: the header text, and the sort is as it was.
    await setSwitch(canvasElement, false);
    await expect(part(grid, 'header-custom')).toBeNull();
    await expect(header()).toHaveTextContent('Total');
    await expect(header()).not.toHaveTextContent('USD');
    await expect(header()).toHaveAttribute('aria-sort', 'ascending');

    await setSwitch(canvasElement, true);
    await waitFor(() => expect(part(grid, 'header-custom')).toHaveTextContent('Total (USD) ↑'));
    grid.sort = [];
    await grid.whenIdle();
    await waitFor(() => expect(part(grid, 'header-custom')).toHaveTextContent(/^Total \(USD\)$/));
  },
};

// ── Tool panel ───────────────────────────────────────────────────────────────

const summarise = (context) => {
  const { grid } = context;
  const sorted = grid.sort.map((item) => `${item.column} ${item.direction}`).join(', ') || 'none';
  const lines = [
    `Rows shown: ${grid.filteredRowCount} of ${grid.totalRowCount}`,
    `Filtered columns: ${Object.keys(grid.filters).join(', ') || 'none'}`,
    `Sorted by: ${sorted}`,
  ];
  context.element.replaceChildren(
    ...lines.map((text) => {
      const line = document.createElement('p');
      line.textContent = text;
      line.style.margin = '8px';
      return line;
    }),
  );
};
AeGrid.registerToolPanel('story-summary', { create: summarise, update: summarise });

const summarySideBar = {
  panels: ['columns', { kind: 'custom', name: 'story-summary', id: 'summary', label: 'Summary' }],
  open: 'summary',
};

export const ToolPanel = {
  name: 'Tool panel',
  parameters: {
    docs: {
      description: {
        story:
          "An entry `{ kind: 'custom', name, id, label }` in `sideBar.panels` adds a tab to the side bar. The tab belongs to the grid's tab list; the component fills the panel and is told (`update`) when the sort, the filters, the grouping or the columns change while it is open. With the switch off the panel has no tab.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${switches('allowCustomToolPanels')}
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            (gridOf(event).filters = { status: { kind: 'set', values: ['Open'] } })}
        >
          Open orders only
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a summary panel"
        style="--ae-grid-height: 420px;"
        locale="en-US"
        row-id="id"
        .allowCustomToolPanels=${true}
        .columns=${pageColumns}
        .data=${orders(104)}
        .sideBar=${summarySideBar}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomToolPanels is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const data = orders(104);
    await grid.whenIdle();
    const tabs = () => parts(grid, 'side-tab').map((tab) => tab.textContent.trim());

    // A tab of its own, and the panel is the component's.
    await expect(tabs()).toEqual(['Columns', 'Summary']);
    const panel = part(grid, 'side-custom');
    await expect(panel.closest('[role="tabpanel"]')).toHaveAccessibleName('Summary');
    await expect(panel).toHaveTextContent('Rows shown: 200 of 200');

    // The component follows the grid.
    await userEvent.click(button(canvasElement, 'Open orders only'));
    await grid.whenIdle();
    const open = data.filter((row) => row.status === 'Open').length;
    await waitFor(() =>
      expect(part(grid, 'side-custom')).toHaveTextContent(`Rows shown: ${open} of 200`),
    );
    await expect(part(grid, 'side-custom')).toHaveTextContent('Filtered columns: status');

    // Switch off: no tab, and no panel is open. The setting still names it.
    await setSwitch(canvasElement, false);
    await expect(tabs()).toEqual(['Columns']);
    await expect(part(grid, 'side-custom')).toBeNull();
    await setSwitch(canvasElement, true);
    await waitFor(() => expect(tabs()).toEqual(['Columns', 'Summary']));
    grid.filters = {};
    await grid.whenIdle();
  },
};

// ── Status item ──────────────────────────────────────────────────────────────

const share = (context) => {
  const { filteredRowCount, selectedCount } = context.status;
  const percent = filteredRowCount > 0 ? Math.round((selectedCount / filteredRowCount) * 100) : 0;
  context.element.textContent = `${percent}% of the rows selected`;
};
AeGrid.registerStatusItem('story-share', { create: share, update: share });

const shareItems = [{ kind: 'custom', name: 'story-share', align: 'end' }];

export const StatusItem = {
  name: 'Status item',
  parameters: {
    docs: {
      description: {
        story:
          "`statusItems` puts components into the status bar, before the row counts (`align: 'start'`) or after the numbers (`'end'`). A component gets what `ae-grid-status-change` reports (`rowCount`, `filteredRowCount`, `selectedCount`, `range`) and is told when it changes. With the switch off the bar shows its own numbers only.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${switches('allowCustomStatusItems')}
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            const grid = gridOf(event);
            grid.selectedRowIds = grid.data.slice(0, 50).map((row) => row.id);
          }}
        >
          Select the first 50 rows
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a status item"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        selection-mode="multiple"
        status-bar
        .allowCustomStatusItems=${true}
        .statusItems=${shareItems}
        .columns=${pageColumns}
        .data=${orders(105)}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomStatusItems is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    const item = () => part(grid, 'status-custom');
    await waitFor(() => expect(item()).toHaveTextContent('0% of the rows selected'));
    await expect(item()).toHaveAttribute('data-item', 'story-share');

    // The item follows the status of the grid.
    await userEvent.click(button(canvasElement, 'Select the first 50 rows'));
    await grid.whenIdle();
    await waitFor(() => expect(item()).toHaveTextContent('25% of the rows selected'));

    // Switch off: the bar keeps its own numbers.
    await setSwitch(canvasElement, false);
    await expect(item()).toBeNull();
    await expect(part(grid, 'status-bar')).toBeTruthy();
    await setSwitch(canvasElement, true);
    await waitFor(() => expect(item()).toHaveTextContent('25% of the rows selected'));
    grid.selectedRowIds = [];
    await grid.whenIdle();
    await waitFor(() => expect(item()).toHaveTextContent('0% of the rows selected'));
  },
};

// ── Menu item ────────────────────────────────────────────────────────────────

AeGrid.registerMenuItem('story-open-order', {
  create(context) {
    const label = document.createElement('span');
    label.textContent = `${context.label} `;
    const order = document.createElement('strong');
    order.textContent = `#${context.target.rowId}`;
    context.element.append(label, order);
  },
});

const orderMenu = {
  items: [
    'copy',
    'separator',
    {
      id: 'open-order',
      label: 'Open order',
      content: { kind: 'custom', name: 'story-open-order' },
    },
  ],
};

export const MenuItem = {
  name: 'Menu item content',
  parameters: {
    docs: {
      description: {
        story:
          "A custom item of the cell context menu may carry `content: { kind: 'custom', name }`: the component draws inside the item in place of its label, here with the id of the row the menu was opened on (`context.target`). The item stays a menu item named by its `label`, reached with the arrow keys and chosen with Enter, which fires `ae-grid-context-menu-action`. With the switch off the item shows its label.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>${switches('allowCustomMenuItems')}</div>
      <ae-grid
        aria-label="Orders with a menu item of their own"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .allowCustomMenuItems=${true}
        .contextMenu=${orderMenu}
        .columns=${pageColumns}
        .data=${orders(106)}
        @ae-grid-context-menu-action=${(event) => {
          if (!event.detail.builtIn) {
            setStatus(
              event.currentTarget,
              `Chosen: ${event.detail.id} on order ${event.detail.rowId}`,
            );
          }
        }}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomMenuItems is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    const id = orders(106)[2].id;
    await grid.whenIdle();
    const openMenu = async () => {
      grid.focusCell(2, 'customer');
      await userEvent.keyboard('{Shift>}{F10}{/Shift}');
      await waitFor(() => expect(part(grid, 'context-menu')).toBeTruthy());
    };

    // The component draws inside the item; the item keeps its name.
    await openMenu();
    const custom = part(grid, 'menu-custom');
    await expect(custom).toHaveTextContent(`Open order #${id}`);
    const item = custom.closest('[role="menuitem"]');
    await expect(item).toHaveAccessibleName('Open order');
    // Chosen with the keyboard like any item.
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(focusedElement()).toBe(item));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());
    await expect(statusOf(canvasElement)).toHaveTextContent(`Chosen: open-order on order ${id}`);

    // Switch off: the label text.
    await setSwitch(canvasElement, false);
    await openMenu();
    await expect(part(grid, 'menu-custom')).toBeNull();
    await expect(menuItems(grid, 'context-menu').map((entry) => entry.text)).toEqual([
      'Copy',
      'Open order',
    ]);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());
    await setSwitch(canvasElement, true);
  },
};

// ── Overlays ─────────────────────────────────────────────────────────────────

const sayWhyEmpty = (context, state) => {
  state.text.textContent = context.filtered
    ? `None of the ${context.totalRowCount} orders match`
    : 'There are no orders yet';
  state.clear.hidden = !context.filtered;
};
AeGrid.registerOverlay('story-no-orders', {
  create(context) {
    const text = document.createElement('p');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Clear the quick filter';
    clear.style.font = 'inherit';
    clear.addEventListener('click', () => {
      context.grid.quickFilter = '';
    });
    context.element.append(text, clear);
    const state = { text, clear };
    sayWhyEmpty(context, state);
    return state;
  },
  update: sayWhyEmpty,
});
AeGrid.registerOverlay('story-reading', {
  create(context) {
    context.element.textContent = 'Reading the orders…';
  },
});

const orderOverlays = {
  loading: { kind: 'custom', name: 'story-reading' },
  empty: { kind: 'custom', name: 'story-no-orders' },
};

export const Overlays = {
  parameters: {
    docs: {
      description: {
        story:
          '`overlays` replaces what the grid shows while `loading` is set and when there are no rows. A component gets the `state`, the number of rows before filtering and whether a filter is why there are none, so the empty component here can offer to clear the filter. Its content is in a row of the grid, so assistive technology reads it. With the switch off the grid shows its own overlays.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        ${switches('allowCustomOverlays')}
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).quickFilter = 'no such order')}
        >
          Filter everything out
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).loading = !gridOf(event).loading)}
        >
          Toggle loading
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with overlays of their own"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .allowCustomOverlays=${true}
        .overlays=${orderOverlays}
        .columns=${pageColumns}
        .data=${orders(107)}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        allowCustomOverlays is on: the registered component is used
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    await expect(part(grid, 'overlay-custom')).toBeNull();
    await expect(rowsOnDisplay(grid)).toHaveLength(200);

    // No rows because of a filter: the empty component says so and offers a way out.
    await userEvent.click(button(canvasElement, 'Filter everything out'));
    await grid.whenIdle();
    await waitFor(() =>
      expect(part(grid, 'overlay-custom')).toHaveTextContent('None of the 200 orders match'),
    );
    await userEvent.click(part(grid, 'overlay-custom').querySelector('button'));
    await grid.whenIdle();
    await waitFor(() => expect(part(grid, 'overlay-custom')).toBeNull());
    await expect(grid.rowCount).toBe(200);

    // While loading: the loading component.
    await userEvent.click(button(canvasElement, 'Toggle loading'));
    await grid.whenIdle();
    await waitFor(() =>
      expect(part(grid, 'overlay-custom')).toHaveTextContent('Reading the orders…'),
    );

    // Switch off: the grid's own loading overlay.
    await setSwitch(canvasElement, false);
    await expect(part(grid, 'overlay-custom')).toBeNull();
    await expect(grid.loading).toBe(true);
    await setSwitch(canvasElement, true);
    await waitFor(() =>
      expect(part(grid, 'overlay-custom')).toHaveTextContent('Reading the orders…'),
    );
    await userEvent.click(button(canvasElement, 'Toggle loading'));
    await grid.whenIdle();
    await waitFor(() => expect(part(grid, 'overlay-custom')).toBeNull());
  },
};
