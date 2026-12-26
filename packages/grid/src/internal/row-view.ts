import type { GroupData, PivotData, RowView } from './contracts.js';
import { ROW_DATA } from './contracts.js';

/**
 * A view made only of data rows: an index array over source rows, or the identity when `index`
 * is null (no filter and no sort), which costs no memory even for millions of rows.
 */
export class IndexView implements RowView {
  readonly rowCount: number;
  /** Grouping slice: set by the pipeline when its group stage ran. */
  groups?: GroupData;
  /** Pivot slice: set by the pipeline when its pivot stage ran; `index` is then the filtered rows. */
  pivot?: PivotData;

  constructor(
    readonly index: Uint32Array | null,
    sourceCount: number,
  ) {
    this.rowCount = index ? index.length : sourceCount;
  }

  kindAt(): number {
    return ROW_DATA;
  }

  sourceAt(viewIndex: number): number {
    if (viewIndex < 0 || viewIndex >= this.rowCount) return -1;
    return this.index ? this.index[viewIndex] : viewIndex;
  }

  viewIndexOf(sourceIndex: number): number {
    if (sourceIndex < 0) return -1;
    if (!this.index) return sourceIndex < this.rowCount ? sourceIndex : -1;
    return this.index.indexOf(sourceIndex);
  }
}
