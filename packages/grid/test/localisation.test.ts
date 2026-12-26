import { expect } from '@open-wc/testing';
import { AeGrid } from '../src/index';
import type { AeGridColumn } from '../src/index';
import { columnar, mount, press, root, viewport } from './helpers';

const announcer = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null;
const live = () => announcer()?.textContent ?? '';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A clipboard that accepts every write, for the tests that copy; returns how to restore it. */
function acceptingClipboard(): () => void {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  Object.defineProperty(Navigator.prototype, 'clipboard', {
    configurable: true,
    get: () => ({ write: async () => {}, writeText: async () => {} }),
  });
  return () => {
    if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
  };
}

const columns: AeGridColumn[] = [
  { id: 'name', header: 'Name', width: 140, editable: true, editor: { required: true } },
  { id: 'amount', header: 'Amount', type: 'number', width: 110, aggregate: 'sum', editable: true },
  { id: 'joined', header: 'Joined', type: 'date', width: 130 },
  { id: 'active', header: 'Active', type: 'boolean', width: 90 },
  { id: 'city', header: 'City', width: 120 },
];
const cities = ['Oslo', 'Lima', 'Pune'];
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    name: `Name ${i}`,
    amount: i * 10,
    joined: `2024-01-${String((i % 28) + 1).padStart(2, '0')}`,
    active: i % 2 === 0,
    city: cities[i % 3],
  }));

function menuTexts(grid: AeGrid): string[] {
  return [...root(grid).querySelectorAll('[role="menu"] [role^="menuitem"]')].map(
    (item) => item.textContent ?? '',
  );
}

