/**
 * Problems found by an independent evaluation of the packed grid. Each test fails on the grid as
 * it was evaluated.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { VIEW_ROWS, columnar, mount, people, peopleColumns, press, root } from './helpers';
import { media } from './input';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface AxeResult {
  violations: Array<{ id: string; nodes: Array<{ html: string }> }>;
}

/**
 * Run the "label in name" rule (the accessible name of a control must contain its visible
 * text), which is not among the rules `accessible()` runs. The engine is the one that
 * `accessible()` has loaded.
 */
async function labelInName(grid: AeGrid): Promise<string[]> {
  const axe = (
    window as unknown as { axe: { run(el: Element, options: unknown): Promise<AxeResult> } }
  ).axe;
  const result = await axe.run(grid, {
    runOnly: { type: 'rule', values: ['label-content-name-mismatch'] },
  });
  return result.violations.flatMap((violation) => violation.nodes.map((node) => node.html));
}

describe('ae-grid evaluation fixes: the filter row summary', () => {
  const summaries = (grid: AeGrid) => [
    ...root(grid).querySelectorAll<HTMLButtonElement>('[part="filter-summary"]'),
  ];

  it('names a summary button with the text it shows, in every color scheme', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(40),
      filterRow: true,
      filters: {
        city: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'text', op: 'contains', value: 'a' },
            { kind: 'text', op: 'startsWith', value: 'O' },
          ],
        },
        name: { kind: 'set', values: ['x', 'y'] },
      },
    });
    await grid.whenIdle();
    try {
      for (const scheme of ['light', 'dark', 'forced'] as const) {
        await media(scheme === 'forced' ? { forcedColors: 'active' } : { colorScheme: scheme });
        grid.style.colorScheme = scheme === 'forced' ? '' : scheme;
        await wait(30);
        const buttons = summaries(grid);
        expect(buttons.length, scheme).to.equal(2);
        for (const button of buttons) {
          const shown = (button.textContent ?? '').trim();
          const name = button.getAttribute('aria-label') ?? '';
          expect(shown.length, `${scheme}: the button shows its filter`).to.be.greaterThan(5);
          expect(name, `${scheme}: the name holds the visible text`).to.contain(shown);
          // The column is still named, first.
          expect(name.startsWith('Filter '), `${scheme}: ${name}`).to.equal(true);
        }
        await expect(grid).to.be.accessible();
        expect(await labelInName(grid), `${scheme}: label in name`).to.deep.equal([]);
      }
    } finally {
      await media({});
    }

    // The name follows the filter.
    grid.filters = { city: { kind: 'text', op: 'blank' } };
    await grid.whenIdle();
    const [button] = summaries(grid);
    expect(summaries(grid).length).to.equal(1);
    expect(button.getAttribute('aria-label')).to.contain((button.textContent ?? '').trim());
    expect(await labelInName(grid)).to.deep.equal([]);
  });
});

describe('ae-grid evaluation fixes: the row drag handles follow the rule for moves', () => {
  const handles = (grid: AeGrid) => [
    ...root(grid).querySelectorAll<HTMLElement>('[part="body"] [part="row-drag-handle"]'),
  ];
  const states = (grid: AeGrid) => [
    ...new Set(handles(grid).map((el) => el.getAttribute('aria-disabled'))),
  ];
  const settle = async (grid: AeGrid) => {
    await grid.whenIdle();
    await wait(20);
    await grid.whenIdle();
  };

  it('marks the handles disabled as soon as rows cannot be moved, and enabled when they can again', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(30),
      rowId: 'id',
      rowDrag: true,
    });
    await settle(grid);
    expect(handles(grid).length).to.be.greaterThan(5);
    expect(states(grid)).to.deep.equal(['false']);

    // A move by keyboard, then a sort in the same turn of the page.
    grid.focusCell(2, 'name');
    await settle(grid);
    press(grid, 'ArrowDown', { altKey: true });
    grid.sort = [{ column: 'name', direction: 'desc' }];
    await settle(grid);
    expect(states(grid), 'sorted: no row can be moved').to.deep.equal(['true']);

    // A move that is refused, then the sort is cleared.
    grid.focusCell(2, 'name');
    await settle(grid);
    press(grid, 'ArrowDown', { altKey: true });
    grid.sort = [];
    await settle(grid);
    expect(states(grid), 'unsorted again').to.deep.equal(['false']);

    // The same through the header, a filter, the quick filter and grouping.
    press(grid, 'ArrowUp', { altKey: true });
    (grid.getCellElement(-1, 'city') as HTMLElement).click();
    await settle(grid);
    expect(states(grid), 'sorted from the header').to.deep.equal(['true']);
    grid.sort = [];
    await settle(grid);
    grid.focusCell(1, 'name');
    press(grid, 'ArrowDown', { altKey: true });
    grid.filters = { city: { kind: 'text', op: 'notBlank' } };
    await settle(grid);
    expect(states(grid), 'filtered').to.deep.equal(['true']);
    press(grid, 'ArrowDown', { altKey: true });
    grid.filters = {};
    grid.quickFilter = 'a';
    await settle(grid);
    expect(states(grid), 'quick filter').to.deep.equal(['true']);
    press(grid, 'ArrowDown', { altKey: true });
    grid.quickFilter = '';
    await settle(grid);
    expect(states(grid), 'no filter').to.deep.equal(['false']);

    // A sort by a column that is hidden still orders the rows: no moves, by handle or by key.
    grid.sort = [{ column: 'city', direction: 'asc' }];
    grid.setColumnVisible('city', false);
    await settle(grid);
    expect(states(grid), 'sorted by a hidden column').to.deep.equal(['true']);
    const order = () =>
      [0, 1, 2].map((r) => (grid.getCellElement(r, 'id') as HTMLElement).textContent);
    const before = order();
    grid.focusCell(1, 'name');
    press(grid, 'ArrowDown', { altKey: true });
    await settle(grid);
    expect(order()).to.deep.equal(before);
    grid.setColumnVisible('city', true);
    grid.sort = [];
    await settle(grid);
    expect(states(grid), 'unsorted, column shown again').to.deep.equal(['false']);

    // A sort that waits for a pivot orders nothing here: rows can be moved.
    press(grid, 'ArrowDown', { altKey: true });
    grid.sort = [{ column: 'pivot:rows', direction: 'asc' }];
    await settle(grid);
    expect(states(grid), 'a sort of the pivot only').to.deep.equal(['false']);
    await expect(grid).to.be.accessible();
  });
});

