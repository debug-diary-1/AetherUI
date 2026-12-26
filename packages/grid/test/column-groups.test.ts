import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumnGroup, AeGridView } from '../src/index';
import { columnar, mount, people, peopleColumns, press, root, viewport } from './helpers';

const data = people(200);

const groups: AeGridColumnGroup[] = [
  {
    id: 'person',
    header: 'Person',
    children: ['id', 'name'],
  },
  {
    id: 'facts',
    header: 'Facts',
    collapsible: true,
    collapsedShows: ['joined'],
    children: ['amount', { id: 'status', header: 'Status', children: ['joined', 'active'] }],
  },
];

const groupRows = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part="header-group-row"]'),
];
const groupCells = (grid: AeGrid, id: string) => [
  ...root(grid).querySelectorAll<HTMLElement>(`[part="header-group-cell"][data-group-id="${id}"]`),
];
const groupCell = (grid: AeGrid, id: string) => groupCells(grid, id)[0];
const headerIds = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('.header-row [role="columnheader"]')]
    .sort(
      (a, b) => Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
    )
    .map((el) => el.getAttribute('data-column-id'));
const focusedEl = (grid: AeGrid) => root(grid).activeElement as HTMLElement | null;
const focusedGroup = (grid: AeGrid) => focusedEl(grid)?.getAttribute('data-group-id') ?? null;
const focusedColumn = (grid: AeGrid) => focusedEl(grid)?.getAttribute('data-column-id') ?? null;
const tabStops = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('[tabindex]')].filter((el) => el.tabIndex === 0);
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';
const span = (el: HTMLElement) => [
  Number(el.getAttribute('aria-colindex')),
  Number(el.getAttribute('aria-colspan')),
];

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

async function mountGroups(extra: Record<string, unknown> = {}): Promise<AeGrid> {
  return mount({ columns: peopleColumns, data, rowId: 'id', columnGroups: groups, ...extra });
}

