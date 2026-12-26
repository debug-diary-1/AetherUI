import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridCellEditEventDetail,
  AeGridColumn,
  AeGridEditsCommitEventDetail,
  AeGridFillEventDetail,
  AeGridPendingChangeEventDetail,
} from '../src/index';
import { cell, columnar, mount, press, root, scrollTo } from './helpers';

type Item = {
  id: string;
  name: string;
  qty: number;
  city: string;
  locked: boolean;
};

function items(count: number): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `r${i}`,
      name: `Name ${i}`,
      qty: i,
      city: i % 2 ? 'Oslo' : 'Lima',
      locked: false,
    });
  }
  return out;
}

const itemColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'name', header: 'Name', width: 130, editable: true },
  { id: 'qty', header: 'Qty', type: 'number', width: 90, editable: true, aggregate: 'sum' },
  { id: 'city', header: 'City', width: 110, editable: true },
];

const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
const control = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>('[part="editor"] [part="editor-input"]');

async function mountItems(count = 30, props: Record<string, unknown> = {}) {
  const data = items(count);
  const grid = await mount(
    { columns: itemColumns, data, rowId: 'id', editMode: 'apply', editBatch: true, ...props },
    { width: 800, height: 400 },
  );
  return { grid, data };
}

/** Edit a cell through its editor: open, type, Enter. */
async function edit(grid: AeGrid, rowIndex: number, columnId: string, text: string) {
  expect(grid.startEditing(rowIndex, columnId)).to.equal(true);
  const input = control(grid) as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  press(grid, 'Enter');
  await grid.whenIdle();
}

function pendingEvents(grid: AeGrid): AeGridPendingChangeEventDetail[] {
  const seen: AeGridPendingChangeEventDetail[] = [];
  grid.addEventListener('ae-grid-pending-change', (event) =>
    seen.push((event as CustomEvent<AeGridPendingChangeEventDetail>).detail),
  );
  return seen;
}

function commits(grid: AeGrid): AeGridEditsCommitEventDetail[] {
  const seen: AeGridEditsCommitEventDetail[] = [];
  grid.addEventListener('ae-grid-edits-commit', (event) =>
    seen.push((event as CustomEvent<AeGridEditsCommitEventDetail>).detail),
  );
  return seen;
}

const pendingCells = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('[part~="cell-pending"]')].map(
    (el) => `${el.parentElement?.getAttribute('data-row-id')}|${el.getAttribute('data-column-id')}`,
  );

