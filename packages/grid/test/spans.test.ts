import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { focused, mount, press, root, row, scrollTo, viewport } from './helpers';

interface Trade {
  id: string;
  region: string;
  country: string;
  city: string | null;
  qty: number;
  kind: string;
  wide: number;
}

/** Regions of 12 rows, countries of 4, cities of 2: a reference can say every merged cell. */
function trades(count: number): Trade[] {
  const out: Trade[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `t${i}`,
      region: `Region ${Math.floor(i / 12)}`,
      country: `Country ${Math.floor(i / 4) % 3}`,
      city: i % 10 === 9 ? null : `City ${Math.floor(i / 2)}`,
      qty: i,
      kind: i % 6 === 5 ? 'section' : 'row',
      wide: i % 6 === 5 ? 3 : 1,
    });
  }
  return out;
}

const columns = (extra: Partial<Record<string, Partial<AeGridColumn>>> = {}): AeGridColumn[] =>
  [
    { id: 'region', header: 'Region', width: 120, rowSpan: true },
    { id: 'country', header: 'Country', width: 120, rowSpan: { within: ['region'] } },
    { id: 'city', header: 'City', width: 120, rowSpan: true },
    { id: 'id', header: 'ID', width: 90 },
    { id: 'qty', header: 'Qty', type: 'number' as const, width: 90 },
    { id: 'kind', header: 'Kind', width: 90 },
  ].map((column) => ({ ...column, ...extra[column.id] }));

const shown = (el: Element | null) => !!el && getComputedStyle(el).display !== 'none';

/** The element at a position itself (not the cell that covers it). */
function own(grid: AeGrid, rowIndex: number, columnId: string): HTMLElement | null {
  return row(grid, rowIndex)?.querySelector<HTMLElement>(`[data-column-id="${columnId}"]`) ?? null;
}

/** Rows a column's cell at `index` should cover, from the data: [first, last]. */
function expected(data: Trade[], index: number, key: (trade: Trade) => unknown): [number, number] {
  const value = key(data[index]);
  if (value === null) return [index, index];
  let top = index;
  while (top > 0 && key(data[top - 1]) === value) top--;
  let bottom = index;
  while (bottom < data.length - 1 && key(data[bottom + 1]) === value) bottom++;
  return [top, bottom];
}

describe('<ae-grid> cell spanning: rows', () => {
  it('merges consecutive equal values into the cell of their first row', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    // Region 0 covers rows 0..11.
    const anchor = own(grid, 0, 'region') as HTMLElement;
    expect(anchor.getAttribute('aria-rowspan')).to.equal('12');
    expect(anchor.textContent).to.equal('Region 0');
    expect(shown(anchor)).to.equal(true);
    for (let r = 1; r < 8; r++) expect(shown(own(grid, r, 'region')), `row ${r}`).to.equal(false);
    // The cell is as tall as its rows that are in view.
    const top =
      (anchor.getBoundingClientRect().top - viewport(grid).getBoundingClientRect().top) | 0;
    expect(top).to.equal(36);
    expect(anchor.getBoundingClientRect().height).to.be.greaterThan(32 * 9);
    // Every position answers with the cell that covers it.
    for (const index of [0, 1, 5, 11, 12, 13, 30, 59]) {
      for (const id of ['region', 'country', 'city'] as const) {
        const [first, last] =
          id === 'country'
            ? expected(data, index, (t) => `${t.region}/${t.country}`)
            : expected(data, index, (t) => t[id]);
        expect(grid.getCellSpan(index, id), `${id} ${index}`).to.deep.equal({
          rowIndex: first,
          columnId: id,
          rowSpan: last - first + 1,
          columnSpan: 1,
        });
      }
    }
    // Empty cells never merge; other columns are untouched.
    expect(grid.getCellSpan(9, 'city')).to.deep.equal({
      rowIndex: 9,
      columnId: 'city',
      rowSpan: 1,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(3, 'qty')?.rowSpan).to.equal(1);
    expect(own(grid, 3, 'qty')?.hasAttribute('aria-rowspan')).to.equal(false);
    await expect(grid).to.be.accessible();
  });

  it('draws a merged cell whose first row is far above the window', async () => {
    const data = trades(4000).map((trade, i) => ({ ...trade, region: `R${Math.floor(i / 1000)}` }));
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    await scrollTo(grid, 1500 * 32);
    const cell = grid.getCellElement(1500, 'region') as HTMLElement;
    expect(cell.textContent).to.equal('R1');
    expect(cell.getAttribute('aria-rowspan')).to.equal('1000');
    expect(cell.closest('[role="row"]')?.getAttribute('aria-rowindex')).to.equal('1002');
    const box = cell.getBoundingClientRect();
    const body = (root(grid).querySelector('[part="body"]') as HTMLElement).getBoundingClientRect();
    const view = viewport(grid).getBoundingClientRect();
    // It covers the whole visible height of its column.
    expect(box.top).to.be.at.most(view.top + 36);
    expect(box.bottom).to.be.at.least(view.bottom - 1);
    expect(box.left).to.equal(body.left);
    // The text is held at the top of what is in view.
    const range = document.createRange();
    range.selectNodeContents(cell);
    const text = range.getBoundingClientRect();
    expect(text.top).to.be.at.least(view.top + 36);
    expect(text.bottom).to.be.at.most(view.top + 36 + 34);
    // The DOM stays bounded.
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
  });

  it('steps over a merged cell with the arrow keys and keeps the row of the walk', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    grid.focusCell(5, 'id');
    expect(grid.activeCell?.rowIndex).to.equal(5);
    press(grid, 'ArrowLeft'); // city: rows 4..5
    expect(grid.activeCell).to.include({ rowIndex: 4, columnId: 'city' });
    expect(focused(grid)).to.deep.equal([6, 3]);
    press(grid, 'ArrowLeft'); // country: rows 4..7
    expect(grid.activeCell).to.include({ rowIndex: 4, columnId: 'country' });
    press(grid, 'ArrowLeft'); // region: rows 0..11
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.include({ rowIndex: 12, columnId: 'region' });
    press(grid, 'ArrowUp');
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
    // Back along the row the walk came on: row 5, not row 0.
    grid.focusCell(5, 'id');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowLeft');
    press(grid, 'ArrowRight');
    press(grid, 'ArrowRight');
    press(grid, 'ArrowRight');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
  });
});

