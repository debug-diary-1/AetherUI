/**
 * Where the element finds the column UI (header menus, filter panels, the column chooser) of a
 * grid. Its own module, so the element's methods can ask for it without importing the feature.
 */
import type { AeGridChangeSource } from '../types.js';

/** What the element's public methods reach of this layer. */
export interface ColumnUi {
  openMenu(columnId: string): void;
  openFilter(columnId: string): void;
  openChooser(): void;
  close(): void;
  autoSize(columnIds: string[] | undefined, source: AeGridChangeSource): void;
}

/** Filled by the column menu layer when it connects. */
export const columnUis = new WeakMap<HTMLElement, ColumnUi>();

/** The column UI of a grid element, once the grid has rendered. */
export function columnUi(element: HTMLElement): ColumnUi | undefined {
  return columnUis.get(element);
}
