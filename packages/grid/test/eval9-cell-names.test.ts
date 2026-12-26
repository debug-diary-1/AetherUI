/**
 * A cell of the grid that holds controls (the pager, the status-bar items of an application)
 * has no name of its own: a name on the cell would be read in place of what the cell shows.
 * The controls are in a named group inside it.
 */
import { expect } from '@open-wc/testing';
import { AeGrid as AeGridClass } from '../src/index';
import type { AeGrid, AeGridStatusItemContext } from '../src/index';
import { SCHEMES, accessibleNode, resetScheme, scan, useScheme } from './accessibility';
import { mount, people, peopleColumns, root } from './helpers';
import { keyPress, mouseClick } from './input';
import { sales, serverGrid } from './server-fake';

const q = <T extends HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector(selector) as T | null;

/** The scan of the grid as it is now, in each color scheme, with and without theme colors. */
async function scanEverywhere(grid: AeGrid, what: string): Promise<void> {
  try {
    for (const scheme of SCHEMES) {
      for (const themed of scheme === 'forced' ? [false] : [false, true]) {
        await useScheme(grid, scheme, themed);
        expect(await scan(grid), `${what}, ${scheme}${themed ? ', themed' : ''}`).to.deep.equal([]);
      }
    }
  } finally {
    await resetScheme(grid);
  }
}

