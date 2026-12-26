/**
 * Cell spanning and notes-in-exports slices: what a copy or an export needs beyond the values of
 * the cells. Which cells of a block span (for merged regions in a workbook, `rowspan` and
 * `colspan` in the HTML table, merged boxes in a PDF), and the notes of a row's cells as the text
 * of one added column. No DOM.
 */
import type { Block, CellSnapshot } from './cell-io.js';
import type { CellNote, Col, SpanLookup } from './contracts.js';
import type { SpanRect } from './span-model.js';

/**
 * The spanning cells of a block, row by row. A cell is cut to the block: a merged cell that
 * starts above the block starts at the block's first row, and a wide cell covers only the
 * block's columns that follow each other in the grid.
 */
export class BlockSpans {
  /** Rows the cell at each column of the block covers: 1 for a plain cell, 0 for a covered position. */
  readonly rows: number[] = [];
  /** Columns the cell at each column of the block covers: 1 for a plain cell, 0 for a covered position. */
  readonly cols: number[] = [];
  private block: Block | null = null;
  /** Layout index per column of the block; -1 for a column that never spans. */
  private index: number[] = [];
  private readonly rect: SpanRect = { top: 0, bottom: 0, left: 0, right: 0 };

  constructor(
    private readonly lookup: SpanLookup,
    private readonly layoutIndex: (col: Col) => number,
  ) {}

  /** A helper for a snapshot, or null when none of its cells can span. */
  static of(snapshot: CellSnapshot): BlockSpans | null {
    const { spans, layoutIndex } = snapshot;
    return spans && layoutIndex && spans.active ? new BlockSpans(spans, layoutIndex) : null;
  }

  private use(block: Block): void {
    this.block = block;
    const { lookup } = this;
    const wide = lookup.hasColumnSpans;
    const merging = lookup.rowSpanColumns;
    this.index = block.cols.map((col) => {
      const c = col.special ? -1 : this.layoutIndex(col);
      return c >= 0 && (wide || merging.includes(c)) ? c : -1;
    });
    this.rows.length = this.cols.length = block.cols.length;
  }

  /**
   * Describe a row of a block in `rows` and `cols`. Returns false when every cell of the row is
   * plain (the arrays then hold ones).
   */
  row(viewIndex: number, block: Block): boolean {
    if (block !== this.block) this.use(block);
    const { index, rows, cols, lookup, rect } = this;
    let any = false;
    for (let k = 0; k < index.length; k++) {
      rows[k] = cols[k] = 1;
      const c = index[k];
      if (c < 0) continue;
      lookup.cellAt(viewIndex, c, rect);
      if (rect.top === rect.bottom && rect.left === rect.right) continue;
      const top = Math.max(rect.top, block.top);
      const bottom = Math.min(rect.bottom, block.bottom);
      // The block's columns next to this one that the cell covers too.
      let first = k;
      while (first > 0 && index[first - 1] === index[first] - 1 && index[first - 1] >= rect.left) {
        first--;
      }
      let last = k;
      while (
        last < index.length - 1 &&
        index[last + 1] === index[last] + 1 &&
        index[last + 1] <= rect.right
      ) {
        last++;
      }
      if (bottom === top && last === first) continue;
      any = true;
      if (viewIndex === top && k === first) {
        rows[k] = bottom - top + 1;
        cols[k] = last - first + 1;
      } else {
        rows[k] = cols[k] = 0;
      }
    }
    return any;
  }
}

/** Id of the column a copy or an export adds for notes. Never a column of the grid. */
export const NOTES_COLUMN_ID = 'ae-grid:notes';

/** Width (CSS pixels) of the added notes column, where an output has column widths. */
const NOTES_COLUMN_WIDTH = 240;

/**
 * Add a notes column to every block that has columns, and make the snapshot answer for it: the
 * cell of a row holds one line per note on the row's cells of that block, as `line` words it.
 * Returns the blocks to write.
 */
export function withNotesColumn(
  snapshot: CellSnapshot,
  header: string,
  noteOf: (sourceIndex: number, columnId: string) => CellNote | null,
  line: (col: Col, note: CellNote) => string,
): Block[] {
  const owners = new Map<Col, readonly Col[]>();
  const blocks = snapshot.blocks.map((block) => {
    if (block.cols.length === 0) return block;
    const added = {
      ...block.cols[0],
      id: NOTES_COLUMN_ID,
      field: '',
      path: null,
      header,
      headerLabel: undefined,
      type: 'text',
      format: null,
      align: 'start',
      special: null,
      aggregate: null,
      width: NOTES_COLUMN_WIDTH,
      rowSpan: null,
      colSpan: null,
    } as Col;
    owners.set(added, block.cols);
    return { top: block.top, bottom: block.bottom, cols: [...block.cols, added] };
  });
  snapshot.blocks = blocks;
  snapshot.extra = (sourceIndex, col) => {
    const cols = owners.get(col);
    if (!cols) return undefined;
    let text = '';
    for (const own of cols) {
      if (own.special) continue;
      const note = noteOf(sourceIndex, own.id);
      if (note) text += (text ? '\n' : '') + line(own, note);
    }
    return text;
  };
  return blocks;
}
