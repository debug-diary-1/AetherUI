import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import { renderAgentUi } from '@aetherui-kit/agent';
import '@aetherui-kit/grid/define';
import { createOrders, orderColumns } from './grid-data.js';
import {
  button,
  cellOf,
  focusedElement,
  gridIn,
  gridOf,
  headerCell,
  jsonStyle,
  menuItem,
  menuItems,
  nextEvent,
  part,
  parts,
  replaceClipboard,
  rowsOnDisplay,
  setStatus,
  showColumn,
  statusOf,
  statusStyle,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import {
  ASSIGNEES,
  CITIES_BY_COUNTRY,
  brokenLineColumns,
  createLineRows,
  createPlanRows,
  createTaskRows,
  lineColumns,
  planColumns,
  projectColumns,
  projectRows,
  taskColumns,
} from './grid-tools-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Tools',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
The tools of \`<ae-grid>\` (package \`@aetherui-kit/grid\`) for working in a grid, one per story. Each is set as plain data: menu items, notes, formulas, editors and cell displays are JSON, and nothing in them is run as code. The basics are under **Components / Grid**, and pivot, server-side rows, master/detail and more under **Components / Grid Features**. Pages, charts, merged cells and PDF export are under **Components / Grid More**.

- **On a cell:** the cell context menu, find, cell notes.
- **Editing:** the fill handle with Ctrl+D and Ctrl+R, batch editing (changes held until they are saved), richer editors (searchable dropdown, dependent and multiple choices, spinner, calendar, date and time, checkbox).
- **Cells:** displays as data (link, badge, progress, rating, boolean, image, sparkline, button) and calculated columns.
- **Filters and panels:** the advanced filter with its bar and builder, rows by id, and the side bar with its Columns and Filters panels.
- **Documents:** a grid with a formula, displays, notes and its own menu written as an agent JSON document.

The full reference is the [package README](${README}).
`,
      },
    },
  },
};

const gridHeight = 'height: 380px;';
const integer = new Intl.NumberFormat('en-US');
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Types text into the control that has the focus, replacing what it holds. */
const retype = (text) => userEvent.keyboard(`{Control>}a{/Control}{Backspace}${text}`);
const withEditable = (ids, extra = {}) =>
  orderColumns.map((column) =>
    ids.includes(column.id) ? { ...column, editable: true, ...extra[column.id] } : column,
  );

// ── Cell context menu ────────────────────────────────────────────────────────

const menuRows = createOrders(40, 31);
const menuSetting = {
  items: [
    'copy',
    'copyWithHeaders',
    'separator',
    'filterByValue',
    'clearColumnFilter',
    'separator',
    { id: 'open-order', label: 'Open order', icon: 'open' },
    {
      label: 'More',
      items: ['exportCsv', { id: 'flag-order', label: 'Flag order', icon: 'flag' }],
    },
  ],
};

const describeMenuAction = (event) => {
  const { id, builtIn, rowId, columnId, value } = event.detail;
  setStatus(
    event.currentTarget,
    `${builtIn ? 'Built-in' : 'Custom'} item “${id}” on order ${rowId}, column ${columnId} (${value})`,
  );
};

export const ContextMenu = {
  name: 'Cell context menu',
  parameters: {
    docs: {
      description: {
        story:
          'A right click on a cell, Shift+F10 or the ContextMenu key on the active cell, and a long press with a finger open a menu at that cell. `contextMenu` describes it as data: built-in ids, separators, custom items `{ id, label, icon }` and submenus. An item has no handler: choosing one fires the cancelable `ae-grid-context-menu-action` with the item, the row and the column. `contextMenu = true` is the default menu, `false` leaves the browser its own; Shift+right click always shows the browser menu.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).contextMenu = menuSetting)}
        >
          Menu from data
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).contextMenu = true)}
        >
          Default menu
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with a cell menu"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        cell-selection="range"
        .columns=${withEditable(['customer'])}
        .data=${menuRows.map((row) => ({ ...row }))}
        .contextMenu=${menuSetting}
        @ae-grid-context-menu-action=${describeMenuAction}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Right-click a cell, or press Shift+F10 on the active cell.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const country = menuRows[2].country;
    const openMenu = async (rowIndex, columnId) => {
      grid.focusCell(rowIndex, columnId);
      await userEvent.keyboard('{Shift>}{F10}{/Shift}');
      await waitFor(() => expect(part(grid, 'context-menu')).toBeTruthy());
    };

    // Shift+F10 on the active cell opens the menu described by `contextMenu`.
    await openMenu(2, 'country');
    const menu = part(grid, 'context-menu');
    await expect(menu).toHaveAttribute('role', 'menu');
    await expect(menuItems(grid, 'context-menu').map((entry) => entry.text)).toEqual([
      'Copy',
      'Copy with headers',
      'Filter by this value',
      "Clear this column's filter",
      'Open order',
      'More',
    ]);
    await expect(focusedElement()).toBe(menuItem(grid, 'Copy', 'context-menu'));
    // The column has no filter yet, so that item is there but cannot be chosen.
    await expect(menuItem(grid, "Clear this column's filter", 'context-menu')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    // Typing a letter moves to the item that starts with it; Enter chooses it.
    await userEvent.keyboard('o');
    await expect(focusedElement()).toBe(menuItem(grid, 'Open order', 'context-menu'));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());
    await expect(statusOf(canvasElement)).toHaveTextContent(
      `Custom item “open-order” on order ${menuRows[2].id}, column country (${country})`,
    );
    // The menu is gone and the focus is back on the cell.
    await expect(focusedElement()).toBe(grid.getCellElement(2, 'country'));

    // A submenu opens with ArrowRight and closes with Escape; a second Escape closes the menu.
    await openMenu(2, 'country');
    await userEvent.keyboard('{End}');
    await expect(focusedElement()).toBe(menuItem(grid, 'More', 'context-menu'));
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(part(grid, 'submenu')).toBeTruthy());
    await expect(menuItems(grid, 'submenu').map((entry) => entry.text)).toEqual([
      'CSV (current view)',
      'Flag order',
    ]);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'submenu')).toBeNull());
    await expect(part(grid, 'context-menu')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());

    // A built-in item does its work: the column is filtered to the value of the cell.
    await openMenu(2, 'country');
    await userEvent.click(menuItem(grid, 'Filter by this value', 'context-menu'));
    await grid.whenIdle();
    const kept = menuRows.filter((row) => row.country === country);
    await expect(grid.filteredRowCount).toBe(kept.length);
    await expect(rowsOnDisplay(grid).every((row) => row.data.country === country)).toBe(true);
    await expect(statusOf(canvasElement)).toHaveTextContent('Built-in item “filterByValue”');
    await openMenu(0, 'country');
    await userEvent.click(menuItem(grid, "Clear this column's filter", 'context-menu'));
    await grid.whenIdle();
    await expect(grid.filteredRowCount).toBe(menuRows.length);

    // Copy goes through the same path as Ctrl+C. The play stands in for the system clipboard.
    const written = [];
    const restoreClipboard = replaceClipboard(written);
    try {
      await openMenu(1, 'customer');
      const copied = nextEvent(grid, 'ae-grid-copy');
      await userEvent.click(menuItem(grid, 'Copy', 'context-menu'));
      const detail = await copied;
      await expect(detail.cellCount).toBe(1);
      await expect(detail.written).toBe(true);
      await expect(written).toHaveLength(1);
    } finally {
      restoreClipboard();
    }

    // `contextMenu = true` is the grid's own menu, with the items that apply to the cell.
    await userEvent.click(button(canvasElement, 'Default menu'));
    await openMenu(1, 'customer');
    const texts = menuItems(grid, 'context-menu').map((entry) => entry.text);
    await expect(texts).toEqual(expect.arrayContaining(['Copy', 'Cut', 'Edit cell', 'Select all']));
    await expect(texts).not.toContain('Open order');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());
    await userEvent.click(button(canvasElement, 'Menu from data'));
    grid.focusCell(1, 'customer');
  },
};

