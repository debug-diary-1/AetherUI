/**
 * Cell spanning slice: `column.rowSpan` and `column.colSpan` as data, and THE answer to "which
 * cell covers this position". No DOM. See INTERNALS.md, "Cell spanning".
 *
 * A cell covers either several rows of its column or several columns of its row, never both.
 *
 * - Rows: the cells of a column with `rowSpan` merge while they are in consecutive data rows and
 *   hold equal values. A merged cell never crosses a multiple of the block size (`MAX_ROW_SPAN`
 *   view rows, fewer in a layout where a row costs much to look at), so any question about one
 *   position reads a bounded number of rows, wherever the viewport is, and a position always
 *   resolves to the same cell.
 * - Columns: a cell with `colSpan` covers the next columns of its row inside its pinned region.
 *
 * THE COST BOUND. To find the ends of a merged cell every row of its block may be read: the key
 * values of the merging column, and whether a wide cell covers the position in that row, which
 * takes the `colSpan` rules of the row. Per row that is `reads` (the key columns of all merging
 * columns) plus `tests` (the rules and fields of all `colSpan` columns), and the block is the
 * largest power of two with `block * (reads + tests) <= MAX_SPAN_WORK`. So whatever the columns
 * say, looking at one block costs at most `MAX_SPAN_WORK` value reads and rule tests, once: the
 * wide cells of a row are found once per row and kept per block, not once per merging column.
 */
import type { AeGridColumnType } from '../types.js';
import { conditionTest } from './conditional.js';
import type { Col, ColumnLayout, RowSource, RowView } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import type { RowMetrics } from './viewport.js';
import { describe, warn } from './warn.js';

/** Most rows one merged cell covers; a longer run of equal values goes on in a new cell. */
export const MAX_ROW_SPAN = 8192;
/** Most columns one cell covers. */
export const MAX_COL_SPAN = 2000;
/** Most entries of `rowSpan.within`. */
export const MAX_ROW_SPAN_KEYS = 8;
/** Most rules of `colSpan.rules`. */
export const MAX_COL_SPAN_RULES = 20;
/** Rows of a range that are looked at for column spans crossing its sides: this many from each end. */
export const MAX_SPAN_EXPAND_ROWS = 2048;
/**
 * Most value reads and rule tests one block of rows may cost: the rows of a block times the work
 * per row (see `MAX_ROW_SPAN_READS` and `MAX_COL_SPAN_TESTS`) stays at or below this, so a block
 * has fewer rows than `MAX_ROW_SPAN` where a row costs more than 32.
 */
export const MAX_SPAN_WORK = 262144;
/** Most values read per row to compare rows for merging: the key columns of all merging columns. */
export const MAX_ROW_SPAN_READS = 4096;
/** Most rule tests and field reads per row for column spans: the rules and fields of all `colSpan` columns. */
export const MAX_COL_SPAN_TESTS = 4096;
const MAX_NAME = 200;
/** Blocks whose wide cells are remembered between questions. */
const WIDE_BLOCKS = 4;
/** Runs remembered per merging column. */
const RUN_CACHE = 4;

/** `column.rowSpan`, validated. */
export interface RowSpanSpec {
  /** Column id or field whose values decide; null: the column's own. */
  readonly by: string | null;
  /** Column ids or fields that must hold equal values too. */
  readonly within: readonly string[];
  /** Empty cells merge as well. */
  readonly blanks: boolean;
}

interface ColSpanRule {
  readonly test: (value: unknown) => boolean;
  /** Column id or field the test reads; null: the column's own value. */
  readonly field: string | null;
  readonly span: number;
}

/** `column.colSpan`, validated. */
export interface ColSpanSpec {
  /** Columns every cell covers when no rule and no field says otherwise (at least 1). */
  readonly count: number;
  /** Column id or field holding the number of columns for the row, or null. */
  readonly field: string | null;
  readonly rules: readonly ColSpanRule[];
}

function name(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && value.length <= MAX_NAME ? value : null;
}