describe('ae-grid evaluation fixes: tooltips', () => {
  const longHeader = 'Quarterly revenue after returns and discounts';
  const longGroup = 'Everything that was measured in the last fiscal year';
  const headColumns: AeGridColumn[] = [
    { id: 'short', header: 'Short', width: 160 },
    { id: 'cut', header: longHeader, width: 90, type: 'number' },
    { id: 'other', header: 'Other', width: 90, tooltip: true },
  ];
  const headData = Array.from({ length: 12 }, (_, i) => ({
    short: `s${i}`,
    cut: i,
    other: `a long text that does not fit into the cell at all, number ${i}`,
  }));
  const tooltip = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[role="tooltip"]');
  /** Text of the tooltip on display, or null: a primitive, so a failed comparison prints. */
  const tipText = (grid: AeGrid) => tooltip(grid)?.textContent ?? null;
  const over = (target: Element, related: Element | null, type: string) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        pointerType: 'mouse',
        relatedTarget: related,
      }),
    );

  it('shows the whole text of a header that is cut off, on hover and on focus', async () => {
    const grid = await mount({ columns: headColumns, data: headData });
    await grid.whenIdle();
    const cut = grid.getCellElement(-1, 'cut') as HTMLElement;
    const label = cut.querySelector('[part="header-label"]') as HTMLElement;
    expect(label.scrollWidth).to.be.greaterThan(label.clientWidth);

    over(label, null, 'pointerover');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    await wait(650);
    const tip = tooltip(grid) as HTMLElement;
    expect(tip.textContent).to.equal(longHeader);
    expect(tip.getAttribute('part')).to.equal('tooltip');
    // Drawn whole, next to the header, inside the window.
    const box = tip.getBoundingClientRect();
    expect(box.width).to.be.greaterThan(cut.getBoundingClientRect().width);
    expect(tip.scrollWidth).to.be.at.most(tip.clientWidth + 1);
    expect(box.left).to.be.at.least(0);
    expect(box.right).to.be.at.most(window.innerWidth);
    expect(box.top).to.be.at.least(cut.getBoundingClientRect().bottom);
    // The header is named by its text, and refers to the tooltip while it shows.
    expect(cut.getAttribute('aria-label')).to.equal(longHeader);
    expect(cut.getAttribute('aria-describedby')).to.equal(tip.id);
    await expect(grid).to.be.accessible();
    over(cut, grid.getCellElement(-1, 'short'), 'pointerout');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(cut.hasAttribute('aria-describedby')).to.equal(false);

    // A header that fits has none.
    over(grid.getCellElement(-1, 'short') as HTMLElement, null, 'pointerover');
    await wait(650);
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);

    // On keyboard focus, and Escape takes it away without doing anything else.
    grid.focusCell(-1, 'cut');
    await wait(650);
    expect(tipText(grid)).to.equal(longHeader);
    press(grid, 'Escape');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(grid.activeCell).to.deep.include({ rowIndex: -1, columnId: 'cut' });
    // Moving on closes it too.
    grid.focusCell(-1, 'cut');
    press(grid, 'ArrowLeft');
    await wait(100);
    press(grid, 'ArrowRight');
    await wait(650);
    expect(tipText(grid)).to.equal(longHeader);
    press(grid, 'ArrowLeft');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    // A press on the header closes it, and the click sorts as always.
    const pointer = (target: Element, type: string) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          cancelable: true,
          pointerType: 'mouse',
          button: 0,
        }),
      );
    // The release and the click go to what is under the pointer then.
    const clickOn = (target: Element, release: Element = target) => {
      pointer(target, 'pointerdown');
      pointer(release, 'pointerup');
      return release.dispatchEvent(
        new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }),
      );
    };
    over(label, null, 'pointerover');
    await wait(650);
    expect(tipText(grid)).to.equal(longHeader);
    pointer(label, 'pointerdown');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    pointer(label, 'pointerup');
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'cut', direction: 'asc' }]);

    // A press on the tooltip itself closes it and does nothing else: no sort, no other cell.
    over(grid.getCellElement(-1, 'cut') as HTMLElement, null, 'pointerover');
    await wait(650);
    const shown = tooltip(grid) as HTMLElement;
    expect(shown.textContent).to.equal(longHeader);
    const before = JSON.stringify([grid.sort, grid.activeCell, grid.columnState]);
    clickOn(shown, grid.getCellElement(-1, 'cut') as HTMLElement);
    await grid.whenIdle();
    await wait(10);
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(JSON.stringify([grid.sort, grid.activeCell, grid.columnState])).to.equal(before);
    // The next click on the header is an ordinary one.
    clickOn(grid.getCellElement(-1, 'cut') as HTMLElement);
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'cut', direction: 'desc' }]);
  });

  it('leaves the key to an open editor or popup, and closes with it', async () => {
    const grid = await mount({
      columns: headColumns.map((col) => ({ ...col, editable: true })),
      data: headData,
      rowId: 'short',
    });
    await grid.whenIdle();
    const cell = grid.getCellElement(3, 'other') as HTMLElement;
    // An editor is open in another cell while the pointer rests on this one.
    grid.focusCell(1, 'cut');
    press(grid, 'F2');
    await grid.whenIdle();
    const editor = root(grid).querySelector('[part="editor-input"]') as HTMLElement;
    expect(root(grid).activeElement === editor, 'an editor is open').to.equal(true);
    over(cell, null, 'pointerover');
    await wait(650);
    expect(tipText(grid)).to.equal(headData[3].other);
    editor.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(root(grid).querySelectorAll('[part="editor"]').length, 'the edit is cancelled').to.equal(
      0,
    );

    // A column menu is open.
    (root(grid).querySelector('[part="header-menu-button"]') as HTMLElement).click();
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part~="popup"]').length).to.equal(1);
    over(cell, null, 'pointerover');
    await wait(650);
    expect(tipText(grid)).to.equal(headData[3].other);
    (root(grid).activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await grid.whenIdle();
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(root(grid).querySelectorAll('[part~="popup"]').length).to.equal(0);
  });

  it('shows the whole text of a column group header that is cut off', async () => {
    const grid = await mount({
      columns: headColumns,
      data: headData,
      columnGroups: [{ id: 'g', header: longGroup, children: ['cut'] }],
    });
    await grid.whenIdle();
    const group = root(grid).querySelector('[part="header-group-cell"]') as HTMLElement;
    const label = group.querySelector('[part="header-group-label"]') as HTMLElement;
    expect(label.scrollWidth).to.be.greaterThan(label.clientWidth);
    over(label, null, 'pointerover');
    await wait(650);
    expect(tipText(grid)).to.equal(longGroup);
    over(group, grid.getCellElement(0, 'short'), 'pointerout');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    // By keyboard: up from the column header.
    grid.focusCell(-1, 'cut');
    press(grid, 'ArrowUp');
    await wait(650);
    expect(root(grid).activeElement === group).to.equal(true);
    expect(tipText(grid)).to.equal(longGroup);
    await expect(grid).to.be.accessible();
    group.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    );
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
    expect(root(grid).activeElement === group).to.equal(true);
  });

  it('closes a tooltip on Escape while the focus is outside the grid', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.append(outside);
    try {
      const grid = await mount({ columns: headColumns, data: headData });
      await grid.whenIdle();
      outside.focus();
      // A cell of the body.
      const cell = grid.getCellElement(2, 'other') as HTMLElement;
      over(cell, null, 'pointerover');
      await wait(650);
      expect(tipText(grid)).to.equal(headData[2].other);
      expect(document.activeElement === outside).to.equal(true);
      const escape = () =>
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          composed: true,
          cancelable: true,
        });
      const first = escape();
      outside.dispatchEvent(first);
      expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
      // The key is not taken from the page.
      expect(first.defaultPrevented).to.equal(false);
      // A header.
      over(grid.getCellElement(-1, 'cut') as HTMLElement, null, 'pointerover');
      await wait(650);
      expect(tipText(grid)).to.equal(longHeader);
      document.body.dispatchEvent(escape());
      expect(tooltip(grid) === null, 'no tooltip').to.equal(true);
      // Other keys leave it.
      over(cell, null, 'pointerover');
      await wait(650);
      outside.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }),
      );
      expect(tooltip(grid) === null, 'no tooltip').to.equal(false);
      grid.remove();
      // Nothing listens after the grid is gone.
      outside.dispatchEvent(escape());
    } finally {
      outside.remove();
    }
  });
});

