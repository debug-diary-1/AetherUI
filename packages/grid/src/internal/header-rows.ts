/**
 * The header rows above the column headers: THE mechanism for a multi-row header. A layer that
 * has such rows (pivot mode shows the pivot keys there) describes them as data: how many levels
 * there are, and for each column and level the text of its cell and what makes neighbouring
 * columns one cell. This module draws the rows, keeps only the cells near the viewport, and
 * answers which cell a column belongs to, which is what makes the cells reachable by keyboard.
 *
 * The grid addresses these rows with negative row indices: -1 is the row of column headers, -2
 * the row above it, and so on up to `-headerRows`.
 */
import type { Col, GridHost, HeaderCellRef } from './contracts.js';
import { REGION_CENTER, REGION_LEFT } from './contracts.js';

/** `order` of the spacer in a header row; cells pinned to the end follow it (as in the renderer). */
const SPACER_ORDER = 100000;
/** Extra pixels of header cells kept on both sides of the viewport. */
const HEADER_OVERSCAN = 300;

/** A column's cell on one level: its text, and a key that neighbouring columns of one cell share. */
export interface HeaderRunSpec {
  text: string;
  run: string;
}

/** What a layer shows above the column headers. */
export interface HeaderLevels {
  /** Number of rows above the column headers. */
  levels: number;
  /** The cell of a column on a level (0 is the top row); null for a column without a cell there. */
  describe(col: Col, level: number): HeaderRunSpec | null;
  /** Changes whenever `describe` may answer differently. */
  token: unknown;
}

/** A cell of a header row: a run of neighbouring columns that share a key. */
interface Run {
  region: 0 | 1 | 2;
  /** Inline offset inside its region and width. */
  x: number;
  width: number;
  /** Zero-based index of its first column and the number of columns it spans. */
  index: number;
  span: number;
  text: string;
  /** What neighbouring columns of one cell share, and the identity of the cell. */
  base: string;
  key: string;
  /** False for a column that has no cell on this level: a filler that cannot be focused. */
  real: boolean;
  firstId: string;
}

export class HeaderRows {
  private rows: HTMLElement[] = [];
  private cells: Array<Map<string, HTMLElement>> = [];
  private runs: Run[][] = [];
  private levels = 0;
  private runsKey = '';
  private runsToken: unknown;
  private windowKey = '';

  constructor(
    private readonly host: GridHost,
    private readonly source: () => HeaderLevels | null,
  ) {}

  /** Bring the runs up to date with the layout and with what the layer describes. */
  private refresh(): boolean {
    const now = this.source();
    const levels = now ? now.levels : 0;
    const layout = this.host.layout;
    const key = `${layout.version}|${levels}`;
    if (key === this.runsKey && this.runsToken === now?.token) return false;
    this.runsKey = key;
    this.runsToken = now?.token;
    this.levels = levels;
    this.runs = [];
    for (let level = 0; level < levels; level++) {
      const row: Run[] = [];
      let last: Run | null = null;
      for (const laid of layout.cols) {
        const spec = (now as HeaderLevels).describe(laid.col, level);
        const base = `${laid.region}|${spec ? spec.run : `col:${laid.col.id}`}`;
        if (last && base === last.base) {
          last.width += laid.width;
          last.span++;
          continue;
        }
        last = {
          region: laid.region,
          x: laid.x,
          width: laid.width,
          index: laid.index,
          span: 1,
          text: spec ? spec.text : '',
          base,
          // The same key can appear twice on a level when a column was moved in between.
          key: `${base}|${laid.col.id}`,
          real: spec !== null && spec.text !== '',
          firstId: laid.col.id,
        };
        row.push(last);
      }
      this.runs.push(row);
    }
    this.windowKey = '';
    return true;
  }

  /** The level (0 is the top row) a grid row index addresses, or -1. */
  private levelOf(row: number): number {
    const level = row + this.levels + 1;
    return row < -1 && level >= 0 ? level : -1;
  }