// ── Find ─────────────────────────────────────────────────────────────────────

const findRows = createOrders(200, 32);
const findButtonSetting = { query: 'delivered', wholeCell: true, columns: ['status'] };

const describeFind = (event) => {
  const { query, matchCount, searching, current } = event.detail;
  if (searching) return;
  setStatus(
    event.currentTarget,
    query === ''
      ? 'No find'
      : `“${query}”: ${integer.format(matchCount)} cells${
          current ? `, at row ${current.rowIndex + 1}, column ${current.columnId}` : ''
        }`,
  );
};

export const Find = {
  name: 'Find in grid',
  parameters: {
    docs: {
      description: {
        story:
          'Ctrl/⌘+F while the focus is in the grid opens a find bar: a text field, the count, **Match case**, **Whole cell**, previous and next. It searches the text the cells display, over the rows on display, and marks every match (`<mark part="find-match">`); Enter and Shift+Enter (or F3) go from match to match, and Escape ends the find. The same is data: `grid.find = { query, matchCase, wholeCell, columns }`, with `findNext()`, `findPrevious()` and the `ae-grid-find` event. The find is not part of the view.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).openFind()}>
          Open the find bar
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).find = findButtonSetting)}
        >
          Find “delivered” in Status
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).findNext()}>
          Next match
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => (gridOf(event).find = null)}>
          End the find
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders to search"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${orderColumns}
        .data=${findRows}
        @ae-grid-find=${describeFind}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Press Ctrl+F on a cell.</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const inOslo = findRows.flatMap((row, index) => (row.city === 'Oslo' ? [index] : []));
    const counted = (count) =>
      waitFor(() =>
        expect(statusOf(canvasElement)).toHaveTextContent(`: ${integer.format(count)} cells`),
      );

    // Ctrl+F on a cell opens the bar with the focus in its field.
    grid.focusCell(0, 'customer');
    await userEvent.keyboard('{Control>}f{/Control}');
    await waitFor(() => expect(part(grid, 'find-bar')).toBeTruthy());
    await expect(part(grid, 'find-bar')).toHaveAttribute('role', 'search');
    await expect(focusedElement()).toBe(part(grid, 'find-input'));

    // Typing counts the cells that show the text and goes to the first of them.
    await userEvent.keyboard('oslo');
    await counted(inOslo.length);
    await expect(grid.find).toMatchObject({ query: 'oslo', matchCase: false, wholeCell: false });
    await expect(part(grid, 'find-count')).toHaveTextContent(`1 of ${inOslo.length}`);
    await expect(grid.activeCell).toMatchObject({ rowIndex: inOslo[0], columnId: 'city' });
    // The match is marked in the cell, and the cell's text is unchanged.
    const first = grid.getCellElement(inOslo[0], 'city');
    await expect(first.querySelector('mark[part~="find-current"]')).toHaveTextContent('Oslo');
    await expect(first).toHaveTextContent('Oslo');
    // While the user types, the focus stays in the bar.
    await expect(focusedElement()).toBe(part(grid, 'find-input'));

    // Enter goes to the next match, Shift+Enter back.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(grid.activeCell.rowIndex).toBe(inOslo[1]));
    await expect(part(grid, 'find-count')).toHaveTextContent(`2 of ${inOslo.length}`);
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await waitFor(() => expect(grid.activeCell.rowIndex).toBe(inOslo[0]));

    // "Match case": no cell shows "oslo" in lower case.
    const [matchCase] = part(grid, 'find-bar').querySelectorAll('input[type="checkbox"]');
    await userEvent.click(matchCase);
    await waitFor(() => expect(part(grid, 'find-count')).toHaveTextContent('No matches'));
    await expect(grid.find.matchCase).toBe(true);
    await userEvent.click(matchCase);
    await counted(inOslo.length);

    // Escape closes the bar, ends the find and returns to the active cell.
    part(grid, 'find-input').focus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'find-bar')).toBeNull());
    await expect(grid.find).toBeNull();
    await expect(grid.shadowRoot.querySelector('mark')).toBeNull();
    await expect(focusedElement()).toBe(grid.getCellElement(inOslo[0], 'city'));

    // The same as data: whole cells of one column. Assigning `find` counts and marks.
    const delivered = findRows.flatMap((row, index) => (row.status === 'Delivered' ? [index] : []));
    await userEvent.click(button(canvasElement, 'Find “delivered” in Status'));
    await counted(delivered.length);
    await expect(part(grid, 'find-bar')).toBeNull();
    grid.focusCell(0, 'status');
    await userEvent.click(button(canvasElement, 'Next match'));
    await waitFor(() =>
      expect(grid.activeCell).toMatchObject({
        rowIndex: delivered.find((index) => index > 0),
        columnId: 'status',
      }),
    );
    await userEvent.click(button(canvasElement, 'End the find'));
    await waitFor(() => expect(statusOf(canvasElement)).toHaveTextContent('No find'));
    await expect(grid.shadowRoot.querySelector('mark')).toBeNull();
    grid.scrollToRow(0);
    grid.focusCell(0, 'customer');
  },
};

// ── Cell notes ───────────────────────────────────────────────────────────────

const noteRows = createOrders(30, 33);
const createNotes = () => [
  { rowId: noteRows[1].id, columnId: 'total', text: 'Checked against the invoice', author: 'Dana' },
  { rowId: noteRows[4].id, columnId: 'customer', text: 'Prefers delivery before noon' },
];

const describeNote = (event) => {
  const { rowId, columnId, text, previous } = event.detail;
  const what = text === null ? 'deleted' : previous === null ? 'added' : 'changed';
  setStatus(event.currentTarget, `Note ${what} on order ${rowId}, column ${columnId}`);
};