/** Collect console warnings while `run` runs. */
async function warnings(run: () => Promise<unknown>): Promise<string[]> {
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

const span = (grid: AeGrid, rowIndex: number, columnId: string) => {
  const cell = grid.getCellSpan(rowIndex, columnId);
  return cell ? [cell.rowIndex, cell.columnId, cell.rowSpan, cell.columnSpan] : null;
};

describe('<ae-grid> cell spanning: the rules', () => {
  it('merges by another field, inside outer columns, and blanks when asked', async () => {
    const data = [
      { id: 'a', team: 'Red', lead: 'Ann', code: 1, note: null },
      { id: 'b', team: 'Red', lead: 'Ann', code: 1, note: null },
      { id: 'c', team: 'Red', lead: 'Bob', code: 2, note: null },
      { id: 'd', team: 'Blue', lead: 'Bob', code: 2, note: '' },
      { id: 'e', team: 'Blue', lead: 'Bob', code: 2, note: 'x' },
      { id: 'f', team: 'Blue', lead: 'Bob', code: 3, note: 'x' },
    ];
    const grid = await mount({
      columns: [
        { id: 'team', header: 'Team', rowSpan: true },
        // Leads merge only inside a team: Bob of Red and Bob of Blue are two cells.
        { id: 'lead', header: 'Lead', rowSpan: { within: ['team'] } },
        // The label merges while the code is the same, whatever the label says.
        { id: 'id', header: 'ID', rowSpan: { by: 'code' } },
        { id: 'note', header: 'Note', rowSpan: { blanks: true } },
        { id: 'plain', field: 'note', header: 'Plain', rowSpan: true },
      ],
      data,
      rowId: 'id',
    });
    expect(span(grid, 1, 'team')).to.deep.equal([0, 'team', 3, 1]);
    expect(span(grid, 4, 'team')).to.deep.equal([3, 'team', 3, 1]);
    expect(span(grid, 1, 'lead')).to.deep.equal([0, 'lead', 2, 1]);
    expect(span(grid, 2, 'lead')).to.deep.equal([2, 'lead', 1, 1]);
    expect(span(grid, 5, 'lead')).to.deep.equal([3, 'lead', 3, 1]);
    expect(span(grid, 1, 'id')).to.deep.equal([0, 'id', 2, 1]);
    expect(span(grid, 4, 'id')).to.deep.equal([2, 'id', 3, 1]);
    expect(grid.getCellElement(4, 'id')?.textContent).to.equal('c');
    // Empty cells (null and '') merge only with `blanks`.
    expect(span(grid, 2, 'note')).to.deep.equal([0, 'note', 4, 1]);
    expect(span(grid, 2, 'plain')).to.deep.equal([2, 'plain', 1, 1]);
    expect(span(grid, 5, 'plain')).to.deep.equal([4, 'plain', 2, 1]);
    // Outside the grid there is no cell.
    expect(grid.getCellSpan(-1, 'team')).to.equal(null);
    expect(grid.getCellSpan(6, 'team')).to.equal(null);
    expect(grid.getCellSpan(0, 'nope')).to.equal(null);
    expect(grid.getCellSpan(0.5, 'team')).to.equal(null);
  });

  it('spans columns by a number, a field or rules, and never out of its pinned region', async () => {
    const data = [
      { id: 'a', kind: 'row', n: 1, a: 'a0', b: 'b0', c: 'c0', d: 'd0' },
      { id: 'b', kind: 'section', n: 3, a: 'Section', b: 'b1', c: 'c1', d: 'd1' },
      { id: 'c', kind: 'note', n: 99, a: 'Note', b: 'b2', c: 'c2', d: 'd2' },
      { id: 'd', kind: 'row', n: 0, a: 'a3', b: 'b3', c: 'c3', d: 'd3' },
    ];
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 80, pin: 'left', colSpan: 2 },
        {
          id: 'a',
          header: 'A',
          width: 100,
          colSpan: {
            rules: [
              { when: { kind: 'text', op: 'equals', value: 'section' }, field: 'kind', span: 3 },
              { when: { kind: 'text', op: 'equals', value: 'Note' }, span: 2 },
            ],
          },
        },
        { id: 'b', header: 'B', width: 100, colSpan: { field: 'n' } },
        { id: 'c', header: 'C', width: 100 },
        { id: 'd', header: 'D', width: 100 },
      ],
      data,
      rowId: 'id',
    });
    // The pinned column asks for two columns and is alone in its region: it stays one wide.
    expect(span(grid, 0, 'id')).to.deep.equal([0, 'id', 1, 1]);
    expect(span(grid, 0, 'a')).to.deep.equal([0, 'a', 1, 1]);
    // A rule on another field: the section row is one cell over A, B and C.
    expect(span(grid, 1, 'c')).to.deep.equal([1, 'a', 1, 3]);
    const section = grid.getCellElement(1, 'b') as HTMLElement;
    expect(section.getAttribute('data-column-id')).to.equal('a');
    expect(section.getAttribute('aria-colspan')).to.equal('3');
    expect(section.textContent).to.equal('Section');
    expect(section.getBoundingClientRect().width).to.equal(300);
    expect(shown(own(grid, 1, 'b'))).to.equal(false);
    expect(shown(own(grid, 1, 'c'))).to.equal(false);
    expect(shown(own(grid, 1, 'd'))).to.equal(true);
    // The first rule that matches wins; a covered column does not span itself.
    expect(span(grid, 2, 'b')).to.deep.equal([2, 'a', 1, 2]);
    // `field`: the number of columns, cut at the last column.
    expect(span(grid, 2, 'd')).to.deep.equal([2, 'd', 1, 1]);
    expect(span(grid, 3, 'b')).to.deep.equal([3, 'b', 1, 1]);
    grid.data = [{ id: 'z', kind: 'row', n: 99, a: 'a', b: 'wide', c: 'c', d: 'd' }];
    await grid.whenIdle();
    expect(span(grid, 0, 'd')).to.deep.equal([0, 'b', 1, 3]);
    expect(grid.getCellElement(0, 'd')?.getAttribute('aria-colspan')).to.equal('3');
    await expect(grid).to.be.accessible();
  });

  it('ignores hostile span descriptions, with a warning each', async () => {
    const data = trades(8);
    const seen = await warnings(async () => {
      const grid = await mount({
        columns: [
          { id: 'region', rowSpan: 'yes' },
          { id: 'country', rowSpan: { by: 7, within: 'region', blanks: 'x' } },
          { id: 'city', rowSpan: { within: Array.from({ length: 50 }, (_, i) => `f${i}`) } },
          { id: 'id', colSpan: -4 },
          { id: 'qty', type: 'number', colSpan: { field: 9, rules: 'all' } },
          {
            id: 'kind',
            colSpan: { rules: [null, { when: { kind: 'nope' }, span: 2 }, { span: 2 }] },
          },
          { id: 'wide', colSpan: 1e12 },
        ] as never,
        data,
        rowId: 'id',
      });
      // Nothing spans that was described wrongly; the grid renders.
      expect(span(grid, 1, 'region')).to.deep.equal([1, 'region', 1, 1]);
      expect(span(grid, 0, 'id')).to.deep.equal([0, 'id', 1, 1]);
      expect(span(grid, 0, 'kind')).to.deep.equal([0, 'kind', 1, 1]);
      expect(grid.rowCount).to.equal(8);
      expect(root(grid).querySelectorAll('[data-span]').length).to.equal(
        // `within` is cut to its limit and still works (unknown fields are equal everywhere).
        root(grid).querySelectorAll('[data-column-id="city"][data-span]').length +
          root(grid).querySelectorAll('[data-column-id="country"][data-span]').length,
      );
    });
    expect(seen.length).to.be.at.least(7);
    expect(seen.every((line) => line.startsWith('[ae-grid]'))).to.equal(true);
  });
});