function plain(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Validate `column.rowSpan`: `true`, or `{ by, within, blanks }`. Null: the column does not merge. */
export function normalizeRowSpan(input: unknown, columnId: string): RowSpanSpec | null {
  if (input === undefined || input === null || input === false) return null;
  if (input === true) return { by: null, within: [], blanks: false };
  const what = `column "${columnId}".rowSpan`;
  if (!plain(input)) {
    warn(`${what} must be true or an object and was ignored`);
    return null;
  }
  let by: string | null = null;
  if (input.by !== undefined && input.by !== null) {
    by = name(input.by);
    if (by === null) {
      warn(`${what}.by must be a column id or field name; the column's own values are used`);
    }
  }
  const within: string[] = [];
  if (Array.isArray(input.within)) {
    if (input.within.length > MAX_ROW_SPAN_KEYS) {
      warn(`${what}.within has more than ${MAX_ROW_SPAN_KEYS} entries; the rest are ignored`);
    }
    for (let i = 0; i < Math.min(input.within.length, MAX_ROW_SPAN_KEYS); i++) {
      const entry = name(input.within[i]);
      if (entry === null) warn(`${what}.within[${i}] is not a column id or field name`);
      else if (!within.includes(entry)) within.push(entry);
    }
  } else if (input.within !== undefined && input.within !== null) {
    warn(`${what}.within must be an array of column ids or field names and was ignored`);
  }
  if (input.blanks !== undefined && typeof input.blanks !== 'boolean') {
    warn(`${what}.blanks must be a boolean`);
  }
  return { by, within, blanks: input.blanks === true };
}

function spanCount(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!(n >= 1)) return 1;
  return n >= MAX_COL_SPAN ? MAX_COL_SPAN : Math.floor(n);
}

/**
 * Validate `column.colSpan`: a number, or `{ field, rules }`. Null: every cell is one column wide.
 */
export function normalizeColSpan(
  input: unknown,
  columnId: string,
  type: AeGridColumnType,
): ColSpanSpec | null {
  if (input === undefined || input === null || input === false) return null;
  const what = `column "${columnId}".colSpan`;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 1) {
      warn(`${what} must be a number of columns (1 or more) and was ignored`);
      return null;
    }
    const count = spanCount(input);
    return count > 1 ? { count, field: null, rules: [] } : null;
  }
  if (!plain(input)) {
    warn(`${what} must be a number or an object and was ignored`);
    return null;
  }
  let field: string | null = null;
  if (input.field !== undefined && input.field !== null) {
    field = name(input.field);
    if (field === null) warn(`${what}.field must be a field name and was ignored`);
  }
  const rules: ColSpanRule[] = [];
  if (Array.isArray(input.rules)) {
    if (input.rules.length > MAX_COL_SPAN_RULES) {
      warn(`${what}.rules has more than ${MAX_COL_SPAN_RULES} rules; the rest are ignored`);
    }
    for (let i = 0; i < Math.min(input.rules.length, MAX_COL_SPAN_RULES); i++) {
      const raw: unknown = input.rules[i];
      if (!plain(raw)) {
        warn(`${what}.rules[${i}] is not a rule and was ignored`);
        continue;
      }
      if (typeof raw.span !== 'number' || !(raw.span >= 1)) {
        warn(`${what}.rules[${i}].span must be a number of columns, got ${describe(raw.span)}`);
        continue;
      }
      let ruleField: string | null = null;
      if (raw.field !== undefined && raw.field !== null) {
        ruleField = name(raw.field);
        if (ruleField === null) {
          warn(`${what}.rules[${i}].field must be a field name; the rule was ignored`);
          continue;
        }
      }
      // A condition on another field says its own kind; without one it is decided as text.
      const test = conditionTest(
        raw.when,
        ruleField === null ? type : 'text',
        `${what}.rules[${i}].when`,
      );
      if (test) rules.push({ test, field: ruleField, span: spanCount(raw.span) });
    }
  } else if (input.rules !== undefined && input.rules !== null) {
    warn(`${what}.rules must be an array of { when, span } and was ignored`);
  }
  return field === null && rules.length === 0 ? null : { count: 1, field, rules };
}

