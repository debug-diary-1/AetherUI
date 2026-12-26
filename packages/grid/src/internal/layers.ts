import { columnMenuLayer } from './column-menu.js';
import type { GridLayer } from './contracts.js';

/**
 * The feature layers of `<ae-grid>`, in the order they receive input. Each feature slice (cell
 * editing, range selection, grouping, header menus, ...) lives in its own module that exports a
 * factory, and adds ONE line here. A factory is called once per grid instance.
 */
export const layerFactories: ReadonlyArray<() => GridLayer> = [
  columnMenuLayer, // header menus, filter UI, column reorder/hide/pin, column chooser
];