export const Notes = {
  name: 'Cell notes',
  parameters: {
    docs: {
      description: {
        story:
          '`notes` attaches notes to cells as data: `{ rowId, columnId, text, author?, time? }`. A cell with a note has a corner mark and carries the note as its accessible description; the note shows in a popover when the pointer rests on the cell or it has the focus. Shift+F2 on a cell (or "Add note…" in the cell menu) opens a small editor: Ctrl/⌘+Enter saves, Escape discards, an empty text deletes. Every change fires the cancelable `ae-grid-note-change`; with `edit-mode="apply"` the grid then changes the list. Notes follow their rows through sorting and filtering, and are not copied or exported.',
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
            grid.showNote(grid.indexOfRow(noteRows[1].id), 'total');
          }}
        >
          Show the note on order ${noteRows[1].id}
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).closeNote()}>
          Close the note
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with notes"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${orderColumns}
        .data=${noteRows}
        .notes=${createNotes()}
        @ae-grid-note-change=${describeNote}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Press Shift+F2 on a cell to add a note.</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const noted = () => grid.getCellElement(1, 'total');

    // A cell with a note has a mark and the note as its description.
    await showColumn(grid, 'total');
    await expect(noted()).toHaveAttribute('data-note');
    await expect(noted().querySelector('[part~="note-marker"]')).toBeTruthy();
    await expect(noted()).toHaveAttribute(
      'aria-description',
      'Note: Checked against the invoice (Dana)',
    );
    await expect(grid.getCellElement(0, 'total')).not.toHaveAttribute('data-note');

    // The note is shown on request, and closed again.
    await userEvent.click(button(canvasElement, `Show the note on order ${noteRows[1].id}`));
    await waitFor(() => expect(part(grid, 'note')).toBeTruthy());
    await expect(part(grid, 'note-text')).toHaveTextContent('Checked against the invoice');
    await expect(part(grid, 'note-meta')).toHaveTextContent('Dana');
    await userEvent.click(button(canvasElement, 'Close the note'));
    await waitFor(() => expect(part(grid, 'note')).toBeNull());

    // Shift+F2 opens the note editor; Ctrl+Enter saves.
    await showColumn(grid, 'city');
    grid.focusCell(3, 'city');
    await userEvent.keyboard('{Shift>}{F2}{/Shift}');
    await waitFor(() => expect(part(grid, 'note-editor')).toBeTruthy());
    await expect(part(grid, 'note-editor')).toHaveAttribute('role', 'dialog');
    await expect(focusedElement()).toBe(part(grid, 'note-input'));
    await userEvent.keyboard('Call before delivery');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(part(grid, 'note-editor')).toBeNull());
    await expect(statusOf(canvasElement)).toHaveTextContent(
      `Note added on order ${noteRows[3].id}, column city`,
    );
    // With edit-mode="apply" the grid wrote the note into the list.
    await expect(grid.notes).toHaveLength(3);
    await expect(grid.notes[2]).toEqual({
      rowId: noteRows[3].id,
      columnId: 'city',
      text: 'Call before delivery',
    });
    await expect(grid.getCellElement(3, 'city')).toHaveAttribute(
      'aria-description',
      'Note: Call before delivery',
    );
    await expect(focusedElement()).toBe(grid.getCellElement(3, 'city'));

    // Escape discards what was typed.
    await userEvent.keyboard('{Shift>}{F2}{/Shift}');
    await waitFor(() => expect(part(grid, 'note-input')).toHaveValue('Call before delivery'));
    await userEvent.keyboard(' at nine');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(part(grid, 'note-editor')).toBeNull());
    await expect(grid.notes[2].text).toBe('Call before delivery');

    // An existing note has a Delete button.
    await showColumn(grid, 'total');
    grid.focusCell(1, 'total');
    await userEvent.keyboard('{Shift>}{F2}{/Shift}');
    await waitFor(() => expect(part(grid, 'note-editor')).toBeTruthy());
    const remove = [...part(grid, 'note-editor').querySelectorAll('button')].find(
      (control) => control.textContent.trim() === 'Delete',
    );
    await userEvent.click(remove);
    await waitFor(() => expect(grid.notes).toHaveLength(2));
    await expect(noted()).not.toHaveAttribute('data-note');
    await expect(statusOf(canvasElement)).toHaveTextContent(
      `Note deleted on order ${noteRows[1].id}, column total`,
    );

    // A note stays with its row when the rows are sorted.
    grid.sort = [{ column: 'total', direction: 'desc' }];
    await grid.whenIdle();
    const moved = grid.indexOfRow(noteRows[4].id);
    grid.scrollToRow(moved);
    await showColumn(grid, 'customer');
    await expect(grid.getCellElement(moved, 'customer')).toHaveAttribute(
      'aria-description',
      'Note: Prefers delivery before noon',
    );
    grid.sort = [];
    await grid.whenIdle();
    grid.scrollToRow(0);
    await showColumn(grid, 'id');
    grid.focusCell(0, 'id');
    await waitFor(() => expect(part(grid, 'note')).toBeNull());
  },
};

// ── Fill handle ──────────────────────────────────────────────────────────────

const describeFill = (event) => {
  const { direction, mode, changes, skippedCount, trigger } = event.detail;
  setStatus(
    event.currentTarget,
    `Fill ${direction} (${mode}, by ${trigger}): ${changes.length} cells to change, ${skippedCount} skipped`,
  );
};

