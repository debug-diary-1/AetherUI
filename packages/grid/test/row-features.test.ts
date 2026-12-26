import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridRowMoveEventDetail } from '../src/index';
import {
  cells,
  columnar,
  mount,
  people,
  peopleColumns,
  press,
  root,
  row,
  viewport,
} from './helpers';

const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const headerIds = (grid: AeGrid) =>
  cells(root(grid).querySelector('.header-row') as Element).map((el) =>
    el.getAttribute('data-column-id'),
  );
const text = (grid: AeGrid, rowIndex: number, columnId: string) =>
  (grid.getCellElement(rowIndex, columnId) as HTMLElement).firstChild?.nodeValue ?? '';
const handle = (grid: AeGrid, rowIndex: number) =>
  (grid.getCellElement(rowIndex, 'ae-grid:rowdrag') as HTMLElement).querySelector(
    '[part="row-drag-handle"]',
  ) as HTMLElement;

function pointer(target: EventTarget, type: string, x: number, y: number, pointerType = 'mouse') {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1,
      pointerType,
      isPrimary: true,
    }),
  );
}

/** Drag the handle of a row to the middle of the gap above (`before`) another row. */
async function dragRow(grid: AeGrid, from: number, slot: number): Promise<void> {
  const start = handle(grid, from).getBoundingClientRect();
  const x = start.left + start.width / 2;
  pointer(handle(grid, from), 'pointerdown', x, start.top + start.height / 2);
  const first = (grid.getCellElement(0, 'ae-grid:rowdrag') as HTMLElement).getBoundingClientRect();
  const y = first.top + slot * first.height + 2;
  pointer(window, 'pointermove', x, (start.top + y) / 2);
  pointer(window, 'pointermove', x, y);
  pointer(window, 'pointerup', x, y);
  await grid.whenIdle();
}

function moves(grid: AeGrid): AeGridRowMoveEventDetail[] {
  const details: AeGridRowMoveEventDetail[] = [];
  grid.addEventListener('ae-grid-row-move', (event) =>
    details.push((event as CustomEvent<AeGridRowMoveEventDetail>).detail),
  );
  return details;
}

const letters = () => 'abcdefghij'.split('').map((id, n) => ({ id, n }));
const letterColumns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 100 },
  { id: 'n', header: 'N', type: 'number', width: 100 },
];

/** Resolve any CSS color to [r, g, b, a] (0–255, alpha 0–1). */
function rgba(color: string): [number, number, number, number] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

