/**
 * Cell renderers as data: validation of a column's `cell` JSON. Nothing here touches the DOM;
 * `cell-render.ts` draws what this file describes.
 */

/** A validated `column.cell`. Created only by `normalizeCell`. */
export interface CellSpec {
  readonly kind: string;
}

export function normalizeCell(_input: unknown, _columnId: string): CellSpec | null {
  return null;
}
