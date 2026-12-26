import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { focused, mount, press, root } from './helpers';

const control = (grid: AeGrid) =>
  root(grid).querySelector('[part="editor"] [part="editor-input"]') as
    | HTMLTextAreaElement
    | HTMLInputElement
    | null;
const message = (grid: AeGrid) =>
  (root(grid).querySelector('[part="editor-message"]') as HTMLElement | null)?.textContent ?? '';

const columns: AeGridColumn[] = [
  { id: 'id', width: 60 },
  { id: 'note', width: 200, editable: true, editor: { kind: 'textarea', rows: 4, maxLength: 40 } },
  { id: 'title', width: 160, editable: true },
];

const notes = () =>
  Array.from({ length: 30 }, (_, i) => ({
    id: i,
    note: i === 1 ? 'first line\nsecond line' : `note ${i}`,
    title: `title ${i}`,
  }));

function type(el: HTMLTextAreaElement | HTMLInputElement, text: string): void {
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

/** A real key press on the editor control: true when the grid did not consume it. */
function key(el: HTMLElement, name: string, init: KeyboardEventInit = {}): boolean {
  return el.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    }),
  );
}

describe('ae-grid fixes: multi-line text editor', () => {
  it('opens a textarea with the rows asked for and the whole value', async () => {
    const grid = await mount(
      { columns, data: notes(), rowId: 'id', editMode: 'apply' },
      { width: 500, height: 400 },
    );
    expect(grid.startEditing(1, 'note')).to.equal(true);
    const area = control(grid) as HTMLTextAreaElement;
    expect(area.tagName).to.equal('TEXTAREA');
    expect(area.rows).to.equal(4);
    expect(area.maxLength).to.equal(40);
    expect(area.value).to.equal('first line\nsecond line');
    expect(area.getAttribute('aria-label')).to.equal('note');
    expect(area.getAttribute('aria-multiline')).to.equal('true');
    expect(root(grid).activeElement === area).to.equal(true);
    // Taller than the row it edits, and inside the grid.
    const box = (
      root(grid).querySelector('[part="editor"]') as HTMLElement
    ).getBoundingClientRect();
    const cell = grid.getCellElement(1, 'note') as HTMLElement;
    expect(box.height).to.be.greaterThan(cell.getBoundingClientRect().height * 1.5);
    // As wide as the cell (inside its border).
    expect(Math.abs(box.width - cell.getBoundingClientRect().width)).to.be.at.most(2);
    const frame = grid.getBoundingClientRect();
    expect(box.bottom).to.be.at.most(frame.bottom);
    grid.stopEditing(true);

    // A plain text column still gets a one-line input.
    expect(grid.startEditing(1, 'title')).to.equal(true);
    expect((control(grid) as HTMLElement).tagName).to.equal('INPUT');
    grid.stopEditing(true);
  });

  it('commits with Enter and moves down; Shift+Enter and Alt+Enter make a new line', async () => {
    const data = notes();
    const grid = await mount(
      { columns, data, rowId: 'id', editMode: 'apply' },
      { width: 500, height: 400 },
    );
    const edits: Array<[unknown, unknown]> = [];
    grid.addEventListener('ae-grid-cell-edit', (event) => {
      const detail = (event as CustomEvent).detail;
      edits.push([detail.oldValue, detail.newValue]);
    });
    grid.startEditing(2, 'note');
    const area = control(grid) as HTMLTextAreaElement;
    type(area, 'alpha');
    area.setSelectionRange(5, 5);

    // Shift+Enter is left to the textarea (it inserts the line break itself).
    expect(key(area, 'Enter', { shiftKey: true })).to.equal(true);
    expect(control(grid) === area).to.equal(true);
    // Alt+Enter has no default action in a textarea: the grid inserts the line break.
    expect(key(area, 'Enter', { altKey: true })).to.equal(false);
    expect(area.value).to.equal('alpha\n');
    expect(area.selectionStart).to.equal(6);
    area.setRangeText('beta', 6, 6, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    // Arrow keys move the caret, not the active cell.
    expect(key(area, 'ArrowUp')).to.equal(true);
    expect(control(grid) === area).to.equal(true);

    expect(key(area, 'Enter')).to.equal(false);
    await grid.whenIdle();
    expect(control(grid)).to.equal(null);
    expect(data[2].note).to.equal('alpha\nbeta');
    expect(JSON.stringify(edits)).to.equal(JSON.stringify([['note 2', 'alpha\nbeta']]));
    // Focus moved to the cell below, as with every editor.
    expect(focused(grid)?.[0]).to.equal(5);

    // Escape discards; Tab commits and moves to the next cell.
    grid.startEditing(3, 'note');
    type(control(grid) as HTMLTextAreaElement, 'discarded\ntext');
    key(control(grid) as HTMLElement, 'Escape');
    expect(data[3].note).to.equal('note 3');
    grid.startEditing(3, 'note');
    type(control(grid) as HTMLTextAreaElement, 'kept\ntext');
    key(control(grid) as HTMLElement, 'Tab');
    await grid.whenIdle();
    expect(data[3].note).to.equal('kept\ntext');
  });

  it('validates length and required, and reads rows and maxLength as data', async () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '));
    };
    let grid: AeGrid;
    try {
      grid = await mount(
        {
          columns: [
            { id: 'id', width: 60 },
            {
              id: 'note',
              editable: true,
              editor: { kind: 'textarea', rows: 500, maxLength: 12, required: true },
            },
            { id: 'title', editable: true, editor: { kind: 'textarea', rows: 'many' } },
          ],
          data: notes(),
          rowId: 'id',
          editMode: 'apply',
        },
        { width: 600, height: 400 },
      );
    } finally {
      console.warn = original;
    }
    expect(warnings.filter((w) => w.includes('rows')).length).to.equal(2);

    grid.startEditing(0, 'note');
    const area = control(grid) as HTMLTextAreaElement;
    // The largest editor is 20 lines.
    expect(area.rows).to.equal(20);
    type(area, '   \n  ');
    press(grid, 'Enter');
    expect(message(grid)).to.equal('A value is required');
    expect(area.getAttribute('aria-invalid')).to.equal('true');
    type(area, 'ok\nthen');
    key(area, 'Enter');
    await grid.whenIdle();
    expect(control(grid)).to.equal(null);
    expect(grid.getRow(0)?.data).to.have.property('note', 'ok\nthen');

    grid.startEditing(0, 'title');
    expect((control(grid) as HTMLTextAreaElement).rows).to.equal(3);
    grid.stopEditing(true);

    // Too long is refused with a message, not cut.
    grid.startEditing(1, 'note');
    type(control(grid) as HTMLTextAreaElement, 'far too long\nfor twelve');
    press(grid, 'Enter');
    expect(message(grid)).to.equal('Must be at most 12 characters');
    grid.stopEditing(true);
    expect(grid.getRow(1)?.data).to.have.property('note', 'first line\nsecond line');

    // A value with line breaks written from code is kept as it is.
    const result = grid.applyEdits([{ rowId: 2, columnId: 'note', value: 'two\nlines' }]);
    expect(result.applied).to.equal(1);
    expect(grid.getRow(2)?.data).to.have.property('note', 'two\nlines');
  });

  it('opens upward on the last rows so the editor stays inside the grid', async () => {
    const grid = await mount(
      { columns, data: notes().slice(0, 6), rowId: 'id', editMode: 'apply' },
      { width: 500, height: 260 },
    );
    grid.startEditing(5, 'note');
    const box = (
      root(grid).querySelector('[part="editor"]') as HTMLElement
    ).getBoundingClientRect();
    const cell = (grid.getCellElement(5, 'note') as HTMLElement).getBoundingClientRect();
    expect(Math.round(box.bottom)).to.equal(Math.round(cell.bottom));
    expect(box.top).to.be.lessThan(cell.top);
    expect(box.top).to.be.at.least(grid.getBoundingClientRect().top);
    grid.stopEditing(true);
  });
});
