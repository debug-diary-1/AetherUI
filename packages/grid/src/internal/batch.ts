/**
 * Batch editing: while `grid.editBatch` is on, what the user changes (editor commits, pastes,
 * fills, Delete, and their undo and redo) is staged here instead of written into the data.
 *
 * The editing layer's single write path hands its writes to `stage()`, and every place that
 * shows or reads a cell for the user reads `value()`: the staged value while one is pending, else
 * the stored one. The pipeline never sees staged values, so sorting, filtering, grouping and
 * aggregates keep working on committed data. See "Batch editing" in INTERNALS.md.
 */
import type {
  AeGridCommitResult,
  AeGridEditsCommitEventDetail,
  AeGridPendingChangeEventDetail,
  AeGridPendingEdit,
  AeGridRowId,
} from '../types.js';
import { announce } from './announce.js';
import type {
  Col,
  GridHost,
  RenderWindow,
  RowSource,
  StageItem,
  StagedChange,
  UserEdit,
} from './contracts.js';
import { ROW_DATA } from './contracts.js';
import { sameValue } from './edit-spec.js';
import { warn } from './warn.js';

/** Cells that can be staged at once; further edits are refused and that is announced. */
export const MAX_PENDING = 100_000;

interface Entry {
  colId: string;
  field: string;
  rowId: AeGridRowId;
  value: unknown;
}

/** The public properties and methods of the element this module uses. */
interface GridProps {
  editMode?: unknown;
  rowId?: unknown;
  stopEditing?: (cancel?: boolean) => boolean;
}

export interface BatchPart {
  on: boolean;
  readonly count: number;
  connect(host: GridHost): void;
  disconnect(): void;
  /** The value a cell shows: its staged value while one is pending, else the stored one. */
  value(sourceIndex: number, col: Col, data: RowSource): unknown;
  stage(items: readonly StageItem[]): StagedChange[] | null;
  pending(): AeGridPendingEdit[];
  commit(): AeGridCommitResult;
  discard(): number;
  afterPaint(window: RenderWindow): void;
}

let instances = 0;