describe('<ae-grid> cell spanning: windowing', () => {
  it('keeps the first column of a wide cell when it is scrolled out of the column window', async () => {
    const cols: AeGridColumn[] = [];
    for (let c = 0; c < 60; c++) {
      cols.push({ id: `c${c}`, header: `C${c}`, width: 100, ...(c === 2 ? { colSpan: 30 } : {}) });
    }
    const data = Array.from({ length: 50 }, (_, r) =>
      Object.fromEntries(cols.map((col, c) => [col.id, `r${r}c${c}`])),
    );
    const grid = await mount({ columns: cols, data });
    await scrollTo(grid, 0, 1500);
    // Column 2 is far before the window, and it is the cell on display over columns 2..31.
    const cell = grid.getCellElement(3, 'c20') as HTMLElement;
    expect(cell.getAttribute('data-column-id')).to.equal('c2');
    expect(cell.getAttribute('aria-colspan')).to.equal('30');
    expect(cell.getAttribute('aria-colindex')).to.equal('3');
    const box = cell.getBoundingClientRect();
    const view = viewport(grid).getBoundingClientRect();
    expect(box.left).to.be.lessThan(view.left);
    expect(box.right).to.be.greaterThan(view.right);
    expect(shown(own(grid, 3, 'c20'))).to.equal(false);
    // The columns stay windowed.
    expect((row(grid, 3) as HTMLElement).children.length).to.be.lessThan(30);
    await scrollTo(grid, 0, 3600);
    expect(grid.getCellElement(3, 'c40')?.getAttribute('data-column-id')).to.equal('c40');
    expect(shown(own(grid, 3, 'c40'))).to.equal(true);
    expect(root(grid).querySelectorAll('[data-span]').length).to.equal(0);
  });

  it('stays correct while scrolling through merged cells of every length', async () => {
    // Runs of 1 to 300 rows; the reference is the data.
    const data: Array<{ id: number; run: string }> = [];
    for (let length = 1, run = 0; data.length < 6000; length = (length * 7) % 301 || 1, run++) {
      for (let i = 0; i < length; i++) data.push({ id: data.length, run: `run ${run}` });
    }
    const grid = await mount({
      columns: [
        { id: 'run', header: 'Run', width: 120, rowSpan: true },
        { id: 'id', header: 'ID', type: 'number', width: 90 },
      ],
      data,
    });
    const view = viewport(grid);
    const box = view.getBoundingClientRect();
    const bodyTop = box.top + 36;
    for (const top of [0, 310, 9000, 9040, 64000, 150000, 191000, 64010, 5]) {
      await scrollTo(grid, top);
      const first = Math.floor(view.scrollTop / 32);
      const last = Math.min(
        data.length - 1,
        Math.floor((view.scrollTop + view.clientHeight - 36 - 1) / 32),
      );
      for (const index of [first, first + 3, last]) {
        const cell = grid.getCellElement(index, 'run') as HTMLElement;
        expect(cell.textContent, `text at ${index}, top ${top}`).to.equal(data[index].run);
        const rect = cell.getBoundingClientRect();
        const own = (row(grid, index) as HTMLElement).getBoundingClientRect();
        // The one visible cell of the column covers the row.
        expect(rect.top, `covers row ${index} from above`).to.be.at.most(own.top + 0.5);
        expect(rect.bottom, `covers row ${index} to below`).to.be.at.least(own.bottom - 1.5);
        expect(shown(cell)).to.equal(true);
      }
      // Exactly one visible cell of the merged column per run in view, and no leftovers.
      const visible = [
        ...root(grid).querySelectorAll<HTMLElement>('[data-column-id="run"]'),
      ].filter(
        (el) =>
          shown(el) &&
          el.getBoundingClientRect().bottom > bodyTop + 0.5 &&
          el.getBoundingClientRect().top < box.top + view.clientHeight - 0.5,
      );
      const runs = new Set<string>();
      for (let i = first; i <= last; i++) runs.add(data[i].run);
      expect(visible.map((el) => el.textContent).sort(), `cells at ${top}`).to.deep.equal(
        [...runs].sort(),
      );
    }
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.lessThan(40);
  });

  it('cuts a merged cell where pinned columns are, in both directions of text', async () => {
    const data = trades(40);
    for (const dir of ['ltr', 'rtl']) {
      const grid = await mount(
        {
          columns: columns({ id: { pin: 'left' }, kind: { pin: 'right' } }).concat([
            { id: 'x', field: 'qty', header: 'X', width: 600 },
          ]),
          data,
          rowId: 'id',
          dir,
        },
        { width: 500, height: 400 },
      );
      await scrollTo(grid, 0, dir === 'rtl' ? -60 : 60);
      const merged = grid.getCellElement(1, 'region') as HTMLElement;
      const pinned = (grid.getCellElement(1, 'id') as HTMLElement).getBoundingClientRect();
      const box = merged.getBoundingClientRect();
      // Half of the merged cell is under the pinned column...
      expect(dir === 'rtl' ? box.right - pinned.left : pinned.right - box.left).to.equal(60);
      // ...and that half is not painted: what is at a point there is the pinned cell of the row.
      const x = dir === 'rtl' ? pinned.left + 20 : pinned.right - 20;
      const hit = root(grid).elementFromPoint(x, pinned.top + 10) as HTMLElement;
      expect(hit.closest('[role="gridcell"]')?.getAttribute('data-column-id')).to.equal('id');
      const clip = getComputedStyle(merged).clipPath;
      expect(clip).to.equal(dir === 'rtl' ? 'inset(0px 60px 0px 0px)' : 'inset(0px 0px 0px 60px)');
      // A pinned merged cell keeps its place and its size while the rest scrolls.
      grid.columns = columns({ region: { pin: 'left' } });
      await grid.whenIdle();
      await scrollTo(grid, 64, dir === 'rtl' ? -40 : 40);
      const stuck = grid.getCellElement(5, 'region') as HTMLElement;
      const view = viewport(grid).getBoundingClientRect();
      expect(stuck.textContent).to.equal('Region 0');
      expect(
        dir === 'rtl'
          ? view.right - stuck.getBoundingClientRect().right
          : stuck.getBoundingClientRect().left - view.left,
      ).to.equal(0);
      expect(stuck.getBoundingClientRect().bottom).to.be.closeTo(
        (row(grid, 11) as HTMLElement).getBoundingClientRect().bottom - 1,
        0.6,
      );
      expect(getComputedStyle(stuck).clipPath).to.equal('none');
    }
  });
});

