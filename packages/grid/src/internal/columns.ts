import type { AeGridAggregate, AeGridColumnType } from '../types.js';
import type { Col, ColumnLayout, LaidCol } from './contracts.js';
import { REGION_CENTER, REGION_LEFT, REGION_RIGHT } from './contracts.js';
import { normalizeCell } from './cell-spec.js';
import { normalizeRef } from './components.js';
import { normalizeConditional } from './conditional.js';
import { normalizeColSpan, normalizeRowSpan } from './span-model.js';
import { defaultEditor } from './edit-spec.js';
import { richEditor } from './editors-spec.js';
import { normalizeFormat } from './format.js';
import { CALC_FIELD, MAX_FORMULA_LENGTH } from './formula.js';
import { describe, warn } from './warn.js';

export const MAX_COLUMNS = 2000;
export const MIN_WIDTH = 24;
export const MAX_WIDTH = 4000;
const DEFAULT_WIDTH = 150;
const DEFAULT_MIN_WIDTH = 48;
const DEFAULT_MAX_WIDTH = 2000;
const MAX_TEXT = 200;
/** Largest `flex` share of a column. */
const MAX_FLEX = 1000;
export const SELECT_COLUMN_ID = 'ae-grid:select';
const SELECT_COLUMN_WIDTH = 44;
/** Master/detail slice: the column the grid adds for the detail toggles. */
export const DETAIL_COLUMN_ID = 'ae-grid:detail';
const DETAIL_COLUMN_WIDTH = 40;
// Row features slice: the columns the grid adds for row numbers and the row drag handle.
export const ROW_NUMBER_COLUMN_ID = 'ae-grid:rownum';
export const ROW_DRAG_COLUMN_ID = 'ae-grid:rowdrag';
const ROW_DRAG_COLUMN_WIDTH = 36;
/** Ids starting with this are the grid's own. */
const RESERVED_PREFIX = 'ae-grid:';

const TYPES: readonly AeGridColumnType[] = ['text', 'number', 'date', 'boolean'];
const ALIGNS = ['left', 'center', 'right', 'start', 'end'];
// Grouping slice
const AGGREGATES: readonly AeGridAggregate[] = [
  'sum',
  'avg',
  'min',
  'max',
  'count',
  'countDistinct',
  'first',
  'last',
];

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function bool(value: unknown, fallback: boolean, what: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  warn(`column ${what} must be a boolean; using ${fallback}`);
  return fallback;
}

/** Columns that were told that they ask for both kinds of span; the console lists this many. */
const MAX_BOTH_WARNINGS = 16;
const saidBoth = new Set<string>();

