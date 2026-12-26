import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridCellEditEventDetail, AeGridColumn } from '../src/index';
import {
  cell,
  columnar,
  focused,
  mount,
  press,
  root,
  row,
  rows,
  scrollTo,
  viewport,
} from './helpers';

type Task = {
  id: string;
  name: string;
  qty: number | null;
  due: string | null;
  done: boolean;
  status: string;
  note: string;
  locked: boolean;
  nameLocked: boolean;
  meta: { owner: string };
};

function tasks(count: number): Task[] {
  const out: Task[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `t${i}`,
      name: `Task ${i}`,
      qty: (i * 7) % 50,
      due: `2024-03-${String((i % 28) + 1).padStart(2, '0')}`,
      done: i % 2 === 0,
      status: i % 3 === 0 ? 'closed' : 'open',
      note: `note ${i}`,
      locked: i % 5 === 4,
      nameLocked: i === 2,
      meta: { owner: `owner ${i}` },
    });
  }
  return out;
}

const taskColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'name', header: 'Name', width: 130, editable: true, readOnlyField: 'nameLocked' },
  {
    id: 'qty',
    header: 'Qty',
    type: 'number',
    width: 90,
    editable: true,
    editor: { min: 0, max: 100, step: 0.5 },
  },
  { id: 'due', header: 'Due', type: 'date', width: 130, editable: true },
  { id: 'done', header: 'Done', type: 'boolean', width: 80, editable: true },
  {
    id: 'status',
    header: 'Status',
    width: 110,
    editable: true,
    editor: {
      kind: 'select',
      required: true,
      options: [
        { value: 'open', label: 'Open' },
        { value: 'closed', label: 'Closed' },
        { value: 'blocked', label: 'Blocked' },
      ],
    },
  },
  { id: 'note', header: 'Note', width: 110 },
];

type Control = HTMLInputElement | HTMLSelectElement;

const editors = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[part="editor"]')];
const editor = (grid: AeGrid) => editors(grid)[0] ?? null;
const control = (grid: AeGrid) =>
  root(grid).querySelector<Control>('[part="editor"] [part="editor-input"]') as Control;
const message = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part="editor-message"]') as HTMLElement;
const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;

/** Replace the text of the open editor the way typing does. */
function type(grid: AeGrid, text: string): void {
  const el = control(grid) as HTMLInputElement;
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

function edits(grid: AeGrid): AeGridCellEditEventDetail[] {
  const seen: AeGridCellEditEventDetail[] = [];
  grid.addEventListener('ae-grid-cell-edit', (event) =>
    seen.push((event as CustomEvent<AeGridCellEditEventDetail>).detail),
  );
  return seen;
}

function doubleClick(el: Element): void {
  el.dispatchEvent(
    new MouseEvent('dblclick', { bubbles: true, composed: true, cancelable: true, button: 0 }),
  );
}

function pointerDown(el: Element): void {
  el.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, composed: true, cancelable: true, button: 0 }),
  );
}

async function mountTasks(count = 30, props: Record<string, unknown> = {}) {
  const data = tasks(count);
  const grid = await mount(
    { columns: taskColumns, data, rowId: 'id', ...props },
    { width: 900, height: 400 },
  );
  return { grid, data };
}

