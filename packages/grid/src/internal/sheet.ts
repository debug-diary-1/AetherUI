/**
 * Fill, batch editing and cell renderers: one layer for the three, because their hooks do not
 * compete (the fill handle is placed from the ranges resolved in the same paint, the batch marks
 * staged cells after a paint, the renderers act on single keys of widget cells). Each part lives
 * in its own module; this file only forwards. See INTERNALS.md.
 */
import type { CellRef, GridHost, GridLayer, RenderWindow } from './contracts.js';
import { createFill } from './fill.js';
import type { FillPart } from './fill.js';

export interface SheetLayer extends GridLayer {
  readonly fill: FillPart;
}

export function sheetLayer(): SheetLayer {
  const fill = createFill();
  return {
    name: 'sheet',
    fill,

    connect(host: GridHost): void {
      fill.connect(host);
    },

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      return fill.keydown(event, active);
    },

    pointerdown(event: PointerEvent): boolean {
      fill.pointerdown(event);
      return false;
    },

    afterPaint(_window: RenderWindow): void {
      fill.afterPaint();
    },

    disconnect(): void {
      fill.disconnect();
    },
  };
}