function normalizeColumn(input: unknown, position: number): Col | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    warn(`columns[${position}] is not an object and was ignored`);
    return null;
  }
  const raw = input as Record<string, unknown>;
  const pick = (value: unknown) =>
    typeof value === 'string' && value !== ''
      ? value.slice(0, MAX_TEXT)
      : finite(value)
        ? String(value)
        : '';
  const id = pick(raw.id) || pick(raw.field);
  if (!id || id.startsWith(RESERVED_PREFIX)) {
    warn(`columns[${position}] has no usable id or field and was ignored`);
    return null;
  }
  const field = pick(raw.field) || id;
  let type: AeGridColumnType = 'text';
  if (raw.type !== undefined) {
    if (TYPES.includes(raw.type as AeGridColumnType)) type = raw.type as AeGridColumnType;
    else warn(`column "${id}": unknown type ${describe(raw.type)}; using "text"`);
  }
  // Calculated columns slice: a formula gives numbers unless the column says otherwise.
  if (raw.type === undefined && typeof raw.formula === 'string' && raw.formula !== '') {
    type = 'number';
  }
  let minWidth = DEFAULT_MIN_WIDTH;
  if (raw.minWidth !== undefined) {
    if (finite(raw.minWidth)) minWidth = clamp(Math.round(raw.minWidth), MIN_WIDTH, MAX_WIDTH);
    else warn(`column "${id}": minWidth must be a number`);
  }
  let maxWidth = Math.max(DEFAULT_MAX_WIDTH, minWidth);
  if (raw.maxWidth !== undefined) {
    if (finite(raw.maxWidth)) maxWidth = clamp(Math.round(raw.maxWidth), minWidth, MAX_WIDTH);
    else warn(`column "${id}": maxWidth must be a number`);
  }
  let width = clamp(DEFAULT_WIDTH, minWidth, maxWidth);
  if (raw.width !== undefined) {
    if (finite(raw.width)) {
      width = clamp(Math.round(raw.width), minWidth, maxWidth);
      if (width !== Math.round(raw.width)) {
        warn(`column "${id}": width ${describe(raw.width)} was clamped to ${width}`);
      }
    } else {
      warn(`column "${id}": width must be a number of pixels; using ${width}`);
    }
  }
  let flex = 0;
  if (raw.flex !== undefined && raw.flex !== null) {
    if (finite(raw.flex) && raw.flex > 0) {
      flex = Math.min(raw.flex, MAX_FLEX);
      if (flex !== raw.flex) warn(`column "${id}": flex was limited to ${MAX_FLEX}`);
    } else if (raw.flex !== 0) {
      warn(`column "${id}": flex must be a positive number; the column keeps its width`);
    }
  }
  let pin: 'left' | 'right' | null = null;
  if (raw.pin !== undefined && raw.pin !== null) {
    if (raw.pin === 'left' || raw.pin === 'right') pin = raw.pin;
    else warn(`column "${id}": pin must be "left" or "right"`);
  }
  let align = type === 'number' ? 'end' : 'start';
  if (raw.align !== undefined) {
    if (ALIGNS.includes(raw.align as string)) align = raw.align as string;
    else warn(`column "${id}": unknown align ${describe(raw.align)}`);
  }
  let collation: Col['collation'] = 'natural';
  if (raw.collation !== undefined) {
    if (raw.collation === 'natural' || raw.collation === 'locale' || raw.collation === 'binary') {
      collation = raw.collation;
    } else {
      warn(`column "${id}": unknown collation ${describe(raw.collation)}`);
    }
  }
  // Grouping slice
  let aggregate: AeGridAggregate | null = null;
  if (raw.aggregate !== undefined && raw.aggregate !== null) {
    if (!AGGREGATES.includes(raw.aggregate as AeGridAggregate)) {
      warn(`column "${id}": unknown aggregate ${describe(raw.aggregate)}`);
    } else if (
      (raw.aggregate === 'sum' || raw.aggregate === 'avg') &&
      type !== 'number' &&
      type !== 'boolean'
    ) {
      warn(`column "${id}": aggregate "${raw.aggregate}" needs a number or boolean column`);
    } else {
      aggregate = raw.aggregate as AeGridAggregate;
    }
  }
  const header =
    typeof raw.header === 'string'
      ? raw.header.slice(0, MAX_TEXT)
      : finite(raw.header)
        ? String(raw.header)
        : id;
  // --- cell editing
  const editable = bool(raw.editable, false, `"${id}".editable`);
  let readOnlyField: string | null = null;
  if (raw.readOnlyField !== undefined && raw.readOnlyField !== null) {
    if (typeof raw.readOnlyField === 'string' && raw.readOnlyField !== '') {
      readOnlyField = raw.readOnlyField.slice(0, MAX_TEXT);
    } else warn(`column "${id}": readOnlyField must be a field name`);
  }
  // --- cell spanning slice. A cell spans rows or columns, never both, and the columns win:
  // a cell that is wide in a row is not merged with the rows around it. Said once per column.
  const rowSpan = normalizeRowSpan(raw.rowSpan, id);
  const colSpan = normalizeColSpan(raw.colSpan, id, type);
  if (rowSpan && colSpan && !saidBoth.has(id)) {
    if (saidBoth.size < MAX_BOTH_WARNINGS) {
      saidBoth.add(id);
      warn(
        colSpan.field === null && colSpan.rules.length === 0
          ? `column "${id}" has rowSpan and colSpan: every cell covers ${colSpan.count} columns, so rowSpan has no effect`
          : `column "${id}" has rowSpan and colSpan: colSpan wins, a cell that covers several columns in a row is not merged with the rows around it`,
      );
    } else {
      warn(
        `more than ${MAX_BOTH_WARNINGS} columns have rowSpan and colSpan: colSpan wins in each of them; the others are not listed`,
      );
    }
  }
  return {
    id,
    field,
    path: field.includes('.') ? field.split('.') : null,
    header,
    type,
    width,
    minWidth,
    maxWidth,
    flex,
    pin,
    align,
    sortable: bool(raw.sortable, true, `"${id}".sortable`),
    filterable: bool(raw.filterable, true, `"${id}".filterable`),
    resizable: bool(raw.resizable, true, `"${id}".resizable`),
    hidden: bool(raw.hidden, false, `"${id}".hidden`),
    format: raw.format === undefined ? null : normalizeFormat(raw.format, id),
    collation,
    special: null,
    aggregate,
    editable,
    // The editor description only matters, and is only validated, for editable columns.
    // Richer editors slice: `richEditor` is `normalizeEditor` plus the kinds of editors-spec.ts.
    editor: editable ? richEditor(raw.editor, id, type, raw.format) : defaultEditor(type),
    readOnlyField,
    // --- row features slice
    conditional: normalizeConditional(raw.conditional, id, type),
    tooltip: bool(raw.tooltip, false, `"${id}".tooltip`),
    // --- cell renderers slice
    cell: normalizeCell(raw.cell, id),
    // --- quick slice
    filterMode: filterMode(raw.filterMode, id),
    // --- cell spanning slice
    rowSpan,
    colSpan,
    // Components slice: references to registered components, as data.
    headerCell: normalizeRef(raw.headerCell, `column "${id}".headerCell`),
    filterPanel: normalizeRef(raw.filterPanel, `column "${id}".filterPanel`),
  };
}