// ---------------------------------------------------------------- the resolver

/** A rectangle of positions: view rows and layout column indices, all inclusive. */
export interface SpanRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** What the resolver reads. `GridHost` has all of it; an export gives its own view and source. */
export interface SpanInput {
  readonly view: RowView;
  readonly source: RowSource;
  readonly layout: ColumnLayout;
  /** Row geometry; only looked at when rows differ in height (a row with an open detail ends a merged cell). */
  readonly metrics: RowMetrics | null;
  /**
   * With pagination, the view rows of the page on display: a merged cell ends with the page, so
   * every cell of a page is whole on that page. Null: no pages (or all rows, for an export).
   */
  readonly page: { readonly first: number; readonly last: number } | null;
  readonly rowHeight: number;
  readonly contentVersion: number;
  /** A column by id, shown or hidden. */
  column(id: string): Col | undefined;
}

interface RowPlan {
  /** The columns whose values must be equal, the deciding one first. */
  keys: Col[];
  blanks: boolean;
}

interface Run {
  top: number;
  bottom: number;
}

/** A column with `colSpan`, ready to be asked row by row. */
interface WidePlan {
  /** Layout index. */
  index: number;
  /** The last column a cell that starts here may cover: the end of its pinned region, or the column before the next one the grid added itself. */
  limit: number;
  spec: ColSpanSpec;
  /** The columns the rules read, each once, and for every rule the place of its column in them. */
  reads: Col[];
  slot: number[];
  field: Col | null;
}

/**
 * The wide cells of the rows of one block, found row by row as they are asked for. `at[i]` is 0
 * for a row not looked at yet, 1 for a row without a wide cell, else the place in `store` of
 * the row's entry: the number of wide cells, then first and last column of each, ascending.
 */
interface WideBlock {
  first: number;
  at: Int32Array;
  store: number[];
}

function blank(value: unknown): boolean {
  return value === null || value === undefined || value === '' || value !== value;
}

/** Equal for merging: the same primitive, or the same instant. Two empty values are equal. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return blank(a) && blank(b);
}

/**
 * Resolves positions to cells for one view and layout. Everything is computed on demand and
 * bounded: a row question reads at most `MAX_ROW_SPAN` rows of one column, a column question the
 * spanning columns of one row.
 */
export class SpanResolver {
  private layoutVersion = -1;
  private view: RowView | null = null;
  private rowCount = -1;
  private content = -1;
  private metrics: RowMetrics | null = null;
  private pageFirst = -1;
  private pageLast = -1;
  private plans: Array<RowPlan | null> = [];
  /** Layout indices of the columns with a row plan, ascending. */
  private planned: number[] = [];
  /** The columns with `colSpan`, by layout index ascending. */
  private wide: WidePlan[] = [];
  /** Per column, whether a wide cell that starts at or before it could cover it. */
  private coverable: boolean[] = [];
  /** Per column the runs last asked for, newest first: the window, a reaching row, the active row. */
  private runs: Array<Run[] | undefined> = [];
  /** The blocks whose wide cells were asked for last, newest first. */
  private wideBlocks: WideBlock[] = [];
  /** Values of the columns the rules of one column read, for the row being asked. */
  private readonly scratch: unknown[] = [];
  private named = new Map<string, Col>();
  /** Rows of a block: no merged cell crosses a multiple of it. A power of two. */
  private block = MAX_ROW_SPAN;
  /** The source of the question being answered. */
  private source: RowSource | null = null;
  /** Changes whenever an answer may have. */
  stamp = 0;

  constructor(private readonly input: SpanInput) {}