describe('ae-grid localisation', () => {
  describe('messages', () => {
    it('lists every key with its default text', () => {
      const defaults = AeGrid.defaultMessages;
      expect(Object.isFrozen(defaults)).to.equal(true);
      expect(defaults.empty).to.equal('No rows to show');
      expect(defaults.menuSortAscending).to.equal('Sort ascending');
      expect(defaults['nRows#one']).to.equal('{count} row');
      expect(Object.keys(defaults).length).to.be.greaterThan(150);
      for (const [key, text] of Object.entries(defaults)) {
        expect(typeof text, key).to.equal('string');
        expect(text.length, key).to.be.at.most(500);
      }
    });

    it('replaces the texts of the overlays, the menu, the filter panel and the chooser', async () => {
      const grid = await mount({ columns, data: [] });
      expect(
        (root(grid).querySelector('[part="empty"]') as HTMLElement).textContent?.trim(),
      ).to.equal('No rows to show');
      grid.messages = {
        empty: 'Keine Zeilen',
        loading: 'Lädt…',
        menuSortAscending: 'Aufsteigend sortieren',
        menuHide: 'Spalte ausblenden',
        columnMenuLabel: 'Menü der Spalte {column}',
        filterTitle: 'Filter für {column}',
        opContains: 'Enthält',
        filterMatchCase: 'Groß-/Kleinschreibung',
        close: 'Schließen',
        chooserTitle: 'Spalten',
        chooserCount: '{count} von {total} Spalten sichtbar',
        selectAllRows: 'Alle Zeilen auswählen',
      };
      await grid.whenIdle();
      // Reading gives the overrides in effect, as plain JSON.
      expect(grid.messages.empty).to.equal('Keine Zeilen');
      expect(Object.keys(grid.messages).length).to.equal(12);
      expect(
        (root(grid).querySelector('[part="empty"]') as HTMLElement).textContent?.trim(),
      ).to.equal('Keine Zeilen');
      grid.loading = true;
      await grid.whenIdle();
      expect(
        (root(grid).querySelector('[part="loading"]') as HTMLElement).textContent?.trim(),
      ).to.equal('Lädt…');
      grid.loading = false;
      grid.data = rows(20);
      await grid.whenIdle();

      // Header controls are named again, in place.
      const button = (grid.getCellElement(-1, 'name') as HTMLElement).querySelector(
        '[part="header-menu-button"]',
      ) as HTMLElement;
      expect(button.getAttribute('aria-label')).to.equal('Menü der Spalte Name');
      grid.openColumnMenu('name');
      const items = menuTexts(grid);
      expect(items[0]).to.equal('Aufsteigend sortieren');
      // Keys that are not overridden keep their default.
      expect(items[1]).to.equal('Sort descending');
      expect(items).to.include('Spalte ausblenden');
      press(grid, 'Escape');

      grid.openColumnFilter('name');
      const panel = root(grid).querySelector('[part="filter-panel"]') as HTMLElement;
      expect((panel.querySelector('[part="popup-title"]') as HTMLElement).textContent).to.equal(
        'Filter für Name',
      );
      expect((panel.querySelector('.filter-condition option') as HTMLElement).textContent).to.equal(
        'Enthält',
      );
      expect(panel.textContent).to.contain('Groß-/Kleinschreibung');
      const buttons = [...panel.querySelectorAll('button')].map((el) => el.textContent);
      expect(buttons).to.deep.equal(['Clear', 'Schließen']);
      (panel.querySelector('button:last-of-type') as HTMLElement).click();

      grid.openColumnChooser();
      const chooser = root(grid).querySelector('[part="column-chooser"]') as HTMLElement;
      expect((chooser.querySelector('[part="popup-title"]') as HTMLElement).textContent).to.equal(
        'Spalten',
      );
      expect((chooser.querySelector('[part="popup-note"]') as HTMLElement).textContent).to.equal(
        '5 von 5 Spalten sichtbar',
      );
      await expect(grid).to.be.accessible();

      // Back to the defaults.
      grid.messages = {};
      await grid.whenIdle();
      expect(grid.messages).to.deep.equal({});
      expect(
        (
          (grid.getCellElement(-1, 'name') as HTMLElement).querySelector(
            '[part="header-menu-button"]',
          ) as HTMLElement
        ).getAttribute('aria-label'),
      ).to.equal('Name column menu');
    });

    it('uses the overrides in announcements, with placeholders and plural forms', async () => {
      const grid = await mount({
        columns,
        data: rows(30),
        rowId: 'id',
        editMode: 'apply',
        messages: {
          sortedBy: 'Sortiert nach {columns}',
          sortAscending: '{column} aufsteigend',
          sortDescending: '{column} absteigend',
          listJoin: ', dann ',
          sortCleared: 'Sortierung aufgehoben',
          rowsShown: '{count} von {total} Zeilen',
          rangeSelected: '{rows} mal {columns} ausgewählt',
          nRows: '{count} Zeilen',
          'nRows#one': '{count} Zeile',
          nColumns: '{count} Spalten',
          'nColumns#one': '{count} Spalte',
          copied: '{rows} und {columns} kopiert',
          editRequired: 'Pflichtfeld',
          editInvalid: '{column}: {message} (Escape verwirft)',
          editUndo: 'Rückgängig: {cells}',
          nCells: '{count} Zellen',
          'nCells#one': '{count} Zelle',
          groupedByLevels: 'Gruppiert nach {columns}',
          groupLabel: '{column} = {value}',
          total: 'Summe',
        },
      });
      grid.sort = [
        { column: 'city', direction: 'asc' },
        { column: 'amount', direction: 'desc' },
      ];
      await grid.whenIdle();
      expect(live()).to.equal('Sortiert nach City aufsteigend, dann Amount absteigend');
      grid.sort = [];
      await grid.whenIdle();
      expect(live()).to.equal('Sortierung aufgehoben');
      grid.quickFilter = 'oslo';
      await grid.whenIdle();
      expect(live()).to.equal('10 von 30 Zeilen');
      grid.quickFilter = '';
      await grid.whenIdle();

      // Plural variants: one row, several columns.
      grid.focusCell(2, 'name');
      press(grid, 'ArrowRight', { shiftKey: true });
      expect(live()).to.equal('1 Zeile mal 2 Spalten ausgewählt');
      press(grid, 'ArrowDown', { shiftKey: true });
      expect(live()).to.equal('2 Zeilen mal 2 Spalten ausgewählt');
      const restore = acceptingClipboard();
      try {
        await grid.copy();
      } finally {
        restore();
      }
      expect(live()).to.equal('2 Zeilen und 2 Spalten kopiert');
      press(grid, 'Escape');

      // A validation message, in the editor and announced.
      grid.focusCell(1, 'name');
      press(grid, 'F2');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }),
      );
      expect(
        (root(grid).querySelector('[part="editor-message"]') as HTMLElement).textContent,
      ).to.equal('Pflichtfeld');
      expect(live()).to.equal('Name: Pflichtfeld (Escape verwirft)');
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
      );
      grid.applyEdits([{ rowId: 'r1', columnId: 'name', value: 'Changed' }]);
      grid.undo();
      expect(live()).to.equal('Rückgängig: 1 Zelle');

      grid.group = [{ column: 'city' }];
      grid.grandTotal = true;
      await grid.whenIdle();
      expect(live()).to.equal('Gruppiert nach City');
      const label = root(grid).querySelector('[part="group-label"]') as HTMLElement;
      expect(label.textContent).to.equal('City = Lima');
      expect(grid.getRow(0)?.kind).to.equal('group');
      grid.scrollToRow(grid.rowCount - 1);
      await grid.whenIdle();
      const totals = [...root(grid).querySelectorAll('[part~="total-row"] [part="group-label"]')];
      expect(totals.map((el) => el.textContent)).to.deep.equal(['Summe']);
    });

    it('routes every text the grid shows or announces through the table', async function () {
      this.timeout(40000);
      // Every message, every header and every text value is marked; whatever shows up unmarked
      // was written past the table.
      const mark = '§';
      const marked = Object.fromEntries(
        Object.entries(AeGrid.defaultMessages).map(([key, text]) => [key, mark + text]),
      );
      const said: string[] = [];
      const grid = await mount({
        columns: columns.map((col) => ({ ...col, header: mark + col.header })),
        data: rows(40).map((item) => ({ ...item, name: mark + item.name, city: mark + item.city })),
        rowId: 'id',
        editMode: 'apply',
        selectionMode: 'multiple',
        checkboxSelection: true,
        filterRow: true,
        rowNumbers: true,
        rowDrag: true,
        columnGroups: [
          { id: 'g', header: `${mark}Group`, children: ['name', 'amount'], collapsible: true },
        ],
        messages: marked,
      });
      const region = announcer() as HTMLElement;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node.textContent) said.push(node.textContent);
        }
      });
      observer.observe(region, { childList: true, characterData: true, subtree: true });

      const unmarked = (): string[] => {
        const bad: string[] = [];
        const ok = (text: string) => text.startsWith(mark) || /^[\d\s.,:()/–-]*$/.test(text);
        const shadow = root(grid);
        for (const el of shadow.querySelectorAll('*')) {
          for (const name of ['aria-label', 'placeholder', 'title']) {
            const value = el.getAttribute(name);
            if (value !== null && !ok(value)) bad.push(`${name}="${value}"`);
          }
        }
        const containers = shadow.querySelectorAll(
          '[part~="popup"], [part="empty"], [part="loading"], [part~="group-row"], [part~="total-row"], [part="editor-message"], [part="filter-cell"], [part="busy"], .tone-descriptions',
        );
        for (const container of containers) {
          const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = (node.nodeValue ?? '').trim();
            const parent = node.parentElement as HTMLElement;
            // Values of a boolean and what a number or date format writes are data.
            if (parent.closest('.group-value, [part="group-value"]')) continue;
            if (parent.tagName === 'OPTION' && /^(true|false)$/.test(text)) continue;
            // Values listed by a set filter are formatted data.
            if (
              parent.closest('[role="option"]') &&
              /^(true|false|\w{3} \d{1,2}, \d{4})$/.test(text)
            ) {
              continue;
            }
            if (text && !ok(text)) bad.push(`text "${text}" in ${container.getAttribute('part')}`);
          }
        }
        return bad;
      };
      expect(unmarked()).to.deep.equal([]);

      // Column menu, filter panels (condition and values), chooser.
      grid.openColumnMenu('name');
      expect(menuTexts(grid).length).to.be.greaterThan(10);
      expect(unmarked()).to.deep.equal([]);
      press(grid, 'Escape');
      for (const id of ['name', 'amount', 'joined', 'active']) {
        grid.openColumnFilter(id);
        await pause(50);
        expect(unmarked(), `filter panel of ${id}`).to.deep.equal([]);
        const mode = root(grid).querySelector<HTMLSelectElement>(
          '[part="filter-panel"] > .popup-field select',
        );
        if (mode && mode.value !== 'values') {
          mode.value = 'values';
          mode.dispatchEvent(new Event('change'));
          await pause(80);
          expect(unmarked(), `values of ${id}`).to.deep.equal([]);
        }
        grid.closePopups();
      }
      grid.openColumnChooser();
      expect(unmarked()).to.deep.equal([]);
      grid.closePopups();

      // Filters in effect: descriptions in the header and the filter row.
      grid.filters = {
        name: { kind: 'text', op: 'contains', value: mark },
        amount: { kind: 'number', op: 'between', value: 0, valueTo: 300 },
        city: { kind: 'set', values: [`${mark}Oslo`, `${mark}Lima`] },
        active: { kind: 'set', values: [true] },
      };
      await grid.whenIdle();
      expect(unmarked()).to.deep.equal([]);
      const described = [
        ...root(grid).querySelectorAll('[role="columnheader"][aria-describedby]'),
      ].map(
        (cell) =>
          root(grid).getElementById(cell.getAttribute('aria-describedby') as string)?.textContent ??
          '',
      );
      expect(described.length).to.equal(4);
      for (const text of described)
        expect(text.startsWith(`${mark}Filtered: ${mark}`)).to.equal(true);
      grid.filters = {};
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.whenIdle();
      grid.sort = [];
      await grid.whenIdle();

      // Ranges, clipboard, export.
      grid.focusCell(1, 'name');
      press(grid, 'ArrowDown', { shiftKey: true });
      const restore = acceptingClipboard();
      try {
        await grid.copy();
      } finally {
        restore();
      }
      grid.paste(`${mark}x\n${mark}y`);
      press(grid, 'Escape');
      await grid.exportCsv();
      await grid.exportXlsx();

      // Editing: an invalid value, undo, clearing cells.
      grid.focusCell(2, 'name');
      press(grid, 'F2');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }),
      );
      expect(unmarked()).to.deep.equal([]);
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
      );
      grid.undo();
      grid.redo();
      grid.focusCell(3, 'amount');
      press(grid, 'Delete');

      // Columns: move, pin, hide, reset; column group; row move.
      grid.focusCell(-1, 'city');
      press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
      press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
      press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
      grid.openColumnMenu('city');
      const item = (text: string) =>
        [...root(grid).querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find(
          (el) => el.textContent === mark + text,
        ) as HTMLElement;
      item('Pin left').click();
      await grid.whenIdle();
      grid.openColumnMenu('city');
      item('Unpin').click();
      await grid.whenIdle();
      grid.openColumnMenu('city');
      item('Hide column').click();
      await grid.whenIdle();
      grid.openColumnMenu('name');
      item('Reset columns').click();
      await grid.whenIdle();
      grid.setColumnGroupCollapsed('g', true);
      grid.setColumnGroupCollapsed('g', false);
      grid.focusCell(4, 'name');
      press(grid, 'ArrowDown', { altKey: true });
      press(grid, 'ArrowUp', { altKey: true });

      // Grouping with a total row, expand and collapse all.
      grid.group = [{ column: 'city' }];
      grid.grandTotal = true;
      await grid.whenIdle();
      grid.expandAll();
      grid.collapseAll();
      await grid.whenIdle();
      expect(unmarked()).to.deep.equal([]);
      grid.focusCell(1, 'name');
      press(grid, 'ArrowDown', { altKey: true });
      grid.group = [];
      await grid.whenIdle();

      observer.disconnect();
      expect(said.length).to.be.greaterThan(20);
      expect(said.filter((text) => !text.startsWith(mark))).to.deep.equal([]);
    });

    it('routes the texts of the context menu, find, notes, fill, batch, editors, side bar and builder through the table', async function () {
      this.timeout(90000);
      // As above, for what the third wave added. Every message, header, option label and text
      // value carries the mark; what a surface shows or the grid announces without it was
      // written past the table. Month and weekday names come from `Intl`, in the grid's locale.
      const mark = '§';
      const defaults = AeGrid.defaultMessages;
      const marked = Object.fromEntries(
        Object.entries(defaults).map(([key, text]) => [key, mark + text]),
      );
      const m = (text: string) => mark + text;
      const said: string[] = [];
      const statuses = ['open', 'closed', 'blocked'];
      const data = Array.from({ length: 30 }, (_, i) => ({
        id: `r${i}`,
        name: m(`Name ${i}`),
        url: `https://example.com/${i}`,
        amount: i * 10,
        share: 0.5,
        joined: `2024-01-${String((i % 28) + 1).padStart(2, '0')}`,
        seen: `2024-03-05T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
        at: '09:30',
        active: i % 2 === 0,
        status: m(statuses[i % 3]),
        tags: [m('red'), m('blue')],
        owner: m('Ada'),
        stars: (i % 5) + 1,
        done: i % 3 === 0,
        ticket: m(`T-${i}`),
        trend: [1, 3, 2, 5],
      }));
      const grid = await mount(
        {
          columns: [
            {
              id: 'name',
              header: m('Name'),
              width: 120,
              editable: true,
              editor: { required: true },
              cell: { kind: 'link', hrefField: 'url' },
            },
            {
              id: 'amount',
              header: m('Amount'),
              type: 'number',
              width: 90,
              editable: true,
              aggregate: 'sum',
              editor: { spinner: true, min: 0, max: 1000 },
            },
            {
              id: 'share',
              header: m('Share'),
              type: 'number',
              width: 80,
              editable: true,
              format: { kind: 'percent' },
            },
            { id: 'joined', header: m('Joined'), type: 'date', width: 110, editable: true },
            {
              id: 'seen',
              header: m('Seen'),
              type: 'date',
              width: 150,
              editable: true,
              editor: { kind: 'datetime' },
            },
            {
              id: 'at',
              header: m('At'),
              width: 70,
              editable: true,
              editor: { kind: 'time', min: '08:00', max: '18:00' },
            },
            {
              id: 'active',
              header: m('Active'),
              type: 'boolean',
              width: 70,
              editable: true,
              editor: { kind: 'checkbox' },
            },
            {
              id: 'status',
              header: m('Status'),
              width: 100,
              editable: true,
              editor: {
                kind: 'richSelect',
                options: statuses.map((value) => ({
                  value: m(value),
                  label: m(value),
                  description: m('about'),
                  group: m('Group'),
                })),
              },
              cell: { kind: 'badge' },
            },
            {
              id: 'tags',
              header: m('Tags'),
              width: 120,
              editable: true,
              editor: {
                kind: 'richSelect',
                multiple: true,
                options: [m('red'), m('blue'), m('green')],
              },
            },
            {
              id: 'owner',
              header: m('Owner'),
              width: 90,
              editable: true,
              editor: { kind: 'richSelect', asyncOptions: true },
            },
            {
              id: 'total',
              header: m('Total'),
              width: 80,
              formula: '[amount] * 2',
              aggregate: 'sum',
            },
            { id: 'ratio', header: m('Ratio'), width: 80, formula: '1 / ([amount] - [amount])' },
            { id: 'broken', header: m('Broken'), width: 80, formula: '[nowhere] +' },
            { id: 'f1', header: m('F1'), width: 50, formula: 'NOPE(1)' },
            { id: 'f2', header: m('F2'), width: 50, formula: 'ROUND()' },
            { id: 'f3', header: m('F3'), width: 50, formula: '[f4] + 1' },
            { id: 'f4', header: m('F4'), width: 50, formula: '[f3] + 1' },
            { id: 'f5', header: m('F5'), width: 50, formula: '[f1] + 1' },
            { id: 'f6', header: m('F6'), width: 50, formula: '[missing] + 1' },
            {
              id: 'stars',
              header: m('Stars'),
              type: 'number',
              width: 90,
              cell: { kind: 'rating' },
            },
            {
              id: 'done',
              header: m('Done'),
              type: 'boolean',
              width: 70,
              cell: { kind: 'boolean' },
            },
            {
              id: 'ticket',
              header: m('Ticket'),
              width: 90,
              cell: { kind: 'button', label: m('Open') },
            },
            { id: 'trend', header: m('Trend'), width: 90, cell: { kind: 'sparkline' } },
          ] as never,
          data,
          rowId: 'id',
          locale: 'en-US',
          editMode: 'apply',
          editBatch: true,
          fillHandle: true,
          selectionMode: 'multiple',
          notes: [
            {
              rowId: 'r1',
              columnId: 'name',
              text: m('A note'),
              author: m('Ada'),
              time: '2024-05-01T10:00:00Z',
            },
          ],
          sideBar: { open: 'columns' },
          advancedFilterBar: true,
          messages: marked,
        },
        { width: 2300, height: 500 },
      );
      const region = announcer() as HTMLElement;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node.textContent) said.push(node.textContent);
        }
      });
      observer.observe(region, { childList: true, characterData: true, subtree: true });

      const shadow = root(grid);
      const SURFACES =
        '[part~="popup"], [part="chrome"], [part="editor"], [part="empty"], [part~="group-row"], [part~="total-row"], [part~="note"], [role="dialog"], [role="listbox"], [role="menu"], [role="tooltip"], [role="search"]';
      const calendarText =
        /^((January|February|March|April|May|June|July|August|September|October|November|December) \d{4}|(Sun|Mon|Tue|Wed|Thu|Fri|Sat|Su|Mo|Tu|We|Th|Fr|Sa|S|M|T|W|F)|(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)(, \w+ \d{1,2}, \d{4})?|\w+ \d{1,2}, \d{4}(, \d{1,2}:\d{2}(:\d{2})? (AM|PM))?)$/;
      const ok = (text: string) =>
        text.startsWith(mark) ||
        /^[\d\s.,:()/%–×✓✗★☆▲▼⋮…·‹›«»+-]*$/.test(text) ||
        calendarText.test(text);
      // English that is still there once every marked message has been taken out.
      const phrases = Object.values(defaults)
        .filter((text) => text.length >= 8 && !text.includes('{'))
        .sort((a, b) => b.length - a.length);
      const english = (text: string): string[] => {
        let rest = text;
        for (const phrase of phrases) rest = rest.split(mark + phrase).join(' ');
        return phrases.filter((phrase) => rest.includes(phrase));
      };
      const unmarked = (): string[] => {
        const bad: string[] = [];
        for (const el of shadow.querySelectorAll('*')) {
          for (const name of [
            'aria-label',
            'placeholder',
            'title',
            'aria-description',
            'aria-roledescription',
          ]) {
            const value = el.getAttribute(name);
            if (value !== null && value !== '' && !ok(value)) bad.push(`${name}="${value}"`);
          }
        }
        const described = new Set<Element>();
        for (const el of shadow.querySelectorAll('[aria-describedby]')) {
          for (const id of (el.getAttribute('aria-describedby') ?? '').split(/\s+/)) {
            const target = id ? shadow.getElementById(id) : null;
            if (target) described.add(target);
          }
        }
        for (const container of [...shadow.querySelectorAll(SURFACES), ...described]) {
          const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = (node.nodeValue ?? '').trim();
            const parent = node.parentElement as HTMLElement;
            if (parent.closest('[part="group-value"], .group-value, style')) continue;
            if (parent.tagName === 'OPTION' && /^(true|false)$/.test(text)) continue;
            if (text && !ok(text)) {
              bad.push(
                `text "${text}" in ${container.getAttribute('part') ?? container.getAttribute('role')}`,
              );
            }
          }
          bad.push(...english(container.textContent ?? '').map((phrase) => `bare "${phrase}"`));
        }
        return [...new Set(bad)];
      };
      const check = (state: string) => expect(unmarked(), state).to.deep.equal([]);
      const part = <T extends HTMLElement = HTMLElement>(name: string) =>
        shadow.querySelector<T>(`[part~="${name}"]`);
      const type = (input: HTMLInputElement | HTMLTextAreaElement, text: string) => {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      };
      check('at rest');

      // Context menu: on a cell with a note, on one without, every submenu, on a group row.
      for (const [rowIndex, id] of [
        [1, 'name'],
        [2, 'amount'],
        [3, 'total'],
        [3, 'ticket'],
      ] as const) {
        grid.focusCell(rowIndex, id);
        press(grid, 'F10', { shiftKey: true });
        await grid.whenIdle();
        expect(part('context-menu'), `${id} menu`).to.not.equal(null);
        check(`menu on ${id}`);
        const parents = [
          ...shadow.querySelectorAll<HTMLElement>('[part~="context-menu"] [aria-haspopup="menu"]'),
        ];
        for (const item of parents) {
          item.focus();
          press(grid, 'ArrowRight');
          await pause(20);
          check(`submenu ${item.textContent} on ${id}`);
          press(grid, 'ArrowLeft');
        }
        grid.closeContextMenu();
      }

      // Find: the bar, a count, no matches, stepping.
      grid.focusCell(0, 'name');
      press(grid, 'f', { ctrlKey: true });
      check('find bar');
      type(part<HTMLInputElement>('find-input') as HTMLInputElement, 'Name 1');
      await pause(80);
      check('find with matches');
      press(grid, 'Enter');
      press(grid, 'F3');
      type(part<HTMLInputElement>('find-input') as HTMLInputElement, 'zzzz');
      await pause(80);
      check('find without matches');
      type(part<HTMLInputElement>('find-input') as HTMLInputElement, 'Name 2');
      await pause(80);
      press(grid, 'Escape');
      expect(part('find-bar')).to.equal(null);

      // Notes: the popover with author and time, the editor, save and delete.
      grid.showNote(1, 'name');
      await grid.whenIdle();
      expect(part('note')).to.not.equal(null);
      check('note popover');
      grid.editNote(1, 'name');
      await grid.whenIdle();
      check('note editor');
      type(part<HTMLTextAreaElement>('note-input') as HTMLTextAreaElement, m('Changed'));
      const noteButtons = () => [
        ...(part('note-editor') as HTMLElement).querySelectorAll('button'),
      ];
      const save = () => noteButtons().find((el) => el.textContent === m('Save')) as HTMLElement;
      save().click();
      await grid.whenIdle();
      grid.editNote(4, 'amount');
      await grid.whenIdle();
      check('new note editor');
      type(part<HTMLTextAreaElement>('note-input') as HTMLTextAreaElement, m('Another'));
      save().click();
      await grid.whenIdle();
      grid.editNote(4, 'amount');
      await grid.whenIdle();
      type(part<HTMLTextAreaElement>('note-input') as HTMLTextAreaElement, '');
      save().click();
      await grid.whenIdle();
      expect(part('note-editor')).to.equal(null);

      // Fill and batch: staged cells, their description, refused cells, commit and discard.
      grid.focusCell(3, 'amount');
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      grid.focusCell(4, 'amount');
      grid.ranges = [{ startRow: 4, endRow: 6, startColumn: 'amount', endColumn: 'total' }];
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      press(grid, 'r', { ctrlKey: true });
      await grid.whenIdle();
      press(grid, 'Escape');
      expect(grid.pendingCount).to.be.greaterThan(0);
      check('pending cells');
      grid.focusCell(5, 'total');
      grid.paste(m('x'));
      grid.focusCell(5, 'amount');
      grid.paste('not a number');
      await grid.whenIdle();
      await grid.commitEdits();
      await grid.whenIdle();
      grid.focusCell(6, 'amount');
      press(grid, 'Delete');
      grid.discardEdits();
      await grid.whenIdle();
      check('after commit and discard');

      // Editors: every kind, its popup, and a refused value.
      const editorInput = () => part<HTMLInputElement>('editor-input') as HTMLInputElement;
      grid.startEditing(2, 'name');
      type(editorInput(), '');
      press(grid, 'Enter');
      check('required');
      press(grid, 'Escape');
      grid.startEditing(2, 'amount');
      check('spinner');
      type(editorInput(), '5000');
      press(grid, 'Enter');
      check('number above max');
      type(editorInput(), 'abc');
      press(grid, 'Enter');
      check('not a number');
      press(grid, 'Escape');
      grid.startEditing(2, 'share');
      check('percent');
      press(grid, 'Escape');
      for (const id of ['joined', 'seen']) {
        grid.startEditing(2, id);
        check(`${id} editor`);
        press(grid, 'F4');
        await pause(30);
        expect(shadow.querySelector('[part~="editor-calendar"]'), id).to.not.equal(null);
        check(`${id} calendar`);
        press(grid, 'PageDown');
        check(`${id} calendar, next month`);
        press(grid, 'Escape');
        press(grid, 'Escape');
      }
      grid.startEditing(2, 'at');
      check('time');
      type(editorInput(), '07:00');
      press(grid, 'Enter');
      check('time before min');
      type(editorInput(), 'soon');
      press(grid, 'Enter');
      check('not a time');
      press(grid, 'Escape');
      grid.startEditing(2, 'active');
      check('checkbox');
      press(grid, 'Escape');
      grid.startEditing(2, 'status');
      press(grid, 'ArrowDown');
      await pause(30);
      check('rich select list');
      type(editorInput(), 'zzzz');
      await pause(30);
      check('rich select without matches');
      press(grid, 'Enter');
      check('not a choice');
      press(grid, 'Escape');
      press(grid, 'Escape');
      grid.startEditing(2, 'tags');
      press(grid, 'ArrowDown');
      await pause(30);
      check('multiple select');
      press(grid, 'Enter');
      await pause(30);
      check('multiple select, chosen');
      press(grid, 'Escape');
      press(grid, 'Escape');
      const asked = new Promise<string>((resolve) =>
        grid.addEventListener(
          'ae-grid-editor-options-request',
          (event) => resolve((event as CustomEvent).detail.requestId),
          { once: true },
        ),
      );
      grid.startEditing(2, 'owner');
      press(grid, 'ArrowDown');
      await pause(30);
      check('async select, loading');
      grid.provideEditorOptions(await asked, [
        { value: m('Ada'), label: m('Ada') },
        { value: m('Bo'), label: m('Bo') },
      ]);
      await pause(30);
      check('async select, loaded');
      press(grid, 'Escape');
      press(grid, 'Escape');
      expect(part('editor')).to.equal(null);
      grid.discardEdits();
      await grid.whenIdle();

      // Renderer cells: Space and Enter on the button, the names of the images.
      grid.focusCell(2, 'ticket');
      press(grid, 'Enter');
      check('renderers');

      // Side bar: the columns panel with its zones, then the filters panel.
      const tabs = [...shadow.querySelectorAll<HTMLElement>('[role="tab"]')];
      expect(tabs.length).to.equal(2);
      check('columns panel');
      const treeEl = shadow.querySelector('[role="tree"]') as HTMLElement;
      treeEl.focus();
      for (const [key, init] of [
        [' ', {}],
        [' ', {}],
        ['ArrowDown', { altKey: true }],
        ['ArrowUp', { altKey: true }],
      ] as const) {
        treeEl.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            composed: true,
            cancelable: true,
            ...init,
          }),
        );
        await grid.whenIdle();
      }
      const zoneSelects = [
        ...shadow.querySelectorAll<HTMLSelectElement>('[part="side-zone"] select'),
      ];
      expect(zoneSelects.length).to.be.greaterThan(1);
      // Row groups and Values; the Pivot columns zone is exercised with the pivot, further down.
      for (const select of zoneSelects.filter((el) =>
        /^(groups|values):add$/.test(el.getAttribute('data-k') ?? ''),
      )) {
        const option = [...select.options].find(
          (el) => el.value === 'status' || el.value === 'stars',
        );
        if (!option) continue;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await grid.whenIdle();
        await pause(0);
      }
      check('columns panel with a group and values');
      grid.expandAll();
      await grid.whenIdle();
      check('grouped');
      // The context menu of a group row.
      grid.focusCell(0, 'name');
      press(grid, 'F10', { shiftKey: true });
      await grid.whenIdle();
      expect(part('context-menu')).to.not.equal(null);
      check('menu on a group row');
      grid.closeContextMenu();
      grid.group = [];
      await grid.whenIdle();
      tabs[1].click();
      await grid.whenIdle();
      await pause(0);
      check('filters panel');
      for (const head of [
        ...shadow.querySelectorAll<HTMLElement>('[part="side-section-head"]'),
      ].slice(0, 6)) {
        head.click();
        await grid.whenIdle();
        await pause(30);
        check(`filters panel, ${head.textContent}`);
      }
      grid.filters = { name: { kind: 'text', op: 'contains', value: mark } };
      await grid.whenIdle();
      await pause(0);
      check('filters panel with a filter');
      grid.filters = {};

      // Advanced filter: the bar with a mistake and with a filter in words, the builder.
      const field = part<HTMLInputElement>('advanced-filter-input') as HTMLInputElement;
      field.focus();
      for (const text of [
        '[nowhere] = 1 and (',
        `[${m('Amount')}] > abc`,
        `[${m('Active')}] between 1`,
        `[${m('Amount')}] >`,
        `[${m('Joined')}] > "soon"`,
        `[${m('Active')}] = 2`,
        `([${m('Amount')}] > 1`,
        `[${m('Amount')}] > 1 )`,
        `[${m('Amount')}] > 1 extra`,
        `[${m('Name')}] = "unclosed`,
        `[${m('Amount')}] > 1 ^`,
        `[${m('Amount')}`,
        `> 1`,
        `${'('.repeat(40)}[${m('Amount')}] > 1${')'.repeat(40)}`,
      ]) {
        type(field, text);
        press(grid, 'Enter');
        await grid.whenIdle();
        expect(grid.advancedFilter, text).to.equal(null);
        check(`expression with a mistake: ${text.slice(0, 30)}`);
      }
      // (While the field has the focus, what is being typed and its mistake stay.)
      grid.focusCell(0, 'name');
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { column: 'name', kind: 'text', op: 'contains', value: mark },
          {
            op: 'not',
            conditions: [
              { column: 'amount', kind: 'number', op: 'between', value: 5000, valueTo: 9000 },
            ],
          },
          {
            op: 'or',
            conditions: [
              { column: 'joined', kind: 'date', op: 'after', value: '2023-01-01' },
              { column: 'status', kind: 'set', values: [m('open')] },
              { column: 'total', kind: 'number', op: 'blank' },
              { column: 'active', kind: 'set', values: [true] },
              { column: 'done', kind: 'set', values: [false] },
            ],
          },
        ],
      } as never;
      await grid.whenIdle();
      const words = part('advanced-filter-summary')?.textContent ?? '';
      for (const key of ['advAnd', 'advOr', 'advNot'] as const) {
        expect(words, key).to.contain(mark + defaults[key]);
      }
      check('advanced filter in words');
      grid.openAdvancedFilter();
      await grid.whenIdle();
      expect(part('advanced-filter-popup')).to.not.equal(null);
      const choices = [...(part('advanced-filter-popup') as HTMLElement).querySelectorAll('option')]
        .map((option) => option.textContent)
        .join('|');
      for (const key of ['advOpIsTrue', 'advOpIsFalse'] as const) {
        expect(choices, key).to.contain(mark + defaults[key]);
      }
      check('builder');
      const builderButtons = () => [
        ...(part('advanced-filter-popup') as HTMLElement).querySelectorAll('button'),
      ];
      // Add a condition and leave it incomplete: Apply points at it.
      builderButtons()
        .find((el) => el.textContent === m('Add condition'))
        ?.click();
      builderButtons()
        .find((el) => el.textContent === m('Add group'))
        ?.click();
      await grid.whenIdle();
      builderButtons()
        .find((el) => el.textContent === m('Apply'))
        ?.click();
      await grid.whenIdle();
      check('builder with an incomplete condition');
      grid.closeAdvancedFilter();
      grid.advancedFilter = null;
      await grid.whenIdle();

      // Formula issues are reported in the page's words too.
      expect(grid.formulaIssues.length).to.be.greaterThan(0);
      for (const issue of grid.formulaIssues) {
        expect(issue.message.startsWith(mark), issue.message).to.equal(true);
      }

      observer.disconnect();
      expect(said.length).to.be.greaterThan(15);
      expect(said.filter((text) => !text.startsWith(mark))).to.deep.equal([]);
    });

    it('ignores input that is not message data', async () => {
      const grid = await mount({ columns, data: [] });
      const long = 'x'.repeat(5000);
      const many: Record<string, string> = {};
      for (let i = 0; i < 20_000; i++) many[`unknown${i}`] = 'x';
      const proto = JSON.parse('{"__proto__": {"empty": "polluted"}, "constructor": "x"}');
      for (const input of [
        'Keine Zeilen',
        42,
        ['a'],
        () => 'x',
        { empty: 5, loading: null, menuHide: { toString: () => 'x' }, nope: 'x' },
        many,
        proto,
      ]) {
        (grid as unknown as { messages: unknown }).messages = input;
        await grid.whenIdle();
        expect(grid.messages).to.deep.equal({});
        expect(
          (root(grid).querySelector('[part="empty"]') as HTMLElement).textContent?.trim(),
        ).to.equal('No rows to show');
      }
      expect(({} as Record<string, unknown>).empty).to.equal(undefined);

      // Too long: cut. Markup: text. Unknown placeholders: left as written.
      grid.messages = {
        empty: long,
        loading: '<img src=x onerror="window.__pwned = 1">',
        rowsShown: '{count} / {total} {nope} {constructor} {__proto__}',
        'nRows#bogus': 'x',
        'nRows#few': '{count} rows (few)',
      };
      await grid.whenIdle();
      expect(grid.messages.empty.length).to.equal(500);
      expect(Object.keys(grid.messages).sort()).to.deep.equal([
        'empty',
        'loading',
        'nRows#few',
        'rowsShown',
      ]);
      grid.loading = true;
      await grid.whenIdle();
      const loading = root(grid).querySelector('[part="loading"]') as HTMLElement;
      expect(loading.querySelector('img')).to.equal(null);
      expect(loading.textContent?.trim()).to.equal('<img src=x onerror="window.__pwned = 1">');
      expect((window as unknown as { __pwned?: number }).__pwned).to.equal(undefined);
      grid.loading = false;
      grid.data = rows(10);
      grid.quickFilter = 'oslo';
      await grid.whenIdle();
      expect(live()).to.equal('4 / 10 {nope} {constructor} {__proto__}');
      // The returned object is a copy.
      grid.messages.empty = 'changed';
      expect(grid.messages.empty.length).to.equal(500);
    });

    it('picks plural forms by the locale', async () => {
      const grid = await mount({
        columns,
        data: rows(30),
        locale: 'pl',
        messages: {
          rangeSelected: '{rows} × {columns}',
          'nRows#one': '{count} wiersz',
          'nRows#few': '{count} wiersze',
          'nRows#many': '{count} wierszy',
          nRows: '{count} wiersza',
          nColumns: '{count} kol.',
        },
      });
      grid.focusCell(0, 'name');
      const expected = ['2 wiersze', '3 wiersze', '4 wiersze', '5 wierszy'];
      for (const text of expected) {
        press(grid, 'ArrowDown', { shiftKey: true });
        expect(live()).to.equal(`${text} × 1 kol.`);
      }
      grid.ranges = [{ startRow: 0, startColumn: 'name' }];
      press(grid, 'ArrowRight', { shiftKey: true });
      expect(live()).to.equal('1 wiersz × 2 kol.');
    });
  });

  describe('right to left', () => {
    const wide = (count: number) => {
      const { columns: cols, data } = columnar(count, 30);
      return {
        data,
        columns: cols.map((col, i) => ({
          ...col,
          width: 100,
          pin: i === 0 ? ('left' as const) : i === 29 ? ('right' as const) : undefined,
        })),
      };
    };
    const box = (grid: AeGrid, row: number, column: string) =>
      (grid.getCellElement(row, column) as HTMLElement).getBoundingClientRect();
    const cellText = (grid: AeGrid, row: number, column: string) =>
      (grid.getCellElement(row, column) as HTMLElement).textContent ?? '';
    const number = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

    it('renders pinned columns at the start and end edges with 100,000 rows', async function () {
      this.timeout(40000);
      const { columns: cols, data } = wide(100_000);
      const grid = await mount({ columns: cols, data, dir: 'rtl' });
      const el = viewport(grid);
      const view = el.getBoundingClientRect();
      const right = view.left + el.clientLeft + el.clientWidth;
      const left = right - el.clientWidth;
      // `pin: 'left'` is the inline start: the right edge. `pin: 'right'` the left edge.
      expect(Math.round(box(grid, 0, 'c0').right)).to.equal(Math.round(right));
      expect(Math.round(box(grid, 0, 'c29').left)).to.equal(Math.round(left));
      expect(Math.round(box(grid, -1, 'c0').right)).to.equal(Math.round(right));
      // Unpinned columns follow from the start edge leftwards.
      expect(Math.round(box(grid, 0, 'c1').right)).to.equal(Math.round(right - 100));
      expect(Math.round(box(grid, 0, 'c2').right)).to.equal(Math.round(right - 200));
      expect(getComputedStyle(grid.getCellElement(0, 'c1') as HTMLElement).direction).to.equal(
        'rtl',
      );
      await expect(grid).to.be.accessible();

      // Horizontal scrolling: in a right-to-left container `scrollLeft` is zero or negative.
      el.scrollLeft = -500;
      el.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      expect(el.scrollLeft).to.equal(-500);
      // The pinned columns stay; the column 500 px further on is now next to the start pin.
      expect(Math.round(box(grid, 0, 'c0').right)).to.equal(Math.round(right));
      expect(Math.round(box(grid, 0, 'c29').left)).to.equal(Math.round(left));
      expect(Math.round(box(grid, 0, 'c6').right)).to.equal(Math.round(right - 100));
      // Only the columns in sight are rendered, and what they show is the data.
      const c6 = data.columns.c6 as Float64Array;
      expect(number(cellText(grid, 3, 'c6'))).to.equal(c6[3]);
      expect(grid.getCellElement(0, 'c1')).to.equal(null);
      expect(grid.getCellElement(0, 'c25')).to.equal(null);

      // The far end of the rows and of the columns.
      grid.scrollToRow(99_999);
      el.scrollLeft = -(el.scrollWidth - el.clientWidth);
      el.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      expect(Math.round(box(grid, 99_999, 'c28').left)).to.equal(Math.round(left + 100));
      expect(number(cellText(grid, 99_999, 'c28'))).to.equal(
        (data.columns.c28 as Float64Array)[99_999],
      );
      expect(number(cellText(grid, 99_999, 'c0'))).to.equal(
        (data.columns.c0 as Float64Array)[99_999],
      );
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
    });

    it('mirrors the arrow keys and keeps the active cell in sight with 100,000 rows', async function () {
      this.timeout(40000);
      const { columns: cols, data } = wide(100_000);
      const grid = await mount({ columns: cols, data, dir: 'rtl' });
      const el = viewport(grid);
      const view = el.getBoundingClientRect();
      const right = view.left + el.clientLeft + el.clientWidth;
      const left = right - el.clientWidth;
      grid.focusCell(0, 'c0');
      // ArrowLeft is "next" in a right-to-left grid (APG grid pattern).
      press(grid, 'ArrowLeft');
      expect(grid.activeCell?.columnId).to.equal('c1');
      press(grid, 'ArrowRight');
      expect(grid.activeCell?.columnId).to.equal('c0');
      // At the first column ArrowRight has nowhere to go.
      press(grid, 'ArrowRight');
      expect(grid.activeCell?.columnId).to.equal('c0');

      // Walking forward scrolls the unpinned columns; the active cell is never under a pin.
      for (let step = 1; step <= 20; step++) {
        press(grid, 'ArrowLeft');
        await grid.whenIdle();
        const id = `c${step}`;
        expect(grid.activeCell?.columnId).to.equal(id);
        const cell = box(grid, 0, id);
        expect(cell.right).to.be.at.most(right - 100 + 0.5);
        expect(cell.left).to.be.at.least(left + 100 - 0.5);
        expect(root(grid).activeElement === grid.getCellElement(0, id)).to.equal(true);
      }
      expect(el.scrollLeft).to.be.lessThan(0);

      // Home and End are the first and last column, wherever they are on screen.
      press(grid, 'End');
      await grid.whenIdle();
      expect(grid.activeCell?.columnId).to.equal('c29');
      press(grid, 'Home');
      await grid.whenIdle();
      expect(grid.activeCell?.columnId).to.equal('c0');
      // A pinned cell is in sight wherever the columns are scrolled to.
      expect(Math.round(box(grid, 0, 'c0').right)).to.equal(Math.round(right));

      // The last cell of the grid, then back up a page.
      press(grid, 'End', { ctrlKey: true });
      await grid.whenIdle();
      expect(grid.activeCell).to.deep.include({ rowIndex: 99_999, columnId: 'c29' });
      expect(number(cellText(grid, 99_999, 'c29'))).to.equal(
        (data.columns.c29 as Float64Array)[99_999],
      );
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      expect(grid.activeCell?.columnId).to.equal('c28');
      const cell = box(grid, 99_999, 'c28');
      expect(cell.left).to.be.at.least(left + 100 - 0.5);
      expect(cell.right).to.be.at.most(right - 100 + 0.5);
      press(grid, 'PageUp');
      await grid.whenIdle();
      expect(grid.activeCell?.rowIndex).to.be.lessThan(99_999);
      expect(grid.activeCell?.columnId).to.equal('c28');

      // Shift+ArrowLeft extends a range forward; its rectangle covers both cells.
      grid.focusCell(5, 'c0');
      await grid.whenIdle();
      press(grid, 'ArrowLeft', { shiftKey: true });
      expect(grid.ranges).to.deep.equal([
        { startRow: 5, endRow: 5, startColumn: 'c0', endColumn: 'c1' },
      ]);
      await grid.whenIdle();
      const overlay = (
        root(grid).querySelector('[part="range"]') as HTMLElement
      ).getBoundingClientRect();
      expect(Math.round(overlay.right)).to.equal(Math.round(box(grid, 5, 'c0').right));
      expect(Math.round(overlay.left)).to.equal(Math.round(box(grid, 5, 'c1').left));
    });

    it('keeps the row columns, column groups and the header menu on the start side', async () => {
      const grid = await mount({
        columns: columns.map((col) =>
          col.id === 'city' ? { ...col, pin: 'right' as const } : col,
        ),
        data: rows(50),
        dir: 'rtl',
        rowNumbers: true,
        rowDrag: true,
        columnGroups: [{ id: 'g', header: 'Group', children: ['name', 'amount'] }],
      });
      const el = viewport(grid);
      const right = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth;
      const drag = (
        grid.getCellElement(0, 'ae-grid:rowdrag') as HTMLElement
      ).getBoundingClientRect();
      const num = (grid.getCellElement(0, 'ae-grid:rownum') as HTMLElement).getBoundingClientRect();
      expect(Math.round(drag.right)).to.equal(Math.round(right));
      expect(Math.round(num.right)).to.equal(Math.round(drag.left));
      const group = (
        root(grid).querySelector('[part="header-group-cell"]') as HTMLElement
      ).getBoundingClientRect();
      const name = (grid.getCellElement(-1, 'name') as HTMLElement).getBoundingClientRect();
      const amount = (grid.getCellElement(-1, 'amount') as HTMLElement).getBoundingClientRect();
      expect(Math.round(group.right)).to.equal(Math.round(name.right));
      expect(Math.round(group.left)).to.equal(Math.round(amount.left));
      // The menu's "Pin left" is the start side: the column goes to the right edge.
      grid.openColumnMenu('joined');
      const item = [
        ...root(grid).querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]'),
      ].find((entry) => entry.textContent === 'Pin left') as HTMLElement;
      item.click();
      await grid.whenIdle();
      expect(grid.view.pinned).to.deep.equal({ left: ['joined'], right: ['city'] });
      const joined = (grid.getCellElement(0, 'joined') as HTMLElement).getBoundingClientRect();
      expect(Math.round(joined.right)).to.equal(Math.round(num.left));
      await expect(grid).to.be.accessible();
    });
  });
});