export const FillHandle = {
  name: 'Fill handle, Ctrl+D and Ctrl+R',
  parameters: {
    docs: {
      description: {
        story:
          '`fill-handle` puts a small square on the end corner of the selected cells. Dragging it fills the cells it passes: one cell is copied, numbers and dates in a constant step are continued as a series (`1, 2` goes on with `3, 4`; weekly dates stay weekly), anything else repeats as a pattern. From the keyboard, Ctrl/⌘+D copies the first row of the selected range into the rest of it (on a single row: the row above) and Ctrl/⌘+R the first column. Every filled cell is a user edit: read-only cells and values the editor refuses are skipped and reported, one cancelable `ae-grid-fill` carries the whole fill, and with `edit-mode="apply"` it is one undo step.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).undo()}>
          Undo
        </ae-button>
      </div>
      <ae-grid
        aria-label="Weekly plan"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        cell-selection="range"
        fill-handle
        .columns=${planColumns}
        .data=${createPlanRows()}
        @ae-grid-fill=${describeFill}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Select cells and drag the square at their corner, or press Ctrl+D.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const before = createPlanRows();
    const value = (rowIndex, columnId) => grid.getRow(rowIndex).data[columnId];
    const select = async (startRow, endRow, startColumn, endColumn = startColumn) => {
      grid.ranges = [{ startRow, endRow, startColumn, endColumn }];
      grid.focusCell(startRow, startColumn);
      await grid.whenIdle();
    };

    // The handle sits on the selected cells.
    await select(0, 3, 'owner');
    await waitFor(() => expect(part(grid, 'fill-handle')).toBeTruthy());

    // Ctrl+D copies the first row of the range into the rest of it.
    let filled = nextEvent(grid, 'ae-grid-fill');
    await userEvent.keyboard('{Control>}d{/Control}');
    let detail = await filled;
    await grid.whenIdle();
    await expect(detail).toMatchObject({ direction: 'down', mode: 'copy', trigger: 'keyboard' });
    await expect(detail.changes).toHaveLength(3);
    await expect([0, 1, 2, 3].map((index) => value(index, 'owner'))).toEqual(
      Array(4).fill(before[0].owner),
    );
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Fill down (copy, by keyboard): 3 cells to change, 0 skipped',
    );

    // The fill is one undo step.
    await userEvent.click(button(canvasElement, 'Undo'));
    await grid.whenIdle();
    await expect([1, 2, 3].map((index) => value(index, 'owner'))).toEqual(
      [1, 2, 3].map((index) => before[index].owner),
    );

    // On a single cell, Ctrl+D copies the cell above.
    grid.ranges = [];
    grid.focusCell(5, 'planned');
    await userEvent.keyboard('{Control>}d{/Control}');
    await grid.whenIdle();
    await expect(value(5, 'planned')).toBe(before[4].planned);

    // Ctrl+R copies the first column of the range into the columns after it.
    await select(6, 7, 'planned', 'actual');
    filled = nextEvent(grid, 'ae-grid-fill');
    await userEvent.keyboard('{Control>}r{/Control}');
    detail = await filled;
    await grid.whenIdle();
    await expect(detail.direction).toBe('right');
    await expect(value(6, 'actual')).toBe(before[6].planned);
    await expect(value(7, 'actual')).toBe(before[7].planned);

    // Cells the user may not edit are skipped and reported; the others are filled.
    await select(8, 9, 'id', 'week');
    filled = nextEvent(grid, 'ae-grid-fill');
    await userEvent.keyboard('{Control>}d{/Control}');
    detail = await filled;
    await grid.whenIdle();
    await expect(detail.skippedCount).toBe(1);
    await expect(detail.skipped[0]).toMatchObject({ columnId: 'id', reason: 'read-only' });
    await expect(value(9, 'id')).toBe(before[9].id);
    await expect(value(9, 'week')).toBe(before[8].week);
  },
};

// ── Batch editing ────────────────────────────────────────────────────────────

const batchRows = createOrders(30, 34);
const batchColumns = withEditable(['customer', 'quantity'], {
  customer: { editor: { required: true } },
  quantity: { aggregate: 'sum', editor: { min: 1, max: 99, step: 1 } },
});

const describePending = (event) => {
  const { count, reason } = event.detail;
  setStatus(
    event.currentTarget,
    count === 0
      ? `No pending changes (${reason})`
      : `${count} pending ${count === 1 ? 'change' : 'changes'}`,
  );
};

export const BatchEditing = {
  name: 'Batch editing: save or discard',
  parameters: {
    docs: {
      description: {
        story:
          'With `edit-batch`, everything the user changes is held instead of written: an edit, a paste, a fill, Delete. A held cell shows its pending value with a mark (`data-pending`, slanted text and a corner triangle), while `data`, sorting, filters and the totals keep the committed values. `commitEdits()` fires one cancelable `ae-grid-edits-commit` with the whole batch and, with `edit-mode="apply"`, writes it as one undo step; `discardEdits()` drops it. `pendingCount`, `pendingEdits` and `ae-grid-pending-change` say what is held.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).commitEdits()}>
          Save changes
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${(event) => gridOf(event).discardEdits()}>
          Discard changes
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders edited in a batch"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        edit-batch
        .columns=${batchColumns}
        .data=${batchRows.map((row) => ({ ...row }))}
        .grandTotal=${true}
        @ae-grid-pending-change=${describePending}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Edit a customer or a quantity: the change is held until you save.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const edit = async (rowIndex, columnId, text) => {
      await showColumn(grid, columnId);
      grid.focusCell(rowIndex, columnId);
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(part(grid, 'editor-input')).toBeTruthy());
      await retype(text);
      await userEvent.keyboard('{Enter}');
      await grid.whenIdle();
    };
    const total = () => part(grid, 'total-row').textContent;
    const committedTotal = total();

    // An edit is held: the cell shows it, the data and the total do not have it yet.
    await edit(0, 'quantity', '42');
    const held = grid.getCellElement(0, 'quantity');
    await expect(held).toHaveTextContent('42');
    await expect(held).toHaveAttribute('data-pending');
    await expect(held.getAttribute('part')).toContain('cell-pending');
    await expect(grid.getRow(0).data.quantity).toBe(batchRows[0].quantity);
    await expect(total()).toBe(committedTotal);
    await expect(grid.pendingCount).toBe(1);
    await expect(grid.pendingEdits).toEqual([
      { rowId: batchRows[0].id, columnId: 'quantity', oldValue: batchRows[0].quantity, value: 42 },
    ]);

    await edit(1, 'customer', 'Northwind Traders');
    await expect(statusOf(canvasElement)).toHaveTextContent('2 pending changes');

    // Discard: the cells show the data again.
    await userEvent.click(button(canvasElement, 'Discard changes'));
    await showColumn(grid, 'quantity');
    await expect(grid.pendingCount).toBe(0);
    await expect(grid.getCellElement(0, 'quantity')).toHaveTextContent(
      String(batchRows[0].quantity),
    );
    await expect(grid.getCellElement(0, 'quantity')).not.toHaveAttribute('data-pending');
    await expect(statusOf(canvasElement)).toHaveTextContent('No pending changes (discard)');

    // Save: one event carries the batch, and the grid writes it.
    await edit(0, 'quantity', '42');
    await edit(2, 'customer', 'Northwind Traders');
    const committed = nextEvent(grid, 'ae-grid-edits-commit');
    await userEvent.click(button(canvasElement, 'Save changes'));
    const { count, edits } = await committed;
    await grid.whenIdle();
    await expect(count).toBe(2);
    await expect(edits.map((entry) => entry.columnId)).toEqual(['quantity', 'customer']);
    await expect(grid.getRow(0).data.quantity).toBe(42);
    await expect(grid.getRow(2).data.customer).toBe('Northwind Traders');
    await expect(grid.pendingCount).toBe(0);
    await showColumn(grid, 'quantity');
    await expect(grid.getCellElement(0, 'quantity')).not.toHaveAttribute('data-pending');
    await expect(total()).not.toBe(committedTotal);
    await expect(statusOf(canvasElement)).toHaveTextContent('No pending changes (commit)');
    await showColumn(grid, 'customer');
    grid.focusCell(0, 'customer');
  },
};

// ── Richer editors ───────────────────────────────────────────────────────────

/** The "server" of the Assignee column: answers a request for choices from a list. */
const answerEditorOptions = (event) => {
  const { requestId, query } = event.detail;
  const found = ASSIGNEES.filter((name) => name.toLowerCase().includes(query.toLowerCase()));
  event.currentTarget.provideEditorOptions(
    requestId,
    found.map((value) => ({ value })),
  );
  setStatus(event.currentTarget, `Choices asked for “${query}”: ${found.length} sent`);
};

export const RicherEditors = {
  name: 'Richer editors',
  parameters: {
    docs: {
      description: {
        story:
          'More editors, all plain data on `column.editor`. `richSelect` is a searchable dropdown (an ARIA combobox) whose choices can have a description, a group heading and a tone; `optionsFrom` makes the choices depend on another field of the row; `multiple` stores a list and `allowCustom` accepts text that is not a choice; with `asyncOptions` the page supplies the choices for what was typed (`ae-grid-editor-options-request`, answered with `provideEditorOptions()`). A number editor can be a spin button (`spinner`, `precision`), every date editor has a calendar (Alt+ArrowDown or F4), `datetime` and `time` edit instants and times of day, and `checkbox` lets Space toggle the value on the cell.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Tasks with richer editors"
        style="height: 300px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${taskColumns}
        .data=${createTaskRows()}
        @ae-grid-editor-options-request=${answerEditorOptions}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Press Enter on a cell to edit it; type in a dropdown to search it.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const before = createTaskRows();
    const value = (rowIndex, columnId) => grid.getRow(rowIndex).data[columnId];
    const open = async (rowIndex, columnId) => {
      await showColumn(grid, columnId);
      grid.focusCell(rowIndex, columnId);
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(focusedElement()).toBe(part(grid, 'editor-input')));
      return part(grid, 'editor-input');
    };
    const choices = () =>
      parts(grid, 'editor-option').map((option) => option.firstChild.textContent);
    const closed = async () => {
      await waitFor(() => expect(part(grid, 'editor')).toBeNull());
      await grid.whenIdle();
    };
    // Puts text into the editor's field as one input, for a field that starts empty: the
    // testing library keeps its own record of what a reused field held before.
    const enter = (field, text) => {
      field.value = text;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text }));
    };

    // Searchable dropdown: typing filters the choices, Enter takes the active one.
    let input = await open(0, 'country');
    await expect(input).toHaveAttribute('role', 'combobox');
    await retype('swe');
    await waitFor(() => expect(choices()).toEqual(['Sweden']));
    // The focus stays in the field; the active choice is named to assistive technology.
    await waitFor(() =>
      expect(input).toHaveAttribute('aria-activedescendant', part(grid, 'editor-option').id),
    );
    // A choice is named by the text its row shows and described by its group.
    await expect(part(grid, 'editor-option')).toHaveAccessibleName('Sweden SEK');
    await expect(part(grid, 'editor-option')).toHaveAccessibleDescription('Nordic');
    await userEvent.keyboard('{Enter}');
    await closed();
    await expect(value(0, 'country')).toBe('Sweden');

    // Dependent choices: the cities offered are those of the row's country.
    await open(0, 'city');
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(choices()).toEqual(CITIES_BY_COUNTRY.Sweden));
    await retype('goth');
    await waitFor(() => expect(choices()).toEqual(['Gothenburg']));
    await userEvent.keyboard('{Enter}');
    await closed();
    await expect(value(0, 'city')).toBe('Gothenburg');

    // Several values, and text that is not a choice.
    input = await open(0, 'tags');
    await expect(parts(grid, 'editor-chip').map((chip) => chip.textContent)).toEqual(['red']);
    enter(input, 'blue');
    await waitFor(() => expect(choices()).toEqual(['blue']));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(parts(grid, 'editor-chip')).toHaveLength(2));
    enter(input, 'urgent');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(parts(grid, 'editor-chip')).toHaveLength(3));
    await userEvent.keyboard('{Escape}{Enter}');
    await closed();
    await expect(value(0, 'tags')).toEqual(['red', 'blue', 'urgent']);
    await expect(await cellOf(grid, 0, 'tags')).toHaveTextContent('red, blue, urgent');

    // Choices from the page: the editor asks with what was typed, the story answers.
    await open(0, 'assignee');
    await retype('rav');
    await waitFor(() => expect(choices()).toEqual(['Ravi']));
    await expect(statusOf(canvasElement)).toHaveTextContent('Choices asked for “rav”: 1 sent');
    await userEvent.keyboard('{Enter}');
    await closed();
    await expect(value(0, 'assignee')).toBe('Ravi');

    // A spin button: ArrowUp steps one point of percent; the value is rounded to `precision`.
    input = await open(1, 'share');
    await expect(input).toHaveAttribute('role', 'spinbutton');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    await expect(input).toHaveValue('52');
    await userEvent.keyboard('{Enter}');
    await closed();
    await expect(value(1, 'share')).toBeCloseTo(0.52, 6);

    // The calendar: F4 opens it on the cell's day, the arrow keys move, Enter chooses.
    input = await open(1, 'due');
    const calendarButton = part(grid, 'editor-calendar-button');
    await userEvent.keyboard('{F4}');
    await waitFor(() => expect(calendarButton).toHaveAttribute('aria-expanded', 'true'));
    await expect(part(grid, 'editor-calendar')).toHaveAttribute('role', 'dialog');
    await expect(part(grid, 'calendar-title')).toHaveTextContent('March 2024');
    await expect(focusedElement()).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    // The calendar closes and the focus is back in the field, which holds the chosen day.
    await waitFor(() => expect(calendarButton).toHaveAttribute('aria-expanded', 'false'));
    await expect(focusedElement()).toBe(input);
    await expect(input).toHaveValue('2024-03-15');
    await userEvent.keyboard('{Enter}');
    await closed();
    // One week later than 8 March 2024, in the form the cell had.
    await expect(before[1].due).toBe('2024-03-08');
    await expect(value(1, 'due')).toBe('2024-03-15');

    // A checkbox column: Space toggles the value on the cell, no editor opens.
    await showColumn(grid, 'done');
    grid.focusCell(1, 'done');
    await userEvent.keyboard(' ');
    await grid.whenIdle();
    await expect(value(1, 'done')).toBe(false);
    await expect(part(grid, 'editor')).toBeNull();
    await expect(grid.getCellElement(1, 'done').querySelector('[role="img"]')).toHaveAccessibleName(
      'Open',
    );

    grid.scrollToColumn('task');
    await grid.whenIdle();
    grid.focusCell(0, 'task');
  },
};

