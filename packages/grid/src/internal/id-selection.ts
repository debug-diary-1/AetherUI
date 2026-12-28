/**
 * The row selection of server-side rows. Its own module, because the element asks whether its
 * selection is by id while the rest of the server slice (`remote.ts`) is a feature of its own.
 */
import { SelectionModel } from './selection.js';
import type { RowSource, RowView } from './contracts.js';
import type { AeGridRowId } from '../types.js';

/** Whether a value can be a row id. */
export function isId(value: unknown): value is AeGridRowId {
  return typeof value === 'string' || (typeof value === 'number' && value === value);
}

/**
 * Row selection for server-side rows: by row id, because a row's position changes with every
 * server view and most rows are not here to carry a bit. Rows are addressed by source index like
 * in `SelectionModel`; an index only resolves to an id while its row is loaded.
 */
export class IdSelection extends SelectionModel {
  private selected = new Set<AeGridRowId>();

  constructor(private readonly current: () => RowSource) {
    super();
  }

  override resize(): void {
    // Ids do not depend on the number of rows.
  }

  override has(index: number): boolean {
    if (this.count === 0) return false;
    const source = this.current();
    return source.isLoaded(index) && this.selected.has(source.rowId(index));
  }

  override set(index: number, on: boolean): boolean {
    const source = this.current();
    if (!source.isLoaded(index)) return false;
    const id = source.rowId(index);
    if (this.selected.has(id) === on) return false;
    if (on) this.selected.add(id);
    else this.selected.delete(id);
    this.count = this.selected.size;
    return true;
  }

  override clear(): boolean {
    if (this.selected.size === 0) return false;
    this.selected.clear();
    this.count = 0;
    return true;
  }

  /** Only loaded rows can be selected: the others have no id yet. */
  override setRange(view: RowView, from: number, to: number, on: boolean): boolean {
    let changed = false;
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(view.rowCount - 1, Math.max(from, to));
    const spans = view.loadedSpans ? view.loadedSpans(start, end) : [[start, end]];
    for (const [first, last] of spans) {
      for (let i = first; i <= last; i++) {
        const source = view.sourceAt(i);
        if (source >= 0 && this.set(source, on)) changed = true;
      }
    }
    return changed;
  }

  override countIn(view: RowView): number {
    if (this.count === 0) return 0;
    let count = 0;
    const spans = view.loadedSpans ? view.loadedSpans(0, view.rowCount - 1) : [];
    for (const [first, last] of spans) {
      for (let i = first; i <= last; i++) if (this.has(view.sourceAt(i))) count++;
    }
    return count;
  }

  /** Positions of the selected rows that are loaded, ascending. */
  override indices(): number[] {
    const source = this.current();
    const out: number[] = [];
    for (const id of this.selected) {
      const index = source.indexOfId(id);
      if (index >= 0 && source.isLoaded(index)) out.push(index);
    }
    return out.sort((a, b) => a - b);
  }

  /** The selected ids in the order they were selected, loaded or not. */
  override ids(): AeGridRowId[] {
    return [...this.selected];
  }

  override setIds(_source: RowSource, ids: readonly unknown[]): void {
    this.selected = new Set(ids.filter(isId));
    this.count = this.selected.size;
  }

  /** What the selection is, for telling whether an assignment changed it. */
  signature(): string {
    return JSON.stringify([...this.selected]);
  }

  /**
   * State of the select-all checkbox. Checked only when every row of the result is loaded and
   * selected; anything selected short of that is mixed.
   */
  headerCheck(view: RowView): 'true' | 'false' | 'mixed' {
    if (this.count === 0) return 'false';
    if (view.openEnded || !view.loadedSpans) return 'mixed';
    let loaded = 0;
    for (const [first, last] of view.loadedSpans(0, view.rowCount - 1)) {
      for (let i = first; i <= last; i++) {
        if (!this.has(view.sourceAt(i))) return 'mixed';
      }
      loaded += last - first + 1;
    }
    return loaded === view.rowCount && loaded > 0 ? 'true' : 'mixed';
  }
}
