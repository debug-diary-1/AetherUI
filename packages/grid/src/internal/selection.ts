import type { AeGridRowId } from '../types.js';
import type { RowSource, RowView } from './contracts.js';
import { indicesOfIds } from './row-source.js';

/**
 * Selected rows as a bitset over source indices: a million selected rows cost 125 kB, selection
 * survives sorting and filtering for free, and ids are produced only when a caller asks.
 */
export class SelectionModel {
  private bits = new Uint32Array(0);
  private size = 0;
  /** Number of selected rows. */
  count = 0;
  /** Source index where a shift-range starts, or -1. */
  anchor = -1;

  /** Make room for `rowCount` rows, dropping selection beyond it. */
  resize(rowCount: number): void {
    const words = Math.ceil(rowCount / 32);
    if (words !== this.bits.length) {
      const next = new Uint32Array(words);
      next.set(this.bits.subarray(0, Math.min(words, this.bits.length)));
      this.bits = next;
    }
    if (rowCount < this.size) {
      const tail = rowCount & 31;
      if (tail && words > 0) this.bits[words - 1] &= (1 << tail) - 1;
      this.recount();
    }
    this.size = rowCount;
    if (this.anchor >= rowCount) this.anchor = -1;
  }

  private recount(): void {
    let count = 0;
    for (let w = 0; w < this.bits.length; w++) {
      let v = this.bits[w];
      while (v) {
        v &= v - 1;
        count++;
      }
    }
    this.count = count;
  }

  has(index: number): boolean {
    return index >= 0 && index < this.size && (this.bits[index >>> 5] & (1 << (index & 31))) !== 0;
  }

  /** Returns true when the state changed. */
  set(index: number, on: boolean): boolean {
    if (index < 0 || index >= this.size || this.has(index) === on) return false;
    if (on) {
      this.bits[index >>> 5] |= 1 << (index & 31);
      this.count++;
    } else {
      this.bits[index >>> 5] &= ~(1 << (index & 31));
      this.count--;
    }
    return true;
  }

  clear(): boolean {
    if (this.count === 0) return false;
    this.bits.fill(0);
    this.count = 0;
    return true;
  }

  /** Select or deselect view rows `from..to` (inclusive, any order). Returns true when anything changed. */
  setRange(view: RowView, from: number, to: number, on: boolean): boolean {
    let changed = false;
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(view.rowCount - 1, Math.max(from, to));
    for (let i = start; i <= end; i++) {
      const source = view.sourceAt(i);
      if (source >= 0 && this.set(source, on)) changed = true;
    }
    return changed;
  }

  /** How many rows of the view are selected. */
  countIn(view: RowView): number {
    if (this.count === 0) return 0;
    let count = 0;
    for (let i = 0, n = view.rowCount; i < n; i++) {
      if (this.has(view.sourceAt(i))) count++;
    }
    return count;
  }

  /** Selected source indices in ascending order. */
  indices(): number[] {
    const out: number[] = [];
    for (let w = 0; w < this.bits.length; w++) {
      let v = this.bits[w];
      while (v) {
        const bit = v & -v;
        out.push(w * 32 + (31 - Math.clz32(bit)));
        v ^= bit;
      }
    }
    return out;
  }

  ids(source: RowSource): AeGridRowId[] {
    return this.indices().map((index) => source.rowId(index));
  }

  /** Replace the selection with the rows that have the given ids. */
  setIds(source: RowSource, ids: readonly unknown[]): void {
    this.bits.fill(0);
    this.count = 0;
    // Together, so that a source whose id index is still being built reads its rows once.
    for (const index of indicesOfIds(source, ids)) this.set(index, true);
  }
}
