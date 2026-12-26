import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFindEventDetail } from '../src/index';
import { columnar, mount, people, peopleColumns, press, root, rows, scrollTo } from './helpers';
import type { Person } from './helpers';
import { keyPress, pause } from './input';

const data = people(300);
/** Text columns only, so the displayed text is the value itself. */
const textColumns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'city', header: 'City', width: 110 },
];
const TEXT_IDS = ['id', 'name', 'city'] as const;

const shown = (row: Person, columnId: (typeof TEXT_IDS)[number]) => row[columnId] ?? '';

interface Options {
  matchCase?: boolean;
  wholeCell?: boolean;
  columns?: readonly (typeof TEXT_IDS)[number][];
}

/** The matching cells of some rows, in row-major order: the reference the grid is checked against. */
function reference(list: Person[], query: string, options: Options = {}): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  const needle = options.matchCase ? query : query.toLowerCase();
  list.forEach((row, index) => {
    for (const id of options.columns ?? TEXT_IDS) {
      const text = options.matchCase ? shown(row, id) : shown(row, id).toLowerCase();
      if (text !== '' && (options.wholeCell ? text === needle : text.includes(needle))) {
        out.push([index, id]);
      }
    }
  });
  return out;
}

function collect(grid: AeGrid): AeGridFindEventDetail[] {
  const details: AeGridFindEventDetail[] = [];
  grid.addEventListener('ae-grid-find', (event) =>
    details.push((event as CustomEvent<AeGridFindEventDetail>).detail),
  );
  return details;
}

/** The next `ae-grid-find` that reports a finished search. */
function finished(grid: AeGrid): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.searching) return;
      grid.removeEventListener('ae-grid-find', listener);
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', listener);
  });
}

const marks = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part~="body"] [part~="find-match"]'),
];
const currentMarks = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part~="body"] [part~="find-current"]'),
];
const bar = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="find-bar"]');
const input = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>('[part~="find-input"]') as HTMLInputElement;
const countText = (grid: AeGrid) => root(grid).querySelector('[part="find-count"]')?.textContent;
const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;
const position = (grid: AeGrid) => [grid.activeCell?.rowIndex, grid.activeCell?.columnId];

