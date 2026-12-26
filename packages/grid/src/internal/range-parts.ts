/**
 * Rectangles of cells that may overlap, taken apart so that every cell is in one part only. All
 * of it works on the corners of the rectangles: a range of a million rows costs what a range of
 * one row costs.
 */

/** A rectangle of cells: view rows and column positions, all inclusive. */
export interface CellBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Rows `top`..`bottom` of a rectangle and the stretches of columns that are left of it there. */
export interface BoxPart {
  top: number;
  bottom: number;
  /** Column positions, inclusive, in ascending order, not touching one another. */
  spans: Array<[number, number]>;
}

function sameSpans(a: BoxPart['spans'], b: BoxPart['spans']): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

/**
 * The cells of each rectangle that none of the rectangles before it holds, as bands of rows from
 * top to bottom. One list per rectangle, in the order given; a rectangle that overlaps no earlier
 * one is its own single part.
 */
export function distinctParts(boxes: readonly CellBox[]): BoxPart[][] {
  const out: BoxPart[][] = [];
  for (let k = 0; k < boxes.length; k++) {
    const box = boxes[k];
    const parts: BoxPart[] = [];
    out.push(parts);
    if (box.bottom < box.top || box.right < box.left) continue;
    const earlier: CellBox[] = [];
    for (let j = 0; j < k; j++) {
      const other = boxes[j];
      if (
        other.top <= box.bottom &&
        other.bottom >= box.top &&
        other.left <= box.right &&
        other.right >= box.left
      ) {
        earlier.push(other);
      }
    }
    if (earlier.length === 0) {
      parts.push({ top: box.top, bottom: box.bottom, spans: [[box.left, box.right]] });
      continue;
    }
    // The rows where the set of earlier rectangles beside this one changes.
    const starts = new Set<number>([box.top]);
    for (const other of earlier) {
      if (other.top > box.top) starts.add(other.top);
      if (other.bottom < box.bottom) starts.add(other.bottom + 1);
    }
    const cuts = [...starts].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length; i++) {
      const top = cuts[i];
      const bottom = i + 1 < cuts.length ? cuts[i + 1] - 1 : box.bottom;
      const taken = earlier
        .filter((other) => other.top <= top && other.bottom >= top)
        .sort((a, b) => a.left - b.left);
      const spans: BoxPart['spans'] = [];
      let from = box.left;
      for (const other of taken) {
        if (other.left > from) spans.push([from, Math.min(other.left - 1, box.right)]);
        if (other.right + 1 > from) from = other.right + 1;
        if (from > box.right) break;
      }
      if (from <= box.right) spans.push([from, box.right]);
      if (spans.length === 0) continue;
      const last = parts[parts.length - 1];
      if (last && last.bottom === top - 1 && sameSpans(last.spans, spans)) last.bottom = bottom;
      else parts.push({ top, bottom, spans });
    }
  }
  return out;
}

/** How many cells the rectangles hold together: a cell in several of them counts once. */
export function distinctCells(boxes: readonly CellBox[]): number {
  let cells = 0;
  for (const parts of distinctParts(boxes)) {
    for (const part of parts) {
      let width = 0;
      for (const [left, right] of part.spans) width += right - left + 1;
      cells += (part.bottom - part.top + 1) * width;
    }
  }
  return cells;
}
