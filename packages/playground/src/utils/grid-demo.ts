import type { AeGrid } from '@aetherui-kit/grid';
import {
  createShipments,
  shipmentChart,
  shipmentTimeChart,
  shipmentColumnGroups,
  shipmentColumnsWith,
  shipmentDetail,
  shipmentNotes,
  shipmentPagination,
  shipmentPivot,
  shipmentSpanSort,
  shipmentTopGroups,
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

  // Cell displays, richer editors, the calculated column and merged cells are keys of
  // a column, so their switches assign the columns again.
  const chosen = { displays: false, editors: false, formula: false, merged: false };
  grid.columns = shipmentColumnsWith(chosen);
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
  const pivotSwitch = root.querySelector<HTMLElement & { checked: boolean }>('#grid-pivot');
  const saveButton = root.querySelector<HTMLElement & { disabled: boolean }>('#grid-save');
  const discardButton = root.querySelector<HTMLElement & { disabled: boolean }>('#grid-discard');
  const showPending = () => {
    // A commit is refused while a pivot is shown; discarding still works.
    if (saveButton) saveButton.disabled = grid.pendingCount === 0 || grid.pivot !== null;
    if (discardButton) discardButton.disabled = grid.pendingCount === 0;
  };
  const showPivot = () => {
    const pivoted = grid.pivot !== null;
    if (pivotSwitch && pivotSwitch.checked !== pivoted) pivotSwitch.checked = pivoted;
    // A pivot shows aggregates under its own header rows, so these settings
    // have nothing to act on until the rows are shown again.
    for (const id of [
      'grid-column-groups',
      'grid-row-numbers',
      'grid-detail',
      'grid-group',
      'grid-top-groups',
    ]) {
      root.querySelector(`#${id}`)?.toggleAttribute('disabled', pivoted);
    }
    showPending();
  };
  option('grid-pivot', (checked) => {
    grid.pivot = checked ? shipmentPivot : null;
    showPivot();
  });
  // The side bar can build and remove a pivot too, so the switch follows the grid.
  grid.addEventListener('ae-grid-pivot', showPivot);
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

  // The tools.
  option('grid-side-bar', (checked) => {
    grid.sideBar = checked;
  });
  option('grid-filter-bar', (checked) => {
    grid.advancedFilterBar = checked;
  });
  option('grid-fill-handle', (checked) => {
    grid.fillHandle = checked;
  });
  option('grid-notes', (checked) => {
    grid.notes = checked ? shipmentNotes.map((note) => ({ ...note })) : [];
  });
  option('grid-batch', (checked) => {
    // Turning batch edits off lets go of what is held.
    if (!checked) grid.discardEdits();
    grid.editBatch = checked;
    showPending();
  });
  grid.addEventListener('ae-grid-pending-change', showPending);
  for (const key of ['displays', 'editors', 'formula', 'merged'] as const) {
    option(`grid-${key}`, (checked) => {
      if (chosen[key] === checked) return;
      chosen[key] = checked;
      grid.columns = shipmentColumnsWith(chosen);
      // Equal values have to be next to each other to merge.
      if (key === 'merged' && checked) grid.sort = shipmentSpanSort;
    });
  }

  // Pages, the two charts and the largest groups.
  option('grid-pagination', (checked) => {
    grid.pagination = checked ? shipmentPagination : false;
  });
  const shown = { region: false, day: false };
  const applyCharts = (): void => {
    const both = shown.region && shown.day;
    // Two charts stand side by side under the rows: give them and the rows more room.
    grid.style.height = both ? '40rem' : '';
    grid.style.setProperty('--ae-grid-chart-height', both ? '18rem' : '10rem');
    grid.charting = shown.region || shown.day;
    grid.charts = [...(shown.region ? shipmentChart : []), ...(shown.day ? shipmentTimeChart : [])];
  };
  option('grid-chart', (checked) => {
    shown.region = checked;
    applyCharts();
  });
  option('grid-time-chart', (checked) => {
    shown.day = checked;
    applyCharts();
  });
  const topSwitch = root.querySelector<HTMLElement & { checked: boolean }>('#grid-top-groups');
  option('grid-top-groups', (checked) => {
    // A variant that starts grouped keeps its groups when this switch starts off.
    if (!checked && !grid.group.some((item) => item.limit !== undefined)) return;
    grid.group = checked ? shipmentTopGroups : [];
    grid.grandTotal = checked;
  });
  // The Group button and the side bar change the groups too, so the switch follows the grid.
  grid.addEventListener('ae-grid-group', () => {
    const limited = grid.group.some((item) => item.limit !== undefined);
    if (topSwitch && topSwitch.checked !== limited) topSwitch.checked = limited;
  });

  on('grid-quick-filter', 'ae-input-input', (event) => {
    grid.quickFilter = (event as CustomEvent<{ value: string }>).detail.value;
  });
  on('grid-group', 'click', () => setGrouped(grid.group.length === 0));
  on('grid-find', 'click', () => grid.openFind());
  on('grid-save', 'click', () => void grid.commitEdits());
  on('grid-discard', 'click', () => void grid.discardEdits());
  on('grid-undo', 'click', () => grid.undo());
  on('grid-redo', 'click', () => grid.redo());
  on('grid-export-csv', 'click', () => void grid.exportCsv({ downloadFileName: 'shipments.csv' }));
  on(
    'grid-export-xlsx',
    'click',
    () => void grid.exportXlsx({ sheetName: 'Shipments', downloadFileName: 'shipments.xlsx' }),
  );
  on(
    'grid-export-pdf',
    'click',
    () =>
      void grid.exportPdf({
        title: 'Shipments',
        orientation: 'landscape',
        downloadFileName: 'shipments.pdf',
      }),
  );
}