function type(grid: AeGrid, text: string): void {
  const field = input(grid);
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

/** Every rendered data cell shows exactly the text of its row, with or without marks. */
function expectCellTexts(grid: AeGrid, list: Person[]): void {
  for (const rowEl of rows(grid)) {
    const index = Number(rowEl.getAttribute('aria-rowindex')) - 2;
    for (const id of TEXT_IDS) {
      const cellEl = rowEl.querySelector(`[data-column-id="${id}"]`);
      if (cellEl) expect(cellEl.textContent, `${index}/${id}`).to.equal(shown(list[index], id));
    }
  }
}

describe('ae-grid find', () => {
  describe('as data and methods', () => {
    it('counts the matching cells and marks the ones in sight, without moving', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      const events = collect(grid);
      grid.find = { query: 'ada' };
      const expected = reference(data, 'ada');
      expect(expected.length).to.be.greaterThan(10);
      expect(events).to.deep.equal([
        {
          query: 'ada',
          matchCount: expected.length,
          capped: false,
          searching: false,
          current: null,
        },
      ]);
      expect(grid.find).to.deep.equal({ query: 'ada', matchCase: false, wholeCell: false });
      expect(grid.activeCell?.rowIndex).to.equal(-1);
      expect(live()).to.equal(`${expected.length} matches`);

      // Marks: exactly the matching pieces of the cells in sight, as elements made by the grid.
      const found = marks(grid);
      expect(found.length).to.be.greaterThan(0);
      for (const mark of found) {
        expect(mark.tagName).to.equal('MARK');
        expect(mark.textContent?.toLowerCase()).to.equal('ada');
      }
      const rendered = rows(grid).map((el) => Number(el.getAttribute('aria-rowindex')) - 2);
      const inSight = expected.filter(([row]) => rendered.includes(row)).length;
      expect(found.length).to.equal(inSight);
      expectCellTexts(grid, data);
      await expect(grid).to.be.accessible();

      // The find is not part of the view.
      expect(grid.view).to.not.have.property('find');
      expect(grid.getView({ selection: true, ranges: true })).to.not.have.property('find');

      grid.find = null;
      expect(grid.find).to.equal(null);
      expect(marks(grid).length).to.equal(0);
      expectCellTexts(grid, data);
      expect(events[events.length - 1]).to.deep.equal({
        query: '',
        matchCount: 0,
        capped: false,
        searching: false,
        current: null,
      });
    });

    it('goes to the next and previous match in view order and wraps around', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      const events = collect(grid);
      grid.find = { query: 'kyiv' };
      const expected = reference(data, 'kyiv');
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[0]);
      expect(events[events.length - 1].current).to.deep.equal({
        rowIndex: expected[0][0],
        columnId: expected[0][1],
      });
      expect(live()).to.equal(`1 of ${expected.length}`);
      // The current match is marked as such, and only it.
      expect(currentMarks(grid).length).to.equal(1);
      expect(
        (grid.getCellElement(expected[0][0], 'city') as HTMLElement).querySelector(
          '[part~="find-current"]',
        )?.textContent,
      ).to.equal('Kyiv');

      grid.findNext();
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[2]);
      expect(live()).to.equal(`3 of ${expected.length}`);
      grid.findPrevious();
      expect(position(grid)).to.deep.equal(expected[1]);
      grid.findPrevious();
      grid.findPrevious();
      // Before the first comes the last, scrolled into view.
      const last = expected[expected.length - 1];
      expect(position(grid)).to.deep.equal(last);
      expect(live()).to.equal(`${expected.length} of ${expected.length}`);
      expect(grid.getCellElement(last[0], last[1])).to.not.equal(null);
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[0]);

      // From the active cell when there is no current match: the first one at or after it.
      grid.find = { query: 'lima' };
      const lima = reference(data, 'lima');
      grid.focusCell(100, 'id');
      grid.findNext();
      const after = lima.find(([row]) => row >= 100) as [number, string];
      expect(position(grid)).to.deep.equal(after);
      // Focus was on a cell, so it followed.
      expect(root(grid).activeElement === grid.getCellElement(after[0], after[1])).to.equal(true);
    });

    it('matches case, whole cells and chosen columns', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      const events = collect(grid);
      const last = () => events[events.length - 1];
      grid.find = { query: 'Ada', matchCase: true };
      expect(last().matchCount).to.equal(reference(data, 'Ada', { matchCase: true }).length);
      expect(marks(grid).every((mark) => mark.textContent === 'Ada')).to.equal(true);

      grid.find = { query: 'bob', wholeCell: true };
      expect(last().matchCount).to.equal(reference(data, 'bob', { wholeCell: true }).length);
      grid.find = { query: 'bo', wholeCell: true };
      expect(last().matchCount).to.equal(0);
      expect(live()).to.equal('No matches');

      // `p1` is in ids only; restricted to another column it is not found.
      grid.find = { query: 'p1' };
      expect(last().matchCount).to.equal(reference(data, 'p1').length);
      grid.find = { query: 'p1', columns: ['name', 'city', 'nope'] };
      expect(last().matchCount).to.equal(0);
      grid.find = { query: 'i', columns: ['city'] };
      expect(last().matchCount).to.equal(reference(data, 'i', { columns: ['city'] }).length);
      expect(grid.find).to.deep.equal({
        query: 'i',
        matchCase: false,
        wholeCell: false,
        columns: ['city'],
      });
    });

    it('searches the displayed text: formatted numbers and dates, not raw values', async () => {
      const grid = await mount({
        columns: [
          { id: 'id' },
          {
            id: 'amount',
            type: 'number' as const,
            format: { kind: 'currency' as const, currency: 'USD' },
          },
          {
            id: 'active',
            type: 'boolean' as const,
            format: { kind: 'boolean' as const, trueText: 'Yes', falseText: 'No' },
          },
        ],
        data: [
          { id: 'a', amount: 1234.5, active: true },
          { id: 'b', amount: 99, active: false },
        ],
        locale: 'en-US',
      });
      const events = collect(grid);
      const count = (query: string) => {
        grid.find = { query };
        return events[events.length - 1].matchCount;
      };
      expect((grid.getCellElement(0, 'amount') as HTMLElement).textContent).to.equal('$1,234.50');
      expect(count('$1,234')).to.equal(1);
      expect(count('1234')).to.equal(0);
      expect(count('yes')).to.equal(1);
      expect(count('true')).to.equal(0);
      expect(count('$')).to.equal(2);
    });

    it('treats the query as text: no patterns, no markup', async () => {
      const grid = await mount({
        columns: [{ id: 'a', width: 400 }],
        data: [
          { a: '<img src=x onerror=alert(1)>' },
          { a: 'a.c (x) [y] \\d $1 ^' },
          { a: 'abc' },
          { a: 'İstanbul ß' },
        ],
      });
      const events = collect(grid);
      const count = (query: string) => {
        grid.find = { query };
        return events[events.length - 1].matchCount;
      };
      expect(count('img')).to.equal(1);
      expect(root(grid).querySelector('img')).to.equal(null);
      expect(marks(grid)[0].textContent).to.equal('img');
      expect((grid.getCellElement(0, 'a') as HTMLElement).textContent).to.equal(
        '<img src=x onerror=alert(1)>',
      );
      expect(count('a.c')).to.equal(1);
      expect(count('.*')).to.equal(0);
      expect(count('(x)')).to.equal(1);
      expect(count('[y]')).to.equal(1);
      expect(count('\\d')).to.equal(1);
      expect(count('$1 ^')).to.equal(1);
      expect(count('istanbul')).to.be.at.most(1);
      // Marks cover whole pieces of the text; the cell still reads the same.
      grid.find = { query: 'stanbul' };
      expect((grid.getCellElement(3, 'a') as HTMLElement).textContent).to.equal('İstanbul ß');
      expect(marks(grid).map((mark) => mark.textContent)).to.deep.equal(['stanbul']);
    });

    it('ignores hostile input', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      for (const value of ['ada', 5, [], { query: 5 }, { nope: true }, () => 'x']) {
        grid.find = value as never;
        expect(grid.find).to.equal(null);
      }
      grid.find = {
        query: 'a'.repeat(5000),
        matchCase: 'yes',
        wholeCell: 1,
        columns: 'name',
        expandGroups: {},
      } as never;
      expect(grid.find).to.deep.equal({
        query: 'a'.repeat(1000),
        matchCase: false,
        wholeCell: false,
      });
      grid.find = { query: 'ada', columns: [1, null, {}, 'name', 'x'.repeat(500)] } as never;
      expect(grid.find?.columns).to.deep.equal(['name']);
      // Methods are safe with nothing to find, and before anything is rendered.
      grid.find = null;
      grid.findNext();
      grid.findPrevious();
      grid.closeFind();
      const detached = document.createElement('ae-grid') as AeGrid;
      detached.find = { query: 'x' };
      detached.findNext();
      detached.openFind();
      detached.closeFind();
      expect(detached.find).to.equal(null);
    });
  });

  describe('the find bar', () => {
    it('opens with Ctrl+F from a cell, finds as the user types, and steps with Enter', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.focusCell(0, 'id');
      await keyPress('Control+f');
      const el = bar(grid) as HTMLElement;
      expect(el.getAttribute('role')).to.equal('search');
      expect(el.getAttribute('aria-label')).to.equal('Find in grid');
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      // Inside the grid, in a header cell (the grid role may only own rows), over the body.
      expect(el.closest('[role="columnheader"]')).to.not.equal(null);
      const box = el.getBoundingClientRect();
      const body = grid.getBoundingClientRect();
      expect(box.right).to.be.at.most(body.right);
      expect(box.right).to.be.at.least(body.right - 40);
      expect(box.top).to.be.at.least(body.top + 30);
      await expect(grid).to.be.accessible();

      type(grid, 'oslo');
      const expected = reference(data, 'oslo');
      // The first match from the active cell is the current one; focus stays in the field.
      expect(position(grid)).to.deep.equal(expected[0]);
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      expect(countText(grid)).to.equal(`1 of ${expected.length}`);
      expect(grid.find?.query).to.equal('oslo');
      press(grid, 'Enter');
      expect(position(grid)).to.deep.equal(expected[1]);
      expect(countText(grid)).to.equal(`2 of ${expected.length}`);
      press(grid, 'Enter', { shiftKey: true });
      expect(position(grid)).to.deep.equal(expected[0]);
      press(grid, 'F3');
      press(grid, 'F3');
      expect(position(grid)).to.deep.equal(expected[2]);
      press(grid, 'F3', { shiftKey: true });
      expect(position(grid)).to.deep.equal(expected[1]);
      // Typing never started a cell editor or moved the grid by its letters.
      expect(root(grid).querySelector('[part="editor"]')).to.equal(null);
      await expect(grid).to.be.accessible();

      // The buttons.
      (root(grid).querySelector('[aria-label="Next match"]') as HTMLElement).click();
      expect(position(grid)).to.deep.equal(expected[2]);
      (root(grid).querySelector('[aria-label="Previous match"]') as HTMLElement).click();
      expect(position(grid)).to.deep.equal(expected[1]);

      // Escape closes, ends the find and gives focus back to the active cell.
      input(grid).focus();
      press(grid, 'Escape');
      expect(bar(grid)).to.equal(null);
      expect(grid.find).to.equal(null);
      expect(marks(grid).length).to.equal(0);
      expect(
        root(grid).activeElement === grid.getCellElement(expected[1][0], expected[1][1]),
      ).to.equal(true);
      expectCellTexts(grid, data);
    });

    it('has toggles for case and whole cells, and reflects a find assigned from code', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.find = { query: 'ADA', matchCase: true };
      grid.openFind();
      expect(input(grid).value).to.equal('ADA');
      const [matchCase, wholeCell] = [
        ...(bar(grid) as HTMLElement).querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
      ];
      expect(matchCase.checked).to.equal(true);
      expect(matchCase.closest('label')?.textContent).to.equal('Match case');
      expect(wholeCell.closest('label')?.textContent).to.equal('Whole cell');
      expect(countText(grid)).to.equal('No matches');
      matchCase.click();
      expect(grid.find?.matchCase).to.equal(false);
      const loose = reference(data, 'ada').length;
      expect(countText(grid)).to.equal(`1 of ${loose}`);
      wholeCell.click();
      const whole = reference(data, 'ada', { wholeCell: true }).length;
      expect(countText(grid)).to.equal(`1 of ${whole}`);
      type(grid, 'ad');
      expect(grid.find).to.deep.equal({ query: 'ad', matchCase: false, wholeCell: true });
      expect(countText(grid)).to.equal('No matches');

      grid.find = { query: 'zoe' };
      expect(input(grid).value).to.equal('zoe');
      expect(wholeCell.checked).to.equal(false);
      expect(countText(grid)).to.equal(`${reference(data, 'zoe').length} matches`);
      // An empty field finds nothing and says nothing.
      type(grid, '');
      expect(countText(grid)).to.equal('');
      expect(marks(grid).length).to.equal(0);

      (root(grid).querySelector('[aria-label="Close find"]') as HTMLElement).click();
      expect(bar(grid)).to.equal(null);
      expect(grid.find).to.equal(null);
    });

    it('leaves Ctrl+F to the browser when focus is outside the grid, and F3 without a find', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      const outside = new KeyboardEvent('keydown', {
        key: 'f',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(outside);
      expect(outside.defaultPrevented).to.equal(false);
      expect(bar(grid)).to.equal(null);
      grid.focusCell(0, 'id');
      // Not handled: the key keeps its default.
      expect(press(grid, 'F3')).to.equal(true);
      expect(press(grid, 'f', { ctrlKey: true, shiftKey: true })).to.equal(true);
      // Handled: ⌘F on a Mac.
      expect(press(grid, 'f', { metaKey: true })).to.equal(false);
      expect(bar(grid)).to.not.equal(null);
      // Ctrl+F in the bar selects the text instead of opening the browser's find.
      type(grid, 'ada');
      expect(press(grid, 'f', { ctrlKey: true })).to.equal(false);
      expect(input(grid).selectionEnd).to.equal(3);
    });

    it('stays open with focus in the field when its header cell scrolls away', async () => {
      const wide = Array.from({ length: 40 }, (_, c) => ({ id: `c${c}`, width: 120 }));
      const list = Array.from({ length: 50 }, (_, r) => {
        const row: Record<string, string> = {};
        for (let c = 0; c < 40; c++) row[`c${c}`] = r === 20 && c === 37 ? 'needle' : `v${r}.${c}`;
        return row;
      });
      const grid = await mount({ columns: wide, data: list });
      grid.focusCell(0, 'c0');
      press(grid, 'f', { ctrlKey: true });
      type(grid, 'needle');
      await grid.whenIdle();
      expect(position(grid)).to.deep.equal([20, 'c37']);
      expect(grid.getCellElement(-1, 'c0')).to.equal(null);
      expect(bar(grid)).to.not.equal(null);
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      expect(input(grid).value).to.equal('needle');
      expect(countText(grid)).to.equal('1 of 1');
      const box = (bar(grid) as HTMLElement).getBoundingClientRect();
      expect(box.right).to.be.at.most(grid.getBoundingClientRect().right);
      await expect(grid).to.be.accessible();
    });

    it('closes on Escape from a cell only after a cell range was cleared', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.openFind();
      type(grid, 'ada');
      grid.focusCell(2, 'name');
      grid.ranges = [{ startRow: 2, endRow: 4, startColumn: 'id', endColumn: 'name' }];
      await grid.whenIdle();
      press(grid, 'Escape');
      expect(grid.ranges).to.deep.equal([]);
      expect(bar(grid)).to.not.equal(null);
      press(grid, 'Escape');
      expect(bar(grid)).to.equal(null);
      expect(root(grid).activeElement === grid.getCellElement(2, 'name')).to.equal(true);
    });

    it('sits at the inline end, which is the left edge right to left', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id', dir: 'rtl' });
      grid.openFind();
      const box = (bar(grid) as HTMLElement).getBoundingClientRect();
      const body = grid.getBoundingClientRect();
      expect((bar(grid) as HTMLElement).dir).to.equal('rtl');
      expect(box.left).to.be.at.least(body.left);
      expect(box.left).to.be.at.most(body.left + 40);
      type(grid, 'pune');
      const expected = reference(data, 'pune');
      expect(position(grid)).to.deep.equal(expected[0]);
      await expect(grid).to.be.accessible();
    });
  });

  describe('with the other features', () => {
    it('follows filters, the quick filter and sorting', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.find = { query: 'ada' };
      let done = finished(grid);
      grid.filters = { city: { kind: 'text', op: 'equals', value: 'Oslo' } };
      const oslo = data.filter((row) => row.city === 'Oslo');
      expect((await done).matchCount).to.equal(reference(oslo, 'ada').length);

      done = finished(grid);
      grid.quickFilter = 'grace';
      expect((await done).matchCount).to.equal(0);
      done = finished(grid);
      grid.quickFilter = '';
      await done;

      done = finished(grid);
      grid.sort = [{ column: 'name', direction: 'desc' }];
      await done;
      // In view order: the first match is in the first row of the sorted view that has one.
      const ids = grid.getRowIds();
      const sorted = ids.map((id) => oslo.find((row) => row.id === id) as Person);
      const expected = reference(sorted, 'ada');
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[0]);
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[1]);
      expectCellTexts(grid, sorted);
    });

    it('follows hidden and reordered columns', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.find = { query: 'i' };
      let done = finished(grid);
      grid.setColumnVisible('city', false);
      expect((await done).matchCount).to.equal(
        reference(data, 'i', { columns: ['id', 'name'] }).length,
      );
      done = finished(grid);
      grid.setColumnVisible('city', true);
      grid.moveColumn('city', 0);
      await done;
      const expected = reference(data, 'i', { columns: ['city', 'id', 'name'] });
      grid.findNext();
      grid.findNext();
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[2]);
    });

    it('updates when a matching cell is edited', async () => {
      const list = people(40);
      const grid = await mount({
        columns: textColumns.map((col) => (col.id === 'id' ? col : { ...col, editable: true })),
        data: list,
        rowId: 'id',
        editMode: 'apply',
      });
      grid.find = { query: 'oslo' };
      const before = reference(list, 'oslo');
      grid.findNext();
      expect(position(grid)).to.deep.equal(before[0]);
      const [row] = before[0];

      // The current match stops matching: it is no longer current, and the count goes down.
      let done = finished(grid);
      grid.applyEdits([{ rowId: list[row].id, columnId: 'city', value: 'Bergen' }]);
      const after = await done;
      expect(after.matchCount).to.equal(before.length - 1);
      expect(after.current).to.equal(null);
      expect((grid.getCellElement(row, 'city') as HTMLElement).querySelector('mark')).to.equal(
        null,
      );
      expect((grid.getCellElement(row, 'city') as HTMLElement).textContent).to.equal('Bergen');

      // A recount with the same result does not talk over other announcements.
      const said = 'Something else was announced';
      (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent = said;
      done = finished(grid);
      grid.applyEdits([{ rowId: list[row].id, columnId: 'name', value: 'Zed' }]);
      expect((await done).matchCount).to.equal(before.length - 1);
      expect(live()).to.equal(said);

      // A cell starts matching through the editor.
      done = finished(grid);
      grid.startEditing(row, 'city');
      const editor = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      editor.value = 'Oslo fjord';
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      grid.stopEditing();
      expect((await done).matchCount).to.equal(before.length);
      expect(
        (grid.getCellElement(row, 'city') as HTMLElement).querySelector('mark')?.textContent,
      ).to.equal('Oslo');
      expect(list[row].city).to.equal('Oslo fjord');
    });

    it('searches displayed rows of a grouped grid, and all rows with expandGroups', async () => {
      const grid = await mount({
        columns: textColumns,
        data,
        rowId: 'id',
        group: [{ column: 'city' }],
      });
      const events = collect(grid);
      // Everything is collapsed: only group rows are displayed, and they are not searched.
      grid.find = { query: 'ada' };
      expect(events[events.length - 1].matchCount).to.equal(0);
      grid.findNext();
      expect(grid.activeCell?.rowIndex).to.equal(-1);

      // One group open: its rows are found.
      let done = finished(grid);
      grid.setRowExpanded(0, true);
      const first = grid.getRow(0) as { group: { key: string; count: number } };
      const inGroup = data.filter((row) => row.city === first.group.key);
      expect((await done).matchCount).to.equal(reference(inGroup, 'ada').length);
      grid.findNext();
      expect(grid.getRowKind(grid.activeCell?.rowIndex as number)).to.equal('data');

      // expandGroups: all filtered rows count, and going to a hidden one opens the groups.
      done = finished(grid);
      grid.collapseAll();
      await done;
      grid.find = { query: 'ada', expandGroups: true };
      expect(events[events.length - 1].matchCount).to.equal(reference(data, 'ada').length);
      expect(grid.rowCount).to.equal(4);
      grid.findNext();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(data.length + 4);
      const at = grid.activeCell as { rowIndex: number; rowId: string; columnId: string };
      expect(grid.getRowKind(at.rowIndex)).to.equal('data');
      const hit = data.find((row) => row.id === at.rowId) as Person;
      expect(shown(hit, at.columnId as 'name').toLowerCase()).to.include('ada');
      expect(events[events.length - 1].current).to.deep.equal({
        rowIndex: at.rowIndex,
        columnId: at.columnId,
      });
    });

    it('leaves every cell as it was after scrolling with marks and closing', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.find = { query: 'a' };
      // Scrolling searches nothing again and reports nothing.
      const quiet = collect(grid);
      await scrollTo(grid, 600);
      await scrollTo(grid, 0, 40);
      await grid.whenIdle();
      expect(quiet.length).to.equal(0);
      for (const top of [900, 4000, 2500, 0, 8000]) {
        await scrollTo(grid, top);
        expectCellTexts(grid, data);
        // Every cell in sight that contains the text has marks, and no other.
        for (const rowEl of rows(grid)) {
          for (const cellEl of rowEl.querySelectorAll('[role="gridcell"]')) {
            const has = (cellEl.textContent ?? '').toLowerCase().includes('a');
            expect(cellEl.querySelector('mark') !== null).to.equal(has);
          }
        }
      }
      grid.find = null;
      expect(marks(grid).length).to.equal(0);
      for (const top of [8000, 0, 3000]) {
        await scrollTo(grid, top);
        expect(root(grid).querySelector('mark')).to.equal(null);
        expect(root(grid).querySelector('.find-text')).to.equal(null);
        expectCellTexts(grid, data);
      }
    });

    it('keeps the find when the grid is removed and put back, and fires once', async () => {
      const grid = await mount({ columns: textColumns, data, rowId: 'id' });
      grid.focusCell(0, 'id');
      press(grid, 'f', { ctrlKey: true });
      type(grid, 'ada');
      const expected = reference(data, 'ada');
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      // The bar is gone with the document; the find is still what it was.
      expect(bar(grid)).to.equal(null);
      expect(grid.find?.query).to.equal('ada');
      parent.append(grid);
      await grid.whenIdle();
      expect(marks(grid).length).to.be.greaterThan(0);
      expect(bar(grid)).to.equal(null);
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[1]);

      const events = collect(grid);
      grid.focusCell(0, 'id');
      await keyPress('Control+f');
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      expect(input(grid).value).to.equal('ada');
      expect(root(grid).querySelectorAll('[part~="find-bar"]').length).to.equal(1);
      await keyPress('Enter');
      const steps = events.filter((detail) => detail.current !== null);
      expect(steps.length).to.equal(1);
      await keyPress('F3');
      expect(events.filter((detail) => detail.current !== null).length).to.equal(2);
      await keyPress('Escape');
      expect(bar(grid)).to.equal(null);
      expect(grid.find).to.equal(null);
      expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');
    });
  });

  describe('at one million rows', () => {
    /** The grid's text of a whole number with en-US grouping. */
    const grouped = (value: number) => {
      const digits = String(value);
      let out = '';
      for (let i = 0; i < digits.length; i++) {
        if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
        out += digits[i];
      }
      return out;
    };
    /** Formatted columns: every cell goes through `Intl.NumberFormat`, as real grids do. */
    const formatted = (columns: ReturnType<typeof columnar>['columns']) =>
      columns.map((col) => ({ ...col, format: { kind: 'number' as const } }));

    it('counts in slices with the busy indicator, and steps before the count is known', async function () {
      this.timeout(120000);
      const { data: big, columns } = columnar(1_000_000);
      const grid = await mount({ columns: formatted(columns), data: big, locale: 'en-US' });
      expect((grid.getCellElement(0, 'c1') as HTMLElement).textContent).to.equal(
        grouped((big.columns.c1 as Float64Array)[0]),
      );
      const query = '99,98';
      const expected: Array<[number, string]> = [];
      for (let i = 0; i < 1_000_000 && expected.length <= 10000; i++) {
        for (const id of ['c0', 'c1', 'c2', 'c3']) {
          if (grouped((big.columns[id] as Float64Array)[i]).includes(query)) expected.push([i, id]);
        }
      }
      expect(expected.length).to.be.greaterThan(20);
      expect(expected.length).to.be.lessThan(10000);

      // The longest stretch during which the page could not run a task.
      let longest = 0;
      let last = performance.now();
      let ticking = true;
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        if (ticking) channel.port2.postMessage(0);
      };
      channel.port2.postMessage(0);

      const events = collect(grid);
      const done = finished(grid);
      // The grid says it is busy while it counts, and shows it when that takes a while.
      let sawBusy = false;
      let sawIndicator = false;
      const watch = setInterval(() => {
        sawBusy ||= grid.getAttribute('aria-busy') === 'true';
        sawIndicator ||= root(grid).querySelector('[part="busy"]') !== null;
      }, 20);
      const started = performance.now();
      grid.find = { query };
      // Not finished within the assignment: it runs in slices.
      expect(events.some((detail) => !detail.searching)).to.equal(false);
      // "Next" answers from the cells themselves, long before the count is known.
      grid.findNext();
      expect(position(grid)).to.deep.equal(expected[0]);
      expect(events[0].searching).to.equal(true);
      expect(events[0].current).to.deep.equal({
        rowIndex: expected[0][0],
        columnId: expected[0][1],
      });

      const result = await done;
      const took = performance.now() - started;
      ticking = false;
      clearInterval(watch);
      expect(sawBusy).to.equal(true);
      // The indicator appears 150 ms after the grid became busy.
      if (took > 600) expect(sawIndicator).to.equal(true);
      expect(result.matchCount).to.equal(expected.length);
      expect(result.capped).to.equal(false);
      await grid.whenIdle();
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
      expect(root(grid).querySelector('[part="busy"]')).to.equal(null);
      // A generous bound: the machine is shared. One slice is a few milliseconds.
      expect(longest).to.be.lessThan(400);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);

      // With the whole list known, stepping is a lookup: the last match, then around.
      grid.findPrevious();
      expect(position(grid)).to.deep.equal(expected[expected.length - 1]);
      expect(live()).to.equal(
        `${expected.length.toLocaleString('en-US')} of ${expected.length.toLocaleString('en-US')}`,
      );
      expect(
        (grid.getCellElement(...expected[expected.length - 1]) as HTMLElement).querySelector(
          '[part~="find-current"]',
        )?.textContent,
      ).to.equal(query);
    });

    it('caps the count and still steps through the matches', async function () {
      this.timeout(120000);
      const { data: big, columns } = columnar(1_000_000);
      const grid = await mount({ columns: formatted(columns), data: big, locale: 'en-US' });
      const done = finished(grid);
      grid.find = { query: '1', columns: ['c1'] };
      const result = await done;
      expect(result.matchCount).to.equal(10000);
      expect(result.capped).to.equal(true);
      expect(live()).to.equal('10,000+ matches');
      const column = big.columns.c1 as Float64Array;
      const expected: number[] = [];
      for (let i = 0; i < column.length && expected.length < 3; i++) {
        if (grouped(column[i]).includes('1')) expected.push(i);
      }
      grid.findNext();
      grid.findNext();
      grid.findNext();
      await pause(50);
      expect(position(grid)).to.deep.equal([expected[2], 'c1']);
      expect(live()).to.equal('3 of 10,000+');
      // Backwards from the first goes to the last match of the data, beyond the counted ones.
      grid.findPrevious();
      grid.findPrevious();
      grid.findPrevious();
      await pause(300);
      let lastRow = column.length - 1;
      while (!grouped(column[lastRow]).includes('1')) lastRow--;
      expect(position(grid)).to.deep.equal([lastRow, 'c1']);
      expect(live()).to.equal('10,000+ matches');

      // A new query replaces the old search at once.
      const next = finished(grid);
      grid.find = { query: 'zzz' };
      expect((await next).matchCount).to.equal(0);
      await grid.whenIdle();
      expect(grid.hasAttribute('aria-busy')).to.equal(false);

      // Typed into the bar: the search starts after a short wait and goes to the first match.
      grid.find = null;
      grid.focusCell(0, 'c0');
      press(grid, 'f', { ctrlKey: true });
      const typed = finished(grid);
      type(grid, '7');
      type(grid, '77');
      type(grid, '777,7');
      await typed;
      await pause(50);
      let firstRow = 0;
      const c0 = big.columns.c0 as Float64Array;
      const all = ['c0', 'c1', 'c2', 'c3'].map((id) => big.columns[id] as Float64Array);
      while (!all.some((values) => grouped(values[firstRow]).includes('777,7'))) firstRow++;
      expect(c0[firstRow]).to.equal(firstRow);
      expect(grid.activeCell?.rowIndex).to.equal(firstRow);
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      expect(countText(grid)).to.match(/^1 of [\d,]+\+?$/);
    });
  });
});