/** Quick slice: `column.filterMode`, or undefined for the default (a condition). */
function filterMode(raw: unknown, id: string): 'condition' | 'values' | 'both' | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (raw === 'condition' || raw === 'values' || raw === 'both') return raw;
  warn(`column "${id}": filterMode must be "condition", "values" or "both"`);
  return undefined;
}

// ---------------------------------------------------------------- calculated columns slice

/** `column.formula`: the column is computed, so it has its own field and cannot be edited. */
function calculatedColumn(col: Col | null, input: unknown): Col | null {
  if (!col) return null;
  const formula = (input as { formula?: unknown }).formula;
  if (formula === undefined || formula === null) return col;
  if (typeof formula !== 'string' || formula.trim() === '') {
    warn(`column "${col.id}": formula must be a non-empty string and was ignored`);
    return col;
  }
  if (col.editable) warn(`column "${col.id}": a calculated column cannot be editable`);
  return {
    ...col,
    field: CALC_FIELD + col.id,
    path: null,
    editable: false,
    // Longer text is not kept; the column then reports that its formula is too long.
    formula: formula.slice(0, MAX_FORMULA_LENGTH + 1),
  };
}

// ---------------------------------------------------------------- end calculated columns slice

const SELECT_COLUMN: Col = {
  id: SELECT_COLUMN_ID,
  field: '',
  path: null,
  header: '',
  type: 'boolean',
  width: SELECT_COLUMN_WIDTH,
  minWidth: SELECT_COLUMN_WIDTH,
  maxWidth: SELECT_COLUMN_WIDTH,
  pin: 'left',
  align: 'center',
  sortable: false,
  filterable: false,
  resizable: false,
  hidden: false,
  format: null,
  collation: 'natural',
  special: 'select',
  aggregate: null,
  editable: false,
  editor: defaultEditor('boolean'),
  readOnlyField: null,
  conditional: [],
  tooltip: false,
  cell: null,
};

/** Master/detail slice: its cells hold the toggle of a row and, while open, the row's detail. */
const DETAIL_COLUMN: Col = {
  ...SELECT_COLUMN,
  id: DETAIL_COLUMN_ID,
  type: 'text',
  width: DETAIL_COLUMN_WIDTH,
  minWidth: DETAIL_COLUMN_WIDTH,
  maxWidth: DETAIL_COLUMN_WIDTH,
  special: 'detail',
  editor: defaultEditor('text'),
};
/** Row features slice: the row number column, for an export that asks for row numbers. */
export function rowNumberColumn(header: string): Col {
  return ownColumn(ROW_NUMBER_COLUMN_ID, 'rownum', header, 64);
}

/** Row features slice: a column the grid adds itself, pinned to the inline start. */
function ownColumn(id: string, special: 'rownum' | 'rowdrag', header: string, width: number): Col {
  return {
    ...SELECT_COLUMN,
    id,
    header,
    type: special === 'rownum' ? 'number' : 'text',
    width,
    minWidth: width,
    maxWidth: width,
    align: special === 'rownum' ? 'end' : 'center',
    special,
    editor: defaultEditor('text'),
  };
}