describe('ae-grid evaluation fixes: a cell in several ranges counts once', () => {
  const overlapping = [
    { startRow: 0, endRow: 2, startColumn: 'name', endColumn: 'amount' },
    // Two rows and one column of this one are in the first.
    { startRow: 1, endRow: 3, startColumn: 'amount', endColumn: 'joined' },
    // Inside the first: nothing new.
    { startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'name' },
  ];
  // 6 + (6 - 2) + 0
  const distinct = 10;

  it('in the range change event and in the status bar', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(40),
      cellSelection: 'range',
      statusBar: true,
    });
    await grid.whenIdle();
    const counts: number[] = [];
    grid.addEventListener('ae-grid-range-change', (event) =>
      counts.push((event as CustomEvent<{ cellCount: number }>).detail.cellCount),
    );
    let status: { cellCount: number; count: number; sum: number | null } | null = null;
    grid.addEventListener('ae-grid-status-change', (event) => {
      status = (event as CustomEvent<{ range: typeof status }>).detail.range;
    });
    grid.ranges = overlapping;
    await grid.whenIdle();
    await wait(60);
    expect(counts).to.deep.equal([distinct]);
    const data = people(40);
    const amounts = [0, 1, 2, 3].map((r) => data[r].amount);
    const shown = status as unknown as { cellCount: number; count: number; sum: number };
    expect(shown.cellCount).to.equal(distinct);
    expect(shown.count).to.equal(4);
    expect(shown.sum).to.be.closeTo(
      amounts.reduce((a, b) => a + b, 0),
      1e-9,
    );

    // Ranges that do not overlap are counted as before, and so is one range.
    grid.ranges = [
      overlapping[0],
      { startRow: 5, endRow: 5, startColumn: 'id', endColumn: 'city' },
    ];
    await grid.whenIdle();
    await wait(60);
    expect(counts[counts.length - 1]).to.equal(12);
    expect((status as unknown as { cellCount: number }).cellCount).to.equal(12);
  });

  it('in a copy, a cut and an export of the ranges: each cell is written once', async () => {
    const data = people(40);
    const grid = await mount({ columns: peopleColumns, data, cellSelection: 'range', rowId: 'id' });
    await grid.whenIdle();
    grid.ranges = overlapping;
    await grid.whenIdle();
    const copied = await grid.copy({ html: false });
    const text = (r: number, id: 'name' | 'amount' | 'joined') =>
      (grid.getCellElement(r, id) as HTMLElement).textContent ?? '';
    expect(copied.text.split('\n')).to.deep.equal([
      // The first range, whole.
      `${text(0, 'name')}\t${text(0, 'amount')}`,
      `${text(1, 'name')}\t${text(1, 'amount')}`,
      `${text(2, 'name')}\t${text(2, 'amount')}`,
      // The second without the cells of the first: one column on its first two rows.
      text(1, 'joined'),
      text(2, 'joined'),
      `${text(3, 'amount')}\t${text(3, 'joined')}`,
    ]);
    expect(copied.cellCount).to.equal(distinct);
    expect(copied.rowCount).to.equal(6);
    expect(copied.columnCount).to.equal(2);

    const csv = await (await grid.exportCsv({ scope: 'range', headers: false })).text();
    expect(csv.trim().split('\r\n').length).to.equal(6);
    expect(
      csv.split(String(data[1].amount)).length - 1,
      'the amount of row 1 is there once',
    ).to.equal(1);

    // Ranges that do not overlap are copied as they are.
    grid.ranges = [
      { startRow: 4, endRow: 4, startColumn: 'name', endColumn: 'name' },
      { startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'name' },
    ];
    await grid.whenIdle();
    const apart = await grid.copy({ html: false });
    expect(apart.text).to.equal([text(4, 'name'), text(0, 'name'), text(1, 'name')].join('\n'));
    expect(apart.cellCount).to.equal(3);
  });

  it('is counted from the corners of the ranges at 1,000,000 rows', async () => {
    const rows = 1_000_000;
    const grid = await mount({
      columns: [
        { id: 'c0', header: 'A', type: 'number' },
        { id: 'c1', header: 'B', type: 'number' },
        { id: 'c2', header: 'C', type: 'number' },
      ],
      data: columnar(rows, 3).data,
      cellSelection: 'range',
    });
    await grid.whenIdle();
    let cells = -1;
    grid.addEventListener('ae-grid-range-change', (event) => {
      cells = (event as CustomEvent<{ cellCount: number }>).detail.cellCount;
    });
    const started = performance.now();
    grid.ranges = [
      { startRow: 0, endRow: rows - 1, startColumn: 'c0', endColumn: 'c2' },
      { startRow: 10, endRow: 500_000, startColumn: 'c1', endColumn: 'c2' },
      { startRow: 999_990, endRow: rows - 1, startColumn: 'c0', endColumn: 'c0' },
    ];
    const took = performance.now() - started;
    expect(cells).to.equal(rows * 3);
    // Counted from the corners: no walk over three million cells. The machine is shared, so
    // the bound is loose; a walk would take far longer.
    expect(took).to.be.lessThan(100);
  });
});

