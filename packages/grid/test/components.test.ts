import { expect } from '@open-wc/testing';
import { AeGrid as AeGridClass } from '../src/index';
import type {
  AeGrid,
  AeGridColumn,
  AeGridContextMenuActionEventDetail,
  AeGridEditorContext,
  AeGridFilter,
  AeGridFilterContext,
  AeGridHeaderContext,
  AeGridMenuItemContext,
  AeGridOverlayContext,
  AeGridStatusItemContext,
  AeGridToolPanelContext,
} from '../src/index';
import { columnar, headerCells, mount, people, press, root, scrollTo } from './helpers';
import { keyPress, media, pause } from './input';
import type { Person } from './helpers';

// ------------------------------------------------------------------ fixtures

let serial = 0;
/** A name no other test registered: the registry is the page's, so tests must not share names. */
const unique = (stem: string) => `${stem}-${++serial}`;

/** Counts what the grid called, and which elements are live (created and not yet destroyed). */
interface Ledger {
  created: number;
  updated: number;
  destroyed: number;
  live: Set<HTMLElement>;
  contexts: unknown[];
}
const ledger = (): Ledger => ({
  created: 0,
  updated: 0,
  destroyed: 0,
  live: new Set(),
  contexts: [],
});

/** A component that records its lifecycle in a ledger and draws with `draw`. */
function tracked<C extends { element: HTMLElement }>(
  log: Ledger,
  draw: (context: C) => void = () => {},
  more: Record<string, unknown> = {},
) {
  return {
    create(context: C) {
      log.created++;
      log.live.add(context.element);
      log.contexts.push(context);
      draw(context);
      return { serial: log.created };
    },
    update(context: C) {
      log.updated++;
      draw(context);
    },
    destroy(context: C) {
      log.destroyed++;
      log.live.delete(context.element);
    },
    ...more,
  };
}

/** Collect console warnings while `run` runs. */
async function warnings(run: () => Promise<void> | void): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return seen;
}

/**
 * Wait for something the grid does after it is idle (a status report, a request): until `test`
 * holds, at most three seconds. The assertion that follows says what was expected.
 */
async function until(test: () => boolean, ms = 3000): Promise<void> {
  const end = performance.now() + ms;
  while (!test() && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const q = <T extends HTMLElement = HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector<T>(selector);
const qa = (grid: AeGrid, selector: string) => [
  ...root(grid).querySelectorAll<HTMLElement>(selector),
];
const has = (grid: AeGrid, selector: string) => root(grid).querySelector(selector) !== null;
const active = (grid: AeGrid) => root(grid).activeElement as HTMLElement | null;

const COLUMNS: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'amount', header: 'Amount', type: 'number', width: 110 },
  { id: 'joined', header: 'Joined', type: 'date', width: 130 },
  { id: 'active', header: 'Active', type: 'boolean', width: 90 },
  { id: 'city', header: 'City', width: 110 },
];
const withColumn = (id: string, keys: Partial<AeGridColumn>): AeGridColumn[] =>
  COLUMNS.map((column) => (column.id === id ? { ...column, ...keys } : column));

/** A text editor made of one input. */
function inputEditor(log: Ledger, more: Record<string, unknown> = {}) {
  return tracked<AeGridEditorContext>(
    log,
    (context) => {
      let input = context.element.querySelector('input');
      if (!input) {
        input = document.createElement('input');
        input.setAttribute('aria-label', context.header);
        context.element.appendChild(input);
        input.value = context.typed ?? (context.value === null ? '' : String(context.value));
      }
    },
    {
      value: (context: AeGridEditorContext) =>
        (context.element.querySelector('input') as HTMLInputElement).value,
      ...more,
    },
  );
}

const editorInput = (grid: AeGrid) => q<HTMLInputElement>(grid, '[part="editor-custom"] input');

/** A filter panel with one button per city; each applies an `equals` text filter. */
function cityFilter(log: Ledger) {
  return tracked<AeGridFilterContext>(log, (context) => {
    if (!context.element.firstChild) {
      for (const city of ['Oslo', 'Lima']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = city;
        button.addEventListener('click', () =>
          context.apply({ city }, { kind: 'text', op: 'equals', value: city }),
        );
        context.element.appendChild(button);
      }
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.textContent = 'All';
      clear.addEventListener('click', () => context.clear());
      context.element.appendChild(clear);
    }
    // Brought up to date in place: the focused button stays.
    for (const button of context.element.querySelectorAll('button')) {
      if (button.textContent === 'All') continue;
      button.setAttribute(
        'aria-pressed',
        String((context.model as { city?: string } | null)?.city === button.textContent),
      );
    }
  });
}

const filterPopup = (grid: AeGrid) => q(grid, '[part~="filter-popup"]');