function stringList(value: unknown, what: string): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    warn(`${what} must be an array of column ids and was ignored`);
    return null;
  }
  return value.filter((entry): entry is string => typeof entry === 'string').slice(0, MAX_COLUMNS);
}

/**
 * Divide `total` pixels among items in proportion to their weights, within each item's limits:
 * what an item cannot take (or must take) is settled first and the rest is divided again, as CSS
 * flex layout does. Whole pixels; when the limits allow, the sizes add up to `total` exactly.
 */
export function distribute(
  total: number,
  items: ReadonlyArray<{ weight: number; min: number; max: number }>,
): number[] {
  const out = items.map((item) => item.min);
  let open = items.map((_, index) => index);
  let left = total;
  while (open.length > 0) {
    let weight = 0;
    for (const i of open) weight += items[i].weight;
    const share = (i: number) =>
      Math.max(0, weight > 0 ? (left * items[i].weight) / weight : left / open.length);
    let violation = 0;
    const raws = open.map(share);
    const sized = open.map((i, k) => {
      const size = clamp(raws[k], items[i].min, items[i].max);
      violation += size - raws[k];
      return size;
    });
    if (violation === 0) {
      // Whole pixels: round down and hand the pixels left over to the first columns.
      let spare = Math.round(left);
      open.forEach((i, k) => {
        out[i] = Math.floor(sized[k]);
        spare -= out[i];
      });
      for (const i of open) {
        if (spare <= 0) break;
        if (out[i] < items[i].max) {
          out[i]++;
          spare--;
        }
      }
      break;
    }
    // Too little room: settle the items at their minimum. Too much: those at their maximum.
    const next: number[] = [];
    open.forEach((i, k) => {
      if (violation > 0 ? sized[k] > raws[k] : sized[k] < raws[k]) {
        out[i] = sized[k];
        left -= sized[k];
      } else next.push(i);
    });
    // Rounding can leave a violation that settles nothing; then the sizes stand as they are.
    if (next.length === open.length) {
      open.forEach((i, k) => {
        out[i] = Math.round(sized[k]);
      });
      break;
    }
    open = next;
  }
  return out;
}

/** The column part of a view, always complete. */
export interface ColumnState {
  columnOrder: string[];
  columnWidths: Record<string, number>;
  pinned: { left: string[]; right: string[] };
  hidden: string[];
}

/**
 * Owns column definitions and the user-adjustable state on top of them (order, widths, pins,
 * visibility), and derives the layout the renderer and keyboard code use.
 */
/** Source of layout versions, shared by every `ColumnModel` (see `ColumnModel.version`). */
let layoutVersions = 0;

export class ColumnModel {
  private defs: Col[] = [];
  private defsById = new Map<string, Col>();
  private order: string[] | null = null;
  private widths = new Map<string, number>();
  private pins = new Map<string, 'left' | 'right' | null>();
  private hiddenState = new Map<string, boolean>();
  private selectColumn = false;
  private detailColumn = false;
  private cached: ColumnLayout | null = null;
  /**
   * Version of the layout. Unique across all models: the grid shows the layout of one model or
   * of another (the application's columns, or the generated ones of a pivot), and whoever
   * remembers a version must see a change when the model is swapped.
   */
  private version = ++layoutVersions;
  // Aggregates slice: the aggregates the definitions give, and the ones chosen on top of them.
  private aggregateBase = new Map<string, AeGridAggregate | null>();
  private aggregateInput: unknown = undefined;
  private aggregateChoice = new Map<string, AeGridAggregate | null>();
  // --- column sizing
  /** Width of the viewport the columns are laid out in; 0 until it is measured. */
  private available = 0;
  /** Widths of the columns that flex, as of the last layout. */
  private flexWidths = new Map<string, number>();
  /** Whether the last layout had a column that flexes. */
  private flexing = false;
  /** `fit()` is in force: the weight of each fitted column, kept so repeated fits do not drift. */
  private fitWeights: Map<string, number> | null = null;
  /** The layout version the fit in force was last applied to. */
  private fitVersion = -1;