describe('ae-grid evaluation fixes: every row of the view shows its number', () => {
  const numberOf = (rowEl: Element) =>
    rowEl.querySelector('.group-row-number, [data-column-id="ae-grid:rownum"]');
  /** The number each rendered row shows, by its place in the view. */
  const shown = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>(`${VIEW_ROWS} [role="row"]`)]
      .map((rowEl) => {
        const el = numberOf(rowEl);
        // The words for assistive technology are not part of the number on display.
        const digits = el
          ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent)
          : [];
        return [Number(rowEl.getAttribute('aria-rowindex')), digits.join('')] as const;
      })
      .sort((a, b) => a[0] - b[0]);

  for (const dir of ['ltr', 'rtl'] as const) {
    it(`numbers group rows and the total row like data rows (${dir})`, async () => {
      const grid = await mount(
        {
          columns: peopleColumns.map((col) =>
            col.id === 'amount' ? { ...col, aggregate: 'sum' as const } : col,
          ),
          data: people(12),
          rowId: 'id',
          rowNumbers: true,
          group: [{ column: 'city' }],
          grandTotal: true,
          dir,
        },
        { width: 900, height: 900 },
      );
      await grid.whenIdle();
      grid.expandAll();
      await grid.whenIdle();
      const numbers = shown(grid);
      // One header row: the row with aria-rowindex 2 is number 1, and no number is missing.
      expect(numbers.length).to.equal(grid.rowCount);
      expect(numbers.map(([, text]) => text)).to.deep.equal(numbers.map((_, i) => String(i + 1)));
      expect(numbers.map(([aria]) => aria)).to.deep.equal(numbers.map((_, i) => i + 2));
      const groupRow = root(grid).querySelector('.group-row') as HTMLElement;
      const number = groupRow.querySelector('.group-row-number') as HTMLElement;
      // Read like the cell of a data row: the name of the column, then the number.
      expect(number.textContent).to.equal('Row number1');
      const head = (
        grid.getCellElement(-1, 'ae-grid:rownum') as HTMLElement
      ).getBoundingClientRect();
      const at = number.getBoundingClientRect();
      expect(Math.round(at.left)).to.equal(Math.round(head.left));
      expect(Math.round(at.right)).to.equal(Math.round(head.right));
      // The group's label starts after the number, on the side the text starts.
      const lead = (groupRow.querySelector('.group-lead') as HTMLElement).getBoundingClientRect();
      if (dir === 'ltr') expect(lead.left).to.be.at.least(at.right - 0.5);
      else expect(lead.right).to.be.at.most(at.left + 0.5);
      expect(lead.width).to.be.greaterThan(60);
      // The total row.
      const total = root(grid).querySelector('.total-row .group-row-number') as HTMLElement;
      expect(total.textContent).to.equal(`Row number${grid.rowCount}`);
      await expect(grid).to.be.accessible();

      // Collapsing renumbers what follows; without the column there is no number.
      grid.collapseAll();
      await grid.whenIdle();
      const collapsed = shown(grid);
      expect(collapsed.map(([, text]) => text)).to.deep.equal(
        collapsed.map((_, i) => String(i + 1)),
      );
      grid.rowNumbers = false;
      await grid.whenIdle();
      expect(root(grid).querySelectorAll('.group-row-number').length).to.equal(0);
      const plain = (
        root(grid).querySelector('.group-row .group-lead') as HTMLElement
      ).getBoundingClientRect();
      const body = (
        root(grid).querySelector('[part="body"]') as HTMLElement
      ).getBoundingClientRect();
      if (dir === 'ltr') expect(Math.round(plain.left)).to.equal(Math.round(body.left));
      else expect(Math.round(plain.right)).to.equal(Math.round(body.right));
    });
  }
});

