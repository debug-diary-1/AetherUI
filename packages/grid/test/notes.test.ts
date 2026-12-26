import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridNote, AeGridNoteChangeEventDetail } from '../src/index';
import { columnar, mount, people, press, root, rows, scrollTo } from './helpers';
import { keyPress, mouseClick, mouseMove, pause } from './input';

const columns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'city', header: 'City', width: 110 },
];

const notesFor = (): AeGridNote[] => [
  { rowId: 'p2', columnId: 'name', text: 'Call back on Monday' },
  {
    rowId: 'p5',
    columnId: 'city',
    text: 'Moved in March',
    author: 'Dana',
    time: '2026-03-04T10:30:00Z',
  },
  { rowId: 'p250', columnId: 'id', text: 'Far down' },
];

/** Longer than the wait before a note shows. */
const WAIT = 450;

const markers = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part="note-marker"]'),
];
/** Row id and column of every rendered cell that carries a marker. */
function marked(grid: AeGrid): string[] {
  return markers(grid)
    .map((marker) => {
      const cellEl = marker.parentElement as HTMLElement;
      const index = Number(cellEl.parentElement?.getAttribute('aria-rowindex')) - 2;
      return `${String(grid.getRowIds()[index])}/${cellEl.getAttribute('data-column-id')}`;
    })
    .sort();
}
const note = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="note"]');
const editor = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="note-editor"]');
const area = (grid: AeGrid) =>
  root(grid).querySelector<HTMLTextAreaElement>('[part~="note-input"]') as HTMLTextAreaElement;
const button = (grid: AeGrid, label: string) =>
  [...(editor(grid) as HTMLElement).querySelectorAll('button')].find(
    (el) => el.textContent === label,
  ) as HTMLButtonElement;
const cellAt = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId) as HTMLElement;
const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

function changes(grid: AeGrid): AeGridNoteChangeEventDetail[] {
  const details: AeGridNoteChangeEventDetail[] = [];
  grid.addEventListener('ae-grid-note-change', (event) =>
    details.push((event as CustomEvent<AeGridNoteChangeEventDetail>).detail),
  );
  return details;
}