  /** Replace the definitions. State for ids that still exist is kept. */
  setDefs(input: unknown): void {
    const defs: Col[] = [];
    const byId = new Map<string, Col>();
    if (Array.isArray(input)) {
      if (input.length > MAX_COLUMNS) {
        warn(`columns has ${input.length} entries; only the first ${MAX_COLUMNS} are used`);
      }
      const count = Math.min(input.length, MAX_COLUMNS);
      for (let i = 0; i < count; i++) {
        // Calculated columns slice: a column with a formula reads no field of the data.
        const col = calculatedColumn(normalizeColumn(input[i], i), input[i]);
        if (!col) continue;
        if (byId.has(col.id)) {
          warn(`columns[${i}] repeats the id "${col.id}" and was ignored`);
          continue;
        }
        byId.set(col.id, col);
        defs.push(col);
      }
    } else if (input !== undefined && input !== null) {
      warn('columns must be an array; showing no columns');
    }
    this.defs = defs;
    this.defsById = byId;
    this.fitWeights = null;
    for (const map of [this.widths, this.pins, this.hiddenState]) {
      for (const id of map.keys()) if (!byId.has(id)) map.delete(id);
    }
    if (this.order) this.order = this.order.filter((id) => byId.has(id));
    this.aggregateBase = new Map(defs.map((col) => [col.id, col.aggregate]));
    this.resolveAggregates();
    this.invalidate();
  }

  // ---------------------------------------------------------------- aggregates slice

  /**
   * Validate the chosen aggregates against the definitions and make them the columns'
   * `aggregate`. Returns whether a column changed.
   */
  private resolveAggregates(): boolean {
    const input = this.aggregateInput;
    const choice = new Map<string, AeGridAggregate | null>();
    if (input !== undefined && input !== null) {
      if (typeof input !== 'object' || Array.isArray(input)) {
        warn('aggregates must be an object of column id to aggregate and was ignored');
      } else if (this.defs.length > 0) {
        // Columns may be assigned later: nothing is checked (or warned about) before that.
        const unknown: string[] = [];
        for (const id of Object.keys(input).slice(0, MAX_COLUMNS)) {
          const col = this.defsById.get(id);
          const raw = (input as Record<string, unknown>)[id];
          if (!col || col.special) {
            if (unknown.length < 5) unknown.push(id);
            continue;
          }
          const fn = raw === null || raw === 'none' ? null : raw;
          if (fn !== null && !AGGREGATES.includes(fn as AeGridAggregate)) {
            warn(`aggregates["${id}"]: unknown aggregate ${describe(raw)}`);
            continue;
          }
          if ((fn === 'sum' || fn === 'avg') && col.type !== 'number' && col.type !== 'boolean') {
            warn(`aggregates["${id}"]: aggregate "${fn}" needs a number or boolean column`);
            continue;
          }
          // Only what differs from the definition is a choice.
          if (fn !== this.aggregateBase.get(id)) choice.set(id, fn as AeGridAggregate | null);
        }
        if (unknown.length) warn(`aggregates refers to unknown columns: ${describe(unknown)}`);
      }
    }
    this.aggregateChoice = choice;
    let changed = false;
    for (const col of this.defs) {
      const next = choice.has(col.id)
        ? (choice.get(col.id) as AeGridAggregate | null)
        : (this.aggregateBase.get(col.id) ?? null);
      if (col.aggregate === next) continue;
      (col as { aggregate: AeGridAggregate | null }).aggregate = next;
      changed = true;
    }
    return changed;
  }

  /** The chosen aggregates that differ from the definitions (`null`: none). */
  getAggregates(): Record<string, AeGridAggregate | null> {
    const out: Record<string, AeGridAggregate | null> = {};
    for (const [id, fn] of this.aggregateChoice) out[id] = fn;
    return out;
  }

  /** Replace the chosen aggregates. Returns whether a column's aggregate changed. */
  setAggregates(input: unknown): boolean {
    this.aggregateInput = input;
    const changed = this.resolveAggregates();
    if (changed) this.invalidate();
    return changed;
  }

  // ---------------------------------------------------------------- end aggregates slice

  /**
   * Pivot slice: replace the definitions with columns the grid generated itself (already valid
   * `Col`s, so their ids are not cut to the length of a hand-written id). State for ids that
   * still exist is kept, as in `setDefs`.
   */
  setGenerated(cols: readonly Col[]): void {
    const defs: Col[] = [];
    const byId = new Map<string, Col>();
    for (const col of cols.slice(0, MAX_COLUMNS)) {
      if (byId.has(col.id)) continue;
      byId.set(col.id, col);
      defs.push(col);
    }
    this.defs = defs;
    this.defsById = byId;
    for (const map of [this.widths, this.pins, this.hiddenState]) {
      for (const id of map.keys()) if (!byId.has(id)) map.delete(id);
    }
    if (this.order) this.order = this.order.filter((id) => byId.has(id));
    this.invalidate();
  }