describe('ae-grid components', () => {
  // ---------------------------------------------------------------- registration

  describe('registration', () => {
    it('registers, replaces and removes by name under the rules of registerCellRenderer', () => {
      const statics = [
        AeGridClass.registerCellEditor,
        AeGridClass.registerFilter,
        AeGridClass.registerHeader,
        AeGridClass.registerToolPanel,
        AeGridClass.registerStatusItem,
        AeGridClass.registerMenuItem,
        AeGridClass.registerOverlay,
      ] as unknown as Array<(name: unknown, definition: unknown) => boolean>;
      for (const register of statics) {
        const name = unique('reg');
        const definition = { create() {}, value: () => null };
        expect(register(name, definition)).to.equal(true);
        expect(register(name, { ...definition })).to.equal(true);
        expect(register(name, null)).to.equal(true);
        expect(register(name, null)).to.equal(false);
        expect(register('', definition)).to.equal(false);
        expect(register('x'.repeat(101), definition)).to.equal(false);
        expect(register(7, definition)).to.equal(false);
        expect(register(unique('reg'), () => {})).to.equal(false);
        expect(register(unique('reg'), { update() {} })).to.equal(false);
        expect(register(unique('reg'), 'create')).to.equal(false);
      }
      // An editor without value() cannot commit anything.
      expect(
        (AeGridClass.registerCellEditor as unknown as (n: string, d: unknown) => boolean)(
          unique('reg'),
          { create() {} },
        ),
      ).to.equal(false);
    });

    it('has a switch per kind that only `true` turns on, and no attribute for any', async () => {
      const grid = await mount({ columns: COLUMNS, data: people(5), rowId: 'id' });
      const names = [
        'allowCustomEditors',
        'allowCustomFilters',
        'allowCustomHeaders',
        'allowCustomToolPanels',
        'allowCustomStatusItems',
        'allowCustomMenuItems',
        'allowCustomOverlays',
      ];
      const bag = grid as unknown as Record<string, unknown>;
      for (const name of names) {
        expect(bag[name], name).to.equal(false);
        for (const value of ['true', 1, {}, [], 'yes']) {
          bag[name] = value;
          expect(bag[name], `${name} = ${String(value)}`).to.equal(false);
        }
        const attribute = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
        grid.setAttribute(attribute, '');
        grid.setAttribute(name.toLowerCase(), 'true');
        await grid.updateComplete;
        expect(bag[name], `${name} from an attribute`).to.equal(false);
        bag[name] = true;
        expect(bag[name]).to.equal(true);
        bag[name] = false;
        expect(bag[name]).to.equal(false);
      }
      expect((AeGridClass.observedAttributes as string[]).some((a) => /custom/i.test(a))).to.equal(
        false,
      );
    });
  });

  // ---------------------------------------------------------------- cell editor

  describe('cell editor', () => {
    it('opens in the cell, takes the focus, commits its value through the edit path and returns the focus', async () => {
      const log = ledger();
      const name = unique('editor');
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const data = people(20);
      const grid = await mount({
        columns: withColumn('city', {
          editable: true,
          editor: { kind: 'custom', name, params: { a: 1 } },
        }),
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
      });
      const edits: unknown[] = [];
      grid.addEventListener('ae-grid-cell-edit', (event) =>
        edits.push((event as CustomEvent).detail),
      );
      grid.focusCell(2, 'city');
      expect(press(grid, 'Enter')).to.equal(false);
      const input = editorInput(grid) as HTMLInputElement;
      expect(input.value).to.equal(data[2].city);
      expect(active(grid) === input, 'focus is in the component').to.equal(true);
      const box = q(grid, '[part="editor"]') as HTMLElement;
      expect(box.parentElement === grid.getCellElement(2, 'city')).to.equal(true);
      const group = q(grid, '[part="editor-custom"]') as HTMLElement;
      expect(group.getAttribute('role')).to.equal('group');
      expect(group.getAttribute('aria-label')).to.equal('City');
      const context = log.contexts[0] as AeGridEditorContext;
      expect(context.params).to.deep.equal({ a: 1 });
      expect(context.rowId).to.equal('p2');
      expect(context.columnId).to.equal('city');
      expect(context.typed).to.equal(null);
      expect(context.grid === grid).to.equal(true);
      await expect(grid).to.be.accessible();

      input.value = 'Bergen';
      press(grid, 'Enter');
      expect(data[2].city).to.equal('Bergen');
      expect(edits).to.deep.equal(
        [
          {
            rowId: 'p2',
            rowIndex: 2,
            columnId: 'city',
            oldValue: 'Pune',
            newValue: 'Bergen',
            source: 'user',
          },
        ].map((e) => ({ ...e, oldValue: (edits[0] as { oldValue: unknown }).oldValue })),
      );
      expect(has(grid, '[part="editor"]')).to.equal(false);
      // Enter moves down, as with any editor; the focus is on a cell again.
      expect(active(grid) === grid.getCellElement(3, 'city')).to.equal(true);
      expect(log.created).to.equal(1);
      expect(log.destroyed).to.equal(1);
      // One undo step.
      expect(grid.undo()).to.equal(true);
      expect(data[2].city).to.not.equal('Bergen');
    });

    it('starts from the typed character, cancels on Escape and commits on Tab', async () => {
      const log = ledger();
      const name = unique('editor');
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const data = people(10);
      const before = data[1].name;
      const grid = await mount({
        columns: withColumn('name', { editable: true, editor: { kind: 'custom', name } }),
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
      });
      grid.focusCell(1, 'name');
      press(grid, 'x');
      expect((log.contexts[0] as AeGridEditorContext).typed).to.equal('x');
      expect((editorInput(grid) as HTMLInputElement).value).to.equal('x');
      press(grid, 'Escape');
      expect(data[1].name).to.equal(before);
      expect(active(grid) === grid.getCellElement(1, 'name')).to.equal(true);
      expect(log.destroyed).to.equal(1);

      press(grid, 'F2');
      (editorInput(grid) as HTMLInputElement).value = 'Tabbed';
      press(grid, 'Tab');
      expect(data[1].name).to.equal('Tabbed');
      // Tab goes on to the next editable cell and opens its editor, as with any editor.
      const next = editorInput(grid) as HTMLInputElement;
      expect(next.closest('[role="gridcell"]') === grid.getCellElement(2, 'name')).to.equal(true);
      expect(active(grid) === next).to.equal(true);
      expect(log.created).to.equal(3);
      expect(log.destroyed).to.equal(2);
      press(grid, 'Escape');
      expect(log.destroyed).to.equal(3);
      expect(active(grid) === grid.getCellElement(2, 'name')).to.equal(true);
    });
  });

  // ---------------------------------------------------------------- filter

  describe('filter', () => {
    it('draws the panel, filters by the built-in filter it applies, and round-trips in the view', async () => {
      const log = ledger();
      const name = unique('filter');
      AeGridClass.registerFilter(name, cityFilter(log));
      const data = people(300);
      const columns = withColumn('city', { filterPanel: { kind: 'custom', name } });
      const grid = await mount({ columns, data, rowId: 'id', allowCustomFilters: true });
      grid.openColumnFilter('city');
      const popup = filterPopup(grid) as HTMLElement;
      const body = popup.querySelector('[part="filter-custom"]') as HTMLElement;
      const buttons = [...body.querySelectorAll('button')];
      expect(buttons.map((b) => b.textContent)).to.deep.equal(['Oslo', 'Lima', 'All']);
      expect(active(grid) === buttons[0], 'focus is in the panel').to.equal(true);
      await expect(grid).to.be.accessible();

      buttons[0].click();
      await grid.whenIdle();
      const expected: AeGridFilter = {
        kind: 'custom',
        name,
        model: { city: 'Oslo' },
        filter: { kind: 'text', op: 'equals', value: 'Oslo' },
      };
      expect(grid.filters).to.deep.equal({ city: expected });
      const oslo = data.filter((person) => person.city === 'Oslo').map((person) => person.id);
      expect(grid.getRowIds()).to.deep.equal(oslo);
      // The component is told about the filter it applied.
      expect(body.querySelector('button')?.getAttribute('aria-pressed')).to.equal('true');

      // The view is plain JSON, and another grid without the switch shows the same rows.
      const view = JSON.parse(JSON.stringify(grid.view)) as AeGrid['view'];
      expect(view.filters).to.deep.equal({ city: expected });
      const created = log.created;
      const other = await mount({ columns, data, rowId: 'id' });
      other.view = view;
      await other.whenIdle();
      expect(other.getRowIds()).to.deep.equal(oslo);
      expect(other.view.filters).to.deep.equal({ city: expected });
      expect(log.created, 'no code ran in the other grid').to.equal(created);

      // Escape closes; the focus returns to the header, and the component is destroyed.
      press(grid, 'Escape');
      expect(filterPopup(grid) === null).to.equal(true);
      expect(active(grid) === headerCells(grid)[5]).to.equal(true);
      expect(log.destroyed).to.equal(log.created);
    });
  });

  // ---------------------------------------------------------------- header

  describe('header', () => {
    it('replaces the header text, follows the sort and keeps the header’s own behaviour', async () => {
      const log = ledger();
      const name = unique('header');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(log, (context) => {
          context.element.textContent = `${context.header.toUpperCase()}${
            context.sort ? ` ${context.sort.direction}` : ''
          }${context.filtered ? ' filtered' : ''}`;
        }),
      );
      const grid = await mount({
        columns: withColumn('name', { headerCell: { kind: 'custom', name } }),
        data: people(50),
        rowId: 'id',
        allowCustomHeaders: true,
      });
      const header = headerCells(grid)[1];
      const custom = header.querySelector('[part="header-custom"]') as HTMLElement;
      expect(custom.textContent).to.equal('NAME');
      const label = header.querySelector('[part="header-label"]') as HTMLElement;
      expect(getComputedStyle(label).display).to.equal('none');
      expect(header.getAttribute('aria-label')).to.equal('Name');
      expect(header.querySelector('[part="header-menu-button"]') !== null).to.equal(true);
      await expect(grid).to.be.accessible();

      // Enter on the header sorts, as on any header; the component is updated, not rebuilt.
      grid.focusCell(-1, 'name');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(header.getAttribute('aria-sort')).to.equal('ascending');
      expect(custom.textContent).to.equal('NAME asc');
      expect(log.created).to.equal(1);
      grid.filters = { name: { kind: 'text', op: 'contains', value: 'a' } };
      await grid.whenIdle();
      expect(custom.textContent).to.equal('NAME asc filtered');
      expect(active(grid) === header).to.equal(true);
    });
  });

  // ---------------------------------------------------------------- tool panel

  describe('tool panel', () => {
    it('adds a tab to the side bar and shows the panel in the tab panel', async () => {
      const log = ledger();
      const name = unique('panel');
      AeGridClass.registerToolPanel(
        name,
        tracked<AeGridToolPanelContext>(log, (context) => {
          if (!context.element.firstChild) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Close me';
            button.addEventListener('click', () => context.close());
            context.element.appendChild(button);
          }
        }),
      );
      const grid = await mount({
        columns: COLUMNS,
        data: people(20),
        rowId: 'id',
        allowCustomToolPanels: true,
        sideBar: { panels: ['columns', { kind: 'custom', name, label: 'Audit' }], open: name },
      });
      const tabs = qa(grid, '[role="tab"]');
      expect(tabs.map((tab) => tab.textContent)).to.deep.equal(['Columns', 'Audit']);
      expect(tabs[1].getAttribute('aria-selected')).to.equal('true');
      const panel = q(grid, '[role="tabpanel"]') as HTMLElement;
      expect(panel.getAttribute('aria-labelledby')).to.equal(tabs[1].id);
      const custom = panel.querySelector('[part="side-custom"]') as HTMLElement;
      expect(custom.textContent).to.equal('Close me');
      expect(log.created).to.equal(1);
      expect(grid.sideBar).to.deep.equal({
        panels: ['columns', { kind: 'custom', name, label: 'Audit' }],
        open: name,
        position: 'end',
      });
      await expect(grid).to.be.accessible();
      // The component closes itself: the focus goes to its tab.
      (custom.querySelector('button') as HTMLElement).click();
      expect(has(grid, '[part="side-custom"]')).to.equal(false);
      expect(active(grid) === qa(grid, '[role="tab"]')[1]).to.equal(true);
      expect(log.destroyed).to.equal(1);
      expect(grid.view.sideBar).to.deep.equal({ open: null });
    });
  });

  // ---------------------------------------------------------------- status items

  describe('status items', () => {
    it('shows custom items in the status bar and keeps them up to date', async () => {
      const log = ledger();
      const name = unique('status');
      AeGridClass.registerStatusItem(
        name,
        tracked<AeGridStatusItemContext>(log, (context) => {
          context.element.textContent = `rows ${context.status.filteredRowCount}`;
        }),
      );
      const grid = await mount({
        columns: COLUMNS,
        data: people(40),
        rowId: 'id',
        statusBar: true,
        allowCustomStatusItems: true,
        statusItems: [{ kind: 'custom', name, align: 'start' }],
      });
      const bar = q(grid, '[part="status-bar"]') as HTMLElement;
      const item = bar.querySelector('[part~="status-custom"]') as HTMLElement;
      expect(item.textContent).to.equal('rows 40');
      expect(item.closest('[role="gridcell"]') !== null).to.equal(true);
      expect(item.closest('[role="row"]')?.getAttribute('part')).to.equal('status-items');
      expect(grid.statusItems).to.deep.equal([{ kind: 'custom', name, align: 'start' }]);
      await expect(grid).to.be.accessible();
      grid.quickFilter = 'oslo';
      await grid.whenIdle();
      await until(() => item.textContent === `rows ${grid.filteredRowCount}`);
      expect(grid.filteredRowCount).to.be.lessThan(40);
      expect(item.textContent).to.equal(`rows ${grid.filteredRowCount}`);
      expect(log.created).to.equal(1);
    });
  });

  // ---------------------------------------------------------------- menu item

  describe('menu item', () => {
    it('draws the content of a context menu item and still chooses it by Enter', async () => {
      const log = ledger();
      const name = unique('menu');
      AeGridClass.registerMenuItem(
        name,
        tracked<AeGridMenuItemContext>(log, (context) => {
          context.element.textContent = `★ ${context.label} ${String(context.target.rowId)}`;
        }),
      );
      const grid = await mount({
        columns: COLUMNS,
        data: people(20),
        rowId: 'id',
        allowCustomMenuItems: true,
        contextMenu: {
          items: ['copy', { id: 'rate', label: 'Rate', content: { kind: 'custom', name } }],
        },
      });
      const chosen: AeGridContextMenuActionEventDetail[] = [];
      grid.addEventListener('ae-grid-context-menu-action', (event) =>
        chosen.push((event as CustomEvent<AeGridContextMenuActionEventDetail>).detail),
      );
      expect(grid.openContextMenu(3, 'name')).to.equal(true);
      const items = qa(grid, '[part~="context-menu"] [role="menuitem"]');
      expect(items.length).to.equal(2);
      expect(items[1].getAttribute('aria-label')).to.equal('Rate');
      expect((items[1].querySelector('[part="menu-custom"]') as HTMLElement).textContent).to.equal(
        '★ Rate p3',
      );
      await expect(grid).to.be.accessible();
      press(grid, 'ArrowDown');
      expect(active(grid) === items[1]).to.equal(true);
      press(grid, 'Enter');
      expect(chosen.map((detail) => [detail.id, detail.builtIn, detail.rowId])).to.deep.equal([
        ['rate', false, 'p3'],
      ]);
      expect(has(grid, '[part~="context-menu"]')).to.equal(false);
      expect(active(grid) === grid.getCellElement(3, 'name')).to.equal(true);
      expect(log.created).to.equal(1);
      expect(log.destroyed).to.equal(1);
    });
  });

  // ---------------------------------------------------------------- overlays

  describe('overlays', () => {
    it('replaces the loading and the empty state', async () => {
      const log = ledger();
      const name = unique('overlay');
      AeGridClass.registerOverlay(
        name,
        tracked<AeGridOverlayContext>(log, (context) => {
          context.element.textContent = `${context.state}${context.filtered ? ' (filtered)' : ''}`;
        }),
      );
      const grid = await mount({
        columns: COLUMNS,
        data: people(20),
        rowId: 'id',
        allowCustomOverlays: true,
        overlays: { loading: { kind: 'custom', name }, empty: { kind: 'custom', name } },
      });
      expect(has(grid, '[part="overlay-custom"]')).to.equal(false);
      // Nothing was created while the first rows were worked out.
      expect(log.created).to.equal(0);
      const before = log.created;
      grid.loading = true;
      await grid.whenIdle();
      const custom = q(grid, '[part="overlay-custom"]') as HTMLElement;
      expect(custom.textContent).to.equal('loading');
      expect(getComputedStyle(q(grid, '[part="loading"]') as HTMLElement).display).to.equal('none');
      await expect(grid).to.be.accessible();
      grid.loading = false;
      await grid.whenIdle();
      expect(has(grid, '[part="overlay-custom"]')).to.equal(false);
      expect(log.created).to.equal(before + 1);
      expect(log.destroyed).to.equal(before + 1);
      grid.quickFilter = 'no such text anywhere';
      await grid.whenIdle();
      expect((q(grid, '[part="overlay-custom"]') as HTMLElement).textContent).to.equal(
        'empty (filtered)',
      );
      expect(getComputedStyle(q(grid, '[part="empty"]') as HTMLElement).display).to.equal('none');
      await expect(grid).to.be.accessible();
      expect(grid.overlays).to.deep.equal({
        loading: { kind: 'custom', name },
        empty: { kind: 'custom', name },
      });
    });
  });

  // ---------------------------------------------------------------- more of each kind

  describe('cell editor: values, rules and focus', () => {
    it('holds the value to the rules of the column, shows why and stays open', async () => {
      const name = unique('editor');
      let next: unknown = 0;
      AeGridClass.registerCellEditor(name, {
        create(context: AeGridEditorContext) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'pick';
          context.element.appendChild(button);
        },
        value: () => next,
      });
      const data = people(10);
      const grid = await mount({
        columns: withColumn('amount', {
          editable: true,
          editor: { kind: 'custom', name, min: 0, max: 100 },
        }),
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
      });
      const open = () => {
        grid.focusCell(4, 'amount');
        press(grid, 'Enter');
      };
      // A number is stored as a number.
      next = data[4].amount;
      open();
      next = 12.5;
      press(grid, 'Enter');
      expect(data[4].amount).to.equal(12.5);
      // Beyond the column's `max`: refused with the editor's message, and the editor stays.
      next = 12.5;
      open();
      next = 500;
      press(grid, 'Enter');
      expect(data[4].amount).to.equal(12.5);
      const message = q(grid, '[part="editor-message"]') as HTMLElement;
      expect(message.hidden).to.equal(false);
      expect((message.textContent ?? '').length).to.be.greaterThan(0);
      expect(has(grid, '[part="editor-custom"]')).to.equal(true);
      // Something no cell can hold.
      next = { not: 'a value' };
      press(grid, 'Enter');
      expect(message.textContent).to.equal('The editor returned a value this cell cannot hold');
      expect(data[4].amount).to.equal(12.5);
      // A value the editor accepts closes it; null empties the cell.
      next = null;
      press(grid, 'Enter');
      expect(has(grid, '[part="editor"]')).to.equal(false);
      expect(data[4].amount).to.equal(null);
      // An untouched editor commits nothing.
      const edits: unknown[] = [];
      grid.addEventListener('ae-grid-cell-edit', (event) => edits.push(event));
      next = data[2].amount;
      grid.focusCell(2, 'amount');
      press(grid, 'Enter');
      press(grid, 'Enter');
      expect(edits.length).to.equal(0);
    });

    it('gives commit() and cancel() to the component and ignores them inside create', async () => {
      const name = unique('editor');
      let context: AeGridEditorContext | null = null;
      let value = 'x';
      AeGridClass.registerCellEditor(name, {
        create(given: AeGridEditorContext) {
          context = given;
          // Committing while the editor is being opened does nothing.
          given.commit();
          given.cancel();
          const button = document.createElement('button');
          button.type = 'button';
          given.element.appendChild(button);
        },
        value: () => value,
      });
      const data = people(6);
      const grid = await mount({
        columns: withColumn('city', { editable: true, editor: { kind: 'custom', name } }),
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
      });
      value = data[0].city;
      grid.focusCell(0, 'city');
      press(grid, 'F2');
      expect(has(grid, '[part="editor-custom"]'), 'still open after create').to.equal(true);
      value = 'Rome';
      (context as unknown as AeGridEditorContext).commit();
      expect(data[0].city).to.equal('Rome');
      expect(has(grid, '[part="editor"]')).to.equal(false);
      expect(active(grid) === grid.getCellElement(0, 'city')).to.equal(true);
      // After the editor is gone the functions do nothing.
      value = 'Late';
      (context as unknown as AeGridEditorContext).commit();
      expect(data[0].city).to.equal('Rome');
      press(grid, 'F2');
      value = 'Never';
      (context as unknown as AeGridEditorContext).cancel();
      expect(data[0].city).to.equal('Rome');
      expect(has(grid, '[part="editor"]')).to.equal(false);
      expect(active(grid) === grid.getCellElement(0, 'city')).to.equal(true);
    });

    it('uses the component’s focus(), commits when the focus leaves, and updates when the value changes under it', async () => {
      const log = ledger();
      const name = unique('editor');
      let focusCalls = 0;
      AeGridClass.registerCellEditor(
        name,
        inputEditor(log, {
          focus(context: AeGridEditorContext) {
            focusCalls++;
            (context.element.querySelector('input') as HTMLElement).focus();
          },
          update(context: AeGridEditorContext) {
            log.updated++;
            (context.element.querySelector('input') as HTMLInputElement).value = String(
              context.value,
            );
          },
        }),
      );
      const data = people(10);
      const grid = await mount({
        columns: withColumn('city', { editable: true, editor: { kind: 'custom', name } }),
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
      });
      grid.focusCell(1, 'city');
      press(grid, 'Enter');
      expect(focusCalls).to.equal(1);
      expect(active(grid) === editorInput(grid)).to.equal(true);
      // The value of the cell changes from code while the editor is open.
      grid.applyEdits([{ rowId: 'p1', columnId: 'city', value: 'Quito' }]);
      await grid.whenIdle();
      expect(log.updated).to.equal(1);
      expect((editorInput(grid) as HTMLInputElement).value).to.equal('Quito');
      // Focus leaves the grid: the editor commits, like any editor.
      (editorInput(grid) as HTMLInputElement).value = 'Cusco';
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      expect(data[1].city).to.equal('Cusco');
      expect(has(grid, '[part="editor"]')).to.equal(false);
      outside.remove();
      expect(log.created).to.equal(log.destroyed);
    });

    it('stages into a batch, and a paste or a fill of the column still follows its rules', async () => {
      const log = ledger();
      const name = unique('editor');
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const data = people(10);
      const before = data[0].city;
      const grid = await mount({
        columns: withColumn('city', {
          editable: true,
          editor: { kind: 'custom', name, maxLength: 5 },
        }),
        data,
        rowId: 'id',
        editMode: 'apply',
        editBatch: true,
        allowCustomEditors: true,
      });
      grid.focusCell(0, 'city');
      press(grid, 'Enter');
      (editorInput(grid) as HTMLInputElement).value = 'Abc';
      press(grid, 'Enter');
      expect(data[0].city, 'staged, not written').to.equal(before);
      expect(grid.pendingCount).to.equal(1);
      expect((grid.getCellElement(0, 'city') as HTMLElement).textContent).to.equal('Abc');
      expect(grid.commitEdits().committed).to.equal(1);
      expect(data[0].city).to.equal('Abc');
      // Too long for the column: a paste is refused by the same rule the editor is held to.
      grid.editBatch = false;
      grid.focusCell(1, 'city');
      const pasted = grid.paste('Far too long');
      expect(pasted?.applied).to.equal(0);
      expect(pasted?.rejected.length).to.equal(1);
    });
  });

  describe('filter: more', () => {
    it('follows a filter set elsewhere, clears, and is the one panel of the Filters tool panel too', async () => {
      const log = ledger();
      const name = unique('filter');
      AeGridClass.registerFilter(name, cityFilter(log));
      const data = people(200);
      const columns = withColumn('city', { filterPanel: { kind: 'custom', name } });
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        allowCustomFilters: true,
        filterRow: true,
        sideBar: { open: 'filters' },
      });
      // The section of the Filters tool panel holds the component.
      const heads = qa(grid, '[part="side-section-head"]');
      const head = heads.find((el) => (el.textContent ?? '').includes('City')) as HTMLElement;
      head.click();
      const body = q(grid, '[part="side-section"] [part="filter-custom"]') as HTMLElement;
      const lima = [...body.querySelectorAll('button')][1];
      lima.click();
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((person) => person.city === 'Lima').map((person) => person.id),
      );
      expect(lima.getAttribute('aria-pressed')).to.equal('true');
      // The header says how the column is filtered, in the words of the built-in filter.
      const header = headerCells(grid)[5];
      const described = q(grid, `#${header.getAttribute('aria-describedby')}`) as HTMLElement;
      expect(described.textContent).to.contain('Lima');
      // The filter row shows it in words (it is edited in the panel).
      expect((header.querySelector('.filter-cell') as HTMLElement).textContent).to.contain('Lima');
      // Another filter arrives from code: the open component is updated with it.
      const updates = log.updated;
      grid.filters = {
        city: {
          kind: 'custom',
          name,
          model: { city: 'Oslo' },
          filter: { kind: 'set', values: ['Oslo'] },
        },
      };
      await grid.whenIdle();
      expect(log.updated).to.be.greaterThan(updates);
      expect(body.querySelector('button')?.getAttribute('aria-pressed')).to.equal('true');
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((person) => person.city === 'Oslo').map((person) => person.id),
      );
      // A built-in filter set from code: the component gets it as `filter`, with no model.
      grid.filters = { city: { kind: 'text', op: 'startsWith', value: 'P' } };
      await grid.whenIdle();
      const context = log.contexts[log.contexts.length - 1] as AeGridFilterContext;
      expect(context.model).to.equal(null);
      expect(context.filter).to.deep.equal({ kind: 'text', op: 'startsWith', value: 'P' });
      // clear()
      ([...body.querySelectorAll('button')][2] as HTMLElement).click();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(200);
      // Closing the section destroys the component.
      head.click();
      expect(log.created).to.equal(log.destroyed);
      await expect(grid).to.be.accessible();
    });

    it('keeps hostile custom filters as data or as "no rows", and never throws', async () => {
      const name = unique('filter');
      const columns = withColumn('city', { filterPanel: { kind: 'custom', name } });
      const data = people(60);
      const grid = await mount({ columns, data, rowId: 'id', allowCustomFilters: true });
      const cyclic: Record<string, unknown> = { a: 1 };
      cyclic.self = cyclic;
      let deep: unknown = 1;
      for (let i = 0; i < 40; i++) deep = { deep };
      const good = { kind: 'text', op: 'equals', value: 'Oslo' };
      const hostile: unknown[] = [
        { kind: 'custom' },
        { kind: 'custom', name: 7, filter: good },
        { kind: 'custom', name: '', filter: good },
        { kind: 'custom', name: 'x'.repeat(101), filter: good },
        { kind: 'custom', name, model: {} },
        { kind: 'custom', name, model: {}, filter: null },
        { kind: 'custom', name, model: {}, filter: { kind: 'custom', name, filter: good } },
        { kind: 'custom', name, model: {}, filter: { kind: 'invalid' } },
        { kind: 'custom', name, model: {}, filter: { kind: 'text', op: 'explode' } },
        { kind: 'custom', name, model: cyclic, filter: good },
        { kind: 'custom', name, model: deep, filter: good },
        { kind: 'custom', name, model: 'x'.repeat(20_000), filter: good },
        { kind: 'custom', name, model: Array.from({ length: 5000 }, () => 1), filter: good },
        { kind: 'custom', name, model: () => 1, filter: good },
        { kind: 'custom', name, model: new Date(), filter: good },
      ];
      const seen = await warnings(async () => {
        for (const entry of hostile) {
          grid.filters = { city: entry as AeGridFilter };
          await grid.whenIdle();
          expect(grid.filters, `hostile filter ${hostile.indexOf(entry)}`).to.deep.equal({
            city: { kind: 'invalid' },
          });
          expect(grid.rowCount).to.equal(0);
        }
      });
      expect(seen.length).to.be.greaterThan(0);
      // Members that are not data are dropped from a model that is otherwise fine.
      const proto = JSON.parse('{"__proto__": {"polluted": true}, "city": "Oslo"}') as unknown;
      grid.filters = { city: { kind: 'custom', name, model: proto, filter: good } as AeGridFilter };
      await grid.whenIdle();
      expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
      const kept = grid.filters.city as { model: Record<string, unknown> };
      expect(kept.model.city).to.equal('Oslo');
      expect(grid.rowCount).to.equal(data.filter((person) => person.city === 'Oslo').length);
      // A custom filter is a column filter: not a rule, not half of a compound, not a leaf of
      // the advanced filter.
      grid.filters = {
        city: {
          kind: 'compound',
          join: 'and',
          conditions: [{ kind: 'custom', name, model: 1, filter: good }, good],
        } as unknown as AeGridFilter,
      };
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ city: { kind: 'invalid' } });
      grid.filters = {};
      grid.advancedFilter = {
        column: 'city',
        kind: 'custom',
        name,
        model: 1,
        filter: good,
      } as unknown as AeGrid['advancedFilter'];
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(0);
    });

    it('filters by every kind of built-in filter a component can name, exactly as that filter alone', async () => {
      const name = unique('filter');
      AeGridClass.registerFilter(name, { create() {} });
      const data = people(400);
      const column = (id: string) => withColumn(id, { filterPanel: { kind: 'custom', name } });
      const cases: Array<[string, AeGridFilter]> = [
        ['city', { kind: 'text', op: 'startsWith', value: 'L' }],
        ['amount', { kind: 'number', op: 'between', value: 10, valueTo: 60 }],
        ['amount', { kind: 'number', op: 'top', value: 7 }],
        ['amount', { kind: 'number', op: 'bottom', value: 5 }],
        ['joined', { kind: 'date', op: 'after', value: '2021-06-01' }],
        ['city', { kind: 'set', values: ['Oslo', 'Pune'] }],
        ['active', { kind: 'set', values: [true] }],
        [
          'name',
          {
            kind: 'compound',
            join: 'or',
            conditions: [
              { kind: 'text', op: 'contains', value: 'a' },
              { kind: 'text', op: 'endsWith', value: 'n' },
            ],
          },
        ],
      ];
      for (const [id, filter] of cases) {
        const label = `${id} ${JSON.stringify(filter)}`;
        const plain = await mount({ columns: COLUMNS, data, rowId: 'id' });
        plain.filters = { [id]: filter };
        await plain.whenIdle();
        expect(plain.filters[id], label).to.deep.equal(filter);
        const reference = plain.getRowIds();
        // The filter is a real one: it keeps some rows and leaves some out.
        expect(reference.length, label).to.be.greaterThan(0);
        expect(reference.length, label).to.be.lessThan(400);
        plain.remove();
        for (const allowed of [true, false]) {
          const grid = await mount({
            columns: column(id),
            data,
            rowId: 'id',
            allowCustomFilters: allowed,
          });
          const custom = { kind: 'custom', name, model: { any: 'state' }, filter } as AeGridFilter;
          grid.filters = { [id]: custom };
          await grid.whenIdle();
          expect(grid.getRowIds(), `${label}, switch ${allowed}`).to.deep.equal(reference);
          expect(grid.filters[id], label).to.deep.equal(custom);
          grid.remove();
        }
      }
    });

    it('filters with a compound from a component next to a quick filter and a sort, and round-trips in getView()', async () => {
      const name = unique('filter');
      AeGridClass.registerFilter(name, { create() {} });
      const data = people(500);
      const columns = withColumn('amount', { filterPanel: { kind: 'custom', name } });
      const grid = await mount({ columns, data, rowId: 'id', allowCustomFilters: true });
      grid.filters = {
        amount: {
          kind: 'custom',
          name,
          model: { range: [5, 20] },
          filter: {
            kind: 'compound',
            join: 'and',
            conditions: [
              { kind: 'number', op: 'gte', value: 5 },
              { kind: 'number', op: 'lte', value: 20 },
            ],
          },
        },
      };
      await grid.whenIdle();
      const reference = data
        .filter((person) => person.amount !== null && person.amount >= 5 && person.amount <= 20)
        .map((person) => person.id);
      expect(grid.getRowIds()).to.deep.equal(reference);
      // Sorting, the quick filter and grouping see the filtered rows.
      grid.quickFilter = 'oslo';
      grid.sort = [{ column: 'amount', direction: 'desc' }];
      await grid.whenIdle();
      const byId = new Map(data.map((person) => [person.id, person]));
      const amounts = grid
        .getRowIds()
        .map((id) => (byId.get(String(id)) as Person).amount as number);
      expect(
        amounts.every((amount, index) => index === 0 || amounts[index - 1] >= amount),
      ).to.equal(true);
      expect(amounts.length).to.equal(
        reference.filter((id) => (byId.get(id) as Person).city === 'Oslo').length,
      );
      const view = grid.getView();
      expect((view.filters as Record<string, AeGridFilter>).amount.kind).to.equal('custom');
    });
  });

  describe('header: more', () => {
    it('gives the component sort, menu and filter actions and takes its controls out of the Tab order', async () => {
      const name = unique('header');
      let context: AeGridHeaderContext | null = null;
      AeGridClass.registerHeader(name, {
        create(given: AeGridHeaderContext) {
          context = given;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = given.header;
          // A press on the component's own control is not a press on the header.
          button.addEventListener('click', (event) => {
            event.stopPropagation();
            given.setSort('desc');
          });
          given.element.appendChild(button);
        },
      });
      const grid = await mount({
        columns: withColumn('amount', { headerCell: { kind: 'custom', name } }),
        data: people(30),
        rowId: 'id',
        allowCustomHeaders: true,
      });
      const header = headerCells(grid)[2];
      const button = header.querySelector('[part="header-custom"] button') as HTMLButtonElement;
      expect(button.tabIndex).to.equal(-1);
      expect(qa(grid, '[tabindex="0"]').length, 'one tab stop in the grid').to.equal(1);
      button.click();
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'desc' }]);
      const given = context as unknown as AeGridHeaderContext;
      expect(given.sort).to.deep.equal({ direction: 'desc', order: 1, count: 1 });
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.whenIdle();
      given.setSort('asc', true);
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([
        { column: 'name', direction: 'asc' },
        { column: 'amount', direction: 'asc' },
      ]);
      expect(given.sort).to.deep.equal({ direction: 'asc', order: 2, count: 2 });
      given.setSort(null);
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'name', direction: 'asc' }]);
      given.openMenu();
      expect(has(grid, '[part~="menu"][role="menu"]')).to.equal(true);
      press(grid, 'Escape');
      expect(active(grid) === header).to.equal(true);
      given.openFilter();
      expect(filterPopup(grid) !== null).to.equal(true);
      press(grid, 'Escape');
      expect(active(grid) === header).to.equal(true);
      // A resize reaches the component.
      grid.setColumnWidth('amount', 222);
      await grid.whenIdle();
      expect(given.width).to.equal(222);
    });
  });

  describe('status items: keyboard', () => {
    it('is one stop per side with the arrows inside it, and Escape returns to the rows', async () => {
      const name = unique('status');
      AeGridClass.registerStatusItem(name, {
        create(context: AeGridStatusItemContext) {
          for (const label of (context.params as { buttons: string[] }).buttons) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label;
            context.element.appendChild(button);
          }
        },
      });
      const grid = await mount({
        columns: COLUMNS,
        data: people(20),
        rowId: 'id',
        statusBar: true,
        allowCustomStatusItems: true,
        statusItems: [
          { kind: 'custom', name, params: { buttons: ['A', 'B'] } },
          { kind: 'custom', name, params: { buttons: ['C'] } },
        ],
      });
      const bar = q(grid, '[part="status-bar"]') as HTMLElement;
      const buttons = [...bar.querySelectorAll('button')];
      expect(buttons.map((button) => button.tabIndex)).to.deep.equal([0, -1, -1]);
      // The bar's own numbers stay out of the accessibility tree; the custom items are in it.
      expect(bar.getAttribute('aria-hidden')).to.equal(null);
      expect(
        (q(grid, '[part="status-counts"]') as HTMLElement).getAttribute('aria-hidden'),
      ).to.equal('true');
      // The cell has no name (it would hide what the items show); the group in it has.
      const cell = bar.querySelector('[role="gridcell"]') as HTMLElement;
      expect(cell.hasAttribute('aria-label')).to.equal(false);
      expect(
        (cell.querySelector('[role="group"]') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('Status bar items');
      grid.focusCell(1, 'name');
      buttons[0].focus();
      press(grid, 'ArrowRight');
      expect(active(grid) === buttons[1]).to.equal(true);
      press(grid, 'End');
      expect(active(grid) === buttons[2]).to.equal(true);
      expect(buttons.map((button) => button.tabIndex)).to.deep.equal([-1, -1, 0]);
      press(grid, 'Home');
      expect(active(grid) === buttons[0]).to.equal(true);
      press(grid, 'ArrowLeft');
      expect(active(grid) === buttons[0]).to.equal(true);
      press(grid, 'Escape');
      expect(active(grid) === grid.getCellElement(1, 'name')).to.equal(true);
      await expect(grid).to.be.accessible();
      // Without the status bar there are no items; with it again they are back.
      grid.statusBar = false;
      await grid.whenIdle();
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      grid.statusBar = true;
      await grid.whenIdle();
      expect(qa(grid, '[part~="status-custom"]').length).to.equal(2);
      grid.statusItems = [];
      await grid.whenIdle();
      expect(has(grid, '[part="status-items"]')).to.equal(false);
      expect((q(grid, '[part="status-bar"]') as HTMLElement).getAttribute('aria-hidden')).to.equal(
        'true',
      );
    });
  });

  describe('menu item: more', () => {
    it('shows content in a submenu, lets the component choose or close, and leaves a disabled item alone', async () => {
      const log = ledger();
      const name = unique('menu');
      AeGridClass.registerMenuItem(
        name,
        tracked<AeGridMenuItemContext>(log, (context) => {
          if (context.element.firstChild) return;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = context.id;
          button.addEventListener('click', (event) => {
            event.stopPropagation();
            if (context.id === 'closer') context.close();
            else context.choose();
          });
          context.element.appendChild(button);
        }),
      );
      const content = { kind: 'custom' as const, name };
      const grid = await mount({
        columns: COLUMNS,
        data: people(20),
        rowId: 'id',
        allowCustomMenuItems: true,
        contextMenu: {
          items: [
            { id: 'pick', label: 'Pick', content },
            { id: 'closer', label: 'Closer', content },
            { id: 'off', label: 'Off', disabled: true, content },
            { label: 'More', items: [{ id: 'inner', label: 'Inner', content }] },
          ],
        },
      });
      const chosen: string[] = [];
      grid.addEventListener('ae-grid-context-menu-action', (event) =>
        chosen.push((event as CustomEvent<AeGridContextMenuActionEventDetail>).detail.id),
      );
      const menu = () => q(grid, '[part~="context-menu"]') as HTMLElement;
      const button = (id: string) =>
        [...menu().querySelectorAll('button')].find((el) => el.textContent === id) as HTMLElement;
      grid.openContextMenu(2, 'city');
      expect(log.created).to.equal(3);
      expect(button('pick').tabIndex).to.equal(-1);
      // The submenu's content is created when it opens and destroyed when it closes.
      press(grid, 'End');
      press(grid, 'ArrowRight');
      expect(log.created).to.equal(4);
      expect((active(grid) as HTMLElement).getAttribute('aria-label')).to.equal('Inner');
      press(grid, 'ArrowLeft');
      expect(log.destroyed).to.equal(1);
      // A disabled item's component cannot choose it.
      button('off').click();
      expect(chosen).to.deep.equal([]);
      expect(has(grid, '[part~="context-menu"]')).to.equal(true);
      button('closer').click();
      expect(has(grid, '[part~="context-menu"]')).to.equal(false);
      expect(chosen).to.deep.equal([]);
      expect(active(grid) === grid.getCellElement(2, 'city')).to.equal(true);
      expect(log.created).to.equal(log.destroyed);
      grid.openContextMenu(2, 'city');
      button('pick').click();
      expect(chosen).to.deep.equal(['pick']);
      expect(has(grid, '[part~="context-menu"]')).to.equal(false);
      expect(log.created).to.equal(log.destroyed);
      expect(grid.contextMenu).to.deep.equal({
        items: [
          { id: 'pick', label: 'Pick', content },
          { id: 'closer', label: 'Closer', content },
          { id: 'off', label: 'Off', disabled: true, content },
          { label: 'More', items: [{ id: 'inner', label: 'Inner', content }] },
        ],
      });
    });
  });

  describe('tool panel: more', () => {
    it('keeps the open custom panel in the view, operates by keyboard and updates with the grid', async () => {
      const log = ledger();
      const name = unique('panel');
      AeGridClass.registerToolPanel(
        name,
        tracked<AeGridToolPanelContext>(log, (context) => {
          if (!context.element.firstChild) {
            const field = document.createElement('input');
            field.setAttribute('aria-label', 'Note');
            context.element.appendChild(field);
          }
        }),
      );
      const entry = { kind: 'custom' as const, name, id: 'audit log', label: 'Audit' };
      const columns = COLUMNS;
      const data = people(30);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        allowCustomToolPanels: true,
        sideBar: { panels: [entry, 'filters'] },
      });
      const tabs = () => qa(grid, '[role="tab"]');
      expect(tabs().map((tab) => tab.textContent)).to.deep.equal(['Audit', 'Filters']);
      expect(has(grid, '[part="side-custom"]')).to.equal(false);
      // Enter on the tab opens the panel; the view carries its id.
      tabs()[0].focus();
      tabs()[0].click();
      expect(has(grid, '[part="side-custom"]')).to.equal(true);
      expect(grid.view.sideBar).to.deep.equal({ open: 'audit log' });
      // Escape inside the panel returns to its tab.
      (q(grid, '[part="side-custom"] input') as HTMLElement).focus();
      press(grid, 'Escape');
      expect(active(grid) === tabs()[0]).to.equal(true);
      // A change of the grid reaches the panel as an update.
      const updates = log.updated;
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.whenIdle();
      await Promise.resolve();
      expect(log.updated).to.be.greaterThan(updates);
      // The view restores the panel in another grid that allows it, and names it in one that
      // does not (where there is no tab and nothing runs).
      const view = JSON.parse(JSON.stringify(grid.view)) as AeGrid['view'];
      const allowed = await mount({
        columns,
        data,
        rowId: 'id',
        allowCustomToolPanels: true,
        sideBar: { panels: [entry, 'filters'] },
      });
      allowed.view = view;
      await allowed.whenIdle();
      expect(has(allowed, '[part="side-custom"]')).to.equal(true);
      const created = log.created;
      const refused = await mount({
        columns,
        data,
        rowId: 'id',
        sideBar: { panels: [entry, 'filters'] },
      });
      refused.view = view;
      await refused.whenIdle();
      expect(log.created).to.equal(created);
      expect(qa(refused, '[role="tab"]').map((tab) => tab.textContent)).to.deep.equal(['Filters']);
      expect(has(refused, '[part="side-custom"]')).to.equal(false);
      expect(refused.view.sideBar).to.deep.equal({ open: 'audit log' });
      await expect(refused).to.be.accessible();
      // Switching to another panel destroys the custom one.
      const destroyed = log.destroyed;
      qa(grid, '[role="tab"]')[1].click();
      expect(log.destroyed).to.equal(destroyed + 1);
    });
  });

  // ---------------------------------------------------------------- the security rule

  describe('naming a component never runs code', () => {
    /** Everything a document could set, naming registered components of every kind. */
    function everything(names: Record<string, string>) {
      const columns: AeGridColumn[] = COLUMNS.map((column) => ({
        ...column,
        editable: true,
        editor: { kind: 'custom', name: names.editor },
        headerCell: { kind: 'custom', name: names.header },
        filterPanel: { kind: 'custom', name: names.filter },
      }));
      return {
        columns,
        statusBar: true,
        statusItems: [{ kind: 'custom', name: names.status }],
        overlays: {
          loading: { kind: 'custom', name: names.overlay },
          empty: { kind: 'custom', name: names.overlay },
        },
        sideBar: { panels: ['columns', { kind: 'custom', name: names.panel }], open: names.panel },
        contextMenu: {
          items: [
            { id: 'custom', label: 'Plain label', content: { kind: 'custom', name: names.menu } },
          ],
        },
        view: {
          filters: {
            city: {
              kind: 'custom',
              name: names.filter,
              model: { city: 'Oslo' },
              filter: { kind: 'text', op: 'equals', value: 'Oslo' },
            },
          },
          sideBar: { open: names.panel },
        },
      };
    }

    function registerAll(log: Ledger) {
      const names = {
        editor: unique('sec-editor'),
        header: unique('sec-header'),
        filter: unique('sec-filter'),
        status: unique('sec-status'),
        overlay: unique('sec-overlay'),
        panel: unique('sec-panel'),
        menu: unique('sec-menu'),
      };
      const mark = (context: { element: HTMLElement }) => {
        context.element.textContent = 'CODE RAN';
      };
      AeGridClass.registerCellEditor(names.editor, tracked(log, mark, { value: () => 'CODE RAN' }));
      AeGridClass.registerHeader(names.header, tracked(log, mark));
      AeGridClass.registerFilter(names.filter, tracked(log, mark));
      AeGridClass.registerStatusItem(names.status, tracked(log, mark));
      AeGridClass.registerOverlay(names.overlay, tracked(log, mark));
      AeGridClass.registerToolPanel(names.panel, tracked(log, mark));
      AeGridClass.registerMenuItem(names.menu, tracked(log, mark));
      return names;
    }

    it('with every switch off: the built-in behaviour everywhere, one warning per name, no call', async () => {
      const log = ledger();
      const names = registerAll(log);
      const data = people(40);
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({ ...everything(names), data, rowId: 'id', editMode: 'apply' });
        // Use every place.
        grid.focusCell(0, 'name');
        press(grid, 'Enter');
        expect(has(grid, '[part="editor-custom"]')).to.equal(false);
        const input = q<HTMLInputElement>(grid, '[part="editor-input"]') as HTMLInputElement;
        expect(active(grid) === input, 'the built-in editor has the focus').to.equal(true);
        input.value = 'Typed';
        press(grid, 'Enter');
        expect(data.some((person) => person.name === 'Typed')).to.equal(true);
        grid.openColumnFilter('city');
        expect(has(grid, '[part="filter-custom"]')).to.equal(false);
        // The built-in panel shows the filter the custom one stands for.
        expect((q(grid, '[part~="filter-popup"] input') as HTMLInputElement).value).to.equal(
          'Oslo',
        );
        grid.closePopups();
        grid.openContextMenu(1, 'name');
        expect(
          (q(grid, '[part~="context-menu"] [role="menuitem"]') as HTMLElement).textContent,
        ).to.equal('Plain label');
        grid.closeContextMenu();
        grid.loading = true;
        await grid.whenIdle();
        expect((q(grid, '[part="loading"]') as HTMLElement).textContent?.trim()).to.equal(
          'Loading…',
        );
        grid.loading = false;
        grid.quickFilter = 'nothing matches this';
        await grid.whenIdle();
        expect((q(grid, '[part="empty"]') as HTMLElement).textContent?.trim()).to.equal(
          'No rows to show',
        );
        grid.quickFilter = '';
        await grid.whenIdle();
        // Twice, to see that the console is told once.
        grid.focusCell(1, 'name');
        press(grid, 'Enter');
        press(grid, 'Escape');
        grid.openColumnFilter('city');
        grid.closePopups();
      });
      expect(log.created, 'create').to.equal(0);
      expect(log.updated, 'update').to.equal(0);
      expect(log.destroyed, 'destroy').to.equal(0);
      expect(root(grid).textContent).to.not.contain('CODE RAN');
      // The rows are those of the filter's data all the same.
      expect(grid.getRowIds()).to.deep.equal(
        data.filter((person) => person.city === 'Oslo').map((person) => person.id),
      );
      expect(
        (headerCells(grid)[1].querySelector('[part="header-label"]') as HTMLElement).textContent,
      ).to.equal('Name');
      expect(qa(grid, '[role="tab"]').map((tab) => tab.textContent)).to.deep.equal(['Columns']);
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      for (const [kind, name] of Object.entries(names)) {
        const said = seen.filter((text) => text.includes(`"${name}"`) && text.includes('is off'));
        expect(said.length, `one warning for the ${kind}`).to.equal(1);
      }
      await expect(grid).to.be.accessible();
    });

    it('runs a kind only for the grid that switched it on, and stops when it is switched off', async () => {
      const log = ledger();
      const names = registerAll(log);
      const data = people(40);
      const plain = await mount({ ...everything(names), data, rowId: 'id' });
      const grid = await mount({ ...everything(names), data, rowId: 'id' });
      expect(log.created).to.equal(0);
      grid.allowCustomHeaders = true;
      await grid.whenIdle();
      expect(qa(grid, '[part="header-custom"]').length).to.equal(COLUMNS.length);
      expect(qa(plain, '[part="header-custom"]').length, 'not the other grid').to.equal(0);
      expect(log.created).to.equal(COLUMNS.length);
      grid.allowCustomStatusItems = true;
      grid.allowCustomToolPanels = true;
      await grid.whenIdle();
      expect(qa(grid, '[part~="status-custom"]').length).to.equal(1);
      expect(has(grid, '[part="side-custom"]')).to.equal(true);
      expect(has(plain, '[part="side-custom"]')).to.equal(false);
      // Off again: destroyed, and the built-in content is back.
      grid.allowCustomHeaders = false;
      grid.allowCustomStatusItems = false;
      grid.allowCustomToolPanels = false;
      await grid.whenIdle();
      expect(log.created).to.equal(log.destroyed);
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      expect(has(grid, '[part="side-custom"]')).to.equal(false);
      expect(root(grid).textContent).to.not.contain('CODE RAN');
      expect(
        getComputedStyle(headerCells(grid)[1].querySelector('[part="header-label"]') as HTMLElement)
          .display,
      ).to.not.equal('none');
    });

    it('closes an open custom editor, filter panel and menu content when the kind is switched off', async () => {
      const log = ledger();
      const names = registerAll(log);
      const data = people(20);
      const grid = await mount({
        ...everything(names),
        view: {},
        sideBar: false,
        data,
        rowId: 'id',
        editMode: 'apply',
        allowCustomEditors: true,
        allowCustomFilters: true,
        allowCustomMenuItems: true,
      });
      const before = data[0].name;
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      expect(has(grid, '[part="editor-custom"]')).to.equal(true);
      grid.allowCustomEditors = false;
      await Promise.resolve();
      expect(has(grid, '[part="editor"]'), 'the edit ended').to.equal(false);
      expect(data[0].name, 'without a change').to.equal(before);
      grid.openColumnFilter('city');
      expect(has(grid, '[part="filter-custom"]')).to.equal(true);
      grid.allowCustomFilters = false;
      expect(has(grid, '[part="filter-custom"]')).to.equal(false);
      // The built-in panel took its place in the open popup.
      expect(has(grid, '[part~="filter-popup"] select')).to.equal(true);
      grid.closePopups();
      grid.openContextMenu(1, 'name');
      expect(has(grid, '[part="menu-custom"]')).to.equal(true);
      grid.allowCustomMenuItems = false;
      expect(has(grid, '[part="menu-custom"]')).to.equal(false);
      expect(
        (q(grid, '[part~="context-menu"] [role="menuitem"]') as HTMLElement).textContent,
      ).to.equal('Plain label');
      grid.closeContextMenu();
      expect(log.created).to.equal(log.destroyed);
    });

    it('treats names that are not registered, and names of Object members, as unknown', async () => {
      const data = people(10);
      for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'nobody']) {
        const names = {
          editor: name,
          header: name,
          filter: name,
          status: name,
          overlay: name,
          panel: name,
          menu: name,
        };
        const seen = await warnings(async () => {
          const grid = await mount({
            ...everything(names),
            data,
            rowId: 'id',
            allowCustomEditors: true,
            allowCustomFilters: true,
            allowCustomHeaders: true,
            allowCustomToolPanels: true,
            allowCustomStatusItems: true,
            allowCustomMenuItems: true,
            allowCustomOverlays: true,
          });
          grid.focusCell(0, 'name');
          press(grid, 'Enter');
          expect(has(grid, '[part="editor-custom"]')).to.equal(false);
          expect(has(grid, '[part="editor-input"]')).to.equal(true);
          press(grid, 'Escape');
          grid.openColumnFilter('city');
          expect(has(grid, '[part="filter-custom"]')).to.equal(false);
          grid.closePopups();
          grid.openContextMenu(0, 'name');
          expect(has(grid, '[part="menu-custom"]')).to.equal(false);
          grid.closeContextMenu();
          expect(has(grid, '[part="header-custom"]')).to.equal(false);
          expect(has(grid, '[part~="status-custom"]')).to.equal(false);
          expect(has(grid, '[part="side-custom"]')).to.equal(false);
          expect(grid.rowCount).to.equal(data.filter((person) => person.city === 'Oslo').length);
          grid.loading = true;
          await grid.whenIdle();
          expect(has(grid, '[part="overlay-custom"]')).to.equal(false);
          expect(getComputedStyle(q(grid, '[part="loading"]') as HTMLElement).display).to.equal(
            'flex',
          );
        });
        expect(
          seen.filter((text) => text.includes('is not registered')).length,
          `${name}: said for each kind`,
        ).to.equal(7);
      }
    });

    it('ignores malformed references with a warning and keeps params as bounded data', async () => {
      const log = ledger();
      const name = unique('header');
      AeGridClass.registerHeader(name, tracked(log));
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      const bad: unknown[] = [
        'name',
        7,
        [],
        { kind: 'header', name },
        { kind: 'custom' },
        { kind: 'custom', name: 5 },
        { kind: 'custom', name: '' },
        { kind: 'custom', name: 'x'.repeat(101) },
        { name },
        {
          get kind(): string {
            throw new Error('a getter');
          },
        },
      ];
      const seen = await warnings(async () => {
        const grid = await mount({
          columns: bad.map((headerCell, index) => ({
            id: `c${index}`,
            field: 'name',
            width: 80,
            headerCell: headerCell as never,
          })),
          data: people(5),
          allowCustomHeaders: true,
          statusBar: true,
          allowCustomStatusItems: true,
          statusItems: 'everything' as never,
          overlays: ['x'] as never,
        });
        expect(has(grid, '[part="header-custom"]')).to.equal(false);
        grid.statusItems = Array.from({ length: 500 }, () => ({
          kind: 'custom',
          name: 'nobody',
        })) as never;
        expect(grid.statusItems.length).to.equal(20);
        grid.statusItems = [null, 5, { kind: 'custom', name: 'n', align: 'middle' }] as never;
        expect(grid.statusItems).to.deep.equal([{ kind: 'custom', name: 'n' }]);
        grid.overlays = {
          loading: 'spinner',
          empty: { kind: 'custom', name: 'n', params: cyclic },
        } as never;
        expect(grid.overlays).to.deep.equal({ empty: { kind: 'custom', name: 'n' } });
        grid.sideBar = {
          panels: [
            { kind: 'custom', name: 'n', id: 'columns' },
            { kind: 'custom', name: 'n' },
            { kind: 'custom', name: 'n' },
            { kind: 'custom' },
            'columns',
          ],
        } as never;
        expect((grid.sideBar as { panels: unknown[] }).panels).to.deep.equal([
          { kind: 'custom', name: 'n' },
          'columns',
        ]);
        grid.contextMenu = {
          items: [{ id: 'a', label: 'A', content: { kind: 'custom', name: 9 } }],
        } as never;
        expect(grid.contextMenu).to.deep.equal({ items: [{ id: 'a', label: 'A' }] });
        // Params: JSON only, copied, bounded.
        grid.columns = [
          {
            id: 'ok',
            field: 'name',
            headerCell: { kind: 'custom', name, params: { list: [1, 'two', null] } },
          },
          {
            id: 'big',
            field: 'name',
            headerCell: { kind: 'custom', name, params: 'x'.repeat(20_000) },
          },
          { id: 'loop', field: 'name', headerCell: { kind: 'custom', name, params: cyclic } },
          {
            id: 'fn',
            field: 'name',
            headerCell: { kind: 'custom', name, params: { run: () => 1 } },
          },
        ];
        await grid.whenIdle();
      });
      expect(seen.length).to.be.greaterThan(5);
      const params = (log.contexts as Array<{ columnId: string; params: unknown }>).map(
        (context) => [context.columnId, context.params],
      );
      expect(params).to.deep.equal([
        ['ok', { list: [1, 'two', null] }],
        ['big', null],
        ['loop', null],
        ['fn', null],
      ]);
    });
  });

  // ---------------------------------------------------------------- components that throw

  describe('a component that throws', () => {
    const boom = () => {
      throw new Error('boom');
    };

    it('in create: caught, reported once, and the built-in content shows (every kind)', async () => {
      const names = {
        editor: unique('bad'),
        header: unique('bad'),
        filter: unique('bad'),
        status: unique('bad'),
        overlay: unique('bad'),
        panel: unique('bad'),
        menu: unique('bad'),
      };
      let calls = 0;
      const broken = {
        create() {
          calls++;
          throw new Error('boom');
        },
        value: boom,
      };
      AeGridClass.registerCellEditor(names.editor, broken);
      AeGridClass.registerHeader(names.header, broken);
      AeGridClass.registerFilter(names.filter, broken);
      AeGridClass.registerStatusItem(names.status, broken);
      AeGridClass.registerOverlay(names.overlay, broken);
      AeGridClass.registerToolPanel(names.panel, broken);
      AeGridClass.registerMenuItem(names.menu, broken);
      const data = people(30);
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({
          columns: withColumn('name', {
            editable: true,
            editor: { kind: 'custom', name: names.editor },
            headerCell: { kind: 'custom', name: names.header },
            filterPanel: { kind: 'custom', name: names.filter },
          }),
          data,
          rowId: 'id',
          editMode: 'apply',
          statusBar: true,
          statusItems: [{ kind: 'custom', name: names.status }],
          overlays: { loading: { kind: 'custom', name: names.overlay } },
          sideBar: {
            panels: ['columns', { kind: 'custom', name: names.panel }],
            open: names.panel,
          },
          contextMenu: {
            items: [{ id: 'x', label: 'Label', content: { kind: 'custom', name: names.menu } }],
          },
          allowCustomEditors: true,
          allowCustomFilters: true,
          allowCustomHeaders: true,
          allowCustomToolPanels: true,
          allowCustomStatusItems: true,
          allowCustomMenuItems: true,
          allowCustomOverlays: true,
        });
        for (let round = 0; round < 2; round++) {
          grid.focusCell(0, 'name');
          press(grid, 'Enter');
          const input = q<HTMLInputElement>(grid, '[part="editor-input"]') as HTMLInputElement;
          expect(active(grid) === input).to.equal(true);
          input.value = `Fallback ${round}`;
          press(grid, 'Enter');
          expect(data[0].name).to.equal(`Fallback ${round}`);
          grid.openColumnFilter('name');
          expect(has(grid, '[part~="filter-popup"] select')).to.equal(true);
          grid.closePopups();
          grid.openContextMenu(1, 'name');
          expect(
            (q(grid, '[part~="context-menu"] [role="menuitem"]') as HTMLElement).textContent,
          ).to.equal('Label');
          grid.closeContextMenu();
          grid.loading = true;
          await grid.whenIdle();
          expect(getComputedStyle(q(grid, '[part="loading"]') as HTMLElement).display).to.equal(
            'flex',
          );
          grid.loading = false;
          await grid.whenIdle();
        }
      });
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      expect(
        getComputedStyle(headerCells(grid)[1].querySelector('[part="header-label"]') as HTMLElement)
          .display,
      ).to.not.equal('none');
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      expect((q(grid, '[part="status-bar"]') as HTMLElement).getAttribute('aria-hidden')).to.equal(
        'true',
      );
      expect(qa(grid, '[role="tab"]').map((tab) => tab.textContent)).to.deep.equal(['Columns']);
      // Each component was tried once, and the console was told once about each.
      expect(calls).to.equal(7);
      for (const name of Object.values(names)) {
        const said = seen.filter((text) => text.includes(`"${name}" threw in create()`));
        expect(said.length, name).to.equal(1);
        expect(said[0]).to.contain('boom');
      }
      await expect(grid).to.be.accessible();
      expect(grid.rowCount).to.equal(30);
    });

    it('in update or destroy: destroyed, reported once, replaced by the built-in content', async () => {
      const logs = {
        header: ledger(),
        status: ledger(),
        overlay: ledger(),
        panel: ledger(),
        filter: ledger(),
      };
      const names = {
        header: unique('late'),
        status: unique('late'),
        overlay: unique('late'),
        panel: unique('late'),
        filter: unique('late'),
      };
      const late = (log: Ledger) => ({
        ...tracked(log, (context: { element: HTMLElement }) => {
          context.element.textContent = 'custom';
        }),
        update() {
          if (!armed) return;
          log.updated++;
          throw new Error('late');
        },
      });
      let armed = false;
      AeGridClass.registerHeader(names.header, late(logs.header));
      AeGridClass.registerStatusItem(names.status, late(logs.status));
      AeGridClass.registerOverlay(names.overlay, late(logs.overlay));
      AeGridClass.registerToolPanel(names.panel, late(logs.panel));
      AeGridClass.registerFilter(names.filter, late(logs.filter));
      const data = people(30);
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({
          columns: withColumn('name', {
            headerCell: { kind: 'custom', name: names.header },
            filterPanel: { kind: 'custom', name: names.filter },
          }),
          data,
          rowId: 'id',
          statusBar: true,
          statusItems: [{ kind: 'custom', name: names.status }],
          overlays: { empty: { kind: 'custom', name: names.overlay } },
          sideBar: {
            panels: [{ kind: 'custom', name: names.panel }, 'columns'],
            open: names.panel,
          },
          allowCustomFilters: true,
          allowCustomHeaders: true,
          allowCustomToolPanels: true,
          allowCustomStatusItems: true,
          allowCustomOverlays: true,
        });
        expect(qa(grid, '[part="header-custom"]').length).to.equal(1);
        expect(has(grid, '[part="side-custom"]')).to.equal(true);
        grid.openColumnFilter('name');
        expect(has(grid, '[part="filter-custom"]')).to.equal(true);
        // The empty state, drawn by the component.
        grid.quickFilter = 'zzzz no such';
        await grid.whenIdle();
        expect(has(grid, '[part="overlay-custom"]')).to.equal(true);
        armed = true;
        // A filter updates the header, the tool panel and the filter panel; fewer rows in the
        // data update the status item and the overlay (which still has no rows to show).
        grid.filters = { name: { kind: 'text', op: 'contains', value: 'a' } };
        await grid.whenIdle();
        await until(() => logs.header.destroyed === 1 && logs.panel.destroyed === 1);
        grid.data = people(10);
        await grid.whenIdle();
        await until(() => logs.status.destroyed === 1 && logs.overlay.destroyed === 1);
      });
      for (const [kind, log] of Object.entries(logs)) {
        expect(log.updated, `${kind}: update was reached`).to.be.greaterThan(0);
        expect(log.created, `${kind}: not created again`).to.equal(1);
        expect(log.destroyed, `${kind}: destroyed`).to.equal(1);
      }
      for (const name of Object.values(names)) {
        expect(seen.filter((text) => text.includes(`"${name}" threw in update()`)).length).to.equal(
          1,
        );
      }
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      expect(has(grid, '[part="overlay-custom"]')).to.equal(false);
      expect(has(grid, '[part="side-custom"]')).to.equal(false);
      expect(has(grid, '[part="filter-custom"]')).to.equal(false);
      // The built-in filter panel stands in the popup that was open.
      expect(has(grid, '[part~="filter-popup"] select')).to.equal(true);
      expect(getComputedStyle(q(grid, '[part="empty"]') as HTMLElement).display).to.equal('flex');
      expect(qa(grid, '[role="tab"]').map((tab) => tab.textContent)).to.deep.equal(['Columns']);
      grid.closePopups();
      await expect(grid).to.be.accessible();

      // destroy() that throws is reported and changes nothing else.
      const name = unique('late');
      AeGridClass.registerMenuItem(name, { create() {}, destroy: boom });
      grid.allowCustomMenuItems = true;
      grid.contextMenu = { items: [{ id: 'x', label: 'X', content: { kind: 'custom', name } }] };
      grid.quickFilter = '';
      grid.filters = {};
      await grid.whenIdle();
      const again = await warnings(() => {
        expect(grid.openContextMenu(0, 'name')).to.equal(true);
        expect(has(grid, '[part="menu-custom"]')).to.equal(true);
        grid.closeContextMenu();
        // The second time the item has its plain label: the component is not used again.
        expect(grid.openContextMenu(0, 'name')).to.equal(true);
        expect(has(grid, '[part="menu-custom"]')).to.equal(false);
        grid.closeContextMenu();
      });
      expect(again.filter((text) => text.includes('threw in destroy()')).length).to.equal(1);
      expect(has(grid, '[part~="context-menu"]')).to.equal(false);
    });

    it('in an editor’s value(), focus() or update(): the edit ends without a change', async () => {
      const data = people(10);
      for (const step of ['value', 'focus', 'update'] as const) {
        const name = unique(`bad-${step}`);
        let armed = false;
        const maybe = () => {
          if (armed) throw new Error(`in ${step}`);
        };
        AeGridClass.registerCellEditor(name, {
          create(context: AeGridEditorContext) {
            const input = document.createElement('input');
            input.setAttribute('aria-label', context.header);
            input.value = 'typed';
            context.element.appendChild(input);
          },
          value(context: AeGridEditorContext) {
            if (step === 'value') maybe();
            return (context.element.querySelector('input') as HTMLInputElement).value;
          },
          focus(context: AeGridEditorContext) {
            if (step === 'focus') maybe();
            (context.element.querySelector('input') as HTMLElement).focus();
          },
          update() {
            if (step === 'update') maybe();
          },
        });
        const before = data[3].city;
        let grid!: AeGrid;
        const seen = await warnings(async () => {
          grid = await mount({
            columns: withColumn('city', { editable: true, editor: { kind: 'custom', name } }),
            data,
            rowId: 'id',
            editMode: 'apply',
            allowCustomEditors: true,
          });
          grid.focusCell(3, 'city');
          if (step === 'focus') armed = true;
          press(grid, 'Enter');
          if (step === 'value') {
            armed = true;
            press(grid, 'Enter');
          } else if (step === 'update') {
            armed = true;
            grid.applyEdits([{ rowId: 'p3', columnId: 'city', value: 'Changed' }]);
            await grid.whenIdle();
          }
          await Promise.resolve();
          await Promise.resolve();
          expect(has(grid, '[part="editor"]'), `${step}: the editor closed`).to.equal(false);
          // The next edit of the column gets the built-in editor, and it works.
          armed = false;
          grid.focusCell(3, 'city');
          press(grid, 'Enter');
          expect(has(grid, '[part="editor-custom"]')).to.equal(false);
          const input = q<HTMLInputElement>(grid, '[part="editor-input"]') as HTMLInputElement;
          expect(active(grid) === input).to.equal(true);
          press(grid, 'Escape');
        });
        if (step !== 'update') expect(data[3].city, step).to.equal(before);
        expect(
          seen.filter((text) => text.includes(`"${name}" threw in ${step}()`)).length,
          step,
        ).to.equal(1);
        data[3].city = before;
      }
    });

    it('gets another chance when it is registered again', async () => {
      const name = unique('retry');
      AeGridClass.registerHeader(name, { create: boom });
      const grid = await mount({
        columns: withColumn('name', { headerCell: { kind: 'custom', name } }),
        data: people(5),
        allowCustomHeaders: true,
      });
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      AeGridClass.registerHeader(name, {
        create(context: AeGridHeaderContext) {
          context.element.textContent = 'fixed';
        },
      });
      grid.data = people(6);
      await grid.whenIdle();
      expect((q(grid, '[part="header-custom"]') as HTMLElement).textContent).to.equal('fixed');
      // Removing the name takes the component away at the next paint.
      AeGridClass.registerHeader(name, null);
      grid.columns = withColumn('name', { headerCell: { kind: 'custom', name } });
      await grid.whenIdle();
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
    });
  });

  // ---------------------------------------------------------------- recycling: a destroy for every create

  describe('recycling', () => {
    it('destroys the header content of columns that scroll out, and never holds more than are in sight', async () => {
      const log = ledger();
      const name = unique('sweep');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(log, (context) => {
          context.element.textContent = context.columnId;
        }),
      );
      const count = 200;
      const { data, columns } = columnar(2000, count);
      const grid = await mount({
        columns: columns.map((column) => ({
          ...column,
          headerCell: { kind: 'custom' as const, name },
        })),
        data,
        allowCustomHeaders: true,
      });
      const max = count * 120 - 800;
      let most = 0;
      for (let sweep = 0; sweep < 3; sweep++) {
        for (let left = 0; left <= max; left += 700) {
          await scrollTo(grid, (left * 3) % 50_000, left);
          const shown = qa(grid, '[part="header-custom"]');
          most = Math.max(most, shown.length);
          // Exactly the live components are in the DOM, each in its own column's header.
          expect(log.created - log.destroyed).to.equal(shown.length);
          expect(log.live.size).to.equal(shown.length);
          for (const element of shown) {
            expect(element.textContent).to.equal(
              (element.closest('[role="columnheader"]') as HTMLElement).getAttribute(
                'data-column-id',
              ),
            );
          }
        }
      }
      expect(most).to.be.lessThan(20);
      expect(log.created).to.be.greaterThan(count);
      grid.remove();
      expect(log.created).to.equal(log.destroyed);
      expect(log.live.size).to.equal(0);
    });

    it('keeps an open custom editor through scrolling and destroys one per edit', async () => {
      const log = ledger();
      const name = unique('sweep');
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const { data, columns } = columnar(100_000, 6);
      const grid = await mount({
        columns: columns.map((column) => ({
          ...column,
          editable: true,
          editor: { kind: 'custom' as const, name },
        })),
        data,
        editMode: 'apply',
        allowCustomEditors: true,
      });
      grid.focusCell(5, 'c1');
      press(grid, 'Enter');
      const input = editorInput(grid) as HTMLInputElement;
      for (const top of [40_000, 1_500_000, 0, 3_000_000, 100]) await scrollTo(grid, top);
      expect(log.created).to.equal(1);
      expect(log.destroyed).to.equal(0);
      expect(editorInput(grid) === input, 'the same element after the sweeps').to.equal(true);
      input.value = '77';
      input.focus();
      press(grid, 'Enter');
      expect((data.columns.c1 as Float64Array)[5]).to.equal(77);
      // Many edits: one create and one destroy each.
      for (let i = 0; i < 40; i++) {
        grid.focusCell((i * 2503) % 100_000, 'c2');
        press(grid, 'Enter');
        press(grid, 'Escape');
      }
      expect(log.created).to.equal(41);
      expect(log.destroyed).to.equal(41);
      expect(log.live.size).to.equal(0);
    });

    it('destroys everything when the grid leaves the document and creates it again when it is back', async () => {
      const log = ledger();
      const names = {
        header: unique('gone'),
        status: unique('gone'),
        overlay: unique('gone'),
        panel: unique('gone'),
        filter: unique('gone'),
        editor: unique('gone'),
        menu: unique('gone'),
      };
      const draw = (context: { element: HTMLElement }) => {
        if (!context.element.firstChild) context.element.textContent = 'alive';
      };
      AeGridClass.registerHeader(names.header, tracked(log, draw));
      AeGridClass.registerStatusItem(names.status, tracked(log, draw));
      AeGridClass.registerOverlay(names.overlay, tracked(log, draw));
      AeGridClass.registerToolPanel(names.panel, tracked(log, draw));
      AeGridClass.registerFilter(names.filter, tracked(log, draw));
      AeGridClass.registerMenuItem(names.menu, tracked(log, draw));
      AeGridClass.registerCellEditor(names.editor, inputEditor(log));
      const data = people(30);
      const grid = await mount({
        columns: withColumn('name', {
          editable: true,
          editor: { kind: 'custom', name: names.editor },
          headerCell: { kind: 'custom', name: names.header },
          filterPanel: { kind: 'custom', name: names.filter },
        }),
        data,
        rowId: 'id',
        statusBar: true,
        statusItems: [{ kind: 'custom', name: names.status }],
        overlays: { loading: { kind: 'custom', name: names.overlay } },
        sideBar: { panels: ['filters', { kind: 'custom', name: names.panel }], open: names.panel },
        contextMenu: {
          items: [{ id: 'x', label: 'X', content: { kind: 'custom', name: names.menu } }],
        },
        loading: true,
        allowCustomEditors: true,
        allowCustomFilters: true,
        allowCustomHeaders: true,
        allowCustomToolPanels: true,
        allowCustomStatusItems: true,
        allowCustomMenuItems: true,
        allowCustomOverlays: true,
      });
      expect(log.created - log.destroyed, 'header, status item, overlay, tool panel').to.equal(4);
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      expect(log.created - log.destroyed).to.equal(5);
      const parent = grid.parentElement as HTMLElement;
      for (let round = 0; round < 3; round++) {
        grid.remove();
        expect(log.created, `round ${round}: a destroy for every create`).to.equal(log.destroyed);
        expect(log.live.size).to.equal(0);
        parent.appendChild(grid);
        await grid.whenIdle();
        expect(log.created - log.destroyed, `round ${round}: back`).to.equal(4);
        expect((q(grid, '[part="header-custom"]') as HTMLElement).textContent).to.equal('alive');
        expect((q(grid, '[part~="status-custom"]') as HTMLElement).textContent).to.equal('alive');
        expect((q(grid, '[part="overlay-custom"]') as HTMLElement).textContent).to.equal('alive');
        expect((q(grid, '[part="side-custom"]') as HTMLElement).textContent).to.equal('alive');
        // The places that open on demand work again.
        grid.openContextMenu(1, 'name');
        expect(has(grid, '[part="menu-custom"]')).to.equal(true);
        grid.closeContextMenu();
        grid.openColumnFilter('name');
        expect(has(grid, '[part="filter-custom"]')).to.equal(true);
        grid.closePopups();
        expect(log.created - log.destroyed).to.equal(4);
      }
      await expect(grid).to.be.accessible();
    });

    it('recreates nothing while rows scroll: status items, overlays, panels and headers stay', async () => {
      const log = ledger();
      const name = unique('still');
      const draw = (context: { element: HTMLElement }) => {
        if (!context.element.firstChild) context.element.textContent = 'x';
      };
      AeGridClass.registerHeader(name, tracked(log, draw));
      AeGridClass.registerStatusItem(name, tracked(log, draw));
      AeGridClass.registerToolPanel(name, tracked(log, draw));
      const { data, columns } = columnar(200_000, 5);
      const grid = await mount({
        columns: columns.map((column) => ({
          ...column,
          headerCell: { kind: 'custom' as const, name },
        })),
        data,
        statusBar: true,
        statusItems: [{ kind: 'custom', name }],
        sideBar: { panels: [{ kind: 'custom', name }], open: name },
        allowCustomHeaders: true,
        allowCustomStatusItems: true,
        allowCustomToolPanels: true,
      });
      const created = log.created;
      expect(created).to.equal(7);
      const nodes = root(grid).querySelectorAll('*').length;
      for (let i = 0; i < 40; i++) await scrollTo(grid, (i * 157_003) % 6_000_000);
      expect(log.created).to.equal(created);
      expect(log.destroyed).to.equal(0);
      expect(root(grid).querySelectorAll('*').length).to.be.lessThan(nodes + 40);
    });
  });

  // ---------------------------------------------------------------- with the other features

  describe('with the other features', () => {
    it('works right to left: the status arrows mirror and every place is where it belongs', async () => {
      const name = unique('rtl');
      AeGridClass.registerStatusItem(name, {
        create(context: AeGridStatusItemContext) {
          for (const label of ['A', 'B']) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label;
            context.element.appendChild(button);
          }
        },
      });
      AeGridClass.registerHeader(name, {
        create(context: AeGridHeaderContext) {
          context.element.textContent = context.header;
        },
      });
      const log = ledger();
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const data = people(20);
      const grid = await mount({
        columns: withColumn('name', {
          pin: 'left',
          editable: true,
          editor: { kind: 'custom', name },
          headerCell: { kind: 'custom', name },
        }),
        data,
        rowId: 'id',
        editMode: 'apply',
        statusBar: true,
        statusItems: [
          { kind: 'custom', name, align: 'start' },
          { kind: 'custom', name, align: 'end' },
        ],
        allowCustomEditors: true,
        allowCustomHeaders: true,
        allowCustomStatusItems: true,
      });
      grid.dir = 'rtl';
      grid.style.direction = 'rtl';
      await grid.whenIdle();
      const rows = qa(grid, '[part="status-items"]');
      expect(rows.length).to.equal(2);
      const counts = (q(grid, '[part="status-counts"]') as HTMLElement).getBoundingClientRect();
      // Start is the right-hand side now.
      expect(rows[0].getBoundingClientRect().left).to.be.greaterThan(counts.left);
      expect(rows[1].getBoundingClientRect().right).to.be.lessThan(counts.right + 1);
      const [a, b] = [...rows[0].querySelectorAll('button')];
      a.focus();
      press(grid, 'ArrowLeft');
      expect(active(grid) === b, 'ArrowLeft goes forward').to.equal(true);
      press(grid, 'ArrowRight');
      expect(active(grid) === a).to.equal(true);
      // The header content sits in its (pinned) header cell; the editor fills its cell.
      const header = headerCells(grid).find(
        (el) => el.getAttribute('data-column-id') === 'name',
      ) as HTMLElement;
      const inside = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left - 1 && inner.right <= outer.right + 1;
      expect(
        inside(
          (header.querySelector('[part="header-custom"]') as HTMLElement).getBoundingClientRect(),
          header.getBoundingClientRect(),
        ),
      ).to.equal(true);
      grid.focusCell(2, 'name');
      press(grid, 'Enter');
      const editor = q(grid, '[part="editor-custom"]') as HTMLElement;
      expect(
        inside(
          editor.getBoundingClientRect(),
          (grid.getCellElement(2, 'name') as HTMLElement).getBoundingClientRect(),
        ),
      ).to.equal(true);
      (editorInput(grid) as HTMLInputElement).value = 'يمين';
      press(grid, 'Enter');
      expect(data[2].name).to.equal('يمين');
      await expect(grid).to.be.accessible();
    });

    it('works right to left in the filter panel, the tool panel, the menu and the overlays', async () => {
      const log = ledger();
      const name = unique('rtl');
      const two = (context: { element: HTMLElement }) => {
        if (context.element.firstChild) return;
        for (const label of ['first', 'second']) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          context.element.appendChild(button);
        }
      };
      AeGridClass.registerFilter(name, tracked(log, two));
      AeGridClass.registerToolPanel(name, tracked(log, two));
      AeGridClass.registerMenuItem(
        name,
        tracked<AeGridMenuItemContext>(log, (context) => {
          context.element.textContent = `${context.label} →`;
        }),
      );
      AeGridClass.registerOverlay(
        name,
        tracked<AeGridOverlayContext>(log, (context) => {
          context.element.textContent = context.state;
        }),
      );
      const data = people(30);
      const grid = await mount(
        {
          columns: withColumn('city', { filterPanel: { kind: 'custom', name } }),
          data,
          rowId: 'id',
          dir: 'rtl',
          sideBar: { panels: [{ kind: 'custom', name, label: 'لوحة' }, 'filters'], open: name },
          contextMenu: {
            items: ['copy', { id: 'go', label: 'اذهب', content: { kind: 'custom', name } }],
          },
          overlays: { loading: { kind: 'custom', name }, empty: { kind: 'custom', name } },
          allowCustomFilters: true,
          allowCustomToolPanels: true,
          allowCustomMenuItems: true,
          allowCustomOverlays: true,
        },
        { width: 900, height: 420 },
      );
      const box = (element: Element) => element.getBoundingClientRect();
      const inside = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left - 1 &&
        inner.right <= outer.right + 1 &&
        inner.top >= outer.top - 1 &&
        inner.bottom <= outer.bottom + 1;
      const rightToLeft = (element: HTMLElement) => {
        expect(getComputedStyle(element).direction).to.equal('rtl');
        const [first, second] = [...element.querySelectorAll('button')];
        expect(box(first).left, 'the first control is on the right').to.be.greaterThan(
          box(second).left,
        );
      };
      const whole = box(grid);

      // Tool panel: the side bar is at the inline end, which is the left edge now.
      const panel = q(grid, '[part="side-custom"]') as HTMLElement;
      rightToLeft(panel);
      expect(inside(box(panel), whole)).to.equal(true);
      const rows = box(q(grid, '[part="viewport"]') as HTMLElement);
      expect(box(panel).right, 'left of the rows').to.be.lessThan(rows.left + 1);
      const tab = qa(grid, '[role="tab"]')[0];
      expect(tab.textContent).to.equal('لوحة');
      (panel.querySelector('button') as HTMLElement).focus();
      press(grid, 'Escape');
      expect(active(grid) === tab).to.equal(true);

      // Filter panel: in the Filters tool panel's section and in the header popup.
      grid.openColumnFilter('city');
      const popup = filterPopup(grid) as HTMLElement;
      const body = popup.querySelector('[part="filter-custom"]') as HTMLElement;
      rightToLeft(body);
      expect(inside(box(body), box(popup))).to.equal(true);
      expect(inside(box(popup), whole), 'the popup stays inside the grid').to.equal(true);
      expect(active(grid) === body.querySelector('button')).to.equal(true);
      await expect(grid).to.be.accessible();
      press(grid, 'Escape');
      expect(
        (active(grid) as HTMLElement).getAttribute('data-column-id'),
        'focus is back on the header',
      ).to.equal('city');

      // Menu item content: inside its item, which reads right to left.
      grid.focusCell(2, 'name');
      expect(grid.openContextMenu(2, 'name')).to.equal(true);
      const item = qa(grid, '[part~="context-menu"] [role="menuitem"]')[1];
      const content = item.querySelector('[part="menu-custom"]') as HTMLElement;
      expect(getComputedStyle(content).direction).to.equal('rtl');
      expect(content.textContent).to.equal('اذهب →');
      expect(inside(box(content), box(item))).to.equal(true);
      expect(inside(box(q(grid, '[part~="context-menu"]') as HTMLElement), whole)).to.equal(true);
      await expect(grid).to.be.accessible();
      press(grid, 'Escape');
      expect(active(grid) === grid.getCellElement(2, 'name')).to.equal(true);

      // Overlays: over the rows, not over the side bar.
      for (const state of ['loading', 'empty'] as const) {
        if (state === 'loading') grid.loading = true;
        else {
          grid.loading = false;
          grid.quickFilter = 'nothing has this text';
        }
        await grid.whenIdle();
        const overlay = q(grid, '[part="overlay-custom"]') as HTMLElement;
        expect(overlay.textContent).to.equal(state);
        expect(getComputedStyle(overlay).direction).to.equal('rtl');
        const row = overlay.closest('[role="row"]') as HTMLElement;
        expect(inside(box(row), rows), `${state}: over the rows`).to.equal(true);
        expect(box(row).left, `${state}: not over the side bar`).to.be.greaterThan(
          box(panel).right - 1,
        );
        // Centred in the rows.
        const middle = (box(overlay).left + box(overlay).right) / 2;
        expect(Math.abs(middle - (box(row).left + box(row).right) / 2)).to.be.lessThan(2);
        await expect(grid).to.be.accessible();
      }
      grid.remove();
      expect(log.created).to.equal(log.destroyed);
    });

    it('keeps header content through column moves, pins and hides, and on grouped and pivoted grids', async () => {
      const log = ledger();
      const name = unique('cross');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(log, (context) => {
          context.element.textContent = `<${context.header}>`;
        }),
      );
      const data = people(120);
      const grid = await mount({
        columns: COLUMNS.map((column) => ({
          ...column,
          headerCell: { kind: 'custom' as const, name },
        })),
        data,
        rowId: 'id',
        allowCustomHeaders: true,
      });
      const shown = () =>
        headerCells(grid).map(
          (el) =>
            (el.querySelector('[part="header-custom"]') as HTMLElement | null)?.textContent ?? '',
        );
      expect(shown()).to.deep.equal([
        '<ID>',
        '<Name>',
        '<Amount>',
        '<Joined>',
        '<Active>',
        '<City>',
      ]);
      grid.moveColumn('city', 0);
      grid.setColumnPin('amount', 'right');
      grid.setColumnVisible('joined', false);
      await grid.whenIdle();
      expect(shown()).to.deep.equal(['<City>', '<ID>', '<Name>', '<Active>', '<Amount>']);
      expect(log.created - log.destroyed).to.equal(5);
      grid.setColumnVisible('joined', true);
      grid.group = [{ column: 'city' }];
      await grid.whenIdle();
      expect(shown().filter((text) => text !== '').length).to.equal(6);
      expect(grid.getAttribute('role')).to.equal('treegrid');
      // A pivot shows generated columns, which name no component; the data's are back after it.
      grid.group = [];
      grid.pivot = {
        rows: ['city'],
        columns: ['active'],
        values: [{ column: 'amount', aggregate: 'sum' }],
      };
      await grid.whenIdle();
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      expect(log.created).to.equal(log.destroyed);
      grid.pivot = null;
      await grid.whenIdle();
      expect(shown().filter((text) => text !== '').length).to.equal(6);
      await expect(grid).to.be.accessible();
    });

    it('sends the server the built-in filter of a custom filter, and copies and exports are untouched', async () => {
      const name = unique('cross');
      AeGridClass.registerFilter(name, { create() {} });
      const requests: Array<Record<string, unknown>> = [];
      const grid = await mount({
        columns: withColumn('city', { filterPanel: { kind: 'custom', name } }),
        rowId: 'id',
        allowCustomFilters: true,
        remote: { blockSize: 50 },
      });
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const detail = (event as CustomEvent<Record<string, unknown>>).detail;
        requests.push(detail);
        grid.provideRows(detail.requestId as string, { rows: people(50), rowCount: 50 });
      });
      grid.filters = {
        city: {
          kind: 'custom',
          name,
          model: { pick: 'Oslo' },
          filter: { kind: 'set', values: ['Oslo'] },
        },
      };
      await grid.whenIdle();
      const asked = () =>
        requests.length > 0 &&
        requests[requests.length - 1].filters !== undefined &&
        Object.keys(requests[requests.length - 1].filters as object).length === 1;
      await until(asked);
      const last = requests[requests.length - 1];
      expect(last.filters).to.deep.equal({ city: { kind: 'set', values: ['Oslo'] } });
      // The grid's own filter model still is the custom one.
      expect((grid.filters.city as { kind: string }).kind).to.equal('custom');
    });

    it('lets a nested detail grid run the kinds its outer grid runs', async () => {
      const log = ledger();
      const name = unique('nested');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(log, (context) => {
          context.element.textContent = 'nested header';
        }),
      );
      const rows = [
        { id: 'a', name: 'A', lines: [{ sku: 's1' }, { sku: 's2' }] },
        { id: 'b', name: 'B', lines: [{ sku: 's3' }] },
      ];
      const grid = await mount(
        {
          columns: [{ id: 'name' }],
          data: rows,
          rowId: 'id',
          allowCustomHeaders: true,
          detail: {
            kind: 'grid',
            field: 'lines',
            columns: [{ id: 'sku', headerCell: { kind: 'custom', name } }],
          },
        },
        { width: 600, height: 500 },
      );
      expect(grid.setDetailExpanded('a', true)).to.equal(true);
      await grid.whenIdle();
      const nested = grid.getDetailElement('a') as AeGrid;
      await nested.whenIdle();
      expect(nested.allowCustomHeaders).to.equal(true);
      expect((q(nested, '[part="header-custom"]') as HTMLElement).textContent).to.equal(
        'nested header',
      );
      grid.remove();
      expect(log.created).to.equal(log.destroyed);
    });

    it('keeps the grid’s messages, forced colours and dark scheme for the places it adds', async () => {
      const name = unique('cross');
      AeGridClass.registerStatusItem(name, {
        create(context: AeGridStatusItemContext) {
          context.element.textContent = 'item';
        },
      });
      const grid = await mount({
        columns: COLUMNS,
        data: people(10),
        statusBar: true,
        statusItems: [{ kind: 'custom', name }],
        allowCustomStatusItems: true,
        messages: { statusItemsLabel: 'Eigene Anzeigen' },
      });
      expect(
        (q(grid, '[part="status-items"] [role="group"]') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('Eigene Anzeigen');
      grid.messages = { statusItemsLabel: 'Mes éléments' };
      await grid.whenIdle();
      expect(
        (q(grid, '[part="status-items"] [role="group"]') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('Mes éléments');
      // The item follows the bar's colours: it sets none of its own.
      const item = q(grid, '[part~="status-custom"]') as HTMLElement;
      const bar = q(grid, '[part="status-bar"]') as HTMLElement;
      expect(getComputedStyle(item).color).to.equal(getComputedStyle(bar).color);
    });
  });

  // ---------------------------------------------------------------- more hostile input and more features

  describe('more hostile input', () => {
    it('refuses the 201st name of a kind and takes it once a name is removed', async () => {
      const register = AeGridClass.registerOverlay as unknown as (
        name: string,
        definition: unknown,
      ) => boolean;
      const names: string[] = [];
      const definition = { create() {} };
      let accepted = 0;
      const seen = await warnings(() => {
        for (let i = 0; i < 260; i++) {
          const name = unique('cap');
          names.push(name);
          if (register(name, definition)) accepted++;
        }
      });
      // Other tests of this file registered overlays too: the registry holds 200, never more.
      expect(accepted).to.be.greaterThan(150);
      expect(accepted).to.be.lessThan(201);
      expect(seen.some((text) => text.includes('no more than 200'))).to.equal(true);
      // Replacing a registered name is not a new name.
      expect(register(names[0], { create() {} })).to.equal(true);
      const late = unique('cap');
      expect(register(late, definition)).to.equal(false);
      expect(register(names[0], null)).to.equal(true);
      expect(register(late, definition)).to.equal(true);
      for (const name of [...names, late]) register(name, null);
      expect(register(unique('cap'), definition)).to.equal(true);
    });

    it('ignores actions called inside a lifecycle step and after destroy, and survives odd throws', async () => {
      const name = unique('hostile');
      let kept: AeGridHeaderContext | null = null;
      AeGridClass.registerHeader(name, {
        create(context: AeGridHeaderContext) {
          kept = context;
          // Re-entering the grid while it builds its header does nothing.
          context.setSort('asc');
          context.openMenu();
          context.openFilter();
          context.element.textContent = 'h';
        },
        update(context: AeGridHeaderContext) {
          context.setSort('desc');
        },
      });
      const grid = await mount({
        columns: withColumn('name', { headerCell: { kind: 'custom', name } }),
        data: people(20),
        rowId: 'id',
        allowCustomHeaders: true,
      });
      expect(grid.sort).to.deep.equal([]);
      expect(has(grid, '[part~="popup"]')).to.equal(false);
      grid.setColumnWidth('name', 200);
      await grid.whenIdle();
      expect(grid.sort, 'not from update either').to.deep.equal([]);
      const context = kept as unknown as AeGridHeaderContext;
      context.setSort('asc');
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'name', direction: 'asc' }]);
      // Hostile arguments are not a sort.
      (context.setSort as unknown as (direction: unknown, additive: unknown) => void)(
        { toString: () => 'desc' },
        'yes',
      );
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([]);
      grid.allowCustomHeaders = false;
      await grid.whenIdle();
      context.setSort('desc');
      context.openMenu();
      await grid.whenIdle();
      expect(grid.sort, 'nothing after destroy').to.deep.equal([]);
      expect(has(grid, '[part~="popup"]')).to.equal(false);

      // A component may throw anything: null, or an object whose text cannot be read.
      const odd = unique('hostile');
      const worse = unique('hostile');
      AeGridClass.registerStatusItem(odd, {
        create() {
          throw null; // eslint-disable-line no-throw-literal
        },
      });
      AeGridClass.registerStatusItem(worse, {
        create() {
          const error = {
            toString() {
              throw new Error('no text');
            },
          };
          throw error;
        },
      });
      const seen = await warnings(async () => {
        grid.allowCustomStatusItems = true;
        grid.statusBar = true;
        grid.statusItems = [
          { kind: 'custom', name: odd },
          { kind: 'custom', name: worse },
        ];
        await grid.whenIdle();
      });
      expect(seen.filter((text) => text.includes('threw in create()')).length).to.equal(2);
      expect(has(grid, '[part~="status-custom"]')).to.equal(false);
      expect(grid.rowCount).to.equal(20);
    });

    it('turns a filter component’s bad apply() into a filter that matches nothing, as for any bad filter', async () => {
      const name = unique('hostile');
      let kept: AeGridFilterContext | null = null;
      AeGridClass.registerFilter(name, {
        create(context: AeGridFilterContext) {
          kept = context;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'x';
          context.element.appendChild(button);
        },
      });
      const grid = await mount({
        columns: withColumn('city', { filterPanel: { kind: 'custom', name } }),
        data: people(40),
        rowId: 'id',
        allowCustomFilters: true,
      });
      grid.openColumnFilter('city');
      const context = kept as unknown as AeGridFilterContext;
      const apply = context.apply as unknown as (model: unknown, filter: unknown) => void;
      const seen = await warnings(async () => {
        apply({ a: 1 }, { kind: 'text', op: 'explode', value: 1 });
        await grid.whenIdle();
        expect(grid.filters).to.deep.equal({ city: { kind: 'invalid' } });
        expect(grid.rowCount).to.equal(0);
        apply(() => 1, { kind: 'text', op: 'equals', value: 'Oslo' });
        await grid.whenIdle();
        expect(grid.filters).to.deep.equal({ city: { kind: 'invalid' } });
        apply({ a: 1 }, undefined);
        await grid.whenIdle();
        expect(grid.filters).to.deep.equal({ city: { kind: 'invalid' } });
      });
      expect(seen.length).to.be.greaterThan(0);
      context.clear();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(40);
      // The model the component gets back is a copy: changing it changes nothing in the grid.
      const model = { nested: { n: 1 } };
      context.apply(model, { kind: 'text', op: 'equals', value: 'Oslo' });
      await grid.whenIdle();
      model.nested.n = 2;
      (context.model as { nested: { n: number } }).nested.n = 3;
      expect((grid.filters.city as { model: unknown }).model).to.deep.equal({ nested: { n: 1 } });
      context.close();
      expect(has(grid, '[part~="filter-popup"]')).to.equal(false);
      expect(active(grid) === headerCells(grid)[5]).to.equal(true);
    });
  });

  describe('more of the other features', () => {
    it('takes a new registration of a header at the next paint and drops a removed one', async () => {
      const first = ledger();
      const second = ledger();
      const name = unique('again');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(first, (context) => {
          context.element.textContent = 'first';
        }),
      );
      const grid = await mount({
        columns: withColumn('name', { headerCell: { kind: 'custom', name } }),
        data: people(10),
        rowId: 'id',
        allowCustomHeaders: true,
      });
      expect((q(grid, '[part="header-custom"]') as HTMLElement).textContent).to.equal('first');
      AeGridClass.registerHeader(
        name,
        tracked<AeGridHeaderContext>(second, (context) => {
          context.element.textContent = 'second';
        }),
      );
      grid.data = people(11);
      await grid.whenIdle();
      expect((q(grid, '[part="header-custom"]') as HTMLElement).textContent).to.equal('second');
      expect(first.destroyed).to.equal(1);
      expect(second.created).to.equal(1);
      AeGridClass.registerHeader(name, null);
      grid.data = people(12);
      await grid.whenIdle();
      expect(has(grid, '[part="header-custom"]')).to.equal(false);
      expect(second.destroyed).to.equal(1);
      expect(
        getComputedStyle(headerCells(grid)[1].querySelector('[part="header-label"]') as HTMLElement)
          .display,
      ).to.not.equal('none');
    });

    it('asks before writing in request mode, and edits a pending value in a batch', async () => {
      const log = ledger();
      const name = unique('request');
      AeGridClass.registerCellEditor(name, inputEditor(log));
      const data = people(10);
      const before = data[2].city;
      const grid = await mount({
        columns: withColumn('city', { editable: true, editor: { kind: 'custom', name } }),
        data,
        rowId: 'id',
        allowCustomEditors: true,
      });
      const requests: Array<{ newValue: unknown; oldValue: unknown; columnId: string }> = [];
      grid.addEventListener('ae-grid-cell-edit', (event) =>
        requests.push((event as CustomEvent).detail),
      );
      grid.focusCell(2, 'city');
      press(grid, 'Enter');
      (editorInput(grid) as HTMLInputElement).value = 'Asked';
      press(grid, 'Enter');
      expect(requests.length).to.equal(1);
      expect(requests[0].newValue).to.equal('Asked');
      expect(requests[0].oldValue).to.equal(before);
      expect(requests[0].columnId).to.equal('city');
      expect(data[2].city, 'request mode writes nothing').to.equal(before);
      // A batch: the editor opens on the staged value.
      grid.editMode = 'apply';
      grid.editBatch = true;
      grid.focusCell(2, 'city');
      press(grid, 'Enter');
      (editorInput(grid) as HTMLInputElement).value = 'Staged';
      press(grid, 'Enter');
      grid.focusCell(2, 'city');
      press(grid, 'Enter');
      expect((log.contexts[log.contexts.length - 1] as AeGridEditorContext).value).to.equal(
        'Staged',
      );
      expect((editorInput(grid) as HTMLInputElement).value).to.equal('Staged');
      press(grid, 'Escape');
      grid.discardEdits();
      expect(data[2].city).to.equal(before);
      expect(log.created).to.equal(log.destroyed);
    });

    it('tells a status item the numbers of the selected cells', async () => {
      const name = unique('range');
      AeGridClass.registerStatusItem(name, {
        create(context: AeGridStatusItemContext) {
          context.element.textContent = 'none';
        },
        update(context: AeGridStatusItemContext) {
          const range = context.status.range;
          context.element.textContent = range ? `sum ${range.sum} of ${range.count}` : 'none';
        },
      });
      const data = people(30);
      const grid = await mount({
        columns: COLUMNS,
        data,
        rowId: 'id',
        statusBar: true,
        allowCustomStatusItems: true,
        statusItems: [{ kind: 'custom', name }],
      });
      grid.ranges = [{ startRow: 0, endRow: 4, startColumn: 'amount', endColumn: 'amount' }];
      await grid.whenIdle();
      const item = q(grid, '[part~="status-custom"]') as HTMLElement;
      await until(() => item.textContent !== 'none');
      let sum = 0;
      let count = 0;
      for (const person of data.slice(0, 5)) {
        if (typeof person.amount === 'number') {
          sum += person.amount;
          count++;
        }
      }
      expect(item.textContent).to.equal(`sum ${sum} of ${count}`);
      grid.ranges = [];
      await grid.whenIdle();
      await until(() => item.textContent === 'none');
      expect(item.textContent).to.equal('none');
    });

    it('reaches a custom tool panel’s tab with the arrows and opens it with Enter', async () => {
      const name = unique('keys');
      AeGridClass.registerToolPanel(name, {
        create(context: AeGridToolPanelContext) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'inside';
          context.element.appendChild(button);
        },
      });
      const grid = await mount({
        columns: COLUMNS,
        data: people(10),
        rowId: 'id',
        allowCustomToolPanels: true,
        sideBar: { panels: ['columns', 'filters', { kind: 'custom', name, label: 'Mine' }] },
      });
      const tabs = () => qa(grid, '[role="tab"]');
      expect(tabs().map((tab) => tab.tabIndex)).to.deep.equal([0, -1, -1]);
      tabs()[0].focus();
      press(grid, 'End');
      expect(active(grid) === tabs()[2]).to.equal(true);
      expect(has(grid, '[part="side-custom"]'), 'moving does not open').to.equal(false);
      await keyPress('Enter');
      expect(has(grid, '[part="side-custom"]')).to.equal(true);
      expect(tabs()[2].getAttribute('aria-expanded')).to.equal('true');
      expect(
        (q(grid, '[role="tabpanel"]') as HTMLElement).getAttribute('aria-labelledby'),
      ).to.equal(tabs()[2].id);
      await expect(grid).to.be.accessible();
      // Tab goes into the panel; Escape there returns to the tab; Enter closes the panel.
      await keyPress('Tab');
      expect((active(grid) as HTMLElement).textContent).to.equal('inside');
      await keyPress('Escape');
      expect(active(grid) === tabs()[2]).to.equal(true);
      await keyPress('Enter');
      expect(has(grid, '[part="side-custom"]')).to.equal(false);
      expect(active(grid) === tabs()[2]).to.equal(true);
    });

    it('keeps the built-in colours in dark and forced colours for the places it adds', async () => {
      const name = unique('scheme');
      const text = (context: { element: HTMLElement }) => {
        context.element.textContent = 'component';
      };
      AeGridClass.registerOverlay(name, { create: text });
      AeGridClass.registerStatusItem(name, { create: text });
      const grid = await mount({
        columns: COLUMNS,
        data: [],
        statusBar: true,
        allowCustomOverlays: true,
        allowCustomStatusItems: true,
        overlays: { empty: { kind: 'custom', name } },
        statusItems: [{ kind: 'custom', name }],
      });
      const check = async (label: string) => {
        const overlay = q(grid, '[part="overlay-custom"]') as HTMLElement;
        const builtIn = q(grid, '[part="empty"]') as HTMLElement;
        // Hidden, yet still styled: the component's text has the colour the built-in text has.
        expect(getComputedStyle(overlay).color, label).to.equal(getComputedStyle(builtIn).color);
        const item = q(grid, '[part~="status-custom"]') as HTMLElement;
        const counts = q(grid, '[part="status-counts"]') as HTMLElement;
        expect(getComputedStyle(item).color, label).to.equal(getComputedStyle(counts).color);
        // Inside the grid, above the status bar.
        const box = overlay.getBoundingClientRect();
        const bar = (q(grid, '[part="status-bar"]') as HTMLElement).getBoundingClientRect();
        expect(box.width, label).to.be.greaterThan(0);
        expect(box.bottom, label).to.be.lessThan(bar.top + 1);
        await expect(grid).to.be.accessible();
      };
      try {
        await check('light');
        await media({ colorScheme: 'dark' });
        grid.style.colorScheme = 'dark';
        await pause(50);
        await check('dark');
        grid.style.colorScheme = '';
        await media({ forcedColors: 'active' });
        await pause(50);
        await check('forced colours');
      } finally {
        await media({});
      }
    });
  });
});
