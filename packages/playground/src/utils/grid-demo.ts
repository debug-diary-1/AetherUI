import type { AeGrid } from '@aetherui-kit/grid';
import {
  createShipments,
  shipmentColumnGroups,
  shipmentColumns,
  shipmentDetail,
  shipmentPivot,
} from '../data/grid-demo-data';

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

  // The switches: each one turns a plain-data setting on the grid on or off.
  // A switch that starts checked (a variant) is applied at once.
  const option = (id: string, apply: (checked: boolean) => void) => {
    const control = root.querySelector<HTMLElement & { checked: boolean }>(`#${id}`);
    if (!control) return;
    apply(control.hasAttribute('checked'));
    control.addEventListener('ae-switch-change', (event) =>
      apply((event as CustomEvent<{ checked: boolean }>).detail.checked),
    );
  };
  option('grid-pivot', (checked) => {
    grid.pivot = checked ? shipmentPivot : null;
    // A pivot shows aggregates under its own header rows, so these settings
    // have nothing to act on until the rows are shown again.
    for (const id of ['grid-column-groups', 'grid-row-numbers', 'grid-detail', 'grid-group']) {
      root.querySelector(`#${id}`)?.toggleAttribute('disabled', checked);
    }
  });
  option('grid-column-groups', (checked) => {
    grid.columnGroups = checked ? shipmentColumnGroups : [];
  });
  option('grid-status-bar', (checked) => {
    grid.statusBar = checked;
  });
  option('grid-row-numbers', (checked) => {
    grid.rowNumbers = checked;
  });
  option('grid-detail', (checked) => {
    grid.detail = checked ? shipmentDetail : null;
  });
  option('grid-rtl', (checked) => {
    grid.dir = checked ? 'rtl' : 'ltr';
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