  setSelectColumn(on: boolean): void {
    if (this.selectColumn === on) return;
    this.selectColumn = on;
    this.invalidate();
  }

  // ---- row features slice
  private rowColumns: Col[] = [];
  private rowColumnsKey = '';

  /**
   * The row drag handle column and the row number column, which come before every other column.
   * `numberWidth` is the width the row numbers need; the header texts come from the messages.
   */
  setRowColumns(drag: string | null, numbers: string | null, numberWidth: number): void {
    const key = `${drag}|${numbers}|${numberWidth}`;
    if (key === this.rowColumnsKey) return;
    this.rowColumnsKey = key;
    this.rowColumns = [];
    if (drag !== null) {
      this.rowColumns.push(ownColumn(ROW_DRAG_COLUMN_ID, 'rowdrag', drag, ROW_DRAG_COLUMN_WIDTH));
    }
    if (numbers !== null) {
      this.rowColumns.push(ownColumn(ROW_NUMBER_COLUMN_ID, 'rownum', numbers, numberWidth));
    }
    this.invalidate();
  }

  /** Master/detail slice: show the column of detail toggles (after the selection column). */
  setDetailColumn(on: boolean): void {
    if (this.detailColumn === on) return;
    this.detailColumn = on;
    this.invalidate();
  }

  get(id: string): Col | undefined {
    return this.defsById.get(id);
  }

  get all(): readonly Col[] {
    return this.defs;
  }

  private invalidate(): void {
    this.cached = null;
    this.version = ++layoutVersions;
  }

  // ---- column groups slice
  /**
   * Columns to leave out of the layout without hiding them in the view (the columns a collapsed
   * column group does not show). Called with the columns that are not hidden, in display order.
   */
  suppressor: ((shown: readonly Col[]) => ReadonlySet<string>) | null = null;

  /** What `suppressor` answers changed: derive the layout again. */
  refresh(): void {
    this.invalidate();
  }

  private ordered(): Col[] {
    if (!this.order) return this.defs;
    const seen = new Set<string>();
    const out: Col[] = [];
    for (const id of this.order) {
      const col = this.defsById.get(id);
      if (col && !seen.has(id)) {
        seen.add(id);
        out.push(col);
      }
    }
    for (const col of this.defs) if (!seen.has(col.id)) out.push(col);
    return out;
  }

  widthOf(col: Col): number {
    const width = this.widths.get(col.id);
    if (width !== undefined) return clamp(width, col.minWidth, col.maxWidth);
    // A flex column without a width of its own has the width the last layout gave it.
    return (col.flex ? this.flexWidths.get(col.id) : undefined) ?? col.width;
  }

  /** Whether a column takes a share of the leftover width instead of having a width. */
  private flexes(col: Col): boolean {
    return !!col.flex && !col.special && !this.widths.has(col.id);
  }

  /**
   * The viewport has this width now. Flex columns are laid out again, and a fit that is in force
   * is repeated. Returns what changed: the layout, and (a repeated fit) widths that are part of
   * the view.
   */
  setAvailableWidth(width: number): { layout: boolean; widths: boolean } {
    if (width === this.available) return { layout: false, widths: false };
    this.available = width;
    const fitted = this.fitWeights ? this.applyFit().length > 0 : false;
    if (this.flexing && !fitted) this.invalidate();
    return { layout: this.flexing || fitted, widths: fitted };
  }

  /**
   * Fit the visible unpinned columns to the viewport, in proportion to their current widths and
   * within their limits, and keep fitting them when the viewport changes, until a width is set
   * some other way. Returns the columns whose width changed.
   */
  fit(): Array<{ id: string; width: number }> {
    const weights = new Map<string, number>();
    for (const laid of this.layout.center) {
      if (!laid.col.special) weights.set(laid.col.id, laid.width);
    }
    this.fitWeights = weights;
    return this.applyFit();
  }

  /**
   * Repeat a fit that is in force when the layout changed since it was applied: one of the
   * grid's own columns appeared, went or changed its width, a column was pinned, hidden or
   * shown. Costs one comparison when nothing changed. Returns whether widths changed.
   */
  refit(): boolean {
    if (!this.fitWeights || this.version === this.fitVersion) return false;
    return this.applyFit().length > 0;
  }