  private runOf(level: number, index: number): Run | null {
    const row = this.runs[level];
    if (!row) return null;
    let lo = 0;
    let hi = row.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const run = row[mid];
      if (index < run.index) hi = mid - 1;
      else if (index >= run.index + run.span) lo = mid + 1;
      else return run;
    }
    return null;
  }

  /**
   * The cell a column belongs to in the header row with this grid row index (-2 is the row above
   * the column headers); null when the column has no cell there. `el` is null while the cell is
   * not rendered.
   */
  cellAt(row: number, colId: string): HeaderCellRef | null {
    this.refresh();
    const level = this.levelOf(row);
    const laid = level < 0 ? undefined : this.host.layout.byId.get(colId);
    const run = laid ? this.runOf(level, laid.index) : null;
    if (!run || !run.real) return null;
    return {
      el: this.cells[level]?.get(run.key) ?? null,
      first: run.index,
      last: run.index + run.span - 1,
    };
  }

  private place(cell: HTMLElement, run: Run, leftWidth: number, rightWidth: number): void {
    cell.setAttribute('aria-colindex', String(run.index + 1));
    if (run.span > 1) cell.setAttribute('aria-colspan', String(run.span));
    else cell.removeAttribute('aria-colspan');
    cell.setAttribute('data-first-column', run.firstId);
    let cls = 'cell header-group-cell';
    let style: string;
    if (run.region === REGION_CENTER) {
      style = `inset-inline-start:${leftWidth + run.x}px;width:${run.width}px;`;
    } else if (run.region === REGION_LEFT) {
      cls += ' pinned pinned-left';
      if (run.x + run.width === leftWidth) cls += ' pinned-edge';
      style = `inset-inline-start:${run.x}px;order:${run.index};width:${run.width}px;`;
    } else {
      cls += ' pinned pinned-right';
      if (run.x === 0) cls += ' pinned-edge';
      style = `inset-inline-end:${rightWidth - run.x - run.width}px;order:${SPACER_ORDER + 1 + run.index};width:${run.width}px;`;
    }
    if (!run.real) cls += ' header-group-empty';
    if (cell.classList.contains('active')) cls += ' active';
    cell.className = cls;
    cell.style.cssText = style;
    const label = cell.firstElementChild as HTMLElement;
    if (label.textContent !== run.text) label.textContent = run.text;
    // The label of a wide cell stays in view while its columns scroll underneath.
    label.style.insetInlineStart =
      run.region === REGION_CENTER
        ? `calc(${leftWidth}px + var(--ae-grid-cell-padding-x, 0.75rem))`
        : '';
  }

  private create(run: Run): HTMLElement {
    const cell = document.createElement('div');
    cell.setAttribute('role', 'columnheader');
    cell.setAttribute('part', 'header-group-cell');
    // Reachable with the arrow keys; the grid puts the one tab stop on the active cell.
    if (run.real) cell.tabIndex = -1;
    const label = document.createElement('span');
    label.className = 'header-group-label';
    label.setAttribute('part', 'header-group-label');
    cell.appendChild(label);
    return cell;
  }

  /**
   * Keep the rows equal to the layout: one row per level, its cells spanning the columns that
   * share a key. Cells are placed from the layout's offsets and only those near the viewport
   * exist, plus the active one. A cell that stays is the same element, so it keeps the focus.
   */
  sync(): void {
    const h = this.host;
    const relayout = this.refresh();
    const levels = this.levels;
    h.setHeaderRows(levels + 1);
    while (this.rows.length > levels) {
      (this.rows.pop() as HTMLElement).remove();
      this.cells.pop();
    }
    if (levels === 0) {
      this.windowKey = '';
      return;
    }
    const leaf = h.header.querySelector('.header-row:not(.header-group-row)');
    while (this.rows.length < levels) {
      const row = document.createElement('div');
      row.className = 'row header-row header-group-row';
      row.setAttribute('role', 'row');
      row.setAttribute('part', 'header-row header-group-row');
      row.setAttribute('aria-rowindex', String(this.rows.length + 1));
      const spacer = document.createElement('div');
      spacer.className = 'spacer';
      spacer.setAttribute('role', 'presentation');
      row.appendChild(spacer);
      h.header.insertBefore(row, leaf);
      this.rows.push(row);
      this.cells.push(new Map());
    }
    const layout = h.layout;
    const height = Number((h.element as { headerHeight?: number }).headerHeight) || 36;
    const from = h.scrollX - HEADER_OVERSCAN;
    const to = h.scrollX + h.viewportWidth - layout.leftWidth - layout.rightWidth + HEADER_OVERSCAN;
    // The active cell stays rendered wherever the window is, as the active row does.
    const active = h.active;
    const activeLevel = active ? this.levelOf(active.row) : -1;
    const activeRun = active && activeLevel >= 0 ? this.runOf(activeLevel, active.col.index) : null;
    // The cells in view change only when a run boundary crosses the edges kept around the viewport.
    const firsts: number[] = [];
    const lasts: number[] = [];
    for (let level = 0; level < levels; level++) {
      const row = this.runs[level];
      let first = -1;
      let last = -1;
      for (let r = 0; r < row.length; r++) {
        const run = row[r];
        if (run.region !== REGION_CENTER) continue;
        if (run.x + run.width <= from || run.x >= to) continue;
        if (first < 0) first = r;
        last = r;
      }
      firsts.push(first);
      lasts.push(last);
    }
    const nextWindow = `${firsts.join(',')}|${lasts.join(',')}|${height}|${activeRun ? `${activeLevel}:${activeRun.key}` : ''}`;
    if (!relayout && nextWindow === this.windowKey) return;
    this.windowKey = nextWindow;
    for (let level = 0; level < levels; level++) {
      const rowEl = this.rows[level];
      rowEl.style.cssText = `height:${height}px;width:${layout.totalWidth}px`;
      (rowEl.firstElementChild as HTMLElement).style.cssText =
        `order:${SPACER_ORDER};width:${layout.centerWidth}px`;
      const before = this.cells[level];
      const after = new Map<string, HTMLElement>();
      const row = this.runs[level];
      for (let r = 0; r < row.length; r++) {
        const run = row[r];
        const windowed = run.region === REGION_CENTER && (r < firsts[level] || r > lasts[level]);
        if (windowed && run !== activeRun) continue;
        let cell = before.get(run.key);
        if (cell) before.delete(run.key);
        else {
          cell = this.create(run);
          rowEl.appendChild(cell);
        }
        this.place(cell, run, layout.leftWidth, layout.rightWidth);
        after.set(run.key, cell);
      }
      for (const cell of before.values()) cell.remove();
      this.cells[level] = after;
    }
  }

  /** Remove the rows. */
  clear(): void {
    for (const row of this.rows) row.remove();
    this.rows = [];
    this.cells = [];
    this.runsKey = this.windowKey = '';
    this.runsToken = undefined;
  }
}
