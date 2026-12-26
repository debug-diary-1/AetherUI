/**
 * Fill, batch editing and cell renderers: one layer for the three, because their hooks do not
 * compete (the fill handle is placed from the ranges resolved in the same paint, the batch marks
 * staged cells after a paint, the renderers act on single keys of widget cells). Each part lives
 * in its own module; this file only forwards. See INTERNALS.md.
 */
import { createBatch } from './batch.js';
import type { BatchPart } from './batch.js';
import { createCells } from './cell-render.js';
import type { CellsPart } from './cell-render.js';
import type { CellRef, GridHost, GridLayer, RenderWindow } from './contracts.js';
import { createFill } from './fill.js';
import type { FillPart } from './fill.js';

export interface SheetLayer extends GridLayer {
  readonly fill: FillPart;
  readonly batch: BatchPart;
  readonly cells: CellsPart;
}

export function sheetLayer(): SheetLayer {
  const fill = createFill();
  const batch = createBatch();
  const cells = createCells();
  return {
    name: 'sheet',
    fill,
    batch,
    cells,

    connect(host: GridHost): void {
      fill.connect(host);
      batch.connect(host);
      cells.connect(host);
    },

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      return fill.keydown(event, active) || cells.keydown(event, active);
    },

    pointerdown(event: PointerEvent): boolean {
      fill.pointerdown(event);
      return false;
    },

    afterPaint(window: RenderWindow): void {
      batch.afterPaint(window);
      fill.afterPaint();
      cells.afterPaint();
    },

    disconnect(): void {
      fill.disconnect();
      batch.disconnect();
      cells.disconnect();
    },
  };
}