  private applyFit(): Array<{ id: string; width: number }> {
    const weights = this.fitWeights;
    const layout = this.layout;
    const cols = layout.center.filter((laid) => !laid.col.special);
    const room = this.available - layout.leftWidth - layout.rightWidth;
    this.fitVersion = this.version;
    if (!weights || cols.length === 0 || !(this.available > 0)) return [];
    const sizes = distribute(
      room,
      cols.map((laid) => ({
        weight: weights.get(laid.col.id) ?? laid.width,
        min: laid.col.minWidth,
        max: laid.col.maxWidth,
      })),
    );
    const changed: Array<{ id: string; width: number }> = [];
    cols.forEach((laid, i) => {
      if (sizes[i] === laid.width && this.widths.has(laid.col.id)) return;
      this.widths.set(laid.col.id, sizes[i]);
      if (sizes[i] !== laid.width) changed.push({ id: laid.col.id, width: sizes[i] });
    });
    this.invalidate();
    this.fitVersion = this.version;
    return changed;
  }

  private pinOf(col: Col): 'left' | 'right' | null {
    const pin = this.pins.get(col.id);
    return pin === undefined ? col.pin : pin;
  }

  private hiddenOf(col: Col): boolean {
    return this.hiddenState.get(col.id) ?? col.hidden;
  }

  /** Set a width, clamped to the column's limits. Returns the applied width, or null if unknown or unchanged. */
  setWidth(id: string, width: number): number | null {
    const col = this.defsById.get(id);
    if (!col || !finite(width)) return null;
    const next = clamp(Math.round(width), col.minWidth, col.maxWidth);
    // A flex column that happens to have this width has no width of its own yet.
    if (next === this.widthOf(col) && !this.flexes(col)) return null;
    this.widths.set(id, next);
    // A width chosen for one column ends a fit that was in force.
    this.fitWeights = null;
    this.invalidate();
    return next;
  }

  get layout(): ColumnLayout {
    if (this.cached) return this.cached;
    // The grid's own columns come first, in this order: row drag handle, row number, selection
    // checkbox, detail toggle. Then the columns the application pinned.
    const left: Col[] = [...this.rowColumns];
    if (this.selectColumn) left.push(SELECT_COLUMN);
    if (this.detailColumn) left.push(DETAIL_COLUMN);
    const center: Col[] = [];
    const right: Col[] = [];
    let shown = this.ordered().filter((col) => !this.hiddenOf(col));
    // Column groups slice: a collapsed group shows only some of its columns.
    const suppressed = this.suppressor ? this.suppressor(shown) : null;
    if (suppressed && suppressed.size > 0) {
      const rest = shown.filter((col) => !suppressed.has(col.id));
      if (rest.length > 0) shown = rest;
    }
    for (const col of shown) {
      const pin = this.pinOf(col);
      (pin === 'left' ? left : pin === 'right' ? right : center).push(col);
    }
    // Column sizing: flex columns share what the other visible columns leave of the viewport.
    this.flexWidths.clear();
    const visible = [...left, ...center, ...right];
    const flex = visible.filter((col) => this.flexes(col));
    this.flexing = flex.length > 0;
    if (flex.length > 0 && this.available > 0) {
      let fixed = 0;
      for (const col of visible) {
        if (!this.flexes(col)) fixed += col.special ? col.width : this.widthOf(col);
      }
      const sizes = distribute(
        this.available - fixed,
        flex.map((col) => ({ weight: col.flex as number, min: col.minWidth, max: col.maxWidth })),
      );
      flex.forEach((col, i) => this.flexWidths.set(col.id, sizes[i]));
    }
    const cols: LaidCol[] = [];
    const byId = new Map<string, LaidCol>();
    const place = (list: Col[], region: 0 | 1 | 2) => {
      let x = 0;
      const out: LaidCol[] = [];
      for (const col of list) {
        const width = col.special ? col.width : this.widthOf(col);
        const laid: LaidCol = { col, index: cols.length, width, region, x };
        cols.push(laid);
        out.push(laid);
        byId.set(col.id, laid);
        x += width;
      }
      return { out, width: x };
    };
    const l = place(left, REGION_LEFT);
    const c = place(center, REGION_CENTER);
    const r = place(right, REGION_RIGHT);
    this.cached = {
      version: this.version,
      cols,
      left: l.out,
      center: c.out,
      right: r.out,
      leftWidth: l.width,
      centerWidth: c.width,
      rightWidth: r.width,
      totalWidth: l.width + c.width + r.width,
      byId,
    };
    return this.cached;
  }

