import type { AeGrid } from '@aetherui-kit/grid';
import { createShipments, shipmentColumns } from '../data/grid-demo-data';

const wired = new WeakSet<Element>();
const integer = new Intl.NumberFormat('en-US');

/**
 * Gives the Grid demo its columns, rows and toolbar behaviour. Columns and data
 * are properties, so they cannot be part of the demo's HTML.
 */
export function wireGridDemo(root: Element): void {
  const grid = root.querySelector<AeGrid>('ae-grid');
  if (!grid || wired.has(grid)) return;
  wired.add(grid);

  const status = root.querySelector<HTMLElement>('#grid-status');
  const groupButton = root.querySelector<HTMLElement>('#grid-group');
  const on = (id: string, type: string, listener: (event: Event) => void) =>
    root.querySelector(`#${id}`)?.addEventListener(type, listener);

  const showGrouping = () => {
    if (groupButton)
      groupButton.textContent = grid.group.length > 0 ? 'Ungroup' : 'Group by region';
  };
  const setGrouped = (grouped: boolean) => {
    grid.group = grouped ? [{ column: 'region' }] : [];
    grid.grandTotal = grouped;
  };

  grid.columns = shipmentColumns;
  // Fresh rows per demo instance: edits are written into this array in place.
  grid.data = createShipments();
  if (grid.dataset.pgGrouped !== undefined) setGrouped(true);
  showGrouping();

  grid.addEventListener('ae-grid-group', showGrouping);
  grid.addEventListener('ae-grid-render', () => {
    if (!status) return;
    const text = `${integer.format(grid.filteredRowCount)} of ${integer.format(grid.totalRowCount)} shipments`;
    if (status.textContent !== text) status.textContent = text;
  });

  on('grid-quick-filter', 'ae-input-input', (event) => {
    grid.quickFilter = (event as CustomEvent<{ value: string }>).detail.value;
  });
  on('grid-group', 'click', () => setGrouped(grid.group.length === 0));
  on('grid-undo', 'click', () => grid.undo());
  on('grid-redo', 'click', () => grid.redo());
  on('grid-export-csv', 'click', () => void grid.exportCsv({ downloadFileName: 'shipments.csv' }));
  on(
    'grid-export-xlsx',
    'click',
    () => void grid.exportXlsx({ sheetName: 'Shipments', downloadFileName: 'shipments.xlsx' }),
  );
}
