/**
 * The stylesheet in pieces: the core alone carries no rules of a feature, a feature's entry adds
 * its own, and the pieces keep the order they have in the whole sheet. This file imports the core
 * first and a feature later, inside a test; the test runner gives every file its own page.
 */
import { expect, fixture, html } from '@open-wc/testing';
import { css } from 'lit';
import { AeGrid as AeGridClass, defineAeGrid } from '../src/core';
import type { AeGrid } from '../src/core';
import { gridStyles, registerStyles, registeredStyleOrders } from '../src/internal/style-registry';
import { coreStyles } from '../src/styles/core';
import { allStylePieces } from './all-style-pieces';

defineAeGrid();

const mount = async () => {
  const grid = await fixture<AeGrid>(
    html`<ae-grid aria-label="Styles" style="width:400px;height:200px"></ae-grid>`,
  );
  Object.assign(grid, { columns: [{ id: 'id' }], data: [{ id: 'a' }], rowId: 'id' });
  await grid.whenIdle();
  return grid;
};
const sheetText = (grid: AeGrid) =>
  [...grid.shadowRoot!.adoptedStyleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .map((rule) => rule.cssText)
    .join('\n');

describe('the grid stylesheet in pieces', () => {
  it('gives a core grid the core rules and no rule of a feature', async () => {
    const grid = await mount();
    const text = sheetText(grid);
    expect(text).to.include('.header-cell');
    for (const selector of [
      '.side-tab',
      '.pager-button',
      '.editor-input',
      '.adv-bar',
      '.detail-toggle',
    ])
      expect(text, selector).not.to.include(selector);
    expect(registeredStyleOrders()).to.deep.equal(coreStyles.map(([order]) => order));
    // The cells are laid out: the core sheet is enough to draw rows.
    const cell = grid.shadowRoot!.querySelector<HTMLElement>('[role="gridcell"]')!;
    expect(getComputedStyle(cell).position).to.equal('absolute');
  });

  it("adds a feature's rules for grids created after its entry is imported", async () => {
    const before = await mount();
    await import('../src/features/pagination');
    const after = await mount();
    expect(sheetText(before)).not.to.include('.pager-button');
    expect(sheetText(after)).to.include('.pager-button');
    // One sheet per set of pieces, shared by the grids that have it.
    expect(after.shadowRoot!.adoptedStyleSheets[0]).to.equal(
      (await mount()).shadowRoot!.adoptedStyleSheets[0],
    );
  });

  it('keeps the pieces in the order of the whole sheet, however they arrive', async () => {
    await import('../src/features/side-bar');
    await import('../src/features/editing');
    const orders = registeredStyleOrders();
    expect(orders).to.deep.equal([...orders].sort((a, b) => a - b));
    expect(new Set(orders).size).to.equal(orders.length);
    const text = gridStyles().cssText;
    // Core and feature pieces alike sit in the sheet in the order of their numbers.
    const registered = new Set(orders);
    const places = allStylePieces
      .filter(([order]) => registered.has(order))
      .sort((a, b) => a[0] - b[0])
      .map(([, piece]) => text.indexOf(piece.cssText));
    expect(places.length).to.be.greaterThan(coreStyles.length);
    expect(places.every((place) => place >= 0)).to.equal(true);
    expect(places).to.deep.equal([...places].sort((a, b) => a - b));
  });

  it("keeps the styles of a subclass, after the grid's own", async () => {
    const extra = css`
      :host {
        outline: 3px solid rgb(1, 2, 3);
      }
    `;
    class Styled extends AeGridClass {
      static styles = [super.styles, extra];
    }
    customElements.define('styled-grid', Styled);
    const grid = document.createElement('styled-grid') as AeGrid;
    grid.setAttribute('aria-label', 'Styled');
    Object.assign(grid, { columns: [{ id: 'id' }], data: [{ id: 'a' }], rowId: 'id' });
    document.body.append(grid);
    await grid.whenIdle();
    const sheets = grid.shadowRoot!.adoptedStyleSheets;
    expect(sheets[0]).to.equal(gridStyles().styleSheet);
    expect(sheets.at(-1)).to.equal(extra.styleSheet);
    expect(getComputedStyle(grid).outlineColor).to.equal('rgb(1, 2, 3)');
    expect(grid.shadowRoot!.querySelector('[role="gridcell"]')).to.not.equal(null);
    grid.remove();
  });

  it('registers a piece once and refuses another piece in its place', () => {
    const count = registeredStyleOrders().length;
    registerStyles(coreStyles);
    expect(registeredStyleOrders().length).to.equal(count);
    expect(() =>
      registerStyles([
        [
          coreStyles[0][0],
          css`
            .other {
            }
          `,
        ],
      ]),
    ).to.throw(/share the place/);
  });
});