  /** Bring the plan and the caches in line with the input. Cheap when nothing changed. */
  private sync(): void {
    const { layout, view, metrics, contentVersion, page } = this.input;
    // Read once per question, not once per row: nothing changes it while a question is answered.
    this.source = this.input.source;
    const tall = metrics && metrics.variable ? metrics : null;
    const pageFirst = page ? page.first : -1;
    const pageLast = page ? page.last : -1;
    if (layout.version !== this.layoutVersion) {
      this.layoutVersion = layout.version;
      this.named.clear();
      this.plans = [];
      this.planned = [];
      this.wide = [];
      const cols = layout.cols;
      const n = cols.length;
      const leftEnd = layout.left.length - 1;
      const centerEnd = leftEnd + layout.center.length;
      // What a row costs to look at: `reads` to compare it with its neighbours in every merging
      // column, `tests` to find its wide cells. Both are capped before any row is read; a column
      // beyond a cap keeps plain cells.
      let reads = 0;
      let tests = 0;
      let refusedRows = '';
      let refusedColumns = '';
      for (let c = 0; c < n; c++) {
        const col = cols[c].col;
        const spec = col.special ? null : (col.rowSpan ?? null);
        if (spec && reads + 1 + spec.within.length > MAX_ROW_SPAN_READS) {
          if (!refusedRows) refusedRows = col.id;
          this.plans.push(null);
        } else if (spec) {
          const keys = [spec.by === null ? col : this.columnFor(spec.by)];
          for (const entry of spec.within) keys.push(this.columnFor(entry));
          reads += keys.length;
          this.plans.push({ keys, blanks: spec.blanks });
          this.planned.push(c);
        } else {
          this.plans.push(null);
        }
        const wide = col.special ? null : ((col.colSpan as ColSpanSpec | undefined) ?? null);
        if (!wide) continue;
        const cost = Math.max(1, wide.rules.length + (wide.field === null ? 0 : 1));
        if (tests + cost > MAX_COL_SPAN_TESTS) {
          if (!refusedColumns) refusedColumns = col.id;
          continue;
        }
        tests += cost;
        // A cell stays inside its pinned region, and never covers a column the grid added itself
        // (checkboxes, row numbers).
        let limit = c <= leftEnd ? leftEnd : c <= centerEnd ? centerEnd : n - 1;
        for (let k = c + 1; k <= limit; k++) if (cols[k].col.special) limit = k - 1;
        const plan: WidePlan = { index: c, limit, spec: wide, reads: [], slot: [], field: null };
        for (const rule of wide.rules) {
          const read = rule.field === null ? col : this.columnFor(rule.field);
          let at = plan.reads.indexOf(read);
          if (at < 0) at = plan.reads.push(read) - 1;
          plan.slot.push(at);
        }
        if (wide.field !== null) plan.field = this.columnFor(wide.field);
        this.wide.push(plan);
      }
      if (refusedRows) {
        warn(
          `rowSpan: the columns compare more than ${MAX_ROW_SPAN_READS} values per row; "${refusedRows}" and the merging columns after it show plain cells`,
        );
      }
      if (refusedColumns) {
        warn(
          `colSpan: the columns have more than ${MAX_COL_SPAN_TESTS} rules and fields in all; the colSpan of "${refusedColumns}" and of the columns after it is ignored`,
        );
      }
      let block = MAX_ROW_SPAN;
      while (block > 1 && block * (reads + tests) > MAX_SPAN_WORK) block >>= 1;
      if (block < MAX_ROW_SPAN && this.planned.length > 0) {
        warn(
          `rowSpan: with ${this.planned.length} merging columns and ${tests} colSpan rules a merged cell covers at most ${block} rows`,
        );
      }
      this.block = block;
      // A wide cell stays inside its pinned region, so only columns after a spanning column of
      // their own region can be covered.
      this.coverable = [];
      let next = 0;
      let seen = false;
      for (let c = 0; c < n; c++) {
        if (c === leftEnd + 1 || c === centerEnd + 1) seen = false;
        if (next < this.wide.length && this.wide[next].index === c) {
          seen = true;
          next++;
        }
        this.coverable.push(seen);
      }
    } else if (
      view === this.view &&
      view.rowCount === this.rowCount &&
      contentVersion === this.content &&
      tall === this.metrics &&
      pageFirst === this.pageFirst &&
      pageLast === this.pageLast
    ) {
      return;
    }
    this.pageFirst = pageFirst;
    this.pageLast = pageLast;
    this.view = view;
    this.rowCount = view.rowCount;
    this.content = contentVersion;
    this.metrics = tall;
    this.runs = [];
    this.wideBlocks = [];
    this.stamp++;
  }