  getState(): ColumnState {
    const ordered = this.ordered();
    const columnWidths: Record<string, number> = {};
    const pinned = { left: [] as string[], right: [] as string[] };
    const hidden: string[] = [];
    for (const col of ordered) {
      // A flexing column has no width of its own: what it measures now depends on the viewport.
      if (!this.flexes(col)) columnWidths[col.id] = this.widthOf(col);
      const pin = this.pinOf(col);
      if (pin) pinned[pin].push(col.id);
      if (this.hiddenOf(col)) hidden.push(col.id);
    }
    return { columnOrder: ordered.map((col) => col.id), columnWidths, pinned, hidden };
  }

  /**
   * Replace the adjustable state. Missing parts return to what the definitions say; unknown ids,
   * wrong types and out-of-range sizes are dropped or clamped.
   */
  setState(
    state: {
      columnOrder?: unknown;
      columnWidths?: unknown;
      pinned?: unknown;
      hidden?: unknown;
    },
    /** The widths are the current ones (a column was moved, hidden or pinned): a fit stays. */
    keepFit = false,
  ): void {
    const unknown = new Set<string>();
    const known = (id: string) => {
      if (this.defsById.has(id)) return true;
      unknown.add(id);
      return false;
    };

    const order = stringList(state.columnOrder, 'view.columnOrder');
    this.order = order ? order.filter(known) : null;
    if (!keepFit) this.fitWeights = null;

    this.widths.clear();
    const widths = state.columnWidths;
    if (widths !== undefined && widths !== null) {
      if (typeof widths === 'object' && !Array.isArray(widths)) {
        for (const id of Object.keys(widths).slice(0, MAX_COLUMNS)) {
          if (!known(id)) continue;
          const col = this.defsById.get(id) as Col;
          const width = (widths as Record<string, unknown>)[id];
          if (!finite(width)) {
            warn(`view.columnWidths["${id}"] must be a number and was ignored`);
            continue;
          }
          const next = clamp(Math.round(width), col.minWidth, col.maxWidth);
          if (next !== Math.round(width)) {
            warn(`view.columnWidths["${id}"] was clamped to ${next}`);
          }
          if (next !== col.width) this.widths.set(id, next);
        }
      } else {
        warn('view.columnWidths must be an object and was ignored');
      }
    }

    this.pins.clear();
    const pinned = state.pinned;
    if (pinned !== undefined && pinned !== null) {
      if (typeof pinned === 'object' && !Array.isArray(pinned)) {
        const sides = pinned as { left?: unknown; right?: unknown };
        const left = (stringList(sides.left, 'view.pinned.left') ?? []).filter(known);
        const right = (stringList(sides.right, 'view.pinned.right') ?? []).filter(known);
        // A complete statement of pins: everything not listed is unpinned.
        for (const col of this.defs) if (col.pin) this.pins.set(col.id, null);
        for (const id of right) this.pins.set(id, 'right');
        for (const id of left) this.pins.set(id, 'left');
        for (const [id, pin] of this.pins) {
          if ((this.defsById.get(id) as Col).pin === pin) this.pins.delete(id);
        }
      } else {
        warn('view.pinned must be an object { left, right } and was ignored');
      }
    }

    this.hiddenState.clear();
    const hidden = stringList(state.hidden, 'view.hidden');
    if (hidden) {
      const set = new Set(hidden.filter(known));
      for (const col of this.defs) {
        if (set.has(col.id) !== col.hidden) this.hiddenState.set(col.id, set.has(col.id));
      }
    }

    if (unknown.size) {
      warn(`view refers to unknown columns: ${describe([...unknown].slice(0, 10))}`);
    }
    this.invalidate();
  }
}

/** Index range of center columns intersecting `[x, x + width)`, widened by `overscan` columns. */
export function centerRange(
  layout: ColumnLayout,
  x: number,
  width: number,
  overscan: number,
): [number, number] {
  const center = layout.center;
  const n = center.length;
  if (n === 0 || width <= 0) return [0, -1];
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (center[mid].x <= x) lo = mid;
    else hi = mid - 1;
  }
  const first = lo;
  let last = first;
  const end = x + width;
  while (last + 1 < n && center[last + 1].x < end) last++;
  return [Math.max(0, first - overscan), Math.min(n - 1, last + overscan)];
}