// ── Cell displays ────────────────────────────────────────────────────────────

const describeCellAction = (event) => {
  const { rowId, columnId, action } = event.detail;
  setStatus(event.currentTarget, `Action “${action}” on ${rowId} (column ${columnId})`);
};

export const CellDisplays = {
  name: 'Cell displays as data',
  parameters: {
    docs: {
      description: {
        story:
          '`column.cell` says how a column shows its values: `link`, `badge`, `progress`, `rating`, `boolean`, `image`, `sparkline` or `button`. It is data, with no HTML and no callbacks, and it changes what is drawn, never what the cell holds: sorting, filtering, copies and exports use the value. A link is made only for `http:`, `https:` and `mailto:` addresses (the fourth project has a `javascript:` address and stays text); an image is loaded from `http(s):` or a small `data:image` URL; a button fires `ae-grid-cell-action` with `{ rowId, columnId, action }`. Enter on a button cell presses the button, and each display has a name for assistive technology.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Projects"
        style="height: 280px;"
        locale="en-US"
        row-id="id"
        .columns=${projectColumns}
        .data=${projectRows}
        @ae-grid-cell-action=${describeCellAction}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Press an Open button, or Enter on its cell.</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const shown = async (rowIndex, columnId, name) =>
      (await cellOf(grid, rowIndex, columnId)).querySelector(`[part~="${name}"]`);

    // A link, only for addresses that are safe to follow.
    const link = await shown(0, 'name', 'cell-link');
    await expect(link).toHaveAttribute('href', projectRows[0].site);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link.getAttribute('rel')).toContain('noopener');
    await expect(await shown(4, 'name', 'cell-link')).toHaveAttribute('href', projectRows[4].site);
    await expect(await shown(3, 'name', 'cell-link')).toBeNull();
    await expect(await cellOf(grid, 3, 'name')).toHaveTextContent('Fleet tracking');

    // Each display says what it shows.
    const badge = await shown(1, 'status', 'cell-badge');
    await expect(badge).toHaveTextContent('blocked');
    await expect(badge).toHaveAttribute('data-tone', 'negative');
    const bar = await shown(1, 'progress', 'cell-progress');
    await expect(bar).toHaveAttribute('role', 'progressbar');
    await expect(bar).toHaveAttribute('aria-valuenow', '15');
    await expect(bar).toHaveAccessibleName('Progress');
    await expect(await shown(0, 'rating', 'cell-rating')).toHaveAccessibleName('3 of 5');
    await expect(await shown(0, 'funded', 'cell-boolean')).toHaveAccessibleName('Funded');
    await expect(await shown(1, 'funded', 'cell-boolean')).toHaveAccessibleName('Not funded');
    const image = await shown(0, 'logo', 'cell-image');
    await expect(image).toHaveAttribute('alt', 'Harbour crane');
    await expect(image.getAttribute('src').startsWith('data:image/png;base64,')).toBe(true);
    await expect(await shown(0, 'trend', 'cell-sparkline')).toHaveAccessibleName(
      'Trend of 5 values: lowest 3, highest 8, latest 6',
    );

    // A button: Enter on its cell presses it and the focus stays on the cell.
    const buttonCell = await cellOf(grid, 2, 'open');
    grid.focusCell(2, 'open');
    await userEvent.keyboard('{Enter}');
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Action “open-project” on p-3 (column open)',
    );
    await expect(focusedElement()).toBe(buttonCell);
    await userEvent.click(await shown(0, 'open', 'cell-button'));
    await expect(statusOf(canvasElement)).toHaveTextContent('Action “open-project” on p-1');

    // The value is untouched: the stars sort as the numbers they stand for.
    await showColumn(grid, 'rating');
    await userEvent.click(headerCell(grid, 'rating'));
    await grid.whenIdle();
    await expect(rowsOnDisplay(grid).map((row) => row.data.rating)).toEqual([1, 2, 3, 4, 4, 5]);
    grid.sort = [];
    await grid.whenIdle();
    await showColumn(grid, 'logo');
    grid.focusCell(0, 'name');
  },
};

