/**
 * Problems found by an independent evaluation of the packed grid. Each test fails on the grid as
 * it was evaluated.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn } from '../src/index';
import { mount, people, peopleColumns, press, root } from './helpers';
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