  /** The column a name refers to: a column by id, else a stand-in that reads the field. */
  private columnFor(id: string): Col {
    let col = this.named.get(id);
    if (!col) {
      col =
        this.input.column(id) ??
        ({ id, field: id, path: id.includes('.') ? id.split('.') : null } as Col);
      this.named.set(id, col);
    }
    return col;
  }

  /** False while no shown column spans: every position is then its own cell. */
  get active(): boolean {
    this.sync();
    return this.planned.length > 0 || this.wide.length > 0;
  }

  /** Whether any shown column has `colSpan`. */
  get hasColumnSpans(): boolean {
    this.sync();
    return this.wide.length > 0;
  }

  /** Layout indices of the columns whose cells can merge down, ascending. */
  get rowSpanColumns(): readonly number[] {
    this.sync();
    return this.planned;
  }

  /** Source index of a view row that is a loaded row of data, else -1. */
  private dataRow(viewIndex: number): number {
    const view = this.view as RowView;
    if (view.kindAt(viewIndex) !== ROW_DATA) return -1;
    const s = view.sourceAt(viewIndex);
    return s >= 0 && (this.source as RowSource).isLoaded(s) ? s : -1;
  }

  /** Whether the cells of a shown column can merge down. */
  merges(c: number): boolean {
    this.sync();
    return c >= 0 && c < this.plans.length && this.plans[c] !== null;
  }

  /** Rows of a block: the most a merged cell covers in this layout. */
  get blockRows(): number {
    this.sync();
    return this.block;
  }

  /** How many columns the cell of a spanning column asks for in a row. */
  private asked(source: RowSource, sourceIndex: number, plan: WidePlan): number {
    const rules = plan.spec.rules;
    if (rules.length > 0) {
      // A column is read once per row, however many rules test it (at most 20, so a bit each).
      const values = this.scratch;
      const reads = plan.reads;
      const slot = plan.slot;
      let have = 0;
      for (let i = 0; i < rules.length; i++) {
        const k = slot[i];
        if ((have & (1 << k)) === 0) {
          values[k] = source.value(sourceIndex, reads[k]);
          have |= 1 << k;
        }
        if (rules[i].test(values[k])) return rules[i].span;
      }
    }
    if (plan.field !== null) return spanCount(source.value(sourceIndex, plan.field));
    return plan.spec.count;
  }

  /** The block a row is in, with what is known of its wide cells; the newest block comes first. */
  private wideBlock(viewIndex: number): WideBlock {
    const size = this.block;
    const first = viewIndex - (viewIndex % size);
    const blocks = this.wideBlocks;
    for (let i = 0; i < blocks.length; i++) {
      const hit = blocks[i];
      if (hit.first !== first) continue;
      if (i > 0) {
        blocks.splice(i, 1);
        blocks.unshift(hit);
      }
      return hit;
    }
    let block: WideBlock;
    if (blocks.length >= WIDE_BLOCKS) {
      block = blocks.pop() as WideBlock;
      block.at.fill(0);
      block.store.length = 2;
    } else {
      // Places 0 and 1 of the store are never an entry: they are the two marks of `at`.
      block = { first, at: new Int32Array(size), store: [0, 0] };
    }
    block.first = first;
    blocks.unshift(block);
    return block;
  }