// ── Calculated columns ───────────────────────────────────────────────────────

const netOf = (row) => row.price * row.qty * (1 - row.discount);
const describeIssues = (event) =>
  setStatus(
    event.currentTarget,
    event.detail.issues.length === 0
      ? 'Every formula is computed.'
      : `Not computed: ${event.detail.issues.map((issue) => `${issue.columnId} (${issue.code})`).join(', ')}`,
  );

export const CalculatedColumns = {
  name: 'Calculated columns',
  parameters: {
    docs: {
      description: {
        story: `A column with a \`formula\` shows the result of an expression over the other columns of its row: \`[price] * [qty] * (1 - [discount])\`. The formula is data in a small fixed language that the grid parses itself; it is never run as code and can only read columns of its own row. A calculated column sorts, filters, groups, aggregates and exports like any other, is read-only, and is computed again for the rows whose inputs change. A row that cannot be computed shows a marker (\`#DIV/0!\` for a division by zero), and a formula with a mistake is listed in \`grid.formulaIssues\`.

**The work and the memory of formulas are bounded too.** Before a calculated column is computed, the grid estimates from the shape of its formula and the size of the data what the column costs. A column that would take too much work or hold too much text is not computed: its cells show \`#ERROR\` and \`grid.formulaIssues\` lists it with the code \`too-expensive\`. Rows do not wait for calculated columns: they are drawn first and the columns fill in behind them. (The bounds are in the [package README](${README}#limits-and-issues).)`,
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).columns = brokenLineColumns)}
        >
          Use a formula with a mistake
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).columns = lineColumns)}
        >
          Use the right formula
        </ae-button>
      </div>
      <ae-grid
        aria-label="Invoice lines"
        style="height: 360px;"
        locale="en-US"
        row-id="id"
        edit-mode="apply"
        .columns=${lineColumns}
        .data=${createLineRows()}
        .grandTotal=${true}
        @ae-grid-formula-issues=${describeIssues}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Edit a price, a quantity or a discount: Net, Size and Net per piece follow.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const rows = createLineRows();
    const text = async (rowIndex, columnId) => (await cellOf(grid, rowIndex, columnId)).textContent;
    const totalText = () => part(grid, 'total-row').textContent;

    // Every row shows the result of its own formula; formulas may build on one another.
    await expect(await text(0, 'net')).toBe(currency.format(netOf(rows[0])));
    await expect(await text(0, 'size')).toBe('small');
    await expect(await text(6, 'size')).toBe('large');
    await expect(await text(0, 'unit')).toBe(currency.format(netOf(rows[0]) / rows[0].qty));
    // A row that cannot be computed says why.
    const divided = await cellOf(grid, 4, 'unit');
    await expect(divided).toHaveTextContent('#DIV/0!');
    await expect(divided.getAttribute('aria-description')).toBeTruthy();
    // The total row sums the calculated column.
    const sum = (list) => list.reduce((total, row) => total + netOf(row), 0);
    await expect(totalText()).toContain(currency.format(sum(rows)));
    // Your data does not hold the results.
    await expect('net' in grid.getRow(0).data).toBe(false);
    await expect(grid.formulaIssues).toEqual([]);

    // An edit of an input recomputes the cells that read it, and the total.
    await showColumn(grid, 'qty');
    grid.focusCell(0, 'qty');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(part(grid, 'editor-input')).toBeTruthy());
    await retype('50');
    await userEvent.keyboard('{Enter}');
    await grid.whenIdle();
    const edited = rows.map((row, index) => (index === 0 ? { ...row, qty: 50 } : row));
    await expect(await text(0, 'net')).toBe(currency.format(netOf(edited[0])));
    await expect(await text(0, 'size')).toBe('large');
    await expect(totalText()).toContain(currency.format(sum(edited)));

    // A calculated cell opens no editor.
    await showColumn(grid, 'net');
    grid.focusCell(0, 'net');
    await userEvent.keyboard('{F2}');
    await expect(part(grid, 'editor')).toBeNull();

    // It sorts and filters by its results.
    await userEvent.click(headerCell(grid, 'net'));
    await grid.whenIdle();
    await expect(grid.getRow(0).data.item).toBe('Stretch hood');
    grid.sort = [];
    grid.filters = { size: { kind: 'text', op: 'equals', value: 'large' } };
    await grid.whenIdle();
    await expect(grid.filteredRowCount).toBe(edited.filter((row) => netOf(row) >= 500).length);
    grid.filters = {};
    await grid.whenIdle();

    // A formula that names a column that does not exist is reported, with the columns that read it.
    await userEvent.click(button(canvasElement, 'Use a formula with a mistake'));
    await waitFor(() => expect(grid.formulaIssues).toHaveLength(3));
    await expect(
      Object.fromEntries(grid.formulaIssues.map((issue) => [issue.columnId, issue.code])),
    ).toEqual({ net: 'unknown-column', size: 'depends-on-error', unit: 'depends-on-error' });
    await grid.whenIdle();
    await expect(await text(0, 'net')).toBe('#REF!');
    await expect(statusOf(canvasElement)).toHaveTextContent('Not computed: net (unknown-column)');
    await userEvent.click(button(canvasElement, 'Use the right formula'));
    await waitFor(() => expect(grid.formulaIssues).toEqual([]));
    await grid.whenIdle();
    await expect(await text(0, 'net')).toBe(currency.format(netOf(edited[0])));
    await showColumn(grid, 'item');
    grid.focusCell(0, 'item');
  },
};

// ── Advanced filter ──────────────────────────────────────────────────────────

const filterRows = createOrders(200, 35);
const nestedFilter = {
  op: 'and',
  conditions: [
    { column: 'country', kind: 'text', op: 'equals', value: 'Norway' },
    {
      op: 'or',
      conditions: [
        { column: 'total', kind: 'number', op: 'gt', value: 1000 },
        { column: 'status', kind: 'set', values: ['Open'] },
      ],
    },
    { op: 'not', conditions: [{ column: 'paid', kind: 'set', values: [true] }] },
  ],
};
const passesNested = (row) =>
  row.country === 'Norway' && (row.total > 1000 || row.status === 'Open') && row.paid !== true;
const tenIds = filterRows.slice(0, 10).map((row) => row.id);

const describeAdvancedFilter = (event) => {
  const grid = event.currentTarget;
  const { advancedFilter, rowFilter } = event.detail;
  setStatus(
    grid,
    `${grid.filteredRowCount} of ${grid.totalRowCount} rows` +
      (advancedFilter ? ` · advanced filter: ${JSON.stringify(advancedFilter)}` : '') +
      (rowFilter ? ` · row filter: ${rowFilter.mode} ${rowFilter.count} ids` : ''),
  );
};