describe('<ae-grid> cell spanning: the active cell and the keyboard', () => {
  it('makes the covering cell the active one, from code, from a click and after a sort', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    grid.focusCell(7, 'region');
    expect(grid.activeCell).to.deep.equal({ rowIndex: 0, rowId: 't0', columnId: 'region' });
    expect(focused(grid)).to.deep.equal([2, 1]);
    expect(root(grid).activeElement?.getAttribute('aria-rowspan')).to.equal('12');
    // A click on the lower part of a merged cell.
    const merged = grid.getCellElement(13, 'region') as HTMLElement;
    const box = merged.getBoundingClientRect();
    const at = {
      bubbles: true,
      composed: true,
      button: 0,
      clientX: box.left + 5,
      clientY: box.top + 100,
    };
    merged.dispatchEvent(
      new PointerEvent('pointerdown', { ...at, buttons: 1, pointerType: 'mouse' }),
    );
    window.dispatchEvent(
      new PointerEvent('pointermove', { ...at, buttons: 1, clientY: box.top + 104 }),
    );
    window.dispatchEvent(new PointerEvent('pointerup', at));
    expect(grid.activeCell).to.include({ rowIndex: 12, columnId: 'region' });
    // Moving inside the cell that was pressed selects nothing.
    expect(grid.ranges).to.deep.equal([]);
    // Sorting moves the row of the active cell under another merged cell: that one takes over.
    grid.focusCell(13, 'country');
    expect(grid.activeCell).to.include({ rowIndex: 12, rowId: 't12', columnId: 'country' });
    grid.view = { sort: [{ column: 'qty', direction: 'desc' }] };
    await grid.whenIdle();
    // Descending: t12 is row 47, inside the cell of rows 44..47.
    expect(grid.activeCell).to.include({ rowIndex: 44, columnId: 'country' });
    expect(root(grid).activeElement?.getAttribute('data-span')).to.equal('rows');
  });

  it('walks over wide cells and keeps the column of the walk', async () => {
    const data = trades(30).map((trade) => ({ ...trade, wide: trade.kind === 'section' ? 3 : 1 }));
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 90, colSpan: { field: 'wide' } },
        { id: 'qty', header: 'Qty', type: 'number', width: 90 },
        { id: 'kind', header: 'Kind', width: 90 },
        { id: 'city', header: 'City', width: 120 },
      ],
      data,
      rowId: 'id',
    });
    // Row 5 is one cell over id, qty and kind.
    grid.focusCell(4, 'kind');
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.include({ rowIndex: 6, columnId: 'kind' });
    press(grid, 'ArrowUp');
    press(grid, 'ArrowRight');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'city' });
    press(grid, 'ArrowLeft');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
    press(grid, 'ArrowLeft');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
    press(grid, 'End');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'city' });
    press(grid, 'Home');
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
    // Tab order: one stop per cell.
    grid.focusCell(5, 'id');
    press(grid, 'ArrowRight');
    expect(focused(grid)).to.deep.equal([7, 4]);
  });

  it('moves by pages and to the ends through merged cells, and never lands on a covered cell', async () => {
    const data = trades(240);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    grid.focusCell(0, 'region');
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      press(grid, 'PageDown');
      await grid.whenIdle();
      const active = grid.activeCell as { rowIndex: number };
      seen.push(active.rowIndex);
      // Always the first row of a region.
      expect(active.rowIndex % 12).to.equal(0);
      expect(root(grid).activeElement?.getAttribute('data-span')).to.equal('rows');
    }
    expect(new Set(seen).size).to.equal(6);
    press(grid, 'End', { ctrlKey: true });
    await grid.whenIdle();
    expect(grid.activeCell).to.include({ rowIndex: 239, columnId: 'kind' });
    press(grid, 'Home', { ctrlKey: true });
    await grid.whenIdle();
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
  });
});

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