function centre(el: Element): [number, number] {
  const box = el.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

async function openMenu(grid: AeGrid, rowIndex: number, columnId: string): Promise<string[]> {
  expect(grid.openContextMenu(rowIndex, columnId)).to.equal(true);
  await grid.whenIdle();
  return [...root(grid).querySelectorAll('[part~="context-menu"] [role="menuitem"]')].map(
    (el) => el.querySelector('.menu-label')?.textContent ?? '',
  );
}

function choose(grid: AeGrid, label: string): void {
  const el = [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (candidate) => candidate.querySelector('.menu-label')?.textContent === label,
  ) as HTMLElement;
  el.click();
}

describe('ae-grid notes', () => {
  describe('as data', () => {
    it('marks the cells that have a note and describes them to assistive technology', async () => {
      const grid = await mount({ columns, data: people(300), rowId: 'id' });
      expect(grid.notes).to.equal(null);
      expect(markers(grid).length).to.equal(0);
      const list = notesFor();
      grid.notes = list;
      await grid.whenIdle();
      expect(grid.notes === list).to.equal(true);
      expect(marked(grid)).to.deep.equal(['p2/name', 'p5/city']);
      // The marker is a shape in the corner of the cell, not text; the cell's text is its value.
      const cellEl = cellAt(grid, 2, 'name');
      const marker = cellEl.querySelector('[part="note-marker"]') as HTMLElement;
      expect(marker.getAttribute('aria-hidden')).to.equal('true');
      expect(marker.textContent).to.equal('');
      const box = marker.getBoundingClientRect();
      const cellBox = cellEl.getBoundingClientRect();
      // (Inside the cell's border.)
      expect(Math.abs(box.right - cellBox.right)).to.be.at.most(1);
      expect(Math.abs(box.top - cellBox.top)).to.be.at.most(1);
      expect(box.width).to.be.greaterThan(4);
      expect(cellEl.textContent).to.equal(people(3)[2].name ?? '');
      expect(cellEl.hasAttribute('data-note')).to.equal(true);
      // The note is the cell's description, with who wrote it and when.
      expect(cellEl.getAttribute('aria-description')).to.equal('Note: Call back on Monday');
      expect(cellAt(grid, 5, 'city').getAttribute('aria-description')).to.match(
        /^Note: Moved in March \(Dana, .*2026.*\)$/,
      );
      expect(cellAt(grid, 3, 'name').hasAttribute('aria-description')).to.equal(false);
      await expect(grid).to.be.accessible();

      // Cells are reused while scrolling: the marker stays with its row.
      grid.scrollToRow(250);
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p250/id']);
      await scrollTo(grid, 0);
      expect(marked(grid)).to.deep.equal(['p2/name', 'p5/city']);

      // A new list replaces the old one; null turns notes off.
      grid.notes = [{ rowId: 'p1', columnId: 'id', text: 'Only this' }];
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p1/id']);
      expect(cellEl.hasAttribute('aria-description')).to.equal(false);
      expect(cellEl.hasAttribute('data-note')).to.equal(false);
      grid.notes = null;
      await grid.whenIdle();
      expect(markers(grid).length).to.equal(0);
      expect(root(grid).querySelector('[aria-description]')).to.equal(null);
    });

    it('uses the row index as the row id when the grid has no rowId', async () => {
      const grid = await mount({ columns, data: people(20) });
      grid.notes = [
        { rowId: 3, columnId: 'city', text: 'Fourth row' },
        { rowId: '4', columnId: 'city', text: 'Fifth row' },
      ];
      await grid.whenIdle();
      expect(cellAt(grid, 3, 'city').getAttribute('aria-description')).to.equal('Note: Fourth row');
      expect(cellAt(grid, 4, 'city').getAttribute('aria-description')).to.equal('Note: Fifth row');
      expect(markers(grid).length).to.equal(2);
    });

    it('ignores hostile input and caps what it uses', async () => {
      const grid = await mount({ columns, data: people(20), rowId: 'id' });
      for (const value of ['notes', 5, {}, () => []]) {
        grid.notes = value as never;
        expect(grid.notes).to.equal(null);
      }
      grid.notes = [
        null,
        'x',
        5,
        [],
        {},
        { rowId: 'p1' },
        { rowId: 'p1', columnId: 'name' },
        { rowId: 'p1', columnId: 'name', text: '' },
        { rowId: 'p1', columnId: 5, text: 'x' },
        { rowId: {}, columnId: 'name', text: 'x' },
        { rowId: NaN, columnId: 'name', text: 'x' },
        { rowId: 'p1', columnId: 'name', text: { toString: () => 'x' } },
        { rowId: 'p1', columnId: 'nope', text: 'No such column' },
        { rowId: 'gone', columnId: 'name', text: 'No such row' },
        { rowId: 'p2', columnId: 'name', text: 'First' },
        { rowId: 'p2', columnId: 'name', text: 'The later one wins' },
        {
          rowId: 'p3',
          columnId: 'name',
          text: '<img src=x onerror=alert(1)>'.padEnd(5000, '!'),
          author: '<b>A</b>'.padEnd(500, 'a'),
          time: 'not a date',
        },
        { rowId: 'p4', columnId: 'name', text: 'ok', author: 5, time: {} },
        { rowId: 'p6', columnId: 'name', text: 'ok', time: 1e300 },
      ] as never;
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p2/name', 'p3/name', 'p4/name', 'p6/name']);
      expect(cellAt(grid, 2, 'name').getAttribute('aria-description')).to.equal(
        'Note: The later one wins',
      );
      expect(cellAt(grid, 4, 'name').getAttribute('aria-description')).to.equal('Note: ok');
      expect(cellAt(grid, 6, 'name').getAttribute('aria-description')).to.equal('Note: ok');
      // Text is text, and bounded.
      expect(root(grid).querySelector('img')).to.equal(null);
      expect(grid.showNote(3, 'name')).to.equal(true);
      const popover = note(grid) as HTMLElement;
      expect(popover.querySelector('img,b')).to.equal(null);
      expect(popover.querySelector('[part="note-text"]')?.textContent?.length).to.equal(2000);
      expect(popover.querySelector('[part="note-meta"]')?.textContent?.length).to.equal(100);
      // Methods are safe with nonsense.
      expect(grid.showNote(-5, 'name')).to.equal(false);
      expect(grid.showNote(1e9, 'name')).to.equal(false);
      expect(grid.showNote(2, 'nope')).to.equal(false);
      expect(grid.showNote('2' as never, {} as never)).to.equal(false);
      expect(grid.showNote(1, 'name')).to.equal(false);
      expect(grid.editNote(-1, 'name')).to.equal(false);
      expect(grid.editNote(2, 'nope')).to.equal(false);
      grid.closeNote();
      const detached = document.createElement('ae-grid') as AeGrid;
      detached.notes = [{ rowId: 1, columnId: 'a', text: 'x' }];
      expect(detached.showNote(0, 'a')).to.equal(false);
      expect(detached.editNote(0, 'a')).to.equal(false);
      detached.closeNote();
    });
  });

  describe('the popover', () => {
    it('shows on hover and on focus, and Escape dismisses it', async () => {
      const grid = await mount({ columns, data: people(300), rowId: 'id' });
      grid.notes = notesFor();
      await grid.whenIdle();
      const target = cellAt(grid, 5, 'city');
      await mouseMove(...centre(target));
      expect(note(grid)).to.equal(null);
      await pause(WAIT);
      const popover = note(grid) as HTMLElement;
      // Inside its cell (the grid role may only own rows), in the top layer, beside the cell.
      expect(target.contains(popover)).to.equal(true);
      expect(popover.matches(':popover-open')).to.equal(true);
      expect(popover.querySelector('[part="note-text"]')?.textContent).to.equal('Moved in March');
      expect(popover.querySelector('[part="note-meta"]')?.textContent).to.match(/^Dana, .*2026/);
      const box = popover.getBoundingClientRect();
      const cellBox = target.getBoundingClientRect();
      expect(box.left).to.be.at.least(cellBox.right);
      expect(Math.abs(box.top - cellBox.top)).to.be.lessThan(2);
      await expect(grid).to.be.accessible();
      // The pointer may move onto the note: it stays.
      await mouseMove(box.left + 10, box.top + 10);
      await pause(50);
      expect(note(grid) === popover).to.equal(true);
      // It goes when the pointer leaves the cell and the note.
      await mouseMove(...centre(cellAt(grid, 8, 'name')));
      expect(note(grid)).to.equal(null);
      // A cell without a note shows nothing.
      await pause(WAIT);
      expect(note(grid)).to.equal(null);

      // Focus.
      grid.focusCell(2, 'name');
      await pause(WAIT);
      expect(cellAt(grid, 2, 'name').contains(note(grid))).to.equal(true);
      // Escape dismisses the note and nothing else; focus stays.
      grid.ranges = [{ startRow: 2, endRow: 3, startColumn: 'name', endColumn: 'city' }];
      await grid.whenIdle();
      expect(note(grid)).to.not.equal(null);
      expect(press(grid, 'Escape')).to.equal(false);
      expect(note(grid)).to.equal(null);
      expect(grid.ranges.length).to.equal(1);
      expect(root(grid).activeElement === cellAt(grid, 2, 'name')).to.equal(true);
      // Moving on hides a note that shows, and one that is about to.
      grid.focusCell(5, 'city');
      await pause(WAIT);
      expect(note(grid)).to.not.equal(null);
      press(grid, 'ArrowDown');
      expect(note(grid)).to.equal(null);
      press(grid, 'ArrowUp');
      press(grid, 'ArrowDown');
      await pause(WAIT);
      expect(note(grid)).to.equal(null);
    });

    it('shows from the method and the context menu, stays until dismissed, and closes on scroll', async () => {
      const grid = await mount({ columns, data: people(300), rowId: 'id' });
      grid.notes = notesFor();
      await grid.whenIdle();
      // A row that is not rendered is scrolled to.
      expect(grid.showNote(250, 'id')).to.equal(true);
      await grid.whenIdle();
      expect(cellAt(grid, 250, 'id').contains(note(grid))).to.equal(true);
      expect(note(grid)?.querySelector('[part="note-text"]')?.textContent).to.equal('Far down');
      expect(note(grid)?.querySelector('[part="note-meta"]')).to.equal(null);
      await scrollTo(grid, 0);
      expect(note(grid)).to.equal(null);

      const labels = await openMenu(grid, 2, 'name');
      expect(labels).to.include.members(['Show note', 'Edit note…', 'Delete note']);
      expect(labels).to.not.include('Add note…');
      choose(grid, 'Show note');
      await grid.whenIdle();
      expect(cellAt(grid, 2, 'name').contains(note(grid))).to.equal(true);
      // It was asked for: the pointer coming and going does not take it away.
      await mouseMove(...centre(cellAt(grid, 2, 'name')));
      await mouseMove(...centre(cellAt(grid, 9, 'city')));
      expect(note(grid)).to.not.equal(null);
      // A press elsewhere does.
      await mouseClick(...centre(cellAt(grid, 9, 'city')), 'left');
      expect(note(grid)).to.equal(null);

      grid.showNote(5, 'city');
      grid.closeNote();
      expect(note(grid)).to.equal(null);

      // A cell without a note offers to add one; other rows offer nothing.
      const without = await openMenu(grid, 3, 'name');
      expect(without).to.include('Add note…');
      expect(without).to.not.include('Edit note…');
      const item = (label: string) =>
        [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
          (el) => el.querySelector('.menu-label')?.textContent === label,
        ) as HTMLElement;
      expect(item('Show note').getAttribute('aria-disabled')).to.equal('true');
      expect(item('Delete note').getAttribute('aria-disabled')).to.equal('true');
      grid.closeContextMenu();
      // A grid without notes has no note items.
      grid.notes = null;
      const off = await openMenu(grid, 3, 'name');
      expect(off.some((label) => /note/i.test(label))).to.equal(false);
      grid.closeContextMenu();
    });

    it('flips to the other side at the window edge, and right to left', async () => {
      const wide = [
        { id: 'id', width: 300 },
        { id: 'name', width: 300 },
        { id: 'city', width: 300 },
      ];
      const grid = await mount({ columns: wide, data: people(20), rowId: 'id' });
      grid.notes = [
        { rowId: 'p1', columnId: 'city', text: 'At the edge of the window '.repeat(3) },
      ];
      await grid.whenIdle();
      grid.showNote(1, 'city');
      let box = (note(grid) as HTMLElement).getBoundingClientRect();
      const cellBox = cellAt(grid, 1, 'city').getBoundingClientRect();
      expect(box.right).to.be.at.most(document.documentElement.clientWidth);
      expect(box.right <= cellBox.left || box.top >= cellBox.bottom).to.equal(true);

      const rtl = await mount({ columns: wide, data: people(20), rowId: 'id', dir: 'rtl' });
      rtl.notes = [{ rowId: 'p2', columnId: 'id', text: 'At the start' }];
      await rtl.whenIdle();
      rtl.showNote(2, 'id');
      const first = cellAt(rtl, 2, 'id').getBoundingClientRect();
      box = (note(rtl) as HTMLElement).getBoundingClientRect();
      expect((note(rtl) as HTMLElement).dir).to.equal('rtl');
      // The first column is at the right; the note is on its inline-end side, the left.
      expect(box.right).to.be.at.most(first.left);
      // The marker is in the inline-end corner.
      const marker = cellAt(rtl, 2, 'id').querySelector('[part="note-marker"]') as HTMLElement;
      expect(Math.abs(marker.getBoundingClientRect().left - first.left)).to.be.at.most(1);
      await expect(rtl).to.be.accessible();
    });
  });

  describe('editing notes', () => {
    it('asks with an event and leaves the list alone in request mode', async () => {
      const grid = await mount({ columns, data: people(300), rowId: 'id' });
      const list = notesFor();
      grid.notes = list;
      await grid.whenIdle();
      const events = changes(grid);
      grid.focusCell(3, 'name');
      await keyPress('Shift+F2');
      const popup = editor(grid) as HTMLElement;
      expect(popup.getAttribute('role')).to.equal('dialog');
      expect(popup.getAttribute('aria-label')).to.equal('Note for Name');
      expect(cellAt(grid, 3, 'name').contains(popup)).to.equal(true);
      expect(root(grid).activeElement === area(grid)).to.equal(true);
      expect(area(grid).getAttribute('aria-label')).to.equal('Note text');
      expect(area(grid).maxLength).to.equal(2000);
      expect(area(grid).value).to.equal('');
      // A new note has nothing to delete.
      expect([...popup.querySelectorAll('button')].map((el) => el.textContent)).to.deep.equal([
        'Cancel',
        'Save',
      ]);
      await expect(grid).to.be.accessible();
      // Typing is the editor's: Enter is a line break, and the grid does not move.
      await keyPress('H');
      await keyPress('i');
      await keyPress('Enter');
      await keyPress('x');
      expect(area(grid).value).to.equal('Hi\nx');
      expect(grid.activeCell?.rowIndex).to.equal(3);
      await keyPress('Control+Enter');
      expect(editor(grid)).to.equal(null);
      expect(events).to.deep.equal([
        { rowId: 'p3', columnId: 'name', rowIndex: 3, text: 'Hi\nx', previous: null },
      ]);
      // The application owns the list: nothing changed, focus is back on the cell.
      expect(list.length).to.equal(3);
      expect(grid.notes === list).to.equal(true);
      expect(cellAt(grid, 3, 'name').querySelector('[part="note-marker"]')).to.equal(null);
      expect(root(grid).activeElement === cellAt(grid, 3, 'name')).to.equal(true);
      // The application answers by assigning the new list.
      grid.notes = [...list, { rowId: 'p3', columnId: 'name', text: events[0].text as string }];
      await grid.whenIdle();
      expect(cellAt(grid, 3, 'name').getAttribute('aria-description')).to.equal('Note: Hi\nx');
    });

    it('changes the assigned list in place with editMode="apply"', async () => {
      const grid = await mount({
        columns,
        data: people(300),
        rowId: 'id',
        editMode: 'apply',
      });
      const list = notesFor();
      grid.notes = list;
      await grid.whenIdle();
      const events = changes(grid);

      // Add.
      expect(grid.editNote(3, 'city')).to.equal(true);
      area(grid).value = '  New note  ';
      button(grid, 'Save').click();
      await grid.whenIdle();
      expect(events[0]).to.deep.equal({
        rowId: 'p3',
        columnId: 'city',
        rowIndex: 3,
        text: 'New note',
        previous: null,
      });
      expect(grid.notes === list).to.equal(true);
      expect(list[3]).to.deep.equal({ rowId: 'p3', columnId: 'city', text: 'New note' });
      expect(cellAt(grid, 3, 'city').getAttribute('aria-description')).to.equal('Note: New note');
      expect(live()).to.equal('Note saved');

      // Edit: the text is there, the other fields of the note are kept.
      grid.focusCell(5, 'city');
      press(grid, 'F2', { shiftKey: true });
      expect(area(grid).value).to.equal('Moved in March');
      expect([...(editor(grid) as HTMLElement).querySelectorAll('button')].length).to.equal(3);
      area(grid).value = 'Moved in April';
      press(grid, 'Enter', { ctrlKey: true });
      await grid.whenIdle();
      expect(events[1]).to.deep.equal({
        rowId: 'p5',
        columnId: 'city',
        rowIndex: 5,
        text: 'Moved in April',
        previous: 'Moved in March',
      });
      expect(list[1]).to.deep.equal({
        rowId: 'p5',
        columnId: 'city',
        text: 'Moved in April',
        author: 'Dana',
        time: '2026-03-04T10:30:00Z',
      });

      // Saving the same text, or cancelling, changes nothing.
      grid.editNote(5, 'city');
      button(grid, 'Save').click();
      grid.editNote(5, 'city');
      area(grid).value = 'Never mind';
      button(grid, 'Cancel').click();
      grid.editNote(5, 'city');
      area(grid).value = 'Never mind';
      press(grid, 'Escape');
      expect(editor(grid)).to.equal(null);
      expect(root(grid).activeElement === cellAt(grid, 5, 'city')).to.equal(true);
      expect(events.length).to.equal(2);
      expect(list[1].text).to.equal('Moved in April');

      // Delete: the button, an emptied text, and the context menu.
      grid.editNote(5, 'city');
      button(grid, 'Delete').click();
      await grid.whenIdle();
      expect(events[2]).to.deep.equal({
        rowId: 'p5',
        columnId: 'city',
        rowIndex: 5,
        text: null,
        previous: 'Moved in April',
      });
      expect(list.map((entry) => entry.rowId)).to.deep.equal(['p2', 'p250', 'p3']);
      expect(cellAt(grid, 5, 'city').querySelector('[part="note-marker"]')).to.equal(null);
      expect(live()).to.equal('Note deleted');
      grid.editNote(3, 'city');
      area(grid).value = '   ';
      button(grid, 'Save').click();
      expect(events[3].text).to.equal(null);
      expect(list.length).to.equal(2);
      await openMenu(grid, 2, 'name');
      choose(grid, 'Delete note');
      await grid.whenIdle();
      expect(events[4]).to.deep.equal({
        rowId: 'p2',
        columnId: 'name',
        rowIndex: 2,
        text: null,
        previous: 'Call back on Monday',
      });
      expect(list).to.deep.equal([{ rowId: 'p250', columnId: 'id', text: 'Far down' }]);
      expect(markers(grid).length).to.equal(0);

      // The context menu opens the editor, too.
      await openMenu(grid, 4, 'name');
      choose(grid, 'Add note…');
      await grid.whenIdle();
      expect(cellAt(grid, 4, 'name').contains(editor(grid))).to.equal(true);
      area(grid).value = 'From the menu';
      // Leaving the editor keeps what was typed, as a cell editor does.
      await mouseClick(...centre(cellAt(grid, 9, 'city')), 'left');
      expect(editor(grid)).to.equal(null);
      expect(list[1]).to.deep.equal({ rowId: 'p4', columnId: 'name', text: 'From the menu' });
    });

    it('lets the application veto a change, and keeps a frozen list untouched', async () => {
      const grid = await mount({ columns, data: people(20), rowId: 'id', editMode: 'apply' });
      const list = Object.freeze(notesFor()) as AeGridNote[];
      grid.notes = list;
      await grid.whenIdle();
      let veto = true;
      grid.addEventListener('ae-grid-note-change', (event) => {
        if (veto) event.preventDefault();
      });
      grid.editNote(2, 'name');
      area(grid).value = 'Changed';
      button(grid, 'Save').click();
      await grid.whenIdle();
      expect(cellAt(grid, 2, 'name').getAttribute('aria-description')).to.equal(
        'Note: Call back on Monday',
      );
      veto = false;
      grid.editNote(2, 'name');
      area(grid).value = 'Changed';
      button(grid, 'Save').click();
      await grid.whenIdle();
      // The frozen array is as it was; the grid holds a changed copy.
      expect(list[0].text).to.equal('Call back on Monday');
      expect(grid.notes === list).to.equal(false);
      expect(grid.notes?.[0].text).to.equal('Changed');
      expect(cellAt(grid, 2, 'name').getAttribute('aria-description')).to.equal('Note: Changed');
    });

    it('commits an open cell editor first, and does nothing on rows without cells of their own', async () => {
      const list = people(20);
      const grid = await mount({
        columns: columns.map((col) => (col.id === 'id' ? col : { ...col, editable: true })),
        data: list,
        rowId: 'id',
        editMode: 'apply',
        group: [{ column: 'city' }],
        notes: [],
      });
      // A group row has no notes: the key is not taken, nothing opens.
      grid.focusCell(0, 'name');
      expect(grid.getRowKind(0)).to.equal('group');
      press(grid, 'F2', { shiftKey: true });
      expect(editor(grid)).to.equal(null);
      expect(grid.editNote(0, 'name')).to.equal(false);
      const menu = await openMenu(grid, 0, 'name');
      expect(menu.some((label) => /note/i.test(label))).to.equal(false);
      grid.closeContextMenu();

      grid.group = [];
      await grid.whenIdle();
      grid.startEditing(1, 'name');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = 'Edited';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(grid.editNote(1, 'name')).to.equal(true);
      expect(list[1].name).to.equal('Edited');
      expect(root(grid).querySelector('[part="editor"]')).to.equal(null);
      expect(editor(grid)).to.not.equal(null);
      grid.closeNote();
      expect(editor(grid)).to.equal(null);
      // Plain F2 still starts the cell editor.
      grid.focusCell(2, 'name');
      press(grid, 'F2');
      expect(root(grid).querySelector('[part="editor"]')).to.not.equal(null);
      grid.stopEditing(true);
    });
  });

  describe('with the other features', () => {
    it('follows the row through sorting, filtering and grouping', async () => {
      const data = people(300);
      const grid = await mount({ columns, data, rowId: 'id' });
      grid.notes = notesFor();
      grid.sort = [{ column: 'name', direction: 'desc' }];
      await grid.whenIdle();
      const at = grid.getRowIds().indexOf('p5');
      grid.focusCell(at, 'city');
      await grid.whenIdle();
      expect(cellAt(grid, at, 'city').getAttribute('aria-description')).to.match(
        /^Note: Moved in March/,
      );
      expect(marked(grid).every((key) => ['p2/name', 'p5/city', 'p250/id'].includes(key))).to.equal(
        true,
      );

      grid.sort = [];
      grid.filters = { id: { kind: 'text', op: 'equals', value: 'p5' } };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(1);
      expect(marked(grid)).to.deep.equal(['p5/city']);
      expect(grid.showNote(0, 'city')).to.equal(true);
      grid.closeNote();

      grid.filters = {};
      grid.group = [{ column: 'city' }];
      await grid.whenIdle();
      // Collapsed: no data rows, no markers; a group row is not a note's cell.
      expect(markers(grid).length).to.equal(0);
      grid.expandAll();
      await grid.whenIdle();
      let row = 0;
      while ((grid.getRow(row) as { rowId?: unknown }).rowId !== 'p2') row++;
      grid.focusCell(row, 'name');
      await grid.whenIdle();
      expect(grid.getRowKind(row)).to.equal('data');
      expect(cellAt(grid, row, 'name').getAttribute('aria-description')).to.equal(
        'Note: Call back on Monday',
      );
      // Only data rows carry markers.
      for (const marker of markers(grid)) {
        const rowEl = marker.closest('[role="row"]') as HTMLElement;
        expect(rowEl.hasAttribute('aria-expanded')).to.equal(false);
      }
      expect(rows(grid).length).to.be.greaterThan(3);
    });

    it('keeps the note of a hidden column, and moves with its column and its row', async () => {
      const data = people(30);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        rowDrag: true,
        editMode: 'apply',
      });
      grid.notes = notesFor();
      await grid.whenIdle();
      grid.setColumnVisible('name', false);
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p5/city']);
      expect(grid.showNote(2, 'name')).to.equal(false);
      expect(grid.notes?.length).to.equal(3);
      grid.setColumnVisible('name', true);
      grid.moveColumn('name', 0);
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p2/name', 'p5/city']);
      expect(Number(cellAt(grid, 2, 'name').getAttribute('aria-colindex'))).to.be.lessThan(
        Number(cellAt(grid, 2, 'id').getAttribute('aria-colindex')),
      );

      // Moving the row: the note goes with it.
      grid.focusCell(2, 'name');
      press(grid, 'ArrowDown', { altKey: true });
      await grid.whenIdle();
      expect(grid.getRowIds().slice(2, 4)).to.deep.equal(['p3', 'p2']);
      expect(cellAt(grid, 3, 'name').getAttribute('aria-description')).to.equal(
        'Note: Call back on Monday',
      );
      expect(cellAt(grid, 2, 'name').hasAttribute('aria-description')).to.equal(false);
    });

    it('is not part of what is copied or exported', async () => {
      const data = people(10);
      const grid = await mount({ columns, data, rowId: 'id', cellSelection: 'range' });
      grid.notes = notesFor();
      grid.ranges = [{ startRow: 2, endRow: 2, startColumn: 'id', endColumn: 'city' }];
      await grid.whenIdle();
      const copied = await grid.copy();
      expect(copied.text).to.equal(`p2\t${data[2].name ?? ''}\t${data[2].city}`);
      const csv = await (await grid.exportCsv()).text();
      expect(csv).to.not.include('Call back');
      // A note popover in the cell does not change what the cell's value is.
      grid.showNote(2, 'name');
      expect((await grid.copy()).text).to.equal(copied.text);
    });

    it('shares cells with find marks and the context menu', async () => {
      const data = people(40);
      const grid = await mount({ columns, data, rowId: 'id', cellSelection: 'range' });
      const row = data.findIndex((entry) => entry.city === 'Oslo');
      grid.notes = [{ rowId: data[row].id, columnId: 'city', text: 'Head office' }];
      grid.focusCell(row, 'id');
      grid.openFind();
      const field = root(grid).querySelector('[part~="find-input"]') as HTMLInputElement;
      field.value = 'oslo';
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await grid.whenIdle();
      // The match is the cell with the note: marks, marker and description live side by side.
      expect(grid.activeCell?.rowIndex).to.equal(row);
      const target = cellAt(grid, row, 'city');
      expect(target.querySelector('[part~="find-current"]')?.textContent).to.equal('Oslo');
      expect(target.querySelector('[part="note-marker"]')).to.not.equal(null);
      expect(target.getAttribute('aria-description')).to.equal('Note: Head office');
      expect(target.textContent).to.equal('Oslo');
      // The menu opens on it with the find bar still there, and shows the note.
      await openMenu(grid, row, 'city');
      expect(root(grid).querySelector('[part~="find-bar"]')).to.not.equal(null);
      await expect(grid).to.be.accessible();
      choose(grid, 'Show note');
      await grid.whenIdle();
      expect(target.contains(note(grid))).to.equal(true);
      await expect(grid).to.be.accessible();
      // Escape from the cell: the note first, then the find bar; the marks go with the bar.
      expect(root(grid).activeElement === target).to.equal(true);
      press(grid, 'Escape');
      expect(note(grid)).to.equal(null);
      expect(root(grid).querySelector('[part~="find-bar"]')).to.not.equal(null);
      press(grid, 'Escape');
      expect(root(grid).querySelector('[part~="find-bar"]')).to.equal(null);
      expect(target.querySelector('mark')).to.equal(null);
      expect(target.querySelector('[part="note-marker"]')).to.not.equal(null);
      expect(target.textContent).to.equal('Oslo');
    });

    it('works again after the grid was removed and put back, and fires once', async () => {
      const grid = await mount({ columns, data: people(30), rowId: 'id', editMode: 'apply' });
      grid.notes = notesFor();
      await grid.whenIdle();
      grid.showNote(2, 'name');
      grid.editNote(5, 'city');
      area(grid).value = 'Not saved';
      const events = changes(grid);
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      // What showed is closed, and an open editor is not saved.
      expect(note(grid)).to.equal(null);
      expect(editor(grid)).to.equal(null);
      expect(events.length).to.equal(0);
      parent.append(grid);
      await grid.whenIdle();
      expect(marked(grid)).to.deep.equal(['p2/name', 'p5/city']);

      // Hover, focus, the keyboard and the editor, by real input.
      await mouseMove(...centre(cellAt(grid, 5, 'city')));
      await pause(WAIT);
      expect(root(grid).querySelectorAll('[part="note"]').length).to.equal(1);
      await mouseClick(...centre(cellAt(grid, 2, 'name')), 'left');
      await pause(WAIT);
      expect(root(grid).querySelectorAll('[part="note"]').length).to.equal(1);
      expect(cellAt(grid, 2, 'name').contains(note(grid))).to.equal(true);
      await keyPress('Escape');
      expect(note(grid)).to.equal(null);
      await keyPress('Shift+F2');
      expect(root(grid).querySelectorAll('[part~="note-editor"]').length).to.equal(1);
      await keyPress('!');
      await keyPress('Control+Enter');
      expect(events).to.deep.equal([
        {
          rowId: 'p2',
          columnId: 'name',
          rowIndex: 2,
          text: 'Call back on Monday!',
          previous: 'Call back on Monday',
        },
      ]);
      expect(grid.notes?.[0].text).to.equal('Call back on Monday!');
    });
  });

  describe('at one million rows', () => {
    it('looks notes up by row id and uses at most 100,000 of them', async function () {
      this.timeout(120000);
      const { data: big, columns: bigColumns } = columnar(1_000_000);
      const grid = await mount({ columns: bigColumns, data: big, editMode: 'apply' });
      const list: AeGridNote[] = [];
      for (let i = 0; i < 120_000; i++) {
        list.push({ rowId: i * 8, columnId: 'c1', text: `Note ${i}` });
      }
      grid.notes = list;
      await grid.whenIdle();
      expect(cellAt(grid, 0, 'c1').getAttribute('aria-description')).to.equal('Note: Note 0');
      expect(cellAt(grid, 8, 'c1').getAttribute('aria-description')).to.equal('Note: Note 1');
      expect(cellAt(grid, 4, 'c1').hasAttribute('aria-description')).to.equal(false);
      // The last note that is used, and the first that is not.
      grid.focusCell(99_999 * 8, 'c1');
      await grid.whenIdle();
      expect(cellAt(grid, 99_999 * 8, 'c1').getAttribute('aria-description')).to.equal(
        'Note: Note 99999',
      );
      expect(grid.showNote(100_000 * 8, 'c1')).to.equal(false);
      // Sorted the other way round, the notes are still on their rows.
      grid.sort = [{ column: 'c0', direction: 'desc' }];
      await grid.whenIdle();
      grid.focusCell(999_999 - 16, 'c1');
      await grid.whenIdle();
      expect(cellAt(grid, 999_999 - 16, 'c1').getAttribute('aria-description')).to.equal(
        'Note: Note 2',
      );
      expect(grid.showNote(999_999 - 16, 'c1')).to.equal(true);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      expect(markers(grid).length).to.be.lessThan(12);
      // A change at this size.
      const events = changes(grid);
      grid.editNote(999_999 - 16, 'c1');
      area(grid).value = 'Changed';
      button(grid, 'Save').click();
      await grid.whenIdle();
      expect(events[0].rowId).to.equal(16);
      expect(list[2].text).to.equal('Changed');
      expect(cellAt(grid, 999_999 - 16, 'c1').getAttribute('aria-description')).to.equal(
        'Note: Changed',
      );
    });
  });
});
