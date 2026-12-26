/**
 * Problems found by an independent evaluation of the packed grid. Each test fails on the grid as
 * it was evaluated.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { columnar, mount, people, peopleColumns, press, root } from './helpers';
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
    // The header is named already: the tooltip is not read a second time.
    expect(cut.getAttribute('aria-label')).to.equal(longHeader);
    expect(cut.hasAttribute('aria-describedby')).to.equal(false);
    await expect(grid).to.be.accessible();
    over(cut, grid.getCellElement(-1, 'short'), 'pointerout');
    expect(tooltip(grid) === null, 'no tooltip').to.equal(true);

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
    expect(took).to.be.lessThan(50);
  });
});