describe('ae-grid: a cell that holds controls has no name that hides them', () => {
  const pager = (grid: AeGrid) => q(grid, '[part="pager"]') as HTMLElement;
  const status = (grid: AeGrid) => (q(grid, '[part="pager-status"]') as HTMLElement).textContent;
  const sizes = (grid: AeGrid) => q<HTMLSelectElement>(grid, '[part="pager-size"]') as HTMLElement;

  /** The cell is a cell of the grid without a name of its own; the pager in it is a named group. */
  async function structure(grid: AeGrid, what: string): Promise<void> {
    const cell = pager(grid).parentElement as HTMLElement;
    expect(cell.getAttribute('role'), what).to.equal('gridcell');
    expect(cell.hasAttribute('aria-label'), what).to.equal(false);
    expect(cell.hasAttribute('aria-labelledby'), what).to.equal(false);
    expect((cell.parentElement as HTMLElement).getAttribute('role'), what).to.equal('row');
    const group = await accessibleNode(pager(grid));
    expect(group.role, what).to.equal('group');
    expect(group.name, what).to.equal('Pagination');
    // The controls in it are in the accessibility tree, each under its own name.
    const next = await accessibleNode(q(grid, '[data-go="next"]') as HTMLElement);
    expect([next.ignored, next.role, next.name], what).to.deep.equal([
      false,
      'button',
      'Next page',
    ]);
    const field = await accessibleNode(q(grid, '[part="pager-page"]') as HTMLElement);
    expect([field.ignored, field.role, field.name], what).to.deep.equal([
      false,
      'spinbutton',
      'Page',
    ]);
  }

  it('the pager: every state, in light, dark and forced colors', async function () {
    this.timeout(120000);
    const grid = await mount(
      {
        columns: peopleColumns,
        data: people(600),
        rowId: 'id',
        pagination: { pageSize: 50 },
      },
      { width: 900, height: 400 },
    );
    grid.setAttribute('aria-label', 'People');
    await grid.whenIdle();
    expect(status(grid)).to.equal('1–50 of 600');
    await structure(grid, 'first page');
    await scanEverywhere(grid, 'first page');
    grid.goToPage(6);
    await grid.whenIdle();
    expect(status(grid)).to.equal('251–300 of 600');
    await structure(grid, 'a middle page');
    await scanEverywhere(grid, 'a middle page');
    grid.goToPage('last');
    await grid.whenIdle();
    expect(status(grid)).to.equal('551–600 of 600');
    await structure(grid, 'last page');
    await scanEverywhere(grid, 'last page');
    // The list of sizes, open: a real click on the control.
    const box = sizes(grid).getBoundingClientRect();
    await mouseClick(Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2));
    expect(root(grid).activeElement === sizes(grid)).to.equal(true);
    await structure(grid, 'sizes open');
    await scanEverywhere(grid, 'sizes open');
    await keyPress('Escape');
    // No rows at all.
    grid.filters = { name: { kind: 'text', op: 'equals', value: 'nobody has this name' } };
    await grid.whenIdle();
    expect(status(grid)).to.equal('No rows to page');
    await structure(grid, 'no rows');
    await scanEverywhere(grid, 'no rows');
    // A page that fits the height, and a narrow grid, where the words go and the buttons stay.
    grid.filters = {};
    grid.pagination = { pageSize: 'auto' };
    await grid.whenIdle();
    await structure(grid, 'fit');
    await scanEverywhere(grid, 'fit');
    grid.style.width = '390px';
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await grid.whenIdle();
    await structure(grid, 'narrow');
    // The list of sizes keeps its name where its label is not shown.
    const list = await accessibleNode(sizes(grid));
    expect([list.ignored, list.role, list.name]).to.deep.equal([
      false,
      'combobox',
      'Rows per page',
    ]);
    await scanEverywhere(grid, 'narrow');
  });

  it('the pager of a server that has not said how many rows there are', async function () {
    this.timeout(120000);
    const { grid } = await serverGrid(
      sales(240),
      {},
      { pagination: { pageSize: 25 } },
      { silentCount: true },
    );
    grid.setAttribute('aria-label', 'Sales');
    await grid.whenIdle();
    expect(status(grid)).to.equal('1–25');
    expect(grid.getPage()).to.deep.include({ page: 1, pageSize: 25 });
    await structure(grid, 'unknown count');
    await scanEverywhere(grid, 'unknown count');
  });

  it('custom status-bar items: a named group in a cell without a name', async function () {
    this.timeout(120000);
    const name = `eval9-status-${Date.now()}`;
    AeGridClass.registerStatusItem(name, {
      create(context: AeGridStatusItemContext) {
        const params = context.params as { text: string; buttons: string[] };
        const text = document.createElement('span');
        text.textContent = params.text;
        context.element.appendChild(text);
        for (const label of params.buttons) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          context.element.appendChild(button);
        }
      },
    });
    const grid = await mount(
      {
        columns: peopleColumns,
        data: people(600),
        rowId: 'id',
        statusBar: true,
        allowCustomStatusItems: true,
        pagination: { pageSize: 50 },
        statusItems: [
          { kind: 'custom', name, params: { text: 'Synced a minute ago', buttons: ['Refresh'] } },
          { kind: 'custom', name, align: 'start', params: { text: 'Draft', buttons: ['A', 'B'] } },
        ],
      },
      { width: 900, height: 400 },
    );
    grid.setAttribute('aria-label', 'People');
    await grid.whenIdle();
    const rows = [...root(grid).querySelectorAll<HTMLElement>('[part="status-items"]')];
    expect(rows.length).to.equal(2);
    for (const row of rows) {
      expect(row.getAttribute('role')).to.equal('row');
      const cell = row.firstElementChild as HTMLElement;
      expect(cell.getAttribute('role')).to.equal('gridcell');
      expect(cell.hasAttribute('aria-label')).to.equal(false);
      const group = cell.firstElementChild as HTMLElement;
      expect(cell.childElementCount).to.equal(1);
      const node = await accessibleNode(group);
      expect(node.role).to.equal('group');
      expect(node.name).to.equal('Status bar items');
      // The items are in the group, in the accessibility tree under their own names.
      expect(group.querySelectorAll('[part~="status-custom"]').length).to.equal(1);
      const button = group.querySelector('button') as HTMLElement;
      const item = await accessibleNode(button);
      expect([item.ignored, item.role, item.name]).to.deep.equal([
        false,
        'button',
        button.textContent,
      ]);
    }
    // Still one stop per side with the arrows inside it.
    const buttons = [...rows[0].querySelectorAll('button'), ...rows[1].querySelectorAll('button')];
    const draft = buttons.filter((button) => ['A', 'B'].includes(button.textContent as string));
    expect(draft.map((button) => button.tabIndex)).to.deep.equal([0, -1]);
    draft[0].focus();
    await keyPress('ArrowRight');
    expect(root(grid).activeElement === draft[1]).to.equal(true);
    // The items stay side by side as they were.
    const first = draft[0].getBoundingClientRect();
    const second = draft[1].getBoundingClientRect();
    expect(Math.abs(first.top - second.top)).to.be.below(1);
    expect(second.left).to.be.greaterThan(first.right - 1);
    await scanEverywhere(grid, 'custom status items, first page');
    grid.goToPage('last');
    await grid.whenIdle();
    await scanEverywhere(grid, 'custom status items, last page');
    // Another language: the group is named, the cell is not.
    grid.messages = { statusItemsLabel: 'Eigene Anzeigen', pagerLabel: 'Seiten' };
    await grid.whenIdle();
    const group = q(grid, '[part="status-items"] [role="group"]') as HTMLElement;
    expect((await accessibleNode(group)).name).to.equal('Eigene Anzeigen');
    expect((await accessibleNode(pager(grid))).name).to.equal('Seiten');
    expect(
      root(grid).querySelectorAll('[role="gridcell"][aria-label]:has(button, select)').length,
    ).to.equal(0);
  });
});