  /**
   * The wide cells of a row: the place of its entry in `block.store` (the number of cells, then
   * the first and last column of each), or 0 when no cell of the row covers more than its own
   * column. A row is looked at once and remembered with its block.
   */
  private wideCells(viewIndex: number, block: WideBlock): number {
    const i = viewIndex - block.first;
    const known = block.at[i];
    if (known !== 0) return known === 1 ? 0 : known;
    let place = 0;
    const s = this.dataRow(viewIndex);
    if (s >= 0) {
      const source = this.source as RowSource;
      const store = block.store;
      let covered = -1;
      for (const plan of this.wide) {
        const p = plan.index;
        if (p <= covered) continue;
        const want = this.asked(source, s, plan);
        if (want <= 1) continue;
        const end = Math.min(plan.limit, p + want - 1);
        if (end <= p) continue;
        if (place === 0) {
          place = store.length;
          store.push(0);
        }
        store[place]++;
        store.push(p, end);
        covered = end;
      }
    }
    block.at[i] = place === 0 ? 1 : place;
    return place;
  }

  /**
   * The wide cell that holds column `c` in a row: true with its first and last column in `out`,
   * false when the position is one column wide.
   */
  private cover(viewIndex: number, c: number, out: SpanRect | null): boolean {
    if (this.wide.length === 0) return false;
    const block = this.wideBlock(viewIndex);
    const place = this.wideCells(viewIndex, block);
    if (place === 0) return false;
    const store = block.store;
    // The last cell that starts at or before `c`.
    let low = 0;
    let high = store[place] - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (store[place + 1 + 2 * mid] <= c) low = mid;
      else high = mid - 1;
    }
    const start = store[place + 1 + 2 * low];
    const end = store[place + 2 + 2 * low];
    if (start > c || end < c) return false;
    if (out) {
      out.left = start;
      out.right = end;
    }
    return true;
  }

  /** The rows the cell at `viewIndex` in a merging column covers. The result is reused. */
  private rowRun(viewIndex: number, c: number): Run {
    let kept = this.runs[c];
    if (!kept) kept = this.runs[c] = [];
    for (let i = 0; i < kept.length; i++) {
      const hit = kept[i];
      if (viewIndex < hit.top || viewIndex > hit.bottom) continue;
      if (i > 0) {
        kept.splice(i, 1);
        kept.unshift(hit);
      }
      return hit;
    }
    const run: Run = kept.length >= RUN_CACHE ? (kept.pop() as Run) : { top: 0, bottom: 0 };
    kept.unshift(run);
    run.top = run.bottom = viewIndex;
    const plan = this.plans[c] as RowPlan;
    const input = this.input;
    const s = this.dataRow(viewIndex);
    const coverable = this.coverable[c];
    if (s < 0 || (coverable && this.cover(viewIndex, c, null))) return run;
    const keys = plan.keys;
    const source = this.source as RowSource;
    const first = source.value(s, keys[0]);
    if (!plan.blanks && blank(first)) return run;
    const count = keys.length;
    const own: unknown[] = [first];
    for (let k = 1; k < count; k++) own.push(source.value(s, keys[k]));
    const joins = (other: number): boolean => {
      const o = this.dataRow(other);
      if (o < 0) return false;
      for (let k = 0; k < count; k++) if (!same(source.value(o, keys[k]), own[k])) return false;
      return !coverable || !this.cover(other, c, null);
    };
    const tall = this.metrics;
    const height = input.rowHeight;
    let blockTop = viewIndex - (viewIndex % this.block);
    let blockEnd = Math.min(this.rowCount - 1, blockTop + this.block - 1);
    // A merged cell ends with the page: nothing reaches into the page or out of it.
    if (this.pageFirst >= 0) {
      if (viewIndex < this.pageFirst) blockEnd = Math.min(blockEnd, this.pageFirst - 1);
      else if (viewIndex > this.pageLast) blockTop = Math.max(blockTop, this.pageLast + 1);
      else {
        blockTop = Math.max(blockTop, this.pageFirst);
        blockEnd = Math.min(blockEnd, this.pageLast);
      }
    }
    let top = viewIndex;
    // A row with an open detail is taller than its cells: nothing merges across the detail.
    while (top > blockTop && !(tall && tall.height(top - 1) !== height) && joins(top - 1)) top--;
    let bottom = viewIndex;
    while (bottom < blockEnd && !(tall && tall.height(bottom) !== height) && joins(bottom + 1)) {
      bottom++;
    }
    run.top = top;
    run.bottom = bottom;
    return run;
  }

  /**
   * The cell that covers a position: its rows and layout columns. A position outside the view or
   * the layout is its own cell. Pass `out` to avoid an allocation.
   */
  cellAt(viewIndex: number, c: number, out?: SpanRect): SpanRect {
    const rect = out ?? { top: 0, bottom: 0, left: 0, right: 0 };
    rect.top = rect.bottom = viewIndex;
    rect.left = rect.right = c;
    this.sync();
    if (viewIndex < 0 || viewIndex >= this.rowCount || c < 0 || c >= this.plans.length) return rect;
    if (this.coverable[c] && this.cover(viewIndex, c, rect)) return rect;
    if (this.plans[c]) {
      const run = this.rowRun(viewIndex, c);
      rect.top = run.top;
      rect.bottom = run.bottom;
    }
    return rect;
  }

  /**
   * The smallest rectangle of whole cells that contains `rect`. Merged cells are followed at the
   * top and bottom row of every merging column in it; column spans are looked for in the first
   * and last `MAX_SPAN_EXPAND_ROWS` rows only, so that a tall range costs a bounded amount.
   */
  expand(rect: SpanRect): SpanRect {
    const out = { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    this.sync();
    if (this.planned.length === 0 && this.wide.length === 0) return out;
    const n = this.plans.length;
    if (out.top < 0 || out.bottom >= this.rowCount || out.left < 0 || out.right >= n) return out;
    for (let pass = 0; pass < 64; pass++) {
      let grown = false;
      for (const c of this.planned) {
        if (c < out.left || c > out.right) continue;
        const top = this.cellAt(out.top, c).top;
        if (top < out.top) {
          out.top = top;
          grown = true;
        }
        const bottom = this.cellAt(out.bottom, c).bottom;
        if (bottom > out.bottom) {
          out.bottom = bottom;
          grown = true;
        }
      }
      if (this.wide.length > 0) {
        const height = out.bottom - out.top + 1;
        // As many rows from each end as one block has, so that this costs what a block costs.
        const reach = Math.min(MAX_SPAN_EXPAND_ROWS, this.block);
        const head = Math.min(height, reach);
        const tailFrom = Math.max(out.top + head, out.bottom - reach + 1);
        const side: SpanRect = { top: 0, bottom: 0, left: 0, right: 0 };
        const look = (row: number): void => {
          if (this.cover(row, out.left, side) && side.left < out.left) {
            out.left = side.left;
            grown = true;
          }
          if (this.cover(row, out.right, side) && side.right > out.right) {
            out.right = side.right;
            grown = true;
          }
        };
        for (let row = out.top; row < out.top + head; row++) look(row);
        for (let row = tailFrom; row <= out.bottom; row++) look(row);
      }
      if (!grown) break;
    }
    return out;
  }

  /**
   * The first row at or below `from` that no merged cell of the columns `left..right` reaches
   * down to from above it, searching upwards: where a range can end when its lower edge moves up
   * to `from`. Returns `from` itself when no merged cell crosses below it.
   */
  cutAbove(from: number, left: number, right: number): number {
    this.sync();
    let row = from;
    for (let pass = 0; pass < 64; pass++) {
      let moved = false;
      for (const c of this.planned) {
        if (c < left || c > right || row < 0) continue;
        const cell = this.cellAt(row, c);
        // The cell goes on below the cut: the cut moves above the whole cell.
        if (cell.bottom > row) {
          row = cell.top - 1;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return row;
  }

  /** The counterpart of `cutAbove` for an upper edge that moves down to `from`. */
  cutBelow(from: number, left: number, right: number): number {
    this.sync();
    let row = from;
    for (let pass = 0; pass < 64; pass++) {
      let moved = false;
      for (const c of this.planned) {
        if (c < left || c > right || row >= this.rowCount) continue;
        const cell = this.cellAt(row, c);
        if (cell.top < row) {
          row = cell.bottom + 1;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return row;
  }
}