describe('ae-grid evaluation fixes: the first pivot of a grid', () => {
  const count = 1_000_000;
  const segments = Array.from({ length: 300 }, (_, i) => `Segment number ${i} of the list`);

  /**
   * Rows whose fields are accessors that count how many rows are read without the event loop
   * getting a turn (a message-channel ping marks every turn).
   */
  function countedRows() {
    const stats = { reads: 0, burst: 0, maxBurst: 0, turn: 0, lastTurn: -1, work: 0 };
    const read = () => {
      stats.reads++;
      // A read costs a little, as reading a real row does.
      let work = stats.work;
      for (let k = 0; k < 150; k++) work = (work * 31 + k) | 0;
      stats.work = work;
      if (stats.lastTurn !== stats.turn) {
        stats.lastTurn = stats.turn;
        stats.burst = 0;
      }
      if (++stats.burst > stats.maxBurst) stats.maxBurst = stats.burst;
    };
    class Row {
      constructor(readonly id: number) {}
      get region(): string {
        read();
        return ['North', 'South', 'East', 'West'][this.id & 3];
      }
      get segment(): string {
        read();
        return segments[(Math.imul(this.id + 1, 2654435761) >>> 8) % segments.length];
      }
      get price(): number {
        read();
        return (Math.imul(this.id + 7, 40503) >>> 0) % 10_000;
      }
      get qty(): number {
        read();
        return this.id % 50;
      }
    }
    const rows: Row[] = [];
    for (let i = 0; i < count; i++) rows[i] = new Row(i);
    const channel = new MessageChannel();
    let running = true;
    channel.port1.onmessage = () => {
      stats.turn++;
      if (running) channel.port2.postMessage(0);
    };
    channel.port2.postMessage(0);
    return {
      rows,
      stats,
      reset() {
        stats.reads = stats.burst = stats.maxBurst = 0;
      },
      stop() {
        running = false;
        channel.port1.close();
      },
    };
  }
  const pivotColumns: AeGridColumn[] = [
    { id: 'region', header: 'Region' },
    { id: 'segment', header: 'Segment' },
    { id: 'price', header: 'Price', type: 'number' },
    { id: 'qty', header: 'Qty', type: 'number' },
  ];
  const firstPivot = {
    rows: ['region'],
    columns: ['segment'],
    values: [
      { column: 'price', aggregate: 'sum' as const },
      { column: 'qty', aggregate: 'avg' as const },
    ],
  };

  it('reads its fields and its values in slices, never a whole column in one turn', async function () {
    this.timeout(180000);
    const counted = countedRows();
    try {
      const grid = await mount({ columns: pivotColumns, data: counted.rows });
      await grid.whenIdle();
      counted.reset();
      grid.pivot = firstPivot;
      await grid.whenIdle();
      // Four columns of a million rows were read...
      expect(counted.stats.reads).to.be.at.least(4 * count);
      // ...and never a large part of one of them without the event loop getting a turn.
      expect(counted.stats.maxBurst).to.be.at.most(500_000);
      // The result is right: the total of the price over all rows.
      let total = 0;
      for (let i = 0; i < count; i++) total += (Math.imul(i + 7, 40503) >>> 0) % 10_000;
      expect(grid.rowCount).to.equal(4);
      grid.pivot = {
        rows: ['region'],
        values: [{ column: 'price', aggregate: 'sum' }],
        grandTotal: true,
      };
      await grid.whenIdle();
      const totalRow = root(grid).querySelector('.total-row') as HTMLElement;
      expect((totalRow.textContent ?? '').replace(/\D/g, '')).to.contain(String(total));
      // A later pivot over the same columns reads nothing again.
      counted.reset();
      grid.pivot = { rows: ['segment'], columns: ['region'], values: firstPivot.values };
      await grid.whenIdle();
      expect(counted.stats.reads).to.be.lessThan(1000);
      expect(grid.rowCount).to.equal(segments.length);
    } finally {
      counted.stop();
    }
  });

  it('causes no long main-thread task at one million rows', async function () {
    this.timeout(180000);
    const data = Array.from({ length: count }, (_, i) => ({
      region: ['North', 'South', 'East', 'West'][i & 3],
      segment: segments[(Math.imul(i + 1, 2654435761) >>> 8) % segments.length],
      price: (Math.imul(i + 7, 40503) >>> 0) % 10_000,
      qty: i % 50,
    }));
    const grid = await mount({ columns: pivotColumns, data });
    await grid.whenIdle();
    await wait(300);
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) tasks.push(entry.duration);
    });
    observer.observe({ entryTypes: ['longtask'] });
    // The change starts in a task of its own, as a click would.
    await new Promise<void>((resolve) => {
      setTimeout(async () => {
        grid.pivot = firstPivot;
        await wait(0);
        await grid.whenIdle();
        await wait(60);
        resolve();
      }, 30);
    });
    for (const entry of observer.takeRecords()) tasks.push(entry.duration);
    observer.disconnect();
    expect(grid.rowCount).to.equal(4);
    // A long task is one of 50 ms. The test machine is shared, so a task may take up to twice
    // that before this fails; the slicing itself is checked without a clock in the test above.
    const worst = tasks.length ? Math.max(...tasks) : 0;
    expect(worst, `long tasks observed: ${tasks.map(Math.round).join(', ')}`).to.be.lessThan(100);
  });
});