describe('<ae-grid> cell spanning: ranges, copies and exports', () => {
  it('grows a range over the cells it touches, and steps by whole cells with Shift+arrow', async () => {
    const data = trades(60);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    // A range that touches a merged cell holds all of it: region 0 is rows 0..11.
    grid.ranges = [{ startRow: 5, endRow: 6, startColumn: 'region', endColumn: 'id' }];
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: 0, endRow: 11, startColumn: 'region', endColumn: 'id' },
    ]);
    expect(grid.getCellElement(0, 'region')?.getAttribute('aria-selected')).to.equal('true');
    // Without the merged column only the cells of the rows grow it: cities are pairs.
    grid.ranges = [{ startRow: 5, endRow: 6, startColumn: 'city', endColumn: 'id' }];
    await grid.whenIdle();
    expect(grid.ranges).to.deep.equal([
      { startRow: 4, endRow: 7, startColumn: 'city', endColumn: 'id' },
    ]);
    grid.ranges = [];
    // From the active cell with the keyboard.
    grid.focusCell(5, 'id');
    const changes: Array<{ ranges: unknown[]; cellCount: number }> = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      changes.push((event as CustomEvent).detail),
    );
    const range = () => {
      const [r] = grid.ranges;
      return r ? [r.startRow, r.endRow, r.startColumn, r.endColumn] : null;
    };
    press(grid, 'ArrowLeft', { shiftKey: true });
    expect(range()).to.deep.equal([4, 5, 'city', 'id']);
    expect(live()).to.equal('2 rows by 2 columns selected');
    press(grid, 'ArrowLeft', { shiftKey: true });
    expect(range()).to.deep.equal([4, 7, 'country', 'id']);
    press(grid, 'ArrowLeft', { shiftKey: true });
    expect(range()).to.deep.equal([0, 11, 'region', 'id']);
    expect(changes[changes.length - 1].cellCount).to.equal(48);
    // Down: past the whole merged cell, one row.
    press(grid, 'ArrowDown', { shiftKey: true });
    expect(range()).to.deep.equal([0, 23, 'region', 'id']);
    // Back up: to the nearest place where no merged cell is cut.
    press(grid, 'ArrowUp', { shiftKey: true });
    expect(range()).to.deep.equal([0, 11, 'region', 'id']);
    // Narrower again, a column at a time; the lower edge stays where the steps put it (row 11).
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(range()).to.deep.equal([4, 11, 'country', 'id']);
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(range()).to.deep.equal([4, 11, 'city', 'id']);
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(range()).to.deep.equal([5, 11, 'id', 'id']);
    press(grid, 'ArrowRight', { shiftKey: true });
    expect(range()).to.deep.equal([5, 11, 'id', 'qty']);
    // The active cell never moved.
    expect(grid.activeCell).to.include({ rowIndex: 5, columnId: 'id' });
    // From a merged cell: every step shows.
    grid.focusCell(13, 'country');
    press(grid, 'ArrowDown', { shiftKey: true });
    expect(range()).to.deep.equal([12, 19, 'country', 'country']);
    press(grid, 'ArrowUp', { shiftKey: true });
    expect(range()).to.deep.equal([12, 15, 'country', 'country']);
    press(grid, 'ArrowUp', { shiftKey: true });
    expect(range()).to.deep.equal([8, 15, 'country', 'country']);
    press(grid, 'ArrowDown', { shiftKey: true });
    expect(range()).to.deep.equal([12, 15, 'country', 'country']);
  });

  it('copies every row with its own values, and the table with rowspan and colspan', async () => {
    const data = trades(12);
    const grid = await mount({
      columns: columns({ id: { colSpan: { field: 'wide' } } }),
      data,
      rowId: 'id',
    });
    grid.ranges = [{ startRow: 2, endRow: 5, startColumn: 'country', endColumn: 'qty' }];
    await grid.whenIdle();
    // Countries are rows 0..3 and 4..7, and row 5 is one cell over id, qty and kind: the range
    // grows to rows 0..7 and to the kind column.
    expect(grid.ranges[0]).to.deep.equal({
      startRow: 0,
      endRow: 7,
      startColumn: 'country',
      endColumn: 'kind',
    });
    let html = '';
    let text = '';
    const event = new ClipboardEvent('copy', {
      bubbles: true,
      composed: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    (grid.getCellElement(0, 'country') as HTMLElement).dispatchEvent(event);
    text = (event.clipboardData as DataTransfer).getData('text/plain');
    html = (event.clipboardData as DataTransfer).getData('text/html');
    const lines = text.split('\n');
    expect(lines.length).to.equal(8);
    expect(lines[0]).to.equal('Country 0\tCity 0\tt0\t0\trow');
    expect(lines[1]).to.equal('Country 0\tCity 0\tt1\t1\trow');
    expect(lines[5]).to.equal('Country 1\tCity 2\tt5\t5\tsection');
    const table = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('table') as HTMLTableElement;
    const cellsOf = (index: number) =>
      [...table.rows[index].cells].map(
        (cell) => `${cell.textContent}/${cell.rowSpan}/${cell.colSpan}`,
      );
    expect(cellsOf(0)).to.deep.equal(['Country 0/4/1', 'City 0/2/1', 't0/1/1', '0/1/1', 'row/1/1']);
    expect(cellsOf(1)).to.deep.equal(['t1/1/1', '1/1/1', 'row/1/1']);
    expect(cellsOf(2)).to.deep.equal(['City 1/2/1', 't2/1/1', '2/1/1', 'row/1/1']);
    // Row 5: the second row of its city, and one cell over the three last columns.
    expect(cellsOf(5)).to.deep.equal(['t5/1/3']);
    // Switched off: a plain table.
    const plain = new ClipboardEvent('copy', {
      bubbles: true,
      composed: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    grid.clipboardOptions = { spans: false };
    (grid.getCellElement(0, 'country') as HTMLElement).dispatchEvent(plain);
    expect((plain.clipboardData as DataTransfer).getData('text/html')).not.to.contain('span=');
    expect((plain.clipboardData as DataTransfer).getData('text/plain')).to.equal(text);
  });

  it('writes merged cells to XLSX and merged boxes to PDF; CSV keeps every value', async () => {
    const { unzipText, readPdf, pdfLines } = await import('./files');
    const data = trades(24);
    const grid = await mount({
      columns: columns({ id: { colSpan: { field: 'wide' } } }),
      data,
      rowId: 'id',
    });
    const sheet = (await unzipText(await grid.exportXlsx())).get(
      'xl/worksheets/sheet1.xml',
    ) as string;
    const merges = [...sheet.matchAll(/<mergeCell ref="([A-Z0-9:]+)"\/>/g)].map(
      (match) => match[1],
    );
    // With the header in row 1: regions are A2:A13 and A14:A25, countries blocks of four, cities
    // pairs (not the empty ones, rows 9 and 19), and every sixth row is wide over D..F.
    expect(merges.filter((ref) => ref.startsWith('A'))).to.deep.equal(['A2:A13', 'A14:A25']);
    expect(merges.filter((ref) => ref.startsWith('B'))).to.deep.equal([
      'B2:B5',
      'B6:B9',
      'B10:B13',
      'B14:B17',
      'B18:B21',
      'B22:B25',
    ]);
    expect(merges.filter((ref) => ref.startsWith('C')).length).to.equal(10);
    expect(merges).not.to.include('C10:C11');
    expect(merges.filter((ref) => ref.startsWith('D'))).to.deep.equal([
      'D7:F7',
      'D13:F13',
      'D19:F19',
      'D25:F25',
    ]);
    expect(sheet).to.contain(`</sheetData><mergeCells>`);
    expect(
      new DOMParser().parseFromString(sheet, 'application/xml').querySelector('parsererror'),
    ).to.equal(null);
    // Every cell keeps its value: the second row has its region too.
    expect(sheet).to.match(/<c r="A3" t="inlineStr"><is><t>Region 0<\/t>/);
    const without = (await unzipText(await grid.exportXlsx({ spans: false }))).get(
      'xl/worksheets/sheet1.xml',
    ) as string;
    expect(without).not.to.contain('mergeCell');
    // A range is cut to its rows: only the part of a merged cell that is in the file.
    grid.ranges = [{ startRow: 13, endRow: 14, startColumn: 'city', endColumn: 'id' }];
    await grid.whenIdle();
    const ranged = (await unzipText(await grid.exportXlsx({ scope: 'range', headers: false }))).get(
      'xl/worksheets/sheet1.xml',
    ) as string;
    expect(
      [...ranged.matchAll(/<mergeCell ref="([A-Z0-9:]+)"\/>/g)].map((match) => match[1]),
    ).to.deep.equal(['A1:A2', 'A3:A4']);
    // CSV: the values, row by row.
    const csv = (await (await grid.exportCsv()).text()).split('\r\n');
    expect(csv[2]).to.equal('Region 0,Country 0,City 0,t1,1,row');
    // PDF: the text of a merged cell once, and no rule under the rows inside it.
    const pdf = await readPdf(await grid.exportPdf({ compress: false }));
    const all = pdf.pages[0].texts.map((each) => each.text);
    expect(all.filter((each) => each === 'Region 0').length).to.equal(1);
    expect(all.filter((each) => each === 'Country 0').length).to.equal(2);
    expect(pdfLines(pdf.pages[0])[2]).to.deep.equal(['t1', '1', 'row']);
    // The wide cell of row 5 hides the cells it covers.
    expect(pdfLines(pdf.pages[0])[6]).to.deep.equal(['t5']);
    const flat = await readPdf(await grid.exportPdf({ compress: false, spans: false }));
    expect(flat.pages[0].texts.filter((each) => each.text === 'Region 0').length).to.equal(12);
  });

  it('repeats the text of a merged cell at the top of the next PDF page', async () => {
    const { readPdf, pdfLines } = await import('./files');
    const data = trades(120).map((trade) => ({ ...trade, region: 'Everywhere' }));
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    const pdf = await readPdf(await grid.exportPdf());
    expect(pdf.pages.length).to.equal(3);
    for (const page of pdf.pages) {
      expect(pdfLines(page)[1][0]).to.equal('Everywhere');
      expect(page.texts.filter((each) => each.text === 'Everywhere').length).to.equal(1);
    }
  });
});

describe('<ae-grid> cell spanning: with other features', () => {
  it('follows sorting, filtering and edits, and ends at group rows and open details', async () => {
    const data = trades(48);
    const grid = await mount({
      columns: columns({ region: { editable: true } }),
      data,
      rowId: 'id',
      editMode: 'apply',
      detail: { field: 'none', columns: [{ id: 'x' }] },
    });
    expect(span(grid, 3, 'region')).to.deep.equal([0, 'region', 12, 1]);
    // Filtered: the rows that are left are neighbours now.
    grid.view = { filters: { kind: { kind: 'text', op: 'equals', value: 'section' } } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(8);
    expect(span(grid, 1, 'region')).to.deep.equal([0, 'region', 2, 1]);
    expect(grid.getCellElement(1, 'region')?.getAttribute('aria-rowspan')).to.equal('2');
    grid.view = { filters: {}, sort: [{ column: 'qty', direction: 'desc' }] };
    await grid.whenIdle();
    expect(span(grid, 1, 'region')).to.deep.equal([0, 'region', 12, 1]);
    expect(grid.getCellElement(1, 'region')?.textContent).to.equal('Region 3');
    grid.view = { sort: [] };
    await grid.whenIdle();
    // An edit of a merged cell changes the row it shows; the rest stays one cell.
    expect(grid.startEditing(5, 'region')).to.equal(true);
    const input = root(grid).querySelector(
      '[part="editor"] [part="editor-input"]',
    ) as HTMLInputElement;
    const cell = grid.getCellElement(0, 'region') as HTMLElement;
    expect(input.closest('[role="gridcell"]')).to.equal(cell);
    // The editor is one row tall, at the top of the tall cell.
    expect(
      (input.closest('[part="editor"]') as HTMLElement).getBoundingClientRect().height,
    ).to.be.lessThan(33);
    input.value = 'Renamed';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(data[0].region).to.equal('Renamed');
    expect(data[1].region).to.equal('Region 0');
    expect(span(grid, 0, 'region')).to.deep.equal([0, 'region', 1, 1]);
    expect(span(grid, 5, 'region')).to.deep.equal([1, 'region', 11, 1]);
    expect(grid.getCellElement(0, 'region')?.hasAttribute('aria-rowspan')).to.equal(false);
    // An open detail is a break: the rows above and below it are two cells.
    grid.setDetailExpanded('t14', true);
    await grid.whenIdle();
    expect(span(grid, 13, 'region')).to.deep.equal([12, 'region', 3, 1]);
    expect(span(grid, 15, 'region')).to.deep.equal([15, 'region', 9, 1]);
    grid.setDetailExpanded('t14', false);
    await grid.whenIdle();
    expect(span(grid, 15, 'region')).to.deep.equal([12, 'region', 12, 1]);
    // Group rows are breaks, and are never part of a cell.
    grid.group = [{ column: 'country' }];
    await grid.whenIdle();
    grid.expandAll();
    await grid.whenIdle();
    expect(grid.getRow(0)?.kind).to.equal('group');
    expect(grid.getCellSpan(0, 'region')).to.deep.include({ rowSpan: 1, columnSpan: 1 });
    const first = grid.getCellSpan(1, 'city');
    expect(first).to.deep.include({ rowIndex: 1, rowSpan: 2 });
    await expect(grid).to.be.accessible();
  });

  it('keeps its marks right when columns are moved, hidden, pinned and replaced', async () => {
    const data = trades(36);
    const grid = await mount({ columns: columns(), data, rowId: 'id' });
    const marked = () =>
      [...root(grid).querySelectorAll<HTMLElement>('[data-span]')]
        .map((el) => el.getAttribute('data-column-id'))
        .filter((id, index, all) => all.indexOf(id) === index)
        .sort();
    expect(marked()).to.deep.equal(['city', 'country', 'region']);
    grid.view = {
      hidden: ['region'],
      columnOrder: ['id', 'city', 'country', 'qty', 'kind', 'region'],
    };
    await grid.whenIdle();
    expect(marked()).to.deep.equal(['city', 'country']);
    // `within: ["region"]` still reads the hidden column's field.
    expect(span(grid, 13, 'country')).to.deep.equal([12, 'country', 4, 1]);
    expect(grid.getCellElement(13, 'country')?.getAttribute('aria-colindex')).to.equal('3');
    grid.view = { hidden: [], pinned: { left: ['city'], right: ['region'] } };
    await grid.whenIdle();
    expect(marked()).to.deep.equal(['city', 'country', 'region']);
    expect(grid.getCellElement(3, 'region')?.getAttribute('aria-rowspan')).to.equal('12');
    // No spanning column any more: nothing is left of it on the recycled elements.
    grid.columns = columns({
      region: { rowSpan: false },
      country: { rowSpan: undefined },
      city: { rowSpan: null as never },
    });
    await grid.whenIdle();
    expect(
      root(grid).querySelectorAll('[data-span], [data-span-row], [aria-rowspan], [aria-colspan]')
        .length,
    ).to.equal(0);
    const plain = grid.getCellElement(3, 'region') as HTMLElement;
    expect(plain.style.height).to.equal('');
    expect(plain.getBoundingClientRect().height).to.be.lessThan(33);
    expect(grid.getCellSpan(3, 'region')).to.deep.include({ rowIndex: 3, rowSpan: 1 });
  });

  it('works with row selection, pinned rows, right to left and forced colours', async () => {
    const { media: emulateMedia } = await import('./input');
    const data = trades(36);
    const grid = await mount({
      columns: columns({ region: { pin: 'left' } }),
      data,
      rowId: 'id',
      selectionMode: 'multiple',
      dir: 'rtl',
    });
    // Selecting a row inside a merged cell selects that row only.
    grid.selectedRowIds = ['t5'];
    await grid.whenIdle();
    expect(row(grid, 5)?.getAttribute('aria-selected')).to.equal('true');
    expect(row(grid, 0)?.getAttribute('aria-selected')).to.equal('false');
    const merged = grid.getCellElement(5, 'region') as HTMLElement;
    const view = viewport(grid).getBoundingClientRect();
    // Right to left: the pinned merged cell stands at the right edge.
    expect(view.right - merged.getBoundingClientRect().right).to.equal(0);
    grid.focusCell(5, 'country');
    press(grid, 'ArrowRight');
    expect(grid.activeCell).to.include({ rowIndex: 0, columnId: 'region' });
    await emulateMedia({ forcedColors: 'active' });
    try {
      await grid.whenIdle();
      // Opaque in forced colours too: what is under the merged cell does not show through.
      const background = getComputedStyle(merged).backgroundColor;
      expect(background).not.to.equal('rgba(0, 0, 0, 0)');
      await expect(grid).to.be.accessible();
    } finally {
      await emulateMedia({ forcedColors: 'none' });
    }
  });
});