describe('ae-grid batch editing', () => {
  describe('staging', () => {
    it('is off by default and reflects the edit-batch attribute', async () => {
      const { grid } = await mountItems(5, { editBatch: undefined });
      expect(grid.editBatch).to.equal(false);
      expect(grid.pendingCount).to.equal(0);
      expect(grid.pendingEdits).to.deep.equal([]);
      grid.setAttribute('edit-batch', '');
      await grid.whenIdle();
      expect(grid.editBatch).to.equal(true);
    });

    it('stages an editor commit: the cell shows it and is marked, the data is untouched', async () => {
      const { grid, data } = await mountItems();
      const seen = pendingEvents(grid);
      const edits: AeGridCellEditEventDetail[] = [];
      grid.addEventListener('ae-grid-cell-edit', (event) =>
        edits.push((event as CustomEvent<AeGridCellEditEventDetail>).detail),
      );
      await edit(grid, 1, 'name', 'Changed');
      expect(data[1].name).to.equal('Name 1');
      expect(edits.length).to.equal(1);
      expect(edits[0].staged).to.equal(true);
      expect(edits[0].newValue).to.equal('Changed');
      const el = cell(grid, 1, 2) as HTMLElement;
      expect(el.textContent).to.equal('Changed');
      expect(el.hasAttribute('data-pending')).to.equal(true);
      expect(el.getAttribute('part')).to.equal('cell cell-pending');
      const description = root(grid).getElementById(el.getAttribute('aria-describedby') as string);
      expect(description?.textContent).to.equal('Pending change');
      // The cue is not colour alone: the text is slanted and the corner carries a mark.
      expect(getComputedStyle(el).fontStyle).to.equal('italic');
      expect(getComputedStyle(el, '::after').borderTopWidth).to.equal('4px');
      expect(grid.pendingCount).to.equal(1);
      expect(grid.pendingEdits).to.deep.equal([
        { rowId: 'r1', columnId: 'name', oldValue: 'Name 1', value: 'Changed' },
      ]);
      expect(seen).to.deep.equal([{ count: 1, reason: 'stage' }]);
      expect(pendingCells(grid)).to.deep.equal(['r1|name']);
      await expect(grid).to.be.accessible();
    });

    it('opens the editor on the staged value and drops the entry when it is set back', async () => {
      const { grid } = await mountItems();
      await edit(grid, 2, 'qty', '55');
      expect(grid.pendingCount).to.equal(1);
      grid.startEditing(2, 'qty');
      expect((control(grid) as HTMLInputElement).value).to.equal('55');
      grid.stopEditing(true);
      await edit(grid, 2, 'qty', '77');
      expect(grid.pendingEdits).to.deep.equal([
        { rowId: 'r2', columnId: 'qty', oldValue: 2, value: 77 },
      ]);
      await edit(grid, 2, 'qty', '2');
      expect(grid.pendingCount).to.equal(0);
      expect(pendingCells(grid)).to.deep.equal([]);
      expect((cell(grid, 2, 3) as HTMLElement).hasAttribute('aria-describedby')).to.equal(false);
    });

    it('works the same with editMode="request": nothing is left to the page until commit', async () => {
      const { grid, data } = await mountItems(10, { editMode: 'request' });
      await edit(grid, 0, 'name', 'Staged');
      expect(grid.pendingCount).to.equal(1);
      expect(cell(grid, 0, 2)?.textContent).to.equal('Staged');
      expect(data[0].name).to.equal('Name 0');
    });

    it('stages Delete and a paste as one step each, and undo and redo walk the staged steps', async () => {
      const { grid, data } = await mountItems(10, { editMode: 'request' });
      grid.focusCell(0, 'name');
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'qty' }];
      await grid.whenIdle();
      const detail = grid.paste('a\t1\nb\t2');
      await grid.whenIdle();
      expect(detail?.applied).to.equal(4);
      expect(grid.pendingCount).to.equal(4);
      expect(data[0].name).to.equal('Name 0');
      expect(cell(grid, 1, 3)?.textContent).to.equal('2');
      grid.ranges = [{ startRow: 3, endRow: 4, startColumn: 'name', endColumn: 'name' }];
      grid.focusCell(3, 'name');
      await grid.whenIdle();
      press(grid, 'Delete');
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(6);
      expect(cell(grid, 3, 2)?.textContent).to.equal('');
      expect(data[3].name).to.equal('Name 3');
      // Undo: the Delete, then the paste. Redo brings the paste back.
      expect(press(grid, 'z', { ctrlKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(4);
      expect(cell(grid, 3, 2)?.textContent).to.equal('Name 3');
      expect(grid.undo()).to.equal(true);
      expect(grid.pendingCount).to.equal(0);
      expect(grid.undo()).to.equal(false);
      expect(grid.redo()).to.equal(true);
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(4);
      expect(cell(grid, 0, 2)?.textContent).to.equal('a');
      expect(data[0].name).to.equal('Name 0');
    });

    it('stages a fill as one step', async () => {
      const { grid, data } = await mountItems(20, { fillHandle: true });
      const fills: AeGridFillEventDetail[] = [];
      grid.addEventListener('ae-grid-fill', (event) =>
        fills.push((event as CustomEvent<AeGridFillEventDetail>).detail),
      );
      grid.focusCell(2, 'name');
      grid.ranges = [{ startRow: 2, endRow: 6, startColumn: 'name', endColumn: 'name' }];
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(fills[0].applied).to.equal(4);
      expect(grid.pendingCount).to.equal(4);
      expect(data[4].name).to.equal('Name 4');
      expect(cell(grid, 4, 2)?.textContent).to.equal('Name 2');
      // A fill reads staged values: fill again from a staged cell.
      await edit(grid, 2, 'name', 'Top');
      grid.focusCell(2, 'name');
      grid.ranges = [{ startRow: 2, endRow: 3, startColumn: 'name', endColumn: 'name' }];
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(cell(grid, 3, 2)?.textContent).to.equal('Top');
      grid.undo();
      grid.undo();
      grid.undo();
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(0);
      expect(grid.undo()).to.equal(false);
    });
  });

  describe('commit and discard', () => {
    it('commits in apply mode with one cancelable event and one undo step', async () => {
      const { grid, data } = await mountItems();
      await edit(grid, 0, 'name', 'A');
      await edit(grid, 1, 'qty', '100');
      await edit(grid, 2, 'city', 'Pune');
      const seen = commits(grid);
      const changes = pendingEvents(grid);
      grid.addEventListener('ae-grid-edits-commit', (event) => event.preventDefault(), {
        once: true,
      });
      expect(grid.commitEdits()).to.deep.equal({ committed: 0, rejected: [], canceled: true });
      expect(grid.pendingCount).to.equal(3);
      expect(data[0].name).to.equal('Name 0');
      const result = grid.commitEdits();
      await grid.whenIdle();
      expect(result).to.deep.equal({ committed: 3, rejected: [], canceled: false });
      expect(seen.length).to.equal(2);
      expect(seen[1].count).to.equal(3);
      expect(seen[1].edits).to.deep.equal([
        { rowId: 'r0', columnId: 'name', oldValue: 'Name 0', value: 'A' },
        { rowId: 'r1', columnId: 'qty', oldValue: 1, value: 100 },
        { rowId: 'r2', columnId: 'city', oldValue: 'Lima', value: 'Pune' },
      ]);
      expect([data[0].name, data[1].qty, data[2].city]).to.deep.equal(['A', 100, 'Pune']);
      expect(grid.pendingCount).to.equal(0);
      expect(pendingCells(grid)).to.deep.equal([]);
      expect(changes).to.deep.equal([{ count: 0, reason: 'commit' }]);
      expect(live().textContent).to.equal('3 cells committed');
      // One undo step for the whole batch (with batch editing off, undo writes).
      grid.editBatch = false;
      expect(grid.undo()).to.equal(true);
      expect([data[0].name, data[1].qty, data[2].city]).to.deep.equal(['Name 0', 1, 'Lima']);
      expect(grid.undo()).to.equal(false);
    });

    it('hands the edits to the page in request mode and lets go of them', async () => {
      const { grid, data } = await mountItems(10, { editMode: 'request' });
      await edit(grid, 0, 'name', 'A');
      await edit(grid, 1, 'qty', '100');
      grid.addEventListener('ae-grid-edits-commit', (event) => {
        const detail = (event as CustomEvent<AeGridEditsCommitEventDetail>).detail;
        grid.applyEdits(
          detail.edits.map(({ rowId, columnId, value }) => ({ rowId, columnId, value })),
        );
      });
      expect(grid.commitEdits()).to.deep.equal({ committed: 2, rejected: [], canceled: false });
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(0);
      expect([data[0].name, data[1].qty]).to.deep.equal(['A', 100]);
      expect(cell(grid, 0, 2)?.textContent).to.equal('A');
      expect(pendingCells(grid)).to.deep.equal([]);
    });

    it('discards: the cells show the data again', async () => {
      const { grid, data } = await mountItems();
      await edit(grid, 0, 'name', 'A');
      await edit(grid, 1, 'qty', '100');
      const changes = pendingEvents(grid);
      expect(grid.discardEdits()).to.equal(2);
      await grid.whenIdle();
      expect(changes).to.deep.equal([{ count: 0, reason: 'discard' }]);
      expect(cell(grid, 0, 2)?.textContent).to.equal('Name 0');
      expect(cell(grid, 1, 3)?.textContent).to.equal('1');
      expect(data[0].name).to.equal('Name 0');
      expect(pendingCells(grid)).to.deep.equal([]);
      expect(grid.undo()).to.equal(false);
      expect(grid.discardEdits()).to.equal(0);
      expect(grid.commitEdits()).to.deep.equal({ committed: 0, rejected: [], canceled: false });
      expect(live().textContent).to.equal('Pending changes discarded: 2 cells');
    });

    it('keeps a cell staged when it became read-only before the commit', async () => {
      const { grid, data } = await mountItems(10, { readOnlyField: 'locked' });
      await edit(grid, 0, 'name', 'A');
      await edit(grid, 1, 'name', 'B');
      data[1].locked = true;
      const result = grid.commitEdits();
      await grid.whenIdle();
      expect(result.committed).to.equal(1);
      expect(result.rejected.length).to.equal(1);
      expect(result.rejected[0].rowId).to.equal('r1');
      expect(result.rejected[0].reason).to.equal('read-only');
      expect(data[0].name).to.equal('A');
      expect(data[1].name).to.equal('Name 1');
      expect(grid.pendingCount).to.equal(1);
      expect(pendingCells(grid)).to.deep.equal(['r1|name']);
    });

    it('commits an open editor first and stops at an invalid one', async () => {
      const { grid, data } = await mountItems(10, {
        columns: itemColumns.map((col) =>
          col.id === 'qty' ? { ...col, editor: { max: 50 } } : col,
        ),
      });
      grid.startEditing(0, 'qty');
      const input = control(grid) as HTMLInputElement;
      input.value = '99';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      expect(grid.commitEdits().canceled).to.equal(true);
      expect(control(grid)).to.not.equal(null);
      input.value = '40';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      expect(grid.commitEdits()).to.deep.equal({ committed: 1, rejected: [], canceled: false });
      expect(data[0].qty).to.equal(40);
    });

    it('discards staged edits, with a warning, when batch editing is turned off', async () => {
      const { grid, data } = await mountItems();
      await edit(grid, 0, 'name', 'A');
      grid.editBatch = false;
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(0);
      expect(cell(grid, 0, 2)?.textContent).to.equal('Name 0');
      await edit(grid, 0, 'name', 'B');
      expect(data[0].name).to.equal('B');
    });
  });

  describe('with other features', () => {
    it('sorts and filters on committed values until the commit', async () => {
      const { grid, data } = await mountItems(10);
      grid.sort = [{ column: 'qty', direction: 'desc' }];
      grid.filters = { qty: { kind: 'number', op: 'gte', value: 5 } };
      await grid.whenIdle();
      expect(grid.getRowIds()).to.deep.equal(['r9', 'r8', 'r7', 'r6', 'r5']);
      // 9 -> 0 would move the row to the end and out of the filter.
      await edit(grid, 0, 'qty', '0');
      expect(grid.getRowIds()).to.deep.equal(['r9', 'r8', 'r7', 'r6', 'r5']);
      expect(cell(grid, 0, 3)?.textContent).to.equal('0');
      grid.commitEdits();
      await grid.whenIdle();
      expect(data[9].qty).to.equal(0);
      expect(grid.getRowIds()).to.deep.equal(['r8', 'r7', 'r6', 'r5']);
    });

    it('shows aggregates of committed values until the commit', async () => {
      const { grid } = await mountItems(6, { group: [{ column: 'city' }], grandTotal: true });
      grid.expandAll();
      await grid.whenIdle();
      const sums = () => {
        const out: Record<string, unknown> = {};
        for (let i = 0; i < grid.rowCount; i++) {
          const info = grid.getRow(i) as {
            kind?: string;
            group?: { text: string; aggregates: Record<string, unknown> };
            aggregates?: Record<string, unknown>;
          };
          if (info.kind === 'group' && info.group) out[info.group.text] = info.group.aggregates.qty;
          if (info.kind === 'total' && info.aggregates) out.total = info.aggregates.qty;
        }
        return out;
      };
      expect(sums()).to.deep.equal({ Lima: 6, Oslo: 9, total: 15 });
      // Row 1 is the first Lima row (r0).
      expect(grid.getRow(1)?.rowId).to.equal('r0');
      await edit(grid, 1, 'qty', '100');
      expect(sums()).to.deep.equal({ Lima: 6, Oslo: 9, total: 15 });
      expect(grid.pendingCount).to.equal(1);
      grid.commitEdits();
      await grid.whenIdle();
      expect(sums()).to.deep.equal({ Lima: 106, Oslo: 9, total: 115 });
    });

    it('copies and exports what the cells show', async () => {
      const { grid } = await mountItems(5);
      await edit(grid, 0, 'name', 'Staged');
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'qty' }];
      await grid.whenIdle();
      const copied = await grid.copy({ html: false });
      expect(copied.text).to.equal('Staged\t0\nName 1\t1');
      const csv = await (await grid.exportCsv({ columns: ['name'], headers: false })).text();
      expect(csv.split(/\r?\n/)[0]).to.equal('Staged');
    });

    it('follows rows by id when data is replaced, and drops edits of rows that are gone', async () => {
      const { grid, data } = await mountItems(10);
      await edit(grid, 1, 'name', 'One');
      await edit(grid, 5, 'name', 'Five');
      const changes = pendingEvents(grid);
      grid.data = [...data.slice(6), ...data.slice(0, 5)].map((row) => ({ ...row }));
      await grid.whenIdle();
      expect(changes).to.deep.equal([{ count: 1, reason: 'data' }]);
      expect(grid.pendingEdits).to.deep.equal([
        { rowId: 'r1', columnId: 'name', oldValue: 'Name 1', value: 'One' },
      ]);
      const index = grid.indexOfRow('r1');
      expect(grid.getCellElement(index, 'name')?.textContent).to.equal('One');
      expect(pendingCells(grid)).to.deep.equal(['r1|name']);
    });

    it('lets applyEdits write while a batch is open', async () => {
      const { grid, data } = await mountItems(10);
      await edit(grid, 1, 'name', 'One');
      expect(
        grid.applyEdits([{ rowId: 'r1', columnId: 'name', value: 'Server' }]).applied,
      ).to.equal(1);
      expect(data[1].name).to.equal('Server');
      expect(grid.pendingEdits).to.deep.equal([
        { rowId: 'r1', columnId: 'name', oldValue: 'Server', value: 'One' },
      ]);
      expect(cell(grid, 1, 2)?.textContent).to.equal('One');
    });

    it('keeps the tone description of a conditional rule next to the pending one', async () => {
      const { grid } = await mountItems(5, {
        columns: itemColumns.map((col) =>
          col.id === 'qty'
            ? { ...col, conditional: [{ when: { op: 'gt', value: 50 }, tone: 'warning' }] }
            : col,
        ),
      });
      await edit(grid, 0, 'qty', '80');
      const el = cell(grid, 0, 3) as HTMLElement;
      // The tone follows the value the cell shows.
      expect(el.getAttribute('data-tone')).to.equal('warning');
      const texts = (el.getAttribute('aria-describedby') as string)
        .split(' ')
        .map((id) => root(grid).getElementById(id)?.textContent);
      expect(texts.sort()).to.deep.equal(['Pending change', 'warning']);
      await expect(grid).to.be.accessible();
    });

    it('survives being removed from the document and inserted again', async () => {
      const { grid, data } = await mountItems(10);
      await edit(grid, 0, 'name', 'A');
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      expect(pendingCells(grid)).to.deep.equal(['r0|name']);
      const changes = pendingEvents(grid);
      const seen = commits(grid);
      await edit(grid, 1, 'name', 'B');
      expect(changes).to.deep.equal([{ count: 2, reason: 'stage' }]);
      expect(pendingCells(grid).sort()).to.deep.equal(['r0|name', 'r1|name']);
      expect(grid.commitEdits().committed).to.equal(2);
      expect(seen.length).to.equal(1);
      expect([data[0].name, data[1].name]).to.deep.equal(['A', 'B']);
    });

    it('ignores hostile values', async () => {
      const { grid } = await mountItems(5, { editBatch: 'yes' });
      expect(grid.editBatch).to.equal(true);
      (grid as unknown as { editBatch: unknown }).editBatch = 0;
      expect(grid.editBatch).to.equal(false);
      expect(grid.commitEdits()).to.deep.equal({ committed: 0, rejected: [], canceled: false });
      expect(grid.discardEdits()).to.equal(0);
    });
  });

  describe('one million rows', () => {
    it('stages a paste far down, keeps the DOM bounded and marks cells as they scroll in', async function () {
      this.timeout(120000);
      const { data, columns } = columnar(1_000_000);
      const grid = await mount(
        {
          columns: columns.map((col) => ({ ...col, editable: true })),
          data,
          editMode: 'apply',
          editBatch: true,
        },
        { width: 700, height: 400 },
      );
      const c1 = data.columns.c1 as Float64Array;
      const before = c1[500_000];
      grid.scrollToRow(500_000);
      grid.focusCell(500_000, 'c1');
      await grid.whenIdle();
      const lines: string[] = [];
      for (let i = 0; i < 2000; i++) lines.push(`${i + 1}\t${-i}`);
      const detail = grid.paste(lines.join('\n'));
      await grid.whenIdle();
      expect(detail?.applied).to.equal(4000);
      expect(grid.pendingCount).to.equal(4000);
      expect(c1[500_000]).to.equal(before);
      expect(grid.getCellElement(500_000, 'c1')?.textContent).to.equal('1');
      expect(grid.getCellElement(500_000, 'c1')?.hasAttribute('data-pending')).to.equal(true);
      await scrollTo(grid, 0);
      expect(root(grid).querySelectorAll('[data-pending]').length).to.be.lessThan(3);
      grid.scrollToRow(501_500);
      await grid.whenIdle();
      expect(grid.getCellElement(501_500, 'c2')?.textContent).to.equal('-1500');
      expect(root(grid).querySelectorAll('[data-pending]').length).to.be.greaterThan(10);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      expect(grid.commitEdits().committed).to.equal(4000);
      await grid.whenIdle();
      expect(c1[501_500]).to.equal(1501);
      expect(root(grid).querySelectorAll('[data-pending]').length).to.equal(0);
    });
  });
});