describe('ae-grid evaluation fixes: group keys and sort keys of text come from one order', () => {
  // Strings a collation calls equal ("01" and "1" with numeric ordering, "a" and "A" in some
  // locales) are still different groups, in code-unit order among themselves.
  const values = [
    '1',
    '01',
    '001',
    '10',
    '9',
    'a',
    'A',
    'ä',
    'Ä',
    'a1',
    'a01',
    'a10',
    'a9',
    'B',
    'b',
    'z',
    'Z',
    'é',
    'e',
    'E',
    'résumé',
    'resume',
    'Resume',
    ' lead',
    'tail ',
    '',
    'ß',
    'ss',
    'x-1',
    'x_1',
  ];
  const data = Array.from({ length: 4000 }, (_, i) => {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    return { id: i, label: h % 37 === 0 ? null : values[h % values.length], n: i % 7 };
  });
  const columnsFor = (collation: 'natural' | 'locale' | 'binary'): AeGridColumn[] => [
    { id: 'id', type: 'number' },
    { id: 'label', header: 'Label', collation },
    { id: 'n', type: 'number' },
  ];
  const labels = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('.group-row')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
      )
      .map((rowEl) => (rowEl.querySelector('.group-label') as HTMLElement).textContent);
  const reference = (collation: 'natural' | 'locale' | 'binary') => {
    const unit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const collator = new Intl.Collator(undefined, { numeric: collation !== 'locale' });
    const compare =
      collation === 'binary'
        ? unit
        : (a: string, b: string) => collator.compare(a, b) || unit(a, b);
    // The empty string and null are one group of empty values, shown last.
    const distinct = [...new Set(data.map((row) => row.label).filter((v): v is string => !!v))];
    return distinct.sort(compare);
  };

  for (const collation of ['natural', 'locale', 'binary'] as const) {
    it(`groups in the order of the ${collation} collation, before and after a sort of the column`, async () => {
      const grid = await mount(
        { columns: columnsFor(collation), data, rowId: 'id', group: [{ column: 'label' }] },
        { width: 600, height: 1400 },
      );
      await grid.whenIdle();
      const want = reference(collation);
      const shown = labels(grid);
      expect(shown.length).to.equal(want.length + 1);
      expect(shown.slice(0, want.length)).to.deep.equal(want.map((value) => `Label: ${value}`));
      // Sorting the column uses the same order and leaves the groups as they are.
      grid.sort = [{ column: 'label', direction: 'asc' }];
      await grid.whenIdle();
      expect(labels(grid)).to.deep.equal(shown);
      // The other way round on fresh data: sort first, then group; and after an edit.
      grid.group = [];
      grid.data = data.map((row) => ({ ...row }));
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(data.length);
      grid.group = [{ column: 'label' }];
      await grid.whenIdle();
      expect(labels(grid)).to.deep.equal(shown);
      grid.sort = [{ column: 'label', direction: 'desc' }];
      await grid.whenIdle();
      const reversed = labels(grid);
      expect(reversed.slice(-want.length - 1, -1).length).to.equal(want.length);
      expect([...reversed].filter((text) => text !== shown[shown.length - 1])).to.deep.equal(
        want.map((value) => `Label: ${value}`).reverse(),
      );
    });
  }
});