describe('ae-grid cell editing', () => {
  describe('opening the editor', () => {
    it('opens one editor inside the active cell on Enter, with the value selected', async () => {
      const { grid } = await mountTasks();
      grid.focusCell(1, 'name');
      expect(editor(grid)).to.equal(null);
      expect(press(grid, 'Enter')).to.equal(false);
      expect(editors(grid).length).to.equal(1);
      const input = control(grid) as HTMLInputElement;
      expect(editor(grid).parentElement).to.equal(cell(grid, 1, 2));
      expect(root(grid).activeElement).to.equal(input);
      expect(input.value).to.equal('Task 1');
      expect(input.getAttribute('aria-label')).to.equal('Name');
      expect([input.selectionStart, input.selectionEnd]).to.deep.equal([0, 6]);
      // Exactly one control exists however many cells are editable.
      expect(root(grid).querySelectorAll('input, select').length).to.equal(1);
    });

    it('opens on F2 with the caret at the end', async () => {
      const { grid } = await mountTasks();
      grid.focusCell(0, 'name');
      expect(press(grid, 'F2')).to.equal(false);
      const input = control(grid) as HTMLInputElement;
      expect(input.value).to.equal('Task 0');
      expect([input.selectionStart, input.selectionEnd]).to.deep.equal([6, 6]);
    });

    it('opens on a printable key, which replaces the value, and on Backspace, which empties it', async () => {
      const { grid } = await mountTasks();
      grid.focusCell(0, 'name');
      expect(press(grid, 'x')).to.equal(false);
      expect(control(grid).value).to.equal('x');
      press(grid, 'Escape');
      expect(editor(grid)).to.equal(null);
      expect(press(grid, 'Backspace')).to.equal(false);
      expect(control(grid).value).to.equal('');
      press(grid, 'Escape');
      // Keys that are not text do not open the editor: modifiers, named keys, Space.
      // (Ctrl+A is handled, by the range layer: it selects every cell.)
      press(grid, 'a', { ctrlKey: true });
      expect(press(grid, 'Shift')).to.equal(true);
      expect(press(grid, ' ')).to.equal(true);
      expect(editor(grid)).to.equal(null);
    });

    it('opens on a double click', async () => {
      const { grid } = await mountTasks();
      doubleClick(cell(grid, 3, 3) as HTMLElement);
      expect(editor(grid).parentElement).to.equal(cell(grid, 3, 3));
      expect(control(grid).value).to.equal('21');
      expect(grid.activeCell).to.deep.equal({ rowIndex: 3, rowId: 't3', columnId: 'qty' });
      expect(root(grid).activeElement).to.equal(control(grid));
    });

    it('opens from code and reports whether it did', async () => {
      const { grid } = await mountTasks();
      expect(grid.startEditing(2, 'qty')).to.equal(true);
      expect(control(grid).value).to.equal('14');
      expect(grid.stopEditing(true)).to.equal(true);
      expect(editor(grid)).to.equal(null);
      expect(grid.startEditing(2, 'note')).to.equal(false);
      expect(grid.startEditing(-1, 'name')).to.equal(false);
      expect(grid.startEditing(999, 'name')).to.equal(false);
      expect(grid.startEditing(0, 'nope')).to.equal(false);
      expect(grid.startEditing('0' as unknown as number, 'name')).to.equal(false);
      expect(grid.stopEditing()).to.equal(true);
      // A cell that cannot be edited leaves an open editor, and its focus, alone.
      grid.startEditing(1, 'name');
      type(grid, 'Draft');
      expect(grid.startEditing(1, 'note')).to.equal(false);
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(1, 'name'));
      expect(root(grid).activeElement).to.equal(control(grid));
      expect(control(grid).value).to.equal('Draft');
      grid.stopEditing(true);
    });

    it('does not open on header cells or on cells that cannot be edited', async () => {
      const { grid } = await mountTasks();
      grid.focusCell(-1, 'name');
      press(grid, 'F2');
      expect(editor(grid)).to.equal(null);
      grid.focusCell(0, 'note');
      expect(press(grid, 'Enter')).to.equal(true);
      expect(press(grid, 'F2')).to.equal(true);
      expect(press(grid, 'q')).to.equal(true);
      doubleClick(cell(grid, 0, 7) as HTMLElement);
      expect(editor(grid)).to.equal(null);
    });
  });

  describe('committing and cancelling', () => {
    it('commits on Enter, fires a cancelable event and moves down; the data is left alone', async () => {
      const { grid, data } = await mountTasks();
      const seen = edits(grid);
      let cancelable = false;
      grid.addEventListener('ae-grid-cell-edit', (event) => (cancelable = event.cancelable));
      grid.focusCell(1, 'name');
      press(grid, 'Enter');
      type(grid, 'Renamed');
      expect(press(grid, 'Enter')).to.equal(false);
      expect(seen).to.deep.equal([
        {
          rowId: 't1',
          rowIndex: 1,
          columnId: 'name',
          oldValue: 'Task 1',
          newValue: 'Renamed',
          source: 'user',
        },
      ]);
      expect(cancelable).to.equal(true);
      expect(editor(grid)).to.equal(null);
      // Focus is on the cell below, in navigation mode.
      expect(focused(grid)).to.deep.equal([4, 2]);
      await grid.whenIdle();
      expect(data[1].name).to.equal('Task 1');
      expect(cell(grid, 1, 2)?.textContent).to.equal('Task 1');
    });

    it('writes the value itself with editMode "apply", unless the event is canceled', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      grid.focusCell(5, 'name');
      press(grid, 'Enter');
      type(grid, 'Renamed');
      press(grid, 'Enter');
      expect(data[5].name).to.equal('Renamed');
      expect(cell(grid, 5, 2)?.textContent).to.equal('Renamed');

      grid.addEventListener('ae-grid-cell-edit', (event) => event.preventDefault(), {
        once: true,
      });
      press(grid, 'Enter');
      type(grid, 'Vetoed');
      press(grid, 'Enter');
      expect(data[6].name).to.equal('Task 6');
      expect(editor(grid)).to.equal(null);
      expect(grid.undo()).to.equal(true);
      expect(data[5].name).to.equal('Task 5');
      expect(grid.undo()).to.equal(false);
    });

    it('accepts edit-mode and read-only-field as attributes and falls back on bad values', async () => {
      const { grid } = await mountTasks();
      expect(grid.editMode).to.equal('request');
      expect(grid.readOnlyField).to.equal('');
      grid.setAttribute('edit-mode', 'apply');
      grid.setAttribute('read-only-field', 'locked');
      await grid.whenIdle();
      expect(grid.editMode).to.equal('apply');
      expect(grid.readOnlyField).to.equal('locked');
      grid.editMode = 'everything' as 'apply';
      grid.readOnlyField = 5 as unknown as string;
      expect(grid.editMode).to.equal('request');
      expect(grid.readOnlyField).to.equal('');
    });

    it('fires nothing when the value was not changed', async () => {
      const { grid } = await mountTasks(30, { editMode: 'apply' });
      const seen = edits(grid);
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      press(grid, 'Enter');
      press(grid, 'F2');
      type(grid, 'Task 1');
      press(grid, 'Enter');
      expect(seen).to.deep.equal([]);
      expect(grid.undo()).to.equal(false);
    });

    it('Shift+Enter commits and moves up', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      grid.focusCell(3, 'name');
      press(grid, 'Enter');
      type(grid, 'Up');
      expect(press(grid, 'Enter', { shiftKey: true })).to.equal(false);
      expect(data[3].name).to.equal('Up');
      expect(focused(grid)).to.deep.equal([4, 2]);
    });

    it('Tab and Shift+Tab commit and edit the next editable cell, across rows, skipping read-only cells', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply', readOnlyField: 'locked' });
      grid.focusCell(0, 'done');
      press(grid, 'Enter');
      expect(press(grid, 'Tab')).to.equal(false);
      expect(editor(grid).parentElement).to.equal(cell(grid, 0, 6));
      // The last editable cell of the row: Tab wraps to the first editable cell of the next row.
      press(grid, 'Tab');
      expect(editor(grid).parentElement).to.equal(cell(grid, 1, 2));
      type(grid, 'Tabbed');
      press(grid, 'Tab');
      expect(data[1].name).to.equal('Tabbed');
      expect(editor(grid).parentElement).to.equal(cell(grid, 1, 3));
      expect(control(grid).value).to.equal('7');
      // Backwards from row 3: row 2's name is read-only through its own field, so qty is the
      // first editable cell there.
      grid.stopEditing(true);
      grid.focusCell(3, 'name');
      press(grid, 'Enter');
      expect(press(grid, 'Tab', { shiftKey: true })).to.equal(false);
      expect(editor(grid).parentElement).to.equal(cell(grid, 2, 6));
      grid.stopEditing(true);
      grid.focusCell(2, 'qty');
      press(grid, 'Enter');
      press(grid, 'Tab', { shiftKey: true });
      expect(editor(grid).parentElement).to.equal(cell(grid, 1, 6));
      // Row 4 is locked as a whole: Tab from the end of row 3 lands in row 5.
      grid.stopEditing(true);
      grid.focusCell(3, 'status');
      press(grid, 'Enter');
      press(grid, 'Tab');
      expect(editor(grid).parentElement).to.equal(cell(grid, 5, 2));
    });

    it('is not a keyboard trap: Tab on the last editable cell ends editing and the next Tab leaves', async () => {
      const { grid } = await mountTasks(3);
      grid.focusCell(2, 'status');
      press(grid, 'Enter');
      expect(press(grid, 'Tab')).to.equal(false);
      expect(editor(grid)).to.equal(null);
      expect(focused(grid)).to.deep.equal([4, 6]);
      // In navigation mode Tab is not handled, so the browser moves focus out of the grid.
      expect(press(grid, 'Tab')).to.equal(true);
      grid.focusCell(0, 'qty');
      press(grid, 'Enter');
      expect(press(grid, 'Tab', { shiftKey: true })).to.equal(false);
      expect(editor(grid).parentElement).to.equal(cell(grid, 0, 2));
      expect(press(grid, 'Tab', { shiftKey: true })).to.equal(false);
      expect(editor(grid)).to.equal(null);
      expect(focused(grid)).to.deep.equal([2, 2]);
    });

    it('Escape discards the change and returns focus to the cell', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      const seen = edits(grid);
      grid.focusCell(4, 'qty');
      press(grid, 'Enter');
      type(grid, '99');
      expect(press(grid, 'Escape')).to.equal(false);
      expect(editor(grid)).to.equal(null);
      expect(seen).to.deep.equal([]);
      expect(data[4].qty).to.equal(28);
      expect(focused(grid)).to.deep.equal([6, 3]);
      expect(root(grid).activeElement).to.equal(cell(grid, 4, 3));
    });

    it('commits when focus leaves the editor, without taking focus back', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      try {
        grid.focusCell(0, 'name');
        press(grid, 'Enter');
        type(grid, 'Blurred');
        outside.focus();
        expect(data[0].name).to.equal('Blurred');
        expect(editor(grid)).to.equal(null);
        expect(document.activeElement).to.equal(outside);
      } finally {
        outside.remove();
      }
    });

    it('commits when another cell is pressed, and ignores presses inside the editor', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply', selectionMode: 'single' });
      const clicks: unknown[] = [];
      grid.addEventListener('ae-grid-cell-click', (event) => clicks.push(event));
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      type(grid, 'Pressed');
      const input = control(grid);
      pointerDown(input);
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(editor(grid)).to.not.equal(null);
      expect(root(grid).activeElement).to.equal(input);
      expect(clicks.length).to.equal(0);
      expect(grid.selectedRowIds).to.deep.equal([]);

      pointerDown(cell(grid, 2, 3) as HTMLElement);
      expect(editor(grid)).to.equal(null);
      expect(data[0].name).to.equal('Pressed');
      expect(grid.activeCell).to.deep.equal({ rowIndex: 2, rowId: 't2', columnId: 'qty' });
    });

    it('an invalid editor keeps the grid where it is when another cell is pressed', async () => {
      const { grid } = await mountTasks(30, { editMode: 'apply', selectionMode: 'single' });
      const clicks: unknown[] = [];
      grid.addEventListener('ae-grid-cell-click', (event) => clicks.push(event));
      grid.startEditing(0, 'qty');
      type(grid, 'abc');
      const other = cell(grid, 3, 2) as HTMLElement;
      pointerDown(other);
      other.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(editor(grid).parentElement).to.equal(cell(grid, 0, 3));
      expect(control(grid).getAttribute('aria-invalid')).to.equal('true');
      expect(grid.activeCell).to.deep.equal({ rowIndex: 0, rowId: 't0', columnId: 'qty' });
      expect(clicks.length).to.equal(0);
      expect(grid.selectedRowIds).to.deep.equal([]);
      // Only that one click is swallowed.
      press(grid, 'Escape');
      pointerDown(other);
      other.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(clicks.length).to.equal(1);
      expect(grid.selectedRowIds).to.deep.equal(['t3']);
    });

    it('stopEditing commits, or discards when asked to', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      grid.startEditing(0, 'name');
      type(grid, 'Kept');
      expect(grid.stopEditing()).to.equal(true);
      expect(data[0].name).to.equal('Kept');
      grid.startEditing(0, 'name');
      type(grid, 'Dropped');
      expect(grid.stopEditing(true)).to.equal(true);
      expect(data[0].name).to.equal('Kept');
      expect(focused(grid)).to.deep.equal([2, 2]);
    });

    it('leaves keys typed in the editor to the editor', async () => {
      const { grid } = await mountTasks(30, { selectionMode: 'multiple' });
      grid.focusCell(2, 'qty');
      press(grid, 'Enter');
      for (const key of ['ArrowLeft', 'ArrowDown', 'Home', 'End', 'PageDown', ' ', 'F2']) {
        expect(press(grid, key), key).to.equal(true);
      }
      expect(press(grid, 'a', { ctrlKey: true })).to.equal(true);
      expect(press(grid, 'z', { ctrlKey: true })).to.equal(true);
      expect(grid.activeCell).to.deep.equal({ rowIndex: 2, rowId: 't2', columnId: 'qty' });
      expect(grid.selectedCount).to.equal(0);
      expect(root(grid).activeElement).to.equal(control(grid));
    });
  });

  describe('editors and validation', () => {
    it('keeps the editor open with aria-invalid and announces the reason', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      const seen = edits(grid);
      grid.focusCell(0, 'qty');
      press(grid, 'Enter');
      type(grid, 'abc');
      expect(press(grid, 'Enter')).to.equal(false);
      const input = control(grid);
      expect(editor(grid)).to.not.equal(null);
      expect(input.getAttribute('aria-invalid')).to.equal('true');
      expect(message(grid).hidden).to.equal(false);
      expect(message(grid).textContent).to.equal('Enter a number');
      expect(input.getAttribute('aria-describedby')).to.equal(message(grid).id);
      expect(live().textContent).to.equal(
        'Qty: Enter a number. Press Escape to discard the change.',
      );
      expect(root(grid).activeElement).to.equal(input);
      // Tab does not get past an invalid value either.
      expect(press(grid, 'Tab')).to.equal(false);
      expect(editor(grid).parentElement).to.equal(cell(grid, 0, 3));

      // Typing clears the error; each rule has its own message.
      type(grid, '101');
      expect(input.hasAttribute('aria-invalid')).to.equal(false);
      expect(message(grid).hidden).to.equal(true);
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be at most 100');
      type(grid, '-1');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be at least 0');
      type(grid, '2.25');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be a multiple of 0.5');
      expect(seen).to.deep.equal([]);
      expect(data[0].qty).to.equal(0);

      type(grid, '2.5');
      press(grid, 'Enter');
      expect(editor(grid)).to.equal(null);
      expect(data[0].qty).to.equal(2.5);
      expect(seen.length).to.equal(1);
    });

    it('validates required, maxLength and pattern for text', async () => {
      const data = [{ id: 1, code: 'AB-12', title: 'x' }];
      const grid = await mount({
        columns: [
          {
            id: 'code',
            editable: true,
            editor: {
              required: true,
              pattern: '[A-Z]{2}-\\d{2}',
              patternMessage: 'Use the form AB-12',
            },
          },
          { id: 'title', editable: true, editor: { maxLength: 5 } },
        ],
        data,
        editMode: 'apply',
      });
      grid.startEditing(0, 'code');
      type(grid, '   ');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('A value is required');
      type(grid, 'ab-12');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Use the form AB-12');
      expect(control(grid).getAttribute('aria-invalid')).to.equal('true');
      type(grid, 'CD-34');
      press(grid, 'Tab');
      expect(data[0].code).to.equal('CD-34');
      const input = control(grid) as HTMLInputElement;
      expect(input.maxLength).to.equal(5);
      type(grid, 'too long');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be at most 5 characters');
      type(grid, 'fits');
      press(grid, 'Enter');
      expect(data[0].title).to.equal('fits');
    });

    it('reads numbers as they are written in the grid locale', async () => {
      const data = [{ n: 1234.5 }];
      const grid = await mount({
        columns: [{ id: 'n', type: 'number', editable: true }],
        data,
        editMode: 'apply',
        locale: 'de-DE',
      });
      const enter = (text: string) => {
        grid.startEditing(0, 'n');
        type(grid, text);
        press(grid, 'Enter');
        const open = editor(grid) !== null;
        if (open) grid.stopEditing(true);
        return open ? 'invalid' : data[0].n;
      };
      grid.startEditing(0, 'n');
      // The editor shows the full value with the locale's decimal separator and no grouping.
      expect(control(grid).value).to.equal('1234,5');
      grid.stopEditing(true);
      expect(enter('1.234.567,25')).to.equal(1234567.25);
      expect(enter('-0,5')).to.equal(-0.5);
      expect(enter('12 %')).to.equal(0.12);
      expect(enter('1e3')).to.equal(1000);
      // "1.5" is not a German number: the dot groups thousands and this is not a group of three.
      expect(enter('1.5')).to.equal('invalid');
      expect(enter('12abc')).to.equal('invalid');
      expect(enter('')).to.equal(null);

      grid.locale = 'en-US';
      await grid.whenIdle();
      data[0].n = 1;
      expect(enter('1,234,567.25')).to.equal(1234567.25);
      expect(enter('1,5')).to.equal('invalid');
      expect(enter('.5')).to.equal(0.5);
      grid.locale = 'fr-FR';
      await grid.whenIdle();
      expect(enter('1 234,5')).to.equal(1234.5);
      grid.locale = 'en-IN';
      await grid.whenIdle();
      expect(enter('12,34,567')).to.equal(1234567);
    });

    it('edits dates with a date control and keeps the form the cell had', async () => {
      const day = Date.UTC(2024, 4, 6);
      const data = [
        { iso: '2024-03-05', epoch: Date.UTC(2024, 2, 5), date: new Date(Date.UTC(2024, 2, 5)) },
      ];
      const grid = await mount({
        columns: [
          {
            id: 'iso',
            type: 'date',
            editable: true,
            editor: { min: '2024-01-01', max: '2024-12-31', required: true },
          },
          { id: 'epoch', type: 'date', editable: true },
          { id: 'date', type: 'date', editable: true },
        ],
        data,
        editMode: 'apply',
      });
      grid.startEditing(0, 'iso');
      const input = control(grid) as HTMLInputElement;
      expect(input.type).to.equal('date');
      expect(input.value).to.equal('2024-03-05');
      expect([input.min, input.max]).to.deep.equal(['2024-01-01', '2024-12-31']);
      type(grid, '2025-01-01');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be 2024-12-31 or earlier');
      type(grid, '');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('A value is required');
      type(grid, '2024-05-06');
      press(grid, 'Tab');
      expect(data[0].iso).to.equal('2024-05-06');
      expect(control(grid).value).to.equal('2024-03-05');
      type(grid, '2024-05-06');
      press(grid, 'Tab');
      expect(data[0].epoch).to.equal(day);
      type(grid, '2024-05-06');
      press(grid, 'Enter');
      expect(data[0].date).to.be.instanceOf(Date);
      expect(data[0].date.getTime()).to.equal(day);
      // An optional date can be emptied.
      grid.startEditing(0, 'epoch');
      type(grid, '');
      press(grid, 'Enter');
      expect(data[0].epoch).to.equal(null);
    });

    it('refuses a date typed halfway instead of clearing the cell', async () => {
      const data: Array<Record<string, string | null>> = [{ due: '2024-03-05', start: null }];
      const grid = await mount({
        columns: [
          { id: 'due', header: 'Due', type: 'date', editable: true },
          { id: 'start', header: 'Start', type: 'date', editable: true },
        ],
        data,
        editMode: 'apply',
      });
      const seen = edits(grid);
      for (const id of ['due', 'start']) {
        const before = data[0][id];
        grid.startEditing(0, id);
        const input = control(grid) as HTMLInputElement;
        // What a browser reports while only some fields of the date are filled in: an empty value
        // flagged as bad input. Synthetic events cannot bring a date control into this state.
        input.value = '';
        Object.defineProperty(input, 'validity', {
          configurable: true,
          get: () => ({ badInput: true }),
        });
        press(grid, 'Enter');
        expect(editor(grid), id).to.not.equal(null);
        expect(input.getAttribute('aria-invalid')).to.equal('true');
        expect(message(grid).textContent).to.equal('Enter a complete date');
        expect(data[0][id]).to.equal(before);
        delete (input as unknown as { validity?: unknown }).validity;
        type(grid, '2024-05-06');
        press(grid, 'Enter');
        expect(data[0][id]).to.equal('2024-05-06');
      }
      expect(seen.map((detail) => detail.newValue)).to.deep.equal(['2024-05-06', '2024-05-06']);
    });

    it('marks a required editor with aria-required', async () => {
      const { grid } = await mountTasks();
      grid.startEditing(0, 'status');
      expect(control(grid).getAttribute('aria-required')).to.equal('true');
      grid.startEditing(0, 'name');
      expect(control(grid).hasAttribute('aria-required')).to.equal(false);
      grid.stopEditing(true);
    });

    it('edits booleans with a checkbox and choices with a select', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      grid.focusCell(1, 'done');
      press(grid, 'Enter');
      const box = control(grid) as HTMLInputElement;
      expect(box.type).to.equal('checkbox');
      expect(box.checked).to.equal(false);
      expect(box.getAttribute('aria-label')).to.equal('Done');
      box.click();
      press(grid, 'Tab');
      expect(data[1].done).to.equal(true);

      const select = control(grid) as HTMLSelectElement;
      expect(select.localName).to.equal('select');
      expect([...select.options].map((option) => option.textContent)).to.deep.equal([
        'Open',
        'Closed',
        'Blocked',
      ]);
      expect(select.selectedIndex).to.equal(0);
      select.selectedIndex = 2;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      press(grid, 'Enter');
      expect(data[1].status).to.equal('blocked');
      // A printable key picks the first choice that starts with it.
      grid.focusCell(1, 'status');
      press(grid, 'c');
      expect((control(grid) as HTMLSelectElement).selectedIndex).to.equal(1);
      press(grid, 'Enter');
      expect(data[1].status).to.equal('closed');
    });

    it('writes select values in their own type and offers an empty choice when not required', async () => {
      const data = [{ level: 2 as number | null }];
      const grid = await mount({
        columns: [
          {
            id: 'level',
            type: 'number',
            editable: true,
            editor: {
              kind: 'select',
              options: [
                { value: 1, label: 'Low' },
                { value: 2, label: 'Medium' },
                { value: 3, label: 'High' },
              ],
            },
          },
        ],
        data,
        editMode: 'apply',
      });
      grid.startEditing(0, 'level');
      const select = control(grid) as HTMLSelectElement;
      expect([...select.options].map((option) => option.textContent)).to.deep.equal([
        '',
        'Low',
        'Medium',
        'High',
      ]);
      expect(select.selectedIndex).to.equal(2);
      select.selectedIndex = 3;
      press(grid, 'Enter');
      expect(data[0].level).to.equal(3);
      grid.startEditing(0, 'level');
      (control(grid) as HTMLSelectElement).selectedIndex = 0;
      press(grid, 'Enter');
      expect(data[0].level).to.equal(null);
    });
  });

  describe('read-only cells', () => {
    it('marks cells that cannot be edited with aria-readonly, per column, per cell and per row', async () => {
      const { grid } = await mountTasks(30, { readOnlyField: 'locked' });
      const state = (r: number) =>
        [1, 2, 3, 4, 5, 6, 7].map((c) => cell(grid, r, c)?.getAttribute('aria-readonly'));
      // Row 0: only the columns that are not editable.
      expect(state(0)).to.deep.equal(['true', null, null, null, null, null, 'true']);
      // Row 2: its name cell is locked through the column's readOnlyField.
      expect(state(2)).to.deep.equal(['true', 'true', null, null, null, null, 'true']);
      // Row 4: locked as a whole through the grid's readOnlyField.
      expect(state(4)).to.deep.equal(Array(7).fill('true'));
      expect(grid.startEditing(4, 'qty')).to.equal(false);
      expect(grid.startEditing(2, 'name')).to.equal(false);
      expect(grid.startEditing(2, 'qty')).to.equal(true);
      grid.stopEditing(true);
      // Header cells never carry it.
      expect(cell(grid, -1, 1)?.hasAttribute('aria-readonly')).to.equal(false);

      grid.readOnlyField = '';
      await grid.whenIdle();
      expect(state(4)).to.deep.equal(['true', null, null, null, null, null, 'true']);
      expect(grid.startEditing(4, 'qty')).to.equal(true);
    });

    it('keeps aria-readonly right while rows are recycled', async () => {
      const { grid, data } = await mountTasks(400, { readOnlyField: 'locked' });
      await scrollTo(grid, 32 * 200);
      for (const el of rows(grid)) {
        const index = Number(el.getAttribute('aria-rowindex')) - 2;
        const qty = el.querySelector('[data-column-id="qty"]') as HTMLElement;
        expect(qty.getAttribute('aria-readonly'), `row ${index}`).to.equal(
          data[index].locked ? 'true' : null,
        );
      }
    });

    it('has no aria-readonly in a grid without editable columns, and follows the columns', async () => {
      const grid = await mount({
        columns: taskColumns.map((col) => ({ ...col, editable: false })),
        data: tasks(10),
      });
      expect(root(grid).querySelectorAll('[aria-readonly]').length).to.equal(0);
      grid.columns = taskColumns;
      await grid.whenIdle();
      expect(cell(grid, 0, 1)?.getAttribute('aria-readonly')).to.equal('true');
      expect(cell(grid, 0, 2)?.hasAttribute('aria-readonly')).to.equal(false);
      // Hiding every editable column makes it a read-only grid again.
      grid.view = { hidden: ['name', 'qty', 'due', 'done', 'status'] };
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[aria-readonly]').length).to.equal(0);
    });

    it('never edits the row id field', async () => {
      const data = tasks(5);
      const grid = await mount({
        columns: [
          { id: 'id', editable: true },
          { id: 'name', editable: true },
        ],
        data,
        rowId: 'id',
        editMode: 'apply',
      });
      expect(cell(grid, 0, 1)?.getAttribute('aria-readonly')).to.equal('true');
      expect(grid.startEditing(0, 'id')).to.equal(false);
      expect(grid.applyEdits([{ rowId: 't0', columnId: 'id', value: 'other' }])).to.deep.equal({
        applied: 0,
        rejected: [{ rowId: 't0', columnId: 'id', reason: 'not-writable' }],
      });
      expect(data[0].id).to.equal('t0');
    });
  });

  describe('applyEdits, undo and redo', () => {
    it('writes row objects in place, including dotted paths, and reports what it refused', async () => {
      const data = tasks(10);
      const frozen = Object.freeze({ ...data[3] });
      data[3] = frozen as Task;
      const original = data[0];
      const grid = await mount({
        columns: [
          ...taskColumns,
          { id: 'owner', field: 'meta.owner' },
          { id: 'city', field: 'address.city' },
        ],
        data,
        rowId: 'id',
      });
      const seen = edits(grid);
      const result = grid.applyEdits([
        { rowId: 't0', columnId: 'name', value: 'Zero' },
        { rowId: 't0', columnId: 'note', value: 'not editable, still writable from code' },
        { rowId: 't1', columnId: 'owner', value: 'Grace' },
        { rowId: 't1', columnId: 'city', value: 'Oslo' },
        { rowId: 't2', columnId: 'qty', value: undefined },
        { rowId: 't1', columnId: 'name', value: 'Task 1' },
        { rowId: 'nope', columnId: 'name', value: 1 },
        { rowId: 't1', columnId: 'nope', value: 1 },
        { rowId: 't3', columnId: 'name', value: 'frozen' },
        { rowId: 't4', columnId: 'name', value: () => 1 },
      ]);
      expect(result).to.deep.equal({
        applied: 5,
        rejected: [
          { rowId: 'nope', columnId: 'name', reason: 'unknown-row' },
          { rowId: 't1', columnId: 'nope', reason: 'unknown-column' },
          { rowId: 't4', columnId: 'name', reason: 'invalid-value' },
          { rowId: 't3', columnId: 'name', reason: 'not-writable' },
        ],
      });
      // The same objects and array: nothing was copied.
      expect(grid.data).to.equal(data);
      expect(data[0]).to.equal(original);
      expect(data[0].name).to.equal('Zero');
      expect(data[0].note).to.equal('not editable, still writable from code');
      expect(data[1].meta.owner).to.equal('Grace');
      expect((data[1] as unknown as { address: { city: string } }).address).to.deep.equal({
        city: 'Oslo',
      });
      expect(data[2].qty).to.equal(null);
      expect(data[3].name).to.equal('Task 3');
      expect(cell(grid, 0, 2)?.textContent).to.equal('Zero');
      expect(cell(grid, 1, 8)?.textContent).to.equal('Grace');
      // The application's own writes are not reported back to it.
      expect(seen).to.deep.equal([]);
    });

    it('undoes and redoes with Ctrl+Z and Ctrl+Y, one step per call or edit', async () => {
      const { grid, data } = await mountTasks(30, { editMode: 'apply' });
      grid.applyEdits([
        { rowId: 't0', columnId: 'name', value: 'A' },
        { rowId: 't1', columnId: 'name', value: 'B' },
        { rowId: 't0', columnId: 'name', value: 'C' },
      ]);
      grid.focusCell(5, 'qty');
      press(grid, 'Enter');
      type(grid, '42');
      press(grid, 'Enter');
      expect([data[0].name, data[1].name, data[5].qty]).to.deep.equal(['C', 'B', 42]);
      const seen = edits(grid);

      expect(press(grid, 'z', { ctrlKey: true })).to.equal(false);
      expect(data[5].qty).to.equal(35);
      expect(seen).to.deep.equal([
        { rowId: 't5', rowIndex: 5, columnId: 'qty', oldValue: 42, newValue: 35, source: 'undo' },
      ]);
      expect(live().textContent).to.equal('Undo: 1 cell restored');
      // Focus goes to the cell that changed.
      expect(focused(grid)).to.deep.equal([7, 3]);
      expect(cell(grid, 5, 3)?.textContent).to.equal('35');

      expect(press(grid, 'z', { metaKey: true })).to.equal(false);
      expect([data[0].name, data[1].name]).to.deep.equal(['Task 0', 'Task 1']);
      expect(press(grid, 'z', { ctrlKey: true })).to.equal(true);

      expect(press(grid, 'y', { ctrlKey: true })).to.equal(false);
      expect([data[0].name, data[1].name]).to.deep.equal(['C', 'B']);
      expect(press(grid, 'Z', { ctrlKey: true, shiftKey: true })).to.equal(false);
      expect(data[5].qty).to.equal(42);
      expect(seen[seen.length - 1]).to.deep.equal({
        rowId: 't5',
        rowIndex: 5,
        columnId: 'qty',
        oldValue: 35,
        newValue: 42,
        source: 'redo',
      });
      expect(press(grid, 'y', { ctrlKey: true })).to.equal(true);
      expect(grid.redo()).to.equal(false);

      // A new write forgets what could be redone.
      expect(grid.undo()).to.equal(true);
      grid.applyEdits([{ rowId: 't9', columnId: 'name', value: 'New' }]);
      expect(grid.redo()).to.equal(false);
      expect(data[5].qty).to.equal(35);
    });

    it('lets a listener veto an undo and keeps a bounded history', async () => {
      const { grid, data } = await mountTasks(30);
      for (let i = 0; i < 130; i++) {
        grid.applyEdits([{ rowId: 't0', columnId: 'qty', value: 1000 + i }]);
      }
      let undone = 0;
      while (grid.undo()) undone++;
      expect(undone).to.equal(100);
      // The 30 oldest steps were dropped, so the value before step 30 is where undo stops.
      expect(data[0].qty).to.equal(1029);
      while (grid.redo());
      expect(data[0].qty).to.equal(1129);
      grid.addEventListener('ae-grid-cell-edit', (event) => event.preventDefault());
      expect(grid.undo()).to.equal(true);
      expect(data[0].qty).to.equal(1129);
    });

    it('forgets the history when the data is replaced', async () => {
      const { grid, data } = await mountTasks(10);
      grid.applyEdits([{ rowId: 't0', columnId: 'name', value: 'A' }]);
      grid.data = tasks(10);
      await grid.whenIdle();
      expect(grid.undo()).to.equal(false);
      expect(data[0].name).to.equal('A');
    });

    it('works with the natural request-mode handler, including undo and redo', async () => {
      const { grid, data } = await mountTasks(30);
      let handled = 0;
      grid.addEventListener('ae-grid-cell-edit', (event) => {
        const { rowId, columnId, newValue } = (event as CustomEvent<AeGridCellEditEventDetail>)
          .detail;
        handled++;
        grid.applyEdits([{ rowId, columnId, value: newValue }]);
      });
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      type(grid, 'One');
      press(grid, 'Enter');
      press(grid, 'Enter');
      type(grid, 'Two');
      press(grid, 'Enter');
      expect([data[0].name, data[1].name, handled]).to.deep.equal(['One', 'Two', 2]);
      press(grid, 'z', { ctrlKey: true });
      expect([data[0].name, data[1].name]).to.deep.equal(['One', 'Task 1']);
      press(grid, 'z', { ctrlKey: true });
      expect([data[0].name, data[1].name]).to.deep.equal(['Task 0', 'Task 1']);
      press(grid, 'y', { ctrlKey: true });
      press(grid, 'y', { ctrlKey: true });
      expect([data[0].name, data[1].name]).to.deep.equal(['One', 'Two']);
      expect(grid.redo()).to.equal(false);
      press(grid, 'z', { ctrlKey: true });
      expect([data[0].name, data[1].name]).to.deep.equal(['One', 'Task 1']);
      expect(handled).to.equal(7);
    });

    it('writes columnar data in place and respects what a typed array can hold', async () => {
      const float = new Float64Array([1.5, 2.5, 3.5]);
      const int = new Int16Array([1, 2, 3]);
      const big = new BigInt64Array([1n, 2n, 3n]);
      const text = ['a', 'b', 'c'];
      const when = new Float64Array([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2), NaN]);
      const flag = new Uint8Array([0, 1, 0]);
      const columns = { float, int, big, text, when, flag };
      const grid = await mount({
        columns: [
          { id: 'float', type: 'number', editable: true },
          { id: 'int', type: 'number', editable: true },
          { id: 'big', type: 'number', editable: true },
          { id: 'text', editable: true },
          { id: 'when', type: 'date', editable: true },
          { id: 'flag', type: 'boolean', editable: true },
        ],
        data: { columns },
        editMode: 'apply',
      });
      const commit = (r: number, id: string, text: string) => {
        grid.startEditing(r, id);
        type(grid, text);
        press(grid, 'Enter');
        const text2 = editor(grid) ? message(grid).textContent : 'ok';
        grid.stopEditing(true);
        return text2;
      };
      expect(commit(0, 'float', '9.25')).to.equal('ok');
      expect(float[0]).to.equal(9.25);
      // "No value" is NaN in a floating-point array; integer arrays cannot hold it.
      expect(commit(1, 'float', '')).to.equal('ok');
      expect(Number.isNaN(float[1])).to.equal(true);
      expect(commit(0, 'int', '')).to.equal('A value is required');
      expect(commit(0, 'int', '1.5')).to.equal('Enter a whole number');
      expect(commit(0, 'int', '40000')).to.equal('Must be at most 32767');
      expect(commit(0, 'int', '-7')).to.equal('ok');
      expect(int[0]).to.equal(-7);
      expect(commit(2, 'big', '12')).to.equal('ok');
      expect(big[2]).to.equal(12n);
      expect(commit(1, 'big', '9007199254740993')).to.equal('ok');
      expect(big[1]).to.equal(9007199254740993n);
      expect(commit(1, 'big', '2.5')).to.equal('Enter a whole number');
      expect(commit(1, 'big', '2')).to.equal('ok');
      expect(commit(1, 'text', 'bee')).to.equal('ok');
      expect(text[1]).to.equal('bee');
      expect(commit(2, 'when', '2024-05-06')).to.equal('ok');
      expect(when[2]).to.equal(Date.UTC(2024, 4, 6));
      grid.startEditing(0, 'flag');
      (control(grid) as HTMLInputElement).click();
      press(grid, 'Enter');
      expect(flag[0]).to.equal(1);
      // The same arrays, written in place.
      expect((grid.data as { columns: unknown }).columns).to.equal(columns);

      expect(
        grid.applyEdits([
          { rowId: 0, columnId: 'int', value: 5 },
          { rowId: 1, columnId: 'int', value: 'five' },
          { rowId: 1, columnId: 'int', value: null },
          { rowId: 2, columnId: 'float', value: null },
          { rowId: 0, columnId: 'big', value: 99n },
          { rowId: 1, columnId: 'big', value: 1.5 },
          { rowId: 3, columnId: 'int', value: 1 },
        ]),
      ).to.deep.equal({
        applied: 3,
        rejected: [
          { rowId: 1, columnId: 'int', reason: 'invalid-value' },
          { rowId: 1, columnId: 'int', reason: 'invalid-value' },
          { rowId: 1, columnId: 'big', reason: 'invalid-value' },
          { rowId: 3, columnId: 'int', reason: 'unknown-row' },
        ],
      });
      expect([int[0], int[1], big[0]]).to.deep.equal([5, 2, 99n]);
      expect(Number.isNaN(float[2])).to.equal(true);
      grid.undo();
      expect([int[0], float[2], big[0]]).to.deep.equal([-7, 3.5, 1n]);
    });
  });

  describe('sorting, filtering and the view', () => {
    it('moves an edited row to its sorted place at once and keeps the editor on it', async () => {
      const { grid, data } = await mountTasks(40, {
        editMode: 'apply',
        sort: [{ column: 'qty', direction: 'asc' }],
      });
      const reference = () =>
        data
          .map((task, index) => ({ task, index }))
          .sort((a, b) => (a.task.qty as number) - (b.task.qty as number) || a.index - b.index)
          .map((entry) => entry.task.id);
      expect(grid.getRowIds()).to.deep.equal(reference());
      const view = JSON.stringify(grid.view);
      const first = grid.getRow(0)?.rowId as string;
      grid.focusCell(0, 'qty');
      press(grid, 'Enter');
      type(grid, '99.5');
      // Tab keeps editing the same row, which is about to move to the end.
      press(grid, 'Tab');
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(reference());
      expect(grid.indexOfRow(first)).to.equal(39);
      expect(grid.activeCell).to.deep.equal({ rowIndex: 39, rowId: first, columnId: 'due' });
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(39, 'due'));
      expect(root(grid).activeElement).to.equal(control(grid));
      const box = editor(grid).getBoundingClientRect();
      const port = viewport(grid).getBoundingClientRect();
      expect(box.top >= port.top && box.bottom <= port.bottom).to.equal(true);
      // Editing changes data, not the view.
      expect(JSON.stringify(grid.view)).to.equal(view);
      grid.stopEditing(true);
      grid.undo();
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(reference());
      expect(grid.indexOfRow(first)).to.equal(0);
    });

    it('drops a row from the view when its new value fails the filter, and ends an editor on it', async () => {
      const { grid, data } = await mountTasks(40, {
        editMode: 'apply',
        filters: { status: { kind: 'set', values: ['open'] } },
      });
      const reference = () => data.filter((task) => task.status === 'open').map((task) => task.id);
      expect(grid.getRowIds()).to.deep.equal(reference());
      const id = grid.getRow(2)?.rowId as string;
      grid.focusCell(2, 'done');
      press(grid, 'Enter');
      press(grid, 'Tab');
      (control(grid) as HTMLSelectElement).selectedIndex = 1;
      // Shift+Tab commits "closed" and opens the editor one cell back on the same row.
      press(grid, 'Tab', { shiftKey: true });
      expect(editor(grid)).to.not.equal(null);
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(reference());
      expect(grid.indexOfRow(id)).to.equal(-1);
      expect(editor(grid)).to.equal(null);
      expect(live().textContent).to.equal(
        'Done: editing ended because the cell is no longer shown',
      );
      expect(root(grid).activeElement).to.equal(cell(grid, 2, 5));
      // The quick filter reads every column, so it follows edits too.
      grid.filters = {};
      grid.quickFilter = 'needle';
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(0);
      grid.applyEdits([{ rowId: 't7', columnId: 'note', value: 'a needle here' }]);
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(['t7']);
    });

    it('re-sorts text in the Worker after an edit and after undo (60,000 rows)', async function () {
      this.timeout(60000);
      const n = 60_000;
      const data = Array.from({ length: n }, (_, i) => ({
        id: i,
        word: `w${String((Math.imul(i + 1, 2654435761) >>> 0) % 100000).padStart(6, '0')}`,
      }));
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'word', editable: true, collation: 'binary' },
        ],
        data,
        rowId: 'id',
        editMode: 'apply',
        sort: [{ column: 'word', direction: 'asc' }],
      });
      const reference = () =>
        data
          .map((entry) => entry)
          .sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : a.id - b.id))
          .map((entry) => entry.id);
      expect(grid.getRowIds()).to.deep.equal(reference());
      const moved = grid.getRow(10)?.rowId as number;
      grid.focusCell(10, 'word');
      press(grid, 'Enter');
      type(grid, 'zzz');
      press(grid, 'Enter');
      expect(data[moved].word).to.equal('zzz');
      await grid.whenIdle();
      expect(grid.indexOfRow(moved)).to.equal(n - 1);
      expect(grid.getRowIds()).to.deep.equal(reference());
      grid.applyEdits([
        { rowId: 5, columnId: 'word', value: 'a first' },
        { rowId: n - 1, columnId: 'word', value: 'a second' },
      ]);
      await grid.whenIdle();
      expect(grid.getRowIds(0, 2)).to.deep.equal([5, n - 1]);
      expect(grid.getRowIds()).to.deep.equal(reference());
      grid.undo();
      grid.undo();
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(reference());
      expect(grid.indexOfRow(moved)).to.equal(10);
    });

    it('keeps focus and the edit flow when a listener replaces the data of a sorted grid', async () => {
      let data = tasks(30);
      const grid = await mount(
        {
          columns: taskColumns,
          data,
          rowId: 'id',
          sort: [{ column: 'name', direction: 'desc' }],
        },
        { width: 900, height: 400 },
      );
      grid.addEventListener('ae-grid-cell-edit', (event) => {
        const { rowId, columnId, newValue } = (event as CustomEvent<AeGridCellEditEventDetail>)
          .detail;
        data = data.map((item) => (item.id === rowId ? { ...item, [columnId]: newValue } : item));
        grid.data = data;
      });
      const name = (id: unknown) => data.find((item) => item.id === id)?.name;
      const [first, below] = grid.getRowIds(3, 5);
      grid.focusCell(3, 'name');

      // Enter: the row sorts to the end; the active cell goes to the row that was below it, as
      // it does when the grid writes the value itself.
      press(grid, 'Enter');
      type(grid, 'AAA');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(name(first)).to.equal('AAA');
      expect(grid.indexOfRow(first)).to.equal(29);
      expect(grid.activeCell).to.include({ rowIndex: 3, rowId: below, columnId: 'name' });
      expect(root(grid).activeElement).to.equal(grid.getCellElement(3, 'name'));

      // Tab: the row sorts to the top and its next editable cell is edited.
      press(grid, 'Enter');
      type(grid, 'Zed');
      press(grid, 'Tab');
      await grid.whenIdle();
      expect(name(below)).to.equal('Zed');
      expect(grid.indexOfRow(below)).to.equal(0);
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(0, 'qty'));
      expect(root(grid).activeElement).to.equal(control(grid));
      grid.stopEditing(true);

      // A press on another cell commits and makes that cell the active one.
      const other = grid.getRowIds(5, 6)[0];
      grid.focusCell(0, 'name');
      press(grid, 'Enter');
      type(grid, 'Mid');
      pointerDown(grid.getCellElement(5, 'note') as HTMLElement);
      await grid.whenIdle();
      expect(name(below)).to.equal('Mid');
      expect(grid.activeCell).to.include({ rowId: other, columnId: 'note' });
      expect(root(grid).activeElement).to.equal(
        grid.getCellElement(grid.indexOfRow(other), 'note'),
      );

      // The new value fails the filter: the row leaves, and Enter still reaches the next row.
      grid.filters = { name: { kind: 'text', op: 'contains', value: 'Task' } };
      await grid.whenIdle();
      const [gone, next] = grid.getRowIds(4, 6);
      grid.focusCell(4, 'name');
      press(grid, 'Enter');
      type(grid, 'Elsewhere');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(name(gone)).to.equal('Elsewhere');
      expect(grid.indexOfRow(gone)).to.equal(-1);
      expect(grid.activeCell).to.include({ rowIndex: 4, rowId: next, columnId: 'name' });
      expect(root(grid).activeElement).to.equal(grid.getCellElement(4, 'name'));

      // The last row has nothing below it: focus stays on a cell of the grid.
      const last = grid.rowCount - 1;
      grid.focusCell(last, 'name');
      press(grid, 'Enter');
      type(grid, 'Away');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(last);
      expect(grid.activeCell?.rowIndex).to.be.greaterThan(-1);
      expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');
      expect(editor(grid)).to.equal(null);
    });

    it('keeps focus when a listener replaces 60,000 sorted rows (Worker)', async function () {
      this.timeout(60000);
      const n = 60_000;
      let data = Array.from({ length: n }, (_, i) => ({
        id: i,
        word: `w${String(n - i).padStart(6, '0')}`,
        qty: i % 7,
      }));
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'word', editable: true },
          { id: 'qty', type: 'number', editable: true },
        ],
        data,
        rowId: 'id',
        sort: [{ column: 'word', direction: 'asc' }],
      });
      grid.addEventListener('ae-grid-cell-edit', (event) => {
        const { rowId, columnId, newValue } = (event as CustomEvent<AeGridCellEditEventDetail>)
          .detail;
        data = data.map((item) => (item.id === rowId ? { ...item, [columnId]: newValue } : item));
        grid.data = data;
      });
      const [first, below] = grid.getRowIds(3, 5) as number[];
      expect([first, below]).to.deep.equal([n - 4, n - 5]);
      grid.focusCell(3, 'word');
      press(grid, 'Enter');
      type(grid, 'x');
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(data[first].word).to.equal('x');
      expect(grid.indexOfRow(first)).to.equal(n - 1);
      expect(grid.activeCell).to.include({ rowIndex: 3, rowId: below, columnId: 'word' });
      expect(root(grid).activeElement).to.equal(grid.getCellElement(3, 'word'));
      press(grid, 'Enter');
      type(grid, 'y');
      press(grid, 'Tab');
      await grid.whenIdle();
      expect(data[below].word).to.equal('y');
      expect(grid.indexOfRow(below)).to.equal(n - 1);
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(n - 1, 'qty'));
      expect(root(grid).activeElement).to.equal(control(grid));
      grid.stopEditing(true);
    });

    it('ends the edit when the data or the columns are replaced under it', async () => {
      const { grid } = await mountTasks(20, { editMode: 'apply' });
      const seen = edits(grid);
      grid.startEditing(1, 'name');
      type(grid, 'Lost');
      grid.data = tasks(20);
      await grid.whenIdle();
      expect(editor(grid)).to.equal(null);
      grid.startEditing(1, 'name');
      type(grid, 'Lost too');
      grid.columns = taskColumns.map((col) => ({ ...col }));
      await grid.whenIdle();
      expect(editor(grid)).to.equal(null);
      expect(seen).to.deep.equal([]);
      expect(press(grid, 'ArrowDown')).to.equal(false);
    });
  });

  describe('scrolling', () => {
    it('keeps the editor and its draft while its row is scrolled out, and reveals it on typing', async () => {
      const { grid, data } = await mountTasks(2000, { editMode: 'apply' });
      grid.focusCell(3, 'name');
      press(grid, 'Enter');
      type(grid, 'Draft');
      await scrollTo(grid, 32 * 1500);
      expect(editors(grid).length).to.equal(1);
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(3, 'name'));
      expect(control(grid).value).to.equal('Draft');
      expect(root(grid).activeElement).to.equal(control(grid));
      const port = viewport(grid).getBoundingClientRect();
      expect(editor(grid).getBoundingClientRect().bottom < port.top).to.equal(true);
      expect(rows(grid).length).to.be.lessThan(40);
      // The next key belongs to the editor, and the grid scrolls the row back first.
      expect(press(grid, '!')).to.equal(true);
      const box = editor(grid).getBoundingClientRect();
      expect(box.top >= port.top + 36 - 1 && box.bottom <= port.bottom + 1).to.equal(true);
      press(grid, 'Enter');
      expect(data[3].name).to.equal('Draft');
    });

    it('commits without scrolling back when another cell is pressed while its row is scrolled out', async () => {
      const { grid, data } = await mountTasks(2000, { editMode: 'apply' });
      grid.startEditing(3, 'name');
      type(grid, 'Far away');
      await scrollTo(grid, 32 * 1500);
      const top = viewport(grid).scrollTop;
      pointerDown(grid.getCellElement(1505, 'note') as HTMLElement);
      expect(data[3].name).to.equal('Far away');
      expect(editor(grid)).to.equal(null);
      expect(viewport(grid).scrollTop).to.equal(top);
      expect(grid.activeCell).to.include({ rowIndex: 1505, columnId: 'note' });
      await grid.whenIdle();
      expect(viewport(grid).scrollTop).to.equal(top);
    });

    it('follows horizontal scrolling and pinned columns', async () => {
      const wide: AeGridColumn[] = [{ id: 'id', pin: 'left', width: 80 }];
      for (let c = 0; c < 40; c++) wide.push({ id: `f${c}`, width: 120, editable: true });
      const data = Array.from({ length: 50 }, (_, i) => {
        const entry: Record<string, unknown> = { id: i };
        for (let c = 0; c < 40; c++) entry[`f${c}`] = `r${i}c${c}`;
        return entry;
      });
      const grid = await mount({ columns: wide, data, editMode: 'apply' });
      grid.startEditing(2, 'f1');
      type(grid, 'kept');
      await scrollTo(grid, 0, 3000);
      // The cell left the column window but stays in the DOM because it holds the editor.
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(2, 'f1'));
      expect(control(grid).value).to.equal('kept');
      expect(root(grid).activeElement).to.equal(control(grid));
      press(grid, 'Tab');
      expect(data[2].f1).to.equal('kept');
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(2, 'f2'));
      const box = editor(grid).getBoundingClientRect();
      const port = viewport(grid).getBoundingClientRect();
      expect(box.left >= port.left + 80 - 1 && box.right <= port.right + 1).to.equal(true);
    });
  });

  describe('hostile input', () => {
    it('ignores or clamps bad editing JSON without failing', async () => {
      const options = Array.from({ length: 5000 }, (_, i) => ({ value: i, label: `Option ${i}` }));
      const columns = [
        { id: 'a', editable: 'yes', editor: 'text' },
        { id: 'b', editable: true, editor: { kind: 'wheel', maxLength: -5, required: 'no' } },
        { id: 'c', editable: true, editor: { kind: 'select', options: 'none' } },
        { id: 'd', editable: true, editor: { kind: 'select', options } },
        {
          id: 'e',
          editable: true,
          type: 'number',
          editor: { min: 'low', max: Infinity, step: -1, pattern: 5 },
        },
        { id: 'f', editable: true, editor: { pattern: '(' } },
        { id: 'g', editable: true, editor: { pattern: 'x'.repeat(5000) } },
        { id: 'h', editable: true, editor: { maxLength: 1e12 }, readOnlyField: { a: 1 } },
        { id: 'i', editable: true, editor: [] },
        {
          id: 'j',
          editable: true,
          editor: {
            kind: 'select',
            options: [{ value: {} }, null, 'plain', { value: 'plain' }, { value: 2, label: {} }],
          },
        },
        { id: 'k', editable: true, type: 'number', editor: { min: 10, max: 5 } },
      ] as unknown as AeGridColumn[];
      const data = [
        { a: 1, b: 'b', c: 'c', d: 3, e: 5, f: 'f', g: 'g', h: 'h', i: 'i', j: 2, k: 7 },
      ];
      const grid = await mount({ columns, data, editMode: 'apply' }, { width: 1400, height: 300 });
      expect(grid.startEditing(0, 'a')).to.equal(false);
      for (const id of ['b', 'c', 'e', 'f', 'g', 'h', 'i', 'k']) {
        expect(grid.startEditing(0, id), id).to.equal(true);
        expect(control(grid).localName, id).to.equal('input');
      }
      expect((control(grid) as HTMLInputElement).type).to.equal('text');
      grid.startEditing(0, 'h');
      expect((control(grid) as HTMLInputElement).maxLength).to.equal(100000);
      grid.startEditing(0, 'd');
      expect((control(grid) as HTMLSelectElement).options.length).to.equal(1001);
      grid.startEditing(0, 'j');
      expect(
        [...(control(grid) as HTMLSelectElement).options].map((option) => option.textContent),
      ).to.deep.equal(['', 'plain', '2']);
      // min > max: min is dropped, max still applies.
      grid.startEditing(0, 'k');
      type(grid, '6');
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be at most 5');
      grid.stopEditing(true);
      expect(data[0].k).to.equal(7);
    });

    it('refuses patterns that could take unbounded time and stays responsive', async () => {
      const evil = [
        '(a+)+$',
        '(a|aa)+$',
        '(.*a){12}',
        '(a?){25}a{25}',
        'a*a*a*a*a*b',
        '(a)\\1+',
        // No nesting at all: many optional or narrow repetitions multiply just the same.
        `${'a?'.repeat(40)}${'a'.repeat(40)}`,
        `${'\\d{0,9}'.repeat(12)}x`,
        `${'(a|a)'.repeat(30)}b`,
      ];
      const columns = evil.map((pattern, i) => ({
        id: `p${i}`,
        editable: true,
        editor: { pattern },
      }));
      const data = [Object.fromEntries(evil.map((_, i) => [`p${i}`, '']))];
      const grid = await mount(
        {
          columns: [
            ...columns,
            { id: 'ok', editable: true, editor: { pattern: '\\w+@\\w+\\.\\w+' } },
          ],
          data,
          editMode: 'apply',
        },
        { width: 1400, height: 300 },
      );
      const started = performance.now();
      evil.forEach((_, i) => {
        grid.startEditing(0, `p${i}`);
        type(grid, `${'a'.repeat(40)}!`);
        press(grid, 'Enter');
        // The pattern was ignored (with a warning), so the text is accepted.
        expect(data[0][`p${i}`], evil[i]).to.equal(`${'a'.repeat(40)}!`);
      });
      grid.startEditing(0, 'ok');
      type(grid, `${'a'.repeat(250)}@`);
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Does not match the required format');
      type(grid, 'a'.repeat(300));
      press(grid, 'Enter');
      expect(message(grid).textContent).to.equal('Must be at most 256 characters');
      type(grid, 'ada@example.org');
      press(grid, 'Enter');
      expect(data[0].ok).to.equal('ada@example.org');
      expect(performance.now() - started).to.be.lessThan(5000);
    });

    it('never writes through the prototype and survives junk in applyEdits', async () => {
      const data = [{ id: 1, name: 'a' }];
      const grid = await mount({
        columns: [
          { id: 'name', editable: true },
          { id: 'proto', field: '__proto__.polluted', editable: true },
          { id: 'ctor', field: 'constructor.prototype.polluted', editable: true },
        ],
        data,
        rowId: 'id',
        editMode: 'apply',
      });
      grid.startEditing(0, 'proto');
      type(grid, 'yes');
      press(grid, 'Enter');
      expect(
        grid.applyEdits([
          { rowId: 1, columnId: 'proto', value: 'yes' },
          { rowId: 1, columnId: 'ctor', value: 'yes' },
        ]).applied,
      ).to.equal(0);
      expect(({} as Record<string, unknown>).polluted).to.equal(undefined);
      expect(Object.keys(data[0])).to.deep.equal(['id', 'name']);

      for (const junk of [null, undefined, 5, 'edits', {}, [null, 5, 'x', [], {}]]) {
        const result = grid.applyEdits(junk as never);
        expect(result.applied).to.equal(0);
      }
      expect(
        grid
          .applyEdits([
            { rowId: {}, columnId: 'name', value: 1 },
            { rowId: 1, columnId: {}, value: 1 },
            { rowId: 1, columnId: 'ae-grid:select', value: 1 },
          ] as never)
          .rejected.map((entry) => entry.reason),
      ).to.deep.equal(['unknown-row', 'unknown-column', 'unknown-column']);
      const many = Array.from({ length: 5000 }, () => ({ rowId: 'x', columnId: 'name', value: 1 }));
      expect(grid.applyEdits(many).rejected.length).to.equal(1000);
      expect(data[0].name).to.equal('a');
    });

    it('treats editor text as text', async () => {
      const data = [{ html: 'plain' }];
      const grid = await mount({
        columns: [{ id: 'html', header: '<b>H</b>', editable: true }],
        data,
        editMode: 'apply',
      });
      grid.startEditing(0, 'html');
      expect(control(grid).getAttribute('aria-label')).to.equal('<b>H</b>');
      type(grid, '<img src=x onerror=alert(1)>');
      press(grid, 'Enter');
      expect(data[0].html).to.equal('<img src=x onerror=alert(1)>');
      expect(cell(grid, 0, 1)?.textContent).to.equal('<img src=x onerror=alert(1)>');
      expect(root(grid).querySelector('img')).to.equal(null);
    });
  });

  describe('accessibility', () => {
    it('passes axe with read-only cells, an open editor, an invalid editor and each control', async () => {
      const { grid } = await mountTasks(30, { readOnlyField: 'locked', editMode: 'apply' });
      await expect(grid).to.be.accessible();
      grid.startEditing(0, 'qty');
      expect(editor(grid).closest('[role="gridcell"]')).to.equal(cell(grid, 0, 3));
      await expect(grid).to.be.accessible();
      type(grid, 'abc');
      press(grid, 'Enter');
      expect(control(grid).getAttribute('aria-invalid')).to.equal('true');
      await expect(grid).to.be.accessible();
      grid.stopEditing(true);
      for (const id of ['due', 'done', 'status']) {
        grid.startEditing(0, id);
        await expect(grid).to.be.accessible();
      }
      grid.stopEditing(true);
      expect(root(grid).querySelectorAll('[tabindex="0"]').length).to.equal(1);
    });

    it('gives the editor the focus when focus returns to the grid while it is open', async () => {
      const { grid } = await mountTasks(10);
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      try {
        grid.startEditing(0, 'qty');
        type(grid, 'abc');
        outside.focus();
        // Invalid, so the editor stays open; the user was allowed to leave.
        expect(editor(grid)).to.not.equal(null);
        expect(control(grid).getAttribute('aria-invalid')).to.equal('true');
        expect(document.activeElement).to.equal(outside);
        (cell(grid, 0, 3) as HTMLElement).focus();
        expect(root(grid).activeElement).to.equal(control(grid));
        press(grid, 'Escape');
        expect(root(grid).activeElement).to.equal(cell(grid, 0, 3));
      } finally {
        outside.remove();
      }
    });
  });

  describe('one million rows', () => {
    it('edits the right source row in the middle and at the end, after sort and filter', async function () {
      this.timeout(180000);
      const n = 1_000_000;
      const { data, columns } = columnar(n, 4);
      const c1 = data.columns.c1 as Float64Array;
      const c2 = data.columns.c2 as Float64Array;
      const c3 = data.columns.c3 as Float64Array;
      const grid = await mount({
        columns: columns.map((col) => ({ ...col, editable: col.id !== 'c0' })),
        data,
        editMode: 'apply',
      });
      const seen = edits(grid);
      const edit = (rowIndex: number, id: string, text: string) => {
        grid.focusCell(rowIndex, id);
        expect(press(grid, 'Enter'), `open ${rowIndex}`).to.equal(false);
        expect(editors(grid).length).to.equal(1);
        expect(editor(grid).parentElement).to.equal(grid.getCellElement(rowIndex, id));
        type(grid, text);
        press(grid, 'Enter');
        expect(editor(grid)).to.equal(null);
        return seen[seen.length - 1];
      };
      const untouched = (source: number, before: number[]) =>
        expect([c1[source - 1], c1[source + 1]].filter((v) => v !== undefined)).to.deep.equal(
          before,
        );

      // Unsorted: view index is the source index.
      for (const index of [500_000, n - 1]) {
        const around = [c1[index - 1], c1[index + 1]].filter((v) => v !== undefined);
        const detail = edit(index, 'c1', '123.5');
        expect(detail.rowId).to.equal(index);
        expect(detail.rowIndex).to.equal(index);
        expect(c1[index]).to.equal(123.5);
        untouched(index, around);
      }
      expect(rows(grid).length).to.be.lessThan(40);

      // Sorted (in the Worker). The reference order is computed here.
      const order = (keep: (i: number) => boolean) => {
        const index: number[] = [];
        for (let i = 0; i < n; i++) if (keep(i)) index.push(i);
        return index.sort((a, b) => c2[b] - c2[a] || a - b);
      };
      grid.sort = [{ column: 'c2', direction: 'desc' }];
      await grid.whenIdle();
      let reference = order(() => true);
      for (const index of [0, 500_000, n - 1]) {
        const source = reference[index];
        const around = [c1[source - 1], c1[source + 1]].filter((v) => v !== undefined);
        const detail = edit(index, 'c1', String(1000 + index));
        expect(detail.rowId, `sorted ${index}`).to.equal(source);
        expect(c1[source]).to.equal(1000 + index);
        untouched(source, around);
      }

      // Sorted and filtered.
      grid.filters = { c3: { kind: 'number', op: 'lt', value: 20000 } };
      await grid.whenIdle();
      reference = order((i) => c3[i] < 20000);
      expect(grid.rowCount).to.equal(reference.length);
      const last = reference.length - 1;
      for (const index of [last >> 1, last]) {
        const source = reference[index];
        const detail = edit(index, 'c1', String(-index));
        expect(detail.rowId, `filtered ${index}`).to.equal(source);
        expect(detail.rowIndex).to.equal(index);
        expect(c1[source]).to.equal(-index);
      }
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(reference);

      // Edit the sort key of the first row and the filter key of the last one: both move.
      const top = reference[0];
      const bottom = reference[last];
      edit(0, 'c2', '-5');
      expect(c2[top]).to.equal(-5);
      await grid.whenIdle();
      edit(grid.indexOfRow(bottom), 'c3', '50000');
      expect(c3[bottom]).to.equal(50000);
      await grid.whenIdle();
      reference = order((i) => c3[i] < 20000);
      expect(grid.getRowIds()).to.deep.equal(reference);
      expect(grid.indexOfRow(top)).to.equal(reference.length - 1);
      expect(grid.indexOfRow(bottom)).to.equal(-1);

      // Undo both: the Worker's copies of the keys must follow.
      expect(press(grid, 'z', { ctrlKey: true })).to.equal(false);
      expect(press(grid, 'z', { ctrlKey: true })).to.equal(false);
      await grid.whenIdle();
      reference = order((i) => c3[i] < 20000);
      expect(grid.getRowIds()).to.deep.equal(reference);
      expect(grid.indexOfRow(top)).to.equal(0);
      expect(grid.indexOfRow(bottom)).to.equal(last);

      // A bulk change through the API, undone as one step.
      const bulk = [];
      // More cells of one column than are patched one by one: its sort keys are rebuilt instead.
      for (let i = 0; i < 25_000; i++) {
        bulk.push({ rowId: i * 40, columnId: 'c2', value: i + 0.25 });
      }
      expect(grid.applyEdits(bulk).applied).to.equal(25_000);
      await grid.whenIdle();
      reference = order((i) => c3[i] < 20000);
      expect(grid.getRowIds()).to.deep.equal(reference);
      expect(grid.undo()).to.equal(true);
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(order((i) => c3[i] < 20000));
      expect(rows(grid).length).to.be.lessThan(40);
    });

    it('keeps an open editor usable while scrolling to the end and back', async function () {
      this.timeout(120000);
      const n = 1_000_000;
      const { data, columns } = columnar(n, 4);
      const c1 = data.columns.c1 as Float64Array;
      const grid = await mount({
        columns: columns.map((col) => ({ ...col, editable: true })),
        data,
        editMode: 'apply',
      });
      grid.focusCell(500_000, 'c1');
      press(grid, 'Enter');
      type(grid, '77');
      await scrollTo(grid, viewport(grid).scrollHeight);
      expect(row(grid, n - 1)).to.not.equal(null);
      expect(editors(grid).length).to.equal(1);
      expect(root(grid).activeElement).to.equal(control(grid));
      expect(control(grid).value).to.equal('77');
      expect(rows(grid).length).to.be.lessThan(40);
      // Typing brings the row back, in the right place despite scaled scrolling.
      expect(press(grid, '7')).to.equal(true);
      const box = (grid.getCellElement(500_000, 'c1') as HTMLElement).getBoundingClientRect();
      const port = viewport(grid).getBoundingClientRect();
      expect(box.top >= port.top + 36 - 1 && box.bottom <= port.bottom + 1).to.equal(true);
      expect(editor(grid).parentElement).to.equal(grid.getCellElement(500_000, 'c1'));
      press(grid, 'Enter');
      expect(c1[500_000]).to.equal(77);
      expect(grid.activeCell?.rowIndex).to.equal(500_001);
    });
  });
});