export const AdvancedFilter = {
  name: 'Advanced filter: bar, builder and rows by id',
  parameters: {
    docs: {
      description: {
        story:
          '`advancedFilter` is one boolean expression over columns, as data: groups joined by `and` or `or` (or negated with `not`) of conditions, each a column filter plus the id of its column. `advanced-filter-bar` adds a bar above the header where the expression can be typed (`country = "Norway" AND total > 500`; Enter applies, a mistake changes nothing and says where it is), and `openAdvancedFilter()` opens a builder with native form controls. The grammar is fixed and parsed, never evaluated as code. A row must pass the advanced filter and every column filter. Top N is a statement about all rows, so it is a column filter only and is refused here. `rowFilter` keeps or leaves out rows by id; it is not part of the view.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).openAdvancedFilter()}
        >
          Open the builder
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).advancedFilter = nestedFilter)}
        >
          Nested groups, as data
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => (gridOf(event).rowFilter = { ids: tenIds })}
        >
          Only ten orders, by id
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => {
            gridOf(event).rowFilter = null;
            gridOf(event).advancedFilter = null;
          }}
        >
          Clear both
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders with an advanced filter"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        advanced-filter-bar
        .columns=${orderColumns}
        .data=${filterRows}
        @ae-grid-filter=${describeAdvancedFilter}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>200 of 200 rows</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const input = part(grid, 'advanced-filter-input');
    const count = (test) => filterRows.filter(test).length;
    const typed = async (expression) => {
      input.focus();
      await retype(expression);
      await userEvent.keyboard('{Enter}');
      await grid.whenIdle();
    };

    // A typed expression becomes the filter; columns are named by id or header.
    await typed('country = "Norway" AND total > 500');
    const both = {
      op: 'and',
      conditions: [
        { column: 'country', kind: 'text', op: 'equals', value: 'Norway' },
        { column: 'total', kind: 'number', op: 'gt', value: 500 },
      ],
    };
    await waitFor(() => expect(grid.advancedFilter).toMatchObject(both));
    await expect(grid.filteredRowCount).toBe(
      count((row) => row.country === 'Norway' && row.total > 500),
    );
    await expect(part(grid, 'advanced-filter-summary')).toHaveTextContent(
      'Country equals "Norway" AND Total > 500',
    );
    // It is part of the view.
    await expect(grid.view.advancedFilter).toMatchObject(both);

    // A mistake changes nothing and says what was expected; Escape puts the filter back.
    await typed('nope = 1');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(part(grid, 'advanced-filter-bar')).toHaveTextContent('Unknown column "nope"');
    await expect(grid.advancedFilter).toMatchObject(both);
    // Top N is a statement about all rows, not a test of one row: it is not an operator here.
    await typed('total top 3');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(grid.advancedFilter).toMatchObject(both);
    await userEvent.keyboard('{Escape}');
    await expect(input).toHaveValue('[Country] = "Norway" AND [Total] > 500');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');

    // The builder edits the same filter with form controls.
    await userEvent.click(button(canvasElement, 'Open the builder'));
    await waitFor(() => expect(part(grid, 'advanced-filter-popup')).toBeTruthy());
    const builder = part(grid, 'advanced-filter-popup');
    await expect(builder).toHaveAttribute('role', 'dialog');
    await expect(builder.querySelectorAll('[aria-label="Column"]')).toHaveLength(2);
    await userEvent.selectOptions(builder.querySelector('[aria-label="Match"]'), 'or');
    const apply = [...builder.querySelectorAll('button')].find(
      (control) => control.textContent.trim() === 'Apply',
    );
    await userEvent.click(apply);
    await waitFor(() => expect(part(grid, 'advanced-filter-popup')).toBeNull());
    await grid.whenIdle();
    await expect(grid.advancedFilter.op).toBe('or');
    await expect(grid.filteredRowCount).toBe(
      count((row) => row.country === 'Norway' || row.total > 500),
    );

    // Nested groups, a list of values and NOT, assigned as data. The bar says it in words.
    await userEvent.click(button(canvasElement, 'Nested groups, as data'));
    await grid.whenIdle();
    await waitFor(() => expect(grid.filteredRowCount).toBe(count(passesNested)));
    await expect(part(grid, 'advanced-filter-summary')).toHaveTextContent('NOT');
    await expect(statusOf(canvasElement)).toHaveTextContent('advanced filter: {"op":"and"');

    // Rows by id, combined with the other filters; then both removed.
    await userEvent.click(button(canvasElement, 'Clear both'));
    await grid.whenIdle();
    await userEvent.click(button(canvasElement, 'Only ten orders, by id'));
    await grid.whenIdle();
    await waitFor(() => expect(grid.filteredRowCount).toBe(10));
    await expect(statusOf(canvasElement)).toHaveTextContent(
      '10 of 200 rows · row filter: include 10 ids',
    );
    await expect('rowFilter' in grid.view).toBe(false);
    await userEvent.click(button(canvasElement, 'Clear both'));
    await grid.whenIdle();
    await waitFor(() => expect(grid.filteredRowCount).toBe(200));
    await expect(grid.advancedFilter).toBeNull();
    grid.focusCell(0, 'customer');
  },
};

// ── Side bar ─────────────────────────────────────────────────────────────────

const sideRows = createOrders(200, 36);