describe('ae-grid evaluation fixes: top N and bottom N number filters', () => {
  // Scores with ties at the cut: 90 three times, 10 twice; two rows have none.
  const scores = [50, 90, 10, 90, 70, null, 90, 10, 30, 80, null, 60];
  const rowsOf = () =>
    scores.map((score, i) => ({ id: i, team: i % 2 ? 'odd' : 'even', score, name: `row ${i}` }));
  const scoreColumns: AeGridColumn[] = [
    { id: 'id', type: 'number' },
    { id: 'team' },
    { id: 'score', header: 'Score', type: 'number' },
    { id: 'name' },
  ];
  const ids = (grid: AeGrid) =>
    Array.from({ length: grid.rowCount }, (_, r) =>
      Number((grid.getCellElement(r, 'id') as HTMLElement).textContent),
    );

  it('keeps the rows with the N largest or smallest values, ties included, of the rows the other filters leave', async () => {
    const grid = await mount(
      { columns: scoreColumns, data: rowsOf(), rowId: 'id' },
      { width: 700, height: 600 },
    );
    grid.filters = { score: { kind: 'number', op: 'top', value: 2 } };
    await grid.whenIdle();
    // The two largest are 90 and 90; the third 90 ties with the last of them and stays.
    expect(ids(grid)).to.deep.equal([1, 3, 6]);
    grid.filters = { score: { kind: 'number', op: 'top', value: 4 } };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([1, 3, 6, 9]);
    grid.filters = { score: { kind: 'number', op: 'bottom', value: 1 } };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([2, 7]);
    // More than there are: every row that has a value; rows without one never pass.
    grid.filters = { score: { kind: 'number', op: 'bottom', value: 500 } };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([0, 1, 2, 3, 4, 6, 7, 8, 9, 11]);

    // Over the rows the other filters and the quick filter leave: the top 2 of the even rows.
    grid.filters = {
      team: { kind: 'text', op: 'equals', value: 'even' },
      score: { kind: 'number', op: 'top', value: 2 },
    };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([4, 6]);
    grid.filters = { score: { kind: 'number', op: 'top', value: 1 } };
    grid.quickFilter = 'odd';
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([1, 3]);
    grid.quickFilter = '';
    // Two such filters: each is decided over the same rows, and a row has to pass both.
    grid.filters = {
      score: { kind: 'number', op: 'top', value: 5 },
      id: { kind: 'number', op: 'bottom', value: 5 },
    };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([1, 3, 4]);

    // The value list of another column counts the rows that are left, as for any other filter.
    grid.filters = { score: { kind: 'number', op: 'top', value: 2 } };
    await grid.whenIdle();
    grid.openColumnFilter('name');
    await grid.whenIdle();
    const mode = root(grid).querySelector<HTMLSelectElement>('[part~="filter-panel"] select');
    if (mode && mode.value !== 'values') {
      mode.value = 'values';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (let i = 0; i < 200 && root(grid).querySelectorAll('[role="option"]').length === 0; i++) {
      await wait(10);
    }
    // An option is a check mark, the value and its count.
    const listed = [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')].map(
      (el) => el.children[1].textContent,
    );
    expect(listed).to.deep.equal(['row 1', 'row 3', 'row 6']);
    press(grid, 'Escape');
    await grid.whenIdle();

    // The filter is data: it is read back as it was set and travels in the view.
    grid.filters = { score: { kind: 'number', op: 'top', value: 3 } };
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ score: { kind: 'number', op: 'top', value: 3 } });
    const view = JSON.parse(JSON.stringify(grid.view));
    const other = await mount({ columns: scoreColumns, data: rowsOf(), rowId: 'id' });
    other.view = view;
    await other.whenIdle();
    expect(ids(other)).to.deep.equal([1, 3, 6]);
    // Sorting orders the rows that are left.
    grid.sort = [{ column: 'id', direction: 'desc' }];
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([6, 3, 1]);
    // Edits are followed: a new largest value joins, and the 90s stay (ties).
    grid.sort = [];
    grid.editMode = 'apply';
    grid.applyEdits([{ rowId: 8, columnId: 'score', value: 95 }]);
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([1, 3, 6, 8]);
  });

  it('is shown in words in the header and the filter row, and can be set in the filter panel', async () => {
    const grid = await mount(
      { columns: scoreColumns, data: rowsOf(), rowId: 'id', filterRow: true },
      { width: 700, height: 600 },
    );
    grid.filters = { score: { kind: 'number', op: 'top', value: 3 } };
    await grid.whenIdle();
    const summary = root(grid).querySelector('[part="filter-summary"]') as HTMLElement;
    expect(summary.textContent).to.equal('top 3');
    expect(summary.getAttribute('aria-label')).to.equal('Filter Score: top 3');
    await expect(grid).to.be.accessible();
    // The panel: the operator is listed for the first condition, with N as its value.
    summary.click();
    await grid.whenIdle();
    const panel = root(grid).querySelector('[part~="filter-panel"]') as HTMLElement;
    const selects = [...panel.querySelectorAll<HTMLSelectElement>('.filter-condition-row select')];
    expect(selects[0].value).to.equal('top');
    const options = (select: HTMLSelectElement) => [...select.options].map((o) => o.value);
    expect(options(selects[0])).to.include.members(['top', 'bottom']);
    // No second condition beside it: the N largest is a statement about the whole column.
    expect((selects[1].closest('.filter-condition-row') as HTMLElement).hidden).to.equal(true);
    expect(options(selects[1]).includes('top')).to.equal(false);
    const input = panel.querySelector('input[type="number"]') as HTMLInputElement;
    expect(input.value).to.equal('3');
    selects[0].value = 'bottom';
    selects[0].dispatchEvent(new Event('change', { bubbles: true }));
    input.value = '1';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ score: { kind: 'number', op: 'bottom', value: 1 } });
    expect(ids(grid)).to.deep.equal([2, 7]);
    // Half a row or none is not a count: nothing is applied until the number is whole.
    input.value = '1.5';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ score: { kind: 'number', op: 'bottom', value: 1 } });
  });

  it('refuses a count that is not a whole number of at least 1, and a place inside two conditions', async () => {
    const grid = await mount({ columns: scoreColumns, data: rowsOf(), rowId: 'id' });
    for (const value of [0, -2, 1.5, 'many', undefined, 2_000_000_000]) {
      grid.filters = { score: { kind: 'number', op: 'top', value } as never };
      await grid.whenIdle();
      expect(grid.filters.score.kind, `top ${String(value)}`).to.equal('invalid');
      expect(grid.rowCount).to.equal(0);
    }
    grid.filters = {
      score: {
        kind: 'compound',
        join: 'and',
        conditions: [
          { kind: 'number', op: 'top', value: 3 },
          { kind: 'number', op: 'gt', value: 5 },
        ],
      },
    };
    await grid.whenIdle();
    expect(grid.filters.score.kind).to.equal('invalid');
    // A whole number given as text is a count.
    grid.filters = { score: { kind: 'number', op: 'top', value: '2' } };
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ score: { kind: 'number', op: 'top', value: 2 } });
    expect(grid.rowCount).to.equal(3);
  });

  it('is exact in the Worker, for doubles and for integers beyond 2^53', async function () {
    this.timeout(60000);
    const count = 120_000;
    const base = 9007199254740992n; // 2^53
    const data = Array.from({ length: count }, (_, i) => ({
      id: i,
      price: (Math.imul(i + 3, 2654435761) >>> 0) % 5000,
      // As doubles 2^53+1 and 2^53+2 are one value; as integers they are not.
      big: i === 77 ? base + 3n : i === 500 ? base + 2n : i === 99_999 ? base + 1n : BigInt(i),
    }));
    const grid = await mount({
      columns: [
        { id: 'id', type: 'number' },
        { id: 'price', type: 'number' },
        { id: 'big', type: 'number' },
      ],
      data,
      rowId: 'id',
    });
    grid.filters = { price: { kind: 'number', op: 'top', value: 100 } };
    await grid.whenIdle();
    const sorted = data.map((row) => row.price).sort((a, b) => b - a);
    const cut = sorted[99];
    expect(grid.rowCount).to.equal(data.filter((row) => row.price >= cut).length);
    expect(grid.rowCount).to.be.at.least(100);
    grid.filters = { big: { kind: 'number', op: 'top', value: 2 } };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([77, 500]);
    grid.filters = {
      big: { kind: 'number', op: 'bottom', value: 3 },
      price: { kind: 'number', op: 'gte', value: 0 },
    };
    await grid.whenIdle();
    expect(ids(grid)).to.deep.equal([0, 1, 2]);
  });
});