export function createBatch(): BatchPart {
  let host: GridHost | null = null;
  let on = false;
  /** Staged cells by source index, then by column id. */
  let store = new Map<number, Map<string, Entry>>();
  let count = 0;
  /** The rows the staged cells belong to. */
  let data: RowSource | null = null;
  /** True while the batch is written into the data: nothing is staged then. */
  let committing = false;
  let marked = new Set<HTMLElement>();
  let description: HTMLElement | null = null;
  const descriptionId = `ae-grid-pending-${++instances}`;

  const props = (h: GridHost) => h.element as unknown as GridProps;
  const cells = (h: GridHost, value: number) =>
    h.msg('nCells', { count: value.toLocaleString(h.locale) }, value);

  function report(reason: AeGridPendingChangeEventDetail['reason']): void {
    if (!host) return;
    const detail: AeGridPendingChangeEventDetail = { count, reason };
    host.emit('ae-grid-pending-change', detail);
  }

  function clear(): void {
    store = new Map();
    count = 0;
  }

  /**
   * The data was replaced (a `data` assignment, a row move): staged cells follow their rows by
   * row id when the grid has one, and are dropped otherwise, since a source index then means
   * another row.
   */
  function rebase(h: GridHost): void {
    if (data === h.source) return;
    const had = count;
    const old = store;
    data = h.source;
    clear();
    if (had === 0) return;
    const byId = typeof props(h).rowId === 'string' && props(h).rowId !== '';
    if (byId) {
      for (const entries of old.values()) {
        for (const entry of entries.values()) {
          const index = h.source.indexOfId(entry.rowId);
          const col = h.column(entry.colId);
          if (index < 0 || !col || col.field !== entry.field) continue;
          let row = store.get(index);
          if (!row) store.set(index, (row = new Map()));
          row.set(entry.colId, entry);
          count++;
        }
      }
    }
    // The steps of the edit history described the old rows; the editing layer drops them itself.
    if (count !== had) report('data');
    if (count > 0) h.repaint(true);
  }

  function entryOf(sourceIndex: number, colId: string): Entry | undefined {
    return store.get(sourceIndex)?.get(colId);
  }

  function remove(sourceIndex: number, colId: string): void {
    const row = store.get(sourceIndex);
    if (!row || !row.delete(colId)) return;
    count--;
    if (row.size === 0) store.delete(sourceIndex);
  }

  function stage(items: readonly StageItem[]): StagedChange[] | null {
    const h = host;
    if (!on || !h || committing) return null;
    rebase(h);
    const source = h.source;
    const done: StagedChange[] = [];
    let refused = 0;
    for (const item of items) {
      const col = item.col;
      const stored = source.value(item.source, col);
      const entry = entryOf(item.source, col.id);
      const before = entry ? entry.value : stored;
      if (sameValue(before, item.value)) continue;
      if (sameValue(stored, item.value)) {
        // Back to what the data holds: nothing is pending for the cell any more.
        remove(item.source, col.id);
      } else if (entry) {
        entry.value = item.value;
      } else {
        if (count >= MAX_PENDING) {
          refused++;
          continue;
        }
        let row = store.get(item.source);
        if (!row) store.set(item.source, (row = new Map()));
        row.set(col.id, {
          colId: col.id,
          field: col.field,
          rowId: source.rowId(item.source),
          value: item.value,
        });
        count++;
      }
      done.push({
        source: item.source,
        colId: col.id,
        field: col.field,
        before,
        after: item.value,
      });
    }
    if (refused > 0) {
      warn(`editBatch holds ${MAX_PENDING} staged cells; ${refused} further edits were not staged`);
      announce(h.msg('batchFull', { max: MAX_PENDING.toLocaleString(h.locale) }));
    }
    if (done.length > 0) {
      report('stage');
      h.repaint(true);
    }
    return done;
  }

  function pending(): AeGridPendingEdit[] {
    const h = host;
    const out: AeGridPendingEdit[] = [];
    if (!h || count === 0) return out;
    rebase(h);
    for (const [index, row] of store) {
      for (const entry of row.values()) {
        const col = h.column(entry.colId);
        out.push({
          rowId: entry.rowId,
          columnId: entry.colId,
          oldValue: col ? h.source.value(index, col) : undefined,
          value: entry.value,
        });
      }
    }
    return out;
  }

  function textOf(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) {
      return value.getTime() === value.getTime() ? value.toISOString() : '';
    }
    return typeof value === 'object' ? '' : String(value);
  }

  function commit(): AeGridCommitResult {
    const h = host;
    const result: AeGridCommitResult = { committed: 0, rejected: [], canceled: false };
    if (!h) return result;
    // An open editor is part of the batch: it commits first, and an invalid one stops the commit.
    const stop = props(h).stopEditing;
    if (typeof stop === 'function' && !stop.call(h.element)) {
      result.canceled = true;
      return result;
    }
    rebase(h);
    if (count === 0) return result;
    const edits = pending();
    const detail: AeGridEditsCommitEventDetail = { edits, count: edits.length };
    if (!h.emit('ae-grid-edits-commit', detail, true) || h.source !== data) {
      result.canceled = true;
      return result;
    }
    // The steps recorded while staging describe staged values; the commit is one new step.
    h.resetEditHistory();
    if (props(h).editMode === 'apply') {
      const list: UserEdit[] = [];
      for (const [index, row] of store) {
        for (const entry of row.values()) {
          const col = h.column(entry.colId);
          if (!col || col.field !== entry.field) continue;
          list.push({ source: index, col, value: entry.value, text: textOf(entry.value) });
        }
      }
      // The values lose their staged state first, so the write compares against stored values.
      const staged = store;
      clear();
      committing = true;
      let written: ReturnType<GridHost['applyUserEdits']> = null;
      try {
        written = h.applyUserEdits(list, { direct: true });
      } finally {
        committing = false;
      }
      result.committed = written ? written.applied : 0;
      // Cells that became read-only or invalid since they were staged stay staged.
      for (const refusal of written ? written.rejected : []) {
        const index = refusal.edit.source;
        const colId = refusal.edit.col.id;
        const entry = staged.get(index)?.get(colId);
        if (!entry) continue;
        let row = store.get(index);
        if (!row) store.set(index, (row = new Map()));
        row.set(colId, entry);
        count++;
        result.rejected.push({
          rowId: entry.rowId,
          columnId: colId,
          value: entry.value,
          reason: refusal.reason,
          message: refusal.message,
        });
      }
    } else {
      // The application persists `detail.edits`; the grid lets go of them.
      result.committed = count;
      clear();
    }
    report('commit');
    h.repaint(true);
    announce(
      result.rejected.length > 0
        ? h.msg('batchCommittedRefused', {
            cells: cells(h, result.committed),
            count: result.rejected.length,
          })
        : h.msg('batchCommitted', { cells: cells(h, result.committed) }),
    );
    return result;
  }

  function discard(): number {
    const h = host;
    const had = count;
    if (had === 0) return 0;
    clear();
    if (!h) return had;
    h.resetEditHistory();
    report('discard');
    h.repaint(true);
    announce(h.msg('batchDiscarded', { cells: cells(h, had) }));
    return had;
  }

  // ---------------------------------------------------------------- the mark on staged cells

  function describe(h: GridHost): void {
    if (!description) {
      description = document.createElement('span');
      description.id = descriptionId;
      description.hidden = true;
      h.overlay.appendChild(description);
    }
    const text = h.msg('pendingCell');
    if (description.textContent !== text) description.textContent = text;
  }

  function mark(cell: HTMLElement, pending: boolean): void {
    const ids = (cell.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    const at = ids.indexOf(descriptionId);
    if (pending) {
      if (!cell.hasAttribute('data-pending')) {
        cell.setAttribute('data-pending', '');
        cell.setAttribute('part', 'cell cell-pending');
      }
      // Another layer may have rewritten the attribute since (conditional tones).
      if (at < 0) cell.setAttribute('aria-describedby', [...ids, descriptionId].join(' '));
      return;
    }
    cell.removeAttribute('data-pending');
    cell.setAttribute('part', 'cell');
    if (at >= 0) {
      ids.splice(at, 1);
      if (ids.length) cell.setAttribute('aria-describedby', ids.join(' '));
      else cell.removeAttribute('aria-describedby');
    }
  }

  /**
   * Mark the rendered cells that hold a staged value. Cells are recycled, so every paint decides
   * again for the rendered rows: a few map lookups per row, and nothing while nothing is staged.
   */
  function sweep(h: GridHost, window: RenderWindow): void {
    if (count === 0 && marked.size === 0) return;
    const next = new Set<HTMLElement>();
    if (count > 0 && data === h.source) {
      describe(h);
      const view = h.view;
      const visit = (row: number): void => {
        if (row < 0 || row >= view.rowCount || view.kindAt(row) !== ROW_DATA) return;
        const entries = store.get(view.sourceAt(row));
        if (!entries) return;
        for (const colId of entries.keys()) {
          const cell = h.cellElement(row, colId);
          if (cell) next.add(cell);
        }
      };
      for (let row = window.firstRow; row <= window.lastRow; row++) visit(row);
      const active = h.active;
      if (active && (active.row < window.firstRow || active.row > window.lastRow)) {
        visit(active.row);
      }
    }
    for (const cell of marked) if (!next.has(cell)) mark(cell, false);
    for (const cell of next) mark(cell, true);
    marked = next;
  }

  return {
    get on(): boolean {
      return on;
    },

    set on(value: boolean) {
      if (value === on) return;
      on = value;
      if (!on && count > 0) {
        warn('editBatch was turned off with staged edits; they were discarded');
        discard();
      }
    },

    get count(): number {
      return count;
    },

    connect(h: GridHost): void {
      host = h;
      data = h.source;
    },

    disconnect(): void {
      // Nothing to release: `connect` runs once, `disconnect` every time the element leaves the
      // document, and the marks and the staged edits are the grid's own state.
    },

    value(sourceIndex: number, col: Col, source: RowSource): unknown {
      if (count === 0 || source !== data) return source.value(sourceIndex, col);
      const entry = entryOf(sourceIndex, col.id);
      return entry && entry.field === col.field ? entry.value : source.value(sourceIndex, col);
    },

    stage,
    pending,
    commit,
    discard,

    afterPaint(window: RenderWindow): void {
      const h = host;
      if (!h) return;
      if (count > 0 && data !== h.source) rebase(h);
      else if (count === 0) data = h.source;
      sweep(h, window);
    },
  };
}