function luminance([r, g, b]: number[]): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('ae-grid row features', () => {
  describe('row numbers', () => {
    it('adds a pinned column with the position of each row in the view', async () => {
      const grid = await mount({ columns: peopleColumns, data: people(100), rowNumbers: true });
      expect(headerIds(grid)[0]).to.equal('ae-grid:rownum');
      const header = grid.getCellElement(-1, 'ae-grid:rownum') as HTMLElement;
      expect(header.textContent).to.equal('#');
      expect(header.getAttribute('aria-label')).to.equal('Row number');
      expect(header.classList.contains('pinned-left')).to.equal(true);
      // No menu, no sort, no resize handle on the grid's own column.
      expect(header.querySelector('[part="header-menu-button"]')).to.equal(null);
      expect(header.hasAttribute('aria-sort')).to.equal(false);
      expect(grid.getAttribute('aria-colcount')).to.equal('7');
      expect([0, 1, 2].map((i) => text(grid, i, 'ae-grid:rownum'))).to.deep.equal(['1', '2', '3']);

      // The number is the position on display, whatever the order.
      grid.sort = [{ column: 'id', direction: 'desc' }];
      await grid.whenIdle();
      expect(text(grid, 0, 'id')).to.equal('p99');
      expect(text(grid, 0, 'ae-grid:rownum')).to.equal('1');
      grid.quickFilter = 'oslo';
      await grid.whenIdle();
      const last = grid.rowCount - 1;
      grid.scrollToRow(last);
      await grid.whenIdle();
      expect(text(grid, last, 'ae-grid:rownum')).to.equal(String(grid.rowCount));

      grid.rowNumbers = false;
      await grid.whenIdle();
      expect(headerIds(grid)[0]).to.equal('id');
      // The attribute works too.
      grid.setAttribute('row-numbers', '');
      await grid.whenIdle();
      expect(grid.rowNumbers).to.equal(true);
      expect(headerIds(grid)[0]).to.equal('ae-grid:rownum');
    });

    it('is not part of the view, of ranges, of copies or of exports unless asked', async () => {
      const grid = await mount({ columns: peopleColumns, data: people(5), rowNumbers: true });
      expect(grid.view.columnOrder).to.deep.equal(peopleColumns.map((col) => col.id));
      grid.focusCell(0, 'ae-grid:rownum');
      press(grid, 'a', { ctrlKey: true });
      expect(grid.ranges).to.deep.equal([
        { startRow: 0, endRow: 4, startColumn: 'id', endColumn: 'city' },
      ]);
      const copied = await grid.copy({ headers: true });
      expect(copied.text.split('\n')[0]).to.equal('ID\tName\tAmount\tJoined\tActive\tCity');
      const csv = (await (await grid.exportCsv()).text()).split('\r\n');
      expect(csv[0]).to.equal('ID,Name,Amount,Joined,Active,City');
      expect(csv[1].startsWith('p0,')).to.equal(true);

      const numbered = (await (await grid.exportCsv({ rowNumbers: true })).text()).split('\r\n');
      expect(numbered[0]).to.equal('#,ID,Name,Amount,Joined,Active,City');
      expect(
        numbered.slice(1, 6).map((line) => line.split(',').slice(0, 2).join(',')),
      ).to.deep.equal(['1,p0', '2,p1', '3,p2', '4,p3', '5,p4']);
      // Asked for without the column being shown, it is written all the same.
      grid.rowNumbers = false;
      await grid.whenIdle();
      const xlsx = await grid.exportXlsx({ rowNumbers: true, compress: false });
      const bytes = new TextDecoder().decode(await xlsx.arrayBuffer());
      expect(bytes.includes('<c r="A2"><v>1</v></c>')).to.equal(true);
      expect(bytes.includes('<c r="A6"><v>5</v></c>')).to.equal(true);
      // A column of the caller cannot take the grid's ids.
      grid.columns = [{ id: 'ae-grid:rownum' }, { id: 'id' }];
      await grid.whenIdle();
      expect(headerIds(grid)).to.deep.equal(['id']);
    });
  });

  describe('row drag', () => {
    it('fires a cancelable event for a handle drag and leaves the data alone by default', async () => {
      const data = letters();
      const grid = await mount({ columns: letterColumns, data, rowId: 'id', rowDrag: true });
      expect(headerIds(grid)[0]).to.equal('ae-grid:rowdrag');
      expect(
        (grid.getCellElement(-1, 'ae-grid:rowdrag') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('Move row');
      const grip = handle(grid, 1);
      expect(grip.getAttribute('role')).to.equal('button');
      expect(grip.getAttribute('aria-label')).to.equal('Move row 2');
      expect(grip.getAttribute('aria-disabled')).to.equal('false');
      const details = moves(grid);

      // Row "b" (1) to the gap above row "e" (4): it ends at index 3, before "e".
      const start = grip.getBoundingClientRect();
      const x = start.left + 5;
      pointer(grip, 'pointerdown', x, start.top + 5);
      pointer(window, 'pointermove', x, start.top + 40);
      const indicator = root(grid).querySelector('[part="row-drop-indicator"]') as HTMLElement;
      expect(indicator.getAttribute('aria-hidden')).to.equal('true');
      const target = (grid.getCellElement(4, 'id') as HTMLElement).getBoundingClientRect();
      pointer(window, 'pointermove', x, target.top + 3);
      expect(indicator.hidden).to.equal(false);
      expect(Math.abs(indicator.getBoundingClientRect().top - target.top)).to.be.lessThan(2.5);
      pointer(window, 'pointerup', x, target.top + 3);
      await grid.whenIdle();
      expect(root(grid).querySelector('[part="row-drop-indicator"]')).to.equal(null);
      expect(details).to.deep.equal([
        { rowId: 'b', fromIndex: 1, toIndex: 3, beforeRowId: 'e', source: 'user' },
      ]);
      // `editMode` is `request`: the application moves the row.
      expect(data.map((item) => item.id).join('')).to.equal('abcdefghij');
      expect(text(grid, 1, 'id')).to.equal('b');
      expect(live()).to.equal('Requested to move row to position 4 of 10');

      // Upwards, to the very top; and a drop where the row already is does nothing.
      await dragRow(grid, 5, 0);
      expect(details[1]).to.deep.equal({
        rowId: 'f',
        fromIndex: 5,
        toIndex: 0,
        beforeRowId: 'a',
        source: 'user',
      });
      await dragRow(grid, 5, 5);
      await dragRow(grid, 5, 6);
      expect(details.length).to.equal(2);
      // To the end: there is no row after it.
      await dragRow(grid, 2, 10);
      expect(details[2]).to.deep.include({ rowId: 'c', toIndex: 9, beforeRowId: null });
    });

    it('moves the row in the data with editMode apply, unless the event is canceled', async () => {
      const data = letters();
      const grid = await mount({
        columns: letterColumns,
        data,
        rowId: 'id',
        rowDrag: true,
        editMode: 'apply',
        selectionMode: 'multiple',
        selectedRowIds: ['b', 'h'],
      });
      await dragRow(grid, 1, 4);
      expect(data.map((item) => item.id).join('')).to.equal('acdbefghij');
      expect([0, 1, 2, 3, 4].map((i) => text(grid, i, 'id')).join('')).to.equal('acdbe');
      // Selection and the active cell stay with their rows.
      expect(grid.selectedRowIds).to.deep.equal(['b', 'h']);
      expect((row(grid, 3) as HTMLElement).getAttribute('aria-selected')).to.equal('true');
      expect((row(grid, 1) as HTMLElement).getAttribute('aria-selected')).to.equal('false');
      expect(grid.activeCell).to.deep.include({ rowIndex: 3, rowId: 'b' });
      expect(live()).to.equal('Row moved to position 4 of 10');

      grid.addEventListener('ae-grid-row-move', (event) => event.preventDefault(), { once: true });
      await dragRow(grid, 0, 5);
      expect(data.map((item) => item.id).join('')).to.equal('acdbefghij');
      // Escape cancels a drag under way.
      const details = moves(grid);
      const start = handle(grid, 0).getBoundingClientRect();
      pointer(handle(grid, 0), 'pointerdown', start.left + 5, start.top + 5);
      pointer(window, 'pointermove', start.left + 5, start.top + 100);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      pointer(window, 'pointerup', start.left + 5, start.top + 100);
      await grid.whenIdle();
      expect(details.length).to.equal(0);
      expect(root(grid).querySelector('[part="row-drop-indicator"]')).to.equal(null);
    });

    it('moves rows from the keyboard and announces it', async () => {
      const data = letters();
      const grid = await mount({
        columns: letterColumns,
        data,
        rowDrag: true,
        editMode: 'apply',
        selectionMode: 'multiple',
      });
      // Without `rowId` a row's id is its index: the event names where the row was.
      const details = moves(grid);
      grid.selectedRowIds = [1];
      grid.focusCell(1, 'n');
      expect(press(grid, 'ArrowDown', { altKey: true })).to.equal(false);
      await grid.whenIdle();
      expect(details).to.deep.equal([
        { rowId: 1, fromIndex: 1, toIndex: 2, beforeRowId: 3, source: 'user' },
      ]);
      expect(data.map((item) => item.id).join('')).to.equal('acbdefghij');
      expect(live()).to.equal('Row moved to position 3 of 10');
      // Focus and the selection went with the row.
      expect(grid.activeCell).to.deep.include({ rowIndex: 2, columnId: 'n' });
      expect(root(grid).activeElement === grid.getCellElement(2, 'n')).to.equal(true);
      expect(grid.selectedRowIds).to.deep.equal([2]);
      press(grid, 'ArrowUp', { altKey: true });
      press(grid, 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(data.map((item) => item.id).join('')).to.equal('bacdefghij');
      press(grid, 'ArrowUp', { altKey: true });
      expect(live()).to.equal('The row is already first');
      expect(details.length).to.equal(3);
      grid.focusCell(9, 'n');
      press(grid, 'ArrowDown', { altKey: true });
      expect(live()).to.equal('The row is already last');

      // Without `rowDrag` the keys are not taken.
      grid.rowDrag = false;
      await grid.whenIdle();
      grid.focusCell(3, 'n');
      expect(press(grid, 'ArrowDown', { altKey: true })).to.equal(true);
      expect(details.length).to.equal(3);
    });

    it('refuses to move rows while sorted, filtered or grouped, and says so', async () => {
      const data = letters();
      const grid = await mount({ columns: letterColumns, data, rowDrag: true, editMode: 'apply' });
      const details = moves(grid);
      for (const change of [
        { sort: [{ column: 'n', direction: 'desc' }] },
        { quickFilter: 'a' },
        { filters: { n: { kind: 'number', op: 'gt', value: 2 } } },
        { group: [{ column: 'id' }] },
      ]) {
        Object.assign(grid, change);
        await grid.whenIdle();
        if (!('group' in change)) {
          expect(handle(grid, 0).getAttribute('aria-disabled')).to.equal('true');
          const box = handle(grid, 0).getBoundingClientRect();
          pointer(handle(grid, 0), 'pointerdown', box.left + 4, box.top + 4);
          expect(live()).to.equal(
            'Rows cannot be moved while the grid is sorted, filtered or grouped',
          );
          pointer(window, 'pointerup', box.left + 4, box.top + 4);
          grid.focusCell(0, 'n');
          expect(press(grid, 'ArrowDown', { altKey: true })).to.equal(false);
        }
        grid.view = {};
        await grid.whenIdle();
      }
      expect(details.length).to.equal(0);
      expect(data.map((item) => item.id).join('')).to.equal('abcdefghij');
      expect(handle(grid, 0).getAttribute('aria-disabled')).to.equal('false');
    });

    it('scrolls while a row is dragged below the visible rows', async () => {
      const grid = await mount({
        columns: letterColumns,
        data: Array.from({ length: 200 }, (_, n) => ({ id: `r${n}`, n })),
        rowDrag: true,
      });
      const details = moves(grid);
      const start = handle(grid, 2).getBoundingClientRect();
      const bottom = viewport(grid).getBoundingClientRect().bottom;
      pointer(handle(grid, 2), 'pointerdown', start.left + 5, start.top + 5);
      pointer(window, 'pointermove', start.left + 5, start.top + 30);
      pointer(window, 'pointermove', start.left + 5, bottom - 4);
      // The rows start to scroll once the pointer has stayed at the edge for a moment.
      for (let i = 0; i < 60 && viewport(grid).scrollTop < 300; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        pointer(window, 'pointermove', start.left + 5, bottom - 4);
      }
      expect(viewport(grid).scrollTop).to.be.at.least(300);
      pointer(window, 'pointerup', start.left + 5, bottom - 4);
      await grid.whenIdle();
      expect(details.length).to.equal(1);
      expect(details[0].fromIndex).to.equal(2);
      expect(details[0].toIndex).to.be.greaterThan(15);
    });
  });

  describe('conditional formatting', () => {
    const conditionalColumns: AeGridColumn[] = [
      { id: 'id', header: 'ID', width: 80 },
      {
        id: 'amount',
        header: 'Amount',
        type: 'number',
        width: 110,
        editable: true,
        conditional: [
          { when: { op: 'blank' }, tone: 'muted' },
          { when: { op: 'gte', value: 30 }, tone: 'positive', bold: true },
          { when: { op: 'gt', value: 0 }, tone: 'info' },
          { when: { op: 'lt', value: 0 }, tone: 'negative' },
        ],
      },
      {
        id: 'city',
        header: 'City',
        width: 110,
        conditional: [
          { when: { op: 'startsWith', value: 'os' }, tone: 'warning' },
          { when: { kind: 'set', values: ['Lima', 'Pune'] }, bold: true },
        ],
      },
      {
        id: 'joined',
        header: 'Joined',
        type: 'date',
        width: 130,
        conditional: [{ when: { op: 'before', value: '2024-04-01' }, tone: 'warning' }],
      },
      {
        id: 'active',
        header: 'Active',
        type: 'boolean',
        width: 90,
        conditional: [{ when: { op: 'equals', value: false }, tone: 'negative' }],
      },
    ];

    it('gives cells the tone of the first rule their value satisfies', async () => {
      const data = people(60);
      const grid = await mount({ columns: conditionalColumns, data, rowId: 'id' });
      const expectTone = (amount: number | null) =>
        amount === null
          ? 'muted'
          : amount >= 30
            ? 'positive'
            : amount > 0
              ? 'info'
              : amount < 0
                ? 'negative'
                : null;
      let seen = 0;
      for (let i = 0; i < 12; i++) {
        const item = data[i];
        const amount = grid.getCellElement(i, 'amount') as HTMLElement;
        const tone = expectTone(item.amount);
        expect(amount.getAttribute('data-tone')).to.equal(tone);
        expect(amount.getAttribute('part')).to.equal(tone ? `cell tone-${tone}` : 'cell');
        expect(amount.hasAttribute('data-bold')).to.equal(tone === 'positive');
        if (tone) seen++;
        const city = grid.getCellElement(i, 'city') as HTMLElement;
        expect(city.getAttribute('data-tone')).to.equal(item.city === 'Oslo' ? 'warning' : null);
        expect(city.hasAttribute('data-bold')).to.equal(
          item.city === 'Lima' || item.city === 'Pune',
        );
        const joined = grid.getCellElement(i, 'joined') as HTMLElement;
        expect(joined.getAttribute('data-tone')).to.equal(
          item.joined !== null && item.joined < '2024-04-01' ? 'warning' : null,
        );
        const active = grid.getCellElement(i, 'active') as HTMLElement;
        expect(active.getAttribute('data-tone')).to.equal(
          item.active === false ? 'negative' : null,
        );
      }
      expect(seen).to.be.greaterThan(5);
      // The tone is also said, not only shown: the cell is described by its name.
      const toned = root(grid).querySelector('[data-tone="negative"]') as HTMLElement;
      const description = root(grid).getElementById(
        toned.getAttribute('aria-describedby') as string,
      ) as HTMLElement;
      expect(description.textContent).to.equal('negative');
      // And marked with a sign in front of the value, which does not depend on color.
      expect(getComputedStyle(toned, '::before').content).to.equal('"▼"');
      await expect(grid).to.be.accessible();
    });

    it('follows edits and does not leak onto recycled cells', async () => {
      const data = people(300);
      const grid = await mount({
        columns: conditionalColumns,
        data,
        rowId: 'id',
        editMode: 'apply',
      });
      const cell = () => grid.getCellElement(0, 'amount') as HTMLElement;
      grid.applyEdits([{ rowId: 'p0', columnId: 'amount', value: 99 }]);
      await grid.whenIdle();
      expect(cell().getAttribute('data-tone')).to.equal('positive');
      grid.applyEdits([{ rowId: 'p0', columnId: 'amount', value: 0 }]);
      await grid.whenIdle();
      expect(cell().hasAttribute('data-tone')).to.equal(false);
      expect(cell().hasAttribute('aria-describedby')).to.equal(false);
      expect(cell().getAttribute('part')).to.equal('cell');

      // Every rendered cell agrees with its row after scrolling through recycled elements.
      for (const top of [1500, 4000, 800, 9000]) {
        viewport(grid).scrollTop = top;
        viewport(grid).dispatchEvent(new Event('scroll'));
        await grid.whenIdle();
        for (const el of root(grid).querySelectorAll<HTMLElement>(
          '[part="body"] [data-column-id="city"]',
        )) {
          expect(el.getAttribute('data-tone')).to.equal(
            el.textContent === 'Oslo' ? 'warning' : null,
          );
        }
        for (const el of root(grid).querySelectorAll<HTMLElement>(
          '[part="body"] [data-column-id="id"]',
        )) {
          expect(el.hasAttribute('data-tone')).to.equal(false);
        }
      }
      // Rules taken away take their marks with them.
      grid.columns = conditionalColumns.map((col) => ({ ...col, conditional: undefined }));
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('[data-tone],[data-bold]').length).to.equal(0);
    });

    it('ignores rules it cannot understand', async () => {
      const many = Array.from({ length: 50 }, (_, i) => ({
        when: { op: 'equals', value: i },
        tone: 'info',
      }));
      const grid = await mount({
        columns: [
          { id: 'a', type: 'number', conditional: 'red' },
          { id: 'b', type: 'number', conditional: [null, 5, 'x', {}, { tone: 'positive' }] },
          {
            id: 'c',
            type: 'number',
            conditional: [
              { when: { op: 'gt', value: 0 }, tone: 'purple' },
              { when: { op: 'explode', value: 0 }, tone: 'info' },
              { when: { op: 'gt', value: 'abc' }, tone: 'info' },
              { when: { op: 'gt', value: 0 }, bold: 'very' },
              {
                when: { kind: 'text', op: 'contains', value: { toString: () => 'x' } },
                tone: 'info',
              },
            ],
          },
          { id: 'd', type: 'number', conditional: many },
        ] as unknown as AeGridColumn[],
        data: [
          { a: 1, b: 1, c: 1, d: 19 },
          { a: 2, b: 2, c: 2, d: 20 },
        ],
      });
      expect(grid.rowCount).to.equal(2);
      for (const id of ['a', 'b', 'c']) {
        expect((grid.getCellElement(0, id) as HTMLElement).hasAttribute('data-tone')).to.equal(
          false,
        );
      }
      // Only the first 20 rules are used.
      expect((grid.getCellElement(0, 'd') as HTMLElement).getAttribute('data-tone')).to.equal(
        'info',
      );
      expect((grid.getCellElement(1, 'd') as HTMLElement).hasAttribute('data-tone')).to.equal(
        false,
      );
    });

    for (const scheme of ['light', 'dark']) {
      it(`keeps text contrast on every tone in a ${scheme} scheme`, async () => {
        const tones = ['positive', 'negative', 'warning', 'info', 'muted'];
        const grid = await mount({
          columns: [
            {
              id: 'pin',
              width: 80,
              pin: 'left',
              conditional: [{ when: { op: 'notBlank' }, tone: 'negative' }],
            },
            ...tones.map((tone, i) => ({
              id: tone,
              width: 100,
              type: 'number' as const,
              conditional: [{ when: { op: 'equals' as const, value: i }, tone: tone as 'info' }],
            })),
          ],
          data: [{ pin: 'x', positive: 0, negative: 1, warning: 2, info: 3, muted: 4 }],
        });
        grid.style.colorScheme = scheme;
        await grid.whenIdle();
        for (const tone of ['pin', ...tones]) {
          const el = grid.getCellElement(0, tone) as HTMLElement;
          const style = getComputedStyle(el);
          const under = rgba(getComputedStyle(el.parentElement as HTMLElement).backgroundColor);
          expect(under[3]).to.equal(1);
          // The tint is an inset shadow over the row's background.
          const shadow = style.boxShadow;
          const tint =
            shadow === 'none' ? [0, 0, 0, 0] : rgba(shadow.slice(0, shadow.indexOf(' 0px')));
          const background = [0, 1, 2].map((i) => tint[i] * tint[3] + under[i] * (1 - tint[3]));
          const ratio = contrast(rgba(style.color), background);
          expect(ratio, `${tone} in ${scheme}`).to.be.at.least(4.5);
          const mark = rgba(getComputedStyle(el, '::before').color);
          if (tone !== 'muted') expect(contrast(mark, background)).to.be.at.least(3);
          if (tone === 'pin') expect(style.position).to.equal('sticky');
        }
        expect(
          scheme === 'dark' ? luminance(rgba(getComputedStyle(grid).backgroundColor)) < 0.2 : true,
        ).to.equal(true);
      });
    }
  });

  describe('tooltip', () => {
    const tipColumns: AeGridColumn[] = [
      { id: 'short', header: 'Short', width: 200, tooltip: true },
      { id: 'long', header: 'Long', width: 90, tooltip: true },
      { id: 'plain', header: 'Plain', width: 90 },
    ];
    const tipData = Array.from({ length: 30 }, (_, i) => ({
      short: `s${i}`,
      long: `A sentence that is much longer than its cell, row ${i}`,
      plain: `Another sentence that does not fit either, row ${i}`,
    }));
    const tooltip = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[role="tooltip"]');

    it('shows the full text of a truncated cell on keyboard focus, and Escape dismisses it', async () => {
      const grid = await mount({ columns: tipColumns, data: tipData });
      grid.focusCell(1, 'long');
      expect(tooltip(grid)).to.equal(null);
      await wait(650);
      const tip = tooltip(grid) as HTMLElement;
      expect(tip.textContent).to.equal(tipData[1].long);
      expect(tip.getAttribute('part')).to.equal('tooltip');
      const cell = grid.getCellElement(1, 'long') as HTMLElement;
      expect(cell.getAttribute('aria-describedby')).to.equal(tip.id);
      expect(cell.contains(tip)).to.equal(true);
      // Drawn outside the cell, next to it, and inside the window.
      const box = tip.getBoundingClientRect();
      const at = cell.getBoundingClientRect();
      expect(box.width).to.be.greaterThan(at.width);
      expect(box.top).to.be.at.least(at.bottom);
      expect(box.right).to.be.at.most(window.innerWidth);
      await expect(grid).to.be.accessible();

      // Escape closes the tooltip only: a range stays until the next Escape.
      grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'long', endColumn: 'long' }];
      expect(press(grid, 'Escape')).to.equal(false);
      expect(tooltip(grid)).to.equal(null);
      expect(cell.hasAttribute('aria-describedby')).to.equal(false);
      expect(grid.ranges.length).to.equal(1);
      press(grid, 'Escape');
      expect(grid.ranges.length).to.equal(0);
    });

    it('stays away where the text fits, where the column has none, and after moving on', async () => {
      const grid = await mount({ columns: tipColumns, data: tipData });
      grid.focusCell(0, 'short');
      await wait(650);
      expect(tooltip(grid)).to.equal(null);
      grid.focusCell(0, 'plain');
      await wait(650);
      expect(tooltip(grid)).to.equal(null);
      // Moving on before the delay shows nothing for the cell left behind.
      grid.focusCell(2, 'long');
      await wait(200);
      press(grid, 'ArrowDown');
      await wait(650);
      expect((tooltip(grid) as HTMLElement).textContent).to.equal(tipData[3].long);
      press(grid, 'ArrowDown');
      expect(tooltip(grid)).to.equal(null);
      await wait(650);
      expect((tooltip(grid) as HTMLElement).textContent).to.equal(tipData[4].long);
      // Scrolling takes it away, and so does leaving the grid.
      viewport(grid).scrollTop = 200;
      viewport(grid).dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      expect(tooltip(grid)).to.equal(null);
      expect(root(grid).querySelectorAll('[aria-describedby]').length).to.equal(0);
    });

    it('shows on hover and stays while the pointer is on the tooltip', async () => {
      const grid = await mount({ columns: tipColumns, data: tipData });
      const cell = grid.getCellElement(2, 'long') as HTMLElement;
      const over = (target: Element, related: Element | null, type: string) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            pointerType: 'mouse',
            relatedTarget: related,
          }),
        );
      over(cell, null, 'pointerover');
      await wait(650);
      const tip = tooltip(grid) as HTMLElement;
      expect(tip.textContent).to.equal(tipData[2].long);
      // From the cell onto the tooltip: still inside the cell.
      over(cell, tip, 'pointerout');
      expect(tooltip(grid) === tip).to.equal(true);
      over(tip, grid.getCellElement(3, 'short'), 'pointerout');
      expect(tooltip(grid)).to.equal(null);
      // A finger does not hover.
      cell.dispatchEvent(
        new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'touch' }),
      );
      await wait(650);
      expect(tooltip(grid)).to.equal(null);
    });
  });

  describe('with other features', () => {
    it('is accessible with every row column on, also under column groups and row groups', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data: people(80),
        rowId: 'id',
        rowNumbers: true,
        rowDrag: true,
        selectionMode: 'multiple',
        checkboxSelection: true,
        columnGroups: [{ id: 'g', header: 'Person', children: ['id', 'name'] }],
      });
      expect(headerIds(grid).slice(0, 4)).to.deep.equal([
        'ae-grid:rowdrag',
        'ae-grid:rownum',
        'ae-grid:select',
        'id',
      ]);
      // The group starts at the fourth column.
      const group = root(grid).querySelector('[part="header-group-cell"]') as HTMLElement;
      expect(group.getAttribute('aria-colindex')).to.equal('4');
      await expect(grid).to.be.accessible();
      // A click on a row number selects the row like a click on any cell of it would not here
      // (checkbox selection), and makes the cell active.
      grid.focusCell(2, 'ae-grid:rownum');
      expect(grid.activeCell).to.deep.include({ rowIndex: 2, columnId: 'ae-grid:rownum' });
      press(grid, ' ');
      expect(grid.selectedRowIds).to.deep.equal(['p2']);

      grid.group = [{ column: 'city' }];
      await grid.whenIdle();
      grid.expandAll();
      await grid.whenIdle();
      // The active row went with its group; look at the top.
      grid.scrollToRow(0);
      await grid.whenIdle();
      expect(grid.getRowKind(0)).to.equal('group');
      // Group rows span the row; data rows keep their number on display.
      expect(text(grid, 1, 'ae-grid:rownum')).to.equal('2');
      expect(handle(grid, 1).getAttribute('aria-disabled')).to.equal('true');
      await expect(grid).to.be.accessible();
    });

    it('moves a row in columnar data of one million rows and keeps everything bounded', async function () {
      this.timeout(60000);
      const { columns, data } = columnar(1_000_000, 4);
      const grid = await mount({
        columns: columns.map((col, i) =>
          i === 1
            ? {
                ...col,
                conditional: [{ when: { op: 'lt' as const, value: 50000 }, tone: 'info' as const }],
              }
            : col,
        ),
        data,
        locale: 'en-US',
        rowNumbers: true,
        rowDrag: true,
        editMode: 'apply',
        selectionMode: 'multiple',
      });
      const c0 = data.columns.c0 as Float64Array;
      const c1 = data.columns.c1 as Float64Array;
      const reference = [c1[999_998], c1[999_999]];
      grid.scrollToRow(999_999);
      await grid.whenIdle();
      // Written like the other numbers of the grid, in its locale.
      expect(text(grid, 999_999, 'ae-grid:rownum')).to.equal('1,000,000');
      // The number column is wide enough for seven digits and their separators.
      const number = grid.getCellElement(999_999, 'ae-grid:rownum') as HTMLElement;
      expect(number.scrollWidth).to.be.at.most(number.clientWidth);
      expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
      for (const el of root(grid).querySelectorAll<HTMLElement>(
        '[part="body"] [data-column-id="c1"]',
      )) {
        const value = Number((el.firstChild as Text).data.replace(/,/g, ''));
        expect(el.getAttribute('data-tone')).to.equal(value < 50000 ? 'info' : null);
      }

      grid.selectedRowIds = [999_999];
      grid.focusCell(999_999, 'c0');
      const details = moves(grid);
      press(grid, 'ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(details).to.deep.equal([
        {
          rowId: 999_999,
          fromIndex: 999_999,
          toIndex: 999_998,
          beforeRowId: 999_998,
          source: 'user',
        },
      ]);
      expect([c0[999_998], c0[999_999]]).to.deep.equal([999_999, 999_998]);
      expect([c1[999_998], c1[999_999]]).to.deep.equal([reference[1], reference[0]]);
      expect(text(grid, 999_998, 'c0').replace(/,/g, '')).to.equal('999999');
      expect(grid.activeCell?.rowIndex).to.equal(999_998);
      expect(grid.selectedRowIds).to.deep.equal([999_998]);
      expect(grid.rowCount).to.equal(1_000_000);
    });
  });
});