export const SideBar = {
  name: 'Side bar: columns, filters and a pivot built by hand',
  parameters: {
    docs: {
      description: {
        story:
          '`sideBar` adds a region beside the rows with a tab per tool panel. The **Columns** panel has a tree of all columns (Space shows or hides one, Alt+ArrowUp and Alt+ArrowDown move it) and three zones: Row groups writes `group`, Values writes `aggregates`, and Pivot columns writes `pivot`. Adding the first pivot column turns the grouped and aggregated rows into a pivot, and removing the last one brings the rows back. The **Filters** panel has one section per column with the same filter panel as the column menu. Everything goes through the same state and events as the column menu, and the open panel is part of the view.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Orders with a side bar"
        style="height: 520px;"
        locale="en-US"
        row-id="id"
        .columns=${orderColumns}
        .data=${sideRows}
        .sideBar=${{ open: 'columns' }}
        @ae-grid-pivot=${(event) =>
          setStatus(
            event.currentTarget,
            event.detail.pivot
              ? `Pivot: ${JSON.stringify(event.detail.pivot)}`
              : 'No pivot: the rows are shown',
          )}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Choose a column under Row groups, Values and Pivot columns.
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const tab = (panel) =>
      parts(grid, 'side-tab').find((control) => control.dataset.panel === panel);
    const control = (key) => grid.shadowRoot.querySelector(`[data-k="${key}"]`);
    const treeItem = (name) =>
      [...part(grid, 'side-tree').querySelectorAll('[role="treeitem"]')].find(
        (item) => item.textContent.trim() === name,
      );
    const choose = async (key, columnId) => {
      await userEvent.selectOptions(control(key), columnId);
      await grid.whenIdle();
    };

    // The Columns panel is open, as the `sideBar` property says.
    await waitFor(() => expect(part(grid, 'side-panel')).toBeTruthy());
    await expect(tab('columns')).toHaveAttribute('aria-selected', 'true');
    await expect(grid.sideBar).toMatchObject({ open: 'columns', position: 'end' });

    // The tree is one tab stop: the arrow keys move, Space hides and shows a column.
    part(grid, 'side-tree').focus();
    await userEvent.keyboard('{Home}{ArrowDown}');
    await expect(part(grid, 'side-tree').getAttribute('aria-activedescendant')).toBe(
      treeItem('Customer').id,
    );
    await userEvent.keyboard(' ');
    await grid.whenIdle();
    await expect(treeItem('Customer')).toHaveAttribute('aria-checked', 'false');
    await expect(headerCell(grid, 'customer')).toBeUndefined();
    await userEvent.keyboard(' ');
    await grid.whenIdle();
    await expect(treeItem('Customer')).toHaveAttribute('aria-checked', 'true');
    await expect(headerCell(grid, 'customer')).toBeTruthy();

    // Row groups and Values write `group` and `aggregates`.
    await choose('groups:add', 'country');
    await expect(grid.group).toEqual([{ column: 'country' }]);
    await choose('values:add', 'total');
    await expect(grid.aggregates).toEqual({ total: 'sum' });

    // The first pivot column turns what the rows were grouped and aggregated by into a pivot.
    await choose('pivot:add', 'status');
    await waitFor(() =>
      expect(grid.pivot).toEqual({
        rows: [{ column: 'country' }],
        columns: [{ column: 'status' }],
        values: [{ column: 'total', aggregate: 'sum' }],
      }),
    );
    await expect(grid).toHaveAttribute('role', 'treegrid');
    await expect(grid.rowCount).toBe(new Set(sideRows.map((row) => row.country)).size);
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Pivot: {"rows":[{"column":"country"}]',
    );
    // Removing the last pivot column brings the rows back, grouped as before.
    await userEvent.click(control('pivot:remove:status'));
    await waitFor(() => expect(grid.pivot).toBeNull());
    await grid.whenIdle();
    await expect(grid.group).toEqual([{ column: 'country' }]);
    await expect(statusOf(canvasElement)).toHaveTextContent('No pivot: the rows are shown');

    // The Filters panel: one section per column, marked while its column is filtered.
    await userEvent.click(tab('filters'));
    await waitFor(() => expect(parts(grid, 'side-section-head').length).toBeGreaterThan(0));
    await expect(grid.sideBar.open).toBe('filters');
    grid.filters = { country: { kind: 'text', op: 'contains', value: 'nor' } };
    await grid.whenIdle();
    await waitFor(() =>
      expect(
        parts(grid, 'side-section-head').some(
          (head) => head.getAttribute('aria-label') === 'Country, filtered: contains "nor"',
        ),
      ).toBe(true),
    );
    await expect(part(grid, 'side-panel')).toHaveTextContent('1 column filtered');
    const clearAll = [...part(grid, 'side-panel').querySelectorAll('button')].find(
      (item) => item.textContent.trim() === 'Clear all',
    );
    await userEvent.click(clearAll);
    await grid.whenIdle();
    await expect(grid.filters).toEqual({});

    // A tab closes its own panel; the view remembers which panel is open.
    await userEvent.click(tab('filters'));
    await waitFor(() => expect(grid.sideBar.open).toBeNull());
    await expect(grid.view.sideBar).toEqual({ open: null });
    await userEvent.click(tab('columns'));
    await waitFor(() => expect(grid.sideBar.open).toBe('columns'));
    await expect('sideBar' in grid.view).toBe(false);
  },
};

// ── An agent document with tools ─────────────────────────────────────────────

const agentToolsDocument = {
  version: '1',
  root: {
    component: 'ae-grid',
    id: 'quote',
    props: {
      ariaLabel: 'Quote lines',
      locale: 'en-US',
      rowId: 'id',
      grandTotal: true,
      columns: [
        { id: 'item', header: 'Item', width: 170 },
        {
          id: 'state',
          header: 'State',
          width: 120,
          cell: { kind: 'badge', toneMap: { ready: 'positive', waiting: 'warning' } },
        },
        { id: 'price', header: 'Price', type: 'number', width: 100 },
        { id: 'qty', header: 'Qty', type: 'number', width: 80 },
        {
          id: 'net',
          header: 'Net',
          type: 'number',
          width: 120,
          formula: 'ROUND([price] * [qty], 2)',
          aggregate: 'sum',
          format: { kind: 'currency', currency: 'USD' },
        },
        {
          id: 'review',
          header: 'Review',
          width: 110,
          cell: { kind: 'button', label: 'Review', action: 'review-line' },
        },
      ],
      data: [
        { id: 'q-1', item: 'Pallet wrap', state: 'ready', price: 12.5, qty: 40, review: '' },
        { id: 'q-2', item: 'Strapping', state: 'waiting', price: 48, qty: 6, review: '' },
        { id: 'q-3', item: 'Seal tape', state: 'ready', price: 4.9, qty: 75, review: '' },
      ],
      notes: [{ rowId: 'q-2', columnId: 'state', text: 'Waiting for the supplier’s price' }],
      contextMenu: {
        items: [
          'copy',
          'separator',
          { id: 'ask-about-line', label: 'Ask about this line', icon: 'info' },
        ],
      },
    },
    actions: {
      'ae-grid-cell-action': 'review-line',
      'ae-grid-context-menu-action': 'line-menu',
    },
  },
};

export const AgentToolsDocument = {
  name: 'Agent document: formula, displays, notes and a menu',
  parameters: {
    docs: {
      description: {
        story:
          'A model can write these tools too, because they are data: the document below has a calculated column, a badge and a button display, a note and its own cell menu. `renderAgentUi()` from `@aetherui-kit/agent` validates it first; a document’s formulas are read with the grid’s grammar and get a budget of work before anything is drawn. The button and the custom menu item do nothing by themselves: the document maps `ae-grid-cell-action` and `ae-grid-context-menu-action` to actions for the application.',
      },
    },
  },
  render: () => {
    const surface = document.createElement('div');
    surface.dataset.agentSurface = '';
    surface.style.setProperty('--ae-grid-height', '220px');
    // The renderer assigns `data` by reference, so each render gets its own copy.
    renderAgentUi(surface, structuredClone(agentToolsDocument), {
      allowedComponents: ['ae-grid'],
      onAction: (action) =>
        setStatus(
          surface,
          `Action “${action.actionId}”: ${action.detail.id ?? action.detail.action} on ${action.detail.rowId}`,
        ),
    });
    return html`
      <div data-grid-story style=${storyStyle}>
        ${surface}
        <p data-grid-status style=${statusStyle}>
          Press Review, or choose “Ask about this line” in the cell menu.
        </p>
        <textarea
          readonly
          rows="12"
          spellcheck="false"
          aria-label="Agent UI document with tools (JSON)"
          style=${jsonStyle}
          .value=${JSON.stringify(agentToolsDocument, null, 2)}
        ></textarea>
      </div>
    `;
  },
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();

    // The formula is computed and summed, the display and the note are there.
    await expect(await cellOf(grid, 0, 'net')).toHaveTextContent(currency.format(500));
    await expect(part(grid, 'total-row')).toHaveTextContent(currency.format(500 + 288 + 367.5));
    const state = await cellOf(grid, 1, 'state');
    await expect(state.querySelector('[part~="cell-badge"]')).toHaveAttribute(
      'data-tone',
      'warning',
    );
    await expect(state).toHaveAttribute(
      'aria-description',
      'Note: Waiting for the supplier’s price',
    );

    // The button reaches the application as an action.
    await showColumn(grid, 'review');
    grid.focusCell(2, 'review');
    await userEvent.keyboard('{Enter}');
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Action “review-line”: review-line on q-3',
    );

    // So does the custom item of the document's own menu.
    await showColumn(grid, 'item');
    grid.focusCell(1, 'item');
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    await waitFor(() => expect(part(grid, 'context-menu')).toBeTruthy());
    await expect(menuItems(grid, 'context-menu').map((entry) => entry.text)).toEqual([
      'Copy',
      'Ask about this line',
    ]);
    await userEvent.click(menuItem(grid, 'Ask about this line', 'context-menu'));
    await waitFor(() => expect(part(grid, 'context-menu')).toBeNull());
    await expect(statusOf(canvasElement)).toHaveTextContent(
      'Action “line-menu”: ask-about-line on q-2',
    );
  },
};
