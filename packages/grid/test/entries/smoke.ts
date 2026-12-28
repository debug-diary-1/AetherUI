/**
 * The same checks for the core plus ONE feature entry. Each `test/entries/<feature>.test.ts`
 * imports the core, that feature's entry and this module; the test runner gives every file its
 * own page, so nothing else is registered. A feature that needs another one imports it in its
 * entry (`src/features/`), and `needs` here says so.
 */
import { expect, fixture, html } from '@open-wc/testing';
import { defineAeGrid } from '../../src/core';
import type { AeGrid } from '../../src/core';
import { hasLayer, LAYER_ORDER } from '../../src/internal/layers';
import type { LayerName } from '../../src/internal/layers';

export const columns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140, editable: true },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number' as const,
    width: 110,
    aggregate: 'sum' as const,
  },
];
export const data = Array.from({ length: 300 }, (_, i) => ({
  id: `r${i}`,
  name: `Name ${String(i % 7)}`,
  amount: (i * 37) % 101,
}));

export const rowCount = (grid: AeGrid) => Number(grid.getAttribute('aria-rowcount'));
export const part = (grid: AeGrid, name: string) =>
  grid.shadowRoot!.querySelector<HTMLElement>(`[part~="${name}"]`);

export async function mount(props: Record<string, unknown> = {}) {
  const grid = await fixture<AeGrid>(
    html`<ae-grid aria-label="Entry grid" style="width:700px;height:320px"></ae-grid>`,
  );
  Object.assign(grid, { columns, data, rowId: 'id', ...props });
  await grid.whenIdle();
  return grid;
}

export function smoke(
  feature: LayerName,
  needs: LayerName[],
  exercise: (grid: AeGrid) => Promise<void> | void,
  props: Record<string, unknown> = {},
) {
  defineAeGrid();

  describe(`ae-grid core + ${feature}`, () => {
    let warnings: string[] = [];
    let errors: unknown[] = [];
    const realWarn = console.warn;
    const realError = console.error;
    const onError = (event: ErrorEvent | PromiseRejectionEvent) =>
      errors.push('reason' in event ? String(event.reason) : event.message);

    beforeEach(() => {
      warnings = [];
      errors = [];
      console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
      console.error = (...args: unknown[]) => errors.push(args.join(' '));
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onError);
    });

    afterEach(() => {
      console.warn = realWarn;
      console.error = realError;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onError);
      expect(errors, 'errors on the page').to.deep.equal([]);
      expect(
        warnings.filter((text) => text.includes('is not loaded')),
        'reports of missing features',
      ).to.deep.equal([]);
    });

    it('registers the feature and what it needs, nothing else', () => {
      expect(LAYER_ORDER.filter((name) => hasLayer(name))).to.have.members([feature, ...needs]);
    });

    it('renders, sorts, filters and follows the keyboard', async () => {
      const grid = await mount(props);
      expect(rowCount(grid)).to.be.greaterThan(1);
      grid.sort = [{ column: 'amount', direction: 'desc' }];
      await grid.whenIdle();
      grid.quickFilter = 'Name 3';
      await grid.whenIdle();
      grid.quickFilter = '';
      grid.sort = [];
      await grid.whenIdle();

      grid.focusCell(0, 'id');
      await grid.whenIdle();
      for (const key of ['ArrowDown', 'ArrowRight', 'PageDown', 'Home', 'Enter', 'Escape', 'F2']) {
        (grid.shadowRoot!.activeElement ?? grid).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }),
        );
        await grid.whenIdle();
      }
      grid.stopEditing(true);
      await grid.whenIdle();
      await expect(grid).to.be.accessible();
    });

    it('does its own work', async () => {
      const grid = await mount(props);
      await exercise(grid);
      await grid.whenIdle();
    });

    it('survives being removed and put back', async () => {
      const grid = await mount(props);
      const parent = grid.parentElement!;
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      expect(rowCount(grid)).to.be.greaterThan(1);
    });
  });
}