describe('ae-grid column groups', () => {
  describe('header rows', () => {
    it('renders one header row per group level with spanning column headers', async () => {
      const grid = await mountGroups();
      const rows = groupRows(grid);
      expect(rows.length).to.equal(2);
      expect(rows.map((row) => row.getAttribute('role'))).to.deep.equal(['row', 'row']);
      expect(rows.map((row) => row.getAttribute('aria-rowindex'))).to.deep.equal(['1', '2']);
      const header = root(grid).querySelector('.header-row') as HTMLElement;
      expect(header.getAttribute('aria-rowindex')).to.equal('3');
      // All of them are rows of the header row group, in visual order.
      const rowgroup = root(grid).querySelector('[part="header"]') as HTMLElement;
      expect([...rowgroup.children].map((el) => el.getAttribute('aria-rowindex'))).to.deep.equal([
        '1',
        '2',
        '3',
      ]);

      const person = groupCell(grid, 'person');
      expect(person.getAttribute('role')).to.equal('columnheader');
      expect(person.textContent).to.equal('Person');
      expect(span(person)).to.deep.equal([1, 2]);
      // Nothing deeper under "Person": its cell reaches down to the column header row.
      expect(person.getAttribute('aria-rowspan')).to.equal('2');
      const facts = groupCell(grid, 'facts');
      expect(span(facts)).to.deep.equal([3, 3]);
      expect(facts.hasAttribute('aria-rowspan')).to.equal(false);
      expect(facts.getAttribute('aria-expanded')).to.equal('true');
      const status = groupCell(grid, 'status');
      expect(span(status)).to.deep.equal([4, 2]);
      expect(status.closest('[role="row"]')?.getAttribute('aria-rowindex')).to.equal('2');
      // "City" is in no group and has no group cell.
      expect(root(grid).querySelectorAll('[part="header-group-cell"]').length).to.equal(3);
    });

    it('shifts the row indices of the body and the row count', async () => {
      const grid = await mountGroups();
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(200 + 3));
      const first = grid.getCellElement(0, 'id') as HTMLElement;
      expect(first.parentElement?.getAttribute('aria-rowindex')).to.equal('4');
      grid.columnGroups = [];
      await grid.whenIdle();
      expect(groupRows(grid).length).to.equal(0);
      expect(grid.getAttribute('aria-rowcount')).to.equal('201');
      expect(
        (grid.getCellElement(0, 'id') as HTMLElement).parentElement?.getAttribute('aria-rowindex'),
      ).to.equal('2');
      expect(
        (root(grid).querySelector('.header-row') as HTMLElement).getAttribute('aria-rowindex'),
      ).to.equal('1');
    });

    it('makes the header as tall as its rows and places the cells over their columns', async () => {
      const grid = await mountGroups({ headerHeight: 30 });
      const header = root(grid).querySelector('[part="header"]') as HTMLElement;
      expect(header.getBoundingClientRect().height).to.equal(90);
      const body = (grid.getCellElement(0, 'id') as HTMLElement).getBoundingClientRect();
      expect(Math.round(body.top - header.getBoundingClientRect().top)).to.equal(90);

      const box = (id: string) =>
        (grid.getCellElement(-1, id) as HTMLElement).getBoundingClientRect();
      const person = groupCell(grid, 'person').getBoundingClientRect();
      expect(Math.round(person.left)).to.equal(Math.round(box('id').left));
      expect(Math.round(person.right)).to.equal(Math.round(box('name').right));
      expect(Math.round(person.height)).to.equal(60);
      const status = groupCell(grid, 'status').getBoundingClientRect();
      expect(Math.round(status.left)).to.equal(Math.round(box('joined').left));
      expect(Math.round(status.right)).to.equal(Math.round(box('active').right));
      expect(Math.round(status.bottom)).to.equal(Math.round(box('joined').top));

      grid.filterRow = true;
      await grid.whenIdle();
      // The filter row is inside the column header cells, below the group rows.
      expect(header.getBoundingClientRect().height).to.equal(90 + 30);
      expect(Math.round(groupCell(grid, 'status').getBoundingClientRect().bottom)).to.equal(
        Math.round(box('joined').top),
      );
    });

    it('splits a group whose columns are pinned apart or moved apart', async () => {
      const grid = await mountGroups();
      grid.setColumnPin('active', 'left');
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['active', 'id', 'name', 'amount', 'joined', 'city']);
      // "Facts" and "Status" each have a cell in the pinned region and one among the others.
      expect(groupCells(grid, 'status').map(span)).to.deep.equal([
        [1, 1],
        [5, 1],
      ]);
      expect(groupCells(grid, 'facts').map(span)).to.deep.equal([
        [1, 1],
        [4, 2],
      ]);
      const pinned = groupCells(grid, 'status')[0].getBoundingClientRect();
      const column = (grid.getCellElement(-1, 'active') as HTMLElement).getBoundingClientRect();
      expect(Math.round(pinned.left)).to.equal(Math.round(column.left));
      expect(Math.round(pinned.width)).to.equal(Math.round(column.width));

      grid.setColumnPin('active', null);
      grid.moveColumn('city', 1);
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'city', 'name', 'amount', 'joined', 'active']);
      expect(groupCells(grid, 'person').map(span)).to.deep.equal([
        [1, 1],
        [3, 1],
      ]);
    });

    it('keeps a pinned group cell in place while the other columns scroll', async () => {
      const grid = await mountGroups({
        columns: peopleColumns.map((col) => ({ ...col, width: 300 })),
      });
      grid.setColumnPin('id', 'left');
      await grid.whenIdle();
      const before = groupCells(grid, 'person')[0].getBoundingClientRect().left;
      viewport(grid).scrollLeft = 400;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      expect(groupCells(grid, 'person')[0].getBoundingClientRect().left).to.equal(before);
      // The unpinned part of the group scrolled with its column.
      const name = (grid.getCellElement(-1, 'name') as HTMLElement).getBoundingClientRect();
      expect(Math.round(groupCells(grid, 'person')[1].getBoundingClientRect().left)).to.equal(
        Math.round(name.left),
      );
    });
  });

  describe('keyboard and focus', () => {
    it('moves between a column header and the groups above it', async () => {
      const grid = await mountGroups();
      grid.focusCell(-1, 'active');
      expect(press(grid, 'ArrowUp')).to.equal(false);
      expect(focusedGroup(grid)).to.equal('status');
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('facts');
      // Nothing above the outermost group: focus stays.
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('facts');
      // Down returns the way it came, to the same column.
      press(grid, 'ArrowDown');
      expect(focusedGroup(grid)).to.equal('status');
      press(grid, 'ArrowDown');
      expect(focusedColumn(grid)).to.equal('active');
      expect(grid.activeCell).to.deep.include({ rowIndex: -1, columnId: 'active' });
      // And on into the body.
      press(grid, 'ArrowDown');
      expect(grid.activeCell).to.deep.include({ rowIndex: 0, columnId: 'active' });
    });

    it('moves along a header row and falls to the column header where there is no group', async () => {
      const grid = await mountGroups();
      grid.focusCell(-1, 'id');
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('person');
      press(grid, 'ArrowRight');
      expect(focusedGroup(grid)).to.equal('facts');
      press(grid, 'ArrowRight');
      // "City" has no group: the cell that covers it is its column header.
      expect(focusedColumn(grid)).to.equal('city');
      press(grid, 'ArrowUp');
      expect(focusedColumn(grid)).to.equal('city');

      grid.focusCell(-1, 'joined');
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('status');
      press(grid, 'ArrowLeft');
      // "Amount" is directly in "Facts", whose cell is one row up.
      expect(focusedGroup(grid)).to.equal('facts');
      press(grid, 'ArrowLeft');
      expect(focusedGroup(grid)).to.equal('person');
      press(grid, 'ArrowLeft');
      expect(focusedGroup(grid)).to.equal('person');
      press(grid, 'End');
      expect(focusedColumn(grid)).to.equal('city');
      grid.focusCell(-1, 'joined');
      press(grid, 'ArrowUp');
      press(grid, 'Home');
      expect(focusedGroup(grid)).to.equal('person');
    });

    it('mirrors the horizontal keys right-to-left', async () => {
      const grid = await mountGroups();
      grid.setAttribute('dir', 'rtl');
      await grid.whenIdle();
      grid.focusCell(-1, 'id');
      press(grid, 'ArrowUp');
      press(grid, 'ArrowLeft');
      expect(focusedGroup(grid)).to.equal('facts');
      press(grid, 'ArrowRight');
      expect(focusedGroup(grid)).to.equal('person');
      const person = groupCell(grid, 'person').getBoundingClientRect();
      const facts = groupCell(grid, 'facts').getBoundingClientRect();
      expect(person.left).to.be.greaterThan(facts.left);
    });

    it('stays one tab stop and keeps focus through repaints', async () => {
      const grid = await mountGroups();
      grid.focusCell(-1, 'name');
      expect(tabStops(grid).length).to.equal(1);
      press(grid, 'ArrowUp');
      const cell = focusedEl(grid) as HTMLElement;
      expect(cell.getAttribute('data-group-id')).to.equal('person');
      expect(tabStops(grid)).to.deep.equal([cell]);

      viewport(grid).scrollTop = 2000;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      grid.style.width = '640px';
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await grid.whenIdle();
      expect(focusedEl(grid) === cell).to.equal(true);
      expect(tabStops(grid)).to.deep.equal([cell]);

      // Leaving the group cell gives the tab stop back to the active cell.
      press(grid, 'ArrowDown');
      expect(focusedColumn(grid)).to.equal('name');
      expect(tabStops(grid).length).to.equal(1);
      expect(tabStops(grid)[0].getAttribute('data-column-id')).to.equal('name');
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      press(grid, 'ArrowUp');
      outside.focus();
      expect(tabStops(grid).length).to.equal(1);
      expect(tabStops(grid)[0].getAttribute('data-column-id')).to.equal('name');
      outside.remove();
    });

    it('does not sort, edit or select when keys are pressed on a group cell', async () => {
      const grid = await mountGroups({ selectionMode: 'multiple' });
      const sorts = collect(grid, 'ae-grid-sort');
      grid.focusCell(-1, 'name');
      press(grid, 'ArrowUp');
      press(grid, 'Enter');
      press(grid, ' ');
      press(grid, 'a', { ctrlKey: true });
      await grid.whenIdle();
      expect(sorts.length).to.equal(0);
      expect(grid.selectedCount).to.equal(0);
      expect(focusedGroup(grid)).to.equal('person');
    });

    it('brings a group cell outside the rendered columns into view', async () => {
      const { columns, data: wide } = columnar(50, 60);
      const grid = await mount({
        columns,
        data: wide,
        columnGroups: [
          { id: 'a', header: 'First', children: ['c0', 'c1'] },
          { id: 'z', header: 'Last', children: ['c58', 'c59'] },
        ],
      });
      // Only the group in sight is rendered.
      expect(groupCells(grid, 'a').length).to.equal(1);
      expect(groupCells(grid, 'z').length).to.equal(0);
      grid.focusCell(-1, 'c0');
      press(grid, 'ArrowUp');
      press(grid, 'End');
      expect(focusedGroup(grid)).to.equal('z');
      const box = (focusedEl(grid) as HTMLElement).getBoundingClientRect();
      const frame = viewport(grid).getBoundingClientRect();
      expect(box.right).to.be.at.most(frame.right + 1);
      expect(box.right).to.be.greaterThan(frame.left);
      expect(groupCells(grid, 'a').length).to.equal(0);
    });
  });

  describe('collapsing', () => {
    it('collapses a group to its collapsedShows columns from the keyboard and back', async () => {
      const grid = await mountGroups();
      const toggles = collect<{ groupId: string; collapsed: boolean; source: string }>(
        grid,
        'ae-grid-column-group-toggle',
      );
      const changes = collect<{ reason: string; view: AeGridView }>(grid, 'ae-grid-view-change');
      grid.focusCell(-1, 'amount');
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('facts');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'name', 'joined', 'city']);
      expect(focusedGroup(grid)).to.equal('facts');
      expect(groupCell(grid, 'facts').getAttribute('aria-expanded')).to.equal('false');
      expect(span(groupCell(grid, 'facts'))).to.deep.equal([3, 1]);
      expect(toggles).to.deep.equal([
        { groupId: 'facts', collapsed: true, collapsedColumnGroups: ['facts'], source: 'user' },
      ]);
      expect(changes.length).to.equal(1);
      expect(changes[0].reason).to.equal('column-groups');
      expect(changes[0].view.collapsedColumnGroups).to.deep.equal(['facts']);
      // Collapsing is not hiding: the view's hidden columns are untouched.
      expect(grid.view.hidden).to.deep.equal([]);
      expect(live()).to.equal('Facts collapsed, 1 of 3 columns shown');
      expect(grid.getAttribute('aria-colcount')).to.equal('4');

      press(grid, ' ');
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'name', 'amount', 'joined', 'active', 'city']);
      expect(groupCell(grid, 'facts').getAttribute('aria-expanded')).to.equal('true');
      expect(live()).to.equal('Facts expanded');
      expect(grid.view.collapsedColumnGroups).to.equal(undefined);
    });

    it('toggles from the chevron and from code', async () => {
      const grid = await mountGroups();
      const toggle = groupCell(grid, 'facts').querySelector(
        '[part="header-group-toggle"]',
      ) as HTMLElement;
      expect(getComputedStyle(toggle).display).to.not.equal('none');
      expect(
        getComputedStyle(
          groupCell(grid, 'person').querySelector('[part="header-group-toggle"]') as HTMLElement,
        ).display,
      ).to.equal('none');
      toggle.click();
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'name', 'joined', 'city']);
      // A click on a group cell never sorts.
      expect(grid.sort).to.deep.equal([]);

      expect(grid.setColumnGroupCollapsed('facts', false)).to.equal(true);
      expect(grid.setColumnGroupCollapsed('facts', false)).to.equal(false);
      expect(grid.setColumnGroupCollapsed('person', true)).to.equal(false);
      expect(grid.setColumnGroupCollapsed('nope', true)).to.equal(false);
      await grid.whenIdle();
      expect(headerIds(grid).length).to.equal(6);
    });

    it('shows the first visible column when collapsedShows is absent or hidden', async () => {
      const grid = await mountGroups({
        columnGroups: [
          { id: 'g', header: 'G', collapsible: true, children: ['name', 'amount', 'joined'] },
        ],
      });
      grid.setColumnGroupCollapsed('g', true);
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'name', 'active', 'city']);
      grid.setColumnVisible('name', false);
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id', 'amount', 'active', 'city']);
    });

    it('round-trips collapsed groups through the view', async () => {
      const grid = await mountGroups();
      expect(grid.view.collapsedColumnGroups).to.equal(undefined);
      grid.setColumnGroupCollapsed('facts', true);
      await grid.whenIdle();
      const view = JSON.parse(JSON.stringify(grid.view)) as AeGridView;
      expect(view.collapsedColumnGroups).to.deep.equal(['facts']);

      const other = await mountGroups();
      other.view = view;
      await other.whenIdle();
      expect(headerIds(other)).to.deep.equal(['id', 'name', 'joined', 'city']);
      expect(other.view).to.deep.equal(view);
      // A view without the key expands everything; a view assigned before the groups waits.
      other.view = {};
      await other.whenIdle();
      expect(headerIds(other).length).to.equal(6);

      const late = await mount({ columns: peopleColumns, data, view });
      expect(headerIds(late).length).to.equal(6);
      late.columnGroups = groups;
      await late.whenIdle();
      expect(headerIds(late)).to.deep.equal(['id', 'name', 'joined', 'city']);
    });
  });

  describe('input validation', () => {
    it('reads back the validated groups', async () => {
      const grid = await mountGroups();
      expect(grid.columnGroups).to.deep.equal([
        { id: 'person', header: 'Person', children: ['id', 'name'] },
        {
          id: 'facts',
          header: 'Facts',
          children: ['amount', { id: 'status', header: 'Status', children: ['joined', 'active'] }],
          collapsible: true,
          collapsedShows: ['joined'],
        },
      ]);
    });

    it('ignores hostile input without failing', async () => {
      const cyclic: Record<string, unknown> = { id: 'loop', children: [] };
      (cyclic.children as unknown[]).push(cyclic);
      let deep: Record<string, unknown> = { id: 'd9', children: ['city'] };
      for (let i = 8; i >= 0; i--) deep = { id: `d${i}`, children: [deep] };
      const many = Array.from({ length: 5000 }, (_, i) => ({ id: `m${i}`, children: [`x${i}`] }));
      const grid = await mount({ columns: peopleColumns, data });
      for (const input of [
        'nope',
        42,
        { id: 'x' },
        [null, 7, 'text', [], { header: 'no id' }, { id: 'a', children: 'name' }],
        [
          { id: 'a', children: ['name'] },
          { id: 'a', children: ['amount'] },
        ],
        [
          { id: 'a', children: ['name', 'name', 'unknown'] },
          { id: 'b', children: ['name'] },
        ],
        [{ id: 'a', collapsible: 'yes', collapsedShows: ['city', 5], children: ['name'] }],
        [cyclic],
        [deep],
        many,
      ]) {
        (grid as unknown as { columnGroups: unknown }).columnGroups = input;
        await grid.whenIdle();
        expect(grid.rowCount).to.equal(200);
        expect(headerIds(grid).length).to.equal(6);
      }
      // A column is in the first group that names it; unknown columns have no cell.
      grid.columnGroups = [
        { id: 'a', children: ['name', 'name', 'unknown'] },
        { id: 'b', children: ['name', 'amount'] },
      ];
      await grid.whenIdle();
      expect(groupCells(grid, 'a').map(span)).to.deep.equal([[2, 1]]);
      expect(groupCells(grid, 'b').map(span)).to.deep.equal([[3, 1]]);
      // Nesting stops at five levels; the cyclic group ends there too.
      (grid as unknown as { columnGroups: unknown }).columnGroups = [deep];
      await grid.whenIdle();
      expect(groupRows(grid).length).to.equal(0);
      expect(JSON.stringify(grid.columnGroups).match(/"id"/g)?.length).to.equal(5);
      (grid as unknown as { columnGroups: unknown }).columnGroups = many;
      expect(grid.columnGroups.length).to.equal(500);
      // Hostile view input.
      for (const collapsedColumnGroups of ['a', 7, {}, [1, null, {}], ['nope']]) {
        grid.view = { collapsedColumnGroups } as unknown as AeGridView;
        await grid.whenIdle();
        expect(grid.view.collapsedColumnGroups).to.equal(undefined);
      }
    });
  });

  describe('with other features', () => {
    it('is accessible expanded, collapsed and with a group cell focused', async () => {
      const grid = await mountGroups({ filterRow: true, selectionMode: 'multiple' });
      await expect(grid).to.be.accessible();
      grid.setColumnGroupCollapsed('facts', true);
      await grid.whenIdle();
      await expect(grid).to.be.accessible();
      grid.focusCell(-1, 'joined');
      press(grid, 'ArrowUp');
      expect(focusedGroup(grid)).to.equal('status');
      await expect(grid).to.be.accessible();
    });

    it('lists the groups as headings in the column chooser', async () => {
      const grid = await mountGroups();
      grid.openColumnChooser();
      await grid.whenIdle();
      const options = [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
      expect(options.map((el) => el.querySelector('.option-label')?.textContent)).to.deep.equal([
        'Person',
        'ID',
        'Name',
        'Facts',
        'Amount',
        'Status',
        'Joined',
        'Active',
        'City',
      ]);
      // A heading hides and shows the columns under it.
      const status = options[5];
      expect(status.querySelector('.option-detail')?.textContent).to.equal('group');
      status.click();
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal(['joined', 'active']);
      const again = [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
      expect(again[5].getAttribute('aria-selected')).to.equal('false');
      // "Facts" now has one of three columns shown.
      expect(again[3].hasAttribute('data-mixed')).to.equal(true);
      again[3].click();
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal([]);
      grid.closePopups();
    });

    it('opens the column menu of a grouped column below its header', async () => {
      const grid = await mountGroups();
      grid.focusCell(-1, 'joined');
      press(grid, 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      const popup = root(grid).querySelector('[part~="popup"]') as HTMLElement;
      expect(popup.getAttribute('role')).to.equal('menu');
      const header = (grid.getCellElement(-1, 'joined') as HTMLElement).getBoundingClientRect();
      expect(popup.getBoundingClientRect().top).to.be.at.least(header.top);
      grid.closePopups();
      // Sorting from a column header still works under group rows.
      (grid.getCellElement(-1, 'name') as HTMLElement).click();
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'name', direction: 'asc' }]);
    });

    it('writes group header lines in copies and exports', async () => {
      const grid = await mountGroups();
      const csv = await (await grid.exportCsv({ groupHeaders: true })).text();
      const lines = csv.split('\r\n');
      expect(lines[0]).to.equal('Person,,Facts,,,');
      expect(lines[1]).to.equal(',,,Status,,');
      expect(lines[2]).to.equal('ID,Name,Amount,Joined,Active,City');
      expect(lines[3].startsWith('p0,')).to.equal(true);
      // Without the option the file is unchanged.
      const plain = await (await grid.exportCsv()).text();
      expect(plain.split('\r\n')[0]).to.equal('ID,Name,Amount,Joined,Active,City');
      // A chosen column order: a group that is split is written once per run.
      const picked = await (
        await grid.exportCsv({ groupHeaders: true, columns: ['id', 'city', 'name'] })
      ).text();
      expect(picked.split('\r\n').slice(0, 2)).to.deep.equal(['Person,,Person', 'ID,City,Name']);

      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'joined' }];
      const copied = await grid.copy({ groupHeaders: true, headers: true, html: true });
      const text = copied.text.split('\n');
      expect(text[0]).to.equal('Person\tFacts\t');
      expect(text[1]).to.equal('\t\tStatus');
      expect(text[2]).to.equal('Name\tAmount\tJoined');
      expect(text.length).to.equal(5);
      const bare = await grid.copy({ groupHeaders: true });
      expect(bare.text.split('\n').length).to.equal(4);

      const xlsx = await grid.exportXlsx({ groupHeaders: true, compress: false });
      const bytes = new TextDecoder().decode(await xlsx.arrayBuffer());
      const has = (part: string) => bytes.includes(part);
      expect(has('ySplit="3"')).to.equal(true);
      expect(has('<row r="1"><c r="A1" s="1" t="inlineStr"><is><t>Person</t></is></c>')).to.equal(
        true,
      );
      expect(
        has('<row r="2"><c r="D2" s="1" t="inlineStr"><is><t>Status</t></is></c></row>'),
      ).to.equal(true);
      expect(has('<row r="3"><c r="A3" s="1" t="inlineStr"><is><t>ID</t></is></c>')).to.equal(true);
    });

    it('keeps row groups, editing and ranges working under group header rows', async () => {
      const grid = await mountGroups({
        columns: peopleColumns.map((col) => (col.id === 'name' ? { ...col, editable: true } : col)),
        group: [{ column: 'city' }],
        editMode: 'apply',
      });
      expect(grid.getAttribute('role')).to.equal('treegrid');
      expect(grid.getRowKind(0)).to.equal('group');
      const groupRow = root(grid).querySelector('[part~="group-row"]') as HTMLElement;
      // Row indices count the three header rows.
      expect(groupRow.getAttribute('aria-rowindex')).to.equal('4');
      expect(groupRow.getAttribute('aria-expanded')).to.equal('false');
      grid.focusCell(0, 'id');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(groupRow.getAttribute('aria-expanded')).to.equal('true');
      expect(grid.getRowKind(1)).to.equal('data');

      // A double click resolves the row through its aria-rowindex.
      const cell = grid.getCellElement(1, 'name') as HTMLElement;
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true, button: 0 }));
      await grid.whenIdle();
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      expect(cell.contains(input)).to.equal(true);
      grid.stopEditing(true);

      // A range rectangle lies over its cells, below the taller header.
      grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'name', endColumn: 'amount' }];
      await grid.whenIdle();
      const range = (
        root(grid).querySelector('[part="range"]') as HTMLElement
      ).getBoundingClientRect();
      const top = (grid.getCellElement(1, 'name') as HTMLElement).getBoundingClientRect();
      const end = (grid.getCellElement(2, 'amount') as HTMLElement).getBoundingClientRect();
      expect(Math.round(range.top)).to.equal(Math.round(top.top));
      expect(Math.round(range.left)).to.equal(Math.round(top.left));
      expect(Math.round(range.right)).to.equal(Math.round(end.right));
      await expect(grid).to.be.accessible();
    });
  });

  describe('one million rows', () => {
    it('keeps the header bounded with 200 grouped columns and scrolls to the end', async function () {
      this.timeout(60000);
      const { columns, data: big } = columnar(1_000_000, 4);
      const wide = [...columns];
      const more: Record<string, ArrayLike<unknown>> = { ...big.columns };
      for (let c = 4; c < 200; c++) {
        wide.push({ id: `c${c}`, header: `C${c}`, type: 'number' as const, width: 120 });
        more[`c${c}`] = big.columns.c1;
      }
      const columnGroups: AeGridColumnGroup[] = [];
      for (let g = 0; g < 50; g++) {
        columnGroups.push({
          id: `g${g}`,
          header: `Group ${g}`,
          collapsible: true,
          children: [
            `c${g * 4}`,
            { id: `s${g}`, header: `Sub ${g}`, children: [`c${g * 4 + 1}`, `c${g * 4 + 2}`] },
            `c${g * 4 + 3}`,
          ],
        });
      }
      const grid = await mount({
        columns: wide,
        data: { columns: more, rowCount: 1_000_000 },
        columnGroups,
      });
      expect(grid.rowCount).to.equal(1_000_000);
      expect(grid.getAttribute('aria-rowcount')).to.equal(String(1_000_000 + 3));
      const cellCount = () => root(grid).querySelectorAll('[part="header-group-cell"]').length;
      expect(cellCount()).to.be.lessThan(30);

      grid.scrollToRow(999_999);
      grid.scrollToColumn('c199');
      await grid.whenIdle();
      expect(cellCount()).to.be.lessThan(30);
      const last = grid.getCellElement(999_999, 'c199') as HTMLElement;
      expect(last.parentElement?.getAttribute('aria-rowindex')).to.equal(String(999_999 + 2 + 2));
      expect(span(groupCell(grid, 'g49'))).to.deep.equal([197, 4]);
      expect(span(groupCell(grid, 's49'))).to.deep.equal([198, 2]);

      // Collapsing a group changes the layout without touching the rows.
      grid.setColumnGroupCollapsed('g49', true);
      await grid.whenIdle();
      expect(grid.getAttribute('aria-colcount')).to.equal('197');
      expect(grid.rowCount).to.equal(1_000_000);
      grid.focusCell(999_999, 'c196');
      press(grid, 'ArrowUp');
      expect(grid.activeCell?.rowIndex).to.equal(999_998);
    });
  });
});
